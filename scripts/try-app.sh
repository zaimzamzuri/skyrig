#!/bin/bash
# Builds an app with the builder that Google Cloud Run uses, starts it like Cloud Run does, and looks whether it answers.
# scripts/try-app.sh <folder> <language> <framework or -> <database or -> <text the page must show> [KEY=value ...]
set -euo pipefail
folder="$1"; runtime="$2"; framework="$3"; db="$4"; text="$5"; shift 5
here="$(cd "$(dirname "$0")/.." && pwd)"; name="try-$(basename "$folder")"; box="$(mktemp -d)"
node --disable-warning=ExperimentalWarning "$here/scripts/pack-app.mjs" "$folder" "$box/up.tgz" "$runtime" "$framework"
mkdir "$box/src"; tar -xzf "$box/up.tgz" -C "$box/src"
if [ -f "$box/src/Dockerfile" ]; then docker build --quiet -t "$name" "$box/src"; else pack build "$name" --path "$box/src" --builder gcr.io/buildpacks/builder:latest --trust-builder --pull-policy if-not-present 2>&1 | tail -n "${LINES_SHOWN:-25}"; fi
set -- PORT=8080 APP_ENV=production K_SERVICE=try "$@"
docker network create try > /dev/null 2>&1 || true
case "$db" in
  mysql) docker run -d --name db --network try -e MYSQL_ROOT_PASSWORD=try-only -e MYSQL_DATABASE=app mysql:8.4 > /dev/null
    until docker exec db mysql -h127.0.0.1 -uroot -ptry-only -e 'SELECT 1' app > /dev/null 2>&1; do sleep 2; done
    set -- "$@" DB_CONNECTION=mysql DB_HOST=db DB_PORT=3306 DB_DATABASE=app DB_USERNAME=root DB_PASSWORD=try-only ;;
  postgresql) docker run -d --name db --network try -e POSTGRES_PASSWORD=try-only -e POSTGRES_DB=app postgres:17 > /dev/null
    until docker exec db pg_isready -h 127.0.0.1 -U postgres > /dev/null 2>&1; do sleep 1; done
    set -- "$@" DB_CONNECTION=pgsql DB_HOST=db DB_PORT=5432 DB_DATABASE=app DB_USERNAME=postgres DB_PASSWORD=try-only DB_SSLMODE=disable DATABASE_URL='postgresql://postgres:try-only@db:5432/app?sslmode=disable' ;;
  sqlite) docker run -d --name db --network try ghcr.io/tursodatabase/libsql-server:latest > /dev/null; sleep 4
    set -- "$@" DB_CONNECTION=libsql DATABASE_URL=http://db:8080 DATABASE_AUTH_TOKEN=none TURSO_DATABASE_URL=http://db:8080 TURSO_AUTH_TOKEN=none ;;
esac
# The same extra names that Skyrig gives to some languages.
mapfile -t more < <(node --disable-warning=ExperimentalWarning -e "
  import('$here/packages/core/src/connect.ts').then(({ connectionFor, startSettings }) => { const all = Object.fromEntries(process.argv.slice(3).map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
  for (const [k, v] of Object.entries({ ...startSettings(process.argv[1], process.argv[2]), ...connectionFor(process.argv[1], process.argv[2], all) })) console.log(k + '=' + v); });" "$runtime" "$framework" "$@")
args=(); for x in "$@" "${more[@]}"; do args+=(-e "$x"); done
docker run -d --name app --network try --memory 512m -p 8080:8080 "${args[@]}" "$name" > /dev/null
for i in $(seq 1 60); do
  if curl -fsSL -H 'X-Forwarded-Proto: https' http://127.0.0.1:8080/ -o "$box/page.html" 2> "$box/err"; then
    if grep -qF -- "$text" "$box/page.html"; then echo "It answers after about $i s: $(grep -oF -m1 -- "$text" "$box/page.html" | head -1)"; docker logs app 2>&1 | tail -5; exit 0; fi
  fi
  [ "$(docker inspect -f '{{.State.Running}}' app)" = true ] || break
  sleep 1
done
echo "It does not answer with: $text" >&2; cat "$box/err" >&2 || true; head -c 1500 "$box/page.html" >&2 || true; curl -sS -i http://127.0.0.1:8080/ | head -c 800 >&2 || true; docker logs app 2>&1 | tail -60 >&2; exit 1
