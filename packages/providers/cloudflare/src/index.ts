import { createHash, randomBytes } from 'node:crypto';
import { SkyrigError } from '@skyrig/contracts';
import { HttpClient, sleep as realSleep, type Capability, type Context, type Deployed, type FoundResource, type HttpOptions, type ProviderAdapter, type SiteFile } from '@skyrig/provider-sdk';
import { BALANCER } from './balancer.ts';

const HINTS: Readonly<Record<string, string>> = { singapore: 'apac', tokyo: 'apac', sydney: 'oc', 'us-east': 'enam', 'us-west': 'wnam', europe: 'weur' };
const r2: Capability = {
  service: 'cloudflare-r2', kind: 'storage', classification: 'recurring-free-with-overage', needsBilling: true, regions: Object.keys(HINTS),
  hiddenCosts: ['R2 has to be switched on with a payment method. Above 10 GB a month, storage costs $0.0185 per GB-month for new customers from 1 January 2027.'],
  docs: 'https://developers.cloudflare.com/r2/pricing/', verifiedOn: '2026-12-27',
};
const site: Capability = {
  service: 'cloudflare-site', kind: 'compute', classification: 'hard-limited-free', needsBilling: false, regions: ['global'], runtimes: ['static'], hiddenCosts: [],
  notes: ['At most 20,000 files, and 25 MB for each.'], docs: 'https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/', verifiedOn: '2026-12-28',
};
const front: Capability = {
  service: 'cloudflare-balancer', kind: 'balancer', classification: 'hard-limited-free', needsBilling: false, regions: ['global'], hiddenCosts: [],
  notes: ['The free plan passes 100,000 requests a day, for all Workers of the account together, and pictures of the app count too. Above that visitors see an error until midnight UTC.'],
  docs: 'https://developers.cloudflare.com/workers/platform/limits/', verifiedOn: '2026-12-28',
};
const workers: Capability = {
  service: 'cloudflare-workers', kind: 'compute', classification: 'hard-limited-free', needsBilling: false, regions: ['global'], runtimes: ['workers'], hiddenCosts: [],
  notes: ['The free plan answers 100,000 requests a day, for all Workers of the account together. Above that visitors see an error until midnight UTC.', 'It gives each request 10 ms of computing. Waiting for the database does not count, but heavy pages can need more.'],
  docs: 'https://developers.cloudflare.com/workers/platform/limits/', verifiedOn: '2026-12-28',
};
const d1: Capability = {
  service: 'cloudflare-d1', kind: 'database', only: 'workers', classification: 'hard-limited-free', needsBilling: false, regions: Object.keys(HINTS), engines: ['sqlite'], hiddenCosts: [],
  notes: ['The free plan reads 5 million rows and writes 100,000 rows a day, and one database holds up to 500 MB. Above that the database answers with an error until midnight UTC.'],
  docs: 'https://developers.cloudflare.com/d1/platform/pricing/', verifiedOn: '2026-12-28',
};
/** The day whose behaviour of the platform is used. It never changes by itself. */
const DATE = '2026-12-01';
const TAG = 'made-by-skyrig';
const TYPES: Readonly<Record<string, string>> = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', map: 'application/json', webmanifest: 'application/manifest+json', xml: 'application/xml', txt: 'text/plain', md: 'text/markdown',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', pdf: 'application/pdf', wasm: 'application/wasm', zip: 'application/zip', csv: 'text/csv',
};
interface Script { id: string; tags?: string[] | null }
interface Envelope<T> { result: T; result_info?: { page?: number; total_pages?: number; total_count?: number; per_page?: number; cursor?: string } }
interface Bucket { name: string; location?: string }
interface Token { id: string; name: string; value?: string }
interface D1 { uuid: string; name: string }
interface Module { path: string; type: string; data: Uint8Array | string }

export function cloudflare(o: Pick<HttpOptions, 'fetch' | 'sleep'> & { baseUrl?: string } = {}): ProviderAdapter {
  const http = (secret: string) => new HttpClient({
    provider: 'cloudflare', baseUrl: o.baseUrl ?? 'https://api.cloudflare.com/client/v4', ...(o.fetch ? { fetch: o.fetch } : {}), sleep: o.sleep ?? realSleep,
    authorize: async () => ({ authorization: `Bearer ${secret}` }), errorCode: (b) => (b as { errors?: { code?: unknown }[] }).errors?.[0]?.code,
  });
  const at = (c: Context, path: string) => `accounts/${encodeURIComponent(c.accountId)}/${path}`;
  const found = (b: Bucket): FoundResource => ({ kind: 'r2-bucket', nativeId: b.name, name: b.name, region: b.location ?? null, metadata: {} });
  const buckets = async (c: Context): Promise<Bucket[]> => {
    const all: Bucket[] = [];
    for (let cursor: string | undefined, i = 0; i < 20; i++) {
      const r = await http(c.secret).json<Envelope<{ buckets: Bucket[] }>>({ path: at(c, 'r2/buckets'), query: { per_page: 1000, cursor }, ...sig(c) });
      all.push(...r.result.buckets);
      if (!r.result_info?.cursor) break;
      cursor = r.result_info.cursor;
    }
    return all;
  };
  /** A key that opens this one bucket and nothing else. If one is there already, it gets a new value. */
  const credentials = async (c: Context, bucket: string): Promise<Record<string, string>> => {
    const h = http(c.secret);
    const name = `skyrig ${bucket}`;
    let have: Token | undefined;
    for (let page = 1; page <= 20 && !have; page++) {
      const r = await h.json<Envelope<Token[]>>({ path: at(c, 'tokens'), query: { page, per_page: 50 }, ...sig(c) });
      have = r.result.find((t) => t.name === name);
      if (r.result.length < 50) break;
    }
    let id: string; let value: string;
    if (have) {
      id = have.id;
      value = (await h.json<Envelope<string>>({ method: 'PUT', path: at(c, `tokens/${encodeURIComponent(id)}/value`), json: {}, ...sig(c) })).result;
    } else {
      const groups = (await h.json<Envelope<{ id: string; name: string }[]>>({ path: at(c, 'tokens/permission_groups'), ...sig(c) })).result;
      const group = groups.find((g) => g.name === 'Workers R2 Storage Bucket Item Write');
      if (!group) throw new SkyrigError('PERMISSION_DENIED', 'Cloudflare does not offer keys for single buckets to this key.', { provider: 'cloudflare' });
      const t = (await h.json<Envelope<Required<Token>>>({
        method: 'POST', path: at(c, 'tokens'), ...sig(c),
        json: { name, policies: [{ effect: 'allow', permission_groups: [{ id: group.id }], resources: { [`com.cloudflare.edge.r2.bucket.${c.accountId}_default_${bucket}`]: '*' } }] },
      })).result;
      id = t.id; value = t.value;
    }
    return {
      AWS_ACCESS_KEY_ID: id, AWS_SECRET_ACCESS_KEY: createHash('sha256').update(value).digest('hex'), AWS_DEFAULT_REGION: 'auto', AWS_BUCKET: bucket,
      AWS_ENDPOINT: `https://${c.accountId}.r2.cloudflarestorage.com`, AWS_USE_PATH_STYLE_ENDPOINT: 'true',
    };
  };
  const script = (c: Context, name: string, more = '') => at(c, `workers/scripts/${encodeURIComponent(name)}${more}`);
  const scripts = async (c: Context): Promise<Script[]> => (await http(c.secret).json<Envelope<Script[]>>({ path: at(c, 'workers/scripts'), ...sig(c) })).result;
  /** Every account has one name under workers.dev. A new account has none yet, so it gets one that says nothing about its owner. */
  const domain = async (c: Context): Promise<string> => {
    const h = http(c.secret);
    const have = await h.json<Envelope<{ subdomain?: string } | null>>({ path: at(c, 'workers/subdomain'), ...sig(c) }).catch((e: unknown) => { if (e instanceof SkyrigError && e.code === 'RESOURCE_NOT_FOUND') return null; throw e; });
    if (have?.result?.subdomain) return have.result.subdomain;
    return (await h.json<Envelope<{ subdomain: string }>>({ method: 'PUT', path: at(c, 'workers/subdomain'), json: { subdomain: `rig-${randomBytes(4).toString('hex')}` }, ...sig(c) })).result.subdomain;
  };
  const running = async (c: Context, name: string): Promise<string> => {
    const { result } = await http(c.secret).json<Envelope<{ deployments: { versions: { version_id: string; percentage: number }[] }[] }>>({ path: script(c, name, '/deployments'), ...sig(c) });
    const id = result.deployments[0]?.versions.find((v) => v.percentage === 100)?.version_id;
    if (!id) throw new SkyrigError('DEPLOYMENT_FAILED', 'Cloudflare took the upload, but no version of it is online.', { provider: 'cloudflare', retryable: true });
    return id;
  };
  const foundD1 = (d: D1): FoundResource => ({ kind: 'd1-database', nativeId: d.uuid, name: d.name, region: null, metadata: {} });
  const databases = async (c: Context, name?: string): Promise<D1[]> => {
    const all: D1[] = [];
    for (let page = 1; page <= 20; page++) {
      const { result } = await http(c.secret).json<Envelope<D1[]>>({ path: at(c, 'd1/database'), query: { page, per_page: 1000, name }, ...sig(c) });
      all.push(...result);
      if (result.length < 1000) break;
    }
    return all;
  };
  const d1Path = (c: Context, id: string, more = '') => at(c, `d1/database/${encodeURIComponent(id)}${more}`);
  const sql = async (c: Context, id: string, text: string): Promise<Record<string, unknown>[]> => (await http(c.secret).json<Envelope<{ results?: Record<string, unknown>[] }[]>>({ method: 'POST', path: d1Path(c, id, '/query'), json: { sql: text }, ...sig(c) })).result.at(-1)?.results ?? [];
  /** Runs the table files that this database has not seen, in order, and keeps the same book about it as Cloudflare's own tool. */
  const migrate = async (c: Context, id: string, files: readonly { name: string; sql: string }[]): Promise<void> => {
    if (files.length === 0) return;
    await sql(c, id, 'CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);');
    const done = new Set((await sql(c, id, 'SELECT name FROM d1_migrations;')).map((r) => r['name']));
    for (const f of files.filter((x) => !done.has(x.name))) {
      // The last command may lack its semicolon. Two dashes inside a text are no comment, so texts are read as a whole.
      const bare = f.sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (m) => (m.startsWith('--') || m.startsWith('/*') ? '' : 'x')).trim();
      try { await sql(c, id, `${f.sql}\n${bare === '' || bare.endsWith(';') ? '' : ';\n'}INSERT INTO d1_migrations (name) VALUES ('${f.name.replaceAll("'", "''")}');`); } catch (e) {
        if (e instanceof SkyrigError && !e.retryable) throw new SkyrigError('DEPLOYMENT_FAILED', `The table file ${f.name} was not accepted by the database. The version that is online was not changed.`, { provider: 'cloudflare', details: { reason: e.message } });
        throw e;
      }
    }
  };
  const publish = async (c: Context, name: string, metadata: Record<string, unknown>, modules: readonly Module[] = []): Promise<Deployed> => {
    const mine = (await scripts(c)).find((s) => s.id === name);
    if (mine && !mine.tags?.includes(TAG)) throw new SkyrigError('RESOURCE_CONFLICT', 'Cloudflare has a Worker with this name that Skyrig did not make.', { provider: 'cloudflare' });
    const body = new FormData();
    body.append('metadata', new Blob([JSON.stringify({ compatibility_date: DATE, ...metadata, tags: [TAG] })], { type: 'application/json' }));
    for (const m of modules) body.append(m.path, new Blob([m.data as BlobPart], { type: m.type }), m.path);
    const h = http(c.secret);
    await h.send({ method: 'PUT', path: script(c, name), body, repeatable: true, ...sig(c) });
    await h.send({ method: 'POST', path: script(c, name, '/subdomain'), json: { enabled: true, previews_enabled: false }, repeatable: true, ...sig(c) });
    return { resource: worker(name), url: `https://${name}.${await domain(c)}.workers.dev`, revision: await running(c, name) };
  };
  const worker = (name: string): FoundResource => ({ kind: 'worker', nativeId: name, name, region: null, metadata: {} });
  /** Sends only what Cloudflare does not have yet, and gives back the receipt for the whole set. */
  const upload = async (c: Context, name: string, files: readonly SiteFile[]): Promise<string> => {
    const ext = (p: string) => /\.([a-z0-9]+)$/i.exec(p)?.[1]?.toLowerCase() ?? '';
    const byHash = new Map<string, SiteFile>(); const manifest: Record<string, { hash: string; size: number }> = {};
    for (const f of files) {
      const hash = createHash('sha256').update(`${ext(f.path)}\0`).update(f.data).digest('hex').slice(0, 32);
      byHash.set(hash, f); manifest[`/${f.path}`] = { hash, size: f.data.length };
    }
    const { result } = await http(c.secret).json<Envelope<{ jwt: string; buckets?: string[][] }>>({ method: 'POST', path: script(c, name, '/assets-upload-session'), json: { manifest }, repeatable: true, ...sig(c) });
    let receipt = (result.buckets ?? []).length === 0 ? result.jwt : undefined;
    const h = http(result.jwt);
    for (const bucket of result.buckets ?? []) {
      const body = new FormData();
      for (const hash of bucket) {
        const f = byHash.get(hash);
        if (!f) throw new SkyrigError('PROVIDER_UNAVAILABLE', 'Cloudflare asked for a file that is not part of this site.', { provider: 'cloudflare' });
        body.append(hash, new Blob([Buffer.from(f.data).toString('base64')], { type: TYPES[ext(f.path)] ?? 'application/octet-stream' }), hash);
      }
      receipt = (await h.json<Envelope<{ jwt?: string }>>({ method: 'POST', path: at(c, 'workers/assets/upload'), query: { base64: true }, body, repeatable: true, ...sig(c) })).result.jwt ?? receipt;
    }
    if (!receipt) throw new SkyrigError('PROVIDER_UNAVAILABLE', 'Cloudflare did not confirm the upload.', { provider: 'cloudflare', retryable: true });
    return receipt;
  };
  const denied = <T>(p: Promise<T>): Promise<T | null> => p.catch((e: unknown) => { if (e instanceof SkyrigError && e.code === 'PERMISSION_DENIED') return null; throw e; });
  return {
    id: 'cloudflare', name: 'Cloudflare', isMock: false, capabilities: [r2, site, workers, d1, front], keyHelp: { 
      // The page of Cloudflare opens with these rights filled in. Only the person can press Create.
      url: `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(JSON.stringify([{ key: 'account_settings', type: 'read' }, { key: 'workers_scripts', type: 'edit' }, { key: 'd1', type: 'edit' }, { key: 'workers_r2', type: 'edit' }, { key: 'account_api_tokens', type: 'edit' }]))}&accountId=*&zoneId=all&name=Skyrig`,
      text: 'Make a token that may edit Workers Scripts and D1. For files it also has to edit Workers R2 Storage and Account API Tokens, and R2 has to be switched on first, which needs a payment method.',
      steps: ['Sign up at Cloudflare. The free plan is enough.', 'Open the link below. The rights are filled in already.', 'For an app without files you can take the two rights R2 Storage and API Tokens away. A static site needs only Workers Scripts.', 'To read the lines of an app in Skyrig, add the right Workers Observability, Read. Cloudflare cannot fill that one in.', 'Press Continue to summary, then Create Token, and copy it. It is shown once.'],
    },
    async authenticate({ secret, signal }) {
      const h = http(secret);
      const s = signal ? { signal } : {};
      const accounts = (await h.json<Envelope<{ id: string; name: string }[]>>({ path: 'accounts', query: { per_page: 50 }, ...s })).result;
      // The answer to "is this key active" lives elsewhere for the two kinds of keys.
      const first = accounts[0];
      const path = secret.startsWith('cfat_') && first ? `accounts/${encodeURIComponent(first.id)}/tokens/verify` : 'user/tokens/verify';
      const { result } = await h.json<Envelope<{ status: string }>>({ path, ...s });
      if (result.status !== 'active') throw new SkyrigError('CREDENTIAL_EXPIRED', 'This Cloudflare key is switched off or has run out.', { provider: 'cloudflare' });
      return accounts.map((a) => ({ externalId: a.id, label: a.name, billing: 'unknown' }));
    },
    async inventory(c) {
      const [b, s, d] = [await denied(buckets(c)), await denied(scripts(c)), await denied(databases(c))];
      return { found: [...(b ?? []).map(found), ...(s ?? []).map((x) => worker(x.id)), ...(d ?? []).map(foundD1)], unseen: [...(b ? [] : ['r2-bucket']), ...(s ? [] : ['worker']), ...(d ? [] : ['d1-database'])] };
    },
    quotas: async (c) => ([[r2, 'storage', 'GB-month', 10], [r2, 'class-a', 'operations', 1_000_000], [r2, 'class-b', 'operations', 10_000_000], [workers, 'requests', 'requests a day', 100_000], [d1, 'rows-read', 'rows a day', 5_000_000], [d1, 'rows-written', 'rows a day', 100_000], [front, 'requests', 'requests a day', 100_000]] as const).map(([of, metric, unit, limit]) => ({
      providerAccountId: c.accountId, serviceId: of.service, metric, unit, scope: 'account' as const, limit, observedUsage: null, estimatedUsage: null, reservedUsage: 0, resetAt: null,
      observedAt: new Date().toISOString(), source: 'registry' as const, confidence: 'unknown' as const, overageBehavior: of === r2 ? 'billed' as const : 'hard-stop' as const,
    })),
    compute: {
      async deploy(c, s) {
        const w = s.worker;
        if (!s.site && !w) throw new SkyrigError('CAPABILITY_UNSUPPORTED', 'Cloudflare runs static sites and apps for Workers, and no containers in Skyrig.', { provider: 'cloudflare' });
        const all = s.site?.files() ?? w?.assets?.files ?? [];
        // Two files with a meaning of their own: they steer the site and are not published.
        const text = (n: string) => { const f = all.find((x) => x.path === n); return f ? Buffer.from(f.data).toString('utf8') : undefined; };
        const files = all.filter((f) => f.path !== '_headers' && f.path !== '_redirects');
        const [headers, redirects] = [text('_headers'), text('_redirects')];
        const config = {
          ...(w ? w.assets?.config : { html_handling: 'auto-trailing-slash', not_found_handling: s.site!.singlePage ? 'single-page-application' : files.some((f) => f.path === '404.html') ? '404-page' : 'none' }),
          ...(headers === undefined ? {} : { _headers: headers }), ...(redirects === undefined ? {} : { _redirects: redirects }),
        };
        const assets = s.site || w?.assets ? { assets: { jwt: await upload(c, s.name, files), config } } : {};
        if (!w) return publish(c, s.name, assets);
        const bindings: { type: string; name: string; [k: string]: unknown }[] = [];
        // Each name counts once. What Skyrig made comes first, then what the owner typed, then what stands in the file of the app.
        const add = (type: string, name: string, more: Record<string, unknown>) => { if (!bindings.some((b) => b.name === name)) bindings.push({ type, name, ...more }); };
        if (w.database) add('d1', w.database.binding, { id: w.database.id });
        if (w.storage) add('r2_bucket', w.storage.binding, { bucket_name: w.storage.bucket });
        if (w.assets?.binding) add('assets', w.assets.binding, {});
        for (const [k, v] of Object.entries(s.secretEnv)) add('secret_text', k, { text: v });
        for (const [k, v] of Object.entries(w.vars)) if (typeof v === 'string') add('plain_text', k, { text: v }); else add('json', k, { json: v });
        for (const [k, v] of Object.entries(s.env)) add('plain_text', k, { text: v });
        // New tables come first: the version that is online does not mind them, and the new one needs them.
        if (w.database) await migrate(c, w.database.id, w.database.migrations);
        return publish(c, s.name, { ...assets, main_module: w.main, bindings, compatibility_date: w.date ?? DATE, compatibility_flags: w.flags, observability: { enabled: true } }, w.modules);
      },
      async rollback(c, name, version) {
        if (!/^[0-9a-f-]{36}$/.test(version)) throw new SkyrigError('VALIDATION_FAILED', 'This is not a version.', { provider: 'cloudflare' });
        await http(c.secret).send({ method: 'POST', path: script(c, name, '/deployments'), json: { strategy: 'percentage', versions: [{ percentage: 100, version_id: version }] }, ...sig(c) });
        return { resource: worker(name), url: `https://${name}.${await domain(c)}.workers.dev`, revision: version };
      },
      /** Finished pages write no lines, so for them this is empty. */
      async logs(c, name, limit) {
        const to = Date.now();
        const { result } = await http(c.secret).json<Envelope<{ events?: { events?: { timestamp?: number; $metadata: { message?: string; error?: string } }[] } }>>({
          method: 'POST', path: at(c, 'workers/observability/telemetry/query'), ...sig(c),
          json: { queryId: 'skyrig-lines', timeframe: { from: to - 24 * 3600_000, to }, view: 'events', limit, parameters: { filters: [{ key: '$metadata.service', operation: 'eq', type: 'string', value: name }] } },
        });
        return (result.events?.events ?? []).map((e) => ({ at: new Date(e.timestamp ?? to).toISOString(), text: e.$metadata.error ?? e.$metadata.message ?? '' }));
      },
      destroy: async (c, name) => { await http(c.secret).send({ method: 'DELETE', path: script(c, name), ...sig(c) }); },
    },
    balancer: {
      address: async (c, name) => `https://${name}.${await domain(c)}.workers.dev`,
      deploy: (c, s) => publish(c, s.name, { main_module: 'main.js', bindings: [{ type: 'plain_text', name: 'ORIGINS', text: JSON.stringify(s.origins) }, { type: 'plain_text', name: 'MODE', text: s.mode }] }, [{ path: 'main.js', type: 'application/javascript+module', data: BALANCER }]),
    },
    database: {
      find: async (c, s) => { const d = (await databases(c, s.name)).find((x) => x.name === s.name); return d ? foundD1(d) : null; },
      /** The app reaches it without a password, so there is none to keep. */
      credentials: async () => ({}),
      create: async (c, s) => ({ resource: foundD1((await http(c.secret).json<Envelope<D1>>({ method: 'POST', path: at(c, 'd1/database'), json: { name: s.name, ...(HINTS[s.region] ? { primary_location_hint: HINTS[s.region] } : {}) }, ...sig(c) })).result), secrets: {} }),
      destroy: async (c, id) => { await http(c.secret).send({ method: 'DELETE', path: d1Path(c, id), ...sig(c) }); },
      rewind: { days: 7, to: async (c, id, when) => { await http(c.secret).send({ method: 'POST', path: d1Path(c, id, '/time_travel/restore'), query: { timestamp: when }, ...sig(c) }); } },
    },
    storage: {
      find: async (c, s) => { const b = (await buckets(c)).find((x) => x.name === s.name); return b ? found(b) : null; },
      credentials,
      async create(c, s) {
        const b = (await http(c.secret).json<Envelope<Bucket>>({ method: 'POST', path: at(c, 'r2/buckets'), json: { name: s.name, ...(HINTS[s.region] ? { locationHint: HINTS[s.region] } : {}) }, ...sig(c) })).result;
        return { resource: found(b), secrets: s.bound ? {} : await credentials(c, b.name) };
      },
      destroy: async (c, name) => { await http(c.secret).send({ method: 'DELETE', path: at(c, `r2/buckets/${encodeURIComponent(name)}`), ...sig(c) }); },
    },
  };
}
const sig = (c: Context) => (c.signal ? { signal: c.signal } : {});
