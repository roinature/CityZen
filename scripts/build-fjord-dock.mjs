#!/usr/bin/env node
// Builds the Fjord Timber Pier of the Viking Norse Coast pack: npm run dlc:fjord-dock (needs Bob, github.com/bndrwe/bob).
// Bob models it in fjord-dock.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with tiling
// pictures of planks, upright boards and turf, drawn here.
import path from 'node:path';
import { buildFromPipe, png, random } from './lib/bob-building.mjs';

const SIZE = 256;

/** A tiling grey picture, near white for the vertex colour to tint. Few tones, so that it packs small. */
function picture(light) {
  const pixels = new Uint8Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    pixels.fill(Math.round(Math.max(0, Math.min(255, light(x, y))) / 10) * 10, (y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3);
  }
  return png(SIZE, pixels);
}

/** Weathered grain along the picture's width, with splits where the wood has dried. */
function grain(seed, splits) {
  const rand = random(seed);
  const rows = Array.from({ length: SIZE }, () => 208 + rand() * 42);
  const waves = [1, 2, 3].map(n => [n, rand() * 6.28, 2.4 / n]);
  const checks = Array.from({ length: splits }, () => [rand() * SIZE, rand() * SIZE, 30 + rand() * 80]);
  return (x, y) => {
    const bend = waves.reduce((sum, [n, phase, tall]) => sum + tall * Math.sin((x / SIZE) * n * 2 * Math.PI + phase), 0);
    const row = (Math.round(y + bend) + SIZE) % SIZE;
    for (const [cx, cy, long] of checks) {
      const along = (x - cx + SIZE) % SIZE;
      if (along < long && Math.abs(row - cy) < 1.3 * Math.sin((along / long) * Math.PI)) return 125;
    }
    return rows[row >> 1 << 1];
  };
}

const drawDeck = () => picture(grain(900, 14));

/** Eight upright boards to a picture, each of its own tone, with a dark joint between. */
function drawBoards() {
  const wood = grain(793, 10), rand = random(845), wide = SIZE / 8;
  const tones = Array.from({ length: 8 }, () => 0.82 + rand() * 0.2);
  return picture((x, y) => x % wide < 2 ? 85 : wood(y, x) * tones[Math.floor(x / wide)]);
}

/** Turf: soft patches of longer and shorter grass, with short blades over them. */
function drawTurf() {
  const rand = random(1000), turn = 2 * Math.PI / SIZE;
  const waves = Array.from({ length: 7 }, () => [Math.ceil(rand() * 4), Math.ceil(rand() * 4) * (rand() < 0.5 ? -1 : 1), rand() * 6.28]);
  const blades = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < 2600; i++) {
    const x = Math.floor(rand() * SIZE), y = Math.floor(rand() * SIZE), long = 4 + rand() * 7, light = rand() < 0.5 ? -38 : 26;
    for (let k = 0; k < long; k++) blades[(y + k) % SIZE * SIZE + x] = light;
  }
  return picture((x, y) => 206 + waves.reduce((sum, [a, b, phase]) => sum + 6 * Math.sin((a * x + b * y) * turn + phase), 0) + blades[y * SIZE + x]);
}

/** Bob's material names, by surface. `tile` is how much one picture covers. */
const SURFACES = {
  deck: { roughness: 0.92, metalness: 0, tile: [3, 1.5], draw: drawDeck },
  timber: { roughness: 0.9, metalness: 0 },
  board: { roughness: 0.9, metalness: 0, tile: [1.76, 3.2], draw: drawBoards },
  turf: { roughness: 0.96, metalness: 0, tile: [2.4, 2.4], draw: drawTurf },
  rope: { roughness: 0.95, metalness: 0 },
  fish: { roughness: 0.75, metalness: 0 },
  paint: { roughness: 0.75, metalness: 0 },
  iron: { roughness: 0.5, metalness: 0.6 },
};

await buildFromPipe({
  file: 'fjord-dock', name: 'fjord-dock', prefix: 'dock', surfaces: SURFACES,
  models: path.resolve('dlc/viking-norse/models'),
});
