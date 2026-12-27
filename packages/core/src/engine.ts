import { randomUUID } from 'node:crypto';
import { inspect, pack, type Inspection } from '@skyrig/artifacts';
import { SkyrigError, StackBlueprint, isSettled, type OperationState, type QuotaObservation } from '@skyrig/contracts';
import { newRef, type Vault } from '@skyrig/credential-vault';
import type { Redactor } from '@skyrig/logging';
import type { Store } from '@skyrig/persistence';
import { need, type ComputeSpec, type Context, type Created, type FoundResource, type ProviderAdapter } from '@skyrig/provider-sdk';
import { canonical, hashOf } from './hash.ts';
import { choose, type Candidate, type Choice, type Need } from './select.ts';

export interface Actor { id: string; role: 'owner' | 'agent' | 'reader' }
export type Source = { image: string } | { directory: string };
export interface Step {
  id: 'database' | 'storage' | 'compute'; action: 'create' | 'reuse' | 'deploy'; title: string;
  accountId: string; provider: string; isMock: boolean; spec: Record<string, unknown>; dependsOn: string[];
}
export interface PlanBody {
  projectId: string; projectName: string; environment: string; source: Source; app: Inspection | null; steps: Step[];
  choices: Record<string, Choice>; costUSD: number | null; costNote: string; risks: string[]; needsApproval: string[]; usesMock: boolean;
  /** The names of the app's own settings, and which version of them was looked at. Never a value. */
  settings: { version: number; names: string[] };
}
export interface Plan { id: string; hash: string; body: PlanBody; expiresAt: string }
export interface EngineOptions {
  store: Store; vault: Vault; adapters: readonly ProviderAdapter[]; redactor: Redactor;
  probe: (url: string, signal: AbortSignal) => Promise<{ ok: boolean; note: string }>;
  now?: () => Date;
}
interface OpRow { id: string; project_id: string; plan_id: string; state: OperationState; input_hash: string }
interface StepRow { step_id: Step['id']; state: string; result: string | null }
interface Result { kind: string; nativeId: string; credentialRef?: string; url?: string; revision?: string }

export class Engine {
  readonly #o: EngineOptions;
  readonly #adapters: Map<string, ProviderAdapter>;
  readonly #running = new Map<string, { abort: AbortController; done: Promise<void> }>();
  constructor(o: EngineOptions) { this.#o = o; this.#adapters = new Map(o.adapters.map((a) => [a.id, a])); }

  get #db() { return this.#o.store.db; }
  #now(): Date { return this.#o.now?.() ?? new Date(); }
  #adapter(id: string): ProviderAdapter {
    const a = this.#adapters.get(id);
    if (!a) throw new SkyrigError('CAPABILITY_UNSUPPORTED', 'Skyrig does not know this provider.', { provider: id });
    return a;
  }
  audit(actor: Actor, action: string, outcome: string, requestId: string, details: unknown = {}, projectId: string | null = null): void {
    this.#db.prepare('INSERT INTO audit_events (at, actor, action, project_id, outcome, request_id, details) VALUES (?,?,?,?,?,?,?)')
      .run(this.#now().toISOString(), actor.id, action, projectId, outcome, requestId, JSON.stringify(this.#o.redactor.value(details)));
  }

  /** Checks the key with the provider first; only then is it kept, in the vault. */
  async connect(actor: Actor, providerId: string, secret: string, requestId = 'local'): Promise<{ accountId: string; label: string }[]> {
    owner(actor);
    const a = this.#adapter(providerId);
    this.#o.redactor.learn(secret);
    const accounts = await a.authenticate({ secret });
    if (accounts.length === 0) throw new SkyrigError('PERMISSION_DENIED', 'The key works, but it opens no account.', { provider: providerId });
    const out: { accountId: string; label: string }[] = [];
    for (const acc of accounts) {
      const old = this.#db.prepare('SELECT id, credential_ref FROM provider_accounts WHERE provider_id = ? AND external_id = ?').get(providerId, acc.externalId) as { id: string; credential_ref: string | null } | undefined;
      const ref = old?.credential_ref ?? newRef(providerId);
      await this.#o.vault.put(ref, secret);
      const at = this.#now().toISOString();
      const id = old?.id ?? randomUUID();
      this.#db.prepare(`INSERT INTO provider_accounts (id, provider_id, external_id, label, credential_ref, status, billing_state, is_mock, created_at, verified_at)
        VALUES (?,?,?,?,?,'connected',?,?,?,?) ON CONFLICT (id) DO UPDATE SET label = excluded.label, credential_ref = excluded.credential_ref,
        status = 'connected', billing_state = excluded.billing_state, verified_at = excluded.verified_at`)
        .run(id, providerId, acc.externalId, acc.label, ref, acc.billing, a.isMock ? 1 : 0, at, at);
      out.push({ accountId: id, label: acc.label });
    }
    this.audit(actor, 'provider.connect', 'ok', requestId, { provider: providerId, accounts: out });
    return out;
  }
  /** Forgets the key. Nothing in the cloud is touched. */
  async disconnect(actor: Actor, accountId: string, requestId = 'local'): Promise<void> {
    owner(actor);
    const row = this.#db.prepare('SELECT credential_ref FROM provider_accounts WHERE id = ?').get(accountId) as { credential_ref: string | null } | undefined;
    if (!row) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such account.');
    this.#db.prepare("UPDATE provider_accounts SET status = 'disconnected', credential_ref = NULL WHERE id = ?").run(accountId);
    if (row.credential_ref) await this.#o.vault.delete(row.credential_ref);
    this.audit(actor, 'provider.disconnect', 'ok', requestId, { accountId });
  }

  /** Looks again at what exists and how much is used. Changes nothing in the cloud. */
  async refresh(actor: Actor, accountId: string, requestId = 'local'): Promise<{ resources: number; quotas: number; missing: number }> {
    writer(actor);
    const row = this.#db.prepare('SELECT provider_id FROM provider_accounts WHERE id = ?').get(accountId) as { provider_id: string } | undefined;
    if (!row) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such account.');
    const a = this.#adapter(row.provider_id);
    const ctx = await this.#context(accountId, AbortSignal.timeout(120_000));
    const [found, quotas] = await Promise.all([a.inventory(ctx), a.quotas(ctx)]);
    return this.#o.store.tx(() => {
      const at = this.#now().toISOString();
      for (const f of found) {
        this.#db.prepare(`INSERT INTO provider_resources (id, account_id, kind, native_id, name, region, created_by_skyrig, metadata, seen_at) VALUES (?,?,?,?,?,?,0,?,?)
          ON CONFLICT (account_id, kind, native_id) DO UPDATE SET seen_at = excluded.seen_at, missing_since = NULL`)
          .run(randomUUID(), accountId, f.kind, f.nativeId, f.name, f.region, JSON.stringify(this.#o.redactor.value(f.metadata)), at);
      }
      const gone = this.#db.prepare('UPDATE provider_resources SET missing_since = ? WHERE account_id = ? AND missing_since IS NULL AND NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE j.value = kind || char(10) || native_id)')
        .run(at, accountId, JSON.stringify(found.map((f) => `${f.kind}\n${f.nativeId}`)));
      for (const q of quotas) this.#db.prepare('INSERT INTO quota_observations (account_id, service_id, metric, body, observed_at) VALUES (?,?,?,?,?)').run(accountId, q.serviceId, q.resourceId ? `${q.metric}:${q.resourceId}` : q.metric, JSON.stringify(q), q.observedAt);
      const out = { resources: found.length, quotas: quotas.length, missing: Number(gone.changes) };
      this.audit(actor, 'provider.refresh', 'ok', requestId, { accountId, ...out });
      return out;
    });
  }

  saveBlueprint(actor: Actor, original: string, manifest: unknown): { id: string; version: number } {
    writer(actor);
    const parsed = StackBlueprint.safeParse(manifest);
    if (!parsed.success) {
      throw new SkyrigError('VALIDATION_FAILED', 'This stack is not valid.', { details: { issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } });
    }
    return this.#o.store.tx(() => {
      const at = this.#now().toISOString();
      const name = parsed.data.metadata.name;
      const old = this.#db.prepare('SELECT id, current_version v FROM blueprints WHERE name = ?').get(name) as { id: string; v: number } | undefined;
      const id = old?.id ?? randomUUID();
      const version = (old?.v ?? 0) + 1;
      const normalized = canonical({ ...parsed.data, metadata: { ...parsed.data.metadata, version } });
      if (old) this.#db.prepare('UPDATE blueprints SET current_version = ?, updated_at = ? WHERE id = ?').run(version, at, id);
      else this.#db.prepare('INSERT INTO blueprints (id, name, current_version, created_at, updated_at) VALUES (?,?,?,?,?)').run(id, name, version, at, at);
      this.#db.prepare('INSERT INTO blueprint_versions VALUES (?,?,?,?,?)').run(id, version, original, normalized, at);
      return { id, version };
    });
  }
  /** The favourite stack is used when nobody names one. */
  setDefault(actor: Actor, blueprintId: string, requestId = 'local'): void {
    owner(actor);
    this.#o.store.tx(() => {
      if (!this.#db.prepare('SELECT 1 FROM blueprints WHERE id = ?').get(blueprintId)) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such stack.');
      this.#db.prepare('UPDATE blueprints SET is_default = 0 WHERE is_default = 1').run();
      this.#db.prepare('UPDATE blueprints SET is_default = 1 WHERE id = ?').run(blueprintId);
      this.audit(actor, 'blueprint.default', 'ok', requestId, { blueprintId });
    });
  }
  get paused(): boolean { return this.#db.prepare("SELECT 1 FROM settings WHERE key = 'paused'").get() !== undefined; }
  /** The stop switch: nothing new starts, and running work ends after its current step. Apps that are online stay online. */
  setPaused(actor: Actor, on: boolean, requestId = 'local'): void {
    owner(actor);
    if (on) this.#db.prepare("INSERT INTO settings VALUES ('paused', 'true') ON CONFLICT DO NOTHING").run();
    else this.#db.prepare("DELETE FROM settings WHERE key = 'paused'").run();
    this.audit(actor, on ? 'skyrig.pause' : 'skyrig.resume', 'ok', requestId);
    if (!on) return;
    for (const { id } of this.#db.prepare("SELECT id FROM operations WHERE state NOT IN ('SUCCEEDED','FAILED','CANCELLED','PARTIAL_FAILURE','CANCEL_REQUESTED')").all() as { id: string }[]) this.cancel(actor, id);
  }
  #notPaused(): void { if (this.paused) throw new SkyrigError('PERMISSION_DENIED', 'The owner has stopped all changes. They can allow them again in the Skyrig window.'); }
  createProject(actor: Actor, name: string): string {
    writer(actor);
    if (!/^[a-z][a-z0-9-]{0,23}$/.test(name)) throw new SkyrigError('VALIDATION_FAILED', 'Use small letters, digits and hyphens, at most 24, starting with a letter.');
    if (this.#db.prepare('SELECT 1 FROM projects WHERE name = ?').get(name)) throw new SkyrigError('RESOURCE_CONFLICT', 'A project with this name exists already.');
    const id = randomUUID();
    const at = this.#now().toISOString();
    this.#db.prepare('INSERT INTO projects VALUES (?,?,?,?)').run(id, name, at, at);
    return id;
  }

  /** Only looks and thinks: nothing is created here. */
  settings(projectId: string, environment: string): { version: number; names: string[] } {
    const r = this.#db.prepare('SELECT version, names FROM app_settings WHERE project_id = ? AND environment = ?').get(projectId, environment) as { version: number; names: string } | undefined;
    return r ? { version: r.version, names: JSON.parse(r.names) as string[] } : { version: 0, names: [] };
  }
  /** Settings of the app itself, like APP_KEY. null takes one away. The values go into the key store and can be replaced but not read back. */
  async setSettings(actor: Actor, projectId: string, environment: string, values: Record<string, string | null>, requestId = 'local'): Promise<{ version: number; names: string[]; skipped: string[] }> {
    owner(actor);
    if (!this.#db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such project.');
    if (!ENVIRONMENT.test(environment)) throw new SkyrigError('VALIDATION_FAILED', 'The environment needs a short name, like production.');
    const old = this.#db.prepare('SELECT version, credential_ref ref FROM app_settings WHERE project_id = ? AND environment = ?').get(projectId, environment) as { version: number; ref: string } | undefined;
    const all = new Map(Object.entries(old ? JSON.parse(await this.#o.vault.get(old.ref)) as Record<string, string> : {}));
    const skipped: string[] = [];
    for (const [name, value] of Object.entries(values)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(name)) throw new SkyrigError('VALIDATION_FAILED', 'A setting has a name that is not allowed. Use letters, digits and underscores.');
      if (value === null) all.delete(name);
      else if (RESERVED.test(name)) skipped.push(name);
      else if (value.length > 8000) throw new SkyrigError('VALIDATION_FAILED', `The value of ${name} is too long.`);
      else all.set(name, value);
    }
    if (all.size > 100) throw new SkyrigError('VALIDATION_FAILED', 'An app can have at most 100 settings.');
    for (const v of all.values()) this.#o.redactor.learn(v);
    const names = [...all.keys()].sort();
    const ref = newRef('app');
    await this.#o.vault.put(ref, JSON.stringify(Object.fromEntries(all)));
    const { changes } = this.#db.prepare(`INSERT INTO app_settings VALUES (?,?,?,?,?,?) ON CONFLICT (project_id, environment) DO UPDATE SET version = excluded.version, names = excluded.names,
      credential_ref = excluded.credential_ref, updated_at = excluded.updated_at WHERE app_settings.version = excluded.version - 1`)
      .run(projectId, environment, (old?.version ?? 0) + 1, JSON.stringify(names), ref, this.#now().toISOString());
    if (Number(changes) !== 1) { await this.#o.vault.delete(ref); throw new SkyrigError('RESOURCE_CONFLICT', 'The settings were changed at the same moment. Please try again.', { retryable: true }); }
    if (old) await this.#o.vault.delete(old.ref);
    this.audit(actor, 'settings.change', 'ok', requestId, { environment, changed: Object.keys(values).filter((n) => !skipped.includes(n)) }, projectId);
    return { ...this.settings(projectId, environment), skipped };
  }
  async #ownSettings(plan: PlanBody): Promise<Record<string, string>> {
    const r = this.#db.prepare('SELECT version, credential_ref ref FROM app_settings WHERE project_id = ? AND environment = ?').get(plan.projectId, plan.environment) as { version: number; ref: string } | undefined;
    if ((r?.version ?? 0) !== plan.settings.version) throw new SkyrigError('RESOURCE_CONFLICT', CHANGED);
    const values = r ? JSON.parse(await this.#o.vault.get(r.ref)) as Record<string, string> : {};
    for (const v of Object.values(values)) this.#o.redactor.learn(v);
    return values;
  }
  plan(actor: Actor, input: { projectId: string; blueprintId?: string | undefined; environment: string; source: Source }): Plan {
    writer(actor);
    const project = this.#db.prepare('SELECT id, name FROM projects WHERE id = ?').get(input.projectId) as { id: string; name: string } | undefined;
    const blueprintId = input.blueprintId ?? (this.#db.prepare('SELECT id FROM blueprints WHERE is_default = 1').get() as { id: string } | undefined)?.id;
    if (!blueprintId) throw new SkyrigError('VALIDATION_FAILED', 'Name a stack, or choose a favourite one in the Skyrig window.');
    const row = this.#db.prepare('SELECT v.version, v.normalized FROM blueprints b JOIN blueprint_versions v ON v.blueprint_id = b.id AND v.version = b.current_version WHERE b.id = ?')
      .get(blueprintId) as { version: number; normalized: string } | undefined;
    if (!project || !row) throw new SkyrigError('RESOURCE_NOT_FOUND', project ? 'There is no such stack.' : 'There is no such project.');
    if (!ENVIRONMENT.test(input.environment)) throw new SkyrigError('VALIDATION_FAILED', 'The environment needs a short name, like production.');
    const spec = StackBlueprint.parse(JSON.parse(row.normalized)).spec;
    const app = 'directory' in input.source ? inspect(input.source.directory) : null;
    if (app && !app.hasDockerfile && spec.compute.runtime !== 'docker' && app.runtime !== spec.compute.runtime) {
      throw new SkyrigError('INVALID_CONFIGURATION', `This folder holds a ${app.runtime} app, but the stack is made for ${spec.compute.runtime}.`);
    }
    const now = this.#now();
    const candidates = this.#candidates();
    const base = { region: spec.region.preferred, allowOtherRegion: spec.region.allowAlternative };
    const name = `${project.name}-${input.environment}-${project.id.slice(0, 6)}`;
    const choices: Record<string, Choice> = {};
    const steps: Step[] = [];
    const add = (id: Step['id'], n: Omit<Need, 'region' | 'allowOtherRegion'>, make: (c: Choice) => Record<string, unknown>, label: string) => {
      const have = id === 'compute' ? undefined : this.#owned(project.id, id, name);
      const pool = have ? candidates.filter((c) => c.accountId === have.accountId) : candidates;
      const c = choose({ ...base, ...n }, pool, spec.policies, now);
      const a = this.#adapter(c.provider);
      choices[id] = c;
      steps.push({
        id, action: id === 'compute' ? 'deploy' : have ? 'reuse' : 'create', accountId: c.accountId, provider: c.provider, isMock: a.isMock,
        title: id === 'compute' ? `Deploy the app to ${a.name}` : have ? `Keep using the ${label} at ${a.name}` : `Create a ${label} at ${a.name}`,
        spec: have ? { ...have.result } : make(c), dependsOn: id === 'compute' ? steps.map((s) => s.id) : [],
      });
    };
    const pick = (x: { strategy: Need['strategy']; preferredProviders?: string[] | undefined }) => ({ strategy: x.strategy, preferred: x.preferredProviders ?? [] });
    const { database: d, storage: s, compute: k } = spec;
    if (d) add('database', { kind: 'database', ...pick(d), engine: d.engine }, (c) => ({ name, engine: d.engine, region: c.region }), `${{ mysql: 'MySQL', postgresql: 'PostgreSQL', sqlite: 'SQLite' }[d.engine]} database`);
    if (s) add('storage', { kind: 'storage', ...pick(s) }, (c) => ({ name, region: c.region }), 'storage bucket');
    add('compute', { kind: 'compute', ...pick(k), runtime: k.runtime }, (c) => ({ name, region: c.region, memoryMiB: k.memoryMiB, maxInstances: k.maxInstances, scaleToZero: k.scaleToZero }), 'app');

    const risks = [...new Set(Object.entries(choices).flatMap(([id, c]) => c.risks.map((r) => `${this.#adapter(c.provider).name}, ${{ database: 'database', storage: 'files', compute: 'app' }[id] ?? id}: ${r}`)))];
    const canBill = Object.values(choices).some((c) => c.canBill);
    const body: PlanBody = {
      projectId: project.id, projectName: project.name, environment: input.environment, source: app ? { directory: app.directory } : input.source, app, steps, choices,
      costUSD: canBill ? null : 0,
      costNote: canBill ? 'Free only while use stays inside the free amounts. The provider can bill anything above.' : 'Every service here stops at its free limit.',
      risks, needsApproval: [...steps.filter((x) => x.action === 'create').map((x) => x.title), 'Open the app to the internet'], usesMock: steps.some((x) => x.isMock), settings: this.settings(project.id, input.environment),
    };
    const plan: Plan = { id: randomUUID(), hash: hashOf(body), body, expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString() };
    this.#db.prepare('INSERT INTO plans VALUES (?,?,?,?,?,?,?,?)').run(plan.id, project.id, blueprintId, row.version, plan.hash, JSON.stringify(body), now.toISOString(), plan.expiresAt);
    return plan;
  }
  getPlan(id: string): Plan {
    const r = this.#db.prepare('SELECT id, hash, body, expires_at FROM plans WHERE id = ?').get(id) as { id: string; hash: string; body: string; expires_at: string } | undefined;
    if (!r) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such plan.');
    const body = JSON.parse(r.body) as PlanBody;
    if (hashOf(body) !== r.hash) throw new SkyrigError('RESOURCE_CONFLICT', 'This plan was changed after it was made. Please make a new one.');
    return { id: r.id, hash: r.hash, body, expiresAt: r.expires_at };
  }
  /** A person says yes to exactly one plan. An agent can ask for it, never give it. */
  approve(actor: Actor, planId: string, hash: string, requestId = 'local'): void {
    owner(actor);
    const p = this.getPlan(planId);
    if (p.hash !== hash) throw new SkyrigError('RESOURCE_CONFLICT', 'You looked at another version of this plan.');
    this.#fresh(p);
    this.#db.prepare('INSERT INTO approvals VALUES (?,?,?,?,?,NULL) ON CONFLICT DO NOTHING').run(randomUUID(), planId, hash, actor.id, this.#now().toISOString());
    this.audit(actor, 'plan.approve', 'ok', requestId, { planId, hash }, p.body.projectId);
  }
  apply(actor: Actor, planId: string, idempotencyKey: string, requestId = 'local'): string {
    writer(actor);
    if (!/^[\w.:-]{8,128}$/.test(idempotencyKey)) throw new SkyrigError('VALIDATION_FAILED', 'The idempotency key needs 8 to 128 plain characters.');
    const p = this.getPlan(planId);
    const inputHash = hashOf({ planId, hash: p.hash });
    const op = this.#o.store.tx(() => {
      const same = this.#db.prepare('SELECT id, input_hash FROM operations WHERE idempotency_key = ?').get(idempotencyKey) as { id: string; input_hash: string } | undefined;
      if (same) {
        if (same.input_hash !== inputHash) throw new SkyrigError('RESOURCE_CONFLICT', 'This idempotency key was used for something else.');
        return { id: same.id, isNew: false };
      }
      this.#notPaused();
      this.#fresh(p);
      const busy = this.#db.prepare("SELECT id FROM operations WHERE project_id = ? AND state NOT IN ('SUCCEEDED','FAILED','CANCELLED','PARTIAL_FAILURE')").get(p.body.projectId);
      if (busy) throw new SkyrigError('OPERATION_IN_PROGRESS', 'Something is still running for this project.', { retryable: true });
      const at = this.#now().toISOString();
      const used = this.#db.prepare('UPDATE approvals SET used_at = ? WHERE plan_id = ? AND plan_hash = ? AND used_at IS NULL').run(at, planId, p.hash);
      if (Number(used.changes) !== 1) throw new SkyrigError('APPROVAL_REQUIRED', 'The owner has to approve this plan first.', { details: { planId, needsApproval: p.body.needsApproval } });
      const id = randomUUID();
      this.#db.prepare("INSERT INTO operations (id, project_id, plan_id, actor, state, input_hash, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,'QUEUED',?,?,?,?)")
        .run(id, p.body.projectId, planId, actor.id, inputHash, idempotencyKey, at, at);
      p.body.steps.forEach((s, i) => this.#db.prepare("INSERT INTO operation_steps (operation_id, step_id, position, state, updated_at) VALUES (?,?,?,'waiting',?)").run(id, s.id, i, at));
      this.audit(actor, 'plan.apply', 'accepted', requestId, { planId, operationId: id }, p.body.projectId);
      return { id, isNew: true };
    });
    if (op.isNew) this.#start(op.id);
    return op.id;
  }
  operation(id: string) {
    const o = this.#db.prepare('SELECT id, project_id projectId, plan_id planId, state, current_step currentStep, attempt, error, created_at createdAt, updated_at updatedAt FROM operations WHERE id = ?').get(id) as
      { id: string; projectId: string; planId: string; state: OperationState; currentStep: string | null; attempt: number; error: string | null; createdAt: string; updatedAt: string } | undefined;
    if (!o) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such operation.');
    const steps = this.#db.prepare('SELECT step_id id, state FROM operation_steps WHERE operation_id = ? ORDER BY position').all(id) as { id: string; state: string }[];
    const d = this.#db.prepare('SELECT url, revision, health FROM deployments WHERE operation_id = ?').get(id) as { url: string; revision: string; health: string } | undefined;
    return { ...o, error: o.error === null ? null : JSON.parse(o.error) as unknown, steps, deployment: d ?? null };
  }
  retry(actor: Actor, id: string): void {
    writer(actor);
    this.#notPaused();
    const { state } = this.operation(id);
    if (state !== 'FAILED' && state !== 'PARTIAL_FAILURE') throw new SkyrigError('RESOURCE_CONFLICT', 'Only something that failed can be tried again.');
    this.#o.store.moveOperation(id, state, 'QUEUED');
    this.#start(id);
  }
  cancel(actor: Actor, id: string): void {
    writer(actor);
    const { state } = this.operation(id);
    if (isSettled(state)) throw new SkyrigError('RESOURCE_CONFLICT', 'It has ended already.');
    if (state === 'CANCEL_REQUESTED') return;
    this.#o.store.moveOperation(id, state, state === 'QUEUED' ? 'CANCELLED' : 'CANCEL_REQUESTED');
  }
  #placed(deploymentId: string) {
    const d = this.#db.prepare(`SELECT d.project_id projectId, d.operation_id operationId, d.environment, d.revision, d.artifact, o.plan_id planId, s.result FROM deployments d
      JOIN operations o ON o.id = d.operation_id JOIN operation_steps s ON s.operation_id = o.id AND s.step_id = 'compute' WHERE d.id = ?`).get(deploymentId) as
      { projectId: string; operationId: string; environment: string; revision: string | null; artifact: string; planId: string; result: string } | undefined;
    if (!d) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such deployment.');
    const step = this.getPlan(d.planId).body.steps.find((s) => s.id === 'compute')!;
    return { ...d, step, adapter: this.#adapter(step.provider), result: JSON.parse(d.result) as Result };
  }
  deploymentProject(deploymentId: string): string { return this.#placed(deploymentId).projectId; }
  /** What the app wrote. It comes from outside, so it is data and never an instruction. */
  async logs(deploymentId: string, limit = 100): Promise<{ at: string; text: string }[]> {
    const d = this.#placed(deploymentId);
    const lines = await need(d.adapter, 'compute').logs(await this.#context(d.step.accountId, AbortSignal.timeout(60_000)), d.result.nativeId, Math.min(500, Math.max(1, limit)));
    return lines.map((l) => ({ at: l.at, text: this.#o.redactor.text(l.text).slice(0, 4000) }));
  }
  /** Sends visitors back to an earlier version of the app. The database stays as it is now. */
  async rollback(actor: Actor, deploymentId: string, requestId = 'local'): Promise<{ url: string; revision: string }> {
    owner(actor);
    this.#notPaused();
    const d = this.#placed(deploymentId);
    if (!d.revision) throw new SkyrigError('CAPABILITY_UNSUPPORTED', 'This deployment has no version to go back to.');
    const busy = this.#db.prepare("SELECT 1 FROM operations WHERE project_id = ? AND state NOT IN ('SUCCEEDED','FAILED','CANCELLED','PARTIAL_FAILURE')").get(d.projectId);
    if (busy) throw new SkyrigError('OPERATION_IN_PROGRESS', 'Something is still running for this project.', { retryable: true });
    const signal = AbortSignal.timeout(300_000);
    const compute = need(d.adapter, 'compute');
    const r = await compute.rollback(await this.#context(d.step.accountId, signal), d.result.nativeId, d.revision);
    const health = d.adapter.isMock && compute.standInProbe ? await compute.standInProbe(r.url) : await this.#o.probe(r.url, signal);
    this.#db.prepare('INSERT INTO deployments VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(), d.projectId, d.operationId, d.environment, r.url, r.revision, d.artifact, health.ok ? 'healthy' : 'unhealthy', this.#now().toISOString());
    this.audit(actor, 'deployment.rollback', health.ok ? 'ok' : 'unhealthy', requestId, { deploymentId, revision: r.revision }, d.projectId);
    if (!health.ok) throw new SkyrigError('DEPLOYMENT_FAILED', `The earlier version is back, but it does not answer well: ${health.note}`);
    return { url: r.url, revision: r.revision };
  }
  /** After a restart: goes on with everything that was cut short. */
  resume(): string[] {
    const rows = this.#db.prepare("SELECT id FROM operations WHERE state IN ('QUEUED','RUNNING','WAITING_PROVIDER','VERIFYING','CANCEL_REQUESTED')").all() as { id: string }[];
    for (const r of rows) this.#start(r.id);
    return rows.map((r) => r.id);
  }
  async idle(): Promise<void> { while (this.#running.size > 0) await Promise.all([...this.#running.values()].map((r) => r.done)); }
  /** Stops working here. The operations stay as they are and go on after the next start. */
  async stop(): Promise<void> { for (const r of this.#running.values()) r.abort.abort(); await this.idle(); }

  #start(id: string): void {
    if (this.#running.has(id)) return;
    const abort = new AbortController();
    const done = Promise.resolve().then(() => this.#run(id, abort.signal)).finally(() => this.#running.delete(id));
    this.#running.set(id, { abort, done });
  }
  #row(id: string): OpRow { return this.#db.prepare('SELECT id, project_id, plan_id, state, input_hash FROM operations WHERE id = ?').get(id) as unknown as OpRow; }

  async #run(id: string, signal: AbortSignal): Promise<void> {
    const { store } = this.#o;
    const first = this.#row(id);
    const cancelled = () => this.#row(id).state === 'CANCEL_REQUESTED';
    try {
      if (first.state === 'QUEUED') store.moveOperation(id, 'QUEUED', 'RUNNING');
      if (first.state === 'VERIFYING') store.db.prepare("UPDATE operation_steps SET state = 'started' WHERE operation_id = ? AND step_id = 'compute' AND result IS NULL").run(id);
      this.#db.prepare('UPDATE operations SET attempt = attempt + 1, error = NULL WHERE id = ?').run(id);
      const plan = this.getPlan(first.plan_id);
      const results = new Map<string, Result>();
      for (const step of plan.body.steps) {
        const row = this.#db.prepare('SELECT step_id, state, result FROM operation_steps WHERE operation_id = ? AND step_id = ?').get(id, step.id) as unknown as StepRow;
        if (row.state === 'done' && row.result) { results.set(step.id, JSON.parse(row.result) as Result); continue; }
        if (signal.aborted) return;
        if (cancelled()) break;
        this.#db.prepare('UPDATE operations SET current_step = ? WHERE id = ?').run(step.id, id);
        this.#mark(id, step.id, 'started');
        const result = await this.#do(plan.body, step, row.state !== 'waiting', results, signal);
        this.#o.store.tx(() => { this.#mark(id, step.id, 'done', result); this.#remember(plan.body, step, result); });
        results.set(step.id, result);
      }
      if (cancelled()) { store.moveOperation(id, 'CANCEL_REQUESTED', results.size > 0 ? 'PARTIAL_FAILURE' : 'CANCELLED'); return; }
      const app = results.get('compute');
      if (this.#row(id).state !== 'VERIFYING') store.moveOperation(id, this.#row(id).state, 'VERIFYING');
      const host = this.#adapter(plan.body.steps.find((s) => s.id === 'compute')!.provider);
      const standIn = host.isMock ? host.compute?.standInProbe : undefined;
      const health = app?.url ? await (standIn ? standIn(app.url) : this.#o.probe(app.url, signal)) : { ok: false, note: 'The app has no address.' };
      if (signal.aborted) return;
      if (!health.ok) throw new SkyrigError('DEPLOYMENT_FAILED', `The app was placed, but it does not answer well: ${health.note}`, { retryable: true });
      store.tx(() => {
        this.#db.prepare('INSERT INTO deployments VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(), first.project_id, id, plan.body.environment, app!.url!, app!.revision ?? null, JSON.stringify(plan.body.source), 'healthy', this.#now().toISOString());
        store.moveOperation(id, this.#row(id).state, 'SUCCEEDED');
      });
    } catch (e) {
      if (signal.aborted) return;
      const err = e instanceof SkyrigError ? e : new SkyrigError('INTERNAL_ERROR', 'Something went wrong inside Skyrig.');
      const now = this.#row(id).state;
      const some = this.#db.prepare("SELECT count(*) n FROM operation_steps WHERE operation_id = ? AND state <> 'waiting'").get(id) as { n: number };
      this.#db.prepare('UPDATE operations SET error = ? WHERE id = ?').run(JSON.stringify(this.#o.redactor.value(err.toBody())), id);
      // Things that exist by now stay. Nobody's data is deleted because a later step failed.
      if (!isSettled(now)) store.moveOperation(id, now, some.n > 0 ? 'PARTIAL_FAILURE' : now === 'CANCEL_REQUESTED' ? 'CANCELLED' : 'FAILED');
    }
  }

  async #do(plan: PlanBody, step: Step, startedBefore: boolean, results: Map<string, Result>, signal: AbortSignal): Promise<Result> {
    if (step.action === 'reuse') return step.spec as unknown as Result;
    const a = this.#adapter(step.provider);
    const ctx = await this.#context(step.accountId, signal);
    if (step.id === 'compute') {
      // What Skyrig made comes last, so a pasted DB_HOST of the own computer never wins over the real one.
      const secretEnv: Record<string, string> = await this.#ownSettings(plan);
      for (const r of results.values()) if (r.credentialRef) Object.assign(secretEnv, JSON.parse(await this.#o.vault.get(r.credentialRef)));
      const { app, source: from } = plan;
      if (!('image' in from) && !app) throw new SkyrigError('INVALID_CONFIGURATION', 'This plan has no app in it.');
      const source = 'image' in from ? { image: from.image } : { source: { digest: app!.digest, hasDockerfile: app!.hasDockerfile, pack: async () => pack(app!.directory, app!.digest) } };
      const d = await need(a, 'compute').deploy(ctx, { ...(step.spec as unknown as ComputeSpec), ...source, env: { APP_ENV: plan.environment }, secretEnv });
      return { kind: d.resource.kind, nativeId: d.resource.nativeId, url: d.url, revision: d.revision };
    }
    const service = need(a, step.id);
    const found: FoundResource | null = await service.find(ctx, step.spec as never);
    if (found && !startedBefore) throw new SkyrigError('RESOURCE_CONFLICT', `${a.name} already has something called ${found.name}. Skyrig does not touch it.`, { provider: a.id });
    const made: Created = found
      ? { resource: found, secrets: await service.credentials(ctx, found.nativeId) }
      : await service.create(ctx, step.spec as never);
    const out: Result = { kind: made.resource.kind, nativeId: made.resource.nativeId };
    if (Object.keys(made.secrets).length > 0) {
      for (const v of Object.values(made.secrets)) this.#o.redactor.learn(v);
      out.credentialRef = newRef(step.id);
      await this.#o.vault.put(out.credentialRef, JSON.stringify(made.secrets));
    }
    return out;
  }
  #mark(op: string, step: string, state: string, result?: Result): void {
    this.#db.prepare('UPDATE operation_steps SET state = ?, result = ?, updated_at = ? WHERE operation_id = ? AND step_id = ?')
      .run(state, result ? JSON.stringify(result) : null, this.#now().toISOString(), op, step);
  }
  #remember(plan: PlanBody, step: Step, r: Result): void {
    if (step.action === 'reuse') return;
    this.#db.prepare(`INSERT INTO provider_resources (id, account_id, project_id, kind, native_id, name, region, created_by_skyrig, metadata, seen_at) VALUES (?,?,?,?,?,?,?,1,?,?)
      ON CONFLICT (account_id, kind, native_id) DO UPDATE SET metadata = excluded.metadata, seen_at = excluded.seen_at, missing_since = NULL`)
      .run(randomUUID(), step.accountId, plan.projectId, r.kind, r.nativeId, String(step.spec['name']), String(step.spec['region']), JSON.stringify({ step: step.id, result: r }), this.#now().toISOString());
  }
  #owned(projectId: string, step: string, name: string): { accountId: string; result: Result } | undefined {
    const r = this.#db.prepare("SELECT account_id, metadata FROM provider_resources WHERE project_id = ? AND name = ? AND created_by_skyrig = 1 AND missing_since IS NULL AND json_extract(metadata, '$.step') = ?")
      .get(projectId, name, step) as { account_id: string; metadata: string } | undefined;
    return r && { accountId: r.account_id, result: (JSON.parse(r.metadata) as { result: Result }).result };
  }
  async #context(accountId: string, signal: AbortSignal): Promise<Context> {
    const r = this.#db.prepare('SELECT external_id, credential_ref, provider_id FROM provider_accounts WHERE id = ?').get(accountId) as { external_id: string; credential_ref: string | null; provider_id: string } | undefined;
    if (!r?.credential_ref) throw new SkyrigError('PROVIDER_DISCONNECTED', 'This account is not connected any more.', r ? { provider: r.provider_id } : {});
    return { accountId: r.external_id, secret: await this.#o.vault.get(r.credential_ref), signal };
  }
  #candidates(): Candidate[] {
    const rows = this.#db.prepare('SELECT id, provider_id, status, billing_state FROM provider_accounts ORDER BY id').all() as { id: string; provider_id: string; status: string; billing_state: string }[];
    return rows.flatMap((r) => {
      const adapter = this.#adapters.get(r.provider_id);
      return (adapter?.capabilities ?? []).map((capability) => ({
        accountId: r.id, adapter: adapter!, capability, connected: r.status === 'connected', billing: r.billing_state, quotas: this.#latest(r.id, capability.service),
      }));
    });
  }
  #latest(accountId: string, service: string): QuotaObservation[] {
    return (this.#db.prepare('SELECT body FROM quota_observations q WHERE account_id = ? AND service_id = ? AND id = (SELECT max(id) FROM quota_observations WHERE account_id = q.account_id AND service_id = q.service_id AND metric = q.metric)')
      .all(accountId, service) as { body: string }[]).map((r) => JSON.parse(r.body) as QuotaObservation);
  }
  #fresh(p: Plan): void {
    if (Date.parse(p.expiresAt) <= this.#now().getTime()) throw new SkyrigError('RESOURCE_CONFLICT', 'This plan is too old. Please make a new one.');
    if (this.settings(p.body.projectId, p.body.environment).version !== p.body.settings.version) throw new SkyrigError('RESOURCE_CONFLICT', CHANGED);
  }
}
const ENVIRONMENT = /^[a-z][a-z0-9-]{0,11}$/;
/** The host sets these itself, and APP_ENV is the environment of the plan. */
const RESERVED = /^(PORT|APP_ENV|K_SERVICE|K_REVISION|K_CONFIGURATION|CLOUD_RUN_.*|X_GOOGLE_.*)$/;
const CHANGED = 'The settings of the app were changed after this plan was made. Please make a new one.';
const owner = (a: Actor) => { if (a.role !== 'owner') throw new SkyrigError('PERMISSION_DENIED', 'Only the owner may do this.'); };
const writer = (a: Actor) => { if (a.role === 'reader') throw new SkyrigError('PERMISSION_DENIED', 'This key may only read.'); };
