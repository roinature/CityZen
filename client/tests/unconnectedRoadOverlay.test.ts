import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, createEmptyGrid, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, beginPath() {}, arc() {}, fill() {} }) }),
};
const { UnconnectedRoadOverlay } = await import('../src/scene/UnconnectedRoadOverlay.ts');

const street = (x: number, z: number): PlacedBuilding =>
  ({ id: `r${x}-${z}`, type: BuildingType.ROAD_STREET, position: { x, z }, placedBy: 'p', placedAt: 0 });

test('each unconnected road tile is marked, facing up, until the road is joined up', () => {
  const overlay = new UnconnectedRoadOverlay(new THREE.Group());
  const state = { grid: createEmptyGrid(64), buildings: [street(0, 5), street(1, 5), street(4, 5), street(5, 5)] } as unknown as CityState;
  overlay.update(state);
  const mesh = overlay.group.children[0] as THREE.Mesh;
  const box = new THREE.Box3().setFromObject(mesh);
  assert.deepEqual([box.min.x, box.max.x, box.min.z, box.max.z], [4, 6, 5, 6]);
  mesh.geometry.computeVertexNormals();
  assert.ok(mesh.geometry.attributes.normal.getY(0) > 0.99, 'visible from above');

  overlay.update(state);
  assert.equal(overlay.group.children[0], mesh, 'nothing is redrawn while nothing changes');

  state.buildings.push(street(2, 5), street(3, 5));
  overlay.update(state);
  assert.equal(overlay.group.children.length, 0);
});
