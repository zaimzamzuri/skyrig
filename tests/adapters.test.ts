import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { backblaze } from '@skyrig/provider-backblaze';
import { cloudflare } from '@skyrig/provider-cloudflare';
import { BALANCER } from '../packages/providers/cloudflare/src/balancer.ts';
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
    const [status, body, headers] = answer({ method: q.method!, path: u.pathname, query: u.searchParams, body: !raw ? undefined : q.headers['content-type']?.startsWith('multipart/') ? raw : JSON.parse(raw), q, url: q.url! });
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
  const buckets: any[] = []; const tokens: any[] = []; let values = 0; const scripts = new Map<string, any>(); const uploads: string[] = []; const o = { subdomain: 'mine' as string | null, noR2: false };
  const ok = (result: unknown): Reply => [200, { success: true, errors: [], messages: [], result }];
  const a = await api(({ method, path, body, q }) => {
    if (q.headers.authorization !== 'Bearer cfut_goodtoken') return [401, { success: false, errors: [{ code: 1000, message: 'Invalid API Token' }], result: null }];
    if (path === '/accounts') return ok([{ id: 'acc1', name: 'Mine' }]);
    if (path === '/user/tokens/verify') return ok({ id: 't', status: 'active' });
    if (o.noR2 && path.includes('/r2/')) return [403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }], result: null }];
    if (path === '/accounts/acc1/r2/buckets') { if (method !== 'POST') return ok({ buckets }); const b = { name: body.name, location: body.locationHint }; buckets.push(b); return ok(b); }
    if (path.startsWith('/accounts/acc1/r2/buckets/')) { buckets.splice(0); return ok({}); }
    if (path === '/accounts/acc1/tokens/permission_groups') return ok([{ id: 'g-read', name: 'Workers R2 Storage Bucket Item Read' }, { id: 'g-write', name: 'Workers R2 Storage Bucket Item Write' }]);
    if (path === '/accounts/acc1/tokens') { if (method !== 'POST') return ok(tokens.map(({ id, name }) => ({ id, name }))); const t = { id: `tok${tokens.length + 1}`, ...body, value: `value-${++values}` }; tokens.push(t); return ok(t); }
    if (path === '/accounts/acc1/workers/scripts') return ok([...scripts].map(([id, s]) => ({ id, tags: s.tags })));
    if (path === '/accounts/acc1/workers/subdomain') { if (method === 'PUT') o.subdomain = body.subdomain; return o.subdomain ? ok({ subdomain: o.subdomain }) : [404, { success: false, errors: [{ code: 10007, message: 'no' }], result: null }]; }
    if (path.endsWith('/assets-upload-session')) { const all = [...new Set(Object.values(body.manifest).map((m: any) => m.hash))]; o.subdomain ??= null; return ok({ jwt: 'cfut_goodtoken', buckets: uploads.length ? [] : [all] }); }
    if (path === '/accounts/acc1/workers/assets/upload') { uploads.push(body); return ok({ jwt: 'receipt' }); }
    const w = /^\/accounts\/acc1\/workers\/scripts\/([\w-]+)(\/\w+)?$/.exec(path);
    if (w && method === 'PUT') { const n = (scripts.get(w[1]!)?.n ?? 0) + 1; scripts.set(w[1]!, { raw: body, n, tags: ['made-by-skyrig'], live: `00000000-0000-4000-8000-00000000000${n}` }); return ok({}); }
    if (w?.[2] === '/subdomain') return ok({ enabled: true });
    if (w?.[2] === '/deployments') { const s = scripts.get(w[1]!); if (method === 'POST') { s.live = body.versions[0].version_id; return ok({}); } return ok({ deployments: [{ versions: [{ version_id: s.live, percentage: 100 }] }] }); }
    if (path.endsWith('/value')) return ok(`value-${++values}`);
    return [404, { success: false, errors: [{ code: 7003, message: 'No route' }], result: null }];
  });
  return { ...a, buckets, tokens, scripts, uploads, o, adapter: cloudflare({ baseUrl: a.url, sleep }), ctx: { accountId: 'acc1', secret: 'cfut_goodtoken' } as Context, bad: 'cfut_badtoken1' };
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
    expect((await w.adapter.inventory(w.ctx)).found).toHaveLength(1);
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

describe('Cloudflare: static sites and the balancer', () => {
  const file = (path: string, text: string) => ({ path, data: Buffer.from(text) });
  const site = (files: { path: string; data: Buffer }[], singlePage = false) => ({ name: 'site-1', region: 'global', env: {}, secretEnv: {}, memoryMiB: 512, maxInstances: 1, scaleToZero: true, site: { files: () => files, singlePage } });
  it('sends the pages once, keeps the two steering files out of them, and can go back', async () => {
    const w = await cloudflareApi();
    const files = [file('index.html', '<h1>Hi</h1>'), file('404.html', 'gone'), file('_headers', '/*\n  X-Test: 1'), file('copy/index.html', '<h1>Hi</h1>')];
    const d = await w.adapter.compute!.deploy(w.ctx, site(files));
    expect(d).toMatchObject({ url: 'https://site-1.mine.workers.dev', revision: '00000000-0000-4000-8000-000000000001' });
    expect(w.uploads).toHaveLength(1);
    expect(w.uploads[0]).toContain(Buffer.from('<h1>Hi</h1>').toString('base64')); expect(w.uploads[0]).toContain('text/html');
    expect(w.uploads[0]).not.toContain(Buffer.from('/*\n  X-Test: 1').toString('base64'));
    const sent = w.scripts.get('site-1').raw;
    expect(sent).toContain('"jwt":"receipt"'); expect(sent).toContain('"not_found_handling":"404-page"'); expect(sent).toContain('X-Test');
    await w.adapter.compute!.deploy(w.ctx, site(files, true));
    expect(w.uploads).toHaveLength(1); expect(w.scripts.get('site-1').raw).toContain('single-page-application');
    expect((await w.adapter.compute!.rollback(w.ctx, 'site-1', d.revision!)).revision).toBe(d.revision);
    expect(w.scripts.get('site-1').live).toBe(d.revision);
  });
  it('leaves a Worker alone that it did not make, and gives a new account an address that names nobody', async () => {
    const w = await cloudflareApi(); w.scripts.set('site-1', { tags: [] });
    await expect(w.adapter.compute!.deploy(w.ctx, site([file('index.html', 'x')]))).rejects.toMatchObject({ code: 'RESOURCE_CONFLICT' });
    w.o.subdomain = null;
    expect(await w.adapter.balancer!.address(w.ctx, 'front')).toMatch(/^https:\/\/front\.rig-[0-9a-f]{8}\.workers\.dev$/);
  });
  it('knows what it may not see, so nothing is called missing', async () => {
    const w = await cloudflareApi(); w.o.noR2 = true; w.scripts.set('x', { tags: [] });
    expect(await w.adapter.inventory(w.ctx)).toMatchObject({ found: [{ kind: 'worker' }], unseen: ['r2-bucket'] });
  });
  it('puts the balancer online with both addresses', async () => {
    const w = await cloudflareApi();
    expect((await w.adapter.balancer!.deploy(w.ctx, { name: 'front', origins: ['https://a.test', 'https://b.test'], mode: 'spread' })).url).toBe('https://front.mine.workers.dev');
    expect(w.scripts.get('front').raw).toContain('https://b.test');
  });
});

describe('the balancer itself', () => {
  type Answer = (url: string, init: { method: string; headers: Headers; signal: AbortSignal }) => Response | Promise<Response>;
  const run = async (answer: Answer, mode = 'failover') => {
    const module = await import(`data:text/javascript,${encodeURIComponent(`${BALANCER}\n//${Math.random()}`)}`) as { default: { fetch: (r: Request, env: object) => Promise<Response> } };
    const asked: string[] = [];
    return { asked, visit: async (path = '/', init: RequestInit = {}) => {
      const real = globalThis.fetch;
      globalThis.fetch = (async (u: URL, i: never) => { asked.push(u.href); return answer(u.href, i); }) as never;
      try { return await module.default.fetch(new Request(`https://shop.test${path}`, init), { ORIGINS: '["https://a.test","https://b.test"]', MODE: mode }); } finally { globalThis.fetch = real; }
    } };
  };
  it('goes to the other copy when one is down, and then leaves the broken one alone for a while', async () => {
    const w = await run((u) => (u.startsWith('https://a.') ? new Response('', { status: 503 }) : new Response('fine')));
    expect(await (await w.visit('/x?y=1')).text()).toBe('fine'); await w.visit();
    expect(w.asked).toEqual(['https://a.test/x?y=1', 'https://b.test/x?y=1', 'https://b.test/']);
  });
  it('never sends an order twice', async () => {
    const w = await run(() => { throw new Error('cut'); });
    expect((await w.visit('/pay', { method: 'POST', body: 'x' })).status).toBe(502);
    expect(w.asked).toEqual(['https://a.test/pay']);
  });
  it('shares the visitors, and shows the last answer when both are down', async () => {
    const w = await run((u) => new Response(u), 'spread'); for (let i = 0; i < 60; i++) await w.visit();
    expect(new Set(w.asked).size).toBe(2);
    const down = await run(() => new Response('sorry', { status: 503 })); expect(await (await down.visit()).text()).toBe('sorry');
  });
  it('tells the app its public address and keeps redirects on it', async () => {
    let got: Headers | undefined;
    const w = await run((_u, i) => { got = i.headers; return new Response(null, { status: 302, headers: { location: 'https://a.test/login?a=1' } }); });
    const r = await w.visit('/', { headers: { 'cf-connecting-ip': '203.0.113.5', 'x-forwarded-for': '1.1.1.1' } });
    expect(r.headers.get('location')).toBe('https://shop.test/login?a=1');
    expect([got!.get('x-forwarded-host'), got!.get('x-forwarded-proto'), got!.get('x-forwarded-for')]).toEqual(['shop.test', 'https', '203.0.113.5']);
    const other = await run(() => new Response(null, { status: 302, headers: { location: 'https://a.test.evil.example/' } }));
    expect((await other.visit()).headers.get('location')).toBe('https://a.test.evil.example/');
  });
});

describe('Backblaze B2', () => {
  const ALL = ['listBuckets', 'writeBuckets', 'writeKeys', 'listFiles', 'readFiles', 'writeFiles', 'deleteFiles'];
  const b2 = async (may = ALL) => {
    const buckets: any[] = []; const keys: any[] = [];
    const a = await api(({ path, body, q, url }) => {
      if (path.endsWith('b2_authorize_account')) return q.headers.authorization === `Basic ${Buffer.from('id:good').toString('base64')}` ? [200, { accountId: 'acc', authorizationToken: 'session', apiInfo: { storageApi: { apiUrl: url, allowed: { capabilities: may, buckets: null } } } }] : [401, { status: 401, code: 'bad_auth_token', message: 'x' }];
      if (q.headers.authorization !== 'session') return [401, { status: 401, code: 'bad_auth_token', message: 'x' }];
      if (path.endsWith('b2_list_buckets')) return [200, { buckets: buckets.filter((b) => (!body.bucketName || b.bucketName === body.bucketName) && (!body.bucketId || b.bucketId === body.bucketId)) }];
      if (path.endsWith('b2_create_bucket')) { const b = { bucketId: `b${buckets.length + 1}`, ...body }; buckets.push(b); return [200, b]; }
      if (path.endsWith('b2_update_bucket')) { Object.assign(buckets.find((b) => b.bucketId === body.bucketId), body); return [200, {}]; }
      if (path.endsWith('b2_create_key')) { keys.push(body); return [200, { applicationKeyId: `k${keys.length}`, applicationKey: `secret-${keys.length}` }]; }
      if (path.endsWith('b2_list_file_names')) return [200, { files: [{ fileName: 'db/daily/2026-12-28T031500Z.sql.gz.bin', contentLength: 900, uploadTimestamp: Date.UTC(2026, 11, 28, 3, 15) }, { fileName: 'db/readme.txt', contentLength: 1, uploadTimestamp: 1 }], nextFileName: null }];
      return [404, { status: 404, code: 'not_found', message: 'x' }];
    });
    return { buckets, keys, adapter: backblaze({ baseUrl: a.url, sleep }), ctx: { accountId: 'acc', secret: 'id:good' } as Context };
  };
  it('takes a key with both halves that may do enough, and says so otherwise', async () => {
    const w = await b2();
    expect(await w.adapter.authenticate({ secret: 'id:good' })).toHaveLength(1);
    await expect(w.adapter.authenticate({ secret: 'half' })).rejects.toThrow(/both halves/);
    await expect(w.adapter.authenticate({ secret: 'id:bad' })).rejects.toMatchObject({ code: 'CREDENTIAL_EXPIRED' });
    await expect((await b2(['readFiles'])).adapter.authenticate({ secret: 'id:good' })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  });
  it('makes a private place whose own key cannot delete, and old copies leave by themselves', async () => {
    const w = await b2(); const s = w.adapter.backup!; const spec = { name: 'shop-backup', region: 'global', keepDays: 30 };
    const made = await s.create(w.ctx, spec);
    expect(w.buckets[0]).toMatchObject({ bucketType: 'allPrivate' });
    expect(w.keys[0]).toMatchObject({ bucketIds: ['b1'] }); expect(w.keys[0].capabilities.join()).not.toMatch(/delete|writeKeys|writeBuckets/);
    expect(made.secrets).toEqual({ BACKUP_KEY_ID: 'k1', BACKUP_KEY: 'secret-1', BACKUP_BUCKET: 'shop-backup' });
    await s.adjust(w.ctx, 'b1', { ...spec, keepDays: 90 });
    expect(w.buckets[0].lifecycleRules[0]).toEqual({ fileNamePrefix: 'db/daily/', daysFromUploadingToHiding: 90, daysFromHidingToDeleting: 7 });
    expect((await s.find(w.ctx, spec))?.nativeId).toBe('b1');
    expect(await s.list(w.ctx, 'b1')).toEqual([{ name: 'db/daily/2026-12-28T031500Z.sql.gz', at: '2026-12-28T03:15:00.000Z', bytes: 900 }]);
  });
});
