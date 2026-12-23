import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BuildingType, CityRoom, createEmptyGrid, type CityState, type FarmUse, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };

const { FarmModels } = await import('../src/world/FarmModels.ts');
const { cropYard, farmTractorSpot, farmWorkRounds } = await import('../src/world/FarmYard.ts');
const { workerAssignments, MAX_FARMHANDS, MAX_WORKERS } = await import('../src/world/people/WorkerAssignments.ts');
const { workerMotion, advanceWorker, workerPosition, recallWorker } = await import('../src/world/people/WorkerMotion.ts');
const { readTractor, createTractor, TRACTOR_SCALE } = await import('../src/world/Tractor.ts');
const { CarManager } = await import('../src/world/CarManager.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');

const farm = (use: FarmUse, w: number, d: number, extra: Partial<PlacedBuilding> = {}): PlacedBuilding => ({
  id: `${use}-${w}x${d}`, type: BuildingType.ZONE_AGRICULTURE, position: { x: 12, z: 15 },
  developmentLevel: 1, farm: { use, w, d }, placedAt: 0, placedBy: 'mayor', ...extra,
});
const city = (buildings: PlacedBuilding[]): CityState => ({ buildings, emergencies: [], tick: 5, clock: { gameTimeMs: 100, speed: 1 } } as unknown as CityState);
const FARMS = [
  farm('crops', 4, 3), farm('crops', 3, 4), farm('crops', 9, 7), farm('greenhouse', 3, 4), farm('greenhouse', 6, 8),
  farm('cattle', 4, 6), farm('cattle', 8, 8), farm('horse', 6, 4), farm('chicken', 3, 3), farm('chicken', 3, 5), farm('chicken', 6, 7),
];

test('farmhands walk rounds that stay on their farm and clear of its sheds, fences and tractor yard', () => {
  for (const b of FARMS) {
    const { x, z } = b.position, { w, d, use } = b.farm!;
    const models = new FarmModels(new THREE.Group());
    models.rebuild([b], undefined);
    const rounds = farmWorkRounds(b);
    assert.ok(rounds.length >= 1 && rounds.length <= 3, `${b.id}: ${rounds.length} hands`);
    assert.deepEqual(farmWorkRounds(b), rounds, 'a farm keeps the same rounds from one tick to the next');
    // Animals are fenced in: a hand never walks through a pasture or a chicken yard.
    const pens: Array<{ x0: number; x1: number; z0: number; z1: number }> = [...models.obstacles];
    for (const group of (models as any).animalGroups.values()) {
      const e = group.enclosure;
      pens.push({ x0: e.x, x1: e.x + e.w, z0: e.z, z1: e.z + e.d });
    }
    for (const round of rounds) {
      assert.ok(round.length >= 2);
      round.forEach((from, i) => {
        const to = round[(i + 1) % round.length];
        for (let t = 0; t <= 1; t += 0.02) {
          const px = from.x + (to.x - from.x) * t, pz = from.z + (to.z - from.z) * t;
          assert.ok(px > x + 0.1 && px < x + w - 0.1 && pz > z + 0.1 && pz < z + d - 0.1, `${b.id}: (${px}, ${pz}) is on the farm`);
          for (const pen of pens) {
            assert.ok(px < pen.x0 - 0.02 || px > pen.x1 + 0.02 || pz < pen.z0 - 0.02 || pz > pen.z1 + 0.02,
              `${b.id}: (${px.toFixed(2)}, ${pz.toFixed(2)}) is clear of what stands at ${JSON.stringify(pen)}`);
          }
        }
      });
      if (use !== 'crops') continue;
      // Field work is done between the rows, out of the yard.
      const yard = cropYard(b.position);
      for (const spot of round.slice(rounds.indexOf(round) ? 0 : 1)) {
        assert.ok(spot.x > yard.x + yard.w || spot.z > yard.z + yard.d, `${b.id}: a field spot lies beyond the yard`);
      }
    }
  }
  assert.deepEqual(farmWorkRounds(farm('crops', 4, 4, { developmentLevel: 0 })), [], 'an idle farm has no hands');
});

test('farmhands are assigned after every crew with a job, up to their own limit', () => {
  const assignments = workerAssignments(city([farm('cattle', 8, 8)]));
  assert.equal(assignments.length, 3);
  assert.ok(assignments.every(a => a.role === 'farm' && a.rounds!.length > 1 && !a.sidewalk));
  assert.equal(new Set(assignments.map(a => a.id)).size, 3);
  assert.equal(workerAssignments(city([farm('cattle', 8, 8)]), true).length, 0, 'the transport view shows no farmhands');
  const many = Array.from({ length: 10 }, (_, i) => farm('crops', 6, 6, { id: `field-${i}`, position: { x: 10 * i, z: 0 } }));
  assert.equal(workerAssignments(city(many)).length, MAX_FARMHANDS);
  // Construction crews come first, and the town's limit holds.
  const sites = Array.from({ length: 30 }, (_, i): PlacedBuilding => ({
    id: `site-${i}`, type: BuildingType.POLICE_STATION, position: { x: 3 * i, z: 40 }, placedBy: 'test', placedAt: 0,
    construction: { start: 0, end: 200 },
  }));
  const busy = workerAssignments(city([...many, ...sites]));
  assert.equal(busy.length, MAX_WORKERS);
  assert.equal(busy.filter(a => a.role === 'farm').length, 0);
  // Where crews come by truck, the sites take no places.
  assert.equal(workerAssignments(city([...many, ...sites]), false, false, false).length, MAX_FARMHANDS);
});

test('a farmhand works a spell at each spot of the round, then walks on to the next', () => {
  const assignment = workerAssignments(city([farm('crops', 9, 7)]))[0];
  const rounds = assignment.rounds!;
  const motion = workerMotion(assignment);
  const visited: number[] = [];
  let walked = 0, worked = 0;
  for (let i = 0; i < 60 * 900 && visited.length < rounds.length + 1; i++) {
    const before = workerPosition(motion);
    const phase = motion.phase;
    walked += advanceWorker(motion, 1 / 60);
    const at = workerPosition(motion);
    assert.ok(Math.hypot(at.x - before.x, at.z - before.z) < 0.01, 'never jumps');
    assert.equal(at.lift, assignment.lift);
    if (phase === 'working') worked += 1 / 60;
    if (phase === 'approaching' && motion.phase === 'working') {
      const spot = rounds[motion.stop ?? 0];
      assert.ok(Math.hypot(at.x - spot.x, at.z - spot.z) < 1e-9, 'arrives exactly on the spot');
      assert.equal(at.yaw, spot.yaw, 'turns to the work');
      visited.push(motion.stop ?? 0);
    }
  }
  assert.deepEqual(visited, [0, 1, 2, 0], 'goes round and starts again');
  assert.ok(walked > 1 && worked > 20, `walked ${walked} cells and worked ${worked} s`);
  // Its farm closes: it walks off the way it came and is gone.
  recallWorker(motion);
  for (let i = 0; i < 60 * 120 && motion.phase !== 'finished'; i++) advanceWorker(motion, 1 / 60);
  assert.equal(motion.phase, 'finished');
});

async function loadTractorModel() {
  const bytes = await readFile(new URL('../public/models/tractor/tractor.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return scene;
}

test('the tractor asset faces +X on the ground with four wheels on their axles', async () => {
  const scene = await loadTractorModel();
  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(scene);
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 1) < 1e-4 && Math.abs(bounds.min.y) < 1e-3 && Math.abs(bounds.min.x + 0.5) < 1e-4);
  assert.ok(Math.abs(bounds.min.z + bounds.max.z) < 1e-3, 'centred across');
  const wheels = scene.children.filter(node => node.name.startsWith('wheel-'));
  assert.deepEqual(wheels.map(w => w.name).sort(), ['wheel-front-left', 'wheel-front-right', 'wheel-rear-left', 'wheel-rear-right']);
  const at = (name: string) => scene.getObjectByName(name)!.position;
  // The small steering wheels lead the big driving wheels, and the right-hand ones are on +Z.
  assert.ok(at('wheel-front-left').x > 0.1 && at('wheel-rear-left').x < -0.2);
  assert.ok(at('wheel-front-right').z > 0.1 && at('wheel-front-left').z < -0.1);
  assert.ok(at('wheel-rear-left').y > at('wheel-front-left').y, 'the rear wheels are the larger');
  // The cab, the tallest part, stands behind the middle.
  const top = new THREE.Vector3();
  let highest = -Infinity;
  scene.getObjectByName('body')!.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const p = child.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(child.matrixWorld);
      if (point.y > highest && Math.abs(point.z) < 0.1) { highest = point.y; top.copy(point); }
    }
  });
  assert.ok(top.x < 0, `the roof is behind the middle (x ${top.x})`);

  readTractor(scene);
  const tractor = createTractor(() => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()))!;
  assert.equal(tractor.scale.x, TRACTOR_SCALE);
  assert.equal(tractor.userData.vehicleModel, 'tractor');
  const pivots = tractor.userData.vehicleWheels as Array<{ front: boolean; radius: number; spinner: THREE.Group }>;
  assert.equal(pivots.length, 4);
  assert.equal(pivots.filter(w => w.front).length, 2);
  assert.ok(pivots.every(w => w.spinner.children.length >= 1 && w.radius > 0.1 && w.radius < 0.16));
});

test('a working crop farm keeps a tractor in its yard that the player can drive away', async () => {
  readTractor(await loadTractorModel());
  const scene = new THREE.Scene(), manager = new CarManager(scene), m = manager as any;
  const state = new CityRoom('farm', 'Farm', 'qa', 'QA').state;
  state.grid = createEmptyGrid();
  const field = farm('crops', 6, 5);
  state.buildings = [field, farm('cattle', 6, 6, { position: { x: 30, z: 30 } }), farm('crops', 4, 4, { id: 'fallow', position: { x: 40, z: 5 }, developmentLevel: 0 })];
  manager.setMaxCars(0); manager.setEnabled(false);
  manager.update(1 / 60, state);
  assert.equal(m.cars.length, 1, 'one tractor: only the working crop farm has one');
  const tractor = m.cars[0];
  const spot = farmTractorSpot(field)!;
  assert.deepEqual([tractor.x, tractor.z, tractor.manual, tractor.mesh.name], [spot.x, spot.z, 'parked', 'farm-tractor']);
  const yard = cropYard(field.position);
  assert.ok(spot.x > yard.x && spot.x < yard.x + yard.w && spot.z > yard.z && spot.z < yard.z + yard.d, 'it stands in the yard');
  // Clear of the shed FarmModels builds.
  const models = new FarmModels(new THREE.Group());
  models.rebuild([field], undefined);
  for (const shed of models.obstacles) assert.ok(spot.x - 0.2 > shed.x1 || spot.z - 0.1 > shed.z1, 'beside the shed, not in it');
  assert.equal(manager.nearestRideable(spot.x, spot.z + 0.2, 0.4), tractor, 'a walker beside it can get in');
  for (let i = 0; i < 180; i++) manager.update(1 / 60, state);
  assert.equal(m.cars.length, 1, 'it is not parked twice');

  const world = {
    traffic: manager, state, surfaceAt: () => 'lot', roadSpeedAt: () => 1, obstacles: { hits: () => false, walkableTopAt: () => -Infinity },
    townAt: () => ({ cityId: 'c1', name: 'Test' }),
  } as any;
  const driver = new CarTraveller(false);
  const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
  assert.equal(driver.board(world, tractor), true);
  let top = 0;
  for (let i = 0; i < 60 * 12; i++) {
    driver.update(1 / 60, { ...idle, forward: true }, world);
    manager.update(1 / 60, state);
    top = Math.max(top, driver.v);
  }
  assert.ok(driver.x - spot.x > 3, `drove off across the field (${driver.x - spot.x} cells)`);
  // 1 cell/s is 36 km/h: a tractor is no car.
  assert.ok(top * 36 > 25 && top * 36 < 65, `tops out at ${top * 36} km/h`);
  const spinner = tractor.mesh.userData.vehicleWheels[0].spinner as THREE.Group;
  assert.notEqual(spinner.rotation.z, 0, 'its wheels turn');
  assert.equal(tractor.lotSlot, undefined);
  for (let i = 0; i < 120; i++) manager.update(1 / 60, state);
  assert.equal(m.cars.length, 1, 'the yard is not given another');

  // The farm is cleared away while a second tractor is still parked: it goes with it.
  const other = new CarManager(new THREE.Scene());
  other.setMaxCars(0); other.setEnabled(false);
  other.update(1 / 60, state);
  assert.equal((other as any).cars.length, 1);
  state.buildings = state.buildings.filter(b => b !== field);
  for (let i = 0; i < 90; i++) other.update(1 / 60, state);
  assert.equal((other as any).cars.length, 0);
});
