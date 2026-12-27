import { createHash, createPrivateKey, createSign } from 'node:crypto';
import { SkyrigError } from '@skyrig/contracts';
import { HttpClient, sleep as realSleep, type Capability, type ComputeSpec, type Context, type Deployed, type FoundResource, type HttpOptions, type JobSpec, type ProviderAdapter } from '@skyrig/provider-sdk';

const REGIONS: Readonly<Record<string, string>> = { singapore: 'asia-southeast1', 'us-east': 'us-east1', 'us-west': 'us-west1', europe: 'europe-west1', tokyo: 'asia-northeast1', jakarta: 'asia-southeast2', osaka: 'asia-northeast2', 'us-central': 'us-central1', netherlands: 'europe-west4' };
const NEIGHBOURS = { singapore: 'jakarta', jakarta: 'singapore', tokyo: 'osaka', osaka: 'tokyo', 'us-east': 'us-central', 'us-west': 'us-central', 'us-central': 'us-east', europe: 'netherlands', netherlands: 'europe' };
const ZONES: Readonly<Record<string, string>> = { singapore: 'Asia/Singapore', jakarta: 'Asia/Jakarta', tokyo: 'Asia/Tokyo', osaka: 'Asia/Tokyo', 'us-east': 'America/New_York', 'us-west': 'America/Los_Angeles', 'us-central': 'America/Chicago', europe: 'Europe/Brussels', netherlands: 'Europe/Amsterdam' };
const run: Capability = {
  service: 'google-cloud-run', kind: 'compute', classification: 'recurring-free-with-overage', needsBilling: true, regions: Object.keys(REGIONS), runtimes: ['php', 'node', 'python', 'go', 'java', 'ruby', 'dotnet', 'docker'], neighbours: NEIGHBOURS,
  hiddenCosts: [
    'The free compute is counted at the prices of the cheapest regions, so in Singapore it lasts for less.',
    'App images over 0.5 GB, more than 6 active secret versions and traffic to the internet are billed on their own.',
  ],
  docs: 'https://cloud.google.com/run/pricing', verifiedOn: '2026-12-27',
};
const APIS = ['run', 'cloudbuild', 'artifactregistry', 'secretmanager', 'storage', 'logging'].map((n) => `${n}.googleapis.com`);
const REPO = 'skyrig';
/** Only these become secrets; six active secret versions are free, so host names and the like stay ordinary settings. */
const SECRET = /(PASSWORD|SECRET|TOKEN|DATABASE_URL|PRIVATE|ConnectionStrings|KEY$|KEY_BASE$)/;

interface Key { project_id: string; client_email: string; private_key: string; private_key_id?: string }
interface Operation { name: string; done?: boolean; error?: { code?: number }; response?: Record<string, unknown>; metadata?: Record<string, unknown> }
interface Execution { completionTime?: string; succeededCount?: number; failedCount?: number }
interface Service { name: string; uri?: string; etag?: string; latestReadyRevision?: string; latestCreatedRevision?: string; terminalCondition?: { state?: string }; template?: unknown }
type Hosts = 'run' | 'cloudbuild' | 'artifactregistry' | 'secretmanager' | 'storage' | 'logging' | 'cloudscheduler' | 'serviceusage' | 'cloudresourcemanager' | 'oauth2';

export function google(o: Pick<HttpOptions, 'fetch' | 'sleep'> & { baseUrl?: (host: Hosts) => string } = {}): ProviderAdapter {
  const sleep = o.sleep ?? realSleep;
  const base = o.baseUrl ?? ((h: Hosts) => `https://${h}.googleapis.com`);
  const common = { provider: 'google', ...(o.fetch ? { fetch: o.fetch } : {}), sleep, errorCode: (b: unknown) => (b as { error?: { status?: unknown } | string }).error instanceof Object ? (b as { error: { status?: unknown } }).error.status : (b as { error?: unknown }).error };
  const parse = (secret: string): Key => {
    try {
      const k = JSON.parse(secret) as Partial<Key>;
      if (k.project_id && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(k.project_id) && k.client_email && k.private_key) { createPrivateKey(k.private_key); return k as Key; }
    } catch { /* said below */ }
    throw new SkyrigError('VALIDATION_FAILED', 'This is not a key file of a Google service account.', { provider: 'google' });
  };
  const tokens = new Map<string, { token: string; until: number }>();
  const token = async (secret: string): Promise<string> => {
    const id = createHash('sha256').update(secret).digest('hex');
    const have = tokens.get(id);
    if (have && have.until > Date.now() + 60_000) return have.token;
    const k = parse(secret);
    const now = Math.floor(Date.now() / 1000);
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const head = `${enc({ alg: 'RS256', typ: 'JWT', ...(k.private_key_id ? { kid: k.private_key_id } : {}) })}.${enc({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
    const assertion = `${head}.${createSign('RSA-SHA256').update(head).sign(k.private_key, 'base64url')}`;
    let r: { access_token: string; expires_in: number };
    try {
      r = await new HttpClient({ ...common, baseUrl: base('oauth2'), authorize: async () => ({}) }).json({
        method: 'POST', path: 'token', repeatable: true, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      });
    } catch (e) {
      if (e instanceof SkyrigError && e.code === 'VALIDATION_FAILED') throw new SkyrigError('CREDENTIAL_EXPIRED', 'Google did not accept this key.', { provider: 'google', details: e.details });
      throw e;
    }
    tokens.set(id, { token: r.access_token, until: Date.now() + r.expires_in * 1000 });
    return r.access_token;
  };
  const at = (host: Hosts, c: Pick<Context, 'secret'>) => new HttpClient({ ...common, baseUrl: base(host), timeoutMs: 120_000, authorize: async () => ({ authorization: `Bearer ${await token(c.secret)}` }) });
  const missing = <T>(p: Promise<T>): Promise<T | null> => p.catch((e: unknown) => { if (e instanceof SkyrigError && e.code === 'RESOURCE_NOT_FOUND') return null; throw e; });

  const wait = async (c: Context, host: Hosts, path: (name: string) => string, first: Operation, what: string): Promise<Operation> => {
    let op = first;
    for (let i = 0; !op.done; i++) {
      if (i >= 180) throw new SkyrigError('PROVIDER_UNAVAILABLE', `Google is taking too long: ${what}.`, { provider: 'google', retryable: true });
      await sleep(Math.min(10_000, 1000 * (i + 1)), c.signal);
      op = await at(host, c).json<Operation>({ path: path(op.name), ...sig(c) });
    }
    if (op.error) throw new SkyrigError('DEPLOYMENT_FAILED', `Google could not finish: ${what}.`, { provider: 'google', retryable: true, details: { upstreamCode: op.error.code } });
    return op;
  };
  const enable = async (c: Context, more: readonly string[] = []): Promise<void> => {
    const wanted = [...APIS, ...more];
    const { services } = await at('serviceusage', c).json<{ services?: { state?: string; name?: string }[] }>({ path: `v1/projects/${c.accountId}/services:batchGet?${wanted.map((a) => `names=${encodeURIComponent(`projects/${c.accountId}/services/${a}`)}`).join('&')}`, ...sig(c) });
    const off = wanted.filter((a) => !services?.some((s) => s.name?.endsWith(`/${a}`) && s.state === 'ENABLED'));
    if (off.length === 0) return;
    const op = await at('serviceusage', c).json<Operation>({ method: 'POST', path: `v1/projects/${c.accountId}/services:batchEnable`, json: { serviceIds: off }, ...sig(c) });
    await wait(c, 'serviceusage', (n) => `v1/${n}`, op, 'switching on its services');
  };
  /** Google runs apps and jobs as this user of the project. */
  const runner = async (c: Context): Promise<string> => {
    const { name } = await at('cloudresourcemanager', c).json<{ name: string }>({ path: `v3/projects/${c.accountId}`, ...sig(c) });
    return `${name.replace('projects/', '')}-compute@developer.gserviceaccount.com`;
  };
  const build = async (c: Context, s: Pick<ComputeSpec, 'name' | 'source'>, region: string, reuse = false): Promise<string> => {
    const src = s.source!;
    const p = c.accountId;
    const tag = src.digest.slice(0, 16);
    if (reuse && await missing(at('artifactregistry', c).json({ path: `v1/projects/${p}/locations/${region}/repositories/${REPO}/packages/${s.name}/tags/${tag}`, ...sig(c) }))) return `${region}-docker.pkg.dev/${p}/${REPO}/${s.name}:${tag}`;
    if (!await missing(at('artifactregistry', c).json({ path: `v1/projects/${p}/locations/${region}/repositories/${REPO}`, ...sig(c) }))) {
      const op = await at('artifactregistry', c).json<Operation>({ method: 'POST', path: `v1/projects/${p}/locations/${region}/repositories`, query: { repositoryId: REPO }, json: { format: 'DOCKER' }, ...sig(c) });
      await wait(c, 'artifactregistry', (n) => `v1/${n}`, op, 'the place for app images');
    }
    const bucket = `${p}-skyrig-${region}`;
    if (!await missing(at('storage', c).json({ path: `storage/v1/b/${bucket}`, ...sig(c) }))) {
      await at('storage', c).json({ method: 'POST', path: 'storage/v1/b', query: { project: p }, ...sig(c), json: {
        name: bucket, location: region, iamConfiguration: { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: 'enforced' }, lifecycle: { rule: [{ action: { type: 'Delete' }, condition: { age: 1 } }] },
      } });
    }
    const object = `${s.name}/${src.digest}.tar.gz`;
    await at('storage', c).json({ method: 'POST', path: `upload/storage/v1/b/${bucket}/o`, query: { uploadType: 'media', name: object }, headers: { 'content-type': 'application/gzip' }, body: await src.pack(), repeatable: true, ...sig(c) });
    const image = `${region}-docker.pkg.dev/${p}/${REPO}/${s.name}:${tag}`;
    try {
      const { buildOperation } = await at('run', c).json<{ buildOperation: Operation }>({ method: 'POST', path: `v2/projects/${p}/locations/${region}/builds:submit`, ...sig(c),
        json: { storageSource: { bucket, object }, imageUri: image, ...(src.hasDockerfile ? { dockerBuild: {} } : { buildpackBuild: {} }) } });
      await wait(c, 'cloudbuild', (n) => `v1/${n}`, buildOperation, 'building the app');
    } finally {
      await at('storage', c).send({ method: 'DELETE', path: `storage/v1/b/${bucket}/o/${encodeURIComponent(object)}`, repeatable: true }).catch(() => undefined);
    }
    return image;
  };
  /** One secret for each value. A value that did not change keeps its version, because versions cost money. */
  const secrets = async (c: Context, s: Pick<ComputeSpec, 'name' | 'secretEnv'>, nameOf = (_key: string) => s.name): Promise<{ name: string; valueSource: { secretKeyRef: { secret: string; version: string } } }[]> => {
    const wanted = Object.entries(s.secretEnv).filter(([k]) => SECRET.test(k));
    if (wanted.length === 0) return [];
    const h = at('secretmanager', c);
    const reader = `serviceAccount:${await runner(c)}`;
    const out = [];
    for (const [key, value] of wanted) {
      const id = `${nameOf(key)}-${key.toLowerCase().replaceAll('_', '-')}`;
      const path = `v1/projects/${c.accountId}/secrets/${id}`;
      const print = createHash('sha256').update(value).digest('hex').slice(0, 40);
      const have = await missing(h.json<{ labels?: Record<string, string> }>({ path, ...sig(c) }));
      if (!have) {
        await h.json({ method: 'POST', path: `v1/projects/${c.accountId}/secrets`, query: { secretId: id }, json: { replication: { automatic: {} }, labels: { 'made-by': 'skyrig' } }, ...sig(c) });
        await h.json({ method: 'POST', path: `${path}:setIamPolicy`, json: { policy: { bindings: [{ role: 'roles/secretmanager.secretAccessor', members: [reader] }] } }, repeatable: true, ...sig(c) });
      } else if (have.labels?.['made-by'] !== 'skyrig') throw new SkyrigError('RESOURCE_CONFLICT', 'Google has a secret with this name that Skyrig did not make.', { provider: 'google' });
      let version = have?.labels?.['value'] === print ? have.labels['version'] : undefined;
      if (!version) {
        const v = await h.json<{ name: string }>({ method: 'POST', path: `${path}:addVersion`, json: { payload: { data: Buffer.from(value).toString('base64') } }, ...sig(c) });
        version = v.name.split('/').pop()!;
        await h.json({ method: 'PATCH', path, query: { updateMask: 'labels' }, json: { labels: { 'made-by': 'skyrig', value: print, version } }, repeatable: true, ...sig(c) });
      }
      out.push({ name: key, valueSource: { secretKeyRef: { secret: id, version } } });
    }
    return out;
  };
  const found = (s: Service): FoundResource => ({ kind: 'cloud-run-service', nativeId: s.name, name: s.name.split('/').pop()!, region: s.name.split('/')[3] ?? null, metadata: { ready: s.terminalCondition?.state ?? null } });
  const own = (c: Context, id: string, kind: 'services' | 'jobs' = 'services'): string => {
    if (!new RegExp(`^projects/${c.accountId}/locations/[a-z0-9-]+/${kind}/[a-z][a-z0-9-]*$`).test(id)) throw new SkyrigError('VALIDATION_FAILED', 'This is not an app of this account.', { provider: 'google' });
    return id;
  };
  const deployed = async (c: Context, name: string): Promise<Deployed> => {
    const s = await at('run', c).json<Service>({ path: `v2/${name}`, ...sig(c) });
    if (s.terminalCondition?.state !== 'CONDITION_SUCCEEDED' || !s.uri || !s.latestReadyRevision) throw new SkyrigError('DEPLOYMENT_FAILED', 'Google placed the app, but it does not start.', { provider: 'google', retryable: true });
    return { resource: found(s), url: s.uri, revision: s.latestReadyRevision.split('/').pop()! };
  };
  return {
    id: 'google-cloud-run', name: 'Google Cloud Run', isMock: false, capabilities: [run], keyHelp: { url: 'https://docs.cloud.google.com/iam/docs/keys-create-delete', text: 'Make a service account for Skyrig in a project of its own, and paste the whole key file. Google needs a billing account, even for the free amounts.',
      steps: ['In the Google Cloud console, make a new project only for Skyrig.', 'Link a billing account to it, and set a budget alert under Billing, Budgets & alerts.', 'Open IAM & Admin, Service Accounts, and create one with the role Owner of this project.', 'Open it, then Keys, Add key, Create new key, JSON. A file arrives on your computer.', 'Open that file in a text editor, copy all of it and paste it here. Then delete the file.'] },
    async authenticate({ secret, signal }) {
      const k = parse(secret);
      await at('serviceusage', { secret }).json({ path: `v1/projects/${k.project_id}/services/run.googleapis.com`, ...(signal ? { signal } : {}) });
      return [{ externalId: k.project_id, label: k.project_id, billing: 'unknown' }];
    },
    async inventory(c) {
      const out: FoundResource[] = [];
      for (const region of Object.values(REGIONS)) {
        for (let pageToken: string | undefined, i = 0; i < 20; i++) {
          const r = await at('run', c).json<{ services?: Service[]; nextPageToken?: string }>({ path: `v2/projects/${c.accountId}/locations/${region}/services`, query: { pageSize: 100, pageToken }, ...sig(c) });
          out.push(...(r.services ?? []).map(found));
          if (!r.nextPageToken) break;
          pageToken = r.nextPageToken;
        }
      }
      return { found: out, unseen: ['cloud-run-job'] };
    },
    quotas: async (c) => ([['requests', 'requests', 2_000_000], ['cpu', 'vCPU-seconds', 180_000], ['memory', 'GiB-seconds', 360_000]] as const).map(([metric, unit, limit]) => ({
      providerAccountId: c.accountId, serviceId: run.service, metric, unit, scope: 'billing-account' as const, limit, observedUsage: null, estimatedUsage: null, reservedUsage: 0, resetAt: null,
      observedAt: new Date().toISOString(), source: 'registry' as const, confidence: 'unknown' as const, overageBehavior: 'billed' as const,
    })),
    compute: {
      async deploy(c, s) {
        const region = REGIONS[s.region];
        if (!region) throw new SkyrigError('REGION_UNAVAILABLE', `Google Cloud Run is not offered in ${s.region}.`, { provider: 'google' });
        await enable(c);
        const image = s.image ?? await build(c, s, region);
        const parent = `projects/${c.accountId}/locations/${region}`;
        const name = `${parent}/services/${s.name}`;
        const plain = Object.entries({ ...s.env, ...Object.fromEntries(Object.entries(s.secretEnv).filter(([k]) => !SECRET.test(k))) }).map(([k, value]) => ({ name: k, value }));
        const service = {
          labels: { 'made-by': 'skyrig' }, ingress: 'INGRESS_TRAFFIC_ALL', invokerIamDisabled: true,
          template: {
            scaling: { minInstanceCount: s.scaleToZero ? 0 : 1, maxInstanceCount: s.maxInstances },
            // cpuIdle has to be said: with limits but without it, Google bills the app for every second it is up.
            containers: [{ image, env: [...plain, ...await secrets(c, s)], resources: { limits: { memory: `${s.memoryMiB}Mi`, cpu: '1' }, cpuIdle: true, startupCpuBoost: true } }],
          },
          traffic: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST', percent: 100 }],
        };
        const old = await missing(at('run', c).json<Service & { labels?: Record<string, string> }>({ path: `v2/${name}`, ...sig(c) }));
        if (old && old.labels?.['made-by'] !== 'skyrig') throw new SkyrigError('RESOURCE_CONFLICT', 'Google has an app with this name that Skyrig did not make.', { provider: 'google' });
        const op = old
          ? await at('run', c).json<Operation>({ method: 'PATCH', path: `v2/${name}`, json: { ...service, etag: old.etag }, ...sig(c) })
          : await at('run', c).json<Operation>({ method: 'POST', path: `v2/${parent}/services`, query: { serviceId: s.name }, json: service, ...sig(c) });
        await wait(c, 'run', (n) => `v2/${n}`, op, 'starting the app');
        return { ...await deployed(c, name), image };
      },
      async rollback(c, id, revision) {
        const name = own(c, id);
        if (!/^[a-z][a-z0-9-]{0,62}$/.test(revision)) throw new SkyrigError('VALIDATION_FAILED', 'This is not a revision.', { provider: 'google' });
        const op = await at('run', c).json<Operation>({ method: 'PATCH', path: `v2/${name}`, query: { updateMask: 'traffic' }, json: { traffic: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision, percent: 100 }] }, ...sig(c) });
        await wait(c, 'run', (n) => `v2/${n}`, op, 'going back to the earlier version');
        return { ...await deployed(c, name), revision };
      },
      async logs(c, id, limit) {
        const [, , , region, , service] = own(c, id).split('/');
        const r = await at('logging', c).json<{ entries?: { timestamp?: string; textPayload?: string; jsonPayload?: unknown }[] }>({ method: 'POST', path: 'v2/entries:list', repeatable: true, ...sig(c), json: {
          resourceNames: [`projects/${c.accountId}`], orderBy: 'timestamp desc', pageSize: Math.min(limit, 500), filter: `resource.type="cloud_run_revision" AND resource.labels.service_name="${service}" AND resource.labels.location="${region}"`,
        } });
        return (r.entries ?? []).map((e) => ({ at: e.timestamp ?? '', text: e.textPayload ?? JSON.stringify(e.jsonPayload ?? '') }));
      },
      async destroy(c, id) {
        const op = await at('run', c).json<Operation>({ method: 'DELETE', path: `v2/${own(c, id)}`, ...sig(c) });
        await wait(c, 'run', (n) => `v2/${n}`, op, 'removing the app');
      },
    },
    jobs: {
      async put(c, s: JobSpec) {
        const region = REGIONS[s.region];
        if (!region) throw new SkyrigError('REGION_UNAVAILABLE', `Google Cloud Run is not offered in ${s.region}.`, { provider: 'google' });
        await enable(c, ['cloudscheduler.googleapis.com']);
        const image = await build(c, s, region, true);
        const parent = `projects/${c.accountId}/locations/${region}`;
        const name = `${parent}/jobs/${s.name}`;
        const plain = Object.entries({ ...s.env, ...Object.fromEntries(Object.entries(s.secretEnv).filter(([k]) => !SECRET.test(k) || k === 'DATABASE_URL')) }).filter(([k]) => k !== 'DATABASE_URL').map(([k, value]) => ({ name: k, value }));
        const { DATABASE_URL: _, ...hidden } = s.secretEnv;
        const env = [...plain, ...await secrets(c, { name: s.name, secretEnv: hidden }, (k) => (s.sharedSecrets.includes(k) ? s.secretsOf : s.name))];
        // One try only: a second one an hour later comes from the clock, and a restore must not run twice.
        const job = { labels: { 'made-by': 'skyrig' }, template: { taskCount: 1, template: { maxRetries: 0, timeout: '3600s', containers: [{ image, env, resources: { limits: { memory: '512Mi', cpu: '1' } } }] } } };
        const old = await missing(at('run', c).json<{ labels?: Record<string, string>; etag?: string }>({ path: `v2/${name}`, ...sig(c) }));
        if (old && old.labels?.['made-by'] !== 'skyrig') throw new SkyrigError('RESOURCE_CONFLICT', 'Google has a job with this name that Skyrig did not make.', { provider: 'google' });
        const op = old
          ? await at('run', c).json<Operation>({ method: 'PATCH', path: `v2/${name}`, json: { ...job, etag: old.etag }, ...sig(c) })
          : await at('run', c).json<Operation>({ method: 'POST', path: `v2/${parent}/jobs`, query: { jobId: s.name }, json: job, ...sig(c) });
        await wait(c, 'run', (n) => `v2/${n}`, op, 'preparing the backup');
        const user = await runner(c);
        await at('run', c).json({ method: 'POST', path: `v2/${name}:setIamPolicy`, json: { policy: { bindings: [{ role: 'roles/run.invoker', members: [`serviceAccount:${user}`] }] } }, repeatable: true, ...sig(c) });
        const clock = { name, description: 'Backups made by Skyrig', schedule: s.schedule, timeZone: ZONES[s.region] ?? 'Etc/UTC', retryConfig: { retryCount: 2 }, httpTarget: { uri: `https://run.googleapis.com/v2/${name}:run`, httpMethod: 'POST', oauthToken: { serviceAccountEmail: user, scope: 'https://www.googleapis.com/auth/cloud-platform' } } };
        const h = at('cloudscheduler', c);
        if (await missing(h.json({ path: `v1/${name}`, ...sig(c) }))) await h.json({ method: 'PATCH', path: `v1/${name}`, json: clock, repeatable: true, ...sig(c) });
        else await h.json({ method: 'POST', path: `v1/${parent}/jobs`, json: clock, ...sig(c) });
        return { kind: 'cloud-run-job', nativeId: name, name: s.name, region, metadata: { schedule: s.schedule } };
      },
      async run(c, id, env) {
        const name = own(c, id, 'jobs');
        const op = await at('run', c).json<Operation>({ method: 'POST', path: `v2/${name}:run`, json: { overrides: { containerOverrides: [{ env: Object.entries(env).map(([k, value]) => ({ name: k, value })) }] } }, ...sig(c) });
        const work = String(op.metadata?.['name'] ?? op.response?.['name'] ?? '');
        if (!work.startsWith(`${name}/executions/`)) throw new SkyrigError('PROVIDER_UNAVAILABLE', 'Google did not say which run it started.', { provider: 'google' });
        for (let i = 0; i < 400; i++) {
          const e = await at('run', c).json<Execution>({ path: `v2/${work}`, ...sig(c) });
          if (e.completionTime) {
            if ((e.succeededCount ?? 0) > 0 && !e.failedCount) return;
            throw new SkyrigError('DEPLOYMENT_FAILED', env['MODE'] === 'restore' ? 'Putting the backup back did not work. The copy that was made just before is among the backups.' : 'The backup did not work, so nothing was changed after it.', { provider: 'google', details: { execution: work.split('/').pop() } });
          }
          await sleep(Math.min(10_000, 2000 + 500 * i), c.signal);
          if (c.signal?.aborted) throw new SkyrigError('OPERATION_CANCELLED', 'Stopped.', { provider: 'google' });
        }
        throw new SkyrigError('PROVIDER_UNAVAILABLE', 'The backup takes too long.', { provider: 'google', retryable: true });
      },
    },
  };
}
const sig = (c: Context) => (c.signal ? { signal: c.signal } : {});
