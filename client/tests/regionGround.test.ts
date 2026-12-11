import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import {
  BuildingType, TRUE_TERRAIN_SCALE, buildHeightField, createEmptyGrid, loadSiteRegion, setSiteRegionLoader,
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

const { RegionView } = await import('../src/world/RegionView.ts');
const { setTerrainRelief } = await import('../src/world/terrainScale.ts');

const SITE = 'judean-hills';
const TERRAIN_DIR = new URL('../public/terrain/', import.meta.url);
setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`${id}.bin`, TERRAIN_DIR))));
await loadSiteRegion(SITE);

interface Tile {
  dx: number; dz: number; tile: TilePosition; group: THREE.Group;
  ground: THREE.Mesh<THREE.PlaneGeometry>; field: HeightField | null;
  town?: { renderer: { getGround(): HeightField | null } };
}

function town(id: string, tile: TilePosition): CityState {
  const buildings: PlacedBuilding[] = [];
  for (let x = 10; x < 50; x++) {
    buildings.push({ id: `road-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 30 }, placedBy: 'p', placedAt: 0, orientation: 'EW' });
  }
  return { id, name: id, ownerId: 'p', siteId: SITE, tile, grid: createEmptyGrid(), buildings } as unknown as CityState;
}

function setUp() {
  const home = town('home', { tx: 0, tz: 0 });
  const north = town('north', { tx: 0, tz: -1 });
  const world = {
    updatedAt: 1,
    cities: [
      { cityId: 'home', ownerId: 'p', siteId: SITE, tile: { tx: 0, tz: 0 } },
      { cityId: 'north', ownerId: 'p', siteId: SITE, tile: { tx: 0, tz: -1 } },
    ],
  } as unknown as WorldState;
  const view = new RegionView(new THREE.Group());
  view.setActive(home, world, id => (id === 'north' ? north : null));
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
    assert.equal(tiles.length, 8);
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
        const ground = north.field!.heightAt(p.getX(i), p.getZ(i));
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
