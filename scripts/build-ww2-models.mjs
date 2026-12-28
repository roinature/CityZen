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

const OUT_DIR = path.resolve('dlc/ww2-times/models');

const MAT = {
  brick: new THREE.MeshStandardMaterial({ color: 0x8f4e3e, roughness: 0.9, metalness: 0.02 }),
  brickDark: new THREE.MeshStandardMaterial({ color: 0x6b3a2e, roughness: 0.92, metalness: 0.02 }),
  stone: new THREE.MeshStandardMaterial({ color: 0xbfb8a8, roughness: 0.84, metalness: 0.03 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: 0x8d887d, roughness: 0.88, metalness: 0.04 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0x878986, roughness: 0.92, metalness: 0.04 }),
  concreteDark: new THREE.MeshStandardMaterial({ color: 0x5f6260, roughness: 0.94, metalness: 0.05 }),
  slate: new THREE.MeshStandardMaterial({ color: 0x3f454d, roughness: 0.82, metalness: 0.08 }),
  corrugated: new THREE.MeshStandardMaterial({ color: 0x5c635c, roughness: 0.62, metalness: 0.45 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x4b5157, roughness: 0.48, metalness: 0.65 }),
  olive: new THREE.MeshStandardMaterial({ color: 0x4f5a3c, roughness: 0.78, metalness: 0.12 }),
  oliveDark: new THREE.MeshStandardMaterial({ color: 0x3b442d, roughness: 0.82, metalness: 0.12 }),
  navalGrey: new THREE.MeshStandardMaterial({ color: 0x6c757d, roughness: 0.68, metalness: 0.25 }),
  navalDark: new THREE.MeshStandardMaterial({ color: 0x434a52, roughness: 0.72, metalness: 0.28 }),
  sandbag: new THREE.MeshStandardMaterial({ color: 0xb8a47e, roughness: 0.95, metalness: 0.0 }),
  canvas: new THREE.MeshStandardMaterial({ color: 0x9e9273, roughness: 0.9, metalness: 0.0 }),
  timber: new THREE.MeshStandardMaterial({ color: 0x634832, roughness: 0.9, metalness: 0.02 }),
  white: new THREE.MeshStandardMaterial({ color: 0xecebe4, roughness: 0.82, metalness: 0.02 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0xa62626, roughness: 0.6, metalness: 0.12 }),
  navy: new THREE.MeshStandardMaterial({ color: 0x26354a, roughness: 0.55, metalness: 0.2 }),
  charcoal: new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.62, metalness: 0.22 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.92, metalness: 0.05 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x354756, roughness: 0.22, metalness: 0.35 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc9a042, roughness: 0.35, metalness: 0.72 }),
  turf: new THREE.MeshStandardMaterial({ color: 0x4e663d, roughness: 0.92, metalness: 0.0 }),
  soil: new THREE.MeshStandardMaterial({ color: 0x574331, roughness: 0.96, metalness: 0.0 }),
  balloon: new THREE.MeshStandardMaterial({ color: 0xa8afb5, roughness: 0.65, metalness: 0.18 }),
  rust: new THREE.MeshStandardMaterial({ color: 0x7c452b, roughness: 0.88, metalness: 0.25 }),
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

function addGableRoof(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  geo.translate(-w / 2, 0, 0);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

function addNissenHut(g, len, radius, mat, x = 0, y = 0, z = 0, rotY = 0) {
  const hut = new THREE.Group();
  hut.position.set(x, y, z);
  hut.rotation.y = rotY;
  // Semi-cylindrical corrugated arch along X
  const arch = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, len, 14, 1, false, 0, Math.PI),
    mat,
  );
  arch.rotation.z = Math.PI / 2;
  arch.rotation.x = -Math.PI / 2;
  hut.add(arch);
  // Brick end walls
  const endWall = new THREE.CylinderGeometry(radius * 0.96, radius * 0.96, 0.25, 14, 1, false, 0, Math.PI);
  const end1 = new THREE.Mesh(endWall, MAT.brick);
  end1.rotation.z = Math.PI / 2;
  end1.rotation.x = -Math.PI / 2;
  end1.position.x = len / 2 - 0.14;
  hut.add(end1);
  const end2 = end1.clone();
  end2.position.x = -len / 2 + 0.14;
  hut.add(end2);
  // Door & stovepipe
  addBox(hut, 0.2, 2.0, 1.1, MAT.timber, len / 2 + 0.04, 0, 0);
  addCyl(hut, 0.12, 0.12, 1.8, MAT.steel, 0, radius - 0.1, 0, 8);
  g.add(hut);
  return hut;
}

function addSandbagWall(g, len, h, x = 0, y = 0, z = 0, rotY = 0) {
  const wall = new THREE.Group();
  wall.position.set(x, y, z);
  wall.rotation.y = rotY;
  addBox(wall, len, h, 0.72, MAT.sandbag, 0, 0, 0);
  addBox(wall, len - 0.18, h * 0.35, 0.56, MAT.canvas, 0, h, 0);
  g.add(wall);
  return wall;
}

function addRedCross(g, x, y, z, size = 2.6, thickness = 0.75, verticalAxis = 'y') {
  if (verticalAxis === 'y') {
    addBox(g, size * 1.45, 0.08, size * 1.45, MAT.white, x, y, z);
    addBox(g, size, 0.12, thickness, MAT.crimson, x, y + 0.04, z);
    addBox(g, thickness, 0.12, size, MAT.crimson, x, y + 0.04, z);
  } else {
    addBox(g, size * 1.35, size * 1.35, 0.06, MAT.white, x, y - size * 0.675, z);
    addBox(g, size, thickness, 0.09, MAT.crimson, x, y - thickness / 2, z);
    addBox(g, thickness, size, 0.09, MAT.crimson, x, y - size / 2, z);
  }
}

function addWheel(g, radius, width, x, z) {
  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 14).rotateX(Math.PI / 2),
    MAT.rubber,
  );
  tire.position.set(x, radius, z);
  g.add(tire);
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.03, 10).rotateX(Math.PI / 2),
    MAT.olive,
  );
  rim.position.set(x, radius, z);
  g.add(rim);
}

// ---------------------------------------------------------------------------
// RESIDENTIAL MODELS (3)
// ---------------------------------------------------------------------------

/** 1. 1940s Brick Terrace Row (Residential 3x3). */
function buildBrickTerrace() {
  const g = new THREE.Group();
  g.name = 'ww2-brick-terrace';
  addBox(g, 19.6, 0.3, 19.6, MAT.concrete, 0, 0, 0);
  // Two-story row of 3 brick terraced houses
  addBox(g, 18.0, 6.2, 8.2, MAT.brick, 0, 0.3, -2.5);
  addGableRoof(g, 18.4, 2.8, 8.8, MAT.slate, 0, 6.5, -2.5);
  // Chimney stacks
  for (const cx of [-6.0, 0, 6.0]) {
    addBox(g, 1.1, 2.6, 1.0, MAT.brickDark, cx, 8.1, -2.5);
    addCyl(g, 0.14, 0.18, 0.5, MAT.brick, cx - 0.25, 10.7, -2.5, 6);
    addCyl(g, 0.14, 0.18, 0.5, MAT.brick, cx + 0.25, 10.7, -2.5, 6);
  }
  // Doors & blackout-taped windows
  for (const dx of [-6.0, 0, 6.0]) {
    addBox(g, 1.2, 2.3, 0.25, MAT.timber, dx - 1.4, 0.3, 1.65);
    addBox(g, 1.8, 1.6, 0.2, MAT.glass, dx + 1.0, 1.3, 1.65);
    addBox(g, 1.8, 1.6, 0.2, MAT.glass, dx - 1.2, 4.1, 1.65);
    addBox(g, 1.8, 1.6, 0.2, MAT.glass, dx + 1.2, 4.1, 1.65);
  }
  // Backyard turf, vegetable patch & Anderson air-raid shelter
  addBox(g, 18.0, 0.12, 7.6, MAT.turf, 0, 0.3, 5.6);
  addNissenHut(g, 4.2, 1.45, MAT.corrugated, -4.5, 0.4, 6.0, 0);
  addBox(g, 6.0, 0.28, 3.6, MAT.soil, 4.2, 0.4, 6.2);
  addSandbagWall(g, 2.8, 0.85, -1.6, 0.4, 6.0, Math.PI / 2);
  return g;
}

/** 2. Wartime Brick Tenement Block (Residential 3x3). */
function buildWartimeTenement() {
  const g = new THREE.Group();
  g.name = 'ww2-wartime-tenement';
  addBox(g, 19.8, 0.35, 19.8, MAT.concrete, 0, 0, 0);
  // 3-story U-shaped brick tenement
  addBox(g, 17.6, 10.4, 7.2, MAT.brickDark, 0, 0.35, -4.4);
  addBox(g, 5.2, 10.4, 9.6, MAT.brick, -6.2, 0.35, 2.6);
  addBox(g, 5.2, 10.4, 9.6, MAT.brick, 6.2, 0.35, 2.6);
  // Stone cornice & parapet roof
  addBox(g, 18.0, 0.55, 7.6, MAT.stone, 0, 10.75, -4.4);
  addBox(g, 5.6, 0.55, 10.0, MAT.stone, -6.2, 10.75, 2.6);
  addBox(g, 5.6, 0.55, 10.0, MAT.stone, 6.2, 10.75, 2.6);
  // Windows
  for (const wy of [1.8, 4.8, 7.8]) {
    for (const wx of [-6.2, 6.2]) {
      addBox(g, 2.2, 1.6, 0.22, MAT.glass, wx, wy, 7.45);
    }
    for (const wx of [-2.4, 0, 2.4]) {
      addBox(g, 1.5, 1.6, 0.22, MAT.glass, wx, wy, -0.72);
    }
  }
  // Sandbagged cellar shelter entrance in courtyard
  addBox(g, 3.6, 1.8, 2.8, MAT.concreteDark, 0, 0.35, 2.6);
  addSandbagWall(g, 4.4, 1.1, 0, 0.35, 4.4, 0);
  // Rooftop air-raid spotter box
  addBox(g, 2.6, 1.8, 2.6, MAT.concrete, 0, 11.3, -4.4);
  return g;
}

/** 3. Nissen & Quonset Quarters (Residential 4x4). */
function buildNissenQuarters() {
  const g = new THREE.Group();
  g.name = 'ww2-nissen-quarters';
  addBox(g, 26.8, 0.35, 26.8, MAT.concrete, 0, 0, 0);
  addBox(g, 25.4, 0.12, 25.4, MAT.turf, 0, 0.35, 0);
  // Concrete walkways
  addBox(g, 24.0, 0.18, 2.4, MAT.stoneDark, 0, 0.4, 0);
  addBox(g, 2.4, 0.18, 24.0, MAT.stoneDark, 0, 0.4, 0);
  // Four Nissen huts arranged around compound
  addNissenHut(g, 9.6, 2.5, MAT.corrugated, -6.4, 0.45, -6.5, 0);
  addNissenHut(g, 9.6, 2.5, MAT.olive, 6.4, 0.45, -6.5, 0);
  addNissenHut(g, 9.6, 2.5, MAT.olive, -6.4, 0.45, 6.5, 0);
  addNissenHut(g, 9.6, 2.5, MAT.corrugated, 6.4, 0.45, 6.5, 0);
  // Perimeter sandbag emplacements
  addSandbagWall(g, 7.0, 1.0, -7.2, 0.45, 11.8, 0);
  addSandbagWall(g, 7.0, 1.0, 7.2, 0.45, 11.8, 0);
  return g;
}

// ---------------------------------------------------------------------------
// CIVIC, MILITARY & LANDMARK BUILDINGS (14)
// ---------------------------------------------------------------------------

/** 4. War Cabinet Hall (GOV_CITY_HALL). */
function buildWarCabinetHall() {
  const g = new THREE.Group();
  g.name = 'ww2-war-cabinet-hall';
  addBox(g, 24.0, 0.8, 22.0, MAT.stoneDark, 0, 0, 0);
  addBox(g, 21.0, 9.8, 14.5, MAT.stone, 0, 0.8, -1.5);
  addBox(g, 21.6, 0.8, 15.2, MAT.stoneDark, 0, 10.6, -1.5);
  // Central clock / siren tower
  addBox(g, 6.2, 6.8, 6.2, MAT.stone, 0, 11.4, -1.5);
  addGableRoof(g, 6.6, 2.4, 6.6, MAT.slate, 0, 18.2, -1.5);
  // Front portico columns
  for (const cx of [-6.0, -3.0, 0, 3.0, 6.0]) {
    addCyl(g, 0.42, 0.48, 8.6, MAT.stone, cx, 0.8, 7.2, 10);
  }
  addBox(g, 14.4, 1.1, 3.2, MAT.stone, 0, 9.4, 6.6);
  addGableRoof(g, 14.4, 2.4, 3.4, MAT.stoneDark, 0, 10.5, 6.6);
  // Sandbags protecting ground floor entrance
  addSandbagWall(g, 5.2, 1.4, -4.8, 0.8, 8.8, 0);
  addSandbagWall(g, 5.2, 1.4, 4.8, 0.8, 8.8, 0);
  // Flagpole & crimson banner
  addCyl(g, 0.08, 0.1, 5.2, MAT.steel, 0, 20.4, -1.5, 8);
  addBox(g, 2.2, 1.2, 0.08, MAT.crimson, 1.1, 24.1, -1.5);
  return g;
}

/** 5. Allied War Room Bunker (GOV_PARLIAMENT). */
function buildAlliedWarRoom() {
  const g = new THREE.Group();
  g.name = 'ww2-allied-war-room';
  addBox(g, 24.0, 0.6, 24.0, MAT.concreteDark, 0, 0, 0);
  // Massive sloped reinforced concrete bunker
  addBox(g, 19.6, 6.4, 16.4, MAT.concrete, 0, 0.6, 0);
  addBox(g, 20.6, 1.2, 17.4, MAT.concreteDark, 0, 7.0, 0);
  // Heavy blast-door entrance & observation slit
  addBox(g, 4.4, 3.8, 1.2, MAT.steel, 0, 0.6, 8.5);
  addBox(g, 12.0, 0.8, 0.6, MAT.charcoal, 0, 5.2, 8.2);
  // Twin rooftop radio masts & command dome
  addBox(g, 7.6, 2.6, 6.4, MAT.concrete, 0, 8.2, -1.5);
  for (const mx of [-6.8, 6.8]) {
    addCyl(g, 0.1, 0.28, 9.5, MAT.steel, mx, 8.2, -4.5, 6);
    addBox(g, 3.6, 0.14, 0.14, MAT.steel, mx, 15.8, -4.5);
  }
  // Sandbag perimeter
  addSandbagWall(g, 7.0, 1.3, -6.5, 0.6, 10.2, 0);
  addSandbagWall(g, 7.0, 1.3, 6.5, 0.6, 10.2, 0);
  return g;
}

/** 6. Ministry of Information (GOV_COURTHOUSE). */
function buildMinistryInfo() {
  const g = new THREE.Group();
  g.name = 'ww2-ministry-info';
  addBox(g, 22.0, 0.6, 20.0, MAT.stoneDark, 0, 0, 0);
  addBox(g, 18.8, 10.2, 12.8, MAT.stone, 0, 0.6, 0);
  addBox(g, 19.4, 0.7, 13.4, MAT.slate, 0, 10.8, 0);
  for (const wy of [2.4, 5.6, 8.4]) {
    for (const wx of [-6.4, -3.2, 0, 3.2, 6.4]) {
      addBox(g, 1.6, 1.8, 0.22, MAT.glass, wx, wy, 6.45);
    }
  }
  // Rooftop BBC-style broadcast antenna tower
  addBox(g, 3.8, 2.4, 3.8, MAT.concrete, 0, 11.5, 0);
  addCyl(g, 0.1, 0.45, 11.0, MAT.steel, 0, 13.9, 0, 4);
  addBox(g, 4.4, 0.18, 0.18, MAT.steel, 0, 22.5, 0);
  addBox(g, 0.18, 0.18, 4.4, MAT.steel, 0, 22.5, 0);
  addSandbagWall(g, 6.0, 1.2, 0, 0.6, 8.2, 0);
  return g;
}

/** 7. Victory Cenotaph Memorial (GOV_MONUMENT). */
function buildVictoryCenotaph() {
  const g = new THREE.Group();
  g.name = 'ww2-victory-cenotaph';
  addBox(g, 18.0, 0.5, 18.0, MAT.stoneDark, 0, 0, 0);
  // Stepped Portland stone cenotaph
  addBox(g, 8.4, 1.0, 6.4, MAT.stone, 0, 0.5, 0);
  addBox(g, 6.2, 1.4, 4.6, MAT.stone, 0, 1.5, 0);
  addBox(g, 4.4, 9.2, 3.0, MAT.white, 0, 2.9, 0);
  addBox(g, 3.6, 2.2, 2.4, MAT.stone, 0, 12.1, 0);
  addBox(g, 2.8, 1.1, 1.8, MAT.stoneDark, 0, 14.3, 0);
  // Bronze wreaths on front & back
  addCyl(g, 0.75, 0.75, 0.25, MAT.brass, 0, 7.0, 1.55, 12);
  // Flanking flagpoles & searchlight pedestals
  for (const fx of [-5.8, 5.8]) {
    addCyl(g, 0.08, 0.12, 9.6, MAT.white, fx, 0.5, 2.6, 8);
    addBox(g, 1.8, 1.1, 0.08, MAT.crimson, fx + (fx < 0 ? 0.9 : -0.9), 8.6, 2.6);
    addBox(g, 1.6, 1.2, 1.6, MAT.olive, fx, 0.5, -4.6);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 1.1, 10), MAT.brass);
    lamp.position.set(fx, 2.2, -4.6);
    lamp.rotation.x = 0.35;
    g.add(lamp);
  }
  return g;
}

/** 8. Chain Home Coastal Radar Station (TOUR_LANDMARK). */
function buildRadarStation() {
  const g = new THREE.Group();
  g.name = 'ww2-radar-station';
  addBox(g, 24.0, 0.5, 24.0, MAT.concrete, 0, 0, 0);
  addBox(g, 22.8, 0.1, 22.8, MAT.turf, 0, 0.5, 0);
  // Reinforced concrete radar operations bunker
  addBox(g, 11.2, 4.2, 8.6, MAT.concreteDark, -4.8, 0.6, 4.2);
  addSandbagWall(g, 11.6, 1.2, -4.8, 0.6, 9.2, 0);
  // Tall tapered steel lattice radar mast
  for (const [lx, lz] of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, 22.0, 6), MAT.steel);
    leg.position.set(3.2 + lx * 0.65, 11.5, -2.8 + lz * 0.65);
    leg.rotation.z = lx > 0 ? 0.075 : -0.075;
    leg.rotation.x = lz > 0 ? -0.075 : 0.075;
    g.add(leg);
  }
  // Cross-bracing decks
  for (const dy of [6.0, 12.0, 18.0, 22.0]) {
    const s = 4.6 - dy * 0.12;
    addBox(g, s, 0.35, s, MAT.steel, 3.2, dy, -2.8);
  }
  // Wide radar dipole array at top
  addBox(g, 9.4, 0.35, 0.35, MAT.steel, 3.2, 23.0, -2.8);
  for (const ax of [-4.0, -2.0, 0, 2.0, 4.0]) {
    addBox(g, 0.22, 3.2, 0.22, MAT.brass, 3.2 + ax, 21.6, -2.8);
  }
  // Secondary Nissen generator shed
  addNissenHut(g, 7.0, 1.9, MAT.olive, -5.4, 0.6, -6.2, 0);
  return g;
}

/** 9. Parade Ground & Garrison Barracks (TOUR_STADIUM). */
function buildParadeBarracks() {
  const g = new THREE.Group();
  g.name = 'ww2-parade-barracks';
  addBox(g, 28.0, 0.45, 28.0, MAT.concrete, 0, 0, 0);
  // Open parade drill square in center
  addBox(g, 16.0, 0.08, 16.0, MAT.stoneDark, 0, 0.45, 1.5);
  // North two-story brick barracks
  addBox(g, 24.0, 6.4, 5.6, MAT.brick, 0, 0.45, -10.2);
  addGableRoof(g, 24.4, 2.2, 6.0, MAT.slate, 0, 6.85, -10.2);
  // East & West Nissen barracks wings
  addNissenHut(g, 12.0, 2.3, MAT.olive, -10.6, 0.45, 2.0, Math.PI / 2);
  addNissenHut(g, 12.0, 2.3, MAT.olive, 10.6, 0.45, 2.0, Math.PI / 2);
  // Corner timber watchtowers
  for (const wx of [-11.5, 11.5]) {
    addBox(g, 2.6, 5.2, 2.6, MAT.timber, wx, 0.45, 11.2);
    addBox(g, 3.2, 2.0, 3.2, MAT.oliveDark, wx, 5.65, 11.2);
    addGableRoof(g, 3.6, 1.2, 3.6, MAT.slate, wx, 7.65, 11.2);
  }
  // Central parade flagpole
  addCyl(g, 0.1, 0.14, 10.0, MAT.white, 0, 0.5, -2.5, 8);
  addBox(g, 2.4, 1.3, 0.08, MAT.crimson, 1.2, 8.9, -2.5);
  return g;
}

/** 10. Military Field Hospital (HEALTH_HOSPITAL). */
function buildFieldHospital() {
  const g = new THREE.Group();
  g.name = 'ww2-field-hospital';
  addBox(g, 24.0, 0.4, 22.0, MAT.concrete, 0, 0, 0);
  // Whitewashed main surgical block
  addBox(g, 18.0, 5.8, 7.6, MAT.white, 0, 0.4, -5.4);
  addBox(g, 18.4, 0.4, 8.0, MAT.slate, 0, 6.2, -5.4);
  // Prominent Red Cross on main roof for air-raid protection
  addRedCross(g, 0, 6.62, -5.4, 3.8, 1.15, 'y');
  // Twin Quonset triage wards
  addNissenHut(g, 10.4, 2.3, MAT.canvas, -5.8, 0.4, 4.6, 0);
  addNissenHut(g, 10.4, 2.3, MAT.canvas, 5.8, 0.4, 4.6, 0);
  // Red Cross wall sign at front
  addRedCross(g, 0, 3.4, -1.55, 2.0, 0.6, 'z');
  return g;
}

/** 11. War Memorial Cemetery (HEALTH_CEMETERY). */
function buildWarCemetery() {
  const g = new THREE.Group();
  g.name = 'ww2-war-cemetery';
  addBox(g, 22.0, 0.35, 22.0, MAT.stoneDark, 0, 0, 0);
  addBox(g, 20.6, 0.12, 20.6, MAT.turf, 0, 0.35, 0);
  // Low stone perimeter wall
  addBox(g, 21.0, 1.1, 0.5, MAT.stone, 0, 0.35, -10.2);
  addBox(g, 0.5, 1.1, 20.6, MAT.stone, -10.2, 0.35, 0);
  addBox(g, 0.5, 1.1, 20.6, MAT.stone, 10.2, 0.35, 0);
  // Central Cross of Sacrifice
  addBox(g, 3.4, 0.9, 3.4, MAT.stone, 0, 0.45, -5.8);
  addBox(g, 0.75, 6.4, 0.75, MAT.white, 0, 1.35, -5.8);
  addBox(g, 2.8, 0.7, 0.75, MAT.white, 0, 5.6, -5.8);
  // Neat rows of white Commonwealth-style headstones
  for (const rz of [-1.2, 1.6, 4.4, 7.2]) {
    for (const rx of [-7.2, -5.2, -3.2, 3.2, 5.2, 7.2]) {
      addBox(g, 0.58, 1.15, 0.22, MAT.white, rx, 0.45, rz);
    }
  }
  // Stone central path
  addBox(g, 2.8, 0.14, 15.0, MAT.stone, 0, 0.4, 2.4);
  return g;
}

/** 12. Military Police Post (POLICE_STATION). */
function buildMpGarrison() {
  const g = new THREE.Group();
  g.name = 'ww2-mp-garrison';
  addBox(g, 19.0, 0.35, 19.0, MAT.concrete, 0, 0, 0);
  // Brick & concrete MP guardhouse
  addBox(g, 12.8, 5.2, 8.8, MAT.brick, -1.6, 0.35, -2.4);
  addBox(g, 13.2, 0.5, 9.2, MAT.concreteDark, -1.6, 5.55, -2.4);
  // Corner concrete watchtower
  addBox(g, 3.8, 8.8, 3.8, MAT.concrete, 6.2, 0.35, -4.6);
  addBox(g, 4.4, 0.5, 4.4, MAT.slate, 6.2, 9.15, -4.6);
  // Checkpoint gatehouse & striped barrier bar
  addBox(g, 2.2, 2.8, 2.2, MAT.olive, -5.8, 0.35, 6.2);
  addBox(g, 8.0, 0.22, 0.22, MAT.white, -0.5, 1.4, 6.2);
  addBox(g, 2.0, 0.25, 0.25, MAT.crimson, -2.0, 1.4, 6.2);
  addBox(g, 2.0, 0.25, 0.25, MAT.crimson, 2.0, 1.4, 6.2);
  addSandbagWall(g, 5.4, 1.15, 5.2, 0.35, 6.2, 0);
  // Radio antenna
  addCyl(g, 0.06, 0.1, 4.2, MAT.steel, 6.2, 9.65, -4.6, 6);
  return g;
}

/** 13. Auxiliary Fire Service Station (FIRE_STATION). */
function buildAfsFireStation() {
  const g = new THREE.Group();
  g.name = 'ww2-afs-fire-station';
  addBox(g, 20.0, 0.35, 20.0, MAT.concrete, 0, 0, 0);
  // Red-brick appliance hall
  addBox(g, 14.8, 6.6, 11.4, MAT.brick, -1.2, 0.35, -1.2);
  addGableRoof(g, 15.2, 2.4, 11.8, MAT.slate, -1.2, 6.95, -1.2);
  // Twin crimson appliance bay doors
  addBox(g, 4.4, 4.0, 0.3, MAT.crimson, -4.4, 0.35, 4.55);
  addBox(g, 4.4, 4.0, 0.3, MAT.crimson, 1.8, 0.35, 4.55);
  // Tall brick hose-drying & lookout tower
  addBox(g, 3.8, 13.2, 3.8, MAT.brickDark, 6.8, 0.35, -4.6);
  addBox(g, 4.2, 0.6, 4.2, MAT.stone, 6.8, 13.55, -4.6);
  // Rooftop air-raid siren pole
  addCyl(g, 0.14, 0.18, 2.4, MAT.steel, 6.8, 14.15, -4.6, 8);
  addCyl(g, 0.45, 0.2, 0.8, MAT.crimson, 6.8, 16.4, -4.6, 10);
  return g;
}

/** 14. USO / ENSA Variety Hall (ART_THEATER). */
function buildUsoVarietyHall() {
  const g = new THREE.Group();
  g.name = 'ww2-uso-variety-hall';
  addBox(g, 21.0, 0.4, 21.0, MAT.concrete, 0, 0, 0);
  // 1940s Art Deco brick cinema hall
  addBox(g, 16.4, 8.6, 14.6, MAT.brick, 0, 0.4, -1.2);
  // Stepped Art Deco facade fin
  addBox(g, 9.6, 11.2, 1.6, MAT.stone, 0, 0.4, 6.0);
  addBox(g, 5.4, 12.8, 1.8, MAT.stoneDark, 0, 0.4, 6.1);
  // Marquee canopy
  addBox(g, 10.6, 1.2, 3.2, MAT.navy, 0, 3.8, 7.6);
  addBox(g, 10.8, 0.25, 3.3, MAT.brass, 0, 4.9, 7.6);
  // Sandbagged lobby flanks
  addSandbagWall(g, 3.4, 1.2, -5.8, 0.4, 7.6, 0);
  addSandbagWall(g, 3.4, 1.2, 5.8, 0.4, 7.6, 0);
  return g;
}

/** 15. Codebreaking & Cipher Manor (EDU_LIBRARY). */
function buildCipherManor() {
  const g = new THREE.Group();
  g.name = 'ww2-cipher-manor';
  addBox(g, 22.0, 0.4, 22.0, MAT.turf, 0, 0, 0);
  // Bletchley-style brick country mansion
  addBox(g, 16.0, 7.4, 8.2, MAT.brick, 0, 0.4, -4.8);
  addGableRoof(g, 16.4, 3.2, 8.6, MAT.slate, 0, 7.8, -4.8);
  // Gables & chimneys
  addBox(g, 4.6, 8.0, 9.2, MAT.stone, 0, 0.4, -4.6);
  addGableRoof(g, 5.0, 3.2, 9.6, MAT.slate, 0, 8.4, -4.6);
  // Wooden wartime codebreaking huts in front lawn
  addBox(g, 7.6, 2.8, 3.6, MAT.timber, -5.2, 0.4, 5.4);
  addGableRoof(g, 7.8, 1.1, 3.8, MAT.corrugated, -5.2, 3.2, 5.4);
  addBox(g, 7.6, 2.8, 3.6, MAT.timber, 5.2, 0.4, 5.4);
  addGableRoof(g, 7.8, 1.1, 3.8, MAT.corrugated, 5.2, 3.2, 5.4);
  return g;
}

/** 16. Victory Garden, Anderson Shelter & Barrage Balloon (PARK). */
function buildVictoryGarden() {
  const g = new THREE.Group();
  g.name = 'ww2-victory-garden';
  addBox(g, 18.0, 0.25, 18.0, MAT.turf, 0, 0, 0);
  // Raised vegetable allotment plots
  for (const bz of [-5.2, -1.6, 2.0]) {
    addBox(g, 6.2, 0.35, 2.2, MAT.soil, -4.2, 0.25, bz);
    addBox(g, 5.4, 0.32, 0.45, MAT.olive, -4.2, 0.58, bz - 0.55);
    addBox(g, 5.4, 0.32, 0.45, MAT.olive, -4.2, 0.58, bz + 0.55);
  }
  // Turf-covered Anderson air-raid shelter
  addNissenHut(g, 5.2, 1.65, MAT.turf, 4.2, 0.25, 4.2, 0);
  addSandbagWall(g, 3.6, 1.0, 6.9, 0.25, 4.2, Math.PI / 2);
  // Tethered silver wartime barrage balloon floating overhead!
  addBox(g, 2.2, 0.8, 2.2, MAT.olive, 3.6, 0.25, -4.2); // winch anchor
  addCyl(g, 0.04, 0.04, 15.0, MAT.steel, 3.6, 1.0, -4.2, 6); // tether cable
  const blimp = new THREE.Mesh(new THREE.SphereGeometry(2.8, 14, 10), MAT.balloon);
  blimp.scale.set(1.85, 0.82, 0.82);
  blimp.position.set(3.6, 17.6, -4.2);
  g.add(blimp);
  // Stabilizer tail fins
  addBox(g, 2.2, 2.6, 0.16, MAT.balloon, -0.6, 16.3, -4.2);
  addBox(g, 2.2, 0.16, 2.6, MAT.balloon, -0.6, 17.5, -4.2);
  return g;
}

/** 17. Naval Supply Dock (TRANS_HARBOR). */
function buildNavalDock() {
  const g = new THREE.Group();
  g.name = 'ww2-naval-dock';
  addBox(g, 24.0, 1.2, 20.0, MAT.concrete, 0, 0, 0);
  // Corrugated naval supply warehouse
  addBox(g, 13.0, 5.4, 8.2, MAT.navalGrey, -4.0, 1.2, -4.2);
  addGableRoof(g, 13.4, 2.0, 8.6, MAT.corrugated, -4.0, 6.6, -4.2);
  // Steel harbor gantry crane
  addBox(g, 3.6, 5.8, 3.6, MAT.steel, 6.2, 1.2, 3.8);
  addBox(g, 2.4, 2.2, 2.8, MAT.navalDark, 6.2, 7.0, 3.8);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 11.2), MAT.steel);
  boom.position.set(6.2, 10.6, 7.2);
  boom.rotation.x = -0.55;
  g.add(boom);
  // Stacked supply crates & coastal pillbox
  addBox(g, 2.2, 1.6, 2.2, MAT.timber, -6.5, 1.2, 4.4);
  addBox(g, 1.8, 1.4, 1.8, MAT.olive, -3.8, 1.2, 4.6);
  addBox(g, 3.8, 2.8, 3.8, MAT.concreteDark, 7.6, 1.2, -5.8);
  return g;
}

// ---------------------------------------------------------------------------
// ROAD & SERVICE VEHICLES (8 — nose +X, wheels on Y=0, metres)
// ---------------------------------------------------------------------------

/** 18. Willys 4x4 Military Jeep (ambient, nose +X). */
function buildWillysJeep(isMp = false) {
  const g = new THREE.Group();
  g.name = isMp ? 'ww2-mp-armored-car' : 'ww2-willys-jeep';
  const bodyMat = isMp ? MAT.oliveDark : MAT.olive;
  addWheel(g, 0.36, 0.22, -1.05, -0.74);
  addWheel(g, 0.36, 0.22, -1.05, 0.74);
  addWheel(g, 0.36, 0.22, 1.05, -0.74);
  addWheel(g, 0.36, 0.22, 1.05, 0.74);
  // Chassis tub & hood
  addBox(g, 3.1, 0.42, 1.48, bodyMat, 0, 0.36, 0);
  addBox(g, 1.15, 0.42, 1.28, bodyMat, 0.92, 0.78, 0);
  // White Allied star on hood (or MP white stripe)
  addBox(g, 0.44, 0.04, 0.44, MAT.white, 0.96, 1.2, 0);
  // Windshield frame
  addBox(g, 0.08, 0.56, 1.32, bodyMat, 0.28, 1.18, 0);
  addBox(g, 0.1, 0.38, 1.14, MAT.glass, 0.29, 1.28, 0);
  if (isMp) {
    // Armored MP hardtop & white MP band + siren light
    addBox(g, 1.65, 0.62, 1.38, bodyMat, -0.58, 1.16, 0);
    addBox(g, 1.68, 0.14, 1.4, MAT.white, -0.58, 1.42, 0);
    addCyl(g, 0.12, 0.14, 0.18, MAT.crimson, -0.2, 1.78, 0, 8);
  } else {
    // Open seats & canvas roll hoop
    addBox(g, 0.5, 0.42, 1.18, MAT.canvas, -0.35, 0.78, 0);
    addBox(g, 0.5, 0.42, 1.18, MAT.canvas, -1.12, 0.78, 0);
  }
  // Rear spare tire
  const spare = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.18, 12).rotateZ(Math.PI / 2),
    MAT.rubber,
  );
  spare.position.set(-1.62, 0.84, 0);
  g.add(spare);
  return g;
}

/** 19. 2.5-Ton 6x6 Military Cargo Truck ("Deuce and a Half", nose +X). */
function buildDeuceTruck() {
  const g = new THREE.Group();
  g.name = 'ww2-deuce-truck';
  for (const wx of [-2.2, -1.15, 1.95]) {
    addWheel(g, 0.48, 0.28, wx, -0.96);
    addWheel(g, 0.48, 0.28, wx, 0.96);
  }
  // Heavy frame
  addBox(g, 6.0, 0.34, 1.85, MAT.oliveDark, 0, 0.48, 0);
  // Long front engine hood & cab
  addBox(g, 1.45, 0.85, 1.62, MAT.olive, 2.22, 0.82, 0);
  addBox(g, 1.18, 1.32, 1.82, MAT.olive, 0.96, 0.82, 0);
  addBox(g, 0.12, 0.48, 1.56, MAT.glass, 1.52, 1.48, 0);
  // Rear cargo bed & arched canvas cover
  addBox(g, 3.55, 0.65, 1.94, MAT.olive, -1.42, 0.82, 0);
  addBox(g, 3.45, 1.15, 1.86, MAT.canvas, -1.42, 1.47, 0);
  const arch = new THREE.Mesh(
    new THREE.CylinderGeometry(0.93, 0.93, 3.45, 12, 1, false, 0, Math.PI),
    MAT.canvas,
  );
  arch.rotation.z = Math.PI / 2;
  arch.rotation.x = -Math.PI / 2;
  arch.position.set(-1.42, 2.6, 0);
  g.add(arch);
  return g;
}

/** 20. 1940s Civilian Sedan (ambient, nose +X). */
function buildVintageSedan() {
  const g = new THREE.Group();
  g.name = 'ww2-vintage-sedan';
  addWheel(g, 0.35, 0.2, -1.28, -0.76);
  addWheel(g, 0.35, 0.2, -1.28, 0.76);
  addWheel(g, 0.35, 0.2, 1.28, -0.76);
  addWheel(g, 0.35, 0.2, 1.28, 0.76);
  // Running boards & lower body
  addBox(g, 4.1, 0.48, 1.62, MAT.navy, 0, 0.34, 0);
  // Rounded hood & chrome radiator grille
  addBox(g, 1.35, 0.44, 1.24, MAT.navy, 1.28, 0.82, 0);
  addBox(g, 0.12, 0.56, 0.62, MAT.steel, 2.02, 0.66, 0);
  // Passenger cabin
  addBox(g, 1.92, 0.72, 1.46, MAT.navy, -0.22, 0.82, 0);
  addBox(g, 1.62, 0.42, 1.5, MAT.glass, -0.22, 1.0, 0);
  // Sloped trunk
  addBox(g, 0.85, 0.38, 1.44, MAT.navy, -1.52, 0.82, 0);
  return g;
}

/** 21. 1940s AFS Fire Engine (serviceRole: 'fire', nose +X). */
function buildAfsFireEngine() {
  const g = new THREE.Group();
  g.name = 'ww2-afs-fire-engine';
  addWheel(g, 0.46, 0.28, -1.9, -0.96);
  addWheel(g, 0.46, 0.28, -1.9, 0.96);
  addWheel(g, 0.46, 0.28, 1.95, -0.96);
  addWheel(g, 0.46, 0.28, 1.95, 0.96);
  addBox(g, 6.4, 0.36, 1.92, MAT.charcoal, 0, 0.46, 0);
  // Hood & crimson cab
  addBox(g, 1.4, 0.82, 1.58, MAT.crimson, 2.35, 0.82, 0);
  addBox(g, 1.4, 1.38, 1.88, MAT.crimson, 1.0, 0.82, 0);
  addBox(g, 0.12, 0.5, 1.6, MAT.glass, 1.68, 1.52, 0);
  // Pump body & hose reels
  addBox(g, 3.6, 1.1, 1.92, MAT.crimson, -1.42, 0.82, 0);
  addBox(g, 3.65, 0.2, 1.95, MAT.brass, -1.42, 1.42, 0);
  // Wooden extension ladder on roof rack
  addBox(g, 4.8, 0.16, 0.52, MAT.timber, -0.6, 2.25, 0);
  // Brass warning bell
  addCyl(g, 0.12, 0.18, 0.24, MAT.brass, 1.45, 2.2, 0, 10);
  return g;
}

/** 22. Military Field Ambulance (serviceRole: 'ambulance', nose +X). */
function buildFieldAmbulance() {
  const g = new THREE.Group();
  g.name = 'ww2-field-ambulance';
  addWheel(g, 0.42, 0.24, -1.55, -0.88);
  addWheel(g, 0.42, 0.24, -1.55, 0.88);
  addWheel(g, 0.42, 0.24, 1.55, -0.88);
  addWheel(g, 0.42, 0.24, 1.55, 0.88);
  addBox(g, 5.1, 0.34, 1.78, MAT.oliveDark, 0, 0.42, 0);
  // Dodge WC-54 style nose & boxy ambulance body
  addBox(g, 1.35, 0.72, 1.46, MAT.olive, 1.82, 0.76, 0);
  addBox(g, 3.55, 1.46, 1.82, MAT.olive, -0.62, 0.76, 0);
  addBox(g, 0.12, 0.46, 1.54, MAT.glass, 1.14, 1.48, 0);
  // Crisp Red Cross emblems on roof and both sides
  addRedCross(g, -0.65, 2.22, 0, 1.05, 0.34, 'y');
  addBox(g, 0.96, 0.96, 1.88, MAT.white, -0.85, 1.04, 0);
  addBox(g, 0.72, 0.24, 1.92, MAT.crimson, -0.85, 1.4, 0);
  addBox(g, 0.24, 0.72, 1.92, MAT.crimson, -0.85, 1.16, 0);
  return g;
}

/** 23. Wartime Salvage & Scrap Lorry (serviceRole: 'garbage', nose +X). */
function buildSalvageLorry() {
  const g = new THREE.Group();
  g.name = 'ww2-salvage-lorry';
  addWheel(g, 0.45, 0.26, -1.8, -0.94);
  addWheel(g, 0.45, 0.26, -1.8, 0.94);
  addWheel(g, 0.45, 0.26, 1.8, -0.94);
  addWheel(g, 0.45, 0.26, 1.8, 0.94);
  addBox(g, 5.8, 0.34, 1.86, MAT.charcoal, 0, 0.45, 0);
  addBox(g, 1.3, 0.78, 1.52, MAT.navalGrey, 2.15, 0.79, 0);
  addBox(g, 1.25, 1.32, 1.82, MAT.navalGrey, 0.9, 0.79, 0);
  addBox(g, 0.12, 0.46, 1.54, MAT.glass, 1.5, 1.48, 0);
  // Open timber-slatted salvage bed piled with scrap metal
  addBox(g, 3.5, 0.88, 1.9, MAT.timber, -1.35, 0.79, 0);
  addBox(g, 1.4, 0.75, 1.3, MAT.rust, -1.8, 1.42, -0.15);
  addBox(g, 1.2, 0.65, 1.1, MAT.steel, -0.6, 1.42, 0.2);
  return g;
}

/** 24. 1940s Wartime Double-Decker Bus (serviceRole: 'bus', nose +X). */
function buildWartimeBus() {
  const g = new THREE.Group();
  g.name = 'ww2-wartime-bus';
  addWheel(g, 0.48, 0.28, -2.5, -1.04);
  addWheel(g, 0.48, 0.28, -2.5, 1.04);
  addWheel(g, 0.48, 0.28, 2.6, -1.04);
  addWheel(g, 0.48, 0.28, 2.6, 1.04);
  // Half-cab front nose
  addBox(g, 1.25, 1.1, 1.2, MAT.crimson, 3.45, 0.55, 0.35);
  // Lower & upper deck body
  addBox(g, 7.6, 1.75, 2.25, MAT.crimson, -0.35, 0.52, 0);
  addBox(g, 7.8, 1.65, 2.25, MAT.crimson, -0.25, 2.27, 0);
  // Cream mid-deck utility stripe
  addBox(g, 7.84, 0.24, 2.29, MAT.white, -0.25, 2.18, 0);
  // Upper & lower deck windows
  addBox(g, 6.4, 0.68, 2.29, MAT.glass, -0.35, 1.22, 0);
  addBox(g, 6.8, 0.68, 2.29, MAT.glass, -0.25, 2.95, 0);
  // Grey utility roof
  addBox(g, 7.7, 0.18, 2.18, MAT.navalGrey, -0.25, 3.92, 0);
  return g;
}

/** 25. 1940s London Black Cab (serviceRole: 'taxi', nose +X). */
function buildBlackCab() {
  const g = new THREE.Group();
  g.name = 'ww2-black-cab';
  addWheel(g, 0.36, 0.2, -1.26, -0.78);
  addWheel(g, 0.36, 0.2, -1.26, 0.78);
  addWheel(g, 0.36, 0.2, 1.26, -0.78);
  addWheel(g, 0.36, 0.2, 1.26, 0.78);
  // Classic tall upright Austin FX-style black cab body & running boards
  addBox(g, 4.15, 0.46, 1.66, MAT.charcoal, 0, 0.34, 0);
  // Upright hood & chrome radiator grille
  addBox(g, 1.32, 0.54, 1.18, MAT.charcoal, 1.3, 0.8, 0);
  addBox(g, 0.12, 0.62, 0.6, MAT.steel, 2.0, 0.66, 0);
  // Tall upright passenger compartment
  addBox(g, 2.15, 0.96, 1.54, MAT.charcoal, -0.45, 0.8, 0);
  addBox(g, 1.82, 0.54, 1.58, MAT.glass, -0.45, 1.12, 0);
  // Illuminated amber/brass "TAXI" roof sign above windshield
  addBox(g, 0.24, 0.22, 0.56, MAT.brass, 0.42, 1.76, 0);
  return g;
}

/** 26. M4 Sherman Medium Tank (ambient, nose +X). */
function buildShermanTank() {
  const g = new THREE.Group();
  g.name = 'ww2-sherman-tank';
  // Left & right armored caterpillar track assemblies
  for (const tz of [-1.05, 1.05]) {
    addBox(g, 5.2, 0.88, 0.58, MAT.charcoal, 0, 0.02, tz);
    for (const bx of [-2.0, -1.0, 0, 1.0, 2.0]) {
      const bogie = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.62, 10).rotateX(Math.PI / 2),
        MAT.oliveDark,
      );
      bogie.position.set(bx, 0.36, tz);
      g.add(bogie);
    }
  }
  // Tall sloped Sherman armored hull
  addBox(g, 4.9, 0.98, 2.25, MAT.olive, 0, 0.62, 0);
  // Sloped front glacis plate (+X)
  const glacis = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.86, 2.15), MAT.olive);
  glacis.position.set(2.35, 1.02, 0);
  glacis.rotation.z = -0.58;
  g.add(glacis);
  // Rounded cast turret
  addCyl(g, 0.95, 1.08, 0.82, MAT.oliveDark, 0.15, 1.6, 0, 12);
  // Commander cupola hatch
  addCyl(g, 0.32, 0.34, 0.24, MAT.olive, -0.18, 2.42, -0.25, 10);
  // White Allied star on turret sides & hull top
  addBox(g, 0.52, 0.05, 0.52, MAT.white, -1.45, 1.61, 0);
  addBox(g, 0.44, 0.44, 2.02, MAT.white, 0.15, 1.82, 0);
  // Gun mantlet & 75mm main barrel pointing +X
  addBox(g, 0.48, 0.48, 0.82, MAT.olive, 1.15, 1.8, 0);
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.12, 2.85, 10).rotateZ(-Math.PI / 2),
    MAT.oliveDark,
  );
  barrel.position.set(2.55, 2.04, 0);
  g.add(barrel);
  return g;
}

/** 27. M3 Military Armored Half-Track (ambient, nose +X). */
function buildHalfTrack() {
  const g = new THREE.Group();
  g.name = 'ww2-half-track';
  // Front steering wheels
  addWheel(g, 0.44, 0.26, 2.1, -0.92);
  addWheel(g, 0.44, 0.26, 2.1, 0.92);
  // Rear caterpillar track pods
  for (const tz of [-0.92, 0.92]) {
    addBox(g, 2.65, 0.78, 0.42, MAT.charcoal, -1.2, 0.02, tz);
    for (const bx of [-2.1, -1.2, -0.3]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, 0.46, 10).rotateX(Math.PI / 2),
        MAT.oliveDark,
      );
      wheel.position.set(bx, 0.34, tz);
      g.add(wheel);
    }
  }
  // Armored chassis & louvred engine hood
  addBox(g, 5.75, 0.36, 1.88, MAT.oliveDark, 0, 0.44, 0);
  addBox(g, 1.75, 0.86, 1.56, MAT.olive, 1.9, 0.8, 0);
  // Armored cab with slit visor
  addBox(g, 1.05, 0.96, 1.86, MAT.olive, 0.55, 0.8, 0);
  addBox(g, 0.14, 0.28, 1.54, MAT.charcoal, 1.08, 1.38, 0);
  // Open-top armored rear troop compartment & white star
  addBox(g, 3.1, 0.96, 1.92, MAT.olive, -1.48, 0.8, 0);
  addBox(g, 2.7, 0.72, 1.56, MAT.oliveDark, -1.48, 1.08, 0);
  addBox(g, 0.48, 0.48, 1.96, MAT.white, -1.4, 1.06, 0);
  return g;
}

/** 28. Allied Command Staff Car (ambient, nose +X). */
function buildStaffCar() {
  const g = new THREE.Group();
  g.name = 'ww2-staff-car';
  addWheel(g, 0.36, 0.22, -1.42, -0.8);
  addWheel(g, 0.36, 0.22, -1.42, 0.8);
  addWheel(g, 0.36, 0.22, 1.42, -0.8);
  addWheel(g, 0.36, 0.22, 1.42, 0.8);
  // Long olive-drab 1940s officer touring sedan
  addBox(g, 4.5, 0.48, 1.72, MAT.olive, 0, 0.35, 0);
  addBox(g, 1.55, 0.44, 1.32, MAT.olive, 1.38, 0.83, 0);
  addBox(g, 0.12, 0.54, 0.68, MAT.oliveDark, 2.22, 0.68, 0);
  // Passenger cabin & windows
  addBox(g, 2.1, 0.72, 1.54, MAT.olive, -0.25, 0.83, 0);
  addBox(g, 1.78, 0.42, 1.58, MAT.glass, -0.25, 1.02, 0);
  addBox(g, 0.95, 0.38, 1.5, MAT.olive, -1.68, 0.83, 0);
  // White command star on doors & crimson fender command pennant
  addBox(g, 0.42, 0.42, 1.76, MAT.white, 0.15, 0.56, 0);
  addCyl(g, 0.02, 0.02, 0.55, MAT.steel, 1.95, 0.85, 0.76, 6);
  addBox(g, 0.28, 0.18, 0.04, MAT.crimson, 1.82, 1.22, 0.76);
  return g;
}

// ---------------------------------------------------------------------------
// MARITIME VESSELS (2 — bow +X, waterline Y=0)
// ---------------------------------------------------------------------------

/** 25. WW2 Liberty Cargo Ship (roles: cargo, fishing — bow +X). */
function buildLibertyShip() {
  const g = new THREE.Group();
  g.name = 'ww2-liberty-ship';
  // Battleship-grey steel hull
  addBox(g, 14.4, 2.1, 4.4, MAT.navalGrey, 0, 0, 0);
  addBox(g, 14.6, 0.35, 4.5, MAT.crimson, 0, -0.1, 0); // waterline red anti-fouling
  // Tapered bow (+X) & stern (-X)
  const bow = new THREE.Mesh(new THREE.ConeGeometry(2.2, 3.6, 4).rotateY(Math.PI / 4).rotateZ(-Math.PI / 2), MAT.navalGrey);
  bow.position.set(8.6, 1.1, 0);
  g.add(bow);
  const stern = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2.6, 4).rotateY(Math.PI / 4).rotateZ(Math.PI / 2), MAT.navalGrey);
  stern.position.set(-8.1, 1.0, 0);
  g.add(stern);
  // Midship bridge superstructure & funnel
  addBox(g, 4.2, 2.6, 3.6, MAT.navalGrey, -0.4, 2.1, 0);
  addBox(g, 2.6, 1.4, 3.0, MAT.white, -0.2, 4.7, 0);
  addBox(g, 0.15, 0.55, 2.5, MAT.glass, 1.12, 5.15, 0);
  addCyl(g, 0.52, 0.58, 3.2, MAT.charcoal, -1.6, 4.7, 0, 10);
  addCyl(g, 0.55, 0.55, 0.5, MAT.crimson, -1.6, 6.8, 0, 10);
  // Forward & aft cargo derrick masts + deck crates
  for (const mx of [-5.2, 4.4]) {
    addCyl(g, 0.14, 0.2, 6.2, MAT.steel, mx, 2.1, 0, 8);
    addBox(g, 2.2, 1.2, 2.4, MAT.olive, mx + (mx < 0 ? 1.5 : -1.5), 2.1, 0);
  }
  return g;
}

/** 26. WW2 Naval Patrol Corvette (roles: ferry, yacht, superyacht, sailboat — bow +X). */
function buildPatrolCorvette() {
  const g = new THREE.Group();
  g.name = 'ww2-patrol-corvette';
  addBox(g, 11.4, 1.6, 3.2, MAT.navalGrey, 0, 0, 0);
  addBox(g, 11.6, 0.25, 3.3, MAT.navalDark, 0, -0.05, 0);
  // Sharp warship bow (+X)
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.65, 3.8, 4).rotateY(Math.PI / 4).rotateZ(-Math.PI / 2), MAT.navalGrey);
  bow.position.set(7.2, 0.9, 0);
  g.add(bow);
  // Forward bridge & radar mast
  addBox(g, 3.4, 2.1, 2.4, MAT.navalGrey, 1.0, 1.6, 0);
  addBox(g, 1.8, 1.1, 2.1, MAT.navalDark, 1.4, 3.7, 0);
  addCyl(g, 0.1, 0.18, 4.6, MAT.steel, 0.8, 4.8, 0, 8);
  addBox(g, 0.2, 0.45, 1.8, MAT.brass, 0.8, 8.6, 0);
  // Slanted naval funnel
  addCyl(g, 0.4, 0.46, 2.4, MAT.navalDark, -1.6, 1.6, 0, 10);
  // Bow deck gun turret
  addCyl(g, 0.65, 0.72, 0.85, MAT.navalDark, 4.4, 1.6, 0, 10);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.2, 8).rotateZ(-Math.PI / 2), MAT.steel);
  barrel.position.set(5.6, 2.1, 0);
  g.add(barrel);
  // Aft depth-charge racks
  addBox(g, 1.8, 0.65, 1.6, MAT.oliveDark, -4.4, 1.6, 0);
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
  // Residential (3)
  await exportGlb(buildBrickTerrace(), 'brick-terrace.glb');
  await exportGlb(buildWartimeTenement(), 'wartime-tenement.glb');
  await exportGlb(buildNissenQuarters(), 'nissen-quarters.glb');
  // Civic, Military & Landmarks (14)
  await exportGlb(buildWarCabinetHall(), 'war-cabinet-hall.glb');
  await exportGlb(buildAlliedWarRoom(), 'allied-war-room.glb');
  await exportGlb(buildMinistryInfo(), 'ministry-info.glb');
  await exportGlb(buildVictoryCenotaph(), 'victory-cenotaph.glb');
  await exportGlb(buildRadarStation(), 'radar-station.glb');
  await exportGlb(buildParadeBarracks(), 'parade-barracks.glb');
  await exportGlb(buildFieldHospital(), 'field-hospital.glb');
  await exportGlb(buildWarCemetery(), 'war-cemetery.glb');
  await exportGlb(buildMpGarrison(), 'mp-garrison.glb');
  await exportGlb(buildAfsFireStation(), 'afs-fire-station.glb');
  await exportGlb(buildUsoVarietyHall(), 'uso-variety-hall.glb');
  await exportGlb(buildCipherManor(), 'cipher-manor.glb');
  await exportGlb(buildVictoryGarden(), 'victory-garden.glb');
  await exportGlb(buildNavalDock(), 'naval-dock.glb');
  // Vehicles (12)
  await exportGlb(buildWillysJeep(false), 'willys-jeep.glb');
  await exportGlb(buildDeuceTruck(), 'deuce-truck.glb');
  await exportGlb(buildVintageSedan(), 'vintage-sedan.glb');
  await exportGlb(buildShermanTank(), 'sherman-tank.glb');
  await exportGlb(buildHalfTrack(), 'half-track.glb');
  await exportGlb(buildStaffCar(), 'staff-car.glb');
  await exportGlb(buildWillysJeep(true), 'mp-armored-car.glb');
  await exportGlb(buildAfsFireEngine(), 'afs-fire-engine.glb');
  await exportGlb(buildFieldAmbulance(), 'field-ambulance.glb');
  await exportGlb(buildSalvageLorry(), 'salvage-lorry.glb');
  await exportGlb(buildWartimeBus(), 'wartime-bus.glb');
  await exportGlb(buildBlackCab(), 'black-cab.glb');
  // Boats (2)
  await exportGlb(buildLibertyShip(), 'liberty-ship.glb');
  await exportGlb(buildPatrolCorvette(), 'patrol-corvette.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
