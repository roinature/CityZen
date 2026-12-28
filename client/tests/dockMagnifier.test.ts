import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SCALE, magnifyDock, type DockItem } from '../src/ui/dockMagnifier.ts';

const icons = (n: number): DockItem[] =>
  Array.from({ length: n }, (_, i) => ({ center: 21 + i * 48, size: 42, grows: true }));

function assertNoOverlap(items: DockItem[], pointer: number, bounds?: { start: number; end: number }): void {
  const placed = magnifyDock(items, pointer, 1, bounds);
  const edges = items.map((it, i) => {
    const c = it.center + placed[i].shift, h = (it.size * placed[i].scale) / 2;
    return [c - h, c + h];
  });
  for (let i = 1; i < edges.length; i++) assert.ok(edges[i][0] >= edges[i - 1][1] - 1e-6, `overlap at ${pointer}, item ${i}`);
  if (bounds) {
    assert.ok(edges[0][0] >= bounds.start - 1e-6);
    assert.ok(edges[edges.length - 1][1] <= bounds.end + 1e-6);
  }
}

test('the icon under the pointer is largest and stays put; far icons keep their size', () => {
  const items = icons(9);
  const placed = magnifyDock(items, items[4].center, 1);
  assert.equal(placed[4].scale, MAX_SCALE);
  assert.equal(placed[4].shift, 0);
  assert.ok(placed[3].scale > 1 && placed[3].scale < MAX_SCALE);
  assert.ok(placed[3].shift < 0 && placed[5].shift > 0);
  assert.equal(placed[0].scale, 1);
  assert.ok(Math.abs(placed[0].shift) < 10);
});

test('icons never overlap, and a scrolling rail keeps them inside', () => {
  for (let y = -10; y < 600; y += 3) {
    assertNoOverlap(icons(3), y);
    assertNoOverlap(icons(12), y, { start: -2, end: 572 });
  }
});

test('icons glide without jumps as the pointer moves', () => {
  for (const bounds of [undefined, { start: -2, end: 572 }]) {
    let prev = magnifyDock(icons(12), 0, 1, bounds);
    for (let y = 0.5; y < 570; y += 0.5) {
      const next = magnifyDock(icons(12), y, 1, bounds);
      next.forEach((p, i) => assert.ok(Math.abs(p.shift - prev[i].shift) < 1, `jump at ${y}, item ${i}`));
      prev = next;
    }
  }
});

test('separators are pushed but never swell, and no strength means no change', () => {
  const items: DockItem[] = [...icons(2), { center: 97, size: 1, grows: false }, { center: 124, size: 42, grows: true }];
  const placed = magnifyDock(items, items[1].center, 1);
  assert.equal(placed[2].scale, 1);
  assert.ok(placed[2].shift > 0);
  assert.ok(magnifyDock(items, 60, 0).every(p => p.scale === 1 && Math.abs(p.shift) < 1e-9));
});
