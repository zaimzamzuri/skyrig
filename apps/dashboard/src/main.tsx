import { StrictMode, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError, api, useApi, type Choice, type Deployment, type Meter, type Operation, type Plan, type Preset, type Project, type Provider, type Stack } from './api.ts';
import './style.css';

const ENDED = ['SUCCEEDED', 'FAILED', 'CANCELLED', 'PARTIAL_FAILURE'];
const STATE: Record<string, [string, string]> = {
  QUEUED: ['Waiting', ''], RUNNING: ['Working', 'load'], WAITING_PROVIDER: ['Waiting for the cloud', 'load'], VERIFYING: ['Checking the app', 'load'], SUCCEEDED: ['Online and checked', 'good'],
  FAILED: ['Failed', 'bad'], PARTIAL_FAILURE: ['Stopped part way', 'bad'], CANCEL_REQUESTED: ['Stopping', 'warn'], CANCELLED: ['Cancelled', ''],
};
const FREE: Record<string, [string, string]> = { 'hard-limited-free': ['Stops at its free limit', 'good'], 'recurring-free-with-overage': ['Free amount, then billed', 'warn'] };
const Tag = ({ of, map }: { of: string; map: Record<string, [string, string]> }) => { const [t, c] = map[of] ?? [of, '']; return <span className={`tag ${c}`}>{t}</span>; };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const Problem = ({ of: e }: { of: ApiError | undefined }) => {
  if (!e) return null;
  const more = [...((e.details['issues'] ?? []) as { path: string; message: string }[]).map((i) => `${i.path}: ${i.message}`), ...((e.details['rejected'] ?? []) as { provider: string; reason: string }[]).map((r) => `${r.provider}: ${r.reason}`)];
  return <div className="note bad" role="alert"><p>{e.message}</p>{more.length > 0 && <ul>{more.map((m) => <li key={m}>{m}</li>)}</ul>}</div>;
};
function useAct() {
  const [busy, setBusy] = useState(false); const [error, setError] = useState<ApiError>();
  return { busy, error, act: async (work: () => Promise<unknown>) => { setBusy(true); setError(undefined); try { await work(); } catch (e) { setError(e instanceof ApiError ? e : new ApiError('INTERNAL_ERROR', 'Something went wrong in this window.')); } finally { setBusy(false); } } };
}
const Head = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => <header className="head"><div><h1>{title}</h1>{text && <p>{text}</p>}</div>{children && <div className="row">{children}</div>}</header>;
const go = (to: string) => { location.hash = to; };

/** The app hangs from the clouds that carry it. A dashed line is something that is not there yet. */
function Rig({ title, note, points, empty, children }: { title: string; note: string; points: { label: string; small: string; real: boolean }[]; empty?: boolean; children?: ReactNode }) {
  const x = (i: number) => 360 + (i - (points.length - 1) / 2) * 210;
  return <figure className="rig" style={{ margin: 0 }}>
    <svg viewBox="0 0 720 250" role="img" aria-label={`${title}: ${points.map((p) => `${p.small} at ${p.label}`).join(', ')}`}>
      <path className="beam" d="M60 64H660" />
      {points.map((p, i) => <g key={p.small}><path className={`rope ${p.real ? '' : 'slack'}`} d={`M${x(i)} 64L360 172`} /><circle className="pin" cx={x(i)} cy="64" r="6" /><text x={x(i)} y="26">{p.label}</text><text className="small" x={x(i)} y="45">{p.small}</text></g>)}
      <rect className={`crate ${empty ? 'empty' : ''}`} x="270" y="172" width="180" height="52" rx="4" /><text className={empty ? '' : 'oncrate'} x="360" y="203">{title}</text>
    </svg>
    <figcaption><span className="soft wrap">{note}</span>{children}</figcaption>
  </figure>;
}

function Overview() {
  const providers = useApi<Provider[]>('/providers'); const stacks = useApi<Stack[]>('/blueprints'); const apps = useApi<Deployment[]>('/deployments', 10_000);
  const projects = useApi<Project[]>('/projects'); const ops = useApi<Operation[]>('/operations', 5000);
  if (!providers.data || !stacks.data || !apps.data || !projects.data || !ops.data) return <Problem of={providers.error ?? stacks.error ?? apps.error} />;
  const linked = providers.data.filter((p) => p.accounts.some((a) => a.status === 'connected'));
  const newest = [...new Map([...apps.data].reverse().map((a) => [`${a.projectId}/${a.environment}`, a])).values()].reverse();
  const nameOf = (id: string) => projects.data?.find((p) => p.id === id)?.name ?? 'app';
  const todo = stacks.data.length === 0 ? ['Set up Skyrig', '/setup'] : linked.length === 0 ? ['Connect your first cloud account', '/clouds'] : ['Deploy an app', '/deploy'];
  return <>
    <Head title="Overview" text={linked.length === 0 ? 'Skyrig runs on this computer. Your apps run on your own cloud accounts and stay online when this computer is off.' : ''}><a className="button go" href={`#${todo[1]}`}>{todo[0]}</a></Head>
    {newest.length === 0 && <Rig title="Your app" empty note="Nothing is deployed yet. This is how it will hang together." points={[{ label: 'TiDB Cloud', small: 'Database', real: false }, { label: 'Google Cloud Run', small: 'App', real: false }, { label: 'Cloudflare R2', small: 'Files', real: false }]} />}
    {newest.map((a) => <AppRig key={a.id} app={a} name={nameOf(a.projectId)} providers={providers.data!} />)}
    {ops.data.length > 0 && <section className="panel"><h2>Latest work</h2><ul className="list">{ops.data.slice(0, 5).map((o) => <li key={o.id}><a href={`#/operations/${o.id}`}>{nameOf(o.projectId)}, {when(o.createdAt)}</a><Tag of={o.state} map={STATE} /></li>)}</ul></section>}
  </>;
}
function AppRig({ app, name, providers }: { app: Deployment; name: string; providers: Provider[] }) {
  const op = useApi<Operation>(`/operations/${app.operationId}`); const plan = useApi<Plan>(op.data ? `/plans/${op.data.planId}` : `/operations/${app.operationId}`);
  const steps = (op.data && plan.data?.body?.steps) || [];
  const WORD: Record<string, string> = { database: 'Database', storage: 'Files', compute: 'App' };
  return <Rig title={name} note={`${app.environment}, deployed ${when(app.createdAt)}`} points={steps.map((s) => ({ label: s.isMock ? 'Stand-in' : providers.find((p) => p.id === s.provider)?.name ?? s.provider, small: WORD[s.id] ?? s.id, real: true }))}>
    <span className="row"><a className="button" href={`#/apps/${app.id}`}>Versions and logs</a>{steps.some((s) => s.isMock) ? <span className="tag warn">Stand-in, not real</span> : <a className="button" href={app.url} target="_blank" rel="noreferrer">Open the app</a>}</span>
  </Rig>;
}

function AppSettings({ projectId, environment }: { projectId: string; environment: string }) {
  const path = `/projects/${projectId}/settings`; const now = useApi<{ names: string[] }>(`${path}?environment=${encodeURIComponent(environment)}`); const [text, setText] = useState(''); const [skipped, setSkipped] = useState<string[]>([]); const { busy, error, act } = useAct();
  const send = (body: object) => act(async () => { setSkipped((await api<{ skipped: string[] }>(path, { environment, ...body })).skipped); setText(''); now.reload(); });
  return <section className="panel"><h2>Settings of the app</h2><p className="soft">For what the app needs itself, like APP_KEY. The address and password of the database and storage are added by Skyrig. Values cannot be read back, and changes count from the next deployment.</p>
    {now.data && now.data.names.length > 0 && <ul className="list">{now.data.names.map((n) => <li key={n}><code className="wrap">{n}</code><button disabled={busy} onClick={() => { if (confirm(`Remove ${n}?`)) void send({ remove: [n] }); }}>Remove</button></li>)}</ul>}
    <form className="form" onSubmit={(e) => { e.preventDefault(); void send({ text }); }}><label>Add or replace<textarea style={{ minHeight: 100 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="APP_KEY=…" spellCheck={false} autoComplete="off" required /><small>One in each line, like in a .env file.</small></label><Problem of={error ?? now.error} />{skipped.length > 0 && <div className="note">Left out, because the server sets them itself: {skipped.join(', ')}</div>}<div><button disabled={busy}>Save the settings</button></div></form></section>;
}
function AppPage({ id }: { id: string }) {
  const apps = useApi<Deployment[]>('/deployments'); const logs = useApi<{ at: string; text: string }[]>(`/deployments/${id}/logs`); const { busy, error, act } = useAct();
  const app = apps.data?.find((a) => a.id === id);
  if (!app) return <Problem of={apps.error} />;
  const all = apps.data!.filter((a) => a.projectId === app.projectId && a.environment === app.environment);
  return <><Head title="Versions and logs" text={`${app.environment}: ${app.url}`} /><Problem of={error} />
    <section className="panel"><h2>Versions</h2><p className="soft">Going back changes the app only. The database stays as it is now.</p><ul className="list">{all.map((a, i) => <li key={a.id}><span className="wrap">{when(a.createdAt)} <span className="soft">{a.revision}</span></span>{i === 0 ? <span className={`tag ${a.health === 'healthy' ? 'good' : 'bad'}`}>{a.health === 'healthy' ? 'Online now' : 'Online, with problems'}</span> : a.revision !== all[0]!.revision && <button disabled={busy} onClick={() => { if (confirm('Send visitors back to this version?')) void act(async () => { try { await api(`/deployments/${a.id}/rollback`, {}); } finally { apps.reload(); } }); }}>Go back to this one</button>}</li>)}</ul></section>
    <AppSettings projectId={app.projectId} environment={app.environment} />
    <section className="panel"><div className="row between"><h2>Latest lines</h2><button onClick={logs.reload}>Look again</button></div><Problem of={logs.error} />{logs.data && <pre>{logs.data.map((l) => `${l.at}  ${l.text}`).join('\n') || 'The app wrote nothing yet.'}</pre>}</section></>;
}

function Setup() {
  const [f, set] = useState({ runtime: 'php', database: 'mysql', files: 'no', region: 'singapore', costMode: 'free-tier-optimized', name: 'my-stack' }); const { busy, error, act } = useAct();
  const Pick = ({ k, title, of }: { k: keyof typeof f; title: string; of: [string, string, string?][] }) => <fieldset className="panel"><legend>{title}</legend><div className="cards tight">{of.map(([v, t, about]) => <label key={v} className="pick"><input type="radio" name={k} value={v} checked={f[k] === v} onChange={() => set({ ...f, [k]: v })} /><span>{t}{about && <small>{about}</small>}</span></label>)}</div></fieldset>;
  const save = (e: FormEvent) => { e.preventDefault(); void act(async () => {
    const spec = { policies: { costMode: f.costMode }, region: { preferred: f.region }, compute: { runtime: f.runtime, preferredProviders: ['google-cloud-run'] },
      ...(f.database === 'none' ? {} : { database: { engine: f.database, preferredProviders: [f.database === 'mysql' ? 'tidb-cloud' : 'neon'] } }), ...(f.files === 'yes' ? { storage: { preferredProviders: ['cloudflare-r2'] } } : {}) };
    const r = await api<{ id: string }>('/blueprints', { manifest: JSON.stringify({ apiVersion: 'skyrig/v1', kind: 'StackBlueprint', metadata: { name: f.name, version: 1 }, spec }) });
    await api(`/blueprints/${r.id}/default`, {}); go('/clouds');
  }); };
  return <><Head title="Set up Skyrig" text="Six short questions. The answers become your favourite stack, and you can change it at any time. Nothing is created in a cloud." /><form className="stack" onSubmit={save}>
    {Pick({ k: 'runtime', title: 'What do you build with?', of: [['php', 'PHP'], ['node', 'Node.js'], ['python', 'Python'], ['go', 'Go'], ['docker', 'A container']] })}
    {Pick({ k: 'database', title: 'Which database?', of: [['mysql', 'MySQL', 'TiDB Cloud'], ['postgresql', 'PostgreSQL', 'Neon'], ['none', 'None']] })}
    {Pick({ k: 'files', title: 'Does the app keep files, like uploaded pictures?', of: [['no', 'No'], ['yes', 'Yes', 'Cloudflare R2. It needs a payment method.']] })}
    {Pick({ k: 'region', title: 'Where are your visitors?', of: [['singapore', 'Southeast Asia', 'Singapore'], ['us-east', 'America, east'], ['us-west', 'America, west'], ['europe', 'Europe']] })}
    {Pick({ k: 'costMode', title: 'How careful with money?', of: [['free-tier-optimized', 'Stay in the free amounts', 'The provider can bill what goes above them. You see that before you approve.'], ['strict-zero', 'Never anything that can bill', 'Skyrig refuses every such service. Today that includes the only app server it knows, so it can plan no whole app this way.']] })}
    <section className="panel"><label>Name of the stack<input value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} required pattern="[a-z0-9][a-z0-9\-]{0,62}" title="Small letters, digits and hyphens" /></label><Problem of={error} /><div><button className="go" disabled={busy}>Save and choose clouds</button></div></section></form></>;
}

function Clouds() {
  const { data, error, reload } = useApi<Provider[]>('/providers'); const stacks = useApi<Stack[]>('/blueprints');
  const mine = stacks.data?.find((s) => s.isDefault); const spec = mine?.manifest.spec;
  const wanted = [spec?.compute, spec?.database, spec?.storage].flatMap((x) => x?.preferredProviders?.[0] ?? []);
  const missing = wanted.filter((w) => data?.some((p) => p.id === w && !p.accounts.some((a) => a.status === 'connected')));
  return <><Head title="Clouds" text="Connect accounts that you own. Keys go into the key store of this computer, and no program can read them back from Skyrig." /><Problem of={error} />{mine && missing.length > 0 && <div className="note">Your favourite stack, {mine.name}, still needs: {missing.map((m) => data?.find((p) => p.id === m)?.name ?? m).join(', ')}.</div>}{mine && data && missing.length === 0 && <div className="note good">Everything your favourite stack needs is connected. <a href="#/deploy">Deploy an app</a></div>}<div className="cards">{data?.map((p) => <Cloud key={p.id} p={p} reload={reload} />)}</div></>;
}
function Cloud({ p, reload }: { p: Provider; reload: () => void }) {
  const [open, setOpen] = useState(false); const [secret, setSecret] = useState(''); const { busy, error, act } = useAct();
  const live = p.accounts.filter((a) => a.status === 'connected');
  const connect = (e: FormEvent) => { e.preventDefault(); void act(async () => { await api('/providers/connect', { provider: p.id, secret: secret.trim() }); setSecret(''); setOpen(false); reload(); }); };
  return <section className="panel" aria-label={p.name}>
    <div className="row between"><h2>{p.name}</h2>{p.isMock ? <span className="tag warn">Not real</span> : live.length > 0 && <span className="tag good">Connected</span>}</div>
    {p.capabilities.map((c) => <div key={c.service} className="row"><Tag of={c.classification} map={FREE} />{c.needsBilling && <span className="tag warn">Needs a payment method</span>}<span className="soft">{[...(c.engines ?? []), ...(c.runtimes ?? []), ...(c.kind === 'storage' ? ['files'] : [])].join(', ')}</span></div>)}
    {p.capabilities.some((c) => c.hiddenCosts.length > 0) && <ul className="soft">{p.capabilities.flatMap((c) => c.hiddenCosts).map((h) => <li key={h}>{h}</li>)}</ul>}
    {live.length > 0 && <ul className="list">{live.map((a) => <li key={a.id}><span className="wrap">{a.label}</span><span className="row"><button disabled={busy} onClick={() => void act(async () => { await api(`/providers/${a.id}/refresh`, {}); reload(); })}>Look again</button><button className="quiet" disabled={busy} onClick={() => { if (confirm(`Forget the key of ${a.label}? Nothing in the cloud is deleted.`)) void act(async () => { await api(`/providers/${a.id}/disconnect`, {}); reload(); }); }}>Disconnect</button></span></li>)}</ul>}
    {open ? <form className="form" onSubmit={connect}><p className="soft">{p.keyHelp.text}{p.keyHelp.url.startsWith('https://') && <> <a href={p.keyHelp.url} target="_blank" rel="noreferrer">How to make one</a></>}</p>
      <label>Key{p.id === 'google-cloud-run' ? <textarea value={secret} onChange={(e) => setSecret(e.target.value)} spellCheck={false} autoComplete="off" style={{ minHeight: 120 }} required /> : <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" required />}</label>
      <div className="row"><button className="go" disabled={busy}>{busy ? 'Checking the key…' : 'Connect'}</button><button type="button" className="quiet" onClick={() => { setOpen(false); setSecret(''); }}>Cancel</button></div></form>
      : <div><button className={live.length > 0 ? '' : 'go'} onClick={() => setOpen(true)}>{live.length > 0 ? 'Connect another account' : 'Connect'}</button></div>}
    <Problem of={error} />
  </section>;
}

function Stacks() {
  const saved = useApi<Stack[]>('/blueprints'); const presets = useApi<Preset[]>('/presets'); const [text, setText] = useState<string>(); const { busy, error, act } = useAct();
  const save = (manifest: string) => act(async () => { await api('/blueprints', { manifest }); setText(undefined); saved.reload(); });
  if (text !== undefined) return <><Head title="Edit the stack" text="A name that exists already gets a new version, and a new name makes a copy. This text holds no secrets, so you can share it. Apps that are online do not change." /><form className="form" style={{ maxWidth: 760 }} onSubmit={(e) => { e.preventDefault(); void save(text); }}><label>Stack, written in YAML<textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} /></label><Problem of={error} /><div className="row"><button className="go" disabled={busy}>Save the stack</button><button type="button" className="quiet" onClick={() => setText(undefined)}>Cancel</button></div></form></>;
  return <><Head title="Stacks" text="A stack says which kind of database, storage and server an app gets. It never holds a password."><a className="button" href="#/setup">Answer questions instead</a></Head><Problem of={error ?? saved.error} />
    {saved.data && saved.data.length > 0 && <section className="panel"><h2>Yours</h2><ul className="list">{saved.data.map((s) => <li key={s.id}><span><strong>{s.name}</strong> {s.isDefault && <span className="tag good">Favourite</span>} <span className="soft">version {s.version}: {[s.manifest.spec.compute.runtime, s.manifest.spec.database?.engine, s.manifest.spec.storage ? 'files' : undefined].filter(Boolean).join(', ')}</span></span><span className="row">{!s.isDefault && <button disabled={busy} onClick={() => void act(async () => { await api(`/blueprints/${s.id}/default`, {}); saved.reload(); })}>Make it my favourite</button>}<button onClick={() => setText(JSON.stringify(s.manifest, null, 2))}>Edit or copy</button><a className="button" href="#/deploy">Deploy</a></span></li>)}</ul></section>}
    <section className="cards">{presets.data?.map((p) => <article className="panel" key={p.id}><h2>{p.title}</h2><p className="soft">{p.about}</p><div className="row"><button className="go" disabled={busy} onClick={() => void save(p.manifest)}>Save this stack</button><button disabled={busy} onClick={() => setText(p.manifest)}>Change it first</button></div></article>)}</section></>;
}

function Deploy() {
  const stacks = useApi<Stack[]>('/blueprints'); const projects = useApi<Project[]>('/projects'); const { busy, error, act } = useAct();
  const [f, set] = useState({ name: '', stack: '', from: 'directory', place: '', environment: 'production', settings: '' });
  const on = (k: keyof typeof f) => (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value });
  if (!stacks.data || !projects.data) return <Problem of={stacks.error ?? projects.error} />;
  if (stacks.data.length === 0) return <><Head title="Deploy an app" text="Choose a stack first. It says what the app needs." /><div className="row"><a className="button go" href="#/setup">Answer six questions</a><a className="button" href="#/stacks">See ready-made ones</a></div></>;
  const submit = (e: FormEvent) => { e.preventDefault(); void act(async () => {
    const projectId = projects.data!.find((p) => p.name === f.name)?.id ?? (await api<{ id: string }>('/projects', { name: f.name })).id;
    projects.reload();
    if (f.settings.trim()) { await api(`/projects/${projectId}/settings`, { environment: f.environment, text: f.settings }); set((x) => ({ ...x, settings: '' })); }
    const plan = await api<Plan>('/plans', { projectId, blueprintId: f.stack || (stacks.data!.find((s) => s.isDefault) ?? stacks.data![0])!.id, environment: f.environment, source: { [f.from]: f.place.trim() } });
    go(`/plans/${plan.id}`);
  }); };
  return <><Head title="Deploy an app" text="First you see the plan. Nothing is created before you approve it." /><form className="form panel" onSubmit={submit}>
    <label>Name<input value={f.name} onChange={on('name')} list="projects" placeholder="my-shop" required pattern="[a-z][a-z0-9\-]{0,23}" title="Small letters, digits and hyphens, at most 24" /><datalist id="projects">{projects.data.map((p) => <option key={p.id} value={p.name} />)}</datalist></label>
    <label>Stack<select value={f.stack || (stacks.data.find((s) => s.isDefault) ?? stacks.data[0])!.id} onChange={on('stack')}>{stacks.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label>The app is<select value={f.from} onChange={on('from')}><option value="directory">a folder on this computer</option><option value="image">a ready container image</option></select></label>
    <label>{f.from === 'directory' ? 'Full path of the folder' : 'Image'}<input value={f.place} onChange={on('place')} placeholder={f.from === 'directory' ? 'C:\\projects\\my-shop' : 'registry.example/my-shop:1.0'} required />{f.from === 'directory' && <small>Files with secrets, like .env, are never uploaded.</small>}</label>
    <label>Environment<input value={f.environment} onChange={on('environment')} required pattern="[a-z][a-z0-9\-]{0,11}" /></label>
    <details><summary>Settings of the app</summary><label style={{ marginTop: 10 }}>One in each line, like in a .env file<textarea style={{ minHeight: 120 }} value={f.settings} onChange={on('settings')} placeholder="APP_KEY=…" spellCheck={false} autoComplete="off" /><small>They go into the key store of this computer. Skyrig adds the database and storage by itself.</small></label></details>
    <Problem of={error} /><div><button className="go" disabled={busy}>{busy ? 'Working out the plan…' : 'Show the plan'}</button></div></form></>;
}
function Why({ c, nameOf }: { c: Choice; nameOf: (id: string) => string }) { return <details><summary>Why {nameOf(c.provider)}?</summary><ul className="soft">{c.reasons.map((r) => <li key={r}>{r}</li>)}{c.rejected.map((r) => <li key={r.provider + r.reason}>Not {nameOf(r.provider)}: {r.reason}</li>)}</ul></details>; }
function PlanPage({ id }: { id: string }) {
  const { data: p, error } = useApi<Plan>(`/plans/${id}`); const providers = useApi<Provider[]>('/providers'); const { busy, error: failed, act } = useAct();
  if (!p) return <Problem of={error} />;
  const nameOf = (id: string) => providers.data?.find((x) => x.id === id)?.name ?? id;
  const old = Date.parse(p.expiresAt) < Date.now();
  return <><Head title={`Plan for ${p.body.projectName}`} text={`${p.body.environment}, valid until ${when(p.expiresAt)}`} />
    {p.body.usesMock && <div className="note">This plan uses the stand-in cloud. Nothing real will be created.</div>}
    <section className="panel"><h2>What will happen</h2><ol className="steps">{p.body.steps.map((s, i) => <li key={s.id}><span className="n">{i + 1}</span><div>{s.title}{p.body.choices[s.id] && <Why c={p.body.choices[s.id]!} nameOf={nameOf} />}</div><span className="tag">{s.action === 'reuse' ? 'exists' : s.action === 'deploy' ? 'app' : 'new'}</span></li>)}</ol>
      <p className="soft wrap">App: {p.body.source.directory ?? p.body.source.image}{p.body.app && `, ${p.body.app.files} files, ${(p.body.app.bytes / 1048576).toFixed(1)} MB`}</p>
      {p.body.settings.names.length > 0 && <p className="soft wrap">Settings: {p.body.settings.names.join(', ')}</p>}
      {p.body.app && p.body.app.leftOut.length > 0 && <p className="soft wrap">Stays on this computer: {p.body.app.leftOut.join(', ')}</p>}</section>
    <section className="panel"><div className="row"><h2>Cost</h2>{p.body.costUSD === 0 ? <span className="tag good">Cannot bill</span> : <span className="tag warn">Can bill above the free amount</span>}</div><p>{p.body.costNote}</p>{p.body.risks.length > 0 && <ul className="note">{p.body.risks.map((r) => <li key={r}>{r}</li>)}</ul>}</section>
    <section className="panel"><h2>You approve</h2><ul>{p.body.needsApproval.map((n) => <li key={n}>{n}</li>)}</ul><Problem of={failed} />
      <div className="row"><button className="go" disabled={busy || old} onClick={() => void act(async () => { await api(`/plans/${id}/approve`, { hash: p.hash }); const r = await api<{ operationId: string }>(`/plans/${id}/apply`, {}, { 'idempotency-key': `window-${id}` }); go(`/operations/${r.operationId}`); })}>Approve and deploy</button>
        <button disabled={busy || old} onClick={() => void act(async () => { await api(`/plans/${id}/approve`, { hash: p.hash }); go('/work'); })}>Approve only, my agent goes on</button></div>{old && <p className="soft">This plan is too old. Please make a new one.</p>}</section></>;
}
function OperationPage({ id }: { id: string }) {
  const [end, setEnd] = useState(false); const { data: o, error, reload } = useApi<Operation>(`/operations/${id}`, end ? 0 : 1000); const { busy, error: failed, act } = useAct();
  useEffect(() => { if (o) setEnd(ENDED.includes(o.state)); }, [o]);
  if (!o) return <Problem of={error} />;
  const WORD: Record<string, string> = { database: 'Database', storage: 'Files', compute: 'App' };
  return <><Head title="Deployment" text={when(o.createdAt)}>{!end && <button disabled={busy} onClick={() => void act(async () => { await api(`/operations/${id}/cancel`, {}); reload(); })}>Stop after this step</button>}</Head>
    <section className="panel" aria-live="polite"><div className="row between"><h2>{o.deployment ? <a className="wrap" href={o.deployment.url} target="_blank" rel="noreferrer">{o.deployment.url}</a> : 'Steps'}</h2><Tag of={o.state} map={STATE} /></div>
      <ol className="steps">{o.steps.map((s, i) => <li key={s.id} className={s.state}><span className="n">{i + 1}</span><span>{WORD[s.id] ?? s.id}</span><span className="soft">{s.state === 'done' ? 'Done' : s.state === 'started' ? (end ? 'Did not finish' : 'Working') : 'Not started'}</span></li>)}</ol></section>
    {o.error && <div className="note bad" role="alert">{o.error.message} What was made so far is kept.</div>}<Problem of={failed} />
    {(o.state === 'FAILED' || o.state === 'PARTIAL_FAILURE') && <div><button className="go" disabled={busy} onClick={() => void act(async () => { await api(`/operations/${id}/retry`, {}); setEnd(false); reload(); })}>Go on from here</button></div>}</>;
}
function Work() {
  const ops = useApi<Operation[]>('/operations', 3000); const projects = useApi<Project[]>('/projects');
  return <><Head title="Work" text="Every deployment, newest first." /><Problem of={ops.error} /><section className="panel">{ops.data?.length === 0 ? <p className="soft">Nothing has run yet.</p> : <ul className="list">{ops.data?.map((o) => <li key={o.id}><a href={`#/operations/${o.id}`}>{projects.data?.find((p) => p.id === o.projectId)?.name ?? 'app'}, {when(o.createdAt)}</a><Tag of={o.state} map={STATE} /></li>)}</ul>}</section></>;
}
function Limits() {
  const { data, error } = useApi<Meter[]>('/quotas', 30_000); const providers = useApi<Provider[]>('/providers');
  const nameOf = (service: string) => providers.data?.find((p) => p.capabilities.some((c) => c.service === service))?.name ?? service;
  const num = (n: number, unit: string) => (unit === 'bytes' ? `${(n / 1e9).toLocaleString(undefined, { maximumFractionDigits: 2 })} GB` : `${n.toLocaleString()} ${unit}`);
  return <><Head title="Free limits" text="What is known about your free amounts. Where a provider does not tell, Skyrig says so and does not show a zero." /><Problem of={error} />
    {data?.length === 0 && <section className="panel"><p className="soft">Nothing was measured yet. Connect a cloud and press Look again.</p></section>}
    <div className="cards">{data?.map((m) => { const used = m.observedUsage ?? m.estimatedUsage; const share = used !== null && m.limit ? used / m.limit : null; const tone = share === null ? 'unknown' : share >= .95 ? 'bad' : share >= .7 ? 'warn' : ''; return <section className="panel" key={`${m.serviceId}${m.metric}${m.resourceId ?? m.providerAccountId}`}>
      <div className="row between"><h2>{nameOf(m.serviceId)}: {m.metric}</h2><span className={`tag ${m.overageBehavior === 'billed' ? 'warn' : 'good'}`}>{m.overageBehavior === 'billed' ? 'Billed above' : 'Stops there'}</span></div>
      <div className={`gauge ${tone}`} role="img" aria-label={share === null ? 'Use is not known' : `${Math.round(share * 100)}% used`}>{share !== null && <i style={{ width: `${Math.min(100, share * 100)}%` }} />}</div>
      <p>{used === null ? 'Used: not known' : `Used: ${num(used, m.unit)}`}{m.limit !== null && ` of ${num(m.limit, m.unit)}`}</p>{m.resetAt && <p className="soft">Starts again {when(m.resetAt)}</p>}</section>; })}</div></>;
}
function Agents() {
  const config = useApi<unknown>('/mcp-config');
  const keys = useApi<{ id: string; label: string; role: string; createdAt: string; revokedAt: string | null }[]>('/keys'); const [label, setLabel] = useState(''); const [role, setRole] = useState('agent'); const [made, setMade] = useState<string>(); const { busy, error, act } = useAct();
  return <><Head title="Agents and keys" text="Coding agents can plan and deploy with Skyrig. Only you can approve, here in this window." />
    <section className="panel"><h2>Connect Claude Code, Cursor and others</h2><p className="soft">Run <code>skyrig login</code> once in a terminal, then add this to the MCP settings of your agent.</p>{config.data !== undefined && <pre>{JSON.stringify(config.data, null, 2)}</pre>}</section>
    <section className="panel"><h2>Keys for other programs</h2><form className="form" onSubmit={(e) => { e.preventDefault(); void act(async () => { setMade((await api<{ key: string }>('/keys', { label, role })).key); setLabel(''); keys.reload(); }); }}><label>Name<input value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={60} /></label><label>It may<select value={role} onChange={(e) => setRole(e.target.value)}><option value="agent">plan, and deploy what you approved</option><option value="reader">only read</option></select></label><div><button disabled={busy}>Make a key</button></div></form>
      {made && <div className="note"><p>Copy it now. It is not shown again.</p><p className="mono wrap">{made}</p></div>}<Problem of={error ?? keys.error} />
      <ul className="list">{keys.data?.map((k) => <li key={k.id}><span>{k.label} <span className="soft">{k.role === 'agent' ? 'plans and deploys' : 'reads'}, {when(k.createdAt)}</span></span>{k.revokedAt ? <span className="tag">Switched off</span> : <button disabled={busy} onClick={() => void act(async () => { await api(`/keys/${k.id}/revoke`, {}); keys.reload(); })}>Switch off</button>}</li>)}</ul></section></>;
}
function Log() {
  const { data, error } = useApi<{ seq: number; at: string; actor: string; action: string; outcome: string }[]>('/audit');
  return <><Head title="Record" text="Who did what. Nobody can change it, not even you." /><Problem of={error} /><section className="panel"><ul className="list">{data?.map((e) => <li key={e.seq}><span><strong>{e.action}</strong> <span className="soft wrap">{e.actor}</span></span><span className="soft">{when(e.at)}</span></li>)}</ul></section></>;
}

function Door({ setUp, done }: { setUp: boolean; done: () => void }) {
  const [p, setP] = useState(''); const [again, setAgain] = useState(''); const { busy, error, act } = useAct(); const differ = !setUp && again !== '' && again !== p;
  return <div className="door"><form className="panel" onSubmit={(e) => { e.preventDefault(); if (setUp || again === p) void act(async () => { await api(setUp ? '/session' : '/setup', { passphrase: p }); done(); }); }}>
    <span className="brand" style={{ padding: 0 }}><img src="/mark.svg" alt="" />Skyrig</span><h1>{setUp ? 'Welcome back' : 'Choose your passphrase'}</h1>
    {!setUp && <p className="soft">You approve plans with it. It is stored nowhere, so keep it safe and do not give it to a coding agent.</p>}
    <label>Passphrase<input type="password" value={p} onChange={(e) => setP(e.target.value)} minLength={setUp ? 1 : 10} required autoFocus autoComplete={setUp ? 'current-password' : 'new-password'} />{!setUp && <small>At least 10 characters.</small>}</label>
    {!setUp && <label>Once more<input type="password" value={again} onChange={(e) => setAgain(e.target.value)} required autoComplete="new-password" /></label>}
    {differ && <div className="note bad">The two are not the same.</div>}<Problem of={error} /><button className="go" disabled={busy || differ}>{setUp ? 'Sign in' : 'Start'}</button></form></div>;
}
const PAGES: [string, string, () => ReactNode][] = [['/', 'Overview', () => <Overview />], ['/deploy', 'Deploy', () => <Deploy />], ['/work', 'Work', () => <Work />], ['/stacks', 'Stacks', () => <Stacks />], ['/clouds', 'Clouds', () => <Clouds />], ['/limits', 'Free limits', () => <Limits />], ['/agents', 'Agents and keys', () => <Agents />], ['/record', 'Record', () => <Log />]];
function StopSwitch() {
  const h = useApi<{ paused: boolean }>('/health', 10_000); const { busy, act } = useAct(); const on = h.data?.paused === true;
  const flip = () => { if (on || confirm('Stop all changes? Running work ends after its current step. Apps that are online stay online.')) void act(async () => { await api('/pause', { on: !on }); h.reload(); }); };
  return <>{on && <div className="note bad" role="status">All changes are stopped. Apps that are online stay online.</div>}<button className={on ? 'go' : ''} disabled={busy || !h.data} onClick={flip}>{on ? 'Allow changes again' : 'Stop all changes'}</button></>;
}
function App() {
  const [path, setPath] = useState(location.hash.slice(1) || '/'); const [door, setDoor] = useState<'?' | 'new' | 'closed' | 'open'>('?'); const [failed, setFailed] = useState<ApiError>();
  const [theme, setTheme] = useState(localStorage.getItem('theme') ?? 'system');
  useEffect(() => { if (theme === 'system') delete document.documentElement.dataset['theme']; else document.documentElement.dataset['theme'] = theme; localStorage.setItem('theme', theme); }, [theme]);
  useEffect(() => {
    const on = () => { setPath(location.hash.slice(1) || '/'); scrollTo(0, 0); }; const out = () => setDoor('closed');
    addEventListener('hashchange', on); addEventListener('skyrig-signed-out', out);
    void (async () => { try { if (!(await api<{ setUp: boolean }>('/health')).setUp) return setDoor('new'); await api('/projects'); setDoor('open'); } catch (e) { if (e instanceof ApiError && e.code !== 'AUTH_REQUIRED') setFailed(e); } })();
    return () => { removeEventListener('hashchange', on); removeEventListener('skyrig-signed-out', out); };
  }, []);
  if (failed) return <div className="door"><Problem of={failed} /></div>;
  if (door === '?') return null;
  if (door !== 'open') return <Door setUp={door === 'closed'} done={() => setDoor('open')} />;
  const [, kind, id] = path.split('/');
  const page = kind === 'plans' && id ? <PlanPage key={id} id={id} /> : kind === 'operations' && id ? <OperationPage key={id} id={id} /> : kind === 'setup' ? <Setup /> : kind === 'apps' && id ? <AppPage key={id} id={id} /> : (PAGES.find(([p]) => p === path) ?? PAGES[0]!)[2]();
  const here = kind === 'apps' || kind === 'setup' ? '/' : kind === 'plans' ? '/deploy' : kind === 'operations' ? '/work' : path;
  return <div className="shell"><div className="side"><a className="brand" href="#/"><img src="/mark.svg" alt="" />Skyrig</a><nav aria-label="Main">{PAGES.map(([p, t]) => <a key={p} href={`#${p}`} aria-current={p === here ? 'page' : undefined}>{t}</a>)}</nav>
    <footer><StopSwitch /><label><small>Colours</small><select value={theme} onChange={(e) => setTheme(e.target.value)}><option value="system">Like this computer</option><option value="light">Light</option><option value="dark">Dark</option></select></label><button className="quiet" onClick={() => void api('/session/end', {}).finally(() => setDoor('closed'))}>Sign out</button></footer></div><main>{page}</main></div>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
