import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, CityRoom, ZONE_SUMMARY_TICKS, createEmptyGrid, setGridBuilding, summarizeZoning, type PlacedBuilding,
} from '@cityzen/shared';

test('zoning counts zoned and free land, leaving out roads, rail, water and slopes', () => {
  const grid = createEmptyGrid();
  const place = (id: string, type: BuildingType, x: number) => {
    const building = { id, type, position: { x, z: 0 } } as PlacedBuilding;
    setGridBuilding(grid, building);
    return building;
  };
  const buildings = [
    place('r1', BuildingType.ZONE_RESIDENTIAL, 0), place('r2', BuildingType.ZONE_RESIDENTIAL, 1),
    place('c', BuildingType.ZONE_COMMERCIAL, 2), place('i', BuildingType.ZONE_INDUSTRIAL, 3),
    place('road', BuildingType.ROAD_DIRT, 4), place('rail', BuildingType.RAIL_TRACK, 6),
  ];
  grid[20][20].terrain = 'water';
  grid[21][20].terrain = 'steep';
  const taken = grid.flat().filter(cell => cell.buildingId || cell.railId || cell.terrain).length;
  assert.deepEqual(summarizeZoning({ grid, buildings }), { residential: 2, commercial: 1, industrial: 1, unzoned: 64 * 64 - taken });
});

test('a room without residents still counts the commuters who work there', () => {
  const room = new CityRoom('a', 'A', 'me', 'Me');
  room.state.buildings.push({ id: 'i', type: BuildingType.ZONE_INDUSTRIAL, position: { x: 0, z: 0 }, density: 'medium', developmentLevel: 1 } as PlacedBuilding);
  room.state.resources.commuting = [{ cityId: 'b', cityName: 'B', incoming: 4, outgoing: 0 }];
  assert.equal(room.state.resources.population, 0);
  assert.equal(room.getZoneSummary().workers, 4);
});

test('a room counts its zones again only every few ticks', () => {
  const room = new CityRoom('a', 'A', 'me', 'Me');
  const first = room.getZoneSummary();
  for (let i = 1; i < ZONE_SUMMARY_TICKS; i++) {
    room.worldTick(room.state.clock);
    assert.equal(room.getZoneSummary(), first);
  }
  room.worldTick(room.state.clock);
  assert.notEqual(room.getZoneSummary(), first);
});
