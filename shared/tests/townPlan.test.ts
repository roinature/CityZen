import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CityRoom, DEFAULT_TOWN, calculateEdgeConnections, createEmptyGrid,
  getEffectiveSize, getTownNeighborConnections, isRoad, planTown,
  type EdgeConnection, type WorldCityEntry,
} from '../dist/index.js';

const settings = { ...DEFAULT_TOWN, services: false, exits: [], extent: 0.3 };
const crossings: EdgeConnection[] = [
  { direction: 'north', positions: [1, 11, 48, 62] },
  { direction: 'east', positions: [7, 51] },
  { direction: 'south', positions: [8, 55] },
  { direction: 'west', positions: [13, 53] },
];

test('auto fill joins every neighbouring road to one street network, even beyond town extent', () => {
  const plan = planTown(createEmptyGrid(), settings, 'test', 'owner', crossings);
  const edges = calculateEdgeConnections(plan.buildings);
  for (const crossing of crossings) {
    assert.deepEqual(edges.find(e => e.direction === crossing.direction)?.positions, crossing.positions);
  }
  const cells = new Set<string>();
  for (const b of plan.buildings.filter(b => isRoad(b.type))) {
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
      cells.add(`${b.position.x + dx},${b.position.z + dz}`);
    }
  }
  const start = cells.values().next().value!;
  const reached = new Set([start]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const [x, z] = queue[i].split(',').map(Number);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${x + dx},${z + dz}`;
      if (cells.has(key) && !reached.has(key)) { reached.add(key); queue.push(key); }
    }
  }
  assert.equal(reached.size, cells.size);
});

test('auto fill skips blocked neighbour crossings instead of moving them to an unmatched position', () => {
  const terrain = createEmptyGrid();
  terrain[11][0].terrain = 'water';
  // The other crossing is on dry land, but cut off from the town by water.
  for (let x = 0; x < terrain.length; x++) terrain[x][1].terrain = 'water';
  const plan = planTown(terrain, settings, 'test', 'owner', [{ direction: 'north', positions: [11, 48] }]);
  assert.equal(calculateEdgeConnections(plan.buildings).find(e => e.direction === 'north'), undefined);
});

test('neighbour lookup uses facing edges and ignores diagonal and distant towns', () => {
  const entry = (cityId: string, wx: number, wz: number, edgeConnections: EdgeConnection[] = []): WorldCityEntry => ({
    cityId, position: { wx, wz }, edgeConnections, ownerId: 'owner', ownerName: 'Mayor',
    name: cityId, population: 0, happiness: 0,
  });
  const cities = [
    entry('home', 100, 200),
    entry('north', 100, 199, [{ direction: 'south', positions: [9, 40] }, { direction: 'north', positions: [30] }]),
    entry('east', 101, 200),
    entry('diagonal', 101, 201, [{ direction: 'north', positions: [22] }]),
    entry('far', 100, 202, [{ direction: 'north', positions: [33] }]),
  ];
  assert.deepEqual(getTownNeighborConnections('home', cities), [
    { direction: 'north', positions: [9, 40] }, { direction: 'east', positions: [] },
  ]);
  assert.deepEqual(getTownNeighborConnections('unknown', cities), []);
});

test('occupied edges do not get arbitrary exits; unoccupied edges still follow settings', () => {
  const plan = planTown(createEmptyGrid(), { ...settings, exits: ['east', 'south'] }, 'test', 'owner', [
    { direction: 'east', positions: [] },
  ]);
  const edges = calculateEdgeConnections(plan.buildings);
  assert.equal(edges.find(e => e.direction === 'east'), undefined);
  assert.ok(edges.find(e => e.direction === 'south')?.positions.length);
});

test('authoritative town generation uses the same connections as the preview', () => {
  const room = new CityRoom('town', 'Town', 'owner', 'Mayor');
  room.generateTown(settings, crossings);
  const preview = planTown(createEmptyGrid(), settings, 'preview', 'owner', crossings);
  assert.deepEqual(calculateEdgeConnections(room.state.buildings), calculateEdgeConnections(preview.buildings));
});

test('corner crossings can turn inward and reach the town', () => {
  const plan = planTown(createEmptyGrid(), settings, 'test', 'owner', [
    { direction: 'north', positions: [0, 63] },
    { direction: 'south', positions: [0, 63] },
  ]);
  const edges = calculateEdgeConnections(plan.buildings);
  for (const direction of ['north', 'south']) {
    const positions = edges.find(e => e.direction === direction)?.positions ?? [];
    assert.ok(positions.includes(0));
    assert.ok(positions.includes(63));
  }
});
