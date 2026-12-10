import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');

test('a box with no base stands on y = 0, as before', () => {
  const map = new ObstacleMap(16, [{ x0: 4, z0: 4, x1: 6, z1: 6, top: 0.5 }]);
  assert.equal(map.heightAt(5, 5), 0.5);
  assert.equal(map.heightNear(3.5, 5, 0.6), 0.5);
  assert.ok(map.hits(5, 5, 0, 0.4));
  assert.ok(!map.hits(5, 5, 0, 0.6));
});

test('a building on a raised pad is tall from its pad, solid only up to its roof', () => {
  const map = new ObstacleMap(16, [{ x0: 4, z0: 4, x1: 6, z1: 6, top: 0.5, base: 2 }]);
  assert.equal(map.heightAt(5, 5), 2.5);
  assert.equal(map.heightNear(3.5, 5, 0.6), 2.5);
  // Something on the pad next to it walks into the wall; something over the roof does not.
  assert.ok(map.hits(5, 5, 0, 2.08));
  assert.ok(!map.hits(5, 5, 0, 2.6));
  assert.equal(map.heightAt(8, 8), 0);
});

test('a low box stays a step even when it stands high on the hill', () => {
  const map = new ObstacleMap(16, [{ x0: 4, z0: 4, x1: 6, z1: 6, top: 0.05, base: 3 }]);
  assert.equal(map.heightAt(5, 5), 0);
  assert.ok(!map.hits(5, 5, 0, 3.02));
});
