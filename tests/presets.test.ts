import { expect, test } from 'vitest';
import { parse } from 'yaml';
import { StackBlueprint } from '@skyrig/contracts';
import { LEVELS, PRESETS, levelOf, levelStack } from '@skyrig/core';
import { backblaze } from '@skyrig/provider-backblaze';
import { cloudflare } from '@skyrig/provider-cloudflare';
import { google } from '@skyrig/provider-google';
import { neon } from '@skyrig/provider-neon';
import { tidb } from '@skyrig/provider-tidb';

const adapters = [google(), tidb(), neon(), cloudflare(), backblaze()];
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
