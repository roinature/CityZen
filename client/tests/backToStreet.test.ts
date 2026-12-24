import test from 'node:test';
import assert from 'node:assert/strict';
import { LastStreetMemory, type LastStreetLocation } from '../src/world/explore/LastStreet.ts';

const spot: LastStreetLocation = {
  cityId: 'home', kind: 'walk', x: 42.25, z: 17.75, yaw: -1.3, view: 1, helicopter: 'scout',
};

test('no last street location before any trip', () => {
  const memory = new LastStreetMemory();
  assert.equal(memory.has(), false);
  assert.equal(memory.get(), null);
});

test('leaving the street remembers the spot, facing and camera view', () => {
  const memory = new LastStreetMemory();
  memory.remember(spot);
  assert.equal(memory.has(), true);
  assert.deepEqual(memory.get(), spot);
  // Copies, so callers cannot change the remembered spot by accident.
  const copy = memory.get()!;
  copy.x = 0;
  assert.equal(memory.get()!.x, 42.25);
  // A later trip replaces the earlier spot.
  memory.remember({ ...spot, x: 10.5, yaw: 0.4 });
  assert.equal(memory.get()!.x, 10.5);
  assert.equal(memory.get()!.yaw, 0.4);
});

test('broken coordinates are never remembered', () => {
  const memory = new LastStreetMemory();
  memory.remember({ ...spot, x: NaN });
  assert.equal(memory.has(), false);
  memory.remember({ ...spot, yaw: Infinity });
  assert.equal(memory.has(), false);
});

test('clearing forgets the spot, as on a new, loaded or restarted city', () => {
  const memory = new LastStreetMemory();
  memory.remember(spot);
  memory.clear();
  assert.equal(memory.has(), false);
  assert.equal(memory.get(), null);
});

test('a trip that ended in a neighbouring town moves its spot into that town\'s cells', () => {
  const memory = new LastStreetMemory();
  memory.remember({ ...spot, x: 64 + 12.5, z: -3.25 });
  memory.shift(64, -64, 'east');
  assert.deepEqual(memory.get(), { ...spot, x: 12.5, z: 60.75, cityId: 'east' });
});

test('vehicles that cannot be put back in place come back on foot', () => {
  for (const kind of ['walk', 'drive', 'fly', 'boat', 'swim'] as const) assert.equal(LastStreetMemory.returnKind(kind), kind);
  assert.equal(LastStreetMemory.returnKind('ride'), 'walk');
  assert.equal(LastStreetMemory.returnKind('train'), 'walk');
});

test('a saved spot outside the region is pulled back inside it', () => {
  const size = 64;
  assert.deepEqual(LastStreetMemory.clampToRegion(20.5, 30.5, size, 2), { x: 20.5, z: 30.5 });
  assert.deepEqual(LastStreetMemory.clampToRegion(-500, 9000, size, 2), { x: -2 * size + 0.5, z: 3 * size - 0.5 });
  // Neighbouring tiles of the region stay as they are.
  assert.deepEqual(LastStreetMemory.clampToRegion(-40.5, 150.5, size, 2), { x: -40.5, z: 150.5 });
});
