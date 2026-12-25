import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

// Minimal FileReader polyfill for Three.js GLTFExporter under Node.
if (typeof globalThis.FileReader === 'undefined') {
  (globalThis as unknown as Record<string, unknown>).FileReader = class {
    result: ArrayBuffer | null = null;
    onloadend: (() => void) | null = null;
    readAsArrayBuffer(blob: Blob) {
      void blob.arrayBuffer().then(buf => {
        this.result = buf;
        this.onloadend?.();
      });
    }
  };
}

const { JUNIPER_COURT_BUILDING } = await import('../src/world/JuniperCourt.ts');
const { exportBuildingAsDLCCart } = await import('../src/cart/dlcCart.ts');
const { readCartFile } = await import('../src/cart/cartFile.ts');

// Minimal valid 1x1 PNG for headless Node test
const TINY_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
  0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54,
  0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00,
  0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

describe('exportBuildingAsDLCCart', () => {
  it('exports a Pascal building into a valid pngcart DLC cart with pack.json and GLB', async () => {
    const out = await exportBuildingAsDLCCart(JUNIPER_COURT_BUILDING, {
      title: 'Sunset Villa',
      footprint: { w: 3, d: 3 },
      coverPng: TINY_PNG,
    });

    assert.equal(out.id, 'cityzen-sunset-villa');
    assert.equal(out.filename, 'cityzen-sunset-villa.cart.png');

    const packBytes = await readCartFile(out.bytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json should exist in exported DLC cart');
    const pack = JSON.parse(new TextDecoder().decode(packBytes));
    assert.equal(pack.buildings.length, 1);
    assert.equal(pack.buildings[0].id, 'sunset-villa');
    assert.equal(pack.buildings[0].file, 'models/sunset-villa.glb');

    const glbBytes = await readCartFile(out.bytes, 'models/sunset-villa.glb', 20 << 20);
    assert.ok(glbBytes && glbBytes.length > 100, 'GLB should be non-empty');
    assert.equal(new TextDecoder().decode(glbBytes.subarray(0, 4)), 'glTF');

    const infoBytes = await readCartFile(out.bytes, '__dlc_info.html', 1 << 20);
    assert.ok(infoBytes && new TextDecoder().decode(infoBytes).includes('Sunset Villa'));
  });
});
