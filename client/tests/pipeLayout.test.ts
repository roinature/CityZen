import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')
    ? specifier.slice(0, -3) + '.ts' : specifier, context);
} });
const { PIPE_HEIGHT, PIPE_RADIUS, pumpingStationConnection } = await import('../src/world/PipeLayout.ts');
const metres = 0.142 / 1.75;

test('network mains match the pumping station diameter and header height', () => {
  assert.equal(PIPE_RADIUS, 0.46 * metres);
  assert.equal(PIPE_HEIGHT, 1.12 * metres);
  assert.ok(PIPE_RADIUS < 0.105 / 2);
});

for (const [x, z] of [[-1.5,-.5],[-1.5,.5],[1.5,-.5],[1.5,.5],[-.5,-1.5],[.5,-1.5],[-.5,1.5],[.5,1.5]]) {
  test(`station connection from (${x}, ${z}) meets the real header without crossing the machinery`, () => {
    const route = pumpingStationConnection({ x, z });
    assert.deepEqual(route[0], { x, z });
    assert.deepEqual(route.at(-1), { x: 6.8 * metres, z: (z >= 0 ? 9.3 : -8.1) * metres });
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i];
      assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 1e-6);
      assert.ok(Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.z - b.z) < 1e-6, 'Every run is axis aligned');
      if (i < route.length - 1) {
        const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
        assert.ok(Math.max(Math.abs(mx), Math.abs(mz)) >= .959, 'Route stays on the service perimeter');
      }
    }
  });
}
