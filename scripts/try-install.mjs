// Installs dist/skyrig.tgz into a throwaway folder like a user would, starts it, looks at it, updates it and takes it away.
//   node scripts/try-install.mjs           changes neither PATH nor real data
//   node scripts/try-install.mjs --keys    also puts a key into the real key store of this system and removes it again
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'); const dist = join(root, 'dist'); const win = process.platform === 'win32'; const port = 18799;
const t = mkdtempSync(join(tmpdir(), 'skyrig try ')); const to = join(t, 'Program'); const bin = join(t, 'bin'); const bad = join(t, 'bad');
const env = { ...process.env, SKYRIG_HOME: join(t, 'data'), SKYRIG_STAND_IN: '1' }; const url = `http://127.0.0.1:${port}`;
const ok = (yes, what) => { console.log(`${yes ? 'ok  ' : 'FAIL'} ${what}`); if (!yes) process.exitCode = 1; };
const install = (...more) => {
  const [c, a] = win ? ['powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'scripts/install.ps1'), '-To', to, '-NoPath', '-NoLaunch']] : ['sh', [join(root, 'scripts/install.sh'), '--to', to, '--bin', bin]];
  try { return { code: 0, text: execFileSync(c, [...a, ...more], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { code: e.status, text: `${e.stdout}${e.stderr}` }; }
};
const [from, remove] = win ? ['-From', '-Remove'] : ['--from', '--remove'];
let child;
try {
  let r = install(from, dist); ok(r.code === 0 && /is ready/.test(r.text), `installs: ${r.text.trim()}`);
  r = install(from, dist); ok(r.code === 0, 'installs over itself, as an update');
  mkdirSync(bad); copyFileSync(join(dist, 'skyrig.tgz'), join(bad, 'skyrig.tgz')); writeFileSync(join(bad, 'skyrig.tgz.sha256'), `${'0'.repeat(64)}  skyrig.tgz\n`);
  r = install(from, bad); ok(r.code === 1 && /fingerprint/.test(r.text), 'refuses a package with a wrong fingerprint');
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(to, 'app', 'skyrig.mjs'), 'start', '--no-open', '--port', String(port)], { env, stdio: 'ignore', windowsHide: true });
  let health; for (let i = 0; i < 100 && !health; i++) { health = await fetch(`${url}/api/v1/health`).then((x) => x.json(), () => undefined); if (!health) await new Promise((d) => setTimeout(d, 100)); }
  ok(health?.data?.status === 'ok', `runs: ${JSON.stringify(health?.data)}`);
  ok((await (await fetch(url)).text()).includes('<title>Skyrig'), 'shows its window');
  const set = await fetch(`${url}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"passphrase":"only for this try"}' });
  const headers = { 'content-type': 'application/json', 'x-skyrig': '1', cookie: set.headers.get('set-cookie').split(';')[0] };
  const mcp = (await (await fetch(`${url}/api/v1/mcp-config`, { headers })).json()).data.mcpServers.skyrig; ok(existsSync(mcp.command) && existsSync(mcp.args[1]), 'tells agents a program that exists');
  if (process.argv.includes('--keys')) {
    const a = await (await fetch(`${url}/api/v1/providers/connect`, { method: 'POST', headers, body: '{"provider":"mock","secret":"try-skyrig"}' })).json(); ok(a.success, 'puts a key into the key store of this system');
    const d = await (await fetch(`${url}/api/v1/providers/${a.data?.[0]?.accountId}/disconnect`, { method: 'POST', headers, body: '{}' })).json(); ok(d.success, 'takes it out again');
  }
  r = install(from, dist); ok(r.code === 1 && /running/.test(r.text), 'does not replace itself while it runs');
} finally {
  if (child) { const gone = new Promise((d) => child.once('exit', d)); child.kill(); await gone; }
  const r = install(remove); ok(r.code === 0 && !existsSync(join(to, 'app')), `goes away and keeps the data: ${existsSync(join(t, 'data', 'skyrig.db'))}`);
  if (!win) ok(readdirSync(bin).length === 0, 'takes its command along');
  rmSync(t, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
