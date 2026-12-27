#!/bin/bash
# Builds a small TypeScript app with Cloudflare's own tool, reads it the way Skyrig does, and runs exactly those parts
# in Cloudflare's own runtime, with a database, files and pages. No account is asked and nothing is published.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
app="$(mktemp -d)/my-app"; mkdir -p "$app/src" "$app/migrations" "$app/public"; trap 'rm -rf "$(dirname "$app")"' EXIT
cd "$app"
echo '{ "name": "my-app", "private": true, "type": "module" }' > package.json
npm install --silent --no-audit --no-fund wrangler@4.177.0 hono@5.0.6
cat > wrangler.jsonc <<'J'
{
  // The names in here are those that the program uses.
  "name": "my-app", "main": "src/index.ts", "compatibility_date": "2026-12-01", "compatibility_flags": ["nodejs_compat"],
  "vars": { "GREETING": "Hello" },
  "assets": { "directory": "./public", "binding": "ASSETS" },
  "d1_databases": [{ "binding": "STORE", "database_name": "my-app", "database_id": "00000000-0000-0000-0000-000000000000" }],
  "r2_buckets": [{ "binding": "PICTURES", "bucket_name": "my-app" }],
}
J
cat > src/index.ts <<'T'
import { Hono } from 'hono';
import { createHash } from 'node:crypto';
import note from './note.txt';
const app = new Hono<{ Bindings: { STORE: any; PICTURES: any; GREETING: string } }>();
app.get('/api/people', async (c) => {
  await c.env.STORE.prepare('INSERT INTO people (name) VALUES (?)').bind('Zoë').run();
  await c.env.PICTURES.put('cat.txt', 'a cat');
  const { results } = await c.env.STORE.prepare('SELECT name, age FROM people').all();
  return c.json({ greeting: c.env.GREETING, results, file: await (await c.env.PICTURES.get('cat.txt')).text(), hash: createHash('sha256').update('x').digest('hex').slice(0, 8), note: note.trim() });
});
export default app;
T
echo "from a text file" > src/note.txt; echo '<h1>A page</h1>' > public/index.html
echo "CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT);" > migrations/0001_people.sql; echo "ALTER TABLE people ADD COLUMN age INT;" > migrations/0002_age.sql
export WRANGLER_SEND_METRICS=false
npx wrangler deploy --dry-run --outdir worker-build > /dev/null
cat > "$here/try-worker.tmp.mjs" <<'M'
// Writes down exactly what Skyrig would send, so that it can be run as it is.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inspectWorker, workerParts } from './packages/artifacts/src/index.ts';
const [folder, out] = process.argv.slice(2);
const { app } = inspectWorker(folder); const p = workerParts(folder, app.digest);
console.log(`Skyrig reads: ${p.modules.map((m) => m.path).join(', ')}; pages: ${p.assets.files.map((f) => f.path).join(', ')}; tables: ${p.migrations.map((m) => m.name).join(', ')}`);
const put = (path, data) => { mkdirSync(dirname(join(out, path)), { recursive: true }); writeFileSync(join(out, path), data); };
for (const m of p.modules) put(`sent/${m.path}`, m.data);
for (const f of p.assets.files) put(`pages/${f.path}`, f.data);
for (const m of p.migrations) put(`migrations/${m.name}`, m.sql);
put('wrangler.json', JSON.stringify({ name: 'try', main: `sent/${p.main}`, no_bundle: true, find_additional_modules: true, base_dir: 'sent', rules: [{ type: 'Text', globs: ['**/*.txt'], fallthrough: true }], compatibility_date: p.date, compatibility_flags: p.flags, vars: p.vars,
  assets: { directory: 'pages', binding: p.assets.binding, ...p.assets.config }, d1_databases: [{ binding: p.database, database_name: 'try', database_id: '00000000-0000-0000-0000-000000000000' }], r2_buckets: [{ binding: p.storage, bucket_name: 'try' }] }));
M
out="$(dirname "$app")/sent"; mkdir -p "$out"; server=""
trap '[ -z "$server" ] || kill "$server" 2>/dev/null || true; rm -rf "$(dirname "$app")" "$here/try-worker.tmp.mjs"' EXIT
(cd "$here" && node --disable-warning=ExperimentalWarning try-worker.tmp.mjs "$app" "$out")
wrangler="$app/node_modules/.bin/wrangler"; cd "$out"
CI=1 "$wrangler" d1 migrations apply try --local > "$out/tables.log" 2>&1 || { cat "$out/tables.log"; exit 1; }
"$wrangler" dev --local --ip 127.0.0.1 --port 8799 > "$out/dev.log" 2>&1 & server=$!
for i in $(seq 40); do if page="$(curl -fsS http://127.0.0.1:8799/ 2>/dev/null)"; then break; fi; [ "$i" -lt 40 ] || { echo "It did not start."; cat "$out/dev.log"; exit 1; }; sleep 1; done
got="$(curl -sS http://127.0.0.1:8799/api/people)"; echo "$page"; echo "$got"
want='{"greeting":"Hello","results":[{"name":"Zoë","age":null}],"file":"a cat","hash":"2d711642","note":"from a text file"}'
if [ "$got" != "$want" ] || [ "$page" != '<h1>A page</h1>' ]; then echo "That is not what the app should say."; tail -30 "$out/dev.log"; exit 1; fi
echo "Built by Wrangler, read by Skyrig, run by the runtime of Cloudflare: it works."
