#!/usr/bin/env node
/** Packs the DLC into its .cart.png. */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

async function cart() {
  registerHooks({
    resolve: (specifier, context, next) => next(specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')
      ? `${specifier.slice(0, -3)}.ts` : specifier, context),
  });
  const { encodeCart } = await import('../../client/src/cart/cartFile.ts');
  const { frameCoverPng } = await import('../../scripts/lib/frameCover.mjs');
  const id = 'cityzen-culture-occupied-europe', title = 'Poland, 1930s';
  const files = {};
  const models = (await readdir(path.join(here, 'models'))).filter(f => f.endsWith('.glb')).map(f => `models/${f}`);
  for (const file of ['pack.json', 'README.md', ...models])
    files[file] = new Uint8Array(await readFile(path.join(here, file)));
  files['__dlc_info.html'] = new TextEncoder().encode(`<!doctype html><title>${title}</title><p>${title} is an expansion for CityZen. Mount it beside the game.</p>`);
  const framed = await frameCoverPng(new Uint8Array(await readFile(path.join(here, 'cover.png'))), { id, title, style: 'classic' });
  const bytes = await encodeCart(framed.png, {
    id, title, version: '0.1.0', kind: 'dlc', extends: 'cityzen', entry: '__dlc_info.html', width: 640, height: 420, frame: framed.frame,
  }, files, `This picture is a cart: it carries "${title}" for CityZen.`);
  await writeFile(path.join(here, `${id}.cart.png`), bytes);
  console.log(`Packed ${id}.cart.png (${(bytes.length / 1e6).toFixed(1)} MB)`);
}

// --cart is still accepted for compatibility; packing is now the only build step.
await cart();
