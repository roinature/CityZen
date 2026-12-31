import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, CityRoom, createEmptyGrid, isValidFreeformPath, planFreeformTransport,
  smoothTransportStroke, setGridBuilding,
} from '../dist/index.js';

function room() {
  const r = new CityRoom('freeform', 'Town', 'owner', 'Mayor');
  r.state.buildings = [];
  r.state.grid = createEmptyGrid();
  r.unlimitedMoney = true;
  return r;
}
const path = smoothTransportStroke([{ x: 8.5, z: 8.5 }, { x: 13.5, z: 11.5 }, { x: 18.5, z: 8.5 }]);

test('freeform planner reserves a continuous curve and every road width stays in bounds', () => {
  for (const type of [BuildingType.ROAD_STREET, BuildingType.ROAD_DIRT, BuildingType.ROAD_AVENUE,
    BuildingType.ROAD_HIGHWAY, BuildingType.RAIL_TRACK, BuildingType.RAIL_ELECTRIFIED]) {
    const pieces = planFreeformTransport(path, type, 40);
    assert.ok(pieces.length > 5);
    assert.ok(pieces.some(p => p.position.z !== pieces[0].position.z));
    assert.equal(new Set(pieces.map(p => `${p.position.x},${p.position.z}`)).size, pieces.length);
    assert.ok(pieces.every(p => p.segments.length && p.position.x >= 0 && p.position.z >= 0));
    assert.ok(pieces.every(p => p.segments.every(s => Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) <= .201)));
  }
  assert.deepEqual(smoothTransportStroke(path).at(0), path.at(0));
  assert.deepEqual(smoothTransportStroke(path).at(-1), path.at(-1));
});

test('host derives cells from the path, preserves mixed modes, saves curves and bulldozes only one piece', () => {
  const r = room();
  r.placeBuilding('owner', { x: 4, z: 4 }, BuildingType.ROAD_STREET);
  const result = r.placeBuildings('owner', { type: BuildingType.ROAD_STREET, positions: [{ x: 1, z: 1 }], freeformPath: path });
  assert.equal(result.success, true, result.error);
  assert.ok(result.buildings.length > 5);
  assert.ok(result.buildings.every(b => b.freeformSegments?.length));
  assert.equal(r.state.grid[1][1].buildingId, null, 'untrusted cells are ignored');
  assert.equal(r.state.buildings[0].freeformSegments, undefined, 'tile road keeps its shape');
  const saved = JSON.parse(JSON.stringify(r.state));
  const reloaded = new CityRoom('freeform', 'Town', 'owner', 'Mayor', saved);
  assert.deepEqual(reloaded.state.buildings.map(b => b.freeformSegments), saved.buildings.map(b => b.freeformSegments));
  const count = reloaded.state.buildings.length;
  const removed = result.buildings[Math.floor(result.buildings.length / 2)];
  assert.equal(reloaded.demolishBuilding(removed.position).success, true);
  assert.equal(reloaded.state.buildings.length, count - 1);
});

test('roads and rails merge repeated freeform strokes using the correct grid layer', () => {
  for (const type of [BuildingType.ROAD_STREET, BuildingType.RAIL_TRACK]) {
    const r = room();
    const stroke = { type, positions: [{ x: 1, z: 1 }], freeformPath: path };
    assert.equal(r.placeBuildings('owner', stroke).success, true);
    const count = r.state.buildings.length;
    const before = r.state.buildings[0].freeformSegments!.length;
    assert.equal(r.placeBuildings('owner', stroke).success, true);
    assert.equal(r.state.buildings.length, count);
    assert.equal(r.state.buildings[0].freeformSegments!.length, before * 2);
  }
});

test('blocked or unaffordable routes leave the entire map unchanged', () => {
  const r = room();
  const piece = planFreeformTransport(path, BuildingType.ROAD_STREET, r.state.grid.length)[5];
  const blocker = { id: 'block', position: piece.position, type: BuildingType.GOV_CITY_HALL, placedBy: 'owner', placedAt: 0 };
  r.state.buildings.push(blocker);
  setGridBuilding(r.state.grid, blocker);
  const snapshot = JSON.stringify(r.state);
  const stroke = { type: BuildingType.ROAD_STREET, positions: [{ x: 1, z: 1 }], freeformPath: path };
  assert.equal(r.placeBuildings('owner', stroke).success, false);
  assert.equal(JSON.stringify(r.state), snapshot);
  const poor = room(); poor.unlimitedMoney = false; poor.state.resources.money = 0;
  assert.equal(poor.placeBuildings('owner', stroke).success, false);
  assert.equal(poor.state.buildings.length, 0);
});

test('malformed, elevated, non-transport and water routes are rejected', () => {
  for (const bad of [[], [{ x: NaN, z: 2 }, { x: 3, z: 3 }], [{ x: -1, z: 2 }, { x: 3, z: 3 }]]) {
    assert.equal(isValidFreeformPath(bad, 40), false);
  }
  const r = room();
  const stroke = { type: BuildingType.ROAD_STREET, positions: [{ x: 1, z: 1 }], freeformPath: path };
  assert.equal(r.placeBuildings('owner', { ...stroke, elevation: 1 }).success, false);
  assert.equal(r.placeBuildings('owner', { ...stroke, type: BuildingType.PARK }).success, false);
  const piece = planFreeformTransport(path, BuildingType.ROAD_STREET, r.state.grid.length)[2];
  r.state.grid[piece.position.x][piece.position.z].terrain = 'water';
  assert.equal(r.placeBuildings('owner', stroke).success, false);
  assert.equal(r.state.buildings.length, 0);
});
