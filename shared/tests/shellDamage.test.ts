import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType as T, CityRoom, createEmptyGrid, setGridBuilding, BUILDING_BURN_SECONDS, type PlacedBuilding } from '@cityzen/shared';
function setup() {
  const room = new CityRoom('blast-town', 'Test', 'p', 'Player');
  room.state.grid = createEmptyGrid(); room.state.buildings = [];
  const put = (id: string, type: T, x: number, z: number, extra: Partial<PlacedBuilding> = {}) => {
    const b: PlacedBuilding = { id, type, position: { x, z }, placedBy: 'p', placedAt: 0, ...extra };
    room.state.buildings.push(b); setGridBuilding(room.state.grid, b); return b;
  };
  return { room, put };
}
test('shell hits persist damage, destroy a structure, clear its footprint and never pay a demolition refund', () => {
  const { room, put } = setup(); const b = put('house', T.ZONE_RESIDENTIAL, 8, 8, { developmentLevel: 1 });
  const money = room.state.resources.money;
  assert.equal(room.applyShellBlast(7.98, 8.5, .2, b.id).damaged, 1);
  assert.equal(b.blastDamage, .4);
  const restored = new CityRoom('blast-town', 'Test', 'p', 'Player', structuredClone(room.state));
  assert.equal(restored.state.buildings.find(x => x.id === b.id)?.blastDamage, .4);
  room.applyShellBlast(7.98, 8.5, .2, b.id); assert.equal(b.blastDamage, .8);
  room.applyShellBlast(7.98, 8.5, .2, b.id);
  assert.equal(room.state.buildings.length, 1, 'a lethal impact still allows a visible burn/collapse');
  room.advanceBuildingFires(1.2); assert.equal(b.blastFire?.collapsing, true);
  room.advanceBuildingFires(1.6);
  assert.equal(room.state.buildings.length, 0); assert.ok(!room.state.grid[8][8].buildingId);
  assert.equal(room.state.resources.money, money);
});
test('splash fades with distance, excludes empty zoning and roads, and high airbursts do not damage the ground', () => {
  const { room, put } = setup(); const near = put('near', T.ZONE_RESIDENTIAL, 8, 8, { developmentLevel: 1 });
  const far = put('far', T.ZONE_RESIDENTIAL, 10, 8, { developmentLevel: 1 });
  const empty = put('empty', T.ZONE_RESIDENTIAL, 8, 10); const road = put('road', T.ROAD_STREET, 7, 8);
  room.applyShellBlast(7.5, 8.5, 3); assert.equal(near.blastDamage, undefined);
  room.applyShellBlast(7.5, 8.5, 0); assert.ok(near.blastDamage! > 0 && near.blastDamage! < .28);
  assert.equal(far.blastDamage, undefined); assert.equal(empty.blastDamage, undefined); assert.equal(road.blastDamage, undefined);
  const before = near.blastDamage;
  for (const x of [NaN, Infinity, -1, 1000]) assert.equal(room.applyShellBlast(x, 8, 0).success, false);
  assert.equal(near.blastDamage, before);
});
test('high direct impacts damage only the struck structure; unrelated IDs cannot extend the blast radius', () => {
  const { room, put } = setup(); const b = put('house', T.ZONE_RESIDENTIAL, 8, 8, { developmentLevel: 1 });
  room.applyShellBlast(8.5, 8.5, 2, b.id); assert.equal(b.blastDamage, .4);
  room.applyShellBlast(2, 2, 0, b.id); assert.equal(b.blastDamage, .4);
});

test('polygon lots use their true boundary, including shared grid cells and empty bounding-box corners', () => {
  const { room, put } = setup();
  const boundary = [{ x: 8, z: 8 }, { x: 11, z: 8 }, { x: 8, z: 11 }];
  const b = put('polygon', T.ZONE_RESIDENTIAL, 8, 8, { developmentLevel: 1, parcel: {
    version: 1, boundary, front: boundary.slice(0, 2), back: boundary.slice(2), width: 3, depth: 3, area: 4.5, centre: { x: 9, z: 9 }, access: { x: 8, z: 7 },
  } });
  room.applyShellBlast(10.8, 10.8, 0); assert.equal(b.blastDamage, undefined);
  room.applyShellBlast(8.2, 8.2, 2, b.id); assert.equal(b.blastDamage, .4);
});

test('a blast just outside a town still reaches structures on its border', () => {
  const { room, put } = setup(); const b = put('edge', T.ZONE_RESIDENTIAL, 0, 8, { developmentLevel: 1 });
  assert.equal(room.applyShellBlast(-.02, 8.5, .2, b.id).damaged, 1); assert.equal(b.blastDamage, .4);
});


test('heavy damage burns without another hit, then collapses and clears the authoritative grid', () => {
  const { room, put } = setup(); const b = put('burn', T.ZONE_RESIDENTIAL, 8, 8, { developmentLevel: 1 });
  room.applyShellBlast(7.98, 8.5, .2, b.id); assert.equal(b.blastFire, undefined);
  room.applyShellBlast(7.98, 8.5, .2, b.id); assert.deepEqual(b.blastFire, { remaining: BUILDING_BURN_SECONDS });
  room.advanceBuildingFires(BUILDING_BURN_SECONDS - 1); assert.equal(b.blastFire?.remaining, 1); assert.equal(b.blastFire?.collapsing, undefined);
  const restored = new CityRoom('blast-town', 'Test', 'p', 'Player', structuredClone(room.state));
  assert.equal(restored.state.buildings.find(x => x.id === b.id)?.blastFire?.remaining, 1);
  restored.advanceBuildingFires(1.5); const collapsed = restored.state.buildings.find(x => x.id === b.id)!;
  assert.equal(collapsed.blastDamage, 1); assert.equal(collapsed.blastFire?.collapsing, true); assert.ok(Math.abs(collapsed.blastFire!.remaining - 1.1) < 1e-6);
  assert.equal(restored.state.grid[8][8].buildingId, b.id);
  restored.advanceBuildingFires(2); assert.equal(restored.state.buildings.length, 0); assert.ok(!restored.state.grid[8][8].buildingId);
});

test('fire time is independent of paused town growth and invalid/zero time cannot advance it', () => {
  const { room, put } = setup(); const b = put('burn', T.ZONE_RESIDENTIAL, 8, 8, { developmentLevel: 1, blastDamage: .8, blastFire: { remaining: 6 } });
  room.state.clock.speed = 0; const tick = room.state.tick, money = room.state.resources.money;
  for (const seconds of [0, -1, NaN, Infinity]) room.advanceBuildingFires(seconds);
  assert.equal(b.blastFire?.remaining, 6);
  room.advanceBuildingFires(8); assert.equal(room.state.buildings.length, 0);
  assert.equal(room.state.tick, tick); assert.equal(room.state.resources.money, money);
});

test('additional hits shorten a burning fuse but never restart a collapse', () => {
  const { room, put } = setup(); const b = put('burn', T.ZONE_RESIDENTIAL, 8, 8, { developmentLevel: 1, blastDamage: .8, blastFire: { remaining: 5 } });
  room.applyShellBlast(8.5, 8.5, .2, b.id); assert.equal(b.blastFire?.remaining, 1.2);
  room.advanceBuildingFires(1.4); const remaining = b.blastFire!.remaining;
  room.applyShellBlast(8.5, 8.5, .2, b.id); assert.equal(b.blastFire?.remaining, remaining); assert.equal(b.blastFire?.collapsing, true);
});
