import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { SkyrigError } from '@skyrig/contracts';
import { Engine } from '@skyrig/core';
import { OsVault, osEntries, type EntryOpener } from '@skyrig/credential-vault';
import { Logger, Redactor } from '@skyrig/logging';
import { Store } from '@skyrig/persistence';
import { sleep, type ProviderAdapter } from '@skyrig/provider-sdk';
import { Auth } from './auth.ts';
import { createServer } from './server.ts';

export const VERSION = '0.4.1';
export const PORT = 8787;
export function homeDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env['SKYRIG_HOME']) return env['SKYRIG_HOME'];
  if (process.platform === 'win32') return join(env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), 'Skyrig');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Skyrig');
  return join(env['XDG_DATA_HOME'] ?? join(homedir(), '.local', 'share'), 'skyrig');
}

/** A new app may need a moment, so it gets a few tries. A login page or a redirect counts as an answer; an error page does not. */
export async function probe(url: string, signal: AbortSignal, o: { tries?: number; pauseMs?: number } = {}): Promise<{ ok: boolean; note: string }> {
  let note = 'no answer';
  for (let i = 0; i < (o.tries ?? 8) && !signal.aborted; i++) {
    if (i > 0) await sleep((o.pauseMs ?? 2000) * i, signal);
    try {
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      await r.body?.cancel();
      if (r.status < 400 || r.status === 401) return { ok: true, note: `status ${r.status}` };
      note = `status ${r.status}`;
    } catch { note = 'no answer'; }
  }
  return { ok: false, note };
}

export interface DaemonOptions { home?: string; port?: number; adapters: readonly ProviderAdapter[]; entries?: EntryOpener; probe?: typeof probe; webDir?: string; mcp?: { command: string; args: string[] } }
export async function startDaemon(o: DaemonOptions): Promise<{ url: string; stop: () => Promise<void> }> {
  const home = o.home ?? homeDir();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const redactor = new Redactor();
  const logger = new Logger(process.stderr, redactor);
  const store = new Store(join(home, 'skyrig.db'));
  const look = o.probe ?? probe;
  const engine = new Engine({ store, vault: new OsVault(o.entries ?? await osEntries(), redactor), adapters: o.adapters, redactor, probe: (u, s) => look(u, s) });
  const app = createServer({ engine, store, auth: new Auth(store), adapters: o.adapters, version: VERSION, logger, ...(o.webDir ? { webDir: o.webDir } : {}), ...(o.mcp ? { mcp: o.mcp } : {}) });
  let url: string;
  try {
    // Listening comes first: whoever holds the port is the only one that works on the operations.
    url = await app.listen({ host: '127.0.0.1', port: o.port ?? PORT });
  } catch (e) {
    store.close();
    if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new SkyrigError('RESOURCE_CONFLICT', `Port ${o.port ?? PORT} is in use. Is Skyrig running already?`);
    throw e;
  }
  engine.resume();
  return { url, stop: async () => { await app.close(); await engine.stop(); store.close(); } };
}
