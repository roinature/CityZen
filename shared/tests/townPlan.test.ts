import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CityRoom, DEFAULT_TOWN, calculateEdgeConnections, createEmptyGrid,
  getEffectiveSize, getTownNeighborConnections, isRoad, planTown,
  TOWN_CHARACTERS, TOWN_CHARACTER_KNOBS, BuildingType, isZone, isUtilityConduit,
  type EdgeConnection, type WorldCityEntry,
} from '../dist/index.js';

const settings = { ...DEFAULT_TOWN, services: false, exits: [], extent: 0.3 };
const crossings: EdgeConnection[] = [
  { direction: 'north', positions: [1, 11, 48, 62] },
  { direction: 'east', positions: [7, 51] },
  { direction: 'south', positions: [8, 55] },
  { direction: 'west', positions: [13, 53] },
];

test('town planner joins every neighbouring road to one street network, even beyond town extent', () => {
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

test('town planner skips blocked neighbour crossings instead of moving them to an unmatched position', () => {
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

test('every kind of town fills in: streets reach all its land, and lots fill the blocks between them', () => {
  for (const character of TOWN_CHARACTERS) {
    for (const block of [3, 4, 6, 8]) {
      const town = { ...DEFAULT_TOWN, character, ...TOWN_CHARACTER_KNOBS[character], block };
      const { buildings } = planTown(createEmptyGrid(), town, 'test', 'owner');
      const size = createEmptyGrid().length;
      const taken = new Set<number>();
      for (const b of buildings) {
        if (isUtilityConduit(b.type)) continue;
        const { w, d } = getEffectiveSize(b.type, b.orientation);
        for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
          const cell = (b.position.x + dx) * size + b.position.z + dz;
          assert.ok(!taken.has(cell), `${character}/${block}: overlap`);
          taken.add(cell);
        }
      }
      // Well inside the town, whatever its shape.
      let land = 0, empty = 0;
      for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) {
        if (Math.hypot((x - size / 2) / 18, (z - size / 2) / 10) > 1) continue;
        land++;
        if (!taken.has(x * size + z)) empty++;
      }
      assert.ok(empty / land < 0.05, `${character}/${block}: ${empty} of ${land} cells empty`);
    }
  }
});

test('every kind of town has homes, shops and industry, so that people can find work', () => {
  for (const character of TOWN_CHARACTERS) {
    for (let seed = 1; seed <= 8; seed++) {
      const { buildings } = planTown(createEmptyGrid(), { ...DEFAULT_TOWN, character, ...TOWN_CHARACTER_KNOBS[character], seed }, 'test', 'owner');
      for (const type of [BuildingType.ZONE_RESIDENTIAL, BuildingType.ZONE_COMMERCIAL, BuildingType.ZONE_INDUSTRIAL]) {
        assert.ok(buildings.filter(b => isZone(b.type) && b.type === type).length >= 10, `${character}/${seed}: ${type}`);
      }
    }
  }
});
