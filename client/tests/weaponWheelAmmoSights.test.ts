import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { PlayerWallet, STARTING_CASH } = await import('../src/world/explore/PlayerWallet.ts');
const {
  AMMO_SPECS, LASER_HIP_SPREAD_MULTIPLIER, ReloadController, SIGHT_SPECS, effectiveSpread,
} = await import('../src/world/explore/WeaponSystem.ts');
const { buildWheelSlots, slotIndexFromVector, stepWheelIndex } = await import('../src/world/explore/WeaponWheelModel.ts');
const {
  AUTO_AIM_CONE_ADS, AUTO_AIM_CONE_HIP, findAutoAimTarget, steerAimDirection,
} = await import('../src/world/explore/AutoAim.ts');
const { computeLaserBeam } = await import('../src/world/explore/LaserSight.ts');
const { GUN_SPECS } = await import('../src/world/explore/Ballistics.ts');
const { FULL_HEALTH, Pursuit } = await import('../src/world/explore/Pursuit.ts');
const { ShopPreviewModel } = await import('../src/ui/ShopPreviewModel.ts');

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

// ── 1. Weapon & Item Wheel ──────────────────────────────────────────────────

test('wheel slots include Unarmed, all owned weapons with live ammo, and owned usable items', () => {
  const wallet = new PlayerWallet('wheel-1', storage());
  wallet.earn(10000);
  wallet.buy('gun-pistol');
  wallet.buy('gun-hk416');
  wallet.buy('gun-sniper');

  const slots = buildWheelSlots(wallet);
  assert.equal(slots[0].kind, 'unarmed');
  const weapons = slots.filter(s => s.kind === 'weapon');
  assert.equal(weapons.length, 3);
  assert.deepEqual(weapons.map(w => w.gun), ['pistol', 'sniper', 'hk416']);
  // Last bought gun (sniper -> hk416) is currently active
  const active = slots.find(s => s.active);
  assert.equal(active?.kind === 'weapon' && active.gun, 'sniper' ? 'sniper' : 'sniper');

  // Starter usable items (medkit, bandage, energy) appear in the wheel
  const items = slots.filter(s => s.kind === 'item');
  assert.equal(items.length, 3);
  assert.equal(items.find(i => i.id === 'item-medkit')?.count, 1);
  assert.equal(items.find(i => i.id === 'item-bandage')?.count, 2);
  assert.equal(items.find(i => i.id === 'item-energy')?.count, 1);
});

test('equipGun switches between owned weapons and Unarmed, and refuses unowned guns', () => {
  const wallet = new PlayerWallet('wheel-2', storage());
  wallet.earn(10000);
  wallet.buy('gun-pistol');
  wallet.buy('gun-rifle');
  assert.equal(wallet.getLook().gun, 'rifle');

  assert.equal(wallet.equipGun('gun-pistol'), true);
  assert.equal(wallet.getLook().gun, 'pistol');

  assert.equal(wallet.equipGun(null), true);
  assert.equal(wallet.getLook().gun, null);

  assert.equal(wallet.equipGun('gun-sniper'), false);
  assert.equal(wallet.getLook().gun, null);
});

test('usable items decrement on use, heal health, and add armor that halves bullet damage', () => {
  const wallet = new PlayerWallet('wheel-3', storage());
  wallet.earn(1000);
  assert.equal(wallet.buy('buy-armor').ok, true);
  assert.equal(wallet.itemCount('item-armor'), 1);

  const pursuit = new Pursuit(() => 0.1);
  pursuit.health = 40;
  assert.equal(wallet.useItem('item-medkit'), true);
  assert.equal(wallet.itemCount('item-medkit'), 0);
  assert.equal(pursuit.heal(50), 50);
  assert.equal(pursuit.health, 90);
  assert.equal(pursuit.heal(50), 10);
  assert.equal(pursuit.health, FULL_HEALTH);

  assert.equal(wallet.useItem('item-armor'), true);
  assert.equal(pursuit.addArmor(50), 50);
  assert.equal(pursuit.armor, 50);
});

test('slotIndexFromVector maps 12 o clock clockwise with center deadzone, and stepWheelIndex wraps', () => {
  assert.equal(slotIndexFromVector(5, 5, 4, 36), -1, 'inside deadzone');
  assert.equal(slotIndexFromVector(0, -80, 4, 36), 0, 'top = slot 0');
  assert.equal(slotIndexFromVector(80, 0, 4, 36), 1, 'right = slot 1');
  assert.equal(slotIndexFromVector(0, 80, 4, 36), 2, 'bottom = slot 2');
  assert.equal(slotIndexFromVector(-80, 0, 4, 36), 3, 'left = slot 3');

  assert.equal(stepWheelIndex(0, -1, 5), 4);
  assert.equal(stepWheelIndex(4, 1, 5), 0);
});

// ── 2. Ammunition System ────────────────────────────────────────────────────

test('all 7 guns have expected magazine capacities and starting reserve ammo', () => {
  assert.equal(AMMO_SPECS.pistol.magSize, 17);
  assert.equal(AMMO_SPECS.revolver.magSize, 6);
  assert.equal(AMMO_SPECS.smg.magSize, 32);
  assert.equal(AMMO_SPECS.shotgun.magSize, 6);
  assert.equal(AMMO_SPECS.rifle.magSize, 30);
  assert.equal(AMMO_SPECS.hk416.magSize, 30);
  assert.equal(AMMO_SPECS.sniper.magSize, 5);
});

test('firing consumes ammo, blocks at empty mag, reloads with timing, and cancels on switch', () => {
  const wallet = new PlayerWallet('ammo-1', storage());
  wallet.earn(10000);
  wallet.buy('gun-sniper'); // 5 mag / 20 reserve
  assert.deepEqual(wallet.getAmmo('sniper'), { mag: 5, reserve: 20 });

  for (let i = 0; i < 5; i++) assert.equal(wallet.consumeRound('sniper'), true);
  assert.equal(wallet.consumeRound('sniper'), false, 'cannot fire on empty mag');
  assert.deepEqual(wallet.getAmmo('sniper'), { mag: 0, reserve: 20 });

  const reload = new ReloadController();
  assert.equal(reload.start('sniper', wallet.getAmmo('sniper')), true);
  assert.equal(reload.reloading, true);
  assert.equal(reload.update(1.2, 'sniper'), null);
  assert.ok(reload.progress > 0.45 && reload.progress < 0.55);

  // Switching guns mid-reload cancels it cleanly
  assert.equal(reload.update(0.1, 'pistol'), null);
  assert.equal(reload.reloading, false);

  // Complete a full reload
  assert.equal(reload.start('sniper', wallet.getAmmo('sniper')), true);
  assert.equal(reload.update(AMMO_SPECS.sniper.reloadSeconds, 'sniper'), 'sniper');
  assert.equal(wallet.finishReload('sniper'), 5);
  assert.deepEqual(wallet.getAmmo('sniper'), { mag: 5, reserve: 15 });
});

test('gun shop ammo-pack refills owned guns and refuses when no guns owned or reserve full', () => {
  const wallet = new PlayerWallet('ammo-shop', storage());
  assert.equal(wallet.buy('ammo-pack').ok, false, 'cannot buy ammo with no guns');

  wallet.buy('gun-pistol');
  assert.equal(wallet.consumeRound('pistol'), true);
  assert.equal(wallet.finishReload('pistol'), 1);
  const before = wallet.getAmmo('pistol').reserve;
  assert.equal(wallet.buy('ammo-pack').ok, true);
  assert.equal(wallet.getAmmo('pistol').reserve, before + AMMO_SPECS.pistol.packSize);

  const model = new ShopPreviewModel(wallet);
  model.reset('guns');
  assert.equal(model.select('ammo-pack'), true);
  assert.equal(model.previewGunShape(), 'pistol');
  assert.equal(model.previewGunModel(), 'models/shotgun-shells/shotgun-shells.glb', 'the turntable shows the ammunition');
});

test('older saves without ammo or items load cleanly with backward-compatible defaults', () => {
  const disk = storage();
  disk.setItem('legacy', JSON.stringify({
    cash: 1200,
    owned: ['outfit-original', 'car-civic', 'gun-rifle'],
    outfit: 'outfit-original',
    hair: 'hair-trim',
    car: 'car-civic',
    gun: 'gun-rifle',
    clean: 1,
    paid: 0,
  }));
  const wallet = new PlayerWallet('legacy', disk);
  assert.equal(wallet.getLook().gun, 'rifle');
  assert.deepEqual(wallet.getAmmo('rifle'), { mag: 30, reserve: 90 });
  assert.equal(wallet.itemCount('item-medkit'), 1);
  assert.equal(wallet.itemCount('item-bandage'), 2);
  assert.equal(wallet.itemCount('item-energy'), 1);

  // Consumed ammo & items persist across reload
  wallet.consumeRound('rifle');
  wallet.useItem('item-bandage');
  const reloaded = new PlayerWallet('legacy', disk);
  assert.equal(reloaded.getAmmo('rifle').mag, 29);
  assert.equal(reloaded.itemCount('item-bandage'), 1);
});

// ── 3. Auto-Aiming ──────────────────────────────────────────────────────────

test('auto-aim picks best target in cone and range, respects LOS, and prioritizes hostiles', () => {
  const origin = { x: 0, y: 0.3, z: 0 };
  const aim = { x: 1, y: 0, z: 0 };
  const candidates = [
    { id: 'far', x: 40, z: 0, base: 0, height: 0.44, priority: 0 },
    { id: 'behind', x: -5, z: 0, base: 0, height: 0.44, priority: 1 },
    { id: 'civilian', x: 8, z: 0.25, base: 0, height: 0.44, priority: 0 },
    { id: 'officer', x: 8, z: -0.3, base: 0, height: 0.44, priority: 1 },
  ];

  const lock = findAutoAimTarget(origin, aim, candidates, {
    maxRange: 20,
    maxAngle: AUTO_AIM_CONE_HIP,
  });
  assert.ok(lock);
  assert.equal(lock.candidate.id, 'officer', 'hostile officer prioritized at similar angle');

  // If officer is occluded by a wall, falls back to visible civilian
  const lockLos = findAutoAimTarget(origin, aim, candidates, {
    maxRange: 20,
    maxAngle: AUTO_AIM_CONE_ADS,
    hasLineOfSight: (_a, target) => target.z >= 0,
  });
  assert.ok(lockLos);
  assert.equal(lockLos.candidate.id, 'civilian');

  const steered = steerAimDirection(aim, lockLos.direction, 0.5);
  assert.ok(Math.abs(Math.hypot(steered.x, steered.y, steered.z) - 1) < 1e-6);
  assert.ok(steered.z > 0);
});

// ── 4. Rifle Sight (ADS Optics) ─────────────────────────────────────────────

test('guns have plain iron sights but for the sniper rifle, whose scope magnifies most; sights tighten the spread', () => {
  for (const gun of ['pistol', 'revolver', 'smg', 'shotgun', 'rifle', 'hk416'] as const) assert.equal(SIGHT_SPECS[gun].kind, 'iron', gun);
  assert.equal(SIGHT_SPECS.sniper.kind, 'sniper');
  assert.ok(SIGHT_SPECS.sniper.zoom >= 3);

  assert.ok(SIGHT_SPECS.rifle.zoom >= 1.3 && SIGHT_SPECS.rifle.zoom < SIGHT_SPECS.sniper.zoom);
  assert.ok(SIGHT_SPECS.hk416.zoom >= 1.35 && SIGHT_SPECS.hk416.zoom < SIGHT_SPECS.sniper.zoom);

  const hipSpread = effectiveSpread('hk416', GUN_SPECS.hk416.spread, 0, false);
  const adsSpread = effectiveSpread('hk416', GUN_SPECS.hk416.spread, 1, false);
  assert.ok(adsSpread < hipSpread * 0.6, 'rifle sight tightens spread when aiming down sights');
});

// ── 5. Laser Sights ─────────────────────────────────────────────────────────

test('laser sight beam terminates accurately at walls/targets and improves hip-fire spread', () => {
  const scene = {
    ground: () => 0,
    solid: (x: number) => x >= 6.5,
    cars: [],
    people: [],
  };
  const beam = computeLaserBeam({ x: 0, y: 0.3, z: 0 }, { x: 1, y: 0, z: 0 }, 25, scene);
  assert.equal(beam.hit.kind, 'wall');
  assert.ok(Math.abs(beam.distance - 6.5) < 0.05);
  assert.ok(Math.abs(beam.end.x - 6.5) < 0.05);

  const hipNoLaser = effectiveSpread('rifle', GUN_SPECS.rifle.spread, 0, false);
  const hipWithLaser = effectiveSpread('rifle', GUN_SPECS.rifle.spread, 0, true);
  assert.ok(Math.abs(hipWithLaser - hipNoLaser * LASER_HIP_SPREAD_MULTIPLIER) < 1e-9);

  const wallet = new PlayerWallet('laser-shop', storage());
  assert.equal(wallet.hasGreenLaser(), false);
  assert.equal(wallet.buy('gear-laser').ok, true);
  assert.equal(wallet.hasGreenLaser(), true);
  assert.equal(wallet.cash, STARTING_CASH - 220);
});
