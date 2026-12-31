import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, planFreeformTransport, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
}});
const { planRoadTransitions, transitionTangent } = await import('../src/world/RoadTransitions.ts');
const { projectOnFreeform, offsetCurve } = await import('../src/world/FreeformNetwork.ts');
const { RoadNetwork } = await import('../src/world/traffic/RoadNetwork.ts');

function fixture() {
  const tiles: PlacedBuilding[] = [2, 3, 4].map(x => ({ id: 'tile'+x, type: BuildingType.ROAD_STREET, position: { x, z: 5 }, placedBy: '', placedAt: 0 }));
  const curve = planFreeformTransport([{ x: 4.5, z: 5.5 }, { x: 12.5, z: 9.5 }], BuildingType.ROAD_STREET, 40)
    .filter(p => !tiles.some(b => b.position.x === p.position.x && b.position.z === p.position.z))
    .map((p, i): PlacedBuilding => ({ id: 'curve'+i, type: BuildingType.ROAD_STREET, position: p.position, placedBy: '', placedAt: 0, freeformSegments: p.segments }));
  return [...tiles, ...curve];
}

test('tile approaches leave the grid direction and meet the drawn road tangent', () => {
  const buildings = fixture(), joins = planRoadTransitions(buildings);
  assert.equal(joins.length, 1);
  const join = joins[0]; assert.equal(join.tileId, 'tile4'); assert.equal(join.endpoint, true);
  const start = transitionTangent(join, false), end = transitionTangent(join);
  assert.ok(start.x > .99 && Math.abs(start.z) < .1, 'leaves the tile road eastward');
  const q = projectOnFreeform(join.end, buildings.find(b => b.id === join.curveId)!.freeformSegments!)!;
  assert.ok(end.x * q.tx + end.z * q.tz > .995, 'arrives along the freeform direction');
  assert.ok(Math.abs(end.z) > .3, 'the join is not a right-angle grid stub');
});

test('vehicle paths use the same swept join as the road mesh', () => {
  const buildings = fixture(), net = new RoadNetwork(buildings, 40), join = planRoadTransitions(buildings)[0];
  const steps = net.findRoute(net.tileAt(2, 5)!, [0], { tile: net.tileAt(12, 9)!, exitDir: -1 }); assert.ok(steps);
  const route = net.buildPath({ steps, entering: false, exitDir: -1 }, 0);
  const lane = offsetCurve(join.points, .25);
  for (const p of lane.slice(4, -4)) {
    assert.ok(route.xs.some((x, i) => Math.hypot(x - p.x, route.zs[i] - p.z) < .025), 'the actual swept lane is in the car route');
  }
});
