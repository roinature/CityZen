import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BuildingType, type CityState, type HeightField, type UtilityGridReport } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { AQUEDUCT_BOXES, aqueductKitFrom, createAqueductTile } = await import('../src/world/Aqueduct.ts');
const { UtilityOverlay } = await import('../src/world/UtilityOverlay.ts');
const { withGround } = await import('../src/world/ground.ts');

async function romanKit() {
  const bytes = await readFile(new URL('../../dlc/roman-times/models/aqueduct/aqueduct.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  return aqueductKitFrom(scene);
}
const triangles = (root: THREE.Object3D) => {
  let sum = 0;
  root.traverse(c => { if (c instanceof THREE.Mesh) sum += (c.geometry.index ?? c.geometry.attributes.position).count / 3; });
  return sum;
};

test('the Imperial Rome aqueduct model fits the tile the plain one filled', async () => {
  const model = createAqueductTile(['E', 'W'], await romanKit());
  const plain = createAqueductTile(['E', 'W'], AQUEDUCT_BOXES);
  assert.equal(triangles(plain), 84);
  assert.ok(triangles(model) <= 800);
  const size = new THREE.Box3().setFromObject(model);
  assert.ok(Math.abs(size.min.y) < 1e-6);
  const expected = [1, 1.09, 0.38];
  size.getSize(new THREE.Vector3()).toArray().forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-3));
});

test('a file without piers or arms is refused', () => {
  assert.throws(() => aqueductKitFrom(new THREE.Group()), /pier_\* and arm_\*/);
});

test('arms of neighbouring aqueducts meet on sloping ground', () => {
  const overlay = new UtilityOverlay();
  const tile = (x: number) => ({ id: `p${x}`, type: BuildingType.UTILITY_WATER_PIPE, position: { x, z: 2 }, placedBy: 'p', placedAt: 0 });
  const state = { eraRules: { aqueducts: true }, buildings: [tile(2), tile(3)] } as unknown as CityState;
  const report = { gridSize: 8, waterPipeState: new Map() } as unknown as UtilityGridReport;
  const hill = { scale: 1, heightAt: (x: number) => x * 0.2 } as unknown as HeightField;
  withGround(hill, () => (overlay as unknown as { rebuildAqueducts(s: CityState, r: UtilityGridReport): void }).rebuildAqueducts(state, report));
  const arms = overlay.aqueductsGroup.getObjectByName('aqueduct-arm_stone') as THREE.InstancedMesh;
  assert.equal(arms.count, 2);
  const ends = [0, 1].map(i => {
    const m = new THREE.Matrix4();
    arms.getMatrixAt(i, m);
    return new THREE.Vector3(0.5, 0, 0).applyMatrix4(m);
  });
  assert.ok(ends[0].distanceTo(ends[1]) < 1e-5);
  assert.ok(Math.abs(ends[0].y - 0.6) < 1e-5);
});
