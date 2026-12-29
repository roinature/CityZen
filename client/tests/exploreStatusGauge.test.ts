import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const {
  ARMOR_RING_R,
  HEALTH_RING_R,
  OXYGEN_RING_R,
  formatStatusTitle,
  ringDashOffset,
} = await import('../src/ui/ExploreStatusGauge.ts');

test('concentric rings order health outside, oxygen immediately inside, armor innermost', () => {
  assert.ok(HEALTH_RING_R > OXYGEN_RING_R, 'health ring must be outside oxygen ring');
  assert.ok(OXYGEN_RING_R > ARMOR_RING_R, 'oxygen ring must be outside armor ring');
});

test('ringDashOffset maps 0..1 fill fractions to circumference..0 and clamps out-of-range values', () => {
  const r = HEALTH_RING_R;
  const circ = 2 * Math.PI * r;
  assert.equal(ringDashOffset(1, r), 0);
  assert.ok(Math.abs(ringDashOffset(0, r) - circ) < 1e-6);
  assert.ok(Math.abs(ringDashOffset(0.5, r) - circ / 2) < 1e-6);
  assert.equal(ringDashOffset(1.5, r), 0);
  assert.ok(Math.abs(ringDashOffset(-0.2, r) - circ) < 1e-6);
});

test('formatStatusTitle summarizes health, optional armor, oxygen/scuba, and weapon/ammo', () => {
  const armed = formatStatusTitle(85, 100, 50, 72, false, {
    gun: 'rifle',
    label: 'AK-74',
    icon: '🔫',
    melee: false,
    mag: 24,
    reserve: 90,
    low: false,
    empty: false,
    reloading: false,
  });
  assert.equal(armed, 'Health 85/100 · Armor 50% · Oxygen 72% · AK-74 (24 / 90)');

  const scubaUnarmed = formatStatusTitle(100, 100, 0, 100, true, {
    gun: null,
    label: 'Fists',
    icon: '✊',
    melee: true,
    mag: 0,
    reserve: 0,
    low: false,
    empty: false,
    reloading: false,
  });
  assert.equal(scubaUnarmed, 'Health 100/100 · O₂ Tank 100% · Fists');

  const reloading = formatStatusTitle(40, 100, 0, 100, false, {
    gun: 'pistol',
    label: 'Glock 17',
    icon: '🔫',
    melee: false,
    mag: 0,
    reserve: 34,
    low: false,
    empty: true,
    reloading: true,
  });
  assert.equal(reloading, 'Health 40/100 · Oxygen 100% · Glock 17 (Reloading)');
});
