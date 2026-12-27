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
      runtime: z.enum(['php', 'node', 'python', 'go', 'docker', 'workers', 'static']),
      ...choice,
      scaleToZero: z.boolean().default(true),
      memoryMiB: z.int().min(128).max(32768).default(512),
      maxInstances: z.int().min(1).max(100).default(1),
    }).superRefine(needsProvider),
    database: z.strictObject({
      engine: DatabaseEngine,
      ...choice,
      allocation: z.enum(['dedicated-project', 'shared']).default('dedicated-project'),
    }).superRefine(needsProvider).optional(),
    storage: z.strictObject({ type: z.literal('s3').default('s3'), ...choice }).superRefine(needsProvider).optional(),
    network: z.strictObject({ provider: id, tls: z.literal(true).default(true) }).optional(),
  }),
});
export type StackBlueprint = z.infer<typeof StackBlueprint>;
