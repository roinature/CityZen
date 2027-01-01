import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CityRoom, createEmptyGrid, setGridBuilding, S2C, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
(globalThis as any).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { BuildingDamageEffects } = await import('../src/world/BuildingDamageEffects.ts');
const { BuildingCollapse } = await import('../src/world/BuildingCollapse.ts');
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');
const building = (): PlacedBuilding => ({ id: 'house', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 8, z: 8 }, placedBy: 'p', placedAt: 0, developmentLevel: 1, blastDamage: .8, blastFire: { remaining: 6 } });

test('building fire becomes collapse dust and rubble, and old effects are bounded and cleaned up', () => {
  const fx = new BuildingDamageEffects(), b = building();
  fx.sync([b], () => 0, () => .7); fx.update(.1); assert.ok(fx.group.getObjectByName('building-fire'));
  b.blastFire = { collapsing: true, remaining: 1.6 }; fx.sync([b], () => 0, () => .7); fx.update(.8);
  assert.ok(Math.abs(fx.collapseProgress(b.id) - .5) < 1e-6);
  const mark = (fx as any).marks.get(b.id); assert.ok(mark.dust.some((s: any) => s.visible));
  fx.sync([], () => 0, () => 0); fx.update(.1); assert.equal(fx.group.getObjectByName('building-fire'), undefined); assert.equal(mark.back.visible, false);
  assert.ok(mark.debris.children.every((p: any) => p.visible)); assert.equal(fx.group.children.length, 1, 'rubble outlives the destroyed building');
  fx.update(46); assert.equal(fx.group.children.length, 0); fx.clear();
});

test('collapse poses affect only the chosen instances/group and restore every original matrix before rebuild', () => {
  const b = building(), mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 2);
  const original = new THREE.Matrix4().makeTranslation(8.5, .5, 8.5), neighbour = new THREE.Matrix4().makeTranslation(11.5, .5, 8.5);
  mesh.setMatrixAt(0, original); mesh.setMatrixAt(1, neighbour);
  const group = new THREE.Group(); group.position.set(8.5, 0, 8.5); group.scale.setScalar(2); const material = mesh.material;
  const collapse = new BuildingCollapse(); collapse.apply(b, .8, 0, [{ mesh, index: 0 }], group);
  const matrix = new THREE.Matrix4(); mesh.getMatrixAt(0, matrix); assert.ok(new THREE.Vector3().setFromMatrixScale(matrix).y < .3);
  mesh.getMatrixAt(1, matrix); assert.deepEqual(matrix.elements, neighbour.elements); assert.equal(mesh.material, material);
  assert.ok(group.scale.y < .6);
  collapse.reset(); mesh.getMatrixAt(0, matrix); assert.deepEqual(matrix.elements, original.elements); assert.deepEqual(group.scale.toArray(), [2, 2, 2]);
  collapse.apply(b, .5, 0, [{ mesh, index: 0 }], group); collapse.reset(); mesh.getMatrixAt(0, matrix); assert.deepEqual(matrix.elements, original.elements);
});

test('host combat timer resumes saved fires while town simulation is suspended, then stops without leaking timers', async () => {
  const room = new CityRoom('fire-town', 'Fire', 'owner', 'Mayor'); room.state.grid = createEmptyGrid(); room.state.buildings = [];
  const b = building(); b.blastFire = { remaining: .02, collapsing: true }; room.state.buildings.push(b); setGridBuilding(room.state.grid, b);
  const events: string[] = [];
  const host = new LocalCityHost('fire-world', 'owner', { version: 2, worldId: 'fire-world', clock: room.state.clock, population: [], cities: [{ city: room.state, createdAt: 1, savedAt: 1 }], savedAt: 1 }, {
    onCityEvent(_id: string, event: string) { events.push(event); }, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {},
  });
  try {
    host.setSuspended(true); host.start(); const tick = host.getCityState(room.id)!.tick;
    await new Promise(resolve => setTimeout(resolve, 240));
    assert.equal(host.getCityState(room.id)!.buildings.length, 0); assert.equal(host.getCityState(room.id)!.tick, tick);
    assert.equal(events.filter(e => e === S2C.BUILDING_DEMOLISHED).length, 1); assert.equal((host as any).buildingFireTimer, null);
  } finally { host.discard(); assert.equal((host as any).buildingFireTimer, null); }
});

test('imported model geometry positions fire over the structure instead of a yard or tree collider', () => {
  const fx = new BuildingDamageEffects(), b = building();
  fx.sync([b], () => 2, () => 100, () => new THREE.Box3(new THREE.Vector3(20, 2, 30), new THREE.Vector3(22, 3, 32)));
  const mark = (fx as any).marks.get(b.id);
  assert.equal(mark.x, 21); assert.equal(mark.z, 31); assert.equal(mark.height, 1); assert.equal(mark.w, 2);
  fx.update(.1); const pos = mark.fire.group.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(pos.x - 21) < 1e-6); assert.ok(pos.y > 2 && pos.y < 3); fx.clear();
});
