import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { CultureConfig } from '@cityzen/shared';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });

const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');
const cultureRegistry = await import('../src/cart/cultureRegistry.ts');
const { registerCulture, unregisterCulture, getCulture, MODERN_CULTURE } = cultureRegistry;
const { resolveImpostorPalette, resolveEraBadge, tintImpostorColor, prettifyCultureId } = await import('../src/world/eraWorld.ts');
const { BuildingType, EARTH_SITES, isBuildingAllowedInEra, isSiteAllowedForCulture } = await import('@cityzen/shared');

const pack = (dir: string) => JSON.parse(readFileSync(new URL(`../../dlc/${dir}/pack.json`, import.meta.url), 'utf8')).cultures[0] as CultureConfig;
const ROME = pack('roman-times');
const CYBER = pack('cyberpunk-2099');
const VIKING = pack('viking-norse');
const POLY = pack('polynesian-island');
const ABYSS = pack('abyssal-reef');
const EDO = pack('edo-japan');

const sink = { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} };
const sites = EARTH_SITES.map(s => s.id);

test('world summaries keep each city\'s own cultureId across a mixed-era world', () => {
  const host = new LocalCityHost('w', 'owner', null, sink);
  host.setCulture(ROME); // default era for towns founded without an explicit choice
  const rome = host.claimSite('tuscan-hills', 'Roma', 'owner', 'Mayor', ROME);
  const modern = host.claimSite(sites[1], 'Moderne', 'owner', 'Mayor', MODERN_CULTURE);
  const cyber = host.claimSite(sites[2], 'Neon', 'owner', 'Mayor', CYBER);
  const viking = host.claimSite('oslofjord', 'Fjord', 'owner', 'Mayor', VIKING);
  const ids = [rome, modern, cyber, viking].map(r => String(r.cityId));

  // An explicit Modern choice is not overwritten by the host's default (Roman) era.
  assert.equal(host.getCityState(ids[1])?.cultureId ?? 'modern', 'modern');
  assert.equal(host.getCityState(ids[0])?.cultureId, ROME.id);
  assert.equal(host.getCityState(ids[2])?.cultureId, CYBER.id);
  assert.equal(host.getCityState(ids[3])?.cultureId, VIKING.id);

  const entries = new Map(host.getOwnedEntries().map(e => [e.cityId, e]));
  assert.equal(entries.get(ids[0])?.cultureId, ROME.id);
  assert.equal(entries.get(ids[1])?.cultureId, undefined, 'Modern towns carry no cultureId');
  assert.equal(entries.get(ids[2])?.cultureId, CYBER.id);
  assert.equal(entries.get(ids[3])?.cultureId, VIKING.id);
  const world = new Map(host.world.cities.map(e => [e.cityId, e.cultureId]));
  assert.equal(world.get(ids[2]), CYBER.id);
  assert.equal(world.get(ids[3]), VIKING.id);

  // Changing one town's era updates only its summary.
  host.setCulture(POLY, ids[3]);
  const after = new Map(host.getOwnedEntries().map(e => [e.cityId, e.cultureId]));
  assert.equal(after.get(ids[3]), POLY.id);
  assert.equal(after.get(ids[0]), ROME.id);
  assert.equal(after.get(ids[2]), CYBER.id);

  // Saved and loaded again: eras survive, older saves without cultureId stay Modern.
  const again = new LocalCityHost('w', 'owner', host.toOwnedWorldRecord(), sink);
  const reloaded = new Map(again.getOwnedEntries().map(e => [e.cityId, e.cultureId]));
  assert.equal(reloaded.get(ids[0]), ROME.id);
  assert.equal(reloaded.get(ids[1]), undefined);
  assert.equal(reloaded.get(ids[3]), POLY.id);
  host.stop();
  again.stop();
});

test('distant impostor palettes are distinct per era and driven by the culture palette', () => {
  const palettes = {
    modern: resolveImpostorPalette(MODERN_CULTURE),
    rome: resolveImpostorPalette(ROME),
    cyber: resolveImpostorPalette(CYBER),
    viking: resolveImpostorPalette(VIKING),
    poly: resolveImpostorPalette(POLY),
    abyss: resolveImpostorPalette(ABYSS),
    edo: resolveImpostorPalette(EDO),
  };
  for (const [name, p] of Object.entries(palettes)) {
    for (const key of ['wall', 'roof', 'accent', 'concrete', 'windowGlow'] as const) {
      assert.ok(Number.isInteger(p[key]) && p[key] >= 0 && p[key] <= 0xffffff, `${name}.${key} is a colour`);
    }
  }
  assert.equal(palettes.modern.tint, 0, 'Modern distant towns keep their own colours');
  for (const name of ['rome', 'cyber', 'viking', 'poly', 'abyss', 'edo'] as const) assert.ok(palettes[name].tint > 0, `${name} is tinted`);

  const keys = Object.values(palettes).map(p => `${p.wall}:${p.roof}`);
  assert.equal(new Set(keys).size, keys.length, 'each era has its own wall/roof combination');

  // Cyberpunk: slate walls, darker than the older eras' but not black, with a neon accent; Viking: turf-green roofs over timber walls.
  const lum = (c: number) => (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255;
  assert.ok(lum(palettes.cyber.wall) > 0.3 && lum(palettes.cyber.wall) < 0.5, 'cyberpunk walls are dark but readable');
  assert.ok(lum(palettes.rome.wall) > 0.6, 'Roman walls are light limestone');
  assert.ok(((palettes.viking.roof >> 8) & 255) > (palettes.viking.roof & 255), 'Viking roofs lean green');
  assert.ok((palettes.rome.roof >> 16) > ((palettes.rome.roof >> 8) & 255), 'Roman roofs are terracotta');
  assert.equal(palettes.viking.pitchedRoofs, true);
  assert.equal(palettes.cyber.pitchedRoofs, false);
  assert.equal(palettes.abyss.underwater, true);
  assert.equal(palettes.rome.underwater, false);
  assert.notEqual(palettes.cyber.windowGlow, palettes.rome.windowGlow, 'neon eras glow differently at night');

  // Tint keeps a little of the building's own colour.
  assert.equal(tintImpostorColor(0x123456, 0xffffff, 0), 0x123456);
  const tinted = tintImpostorColor(0x000000, 0xffffff, 0.5);
  assert.ok(tinted > 0x707070 && tinted < 0x909090);
});

test('era badges fall back gracefully for missing or unmounted cultures', () => {
  for (const c of [ROME, CYBER, VIKING, POLY, ABYSS]) registerCulture(c);
  const lookup = (id: string | undefined | null) => getCulture(id);
  try {
    assert.equal(resolveEraBadge(undefined, lookup).label, 'Modern');
    assert.equal(resolveEraBadge('modern', lookup).label, 'Modern');
    assert.equal(resolveEraBadge(ROME.id, lookup).label, ROME.eraLabel || ROME.name);
    assert.equal(resolveEraBadge(CYBER.id, lookup).label, CYBER.eraLabel || CYBER.name);
    assert.match(resolveEraBadge(VIKING.id, lookup).accent, /^#[0-9a-f]{6}$/);
    assert.notEqual(resolveEraBadge(CYBER.id, lookup).accent, resolveEraBadge(ROME.id, lookup).accent);

    const missing = resolveEraBadge('some-pack:lost-dynasty', lookup);
    assert.equal(missing.mounted, false);
    assert.equal(missing.label, 'Lost Dynasty');
    assert.equal(prettifyCultureId('wild-west'), 'Wild West');

    // Once the pack is unmounted, its towns still show their own era name.
    unregisterCulture(VIKING.id);
    const unmounted = resolveEraBadge(VIKING.id, lookup);
    assert.equal(unmounted.mounted, false);
    assert.equal(unmounted.label, 'Viking Norse');
    // ...and their distant preview falls back to Modern colours.
    const { resolveTownCulture } = cultureRegistry;
    assert.equal(resolveImpostorPalette(resolveTownCulture(VIKING.id)).tint, 0);
  } finally {
    for (const c of [ROME, CYBER, VIKING, POLY, ABYSS]) unregisterCulture(c.id);
  }
});

test('a frontier town saved before electric light existed can have it', () => {
  const WEST = pack('wild-west');
  const { optionalPower: _, ...oldRules } = WEST.rules!;
  const old: CultureConfig = { ...WEST, rules: oldRules, disabledBuildings: [...WEST.disabledBuildings!, BuildingType.UTILITY_POWER_LINE] };
  const host = new LocalCityHost('w', 'owner', null, sink);
  const site = EARTH_SITES.find(s => isSiteAllowedForCulture(s, WEST))!;
  const id = String(host.claimSite(site.id, 'Deadwood', 'owner', 'Mayor', old).cityId);
  const allowed = (h: typeof host, type: BuildingType) => isBuildingAllowedInEra(type, h.getCityState(id)!);
  const again = new LocalCityHost('w', 'owner', host.toOwnedWorldRecord(), sink);
  assert.equal(allowed(again, BuildingType.ENERGY_STEAM_DYNAMO), false);

  again.setCulture(WEST);
  assert.equal(allowed(again, BuildingType.ENERGY_STEAM_DYNAMO), true);
  assert.equal(allowed(again, BuildingType.UTILITY_POWER_LINE), true);
  assert.equal(allowed(again, BuildingType.ENERGY_COAL_PLANT), false);
  assert.equal(again.getCityState(id)!.eraRules?.requiresPower, false);
});
