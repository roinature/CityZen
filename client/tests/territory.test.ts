import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  BuildingType,
  CityRoom,
  createStarterLayout,
  findMatchingConnections,
  isRoad,
  getSite,
  setSiteRegionLoader,
  type CityState,
} from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');

setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`../public/terrain/${id}.bin`, import.meta.url))));

const SITE = 'jezreel-valley';
const sink = { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} };

/** A host owning one home town with a road reaching its east edge at z = 20. */
function hostWithHomeTown() {
  const home = new CityRoom('home', 'Home', 'owner', 'Mayor', undefined, SITE);
  for (let x = 50; x < 64; x++) {
    const id = `east-road-${x}`;
    home.state.buildings.push({ id, type: BuildingType.ROAD_STREET, position: { x, z: 20 }, placedBy: 'owner', placedAt: 0, orientation: 'EW' });
    home.state.grid[x][20].buildingId = id;
  }
  const record = { version: 2 as const, worldId: 'region', clock: home.state.clock, population: [], cities: [{ city: home.state, createdAt: 1, savedAt: 1 }], savedAt: 1 };
  return new LocalCityHost('region', 'owner', record, sink);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const roomOf = (host: InstanceType<typeof LocalCityHost>, id: string): CityRoom => (host as any).rooms.get(id);

/** Run a street along z = 20 from x = 9 to the east edge. */
function roadAcross(room: CityRoom): void {
  for (let x = 9; x < 64; x++) {
    if (room.state.grid[x][20].buildingId) continue;
    const id = `east-road-${x}`;
    room.state.buildings.push({ id, type: BuildingType.ROAD_STREET, position: { x, z: 20 }, placedBy: 'owner', placedAt: 0, orientation: 'EW' });
    room.state.grid[x][20].buildingId = id;
  }
}

const cityOf = (host: InstanceType<typeof LocalCityHost>, id: string): CityState =>
  host.toOwnedWorldRecord().cities.find(c => c.city.id === id)!.city;

test('a new home town starts empty with no starter road', () => {
  const { buildings } = createStarterLayout('c', 'o', SITE);
  assert.deepEqual(buildings, []);
});

test('expanding founds a town next door whose street meets the border road', async () => {
  const host = hostWithHomeTown();
  try {
    const result = await host.expandTerritory('home', 'east', 'Home East', 'Mayor');
    assert.ok(result.success, result.error);
    const town = cityOf(host, result.cityId as string);
    assert.equal(town.siteId, SITE);
    assert.deepEqual(town.tile, { tx: 1, tz: 0 });
    assert.equal(town.ownerId, 'owner');
    assert.ok(host.ownsCity(town.id));

    // Its starter street runs in from the west edge, level with the home town's road.
    const street = town.buildings.filter(b => b.type === BuildingType.ROAD_STREET);
    assert.equal(street.length, 9);
    assert.ok(street.every(b => b.position.z === 20 && b.position.x < 9 && b.orientation === 'EW'));

    // On the world map it sits one cell east of home, and the two roads join.
    const entries = host.getOwnedEntries();
    const homeEntry = entries.find(e => e.cityId === 'home')!;
    const eastEntry = entries.find(e => e.cityId === town.id)!;
    const site = getSite(SITE)!;
    assert.deepEqual(eastEntry.position, { wx: site.position.wx + 1, wz: site.position.wz });
    assert.deepEqual(findMatchingConnections(homeEntry, eastEntry), { direction: 'east', positions: [20] });
  } finally {
    host.stop();
  }
});

test('a town cannot expand across an edge no road or rail reaches', async () => {
  const host = hostWithHomeTown();
  try {
    const result = await host.expandTerritory('home', 'north', 'Home North', 'Mayor');
    assert.equal(result.success, false);
    assert.match(result.error!, /Build a road or rail to the north edge/);
    assert.equal(host.getOwnedEntries().length, 1);
  } finally {
    host.stop();
  }
});

test('the new town carries the border road on as the same road', async () => {
  const host = hostWithHomeTown();
  try {
    const home = roomOf(host, 'home');
    // An avenue across the west edge, taking z = 40 and 41.
    for (let x = 0; x < 12; x++) {
      const id = `west-avenue-${x}`;
      home.state.buildings.push({ id, type: BuildingType.ROAD_AVENUE, position: { x, z: 40 }, placedBy: 'owner', placedAt: 0, orientation: 'EW' });
      home.state.grid[x][40].buildingId = home.state.grid[x][41].buildingId = id;
    }
    const result = await host.expandTerritory('home', 'west', 'Home West', 'Mayor');
    assert.ok(result.success, result.error);
    const town = cityOf(host, result.cityId as string);
    const avenue = town.buildings.filter(b => b.type === BuildingType.ROAD_AVENUE);
    assert.equal(avenue.length, 9);
    assert.ok(avenue.every(b => b.position.z === 40 && b.position.x >= 55 && b.orientation === 'EW'));
    assert.equal(town.buildings.filter(b => b.type === BuildingType.ROAD_STREET).length, 0);
  } finally {
    host.stop();
  }
});

/** Lay track along z = `z` from x = `from` to the east edge of `room`. */
function trackEast(room: CityRoom, z: number, from: number, type = BuildingType.RAIL_TRACK): void {
  for (let x = from; x < 64; x++) {
    const id = `east-track-${z}-${x}`;
    room.state.buildings.push({ id, type, position: { x, z }, placedBy: 'owner', placedAt: 0, orientation: 'EW' });
    room.state.grid[x][z].buildingId = id;
  }
}

test('rail alone is enough to expand, and the new town starts with track and no road', async () => {
  const home = new CityRoom('home', 'Home', 'owner', 'Mayor', undefined, SITE);
  trackEast(home, 30, 50, BuildingType.RAIL_ELECTRIFIED);
  const record = { version: 2 as const, worldId: 'region', clock: home.state.clock, population: [], cities: [{ city: home.state, createdAt: 1, savedAt: 1 }], savedAt: 1 };
  const host = new LocalCityHost('region', 'owner', record, sink);
  try {
    const result = await host.expandTerritory('home', 'east', 'Rail East', 'Mayor');
    assert.ok(result.success, result.error);
    const town = cityOf(host, result.cityId as string);
    assert.equal(town.buildings.filter(b => isRoad(b.type)).length, 0);
    const track = town.buildings.filter(b => b.type === BuildingType.RAIL_ELECTRIFIED);
    assert.equal(track.length, 9);
    assert.ok(track.every(b => b.position.z === 30 && b.position.x < 9 && b.orientation === 'EW'));
    const entries = host.getOwnedEntries();
    const east = entries.find(e => e.cityId === town.id)!.edgeConnections?.find(e => e.direction === 'west');
    assert.deepEqual(east?.rails, [30]);
  } finally {
    host.stop();
  }
});

test('with road and track at the border, the new town starts with both', async () => {
  const host = hostWithHomeTown();
  try {
    trackEast(roomOf(host, 'home'), 26, 50);
    const result = await host.expandTerritory('home', 'east', 'Both East', 'Mayor');
    assert.ok(result.success, result.error);
    const town = cityOf(host, result.cityId as string);
    assert.equal(town.buildings.filter(b => b.type === BuildingType.ROAD_STREET).length, 9);
    const track = town.buildings.filter(b => b.type === BuildingType.RAIL_TRACK);
    assert.equal(track.length, 9);
    assert.ok(track.every(b => b.position.z === 26));
  } finally {
    host.stop();
  }
});

test('expansion stops at taken tiles but continues beyond the old 5x5 region edge', async () => {
  const host = hostWithHomeTown();
  try {
    const first = await host.expandTerritory('home', 'east', 'East 1', 'Mayor');
    assert.ok(first.success);
    const again = await host.expandTerritory('home', 'east', 'East again', 'Mayor');
    assert.equal(again.success, false);
    assert.match(again.error!, /East 1 is already to the east/);

    // East 1 needs a road of its own out to the east.
    roadAcross(roomOf(host, first.cityId as string));
    const second = await host.expandTerritory(first.cityId as string, 'east', 'East 2', 'Mayor');
    assert.ok(second.success, second.error);
    assert.deepEqual(cityOf(host, second.cityId as string).tile, { tx: 2, tz: 0 });

    // East 2 can keep expanding to tx = 3 once a road reaches its east edge.
    roadAcross(roomOf(host, second.cityId as string));
    const beyond = await host.expandTerritory(second.cityId as string, 'east', 'East 3', 'Mayor');
    assert.ok(beyond.success, beyond.error);
    assert.deepEqual(cityOf(host, beyond.cityId as string).tile, { tx: 3, tz: 0 });

    assert.equal((await host.expandTerritory('nowhere', 'east', 'X', 'Mayor')).success, false);
  } finally {
    host.stop();
  }
});

test('with an airport, unconnected edges and remote tiles can be founded with a small airport or ferry terminal', async () => {
  const host = hostWithHomeTown();
  try {
    // Blocked without an airport.
    const blocked = await host.expandToTile('home', { tx: 3, tz: -2 }, 'Too Soon', 'Mayor');
    assert.equal(blocked.success, false);
    assert.match(blocked.error!, /airport/i);

    // Place an operational airport in home.
    const home = roomOf(host, 'home');
    home.state.buildings.push({
      id: 'home-airport',
      type: BuildingType.TRANS_AIRPORT,
      position: { x: 10, z: 10 },
      placedBy: 'owner',
      placedAt: 0,
    });

    // Expanding across an unconnected edge now succeeds and starts with a small airport inland.
    const north = await host.expandTerritory('home', 'north', 'Air North', 'Mayor');
    assert.ok(north.success, north.error);
    const northTown = cityOf(host, north.cityId as string);
    assert.deepEqual(northTown.tile, { tx: 0, tz: -1 });
    assert.ok(northTown.buildings.some(b => b.type === BuildingType.TRANS_SMALL_AIRPORT));

    // Expanding to a distant non-adjacent tile also succeeds.
    const remote = await host.expandToTile('home', { tx: 4, tz: -3 }, 'Far Outpost', 'Mayor');
    assert.ok(remote.success, remote.error);
    const remoteTown = cityOf(host, remote.cityId as string);
    assert.deepEqual(remoteTown.tile, { tx: 4, tz: -3 });
    assert.ok(remoteTown.buildings.some(b => b.type === BuildingType.TRANS_SMALL_AIRPORT));
  } finally {
    host.stop();
  }
});

test('expansion towns keep their tile through a save and reload', async () => {
  const host = hostWithHomeTown();
  let saved: ReturnType<typeof host.toOwnedWorldRecord>;
  let townId: string;
  try {
    const result = await host.expandTerritory('home', 'east', 'Home East', 'Mayor');
    assert.ok(result.success, result.error);
    townId = result.cityId as string;
    saved = JSON.parse(JSON.stringify(host.toOwnedWorldRecord()));
  } finally {
    host.stop();
  }
  const restored = new LocalCityHost('region', 'owner', saved, sink);
  try {
    assert.deepEqual(cityOf(restored, townId).tile, { tx: 1, tz: 0 });
    const entry = restored.getOwnedEntries().find(e => e.cityId === townId)!;
    assert.deepEqual(entry.tile, { tx: 1, tz: 0 });
    // The tile it was founded from now counts as taken.
    const again = await restored.expandTerritory('home', 'east', 'Twice', 'Mayor');
    assert.equal(again.success, false);
  } finally {
    restored.stop();
  }
});

test('a town from before Earth sites cannot expand', async () => {
  const legacy = new CityRoom('legacy', 'Old Town', 'owner', 'Mayor');
  const record = { version: 2 as const, worldId: 'region', clock: legacy.state.clock, population: [], cities: [{ city: legacy.state, createdAt: 1, savedAt: 1 }], savedAt: 1 };
  const host = new LocalCityHost('region', 'owner', record, sink);
  try {
    const result = await host.expandTerritory('legacy', 'east', 'X', 'Mayor');
    assert.equal(result.success, false);
    assert.match(result.error!, /not on an Earth site/);
  } finally {
    host.stop();
  }
});

test('expanding north continues past the 5x5 region edge', async () => {
  const host = hostWithHomeTown();
  const roadNorth = (room: CityRoom) => {
    for (let z = 0; z < 12; z++) {
      if (room.state.grid[20][z].buildingId) continue;
      const id = `north-road-${z}`;
      room.state.buildings.push({ id, type: BuildingType.ROAD_STREET, position: { x: 20, z }, placedBy: 'owner', placedAt: 0, orientation: 'NS' });
      room.state.grid[20][z].buildingId = id;
    }
  };
  try {
    roadNorth(roomOf(host, 'home'));
    let currentId = 'home';
    for (const tz of [-1, -2, -3]) {
      const res = await host.expandTerritory(currentId, 'north', `North ${Math.abs(tz)}`, 'Mayor');
      assert.ok(res.success, res.error);
      currentId = res.cityId as string;
      assert.deepEqual(cityOf(host, currentId).tile, { tx: 0, tz });
      roadNorth(roomOf(host, currentId));
    }
  } finally {
    host.stop();
  }
});

test('with an airport, a border road running into water falls back to air expansion', async () => {
  // Tel Aviv Coast has open sea along its west edge, and land + coastline to the north.
  // Place a road at the north edge where x = 0 is water across the border, plus an airport.
  const home = new CityRoom('home', 'Home', 'owner', 'Mayor', undefined, 'tel-aviv-coast');
  for (let z = 0; z < 5; z++) {
    const id = `north-wet-${z}`;
    home.state.buildings.push({ id, type: BuildingType.ROAD_STREET, position: { x: 0, z }, placedBy: 'owner', placedAt: 0, orientation: 'NS' });
    home.state.grid[0][z].buildingId = id;
  }
  home.state.buildings.push({
    id: 'home-airport',
    type: BuildingType.TRANS_AIRPORT,
    position: { x: 40, z: 40 },
    placedBy: 'owner',
    placedAt: 0,
  });
  const record = { version: 2 as const, worldId: 'region', clock: home.state.clock, population: [], cities: [{ city: home.state, createdAt: 1, savedAt: 1 }], savedAt: 1 };
  const host = new LocalCityHost('region', 'owner', record, sink);
  try {
    const res = await host.expandTerritory('home', 'north', 'Coast North', 'Mayor');
    assert.ok(res.success, res.error);
    const town = cityOf(host, res.cityId as string);
    assert.deepEqual(town.tile, { tx: 0, tz: -1 });
    assert.ok(town.buildings.some(b => b.type === BuildingType.WATERFRONT_FERRY || b.type === BuildingType.TRANS_SMALL_AIRPORT));
  } finally {
    host.stop();
  }
});
