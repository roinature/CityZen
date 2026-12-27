import { registerHooks } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  }
  return nextResolve(specifier, context);
} });

const { WATER_Y, seabedAt } = await import('../src/world/explore/UnderwaterEnvironment.ts');
const {
  MARINE_LIFE_MODELS,
  MarineLifeSimulation,
  waterDepthAt,
  FISH_MIN_DEPTH,
  FISH_SURFACE_MARGIN,
  FISH_SEABED_MARGIN,
  DOLPHIN_MIN_DEPTH,
  SHARK_MIN_DEPTH,
  SHARK_SURFACE_MARGIN,
  SHARK_SEABED_MARGIN,
  SHARK_BITE_DAMAGE,
  SHARK_BITE_COOLDOWN,
} = await import('../src/world/explore/MarineLife.ts');

function makeCoastalWorld(shoreX = 0) {
  return {
    isWater: (x: number, _z: number) => x >= shoreX,
    shoreDistance: (x: number, _z: number, reach = 8) => (x < shoreX ? 0 : Math.min(reach, x - shoreX)),
    groundY: (x: number, _z: number) => (x < shoreX ? 0.02 : 0),
    obstacles: null,
  };
}

function makeDeepOceanWorld() {
  return {
    isWater: (_x: number, _z: number) => true,
    shoreDistance: (_x: number, _z: number, reach = 8) => reach,
    groundY: (_x: number, _z: number) => 0,
    obstacles: null,
  };
}

test('all 6 marine life GLB assets exist and have valid glTF binary headers', () => {
  assert.equal(MARINE_LIFE_MODELS.length, 6);
  const publicDir = path.resolve(import.meta.dirname, '../public');
  for (const spec of MARINE_LIFE_MODELS) {
    const full = path.join(publicDir, spec.file);
    assert.ok(fs.existsSync(full), 'missing GLB: ' + full);
    const buf = fs.readFileSync(full);
    assert.ok(buf.length > 1024, 'GLB too small: ' + spec.file);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'glTF', 'invalid GLB header: ' + spec.file);
  }
  const dolphin = MARINE_LIFE_MODELS.find(m => m.id === 'dolphin')!;
  const shark = MARINE_LIFE_MODELS.find(m => m.id === 'shark')!;
  assert.equal(dolphin.swimAxis, 'vertical');
  assert.equal(shark.swimAxis, 'horizontal');
});

test('depth zoning spawns fish in shallow/mid, dolphins in mid/deep, and sharks strictly in deep water', () => {
  const world = makeCoastalWorld(0);
  const sim = new MarineLifeSimulation();

  // Probe shallow beach area only (x = 0.5..2.0 has depth < SHARK_MIN_DEPTH)
  const shallowWorld = {
    isWater: (x: number, _z: number) => x >= 0 && x <= 2.0,
    shoreDistance: (x: number, _z: number) => Math.max(0, Math.min(x, 2.0 - x)),
    groundY: () => 0,
    obstacles: null,
  };
  sim.syncSectors(shallowWorld, 1.0, 0);
  assert.equal(sim.sharks.length, 0, 'sharks must never spawn in shallow beach water');
  assert.equal(sim.dolphins.length, 0, 'dolphins must not spawn in shallow beach water');

  // Probe full coastal gradient from shore out to open ocean
  sim.reset();
  for (let x = 2; x <= 22; x += 5) {
    sim.syncSectors(world, x, 0);
  }
  assert.ok(sim.fish.length > 0, 'expected fish schools to spawn');
  assert.ok(sim.dolphins.length > 0, 'expected dolphin pods to spawn');
  assert.ok(sim.sharks.length > 0, 'expected deep-water sharks to spawn');

  for (const f of sim.fish) {
    assert.ok(waterDepthAt(world, f.x, f.z) >= FISH_MIN_DEPTH, 'fish spawned too shallow');
  }
  for (const d of sim.dolphins) {
    assert.ok(waterDepthAt(world, d.x, d.z) >= DOLPHIN_MIN_DEPTH * 0.85, 'dolphin spawned too shallow');
  }
  for (const s of sim.sharks) {
    assert.ok(waterDepthAt(world, s.x, s.z) >= SHARK_MIN_DEPTH, 'shark spawned outside deep water');
  }
});

test('fish and sharks stay strictly below WATER_Y - margin and above seabed + margin while swimming', () => {
  const world = makeCoastalWorld(0);
  const sim = new MarineLifeSimulation();
  const player = { x: 8, z: 0, y: WATER_Y - 0.5, swimming: false };

  for (let i = 0; i < 60; i++) {
    sim.update(0.05, world, player);
    for (const f of sim.fish) {
      const bed = seabedAt(world, f.x, f.z);
      assert.ok(f.y <= WATER_Y - FISH_SURFACE_MARGIN + 1e-4, 'fish breached surface');
      assert.ok(f.y >= bed + FISH_SEABED_MARGIN - 1e-4, 'fish clipped seabed');
    }
    for (const s of sim.sharks) {
      const bed = seabedAt(world, s.x, s.z);
      assert.ok(s.y <= WATER_Y - SHARK_SURFACE_MARGIN + 1e-4, 'shark body breached surface');
      assert.ok(s.y >= bed + SHARK_SEABED_MARGIN - 1e-4, 'shark clipped seabed');
      assert.ok(waterDepthAt(world, s.x, s.z) >= SHARK_MIN_DEPTH, 'shark wandered into shallow water');
    }
  }
});

test('dolphins perform breaching arcs above WATER_Y with splashes and return underwater', () => {
  const world = makeDeepOceanWorld();
  const sim = new MarineLifeSimulation();
  sim.syncSectors(world, 0, 0);
  assert.ok(sim.dolphins.length > 0, 'expected dolphins in deep ocean');

  const d = sim.dolphins[0];
  d.breachCooldown = 0.05;
  let maxY = -Infinity;
  let splashCount = 0;
  let sawPositivePitch = false;
  let sawNegativePitch = false;

  for (let i = 0; i < 60; i++) {
    const step = sim.update(0.05, world, { x: d.x, z: d.z, y: WATER_Y, swimming: false });
    maxY = Math.max(maxY, d.y);
    splashCount += step.splashes.length;
    if (d.breachElapsed > 0) {
      if (d.pitch > 0.1) sawPositivePitch = true;
      if (d.pitch < -0.1) sawNegativePitch = true;
    }
  }

  assert.ok(maxY > WATER_Y + 0.15, 'dolphin should breach clearly above WATER_Y, got ' + maxY);
  assert.ok(splashCount >= 2, 'dolphin breach should emit exit and re-entry splashes, got ' + splashCount);
  assert.ok(sawPositivePitch && sawNegativePitch, 'dolphin should pitch up on exit and down on re-entry');
  assert.ok(d.y < WATER_Y, 'dolphin should return underwater after breaching');
});

test('sharks aggro in deep water, bite with damage and cooldown, and disengage in shallow water or out of water', () => {
  const world = makeCoastalWorld(0);
  const sim = new MarineLifeSimulation();
  // Deep water at x = 10 (shore distance 10 -> depth ~2.53 >= SHARK_MIN_DEPTH)
  sim.syncSectors(world, 10, 0);
  assert.ok(sim.sharks.length > 0, 'expected at least one deep-water shark');

  const shark = sim.sharks[0];
  shark.x = 10; shark.z = 0; shark.homeX = 10; shark.homeZ = 0;
  shark.y = WATER_Y - 0.5;
  shark.state = 'patrol';
  shark.biteCooldown = 0;
  shark.warnCooldown = 0;

  // 1. Player swims in deep water within detect range -> shark aggros & warns
  const step1 = sim.update(0.05, world, { x: 11.5, z: 0, y: WATER_Y - 0.5, swimming: true });
  assert.equal(shark.state, 'chase');
  assert.equal(step1.sharkWarning, true);

  // 2. Player right next to shark in deep water -> shark bites once with cooldown & knockback
  shark.x = 10; shark.z = 0; shark.y = WATER_Y - 0.5;
  const biteStep = sim.update(0.05, world, { x: 10.2, z: 0, y: WATER_Y - 0.5, swimming: true });
  assert.equal(biteStep.sharkBite, true);
  assert.equal(biteStep.biteDamage, SHARK_BITE_DAMAGE);
  assert.ok(Math.hypot(biteStep.knockbackX, biteStep.knockbackZ) > 0.1, 'expected knockback on bite');
  assert.ok(shark.biteCooldown > SHARK_BITE_COOLDOWN - 0.1);

  // 3. Immediate next frame does not double-bite while on cooldown
  const cooldownStep = sim.update(0.05, world, { x: 10.2, z: 0, y: WATER_Y - 0.5, swimming: true });
  assert.equal(cooldownStep.biteDamage, 0);

  // 4. Player retreats into shallow water (x = 0.8 -> depth ~0.91 < SHARK_MIN_DEPTH) -> shark disengages!
  shark.state = 'chase';
  const shallowStep = sim.update(0.05, world, { x: 0.8, z: 0, y: WATER_Y - 0.2, swimming: true });
  assert.ok(shark.state === 'retreat' || shark.state === 'patrol', 'expected shark to disengage, got ' + shark.state);
  assert.equal(shallowStep.biteDamage, 0);

  // 5. Player leaves water (e.g. boards boat or climbs onto shore/pier) -> shark disengages!
  shark.state = 'chase';
  const boatStep = sim.update(0.05, world, { x: 10.1, z: 0, y: WATER_Y + 0.1, swimming: false });
  assert.ok(shark.state === 'retreat' || shark.state === 'patrol', 'expected shark to disengage, got ' + shark.state);
  assert.equal(boatStep.biteDamage, 0);
});

test('fish schools gently scatter when the swimmer moves through them', () => {
  const world = makeCoastalWorld(0);
  const sim = new MarineLifeSimulation();
  sim.syncSectors(world, 3, 0);
  assert.ok(sim.fish.length > 0, 'expected fish schools');
  const f = sim.fish[0];
  assert.equal(f.scatterTimer, 0);
  sim.update(0.05, world, { x: f.x + 0.15, z: f.z, y: f.y, swimming: true });
  assert.ok(f.scatterTimer > 0, 'fish should scatter when swimmer approaches closely');
});
