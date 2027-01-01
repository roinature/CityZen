import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import test from 'node:test';
import * as THREE from 'three';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { installVehicleTracks } = await import('../src/world/VehicleTracks.ts');
const { advanceVehicleWheels } = await import('../src/world/VehicleWheels.ts');
const data = await readFile(new URL('../../dlc/ww2-times/models/military-vehicle.glb', import.meta.url));
const gltf = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString());
const specs = gltf.nodes.find((node: { name: string }) => node.name === 'military-vehicle').extras.trackBelts;
const scale = .5;
function fixture() {
  const root = new THREE.Group(); root.scale.setScalar(scale);
  const old: number[] = [];
  root.userData.updateVehicleMotion = (distance: number) => old.push(distance);
  installVehicleTracks(root, specs, scale);
  return { root, belts: root.userData.trackBelts as Array<{ phase: number; z: number; links: THREE.Mesh[] }>, old };
}

test('uploaded military vehicle has two complete closed belts with shared detailed link geometry', () => {
  const { belts } = fixture();
  assert.equal(belts.length, 2);
  assert.ok(belts[0].z < 0 && belts[1].z > 0);
  assert.equal(belts[0].links.length, 108);
  const geometry = belts[0].links[0].geometry;
  assert.ok(belts.every(belt => belt.links.every(link => link.geometry === geometry)));
  for (const belt of belts) for (const link of belt.links) {
    assert.ok(link.position.y > 0, 'the shoe centre stays above the ground');
    assert.ok(Number.isFinite(link.rotation.z));
  }
});

test('forward travel circulates the top forwards and the ground run backwards', () => {
  const { root, belts, old } = fixture();
  const links = belts[0].links;
  const top = links.find(link => Math.abs(link.position.x) < .15 && link.position.y > .14 && Math.abs(link.rotation.z) < .1)!;
  const bottom = links.find(link => Math.abs(link.position.x) < .1 && link.position.y < .02)!;
  assert.ok(top && bottom);
  const [tx, bx] = [top.position.x, bottom.position.x];
  advanceVehicleWheels(root, .001, 0);
  assert.ok(top.position.x > tx);
  assert.ok(bottom.position.x < bx);
  assert.deepEqual(old, [.001], 'wheel animation remains connected');
});

test('reverse restores the pose, stopped belts stay still and instances have independent phases', () => {
  const first = fixture(), second = fixture();
  const poses = first.belts.map(belt => belt.links.map(link => link.position.clone()));
  advanceVehicleWheels(first.root, .018, 0);
  assert.ok(first.belts.every(belt => belt.phase > 0));
  assert.ok(second.belts.every(belt => belt.phase === 0));
  advanceVehicleWheels(first.root, -.018, 0);
  first.belts.forEach((belt, b) => belt.links.forEach((link, i) => assert.ok(link.position.distanceTo(poses[b][i]) < 1e-6)));
  const held = first.belts.map(belt => belt.phase);
  advanceVehicleWheels(first.root, 0, .4);
  assert.deepEqual(first.belts.map(belt => belt.phase), held);
});

test('turns give the outside belt more travel and long runs wrap cleanly around the loop', () => {
  const { root, belts } = fixture();
  advanceVehicleWheels(root, .01, .3);
  assert.ok(belts[0].phase > belts[1].phase);
  advanceVehicleWheels(root, 12345, 0);
  for (const belt of belts) {
    assert.ok(belt.phase >= 0 && belt.phase < 1);
    for (const link of belt.links) assert.ok(link.position.toArray().every(Number.isFinite));
  }
});
