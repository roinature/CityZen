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

const { KnockedProps, InstancedKnock, PROP_RESPAWN_SECONDS } = await import('../src/world/KnockableProps.ts');
type Kind = 'bin' | 'bench' | 'sign' | 'lamp' | 'hydrant';

/** A row of one kind of prop along z = 0, built as real instanced meshes. */
function props(kind: Kind, xs: number[]) {
  const group = new THREE.Group();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.05, 0.02), new THREE.MeshBasicMaterial(), xs.length);
  xs.forEach((x, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.035, 0)));
  group.add(mesh);
  const knocks = new InstancedKnock(group);
  const items = xs.map(x => ({ x, z: 0, fx: 0, fz: 1 }));
  return {
    kind, group, mesh,
    items: () => items,
    knockOut: (i: number) => knocks.knockOut(i),
    standUp: (i: number) => knocks.standUp(i),
    isDown: (i: number) => knocks.isDown(i),
  };
}

const car = (x: number, v: number, player = true) => ({ x, z: 0, yaw: 0, vx: v, vz: 0, halfLength: 0.13, halfWidth: 0.05, player });
const scaleOf = (mesh: THREE.InstancedMesh, i: number) => {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(i, m);
  return new THREE.Vector3().setFromMatrixScale(m).x;
};

test('a car running into a bin knocks it out of the row, flying, and it comes to rest on a side', () => {
  const knocked = new KnockedProps(() => 0.035);
  const bins = props('bin', [1, 3]);
  knocked.add(bins);
  knocked.update(0.01, [car(0.9, 1.2)], null);
  assert.ok(bins.isDown(0) && !bins.isDown(1));
  assert.equal(scaleOf(bins.mesh, 0), 0, 'its instance is hidden');
  assert.equal(knocked.group.children.length, 1, 'a loose copy takes the fall');
  const [hit] = knocked.takeHits();
  assert.equal(hit.kind, 'bin');
  assert.ok(hit.player && hit.loss > 0 && hit.loss < 0.1, 'a bin barely slows the car');
  const copy = knocked.group.children[0];
  let highest = 0;
  for (let t = 0; t < 6; t += 0.02) {
    knocked.update(0.02, [], null);
    highest = Math.max(highest, copy.position.y);
  }
  assert.ok(highest > 0.06, 'thrown up');
  assert.ok(copy.position.x > 1.3, 'thrown on the way the car went');
  // Lying on a face: its up axis is level, or straight up or down.
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(copy.quaternion);
  assert.ok(Math.abs(Math.abs(up.y) - 1) < 0.02 || Math.abs(up.y) < 0.02);
});

test('a lamp post topples from its foot and lies flat the way the car went', () => {
  const knocked = new KnockedProps(() => 0.035);
  const lamps = props('lamp', [1]);
  knocked.add(lamps);
  knocked.update(0.01, [car(0.9, 1.5)], null);
  assert.ok(knocked.takeHits()[0].loss >= 0.25, 'a lamp post stops a car hard');
  const copy = knocked.group.children[0];
  for (let t = 0; t < 5; t += 0.02) knocked.update(0.02, [], null);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(copy.quaternion);
  assert.ok(up.x > 0.99, `lies along +x (up is ${up.toArray().map(v => v.toFixed(2))})`);
  assert.ok(Math.abs(copy.position.y - 0.035) < 1e-6, 'its foot stays on the ground');
});

test('slow cars, and cars pulling away, knock nothing over', () => {
  const knocked = new KnockedProps(() => 0);
  const signs = props('sign', [1]);
  knocked.add(signs);
  knocked.update(0.01, [car(0.95, 0.1)], null);
  knocked.update(0.01, [car(1.05, 1)], null);
  assert.ok(!signs.isDown(0));
  assert.equal(knocked.takeHits().length, 0);
});

test('a knocked prop is put back up in time, but only out of sight', () => {
  const knocked = new KnockedProps(() => 0);
  const benches = props('bench', [1]);
  knocked.add(benches);
  knocked.update(0.01, [car(0.9, 1)], null);
  const near = new THREE.Vector3(1.2, 0.5, 0.5);
  for (let t = 0; t < PROP_RESPAWN_SECONDS + 10; t += 1) knocked.update(1, [], near);
  assert.ok(benches.isDown(0), 'not while the camera is right there');
  knocked.update(1, [], new THREE.Vector3(20, 1, 20));
  assert.ok(!benches.isDown(0));
  assert.ok(scaleOf(benches.mesh, 0) > 0.5, 'standing again');
  assert.equal(knocked.group.children.length, 0);
});

test('a hydrant knocked off its pipe leaves water gushing where it stood, until it is put back', () => {
  const knocked = new KnockedProps(() => 0.035);
  const hydrants = props('hydrant', [1]);
  knocked.add(hydrants);
  knocked.update(0.01, [car(0.9, 1.2)], null);
  assert.ok(hydrants.isDown(0));
  assert.equal(knocked.takeHits()[0].kind, 'hydrant');
  assert.ok(knocked.water.nearest(1, 0) < 1e-9, 'gushing from where it stood');
  for (let t = 0; t < 3; t += 0.02) knocked.update(0.02, [], null);
  const drops = knocked.water.group.children.find((c): c is THREE.Points => c instanceof THREE.Points)!;
  const count = drops.geometry.drawRange.count;
  assert.ok(count > 300, `a steady jet of droplets (${count})`);
  const pos = drops.geometry.attributes.position;
  let top = 0;
  for (let i = 0; i < count; i++) top = Math.max(top, pos.getY(i));
  assert.ok(top > 0.3 && top < 0.7, `climbs a few metres (${top.toFixed(2)})`);
  const copy = knocked.group.children[0];
  assert.ok(copy.position.x > 1.05 && copy.position.x < 1.8, 'the hydrant itself is not thrown far');
  for (let t = 0; t < PROP_RESPAWN_SECONDS + 5; t += 1) knocked.update(1, [], new THREE.Vector3(20, 1, 20));
  assert.ok(!hydrants.isDown(0));
  assert.equal(knocked.water.nearest(1, 0), Infinity, 'the water stops');
});
