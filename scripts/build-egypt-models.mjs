#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    result = null;
    onloadend = null;
    readAsArrayBuffer(blob) {
      void blob.arrayBuffer().then(buf => {
        this.result = buf;
        this.onloadend?.();
      });
    }
  };
}

const OUT_DIR = path.resolve('dlc/age-of-pyramids/models');

const MAT = {
  limestone: new THREE.MeshStandardMaterial({ color: 0xe3d1a7, roughness: 0.85, metalness: 0.03 }),
  limestoneDark: new THREE.MeshStandardMaterial({ color: 0xc8b282, roughness: 0.9, metalness: 0.04 }),
  sandstone: new THREE.MeshStandardMaterial({ color: 0xd4b483, roughness: 0.88, metalness: 0.02 }),
  mudbrick: new THREE.MeshStandardMaterial({ color: 0xc29c6e, roughness: 0.92, metalness: 0.01 }),
  whitewash: new THREE.MeshStandardMaterial({ color: 0xeee4ce, roughness: 0.82, metalness: 0.02 }),
  granite: new THREE.MeshStandardMaterial({ color: 0x9c6e58, roughness: 0.72, metalness: 0.08 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xd9b048, roughness: 0.32, metalness: 0.65 }),
  lapis: new THREE.MeshStandardMaterial({ color: 0x1e4e79, roughness: 0.55, metalness: 0.15 }),
  turquoise: new THREE.MeshStandardMaterial({ color: 0x2d9ca8, roughness: 0.45, metalness: 0.1 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0x9e3229, roughness: 0.75, metalness: 0.05 }),
  timber: new THREE.MeshStandardMaterial({ color: 0x6e4829, roughness: 0.88, metalness: 0.02 }),
  reed: new THREE.MeshStandardMaterial({ color: 0xcab068, roughness: 0.92, metalness: 0.0 }),
  linen: new THREE.MeshStandardMaterial({ color: 0xf0e7d4, roughness: 0.88, metalness: 0.0 }),
  water: new THREE.MeshStandardMaterial({ color: 0x2496b5, roughness: 0.2, metalness: 0.1 }),
  palmTrunk: new THREE.MeshStandardMaterial({ color: 0x7b5838, roughness: 0.92, metalness: 0.0 }),
  palmLeaf: new THREE.MeshStandardMaterial({ color: 0x4c7a38, roughness: 0.86, metalness: 0.0 }),
  archVoid: new THREE.MeshStandardMaterial({ color: 0x362a1f, roughness: 0.95, metalness: 0.0 }),
  horseBay: new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.82, metalness: 0.02 }),
  horseCream: new THREE.MeshStandardMaterial({ color: 0xe2d4ba, roughness: 0.82, metalness: 0.02 }),
  mane: new THREE.MeshStandardMaterial({ color: 0x2c1d12, roughness: 0.9, metalness: 0.0 }),
};

function addBox(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addCyl(g, rTop, rBot, h, mat, x = 0, y = 0, z = 0, segs = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addPalm(g, x, y, z, scale = 1) {
  addCyl(g, 0.18 * scale, 0.28 * scale, 4.4 * scale, MAT.palmTrunk, x, y, z, 7);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const frond = new THREE.Mesh(new THREE.BoxGeometry(1.9 * scale, 0.14 * scale, 0.42 * scale), MAT.palmLeaf);
    frond.position.set(x + Math.cos(a) * 0.85 * scale, y + 4.35 * scale, z + Math.sin(a) * 0.85 * scale);
    frond.rotation.y = -a;
    frond.rotation.z = -0.35;
    g.add(frond);
  }
}

function addObelisk(g, x, y, z, h = 11.0, baseW = 1.1) {
  addBox(g, baseW * 1.5, 1.0, baseW * 1.5, MAT.limestoneDark, x, y, z);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(baseW * 0.36, baseW * 0.62, h, 4).rotateY(Math.PI / 4), MAT.granite);
  shaft.position.set(x, y + 1.0 + h / 2, z);
  g.add(shaft);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(baseW * 0.36, baseW * 0.9, 4).rotateY(Math.PI / 4), MAT.gold);
  tip.position.set(x, y + 1.0 + h + baseW * 0.45, z);
  g.add(tip);
}

/** 1. Mudbrick Courtyard House (Residential 3x3). */
function buildMudbrickHouse() {
  const g = new THREE.Group();
  g.name = 'egypt-mudbrick-house';
  addBox(g, 19.6, 0.35, 19.6, MAT.limestoneDark, 0, 0, 0);
  // Courtyard perimeter wall & main flat-roofed living quarters
  addBox(g, 18.4, 2.4, 1.2, MAT.mudbrick, 0, 0.35, 8.6);
  addBox(g, 1.2, 2.4, 16.4, MAT.mudbrick, -8.6, 0.35, 0);
  addBox(g, 1.2, 2.4, 16.4, MAT.mudbrick, 8.6, 0.35, 0);
  addBox(g, 18.4, 4.4, 7.8, MAT.mudbrick, 0, 0.35, -5.0);
  // Upper shaded roof terrace & wooden pergola
  addBox(g, 18.6, 0.45, 8.0, MAT.sandstone, 0, 4.75, -5.0);
  addBox(g, 8.4, 3.2, 5.4, MAT.whitewash, -4.0, 5.2, -5.2);
  for (const px of [1.5, 4.5, 7.5]) {
    addCyl(g, 0.14, 0.16, 2.8, MAT.timber, px, 5.2, -2.2, 6);
    addCyl(g, 0.14, 0.16, 2.8, MAT.timber, px, 5.2, -7.2, 6);
  }
  addBox(g, 6.8, 0.18, 5.6, MAT.reed, 4.5, 8.0, -4.7);
  // Painted turquoise doorway & windows
  addBox(g, 2.4, 2.8, 0.3, MAT.timber, 0, 0.35, 9.25);
  addBox(g, 3.0, 0.4, 0.4, MAT.turquoise, 0, 3.15, 9.25);
  addPalm(g, 5.0, 0.35, 4.5, 1.05);
  addPalm(g, -5.4, 0.35, 4.2, 0.9);
  return g;
}

/** 2. Scribe's Limestone Estate (Residential 3x3). */
function buildScribeEstate() {
  const g = new THREE.Group();
  g.name = 'egypt-scribe-estate';
  addBox(g, 20.0, 0.4, 20.0, MAT.limestoneDark, 0, 0, 0);
  addBox(g, 18.8, 4.8, 8.4, MAT.whitewash, 0, 0.4, -4.6);
  addBox(g, 19.2, 0.45, 8.8, MAT.lapis, 0, 5.2, -4.6);
  addBox(g, 19.4, 0.35, 9.0, MAT.gold, 0, 5.65, -4.6);
  // Front lotus-columned portico
  for (const cx of [-6.0, -2.0, 2.0, 6.0]) {
    addCyl(g, 0.26, 0.32, 4.6, MAT.limestone, cx, 0.4, 1.2, 10);
    addCyl(g, 0.45, 0.26, 0.55, MAT.turquoise, cx, 5.0, 1.2, 10);
  }
  addBox(g, 14.8, 0.55, 2.4, MAT.whitewash, 0, 5.55, 0.6);
  // Reflecting lotus pool in front garden
  addBox(g, 8.2, 0.4, 4.4, MAT.limestone, 0, 0.4, 5.8);
  addBox(g, 7.2, 0.12, 3.4, MAT.water, 0, 0.72, 5.8);
  addPalm(g, -6.8, 0.4, 6.2, 1.0);
  addPalm(g, 6.8, 0.4, 6.2, 1.0);
  return g;
}

/** 3. Nomarch's Villa (Grand Noble Estate, Residential 4x4). */
function buildNomarchVilla() {
  const g = new THREE.Group();
  g.name = 'egypt-nomarch-villa';
  addBox(g, 27.0, 0.5, 27.0, MAT.limestoneDark, 0, 0, 0);
  addBox(g, 22.0, 6.4, 10.6, MAT.whitewash, 0, 0.5, -6.2);
  addBox(g, 22.4, 0.5, 11.0, MAT.lapis, 0, 6.9, -6.2);
  addBox(g, 5.4, 4.6, 12.6, MAT.sandstone, -9.2, 0.5, 1.6);
  addBox(g, 5.4, 4.6, 12.6, MAT.sandstone, 9.2, 0.5, 1.6);
  // Central royal pool & palms
  addBox(g, 10.4, 0.45, 7.4, MAT.limestone, 0, 0.5, 5.6);
  addBox(g, 9.2, 0.14, 6.2, MAT.water, 0, 0.86, 5.6);
  for (const [px, pz] of [[-5.6, 10.4], [5.6, 10.4], [-5.6, 1.2], [5.6, 1.2]]) {
    addPalm(g, px, 0.5, pz, 1.15);
  }
  return g;
}

/** 4. Great Pyramid of Giza (TOUR_LANDMARK). */
function buildGreatPyramid() {
  const g = new THREE.Group();
  g.name = 'egypt-great-pyramid';
  addBox(g, 26.0, 0.6, 26.0, MAT.limestoneDark, 0, 0, 0);
  // Smooth golden limestone pyramid body
  const body = new THREE.Mesh(new THREE.ConeGeometry(16.8, 17.5, 4).rotateY(Math.PI / 4), MAT.limestone);
  body.position.set(0, 0.6 + 17.5 / 2, 0);
  g.add(body);
  // Gilded electrum pyramidion capstone
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.75, 4).rotateY(Math.PI / 4), MAT.gold);
  cap.position.set(0, 0.6 + 17.5 - 2.75 / 2 + 0.05, 0);
  g.add(cap);
  // Mortuary entrance chapel (+Z)
  addBox(g, 5.4, 2.8, 3.6, MAT.sandstone, 0, 0.6, 11.4);
  addBox(g, 2.0, 2.0, 0.3, MAT.archVoid, 0, 0.6, 13.25);
  return g;
}

/** 5. Step Pyramid Complex of Djoser (TOUR_STADIUM). */
function buildStepPyramid() {
  const g = new THREE.Group();
  g.name = 'egypt-step-pyramid';
  addBox(g, 28.0, 0.5, 26.0, MAT.limestoneDark, 0, 0, 0);
  // 6-tier stepped limestone pyramid
  for (let i = 0; i < 6; i++) {
    const w = 22.0 - i * 3.1;
    const d = 19.0 - i * 2.7;
    addBox(g, w, 2.6, d, i % 2 === 0 ? MAT.limestone : MAT.sandstone, 0, 0.5 + i * 2.6, -1.0);
  }
  // Ceremonial Sed-festival niched front wall
  addBox(g, 26.0, 2.4, 1.4, MAT.limestone, 0, 0.5, 11.4);
  addBox(g, 3.6, 3.6, 2.2, MAT.sandstone, 0, 0.5, 11.4);
  return g;
}

/** 6. Great Sphinx & Twin Obelisks (GOV_MONUMENT). */
function buildGreatSphinx() {
  const g = new THREE.Group();
  g.name = 'egypt-great-sphinx';
  addBox(g, 18.0, 0.6, 22.0, MAT.limestoneDark, 0, 0, 0);
  // Reclining sandstone lion body & outstretched paws (+Z)
  addBox(g, 6.2, 4.4, 11.2, MAT.sandstone, 0, 0.6, -1.6);
  addBox(g, 1.8, 1.8, 6.4, MAT.sandstone, -2.1, 0.6, 6.2);
  addBox(g, 1.8, 1.8, 6.4, MAT.sandstone, 2.1, 0.6, 6.2);
  // Royal Nemes headdress & pharaoh head
  addBox(g, 4.4, 4.2, 3.8, MAT.limestone, 0, 4.6, 2.2);
  addBox(g, 5.6, 3.4, 2.2, MAT.lapis, 0, 4.4, 1.6);
  addBox(g, 5.8, 0.45, 2.4, MAT.gold, 0, 7.6, 1.6);
  // Dream Stele between the paws & twin flanking obelisks
  addBox(g, 1.6, 2.6, 0.5, MAT.granite, 0, 0.6, 6.8);
  addObelisk(g, -6.4, 0.6, 7.5, 9.6, 1.0);
  addObelisk(g, 6.4, 0.6, 7.5, 9.6, 1.0);
  return g;
}

/** 7. Royal Palace of Memphis (GOV_CITY_HALL). */
function buildPharaohPalace() {
  const g = new THREE.Group();
  g.name = 'egypt-pharaoh-palace';
  addBox(g, 22.0, 0.5, 22.0, MAT.limestoneDark, 0, 0, 0);
  // Monumental battered twin Egyptian pylons flanking the royal gateway (+Z)
  for (const px of [-5.8, 5.8]) {
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 9.4, 4).rotateY(Math.PI / 4), MAT.limestone);
    pylon.scale.set(1.2, 1, 0.65);
    pylon.position.set(px, 0.5 + 4.7, 5.4);
    g.add(pylon);
    // Ceremonial cedar flagpoles with crimson pennants
    addCyl(g, 0.1, 0.14, 11.2, MAT.timber, px, 0.5, 7.6, 6);
    addBox(g, 0.15, 2.4, 1.4, MAT.crimson, px, 9.2, 8.3);
  }
  addBox(g, 4.4, 5.6, 2.8, MAT.sandstone, 0, 0.5, 5.4);
  addBox(g, 2.6, 4.0, 3.0, MAT.archVoid, 0, 0.5, 5.4);
  // Inner Hypostyle Hall & Royal Throne Sanctuary
  addBox(g, 17.6, 6.6, 11.4, MAT.whitewash, 0, 0.5, -3.6);
  addBox(g, 18.0, 0.55, 11.8, MAT.lapis, 0, 7.1, -3.6);
  addBox(g, 18.2, 0.35, 12.0, MAT.gold, 0, 7.65, -3.6);
  return g;
}

/** 8. Hall of the Vizier (GOV_PARLIAMENT). */
function buildVizierHall() {
  const g = new THREE.Group();
  g.name = 'egypt-vizier-hall';
  addBox(g, 22.0, 0.6, 20.0, MAT.limestoneDark, 0, 0, 0);
  addBox(g, 18.6, 7.2, 12.4, MAT.limestone, 0, 0.6, -2.6);
  addBox(g, 19.2, 0.65, 13.0, MAT.lapis, 0, 7.8, -2.6);
  for (const cx of [-6.4, -3.2, 0, 3.2, 6.4]) {
    addCyl(g, 0.35, 0.42, 6.8, MAT.sandstone, cx, 0.6, 5.2, 10);
    addCyl(g, 0.6, 0.35, 0.65, MAT.gold, cx, 7.4, 5.2, 10);
  }
  addBox(g, 16.4, 0.8, 2.8, MAT.limestone, 0, 8.05, 4.6);
  addObelisk(g, -8.2, 0.6, 7.4, 7.2, 0.8);
  addObelisk(g, 8.2, 0.6, 7.4, 7.2, 0.8);
  return g;
}

/** 9. Hall of Ma'at (GOV_COURTHOUSE). */
function buildHallOfMaat() {
  const g = new THREE.Group();
  g.name = 'egypt-hall-of-maat';
  addBox(g, 18.0, 0.5, 16.0, MAT.limestoneDark, 0, 0, 0);
  addBox(g, 14.4, 6.2, 9.6, MAT.whitewash, 0, 0.5, -1.8);
  addBox(g, 14.8, 0.55, 10.0, MAT.turquoise, 0, 6.7, -1.8);
  for (const cx of [-4.8, -1.6, 1.6, 4.8]) {
    addCyl(g, 0.28, 0.34, 5.8, MAT.limestone, cx, 0.5, 4.6, 10);
  }
  addBox(g, 12.6, 0.7, 2.4, MAT.limestone, 0, 6.3, 4.0);
  return g;
}

/** 10. Sun Temple of Ra (ART_THEATER). */
function buildSunTemple() {
  const g = new THREE.Group();
  g.name = 'egypt-sun-temple';
  addBox(g, 20.0, 0.5, 20.0, MAT.limestoneDark, 0, 0, 0);
  // Open solar court walled in limestone
  addBox(g, 18.6, 3.2, 1.4, MAT.limestone, 0, 0.5, -8.6);
  addBox(g, 1.4, 3.2, 16.4, MAT.limestone, -8.6, 0.5, 0);
  addBox(g, 1.4, 3.2, 16.4, MAT.limestone, 8.6, 0.5, 0);
  // Monumental Benben Sun Obelisk on raised pedestal
  addBox(g, 6.4, 3.6, 6.4, MAT.sandstone, 0, 0.5, -2.5);
  addObelisk(g, 0, 4.1, -2.5, 12.5, 1.8);
  // Central alabaster solar altar
  addBox(g, 3.6, 1.4, 3.6, MAT.whitewash, 0, 0.5, 4.8);
  addBox(g, 2.2, 0.3, 2.2, MAT.gold, 0, 1.9, 4.8);
  return g;
}

/** 11. House of Life / Per-Ankh (EDU_LIBRARY). */
function buildHouseOfLife() {
  const g = new THREE.Group();
  g.name = 'egypt-house-of-life';
  addBox(g, 18.0, 0.45, 16.0, MAT.limestoneDark, 0, 0, 0);
  addBox(g, 14.8, 5.4, 10.2, MAT.sandstone, 0, 0.45, -1.6);
  addBox(g, 15.2, 0.5, 10.6, MAT.lapis, 0, 5.85, -1.6);
  for (const cx of [-4.6, -1.5, 1.5, 4.6]) {
    addCyl(g, 0.24, 0.28, 5.0, MAT.whitewash, cx, 0.45, 4.8, 10);
  }
  addBox(g, 11.8, 0.65, 2.2, MAT.sandstone, 0, 5.45, 4.2);
  addPalm(g, -6.8, 0.45, 5.4, 0.95);
  addPalm(g, 6.8, 0.45, 5.4, 0.95);
  return g;
}

/** 12. Sanctuary of Imhotep (HEALTH_HOSPITAL). */
function buildSanctuaryImhotep() {
  const g = new THREE.Group();
  g.name = 'egypt-sanctuary-imhotep';
  addBox(g, 22.0, 0.5, 20.0, MAT.limestoneDark, 0, 0, 0);
  addBox(g, 18.4, 5.8, 9.2, MAT.whitewash, 0, 0.5, -4.0);
  addBox(g, 18.8, 0.55, 9.6, MAT.turquoise, 0, 6.3, -4.0);
  addBox(g, 4.8, 4.4, 8.6, MAT.sandstone, -6.8, 0.5, 3.2);
  addBox(g, 4.8, 4.4, 8.6, MAT.sandstone, 6.8, 0.5, 3.2);
  // Healing sacred water basin
  addBox(g, 7.4, 0.45, 5.4, MAT.limestone, 0, 0.5, 4.2);
  addBox(g, 6.4, 0.14, 4.4, MAT.water, 0, 0.86, 4.2);
  addPalm(g, -3.0, 0.5, 7.6, 0.95);
  addPalm(g, 3.0, 0.5, 7.6, 0.95);
  return g;
}

/** 13. Royal Necropolis (HEALTH_CEMETERY). */
function buildRoyalNecropolis() {
  const g = new THREE.Group();
  g.name = 'egypt-royal-necropolis';
  addBox(g, 20.0, 0.35, 20.0, MAT.limestoneDark, 0, 0, 0);
  // Trio of mastaba tombs & mini-pyramids
  for (const [px, pz, s] of [[-4.8, -4.2, 5.6], [4.8, -4.2, 5.6], [0, 3.6, 7.2]]) {
    const pyr = new THREE.Mesh(new THREE.ConeGeometry(s * 0.65, s * 0.85, 4).rotateY(Math.PI / 4), MAT.limestone);
    pyr.position.set(px, 0.35 + s * 0.425, pz);
    g.add(pyr);
  }
  addBox(g, 5.2, 2.2, 3.2, MAT.sandstone, -5.6, 0.35, 4.8);
  addBox(g, 5.2, 2.2, 3.2, MAT.sandstone, 5.6, 0.35, 4.8);
  return g;
}

/** 14. Medjay Desert Garrison (POLICE_STATION). */
function buildMedjayFort() {
  const g = new THREE.Group();
  g.name = 'egypt-medjay-fort';
  addBox(g, 16.0, 0.4, 16.0, MAT.limestoneDark, 0, 0, 0);
  addBox(g, 13.0, 4.6, 9.0, MAT.mudbrick, 0, 0.4, -1.8);
  for (const tx of [-5.2, 5.2]) {
    addBox(g, 3.6, 7.6, 3.6, MAT.mudbrick, tx, 0.4, -4.2);
    addBox(g, 4.0, 0.5, 4.0, MAT.sandstone, tx, 8.0, -4.2);
  }
  addBox(g, 3.0, 3.2, 0.3, MAT.timber, 0, 0.4, 2.8);
  addBox(g, 3.6, 0.45, 0.45, MAT.crimson, 0, 3.6, 2.8);
  return g;
}

/** 15. Nile Royal Quay (TRANS_HARBOR). */
function buildNileQuay() {
  const g = new THREE.Group();
  g.name = 'egypt-nile-quay';
  addBox(g, 24.0, 1.2, 20.0, MAT.limestoneDark, 0, 0, 0);
  // Domed mudbrick grain silos
  for (const sx of [-7.5, -4.0, -0.5]) {
    addCyl(g, 1.5, 1.65, 4.2, MAT.mudbrick, sx, 1.2, -4.8, 12);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), MAT.mudbrick);
    dome.position.set(sx, 5.4, -4.8);
    g.add(dome);
  }
  // Harbor granite obelisk beacon
  addObelisk(g, 7.6, 1.2, -2.5, 11.0, 1.3);
  addBox(g, 9.6, 3.8, 5.4, MAT.sandstone, -4.5, 1.2, 4.6);
  addPalm(g, 6.2, 1.2, 5.6, 1.1);
  return g;
}

/** 16. Nile Palm Oasis (PARK). */
function buildPalmOasis() {
  const g = new THREE.Group();
  g.name = 'egypt-palm-oasis';
  addBox(g, 11.2, 0.25, 11.2, MAT.sandstone, 0, 0, 0);
  addCyl(g, 3.4, 3.5, 0.35, MAT.limestone, 0, 0.25, 0, 16);
  addCyl(g, 3.0, 3.0, 0.14, MAT.water, 0, 0.5, 0, 16);
  for (const [px, pz] of [[-3.8, -3.6], [3.8, -3.6], [-3.8, 3.6], [3.8, 3.6]]) {
    addPalm(g, px, 0.25, pz, 1.0);
  }
  return g;
}

/** Spoked Egyptian chariot/cart wheel (XY plane, bottom touching y=0). */
function addWheel(g, r, x, z, spokes = 6) {
  const wg = new THREE.Group();
  wg.position.set(x, r, z);
  wg.add(new THREE.Mesh(new THREE.TorusGeometry(r - 0.03, 0.04, 8, 18), MAT.timber));
  wg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 8).rotateX(Math.PI / 2), MAT.gold));
  for (let i = 0; i < spokes; i++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.03, (r - 0.04) * 2, 0.03), MAT.timber);
    sp.rotation.z = (i * Math.PI) / spokes;
    wg.add(sp);
  }
  g.add(wg);
}

function addHorse(g, x, z, coatMat) {
  const h = new THREE.Group();
  h.position.set(x, 0, z);
  for (const [lx, lz] of [[-0.44, -0.14], [-0.44, 0.14], [0.44, -0.14], [0.44, 0.14]]) {
    addBox(h, 0.1, 0.82, 0.1, coatMat, lx, 0.06, lz);
    addBox(h, 0.11, 0.06, 0.11, MAT.mane, lx, 0, lz);
  }
  addBox(h, 1.15, 0.45, 0.4, coatMat, 0, 0.82, 0);
  addBox(h, 0.12, 0.48, 0.44, MAT.gold, 0.42, 0.8, 0);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.54, 0.22), coatMat);
  neck.position.set(0.6, 1.36, 0);
  neck.rotation.z = -0.38;
  h.add(neck);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.19, 0.19), coatMat);
  head.position.set(0.84, 1.6, 0);
  head.rotation.z = -0.22;
  h.add(head);
  g.add(h);
}

/** 17. Pharaoh's Solar Chariot (nose +X). */
function buildEgyptianChariot(isMedjay = false) {
  const g = new THREE.Group();
  g.name = isMedjay ? 'egypt-medjay-chariot' : 'egypt-solar-chariot';
  addWheel(g, 0.5, -1.1, -0.72, 6);
  addWheel(g, 0.5, -1.1, 0.72, 6);
  addBox(g, 1.0, 0.08, 1.1, MAT.timber, -1.02, 0.48, 0);
  addBox(g, 0.12, 0.86, 1.12, isMedjay ? MAT.lapis : MAT.gold, -0.54, 0.52, 0);
  addBox(g, 0.82, 0.68, 0.08, isMedjay ? MAT.turquoise : MAT.gold, -0.94, 0.52, -0.52);
  addBox(g, 0.82, 0.68, 0.08, isMedjay ? MAT.turquoise : MAT.gold, -0.94, 0.52, 0.52);
  addBox(g, 2.15, 0.06, 0.07, MAT.timber, 0.5, 0.74, 0);
  addBox(g, 0.09, 0.07, 1.24, MAT.gold, 1.46, 0.94, 0);
  addHorse(g, 1.1, -0.44, MAT.horseCream);
  addHorse(g, 1.1, 0.44, MAT.horseBay);
  return g;
}

/** 18. Pyramid Limestone Block Wagon (nose +X). */
function buildStoneSledge() {
  const g = new THREE.Group();
  g.name = 'egypt-stone-sledge';
  addWheel(g, 0.56, -1.45, -0.82, 6);
  addWheel(g, 0.56, -1.45, 0.82, 6);
  addWheel(g, 0.46, -0.35, -0.82, 6);
  addWheel(g, 0.46, -0.35, 0.82, 6);
  addBox(g, 2.2, 0.14, 1.42, MAT.timber, -0.95, 0.54, 0);
  // Massive carved golden limestone pyramid block
  addBox(g, 1.75, 1.15, 1.22, MAT.limestone, -1.0, 0.68, 0);
  addBox(g, 2.0, 0.07, 0.07, MAT.timber, 0.85, 0.82, -0.36);
  addBox(g, 2.0, 0.07, 0.07, MAT.timber, 0.85, 0.82, 0.36);
  addHorse(g, 1.35, -0.42, MAT.horseBay);
  addHorse(g, 1.35, 0.42, MAT.horseBay);
  return g;
}

/** 19. Nile Grain & Papyrus Cart (nose +X). */
function buildPapyrusCart(isWater = false) {
  const g = new THREE.Group();
  g.name = isWater ? 'egypt-nile-water-cart' : 'egypt-papyrus-cart';
  addWheel(g, 0.58, -1.1, -0.78, 6);
  addWheel(g, 0.58, -1.1, 0.78, 6);
  addBox(g, 1.95, 0.12, 1.32, MAT.timber, -1.1, 0.56, 0);
  if (isWater) {
    // Large turquoise-painted terracotta water jars for fire fighting
    for (const ax of [-1.55, -1.1, -0.65]) {
      for (const az of [-0.3, 0.3]) {
        addCyl(g, 0.2, 0.14, 0.65, MAT.turquoise, ax, 0.68, az, 10);
      }
    }
  } else {
    // Bundled golden reed & grain sheaves
    addBox(g, 1.65, 0.58, 1.12, MAT.reed, -1.1, 0.68, 0);
    addBox(g, 1.15, 0.42, 0.92, MAT.linen, -1.1, 1.26, 0);
  }
  addBox(g, 1.85, 0.07, 0.07, MAT.timber, 0.75, 0.82, -0.34);
  addBox(g, 1.85, 0.07, 0.07, MAT.timber, 0.75, 0.82, 0.34);
  addHorse(g, 1.22, 0, MAT.horseCream);
  return g;
}

/** 20. Healer's Canopy Cart (serviceRole: 'ambulance', nose +X). */
function buildHealerCart() {
  const g = new THREE.Group();
  g.name = 'egypt-healer-cart';
  addWheel(g, 0.52, -1.65, -0.76, 6);
  addWheel(g, 0.52, -1.65, 0.76, 6);
  addWheel(g, 0.42, -0.45, -0.76, 6);
  addWheel(g, 0.42, -0.45, 0.76, 6);
  addBox(g, 2.05, 0.12, 1.28, MAT.timber, -1.08, 0.5, 0);
  addBox(g, 1.55, 0.55, 1.24, MAT.linen, -1.35, 0.62, 0);
  for (const [cx, cz] of [[-2.05, -0.58], [-2.05, 0.58], [-0.65, -0.58], [-0.65, 0.58]]) {
    addCyl(g, 0.035, 0.035, 0.95, MAT.gold, cx, 1.15, cz, 6);
  }
  addBox(g, 1.68, 0.1, 1.36, MAT.turquoise, -1.35, 2.08, 0);
  addBox(g, 1.85, 0.07, 0.07, MAT.timber, 0.75, 0.82, -0.34);
  addBox(g, 1.85, 0.07, 0.07, MAT.timber, 0.75, 0.82, 0.34);
  addHorse(g, 1.25, 0, MAT.horseCream);
  return g;
}

/** 21. Royal Solar Barque (bow +X, waterline Y=0). */
function buildSolarBarque() {
  const g = new THREE.Group();
  g.name = 'egypt-solar-barque';
  addBox(g, 10.6, 1.05, 2.8, MAT.timber, 0, 0, 0);
  addBox(g, 10.8, 0.22, 2.95, MAT.gold, 0, 0.95, 0);
  // Upturned lotus prow (+X) & stern (-X)
  const prow = new THREE.Mesh(new THREE.ConeGeometry(1.1, 3.2, 5).rotateZ(-Math.PI / 2.6), MAT.gold);
  prow.position.set(6.2, 1.25, 0);
  g.add(prow);
  const stern = new THREE.Mesh(new THREE.ConeGeometry(1.1, 3.2, 5).rotateZ(Math.PI / 2.6), MAT.gold);
  stern.position.set(-6.2, 1.25, 0);
  g.add(stern);
  // Royal shaded pavilion canopy
  addBox(g, 3.2, 1.6, 2.1, MAT.linen, -2.0, 1.15, 0);
  addBox(g, 3.4, 0.24, 2.3, MAT.lapis, -2.0, 2.75, 0);
  // Mast & golden-striped linen square sail
  addCyl(g, 0.14, 0.18, 6.4, MAT.timber, 1.6, 1.05, 0, 8);
  addBox(g, 0.16, 0.16, 5.8, MAT.timber, 1.75, 6.2, 0);
  addBox(g, 0.12, 3.6, 5.4, MAT.linen, 1.9, 2.7, 0);
  addBox(g, 0.16, 0.5, 5.44, MAT.gold, 1.91, 4.3, 0);
  return g;
}

/** 22. Nile Papyrus & Limestone Freighter (bow +X, waterline Y=0). */
function buildPapyrusFelucca() {
  const g = new THREE.Group();
  g.name = 'egypt-papyrus-felucca';
  addBox(g, 8.8, 1.2, 3.6, MAT.reed, 0, 0, 0);
  addBox(g, 9.0, 0.2, 3.75, MAT.timber, 0, 1.05, 0);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.4, 6).rotateZ(-Math.PI / 2.2), MAT.reed);
  bow.position.set(5.2, 0.85, 0);
  g.add(bow);
  const stern = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.4, 6).rotateZ(Math.PI / 2.2), MAT.reed);
  stern.position.set(-5.2, 0.85, 0);
  g.add(stern);
  // Limestone blocks cargo
  addBox(g, 2.2, 1.1, 2.2, MAT.limestone, -1.2, 1.2, 0);
  addBox(g, 1.8, 0.9, 2.0, MAT.sandstone, 1.4, 1.2, 0);
  // Tall mast & white linen sail with turquoise border
  addCyl(g, 0.14, 0.2, 7.0, MAT.timber, 0.4, 1.2, 0, 8);
  addBox(g, 0.18, 0.18, 6.4, MAT.timber, 0.55, 6.8, 0);
  addBox(g, 0.12, 3.9, 6.0, MAT.linen, 0.72, 2.9, 0);
  addBox(g, 0.16, 0.45, 6.04, MAT.turquoise, 0.73, 6.1, 0);
  return g;
}

async function exportGlb(group, filename) {
  const exporter = new GLTFExporter();
  const buf = await exporter.parseAsync(group, { binary: true });
  const outPath = path.join(OUT_DIR, filename);
  await writeFile(outPath, new Uint8Array(buf));
  console.log(`Built ${path.relative(process.cwd(), outPath)} (${buf.byteLength} bytes)`);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  await exportGlb(buildMudbrickHouse(), 'mudbrick-house.glb');
  await exportGlb(buildScribeEstate(), 'scribe-estate.glb');
  await exportGlb(buildNomarchVilla(), 'nomarch-villa.glb');
  await exportGlb(buildGreatPyramid(), 'great-pyramid.glb');
  await exportGlb(buildStepPyramid(), 'step-pyramid.glb');
  await exportGlb(buildGreatSphinx(), 'great-sphinx.glb');
  await exportGlb(buildPharaohPalace(), 'pharaoh-palace.glb');
  await exportGlb(buildVizierHall(), 'vizier-hall.glb');
  await exportGlb(buildHallOfMaat(), 'hall-of-maat.glb');
  await exportGlb(buildSunTemple(), 'temple-of-ra.glb');
  await exportGlb(buildHouseOfLife(), 'house-of-life.glb');
  await exportGlb(buildSanctuaryImhotep(), 'sanctuary-of-imhotep.glb');
  await exportGlb(buildRoyalNecropolis(), 'valley-of-tombs.glb');
  await exportGlb(buildMedjayFort(), 'medjay-fort.glb');
  await exportGlb(buildNileQuay(), 'nile-quay.glb');
  await exportGlb(buildPalmOasis(), 'palm-oasis.glb');
  await exportGlb(buildEgyptianChariot(false), 'egyptian-chariot.glb');
  await exportGlb(buildStoneSledge(), 'stone-sledge.glb');
  await exportGlb(buildPapyrusCart(false), 'papyrus-cart.glb');
  await exportGlb(buildEgyptianChariot(true), 'medjay-chariot.glb');
  await exportGlb(buildPapyrusCart(true), 'nile-water-cart.glb');
  await exportGlb(buildHealerCart(), 'imhotep-litter.glb');
  await exportGlb(buildSolarBarque(), 'solar-barque.glb');
  await exportGlb(buildPapyrusFelucca(), 'papyrus-felucca.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
