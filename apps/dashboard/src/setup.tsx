import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import { api, useApi, type Answers, type Database, type Framework, type Level, type Levels, type Plan, type Project, type Provider, type Stack } from './api.ts';
import { Cloud, Head, Problem, go, useAct } from './main.tsx';

/** Where somebody is in the setup. It survives closing the window, and it never holds a key or a setting. */
export interface Trip { level: number; at: number; answers: Partial<Answers>; framework?: string | undefined; practice: boolean; stackId?: string | undefined; needs?: string[] | undefined; from: string; place: string; planId?: string | undefined }
const KEY = 'skyrig-wizard';
export const wizard = {
  load: (): Trip | undefined => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Trip ?? undefined; } catch { return undefined; } },
  save: (t: Trip) => localStorage.setItem(KEY, JSON.stringify(t)),
};
export const levelOf = (s: Stack['manifest']['spec']) => (s.compute.runtime === 'static' ? 1 : s.balancer ? 5 : s.backup ? 4 : s.database || s.storage ? 3 : 2);
/** The answers that a saved stack was made from, so raising an app does not ask everything again. */
const answersOf = (s: Stack['manifest']['spec']): Partial<Answers> => ({
  ...(s.compute.runtime === 'static' ? { singlePage: s.compute.singlePage === true } : { runtime: s.compute.runtime, region: s.region.preferred, costMode: s.policies.costMode, copies: s.compute.maxInstances ?? 1 }),
  ...(s.database ? { engine: s.database.engine } : {}), files: s.storage !== undefined, ...(s.backup ? { every: s.backup.every, keepDays: s.backup.keepDays } : {}), ...(s.balancer ? { mode: s.balancer.mode } : {}),
});

const NAMES = ['Level', 'Questions', 'Clouds', 'Your app', 'Plan', 'Online'];
export function Stops({ at, back }: { at: number; back?: (to: number) => void }) {
  return <ol className="stops" aria-label="Steps of the setup">{NAMES.map((n, i) => <li key={n} className={i < at ? 'past' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>{back && i < at ? <button onClick={() => back(i)}>{n}</button> : <span>{n}</span>}</li>)}</ol>;
}
/** What hangs on the beam at each level, as a small drawing: one more load each time. */
function Load({ level }: { level: number }) {
  const boxes = [[[32, 0]], [[32, 1]], [[18, 1], [46, 0]], [[10, 1], [32, 0], [54, 2]], [[8, 1], [24.5, 1], [41, 0], [57, 2]]][level - 1]!;
  return <svg className="load" viewBox="0 0 64 56" aria-hidden="true"><path d="M3 8H61" />{level === 5 && <circle cx="16" cy="8" r="4" />}{boxes.map(([x, kind]) => <g key={x}><path className="line" d={`M${x} 8V28`} /><rect className={['plain', 'full', 'safe'][kind!]} x={x! - (level > 3 ? 6.5 : 9)} y="28" width={level > 3 ? 13 : 18} height="18" rx="2" /></g>)}</svg>;
}

type Option = [value: string | number | boolean, title: string, about?: string];
const ASK: Record<Exclude<keyof Answers, 'name'>, { title: string; of: Option[] }> = {
  singlePage: { title: 'What kind of site is it?', of: [[false, 'Normal pages', 'Each address has its own file.'], [true, 'One page that does everything', 'A built React, Vue or Svelte app with its own router.']] },
  runtime: { title: 'What is the app made with?', of: [] },
  engine: { title: 'Which database?', of: [] },
  files: { title: 'Does the app keep files, like uploaded pictures?', of: [[false, 'No'], [true, 'Yes', 'At Cloudflare R2. It needs a payment method.']] },
  region: { title: 'Where are most of your visitors?', of: [['singapore', 'Southeast Asia', 'Singapore'], ['tokyo', 'Japan and Korea', 'Tokyo'], ['us-east', 'America, east'], ['us-west', 'America, west'], ['europe', 'Europe']] },
  costMode: { title: '', of: [] },
  every: { title: 'How often should it be backed up?', of: [['day', 'Every night', 'Right for most.'], ['6-hours', 'Every 6 hours', 'For shops with many orders.'], ['week', 'Every week', 'When little changes.']] },
  keepDays: { title: 'How long should a backup stay?', of: [[14, 'Two weeks'], [30, 'A month'], [90, 'Three months']] },
  mode: { title: 'What should the balancer do?', of: [['spread', 'Share the visitors', 'Both copies work, and one takes over when the other is down.'], ['failover', 'Keep one in reserve', 'The second copy only works when the first is down.']] },
  copies: { title: 'How far may each copy grow at busy times?', of: [[1, 'One server', 'Closest to the free amount.'], [3, 'Up to 3 servers'], [10, 'Up to 10 servers', 'Costs money when many visitors stay long.']] },
};

export function Setup() {
  const info = useApi<Levels>('/levels'); const projects = useApi<Project[]>('/projects'); const stacks = useApi<Stack[]>('/blueprints'); const clouds = useApi<Provider[]>('/providers'); const { busy, error, act } = useAct();
  const [t, setT] = useState<Trip>(() => ({ level: 1, at: 0, answers: {}, practice: false, from: 'directory', place: '', ...wizard.load(), planId: undefined }));
  const [settings, setSettings] = useState('');
  const move = (x: Partial<Trip>) => { const n = { ...t, ...x }; setT(n); wizard.save(n); if (x.at !== undefined) scrollTo(0, 0); };
  if (!info.data || !projects.data || !stacks.data || !clouds.data) return <Problem of={info.error ?? projects.error ?? stacks.error ?? clouds.error} />;
  const level = info.data.levels.find((l) => l.id === t.level)!; const a: Answers = { ...info.data.answers, name: '', ...t.answers };
  // An answer from another level or language does not come along when it cannot be used here.
  const no = (engine: string) => info.data!.databases.find((d) => d.id === engine)?.no[t.level]?.[a.runtime]; if (no(a.engine)) a.engine = a.runtime === 'workers' ? 'sqlite' : 'postgresql';
  const fw = info.data.frameworks.find((x) => x.id === t.framework && x.runtime === (t.level === 1 ? 'static' : a.runtime));
  const alone = a.runtime === 'workers' ? level.workers : undefined; const asks = alone?.asks ?? level.asks;
  // Ready means: all clouds are connected. Going to the app needs that, and a saved setup may be older than a removed key.
  const open = (t.needs ?? []).filter((n) => !clouds.data!.some((p) => p.id === n && p.accounts.some((x) => x.status === 'connected')));
  const at = t.at === 3 && open.length > 0 ? 2 : t.at > 1 && !t.stackId ? 1 : t.at;
  const stops = <Stops at={at} back={(to) => move({ at: to })} />;

  if (at === 0) return <>{stops}<Head title="How much do you need?" text="Start as small as you like. You can raise an app to the next level at any time, and it keeps its data." />
    <form className="stack" onSubmit={(e) => { e.preventDefault(); move({ at: 1 }); }}>
      <fieldset className="levels"><legend className="unseen">Level</legend>{info.data.levels.map((l) => <LevelRow key={l.id} l={l} on={l.id === t.level} choose={() => move({ level: l.id })} />)}</fieldset>
      <div><button className="go">Continue with level {t.level}</button></div></form></>;

  if (at === 1) {
    const set = (k: keyof Answers, v: string | number | boolean) => move({ answers: { ...t.answers, [k]: v }, stackId: undefined });
    const name = (v: string) => { const old = stacks.data!.find((s) => s.name === v); move({ answers: { ...t.answers, ...(old ? answersOf(old.manifest.spec) : {}), name: v }, stackId: undefined }); };
    const known = projects.data.some((p) => p.name === a.name); const was = stacks.data.find((s) => s.name === a.name);
    const save = (e: FormEvent) => { e.preventDefault(); void act(async () => {
      const { name: n } = a; const use = Object.fromEntries([...asks, 'costMode' as const].map((k) => [k, a[k]]));
      const r = await api<{ id: string; needs: string[] }>('/levels', { level: t.level, answers: { ...use, name: n }, practice: t.practice });
      stacks.reload(); move({ stackId: r.id, needs: r.needs, at: 2 });
    }); };
    return <>{stops}<Head title={`Level ${level.id}: ${level.title}`} text="The answers are saved as a stack that you can change later. Nothing is created in a cloud yet." /><form className="stack" onSubmit={save}>
      <section className="panel"><label>Name of the {level.id === 1 ? 'site' : 'app'}<input value={a.name} onChange={(e) => name(e.target.value)} list="known" placeholder="my-shop" required pattern="[a-z][a-z0-9\-]{0,23}" title="Small letters, digits and hyphens, at most 24" /><small>{known ? `You have this one already${was ? `, at level ${levelOf(was.manifest.spec)}` : ''}. It is changed to level ${level.id}.` : 'Small letters, digits and hyphens.'}</small></label><datalist id="known">{projects.data.map((p) => <option key={p.id} value={p.name} />)}</datalist></section>
      {level.id === 1 && <Made all={info.data!.frameworks.filter((x) => x.runtime === 'static')} title="What is the site made with?" at={fw?.id ?? 'html'} choose={(x) => move({ framework: x.id, answers: { ...t.answers, singlePage: x.singlePage === true }, stackId: undefined })} />}
      {asks.map((k) => k === 'runtime' ? <Fragment key={k}><Made all={info.data!.frameworks.filter((x) => x.runtime !== 'static')} title={ASK.runtime.title} at={fw?.id ?? a.runtime} choose={(x) => move({ framework: x.id, answers: { ...t.answers, runtime: x.runtime, ...(x.engine && x.runtime !== a.runtime ? { engine: x.engine } : {}) }, stackId: undefined })} />{alone && <div className="note" role="status">{alone.note}</div>}{alone && level.id > 2 && <Databases all={info.data!.databases} at={a.engine} no={no} choose={() => undefined} home="Cloudflare D1" />}</Fragment> : k === 'engine' ? <Databases key={k} all={info.data!.databases} at={a.engine} no={no} choose={(v) => set('engine', v)} /> : <Fragment key={k}><fieldset className="panel"><legend>{ASK[k as 'engine'].title}</legend><div className="cards tight">{ASK[k as 'engine'].of.map(([v, title, about]) => <label key={String(v)} className="pick"><input type="radio" name={k} checked={a[k] === v} onChange={() => set(k, v)} /><span>{title}{about && <small>{about}</small>}</span></label>)}</div></fieldset></Fragment>)}
      {info.data.practice && <section className="panel"><label className="pick"><input type="checkbox" checked={t.practice} onChange={(e) => move({ practice: e.target.checked, stackId: undefined })} /><span>Only practise<small>Uses the stand-in cloud. Nothing real is created.</small></span></label></section>}
      <Problem of={error} /><div className="row"><button className="go" disabled={busy}>Continue to the clouds</button></div></form></>;
  }

  if (at === 2) {
    const need = (t.needs ?? []).flatMap((n) => clouds.data!.find((p) => p.id === n) ?? []); const next = need.find((p) => open.includes(p.id));
    return <>{stops}<Head title={open.length === 0 ? 'All clouds are connected' : need.length === 1 ? 'One cloud to connect' : `Cloud ${need.length - open.length + 1} of ${need.length}`} text="Each account is your own. Its key goes into the key store of this computer, and no program can read it back from Skyrig." />
      <ul className="need">{need.map((p) => <li key={p.id} className={open.includes(p.id) ? p === next ? 'now' : '' : 'past'}>{p.name}<span className="unseen">{open.includes(p.id) ? ', not connected yet' : ', connected'}</span></li>)}</ul>
      {next && <Cloud key={next.id} p={next} guide reload={clouds.reload} />}
      <div className="row"><button className={open.length === 0 ? 'go' : ''} disabled={open.length > 0} onClick={() => move({ at: 3 })}>Continue to your app</button>{open.length > 0 && <span className="soft">You can close this window. The setup goes on from here.</span>}</div></>;
  }

  const site = t.level === 1; const js = !site && a.runtime === 'workers'; const folder = site || js || t.from === 'directory';
  const plan = (e: FormEvent) => { e.preventDefault(); void act(async () => {
    const projectId = projects.data!.find((p) => p.name === a.name)?.id ?? (await api<{ id: string }>('/projects', { name: a.name })).id;
    projects.reload();
    if (!site && settings.trim()) { await api(`/projects/${projectId}/settings`, { text: settings }); setSettings(''); }
    const p = await api<Plan>('/plans', { projectId, blueprintId: t.stackId, source: { [site || js ? 'directory' : t.from]: t.place.trim() } });
    wizard.save({ ...t, planId: p.id }); go(`/plans/${p.id}`);
  }); };
  return <>{stops}<Head title={`Where is ${a.name}?`} text="First you see the plan. Nothing is created before you approve it." /><form className="form panel" onSubmit={plan}>
    {!site && !js && <label>The app is<select value={t.from} onChange={(e) => move({ from: e.target.value })}><option value="directory">a folder on this computer</option><option value="image">a ready container image</option></select></label>}
    <label>{folder ? 'Full path of the folder' : 'Image'}<input value={t.place} onChange={(e) => move({ place: e.target.value })} placeholder={folder ? 'C:\\projects\\my-shop' : 'registry.example/my-shop:1.0'} required />{folder && <small>{js ? <>It needs a wrangler.jsonc. If it has to be built, run this in its folder first: <code>npx wrangler deploy --dry-run --outdir worker-build</code>. That publishes nothing.</> : site ? 'If the site has to be built, build it first. Skyrig finds the finished pages in dist, build, out, _site or public.' : <>{fw?.prepare && `${fw.name}: ${fw.prepare} `}Files with secrets, like .env, are never uploaded.</>}</small>}</label>
    {!site && <label>Settings of the app, if it needs any<textarea style={{ minHeight: 120 }} value={settings} onChange={(e) => setSettings(e.target.value)} placeholder="APP_KEY=…" spellCheck={false} autoComplete="off" /><small>One in each line, like in a .env file. They go into the key store of this computer. {t.level >= 3 ? 'Skyrig adds the database by itself.' : ''}</small></label>}
    <Problem of={error} /><div><button className="go" disabled={busy}>{busy ? 'Working out the plan…' : 'Show the plan'}</button></div></form></>;
}
/** One row for each language, and behind it the names that people know. */
function Made({ all, title, at, choose }: { all: Framework[]; title: string; at: string; choose: (x: Framework) => void }) {
  const rows = [...new Set(all.map((x) => x.language))].map((l) => [l, all.filter((x) => x.language === l)] as const);
  const on = all.find((x) => x.id === at) ?? all.findLast((x) => x.runtime === at);
  return <fieldset className="panel made"><legend>{title}</legend>{rows.map(([l, of]) => <div key={l} role="group" aria-label={l}><b>{l}</b><div>{of.map((x) => <label key={x.id} className="pick"><input type="radio" name="runtime" checked={on?.id === x.id} onChange={() => choose(x)} /><span>{x.name}</span></label>)}</div></div>)}{on?.prepare && <p className="soft" role="status">{on.name}: {on.prepare}</p>}</fieldset>;
}
/** Every database is shown. One that cannot be used here says why, so nobody has to look for it. */
function Databases({ all, at, no, choose, home }: { all: Database[]; at: string; no: (id: string) => string | undefined; choose: (id: string) => void; home?: string }) {
  return <fieldset className="panel"><legend>Which database?</legend><div className="cards tight">{all.map((d) => { const why = no(d.id); return <label key={d.id} className={why ? 'pick off' : 'pick'}><input type="radio" name="engine" checked={at === d.id} disabled={why !== undefined} onChange={() => choose(d.id)} /><span>{d.name}<small>{why ?? `At ${home ?? d.at}. ${d.free}.`}</small></span></label>; })}</div>
    {!home && <p className="soft">MongoDB, Redis or another one? Make it at its own provider, and paste its address into the settings of the app. Skyrig does not make those yet.</p>}</fieldset>;
}
function LevelRow({ l, on, choose }: { l: Level; on: boolean; choose: () => void }): ReactNode {
  return <label className="level"><input type="radio" name="level" checked={on} onChange={choose} /><Load level={l.id} />
    <span className="what"><strong>{l.id}. {l.title}</strong><span className="soft">{l.about}</span><span className="names">{l.names.map((x) => <i key={x}>{x}</i>)}</span>{on && <span className="more"><span><b>{l.id === 1 ? 'You get' : 'Added to the level before'}</b><ul>{l.adds.map((x) => <li key={x}>{x}</li>)}</ul></span><span><b>Good to know</b><ul>{l.mind.map((x) => <li key={x}>{x}</li>)}</ul></span></span>}</span>
    <span className="grade"><i aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <b key={n} className={n <= l.id ? 'on' : ''} />)}</i>{l.grade}</span></label>;
}
