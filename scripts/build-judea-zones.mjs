#!/usr/bin/env node
/**
 * Builds the homes, shops and workshops shared by the four Judea and Israel packs from the Bob scripts in scripts/judea,
 * with the walls, plaster and cloth of each pack's own period, into dlc/<pack>/models. Needs Bob 2 on the PATH.
 * node scripts/build-judea-zones.mjs [model ...]
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');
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

const source = name => readFile(path.join(ROOT, 'scripts/judea', `${name}.pipe`), 'utf8');
const only = process.argv.slice(2), models = only.length ? only : MODELS;
for (const model of models) if (!MODELS.includes(model)) throw new Error(`No such model: ${model}`);
const [toolkit, parts] = await Promise.all([source('toolkit'), source('parts')]);
const work = await mkdtemp(path.join(tmpdir(), 'judea-zones-'));
try {
  const jobs = Object.entries(FINISHES).flatMap(([pack, finish]) => models.map(model => ({ pack, finish, model })));
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, async () => {
    for (let job; (job = jobs.shift());) {
      const { pack, finish, model } = job;
      let head = toolkit;
      for (const [name, value] of Object.entries(finish)) {
        const line = new RegExp(`^${name} = \\S+(?=\\s+#@)`, 'm');
        if (!line.test(head)) throw new Error(`toolkit.pipe has no setting ${name}`);
        head = head.replace(line, `${name} = ${JSON.stringify(value)}`);
      }
      const script = path.join(work, `${pack}-${model}.pipe`);
      await writeFile(script, `${head}\n${await source(model)}\n${parts}`);
      await run('bob', ['eval', '--scene', '-q', '--out', path.join(ROOT, 'dlc', pack, 'models', `${model}.glb`), script]);
      console.log(`${pack}/${model}`);
    }
  }));
} finally {
  await rm(work, { recursive: true, force: true });
}
