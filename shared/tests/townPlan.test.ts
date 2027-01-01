import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CityRoom, DEFAULT_TOWN, evaluateRailNetwork, isRailTrack, calculateEdgeConnections, createEmptyGrid,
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
    entry('west', 99, 200, [{ direction: 'east', positions: [], rails: [20] }]),
    entry('east', 101, 200),
    entry('diagonal', 101, 201, [{ direction: 'north', positions: [22] }]),
    entry('far', 100, 202, [{ direction: 'north', positions: [33] }]),
  ];
  assert.deepEqual(getTownNeighborConnections('home', cities), [
    { direction: 'north', positions: [9, 40] }, { direction: 'east', positions: [] },
    { direction: 'west', positions: [], rails: [20] },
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

const railCells = (buildings: ReturnType<typeof planTown>['buildings']) =>
  new Set(buildings.filter(b => isRailTrack(b.type)).map(b => `${b.position.x},${b.position.z}`));

test('town planner joins every neighbouring rail crossing into one line', () => {
  const rails: EdgeConnection[] = [
    { direction: 'west', positions: [], rails: [30] },
    { direction: 'east', positions: [], rails: [12] },
    { direction: 'north', positions: [], rails: [45] },
  ];
  const plan = planTown(createEmptyGrid(), settings, 'test', 'owner', [...crossings.filter(c => c.direction === 'south'), ...rails]);
  const edges = calculateEdgeConnections(plan.buildings);
  for (const { direction, rails: at } of rails) {
    assert.deepEqual(edges.find(e => e.direction === direction)?.rails, at, direction);
  }
  const network = evaluateRailNetwork(plan);
  assert.equal(network.lines.length, 1);
  assert.equal(network.lines[0].borders.length, 3);
  // Every tile is one the player could have laid there.
  const others = plan.buildings.filter(b => !isRailTrack(b.type));
  for (const b of plan.buildings.filter(b => isRailTrack(b.type))) {
    const occupant = others.find(o => o.position.x === b.position.x && o.position.z === b.position.z);
    assert.ok(!occupant || isRoad(occupant.type), `track on ${occupant?.type}`);
  }
});

test('track from a single neighbour runs into town, and only crosses streets square on', () => {
  const plan = planTown(createEmptyGrid(), { ...settings, extent: 0.6 }, 'test', 'owner', [
    { direction: 'south', positions: [], rails: [40] },
  ]);
  const cells = railCells(plan.buildings);
  assert.ok(cells.size > 10);
  assert.ok([...cells].some(c => { const [x, z] = c.split(',').map(Number); return Math.abs(x - 32) < 14 && Math.abs(z - 32) < 14; }));
  const roads = new Set(plan.buildings.filter(b => isRoad(b.type)).map(b => `${b.position.x},${b.position.z}`));
  for (const c of cells) {
    if (!roads.has(c)) continue;
    const [x, z] = c.split(',').map(Number);
    const ew = cells.has(`${x - 1},${z}`) && cells.has(`${x + 1},${z}`);
    const ns = cells.has(`${x},${z - 1}`) && cells.has(`${x},${z + 1}`);
    assert.ok(ew !== ns, `level crossing at ${c} is not straight`);
  }
  // Lots never sit on the track.
  for (const b of plan.buildings) {
    if (isZone(b.type)) assert.ok(!cells.has(`${b.position.x},${b.position.z}`));
  }
});

test('blocked rail crossings are skipped', () => {
  const terrain = createEmptyGrid();
  terrain[20][0].terrain = 'water';
  const plan = planTown(terrain, settings, 'test', 'owner', [{ direction: 'north', positions: [], rails: [20] }]);
  assert.equal(railCells(plan.buildings).size, 0);
});

test('town planner carries neighbouring roads and track over as the same type', () => {
  const neighbors: EdgeConnection[] = [
    { direction: 'west', positions: [20, 21], roadTypes: [BuildingType.ROAD_AVENUE, BuildingType.ROAD_AVENUE] },
    { direction: 'north', positions: [40, 41, 42], roadTypes: Array(3).fill(BuildingType.ROAD_HIGHWAY) },
    { direction: 'east', positions: [30], roadTypes: [BuildingType.ROAD_DIRT], rails: [12], railTypes: [BuildingType.RAIL_ELECTRIFIED] },
    { direction: 'south', positions: [8] },
  ];
  const plan = planTown(createEmptyGrid(), settings, 'test', 'owner', neighbors);
  const edges = calculateEdgeConnections(plan.buildings);
  for (const n of neighbors) {
    const edge = edges.find(e => e.direction === n.direction);
    assert.deepEqual(edge?.positions, n.positions, n.direction);
    assert.deepEqual(edge?.roadTypes, n.roadTypes, n.direction);
  }
  assert.deepEqual(edges.find(e => e.direction === 'east')?.railTypes, [BuildingType.RAIL_ELECTRIFIED]);
  // Still one connected network.
  const cells = new Set<string>();
  for (const b of plan.buildings.filter(b => isRoad(b.type))) {
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) cells.add(`${b.position.x + dx},${b.position.z + dz}`);
  }
  const seen = new Set(['0,20']);
  const queue = ['0,20'];
  while (queue.length) {
    const [x, z] = queue.pop()!.split(',').map(Number);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + dx},${z + dz}`;
      if (cells.has(k) && !seen.has(k)) { seen.add(k); queue.push(k); }
    }
  }
  for (const k of ['40,0', '63,30', '8,63']) assert.ok(seen.has(k), `${k} joined`);
});

test('planned streets stay calculated: no 1-cell S-bends, tight parallel roads, or short stubs', () => {
  for (const character of TOWN_CHARACTERS) {
    for (let seed = 1; seed <= 5; seed++) {
      const town = { ...DEFAULT_TOWN, character, ...TOWN_CHARACTER_KNOBS[character], seed };
      const { buildings } = planTown(createEmptyGrid(), town, 'test', 'owner');
      const n = createEmptyGrid().length;
      const road = Array.from({ length: n }, () => new Uint8Array(n));
      const wide = Array.from({ length: n }, () => new Uint8Array(n));
      let roadCells = 0, lotCells = 0;
      for (const b of buildings) {
        if (isUtilityConduit(b.type)) continue;
        const { w, d } = getEffectiveSize(b.type, b.orientation);
        for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
          if (isRoad(b.type)) {
            road[b.position.x + dx][b.position.z + dz] = 1;
            if (w > 1 || d > 1) wide[b.position.x + dx][b.position.z + dz] = 1;
            roadCells++;
          } else if (isZone(b.type)) lotCells++;
        }
      }
      const degree = (x: number, z: number) =>
        (road[x]?.[z - 1] || 0) + (road[x]?.[z + 1] || 0) + (road[x - 1]?.[z] || 0) + (road[x + 1]?.[z] || 0);
      const isStreetTurn = (x: number, z: number) =>
        !!road[x]?.[z] && !wide[x]?.[z] && degree(x, z) === 2
        && ((road[x]?.[z - 1] || 0) + (road[x]?.[z + 1] || 0) === 1);

      let adjacentTurns = 0;
      let tightParallel = 0;
      let shortStubs = 0;
      for (let x = 1; x < n - 1; x++) {
        for (let z = 1; z < n - 1; z++) {
          if (!road[x][z]) continue;
          if (isStreetTurn(x, z)) {
            if (isStreetTurn(x + 1, z) || isStreetTurn(x, z + 1)) adjacentTurns++;
          }
          if (road[x + 2]?.[z] && !road[x + 1]?.[z] && road[x][z + 1] && road[x + 2][z + 1]) tightParallel++;
          if (road[x][z + 2] && !road[x][z + 1] && road[x + 1]?.[z] && road[x + 1]?.[z + 2]) tightParallel++;
          if (degree(x, z) === 1) {
            const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dz]) => road[x + dx]?.[z + dz]);
            if (adj && degree(x + adj[0], z + adj[1]) >= 3) shortStubs++;
          }
        }
      }
      assert.equal(adjacentTurns, 0, `${character}/${seed}: ${adjacentTurns} 1-cell S-bends`);
      assert.equal(tightParallel, 0, `${character}/${seed}: ${tightParallel} tight parallel road pairs`);
      assert.equal(shortStubs, 0, `${character}/${seed}: ${shortStubs} 1-cell dead-end stubs`);
      assert.ok(roadCells / (roadCells + lotCells) < 0.34, `${character}/${seed}: road ratio too high`);
    }
  }
});
