import * as THREE from 'three';
import { eraConstructionLook, type EraConstructionLook, type EraCultureLike } from '@cityzen/shared';

/**
 * Restyles the modern construction worker figure (plaid shirt, jeans, white hard hat, tool belt)
 * for a town's era. Clothing is recoloured on a copy of the body texture, the hard hat and tool
 * belt are hidden where the era would not have them, and simple era headwear is attached to the
 * head bone. Modern crews are left untouched.
 */

const restyled = new WeakMap<THREE.Object3D, string>();

function isSkin(r: number, g: number, b: number): boolean {
  return r > g + 22 && g >= b - 4 && r > 95;
}

/** Recolour clothing pixels of the body texture: legs one colour, torso and sleeves another. */
function recolourBody(source: THREE.Texture, look: EraConstructionLook): THREE.Texture | null {
  const image = source.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!image || typeof document === 'undefined' || !image.width) return null;
  const w = image.width, h = image.height;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const shirt = new THREE.Color(look.shirt), trousers = new THREE.Color(look.trousers);
  const apron = look.apron !== undefined ? new THREE.Color(look.apron) : null;
  // Reference luminance of the clothing in the source texture.
  const ref = 0.42;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      if (r + g + b < 45 || isSkin(r, g, b)) continue;
      const u = x / w;
      const side = u < 0.31 || u > 0.69;
      // Side strips: the top ~42% is the jeans, below that the sleeves and shirt sides.
      // glTF UVs run top-down here: the jeans occupy the upper part of the side strips,
      // and the lower legs the bottom part; sleeves and shirt sides sit between.
      const legs = side && v < 0.42;
      let target = legs ? trousers : shirt;
      // A leather apron covers the front of the torso (centre strip, middle rows).
      if (apron && !legs && !side && v > 0.3 && v < 0.72) target = apron;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const k = Math.min(1.6, Math.max(0.35, lum / ref));
      px[i] = Math.min(255, target.r * 255 * k);
      px[i + 1] = Math.min(255, target.g * 255 * k);
      px[i + 2] = Math.min(255, target.b * 255 * k);
    }
  }
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = source.colorSpace;
  tex.flipY = source.flipY;
  tex.wrapS = source.wrapS; tex.wrapT = source.wrapT;
  tex.needsUpdate = true;
  return tex;
}

function mat(color: number, glow = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...(glow ? { emissive: color, emissiveIntensity: 0.8 } : {}) });
}

/** Era headwear in head-bone space; sized in metres (the bone inherits the figure scale). */
function headwear(look: EraConstructionLook): THREE.Group | null {
  const g = new THREE.Group();
  g.name = 'era-headwear';
  const c = look.headwearColor;
  switch (look.headwear) {
    case 'headband': {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.035, 14, 1, true), mat(c));
      band.position.y = 0.1; g.add(band);
      const knot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.02), mat(c));
      knot.position.set(0, 0.1, -0.105); g.add(knot);
      break;
    }
    case 'flatcap': {
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(c));
      crown.scale.set(1, 0.55, 1.1); crown.position.y = 0.1; g.add(crown);
      const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 12, 1, false, -Math.PI / 2, Math.PI), mat(c));
      peak.scale.z = 0.8; peak.position.set(0, 0.1, 0.1); g.add(peak);
      break;
    }
    case 'cowboy': {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.012, 18), mat(c));
      brim.position.y = 0.1; g.add(brim);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.12, 14), mat(c));
      crown.position.y = 0.16; g.add(crown);
      break;
    }
    case 'visor': {
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10, 0, Math.PI * 2, 0, Math.PI / 1.8), mat(0x1d2330));
      helm.position.y = 0.06; g.add(helm);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.035, 0.02), mat(c, true));
      visor.position.set(0, 0.1, 0.1); g.add(visor);
      break;
    }
    case 'divehood': {
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 10), mat(c));
      hood.position.y = 0.07; g.add(hood);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.02), mat(0x7fe3f0, true));
      glass.position.set(0, 0.09, 0.105); g.add(glass);
      break;
    }
    default:
      return null;
  }
  return g;
}

/**
 * Apply the era look to a cloned construction worker figure. Safe to call again when the town
 * culture changes; modern leaves the figure as loaded.
 */
export function applyEraConstructionLook(figure: THREE.Object3D, culture: EraCultureLike): EraConstructionLook {
  const look = eraConstructionLook(culture);
  if (restyled.get(figure) === look.cultureId) return look;
  restyled.set(figure, look.cultureId);
  figure.userData.eraConstructionLook = look.cultureId;
  const modern = look.cultureId === 'modern';
  figure.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const mats = ([] as THREE.Material[]).concat(object.material);
    const next = mats.map(m => {
      const copy = m.clone();
      if (m.name === 'helmet') copy.visible = look.headwear === 'hardhat';
      if (m.name === 'tools') copy.visible = look.toolBelt;
      if (m.name === 'body' && !modern && copy instanceof THREE.MeshStandardMaterial && copy.map) {
        const tex = recolourBody(copy.map, look);
        if (tex) copy.map = tex;
      }
      return copy;
    });
    object.material = Array.isArray(object.material) ? next : next[0];
  });
  const head = figure.getObjectByName('Bip01_Head') ?? figure.getObjectByName('Bip01 Head');
  if (head) {
    for (const child of [...head.children]) if (child.name === 'era-headwear') head.remove(child);
    if (!modern) {
      const hw = headwear(look);
      if (hw) {
        // Bone space is in model units; convert metres using the figure's own height.
        // Rocketbox bones are in centimetres (bone world scale 0.01): size the headwear in metres.
        figure.updateWorldMatrix(true, true);
        const boneScale = head.getWorldScale(new THREE.Vector3()).x || 1;
        hw.scale.setScalar(1 / boneScale);
        // The head bone's local X axis points up, so tip the headwear from +Y onto it.
        hw.rotation.z = -Math.PI / 2;
        head.add(hw);
      }
    }
  }
  return look;
}
