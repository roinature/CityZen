import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { simplifyBlocks, simplifySolid, thinLeaves } = await import('../src/world/SimpleMesh.ts');
const { detailFor, FAR_CHANGE_AT, InstanceDetail, PlantDetail, ViewScale } = await import('../src/world/DetailLevels.ts');
const { CarBatches } = await import('../src/world/CarBatches.ts');
const { rowhouseModuleGeometry } = await import('../src/world/BrickRowhouse.ts');
const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js');
const mergeAll = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;

const triangles = (g: THREE.BufferGeometry) => (g.index?.count ?? g.getAttribute('position').count) / 3;
const size = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!.getSize(new THREE.Vector3()); };

/** Leaves of two triangles each, spread through a cube one unit across. */
function bush(leaves: number): THREE.BufferGeometry {
  const positions: number[] = [], index: number[] = [];
  for (let i = 0; i < leaves; i++) {
    const [x, y, z] = [(i * Math.SQRT2) % 1, (i * Math.E) % 1, (i * Math.PI) % 1], r = 0.02;
    positions.push(x - r, y - r, z, x + r, y - r, z, x + r, y + r, z, x - r, y + r, z);
    index.push(...[0, 1, 2, 0, 2, 3].map(k => i * 4 + k));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Uint8BufferAttribute(new Uint8Array(leaves * 16).map((_, i) => Math.floor(i / 16) % 256), 4, true));
  g.setIndex(index);
  return g;
}

test('a simpler solid keeps its shape, and leaves the model it came from alone', () => {
  const ball = new THREE.SphereGeometry(1, 64, 48), before = triangles(ball);
  const simple = simplifySolid(ball, 0.25)!;
  assert.ok(triangles(simple) < before / 5);
  for (const extent of size(simple).toArray()) assert.ok(extent > 1.7 && extent <= 2.001, `extent ${extent}`);
  assert.deepEqual(Object.keys(simple.attributes).sort(), Object.keys(ball.attributes).sort());
  assert.equal(triangles(ball), before);
  assert.equal(simplifySolid(new THREE.BoxGeometry(), 0.5)!.type, 'BoxGeometry', 'a simple model is used as it is');
  assert.equal(simplifySolid(ball, 100), null, 'nothing shows when it is smaller than a step');
});

test('thinned foliage keeps whole, larger leaves all through the plant', () => {
  const full = bush(1000), thin = thinLeaves(full, 5)!;
  assert.equal(triangles(thin), 400);
  for (const [i, extent] of size(thin).toArray().entries()) assert.ok(extent > size(full).toArray()[i] * 0.9);
  const p = thin.getAttribute('position'), color = thin.getAttribute('color');
  const width = p.getX(1) - p.getX(0);
  assert.ok(width > 0.045 && width < 0.04 * Math.sqrt(5));
  assert.equal(color.array.constructor, Uint8Array);
  assert.ok(color.normalized);
  assert.equal(Math.round(color.getX(4) * 255), 5, 'a leaf keeps its own colour');
  assert.equal(thinLeaves(new THREE.SphereGeometry(1, 32, 32), 5), null, 'one solid piece has no leaves to thin');
});

test('the level changes with size on screen, with slack before changing back', () => {
  assert.deepEqual([0.2, 0.04, 0.01].map(span => detailFor(span, 0)), [0, 1, 2]);
  assert.equal(detailFor(0.052, 1), 1);
  assert.equal(detailFor(0.052, 0), 0);
  assert.equal(detailFor(0.06, 1), 0);
  assert.equal(detailFor(0.021, 2), 2);
  assert.equal(detailFor(1, 2), 0);
});

test('size on screen follows distance in perspective and zoom from above, in a moved town too', () => {
  const town = new THREE.Group(); town.position.x = 100; town.updateMatrixWorld();
  const view = new ViewScale(), near = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  near.position.set(100, 10, 0); near.updateMatrixWorld();
  view.set(near, town);
  assert.ok(Math.abs(view.span(2, 0, 0, 0) - 0.1) < 1e-6);
  const above = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  above.position.set(0, 50, 0); above.updateMatrixWorld();
  view.set(above, town);
  assert.ok(Math.abs(view.span(2, 0, 0, 0) - 0.1) < 1e-6);
});

/** Plants in a row away from a camera. */
function row(count: number) {
  const detail = new PlantDetail('plants');
  const mesh = new THREE.InstancedMesh(bush(1000), new THREE.MeshBasicMaterial(), count);
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, -i * 10));
    mesh.setColorAt(i, new THREE.Color(i / 256, 0, 0));
  }
  mesh.castShadow = true;
  detail.add([{ mesh, foliage: true }]);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  camera.position.set(0, 0, 5);
  return { detail, camera, meshes: () => detail.group.children as THREE.InstancedMesh[] };
}

test('each plant is drawn once, where it stands, as detailed as it looks', () => {
  const f = row(20);
  const places = () => f.meshes().flatMap(mesh => Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new THREE.Matrix4(), color = new THREE.Color();
    mesh.getMatrixAt(i, matrix); mesh.getColorAt(i, color);
    assert.equal(Math.round(color.r * 256), -matrix.elements[14] / 10, 'a plant keeps its colour');
    return -matrix.elements[14] / 10;
  })).sort((a, b) => a - b);
  const all = Array.from({ length: 20 }, (_, i) => i);
  f.detail.update(f.camera, 0);
  assert.equal(f.meshes().length, 4);
  assert.ok(f.meshes().every(m => m.castShadow));
  assert.ok(f.meshes().slice(0, 3).every(m => m.count > 0));
  assert.deepEqual(places(), all);
  const counts = f.meshes().map(m => triangles(m.geometry));
  assert.ok(counts.every((n, i) => !i || n < counts[i - 1]), `${counts}`);
  assert.ok(counts[3] <= 60, 'a plant a few pixels tall takes few triangles however many leaves it has');

  f.camera.position.z = 4000;
  f.detail.update(f.camera, 10);
  assert.deepEqual(f.meshes().map(m => m.count), [0, 0, 0, 20]);
  assert.deepEqual(f.meshes().map(m => m.visible), [false, false, false, true]);
  assert.deepEqual(places(), all);
});

test('nothing is uploaded while the camera stands still, nor more than a few times a second', () => {
  const f = row(20), versions = () => f.meshes().map(m => m.instanceMatrix.version).join();
  f.detail.update(f.camera, 0);
  const first = versions();
  f.detail.update(f.camera, 10);
  assert.equal(versions(), first);
  f.camera.position.z = 4000;
  f.detail.update(f.camera, 20);
  const moved = versions();
  assert.notEqual(moved, first);
  f.camera.position.z = 5;
  f.detail.update(f.camera, 20.05);
  assert.equal(versions(), moved);
  f.detail.update(f.camera, 20.5);
  assert.notEqual(versions(), moved);
});

test('a far car is drawn with a simpler copy of its model, and the model again up close', () => {
  const scene = new THREE.Scene(), batches = new CarBatches(scene), car = new THREE.Group();
  const body = new THREE.SphereGeometry(0.26, 64, 48);
  car.add(new THREE.Mesh(body, new THREE.MeshStandardMaterial()));
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  const drawn = (z: number) => {
    camera.position.set(0, 0, z);
    batches.begin(camera); batches.add(car); batches.end();
    const shown = scene.children.filter(c => c.visible) as THREE.InstancedMesh[];
    assert.equal(shown.length, 1);
    assert.equal(shown[0].count, 1);
    return shown[0].geometry;
  };
  assert.equal(drawn(2), body);
  const middle = triangles(drawn(15)), far = triangles(drawn(60));
  assert.ok(triangles(body) > middle && middle > far, `${triangles(body)} > ${middle} > ${far}`);
  assert.equal(drawn(2), body);
});

test('each house part is drawn once, at the level its distance asks for, and follows its source', () => {
  const group = new THREE.Group(), source = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3);
  [0, -60, -400].forEach((z, i) => {
    source.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, z));
    source.setColorAt(i, new THREE.Color(i / 4, 0, 0));
  });
  group.add(source);
  const detail = new InstanceDetail(1), simpler = [new THREE.BoxGeometry(), new THREE.BoxGeometry()];
  detail.add(source, simpler);
  const meshes = group.children.filter(o => o !== source) as THREE.InstancedMesh[];
  assert.deepEqual(meshes.map(m => m.geometry), [source.geometry, ...simpler]);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
  const counts = () => meshes.map(m => m.visible ? m.count : 0);

  camera.position.z = 5;
  detail.update(camera, 1);
  assert.equal(source.visible, false, 'the source itself is not drawn as well');
  assert.equal(counts().reduce((a, b) => a + b), 3);
  assert.equal(counts()[0], 1, 'only the near one is drawn in full');
  assert.equal(meshes[0].instanceMatrix.array[14], 0);

  camera.position.z = 2000;
  detail.update(camera, 2);
  assert.deepEqual(counts(), [0, 0, 3]);
  assert.equal(meshes[2].instanceColor!.array[6], 0.5, 'colours go with their instances');

  source.setMatrixAt(1, new THREE.Matrix4().makeTranslation(7, 0, -60));
  source.instanceMatrix.needsUpdate = true;
  detail.update(camera, 2.01);
  assert.equal(meshes[2].instanceMatrix.array[16 + 12], 7, 'a moved instance is moved at once');

  const next = new THREE.InstancedMesh(source.geometry, source.material, 1);
  next.setMatrixAt(0, new THREE.Matrix4().makeTranslation(9, 0, 0));
  group.add(next);
  detail.replace(source, next);
  detail.update(camera, 2.02);
  const drawn = (group.children as THREE.InstancedMesh[]).filter(m => m !== source && m.visible && m.count);
  assert.deepEqual(drawn.map(m => [m.geometry, m.count, m.instanceMatrix.array[12]]), [[simpler[1], 1, 9]], 'the new mesh is drawn instead, at the same level');

  detail.remove(next);
  assert.deepEqual(group.children, [source, next]);
  assert.doesNotThrow(() => detail.update(camera, 3));
});

test('distant rowhouse parts are simpler but keep their outline and their roofs', () => {
  for (const module of ['sash', 'arch', 'oriel', 'portico', 'cornice', 'balcony', 'attic', 'mansard', 'window-wall'] as const) {
    const [full, mid, far] = ([0, 1, 2] as const).map(level => rowhouseModuleGeometry(module, level));
    assert.ok(triangles(mid) <= triangles(full) && triangles(far) <= triangles(mid), module);
    for (const g of [mid, far]) {
      assert.deepEqual(Object.keys(g.attributes).sort(), Object.keys(full.attributes).sort());
      assert.ok(size(g).distanceTo(size(full)) < 0.05, `${module} changed size`);
    }
  }
  assert.ok(triangles(rowhouseModuleGeometry('sash', 2)) < triangles(rowhouseModuleGeometry('sash')) / 2);
  // The highest broad surface seen from above is the same slate at every level.
  const roof = (level: 0 | 1 | 2) => {
    const mesh = new THREE.Mesh(rowhouseModuleGeometry('attic', level), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const [hit] = new THREE.Raycaster(new THREE.Vector3(0.031, 5, 0.017), new THREE.Vector3(0, -1, 0)).intersectObject(mesh);
    const c = mesh.geometry.getAttribute('color');
    return [0, 1, 2].map(k => c.getComponent(hit.face!.a, k).toFixed(3));
  };
  assert.deepEqual(roof(1), roof(0));
  assert.deepEqual(roof(2), roof(0));
});

test('leaves and blossom share one allowance of triangles', () => {
  const detail = new PlantDetail('plants');
  const plain = () => new THREE.InstancedMesh(bush(1000), new THREE.MeshBasicMaterial(), 1);
  const meshes = [plain(), plain()];
  detail.add(meshes.map(mesh => ({ mesh, foliage: true })));
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  const drawn = (distance: number, now: number) => {
    camera.position.z = distance;
    detail.update(camera, now);
    return (detail.group.children as THREE.InstancedMesh[]).reduce((sum, m) => sum + m.count * triangles(m.geometry), 0);
  };
  assert.equal(drawn(3, 0), 4000);
  assert.ok(Math.abs(drawn(40, 1) - 1200) <= 8);
  assert.ok(Math.abs(drawn(100, 2) - 300) <= 8);
  assert.ok(drawn(1000, 3) <= 100, 'each keeps its fewest leaves');
});

/** A box's faces as separate triangles, as the building kits are built: each corner listed once per triangle. */
const kitBox = (w: number, h: number, d: number, x = 0) => new THREE.BoxGeometry(w, h, d).translate(x, 0, 0).toNonIndexed();

test('simpler kit pieces lose what is finer than a step, but keep their facing, colours and sharp edges', () => {
  // A wall one unit across with forty thin bars, each a box of its own.
  const parts = [kitBox(1, 1, 0.01), ...Array.from({ length: 40 }, (_, i) => kitBox(0.004, 1, 0.004, -0.49 + i * 0.025))];
  const colors = parts.map((part, i) => {
    const count = part.getAttribute('position').count;
    return part.setAttribute('color', new THREE.Float32BufferAttribute(new Array(count * 3).fill(i === 0 ? 0.25 : 1), 3));
  });
  const wall = mergeAll(colors);
  const simple = simplifyBlocks(wall, new THREE.Vector3(0.05, 0.05, 0.05))!;
  assert.ok(triangles(simple) < triangles(wall) / 10, `${triangles(simple)} of ${triangles(wall)}`);
  for (const extent of size(simple).toArray().slice(0, 2)) assert.ok(extent > 0.9, `extent ${extent}`);

  // Front and back of the thin wall both stay, each facing out as before.
  const normal = simple.getAttribute('normal'), color = simple.getAttribute('color');
  const facing = new Set<number>();
  for (let i = 0; i < normal.count; i++) if (Math.abs(normal.getZ(i)) > 0.99) facing.add(Math.sign(normal.getZ(i)));
  assert.deepEqual([...facing].sort(), [-1, 1]);
  // Flat: every corner of a triangle has the triangle's own normal.
  for (let i = 0; i < normal.count; i += 3) {
    for (let k = 1; k < 3; k++) assert.ok(Math.abs(normal.getX(i) - normal.getX(i + k)) + Math.abs(normal.getZ(i) - normal.getZ(i + k)) < 1e-6);
  }
  assert.ok(Array.from(color.array).includes(0.25), 'triangles keep their own colours');

  assert.equal(simplifyBlocks(wall, new THREE.Vector3(5, 5, 5)), null, 'nothing shows when it is smaller than a step');
  assert.equal(simplifyBlocks(wall, new THREE.Vector3(1e-4, 1e-4, 1e-4)), wall, 'a step finer than the model keeps it as it is');
});

test('a level with nothing to draw, or the same model as a nearer one, adds no mesh', () => {
  const group = new THREE.Group(), source = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
  [0, -2000].forEach((z, i) => source.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, z)));
  group.add(source);
  const detail = new InstanceDetail(1);
  detail.add(source, [source.geometry, null]);
  const meshes = group.children.filter(o => o !== source) as THREE.InstancedMesh[];
  assert.equal(meshes.length, 1, 'levels 0 and 1 share one mesh');
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  camera.position.z = 5;
  detail.update(camera, 1);
  assert.equal(meshes[0].count, 1, 'the far one, at level 2, is not drawn');
  let disposed = 0;
  source.geometry.addEventListener('dispose', () => disposed++);
  detail.remove(source);
  assert.deepEqual(group.children, [source]);
  assert.equal(disposed, 0, 'the geometry of the source is left to its owner');
});

test('a small part is drawn simpler sooner than a large one, and may leave out a level beyond', () => {
  const group = new THREE.Group();
  const make = () => {
    const source = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1);
    source.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, -10));
    group.add(source);
    return source;
  };
  const detail = new InstanceDetail(1);
  const wall = make(), unit = make();
  const simpler = () => [new THREE.BoxGeometry(), new THREE.BoxGeometry(), new THREE.BoxGeometry()];
  const wallLevels = simpler(), unitLevels = simpler();
  detail.add(wall, wallLevels, 1, FAR_CHANGE_AT);
  detail.add(unit, [...unitLevels.slice(0, 2), null], 0.1, FAR_CHANGE_AT);
  const drawnBy = (geometry: THREE.BufferGeometry) => (group.children as THREE.InstancedMesh[]).find(m => m.geometry === geometry && m.visible && m.count > 0);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  camera.position.z = 0;
  detail.update(camera, 1);
  assert.ok(drawnBy(wall.geometry), 'the wall, 1 across at 10, is drawn in full');
  assert.ok(drawnBy(unitLevels[1]), 'the unit, a tenth as large, is already simpler');
  camera.position.z = 2000;
  detail.update(camera, 2);
  assert.ok(drawnBy(wallLevels[2]), 'far off the wall has a level 3 of its own');
  assert.ok(!(group.children as THREE.InstancedMesh[]).some(m => m !== unit && m.visible && m.count > 0 && unitLevels.includes(m.geometry as THREE.BoxGeometry)), 'the unit is left out');
  assert.equal(drawnBy(unit.geometry), undefined);
});
