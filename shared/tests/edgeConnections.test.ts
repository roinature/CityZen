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
    { direction: 'north', positions: [4], rails: [9] },
    { direction: 'east', positions: [], rails: [7] },
  ]);
});

test('edges without rail keep their old shape', () => {
  assert.deepEqual(calculateEdgeConnections([at(BuildingType.ROAD_STREET, 0, 5)]), [
    { direction: 'west', positions: [5] },
  ]);
});
