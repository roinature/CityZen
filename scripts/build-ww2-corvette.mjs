#!/usr/bin/env node
// Builds the Naval Patrol Corvette of the WW2 Times pack: npm run dlc:ww2-corvette (needs Bob, github.com/bndrwe/bob).
// Bob models it in patrol-corvette.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it. The boat
// has no pictures, so three meshes, one a surface, are all its draw calls.
import { buildFromPipe } from './lib/bob-building.mjs';

await buildFromPipe({
  file: 'patrol-corvette', name: 'ww2-patrol-corvette', prefix: 'corvette',
  surfaces: {
    paint: { roughness: 0.68, metalness: 0.2 },
    metal: { roughness: 0.5, metalness: 0.55 },
    glass: { roughness: 0.22, metalness: 0.35 },
  },
});
