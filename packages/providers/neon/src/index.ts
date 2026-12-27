import { SkyrigError, type QuotaObservation } from '@skyrig/contracts';
import { HttpClient, sleep as realSleep, type Capability, type Context, type Created, type FoundResource, type HttpOptions, type ProviderAdapter } from '@skyrig/provider-sdk';

const REGIONS: Readonly<Record<string, string>> = { singapore: 'aws-ap-southeast-1', 'us-east': 'aws-us-east-1', 'us-west': 'aws-us-west-2', europe: 'aws-eu-central-1', sydney: 'aws-ap-southeast-2' };
const capability: Capability = {
  service: 'neon-postgres', kind: 'database', classification: 'hard-limited-free', needsBilling: false, regions: Object.keys(REGIONS), engines: ['postgresql'],
  hiddenCosts: [], docs: 'https://neon.com/pricing', verifiedOn: '2026-12-27',
};
interface Project {
  id: string; name: string; region_id: string; org_id?: string; pg_version?: number;
  compute_time_seconds?: number; data_transfer_bytes?: number; consumption_period_end?: string;
}
interface Org { id: string; name: string; plan?: string }

export function neon(o: Pick<HttpOptions, 'fetch' | 'sleep'> & { baseUrl?: string } = {}): ProviderAdapter {
  const sleep = o.sleep ?? realSleep;
  const http = (secret: string) => new HttpClient({
    provider: 'neon', baseUrl: o.baseUrl ?? 'https://console.neon.tech/api/v2', ...(o.fetch ? { fetch: o.fetch } : {}), sleep,
    authorize: async () => ({ authorization: `Bearer ${secret}` }), errorCode: (b) => (b as { code?: unknown }).code,
  });
  const found = (p: Project): FoundResource => ({ kind: 'neon-project', nativeId: p.id, name: p.name, region: p.region_id, metadata: { pgVersion: p.pg_version ?? null } });
  const projects = async (c: Context): Promise<Project[]> => {
    const all: Project[] = [];
    for (let cursor: string | undefined, i = 0; i < 20; i++) {
      const r = await http(c.secret).json<{ projects: Project[]; pagination?: { cursor?: string } }>({ path: 'projects', query: { limit: 100, org_id: c.accountId, cursor }, ...sig(c) });
      all.push(...r.projects);
      if (r.projects.length < 100 || !r.pagination?.cursor || r.pagination.cursor === cursor) break;
      cursor = r.pagination.cursor;
    }
    return all;
  };
  const env = (uri: string): Record<string, string> => {
    const u = new URL(uri);
    return {
      DB_CONNECTION: 'pgsql', DB_HOST: u.hostname, DB_PORT: u.port || '5432', DB_DATABASE: decodeURIComponent(u.pathname.slice(1)),
      DB_USERNAME: decodeURIComponent(u.username), DB_PASSWORD: decodeURIComponent(u.password), DB_SSLMODE: 'require', DATABASE_URL: uri,
    };
  };
  const credentials = async (c: Context, id: string) => {
    const { uri } = await http(c.secret).json<{ uri: string }>({ path: `projects/${encodeURIComponent(id)}/connection_uri`, query: { database_name: 'app', role_name: 'app_owner', pooled: true }, ...sig(c) });
    return env(uri);
  };
  return {
    id: 'neon', name: 'Neon', isMock: false, capabilities: [capability], keyHelp: { url: 'https://neon.com/docs/manage/api-keys', text: 'Make a personal or an organization API key. The free plan needs no card.',
      steps: ['Sign up at Neon with the free plan.', 'Open Account settings, then API keys.', 'Create a key and copy it. It is shown once.'] },
    async authenticate({ secret, signal }) {
      const h = http(secret);
      const s = signal ? { signal } : {};
      const who = await h.json<{ account_id: string; auth_method: string }>({ path: 'auth', ...s });
      const orgs = who.auth_method === 'api_key_org' ? [await h.json<Org>({ path: `organizations/${encodeURIComponent(who.account_id)}`, ...s })]
        : (await h.json<{ organizations: Org[] }>({ path: 'users/me/organizations', ...s })).organizations;
      return orgs.map((x) => ({ externalId: x.id, label: x.name, billing: x.plan === undefined ? 'unknown' as const : /^free/i.test(x.plan) ? 'inactive' as const : 'active' as const }));
    },
    inventory: async (c) => ({ found: (await projects(c)).map(found), unseen: [] }),
    async quotas(c) {
      const at = new Date().toISOString();
      const out: QuotaObservation[] = [];
      // One by one and only the first twenty: looking must not wear out the limits it reports.
      for (const p of (await projects(c)).slice(0, 20)) {
        const { project: d } = await http(c.secret).json<{ project: Project }>({ path: `projects/${encodeURIComponent(p.id)}`, ...sig(c) });
        const meter = (metric: string, unit: string, limit: number, used: number | undefined, overageBehavior: QuotaObservation['overageBehavior'], resets: boolean) => out.push({
          providerAccountId: c.accountId, serviceId: capability.service, resourceId: p.id, metric, unit, scope: 'project', limit, observedUsage: used ?? null, estimatedUsage: null, reservedUsage: 0,
          resetAt: resets && d.consumption_period_end ? new Date(d.consumption_period_end).toISOString() : null, observedAt: at, source: 'provider-api', confidence: used === undefined ? 'unknown' : 'verified', overageBehavior,
        });
        meter('compute', 'CU-seconds', 360_000, d.compute_time_seconds, 'suspend', true);
        meter('transfer', 'bytes', 5e9, d.data_transfer_bytes, 'suspend', true);
        // The storage number of the project itself is retired and always says 0. The limit counts for each branch, so the biggest one decides.
        const { branches } = await http(c.secret).json<{ branches: { logical_size?: number }[] }>({ path: `projects/${encodeURIComponent(p.id)}/branches`, ...sig(c) });
        const sizes = branches.flatMap((b) => (b.logical_size === undefined ? [] : [b.logical_size]));
        meter('storage', 'bytes', 1e9, sizes.length > 0 ? Math.max(...sizes) : undefined, 'hard-stop', false);
      }
      return out;
    },
    database: {
      find: async (c, s) => { const p = (await projects(c)).find((x) => x.name === s.name); return p ? found(p) : null; },
      credentials,
      async create(c, s): Promise<Created> {
        const region_id = REGIONS[s.region];
        if (!region_id) throw new SkyrigError('REGION_UNAVAILABLE', `Neon is not offered in ${s.region}.`, { provider: 'neon' });
        const r = await http(c.secret).json<{ project: Project; operations?: { id: string }[]; connection_uris: { connection_uri: string; connection_parameters: { host: string; pooler_host: string } }[] }>({
          method: 'POST', path: 'projects', ...sig(c),
          json: { project: { name: s.name, region_id, org_id: c.accountId, branch: { database_name: 'app', role_name: 'app_owner' }, default_endpoint_settings: { autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 0.25 } } },
        });
        for (const op of r.operations ?? []) await settled(c, r.project.id, op.id);
        const first = r.connection_uris[0];
        if (!first) return { resource: found(r.project), secrets: await credentials(c, r.project.id) };
        const pooled = new URL(first.connection_uri);
        pooled.hostname = first.connection_parameters.pooler_host || pooled.hostname;
        return { resource: found(r.project), secrets: env(pooled.toString()) };
      },
      destroy: async (c, id) => { await http(c.secret).send({ method: 'DELETE', path: `projects/${encodeURIComponent(id)}`, ...sig(c) }); },
    },
  };
  async function settled(c: Context, project: string, id: string): Promise<void> {
    for (let i = 0; i < 60; i++) {
      const { operation } = await http(c.secret).json<{ operation: { status: string } }>({ path: `projects/${encodeURIComponent(project)}/operations/${encodeURIComponent(id)}`, ...sig(c) });
      if (operation.status === 'finished' || operation.status === 'skipped') return;
      if (['failed', 'error', 'cancelled'].includes(operation.status)) throw new SkyrigError('DEPLOYMENT_FAILED', 'Neon could not finish the database.', { provider: 'neon', retryable: true });
      await sleep(Math.min(5000, 500 * (i + 1)), c.signal);
    }
    throw new SkyrigError('PROVIDER_UNAVAILABLE', 'Neon is taking too long with the database.', { provider: 'neon', retryable: true });
  }
}
const sig = (c: Context) => (c.signal ? { signal: c.signal } : {});
