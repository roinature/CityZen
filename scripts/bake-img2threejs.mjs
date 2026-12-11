#!/usr/bin/env node
/** Bake a trimmed img2threejs factory through its browser exporter into a GLB. */
import { createServer } from 'node:http';
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const name = args.find(arg => !arg.startsWith('--'));
const check = args.includes('--check');
if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || args.some(arg => arg.startsWith('--') && arg !== '--check')) {
  console.error('Usage: node scripts/bake-img2threejs.mjs <prop-name> [--check]');
  process.exit(2);
}
const source = join(repo, `img2threejs-${name.replaceAll('-', '')}`);
const output = join(repo, 'client/public/models', name, `${name}.glb`);
const bundle = await build({
  entryPoints: [join(source, 'harness/export.ts')], bundle: true, write: false,
  alias: { three: join(repo, 'node_modules/three') },
  format: 'iife', platform: 'browser', logLevel: 'silent',
});
const js = bundle.outputFiles[0].contents;
const saved = new Map();
const mime = { '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'POST' && url.pathname === '/save') {
      const file = url.searchParams.get('name');
      if (file !== `${name}.glb` && file !== 'bake.json') throw new Error('Unexpected export filename');
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) throw new Error('Export exceeds 32 MB');
        chunks.push(chunk);
      }
      saved.set(file, Buffer.concat(chunks));
      res.writeHead(200).end('ok');
      return;
    }
    if (req.method !== 'GET') { res.writeHead(405).end(); return; }
    if (url.pathname === '/harness/export.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' }).end(js);
      return;
    }
    const path = resolve(source, `.${decodeURIComponent(url.pathname)}`);
    if (!path.startsWith(source + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(path);
    const extension = path.slice(path.lastIndexOf('.'));
    res.writeHead(200, { 'Content-Type': mime[extension] ?? 'application/octet-stream' }).end(data);
  } catch (error) {
    res.writeHead(404).end(String(error));
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH, headless: true }
    : { channel: 'chrome', headless: true });
  const page = await browser.newPage();
  const errors = [];
  const missingMaps = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() < 400) return;
    // The generated factory probes PBR maps that the trimmed bake intentionally omits.
    // The exporter separately waits for the glass albedo maps it actually embeds.
    if (/\/(?:[\w-]+)_(?:albedo|roughness|height|normal|ao)\.png$/.test(new URL(response.url()).pathname)) {
      missingMaps.push(response.url());
    } else errors.push(`${response.status()} ${response.url()}`);
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/harness/export.html`);
  await page.waitForFunction(() => window.__done, undefined, { timeout: 45000 });
  const result = await page.evaluate(() => window.__done);
  if (result.error || errors.length) throw new Error([result.error, ...errors].filter(Boolean).join('\n'));
  const glb = saved.get(`${name}.glb`);
  const report = saved.get('bake.json');
  if (!glb || !report || glb.length < 20) throw new Error('Exporter did not upload both artifacts');
  const meta = JSON.parse(report.toString());
  if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 2 || glb.readUInt32LE(8) !== glb.length) {
    throw new Error('Exporter produced an invalid GLB header');
  }
  if (meta.bytes !== glb.length || meta.triangles <= 0 || meta.nodes <= 1) throw new Error('Invalid bake measurements');
  const digest = data => createHash('sha256').update(data).digest('hex');
  let existing = null;
  try { existing = await readFile(output); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (check) {
    if (!existing || !glb.equals(existing)) throw new Error(`GLB differs from ${output} (baked sha256 ${digest(glb)})`);
  } else if (!existing || !glb.equals(existing)) {
    const temp = `${output}.tmp-${process.pid}`;
    try { await writeFile(temp, glb); await rename(temp, output); }
    finally { await unlink(temp).catch(() => {}); }
  }
  console.log(JSON.stringify({ prop: name, bytes: glb.length, triangles: meta.triangles, nodes: meta.nodes, sha256: digest(glb), matchesShipped: !!existing && glb.equals(existing), omittedOptionalMaps: missingMaps.length }, null, 2));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
