import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityRoom, createEmptyGrid } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
(globalThis as any).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { damageVehicle, updateVehicleDamage, repairVehicle, disposeVehicleDamage, vehicleDamage, vehicleDestroyed, vehicleBurning, FIRE_DAMAGE } = await import('../src/world/CarDamage.ts');
const { CarManager } = await import('../src/world/CarManager.ts');
function model(geometry = new THREE.BoxGeometry(.5, .2, .22), material = new THREE.MeshStandardMaterial({ color: 0x859567 })) {
  const root = new THREE.Group(); const body = new THREE.Mesh(geometry, material); body.position.y = .1; root.add(body); return root;
}
const hit = (root: THREE.Group, damage: number) => damageVehicle(root, 0, 0, 1, 0, damage / .3);
function advance(root: THREE.Group, seconds: number, allowFire = true) {
  let explosions = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) if (updateVehicleDamage(root, 1 / 60, allowFire)) explosions++;
  return explosions;
}

test('critical vehicle damage burns first, detonates once and leaves a charred, irreparable wreck', () => {
  const root = model(); hit(root, FIRE_DAMAGE);
  assert.equal(advance(root, .5), 0); assert.equal(vehicleBurning(root), true); assert.ok(root.getObjectByName('vehicle-fire'));
  assert.equal(advance(root, 3.2), 1); assert.equal(vehicleDestroyed(root), true); assert.equal(vehicleDamage(root), 1);
  assert.equal(vehicleBurning(root), false); assert.equal(repairVehicle(root, 1), 1);
  assert.equal(advance(root, 20), 0); assert.equal(root.getObjectByName('vehicle-fire'), undefined);
  hit(root, 1); assert.equal(advance(root, 5), 0); assert.equal(vehicleDamage(root), 1);
});

test('maximum damage shortens the fuse but still gives a visible burning phase', () => {
  const root = model(); hit(root, 1);
  assert.equal(advance(root, .5), 0); assert.equal(vehicleBurning(root), true);
  assert.equal(advance(root, .3), 1); assert.equal(vehicleDestroyed(root), true);
});

test('engine smoke below the fire threshold never explodes; paused time and controlled vehicles do not ignite', () => {
  const root = model(); hit(root, .65); assert.equal(advance(root, 10), 0); assert.ok(root.userData.damage.smoke); assert.equal(vehicleBurning(root), false);
  hit(root, .2); updateVehicleDamage(root, 0); assert.equal(vehicleBurning(root), false);
  assert.equal(advance(root, 10, false), 0); assert.equal(vehicleBurning(root), false); assert.equal(vehicleDestroyed(root), false);
});

test('repairing before detonation extinguishes the fire, cancels the fuse and frees its resources', () => {
  const root = model(); hit(root, .8); advance(root, 2);
  const fire = root.userData.damage.fire; let freed = 0;
  fire.group.children.find((c: any) => c.isSprite).material.map.addEventListener('dispose', () => freed++);
  repairVehicle(root, .2); assert.equal(freed, 1); assert.equal(root.getObjectByName('vehicle-fire'), undefined);
  assert.equal(advance(root, 10), 0); assert.equal(vehicleDestroyed(root), false);
  hit(root, .2); assert.equal(advance(root, 2), 0, 'a new fire has a new fuse');
  disposeVehicleDamage(root); assert.equal(root.getObjectByName('vehicle-fire'), undefined); assert.equal(root.userData.damage, undefined);
});

test('burning and charring one instance never change shared models; effects follow nested vehicle transforms', () => {
  const geometry = new THREE.BoxGeometry(.5, .2, .22), material = new THREE.MeshStandardMaterial({ color: 0x859567 });
  const a = model(geometry, material), b = model(geometry, material), parent = new THREE.Group();
  parent.position.set(10, 3, -8); parent.rotation.y = 1; parent.scale.setScalar(2); a.scale.setScalar(.5); parent.add(a);
  hit(a, 1); advance(a, 1);
  assert.equal(vehicleDestroyed(a), true); assert.equal(vehicleDamage(b), 0); assert.equal((b.children[0] as THREE.Mesh).geometry, geometry);
  assert.equal(material.color.getHex(), 0x859567); assert.notEqual((a.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material.color.getHex(), material.color.getHex());
  const fx = a.getObjectByName('vehicle-fire')!; const pos = fx.getWorldPosition(new THREE.Vector3());
  assert.ok(pos.distanceTo(parent.position) < .3); assert.ok(fx.getWorldScale(new THREE.Vector3()).distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-6);
});

test('real traffic stops burning vehicles, rejects boarding, signals exactly one explosion and keeps controlled vehicles safe', () => {
  const scene = new THREE.Scene(), manager = new CarManager(scene);
  const room = new CityRoom('fire-test', 'Test', 'qa', 'QA'); room.state.grid = createEmptyGrid(); room.state.buildings = [];
  manager.setEnabled(false); manager.setMaxCars(0); manager.update(1 / 60, room.state);
  const root = model(), car = manager.spawnParkedVehicle(root, 8, 8, 0)!;
  let explosions = 0; manager.onVehicleExplosion = source => { assert.equal(source, root); explosions++; };
  hit(root, .75); assert.equal(manager.canBoard(car), false); assert.equal(manager.takeControl(car), false);
  for (let i = 0; i < 250; i++) manager.update(1 / 60, room.state);
  assert.equal(explosions, 1); assert.equal(vehicleDestroyed(root), true); assert.equal((car as any).manual, 'parked'); assert.ok((car as any).wreckedAt !== undefined);
  assert.equal(manager.nearestRideable(8, 8, 2), null);
  const controlled = model(), driven = manager.spawnParkedVehicle(controlled, 12, 12, 0)!;
  assert.equal(manager.takeControl(driven), true); hit(controlled, 1);
  for (let i = 0; i < 250; i++) manager.update(1 / 60, room.state);
  assert.equal(explosions, 1); assert.equal(vehicleDestroyed(controlled), false); assert.equal(vehicleBurning(controlled), false);
  manager.clear(); assert.equal(root.getObjectByName('vehicle-fire'), undefined);
});
