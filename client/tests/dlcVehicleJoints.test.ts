import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { assembleVehicle, MAX_HITCH_ANGLE, prepareVehicleJoints, vehicleJointOf, walkFramesOf } = await import('../src/world/DLCVehicleJoints.ts');
const { advanceVehicleWheels } = await import('../src/world/VehicleWheels.ts');
type Part = import('../src/world/DLCVehicleJoints.ts').VehiclePart;

// The camel has a colour map. Node cannot decode it, and the loader goes on without.
(globalThis as { self?: unknown }).self ??= globalThis;

const SCALE = 0.0877;

async function build(file: string) {
  const bytes = await readFile(new URL(`../../dlc/age-of-pyramids/models/${file}.glb`, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, '');
  scene.updateMatrixWorld(true);
  const parts: Part[] = [], origins = new Map<string, THREE.Vector3>();
  scene.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const joint = vehicleJointOf(node);
    if (joint) origins.set(joint.name, joint.getWorldPosition(new THREE.Vector3()));
    parts.push({ geometry: node.geometry.clone().applyMatrix4(node.matrixWorld), material: node.material, joint: joint?.name, walk: walkFramesOf(node) });
  });
  const root = new THREE.Group();
  root.scale.setScalar(SCALE);
  assembleVehicle(root, parts, prepareVehicleJoints(parts, origins), SCALE);
  root.updateMatrixWorld(true);
  return { scene, root };
}

for (const [file, axles] of [['nile-water-cart', 1], ['imhotep-litter', 2], ['egyptian-chariot', 1], ['medjay-chariot', 1], ['stone-sledge', 2], ['papyrus-cart', 1], ['camel-wagon', 2]] as const) {
  test(`${file} rolls its wheels and bends at the hitch`, async () => {
    const { scene, root } = await build(file);
    const size = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object, true);
    const authored = size(scene), rest = size(root);
    for (const side of ['min', 'max'] as const) {
      assert.ok(rest[side].distanceTo(authored[side].multiplyScalar(SCALE)) < 1e-5, 'taking it apart moves nothing');
    }

    const horse = root.getObjectByName('joint-horse')!, cart = root.getObjectByName('joint-cart')!;
    const wheels = Array.from({ length: axles }, (_, i) => root.getObjectByName(`axle-${i + 1}`)!);
    const radius = wheels[0].position.y * SCALE;
    advanceVehicleWheels(root, radius);
    assert.ok(Math.abs(wheels[0].rotation.z + 1) < 1e-6, 'one radius of travel rolls the wheel one radian forward');
    assert.equal(horse.rotation.y, 0, 'straight ahead stays straight');

    const turn = (steer: number) => { for (let i = 0; i < 200; i++) advanceVehicleWheels(root, 0.005, steer); };
    turn(0.4);
    assert.ok(horse.rotation.y > 0.1 && cart.rotation.y < -0.1, 'the horse leads into the turn and the cart follows');
    turn(-0.55);
    assert.ok(horse.rotation.y < -0.1 && horse.rotation.y >= -MAX_HITCH_ANGLE && cart.rotation.y <= MAX_HITCH_ANGLE);
    const held = [horse.rotation.y, cart.rotation.y, wheels[0].rotation.z];
    advanceVehicleWheels(root, 0, 0);
    assert.deepEqual([horse.rotation.y, cart.rotation.y, wheels[0].rotation.z], held, 'a waiting cart holds still');
    turn(0);
    assert.ok(Math.abs(horse.rotation.y) < 0.01 && Math.abs(cart.rotation.y) < 0.01, 'it straightens out');
  });
}

test('the horse walks as it travels, its harness with it, and stands when the cart waits', async () => {
  const { root } = await build('nile-water-cart');
  const walkers: THREE.Mesh[] = [];
  root.getObjectByName('joint-horse')!.traverse(node => { if (node instanceof THREE.Mesh && node.morphTargetInfluences?.length) walkers.push(node); });
  assert.equal(walkers.length, 3, 'the horse and both surfaces of its harness');
  const sum = (mesh: THREE.Mesh) => mesh.morphTargetInfluences!.reduce((a, b) => a + b, 0);
  const seen = new Set<number>();
  for (let i = 0; i < 240; i++) {
    advanceVehicleWheels(root, 0.002, 0, 1 / 60);
    const weights = walkers[0].morphTargetInfluences!;
    seen.add(weights.indexOf(Math.max(...weights)));
    for (const mesh of walkers) assert.deepEqual(mesh.morphTargetInfluences, weights, 'the harness keeps step');
  }
  assert.equal(seen.size, 8, 'every frame of the walk comes round');
  assert.ok(Math.abs(sum(walkers[0]) - 1) < 0.01, 'in full stride');
  for (let i = 0; i < 90; i++) advanceVehicleWheels(root, 0, 0, 1 / 60);
  assert.equal(sum(walkers[0]), 0, 'standing');
});

test('a vehicle without joints stays one rigid body', () => {
  const part = { geometry: new THREE.BoxGeometry(), material: new THREE.MeshBasicMaterial() };
  const root = new THREE.Group();
  assembleVehicle(root, [part], prepareVehicleJoints([part], new Map()), 1);
  assert.equal(root.children.length, 1);
  assert.equal(root.userData.updateVehicleMotion, undefined);
});
