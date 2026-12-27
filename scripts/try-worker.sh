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
echo "CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT);" > migrations/0001_people.sql; echo "ALTER TABLE people ADD COLUMN age INT" > migrations/0002_age.sql
export WRANGLER_SEND_METRICS=false
npx wrangler deploy --dry-run --outdir worker-build > /dev/null
cat > "$here/try-worker.tmp.mjs" <<'M'
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { inspectWorker, workerParts } from './packages/artifacts/src/index.ts';
const folder = process.argv[2];
const need = createRequire(`${folder}/node_modules/wrangler/package.json`);
const { Miniflare } = await import(pathToFileURL(need.resolve('miniflare')).href).then((m) => (m.Miniflare ? m : m.default));
const { app } = inspectWorker(folder); const p = workerParts(folder, app.digest);
console.log(`Skyrig reads: ${p.modules.map((m) => m.path).join(', ')}; pages: ${p.assets.files.map((f) => f.path).join(', ')}; tables: ${p.migrations.map((m) => m.name).join(', ')}`);
const KIND = { 'application/javascript+module': 'ESModule', 'text/plain': 'Text', 'application/wasm': 'CompiledWasm', 'application/octet-stream': 'Data' };
const main = p.modules.find((m) => m.path === p.main); const all = [main, ...p.modules.filter((m) => m !== main)];
const mf = new Miniflare({ modules: all.map((m) => ({ type: KIND[m.type], path: m.path, contents: m.type.startsWith('text') || m.type.includes('javascript') ? m.data.toString('utf8') : m.data })), compatibilityDate: p.date, compatibilityFlags: p.flags, bindings: p.vars, d1Databases: { [p.database]: 'db' }, r2Buckets: { [p.storage]: 'files' } });
try {
  const db = await mf.getD1Database(p.database); for (const m of p.migrations) await db.prepare(m.sql).run();
  const got = await (await mf.dispatchFetch('http://x/api/people')).json(); console.log(JSON.stringify(got));
  const want = { greeting: 'Hello', results: [{ name: 'Zoë', age: null }], file: 'a cat', hash: '2d711642', note: 'from a text file' };
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error('That is not what the app should say.');
  console.log('Built by Wrangler, read by Skyrig, run by the runtime of Cloudflare: it works.');
} finally { await mf.dispose(); }
M
trap 'rm -rf "$(dirname "$app")" "$here/try-worker.tmp.mjs"' EXIT
cd "$here" && node --disable-warning=ExperimentalWarning try-worker.tmp.mjs "$app"
