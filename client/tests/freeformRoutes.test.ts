import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, planFreeformTransport, smoothTransportStroke, type PlacedBuilding, type Position } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
}});
const { RoadNetwork } = await import('../src/world/traffic/RoadNetwork.ts');
const { RailNetwork } = await import('../src/world/RailNetwork.ts');
const { FreeformNetwork, projectOnFreeform } = await import('../src/world/FreeformNetwork.ts');
function pieces(path: Position[], type = BuildingType.ROAD_STREET): PlacedBuilding[] {
  return planFreeformTransport(path, type, 40).map((p, i) => ({ id: `p${i}`, type, position: p.position, freeformSegments: p.segments,
    placedBy: 'owner', placedAt: 0, orientation: 'EW' }));
}
const curve = smoothTransportStroke([{ x: 4.5, z: 5.5 }, { x: 9.5, z: 10.5 }, { x: 15.5, z: 5.5 }]);

test('cars use the drawn curve with opposite lanes and physical arc length', () => {
  const buildings = pieces(curve), net = new RoadNetwork(buildings, 40);
  const first = net.tileAt(4, 5)!, last = net.tileAt(15, 5)!;
  for (const [a, b] of [[first, last], [last, first]]) {
    const steps = net.findRoute(a, [0, 1, 2, 3], { tile: b, exitDir: -1 });
    assert.ok(steps, 'drawn road is routable');
    const route = { steps, entering: false, exitDir: -1 };
    const path = net.buildPath(route, 0);
    assert.ok(path.length > 12);
    assert.equal(path.stepS.length, steps.length);
    assert.ok(path.stepS.every((s, i) => Number.isFinite(s) && (!i || s >= path.stepS[i - 1])));
    const segments = buildings.flatMap(b => b.freeformSegments!);
    for (let i = 2; i + 2 < path.xs.length; i++) {
      const q = projectOnFreeform({ x: path.xs[i], z: path.zs[i] }, segments)!;
      assert.ok(Math.abs(q.distance - .25) < .04, `car stays in its curved lane: ${q.distance}`);
    }
  }
});

test('trains use exact centreline geometry before track offsets, keeping carriage-distance data', () => {
  const buildings = pieces(curve, BuildingType.RAIL_TRACK), net = new RailNetwork(buildings, 40);
  const steps = net.findRoute(net.tileAt(4, 5)!, [0, 1, 2, 3], net.tileAt(15, 5)!);
  assert.ok(steps);
  const path = net.buildPath(steps);
  assert.ok(path.length > 12);
  assert.equal(path.stepS.length, steps.length);
  assert.equal(path.cellKeys.length, path.xs.length);
  assert.ok(path.ss.every((s, i) => Number.isFinite(s) && (!i || s > path.ss[i - 1])));
  const segments = buildings.flatMap(b => b.freeformSegments!);
  for (let i = 2; i + 2 < path.xs.length; i++) {
    const q = projectOnFreeform({ x: path.xs[i], z: path.zs[i] }, segments)!;
    assert.ok(Math.abs(q.distance - .2) < .04, `train stays on its track: ${q.distance}`);
  }
});

test('a tight loop follows the road around instead of cutting across neighbouring reserved cells', () => {
  const loop = smoothTransportStroke([{ x: 5.5, z: 5.5 }, { x: 5.5, z: 14.5 }, { x: 14.5, z: 14.5 }, { x: 14.5, z: 5.5 }, { x: 6.5, z: 5.5 }]);
  const net = new RoadNetwork(pieces(loop), 40);
  const steps = net.findRoute(net.tileAt(5, 5)!, [0, 1, 2, 3], { tile: net.tileAt(6, 5)!, exitDir: -1 });
  assert.ok(steps);
  const path = net.buildPath({ steps, entering: false, exitDir: -1 }, 0);
  assert.ok(path.length > 20, `loop arc length is ${path.length}`);
  assert.ok(path.zs.some(z => z > 13));
});

test('demolition splits the physical curve graph', () => {
  const buildings = pieces([{ x: 4.5, z: 5.5 }, { x: 15.5, z: 5.5 }]);
  const live = buildings.filter(b => b.position.x !== 10);
  const graph = new FreeformNetwork(live);
  const a = live.find(b => b.position.x === 4)!, b = live.find(b => b.position.x === 15)!;
  assert.equal(graph.route({ x: 4.5, z: 5.5 }, a.id, { x: 15.5, z: 5.5 }, b.id), null);
});

test('north-south freeform avenues and highways are not constrained by their reserved EW footprints', () => {
  for (const type of [BuildingType.ROAD_AVENUE, BuildingType.ROAD_HIGHWAY]) {
    const net = new RoadNetwork(pieces([{ x: 8.5, z: 4.5 }, { x: 8.5, z: 24.5 }], type), 40);
    const steps = net.findRoute(net.tileAt(8, 4)!, [1], { tile: net.tileAt(8, 24)!, exitDir: -1 });
    assert.ok(steps);
    const path = net.buildPath({ steps, entering: false, exitDir: -1 }, 0);
    assert.ok(path.length > 18);
    assert.ok(path.xs.every(x => Math.abs(x - 8.25) < .04));
  }
});

test('mixed tile and freeform roads connect in both directions and survive a saved-layout reload', () => {
  const path = smoothTransportStroke([{ x: 3.5, z: 5.5 }, { x: 6.5, z: 5.5 }, { x: 10.5, z: 9.5 }, { x: 14.5, z: 5.5 }, { x: 17.5, z: 5.5 }]);
  const tiles: PlacedBuilding[] = [0, 1, 2, 3, 4, 16, 17, 18, 19, 20].map(x => ({ id: `tile${x}`, type: BuildingType.ROAD_STREET,
    position: { x, z: 5 }, placedAt: 0, placedBy: '' }));
  const occupied = new Set(tiles.map(b => `${b.position.x},${b.position.z}`));
  const buildings = [...tiles, ...pieces(path).filter(b => !occupied.has(`${b.position.x},${b.position.z}`))];
  const lengths: number[] = [];
  for (const source of [buildings, JSON.parse(JSON.stringify(buildings))]) {
    const net = new RoadNetwork(source, 40);
    for (const [a, b] of [[0, 20], [20, 0]]) {
      const steps = net.findRoute(net.tileAt(a, 5)!, [0, 1, 2, 3], { tile: net.tileAt(b, 5)!, exitDir: -1 }); assert.ok(steps);
      const path = net.buildPath({ steps, entering: false, exitDir: -1 }, 0);
      assert.ok(path.zs.some(z => z > 8));
      assert.ok(path.ss.every((s, i) => !i || s > path.ss[i - 1])); lengths.push(path.length);
    }
  }
  assert.ok(Math.abs(lengths[0] - lengths[2]) < 1e-8);
  assert.ok(Math.abs(lengths[1] - lengths[3]) < 1e-8);
});

test('parallel curves sharing reservation cells do not acquire an invisible connection', () => {
  const merged = new Map<string, PlacedBuilding>();
  for (const z of [5.25, 6.25]) for (const b of pieces([{ x: 4.5, z }, { x: 15.5, z }])) {
    const key = `${b.position.x},${b.position.z}`, old = merged.get(key);
    if (old) old.freeformSegments!.push(...b.freeformSegments!);
    else merged.set(key, { ...b, id: key });
  }
  const net = new RoadNetwork([...merged.values()], 40);
  assert.equal(net.findRoute(net.tileAt(4, 5)!, [0, 1, 2, 3], { tile: net.tileAt(15, 6)!, exitDir: -1 }), null);
});

test('true geometric intersections join curved routes', () => {
  const horizontal = pieces([{ x: 4.5, z: 8.5 }, { x: 15.5, z: 8.5 }]);
  const vertical = pieces([{ x: 10.5, z: 4.5 }, { x: 10.5, z: 15.5 }]);
  const merged = new Map(horizontal.map(b => [`${b.position.x},${b.position.z}`, b]));
  for (const b of vertical) {
    const key = `${b.position.x},${b.position.z}`, old = merged.get(key);
    if (old) old.freeformSegments!.push(...b.freeformSegments!);
    else merged.set(key, { ...b, id: 'vertical'+b.id });
  }
  const net = new RoadNetwork([...merged.values()], 40);
  const steps = net.findRoute(net.tileAt(4, 8)!, [0], { tile: net.tileAt(10, 15)!, exitDir: -1 }); assert.ok(steps);
  const path = net.buildPath({ steps, entering: false, exitDir: -1 }, 0);
  assert.ok(path.length > 10);
  assert.ok(path.xs.every(x => x <= 10.8));
});

test('a moving car cannot reverse at a centreline sample to reach a destination behind it', () => {
  const buildings = pieces([{ x: 4.5, z: 5.5 }, { x: 15.5, z: 5.5 }]), graph = new FreeformNetwork(buildings);
  const a = buildings.find(b => b.position.x === 10)!, b = buildings.find(b => b.position.x === 5)!;
  assert.equal(graph.route({ x: 10.5, z: 5.5 }, a.id, { x: 5.5, z: 5.5 }, b.id, { x: 1, z: 0 }), null);
});

test('a train keeps its forward direction around a curved loop when its destination is behind it', () => {
  const path = smoothTransportStroke([{ x: 5.5, z: 5.5 }, { x: 16.5, z: 5.5 }, { x: 16.5, z: 16.5 }, { x: 5.5, z: 16.5 }, { x: 5.5, z: 5.5 }]);
  const net = new RailNetwork(pieces(path, BuildingType.RAIL_TRACK), 40);
  const steps = net.findRoute(net.tileAt(9, 5)!, [0], net.tileAt(8, 5)!); assert.ok(steps);
  const route = net.buildPath(steps);
  assert.ok(route.length > 25, `train loops forward, arc length ${route.length}`);
  assert.ok(route.xs[2] > route.xs[0]);
});
