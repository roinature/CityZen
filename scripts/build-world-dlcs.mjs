#!/usr/bin/env node
/**
 * Builds the models and pack.json of the DLCs whose source is in scripts/eras.
 *
 * Usage: npm run dlc:world-build                          (all of them)
 *        npm run dlc:world-build -- ming-china            (one of them)
 *        npm run dlc:world-build -- ming-china treasure-ship   (one model, leaving the rest alone)
 */
import { existsSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { THREE, exportGLB, optimise } from './lib/eraModelKit.mjs';
import { cultureOf, modelsOf } from './lib/eraPack.mjs';

const ERAS = ['ming-china', 'ancient-india', 'maya-aztec-inca', 'imperial-ethiopia'];
const [only, ...picked] = process.argv.slice(2);
if (only && !ERAS.includes(only)) throw new Error(`Unknown era "${only}". Known: ${ERAS.join(', ')}`);

for (const id of only ? [only] : ERAS) {
  const { default: era } = await import(`./eras/${id}.mjs`);
  const out = path.resolve('dlc', id, 'models'), lengths = {}, rows = [], models = modelsOf(era);
  if (new Set(models.map(([name]) => name)).size !== models.length) throw new Error(`${id} uses a model name twice`);
  for (const [name, build] of models) {
    if (!build) {
      if (!existsSync(path.join(out, `${name}.glb`))) throw new Error(`${name} is a supplied model: import it with scripts/import-tripo-cars.mjs`);
      continue;
    }
    const model = optimise(build(name)), size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    lengths[name] = Math.round(size.x * 10) / 10;
    if (picked.length && !picked.includes(name)) continue;
    let triangles = 0;
    model.traverse(o => { if (o.isMesh) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
    await exportGLB(model, path.join(out, `${name}.glb`));
    rows.push(`${name.padEnd(28)} ${size.toArray().map(n => n.toFixed(1)).join(' × ').padEnd(20)} ${triangles} triangles`);
  }
  if (!picked.length) {
    const wanted = new Set(models.map(([name]) => `${name}.glb`));
    for (const file of await readdir(out)) if (!wanted.has(file)) await rm(path.join(out, file));
  }
  await writeFile(path.resolve('dlc', id, 'pack.json'), `${JSON.stringify({ ...(era.version && { version: era.version }), ...(era.extras && { extras: era.extras }), cultures: [cultureOf(era, lengths)] }, null, 2)}\n`);
  console.log(`${id}: ${models.length} models\n  ${rows.join('\n  ')}`);
}
