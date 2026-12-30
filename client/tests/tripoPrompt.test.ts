import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { tripoPrompt } = await import('../src/ui/tripoPrompt.ts');

const crate = { id: 'crate/crate', name: 'Crate', category: 'Props' as const, description: 'A crate.', file: 'models/crate/crate.glb' };
const stats = { size: [1, 1, 1] as [number, number, number], triangles: 3200, materials: ['wood'], nodes: ['box'], animations: [] as string[], skinned: false };

test('the Tripo prompt names the model, its file and a triangle target', () => {
  const text = tripoPrompt(crate, stats);
  assert.match(text, /client\/public\/models\/crate\/crate\.glb/);
  assert.match(text, /about 3200 triangles/);
  assert.match(text, /wait for my go-ahead/);
  assert.doesNotMatch(text, /has a skeleton or animations|editable script/);
});

test('the triangle target stays within what Tripo can make', () => {
  assert.match(tripoPrompt(crate, { ...stats, triangles: 12 }), /about 500 triangles/);
  assert.match(tripoPrompt(crate, { ...stats, triangles: 90000 }), /about 20000 triangles/);
  assert.match(tripoPrompt(crate), /Measure the current triangle count/);
});

test('models without a file, from a cart or from a script say where they come from', () => {
  assert.doesNotMatch(tripoPrompt({ ...crate, file: undefined }), /client\/public/);
  assert.match(tripoPrompt({ ...crate, file: undefined, dlcId: 'cart' }), /DLC cart "cart"/);
  assert.match(tripoPrompt({ ...crate, id: 'fire-hydrant/fire-hydrant' }), /editable script, `[^`]+fire-hydrant\.forma`/);
});

test('animated and skinned models are flagged before a new mesh is made', () => {
  assert.match(tripoPrompt(crate, { ...stats, animations: ['walk'] }), /has a skeleton or animations/);
  assert.match(tripoPrompt(crate, { ...stats, skinned: true }), /has a skeleton or animations/);
});
