#!/usr/bin/env node
// Builds the Homestead Log Cabin of the Wild West pack: npm run dlc:wild-west-cabin (needs Bob, github.com/bndrwe/bob).
// Bob models it in homestead-cabin.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with tiling
// pictures of bark, split shakes and fieldstone, drawn here.
import path from 'node:path';
import { buildFromPipe, png, random } from './lib/bob-building.mjs';

/** A tiling grey picture, near white for the vertex colour to tint. Few tones, so that it packs small. */
function picture(size, light) {
  const pixels = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    pixels.fill(Math.round(Math.max(0, Math.min(255, light(x, y))) / 10) * 10, (y * size + x) * 3, (y * size + x) * 3 + 3);
  }
  return png(size, pixels);
}

/** Peeled logs: long streaks of grain, with checks where the wood has dried and split. */
function drawBark() {
  const size = 256, rand = random(1862);
  const rows = Array.from({ length: size }, () => 214 + rand() * 34);
  const waves = [1, 2, 3].map(n => [n, rand() * 6.28, 2.6 / n]);
  const checks = Array.from({ length: 16 }, () => [rand() * size, rand() * size, 40 + rand() * 90]);
  return picture(size, (x, y) => {
    const bend = waves.reduce((sum, [n, phase, tall]) => sum + tall * Math.sin((x / size) * n * 2 * Math.PI + phase), 0);
    const row = (Math.round(y + bend) + size) % size;
    for (const [cx, cy, long] of checks) {
      const along = (x - cx + size) % size;
      if (along < long && Math.abs(row - cy) < 1.3 * Math.sin((along / long) * Math.PI)) return 120;
    }
    return rows[row >> 1 << 1];
  });
}

/** Split shakes of uneven width, one course to a picture's quarter, each with fine upright grain. */
function drawShakes() {
  const size = 256, rand = random(1870), courses = 4, tall = size / courses;
  const lines = Array.from({ length: courses }, () => {
    const edges = [Math.floor(rand() * 14)];
    while (edges.at(-1) < size - 44) edges.push(edges.at(-1) + 20 + Math.floor(rand() * 22));
    return edges.map(edge => [edge, 178 + rand() * 70, rand() * 9]);
  });
  const grain = Array.from({ length: size }, () => rand() * 26);
  return picture(size, (x, y) => {
    const line = lines[Math.floor(y / tall)], down = y % tall;
    const [edge, tone, short] = line.findLast(([left]) => left <= x) ?? line.at(-1);
    if (x === edge || x === edge + 1) return 92;
    if (down > tall - 3 - short) return 105;
    return tone - grain[x] + (down < 8 ? -18 : 0);
  });
}

/** Rubble in mortar: cells round scattered points, pale along their borders. */
function drawFieldstone() {
  const size = 256, rand = random(1849), n = 7, cell = size / n;
  const stones = Array.from({ length: n * n }, (_, i) => [(i % n + 0.15 + rand() * 0.7) * cell, (Math.floor(i / n) + 0.2 + rand() * 0.6) * cell, 165 + rand() * 80]);
  const wrap = d => Math.min(Math.abs(d), size - Math.abs(d));
  return picture(size, (x, y) => {
    let first = Infinity, second = Infinity, tone = 0;
    for (const [sx, sy, light] of stones) {
      const far = Math.hypot(wrap(x - sx) * 0.8, wrap(y - sy) * 1.25);
      if (far < first) { second = first; first = far; tone = light; } else if (far < second) second = far;
    }
    const border = second - first;
    return border < 3 ? 128 : border < 6 ? tone * 0.86 : tone;
  });
}

/** Bob's material names, by surface. `tile` is how much one picture covers. */
const SURFACES = {
  ground: { roughness: 0.96, metalness: 0 },
  log: { roughness: 0.9, metalness: 0, tile: [2.6, 1.3], draw: drawBark },
  daub: { roughness: 0.95, metalness: 0 },
  plank: { roughness: 0.88, metalness: 0 },
  timber: { roughness: 0.88, metalness: 0 },
  shake: { roughness: 0.92, metalness: 0, tile: [2.9, 3.1], draw: drawShakes, topOnly: true },
  stone: { roughness: 0.92, metalness: 0, tile: [2.4, 2.4], draw: drawFieldstone },
  iron: { roughness: 0.52, metalness: 0.6 },
  glow: { roughness: 0.35, metalness: 0.05, emissive: 0xff9e30, emissiveIntensity: 0.95 },
  leaf: { roughness: 0.9, metalness: 0 },
};

await buildFromPipe({
  file: 'homestead-cabin', name: 'ww-homestead-cabin', prefix: 'cabin', surfaces: SURFACES,
  models: path.resolve('dlc/wild-west/models'),
});
