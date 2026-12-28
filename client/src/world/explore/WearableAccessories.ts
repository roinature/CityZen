import * as THREE from 'three';
import type { CultureAccessoryId } from '@cityzen/shared';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';

const H = EXPLORE_HUMAN_HEIGHT;

export interface WearableMount {
  bone: string;
  /** Offset from the bone's standing position in the avatar's frame (+X forward, +Y up, +Z right). */
  offset: THREE.Vector3;
  object: THREE.Group;
}

function mat(
  color: number,
  roughness = 0.65,
  metalness = 0.08,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

function addMesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Golden / olive laurel wreath circling the temples (Imperial Rome, Ancient Greece). */
function buildLaurel(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-laurel';
  const gold = mat(accent ?? 0xd4af37, 0.35, 0.72);
  const band = addMesh(root, new THREE.TorusGeometry(0.058 * H, 0.0055 * H, 8, 22), gold);
  band.rotation.x = Math.PI / 2;
  band.rotation.y = 0.12;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const leaf = addMesh(
      root,
      new THREE.ConeGeometry(0.008 * H, 0.022 * H, 5),
      gold,
      Math.cos(a) * 0.060 * H,
      0.005 * H,
      Math.sin(a) * 0.060 * H,
    );
    leaf.rotation.z = -Math.cos(a) * 0.6;
    leaf.rotation.x = Math.sin(a) * 0.6;
  }
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0.004 * H, 0.082 * H, 0), object: root };
}

/** Roman galea bronze helmet with red transverse/longitudinal crest. */
function buildGalea(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-galea';
  const bronze = mat(0xb88644, 0.32, 0.78);
  const crestMat = mat(accent ?? 0xa82424, 0.85, 0.04);
  // Dome
  addMesh(root, new THREE.SphereGeometry(0.062 * H, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), bronze);
  // Brow guard & neck flange
  const brow = addMesh(root, new THREE.BoxGeometry(0.032 * H, 0.008 * H, 0.115 * H), bronze, 0.056 * H, 0.004 * H, 0);
  brow.rotation.z = -0.18;
  const neck = addMesh(root, new THREE.BoxGeometry(0.038 * H, 0.008 * H, 0.122 * H), bronze, -0.056 * H, -0.014 * H, 0);
  neck.rotation.z = 0.35;
  // Cheek guards
  for (const side of [-1, 1]) {
    addMesh(root, new THREE.BoxGeometry(0.038 * H, 0.048 * H, 0.008 * H), bronze, 0.015 * H, -0.026 * H, side * 0.058 * H);
  }
  // Crest plume
  const crest = addMesh(root, new THREE.TorusGeometry(0.052 * H, 0.014 * H, 8, 16, Math.PI), crestMat, 0, 0.042 * H, 0);
  crest.scale.set(1.15, 1.0, 0.55);
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0, 0.072 * H, 0), object: root };
}

/** Ancient Greek Corinthian hoplite helmet with tall plume. */
function buildCorinthianHelm(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-corinthian-helm';
  const bronze = mat(0xc69448, 0.3, 0.82);
  const plume = mat(accent ?? 0xb82e24, 0.85, 0.05);
  addMesh(root, new THREE.SphereGeometry(0.063 * H, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), bronze);
  // Nose guard & faceplates
  addMesh(root, new THREE.BoxGeometry(0.010 * H, 0.032 * H, 0.012 * H), bronze, 0.061 * H, -0.008 * H, 0);
  for (const side of [-1, 1]) {
    const plate = addMesh(root, new THREE.BoxGeometry(0.045 * H, 0.052 * H, 0.010 * H), bronze, 0.026 * H, -0.024 * H, side * 0.054 * H);
    plate.rotation.y = side * -0.22;
  }
  // Tall sweeping horsehair crest
  const crest = addMesh(root, new THREE.TorusGeometry(0.064 * H, 0.015 * H, 8, 18, Math.PI * 1.15), plume, -0.008 * H, 0.052 * H, 0);
  crest.rotation.z = 0.2;
  crest.scale.set(1.1, 1.15, 0.42);
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0, 0.070 * H, 0), object: root };
}

/** Egyptian striped nemes headdress with golden uraeus band (Age of Pyramids). */
function buildNemes(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-nemes';
  const gold = mat(accent ?? 0xd8a836, 0.45, 0.35);
  const lapis = mat(0x1f3f7a, 0.65, 0.15);
  // Crown dome & brow band
  addMesh(root, new THREE.SphereGeometry(0.064 * H, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), gold);
  const brow = addMesh(root, new THREE.TorusGeometry(0.061 * H, 0.007 * H, 8, 20), lapis, 0, 0.006 * H, 0);
  brow.rotation.x = Math.PI / 2;
  // Flared side lappets framing the face
  for (const side of [-1, 1]) {
    const wing = addMesh(root, new THREE.BoxGeometry(0.048 * H, 0.115 * H, 0.022 * H), gold, -0.006 * H, -0.044 * H, side * 0.064 * H);
    wing.rotation.x = side * 0.14;
    addMesh(root, new THREE.BoxGeometry(0.050 * H, 0.016 * H, 0.024 * H), lapis, -0.006 * H, -0.024 * H, side * 0.065 * H);
    addMesh(root, new THREE.BoxGeometry(0.050 * H, 0.016 * H, 0.024 * H), lapis, -0.006 * H, -0.064 * H, side * 0.065 * H);
  }
  // Rear tail
  addMesh(root, new THREE.CylinderGeometry(0.026 * H, 0.016 * H, 0.10 * H, 8), lapis, -0.056 * H, -0.036 * H, 0);
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0, 0.072 * H, 0), object: root };
}

/** Classic everyday Egyptian linen headcloth (khat) draped back over the crown and nape. */
function buildKhat(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-khat';
  const linen = mat(accent ?? 0xf2ead7, 0.86, 0.02);
  const fillet = mat(0xc9963e, 0.42, 0.55);
  // Smooth linen dome covering the scalp
  addMesh(root, new THREE.SphereGeometry(0.064 * H, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), linen);
  // Golden/ochre brow fillet band
  const band = addMesh(root, new THREE.TorusGeometry(0.062 * H, 0.0055 * H, 8, 20), fillet, 0, 0.006 * H, 0);
  band.rotation.x = Math.PI / 2;
  // Soft draped rear bag/tail hanging behind the neck
  const drape = addMesh(root, new THREE.CylinderGeometry(0.044 * H, 0.032 * H, 0.095 * H, 12), linen, -0.046 * H, -0.030 * H, 0);
  drape.rotation.z = 0.28;
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0, 0.072 * H, 0), object: root };
}

/** Ancient Egyptian pleated white linen wrap-around kilt (shendyt) with gold belt & front apron. */
function buildShendyt(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-shendyt';
  const linen = mat(0xf4ede0, 0.86, 0.02, { side: THREE.DoubleSide });
  const beltMat = mat(accent ?? 0xd8a836, 0.36, 0.68);
  const lapis = mat(0x1f3f7a, 0.55, 0.18);
  // Gilded waistband around the hips
  const belt = addMesh(root, new THREE.CylinderGeometry(0.112 * H, 0.114 * H, 0.036 * H, 18), beltMat, 0, 0.025 * H, 0);
  belt.scale.set(0.82, 1, 1.06);
  // Pleated linen wrap kilt descending to the knees
  const skirt = addMesh(root, new THREE.CylinderGeometry(0.112 * H, 0.128 * H, 0.21 * H, 18, 1, true), linen, 0, -0.095 * H, 0);
  skirt.scale.set(0.82, 1, 1.06);
  // Ceremonial central front apron panel with lapis & gold trim
  addMesh(root, new THREE.BoxGeometry(0.016 * H, 0.22 * H, 0.062 * H), beltMat, 0.095 * H, -0.095 * H, 0);
  addMesh(root, new THREE.BoxGeometry(0.018 * H, 0.16 * H, 0.034 * H), lapis, 0.097 * H, -0.095 * H, 0);
  return { bone: 'Bip01_Pelvis', offset: new THREE.Vector3(0, -0.02 * H, 0), object: root };
}

/** Edo Japan woven conical sedge hat (kasa). */
function buildKasa(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-kasa';
  const straw = mat(accent ?? 0xc9a86b, 0.88, 0.02);
  const rim = mat(0x4a3520, 0.85, 0.02);
  addMesh(root, new THREE.ConeGeometry(0.155 * H, 0.068 * H, 20), straw, 0, 0.030 * H, 0);
  const ring = addMesh(root, new THREE.TorusGeometry(0.153 * H, 0.0045 * H, 6, 24), rim, 0, -0.003 * H, 0);
  ring.rotation.x = Math.PI / 2;
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(-0.004 * H, 0.092 * H, 0), object: root };
}

/** Wild West wide-brimmed Stetson cowboy hat. */
function buildStetson(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-stetson';
  const felt = mat(accent ?? 0x5c3d28, 0.88, 0.02);
  const band = mat(0x2a1b12, 0.65, 0.12);
  // Brim
  const brim = addMesh(root, new THREE.CylinderGeometry(0.122 * H, 0.126 * H, 0.008 * H, 20), felt, 0, 0, 0);
  brim.scale.set(1.12, 1, 0.92);
  // Pinched crown
  const crown = addMesh(root, new THREE.CylinderGeometry(0.052 * H, 0.062 * H, 0.064 * H, 16), felt, -0.003 * H, 0.034 * H, 0);
  crown.scale.set(1.1, 1, 0.88);
  // Hatband
  const hatband = addMesh(root, new THREE.CylinderGeometry(0.061 * H, 0.063 * H, 0.012 * H, 16), band, -0.003 * H, 0.009 * H, 0);
  hatband.scale.set(1.1, 1, 0.88);
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0.004 * H, 0.088 * H, 0), object: root };
}

/** Art Deco 1920s fedora with contrasting ribbon band. */
function buildFedora(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-fedora';
  const felt = mat(accent ?? 0x2c2e34, 0.82, 0.04);
  const ribbon = mat(0xc9a862, 0.55, 0.12);
  const brim = addMesh(root, new THREE.CylinderGeometry(0.098 * H, 0.102 * H, 0.007 * H, 20), felt);
  brim.scale.set(1.12, 1, 0.94);
  const crown = addMesh(root, new THREE.CylinderGeometry(0.050 * H, 0.060 * H, 0.054 * H, 16), felt, -0.002 * H, 0.028 * H, 0);
  crown.scale.set(1.1, 1, 0.9);
  const band = addMesh(root, new THREE.CylinderGeometry(0.059 * H, 0.061 * H, 0.012 * H, 16), ribbon, -0.002 * H, 0.009 * H, 0);
  band.scale.set(1.1, 1, 0.9);
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0.004 * H, 0.086 * H, 0), object: root };
}

/** Viking Norse iron spangenhelm with nasal guard and brow rim. */
function buildVikingHelm(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-viking-helm';
  const iron = mat(0x5c636b, 0.42, 0.78);
  const trim = mat(accent ?? 0x9e7d43, 0.38, 0.72);
  addMesh(root, new THREE.SphereGeometry(0.063 * H, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), iron);
  const rim = addMesh(root, new THREE.TorusGeometry(0.063 * H, 0.006 * H, 8, 20), trim, 0, 0.002 * H, 0);
  rim.rotation.x = Math.PI / 2;
  // Cross-crown reinforcement strap
  const band = addMesh(root, new THREE.TorusGeometry(0.064 * H, 0.005 * H, 6, 16, Math.PI), trim);
  band.rotation.z = 0;
  // Nasal guard
  addMesh(root, new THREE.BoxGeometry(0.010 * H, 0.034 * H, 0.014 * H), iron, 0.063 * H, -0.010 * H, 0);
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0, 0.072 * H, 0), object: root };
}

/** Medieval Europe cloth hood / chaperon. */
function buildMedievalHood(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-medieval-hood';
  const wool = mat(accent ?? 0x5c3024, 0.92, 0.02);
  addMesh(root, new THREE.SphereGeometry(0.068 * H, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65), wool, -0.004 * H, 0, 0);
  // Pointed liripipe tail hanging back
  const tail = addMesh(root, new THREE.ConeGeometry(0.036 * H, 0.11 * H, 10), wool, -0.068 * H, -0.012 * H, 0);
  tail.rotation.z = 1.25;
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0, 0.070 * H, 0), object: root };
}

/** Medieval kettle / sallet steel helmet. */
function buildMedievalHelm(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-medieval-helm';
  const steel = mat(accent ?? 0x767d85, 0.35, 0.82);
  addMesh(root, new THREE.SphereGeometry(0.062 * H, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.54), steel);
  const brim = addMesh(root, new THREE.ConeGeometry(0.105 * H, 0.024 * H, 18, 1, true), steel, 0, -0.004 * H, 0);
  brim.material = mat(accent ?? 0x767d85, 0.35, 0.82, { side: THREE.DoubleSide });
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0, 0.076 * H, 0), object: root };
}

/** WW2 olive-drab steel M1 combat helmet. */
function buildWw2Helmet(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-ww2-helmet';
  const olive = mat(accent ?? 0x4b553a, 0.72, 0.18);
  const strap = mat(0x3a3224, 0.85, 0.05);
  const dome = addMesh(root, new THREE.SphereGeometry(0.065 * H, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), olive);
  dome.scale.set(1.06, 0.96, 1.0);
  const rim = addMesh(root, new THREE.TorusGeometry(0.066 * H, 0.005 * H, 6, 20), olive, 0, -0.002 * H, 0);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1.06, 1.0, 1);
  const band = addMesh(root, new THREE.TorusGeometry(0.065 * H, 0.004 * H, 6, 20), strap, 0, 0.012 * H, 0);
  band.rotation.x = Math.PI / 2;
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0, 0.074 * H, 0), object: root };
}

/** WW2 peaked officer / garrison cap. */
function buildGarrisonCap(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-garrison-cap';
  const wool = mat(accent ?? 0x4d533d, 0.85, 0.04);
  const visor = mat(0x1b1c1f, 0.32, 0.15);
  const crown = addMesh(root, new THREE.CylinderGeometry(0.074 * H, 0.060 * H, 0.038 * H, 16), wool, -0.004 * H, 0.022 * H, 0);
  crown.scale.set(1.12, 1, 0.94);
  const peak = addMesh(root, new THREE.CylinderGeometry(0.052 * H, 0.055 * H, 0.006 * H, 12, 1, false, -Math.PI * 0.45, Math.PI * 0.9), visor, 0.044 * H, 0.002 * H, 0);
  peak.rotation.z = -0.18;
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0.004 * H, 0.084 * H, 0), object: root };
}

/** Polynesian Island woven tropical flower crown (haku lei). */
function buildLeiCrown(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-lei-crown';
  const leaf = mat(0x3b7a3a, 0.8, 0.02);
  const flowerA = mat(accent ?? 0xf05d78, 0.72, 0.02);
  const flowerB = mat(0xf6d34a, 0.72, 0.02);
  const ring = addMesh(root, new THREE.TorusGeometry(0.060 * H, 0.007 * H, 8, 22), leaf);
  ring.rotation.x = Math.PI / 2;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    addMesh(
      root,
      new THREE.SphereGeometry(0.011 * H, 8, 6),
      i % 2 === 0 ? flowerA : flowerB,
      Math.cos(a) * 0.062 * H,
      0.004 * H,
      Math.sin(a) * 0.062 * H,
    );
  }
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0.002 * H, 0.082 * H, 0), object: root };
}

/** Cyberpunk 2099 glowing wrap-around AR visor. */
function buildCyberVisor(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-cyber-visor';
  const frame = mat(0x161922, 0.35, 0.75);
  const glowColor = accent ?? 0x00f0ff;
  const lens = mat(glowColor, 0.15, 0.4, {
    emissive: new THREE.Color(glowColor),
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.88,
  });
  // Curved visor shield across the eyes
  const shield = addMesh(root, new THREE.CylinderGeometry(0.064 * H, 0.064 * H, 0.026 * H, 16, 1, true, -Math.PI * 0.38, Math.PI * 0.76), lens, -0.052 * H, 0, 0);
  shield.rotation.y = Math.PI / 2;
  // Side temple arms
  for (const side of [-1, 1]) {
    addMesh(root, new THREE.BoxGeometry(0.075 * H, 0.010 * H, 0.008 * H), frame, -0.028 * H, 0, side * 0.060 * H);
  }
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0.056 * H, 0.048 * H, 0), object: root };
}

/** Abyssal Reef brass & glass deep-sea diving helmet. */
function buildDiveHelmet(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-dive-helmet';
  const brass = mat(accent ?? 0xb88b3b, 0.32, 0.82);
  const glass = mat(0x66d9ef, 0.12, 0.15, {
    emissive: new THREE.Color(0x0b4a62),
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.72,
  });
  addMesh(root, new THREE.SphereGeometry(0.076 * H, 16, 12), brass);
  // Front viewport
  const port = addMesh(root, new THREE.CylinderGeometry(0.036 * H, 0.036 * H, 0.018 * H, 14), brass, 0.068 * H, 0, 0);
  port.rotation.z = Math.PI / 2;
  const lens = addMesh(root, new THREE.CylinderGeometry(0.028 * H, 0.028 * H, 0.020 * H, 14), glass, 0.070 * H, 0, 0);
  lens.rotation.z = Math.PI / 2;
  // Neck collar ring
  const collar = addMesh(root, new THREE.TorusGeometry(0.068 * H, 0.012 * H, 8, 18), brass, 0, -0.064 * H, 0);
  collar.rotation.x = Math.PI / 2;
  return { bone: 'Bip01_Head', offset: new THREE.Vector3(0.004 * H, 0.048 * H, 0), object: root };
}

/** Roman / Greek draped shoulder toga sash across chest and back. */
function buildTogaDrape(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-toga-drape';
  const cloth = mat(accent ?? 0x8b2439, 0.88, 0.02);
  const trim = mat(0xd4af37, 0.45, 0.55);
  // Diagonal sash across chest & back
  const sash = addMesh(root, new THREE.TorusGeometry(0.125 * H, 0.022 * H, 8, 22), cloth, 0, 0.008 * H, 0);
  sash.scale.set(0.72, 1.15, 0.95);
  sash.rotation.y = Math.PI / 2;
  sash.rotation.x = 0.52;
  // Left-shoulder drape fold
  const fold = addMesh(root, new THREE.BoxGeometry(0.145 * H, 0.032 * H, 0.065 * H), cloth, -0.012 * H, 0.088 * H, -0.072 * H);
  fold.rotation.z = -0.15;
  addMesh(root, new THREE.BoxGeometry(0.148 * H, 0.009 * H, 0.068 * H), trim, -0.012 * H, 0.104 * H, -0.072 * H);
  return { bone: 'Bip01_Spine2', offset: new THREE.Vector3(0, 0.01 * H, 0), object: root };
}

/** Fur-trimmed or wool shoulder cloak (Viking Norse, Medieval Europe). */
function buildCloak(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-cloak';
  const cloth = mat(accent ?? 0x3b4856, 0.92, 0.02);
  const fur = mat(0x5c4a3a, 0.95, 0.01);
  // Shoulder mantle
  const mantle = addMesh(root, new THREE.CylinderGeometry(0.095 * H, 0.142 * H, 0.055 * H, 16, 1, true), fur, -0.008 * H, 0.076 * H, 0);
  mantle.material = mat(0x5c4a3a, 0.95, 0.01, { side: THREE.DoubleSide });
  mantle.scale.set(0.78, 1, 1.12);
  // Hanging back cape panel
  const cape = addMesh(root, new THREE.BoxGeometry(0.016 * H, 0.34 * H, 0.215 * H), cloth, -0.088 * H, -0.105 * H, 0);
  cape.rotation.z = -0.09;
  return { bone: 'Bip01_Spine2', offset: new THREE.Vector3(0, 0.015 * H, 0), object: root };
}

/** Wild West woven frontier poncho draped over shoulders. */
function buildPoncho(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-poncho';
  const base = mat(accent ?? 0x8f4328, 0.92, 0.02);
  const stripe = mat(0xe2c78a, 0.88, 0.02);
  const body = addMesh(root, new THREE.CylinderGeometry(0.092 * H, 0.165 * H, 0.16 * H, 14, 1, true), base, 0, 0.018 * H, 0);
  body.material = mat(accent ?? 0x8f4328, 0.92, 0.02, { side: THREE.DoubleSide });
  body.scale.set(0.84, 1, 1.1);
  const band = addMesh(root, new THREE.CylinderGeometry(0.150 * H, 0.163 * H, 0.026 * H, 14, 1, true), stripe, 0, -0.044 * H, 0);
  band.material = mat(0xe2c78a, 0.88, 0.02, { side: THREE.DoubleSide });
  band.scale.set(0.84, 1, 1.1);
  return { bone: 'Bip01_Spine2', offset: new THREE.Vector3(0, 0.02 * H, 0), object: root };
}

/** Edo Japan obi waist sash & haori collar trim. */
function buildHaoriSash(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-haori-sash';
  const sash = mat(accent ?? 0x8c2424, 0.82, 0.06);
  const cord = mat(0xd8b24c, 0.55, 0.35);
  const obi = addMesh(root, new THREE.CylinderGeometry(0.104 * H, 0.106 * H, 0.068 * H, 16), sash, 0, -0.095 * H, 0);
  obi.scale.set(0.78, 1, 1.05);
  const obijime = addMesh(root, new THREE.TorusGeometry(0.106 * H, 0.006 * H, 6, 20), cord, 0, -0.095 * H, 0);
  obijime.rotation.x = Math.PI / 2;
  obijime.scale.set(0.78, 1.05, 1);
  // Rear obi musubi knot
  addMesh(root, new THREE.BoxGeometry(0.032 * H, 0.064 * H, 0.088 * H), sash, -0.086 * H, -0.095 * H, 0);
  return { bone: 'Bip01_Spine2', offset: new THREE.Vector3(0, 0, 0), object: root };
}

/** Polynesian Island tropical flower lei garland around neck and chest. */
function buildLei(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-lei';
  const flowerA = mat(accent ?? 0xf05d78, 0.72, 0.02);
  const flowerB = mat(0xfbf5e6, 0.72, 0.02);
  const leaf = mat(0x3a7d3c, 0.82, 0.02);
  const count = 16;
  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    const x = Math.cos(t) * 0.082 * H;
    const z = Math.sin(t) * 0.072 * H;
    const y = 0.072 * H - Math.max(0, Math.cos(t)) * 0.075 * H;
    addMesh(root, new THREE.SphereGeometry(0.014 * H, 8, 6), i % 3 === 0 ? leaf : i % 2 === 0 ? flowerA : flowerB, x, y, z);
  }
  return { bone: 'Bip01_Spine2', offset: new THREE.Vector3(0.008 * H, 0.015 * H, 0), object: root };
}

/** Ancient Egyptian broad beaded usekh collar. */
function buildUsekh(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-usekh';
  const gold = mat(accent ?? 0xd8a836, 0.35, 0.72);
  const turquoise = mat(0x2898a8, 0.45, 0.25);
  const outer = addMesh(root, new THREE.CylinderGeometry(0.072 * H, 0.125 * H, 0.042 * H, 18, 1, true), gold, 0.004 * H, 0.078 * H, 0);
  outer.material = mat(accent ?? 0xd8a836, 0.35, 0.72, { side: THREE.DoubleSide });
  outer.scale.set(0.84, 1, 1.06);
  const inner = addMesh(root, new THREE.TorusGeometry(0.098 * H, 0.008 * H, 6, 20), turquoise, 0.004 * H, 0.068 * H, 0);
  inner.rotation.x = Math.PI / 2;
  inner.scale.set(0.84, 1.06, 1);
  return { bone: 'Bip01_Spine2', offset: new THREE.Vector3(0, 0.015 * H, 0), object: root };
}

/** WW2 canvas field pack & webbing straps. */
function buildFieldPack(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-field-pack';
  const canvas = mat(accent ?? 0x6b6647, 0.88, 0.04);
  const strap = mat(0x4a4532, 0.85, 0.05);
  addMesh(root, new THREE.BoxGeometry(0.078 * H, 0.185 * H, 0.145 * H), canvas, -0.095 * H, 0.0, 0);
  // Rolled blanket on top
  const roll = addMesh(root, new THREE.CylinderGeometry(0.024 * H, 0.024 * H, 0.165 * H, 10), strap, -0.092 * H, 0.106 * H, 0);
  roll.rotation.x = Math.PI / 2;
  // Shoulder straps
  for (const side of [-1, 1]) {
    addMesh(root, new THREE.BoxGeometry(0.155 * H, 0.016 * H, 0.022 * H), strap, -0.012 * H, 0.088 * H, side * 0.058 * H);
  }
  return { bone: 'Bip01_Spine2', offset: new THREE.Vector3(0, 0, 0), object: root };
}

/** Cyberpunk 2099 high glowing tech-collar & spine power cell. */
function buildCyberCollar(accent?: number): WearableMount {
  const root = new THREE.Group();
  root.name = 'acc-cyber-collar';
  const shell = mat(0x1b1e28, 0.38, 0.72);
  const glowColor = accent ?? 0xff2a85;
  const neon = mat(glowColor, 0.2, 0.3, {
    emissive: new THREE.Color(glowColor),
    emissiveIntensity: 1.1,
  });
  // High upturned collar around back/sides of neck
  const collar = addMesh(root, new THREE.CylinderGeometry(0.082 * H, 0.088 * H, 0.058 * H, 16, 1, true, Math.PI * 0.35, Math.PI * 1.3), shell, -0.008 * H, 0.105 * H, 0);
  collar.material = mat(0x1b1e28, 0.38, 0.72, { side: THREE.DoubleSide });
  const trim = addMesh(root, new THREE.TorusGeometry(0.082 * H, 0.005 * H, 6, 18, Math.PI * 1.3), neon, -0.008 * H, 0.132 * H, 0);
  trim.rotation.x = Math.PI / 2;
  trim.rotation.z = Math.PI * 0.35;
  // Spine cyber-pack
  addMesh(root, new THREE.BoxGeometry(0.036 * H, 0.16 * H, 0.075 * H), shell, -0.086 * H, -0.01 * H, 0);
  addMesh(root, new THREE.BoxGeometry(0.012 * H, 0.11 * H, 0.016 * H), neon, -0.104 * H, -0.01 * H, 0);
  return { bone: 'Bip01_Spine2', offset: new THREE.Vector3(0, 0.005 * H, 0), object: root };
}

const BUILDERS: Record<CultureAccessoryId, (accent?: number) => WearableMount> = {
  laurel: buildLaurel,
  galea: buildGalea,
  'corinthian-helm': buildCorinthianHelm,
  nemes: buildNemes,
  khat: buildKhat,
  shendyt: buildShendyt,
  kasa: buildKasa,
  stetson: buildStetson,
  fedora: buildFedora,
  'viking-helm': buildVikingHelm,
  'medieval-hood': buildMedievalHood,
  'medieval-helm': buildMedievalHelm,
  'ww2-helmet': buildWw2Helmet,
  'garrison-cap': buildGarrisonCap,
  'lei-crown': buildLeiCrown,
  'cyber-visor': buildCyberVisor,
  'dive-helmet': buildDiveHelmet,
  'toga-drape': buildTogaDrape,
  cloak: buildCloak,
  poncho: buildPoncho,
  'haori-sash': buildHaoriSash,
  lei: buildLei,
  usekh: buildUsekh,
  'field-pack': buildFieldPack,
  'cyber-collar': buildCyberCollar,
};

/** Builds a procedural bone-mounted 3D wearable accessory. */
export function createAccessory(id: CultureAccessoryId, accentColor?: number): WearableMount {
  return BUILDERS[id](accentColor);
}

/** Disposes all geometries and materials inside a wearable accessory group and detaches it. */
export function disposeWearable(object: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  object.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    if (Array.isArray(node.material)) {
      for (const m of node.material) materials.add(m);
    } else if (node.material) {
      materials.add(node.material);
    }
  });
  for (const m of materials) m.dispose();
  object.removeFromParent();
}
