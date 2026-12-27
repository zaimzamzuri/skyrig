import { randomBytes } from 'node:crypto';
import { SkyrigError } from '@skyrig/contracts';
import { Digest, HttpClient, sleep as realSleep, type Capability, type Context, type FoundResource, type HttpOptions, type ProviderAdapter } from '@skyrig/provider-sdk';

const REGIONS: Readonly<Record<string, string>> = { singapore: 'ap-southeast-1', 'us-east': 'us-east-1', 'us-west': 'us-west-2', europe: 'eu-central-1', tokyo: 'ap-northeast-1' };
const capability: Capability = {
  service: 'tidb-starter', kind: 'database', classification: 'hard-limited-free', needsBilling: false, regions: Object.keys(REGIONS), engines: ['mysql'],
  hiddenCosts: [], docs: 'https://docs.pingcap.com/tidbcloud/select-cluster-tier/', verifiedOn: '2026-12-27',
};
interface Cluster { clusterId: string; displayName: string; state: string; region?: { name?: string }; userPrefix?: string; endpoints?: { public?: { host?: string; port?: number } }; spendingLimit?: { monthly?: number } }
/** Upper and lower case, a digit and a sign, so that it passes any rule about strong passwords. */
const password = () => `${randomBytes(24).toString('base64url')}aZ7-`;
const APP_USER = 'app';

/** The key has two halves: "public:private". */
export function tidb(o: Pick<HttpOptions, 'fetch' | 'sleep'> & { clustersUrl?: string; iamUrl?: string } = {}): ProviderAdapter {
  const sleep = o.sleep ?? realSleep;
  const http = (secret: string, baseUrl: string) => {
    const cut = secret.indexOf(':');
    if (cut < 1 || cut === secret.length - 1) throw new SkyrigError('VALIDATION_FAILED', 'Please enter both halves of the TiDB Cloud key, like public:private.', { provider: 'tidb-cloud' });
    const d = new Digest(secret.slice(0, cut), secret.slice(cut + 1));
    return new HttpClient({ provider: 'tidb-cloud', baseUrl, ...(o.fetch ? { fetch: o.fetch } : {}), sleep, authorize: d.authorize, challenge: d.challenge, errorCode: (b) => (b as { code?: unknown }).code });
  };
  const clusters = (secret: string) => http(secret, o.clustersUrl ?? 'https://serverless.tidbapi.com/v1beta1');
  const iam = (secret: string) => http(secret, o.iamUrl ?? 'https://iam.tidbapi.com/v1beta1');
  const found = (x: Cluster): FoundResource => ({ kind: 'tidb-instance', nativeId: x.clusterId, name: x.displayName, region: x.region?.name ?? null, metadata: { state: x.state, spendingLimit: x.spendingLimit?.monthly ?? 0 } });
  const list = async (secret: string, signal?: AbortSignal): Promise<Cluster[]> => {
    const all: Cluster[] = [];
    let pageToken: string | undefined;
    for (let i = 0; i < 20; i++) {
      const r = await clusters(secret).json<{ clusters?: Cluster[]; nextPageToken?: string }>({ path: 'clusters', query: { pageSize: 100, pageToken }, ...(signal ? { signal } : {}) });
      all.push(...(r.clusters ?? []));
      if (!r.nextPageToken) break;
      pageToken = r.nextPageToken;
    }
    return all.filter((x) => x.state !== 'DELETED' && x.state !== 'DELETING');
  };
  const ready = async (c: Context, id: string): Promise<Cluster> => {
    for (let i = 0; i < 60; i++) {
      const x = await clusters(c.secret).json<Cluster>({ path: `clusters/${encodeURIComponent(id)}`, ...sig(c) });
      if (x.state === 'ACTIVE' && x.endpoints?.public?.host && x.userPrefix) return x;
      if (x.state === 'DELETED' || x.state === 'DELETING') throw new SkyrigError('RESOURCE_NOT_FOUND', 'This TiDB instance is being deleted.', { provider: 'tidb-cloud' });
      await sleep(Math.min(10_000, 1000 * (i + 1)), c.signal);
    }
    throw new SkyrigError('PROVIDER_UNAVAILABLE', 'TiDB Cloud is taking too long with the database.', { provider: 'tidb-cloud', retryable: true });
  };
  /** The app gets a user of its own. If one is there from a try that was cut short, it gets a new password. */
  const credentials = async (c: Context, id: string): Promise<Record<string, string>> => {
    const x = await ready(c, id);
    const name = `${x.userPrefix}.${APP_USER}`;
    const secret = password();
    const users = `clusters/${encodeURIComponent(id)}/sqlUsers`;
    const h = iam(c.secret);
    const have = await h.json({ path: `${users}/${encodeURIComponent(name)}`, ...sig(c) }).then(() => true, (e: unknown) => { if (e instanceof SkyrigError && e.code === 'RESOURCE_NOT_FOUND') return false; throw e; });
    if (have) await h.send({ method: 'PATCH', path: `${users}/${encodeURIComponent(name)}`, json: { password: secret }, repeatable: true, ...sig(c) });
    else await h.send({ method: 'POST', path: users, json: { userName: name, password: secret, builtinRole: 'role_readwrite', autoPrefix: false, authMethod: 'mysql_native_password' }, ...sig(c) });
    return {
      DB_CONNECTION: 'mysql', DB_HOST: x.endpoints!.public!.host!, DB_PORT: String(x.endpoints!.public!.port ?? 4000), DB_DATABASE: 'test', DB_USERNAME: name, DB_PASSWORD: secret,
      // TiDB Cloud refuses connections without TLS. This is where Debian images keep their certificates.
      MYSQL_ATTR_SSL_CA: '/etc/ssl/certs/ca-certificates.crt',
    };
  };
  return {
    id: 'tidb-cloud', name: 'TiDB Cloud', isMock: false, capabilities: [capability], keyHelp: { url: 'https://docs.pingcap.com/api/tidb-cloud-api-overview/', text: 'Make an API key and enter both halves with a colon between them, like public:private. No card is needed.',
      steps: ['Sign up at TiDB Cloud. The Starter plan is free.', 'Open Organization Settings, then API Keys.', 'Create a key with the role Organization Owner.', 'Copy the public and the private half, and enter them here with a colon between them.'] },
    async authenticate({ secret, signal }) {
      await list(secret, signal);
      // The API has no "who am I", so the public half of the key names the account.
      const name = secret.slice(0, secret.indexOf(':'));
      return [{ externalId: name, label: `TiDB Cloud (${name})`, billing: 'inactive' }];
    },
    inventory: async (c) => ({ found: (await list(c.secret, c.signal)).map(found), unseen: [] }),
    /** The API does not tell how much is used. That is said openly instead of showing a zero. */
    quotas: async (c) => (await list(c.secret, c.signal)).map((x) => ({
      providerAccountId: c.accountId, serviceId: capability.service, resourceId: x.clusterId, metric: 'request-units', unit: 'RU', scope: 'database' as const, limit: 50_000_000, observedUsage: null, estimatedUsage: null,
      reservedUsage: 0, resetAt: null, observedAt: new Date().toISOString(), source: 'registry' as const, confidence: 'unknown' as const, overageBehavior: (x.spendingLimit?.monthly ?? 0) > 0 ? 'billed' as const : 'hard-stop' as const,
    })),
    database: {
      find: async (c, s) => { const x = (await list(c.secret, c.signal)).find((k) => k.displayName === s.name); return x ? found(x) : null; },
      credentials,
      async create(c, s) {
        const { regions } = await clusters(c.secret).json<{ regions?: { name: string; regionId?: string; cloudProvider?: string }[] }>({ path: 'regions', ...sig(c) });
        const want = REGIONS[s.region];
        const region = want && regions?.find((r) => (r.regionId ?? r.name).endsWith(want) && (r.cloudProvider ?? 'aws') === 'aws');
        if (!region) throw new SkyrigError('REGION_UNAVAILABLE', `TiDB Cloud is not offered in ${s.region}.`, { provider: 'tidb-cloud' });
        // No spending limit is set: without one the instance stops at the free amount.
        const x = await clusters(c.secret).json<Cluster>({ method: 'POST', path: 'clusters', json: { displayName: s.name, region: { name: region.name } }, ...sig(c) });
        const secrets = await credentials(c, x.clusterId);
        return { resource: found({ ...x, state: 'ACTIVE' }), secrets };
      },
      destroy: async (c, id) => { await clusters(c.secret).send({ method: 'DELETE', path: `clusters/${encodeURIComponent(id)}`, ...sig(c) }); },
    },
  };
}
const sig = (c: Context) => (c.signal ? { signal: c.signal } : {});
