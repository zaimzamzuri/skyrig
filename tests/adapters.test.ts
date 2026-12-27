import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { cloudflare } from '@skyrig/provider-cloudflare';
import { neon } from '@skyrig/provider-neon';
import type { Context, ProviderAdapter } from '@skyrig/provider-sdk';
import { tidb } from '@skyrig/provider-tidb';

/** Local copies of the parts of each API that Skyrig uses, written after the official descriptions. They are not the real services. */
type Reply = [status: number, body?: unknown, headers?: Record<string, string>];
interface Ask { method: string; path: string; query: URLSearchParams; body: any; q: IncomingMessage; url: string }
let servers: Server[] = [];
afterEach(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } servers = []; });
async function api(answer: (a: Ask) => Reply): Promise<{ url: string; seen: string[] }> {
  const seen: string[] = [];
  const s = createServer(async (q, r) => {
    let raw = ''; for await (const c of q) raw += c;
    const u = new URL(q.url!, 'http://x');
    seen.push(`${q.method} ${u.pathname}`);
    const [status, body, headers] = answer({ method: q.method!, path: u.pathname, query: u.searchParams, body: raw ? JSON.parse(raw) : undefined, q, url: q.url! });
    r.writeHead(status, { 'content-type': 'application/json', ...headers }).end(body === undefined ? '' : JSON.stringify(body));
  });
  servers.push(s);
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, seen };
}
const sleep = async () => undefined;
const spec = { name: 'shop-production-a1b2c3', region: 'singapore' };

async function neonApi(plan = 'free') {
  const projects: any[] = []; let polls = 0;
  const a = await api(({ method, path, query, body, q }) => {
    if (q.headers.authorization !== 'Bearer napi_good') return [401, { code: '', message: 'key napi_bad is wrong' }];
    if (path === '/auth') return [200, { account_id: 'user-1', auth_method: 'api_key_user' }];
    if (path === '/users/me/organizations') return [200, { organizations: [{ id: 'org-1', name: 'Mine', plan }] }];
    if (path === '/projects' && method === 'POST') {
      const p = { id: `p${projects.length + 1}`, ...body.project, compute_time_seconds: 3600, data_transfer_bytes: 0, consumption_period_end: '2027-01-01T00:00:00Z' };
      projects.push(p);
      return [201, { project: p, operations: [{ id: 'op1' }], connection_uris: [{ connection_uri: 'postgresql://app_owner:npg_secret@ep-1.neon.test/app?sslmode=require', connection_parameters: { host: 'ep-1.neon.test', pooler_host: 'ep-1-pooler.neon.test' } }] }];
    }
    if (path === '/projects') return [200, { projects: projects.filter((p) => p.org_id === query.get('org_id')), pagination: { cursor: 'x' } }];
    if (path.endsWith('/operations/op1')) return [200, { operation: { status: ++polls < 3 ? 'running' : 'finished' } }];
    if (path.endsWith('/connection_uri')) return [200, { uri: 'postgresql://app_owner:npg_secret@ep-1-pooler.neon.test/app?sslmode=require' }];
    if (path.endsWith('/branches')) return [200, { branches: [{ logical_size: 5e6 }, { logical_size: 7e8 }] }];
    const one = projects.find((p) => path === `/projects/${p.id}`);
    if (one && method === 'DELETE') { projects.splice(projects.indexOf(one), 1); return [200, {}]; }
    return one ? [200, { project: one }] : [404, { code: 'NOT_FOUND', message: 'x' }];
  });
  return { ...a, projects, adapter: neon({ baseUrl: a.url, sleep }), ctx: { accountId: 'org-1', secret: 'napi_good' } as Context, bad: 'napi_bad' };
}
async function tidbApi() {
  const clusters: any[] = []; const users = new Map<string, any>(); let looks = 0;
  const md5 = (s: string) => createHash('md5').update(s).digest('hex');
  const a = await api(({ method, path, body, q, url }) => {
    const auth = q.headers.authorization ?? '';
    const v = Object.fromEntries([...auth.matchAll(/(\w+)="?([^",]+)"?/g)].map((m) => [m[1], m[2]]));
    const good = v['uri'] === url && v['response'] === md5(`${md5('pub:tidb:priv')}:n1:${v['nc']}:${v['cnonce']}:auth:${md5(`${method}:${url}`)}`);
    if (!good) return [401, { code: 49900001, message: 'no' }, { 'www-authenticate': 'Digest realm="tidb", nonce="n1", qop="auth", algorithm=MD5' }];
    if (path === '/regions') return [200, { regions: [{ name: 'regions/aws-us-east-1', regionId: 'us-east-1', cloudProvider: 'aws' }, { name: 'regions/aws-ap-southeast-1', regionId: 'ap-southeast-1', cloudProvider: 'aws' }] }];
    if (path === '/clusters' && method === 'POST') { const c = { clusterId: String(100 + clusters.length), state: 'CREATING', ...body }; clusters.push(c); return [200, c]; }
    if (path === '/clusters') return [200, { clusters }];
    const m = /^\/clusters\/(\d+)(\/sqlUsers(?:\/(.+))?)?$/.exec(path);
    const c = clusters.find((x) => x.clusterId === m?.[1]);
    if (!m || !c) return [404, { code: 5, message: 'x' }];
    if (!m[2]) {
      if (method === 'DELETE') { c.state = 'DELETING'; return [200, c]; }
      return [200, ++looks < 3 ? c : { ...c, state: 'ACTIVE', userPrefix: '3pTAoNNegb47Uc8', endpoints: { public: { host: 'gw.tidb.test', port: 4000 } } }];
    }
    const name = m[3] ? decodeURIComponent(m[3]) : body.userName;
    if (method === 'POST') { users.set(name, body); return [200, {}]; }
    if (!users.has(name)) return [404, { code: 5, message: 'x' }];
    if (method === 'PATCH') users.set(name, { ...users.get(name), ...body });
    return [200, { userName: name }];
  });
  return { ...a, clusters, users, adapter: tidb({ clustersUrl: a.url, iamUrl: a.url, sleep }), ctx: { accountId: 'pub', secret: 'pub:priv' } as Context, bad: 'pub:wrong' };
}
async function cloudflareApi() {
  const buckets: any[] = []; const tokens: any[] = []; let values = 0;
  const ok = (result: unknown): Reply => [200, { success: true, errors: [], messages: [], result }];
  const a = await api(({ method, path, body, q }) => {
    if (q.headers.authorization !== 'Bearer cfut_goodtoken') return [401, { success: false, errors: [{ code: 1000, message: 'Invalid API Token' }], result: null }];
    if (path === '/accounts') return ok([{ id: 'acc1', name: 'Mine' }]);
    if (path === '/user/tokens/verify') return ok({ id: 't', status: 'active' });
    if (path === '/accounts/acc1/r2/buckets') { if (method !== 'POST') return ok({ buckets }); const b = { name: body.name, location: body.locationHint }; buckets.push(b); return ok(b); }
    if (path.startsWith('/accounts/acc1/r2/buckets/')) { buckets.splice(0); return ok({}); }
    if (path === '/accounts/acc1/tokens/permission_groups') return ok([{ id: 'g-read', name: 'Workers R2 Storage Bucket Item Read' }, { id: 'g-write', name: 'Workers R2 Storage Bucket Item Write' }]);
    if (path === '/accounts/acc1/tokens') { if (method !== 'POST') return ok(tokens.map(({ id, name }) => ({ id, name }))); const t = { id: `tok${tokens.length + 1}`, ...body, value: `value-${++values}` }; tokens.push(t); return ok(t); }
    if (path.endsWith('/value')) return ok(`value-${++values}`);
    return [404, { success: false, errors: [{ code: 7003, message: 'No route' }], result: null }];
  });
  return { ...a, buckets, tokens, adapter: cloudflare({ baseUrl: a.url, sleep }), ctx: { accountId: 'acc1', secret: 'cfut_goodtoken' } as Context, bad: 'cfut_badtoken1' };
}

describe.each([['Neon', neonApi, 'database'], ['TiDB Cloud', tidbApi, 'database'], ['Cloudflare', cloudflareApi, 'storage']] as const)('%s keeps the common promises', (_n, make, kind) => {
  const service = (a: ProviderAdapter) => (kind === 'database' ? a.database! : a.storage!);
  it('knows a good key from a bad one, without repeating the bad one', async () => {
    const w = await make();
    expect(await w.adapter.authenticate({ secret: w.ctx.secret })).toHaveLength(1);
    const e: any = await w.adapter.authenticate({ secret: w.bad }).catch((x) => x);
    expect(e).toMatchObject({ code: 'CREDENTIAL_EXPIRED', retryable: false });
    expect(JSON.stringify(e.toBody())).not.toContain(w.bad);
  });
  it('makes a thing, finds it again and removes it', async () => {
    const w = await make();
    const s = service(w.adapter);
    const full = { ...spec, engine: 'mysql' as const };
    expect(await s.find(w.ctx, full)).toBeNull();
    const made = await s.create(w.ctx, full);
    expect((await s.find(w.ctx, full))?.nativeId).toBe(made.resource.nativeId);
    expect(Object.keys(made.secrets).length).toBeGreaterThan(4);
    expect(JSON.stringify(made.resource)).not.toContain(made.secrets['DB_PASSWORD'] ?? made.secrets['AWS_SECRET_ACCESS_KEY']);
    expect(await w.adapter.inventory(w.ctx)).toHaveLength(1);
    const again = await s.credentials(w.ctx, made.resource.nativeId);
    expect(Object.keys(again)).toEqual(Object.keys(made.secrets));
    await s.destroy(w.ctx, made.resource.nativeId);
    expect(await s.find(w.ctx, full)).toBeNull();
  });
  it('says "not known" where it cannot know', async () => {
    const w = await make();
    await service(w.adapter).create(w.ctx, { ...spec, engine: 'mysql' as const });
    const q = await w.adapter.quotas(w.ctx);
    expect(q.length).toBeGreaterThan(0);
    for (const m of q) if (m.confidence === 'unknown') expect(m.observedUsage).toBeNull(); else expect(m.observedUsage).not.toBeNull();
  });
});

it('Neon: waits until the database is there, uses the pooled address and the smallest size', async () => {
  const w = await neonApi();
  const { secrets } = await w.adapter.database!.create(w.ctx, { ...spec, engine: 'postgresql' });
  expect(w.seen.filter((s) => s.endsWith('/operations/op1'))).toHaveLength(3);
  expect(secrets).toMatchObject({ DB_CONNECTION: 'pgsql', DB_HOST: 'ep-1-pooler.neon.test', DB_PASSWORD: 'npg_secret' });
  expect(w.projects[0]).toMatchObject({ region_id: 'aws-ap-southeast-1', default_endpoint_settings: { autoscaling_limit_max_cu: 0.25 } });
  await expect(w.adapter.database!.create(w.ctx, { ...spec, region: 'mars', engine: 'postgresql' })).rejects.toMatchObject({ code: 'REGION_UNAVAILABLE' });
});
it('Neon: takes storage from the branches, because the number of the project always says 0', async () => {
  const w = await neonApi();
  await w.adapter.database!.create(w.ctx, { ...spec, engine: 'postgresql' });
  expect((await w.adapter.quotas(w.ctx)).find((q) => q.metric === 'storage')).toMatchObject({ observedUsage: 7e8, limit: 1e9, confidence: 'verified' });
});
it('Neon: notices a paid plan', async () => {
  const w = await neonApi('scale');
  expect((await w.adapter.authenticate({ secret: w.ctx.secret }))[0]!.billing).toBe('active');
});
it('TiDB Cloud: gives the app its own user, asks for TLS and sets no spending limit', async () => {
  const w = await tidbApi();
  const { secrets } = await w.adapter.database!.create(w.ctx, { ...spec, engine: 'mysql' });
  expect(secrets).toMatchObject({ DB_HOST: 'gw.tidb.test', DB_PORT: '4000', DB_USERNAME: '3pTAoNNegb47Uc8.app', MYSQL_ATTR_SSL_CA: expect.any(String) });
  expect(w.users.get('3pTAoNNegb47Uc8.app')).toMatchObject({ password: secrets['DB_PASSWORD'], builtinRole: 'role_readwrite' });
  expect(w.clusters[0]).not.toHaveProperty('spendingLimit');
  expect(w.clusters[0].region.name).toBe('regions/aws-ap-southeast-1');
  await expect(w.adapter.authenticate({ secret: 'only-one-half' })).rejects.toThrow(/both halves/);
});
it('Cloudflare: makes a key for one bucket, and hashes its value the way R2 wants it', async () => {
  const w = await cloudflareApi();
  const { secrets } = await w.adapter.storage!.create(w.ctx, spec);
  expect(w.tokens[0].policies).toEqual([{ effect: 'allow', permission_groups: [{ id: 'g-write' }], resources: { [`com.cloudflare.edge.r2.bucket.acc1_default_${spec.name}`]: '*' } }]);
  expect(secrets).toMatchObject({ AWS_ACCESS_KEY_ID: 'tok1', AWS_SECRET_ACCESS_KEY: createHash('sha256').update('value-1').digest('hex') });
  expect((await w.adapter.storage!.credentials(w.ctx, spec.name))['AWS_SECRET_ACCESS_KEY']).toBe(createHash('sha256').update('value-2').digest('hex'));
  expect(w.tokens).toHaveLength(1);
});
