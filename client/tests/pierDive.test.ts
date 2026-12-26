import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  }
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};
console.warn = () => {};

const { BuildingType, createEmptyGrid, setGridBuilding } = await import('@cityzen/shared');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { ExploreWorld } = await import('../src/world/explore/ExploreWorld.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');
const { createServiceModel, modelObstacles } = await import('../src/world/ServiceModels.ts');
const { connectWaterfrontToShore } = await import('../src/world/MaritimeModels.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');

const still = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
const NORTH = Math.PI / 2;

/** A real waterfront building on the shore at z = 20, with the sea to the north. */
function waterfront(type: any, extra: any[] = []) {
  const grid = createEmptyGrid(64);
  for (let x = 0; x < 64; x++) for (let z = 0; z < 20; z++) grid[x][z].terrain = 'water';
  const building = { id: type, type, position: { x: 20, z: 20 }, placedBy: 'p', placedAt: 0, orientation: 'EW' as const };
  setGridBuilding(grid, building);
  const model = createServiceModel(building, CITY_STYLES.classic, grid);
  connectWaterfrontToShore(model, type, { heightAt: () => 0 } as never, grid);
  const map = new ObstacleMap(64, [...modelObstacles(model), ...extra]);
  const traffic = { nearestRideable: () => null, getCars: () => [], setPlayer() {} };
  const world = new ExploreWorld(traffic as never, { nearestRideable: () => null } as never, {} as never, () => map);
  world.sync({ grid, buildings: [building] } as never);
  return { world, cx: model.position.x };
}

function go(world: any, x: number, z: number, yaw: number, shift: boolean, seconds = 4) {
  const walker = new WalkTraveller();
  assert.ok(walker.place(world, x, z, true, { x, z, yaw }));
  assert.ok(Math.abs(walker.x - x) + Math.abs(walker.z - z) < 1e-6, 'starts where asked');
  let steepest = 0, top = -Infinity;
  for (let i = 0; i < seconds * 60 && !walker.handoff; i++) {
    walker.update(1 / 60, { ...still, forward: true, shift }, world);
    steepest = Math.min(steepest, (walker as any).figure.rotation.z);
    top = Math.max(top, walker.object.position.y);
  }
  return { walker, steepest, top };
}

const PIERS = [
  ['marina', BuildingType.WATERFRONT_MARINA, 0, 10.4],
  ['cargo quay', BuildingType.WATERFRONT_PORT, 0, 14.6],
  ['fishing dock', BuildingType.WATERFRONT_DOCK, .1, 19.95],
] as const;

for (const [name, type, dx, z] of PIERS) {
  test(`running off the end of the ${name} dives in head first and swims on`, () => {
    const { world, cx } = waterfront(type);
    const { walker, steepest, top } = go(world, cx + dx, z, NORTH, true);
    assert.equal(walker.handoff?.kind, 'swim');
    assert.ok(walker.handoff!.plunge, 'enters as a dive');
    assert.ok(steepest < -Math.PI / 2 - 0.4, `head below the feet, got ${steepest}`);
    assert.ok(top > 0.08, 'springs up off the ledge');

    const swim = new SwimTraveller(null);
    const { x, z: hz, yaw, plunge } = walker.handoff!;
    assert.ok(swim.place(world, x, hz, true, { x, z: hz, yaw }));
    assert.deepEqual([swim.x, swim.z], [x, hz], 'lands in open water');
    swim.plungeIn(plunge!);
    let deepest = 0;
    for (let i = 0; i < 240; i++) {
      swim.update(1 / 60, still, world);
      deepest = Math.max(deepest, swim.diveDepth);
    }
    assert.ok(deepest > 0.05, `goes under, got ${deepest}`);
    assert.equal(swim.diveDepth, 0, 'floats back up');
    walker.dispose(); swim.dispose();
  });
}

test('walking stops at the end of a pier, and running along its edge stays on it', () => {
  const { world, cx } = waterfront(BuildingType.WATERFRONT_MARINA);
  const walk = go(world, cx, 10.4, NORTH, false);
  assert.equal(walk.walker.handoff, null);
  const along = go(world, cx + .5, 12.2, NORTH - 0.3, true, 2);
  assert.equal(along.walker.handoff, null);
  walk.walker.dispose(); along.walker.dispose();
});

test('no dive onto a boat moored off the ledge', () => {
  const { world, cx } = waterfront(BuildingType.WATERFRONT_MARINA, [{ x0: 20, x1: 26, z0: 8.8, z1: 9.25, top: .3 }]);
  const { walker } = go(world, cx, 10.4, NORTH, true);
  assert.equal(walker.handoff, null);
  walker.dispose();
});

test('the fishing dock can be walked onto from the shore', () => {
  const { world, cx } = waterfront(BuildingType.WATERFRONT_DOCK);
  const { walker } = go(world, cx + .2, 23.2, NORTH, false, 14);
  assert.ok(walker.z < 20, `reached the pier, got ${walker.z}`);
  assert.ok(walker.object.position.y > .11);
  walker.dispose();
});
