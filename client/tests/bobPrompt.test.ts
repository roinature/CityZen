import assert from 'node:assert/strict';
import test from 'node:test';
import { bobPrompt } from '../src/ui/bobPrompt.ts';

const bench = { id: 'street-bench/street-bench', name: 'Street bench', category: 'Props' as const, description: 'A bench.', file: 'models/street-bench/street-bench.glb' };

test('the Bob prompt names the GLB and what was measured on it', () => {
  const text = bobPrompt(bench, { size: [1.8, 0.89, 0.61], triangles: 692, materials: ['wood'], nodes: ['frame', 'slats'], animations: [], skinned: false });
  assert.match(text, /client\/public\/models\/street-bench\/street-bench\.glb/);
  assert.match(text, /1\.8 x 0\.89 x 0\.61/);
  assert.match(text, /Triangles: 692/);
  assert.match(text, /frame, slats/);
});

test('code-built and DLC models do not claim a GLB file', () => {
  const built = bobPrompt({ ...bench, file: undefined });
  assert.match(built, /built in code/);
  assert.doesNotMatch(built, /client\/public/);
  assert.match(bobPrompt({ ...bench, file: undefined, dlcId: 'cart' }), /DLC cart "cart"/);
});
