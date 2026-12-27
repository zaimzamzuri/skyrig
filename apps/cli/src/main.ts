#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SkyrigError } from '@skyrig/contracts';
import { OsVault, osEntries } from '@skyrig/credential-vault';
import { VERSION, homeDir, startDaemon } from '@skyrig/daemon';
import { Redactor } from '@skyrig/logging';
import { createMcp } from '@skyrig/mcp';
import { backblaze } from '@skyrig/provider-backblaze';
import { cloudflare } from '@skyrig/provider-cloudflare';
import { google } from '@skyrig/provider-google';
import { MockCloud } from '@skyrig/provider-mock';
import { neon } from '@skyrig/provider-neon';
import { tidb } from '@skyrig/provider-tidb';
import { turso } from '@skyrig/provider-turso';
import { runCli } from './cli.ts';

function askSecret(question: string): Promise<string> {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) return Promise.reject(new SkyrigError('USER_ACTION_REQUIRED', 'A person has to type the passphrase in a terminal.'));
  stderr.write(question);
  stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
  return new Promise((done, stop) => {
    let text = '';
    const end = (work: () => void) => { stdin.setRawMode(false); stdin.pause(); stdin.off('data', on); stderr.write('\n'); work(); };
    const on = (chunk: string) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') return end(() => done(text));
        if (c === '\u0003') return end(() => stop(new SkyrigError('OPERATION_CANCELLED', 'Stopped.')));
        if (c === '\u007f' || c === '\b') text = [...text].slice(0, -1).join('');
        else if (c >= ' ') text += c;
      }
    };
    stdin.on('data', on);
  });
}
/** Opens our own address in the browser of this computer. Without one, the address above is enough. */
function openWindow(url: string): void {
  const [command, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(command as string, args as string[], { stdio: 'ignore', detached: true, windowsHide: true });
  child.on('error', () => undefined); child.unref();
}
// Beside the packed program, or in the source tree.
const webDir = ['./web', '../../dashboard/dist'].map((p) => fileURLToPath(new URL(p, import.meta.url))).find((p) => existsSync(p));
const self = { command: process.execPath, args: ['--disable-warning=ExperimentalWarning', fileURLToPath(import.meta.url)] };
process.exitCode = await runCli(process.argv.slice(2), {
  self, home: homeDir(), vault: new OsVault(await osEntries(), new Redactor()), version: VERSION, askSecret,
  out: (t) => process.stdout.write(`${t}\n`), err: (t) => process.stderr.write(`${t}\n`),
  serve: async (port, open) => {
    // The stand-in only appears when somebody asks for it, so nobody mistakes it for a cloud.
    const adapters = [google(), tidb(), neon(), turso(), cloudflare(), backblaze(), ...(process.env['SKYRIG_STAND_IN'] === '1' ? [Object.assign(new MockCloud(), { alwaysHealthy: true }).adapter()] : [])];
    const d = await startDaemon({ port, adapters, mcp: { command: self.command, args: [...self.args, 'mcp', 'serve'] }, ...(webDir ? { webDir } : {}) });
    process.stdout.write(`Skyrig is running at ${d.url}\nStop it with Ctrl+C. Apps that are online stay online.\n`);
    if (open) openWindow(d.url);
    await new Promise<void>((r) => { process.once('SIGINT', () => r()); process.once('SIGTERM', () => r()); });
    await d.stop();
  },
  mcp: async (client) => {
    const server = createMcp(client, VERSION);
    const closed = new Promise<void>((r) => { server.server.onclose = () => r(); process.stdin.once('end', () => r()); });
    await server.connect(new StdioServerTransport());
    await closed;
  },
});
