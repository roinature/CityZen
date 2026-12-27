import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import {
  BuildingType, createEmptyGrid, loadSiteRegion, setGridBuilding, setSiteRegionLoader,
  type CityState, type PlacedBuilding, type TilePosition, type WorldState,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};
console.warn = () => {};

const { RegionView } = await import('../src/world/RegionView.ts');
const { RegionCountryside } = await import('../src/world/RegionCountryside.ts');
const { distantTownCutouts, setDistantTownCutouts, onDistantTownCutouts } = await import('../src/world/distantTownGround.ts');
const { regionApron, REGION_GROUND_LIFT } = await import('../src/world/regionGround.ts');
const { tileField } = await import('../src/world/tileFields.ts');
const { setTerrainRelief } = await import('../src/world/terrainScale.ts');

const SITE = 'judean-hills';
const SIZE = 64;
setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`../public/terrain/${id}.bin`, import.meta.url))));
await loadSiteRegion(SITE);
setTerrainRelief(100);

interface Tile {
  key: string; dx: number; dz: number; tile: TilePosition; group: THREE.Group;
  ground: THREE.Mesh; field: unknown; preview?: boolean; skirt?: THREE.Mesh;
  town?: { renderer: { isDistant(): boolean }; group: THREE.Group };
}

function town(id: string, tile: TilePosition): CityState {
  const buildings: PlacedBuilding[] = [];
  const grid = createEmptyGrid();
  for (let x = 10; x < 50; x++) {
    const road: PlacedBuilding = { id: `road-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 30 }, placedBy: 'p', placedAt: 0, orientation: 'EW' };
    buildings.push(road);
    setGridBuilding(grid, road);
  }
  const house: PlacedBuilding = { id: 'house', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 20, z: 28 }, placedBy: 'p', placedAt: 0 };
  buildings.push(house);
  setGridBuilding(grid, house);
  return { id, name: id, ownerId: 'p', siteId: SITE, tile, resources: {}, grid, buildings } as unknown as CityState;
}

function worldOf(towns: Map<string, CityState>, extra: { siteId: string; tile: TilePosition }[] = []): WorldState {
  return {
    cities: [
      ...[...towns.values()].map(t => ({ cityId: t.id, name: t.name, ownerId: 'p', siteId: SITE, tile: t.tile })),
      ...extra.map((e, i) => ({ cityId: `elsewhere-${i}`, name: 'elsewhere', ownerId: 'q', siteId: e.siteId, tile: e.tile })),
    ],
  } as unknown as WorldState;
}

const tilesOf = (view: InstanceType<typeof RegionView>) => (view as unknown as { tiles: Tile[] }).tiles;
const distantOf = (view: InstanceType<typeof RegionView>) => (view as unknown as { distantTiles: Tile[] }).distantTiles;
const at = (tiles: Tile[], dx: number, dz: number) => tiles.find(t => t.dx === dx && t.dz === dz);

function setup(places: Record<string, TilePosition>) {
  const towns = new Map(Object.entries(places).map(([id, tile]) => [id, town(id, tile)]));
  const view = new RegionView(new THREE.Group());
  const go = (id: string, world = worldOf(towns)) => view.setActive(towns.get(id)!, world, other => towns.get(other) ?? null);
  return { towns, view, go };
}

test('towns beyond the 5×5 window are drawn as grounded impostor previews; empty land there is not', () => {
  const { view, go } = setup({
    home: { tx: 0, tz: 0 },
    west: { tx: -5, tz: 0 },
    far: { tx: 4, tz: -3 },
    near: { tx: 2, tz: 0 },
  });
  try {
    go('home');
    assert.equal(tilesOf(view).length, 24, 'the 5×5 window is unchanged');
    const distant = distantOf(view);
    assert.deepEqual(distant.map(t => [t.dx, t.dz]).sort(), [[-5, 0], [4, -3]].sort());
    for (const [dx, dz] of [[-5, 0], [4, -3]]) {
      const tile = at(distant, dx, dz)!;
      assert.deepEqual(tile.group.position.toArray(), [dx * SIZE, 0, dz * SIZE]);
      assert.ok(tile.town, 'the distant town is drawn');
      assert.ok(tile.preview);
      assert.ok(tile.field, 'on its own terrain');
      assert.equal(tile.town!.renderer.isDistant(), true, 'drawn as its impostor');
      assert.ok(tile.group.visible);
      let impostor = false;
      tile.town!.group.traverse(o => { if (o.name === 'town-impostor') impostor = true; });
      assert.ok(impostor, 'its impostor is built');
      assert.ok(tile.skirt, 'a skirt joins it to the countryside');
    }
    assert.equal(at(tilesOf(view), 2, 0)!.town !== undefined, true);
    assert.deepEqual([...distantTownCutouts()].map(c => [c.dx, c.dz]).sort(), [[-5, 0], [4, -3]].sort());
    // Clicking a distant preview goes to that town.
    assert.equal(view.townAt(-4.5 * SIZE, 0.5 * SIZE)?.cityId, 'west');
    assert.equal(view.tileAt(4.5 * SIZE, -2.5 * SIZE)?.town?.cityId, 'far');
    // Empty land far out is not a tile.
    assert.equal(view.tileAt(-3.5 * SIZE, 3.5 * SIZE), null);
    view.update(0.016, false, { x: 32, z: 32 });
    assert.equal(at(distantOf(view), -5, 0)!.town!.renderer.isDistant(), true, 'still an impostor after a frame');
  } finally {
    view.clear();
  }
});

test('a newly founded distant town appears, and towns on other sites do not', () => {
  const { view, go, towns } = setup({ home: { tx: 0, tz: 0 } });
  try {
    go('home');
    assert.equal(distantOf(view).length, 0);
    towns.set('new', town('new', { tx: 6, tz: 2 }));
    go('home', worldOf(towns, [{ siteId: 'other-site', tile: { tx: 7, tz: 7 } }]));
    assert.deepEqual(distantOf(view).map(t => [t.dx, t.dz]), [[6, 2]]);
    towns.delete('new');
    const before = distantOf(view)[0];
    let disposed = false;
    before.ground.geometry.addEventListener('dispose', () => { disposed = true; });
    go('home');
    assert.equal(distantOf(view).length, 0);
    assert.ok(disposed, 'a removed preview frees its ground');
    assert.equal(distantTownCutouts().length, 0);
  } finally {
    view.clear();
  }
});

test('switching the active town moves previews along and reuses them without rebuilding', () => {
  const { view, go } = setup({
    home: { tx: 0, tz: 0 },
    west: { tx: -5, tz: 0 },
    far: { tx: 4, tz: -3 },
    mid: { tx: 1, tz: 0 },
  });
  try {
    go('home');
    let west = at(distantOf(view), -5, 0)!;
    const far = at(distantOf(view), 4, -3)!;
    const farRenderer = far.town!.renderer;
    const westRenderer = west.town!.renderer;

    go('west');
    // west is home now: the old home is 5 east, far is 9 east and 3 north, both previews.
    assert.ok(at(distantOf(view), 5, 0)?.town, 'the old home is a preview now');
    assert.ok(at(distantOf(view), 5, 0)!.preview);
    assert.ok(at(distantOf(view), 9, -3) === far, 'a preview stays a preview, moved');
    assert.deepEqual(far.group.position.toArray(), [9 * SIZE, 0, -3 * SIZE]);
    assert.ok(far.town!.renderer === farRenderer);
    assert.equal(tilesOf(view).length, 24);
    assert.equal(distantOf(view).some(t => t.dx === 0 && t.dz === 0), false, 'the town on screen is not drawn twice');

    go('home');
    assert.ok(at(distantOf(view), -5, 0)?.town, 'west is drawn again once left');
    west = at(distantOf(view), -5, 0)!;
    const westAgain = west.town!.renderer;

    go('mid');
    // From mid (1, 0): west is 6 west, far is 3 east and 3 north, home is 1 west.
    assert.ok(at(distantOf(view), -6, 0) === west, 'the preview is reused');
    assert.ok(west.town!.renderer === westAgain);
    assert.ok(at(distantOf(view), 3, -3) === far);
    assert.equal(tilesOf(view).length, 24);

    go('home');
    assert.ok(at(distantOf(view), -5, 0) === west);
    assert.ok(at(distantOf(view), 4, -3) === far);
    assert.deepEqual(west.group.position.toArray(), [-5 * SIZE, 0, 0]);
  } finally {
    view.clear();
  }
});

test('a town crossing the window edge is promoted to a full region tile and demoted back', () => {
  const { view, go } = setup({ home: { tx: 0, tz: 0 }, edge: { tx: 3, tz: 0 }, mid: { tx: 1, tz: 0 } });
  try {
    go('home');
    const edge = at(distantOf(view), 3, 0)!;
    assert.ok(edge?.town);
    go('mid');
    // From mid (1,0), edge is at dx 2: inside the window.
    const promoted = at(tilesOf(view), 2, 0)!;
    assert.ok(promoted === edge, 'reused');
    assert.ok(!promoted.preview);
    assert.equal(promoted.skirt, undefined, 'no skirt inside the window');
    assert.equal(distantOf(view).some(t => t === edge), false);
    assert.equal(tilesOf(view).length, 24);
    go('home');
    const demoted = at(distantOf(view), 3, 0)!;
    assert.ok(demoted === edge, 'demoted back to a preview, reused');
    assert.ok(demoted.preview);
    assert.equal(demoted.town!.renderer.isDistant(), true);
    assert.equal(tilesOf(view).length, 24);
  } finally {
    view.clear();
  }
});

test('the countryside leaves the distant towns\' ground open', () => {
  const { view, go } = setup({ home: { tx: 0, tz: 0 }, west: { tx: -5, tz: 0 } });
  const countryside = new RegionCountryside(new THREE.Scene());
  onDistantTownCutouts(() => countryside.refresh());
  try {
    const tiles = [{ dx: 0, dz: 0, field: tileField(SITE, { tx: 0, tz: 0 }, 1), lift: 0 }];
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (dx || dz) {
      tiles.push({ dx, dz, field: tileField(SITE, { tx: dx, tz: dz }, 1), lift: REGION_GROUND_LIFT });
    }
    setDistantTownCutouts([]);
    countryside.show(SITE, { tx: 0, tz: 0 }, tiles);
    const apronMesh = countryside.group.getObjectByName('region-apron') as THREE.Mesh;
    const covers = (x: number, z: number) => {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 500, z), new THREE.Vector3(0, -1, 0));
      countryside.group.updateMatrixWorld(true);
      return ray.intersectObject(apronMesh, false).length > 0;
    };
    const spot: [number, number] = [-4.5 * SIZE, 0.5 * SIZE];
    assert.ok(covers(...spot), 'before, the countryside covers the distant tile');
    go('home');
    assert.ok(!covers(...spot), 'the distant town\'s tile is cut out');
    assert.ok(covers(-4.5 * SIZE, 1.5 * SIZE), 'the land beside it stays');
    assert.ok(covers(-2.5 * SIZE, 0.5 * SIZE), 'and so does the land between');
    view.clear();
    assert.ok(covers(...spot), 'cleared, the countryside closes again');
  } finally {
    view.clear();
  }
});
