import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { DayCycle, DAY_SECONDS, DUSK_HOUR, DAWN_HOUR, sunDirectionAt, formatHour } = await import('../src/scene/DayCycle.ts');

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('the sun rises in the east, stands high in the south at noon and is down at midnight', () => {
  const dawn = sunDirectionAt(6);
  near(dawn.x, 1); near(dawn.y, 0);
  const noon = sunDirectionAt(12);
  assert.ok(noon.y > 0.7 && noon.z > 0, 'high, towards +z (south)');
  assert.ok(sunDirectionAt(0).y < -0.7);
});

test('a relaxed day takes DAY_SECONDS at 1x, stands still when paused and runs faster at 3x', () => {
  const cycle = new DayCycle();
  const start = cycle.hour;
  cycle.update(DAY_SECONDS / 24, { gameTimeMs: 0, speed: 1 });
  near(cycle.hour, start + 1, 1e-9);
  cycle.update(100, { gameTimeMs: 0, speed: 0 });
  near(cycle.hour, start + 1, 1e-9);
  cycle.update(DAY_SECONDS / 24, { gameTimeMs: 0, speed: 3 });
  near(cycle.hour, start + 4, 1e-9);
  assert.equal(cycle.isNight, false);
});

test('the game clock sets the hour, gliding between ticks', () => {
  const cycle = new DayCycle();
  cycle.setSource('game');
  cycle.update(0, { gameTimeMs: 22 * 3_600_000, speed: 1 });
  near(cycle.hour, 22);
  assert.equal(cycle.isNight, true);
  cycle.update(0.5, { gameTimeMs: 22 * 3_600_000, speed: 1 });
  near(cycle.hour, 22.5);
  // Never runs more than a tick ahead of the clock.
  cycle.update(5, { gameTimeMs: 22 * 3_600_000, speed: 1 });
  near(cycle.hour, 23);
});

test('real time follows the computer clock', () => {
  const cycle = new DayCycle(() => new Date(2026, 0, 1, 23, 30));
  cycle.setSource('real');
  cycle.update(0, null);
  near(cycle.hour, 23.5);
  assert.equal(cycle.isNight, true);
});

test('skipping plays the clock forward to dusk by day, and to dawn by night', () => {
  const cycle = new DayCycle();
  cycle.update(0, { gameTimeMs: 0, speed: 0 });
  cycle.skip();
  for (let i = 0; i < 100; i++) cycle.update(0.05, { gameTimeMs: 0, speed: 0 });
  near(cycle.hour, DUSK_HOUR);
  cycle.update(0, { gameTimeMs: 0, speed: 0 });
  // 19:00 is dusk, not yet dark: one more skip goes on to the next dusk, so move into the night first.
  for (let i = 0; i < 20 && !cycle.isNight; i++) cycle.update(10, { gameTimeMs: 0, speed: 1 });
  assert.equal(cycle.isNight, true);
  cycle.skip();
  for (let i = 0; i < 100; i++) cycle.update(0.05, { gameTimeMs: 0, speed: 0 });
  near(cycle.hour, DAWN_HOUR);
  assert.equal(formatHour(DAWN_HOUR), '06:30');
});
