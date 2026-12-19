import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { stepAside } = await import('../src/ui/TerritoryControls.ts');
const { STEM, raiseClear } = await import('../src/ui/ConnectionMarkers.ts');

test('a marker stands a stem above its beacon', () => {
  assert.equal(raiseClear(500, 400, 200, 44, []), 400 - STEM - 22);
  // Something well to the side does not move it.
  assert.equal(raiseClear(500, 400, 200, 44, [{ x: 900, y: 350, width: 120, height: 32 }]), 400 - STEM - 22);
});

test('a marker rises past every button in its way', () => {
  const buttons = [{ x: 500, y: 290, width: 120, height: 32 }, { x: 520, y: 350, width: 120, height: 32 }];
  const y = raiseClear(500, 400, 200, 44, buttons);
  for (const b of buttons) assert.ok(Math.abs(b.y - y) >= (b.height + 44) / 2);
  assert.ok(y < 290);
});

test('an edge button steps aside for a beacon it would cover', () => {
  const box = { x: 500, y: 400, width: 100, height: 32 };
  assert.equal(stepAside(box, [{ x: 700, y: 400 }]), 500);
  assert.ok(stepAside(box, [{ x: 510, y: 405 }]) + 50 < 510);
  assert.ok(stepAside(box, [{ x: 490, y: 405 }]) - 50 > 490);
});
