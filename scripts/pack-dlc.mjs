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

const { exportCultureAsDLCCart, exportPackAsDLCCart } = await import('../client/src/cart/dlcCart.ts');
const { validateDLCPack } = await import('../client/src/cart/dlcManager.ts');
const { frameCoverPng } = await import('./lib/frameCover.mjs');

function parseHexRgb(value, fallback) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
  }
  if (typeof value === 'string') {
    const clean = value.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      const n = parseInt(clean, 16);
      return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
    }
  }
  return fallback;
}

/**
 * Generates a 256x256 era-themed cover PNG when no cover.png is provided.
 * Only eras with `rules.aqueducts` receive the Roman stone aqueduct cover;
 * all other eras get a palette-matched city skyline emblem.
 */
function makeDefaultCoverPng(culture, width = 256, height = 256) {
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

  const useAqueductArt = Boolean(culture?.rules?.aqueducts);
  const pal = culture?.palette ?? {};
  const sky = parseHexRgb(pal.asphalt, [44, 58, 74]);
  const frame = parseHexRgb(pal.houseRoofs?.[0] ?? pal.paint, [196, 164, 102]);
  const inlay = parseHexRgb(pal.walk ?? pal.concrete, [218, 212, 198]);
  const buildingA = parseHexRgb(pal.downtown?.[0] ?? pal.houses?.[0], [168, 148, 122]);
  const buildingB = parseHexRgb(pal.apartments?.[0] ?? pal.houses?.[1], [134, 104, 88]);
  const ground = parseHexRgb(pal.lawn ?? pal.dirt, [74, 104, 68]);
  const accent = parseHexRgb(pal.paint ?? pal.houseRoofs?.[1], [228, 194, 110]);

  // Stylized skyline towers [xStart, xEnd, topY, variant]
  const towers = [
    [28, 66, 146, 0],
    [66, 106, 114, 1],
    [106, 152, 92, 0],
    [152, 192, 124, 1],
    [192, 228, 142, 0],
  ];

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 4);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const p = row + 1 + x * 4;
      const border = x < 14 || x >= width - 14 || y < 14 || y >= height - 14;
      const innerBorder = x >= 18 && x < width - 18 && y >= 18 && y < height - 18
        && (x < 22 || x >= width - 22 || y < 22 || y >= height - 22);

      let r, g, b;
      if (useAqueductArt) {
        const waterBand = y >= 122 && y <= 134 && x >= 26 && x < width - 26;
        const deckBand = y >= 135 && y <= 156 && x >= 26 && x < width - 26;
        const pier = y > 156 && y < height - 26 && (((x - 26) % 52) < 16) && x >= 26 && x < width - 26;
        r = 122; g = 34; b = 36;
        if (border) { r = 201; g = 166; b = 102; }
        else if (innerBorder) { r = 216; g = 205; b = 184; }
        else if (waterBand) { r = 41; g = 168; b = 223; }
        else if (deckBand || pier) { r = 216; g = 205; b = 184; }
        else if (y > 156 && y < height - 26 && x >= 26 && x < width - 26) {
          r = 74; g = 24; b = 28;
        }
      } else {
        // Sky gradient
        const t = Math.min(1, Math.max(0, (y - 22) / 180));
        r = Math.round(sky[0] * (0.65 + 0.35 * t));
        g = Math.round(sky[1] * (0.65 + 0.35 * t));
        b = Math.round(sky[2] * (0.65 + 0.35 * t));

        if (border) {
          [r, g, b] = frame;
        } else if (innerBorder) {
          [r, g, b] = inlay;
        } else if (y >= height - 42 && x >= 22 && x < width - 22) {
          [r, g, b] = ground;
        } else if (x >= 22 && x < width - 22 && y >= 22 && y < height - 42) {
          // Sun / emblem disc
          const dx = x - 188;
          const dy = y - 64;
          if (dx * dx + dy * dy <= 18 * 18) {
            [r, g, b] = accent;
          }
          // Era skyline silhouette
          for (const [x0, x1, topY, variant] of towers) {
            if (x >= x0 && x < x1 && y >= topY) {
              const col = variant === 0 ? buildingA : buildingB;
              const isWin = ((x - x0) % 10 >= 3 && (x - x0) % 10 <= 6) && ((y - topY) % 14 >= 4 && (y - topY) % 14 <= 9);
              [r, g, b] = isWin ? inlay : col;
              break;
            }
          }
        }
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
  const cliArgs = process.argv.slice(2);
  const frameFlag = cliArgs.find(a => a.startsWith('--frame='));
  const frameStyle = cliArgs.includes('--no-frame') ? 'none' : (frameFlag ? frameFlag.slice('--frame='.length) : 'classic');
  const posArgs = cliArgs.filter(a => !a.startsWith('--'));
  const dlcDir = path.resolve(posArgs[0] ?? 'dlc/roman-times');
  const packPath = path.join(dlcDir, 'pack.json');
  const pack = JSON.parse(await readFile(packPath, 'utf8'));
  const culture = pack.cultures?.[0];
  if (culture ? !culture.id || !culture.name : !pack.extras || !pack.id || !pack.title) {
    throw new Error(`Expected pack.cultures[0] with id & name, or extras with id & title, in ${packPath}`);
  }

  const assets = await collectAssets(dlcDir);
  const validTypes = new Set(Object.values(BuildingType));
  const errors = [...validateDLCPack({ extras: pack.extras }, Object.keys(assets)), ...(culture ? validateCultureConfig(culture, validTypes, Object.keys(assets)) : [])];
  if (errors.length) {
    throw new Error(`pack.json validation failed for ${packPath}:\n  - ${errors.join('\n  - ')}`);
  }
  let rawCoverPng;
  try {
    const coverPath = path.join(dlcDir, 'cover.png');
    await stat(coverPath);
    rawCoverPng = new Uint8Array(await readFile(coverPath));
  } catch {
    rawCoverPng = makeDefaultCoverPng(culture);
  }

  const title = culture?.name ?? pack.title;
  const slug = (culture?.id ?? pack.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'dlc';
  const cartId = slug.startsWith('cityzen-') ? slug : `cityzen-culture-${slug}`;
  let coverPng = rawCoverPng;
  let frame;
  if (frameStyle !== 'none') {
    const framed = await frameCoverPng(rawCoverPng, { id: cartId, title, style: frameStyle });
    coverPng = framed.png;
    frame = framed.frame;
  }

  const common = { id: cartId, title, version: pack.version, assets, coverPng, frame };
  const cart = culture ? await exportCultureAsDLCCart({ ...common, culture, extras: pack.extras }) : await exportPackAsDLCCart({ ...common, pack });

  const outPath = path.resolve(posArgs[1] ?? path.join(dlcDir, cart.filename));
  await writeFile(outPath, cart.bytes);
  console.log(`Packed ${cart.id} -> ${path.relative(process.cwd(), outPath)} (${cart.bytes.length} bytes, ${Object.keys(assets).length} asset files, frame=${frameStyle})`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
