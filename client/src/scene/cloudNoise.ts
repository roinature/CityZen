import * as THREE from 'three';

/**
 * Tileable 3D noise volumes for the volumetric cloud raymarcher, baked once on the CPU so the
 * shader does texture lookups instead of evaluating FBM per sample (the "3D noise texture"
 * approach from the procedural-clouds technique, done on the CPU because the renderer is WebGL2).
 *
 *  - shape (64³): Perlin-Worley — billowy cumulus mass. Normalised to 0..1 across the volume so
 *    a coverage threshold maps predictably onto how much sky is covered.
 *  - detail (32³): inverted Worley FBM — carves wispy, cauliflower edges into the shape.
 */

const SHAPE_SIZE = 64;
const DETAIL_SIZE = 32;

function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f) ^ Math.imul(seed, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const wrap = (i: number, period: number) => ((i % period) + period) % period;
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

const GRADS = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

/** Gradient (Perlin) noise that tiles with integer `period`; roughly -1..1. */
function perlin(x: number, y: number, z: number, period: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  let result = 0;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
    const g = GRADS[Math.floor(hash(wrap(ix + dx, period), wrap(iy + dy, period), wrap(iz + dz, period), seed) * 12)];
    const dot = g[0] * (fx - dx) + g[1] * (fy - dy) + g[2] * (fz - dz);
    result += dot * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return result;
}

/** Inverted cellular (Worley) noise that tiles with `period` cells: 1 at feature points, 0 between. */
function worley(x: number, y: number, z: number, period: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let minSq = 9;
  for (let oz = -1; oz <= 1; oz++) {
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = wrap(ix + ox, period), cy = wrap(iy + oy, period), cz = wrap(iz + oz, period);
        const px = ix + ox + hash(cx, cy, cz, seed) - x;
        const py = iy + oy + hash(cx, cy, cz, seed + 1) - y;
        const pz = iz + oz + hash(cx, cy, cz, seed + 2) - z;
        const d = px * px + py * py + pz * pz;
        if (d < minSq) minSq = d;
      }
    }
  }
  return 1 - Math.min(1, Math.sqrt(minSq));
}

function worleyFbm(x: number, y: number, z: number, freq: number, seed: number): number {
  return worley(x * freq, y * freq, z * freq, freq, seed) * 0.625
    + worley(x * freq * 2, y * freq * 2, z * freq * 2, freq * 2, seed + 7) * 0.25
    + worley(x * freq * 4, y * freq * 4, z * freq * 4, freq * 4, seed + 13) * 0.125;
}

function normalise(data: Float32Array): Uint8Array {
  let lo = Infinity, hi = -Infinity;
  for (const v of data) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const out = new Uint8Array(data.length);
  const span = hi - lo || 1;
  for (let i = 0; i < data.length; i++) out[i] = Math.round(((data[i] - lo) / span) * 255);
  return out;
}

function makeTexture(data: Uint8Array, size: number): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function bakeShape(size: number): Uint8Array {
  const raw = new Float32Array(size * size * size);
  const baseFreq = 4;
  let i = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++, i++) {
        const nx = x / size, ny = y / size, nz = z / size;
        // Perlin FBM, 4 octaves, tiling on the unit cube
        let p = 0, amp = 1, freq = baseFreq, norm = 0;
        for (let o = 0; o < 4; o++) {
          p += perlin(nx * freq, ny * freq, nz * freq, freq, 101 + o) * amp;
          norm += amp; amp *= 0.5; freq *= 2;
        }
        p = THREE.MathUtils.clamp((p / norm) * 0.9 + 0.5, 0, 1);
        const w = worleyFbm(nx, ny, nz, baseFreq, 211);
        // Perlin-Worley: billowy Worley cells, connected and varied by Perlin
        raw[i] = (p - (w - 1)) / (2 - w) * 0.5 + w * 0.5;
      }
    }
  }
  return normalise(raw);
}

function bakeDetail(size: number): Uint8Array {
  const raw = new Float32Array(size * size * size);
  let i = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++, i++) {
        raw[i] = worleyFbm(x / size, y / size, z / size, 3, 307);
      }
    }
  }
  return normalise(raw);
}

let cached: { shape: THREE.Data3DTexture; detail: THREE.Data3DTexture } | null = null;

/** Shared, lazily baked noise volumes (~100 ms once per session). */
export function getCloudNoise(): { shape: THREE.Data3DTexture; detail: THREE.Data3DTexture } {
  if (!cached) {
    cached = {
      shape: makeTexture(bakeShape(SHAPE_SIZE), SHAPE_SIZE),
      detail: makeTexture(bakeDetail(DETAIL_SIZE), DETAIL_SIZE),
    };
  }
  return cached;
}
