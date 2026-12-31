#!/usr/bin/env node
// Builds the False-Front Timber House of the Wild West pack: npm run dlc:false-front-house (needs Bob, github.com/bndrwe/bob).
// Bob models it in false-front-house.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with
// tiling pictures of lapped siding, plain boards and wooden shingles from lib/frontier-pictures.mjs.
import path from 'node:path';
import { buildFromPipe } from './lib/bob-building.mjs';
import { drawBoards, drawShingle, drawSiding } from './lib/frontier-pictures.mjs';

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
