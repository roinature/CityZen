import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { PascalScene } from '../src/world/explore/PascalInterior.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { readPascalBuilding } = await import('../src/world/explore/PascalInterior.ts');
const { buildPascalExterior } = await import('../src/world/PascalExterior.ts');
const { BuildingInterior } = await import('../src/world/explore/BuildingInterior.ts');

type Wall = [number, number, number, number];
/** One storey of walls in metres, +z to the street, with a door in the first and a window in the second. */
function scene(walls: Wall[]): PascalScene {
  const nodes: PascalScene['nodes'] = { level: { id: 'level', type: 'level', level: 0, parentId: 'building', height: 3 } };
  walls.forEach(([x0, z0, x1, z1], i) => {
    nodes[`wall${i}`] = { id: `wall${i}`, type: 'wall', parentId: 'level', start: [x0, z0], end: [x1, z1], height: 3, thickness: 0.2 };
  });
  nodes.door = { id: 'door', type: 'door', parentId: 'wall0', position: [3, 1.05, 0], width: 1.2, height: 2.1 };
  nodes.window = { id: 'window', type: 'window', parentId: 'wall1', position: [2, 1.5, 0], width: 1.5, height: 1.2 };
  return { nodes, rootNodeIds: ['level'] };
}

// An L: a 16 m back range with an 8 m wing reaching to the street on the west.
const L: Wall[] = [[0, 0, 8, 0], [8, 0, 8, -8], [8, -8, 16, -8], [16, -8, 16, -16], [16, -16, 0, -16], [0, -16, 0, 0]];

test('an L shaped Pascal floor imports with its outline and a facade per wall', () => {
  const { ground } = readPascalBuilding(scene(L));
  assert.equal(ground.outline.length, 2);
  const area = ground.outline.reduce((sum, r) => sum + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
  assert.ok(Math.abs(area - 3) < 1e-6, `${area} square cells`);
  assert.deepEqual(ground.facades.map(f => f.side), ['front', 'front', 'back', 'left', 'right', 'right']);
  assert.ok(ground.door && Math.abs(ground.door.x - (3 - 8) / 8) < 1e-6);
});

test('a split exterior edge and an interior partition still make one rectangle', () => {
  const { ground } = readPascalBuilding(scene([[0, 0, 8, 0], [8, 0, 16, 0], [16, 0, 16, -8], [16, -8, 0, -8], [0, -8, 0, 0], [8, 0, 8, -8]]));
  assert.equal(ground.outline.length, 1);
  assert.equal(ground.facades.length, 5);
  assert.equal(ground.walls.length, 1);
});

test('open outlines and stray walls are refused', () => {
  assert.throws(() => readPascalBuilding(scene(L.slice(0, 5))), /closed Pascal exterior/);
  assert.throws(() => readPascalBuilding(scene([...L, [12, -2, 16, -2]])), /closed Pascal exterior/);
});

test('the notch of an L is outside both indoors and out', async () => {
  const building = readPascalBuilding(scene(L));
  const interior = new BuildingInterior();
  interior.enter({ key: 'l', label: 'house', x: 0, z: 0, fx: 0, fz: 1, liveBuilding: building });
  await interior.ready;
  const { ground } = building;
  const front = ground.outline.find(r => Math.abs(r.z1 - 0.7) < 1e-6)!;
  assert.ok(!interior.blocked((front.x0 + front.x1) / 2, 0.3, 0.04), 'inside the street wing');
  assert.ok(interior.blocked(0.5, 0.3, 0.04), 'the notch is not floor');
  assert.ok(!interior.blocked(0.5, -0.8, 0.04), 'inside the back range');
  assert.equal(interior.group.children.filter(c => c.name === 'outline-wall').length, 6);
  assert.ok(!interior.group.children.some(c => c.name.startsWith('fallback-') || c.name === 'bathroom-tiles'),
    'the rectangular furnishing is not forced into an L');
  interior.dispose();
  const [model] = buildPascalExterior(building);
  assert.ok(model.parts.length);
});
