// Writes down exactly what Skyrig would send, so that it can be run as it is.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inspectWorker, workerParts } from '../packages/artifacts/src/index.ts';
const [folder, out] = process.argv.slice(2);
const { app } = inspectWorker(folder); const p = workerParts(folder, app.digest);
console.log(`Skyrig reads: ${p.modules.map((m) => m.path).join(', ')}; pages: ${(p.assets?.files ?? []).map((f) => f.path).join(', ') || 'none'}; tables: ${p.migrations.map((m) => m.name).join(', ')}`);
const put = (path, data) => { mkdirSync(dirname(join(out, path)), { recursive: true }); writeFileSync(join(out, path), data); };
for (const m of p.modules) put(`sent/${m.path}`, m.data);
for (const f of p.assets?.files ?? []) put(`pages/${f.path}`, f.data);
for (const m of p.migrations) put(`migrations/${m.name}`, m.sql);
put('wrangler.json', JSON.stringify({ name: 'try', main: `sent/${p.main}`, no_bundle: true, find_additional_modules: true, base_dir: 'sent', rules: [{ type: 'Text', globs: ['**/*.txt'], fallthrough: true }], compatibility_date: p.date, compatibility_flags: p.flags, vars: p.vars,
  ...(p.assets ? { assets: { directory: 'pages', binding: p.assets.binding, ...p.assets.config } } : {}), d1_databases: [{ binding: p.database, database_name: 'try', database_id: '00000000-0000-0000-0000-000000000000' }], ...(p.storage ? { r2_buckets: [{ binding: p.storage, bucket_name: 'try' }] } : {}) }));
