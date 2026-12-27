import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Command, CommanderError } from 'commander';
import { SkyrigClient, part } from '@skyrig/client';
import { SkyrigError, isSettled, type OperationState } from '@skyrig/contracts';
import { newRef, type Vault } from '@skyrig/credential-vault';

export interface CliParts {
  home: string; vault: Vault; version: string; out: (text: string) => void; err: (text: string) => void;
  /** Asks a person. It must fail when nobody sits at the keyboard. */
  askSecret: (question: string) => Promise<string>;
  serve: (port: number, open: boolean) => Promise<void>; mcp: (client: SkyrigClient) => Promise<void>; pause?: (ms: number) => Promise<void>;
  /** How another program starts this one. Not every program finds a command by its name on Windows. */
  self?: { command: string; args: string[] };
}
interface Config { url: string; keyRef: string }
type Row = Record<string, unknown>;

export async function runCli(argv: readonly string[], p: CliParts): Promise<number> {
  const file = join(p.home, 'cli.json');
  const pause = p.pause ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const config = (): Config | null => { try { return JSON.parse(readFileSync(file, 'utf8')) as Config; } catch { return null; } };
  const client = async (): Promise<SkyrigClient> => {
    const c = config();
    if (!c) throw new SkyrigError('AUTH_REQUIRED', 'This command line has no key yet. Run: skyrig login');
    return new SkyrigClient(c.url, await p.vault.get(c.keyRef));
  };
  const program = new Command('skyrig').description('Your apps on your own free cloud accounts.').version(p.version).option('--json', 'answer in JSON')
    .exitOverride().configureOutput({ writeOut: (t) => p.out(t.trimEnd()), writeErr: (t) => p.err(t.trimEnd()) });
  const json = () => program.opts<{ json?: boolean }>().json === true;
  const show = (data: unknown, text: () => string) => p.out(json() ? JSON.stringify(data, null, 2) : text());
  const table = (rows: Row[], keys: string[], empty: string): string => {
    if (rows.length === 0) return empty;
    const cells = [keys, ...rows.map((r) => keys.map((k) => String(r[k] ?? '-')))];
    const width = keys.map((_, i) => Math.max(...cells.map((c) => c[i]!.length)));
    return cells.map((c) => c.map((x, i) => x.padEnd(width[i]!)).join('  ').trimEnd()).join('\n');
  };
  const list = (name: string, about: string, path: string, keys: string[], empty: string) =>
    program.command(name).description(about).action(async () => { const rows = await (await client()).get<Row[]>(path); show(rows, () => table(rows, keys, empty)); });
  const byName = async (c: SkyrigClient, path: string, name: string, what: string): Promise<string> => {
    const hit = (await c.get<{ id: string; name: string }[]>(path)).find((x) => x.name === name || x.id === name);
    if (!hit) throw new SkyrigError('RESOURCE_NOT_FOUND', `There is no ${what} called ${name}.`);
    return hit.id;
  };
  const follow = async (c: SkyrigClient, id: string): Promise<void> => {
    for (let last = ''; ;) {
      const o = await c.get<{ state: OperationState; currentStep: string | null; error: { message: string } | null; deployment: { url: string } | null }>(`/operations/${part(id)}`);
      const line = `${o.state}${o.currentStep && !isSettled(o.state) ? ` (${o.currentStep})` : ''}`;
      if (line !== last && !json()) p.out(line);
      last = line;
      if (isSettled(o.state)) {
        if (json()) p.out(JSON.stringify(o, null, 2));
        if (o.state !== 'SUCCEEDED') throw new SkyrigError('DEPLOYMENT_FAILED', o.error?.message ?? `It ended as ${o.state}.`, { details: { operationId: id } });
        if (!json()) p.out(`Online and checked: ${o.deployment?.url}`);
        return;
      }
      await pause(1000);
    }
  };

  program.command('start').description('Start Skyrig here; stop it with Ctrl+C').option('--port <number>', 'port on this computer', '8787').option('--no-open', 'do not open the window in the browser').action(async (o: { port: string; open: boolean }) => {
    const port = Number(o.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new SkyrigError('VALIDATION_FAILED', 'This is not a port number.');
    await p.serve(port, o.open);
  });
  program.command('login').description('Give this command line a key of its own').option('--url <url>', 'address of Skyrig', 'http://127.0.0.1:8787').action(async (o: { url: string }) => {
    const { hostname } = new URL(o.url);
    if (hostname !== '127.0.0.1' && hostname !== 'localhost') throw new SkyrigError('VALIDATION_FAILED', 'Skyrig only runs on this computer.');
    const h = await new SkyrigClient(o.url).get<{ setUp: boolean }>('/health');
    const passphrase = await p.askSecret(h.setUp ? 'Your passphrase: ' : 'Choose a passphrase, at least 10 characters: ');
    const r = await fetch(`${o.url}/api/v1/${h.setUp ? 'session' : 'setup'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passphrase }) });
    const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
    if (!r.ok) throw new SkyrigError('AUTH_REQUIRED', ((await r.json()) as { error: { message: string } }).error.message);
    const c = new SkyrigClient(o.url);
    const session = { cookie, 'x-skyrig': '1' };
    try {
      const { key } = await c.post<{ key: string }>('/keys', { label: 'Command line', role: 'agent' }, session);
      const keyRef = config()?.keyRef ?? newRef('cli');
      await p.vault.put(keyRef, key);
      mkdirSync(p.home, { recursive: true });
      writeFileSync(file, JSON.stringify({ url: o.url, keyRef }), { mode: 0o600 });
    } finally { await c.post('/session/end', {}, session); }
    p.out('Done. This command line can plan and deploy. Approving stays in the Skyrig window.');
  });
  program.command('status').description('Is Skyrig running?').option('--url <url>', 'address of Skyrig').action(async (o: { url?: string }) => { const h = await new SkyrigClient(o.url ?? config()?.url ?? 'http://127.0.0.1:8787').get<Row>('/health'); show(h, () => `Skyrig ${String(h['version'])} is running.`); });
  list('providers', 'Providers', '/providers', ['id', 'name'], 'No providers.');
  list('projects', 'Projects', '/projects', ['name', 'id'], 'No projects yet. Make one with: skyrig new <name>');
  list('stacks', 'Saved stacks', '/blueprints', ['name', 'version'], 'No stacks yet. Save one with: skyrig save <file>');
  list('deployments', 'Deployed apps', '/deployments', ['id', 'environment', 'health', 'url'], 'Nothing is deployed yet.');
  list('operations', 'Latest operations', '/operations', ['id', 'state', 'createdAt'], 'Nothing has run yet.');
  program.command('quotas').description('How much of the free amounts is used').action(async () => {
    const rows = await (await client()).get<Row[]>('/quotas');
    show(rows, () => table(rows.map((r) => ({ ...r, used: r['observedUsage'] ?? r['estimatedUsage'] ?? 'not known', limit: r['limit'] ?? 'not known' })), ['serviceId', 'metric', 'used', 'limit', 'unit', 'confidence'], 'Nothing was measured yet.'));
  });
  program.command('new <name>').description('Start a project').action(async (name: string) => { const r = await (await client()).post<{ id: string }>('/projects', { name }); show(r, () => `Project ${name} is ready.`); });
  program.command('save <file>').description('Save a stack from a YAML file').action(async (f: string) => { const r = await (await client()).post<{ version: number }>('/blueprints', { manifest: readFileSync(resolve(f), 'utf8') }); show(r, () => `Saved as version ${r.version}.`); });
  program.command('plan <project>').description('Show what a deployment would do; creates nothing').option('--stack <name>', 'saved stack; without it your favourite one').option('--image <image>', 'ready container image')
    .option('--dir <folder>', 'folder of the app', '.').option('--env <name>', 'environment', 'production').action(async (project: string, o: { stack?: string; image?: string; dir: string; env: string }) => {
      const c = await client();
      const plan = await c.post<{ id: string; body: { steps: { title: string }[]; costNote: string; risks: string[]; usesMock: boolean; settings: { names: string[] } } }>('/plans', {
        projectId: await byName(c, '/projects', project, 'project'), ...(o.stack ? { blueprintId: await byName(c, '/blueprints', o.stack, 'stack') } : {}), environment: o.env, source: o.image ? { image: o.image } : { directory: resolve(o.dir) },
      });
      show(plan, () => [...(plan.body.usesMock ? ['This plan uses the stand-in cloud. Nothing real will be created.'] : []), ...plan.body.steps.map((s, i) => `${i + 1}. ${s.title}`), ...(plan.body.settings.names.length > 0 ? [`Settings of the app: ${plan.body.settings.names.join(', ')}`] : []), `Cost: ${plan.body.costNote}`, ...plan.body.risks.map((r) => `Mind: ${r}`),
        '', `Approve it at ${c.url}/#/plans/${plan.id}`, `Then run: skyrig apply ${plan.id}`].join('\n'));
    });
  program.command('apply <plan>').description('Carry out an approved plan and wait for the result').option('--request <id>', 'use the same id to repeat safely').action(async (id: string, o: { request?: string }) => {
    const c = await client();
    await follow(c, (await c.post<{ operationId: string }>(`/plans/${part(id)}/apply`, {}, { 'idempotency-key': o.request ?? randomUUID() })).operationId);
  });
  program.command('watch <operation>').description('Follow an operation').action(async (id: string) => follow(await client(), id));
  program.command('logs <deployment>').description('The latest lines an app wrote').action(async (id: string) => { const rows = await (await client()).get<{ at: string; text: string }[]>(`/deployments/${part(id)}/logs`); show(rows, () => rows.map((r) => `${r.at}  ${r.text}`).join('\n') || 'The app wrote nothing yet.'); });
  program.command('cancel <operation>').description('Stop after the current step; what exists stays').action(async (id: string) => { await (await client()).post(`/operations/${part(id)}/cancel`); p.out('It stops after the current step.'); });
  program.command('retry <operation>').description('Go on with something that failed').action(async (id: string) => { const c = await client(); await c.post(`/operations/${part(id)}/retry`); await follow(c, id); });
  const mcp = program.command('mcp').description('For Claude Code, Cursor and other coding agents');
  mcp.command('serve').description('Speak MCP over standard input and output').action(async () => p.mcp(await client()));
  mcp.command('config').description('Print the settings for an MCP client').action(() => p.out(JSON.stringify({ mcpServers: { skyrig: { command: p.self?.command ?? 'skyrig', args: [...(p.self?.args ?? []), 'mcp', 'serve'] } } }, null, 2)));

  try {
    await program.parseAsync(['node', 'skyrig', ...argv]);
    return 0;
  } catch (e) {
    if (e instanceof CommanderError) return e.exitCode;
    const body = e instanceof SkyrigError ? e.toBody() : { code: 'INTERNAL_ERROR', message: e instanceof Error && 'code' in e && e.code === 'ENOENT' ? 'This file was not found.' : 'Something went wrong inside Skyrig.', details: {} };
    p.err(json() ? JSON.stringify({ error: body }, null, 2) : [body.message, ...((body.details as { issues?: { path: string; message: string }[] }).issues ?? []).map((i) => `  ${i.path}: ${i.message}`)].join('\n'));
    return 1;
  }
}
