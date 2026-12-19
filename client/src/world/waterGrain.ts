import * as THREE from 'three';

/*
 * The small-scale texture of water and foam, ported from WateryJS
 * (https://github.com/MaxLiebscher/WateryJS, MIT; src/microstructure.js).
 * Built once in code, it repeats seamlessly: red and green are the slopes of
 * one ripple field, blue the density of a foam film and alpha its bubbles.
 */

/** Unnormalised inverse FFT of a square, row-major complex grid, in place. */
function fftGrid(re: Float64Array, im: Float64Array, n: number): void {
  const line = (offset: number, stride: number) => {
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i >= j) continue;
      const a = offset + i * stride, b = offset + j * stride;
      [re[a], re[b]] = [re[b], re[a]];
      [im[a], im[b]] = [im[b], im[a]];
    }
    for (let half = 1; half < n; half *= 2) {
      for (let k = 0; k < half; k++) {
        const c = Math.cos((Math.PI * k) / half), s = Math.sin((Math.PI * k) / half);
        for (let i = k; i < n; i += 2 * half) {
          const a = offset + i * stride, b = a + half * stride;
          const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  };
  for (let y = 0; y < n; y++) line(y * n, 1);
  for (let x = 0; x < n; x++) line(x, n);
}

export function makeWaterGrain(seed = 6138, size = 256): Uint8Array<ArrayBuffer> {
  const count = size * size;
  const mask = size - 1;
  const out = new Uint8Array(count * 4);
  let state = (seed | 0) ^ 0x763af45d;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  };

  const real = new Float64Array(count), imag = new Float64Array(count);
  /** Random field with energy between two frequencies, falling off as f^-exponent. */
  const field = (low: number, high: number, exponent: number) => {
    for (let j = 0, k = 0; j < size; j++) {
      for (let i = 0; i < size; i++, k++) {
        const x = i < size / 2 ? i : i - size, z = j < size / 2 ? j : j - size;
        const f2 = x * x + z * z;
        const a = f2 ? Math.pow(f2, -exponent / 2) * Math.exp(-low * low / f2 - f2 / (high * high)) : 0;
        real[k] = a * (rand() + rand() - 1);
        imag[k] = a * (rand() + rand() - 1);
      }
    }
    fftGrid(real, imag, size);
  };
  const store = (k: number, value: number) => {
    out[k] = Math.max(0, Math.min(255, Math.round(127.5 + value)));
  };

  field(4.5, size * 0.155, 1.9);
  let sum = 0;
  for (let i = 0; i < count; i++) sum += (real[i] - real[(i + size) % count]) ** 2;
  const slopeGain = 23 / Math.sqrt(sum / count);
  for (let y = 0, k = 0; y < size; y++) {
    for (let x = 0; x < size; x++, k++) {
      store(4 * k, (real[y * size + ((x + 1) & mask)] - real[y * size + ((x - 1) & mask)]) * slopeGain);
      store(4 * k + 1, (real[((y + 1) & mask) * size + x] - real[((y - 1) & mask) * size + x]) * slopeGain);
    }
  }

  field(2.2, size * 0.42, 1.16);
  sum = 0;
  for (const v of real) sum += v * v;
  const gain = 42 / Math.sqrt(sum / count);
  for (let k = 0; k < count; k++) {
    store(4 * k + 2, real[k] * gain);
    out[4 * k + 3] = 190 + Math.min(42, Math.round(32 * rand()));
  }

  // Bubbles: clear centres with a bright rim, many small and a few large.
  const pore = new Float32Array(count).fill(2);
  for (let i = 0; i < count * 0.115; i++) {
    const cx = rand() * size, cz = rand() * size;
    const radius = 0.56 + 1.35 * rand() ** 3 + 6.6 * rand() ** 17;
    const limit = radius + 1;
    for (let y = Math.ceil(cz - limit); y <= cz + limit; y++) {
      for (let x = Math.ceil(cx - limit); x <= cx + limit; x++) {
        const d = (Math.hypot(x - cx, y - cz) - radius) / Math.max(0.7, 0.19 * radius);
        const k = (y & mask) * size + (x & mask);
        if (d < pore[k]) pore[k] = d;
      }
    }
  }
  for (let k = 0; k < count; k++) {
    const d = pore[k];
    const edge = 44 * Math.max(0, 1 - Math.abs(d - 0.18) * 1.25);
    out[4 * k + 3] = Math.min(255, Math.round(out[4 * k + 3] * (0.1 + 0.9 * Math.min(1, Math.max(0, d + 1))) + edge));
  }
  return out;
}

let shared: THREE.DataTexture | null = null;

/** The one grain texture, made on first use and kept for the life of the page. */
export function waterGrain(): THREE.DataTexture {
  if (shared) return shared;
  shared = new THREE.DataTexture(makeWaterGrain(), 256, 256, THREE.RGBAFormat, THREE.UnsignedByteType);
  shared.wrapS = shared.wrapT = THREE.RepeatWrapping;
  shared.generateMipmaps = true;
  shared.minFilter = THREE.LinearMipmapLinearFilter;
  shared.magFilter = THREE.LinearFilter;
  shared.anisotropy = 4;
  shared.name = 'water-grain';
  shared.needsUpdate = true;
  return shared;
}
