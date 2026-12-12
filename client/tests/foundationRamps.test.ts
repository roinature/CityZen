import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { planFoundationRamp, rampObstacles, RAMP_WIDTH, DRIVEWAY_RUN, DRIVEWAY_WIDTH } = await import('../src/world/FoundationRamps.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');

// Ground rising 0.3 per cell towards +z.
const slope = { heightAt: (_x: number, z: number) => 0.3 * z } as never;
const street = (cells: Array<[number, number]>) =>
  new Map(cells.map(([x, z]) => [`${x},${z}`, { type: BuildingType.ROAD_STREET }])) as never;

test('a raised lot gets a ramp along its street side, climbing uphill to the pad', () => {
  // Lot 4..6 × 4..6, pad at the top corner (z = 6); street along x = 6.
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.8 };
  const ramp = planFoundationRamp(site, street([[6, 4], [6, 5]]), slope)!;
  assert.ok(ramp);
  assert.equal(ramp.outX, 1);
  assert.equal(ramp.dirZ, 1);
  assert.ok(Math.abs(ramp.low - 1.2) < 1e-9);
  assert.ok(ramp.startX > 6 && ramp.startX < 6 + RAMP_WIDTH);

  // Walking up it tread by tread never needs more than a kerb's step, and ends at the pad.
  const treads = rampObstacles(ramp);
  const map = new ObstacleMap(16, treads);
  let y = ramp.low;
  for (let s = 0; s <= ramp.length; s += 0.01) {
    const next = map.walkableTopAt(ramp.startX, ramp.startZ + s, y + 0.06);
    assert.ok(next >= y - 1e-9, `stuck at s=${s}`);
    y = next;
  }
  assert.ok(Math.abs(y - 1.8) < 1e-9);
});

test('no ramp away from streets, or where the plinth is a kerb high', () => {
  assert.equal(planFoundationRamp({ x: 4, z: 4, w: 2, d: 2, top: 1.8 }, street([]), slope), null);
  const flatish = { heightAt: () => 1.77 } as never;
  assert.equal(planFoundationRamp({ x: 4, z: 4, w: 2, d: 2, top: 1.8 }, street([[6, 4]]), flatish), null);
});

test('the ramp goes on the building\'s front when that faces a street, even if another side climbs less', () => {
  // Streets on +x and -z; the -z side is lower down the slope, so climbs more, but it is the front.
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.8, front: [0, -1] as const };
  const ramp = planFoundationRamp(site, street([[6, 4], [4, 3]]), slope)!;
  assert.equal(ramp.outZ, -1);
  assert.equal(ramp.outX, 0);
});

test('a front with no street falls back to the easiest street side', () => {
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.8, front: [-1, 0] as const };
  const ramp = planFoundationRamp(site, street([[6, 4], [4, 3]]), slope)!;
  assert.equal(ramp.outX, 1);
});

test('a depot\'s driveway ramp runs straight out from the plinth into the street, no further than the near lane', () => {
  // Driveway onto the street at -z (downhill), its mouth at the middle of that edge.
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.8, front: [0, -1] as const, driveway: { x: 5, z: 4 } };
  const ramp = planFoundationRamp(site, street([[4, 3], [5, 3]]), slope)!;
  assert.equal(ramp.width, DRIVEWAY_WIDTH);
  assert.deepEqual([ramp.dirX, ramp.dirZ], [0, 1]);
  assert.equal(ramp.startX, 5);
  assert.ok(ramp.length <= DRIVEWAY_RUN + 1e-9);
  assert.ok(Math.abs(ramp.startZ - (4 - 0.01 - ramp.length)) < 1e-9);

  // A walker can climb it from the street to the pad, tread by tread.
  const map = new ObstacleMap(16, rampObstacles(ramp));
  let y = ramp.low;
  for (let s = 0; s <= ramp.length; s += 0.005) {
    const next = map.walkableTopAt(ramp.startX, ramp.startZ + s, y + 0.06);
    assert.ok(next >= y - 1e-9, `stuck at s=${s}`);
    y = next;
  }
  assert.ok(Math.abs(y - 1.8) < 1e-9);
});
