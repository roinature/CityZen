import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    return url.includes('/client/src/')
      ? { ...loaded, source: String(loaded.source).replaceAll('import.meta.env.BASE_URL', '"http://localhost/"')
        .replaceAll('(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL', '"http://localhost/"') }
      : loaded;
  },
});
(globalThis as { self?: unknown }).self ??= globalThis;
(globalThis as { ProgressEvent?: unknown }).ProgressEvent ??= class extends Event {};
globalThis.fetch = async input => {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input));
  return new Response(readFileSync(new URL(`../public${pathname}`, import.meta.url)));
};
const { loadLonghaul, createLonghaul, loadRidgeback, createRidgeback } = await import('../src/world/KawasakiNinja.ts');
const shadow = () => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
await Promise.all([loadRidgeback(), loadLonghaul()]);

for (const [name, create] of [['Ridgeback', createRidgeback], ['Longhaul', createLonghaul]] as const) test(`a ${name} in traffic has a rider until they have walked off; a parked one leans empty on its stand`, () => {
  const ridden = create(shadow)!, parked = create(shadow, { riderless: true, onStand: true })!;
  const lean = (bike: THREE.Group) => bike.getObjectByName('motorcycle-bank')!.rotation.x;
  assert.equal(ridden.userData.hasRider(), true);
  assert.equal(lean(ridden), 0);
  assert.equal(parked.userData.hasRider(), false);
  assert.ok(lean(parked) < 0, 'leans to its left');

  ridden.userData.playerControlled = parked.userData.playerControlled = true;
  ridden.userData.dismountRider();
  ridden.userData.updateVehicleMotion(0, 0, .1);
  assert.equal(ridden.userData.hasRider(), true, 'still stepping off');
  for (let i = 0; i < 100; i++) { ridden.userData.updateVehicleMotion(0, 0, .1); parked.userData.updateVehicleMotion(0, 0, .1); }
  assert.equal(ridden.userData.hasRider(), false);
  assert.ok(Math.abs(lean(parked)) < .001, 'stands up once ridden');
});
