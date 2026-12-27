import { describe, expect, it } from 'vitest';
import { OPERATION_STATES, QuotaObservation, SkyrigError, StackBlueprint, TRANSITIONS, canMove, isSettled } from '@skyrig/contracts';

const launchx = () => ({
  apiVersion: 'skyrig/v1', kind: 'StackBlueprint',
  metadata: { name: 'launchx-fullstack', version: 1 },
  spec: {
    policies: {}, region: {},
    compute: { runtime: 'php', preferredProviders: ['google-cloud-run'] },
    database: { engine: 'mysql', strategy: 'fixed', preferredProviders: ['tidb-cloud'] },
    storage: { preferredProviders: ['cloudflare-r2'] },
  },
});

describe('stack blueprint', () => {
  it('fills in careful defaults', () => {
    const b = StackBlueprint.parse(launchx());
    expect(b.spec.policies).toEqual({ costMode: 'free-tier-optimized', monthlyBudgetUSD: 0, allowPaidOverage: false });
    expect(b.spec.region.preferred).toBe('singapore');
    expect(b.spec.compute).toMatchObject({ scaleToZero: true, maxInstances: 1 });
  });
  it('refuses a password instead of carrying it along', () => {
    const b = launchx();
    Object.assign(b.spec.database, { password: 'hunter2' });
    const r = StackBlueprint.safeParse(b);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).not.toContain('hunter2');
  });
  it('refuses strict-zero with a budget, and a fixed choice of two', () => {
    const a = launchx(); a.spec.policies = { costMode: 'strict-zero', monthlyBudgetUSD: 5 };
    const b = launchx(); b.spec.database.preferredProviders = ['tidb-cloud', 'neon'];
    expect(StackBlueprint.safeParse(a).success).toBe(false);
    expect(StackBlueprint.safeParse(b).success).toBe(false);
  });
});

describe('operation states', () => {
  it('reaches success only through a check or a cancel that came too late', () => {
    expect(OPERATION_STATES.filter((s) => canMove(s, 'SUCCEEDED'))).toEqual(['VERIFYING', 'CANCEL_REQUESTED']);
  });
  it('cannot skip the approval', () => {
    expect(canMove('AWAITING_APPROVAL', 'QUEUED')).toBe(false);
    expect(canMove('PLAN_READY', 'RUNNING')).toBe(false);
  });
  it('lets every state that is not settled go on', () => {
    for (const s of OPERATION_STATES) if (!isSettled(s)) expect(TRANSITIONS[s].length, s).toBeGreaterThan(0);
  });
});

it('keeps unknown usage apart from zero', () => {
  const q = {
    providerAccountId: 'a', serviceId: 'r2', metric: 'storage', unit: 'GB-month', scope: 'account', limit: 10,
    observedUsage: null, estimatedUsage: null, reservedUsage: 0, resetAt: null, observedAt: '2026-12-27T14:00:00Z',
    source: 'registry', confidence: 'unknown', overageBehavior: 'billed',
  };
  expect(QuotaObservation.parse(q).observedUsage).toBeNull();
  const { observedUsage: _, ...without } = q;
  expect(QuotaObservation.safeParse(without).success).toBe(false);
});

it('gives errors one shape', () => {
  expect(new SkyrigError('QUOTA_EXCEEDED', 'No room left.', { provider: 'neon' }).toBody())
    .toEqual({ code: 'QUOTA_EXCEEDED', message: 'No room left.', provider: 'neon', retryable: false, details: {} });
});
