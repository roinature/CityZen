import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  wrapHeightFieldWithSculptGrid,
  sculptSideCount,
  type Footprint,
  type HeightField,
  type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && (context.parentURL?.includes('/client/src/') || context.parentURL?.includes('/shared/src/'))) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };

const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { gradeCityTerrain } = await import('../src/world/terrainGrading.ts');
const { analyzeRoadElevation, isDeckGround, raiseBridgeDecks, TUNNEL_WALL_INSET } = await import('../src/world/bridgeDeck.ts');
const { withGround, setGround } = await import('../src/world/ground.ts');
const { TunnelStructures } = await import('../src/world/TunnelStructures.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
const ROAD_Y = 0.02;
const N = 64;
const ROAD_Z = 30;

function worldFixture(extra: Record<string, unknown> = {}) {
  return {
    surfaceAt: () => 'road',
    roadSpeedAt: () => 1,
    traffic: { getCars: () => [], setPlayer() {} },
    ...extra,
  } as any;
}

function undersideClearance(car: any, roadAt: (x: number, z: number) => number): number {
  const pitch = car.surfacePitch as number;
  const yaw = car.yaw as number;
  const fx = Math.cos(yaw), fz = -Math.sin(yaw);
  const origin = car.object.position.y as number;
  let worst = Infinity;
  for (const a of [-1, -0.5, 0, 0.5, 1]) {
    const along = a * car.halfLength;
    const y = origin + along * Math.sin(pitch);
    const x = car.x + fx * along * Math.cos(pitch);
    const z = car.z + fz * along * Math.cos(pitch);
    worst = Math.min(worst, y - roadAt(x, z));
  }
  return worst;
}

test('cars and motorcycles climb steep continuous uphill roads without stalling or sinking', () => {
  for (const grade of [0.6, 0.8, 1.0]) {
    for (const bike of [false, true]) {
      const groundY = (x: number) => ROAD_Y + Math.max(0, x - 4) * grade;
      const car = new CarTraveller(false);
      if (bike) { car['halfLength'] = 0.14; car['halfWidth'] = 0.057; }
      const world = worldFixture({ groundY });
      car.x = 2;
      car.z = 5.5;
      car.yaw = 0;
      car['settle'](world, 0, true);
      let minClear = Infinity;
      let minSpeed = Infinity;
      const slope = Math.atan(grade);
      for (let i = 0; i < 60 * 12; i++) {
        car.update(1 / 60, { ...idle, forward: true }, world);
        if (car.x > 5.5) {
          minClear = Math.min(minClear, undersideClearance(car, (x) => groundY(x)));
          if (i > 90) minSpeed = Math.min(minSpeed, Math.abs(car.v));
        }
      }
      const who = bike ? 'motorcycle' : 'car';
      assert.ok(car.x > 20, `${who} on grade ${grade} stalled at x=${car.x.toFixed(2)}`);
      assert.ok(car.v * 36 > 20, `${who} on grade ${grade} slowed to ${(car.v * 36).toFixed(1)} km/h`);
      assert.ok(minSpeed * 36 > 10, `${who} on grade ${grade} dropped to ${(minSpeed * 36).toFixed(1)} km/h`);
      assert.ok(Math.abs(car['surfacePitch'] - slope) < 0.08, `${who} on grade ${grade} pitch ${car['surfacePitch'].toFixed(3)} vs ${slope.toFixed(3)}`);
      assert.ok(car['kerb'] > -0.02, `${who} on grade ${grade} kerb sank to ${car['kerb'].toFixed(3)}`);
      assert.ok(minClear > -0.03, `${who} on grade ${grade} sank into the road by ${(-minClear).toFixed(3)}`);
      car.dispose();
    }
  }
});

function makeField(fn: (cx: number, cz: number) => number): HeightField {
  const corners = N + 1;
  const cornerY = new Float32Array(corners * corners);
  let min = Infinity;
  let max = -Infinity;
  for (let cz = 0; cz <= N; cz++) {
    for (let cx = 0; cx <= N; cx++) {
      const y = fn(cx, cz);
      cornerY[cz * corners + cx] = y;
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
  }
  const corner = (x: number, z: number) => cornerY[z * corners + x];
  const heightAt = (x: number, z: number) => {
    const cx = Math.max(0, Math.min(N, x));
    const cz = Math.max(0, Math.min(N, z));
    const x0 = Math.min(N - 1, Math.floor(cx));
    const z0 = Math.min(N - 1, Math.floor(cz));
    const fx = cx - x0;
    const fz = cz - z0;
    const nw = corner(x0, z0);
    const ne = corner(x0 + 1, z0);
    const sw = corner(x0, z0 + 1);
    if (fx + fz <= 1) return nw + (ne - nw) * fx + (sw - nw) * fz;
    const se = corner(x0 + 1, z0 + 1);
    return se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
  };
  const footprintRange = ({ x, z, w, d }: Footprint) => {
    let fMin = Infinity;
    let fMax = -Infinity;
    for (let cz = Math.floor(z); cz <= Math.ceil(z + d); cz++) {
      for (let cx = Math.floor(x); cx <= Math.ceil(x + w); cx++) {
        const y = corner(Math.max(0, Math.min(N, cx)), Math.max(0, Math.min(N, cz)));
        fMin = Math.min(fMin, y);
        fMax = Math.max(fMax, y);
      }
    }
    return { min: fMin, max: fMax };
  };
  return { scale: 0.1, cornerY, range: { min, max }, heightAt, footprintRange, padY: fp => footprintRange(fp).max };
}

function roadEW(x0: number, x1: number): PlacedBuilding[] {
  const buildings: PlacedBuilding[] = [];
  for (let x = x0; x < x1; x++) {
    buildings.push({ id: `r-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: ROAD_Z }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding);
  }
  return buildings;
}

test('cars climb a graded hillside road and a viaduct ramp without sinking', () => {
  const buildings = roadEW(6, 50);
  const base = makeField(cx => (cx <= 16 ? 0.4 : cx >= 42 ? 0.4 + 26 * 0.7 : 0.4 + (cx - 16) * 0.7));
  const isWater = () => false;
  const plan = analyzeRoadElevation(base, buildings, N, isWater);
  const graded = gradeCityTerrain(base, buildings, N, isWater, { preserveTerrain: plan.preserveTerrain })!;
  const deck = raiseBridgeDecks(graded, buildings, N, isWater)!;
  setGround(deck);
  try {
    const groundY = (x: number, z: number) => deck.heightAt(x, z) + ROAD_Y;
    for (const bike of [false, true]) {
      const car = new CarTraveller(false);
      if (bike) { car['halfLength'] = 0.14; car['halfWidth'] = 0.057; }
      const world = worldFixture({ groundY });
      car.x = 10;
      car.z = ROAD_Z + 0.5;
      car.yaw = 0;
      car['settle'](world, 0, true);
      let minClear = Infinity;
      for (let i = 0; i < 60 * 14; i++) {
        car.update(1 / 60, { ...idle, forward: true }, world);
        if (car.x > 20 && car.x < 38) {
          minClear = Math.min(minClear, undersideClearance(car, groundY));
          assert.ok(Math.abs(car.v) * 36 > 8, `${bike ? 'motorcycle' : 'car'} slowed to ${(car.v * 36).toFixed(1)} km/h at x=${car.x.toFixed(2)}`);
        }
      }
      assert.ok(car.x > 36, `${bike ? 'motorcycle' : 'car'} did not climb the hillside, x=${car.x.toFixed(2)} viaducts=${plan.viaductCells.size}`);
      assert.ok(minClear > -0.04, `sank into hillside road by ${(-minClear).toFixed(3)}`);
      car.dispose();
    }
  } finally {
    setGround(null);
  }
});

test('cars climb a sculpted steep hill', () => {
  const side = sculptSideCount(N, 2);
  const grid = new Float32Array(side * side);
  for (let iz = 0; iz < side; iz++) {
    for (let ix = 0; ix < side; ix++) {
      const x = ix / 2;
      grid[iz * side + ix] = Math.max(0, x - 12) * 0.75;
    }
  }
  const field = wrapHeightFieldWithSculptGrid(null, grid, N, 2);
  const groundY = (x: number, z: number) => field.heightAt(x, z) + ROAD_Y;
  for (const bike of [false, true]) {
    const car = new CarTraveller(false);
    if (bike) { car['halfLength'] = 0.14; car['halfWidth'] = 0.057; }
    const world = worldFixture({ groundY });
    car.x = 6;
    car.z = 20.5;
    car.yaw = 0;
    car['settle'](world, 0, true);
    let minClear = Infinity;
    for (let i = 0; i < 60 * 14; i++) {
      car.update(1 / 60, { ...idle, forward: true }, world);
      if (car.x > 16 && car.x < 40) minClear = Math.min(minClear, undersideClearance(car, groundY));
    }
    assert.ok(car.x > 30, `${bike ? 'motorcycle' : 'car'} stalled on sculpted hill at x=${car.x.toFixed(2)}`);
    assert.ok(car.v * 36 > 15, `${bike ? 'motorcycle' : 'car'} speed ${(car.v * 36).toFixed(1)} on sculpted hill`);
    assert.ok(minClear > -0.04, `sank into sculpted road by ${(-minClear).toFixed(3)}`);
    car.dispose();
  }
});

test('a motorcycle can ride through the hill tunnel and cannot ride out through its side', () => {
  const roads = roadEW(6, 50);
  const base = makeField(x => 0.3 + Math.max(0, 1.2 - 0.24 * Math.abs(x - 26)));
  const deck = raiseBridgeDecks(base, roads, N, () => false);
  assert.ok(isDeckGround(deck));
  assert.equal(deck.tunnelRuns?.length, 1);
  const run = deck.tunnelRuns![0];
  const structures = new TunnelStructures();
  structures.rebuild([run], base);
  const world = worldFixture({
    surfaceAt: (_x: number, z: number) => Math.floor(z) === ROAD_Z ? 'road' : 'ground',
    groundY: (x: number, z: number) => deck.heightAt(x, z) + ROAD_Y,
    obstacles: new ObstacleMap(N, structures.obstacles),
  });
  withGround(deck, () => {
    const bike = new CarTraveller(false);
    bike['halfLength'] = 0.14;
    bike['halfWidth'] = 0.057;
    bike.x = run.start - 1;
    bike.z = ROAD_Z + 0.5;
    bike.yaw = 0;
    bike['settle'](world, 0, true);
    for (let i = 0; i < 720 && bike.x <= run.start + run.length + 0.5; i++) {
      bike.update(1 / 60, { ...idle, forward: true }, world);
    }
    assert.ok(bike.x > run.start + run.length + 0.5, 'the motorcycle exits at the far portal');
    bike.dispose();

    const across = new CarTraveller(false);
    across['halfLength'] = 0.14;
    across['halfWidth'] = 0.057;
    across.x = run.start + run.length / 2;
    across.z = ROAD_Z + 0.5;
    across.yaw = -Math.PI / 2;
    across['settle'](world, 0, true);
    for (let i = 0; i < 120; i++) across.update(1 / 60, { ...idle, forward: true }, world);
    assert.ok(across.z > ROAD_Z + 0.6, 'the motorcycle reaches the side wall');
    assert.ok(across.z + across['halfLength'] <= ROAD_Z + 1 - TUNNEL_WALL_INSET + 1e-6, 'the side wall stops the motorcycle');
    assert.ok(Math.abs(across.v) < 0.05);
    across.dispose();
  });
  structures.dispose();
});

test('walls and steep ground ahead still stop a car', () => {
  const wall = worldFixture({
    groundY: () => ROAD_Y,
    obstacles: {
      hits: (x: number) => x >= 8,
      walkableTopAt: () => -Infinity,
    },
  });
  const car = new CarTraveller(false);
  car.x = 2;
  car.z = 5;
  car['settle'](wall, 0, true);
  for (let i = 0; i < 240; i++) car.update(1 / 60, { ...idle, forward: true }, wall);
  assert.ok(car.x < 8, `drove through a wall to x=${car.x.toFixed(2)}`);
  assert.ok(Math.abs(car.v) < 0.05);
  car.dispose();

  const steep = worldFixture({
    surfaceAt: (x: number) => x >= 6 ? 'steep' : 'road',
    groundY: (x: number) => ROAD_Y + Math.max(0, x - 3) * 0.8,
  });
  const blocked = new CarTraveller(false);
  blocked.x = 2;
  blocked.z = 5;
  blocked['settle'](steep, 0, true);
  for (let i = 0; i < 300; i++) blocked.update(1 / 60, { ...idle, forward: true }, steep);
  assert.ok(blocked.x < 6.2, `drove onto steep ground to x=${blocked.x.toFixed(2)}`);
  assert.ok(Math.abs(blocked.v) < 0.05, `kept ${(blocked.v * 36).toFixed(1)} km/h on steep ground`);
  blocked.dispose();
});
