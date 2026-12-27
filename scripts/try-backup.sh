#!/bin/bash
# Tries the backup program with a real TiDB and a real PostgreSQL: save, damage, put back, compare.
# Needs Docker. The place for the copies is rclone's own small S3 server, so no account is asked.
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"; net="skyrig-try-$$"; img=skyrig-backup-try
clean() { docker rm -f "$net-store" "$net-tidb" "$net-pg" >/dev/null 2>&1 || true; docker network rm "$net" >/dev/null 2>&1 || true; }
trap clean EXIT
node --input-type=module -e "import { BACKUP_IMAGE } from './packages/core/src/backup-image.ts'; import { writeFileSync } from 'node:fs'; for (const [n, t] of Object.entries(BACKUP_IMAGE)) writeFileSync(process.argv[1] + '/' + n, t);" "$work"
docker build -q -t "$img" "$work" >/dev/null
docker network create "$net" >/dev/null
docker run -d --name "$net-store" --network "$net" --entrypoint /bin/bash "$img" -c 'mkdir -p /tmp/s/copies /tmp/s/uploads && echo picture-of-a-cat > /tmp/s/uploads/cat.txt && exec rclone serve s3 --addr :9000 --dir-cache-time 1s /tmp/s' >/dev/null
docker run -d --quiet --name "$net-tidb" --network "$net" pingcap/tidb:v8.5.4 >/dev/null
docker run -d --quiet --name "$net-pg" --network "$net" -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=app postgres:17-alpine >/dev/null

store=(-e BACKUP_TYPE=s3 -e RCLONE_CONFIG_OFF_TYPE=s3 -e RCLONE_CONFIG_OFF_PROVIDER=Rclone -e "RCLONE_CONFIG_OFF_ENDPOINT=http://$net-store:9000" -e RCLONE_CONFIG_OFF_ACCESS_KEY_ID=id -e RCLONE_CONFIG_OFF_SECRET_ACCESS_KEY=secretsecret
  -e BACKUP_BUCKET=copies -e BACKUP_RECOVERY_KEY=a-key-only-for-this-try
  -e AWS_BUCKET=uploads -e "AWS_ENDPOINT=http://$net-store:9000" -e AWS_ACCESS_KEY_ID=id -e AWS_SECRET_ACCESS_KEY=secretsecret)
mysql=(-e DB_CONNECTION=mysql -e "DB_HOST=$net-tidb" -e DB_PORT=4000 -e DB_USERNAME=root -e DB_PASSWORD= -e DB_DATABASE=test)
pg=(-e DB_CONNECTION=pgsql -e "DB_HOST=$net-pg" -e DB_PORT=5432 -e DB_USERNAME=postgres -e DB_PASSWORD=pw -e DB_DATABASE=app)
my() { docker run --rm -i --network "$net" --entrypoint mysql "$img" --ssl-mode=DISABLED --default-character-set=utf8mb4 -h "$net-tidb" -P 4000 -u root -N -B test "$@"; }
ps() { docker exec -i "$net-pg" psql -U postgres -d app -X -A -t -v ON_ERROR_STOP=1 "$@"; }
in_store() { docker exec "$net-store" /bin/bash -c "$1"; }
for i in $(seq 60); do if my -e 'SELECT 1' >/dev/null 2>&1 && ps -h 127.0.0.1 -c 'SELECT 1' >/dev/null 2>&1; then break; fi; [ "$i" -lt 60 ] || { echo "The databases did not start."; exit 1; }; sleep 2; done

my <<'SQL'
CREATE TABLE people (id BIGINT PRIMARY KEY AUTO_INCREMENT, name VARCHAR(100) NOT NULL, note TEXT NULL, raw BLOB, price DECIMAL(10,2), born DATETIME, extra JSON, UNIQUE KEY (name)) CHARSET=utf8mb4;
CREATE TABLE `odd ``name` (id INT PRIMARY KEY, person BIGINT, CONSTRAINT f FOREIGN KEY (person) REFERENCES people (id));
INSERT INTO people (name, note, raw, price, born, extra) VALUES ('Zoë 🚀', 'line one\nline ''two''; -- \\ `x`', X'00FF0A275C', 12.30, '2026-02-28 23:59:59', '{"a":[1,"ü"]}'), ('Ali', NULL, NULL, NULL, NULL, NULL);
INSERT INTO `odd ``name` VALUES (1, 1);
CREATE VIEW cheap AS SELECT id, name FROM people WHERE price < 20;
SQL
ps >/dev/null <<'SQL'
CREATE EXTENSION citext;
CREATE TABLE people (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name citext UNIQUE NOT NULL, note TEXT, raw BYTEA, extra JSONB, at TIMESTAMPTZ);
CREATE TABLE "odd ""name" (id INT PRIMARY KEY, person BIGINT REFERENCES people (id));
INSERT INTO people (name, note, raw, extra, at) VALUES ('Zoë 🚀', E'line one\nline ''two''; \\ $$', '\x00ff0a27', '{"a":[1,"ü"]}', '2026-02-28 23:59:59+08'), ('Ali', NULL, NULL, NULL, NULL);
INSERT INTO "odd ""name" VALUES (1, 1);
CREATE VIEW named AS SELECT id, name FROM people WHERE note IS NOT NULL;
SQL
see_mysql() { my -e 'SELECT id, name, note, HEX(raw), price, born, extra FROM people ORDER BY id; SELECT * FROM `odd ``name`; SELECT * FROM cheap; SHOW FULL TABLES'; }
see_pg() { ps -c 'SELECT * FROM people ORDER BY id' -c 'SELECT * FROM "odd ""name"' -c 'SELECT * FROM named' -c '\d'; }

try() {
  local name="$1"; shift; local -a db=("$@"); local before after copy
  before="$("see_$name")"
  docker run --rm --network "$net" "${store[@]}" "${db[@]}" "$img"
  copy="$(in_store 'cd /tmp/s/copies && ls -t db/daily/* | head -1')"; copy="${copy%.bin}"
  in_store 'ls /tmp/s/copies/db/monthly/ | grep -q .' || { echo "No copy for the month."; exit 1; }
  if [ "$name" = mysql ]; then my -e 'SET FOREIGN_KEY_CHECKS=0; DROP TABLE people; CREATE TABLE people (id BIGINT PRIMARY KEY); CREATE TABLE later (x INT)'; else ps -c 'DROP TABLE people CASCADE' -c 'CREATE TABLE later (x INT)' >/dev/null; fi
  # A name that is no backup, and a wrong key: both have to stop before anything is changed.
  for bad in "-e BACKUP=db/daily/../../x" "-e BACKUP=$copy -e BACKUP_RECOVERY_KEY=wrong"; do
    # shellcheck disable=SC2086
    if docker run --rm --network "$net" "${store[@]}" "${db[@]}" -e MODE=restore $bad "$img" >/dev/null 2>&1; then echo "It accepted: $bad"; exit 1; fi
  done
  if [ "$name" = mysql ]; then my -e 'SELECT 1 FROM later'; else ps -c 'SELECT 1 FROM later'; fi
  in_store 'rm /tmp/s/uploads/cat.txt'
  sleep 3 # The store has to notice that the file is gone.
  docker run --rm --network "$net" "${store[@]}" "${db[@]}" -e MODE=restore -e "BACKUP=$copy" "$img"
  after="$("see_$name")"
  [ "$before" = "$after" ] || { echo "$name is not the same after it was put back:"; diff <(echo "$before") <(echo "$after") || true; exit 1; }
  in_store 'ls /tmp/s/copies/db/before-restore/ | grep -q .' || { echo "The copy of the moment before is missing."; exit 1; }
  in_store 'grep -q cat /tmp/s/uploads/cat.txt' || { echo "The uploaded file is missing."; exit 1; }
  echo "$name: saved, damaged, put back, the same as before."
  in_store 'rm -rf /tmp/s/copies/db'
}
try mysql "${mysql[@]}"

# Saved while somebody orders all the time: every order has to keep its item.
my -e 'CREATE TABLE orders (id INT PRIMARY KEY); CREATE TABLE items (id INT PRIMARY KEY)'
seq 1 200000 | awk '{ print "BEGIN; INSERT INTO items VALUES (" $1 "); INSERT INTO orders VALUES (" $1 "); COMMIT;" }' | my >/dev/null 2>&1 & writer=$!
sleep 4
docker run --rm --network "$net" "${store[@]}" "${mysql[@]}" "$img" >/dev/null
at_save="$(my -e 'SELECT COUNT(*) FROM orders')"
kill "$writer" 2>/dev/null || true; docker ps -q --filter "ancestor=$img" | while read -r c; do [ "$(docker inspect -f '{{.Name}}' "$c")" = "/$net-store" ] || docker rm -f "$c" >/dev/null; done
copy="$(in_store 'cd /tmp/s/copies && ls -t db/daily/* | head -1')"
docker run --rm --network "$net" "${store[@]}" "${mysql[@]}" -e MODE=restore -e "BACKUP=${copy%.bin}" "$img" >/dev/null
read -r orders items <<<"$(my -e 'SELECT (SELECT COUNT(*) FROM orders), (SELECT COUNT(*) FROM items)')"
[ "$orders" = "$items" ] && [ "$orders" -gt 0 ] && [ "$orders" -lt "$at_save" ] || { echo "Saved in the middle of the work: $orders orders and $items items, $at_save at the end."; exit 1; }
echo "Saved while orders came in: $orders orders, $items items."
in_store 'rm -rf /tmp/s/copies/db'
try pg "${pg[@]}"
docker run --rm --network "$net" "${store[@]}" "${pg[@]}" "$img" >/dev/null
if in_store "grep -rqE 'CREATE TABLE|picture-of-a-cat' /tmp/s/copies || find /tmp/s/copies -name '*.gz' | grep -q ."; then echo "A copy can be read without the key."; exit 1; fi
echo "The copies cannot be read without the key."
