import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  KNOWN_DRAFT_VEHICLES, draftSpecOf, draftProfile, gaitForSpeed, draftSurfaceFactor, draftSlopeFactor,
} from '@cityzen/shared';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  }
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };

const { DraftDynamics } = await import('../src/world/explore/DraftDynamics.ts');
const { CarDynamics } = await import('../src/world/explore/CarDynamics.ts');
const { draftTrafficSpeed } = await import('../src/world/CarManager.ts');

const KMH = 36;
const input = (o: Partial<{ forward: boolean; back: boolean; left: boolean; right: boolean; action: boolean; shift: boolean }> = {}) => ({
  forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, ...o,
});

const packs = readdirSync(new URL('../../dlc/', import.meta.url));
const vehicles: Array<{ pack: string; v: any }> = [];
for (const pack of packs) {
  try {
    const json = JSON.parse(readFileSync(new URL(`../../dlc/${pack}/pack.json`, import.meta.url), 'utf8'));
    for (const c of json.cultures ?? []) for (const v of c.vehicles ?? []) vehicles.push({ pack, v });
  } catch { /* not a pack */ }
}

const EXPECTED: Record<string, number> = {
  'age-of-pyramids': 11, 'ancient-greece': 8, 'edo-japan': 1, 'medieval-europe': 11,
  'polynesian-island': 6, 'roman-times': 10, 'tibetan-plateau': 8, 'viking-norse': 10, 'wild-west': 11,
};

test('every animal-drawn DLC vehicle is classified, and nothing motorised or hand-drawn is', () => {
  const counts: Record<string, number> = {};
  for (const { pack, v } of vehicles) {
    const spec = draftSpecOf(v);
    if (['horse', 'ox', 'camel'].includes(v.drawnBy)) {
      assert.ok(spec, `${pack}:${v.id} declares drawnBy but is not classified`);
      assert.equal(spec!.drawnBy, v.drawnBy);
      counts[pack] = (counts[pack] ?? 0) + 1;
    } else {
      assert.equal(spec, null, `${pack}:${v.id} should not be animal-drawn`);
    }
    if (KNOWN_DRAFT_VEHICLES[v.id]) assert.ok(['horse', 'ox', 'camel'].includes(v.drawnBy), `${v.id} missing drawnBy in pack`);
  }
  // Only the packs listed: a new DLC may bring as many wagons as it likes.
  for (const [pack, count] of Object.entries(EXPECTED)) assert.equal(counts[pack], count, pack);
  // Older carts without the field are still recognised by id.
  assert.deepEqual(draftSpecOf({ id: 'wild-west:conestoga-wagon' }), { drawnBy: 'ox', build: 'heavy' });
  assert.deepEqual(draftSpecOf({ id: 'imperial-rome:chariot' }), { drawnBy: 'horse', build: 'light' });
  assert.equal(draftSpecOf({ id: 'edo-japan:jinrikisha', name: 'Jinrikisha' }), null);
  assert.equal(draftSpecOf({ id: 'ww2-times:willys-jeep', name: 'Willys Jeep' }), null);
  // Keyword fallback for unknown future packs.
  assert.equal(draftSpecOf({ id: 'x:cart', description: 'Cart drawn by two horses.' })?.drawnBy, 'horse');
  assert.equal(draftSpecOf({ id: 'x:wain', name: 'Ox Wain', description: 'Ox-drawn wain.' })?.drawnBy, 'ox');
  assert.deepEqual(draftSpecOf({ id: 'x:caravan', description: 'Trade wagon drawn by a camel.' }), { drawnBy: 'camel', build: 'heavy' });
});

function run(d: { step: Function }, seconds: number, inp: any, onRoad = true, road = 1, v0 = 0) {
  let v = v0;
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) v = d.step(dt, v, inp, onRoad, road);
  return v;
}

test('gait speed caps: light horse gallops, coaches canter, heavy wagons trot, oxen walk', () => {
  const light = new DraftDynamics({ drawnBy: 'horse', build: 'light' });
  const coach = new DraftDynamics({ drawnBy: 'horse', build: 'coach' });
  const wagon = new DraftDynamics({ drawnBy: 'horse', build: 'heavy' });
  const ox = new DraftDynamics({ drawnBy: 'ox', build: 'heavy' });
  const car = new CarDynamics('civic');

  const lightTop = run(light, 40, input({ forward: true })) * KMH;
  const coachTop = run(coach, 40, input({ forward: true })) * KMH;
  const wagonTop = run(wagon, 40, input({ forward: true })) * KMH;
  const oxTop = run(ox, 60, input({ forward: true })) * KMH;
  const carTop = run(car, 40, input({ forward: true })) * KMH;

  assert.ok(lightTop > 22 && lightTop <= 24.5, `light canter ${lightTop}`);
  assert.ok(coachTop > 18 && coachTop <= 20.5, `coach canter ${coachTop}`);
  assert.ok(wagonTop > 9.5 && wagonTop <= 11.5, `wagon trot ${wagonTop}`);
  assert.ok(oxTop > 3 && oxTop <= 3.9, `ox walk ${oxTop}`);
  assert.ok(carTop > 60, `car unchanged ${carTop}`);

  const gallop = new DraftDynamics({ drawnBy: 'horse', build: 'light' });
  let peak = 0;
  let v = 0;
  for (let t = 0; t < 8; t += 1 / 60) { v = gallop.step(1 / 60, v, input({ forward: true, shift: true }), true, 1); peak = Math.max(peak, v * KMH); }
  assert.ok(peak > 30 && peak <= 38.5, `gallop peak ${peak}`);
  // Stamina runs out: the gallop drops back toward a canter.
  const after = run(gallop, 14, input({ forward: true, shift: true }), true, 1, v) * KMH;
  assert.ok(after < 26, `after stamina ${after}`);
  assert.ok(gallop.stamina < 0.4);

  const oxGallop = run(new DraftDynamics({ drawnBy: 'ox', build: 'heavy' }), 60, input({ forward: true, shift: true })) * KMH;
  assert.ok(oxGallop <= 3.9, `ox cannot gallop ${oxGallop}`);

  const p = draftProfile({ drawnBy: 'horse', build: 'light' });
  assert.equal(gaitForSpeed(p, 0), 'stand');
  assert.equal(gaitForSpeed(p, 6), 'walk');
  assert.equal(gaitForSpeed(p, 14), 'trot');
  assert.equal(gaitForSpeed(p, 22), 'canter');
  assert.equal(gaitForSpeed(p, 34), 'gallop');
  assert.equal(gaitForSpeed(p, -2), 'backing');
});

test('gentle acceleration, coasting momentum, slower braking, slow reverse', () => {
  const horse = new DraftDynamics({ drawnBy: 'horse', build: 'coach' });
  const car = new CarDynamics('civic');
  const horse5 = run(horse, 3, input({ forward: true })) * KMH;
  const car5 = run(car, 3, input({ forward: true })) * KMH;
  assert.ok(horse5 < car5 * 0.5, `horse ${horse5} vs car ${car5} after 3 s`);
  assert.ok(horse5 > 4, `horse still pulls away ${horse5}`);

  // Coasting: from a trot, letting go keeps rolling for a while.
  const coast = new DraftDynamics({ drawnBy: 'horse', build: 'coach' });
  let v = 13 / KMH;
  v = run(coast, 3, input(), true, 1, v);
  assert.ok(v * KMH > 6, `coasts ${v * KMH}`);

  // Braking from a trot takes longer than a car.
  const hb = new DraftDynamics({ drawnBy: 'horse', build: 'coach' });
  const cb = new CarDynamics('civic');
  const stopTime = (d: any, v0: number) => {
    let v = v0, t = 0;
    while (v > 0.005 && t < 30) { v = d.step(1 / 60, v, input({ back: true }), true, 1); t += 1 / 60; }
    return t;
  };
  const th = stopTime(hb, 13 / KMH);
  const tc = stopTime(cb, 13 / KMH);
  assert.ok(th > tc * 1.5, `horse stop ${th}s vs car ${tc}s`);

  const rev = run(new DraftDynamics({ drawnBy: 'horse', build: 'coach' }), 10, input({ back: true })) * KMH;
  assert.ok(rev < -1 && rev >= -2.6, `reverse ${rev}`);
  const oxRev = run(new DraftDynamics({ drawnBy: 'ox', build: 'heavy' }), 10, input({ back: true })) * KMH;
  assert.ok(oxRev < -0.5 && oxRev >= -1.5, `ox reverse ${oxRev}`);
});

test('wide turning circle, no handbrake slides, standing teams do not turn', () => {
  const radius = (d: any, kmh: number, extra: any = {}) => {
    let v = kmh / KMH;
    for (let i = 0; i < 240; i++) v = d.step(1 / 60, v, input({ left: true, forward: true, ...extra }), true, 1);
    return Math.abs(v / d.yawRate) * 10; // metres
  };
  const horseR = radius(new DraftDynamics({ drawnBy: 'horse', build: 'coach' }), 12);
  const carR = radius(new CarDynamics('civic'), 12);
  assert.ok(horseR > 7.5, `coach radius ${horseR}`);
  assert.ok(horseR > carR * 1.6, `coach ${horseR} vs car ${carR}`);

  const slide = new DraftDynamics({ drawnBy: 'horse', build: 'light' });
  let v = 20 / KMH;
  for (let i = 0; i < 120; i++) v = slide.step(1 / 60, v, input({ left: true, action: true }), true, 1);
  assert.equal(slide.slip, 0);
  assert.ok(v >= 0);

  const stand = new DraftDynamics({ drawnBy: 'horse', build: 'coach' });
  stand.step(1 / 60, 0, input({ left: true }), true, 1);
  assert.equal(stand.yawRate, 0);
});

test('a camel wagon is slower than a horse wagon on the road, quicker than oxen, and best off it', () => {
  const [horse, camel, ox] = (['horse', 'camel', 'ox'] as const).map(drawnBy => draftProfile({ drawnBy, build: 'heavy' }));
  const top = (drawnBy: 'horse' | 'camel' | 'ox') => run(new DraftDynamics({ drawnBy, build: 'heavy' }), 40, input({ forward: true }));
  assert.ok(top('ox') < top('camel') && top('camel') < top('horse'));
  assert.ok(ox.cruise < camel.cruise && camel.cruise < horse.cruise);
  assert.ok(draftSurfaceFactor(camel, false, 1) > draftSurfaceFactor(horse, false, 1));
});

test('slopes and rough ground slow animals more than cars', () => {
  const coach = draftProfile({ drawnBy: 'horse', build: 'coach' });
  const ox = draftProfile({ drawnBy: 'ox', build: 'heavy' });
  assert.equal(draftSlopeFactor(coach, 0), 1);
  assert.ok(draftSlopeFactor(coach, 0.1) < 0.75);
  assert.ok(draftSlopeFactor(ox, 0.1) < draftSlopeFactor(coach, 0.1));
  assert.ok(draftSurfaceFactor(coach, false, 1) < 0.7);
  assert.ok(draftSurfaceFactor(coach, true, 0.5) < 1);
  assert.equal(draftSurfaceFactor(coach, true, 1), 1);

  const flat = run(new DraftDynamics({ drawnBy: 'horse', build: 'coach' }), 40, input({ forward: true }));
  const up = new DraftDynamics({ drawnBy: 'horse', build: 'coach' });
  up.setSlope(0.12);
  const uphill = run(up, 40, input({ forward: true }));
  assert.ok(uphill < flat * 0.75, `uphill ${uphill * KMH} vs flat ${flat * KMH}`);

  const grass = run(new DraftDynamics({ drawnBy: 'horse', build: 'coach' }), 40, input({ forward: true }), false, 1);
  assert.ok(grass < flat * 0.7, `grass ${grass * KMH} vs road ${flat * KMH}`);
});

test('AI traffic: animal-drawn vehicles cruise at a trot or walk and take turns slower', () => {
  const coach = draftProfile({ drawnBy: 'horse', build: 'coach' });
  const ox = draftProfile({ drawnBy: 'ox', build: 'heavy' });
  const street = 2.2;
  const coachCruise = draftTrafficSpeed(coach, street, street) * KMH;
  const oxCruise = draftTrafficSpeed(ox, street * 0.4, street * 0.4) * KMH;
  assert.ok(coachCruise > 11 && coachCruise <= 13.5, `coach cruise ${coachCruise}`);
  assert.ok(oxCruise > 3 && oxCruise <= 4.2, `ox cruise ${oxCruise}`);
  const turn = draftTrafficSpeed(coach, 1.4, street) * KMH;
  assert.ok(turn < coachCruise * 0.85, `turn ${turn} vs cruise ${coachCruise}`);
  // Never faster than the road itself allows.
  assert.ok(draftTrafficSpeed(coach, 0.05, street) <= 0.05);
});
