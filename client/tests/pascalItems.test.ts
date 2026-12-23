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
const { readPascalBuilding, METRES_PER_CELL, INTERIOR_FRONT } = await import('../src/world/explore/PascalInterior.ts');
const { BuildingInterior, pascalItemUrls } = await import('../src/world/explore/BuildingInterior.ts');

type Node = PascalScene['nodes'][string];
const item = (id: string, parentId: string, position: number[], dimensions: number[], extra: Partial<Node> = {}): Node =>
  ({ id, type: 'item', parentId, position, rotation: [0, 0, 0], scale: [1, 1, 1],
    asset: { id, name: id, dimensions }, ...extra });

/** A 16 by 8 m ground floor (x 0..16, z -8..0, street on +z) holding pieces on its floor, a table, a wall and its ceiling. */
function furnished(): PascalScene {
  const nodes: PascalScene['nodes'] = { level: { id: 'level', type: 'level', level: 0, parentId: 'building', height: 3 } };
  ([[0, 0, 16, 0], [16, 0, 16, -8], [16, -8, 0, -8], [0, -8, 0, 0]] as const).forEach(([x0, z0, x1, z1], i) => {
    nodes[`wall${i}`] = { id: `wall${i}`, type: 'wall', parentId: 'level', start: [x0, z0], end: [x1, z1], height: 3, thickness: 0.2 };
    nodes[`upper${i}`] = { id: `upper${i}`, type: 'wall', parentId: 'upper', start: [x0, z0], end: [x1, z1], height: 3, thickness: 0.2 };
  });
  // A second storey keeps CityZen's built-in furniture out, leaving only what Pascal placed.
  nodes.upper = { id: 'upper', type: 'level', level: 1, parentId: 'building', height: 3 };
  nodes.door = { id: 'door', type: 'door', parentId: 'wall0', position: [3, 1.05, 0], width: 1.2, height: 2.1 };
  nodes.table = item('table', 'level', [4, 0, -4], [1, 0.75, 1], { rotation: [0, Math.PI / 2, 0] });
  nodes.kettle = item('kettle', 'table', [0.3, 0.75, 0], [0.2, 0.25, 0.2]);
  nodes.rug = item('rug', 'level', [10, 0, -4], [2, 0.01, 3]);
  nodes.ceiling = { id: 'ceiling', type: 'ceiling', parentId: 'level' };
  nodes.lamp = item('lamp', 'ceiling', [8, 0, -4], [0.4, 0.3, 0.4]);
  nodes.clock = item('clock', 'wall1', [2, 1.5, 0], [0.3, 0.3, 0.05],
    { side: 'back', asset: { id: 'clock', name: 'clock', dimensions: [0.3, 0.3, 0.05], attachTo: 'wall-side' } });
  nodes.shelf = item('shelf', 'level', [12, 0, -6], [1, 1, 0.4], { visible: false });
  nodes.book = item('book', 'shelf', [0, 1, 0], [0.2, 0.3, 0.05]);
  return { nodes, rootNodeIds: ['level'] };
}

/** Pascal metres to the floor's cells: x from the middle of the storey, z from the street wall. */
const cells = (x: number, y: number, z: number) => [(x - 8) / METRES_PER_CELL, y / METRES_PER_CELL, z / METRES_PER_CELL + INTERIOR_FRONT];
const near = (actual: number[], expected: number[], label: string) =>
  assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) < 1e-6), `${label}: ${actual} ≠ ${expected}`);

test('items on tables, walls and ceilings are placed where Pascal draws them', () => {
  const { ground } = readPascalBuilding(furnished());
  const byId = new Map(ground.items.map(i => [i.assetId, i]));
  assert.deepEqual([...byId.keys()].sort(), ['clock', 'kettle', 'lamp', 'rug', 'table']);
  const at = (id: string) => { const i = byId.get(id)!; return [i.x, i.y, i.z]; };
  near(at('table'), cells(4, 0, -4), 'table');
  // The table is turned a quarter, so the kettle 0.3 m along its x sits 0.3 m toward the back.
  near(at('kettle'), cells(4, 0.75, -4.3), 'kettle on the table');
  assert.ok(Math.abs(byId.get('kettle')!.yaw - Math.PI / 2) < 1e-6, 'the kettle turns with its table');
  // A ceiling without its own height hangs 1 cm below the top of the storey.
  near(at('lamp'), cells(8, 2.99, -4), 'ceiling lamp');
  // The east wall runs toward the back, so 2 m along it is z = -2; its inner face is 0.1 m inside.
  near(at('clock'), cells(15.9, 1.5, -2), 'clock on the wall');
  assert.deepEqual(['table', 'kettle', 'lamp', 'clock', 'rug'].map(id => byId.get(id)!.mount),
    ['floor', 'surface', 'ceiling', 'wall', 'floor']);
});

test('only floor furniture stands in the way', async () => {
  const building = readPascalBuilding(furnished());
  const interior = new BuildingInterior();
  interior.enter({ key: 'items', label: 'flat', x: 0, z: 0, fx: 0, fz: 1, liveBuilding: building });
  await interior.ready;
  const blocked = (x: number, z: number) => { const [cx, , cz] = cells(x, 0, z); return interior.blocked(cx, cz, 0.01); };
  assert.ok(blocked(4, -4), 'the table');
  assert.ok(!blocked(10, -4), 'the rug is walked over');
  assert.ok(!blocked(8, -4), 'the ceiling lamp hangs overhead');
  assert.ok(!blocked(15.5, -2), 'the clock is on the wall');
});

test('catalogue pieces load from the bundled copies first, hosted ones also from their own address', () => {
  const hosted = 'https://example.supabase.co/storage/v1/object/public/items/system/kettle/model.glb';
  assert.deepEqual(pascalItemUrls('/items/double-bed/model.glb', '/game/'), ['/game/models/pascal-items/double-bed/model.glb']);
  assert.deepEqual(pascalItemUrls(hosted, '/'), ['/models/pascal-items/kettle/model.glb', hosted]);
  assert.deepEqual(pascalItemUrls('https://example.com/my-chair.glb', '/'), ['https://example.com/my-chair.glb']);
  assert.deepEqual(pascalItemUrls('asset://upload/chair', '/'), []);
  assert.deepEqual(pascalItemUrls(undefined), []);
});
