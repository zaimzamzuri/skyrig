import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { SkyrigError } from '@skyrig/contracts';
import { recipe, type Recipe } from './recipe.ts';

export * from './worker.ts';
export * from './recipe.ts';

export interface Inspection { directory: string; digest: string; files: number; bytes: number; runtime: string; hasDockerfile: boolean; /** The Dockerfile comes from Skyrig, so the language still has to fit the stack. */ added?: boolean; leftOut: string[]; framework?: string; notes?: string[]; needs?: string[] }
export interface SiteFile { path: string; data: Buffer }
export interface Entry { path: string; data: Buffer; executable: boolean; /** Seconds since 1970. */ time?: number }

const MAX_BYTES = 100 * 1024 * 1024;
const MAX_FILES = 20_000;
/** Never leaves this computer, whatever the app says. */
const SECRET = [/^\.env(\..+)?$/i, /\.(pem|key|p12|pfx|jks|keystore|kdbx)$/i, /^id_(rsa|dsa|ecdsa|ed25519)/i, /^\.(npmrc|netrc|pgpass|htpasswd)$/i, /^auth\.json$/i, /service[-_]?account.*\.json$/i, /credentials.*\.json$/i];
const EXAMPLE = /^\.env\.(example|sample|dist)$/i;
const SKIP = new Set(['.git', '.hg', '.svn', '.idea', '.vscode', '.ssh', '.aws', '.azure', '.gnupg', 'node_modules', '.venv', 'venv', '__pycache__', '.gradle', '.bundle', '.wrangler', '.DS_Store', 'Thumbs.db']);
const MARKS: readonly (readonly [RegExp, string])[] = [
  [/^(composer\.json|index\.php|public\/index\.php)$/, 'php'], [/^(pom\.xml|build\.gradle(\.kts)?)$/, 'java'], [/^Gemfile$/, 'ruby'], [/^[^/]+\.(cs|fs|vb)proj$/, 'dotnet'], [/^manage\.py$/, 'python'],
  [/^package\.json$/, 'node'], [/^(requirements\.txt|pyproject\.toml)$/, 'python'], [/^go\.mod$/, 'go'], [/^index\.html$/, 'static'], [/^wrangler\.(jsonc|json|toml)$/, 'workers'],
];
const kindOf = (names: Iterable<string>): string | undefined => { const all = [...names]; return MARKS.find(([r]) => all.some((n) => r.test(n)))?.[1]; };
/** What the tools of a language make by themselves. The cloud makes it again, for its own system. */
const MADE: Readonly<Record<string, RegExp>> = { java: /^(target|build)$/, dotnet: /(^|\/)(bin|obj)$/, ruby: /^(vendor\/bundle|tmp|log)$/, node: /^(\.next|\.nuxt|\.output|\.svelte-kit)$/ };

export function collect(directory: string): { root: string; entries: Entry[]; leftOut: string[] } {
  const bad = (m: string) => new SkyrigError('VALIDATION_FAILED', m);
  if (!isAbsolute(directory)) throw bad('Please give the full path of the app.');
  let root: string;
  try { root = realpathSync.native(resolve(directory)); } catch { throw bad('This folder does not exist.'); }
  if (dirname(root) === root || root === realpathSync.native(homedir())) throw bad('This is not the folder of one app.');
  const kind = kindOf([...readdirSync(root), ...(existsSync(join(root, 'public', 'index.php')) ? ['public/index.php'] : [])]);
  if (!existsSync(join(root, 'Dockerfile')) && !kind) throw bad('No app was found in this folder. Skyrig looks for a Dockerfile, composer.json, index.php, package.json and the like.');
  const entries: Entry[] = [];
  const leftOut: string[] = [];
  let bytes = 0;
  const vendor = existsSync(join(root, 'composer.lock'));
  const walk = (inside: string) => {
    for (const d of readdirSync(join(root, inside), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = inside ? `${inside}/${d.name}` : d.name;
      if (SKIP.has(d.name) || (path === 'vendor' && vendor) || (d.isDirectory() && MADE[kind ?? '']?.test(path))) continue;
      if (SECRET.some((r) => r.test(d.name)) && !EXAMPLE.test(d.name)) { leftOut.push(path); continue; }
      const full = join(root, path);
      // A link can point anywhere on this computer, so none is followed.
      if (d.isSymbolicLink() || lstatSync(full).isSymbolicLink()) { leftOut.push(path); continue; }
      if (d.isDirectory()) { walk(path); continue; }
      if (!d.isFile()) continue;
      const fd = openSync(full, 'r');
      try {
        const s = fstatSync(fd);
        bytes += s.size;
        if (bytes > MAX_BYTES || entries.length >= MAX_FILES) throw bad('This app is too big to upload: more than 100 MB or 20,000 files.');
        entries.push({ path, data: readFileSync(fd), executable: (s.mode & 0o111) !== 0, time: Math.max(1, Math.floor(s.mtimeMs / 1000)) });
      } finally { closeSync(fd); }
    }
  };
  walk('');
  return { root, entries, leftOut };
}
export function digestOf(entries: readonly Entry[]): string {
  const h = createHash('sha256');
  for (const e of entries) h.update(`${e.path}\0${e.data.length}\0`).update(e.data);
  return h.digest('hex');
}
/** Only the names of the settings in .env. What they hold stays on this computer. */
const settingNames = (root: string): string[] => { try { return [...new Set([...readFileSync(join(root, '.env'), 'utf8').matchAll(/^(?:export\s+)?([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]!))]; } catch { return []; } };
const recipeOf = (root: string, entries: readonly Entry[], runtime: string): Recipe => { const all = new Map(entries.map((e) => [e.path, e.data])); return recipe(runtime, new Set(all.keys()), (p) => all.get(p)?.toString('utf8'), settingNames(root)); };
/** Reads the app without running anything in it. */
export function inspect(directory: string): Inspection {
  const { root, entries, leftOut } = collect(directory);
  const names = new Set(entries.map((e) => e.path));
  const runtime = kindOf(names) ?? 'docker'; const r = recipeOf(root, entries, runtime);
  return {
    directory: root, digest: digestOf(entries), files: entries.length, bytes: entries.reduce((n, e) => n + e.data.length, 0),
    runtime, hasDockerfile: names.has('Dockerfile') || 'Dockerfile' in r.files, ...('Dockerfile' in r.files ? { added: true } : {}), leftOut, ...(r.framework ? { framework: r.framework } : {}), ...(r.notes.length > 0 ? { notes: r.notes } : {}), ...(r.needs.length > 0 ? { needs: r.needs } : {}),
  };
}
/** Packs exactly what was planned, and how to start it. If a file was changed since then, it stops. */
export function pack(directory: string, digest: string): Buffer {
  const { root, entries } = collect(directory);
  if (digestOf(entries) !== digest) throw new SkyrigError('RESOURCE_CONFLICT', 'The app was changed after this plan was made. Please make a new plan.');
  const more = Object.entries(recipeOf(root, entries, kindOf(entries.map((e) => e.path)) ?? 'docker').files).map(([path, text]) => ({ path, data: Buffer.from(text), executable: path.endsWith('.sh') }));
  return gzipSync(Buffer.concat([...[...entries.filter((e) => !more.some((m) => m.path === e.path)), ...more].flatMap((e) => tarEntry(e)), Buffer.alloc(1024)]));
}

/** Where building tools put a finished site. */
const BUILT = ['dist', 'build', 'out', '_site', 'public'];
const MAX_SITE_FILE = 25 * 1024 * 1024;
/** The folder with the finished pages. A folder of source code is not a site, so Skyrig says what is missing and does not publish it by mistake. */
export function siteFolder(directory: string): string {
  if (!isAbsolute(directory)) throw new SkyrigError('VALIDATION_FAILED', 'Please give the full path of the app.');
  const has = (d: string) => existsSync(join(d, 'index.html'));
  const source = existsSync(join(directory, 'package.json'));
  if (has(directory) && !source) return directory;
  const built = BUILT.map((b) => join(directory, b)).find(has);
  if (built) return built;
  if (!existsSync(directory)) throw new SkyrigError('VALIDATION_FAILED', 'This folder does not exist.');
  throw new SkyrigError('VALIDATION_FAILED', source
    ? 'This is the source code of a site. Build it first, for example with npm run build. Skyrig then takes the finished pages from the folder dist, build, out, _site or public.'
    : 'No site was found in this folder. A site has a file index.html.');
}
/** The files of a static site, exactly as they were planned. */
export function siteFiles(directory: string, digest: string): SiteFile[] {
  const { entries } = collect(directory);
  if (digestOf(entries) !== digest) throw new SkyrigError('RESOURCE_CONFLICT', 'The app was changed after this plan was made. Please make a new plan.');
  const big = entries.find((e) => e.data.length > MAX_SITE_FILE);
  if (big) throw new SkyrigError('VALIDATION_FAILED', `${big.path} is bigger than 25 MB. A static site cannot carry it.`);
  return entries.map(({ path, data }) => ({ path, data }));
}
/** Packs a few files that Skyrig brings itself. */
export function packTexts(files: Record<string, string>): { digest: string; pack: () => Promise<Buffer> } {
  const entries = Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, text]) => ({ path, data: Buffer.from(text), executable: path.endsWith('.sh') }));
  return { digest: digestOf(entries), pack: async () => gzipSync(Buffer.concat([...entries.flatMap((e) => tarEntry(e)), Buffer.alloc(1024)])) };
}

/** Web servers tell browsers how old a file is, and Java takes a file from 1970 for a missing one. */
const MADE_BY_SKYRIG = Date.UTC(2026, 0, 1) / 1000;
function header(name: string, size: number, mode: number, type: string, time = MADE_BY_SKYRIG): Buffer {
  const b = Buffer.alloc(512);
  const octal = (v: number, at: number, len: number) => b.write(`${v.toString(8).padStart(len - 1, '0')}\0`, at, 'latin1');
  b.write(name, 0, 100, 'utf8');
  octal(mode, 100, 8); octal(0, 108, 8); octal(0, 116, 8); octal(size, 124, 12); octal(time, 136, 12);
  b.write('        ', 148, 'latin1'); b.write(type, 156, 'latin1'); b.write('ustar\u000000', 257, 'latin1');
  b.write(`${b.reduce((n, x) => n + x, 0).toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return b;
}
const padded = (d: Buffer): Buffer => Buffer.concat([d, Buffer.alloc((512 - (d.length % 512)) % 512)]);
function tarEntry(e: Entry): Buffer[] {
  const mode = e.executable ? 0o755 : 0o644;
  const plain = Buffer.byteLength(e.path) <= 100 && /^[\x20-\x7e]*$/.test(e.path);
  const extra: Buffer[] = [];
  if (!plain) {
    // The number in front counts itself too.
    const rest = ` path=${e.path}\n`;
    let n = Buffer.byteLength(rest);
    while (n !== Buffer.byteLength(rest) + String(n).length) n = Buffer.byteLength(rest) + String(n).length;
    const pax = Buffer.from(`${n}${rest}`);
    extra.push(header('PaxHeader', pax.length, 0o644, 'x'), padded(pax));
  }
  return [...extra, header(plain ? e.path : 'long-name', e.data.length, mode, '0', e.time), padded(e.data)];
}
