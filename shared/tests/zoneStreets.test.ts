import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS, BuildingType, CityRoom, ZoneDensity, ZONE_DENSITY_COSTS, createEmptyGrid, isRoad, isZone, planZoneStreets,
  setGridBuilding, type Grid, type PlacedBuilding, type Position,
} from '../dist/index.js';

const rect = (x: number, z: number, w: number, d: number): Position[] =>
  Array.from({ length: w * d }, (_, i) => ({ x: x + Math.floor(i / d), z: z + i % d }));

function town(...parts: Array<[BuildingType, Position[], number?]>) {
  const grid = createEmptyGrid();
  const buildings: PlacedBuilding[] = [];
  for (const [type, cells, developmentLevel] of parts) for (const position of cells) {
    const b: PlacedBuilding = { id: `b${buildings.length}`, type, position, placedBy: 'test', placedAt: 0, developmentLevel };
    buildings.push(b);
    setGridBuilding(grid, b);
  }
  return { grid, buildings };
}

const plan = (positions: Position[], { grid, buildings }: { grid: Grid; buildings: PlacedBuilding[] }) =>
  planZoneStreets(grid, positions, buildings).flatMap(s => s.positions);
const keys = (cells: Position[]) => new Set(cells.map(c => `${c.x},${c.z}`));

/** Number of separate road networks. */
function networks(cells: Position[]): number {
  const left = keys(cells);
  let count = 0;
  for (const start of left) {
    count++;
    left.delete(start);
    const queue = [start];
    for (const at of queue) {
      const [x, z] = at.split(',').map(Number);
      for (const next of [`${x + 1},${z}`, `${x - 1},${z}`, `${x},${z + 1}`, `${x},${z - 1}`]) {
        if (left.delete(next)) queue.push(next);
      }
    }
  }
  return count;
}

test('every lot of a zone on open land is within two cells of one connected street network', () => {
  for (let w = 3; w <= 30; w++) for (let d = 3; d <= 24; d++) {
    const area = rect(10, 10, w, d);
    const streets = plan(area, town());
    const roads = keys(streets);
    assert.equal(roads.size, streets.length, 'no street cell is laid twice');
    assert.equal(networks(streets), 1, `${w}x${d}`);
    for (const { x, z } of area) {
      const reached = [-2, -1, 0, 1, 2].some(i => roads.has(`${x + i},${z}`) || roads.has(`${x},${z + i}`));
      assert.ok(reached, `${w}x${d}: lot ${x},${z} has no street`);
    }
    assert.ok(streets.length <= area.length * 0.4, `${w}x${d}: ${streets.length} street cells`);
  }
});

test('lots that a road already serves get no streets', () => {
  const road: [BuildingType, Position[]] = [BuildingType.ROAD_STREET, rect(5, 9, 30, 1)];
  assert.deepEqual(plan(rect(10, 10, 12, 2), town(road)), []);
  assert.deepEqual(plan(rect(10, 10, 12, 4), town(road, [BuildingType.ROAD_STREET, rect(5, 14, 30, 1)])), []);
  assert.deepEqual(plan(rect(10, 10, 12, 2), town()), [], 'too shallow for a street');
});

test('new streets join a road beside the zone, a road nearby, and streets behind empty lots', () => {
  const beside = town([BuildingType.ROAD_STREET, rect(5, 9, 30, 1)]);
  const away = town([BuildingType.ROAD_DIRT, rect(5, 6, 30, 1)]);
  const behindLots = town([BuildingType.ROAD_STREET, rect(5, 7, 30, 1)], [BuildingType.ZONE_RESIDENTIAL, rect(5, 8, 30, 2), 0]);
  for (const t of [beside, away, behindLots]) {
    const streets = plan(rect(10, 10, 10, 8), t);
    assert.ok(streets.length);
    assert.equal(networks([...streets, ...t.buildings.filter(b => isRoad(b.type)).map(b => b.position)]), 1);
  }
  const developed = town([BuildingType.ROAD_STREET, rect(5, 7, 30, 1)], [BuildingType.ZONE_RESIDENTIAL, rect(0, 8, 64, 2), 1]);
  const taken = keys(developed.buildings.map(b => b.position));
  assert.ok(plan(rect(10, 10, 10, 8), developed).every(c => !taken.has(`${c.x},${c.z}`)), 'homes are never cleared');
});

test('streets avoid water, slopes, existing lots and the map edge', () => {
  const t = town([BuildingType.ZONE_COMMERCIAL, rect(8, 8, 4, 4), 0]);
  for (const { x, z } of rect(20, 0, 2, 30)) t.grid[x][z].terrain = 'water';
  for (const { x, z } of rect(30, 5, 5, 5)) t.grid[x][z].terrain = 'steep';
  const streets = plan(rect(0, 0, 64, 64), t);
  assert.ok(streets.length);
  for (const { x, z } of streets) {
    assert.ok(x > 0 && z > 0 && x < 63 && z < 63);
    assert.equal(t.grid[x][z].terrain, undefined);
  }
});

test('a painted zone is built with its streets, and charged for them', () => {
  const room = new CityRoom('a', 'A', 'me', 'Me');
  const area = rect(30, 30, 10, 10).filter(({ x, z }) => !room.state.grid[x][z].buildingId && !room.state.grid[x][z].terrain);
  room.state.resources.money = 1e9;
  const stroke = { positions: area, type: BuildingType.ZONE_RESIDENTIAL, density: ZoneDensity.LOW };
  const result = room.placeBuildings('me', { ...stroke, streets: true });
  assert.equal(result.success, true);
  assert.equal(result.error, undefined);
  const roads = result.buildings.filter(b => isRoad(b.type));
  const lots = result.buildings.filter(b => isZone(b.type));
  assert.ok(roads.length && lots.length);
  assert.ok(roads.every(b => b.construction));
  const built = keys(result.buildings.map(b => b.position));
  assert.ok(area.every(({ x, z }) => built.has(`${x},${z}`)));
  assert.equal(1e9 - room.state.resources.money,
    roads.length * BUILDING_DEFS[BuildingType.ROAD_STREET].cost + lots.length * ZONE_DENSITY_COSTS[ZoneDensity.LOW]);

  const plain = new CityRoom('b', 'B', 'me', 'Me').placeBuildings('me', stroke);
  assert.ok(plain.buildings.every(b => isZone(b.type)), 'only when asked for');
});
