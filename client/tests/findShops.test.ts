import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, ZoneDensity, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { findShops } = await import('../src/agent/findShops.ts');
const { CityBuildings } = await import('../src/world/CityBuildings.ts');

/** A high street: a row of grown shops along a road, some medium-density ones sharing a building, and homes. */
function town(): CityState {
  const buildings: PlacedBuilding[] = [];
  const put = (type: BuildingType, x: number, z: number, more: Partial<PlacedBuilding> = {}) =>
    buildings.push({ id: `b${x},${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0, ...more });
  for (let x = 0; x < 60; x++) put(BuildingType.ROAD_STREET, x, 10, { orientation: 'EW' });
  for (let x = 0; x < 60; x++) put(BuildingType.ZONE_COMMERCIAL, x, 11, { density: x < 30 ? ZoneDensity.LOW : ZoneDensity.MEDIUM, developmentLevel: 1 });
  for (let x = 0; x < 10; x++) put(BuildingType.ZONE_RESIDENTIAL, x, 9, { density: ZoneDensity.LOW, developmentLevel: 1 });
  // Zoned but not grown: no shop yet.
  put(BuildingType.ZONE_COMMERCIAL, 5, 12, { density: ZoneDensity.LOW, developmentLevel: 0 });
  return { buildings } as unknown as CityState;
}

test('lists a town\'s shops by trade, as they are drawn', () => {
  const city = town();
  const shops = CityBuildings.shopsIn(city.buildings);
  // Medium lots share buildings, so there are fewer shops than grown lots.
  assert.ok(shops.length >= 30 && shops.length < 60, `${shops.length} shops`);
  assert.ok(shops.every(s => s.z === 11));
  const barbers = findShops(city, 'all the barber shops');
  assert.ok(barbers);
  assert.equal(barbers.label, 'barbers');
  assert.equal(barbers.places.length, shops.filter(s => s.kind === 'barber').length);
  assert.ok(barbers.places.length > 0, 'a high street this long has a barber');
  assert.ok(barbers.places.every(p => p.name === 'Barber'));
  assert.equal(findShops(city, 'hairdressers')?.places.length, barbers.places.length);
  assert.equal(findShops(city, 'shops')?.places.length, shops.length);
  assert.equal(findShops(city, 'tattoo parlours')?.label, 'tattoo parlours');
});

test('leaves what names no trade to the game\'s own search', () => {
  assert.equal(findShops(town(), 'police stations'), null);
  assert.equal(findShops(town(), 'commercial lots'), null);
  assert.equal(findShops(null, 'barbers'), null);
});
