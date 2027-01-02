#!/usr/bin/env node
/**
 * Builds the homes, shops and workshops of the Islamic Golden Age pack from the Bob scripts in scripts/abbasid, which
 * add to the toolkit in scripts/judea. Needs Bob 2 on the PATH.
 * node scripts/build-abbasid-zones.mjs [model ...]
 */
import { buildBobZones } from './lib/bobZones.mjs';

await buildBobZones({
  dir: 'abbasid',
  toolkits: ['judea/toolkit.pipe', 'abbasid/toolkit.pipe'],
  models: ['court-house', 'iwan-mansion', 'terrace-house', 'palm-farm', 'suq-shops', 'merchants-khan', 'paper-works', 'glass-pottery-works'],
  packs: { 'islamic-golden-age': { STONE: '#d9c8a4', STONE_DARK: '#b09a74' } },
});
