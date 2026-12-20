import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, CityRoom, COMMUTER_JOBS, PopulationManager, WorldTickEngine, ZoneDensity,
  calculateCommuting, calculateDemandTargets, calculateGrowthBudget, calculateLaborStats, calculateTaxBreakdown, createEmptyGrid,
  evaluateRailNetwork, getRailStationTrackCells,
  type CityState, type EdgeConnection, type PlacedBuilding, type WorldCityEntry, type WorldState,
} from '../dist/index.js';

/** A town with the given residents, about 55% of whom work, and 16 jobs in each factory. */
function town(id: string, population: number, factories: number): CityState {
  const { state } = new CityRoom(id, id, 'owner', 'Mayor');
  state.grid = createEmptyGrid();
  state.buildings = Array.from({ length: factories }, (_, i) => ({
    id: `${id}${i}`, type: BuildingType.ZONE_INDUSTRIAL, density: ZoneDensity.LOW, developmentLevel: 3,
    position: { x: 10 + i % 20, z: 10 + Math.floor(i / 20) }, placedBy: 'owner', placedAt: 0,
  } as PlacedBuilding));
  state.resources.population = population;
  delete state.resources.populationSummary;
  return state;
}

/** Towns in a row from west to east, their roads meeting at each border unless `gap`. */
function row(states: CityState[], gap = false): WorldCityEntry[] {
  return states.map((s, i) => ({
    cityId: s.id, ownerId: 'owner', ownerName: 'Mayor', name: s.id, position: { wx: i, wz: 0 },
    population: s.resources.population, happiness: 50,
    edgeConnections: [
      { direction: 'east', positions: [30] }, { direction: 'west', positions: [gap ? 5 : 30] },
    ] as EdgeConnection[],
  }));
}

function commute(states: CityState[], gap = false) {
  const links = calculateCommuting(states, row(states, gap));
  for (const s of states) s.resources.commuting = links.get(s.id);
  return states.map(s => calculateLaborStats(s));
}

test('the jobless of one town fill the vacancies of the next', () => {
  const states = [town('Homely', 200, 0), town('Works', 20, 10)]; // 110 and 11 workers, 0 and 160 jobs
  const [homely, works] = commute(states);
  assert.equal(homely.commutersOut, 110);
  assert.equal(homely.employmentRate, 1);
  assert.equal(works.commutersIn, 110);
  assert.equal(works.employed, 121);
  assert.deepEqual(states[0].resources.commuting, [{ cityId: 'Works', cityName: 'Works', incoming: 0, outgoing: 110, roadDirection: 'east' }]);
});

test('two balanced towns have people going both ways, and no job is lost or gained', () => {
  const states = [town('East', 400, 14), town('West', 400, 14)];
  const alone = states.map(s => calculateLaborStats(s));
  commute(states).forEach((labor, i) => {
    assert.ok(labor.commutersIn > 0 && labor.commutersOut > 0);
    assert.equal(labor.commutersIn, labor.commutersOut);
    assert.ok(Math.abs(labor.employed - alone[i].employed) < 1e-9);
    assert.equal(labor.employmentRate, alone[i].employmentRate);
  });
});

test('nobody commutes between towns whose roads do not meet', () => {
  const states = [town('Homely', 200, 0), town('Works', 20, 10)];
  const [homely, works] = commute(states, true);
  assert.equal(homely.commutersOut, 0);
  assert.equal(homely.commutersElsewhere, COMMUTER_JOBS);
  assert.equal(works.commutersIn, 0);
});

test('both ends agree, and no town sends or takes more people than it has', () => {
  for (const [a, b, c] of [[900, 100, 900], [100, 3000, 400], [0, 50, 0], [777, 333, 555]]) {
    for (const factories of [[0, 40, 3], [30, 0, 30], [5, 5, 5], [1, 100, 0]]) {
      const states = [a, b, c].map((pop, i) => town(`t${i}`, pop, factories[i]));
      const labor = commute(states);
      for (const s of states) for (const link of s.resources.commuting!) {
        const back = states.find(o => o.id === link.cityId)!.resources.commuting!.find(l => l.cityId === s.id)!;
        assert.equal(link.outgoing, back.incoming);
        assert.ok(Number.isInteger(link.outgoing) && link.outgoing >= 0);
      }
      for (const [i, l] of labor.entries()) {
        const links = states[i].resources.commuting!;
        assert.equal(l.commutersOut, links.reduce((n, x) => n + x.outgoing, 0), 'not more than its workers');
        assert.equal(l.commutersIn, links.reduce((n, x) => n + x.incoming, 0), 'not more than its jobs');
        assert.ok(l.employedLocally >= 0 && l.employed <= l.jobs && l.employmentRate <= 1);
      }
    }
  }
});

test('two towns share the vacancies between them evenly', () => {
  const states = [town('a', 400, 0), town('hub', 0, 10), town('b', 400, 0)];
  const [a, hub, b] = commute(states);
  assert.equal(hub.commutersIn, 160);
  assert.equal(a.commutersOut, b.commutersOut);
});

test('commuters pay off in both towns: income tax at home, business tax and demand at work', () => {
  const states = [town('Homely', 400, 0), town('Works', 100, 10)];
  const taxes = () => states.map(s => calculateTaxBreakdown(s));
  const [homeBefore, workBefore] = taxes();
  const budgetBefore = calculateGrowthBudget(states[1]).industrial;
  commute(states);
  const [homeAfter, workAfter] = taxes();
  assert.ok(homeAfter.residents > homeBefore.residents);
  assert.ok(workAfter.industrial > workBefore.industrial);
  assert.ok(calculateGrowthBudget(states[1]).industrial > budgetBefore);
});

test('the world tick keeps commuters up to date, and drops them when the road goes', () => {
  const rooms = ['Homely', 'Works'].map((id, i) => {
    const room = new CityRoom(id, id, 'owner', 'Mayor');
    room.state = town(id, 0, i * 20);
    return room;
  });
  const people = new PopulationManager();
  people.initWorldPopulation(300, 0);
  people.seedCity('Homely', 200);
  const clock = { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 };
  const world = { id: 'w', name: 'w', gridSize: 8, maxCities: 9, cities: row(rooms.map(r => r.state)), clock } as unknown as WorldState;
  const engine = new WorldTickEngine(world, () => rooms, people, { toAll() {}, toCity() {} });
  engine.step();
  engine.step();
  const [home, work] = rooms.map(r => r.state.resources.commuting!);
  assert.ok(home[0].outgoing > 0);
  assert.equal(work[0].incoming, home[0].outgoing);
  world.cities[0].edgeConnections = [];
  engine.step();
  assert.deepEqual(rooms.map(r => r.state.resources.commuting), [[], []]);
});

/** Lays track right across a town from west to east at `z`, with a station of the given type on it. */
function addRail(state: CityState, z: number, station?: BuildingType): CityState {
  const track = (x: number) => ({ id: `${state.id}-t${x}`, type: BuildingType.RAIL_TRACK, position: { x, z }, orientation: 'EW', placedBy: 'owner', placedAt: 0 } as PlacedBuilding);
  const onLine = new Set<number>();
  if (station) {
    const b = { id: `${state.id}-station`, type: station, position: { x: 40, z }, orientation: 'EW', placedBy: 'owner', placedAt: 0 } as PlacedBuilding;
    const cells = getRailStationTrackCells(b);
    b.position.z -= cells[0].z - z;
    for (const c of cells) onLine.add(c.x);
    state.buildings.push(b);
  }
  for (let x = 0; x < state.grid.length; x++) if (!onLine.has(x)) state.buildings.push(track(x));
  return state;
}

const STATION = BuildingType.TRANS_TRAIN_STATION;

test('a train line with stations takes commuters between towns no road connects', () => {
  const states = [addRail(town('Homely', 200, 0), 50, STATION), addRail(town('Works', 20, 10), 50, STATION)];
  const [homely, works] = commute(states, true);
  assert.equal(homely.commutersOut, 110);
  assert.equal(works.commutersIn, 110);
  assert.equal(states[0].resources.commuting![0].outgoingByRail, 110);
});

test('the train needs a passenger station at both ends and track that meets', () => {
  const cases: Array<[number, BuildingType | undefined, number, BuildingType | undefined]> = [
    [50, STATION, 50, undefined], [50, STATION, 50, BuildingType.RAIL_FREIGHT_YARD], [50, STATION, 52, STATION],
  ];
  for (const [z1, s1, z2, s2] of cases) {
    const states = [addRail(town('Homely', 200, 0), z1, s1), addRail(town('Works', 20, 10), z2, s2)];
    assert.equal(commute(states, true)[0].commutersOut, 0, `${s1}@${z1} to ${s2}@${z2}`);
  }
});

test('trains run through a town without a station to the one beyond', () => {
  const states = [addRail(town('Homely', 200, 0), 50, STATION), addRail(town('Halfway', 20, 1), 50), addRail(town('Works', 20, 10), 50, STATION)];
  commute(states, true);
  assert.deepEqual(states[0].resources.commuting!.map(l => [l.cityId, l.railDirection]), [['Works', 'east']]);
  assert.equal(states[2].resources.commuting![0].railDirection, 'west');
  assert.deepEqual(states[1].resources.commuting, []);
});

test('where a road and a train both go, some take each', () => {
  const states = [addRail(town('Homely', 200, 0), 50, STATION), addRail(town('Works', 20, 10), 50, STATION)];
  commute(states);
  const [out] = states[0].resources.commuting!, [back] = states[1].resources.commuting!;
  assert.equal(out.outgoing, 110);
  assert.equal(out.outgoingByRail, 44);
  assert.equal(back.incomingByRail, out.outgoingByRail);
});

test('on a long line most people still work in their own town', () => {
  const states = Array.from({ length: 15 }, (_, i) => addRail(town(`t${i}`, 2000, 70), 50, STATION));
  for (const labor of commute(states)) {
    assert.ok(labor.commutersOut > 0 && labor.commutersOut <= labor.workers * 0.4 + 1);
    assert.equal(labor.commutersIn, labor.commutersOut);
  }
});

test('track running along the edge does not leave the map', () => {
  const state = addRail(town('Edge', 0, 0), 0);
  const borders = evaluateRailNetwork(state).lines[0].borders.map(b => b.direction).sort();
  assert.deepEqual(borders, ['east', 'west']);
});

/** Opens factories in the last town for as long as it wants more, recounting commuters each time. */
function industrialize(states: CityState[], gap = false): CityState {
  const works = states.at(-1)!;
  for (let i = 0; i < 400; i++) {
    commute(states, gap);
    if (calculateGrowthBudget(works).industrial <= 0) break;
    works.buildings.push({ ...town('x', 0, 1).buildings[0], id: `new${i}` });
  }
  return works;
}

test('a town with hardly any residents grows an industry on the jobless of its neighbours', () => {
  const states = [town('Homely', 2000, 0), town('Works', 3, 0)]; // 1100 jobless next door
  commute(states);
  assert.ok(calculateDemandTargets(states[1]).industrial > 0.9);
  const labor = calculateLaborStats(industrialize(states));
  assert.equal(labor.commutersIn, 1100);
  assert.ok(labor.jobs <= 1100 * 1.05 + 16 + 5, `${labor.jobs} jobs, not many more than people to fill them`);
});

test('industry stays small when the neighbours have work at home or no road leads there', () => {
  for (const [factories, gap] of [[70, false], [0, true]] as const) {
    const works = industrialize([town('Homely', 2000, factories), town('Works', 3, 0)], gap);
    assert.ok(calculateLaborStats(works).jobs <= 16);
  }
});

test('towns do not count the same jobless twice', () => {
  const states = [town('a', 3, 0), town('Homely', 2000, 0), town('b', 3, 0)];
  const [a, homely, b] = commute(states);
  assert.ok(a.commutersAvailable > 0);
  assert.ok(a.commutersAvailable + b.commutersAvailable <= homely.workers);
});
