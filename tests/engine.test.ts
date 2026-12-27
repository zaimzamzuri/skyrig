import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SkyrigError, type QuotaObservation } from '@skyrig/contracts';
import { Engine, type Actor } from '@skyrig/core';
import { OsVault, memoryEntries } from '@skyrig/credential-vault';
import { Redactor } from '@skyrig/logging';
import { Store } from '@skyrig/persistence';
import { MockCloud, mockCapability } from '@skyrig/provider-mock';
import type { Capability } from '@skyrig/provider-sdk';

const owner: Actor = { id: 'owner', role: 'owner' };
const agent: Actor = { id: 'claude', role: 'agent' };
let dir: string;
let open: Store[] = [];
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'skyrig-')); });
afterEach(() => { for (const s of open) try { s.close(); } catch { /* closed by the test */ } open = []; rmSync(dir, { recursive: true, force: true }); });

const stack = (over: Record<string, unknown> = {}) => ({
  apiVersion: 'skyrig/v1', kind: 'StackBlueprint', metadata: { name: 'my-stack', version: 1 },
  spec: {
    policies: {}, region: {}, compute: { runtime: 'php', preferredProviders: ['mock'] },
    database: { engine: 'mysql', preferredProviders: ['mock'] }, storage: { preferredProviders: ['mock'] }, ...over,
  },
});
async function world(o: { capabilities?: Capability[]; healthy?: (url: string) => boolean; now?: () => Date } = {}) {
  const cloud = new MockCloud();
  const keys = new Map<string, Uint8Array>();
  const file = join(dir, 'skyrig.db');
  const boot = () => {
    const store = new Store(file); open.push(store);
    const redactor = new Redactor();
    const engine = new Engine({
      store, vault: new OsVault(memoryEntries(keys), redactor), adapters: [cloud.adapter(o.capabilities)], redactor,
      probe: async (u) => (o.healthy?.(u) ?? true) ? { ok: true, note: 'ok' } : { ok: false, note: 'status 500' }, ...(o.now ? { now: o.now } : {}),
    });
    return { store, engine };
  };
  const a = boot();
  const [acc] = await a.engine.connect(owner, 'mock', 'mock-key-for-tests');
  const projectId = a.engine.createProject(owner, 'shop');
  const ready = (over = {}) => {
    const b = a.engine.saveBlueprint(owner, 'x', stack(over));
    return a.engine.plan(agent, { projectId, blueprintId: b.id, environment: 'production', source: { image: 'example/app@sha256:1' } });
  };
  return { cloud, keys, file, boot, ...a, accountId: acc!.accountId, projectId, ready };
}

describe('from plan to app', () => {
  it('plans without touching the cloud, then builds what was approved', async () => {
    const w = await world();
    const p = w.ready();
    expect(w.cloud.calls).toEqual(['authenticate']);
    expect(p.body).toMatchObject({ usesMock: true, costUSD: 0 });
    expect(p.body.steps.map((s) => [s.id, s.action])).toEqual([['database', 'create'], ['storage', 'create'], ['compute', 'deploy']]);
    w.engine.approve(owner, p.id, p.hash);
    const id = w.engine.apply(agent, p.id, 'key-00000001');
    await w.engine.idle();
    expect(w.engine.operation(id)).toMatchObject({ state: 'SUCCEEDED', error: null, deployment: { health: 'healthy' } });
    expect(w.cloud.seenEnv[0]).toMatchObject({ APP_ENV: 'production', DB_PASSWORD: expect.stringContaining('mock-password'), S3_BUCKET: expect.any(String) });
  });
  it('keeps every secret out of the database file', async () => {
    const w = await world();
    const p = w.ready();
    w.engine.approve(owner, p.id, p.hash); w.engine.apply(agent, p.id, 'key-00000001');
    await w.engine.idle();
    const dump = (w.store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[])
      .map((t) => JSON.stringify(w.store.db.prepare(`SELECT * FROM ${t.name}`).all())).join('\n');
    expect(dump).toContain('my-stack');
    expect(dump).not.toMatch(/mock-key-for-tests|mock-password|mock-storage-key/);
  });
  it('uses the same database again for the next deployment', async () => {
    const w = await world();
    for (const k of ['key-00000001', 'key-00000002']) {
      const p = w.ready();
      w.engine.approve(owner, p.id, p.hash); w.engine.apply(owner, p.id, k);
      await w.engine.idle();
    }
    expect(w.cloud.calls.filter((c) => c === 'database.create')).toHaveLength(1);
    expect(w.cloud.seenEnv[1]).toEqual(w.cloud.seenEnv[0]);
  });
});

describe('the stop switch and the favourite stack', () => {
  it('starts nothing while it is on, and only the owner can turn it', async () => {
    const w = await world(); const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    expect(() => w.engine.setPaused(agent, true)).toThrow(/Only the owner/);
    w.engine.setPaused(owner, true); const before = w.cloud.calls.length;
    expect(() => w.engine.apply(agent, p.id, 'key-00000001')).toThrow(/stopped all changes/);
    expect(w.cloud.calls).toHaveLength(before);
    expect(() => w.engine.setPaused(agent, false)).toThrow(/Only the owner/);
    w.engine.setPaused(owner, false); w.engine.apply(agent, p.id, 'key-00000001'); await w.engine.idle();
    expect(w.store.db.prepare('SELECT count(*) n FROM deployments').get()).toEqual({ n: 1 });
  });
  it('stops running work after its current step', async () => {
    const w = await world(); const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    const op = w.engine.apply(owner, p.id, 'key-00000001'); w.engine.setPaused(owner, true); await w.engine.idle();
    expect(w.engine.operation(op).state).toBe('CANCELLED');
    expect(() => w.engine.retry(owner, op)).toThrow(/stopped all changes/);
  });
  it('uses the favourite when no stack is named, and has only one', async () => {
    const w = await world(); const p = w.ready(); const { blueprint_id: id } = w.store.db.prepare('SELECT blueprint_id FROM plans WHERE id = ?').get(p.id) as { blueprint_id: string };
    const ask = () => w.engine.plan(agent, { projectId: p.body.projectId, environment: 'production', source: p.body.source });
    expect(ask).toThrow(/Name a stack/);
    expect(() => w.engine.setDefault(agent, id)).toThrow(/Only the owner/);
    w.engine.setDefault(owner, id); w.engine.setDefault(owner, id);
    expect(ask().body.projectId).toBe(p.body.projectId);
    expect(w.store.db.prepare('SELECT count(*) n FROM blueprints WHERE is_default = 1').get()).toEqual({ n: 1 });
  });
});

describe('settings of the app', () => {
  const APP = 'base64:a-secret-of-the-app';
  it('reach the app, never win over what Skyrig made, and stay out of the database', async () => {
    const w = await world();
    const r = await w.engine.setSettings(owner, w.projectId, 'production', { APP_KEY: APP, DB_HOST: '127.0.0.1', PORT: '80' });
    expect(r).toEqual({ version: 1, names: ['APP_KEY', 'DB_HOST'], skipped: ['PORT'] });
    const p = w.ready(); expect(p.body.settings.names).toEqual(['APP_KEY', 'DB_HOST']);
    w.engine.approve(owner, p.id, p.hash); w.engine.apply(agent, p.id, 'key-00000001'); await w.engine.idle();
    expect(w.cloud.seenEnv[0]).toMatchObject({ APP_KEY: APP, DB_HOST: expect.stringContaining('.mock.invalid') });
    expect(w.cloud.seenEnv[0]).not.toHaveProperty('PORT');
    const dump = (w.store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => JSON.stringify(w.store.db.prepare(`SELECT * FROM ${t.name}`).all())).join();
    expect(dump).toContain('APP_KEY'); expect(dump).not.toContain(APP);
    w.cloud.logLine = `key is ${APP}`; const { id } = w.store.db.prepare('SELECT id FROM deployments').get() as { id: string };
    expect((await w.engine.logs(id))[0]!.text).toBe('key is [hidden]');
  });
  it('make an earlier plan and its approval worthless', async () => {
    const w = await world(); const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    await w.engine.setSettings(owner, w.projectId, 'production', { APP_KEY: APP });
    expect(() => w.engine.apply(agent, p.id, 'key-00000001')).toThrow(/settings of the app were changed/);
  });
  it('belong to the owner and to one environment, and leave nothing behind in the key store', async () => {
    const w = await world(); const before = w.keys.size;
    await expect(w.engine.setSettings(agent, w.projectId, 'production', { A: 'b' })).rejects.toThrow(/Only the owner/);
    await expect(w.engine.setSettings(owner, w.projectId, 'production', { 'A B': 'c' })).rejects.toThrow(/not allowed/);
    await w.engine.setSettings(owner, w.projectId, 'production', { A: 'one' }); const one = w.keys.size;
    await w.engine.setSettings(owner, w.projectId, 'production', { B: 'two', A: null });
    expect(w.keys.size).toBe(one); expect(one).toBeGreaterThan(before);
    expect(w.engine.settings(w.projectId, 'production')).toEqual({ version: 2, names: ['B'] });
    expect(w.engine.settings(w.projectId, 'preview')).toEqual({ version: 0, names: [] });
  });
});

describe('afterwards', () => {
  const twice = async (healthy: () => boolean = () => true) => {
    const w = await world({ healthy });
    for (const k of ['key-00000001', 'key-00000002']) { const p = w.ready(); w.engine.approve(owner, p.id, p.hash); w.engine.apply(owner, p.id, k); await w.engine.idle(); }
    return { ...w, rows: () => w.store.db.prepare('SELECT id, revision, health FROM deployments ORDER BY rowid').all() as { id: string; revision: string; health: string }[] };
  };
  it('goes back to an earlier version, only for the owner, and keeps the history', async () => {
    const w = await twice(); const first = w.rows()[0]!;
    await expect(w.engine.rollback(agent, first.id)).rejects.toThrow(/Only the owner/);
    expect((await w.engine.rollback(owner, first.id)).revision).toBe(first.revision);
    expect(w.rows().map((r) => r.revision)).toEqual([first.revision, w.rows()[1]!.revision, first.revision]);
    expect(w.cloud.calls.filter((c) => c === 'database.destroy' || c === 'database.create')).toHaveLength(1);
  });
  it('says so when the earlier version is not healthy either', async () => {
    let ok = true; const w = await twice(() => ok); ok = false;
    await expect(w.engine.rollback(owner, w.rows()[0]!.id)).rejects.toThrow(/does not answer well/);
    expect(w.rows()[2]!.health).toBe('unhealthy');
  });
  it('takes known secrets out of what the app wrote', async () => {
    const w = await twice(); const secret = w.cloud.seenEnv[0]!['DB_PASSWORD']!;
    w.cloud.logLine = `could not connect with ${secret}`;
    expect(await w.engine.logs(w.rows()[0]!.id)).toEqual([{ at: expect.any(String), text: 'could not connect with [hidden]' }]);
  });
});

describe('approval', () => {
  it('cannot come from an agent, and nothing runs without it', async () => {
    const w = await world();
    const p = w.ready();
    expect(() => w.engine.approve(agent, p.id, p.hash)).toThrow(/Only the owner/);
    expect(() => w.engine.apply(agent, p.id, 'key-00000001')).toThrow(/approve this plan first/);
    await expect(w.engine.connect(agent, 'mock', 'mock-key-for-tests')).rejects.toThrow(/Only the owner/);
  });
  it('counts once, for one version, for a day', async () => {
    let now = new Date('2026-12-27T14:00:00Z');
    const w = await world({ now: () => now });
    const p = w.ready();
    expect(() => w.engine.approve(owner, p.id, 'other')).toThrow(/another version/);
    w.engine.approve(owner, p.id, p.hash);
    w.engine.apply(owner, p.id, 'key-00000001'); await w.engine.idle();
    expect(() => w.engine.apply(owner, p.id, 'key-00000002')).toThrow(/approve this plan first/);
    const q = w.ready(); w.engine.approve(owner, q.id, q.hash);
    now = new Date('2026-12-28T14:00:01Z');
    expect(() => w.engine.apply(owner, q.id, 'key-00000003')).toThrow(/too old/);
  });
  it('falls when somebody changes the plan in the file', async () => {
    const w = await world();
    const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    w.store.db.exec("DROP TRIGGER plans_fixed; UPDATE plans SET body = json_set(body, '$.environment', 'other')");
    expect(() => w.engine.apply(owner, p.id, 'key-00000001')).toThrow(/changed after it was made/);
  });
});

describe('when things go wrong', () => {
  it('gives the same operation for the same request', async () => {
    const w = await world();
    const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    const a = w.engine.apply(agent, p.id, 'key-00000001');
    expect(w.engine.apply(agent, p.id, 'key-00000001')).toBe(a);
    await w.engine.idle();
    expect(w.engine.apply(agent, p.id, 'key-00000001')).toBe(a);
    expect(w.cloud.calls.filter((c) => c === 'app.deploy')).toHaveLength(1);
  });
  it('adopts a database whose answer got lost, instead of making a second', async () => {
    const w = await world();
    const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    w.cloud.after = (c) => { if (c === 'database.create') throw new SkyrigError('PROVIDER_UNAVAILABLE', 'No answer.', { retryable: true }); };
    const id = w.engine.apply(owner, p.id, 'key-00000001'); await w.engine.idle();
    expect(w.engine.operation(id)).toMatchObject({ state: 'PARTIAL_FAILURE', error: { code: 'PROVIDER_UNAVAILABLE' } });
    expect(w.cloud.things.size).toBe(1);
    w.cloud.after = () => undefined;
    w.engine.retry(owner, id); await w.engine.idle();
    expect(w.engine.operation(id).state).toBe('SUCCEEDED');
    expect(w.cloud.calls.filter((c) => c === 'database.create')).toHaveLength(1);
  });
  it('goes on after Skyrig was closed in the middle', async () => {
    const w = await world();
    const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    let reached!: () => void; const at = new Promise<void>((r) => { reached = r; });
    let free!: () => void; const gate = new Promise<void>((r) => { free = r; });
    w.cloud.before = async (c) => { if (c === 'bucket.create') { reached(); await gate; throw new Error('cut'); } };
    const id = w.engine.apply(owner, p.id, 'key-00000001');
    await at; const stopped = w.engine.stop(); free(); await stopped;
    expect(w.engine.operation(id).state).toBe('RUNNING');
    w.store.close(); w.cloud.before = () => undefined;
    const next = w.boot();
    expect(next.engine.resume()).toEqual([id]);
    await next.engine.idle();
    expect(next.engine.operation(id).state).toBe('SUCCEEDED');
    expect(w.cloud.calls.filter((c) => c === 'database.create')).toHaveLength(1);
  });
  it('does not call it done when the app is not healthy, and can try again', async () => {
    let ok = false;
    const w = await world({ healthy: () => ok });
    const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    const id = w.engine.apply(owner, p.id, 'key-00000001'); await w.engine.idle();
    expect(w.engine.operation(id)).toMatchObject({ state: 'PARTIAL_FAILURE', deployment: null, error: { code: 'DEPLOYMENT_FAILED' } });
    ok = true;
    w.engine.retry(owner, id); await w.engine.idle();
    expect(w.engine.operation(id).state).toBe('SUCCEEDED');
  });
  it('leaves alone what somebody else has made', async () => {
    const w = await world();
    const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    const name = String(p.body.steps[0]!.spec['name']);
    w.cloud.things.set(`database/${name}`, { kind: 'database', nativeId: `database/${name}`, name, region: null, metadata: {} });
    const id = w.engine.apply(owner, p.id, 'key-00000001'); await w.engine.idle();
    expect(w.engine.operation(id).error).toMatchObject({ code: 'RESOURCE_CONFLICT' });
    expect(w.cloud.calls).not.toContain('database.destroy');
  });
  it('stops when asked, says what is left, and deletes nothing', async () => {
    const w = await world();
    const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    let id = '';
    w.cloud.after = (c) => { if (c === 'database.create') w.engine.cancel(owner, id); };
    id = w.engine.apply(owner, p.id, 'key-00000001'); await w.engine.idle();
    expect(w.engine.operation(id)).toMatchObject({ state: 'PARTIAL_FAILURE', steps: [{ state: 'done' }, { state: 'waiting' }, { state: 'waiting' }] });
    expect(w.cloud.things.size).toBe(1);
  });
  it('forgets the key on disconnect, not the cloud', async () => {
    const w = await world();
    const p = w.ready(); w.engine.approve(owner, p.id, p.hash);
    await w.engine.disconnect(owner, w.accountId);
    expect(w.keys.size).toBe(0);
    const id = w.engine.apply(owner, p.id, 'key-00000001'); await w.engine.idle();
    expect(w.engine.operation(id).error).toMatchObject({ code: 'PROVIDER_DISCONNECTED' });
    expect(() => w.ready()).toThrow(/No connected provider/);
  });
});

describe('choosing', () => {
  const meter = (used: number | null, at = new Date().toISOString()): QuotaObservation => ({
    providerAccountId: 'x', serviceId: 'mock-sql', metric: 'storage', unit: 'GB', scope: 'account', limit: 100, observedUsage: used, estimatedUsage: null,
    reservedUsage: 0, resetAt: null, observedAt: at, source: 'provider-api', confidence: 'verified', overageBehavior: 'hard-stop',
  });
  const save = (w: Awaited<ReturnType<typeof world>>, q: QuotaObservation) => w.store.db.prepare('INSERT INTO quota_observations (account_id, service_id, metric, body, observed_at) VALUES (?,?,?,?,?)')
    .run(w.accountId, q.serviceId, q.metric, JSON.stringify(q), q.observedAt);
  const why = (f: () => unknown): string => { try { f(); } catch (e) { return JSON.stringify((e as SkyrigError).details); } return ''; };

  it('refuses a full provider and calls old or missing numbers unknown', async () => {
    const w = await world();
    save(w, meter(97));
    expect(why(w.ready)).toContain('nearly used up');
    save(w, meter(10));
    expect(w.ready().body.risks.join()).not.toContain('Stand-in cloud (not real), database');
    save(w, meter(10, '2026-01-01T00:00:00Z'));
    expect(w.ready().body.risks.join()).toContain('Stand-in cloud (not real), database: How much of the free amount is left is not known');
  });
  it('keeps strict-zero strict', async () => {
    const billed = mockCapability('mock-run', 'compute', { runtimes: ['php'], classification: 'recurring-free-with-overage', needsBilling: false });
    const w = await world({ capabilities: [billed] });
    const only = { database: undefined, storage: undefined };
    expect(why(() => w.ready({ ...only, policies: { costMode: 'strict-zero' } }))).toContain('Nothing guarantees');
    expect(w.ready(only).body).toMatchObject({ costUSD: null, costNote: expect.stringContaining('can bill') });
  });
  it('never swaps the database engine', async () => {
    const w = await world({ capabilities: [mockCapability('mock-sql', 'database', { engines: ['postgresql'] }), mockCapability('mock-run', 'compute', { runtimes: ['php'] })] });
    expect(why(() => w.ready({ storage: undefined }))).toContain('It has no mysql database');
  });
});

describe('a complete system', () => {
  const full = { backup: { preferredProviders: ['mock'], every: 'day', keepDays: 30 }, balancer: { preferredProviders: ['mock'], mode: 'spread' } };
  const built = async (o: Parameters<typeof world>[0] = {}) => {
    const w = await world(o); let n = 0;
    const deploy = async (over = {}) => { const p = w.ready(over); w.engine.approve(owner, p.id, p.hash); const id = w.engine.apply(owner, p.id, `key-0000000${++n}`); await w.engine.idle(); return { p, o: w.engine.operation(id) }; };
    return { ...w, deploy, latest: () => (w.store.db.prepare('SELECT id, url FROM deployments ORDER BY rowid DESC').all() as { id: string; url: string }[]) };
  };
  it('builds both copies, the balancer and the backup, in an order that never risks data', async () => {
    const w = await built(); const { p, o } = await w.deploy(full);
    expect(p.body.steps.map((s) => s.id)).toEqual(['database', 'storage', 'vault', 'backup', 'compute', 'second', 'balancer']);
    expect(o).toMatchObject({ state: 'SUCCEEDED', deployment: { url: expect.stringMatching(/-front\.mock\.invalid$/) } });
    expect(w.cloud.origins[0]).toHaveLength(2); expect(new Set(w.cloud.origins[0]).size).toBe(2);
    expect(w.cloud.calls.filter((c) => /^(job|app|front)/.test(c))).toEqual(['job.put', 'job.backup', 'app.deploy', 'app.deploy', 'front.deploy']);
    expect(w.cloud.seenEnv[0]).toMatchObject({ APP_URL: w.latest()[0]!.url });
  });
  it('gives the keys of the backup to the backup only, and stores none of them', async () => {
    const w = await built(); await w.deploy(full);
    for (const e of w.cloud.seenEnv) expect(Object.keys(e).filter((k) => k.startsWith('BACKUP'))).toEqual([]);
    const job = w.cloud.seenJobs[0]!.secretEnv; expect(job).toMatchObject({ BACKUP_KEY: expect.any(String), DB_PASSWORD: w.cloud.seenEnv[0]!['DB_PASSWORD'] });
    const { key } = await w.engine.recoveryKey(owner, w.projectId, 'production'); expect(key).toBe(job['BACKUP_RECOVERY_KEY']); expect(key).toHaveLength(40);
    await expect(w.engine.recoveryKey(agent, w.projectId, 'production')).rejects.toThrow(/Only the owner/);
    const dump = (w.store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => JSON.stringify(w.store.db.prepare(`SELECT * FROM ${t.name}`).all())).join();
    expect(dump).toContain('backup.key-shown'); expect(dump).not.toContain(key); expect(dump).not.toContain(job['BACKUP_KEY']);
  });
  it('makes a copy before every new version, keeps the recovery key, and starts nothing when the copy fails', async () => {
    const w = await built(); await w.deploy(full); const { key } = await w.engine.recoveryKey(owner, w.projectId, 'production');
    await w.deploy(full); expect(w.cloud.calls.filter((c) => c === 'job.backup')).toHaveLength(2); expect(w.cloud.calls.filter((c) => c === 'vault.create')).toHaveLength(1);
    expect((await w.engine.recoveryKey(owner, w.projectId, 'production')).key).toBe(key);
    const apps = w.cloud.seenEnv.length; w.cloud.before = async (c) => { if (c === 'job.backup') throw new SkyrigError('DEPLOYMENT_FAILED', 'The backup did not work.'); };
    expect((await w.deploy(full)).o.state).toBe('PARTIAL_FAILURE'); expect(w.cloud.seenEnv).toHaveLength(apps);
  });
  it('is not done while one copy is down, even though the balancer hides it', async () => {
    const w = await built({ healthy: (u) => !u.includes('jakarta') && !u.includes('us-east') });
    expect((await w.deploy(full)).o).toMatchObject({ error: { code: 'DEPLOYMENT_FAILED' }, deployment: null });
  });
  it('goes back with both copies and keeps the address', async () => {
    const w = await built(); await w.deploy(full); await w.deploy(full); const [now, first] = w.latest();
    expect(await w.engine.rollback(owner, first!.id)).toMatchObject({ url: now!.url });
    expect(w.cloud.calls.filter((c) => c === 'app.rollback')).toHaveLength(2);
  });
  it('can grow level by level with the same database, but not go back to one copy', async () => {
    const w = await built(); await w.deploy(); const { p } = await w.deploy(full);
    expect(p.body.steps.slice(0, 3).map((s) => [s.id, s.action])).toEqual([['database', 'reuse'], ['storage', 'reuse'], ['vault', 'create']]);
    expect(p.body.risks.join()).toContain('new address');
    await expect(w.engine.rollback(owner, w.latest()[1]!.id)).rejects.toThrow(/Deploy the earlier files again/);
    const less = w.ready(); expect(less.body.risks.join()).toMatch(/Skyrig deletes nothing.*second copy/);
  });
  it('puts a backup back only through a plan that the owner approves, and saves the data of now first', async () => {
    const w = await built(); await w.deploy(full); const b = (await w.engine.backups(w.projectId, 'production'))!;
    expect(b).toMatchObject({ every: 'day', late: false }); const ask = { projectId: w.projectId, environment: 'production', backup: b.backups[0]!.name };
    await expect(w.engine.planRestore(agent, { ...ask, backup: 'db/daily/../x' })).rejects.toThrow(/no such backup/);
    const p = await w.engine.planRestore(agent, ask); expect(p.body.steps.map((s) => s.id)).toEqual(['restore']); expect(p.body.risks.join()).toContain('goes away');
    expect(() => w.engine.apply(agent, p.id, 'key-restore1')).toThrow(/approve this plan first/); expect(w.cloud.calls).not.toContain('job.restore');
    w.engine.approve(owner, p.id, p.hash); const id = w.engine.apply(agent, p.id, 'key-restore1'); await w.engine.idle();
    expect(w.engine.operation(id).state).toBe('SUCCEEDED'); expect(w.cloud.calls.filter((c) => c === 'job.restore')).toHaveLength(1);
    expect(w.latest()).toHaveLength(1); expect((await w.engine.backups(w.projectId, 'production'))!.backups).toHaveLength(2);
    expect((await w.deploy(full)).o.state).toBe('SUCCEEDED');
  });
  it('says when the latest backup is overdue', async () => {
    let skip = 0; const w = await built({ now: () => new Date(Date.now() + skip) }); await w.deploy(full);
    skip = 3 * 86400_000; expect((await w.engine.backups(w.projectId, 'production'))!.late).toBe(true);
  });
});

describe('a static site', () => {
  it('goes online from its finished folder, without settings or secrets', async () => {
    const w = await world(); const site = join(dir, 'site'); mkdirSync(join(site, 'dist'), { recursive: true }); writeFileSync(join(site, 'package.json'), '{}'); writeFileSync(join(site, 'dist', 'index.html'), '<h1>Hi</h1>');
    await w.engine.setSettings(owner, w.projectId, 'production', { APP_KEY: 'a-secret-of-the-app' });
    const b = w.engine.saveBlueprint(owner, 'x', { ...stack(), spec: { policies: {}, region: {}, compute: { runtime: 'static', preferredProviders: ['mock'] } } });
    const plan = (source: { directory: string } | { image: string }) => w.engine.plan(agent, { projectId: w.projectId, blueprintId: b.id, environment: 'production', source });
    expect(() => plan({ image: 'x' })).toThrow(/needs a folder/);
    const p = plan({ directory: site }); expect(p.body.app).toMatchObject({ files: 1, directory: join(realpathSync.native(site), 'dist') });
    w.engine.approve(owner, p.id, p.hash); const id = w.engine.apply(agent, p.id, 'key-00000001'); await w.engine.idle();
    expect(w.engine.operation(id).state).toBe('SUCCEEDED'); expect(w.cloud.seenEnv).toEqual([{}]);
  });
});
