#!/usr/bin/env node
import { BuildingType, validateCultureConfig } from '../shared/dist/index.js';
import { registerHooks } from 'node:module';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { exportCultureAsDLCCart } = await import('../client/src/cart/dlcCart.ts');

/** Generates a simple 256x256 Roman crimson-and-gold striped cover PNG when no cover.png is provided. */
function makeDefaultCoverPng(width = 256, height = 256) {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };

  // Raw RGBA rows with filter byte 0: imperial porphyry crimson + travertine arch silhouette + aqueduct blue band
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 4);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const p = row + 1 + x * 4;
      const border = x < 14 || x >= width - 14 || y < 14 || y >= height - 14;
      const innerBorder = x >= 18 && x < width - 18 && y >= 18 && y < height - 18
        && (x < 22 || x >= width - 22 || y < 22 || y >= height - 22);
      const waterBand = y >= 122 && y <= 134 && x >= 26 && x < width - 26;
      const deckBand = y >= 135 && y <= 156 && x >= 26 && x < width - 26;
      const pier = y > 156 && y < height - 26 && (((x - 26) % 52) < 16) && x >= 26 && x < width - 26;

      let r = 122, g = 34, b = 36; // Imperial crimson
      if (border) { r = 201; g = 166; b = 102; } // Gold frame
      else if (innerBorder) { r = 216; g = 205; b = 184; } // Travertine inlay
      else if (waterBand) { r = 41; g = 168; b = 223; } // Aqueduct water
      else if (deckBand || pier) { r = 216; g = 205; b = 184; } // Stone aqueduct
      else if (y > 156 && y < height - 26 && x >= 26 && x < width - 26) {
        r = 74; g = 24; b = 28; // Shaded arch void
      }

      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = deflateSync(raw);
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

async function collectAssets(rootDir, currentDir = rootDir, assets = {}) {
  const entries = await readdir(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      await collectAssets(rootDir, full, assets);
    } else if (
      rel !== 'pack.json'
      && rel !== 'cover.png'
      && rel !== 'README.md'
      && !rel.endsWith('.cart.png')
    ) {
      assets[rel] = new Uint8Array(await readFile(full));
    }
  }
  return assets;
}

async function main() {
  const dlcDir = path.resolve(process.argv[2] ?? 'dlc/roman-times');
  const packPath = path.join(dlcDir, 'pack.json');
  const pack = JSON.parse(await readFile(packPath, 'utf8'));
  const culture = pack.cultures?.[0];
  if (!culture?.id || !culture?.name) {
    throw new Error(`Expected pack.cultures[0] with id & name in ${packPath}`);
  }

  const assets = await collectAssets(dlcDir);
  const validTypes = new Set(Object.values(BuildingType));
  const errors = validateCultureConfig(culture, validTypes, Object.keys(assets));
  if (errors.length) {
    throw new Error(`pack.json validation failed for ${packPath}:\n  - ${errors.join('\n  - ')}`);
  }
  let coverPng;
  try {
    const coverPath = path.join(dlcDir, 'cover.png');
    await stat(coverPath);
    coverPng = new Uint8Array(await readFile(coverPath));
  } catch {
    coverPng = makeDefaultCoverPng();
  }

  const cart = await exportCultureAsDLCCart({
    title: culture.name,
    culture,
    assets,
    coverPng,
  });

  const outPath = path.resolve(process.argv[3] ?? path.join(dlcDir, cart.filename));
  await writeFile(outPath, cart.bytes);
  console.log(`Packed ${cart.id} -> ${path.relative(process.cwd(), outPath)} (${cart.bytes.length} bytes, ${Object.keys(assets).length} asset files)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
