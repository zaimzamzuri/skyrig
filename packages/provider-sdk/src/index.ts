import { SkyrigError, type BillingClassification, type DatabaseEngine, type QuotaObservation } from '@skyrig/contracts';
export * from './http.ts';
export * from './digest.ts';

export type ServiceKind = 'compute' | 'database' | 'storage' | 'dns' | 'balancer' | 'backup';
export interface Capability {
  service: string;
  kind: ServiceKind;
  classification: BillingClassification;
  /** true: the service cannot start without a payment method on file. */
  needsBilling: boolean;
  regions: readonly string[];
  engines?: readonly DatabaseEngine[];
  runtimes?: readonly string[];
  /** Only programs with this runtime can reach it. */
  only?: string;
  hiddenCosts: readonly string[];
  /** Limits that a person should know and that cost nothing, for example a number of visits a day. */
  notes?: readonly string[];
  /** For a second copy of the app: the region that is close to each one. */
  neighbours?: Readonly<Record<string, string>>;
  docs: string;
  /** The day a person or a documented check last compared this entry with the provider's own page. */
  verifiedOn: string;
}
export interface Account { externalId: string; label: string; billing: 'active' | 'inactive' | 'unknown' }
export interface Context { accountId: string; secret: string; signal?: AbortSignal }
export interface FoundResource { kind: string; nativeId: string; name: string; region: string | null; metadata: Record<string, unknown> }

/** Secrets travel apart from the rest, so that they can go straight to the vault. */
export interface Created { resource: FoundResource; secrets: Record<string, string> }

export interface DatabaseSpec { name: string; engine: DatabaseEngine; region: string }
/** bound: the app reaches it without a key, because both are in the same account. */
export interface BucketSpec { name: string; region: string; bound?: boolean }
export interface ComputeSpec {
  name: string; region: string; image?: string; source?: { digest: string; hasDockerfile: boolean; pack: () => Promise<Uint8Array> };
  env: Record<string, string>; secretEnv: Record<string, string>;
  memoryMiB: number; maxInstances: number; scaleToZero: boolean;
  /** Only for static sites. */
  site?: { files: () => SiteFile[]; singlePage: boolean };
  /** Only for apps at Cloudflare Workers. The names are those that the code of the app uses. */
  worker?: WorkerSpec;
}
export interface WorkerSpec {
  main: string; modules: { path: string; type: string; data: Uint8Array }[]; date: string | null; flags: string[]; vars: Record<string, unknown>;
  assets: { files: SiteFile[]; binding: string | null; config: Record<string, unknown> } | null;
  database: { binding: string; id: string; migrations: { name: string; sql: string }[] } | null; storage: { binding: string; bucket: string } | null;
}
export interface SiteFile { path: string; data: Uint8Array }
/** image: what was really started, so that a second copy runs the very same thing. */
export interface Deployed { resource: FoundResource; url: string; revision: string; image?: string }

export interface BackupSpec { name: string; region: string; keepDays: number }
export interface StoredBackup { name: string; at: string; bytes: number }
/** A place at another company. The key that the backup work gets can add and read, but never delete. */
export interface BackupService extends Creator<BackupSpec> {
  credentials(ctx: Context, nativeId: string): Promise<Record<string, string>>;
  /** For a place that exists: keeps to the days that the stack says now. */
  adjust(ctx: Context, nativeId: string, spec: BackupSpec): Promise<void>;
  list(ctx: Context, nativeId: string): Promise<StoredBackup[]>;
}
export interface JobSpec {
  name: string; region: string; source: { digest: string; hasDockerfile: true; pack: () => Promise<Uint8Array> };
  env: Record<string, string>; secretEnv: Record<string, string>;
  /** The app whose secrets hold the same values, so that no value is kept and paid for twice. */
  secretsOf: string; sharedSecrets: readonly string[]; schedule: string;
}
/** Work that runs by the clock beside the app, also when this computer is off. */
export interface JobsService {
  put(ctx: Context, spec: JobSpec): Promise<FoundResource>;
  /** Starts it now and waits for the end. Throws if it did not succeed. */
  run(ctx: Context, nativeId: string, env: Record<string, string>): Promise<void>;
}
export interface BalancerSpec { name: string; origins: readonly string[]; mode: 'spread' | 'failover' }
export interface BalancerService {
  /** The address it has or will have. */
  address(ctx: Context, name: string): Promise<string>;
  deploy(ctx: Context, spec: BalancerSpec): Promise<Deployed>;
}

/**
 * find looks for what an earlier, interrupted try has left behind. The engine always asks it
 * before it creates anything, because most providers have no idempotency keys.
 */
export interface Creator<S> {
  find(ctx: Context, spec: S): Promise<FoundResource | null>;
  create(ctx: Context, spec: S): Promise<Created>;
  destroy(ctx: Context, nativeId: string): Promise<void>;
}
export interface DatabaseService extends Creator<DatabaseSpec> {
  credentials(ctx: Context, nativeId: string): Promise<Record<string, string>>;
  /** For databases that remember every minute by themselves. */
  rewind?: { days: number; to(ctx: Context, nativeId: string, at: string): Promise<void> };
}
export interface StorageService extends Creator<BucketSpec> { credentials(ctx: Context, nativeId: string): Promise<Record<string, string>> }
export interface ComputeService {
  deploy(ctx: Context, spec: ComputeSpec): Promise<Deployed>;
  rollback(ctx: Context, nativeId: string, revision: string): Promise<Deployed>;
  /** Only for stand-ins, whose addresses lead nowhere. Real apps are always asked over the internet. */
  standInProbe?(url: string): Promise<{ ok: boolean; note: string }>;
  logs(ctx: Context, nativeId: string, limit: number): Promise<{ at: string; text: string }[]>;
  destroy(ctx: Context, nativeId: string): Promise<void>;
}

export interface ProviderAdapter {
  readonly id: string;
  readonly name: string;
  /** Stand-ins say so, and every place that shows them must too. */
  readonly isMock: boolean;
  readonly capabilities: readonly Capability[];
  /** How a person gets a key, and what the key has to be allowed to do. */
  readonly keyHelp: { url: string; text: string; steps?: readonly string[] };
  authenticate(ctx: Omit<Context, 'accountId'>): Promise<Account[]>;
  /** unseen: kinds that this key may not look at. They count as not known, and never as gone. */
  inventory(ctx: Context): Promise<{ found: FoundResource[]; unseen: string[] }>;
  quotas(ctx: Context): Promise<QuotaObservation[]>;
  readonly database?: DatabaseService;
  readonly storage?: StorageService;
  readonly compute?: ComputeService;
  readonly backup?: BackupService;
  readonly jobs?: JobsService;
  readonly balancer?: BalancerService;
}

export function need<K extends 'database' | 'storage' | 'compute' | 'backup' | 'jobs' | 'balancer'>(a: ProviderAdapter, k: K): NonNullable<ProviderAdapter[K]> {
  const s = a[k];
  if (!s) throw new SkyrigError('CAPABILITY_UNSUPPORTED', `${a.name} has no ${k} service in Skyrig.`, { provider: a.id });
  return s;
}
