import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  CityRoom,
  DEFAULT_GRID_SIZE,
  SCULPT_SUBDIVISIONS,
  TERRAIN_WATER_LEVEL,
  applyCircleBrush,
  applyTerrainSculpt,
  buildHeightField,
  clearTreesInCircle,
  createEmptyGrid,
  createSculptGrid,
  encodeSculptDeltas,
  isNativeTreeCleared,
  isTreeBlockedAt,
  plantTreesInCircle,
  sampleSculptGrid,
  sanitizeTerrainEdits,
  type TerrainEdits,
} from '@cityzen/shared';
import { gradeCityTerrain } from '../src/world/terrainGrading.ts';

function makeSeededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

describe('Terrain & Tree Editor', () => {
  it('raises and deepens continuously at fractional (x, z) with smooth radial falloff across brush sizes', () => {
    const gridSmall = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    const gridLarge = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);

    // Fractional non-tile-snapped center
    const cx = 24.25;
    const cz = 31.75;

    assert.equal(applyCircleBrush(gridSmall, { x: cx, z: cz, radius: 2.0, mode: 'raise', strength: 2.0, dt: 1 }), true);
    assert.equal(applyCircleBrush(gridLarge, { x: cx, z: cz, radius: 6.5, mode: 'raise', strength: 2.0, dt: 1 }), true);

    const centerSmall = sampleSculptGrid(gridSmall, cx, cz);
    const midSmall = sampleSculptGrid(gridSmall, cx + 1.0, cz);
    const outsideSmall = sampleSculptGrid(gridSmall, cx + 2.5, cz);

    assert.ok(centerSmall > 1.7, `expected raised center > 1.7, got ${centerSmall}`);
    assert.ok(midSmall > 0.4 && midSmall < centerSmall, `expected smooth radial falloff: center=${centerSmall}, mid=${midSmall}`);
    assert.equal(outsideSmall, 0, 'points outside small brush radius should remain unaffected');

    // Large brush reaches further than small brush
    const at4Small = sampleSculptGrid(gridSmall, cx + 4.0, cz);
    const at4Large = sampleSculptGrid(gridLarge, cx + 4.0, cz);
    assert.equal(at4Small, 0);
    assert.ok(at4Large > 0.3, `large brush should raise point 4 cells away, got ${at4Large}`);

    // Deepen / lower at a different fractional center
    assert.equal(applyCircleBrush(gridSmall, { x: 40.75, z: 18.25, radius: 3.5, mode: 'lower', strength: 1.8, dt: 1 }), true);
    const basinCenter = sampleSculptGrid(gridSmall, 40.75, 18.25);
    const basinEdge = sampleSculptGrid(gridSmall, 40.75 + 4.0, 18.25);
    assert.ok(basinCenter < -1.5, `expected lowered basin < -1.5, got ${basinCenter}`);
    assert.equal(basinEdge, 0);

    // Smooth mode softens sharp peak toward neighborhood
    const peakBefore = sampleSculptGrid(gridSmall, cx, cz);
    assert.equal(applyCircleBrush(gridSmall, { x: cx, z: cz, radius: 2.5, mode: 'smooth', strength: 1.0, dt: 0.8 }), true);
    const peakAfter = sampleSculptGrid(gridSmall, cx, cz);
    assert.ok(peakAfter < peakBefore, `smooth should reduce sharp peak: before=${peakBefore}, after=${peakAfter}`);
  });

  it('flows sculpted deltas through HeightField.heightAt(x, z), footprintRange, serialization round-trip, and CityRoom', () => {
    const base = buildHeightField(undefined, undefined, { scale: 0 });
    const lattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    applyCircleBrush(lattice, { x: 30.5, z: 22.5, radius: 4.5, mode: 'raise', strength: 3.0, dt: 1 });

    const deltas = encodeSculptDeltas(lattice);
    assert.ok(deltas.length >= 2, 'encoded deltas should be non-empty');

    const edits: TerrainEdits = { subdivisions: SCULPT_SUBDIVISIONS, deltas };
    const sanitized = sanitizeTerrainEdits(JSON.parse(JSON.stringify(edits)));
    assert.ok(sanitized?.deltas && sanitized.deltas.length === deltas.length);

    const sculpted = applyTerrainSculpt(base, sanitized);
    assert.ok(sculpted);
    assert.ok(sculpted.scale > 0, 'sculpted flat city should expose non-zero scale for ray marching');

    const peakY = sculpted.heightAt(30.5, 22.5);
    const halfStepY = sculpted.heightAt(31.25, 22.5);
    const farY = sculpted.heightAt(5, 5);
    assert.ok(peakY > 2.8, `expected peakY > 2.8, got ${peakY}`);
    assert.ok(halfStepY > 2.0 && halfStepY < peakY, `expected sub-tile bilinear height between peak and edge, got ${halfStepY}`);
    assert.equal(farY, 0);

    const fp = sculpted.footprintRange({ x: 30, z: 22, w: 2, d: 2 });
    assert.ok(fp.max >= peakY - 0.05 && fp.min > 0);
    assert.equal(sculpted.padY({ x: 30, z: 22, w: 2, d: 2 }), fp.max);

    // CityRoom persistence round-trip
    const room = new CityRoom('test-sculpt', 'Sculpt City', 'owner-1');
    const res = room.setTerrainEdits(sanitized);
    assert.equal(res.success, true);
    assert.deepEqual(room.state.terrainEdits?.deltas, sanitized?.deltas);

    // Preserves sub-tile sculpted curvature through gradeCityTerrain
    const graded = gradeCityTerrain(
      sculpted,
      [{ id: 'r1', type: BuildingType.ROAD_STREET, position: { x: 10, z: 10 }, ownerId: 'owner-1', placedAt: 0 }],
      DEFAULT_GRID_SIZE,
      () => false,
    );
    assert.ok(graded);
    assert.ok(Math.abs(graded.heightAt(30.5, 22.5) - peakY) < 1e-4, 'distant sculpted hill should remain exact after grading');
  });

  it('plants trees continuously with spacing & obstacle checks, clears native & editor trees, and re-grounds on sculpt changes', () => {
    const grid = createEmptyGrid();
    // Mark a water patch and a building/road cell inside our brush test area
    grid[20][20].terrain = 'water';
    grid[21][20].buildingId = 'road-1';

    const lattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    applyCircleBrush(lattice, { x: 22.5, z: 22.5, radius: 5.0, mode: 'raise', strength: 2.5, dt: 1 });
    const base = buildHeightField(undefined, undefined, { scale: 0 });
    const hillField = applyTerrainSculpt(base, { subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(lattice) })!;

    const nativeTrees = [
      { x: 22.2, z: 22.3 },
      { x: 35.0, z: 35.0 },
    ];

    const planted = plantTreesInCircle(undefined, {
      x: 21.5,
      z: 21.5,
      radius: 3.5,
      count: 25,
      minSpacing: 0.6,
      grid,
      heightAt: (x, z) => hillField.heightAt(x, z),
      existingNativeTrees: nativeTrees,
      random: makeSeededRandom(42),
    });

    assert.ok(planted.added > 5, `expected multiple trees planted, got ${planted.added}`);
    const trees = planted.edits.trees ?? [];
    assert.equal(trees.length, planted.added);

    // Verify no tree was planted on water or road, and all respect minSpacing against each other and nativeTrees
    for (let i = 0; i < trees.length; i++) {
      const a = trees[i];
      assert.equal(isTreeBlockedAt(grid, a.x, a.z, (x, z) => hillField.heightAt(x, z)), false);
      assert.ok(!(Math.floor(a.x) === 20 && Math.floor(a.z) === 20), 'must skip water cell');
      assert.ok(!(Math.floor(a.x) === 21 && Math.floor(a.z) === 20), 'must skip road/building cell');
      for (let j = i + 1; j < trees.length; j++) {
        const b = trees[j];
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.59, 'planted trees must respect minSpacing');
      }
      for (const nat of nativeTrees) {
        assert.ok(Math.hypot(a.x - nat.x, a.z - nat.z) >= 0.59, 'planted trees must respect native tree spacing');
      }
      // Tree sits on the raised hill height (non-zero)
      assert.ok(hillField.heightAt(a.x, a.z) > 0, 'planted tree should be grounded on raised hill');
    }

    // Clear trees in a circle covering nativeTrees[0] and part of the planted grove, leaving nativeTrees[1] intact
    const cleared = clearTreesInCircle(planted.edits, { x: 22.0, z: 22.0, radius: 2.2 });
    assert.ok(cleared.removedEditorTrees > 0, 'clear brush should remove editor-planted trees inside circle');
    assert.equal(isNativeTreeCleared(cleared.edits.clearedTreeZones, nativeTrees[0].x, nativeTrees[0].z), true);
    assert.equal(isNativeTreeCleared(cleared.edits.clearedTreeZones, nativeTrees[1].x, nativeTrees[1].z), false);

    // Deepening terrain below TERRAIN_WATER_LEVEL blocks/submerges trees there
    const deepLattice = createSculptGrid(undefined, DEFAULT_GRID_SIZE, SCULPT_SUBDIVISIONS);
    applyCircleBrush(deepLattice, { x: 45.5, z: 45.5, radius: 3.0, mode: 'lower', strength: 2.0, dt: 1 });
    const deepField = applyTerrainSculpt(base, { subdivisions: SCULPT_SUBDIVISIONS, deltas: encodeSculptDeltas(deepLattice) })!;
    assert.ok(deepField.heightAt(45.5, 45.5) < TERRAIN_WATER_LEVEL);
    assert.equal(isTreeBlockedAt(grid, 45.5, 45.5, (x, z) => deepField.heightAt(x, z)), true);
  });
});
