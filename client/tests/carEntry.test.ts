import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { sampleCarEntry } = await import('../src/world/explore/CarEntryMotion.ts');
const { CharacterCarPose } = await import('../src/world/explore/CharacterCarPose.ts');

const frame = () => ({ position: new THREE.Vector3(), yaw: 0, seated: 0, duck: 0 });
test('entry starts at the walker, ducks below the frame, and finishes in the seat on both sides', () => {
  for (const side of [-1, 1] as const) {
    const start = new THREE.Vector3(-.04, -.01, side * .2), seat = new THREE.Vector3(-.0085, -.028, side * .0304), out = frame();
    sampleCarEntry(0, start, seat, side, .7, 1, out);
    assert.deepEqual(out.position, start); assert.equal(out.yaw, .7); assert.equal(out.seated, 0); assert.equal(out.duck, 0);
    sampleCarEntry(.55, start, seat, side, .7, 1, out);
    assert.ok(out.duck > .9); assert.ok(out.seated > 0 && out.seated < 1);
    assert.ok(Math.abs(out.position.z) < Math.abs(start.z));
    sampleCarEntry(1, start, seat, side, .7, 1, out);
    assert.ok(out.position.distanceTo(seat) < 1e-10); assert.ok(Math.abs(out.yaw) < 1e-10);
    assert.equal(out.seated, 1); assert.ok(Math.abs(out.duck) < 1e-10);
  }
});

test('the route is continuous, reversible and clamped to valid poses', () => {
  const start = new THREE.Vector3(0, -.01, .24), seat = new THREE.Vector3(-.0085, -.028, .0304);
  const previous = frame(), out = frame();
  sampleCarEntry(-1, start, seat, 1, Math.PI - .01, 1, previous);
  for (let i = 1; i <= 1000; i++) {
    sampleCarEntry(i / 1000, start, seat, 1, Math.PI - .01, 1, out);
    assert.ok(out.position.distanceTo(previous.position) < .002);
    assert.ok(Math.abs(out.yaw - previous.yaw) < .02);
    assert.ok(out.seated >= previous.seated);
    previous.position.copy(out.position); previous.yaw = out.yaw; previous.seated = out.seated;
  }
  sampleCarEntry(2, start, seat, 1, 0, 1, out); assert.ok(out.position.distanceTo(seat) < 1e-10);
  sampleCarEntry(0, start, seat, 1, 0, 1, out); assert.deepEqual(out.position, start);
});

function skeleton() {
  const root = new THREE.Group();
  const add = (name: string, parent: THREE.Object3D, position: number[]) => {
    const b = new THREE.Bone(); b.name = name; b.position.fromArray(position); parent.add(b); return b;
  };
  const pelvis = add('Bip01_Pelvis', root, [0, .08, 0]);
  const spine = add('Bip01_Spine', pelvis, [0, .01, 0]);
  const middle = add('Bip01_Spine1', spine, [0, .015, 0]);
  const chest = add('Bip01_Spine2', middle, [0, .02, 0]);
  for (const [side, z] of [['L', -.01], ['R', .01]] as const) {
    const prefix = `Bip01_${side}_`;
    const hip = add(prefix + 'Thigh', pelvis, [0, 0, z]);
    const knee = add(prefix + 'Calf', hip, [0, -.035, 0]);
    const foot = add(prefix + 'Foot', knee, [0, -.034, 0]);
    add(prefix + 'Toe0', foot, [.012, 0, 0]);
    const shoulder = add(prefix + 'UpperArm', chest, [0, 0, z]);
    const elbow = add(prefix + 'Forearm', shoulder, [0, -.024, 0]);
    add(prefix + 'Hand', elbow, [0, -.023, 0]);
  }
  return root;
}

test('the seated skeleton bends the knees forward, keeps shins down, and reaches for the wheel', () => {
  const root = skeleton(), rig = new CharacterCarPose(root);
  const at = (name: string) => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  rig.apply(1, 0);
  const hip = at('Bip01_L_Thigh'), knee = at('Bip01_L_Calf'), foot = at('Bip01_L_Foot');
  assert.ok(knee.x - hip.x > .028, 'thigh reaches forward above the low seat');
  assert.ok(foot.y < knee.y - .015 && foot.x > knee.x + .025, 'lower leg bends toward the pedals');
  assert.ok(at('Bip01_L_Hand').x > at('Bip01_L_UpperArm').x + .025);
  assert.equal(rig.hipHeight, .08);
  for (let i = 0; i < 120; i++) { rig.reset(); rig.apply(1, 0); }
  assert.ok(at('Bip01_L_Calf').distanceTo(knee) < 1e-9, 'pose does not accumulate rotation');
  rig.reset(); rig.apply(0, 0);
  assert.ok(Math.abs(at('Bip01_L_Calf').x) < 1e-9, 'walking can recover the standing pose');
});

test('seated poses follow the character frame when the car turns or stands on a slope', () => {
  const root = skeleton(), car = new THREE.Group(); car.add(root);
  car.position.set(40, 2, -20); car.rotation.set(.1, 1.2, -.08);
  const rig = new CharacterCarPose(root); rig.apply(1, .5);
  const local = (name: string) => root.worldToLocal(root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()));
  const hip = local('Bip01_R_Thigh'), knee = local('Bip01_R_Calf');
  assert.ok(knee.x - hip.x > .028);
  assert.ok(knee.y > hip.y && knee.y - hip.y < .02);
});

test('repair snapshots release an occupied car\'s temporary glass after a crash', async () => {
  const { damageVehicle, repairVehicle, restoreVehicleMaterial } = await import('../src/world/CarDamage.ts');
  const root = new THREE.Group(), original = new THREE.MeshStandardMaterial({ name: 'civic-glass' });
  const occupied = original.clone(); occupied.transparent = true; occupied.opacity = .22;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, .1), occupied); root.add(mesh);
  damageVehicle(root, 0, 0, 1, 0, .5);
  assert.notEqual(mesh.material, occupied, 'damage owns its own copy');
  restoreVehicleMaterial(root, occupied, original);
  occupied.dispose();
  repairVehicle(root, 1);
  assert.equal(mesh.material, original, 'repair restores the fleet material, not disposed occupied glass');
});

test('motorcycle entry raises the far leg over the saddle and reverses to the exact walking pose', async () => {
  const { sampleBikeEntry } = await import('../src/world/explore/BikeEntryMotion.ts');
  for (const side of [-1, 1]) {
    const start = new THREE.Vector3(-.02, -.01, side * .13);
    const seat = new THREE.Vector3(-.033, .01, 0);
    const out = { ...frame(), swing: 0 };
    sampleBikeEntry(0, start, seat, side, .7, out);
    assert.ok(out.position.distanceTo(start) < 1e-10); assert.equal(out.seated, 0);
    sampleBikeEntry(.55, start, seat, side, .7, out);
    assert.ok(out.swing > .9); assert.ok(out.position.y > start.y);
    sampleBikeEntry(1, start, seat, side, .7, out);
    assert.ok(out.position.distanceTo(seat) < 1e-10); assert.equal(out.seated, 1);
    assert.ok(Math.abs(out.swing) < 1e-10); assert.ok(Math.abs(out.yaw) < 1e-10);
    sampleBikeEntry(-1, start, seat, side, .7, out);
    assert.ok(out.position.distanceTo(start) < 1e-10); assert.equal(out.yaw, .7);
  }
});

test('motorcycle skeleton straddles the tank, folds feet back and lifts only the far thigh', () => {
  const root = skeleton(), rig = new CharacterCarPose(root);
  const at = (name: string) => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  rig.bikePose(1, 0, 1);
  const knee = at('Bip01_L_Calf'), foot = at('Bip01_L_Foot');
  assert.ok(knee.x > 0 && knee.y < rig.hipHeight);
  assert.ok(foot.x < knee.x && foot.y < knee.y);
  const nearKnee = at('Bip01_R_Calf');
  rig.reset(); rig.bikePose(1, 1, 1);
  assert.ok(at('Bip01_L_Calf').y > knee.y);
  assert.ok(at('Bip01_R_Calf').distanceTo(nearKnee) < 1e-10);
});


test('a low sports seat reclines the back without moving the hip anchors or accumulating transforms', () => {
  const root = skeleton(), rig = new CharacterCarPose(root);
  const at = (name: string) => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  const hip = at('Bip01_L_Thigh');
  rig.apply(1, 0, 0, 1.4);
  const chest = at('Bip01_Spine2'), knee = at('Bip01_L_Calf');
  assert.ok(chest.x < -.01 && chest.y < .115, 'back reclines under the low roof');
  assert.ok(at('Bip01_L_Thigh').distanceTo(hip) < 1e-9, 'hips remain on the seat');
  for (let i = 0; i < 120; i++) { rig.reset(); rig.apply(1, 0, 0, 1.4); }
  assert.ok(at('Bip01_L_Calf').distanceTo(knee) < 1e-9);
  rig.reset(); rig.apply(0, 0);
  assert.ok(at('Bip01_L_Thigh').distanceTo(hip) < 1e-9, 'standing recovers the original hip anchors');
});

test('a reclined driver keeps the authored forward head direction after settling', () => {
  const root = skeleton();
  const neck = new THREE.Bone(); neck.name = 'Bip01_Neck'; neck.position.y = .01;
  root.getObjectByName('Bip01_Spine2')!.add(neck);
  const head = new THREE.Bone(); head.name = 'Bip01_Head'; head.position.y = .012;
  head.rotation.set(.08, -.03, .05); neck.add(head);
  const rig = new CharacterCarPose(root);
  const before = head.getWorldQuaternion(new THREE.Quaternion());
  rig.apply(1, 0, 0, .45);
  const after = head.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(Math.abs(before.dot(after)) > 1 - 1e-9, 'seated driver looks ahead instead of up');
});

test('entry places the hips on the seat facing the street before either leg turns into the footwell', () => {
  for (const side of [-1, 1] as const) {
    const start = new THREE.Vector3(.04, -.01, side * .19), seat = new THREE.Vector3(-.0085, -.028, side * .0304);
    const out: ReturnType<typeof frame> & { legs?: number } = frame();
    sampleCarEntry(.65, start, seat, side, side * Math.PI / 2, 1, out);
    assert.equal(out.seated, 1);
    assert.equal(out.legs, 0, 'the feet stay outside until the hips are supported');
    assert.ok(Math.abs(out.yaw + side * Math.PI / 2) < 1e-9, 'the back faces the seat');
    assert.ok(out.position.distanceTo(seat) < .001);
    const root = skeleton(); root.position.copy(out.position); root.rotation.y = out.yaw;
    const rig = new CharacterCarPose(root);
    rig.apply(out.seated, out.duck, 0, 0, { yaw: out.yaw, legs: out.legs!, side });
    const at = (name: string) => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
    for (const leg of ['L', 'R']) {
      const hip = at(`Bip01_${leg}_Thigh`), foot = at(`Bip01_${leg}_Foot`);
      assert.ok(side * (foot.z - hip.z) > .05, 'knees and feet face the street');
    }
    sampleCarEntry(.82, start, seat, side, side * Math.PI / 2, 1, out);
    rig.reset(); root.position.copy(out.position); root.rotation.y = out.yaw;
    rig.apply(out.seated, out.duck, 0, 0, { yaw: out.yaw, legs: out.legs!, side });
    const first = side === 1 ? 'L' : 'R', second = side === 1 ? 'R' : 'L';
    const firstDirection = at(`Bip01_${first}_Calf`).sub(at(`Bip01_${first}_Thigh`)).normalize();
    const secondDirection = at(`Bip01_${second}_Calf`).sub(at(`Bip01_${second}_Thigh`)).normalize();
    assert.ok(firstDirection.x > secondDirection.x + .1, 'the inside leg leads instead of both feet sliding together');
  }
});

test('door-handle IK keeps the same hand on a moving target on rotated and scaled characters', () => {
  const root = skeleton(); root.position.set(8, 1, -3); root.rotation.set(.05, .8, -.1); root.scale.setScalar(1.2);
  const rig = new CharacterCarPose(root);
  for (const hand of ['L', 'R'] as const) {
    for (let i = 0; i <= 30; i++) {
      rig.reset();
      const target = root.localToWorld(new THREE.Vector3(.026 + i * .00025, .103, hand === 'L' ? -.023 : .023));
      rig.reachForDoor(target, 1, hand);
      const palm = root.getObjectByName(`Bip01_${hand}_Hand`)!.getWorldPosition(new THREE.Vector3());
      assert.ok(palm.distanceTo(target) < 1e-8, `hand stays attached to handle: ${palm.distanceTo(target)}`);
    }
  }
});
