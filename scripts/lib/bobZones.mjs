/** Builds zone buildings that share a Bob toolkit: toolkit script(s), then the model's own script, then the parts. */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '../..');

/**
 * Writes dlc/<pack>/models/<model>.glb for every pack and model. Needs Bob 2 on the PATH.
 * `dir` holds the models and parts.pipe, `toolkits` are paths from scripts/, and `packs` maps each pack to its values
 * for the lines marked #@ in the toolkits.
 */
export async function buildBobZones({ dir, toolkits, models, packs, only = process.argv.slice(2) }) {
  const source = file => readFile(path.join(ROOT, 'scripts', file), 'utf8');
  const wanted = only.length ? only : models;
  for (const model of wanted) if (!models.includes(model)) throw new Error(`No such model: ${model}`);
  const toolkit = (await Promise.all(toolkits.map(source))).join('\n'), parts = await source(`${dir}/parts.pipe`);
  const work = await mkdtemp(path.join(tmpdir(), 'bob-zones-'));
  try {
    const jobs = Object.entries(packs).flatMap(([pack, finish]) => wanted.map(model => ({ pack, finish, model })));
    await Promise.all(Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, async () => {
      for (let job; (job = jobs.shift());) {
        const { pack, finish, model } = job;
        let head = toolkit;
        for (const [name, value] of Object.entries(finish)) {
          const line = new RegExp(`^${name} = \\S+(?=\\s+#@)`, 'm');
          if (!line.test(head)) throw new Error(`The toolkit has no setting ${name}`);
          head = head.replace(line, `${name} = ${JSON.stringify(value)}`);
        }
        const script = path.join(work, `${pack}-${model}.pipe`);
        await writeFile(script, `${head}\n${await source(`${dir}/${model}.pipe`)}\n${parts}`);
        await run('bob', ['eval', '--scene', '-q', '--out', path.join(ROOT, 'dlc', pack, 'models', `${model}.glb`), script]);
        console.log(`${pack}/${model}`);
      }
    }));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
