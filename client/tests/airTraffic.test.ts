import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, createEmptyGrid, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    // What Vite does that Node does not: plain JSON imports, and the base path.
    if (url.endsWith('.json')) {
      return { format: 'module', source: `export default ${readFileSync(new URL(url), 'utf8')}`, shortCircuit: true };
    }
    const loaded = nextLoad(url, context);
    return url.includes('/client/src/')
      ? { ...loaded, source: String(loaded.source).replaceAll('import.meta.env.BASE_URL', '"http://localhost/"') }
      : loaded;
  },
});

(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};
(globalThis as { ProgressEvent?: unknown }).ProgressEvent ??= class extends Event {};
(globalThis as { self?: unknown }).self ??= globalThis;
globalThis.fetch = async input => {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input));
  return new Response(readFileSync(new URL(`../public${pathname}`, import.meta.url)));
};

const { loadAirport, createAirport, createAircraft } = await import('../src/world/Airport.ts');
const { AirTraffic } = await import('../src/world/AirTraffic.ts');
const { AirRoutes } = await import('../src/world/AirRoutes.ts');
const { CityRenderer } = await import('../src/world/CityRenderer.ts');
await loadAirport();

const DT = 1 / 30;

function site(yaw = 0, x = 20, level = 0) {
  const model = new THREE.Group();
  model.add(createAirport(level));
  model.position.set(x, 0, 20);
  model.rotation.y = yaw;
  return { id: 'a', model, level };
}

const parkedIn = (model: THREE.Object3D) => model.getObjectByName('parked-aircraft')!;
const named = (traffic: { group: THREE.Group }, name: string) =>
  traffic.group.children[0].children.filter((o): o is THREE.Group => o.name === name);
const planesOf = (traffic: { group: THREE.Group }) => named(traffic, 'plane');

for (const level of [0, 1, 2, 3]) test(`level ${level}: planes take off, fly away, and come back to land and park`, () => {
  const traffic = new AirTraffic(() => 0);
  const airport = site(0, 20, level);
  traffic.sync([airport]);
  assert.equal(parkedIn(airport.model).visible, false);
  const planes = planesOf(traffic);
  assert.equal(planes.length, level ? 5 : 3);
  // One runway, or one to take off from and another to land on.
  const lanes = { up: level < 2 ? 30 : 26, down: level < 2 ? 30 : 34.3 };

  const landings = planes.map(() => 0), takeoffs = planes.map(() => 0);
  const last = planes.map(p => ({ visible: p.visible, at: p.position.clone(), yaw: p.rotation.y }));
  for (let t = 0; t < 600; t += DT) {
    traffic.update(DT);
    planes.forEach((p, i) => {
      const was = last[i];
      if (p.visible && was.visible) {
        const step = p.position.distanceTo(was.at);
        assert.ok(step < 2, `plane ${i} jumped ${step} m`);
        const turn = Math.abs(Math.atan2(Math.sin(p.rotation.y - was.yaw), Math.cos(p.rotation.y - was.yaw)));
        assert.ok(turn < 0.2, `plane ${i} snapped round ${turn} rad`);
        if (was.at.y === 0 && p.position.y > 0) takeoffs[i]++;
        if (was.at.y > 0 && p.position.y === 0) landings[i]++;
        // Only ever off the ground over the runway's line.
        if (p.position.y > was.at.y) assert.ok(Math.abs(p.position.z - lanes.up) < 0.01);
        if (p.position.y < was.at.y) assert.ok(Math.abs(p.position.z - lanes.down) < 0.01);
      }
      was.visible = p.visible; was.at.copy(p.position); was.yaw = p.rotation.y;
    });
    const grounded = planes.filter(p => p.visible && p.position.y < 5);
    for (const a of grounded) for (const b of grounded) {
      if (a !== b) assert.ok(a.position.distanceTo(b.position) > 14, 'two planes on the ground are too close');
    }
  }
  assert.ok(landings.every(n => n >= 1), `landings ${landings}`);
  assert.ok(takeoffs.every(n => n >= 1), `takeoffs ${takeoffs}`);
});

test('the fleet mixes two types of aircraft, each painted for its gate', () => {
  const fleet = createAircraft(1);
  assert.deepEqual(fleet.map(plane => plane.kind).sort(), ['airliner', 'airliner', 'airliner', 'jetliner', 'jetliner']);
  const tails = fleet.filter(plane => plane.kind === 'jetliner').map(({ model }) => {
    const tail = (model.getObjectByName('body')!.children as THREE.Mesh[])
      .map(mesh => mesh.material as THREE.MeshStandardMaterial).find(material => material.name === 'jetliner-livery')!;
    return tail.color.getHex();
  });
  // Each plane has its own tail paint, as a stand's livery.
  assert.equal(new Set(tails).size, 2);
  for (const { model } of fleet) {
    const box = new THREE.Box3().setFromObject(model);
    assert.ok(Math.abs(box.min.y) < 0.05, 'wheels on the ground');
    assert.ok(box.max.z - box.min.z > 15 && box.max.z - box.min.z < 16.5, 'the length of a stand');
  }
});

test('the gear is down on the ground and folded away in the climb and the approach', () => {
  const traffic = new AirTraffic(() => 0);
  traffic.sync([site()]);
  const planes = planesOf(traffic);
  let flown = 0;
  for (let t = 0; t < 120; t += DT) {
    traffic.update(DT);
    for (const p of planes) {
      if (!p.visible) continue;
      const gear = p.getObjectByName('gear')!;
      if (p.position.y === 0) assert.ok(gear.visible && gear.scale.y === 1);
      if (p.position.y > 20) { assert.equal(gear.visible, false); flown++; }
    }
  }
  assert.ok(flown > 0);
});

test('each truck calls at its own parked plane, and is home before the plane moves', () => {
  const traffic = new AirTraffic(() => 0);
  traffic.sync([site()]);
  const planes = planesOf(traffic), trucks = named(traffic, 'truck');
  assert.equal(trucks.length, 3);
  const home = trucks.map(t => t.position.z), stand = [1, 2.6, 1];
  const calls = trucks.map(() => 0);
  for (let t = 0; t < 400; t += DT) {
    traffic.update(DT);
    trucks.forEach((truck, i) => {
      const out = truck.position.z - home[i];
      const parked = planes[i].visible && planes[i].position.y === 0 && Math.abs(planes[i].position.z - stand[i]) < 0.3;
      if (out > 0.5) assert.ok(parked, `truck ${i} was out without its plane`);
      if (out > 5) calls[i]++;
    });
  }
  assert.ok(calls.every(n => n > 0), `${calls}`);
});

test('planes climb more steeply over towers, whichever way the airport is turned', () => {
  /** Highest a plane on its way in gets over the point 150 m out from the runway's middle. */
  const heightOverTown = (yaw: number, tower: number): number => {
    const along = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const traffic = new AirTraffic((x, z) => {
      const far = Math.abs((x - 20) * along.x + (z - 20) * along.z);
      assert.ok(far > 5, 'the airport itself is not an obstacle');
      return far > 12 && far < 13 ? tower : 0;
    });
    traffic.sync([site(yaw)]);
    let height = 0;
    for (let t = 0; t < 20; t += DT) {
      traffic.update(DT);
      for (const p of planesOf(traffic)) if (p.visible && Math.abs(Math.abs(p.position.x) - 150) < 3) height = Math.max(height, p.position.y);
    }
    return height;
  };
  for (const yaw of [0, Math.PI / 2]) {
    const open = heightOverTown(yaw, 0), over = heightOverTown(yaw, 3);
    assert.ok(open > 20 && open < 36, `${open} m over open ground`);
    assert.ok(over > 36, `${over} m over a 36 m tower`);
  }
});

test('an upgraded airport keeps its flights; a moved or removed one does not', () => {
  const traffic = new AirTraffic(() => 0);
  traffic.sync([site()]);
  const group = traffic.group.children[0];
  const upgraded = site();
  traffic.sync([upgraded]);
  assert.equal(traffic.group.children[0], group);
  assert.equal(parkedIn(upgraded.model).visible, false);
  traffic.sync([site(0, 30)]);
  assert.notEqual(traffic.group.children[0], group);
  traffic.sync([]);
  assert.equal(traffic.group.children.length, 0);
});

test('an upgrade that opens gates brings their planes in by air', () => {
  const traffic = new AirTraffic(() => 0);
  traffic.sync([site()]);
  const before = planesOf(traffic);
  traffic.sync([site(0, 20, 1)]);
  const after = planesOf(traffic);
  assert.deepEqual(after.slice(0, 3), before);
  assert.equal(after.length, 5);
  assert.ok(after.slice(3).every(p => !p.visible));
  assert.equal(named(traffic, 'truck').length, 5);
});

test('two runways get more planes through', () => {
  const landings = (level: number): number => {
    const traffic = new AirTraffic(() => 0);
    traffic.sync([site(0, 20, level)]);
    const planes = planesOf(traffic), was = planes.map(() => 0);
    let count = 0;
    for (let t = 0; t < 1200; t += DT) {
      traffic.update(DT);
      planes.forEach((p, i) => {
        const y = p.visible ? p.position.y : 0;
        if (was[i] > 0 && p.visible && y === 0) count++;
        was[i] = y;
      });
    }
    return count;
  };
  const one = landings(1), two = landings(2);
  assert.ok(two > one * 1.15, `${one} landings on one runway, ${two} on two`);
});

test('the city flies planes only from a finished airport, and holds them while paused', () => {
  const scene = new THREE.Group();
  const renderer = new CityRenderer(scene, new THREE.Group());
  const airport = {
    id: 'air', type: BuildingType.TRANS_AIRPORT, position: { x: 20, z: 20 }, orientation: 'EW', placedBy: 'p', placedAt: 0,
    construction: { start: 0, end: 1000 },
  } as unknown as PlacedBuilding;
  const state = (gameTimeMs: number, speed: number) => ({
    id: 'town', name: 'Town', ownerId: 'p', resources: {}, grid: createEmptyGrid(), buildings: [airport], clock: { gameTimeMs, speed },
  }) as unknown as CityState;
  const traffic = scene.getObjectByName('air-traffic') as THREE.Group;

  renderer.syncState(state(0, 1));
  renderer.update(DT, false);
  assert.equal(traffic.children.length, 0);

  renderer.updateConstructionClock(state(1000, 1));
  renderer.update(DT, false);
  assert.equal(traffic.children.length, 1);

  for (let t = 0; t < 3; t += DT) renderer.update(DT, false);
  const flying = planesOf({ group: traffic }).find(p => p.position.y > 0)!;
  const at = flying.position.clone();
  renderer.updateConstructionClock(state(1000, 0));
  renderer.update(DT, false);
  assert.ok(flying.position.equals(at));
  renderer.updateConstructionClock(state(1001, 1));
  renderer.update(DT, false);
  assert.ok(!flying.position.equals(at));
});

/** Two or more airports with planes flying between them, as RegionView runs them. */
function network(places: { x: number; z: number; yaw?: number; level?: number }[], ground: (x: number, z: number) => number = () => 0) {
  const world = new THREE.Group();
  const routes = new AirRoutes(ground);
  world.add(routes.group);
  const towns = places.map(({ x, z, yaw = 0, level = 0 }) => {
    const town = new THREE.Group();
    town.position.set(x, 0, z);
    const traffic = new AirTraffic(() => 0);
    town.add(traffic.group);
    world.add(town);
    traffic.sync([site(yaw, 20, level)]);
    return traffic;
  });
  const run = (dt = DT, flying = towns) => {
    for (const t of flying) t.update(dt);
    routes.update(dt, flying);
  };
  const planes = towns.flatMap(planesOf);
  return { world, routes, towns, planes, run };
}

for (const places of [
  [{ x: 0, z: 0 }, { x: 64, z: 0 }],
  [{ x: 0, z: 0 }, { x: 0, z: -64, yaw: Math.PI / 2 }],
  [{ x: 0, z: 0, level: 2 }, { x: 128, z: 64, yaw: Math.PI / 2 }, { x: -64, z: 0, level: 3 }],
]) test(`planes fly between ${places.length} airports without a jump (${JSON.stringify(places.at(-1))})`, () => {
  const { routes, towns, planes, run } = network(places);
  const homeOf = (p: THREE.Object3D) => towns.findIndex(t => t.group.children[0] === p.parent);
  const last = planes.map(p => ({ visible: false, at: new THREE.Vector3(), facing: new THREE.Vector3(), home: homeOf(p) }));
  const arrivals = towns.map(() => 0);
  let flying = 0;
  for (let t = 0; t < 900; t += DT) {
    run();
    planes.forEach((p, i) => {
      const was = last[i], at = p.getWorldPosition(new THREE.Vector3()), facing = p.getWorldDirection(new THREE.Vector3());
      if (p.visible && was.visible) {
        // 64 m a second at most, at 12 m to a cell.
        assert.ok(at.distanceTo(was.at) < 0.2, `plane ${i} jumped ${at.distanceTo(was.at)} cells at ${t}`);
        assert.ok(p.parent !== routes.group || Math.abs(p.rotation.x) < 0.7, `plane ${i} pitched ${p.rotation.x} at ${t}`);
        assert.ok(facing.angleTo(was.facing) < 0.2, `plane ${i} snapped round ${facing.angleTo(was.facing)} at ${t}`);
      }
      if (p.parent === routes.group) {
        flying++;
        assert.ok(p.visible && at.y > 3, `${at.y} cells up`);
      } else if (homeOf(p) !== was.home && p.visible) {
        arrivals[homeOf(p)]++;
        was.home = homeOf(p);
      }
      was.visible = p.visible; was.at.copy(at); was.facing.copy(facing);
    });
    for (const town of towns) {
      const down = planesOf(town).filter(p => p.visible && p.position.y < 5);
      for (const a of down) for (const b of down) if (a !== b) assert.ok(a.position.distanceTo(b.position) > 14, 'too close on the ground');
    }
  }
  assert.ok(flying > 0);
  assert.ok(arrivals.every(n => n >= 4), `arrivals ${arrivals}`);
});

test('planes on their way climb over the hills between two towns', () => {
  const { routes, run } = network([{ x: 0, z: 0 }, { x: 128, z: 0 }], x => x > 82 && x < 92 ? 14 : 0);
  let over = 0;
  for (let t = 0; t < 400; t += DT) {
    run();
    for (const p of routes.group.children) {
      const at = p.getWorldPosition(new THREE.Vector3());
      if (at.x > 82 && at.x < 92) { over++; assert.ok(at.y > 14, `${at.y} over a hill of 14`); }
    }
  }
  assert.ok(over > 0);
});

test('a flight is dropped when its destination goes, and both airports carry on', () => {
  for (const how of ['removed', 'hidden', 'reset'] as const) {
    const { routes, towns, run } = network([{ x: 0, z: 0 }, { x: 64, z: 0 }]);
    for (let t = 0; t < 600 && !routes.group.children.length; t += DT) run();
    assert.ok(routes.group.children.length > 0);
    if (how === 'removed') for (const t of towns) t.sync([]);
    if (how === 'reset') routes.reset();
    run(DT, how === 'hidden' ? [towns[0]] : towns);
    if (how === 'hidden') run(DT, [towns[1]]);
    assert.equal(routes.group.children.length, 0, how);
    if (how === 'removed') continue;
    for (const t of towns) assert.equal(planesOf(t).length, 3);
    let again = 0;
    for (let t = 0; t < 600; t += DT) { run(); again += routes.group.children.length; }
    assert.ok(again > 0, `${how}: they fly again`);
  }
});

test('a lone airport flies elsewhere', () => {
  const { routes, planes, run } = network([{ x: 0, z: 0 }]);
  let away = 0;
  for (let t = 0; t < 200; t += DT) { run(); away += planes.filter(p => !p.visible).length; }
  assert.ok(away > 0);
  assert.equal(routes.group.children.length, 0);
});
