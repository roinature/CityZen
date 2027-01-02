import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads, SIDES } = await import('../src/world/RoadSurface.ts');
const { registerExtraModel } = await import('../src/world/ExtraModels.ts');
const { MODERN_MODELS, planModernSites } = await import('../src/world/modernSites.ts');
const { BASE_GAME_ONLY } = await import('../src/world/ResidentialModels.ts');
const { hasServiceModel } = await import('../src/world/ServiceModels.ts');

const lot = (type: BuildingType, x: number, z: number, more: Partial<PlacedBuilding> = {}): PlacedBuilding =>
  ({ id: `${x},${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0, ...more });
/** Blocks of six by four between streets, `from` to `to` across. */
function town(from: number, to: number, type: BuildingType, density: ZoneDensity, more: Partial<PlacedBuilding> = {}): PlacedBuilding[] {
  const lots: PlacedBuilding[] = [];
  for (let x = from; x <= to; x++) for (let z = 0; z <= 40; z++) {
    lots.push(x % 7 === 0 || z % 5 === 0 ? lot(BuildingType.ROAD_STREET, x, z) : lot(type, x, z, { density, developmentLevel: 3, ...more }));
  }
  return lots;
}
const roll = (x: number, z: number, salt: number) => {
  const v = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
const plan = (lots: PlacedBuilding[]) => {
  const roads = new Set(lots.filter(b => b.type === BuildingType.ROAD_STREET).map(b => b.id));
  return planModernSites(lots, { taken: () => false, paved: (x, z) => roads.has(`${x},${z}`), roll });
};
const names = (sites: ReturnType<typeof plan>) => sites.map(s => `${s.model.id}@${s.x},${s.z}:${s.facing}`).sort();

test('modern sites keep to their zone, face a street and leave most of the town alone', () => {
  for (const [type, density] of [[BuildingType.ZONE_COMMERCIAL, ZoneDensity.MEDIUM], [BuildingType.ZONE_COMMERCIAL, ZoneDensity.HIGH], [BuildingType.ZONE_INDUSTRIAL, ZoneDensity.MEDIUM]] as const) {
    const lots = town(0, 70, type, density), sites = plan(lots), used = new Set<string>();
    for (const site of sites) {
      assert.equal(site.model.type, type);
      assert.ok(site.model.densities.includes(density));
      assert.equal(site.tiles.length, site.w * site.d);
      for (const tile of site.tiles) { assert.ok(!used.has(tile.id), 'one building to a lot'); used.add(tile.id); }
      const [dx, dz] = SIDES[site.facing];
      const before = { x: dx > 0 ? site.x + site.w : site.x + dx, z: dz > 0 ? site.z + site.d : site.z + dz };
      assert.ok(before.x % 7 === 0 || before.z % 5 === 0, `${site.model.id} looks onto a street`);
    }
    const share = used.size / lots.filter(b => b.type === type).length;
    assert.ok(share > 0.1 && share < 0.45, `${type} ${density}: ${share}`);
    const expected = MODERN_MODELS.filter(m => m.type === type && m.densities.includes(density)).map(m => m.id);
    assert.deepEqual([...new Set(sites.map(s => s.model.id))].sort(), expected.sort());
  }
});

test('mansions are rare, and low-density shops get none of the models', () => {
  const homes = plan(town(0, 70, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW));
  assert.ok(homes.length <= 4, `${homes.length} mansions`);
  assert.deepEqual(plan(town(0, 70, BuildingType.ZONE_COMMERCIAL, ZoneDensity.LOW)), []);
});

test('places of worship stand apart among denser homes, each kind somewhere', () => {
  const kinds = MODERN_MODELS.filter(m => m.worship).map(m => m.id), seen = new Set<string>();
  for (const density of [ZoneDensity.MEDIUM, ZoneDensity.HIGH]) {
    const lots = town(0, 210, BuildingType.ZONE_RESIDENTIAL, density), sites = plan(lots);
    const land = sites.reduce((n, s) => n + s.w * s.d, 0) / lots.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL).length;
    assert.ok(sites.length > 5 && land < 0.1, `${sites.length} sites on ${land} of the land`);
    for (const site of sites) {
      assert.ok(site.model.worship);
      seen.add(site.model.id);
      for (const other of sites) assert.ok(other === site || Math.max(Math.abs(other.x - site.x), Math.abs(other.z - site.z)) >= 12);
    }
  }
  assert.deepEqual([...seen].sort(), kinds.sort());
});

test('neither growth nor newer zones move a modern site', () => {
  const old = town(14, 42, BuildingType.ZONE_COMMERCIAL, ZoneDensity.MEDIUM), before = names(plan(old));
  assert.ok(before.length > 3);
  const grown = old.map((b, i) => ({ ...b, developmentLevel: i % 4 }));
  assert.deepEqual(names(plan(grown)), before);
  const later = { placedAt: 5 };
  const wider = [...town(0, 13, BuildingType.ZONE_COMMERCIAL, ZoneDensity.MEDIUM, later), ...old, ...town(43, 70, BuildingType.ZONE_COMMERCIAL, ZoneDensity.MEDIUM, later)];
  const after = new Set(names(plan(wider)));
  for (const site of before) assert.ok(after.has(site), `${site} stays`);
});

test('a town lays out modern sites only once grown, in the modern era, with the models to draw', () => {
  const lots = town(0, 42, BuildingType.ZONE_COMMERCIAL, ZoneDensity.HIGH), city = new CityBuildings();
  const keys = (buildings: PlacedBuilding[], more = {}) => city['layOut'](buildings, indexRoads(buildings), { style: CITY_STYLES.classic, skyline: 1, ...more })
    .filter(u => u.key.startsWith('modern:')).length;
  assert.equal(keys(lots, { assumeModels: true }), 0, 'without the pack there are none');
  const tower = MODERN_MODELS.filter(m => m.densities.includes(ZoneDensity.HIGH) && m.type === BuildingType.ZONE_COMMERCIAL);
  for (const { id } of tower) registerExtraModel(id, 'pack', `${id}.glb`);
  assert.ok(keys(lots, { assumeModels: true }) > 0);
  assert.equal(keys(lots), 0, 'without models every site is built up as before');
  assert.equal(keys(lots.map(b => b.developmentLevel ? { ...b, developmentLevel: 1 } : b), { assumeModels: true }), 0);
  assert.equal(keys(lots, { assumeModels: true, cultureId: 'medieval-europe' }), 0);
  assert.equal(keys(lots, { assumeModels: true, cultureId: BASE_GAME_ONLY }), 0);
  assert.equal(keys(lots, { assumeModels: true, eraRules: { maxBuildingHeight: 2 } }), 0);
});

test('only the modern city has the imported gas station', () => {
  assert.equal(hasServiceModel(BuildingType.GAS_STATION), true);
  assert.equal(hasServiceModel(BuildingType.GAS_STATION, 'early-israel-1933-1950'), false);
});

for (const id of [...MODERN_MODELS.map(m => m.id), 'gas-station']) test(`${id} is one light mesh on the ground`, async () => {
  const bytes = await readFile(new URL(id === 'gas-station' ? `../public/models/tripo-buildings/${id}.glb` : `../../dlc/modern-extras/models/${id}.glb`, import.meta.url));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  assert.ok(bytes.length < 1.6e6, `${bytes.length} bytes`);
  assert.equal(gltf.meshes.length, 1);
  assert.equal(gltf.materials.length, 1);
  assert.ok(gltf.images.every((image: { mimeType: string }) => image.mimeType === 'image/webp'));
  assert.ok(Math.abs(gltf.accessors[0].min[1]) < 1e-3);
});
