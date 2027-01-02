import test from 'node:test';
import assert from 'node:assert/strict';
import { scrollRoom } from '../src/ui/scrollHint.ts';

test('a strip that fits has no more on either side', () => {
  assert.deepEqual(scrollRoom(0, 300, 300), { before: false, after: false });
});

test('a longer strip points to the side with more', () => {
  assert.deepEqual(scrollRoom(0, 300, 500), { before: false, after: true });
  assert.deepEqual(scrollRoom(90, 300, 500), { before: true, after: true });
  assert.deepEqual(scrollRoom(200, 300, 500), { before: true, after: false });
});

test('a fraction of a pixel left over, or a bounce past the end, is not more', () => {
  assert.deepEqual(scrollRoom(198.6, 300, 500), { before: true, after: false });
  assert.deepEqual(scrollRoom(-20, 300, 500), { before: false, after: true });
  assert.deepEqual(scrollRoom(220, 300, 500), { before: true, after: false });
});
