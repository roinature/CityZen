import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { it } from 'node:test';
import * as THREE from 'three';
import { BuildingType } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { buildServiceModelMesh } = await import('../src/world/ServiceModels.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { loadDLCBuildingModel, registerDLCBuildingModel, unregisterDLCBuildingModel } = await import('../src/world/DLCBuildingModels.ts');

/** A glTF of two triangles: a tall back at -Z and a low front at +Z, as packs draw their docks. */
function dockGltf(): string {
  const positions = new Float32Array([-1, 0, -1, 1, 0, -1, 0, 2, -1, -1, 0, -1, 1, 0, -1, 0, 0, 1]);
  const gltf = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 6, type: 'VEC3', min: [-1, 0, -1], max: [1, 2, 1] }],
    bufferViews: [{ buffer: 0, byteLength: positions.byteLength }],
    buffers: [{ byteLength: positions.byteLength, uri: `data:application/octet-stream;base64,${Buffer.from(positions.buffer).toString('base64')}` }],
  };
  return `data:application/json;base64,${Buffer.from(JSON.stringify(gltf)).toString('base64')}`;
}

it('turns the front of a pack dock to the water, whichever side it is on', async () => {
  const scope = globalThis as Record<string, unknown>;
  const before = { window: scope.window, self: scope.self, ProgressEvent: scope.ProgressEvent };
  scope.window ??= scope;
  scope.self ??= scope;
  scope.ProgressEvent ??= class extends Event {};
  registerDLCBuildingModel('qa-dock', BuildingType.WATERFRONT_DOCK, dockGltf());
  try {
    assert.equal(await loadDLCBuildingModel(BuildingType.WATERFRONT_DOCK), true);
    for (const [facing, x, z] of [['N', 0, -1], ['S', 0, 1], ['E', 1, 0], ['W', -1, 0]] as const) {
      const model = buildServiceModelMesh(BuildingType.WATERFRONT_DOCK, CITY_STYLES.classic, undefined, facing);
      model.updateMatrixWorld(true);
      let peak = new THREE.Vector3(0, -Infinity, 0);
      model.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        const at = child.geometry.attributes.position;
        for (let i = 0; i < at.count; i++) {
          const v = new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(child.matrixWorld);
          if (v.y > peak.y) peak = v;
        }
      });
      assert.ok(peak.x * x + peak.z * z < -0.1, `the tall back of a dock facing ${facing} stands inland`);
    }
  } finally {
    unregisterDLCBuildingModel('qa-dock');
    Object.assign(scope, before);
  }
});
