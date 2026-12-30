import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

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
  createElementNS: () => ({ style: {} }),
};

const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');

const { SWIM_STYLES, blendStrokes, strokePose } = await import('../src/world/explore/SwimStrokes.ts');
type Style = typeof SWIM_STYLES[number];

const IDLE_INPUT = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
const sea = (deep = false) => ({
  size: 20, isWater: (x: number) => x < 10, surfaceAt: (x: number) => (x < 10 ? 'water' : 'ground'),
  groundY: () => (deep ? -3 : 0.02), traffic: { setPlayer() {} },
}) as any;
const only = (style: Style) => Object.fromEntries(SWIM_STYLES.map(s => [s, s === style ? 1 : 0])) as Record<Style, number>;
/** Every number of a pose, the limbs' ways at unit length. */
const numbers = (pose: ReturnType<typeof strokePose>) => [
  pose.pitch, pose.roll, pose.heave, pose.spine, pose.chest, pose.neck, pose.headTurn,
  ...[...pose.arms, ...pose.legs].flatMap(l => [l.upper, l.lower, l.foot]).flatMap(way => way.map(v => v / Math.hypot(...way))),
];

test('every stroke is finite, loops without a seam and never jerks', () => {
  for (const style of SWIM_STYLES) {
    let previous = numbers(strokePose(style, 0));
    numbers(strokePose(style, 1)).forEach((v, i) => assert.ok(Math.abs(v - previous[i]) < 1e-9, `${style} seam at ${i}`));
    for (let k = 1; k <= 240; k++) {
      const next = numbers(strokePose(style, k / 240));
      next.forEach((v, i) => {
        assert.ok(Number.isFinite(v), `${style} at ${k}`);
        assert.ok(Math.abs(v - previous[i]) < .12, `${style} jerks at ${k / 240}, value ${i}: ${Math.abs(v - previous[i])}`);
      });
      previous = next;
    }
  }
});

test('the strokes are told apart: arms in turn or together, on the front or the back', () => {
  const armsTogether = (style: Style) => [0, .2, .4, .6, .8].every(t => {
    const [l, r] = strokePose(style, t).arms;
    return l.upper.every((v, i) => Math.abs(v - r.upper[i]) < 1e-9);
  });
  for (const style of ['breast', 'butterfly', 'dolphin'] as const) assert.ok(armsTogether(style), style);
  for (const style of ['crawl', 'back'] as const) assert.ok(!armsTogether(style), style);
  assert.ok(strokePose('back', 0).pitch < -1.2, 'backstroke lies face up');
  for (const style of ['breast', 'crawl', 'butterfly', 'dolphin'] as const) assert.ok(strokePose(style, 0).pitch > 1.2, `${style} lies face down`);
  assert.ok(Math.max(...[...Array(20).keys()].map(i => strokePose('crawl', i / 20).headTurn)) > .8, 'crawl breathes to the side');
});

test('no limb loses its way while one stroke turns into another', () => {
  for (const from of SWIM_STYLES) for (const to of SWIM_STYLES) for (let mix = 0; mix <= 10; mix++) for (let t = 0; t < 24; t++) {
    const weights = only(from);
    weights[from] = 1 - mix / 10; weights[to] += mix / 10;
    if (from === to) weights[from] = 1;
    const pose = blendStrokes(weights, t / 24);
    for (const l of [...pose.arms, ...pose.legs]) for (const way of [l.upper, l.lower]) {
      assert.ok(Math.hypot(...way) > .02, `${from} to ${to} at ${mix / 10}, ${t / 24}`);
    }
  }
});

test('the stroke follows what the swimmer does', () => {
  const run = (swim: any, input: object, world: any, seconds = 1) => {
    for (let i = 0; i < seconds * 60; i++) swim.update(1 / 60, { ...IDLE_INPUT, ...input }, world);
    return swim.swimStyle as Style;
  };
  const world = sea(true), swim = new SwimTraveller(null);
  swim.place(world, 3.5, 5.5, true);
  assert.equal(run(swim, {}, world), 'tread');
  assert.equal(run(swim, { forward: true }, world), 'breast');
  assert.equal(run(swim, { forward: true, shift: true }, world), 'crawl');
  const tilt = (swim as any).tilt as THREE.Group;
  assert.equal(run(swim, { back: true }, world, 3), 'back');
  assert.ok(tilt.rotation.z > 1.2, 'on the back');
  const x = swim.x, stroke = (swim as any).stroke;
  run(swim, { back: true }, world);
  assert.ok(swim.x < x, 'backstroke goes head first, away from where it faced');
  assert.ok((swim as any).stroke > stroke, 'and its arms do not run backwards');

  swim.cycleStroke();
  assert.equal(run(swim, { forward: true }, world), 'crawl', 'X picks a stroke whatever the pace');
  swim.cycleStroke();
  assert.equal(run(swim, { forward: true }, world), 'butterfly');
  swim.cycleStroke(); swim.cycleStroke();
  assert.equal(run(swim, { forward: true }, world), 'breast', 'and comes round to going by pace');

  assert.equal(run(swim, { dive: true, forward: true }, world, 2), 'breast');
  assert.ok(swim.isSubmerged);
  assert.equal(run(swim, { forward: true, shift: true }, world), 'dolphin');
  swim.setScubaEquipped(true);
  assert.equal(run(swim, { forward: true }, world), 'fins');
  assert.equal(run(swim, {}, world, 2), 'tread', 'hovering');
  swim.dispose();
});

test('SwimTraveller goes from treading to swimming to climbing out, and hands the character on once', () => {
  const world = sea(), swimmer = new SwimTraveller(null);
  assert.ok(swimmer.place(world, 8.5, 5.5, true), 'swimmer should place in open water');
  for (let i = 0; i < 10; i++) swimmer.update(1 / 30, IDLE_INPUT, world);
  assert.ok(Math.abs(swimmer.v) < 1e-4, 'treading speed should stay near zero');
  for (let i = 0; i < 900 && !swimmer.handoff; i++) swimmer.update(1 / 30, { ...IDLE_INPUT, forward: true, shift: true }, world);
  assert.equal(swimmer.handoff?.kind, 'walk', 'reaching a standable bank should trigger a walk handoff');
  const handed = swimmer.takeCharacter();
  assert.ok(handed, 'takeCharacter should return the PlayerFigure');
  assert.equal(swimmer.takeCharacter(), null, 'second takeCharacter should return null');
  handed!.dispose();
  swimmer.dispose();
});
