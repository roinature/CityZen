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

const { planFoundationRamp, rampObstacles, RAMP_WIDTH } = await import('../src/world/FoundationRamps.ts');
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
