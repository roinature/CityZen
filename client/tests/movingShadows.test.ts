import { registerHooks } from 'node:module';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { createBoatMesh } = await import('../src/world/BoatManager.ts');
const { TRIPO_VESSELS, createTripoVessel, loadTripoVessel } = await import('../src/world/TripoVessels.ts');
const { registerExtraModel } = await import('../src/world/ExtraModels.ts');
const { getActiveDLCBoatSpecs, loadDLCBoatModel, registerDLCBoatModel, setActiveCultureBoatFilter } = await import('../src/world/DLCBoatModels.ts');
const { addShipContainers } = await import('../src/world/CargoShip.ts');
const { FreightPortOperations } = await import('../src/world/FreightPortOperations.ts');

// A moving object that casts a shadow makes ShadowCache redraw the whole shadow map every frame,
// which cost a third of the frame rate at street level.
function assertNoCasters(root: THREE.Object3D, what: string): void {
  let meshes = 0;
  root.traverse(part => {
    if ((part as THREE.Mesh).isMesh) meshes++;
    assert.equal(part.castShadow, false, `${what}: ${part.name || part.type} casts a shadow`);
  });
  assert.ok(meshes > 0, `${what} is drawn`);
}

// Any model file will do: what matters is how the game sets up what it loads.
mock.method(GLTFLoader.prototype, 'loadAsync', async () => {
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 0.3), new THREE.MeshStandardMaterial()));
  return { scene };
});

test('no boat casts a shadow, whichever model it is drawn with', async () => {
  for (const kind of ['cargo', 'ferry', 'sailboat', 'yacht', 'fishing', 'superyacht'] as const) assertNoCasters(createBoatMesh(kind).group, kind);

  for (const { id, kind } of TRIPO_VESSELS) {
    registerExtraModel(id, 'test', `${id}.glb`);
    await loadTripoVessel(id);
    assert.ok(createTripoVessel(id), `${id} loaded`);
    const { group } = createBoatMesh(kind, undefined, id);
    assert.equal(group.name, id);
    assertNoCasters(group, id);
  }
});

test('no boat from a pack casts a shadow', async t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });
  t.after(() => {
    setActiveCultureBoatFilter(undefined);
    if (before) Object.defineProperty(globalThis, 'window', before); else delete (globalThis as { window?: unknown }).window;
  });
  registerDLCBoatModel('pack-ferry', 'pack-ferry.glb', { cultureId: 'test', roles: ['ferry'] });
  setActiveCultureBoatFilter('test', true);
  assert.equal(await loadDLCBoatModel(getActiveDLCBoatSpecs()[0]), true);
  const { group } = createBoatMesh('ferry');
  assert.equal(group.name, 'dlc-boat-pack-ferry');
  assertNoCasters(group, 'pack boat');
});

test('cargo casts no shadow, aboard or in the yard it is lifted from', () => {
  const ship = new THREE.Group();
  addShipContainers(ship, 0.1, 3);
  assertNoCasters(ship, 'ship containers');
  const port = new THREE.Group();
  const yard = new FreightPortOperations(port, [], 0.064);
  port.traverse(part => { if (part.name === 'freight-container') assertNoCasters(part, 'yard container'); });
  yard.dispose();
});
