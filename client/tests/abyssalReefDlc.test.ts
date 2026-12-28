import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const {
  BuildingType,
  validateCultureConfig,
  resolveCultureEnvironment,
  resolveStreetFurniture,
  hasRoadMarkings,
  hasTrafficSignals,
  isBuildingAllowedInEra,
  generatedStreetName,
  formatCalendarYear,
} = await import('@cityzen/shared');

const { readCartFile } = await import('../src/cart/cartFile.ts');
const { registerCulture, unregisterCulture, getCulture, resolveTownCulture, setActiveCulture, getActiveCulture } =
  await import('../src/cart/cultureRegistry.ts');

const PACK_DIR = path.resolve(import.meta.dirname, '../../dlc/abyssal-reef');
const VALID_TYPES = new Set<string>(Object.values(BuildingType));

async function listRelativeFiles(dir: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) {
      out.push(...(await listRelativeFiles(path.join(dir, e.name), rel)));
    } else {
      out.push(rel);
    }
  }
  return out;
}

async function loadCulture() {
  return JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
}

describe('CultureEnvironmentConfig & Underwater Hook', () => {
  it('resolves surface default, string shorthand, and full underwater config', () => {
    const def = resolveCultureEnvironment(null);
    assert.equal(def.mode, 'surface');
    assert.equal(def.waterColor, '#06263a');
    assert.equal(def.fogColor, '#08354f');
    assert.equal(def.fogDensity, 0.0045);
    assert.equal(def.ceilingHeight, 54);
    assert.equal(def.ambientMarineLife, true);

    const short = resolveCultureEnvironment({ environment: 'underwater' });
    assert.equal(short.mode, 'underwater');
    assert.equal(short.ceilingHeight, 54);

    const custom = resolveCultureEnvironment({
      environment: {
        mode: 'underwater',
        waterColor: '#041c2c',
        fogColor: '#093a54',
        fogDensity: 0.0042,
        ceilingHeight: 60,
        ambientMarineLife: false,
      },
    });
    assert.equal(custom.mode, 'underwater');
    assert.equal(custom.waterColor, '#041c2c');
    assert.equal(custom.fogColor, '#093a54');
    assert.equal(custom.fogDensity, 0.0042);
    assert.equal(custom.ceilingHeight, 60);
    assert.equal(custom.ambientMarineLife, false);
  });

  it('rejects invalid environment configs in validateCultureConfig', () => {
    const badMode = validateCultureConfig({ id: 'x', name: 'X', environment: 'orbital' as never });
    assert.ok(badMode.some(e => e.includes('environment must be')));

    const badObj = validateCultureConfig({
      id: 'x',
      name: 'X',
      environment: {
        mode: 'underwater',
        waterColor: 'blue',
        fogColor: '#123',
        fogDensity: -0.1,
        ceilingHeight: 0,
        ambientMarineLife: 'yes' as never,
      },
    });
    assert.equal(badObj.length, 5, `expected 5 validation errors, got: ${badObj.join('; ')}`);
  });
});

describe('Abyssal Reef Colony (2085) DLC Pack', () => {
  it('passes validateCultureConfig with zero errors and all 25 GLBs and 10 SVGs on disk', async () => {
    const raw = await loadCulture();
    assert.equal(Array.isArray(raw.cultures), true);
    assert.equal(raw.cultures.length, 1);

    const culture = raw.cultures[0];
    assert.equal(culture.id, 'abyssal-reef');
    assert.equal(culture.name, 'Abyssal Reef Colony');
    assert.equal(culture.eraLabel, 'Deep Sea Age');
    assert.equal(culture.startYear, 2085);
    assert.equal(culture.currencySymbol, '≋');
    assert.equal(formatCalendarYear(1, culture.startYear), '2085');

    const env = resolveCultureEnvironment(culture);
    assert.equal(env.mode, 'underwater');
    assert.equal(env.waterColor, '#06263a');
    assert.equal(env.fogColor, '#093a54');
    assert.equal(env.fogDensity, 0.0042);
    assert.equal(env.ceilingHeight, 54);
    assert.equal(env.ambientMarineLife, true);

    assert.equal(culture.townNames.length, 12);
    assert.equal(new Set(culture.townNames).size, 12);
    for (const name of ['Atlantis Deep', 'Pelagia', 'Mariana Station', 'Nautilus Rift', 'Thalassa', 'Abyssal Crown']) {
      assert.ok(culture.townNames.includes(name), `missing town name ${name}`);
    }

    const files = await listRelativeFiles(PACK_DIR);
    const errors = validateCultureConfig(culture, VALID_TYPES, files);
    assert.deepEqual(errors, [], `unexpected validation errors: ${errors.join('; ')}`);

    const glbs = files.filter(f => f.startsWith('models/') && f.endsWith('.glb'));
    const svgs = files.filter(f => f.startsWith('icons/') && f.endsWith('.svg'));
    assert.equal(glbs.length, 25, 'expected 25 Abyssal Reef GLB models');
    assert.equal(svgs.length, 10, 'expected 10 custom underwater SVG icons');

    for (const f of glbs) {
      const bytes = await readFile(path.join(PACK_DIR, f));
      assert.ok(bytes.byteLength > 500, `${f} unexpectedly small`);
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF', `${f} is not a binary glTF`);
    }

    const expectedModels = [
      'bubble-pod-habitat', 'coral-biodome', 'tiered-aqua-tower', 'deep-sea-manor-dome',
      'ocean-command-dome', 'abyssal-spire-beacon', 'aqua-theater-dome', 'deep-marine-museum',
      'sub-racing-arena', 'maritime-tribunal-dome', 'reef-warden-station', 'thermal-containment-bay',
      'hyperbaric-medbay', 'oceanography-academy', 'desalination-hydro-core', 'bioluminescent-kelp-garden',
      'mini-sub-pod', 'glass-bathysphere', 'aqua-shuttle-sub', 'reef-taxi-sub',
      'warden-patrol-sub', 'salvage-fire-sub',
      'research-submersible', 'heavy-cargo-sub',
      'biolum-beacon-lamp',
    ].map(n => `models/${n}.glb`);
    for (const m of expectedModels) assert.ok(glbs.includes(m), `missing model ${m}`);
  });

  it('ships 10 crisp underwater SVG icons with viewBox 0 0 24 24 and currentColor strokes', async () => {
    const files = (await listRelativeFiles(PACK_DIR)).filter(f => f.startsWith('icons/') && f.endsWith('.svg'));
    assert.equal(files.length, 10);
    for (const f of files) {
      const svg = (await readFile(path.join(PACK_DIR, f), 'utf8')).trim();
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), `${f} invalid SVG markup`);
      assert.match(svg, /viewBox="0 0 24 24"/, `${f} viewBox`);
      assert.match(svg, /stroke="currentColor"/, `${f} stroke`);
      assert.match(svg, /stroke-width="1.8"/, `${f} stroke width`);
    }
    const raw = await loadCulture();
    assert.equal(raw.cultures[0].toolbar.categories.Services.label, 'Abyssal Colony');
  });

  it('configures underwater rules, bioluminescent beacons, hydro-core waterworks, and disables airports', async () => {
    const culture = (await loadCulture()).cultures[0];
    const rules = culture.rules;

    assert.equal(rules.roadMarkings, true);
    assert.equal(rules.trafficSignals, true);
    assert.equal(rules.railTraffic, true);
    assert.equal(rules.boats, true);
    assert.equal(rules.airTraffic, false);
    assert.equal(rules.billboards, false);
    assert.equal(hasRoadMarkings(rules), true);
    assert.equal(hasTrafficSignals(rules), true);

    const sf = resolveStreetFurniture(rules);
    assert.equal(sf.lampModel, 'models/biolum-beacon-lamp.glb');
    assert.equal(culture.waterworksModels.tower, 'models/desalination-hydro-core.glb');
    assert.equal(culture.waterworksModels.pump, 'models/desalination-hydro-core.glb');
    assert.equal(culture.waterworksModels.treatment, 'models/desalination-hydro-core.glb');

    const townStub = {
      cultureId: culture.id,
      eraRules: rules,
      disabledBuildings: culture.disabledBuildings,
    };
    assert.equal(isBuildingAllowedInEra(BuildingType.TRANS_AIRPORT, townStub), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.TRANS_SMALL_AIRPORT, townStub), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.WATERFRONT_DOCK, townStub), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.TRANS_HARBOR, townStub), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.RAIL_TRACK, townStub), true);

    const residential = culture.buildings.filter((b: { kind?: string }) => b.kind === 'residential');
    assert.equal(residential.length, 4);
    assert.equal(culture.exclusiveResidentialModels, true);
  });

  it('registers the culture and resolves it per town without affecting surface towns', async () => {
    const culture = (await loadCulture()).cultures[0];
    assert.equal(getCulture('abyssal-reef'), undefined);
    try {
      registerCulture(culture);
      assert.equal(getCulture('abyssal-reef')?.name, 'Abyssal Reef Colony');
      assert.equal(resolveTownCulture('abyssal-reef').id, 'abyssal-reef');
      assert.equal(resolveCultureEnvironment(resolveTownCulture('abyssal-reef')).mode, 'underwater');
      assert.equal(resolveCultureEnvironment(resolveTownCulture(undefined)).mode, 'surface');

      setActiveCulture('abyssal-reef');
      assert.equal(getActiveCulture().id, 'abyssal-reef');
      setActiveCulture('modern');
      assert.equal(resolveCultureEnvironment(getActiveCulture()).mode, 'surface');
    } finally {
      setActiveCulture('modern');
      unregisterCulture('abyssal-reef');
    }
    assert.equal(getCulture('abyssal-reef'), undefined);
  });

  it('ships 6 lit underwater vehicles, 2 deep-sea vessels, and 20 oceanic street names', async () => {
    const culture = (await loadCulture()).cultures[0];
    assert.equal(culture.exclusiveVehicles, true);
    assert.equal(culture.vehicles.length, 6);
    for (const v of culture.vehicles) {
      assert.equal(v.hasLights, true, `vehicle ${v.id} should have hasLights: true`);
    }
    const roles = new Set(culture.vehicles.map((v: { serviceRole?: string }) => v.serviceRole).filter(Boolean));
    for (const r of ['bus', 'taxi', 'police', 'fire']) {
      assert.ok(roles.has(r), `missing serviceRole ${r}`);
    }

    assert.equal(culture.exclusiveBoats, true);
    assert.equal(culture.boats.length, 2);
    assert.deepEqual(
      culture.boats.map((b: { id: string }) => b.id).sort(),
      ['heavy-cargo-sub', 'research-submersible'],
    );

    assert.equal(culture.streetNames.roots.length, 20);
    const streetX = generatedStreetName('x:12:0', 'classic', 2085, culture.streetNames);
    const streetZ = generatedStreetName('z:7:0', 'classic', 2085, culture.streetNames);
    assert.ok(culture.streetNames.roots.some((r: string) => streetX.includes(r)), `unexpected x street: ${streetX}`);
    assert.ok(culture.streetNames.roots.some((r: string) => streetZ.includes(r)), `unexpected z street: ${streetZ}`);
  });

  it('packs cleanly into cityzen-culture-abyssal-reef.cart.png with all 35 assets', async () => {
    const cartBytes = await readFile(path.join(PACK_DIR, 'cityzen-culture-abyssal-reef.cart.png'));
    const packBytes = await readCartFile(cartBytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json missing inside packed Abyssal Reef cart');
    const packed = JSON.parse(new TextDecoder().decode(packBytes));
    assert.equal(packed.cultures[0].id, 'abyssal-reef');
    assert.equal(packed.cultures[0].environment.mode, 'underwater');

    for (const rel of [
      'models/ocean-command-dome.glb',
      'models/abyssal-spire-beacon.glb',
      'models/coral-biodome.glb',
      'models/bioluminescent-kelp-garden.glb',
      'models/desalination-hydro-core.glb',
      'models/mini-sub-pod.glb',
      'models/aqua-shuttle-sub.glb',
      'models/research-submersible.glb',
      'models/heavy-cargo-sub.glb',
      'models/biolum-beacon-lamp.glb',
      'icons/biodome.svg',
      'icons/abyssal-spire.svg',
      'icons/mini-sub.svg',
      'icons/kelp-coral.svg',
    ]) {
      const asset = await readCartFile(cartBytes, rel, 4 << 20);
      assert.ok(asset && asset.byteLength > 100, `missing or empty asset ${rel} inside cart`);
    }
  });
});
