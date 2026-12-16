import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType as BT, CityRoom, createEmptyGrid, findUnconnectedRoadCells, hasRoadFrontage, hasVehicleAccess, roadCellKey,
  routeBusLine, setGridBuilding, type PlacedBuilding,
} from '../dist/index.js';

const SIZE = 64;
let id = 0;
const make = (type: BT, x: number, z: number, orientation?: 'EW' | 'NS'): PlacedBuilding =>
  ({ id: `u${id++}`, type, position: { x, z }, orientation, placedBy: 'qa', placedAt: 0 });
const street = (x0: number, x1: number, z: number) =>
  Array.from({ length: x1 - x0 + 1 }, (_, i) => make(BT.ROAD_STREET, x0 + i, z));
const keys = (x0: number, x1: number, z: number) =>
  Array.from({ length: x1 - x0 + 1 }, (_, i) => roadCellKey(x0 + i, z, SIZE));

test('roads with no way to the map edge are unconnected, whatever their size', () => {
  const buildings = [...street(0, 5, 10), ...street(20, 40, 30)];
  assert.deepEqual(findUnconnectedRoadCells(buildings, SIZE), new Set(keys(20, 40, 30)));
});

test('one link joins a road up; a diagonal touch does not', () => {
  const buildings = [...street(0, 5, 10), ...street(6, 9, 11)];
  assert.equal(findUnconnectedRoadCells(buildings, SIZE).size, 4);
  buildings.push(make(BT.ROAD_STREET, 5, 11));
  assert.equal(findUnconnectedRoadCells(buildings, SIZE).size, 0);
});

test('the far edges count, and cells never join around the side of the map', () => {
  assert.equal(findUnconnectedRoadCells([...street(60, 63, 5)], SIZE).size, 0);
  const buildings = [...street(10, 10, 63), ...street(11, 11, 1)];
  assert.deepEqual(findUnconnectedRoadCells(buildings, SIZE), new Set(keys(11, 11, 1)));
});

test('without a road to the edge, the largest network is the connected one', () => {
  const buildings = [...street(10, 12, 10), ...street(10, 20, 20)];
  assert.deepEqual(findUnconnectedRoadCells(buildings, SIZE), new Set(keys(10, 12, 10)));
  assert.equal(findUnconnectedRoadCells([], SIZE).size, 0);
});

test('a depot on an unconnected road fronts a road but has no vehicle access or bus line', () => {
  const state = new CityRoom('unconnected', 'Unconnected', 'qa', 'QA').state;
  const depot = make(BT.TRANS_BUS_DEPOT, 20, 31);
  state.grid = createEmptyGrid(SIZE);
  state.buildings = [...street(0, 5, 10), ...street(18, 30, 30), depot];
  for (const b of state.buildings) setGridBuilding(state.grid, b);
  const line = { startDepotId: depot.id, endDepotId: depot.id, stops: [{ x: 27, z: 30 }, { x: 29, z: 30 }] };
  assert.equal(hasRoadFrontage(state, depot), true);
  assert.equal(hasVehicleAccess(state, depot), false);
  assert.match(routeBusLine(state, line).error ?? '', /unconnected road/);

  const link = street(0, 17, 30);
  state.buildings = [...state.buildings, ...link];
  for (const b of link) setGridBuilding(state.grid, b);
  assert.equal(hasVehicleAccess(state, depot), true);
  assert.equal(routeBusLine(state, line).ok, true);
});
