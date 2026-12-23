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
  chatText,
  createEmptyGrid,
  executeAgentPlan,
  findBuildSite,
  findUnconnectedRoadCells,
  findZoneLots,
  planRoadRoute,
  planStreetBlock,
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
  const results = executeAgentPlan(plan!, t, { ...DEFAULT_AGENT_LIMITS, maxSpendShare: 0.5, allowLoans: false, keepSolvent: false, connectBuilt: false });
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
  const [some] = executeAgentPlan({ summary: '', steps: [step] }, t, { ...DEFAULT_AGENT_LIMITS, maxSpendShare: 1, connectBuilt: false });
  assert.ok(some.ok, some.detail);
  assert.match(some.detail, /Zoned 3 high residential lots \(of 5 asked\)/);

  room.state.resources.money = ZONE_DENSITY_COSTS.high / 2;
  const [none] = executeAgentPlan({ summary: '', steps: [step] }, t, { ...DEFAULT_AGENT_LIMITS, maxSpendShare: 1, connectBuilt: false });
  assert.equal(none.ok, false);
  assert.match(none.detail, /over the spending limit/);
  assert.deepEqual(t.ops, ['placeBatch'], 'nothing is sent when not one lot can be paid for');
});

const isStreetAt = (room: CityRoom, x: number, z: number) =>
  room.state.buildings.some(b => b.id === room.state.grid[x][z].buildingId && b.type.startsWith('road_'));

test('reads road and street steps, with their points', () => {
  const { plan, problems } = parseAgentPlan(JSON.stringify({
    summary: 'Roads',
    steps: [
      { op: 'road', to: { x: '50', z: 40 }, why: 'reach the east' },
      { op: 'road', from: { x: 1, z: 2 } },
      { op: 'streets', near: { x: 50, z: 40 }, size: 'huge' },
    ],
  }));
  assert.deepEqual(plan!.steps, [
    { op: 'road', to: { x: 50, z: 40 }, why: 'reach the east' },
    { op: 'streets', near: { x: 50, z: 40 }, size: 'medium' },
  ]);
  assert.deepEqual(problems, ['Step 2: road needs a "to" point']);
});

test('routes a street from the network to a point, straight where it can and around water', () => {
  const room = makeRoom();
  // A lake east of town, with a way round it to the south.
  for (let z = 1; z < 50; z++) room.state.grid[45][z].terrain = 'water';
  const runs = planRoadRoute(room.state, { x: 52, z: 30 })!;
  assert.ok(runs?.length);
  const cells = runs.flatMap(r => r.positions);
  for (const { x, z } of cells) {
    assert.notEqual(room.state.grid[x][z].terrain, 'water');
    assert.equal(room.state.grid[x][z].buildingId, null, 'only open land');
  }
  for (let i = 1; i < cells.length; i++) {
    assert.equal(Math.abs(cells[i].x - cells[i - 1].x) + Math.abs(cells[i].z - cells[i - 1].z), 1, 'one unbroken street');
  }
  assert.deepEqual(cells.at(-1), { x: 52, z: 30 });
  assert.ok(runs.length <= 5, `few turns, got ${runs.length} runs`);
  for (const run of runs) {
    for (let i = 1; i < run.positions.length; i++) {
      const [a, b] = [run.positions[i - 1], run.positions[i]];
      assert.equal(run.orientation, a.x !== b.x ? 'EW' : 'NS', 'each run is straight along its orientation');
    }
  }

  const t = target(room);
  const [result] = executeAgentPlan({ summary: '', steps: [{ op: 'road', to: { x: 52, z: 30 } }] }, t, { ...DEFAULT_AGENT_LIMITS, keepSolvent: false });
  assert.ok(result.ok, result.detail);
  assert.match(result.detail, /Laid a street to \(52,30\): \d+ road pieces/);
  assert.ok(isStreetAt(room, 52, 30));
  assert.equal(findUnconnectedRoadCells(room.state.buildings, room.state.grid.length).size, 0, 'the new street joins the old ones');
});

test('a street with no way through, or over the spending limit, is turned down', () => {
  const room = makeRoom();
  for (let z = 0; z < 64; z++) room.state.grid[45][z].terrain = 'water';
  const t = target(room);
  const [blocked] = executeAgentPlan({ summary: '', steps: [{ op: 'road', to: { x: 55, z: 30 } }] }, t);
  assert.equal(blocked.ok, false);
  assert.match(blocked.detail, /No way for a street/);

  room.state.resources.money = 1000;
  const [poor] = executeAgentPlan({ summary: '', steps: [{ op: 'road', to: { x: 30, z: 40 } }] }, t);
  assert.equal(poor.ok, false);
  assert.match(poor.detail, /over the spending limit/);
  assert.deepEqual(t.ops, [], 'nothing reaches the game');
});

test('lays out a block of streets on open land beside the town, then zones it', () => {
  const room = makeRoom();
  assert.equal(planStreetBlock(room.state, { x: 5, z: 5 }), null, 'too far from any road');
  const runs = planStreetBlock(room.state, { x: 30, z: 38 }, 'medium')!;
  assert.ok(runs?.length);

  const t = target(room);
  const limits = { ...DEFAULT_AGENT_LIMITS, keepSolvent: false };
  const lots = () => findZoneLots(room.state, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.MEDIUM, 999, { x: 30, z: 38 }).length;
  const lotsBefore = lots();
  const [laid] = executeAgentPlan({ summary: '', steps: [{ op: 'streets', near: { x: 30, z: 38 }, size: 'medium' }] }, t, limits);
  assert.ok(laid.ok, laid.detail);
  assert.match(laid.detail, /medium block of streets/);
  assert.equal(findUnconnectedRoadCells(room.state.buildings, room.state.grid.length).size, 0, 'the block joins the town');
  assert.ok(lots() > lotsBefore + 30, `new streets open up land to zone (${lotsBefore} -> ${lots()})`);

  const [zoned] = executeAgentPlan({ summary: '', steps: [
    { op: 'zone', kind: 'residential', lots: 20, density: ZoneDensity.MEDIUM, near: { x: 30, z: 38 } },
  ] }, t, limits);
  assert.ok(zoned.ok, zoned.detail);
  assert.match(zoned.detail, /Zoned 20 /);

  const [refused] = executeAgentPlan({ summary: '', steps: [{ op: 'streets', near: { x: 30, z: 20 }, size: 'small' }] }, t,
    { ...limits, allowBuild: false });
  assert.match(refused.detail, /not allowed/);
});

test('the briefing shows where the roads are and where open land is', () => {
  const room = makeRoom();
  const text = agentBriefing(room.state, null);
  assert.match(text, /Roads: 20 cells, spanning x 20-39, z 30-30/);
  assert.match(text, /open land for new streets: .*south \(\d+,\d+\)/);
});

test('after a plan builds, Auto maintain connects and covers it unless the plan already did', () => {
  const room = makeRoom();
  const t = target(room);
  const limits = { ...DEFAULT_AGENT_LIMITS, keepSolvent: false };
  const results = executeAgentPlan({ summary: '', steps: [
    { op: 'streets', near: { x: 30, z: 38 }, size: 'small' },
    { op: 'zone', kind: 'residential', lots: 10, density: ZoneDensity.MEDIUM, near: { x: 30, z: 38 } },
    { op: 'maintain', categories: ['power'], budgetShare: 0.3 },
  ] }, t, limits);
  assert.equal(results.length, 4, results.map(r => r.detail).join(' | '));
  const follow = results[3];
  assert.equal(follow.automatic, true);
  assert.ok(follow.ok, follow.detail);
  assert.deepEqual(follow.step.op === 'maintain' && follow.step.categories, ['water', 'sewage', 'police', 'fire'],
    'power was maintained after the last build, so only the rest follow');
  assert.ok(room.state.buildings.some(b => b.type.startsWith('water_')), 'water is on its way to the new lots');

  // Nothing built, nothing to connect; and the player can turn it off.
  const t2 = target(makeRoom());
  assert.equal(executeAgentPlan({ summary: '', steps: [{ op: 'setTaxes', residential: 9 }] }, t2, limits).length, 1);
  const off = executeAgentPlan({ summary: '', steps: [{ op: 'road', to: { x: 30, z: 40 } }] }, t2, { ...limits, connectBuilt: false });
  assert.equal(off.length, 1);
  assert.deepEqual(t2.ops.filter(op => op === 'maintain'), []);
});

test('the prompt says what Auto maintain looks after meanwhile', () => {
  const room = makeRoom();
  const [system] = agentMessages(room.state, 'autopilot', '', null, { autoMaintain: ['power', 'water'], connectBuilt: true });
  assert.match(system.content, /Auto maintain also runs by itself every so often for: power, water/);
  assert.match(system.content, /Auto maintain connects power, water and sewage/);
  const [bare] = agentMessages(room.state, 'advisor', '', null, { connectBuilt: false });
  assert.doesNotMatch(bare.content, /runs by itself/);
  assert.match(bare.content, /Nothing connects what you build unless you add a "maintain" step/);
});

for (const [kind, width] of [['avenue', 2], ['highway', 3]] as const) {
  test(`routes ${kind === 'avenue' ? 'an avenue' : 'a highway'} ${width} cells wide, across streets and round corners`, () => {
    const room = makeRoom();
    // A side street the new road has to cross, and a lake to go round.
    for (let z = 31; z < 45; z++) room.placeBuilding('p1', { x: 30, z }, BuildingType.ROAD_STREET, undefined, 'NS');
    for (let z = 1; z < 44; z++) room.state.grid[46][z].terrain = 'water';
    const type = kind === 'avenue' ? BuildingType.ROAD_AVENUE : BuildingType.ROAD_HIGHWAY;
    const { plan } = parseAgentPlan(JSON.stringify({ summary: '', steps: [{ op: 'road', kind: `road_${kind}`, from: { x: 20, z: 40 }, to: { x: 54, z: 30 } }] }));
    assert.deepEqual(plan!.steps[0], { op: 'road', kind, from: { x: 20, z: 40 }, to: { x: 54, z: 30 } });

    const runs = planRoadRoute(room.state, { x: 54, z: 30 }, { x: 20, z: 40 }, kind)!;
    assert.ok(runs?.length, 'a route');
    assert.ok(runs.every(r => r.type === type));
    // Pieces never overlap one another.
    const covered = new Map<string, number>();
    for (const run of runs) for (const { x, z } of run.positions) {
      for (let k = 0; k < width; k++) {
        const key = run.orientation === 'EW' ? `${x},${z + k}` : `${x + k},${z}`;
        assert.ok(!covered.has(key), `pieces overlap at ${key}`);
        covered.set(key, 1);
        const [cx, cz] = key.split(',').map(Number);
        assert.notEqual(room.state.grid[cx][cz].terrain, 'water');
      }
    }

    const t = target(room);
    const [result] = executeAgentPlan(plan!, t, { ...DEFAULT_AGENT_LIMITS, keepSolvent: false, connectBuilt: false });
    assert.ok(result.ok, result.detail);
    assert.match(result.detail, new RegExp(`Laid an? ${kind} to \\(54,30\\)`));
    assert.ok(room.state.buildings.filter(b => b.type === type).length >= runs.reduce((n, r) => n + r.positions.length, 0) - 2);
    assert.match(result.detail, /^(?!.*refused)/, 'every piece was taken');
    assert.ok(room.state.buildings.some(b => b.type === type && b.position.x <= 31 && b.position.x + (b.orientation === 'NS' ? width : 1) > 30),
      'it crosses the side street');
    const keys = [...covered.keys()];
    assert.ok(keys.some(k => k.startsWith('54,') || k.startsWith('53,')), 'it reaches the far side');
    assert.equal(findUnconnectedRoadCells(room.state.buildings, room.state.grid.length).size, 0, 'one network');
  });
}

test('chat text from a plan is plain words, never markup or JSON', () => {
  const html = parseAgentPlan('{"thought":"<p>We need <b>more power</b>.</p>","summary":"<i>Power</i>","steps":[]}');
  assert.equal(html.plan?.thought, 'We need more power.');
  assert.equal(html.plan?.summary, 'Power');
  const nested = parseAgentPlan('{"thought":"{\\"op\\":\\"wait\\"}","summary":"Waiting","steps":[]}');
  assert.equal(nested.plan?.thought, undefined);
  const drafted = parseAgentPlan('<think>{"steps":[]}</think>{"summary":"","steps":[]}');
  assert.equal(drafted.plan?.thought, undefined);
  assert.equal(chatText('[Sam] says hi'), '[Sam] says hi');
});
