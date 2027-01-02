import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExploreInput, ExploreKind } from '../src/world/explore/types.ts';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { promptedControls, readStick, STICK_FAR, stickInput, touchLayout, touchOffers, touchPrompt } = await import('../src/world/explore/TouchActions.ts');
const { CarDynamics } = await import('../src/world/explore/CarDynamics.ts');

const KINDS: ExploreKind[] = ['drive', 'walk', 'fly', 'plane', 'boat', 'ride', 'train', 'swim', 'horse'];

test('the stick reads by degrees, with a dead middle and a run past the ring', () => {
  assert.deepEqual(readStick(0.1, 0), { left: 0, ahead: 0, far: false });
  const half = readStick(0, 0.5), full = readStick(0, 1), past = readStick(0, STICK_FAR + 0.1);
  assert.ok(half.ahead > 0.3 && half.ahead < 0.6);
  assert.equal(full.ahead, 1);
  assert.equal(full.far, false);
  assert.deepEqual([past.ahead, past.far], [1, true]);
  assert.equal(readStick(1, 0).left, -1, 'to the right is not left');
});

test('a pedal takes over from the stick fore and aft, but leaves it the steering', () => {
  const back = readStick(0.7, -0.7);
  assert.equal(stickInput(back, 'drive', false, false).back, true);
  const pedalled = stickInput(back, 'drive', true, false);
  assert.equal(pedalled.back, false);
  assert.equal(pedalled.right, true);
  assert.ok(pedalled.steer! < 0);
});

test('only on the ground does the stick ask for a run: in the air Shift goes down', () => {
  const far = readStick(0, 2);
  assert.equal(stickInput(far, 'walk', false, false).shift, true);
  assert.equal(stickInput(far, 'walk', false, true).shift, false);
  assert.equal(stickInput(far, 'fly', false, false).shift, false);
});

test('a stick at rest leaves the keys in charge', () => {
  const rest = stickInput(readStick(0, 0), 'drive', false, false);
  assert.equal(rest.steer, undefined);
  assert.equal(rest.ahead, undefined);
});

test('every trip has a dial that fits, each control once', () => {
  for (const kind of KINDS) for (const gun of [false, true]) for (const sportbike of [false, true]) {
    const { primary, inner, outer } = touchLayout({ kind, gun, sportbike });
    assert.ok(primary, kind);
    assert.ok(inner.length <= 3 && outer.length <= 4, kind);
    const controls = [primary, ...inner, ...outer].map(a => a!.control);
    assert.equal(new Set(controls).size, controls.length, kind);
  }
});

test('doors and cars are offered as they come up, and only once', () => {
  const walking = touchLayout({ kind: 'walk' });
  assert.deepEqual(touchOffers('', walking), []);
  const prompt = 'F: open door · E: drive this car';
  const offers = touchOffers(prompt, walking);
  assert.deepEqual(offers.map(o => [o.control, o.label]), [['use', 'Drive this car'], ['door', 'Open door']]);
  assert.equal(touchPrompt(prompt, offers), '');
  assert.deepEqual(touchOffers('E: step out', touchLayout({ kind: 'plane' })), [], 'the dial has it already');
  assert.deepEqual([...promptedControls(prompt)].sort(), ['door', 'use']);
});

test('prompts lose their keys on a touch screen', () => {
  assert.equal(touchPrompt('E: enter the bakery'), 'Enter the bakery');
  assert.equal(touchPrompt('F: open door · E: drive this car'), 'Open door · Drive this car');
  assert.equal(touchPrompt('Inside · W/A/S/D walk · drag to look · V camera · E at door to step outside'), 'Inside · Drag to look · Step outside at the door');
  assert.equal(touchPrompt('Hull breached · engines dead · Esc to abandon ship'), 'Hull breached · Engines dead · Tap ✕ to abandon ship');
  assert.equal(touchPrompt('Underwater · C dive · Space surface'), 'Underwater');
});

test('a car steers by as much as the stick is pulled', () => {
  const steered = (steer?: number) => {
    const car = new CarDynamics('civic');
    const input: ExploreInput = { forward: false, back: false, left: steer === undefined, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0, steer };
    for (let i = 0; i < 60; i++) car.step(1 / 60, 0.3, input, true, 1);
    return car.steer;
  };
  assert.ok(steered(0.3) > 0);
  assert.ok(steered(0.3) < steered(1) * 0.5);
  assert.ok(Math.abs(steered(1) - steered()) < 0.02, 'full over is a key held');
});
