import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { formaPrompt } = await import('../src/ui/formaPrompt.ts');
const { FORMA_SOURCES } = await import('../src/ui/formaSources.ts');
const { createGalleryCatalog } = await import('../src/ui/ModelGalleryCatalog.ts');

const root = new URL('../../', import.meta.url);
const crate = { id: 'crate/crate', name: 'Crate', category: 'Props' as const, description: 'A crate.', file: 'models/crate/crate.glb' };
const stats = { size: [1, 1, 1] as [number, number, number], triangles: 12, materials: ['wood'], nodes: ['box'], animations: [] as string[], skinned: false };

test('Forma sources, build commands and gallery ids exist', () => {
  const ids = new Set(createGalleryCatalog().map(model => model.id));
  const scripts = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).scripts;
  for (const [id, { source, generated, build }] of Object.entries(FORMA_SOURCES)) {
    assert.ok(ids.has(id), `${id} is in the gallery`);
    for (const path of [source, ...(generated ? [generated] : [])]) assert.ok(existsSync(new URL(path, root)), path);
    assert.ok(scripts[build.replace('npm run ', '')], build);
    // A .forma file that its build script writes must not be offered for editing.
    const script = readFileSync(new URL(scripts[build.replace('npm run ', '')].split(' ')[1], root), 'utf8');
    assert.equal(/writeFile\(new URL\('[^']+\.forma'/.test(script), !!generated, `${id}: generated`);
  }
});

test('models made with Forma point to the file to edit', () => {
  const catalog = createGalleryCatalog();
  const hydrant = formaPrompt(catalog.find(model => model.id === 'fire-hydrant/fire-hydrant')!);
  assert.match(hydrant, /editable source is `client\/public\/models\/fire-hydrant\/fire-hydrant\.forma`/);
  assert.doesNotMatch(hydrant, /no Forma source yet/);
  const plant = formaPrompt(catalog.find(model => model.id === 'energy_nuclear_plant')!);
  assert.match(plant, /inside `scripts\/build-nuclear-plant\.mjs`, not `[^`]+\.forma`/);
});

test('other models are described as a remake', () => {
  const text = formaPrompt(crate, stats);
  assert.match(text, /no Forma source yet/);
  assert.match(text, /client\/public\/models\/crate\/crate\.glb/);
  assert.match(text, /Triangles: 12/);
  assert.doesNotMatch(text, /has a skeleton or animations/);
  assert.doesNotMatch(formaPrompt({ ...crate, file: undefined }), /client\/public/);
  assert.match(formaPrompt({ ...crate, file: undefined, dlcId: 'cart' }), /DLC cart "cart"/);
});

test('animated and skinned models are not offered for replacement', () => {
  assert.match(formaPrompt(crate, { ...stats, animations: ['walk'] }), /Do not replace it/);
  assert.match(formaPrompt(crate, { ...stats, skinned: true }), /Do not replace it/);
});
