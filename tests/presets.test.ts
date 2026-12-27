import { expect, test } from 'vitest';
import { parse } from 'yaml';
import { StackBlueprint } from '@skyrig/contracts';
import { PRESETS } from '@skyrig/core';
import { cloudflare } from '@skyrig/provider-cloudflare';
import { google } from '@skyrig/provider-google';
import { neon } from '@skyrig/provider-neon';
import { tidb } from '@skyrig/provider-tidb';

test('a ready-made stack names only services that Skyrig has, each for what it can do', () => {
  const adapters = [google(), tidb(), neon(), cloudflare()];
  for (const p of PRESETS) {
    const { spec } = StackBlueprint.parse(parse(p.manifest));
    for (const [kind, part] of [['compute', spec.compute], ['database', spec.database], ['storage', spec.storage]] as const) {
      for (const id of part?.preferredProviders ?? []) expect(adapters.find((a) => a.id === id)?.capabilities.some((c) => c.kind === kind), `${p.id}: ${kind} at ${id}`).toBe(true);
    }
  }
});
