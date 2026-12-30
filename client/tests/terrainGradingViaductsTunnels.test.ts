import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Raycaster, Vector3 } from 'three';
import {
  BuildingType,
  buildingFootprint,
  createEmptyGrid,
  type Footprint,
  type HeightField,
  type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { gradeCityTerrain } = await import('../src/world/terrainGrading.ts');
const {
  DECK_HEIGHT,
  TUNNEL_CLEARANCE,
  TUNNEL_RISE_THRESHOLD,
  VIADUCT_DROP_THRESHOLD,
  analyzeRoadElevation,
  isDeckGround,
  raiseBridgeDecks,
  tunnelFloorAt,
} = await import('../src/world/bridgeDeck.ts');
const { BridgeStructures } = await import('../src/world/BridgeStructures.ts');
const { TunnelStructures } = await import('../src/world/TunnelStructures.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { withGround } = await import('../src/world/ground.ts');

/** Builds a synthetic HeightField over a gridSize x gridSize tile from a corner function. */
function makeField(gridSize: number, fn: (cx: number, cz: number) => number, scale = 0.1): HeightField {
  const corners = gridSize + 1;
  const cornerY = new Float32Array(corners * corners);
  let min = Infinity;
  let max = -Infinity;
  for (let cz = 0; cz <= gridSize; cz++) {
    for (let cx = 0; cx <= gridSize; cx++) {
      const y = fn(cx, cz);
      cornerY[cz * corners + cx] = y;
      if (y < min) min = y;
      if (y > max) max = y;
    }
  }
  const corner = (x: number, z: number) => cornerY[z * corners + x];
  const heightAt = (x: number, z: number) => {
    const cx = Math.max(0, Math.min(gridSize, x));
    const cz = Math.max(0, Math.min(gridSize, z));
    const x0 = Math.min(gridSize - 1, Math.floor(cx));
    const z0 = Math.min(gridSize - 1, Math.floor(cz));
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
    const x0 = Math.max(0, Math.min(gridSize, Math.floor(x)));
    const z0 = Math.max(0, Math.min(gridSize, Math.floor(z)));
    const x1 = Math.max(x0, Math.min(gridSize, Math.ceil(x + w)));
    const z1 = Math.max(z0, Math.min(gridSize, Math.ceil(z + d)));
    let fMin = Infinity;
    let fMax = -Infinity;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const y = corner(cx, cz);
        if (y < fMin) fMin = y;
        if (y > fMax) fMax = y;
      }
    }
    return { min: fMin, max: fMax };
  };
  return {
    scale,
    cornerY,
    range: { min, max },
    heightAt,
    footprintRange,
    padY: fp => footprintRange(fp).max,
  };
}

test('auto-leveling smooths small terrain undulations under roads and buildings while keeping water and far terrain untouched', () => {
  const n = 64;
  // Gentle rolling bumps (±0.18 world units) across the map.
  const base = makeField(n, (cx, cz) => 0.4 + 0.16 * Math.sin(cx * 0.7) * Math.cos(cz * 0.6) + 0.08 * Math.sin(cz * 1.1));
  const buildings: PlacedBuilding[] = [];
  // Street along z = 20, x = 15..29
  for (let x = 15; x < 30; x++) {
    buildings.push({ id: `r-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 20 }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding);
  }
  // Multi-cell civic building adjacent to the street at (20, 21)
  const station = { id: 'station', type: BuildingType.FIRE_STATION, position: { x: 20, z: 21 }, ownerId: 'p1' } as PlacedBuilding;
  buildings.push(station);

  // Water strip at x = 5..8
  const isWater = (x: number, _z: number) => x >= 5 && x <= 8;
  const graded = gradeCityTerrain(base, buildings, n, isWater);
  assert.ok(graded);

  // 1. Building footprint relief is significantly reduced.
  const fp = buildingFootprint(station);
  const rawRange = base.footprintRange(fp);
  const gradedRange = graded.footprintRange(fp);
  assert.ok(rawRange.max - rawRange.min > 0.1, 'test terrain has non-trivial relief');
  assert.ok(
    gradedRange.max - gradedRange.min < (rawRange.max - rawRange.min) * 0.35,
    `building relief should shrink sharply: raw=${rawRange.max - rawRange.min}, graded=${gradedRange.max - gradedRange.min}`,
  );

  // 2. Transverse cross-slope across the street is reduced.
  let rawCrossSum = 0;
  let gradedCrossSum = 0;
  for (let x = 17; x < 28; x++) {
    rawCrossSum += Math.abs(base.heightAt(x + 0.5, 20) - base.heightAt(x + 0.5, 21));
    gradedCrossSum += Math.abs(graded.heightAt(x + 0.5, 20) - graded.heightAt(x + 0.5, 21));
  }
  assert.ok(gradedCrossSum < rawCrossSum * 0.5, `cross-slope should drop: raw=${rawCrossSum}, graded=${gradedCrossSum}`);

  // 3. Water cells, tile borders, and far-away terrain are completely untouched.
  assert.equal(graded.heightAt(6, 20), base.heightAt(6, 20));
  assert.equal(graded.heightAt(0, 20), base.heightAt(0, 20));
  assert.equal(graded.heightAt(50, 50), base.heightAt(50, 50));
});

test('deep valley dip triggers a land viaduct while gentle dip stays graded on terrain', () => {
  const n = 64;
  // Deep valley at x = 22..29 (drop = 0.85 > VIADUCT_DROP_THRESHOLD) and gentle dip at x = 40..44 (drop = 0.20 < threshold)
  const base = makeField(n, (cx) => {
    if (cx >= 22 && cx <= 29) {
      const t = Math.sin(((cx - 21) / 9) * Math.PI);
      return 1.2 - 0.85 * t;
    }
    if (cx >= 40 && cx <= 44) {
      const t = Math.sin(((cx - 39) / 6) * Math.PI);
      return 1.2 - 0.20 * t;
    }
    return 1.2;
  });

  const buildings: PlacedBuilding[] = [];
  for (let x = 14; x < 50; x++) {
    buildings.push({ id: `road-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 30 }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding);
  }
  const isWater = () => false;

  const plan = analyzeRoadElevation(base, buildings, n, isWater);
  assert.ok(plan.viaductCells.has('25,30'), 'deep valley center should be marked as viaduct');
  assert.ok(!plan.viaductCells.has('42,30'), 'gentle dip should NOT trigger a viaduct');

  const graded = gradeCityTerrain(base, buildings, n, isWater, { preserveTerrain: plan.preserveTerrain });
  assert.ok(graded);
  // Valley floor under viaduct is preserved so the viaduct visibly spans it.
  assert.ok(Math.abs(graded.heightAt(25.5, 30.5) - base.heightAt(25.5, 30.5)) < 1e-5);

  const deck = raiseBridgeDecks(graded, buildings, n, isWater);
  assert.ok(isDeckGround(deck));
  assert.ok(deck.isViaductCell?.(25, 30), 'deck marks deep valley cell as viaduct');
  assert.ok(!deck.isViaductCell?.(42, 30), 'gentle dip is not a viaduct');
  // Deck stands high across the valley while valley floor stays below.
  assert.ok(deck.liftAt(25.5, 30.5) > VIADUCT_DROP_THRESHOLD, `expected lift > threshold, got ${deck.liftAt(25.5, 30.5)}`);
  assert.ok(Math.abs(deck.heightAt(25.5, 30.5) - 1.2) < 0.08, `deck should span smoothly near 1.2, got ${deck.heightAt(25.5, 30.5)}`);

  // BridgeStructures builds 3D piers & girders for the land viaduct.
  withGround(deck, () => {
    const bridges = new BridgeStructures();
    bridges.rebuild(buildings, n, Object.values(CITY_STYLES)[0], isWater);
    assert.ok(bridges.group.children.length > 0, 'BridgeStructures should render viaduct piers/deck');
  });
});

test('tall hill ridge triggers a hill tunnel with low road grade, intact hillside overhead, and portals', () => {
  const n = 64;
  // Tall hill ridge at x = 22..30 (peak rise = 1.10 > TUNNEL_RISE_THRESHOLD), flat approaches at y = 0.2
  const base = makeField(n, (cx) => {
    if (cx >= 22 && cx <= 30) {
      const t = Math.sin(((cx - 21) / 10) * Math.PI);
      return 0.2 + 1.10 * t;
    }
    return 0.2;
  });

  const buildings: PlacedBuilding[] = [];
  for (let x = 14; x < 40; x++) {
    buildings.push({ id: `road-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 25 }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding);
  }
  const isWater = () => false;

  const plan = analyzeRoadElevation(base, buildings, n, isWater);
  assert.ok(plan.tunnelCells.has('26,25'), 'tall hill peak should be classified as a tunnel');

  const graded = gradeCityTerrain(base, buildings, n, isWater, { preserveTerrain: plan.preserveTerrain });
  assert.ok(graded);
  // Hilltop terrain stays high above the tunnel.
  assert.ok(graded.heightAt(26.5, 25.5) > 0.2 + TUNNEL_RISE_THRESHOLD, 'hilltop should remain intact');

  const deck = raiseBridgeDecks(graded, buildings, n, isWater);
  assert.ok(isDeckGround(deck));
  assert.ok(deck.isTunnel?.(26.5, 25.5), 'center of hill should be inside tunnel');
  assert.ok(!deck.isTunnel?.(16.5, 25.5), 'flat approach outside hill should not be tunnel');

  // Road runs smoothly through the hill at the low approach elevation (~0.2), while base terrain stays high (~1.3).
  const roadY = deck.heightAt(26.5, 25.5);
  const hillY = deck.base!.heightAt(26.5, 25.5);
  assert.ok(Math.abs(roadY - 0.2) < 0.06, `tunnel road floor should stay near 0.2, got ${roadY}`);
  assert.ok(hillY - roadY > 0.9, `hillside overhead should stay well above tunnel floor (hill=${hillY}, road=${roadY})`);

  // Tunnel ceiling is floor + TUNNEL_CLEARANCE.
  const ceil = deck.tunnelCeilingAt?.(26.5, 25.5);
  assert.ok(ceil !== null && ceil !== undefined);
  assert.ok(Math.abs(ceil - (roadY + TUNNEL_CLEARANCE)) < 1e-4);

  // TunnelRuns and portal cutouts are populated properly (deep hilltop is NOT cut out).
  assert.ok((deck.tunnelRuns?.length ?? 0) === 1);
  const run = deck.tunnelRuns![0];
  assert.equal(run.alongX, true);
  assert.ok(run.length >= 5);
  assert.ok(deck.tunnelCutouts?.has(`${run.start},25`), 'entry portal cell should be cut open');
  assert.ok(deck.tunnelCutouts?.has(`${run.start + run.length - 1},25`), 'exit portal cell should be cut open');
  assert.ok(!deck.tunnelCutouts?.has('26,25'), 'deep hilltop over tunnel interior should stay intact');

  // TunnelStructures builds 3D portals, vaulted barrel, and ceiling lights.
  const tunnels = new TunnelStructures();
  tunnels.rebuild(deck.tunnelRuns!, deck.base);
  assert.ok(tunnels.group.children.length === 1, 'TunnelStructures should build mesh group for the tunnel run');
});

for (const alongX of [true, false]) {
  const orientation = alongX ? 'EW' : 'NS';
  test(`a sculpted ${orientation} avenue uses one open bore with a planar floor and solid sides`, () => {
    const n = 64;
    const toPoint = (along: number, across: number): [number, number] => alongX ? [along, across] : [across, along];
    const natural = makeField(n, (x, z) => {
      const [along, across] = toPoint(x, z);
      const ridge = Math.max(0, 1 - Math.abs(along - 26) / 5);
      return 0.15 + along * 0.025 + (1.3 + (across - 25) * 0.12) * ridge;
    });
    const base: HeightField = {
      ...natural,
      heightAt(x, z) {
        const [along, across] = toPoint(x, z);
        // A half-cell dip along the carriageway edge, between terrain corners.
        const dip = Math.max(0, 1 - 2 * Math.abs(along - 25.5))
          * Math.max(0, 1 - 2 * Math.abs(across - 25));
        return natural.heightAt(x, z) - 0.85 * dip;
      },
    };
    const roads = Array.from({ length: 26 }, (_, i): PlacedBuilding => {
      const [x, z] = toPoint(i + 14, 25);
      return { id: `avenue-${i}`, type: BuildingType.ROAD_AVENUE, position: { x, z }, orientation, ownerId: 'p1' };
    });
    const deck = raiseBridgeDecks(base, roads, n, () => false);
    assert.ok(isDeckGround(deck));
    assert.equal(deck.tunnelRuns?.length, 1);
    const run = deck.tunnelRuns![0];
    assert.equal(run.alongX, alongX);
    assert.equal(run.width, 2);
    assert.ok(run.endY > run.startY);
    assert.ok(deck.tunnelCutouts?.has(toPoint(25, 25).join(',')));
    assert.ok(!deck.tunnelCutouts?.has(toPoint(26, 26).join(',')));

    for (const along of [run.start, 25.5, 26.25, run.start + run.length]) {
      const floor = tunnelFloorAt(run, along);
      for (const across of [25, 25.1, 25.75, 26.4, 27]) {
        const coords = toPoint(along, across);
        assert.ok(Math.abs(deck.heightAt(...coords) - floor) < 1e-6);
        if (along === run.start || along === run.start + run.length) {
          assert.ok(Math.abs(base.heightAt(...coords) + deck.tunnelApproachLiftAt!(...coords) - floor) < 1e-6);
        }
      }
    }

    const structures = new TunnelStructures();
    structures.rebuild([run], base);
    structures.group.updateMatrixWorld(true);
    const direction = alongX ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
    const grade = (run.endY - run.startY) / run.length;
    direction.y = grade;
    direction.normalize();
    for (const across of [25.25, 26, 26.75]) {
      const [x, z] = toPoint(run.start - 0.2, across);
      const entry = new Vector3(x, run.startY - 0.2 * grade + 0.15, z);
      const through = new Raycaster(entry, direction, 0, run.length + 0.5);
      assert.deepEqual(through.intersectObject(structures.group, true), [], 'both portals leave the road open');
    }

    const obstacles = new ObstacleMap(n, structures.obstacles);
    for (const along of [run.start + 0.04, 25.5, run.start + run.length - 0.04]) {
      const floor = tunnelFloorAt(run, along);
      const [x, z] = toPoint(along, 26);
      assert.equal(obstacles.hits(x, z, 0.03, floor + 0.08, floor + 0.2), false);
      for (const side of [-1, 1]) {
        const [dx, dz] = toPoint(0, side);
        const across = new Raycaster(new Vector3(x, floor + 0.15, z), new Vector3(dx, 0, dz), 0, 1);
        assert.ok(across.intersectObject(structures.group, true).length, 'visible wall runs to the portal');
        const wall = toPoint(along, 26 + side * 0.95);
        assert.ok(obstacles.hits(...wall, 0, floor + 0.08, floor + 0.2), 'vehicle contact hits both walls');
        assert.ok(obstacles.hits(...wall, 0.03, floor + 0.08, floor + 0.2), 'walker contact hits both walls');
      }
    }
    structures.dispose();
  });
}

test('existing water bridges and flat cities remain unaffected', () => {
  const grid = createEmptyGrid();
  const buildings: PlacedBuilding[] = [];
  for (let x = 10; x < 30; x++) {
    buildings.push({ id: `r-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 30 }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding);
  }
  const noWater = () => false;
  // Flat town without water bridges keeps null ground.
  assert.equal(gradeCityTerrain(null, buildings, grid.length, noWater), null);
  assert.equal(raiseBridgeDecks(null, buildings, grid.length, noWater), null);

  // Water bridge on flat terrain still stands at DECK_HEIGHT.
  const riverWater = (x: number) => x >= 18 && x <= 22;
  const deck = raiseBridgeDecks(null, buildings, grid.length, riverWater);
  assert.ok(isDeckGround(deck));
  assert.ok(Math.abs(deck.heightAt(20.5, 30.5) - DECK_HEIGHT) < 1e-6);
  assert.equal(deck.isTunnel?.(20.5, 30.5), false);
});

test('moderate rolling dip stays on graded sloped terrain instead of creating a viaduct', () => {
  const n = 64;
  // Moderate dip (drop = 0.50 over 12 cells, max natural slope ~0.12 < MAX_GROUND_ROAD_GRADE).
  const base = makeField(n, (cx) => {
    if (cx >= 20 && cx <= 32) {
      const t = Math.sin(((cx - 20) / 12) * Math.PI);
      return 1.0 - 0.50 * t;
    }
    return 1.0;
  });
  const buildings: PlacedBuilding[] = [];
  for (let x = 14; x < 40; x++) {
    buildings.push({ id: `r-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 30 }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding);
  }
  const plan = analyzeRoadElevation(base, buildings, n, () => false);
  assert.equal(plan.viaductCells.size, 0, 'gentle rolling dip should stay on sloped terrain');
});

test('player-elevated roads stand on viaduct piers and ramp smoothly onto connected ground roads', () => {
  const n = 64;
  const base = makeField(n, () => 0.4);
  const buildings: PlacedBuilding[] = [];
  // Ground approaches on x=10..15 and x=24..29, elevated tier +2 on x=16..23, plus a perpendicular ground street at x=20, z=31..38.
  for (let x = 10; x < 30; x++) {
    const elevation = x >= 16 && x <= 23 ? 2 : 0;
    buildings.push({
      id: `r-${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 30 }, orientation: 'EW',
      ...(elevation ? { elevation } : {}),
    } as PlacedBuilding);
  }
  for (let z = 31; z < 39; z++) {
    buildings.push({
      id: `side-${z}`, type: BuildingType.ROAD_STREET, position: { x: 20, z }, orientation: 'NS',
    } as PlacedBuilding);
  }

  const deck = raiseBridgeDecks(base, buildings, n, () => false);
  assert.ok(isDeckGround(deck));
  assert.ok(deck.isViaductCell?.(20, 30), 'player-elevated cell should be marked as viaduct');
  assert.ok(deck.liftAt(20.5, 30.5) > 0.65, `expected tier +2 lift ~0.72, got ${deck.liftAt(20.5, 30.5)}`);

  // Approach ramp on x=11..15 and side street on z=31..36 should climb gradually (no steep 1-cell cliff).
  for (let x = 11; x <= 15; x++) {
    const step = Math.abs(deck.heightAt(x + 1, 30.5) - deck.heightAt(x, 30.5));
    assert.ok(step < 0.22, `approach ramp step at x=${x} too steep: ${step.toFixed(3)}`);
  }
  for (let z = 31; z <= 36; z++) {
    const step = Math.abs(deck.heightAt(20.5, z + 1) - deck.heightAt(20.5, z));
    assert.ok(step < 0.22, `side-street ramp step at z=${z} too steep: ${step.toFixed(3)}`);
  }
  // Far end of side street returns smoothly to ground level.
  assert.ok(deck.liftAt(20.5, 38.5) < 0.01, `expected far side street at ground, got ${deck.liftAt(20.5, 38.5)}`);
});
