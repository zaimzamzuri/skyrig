import { expect, test } from 'vitest';
import { parse } from 'yaml';
import { StackBlueprint } from '@skyrig/contracts';
import { DATABASES, FRAMEWORKS, LEVELS, PRESETS, connectionFor, levelOf, levelStack, whyNot } from '@skyrig/core';
import { backblaze } from '@skyrig/provider-backblaze';
import { cloudflare } from '@skyrig/provider-cloudflare';
import { google } from '@skyrig/provider-google';
import { neon } from '@skyrig/provider-neon';
import { tidb } from '@skyrig/provider-tidb';
import { turso } from '@skyrig/provider-turso';

const adapters = [google(), tidb(), neon(), turso(), cloudflare(), backblaze()];
test('a ready-made stack names only services that Skyrig has, each for what it can do', () => {
  for (const p of PRESETS) {
    const { spec } = StackBlueprint.parse(parse(p.manifest));
    for (const [kind, part] of [['compute', spec.compute], ['database', spec.database], ['storage', spec.storage], ['backup', spec.backup], ['balancer', spec.balancer]] as const) {
      for (const id of part?.preferredProviders ?? []) expect(adapters.find((a) => a.id === id)?.capabilities.some((c) => c.kind === kind), `${p.id}: ${kind} at ${id}`).toBe(true);
    }
  }
});

test('every level makes a valid stack with only the parts of that level, whatever was answered before', () => {
  const parts = (level: number, a: object = {}) => { const { spec } = StackBlueprint.parse(levelStack(level, { files: true, engine: 'postgresql', every: 'week', ...a })); expect(levelOf(spec)).toBe(level); return ['database', 'storage', 'backup', 'balancer'].filter((k) => k in spec && spec[k as 'backup']); };
  expect(LEVELS.map((l) => parts(l.id))).toEqual([[], [], ['database', 'storage'], ['database', 'storage', 'backup'], ['database', 'storage', 'backup', 'balancer']]);
  expect(parts(3, { files: false })).toEqual(['database']);
  expect(() => levelStack(6, {})).toThrow(/no level 6/);
  expect(() => levelStack(3, { region: 'mars' })).toThrow(/does not fit/);
});
test('a static site or an app without data cannot ask for parts that make no sense', () => {
  const site: any = levelStack(1, {}); site.spec.database = { engine: 'mysql' };
  const app: any = levelStack(2, {}); app.spec.backup = { every: 'day' };
  for (const s of [site, app]) expect(StackBlueprint.safeParse(s).success).toBe(false);
});
test('every framework in the list leads to a stack that can be built, with the database that is suggested', () => {
  const run = new Set(adapters.flatMap((a) => a.capabilities.flatMap((c) => c.runtimes ?? [])));
  for (const f of FRAMEWORKS) {
    expect(run.has(f.runtime), f.name).toBe(true);
    if (f.runtime !== 'static') expect(StackBlueprint.safeParse(levelStack(3, { runtime: f.runtime, engine: f.engine })).success, f.name).toBe(true);
  }
  expect(new Set(FRAMEWORKS.map((f) => f.id)).size).toBe(FRAMEWORKS.length);
});
test('SQLite is only offered where it can work, and says why not elsewhere', () => {
  const { spec }: any = levelStack(3, { runtime: 'node', engine: 'sqlite' });
  expect(spec.database.preferredProviders).toEqual(['turso']);
  expect(() => levelStack(3, { runtime: 'php', engine: 'sqlite' })).toThrow(/MySQL or PostgreSQL/);
  expect(() => levelStack(4, { runtime: 'node', engine: 'sqlite' })).toThrow(/offsite backups of SQLite/);
  const php: any = levelStack(3, { runtime: 'php' }); php.spec.database.engine = 'sqlite';
  expect(StackBlueprint.safeParse(php).success).toBe(false);
});
test('a database that is shown as possible can be built, and one that is not gives the same reason everywhere', () => {
  for (const level of [3, 4, 5]) for (const runtime of new Set(FRAMEWORKS.map((f) => f.runtime))) for (const { id } of DATABASES) {
    if (runtime === 'static' || runtime === 'workers') continue;
    const no = whyNot(level, runtime, id);
    if (no) expect(() => levelStack(level, { runtime, engine: id })).toThrow(no);
    else expect(StackBlueprint.safeParse(levelStack(level, { runtime, engine: id })).success, `${level} ${runtime} ${id}`).toBe(true);
  }
  expect(DATABASES.filter((d) => !whyNot(3, 'workers', d.id)).map((d) => d.id)).toEqual(['sqlite']);
});
test('Rails, Spring and ASP.NET get their database under the name they look for, with every sign in the password kept', () => {
  const s = { DB_CONNECTION: 'pgsql', DB_HOST: 'ep-1-pooler.neon.test', DB_PORT: '5432', DB_DATABASE: 'app', DB_USERNAME: 'me', DB_PASSWORD: 'a;b"c/d@e', DB_SSLMODE: 'require' };
  const u = new URL(connectionFor('ruby', 'Rails', s)['DATABASE_URL']!);
  expect([u.hostname, decodeURIComponent(u.password)]).toEqual(['ep-1.neon.test', s.DB_PASSWORD]);
  expect(connectionFor('java', 'Spring Boot', s)).toMatchObject({ SPRING_DATASOURCE_URL: 'jdbc:postgresql://ep-1.neon.test:5432/app?sslmode=require', SPRING_DATASOURCE_PASSWORD: s.DB_PASSWORD });
  expect(connectionFor('dotnet', undefined, s)['ConnectionStrings__DefaultConnection']).toContain('Password="a;b""c/d@e";SSL Mode=Require');
  expect(connectionFor('php', 'Laravel', s)).toEqual({});
  expect(connectionFor('node', undefined, { DB_CONNECTION: 'libsql' })).toEqual({});
});
