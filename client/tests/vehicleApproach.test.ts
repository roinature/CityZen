import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CityRoom, createEmptyGrid } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { CarManager } = await import('../src/world/CarManager.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const doors = await import('../src/world/VehicleDoors.ts');
const { createVehicleDoorPivots, updateVehicleDoors, vehicleDoorSide } = doors;
const { VEHICLE_CLEARANCE, nearestOnBoxes, overlap, pickVehicle, planApproach, vehicleBoxes } = await import('../src/world/explore/VehicleApproach.ts');
const { carScaleFor } = await import('../src/world/CarScale.ts');

const DT = 1 / 60;
const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
/** Baked lengths and widths near enough to the shipped models, at the scale the game gives them. */
const MODELS = { civic: [.52, .2], pickup: [.55, .19], mini: [.52, .21], fiesta: [.52, .21], kansai: [.52, .23], cheetah: [.53, .21] } as const;
type Model = keyof typeof MODELS;

function carMesh(model: Model | null) {
  const [length, width] = MODELS[model ?? 'civic'];
  const mesh = new THREE.Group();
  mesh.scale.setScalar(carScaleFor(model ?? 'civic', length));
  mesh.userData.trafficScale = mesh.scale.x;
  const body = new THREE.Mesh(new THREE.BoxGeometry(length, .2, width), new THREE.MeshStandardMaterial());
  mesh.add(body);
  if (model) { mesh.userData.vehicleModel = model; createVehicleDoorPivots(mesh, model); }
  return mesh;
}

/** Lots side by side, every bay taken, with a real walker and the real traffic manager. */
function lot(model: Model | null = null) {
  const manager = new CarManager(new THREE.Scene()), m = manager as any;
  const state = new CityRoom('lot', 'Lot', 'qa', 'QA').state;
  state.grid = createEmptyGrid();
  state.buildings = [6, 7, 8, 9].map(x => ({ id: `lot-${x}`, type: BT.PARKING, position: { x, z: 9 }, placedBy: 'qa', placedAt: 0 })) as any;
  const names = Object.keys(MODELS) as Model[];
  let n = 0;
  m.createAmbientMesh = () => carMesh(model ?? names[n++ % names.length]);
  manager.setMaxCars(0); manager.setEnabled(false);
  manager.update(DT, state);
  let held = 0;
  const world: any = {
    state, traffic: manager, surfaceAt: () => 'lot', groundY: () => 0, shopOpen: () => false,
    obstacles: { entranceNear: () => null, hits: () => false, walkableTopAt: () => -Infinity, heightNear: () => 0 },
    boats: { nearestRideable: () => null },
  };
  const t = Object.create(WalkTraveller.prototype) as any;
  Object.assign(t, {
    zoom: 1, lift: 0, aim: 0, aimHold: 0, cooldown: 0, sprintBoost: 0,
    view: 0, v: 0, y: 0, vy: 0, ground: 0, airborne: false, pitch: -.08, stride: 0, distance: 0, footPhase: 0,
    outside: null, boarding: null, handoff: null, parachuteState: null, pose() {}, interior: {}, held: 0, jet: false, thrust: 0, jetpack: { update() {} },
    character: { walk() {}, group: new THREE.Group(), reachForDoor(_p: THREE.Vector3, w: number) { held = w; return 'L'; } },
  });
  const put = (x: number, z: number, yaw: number) => Object.assign(t, { x, z, yaw, heading: yaw, course: yaw, v: 0, boarding: null, handoff: null, moveKey: 0 });
  const step = (input = {}) => { t.update(DT, { ...idle, ...input }, world); updateVehicleDoors(DT); };
  return { t, world, manager, cars: m.cars as any[], put, step, held: () => held };
}
const facing = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(-(to.z - from.z), to.x - from.x);

test('a walker can press right up against every side of every car, and never into it', () => {
  for (const model of Object.keys(MODELS) as Model[]) {
    const f = lot(model), car = f.cars[0];
    f.cars.length = 1;
    const [box] = vehicleBoxes(car);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, x = car.x + Math.cos(a) * .6, z = car.z + Math.sin(a) * .6;
      f.put(x, z, facing({ x, z }, car));
      let least = Infinity;
      for (let k = 0; k < 240; k++) {
        f.step({ forward: true });
        const { distance } = nearestOnBoxes([box], f.t.x, f.t.z);
        assert.ok(distance > VEHICLE_CLEARANCE - 1e-6, `${model}: inside the clearance`);
        least = Math.min(least, distance);
      }
      assert.ok(least < VEHICLE_CLEARANCE + .002, `${model} from ${i * 30}°: a gap of ${least} is left`);
    }
  }
});

test('in a full lot, E takes the car the walker stands at and faces, and never a neighbour', () => {
  const f = lot();
  assert.ok(f.cars.length > 6);
  for (const car of f.cars) for (const side of [-1, 1] as const) {
    const [box] = vehicleBoxes(car);
    const out = side * (box.halfWidth + VEHICLE_CLEARANCE + .01);
    const x = car.x + Math.sin(car.yaw) * out, z = car.z + Math.cos(car.yaw) * out;
    f.put(x, z, facing({ x, z }, car));
    f.step();
    assert.equal(f.t.reach?.target, car);
    assert.equal(f.t.carDoor?.target ?? car, car, 'F works the same car');
  }
});

test('between two parked cars, turning round changes which one is picked', () => {
  const cars = [0, .3].map((x, id) => ({ id, x, z: 0, yaw: Math.PI / 2, v: 0, leaving: -1, mesh: carMesh('civic') }));
  // A little nearer the left one, looking at the right one.
  assert.equal(pickVehicle(cars, .13, 0, 0)?.target.id, 1);
  assert.equal(pickVehicle(cars, .13, 0, Math.PI)?.target.id, 0);
});

test('a parked car beside the walker wins over traffic going by', () => {
  const parked = { id: 1, x: 0, z: 0, yaw: 0, v: 0, leaving: -1, mesh: carMesh('civic') };
  const moving = { id: 2, x: 0, z: .32, yaw: 0, v: .8, leaving: -1, mesh: carMesh('civic') };
  assert.equal(pickVehicle([moving, parked], 0, .17, 0)?.target.id, 1);
  assert.equal(pickVehicle([moving, parked], 0, .17, -Math.PI / 2)?.target.id, 2, 'unless they turn to it');
});

test('every car in a full lot can be boarded from anywhere round it, walking round the others', () => {
  const f = lot();
  let boarded = 0;
  for (const car of f.cars) for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + .2, x = car.x + Math.cos(a) * .3, z = car.z + Math.sin(a) * .3;
    const boxes = f.cars.flatMap(vehicleBoxes);
    if (overlap(boxes, x, z)) continue;
    f.put(x, z, facing({ x, z }, car));
    f.step();
    const target = f.t.reach.target;
    f.step({ use: true });
    let previous = [f.t.x, f.t.z], swung = false;
    for (let k = 0; k < 900 && !f.t.handoff; k++) {
      f.step();
      assert.ok(f.t.boarding || f.t.handoff, 'the approach is never dropped');
      const moved = Math.hypot(f.t.x - previous[0], f.t.z - previous[1]);
      assert.ok(moved < .285 * 1.6 * DT + 1e-6, `jumped ${moved}`);
      if (f.t.boarding?.phase === 'approach') assert.ok(overlap(boxes, f.t.x, f.t.z) < .003, 'walks round the cars');
      swung ||= f.t.boarding?.phase === 'swing' && f.held() === 1;
      previous = [f.t.x, f.t.z];
    }
    assert.equal(f.t.handoff?.target, target);
    assert.ok(swung, 'pulls the door open by its handle');
    boarded++;
    // Shut it again for the next one.
    for (const door of [-1, 1] as const) doors.setVehicleDoor(target.mesh, door, false);
    for (let k = 0; k < 60; k++) updateVehicleDoors(DT);
  }
  assert.ok(boarded > 20);
});

test('an open door swings clear of the car in the next bay', () => {
  for (const model of Object.keys(MODELS) as Model[]) {
    if (model === 'cheetah') continue; // its doors lift
    const f = lot(model);
    for (const car of f.cars) for (const side of [-1, 1] as const) {
      const others = f.cars.filter(other => other !== car).flatMap(vehicleBoxes);
      for (let p = 0; p <= 1; p += .1) {
        doors.poseVehicleDoor(car.mesh, side, p);
        const tip = doors.vehicleDoorHandle(car.mesh, side);
        assert.ok(nearestOnBoxes(others, tip.x, tip.z).distance > .02, `${model}: the door hits a neighbour`);
      }
      doors.poseVehicleDoor(car.mesh, side, 0);
    }
  }
});

test('a vehicle without working doors is walked up to before getting in', () => {
  const f = lot(null), car = f.cars[0];
  f.cars.length = 1;
  car.mesh = carMesh(null);
  f.put(car.x + .45, car.z, Math.PI);
  f.step({ use: true });
  assert.equal(f.t.handoff, null, 'not from across the lot');
  for (let i = 0; i < 300 && !f.t.handoff; i++) f.step();
  assert.equal(f.t.handoff?.target, car);
  assert.ok(nearestOnBoxes(vehicleBoxes(car), f.t.x, f.t.z).distance < .04);
});

test('a shop door behind the walker does not swallow E at a car; one they face still does', () => {
  const f = lot('civic'), car = f.cars[0];
  f.cars.length = 1;
  const side = vehicleDoorSide(car, car.x + 1, car.z);
  const x = car.x + .12, z = car.z;
  f.world.obstacles.entranceNear = () => ({ key: 'shop', x: x + .1, z, fx: -1, fz: 0, label: 'shop', shop: 'gun' });
  f.put(x, z, Math.PI);
  f.step({ use: true });
  assert.equal(f.t.boarding?.target, car);
  assert.equal(f.t.boarding?.side, side);
  f.put(x + .04, z, 0);
  f.step();
  assert.ok(f.t.door);
});

test('no way through is reported rather than walked', () => {
  const wall = { x: 0, z: 0, yaw: 0, halfLength: .1, halfWidth: .1 };
  assert.equal(planApproach({ x: -1, z: 0 }, { x: 0, z: 0 }, [wall], () => true), null);
  assert.equal(planApproach({ x: -1, z: 0 }, { x: 1, z: 0 }, [wall], x => x < .5), null);
  const round = planApproach({ x: -1, z: 0 }, { x: 1, z: 0 }, [wall], () => true)!;
  assert.ok(round.length >= 2 && overlap([wall], round[0].x, round[0].z) < 1e-6);
});
