import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { HoofPlace } from '../src/world/explore/HorseGait.ts';
import type { Pastures, StreetHorse } from '../src/world/explore/HorseKeeper.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && (context.parentURL?.includes('/client/src/') || context.parentURL?.includes('/shared/src/'))) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
(globalThis as { window?: unknown }).window ??= globalThis;
(globalThis as { self?: unknown }).self ??= globalThis;
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
};
const { GAIT_NAMES, HORSE_SPEED, gaitAt, gaitName, hoofAt, hoofLandings, hoofbeats, strideAt } = await import('../src/world/explore/HorseGait.ts');
const { HORSE_SCALE, HorseFigure, horseWeights, standing } = await import('../src/world/explore/HorseFigure.ts');
const { CAMEL, camelWeights } = await import('../src/world/explore/Mounts.ts');
const { CAMEL_SHAPES } = await import('../src/world/explore/HorseGait.ts');
const { HorseKeeper } = await import('../src/world/explore/HorseKeeper.ts');
const { HorseTraveller, MOUNT_SECONDS } = await import('../src/world/explore/HorseTraveller.ts');
const { PlayerFigure } = await import('../src/world/explore/PlayerFigure.ts');

const place = (): HoofPlace => ({ x: 0, y: 0, fold: 0, down: true });
const still = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

/** Open grass, with whatever stands in it. */
function field(options: { wall?: number; fence?: number; water?: number; kind?: 'camel' } = {}) {
  const told: Array<Record<string, number> | null> = [];
  const keeper = new HorseKeeper();
  const away = new Set<string>();
  const horse: StreetHorse = { id: 'farm#0', x: 10, z: 10, yaw: 0, coat: 0xdcd6cc, kind: options.kind };
  const pastures: Pastures = {
    nearestHorse: (x, z, r) => !away.has(horse.id) && Math.hypot(x - horse.x, z - horse.z) < r ? horse : null,
    takeHorse: id => away.has(id) ? null : (away.add(id), horse),
    returnHorse: id => { away.delete(id); },
    crossesFence: (ax, _az, bx) => options.fence !== undefined && (ax < options.fence) !== (bx < options.fence),
  };
  keeper.pastures = pastures;
  const world = {
    size: 40, horses: keeper, groundY: () => 0.01, onSidewalk: () => false, shoreDistance: () => 1,
    surfaceAt: (x: number) => options.water !== undefined && x > options.water ? 'water' : 'ground',
    obstacles: { hits: (x: number, _z: number, r: number) => options.wall !== undefined && x + r > options.wall, walkableTopAt: () => -Infinity },
    traffic: { getCars: () => [], setPlayer: (p: Record<string, number> | null) => told.push(p) },
  };
  return { world: world as never, keeper, away, horse, told };
}

function mounted(options: Parameters<typeof field>[0] = {}) {
  const at = field(options), rider = new HorseTraveller();
  assert.ok(rider.mount(at.world, at.horse));
  rider.enterCharacter({ character: new PlayerFigure(), position: new THREE.Vector3(10, 0.01, 10 - 0.15), yaw: -Math.PI / 2 });
  return { ...at, rider, run: (seconds: number, input = {}) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) rider.update(1 / 60, { ...still, ...input }, at.world);
  } };
}

test('each gait has its own footfalls: four at a walk, pairs at a trot, and a leap in the canter and gallop', () => {
  const grounded = (speed: number) => Array.from({ length: 200 }, (_, i) =>
    [0, 1, 2, 3].filter(leg => hoofAt(gaitAt(speed), leg, i / 200, strideAt(speed), place()).down).length);
  assert.ok(Math.min(...grounded(HORSE_SPEED.walk)) >= 2, 'always on two feet at a walk');
  assert.ok(Math.max(...grounded(HORSE_SPEED.walk)) <= 3);
  for (const gait of ['trot', 'canter', 'gallop'] as const) assert.equal(Math.min(...grounded(HORSE_SPEED[gait])), 0, `${gait} leaves the ground`);
  assert.deepEqual([...new Set(grounded(HORSE_SPEED.trot))].sort(), [0, 2], 'a trot goes in pairs');
  for (const name of GAIT_NAMES) {
    assert.equal(gaitName(HORSE_SPEED[name]), name);
    assert.equal(hoofbeats(gaitAt(HORSE_SPEED[name]), 0.05, 1.05), 4);
  }
  assert.equal(gaitName(0), 'stand');
  assert.equal(gaitName(-0.1), 'back');
});

test('a hoof on the ground stays where it was put, at every gait', () => {
  const horse = new HorseFigure(), at = new THREE.Vector3();
  for (const name of GAIT_NAMES) {
    const speed = HORSE_SPEED[name], stride = strideAt(speed), gait = gaitAt(speed);
    const put: Array<number | null> = [null, null, null, null];
    for (let i = 0; i <= 240; i++) {
      const phase = i / 120;
      horse.pose({ ...standing(), speed, moving: 1, phase });
      for (let leg = 0; leg < 4; leg++) {
        const hoof = hoofAt(gait, leg, phase, stride, place());
        horse.fetlock(leg, at);
        if (!hoof.down || hoof.fold > 0.05) { put[leg] = null; continue; }
        const x = at.x + phase * stride * HORSE_SCALE;
        put[leg] ??= x;
        assert.ok(Math.abs(x - put[leg]!) < 0.004, `${name}: slid ${x - put[leg]!}`);
        assert.ok(Math.abs(at.y - 0.065 * HORSE_SCALE) < 0.007, `${name}: hoof at ${at.y}`);
      }
    }
  }
});

test('every point of the horse is carried in full, and each leg by its own bones', () => {
  for (let x = -0.55; x <= 0.5; x += 0.05) for (let y = 0; y <= 0.85; y += 0.05) for (const z of [-0.08, -0.02, 0, 0.02, 0.08]) {
    const total = horseWeights(x, y, z, false).reduce((sum, [, w]) => { assert.ok(w > -1e-9); return sum + w; }, 0);
    assert.ok(Math.abs(total - 1) < 1e-6, `${x} ${y} ${z}: ${total}`);
  }
  const main = (x: number, y: number, z: number) => horseWeights(x, y, z, false).sort((a, b) => b[1] - a[1])[0][0];
  assert.equal(main(0.09, 0.02, -0.055), 'LF3');
  assert.equal(main(-0.42, 0.15, 0.055), 'RH2');
  assert.equal(main(-0.08, 0.58, 0), 'body');
  assert.equal(main(0.45, 0.68, 0), 'head');
});

test('getting on takes the horse from its pasture and puts the rider in the saddle; getting down leaves it waiting', () => {
  const { rider, run, away, keeper, world } = mounted();
  assert.deepEqual([...away], ['farm#0']);
  assert.equal(rider.prompt(), 'Getting on…');
  run(0.5, { forward: true });
  assert.equal(rider.v, 0, 'it stands to be mounted');
  run(MOUNT_SECONDS);
  assert.equal(rider.busy, false);
  run(3, { forward: true });
  assert.ok(Math.abs(rider.v - HORSE_SPEED.trot) < 0.02);
  // Asked for at a trot: it stops, then the rider gets down on the left.
  rider.update(1 / 60, { ...still, use: true }, world);
  run(1);
  assert.equal(rider.v, 0);
  rider.update(1 / 60, { ...still, use: true }, world);
  assert.equal(rider.prompt(), 'Getting down…');
  run(MOUNT_SECONDS + 0.1);
  assert.equal(rider.handoff?.kind, 'walk');
  assert.ok(rider.handoff!.z < rider.z, 'on its left');
  assert.ok(rider.takeCharacter());
  rider.release();
  rider.dispose();
  const waiting = keeper.nearest(rider.x, rider.z - 0.1, 0.14);
  assert.ok(waiting && Math.abs(waiting.x - rider.x) < 1e-9);
  assert.equal(waiting.coat, 0xdcd6cc, 'in its own coat');
  assert.deepEqual([...away], ['farm#0'], 'still out');
  // Nobody walks through it, and left far behind it goes home.
  const aside = keeper.clearOf(rider.x, rider.z - 0.01, 0.02)!;
  assert.ok(aside.z < rider.z - 0.04);
  keeper.update(0.1, rider.x + 30, rider.z);
  assert.equal(away.size, 0);
  assert.equal(keeper.nearest(rider.x, rider.z, 0.14), null);
});

test('it gallops on Shift until it is blown, then only canters', () => {
  const { rider, run } = mounted();
  run(MOUNT_SECONDS + 0.1);
  run(5, { forward: true, shift: true });
  assert.ok(Math.abs(rider.v - HORSE_SPEED.gallop) < 0.02, `${rider.v}`);
  run(15, { forward: true, shift: true });
  assert.ok(Math.abs(rider.v - HORSE_SPEED.canter) < 0.05, `${rider.v}`);
  assert.match(rider.prompt()!, /blown/);
});

test('a fence is jumped at a trot and stops a horse that is only walking', () => {
  const quick = mounted({ fence: 12 });
  quick.run(MOUNT_SECONDS + 0.1);
  let top = 0, over = false;
  for (let i = 0; i < 480; i++) {
    quick.run(1 / 60, { forward: true });
    top = Math.max(top, quick.rider.object.position.y);
    over ||= quick.rider.jumping && quick.rider.x < 12;
  }
  assert.ok(over && top > 0.13, `it clears the rails: ${top}`);
  assert.ok(quick.rider.x > 12.2);
  assert.equal(quick.rider.jumping, false);

  const slow = mounted({ fence: 10.2 });
  slow.run(MOUNT_SECONDS + 0.1);
  slow.run(0.8, { forward: true });
  assert.ok(slow.rider.x < 10.2, 'no run at it');
  assert.equal(slow.rider.jumping, false);
});

test('walls and deep water stop it', () => {
  for (const options of [{ wall: 11 }, { water: 11 }]) {
    const { rider, run } = mounted(options);
    run(MOUNT_SECONDS + 0.1);
    run(8, { forward: true, shift: true });
    assert.ok(rider.x > 10.5 && rider.x < 11, JSON.stringify(options) + rider.x);
    assert.equal(rider.v, 0);
  }
});

test('a camel is carried in full by its bones, and paces with both legs of a side together', () => {
  for (let x = -0.5; x <= 0.55; x += 0.05) for (let y = 0; y <= 0.8; y += 0.05) for (const z of [-0.08, -0.02, 0, 0.02, 0.08]) {
    const total = camelWeights(x, y, z).reduce((sum, [, w]) => { assert.ok(w > -1e-9, `${x} ${y} ${z}: ${w}`); return sum + w; }, 0);
    assert.ok(Math.abs(total - 1) < 1e-6, `${x} ${y} ${z}: ${total}`);
  }
  const main = (x: number, y: number, z: number) => camelWeights(x, y, z).sort((a, b) => b[1] - a[1])[0][0];
  assert.equal(main(0.04, 0.02, -0.06), 'LF3');
  assert.equal(main(-0.41, 0.12, 0.07), 'RH2');
  assert.equal(main(0.48, 0.7, 0), 'head');
  assert.equal(main(-0.49, 0.36, 0), 'tail3');
  const [hind, fore, otherHind] = gaitAt(HORSE_SPEED.trot, CAMEL_SHAPES).falls;
  assert.ok(Math.abs(fore - hind) < 0.1 && Math.abs(otherHind - hind) > 0.4);
});

test('a kneeling camel folds its legs on the ground, not through it', () => {
  const camel = new HorseFigure(0xffffff, undefined, CAMEL), at = new THREE.Vector3();
  const seat = camel.seat(new THREE.Vector3()).y;
  camel.pose({ ...standing(), couch: 1 });
  camel.group.updateMatrixWorld(true);
  assert.ok(camel.seat(at).y < seat * 0.65, 'its saddle comes down');
  camel.group.traverse(bone => {
    if (/-(L|R)(H|F)[23]$/.test(bone.name)) assert.ok(bone.getWorldPosition(at).y > 0.01 * CAMEL.scale, `${bone.name} at ${at.y}`);
  });
});

test('a camel kneels for its rider, rises, and waits on its knees when they get down', () => {
  const { rider, run, world, keeper } = mounted({ kind: 'camel' });
  run(MOUNT_SECONDS + 0.2);
  assert.ok(rider.busy, 'it kneels first');
  run(CAMEL.kneel * 2);
  assert.equal(rider.busy, false);
  run(3, { forward: true });
  assert.match(rider.gauge()[1], /pace/);
  run(6, { forward: true, shift: true });
  assert.ok(Math.abs(rider.v - CAMEL.gallop) < 0.02, `${rider.v}`);
  run(12, { forward: true, shift: true });
  assert.equal(rider.prompt(), null, 'a horse would be blown by now');
  run(4);
  rider.update(1 / 60, { ...still, use: true }, world);
  run(CAMEL.kneel + MOUNT_SECONDS + 0.1);
  assert.equal(rider.handoff?.kind, 'walk');
  rider.release();
  const waiting = keeper.nearest(rider.x, rider.z - 0.1, 0.14)!;
  assert.equal(waiting.kind, 'camel');
  // Already down: no waiting to get on again.
  const again = new HorseTraveller();
  assert.ok(again.mount(world, waiting));
  again.enterCharacter({ character: new PlayerFigure(), position: new THREE.Vector3(rider.x, 0.01, rider.z - 0.15), yaw: 0 });
  for (let i = 0; i < 60 * (MOUNT_SECONDS + CAMEL.kneel + 0.1); i++) again.update(1 / 60, still, world);
  assert.equal(again.busy, false);
});

test('a ridden horse sets a print down under each hoof as it lands', () => {
  const { world, rider, run } = mounted();
  run(MOUNT_SECONDS + 0.2);
  const prints: Array<{ x: number; z: number; shape: string }> = [];
  (world as { onHoofprint?: unknown }).onHoofprint = (x: number, z: number, _yaw: number, shape: string) => prints.push({ x, z, shape });
  run(2);
  assert.equal(prints.length, 0, 'none while it stands');
  const from = rider.x;
  run(6, { forward: true });
  const strides = (rider.x - from) / (strideAt(HORSE_SPEED.trot) * HORSE_SCALE);
  assert.ok(prints.length > strides * 3 && prints.length < strides * 7, `${prints.length} prints in ${strides} strides`);
  assert.ok(prints.every(print => print.shape === 'hoof'));
  assert.ok(prints.some(print => print.z < rider.z) && prints.some(print => print.z > rider.z), 'both sides');
  // Each print lies where the hoof stands while the horse passes over it.
  const hoof = place(), gait = gaitAt(HORSE_SPEED.trot), stride = strideAt(HORSE_SPEED.trot);
  for (const { leg, ahead } of hoofLandings(gait, 2.99, 4.01, stride)) {
    assert.ok(Math.abs(hoofAt(gait, leg, gait.falls[leg] + 1e-6, stride, hoof).x - ahead) < 1e-3);
  }
});
