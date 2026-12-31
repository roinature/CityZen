import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });

// Let three's FileLoader fetch the character from client/public in Node.
const RealRequest = globalThis.Request;
globalThis.Request = class extends RealRequest {
  constructor(u, o) { super(typeof u === 'string' && u.startsWith('/') ? 'http://local.test' + u : u, o); }
};
globalThis.ProgressEvent ??= class extends Event { constructor(t, i = {}) { super(t); Object.assign(this, i); } };
globalThis.self ??= globalThis;
globalThis.fetch = async req => {
  const u = typeof req === 'string' ? req : req.url;
  return new Response(await readFile(new URL('../public' + new URL(u, 'http://local.test').pathname, import.meta.url)));
};

const THREE = await import('three');
const { PersonAvatar } = await import('../src/world/explore/PersonAvatar.ts');
const { isTwoHandedGun, GUN_HOLDS, MODEL_HOLDS } = await import('../src/world/explore/GunHold.ts');

const look = gun => ({ outfit: null, hair: {}, tattoos: [], clean: 1, gun });

async function avatar(gun) {
  const a = await new Promise(res => { const av = new PersonAvatar(() => res(av)); });
  a.setLook(look(gun));
  return a;
}

function settle(a, frames = 40, distance = 0) {
  for (let i = 0; i < frames; i++) a.update(1 / 60, distance, null);
  a.group.updateWorldMatrix(true, true);
}

const bone = (a, name) => a.group.getObjectByName(name);
const world = o => o.getWorldPosition(new THREE.Vector3());
/** The fist: between the wrist and the middle knuckle, where a grip sits. */
const fist = (a, side) => world(bone(a, `Bip01_${side}_Hand`)).lerp(world(bone(a, `Bip01_${side}_Finger1`)), 0.75);
const gunOf = (a, shape) => a.group.getObjectByName(`gun-${shape}`);
const inGun = (gun, p) => gun.worldToLocal(p.clone());
const barrel = gun => new THREE.Vector3(1, 0, 0).applyQuaternion(gun.getWorldQuaternion(new THREE.Quaternion()));
/** Metres per world unit, from the gun's own scale. */
const scale = gun => gun.getWorldScale(new THREE.Vector3()).x;

function checkHold(a, shape, label) {
  const gun = gunOf(a, shape);
  assert.ok(gun, `${label}: the ${shape} is in hand`);
  gun.updateWorldMatrix(true, false);
  void scale;
  const hold = GUN_HOLDS[shape];
  const right = inGun(gun, fist(a, 'R')).clone();
  const left = inGun(gun, fist(a, 'L')).clone();
  const leftPalm = inGun(gun, world(bone(a, 'Bip01_L_Hand'))).clone();
  assert.ok(right.distanceTo(new THREE.Vector3(...hold.grip)) < 0.03, `${label}: right fist on the pistol grip (${right.length().toFixed(3)} m)`);
  const forend = new THREE.Vector3(...hold.forend);
  // The support hand cradles the forend: wrist, palm or fingers lie against the handguard
  // (the stretch of the gun from just ahead of the magazine to the forend point).
  const bones = ['Hand', 'Finger0', 'Finger1', 'Finger2', 'Finger3', 'Finger01', 'Finger11', 'Finger12', 'Finger21']
    .map(n => inGun(gun, world(bone(a, `Bip01_L_${n}`))));
  const segment = new THREE.Line3(new THREE.Vector3(Math.min(0.17, forend.x), forend.y, 0), forend);
  const near = Math.min(...bones.flatMap(p => [0, 0.25, 0.5, 0.75, 1].map(t => p.distanceTo(segment.at(t, new THREE.Vector3())))));
  assert.ok(near < 0.07, `${label}: left hand on the handguard (${near.toFixed(3)} m)`);
  assert.ok(left.x > 0.05, `${label}: left hand is forward of the grip`);
  return { gun, barrel: barrel(gun) };
}

test('rifle, shotgun and SMG are two-handed; pistol and revolver are one-handed', () => {
  for (const shape of ['rifle', 'shotgun', 'smg', 'hk416', 'sniper']) assert.equal(isTwoHandedGun(shape), true, shape);
  for (const shape of ['pistol', 'revolver']) assert.equal(isTwoHandedGun(shape), false, shape);
  assert.equal(isTwoHandedGun(null), false);
  for (const shape of ['rifle', 'shotgun', 'smg', 'hk416', 'sniper']) assert.ok(GUN_HOLDS[shape].forend[0] > 0.08, `${shape} has a forend ahead of the grip`);
});

test('two-handed guns are carried across the body with both hands, barrel forward, not down at the floor', async () => {
  for (const shape of ['rifle', 'shotgun', 'smg', 'hk416', 'sniper']) {
    const a = await avatar(shape);
    settle(a);
    const { barrel: b } = checkHold(a, shape, `${shape} carry`);
    assert.ok(b.x > 0.6, `${shape} carry: barrel points forward (${b.x.toFixed(2)})`);
    assert.ok(b.y > -0.6, `${shape} carry: barrel is not pointing down at the feet (${b.y.toFixed(2)})`);
    a.dispose();
  }
});

test('aiming a two-handed gun shoulders it, both hands on it, barrel along the aim; the muzzle is the barrel tip', async () => {
  for (const shape of ['rifle', 'shotgun', 'smg', 'hk416', 'sniper']) {
    const a = await avatar(shape);
    settle(a);
    for (const dir of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0.9, 0.35, 0.2).normalize()]) {
      a.aimGun(dir, 1);
      a.group.updateWorldMatrix(true, true);
      const { gun, barrel: b } = checkHold(a, shape, `${shape} aim`);
      assert.ok(b.dot(dir) > 0.995, `${shape} aim: barrel along the aim (${b.dot(dir).toFixed(3)})`);
      const shoulder = a.group.worldToLocal(world(bone(a, 'Bip01_R_UpperArm')));
      const grip = a.group.worldToLocal(world(gun));
      assert.ok(grip.y > shoulder.y - 0.03, `${shape} aim: raised to shoulder level`);
      const muzzle = new THREE.Vector3();
      assert.ok(a.muzzle(muzzle));
      const [along, up] = gun.userData.muzzle;
      const tip = new THREE.Vector3(along, up, 0).applyMatrix4(gun.matrixWorld);
      assert.ok(muzzle.distanceTo(tip) < 1e-9, 'muzzle is the barrel tip');
      assert.ok(inGun(gun, muzzle).x > 0.1 * scale(gun), 'muzzle is ahead of the grip');
      settle(a);
    }
    a.dispose();
  }
});

test('walking with a two-handed gun keeps the left hand on the forend and the arms from swinging away', async () => {
  const a = await avatar('rifle');
  for (let step = 0; step < 24; step++) {
    settle(a, 2, 0.004);
    checkHold(a, 'rifle', `rifle walk ${step}`);
  }
  a.dispose();
});

test('one-handed guns and unarmed keep the old carry, and switching back restores the arm swing', async () => {
  const pistol = await avatar('pistol');
  settle(pistol);
  const gun = gunOf(pistol, 'pistol');
  const b = barrel(gun);
  assert.ok(b.y < -0.6, `pistol still hangs pointing down (${b.y.toFixed(2)})`);
  const leftHang = pistol.group.worldToLocal(world(bone(pistol, 'Bip01_L_Hand')));
  assert.ok(leftHang.y < 0.085, 'pistol: left arm hangs at the side');

  const rifle = await avatar('rifle');
  settle(rifle);
  const leftHold = rifle.group.worldToLocal(world(bone(rifle, 'Bip01_L_Hand')));
  assert.ok(leftHold.y > leftHang.y + 0.01, 'rifle: left hand is raised to the gun');
  rifle.setLook(look('pistol'));
  settle(rifle);
  const back = rifle.group.worldToLocal(world(bone(rifle, 'Bip01_L_Hand')));
  assert.ok(Math.abs(back.y - leftHang.y) < 0.003 && Math.abs(back.x - leftHang.x) < 0.003, 'switching to the pistol restores the hanging arm');
  rifle.setLook(look(null));
  settle(rifle);
  const bare = rifle.group.worldToLocal(world(bone(rifle, 'Bip01_L_Hand')));
  assert.ok(Math.abs(bare.y - leftHang.y) < 0.003, 'unarmed restores the hanging arm');
  // Walking unarmed, the arms swing.
  const ys = [];
  for (let i = 0; i < 20; i++) { settle(rifle, 1, 0.004); ys.push(rifle.group.worldToLocal(world(bone(rifle, 'Bip01_L_Hand'))).x); }
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.005, 'unarmed arms swing while walking');
  pistol.dispose(); rifle.dispose();
});

test('seated in a car, a two-handed gun is hidden and the seated pose is untouched', async () => {
  const a = await avatar('rifle');
  settle(a);
  a.carPose(1, 0);
  a.group.updateWorldMatrix(true, true);
  assert.equal(gunOf(a, 'rifle').visible, false);
  const bare = await avatar(null);
  settle(bare);
  bare.carPose(1, 0);
  bare.group.updateWorldMatrix(true, true);
  for (const name of ['Bip01_L_Hand', 'Bip01_R_Hand']) {
    assert.ok(world(bone(a, name)).distanceTo(world(bone(bare, name))) < 1e-6, `seated ${name} matches the unarmed pose`);
  }
  a.dispose(); bare.dispose();
});

test('both hands have natural wrist/palm orientation and downward elbows across all five two-handed guns', async () => {
  const twoHanded = ['rifle', 'shotgun', 'smg', 'hk416', 'sniper'];
  for (const shape of twoHanded) {
    const a = await avatar(shape);
    settle(a);
    for (const aim of [false, true]) {
      if (aim) {
        a.aimGun(new THREE.Vector3(1, 0, 0), 1);
        a.group.updateWorldMatrix(true, true);
      }
      const label = `${shape} ${aim ? 'aim' : 'carry'}`;
      const gun = gunOf(a, shape);
      const gq = gun.getWorldQuaternion(new THREE.Quaternion());
      const gunUp = new THREE.Vector3(0, 1, 0).applyQuaternion(gq);
      const gunRight = new THREE.Vector3(0, 0, 1).applyQuaternion(gq);

      // Left hand: +Y is palm normal (must face up cradling forend), +X is fingers (must wrap toward gun +Z, not back toward -Z).
      const lq = bone(a, 'Bip01_L_Hand').getWorldQuaternion(new THREE.Quaternion());
      const leftPalm = new THREE.Vector3(0, 1, 0).applyQuaternion(lq);
      const leftFingers = new THREE.Vector3(1, 0, 0).applyQuaternion(lq);
      // Round an upright foregrip the left hand is a fist instead, its palm against the grip.
      if (GUN_HOLDS[shape].foregrip) assert.ok(leftPalm.dot(gunRight) > 0.65, `${label}: left palm presses inward against the foregrip`);
      else assert.ok(leftPalm.dot(gunUp) > 0.65, `${label}: left palm faces up into forend (${leftPalm.dot(gunUp).toFixed(2)})`);
      if (!GUN_HOLDS[shape].foregrip) assert.ok(leftFingers.dot(gunRight) > 0.6, `${label}: left fingers wrap across to right side of forend (${leftFingers.dot(gunRight).toFixed(2)})`);

      // Right hand: +Y is palm normal (must press left into gun -Z side of grip).
      const rq = bone(a, 'Bip01_R_Hand').getWorldQuaternion(new THREE.Quaternion());
      const rightPalm = new THREE.Vector3(0, 1, 0).applyQuaternion(rq);
      assert.ok(rightPalm.dot(gunRight) < -0.65, `${label}: right palm presses inward against grip (${rightPalm.dot(gunRight).toFixed(2)})`);

      // Both elbows must sit below the shoulder-to-wrist midpoint (downward pole, no inverted arms).
      for (const side of ['L', 'R']) {
        const sh = world(bone(a, `Bip01_${side}_UpperArm`));
        const el = world(bone(a, `Bip01_${side}_Forearm`));
        const ha = world(bone(a, `Bip01_${side}_Hand`));
        const midY = (sh.y + ha.y) * 0.5;
        assert.ok(el.y < midY, `${label}: ${side} elbow hangs below shoulder-wrist midpoint`);
      }
    }

    // Finger curl must be deterministic (not accumulate when aimGun is called repeatedly on the same frame).
    const f1 = bone(a, 'Bip01_L_Finger1');
    a.aimGun(new THREE.Vector3(1, 0, 0), 1);
    const q1 = f1.quaternion.clone();
    a.aimGun(new THREE.Vector3(1, 0, 0), 1);
    assert.ok(q1.angleTo(f1.quaternion) < 1e-6, `${shape}: finger curl does not accumulate across repeated aimGun calls`);
    a.dispose();
  }
});

test('firing triggers damped recoil kickback and muzzle rise that settles back on target', async () => {
  const a = await avatar('rifle');
  settle(a);
  const aim = new THREE.Vector3(1, 0, 0);
  a.aimGun(aim, 1);
  a.group.updateWorldMatrix(true, true);
  const gun = gunOf(a, 'rifle');
  const restBarrel = barrel(gun).clone();
  const restGripX = a.group.worldToLocal(world(gun)).x;

  a.triggerRecoil();
  a.update(1 / 60, 0, null);
  a.aimGun(aim, 1);
  a.group.updateWorldMatrix(true, true);
  const kickedBarrel = barrel(gun).clone();
  const kickedGripX = a.group.worldToLocal(world(gun)).x;
  assert.ok(kickedBarrel.y > restBarrel.y + 0.03, `muzzle rises on recoil (${kickedBarrel.y.toFixed(3)} vs ${restBarrel.y.toFixed(3)})`);
  assert.ok(kickedGripX < restGripX - 0.002, `grip kicks back into shoulder (${kickedGripX.toFixed(4)} vs ${restGripX.toFixed(4)})`);

  // Settles back onto aim after ~1 second.
  settle(a, 70);
  a.aimGun(aim, 1);
  a.group.updateWorldMatrix(true, true);
  assert.ok(barrel(gun).dot(aim) > 0.995, 'recoil settles back onto the aim line');
  a.dispose();
});

test('aiming a pistol uses a two-handed grip with recoil and downward elbows', async () => {
  const a = await avatar('pistol');
  settle(a);
  const aim = new THREE.Vector3(0.95, 0.3, 0).normalize();
  a.aimGun(aim, 1);
  a.group.updateWorldMatrix(true, true);
  const gun = gunOf(a, 'pistol');
  assert.ok(barrel(gun).dot(aim) > 0.99, `pistol barrel aligns with aim (${barrel(gun).dot(aim).toFixed(3)})`);
  const leftDist = inGun(gun, fist(a, 'L')).length();
  const rightDist = inGun(gun, fist(a, 'R')).length();
  assert.ok(rightDist < 0.06, `pistol right hand on grip (${rightDist.toFixed(3)} m)`);
  assert.ok(leftDist < 0.09, `pistol left hand supports the grip (${leftDist.toFixed(3)} m)`);
  for (const side of ['L', 'R']) {
    const sh = world(bone(a, `Bip01_${side}_UpperArm`));
    const el = world(bone(a, `Bip01_${side}_Forearm`));
    const ha = world(bone(a, `Bip01_${side}_Hand`));
    assert.ok(el.y < (sh.y + ha.y) * 0.5, `pistol aim: ${side} elbow bends downward`);
  }
  a.dispose();
});

test('reloading animates the support hand away from the forend and returns when complete', async () => {
  const a = await avatar('rifle');
  settle(a);
  const gun = gunOf(a, 'rifle');
  const forend = new THREE.Vector3(...GUN_HOLDS.rifle.forend);
  const atForend = inGun(gun, fist(a, 'L')).distanceTo(forend);

  a.setReloadProgress(0.42);
  a.update(1 / 60, 0, null);
  a.group.updateWorldMatrix(true, true);
  const midReload = inGun(gun, fist(a, 'L')).distanceTo(forend);
  assert.ok(midReload > atForend + 0.1, `support hand moves off forend during reload (${midReload.toFixed(3)} vs ${atForend.toFixed(3)})`);

  a.setReloadProgress(0);
  a.update(1 / 60, 0, null);
  a.group.updateWorldMatrix(true, true);
  checkHold(a, 'rifle', 'post-reload');
  a.dispose();
});

test('bare-hands fighting raises a boxer guard and throws left/right combo punches', async () => {
  const a = await avatar(null);
  settle(a);
  const idleLeftY = a.group.worldToLocal(world(bone(a, 'Bip01_L_Hand'))).y;

  a.setCombatGuard(1);
  a.update(1 / 60, 0, null);
  a.group.updateWorldMatrix(true, true);
  const guardLeft = a.group.worldToLocal(world(bone(a, 'Bip01_L_Hand')));
  const guardRight = a.group.worldToLocal(world(bone(a, 'Bip01_R_Hand')));
  assert.ok(guardLeft.y > idleLeftY + 0.03, 'left fist rises into boxer guard');
  assert.ok(guardRight.y > idleLeftY + 0.03, 'right fist rises into boxer guard');

  // Left jab extends left fist forward.
  a.triggerMelee('fists', 0);
  for (let i = 0; i < 8; i++) a.update(1 / 60, 0, null);
  a.group.updateWorldMatrix(true, true);
  const jabLeftX = a.group.worldToLocal(world(bone(a, 'Bip01_L_Hand'))).x;
  assert.ok(jabLeftX > guardLeft.x + 0.02, `left jab thrusts forward (${jabLeftX.toFixed(3)} vs ${guardLeft.x.toFixed(3)})`);

  // Right cross extends right fist forward.
  a.triggerMelee('fists', 1);
  for (let i = 0; i < 8; i++) a.update(1 / 60, 0, null);
  a.group.updateWorldMatrix(true, true);
  const crossRightX = a.group.worldToLocal(world(bone(a, 'Bip01_R_Hand'))).x;
  assert.ok(crossRightX > guardRight.x + 0.02, `right cross thrusts forward (${crossRightX.toFixed(3)} vs ${guardRight.x.toFixed(3)})`);
  a.dispose();
});

test('baseball bat is a melee weapon sold in the gun shop with a two-handed ready stance and swing', async () => {
  const { SHOP_ITEMS, isMeleeWeapon } = await import('../src/world/explore/PlayerWallet.ts');
  const { GUN_LABELS } = await import('../src/world/explore/WeaponSystem.ts');
  assert.equal(isMeleeWeapon('bat'), true);
  assert.equal(isMeleeWeapon('pistol'), false);
  assert.ok(SHOP_ITEMS.some(item => item.id === 'gun-bat' && item.shop === 'guns' && 'gun' in item && item.gun === 'bat'));
  assert.equal(GUN_LABELS.bat.short, 'Baseball bat');

  const a = await avatar('bat');
  settle(a);
  const bat = gunOf(a, 'bat');
  assert.ok(bat && bat.children.length >= 3, 'baseball bat mesh built with wood, grip tape, and accent band');
  const carryDir = barrel(bat).clone();
  assert.ok(carryDir.y > 0.4, `bat carried upright/angled forward (${carryDir.y.toFixed(2)})`);

  // Swinging sweeps the bat horizontally across the front with both hands on the handle.
  a.triggerMelee('bat', 0);
  for (let i = 0; i < 12; i++) a.update(1 / 60, 0, null);
  a.group.updateWorldMatrix(true, true);
  const swingDir = barrel(bat).clone();
  assert.ok(swingDir.x > 0.5, `bat swings forward across strike zone (${swingDir.x.toFixed(2)})`);
  const leftDist = inGun(bat, fist(a, 'L')).distanceTo(new THREE.Vector3(0.085, 0, 0));
  assert.ok(leftDist < 0.08, `left hand grips bat handle during swing (${leftDist.toFixed(3)} m)`);
  a.dispose();
});

test('raised, every gun has its sights on the line from the eye along the aim, whichever way that is', async () => {
  for (const shape of ['pistol', 'revolver', 'smg', 'shotgun', 'rifle', 'hk416', 'sniper']) {
    const a = await avatar(shape);
    settle(a);
    const eye = new THREE.Vector3();
    assert.equal(a.sightEye(eye), false, `${shape}: no sights to look along with the gun down`);
    for (const pitch of [-0.5, 0, 0.5]) {
      settle(a, 2);
      const way = new THREE.Vector3(Math.cos(pitch), Math.sin(pitch), 0);
      a.aimGun(way, 1);
      assert.equal(a.sightEye(eye), true, `${shape}: sights are up`);
      const { rear, front } = GUN_HOLDS[shape].sight;
      const gun = gunOf(a, shape);
      gun.updateWorldMatrix(true, false);
      for (const [x, y] of [rear, front]) {
        const to = new THREE.Vector3(x, y, 0).applyMatrix4(gun.matrixWorld).sub(eye);
        assert.ok(to.dot(way) > 0, `${shape}: sight ahead of the eye`);
        // Breathing moves the gun a little about the eye.
        assert.ok(to.angleTo(way) < 0.03, `${shape} at ${pitch}: sight ${to.angleTo(way).toFixed(3)} rad off the line`);
      }
    }
    a.dispose();
  }
});

test('a shouldered gun has its butt in front of the shoulder and the left hand on the forend, not short of it', async () => {
  for (const shape of ['rifle', 'shotgun', 'smg', 'hk416', 'sniper']) {
    const a = await avatar(shape);
    settle(a);
    a.aimGun(new THREE.Vector3(1, 0, 0), 1);
    const gun = gunOf(a, shape), hold = GUN_HOLDS[shape];
    gun.updateWorldMatrix(true, false);
    const metres = p => a.group.worldToLocal(p.clone()).divideScalar(scale(gun));
    const butt = metres(new THREE.Vector3(...hold.butt).applyMatrix4(gun.matrixWorld)), shoulder = metres(world(bone(a, 'Bip01_R_UpperArm')));
    assert.ok(butt.x > shoulder.x, `${shape}: butt is not through the back (${(butt.x - shoulder.x).toFixed(3)} m)`);
    assert.ok(inGun(gun, fist(a, 'L')).x > hold.forend[0] - 0.1, `${shape}: left hand at ${inGun(gun, fist(a, 'L')).x.toFixed(2)} of ${hold.forend[0]}`);
    a.dispose();
  }
});

test('every gun with its own measured hold is a model the game ships, by the name of its node', async () => {
  const { readdir } = await import('node:fs/promises');
  const repo = new URL('../../', import.meta.url);
  const files = (await Promise.all(['client/public/models', 'dlc'].map(async dir =>
    (await readdir(new URL(dir, repo), { recursive: true })).filter(f => f.endsWith('.glb')).map(f => `${dir}/${f}`)))).flat();
  for (const name of Object.keys(MODEL_HOLDS)) {
    const file = files.find(f => f.endsWith(`/${name}.glb`));
    assert.ok(file, `${name} has a model`);
    const bytes = await readFile(new URL(file, repo));
    const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    assert.ok(json.nodes.some(n => n.name === name), `${name} is the name of a node`);
  }
});
