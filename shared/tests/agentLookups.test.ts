import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  CityRoom,
  DEFAULT_AGENT_LIMITS,
  ZoneDensity,
  agentLookupFollowUp,
  agentSystemPrompt,
  createEmptyGrid,
  executeAgentPlan,
  findInTown,
  isLookupStep,
  parseAgentPlan,
  readShape,
  seatOps,
  shapeCells,
  townReport,
  type AgentCommandTarget,
  type AgentStep,
} from '../dist/index.js';

/** A street with homes on one side, a police station, and open land to the south. */
function makeRoom(): CityRoom {
  const room = new CityRoom('c-look', 'Lookville', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 5e9;
  room.unlimitedMoney = true;
  for (let x = 20; x < 50; x++) room.placeBuilding('p1', { x, z: 30 }, BuildingType.ROAD_STREET, undefined, 'EW');
  for (let x = 20; x < 30; x++) room.placeBuilding('p1', { x, z: 29 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
  room.placeBuilding('p1', { x: 34, z: 27 }, BuildingType.POLICE_STATION);
  for (const b of room.state.buildings) {
    delete b.construction;
    if (b.type === BuildingType.ZONE_RESIDENTIAL && b.position.x < 24) b.developmentLevel = 1;
  }
  room.unlimitedMoney = false;
  return room;
}

function target(room: CityRoom, extra: Partial<AgentCommandTarget> = {}): AgentCommandTarget {
  return {
    unlimitedMoney: false,
    city: () => room.state,
    command(op, args) {
      switch (op) {
        case 'maintain': return room.autoMaintain('p1', args.categories as never, Number(args.budget), args.modernize !== false, undefined, args.keepSolvent === true);
        case 'placeBatch': return room.placeBuildings('p1', args as never);
        default: return { success: false, error: `unhandled ${op}` };
      }
    },
    ...extra,
  };
}

test('reads shaped zones, finds and reports, names and all', () => {
  const { plan, problems } = parseAgentPlan(JSON.stringify({
    thought: 'A bagel it is.',
    summary: 'Look around, then zone a ring',
    steps: [
      { op: 'zone', kind: 'residential', shape: 'bagel', near: { x: 40, z: 45 }, radius: 7, inner: 3, density: 'low' },
      { op: 'zone', kind: 'commercial', shape: 'Donut', center: { x: 10, z: 10 } },
      { op: 'zone', kind: 'industrial', shape: 'star', near: { x: 1, z: 1 } },
      { op: 'zone', kind: 'industrial', shape: 'circle' },
      { op: 'find', what: 'barber shops' },
      { op: 'report', topic: 'finances' },
      { op: 'report', topic: 'city hall' },
      { op: 'report', topic: 'weather' },
    ],
  }));
  assert.deepEqual(plan?.steps[0], { op: 'zone', kind: 'residential', lots: 0, density: 'low', near: { x: 40, z: 45 }, shape: 'ring', radius: 7, inner: 3 });
  assert.equal((plan?.steps[1] as { shape?: string }).shape, 'ring');
  assert.deepEqual(plan?.steps.slice(2).map(s => s.op === 'report' ? s.topic : s.op), ['find', 'budget', 'townhall']);
  assert.equal(problems.length, 3);
  assert.match(problems.join(' '), /star/);
  assert.match(problems.join(' '), /"near" centre/);
  assert.match(problems.join(' '), /weather/);
  assert.equal(readShape('doughnut'), 'ring');
});

test('a ring is round, with a hole in the middle', () => {
  const ring = shapeCells('ring', { x: 30, z: 30 }, { radius: 6, inner: 2 });
  const has = (x: number, z: number) => ring.some(p => p.x === x && p.z === z);
  assert.ok(!has(30, 30) && !has(31, 30) && !has(30, 32), 'the hole is open');
  assert.ok(has(36, 30) && has(24, 30) && has(30, 36) && has(30, 24), 'the rim reaches the radius');
  assert.ok(!has(36, 36), 'the corners are cut off');
  // Symmetric both ways.
  for (const { x, z } of ring) assert.ok(has(60 - x, z) && has(x, 60 - z));
  // Cells off the map are left out.
  assert.ok(shapeCells('circle', { x: 0, z: 0 }, { radius: 3 }, 64).every(p => p.x >= 0 && p.z >= 0));
});

test('zones a bagel on open land, streets through it, the hole left open', () => {
  const room = makeRoom();
  const results = executeAgentPlan({
    summary: '', steps: [{ op: 'zone', kind: 'residential', shape: 'ring', near: { x: 35, z: 40 }, radius: 7, inner: 3, density: ZoneDensity.LOW, lots: 0 }],
  }, target(room), { ...DEFAULT_AGENT_LIMITS, connectBuilt: false });
  assert.equal(results[0].ok, true, results[0].detail);
  assert.match(results[0].detail, /Zoned a ring of low residential land around \(35,40\): \d+ lots and \d+ street pieces/);
  const at = (x: number, z: number) => room.state.buildings.find(b => b.id === room.state.grid[x][z].buildingId);
  assert.equal(at(35, 40), undefined, 'the hole stays open');
  const zoned = room.state.buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL && b.position.z > 31);
  assert.ok(zoned.length > 60, `${zoned.length} lots`);
  for (const lot of zoned) assert.ok(Math.hypot(lot.position.x - 35, lot.position.z - 40) <= 7.5);
});

test('a shaped zone over the spending limit, or with no open land, is turned down', () => {
  const room = makeRoom();
  room.state.resources.money = 10_000;
  const [poor] = executeAgentPlan({
    summary: '', steps: [{ op: 'zone', kind: 'residential', shape: 'circle', near: { x: 35, z: 45 }, radius: 8, density: ZoneDensity.HIGH, lots: 0 }],
  }, target(room), DEFAULT_AGENT_LIMITS);
  assert.equal(poor.ok, false);
  assert.match(poor.detail, /over the spending limit/);
  assert.equal(room.state.buildings.filter(b => b.position.z > 31).length, 0);
});

test('finds kinds of buildings, conditions and lots, and says when nothing answers', () => {
  const city = makeRoom().state;
  const police = findInTown(city, 'all the police stations');
  assert.deepEqual(police?.places.map(p => p.at), [{ x: 34, z: 27 }]);
  assert.ok(police?.places[0].id);
  assert.equal(findInTown(city, 'homes')?.places.length, 4, 'homes are lots something grew on');
  assert.equal(findInTown(city, 'residential lots')?.places.length, 10, 'lots are every zoned cell');
  assert.equal(findInTown(city, 'empty lots')?.places.length, 6);
  assert.equal(findInTown(city, 'hospitals')?.places.length, 0);
  assert.equal(findInTown(city, 'barber shops'), null, 'trades are for the client to find');
  assert.equal(findInTown(city, 'unicorns'), null);
});

test('a find step lists places, the client first, and a report gives figures', () => {
  const room = makeRoom();
  const results = executeAgentPlan({
    summary: '', steps: [
      { op: 'find', what: 'barber shops', near: { x: 0, z: 0 } },
      { op: 'find', what: 'police stations' },
      { op: 'find', what: 'unicorns' },
      { op: 'report', topic: 'budget' },
      { op: 'report', topic: 'townhall' },
      { op: 'report', topic: 'services' },
    ],
  }, target(room, {
    find: what => what.includes('barber') ? { label: 'barbers', places: [{ name: 'Barber', at: { x: 9, z: 9 } }, { name: 'Barber', at: { x: 2, z: 1 } }] } : null,
    report: topic => topic === 'townhall' ? 'Town hall: Mayor Ada' : null,
  }), DEFAULT_AGENT_LIMITS);
  assert.equal(results[0].detail, '2 barbers: at (2,1), at (9,9)', 'nearest first');
  assert.deepEqual(results[0].places?.map(p => p.at), [{ x: 2, z: 1 }, { x: 9, z: 9 }], 'the places to show, in the same order');
  assert.equal(results[2].places, undefined);
  assert.match(results[1].detail, /^1 police station: at \(34,27\) \[/);
  assert.equal(results[2].ok, false);
  assert.match(results[3].detail, /^Budget per year: treasury .*; net [+−-]\$/);
  assert.equal(results[4].detail, 'Town hall: Mayor Ada');
  assert.match(results[5].detail, /police 100% from 1 building/);
  // Looking changes nothing.
  assert.equal(room.state.buildings.length, makeRoom().state.buildings.length);
});

test('every report topic has something to say about a new town', () => {
  const city = makeRoom().state;
  for (const topic of ['overview', 'budget', 'people', 'utilities', 'services', 'demand', 'loans'] as const) {
    assert.ok(townReport(city, topic)?.length, topic);
  }
});

test('staff may look things up, and the model is told what it found', () => {
  assert.ok(seatOps({ intro: '', department: 'finance' }).includes('find'));
  const prompt = agentSystemPrompt('advisor', { seat: { intro: 'You are the Treasurer.', department: 'finance' } });
  assert.match(prompt, /"op":"report"/);
  assert.match(agentSystemPrompt('advisor'), /bagel or donut is a ring/);
  const steps: AgentStep[] = [{ op: 'find', what: 'barber shops' }, { op: 'report', topic: 'budget' }];
  assert.ok(steps.every(isLookupStep));
  const follow = agentLookupFollowUp([
    { step: steps[0], ok: true, detail: '3 barbers: at (1,2), at (3,4), at (5,6)' },
    { step: steps[1], ok: false, detail: 'no figures' },
  ]);
  assert.match(follow, /find "barber shops": 3 barbers/);
  assert.match(follow, /budget report: FAILED: no figures/);
});
