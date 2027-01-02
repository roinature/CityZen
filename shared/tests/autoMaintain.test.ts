import { finishConstruction } from './finishConstruction.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS,
  BuildingType,
  DEFAULT_MAINTENANCE_CATEGORIES,
  CityRoom,
  DEFAULT_TOWN,
  DENSIFIED_ZONE_LEVEL,
  GAME_MS_PER_TICK,
  ZONE_DENSIFY_WAIT_TICKS,
  hasStoodFor,
  MAINTENANCE_CATEGORIES,
  ZoneDensity,
  createEmptyGrid,
  evaluateCityUtilities,
  getCellUtilityCoverage,
  getNextZoneDensity,
  getZoneLevelDef,
  getEffectiveSize,
  getServiceCenter,
  getServiceSeries,
  isCellInServiceRadius,
  isGeneratorBuilding,
  isZone,
  planMaintenance,
  type CityState,
  type PlacedBuilding,
} from '../dist/index.js';

const UTILITIES = ['power', 'water', 'sewage'] as const;

function makeRoom(): CityRoom {
  const room = new CityRoom('c-maintain', 'Fixville', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 5e9;
  return room;
}

/** A half-built planned town with no services at all, and `perHome` people in every home. */
function makeTown(perHome = 6): CityRoom {
  const room = makeRoom();
  room.generateTown({ ...DEFAULT_TOWN, services: false, built: 0.5, seed: 5 });
  const homes = room.state.buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL && b.developmentLevel);
  room.state.resources.population = homes.length * perHome;
  room.state.resources.zonePopulations = homes.map(b => ({
    buildingId: b.id, population: perHome, x: b.position.x, z: b.position.z,
  })) as NonNullable<CityState['resources']['zonePopulations']>;
  room.state.resources.money = 5e9;
  return room;
}

function lotsMissing(state: CityState): number {
  const report = evaluateCityUtilities(state);
  return state.buildings.filter(b => {
    if (!isZone(b.type)) return false;
    const c = getCellUtilityCoverage(report, b.position.x, b.position.z);
    return !c.power || !c.water || !c.sewage;
  }).length;
}

test('planning leaves the city untouched and quotes what building it costs', () => {
  const room = makeTown();
  const before = JSON.stringify(room.state);
  const plan = planMaintenance(room.state, { categories: UTILITIES, budget: room.state.resources.money });
  assert.equal(JSON.stringify(room.state), before);
  assert.equal(plan.cost, plan.actions.reduce((sum, a) => sum + a.cost, 0));

  const result = room.autoMaintain('p1', UTILITIES, room.state.resources.money);
  assert.equal(result.success, true);
  assert.equal(result.cost, plan.cost);
});

test('a town with no services gets every lot connected within capacity, and keeps its buildings', () => {
  const room = makeTown();
  const grown = room.state.buildings.filter(b => b.developmentLevel).map(b => b.id);
  assert.ok(lotsMissing(room.state) > 0);

  room.autoMaintain('p1', MAINTENANCE_CATEGORIES, room.state.resources.money);
  finishConstruction(room.state);

  assert.equal(lotsMissing(room.state), 0);
  const { summary } = evaluateCityUtilities(room.state);
  assert.equal(summary.unpoweredBuildings + summary.brownoutBuildings, 0);
  assert.equal(summary.unwateredBuildings + summary.backedUpBuildings, 0);
  for (const type of [BuildingType.POLICE_STATION, BuildingType.FIRE_STATION, BuildingType.HEALTH_CLINIC]) {
    assert.ok(room.state.buildings.some(b => b.type === type), `expected a ${type}`);
  }
  const left = new Set(room.state.buildings.map(b => b.id));
  assert.ok(grown.every(id => left.has(id)), 'developed lots must never be cleared');
});

test('a second run right away orders nothing twice, even while the first is under construction', () => {
  const room = makeTown();
  room.autoMaintain('p1', UTILITIES, room.state.resources.money);
  const again = planMaintenance(room.state, { categories: UTILITIES, budget: room.state.resources.money });
  assert.deepEqual(again.actions, []);
});

test('the budget and the treasury both cap spending, and skipped work is reported', () => {
  const room = makeTown();
  const plan = planMaintenance(room.state, { categories: UTILITIES, budget: 60e6 });
  assert.ok(plan.cost > 0 && plan.cost <= 60e6);
  assert.equal(plan.limitedByBudget, true);

  room.state.resources.money = 60e6;
  room.autoMaintain('p1', UTILITIES, 5e9);
  assert.ok(room.state.resources.money >= 0);

  const broke = makeTown();
  broke.state.resources.money = 0;
  assert.equal(broke.autoMaintain('p1', UTILITIES, 5e9).success, false);
});

test('only the chosen categories are planned', () => {
  const room = makeTown();
  const plan = planMaintenance(room.state, { categories: ['police'], budget: 5e9 });
  assert.ok(plan.actions.some(a => a.type === BuildingType.POLICE_STATION));
  assert.ok(plan.actions.every(a => a.category === 'police'));
});

test('lots on the far bank get a power line over the river and their own water and sewage works', () => {
  const room = makeRoom();
  for (let z = 0; z < 64; z++) for (const x of [30, 31, 32, 33]) room.state.grid[x][z].terrain = 'water';
  for (const start of [12, 42]) {
    for (let x = start; x < start + 10; x++) {
      room.placeBuilding('p1', { x, z: 30 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
    }
  }
  const { actions } = planMaintenance(room.state, { categories: UTILITIES, budget: 5e9 });
  assert.ok(actions.some(a => a.type === BuildingType.UTILITY_POWER_LINE));
  assert.equal(actions.filter(a => a.type === BuildingType.SEWAGE_PUMP_STATION).length, 2);

  room.autoMaintain('p1', UTILITIES, 5e9);
  finishConstruction(room.state);
  assert.equal(lotsMissing(room.state), 0);
});

test('an overloaded pump is boosted before another one is bought', () => {
  const room = makeRoom();
  room.placeBuilding('p1', { x: 30, z: 30 }, BuildingType.WATER_PUMP_STATION);
  room.placeBuilding('p1', { x: 34, z: 30 }, BuildingType.ENERGY_COAL_PLANT);
  // 23,400 factory jobs, near the limit of one pump station.
  room.unlimitedMoney = true;
  for (let x = 10; x < 50; x++) {
    for (let z = 19; z < 28; z++) room.placeBuilding('p1', { x, z }, BuildingType.ZONE_INDUSTRIAL, ZoneDensity.HIGH);
  }
  for (const b of room.state.buildings) if (isZone(b.type)) b.developmentLevel = 3;
  const { actions } = planMaintenance(room.state, { categories: ['water'], budget: 5e9 });
  assert.ok(actions.some(a => a.kind === 'pump' && a.type === BuildingType.WATER_PUMP_STATION));
  assert.ok(!actions.some(a => a.kind === 'place' && a.type === BuildingType.WATER_PUMP_STATION));
});

test('pipes form a lean network: hardly a pipe could be left out', () => {
  const room = makeTown();
  const lots = room.state.buildings.filter(b => isZone(b.type)).length;
  room.autoMaintain('p1', UTILITIES, room.state.resources.money);
  finishConstruction(room.state);
  const served = (state: CityState) => evaluateCityUtilities(state).summary.unwateredBuildings === 0 && lotsMissing(state) === 0;
  assert.ok(served(room.state));

  const pipes = room.state.buildings.filter(b => b.type === BuildingType.UTILITY_WATER_PIPE);
  assert.ok(pipes.length < lots * 0.45, `${pipes.length} pipes for ${lots} lots`);
  const sample = pipes.filter((_, i) => i % 10 === 0);
  const idle = sample.filter(pipe => served({ ...room.state, buildings: room.state.buildings.filter(b => b !== pipe) }));
  assert.ok(idle.length <= 1, `${idle.length} of ${sample.length} pipes do nothing`);
});

test('one basic police station, fire station and clinic reach across a small town', () => {
  const plan = planMaintenance(makeTown().state, { categories: ['police', 'fire', 'health'], budget: 5e9 });
  for (const category of ['police', 'fire', 'health'] as const) {
    const placed = plan.actions.filter(a => a.kind === 'place' && getServiceSeries(a.type) === category);
    assert.equal(placed.length, 1, `${placed.length} ${category} buildings`);
  }
});

test('police and fire must reach every zone, even with no residents', () => {
  for (const type of [BuildingType.ZONE_RESIDENTIAL, BuildingType.ZONE_COMMERCIAL, BuildingType.ZONE_INDUSTRIAL]) {
    const room = makeRoom();
    for (let x = 4; x < 60; x++) room.placeBuilding('p1', { x, z: 30 }, BuildingType.ROAD_DIRT);
    // Two small districts too far apart for one station, with nothing built on them yet.
    for (const x of [5, 6, 57, 58]) room.placeBuilding('p1', { x, z: 31 }, type, ZoneDensity.LOW);
    const lots = room.state.buildings.filter(b => isZone(b.type));
    assert.equal(lots.length, 4);

    room.autoMaintain('p1', ['police', 'fire', 'health'], 5e9);
    finishConstruction(room.state);
    for (const series of ['police', 'fire']) {
      const stations = room.state.buildings.filter(b => getServiceSeries(b.type) === series);
      assert.ok(lots.every(lot => stations.some(s => isCellInServiceRadius(s, lot.position.x, lot.position.z))), `${series} for ${type}`);
    }
    assert.ok(!room.state.buildings.some(b => getServiceSeries(b.type) === 'health'), 'clinics still follow residents');
    assert.deepEqual(planMaintenance(room.state, { categories: ['police', 'fire'], budget: 5e9 }).actions, []);
  }
});

test('services scatter across town, with their reaches overlapping in the centre', () => {
  const room = makeTown(60); // enough people to fill several of each
  room.autoMaintain('p1', ['fire', 'health'], room.state.resources.money);
  finishConstruction(room.state);
  const homes = room.state.buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL);
  const cx = homes.reduce((sum, b) => sum + b.position.x, 0) / homes.length;
  const cz = homes.reduce((sum, b) => sum + b.position.z, 0) / homes.length;
  homes.sort((a, b) => Math.hypot(a.position.x - cx, a.position.z - cz) - Math.hypot(b.position.x - cx, b.position.z - cz));
  const third = Math.floor(homes.length / 3);
  let inner = 0, outer = 0;

  for (const series of ['fire', 'health']) {
    const stations = room.state.buildings.filter(b => getServiceSeries(b.type) === series);
    assert.ok(stations.length > 1);
    stations.forEach((a, i) => stations.slice(i + 1).forEach(b => {
      const p = getServiceCenter(a), q = getServiceCenter(b);
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 6, `two ${series} buildings are side by side`);
    }));
    const reaching = (home: typeof homes[number]) =>
      stations.filter(s => isCellInServiceRadius(s, home.position.x, home.position.z)).length;
    assert.ok(homes.filter(h => reaching(h) > 0).length > homes.length * 0.85);
    for (const home of homes.slice(0, third)) inner += reaching(home);
    for (const home of homes.slice(-third)) outer += reaching(home);
  }
  assert.ok(inner > outer * 1.15, `centre ${inner / third}, edge ${outer / third}`);
});

/** Two rows of homes and a block of factories, all grown, drawing far more than one clean plant gives. */
function makeIndustrialTown(): CityRoom {
  const room = makeRoom();
  for (let x = 20; x < 36; x++) {
    for (const z of [20, 21]) room.placeBuilding('p1', { x, z }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.HIGH);
  }
  for (let x = 20; x < 36; x++) {
    for (let z = 32; z < 40; z++) room.placeBuilding('p1', { x, z }, BuildingType.ZONE_INDUSTRIAL, ZoneDensity.LOW);
  }
  for (const b of room.state.buildings) if (b.type === BuildingType.ZONE_RESIDENTIAL) b.developmentLevel = 3;
  return room;
}

const CLEAN: readonly BuildingType[] = [
  BuildingType.ENERGY_SOLAR_FARM, BuildingType.ENERGY_WIND_TURBINE, BuildingType.ENERGY_NUCLEAR_PLANT,
];

test('power is clean when the budget and the land allow it, however much the city needs', () => {
  const factories = makeIndustrialTown();
  for (const b of factories.state.buildings) if (b.type === BuildingType.ZONE_INDUSTRIAL) Object.assign(b, { density: ZoneDensity.HIGH, developmentLevel: 3 });
  for (const room of [makeTown(), factories]) {
    const { actions, notes } = planMaintenance(room.state, { categories: UTILITIES, budget: 5e9 });
    const plants = actions.filter(a => a.kind === 'place' && a.type.startsWith('energy_'));
    assert.ok(plants.length > 0);
    assert.ok(plants.every(a => CLEAN.includes(a.type)), plants.map(a => a.type).join());
    assert.equal(notes.power, undefined);
  }
});

test('a tight budget still buys clean power, which costs less than coal for each MW', () => {
  const room = makeIndustrialTown();
  for (const b of room.state.buildings) if (b.type === BuildingType.ZONE_INDUSTRIAL) Object.assign(b, { density: ZoneDensity.HIGH, developmentLevel: 3 });
  const perMW = (type: BuildingType) => BUILDING_DEFS[type].cost / BUILDING_DEFS[type].effects.powerGenerationMW!;
  assert.ok(perMW(BuildingType.ENERGY_SOLAR_FARM) < perMW(BuildingType.ENERGY_COAL_PLANT));
  for (const budget of [20e6, 100e6, 400e6]) {
    const plan = planMaintenance(room.state, { categories: ['power'], budget });
    const plants = plan.actions.filter(a => a.kind === 'place' && a.type.startsWith('energy_'));
    assert.ok(plants.length > 0 && plants.every(a => CLEAN.includes(a.type)), plants.map(a => a.type).join());
    assert.ok(plan.cost <= budget);
  }
});

test('power plants and sewage works go in or beside industry, and leave most of it for factories', () => {
  const room = makeIndustrialTown();
  const lots = room.state.buildings.filter(b => b.type === BuildingType.ZONE_INDUSTRIAL);
  const { actions } = planMaintenance(room.state, { categories: UTILITIES, budget: 5e9 });
  const sited = actions.filter(a => a.type.startsWith('energy_') || a.type.includes('sewage_p') && !a.type.includes('pipe'));
  assert.ok(sited.some(a => !a.type.startsWith('energy_')), 'expected sewage works');
  const used = new Set<string>();
  for (const a of sited) {
    if (a.kind !== 'place') continue;
    const { w, d } = getEffectiveSize(a.type);
    const gap = (p: { x: number; z: number }) => Math.max(
      a.position.x - p.x, p.x - (a.position.x + w - 1), a.position.z - p.z, p.z - (a.position.z + d - 1), 0);
    assert.ok(lots.some(b => gap(b.position) <= 2), `${a.type} at ${a.position.x},${a.position.z} is away from industry`);
    for (const b of lots) if (gap(b.position) === 0) used.add(b.id);
  }
  assert.ok(used.size <= lots.length / 2, `${used.size} of ${lots.length} industrial lots used`);
});

/** A grown town run on an old coal plant and rows of water towers, as if topped up one at a time. */
function makeSprawl(): CityRoom {
  const room = makeRoom();
  const put = (x: number, z: number, type: BuildingType, density?: ZoneDensity) =>
    assert.equal(room.placeBuilding('p1', { x, z }, type, density).success, true, `${type} at ${x},${z}`);
  room.unlimitedMoney = true;
  for (let x = 20; x < 44; x++) for (const z of [20, 21, 23, 24]) put(x, z, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.HIGH);
  for (let x = 20; x < 44; x++) put(x, 22, BuildingType.ROAD_STREET);
  put(26, 17, BuildingType.ENERGY_COAL_PLANT);
  // Over the aquifer in the middle of the map, joined up by touching each other.
  for (let i = 0; i < 14; i++) put(25 + i, 29, BuildingType.WATER_TOWER);
  for (let x = 20; x < 44; x++) put(x, 22, BuildingType.UTILITY_WATER_PIPE);
  for (const z of [23, 24, 25, 26, 27, 28]) put(30, z, BuildingType.UTILITY_WATER_PIPE);
  for (const x of [27, 33]) put(x, 27, BuildingType.UTILITY_POWER_LINE);
  for (const b of room.state.buildings) if (isZone(b.type)) b.developmentLevel = 3;
  room.unlimitedMoney = false;
  finishConstruction(room.state);
  return room;
}

const countOf = (room: CityRoom, type: BuildingType) => room.state.buildings.filter(b => b.type === type).length;
const shortages = (state: CityState) => {
  const { summary } = evaluateCityUtilities(state);
  return summary.unpoweredBuildings + summary.brownoutBuildings + summary.unwateredBuildings;
};

test('modern plants take over from sprawling old ones, which run until the new ones are ready', () => {
  const room = makeSprawl();
  room.state.resources.money = 5e9;
  assert.equal(shortages(room.state), 0);
  const plan = planMaintenance(room.state, { categories: ['power', 'water'], budget: 5e9 });
  assert.ok(plan.refund > 0);
  assert.ok(plan.actions.some(a => a.kind === 'retire' && a.type === BuildingType.ENERGY_COAL_PLANT));
  assert.ok(plan.actions.some(a => a.kind === 'retire' && a.type === BuildingType.WATER_TOWER));

  assert.equal(room.autoMaintain('p1', ['power', 'water'], 5e9).success, true);
  assert.equal(countOf(room, BuildingType.ENERGY_COAL_PLANT), 1, 'old plants stay while the new ones go up');
  assert.deepEqual(planMaintenance(room.state, { categories: ['power', 'water'], budget: 5e9 }).actions, [], 'nothing is ordered twice');

  const money = room.state.resources.money;
  const readyAt = Math.max(...room.state.buildings.map(b => b.retireAt ?? 0));
  assert.ok(readyAt > room.state.clock.gameTimeMs);
  // A town with few builders puts the new ones up a couple at a time, so the old ones may have to run for longer.
  for (let tick = 0; room.state.buildings.some(b => b.retireAt !== undefined); tick++) {
    assert.ok(tick < 500, 'the old plants go in the end');
    assert.equal(shortages(room.state), 0, `short of something at tick ${tick}`);
    room.worldTick({ ...room.state.clock, gameTimeMs: room.state.clock.gameTimeMs + GAME_MS_PER_TICK });
  }
  assert.equal(shortages(room.state), 0);
  assert.equal(countOf(room, BuildingType.ENERGY_COAL_PLANT), 0);
  assert.ok(countOf(room, BuildingType.WATER_TOWER) <= 5);
  assert.ok(countOf(room, BuildingType.ENERGY_SOLAR_FARM) + countOf(room, BuildingType.ENERGY_WIND_TURBINE) >= 1);
  assert.equal(countOf(room, BuildingType.ENERGY_NUCLEAR_PLANT), 0, 'far too big for a town');
  assert.ok(room.state.resources.money > money, 'the refund is paid');
  assert.ok(room.state.buildings.every(b => b.retireAt === undefined));
});

/** A fully grown, high-density town that needs more than half a nuclear plant's output. */
function makeMetropolis(): CityRoom {
  const room = makeRoom();
  room.generateTown({ ...DEFAULT_TOWN, services: false, built: 1, seed: 5 });
  for (const b of room.state.buildings) if (isZone(b.type)) Object.assign(b, { density: ZoneDensity.HIGH, developmentLevel: 3 });
  finishConstruction(room.state);
  room.state.resources.money = 5e9;
  return room;
}
const nuclearIn = (plan: ReturnType<typeof planMaintenance>) =>
  plan.actions.filter(a => a.kind === 'place' && a.type === BuildingType.ENERGY_NUCLEAR_PLANT).length;

test('a large city without power starts on a nuclear plant, and orders only one', () => {
  const room = makeMetropolis();
  room.autoMaintain('p1', UTILITIES, 5e9);
  finishConstruction(room.state);
  assert.equal(shortages(room.state), 0);
  assert.equal(countOf(room, BuildingType.ENERGY_NUCLEAR_PLANT), 1);
  room.state.resources.money = 5e9;
  assert.equal(nuclearIn(planMaintenance(room.state, { categories: UTILITIES, budget: 5e9 })), 0);
});

test('a large city run on small plants moves to nuclear, unless replacing is turned off', () => {
  const room = makeMetropolis();
  room.autoMaintain('p1', ['power'], 2.5e9);
  finishConstruction(room.state);
  const small = () => countOf(room, BuildingType.ENERGY_WIND_TURBINE) + countOf(room, BuildingType.ENERGY_SOLAR_FARM);
  const before = small();
  assert.ok(before > 10);
  assert.equal(countOf(room, BuildingType.ENERGY_NUCLEAR_PLANT), 0);
  const { unpoweredBuildings, brownoutBuildings } = evaluateCityUtilities(room.state).summary;
  assert.equal(unpoweredBuildings + brownoutBuildings, 0);

  room.state.resources.money = 5e9;
  assert.deepEqual(planMaintenance(room.state, { categories: ['power'], budget: 5e9, modernize: false }).actions, []);
  assert.equal(room.autoMaintain('p1', ['power'], 5e9).success, true);
  const readyAt = Math.max(...room.state.buildings.map(b => b.retireAt ?? 0));
  assert.ok(readyAt > room.state.clock.gameTimeMs);
  for (let tick = 0; room.state.clock.gameTimeMs < readyAt; tick++) {
    room.worldTick({ ...room.state.clock, gameTimeMs: room.state.clock.gameTimeMs + GAME_MS_PER_TICK });
    const { summary } = evaluateCityUtilities(room.state);
    assert.equal(summary.unpoweredBuildings + summary.brownoutBuildings, 0, `short of power at tick ${tick}`);
  }
  assert.equal(countOf(room, BuildingType.ENERGY_NUCLEAR_PLANT), 1);
  assert.ok(small() < before / 2, `${small()} of ${before} small plants left`);
});

test('the budget quoted for a nuclear plant really does buy one', () => {
  const room = makeMetropolis();
  for (const categories of [['power'], UTILITIES] as const) {
    const plan = planMaintenance(room.state, { categories, budget: 5e8 });
    assert.equal(nuclearIn(plan), 0);
    const quoted = Number(/With \$([\d.]+) billion/.exec(plan.notes.power ?? '')?.[1]);
    assert.ok(quoted > 0, plan.notes.power);
    assert.equal(nuclearIn(planMaintenance(room.state, { categories, budget: quoted * 1e9 })), 1, `at $${quoted} billion`);
  }
});

test('nothing is taken down when replacing is turned off, or when it cannot be paid for', () => {
  const room = makeSprawl();
  const retired = (options: { budget: number; modernize?: boolean }) =>
    planMaintenance(room.state, { categories: ['power', 'water'], ...options }).actions.filter(a => a.kind === 'retire');
  assert.deepEqual(retired({ budget: 5e9, modernize: false }), []);
  assert.deepEqual(retired({ budget: 1e6 }), []);
});

test('a growing city is not given ever more small plants', () => {
  const room = makeTown();
  for (let year = 0; year < 6; year++) {
    room.state.resources.money = 1e9;
    room.autoMaintain('p1', UTILITIES, 1e9);
    finishConstruction(room.state);
    assert.equal(shortages(room.state), 0);
    const grown = room.state.buildings.filter(b => isZone(b.type));
    grown.forEach((b, i) => { if (i % 3 === year % 3) b.developmentLevel = Math.min(3, (b.developmentLevel ?? 0) + 1); });
  }
  const small = [BuildingType.ENERGY_SOLAR_FARM, BuildingType.ENERGY_WIND_TURBINE, BuildingType.WATER_TOWER];
  // Real turbines and solar farms are small: ten or so run a town of this size.
  assert.ok(small.reduce((sum, type) => sum + countOf(room, type), 0) <= 12);
});

test('a small budget is shared between the services instead of all going to the first', () => {
  const room = makeTown();
  const { actions } = planMaintenance(room.state, { categories: ['police', 'fire', 'health'], budget: 60e6 });
  for (const category of ['police', 'fire', 'health']) assert.ok(actions.some(a => a.category === category), category);
});

test('water towers without electricity are wired up before any more are bought', () => {
  const room = makeSprawl();
  // One tower is enough for 9,600 residents, but only with electricity.
  room.state.buildings = room.state.buildings.filter(b => b.type !== BuildingType.WATER_TOWER || b.position.x === 30);
  const lines = room.state.buildings.filter(b => b.type === BuildingType.UTILITY_POWER_LINE);
  for (const line of lines) room.demolishBuilding(line.position, 'power');
  assert.ok(shortages(room.state) > 0);
  const { actions } = planMaintenance(room.state, { categories: ['water'], budget: 5e9, modernize: false });
  assert.ok(actions.some(a => a.type === BuildingType.UTILITY_POWER_LINE));
  assert.ok(!actions.some(a => a.kind === 'place' && a.type === BuildingType.WATER_TOWER));
});

test('when power is short of money, water and sewage still get their share', () => {
  const room = makeTown();
  for (const b of room.state.buildings) if (isZone(b.type)) b.developmentLevel = 2;
  room.state.resources.money = 60e6;
  room.autoMaintain('p1', UTILITIES, 60e6);
  finishConstruction(room.state);
  const { summary } = evaluateCityUtilities(room.state);
  assert.ok(summary.powerGenerationMW > 0 && summary.waterSupplyM3 > 0 && summary.sewageCapacityM3 > 0);
});

test('a service is upgraded only for enough people to be worth its price', () => {
  const upgradesFor = (extra: number) => {
    const room = makeRoom();
    room.placeBuilding('p1', { x: 30, z: 32 }, BuildingType.HEALTH_CLINIC);
    for (let x = 26; x < 36; x++) room.placeBuilding('p1', { x, z: 30 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.HIGH);
    finishConstruction(room.state);
    const homes = room.state.buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL);
    for (const b of homes) b.developmentLevel = 3;
    const capacity = BUILDING_DEFS[BuildingType.HEALTH_CLINIC].effects.maslowContributions![0].capacityServed;
    room.state.resources.population = capacity + extra;
    room.state.resources.zonePopulations = homes.map(b => ({
      buildingId: b.id, population: (capacity + extra) / homes.length, x: b.position.x, z: b.position.z,
    })) as NonNullable<CityState['resources']['zonePopulations']>;
    return planMaintenance(room.state, { categories: ['health'], budget: 5e9 }).actions.length;
  };
  assert.equal(upgradesFor(20), 0, 'twenty people are not worth millions');
  assert.ok(upgradesFor(2000) > 0);
});

/** A serviced town where every lot is fully grown and the homes are full, so people want more of everything. */
function makeGrownTown(density: ZoneDensity): CityRoom {
  const room = makeTown();
  for (const b of room.state.buildings) if (isZone(b.type)) Object.assign(b, { density, developmentLevel: 3, developedAt: -1000 }); // Long since built.
  room.autoMaintain('p1', UTILITIES, 5e9);
  finishConstruction(room.state);
  const homes = room.state.buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL);
  const perHome = getZoneLevelDef(BuildingType.ZONE_RESIDENTIAL, density, 3).populationCapacity;
  Object.assign(room.state.resources, {
    money: 5e9, happiness: 80, population: homes.length * perHome,
    demand: { residential: 1, commercial: 1, industrial: 1 },
  });
  return room;
}

const densified = (plan: ReturnType<typeof planMaintenance>) => plan.actions.filter(a => a.kind === 'densify');

test('the next density always has room for everyone in a fully grown lot', () => {
  for (const type of [BuildingType.ZONE_RESIDENTIAL, BuildingType.ZONE_COMMERCIAL, BuildingType.ZONE_INDUSTRIAL] as const) {
    for (const density of [ZoneDensity.LOW, ZoneDensity.MEDIUM]) {
      const next = getNextZoneDensity({ type, density, developmentLevel: 3 })!;
      const old = getZoneLevelDef(type, density, 3), now = getZoneLevelDef(type, next, DENSIFIED_ZONE_LEVEL);
      assert.ok(now.populationCapacity + now.jobs > old.populationCapacity + old.jobs, `${type} ${density}`);
    }
    assert.equal(getNextZoneDensity({ type, density: ZoneDensity.LOW, developmentLevel: 2 }), null);
    assert.equal(getNextZoneDensity({ type, density: ZoneDensity.HIGH, developmentLevel: 3 }), null);
  }
});

test('grown zones move up a density in place, only when asked, at the quoted price', () => {
  const room = makeGrownTown(ZoneDensity.LOW);
  assert.equal(densified(planMaintenance(room.state, { categories: UTILITIES, budget: 5e9 })).length, 0);

  const categories = [...UTILITIES, 'zones'] as const;
  const plan = planMaintenance(room.state, { categories, budget: 5e9, modernize: false });
  const ids = new Set(densified(plan).map(a => a.buildingId));
  assert.ok(ids.size > 0);
  const before = room.state.buildings.filter(b => isZone(b.type)).map(b => b.id);
  const result = room.autoMaintain('p1', categories, 5e9, false);
  assert.equal(result.cost, plan.cost);
  assert.equal(room.state.resources.money, 5e9 - plan.cost);
  for (const b of room.state.buildings) {
    if (!isZone(b.type)) continue;
    assert.equal(b.density, ids.has(b.id) ? ZoneDensity.MEDIUM : ZoneDensity.LOW);
    assert.equal(b.developmentLevel, 3, 'a grown lot never drops back a level');
  }
  const left = new Set(room.state.buildings.map(b => b.id));
  assert.ok([...ids].every(id => left.has(id) && before.includes(id)));
  finishConstruction(room.state);
  assert.equal(shortages(room.state), 0);
});

test('a grown lot stands for a good while before it is moved up a density', () => {
  const room = makeGrownTown(ZoneDensity.LOW);
  const plan = () => planMaintenance(room.state, { categories: ['zones'], budget: 5e9, modernize: false });
  for (const b of room.state.buildings) if (isZone(b.type)) b.developedAt = room.state.tick - ZONE_DENSIFY_WAIT_TICKS + 1;
  assert.equal(plan().actions.length, 0);
  assert.match(plan().notes.zones ?? '', /stand for a while/);
  room.state.tick++;
  assert.ok(densified(plan()).length > 0);

  // The wait starts again once the work on a lot is over.
  const { buildingId } = densified(plan())[0];
  room.autoMaintain('p1', ['zones'], 5e9, false);
  const lot = room.state.buildings.find(b => b.id === buildingId)!;
  assert.equal(lot.density, ZoneDensity.MEDIUM);
  const now = { ...room.state, tick: room.state.tick + 1000, clock: { ...room.state.clock, gameTimeMs: lot.construction!.end } };
  assert.ok(!hasStoodFor(lot, 1, now));
});

test('lots beside one that has moved up already are next', () => {
  const room = makeGrownTown(ZoneDensity.LOW);
  const zones = room.state.buildings.filter(b => isZone(b.type));
  const beside = (a: PlacedBuilding, b: PlacedBuilding) => a.type === b.type
    && Math.abs(a.position.x - b.position.x) + Math.abs(a.position.z - b.position.z) === 1;
  // One far out, where the middle of town would otherwise come first.
  const first = zones.filter(b => zones.some(other => beside(b, other))).sort((a, b) => a.position.x - b.position.x)[0];
  first.density = ZoneDensity.MEDIUM;
  const [next] = densified(planMaintenance(room.state, { categories: ['zones'], budget: 5e9, modernize: false }));
  assert.ok(beside(first, zones.find(b => b.id === next.buildingId)!));
});

test('grown zones wait for demand, happiness and utilities, and say so', () => {
  const plan = (change: (room: CityRoom) => void) => {
    const room = makeGrownTown(ZoneDensity.MEDIUM);
    change(room);
    const result = planMaintenance(room.state, { categories: ['zones'], budget: 5e9, modernize: false });
    assert.equal(result.actions.length, 0);
    return result.notes.zones ?? '';
  };
  assert.match(plan(r => { r.state.resources.demand = { residential: 0, commercial: 0, industrial: 0 }; }), /demand/);
  assert.match(plan(r => { r.state.resources.happiness = 20; }), /unhappy/);
  assert.match(plan(r => { for (const b of r.state.buildings) if (isZone(b.type)) b.developmentLevel = 2; }), /fully grown/);
  assert.match(plan(r => {
    for (const b of r.state.buildings.filter(b => isGeneratorBuilding(b.type))) r.demolishBuilding(b.position);
  }), /need power/);
});

test('without the utilities ticked, zones only use what the networks can spare', () => {
  const room = makeGrownTown(ZoneDensity.MEDIUM);
  const plan = planMaintenance(room.state, { categories: ['zones'], budget: 5e9, modernize: false });
  assert.ok(plan.actions.every(a => a.kind === 'densify'));
  if (plan.actions.length) room.autoMaintain('p1', ['zones'], 5e9, false);
  finishConstruction(room.state); // Its crews are free for more.
  assert.equal(shortages(room.state), 0);

  const all = planMaintenance(room.state, { categories: [...UTILITIES, 'zones'], budget: 5e9, modernize: false });
  assert.ok(densified(all).length > 0);
});

test('a small budget upgrades the zones it can pay for', () => {
  const room = makeGrownTown(ZoneDensity.LOW);
  const full = densified(planMaintenance(room.state, { categories: ['zones'], budget: 5e9, modernize: false }));
  const budget = full[0].cost * 3;
  const plan = planMaintenance(room.state, { categories: ['zones'], budget, modernize: false });
  assert.equal(plan.actions.length, 3);
  assert.equal(plan.limitedByBudget, true);
});

/** A street from `from` to `to` along z = 32, lined with grown lots, every home full and `demand` for everything. */
function makeStreetTown(from: number, to: number, demand: number): CityRoom {
  const room = makeRoom();
  for (let x = from; x < to; x++) room.placeBuilding('p1', { x, z: 32 }, BuildingType.ROAD_STREET, undefined, 'EW');
  for (let x = 20; x < 44; x++) {
    for (const z of [30, 31, 33, 34]) {
      room.placeBuilding('p1', { x, z }, x < 26 ? BuildingType.ZONE_INDUSTRIAL : x < 30 ? BuildingType.ZONE_COMMERCIAL : BuildingType.ZONE_RESIDENTIAL);
    }
  }
  finishConstruction(room.state);
  for (const b of room.state.buildings) if (isZone(b.type)) b.developmentLevel = 3;
  const homes = room.state.buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL);
  const people = homes.map(b => ({
    buildingId: b.id, population: getZoneLevelDef(b.type as never, b.density, 3).populationCapacity, x: b.position.x, z: b.position.z,
  }));
  room.state.resources.zonePopulations = people as NonNullable<CityState['resources']['zonePopulations']>;
  room.state.resources.population = people.reduce((sum, p) => sum + p.population, 0);
  room.state.resources.demand = { residential: demand, commercial: demand, industrial: demand };
  return room;
}

const zonedLots = (plan: ReturnType<typeof planMaintenance>) =>
  plan.actions.filter(a => a.kind === 'place' && isZone(a.type));

test('zoning is on by default and zones more land the stronger the demand', () => {
  assert.ok(DEFAULT_MAINTENANCE_CATEGORIES.includes('zoning'));
  const weak = zonedLots(planMaintenance(makeStreetTown(2, 62, 0.1).state, { categories: ['zoning'], budget: 5e9 }));
  const strong = zonedLots(planMaintenance(makeStreetTown(2, 62, 1).state, { categories: ['zoning'], budget: 5e9 }));
  assert.ok(weak.length > 0);
  assert.ok(strong.length > weak.length, `${strong.length} lots at full demand, ${weak.length} at low demand`);

  const none = planMaintenance(makeStreetTown(2, 62, -0.5).state, { categories: ['zoning'], budget: 5e9 });
  assert.equal(none.actions.length, 0);
  assert.match(none.notes.zoning ?? '', /no demand/);
});

test('automatic zoning skips dirt roads and dirt roundabouts', () => {
  const room = makeStreetTown(2, 62, 1);
  for (const b of room.state.buildings) {
    if (b.type === BuildingType.ROAD_STREET) b.type = BuildingType.ROAD_DIRT;
  }
  assert.ok(room.placeBuilding('p1', { x: 29, z: 17 }, BuildingType.ROAD_DIRT).success);
  assert.ok(room.placeBuilding('p1', { x: 30, z: 16 }, BuildingType.ROAD_ROUNDABOUT).success);
  assert.ok(room.state.buildings.some(b => b.type === BuildingType.ROAD_ROUNDABOUT_DIRT));
  finishConstruction(room.state);
  const run = () => planMaintenance(room.state, { categories: ['zoning'], budget: 5e9 });
  const dirtOnly = run();
  assert.equal(dirtOnly.actions.length, 0);
  assert.match(dirtOnly.notes.zoning ?? '', /paved road/);

  for (let x = 2; x < 62; x++) {
    assert.ok(room.placeBuilding('p1', { x, z: 48 }, BuildingType.ROAD_STREET, undefined, 'EW').success);
  }
  finishConstruction(room.state);
  const lots = zonedLots(run());
  assert.ok(lots.length > 0);
  assert.ok(lots.every(lot => lot.kind === 'place' && Math.abs(lot.position.z - 48) <= 2));
});

test('zoning keeps homes away from industry and leaves lots that are still to grow to take the demand first', () => {
  const room = makeStreetTown(2, 62, 1);
  const plan = planMaintenance(room.state, { categories: ['zoning'], budget: 5e9 });
  const industry = room.state.buildings.filter(b => b.type === BuildingType.ZONE_INDUSTRIAL);
  for (const lot of zonedLots(plan)) {
    if (lot.type !== BuildingType.ZONE_RESIDENTIAL || lot.kind !== 'place') continue;
    assert.ok(industry.every(b => Math.abs(b.position.x - lot.position.x) > 1 || Math.abs(b.position.z - lot.position.z) > 2));
  }

  // Once zoned, the new lots count towards the demand and a second plan zones nothing more.
  room.autoMaintain('p1', ['zoning'], 5e9);
  const again = planMaintenance(room.state, { categories: ['zoning'], budget: 5e9 });
  assert.equal(zonedLots(again).length, 0);
});

test('zoning never takes more than a share of the free land', () => {
  const room = makeStreetTown(2, 62, 1);
  // Water covers all but a strip of the map.
  room.state.grid.forEach((column, x) => column.forEach((cell, z) => {
    if (!cell.buildingId && (z < 28 || z > 36 || x < 10 || x > 54)) cell.terrain = 'water';
  }));
  const plan = planMaintenance(room.state, { categories: ['zoning'], budget: 5e9 });
  const free = room.state.grid.flat().filter(c => !c.buildingId && !c.terrain).length;
  const most = Math.max(0, free - 0.15 * room.state.grid.length ** 2) * 0.1;
  assert.ok(zonedLots(plan).length <= Math.ceil(most) + 3);
});

test('once the roadside land is used up, zoning lays out new streets joined to the roads, and building them works', () => {
  const room = makeStreetTown(18, 46, 1);
  const plan = planMaintenance(room.state, { categories: ['zoning'], budget: 5e9 });
  const streets = plan.actions.filter(a => a.kind === 'place' && a.type === BuildingType.ROAD_STREET);
  assert.ok(streets.length > 0);
  assert.ok(streets.every(a => a.kind === 'place' && a.orientation));

  const result = room.autoMaintain('p1', ['zoning'], 5e9);
  assert.equal(result.success, true);
  finishConstruction(room.state);
  const lots = room.state.buildings.filter(b => isZone(b.type));
  assert.equal(lots.length, 24 * 4 + zonedLots(plan).length);
  assert.ok(lots.every(b => b.density === ZoneDensity.MEDIUM));

  // Every street is reachable from the first one.
  const roads = new Map(room.state.buildings.filter(b => b.type === BuildingType.ROAD_STREET).map(b => [`${b.position.x},${b.position.z}`, b]));
  const reached = new Set(['18,32']);
  for (const key of reached) {
    const [x, z] = key.split(',').map(Number);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = `${x + dx},${z + dz}`;
      if (roads.has(next)) reached.add(next);
    }
  }
  assert.equal(reached.size, roads.size);
});
