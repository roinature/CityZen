import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BUILDING_DEFS, BuildingType, CELL_METRES, CELL_SIZE, UNITS_PER_METRE, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { createServiceModel, modelObstacles } = await import('../src/world/ServiceModels.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { EXPLORE_HUMAN_HEIGHT } = await import('../src/world/HumanScale.ts');
const {
  STADIUM_CELLS_D,
  STADIUM_CELLS_W,
  STADIUM_CONCOURSE_Y,
  STADIUM_FLOOR_Y,
  STADIUM_UPPER_TOP_Y,
} = await import('../src/world/Stadium.ts');

const STEP_UP = 0.06;
const WALKER_RADIUS = 0.035;

function makeStadium(level = 0, orientation: 'EW' | 'NS' = 'EW'): PlacedBuilding {
  return {
    id: 'stadium-1',
    type: BuildingType.TOUR_STADIUM,
    position: { x: 10, z: 10 },
    orientation,
    upgradeLevel: level,
    placedBy: 'p1',
    placedAt: 0,
  };
}

test('stadium footprint is scaled to 12x10 cells (144m x 120m) and rotates cleanly', () => {
  const def = BUILDING_DEFS[BuildingType.TOUR_STADIUM];
  assert.deepEqual(def.size, { w: STADIUM_CELLS_W, d: STADIUM_CELLS_D });
  assert.equal(def.size.w * CELL_METRES, 144);
  assert.equal(def.size.d * CELL_METRES, 120);

  const ew = createServiceModel(makeStadium(0, 'EW'), CITY_STYLES.classic);
  const ewBox = new THREE.Box3().setFromObject(ew);
  assert.ok(Math.abs((ewBox.max.x - ewBox.min.x) / CELL_SIZE - 12) < 0.25);
  assert.ok(Math.abs((ewBox.max.z - ewBox.min.z) / CELL_SIZE - 10) < 0.25);

  const ns = createServiceModel(makeStadium(0, 'NS'), CITY_STYLES.classic);
  const nsBox = new THREE.Box3().setFromObject(ns);
  assert.ok(Math.abs((nsBox.max.x - nsBox.min.x) / CELL_SIZE - 10) < 0.25);
  assert.ok(Math.abs((nsBox.max.z - nsBox.min.z) / CELL_SIZE - 12) < 0.25);
});

test('players can walk through all 4 cardinal tunnels directly onto the pitch', () => {
  const b = makeStadium(3, 'EW');
  const model = createServiceModel(b, CITY_STYLES.classic);
  const map = new ObstacleMap(64, modelObstacles(model));
  const cx = b.position.x + STADIUM_CELLS_W / 2; // 16
  const cz = b.position.z + STADIUM_CELLS_D / 2; // 15
  const floorY = STADIUM_FLOOR_Y * UNITS_PER_METRE;

  // Walk straight from outside South plaza through South tunnel to center spot
  for (let z = b.position.z + STADIUM_CELLS_D - 0.1; z >= cz; z -= 0.15) {
    const ground = map.walkableTopAt(cx, z, floorY + STEP_UP);
    assert.ok(Math.abs(ground - floorY) < 0.01, `expected pitch/plaza floor at z=${z.toFixed(2)}, got ${ground}`);
    assert.equal(
      map.hits(cx, z, WALKER_RADIUS, ground + STEP_UP, ground + EXPLORE_HUMAN_HEIGHT),
      false,
      `South tunnel blocked at z=${z.toFixed(2)}`,
    );
  }

  // Walk straight from North plaza through North tunnel to center spot
  for (let z = b.position.z + 0.1; z <= cz; z += 0.15) {
    const ground = map.walkableTopAt(cx, z, floorY + STEP_UP);
    assert.ok(Math.abs(ground - floorY) < 0.01);
    assert.equal(map.hits(cx, z, WALKER_RADIUS, ground + STEP_UP, ground + EXPLORE_HUMAN_HEIGHT), false);
  }

  // Walk straight from West and East plazas through end-zone tunnels to center spot
  for (let x = b.position.x + 0.1; x <= b.position.x + STADIUM_CELLS_W - 0.1; x += 0.15) {
    const ground = map.walkableTopAt(x, cz, floorY + STEP_UP);
    assert.ok(Math.abs(ground - floorY) < 0.01, `expected floor along E-W tunnel at x=${x.toFixed(2)}, got ${ground}`);
    assert.equal(
      map.hits(x, cz, WALKER_RADIUS, ground + STEP_UP, ground + EXPLORE_HUMAN_HEIGHT),
      false,
      `E-W tunnel blocked at x=${x.toFixed(2)}`,
    );
  }
});

test('players can climb corner ramps to the 360° concourse and Tier 1+ upper deck', () => {
  const b = makeStadium(3, 'EW');
  const model = createServiceModel(b, CITY_STYLES.classic);
  const map = new ObstacleMap(64, modelObstacles(model));
  const cx = b.position.x + STADIUM_CELLS_W / 2;
  const cz = b.position.z + STADIUM_CELLS_D / 2;

  // Climb SE exterior access ramp (local x: 34m -> 52m, local z: 54m)
  let y = STADIUM_FLOOR_Y * UNITS_PER_METRE;
  const rampZ = cz + 54 * UNITS_PER_METRE;
  for (let mx = 34; mx <= 52; mx += 0.6) {
    const wx = cx + mx * UNITS_PER_METRE;
    const nextY = map.walkableTopAt(wx, rampZ, y + STEP_UP);
    assert.ok(nextY >= y - 0.01, `ramp should climb smoothly at mx=${mx}`);
    assert.equal(map.hits(wx, rampZ, WALKER_RADIUS, nextY + STEP_UP, nextY + EXPLORE_HUMAN_HEIGHT), false);
    y = nextY;
  }
  assert.ok(Math.abs(y - STADIUM_CONCOURSE_Y * UNITS_PER_METRE) < 0.03, `expected concourse height, got ${y}`);

  // Walk along South mid-concourse (local z = 50 m) underneath the Tier 1+ upper deck
  const concourseZ = cz + 50 * UNITS_PER_METRE;
  for (let mx = -50; mx <= 50; mx += 2) {
    const wx = cx + mx * UNITS_PER_METRE;
    const deckY = map.walkableTopAt(wx, concourseZ, y + STEP_UP);
    assert.ok(Math.abs(deckY - STADIUM_CONCOURSE_Y * UNITS_PER_METRE) < 0.02);
    assert.equal(
      map.hits(wx, concourseZ, WALKER_RADIUS, deckY + STEP_UP, deckY + EXPLORE_HUMAN_HEIGHT),
      false,
      `concourse headroom blocked under upper deck at mx=${mx}`,
    );
  }

  // Climb SE upper-deck ramp (local x: 63m -> 52m, local z: 46m) and up South upper seating bowl (local z: 44m -> 55m)
  let uy = STADIUM_CONCOURSE_Y * UNITS_PER_METRE;
  const uRampZ = cz + 46 * UNITS_PER_METRE;
  for (let mx = 63; mx >= 52; mx -= 0.5) {
    const wx = cx + mx * UNITS_PER_METRE;
    const nextY = map.walkableTopAt(wx, uRampZ, uy + STEP_UP);
    assert.ok(nextY >= uy - 0.01, `upper ramp should climb smoothly at mx=${mx}`);
    uy = nextY;
  }
  for (let mz = 44.5; mz <= 54.5; mz += 0.5) {
    const wz = cz + mz * UNITS_PER_METRE;
    const nextY = map.walkableTopAt(cx, wz, uy + STEP_UP);
    assert.ok(nextY >= uy - 0.01, `upper deck should climb smoothly at mz=${mz}`);
    uy = nextY;
  }
  assert.ok(uy > (STADIUM_UPPER_TOP_Y - 1.0) * UNITS_PER_METRE, `expected near upper deck top, got ${uy}`);
});

test('rotated NS stadium preserves walkable tunnels and upper deck access', () => {
  const b = makeStadium(2, 'NS');
  const model = createServiceModel(b, CITY_STYLES.classic);
  const map = new ObstacleMap(64, modelObstacles(model));
  const cx = b.position.x + STADIUM_CELLS_D / 2; // 15
  const cz = b.position.z + STADIUM_CELLS_W / 2; // 16
  const floorY = STADIUM_FLOOR_Y * UNITS_PER_METRE;

  // Walk through the rotated long-axis tunnel along Z
  for (let z = b.position.z + 0.2; z <= b.position.z + STADIUM_CELLS_W - 0.2; z += 0.2) {
    const ground = map.walkableTopAt(cx, z, floorY + STEP_UP);
    assert.ok(Math.abs(ground - floorY) < 0.01);
    assert.equal(map.hits(cx, z, WALKER_RADIUS, ground + STEP_UP, ground + EXPLORE_HUMAN_HEIGHT), false);
  }
  assert.ok(map.walkableTopAt(cx, cz, floorY + STEP_UP) > 0);
});
