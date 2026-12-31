#!/usr/bin/env node
/** Builds the DLC: the rifle model, plugin.js, and with --cart the .cart.png to share. */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { build } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

/** A bolt-action rifle in CityZen's gun frame: metres, grip at the origin, barrel along +x, sights up. */
async function rifle() {
  globalThis.FileReader ??= class {
    async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend?.(); }
  };
  const box = (w, h, d, x, y, tilt = 0) => new THREE.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, 0);
  const tube = (r, length, x, y, z = 0) => new THREE.CylinderGeometry(r, r, length, 12).rotateZ(Math.PI / 2).translate(x, y, z);
  const wood = mergeGeometries([
    box(0.3, 0.085, 0.036, -0.21, -0.035, 0.16), box(0.12, 0.045, 0.036, -0.03, -0.005, 0.3),
    box(0.62, 0.042, 0.042, 0.3, 0.012), tube(0.02, 0.34, 0.43, 0.04),
  ]);
  const steel = mergeGeometries([
    tube(0.016, 0.24, 0.1, 0.045), tube(0.0095, 0.62, 0.46, 0.042), box(0.02, 0.022, 0.006, 0.74, 0.06), box(0.04, 0.02, 0.02, 0.24, 0.068),
    box(0.012, 0.012, 0.075, 0.05, 0.04).translate(0, 0, 0.045), new THREE.SphereGeometry(0.013, 10, 8).translate(0.05, 0.036, 0.088),
    box(0.09, 0.03, 0.022, 0.1, -0.02), box(0.01, 0.1, 0.04, -0.36, -0.055, 0.16), box(0.02, 0.045, 0.046, 0.5, 0.022),
  ]);
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(wood, new THREE.MeshStandardMaterial({ name: 'walnut', color: 0x5b3a22, roughness: 0.6 })),
    new THREE.Mesh(steel, new THREE.MeshStandardMaterial({ name: 'steel', color: 0x2a2d31, roughness: 0.42, metalness: 0.75 })));
  await writeFile(path.join(here, 'models/bolt-rifle.glb'), Buffer.from(await new GLTFExporter().parseAsync(scene, { binary: true })));
}

async function plugin() {
  await build({
    configFile: false, root: here, base: './', logLevel: 'warn', publicDir: false,
    define: { 'process.env.NODE_ENV': '"production"', __APP_VERSION__: '"dlc"', __DESKTOP_BUILD__: 'false' },
    resolve: { conditions: ['source', 'import'] },
    build: {
      outDir: here, emptyOutDir: false, target: 'es2022', reportCompressedSize: false, chunkSizeWarningLimit: 20000,
      lib: { entry: path.join(here, 'src/plugin.ts'), formats: ['es'], fileName: () => 'plugin.js' },
      // One file: a cart's files are served from blob: addresses, which can't import each other.
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
}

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
  for (const file of ['pack.json', 'plugin.js', 'README.md', ...models])
    files[file] = new Uint8Array(await readFile(path.join(here, file)));
  files['__dlc_info.html'] = new TextEncoder().encode(`<!doctype html><title>${title}</title><p>${title} is an expansion for CityZen. Mount it beside the game.</p>`);
  const framed = await frameCoverPng(new Uint8Array(await readFile(path.join(here, 'cover.png'))), { id, title, style: 'classic' });
  const bytes = await encodeCart(framed.png, {
    id, title, version: '0.1.0', kind: 'dlc', extends: 'cityzen', entry: '__dlc_info.html', width: 640, height: 420, frame: framed.frame,
  }, files, `This picture is a cart: it carries "${title}" for CityZen.`);
  await writeFile(path.join(here, `${id}.cart.png`), bytes);
  console.log(`Packed ${id}.cart.png (${(bytes.length / 1e6).toFixed(1)} MB)`);
}

await rifle();
await plugin();
if (process.argv.includes('--cart')) await cart();
