import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType,
  CityRoom,
  createEmptyGrid,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { BoatManager, WaterNetwork } = await import('../src/world/BoatManager.ts');
const { createServiceModel } = await import('../src/world/ServiceModels.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');

function buildCoastalCity() {
  const room = new CityRoom('c-boats', 'Port Zen', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 100e9;

  // West ocean: x = 0..21 is water, x = 22..63 is buildable shore
  for (let x = 0; x < 22; x++) {
    for (let z = 0; z < 64; z++) {
      room.state.grid[x][z].terrain = 'water';
    }
  }
  return room;
}

test('WaterNetwork discovers berths and BoatManager navigates boats to dock at ports and marinas', () => {
  const room = buildCoastalCity();

  // Place a Cargo Port, Ferry Terminal, Marina, and Fishing Dock along the coast
  assert.equal(room.placeBuilding('p1', { x: 20, z: 14 }, BuildingType.WATERFRONT_PORT).success, true);
  assert.equal(room.placeBuilding('p1', { x: 21, z: 24 }, BuildingType.WATERFRONT_FERRY).success, true);
  assert.equal(room.placeBuilding('p1', { x: 21, z: 32 }, BuildingType.WATERFRONT_MARINA).success, true);
  assert.equal(room.placeBuilding('p1', { x: 21, z: 40 }, BuildingType.WATERFRONT_DOCK).success, true);

  const net = new WaterNetwork(room.state.grid, room.state.buildings);
  // Two cargo berths, one ferry slip, twenty-one marina berths, and one fishing berth.
  assert.equal(net.berths.length, 25);
  assert.ok(net.edgeGates.length >= 6);

  const scene = new THREE.Scene();
  const manager = new BoatManager(scene);
  manager.setMaxBoats(12);

  let sawDocking = false;
  let sawDocked = false;
  let sawDeparting = false;

  // Allow slower water traffic time to arrive and complete a port visit.
  for (let step = 0; step < 2400; step++) {
    manager.update(0.05, room.state);
    for (const boat of manager.getBoats()) {
      if (boat.phase === 'docking') sawDocking = true;
      if (boat.phase === 'docked') sawDocked = true;
      if (boat.phase === 'undocking' || boat.phase === 'departing') sawDeparting = true;
    }
  }

  assert.ok(manager.getBoats().length > 0, 'Expected active boats on coastal map');
  assert.equal(sawDocking, true, 'Expected boats to approach and dock at waterfront berths');
  assert.equal(sawDocked, true, 'Expected boats to moor at berths');
  assert.equal(sawDeparting, true, 'Expected moored boats to undock and depart after their stay');

  // Demolishing a port cleanly releases its berth and lets docked boats depart
  room.demolishBuilding({ x: 20, z: 14 });
  manager.update(0.05, room.state);
  assert.equal(manager.getBerths().length, 23);

  manager.clear();
  assert.equal(manager.getBoats().length, 0);
});

test('createServiceModel rotates waterfront buildings to face open water', () => {
  const room = buildCoastalCity();
  room.placeBuilding('p1', { x: 20, z: 20 }, BuildingType.WATERFRONT_PORT);
  const port = room.state.buildings[0];
  const model = createServiceModel(port, CITY_STYLES.classic, room.state.grid);
  const inner = model.children[0] ?? model;
  // Facing West ('W') rotates by +PI/2
  assert.ok(Math.abs(model.rotation.y - Math.PI / 2) < 1e-6 || Math.abs(inner.rotation.y - Math.PI / 2) < 1e-6);
});

// Build controlled routes to reproduce channel conflicts independently of random spawning.
function route(points: [number, number][]) {
  let length = 0;
  const ss = points.map((p, i) => {
    if (i) length += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]);
    return length;
  });
  return { xs: points.map(p => p[0]), zs: points.map(p => p[1]), ss, length };
}

test('crossing ships resolve right of way instead of waiting on each other forever', () => {
  const room = buildCoastalCity();
  const manager = new BoatManager(new THREE.Scene());
  const sim = manager as any;
  sim.syncNetwork(room.state);
  const eastbound = sim.instantiateBoat('cargo', route([[10, 10], [18, 10]]), null);
  const northbound = sim.instantiateBoat('ferry', route([[10.3, 10.3], [10.3, 3]]), null);
  eastbound.v = northbound.v = 0;
  sim.boats.push(eastbound, northbound);
  for (let i = 0; i < 400; i++) {
    sim.stepBoat(eastbound, sim.network, .05);
    sim.stepBoat(northbound, sim.network, .05);
  }
  assert.ok(eastbound.x > 15, 'cargo ship must clear the crossing');
  assert.ok(northbound.z < 5, 'ferry must resume after yielding');
  manager.clear();
});

test('clearance follows the route while the hull turns into a berth', () => {
  const manager = new BoatManager(new THREE.Scene());
  const sim = manager as any;
  const turning = sim.instantiateBoat('cargo', route([[10, 10], [10, 16]]), null);
  const neighbor = sim.instantiateBoat('cargo', route([[11, 10], [16, 10]]), null);
  turning.yaw = 0; // Hull has not yet caught up with its southbound route.
  neighbor.phase = 'docked';
  sim.boats.push(turning, neighbor);
  assert.ok(sim.forwardClearSpeed(turning) > 0, 'a boat beside the route must not block the turn');
  manager.clear();
});

test('each waterfront fleet reaches its own building and sails away after docking', () => {
  const room = buildCoastalCity();
  for (const [type, x, z] of [
    [BuildingType.WATERFRONT_PORT, 20, 14],
    [BuildingType.WATERFRONT_FERRY, 21, 24],
    [BuildingType.WATERFRONT_MARINA, 21, 32],
    [BuildingType.WATERFRONT_DOCK, 21, 40],
  ] as const) assert.ok(room.placeBuilding('p1', { x, z }, type).success);
  const manager = new BoatManager(new THREE.Scene());
  manager.setMaxBoats(5);
  const random = Math.random;
  let seed = 12345;
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  try {
    for (const building of room.state.buildings) {
      assert.ok(manager.dispatchVesselToBuilding(building.id, room.state));
    }
    const assigned = manager.getBoats();
    const docked = new Set<number>();
    const departed = new Set<number>();
    for (let i = 0; i < 3600; i++) {
      manager.update(.05, room.state);
      for (const boat of manager.getBoats()) {
        const original = assigned.find(b => b.id === boat.id);
        if (!original) continue;
        if (boat.phase === 'docked' && boat.berthId === original.berthId) docked.add(boat.id);
        if (docked.has(boat.id) && (boat.phase === 'undocking' || boat.phase === 'departing')) departed.add(boat.id);
      }
    }
    for (const boat of assigned) {
      assert.ok(docked.has(boat.id), `${boat.kind} must dock at its assigned building`);
      assert.ok(departed.has(boat.id), `${boat.kind} must leave after its stay`);
    }
  } finally {
    Math.random = random;
    manager.clear();
  }
});

test('visible berth markers match navigation for every waterfront building on a west-facing coast', () => {
  const room = buildCoastalCity();
  for (const [type, x, z] of [
    [BuildingType.WATERFRONT_PORT, 20, 14],
    [BuildingType.WATERFRONT_FERRY, 21, 24],
    [BuildingType.WATERFRONT_MARINA, 21, 32],
    [BuildingType.WATERFRONT_DOCK, 21, 40],
  ] as const) assert.ok(room.placeBuilding('p1', { x, z }, type).success);
  const net = new WaterNetwork(room.state.grid, room.state.buildings);
  for (const building of room.state.buildings) {
    const model = createServiceModel(building, CITY_STYLES.classic, room.state.grid);
    model.updateMatrixWorld(true);
    for (const berth of net.berths.filter(b => b.buildingId === building.id)) {
      const marker = model.getObjectByName(`berth-${berth.id.split(':').pop()}`);
      assert.ok(marker, 'each navigable berth needs visible matching dock infrastructure');
      const position = marker.getWorldPosition(new THREE.Vector3());
      // Use the model scale to convert cell-space navigation into rendered world units.
      assert.ok(Math.abs(position.x - berth.x * model.scale.x) < 1e-6);
      assert.ok(Math.abs(position.z - berth.z * model.scale.z) < 1e-6);
    }
  }
});

test('vessels under way stir the sea while it is drawn, and the flat wake steps aside', () => {
  const room = buildCoastalCity();
  const scene = new THREE.Scene();
  const manager = new BoatManager(scene);
  const stirred = new Map<number, { id: number; v: number; halfLength: number; halfBeam: number }>();
  let visible = true;
  manager.setOcean({
    isVisible: () => visible,
    heightAt: () => 0.012,
    drawsWakeAt: () => visible,
    stir: (hull: { id: number; v: number; halfLength: number; halfBeam: number }) => stirred.set(hull.id, hull),
  } as never);
  for (let i = 0; i < 200; i++) manager.update(0.05, room.state);

  assert.ok(stirred.size > 0);
  for (const hull of stirred.values()) {
    assert.ok(hull.id > 0, 'id 0 is the player’s own boat');
    assert.ok(hull.halfLength > hull.halfBeam && hull.v >= 0);
  }
  const flatWakes = () => {
    let count = 0;
    scene.traverse(child => { if (child.name === 'wake' && child.visible) count++; });
    return count;
  };
  assert.equal(flatWakes(), 0);
  assert.equal(scene.getObjectByName('boat-spray')?.visible, true);

  visible = false;
  stirred.clear();
  manager.update(0.05, room.state);
  assert.equal(stirred.size, 0);
  assert.ok(flatWakes() > 0);
  assert.equal(scene.getObjectByName('boat-spray')?.visible, false);
  manager.clear();
  assert.equal(scene.getObjectByName('boat-spray'), undefined);
});

test('all twenty regular marina slips, the superyacht berth and both freight berths can complete a vessel visit', () => {
  const room = buildCoastalCity();
  assert.ok(room.placeBuilding('p1', { x: 21, z: 32 }, BuildingType.WATERFRONT_MARINA).success);
  assert.ok(room.placeBuilding('p1', { x: 20, z: 14 }, BuildingType.WATERFRONT_PORT).success);
  const manager = new BoatManager(new THREE.Scene());
  const sim = manager as any;
  sim.syncNetwork(room.state);
  const marina = manager.getBerths().filter(b => b.buildingType === BuildingType.WATERFRONT_MARINA);
  const freight = manager.getBerths().filter(b => b.buildingType === BuildingType.WATERFRONT_PORT);
  const superyachtBerths = marina.filter(b => b.allowedKinds.includes('superyacht'));
  assert.equal(superyachtBerths.length, 1);
  assert.deepEqual(superyachtBerths[0].allowedKinds, ['superyacht']);
  assert.equal(marina.filter(b => b.allowedKinds.includes('sailboat') && b.allowedKinds.includes('yacht')).length, 20);
  assert.equal(freight.length, 2);
  assert.equal(new Set(marina.map(b => `${b.x},${b.z}`)).size, 21);
  for (const berth of [...marina, ...freight]) {
    const boat = sim.spawnInbound(sim.network, berth);
    assert.ok(boat, `Vessels can reach ${berth.id}`);
    if (freight.includes(berth)) assert.equal(boat.kind, 'cargo');
    sim.boats.push(boat);
    assert.ok(boat.path.length < 25, `Vessel takes a direct route to ${berth.id}`);
    let moored = false;
    for (let i = 0; i < 2400 && boat.targetBerth === berth; i++) {
      assert.ok(sim.stepBoat(boat, sim.network, .05), `Vessel remains afloat at ${berth.id}`);
      if (boat.phase === 'docked') {
        assert.equal(boat.x, berth.x);
        assert.equal(boat.z, berth.z);
        moored = true;
      }
    }
    assert.ok(moored, `Vessel moors at ${berth.id}`);
    assert.ok(['departing', 'cruising'].includes(boat.phase), `Vessel clears ${berth.id}`);
    assert.equal(sim.occupiedBerths.has(berth.id), false);
    if (boat.targetBerth) sim.occupiedBerths.delete(boat.targetBerth.id);
    sim.removeBoatMesh(boat);
    sim.boats.pop();
  }
  manager.clear();
});

test('a saved marina with a blocked outer approach keeps its twenty regular slips', () => {
  const room = buildCoastalCity();
  assert.ok(room.placeBuilding('p1', { x: 21, z: 32 }, BuildingType.WATERFRONT_MARINA).success);
  room.state.grid[10][33].terrain = undefined;
  const network = new WaterNetwork(room.state.grid, room.state.buildings);
  assert.equal(network.berths.length, 20);
  const model = createServiceModel(room.state.buildings[0], CITY_STYLES.classic, room.state.grid);
  assert.equal(model.getObjectByName('berth-superyacht'), undefined);
});

test('a docked superyacht keeps its gangway out until the walker returns to the pier', () => {
  const room = buildCoastalCity();
  assert.ok(room.placeBuilding('p1', { x: 21, z: 32 }, BuildingType.WATERFRONT_MARINA).success);
  const manager = new BoatManager(new THREE.Scene());
  manager.setMaxBoats(1);
  manager.setPierDeckHeight(() => .064);
  assert.ok(manager.dispatchVesselToBuilding(room.state.buildings[0].id, room.state));
  const boat = (manager as any).boats[0];
  assert.equal(boat.kind, 'superyacht');
  boat.mesh.name = 'superyacht'; // The layout uses the imported model; Node tests use its procedural stand-in.
  for (let i = 0; i < 1800 && boat.phase !== 'docked'; i++) manager.update(.05, room.state);
  assert.equal(boat.phase, 'docked');
  assert.ok(manager.dockedVesselObstacles());

  manager.setDeckWalker({ x: boat.x - .55, z: boat.z + .12, y: .099 });
  for (let i = 0; i < 1400; i++) manager.update(.05, room.state);
  assert.equal(boat.phase, 'docked');
  assert.ok(manager.dockedVesselObstacles());

  manager.setDeckWalker(null);
  for (let i = 0; i < 200 && boat.phase === 'docked'; i++) manager.update(.05, room.state);
  assert.equal(boat.phase, 'undocking');
  assert.equal(manager.dockedVesselObstacles(), null);
  manager.clear();
});

test('freight visits exchange the actual containers and restore interrupted cargo moves', async () => {
  const { FreightPortOperations } = await import('../src/world/FreightPortOperations.ts');
  const { CARGO_BAY_NAMES } = await import('../src/world/CargoShip.ts');
  const port = new THREE.Group();
  const moves: Array<[number, number]> = [];
  const yard = new FreightPortOperations(port, [-1, 1].flatMap(side => [-3.7, -5.1].map(homeZ => ({
    side, homeZ,
    positionHook: (x: number, _z: number, height: number) => moves.push([x, height]),
  }))), .064);
  const ship = new THREE.Group();
  ship.position.set(-2.54, .012, -4.5);
  const bays = CARGO_BAY_NAMES.map((name, i) => {
    const bay = new THREE.Group();
    bay.name = name;
    bay.position.set(0, .34, i === 0 ? .8 : -.6);
    bay.add(new THREE.Group());
    ship.add(bay);
    return bay;
  });
  const inbound = bays[0].children[0];
  const visit = yard.startVisit(ship)!;
  assert.ok(visit);
  for (let i = 0; i < 1200 && !visit.step(.05); i++) {}
  assert.equal(inbound.parent, port, 'the unloaded box stays in the yard');
  assert.ok(bays[0].children[0] && bays[0].children[0] !== inbound, 'a yard container leaves on the ship');
  assert.ok(moves.some(([x]) => x < -2.5), 'the hoist travels over the hull');
  assert.ok(moves.some(([x]) => x > -1.6), 'the hoist comes back to the quay');

  const next = bays[1].children[0];
  const second = yard.startVisit(ship)!;
  for (let i = 0; i < 400 && next.parent !== port; i++) second.step(.05);
  assert.equal(next.parent, port, 'the next visit uses the other crane');
  yard.dispose();
  assert.equal(next.parent, bays[1], 'cancelling puts loose cargo back on board');
  assert.equal(bays[1].children.length, 1);
  assert.equal(yard.startVisit(ship), undefined);
});

test('warehouse freight trucks carry full-size imports and return a different container to the yard', async () => {
  const { CarManager } = await import('../src/world/CarManager.ts');
  const { FreightPortOperations } = await import('../src/world/FreightPortOperations.ts');
  const { FREIGHT_CONTAINER_20 } = await import('../src/world/FreightContainers.ts');
  const { setGridBuilding, CELL_METRES } = await import('@cityzen/shared');
  const room = buildCoastalCity();
  room.state.grid = createEmptyGrid();
  for (const column of room.state.grid) for (let z = 0; z < 26; z++) column[z].terrain = 'water';
  const add = (type: BuildingType, x: number, z: number, level = 0) => {
    const building = { id: `${type}:${x},${z}`, type, position: { x, z }, placedBy: 'p1', placedAt: 0, developmentLevel: level };
    room.state.buildings.push(building);
    setGridBuilding(room.state.grid, building);
  };
  for (let x = 14; x <= 46; x++) for (const z of [29, 36]) add(BuildingType.ROAD_STREET, x, z);
  for (let z = 30; z < 36; z++) for (const x of [14, 46]) add(BuildingType.ROAD_STREET, x, z);
  add(BuildingType.ZONE_INDUSTRIAL, 32, 30, 1);
  assert.ok(room.placeBuilding('p1', { x: 20, z: 26 }, BuildingType.WATERFRONT_PORT, undefined, 'EW').success);
  const portBuilding = room.state.buildings.find(building => building.type === BuildingType.WATERFRONT_PORT)!;
  portBuilding.construction = undefined;
  const port = createServiceModel(portBuilding, CITY_STYLES.classic, room.state.grid);
  const scene = new THREE.Scene();
  scene.add(port);
  const yard = new FreightPortOperations(port, [-1, 1].flatMap(side => [-3.7, -5.1].map(homeZ => ({
    side, homeZ, positionHook() {},
  }))), .064);
  const roads = new CarManager(scene);
  roads.setMaxCars(0);
  roads.setFreightPortLookup(id => id === portBuilding.id ? yard : undefined);
  const fleet = new BoatManager(scene);
  fleet.setMaxBoats(1);
  fleet.setFreightPortLookup(id => id === portBuilding.id ? yard : undefined);
  assert.ok(fleet.dispatchVesselToBuilding(portBuilding.id, room.state));
  const ship = (fleet as any).boats[0];
  const original = ship.mesh.getObjectByName('freight-bay-forward').children[0];
  let truck: any, exportLoad: THREE.Object3D | undefined;
  const stages = new Set<string>();
  for (let i = 0; i < 5000; i++) {
    fleet.update(.05, room.state);
    roads.update(.05, room.state);
    truck ??= (roads.getCars() as any[]).find(car => car.freight);
    if (!truck?.freight) continue;
    const trip = truck.freight;
    stages.add(trip.stage);
    if (trip.stage === 'delivery') assert.equal(trip.bed.children[0], original);
    if (trip.stage === 'return') exportLoad = trip.bed.children[0];
    if (trip.stage === 'parked') break;
  }
  assert.deepEqual([...stages], ['pickup', 'delivery', 'warehouse', 'return', 'unloading', 'parked']);
  assert.ok(exportLoad && exportLoad !== original);
  assert.equal(exportLoad.parent, port, 'the reach stacker removes the export from the returned truck');
  const dimensions = new THREE.Box3().setFromObject(exportLoad, true).getSize(new THREE.Vector3());
  assert.ok(Math.abs(dimensions.y - FREIGHT_CONTAINER_20.h) < .001);
  assert.deepEqual([FREIGHT_CONTAINER_20.w, FREIGHT_CONTAINER_20.d, FREIGHT_CONTAINER_20.h].map(n => +(n * CELL_METRES).toFixed(3)), [6.058, 2.438, 2.591]);
  yard.dispose();
  roads.clear();
  fleet.clear();
});

test('a ferry waits for whoever is on its deck, and takes its passenger on a trip back to a terminal', () => {
  for (const terminals of [1, 2]) {
    const room = buildCoastalCity();
    assert.ok(room.placeBuilding('p1', { x: 21, z: 24 }, BuildingType.WATERFRONT_FERRY).success);
    if (terminals === 2) assert.ok(room.placeBuilding('p1', { x: 21, z: 44 }, BuildingType.WATERFRONT_FERRY).success);
    const manager = new BoatManager(new THREE.Scene());
    // Other ferries may claim a lone terminal's berth; keep the second terminal free to call at.
    manager.setMaxBoats(terminals === 1 ? 4 : 1);
    manager.setPierDeckHeight(() => .064);
    const home = room.state.buildings[0].id;
    assert.ok(manager.dispatchVesselToBuilding(home, room.state));
    const ferry = (manager as any).boats[0];
    ferry.mesh.name = 'passenger-ferry';
    const sail = (seconds: number, until: () => boolean) => {
      for (let i = 0; i < seconds * 20 && !until(); i++) manager.update(.05, room.state);
      return until();
    };
    assert.ok(sail(120, () => ferry.phase === 'docked'));
    assert.equal(ferry.mesh.rotation.x, 0, 'mooring lines hold the deck level');
    const beside = (out: number) => manager.nearestRideable(ferry.x + Math.sin(ferry.yaw) * out, ferry.z + Math.cos(ferry.yaw) * out, 1.6) === ferry;
    assert.ok(beside(0) && beside(1), 'a moored ferry takes passengers from its decks and the pier');
    assert.ok(!beside(1.3), 'but not from further off');

    assert.ok(sail(4, () => manager.canStepAshore(ferry)), 'the ramp comes down');

    // Standing on the passenger deck holds it at the berth.
    manager.setDeckWalker({ x: ferry.x + 1.2, z: ferry.z, y: .432 });
    sail(60, () => false);
    assert.equal(ferry.phase, 'docked');

    manager.setDeckWalker(null);
    manager.setRiding(ferry);
    const moored = ferry.yaw;
    assert.ok(sail(7, () => ferry.phase === 'undocking'), 'casts off once the passenger is aboard');
    assert.ok(Math.cos(ferry.yaw - moored) < -.99, 'sails away the other end first, without turning');
    assert.equal(ferry.ramp, 0, 'with its ramp up');
    assert.equal(manager.canStepAshore(ferry), false);
    assert.equal(manager.dockedVesselObstacles(), null);
    assert.ok(sail(20, () => ferry.phase === 'cruising'));
    assert.equal(ferry.targetBerth.buildingId === home, terminals === 1, 'calls at the other terminal if there is one');
    assert.ok(sail(200, () => ferry.phase === 'docked'), 'reaches a terminal');
    assert.ok(manager.getRiding() === ferry);
    assert.ok(sail(4, () => manager.canStepAshore(ferry)));
    manager.clear();
  }
});

test('a passenger keeps their place on the ferry deck and steps off at the terminal', async () => {
  const { RideTraveller } = await import('../src/world/explore/RideTraveller.ts');
  const mesh = new THREE.Group();
  mesh.name = 'passenger-ferry';
  mesh.position.set(20, .012, 20);
  mesh.rotation.y = Math.PI / 2;
  const ferry = { mesh, x: 20, z: 20, yaw: Math.PI / 2, v: 0 };
  let riding: unknown = null, moored = false;
  const boats = {
    setRiding: (boat: unknown) => { riding = boat; }, getRiding: () => riding,
    canStepAshore: () => moored, nearestRideable: () => null,
  };
  const world = { boats, traffic: { nearestRideable: () => null }, surfaceAt: () => 'water' } as never;
  const ride = new RideTraveller();
  // On the open deck, 1.3 abaft amidships: the ferry points along -Z.
  ride.board(world, ferry as never, true, { x: 20.1, z: 21.3 });
  assert.equal(ride.onDeck, true);
  let walked = 0;
  ride.acceptCharacter({ group: new THREE.Group(), reset() {}, walk() { walked++; }, dispose() {} } as never);
  const input = { lookX: 0, lookY: 0, use: false, action: false } as never;
  ride.update(.05, input, world);
  assert.equal(walked, 1);
  assert.match(ride.prompt()!, /Aboard the ferry/);
  mesh.position.x = 21; // The boat moves on after the traveller's update.
  ride.object.updateMatrixWorld();
  const feet = ride.object.children[0].getWorldPosition(new THREE.Vector3());
  assert.ok(feet.distanceTo(new THREE.Vector3(21.1, .012 + .42, 21.3)) < 1e-6);

  // The ferry changes ends to sail off; its passenger stays put.
  mesh.position.x = 20;
  ferry.yaw -= Math.PI;
  mesh.rotation.y -= Math.PI;
  ride.update(.05, input, world);
  ride.object.updateMatrixWorld();
  assert.ok(ride.object.children[0].getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(20.1, .012 + .42, 21.3)) < 1e-6);

  moored = true;
  assert.match(ride.prompt()!, /step off/);
  ride.update(.05, { lookX: 0, lookY: 0, use: true, action: false } as never, world);
  assert.equal(ride.handoff?.kind, 'walk');
  assert.equal(ride.handoff?.exact, true);
  assert.ok(Math.abs(ride.handoff!.x - 20.1) < 1e-6 && Math.abs(ride.handoff!.z - 21.3) < 1e-6);
  assert.equal(ride.handoff!.y, .42, 'on the passenger deck, not the car deck below');
  ride.dispose();
  assert.equal(riding, null);
});

/** Stands in for CarManager, whose car models need a browser. */
function fakeTraffic() {
  let id = 1;
  const cars: any[] = [];
  const add = (ferry?: string) => {
    const car = { id: id++, x: 0, z: 0, yaw: 0, v: 0, mesh: new THREE.Group(), ferry };
    cars.push(car);
    return car;
  };
  return {
    cars, add,
    spawnFerryCar: () => add('parked'),
    isFerryCar: (car: any) => !!car.ferry && cars.includes(car),
    setFerryDriving: (car: any, driving: boolean) => { car.ferry = driving ? 'driving' : 'parked'; },
    removeFerryCar: (car: any) => { cars.splice(cars.indexOf(car), 1); },
    looseCars: () => cars.filter(car => !car.ferry),
    poseStanding: (car: any, x: number, z: number, yaw: number, position: THREE.Vector3, quaternion: THREE.Quaternion) => {
      Object.assign(car, { x, z, yaw });
      car.mesh.position.copy(position);
      car.mesh.quaternion.copy(quaternion);
    },
  };
}

test('cars drive off and on at each ferry call, and one left aboard by the player crosses with it', async () => {
  const { ferryLocal } = await import('../src/world/FerryDecks.ts');
  const room = buildCoastalCity();
  assert.ok(room.placeBuilding('p1', { x: 21, z: 24 }, BuildingType.WATERFRONT_FERRY).success);
  assert.ok(room.placeBuilding('p1', { x: 21, z: 44 }, BuildingType.WATERFRONT_FERRY).success);
  const manager = new BoatManager(new THREE.Scene());
  const traffic = fakeTraffic();
  manager.setFerryTraffic(traffic as never);
  manager.setMaxBoats(1);
  manager.setPierDeckHeight(() => .064);
  assert.ok(manager.dispatchVesselToBuilding(room.state.buildings[0].id, room.state));
  const ferry = (manager as any).boats[0];
  ferry.mesh.name = 'passenger-ferry';
  const step = (seconds: number, until: () => boolean, each = () => {}) => {
    for (let i = 0; i < seconds * 20 && !until(); i++) { manager.update(.05, room.state); each(); }
    return until();
  };
  const aboard = () => traffic.cars.filter(car => {
    const [along, across] = ferryLocal(car.x, car.z, ferry);
    return Math.abs(along) < 1.84 && Math.abs(across) < .55;
  });
  assert.ok(step(120, () => ferry.phase === 'docked'));
  const arriving = aboard();
  assert.ok(arriving.length >= 6, 'it comes in with cars');
  assert.ok(arriving.every(car => Math.cos(car.yaw - ferry.yaw) > .99), 'facing the way they will drive off');

  let closest = Infinity, offRoad = 0;
  assert.ok(step(4, () => manager.isLoadingCars(ferry)));
  assert.ok(step(150, () => !manager.isLoadingCars(ferry), () => {
    const placed = traffic.cars.map(car => [...ferryLocal(car.x, car.z, ferry), car] as const);
    for (const [i, [a, c, car]] of placed.entries()) {
      if (car.ferry === 'driving' && a > 1.84 && a < 2.14 && Math.abs(c) > .18) offRoad++;
      for (const [b, d] of placed.slice(i + 1)) closest = Math.min(closest, Math.hypot(a - b, c - d));
    }
  }), 'everyone is loaded in good time');
  assert.equal(offRoad, 0, 'cars keep to the ramp');
  assert.ok(closest > .15, `cars keep apart: ${closest}`);
  const boarded = aboard();
  assert.ok(boarded.length >= 6);
  assert.ok(boarded.every(car => !arriving.includes(car)), 'a fresh load');

  // The player parks in the free row by the ramp, and rides.
  const own = traffic.add();
  [own.x, own.z, own.yaw] = [ferry.x + Math.cos(ferry.yaw) * 1.5, ferry.z - Math.sin(ferry.yaw) * 1.5, ferry.yaw + Math.PI];
  manager.setRiding(ferry);
  const from = ferry.targetBerth.buildingId;
  assert.ok(step(20, () => ferry.phase === 'cruising'));
  assert.ok(aboard().includes(own));
  assert.ok(Math.cos(own.yaw - ferry.yaw) > .99, 'now facing the bow');
  assert.ok(Math.abs(own.mesh.position.y - .11) < .06, 'on the car deck');
  manager.setRiding(null);
  assert.ok(step(200, () => ferry.phase === 'docked'));
  assert.notEqual(ferry.targetBerth.buildingId, from, 'a ferry with the player’s car aboard goes on to a terminal');
  assert.ok(aboard().includes(own));
  assert.ok(step(4, () => manager.isLoadingCars(ferry)));
  assert.ok(step(150, () => !manager.isLoadingCars(ferry)));
  assert.ok(aboard().length > 3, 'others drive on');
  const ownLane = aboard().filter(car => car !== own && Math.abs(ferryLocal(car.x, car.z, ferry)[1]) < .2);
  assert.equal(ownLane.length, 0, 'but nobody parks in front of the player’s car');

  manager.clear();
  assert.deepEqual(traffic.cars, [own], 'only the player’s car is left');
});

test('a ferry terminal on narrower water still gets its ferry, and one without room for it does not', () => {
  for (const [width, berths] of [[22, 1], [8, 1], [6, 0]]) {
    const room = buildCoastalCity();
    for (let x = 0; x < 22 - width; x++) for (let z = 0; z < 64; z++) room.state.grid[x][z].terrain = 'grass';
    assert.ok(room.placeBuilding('p1', { x: 21, z: 24 }, BuildingType.WATERFRONT_FERRY).success);
    assert.equal(new WaterNetwork(room.state.grid, room.state.buildings).berths.length, berths, `${width} cells of water`);
  }
});
