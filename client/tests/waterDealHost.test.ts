import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, CityRoom, EARTH_SITES, ZoneDensity, createEmptyGrid, evaluateCityUtilities } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');

test('Auto maintain signs a water deal with the town next door, and the water arrives', async () => {
  const town = (id: string, lots: number, tx: number) => {
    const room = new CityRoom(id, id, 'owner', 'Mayor');
    Object.assign(room.state, { grid: createEmptyGrid(), buildings: [], siteId: EARTH_SITES[0].id, ...(tx ? { tile: { tx, tz: 0 } } : {}) });
    room.state.resources.money = 1e9;
    for (let i = 0; i < lots; i++) {
      room.placeBuilding('owner', { x: 20 + i % 10, z: 20 + Math.floor(i / 10) }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
    }
    for (const b of room.state.buildings) b.developmentLevel = 1;
    return room;
  };
  const seller = town('Wellford', 10, 0);
  const buyer = town('Dryden', 30, 1);
  seller.autoMaintain('owner', ['power', 'water'], 1e9);
  const clock = { ...seller.state.clock, gameTimeMs: 86_400_000, speed: 1 };
  for (const room of [seller, buyer]) {
    room.state.clock = { ...clock };
    for (const b of room.state.buildings) delete b.construction;
  }
  const record = {
    version: 2 as const, worldId: 'water-world', clock, population: [], savedAt: 1,
    cities: [seller, buyer].map(r => ({ city: r.state, createdAt: 1, savedAt: 1 })),
  };
  const sink = { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} };
  const host = new LocalCityHost('water-world', 'owner', record, sink);
  try {
    const res = host.handleCommand('Dryden', 'maintain', { categories: ['power', 'water'], budget: 1e9 }, 'owner', 'local');
    assert.equal(res.success, true);
    assert.equal(host.getCityState('Wellford')!.resources.utilityContracts?.[0].cityId, 'Dryden');
    (host as unknown as { engine: { step(): void } }).engine.step();
    const state = host.getCityState('Dryden')!;
    assert.equal(state.resources.waterImports?.[0].cityName, 'Wellford');
    assert.equal(evaluateCityUtilities(state).summary.unwateredBuildings, 0);
  } finally { host.stop(); }
});
