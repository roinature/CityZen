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
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }) }),
};
globalThis.fetch = async input => {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input));
  return new Response(readFileSync(new URL(`../public${pathname}`, import.meta.url)));
};

const { loadKawasakiNinja, createKawasakiNinja, loadGigantRoad, createGigantRoad } = await import('../src/world/KawasakiNinja.ts');
const { advanceVehicleWheels } = await import('../src/world/VehicleWheels.ts');
const { MODEL_LAMPS } = await import('../src/world/CarLights.ts');

const shadow = () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial()); m.name = 'contact-shadow'; return m; };

/** Points of the bike's own body (no rider, wheels included) in the root's unscaled frame. */
function bodyPoints(bike: THREE.Object3D, material: RegExp): THREE.Vector3[] {
  bike.updateMatrixWorld(true);
  const inverse = bike.matrixWorld.clone().invert();
  const points: THREE.Vector3[] = [];
  bike.traverse(node => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material) || !material.test(node.material.name)) return;
    for (let p: THREE.Object3D | null = node; p && p !== bike; p = p.parent) if (p.name === 'player-figure') return;
    const position = node.geometry.getAttribute('position');
    const m = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
    for (let i = 0; i < position.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(m));
  });
  return points;
}

await Promise.all([loadKawasakiNinja(), loadGigantRoad()]);

test('the Kawasaki Ninja faces +X: windscreen, forks and steering wheel in front, tail and exhaust behind', () => {
  const ninja = createKawasakiNinja(shadow)!;
  const gigant = createGigantRoad(shadow)!;
  // The tallest part of the front is the windscreen; the tail cowl is lower and the exhaust sits low at the back.
  const fairing = bodyPoints(ninja, /^Ninja green fairings$/);
  const top = fairing.reduce((a, b) => (b.y > a.y ? b : a));
  assert.ok(top.x > 0.04, `windscreen top is toward +X (x ${top.x.toFixed(3)})`);
  const forks = bodyPoints(ninja, /^Ninja alloy wheels and forks$/);
  const forkTop = forks.reduce((a, b) => (b.y > a.y ? b : a));
  assert.ok(forkTop.x > 0, `forks and handlebars rise at +X (x ${forkTop.x.toFixed(3)})`);
  // Exhaust: green bodywork low down on one side, behind the middle.
  const exhaust = fairing.filter(p => p.y > 0.07 && p.y < 0.1 && Math.abs(p.z) > 0.025 && p.x < -0.05);
  assert.ok(exhaust.length > 20, 'exhaust and tail are on the -X side');

  const wheels = ninja.getObjectByName('motorcycle-bank')!.userData.vehicleWheels as { steering: THREE.Group; spinner: THREE.Group; front: boolean }[];
  const front = wheels.find(w => w.front)!, rear = wheels.find(w => !w.front)!;
  assert.ok(front.steering.position.x > 0.08, `steering front wheel at +X (${front.steering.position.x})`);
  assert.ok(rear.steering.position.x < -0.08, `rear wheel at -X (${rear.steering.position.x})`);
  // Each pivot carries its own tyre, centred on it.
  for (const wheel of [front, rear]) {
    ninja.updateMatrixWorld(true);
    const toPivot = wheel.spinner.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    for (const child of wheel.spinner.children) {
      const b = new THREE.Box3().setFromObject(child);
      box.union(b.applyMatrix4(toPivot));
    }
    const centre = box.getCenter(new THREE.Vector3());
    assert.ok(Math.hypot(centre.x, centre.y) < 0.01, 'tyre centred on its pivot');
    assert.ok(box.getSize(new THREE.Vector3()).x > 0.06, 'tyre belongs to this wheel');
  }
  // Rolling forward turns both wheels the same way as the Gigant Road's, and only the front wheel steers.
  const gigs = gigant.getObjectByName('motorcycle-bank')!.userData.vehicleWheels as typeof wheels;
  advanceVehicleWheels(ninja, 0.02, 0.3);
  advanceVehicleWheels(gigant, 0.02, 0.3);
  for (const wheel of wheels) assert.ok(wheel.spinner.rotation.z < 0, 'wheels roll forward for +X travel');
  assert.ok(Math.sign(front.spinner.rotation.z) === Math.sign(gigs.find(w => w.front)!.spinner.rotation.z));
  assert.equal(front.steering.rotation.y, 0.3);
  assert.equal(rear.steering.rotation.y, 0);

  const lamps = MODEL_LAMPS['kawasaki-ninja-zx10r-2007'];
  assert.ok(lamps.head[0].x > 0.08 && lamps.frontLeft.x > 0.08, 'headlight and front signals at the +X nose');
  assert.ok(lamps.tail[0].x < -0.08 && lamps.rearLeft.x < -0.08, 'tail lamp and rear signals at the -X tail');
  const nose = Math.max(...fairing.map(p => p.x)), tailEnd = Math.min(...fairing.map(p => p.x));
  assert.ok(nose - lamps.head[0].x < 0.03, 'headlight sits on the nose');
  assert.ok(lamps.tail[0].x - tailEnd < 0.03, 'tail lamp sits at the tail');
});

test('the Ninja rider sits on the saddle behind the tank, facing +X, hands on the clip-on grips', async () => {
  const ninja = createKawasakiNinja(shadow)!;
  // Let the explorer model load and the seated pose apply.
  for (let i = 0; i < 200 && !ninja.getObjectByName('Bip01_Pelvis'); i++) await new Promise(r => setTimeout(r, 25));
  ninja.userData.updateVehicleMotion(0, 0, 0);
  ninja.updateMatrixWorld(true);
  const inverse = ninja.matrixWorld.clone().invert();
  const bone = (name: string) => {
    const b = ninja.getObjectByName(name);
    assert.ok(b, `${name} exists`);
    return b.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse).multiplyScalar(ninja.scale.x);
  };
  const pelvis = bone('Bip01_Pelvis'), head = bone('Bip01_Head');
  const hands = [bone('Bip01_L_Hand'), bone('Bip01_R_Hand')], feet = [bone('Bip01_L_Foot'), bone('Bip01_R_Foot')];
  assert.ok(head.x > pelvis.x + 0.01, 'rider faces and leans toward +X');
  for (const hand of hands) assert.ok(hand.x > pelvis.x + 0.04, 'hands reach forward of the hips');
  for (const foot of feet) assert.ok(foot.x < pelvis.x, 'feet fold back onto the pegs behind the hips');
  const seat = ninja.userData.bikeSeat as [number, number];
  assert.ok(Math.abs(pelvis.x - seat[0]) < 0.005, 'hips over the saddle');

  // Grips: the outermost handlebar ends, just behind the windscreen.
  const bars = bodyPoints(ninja, /^Ninja (alloy wheels and forks|green fairings)$/)
    .filter(p => p.x > 0.05 && p.x < 0.075 && p.y > 0.095 && p.y < 0.115 && Math.abs(p.z) > 0.04)
    .map(p => p.multiplyScalar(ninja.scale.x));
  assert.ok(bars.length > 10, 'clip-on grips found');
  for (const hand of hands) {
    const nearest = Math.min(...bars.filter(p => Math.sign(p.z) === Math.sign(hand.z)).map(p => p.distanceTo(hand)));
    assert.ok(nearest < 0.02, `hand on the grip (nearest ${nearest.toFixed(4)})`);
  }
});
