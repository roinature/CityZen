import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BRIDGE_STYLES, BuildingType, findBridges, isRoad, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { findDeckRuns } = await import('../src/world/BridgeSpans.ts');
const { BridgeStructures } = await import('../src/world/BridgeStructures.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');

const road = (x: number, z: number, type = BuildingType.ROAD_STREET, more: Partial<PlacedBuilding> = {}): PlacedBuilding =>
  ({ id: `${x},${z}`, type, position: { x, z }, orientation: 'EW', placedBy: 'p1', placedAt: 0, ...more });
const river = (x: number) => x >= 4 && x < 16;
const runsOf = (buildings: PlacedBuilding[]) => {
  const cells = new Set(buildings.filter(b => isRoad(b.type)).map(b => `${b.position.x},${b.position.z}`));
  return findBridges(buildings, river).flatMap(b => findDeckRuns(b, river, (x, z) => cells.has(`${x},${z}`), () => false));
};

test('a bridge is one run from bank to bank, split where another road joins', () => {
  const straight = Array.from({ length: 20 }, (_, x) => road(x, 10));
  assert.deepEqual(runsOf(straight).map(r => [r.start, r.length, r.alongX]), [[4, 12, true]]);

  const joined = [...straight, road(8, 11, undefined, { orientation: 'NS' }), road(8, 12, undefined, { orientation: 'NS' })];
  const along = runsOf(joined).filter(r => r.alongX).map(r => [r.start, r.length]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(along, [[4, 4], [9, 7]], 'nothing is built across the way into the side road');
});

test('every style stays over the bridge and leaves headroom for traffic', () => {
  const box = new THREE.Box3();
  for (const bridgeStyle of BRIDGE_STYLES) {
    for (const type of [BuildingType.ROAD_STREET, BuildingType.ROAD_AVENUE, BuildingType.ROAD_HIGHWAY]) {
      const width = type === BuildingType.ROAD_STREET ? 1 : type === BuildingType.ROAD_AVENUE ? 2 : 3;
      const bridges = new BridgeStructures();
      bridges.rebuild(Array.from({ length: 20 }, (_, x) => road(x, 10, type, { bridgeStyle, bridgeLevel: 3 })),
        32, CITY_STYLES.classic, river);
      bridges.group.updateMatrixWorld(true);
      box.setFromObject(bridges.group);
      assert.ok(box.min.x > 3.5 && box.max.x < 16.5, `${bridgeStyle} runs from ${box.min.x} to ${box.max.x}`);
      assert.ok(box.min.z > 9.7 && box.max.z < 10 + width + 0.3, `${bridgeStyle} is ${box.min.z} to ${box.max.z} wide`);

      // Down the middle of the road, at the height of a lorry.
      const ray = new THREE.Raycaster(new THREE.Vector3(3, 0.35, 10.5), new THREE.Vector3(1, 0, 0));
      const hits = ray.intersectObject(bridges.group, true).map(h => h.point.x.toFixed(2));
      assert.deepEqual(hits, [], `${bridgeStyle} blocks the road`);
      bridges.clear();
    }
  }
});
