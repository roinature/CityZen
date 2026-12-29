#!/usr/bin/env node
// Builds the 1940s Brick Terrace Row of the WW2 Times pack: npm run dlc:ww2-terrace (needs Bob, github.com/bndrwe/bob).
// Bob models it in brick-terrace.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it, with tiling
// brick and slate pictures.
import { buildFromPipe, drawBrick, drawSlate } from './lib/bob-building.mjs';

/** Bob's material names, by surface. `tile` is how much wall one picture covers. */
const SURFACES = {
  brick: { roughness: 0.92, metalness: 0, tile: [1.44, 1.08], draw: drawBrick },
  slate: { roughness: 0.72, metalness: 0.04, tile: [1.8, 1.92], draw: drawSlate },
  trim: { roughness: 0.82, metalness: 0 },
  paint: { roughness: 0.6, metalness: 0 },
  pane: { roughness: 0.2, metalness: 0.3 },
  paving: { roughness: 0.94, metalness: 0 },
  garden: { roughness: 0.96, metalness: 0 },
  earthen: { roughness: 0.9, metalness: 0 },
  metal: { roughness: 0.6, metalness: 0.35 },
};
await buildFromPipe({ file: 'brick-terrace', name: 'ww2-brick-terrace', prefix: 'terrace', surfaces: SURFACES });
