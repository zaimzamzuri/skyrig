import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { runCli } from '@skyrig/cli';
import { SkyrigClient } from '@skyrig/client';
import { OsVault, memoryEntries } from '@skyrig/credential-vault';
import { startDaemon } from '@skyrig/daemon';
import { Redactor } from '@skyrig/logging';
import { createMcp } from '@skyrig/mcp';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { MockCloud } from '@skyrig/provider-mock';

const PASS = 'a long enough phrase';
let home: string; let d: Awaited<ReturnType<typeof startDaemon>>; let cloud: MockCloud;
const vault = new OsVault(memoryEntries(), new Redactor());
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'skyrig-')); cloud = new MockCloud();
  d = await startDaemon({ home, port: 0, adapters: [cloud.adapter()], entries: memoryEntries(), probe: async () => ({ ok: true, note: 'ok' }) });
});
afterEach(async () => { await d.stop(); rmSync(home, { recursive: true, force: true }); });

async function cli(...argv: string[]) {
  let out = ''; let err = ''; let asked = 0;
  const code = await runCli(argv, { home, vault, version: '0.0.0', out: (t) => { out += `${t}\n`; }, err: (t) => { err += `${t}\n`; }, askSecret: async () => { asked++; return PASS; }, serve: async () => undefined, mcp: async () => undefined, pause: async () => new Promise((r) => setTimeout(r, 5)) });
  return { code, out, err, asked };
}
async function owner() {
  const r = await fetch(`${d.url}/api/v1/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passphrase: PASS }) });
  const h = { cookie: r.headers.get('set-cookie')!.split(';')[0]!, 'x-skyrig': '1' };
  const c = new SkyrigClient(d.url);
  return { post: <T,>(p: string, b: unknown = {}) => c.post<T>(p, b, h), approve: async (id: string) => { const k = await c.post<{ key: string }>('/keys', { label: 'r', role: 'reader' }, h); const plan = await new SkyrigClient(d.url, k.key).get<{ hash: string }>(`/plans/${id}`); await c.post(`/plans/${id}/approve`, { hash: plan.hash }, h); } };
}
const stack = 'apiVersion: skyrig/v1\nkind: StackBlueprint\nmetadata: { name: my-stack, version: 1 }\nspec:\n  policies: {}\n  region: {}\n  compute: { runtime: php, preferredProviders: [mock] }\n  database: { engine: mysql, preferredProviders: [mock] }\n';

describe('command line', () => {
  it('goes from login to a checked app, with the owner in between', async () => {
    expect(await cli('projects')).toMatchObject({ code: 1, err: expect.stringContaining('skyrig login') });
    expect(await cli('login', '--url', d.url)).toMatchObject({ code: 0, asked: 1 });
    expect(readFileSync(join(home, 'cli.json'), 'utf8')).not.toMatch(/sky_|long enough/);
    const o = await owner();
    await o.post('/providers/connect', { provider: 'mock', secret: 'mock-key-for-tests' });
    writeFileSync(join(home, 'stack.yaml'), stack);
    expect((await cli('save', join(home, 'stack.yaml'))).out).toContain('version 1');
    expect((await cli('new', 'shop')).code).toBe(0);
    const seen = await cli('plan', 'shop', '--stack', 'my-stack', '--image', 'example/app:1');
    expect(seen.out).toContain('Nothing real will be created');
    const id = /skyrig apply (\S+)/.exec(seen.out)![1]!;
    expect(await cli('apply', id)).toMatchObject({ code: 1, err: expect.stringContaining('approve') });
    await o.approve(id);
    const done = await cli('apply', id);
    expect(done).toMatchObject({ code: 0, err: '' });
    expect(done.out).toContain('Online and checked: https://shop-production');
    const [app] = JSON.parse((await cli('--json', 'deployments')).out);
    expect((await cli('logs', app.id)).out).toContain('A line from the stand-in');
  });
  it('explains mistakes, and says when Skyrig is not there', async () => {
    await cli('login', '--url', d.url);
    writeFileSync(join(home, 'bad.yaml'), stack.replace('runtime: php', 'runtime: cobol'));
    expect(await cli('save', join(home, 'bad.yaml'))).toMatchObject({ code: 1, err: expect.stringContaining('spec.compute.runtime') });
    expect(await cli('save', 'nothing.yaml')).toMatchObject({ code: 1, err: expect.stringContaining('not found') });
    expect(await cli('login', '--url', 'http://example.com')).toMatchObject({ code: 1, asked: 0 });
    expect(await cli('login', '--url', 'http://127.0.0.1:9')).toMatchObject({ code: 1, err: expect.stringContaining('not running'), asked: 0 });
  });
});

describe('MCP', () => {
  it('lets an agent do everything but approve', async () => {
    const o = await fetch(`${d.url}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passphrase: PASS }) }).then(owner);
    await o.post('/providers/connect', { provider: 'mock', secret: 'mock-key-for-tests' });
    const { key } = await o.post<{ key: string }>('/keys', { label: 'agent', role: 'agent' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const server = createMcp(new SkyrigClient(d.url, key), '0.0.0');
    const agent = new Client({ name: 'test', version: '1' });
    await Promise.all([server.connect(a), agent.connect(b)]);
    const use = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await agent.callTool({ name: `skyrig_${name}`, arguments: args }) as { isError?: boolean; content: { text: string }[] };
      return { failed: r.isError === true, data: JSON.parse(r.content[0]!.text) };
    };
    const names = (await agent.listTools()).tools.map((t) => t.name);
    expect(names).toHaveLength(23);
    expect(names.join()).not.toMatch(/approve|connect|key|shell/);
    const projectId = (await use('create_project', { name: 'shop' })).data.id;
    const blueprintId = (await use('save_blueprint', { manifest: stack })).data.id;
    expect((await use('list_choices')).data).toMatchObject({ frameworks: expect.arrayContaining([expect.objectContaining({ id: 'laravel', runtime: 'php' })]), readyMade: expect.any(Array) });
    expect((await use('choose_level', { level: 3, answers: { name: 'mine', runtime: 'ruby', engine: 'postgresql' } })).data.needs).toEqual(['google-cloud-run', 'neon']);
    expect((await use('list_settings', { projectId })).data).toMatchObject({ names: [] });
    expect((await use('list_backups', { projectId })).data).toEqual({ backups: null, goBack: null });
    expect((await use('plan_restore', { projectId })).data.message).toMatch(/either a backup or a time/);
    expect((await use('plan_deployment', { projectId, blueprintId })).data.message).toMatch(/either an image or a directory/);
    const plan = (await use('plan_deployment', { projectId, blueprintId, image: 'example/app:1' })).data;
    expect(plan.next).toContain('has to approve');
    expect(await use('apply_plan', { planId: plan.id })).toMatchObject({ failed: true, data: { code: 'APPROVAL_REQUIRED' } });
    expect(cloud.things.size).toBe(0);
    await o.approve(plan.id);
    const { operationId } = (await use('apply_plan', { planId: plan.id, requestId: 'request-0001' })).data;
    expect((await use('apply_plan', { planId: plan.id, requestId: 'request-0001' })).data.operationId).toBe(operationId);
    let op = (await use('get_operation', { operationId })).data;
    for (let i = 0; i < 100 && op.state !== 'SUCCEEDED'; i++) { await new Promise((r) => setTimeout(r, 10)); op = (await use('get_operation', { operationId })).data; }
    expect(op.state).toBe('SUCCEEDED');
    expect(JSON.stringify([(await use('list_providers')).data, (await use('list_resources', { projectId })).data])).not.toMatch(/mock-key-for-tests|mock-password/);
    expect((await use('list_operations')).data).toHaveLength(1);
    expect((await use('get_events', { operationId })).data.length).toBeGreaterThan(0);
    await agent.close();
  });
  it('answers at an address too, but only to a key, and not to a browser', async () => {
    const o = await fetch(`${d.url}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passphrase: PASS }) }).then(owner);
    const { key } = await o.post<{ key: string }>('/keys', { label: 'reader', role: 'reader' });
    const agent = new Client({ name: 'test', version: '1' });
    await agent.connect(new StreamableHTTPClientTransport(new URL(`${d.url}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }) as never);
    expect((await agent.listTools()).tools).toHaveLength(23);
    expect(await agent.callTool({ name: 'skyrig_create_project', arguments: { name: 'shop' } })).toMatchObject({ isError: true });
    await agent.close();
    const ask = (headers: Record<string, string>) => fetch(`${d.url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }).then((r) => r.status);
    expect([await ask({}), await ask({ authorization: `Bearer sky_${'a'.repeat(43)}` }), await ask({ authorization: `Bearer ${key}`, origin: 'https://example.com' })]).toEqual([401, 401, 403]);
  });
});
