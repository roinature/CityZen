import * as THREE from 'three';
import { GUN_HOLDS, MODEL_HOLDS, type GunHold } from './GunHold.js';
import type { GunShape, PlayerLook } from './PlayerWallet.js';

/**
 * Dresses the explore character from what the wallet has bought, by repainting
 * its two textures: garments and hands on `body`, hair and face on `head`.
 * The character's UV layout is fixed (scripts/build-explorer.py), so garments
 * are found by where they lie on the sheet and what colour they are.
 */

/** Pixels: RGBA rows from the top, as canvas ImageData has them. */
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

const MUD = [0x6a, 0x58, 0x40] as const;
const SCALP = [0xb4, 0x8b, 0x6e] as const;
const rgb = (hex: number) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255] as const;
function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}
/** Soft blotches about a palm across, 0..1, the same every time; `x, y` are in 1024ths of the sheet. */
function blotch(x: number, y: number): number {
  const gx = x / 44, gy = y / 44;
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const fx = gx - x0, fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const top = hash(x0, y0) + (hash(x0 + 1, y0) - hash(x0, y0)) * sx;
  const bottom = hash(x0, y0 + 1) + (hash(x0 + 1, y0 + 1) - hash(x0, y0 + 1)) * sx;
  return top + (bottom - top) * sy;
}

const NONE = 0, JACKET = 1, SHIRT = 2, TROUSERS = 3;

/** Which garment a pixel of the body sheet belongs to; `u, v` are in 1024ths from the top left. */
function garmentAt(u: number, v: number, r: number, g: number, b: number): number {
  const lum = 0.3 * r + 0.59 * g + 0.11 * b;
  if (lum < 6) return NONE;
  // Both legs of the jeans: the belt across their top stays leather.
  if ((u < 292 || u > 738) && v < 445) return b > r * 1.05 ? TROUSERS : NONE;
  // Hands, in the bottom corners.
  if (v > 850 && (u < 255 || u > 770)) return NONE;
  const max = Math.max(r, g, b), saturation = (max - Math.min(r, g, b)) / Math.max(max, 1);
  const shoe = v > 715 && ((u > 215 && u < 410) || (u > 605 && u < 800));
  if (r > g * 1.2 && r > b * 1.3 && saturation > 0.25) {
    // The shirt and the brown shoes are both warm. The shoes' dark sides run up their corner of the
    // sheet, and their lighter uppers lie below, to either side of the shirt's hem.
    const upper = v > 875 && (u < 355 || u > 669);
    return u > 255 && u < 770 && v < 930 && !upper && !(shoe && lum < 60) ? SHIRT : NONE;
  }
  return saturation < 0.22 && lum > 12 && v < 860 ? JACKET : NONE;
}

/** Repaints the garments on the body sheet in place, and dulls them with dirt. */
export function paintClothes(pixels: Pixels, look: Pick<PlayerLook, 'outfit' | 'clean'>): void {
  const { data, width, height } = pixels;
  const dirt = Math.max(0, Math.min(1, 1 - look.clean));
  if (!look.outfit && !dirt) return;
  const kinds = new Uint8Array(width * height);
  const sum = [0, 0, 0, 0], count = [0, 0, 0, 0];
  for (let y = 0, i = 0, p = 0; y < height; y++) {
    const v = (y + 0.5) / height * 1024;
    for (let x = 0; x < width; x++, i += 4, p++) {
      const kind = garmentAt((x + 0.5) / width * 1024, v, data[i], data[i + 1], data[i + 2]);
      if (!kind) continue;
      kinds[p] = kind;
      sum[kind] += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
      count[kind]++;
    }
  }
  const mean = sum.map((total, kind) => count[kind] ? total / count[kind] : 1);
  const colors = look.outfit ? [null, rgb(look.outfit.jacket), rgb(look.outfit.shirt), rgb(look.outfit.trousers)] : null;
  for (let y = 0, i = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4, p++) {
      const kind = kinds[p];
      if (!kind) continue;
      // The weave and folds stay: each pixel keeps how light it was against the garment as a whole.
      const shade = Math.min(1.7, (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / mean[kind]);
      const color = colors?.[kind];
      // Stains gather in patches, and the whole garment goes dull.
      const grime = dirt * (0.3 + 0.45 * blotch(x * 1024 / width, y * 1024 / height));
      for (let c = 0; c < 3; c++) {
        const clean = color ? color[c] * shade : data[i + c];
        data[i + c] = clean + (MUD[c] * Math.min(1.2, shade) - clean) * grime;
      }
    }
  }
}

/** Recolours or crops the hair on the head sheet in place. */
export function paintHair(pixels: Pixels, hair: PlayerLook['hair']): void {
  const { data, width, height } = pixels;
  const crop = Math.max(0, Math.min(1, hair.crop ?? 0));
  if (hair.shade === undefined && !crop) return;
  const shade = hair.shade === undefined ? null : rgb(hair.shade);
  /** How light the character's own hair is, on average. */
  const HAIR = 48;
  for (let y = 0, i = 0; y < height; y++) {
    const v = (y + 0.5) / height * 1024;
    // Below this the sheet is neck, mouth and eyes.
    if (v >= 470) break;
    for (let x = 0; x < width; x++, i += 4) {
      const u = (x + 0.5) / width * 1024;
      // The face, with its brows and lashes, and the ears.
      if (u > 330 && u < 690 && v > 215) continue;
      if (((u > 195 && u < 300) || (u > 725 && u < 830)) && v > 300 && v < 430) continue;
      const lum = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
      if (lum < 6) continue;
      // Hair is the dark part; it thins into skin at the hairline and the nape.
      const weight = Math.max(0, Math.min(1, (115 - lum) / 40));
      if (!weight) continue;
      for (let c = 0; c < 3; c++) {
        let value = shade ? Math.min(255, shade[c] * Math.min(2.2, lum / HAIR)) : data[i + c];
        value += (SCALP[c] * (0.78 + 0.22 * crop) - value) * crop;
        data[i + c] += (value - data[i + c]) * weight;
      }
    }
  }
}

/** The player's own scalp, clipped close. */
const HIS_SCALP = [0x74, 0x54, 0x43] as const;

/**
 * Recolours or crops the player's own hair in place. His sheet is in scraps with no order to them,
 * so `mask` (0..255 a pixel, from outfits/hair.png) says where the hair is.
 */
export function paintMaskedHair(pixels: Pixels, mask: Uint8Array | Uint8ClampedArray, hair: PlayerLook['hair']): void {
  const { data } = pixels;
  const crop = Math.max(0, Math.min(1, hair.crop ?? 0));
  if (hair.shade === undefined && !crop) return;
  const shade = hair.shade === undefined ? null : rgb(hair.shade);
  /** How light his hair is, on average. */
  const HAIR = 43;
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    const weight = mask[p] / 255;
    if (!weight) continue;
    const light = (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / HAIR;
    // Evened out: pale dyes would show every strand's shadow.
    const strand = 0.35 + 0.65 * Math.min(1.8, light);
    for (let c = 0; c < 3; c++) {
      let value = shade ? Math.min(255, shade[c] * strand) : data[i + c];
      value += (HIS_SCALP[c] * (0.85 + 0.15 * Math.min(1.4, light)) - value) * crop;
      data[i + c] += (value - data[i + c]) * weight;
    }
  }
}

/** Dyes the tufts that stand up off the scalp, a sheet of nothing else, in place. */
export function paintTufts(pixels: Pixels, shade: number): void {
  const { data } = pixels;
  const color = rgb(shade);
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const light = Math.min(2.2, (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / 40);
    for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, color[c] * light);
  }
}

type Draw = (ctx: CanvasRenderingContext2D) => void;
const INK = '#1f2c3a';
/** Draws in a 1024 square, whatever the sheet's size. */
function inked(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, draw: Draw): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.82;
  ctx.strokeStyle = ctx.fillStyle = INK;
  ctx.lineCap = ctx.lineJoin = 'round';
  draw(ctx);
  ctx.restore();
}

/** Tattoo designs, each drawn about 100 units across around the origin. */
const DESIGNS: Record<string, Draw> = {
  anchor(ctx) {
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, -36, 9, 0, Math.PI * 2);
    ctx.moveTo(0, -27); ctx.lineTo(0, 40);
    ctx.moveTo(-20, -10); ctx.lineTo(20, -10);
    ctx.moveTo(-34, 14); ctx.quadraticCurveTo(-30, 42, 0, 42); ctx.quadraticCurveTo(30, 42, 34, 14);
    ctx.stroke();
  },
  star(ctx) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 19 : 46;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  },
  tear(ctx) {
    ctx.beginPath();
    ctx.moveTo(0, -40);
    ctx.bezierCurveTo(30, 5, 26, 40, 0, 40);
    ctx.bezierCurveTo(-26, 40, -30, 5, 0, -40);
    ctx.fill();
  },
  rose(ctx) {
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (let t = 0; t <= 1; t += 0.02) {
      const a = t * Math.PI * 5.5, r = 4 + t * 34;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r - 6);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-34, 34, 20, 8, -0.7, 0, Math.PI * 2);
    ctx.ellipse(34, 34, 20, 8, 0.7, 0, Math.PI * 2);
    ctx.fill();
  },
};

/** Where each tattoo goes, in 1024ths of its sheet: [x, y, size]. */
const BODY_TATTOOS: Record<string, Array<[number, number, number]>> = {
  anchor: [[128, 900, 54], [896, 900, 54]],
};
const HEAD_TATTOOS: Record<string, Array<[number, number, number]>> = {
  star: [[215, 505, 62]],
  tear: [[413, 333, 15]],
  rose: [[512, 610, 92]],
};

function drawTattoos(ctx: CanvasRenderingContext2D, size: number, tattoos: readonly string[], places: typeof BODY_TATTOOS): void {
  const k = size / 1024;
  for (const name of tattoos) {
    for (const [x, y, across] of places[name] ?? []) inked(ctx, x * k, y * k, across * k, DESIGNS[name]);
  }
}

/** Two bands across each row of fingers. */
function drawBands(ctx: CanvasRenderingContext2D, size: number): void {
  const k = size / 1024;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = INK;
  for (const x of [40, 800]) {
    for (const y of [962, 978]) ctx.fillRect(x * k, y * k, 184 * k, 8 * k);
  }
  ctx.restore();
}

export interface LookTextures { body: THREE.Texture | null; head: THREE.Texture | null; tufts: THREE.Texture | null }

/** A copy of `source` on a canvas, repainted by `paint`; set up to stand in for it on the same material. */
function repaint(source: THREE.Texture, paint: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.Texture | null {
  const image = source.image as CanvasImageSource & { width: number; height: number } | undefined;
  if (!image?.width || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  paint(ctx, canvas.width);
  const texture = new THREE.CanvasTexture(canvas);
  // Laid out and sampled as the sheet it stands in for.
  texture.flipY = source.flipY;
  texture.colorSpace = source.colorSpace;
  texture.wrapS = source.wrapS;
  texture.wrapT = source.wrapT;
  texture.minFilter = source.minFilter;
  texture.magFilter = source.magFilter;
  texture.anisotropy = source.anisotropy;
  texture.channel = source.channel;
  return texture;
}

const haircuts = new WeakMap<THREE.Texture, { key: string; texture: THREE.Texture | null }>();
/**
 * The player's own sheet with his hair cut and dyed, or null if it is as it grew. Kept until the next
 * visit to the barber, as the sheet is large; the caller must not dispose of it.
 */
export function haircutTexture(source: THREE.Texture, mask: CanvasImageSource, hair: PlayerLook['hair']): THREE.Texture | null {
  if (hair.shade === undefined && !hair.crop) return null;
  const key = `${hair.shade ?? ''}:${hair.crop ?? 0}`;
  const kept = haircuts.get(source);
  if (kept?.key === key) return kept.texture;
  kept?.texture?.dispose();
  const texture = repaint(source, (ctx, size) => {
    const pixels = ctx.getImageData(0, 0, size, size);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(mask, 0, 0, size, size);
    const drawn = ctx.getImageData(0, 0, size, size).data;
    const share = new Uint8Array(size * size);
    for (let p = 0; p < share.length; p++) share[p] = drawn[p * 4];
    paintMaskedHair(pixels, share, hair);
    ctx.putImageData(pixels, 0, 0);
  });
  haircuts.set(source, { key, texture });
  return texture;
}

const inks = new Map<string, THREE.MeshStandardMaterial | null>();
/** Ink for a patch of the player's skin (`tattoo_*` in his GLBs), shared by every figure; null for a design there is none of. */
export function tattooMaterial(name: string): THREE.MeshStandardMaterial | null {
  let material = inks.get(name);
  if (material !== undefined) return material;
  if (typeof document === 'undefined' || !(name in DESIGNS || name === 'bands')) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // The edge stays clear: it is what the patch shows beyond the design.
  if (name === 'bands') {
    // Along the first joint of each finger, knuckle at the top.
    ctx.fillStyle = INK;
    ctx.globalAlpha = 0.8;
    for (const y of [0.42, 0.68]) ctx.fillRect(0, y * 256, 256, 0.13 * 256);
  } else inked(ctx, 128, 128, 236, DESIGNS[name]);
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false; // As glTF lays its pictures out.
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  material = new THREE.MeshStandardMaterial({
    name: `ink-${name}`, map, roughness: 0.85, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  inks.set(name, material);
  return material;
}

/**
 * The character's two sheets repainted for a look; null for a sheet the look
 * leaves as it was. The caller owns the textures and disposes of them.
 */
export function lookTextures(
  body: THREE.Texture | null, head: THREE.Texture | null, tufts: THREE.Texture | null, look: PlayerLook,
): LookTextures {
  const shade = look.hair.shade;
  const hands = look.tattoos.filter(name => name in BODY_TATTOOS || name === 'bands');
  const face = look.tattoos.filter(name => name in HEAD_TATTOOS);
  const dressed = !!look.outfit || look.clean < 1;
  const styled = look.hair.shade !== undefined || !!look.hair.crop;
  return {
    body: body && (dressed || hands.length) ? repaint(body, (ctx, size) => {
      if (dressed) {
        const pixels = ctx.getImageData(0, 0, size, size);
        paintClothes(pixels, look);
        ctx.putImageData(pixels, 0, 0);
      }
      drawTattoos(ctx, size, hands, BODY_TATTOOS);
      if (hands.includes('bands')) drawBands(ctx, size);
    }) : null,
    head: head && (styled || face.length) ? repaint(head, (ctx, size) => {
      if (styled) {
        const pixels = ctx.getImageData(0, 0, size, size);
        paintHair(pixels, look.hair);
        ctx.putImageData(pixels, 0, 0);
      }
      drawTattoos(ctx, size, face, HEAD_TATTOOS);
    }) : null,
    tufts: tufts && shade !== undefined ? repaint(tufts, (ctx, size) => {
      const pixels = ctx.getImageData(0, 0, size, size);
      paintTufts(pixels, shade);
      ctx.putImageData(pixels, 0, 0);
    }) : null,
  };
}

/**
 * A gun to hold, in metres, with the grip at the origin, the barrel along +X
 * and up along +Y. The caller disposes of it with disposeGun.
 */
/** Where each gun's barrel ends, in its own metres: along it, and up from the grip. */
const MUZZLES: Record<GunShape, [number, number]> = {
  bat: [0.76, 0], pistol: [0.16, 0.03], revolver: [0.23, 0.038], smg: [0.33, 0.04], shotgun: [0.66, 0.045], rifle: [0.77, 0.04], hk416: [0.7246, 0.04], sniper: [0.919, 0.1135],
};

/** A gun built in metres, its grip at the origin and its barrel along +X; `userData.muzzle` is where the barrel ends. */
export function createGun(shape: GunShape, customModelUrl?: string | null): THREE.Group {
  const group = new THREE.Group();
  group.name = customModelUrl ? `gun-${shape}:${customModelUrl}` : `gun-${shape}`;
  const steel = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.45, metalness: 0.7 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.7 });
  const box = (material: THREE.Material, w: number, h: number, d: number, x: number, y: number, tilt = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, 0);
    mesh.rotation.z = tilt;
    group.add(mesh);
  };
  const barrel = (length: number, radius: number, x: number, y: number) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 10).rotateZ(Math.PI / 2), steel);
    mesh.position.set(x, y, 0);
    group.add(mesh);
  };
  switch (shape) {
    case 'bat': {
      // Turned hardwood baseball bat (~0.84 m): handle centered at x=0, barrel extending along +X to x=0.78.
      const ash = new THREE.MeshStandardMaterial({ color: 0xc89a60, roughness: 0.42, metalness: 0.04 });
      const tape = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.88, metalness: 0.05 });
      const stripe = new THREE.MeshStandardMaterial({ color: 0x5c361a, roughness: 0.5 });
      // Lathe profile (radius, axial y) rotated so +Y maps to +X: knob -> taped grip -> taper -> thick barrel -> domed tip.
      const woodProfile = [
        new THREE.Vector2(0.001, -0.065),
        new THREE.Vector2(0.025, -0.062),
        new THREE.Vector2(0.026, -0.048),
        new THREE.Vector2(0.015, -0.038),
        new THREE.Vector2(0.015, 0.17),
        new THREE.Vector2(0.019, 0.28),
        new THREE.Vector2(0.028, 0.44),
        new THREE.Vector2(0.034, 0.62),
        new THREE.Vector2(0.034, 0.74),
        new THREE.Vector2(0.026, 0.772),
        new THREE.Vector2(0.001, 0.78),
      ];
      const batMesh = new THREE.Mesh(new THREE.LatheGeometry(woodProfile, 16).rotateZ(-Math.PI / 2), ash);
      group.add(batMesh);
      // Black athletic grip tape wrapped over the handle (-0.035..0.18).
      const gripMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.016, 0.215, 14).rotateZ(-Math.PI / 2), tape);
      gripMesh.position.x = 0.072;
      group.add(gripMesh);
      // Burned wood accent ring near the sweet spot.
      const bandMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0345, 0.0338, 0.038, 16).rotateZ(-Math.PI / 2), stripe);
      bandMesh.position.x = 0.56;
      group.add(bandMesh);
      break;
    }
    case 'pistol':
      box(steel, 0.035, 0.11, 0.028, -0.008, -0.035, 0.2);
      box(steel, 0.18, 0.036, 0.026, 0.07, 0.03);
      break;
    case 'revolver':
      box(wood, 0.035, 0.11, 0.028, -0.01, -0.035, 0.3);
      box(steel, 0.09, 0.04, 0.026, 0.03, 0.03);
      barrel(0.045, 0.024, 0.05, 0.028);
      barrel(0.16, 0.009, 0.15, 0.038);
      break;
    case 'smg':
      box(steel, 0.035, 0.1, 0.03, -0.005, -0.03, 0.2);
      box(steel, 0.3, 0.06, 0.04, 0.09, 0.035);
      box(steel, 0.03, 0.16, 0.026, 0.1, -0.07);
      barrel(0.1, 0.01, 0.28, 0.04);
      break;
    case 'shotgun':
      box(wood, 0.26, 0.06, 0.036, -0.15, 0.005, 0.12);
      box(steel, 0.2, 0.055, 0.04, 0.06, 0.035);
      barrel(0.52, 0.013, 0.4, 0.045);
      box(wood, 0.16, 0.04, 0.045, 0.3, 0.012);
      break;
    case 'hk416':
    case 'rifle':
      box(wood, 0.3, 0.07, 0.036, -0.17, 0, 0.14);
      box(steel, 0.26, 0.055, 0.04, 0.07, 0.035);
      box(wood, 0.24, 0.035, 0.042, 0.3, 0.02);
      barrel(0.62, 0.01, 0.46, 0.04);
      barrel(0.2, 0.016, 0.1, 0.085);
      box(steel, 0.03, 0.09, 0.024, 0.08, -0.04);
      break;
    case 'sniper':
      // A long bolt-action rifle with a thumbhole stock and a scope on top, until the AWM loads.
      box(wood, 0.36, 0.08, 0.04, -0.2, 0.01, 0.08);
      box(steel, 0.3, 0.05, 0.036, 0.08, 0.1);
      box(wood, 0.36, 0.04, 0.04, 0.36, 0.085);
      barrel(0.62, 0.011, 0.61, 0.1135);
      barrel(0.34, 0.018, 0.12, 0.17);
      box(steel, 0.03, 0.1, 0.026, 0.0, -0.03, 0.2);
      box(steel, 0.06, 0.07, 0.014, 0.13, 0.02);
      break;
  }
  group.userData.muzzle = MUZZLES[shape];
  // The pistol, revolver, SMG, shotgun, rifle, HK416 and sniper get their modelled Glock 17 / Korth revolver / Uzi / pump shotgun / AK-74 / HK416 / AWM once it has loaded,
  // and DLC weapons with a custom GLB model swap in their era-specific mesh.
  dressGun(group, shape, customModelUrl);
  return group;
}

export function disposeGun(gun: THREE.Object3D): void {
  gun.traverse(releaseGun);
  const materials = new Set<THREE.Material>();
  gun.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    materials.add(node.material as THREE.Material);
  });
  for (const material of materials) material.dispose();
  gun.removeFromParent();
}


/**
 * The modelled guns: the Glock 17 stands in for the 9 mm pistol, the Korth revolver
 * for the revolver, the Uzi for the submachine gun, the pump shotgun model for the
 * Pump shotgun, the AK-74 for the rifle, the HK416 for the HK416 and the Accuracy
 * International AWM (with its sniper scope) for the sniper rifle. All GLBs are Draco-compressed and exported in the procedural guns'
 * own frame (metres, grip at the origin, barrel along +X, sights up along +Y),
 * so they drop straight into the group createGun hands out.
 */
export const GUN_MODEL_FILES: Partial<Record<GunShape, string>> = {
  pistol: 'glock-17/glock-17.glb',
  revolver: 'korth-revolver/korth-revolver.glb',
  smg: 'uzi/uzi.glb',
  shotgun: 'shotgun/shotgun.glb',
  rifle: 'ak-74/ak-74.glb',
  sniper: 'awm-sniper/awm-sniper.glb',
  hk416: 'hk-416/hk-416.glb',
};

/**
 * Where a modelled gun's barrel ends when it differs from its procedural
 * stand-in: the Uzi's suppressor ends a little short of the stand-in's muzzle.
 */
const MODEL_MUZZLES: Partial<Record<GunShape, [number, number]>> = {
  smg: [0.266, 0.08],
};

const templates = new Map<string, THREE.Group>();
const pending = new Map<string, Promise<THREE.Group | null>>();
/** Guns still showing their procedural stand-in, waiting for their model. */
const waiting = new Map<string, Set<THREE.Group>>();
const listeners = new Set<(gun: THREE.Group) => void>();
let draco: import('three/addons/loaders/DRACOLoader.js').DRACOLoader | undefined;

/** Where the game is served from; '/' outside Vite, as in the unit tests. */
function baseUrl(): string {
  return (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
}

export function loadGunModel(shape: GunShape, customModelUrl?: string | null): Promise<THREE.Group | null> {
  const custom = customModelUrl?.startsWith('models/') ? `${baseUrl()}${customModelUrl}` : customModelUrl;
  const url = custom || (GUN_MODEL_FILES[shape] ? `${baseUrl()}models/${GUN_MODEL_FILES[shape]}` : null);
  if (!url) return Promise.resolve(null);
  const cacheKey = customModelUrl ? `url:${customModelUrl}` : shape;
  const ready = templates.get(cacheKey);
  if (ready) return Promise.resolve(ready);
  let load = pending.get(cacheKey);
  if (!load) {
    load = Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/loaders/DRACOLoader.js'),
    ]).then(async ([{ GLTFLoader }, { DRACOLoader }]) => {
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco ??= new DRACOLoader().setDecoderPath(`${baseUrl()}draco/`));
      const gltf = await loader.loadAsync(url);
      const template = gltf.scene;
      template.updateMatrixWorld(true);
      templates.set(cacheKey, template);
      for (const gun of waiting.get(cacheKey) ?? []) if (installGunModel(gun, template, customModelUrl || GUN_MODEL_FILES[shape]!)) for (const listener of listeners) listener(gun);
      waiting.delete(cacheKey);
      return template;
    }).catch(() => {
      // Keep the procedural stand-in; a later gun can try the download again.
      pending.delete(cacheKey);
      return null;
    });
    pending.set(cacheKey, load);
  }
  return load;
}

/** A weapon model by its path under the client's base URL, shared: clone it before changing it. Null if it cannot be loaded. */
export const loadWeaponModel = (path: string): Promise<THREE.Group | null> => loadGunModel('bat', path);

function installGunModel(gun: THREE.Group, template: THREE.Group, modelId: string): boolean {
  if (gun.userData.disposed || gun.userData.model) return false;
  for (const child of [...gun.children]) {
    child.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      node.geometry.dispose();
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
    });
    gun.remove(child);
  }
  // Each gun owns its geometry and materials, so disposeGun can free it as before.
  const model = template.clone(true);
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry = node.geometry.clone();
    node.material = Array.isArray(node.material) ? node.material.map(m => m.clone()) : node.material.clone();
    node.castShadow = true;
  });
  gun.add(model);
  const shape = gun.userData.shape as GunShape;
  gun.userData.model = modelId;
  // A model may say where its own support hand and muzzle are, as glTF node extras.
  model.traverse(node => {
    if (Array.isArray(node.userData.forend)) gun.userData.forend = node.userData.forend;
    if (Array.isArray(node.userData.muzzle)) gun.userData.muzzle = node.userData.muzzle;
  });
  if (!gun.userData.customModelUrl && MODEL_MUZZLES[shape]) gun.userData.muzzle = MODEL_MUZZLES[shape];
  // A pack's model arrives under a blob URL, so it is known by the name of its node.
  let own: Partial<GunHold> | undefined;
  model.traverse(node => { own ??= MODEL_HOLDS[node.name]; });
  const hold: GunHold = { ...GUN_HOLDS[shape], ...own };
  if (!own && Array.isArray(gun.userData.forend)) hold.forend = gun.userData.forend as [number, number, number];
  gun.userData.hold = hold;
  if (hold.window) openWindow(model, hold.window);
  if (!hold.optic && shape !== 'bat') gun.add(ironSights(hold));
  return true;
}

/** Pale bead for the front sight, and what else of plain iron sights the model lacks, their tops along the sight line. */
function ironSights({ sight: { rear, front }, fitSights }: GunHold): THREE.Group {
  const sights = new THREE.Group();
  sights.name = 'iron-sights';
  const part = (color: number, w: number, h: number, d: number, x: number, top: number, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.3 }));
    mesh.position.set(x, top - h / 2, z);
    sights.add(mesh);
  };
  const steel = 0x1b1d20;
  const size = front[0] > 0.3 ? 0.006 : 0.0035;
  const bead = new THREE.Mesh(new THREE.BoxGeometry(0.004, size, size), new THREE.MeshBasicMaterial({ color: 0xf4efdc }));
  bead.position.set(front[0] - 0.003, front[1], 0);
  sights.add(bead);
  if (fitSights) part(steel, 0.006, 0.03, size * 0.8, front[0] + 0.004, front[1] - size / 2);
  if (fitSights === 'full') {
    for (const side of [-1, 1]) {
      part(steel, 0.006, 0.014, 0.006, rear[0], rear[1], side * 0.007);
      part(steel, 0.008, 0.032, 0.003, front[0], front[1] + 0.003, side * 0.014);
    }
    part(steel, 0.006, 0.02, 0.02, rear[0], rear[1] - 0.009);
  }
  return sights;
}

/** Opens a solid modelled optic: the faces within its window go, in front and behind. */
function openWindow(model: THREE.Object3D, { x, y, half }: NonNullable<GunHold['window']>): void {
  const p = new THREE.Vector3(), sum = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh) || !node.geometry.index) return;
    const { index, attributes: { position } } = node.geometry as THREE.BufferGeometry & { index: THREE.BufferAttribute };
    const kept: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      sum.set(0, 0, 0);
      for (const v of face) sum.add(p.fromBufferAttribute(position, v).applyMatrix4(node.matrixWorld));
      sum.divideScalar(3);
      if (sum.x > x[0] && sum.x < x[1] && sum.y > y[0] && sum.y < y[1] && Math.abs(sum.z) < half) continue;
      kept.push(...face);
    }
    node.geometry.setIndex(kept);
  });
}

/** Called by createGun: fits the model now if it is loaded, otherwise when it arrives. */
export function dressGun(gun: THREE.Group, shape: GunShape, customModelUrl?: string | null): void {
  const modelId = customModelUrl || GUN_MODEL_FILES[shape];
  if (!modelId) return;
  const cacheKey = customModelUrl ? `url:${customModelUrl}` : shape;
  gun.userData.shape = shape;
  if (customModelUrl) gun.userData.customModelUrl = customModelUrl;
  const ready = templates.get(cacheKey);
  if (ready) { installGunModel(gun, ready, modelId); return; }
  let set = waiting.get(cacheKey);
  if (!set) waiting.set(cacheKey, set = new Set());
  set.add(gun);
  void loadGunModel(shape, customModelUrl);
}

/** Called by disposeGun so a model arriving later does not refill a freed gun. */
export function releaseGun(gun: THREE.Object3D): void {
  gun.userData.disposed = true;
  for (const set of waiting.values()) set.delete(gun as THREE.Group);
}

/** Told whenever a gun swaps its procedural stand-in for its model, e.g. to re-frame a preview. */
export function onGunModel(listener: (gun: THREE.Group) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
