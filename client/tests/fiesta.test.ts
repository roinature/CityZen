import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

test('the Fiesta asset faces +X with its rear roof aerial behind the car centre', async () => {
  const bytes = await readFile(new URL('../public/models/fiesta/fiesta.glb', import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-texture-placeholder' };
  });
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(scene);
  assert.ok(Math.abs(bounds.getSize(new THREE.Vector3()).x - 1) < 1e-6);
  assert.ok(Math.abs(bounds.min.y) < 1e-6);
  // The Fiesta's aerial sits above the rear of the roof. Checking a real
  // landmark catches a reversed mesh even when routing and yaw agree perfectly.
  const aerial: THREE.Vector3[] = [];
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh) || Array.isArray(child.material) || child.material.name !== 'fiesta-FIESTA_plat') return;
    const vertices = child.geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(vertices, i).applyMatrix4(child.matrixWorld);
      if (point.y > bounds.max.y - .02) aerial.push(point);
    }
  });
  assert.ok(aerial.length > 0, 'the source model must include its roof aerial');
  assert.ok(aerial.every(point => point.x < -.05), 'the rear aerial must be on -X, leaving the nose facing +X');
});
