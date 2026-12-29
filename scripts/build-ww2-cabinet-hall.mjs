#!/usr/bin/env node
// Builds the War Cabinet Hall of the WW2 Times pack: npm run dlc:ww2-cabinet-hall (needs Bob, github.com/bndrwe/bob).
// Bob models it in war-cabinet-hall.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with tiling
// stone and slate pictures.
import { buildFromPipe, drawSlate, png, random } from './lib/bob-building.mjs';

/** Bob's material names, by surface. `tile` is how much wall one picture covers. */
const SURFACES = {
  ashlar: { roughness: 0.88, metalness: 0, tile: [2.4, 1.44], draw: drawAshlar },
  slate: { roughness: 0.72, metalness: 0.04, tile: [1.8, 1.92], draw: drawSlate },
  trim: { roughness: 0.82, metalness: 0 },
  paint: { roughness: 0.6, metalness: 0 },
  pane: { roughness: 0.2, metalness: 0.3 },
  paving: { roughness: 0.94, metalness: 0 },
  hessian: { roughness: 0.96, metalness: 0 },
  metal: { roughness: 0.6, metalness: 0.35 },
};

/** Dressed stone: two courses of long blocks breaking joint. Near white, for the vertex colour to tint. */
function drawAshlar() {
  const size = 384, rand = random(1941), pixels = new Uint8Array(size * size * 3);
  const tones = Array.from({ length: 2 * 2 }, () => 232 + rand() * 20);
  const grain = Array.from({ length: 48 * 48 }, () => rand() * 14 - 7);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const course = Math.floor(y / 192), along = (x + course * 96) % size;
    const block = Math.floor(along / 192), left = along % 192, down = y % 192;
    const light = left < 2 || down < 3 ? 176 : down >= 188 ? 208 : tones[course * 2 + block] + grain[(y >> 3) * 48 + (x >> 3)];
    pixels.set([light, light, light - 4].map(v => Math.max(0, Math.min(255, v))), (y * size + x) * 3);
  }
  return png(size, pixels);
}

await buildFromPipe({ file: 'war-cabinet-hall', name: 'ww2-war-cabinet-hall', prefix: 'cabinet', surfaces: SURFACES });
