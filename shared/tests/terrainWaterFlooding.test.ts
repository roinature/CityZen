import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CityRoom,
  DEFAULT_GRID_SIZE,
  SCULPT_SUBDIVISIONS,
  WATER_FLOOD_THRESHOLD,
  WATER_RECLAIM_THRESHOLD,
  applyCircleBrush,
  applySiteTerrain,
  applyTerrainSculpt,
  applyWaterFloodingToGrid,
  buildHeightField,
  computeWaterFlooding,
  createEmptyGrid,
  createSculptGrid,
  encodeSculptDeltas,
  getSite,
  sanitizeTerrainEdits,
  syncCityTerrainWater,
  terrainCell,
  type TerrainEdits,
} from '../dist/index.js';

function cellIdx(x: number, z: number, n = DEFAULT_GRID_SIZE): number {
  return z * n + x;
}

/** Set a tile's sculpt delta at all 9 sub-vertices covering [x..x+1, z..z+1]. */
function setTileDelta(lattice: Float32Array, x: number, z: number, delta: number, n = DEFAULT_GRID_SIZE, sub = SCULPT_SUBDIVISIONS): void {
  const side = n * sub + 1;
  for (let dz = 0; dz <= sub; dz++) {
    for (let dx = 0; dx <= sub; dx++) {
      const ix = x * sub + dx;
      const iz = z * sub + dz;
      lattice[iz * side + ix] = delta;
    }
  }
}

describe('Dynamic Connected Terrain Water Flooding & Damming', () => {
  it('floods a carved canal and connected inland basin from a natural water source, with monotonic BFS hop distances', () => {
    const grid = createEmptyGrid();
    // Natural sea along west edge (x = 0..2, z = 10..20)
    for (let z = 10; z <= 20; z++) {
      for (let x = 0; x <= 2; x++) grid[x][z].terrain = 'water';
    }

    const lattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    // Carve a narrow 1-tile-wide canal along z = 15 from x = 3..8
    for (let x = 3; x <= 8; x++) {
      setTileDelta(lattice, x, 15, -1.5);
    }
    // Carve a 3x3 inland lake basin at x = 9..11, z = 14..16
    for (let z = 14; z <= 16; z++) {
      for (let x = 9; x <= 11; x++) {
        setTileDelta(lattice, x, z, -2.0);
      }
    }

    const base = buildHeightField(undefined, undefined, { scale: 0 });
    const edits: TerrainEdits = { subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) };
    const field = applyTerrainSculpt(base, edits)!;

    const result = computeWaterFlooding({ grid, field });

    // Natural water source has hopDistance = 0
    assert.equal(result.waterMask[cellIdx(2, 15)], 1);
    assert.equal(result.hopDistance[cellIdx(2, 15)], 0);

    // Every canal tile floods with strictly increasing hop distances 1..6
    for (let x = 3; x <= 8; x++) {
      const idx = cellIdx(x, 15);
      assert.equal(result.waterMask[idx], 1, `canal tile (${x}, 15) should be flooded`);
      assert.equal(result.hopDistance[idx], x - 2, `canal tile (${x}, 15) hop should be ${x - 2}`);
    }

    // Connected inland 3x3 lake floods with hop distances >= 7
    for (let z = 14; z <= 16; z++) {
      for (let x = 9; x <= 11; x++) {
        const idx = cellIdx(x, z);
        assert.equal(result.waterMask[idx], 1, `lake tile (${x}, ${z}) should be flooded`);
        assert.ok(result.hopDistance[idx] >= 7, `lake tile (${x}, ${z}) hop should be >= 7, got ${result.hopDistance[idx]}`);
      }
    }
    assert.ok(result.maxHop >= 9);
    assert.equal(result.floodedCells.length, 6 + 9);

    // Unsculpted adjacent land remains dry
    assert.equal(result.waterMask[cellIdx(5, 14)], 0);
    assert.equal(result.hopDistance[cellIdx(5, 14)], -1);
  });

  it('keeps an isolated inland pit dry until a connecting channel is carved to water', () => {
    const grid = createEmptyGrid();
    for (let z = 10; z <= 20; z++) grid[2][z].terrain = 'water';

    const base = buildHeightField(undefined, undefined, { scale: 0 });
    const lattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);

    // Dig an isolated 3x3 pit far from water (x = 12..14, z = 14..16)
    for (let z = 14; z <= 16; z++) {
      for (let x = 12; x <= 14; x++) setTileDelta(lattice, x, z, -2.5);
    }

    const isolatedField = applyTerrainSculpt(base, { subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) })!;
    const isolated = computeWaterFlooding({ grid, field: isolatedField });

    assert.equal(isolated.floodedCells.length, 0, 'isolated pit must stay dry');
    for (let z = 14; z <= 16; z++) {
      for (let x = 12; x <= 14; x++) {
        assert.equal(isolated.waterMask[cellIdx(x, z)], 0);
        assert.equal(isolated.hopDistance[cellIdx(x, z)], -1);
      }
    }

    // Now carve a connecting channel from x = 3..11 along z = 15
    for (let x = 3; x <= 11; x++) setTileDelta(lattice, x, 15, -1.2);

    const breachedField = applyTerrainSculpt(base, { subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) })!;
    const breached = computeWaterFlooding({ grid, field: breachedField });

    // Both the channel (9 tiles) and the inland pit (9 tiles) flood!
    assert.equal(breached.floodedCells.length, 18);
    assert.equal(breached.waterMask[cellIdx(13, 15)], 1);
    assert.equal(breached.hopDistance[cellIdx(12, 15)], 10);
    assert.equal(breached.hopDistance[cellIdx(13, 15)], 11);
  });

  it('drains a cut-off inland basin when land is raised to dam the channel, while keeping the connected side flooded', () => {
    const room = new CityRoom('test-dam', 'Dam Test', 'owner-1');
    for (let z = 12; z <= 18; z++) room.state.grid[2][z].terrain = 'water';

    const lattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    // Canal x = 3..8, z = 15 + basin x = 9..11, z = 14..16
    for (let x = 3; x <= 8; x++) setTileDelta(lattice, x, 15, -1.5);
    for (let z = 14; z <= 16; z++) {
      for (let x = 9; x <= 11; x++) setTileDelta(lattice, x, z, -2.0);
    }

    // Commit flooded canal + basin
    const res1 = room.setTerrainEdits({ subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) });
    assert.equal(res1.success, true);
    assert.equal(res1.waterChanged, true);
    assert.equal(room.state.grid[4][15].terrain, 'water');
    assert.equal(room.state.grid[10][15].terrain, 'water');
    assert.equal(room.state.terrainEdits?.floodedCells?.length, 15);

    // Raise a dam at x = 6, z = 15 above water level!
    setTileDelta(lattice, 6, 15, 0.8);
    const res2 = room.setTerrainEdits({ subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) });
    assert.equal(res2.success, true);
    assert.equal(res2.waterChanged, true);

    // Upstream side (x = 3..5) remains flooded
    for (let x = 3; x <= 5; x++) {
      assert.equal(room.state.grid[x][15].terrain, 'water', `connected tile (${x}, 15) should stay flooded`);
    }
    // Dam itself (x = 6) and downstream cut-off canal + basin (x = 7..11) drain back to dry land!
    assert.equal(room.state.grid[6][15].terrain, undefined);
    assert.equal(room.state.grid[7][15].terrain, undefined);
    assert.equal(room.state.grid[8][15].terrain, undefined);
    for (let z = 14; z <= 16; z++) {
      for (let x = 9; x <= 11; x++) {
        assert.equal(room.state.grid[x][z].terrain, undefined, `cut-off basin tile (${x}, ${z}) must drain`);
      }
    }
    assert.equal(room.state.terrainEdits?.floodedCells?.length, 3);
  });

  it('reclaims raised natural water tiles and does not seed flood-fill from reclaimed water', () => {
    const room = new CityRoom('test-reclaim', 'Reclaim Test', 'owner-1');
    room.state.grid[5][5].terrain = 'water';

    const lattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    // Raise natural water tile (5, 5) above WATER_RECLAIM_THRESHOLD and lower neighbor (6, 5)
    setTileDelta(lattice, 5, 5, WATER_RECLAIM_THRESHOLD + 0.5);
    setTileDelta(lattice, 6, 5, WATER_FLOOD_THRESHOLD - 1.0);

    const res = room.setTerrainEdits({ subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) });
    assert.equal(res.success, true);
    assert.equal(room.state.grid[5][5].terrain, undefined, 'raised natural water tile should become dry land');
    assert.equal(room.state.grid[6][5].terrain, undefined, 'raised natural water must not seed neighbor');
    assert.deepEqual(room.state.terrainEdits?.reclaimedCells, [cellIdx(5, 5)]);

    // Resetting terrain edits restores the natural water tile cleanly!
    const reset = room.setTerrainEdits(undefined);
    assert.equal(reset.success, true);
    assert.equal(room.state.grid[5][5].terrain, 'water', 'reset must restore original natural water');
    assert.equal(room.state.grid[6][5].terrain, undefined);
  });

  it('protects tiles occupied by buildings from flooding', () => {
    const grid = createEmptyGrid();
    grid[2][10].terrain = 'water';
    grid[3][10].buildingId = 'house-1';

    const lattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    setTileDelta(lattice, 3, 10, -2.0);
    setTileDelta(lattice, 4, 10, -2.0);

    const base = buildHeightField(undefined, undefined, { scale: 0 });
    const field = applyTerrainSculpt(base, { subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) })!;
    const result = computeWaterFlooding({ grid, field });

    assert.equal(result.waterMask[cellIdx(3, 10)], 0, 'occupied building tile must not flood');
    assert.equal(result.waterMask[cellIdx(4, 10)], 0, 'water should not pass through blocked building tile');
  });

  it('works with circular brush strokes on a real coastal site and restores original terrain on undo/reset', () => {
    const siteId = 'tel-aviv-coast';
    const site = getSite(siteId);
    assert.ok(site && site.coast, 'expected tel-aviv-coast to be a coastal site');

    const room = new CityRoom('test-coast', 'Coastal City', 'owner-1', 'Owner', undefined, siteId);
    // Find a natural coastal land cell directly adjacent to natural water
    let shoreLand: { x: number; z: number } | null = null;
    for (let z = 4; z < DEFAULT_GRID_SIZE - 4 && !shoreLand; z++) {
      for (let x = 4; x < DEFAULT_GRID_SIZE - 4 && !shoreLand; x++) {
        if (room.state.grid[x][z].terrain !== 'water' && room.state.grid[x][z].buildingId === null) {
          const touchesWater =
            room.state.grid[x - 1]?.[z]?.terrain === 'water'
            || room.state.grid[x + 1]?.[z]?.terrain === 'water'
            || room.state.grid[x]?.[z - 1]?.terrain === 'water'
            || room.state.grid[x]?.[z + 1]?.terrain === 'water';
          if (touchesWater) shoreLand = { x, z };
        }
      }
    }
    assert.ok(shoreLand, 'should find a coastal land tile adjacent to natural water');
    const origTerrain = room.state.grid[shoreLand.x][shoreLand.z].terrain;

    const lattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    applyCircleBrush(lattice, {
      x: shoreLand.x + 0.5,
      z: shoreLand.z + 0.5,
      radius: 2.5,
      mode: 'lower',
      strength: 5.0,
      dt: 1.0,
    });
    const edits: TerrainEdits = { subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) };

    const res = room.setTerrainEdits(edits);
    assert.equal(res.success, true);
    assert.equal(room.state.grid[shoreLand.x][shoreLand.z].terrain, 'water', 'lowered shore tile should flood');
    assert.ok((room.state.terrainEdits?.floodedCells?.length ?? 0) >= 1);

    // JSON round-trip sanitization preserves floodedCells
    const roundTripped = sanitizeTerrainEdits(JSON.parse(JSON.stringify(room.state.terrainEdits)));
    assert.deepEqual(roundTripped?.floodedCells, room.state.terrainEdits?.floodedCells);

    // Undo / Reset restores exact original terrain (including steep if applicable)
    const resetRes = room.setTerrainEdits(undefined);
    assert.equal(resetRes.success, true);
    assert.equal(room.state.grid[shoreLand.x][shoreLand.z].terrain, origTerrain);
    const naturalSteep = terrainCell(site.id, shoreLand.x, shoreLand.z).steep;
    assert.equal(room.state.grid[shoreLand.x][shoreLand.z].terrain, naturalSteep ? 'steep' : undefined);
  });
});
