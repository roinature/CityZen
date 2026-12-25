import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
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
} = await import('../src/world/bridgeDeck.ts');
const { BridgeStructures } = await import('../src/world/BridgeStructures.ts');
const { TunnelStructures } = await import('../src/world/TunnelStructures.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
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
