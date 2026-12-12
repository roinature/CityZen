// Export the curated Flora set from a ProcThreeTree (TreeGen) checkout into CityZen.
//
//   npm run models:flora                       # every plant in scripts/flora/plants.json
//   npm run models:flora -- --only ginkgo,rosemary
//
// TREEGEN_DIR points at the ProcThreeTree checkout (default ~/ProcThreeTree); CHROME at a Chrome or
// Chromium binary. TreeGen builds its meshes and textures with WebGL, so each plant is generated in
// headless Chrome (SwiftShader), reduced to its role's triangle budget with TreeGen's own mesh LODs,
// and exported with its GLB exporter. Writes client/public/models/flora/<id>.glb and
// client/src/world/floraManifest.json. `styles` in plants.json lists the city styles a plant belongs to (empty: all).
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('..', import.meta.url).pathname;
const treegen = resolve(process.env.TREEGEN_DIR ?? join(homedir(), 'ProcThreeTree'));
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const outDir = join(root, 'client/public/models/flora');
const manifestFile = join(root, 'client/src/world/floraManifest.json');
if (!existsSync(join(treegen, 'src/index.js'))) throw new Error(`No TreeGen checkout at ${treegen}; set TREEGEN_DIR`);

const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? new Set(process.argv[onlyArg + 1].split(',')) : null;
const curated = JSON.parse(readFileSync(join(root, 'scripts/flora/plants.json'), 'utf8'));
const plants = curated.filter(p => !only || only.has(p.id));
if (!plants.length) throw new Error('No plants selected');

// Botanical metadata straight from TreeGen's catalogue (it imports cleanly in Node).
const { assetCatalog } = await import(pathToFileURL(join(treegen, 'src/index.js')).href);
const treegenVersion = JSON.parse(readFileSync(join(treegen, 'package.json'), 'utf8')).version;
for (const plant of plants) {
  if (!assetCatalog.some(s => s.name === plant.species)) throw new Error(`TreeGen has no "${plant.species}"`);
}

const bundle = await build({
  stdin: { contents: readFileSync(join(root, 'scripts/flora/fixture.js'), 'utf8'), resolveDir: treegen, sourcefile: 'flora-fixture.js' },
  bundle: true, write: false, format: 'esm', define: { 'process.env.THUMBS': '""' },
});

mkdirSync(outDir, { recursive: true });
const meta = new Map(), errors = new Map();
let finish;
const finished = new Promise(r => (finish = r));

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const [, kind, id] = req.url.split('/');
  if (req.method === 'GET' && req.url === '/plants.json') {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify(plants));
  }
  if (req.url === '/fixture.js') {
    res.setHeader('Content-Type', 'application/javascript');
    return res.end(bundle.outputFiles[0].text);
  }
  if (req.method === 'POST' && kind === 'glb') {
    writeFileSync(join(outDir, `${id}.glb`), body);
  } else if (req.method === 'POST' && kind === 'meta') {
    const m = JSON.parse(body.toString());
    meta.set(id, m);
    console.log(`${id.padEnd(26)} ${String(m.triangles).padStart(6)} tris  (from ${m.sourceTriangles})  ${m.height} m${m.overBudget ? '  (over budget: coarsest TreeGen level)' : ''}`);
  } else if (req.method === 'POST' && kind === 'error') {
    errors.set(id, body.toString());
    console.error(`${id}: FAILED\n${body}`);
  } else if (req.method === 'POST' && kind === 'result') {
    finish(body.toString());
  } else if (req.method === 'GET') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(`<!doctype html><meta charset="utf-8"><script>
      const fail = e => fetch('/result', { method: 'POST', body: 'FAIL ' + e });
      onerror = (msg, url, line, col, error) => fail(msg + ' ' + error?.stack);
      onunhandledrejection = e => fail(e.reason?.stack || e.reason);
    </script><script type="module" src="/fixture.js"></script>`);
  }
  res.end('ok');
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const profile = mkdtempSync(join(tmpdir(), 'flora-chrome-'));
const browser = spawn(chrome, [
  '--headless', '--window-size=800,600', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader', '--no-first-run', `--user-data-dir=${profile}`,
  `http://127.0.0.1:${server.address().port}`,
], { stdio: ['ignore', 'ignore', 'pipe'] });
let stderr = '';
browser.stderr.on('data', s => (stderr = (stderr + s).slice(-2000)));
browser.on('exit', () => finish('FAIL browser exited\n' + stderr));
const timer = setTimeout(() => finish('FAIL timed out'), 60 * 60 * 1000);

const result = await finished;
clearTimeout(timer);
browser.kill();
server.close();
server.closeAllConnections();
rmSync(profile, { recursive: true, force: true, maxRetries: 4 });
if (!result.startsWith('PASS')) {
  console.error(result);
  process.exit(1);
}

// Merge into the manifest so a partial (--only) export keeps the other plants.
const previous = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')).plants : [];
const byId = new Map(previous.map(p => [p.id, p]));
for (const plant of plants) {
  const m = meta.get(plant.id);
  if (!m) continue;
  const entry = assetCatalog.find(s => s.name === plant.species);
  byId.set(plant.id, {
    id: plant.id, name: plant.species, botanicalName: entry.botanicalName, role: plant.role,
    kind: entry.kind, styles: plant.styles ?? [], file: `models/flora/${plant.id}.glb`, seed: plant.seed,
    height: m.height, width: m.width, triangles: m.triangles,
    traits: entry.traits ?? [], regions: entry.regions ?? [],
  });
}
const order = curated.map(p => p.id);
const manifest = {
  source: `ProcThreeTree (TreeGen) ${treegenVersion}, MIT licence`,
  plants: [...byId.values()].filter(p => order.includes(p.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
};
writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
console.log(`\n${meta.size} exported, ${errors.size} failed → ${manifestFile}`);
if (errors.size) process.exit(1);
