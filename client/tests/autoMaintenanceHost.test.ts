import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, CityRoom, EARTH_SITES, ZoneDensity, createEmptyGrid, type AutoMaintenance } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');

const SETTINGS: AutoMaintenance = { categories: ['power'], modernize: true, budgetShare: 0.8, unlimitedMoney: true };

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
  const host = new LocalCityHost('w', 'owner', {
    version: 2, worldId: 'w', clock, population: [], savedAt: 1, cities: rooms.map(r => ({ city: r.state, createdAt: 1, savedAt: 1 })),
  }, { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, onAutoMaintained: name => worked.push(name), persist: async () => {} });
  const run = (ticks: number) => { for (let i = 0; i < ticks; i++) (host as unknown as { engine: { step(): void } }).engine.step(); };
  return { host, worked, run };
}

test('Auto maintain runs by itself in every town in turn, and orders nothing twice', () => {
  const { host, worked, run } = fixture();
  try {
    run(30);
    assert.deepEqual(worked, [], 'off unless turned on');
    host.setAutoMaintenance(SETTINGS);
    run(120);
    assert.deepEqual([...worked].sort(), ['Dryden', 'Wellford']);
    for (const id of worked) assert.ok(host.getCityState(id)!.resources.utilities!.powerGenerationMW > 0);
  } finally { host.stop(); }
});

test('automatic runs wait while the game is paused and stop when turned off', () => {
  const paused = fixture(0);
  const off = fixture();
  try {
    paused.host.setAutoMaintenance(SETTINGS);
    off.host.setAutoMaintenance(SETTINGS);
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
    host.setAutoMaintenance(SETTINGS);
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
  let looks = 0;
  (host as unknown as { maintainPlanner: unknown }).maintainPlanner = {
    plan: (_city: unknown, _options: unknown, done: (p: unknown) => void) => {
      looks++;
      done({ actions: [], cost: 0, limitedByBudget: false, incomeBefore: 0, incomeAfter: 0 });
    },
    dispose() {},
  };
  try {
    host.setAutoMaintenance(SETTINGS);
    run(30);
    assert.equal(looks, 2, 'each town looked at once');
    const room = (host as unknown as { rooms: Map<string, CityRoom> }).rooms.get('Wellford')!;
    room.placeBuilding('owner', { x: 40, z: 40 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
    run(10);
    assert.equal(looks, 3, 'the changed town is looked at again');
    run(70);
    assert.ok(looks >= 5, 'and every town again after a while anyway');
  } finally { host.stop(); }
});
