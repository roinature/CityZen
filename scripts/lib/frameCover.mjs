/**
 * Renders the authentic pngcart cartridge shell frame around a cover PNG
 * by executing CityZen's own client/src/cart/frame.ts (drawFrame) in headless Chrome.
 */
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

let bundledFrameJs;
async function getBundledFrameJs() {
  if (!bundledFrameJs) {
    const res = await build({
      entryPoints: [path.resolve('client/src/cart/frame.ts')],
      bundle: true,
      format: 'iife',
      globalName: 'CartFrameMod',
      write: false,
      platform: 'browser',
    });
    bundledFrameJs = res.outputFiles[0].text;
  }
  return bundledFrameJs;
}

/**
 * Frames a PNG cover image with a cartridge shell (`classic` | `pocket` | `slim`).
 * Returns `{ png: Uint8Array, frame: { style, art: [x, y, w, h] } }`.
 */
export async function frameCoverPng(coverPngBytes, { id, title, style = 'classic' }) {
  const code = await getBundledFrameJs();
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
    .catch(() => chromium.launch({ headless: true }));
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: code });
    const dataUrl = `data:image/png;base64,${Buffer.from(coverPngBytes).toString('base64')}`;
    const result = await page.evaluate(async ({ dataUrl, id, title, style }) => {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Failed to decode cover PNG'));
        img.src = dataUrl;
      });
      const art = document.createElement('canvas');
      art.width = img.naturalWidth;
      art.height = img.naturalHeight;
      art.getContext('2d').drawImage(img, 0, 0);
      const { canvas, frame } = window.CartFrameMod.drawFrame(art, style, { id, title });
      const outUrl = canvas.toDataURL('image/png');
      return { base64: outUrl.slice(outUrl.indexOf(',') + 1), frame };
    }, { dataUrl, id, title, style });
    return {
      png: new Uint8Array(Buffer.from(result.base64, 'base64')),
      frame: result.frame,
    };
  } finally {
    await browser.close();
  }
}
