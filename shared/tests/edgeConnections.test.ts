import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, DEFAULT_GRID_SIZE, calculateEdgeConnections, type PlacedBuilding } from '../dist/index.js';

const at = (type: BuildingType, x: number, z: number): PlacedBuilding =>
  ({ id: `${type}-${x}-${z}`, type, position: { x, z } } as PlacedBuilding);

test('rail track at a town edge is reported apart from roads', () => {
  const last = DEFAULT_GRID_SIZE - 1;
  const edges = calculateEdgeConnections([
    at(BuildingType.ROAD_STREET, 4, 0),
    at(BuildingType.RAIL_TRACK, last, 7),
    at(BuildingType.RAIL_ELECTRIFIED, 9, 0),
  ]);
  assert.deepEqual(edges, [
    { direction: 'north', positions: [4], rails: [9], railTypes: [BuildingType.RAIL_ELECTRIFIED] },
    { direction: 'east', positions: [], rails: [7] },
  ]);
});

test('edges without rail keep their old shape', () => {
  assert.deepEqual(calculateEdgeConnections([at(BuildingType.ROAD_STREET, 0, 5)]), [
    { direction: 'west', positions: [5] },
  ]);
});

test('edges report the road and track type each crossing leads on as', () => {
  const last = DEFAULT_GRID_SIZE - 1;
  const edges = calculateEdgeConnections([
    { ...at(BuildingType.ROAD_AVENUE, 0, 10), orientation: 'EW' },
    at(BuildingType.ROAD_DIRT, 0, 20),
    // An avenue along the edge is met by a street.
    { ...at(BuildingType.ROAD_AVENUE, 30, 0), orientation: 'EW' },
    at(BuildingType.RAIL_ELECTRIFIED, last, 4),
    at(BuildingType.RAIL_CROSSING, last, 9),
  ]);
  assert.deepEqual(edges, [
    { direction: 'north', positions: [30] },
    { direction: 'west', positions: [10, 11, 20], roadTypes: [BuildingType.ROAD_AVENUE, BuildingType.ROAD_AVENUE, BuildingType.ROAD_DIRT] },
    { direction: 'east', positions: [], rails: [4, 9], railTypes: [BuildingType.RAIL_ELECTRIFIED, BuildingType.RAIL_TRACK] },
  ]);
});
