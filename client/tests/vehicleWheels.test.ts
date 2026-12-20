import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { rigVehicleWheels, advanceVehicleWheels } = await import('../src/world/VehicleWheels.ts');

test('separating wheels retains every triangle, UV, normalized colour and the original rest pose', () => {
  const tyre = new THREE.TorusGeometry(.025, .008, 8, 16).translate(.1795, .0393, -.078);
  const body = new THREE.BoxGeometry(.05, .04, .05).translate(0, .15, 0);
  const geometry = mergeGeometries([tyre, body]);
  geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(geometry.getAttribute('position').count * 3).fill(127), 3, true));
  const group = new THREE.Group(); group.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: 'pickup-chrome' })));
  const vertices = (root: THREE.Group) => {
    root.updateMatrixWorld(true);
    const result: string[] = [];
    root.traverse(n => {
      if (!(n instanceof THREE.Mesh)) return;
      const g = n.geometry, p = g.getAttribute('position'), uv = g.getAttribute('uv'), color = g.getAttribute('color');
      for (let i = 0; i < (g.index?.count ?? p.count); i++) {
        const v = g.index?.getX(i) ?? i, point = new THREE.Vector3().fromBufferAttribute(p, v).applyMatrix4(n.matrixWorld);
        assert.equal(color.getComponent(v, 0), 127 / 255);
        result.push([...point.toArray(), uv.getX(v), uv.getY(v)].map(x => x.toFixed(5)).join(':'));
      }
    });
    return result.sort();
  };
  const before = vertices(group);
  rigVehicleWheels(group, 'pickup');
  assert.deepEqual(vertices(group), before);
  const wheel = group.userData.vehicleWheels[0];
  assert.ok(wheel.spinner.children.length > 0);
  advanceVehicleWheels(group, Math.PI * 2 * wheel.radius);
  assert.ok(Math.abs(wheel.spinner.rotation.z) < 1e-8, 'one circumference makes one revolution');
});

test('motorcycle rolling uses the axle axis, nested scale, signed travel and front-only steering', () => {
  const root = new THREE.Group(), bank = new THREE.Group(); root.scale.setScalar(.65); root.add(bank);
  rigVehicleWheels(bank, 'kawasaki');
  const [front, rear] = bank.userData.vehicleWheels;
  const distance = front.radius * .65 * Math.PI / 2;
  advanceVehicleWheels(root, distance, .3);
  assert.ok(Math.abs(front.spinner.rotation.z + Math.PI / 2) < 1e-10);
  assert.equal(front.spinner.rotation.x, 0); assert.equal(front.spinner.rotation.y, 0);
  assert.equal(front.steering.rotation.y, .3); assert.equal(rear.steering.rotation.y, 0);
  advanceVehicleWheels(root, -distance, 0);
  assert.ok(Math.abs(front.spinner.rotation.z) < 1e-10);
  advanceVehicleWheels(root, 0, 0);
  assert.ok(Math.abs(front.spinner.rotation.z) < 1e-10);
});
