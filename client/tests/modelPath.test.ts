import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { modelPath } = await import('../src/ui/modelPath.ts');
const { bobPrompt } = await import('../src/ui/bobPrompt.ts');
const { formaPrompt } = await import('../src/ui/formaPrompt.ts');
const { tripoPrompt } = await import('../src/ui/tripoPrompt.ts');
const { createGalleryCatalog } = await import('../src/ui/ModelGalleryCatalog.ts');
const { DLCManager } = await import('../src/cart/dlcManager.ts');
type GalleryModel = import('../src/ui/ModelGalleryCatalog.ts').GalleryModel;

const root = new URL('../../', import.meta.url);
const prompts = [bobPrompt, formaPrompt, tripoPrompt];

test('every base game model has a file that exists, and its prompts name it', () => {
  for (const model of createGalleryCatalog()) {
    const path = modelPath(model);
    assert.ok(path && existsSync(new URL(path, root)), `${model.id}: ${path}`);
    for (const prompt of prompts) assert.ok(prompt(model).includes(`File: \`${path}\``), model.id);
  }
});

test('a model shown through game code still names its GLB', () => {
  const ambulance = createGalleryCatalog().find(model => model.id === 'ambulance')!;
  assert.equal(modelPath(ambulance), 'client/public/models/ambulance/ambulance.glb');
  assert.doesNotMatch(bobPrompt(ambulance), /built in code/);
  assert.match(bobPrompt(ambulance), /search the code for "models\/ambulance\/ambulance\.glb"/i);
});

test('every model of the repository\'s DLC carts points to its file in dlc/', async () => {
  const folders = readdirSync(new URL('dlc/', root)).filter(name => existsSync(new URL(`dlc/${name}/pack.json`, root)));
  const models: GalleryModel[] = [];
  const dlcs = folders.map(folder => {
    const cart = readdirSync(new URL(`dlc/${folder}/`, root)).find(name => name.endsWith('.cart.png'))!;
    return { id: cart.replace('.cart.png', ''), title: folder, base: `/${folder}/`, files: readdirSync(new URL(`dlc/${folder}/`, root), { recursive: true }).map(String) };
  });
  const manager = new DLCManager({
    addGalleryModels: added => models.push(...added),
    fetchFn: (async (url: string) => new Response(readFileSync(new URL(`dlc${url}`, root)))) as unknown as typeof fetch,
  });
  for (const dlc of dlcs) await manager.mount(dlc);
  assert.equal(new Set(models.map(model => model.dlcId)).size, folders.length);
  for (const model of models) {
    const path = modelPath(model);
    assert.ok(path?.startsWith('dlc/') && existsSync(new URL(path, root)), `${model.id}: ${path}`);
    for (const prompt of prompts) assert.ok(prompt(model).includes(`Its GLB is \`${path}\``), model.id);
  }
});

test('a cart from elsewhere gives the path inside the cart', () => {
  const model: GalleryModel = { id: 'dlc/x:y', name: 'Y', category: 'DLC', description: 'Y.', dlcId: 'x', dlcFile: '/models/y.glb' };
  assert.equal(modelPath(model), 'models/y.glb');
  assert.match(tripoPrompt(model), /Inside the cart its file is `models\/y\.glb`/);
  assert.equal(modelPath({ ...model, dlcFile: undefined }), undefined);
});

test('a folder mounted by the dev server points back to that folder', () => {
  const model: GalleryModel = { id: 'dlc/x:y', name: 'Y', category: 'DLC', description: 'Y.', dlcId: 'dev-roman-times', dlcFile: 'models/insula.glb' };
  assert.equal(modelPath(model), 'dlc/roman-times/models/insula.glb');
});
