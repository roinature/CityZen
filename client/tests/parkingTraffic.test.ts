import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CityRoom, createEmptyGrid, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { CarManager } = await import('../src/world/CarManager.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { layoutParkingLots } = await import('../src/world/ParkingLayout.ts');
const { routeIn, routeOut } = await import('../src/world/ParkingRoutes.ts');

const at = (type: BT, x: number, z: number): PlacedBuilding => ({ id: `${type}:${x}:${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0 });
const fill = (type: BT, x: number, z: number, w: number, d: number) => Array.from({ length: w * d }, (_, i) => at(type, x + i % w, z + Math.floor(i / w)));

test('every route keeps to the lanes, the aisles and its own bay, without sharp kinks', () => {
  let routes = 0;
  for (const [e, s] of [[0, 1], [1, 0], [1, 1]]) for (let w = 2; w <= 8; w++) for (let d = 2; d <= 8; d++) {
    const buildings = [...fill(BT.PARKING, 10, 10, w, d), ...(s ? fill(BT.ROAD_STREET, 8, 10 + d, w + 4, 1) : []), ...(e ? fill(BT.ROAD_STREET, 10 + w, 8, 1, d + 4) : [])];
    const [lot] = layoutParkingLots(buildings, indexRoads(buildings));
    let usable = 0;
    for (const bay of lot.bays) for (const gate of lot.entrances) {
      const back = routeOut(lot, gate, bay, false), into = routeIn(lot, gate, bay);
      if (into && back) usable++;
      for (const [name, route] of [['in', into], ['out', routeOut(lot, gate, bay, true)], ['back', back]] as const) {
        if (!route) continue;
        routes++;
        const label = `${w}x${d} ${e}${s} ${name}`;
        const open = [...lot.aisles, ...lot.lanes, bay];
        route.points.forEach(([x, z], i) => {
          assert.ok(Number.isFinite(x) && Number.isFinite(z), label);
          assert.ok(open.some(b => x > b.x0 - .08 && x < b.x1 + .08 && z > b.z0 - .08 && z < b.z1 + .08), `${label}: point ${x.toFixed(2)},${z.toFixed(2)} off the driving area`);
          if (i < 1 || i >= route.points.length - 1 || i === route.reverse) return;
          const a = route.points[i - 1], b = route.points[i + 1];
          const l1 = Math.hypot(x - a[0], z - a[1]), l2 = Math.hypot(b[0] - x, b[1] - z);
          if (l1 < 1e-6 || l2 < 1e-6) return;
          assert.ok(((x - a[0]) * (b[0] - x) + (z - a[1]) * (b[1] - z)) / l1 / l2 > .55, `${label}: kink at ${i}`);
        });
      }
    }
    assert.ok(usable > 0, `${w}x${d}: some bays can be driven to`);
  }
  assert.ok(routes > 5000, `${routes}`);
});

/** The same chances on every run. */
function seed(n: number) {
  Math.random = () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

/** A block of streets with lots on it, and a few cars. */
function town(cars: number, chance = Number(process.env.SEED ?? 1)) {
  seed(chance);
  const state = new CityRoom('pt', 'PT', 'qa', 'QA').state;
  state.grid = createEmptyGrid();
  state.buildings = [
    ...fill(BT.ROAD_STREET, 4, 10, 21, 1), ...fill(BT.ROAD_STREET, 4, 22, 21, 1), ...fill(BT.ROAD_STREET, 4, 11, 1, 11), ...fill(BT.ROAD_STREET, 24, 11, 1, 11),
    ...fill(BT.PARKING, 8, 11, 5, 4), ...fill(BT.PARKING, 15, 19, 4, 3), ...fill(BT.PARKING, 20, 8, 2, 2),
  ];
  const manager = new CarManager(new THREE.Scene()), m = manager as any;
  m.createAmbientMesh = () => {
    const mesh = new THREE.Group(); mesh.scale.setScalar(.65);
    mesh.add(new THREE.Mesh(new THREE.BoxGeometry(.55, .2, .24), new THREE.MeshStandardMaterial()));
    return mesh;
  };
  for (const model of ['pickup', 'cheetah', 'mini', 'civic', 'fiesta', 'kansai']) m[`${model}Status`] = 'failed';
  manager.setMaxCars(cars);
  return { manager, m, state };
}

test('traffic drives into bays, parks, and leaves again, without jumps, collisions or vanishing', () => {
  const { manager, m, state } = town(8);
  const last = new Map<any, { x: number; z: number; yaw: number; slot?: string; way?: string }>();
  let arrived = 0, left = 0, reversed = 0, hits = 0, moving = 0, longest = 0;
  const waiting = new Map<any, number>();
  for (let frame = 0; frame < 60 * 400; frame++) {
    manager.update(1 / 60, state);
    const held = new Set<string>();
    for (const car of m.cars) {
      const before = last.get(car);
      if (before) {
        const step = Math.hypot(car.x - before.x, car.z - before.z);
        assert.ok(step < .06, `no jumps (${step})`);
        if (!before.slot && car.lotSlot) arrived++;
        if (before.slot && !car.lotSlot) { left++; assert.ok(step < .01, 'sets off from where it stood'); }
        if (car.parking && step > 1e-5) {
          const forward = ((car.x - before.x) * Math.cos(car.yaw) - (car.z - before.z) * Math.sin(car.yaw)) / step;
          if (car.s < car.parking.reverseS) { reversed++; assert.ok(forward < .3, `backs out (${forward})`); }
        }
      }
      for (const key of [car.lotSlot, car.parking?.way === 'in' ? car.parking.slot : undefined]) if (key) { assert.ok(!held.has(key), 'one car to a bay'); held.add(key); }
      if (car.parking && m.onLot(car)) {
        moving++;
        const still = car.v < .01 ? (waiting.get(car) ?? 0) + 1 : 0;
        waiting.set(car, still); longest = Math.max(longest, still);
        for (const other of m.cars) if (other !== car && !other.lotSlot && Math.hypot(other.x - car.x, other.z - car.z) < .15) hits++;
      }
      last.set(car, { x: car.x, z: car.z, yaw: car.yaw, slot: car.lotSlot, way: car.parking?.way });
    }
    for (const [car, was] of last) if (!m.cars.includes(car)) { assert.ok(!was.slot && !was.way, 'never vanishes on a lot'); last.delete(car); }
  }
  console.log({ arrived, left, reversed, hits, moving, longest: longest / 60 });
  assert.ok(arrived >= 8, `${arrived} parked`);
  assert.ok(left >= 8, `${left} left`);
  assert.ok(reversed > 0, 'some backed out');
  assert.ok(hits / moving < .005, `${hits} of ${moving} frames overlapping`);
  assert.ok(longest / 60 < 25, `waited ${longest / 60} s`);
});

test('a car whose lot is bulldozed while it is on the road drives on', () => {
  const { manager, m, state } = town(8);
  for (let i = 0; i < 60 * 300; i++) {
    manager.update(1 / 60, state);
    const car = m.cars.find((c: any) => c.parking?.way === 'in' && !m.onLot(c));
    if (!car) continue;
    state.buildings = state.buildings.filter(b => b.type !== BT.PARKING);
    for (let k = 0; k < 120; k++) manager.update(1 / 60, state);
    assert.ok(m.cars.includes(car));
    assert.equal(car.parking, undefined);
    assert.ok(!m.cars.some((c: any) => c.lotSlot));
    return;
  }
  assert.fail('no car set out for a lot');
});

test('taking over a car on its way to a bay frees the bay', () => {
  const { manager, m, state } = town(8);
  for (let i = 0; i < 60 * 300; i++) {
    manager.update(1 / 60, state);
    const car = m.cars.find((c: any) => c.parking?.way === 'in');
    if (!car) continue;
    m.release(car);
    assert.equal(car.parking, undefined);
    return;
  }
  assert.fail('no car set out for a lot');
});
