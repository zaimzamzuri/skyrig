import { z } from 'zod';

export const BillingClassification = z.enum([
  'hard-limited-free', 'recurring-free-with-overage', 'time-limited-trial', 'commercial-restricted', 'paid-only', 'unknown',
]);
export type BillingClassification = z.infer<typeof BillingClassification>;

export const QuotaScope = z.enum([
  'account', 'organization', 'billing-account', 'subscription', 'project', 'database', 'deployment', 'region', 'service', 'user',
]);
export type QuotaScope = z.infer<typeof QuotaScope>;

const count = z.number().nonnegative();

/** null means "not known". It never means zero. */
export const QuotaObservation = z.strictObject({
  providerAccountId: z.string().min(1),
  serviceId: z.string().min(1),
  resourceId: z.string().min(1).optional(),
  metric: z.string().min(1),
  unit: z.string().min(1),
  scope: QuotaScope,
  limit: count.nullable(),
  observedUsage: count.nullable(),
  estimatedUsage: count.nullable(),
  reservedUsage: count,
  resetAt: z.iso.datetime().nullable(),
  observedAt: z.iso.datetime(),
  source: z.enum(['provider-api', 'provider-billing', 'local-meter', 'registry', 'manual']),
  confidence: z.enum(['verified', 'estimated', 'stale', 'unknown']),
  overageBehavior: z.enum(['hard-stop', 'billed', 'suspend', 'unknown']),
});
export type QuotaObservation = z.infer<typeof QuotaObservation>;
