import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const {
  CAR_DOOR_CLOSE_DURATION, CAR_DRIVER_FLEE_DURATION, CAR_ENTRY_DURATION, CAR_PULLOUT_DURATION,
  sampleCarEntry, sampleDoorClose, sampleDoorSwingStand, sampleDriverPullOut,
} = await import('../src/world/explore/CarEntryMotion.ts');
const { VEHICLE_CABINS } = await import('../src/world/VehicleCabins.ts');
const { CAR_SCALE } = await import('../src/world/CarScale.ts');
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
    assert.ok(Math.abs(out.yaw - previous.yaw) < .025);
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

test('the near foot stays where it stands while the far leg goes over: the ground, or a tall bike\'s peg', async () => {
  const { sampleBikeEntry, bikePlant } = await import('../src/world/explore/BikeEntryMotion.ts');
  const { riderRig } = await import('../src/world/KawasakiNinja.ts');
  const pegs = {
    feet: [new THREE.Vector3(-.05, .03, -.025), new THREE.Vector3(-.05, .03, .025)] as [THREE.Vector3, THREE.Vector3],
    hands: [new THREE.Vector3(.04, .1, -.03), new THREE.Vector3(.04, .1, .03)] as [THREE.Vector3, THREE.Vector3], pegs: true,
  };
  for (const side of [-1, 1]) for (const saddle of [-.014, .018]) {
    const root = skeleton(), rig = new CharacterCarPose(root);
    const ankle = side > 0 ? 'Bip01_R_Foot' : 'Bip01_L_Foot';
    const start = new THREE.Vector3(-.02, 0, side * .13), seat = new THREE.Vector3(-.033, saddle, 0);
    const out = { ...frame(), swing: 0 };
    const spots: THREE.Vector3[] = [];
    for (const t of [.4, .5, .6]) {
      sampleBikeEntry(t, start, seat, side, 0, out);
      rig.reset(); root.position.copy(out.position); root.rotation.y = out.yaw; root.updateWorldMatrix(true, true);
      rig.bikePose(out.seated, out.swing, side, 0, riderRig(pegs, out.position, out.yaw), undefined, bikePlant(out));
      spots.push(root.getObjectByName(ankle)!.getWorldPosition(new THREE.Vector3()));
    }
    const height = saddle > 0 ? .036 : .011;
    for (const spot of spots) {
      assert.ok(spot.distanceTo(spots[0]) < .004, `saddle ${saddle}: slid ${spot.distanceTo(spots[0])}`);
      assert.ok(Math.abs(spot.y - height) < .004, `saddle ${saddle}: foot at ${spot.y}`);
    }
    sampleBikeEntry(1, start, seat, side, 0, out);
    assert.equal(bikePlant(out), undefined, 'riding, the feet are the pose\'s own');
  }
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

test('getting in is leg by leg: the near leg in, then sit, then the outside leg; getting out is the reverse', () => {
  for (const [name, cabin] of Object.entries(VEHICLE_CABINS)) for (const side of [-1, 1] as const) {
    const label = `${name} side ${side}`;
    const root = skeleton(), rig = new CharacterCarPose(root);
    const start = new THREE.Vector3(.02, -.01, side * .15);
    const seat = new THREE.Vector3(cabin.seat[0], cabin.seat[1] - rig.hipHeight, side * cabin.seat[2]);
    const at = (bone: string) => root.getObjectByName(bone)!.getWorldPosition(new THREE.Vector3());
    const near = side === 1 ? 'Bip01_L_Foot' : 'Bip01_R_Foot', far = side === 1 ? 'Bip01_R_Foot' : 'Bip01_L_Foot';
    const pose = (t: number) => {
      const out: Parameters<typeof sampleCarEntry>[6] = frame();
      sampleCarEntry(t, start, seat, side, side * Math.PI / 2, 1, out, cabin.stand);
      rig.reset(); root.position.copy(out.position); root.rotation.y = out.yaw; root.updateWorldMatrix(true, true);
      rig.apply(out.seated, out.duck, 0, 0, { yaw: out.yaw, legs: out.legs!, side, step: out.step });
      return { out, near: at(near), far: at(far) };
    };
    const seated = pose(1), standing = pose(.2);
    // The near foot is in the footwell while the outside one still stands and the hips are still up.
    const leading = pose(.44);
    assert.ok(side * (leading.near.z - seat.z) < .012 && leading.near.y > standing.near.y + .01, `${label}: near foot in first`);
    assert.ok(leading.far.distanceTo(standing.far) < .004, `${label}: outside foot planted`);
    assert.ok(leading.out.seated < .1, `${label}: not sitting yet`);
    // Sitting, the outside foot is still out beside the car.
    const sitting = pose(.7);
    assert.equal(sitting.out.seated, 1);
    assert.ok(side * (sitting.far.z - seat.z) > .03, `${label}: outside foot still out`);
    // In the end the legs are exactly the driving pose, so closing the door does not jolt them.
    const ends = [seated.near, seated.far];
    rig.reset(); root.position.copy(seat); root.rotation.y = 0; root.updateWorldMatrix(true, true); rig.apply(1, 0);
    assert.ok(at(near).distanceTo(ends[0]) < 1e-4 && at(far).distanceTo(ends[1]) < 1e-4, `${label}: ends in the driving pose`);
    // Neither foot jumps, forwards or, for getting out, backwards.
    let previous = pose(0);
    for (let i = 1; i <= 400; i++) {
      const next = pose(i / 400);
      assert.ok(next.near.distanceTo(previous.near) < .005 && next.far.distanceTo(previous.far) < .005, `${label}: foot jumps at ${i / 400}`);
      previous = next;
    }
  }
});

test('calling off getting in backs out from where the body is', async () => {
  const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
  const { createVehicleDoorPivots, disposeVehicleDoors } = await import('../src/world/VehicleDoors.ts');
  const { PlayerFigure } = await import('../src/world/explore/PlayerFigure.ts');
  const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
  const mesh = new THREE.Group(); mesh.scale.setScalar(CAR_SCALE); mesh.userData.vehicleModel = 'civic';
  createVehicleDoorPivots(mesh, 'civic');
  const car = { id: 1, mesh, x: 10, z: 10, yaw: 0, v: 0 };
  const world: any = {
    surfaceAt: () => 'road', groundY: () => .02, roadSpeedAt: () => 1, state: { buildings: [] },
    obstacles: { hits: () => false, walkableTopAt: () => -Infinity },
    traffic: { hasDriver: () => false, takeControl: () => true, isControlled: () => true, syncControlled() {}, parkControlled() {}, setPlayer() {}, getCars: () => [car] },
  };
  const ct = new CarTraveller(null, false) as any;
  ct.board(world, car);
  const fig = new PlayerFigure(false);
  ct.enterCharacter({ character: fig, position: new THREE.Vector3(10, .02, 10.16), yaw: Math.PI / 2 });
  while (ct.entering.elapsed < CAR_ENTRY_DURATION * .5) ct.update(1 / 60, idle, world);
  const before = fig.group.position.clone();
  ct.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(ct.entering, null);
  assert.ok(fig.group.position.distanceTo(before) < .005, `jumped ${fig.group.position.distanceTo(before)}`);
  ct.dispose(); disposeVehicleDoors(mesh);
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

test('door swing stand stays clear of the door panel and within arm reach across all cabins', () => {
  const OPEN_ANGLE = Math.PI * .38;
  for (const [name, cabin] of Object.entries(VEHICLE_CABINS)) {
    for (const side of [-1, 1] as const) {
      for (const carYaw of [0, 1.1, -2.2]) {
        const hinge = new THREE.Vector3(cabin.hinge[0] * CAR_SCALE, cabin.hinge[1] * CAR_SCALE, side * cabin.hinge[2] * CAR_SCALE);
        const handle0 = new THREE.Vector3(cabin.handle[0] * CAR_SCALE, cabin.handle[1] * CAR_SCALE, side * cabin.handle[2] * CAR_SCALE);
        const stand = { position: new THREE.Vector3(), yaw: 0 };
        const prev = new THREE.Vector3();
        for (let i = 0; i <= 50; i++) {
          const p = i / 50;
          const theta = cabin.lift ? 0 : p * OPEN_ANGLE;
          const rel = handle0.clone().sub(hinge).applyAxisAngle(THREE.Object3D.DEFAULT_UP, side * theta);
          const handleWorld = hinge.clone().add(rel).applyAxisAngle(THREE.Object3D.DEFAULT_UP, carYaw);
          sampleDoorSwingStand(handleWorld, carYaw, side, p, !!cabin.lift, stand);
          assert.ok(Number.isFinite(stand.position.x) && Number.isFinite(stand.position.z) && Number.isFinite(stand.yaw));
          const distToHandle = Math.hypot(stand.position.x - handleWorld.x, stand.position.z - handleWorld.z);
          assert.ok(distToHandle < .052, `${name} side ${side} p=${p}: handle within arm reach (${distToHandle})`);
          if (!cabin.lift) {
            // Closest distance from stand point to the door segment [hinge, handle] must exceed torso radius.
            const hingeWorld = hinge.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, carYaw);
            const abx = handleWorld.x - hingeWorld.x, abz = handleWorld.z - hingeWorld.z;
            const apx = stand.position.x - hingeWorld.x, apz = stand.position.z - hingeWorld.z;
            const proj = THREE.MathUtils.clamp((apx * abx + apz * abz) / (abx * abx + abz * abz), 0, 1);
            const cx = hingeWorld.x + abx * proj, cz = hingeWorld.z + abz * proj;
            const clearance = Math.hypot(stand.position.x - cx, stand.position.z - cz);
            assert.ok(clearance >= .035, `${name} side ${side} p=${p}: clear of door segment (${clearance})`);
          }
          if (i > 0) assert.ok(stand.position.distanceTo(prev) < .01, `${name}: continuous stand motion`);
          prev.copy(stand.position);
        }
      }
    }
  }
});

test('driver pull-out is continuous, keeps player and driver separated, and lands the driver grounded before fleeing', () => {
  for (const [name, cabin] of Object.entries(VEHICLE_CABINS)) {
    for (const side of [-1, 1] as const) {
      const groundY = -.01;
      const seat = new THREE.Vector3(cabin.seat[0] * CAR_SCALE, cabin.seat[1] * CAR_SCALE - .077, side * cabin.seat[2] * CAR_SCALE);
      const start = new THREE.Vector3(cabin.doorway[0] * CAR_SCALE, groundY, side * (cabin.doorway[1] * CAR_SCALE + .04));
      const out = {
        playerPos: new THREE.Vector3(), playerYaw: 0, playerLean: 0, playerGrab: 0, grabTarget: new THREE.Vector3(),
        driverPos: new THREE.Vector3(), driverYaw: 0, driverSeated: 1, driverDuck: 0, driverLegs: 1,
        driverReact: 0, driverStumble: 0, driverFleeing: false,
      };
      const prevPlayer = new THREE.Vector3(), prevDriver = new THREE.Vector3();
      let minSep = Infinity;
      for (let i = 0; i <= 260; i++) {
        const t = (i / 260) * CAR_DRIVER_FLEE_DURATION;
        sampleDriverPullOut(t, start, seat, side, side * Math.PI / 2, CAR_SCALE, out, cabin.doorway);
        assert.ok(Number.isFinite(out.playerPos.x) && Number.isFinite(out.driverPos.x));
        assert.equal(out.playerPos.y, groundY, 'player stays grounded');
        if (t >= .62) assert.ok(Math.abs(out.driverPos.y - groundY) < 1e-9, `${name}: driver grounded after landing`);
        else assert.ok(out.driverPos.y >= Math.min(seat.y, groundY) - 1e-9);
        const sep = Math.hypot(out.playerPos.x - out.driverPos.x, out.playerPos.z - out.driverPos.z);
        minSep = Math.min(minSep, sep);
        if (i > 0) {
          assert.ok(out.playerPos.distanceTo(prevPlayer) < .008, `${name}: continuous player pull-out`);
          assert.ok(out.driverPos.distanceTo(prevDriver) < .008, `${name}: continuous driver pull-out`);
        }
        prevPlayer.copy(out.playerPos);
        prevDriver.copy(out.driverPos);
      }
      assert.ok(minSep >= .032, `${name} side ${side}: player and driver never overlap (min sep ${minSep})`);
      // At end of flee, driver is well clear of the cabin.
      assert.ok(Math.abs(out.driverPos.z) > Math.abs(seat.z) + .12, `${name}: driver flees clear of cabin`);
      assert.equal(out.driverFleeing, true);
    }
  }
});

test('door close reaches for handle, pulls door smoothly shut, and releases back to the wheel', () => {
  const out = { doorOpenness: 1, reachWeight: 0 };
  sampleDoorClose(0, out);
  assert.equal(out.doorOpenness, 1); assert.equal(out.reachWeight, 0);
  sampleDoorClose(.5, out);
  assert.equal(out.reachWeight, 1); assert.ok(out.doorOpenness > 0 && out.doorOpenness < 1);
  sampleDoorClose(1, out);
  assert.equal(out.doorOpenness, 0); assert.equal(out.reachWeight, 0);
});

test('entry keeps arms relaxed while facing the street and ducks gently instead of folding in half', () => {
  const root = skeleton(), rig = new CharacterCarPose(root);
  const at = (name: string) => root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  // Facing the street (legs = 0): hands should not reach forward into the street.
  rig.apply(1, 0, 0, 0, { yaw: -Math.PI / 2, legs: 0, side: 1 });
  assert.ok(Math.abs(at('Bip01_L_Hand').x - at('Bip01_L_UpperArm').x) < .012, 'arms stay relaxed while hips settle');
  // Peak duck: spine tilts ~30-40 deg, not 65+ deg.
  rig.reset();
  rig.apply(.5, 1);
  const mid = at('Bip01_Spine1'), chest = at('Bip01_Spine2');
  const duckAngle = Math.atan2(chest.x - mid.x, chest.y - mid.y);
  assert.ok(duckAngle > .35 && duckAngle < .85, `natural duck angle (${duckAngle} rad)`);
  // Pull and react poses run cleanly without NaN.
  rig.reset();
  rig.pullDriverPose(new THREE.Vector3(.03, .11, 0), 1, .5, 1);
  assert.ok(Number.isFinite(at('Bip01_R_Hand').x));
  rig.reset();
  rig.driverReactPose(1, .6, 1);
  assert.ok(Number.isFinite(at('Bip01_Spine2').x));
});

test('CarTraveller runs pull-out on occupied cars and skips pull-out on empty cars, closing the door after boarding', async () => {
  const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
  const { createVehicleDoorPivots, vehicleDoorOpenness, disposeVehicleDoors } = await import('../src/world/VehicleDoors.ts');
  const { PlayerFigure } = await import('../src/world/explore/PlayerFigure.ts');
  const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

  for (const occupied of [true, false]) {
    const mesh = new THREE.Group(); mesh.scale.setScalar(CAR_SCALE);
    mesh.userData.vehicleModel = 'civic';
    createVehicleDoorPivots(mesh, 'civic');
    const car = { id: 1, mesh, x: 10, z: 10, yaw: 0, v: 0 };
    const world: any = {
      surfaceAt: () => 'road', groundY: () => .02, roadSpeedAt: () => 1,
      state: { buildings: [] },
      obstacles: { hits: () => false, walkableTopAt: () => -Infinity },
      traffic: {
        hasDriver: () => occupied,
        takeControl: () => true,
        isControlled: () => true,
        syncControlled() {},
        parkControlled() {},
        setPlayer() {},
        getCars: () => [car],
      },
    };
    const ct = new CarTraveller(null, false) as any;
    assert.equal(ct.board(world, car), true);
    const fig = new PlayerFigure(false);
    ct.enterCharacter({ character: fig, position: new THREE.Vector3(10, .02, 10.16), yaw: Math.PI / 2 });
    assert.equal(ct.entering?.phase, occupied ? 'pullout' : 'board');
    assert.equal(!!ct.ejectedDriver, occupied);

    const phases = new Set<string>([ct.entering.phase]);
    for (let i = 0; i < 400 && ct.entering; i++) {
      ct.update(1 / 60, idle, world);
      if (ct.entering) phases.add(ct.entering.phase);
    }
    assert.equal(ct.entering, null, 'takeover sequence completes');
    assert.equal(phases.has('pullout'), occupied);
    assert.equal(phases.has('board'), true);
    assert.equal(phases.has('closeDoor'), true);
    assert.equal(vehicleDoorOpenness(mesh, 1), 0, 'door is cleanly closed when driving begins');
    // Finish fleeing timer if occupied
    if (occupied) {
      for (let i = 0; i < 200 && ct.ejectedDriver; i++) ct.update(1 / 60, idle, world);
      assert.equal(ct.ejectedDriver, null, 'ejected driver disposes cleanly after fleeing');
    }
    ct.dispose();
    disposeVehicleDoors(mesh);
  }
});
