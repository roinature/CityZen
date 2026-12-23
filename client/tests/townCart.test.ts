import { registerHooks } from 'node:module';
import { writeFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, CityRoom, EARTH_SITES, type CityState } from '@cityzen/shared';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');
const { packTownCart, readTownCart, townCartName } = await import('../src/cart/townCart.ts');
const { encodeCart, gzip, readCartFile } = await import('../src/cart/cartFile.ts');

const HOME = EARTH_SITES[0].id;

/** A one-pixel PNG. */
const PIXEL = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const cover = async () => ({ png: PIXEL });

function makeHost(owner: string, sites: [string, string][] = []) {
  const events: { cityId: string; event: string }[] = [];
  const host = new LocalCityHost('w', owner, null, {
    onCityEvent(cityId: string, event: string) { events.push({ cityId, event }); },
    onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {},
  });
  const ids = sites.map(([site, name]) => host.claimSite(site, name, owner, owner).cityId as string);
  return { host, ids, events };
}
const state = (host: InstanceType<typeof LocalCityHost>, id: string) => host.getOwnedCityState(id) as CityState;
const layout = (city: CityState) => city.buildings.map(b => [b.type, b.position.x, b.position.z]);

test('a town goes from one world to another through a cart', async () => {
  const a = makeHost('alice', [[HOME, 'Old Harbour']]);
  const b = makeHost('bob');
  try {
    const before = state(a.host, a.ids[0]);
    before.resources.money = 123456;
    const home = { id: 'house', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 1, z: 1 }, placedBy: 'alice', placedAt: 0, developmentLevel: 1,
      construction: { start: 1000, end: 9000 } } as CityState['buildings'][number];
    before.buildings.push(home);
    before.grid[1][1].buildingId = 'house';
    before.clock.gameTimeMs = 5000;
    b.host.world.clock.gameTimeMs = 105000;

    const records = a.host.exportTowns(a.ids);
    assert.ok(records[0].residents.length > 0);
    records[0].residents[0][11] = 'house';
    assert.equal(townCartName(records), 'old-harbour');
    const cart = await packTownCart(records, cover);
    // Set to check the file with the real reader: CartLauncher info <file>.
    if (process.env.CART_OUT) await writeFile(process.env.CART_OUT, cart);
    assert.ok(!JSON.stringify(await readTownCart(cart)).includes('alice'), 'the cart does not say who made it');

    const { imported, skipped } = b.host.importTowns(await readTownCart(cart), 'bob', 'Bob');
    assert.deepEqual(skipped, []);
    const after = state(b.host, imported[0]);
    assert.notEqual(after.id, before.id);
    assert.equal(after.name, 'Old Harbour');
    assert.equal(after.ownerId, 'bob');
    assert.equal(after.siteId, HOME);
    assert.equal(after.resources.money, 123456);
    assert.deepEqual(layout(after), layout(before));
    assert.deepEqual(after.grid, before.grid);
    assert.deepEqual(after.buildings.find(x => x.id === 'house')?.construction, { start: 101000, end: 109000 });
    const people = b.host.exportTowns(imported)[0].residents;
    assert.equal(people.length, records[0].residents.length);
    assert.equal(people.filter(p => p[11] === 'house').length, 1, 'people keep their homes');
    assert.equal(b.host.world.cities.length, 1);
  } finally { a.host.discard(); b.host.discard(); }
});

test('an import replaces your own town on that land, but never a friend\'s', async () => {
  const a = makeHost('alice', [[HOME, 'First']]);
  const b = makeHost('bob');
  try {
    const [record] = a.host.exportTowns(a.ids);
    const people = record.residents.length;
    state(a.host, a.ids[0]).buildings.length = 0;
    assert.equal(a.host.landHolder(record.city)?.own, true);
    a.events.length = 0;
    const back = a.host.importTowns([record], 'alice', 'Alice');
    assert.deepEqual(back.imported, a.ids, 'it keeps its id');
    assert.equal(state(a.host, a.ids[0]).buildings.length, record.city.buildings.length);
    assert.equal(a.host.exportTowns(a.ids)[0].residents.length, people, 'the old residents are gone');
    assert.ok(a.events.some(e => e.cityId === a.ids[0]), 'visitors see the new town');

    b.host.setRemoteCities(a.host.getOwnedEntries());
    assert.deepEqual(b.host.importTowns([record], 'bob', 'Bob'), { imported: [], skipped: ['First'] });
    assert.deepEqual(b.host.getOwnedCityIds(), []);
  } finally { a.host.discard(); b.host.discard(); }
});

test('contracts between towns in a cart follow them; others are dropped', () => {
  const a = makeHost('alice', [[HOME, 'Seller'], [EARTH_SITES[1].id, 'Buyer']]);
  const b = makeHost('bob');
  try {
    const contract = (id: string, cityId: string) => ({ id, kind: 'power' as const, cityId, cityName: 'x', amount: 1, price: 1, signedAtTick: 0, realUnits: true as const, realMoney: true as const });
    state(a.host, a.ids[0]).resources.utilityContracts = [contract('in', a.ids[1]), contract('out', 'elsewhere')];
    const { imported } = b.host.importTowns(a.host.exportTowns(a.ids), 'bob', 'Bob');
    assert.deepEqual(state(b.host, imported[0]).resources.utilityContracts?.map(c => [c.id, c.cityId]), [['in', imported[1]]]);
  } finally { a.host.discard(); b.host.discard(); }
});

test('the cart holds the map as data', async () => {
  const room = new CityRoom('t', 'Mapped', 'me', 'Me', undefined, HOME);
  room.state.grid[2][3].buildingId = 'park';
  room.state.buildings.push({ id: 'park', type: BuildingType.PARK, position: { x: 2, z: 3 }, placedBy: 'me', placedAt: 0 });
  const cart = await packTownCart([{ city: room.state, residents: [] }], cover);
  const map = JSON.parse(Buffer.from((await readCartFile(cart, 'map.json', 1e7))!).toString());
  assert.equal(map.towns[0].cells.length, 64);
  assert.equal(map.towns[0].cells[3][2], 'P', 'rows run north to south');
  assert.equal(map.towns[0].elevations.length, 64 * 64);
});

test('files that are not a sound town cart are refused with a reason', async () => {
  const cart = await packTownCart([{ city: new CityRoom('t', 'T', 'me', 'Me').state, residents: [] }], cover);
  await assert.rejects(readTownCart(Uint8Array.of(1, 2, 3)), /not a cart/);
  await assert.rejects(readTownCart(PIXEL), /no cart in it/);
  await assert.rejects(readTownCart(cart.subarray(0, cart.length - 40)), /cut short/);
  const broken = cart.slice();
  broken[broken.length - 100] ^= 1;
  await assert.rejects(readTownCart(broken), /damaged/);
  const manifest = { id: 'g', title: 'G', entry: 'index.html', width: 1, height: 1 };
  await assert.rejects(readTownCart(await encodeCart(PIXEL, manifest, { 'index.html': new Uint8Array(1) }, 'x')), /no CityZen town/);
});

test('a hostile cart cannot bring markup, unknown buildings or cells off the map', async () => {
  const { state: city } = new CityRoom('t', '<img src=x onerror=alert(1)>', 'me', 'Me');
  const good = city.buildings.length;
  const bad = [
    { id: 'a', type: 'death_star', position: { x: 1, z: 1 } },
    { id: 'b', type: BuildingType.PARK, position: { x: 64, z: 0 } },
    { id: 'c', type: BuildingType.PARK, position: { x: 0.5, z: 0 } },
    null, 7,
  ];
  city.grid[5][5].buildingId = 'a';
  const file = { format: 'cityzen-towns', version: 1, exportedAt: 0, towns: [{
    city: { ...city, buildings: [...city.buildings, ...bad], resources: { ...city.resources, money: 'lots', happiness: 1e9 } },
    residents: [['x', 30], 'nobody'],
  }] };
  const manifest = { id: 'g', title: 'G', entry: 'index.html', width: 1, height: 1 };
  const cart = await encodeCart(PIXEL, manifest, { 'towns.json.gz': await gzip(Buffer.from(JSON.stringify(file))) }, 'x');
  const [town] = await readTownCart(cart);
  assert.doesNotMatch(town.city.name, /[<>]/);
  assert.equal(town.city.buildings.length, good);
  assert.equal(town.city.grid[5][5].buildingId, null);
  assert.equal(town.city.resources.happiness, 100);
  assert.equal(typeof town.city.resources.money, 'number');
  assert.deepEqual(town.residents, []);
});
