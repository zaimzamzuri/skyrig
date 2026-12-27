import { createHash } from 'node:crypto';
import { SkyrigError } from '@skyrig/contracts';
import { HttpClient, sleep as realSleep, type Capability, type Context, type FoundResource, type HttpOptions, type ProviderAdapter } from '@skyrig/provider-sdk';

const HINTS: Readonly<Record<string, string>> = { singapore: 'apac', tokyo: 'apac', sydney: 'oc', 'us-east': 'enam', 'us-west': 'wnam', europe: 'weur' };
const r2: Capability = {
  service: 'cloudflare-r2', kind: 'storage', classification: 'recurring-free-with-overage', needsBilling: true, regions: Object.keys(HINTS),
  hiddenCosts: ['R2 has to be switched on with a payment method. Above 10 GB a month, storage costs $0.0185 per GB-month for new customers from 1 January 2027.'],
  docs: 'https://developers.cloudflare.com/r2/pricing/', verifiedOn: '2026-12-27',
};
interface Envelope<T> { result: T; result_info?: { page?: number; total_pages?: number; total_count?: number; per_page?: number; cursor?: string } }
interface Bucket { name: string; location?: string }
interface Token { id: string; name: string; value?: string }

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
  return {
    id: 'cloudflare', name: 'Cloudflare', isMock: false, capabilities: [r2], keyHelp: { url: 'https://developers.cloudflare.com/fundamentals/api/get-started/create-token/', text: 'Make a token that may edit Workers R2 Storage and Account API Tokens. R2 has to be switched on first, and that needs a payment method.' },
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
    inventory: async (c) => (await buckets(c)).map(found),
    quotas: async (c) => ([['storage', 'GB-month', 10], ['class-a', 'operations', 1_000_000], ['class-b', 'operations', 10_000_000]] as const).map(([metric, unit, limit]) => ({
      providerAccountId: c.accountId, serviceId: r2.service, metric, unit, scope: 'account' as const, limit, observedUsage: null, estimatedUsage: null, reservedUsage: 0, resetAt: null,
      observedAt: new Date().toISOString(), source: 'registry' as const, confidence: 'unknown' as const, overageBehavior: 'billed' as const,
    })),
    storage: {
      find: async (c, s) => { const b = (await buckets(c)).find((x) => x.name === s.name); return b ? found(b) : null; },
      credentials,
      async create(c, s) {
        const b = (await http(c.secret).json<Envelope<Bucket>>({ method: 'POST', path: at(c, 'r2/buckets'), json: { name: s.name, ...(HINTS[s.region] ? { locationHint: HINTS[s.region] } : {}) }, ...sig(c) })).result;
        return { resource: found(b), secrets: await credentials(c, b.name) };
      },
      destroy: async (c, name) => { await http(c.secret).send({ method: 'DELETE', path: at(c, `r2/buckets/${encodeURIComponent(name)}`), ...sig(c) }); },
    },
  };
}
const sig = (c: Context) => (c.signal ? { signal: c.signal } : {});
