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

const PACK_DIR = path.resolve(import.meta.dirname, '../../dlc/cyberpunk-2099');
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

describe('Cyberpunk 2099 (Neon Megalopolis) DLC Pack', () => {
  it('passes validateCultureConfig with zero errors and all referenced GLBs, SVGs, and billboard PNGs on disk', async () => {
    const raw = await loadCulture();
    assert.equal(Array.isArray(raw.cultures), true);
    assert.equal(raw.cultures.length, 1);

    const culture = raw.cultures[0];
    assert.equal(culture.id, 'cyberpunk-2099');
    assert.equal(culture.name, 'Cyberpunk 2099');
    assert.equal(culture.eraLabel, 'Neon Megalopolis');
    assert.equal(culture.startYear, 2099);
    assert.equal(culture.currencySymbol, '₵');
    assert.equal(formatCalendarYear(1, culture.startYear), '2099');
    assert.equal(culture.townNames.length, 12);
    assert.equal(new Set(culture.townNames).size, 12);
    for (const name of ['Neo-Kowloon', 'Nightport', 'Helix Bay', 'Chrome Spire', 'Sector 9', 'Volt Harbor']) {
      assert.ok(culture.townNames.includes(name), `missing town name ${name}`);
    }

    const files = await listRelativeFiles(PACK_DIR);
    const errors = validateCultureConfig(culture, VALID_TYPES, files);
    assert.deepEqual(errors, [], `unexpected validation errors: ${errors.join('; ')}`);

    const glbs = files.filter(f => f.startsWith('models/') && f.endsWith('.glb'));
    const svgs = files.filter(f => f.startsWith('icons/') && f.endsWith('.svg'));
    const billboards = files.filter(f => f.startsWith('billboards/') && f.endsWith('.png'));
    assert.equal(glbs.length, 65, 'expected 65 Cyberpunk GLB models');
    assert.equal(svgs.length, 10, 'expected 10 custom Cyberpunk SVG icons');
    assert.equal(billboards.length, 7, 'expected 7 neon billboard PNGs');

    for (const f of glbs) {
      const bytes = await readFile(path.join(PACK_DIR, f));
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF', `${f} is not a binary glTF`);
    }

    assert.equal(culture.exclusiveBillboardAds, true);
    assert.equal(culture.billboardAds.length, 7);
    for (const ad of culture.billboardAds) {
      const bytes = await readFile(path.join(PACK_DIR, ad.file));
      assert.ok(bytes.byteLength > 1000, `billboard ${ad.file} looks unexpectedly small`);
      assert.equal(bytes[0], 0x89);
      assert.equal(bytes[1], 0x50);
      assert.equal(bytes[2], 0x4e);
      assert.equal(bytes[3], 0x47);
      // IHDR width/height live at bytes 16..24.
      assert.equal(bytes.readUInt32BE(16), 512, `${ad.file} width`);
      assert.equal(bytes.readUInt32BE(20), 256, `${ad.file} height`);
    }
  });

  it('ships 10 crisp geometric SVG icons with viewBox 0 0 24 24 and currentColor strokes', async () => {
    const files = (await listRelativeFiles(PACK_DIR)).filter(f => f.startsWith('icons/') && f.endsWith('.svg'));
    assert.equal(files.length, 10);
    for (const f of files) {
      const svg = await readFile(path.join(PACK_DIR, f), 'utf8');
      assert.match(svg, /viewBox="0 0 24 24"/, `${f} viewBox`);
      assert.match(svg, /stroke="currentColor"/, `${f} stroke`);
      assert.match(svg, /<path /, `${f} has paths`);
    }
    const raw = await loadCulture();
    assert.equal(raw.cultures[0].toolbar.categories.Services.label, 'Megalopolis');
  });

  it('configures neon megalopolis era rules, holo-lamp street furniture, and keeps harbor & airport available', async () => {
    const culture = (await loadCulture()).cultures[0];

    assert.equal(culture.rules.requiresPower, true);
    assert.equal(culture.rules.requiresWater, true);
    assert.equal(culture.rules.requiresSewage, true);
    assert.equal(culture.rules.roadVehicles, true);
    assert.equal(culture.rules.boats, true);
    assert.equal(culture.rules.railTraffic, true);
    assert.equal(culture.rules.airTraffic, true);
    assert.equal(culture.rules.billboards, true);
    assert.equal(culture.rules.pitchedRoofs, false);
    assert.equal(hasRoadMarkings(culture.rules), true);
    assert.equal(hasTrafficSignals(culture.rules), true);

    const sf = resolveStreetFurniture(culture.rules);
    assert.equal(sf.lampModel, 'models/neon-holo-lamp.glb');

    assert.equal(culture.waterworksModels.tower, 'models/atmos-water-recycler.glb');
    assert.equal(culture.waterworksModels.pump, 'models/atmos-water-recycler.glb');

    const townStub = {
      cultureId: culture.id,
      eraRules: culture.rules,
      disabledBuildings: culture.disabledBuildings,
    };
    for (const bt of [
      BuildingType.GOV_CITY_HALL,
      BuildingType.TOUR_LANDMARK,
      BuildingType.ART_THEATER,
      BuildingType.TRANS_TAXI_STATION,
      BuildingType.TRANS_BUS_DEPOT,
      BuildingType.TRANS_TRAIN_STATION,
      BuildingType.TRANS_AIRPORT,
      BuildingType.TRANS_SMALL_AIRPORT,
      BuildingType.TRANS_HARBOR,
      BuildingType.WATER_TOWER,
      BuildingType.RAIL_TRACK,
    ]) {
      assert.equal(isBuildingAllowedInEra(bt, townStub), true, `${bt} should be allowed in 2099`);
    }

    const residential = culture.buildings.filter((b: { kind?: string }) => b.kind === 'residential');
    assert.equal(residential.length, 4);
    assert.equal(culture.exclusiveResidentialModels, true);
  });

  it('registers the culture and resolves it per town without affecting other towns', async () => {
    const culture = (await loadCulture()).cultures[0];
    assert.equal(getCulture('cyberpunk-2099'), undefined);
    try {
      registerCulture(culture);
      assert.equal(getCulture('cyberpunk-2099')?.name, 'Cyberpunk 2099');
      assert.equal(resolveTownCulture('cyberpunk-2099').id, 'cyberpunk-2099');
      assert.equal(resolveTownCulture('cyberpunk-2099').startYear, 2099);
      // A town with no culture (or an unmounted pack) stays Modern.
      assert.equal(resolveTownCulture(undefined).id, 'modern');
      assert.equal(resolveTownCulture('some-unmounted-era').id, 'modern');

      setActiveCulture('cyberpunk-2099');
      assert.equal(getActiveCulture().id, 'cyberpunk-2099');
      setActiveCulture('modern');
      // Per-town resolution is independent of the active culture.
      assert.equal(resolveTownCulture('cyberpunk-2099').id, 'cyberpunk-2099');
    } finally {
      setActiveCulture('modern');
      unregisterCulture('cyberpunk-2099');
    }
    assert.equal(getCulture('cyberpunk-2099'), undefined);
    assert.equal(resolveTownCulture('cyberpunk-2099').id, 'modern');
  });

  it('equips all 7 futuristic vehicles with hasLights: true and covers service roles', async () => {
    const raw = await loadCulture();
    const vehicles = raw.cultures[0].vehicles;
    assert.equal(vehicles.length, 7);
    const ids = vehicles.map((v: { id: string }) => v.id);
    for (const id of ['cyber-coupe', 'neon-spinner', 'auto-cab', 'mag-shuttle', 'cargo-hauler', 'enforcer-cruiser', 'plasma-fire-rig']) {
      assert.ok(ids.includes(id), `missing vehicle ${id}`);
    }
    for (const v of vehicles) {
      assert.equal(v.hasLights, true, `expected vehicle "${v.id}" to have hasLights: true`);
      assert.ok(v.lengthMeters > 3 && v.lengthMeters < 12, `unexpected lengthMeters for "${v.id}"`);
    }
    const roleOf = (id: string) => vehicles.find((v: { id: string }) => v.id === id)?.serviceRole;
    assert.equal(roleOf('auto-cab'), 'taxi');
    assert.equal(roleOf('mag-shuttle'), 'bus');
    assert.equal(roleOf('enforcer-cruiser'), 'police');
    assert.equal(roleOf('plasma-fire-rig'), 'fire');

    const boats = raw.cultures[0].boats;
    assert.deepEqual(boats.map((b: { id: string }) => b.id).sort(), ['hydrofoil-ferry', 'stealth-yacht']);
  });

  it('generates cyberpunk street names from pack.json streetNames config', async () => {
    const custom = (await loadCulture()).cultures[0].streetNames;
    assert.ok(custom && Array.isArray(custom.roots) && custom.roots.length >= 15);

    const xName = generatedStreetName('x:12:0', 'garden', 2099, custom);
    const zName = generatedStreetName('z:7:0', 'garden', 2099, custom);
    assert.ok(
      custom.xSuffixes.some((s: string) => xName.endsWith(` ${s}`)),
      `expected X street "${xName}" to use cyberpunk xSuffixes`,
    );
    assert.ok(
      custom.zSuffixes.some((s: string) => zName.endsWith(` ${s}`)),
      `expected Z street "${zName}" to use cyberpunk zSuffixes`,
    );
    assert.ok(
      custom.roots.some((r: string) => xName.startsWith(r)),
      `expected X street "${xName}" to start with a cyberpunk root`,
    );
  });

  it('packs cleanly into cityzen-culture-cyberpunk-2099.cart.png with pack.json, GLBs, SVGs, and billboards', async () => {
    const cartBytes = await readFile(path.join(PACK_DIR, 'cityzen-culture-cyberpunk-2099.cart.png'));
    const packBytes = await readCartFile(cartBytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json missing inside packed Cyberpunk cart');
    const packed = JSON.parse(new TextDecoder().decode(packBytes));
    assert.equal(packed.cultures[0].id, 'cyberpunk-2099');

    for (const rel of [
      'models/megacorp-hq.glb',
      'models/holo-nexus-tower.glb',
      'models/cyber-arcade.glb',
      'models/capsule-stack.glb',
      'models/skybridge-hab-tower.glb',
      'models/atmos-water-recycler.glb',
      'models/neon-zen-plaza.glb',
      'models/cyber-coupe.glb',
      'models/auto-cab.glb',
      'models/plasma-fire-rig.glb',
      'models/hydrofoil-ferry.glb',
      'models/stealth-yacht.glb',
      'models/neon-holo-lamp.glb',
      'icons/holo-spire.svg',
      'icons/megacorp.svg',
      'icons/hydrofoil.svg',
      'billboards/synthcore-cybernetics.png',
      'billboards/neon-noodle-bar.png',
      'billboards/apex-biotech.png',
    ]) {
      const asset = await readCartFile(cartBytes, rel, 2 << 20);
      assert.ok(asset && asset.byteLength > 100, `packed cart missing ${rel}`);
    }
  });
});
