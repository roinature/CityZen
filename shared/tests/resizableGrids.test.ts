import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  CityRoom,
  DEFAULT_GRID_SIZE,
  HOME_TILE,
  SCULPT_SUBDIVISIONS,
  TOWN_GRID_SIZES,
  TRUE_TERRAIN_SCALE,
  buildHeightField,
  calculateEdgeConnections,
  cityGridSize,
  createEmptyGrid,
  expandCityGrid,
  isTileOccupiedByCity,
  nearestTownGridSize,
  normalizeTownGridSize,
  sculptSideCount,
  simulateCityTick,
  tileSpanForGridSize,
  tilesOccupiedByTown,
  townsOverlapTiles,
  wrapHeightFieldWithSculptGrid,
  type CityState,
} from '../src/index.js';

test('supported town grid sizes and normalization keep 64 as backward-compatible default', () => {
  assert.deepEqual([...TOWN_GRID_SIZES], [32, 48, 64, 96, 128, 192, 256]);
  assert.equal(normalizeTownGridSize(undefined), 64);
  assert.equal(normalizeTownGridSize(NaN), 64);
  assert.equal(normalizeTownGridSize(16), 32);
  assert.equal(normalizeTownGridSize(512), 256);
  assert.equal(normalizeTownGridSize(128), 128);
  assert.equal(nearestTownGridSize(125), 128);
  assert.equal(nearestTownGridSize(64), 64);
  assert.equal(cityGridSize({ grid: createEmptyGrid(128) }), 128);
  assert.equal(cityGridSize({}), 64);
});

test('non-64 CityRoom (32, 128, 256) creates proper grid, places roads at outer edges, and simulates ticks', () => {
  for (const size of [32, 128, 256]) {
    const room = new CityRoom(`city-${size}`, `Town ${size}`, 'p1', 'Mayor', undefined, undefined, undefined, undefined, undefined, undefined, size);
    assert.equal(room.state.grid.length, size);
    assert.equal(room.state.grid[0].length, size);
    assert.equal(room.state.gridSize, size);

    // Place roads near the far east/south edge beyond 64 (for 128 & 256)
    const far = size - 1;
    const mid = Math.floor(size / 2);
    const roadRes = room.placeBuilding('p1', { x: far, z: mid }, BuildingType.ROAD_STREET);
    assert.equal(roadRes.success, true, `road placement at far edge (${far}, ${mid}) should succeed on ${size}x${size}`);

    const edges = calculateEdgeConnections(room.state.buildings, size);
    const east = edges.find(e => e.direction === 'east');
    assert.ok(east && east.positions.includes(mid), `east edge connection should be detected at x=${far}`);

    // Run a simulation tick on the non-64 grid without throwing
    simulateCityTick(room.state, 100);
    assert.ok(Number.isFinite(room.state.resources.money));
  }
});

test('legacy 64x64 CityState without gridSize field loads cleanly as 64', () => {
  const legacy: CityState = {
    id: 'legacy-1',
    name: 'Old Town',
    ownerId: 'p1',
    grid: createEmptyGrid(DEFAULT_GRID_SIZE),
    buildings: [],
    resources: {
      money: 50000,
      population: 0,
      happiness: 50,
      powerProduced: 0,
      powerConsumed: 0,
      waterProduced: 0,
      waterConsumed: 0,
      sewageCapacity: 0,
      sewageProduced: 0,
      wasteCapacity: 0,
      wasteProduced: 0,
      taxRate: 7,
      taxRates: { residential: 7, commercial: 7, industrial: 7 },
      demand: { residential: 50, commercial: 50, industrial: 50 },
      income: 0,
      expenses: 0,
      claimedMilestones: [],
      loans: [],
    } as CityState['resources'],
    clock: { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 },
    tick: 10,
    createdAt: 1000,
    updatedAt: 1000,
  };
  assert.equal(legacy.gridSize, undefined);
  const room = new CityRoom(legacy.id, legacy.name, legacy.ownerId, 'Mayor', legacy);
  assert.equal(cityGridSize(room.state), 64);
  assert.equal(room.state.grid.length, 64);
});

test('expandCityGrid enlarges outward centered, shifting buildings, freeform roads, sculpt deltas & street names', () => {
  const room = new CityRoom('grow-1', 'Growing Town', 'p1', 'Mayor', undefined, undefined, undefined, undefined, undefined, undefined, 64);
  const roadRes = room.placeBuilding('p1', { x: 10, z: 12 }, BuildingType.ROAD_STREET);
  assert.equal(roadRes.success, true);

  // Add freeform segments, terrain edits, and custom street naming
  const road = room.state.buildings[0];
  road.freeformSegments = [{ a: { x: 10, z: 12 }, b: { x: 11, z: 13 }, n0: { x: 0, z: 1 }, n1: { x: 0, z: 1 }, distance: Math.SQRT2 }];
  const oldSide = sculptSideCount(64, SCULPT_SUBDIVISIONS);
  room.state.terrainEdits = {
    subdivisions: SCULPT_SUBDIVISIONS,
    deltas: [20 * oldSide + 16, 250],
    trees: [{ id: 't1', x: 15.5, z: 18.5, pine: true, scale: 1, angle: 0, color: 0x3c714e }],
    floodedCells: [12 * 64 + 10],
  };
  room.state.streetNaming = { theme: 'garden', seed: 1, names: { '10,12': 'Oak Lane' } };

  // Shrinking should be rejected
  const shrink = expandCityGrid(room.state, 48);
  assert.equal(shrink.changed, false);

  // Grow 64 -> 128 (offset = 32)
  const res = expandCityGrid(room.state, 128);
  assert.equal(res.changed, true);
  assert.equal(res.offset, 32);
  assert.equal(room.state.grid.length, 128);
  assert.equal(room.state.gridSize, 128);
  assert.equal(room.state.buildings[0].position.x, 42);
  assert.equal(room.state.buildings[0].position.z, 44);
  assert.equal(room.state.buildings[0].freeformSegments![0].a.x, 42);
  assert.equal(room.state.grid[42][44].buildingId, road.id);
  assert.equal(room.state.grid[10][12].buildingId, null);
  assert.equal(room.state.streetNaming!.names['42,44'], 'Oak Lane');
  assert.equal(room.state.terrainEdits!.trees![0].x, 47.5);
  assert.equal(room.state.terrainEdits!.floodedCells![0], 44 * 128 + 42);

  // Sculpt delta shifted cleanly into 128 lattice
  const newSide = sculptSideCount(128, SCULPT_SUBDIVISIONS);
  const expectedIdx = (20 + 32 * SCULPT_SUBDIVISIONS) * newSide + (16 + 32 * SCULPT_SUBDIVISIONS);
  assert.equal(room.state.terrainEdits!.deltas![0], expectedIdx);
  assert.equal(room.state.terrainEdits!.deltas![1], 250);
});

test('variable-size HeightField and sculpt wrapper support 128x128 terrain', () => {
  const field = buildHeightField('tel-aviv', HOME_TILE, { scale: TRUE_TERRAIN_SCALE, gridSize: 128 });
  assert.equal(field.gridSize, 128);
  assert.equal(field.cornerY.length, 129 * 129);
  assert.ok(Number.isFinite(field.heightAt(120, 120)));

  const side = sculptSideCount(128, SCULPT_SUBDIVISIONS);
  const sculpt = new Float32Array(side * side);
  sculpt[200 * side + 200] = 3.5; // at (100, 100)
  const wrapped = wrapHeightFieldWithSculptGrid(field, sculpt, 128, SCULPT_SUBDIVISIONS);
  assert.equal(wrapped.gridSize, 128);
  assert.equal(wrapped.cornerY.length, 129 * 129);
  assert.ok(Math.abs(wrapped.heightAt(100, 100) - (field.heightAt(100, 100) + 3.5)) < 1e-4);
});

test('world tile occupancy claims multi-tile footprints for >64 towns and blocks overlap', () => {
  assert.equal(tileSpanForGridSize(32), 1);
  assert.equal(tileSpanForGridSize(64), 1);
  assert.equal(tileSpanForGridSize(96), 2);
  assert.equal(tileSpanForGridSize(128), 2);
  assert.equal(tileSpanForGridSize(192), 3);
  assert.equal(tileSpanForGridSize(256), 4);

  const tiles128 = tilesOccupiedByTown({ tx: 0, tz: 0 }, 128);
  assert.equal(tiles128.length, 4);
  assert.equal(isTileOccupiedByCity({ tx: 1, tz: 1 }, { tx: 0, tz: 0 }, 128), true);
  assert.equal(isTileOccupiedByCity({ tx: 2, tz: 0 }, { tx: 0, tz: 0 }, 128), false);
  assert.equal(townsOverlapTiles({ tx: 0, tz: 0 }, 128, { tx: 1, tz: 0 }, 64), true);
  assert.equal(townsOverlapTiles({ tx: 0, tz: 0 }, 128, { tx: 2, tz: 0 }, 64), false);
});
