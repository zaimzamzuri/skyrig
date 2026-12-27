import { SkyrigError, type BillingClassification, type DatabaseEngine, type QuotaObservation } from '@skyrig/contracts';
export * from './http.ts';
export * from './digest.ts';

export type ServiceKind = 'compute' | 'database' | 'storage' | 'dns';
export interface Capability {
  service: string;
  kind: ServiceKind;
  classification: BillingClassification;
  /** true: the service cannot start without a payment method on file. */
  needsBilling: boolean;
  regions: readonly string[];
  engines?: readonly DatabaseEngine[];
  runtimes?: readonly string[];
  hiddenCosts: readonly string[];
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
export interface BucketSpec { name: string; region: string }
export interface ComputeSpec {
  name: string; region: string; image?: string; source?: { digest: string; hasDockerfile: boolean; pack: () => Promise<Uint8Array> };
  env: Record<string, string>; secretEnv: Record<string, string>;
  memoryMiB: number; maxInstances: number; scaleToZero: boolean;
}
export interface Deployed { resource: FoundResource; url: string; revision: string }

/**
 * find looks for what an earlier, interrupted try has left behind. The engine always asks it
 * before it creates anything, because most providers have no idempotency keys.
 */
export interface Creator<S> {
  find(ctx: Context, spec: S): Promise<FoundResource | null>;
  create(ctx: Context, spec: S): Promise<Created>;
  destroy(ctx: Context, nativeId: string): Promise<void>;
}
export interface DatabaseService extends Creator<DatabaseSpec> { credentials(ctx: Context, nativeId: string): Promise<Record<string, string>> }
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
  readonly keyHelp: { url: string; text: string };
  authenticate(ctx: Omit<Context, 'accountId'>): Promise<Account[]>;
  inventory(ctx: Context): Promise<FoundResource[]>;
  quotas(ctx: Context): Promise<QuotaObservation[]>;
  readonly database?: DatabaseService;
  readonly storage?: StorageService;
  readonly compute?: ComputeService;
}

export function need<K extends 'database' | 'storage' | 'compute'>(a: ProviderAdapter, k: K): NonNullable<ProviderAdapter[K]> {
  const s = a[k];
  if (!s) throw new SkyrigError('CAPABILITY_UNSUPPORTED', `${a.name} has no ${k} service in Skyrig.`, { provider: a.id });
  return s;
}
