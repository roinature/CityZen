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

const PACK_DIR = path.resolve(import.meta.dirname, '../../dlc/ancient-greece');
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

describe('Ancient Greece (450 BCE) DLC Pack', () => {
  it('passes validateCultureConfig with zero errors and all referenced GLBs and icons on disk', async () => {
    const raw = await loadCulture();
    assert.equal(Array.isArray(raw.cultures), true);
    assert.equal(raw.cultures.length, 1);

    const culture = raw.cultures[0];
    assert.equal(culture.id, 'ancient-greece');
    assert.equal(culture.name, 'Ancient Greece');
    assert.equal(culture.eraLabel, 'Classical Age');
    assert.equal(culture.startYear, -450);
    assert.equal(culture.currencySymbol, 'Δ');
    assert.equal(formatCalendarYear(1, culture.startYear), '450 BC');
    assert.equal(culture.townNames.length, 12);
    assert.equal(new Set(culture.townNames).size, 12);
    for (const name of ['Athens', 'Sparta', 'Corinth', 'Delphi', 'Olympia', 'Rhodes', 'Syracuse', 'Miletus', 'Thebes', 'Epidaurus', 'Knossos', 'Delos']) {
      assert.ok(culture.townNames.includes(name), `missing town name ${name}`);
    }

    const files = await listRelativeFiles(PACK_DIR);
    const errors = validateCultureConfig(culture, VALID_TYPES, files);
    assert.deepEqual(errors, [], `unexpected validation errors: ${errors.join('; ')}`);

    const glbs = files.filter(f => f.startsWith('models/') && f.endsWith('.glb'));
    const icons = files.filter(f => f.startsWith('icons/') && f.endsWith('.webp'));
    assert.equal(glbs.length, 24, 'expected 24 Ancient Greece GLB models');
    assert.equal(icons.length, 35, 'expected 35 custom Ancient Greece colour icons');
    assert.equal(files.some(f => f.startsWith('billboards/')), false, 'pre-industrial pack ships no billboards');

    for (const f of glbs) {
      const bytes = await readFile(path.join(PACK_DIR, f));
      assert.ok(bytes.byteLength > 500, `${f} unexpectedly small`);
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF', `${f} is not a binary glTF`);
    }

    const expectedModels = [
      'attic-cottage', 'courtyard-oikos', 'artisan-stoa-house', 'archon-villa',
      'bouleuterion-hall', 'parthenon-temple', 'epidaurus-theater', 'agora-stoa-museum', 'olympic-stadium', 'areopagus-court',
      'hoplite-garrison', 'cistern-fire-watch', 'asclepeion-sanctuary', 'plato-academy', 'marble-fountain-house', 'olive-laurel-grove',
      'amphora-handcart', 'olive-ox-cart', 'greek-chariot', 'hoplite-patrol-chariot', 'water-amphora-wagon',
      'greek-trireme', 'aegean-merchant-galley', 'greek-tripod-lamp',
    ].map(n => `models/${n}.glb`);
    for (const m of expectedModels) assert.ok(glbs.includes(m), `missing model ${m}`);
  });

  it('ships distinct colour building and tool icons with no generic service-group fallback', async () => {
    const files = (await listRelativeFiles(PACK_DIR)).filter(f => f.startsWith('icons/'));
    assert.equal(files.length, 28);
    for (const f of files) {
      const bytes = await readFile(path.join(PACK_DIR, f));
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', f);
      assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', f);
    }
    const culture = (await loadCulture()).cultures[0];
    const { getCultureToolIcon, serviceCategories } = await import('../src/ui/cultureToolbar.ts');
    const buildingIcons = Object.values(culture.buildingOverrides as Record<string, { icon: string }>).map(entry => entry.icon);
    assert.equal(buildingIcons.length, 32);
    assert.equal(new Set(buildingIcons).size, 31, 'each building button has distinct artwork, but the wall shares the command tower');
    for (const icon of [
      ...buildingIcons,
      ...(['pointer', 'bulldoze', 'terrain'] as const).map(tool => getCultureToolIcon(tool, culture)),
      ...serviceCategories(culture).map(group => group.icon),
      ...Object.values(culture.toolbar.categories as Record<string, { icon: string }>).map(entry => entry.icon),
    ]) {
      assert.match(icon, /^icons\/[^/]+\.webp$/);
      assert.ok(files.includes(icon), icon);
    }
    assert.equal(culture.toolbar.categories.Services.label, 'Polis & Agora');
  });

  it('enforces pre-industrial Classical Age rules, tripod lamp street furniture, and keeps the harbor open', async () => {
    const culture = (await loadCulture()).cultures[0];
    const rules = culture.rules;

    assert.equal(rules.requiresPower, false);
    assert.equal(rules.requiresWater, true);
    assert.equal(rules.requiresSewage, false);
    assert.equal(rules.roadVehicles, true);
    assert.equal(rules.boats, true);
    assert.equal(rules.railTraffic, false);
    assert.equal(rules.airTraffic, false);
    assert.equal(rules.billboards, false);
    assert.equal(rules.roadMarkings, false);
    assert.equal(rules.trafficSignals, false);
    assert.equal(rules.pitchedRoofs, true);
    assert.equal(rules.aqueducts ?? false, false, 'above-ground aqueducts stay exclusive to Imperial Rome');
    assert.equal(hasRoadMarkings(rules), false);
    assert.equal(hasTrafficSignals(rules), false);

    const sf = resolveStreetFurniture(rules);
    assert.equal(sf.style, 'lantern');
    assert.equal(sf.lampModel, 'models/greek-tripod-lamp.glb');
    assert.equal(sf.hideModernProps, true);

    assert.equal(culture.waterworksModels.tower, 'models/marble-fountain-house.glb');
    assert.equal(culture.waterworksModels.pump, 'models/marble-fountain-house.glb');

    const townStub = {
      cultureId: culture.id,
      eraRules: rules,
      disabledBuildings: culture.disabledBuildings,
    };
    for (const bt of [
      BuildingType.GOV_CITY_HALL,
      BuildingType.TOUR_LANDMARK,
      BuildingType.ART_THEATER,
      BuildingType.WATER_TOWER,
      BuildingType.WATERFRONT_DOCK,
      BuildingType.TRANS_HARBOR,
      BuildingType.PARK,
    ]) {
      assert.equal(isBuildingAllowedInEra(bt, townStub), true, `${bt} should be allowed in the Classical Age`);
    }
    for (const bt of [
      BuildingType.ROAD_HIGHWAY,
      BuildingType.RAIL_TRACK,
      BuildingType.ENERGY_COAL_PLANT,
      BuildingType.ENERGY_NUCLEAR_PLANT,
      BuildingType.TRANS_AIRPORT,
      BuildingType.TRANS_SMALL_AIRPORT,
      BuildingType.WATER_SEWAGE_PLANT,
    ]) {
      assert.equal(isBuildingAllowedInEra(bt, townStub), false, `${bt} should be disabled in the Classical Age`);
    }

    const residential = culture.buildings.filter((b: { kind?: string }) => b.kind === 'residential');
    assert.equal(residential.length, 4);
    assert.equal(culture.exclusiveResidentialModels, true);

    const byType = new Map<string, string>();
    for (const b of culture.buildings) if (b.buildingType) byType.set(b.buildingType, b.file);
    assert.equal(byType.get('gov_city_hall'), 'models/bouleuterion-hall.glb');
    assert.equal(byType.get('tour_landmark'), 'models/parthenon-temple.glb');
    assert.equal(byType.get('tour_stadium'), 'models/olympic-stadium.glb');
    assert.equal(byType.get('park'), 'models/olive-laurel-grove.glb');
  });

  it('registers the culture and resolves it per town without affecting other towns', async () => {
    const culture = (await loadCulture()).cultures[0];
    assert.equal(getCulture('ancient-greece'), undefined);
    try {
      registerCulture(culture);
      assert.equal(getCulture('ancient-greece')?.name, 'Ancient Greece');
      assert.equal(resolveTownCulture('ancient-greece').id, 'ancient-greece');
      assert.equal(resolveTownCulture('ancient-greece').startYear, -450);
      assert.equal(resolveTownCulture(undefined).id, 'modern');
      assert.equal(resolveTownCulture('some-unmounted-era').id, 'modern');

      setActiveCulture('ancient-greece');
      assert.equal(getActiveCulture().id, 'ancient-greece');
      setActiveCulture('modern');
      assert.equal(resolveTownCulture('ancient-greece').id, 'ancient-greece');
    } finally {
      setActiveCulture('modern');
      unregisterCulture('ancient-greece');
    }
    assert.equal(getCulture('ancient-greece'), undefined);
    assert.equal(resolveTownCulture('ancient-greece').id, 'modern');
  });

  it('ships 5 period vehicles with hasLights: false, police/fire roles, and the trireme & merchant galley', async () => {
    const raw = await loadCulture();
    const vehicles = raw.cultures[0].vehicles;
    assert.equal(vehicles.length, 10);
    assert.deepEqual(
      vehicles.map((v: { id: string }) => v.id).sort(),
      ['agora-handcart-omnibus', 'amphora-handcart', 'asclepius-healer-wagon', 'greek-chariot', 'hire-chariot', 'hoplite-patrol-chariot', 'kopros-refuse-cart', 'marble-ox-wagon', 'olive-ox-cart', 'water-amphora-wagon'],
    );
    for (const v of vehicles) {
      assert.equal(v.hasLights, false, `expected vehicle "${v.id}" to have hasLights: false`);
      assert.ok(v.lengthMeters > 3 && v.lengthMeters < 9, `unexpected lengthMeters for "${v.id}"`);
    }
    const roleOf = (id: string) => vehicles.find((v: { id: string }) => v.id === id)?.serviceRole;
    assert.equal(roleOf('hoplite-patrol-chariot'), 'police');
    assert.equal(roleOf('water-amphora-wagon'), 'fire');
    assert.equal(raw.cultures[0].exclusiveVehicles, true);

    const boats = raw.cultures[0].boats;
    assert.deepEqual(boats.map((b: { id: string }) => b.id).sort(), ['aegean-merchant-galley', 'greek-trireme']);
    assert.equal(raw.cultures[0].exclusiveBoats, true);
  });

  it('draws every road vehicle with walking animals or people, on wheels that roll', async () => {
    for (const v of (await loadCulture()).cultures[0].vehicles) {
      const bytes = await readFile(path.join(PACK_DIR, v.file));
      const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
      const nodes: Array<{ name?: string; mesh?: number; children?: number[] }> = gltf.nodes;
      const front = nodes.find(n => n.name === 'joint-horse');
      assert.ok(front, `"${v.id}" has nobody ahead of its hitch`);
      const walkers = (front.children ?? []).filter(i => {
        const mesh = gltf.meshes[nodes[i].mesh ?? -1];
        return mesh?.extras?.targetNames?.includes('walk7') && mesh.primitives[0].targets?.length === 8;
      });
      assert.ok(walkers.length >= (v.drawnBy === 'human' ? 1 : 2), `"${v.id}" is not drawn by a walking ${v.drawnBy}`);
      assert.ok(nodes.some(n => n.name === 'axle-1'), `"${v.id}" has no rolling wheels`);
    }
  });

  it('generates Classical Greek street names from pack.json streetNames config', async () => {
    const custom = (await loadCulture()).cultures[0].streetNames;
    assert.ok(custom && Array.isArray(custom.roots) && custom.roots.length >= 15);

    const xName = generatedStreetName('x:12:0', 'garden', -450, custom);
    const zName = generatedStreetName('z:7:0', 'garden', -450, custom);
    assert.ok(
      custom.xSuffixes.some((s: string) => xName.endsWith(` ${s}`)),
      `expected X street "${xName}" to use Greek xSuffixes`,
    );
    assert.ok(
      custom.zSuffixes.some((s: string) => zName.endsWith(` ${s}`)),
      `expected Z street "${zName}" to use Greek zSuffixes`,
    );
    assert.ok(
      custom.roots.some((r: string) => xName.startsWith(r)),
      `expected X street "${xName}" to start with a Greek root`,
    );
  });

  it('packs cleanly with matching toolbar mappings, GLBs, and every colour icon', async () => {
    const cartBytes = await readFile(path.join(PACK_DIR, 'cityzen-culture-ancient-greece.cart.png'));
    const packBytes = await readCartFile(cartBytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json missing inside packed Ancient Greece cart');
    const packed = JSON.parse(new TextDecoder().decode(packBytes));
    assert.equal(packed.cultures[0].id, 'ancient-greece');
    const source = (await loadCulture()).cultures[0];
    assert.deepEqual(packed.cultures[0].toolbar, source.toolbar);
    assert.deepEqual(packed.cultures[0].buildingOverrides, source.buildingOverrides);

    for (const rel of [
      'models/bouleuterion-hall.glb',
      'models/parthenon-temple.glb',
      'models/epidaurus-theater.glb',
      'models/attic-cottage.glb',
      'models/courtyard-oikos.glb',
      'models/olive-laurel-grove.glb',
      'models/marble-fountain-house.glb',
      'models/greek-chariot.glb',
      'models/water-amphora-wagon.glb',
      'models/greek-trireme.glb',
      'models/aegean-merchant-galley.glb',
      'models/greek-tripod-lamp.glb',
      ...(await listRelativeFiles(PACK_DIR)).filter(f => f.startsWith('icons/') && f.endsWith('.webp')),
    ]) {
      const asset = await readCartFile(cartBytes, rel, 2 << 20);
      assert.ok(asset && asset.byteLength > 100, `packed cart missing ${rel}`);
      if (rel.startsWith('icons/')) {
        assert.deepEqual(Buffer.from(asset), await readFile(path.join(PACK_DIR, rel)), rel);
      }
    }
  });
});
