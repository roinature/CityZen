#!/usr/bin/env node
// Builds the Capsule Stack Hab of the Cyberpunk 2099 pack: npm run dlc:cyberpunk-capsule (needs Bob, github.com/bndrwe/bob).
// Bob models it in capsule-stack.pipe, beside the GLB; lib/bob-building.mjs makes the game's GLB of it.
import path from 'node:path';
import { buildFromPipe } from './lib/bob-building.mjs';

const glow = (emissive, emissiveIntensity) => ({ roughness: 0.3, metalness: 0.1, emissive, emissiveIntensity });

/** Bob's material names, by surface. */
const SURFACES = {
  paving: { roughness: 0.88, metalness: 0.08 },
  hull: { roughness: 0.55, metalness: 0.25 },
  dark: { roughness: 0.46, metalness: 0.25 },
  trim: { roughness: 0.3, metalness: 0.8 },
  pane: { roughness: 0.14, metalness: 0.4 },
  cyan: glow(0x19e6ff, 0.62),
  magenta: glow(0xff2bd6, 0.7),
  red: glow(0xff3048, 1.9),
};

await buildFromPipe({
  file: 'capsule-stack', name: 'capsule-stack', prefix: 'capsule', surfaces: SURFACES,
  models: path.resolve('dlc/cyberpunk-2099/models'),
});
