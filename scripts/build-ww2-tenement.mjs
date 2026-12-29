#!/usr/bin/env node
// Builds the Wartime Brick Tenement of the WW2 Times pack: npm run dlc:ww2-tenement (needs Bob, github.com/bndrwe/bob).
// Bob models it in wartime-tenement.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with a
// tiling brick picture.
import { buildFromPipe, drawBrick } from './lib/bob-building.mjs';

/** Bob's material names, by surface. `tile` is how much wall one picture covers. */
const SURFACES = {
  brick: { roughness: 0.92, metalness: 0, tile: [1.44, 1.08], draw: drawBrick },
  trim: { roughness: 0.82, metalness: 0 },
  paint: { roughness: 0.6, metalness: 0 },
  pane: { roughness: 0.2, metalness: 0.3 },
  paving: { roughness: 0.94, metalness: 0 },
  earthen: { roughness: 0.9, metalness: 0 },
  metal: { roughness: 0.6, metalness: 0.35 },
};

await buildFromPipe({ file: 'wartime-tenement', name: 'ww2-wartime-tenement', prefix: 'tenement', surfaces: SURFACES });
