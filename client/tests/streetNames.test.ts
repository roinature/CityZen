import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, CityRoom, collectStreets, generatedStreetName, streetNamesAt, STREET_THEMES, type PlacedBuilding, type StreetNaming } from '@cityzen/shared';
const road = (x: number, z: number): PlacedBuilding => ({ id: `${x},${z}`, type: BuildingType.ROAD_STREET, position: { x, z }, placedBy: 'test', placedAt: 0 });
const grid = () => [...Array.from({ length: 9 }, (_, x) => road(x + 1, 5)), ...Array.from({ length: 9 }, (_, z) => road(5, z + 1)).filter(b => b.position.z !== 5)];

test('connected runs cross intersections; ordering does not affect names and separate runs stay separate', () => {
  const roads = grid();
  const streets = collectStreets(roads);
  assert.equal(streets.length, 2);
  assert.deepEqual(collectStreets([...roads].reverse()), streets);
  assert.deepEqual(streetNamesAt(streets, 5, 5), streets.map(s => s.name));
  assert.equal(collectStreets([...roads, road(20, 5), road(21, 5)]).length, 3);
  assert.equal(collectStreets([road(1, 1)]).length, 0);
});

test('all generator themes are repeatable and vary with the seed', () => {
  for (const theme of Object.keys(STREET_THEMES) as Array<keyof typeof STREET_THEMES>) {
    assert.equal(generatedStreetName('x:5:1', theme, 12), generatedStreetName('x:5:1', theme, 12));
    assert.notEqual(generatedStreetName('x:5:1', theme, 12), generatedStreetName('x:5:1', theme, 13));
  }
});

test('saved names survive extensions, splits and JSON save/reload, and input is validated atomically', () => {
  const room = new CityRoom('names-test', 'Test', 'owner', 'Owner'); room.state.buildings = grid();
  const streets = collectStreets(room.state.buildings);
  const naming: StreetNaming = { theme: 'coastal', seed: 4, names: Object.fromEntries(streets.flatMap((s, i) => s.cells.map(key => [key, i ? 'Lighthouse Avenue' : 'Harbor & Pine']))) };
  assert.ok(room.setStreetNames(naming).success);
  const before = structuredClone(room.state.streetNaming);
  for (const invalid of [null, { ...naming, theme: '__proto__' }, { ...naming, names: { bad: 'No' } }, { ...naming, names: { [streets[0].cells[0]]: ' ' } }, { ...naming, names: { [streets[0].cells[0]]: 'a'.repeat(33) } }]) {
    assert.equal(room.setStreetNames(invalid).success, false); assert.deepEqual(room.state.streetNaming, before);
  }
  const restored = new CityRoom('names-test', 'Test', 'owner', 'Owner', JSON.parse(JSON.stringify(room.state)));
  assert.equal(collectStreets(restored.state.buildings, restored.state.streetNaming)[0].name, 'Harbor & Pine');
  const extended = collectStreets([...room.state.buildings, road(0, 5), road(10, 5)], naming);
  assert.equal(extended.find(s => s.axis === 'x')?.name, 'Harbor & Pine');
  const split = collectStreets(room.state.buildings.filter(b => b.position.x !== 5 || b.position.z !== 5), naming);
  assert.equal(split.filter(s => s.axis === 'x' && s.name === 'Harbor & Pine').length, 2);
});

test('avenue and highway lanes form one street each, with no fake transverse streets', () => {
  for (const type of [BuildingType.ROAD_AVENUE, BuildingType.ROAD_HIGHWAY]) for (const orientation of ['EW', 'NS'] as const) {
    const roads = Array.from({ length: 8 }, (_, i) => ({ ...road(orientation === 'EW' ? i + 1 : 5, orientation === 'EW' ? 5 : i + 1), type, orientation }));
    const streets = collectStreets(roads);
    assert.equal(streets.length, 1); assert.equal(streets[0].axis, orientation === 'EW' ? 'x' : 'z');
    assert.ok(streets[0].cells.length > roads.length);
  }
});
