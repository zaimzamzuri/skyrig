import { SkyrigError } from '@skyrig/contracts';
import { HttpClient, sleep as realSleep, type BackupSpec, type Capability, type Context, type FoundResource, type HttpOptions, type ProviderAdapter } from '@skyrig/provider-sdk';

const capability: Capability = {
  service: 'backblaze-b2', kind: 'backup', classification: 'recurring-free-with-overage', needsBilling: false, regions: ['global'],
  hiddenCosts: ['The first 10 GB are free. If the account has a payment method and no daily cap, Backblaze bills more than that. Set the caps under Caps & Alerts.'],
  docs: 'https://www.backblaze.com/cloud-storage/pricing', verifiedOn: '2026-12-28',
};
const NEEDS = ['listBuckets', 'writeBuckets', 'writeKeys', 'listFiles', 'readFiles', 'writeFiles'];
/** It can add and read copies, and it cannot delete any. The most it can do is hide one, and Backblaze keeps a hidden copy for 7 more days. */
const JOB_MAY = ['listBuckets', 'listFiles', 'readFiles', 'writeFiles'];
interface Session { accountId: string; authorizationToken: string; apiInfo: { storageApi: { apiUrl: string; allowed: { capabilities: string[]; buckets?: unknown[] | null } } } }
interface Bucket { bucketId: string; bucketName: string; bucketInfo?: Record<string, string> }
/** Old copies leave by these rules: nightly ones after the days of the stack, the first of each month after a year. */
const rules = (keepDays: number) => [
  { fileNamePrefix: 'db/daily/', daysFromUploadingToHiding: keepDays, daysFromHidingToDeleting: 7 },
  { fileNamePrefix: 'db/monthly/', daysFromUploadingToHiding: 370, daysFromHidingToDeleting: 7 },
  { fileNamePrefix: 'db/before-restore/', daysFromUploadingToHiding: 90, daysFromHidingToDeleting: 7 },
  { fileNamePrefix: 'files/', daysFromUploadingToHiding: null, daysFromHidingToDeleting: keepDays },
];

/** The key has two halves: "keyID:applicationKey". */
export function backblaze(o: Pick<HttpOptions, 'fetch' | 'sleep'> & { baseUrl?: string } = {}): ProviderAdapter {
  const common = { provider: 'backblaze-b2', ...(o.fetch ? { fetch: o.fetch } : {}), sleep: o.sleep ?? realSleep, errorCode: (b: unknown) => (b as { code?: unknown }).code };
  const open = async (secret: string, signal?: AbortSignal): Promise<{ s: Session; call: <T>(name: string, json: unknown, repeatable?: boolean) => Promise<T> }> => {
    if (!/^[^:\s]+:[^:\s]+$/.test(secret)) throw new SkyrigError('VALIDATION_FAILED', 'Please enter both halves of the Backblaze key, like keyID:applicationKey.', { provider: 'backblaze-b2' });
    const s = await new HttpClient({ ...common, baseUrl: o.baseUrl ?? 'https://api.backblazeb2.com', authorize: async () => ({ authorization: `Basic ${Buffer.from(secret).toString('base64')}` }) })
      .json<Session>({ path: 'b2api/v4/b2_authorize_account', ...(signal ? { signal } : {}) });
    const { apiUrl } = s.apiInfo.storageApi;
    // Backblaze says where the account lives. The session only goes to an address of Backblaze.
    if (!o.baseUrl && !/^https:\/\/api[a-z0-9-]*\.backblazeb2\.com$/.test(apiUrl)) throw new SkyrigError('PROVIDER_UNAVAILABLE', 'Backblaze named an unexpected address.', { provider: 'backblaze-b2' });
    const http = new HttpClient({ ...common, baseUrl: o.baseUrl ?? apiUrl, authorize: async () => ({ authorization: s.authorizationToken }) });
    return { s, call: (name, json, repeatable = false) => http.json({ method: 'POST', path: `b2api/v4/${name}`, json, repeatable, ...(signal ? { signal } : {}) }) };
  };
  const found = (b: Bucket): FoundResource => ({ kind: 'b2-bucket', nativeId: b.bucketId, name: b.bucketName, region: null, metadata: {} });
  const buckets = async (c: Context, name?: string): Promise<Bucket[]> => {
    const { s, call } = await open(c.secret, c.signal);
    return (await call<{ buckets: Bucket[] }>('b2_list_buckets', { accountId: s.accountId, ...(name ? { bucketName: name } : {}) }, true)).buckets;
  };
  /** The name of the bucket is needed too, and Backblaze has no way to look a key up again, so every call makes a new one. */
  const credentials = async (c: Context, id: string): Promise<Record<string, string>> => {
    const { s, call } = await open(c.secret, c.signal);
    const b = (await call<{ buckets: Bucket[] }>('b2_list_buckets', { accountId: s.accountId, bucketId: id }, true)).buckets[0];
    if (!b) throw new SkyrigError('RESOURCE_NOT_FOUND', 'Backblaze does not know this place for backups.', { provider: 'backblaze-b2' });
    const k = await call<{ applicationKeyId: string; applicationKey: string }>('b2_create_key', { accountId: s.accountId, capabilities: JOB_MAY, keyName: `skyrig-${b.bucketName}`.slice(0, 100), bucketIds: [id] });
    return { BACKUP_KEY_ID: k.applicationKeyId, BACKUP_KEY: k.applicationKey, BACKUP_BUCKET: b.bucketName };
  };
  return {
    id: 'backblaze-b2', name: 'Backblaze B2', isMock: false, capabilities: [capability],
    keyHelp: { url: 'https://secure.backblaze.com/app_keys.htm', text: 'Make an application key for all buckets that may read and write, and enter both halves with a colon between them, like keyID:applicationKey. No payment method is needed to start.',
      steps: ['Sign up at Backblaze and choose B2 Cloud Storage.', 'Open Application Keys and press Add a New Application Key.', 'Allow access to all buckets, with Read and Write.', 'Copy keyID and applicationKey, and enter them here with a colon between them.'] },
    async authenticate({ secret, signal }) {
      const { s } = await open(secret, signal);
      const { capabilities: has, buckets: only } = s.apiInfo.storageApi.allowed;
      const missing = NEEDS.filter((n) => !has.includes(n));
      if (missing.length > 0 || (only?.length ?? 0) > 0) throw new SkyrigError('PERMISSION_DENIED', 'This Backblaze key may not do enough. Make one for all buckets with Read and Write.', { provider: 'backblaze-b2', details: { missing } });
      return [{ externalId: s.accountId, label: `Backblaze (${s.accountId})`, billing: 'unknown' }];
    },
    inventory: async (c) => ({ found: (await buckets(c)).map(found), unseen: [] }),
    quotas: async (c) => [{
      providerAccountId: c.accountId, serviceId: capability.service, metric: 'storage', unit: 'GB', scope: 'account', limit: 10, observedUsage: null, estimatedUsage: null, reservedUsage: 0, resetAt: null,
      observedAt: new Date().toISOString(), source: 'registry', confidence: 'unknown', overageBehavior: 'billed',
    }],
    backup: {
      find: async (c, s) => { const b = (await buckets(c, s.name)).find((x) => x.bucketName === s.name); return b ? found(b) : null; },
      credentials,
      async create(c, spec: BackupSpec) {
        const { s, call } = await open(c.secret, c.signal);
        const b = await call<Bucket>('b2_create_bucket', { accountId: s.accountId, bucketName: spec.name, bucketType: 'allPrivate', bucketInfo: { 'made-by': 'skyrig' }, lifecycleRules: rules(spec.keepDays) });
        return { resource: found(b), secrets: await credentials(c, b.bucketId) };
      },
      async adjust(c, id, spec) {
        const { s, call } = await open(c.secret, c.signal);
        await call('b2_update_bucket', { accountId: s.accountId, bucketId: id, lifecycleRules: rules(spec.keepDays) }, true);
      },
      async list(c, id) {
        const { call } = await open(c.secret, c.signal);
        const out: { name: string; at: string; bytes: number }[] = [];
        for (let startFileName: string | null = null, i = 0; i < 10; i++) {
          const r: { files: { fileName: string; contentLength: number; uploadTimestamp: number }[]; nextFileName: string | null } = await call('b2_list_file_names', { bucketId: id, prefix: 'db/', maxFileCount: 1000, ...(startFileName ? { startFileName } : {}) }, true);
          // The encryption adds .bin to every name.
          out.push(...r.files.filter((f) => f.fileName.endsWith('.sql.gz.bin')).map((f) => ({ name: f.fileName.slice(0, -4), at: new Date(f.uploadTimestamp).toISOString(), bytes: f.contentLength })));
          if (!r.nextFileName) break;
          startFileName = r.nextFileName;
        }
        return out;
      },
      async destroy(c, id) {
        const { s, call } = await open(c.secret, c.signal);
        await call('b2_delete_bucket', { accountId: s.accountId, bucketId: id });
      },
    },
  };
}
