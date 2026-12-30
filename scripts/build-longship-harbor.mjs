#!/usr/bin/env node
// Builds the Longship Harbor of the Viking Norse pack: npm run dlc:longship-harbor (needs Bob, github.com/bndrwe/bob).
// Bob models it in longship-harbor.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with tiling
// pictures of tarred boards, turf and drystone, drawn here.
import path from 'node:path';
import { buildFromPipe, png, random } from './lib/bob-building.mjs';

const SIZE = 256;

/** A tiling grey picture, near white for the vertex colour to tint. Few tones, so that it packs small. */
function picture(light) {
  const pixels = new Uint8Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    pixels.fill(Math.round(Math.max(0, Math.min(255, light(x, y))) / 8) * 8, (y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3);
  }
  return png(SIZE, pixels);
}

/** Eight upright boards, each its own tone, with long grain, a knot and an open joint. */
function drawBoards() {
  const rand = random(900), wide = SIZE / 8;
  const boards = Array.from({ length: 8 }, () => ({
    tone: 196 + rand() * 44, knot: [8 + rand() * 16, rand() * SIZE],
    grain: Array.from({ length: wide }, () => (rand() - 0.5) * 34), phase: rand() * 6.28,
  }));
  return picture((x, y) => {
    const { tone, knot, grain, phase } = boards[Math.floor(x / wide)], at = x % wide;
    if (at < 1 || at === wide - 1) return 104;
    const away = Math.hypot(at - knot[0], (y - knot[1]) / 2.2);
    if (away < 2.4) return 128;
    const bend = Math.round(1.4 * Math.sin((y / SIZE) * 2 * Math.PI + phase));
    return tone + grain[(at + bend + wide) % wide] - (away < 5 ? 22 : 0);
  });
}

/** Rough grass: short blades, light at the tip, over soft patches. */
function drawTurf() {
  const rand = random(874), light = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const a = (x / SIZE) * 2 * Math.PI, b = (y / SIZE) * 2 * Math.PI;
    light[y * SIZE + x] = 176 + 14 * Math.sin(a * 2 + Math.sin(b) * 1.5) * Math.cos(b * 2) + 9 * Math.sin(a * 3 - b * 4);
  }
  for (let i = 0; i < 2600; i++) {
    const x = rand() * SIZE, y = rand() * SIZE, long = 5 + rand() * 9, lean = (rand() - 0.5) * 0.9, tone = (rand() - 0.42) * 74;
    for (let k = 0; k < long; k++) {
      const px = Math.floor(x + lean * k + SIZE) % SIZE, py = Math.floor(y - k + SIZE) % SIZE;
      light[py * SIZE + px] = 176 + tone * (0.4 + 0.6 * k / long);
    }
  }
  return picture((x, y) => light[y * SIZE + x]);
}

/** Drystone: flat stones in uneven courses that break joint, with dark gaps and no mortar. */
function drawDrystone() {
  const rand = random(793), heights = [38, 22, 44, 26, 34, 20, 46, 26];
  let top = 0;
  const courses = heights.map(height => {
    const cuts = [Math.floor(rand() * 20)];
    while (cuts.at(-1) < SIZE - 62) cuts.push(cuts.at(-1) + 24 + Math.floor(rand() * 46));
    const course = { top, height, stones: cuts.map(x => ({ x, tone: 164 + rand() * 78, slope: (rand() - 0.5) * 9 })) };
    top += height;
    return course;
  });
  const speck = Array.from({ length: 64 * 64 }, () => (rand() - 0.5) * 24);
  return picture((x, y) => {
    const { top, height, stones } = courses.findLast(course => course.top <= y);
    const i = stones.findLastIndex(stone => stone.x <= x), stone = stones.at(i), next = stones[(i + 1) % stones.length];
    const left = (x - stone.x + SIZE) % SIZE, right = (next.x - x + SIZE) % SIZE || SIZE;
    const down = y - top + stone.slope * (left / 50 - 0.5), edge = Math.min(left, right, down, height - down);
    if (edge < 1.6) return 78;
    return stone.tone + speck[(y >> 2) * 64 + (x >> 2)] + (down < 5 ? 16 : height - down < 6 ? -26 : 0);
  });
}

/** Bob's material names, by surface. `tile` is how much one picture covers; the deck's planks are 0.4 wide, as in it. */
const SURFACES = {
  board: { roughness: 0.9, metalness: 0, tile: [3.2, 4.8], draw: drawBoards },
  turf: { roughness: 0.96, metalness: 0, tile: [2.6, 2.6], draw: drawTurf, topOnly: true },
  stone: { roughness: 0.93, metalness: 0, tile: [2.2, 2.2], draw: drawDrystone },
  timber: { roughness: 0.88, metalness: 0 },
  paint: { roughness: 0.8, metalness: 0 },
  metal: { roughness: 0.5, metalness: 0.6 },
  ember: { roughness: 0.4, metalness: 0, emissive: 0xff5a14, emissiveIntensity: 1 },
};

await buildFromPipe({
  file: 'longship-harbor', name: 'longship-harbor', prefix: 'harbor', surfaces: SURFACES,
  models: path.resolve('dlc/viking-norse/models'),
});
