import { SkyrigError } from '@skyrig/contracts';
import type { Capability, Created, Deployed, FoundResource, ProviderAdapter } from '@skyrig/provider-sdk';

const cap = (service: string, kind: Capability['kind'], more: Partial<Capability> = {}): Capability => ({
  service, kind, classification: 'hard-limited-free', needsBilling: false, regions: ['singapore', 'us-east'], hiddenCosts: [],
  docs: 'about:blank', verifiedOn: '2026-12-27', ...more,
});

/** A stand-in that lives in memory. It never reaches the internet and never claims to be a real cloud. */
export class MockCloud {
  readonly things = new Map<string, FoundResource>();
  readonly calls: string[] = [];
  readonly seenEnv: Record<string, string>[] = [];
  /** Runs before a call; throw here to play a failure. */
  before: (call: string) => void | Promise<void> = () => undefined;
  /** Runs after the thing exists but before the answer arrives. */
  after: (call: string) => void | Promise<void> = () => undefined;

  /** Set for people who try Skyrig out; tests bring their own answer. */
  alwaysHealthy = false;
  logLine = 'A line from the stand-in.';

  adapter(capabilities: Capability[] = [
    cap('mock-sql', 'database', { engines: ['mysql', 'postgresql'] }), cap('mock-files', 'storage'), cap('mock-run', 'compute', { runtimes: ['php', 'node', 'docker'] }),
  ]): ProviderAdapter {
    const act = async <T>(call: string, work: () => T): Promise<T> => {
      this.calls.push(call);
      await this.before(call);
      const out = work();
      await this.after(call);
      return out;
    };
    const maker = (kind: string, secrets: (name: string) => Record<string, string>) => ({
      find: (_c: unknown, s: { name: string }) => act(`${kind}.find`, () => this.things.get(`${kind}/${s.name}`) ?? null),
      create: (_c: unknown, s: { name: string; region: string }): Promise<Created> => act(`${kind}.create`, () => {
        const id = `${kind}/${s.name}`;
        if (this.things.has(id)) throw new SkyrigError('RESOURCE_CONFLICT', 'The stand-in has this already.', { provider: 'mock' });
        const resource = { kind, nativeId: id, name: s.name, region: s.region, metadata: {} };
        this.things.set(id, resource);
        return { resource, secrets: secrets(s.name) };
      }),
      credentials: (_c: unknown, id: string) => act(`${kind}.credentials`, () => secrets(id.split('/')[1]!)),
      destroy: (_c: unknown, id: string) => act(`${kind}.destroy`, () => { this.things.delete(id); }),
    });
    let revision = 0;
    const placed = (name: string, region: string): Deployed => {
      const id = `app/${name}`;
      const resource = { kind: 'app', nativeId: id, name, region, metadata: {} };
      this.things.set(id, resource);
      return { resource, url: `https://${name}.mock.invalid`, revision: `${name}-${++revision}` };
    };
    return {
      id: 'mock', name: 'Stand-in cloud (not real)', isMock: true, capabilities, keyHelp: { url: 'about:blank', text: 'For trying Skyrig out: the key is try-skyrig. Nothing here is real.' },
      authenticate: ({ secret }) => act('authenticate', () => {
        if (secret !== 'mock-key-for-tests' && secret !== 'try-skyrig') throw new SkyrigError('CREDENTIAL_EXPIRED', 'The stand-in did not accept the key.', { provider: 'mock' });
        return [{ externalId: 'mock-1', label: 'Stand-in account', billing: 'inactive' as const }];
      }),
      inventory: () => act('inventory', () => [...this.things.values()]),
      quotas: () => act('quotas', () => []),
      database: maker('database', (n) => ({ DB_HOST: `${n}.mock.invalid`, DB_PASSWORD: `mock-password-${n}` })),
      storage: maker('bucket', (n) => ({ S3_BUCKET: n, S3_SECRET_KEY: `mock-storage-key-${n}` })),
      compute: {
        deploy: (_c, s) => act('app.deploy', () => { this.seenEnv.push({ ...s.env, ...s.secretEnv }); return placed(s.name, s.region); }),
        rollback: (_c, id, rev) => act('app.rollback', () => ({ ...placed(id.split('/')[1]!, 'singapore'), revision: rev })),
        ...(this.alwaysHealthy ? { standInProbe: async () => ({ ok: true, note: 'stand-in' }) } : {}),
        logs: () => act('app.logs', () => [{ at: new Date(0).toISOString(), text: this.logLine }]),
        destroy: (_c, id) => act('app.destroy', () => { this.things.delete(id); }),
      },
    };
  }
}
export const mockCapability = cap;
