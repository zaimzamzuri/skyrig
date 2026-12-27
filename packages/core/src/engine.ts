import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { inspect, inspectWorker, pack, packTexts, siteFiles, siteFolder, workerParts, type Inspection } from '@skyrig/artifacts';
import { SkyrigError, StackBlueprint, isSettled, type BackupRhythm, type OperationState, type QuotaObservation } from '@skyrig/contracts';
import { newRef, type Vault } from '@skyrig/credential-vault';
import type { Redactor } from '@skyrig/logging';
import type { Store } from '@skyrig/persistence';
import { need, type BackupSpec, type ComputeSpec, type Context, type Created, type FoundResource, type ProviderAdapter, type StoredBackup } from '@skyrig/provider-sdk';
import { BACKUP_IMAGE } from './backup-image.ts';
import { connectionFor, startSettings } from './connect.ts';
import { canonical, hashOf } from './hash.ts';
import { choose, type Candidate, type Choice, type Need } from './select.ts';

export interface Actor { id: string; role: 'owner' | 'agent' | 'reader' }
export type Source = { image: string } | { directory: string };
export interface Step {
  /** second: the copy in another region. vault: the place for backups. backup: the work that makes them. restore: only in a plan of its own. */
  id: 'database' | 'storage' | 'compute' | 'vault' | 'backup' | 'second' | 'balancer' | 'restore'; action: 'create' | 'reuse' | 'deploy'; title: string;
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
interface Result { kind: string; nativeId: string; credentialRef?: string; url?: string; revision?: string; image?: string }
export interface BackupState { every: string; keepDays: number; provider: string; bucket: string; backups: StoredBackup[]; late: boolean }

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
    const [{ found, unseen }, quotas] = await Promise.all([a.inventory(ctx), a.quotas(ctx)]);
    return this.#o.store.tx(() => {
      const at = this.#now().toISOString();
      for (const f of found) {
        this.#db.prepare(`INSERT INTO provider_resources (id, account_id, kind, native_id, name, region, created_by_skyrig, metadata, seen_at) VALUES (?,?,?,?,?,?,0,?,?)
          ON CONFLICT (account_id, kind, native_id) DO UPDATE SET seen_at = excluded.seen_at, missing_since = NULL`)
          .run(randomUUID(), accountId, f.kind, f.nativeId, f.name, f.region, JSON.stringify(this.#o.redactor.value(f.metadata)), at);
      }
      const gone = this.#db.prepare('UPDATE provider_resources SET missing_since = ? WHERE account_id = ? AND missing_since IS NULL AND NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE j.value = kind || char(10) || native_id) AND NOT EXISTS (SELECT 1 FROM json_each(?) u WHERE u.value = kind)')
        .run(at, accountId, JSON.stringify(found.map((f) => `${f.kind}\n${f.nativeId}`)), JSON.stringify(unseen));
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
    const isSite = spec.compute.runtime === 'static';
    const isWorker = spec.compute.runtime === 'workers';
    if ((isSite || isWorker) && !('directory' in input.source)) throw new SkyrigError('INVALID_CONFIGURATION', `${isSite ? 'A static site' : 'An app for Cloudflare Workers'} needs a folder on this computer.`);
    const worker = isWorker && 'directory' in input.source ? inspectWorker(input.source.directory) : null;
    if (worker?.parts.database && !spec.database) throw new SkyrigError('INVALID_CONFIGURATION', 'This app uses a database, and the stack has none. Choose level 3 in the guided setup.');
    if (worker?.parts.storage && !spec.storage) throw new SkyrigError('INVALID_CONFIGURATION', 'This app keeps files, and the stack has no place for them. Say yes to files in the guided setup.');
    const app = worker ? worker.app : 'directory' in input.source ? inspect(isSite ? siteFolder(input.source.directory) : input.source.directory) : null;
    if (app && !isSite && !isWorker && (!app.hasDockerfile || app.added) && spec.compute.runtime !== 'docker' && app.runtime !== spec.compute.runtime) {
      throw new SkyrigError('INVALID_CONFIGURATION', `This folder holds a ${app.runtime} app, but the stack is made for ${spec.compute.runtime}.`);
    }
    const now = this.#now();
    const candidates = this.#candidates();
    const base = { app: spec.compute.runtime, region: spec.region.preferred, allowOtherRegion: spec.region.allowAlternative };
    const name = `${project.name}-${input.environment}-${project.id.slice(0, 6)}`;
    const choices: Record<string, Choice> = {};
    const steps: Step[] = [];
    const find = (id: Step['id'], n: Omit<Need, 'region' | 'allowOtherRegion'>, pool = candidates) => { const c = choose({ ...base, ...n }, pool, spec.policies, now); choices[id] = c; return c; };
    const step = (id: Step['id'], action: Step['action'], title: string, c: Choice, detail: Record<string, unknown>) => {
      steps.push({ id, action, title, accountId: c.accountId, provider: c.provider, isMock: this.#adapter(c.provider).isMock, spec: detail, dependsOn: action === 'deploy' ? steps.map((x) => x.id) : [] });
    };
    // Set for an app at Cloudflare Workers: it reaches its database and files only inside its own account.
    let home: string | undefined;
    const keep = (id: 'database' | 'storage' | 'vault', n: Omit<Need, 'region' | 'allowOtherRegion'>, label: string, make: (c: Choice) => Record<string, unknown>) => {
      const have = this.#owned(project.id, id, name);
      const pool = have ? candidates.filter((x) => x.accountId === have.accountId) : home ? candidates.filter((x) => x.accountId === home) : candidates;
      if (have && n.engine && !pool.some((x) => x.capability.engines?.includes(n.engine as never))) {
        throw new SkyrigError('INVALID_CONFIGURATION', `This app has its data at ${pool[0]?.adapter.name ?? 'another cloud'}, in another kind of database than this stack wants. Skyrig does not move data between them. Give the new app another name.`);
      }
      const c = find(id, n, pool);
      const at = this.#adapter(c.provider).name;
      step(id, have ? 'reuse' : 'create', have ? `Keep using the ${label} at ${at}` : `Create a ${label} at ${at}`, c, have ? { ...have.result, ...(id === 'vault' ? { wanted: make(c) } : {}) } : make(c));
    };
    const pick = (x: { strategy: Need['strategy']; preferredProviders?: string[] | undefined }) => ({ strategy: x.strategy, preferred: x.preferredProviders ?? [] });
    const { database: d, storage: s, compute: k, backup: b, balancer: l } = spec;
    const runner = { kind: 'compute' as const, ...pick(k), runtime: k.runtime };
    if (isWorker) {
      const has = this.#owned(project.id, 'database', name) ?? this.#owned(project.id, 'storage', name);
      const own = has && candidates.some((x) => x.accountId === has.accountId && x.capability.runtimes?.includes('workers')) ? candidates.filter((x) => x.accountId === has.accountId) : candidates;
      home = find('compute', runner, own).accountId;
    }
    if (d) keep('database', { kind: 'database', ...pick(d), engine: d.engine }, `${{ mysql: 'MySQL', postgresql: 'PostgreSQL', sqlite: 'SQLite' }[d.engine]} database`, (c) => ({ name, engine: d.engine, region: c.region }));
    if (s) keep('storage', { kind: 'storage', ...pick(s) }, 'storage bucket', (c) => ({ name, region: c.region, ...(isWorker ? { bound: true } : {}) }));
    const host = choices['compute'] ?? find('compute', runner);
    const notes: string[] = [];
    if (b) {
      // The backup work comes before the app, so there is a fresh copy before a new version changes any data.
      keep('vault', { kind: 'backup', ...pick(b), notAt: [...new Set(Object.values(choices).map((c) => c.provider))].filter((x) => !this.#adapter(x).isMock) }, 'locked place for backups', (c) => ({ name: `${name}-backup`, region: c.region, keepDays: b.keepDays }));
      need(this.#adapter(host.provider), 'jobs');
      const again = steps.some((x) => x.id === 'database' && x.action === 'reuse');
      step('backup', 'deploy', `${{ '6-hours': 'Back up every 6 hours', day: 'Back up every night', week: 'Back up every week' }[b.every]}, and make ${again ? 'a copy before this version goes online' : 'the first copy now'}`, host, { name: `${name}-backup`, region: host.region, every: b.every, keepDays: b.keepDays, secretsOf: name });
      notes.push('Backup: the copies are encrypted with a recovery key that is on this computer. Save it somewhere else too: without it nobody can open them.');
    }
    const place = { name, memoryMiB: k.memoryMiB, maxInstances: k.maxInstances, scaleToZero: k.scaleToZero, ...(isSite ? { singlePage: k.singlePage === true } : {}), ...(isWorker ? { workers: true } : {}) };
    step('compute', 'deploy', `Deploy the ${isSite ? 'site' : 'app'} to ${this.#adapter(host.provider).name}${l ? ` in ${regionName(host.region)}` : ''}`, host, { ...place, region: host.region });
    if (l) {
      const cap = this.#adapter(host.provider).capabilities.find((x) => x.kind === 'compute' && x.service === host.service)!;
      const second = l.secondRegion ?? cap.neighbours?.[host.region];
      if (!second || second === host.region || !cap.regions.includes(second)) throw new SkyrigError('REGION_UNAVAILABLE', `${this.#adapter(host.provider).name} has no second region for this stack. Name one as secondRegion.`);
      step('second', 'deploy', `Put a second copy in ${regionName(second)}`, host, { ...place, region: second });
      const c = find('balancer', { kind: 'balancer', ...pick(l) });
      step('balancer', 'deploy', l.mode === 'spread' ? `Share the visitors between both copies at ${this.#adapter(c.provider).name}` : `Send visitors to the second copy when the first is down, at ${this.#adapter(c.provider).name}`, c, { name: `${name}-front`, region: c.region, mode: l.mode });
      notes.push('Two copies: the app has to keep its sessions in the database or in cookies, and files in the storage. What it writes to its own disk is only in one copy.');
      notes.push('Balancer: the app sees its public address in the header X-Forwarded-Host. A framework like Laravel has to trust that header, or its links lead past the balancer.');
    }
    if (app && !isSite && !worker) {
      if (app.framework) notes.push(`Recognised: ${app.framework}.`);
      notes.push(...(app.notes ?? []));
      const names = this.settings(project.id, input.environment).names; const open = (app.needs ?? []).filter((x) => !names.includes(x));
      if (open.length > 0) notes.push(`${app.framework ?? 'The app'} needs the setting ${open.join(' and ')}, and it is not there yet. Add it to the settings of the app, or it may not start.`);
    }
    if (worker) {
      const { database: db, storage: files, migrations } = worker.parts; const rewind = d && this.#adapter(choices['database']!.provider).database?.rewind;
      if (migrations.length > 0) notes.push(`Tables: the app brings ${migrations.length === 1 ? 'one table file' : `${migrations.length} table files`}. Those that the database has not seen run before the new version goes online.`);
      if (d && !db) notes.push('The app names no database in its settings file. It finds this one as env.DB.');
      if (s && !files) notes.push('The app names no place for files in its settings file. It finds this one as env.FILES.');
      if (rewind) notes.push(`Going back: the database can be put back to any minute of the last ${rewind.days} days. That stays at the same company, so it is no copy for the day that the account is lost.`);
    }
    const settings = this.settings(project.id, input.environment);
    // Nothing is ever deleted by itself, so a smaller or another stack leaves things running. Say which.
    const before = this.#latestDeployment(project.id, input.environment)?.plan.steps ?? [];
    const LEFT: Partial<Record<Step['id'], string>> = { database: 'database', storage: 'storage', vault: 'backups', backup: 'work that makes backups', compute: 'earlier version', second: 'second copy', balancer: 'balancer' };
    const left = before.filter((x) => LEFT[x.id] && !steps.some((y) => y.id === x.id && y.accountId === x.accountId)).map((x) => `${LEFT[x.id]} at ${this.#adapter(x.provider).name}`);
    if (left.length > 0) notes.push(`This stack does not use everything the app has now. Skyrig deletes nothing, so this stays as it is until you remove it in the cloud: ${left.join(', ')}.`);
    const wasAt = before.findLast((x) => x.id === 'balancer' || x.id === 'compute'); const isAt = steps.at(-1)!;
    if (wasAt && (wasAt.id !== isAt.id || wasAt.accountId !== isAt.accountId)) notes.push('The app gets a new address. Tell your visitors, or point your own domain at it.');
    if (isSite && settings.names.length > 0) notes.push('A static site has no server, so the settings of the app are not used.');

    const WORD: Record<string, string> = { database: 'database', storage: 'files', compute: isSite ? 'site' : 'app', vault: 'backup', balancer: 'balancer' };
    const risks = [...new Set([...Object.entries(choices).flatMap(([id, c]) => c.risks.map((r) => `${this.#adapter(c.provider).name}, ${WORD[id] ?? id}: ${r}`)), ...notes])];
    const canBill = Object.values(choices).some((c) => c.canBill);
    const body: PlanBody = {
      projectId: project.id, projectName: project.name, environment: input.environment, source: app ? { directory: app.directory } : input.source, app, steps, choices,
      costUSD: canBill ? null : 0,
      costNote: canBill ? 'Free only while use stays inside the free amounts. The provider can bill anything above.' : 'Every service here stops at its free limit.',
      risks, needsApproval: [...steps.filter((x) => x.action === 'create' || ['backup', 'second', 'balancer'].includes(x.id)).map((x) => x.title), `Open the ${isSite ? 'site' : 'app'} to the internet`], usesMock: steps.some((x) => x.isMock), settings,
    };
    return this.#savePlan(body, blueprintId, row.version, now);
  }
  #savePlan(body: PlanBody, blueprintId: string, version: number, now: Date): Plan {
    const plan: Plan = { id: randomUUID(), hash: hashOf(body), body, expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString() };
    this.#db.prepare('INSERT INTO plans VALUES (?,?,?,?,?,?,?,?)').run(plan.id, body.projectId, blueprintId, version, plan.hash, JSON.stringify(body), now.toISOString(), plan.expiresAt);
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
    const d = this.#db.prepare(`SELECT d.project_id projectId, d.operation_id operationId, d.environment, d.url, d.revision, d.artifact, o.plan_id planId FROM deployments d
      JOIN operations o ON o.id = d.operation_id WHERE d.id = ?`).get(deploymentId) as
      { projectId: string; operationId: string; environment: string; url: string; revision: string | null; artifact: string; planId: string } | undefined;
    if (!d) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such deployment.');
    const results = new Map((this.#db.prepare('SELECT step_id id, result FROM operation_steps WHERE operation_id = ? AND result IS NOT NULL').all(d.operationId) as { id: string; result: string }[]).map((r) => [r.id, JSON.parse(r.result) as Result]));
    const step = this.getPlan(d.planId).body.steps.find((s) => s.id === 'compute')!;
    return { ...d, step, adapter: this.#adapter(step.provider), result: results.get('compute')!, second: results.get('second') };
  }
  #latestDeployment(projectId: string, environment: string): { id: string; url: string; blueprintId: string; version: number; plan: PlanBody } | undefined {
    const r = this.#db.prepare(`SELECT d.id, d.url, o.plan_id planId, p.blueprint_id blueprintId, p.blueprint_version version FROM deployments d JOIN operations o ON o.id = d.operation_id JOIN plans p ON p.id = o.plan_id
      WHERE d.project_id = ? AND d.environment = ? ORDER BY d.created_at DESC, d.rowid DESC LIMIT 1`).get(projectId, environment) as { id: string; url: string; planId: string; blueprintId: string; version: number } | undefined;
    return r && { ...r, plan: this.getPlan(r.planId).body };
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
    const now = this.#placed(this.#latestDeployment(d.projectId, d.environment)!.id);
    if (now.second && !d.second) throw new SkyrigError('CAPABILITY_UNSUPPORTED', 'This version is from the time before the second copy, so only one copy could go back. Deploy the earlier files again instead.');
    if (now.result.nativeId !== d.result.nativeId) throw new SkyrigError('CAPABILITY_UNSUPPORTED', 'This version ran at another place, so visitors cannot be sent back to it. Deploy the earlier files again instead.');
    const signal = AbortSignal.timeout(300_000);
    const compute = need(d.adapter, 'compute');
    const ctx = await this.#context(d.step.accountId, signal);
    const r = await compute.rollback(ctx, d.result.nativeId, d.revision);
    if (d.second?.revision) await compute.rollback(ctx, d.second.nativeId, d.second.revision);
    // With a balancer the visitors keep its address.
    const url = d.second ? d.url : r.url;
    const health = d.adapter.isMock && compute.standInProbe ? await compute.standInProbe(url) : await this.#o.probe(url, signal);
    this.#db.prepare('INSERT INTO deployments VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(), d.projectId, d.operationId, d.environment, url, r.revision, d.artifact, health.ok ? 'healthy' : 'unhealthy', this.#now().toISOString());
    this.audit(actor, 'deployment.rollback', health.ok ? 'ok' : 'unhealthy', requestId, { deploymentId, revision: r.revision }, d.projectId);
    if (!health.ok) throw new SkyrigError('DEPLOYMENT_FAILED', `The earlier version is back, but it does not answer well: ${health.note}`);
    return { url, revision: r.revision };
  }

  /** The place with the copies of a project, and the last plan that used it. */
  #vault(projectId: string, environment: string) {
    if (!this.#db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such project.');
    const last = this.#latestDeployment(projectId, environment);
    const job = last?.plan.steps.find((s) => s.id === 'backup'); const vault = last?.plan.steps.find((s) => s.id === 'vault');
    if (!last || !job || !vault) return undefined;
    const name = String(job.spec['secretsOf']);
    const have = this.#owned(projectId, 'vault', name);
    return have && { last, job, vault, have, name };
  }
  /** What copies exist. null: this app has no backup. */
  async backups(projectId: string, environment: string): Promise<BackupState | null> {
    const v = this.#vault(projectId, environment);
    if (!v) return null;
    const a = this.#adapter(v.vault.provider);
    const backups = (await need(a, 'backup').list(await this.#context(v.have.accountId, AbortSignal.timeout(60_000)), v.have.result.nativeId)).sort((x, y) => (x.at < y.at ? 1 : -1));
    const every = v.job.spec['every'] as BackupRhythm;
    const newest = backups.find((b) => b.name.startsWith('db/daily/'));
    const hasDatabase = v.last.plan.steps.some((s) => s.id === 'database');
    const late = hasDatabase && (!newest || this.#now().getTime() - Date.parse(newest.at) > { '6-hours': 13, day: 49, week: 15 * 24 }[every] * 3600_000);
    return { every, keepDays: Number(v.job.spec['keepDays']), provider: a.name, bucket: `${v.name}-backup`, backups, late };
  }
  /** The key that opens the backups. For the owner only, to be kept outside this computer. */
  async recoveryKey(actor: Actor, projectId: string, environment: string, requestId = 'local'): Promise<{ key: string; bucket: string; provider: string }> {
    owner(actor);
    const v = this.#vault(projectId, environment);
    if (!v?.have.result.credentialRef) throw new SkyrigError('RESOURCE_NOT_FOUND', 'This app has no backup.');
    const key = (JSON.parse(await this.#o.vault.get(v.have.result.credentialRef)) as Record<string, string>)['BACKUP_RECOVERY_KEY']!;
    this.audit(actor, 'backup.key-shown', 'ok', requestId, { environment }, projectId);
    return { key, bucket: `${v.name}-backup`, provider: this.#adapter(v.vault.provider).name };
  }
  /** A plan that puts a copy back over the living data. Like every plan it does nothing before the owner says yes. */
  async planRestore(actor: Actor, input: { projectId: string; environment: string; backup: string }): Promise<Plan> {
    writer(actor);
    const v = this.#vault(input.projectId, input.environment);
    if (!v) throw new SkyrigError('RESOURCE_NOT_FOUND', 'This app has no backup.');
    const chosen = (await this.backups(input.projectId, input.environment))!.backups.find((b) => b.name === input.backup);
    if (!chosen) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such backup.');
    const { plan } = v.last; const when = `${chosen.at.slice(0, 16).replace('T', ' ')} UTC`;
    const files = plan.steps.some((s) => s.id === 'storage');
    const step: Step = { ...v.job, id: 'restore', action: 'deploy', title: `Save the data of now, then put back the database of ${when}`, dependsOn: [], spec: { ...v.job.spec, backup: chosen.name } };
    const body: PlanBody = {
      ...plan, app: null, steps: [step], choices: {}, costUSD: plan.costUSD, costNote: plan.costNote, settings: this.settings(input.projectId, input.environment),
      risks: [`Everything that was written to the database after ${when} goes away. A copy of the data of now is made first, so you can come back to it.`, 'Visitors can see errors while this runs.',
        ...(files ? ['Files that are missing in the storage come back. Files that are there stay as they are.'] : []), 'The app itself stays the version that is online now.'],
      needsApproval: [`Replace the database of ${plan.projectName} with the copy of ${when}`],
    };
    return this.#savePlan(body, v.last.blueprintId, v.last.version, this.#now());
  }
  /** For a database that remembers every minute by itself: how far back it goes. null: this app has none like that. */
  rewind(projectId: string, environment: string): { days: number; provider: string; from: string } | null {
    const v = this.#rewindable(projectId, environment);
    return v ? { days: v.days, provider: v.adapter.name, from: v.from.toISOString() } : null;
  }
  #rewindable(projectId: string, environment: string) {
    if (!this.#db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new SkyrigError('RESOURCE_NOT_FOUND', 'There is no such project.');
    const last = this.#latestDeployment(projectId, environment);
    const step = last?.plan.steps.find((s) => s.id === 'database'); const app = last?.plan.steps.find((s) => s.id === 'compute');
    // An app with copies at another company goes back to those, and an app elsewhere cannot use this database.
    if (!last || !step || app?.spec['workers'] !== true) return undefined;
    const have = this.#owned(projectId, 'database', String(app.spec['name'])); const adapter = this.#adapter(step.provider); const days = adapter.database?.rewind?.days;
    if (!have || !days) return undefined;
    const made = this.#db.prepare("SELECT min(s.updated_at) at FROM operation_steps s JOIN operations o ON o.id = s.operation_id JOIN plans p ON p.id = o.plan_id WHERE o.project_id = ? AND json_extract(p.body, '$.environment') = ? AND s.step_id = 'database' AND s.state = 'done'").get(projectId, environment) as { at: string | null };
    return { last, step, app, have, adapter, days, from: new Date(Math.max(this.#now().getTime() - days * 86400_000, made.at ? Date.parse(made.at) : 0)) };
  }
  /** A plan that puts the living database back to one minute. It does nothing before the owner says yes. */
  planRewind(actor: Actor, input: { projectId: string; environment: string; at: string }): Plan {
    writer(actor);
    const v = this.#rewindable(input.projectId, input.environment);
    if (!v) throw new SkyrigError('RESOURCE_NOT_FOUND', 'The database of this app cannot go back in time by itself.');
    const at = new Date(input.at);
    if (Number.isNaN(at.getTime()) || at < v.from || at > this.#now()) throw new SkyrigError('VALIDATION_FAILED', `Choose a time between ${v.from.toISOString().slice(0, 16).replace('T', ' ')} UTC and now.`);
    const { plan } = v.last; const when = `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`; const now = `${this.#now().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    const step: Step = { ...v.step, id: 'restore', action: 'deploy', title: `Put the database back to ${when}`, dependsOn: [], spec: { name: String(v.app.spec['name']), region: 'global', database: v.have.result.nativeId, at: at.toISOString() } };
    const body: PlanBody = {
      ...plan, app: null, steps: [step], choices: {}, settings: this.settings(input.projectId, input.environment),
      risks: [`Everything that was written to the database after ${when} goes away. You can come back to the data of now for ${v.days} days: choose ${now}.`, 'Visitors can see errors while this runs.',
        'The app itself stays the version that is online now. If it needs a table that came later, deploy it again afterwards.', 'Files in the storage stay as they are.'],
      needsApproval: [`Put the database of ${plan.projectName} back to ${when}`],
    };
    return this.#savePlan(body, v.last.blueprintId, v.last.version, this.#now());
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
      const isRestore = plan.body.steps[0]?.id === 'restore';
      const app = results.get('compute');
      // With a balancer both copies have to answer by themselves too: one that is down would hide behind the other.
      const urls = isRestore ? [this.#latestDeployment(first.project_id, plan.body.environment)?.url] : [app?.url, ...(results.has('second') ? [results.get('second')!.url] : []), ...(results.has('balancer') ? [results.get('balancer')!.url] : [])];
      if (this.#row(id).state !== 'VERIFYING') store.moveOperation(id, this.#row(id).state, 'VERIFYING');
      const host = this.#adapter(plan.body.steps.find((s) => s.id === 'compute' || s.id === 'restore')!.provider);
      const standIn = host.isMock ? host.compute?.standInProbe : undefined;
      for (const url of urls) {
        const health = url ? await (standIn ? standIn(url) : this.#o.probe(url, signal)) : { ok: false, note: 'The app has no address.' };
        if (signal.aborted) return;
        if (!health.ok) throw new SkyrigError('DEPLOYMENT_FAILED', isRestore ? `The data is back, but the app does not answer well: ${health.note}` : `The app was placed, but it does not answer well: ${health.note}`, { retryable: true });
      }
      store.tx(() => {
        if (!isRestore) this.#db.prepare('INSERT INTO deployments VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(), first.project_id, id, plan.body.environment, urls.at(-1)!, app!.revision ?? null, JSON.stringify(plan.body.source), 'healthy', this.#now().toISOString());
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
    const a = this.#adapter(step.provider);
    if (step.action === 'reuse') {
      const { wanted, ...have } = step.spec as unknown as Result & { wanted?: BackupSpec };
      if (step.id === 'vault' && wanted) await need(a, 'backup').adjust(await this.#context(step.accountId, signal), have.nativeId, wanted);
      return have;
    }
    const ctx = await this.#context(step.accountId, signal);
    const secretsOf = async (...ids: Step['id'][]) => {
      const all: Record<string, string> = {};
      for (const id of ids) { const ref = results.get(id)?.credentialRef; if (ref) Object.assign(all, JSON.parse(await this.#o.vault.get(ref))); }
      for (const v of Object.values(all)) this.#o.redactor.learn(v);
      return all;
    };
    if (step.id === 'compute' || step.id === 'second') {
      const { app, source: from } = plan;
      const s = step.spec as unknown as ComputeSpec & { singlePage?: boolean; workers?: boolean };
      if (!('image' in from) && !app) throw new SkyrigError('INVALID_CONFIGURATION', 'This plan has no app in it.');
      if (s.singlePage !== undefined) {
        const d = await need(a, 'compute').deploy(ctx, { ...s, env: {}, secretEnv: {}, site: { files: () => siteFiles(app!.directory, app!.digest), singlePage: s.singlePage } });
        return { kind: d.resource.kind, nativeId: d.resource.nativeId, url: d.url, revision: d.revision };
      }
      if (s.workers) {
        const { database: db, storage: files, migrations, ...parts } = workerParts(app!.directory, app!.digest);
        const [d1, r2] = [results.get('database')?.nativeId, results.get('storage')?.nativeId];
        const d = await need(a, 'compute').deploy(ctx, { ...s, env: { APP_ENV: plan.environment }, secretEnv: await this.#ownSettings(plan), worker: {
          ...parts, database: d1 ? { binding: db ?? 'DB', id: d1, migrations } : null, storage: r2 ? { binding: files ?? 'FILES', bucket: r2 } : null,
        } });
        return { kind: d.resource.kind, nativeId: d.resource.nativeId, url: d.url, revision: d.revision };
      }
      // What Skyrig made comes last, so a pasted DB_HOST of the own computer never wins over the real one. The keys of the backup are not for the app.
      const made = await secretsOf('database', 'storage');
      const secretEnv = { ...startSettings(app?.runtime, app?.framework), ...await this.#ownSettings(plan), ...made, ...connectionFor(app?.runtime, app?.framework, made) };
      for (const v of Object.values(secretEnv)) this.#o.redactor.learn(v);
      const front = plan.steps.find((x) => x.id === 'balancer');
      const env: Record<string, string> = { APP_ENV: plan.environment };
      if (front && !secretEnv['APP_URL']) env['APP_URL'] = await need(this.#adapter(front.provider), 'balancer').address(await this.#context(front.accountId, signal), String(front.spec['name']));
      const built = step.id === 'second' ? results.get('compute')?.image : undefined;
      const source = built ? { image: built } : 'image' in from ? { image: from.image } : { source: { digest: app!.digest, hasDockerfile: app!.hasDockerfile, pack: async () => pack(app!.directory, app!.digest) } };
      const d = await need(a, 'compute').deploy(ctx, { ...s, ...source, env, secretEnv });
      return { kind: d.resource.kind, nativeId: d.resource.nativeId, url: d.url, revision: d.revision, ...(d.image ? { image: d.image } : {}) };
    }
    if (step.id === 'balancer') {
      const origins = (['compute', 'second'] as const).map((x) => results.get(x)!.url!);
      const d = await need(a, 'balancer').deploy(ctx, { name: String(step.spec['name']), origins, mode: step.spec['mode'] as 'spread' | 'failover' });
      return { kind: d.resource.kind, nativeId: d.resource.nativeId, url: d.url, revision: d.revision };
    }
    if (step.id === 'backup') {
      const jobs = need(a, 'jobs');
      const { name, region, every, secretsOf: app } = step.spec as { name: string; region: string; every: BackupRhythm; secretsOf: string };
      const all = await secretsOf('database', 'storage', 'vault');
      const job = await jobs.put(ctx, { name, region, source: { ...packTexts(BACKUP_IMAGE), hasDockerfile: true }, env: {}, secretEnv: all, secretsOf: app, sharedSecrets: SHARED, schedule: schedule(every, name) });
      await jobs.run(ctx, job.nativeId, { MODE: 'backup' });
      return { kind: job.kind, nativeId: job.nativeId };
    }
    if (step.id === 'restore' && step.spec['at'] !== undefined) {
      const rewind = need(a, 'database').rewind;
      if (!rewind) throw new SkyrigError('CAPABILITY_UNSUPPORTED', `${a.name} cannot go back in time.`, { provider: a.id });
      await rewind.to(ctx, String(step.spec['database']), String(step.spec['at']));
      return { kind: 'restore', nativeId: String(step.spec['database']) };
    }
    if (step.id === 'restore') {
      const last = this.#db.prepare("SELECT s.result FROM operation_steps s JOIN operations o ON o.id = s.operation_id JOIN plans p ON p.id = o.plan_id WHERE o.project_id = ? AND json_extract(p.body, '$.environment') = ? AND s.step_id = 'backup' AND s.state = 'done' ORDER BY o.created_at DESC LIMIT 1").get(plan.projectId, plan.environment) as { result: string } | undefined;
      if (!last) throw new SkyrigError('RESOURCE_NOT_FOUND', 'This app has no backup.');
      const job = JSON.parse(last.result) as Result;
      await need(a, 'jobs').run(ctx, job.nativeId, { MODE: 'restore', BACKUP: String(step.spec['backup']) });
      return { kind: 'restore', nativeId: job.nativeId };
    }
    const service = need(a, step.id === 'vault' ? 'backup' : step.id);
    const found: FoundResource | null = await service.find(ctx, step.spec as never);
    if (found && !startedBefore) throw new SkyrigError('RESOURCE_CONFLICT', `${a.name} already has something called ${found.name}. Skyrig does not touch it.`, { provider: a.id });
    const made: Created = found
      ? { resource: found, secrets: step.spec['bound'] === true ? {} : await service.credentials(ctx, found.nativeId) }
      : await service.create(ctx, step.spec as never);
    const secrets = step.id === 'vault' ? { ...made.secrets, BACKUP_RECOVERY_KEY: randomBytes(30).toString('base64url') } : made.secrets;
    const out: Result = { kind: made.resource.kind, nativeId: made.resource.nativeId };
    if (Object.keys(secrets).length > 0) {
      for (const v of Object.values(secrets)) this.#o.redactor.learn(v);
      out.credentialRef = newRef(step.id);
      await this.#o.vault.put(out.credentialRef, JSON.stringify(secrets));
    }
    return out;
  }
  #mark(op: string, step: string, state: string, result?: Result): void {
    this.#db.prepare('UPDATE operation_steps SET state = ?, result = ?, updated_at = ? WHERE operation_id = ? AND step_id = ?')
      .run(state, result ? JSON.stringify(result) : null, this.#now().toISOString(), op, step);
  }
  #remember(plan: PlanBody, step: Step, r: Result): void {
    if (step.action === 'reuse' || step.id === 'restore') return;
    this.#db.prepare(`INSERT INTO provider_resources (id, account_id, project_id, kind, native_id, name, region, created_by_skyrig, metadata, seen_at) VALUES (?,?,?,?,?,?,?,1,?,?)
      ON CONFLICT (account_id, kind, native_id) DO UPDATE SET metadata = excluded.metadata, seen_at = excluded.seen_at, missing_since = NULL`)
      .run(randomUUID(), step.accountId, plan.projectId, r.kind, r.nativeId, step.id === 'vault' ? String(step.spec['name']).replace(/-backup$/, '') : String(step.spec['name']), String(step.spec['region']), JSON.stringify({ step: step.id, result: r }), this.#now().toISOString());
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
/** Values that the app has too. The backup work reads them from the same secrets. */
const SHARED = ['DB_PASSWORD', 'AWS_SECRET_ACCESS_KEY'] as const;
/** At a quiet hour of the region, and not all apps in the same minute. */
export function schedule(every: BackupRhythm, name: string): string {
  const minute = createHash('sha256').update(name).digest()[0]! % 60;
  return { '6-hours': `${minute} */6 * * *`, day: `${minute} 3 * * *`, week: `${minute} 3 * * 0` }[every];
}
const REGION_NAMES: Record<string, string> = { singapore: 'Singapore', jakarta: 'Jakarta', tokyo: 'Tokyo', osaka: 'Osaka', 'us-east': 'South Carolina', 'us-west': 'Oregon', 'us-central': 'Iowa', europe: 'Belgium', netherlands: 'the Netherlands' };
const regionName = (r: string): string => REGION_NAMES[r] ?? r;
const CHANGED = 'The settings of the app were changed after this plan was made. Please make a new one.';
const owner = (a: Actor) => { if (a.role !== 'owner') throw new SkyrigError('PERMISSION_DENIED', 'Only the owner may do this.'); };
const writer = (a: Actor) => { if (a.role === 'reader') throw new SkyrigError('PERMISSION_DENIED', 'This key may only read.'); };
