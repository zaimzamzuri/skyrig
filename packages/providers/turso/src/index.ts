import { SkyrigError, type QuotaObservation } from '@skyrig/contracts';
import { HttpClient, type Capability, type Context, type Created, type FoundResource, type HttpOptions, type ProviderAdapter } from '@skyrig/provider-sdk';

const REGIONS: Readonly<Record<string, string>> = { tokyo: 'aws-ap-northeast-1', 'us-east': 'aws-us-east-1', 'us-west': 'aws-us-west-2', europe: 'aws-eu-west-1' };
const capability: Capability = {
  service: 'turso-sqlite', kind: 'database', classification: 'hard-limited-free', needsBilling: false, regions: Object.keys(REGIONS), engines: ['sqlite'], hiddenCosts: [],
  notes: ['All databases of a free account live in one region. If the account has one already, that decides.'],
  docs: 'https://turso.tech/pricing', verifiedOn: '2026-12-28',
};
interface Database { Name: string; DbId: string; Hostname: string; primaryRegion?: string; group?: string }
interface Group { name: string; primary?: string }
interface Organization { name: string; slug: string; type?: string; overages?: boolean; plan_id?: string }
interface Usage { rows_read?: number; rows_written?: number; storage_bytes?: number; databases?: number }
/** The free plan, from the page above. */
const FREE = { rows_read: 500_000_000, rows_written: 10_000_000, storage_bytes: 5e9, databases: 100 } as const;

export function turso(o: Pick<HttpOptions, 'fetch' | 'sleep'> & { baseUrl?: string } = {}): ProviderAdapter {
  const http = (secret: string) => new HttpClient({
    provider: 'turso', baseUrl: o.baseUrl ?? 'https://api.turso.tech/v1', ...(o.fetch ? { fetch: o.fetch } : {}), ...(o.sleep ? { sleep: o.sleep } : {}), authorize: async () => ({ authorization: `Bearer ${secret}` }),
  });
  const base = (c: Context) => `organizations/${encodeURIComponent(c.accountId)}`;
  const found = (d: Database): FoundResource => ({ kind: 'turso-database', nativeId: d.Name, name: d.Name, region: d.primaryRegion ?? null, metadata: { group: d.group ?? null } });
  const databases = async (c: Context) => (await http(c.secret).json<{ databases: Database[] }>({ path: `${base(c)}/databases`, ...sig(c) })).databases;
  /** The app gets a key for its own database only, which cannot do anything else in the account. */
  const keyOf = async (c: Context, d: Database): Promise<Record<string, string>> => {
    const { jwt } = await http(c.secret).json<{ jwt: string }>({ method: 'POST', path: `${base(c)}/databases/${encodeURIComponent(d.Name)}/auth/tokens`, query: { expiration: 'never', authorization: 'full-access' }, ...sig(c) });
    const url = `libsql://${d.Hostname}`;
    return { DB_CONNECTION: 'libsql', DATABASE_URL: url, DATABASE_AUTH_TOKEN: jwt, TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: jwt };
  };
  const organizations = async (secret: string, signal?: AbortSignal) => http(secret).json<Organization[]>({ path: 'organizations', ...(signal ? { signal } : {}) });
  return {
    id: 'turso', name: 'Turso', isMock: false, capabilities: [capability], keyHelp: { url: 'https://docs.turso.tech/api-reference/authentication', text: 'Make a key for one organization, with only the rights that Skyrig needs. The free plan needs no card.',
      steps: ['Sign up at Turso with the free plan.', 'Install its command line tool and sign in: turso auth login',
        'Make a key for your organization, here called my-org: turso auth api-tokens mint skyrig --org my-org --scope read --scope db:create --scope db:mint-token --scope group:create --scope org:read', 'Copy the key. It is shown once.'] },
    async authenticate({ secret, signal }) {
      const all = await organizations(secret, signal);
      // Use above the free amount is only billed after the owner has switched that on. Without it, queries fail.
      return all.map((x) => ({ externalId: x.slug, label: x.name === 'personal' ? x.slug : x.name, billing: x.overages === undefined ? 'unknown' as const : x.overages ? 'active' as const : 'inactive' as const }));
    },
    inventory: async (c) => ({ found: (await databases(c)).map(found), unseen: [] }),
    async quotas(c) {
      const at = new Date(); const next = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1)).toISOString();
      const org = (await organizations(c.secret, c.signal)).find((x) => x.slug === c.accountId);
      const free = org?.plan_id === undefined || /^(free|starter)$/i.test(org.plan_id);
      const used = (await http(c.secret).json<{ organization: { usage: Usage } }>({ path: `${base(c)}/usage`, ...sig(c) })).organization.usage;
      return ([['rows_read', 'rows read', 'rows', true], ['rows_written', 'rows written', 'rows', true], ['storage_bytes', 'storage', 'bytes', false], ['databases', 'databases', 'databases', false]] as const).map(([k, metric, unit, monthly]): QuotaObservation => ({
        providerAccountId: c.accountId, serviceId: capability.service, metric, unit, scope: 'organization', limit: free ? FREE[k] : null, observedUsage: used[k] ?? null, estimatedUsage: null, reservedUsage: 0,
        resetAt: monthly ? next : null, observedAt: at.toISOString(), source: 'provider-api', confidence: used[k] === undefined ? 'unknown' : 'verified', overageBehavior: org?.overages ? 'billed' : 'hard-stop',
      }));
    },
    database: {
      find: async (c, s) => { const d = (await databases(c)).find((x) => x.Name === s.name); return d ? found(d) : null; },
      async credentials(c, id) {
        return keyOf(c, (await http(c.secret).json<{ database: Database }>({ path: `${base(c)}/databases/${encodeURIComponent(id)}`, ...sig(c) })).database);
      },
      async create(c, s): Promise<Created> {
        const location = REGIONS[s.region];
        if (!location) throw new SkyrigError('REGION_UNAVAILABLE', `Turso is not offered in ${s.region}.`, { provider: 'turso' });
        const h = http(c.secret);
        const { groups } = await h.json<{ groups: Group[] }>({ path: `${base(c)}/groups`, ...sig(c) });
        // A free account may have one group, and a group stands in one region. So a group that is there is used, the closest one first.
        const at = (g: Group) => g.primary === location || `aws-${g.primary}` === location;
        let group = (groups.find(at) ?? groups[0])?.name;
        if (!group) {
          group = 'default';
          await h.json({ method: 'POST', path: `${base(c)}/groups`, json: { name: group, location }, ...sig(c) });
        }
        await h.json({ method: 'POST', path: `${base(c)}/databases`, json: { name: s.name, group }, ...sig(c) });
        const { database } = await h.json<{ database: Database }>({ path: `${base(c)}/databases/${encodeURIComponent(s.name)}`, ...sig(c) });
        return { resource: found(database), secrets: await keyOf(c, database) };
      },
      destroy: async (c, id) => { await http(c.secret).send({ method: 'DELETE', path: `${base(c)}/databases/${encodeURIComponent(id)}`, ...sig(c) }); },
    },
  };
}
const sig = (c: Context) => (c.signal ? { signal: c.signal } : {});
