import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as T, CityRoom, createEmptyGrid, BUILDING_BURN_SECONDS, BUILDING_FIRE_RESPONSE_SECONDS, S2C } from '@cityzen/shared';
import { finishConstruction } from '../../shared/tests/finishConstruction.ts';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
(globalThis as any).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillText() {}, measureText: () => ({ width: 64 }), beginPath() {}, moveTo() {}, bezierCurveTo() {}, closePath() {}, clip() {} }) }) };
const { CarManager } = await import('../src/world/CarManager.ts');
function setup(fleet = 1) {
  const events: Array<{ event: string; data: any }> = [];
  class Room extends CityRoom { protected override broadcast(event: string, data: any) { events.push({ event, data: structuredClone(data) }); } }
  const room = new Room('fire-response', 'Test', 'p', 'Player'); room.state.grid = createEmptyGrid(); room.state.buildings = []; room.setUnlimitedMoney(true);
  for (let x = 4; x <= 30; x++) room.placeBuilding('p', { x, z: 12 }, T.ROAD_STREET);
  room.placeBuilding('p', { x: 6, z: 13 }, T.FIRE_STATION);
  room.placeBuilding('p', { x: 18, z: 11 }, T.ZONE_RESIDENTIAL);
  finishConstruction(room.state);
  const target = room.state.buildings.find(b => b.type === T.ZONE_RESIDENTIAL)!; target.developmentLevel = 1;
  const depot = room.state.buildings.find(b => b.type === T.FIRE_STATION)!; room.setBuildingFleetSize(depot.id, fleet);
  const ignite = () => { room.applyShellBlast(18.5, 11.5, .1, target.id); room.applyShellBlast(18.5, 11.5, .1, target.id); };
  return { room, target, depot, ignite, events };
}

test('shell fires create one dispatch incident; arrival at tick zero grants a bounded work window and resolution preserves damage', () => {
  const { room, target, ignite, events } = setup(); ignite();
  const em = room.state.emergencies![0]; assert.equal(em.source, 'blast'); assert.equal(em.buildingId, target.id); assert.equal(target.blastFire?.remaining, BUILDING_BURN_SECONDS);
  assert.equal(room.resolveEmergency(em.id).success, false, 'no extinguishing before an engine arrives');
  assert.equal(room.markEmergencyResponding(em.id).success, true); assert.equal(em.respondingAtTick, 0);
  room.advanceBuildingFires(3); assert.equal(target.blastFire?.remaining, BUILDING_BURN_SECONDS);
  assert.equal(target.blastFire?.responseRemaining, BUILDING_FIRE_RESPONSE_SECONDS - 3);
  room.markEmergencyResponding(em.id); assert.equal(target.blastFire?.responseRemaining, BUILDING_FIRE_RESPONSE_SECONDS - 3, 'duplicate arrival never resets grace');
  assert.equal(room.resolveEmergency(em.id).success, true); assert.equal(target.blastFire, undefined); assert.equal(target.blastDamage, .6);
  room.advanceBuildingFires(100); assert.ok(room.state.buildings.includes(target)); assert.equal(room.state.emergencies!.length, 0);
  assert.equal(events.filter(e => e.event === S2C.EMERGENCY_STARTED).length, 1);
});

test('a real fire engine routes to a shell fire, waits for crew work, extinguishes it, and returns to its station', () => {
  const { room, target, ignite } = setup(); ignite();
  const manager = new CarManager(new THREE.Scene()); manager.setEnabled(false); manager.setMaxCars(0);
  let elapsed = 0, arrived = -1, resolved = -1, returned = false, recalled = false;
  manager.emergencyCrews = { deploy: () => true, working: () => arrived >= 0 && elapsed - arrived >= 2, recall: () => { recalled = true; }, aboard: () => recalled, release() {} };
  manager.onEmergencyArrived = id => { arrived = elapsed; room.markEmergencyResponding(id); };
  manager.onEmergencyResolved = id => { resolved = elapsed; assert.equal(room.resolveEmergency(id).success, true); };
  for (let frame = 0; frame < 60 * 100; frame++) {
    elapsed += 1 / 60; room.advanceBuildingFires(1 / 60); manager.update(1 / 60, room.state);
    if (resolved >= 0 && (manager as any).cars.some((c: any) => c.service?.kind === 'fire' && c.service.returning)) { returned = true; break; }
  }
  assert.ok(arrived >= 0 && arrived < BUILDING_BURN_SECONDS, `arrival ${arrived}s`);
  assert.ok(resolved >= arrived + 8, `arrival ${arrived}s, resolution ${resolved}s: work starts after walk-in`);
  assert.ok(returned); assert.equal(target.blastFire, undefined); assert.equal(target.blastDamage, .6); assert.ok(room.state.buildings.includes(target));
  manager.clear();
});

test('without a truck fleet the fire collapses the building and clears its incident', () => {
  const { room, target, ignite, events } = setup(0); ignite();
  const manager = new CarManager(new THREE.Scene()); manager.setEnabled(false); manager.setMaxCars(0); let arrivals = 0; manager.onEmergencyArrived = () => arrivals++;
  for (let i = 0; i < 60 * 49; i++) { manager.update(1 / 60, room.state); room.advanceBuildingFires(1 / 60); }
  assert.equal(arrivals, 0); assert.ok(!room.state.buildings.includes(target)); assert.equal(room.state.emergencies!.length, 0);
  assert.equal(events.filter(e => e.event === S2C.EMERGENCY_OUTCOME && e.data.outcome.resolution === 'failed').length, 1); manager.clear();
});

test('an abandoned response expires, further shells can overwhelm crews, and a collapsing structure cannot be saved', () => {
  const { room, target, ignite } = setup(); ignite(); const id = room.state.emergencies![0].id;
  room.markEmergencyResponding(id); room.advanceBuildingFires(BUILDING_FIRE_RESPONSE_SECONDS + 2); assert.equal(target.blastFire?.remaining, BUILDING_BURN_SECONDS - 2);
  room.applyShellBlast(18.5, 11.5, .1, target.id); assert.equal(room.state.emergencies!.length, 1); assert.equal(target.blastFire?.remaining, 1.2);
  room.advanceBuildingFires(1.3); assert.equal(target.blastFire?.collapsing, true); assert.equal(room.markEmergencyResponding(id).success, false); assert.equal(room.resolveEmergency(id).success, false);
});
