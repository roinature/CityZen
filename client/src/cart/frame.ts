import { CART_LAUNCHER_URL } from './cartFile.js';

/**
 * Cartridge shells drawn around a cart's picture. This follows internal/cart/frame.go in the pngcart
 * repo, in proportions and colours, so these carts match those Cart Launcher packs. The picture itself is
 * placed pixel for pixel, and the manifest says where, so the launcher can take the shell off again.
 */

export const FRAME_STYLES = ['classic', 'pocket', 'slim'] as const;
export type FrameStyle = typeof FRAME_STYLES[number];

/** The `frame` of a cart's manifest. No colour in it means one picked from the cart's id. */
export interface CartFrame {
  style: FrameStyle;
  /** x, y, width and height of the art in the framed picture. */
  art: [number, number, number, number];
}

/** One style's parts, in units: the art is `labelW` units wide. */
interface Layout {
  labelW: number;
  labelX: number;
  labelY: number;
  /** Space under the art for the title, and shell below that. */
  band: number;
  body: number;
  /** The strip of contacts hanging below the shell, and its distance from the sides. */
  tongue: number;
  tongueInset: number;
  rTop: number;
  rBottom: number;
  /** The cut top-right corner. */
  chamfer: number;
}

const WIDTH = 10;
/** Height the launcher's address adds under the title. */
const LINK_LINE = 0.75;
const LAYOUTS: Record<FrameStyle, Layout> = {
  classic: { labelW: 8.4, labelX: 0.8, labelY: 1, band: 2, body: 0, tongue: 1.5, tongueInset: 0.9, rTop: 0.9, rBottom: 0.35, chamfer: 0 },
  pocket: { labelW: 8, labelX: 1, labelY: 2.2, band: 1.7, body: 1.3, tongue: 0, tongueInset: 0, rTop: 0.5, rBottom: 0.5, chamfer: 1.4 },
  slim: { labelW: 9, labelX: 0.5, labelY: 0.5, band: 1.35, body: 0, tongue: 1.1, tongueInset: 1.3, rTop: 0.55, rBottom: 0.4, chamfer: 0 },
};

/** The hue the launcher gives a cart with no colour of its own. */
function hueOf(id: string): number {
  let hash = 7;
  for (const letter of id) hash = (Math.imul(hash, 31) + letter.codePointAt(0)!) >>> 0;
  return hash % 360;
}

export function drawFrame(art: HTMLCanvasElement, style: FrameStyle, { id, title }: { id: string; title: string }): { canvas: HTMLCanvasElement; frame: CartFrame } {
  const L = LAYOUTS[style];
  const u = art.width / L.labelW;
  const bodyH = L.labelY + art.height / u + L.band + LINK_LINE + L.body;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(WIDTH * u);
  canvas.height = Math.round((bodyH + (L.tongue ? L.tongue - 0.1 : 0)) * u);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas to draw the frame on');

  const hue = hueOf(id);
  const hsl = (s: number, l: number, a = 1) => `hsla(${hue}, ${s * 100}%, ${l * 100}%, ${a})`;
  const groove = hsl(0.176, 0.45);

  /** A path in units with its own radii for the top and bottom corners. */
  const box = (x0: number, y0: number, x1: number, y1: number, top = 0, bottom = top) => {
    const limit = Math.min(x1 - x0, y1 - y0) / 2;
    const rt = Math.min(Math.max(0, top), limit) * u, rb = Math.min(Math.max(0, bottom), limit) * u;
    const [l, t, r, b] = [x0 * u, y0 * u, x1 * u, y1 * u];
    ctx.beginPath();
    ctx.moveTo(l + rt, t);
    ctx.arcTo(r, t, r, b, rt);
    ctx.arcTo(r, b, l, b, rb);
    ctx.arcTo(l, b, l, t, rb);
    ctx.arcTo(l, t, r, t, rt);
    ctx.closePath();
  };
  const fill = (color: string | CanvasGradient) => { ctx.fillStyle = color; ctx.fill(); };
  const contacts = (x0: number, y0: number, x1: number, y1: number) => {
    for (let x = x0; x + 0.28 <= x1 + 0.001; x += 0.5) {
      box(x, y0, x + 0.28, y1);
      fill('#e0ac48');
    }
  };

  /** The shell's outline, drawn in from each side of the cart. */
  const shell = (left: number, top: number, right: number, bottom: number) => {
    const x1 = WIDTH - right, y1 = bodyH - bottom;
    if (!L.chamfer) return box(left, top, x1, y1, L.rTop - Math.max(left, top), L.rBottom - bottom * 0.5);
    const cut = L.chamfer - right * 0.4, r = L.rTop * u;
    ctx.beginPath();
    ctx.moveTo(left * u + r, top * u);
    ctx.lineTo((x1 - cut) * u, top * u);
    ctx.lineTo(x1 * u, (top + cut) * u);
    ctx.arcTo(x1 * u, y1 * u, left * u, y1 * u, r);
    ctx.arcTo(left * u, y1 * u, left * u, top * u, r);
    ctx.arcTo(left * u, top * u, x1 * u, top * u, r);
    ctx.closePath();
  };

  if (L.tongue) { // behind the shell, so its top edge tucks under it
    box(L.tongueInset, bodyH - 0.1, WIDTH - L.tongueInset, canvas.height / u, 0.25);
    fill('#15120e');
    contacts(L.tongueInset + 0.5, bodyH + 0.3, WIDTH - L.tongueInset - 0.5, canvas.height / u - 0.2);
  }
  shell(0, 0, 0, 0);
  fill(hsl(0.22, 0.1));
  shell(0, 0, 0.1, 0.22);
  fill(hsl(0.176, 0.52));
  // A CSS linear-gradient at 165 degrees over the shell.
  const angle = 165 * Math.PI / 180, dx = Math.sin(angle), dy = -Math.cos(angle);
  const w = WIDTH * u, h = bodyH * u, half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const plastic = ctx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half);
  plastic.addColorStop(0, hsl(0.2, 0.38));
  plastic.addColorStop(0.55, hsl(0.22, 0.25));
  plastic.addColorStop(1, hsl(0.24, 0.17));
  shell(0.08, 0.1, 0.1, 0.22);
  fill(plastic);

  if (style === 'classic') {
    for (let x = 2.7; x + 0.2 <= WIDTH - 2.7 + 0.01; x += 0.46) {
      box(x, 0.3, x + 0.2, 0.72);
      fill('rgba(0, 0, 0, 0.4)');
    }
  } else if (style === 'pocket') {
    for (const y of [0.55, 0.95, 1.35]) {
      box(1, y + 0.16, WIDTH - 2.3, y + 0.22);
      fill(groove);
      box(1, y, WIDTH - 2.3, y + 0.16);
      fill('rgba(0, 0, 0, 0.44)');
    }
  }

  // The recess the art sits in, and the art.
  const right = L.labelX + L.labelW, under = L.labelY + art.height / u;
  for (const [drop, color] of [[0.12, 'rgba(255, 255, 255, 0.11)'], [0, '#0d0c0a']] as const) {
    box(L.labelX - 0.14, L.labelY - 0.14 + drop, right + 0.14, under + 0.14 + drop, 0.4);
    fill(color);
  }
  const x = Math.round(L.labelX * u), y = Math.round(L.labelY * u);
  ctx.drawImage(art, x, y);

  // Lettering pressed into the shell, `size` and places in units.
  const measure = (text: string, size: number, spacing: number) => {
    ctx.font = `700 ${size * u}px "Go Mono", ui-monospace, Menlo, Consolas, monospace`;
    const letters = lettersOf(text);
    return letters.reduce((sum, letter) => sum + ctx.measureText(letter).width, 0) / u + spacing * size * (letters.length - 1);
  };
  const write = (text: string, from: number, to: number, baseline: number, largest: number, smallest: number, spacing: number, centred: boolean) => {
    let size = largest;
    while (size > smallest && measure(text, size, spacing) > to - from) size *= 0.95;
    const letters = [...text];
    while (letters.length > 1 && measure(letters.join(''), size, spacing) > to - from) letters.splice(-2, 2, '…');
    const fitted = letters.join('');
    const start = centred ? (from + to - measure(fitted, size, spacing)) / 2 : from;
    measure(fitted, size, spacing); // leaves the font set
    for (const [rise, color] of [[Math.max(1, size * u * 0.07), 'rgba(0, 0, 0, 0.6)'], [0, hsl(0.3, 0.78, 0.8)]] as const) {
      ctx.fillStyle = color;
      let at = start * u;
      for (const letter of lettersOf(fitted)) {
        ctx.fillText(letter, at, baseline * u - rise);
        at += ctx.measureText(letter).width + spacing * size * u;
      }
    }
  };
  let left = L.labelX;
  if (style === 'pocket') { // an arrow to the end that goes in
    const tx = left + 0.1, ty = under + L.band * 0.5 + 0.05, s = 0.55;
    ctx.beginPath();
    ctx.moveTo(tx * u, (ty - s * 0.45) * u);
    ctx.lineTo((tx + s) * u, (ty - s * 0.45) * u);
    ctx.lineTo((tx + s * 0.5) * u, (ty + s * 0.45) * u);
    ctx.closePath();
    fill(groove);
    left += s + 0.45;
  }
  const baseline = under + L.band * 0.5 + 0.2;
  write(title.trim().toUpperCase(), left, right, baseline, 0.58, 0.435, 0.14, style !== 'pocket');
  write(`play at ${CART_LAUNCHER_URL.replace(/^https?:\/\/|\/$/g, '')}`, L.labelX, right, baseline + 0.7, 0.4, 0.3, 0.02, true);

  if (style === 'pocket') { // contacts inside the bottom edge
    box(1.4, bodyH - 1.05, WIDTH - 1.4, bodyH - 0.3, 0.15);
    fill('#15120e');
    contacts(1.7, bodyH - 0.87, WIDTH - 1.7, bodyH - 0.42);
  }
  return { canvas, frame: { style, art: [x, y, art.width, art.height] } };
}

/** Letters to space out one by one, or all the text at once in scripts that join up or run right to left. */
function lettersOf(text: string): string[] {
  return /[^\u0000-\u052f\u2000-\u206f]/.test(text) ? [text] : [...text];
}
