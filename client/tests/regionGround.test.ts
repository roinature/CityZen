import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import {
  BuildingType, TRUE_TERRAIN_SCALE, buildHeightField, createEmptyGrid, loadSiteRegion, setGridBuilding, setSiteRegionLoader,
  type CityState, type HeightField, type PlacedBuilding, type TilePosition, type WorldState,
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
// Node can't fetch the imported models; the procedural stand-ins are what this test draws.
console.warn = () => {};

import type { Woods } from '../src/world/Woods.ts';

const { RegionView } = await import('../src/world/RegionView.ts');
const { setTerrainRelief } = await import('../src/world/terrainScale.ts');

const SITE = 'judean-hills';
const TERRAIN_DIR = new URL('../public/terrain/', import.meta.url);
setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`${id}.bin`, TERRAIN_DIR))));
await loadSiteRegion(SITE);

interface Tile {
  dx: number; dz: number; tile: TilePosition; group: THREE.Group;
  ground: THREE.Mesh<THREE.PlaneGeometry>; field: HeightField | null;
  town?: { renderer: { getGround(): HeightField | null; getDeckGround(): HeightField | null } };
}

function town(id: string, tile: TilePosition): CityState {
  const buildings: PlacedBuilding[] = [];
  const grid = createEmptyGrid();
  for (let x = 10; x < 50; x++) {
    const road: PlacedBuilding = { id: `road-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 30 }, placedBy: 'p', placedAt: 0, orientation: 'EW' };
    buildings.push(road);
    setGridBuilding(grid, road);
  }
  return { id, name: id, ownerId: 'p', siteId: SITE, tile, resources: {}, grid, buildings } as unknown as CityState;
}

function setUp(others: Record<string, TilePosition> = { north: { tx: 0, tz: -1 } }) {
  const home = town('home', { tx: 0, tz: 0 });
  const towns = new Map(Object.entries(others).map(([id, tile]) => [id, town(id, tile)]));
  const world = {
    updatedAt: 1,
    cities: [
      { cityId: 'home', ownerId: 'p', siteId: SITE, tile: { tx: 0, tz: 0 } },
      ...Object.entries(others).map(([cityId, tile]) => ({ cityId, name: cityId, ownerId: 'p', siteId: SITE, tile })),
    ],
  } as unknown as WorldState;
  const view = new RegionView(new THREE.Group());
  view.setActive(home, world, id => towns.get(id) ?? null);
  const tiles = (view as unknown as { tiles: Tile[] }).tiles;
  return { view, tiles };
}

/** Ground y of every vertex of a tile's mesh, against its own field. */
function worstGroundError(tile: Tile, field: HeightField): number {
  const p = tile.ground.geometry.attributes.position;
  let worst = 0;
  for (let i = 0; i < p.count; i++) {
    worst = Math.max(worst, Math.abs(p.getY(i) - field.heightAt(p.getX(i) + 32, p.getZ(i) + 32)));
  }
  return worst;
}

test('neighbouring tiles lie on their own terrain and meet the town on screen', () => {
  setTerrainRelief(100);
  const { view, tiles } = setUp();
  try {
    // Every other tile of the region, five across.
    assert.equal(tiles.length, 24);
    const home = buildHeightField(SITE, undefined, { scale: TRUE_TERRAIN_SCALE });
    for (const tile of tiles) {
      assert.ok(tile.field, `tile ${tile.dx},${tile.dz} is raised`);
      assert.deepEqual(tile.field.cornerY, buildHeightField(SITE, tile.tile, { scale: TRUE_TERRAIN_SCALE }).cornerY);
      assert.ok(worstGroundError(tile, tile.field) < 1e-5);
    }
    // The eastern tile's west edge is the town's east edge.
    const east = tiles.find(t => t.dx === 1 && t.dz === 0)!;
    for (const z of [0, 11.5, 32, 63]) assert.ok(Math.abs(east.field!.heightAt(0, z) - home.heightAt(64, z)) < 1e-6);
  } finally {
    view.clear();
  }
});

test('a neighbouring town stands on its own tile\'s ground', () => {
  setTerrainRelief(100);
  const { view, tiles } = setUp();
  try {
    const north = tiles.find(t => t.dx === 0 && t.dz === -1)!;
    assert.ok(north.town, 'the northern town is drawn');
    assert.equal(north.town.renderer.getGround(), north.field);
    view.update(0.016, false);

    // Its road follows the northern tile's hills, not the town on screen's.
    let checked = 0;
    north.group.traverse(o => {
      if (!(o instanceof THREE.Mesh) || !/road/i.test(o.name)) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i += 7) {
        const ground = (north.town!.renderer.getDeckGround() ?? north.field)!.heightAt(p.getX(i), p.getZ(i));
        assert.ok(Math.abs(p.getY(i) - ground) < 0.12, `road vertex ${p.getY(i)} near ground ${ground}`);
        checked++;
      }
    });
    assert.ok(checked > 50);
  } finally {
    view.clear();
  }
});

test('changing the Terrain Height option raises the tiles again', () => {
  setTerrainRelief(100);
  const { view, tiles } = setUp();
  try {
    const north = tiles.find(t => t.dx === 0 && t.dz === -1)!;
    const before = north.field!.heightAt(20.3, 41.7);
    setTerrainRelief(200);
    view.update(0.016, false);
    assert.ok(Math.abs(north.field!.heightAt(20.3, 41.7) - 2 * before) < 1e-5);
    assert.equal(north.town!.renderer.getGround(), north.field);
    assert.ok(worstGroundError(north, north.field!) < 1e-5);

    setTerrainRelief(0);
    view.update(0.016, false);
    assert.equal(north.field, null);
    assert.equal(north.ground.geometry.attributes.position.getY(100), 0);
  } finally {
    setTerrainRelief(100);
    view.clear();
  }
});

/** The trees RegionView grew, as world points. */
function treePoints(view: InstanceType<typeof RegionView>): THREE.Vector3[] {
  const { woods } = view as unknown as { woods: Woods };
  return [...woods.trees()].map(({ x, y, z }) => new THREE.Vector3(x, y, z));
}

test('a town two tiles out is drawn on its ground, and the woods leave its road clear', () => {
  setTerrainRelief(100);
  const { view, tiles } = setUp({ far: { tx: 2, tz: -2 } });
  try {
    const far = tiles.find(t => t.dx === 2 && t.dz === -2)!;
    assert.ok(far.town, 'the far town is drawn');
    assert.ok(far.group.visible);
    assert.equal(far.town.renderer.getGround(), far.field);
    assert.equal(view.townAt(2.5 * 64, -1.5 * 64)?.cityId, 'far');
    const trees = treePoints(view);
    let inTown = 0;
    for (const p of trees) {
      const [dx, dz] = [Math.floor(p.x / 64), Math.floor(p.z / 64)];
      const [x, z] = [p.x - dx * 64, p.z - dz * 64];
      if (dx !== 2 || dz !== -2) continue;
      inTown++;
      assert.ok(x < 10 || x >= 50 || z < 30 || z >= 31, `a tree on the far town's road at ${x}, ${z}`);
    }
    assert.ok(inTown > 100, 'the rest of its land is wooded');
    assert.ok(trees.some(p => p.x > 0 && p.x < 64 && p.z > 0 && p.z < 64), 'so is the town on screen\'s');
  } finally {
    view.clear();
  }
});

test('outer tiles wait for real ground, and the woods go with them', () => {
  setTerrainRelief(0);
  const { view, tiles } = setUp();
  try {
    // With terrain off the decorative countryside stands beyond the tiles next door.
    assert.ok(tiles.filter(t => Math.max(Math.abs(t.dx), Math.abs(t.dz)) >= 2).every(t => !t.group.visible));
    assert.ok(tiles.filter(t => Math.max(Math.abs(t.dx), Math.abs(t.dz)) < 2).every(t => t.group.visible));
    assert.equal(treePoints(view).length, 0);
    setTerrainRelief(100);
    view.update(0, false);
    assert.ok(tiles.every(t => t.group.visible));
    assert.ok(treePoints(view).length > 100);
    view.clear();
    assert.equal(treePoints(view).length, 0);
  } finally {
    view.clear();
    setTerrainRelief(100);
  }
});

test('explore mode sees a town next door, open land, and nothing past the drawn ground', () => {
  setTerrainRelief(100);
  const { view } = setUp();
  try {
    const north = view.exploreTile(0, -1)!;
    assert.equal(north.typeOf(north.grid[20][30].buildingId!), BuildingType.ROAD_STREET);
    assert.ok(north.obstacles, 'a town has its buildings to walk into');
    assert.deepEqual(north.town, { cityId: 'north', name: 'north' });
    const east = view.exploreTile(1, 0)!;
    assert.equal(east.obstacles, null);
    assert.equal(east.grid.length, 64);
    assert.equal(view.exploreTile(1, 0), east, 'open land is worked out once');
    assert.ok(view.exploreTile(2, 2), 'outer tiles stand on real ground');
    assert.equal(view.exploreTile(3, 0), null, 'beyond the region');
    setTerrainRelief(0);
    view.update(0, false);
    assert.ok(view.exploreTile(1, 0), 'flat land next door is drawn with terrain off');
    assert.equal(view.exploreTile(2, 0), null, 'outer tiles are not drawn with terrain off');
  } finally {
    view.clear();
    setTerrainRelief(100);
  }
  assert.equal(view.exploreTile(0, -1), null, 'nothing once the view is cleared');
});

test('towns near the focus run their traffic, and stop it once the focus moves away', () => {
  setTerrainRelief(100);
  const { view, tiles } = setUp({ north: { tx: 0, tz: -1 }, far: { tx: 2, tz: 2 } });
  const traffic = (dx: number, dz: number) =>
    (tiles.find(t => t.dx === dx && t.dz === dz)!.town as unknown as { traffic?: unknown }).traffic;
  try {
    // Looking at the middle of the town on screen: the town next door is near, the far one isn't.
    view.update(0.016, false, { x: 32, z: 20 });
    assert.ok(traffic(0, -1), 'the town next door has traffic');
    assert.equal(traffic(2, 2), undefined);
    // Walking deep into the far town: it starts, and the town next door stops.
    view.update(0.016, false, { x: 150, z: 150 });
    assert.ok(traffic(2, 2));
    assert.equal(traffic(0, -1), undefined);
    // Show Cars off stops everything.
    view.setTraffic(false, 20);
    view.update(0.016, false, { x: 150, z: 150 });
    assert.equal(traffic(2, 2), undefined);
  } finally {
    view.clear();
  }
});

test('from the overview the towns around are impostors until the camera looks at them; exploring keeps the town next door detailed', () => {
  setTerrainRelief(100);
  const { view, tiles } = setUp({ north: { tx: 0, tz: -1 } });
  const distant = () => (tiles.find(t => t.dx === 0 && t.dz === -1)!.town as unknown as { renderer: { isDistant(): boolean } }).renderer.isDistant();
  try {
    view.setOverview(true);
    view.update(0.016, false, { x: 32, z: 32 });
    assert.equal(distant(), true, 'looking at the middle of the town on screen, the town next door is an impostor');
    view.update(0.016, false, { x: 32, z: 8 });
    assert.equal(distant(), true, 'near its edge, within the hysteresis, it stays one');
    view.update(0.016, false, { x: 32, z: -10 });
    assert.equal(distant(), false, 'looking at it, it is drawn in full');
    view.update(0.016, false, { x: 32, z: 10 });
    assert.equal(distant(), false, 'just past its edge, it stays in full');
    view.update(0.016, false, { x: 32, z: 32 });
    assert.equal(distant(), true);
    view.setOverview(false);
    view.update(0.016, false, { x: 32, z: 32 });
    assert.equal(distant(), false, 'exploring, the town next door is drawn in full');
  } finally {
    view.clear();
  }
});

test('going to the town next door keeps the rest of the region as drawn, around the new town', () => {
  setTerrainRelief(100);
  const places: Record<string, TilePosition> = { home: { tx: 0, tz: 0 }, north: { tx: 0, tz: -1 }, east: { tx: 1, tz: 0 } };
  const towns = new Map(Object.entries(places).map(([id, tile]) => [id, town(id, tile)]));
  const world = {
    cities: Object.entries(places).map(([cityId, tile]) => ({ cityId, name: cityId, ownerId: 'p', siteId: SITE, tile })),
  } as unknown as WorldState;
  const go = (view: InstanceType<typeof RegionView>, id: string) => view.setActive(towns.get(id)!, world, other => towns.get(other) ?? null);
  const tilesOf = (view: InstanceType<typeof RegionView>) => (view as unknown as { tiles: Tile[] }).tiles;
  const view = new RegionView(new THREE.Group());
  const fresh = new RegionView(new THREE.Group());
  try {
    go(view, 'home');
    const before = new Map(tilesOf(view).map(t => [`${t.tile.tx},${t.tile.tz}`, t]));
    const eastRenderer = before.get('1,0')!.town!.renderer;
    go(view, 'north');
    go(fresh, 'north');

    assert.equal(tilesOf(view).length, 24);
    assert.equal(tilesOf(view).filter(t => before.get(`${t.tile.tx},${t.tile.tz}`) === t).length, 18, 'overlapping window tiles are reused in place');
    assert.equal(view.townAt(0.5 * 64, 1.5 * 64)?.cityId, 'home');
    assert.equal(view.townAt(1.5 * 64, 1.5 * 64)?.cityId, 'east');
    assert.equal(tilesOf(view).find(t => t.dx === 1 && t.dz === 1)!.town!.renderer, eastRenderer, 'the other town is not built again');

    // It ends up just as it would be drawn from nothing.
    const layout = (v: InstanceType<typeof RegionView>) => tilesOf(v).map(t => ({
      dx: t.dx, dz: t.dz, tile: t.tile, at: t.group.position.toArray(), visible: t.group.visible, town: !!t.town,
    }));
    assert.deepEqual(layout(view), layout(fresh));
    const sorted = (v: InstanceType<typeof RegionView>) => treePoints(v).map(p => p.toArray()).sort((a, b) => a[0] - b[0] || a[2] - b[2]);
    assert.deepEqual(sorted(view), sorted(fresh));

    go(view, 'home');
    assert.equal(view.townAt(0.5 * 64, -0.5 * 64)?.cityId, 'north');
    assert.equal(view.townAt(0.5 * 64, 1.5 * 64), null);
  } finally {
    view.clear();
    fresh.clear();
  }
});
