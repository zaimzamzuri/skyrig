import { z } from 'zod';

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, 'use small letters, digits and hyphens');
const providers = z.array(id).min(1).refine((a) => new Set(a).size === a.length, 'a provider is listed twice');

export const CostMode = z.enum(['strict-zero', 'free-tier-optimized', 'performance-first']);
export type CostMode = z.infer<typeof CostMode>;

/** One engine never stands in for another, so the engine is part of the choice and not a hint. */
export const DatabaseEngine = z.enum(['postgresql', 'mysql', 'sqlite']);
export type DatabaseEngine = z.infer<typeof DatabaseEngine>;

const choice = {
  strategy: z.enum(['fixed', 'preferred', 'automatic']).default('preferred'),
  preferredProviders: providers.optional(),
};
const needsProvider = (v: { strategy: string; preferredProviders?: string[] | undefined }, ctx: z.RefinementCtx) => {
  const n = v.preferredProviders?.length ?? 0;
  if (v.strategy === 'fixed' && n !== 1) ctx.addIssue({ code: 'custom', path: ['preferredProviders'], message: 'a fixed choice names exactly one provider' });
  if (v.strategy === 'preferred' && n === 0) ctx.addIssue({ code: 'custom', path: ['preferredProviders'], message: 'a preferred choice names at least one provider' });
};

/** SQLite in the cloud is reached with a driver of its own, and Turso has one for these. A container may bring any. */
export const SQLITE_RUNTIMES: readonly string[] = ['node', 'python', 'go', 'docker'];

/** Every how often a backup is made. */
export const BackupRhythm = z.enum(['6-hours', 'day', 'week']);
export type BackupRhythm = z.infer<typeof BackupRhythm>;

/** Every object is strict: an unknown key, for example a pasted password, is refused and not carried along. */
export const StackBlueprint = z.strictObject({
  apiVersion: z.literal('skyrig/v1'),
  kind: z.literal('StackBlueprint'),
  metadata: z.strictObject({
    name: id,
    version: z.int().positive(),
    description: z.string().max(500).optional(),
  }),
  spec: z.strictObject({
    policies: z.strictObject({
      costMode: CostMode.default('free-tier-optimized'),
      monthlyBudgetUSD: z.number().nonnegative().default(0),
      allowPaidOverage: z.boolean().default(false),
    }).superRefine((p, ctx) => {
      if (p.costMode === 'strict-zero' && (p.monthlyBudgetUSD > 0 || p.allowPaidOverage)) {
        ctx.addIssue({ code: 'custom', path: ['costMode'], message: 'strict-zero allows no budget and no paid overage' });
      }
    }),
    region: z.strictObject({ preferred: id.default('singapore'), allowAlternative: z.boolean().default(true) }),
    compute: z.strictObject({
      runtime: z.enum(['php', 'node', 'python', 'go', 'java', 'ruby', 'dotnet', 'docker', 'workers', 'static']),
      ...choice,
      scaleToZero: z.boolean().default(true),
      memoryMiB: z.int().min(128).max(32768).default(512),
      maxInstances: z.int().min(1).max(100).default(1),
      /** Only for static sites: every unknown address gets the start page, as single-page apps want it. */
      singlePage: z.boolean().optional(),
    }).superRefine(needsProvider),
    database: z.strictObject({
      engine: DatabaseEngine,
      ...choice,
      allocation: z.enum(['dedicated-project', 'shared']).default('dedicated-project'),
    }).superRefine(needsProvider).optional(),
    storage: z.strictObject({ type: z.literal('s3').default('s3'), ...choice }).superRefine(needsProvider).optional(),
    network: z.strictObject({ provider: id, tls: z.literal(true).default(true) }).optional(),
    /** A second copy of the app in another region, and a balancer in front of both. */
    balancer: z.strictObject({
      ...choice,
      secondRegion: id.optional(),
      /** spread: both copies work. failover: the second one only when the first does not answer. */
      mode: z.enum(['spread', 'failover']).default('spread'),
    }).superRefine(needsProvider).optional(),
    /** Encrypted copies of the database and the files, at another company than the app. */
    backup: z.strictObject({
      ...choice,
      every: BackupRhythm.default('day'),
      keepDays: z.int().min(7).max(365).default(30),
    }).superRefine(needsProvider).optional(),
  }).superRefine((s, ctx) => {
    if (s.compute.runtime === 'static') for (const k of ['database', 'storage', 'balancer', 'backup'] as const) if (s[k]) ctx.addIssue({ code: 'custom', path: [k], message: 'a static site has no use for this' });
    // D1 is only open to programs that run at Cloudflare, and those reach no other database here. Elsewhere SQLite is Turso, for the languages that it has a driver for.
    const worker = s.compute.runtime === 'workers';
    const lite = s.database?.engine === 'sqlite';
    if (worker && s.database && !lite) ctx.addIssue({ code: 'custom', path: ['database', 'engine'], message: 'an app at Cloudflare Workers uses sqlite, the database D1' });
    if (!worker && lite && !SQLITE_RUNTIMES.includes(s.compute.runtime)) ctx.addIssue({ code: 'custom', path: ['database', 'engine'], message: 'sqlite works with Node.js, Python, Go, a container or Cloudflare Workers; choose mysql or postgresql for this language' });
    if (!worker && lite && s.backup) ctx.addIssue({ code: 'custom', path: ['backup'], message: 'Skyrig cannot make a copy of a SQLite database at another company yet; choose mysql or postgresql for that' });
    if (worker && s.balancer) ctx.addIssue({ code: 'custom', path: ['balancer'], message: 'Cloudflare runs such an app close to every visitor already' });
    if (worker && s.backup) ctx.addIssue({ code: 'custom', path: ['backup'], message: 'the database of such an app can go back to any minute of the last 7 days; a copy at another company is not made yet' });
    if (s.backup && !s.database && !s.storage) ctx.addIssue({ code: 'custom', path: ['backup'], message: 'there is no database and no storage to back up' });
  }),
});
export type StackBlueprint = z.infer<typeof StackBlueprint>;
