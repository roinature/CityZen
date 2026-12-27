import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  }
  return nextResolve(specifier, context);
} });

const { FLORA, floraFor } = await import('../src/world/Flora.ts');
const { WATER_Y, seabedAt } = await import('../src/world/explore/UnderwaterEnvironment.ts');
const {
  planSeaFlora,
  SeaFlora,
  KELP_MIN_DEPTH,
  KELP_SURFACE_MARGIN,
  BOTTOM_SURFACE_MARGIN,
} = await import('../src/world/explore/SeaFlora.ts');

function makeCoastalWorld(shoreX = 4, blockedAt?: (x: number, z: number) => boolean) {
  const isWater = (x: number, _z: number) => x >= shoreX;
  const shoreDistance = (x: number, _z: number, reach = 8) => {
    if (x < shoreX) return 0;
    return Math.min(reach, x - shoreX);
  };
  return {
    isWater,
    shoreDistance,
    groundY(x: number, _z: number) {
      return x < shoreX ? 0.01 : 0;
    },
    obstacles: blockedAt ? {
      hits(x: number, z: number) {
        return blockedAt(x, z);
      },
    } : null,
  };
}

test('manifest and Flora.ts expose marine and reef species without leaking into land roles', () => {
  const marine = floraFor('marine', 'classic');
  const reef = floraFor('reef', 'classic');
  const marineIds = new Set(marine.map(p => p.id));
  const reefIds = new Set(reef.map(p => p.id));

  for (const id of ['giant-kelp', 'eelgrass', 'sea-lettuce', 'bladderwrack']) {
    assert.ok(marineIds.has(id), `expected marine species ${id}`);
  }
  for (const id of ['staghorn-coral', 'brain-coral', 'red-sea-fan', 'blue-tube-sponge']) {
    assert.ok(reefIds.has(id), `expected reef species ${id}`);
  }

  const landRoles = ['tree', 'shrub', 'topiary', 'flower', 'grass'] as const;
  const styles = ['classic', 'mediterranean', 'nordic', 'autumn'] as const;
  for (const role of landRoles) {
    for (const style of styles) {
      const list = floraFor(role, style);
      for (const plant of list) {
        assert.ok(!marineIds.has(plant.id), `marine species ${plant.id} leaked into ${role}/${style}`);
        assert.ok(!reefIds.has(plant.id), `reef species ${plant.id} leaked into ${role}/${style}`);
      }
    }
  }

  for (const plant of [...marine, ...reef]) {
    assert.ok(plant.height > 0 && plant.triangles > 0, `${plant.id} should have valid geometry metadata`);
    assert.ok(FLORA.some(f => f.id === plant.id));
  }
});

test('planSeaFlora places flora strictly on water cells at seabed height and skips land', () => {
  const world = makeCoastalWorld(10);
  // Centered right on the shoreline: half land (x < 10), half water (x >= 10).
  const placements = planSeaFlora(world, 10, 10, 6.5);
  assert.ok(placements.length > 15, `expected rich seabed placements, got ${placements.length}`);

  for (const p of placements) {
    assert.equal(world.isWater(p.x, p.z), true, `placement at (${p.x}, ${p.z}) must be on water`);
    const expectedBed = seabedAt(world, p.x, p.z);
    assert.ok(Math.abs((p.y + 0.012) - expectedBed) < 1e-6, 'placement base must sit on seabedAt');
    const margin = p.plantId === 'giant-kelp' ? KELP_SURFACE_MARGIN : BOTTOM_SURFACE_MARGIN;
    assert.ok(
      p.y + p.worldHeight <= WATER_Y - margin + 1e-5,
      `${p.plantId} top (${(p.y + p.worldHeight).toFixed(3)}) must stay below WATER_Y - margin`,
    );
  }

  // Purely inland patch should produce zero sea flora.
  const inland = planSeaFlora(world, 0, 0, 6.5);
  assert.equal(inland.length, 0, 'inland area must have no sea flora');
});

test('planSeaFlora depth-zones Giant Kelp into deep water and populates both marine plants and corals', () => {
  const world = makeCoastalWorld(0);
  // Shallow coastal strip near x = 0.5..1.2 where shoreDistance is small.
  const shallow = planSeaFlora(world, 0.7, 10, 1.5);
  for (const p of shallow) {
    const depth = WATER_Y - seabedAt(world, p.x, p.z);
    if (p.plantId === 'giant-kelp') {
      assert.ok(depth >= KELP_MIN_DEPTH, `giant-kelp placed too shallow: depth=${depth}`);
    }
  }

  // Open deep ocean far from shore.
  const deep = planSeaFlora(world, 20, 20, 8);
  const seen = new Set(deep.map(p => p.plantId));
  assert.ok(seen.has('giant-kelp'), 'deep seabed should include Giant Kelp');
  assert.ok(
    seen.has('staghorn-coral') || seen.has('brain-coral') || seen.has('red-sea-fan') || seen.has('blue-tube-sponge'),
    'deep seabed should include reef corals',
  );
  assert.ok(
    seen.has('eelgrass') || seen.has('sea-lettuce') || seen.has('bladderwrack'),
    'deep seabed should include bottom seaweeds/seagrass',
  );

  // Deterministic output for identical coordinates.
  const deepAgain = planSeaFlora(world, 20, 20, 8);
  assert.deepEqual(deepAgain, deep);
});

test('planSeaFlora skips submerged obstacle footprints such as bridge piers and dock pilings', () => {
  const blocked = (x: number, z: number) => Math.hypot(x - 16, z - 16) < 2.2;
  const world = makeCoastalWorld(0, blocked);
  const placements = planSeaFlora(world, 16, 16, 6);
  assert.ok(placements.length > 0);
  for (const p of placements) {
    assert.equal(blocked(p.x, p.z), false, `placement at (${p.x}, ${p.z}) overlapped blocked obstacle`);
  }
});

test('SeaFlora updates and disposes cleanly in headless Node without throwing', () => {
  const world = makeCoastalWorld(0);
  const seaFlora = new SeaFlora();
  assert.equal(seaFlora.group.visible, false);
  seaFlora.update(1 / 60, true, world, 15, 15);
  assert.equal(seaFlora.group.visible, true);
  seaFlora.update(1 / 60, false, world, 15, 15);
  assert.equal(seaFlora.group.visible, false);
  seaFlora.dispose();
});
