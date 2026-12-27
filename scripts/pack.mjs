// Makes the package that people install: dist/skyrig.tgz and its fingerprint.
//   node scripts/pack.mjs          the key-store modules of every system (downloads the missing ones, checked against package-lock.json)
//   node scripts/pack.mjs --here   only this system, for a quick try
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { rolldown } from 'rolldown';

const root = join(import.meta.dirname, '..'); const dist = join(root, 'dist'); const out = join(dist, 'skyrig'); const cache = join(root, 'node_modules', '.natives');
const SYSTEMS = ['win32-x64-msvc', 'win32-arm64-msvc', 'darwin-arm64', 'darwin-x64', 'linux-x64-gnu', 'linux-arm64-gnu'];
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (!readFileSync(join(root, 'apps/daemon/src/main.ts'), 'utf8').includes(`VERSION = '${version}'`)) throw new Error('package.json and the program say different versions.');
if (!existsSync(join(root, 'apps/dashboard/dist/index.html'))) throw new Error('Build the window first: npm run build');
rmSync(dist, { recursive: true, force: true }); mkdirSync(out, { recursive: true });

const bundle = await rolldown({ input: join(root, 'apps/cli/src/main.ts'), platform: 'node', external: [/^@napi-rs\/keyring$/], logLevel: 'warn' });
const { output } = await bundle.write({ file: join(out, 'skyrig.mjs'), format: 'esm', codeSplitting: false, minify: false });
await bundle.close();
cpSync(join(root, 'apps/dashboard/dist'), join(out, 'web'), { recursive: true });

// Every licence text of what is inside.
const used = new Set(['react', 'react-dom', 'scheduler', '@fontsource-variable/instrument-sans', '@fontsource/dm-mono', '@napi-rs/keyring']);
for (const id of output.flatMap((c) => Object.keys(c.modules ?? {}))) { const m = /.*node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(id); if (m) used.add(m[1].replaceAll('\\', '/')); }
const notices = [...used].sort().map((name) => {
  const dir = join(root, 'node_modules', name); const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const text = readdirSync(dir).filter((f) => /^(licen[sc]e|notice|copying)/i.test(f)).map((f) => readFileSync(join(dir, f), 'utf8').trim()).join('\n\n');
  return `${name} ${p.version} (${p.license})\n\n${text || `The package holds no licence text. Its source: ${p.repository?.url ?? p.repository ?? p.homepage}`}`;
});
writeFileSync(join(out, 'NOTICES.txt'), `Skyrig contains the work of others:\n\n${notices.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`);

const napi = join(out, 'node_modules', '@napi-rs'); const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
for (const f of ['index.js', 'package.json']) { mkdirSync(join(napi, 'keyring'), { recursive: true }); copyFileSync(join(root, 'node_modules/@napi-rs/keyring', f), join(napi, 'keyring', f)); }
for (const s of process.argv.includes('--here') ? SYSTEMS.filter((s) => existsSync(join(root, 'node_modules/@napi-rs', `keyring-${s}`))) : SYSTEMS) {
  const { resolved, integrity, version: v } = lock[`node_modules/@napi-rs/keyring-${s}`]; const file = join(cache, `${s}-${v}.tgz`);
  if (!existsSync(file)) { const r = await fetch(resolved); if (!r.ok) throw new Error(`${resolved}: ${r.status}`); mkdirSync(cache, { recursive: true }); writeFileSync(file, Buffer.from(await r.arrayBuffer())); }
  if (`sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}` !== integrity) { rmSync(file); throw new Error(`The module for ${s} is not the one in package-lock.json.`); }
  const to = join(napi, `keyring-${s}`); mkdirSync(to, { recursive: true });
  // Relative paths with slashes: some versions of tar take a drive letter for the name of another computer.
  execFileSync('tar', ['-xzf', relative(root, file).replaceAll('\\', '/'), '-C', relative(root, to).replaceAll('\\', '/'), '--strip-components=1'], { cwd: root });
}
for (const f of ['LICENSE', 'README.md']) if (existsSync(join(root, f))) copyFileSync(join(root, f), join(out, f));
writeFileSync(join(out, 'version.txt'), `${version}\n`);
execFileSync('tar', ['-czf', 'skyrig.tgz', 'skyrig'], { cwd: dist });
const bytes = readFileSync(join(dist, 'skyrig.tgz')); const sum = createHash('sha256').update(bytes).digest('hex');
writeFileSync(join(dist, 'skyrig.tgz.sha256'), `${sum}  skyrig.tgz\n`);
console.log(`skyrig.tgz ${version}: ${(bytes.length / 1048576).toFixed(1)} MB, ${used.size} works of others, ${sum}`);
