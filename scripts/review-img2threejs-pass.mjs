#!/usr/bin/env node
/** Capture a generated prop from several angles and package its review evidence. */
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const [name, pass, ...flags] = process.argv.slice(2);
if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || !pass || !/^[a-z][a-z0-9-]*$/.test(pass) || flags.some(flag => flag !== '--reuse' && flag !== '--record')) {
  console.error('Usage: node scripts/review-img2threejs-pass.mjs <prop-name> <pass-id> [--reuse] [--record]');
  process.exit(2);
}
const source = join(repo, `img2threejs-${name.replaceAll('-', '')}`);
const forge = process.env.IMG2THREEJS_ROOT || join(process.env.HOME, '.codex/skills/img2threejs');
const out = join(source, 'renders');
await mkdir(out, { recursive: true });
const views = [
  ['front', 'az=0&el=4&light=reference'],
  ['orbit35', 'az=35&el=12&light=reference'],
  ['orbit-35', 'az=-50&el=12&light=reference'],
  ['stripped', 'az=0&el=4&strip=1'],
  ['neutral', 'az=0&el=4&light=neutral'],
  ['grazing', 'az=20&el=6&light=grazing'],
];
if (!flags.includes('--reuse')) {
const bundle = await build({ entryPoints: [join(source, 'harness/main.ts')], bundle: true, write: false,
  alias: { three: join(repo, 'node_modules/three') }, format: 'iife', platform: 'browser', logLevel: 'silent' });
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/harness/main.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' }).end(bundle.outputFiles[0].contents); return;
    }
    const path = resolve(source, `.${decodeURIComponent(url.pathname)}`);
    if (!path.startsWith(source + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(path);
    const type = path.endsWith('.html') ? 'text/html' : path.endsWith('.png') ? 'image/png' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type }).end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH, headless: true }
    : { channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 882 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [view, query] of views) {
    await page.goto(`http://127.0.0.1:${server.address().port}/harness/index.html?${query}`);
    await page.waitForFunction(() => window.__ready === true, undefined, { timeout: 30000 });
    await page.screenshot({ path: join(out, `${pass}-${view}.png`) });
  }
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
} else {
  for (const [view] of views) await readFile(join(out, `${pass}-${view}.png`));
}
function python(script, args, report) {
  const command = join(forge, 'forge/stage4_review', script);
  const result = spawnSync('python3', [command, ...args], { cwd: source, encoding: 'utf8' });
  if (report) return writeFile(report, result.stdout).then(() => result);
  if (result.status !== 0) throw new Error(`${script} failed: ${result.stderr || result.stdout}`);
  process.stdout.write(result.stdout);
}
const diagnostic = await python('diagnose_render.py', [
  '--reference', 'reference.jpg', '--render', `renders/${pass}-front.png`,
  '--spec', 'object-sculpt-spec.json', '--pass-id', pass,
  '--map-stripped-render', `renders/${pass}-stripped.png`, '--json',
  ...(flags.includes('--record') ? ['--in-place'] : []),
], join(out, `${pass}-tier1.json`));
const orbitDiagnostic = await python('diagnose_render_multi_angle.py', [
  '--reference', `renders/${pass}-front.png`,
  '--orbit', `renders/${pass}-orbit35.png`,
  '--orbit', `renders/${pass}-orbit-35.png`, '--json',
], join(out, `${pass}-orbit.json`));
await python('make_comparison_sheet.py', [
  '--reference', 'reference.jpg', '--render', `renders/${pass}-front.png`,
  '--out', `renders/${pass}-cmp.png`, '--json',
]);
console.log(`Review evidence: ${out}/${pass}-*.png, ${pass}-tier1.json and ${pass}-orbit.json`);
if (diagnostic.status !== 0) {
  const report = JSON.parse(await readFile(join(out, `${pass}-tier1.json`), 'utf8'));
  throw new Error(`Tier 1 failed:\n${report.failures?.join('\n') || diagnostic.stderr}`);
}
if (orbitDiagnostic.status !== 0) throw new Error(`Orbit check failed: ${orbitDiagnostic.stderr || orbitDiagnostic.stdout}`);
