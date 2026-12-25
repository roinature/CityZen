import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { CarLights, layoutOf, lensOf, LAMPS_OFF, MODEL_LAMPS } = await import('../src/world/CarLights.ts');
const { FRONT_SIGNAL_LENSES, HEADLIGHT_LENSES, REAR_SIGNAL_LENSES, TAIL_LENSES, paneGeometry } = await import('../src/world/LampLenses.ts');

/** A box car 4 long, 1 high and 2 wide, nose towards +x, wheels on y = 0. */
function boxCar(): THREE.Group {
  const car = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 2, 8, 8, 8), new THREE.MeshBasicMaterial());
  body.position.y = 0.5;
  car.add(body);
  return car;
}

function drawn(scene: THREE.Object3D, name: string): number {
  const mesh = scene.getObjectByName(name) as THREE.InstancedMesh;
  return mesh.visible ? mesh.count : 0;
}

test('lamps sit on the nose and tail, left lamps on the -z side', () => {
  const layout = layoutOf(boxCar(), false)!;
  assert.equal(layout.head.length, 2);
  for (const s of layout.head) assert.ok(Math.abs(s.x - 2) < 1e-6);
  for (const s of layout.tail) assert.ok(Math.abs(s.x + 2) < 1e-6);
  assert.ok(layout.frontLeft.z < 0 && layout.frontRight.z > 0);
  assert.ok(layout.rearLeft.z < 0 && layout.rearRight.z > 0);
  assert.equal(layoutOf(boxCar(), true)!.head.length, 1);
});

test('by day tail lamps are lit (brake lamps brighter and larger) and headlights only when chosen', () => {
  const scene = new THREE.Scene();
  const lights = new CarLights(scene);
  const car = boxCar();
  scene.add(car);

  const lamps = () => scene.getObjectByName('car-taillights') as THREE.InstancedMesh;
  const red = (i: number) => new THREE.Color().fromArray(lamps().instanceColor!.array, i * 3).r;
  const size = (i: number) => new THREE.Vector3().setFromMatrixScale(new THREE.Matrix4().fromArray(lamps().instanceMatrix.array, i * 16)).y;

  lights.begin();
  lights.add(car, LAMPS_OFF);
  lights.end();
  assert.equal(drawn(scene, 'car-taillights'), 2, 'two tail lamps');
  assert.equal(scene.getObjectByName('car-headlights'), undefined, 'no headlights');
  const tail = { red: red(0), size: size(0) };

  lights.begin();
  lights.add(car, { brake: true, left: false, right: false });
  lights.end();
  assert.equal(drawn(scene, 'car-taillights'), 2);
  assert.ok(red(0) > tail.red && size(0) > tail.size, 'brake lamps brighter and larger');
  assert.equal(drawn(scene, 'car-beams'), 0, 'no pools of light by day');

  CarLights.dayHeadlights = true;
  try {
    lights.begin();
    lights.add(car, LAMPS_OFF);
    lights.end();
    assert.equal(drawn(scene, 'car-taillights'), 2);
    assert.equal(drawn(scene, 'car-headlights'), 2, 'headlights too');
    assert.equal(drawn(scene, 'car-beams'), 0);
  } finally {
    CarLights.dayHeadlights = false;
  }
});

test('a stand-in body swapped for the loaded model is measured again, and the police car uses its placed lamps', () => {
  const vehicle = new THREE.Group();
  const standIn = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshBasicMaterial());
  vehicle.add(standIn);
  const before = layoutOf(vehicle, false)!;
  assert.ok(Math.abs(before.head[0].x - 1) < 1e-6);

  vehicle.remove(standIn);
  vehicle.add(boxCar().children[0]);
  vehicle.name = 'police-car';
  assert.equal(layoutOf(vehicle, false), MODEL_LAMPS['police-car']);

  // Each placed lamp pair is mirrored across the middle, left at -z.
  const police = MODEL_LAMPS['police-car'];
  assert.ok(police.head[0].z < 0 && police.head[1].z === -police.head[0].z);
  assert.ok(police.frontLeft.z < 0 && police.rearRight.z > 0);
});

test('every hand-placed layout keeps its lamps on the body: front lamps ahead, rear behind, left at -z', () => {
  for (const [name, l] of Object.entries(MODEL_LAMPS)) {
    for (const s of [...l.head, l.frontLeft, l.frontRight]) assert.ok(s.x > 0 && s.x <= l.frontX + 1e-6, `${name} front lamp`);
    for (const s of [...l.tail, l.rearLeft, l.rearRight]) assert.ok(s.x < 0 && s.x >= l.rearX - 1e-6, `${name} rear lamp`);
    for (const s of [...l.head, ...l.tail]) assert.ok(Math.abs(s.z) <= l.width / 2, `${name} within its width`);
    assert.ok(l.frontLeft.z < 0 && l.frontRight.z > 0 && l.rearLeft.z < 0 && l.rearRight.z > 0, `${name} sides`);
  }
  assert.equal(Object.keys(MODEL_LAMPS).length, 11);
});

test('a model with headlight glass lights that glass: in its shape, on its surface, and nothing around it', () => {
  // A taxi's nose: body with a clear lens on each side, sloping back towards the outside.
  const taxi = new THREE.Group();
  taxi.name = 'yellow-cab';
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.18), new THREE.MeshBasicMaterial({ name: 'taxi-paint' }));
  body.position.y = 0.05;
  taxi.add(body);
  assert.equal(lensOf(taxi, 'head'), null, 'no lens before the model has one');

  const slope = (z: number) => 0.24 - Math.abs(z) * 0.1;
  for (const side of [-1, 1]) {
    const glass = new THREE.PlaneGeometry(0.03, 0.01, 4, 1).rotateY(Math.PI / 2);
    const p = glass.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i) + side * 0.0535;
      p.setXYZ(i, slope(z), p.getY(i) + 0.0595, z);
    }
    taxi.add(new THREE.Mesh(glass, new THREE.MeshBasicMaterial({ name: 'taxi-lens-clear' })));
  }
  const lens = lensOf(taxi, 'head')!, p = lens.getAttribute('position');
  for (let i = 0; i < p.count; i++) assert.ok(Math.abs(p.getX(i) - slope(p.getZ(i))) < 1e-6, 'lies on the glass');
  lens.computeBoundingBox();
  assert.ok(Math.abs(lens.boundingBox!.max.z - 0.0685) < 1e-6 && Math.abs(lens.boundingBox!.min.z + 0.0685) < 1e-6);

  const scene = new THREE.Scene(), lights = new CarLights(scene);
  scene.add(taxi);
  CarLights.dayHeadlights = true;
  try {
    lights.begin();
    lights.add(taxi, LAMPS_OFF);
    lights.end();
  } finally {
    CarLights.dayHeadlights = false;
  }
  assert.equal(drawn(scene, 'car-headlights'), 1, 'both lamps of a car are one instance');
});

test('an articulated truck lights the lenses of its trailer, which turn with it', () => {
  const truck = new THREE.Group(), pivot = new THREE.Group();
  truck.name = 'daf-xf-2013';
  pivot.position.set(-0.116, 0.071, 0);
  truck.userData.trailerPivot = pivot;
  truck.add(pivot);
  truck.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.18), new THREE.MeshBasicMaterial({ name: 'daf-cab' })));
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.008, 0.024), new THREE.MeshBasicMaterial({ name: 'daf-red' }));
    lamp.position.set(-0.7229, -0.024, side * 0.054);
    pivot.add(lamp);
  }
  pivot.rotation.y = 0.5;
  const scene = new THREE.Scene(), lights = new CarLights(scene);
  scene.add(truck);
  lights.begin();
  lights.add(truck, LAMPS_OFF);
  lights.end();
  const lit = scene.getObjectByName('car-taillights') as THREE.InstancedMesh;
  assert.equal(lit.count, 1);
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3();
  lit.getMatrixAt(0, matrix);
  // Its middle, on the back of the lamps, is where the trailer's own is.
  lit.geometry.computeBoundingBox();
  lit.geometry.boundingBox!.getCenter(at).applyMatrix4(matrix);
  assert.ok(at.distanceTo(pivot.localToWorld(new THREE.Vector3(-0.7249, -0.024, 0))) < 1e-5);
});

test('lens outlines agree with the lamp layouts, so beams, signals and lenses belong to the same model', () => {
  for (const [end, specs] of [['head', HEADLIGHT_LENSES], ['tail', TAIL_LENSES], ['frontLeft', FRONT_SIGNAL_LENSES], ['rearLeft', REAR_SIGNAL_LENSES]] as const) for (const [name, spec] of Object.entries(specs)) {
    const layout = MODEL_LAMPS[name];
    if (!layout) continue;
    assert.ok(end === 'head' || end === 'frontLeft' ? spec.fromX > 0 && spec.fromX < layout.frontX : spec.fromX < 0 && spec.fromX > layout.rearX, `${name} ${end}`);
    const points = spec.outlines.flat(), ys = points.map(([, y]) => y);
    for (const [z] of points) assert.ok((spec.single || z > 0) && Math.abs(z) <= layout.width / 2, `${name} ${end} outline on the body`);
    if (end === 'frontLeft' || end === 'rearLeft') continue;
    const lamp = layout[end][0];
    assert.ok(lamp.y > Math.min(...ys) - 0.01 && lamp.y < Math.max(...ys) + 0.01, `${name} ${end} height`);
  }
});

test('the plain lamp for other vehicles faces outward all over, one unit across and high', () => {
  for (const dir of [1, -1] as const) {
    const pane = paneGeometry(dir), p = pane.getAttribute('position');
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
      assert.ok(b.cross(c).x * dir > 0);
  }
  pane.computeBoundingBox();
  const size = pane.boundingBox!.getSize(a);
  assert.ok(Math.abs(size.y - 1) < 1e-6 && Math.abs(size.z - 1) < 1e-6);
  }
});

test('a turn signal flashes on its own side only, and hazards on both', () => {
  const scene = new THREE.Scene(), lights = new CarLights(scene), car = boxCar();
  scene.add(car);
  const sides = (left: boolean, right: boolean) => {
    lights.begin();
    lights['blinkOn'] = true;
    lights.add(car, { brake: false, left, right });
    lights.end();
    const matrix = new THREE.Matrix4(), out: number[] = [];
    scene.traverse(o => {
      if (o.name !== 'car-signals') return;
      const pool = o as THREE.InstancedMesh;
      for (let i = 0; i < pool.count; i++) { pool.getMatrixAt(i, matrix); out.push(Math.sign(matrix.elements[14])); }
    });
    return out.sort();
  };
  assert.deepEqual(sides(true, false), [-1, -1]);
  assert.deepEqual(sides(false, true), [1, 1]);
  assert.equal(sides(true, true).length, 4);
  assert.equal(sides(false, false).length, 0);
});

test('the light on the road has no hard edge', () => {
  const scene = new THREE.Scene();
  new CarLights(scene);
  const { image } = ((scene.getObjectByName('car-beams') as THREE.InstancedMesh).material as THREE.MeshBasicMaterial).map as THREE.DataTexture;
  const { width: w, height: h } = image, a = (i: number, j: number) => (image.data as Uint8Array)[(j * w + i) * 4 + 3];
  let most = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (i === 0 || j === 0 || i === w - 1 || j === h - 1) assert.equal(a(i, j), 0);
    if (i) assert.ok(Math.abs(a(i, j) - a(i - 1, j)) < 30, 'no step along');
    most = Math.max(most, a(i, j));
  }
  assert.ok(most > 200);
});
