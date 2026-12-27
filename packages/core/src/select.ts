import { SkyrigError, type QuotaObservation, type StackBlueprint } from '@skyrig/contracts';
import { costVerdict, room } from '@skyrig/policy';
import type { Capability, ProviderAdapter, ServiceKind } from '@skyrig/provider-sdk';

export interface Candidate { accountId: string; adapter: ProviderAdapter; capability: Capability; connected: boolean; billing: string; quotas: readonly QuotaObservation[] }
export interface Need {
  kind: ServiceKind; strategy: 'fixed' | 'preferred' | 'automatic'; preferred: readonly string[];
  engine?: string; runtime?: string;
  /** What the app itself runs on. */
  app?: string; region: string; allowOtherRegion: boolean;
  /** Providers that carry a part of the app already. A backup belongs somewhere else. */
  notAt?: readonly string[];
}
export interface Choice {
  accountId: string; provider: string; service: string; region: string; score: number; canBill: boolean;
  reasons: string[]; risks: string[]; rejected: { provider: string; service: string; reason: string }[];
}
export const WEIGHTS = { cost: 35, quota: 25, fit: 20, locality: 10, health: 10 } as const;

/** Same input, same answer, and every answer says why. */
export function choose(n: Need, all: readonly Candidate[], policies: StackBlueprint['spec']['policies'], now: Date): Choice {
  const rejected: Choice['rejected'] = [];
  const good: Choice[] = [];
  for (const c of all.filter((x) => x.capability.kind === n.kind)) {
    // A service that stops at its free limit only does so on a free plan; on a paid plan the same use is billed.
    const cap: Capability = c.capability.classification === 'hard-limited-free' && c.billing === 'active'
      ? { ...c.capability, classification: 'recurring-free-with-overage' } : c.capability;
    const out = (reason: string) => { rejected.push({ provider: c.adapter.id, service: cap.service, reason }); };
    if (n.strategy === 'fixed' && !n.preferred.includes(c.adapter.id)) { out('The stack asks for another provider.'); continue; }
    if (n.notAt?.includes(c.adapter.id)) { out('It carries a part of the app already, and a backup belongs at another company.'); continue; }
    if (!c.connected) { out('Its account is not connected.'); continue; }
    if (n.engine && !cap.engines?.includes(n.engine as never)) { out(`It has no ${n.engine} database.`); continue; }
    if (n.runtime && !cap.runtimes?.includes(n.runtime)) { out(`It cannot run ${n.runtime}.`); continue; }
    if (cap.only && n.app !== cap.only) { out('Only apps at the same company can reach it.'); continue; }
    const near = cap.regions.includes(n.region) || cap.regions.includes('global');
    if (!near && !(n.allowOtherRegion && cap.regions.length > 0)) { out(`It is not offered in ${n.region}.`); continue; }
    if (cap.needsBilling && c.billing === 'inactive') { out('Billing has to be switched on in this account first.'); continue; }
    const money = costVerdict(cap, policies);
    if (!money.allowed) { out(money.reason ?? 'The cost rules of the stack do not allow it.'); continue; }
    const r = room(c.quotas, now);
    if (r.state === 'block') { out(`Its free amount is nearly used up (${r.metric}).`); continue; }

    const risks = [...money.risks, ...(cap.notes ?? [])];
    if (r.state === 'unknown') risks.push('How much of the free amount is left is not known.');
    if (r.state === 'restrict' || r.state === 'avoid') risks.push(`${Math.round((r.share ?? 0) * 100)}% of the free amount is used (${r.metric}).`);
    const place = n.preferred.indexOf(c.adapter.id);
    const region = near ? (cap.regions.includes(n.region) ? n.region : 'global') : cap.regions[0]!;
    if (!near) risks.push(`It is not offered in ${n.region}, so ${region} is used.`);
    const score = Math.round(
      WEIGHTS.cost * (cap.classification === 'hard-limited-free' ? 1 : cap.classification === 'recurring-free-with-overage' ? 0.7 : 0)
      + WEIGHTS.quota * (r.share === null ? 0.4 : r.state === 'avoid' ? 0 : 1 - r.share)
      + WEIGHTS.fit * (place === 0 ? 1 : place > 0 ? 0.8 : 0.5)
      + WEIGHTS.locality * (near ? 1 : 0.3) + WEIGHTS.health);
    good.push({
      accountId: c.accountId, provider: c.adapter.id, service: cap.service, region, score, canBill: cap.classification !== 'hard-limited-free' || cap.needsBilling, risks, rejected,
      reasons: [place >= 0 ? 'Named in your stack' : 'Fits your stack', near ? `Offered in ${n.region}` : `Closest offer: ${region}`,
        cap.classification === 'hard-limited-free' ? 'Stops at its free limit instead of billing' : 'Has a free amount every month'],
    });
  }
  // "preferred" keeps to the order of the stack; other providers only count when none of those can do it.
  const listed = n.strategy === 'automatic' ? [] : good.filter((g) => n.preferred.includes(g.provider));
  const pool = listed.length > 0 ? listed : good;
  pool.sort((a, b) => (listed.length > 0 ? n.preferred.indexOf(a.provider) - n.preferred.indexOf(b.provider) : 0)
    || b.score - a.score || a.provider.localeCompare(b.provider) || a.accountId.localeCompare(b.accountId));
  const best = pool[0];
  if (!best) {
    throw new SkyrigError('USER_ACTION_REQUIRED', `No connected provider can supply the ${n.kind} of this stack.`, { details: { need: n.kind, rejected } });
  }
  return best;
}
