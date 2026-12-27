import type { QuotaObservation, StackBlueprint } from '@skyrig/contracts';
import type { Capability } from '@skyrig/provider-sdk';

export type Policies = StackBlueprint['spec']['policies'];
export interface Verdict { allowed: boolean; reason?: string; risks: string[] }

/** Decides on money. Every way into Skyrig passes through here. */
export function costVerdict(c: Capability, p: Policies): Verdict {
  const no = (reason: string): Verdict => ({ allowed: false, reason, risks: [] });
  const risks = [...c.hiddenCosts];
  if (c.classification === 'time-limited-trial') return no('Its free use ends after a trial.');
  if (p.costMode === 'strict-zero') {
    if (c.classification !== 'hard-limited-free') return no('Nothing guarantees that it stops before it costs money.');
    if (c.needsBilling) return no('It needs a payment method on file.');
    if (risks.length > 0) return no(`It can cost money: ${risks[0]}`);
    return { allowed: true, risks };
  }
  if (c.classification === 'recurring-free-with-overage') {
    return { allowed: true, risks: ['Use above the free amount is billed by the provider.', ...risks] };
  }
  if (c.classification === 'hard-limited-free') return { allowed: true, risks };
  if (c.classification === 'commercial-restricted') return no('Its free plan does not allow commercial use.');
  if (c.classification === 'unknown') return no('It is not known what it costs.');
  if (p.costMode === 'performance-first' && p.monthlyBudgetUSD > 0) return { allowed: true, risks: ['This service has no free plan.', ...risks] };
  return no('It has no free plan.');
}

export const THRESHOLDS = { info: 0.7, restrict: 0.85, avoid: 0.9, block: 0.95 } as const;
export interface Room { state: 'free' | 'info' | 'restrict' | 'avoid' | 'block' | 'unknown'; share: number | null; metric?: string }

/** The fullest meter decides. A meter that is not known stays unknown and never counts as empty. */
export function room(observations: readonly QuotaObservation[], now: Date, maxAgeMs = 6 * 3600_000): Room {
  let worst: Room = { state: 'unknown', share: null };
  let unknown = observations.length === 0;
  for (const o of observations) {
    if (o.limit === null) continue;
    const reset = o.resetAt !== null && Date.parse(o.resetAt) <= now.getTime();
    const used = o.observedUsage ?? o.estimatedUsage;
    if (used === null || reset || now.getTime() - Date.parse(o.observedAt) > maxAgeMs) { unknown = true; continue; }
    const share = o.limit === 0 ? 1 : (used + o.reservedUsage) / o.limit;
    if (worst.share !== null && share <= worst.share) continue;
    const t = THRESHOLDS;
    const state = share >= t.block ? 'block' : share >= t.avoid ? 'avoid' : share >= t.restrict ? 'restrict' : share >= t.info ? 'info' : 'free';
    worst = { state, share, metric: o.metric };
  }
  return unknown && (worst.state === 'free' || worst.state === 'info') ? { ...worst, state: 'unknown' } : worst;
}
