import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS,
  BuildingType,
  CityRoom,
  DEFAULT_AGENT_LIMITS,
  MAX_AGENT_STEPS,
  ZONE_DENSITY_COSTS,
  ZoneDensity,
  agentBriefing,
  agentMessages,
  createEmptyGrid,
  executeAgentPlan,
  findBuildSite,
  findZoneLots,
  getEffectiveTaxRates,
  parseAgentPlan,
  planMaintenance,
  type AgentCommandTarget,
} from '../dist/index.js';

/** A street with homes on one side and open land on the other. */
function makeRoom(): CityRoom {
  const room = new CityRoom('c-agent', 'Agentville', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 5e9;
  room.unlimitedMoney = true;
  for (let x = 20; x < 40; x++) room.placeBuilding('p1', { x, z: 30 }, BuildingType.ROAD_STREET, undefined, 'EW');
  for (let x = 20; x < 40; x++) room.placeBuilding('p1', { x, z: 29 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
  for (const b of room.state.buildings) delete b.construction;
  room.unlimitedMoney = false;
  return room;
}

/** Runs commands the way the game's host does, straight on the room. */
function target(room: CityRoom): AgentCommandTarget & { ops: string[] } {
  const ops: string[] = [];
  return {
    ops,
    unlimitedMoney: false,
    city: () => room.state,
    command(op, args) {
      ops.push(op);
      switch (op) {
        case 'maintain': return room.autoMaintain('p1', args.categories as never, Number(args.budget), args.modernize !== false, undefined, args.keepSolvent === true);
        case 'tax': return room.setTaxRates(args.taxRates as never);
        case 'place': return room.placeBuilding('p1', args.position as never, args.type as BuildingType);
        case 'placeBatch': return room.placeBuildings('p1', args as never);
        case 'loanTake': return room.takeLoan(Number(args.amount), Number(args.termDays));
        default: return { success: false, error: `unhandled ${op}` };
      }
    },
  };
}

test('reads a plan out of a chatty answer, fences and thinking included', () => {
  const raw = `<think>The town has no power.</think>
Here is my plan:
\`\`\`json
{"summary":"Power first","steps":[
  {"op":"maintain","categories":["power","water"],"budgetShare":50,"why":"Lots have no power"},
  {"op":"setTaxes","residential":40},
  {"op":"build","type":"police_station","near":{"x":"30","z":28}},
  {"op":"teleport"},
  {"action":"wait"}
]}
\`\`\``;
  const { plan, problems } = parseAgentPlan(raw);
  assert.ok(plan);
  assert.equal(plan.summary, 'Power first');
  assert.deepEqual(plan.steps.map(s => s.op), ['maintain', 'setTaxes', 'build', 'wait']);
  assert.deepEqual(plan.steps[0], { op: 'maintain', categories: ['power', 'water'], budgetShare: 0.5, why: 'Lots have no power' });
  assert.deepEqual(plan.steps[1], { op: 'setTaxes', residential: 25 }, 'rates are held to the game\'s range');
  assert.deepEqual(plan.steps[2], { op: 'build', type: BuildingType.POLICE_STATION, near: { x: 30, z: 28 } });
  assert.deepEqual(problems, ['Step 4: unknown op "teleport"']);
});

test('refuses what the model may not do, and answers that are no plan at all', () => {
  assert.deepEqual(parseAgentPlan('I think you should build more roads.'), { plan: null, problems: ['The answer had no readable JSON plan'] });
  const { plan, problems } = parseAgentPlan(JSON.stringify({
    summary: '',
    steps: [{ op: 'build', type: 'road_highway' }, { op: 'maintain', categories: ['rockets'] }, { op: 'takeLoan', amount: 1_234_567, termDays: 31 }],
  }));
  assert.deepEqual(plan!.steps.map(s => s.op), ['takeLoan']);
  const loan = plan!.steps[0] as { amount: number };
  assert.equal(loan.amount % 500_000, 0, 'loan amounts are rounded to what the bank lends in');
  assert.equal(problems.length, 2);
  const long = parseAgentPlan(JSON.stringify({ summary: 's', steps: Array.from({ length: 12 }, () => ({ op: 'wait' })) }));
  assert.equal(long.plan!.steps.length, MAX_AGENT_STEPS);
});

test('the briefing tells the model what it needs, ids included', () => {
  const room = makeRoom();
  const survey = planMaintenance(room.state, { categories: ['power', 'police'], budget: Infinity });
  const text = agentBriefing(room.state, survey);
  assert.match(text, /TOWN "Agentville"/);
  assert.match(text, /Zoned lots: residential 20/);
  assert.match(text, /Auto maintain survey/);
  assert.match(text, /power: \$[\d.]+[KMB]: /);
  const [system, user] = agentMessages(room.state, 'autopilot', '  ', survey);
  assert.match(system.content, /AUTOPILOT/);
  assert.match(user.content, /Keep the town growing/, 'an empty goal falls back to a sensible one');
});

test('finds an open roadside site for a building, near where it was asked for', () => {
  const room = makeRoom();
  const near = findBuildSite(room.state, BuildingType.POLICE_STATION, { x: 38, z: 33 })!;
  const { w, d } = BUILDING_DEFS[BuildingType.POLICE_STATION].size;
  assert.ok(near);
  assert.equal(near.z, 31, 'across the street from the homes, beside the road');
  assert.ok(near.x + w / 2 > 30, 'towards where it was asked for');
  for (let x = near.x; x < near.x + w; x++) for (let z = near.z; z < near.z + d; z++) assert.equal(room.state.grid[x][z].buildingId, null);
});

test('carries out a plan step by step within the player\'s limits', () => {
  const room = makeRoom();
  const t = target(room);
  const { plan } = parseAgentPlan(JSON.stringify({
    summary: 'Get going',
    steps: [
      { op: 'maintain', categories: ['power'], budgetShare: 1 },
      { op: 'setTaxes', commercial: 11 },
      { op: 'build', type: 'fire_station' },
      { op: 'takeLoan', amount: 5_000_000, termDays: 30 },
      { op: 'upgrade', buildingId: 'nope' },
    ],
  }));
  const moneyBefore = room.state.resources.money;
  const results = executeAgentPlan(plan!, t, { ...DEFAULT_AGENT_LIMITS, maxSpendShare: 0.5, allowLoans: false, keepSolvent: false });
  assert.deepEqual(results.map(r => r.ok), [true, true, true, false, false], results.map(r => r.detail).join(' | '));
  assert.match(results[3].detail, /not allowed/);
  assert.deepEqual(t.ops, ['maintain', 'tax', 'place'], 'a refused step never reaches the game');
  assert.ok(room.state.buildings.some(b => b.type.startsWith('energy_')), 'a power plant is on order');
  assert.equal(getEffectiveTaxRates(room.state.resources).commercial, 11);
  assert.ok(room.state.buildings.some(b => b.type === BuildingType.FIRE_STATION));
  assert.ok(moneyBefore - room.state.resources.money <= moneyBefore * 0.5 + BUILDING_DEFS[BuildingType.FIRE_STATION].cost,
    'maintenance kept to the spending limit');
});

test('a building over the spending limit is turned down before anything is placed', () => {
  const room = makeRoom();
  room.state.resources.money = BUILDING_DEFS[BuildingType.ENERGY_NUCLEAR_PLANT].cost;
  const t = target(room);
  const [result] = executeAgentPlan({ summary: '', steps: [{ op: 'build', type: BuildingType.ENERGY_NUCLEAR_PLANT }] }, t,
    { ...DEFAULT_AGENT_LIMITS, maxSpendShare: 0.5 });
  assert.equal(result.ok, false);
  assert.match(result.detail, /over the spending limit/);
  assert.deepEqual(t.ops, []);
});

test('zones a kind of land along the paved roads nearest where it was asked for', () => {
  const room = makeRoom();
  const { plan, problems } = parseAgentPlan(JSON.stringify({
    summary: 'Shops',
    steps: [{ op: 'zone', kind: 'zone_commercial', lots: 99, near: { x: 36, z: 32 } }, { op: 'zone', kind: 'farm' }],
  }));
  assert.deepEqual(plan!.steps, [{ op: 'zone', kind: 'commercial', lots: 40, density: ZoneDensity.MEDIUM, near: { x: 36, z: 32 } }]);
  assert.equal(problems.length, 1, 'an unknown kind is refused');

  const lots = findZoneLots(room.state, BuildingType.ZONE_COMMERCIAL, ZoneDensity.MEDIUM, 6, { x: 36, z: 32 });
  assert.equal(lots.length, 6);
  for (const { x, z } of lots) {
    assert.ok(z === 31 || z === 32, 'within reach of the street, on the open side');
    assert.ok(x >= 33, 'towards where it was asked for');
  }

  const t = target(room);
  const step = { op: 'zone' as const, kind: 'commercial' as const, lots: 6, density: ZoneDensity.MEDIUM, near: { x: 36, z: 32 } };
  const [result] = executeAgentPlan({ summary: '', steps: [step] }, t, { ...DEFAULT_AGENT_LIMITS, keepSolvent: false });
  assert.ok(result.ok, result.detail);
  assert.match(result.detail, /Zoned 6 medium commercial lots near \(36,32\)/);
  assert.equal(room.state.buildings.filter(b => b.type === BuildingType.ZONE_COMMERCIAL).length, 6);

  const [refused] = executeAgentPlan({ summary: '', steps: [step] }, t, { ...DEFAULT_AGENT_LIMITS, allowBuild: false });
  assert.equal(refused.ok, false);
  assert.match(refused.detail, /not allowed/);
});

test('zoning is trimmed to what the spending limit can pay for', () => {
  const room = makeRoom();
  const t = target(room);
  const step = { op: 'zone' as const, kind: 'residential' as const, lots: 5, density: ZoneDensity.HIGH };
  room.state.resources.money = ZONE_DENSITY_COSTS.high * 3.5;
  const [some] = executeAgentPlan({ summary: '', steps: [step] }, t, { ...DEFAULT_AGENT_LIMITS, maxSpendShare: 1 });
  assert.ok(some.ok, some.detail);
  assert.match(some.detail, /Zoned 3 high residential lots \(of 5 asked\)/);

  room.state.resources.money = ZONE_DENSITY_COSTS.high / 2;
  const [none] = executeAgentPlan({ summary: '', steps: [step] }, t, { ...DEFAULT_AGENT_LIMITS, maxSpendShare: 1 });
  assert.equal(none.ok, false);
  assert.match(none.detail, /over the spending limit/);
  assert.deepEqual(t.ops, ['placeBatch'], 'nothing is sent when not one lot can be paid for');
});
