#!/usr/bin/env node
// Builds the False-Front Timber House of the Wild West pack: npm run dlc:false-front-house (needs Bob, github.com/bndrwe/bob).
// Bob models it in false-front-house.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with
// tiling pictures of lapped siding, plain boards and wooden shingles drawn here.
import path from 'node:path';
import { buildFromPipe, png, random } from './lib/bob-building.mjs';

const SIZE = 256;

/** A picture near white, for the vertex colour to tint. `shade(x, y)` gives light and warmth. */
function picture(shade) {
  const pixels = new Uint8Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const [light, warm] = shade(x, y);
    pixels.set([light + warm, light, light - warm].map(v => Math.max(0, Math.min(255, Math.round(v)))), (y * SIZE + x) * 3);
  }
  return png(SIZE, pixels);
}

/** Eight boards of 32 pixels, each its own tone with grain along it and one butt joint. */
function boards(seed, edge) {
  const rand = random(seed);
  const list = Array.from({ length: 8 }, () => ({
    joint: Math.floor(rand() * SIZE), tones: [196 + rand() * 44, 196 + rand() * 44], warm: rand() * 8,
    grain: Array.from({ length: 32 }, () => (rand() - 0.5) * 22),
  }));
  return (along, across) => {
    const { joint, tones, warm, grain } = list[Math.floor(across / 32)], at = across % 32;
    const gap = Math.min(Math.abs(along - joint), SIZE - Math.abs(along - joint)) < 1;
    const light = tones[along < joint ? 0 : 1] + grain[at];
    return [light * (gap ? 0.5 : edge(at)), warm];
  };
}

/** Lapped siding: the foot of each board throws a shadow on the next. */
function drawSiding() {
  const board = boards(1875, at => at >= 29 ? 0.48 : at >= 27 ? 1.08 : at < 3 ? 0.86 : 1);
  return picture((x, y) => board(x, y));
}

/** Upright boards with open joints, for the plain walls and the boardwalk. */
function drawBoards() {
  const board = boards(1876, at => at < 2 ? 0.45 : at === 2 || at === 31 ? 0.85 : 1);
  return picture((x, y) => board(y, x));
}

/** Split shingles in eight courses that break joint, of uneven width and length. */
function drawShingle() {
  const rand = random(1877), rows = Array.from({ length: 8 }, () => {
    const cuts = [];
    for (let x = 0; x < SIZE - 12; x += 16 + Math.floor(rand() * 14)) cuts.push({ x, light: 160 + rand() * 80, warm: rand() * 10, foot: 27 + Math.floor(rand() * 4) });
    return cuts;
  });
  return picture((x, y) => {
    const course = Math.floor(y / 32), down = y % 32, along = (x + course * 11) % SIZE;
    const { x: left, light, warm, foot } = rows[course].findLast(cut => cut.x <= along);
    return [light * (down >= foot ? 0.45 : along - left < 2 ? 0.55 : down < 4 ? 0.84 : 1), warm];
  });
}

/** Bob's material names, by surface. `tile` is how much one picture covers. */
const SURFACES = {
  siding: { roughness: 0.88, metalness: 0.02, tile: [2.8, 2.4], draw: drawSiding },
  boards: { roughness: 0.92, metalness: 0.02, tile: [2.8, 4.8], draw: drawBoards },
  shingle: { roughness: 0.92, metalness: 0.02, tile: [3, 3], draw: drawShingle, topOnly: true },
  timber: { roughness: 0.9, metalness: 0.02 },
  paint: { roughness: 0.82, metalness: 0.02 },
  stone: { roughness: 0.92, metalness: 0.02 },
  ground: { roughness: 0.96, metalness: 0 },
  lit: { roughness: 0.35, metalness: 0.05, emissive: 0xff9e30, emissiveIntensity: 0.5 },
  pane: { roughness: 0.24, metalness: 0.32 },
  metal: { roughness: 0.5, metalness: 0.6 },
};

await buildFromPipe({
  file: 'false-front-house', name: 'ww-false-front-house', prefix: 'false-front', surfaces: SURFACES,
  models: path.resolve('dlc/wild-west/models'),
});
