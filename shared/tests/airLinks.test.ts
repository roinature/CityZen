import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AIR_TRAVELLERS_PER_DAY, BuildingType, CityRoom, ZoneDensity, calculateCommuting, calculateDemandTargets, calculateGrowthBudget,
  calculateLaborStats, calculateTaxBreakdown, countTourists, createEmptyGrid,
  type CityState, type EdgeConnection, type PlacedBuilding, type WorldCityEntry,
} from '../dist/index.js';

const put = (type: BuildingType, i: number, extra: Partial<PlacedBuilding> = {}): PlacedBuilding =>
  ({ id: `${type}${i}`, type, position: { x: 2 + i * 11, z: 40 }, placedBy: 'owner', placedAt: 0, ...extra });
const airport = (extra: Partial<PlacedBuilding> = {}) => put(BuildingType.TRANS_AIRPORT, 0, extra);

/** A town with the given residents, about 55% of whom work, and 16 jobs in each factory. */
function town(id: string, population: number, factories: number, ...buildings: PlacedBuilding[]): CityState {
  const { state } = new CityRoom(id, id, 'owner', 'Mayor');
  state.grid = createEmptyGrid();
  state.buildings = [...buildings, ...Array.from({ length: factories }, (_, i) => ({
    id: `${id}${i}`, type: BuildingType.ZONE_INDUSTRIAL, density: ZoneDensity.LOW, developmentLevel: 3,
    position: { x: 10 + i % 20, z: 10 + Math.floor(i / 20) }, placedBy: 'owner', placedAt: 0,
  } as PlacedBuilding))];
  state.resources.population = population;
  delete state.resources.populationSummary;
  return state;
}

/** Towns `apart` tiles from each other; at 1 their roads meet. */
function travel(states: CityState[], apart = 7) {
  const entries = states.map((s, i) => ({
    cityId: s.id, ownerId: 'owner', ownerName: 'Mayor', name: s.id, position: { wx: i * apart, wz: 0 },
    population: s.resources.population, happiness: 50,
    edgeConnections: [{ direction: 'east', positions: [30] }, { direction: 'west', positions: [30] }] as EdgeConnection[],
  })) as WorldCityEntry[];
  const links = calculateCommuting(states, entries);
  for (const s of states) s.resources.commuting = links.get(s.id);
  return states.map(s => calculateLaborStats(s));
}

test('planes take the jobless to work and tourists on holiday, between far-off towns with airports', () => {
  const states = [town('Homely', 1000, 0, airport()), town('Works', 200, 60, airport())];
  const [homely, works] = travel(states);
  assert.ok(homely.commutersOut > 50);
  assert.equal(works.commutersIn, homely.commutersOut);
  const [out] = states[0].resources.commuting!;
  assert.equal(out.outgoingByAir, out.outgoing);
  assert.equal(out.roadDirection, undefined);
  assert.equal(out.touristsOut, 10);
  assert.equal(out.touristsIn, 2);
  assert.equal(countTourists(states[1]), 10);
});

test('it takes a finished airport at both ends', () => {
  const building = airport({ construction: { start: 0, end: 1e12 } });
  for (const other of [[], [building]]) {
    const states = [town('Homely', 1000, 0, airport()), town('Works', 200, 60, ...other)];
    travel(states);
    assert.deepEqual(states.map(s => s.resources.commuting), [[], []]);
  }
});

test('no more people fly than the smaller airport has seats for, and upgrades add seats', () => {
  const flown = (level: number) => {
    const states = [town('Homely', 50_000, 0, airport({ upgradeLevel: 3 })), town('Works', 50_000, 3000, airport({ upgradeLevel: level }))];
    travel(states);
    const [l] = states[0].resources.commuting!;
    return l.incomingByAir! + l.outgoingByAir! + l.touristsIn! + l.touristsOut!;
  };
  assert.ok(flown(0) <= AIR_TRAVELLERS_PER_DAY && flown(0) > AIR_TRAVELLERS_PER_DAY * 0.9, `${flown(0)}`);
  assert.ok(flown(2) > flown(0) * 1.5);
});

test('many airports share their seats, and both ends always agree', () => {
  for (const apart of [1, 7]) {
    const states = [[9000, 0], [100, 400], [5000, 100], [0, 50], [3000, 300]].map(([p, f], i) => town(`t${i}`, p, f, airport({ upgradeLevel: i % 4 })));
    const alone = states.map(s => calculateLaborStats(s));
    travel(states, apart).forEach((labor, i) => {
      const links = states[i].resources.commuting!;
      let flown = 0;
      for (const link of links) {
        const back = states.find(s => s.id === link.cityId)!.resources.commuting!.find(l => l.cityId === states[i].id)!;
        assert.equal(link.outgoing, back.incoming);
        assert.equal(link.outgoingByAir, back.incomingByAir);
        assert.equal(link.touristsOut, back.touristsIn);
        assert.ok(link.outgoing >= (link.outgoingByAir ?? 0) && Number.isInteger(link.outgoing));
        flown += link.incomingByAir! + link.outgoingByAir! + link.touristsIn! + link.touristsOut!;
      }
      assert.ok(flown <= AIR_TRAVELLERS_PER_DAY * 2.25);
      assert.ok(labor.employed >= alone[i].employed - 1e-9, 'flying costs no town its jobs');
      assert.equal(labor.commutersOut, links.reduce((n, l) => n + l.outgoing, 0), 'not more than its workers');
      assert.equal(labor.commutersIn, links.reduce((n, l) => n + l.incoming, 0), 'not more than its jobs');
    });
  }
});

test('neighbours with a road mostly drive to work, and a few fly', () => {
  const states = [town('Homely', 1000, 0, airport()), town('Works', 200, 60, airport())];
  travel(states, 1);
  const [l] = states[0].resources.commuting!;
  assert.equal(l.roadDirection, 'east');
  assert.equal(l.outgoingByAir, Math.round(l.outgoing * 0.1));
});

test('sights draw tourists, whose spending brings in tax and opens shops', () => {
  const visit = (...sights: PlacedBuilding[]) => {
    const states = [town('Homely', 1000, 0, airport()), town('Resort', 300, 12, airport(), ...sights)];
    const before = { tax: calculateTaxBreakdown(states[1]).tourists, shops: calculateGrowthBudget(states[1]).commercial };
    travel(states);
    const tax = calculateTaxBreakdown(states[1]);
    assert.ok(Math.abs(tax.total - tax.residents - tax.businesses - tax.tourists - tax.utilityBills - tax.aid - tax.subsidy) < 0.05);
    return { tourists: countTourists(states[1]), before, after: { tax: tax.tourists, shops: calculateGrowthBudget(states[1]).commercial }, states };
  };
  const plain = visit(), resort = visit(put(BuildingType.TOUR_LANDMARK, 2), put(BuildingType.ART_GALLERY, 3));
  assert.equal(plain.tourists, 10);
  assert.equal(resort.tourists, 30);
  assert.equal(resort.before.tax, 0);
  assert.ok(resort.after.tax > 0 && resort.after.shops > resort.before.shops);
  assert.ok(calculateDemandTargets(resort.states[1]).commercial > 0);
});

test('a small airport links air commuters and tourists with a main airport', () => {
  const states = [
    town('Hub', 2000, 0, airport()),
    town('Outpost', 200, 40, put(BuildingType.TRANS_SMALL_AIRPORT, 0)),
  ];
  const [hub, outpost] = travel(states);
  assert.ok(hub.commutersOut > 20, `expected commuters from Hub to Outpost, got ${hub.commutersOut}`);
  assert.equal(outpost.commutersIn, hub.commutersOut);
  const [link] = states[0].resources.commuting!;
  assert.equal(link.outgoingByAir, link.outgoing);
});
