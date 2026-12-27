import { existsSync, readFileSync, statSync } from 'node:fs';
import { posix, join, relative, resolve } from 'node:path';
import { SkyrigError } from '@skyrig/contracts';
import { collect, digestOf, type Entry, type Inspection } from './index.ts';

export interface WorkerModule { path: string; type: string; data: Uint8Array }
/** An app for Cloudflare Workers, ready to send. Names of bindings are those that its own code uses. */
export interface WorkerParts {
  main: string; modules: WorkerModule[]; date: string | null; flags: string[]; vars: Record<string, unknown>;
  assets: { files: { path: string; data: Uint8Array }[]; binding: string | null; config: Record<string, unknown> } | null;
  database: string | null; storage: string | null; migrations: { name: string; sql: string }[];
}
/** The folder that Cloudflare's own tool fills when it is told to build without publishing. */
export const BUILD_FOLDER = 'worker-build';
export const BUILD_COMMAND = `npx wrangler deploy --dry-run --outdir ${BUILD_FOLDER}`;
const TYPES: Readonly<Record<string, string>> = { js: 'application/javascript+module', mjs: 'application/javascript+module', wasm: 'application/wasm', txt: 'text/plain', html: 'text/plain', sql: 'text/plain', bin: 'application/octet-stream' };
/** Parts of Cloudflare that such an app can ask for and that Skyrig does not set up. Going online without them would break the app. */
const UNKNOWN: Readonly<Record<string, string>> = {
  durable_objects: 'Durable Objects', kv_namespaces: 'KV', queues: 'Queues', services: 'other Workers', ai: 'Workers AI', vectorize: 'Vectorize', hyperdrive: 'Hyperdrive', workflows: 'Workflows', browser: 'a browser', containers: 'Containers',
  triggers: 'work by the clock (Cron Triggers)', analytics_engine_datasets: 'Analytics Engine', send_email: 'email', mtls_certificates: 'mTLS certificates', dispatch_namespaces: 'dispatch namespaces', pipelines: 'Pipelines', secrets_store_secrets: 'Secrets Store', images: 'Images', tail_consumers: 'Tail Workers',
};
type Json = Record<string, unknown>;
const bad = (m: string) => new SkyrigError('INVALID_CONFIGURATION', m);
const STRING = '"(?:\\\\.|[^"\\\\])*"';
/** JSON as people write it by hand: with comments, and a comma too many. */
export function looseJson(text: string): Json {
  const keep = (re: string, s: string) => s.replace(new RegExp(`${STRING}|${re}`, 'g'), (m) => (m[0] === '"' ? m : ''));
  return JSON.parse(keep(',(?=\\s*[}\\]])', keep('//[^\\n]*|/\\*[\\s\\S]*?\\*/', text.replace(/^\uFEFF/, '')))) as Json;
}
const empty = (v: unknown): boolean => v === undefined || v === null || v === false || (Array.isArray(v) ? v.length === 0 : typeof v === 'object' && Object.values(v as Json).every(empty));
const list = (v: unknown): Json[] => (Array.isArray(v) ? v as Json[] : []);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const inside = (path: string, folder: string) => folder === '.' || path === folder || path.startsWith(`${folder}/`);

function read(directory: string): { root: string; used: Entry[]; leftOut: string[]; parts: WorkerParts; settings: string } {
  const { root, entries, leftOut } = collect(directory);
  const byPath = new Map(entries.map((e) => [e.path, e]));
  /** Every path in the file counts from the file itself, and none may lead out of the app. */
  const under = (base: string, p: string) => { const x = posix.normalize(posix.join(base, p.replaceAll('\\', '/'))).replace(/\/$/, ''); if (x.startsWith('..') || posix.isAbsolute(p) || /^[a-z]:/i.test(p)) throw bad('The settings of this app point outside its own folder.'); return x; };
  // Building tools like the one of Vite write their own settings and leave a note that says where.
  let file = ['wrangler.json', 'wrangler.jsonc'].find((f) => byPath.has(f));
  const note = join(root, '.wrangler', 'deploy', 'config.json');
  if (existsSync(note)) {
    const to = text(looseJson(readFileSync(note, 'utf8'))['configPath']);
    const at = to && relative(root, resolve(root, '.wrangler', 'deploy', to)).replaceAll('\\', '/');
    if (!at || !byPath.has(at)) throw bad('The finished app was not found. Build it again, for example with npm run build.');
    file = at;
  }
  if (!file) throw bad(byPath.has('wrangler.toml') ? 'Skyrig reads wrangler.jsonc and not wrangler.toml. Cloudflare recommends that form too. Please write the same settings there.' : 'This is not an app for Cloudflare Workers: it has no wrangler.jsonc.');
  let c: Json;
  try { c = looseJson(byPath.get(file)!.data.toString('utf8')); } catch { throw bad(`${file} cannot be read. Is a quote or a bracket missing?`); }
  const base = posix.dirname(file);
  const wants = Object.entries(UNKNOWN).filter(([k]) => !empty(c[k])).map(([, name]) => name);
  if (wants.length > 0) throw bad(`This app uses ${wants.join(', ')}. Skyrig sets up the database D1 and the storage R2, and not that yet.`);
  const [d1, r2] = [list(c['d1_databases']), list(c['r2_buckets'])];
  if (d1.length > 1 || r2.length > 1) throw bad('This app wants more than one database or more than one place for files. Skyrig makes one of each.');

  const a = (c['assets'] ?? null) as Json | null;
  const assetFolder = a && text(a['directory']) ? under(base, text(a['directory'])!) : null;
  const source = text(c['main']);
  if (!source) throw bad('This app has no program: "main" is missing in its settings. For finished pages choose level 1, a static site.');
  const main = under(base, source);
  const mainFile = byPath.get(main);
  const imports = [...(mainFile?.data.toString('utf8') ?? '').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(["'])([^"']+)\1/g)].map((m) => m[2]!);
  const plain = /\.m?js$/.test(main) && imports.every((i) => /^(cloudflare|node):/.test(i));
  let folder: string; let start: string; let files: Entry[];
  const isModule = (e: Entry) => TYPES[e.path.split('.').pop()!.toLowerCase()] !== undefined && !(assetFolder !== null && inside(e.path, assetFolder));
  if (c['no_bundle'] === true) {
    if (!mainFile) throw bad(`${main} is missing. Build the app first, for example with npm run build.`);
    folder = posix.dirname(main); start = main; files = entries.filter((e) => inside(e.path, folder) && isModule(e));
  } else if (mainFile && plain) {
    folder = posix.dirname(main); start = main; files = [mainFile];
  } else {
    if (!mainFile) throw bad(`${main} is named in ${file}, but it is not there.`);
    folder = BUILD_FOLDER; start = `${BUILD_FOLDER}/${posix.basename(main).replace(/\.[^.]+$/, '')}.js`;
    const built = byPath.get(start);
    if (!built) throw bad(`This app has to be built first. Run this in its folder: ${BUILD_COMMAND}`);
    files = entries.filter((e) => inside(e.path, folder) && isModule(e));
    // An old build would quietly bring an old app online.
    const at = statSync(join(root, start)).mtimeMs;
    const newer = entries.find((e) => /\.[mc]?[jt]sx?$/.test(e.path) && !inside(e.path, BUILD_FOLDER) && !(assetFolder !== null && inside(e.path, assetFolder)) && statSync(join(root, e.path)).mtimeMs > at);
    if (newer) throw bad(`${newer.path} was changed after the last build. Run this again: ${BUILD_COMMAND}`);
  }
  const name = (e: Entry) => (folder === '.' ? e.path : e.path.slice(folder.length + 1));
  const used = new Set(files);

  let assets: WorkerParts['assets'] = null;
  if (a && assetFolder !== null) {
    const strip = (e: Entry) => (assetFolder === '.' ? e.path : e.path.slice(assetFolder.length + 1));
    const all = entries.filter((e) => inside(e.path, assetFolder));
    if (all.length === 0) throw bad(`The folder ${assetFolder} with the files of the app is empty. Build the app first.`);
    const rules = (all.find((e) => strip(e) === '.assetsignore')?.data.toString('utf8') ?? '').split(/\r?\n/).map((l) => l.trim().replace(/^\/|\/$/g, '')).filter((l) => l && !l.startsWith('#'));
    if (rules.some((r) => /[*?![]/.test(r))) throw bad('.assetsignore holds a pattern. Skyrig understands plain names in it.');
    const shown = all.filter((e) => strip(e) !== '.assetsignore' && !rules.some((r) => inside(strip(e), r)));
    // Nobody wants to publish the program itself by mistake.
    if (shown.some((e) => used.has(e) || e.path === file || strip(e) === '_worker.js')) throw bad(`The folder ${assetFolder} is open to everybody, and the program of the app lies in it. Move one of them.`);
    for (const e of all) used.add(e);
    assets = { files: shown.map((e) => ({ path: strip(e), data: e.data })), binding: text(a['binding']) ?? null, config: Object.fromEntries(['run_worker_first', 'html_handling', 'not_found_handling'].filter((k) => a[k] !== undefined).map((k) => [k, a[k]])) };
  }
  const db = d1[0];
  if (db && (db['migrations_pattern'] || (db['migrations_table'] && db['migrations_table'] !== 'd1_migrations'))) throw bad('The table files of this app are set up in a way that Skyrig does not know: migrations_pattern or migrations_table.');
  const migrationFolder = under(base, text(db?.['migrations_dir']) ?? 'migrations');
  const tables = db ? entries.filter((e) => posix.dirname(e.path) === migrationFolder && e.path.endsWith('.sql')) : [];
  for (const e of tables) used.add(e);
  const number = (n: string) => Number(/^\d+/.exec(n)?.[0] ?? Infinity);
  const migrations = tables.map((e) => ({ name: posix.basename(e.path), sql: e.data.toString('utf8') })).sort((x, y) => number(x.name) - number(y.name) || (x.name < y.name ? -1 : 1));
  used.add(byPath.get(file)!);
  const parts: WorkerParts = {
    main: name(byPath.get(start)!), modules: files.map((e) => ({ path: name(e), type: TYPES[e.path.split('.').pop()!.toLowerCase()]!, data: e.data })),
    date: text(c['compatibility_date']) ?? null, flags: list(c['compatibility_flags']) as unknown as string[], vars: (c['vars'] ?? {}) as Json, assets,
    database: db ? text(db['binding']) ?? 'DB' : null, storage: r2[0] ? text(r2[0]['binding']) ?? 'FILES' : null, migrations,
  };
  return { root, used: entries.filter((e) => used.has(e)), leftOut, parts, settings: file };
}
/** Looks at the app without running anything in it. Only what will really be sent counts. */
export function inspectWorker(directory: string): { app: Inspection; parts: WorkerParts } {
  const { root, used, leftOut, parts } = read(directory);
  return { app: { directory: root, digest: digestOf(used), files: used.length, bytes: used.reduce((n, e) => n + e.data.length, 0), runtime: 'workers', hasDockerfile: false, leftOut }, parts };
}
/** The parts exactly as they were planned. */
export function workerParts(directory: string, digest: string): WorkerParts {
  const r = inspectWorker(directory);
  if (r.app.digest !== digest) throw new SkyrigError('RESOURCE_CONFLICT', 'The app was changed after this plan was made. Please make a new plan.');
  return r.parts;
}
