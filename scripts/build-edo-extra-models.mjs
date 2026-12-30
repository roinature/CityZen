#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for Edo Japan (dlc/edo-japan).
 */
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  THREE, mat, addBox, addCyl, addCone, addGableRoof, addHipRoof, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/edo-japan/models');

const M = {
  cedar: mat(0x6e4a2e, { roughness: 0.88 }),
  cedarDark: mat(0x3b2618, { roughness: 0.9 }),
  plaster: mat(0xf0eadc, { roughness: 0.86 }),
  tile: mat(0x3a404a, { roughness: 0.82, metalness: 0.08 }),
  vermilion: mat(0xc43222, { roughness: 0.68 }),
  indigo: mat(0x243b5c, { roughness: 0.8 }),
  gold: mat(0xd8a836, { roughness: 0.34, metalness: 0.76 }),
  stone: mat(0x7c7e80, { roughness: 0.92 }),
  stoneDark: mat(0x525558, { roughness: 0.94 }),
  moss: mat(0x4c6e3b, { roughness: 0.94 }),
  sakura: mat(0xe8a0b2, { roughness: 0.88 }),
  shoji: mat(0xf6eed6, { roughness: 0.72, emissive: 0xffd27a, emissiveIntensity: 0.25 }),
};

function addEdoRoof(g, w, h, d, x, y, z) {
  addHipRoof(g, w, h, d, M.tile, x, y, z);
  addBox(g, w * 0.72, 0.28, 0.32, M.tile, x, y + h - 0.15, z);
}

function buildEdoWatchpost() {
  const g = new THREE.Group();
  g.name = 'edo-watchpost';
  addBox(g, 10.8, 0.4, 10.8, M.stoneDark, 0, 0, 0);
  addBox(g, 8.0, 3.6, 7.2, M.plaster, 0, 0.4, -0.6);
  addBox(g, 8.2, 1.4, 7.4, M.cedarDark, 0, 0.4, -0.6);
  addEdoRoof(g, 9.6, 2.6, 8.8, 0, 4.0, -0.6);
  // Indigo noren curtain & watch lantern post
  addBox(g, 3.2, 1.2, 0.15, M.indigo, 0, 2.0, 3.1);
  addCyl(g, 0.14, 0.16, 3.4, M.cedarDark, 3.6, 0.4, 3.6, 8);
  addBox(g, 0.65, 0.85, 0.65, M.shoji, 3.6, 3.4, 3.6);
  return g;
}

function buildEdoMagistrateHq() {
  const g = new THREE.Group();
  g.name = 'edo-magistrate-hq';
  addBox(g, 17, 0.6, 17, M.stone, 0, 0, 0);
  // Two-tiered fortified Edo yashiki magistrate compound
  addBox(g, 14.2, 4.2, 10.6, M.plaster, 0, 0.6, -1.6);
  addBox(g, 14.4, 1.6, 10.8, M.stoneDark, 0, 0.6, -1.6);
  addEdoRoof(g, 16.0, 2.8, 12.2, 0, 4.8, -1.6);
  addBox(g, 8.2, 3.4, 6.2, M.plaster, 0, 6.8, -1.6);
  addEdoRoof(g, 9.8, 2.4, 7.8, 0, 10.2, -1.6);
  // Nagayamon gatehouse in front
  addBox(g, 12.0, 2.8, 2.2, M.cedarDark, 0, 0.6, 6.0);
  addGableRoof(g, 13.0, 1.6, 3.0, M.tile, 0, 3.4, 6.0);
  return g;
}

function buildEdoPrison() {
  const g = new THREE.Group();
  g.name = 'edo-prison';
  addBox(g, 11.4, 0.4, 11.4, M.stoneDark, 0, 0, 0);
  // High plaster-and-tile perimeter wall + timber lattice detention hall
  addBox(g, 10.4, 2.6, 0.5, M.plaster, 0, 0.4, -5.0);
  addBox(g, 0.5, 2.6, 10.4, M.plaster, -5.0, 0.4, 0);
  addBox(g, 0.5, 2.6, 10.4, M.plaster, 5.0, 0.4, 0);
  addBox(g, 7.2, 3.6, 6.2, M.cedarDark, 0, 0.4, -0.4);
  addEdoRoof(g, 8.4, 2.2, 7.4, 0, 4.0, -0.4);
  return g;
}

function buildEdoLibrary() {
  const g = new THREE.Group();
  g.name = 'edo-library';
  addBox(g, 11.4, 0.4, 11.4, M.stone, 0, 0, 0);
  // Thick-walled whitewashed fireproof kura manuscript archive
  addBox(g, 8.4, 5.0, 7.2, M.plaster, 0, 0.4, -0.6);
  addBox(g, 8.6, 1.4, 7.4, M.stoneDark, 0, 0.4, -0.6);
  addGableRoof(g, 9.6, 2.8, 8.6, M.tile, 0, 5.4, -0.6);
  addBox(g, 2.6, 2.8, 0.35, M.cedarDark, 0, 0.4, 3.1);
  return g;
}

function buildShogunateHall() {
  const g = new THREE.Group();
  g.name = 'shogunate-hall';
  addBox(g, 17.5, 0.8, 17.5, M.stone, 0, 0, 0);
  // Three-tiered Edo castle palace council hall with gold shachihoko ridge finials
  addBox(g, 14.4, 4.0, 11.2, M.plaster, 0, 0.8, -1.0);
  addEdoRoof(g, 16.4, 2.6, 13.0, 0, 4.8, -1.0);
  addBox(g, 10.4, 3.4, 8.0, M.plaster, 0, 6.8, -1.0);
  addEdoRoof(g, 12.2, 2.4, 9.6, 0, 10.2, -1.0);
  addBox(g, 6.2, 2.8, 4.8, M.plaster, 0, 12.0, -1.0);
  addEdoRoof(g, 7.8, 2.2, 6.4, 0, 14.8, -1.0);
  addBox(g, 0.5, 1.2, 0.5, M.gold, -2.4, 16.8, -1.0);
  addBox(g, 0.5, 1.2, 0.5, M.gold, 2.4, 16.8, -1.0);
  return g;
}

function buildGrandTorii() {
  const g = new THREE.Group();
  g.name = 'grand-torii';
  addBox(g, 11.2, 0.35, 11.2, M.moss, 0, 0, 0);
  addBox(g, 3.8, 0.15, 11.0, M.stone, 0, 0.35, 0);
  // Monumental vermilion Torii gate
  addCyl(g, 0.48, 0.56, 7.6, M.vermilion, -3.2, 0.35, 0, 12);
  addCyl(g, 0.48, 0.56, 7.6, M.vermilion, 3.2, 0.35, 0, 12);
  addBox(g, 9.6, 0.72, 0.9, M.vermilion, 0, 7.6, 0);
  addBox(g, 10.4, 0.35, 1.1, M.tile, 0, 8.3, 0);
  addBox(g, 7.6, 0.48, 0.55, M.vermilion, 0, 6.0, 0);
  addBox(g, 1.1, 1.3, 0.3, M.gold, 0, 6.3, 0);
  // Flanking sakura trees
  for (const sx of [-4.4, 4.4]) {
    addCyl(g, 0.2, 0.28, 2.8, M.cedarDark, sx, 0.35, -3.4, 8);
    addCone(g, 1.8, 2.2, M.sakura, sx, 2.8, -3.4, 10);
  }
  return g;
}

function buildEdoHarbor() {
  const g = new THREE.Group();
  g.name = 'edo-harbor';
  addDockPier(g, 16, 16, M.cedar, M.cedarDark, 1.4);
  // Twin Edo bay rice-bale warehouses (kura) + lighthouse lantern tower
  addBox(g, 10.6, 4.4, 6.2, M.plaster, -2.0, 1.4, -3.6);
  addGableRoof(g, 11.6, 2.6, 7.2, M.tile, -2.0, 5.8, -3.6);
  // Wooden harbor beacon lantern
  addBox(g, 2.4, 5.2, 2.4, M.cedarDark, 5.2, 1.4, 3.4);
  addBox(g, 1.8, 1.4, 1.8, M.shoji, 5.2, 6.6, 3.4);
  addEdoRoof(g, 3.2, 1.6, 3.2, 5.2, 8.0, 3.4);
  return g;
}

function buildKampoClinic() {
  const g = new THREE.Group();
  g.name = 'kampo-clinic';
  addBox(g, 11.0, 0.4, 11.0, M.stone, 0, 0, 0);
  addBox(g, 8.4, 3.6, 7.4, M.plaster, 0, 0.4, -0.6);
  addBox(g, 4.8, 2.4, 0.2, M.shoji, 0, 0.8, 3.15);
  addEdoRoof(g, 9.8, 2.6, 8.8, 0, 4.0, -0.6);
  addBox(g, 6.8, 0.2, 2.4, M.moss, 0, 0.4, 4.2);
  return g;
}

function buildTempleCemetery() {
  const g = new THREE.Group();
  g.name = 'temple-cemetery';
  addBox(g, 12.0, 0.35, 12.0, M.moss, 0, 0, 0);
  // Small wooden temple bell pavilion + rows of vertical stone stupa markers
  addBox(g, 4.4, 3.2, 4.4, M.cedarDark, -2.8, 0.35, -2.6);
  addEdoRoof(g, 5.6, 2.2, 5.6, -2.8, 3.55, -2.6);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      addBox(g, 0.55, 1.4, 0.45, M.stone, 1.4 + c * 1.6, 0.35, -2.8 + r * 2.6);
    }
  }
  return g;
}

function buildUkiyoeGallery() {
  const g = new THREE.Group();
  g.name = 'ukiyoe-gallery';
  addBox(g, 11.4, 0.4, 11.4, M.stone, 0, 0, 0);
  // Vermilion-trimmed Edo art pavilion overlooking a moss garden
  addBox(g, 9.0, 4.2, 6.8, M.plaster, 0, 0.4, -1.2);
  addBox(g, 9.2, 0.45, 7.0, M.vermilion, 0, 4.2, -1.2);
  addEdoRoof(g, 10.6, 2.8, 8.4, 0, 4.65, -1.2);
  addBox(g, 5.4, 2.2, 0.2, M.shoji, 0, 1.0, 2.25);
  addBox(g, 8.0, 0.2, 2.8, M.moss, 0, 0.4, 3.8);
  return g;
}

function buildEdoDock() {
  const g = new THREE.Group();
  g.name = 'edo-dock';
  addDockPier(g, 11.5, 11.5, M.cedar, M.cedarDark, 1.3);
  addBox(g, 5.4, 3.0, 4.2, M.cedar, -2.2, 1.3, -2.8);
  addGableRoof(g, 6.2, 2.0, 5.0, M.tile, -2.2, 4.3, -2.8);
  // Indigo banners & mooring posts
  addCyl(g, 0.12, 0.14, 3.2, M.cedarDark, 3.6, 1.3, 2.4, 6);
  addBox(g, 0.9, 1.8, 0.1, M.indigo, 3.6, 2.4, 2.4);
  return g;
}

/** Combine Bob's detailed parts into the six existing city batch slots. */
async function buildEdoMachiyaShop(out) {
  const work = await mkdtemp(path.join(os.tmpdir(), 'cityzen-machiya-'));
  try {
    const raw = path.join(work, 'machiya.glb');
    execFileSync('bob', ['eval', '-q', '--scene', '--out', raw, path.join(OUT, 'edo-machiya-shop.pipe')]);
    const bytes = await readFile(raw);
    const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    scene.updateMatrixWorld(true);
    const groups = [[], [], [], [], [], []];
    const slot = name => {
      if (['plinth', 'foundation'].includes(name)) return 0;
      if (['upper_plaster'].includes(name)) return 2;
      if (['roof', 'eave'].includes(name)) return 3;
      if (['shoji_front', 'upper_window', 'door_panel'].includes(name)) return 4;
      if (['awning', 'noren_header', 'noren_panels'].includes(name)) return 5;
      return 1;
    };
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const geometry = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
      geometry.applyMatrix4(child.matrixWorld);
      const color = child.material.color;
      const count = geometry.getAttribute('position').count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) colors.set([color.r, color.g, color.b], i * 3);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      groups[slot(child.name)].push(geometry);
    });
    if (groups.some(parts => parts.length === 0)) throw new Error('Bob machiya is missing a material group');
    const result = new THREE.Group();
    result.name = 'edo-machiya-shop';
    const materials = [M.stoneDark, M.cedarDark, M.plaster, M.tile, M.shoji, M.indigo];
    groups.forEach((parts, i) => {
      const base = materials[i];
      const material = new THREE.MeshStandardMaterial({
        name: ['stone', 'cedar', 'plaster', 'tile', 'shoji', 'indigo'][i],
        color: 0xffffff, vertexColors: true, roughness: base.roughness, metalness: base.metalness,
        emissive: i === 4 ? 0xffd27a : 0x000000, emissiveIntensity: i === 4 ? 0.12 : 0,
      });
      result.add(new THREE.Mesh(mergeGeometries(parts), material));
    });
    await exportGLB(result, out);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

function buildEdoMarketHall() {
  const g = new THREE.Group();
  g.name = 'edo-market-hall';
  addBox(g, 16.5, 0.4, 16.5, M.stoneDark, 0, 0, 0);
  // Two-story Nihonbashi merchant arcade
  addBox(g, 14.2, 5.6, 8.8, M.plaster, 0, 0.4, -2.2);
  addBox(g, 14.4, 2.4, 9.0, M.cedarDark, 0, 0.4, -2.2);
  addEdoRoof(g, 16.0, 3.2, 10.4, 0, 6.0, -2.2);
  // Row of glowing lanterns & noren stalls out front
  for (const sx of [-4.4, 0, 4.4]) {
    addBox(g, 3.2, 1.0, 1.6, M.cedar, sx, 0.4, 4.8);
    addBox(g, 3.4, 0.2, 2.0, sx === 0 ? M.vermilion : M.indigo, sx, 2.8, 4.8);
  }
  return g;
}

function buildEdoWorkshop() {
  const g = new THREE.Group();
  g.name = 'edo-workshop';
  addBox(g, 10.8, 0.35, 10.8, M.stoneDark, 0, 0, 0);
  addBox(g, 8.0, 3.6, 7.6, M.cedar, -0.8, 0.35, -0.6);
  addGableRoof(g, 9.0, 2.4, 8.6, M.tile, -0.8, 3.95, -0.6);
  // Tall wooden smoke vent chimney
  addBox(g, 1.6, 5.8, 1.6, M.cedarDark, 3.4, 0.35, -1.6);
  addBox(g, 2.2, 0.6, 2.2, M.tile, 3.4, 6.15, -1.6);
  return g;
}

function buildEdoKuraBrewery() {
  const g = new THREE.Group();
  g.name = 'edo-kura-brewery';
  addBox(g, 16.5, 0.4, 16.5, M.stoneDark, 0, 0, 0);
  // Paired whitewashed kura storehouses + sake cask yard
  addBox(g, 13.8, 5.4, 7.2, M.plaster, 0, 0.4, -3.2);
  addBox(g, 14.0, 1.8, 7.4, M.cedarDark, 0, 0.4, -3.2);
  addGableRoof(g, 15.0, 3.0, 8.4, M.tile, 0, 5.8, -3.2);
  for (const bx of [-4.2, -2.6, 2.6, 4.2]) {
    addCyl(g, 0.65, 0.65, 1.4, M.cedar, bx, 0.4, 4.4, 10);
  }
  return g;
}

const MODELS = [
  ['edo-watchpost.glb', buildEdoWatchpost],
  ['edo-magistrate-hq.glb', buildEdoMagistrateHq],
  ['edo-prison.glb', buildEdoPrison],
  ['edo-library.glb', buildEdoLibrary],
  ['shogunate-hall.glb', buildShogunateHall],
  ['grand-torii.glb', buildGrandTorii],
  ['edo-harbor.glb', buildEdoHarbor],
  ['kampo-clinic.glb', buildKampoClinic],
  ['temple-cemetery.glb', buildTempleCemetery],
  ['ukiyoe-gallery.glb', buildUkiyoeGallery],
  ['edo-dock.glb', buildEdoDock],
  ['edo-machiya-shop.glb', null],
  ['edo-market-hall.glb', buildEdoMarketHall],
  ['edo-workshop.glb', buildEdoWorkshop],
  ['edo-kura-brewery.glb', buildEdoKuraBrewery],
];

for (const [file, fn] of MODELS) {
  if (fn) await exportGLB(fn(), path.join(OUT, file));
  else await buildEdoMachiyaShop(path.join(OUT, file));
  console.log(`Built dlc/edo-japan/models/${file}`);
}
