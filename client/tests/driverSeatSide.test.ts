import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { syncCarOccupants } = await import('../src/world/CarOccupants.ts');
const { createServiceVehicleMesh } = await import('../src/world/ServiceVehicles.ts');

// Contact shadows draw onto a canvas; a stub is enough off-screen.
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 64 }),
      beginPath() {}, moveTo() {}, bezierCurveTo() {}, closePath() {}, clip() {}, fillStyle: '',
    }),
  }),
};

/** A stand-in body: the seats come from the model's name, not its geometry. */
function body(model: string): THREE.Group {
  const mesh = new THREE.Group();
  mesh.userData.vehicleModel = model;
  return mesh;
}

/** Lateral positions (vehicle space, +X nose, +Y up) of the people seated in a vehicle, driver first. */
async function seatedZ(mesh: THREE.Group, id: number): Promise<number[]> {
  for (let i = 0; i < 50 && !mesh.getObjectByName('car-occupants')?.children.length; i++) {
    syncCarOccupants(mesh, id, true);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  const group = mesh.getObjectByName('car-occupants');
  assert.ok(group && group.children.length, 'someone is seated');
  mesh.updateMatrixWorld(true);
  const toVehicle = mesh.matrixWorld.clone().invert();
  const seen: number[] = [];
  for (const part of group.children) {
    const z = part.getWorldPosition(new THREE.Vector3()).applyMatrix4(toVehicle).z;
    if (!seen.some(v => Math.abs(v - z) < 1e-6)) seen.push(z);
  }
  return seen;
}

function checkLeftHandDrive(name: string, zs: number[], passengers: boolean): void {
  // Seats are filled front row first: driver, front passenger, then the back.
  assert.ok(zs[0] < 0, `${name}: driver sits on the vehicle's left (-Z), got z=${zs[0].toFixed(4)}`);
  if (passengers) {
    assert.ok(zs.some(z => z > 0), `${name}: the front passenger sits on the right (+Z), got ${zs.map(z => z.toFixed(4))}`);
    for (const z of zs) assert.ok(Math.abs(Math.abs(z) - Math.abs(zs[0])) < 1e-6, `${name}: seats mirror across the middle`);
  }
}

test('the DAF XF driver sits on the left (-Z) of the cab', async () => {
  checkLeftHandDrive('daf', await seatedZ(body('daf'), 3), false);
});

for (const kind of ['police', 'taxi', 'ambulance', 'garbage', 'bus'] as const) {
  test(`the ${kind} driver sits on the left (-Z)`, async () => {
    const mesh = createServiceVehicleMesh(kind).group;
    checkLeftHandDrive(kind, await seatedZ(mesh, 3), kind === 'police' || kind === 'ambulance' || kind === 'garbage');
  });
}

for (const name of ['civic', 'fiesta', 'mini', 'kansai', 'pickup', 'cheetah'] as const) {
  test(`the ${name} driver sits on the left (-Z), the passenger on the right (+Z)`, async () => {
    const mesh = body(name);
    // Find a car that carries a passenger too, so the passenger's side is checked as well.
    let best: number[] = [];
    for (let id = 0; id < 30; id++) {
      mesh.userData.occupants?.removeFromParent();
      mesh.userData.occupants = undefined;
      const zs = await seatedZ(mesh, id);
      if (zs.length > best.length) best = zs;
      if (best.length >= 2) break;
    }
    checkLeftHandDrive(name, best, true);
  });
}
