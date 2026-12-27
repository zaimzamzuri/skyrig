/**
 * The small program that makes the backups. It is built at the cloud of the app and runs there by the clock.
 * It can add and read copies but not delete them: its key does not allow that, and old ones leave by the rules of the store.
 */
const DOCKERFILE = String.raw`FROM rclone/rclone:1.76.1 AS rclone
FROM ubuntu:26.04
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates mysql-client postgresql-client && rm -rf /var/lib/apt/lists/*
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY run.sh /run.sh
USER nobody
ENV HOME=/tmp
ENTRYPOINT ["/bin/bash", "/run.sh"]
`;
const RUN = String.raw`#!/bin/bash
# MODE=backup (always, by the clock) or MODE=restore with BACKUP=db/... (only after the owner said yes).
set -euo pipefail
umask 077
export RCLONE_CONFIG=/tmp/rclone.conf RCLONE_LOG_LEVEL=ERROR
touch "$RCLONE_CONFIG"
if [ "\${BACKUP_TYPE:-b2}" = b2 ]; then
  export RCLONE_CONFIG_OFF_TYPE=b2 RCLONE_CONFIG_OFF_ACCOUNT="$BACKUP_KEY_ID" RCLONE_CONFIG_OFF_KEY="$BACKUP_KEY"
fi
# Everything is encrypted here, before it leaves. Names stay readable, so that a copy can be found by its date.
RCLONE_CONFIG_SAFE_PASSWORD="$(printf %s "$BACKUP_RECOVERY_KEY" | rclone obscure -)"
export RCLONE_CONFIG_SAFE_TYPE=crypt RCLONE_CONFIG_SAFE_REMOTE="off:$BACKUP_BUCKET" RCLONE_CONFIG_SAFE_PASSWORD
export RCLONE_CONFIG_SAFE_FILENAME_ENCRYPTION=off RCLONE_CONFIG_SAFE_DIRECTORY_NAME_ENCRYPTION=false
if [ -n "\${AWS_BUCKET:-}" ]; then
  export RCLONE_CONFIG_APP_TYPE=s3 RCLONE_CONFIG_APP_PROVIDER=Other RCLONE_CONFIG_APP_ENDPOINT="$AWS_ENDPOINT" RCLONE_CONFIG_APP_REGION="\${AWS_DEFAULT_REGION:-auto}"
  export RCLONE_CONFIG_APP_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" RCLONE_CONFIG_APP_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" RCLONE_CONFIG_APP_NO_CHECK_BUCKET=true RCLONE_CONFIG_APP_FORCE_PATH_STYLE=true
fi

kind="\${DB_CONNECTION:-none}"
if [ "$kind" = mysql ]; then
  { printf '[client]\nhost="%s"\nport=%s\nuser="%s"\npassword="%s"\n' "$DB_HOST" "$DB_PORT" "$DB_USERNAME" "$DB_PASSWORD"
    if [ -n "\${MYSQL_ATTR_SSL_CA:-}" ]; then printf 'ssl-ca=%s\nssl-mode=VERIFY_IDENTITY\n' "$MYSQL_ATTR_SSL_CA"; else printf 'ssl-mode=DISABLED\n'; fi; } > /tmp/my.cnf
elif [ "$kind" = pgsql ]; then
  # Neon: a dump needs the direct address, not the shared one.
  export PGHOST="\${DB_HOST/-pooler./.}" PGPORT="$DB_PORT" PGUSER="$DB_USERNAME" PGPASSWORD="$DB_PASSWORD" PGDATABASE="$DB_DATABASE" PGSSLMODE="\${DB_SSLMODE:-prefer}"
fi
sql() { mysql --defaults-file=/tmp/my.cnf --default-character-set=utf8mb4 "$@" "$DB_DATABASE"; }
mydump() { mysqldump --defaults-file=/tmp/my.cnf --default-character-set=utf8mb4 --no-tablespaces --set-gtid-purged=OFF --column-statistics=0 --skip-add-locks "$@"; }
dump() {
  if [ "$kind" = mysql ]; then
    # Without autocommit=0 TiDB ends the snapshot at once, and an order could be saved without its items.
    # Views come on their own: after one was read, TiDB does not open its tables again in the same transaction.
    local -a views=() skip=() good=(); local v tick; tick="$(printf '\140')"
    mapfile -t views < <(sql -N -B --raw -e "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'VIEW'")
    for v in "\${views[@]}"; do
      skip+=("--ignore-table=$DB_DATABASE.$v")
      # A view whose table is gone cannot be saved. It must not stop the rest, least of all before damaged data is put right.
      if sql -e "SHOW FIELDS FROM $tick\${v//$tick/$tick$tick}$tick" > /dev/null 2>&1; then good+=("$v"); else echo "The view $v does not work any more, so it is not saved." >&2; fi
    done
    sql -e 'SELECT 1' > /dev/null
    mydump --init-command='SET autocommit=0' --single-transaction --quick --hex-blob "\${skip[@]}" "$DB_DATABASE"
    if [ "\${#good[@]}" -gt 0 ]; then mydump --no-data --skip-lock-tables "$DB_DATABASE" "\${good[@]}"; fi
  else pg_dump --no-owner --no-privileges; fi
}

# Writes a copy, reads it back and compares both. A copy that nobody could read again is no backup.
save() {
  local name="$1" pid sent got
  [ "$kind" != none ] || return 0
  exec 3> >(sha256sum > /tmp/sent); pid=$!
  dump | tee /dev/fd/3 | gzip -6 | rclone rcat "safe:$name"
  exec 3>&-; wait "$pid"
  sent="$(cat /tmp/sent)"; got="$(rclone cat "safe:$name" | gzip -dc | sha256sum)"
  [ "$sent" = "$got" ] || { echo "The copy $name is not the same as the database." >&2; exit 1; }
  echo "Saved and compared: $name"
}
now="$(date -u +%Y-%m-%dT%H%M%SZ)"

case "\${MODE:-backup}" in
  backup)
    save "db/daily/$now.sql.gz"
    if [ "$kind" != none ]; then
      # The first copy of each month stays for a year, so that a long silence never leaves nothing.
      month="db/monthly/$(date -u +%Y-%m).sql.gz"
      if [ -z "$(rclone lsf safe:db/monthly/ 2>/dev/null | grep -F "\${month##*/}" || true)" ]; then rclone cat "safe:db/daily/$now.sql.gz" | rclone rcat "safe:$month"; fi
    fi
    # Files are only added. One that the app deletes stays in the backup.
    if [ -n "\${AWS_BUCKET:-}" ]; then rclone copy "app:$AWS_BUCKET" safe:files/ --use-server-modtime; echo "Files copied"; fi
    ;;
  restore)
    [[ "\${BACKUP:-}" =~ ^db/(daily|monthly|before-restore)/[0-9TZ-]+\.sql\.gz$ ]] || { echo "This is not the name of a backup." >&2; exit 2; }
    [ "$kind" != none ] || { echo "There is no database." >&2; exit 2; }
    rclone cat "safe:$BACKUP" | gzip -t
    save "db/before-restore/$now.sql.gz"
    if [ "$kind" = mysql ]; then
      { echo 'SET FOREIGN_KEY_CHECKS=0;'
        sql -N -B --raw -e "SELECT CONCAT('DROP ', IF(TABLE_TYPE='VIEW','VIEW','TABLE'), ' IF EXISTS ', CHAR(96), REPLACE(TABLE_NAME, CHAR(96), CONCAT(CHAR(96), CHAR(96))), CHAR(96), ';') FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()"
      } > /tmp/drop.sql
      sql < /tmp/drop.sql
      rclone cat "safe:$BACKUP" | gzip -dc | sql
    else
      # All or nothing: if one line fails, the database stays as it was.
      { echo 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'; rclone cat "safe:$BACKUP" | gzip -dc; } | psql -X -q -v ON_ERROR_STOP=1 --single-transaction > /dev/null
    fi
    if [ -n "\${AWS_BUCKET:-}" ]; then rclone copy safe:files/ "app:$AWS_BUCKET" --ignore-existing; fi
    echo "Put back: $BACKUP"
    ;;
  *) echo "Unknown mode" >&2; exit 2 ;;
esac
`.replaceAll('\\${', '${');
export const BACKUP_IMAGE: Readonly<Record<string, string>> = { Dockerfile: DOCKERFILE, 'run.sh': RUN };
