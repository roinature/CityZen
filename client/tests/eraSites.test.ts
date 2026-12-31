import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, ZoneDensity, type Grid, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { planEraSites } = await import('../src/world/eraSites.ts');
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads, SIDES } = await import('../src/world/RoadSurface.ts');
const { prepareResidentialModel, registerDLCResidentialModel, unregisterDLCResidentialModel, setActiveCultureResidentialFilter } = await import('../src/world/ResidentialModels.ts');

const zone = (x: number, z: number, more: Partial<PlacedBuilding> = {}): PlacedBuilding => ({
  id: `z${x},${z}`, type: BuildingType.ZONE_RESIDENTIAL, position: { x, z }, placedBy: 'p', placedAt: 0,
  density: ZoneDensity.LOW, developmentLevel: 0, ...more });
const block = (x0: number, z0: number, w: number, d: number) => Array.from({ length: w * d }, (_, i) => zone(x0 + i % w, z0 + Math.floor(i / w)));
const HOMES = [{ id: 'cabin', w: 3, d: 3 }, { id: 'ranch', w: 4, d: 4 }];
const roll = (x: number, z: number) => ((x * 7 + z * 13) % 10) / 10;
const shut = { open: () => false, paved: () => false, roll };

/** Every tile is in one site, and no two sites share land. */
function assertShared(tiles: PlacedBuilding[], sites: ReturnType<typeof planEraSites>) {
  assert.deepEqual(sites.flatMap(s => s.tiles.map(t => t.id)).sort(), tiles.map(t => t.id).sort());
  const land = sites.flatMap(s => Array.from({ length: s.w * s.d }, (_, i) => `${s.x + i % s.w},${s.z + Math.floor(i / s.w)}`));
  assert.equal(new Set(land).size, land.length, 'sites do not overlap');
}

test('blocks of every size are shared out with no building squeezed onto a strip', () => {
  for (let w = 2; w <= 12; w++) for (let d = 2; d <= 9; d++) {
    const tiles = block(5, 5, w, d), sites = planEraSites(tiles, () => HOMES, shut);
    assertShared(tiles, sites);
    for (const s of sites) assert.ok(Math.min(s.w / s.model.w, s.d / s.model.d) >= 0.6, `${w}×${d}: ${s.model.id} on ${s.w}×${s.d}`);
  }
});

test('a single tile or a strip spreads over open land, towards the street, and never over anything else', () => {
  const paved = (_x: number, z: number) => z === 9;
  const [lone] = planEraSites([zone(20, 10)], () => HOMES, { open: (x, z) => z > 9 && x !== 21, paved, roll });
  assert.ok(lone.w >= 3 && lone.d >= 3);
  assert.equal(lone.z, 10, 'keeps its street front');
  assert.equal(lone.x + lone.w, 21, 'keeps off what is next door');
  const strip = block(5, 10, 9, 1), sites = planEraSites(strip, () => HOMES, { open: (_x, z) => z > 10, paved, roll });
  assertShared(strip, sites);
  assert.ok(sites.every(s => Math.min(s.w, s.d) >= 2));
});

test('a tile hemmed in joins the yard next door', () => {
  const tiles = [...block(5, 5, 3, 3), zone(8, 6)];
  const sites = planEraSites(tiles, () => [HOMES[0]], shut);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].tiles.length, 10);
});

test('a tile hemmed in by another zone joins its yard rather than getting a miniature', () => {
  // The tile's own models are too big for any site here, so only the yard next door is left.
  const mill = zone(8, 6, { type: BuildingType.ZONE_INDUSTRIAL });
  const tiles = [...block(5, 5, 3, 3), mill];
  const sites = planEraSites(tiles, t => t === mill ? [{ id: 'mill', w: 6, d: 6 }] : [HOMES[0]], shut);
  assertShared(tiles, sites);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].model.id, 'cabin');
});

test('a shop boxed in at a corner shares the land of the homes beside it', () => {
  const shop = zone(5, 5, { type: BuildingType.ZONE_COMMERCIAL });
  const tiles = [shop, ...block(5, 5, 6, 4).slice(1)];
  const sites = planEraSites(tiles, t => t === shop ? [{ id: 'store', w: 2, d: 2 }] : HOMES, shut);
  assertShared(tiles, sites);
  const store = sites.find(s => s.owner === shop)!;
  assert.deepEqual([store.w, store.d, store.tiles.length], [2, 2, 4]);
  assert.ok(sites.every(s => Math.min(s.w, s.d) >= 2));
});

test('a pack home is drawn whole once one of its tiles develops, and stays put as the rest do', () => {
  const source = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(3, 1, 3), new THREE.MeshStandardMaterial()));
  registerDLCResidentialModel('era-home', 'unused.glb', { w: 3, d: 3 }, 'era', 'residential');
  setActiveCultureResidentialFilter('era', true);
  try {
    const city = new CityBuildings();
    city['residentialModels'].set('era-home', SIDES.map((_, facing) => prepareResidentialModel(source, facing)));
    const roads = Array.from({ length: 12 }, (_, x) => zone(x, 4, { id: `r${x}`, type: BuildingType.ROAD_STREET }));
    const homes = block(2, 5, 3, 3);
    const lay = (levels: number[], tiles = homes, grid?: Grid) => {
      const placed = [...roads, ...tiles.map((t, i) => ({ ...t, developmentLevel: levels[i] ?? 0 }))];
      return city['layOut'](placed, indexRoads(placed), { style: CITY_STYLES.classic, skyline: 1, cultureId: 'era', grid });
    };
    assert.equal(lay([]).length, 0, 'nothing stands on land that is only zoned');
    const [first, ...others] = lay([0, 0, 0, 0, 1]);
    assert.equal(others.length, 0);
    assert.deepEqual(first.cells, { x: 2, z: 5, w: 3, d: 3 });
    assert.ok(Math.min(first.w, first.d) > 2.4, `low-density home is ${first.w} wide`);
    const [grown] = lay([3, 1, 2, 1, 1, 1, 3, 1, 1]);
    for (const key of ['key', 'x', 'z', 'w', 'd', 'h'] as const) assert.equal(grown[key], first[key], key);

    // Alone among empty land it has as much of it, and the land it covers is known.
    const grid: Grid = Array.from({ length: 12 }, (_, x) => Array.from({ length: 12 }, (_, z) =>
      ({ buildingId: z === 4 ? `r${x}` : x === 6 && z === 5 ? 'z6,5' : null })));
    const [alone] = lay([1], [zone(6, 5)], grid);
    assert.ok(Math.min(alone.w, alone.d) > 2.4);
    const placed = [...roads, zone(6, 5, { developmentLevel: 1 })];
    city.rebuild(placed, indexRoads(placed), { style: CITY_STYLES.classic, skyline: 1, cultureId: 'era', grid });
    assert.equal(city.getSpreadLand(grid).size, 8);
    assert.equal(city.group.getObjectByName('complex-entries'), undefined, 'a pack model has its own door');
    assert.ok(city.group.children.every(c => c.name === 'zone-tints' || c.name.startsWith('era-home')), 'and nothing else is drawn with it');
    assert.equal(city.getFootprints()[0].entrance?.label, 'house');
    // Anything built on that land takes it back.
    grid[7][6].buildingId = grid[5][6].buildingId = 'park';
    const [tight] = lay([1], [zone(6, 5)], grid);
    assert.ok(tight.cells!.w === 1);
  } finally {
    unregisterDLCResidentialModel('era-home');
    setActiveCultureResidentialFilter(undefined);
  }
});
