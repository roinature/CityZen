import { finishConstruction } from '../../shared/tests/finishConstruction.ts';
import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType,
  CityRoom,
  PopulationManager,
  S2C,
  SERVICE_BUILDING_FLEETS,
  createEmptyGrid,
  routeBusLine,
  type CityEmergencyOutcome,
  type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

// Contact shadows draw onto a canvas; a stub is enough off-screen.
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 64 }),
      beginPath() {}, moveTo() {}, bezierCurveTo() {}, closePath() {}, clip() {},
      fillStyle: '',
    }),
  }),
};

const { CarManager } = await import('../src/world/CarManager.ts');
const { EmergencyEffects } = await import('../src/world/EmergencyEffects.ts');
const { BuildingFactory } = await import('../src/world/BuildingFactory.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { createServiceVehicleMesh } = await import('../src/world/ServiceVehicles.ts');
const { emergencyVehicleDoors, poseEmergencyVehicleDoor, disposeEmergencyVehicleDoors } = await import('../src/world/people/EmergencyVehicleDoors.ts');

for (const kind of ['police', 'fire', 'ambulance'] as const) test(`${kind} cab doors preserve body geometry, UVs and material batching`, () => {
  const mesh = createServiceVehicleMesh(kind).group;
  mesh.scale.setScalar(1);
  const originals = new Map<THREE.Mesh, THREE.BufferGeometry>();
  mesh.traverse(o => { if (o instanceof THREE.Mesh) originals.set(o, o.geometry); });
  const area = () => {
    mesh.updateMatrixWorld(true);
    let total = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    mesh.traverse(o => {
      if (!(o instanceof THREE.Mesh) || o.name === 'contact-shadow') return;
      const g = o.geometry, p = g.getAttribute('position');
      for (let i = 0; i < (g.index?.count ?? p.count); i += 3) {
        a.fromBufferAttribute(p, g.index?.getX(i) ?? i).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(p, g.index?.getX(i + 1) ?? i + 1).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(p, g.index?.getX(i + 2) ?? i + 2).applyMatrix4(o.matrixWorld);
        total += b.sub(a).cross(c.sub(a)).length() / 2;
      }
    });
    return total;
  };
  const before = area();
  const vehicle = { id: 1, incidentId: 'qa', kind, mesh, x: 0, z: 0, yaw: 0, halfLength: .3, halfWidth: .14 };
  const rig = emergencyVehicleDoors(vehicle);
  assert.ok([...rig.pivots.values()].every(pivot => pivot.children.length > 0));
  assert.ok(Math.abs(area() - before) < 1e-6, 'Closed doors neither add nor lose body surface');
  for (const pivot of rig.pivots.values()) pivot.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    assert.ok(o.geometry.groups.length <= 8, 'Cut triangles are merged into material batches');
    const uv = o.geometry.getAttribute('uv');
    assert.ok(uv && [...uv.array].every(Number.isFinite));
  });
  poseEmergencyVehicleDoor(vehicle, 1, 1);
  assert.ok(rig.pivots.get(1)!.rotation.y > 1);
  assert.equal(rig.pivots.get(-1)!.rotation.y, 0);
  disposeEmergencyVehicleDoors(mesh);
  for (const [part, original] of originals) assert.equal(part.geometry, original);
  assert.ok(!mesh.children.some(child => child.name.startsWith('crew-door-')));
});
const { findDepotDriveway } = await import('../src/world/DepotDriveway.ts');

let nextId = 1;
const place = (type: BuildingType, x: number, z: number): PlacedBuilding => ({
  id: `b${nextId++}`, type, position: { x, z }, placedBy: 'p1', placedAt: 0,
});

function buildTown(service: BuildingType) {
  const buildings: PlacedBuilding[] = [];
  // An east-west street with a north-south street crossing it.
  for (let x = 2; x <= 40; x++) buildings.push(place(BuildingType.ROAD_STREET, x, 10));
  for (let z = 2; z <= 30; z++) if (z !== 10) buildings.push(place(BuildingType.ROAD_STREET, 21, z));
  const depot = place(service, 5, 11);
  buildings.push(depot);
  for (let x = 25; x <= 38; x += 3) buildings.push(place(BuildingType.ZONE_RESIDENTIAL, x, 9));
  for (let z = 15; z <= 28; z += 3) buildings.push(place(BuildingType.ZONE_RESIDENTIAL, 22, z));
  const state = { buildings, grid: new Array(64).fill(null).map(() => []) };
  return { state, depot };
}

for (const [service, kind] of [
  [BuildingType.FIRE_STATION, 'fire'],
  [BuildingType.POLICE_STATION, 'police'],
  [BuildingType.HEALTH_CLINIC, 'ambulance'],
  [BuildingType.WATER_SEWAGE_PLANT, 'garbage'],
  [BuildingType.TRANS_TAXI_STATION, 'taxi'],
] as const) {
  test(`${kind} vehicles leave their depot, drive out and come back`, () => {
    const scene = new THREE.Scene();
    const cars = new CarManager(scene);
    cars.setMaxCars(0); // service vehicles only
    const { state, depot } = buildTown(service);
    const home = { x: depot.position.x + 1, z: depot.position.z + 1 };

    let farthest = 0;
    let dwelled = false;
    let returned = false;
    let seen = false;
    let tracked: { id: number } | null = null;
    for (let frame = 0; frame < 60 * 240 && !returned; frame++) {
      cars.update(1 / 60, state as never);
      const list = (cars as unknown as { cars: { id: number; x: number; z: number; leaving: number; service?: { kind: string; home: string; returning: boolean; dwell: number } }[] }).cars;
      const v = tracked ? list.find(c => c.id === tracked!.id) : list.find(c => c.service);
      if (!v) {
        if (tracked) assert.fail('vehicle vanished before returning');
        continue;
      }
      tracked = v;
      seen = true;
      assert.equal(v.service!.kind, kind);
      assert.equal(v.service!.home, depot.id);
      farthest = Math.max(farthest, Math.abs(v.x - home.x) + Math.abs(v.z - home.z));
      if (v.service!.dwell > 0) dwelled = true;
      if (v.leaving >= 0) {
        assert.ok(v.service!.returning, 'only leaves once back at base');
        // Pulls into the depot's enclosed garage bay without shrinking away.
        assert.equal((v as unknown as { mesh: THREE.Group }).mesh.scale.x, 1, 'vehicle must not shrink when entering driveway bay');
        assert.equal((v as unknown as { mesh: THREE.Group }).mesh.visible, false, 'vehicle hides once inside the enclosed garage bay');
        assert.ok(Math.abs(v.x - home.x) < 1.6 && Math.abs(v.z - home.z) < 1.6, `back near depot (${v.x}, ${v.z})`);
        returned = true;
      }
    }
    assert.ok(seen, 'a vehicle was dispatched');
    assert.ok(dwelled, 'it stopped somewhere in town');
    assert.ok(farthest >= 6, `it drove into town (${farthest.toFixed(1)} cells)`);
    assert.ok(returned, 'it came back');
  });
}

test('a bus line calls at its stops in order, then pulls into its depot', () => {
  const scene = new THREE.Scene();
  const cars = new CarManager(scene);
  cars.setMaxCars(0);
  const { state, depot } = buildTown(BuildingType.TRANS_BUS_DEPOT);
  const stops = [{ x: 30, z: 10 }, { x: 21, z: 22 }];
  Object.assign(state, {
    busLines: [{ id: 'L1', name: 'Red', color: '#e53935', startDepotId: depot.id, endDepotId: depot.id, stops, buses: 1 }],
  });
  const home = { x: depot.position.x + 1, z: depot.position.z + 1 };

  const called: { x: number; z: number }[] = [];
  let dwelling = false;
  let returned = false;
  let tracked: { id: number } | null = null;
  for (let frame = 0; frame < 60 * 300 && !returned; frame++) {
    cars.update(1 / 60, state as never);
    const list = (cars as unknown as { cars: { id: number; x: number; z: number; leaving: number; service?: { line?: { id: string }; home: string; dwell: number } }[] }).cars;
    const v = tracked ? list.find(c => c.id === tracked!.id) : list.find(c => c.service?.line);
    if (!v) {
      if (tracked) assert.fail('bus vanished before returning');
      continue;
    }
    tracked = v;
    assert.equal(v.service!.home, depot.id);
    if (v.service!.dwell > 0 && !dwelling) called.push({ x: v.x, z: v.z });
    dwelling = v.service!.dwell > 0;
    if (v.leaving >= 0) {
      assert.ok(Math.abs(v.x - home.x) < 1.6 && Math.abs(v.z - home.z) < 1.6, `back near depot (${v.x}, ${v.z})`);
      returned = true;
    }
  }
  assert.equal(called.length, stops.length, `called at ${JSON.stringify(called)}`);
  called.forEach((at, i) => {
    assert.ok(Math.abs(at.x - (stops[i].x + 0.5)) < 1 && Math.abs(at.z - (stops[i].z + 0.5)) < 1, `stop ${i + 1} at ${at.x}, ${at.z}`);
  });
  assert.ok(returned, 'it came back');
});

/** Drives one bus round a line and returns how far it went (cells), and where it stopped. */
function driveLine(room: CityRoom, stops: { x: number; z: number }[]) {
  const depot = room.state.buildings.find(b => b.type === BuildingType.TRANS_BUS_DEPOT)!;
  const saved = room.saveBusLine({ name: 'L', color: '#e53935', startDepotId: depot.id, endDepotId: depot.id, stops, buses: 1 });
  assert.ok(saved.success, saved.error);
  const cars = new CarManager(new THREE.Scene());
  cars.setMaxCars(0);
  let driven = 0;
  let last: { x: number; z: number } | null = null;
  const called: { x: number; z: number }[] = [];
  let dwelling = false;
  for (let frame = 0; frame < 60 * 900; frame++) {
    cars.update(1 / 60, room.state as never);
    const bus = (cars as unknown as { cars: { x: number; z: number; leaving: number; service?: { line?: unknown; dwell: number } }[] }).cars.find(c => c.service?.line);
    if (!bus) { if (last) break; continue; }
    if (last) driven += Math.hypot(bus.x - last.x, bus.z - last.z);
    last = { x: bus.x, z: bus.z };
    if (bus.service!.dwell > 0 && !dwelling) called.push({ x: Math.floor(bus.x), z: Math.floor(bus.z) });
    dwelling = bus.service!.dwell > 0;
    if (bus.leaving >= 0) return { driven, called, planned: routeBusLine(room.state, room.state.busLines![0]).path.length - 1 };
  }
  assert.fail('the bus did not finish its round');
}

function gridRoom(): CityRoom {
  const room = new CityRoom('c-grid', 'Grid', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.unlimitedMoney = true;
  room.addPlayer('p1', 'Mayor');
  for (let a = 4; a <= 28; a += 6) {
    for (let b = 4; b <= 28; b++) {
      room.placeBuilding('p1', { x: a, z: b }, BuildingType.ROAD_STREET);
      room.placeBuilding('p1', { x: b, z: a }, BuildingType.ROAD_STREET);
    }
  }
  // An east-west avenue across the middle of the grid.
  for (let x = 4; x <= 28; x++) room.placeBuilding('p1', { x, z: 19 }, BuildingType.ROAD_AVENUE, undefined, 'EW');
  assert.ok(room.placeBuilding('p1', { x: 5, z: 5 }, BuildingType.TRANS_BUS_DEPOT).success);
  finishConstruction(room.state);
  return room;
}

test('buses drive the route drawn for their line, calling at each stop', () => {
  // Two stops mid-block, and two on the avenue: one clicked on each carriageway.
  for (const stops of [
    [{ x: 13, z: 10 }, { x: 10, z: 25 }, { x: 25, z: 22 }],
    [{ x: 13, z: 19 }, { x: 24, z: 20 }, { x: 19, z: 4 }],
  ]) {
    const { driven, called, planned } = driveLine(gridRoom(), stops);
    assert.equal(called.length, stops.length, `called at ${JSON.stringify(called)}`);
    // Only the driveway in and out of the depot is not on the drawn route.
    assert.ok(Math.abs(driven - planned) <= 8, `drove ${driven.toFixed(1)} cells, the drawn route is ${planned}`);
  }
});

function createEmergencyTestRoom() {
  const events: Array<{ event: string; data: unknown }> = [];
  class TestRoom extends CityRoom {
    protected override broadcast(event: string, data: unknown): void {
      events.push({ event, data });
    }
  }
  const room = new TestRoom('c-em', 'Metro', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.unlimitedMoney = true;
  room.addPlayer('p1', 'Mayor');

  // Straight east-west street
  for (let x = 4; x <= 30; x++) {
    room.placeBuilding('p1', { x, z: 12 }, BuildingType.ROAD_STREET);
  }

  // Developed zones along the street
  for (let i = 0; i < 4; i++) {
    const x = 18 + i * 3;
    room.placeBuilding('p1', { x, z: 11 }, i % 2 === 0 ? BuildingType.ZONE_RESIDENTIAL : BuildingType.ZONE_COMMERCIAL);
    const b = room.state.buildings.find(item => item.position.x === x && item.position.z === 11)!;
    b.developmentLevel = 2;
    b.developedAt = 1;
  }

  const pop = new PopulationManager();
  pop.initWorldPopulation(30, 0);
  pop.seedCity(room.id, 20);
  pop.assignPeopleToZones(room.id, room.state.buildings);

  return { room, pop, events };
}

for (const [emergencyKind, serviceBuilding, expectedVehicle] of [
  ['fire', BuildingType.FIRE_STATION, 'fire'],
  ['robbery', BuildingType.POLICE_STATION, 'police'],
  ['medical', BuildingType.HEALTH_CLINIC, 'ambulance'],
  ['sewage_overflow', BuildingType.WATER_SEWAGE_PLANT, 'garbage'],
] as const) {
  test(`${emergencyKind} dispatches a ${expectedVehicle} vehicle to the incident, resolves it, and returns to depot`, () => {
    const { room, events } = createEmergencyTestRoom();
    room.placeBuilding('p1', { x: 6, z: 13 }, serviceBuilding);
    finishConstruction(room.state);

    const target = room.state.buildings.find(b => b.position.x === 24 && b.position.z === 11)!;
    const em = room.spawnEmergency(emergencyKind, target.id)!;
    assert.ok(em, 'emergency spawned');

    const scene = new THREE.Scene();
    const cars = new CarManager(scene);
    const effects = new EmergencyEffects();
    scene.add(effects.group);
    cars.setMaxCars(0);

    let arrivedCount = 0;
    let resolvedCount = 0;
    cars.onEmergencyArrived = (id) => {
      assert.equal(id, em.id);
      arrivedCount++;
      room.markEmergencyResponding(id);
    };
    cars.onEmergencyResolved = (id) => {
      assert.equal(id, em.id);
      resolvedCount++;
      room.resolveEmergency(id);
    };

    effects.update(1 / 60, room.state);
    assert.equal(effects.group.children.length, 1, '3D visual effect added while emergency active');

    let returnedHome = false;
    for (let frame = 0; frame < 60 * 90 && !returnedHome; frame++) {
      cars.update(1 / 60, room.state);
      effects.update(1 / 60, room.state);
      const list = (cars as unknown as { cars: { leaving: number; service?: { kind: string; returning: boolean } }[] }).cars;
      if (resolvedCount > 0 && list.some(c => c.service?.kind === expectedVehicle && c.service.returning && c.leaving >= 0)) {
        returnedHome = true;
      }
    }

    assert.equal(arrivedCount, 1, 'responder arrived on scene');
    assert.equal(resolvedCount, 1, 'responder resolved the emergency');
    assert.equal(room.state.emergencies?.length ?? 0, 0, 'emergency cleared from city state');
    assert.equal(effects.group.children.length, 0, '3D visual effect cleaned up after resolution');
    assert.ok(returnedHome, 'responder drove back to its depot afterwards');

    const outcomeEvt = events.find(e => e.event === S2C.EMERGENCY_OUTCOME) as { data: { outcome: CityEmergencyOutcome } } | undefined;
    assert.equal(outcomeEvt?.data.outcome.resolution, 'resolved');
    assert.equal(outcomeEvt?.data.outcome.deaths, 0);
  });
}

for (const [kind, depot] of [['fire', BuildingType.FIRE_STATION], ['robbery', BuildingType.POLICE_STATION],
  ['medical', BuildingType.HEALTH_CLINIC]] as const) test(`${kind} holds its actual vehicle until crew work and boarding finish`, () => {
  const { room } = createEmergencyTestRoom();
  room.placeBuilding('p1', { x: 6, z: 13 }, depot); finishConstruction(room.state);
  const target = room.state.buildings.find(b => b.position.x === 24 && b.position.z === 11)!;
  const incident = room.spawnEmergency(kind, target.id)!;
  const manager = new CarManager(new THREE.Scene()); manager.setMaxCars(0);
  const internal = manager as any;
  let phase = 'walking', deployed: any, releases = 0, resolutions = 0;
  manager.emergencyCrews = {
    deploy: vehicle => { deployed = vehicle; return true; },
    working: () => phase === 'working',
    recall: () => { if (phase !== 'aboard') phase = 'boarding'; },
    aboard: () => phase === 'aboard',
    release: () => { releases++; },
  };
  manager.onEmergencyArrived = id => room.markEmergencyResponding(id);
  manager.onEmergencyResolved = id => { resolutions++; room.resolveEmergency(id); };
  for (let i = 0; i < 60 * 60 && !deployed; i++) manager.update(1 / 60, room.state);
  assert.ok(deployed);
  const car = internal.cars.find((car: any) => car.id === deployed.id);
  assert.equal(deployed.mesh, car.mesh, 'Crew receives the exact vehicle instance');
  assert.equal(deployed.incidentId, incident.id);
  const position = { x: car.x, z: car.z }, dwell = car.service.dwell;
  for (let i = 0; i < 120; i++) manager.update(1 / 60, room.state);
  assert.equal(car.service.dwell, dwell, 'Work timer waits for both people to arrive');
  assert.deepEqual({ x: car.x, z: car.z }, position);
  phase = 'working'; car.service.dwell = .01;
  manager.update(1 / 60, room.state);
  assert.equal(resolutions, 1);
  assert.equal(phase, 'boarding');
  for (let i = 0; i < 120; i++) manager.update(1 / 60, room.state);
  assert.deepEqual({ x: car.x, z: car.z }, position, 'Incident removal cannot release the vehicle early');
  assert.equal(releases, 0);
  phase = 'aboard'; manager.update(1 / 60, room.state);
  assert.equal(releases, 1);
  assert.equal(car.service.crew, undefined);
  assert.equal(car.service.returning, true, 'Homeward route begins after boarding acknowledgement');
  manager.clear();
});

test('a contractor truck delivers two workers, waits for completion, collects them and returns', async () => {
  const { room } = createEmergencyTestRoom();
  room.addPlayer('p1', 'Mayor');
  room.placeBuilding('p1', { x: 6, z: 13 }, BuildingType.FIRE_STATION); finishConstruction(room.state);
  assert.ok(room.placeBuilding('p1', { x: 25, z: 13 }, BuildingType.HEALTH_CLINIC).success);
  const target = room.state.buildings.find(b => b.position.x === 25 && b.position.z === 13)!;
  assert.ok(target);
  const manager = new CarManager(new THREE.Scene()); manager.setMaxCars(0);
  let deployed: any, ready = false, aboard = false, recall = false, released = false;
  manager.claimConstructionCrew = async id => room.claimConstructionCrew(id).success;
  manager.onConstructionCrewReady = id => { room.startConstructionCrew(id); };
  manager.emergencyCrews = { deploy: vehicle => { deployed = vehicle; return true; }, working: () => ready,
    recall: () => { recall = true; }, aboard: () => aboard, release: () => { released = true; } };
  for (let i = 0; i < 6000 && !deployed; i++) { manager.update(1 / 60, room.state); await Promise.resolve(); }
  assert.ok(deployed, 'Truck reaches the road frontage');
  assert.equal(deployed.kind, 'construction'); assert.equal(deployed.siteId, target.id);
  assert.ok(target.construction!.crewPending, 'Construction waits throughout the drive');
  const car = (manager as any).cars.find((car: any) => car.id === deployed.id);
  const position = { x: car.x, z: car.z };
  ready = true; manager.update(1 / 60, room.state);
  assert.equal(target.construction!.crewPending, false);
  assert.equal(target.construction!.crewStarted, true);
  manager.update(1 / 60, room.state);
  assert.deepEqual({ x: car.x, z: car.z }, position, 'Truck waits beside the site during work');
  room.state.clock.gameTimeMs = target.construction!.end;
  manager.update(1 / 60, room.state);
  assert.ok(recall && !released);
  for (let i = 0; i < 60; i++) manager.update(1 / 60, room.state);
  assert.deepEqual({ x: car.x, z: car.z }, position, 'Pickup waits for boarding');
  aboard = true; manager.update(1 / 60, room.state);
  assert.ok(released && car.retiring);
  assert.equal(car.constructionTrip.phase, 'returning');
  manager.clear();
});

test('a road waiting for its contractor truck is sent one before other work', async () => {
  const { room } = createEmergencyTestRoom();
  room.placeBuilding('p1', { x: 6, z: 13 }, BuildingType.FIRE_STATION); finishConstruction(room.state);
  // Other work, such as Auto maintain orders, is already waiting when the road is placed.
  for (const x of [10, 14, 25]) assert.ok(room.placeBuilding('p1', { x, z: 13 }, BuildingType.HEALTH_CLINIC).success);
  assert.ok(room.placeBuilding('p1', { x: 30, z: 11 }, BuildingType.ROAD_STREET).success);
  const road = room.state.buildings.find(b => b.position.x === 30 && b.position.z === 11)!;
  // A long job, so the road is still waiting when the first truck can leave.
  road.construction!.end = road.construction!.start + 1e9;
  const manager = new CarManager(new THREE.Scene()); manager.setMaxCars(0);
  const claimed: string[] = [];
  manager.claimConstructionCrew = async id => { claimed.push(id); return room.claimConstructionCrew(id).success; };
  manager.onConstructionCrewReady = id => { room.startConstructionCrew(id); };
  manager.emergencyCrews = { deploy: () => true, working: () => false, recall() {}, aboard: () => false, release() {} };
  for (let i = 0; i < 600 && !claimed.length; i++) { manager.update(1 / 60, room.state); await Promise.resolve(); }
  assert.equal(claimed[0], road.id, 'the road gets the first truck');
  manager.clear();
});

test('a cancelled construction job collects its delivered crew before the truck leaves', async () => {
  const { room } = createEmergencyTestRoom(); room.addPlayer('p1', 'Mayor');
  room.placeBuilding('p1', { x: 6, z: 13 }, BuildingType.FIRE_STATION); finishConstruction(room.state);
  room.placeBuilding('p1', { x: 25, z: 13 }, BuildingType.HEALTH_CLINIC);
  const manager = new CarManager(new THREE.Scene()); manager.setMaxCars(0);
  let deployed: any, recall = false, aboard = false, released = false;
  manager.claimConstructionCrew = async id => room.claimConstructionCrew(id).success;
  manager.onConstructionCrewReady = id => { room.startConstructionCrew(id); };
  manager.emergencyCrews = { deploy: vehicle => { deployed = vehicle; return true; }, working: () => false,
    recall: () => { recall = true; }, aboard: () => aboard, release: () => { released = true; } };
  for (let i = 0; i < 6000 && !deployed; i++) { manager.update(1 / 60, room.state); await Promise.resolve(); }
  assert.ok(deployed);
  const car = (manager as any).cars.find((car: any) => car.id === deployed.id);
  const position = { x: car.x, z: car.z };
  room.demolishBuilding({ x: 25, z: 13 });
  for (let i = 0; i < 60; i++) manager.update(1 / 60, room.state);
  assert.ok(recall && !released);
  assert.deepEqual({ x: car.x, z: car.z }, position);
  aboard = true; manager.update(1 / 60, room.state);
  assert.ok(released && car.retiring);
  manager.clear();
});

test('a cancelled emergency recalls its crew without reporting a second resolution', () => {
  const { room } = createEmergencyTestRoom();
  room.placeBuilding('p1', { x: 6, z: 13 }, BuildingType.FIRE_STATION); finishConstruction(room.state);
  const target = room.state.buildings.find(b => b.position.x === 24 && b.position.z === 11)!;
  const incident = room.spawnEmergency('fire', target.id)!;
  const manager = new CarManager(new THREE.Scene()); manager.setMaxCars(0);
  let deployed = false, recalling = false, aboard = false, released = false, resolved = false;
  manager.emergencyCrews = { deploy: () => { deployed = true; return true; }, working: () => false,
    recall: () => { recalling = true; }, aboard: () => aboard, release: () => { released = true; } };
  manager.onEmergencyArrived = id => room.markEmergencyResponding(id);
  manager.onEmergencyResolved = () => { resolved = true; };
  for (let i = 0; i < 3600 && !deployed; i++) manager.update(1 / 60, room.state);
  assert.ok(deployed);
  room.resolveEmergency(incident.id);
  manager.update(1 / 60, room.state);
  assert.ok(recalling && !released && !resolved);
  aboard = true; manager.update(1 / 60, room.state);
  assert.ok(released && !resolved);
  manager.clear();
});

test('unanswered emergencies expire with building destruction and citizen deaths', () => {
  // 1. Fire without Fire Station -> razes zone to level 0 & kills citizens
  {
    const { room, pop } = createEmergencyTestRoom();
    const target = room.state.buildings.find(b => b.position.x === 18 && b.position.z === 11)!;
    const popBefore = pop.getCityPopulationCount(room.id);
    const em = room.spawnEmergency('fire', target.id)!;

    const clock = { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 };
    while ((room.state.emergencies ?? []).some(e => e.id === em.id)) {
      clock.gameTimeMs += 3_600_000;
      room.worldTick(clock, pop.getCityPopulationSummary(room.id), undefined, pop);
    }

    const updatedTarget = room.state.buildings.find(b => b.id === target.id)!;
    assert.equal(updatedTarget.developmentLevel, 0, 'unanswered fire burned zone down to level 0');
    assert.ok(pop.getCityPopulationCount(room.id) < popBefore, 'unanswered fire caused citizen deaths');
  }

  // 2. Fire on non-zone civic building -> completely demolishes building
  {
    const { room, pop } = createEmergencyTestRoom();
    room.placeBuilding('p1', { x: 10, z: 13 }, BuildingType.EDU_LIBRARY);
    const library = room.state.buildings.find(b => b.type === BuildingType.EDU_LIBRARY)!;
    const em = room.spawnEmergency('fire', library.id)!;

    const clock = { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 };
    while ((room.state.emergencies ?? []).some(e => e.id === em.id)) {
      clock.gameTimeMs += 3_600_000;
      room.worldTick(clock, pop.getCityPopulationSummary(room.id), undefined, pop);
    }
    assert.equal(room.state.buildings.find(b => b.id === library.id), undefined, 'civic building destroyed by fire');
  }

  // 3. Medical emergency without Clinic/Hospital -> citizen deaths
  {
    const { room, pop } = createEmergencyTestRoom();
    const target = room.state.buildings.find(b => b.position.x === 18 && b.position.z === 11)!;
    const popBefore = pop.getCityPopulationCount(room.id);
    const em = room.spawnEmergency('medical', target.id)!;

    const clock = { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 };
    while ((room.state.emergencies ?? []).some(e => e.id === em.id)) {
      clock.gameTimeMs += 3_600_000;
      room.worldTick(clock, pop.getCityPopulationSummary(room.id), undefined, pop);
    }
    assert.ok(pop.getCityPopulationCount(room.id) < popBefore, 'unanswered medical emergency caused deaths');
  }

  // 4. Robbery & Sewage overflow without police/sewage -> money loss, property damage, casualties
  for (const kind of ['robbery', 'sewage_overflow'] as const) {
    const { room, pop, events } = createEmergencyTestRoom();
    room.unlimitedMoney = false;
    room.state.resources.money = 5000;
    const target = room.state.buildings.find(b => b.position.x === 21 && b.position.z === 11)!;
    const levelBefore = target.developmentLevel!;
    const em = room.spawnEmergency(kind, target.id)!;

    const clock = { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 };
    while ((room.state.emergencies ?? []).some(e => e.id === em.id)) {
      clock.gameTimeMs += 3_600_000;
      room.worldTick(clock, pop.getCityPopulationSummary(room.id), undefined, pop);
    }

    const outcomeEvt = events.filter(e => e.event === S2C.EMERGENCY_OUTCOME).pop() as { data: { outcome: CityEmergencyOutcome } };
    assert.equal(outcomeEvt.data.outcome.resolution, 'failed');
    assert.ok(outcomeEvt.data.outcome.moneyLost > 0, `${kind} caused treasury loss`);
    const updatedTarget = room.state.buildings.find(b => b.id === target.id)!;
    assert.ok((updatedTarget.developmentLevel ?? 0) < levelBefore, `${kind} damaged building development level`);
  }
});

test('all fleet-producing buildings include driveways and align to adjacent roads on every side', () => {
  const factory = new BuildingFactory();
  const fleetTypes = Object.keys(SERVICE_BUILDING_FLEETS) as BuildingType[];
  assert.ok(fleetTypes.length >= 10, 'expected all fleet buildings');

  for (const type of fleetTypes) {
    const preview = factory.createPreview(type, true, CITY_STYLES.classic);
    let meshCount = 0;
    preview.traverse((c) => { if (c instanceof THREE.Mesh) meshCount++; });
    assert.ok(meshCount >= 12, `expected ${type} preview to include driveway & garage bay meshes, got ${meshCount}`);
  }

  // Verify road-side detection aligns the driveway to N, S, E, and W streets
  const cases: Array<{ road: [number, number][]; expectedFacing: 'N' | 'S' | 'E' | 'W' }> = [
    { road: [[10, 9], [11, 9]], expectedFacing: 'N' },
    { road: [[10, 12], [11, 12]], expectedFacing: 'S' },
    { road: [[9, 10], [9, 11]], expectedFacing: 'W' },
    { road: [[12, 10], [12, 11]], expectedFacing: 'E' },
  ];
  for (const { road, expectedFacing } of cases) {
    const depot = place(BuildingType.FIRE_STATION, 10, 10);
    const buildings = [depot, ...road.map(([x, z]) => place(BuildingType.ROAD_STREET, x, z))];
    const dw = findDepotDriveway(depot, indexRoads(buildings));
    assert.equal(dw.hasRoad, true);
    assert.equal(dw.facing, expectedFacing, `expected driveway to face ${expectedFacing}`);
    // Bay interior must lie strictly inside the 2x2 building footprint [10..12, 10..12]
    assert.ok(dw.bayX > 10.2 && dw.bayX < 11.8, `bayX ${dw.bayX} inside depot`);
    assert.ok(dw.bayZ > 10.2 && dw.bayZ < 11.8, `bayZ ${dw.bayZ} inside depot`);
  }
});

test('someone run down brings the nearest ambulance and police to the scene; the ambulance takes them away', () => {
  const { room } = createEmergencyTestRoom();
  room.placeBuilding('p1', { x: 6, z: 13 }, BuildingType.HEALTH_CLINIC);
  room.placeBuilding('p1', { x: 9, z: 13 }, BuildingType.POLICE_STATION);
  finishConstruction(room.state);

  const cars = new CarManager(new THREE.Scene());
  cars.setMaxCars(0);
  let serverHeard = 0;
  cars.onEmergencyArrived = () => serverHeard++;
  cars.onEmergencyResolved = () => serverHeard++;
  const cleared: number[] = [];
  cars.onAccidentCleared = id => cleared.push(id);
  cars.update(1 / 60, room.state);

  assert.equal(cars.reportAccident(7, 24.5, 12.5), true, 'an ambulance is on its way');
  type Seen = { x: number; z: number; v: number; service?: { kind: string; emergencyId?: string; dwell: number } };
  const list = () => (cars as unknown as { cars: Seen[] }).cars;
  const onScene = new Set<string>();
  for (let frame = 0; frame < 60 * 90 && !cleared.length; frame++) {
    cars.update(1 / 60, room.state);
    for (const c of list()) {
      if (c.service?.emergencyId?.startsWith('accident:7:') && c.service.dwell > 0 && Math.abs(c.x - 24.5) < 1.5) onScene.add(c.service.kind);
    }
  }
  assert.deepEqual([...onScene].sort(), ['ambulance', 'police'], 'both pulled up at the scene');
  assert.deepEqual(cleared, [7], 'the ambulance took the body away');
  assert.equal(serverHeard, 0, 'a road accident is never reported as a city emergency');
});

test('with no hospital, nobody is promised an ambulance', () => {
  const { room } = createEmergencyTestRoom();
  room.placeBuilding('p1', { x: 9, z: 13 }, BuildingType.POLICE_STATION);
  finishConstruction(room.state);
  const cars = new CarManager(new THREE.Scene());
  cars.setMaxCars(0);
  cars.update(1 / 60, room.state);
  assert.equal(cars.reportAccident(1, 24.5, 12.5), false);
});
