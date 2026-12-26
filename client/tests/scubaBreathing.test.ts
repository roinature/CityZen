import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  }
  return nextResolve(specifier, context);
} });

const {
  SwimTraveller,
  BREATH_DURATION_BASE,
  BREATH_DURATION_SCUBA,
  BREATH_SPRINT_DRAIN_MULT,
  BREATH_LOW_THRESHOLD,
  DROWN_DAMAGE_AMOUNT,
} = await import('../src/world/explore/SwimTraveller.ts');
const { PlayerWallet, itemsOf } = await import('../src/world/explore/PlayerWallet.ts');
const { ShopPreviewModel } = await import('../src/ui/ShopPreviewModel.ts');
const { createScubaKit, disposeScubaKit, SCUBA_MOUNT_SPECS } = await import('../src/world/explore/ScubaGear.ts');

const idleInput = {
  forward: false, back: false, left: false, right: false,
  action: false, shift: false, use: false, dive: false,
  lookX: 0, lookY: 0,
};

function makeOceanWorld() {
  return {
    size: 64,
    obstacles: null,
    traffic: { setPlayer() {} },
    isWater: () => true,
    shoreDistance: () => 8,
    surfaceAt: () => 'water',
    groundY: () => 0,
  } as any;
}

function submerge(swim: InstanceType<typeof SwimTraveller>, world: any) {
  for (let i = 0; i < 60; i++) {
    swim.update(1 / 60, { ...idleInput, dive: true }, world);
  }
  assert.equal(swim.isSubmerged, true, 'swimmer should be submerged');
}

test('oxygen drains steadily while submerged and refills rapidly at the surface', () => {
  const world = makeOceanWorld();
  const swim = new SwimTraveller(null);
  assert.equal(swim.place(world, 20, 20, true), true);
  assert.equal(swim.breath, 1);

  submerge(swim, world);
  const afterDive = swim.breath;
  assert.ok(afterDive < 1, 'oxygen should start draining once submerged');

  // Stay submerged for 10 seconds
  for (let i = 0; i < 100; i++) {
    swim.update(0.1, idleInput, world);
  }
  const expectedDrop = 10 / BREATH_DURATION_BASE;
  const actualDrop = afterDive - swim.breath;
  assert.ok(
    Math.abs(actualDrop - expectedDrop) < 0.02,
    `expected ~${expectedDrop.toFixed(3)} oxygen drop in 10s, got ${actualDrop.toFixed(3)}`,
  );

  // Surface with Space and let oxygen refill
  for (let i = 0; i < 120; i++) {
    swim.update(0.1, { ...idleInput, action: true }, world);
  }
  assert.equal(swim.isSubmerged, false);
  assert.equal(swim.breath, 1, 'oxygen should refill to full at the surface');
  swim.dispose();
});

test('sprint-swimming underwater drains oxygen faster', () => {
  const world = makeOceanWorld();
  const normal = new SwimTraveller(null);
  const sprint = new SwimTraveller(null);
  normal.place(world, 20, 20, true);
  sprint.place(world, 20, 20, true);
  submerge(normal, world);
  submerge(sprint, world);

  const nStart = normal.breath;
  const sStart = sprint.breath;
  for (let i = 0; i < 80; i++) {
    normal.update(0.1, { ...idleInput, forward: true }, world);
    sprint.update(0.1, { ...idleInput, forward: true, shift: true }, world);
  }

  const nDrop = nStart - normal.breath;
  const sDrop = sStart - sprint.breath;
  const ratio = sDrop / nDrop;
  assert.ok(
    Math.abs(ratio - BREATH_SPRINT_DRAIN_MULT) < 0.05,
    `expected sprint drain ratio ~${BREATH_SPRINT_DRAIN_MULT}, got ${ratio.toFixed(3)}`,
  );
  normal.dispose();
  sprint.dispose();
});

test('reaching 0 oxygen triggers low-oxygen warning and periodic drowning damage', () => {
  const world = makeOceanWorld();
  const swim = new SwimTraveller(null);
  swim.place(world, 20, 20, true);
  submerge(swim, world);

  // Drain oxygen to 0 + 3.2 seconds of drowning
  const totalSec = BREATH_DURATION_BASE + 3.2;
  const steps = Math.ceil(totalSec / 0.1);
  let totalDamage = 0;
  let sawLowWarning = false;
  for (let i = 0; i < steps; i++) {
    swim.update(0.1, idleInput, world);
    if (swim.breath > 0 && swim.breath <= BREATH_LOW_THRESHOLD) {
      assert.equal(swim.isBreathLow, true);
      sawLowWarning = true;
    }
    totalDamage += swim.consumeDrownDamage();
  }

  assert.equal(sawLowWarning, true, 'should enter low-breath warning before reaching 0');
  assert.equal(swim.breath, 0);
  assert.ok(totalDamage >= DROWN_DAMAGE_AMOUNT * 3, `expected >= 3 drowning ticks, got ${totalDamage} dmg`);
  assert.equal(swim.consumeDrownDamage(), 0, 'consumeDrownDamage should clear pending damage');
  swim.dispose();
});

test('Scuba dive suit extends underwater oxygen duration ~6x and boosts underwater swim speed', () => {
  const world = makeOceanWorld();
  const bare = new SwimTraveller(null);
  const scuba = new SwimTraveller(null);
  bare.place(world, 20, 20, true);
  scuba.place(world, 20, 20, true);
  scuba.setScubaEquipped(true);
  submerge(bare, world);
  submerge(scuba, world);

  const bareStartBreath = bare.breath;
  const scubaStartBreath = scuba.breath;
  const bareStartX = bare.x;
  const scubaStartX = scuba.x;

  for (let i = 0; i < 100; i++) {
    bare.update(0.1, { ...idleInput, forward: true }, world);
    scuba.update(0.1, { ...idleInput, forward: true }, world);
  }

  const bareDrop = bareStartBreath - bare.breath;
  const scubaDrop = scubaStartBreath - scuba.breath;
  const durationRatio = bareDrop / scubaDrop;
  const expectedRatio = BREATH_DURATION_SCUBA / BREATH_DURATION_BASE;
  assert.ok(
    Math.abs(durationRatio - expectedRatio) < 0.25,
    `expected scuba oxygen ratio ~${expectedRatio.toFixed(2)}x, got ${durationRatio.toFixed(2)}x`,
  );

  const bareDist = bare.x - bareStartX;
  const scubaDist = scuba.x - scubaStartX;
  assert.ok(
    scubaDist > bareDist * 1.15,
    `expected scuba flippers to swim faster underwater (${scubaDist.toFixed(3)} vs ${bareDist.toFixed(3)})`,
  );
  bare.dispose();
  scuba.dispose();
});

test('Scuba dive suit is purchasable in Clothing store, previews with scuba gear, and builds valid 3D meshes', () => {
  const clothes = itemsOf('clothes');
  const scubaItem = clothes.find(item => item.id === 'outfit-scuba');
  assert.ok(scubaItem, 'outfit-scuba should exist in Clothing store');
  assert.equal(scubaItem.name, 'Scuba dive suit');
  assert.ok(scubaItem.price > 0);

  const wallet = new PlayerWallet('test-scuba-world');
  wallet.earn(1000);
  assert.equal(wallet.hasScubaSuit(), false);

  const model = new ShopPreviewModel(wallet);
  model.reset('clothes');
  assert.equal(model.select('outfit-scuba'), true);
  assert.equal(model.previewLook().scuba, true, 'previewing Scuba dive suit should enable 3D scuba look');

  const beforeCash = wallet.cash;
  const result = model.confirm();
  assert.equal(result.ok, true);
  assert.equal(wallet.cash, beforeCash - scubaItem.price);
  assert.equal(wallet.hasScubaSuit(), true);
  assert.equal(wallet.getLook().scuba, true);

  // Switching to another outfit keeps ownership so swimming still grants scuba gear
  const res2 = wallet.buy('outfit-original');
  assert.equal(res2.ok, true);
  assert.equal(wallet.hasScubaSuit(), true);
  assert.equal(wallet.getLook().scuba, false);

  // 3D scuba kit builds cleanly with finite bounds and no NaN
  assert.equal(SCUBA_MOUNT_SPECS.length, 4);
  const kit = createScubaKit();
  for (const part of [kit.tank, kit.mask, kit.flipperL, kit.flipperR]) {
    part.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(part);
    const size = box.getSize(new THREE.Vector3());
    assert.ok(Number.isFinite(size.x) && size.x > 0, `${part.name} should have positive finite X size`);
    assert.ok(Number.isFinite(size.y) && size.y > 0, `${part.name} should have positive finite Y size`);
    assert.ok(Number.isFinite(size.z) && size.z > 0, `${part.name} should have positive finite Z size`);
  }
  disposeScubaKit(kit);
});
