import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { CarDynamics } = await import('../src/world/explore/CarDynamics.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { HEAVY_TRAFFIC, heavyModelOf, heavyModelOfId } = await import('../src/world/HeavyVehicles.ts');
const { registerDLCVehicleModel, unregisterDLCVehicleModel } = await import('../src/world/DLCVehicleModels.ts');
const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
type Model = ConstructorParameters<typeof CarDynamics>[0];
function kmhAfter(model: Model, seconds: number): number {
  const car = new CarDynamics(model); let v = 0;
  for (let i = 0; i < seconds * 60; i++) v = car.step(1 / 60, v, { ...idle, forward: true }, true, 2.5);
  return v * 36;
}

test('heavy vehicles pull away slower and top out lower than a car', () => {
  for (const model of ['abrams-tank', 'battle-tank', 'half-track', 'lorry', 'daf', 'bus', 'fire', 'ambulance'] as const) {
    assert.ok(kmhAfter(model, 3) < kmhAfter('civic', 3) * 0.85, `${model} pulls away slower`);
    assert.ok(kmhAfter(model, 90) < kmhAfter('civic', 90), `${model} tops out lower`);
    assert.ok(HEAVY_TRAFFIC[model].accel < 1);
  }
  assert.ok(kmhAfter('battle-tank', 90) <= 42.5);
  assert.ok(kmhAfter('battle-tank', 3) < kmhAfter('lorry', 3));
});

test('pack vehicles are classed by id, weapon and service role; cars and carts are not heavy', () => {
  assert.equal(heavyModelOfId('ww2-times:sherman-tank'), 'battle-tank');
  assert.equal(heavyModelOfId('ww2-times:deuce-truck'), 'lorry');
  assert.equal(heavyModelOfId('civic'), null);
  registerDLCVehicleModel('t:panzer', 'x.glb', { weapon: 'cannon', drawnBy: 'none' });
  registerDLCVehicleModel('t:coach', 'x.glb', { serviceRole: 'bus' });
  registerDLCVehicleModel('t:cart', 'x.glb', { serviceRole: 'garbage', drawnBy: 'ox' });
  registerDLCVehicleModel('t:cab', 'x.glb', { serviceRole: 'taxi' });
  try {
    assert.equal(heavyModelOfId('t:panzer'), 'battle-tank');
    assert.equal(heavyModelOfId('t:cart'), null);
    assert.equal(heavyModelOfId('t:cab'), null);
    const wrapper = new THREE.Group();
    Object.assign(wrapper.userData, { vehicleModel: 'default', dlcVehicleId: 't:coach' });
    assert.equal(heavyModelOf(wrapper), 'bus');
  } finally { for (const id of ['panzer', 'coach', 'cart', 'cab']) unregisterDLCVehicleModel(`t:${id}`); }
});

test('a tank taken from the street drives as a tank', () => {
  const mesh = new THREE.Group();
  mesh.add(new THREE.Mesh(new THREE.BoxGeometry(.5, .2, .25)));
  mesh.userData.dlcVehicleId = 'ww2-times:sherman-tank';
  const traveller = new CarTraveller(false);
  const world = { traffic: { takeControl: () => true, hasDriver: () => false }, heightAt: () => 0 };
  try { traveller.board(world as never, { mesh, x: 0, z: 0, yaw: 0, v: 0 } as never); } catch { /* the stub world has no ground to settle on */ }
  assert.equal((traveller as unknown as { dynamics: { model: string } }).dynamics.model, 'battle-tank');
});
