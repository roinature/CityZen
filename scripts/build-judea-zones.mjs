#!/usr/bin/env node
/**
 * Builds the homes, shops and workshops shared by the four Judea and Israel packs from the Bob scripts in scripts/judea,
 * with the walls, plaster and cloth of each pack's own period, into dlc/<pack>/models. Needs Bob 2 on the PATH.
 * node scripts/build-judea-zones.mjs [model ...]
 */
import { buildBobZones } from './lib/bobZones.mjs';

const MODELS = ['pillared-house', 'hill-farmstead', 'upper-room-house', 'courtyard-mansion', 'bazaar-shops', 'gate-market', 'olive-press', 'dyers-potters-yard'];
/** Values for the lines marked #@ in scripts/judea/toolkit.pipe. */
const FINISHES = {
  // Bare fieldstone, mud plaster and goat-hair cloth
  'before-the-kings': { WALL: '#b09a78', STONE: '#c4b18e', STONE_DARK: '#94805f', PLASTER: '#bd9d74', ROOF: '#a98f6a', CLOTH: '#5a473a', COVER: 0.40, POOL: 0 },
  // Better-dressed stone and paler plaster
  'kingdom-of-israel': { WALL: '#c0ab86', STONE: '#d2c19d', STONE_DARK: '#a18c69', PLASTER: '#cdb389', ROOF: '#b29a74', CLOTH: '#7d6047', COVER: 0.32, POOL: 0 },
  // Jerusalem limestone, and plaster with lime in it
  'second-temple-days': { WALL: '#d0c1a1', STONE: '#dfd2b5', STONE_DARK: '#b3a281', PLASTER: '#dccbaa', ROOF: '#bda682', CLOTH: '#c9b690', COVER: 0.18, POOL: 0 },
  // Limewashed walls, linen awnings, and a stepped pool in the large house
  'hasmonean-crossroads': { WALL: '#d9cbb0', STONE: '#cfc0a0', STONE_DARK: '#ab9a7b', PLASTER: '#e6dac1', ROOF: '#bfab88', CLOTH: '#d9ccb0', COVER: 0.08, POOL: 1 },
};

await buildBobZones({ dir: 'judea', toolkits: ['judea/toolkit.pipe'], models: MODELS, packs: FINISHES });
