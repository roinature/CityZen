#!/usr/bin/env node
// Builds the Wild West pack's bunkhouse, ranch house, general store, saloon hotel, blacksmith and sawmill,
// and its railroad: the depot, freight yard, roundhouse and trains.
// npm run dlc:wild-west-zones [-- <file> ...] (needs Bob, github.com/bndrwe/bob).
// Bob models each in its .pipe file, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with the tiling
// pictures of lib/frontier-pictures.mjs. The cabin and the false-front house have scripts of their own.
import path from 'node:path';
import { buildFromPipe, drawBrick } from './lib/bob-building.mjs';
import { drawAdobe, drawBoards, drawShingle, drawSiding, drawTile, drawTin } from './lib/frontier-pictures.mjs';

/** Bob's material names, by surface. `tile` is how much one picture covers. */
const SURFACES = {
  siding: { roughness: 0.88, metalness: 0.02, tile: [2.8, 2.4], draw: drawSiding },
  boards: { roughness: 0.92, metalness: 0.02, tile: [2.8, 4.8], draw: drawBoards },
  shingle: { roughness: 0.92, metalness: 0.02, tile: [3, 3], draw: drawShingle, topOnly: true },
  tin: { roughness: 0.62, metalness: 0.3, tile: [3.6, 3.6], draw: drawTin, topOnly: true },
  tile: { roughness: 0.9, metalness: 0, tile: [2.8, 2.6], draw: drawTile, topOnly: true },
  adobe: { roughness: 0.95, metalness: 0, tile: [5, 5], draw: drawAdobe },
  brick: { roughness: 0.92, metalness: 0, tile: [1.9, 1.9], draw: drawBrick },
  timber: { roughness: 0.9, metalness: 0.02 },
  paint: { roughness: 0.82, metalness: 0.02 },
  stone: { roughness: 0.92, metalness: 0.02 },
  ground: { roughness: 0.96, metalness: 0 },
  lit: { roughness: 0.35, metalness: 0.05, emissive: 0xff9e30, emissiveIntensity: 0.5 },
  lamp: { roughness: 0.3, metalness: 0.05, emissive: 0xfff3c4, emissiveIntensity: 0.4 },
  pane: { roughness: 0.24, metalness: 0.32 },
  metal: { roughness: 0.5, metalness: 0.6 },
  // Beyond a railway line and over it: apart from the rest, so that no mesh has parts on both sides (see steam-roundhouse.pipe).
  pole: { roughness: 0.9, metalness: 0.02 },
  truss: { roughness: 0.9, metalness: 0.02 },
  leaf: { roughness: 0.9, metalness: 0 },
};

/** The surfaces of each building; every one is a draw call. */
const BUILDINGS = {
  'frontier-bunkhouse': 'siding boards shingle brick timber paint ground lit pane metal',
  'rancher-house': 'adobe tile boards timber paint stone ground lit pane metal leaf',
  'frontier-general-store': 'siding boards shingle timber paint ground lit pane metal',
  'frontier-saloon-hotel': 'siding boards tin brick timber paint ground lit pane metal',
  'frontier-blacksmith': 'boards shingle brick timber paint ground lit pane metal',
  'frontier-sawmill': 'boards tin brick timber paint ground lit metal',
  'frontier-train-station': 'siding boards shingle brick timber paint ground lit pane metal pole',
  'frontier-freight-yard': 'boards tin timber paint ground lit pane metal pole',
  'steam-roundhouse': 'boards tin brick timber paint stone ground lit pane metal pole truss',
  'frontier-locomotive': 'paint metal lit lamp',
  'frontier-tender': 'paint metal lamp',
  'frontier-coach': 'paint metal lit lamp',
  'frontier-boxcar': 'boards paint metal',
  'frontier-caboose': 'boards paint metal lit lamp',
};

/** The parts that keep the faces out of sight, to shade the open insides. */
const WHOLE = { 'frontier-blacksmith': ['barn', 'lining', 'lean_lining'], 'frontier-sawmill': ['lining'], 'steam-roundhouse': ['lining'] };

const wanted = process.argv.slice(2);
for (const file of wanted.length ? wanted : Object.keys(BUILDINGS)) {
  if (!BUILDINGS[file]) throw new Error(`Unknown building "${file}": one of ${Object.keys(BUILDINGS).join(', ')}`);
  await buildFromPipe({
    file, name: file, prefix: file, models: path.resolve('dlc/wild-west/models'), whole: WHOLE[file],
    surfaces: Object.fromEntries(BUILDINGS[file].split(' ').map(surface => [surface, SURFACES[surface]])),
  });
}
