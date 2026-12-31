import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, CityRoom, EARTH_SITES, ZoneDensity, createEmptyGrid, type AutoMaintenance, type AutoMaintenanceSchedule } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');

const SETTINGS: AutoMaintenance = { categories: ['power'], modernize: true, budgetShare: 0.8, unlimitedMoney: true };
/** The same settings in every town. */
const EVERYWHERE: AutoMaintenanceSchedule = { towns: {}, others: SETTINGS };

function fixture(speed = 1) {
  const rooms = ['Wellford', 'Dryden'].map((id, tx) => {
    const room = new CityRoom(id, id, 'owner', 'Mayor');
    Object.assign(room.state, { grid: createEmptyGrid(), buildings: [], siteId: EARTH_SITES[0].id, ...(tx ? { tile: { tx, tz: 0 } } : {}) });
    room.state.resources.money = 1e9;
    for (let i = 0; i < 10; i++) room.placeBuilding('owner', { x: 20 + i, z: 20 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
    for (const b of room.state.buildings) { b.developmentLevel = 1; delete b.construction; }
    return room;
  });
  const clock = { ...rooms[0].state.clock, gameTimeMs: 86_400_000, speed };
  const worked: string[] = [];
  const workedIds: string[] = [];
  const host = new LocalCityHost('w', 'owner', {
    version: 2, worldId: 'w', clock, population: [], savedAt: 1, cities: rooms.map(r => ({ city: r.state, createdAt: 1, savedAt: 1 })),
  }, { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, onAutoMaintained: (name, _cost, cityId) => { worked.push(name); workedIds.push(cityId); }, persist: async () => {} });
  // A stopped clock: every look takes no time, so how fast this machine is cannot change when towns are looked at.
  (host as unknown as { now: () => number }).now = () => 0;
  // And a plan's work is ordered at once rather than a few frames apart.
  (host as unknown as { later: (step: () => void) => () => void }).later = step => { step(); return () => {}; };
  const run = (ticks: number) => { for (let i = 0; i < ticks; i++) (host as unknown as { engine: { step(): void } }).engine.step(); };
  return { host, worked, workedIds, run };
}

test('Auto maintain runs by itself in every town in turn, and orders nothing twice', () => {
  const { host, worked, workedIds, run } = fixture();
  try {
    run(30);
    assert.deepEqual(worked, [], 'off unless turned on');
    host.setAutoMaintenance(EVERYWHERE);
    run(120);
    assert.deepEqual([...worked].sort(), ['Dryden', 'Wellford']);
    assert.deepEqual([...workedIds].sort(), ['Dryden', 'Wellford'], 'and says which town it was');
    for (const id of worked) assert.ok(host.getCityState(id)!.resources.utilities!.powerGenerationMW > 0);
  } finally { host.stop(); }
});

test('automatic runs wait while the game is paused and stop when turned off', () => {
  const paused = fixture(0);
  const off = fixture();
  try {
    paused.host.setAutoMaintenance(EVERYWHERE);
    off.host.setAutoMaintenance(EVERYWHERE);
    off.host.setAutoMaintenance(null);
    paused.run(60);
    off.run(60);
    assert.deepEqual([paused.worked, off.worked], [[], []]);
  } finally { paused.host.stop(); off.host.stop(); }
});

test('an automatic run leaves out work whose upkeep the town cannot earn', () => {
  const room = new CityRoom('a', 'A', 'owner', 'Mayor');
  Object.assign(room.state, { grid: createEmptyGrid(), buildings: [] });
  room.state.resources.money = 1e9;
  for (let i = 0; i < 10; i++) room.placeBuilding('owner', { x: 20 + i, z: 20 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
  // Nobody lives here yet, so there is no income to run a power plant on.
  const before = room.state.buildings.length;
  assert.equal(room.autoMaintain('owner', ['power'], 8e8, true, undefined, true).success, false);
  assert.equal(room.state.buildings.length, before);
  assert.equal(room.autoMaintain('owner', ['power'], 8e8).success, true, 'the player still can');
});

test('a plan made off the page is ordered when it comes back, one town at a time, and dropped if turned off meanwhile', async () => {
  const { planMaintenance } = await import('@cityzen/shared');
  const { host, worked, run } = fixture();
  const waiting: (() => void)[] = [];
  // Stands in for the worker: answers later, not while the tick runs.
  (host as unknown as { maintainPlanner: unknown }).maintainPlanner = {
    plan: (city: Parameters<typeof planMaintenance>[0], options: Parameters<typeof planMaintenance>[1], done: (p: unknown) => void) => {
      const copy = structuredClone(city);
      waiting.push(() => done(planMaintenance(copy, options)));
    },
    dispose() {},
  };
  try {
    host.setAutoMaintenance(EVERYWHERE);
    run(60);
    assert.equal(waiting.length, 1, 'no second town is started while one is being planned');
    assert.deepEqual(worked, []);
    waiting.shift()!();
    assert.equal(worked.length, 1);
    run(60);
    assert.equal(waiting.length, 1);
    host.setAutoMaintenance(null);
    waiting.shift()!();
    assert.equal(worked.length, 1, 'turned off before the plan came back');
  } finally { host.stop(); }
});

test('a town that needed nothing is not handed to the planner again until it changes', () => {
  const { host, run } = fixture();
  /** Each look: the town, and what Auto maintain plans from as it stood then. The towns go on growing meanwhile. */
  const looks: Array<{ name: string; as: string }> = [];
  const as = (city: CityRoom['state']) => JSON.stringify([
    city.buildings.length, city.buildings.map(b => b.developmentLevel ?? 0), city.buildings.filter(b => b.construction).length,
    city.resources.utilityContracts?.length ?? 0,
  ]);
  (host as unknown as { maintainPlanner: unknown }).maintainPlanner = {
    plan: (city: CityRoom['state'], _options: unknown, done: (p: unknown) => void) => {
      looks.push({ name: city.name, as: as(city) });
      done({ actions: [], cost: 0, limitedByBudget: false, incomeBefore: 0, incomeAfter: 0 });
    },
    dispose() {},
  };
  const of = (name: string) => looks.filter(look => look.name === name);
  try {
    host.setAutoMaintenance(EVERYWHERE);
    run(30);
    assert.deepEqual([...new Set(looks.map(look => look.name))].sort(), ['Dryden', 'Wellford'], 'each town is looked at');
    const room = (host as unknown as { rooms: Map<string, CityRoom> }).rooms.get('Wellford')!;
    const before = of('Wellford').length;
    room.placeBuilding('owner', { x: 40, z: 40 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
    const changed = as(room.state);
    run(10);
    assert.ok(of('Wellford').slice(before).some(look => look.as === changed), 'the changed town is looked at again, as it now is');
    // Well within the idle time, a town is looked at again only as it has changed since: the
    // towns grow by themselves meanwhile, and each change of theirs earns a look too.
    for (const name of ['Dryden', 'Wellford']) {
      const seen = of(name).map(look => look.as);
      assert.equal(new Set(seen).size, seen.length, `${name} is not looked at twice as it was`);
    }
    const counts = ['Dryden', 'Wellford'].map(name => of(name).length);
    run(70);
    assert.ok(['Dryden', 'Wellford'].every((name, i) => of(name).length > counts[i]), 'and every town again after a while anyway');
  } finally { host.stop(); }
});

test('a town that is building a road is left to finish it before Auto maintain orders more work', () => {
  const { host, worked, run } = fixture();
  const room = (host as unknown as { rooms: Map<string, CityRoom> }).rooms.get('Wellford')!;
  assert.ok(room.placeBuilding('owner', { x: 20, z: 21 }, BuildingType.ROAD_STREET).success);
  const road = room.state.buildings.find(b => b.type === BuildingType.ROAD_STREET)!;
  road.construction!.end = Number.MAX_SAFE_INTEGER;
  try {
    host.setAutoMaintenance(EVERYWHERE);
    run(120);
    assert.deepEqual(worked, ['Dryden'], 'only the town with no road being built');
    for (const b of room.state.buildings) if (b.id === road.id) delete b.construction;
    run(120);
    assert.deepEqual([...worked].sort(), ['Dryden', 'Wellford'], 'and the other once its road is built');
  } finally { host.stop(); }
});

test('after a slow look the next town waits, the longer the slower it was', () => {
  const looksBy = (msPerLook: number) => {
    const { host, run } = fixture();
    let clock = 0, looks = 0;
    // Each reading of the clock moves it on, so every look seems to take msPerLook on the page's thread.
    (host as unknown as { now: () => number }).now = () => (clock += msPerLook / 2);
    (host as unknown as { maintainPlanner: unknown }).maintainPlanner = {
      plan: (_city: unknown, _options: unknown, done: (p: unknown) => void) => {
        looks++;
        done({ actions: [], cost: 0, limitedByBudget: false, incomeBefore: 0, incomeAfter: 0 });
      },
      dispose() {},
    };
    try {
      host.setAutoMaintenance(EVERYWHERE);
      run(40);
      return looks;
    } finally { host.stop(); }
  };
  assert.equal(looksBy(0), 2, 'quick looks: both towns in turn');
  assert.equal(looksBy(1000), 1, 'a slow look holds the other town back');
});

test('a plan is ordered a step at a time, frames apart, and the next town waits for it', () => {
  const { host, worked, run } = fixture();
  const steps: (() => void)[] = [];
  (host as unknown as { later: (step: () => void) => () => void }).later = step => { steps.push(step); return () => {}; };
  const room = (host as unknown as { rooms: Map<string, CityRoom> }).rooms.get('Wellford')!;
  const plan = {
    actions: [...Array(40)].map((_, i) => ({
      kind: 'place' as const, buildingId: `p${i}`, type: BuildingType.ZONE_RESIDENTIAL, cost: 0,
      position: { x: 10 + i % 20, z: 40 + Math.floor(i / 20) }, density: ZoneDensity.LOW,
    })),
    cost: 0, refund: 0, incomeBefore: 0, incomeAfter: 0, clearedLots: 0, limitedByBudget: false, notes: {},
  };
  let looks = 0;
  (host as unknown as { maintainPlanner: unknown }).maintainPlanner = {
    plan: (_city: unknown, _options: unknown, done: (p: unknown) => void) => { looks++; done(plan); },
    dispose() {},
  };
  const before = room.state.buildings.length;
  try {
    (host as unknown as { maintainQueue: string[] }).maintainQueue = ['Wellford'];
    host.setAutoMaintenance(EVERYWHERE);
    run(5);
    assert.equal(looks, 1);
    assert.equal(room.state.buildings.length, before + 40, 'the town has all of it at once');
    assert.equal(steps.length, 1, 'but the rest waits for a later frame');
    assert.deepEqual(worked, []);
    run(30);
    assert.equal(looks, 1, 'no other town is looked at meanwhile');
    while (steps.length) steps.shift()!();
    assert.deepEqual(worked, ['Wellford']);
  } finally { host.stop(); }
});

test('each town runs by its own settings, and one without any is left alone', () => {
  const { host, worked, run } = fixture();
  try {
    host.setAutoMaintenance({ towns: { Wellford: SETTINGS, Dryden: { ...SETTINGS, categories: [] } } });
    run(200);
    assert.deepEqual(worked, ['Wellford']);
    assert.ok(!host.getCityState('Dryden')!.resources.utilities?.powerGenerationMW, 'Dryden has it off');
    host.setAutoMaintenance({ towns: { Dryden: SETTINGS } });
    run(200);
    assert.deepEqual(worked, ['Wellford', 'Dryden']);
  } finally { host.stop(); }
});
