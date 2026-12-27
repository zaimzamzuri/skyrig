import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Engine } from '@skyrig/core';
import { OsVault, memoryEntries } from '@skyrig/credential-vault';
import { Auth, createServer } from '@skyrig/daemon';
import { Logger, Redactor } from '@skyrig/logging';
import { Store } from '@skyrig/persistence';
import { MockCloud } from '@skyrig/provider-mock';

const PASS = 'a long enough phrase';
let store: Store; let base: string; let app: ReturnType<typeof createServer>; let engine: Engine; let log = '';
beforeEach(async () => {
  log = '';
  store = new Store(':memory:');
  const redactor = new Redactor();
  const adapters = [new MockCloud().adapter()];
  engine = new Engine({ store, vault: new OsVault(memoryEntries(), redactor), adapters, redactor, probe: async () => ({ ok: true, note: 'ok' }) });
  const logger = new Logger(new Writable({ write(c, _e, d) { log += c; d(); } }), redactor);
  app = createServer({ engine, store, auth: new Auth(store), adapters, version: '0.0.0', logger });
  base = await app.listen({ host: '127.0.0.1', port: 0 });
});
afterEach(async () => { await engine.idle(); await app.close(); store.close(); });

type Reply = { status: number; body: any; cookie: string };
async function call(path: string, o: { body?: unknown; headers?: Record<string, string>; method?: string } = {}): Promise<Reply> {
  const r = await fetch(`${base}/api/v1${path}`, {
    method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), headers: { ...(o.body === undefined ? {} : { 'content-type': 'application/json' }), ...o.headers },
    ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }),
  });
  return { status: r.status, body: await r.json(), cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]! };
}
async function owner() { const r = await call('/setup', { body: { passphrase: PASS } }); return { cookie: r.cookie, 'x-skyrig': '1' }; }
async function key(o: Record<string, string>, role = 'agent', projectId: string | null = null) {
  return { authorization: `Bearer ${(await call('/keys', { body: { label: 'test', role, projectId }, headers: o })).body.data.key}` };
}
const manifest = `apiVersion: skyrig/v1\nkind: StackBlueprint\nmetadata: { name: my-stack, version: 1 }\nspec:\n  policies: {}\n  region: {}\n  compute: { runtime: php, preferredProviders: [mock] }\n  database: { engine: mysql, preferredProviders: [mock] }\n`;

describe('who may come in', () => {
  it('answers health to anyone and nothing else without a key', async () => {
    expect((await call('/health')).body).toMatchObject({ success: true, data: { status: 'ok', setUp: false } });
    const spec = (await call('/openapi.json')).body.paths as Record<string, Record<string, { security?: unknown[] }>>;
    let checked = 0;
    for (const [p, methods] of Object.entries(spec)) for (const [m, d] of Object.entries(methods)) {
      if (d.security) continue;
      const r = await call(p.replace(/\{\w+\}/g, 'x'), m === 'post' ? { body: {} } : {});
      expect([p, r.status, r.body.error.code]).toEqual([p, 401, 'AUTH_REQUIRED']);
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });
  it('turns other websites and other host names away', async () => {
    const o = await owner();
    expect((await call('/projects', { headers: { ...o, origin: 'https://evil.example' } })).status).toBe(403);
    expect((await call('/projects', { headers: { ...o, 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await call('/projects', { body: { name: 'shop' }, headers: { cookie: o.cookie } })).body.error.message).toMatch(/x-skyrig/);
    const r = await app.inject({ url: '/api/v1/health', headers: { host: 'evil.example' } });
    expect(r.statusCode).toBe(403);
  });
  it('has one owner, and slows down guessing', async () => {
    await owner();
    expect((await call('/setup', { body: { passphrase: 'another long phrase' } })).status).toBe(403);
    const tries = await Promise.all(Array.from({ length: 8 }, () => call('/session', { body: { passphrase: 'wrong wrong wrong' } })));
    expect(tries.filter((t) => t.status === 401).length).toBeLessThanOrEqual(5);
    expect(tries.some((t) => t.status === 429)).toBe(true);
    expect((await call('/session', { body: { passphrase: PASS } })).status).toBe(429);
  });
  it('ends a session and a key at once', async () => {
    const o = await owner(); const a = await key(o);
    expect((await call('/projects', { headers: a })).status).toBe(200);
    const id = (await call('/keys', { headers: o })).body.data[0].id;
    await call(`/keys/${id}/revoke`, { body: {}, headers: o });
    expect((await call('/projects', { headers: a })).status).toBe(401);
    await call('/session/end', { body: {}, headers: o });
    expect((await call('/projects', { headers: o })).status).toBe(401);
  });
});

describe('the whole way over the API', () => {
  it('lets an agent plan and apply, but only the owner approve', async () => {
    const o = await owner(); const a = await key(o); const r = await key(o, 'reader');
    expect((await call('/providers/connect', { body: { provider: 'mock', secret: 'mock-key-for-tests' }, headers: a })).status).toBe(403);
    expect((await call('/providers/connect', { body: { provider: 'mock', secret: 'mock-key-for-tests' }, headers: o })).status).toBe(200);
    const projectId = (await call('/projects', { body: { name: 'shop' }, headers: a })).body.data.id;
    const blueprintId = (await call('/blueprints', { body: { manifest }, headers: a })).body.data.id;
    const ask = { projectId, blueprintId, source: { image: 'example/app:1' } };
    expect((await call('/plans', { body: ask, headers: r })).status).toBe(403);
    const plan = (await call('/plans', { body: ask, headers: a })).body.data;
    const go = { body: {}, headers: { ...a, 'idempotency-key': 'key-00000001' } };
    expect((await call(`/plans/${plan.id}/apply`, go)).body.error.code).toBe('APPROVAL_REQUIRED');
    expect((await call(`/plans/${plan.id}/approve`, { body: { hash: plan.hash }, headers: a })).status).toBe(403);
    expect((await call(`/plans/${plan.id}/approve`, { body: { hash: plan.hash }, headers: o })).status).toBe(200);
    const one = (await call(`/plans/${plan.id}/apply`, go)).body.data.operationId;
    expect((await call(`/plans/${plan.id}/apply`, go)).body.data.operationId).toBe(one);
    await engine.idle();
    expect((await call(`/operations/${one}`, { headers: r })).body.data.state).toBe('SUCCEEDED');
    expect((await call(`/operations/${one}/events`, { headers: r })).body.data.map((e: { message: string }) => e.message)).toEqual(['RUNNING', 'VERIFYING', 'SUCCEEDED']);
    const everything = JSON.stringify([await call('/audit', { headers: o }), await call('/providers', { headers: o }), await call(`/projects/${projectId}/resources`, { headers: o }), log]);
    expect(everything).toContain('plan.approve');
    expect(everything).not.toMatch(/mock-key-for-tests|mock-password/);
  });
  it('keeps a key of one project out of the others', async () => {
    const o = await owner();
    const mine = (await call('/projects', { body: { name: 'mine' }, headers: o })).body.data.id;
    const other = (await call('/projects', { body: { name: 'other' }, headers: o })).body.data.id;
    const k = await key(o, 'agent', mine);
    expect((await call('/projects', { headers: k })).body.data.map((p: { name: string }) => p.name)).toEqual(['mine']);
    expect((await call(`/projects/${other}/resources`, { headers: k })).status).toBe(404);
    expect((await call('/projects', { body: { name: 'third' }, headers: k })).status).toBe(403);
  });
  it('explains bad input without repeating it', async () => {
    const o = await owner();
    const r = await call('/blueprints', { body: { manifest: manifest.replace('engine: mysql', 'engine: mysql, password: hunter2') }, headers: o });
    expect(r.status).toBe(400);
    expect(r.body.error.details.issues[0].path).toBe('spec.database');
    expect(JSON.stringify(r.body)).not.toContain('hunter2');
    const bad = await fetch(`${base}/api/v1/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{broken' });
    expect(bad.status).toBe(400);
  });
});

describe('the guided setup', () => {
  it('says plainly that there is nothing, for an app without a backup', async () => {
    const o = await owner(); const p = await call('/projects', { body: { name: 'shop' }, headers: o });
    for (const what of ['backups', 'rewind']) expect((await call(`/projects/${p.body.data.id}/${what}`, { headers: o })).body.data).toBeNull();
  });
  it('makes a stack for Cloudflare alone at every level above a static site, and never promises a copy elsewhere', async () => {
    const o = await owner();
    for (const level of [2, 3, 4, 5]) {
      const r = await call('/levels', { body: { level, answers: { name: `js-${level}`, runtime: 'workers', engine: 'postgresql', every: 'week' } }, headers: o }); expect(r.body.data.needs).toEqual(['cloudflare']);
      const { spec } = (await call('/blueprints', { headers: o })).body.data.find((x: any) => x.name === `js-${level}`).manifest;
      expect([spec.compute.runtime, spec.database?.engine, spec.backup, spec.balancer]).toEqual(['workers', level === 2 ? undefined : 'sqlite', undefined, undefined]);
    }
  });
  it('turns answers into a stack, says which clouds it needs, and touches none', async () => {
    const o = await owner(); const levels = (await call('/levels', { headers: o })).body.data;
    expect(levels.levels).toHaveLength(5);
    const real = (await call('/levels', { body: { level: 5, answers: { name: 'shop', files: true } }, headers: o })).body.data;
    expect(real.needs.sort()).toEqual(['backblaze-b2', 'cloudflare', 'google-cloud-run', 'tidb-cloud']);
    expect((await call('/levels', { body: { level: 5, answers: { name: 'shop' }, practice: true }, headers: o })).body.data).toMatchObject({ id: real.id, version: 2, needs: ['mock'] });
    expect((await call('/levels', { body: { level: 9 }, headers: o })).status).toBe(400);
    expect((await call('/projects/x/recovery-key', { headers: await key(o) })).status).toBe(403);
  });
});
