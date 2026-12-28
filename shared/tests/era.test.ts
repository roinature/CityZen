import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BuildingType, CityRoom, DEFAULT_TOWN, MAINTENANCE_CATEGORIES, TOWN_CHARACTERS, TOWN_CHARACTER_KNOBS, agentMessages, agentSystemPrompt,
  applyCultureToCity, chooseRemoteStarterHub, createEmptyGrid, evaluateCityUtilities, executeAgentPlan, formatMoney, formatYearly,
  planMaintenance, planTown, setCurrencySymbol, type CityState, type CultureConfig, type EdgeConnection,
} from '../dist/index.js';
import { finishConstruction } from './finishConstruction.ts';

const ROME = JSON.parse(readFileSync(new URL('../../dlc/roman-times/pack.json', import.meta.url), 'utf8')).cultures[0] as CultureConfig;
const MODERN: CultureConfig = { id: 'modern', name: 'Modern' };
const banned = new Set<BuildingType>(ROME.disabledBuildings);
const modernIn = (types: Iterable<BuildingType>) => [...new Set(types)].filter(t => banned.has(t));

/** A border with a highway, a street and electrified track running over it. */
const NEIGHBOR: EdgeConnection = {
  direction: 'north', positions: [20, 21, 22, 40],
  roadTypes: [BuildingType.ROAD_HIGHWAY, BuildingType.ROAD_HIGHWAY, BuildingType.ROAD_HIGHWAY, BuildingType.ROAD_STREET],
  rails: [30], railTypes: [BuildingType.RAIL_ELECTRIFIED],
};

function room(culture: CultureConfig): CityRoom {
  const town = new CityRoom('era', 'Town', 'p1', 'Mayor');
  applyCultureToCity(town.state, culture);
  return town;
}

afterEach(() => setCurrencySymbol());

test('money is shown in the era\'s currency, and in dollars by default', () => {
  assert.equal(formatMoney(75e6), '$75M');
  setCurrencySymbol('Æ');
  assert.equal(formatMoney(75e6), 'Æ75M');
  assert.equal(formatMoney(-45), '−Æ45');
  assert.match(formatYearly(1), /^Æ/);
  assert.doesNotMatch(agentSystemPrompt('advisor'), /\$|dollar/);
  setCurrencySymbol('<img src=x onerror=1>');
  assert.doesNotMatch(formatMoney(5), /[<>"'&]/, 'a cart cannot put markup into prices');
  setCurrencySymbol(undefined);
  assert.equal(formatMoney(45), '$45');
});

test('the town planner lays out Roman towns with nothing Rome lacks', () => {
  for (const character of TOWN_CHARACTERS) {
    const settings = { ...DEFAULT_TOWN, ...TOWN_CHARACTER_KNOBS[character], character, parking: 0.6, seed: 7 };
    const modern = planTown(createEmptyGrid(), settings, 't', 'p1', [NEIGHBOR]);
    assert.ok(modernIn(modern.buildings.map(b => b.type)).length >= 4, `${character}: a modern plan has modern things`);

    const town = room(ROME);
    town.generateTown(settings, [NEIGHBOR]);
    const types = town.state.buildings.map(b => b.type);
    assert.deepEqual(modernIn(types), [], character);
    for (const type of [BuildingType.WATER_TOWER, BuildingType.SEWAGE_PUMP_STATION, BuildingType.UTILITY_WATER_PIPE, BuildingType.POLICE_STATION]) {
      assert.ok(types.includes(type), `${character}: still has a ${type}`);
    }
    // The neighbour's highway goes on as one street, at its middle lane.
    const streets = new Set(town.state.buildings.filter(b => b.type === BuildingType.ROAD_STREET).map(b => b.id));
    const crossing = [20, 21, 22].filter(x => streets.has(town.state.grid[x][0].buildingId ?? ''));
    assert.deepEqual(crossing, [21], character);
    // Every id on the grid is a building that is there.
    const ids = new Set(town.state.buildings.map(b => b.id));
    assert.ok(town.state.grid.flat().every(c => [c.buildingId, c.railId, c.powerLineId, c.waterPipeId].every(id => !id || ids.has(id))));
    // Nothing waits for electricity it cannot have.
    finishConstruction(town.state);
    assert.equal(evaluateCityUtilities(town.state).summary.unpoweredBuildings, 0);
  }
});

test('a modern era leaves the town planner\'s towns as they were', () => {
  const plain = planTown(createEmptyGrid(), DEFAULT_TOWN, 't', 'p1', [NEIGHBOR]);
  const town = room(MODERN);
  assert.deepEqual(planTown(createEmptyGrid(), DEFAULT_TOWN, 't', 'p1', [NEIGHBOR], town.state), plain);
});

test('Auto maintain serves a Roman town without modern works', () => {
  const town = room(ROME);
  town.generateTown({ ...DEFAULT_TOWN, services: false });
  const options = { categories: MAINTENANCE_CATEGORIES, budget: 5e9 };
  const plan = planMaintenance(town.state, options);
  const placed = plan.actions.flatMap(a => a.kind === 'place' ? [a.type] : []);
  assert.deepEqual(modernIn(placed), []);
  assert.ok(!plan.actions.some(a => a.category === 'power'));
  assert.equal(plan.notes.power, undefined);
  assert.ok(placed.includes(BuildingType.UTILITY_WATER_PIPE) && placed.includes(BuildingType.UTILITY_SEWAGE_PIPE));

  applyCultureToCity(town.state, MODERN);
  assert.ok(planMaintenance(town.state, options).actions.some(a => a.category === 'power'), 'the same town needs power when modern');

  applyCultureToCity(town.state, ROME);
  town.setUnlimitedMoney(true);
  assert.ok(town.autoMaintain('p1', MAINTENANCE_CATEGORIES, 5e9).success);
  assert.deepEqual(modernIn(town.state.buildings.map(b => b.type)), []);
  finishConstruction(town.state);
  const { summary } = evaluateCityUtilities(town.state);
  assert.equal(summary.unwateredBuildings + summary.backedUpBuildings, 0);
});

test('an era with electricity but no nuclear plants makes do with the others', () => {
  const town = room({ id: 'steam', name: 'Steam', disabledBuildings: [BuildingType.ENERGY_NUCLEAR_PLANT, BuildingType.ENERGY_SOLAR_FARM, BuildingType.ENERGY_WIND_TURBINE] });
  town.generateTown({ ...DEFAULT_TOWN, services: false, built: 1 });
  const plan = planMaintenance(town.state, { categories: ['power'], budget: 50e9 });
  const plants = new Set(plan.actions.flatMap(a => a.kind === 'place' && a.type !== BuildingType.UTILITY_POWER_LINE ? [a.type] : []));
  assert.deepEqual([...plants], [BuildingType.ENERGY_COAL_PLANT]);
});

test('the AI mayor is offered, and allowed, only what the era has', () => {
  const town = room(ROME);
  town.generateTown(DEFAULT_TOWN);
  const system = agentMessages(town.state, 'advisor', '')[0].content;
  for (const type of banned) assert.ok(!new RegExp(`\\b${type}\\b`).test(system), `offers ${type}`);
  assert.doesNotMatch(system, /highway|power line/);
  assert.match(system, /police_station/);
  assert.match(agentMessages(room(MODERN).state, 'advisor', '')[0].content, /energy_nuclear_plant.*highway/s);
  // The transport planner has only a bus depot to build, so none in Rome.
  const seat = { intro: 'You plan.', department: 'planning' as const };
  assert.doesNotMatch(agentSystemPrompt('advisor', { seat, era: town.state }), /"op":"build"|undefined/);

  const sent: string[] = [];
  const target = { city: () => town.state as CityState, unlimitedMoney: true, command: (op: string) => { sent.push(op); return { success: true }; } };
  const results = executeAgentPlan({ summary: '', steps: [
    { op: 'build', type: BuildingType.ENERGY_WIND_TURBINE },
    { op: 'road', to: { x: 5, z: 5 }, kind: 'highway' },
  ] }, target);
  assert.deepEqual(results.map(r => r.ok), [false, false]);
  assert.match(results[0].detail, /in this era/);
  assert.deepEqual(sent, []);
});

test('towns are not founded round a ferry or airport where the era has neither', () => {
  assert.equal(chooseRemoteStarterHub(createEmptyGrid())?.kind, 'small_airport');
  assert.equal(chooseRemoteStarterHub(createEmptyGrid(), room(ROME).state), null);
});

test('changing era lifts what the last one forbade', () => {
  const { state } = room(ROME);
  assert.equal(state.disabledBuildings?.length, banned.size);
  applyCultureToCity(state, MODERN);
  assert.equal(state.disabledBuildings, undefined);
  assert.equal(state.eraRules, undefined);
});
