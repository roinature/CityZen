#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

// Minimal FileReader polyfill for Three.js GLTFExporter under Node.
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

const OUT_DIR = path.resolve('dlc/roman-times/models');

// Shared Roman architectural palette
const MAT = {
  travertine: new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.86, metalness: 0.03 }),
  travertineDark: new THREE.MeshStandardMaterial({ color: 0xb9ac96, roughness: 0.9, metalness: 0.04 }),
  marble: new THREE.MeshStandardMaterial({ color: 0xeee8dc, roughness: 0.55, metalness: 0.05 }),
  ochre: new THREE.MeshStandardMaterial({ color: 0xd6b084, roughness: 0.85, metalness: 0.02 }),
  plaster: new THREE.MeshStandardMaterial({ color: 0xe3d2b6, roughness: 0.85, metalness: 0.02 }),
  terracotta: new THREE.MeshStandardMaterial({ color: 0xb85c3c, roughness: 0.82, metalness: 0.04 }),
  terracottaDark: new THREE.MeshStandardMaterial({ color: 0x99482e, roughness: 0.85, metalness: 0.04 }),
  timber: new THREE.MeshStandardMaterial({ color: 0x6b4528, roughness: 0.88, metalness: 0.02 }),
  archVoid: new THREE.MeshStandardMaterial({ color: 0x3a2e25, roughness: 0.95, metalness: 0.0 }),
  water: new THREE.MeshStandardMaterial({ color: 0x2b9ed4, roughness: 0.2, metalness: 0.1 }),
  sand: new THREE.MeshStandardMaterial({ color: 0xd9c29c, roughness: 0.92, metalness: 0.0 }),
  cypress: new THREE.MeshStandardMaterial({ color: 0x355432, roughness: 0.9, metalness: 0.0 }),
  garden: new THREE.MeshStandardMaterial({ color: 0x6d8b4a, roughness: 0.9, metalness: 0.0 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xc9a652, roughness: 0.4, metalness: 0.45 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0x8f2424, roughness: 0.72, metalness: 0.08 }),
  bronze: new THREE.MeshStandardMaterial({ color: 0x9c7338, roughness: 0.45, metalness: 0.5 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.55, metalness: 0.6 }),
  horseChestnut: new THREE.MeshStandardMaterial({ color: 0x7b4827, roughness: 0.82, metalness: 0.02 }),
  horseWhite: new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.8, metalness: 0.02 }),
  horseMane: new THREE.MeshStandardMaterial({ color: 0x2c1d14, roughness: 0.9, metalness: 0.0 }),
  linen: new THREE.MeshStandardMaterial({ color: 0xdfd3bc, roughness: 0.9, metalness: 0.0 }),
  purple: new THREE.MeshStandardMaterial({ color: 0x5c2459, roughness: 0.7, metalness: 0.1 }),
};

function addBox(group, w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  group.add(m);
  return m;
}

function addCyl(group, rTop, rBot, h, mat, x = 0, y = 0, z = 0, segs = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  group.add(m);
  return m;
}

function addCypress(group, x, y, z, scale = 1) {
  addCyl(group, 0.12 * scale, 0.16 * scale, 0.9 * scale, MAT.timber, x, y, z, 6);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.65 * scale, 3.6 * scale, 7), MAT.cypress);
  crown.position.set(x, y + 0.8 * scale + 1.8 * scale, z);
  group.add(crown);
}

/** 1. Roman Insula (4-story urban apartment block with ground-floor tabernae & courtyard). */
function buildInsula() {
  const g = new THREE.Group();
  g.name = 'roman-insula';
  // 20m x 20m footprint, ~15m tall
  addBox(g, 20.6, 0.4, 20.6, MAT.travertineDark, 0, 0, 0);

  // Ground-floor stone base (4 wings framing an inner courtyard)
  addBox(g, 20, 3.6, 5.2, MAT.travertine, 0, 0.4, 7.4);
  addBox(g, 20, 3.6, 5.2, MAT.travertine, 0, 0.4, -7.4);
  addBox(g, 5.2, 3.6, 9.6, MAT.travertine, -7.4, 0.4, 0);
  addBox(g, 5.2, 3.6, 9.6, MAT.travertine, 7.4, 0.4, 0);

  // Ground-floor recessed shopfront arches (tabernae) on front & back
  for (const sx of [-6.5, -2.2, 2.2, 6.5]) {
    addBox(g, 2.4, 2.6, 0.25, MAT.archVoid, sx, 0.4, 10.02);
    addBox(g, 2.8, 0.35, 0.35, MAT.travertineDark, sx, 3.0, 10.05);
    addBox(g, 2.4, 2.6, 0.25, MAT.archVoid, sx, 0.4, -10.02);
  }

  // Cornice separating ground stone from upper ochre/plaster floors
  addBox(g, 20.4, 0.45, 20.4, MAT.travertineDark, 0, 4.0, 0);

  // Upper 3 stories (ochre plaster) around inner courtyard
  const upperH = 9.2;
  addBox(g, 19.6, upperH, 5.0, MAT.ochre, 0, 4.45, 7.3);
  addBox(g, 19.6, upperH, 5.0, MAT.ochre, 0, 4.45, -7.3);
  addBox(g, 5.0, upperH, 9.6, MAT.plaster, -7.3, 4.45, 0);
  addBox(g, 5.0, upperH, 9.6, MAT.plaster, 7.3, 4.45, 0);

  // Shuttered apartment windows across 3 upper stories
  for (const wy of [5.6, 8.6, 11.4]) {
    for (const wx of [-7.2, -3.6, 0, 3.6, 7.2]) {
      addBox(g, 1.3, 1.6, 0.16, MAT.archVoid, wx, wy, 9.82);
      addBox(g, 1.5, 0.18, 0.28, MAT.timber, wx, wy - 0.12, 9.88);
      addBox(g, 1.3, 1.6, 0.16, MAT.archVoid, wx, wy, -9.82);
    }
    for (const wz of [-4.2, 0, 4.2]) {
      addBox(g, 0.16, 1.6, 1.3, MAT.archVoid, 9.82, wy, wz);
      addBox(g, 0.16, 1.6, 1.3, MAT.archVoid, -9.82, wy, wz);
    }
  }

  // Terracotta pitched roof bands around the courtyard
  addBox(g, 20.4, 0.9, 5.6, MAT.terracotta, 0, 13.65, 7.3);
  addBox(g, 20.4, 0.9, 5.6, MAT.terracotta, 0, 13.65, -7.3);
  addBox(g, 5.6, 0.9, 9.6, MAT.terracottaDark, -7.3, 13.65, 0);
  addBox(g, 5.6, 0.9, 9.6, MAT.terracottaDark, 7.3, 13.65, 0);

  // Inner courtyard garden & stone wellhead
  addBox(g, 9.4, 0.25, 9.4, MAT.garden, 0, 0.4, 0);
  addCyl(g, 0.9, 0.95, 0.85, MAT.travertine, 0, 0.65, 0, 12);
  addCyl(g, 0.72, 0.72, 0.1, MAT.water, 0, 1.42, 0, 12);

  return g;
}

/** 2. Roman Domus (peristyle courtyard townhouse with impluvium & terracotta roofs). */
function buildDomus() {
  const g = new THREE.Group();
  g.name = 'roman-domus';
  addBox(g, 20.4, 0.35, 20.4, MAT.travertineDark, 0, 0, 0);

  // Outer perimeter walls (warm Roman plaster)
  addBox(g, 19.6, 4.4, 4.4, MAT.plaster, 0, 0.35, 7.6);
  addBox(g, 19.6, 5.2, 5.2, MAT.plaster, 0, 0.35, -7.2);
  addBox(g, 4.2, 4.4, 10.0, MAT.plaster, -7.7, 0.35, 0.2);
  addBox(g, 4.2, 4.4, 10.0, MAT.plaster, 7.7, 0.35, 0.2);

  // Street entrance vestibule (+Z)
  addBox(g, 2.8, 3.2, 0.3, MAT.timber, 0, 0.35, 9.82);
  addBox(g, 3.4, 0.4, 0.45, MAT.travertine, 0, 3.55, 9.85);

  // Peristyle colonnade surrounding the central atrium/garden
  for (const cx of [-4.6, -1.6, 1.6, 4.6]) {
    addCyl(g, 0.22, 0.26, 3.6, MAT.marble, cx, 0.35, 4.6, 10);
    addCyl(g, 0.22, 0.26, 3.6, MAT.marble, cx, 0.35, -3.8, 10);
  }
  for (const cz of [-1.2, 1.8]) {
    addCyl(g, 0.22, 0.26, 3.6, MAT.marble, -4.6, 0.35, cz, 10);
    addCyl(g, 0.22, 0.26, 3.6, MAT.marble, 4.6, 0.35, cz, 10);
  }

  // Central marble impluvium reflecting pool
  addBox(g, 9.6, 0.2, 8.6, MAT.garden, 0, 0.35, 0.4);
  addBox(g, 4.4, 0.45, 3.6, MAT.marble, 0, 0.45, 0.4);
  addBox(g, 3.6, 0.12, 2.8, MAT.water, 0, 0.8, 0.4);

  // Terracotta roofs
  addBox(g, 20.4, 0.9, 5.2, MAT.terracotta, 0, 4.75, 7.4);
  addBox(g, 20.4, 1.1, 6.0, MAT.terracotta, 0, 5.55, -7.0);
  addBox(g, 5.0, 0.9, 10.4, MAT.terracottaDark, -7.5, 4.75, 0.2);
  addBox(g, 5.0, 0.9, 10.4, MAT.terracottaDark, 7.5, 4.75, 0.2);

  addCypress(g, -3.2, 0.5, -2.2, 0.9);
  addCypress(g, 3.2, 0.5, -2.2, 0.9);
  return g;
}

/** 3. Roman Villa (grand 4x4 patrician estate with colonnaded portico & gardens). */
function buildVilla() {
  const g = new THREE.Group();
  g.name = 'roman-villa';
  addBox(g, 27.6, 0.5, 27.6, MAT.travertineDark, 0, 0, 0);
  addBox(g, 26.4, 0.15, 26.4, MAT.garden, 0, 0.5, 0);

  // Raised travertine terrace for main house
  addBox(g, 22.0, 0.8, 12.0, MAT.travertine, 0, 0.5, -4.5);
  // Central two-story main hall
  addBox(g, 11.0, 7.4, 9.6, MAT.marble, 0, 1.3, -5.0);
  // Flanking residential wings
  addBox(g, 6.4, 4.8, 12.0, MAT.plaster, -8.2, 1.3, -2.0);
  addBox(g, 6.4, 4.8, 12.0, MAT.plaster, 8.2, 1.3, -2.0);

  // Grand front portico with 6 columns
  for (const cx of [-4.5, -2.7, -0.9, 0.9, 2.7, 4.5]) {
    addCyl(g, 0.28, 0.34, 5.6, MAT.marble, cx, 1.3, 0.8, 12);
  }
  addBox(g, 10.8, 0.7, 2.2, MAT.travertine, 0, 6.9, 0.3);

  // Terracotta pitched roofs
  const mainRoof = new THREE.Mesh(new THREE.ConeGeometry(8.6, 2.8, 4).rotateY(Math.PI / 4), MAT.terracotta);
  mainRoof.position.set(0, 10.1, -5.0);
  g.add(mainRoof);
  addBox(g, 7.0, 1.0, 12.6, MAT.terracottaDark, -8.2, 6.1, -2.0);
  addBox(g, 7.0, 1.0, 12.6, MAT.terracottaDark, 8.2, 6.1, -2.0);

  // Front formal garden reflecting pool & cypresses
  addBox(g, 7.6, 0.45, 4.6, MAT.marble, 0, 0.65, 7.5);
  addBox(g, 6.6, 0.12, 3.6, MAT.water, 0, 1.0, 7.5);
  for (const [cx, cz] of [[-9.5, 7.5], [9.5, 7.5], [-6.5, 10.5], [6.5, 10.5]]) {
    addCypress(g, cx, 0.6, cz, 1.15);
  }
  return g;
}

/** 4. Colosseum (monumental 3-tier elliptical travertine amphitheater for TOUR_STADIUM). */
function buildColosseum() {
  const g = new THREE.Group();
  g.name = 'roman-colosseum';
  const rx = 18.0;
  const rz = 14.5;

  // Stone plaza apron & sandy arena floor
  const apron = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.4, 32), MAT.travertineDark);
  apron.scale.set(rx + 1.4, 1, rz + 1.4);
  apron.position.y = 0.2;
  g.add(apron);

  const arena = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.45, 28), MAT.sand);
  arena.scale.set(rx * 0.56, 1, rz * 0.56);
  arena.position.y = 0.25;
  g.add(arena);

  // Inner stepped cavea seating rings
  for (let tier = 0; tier < 3; tier++) {
    const f = 0.62 + tier * 0.11;
    const h = 2.6 + tier * 2.5;
    const segs = 28;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const x = Math.cos(am) * rx * f;
      const z = Math.sin(am) * rz * f;
      const chord = Math.hypot(
        (Math.cos(a1) - Math.cos(a0)) * rx * f,
        (Math.sin(a1) - Math.sin(a0)) * rz * f,
      );
      const seat = new THREE.Mesh(new THREE.BoxGeometry(chord * 1.06, h, 2.2), MAT.travertineDark);
      seat.position.set(x, 0.4 + h / 2, z);
      seat.rotation.y = -am + Math.PI / 2;
      g.add(seat);
    }
  }

  // Iconic 3-story outer travertine arcade with 32 piers & continuous cornice bands
  const bays = 32;
  const wallH = 13.2;
  for (let i = 0; i < bays; i++) {
    const a = (i / bays) * Math.PI * 2;
    const nextA = ((i + 1) / bays) * Math.PI * 2;
    const midA = (a + nextA) / 2;
    const px = Math.cos(a) * rx;
    const pz = Math.sin(a) * rz;

    // Vertical travertine pier
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.15, wallH, 1.8), MAT.travertine);
    pier.position.set(px, 0.4 + wallH / 2, pz);
    pier.rotation.y = -a + Math.PI / 2;
    g.add(pier);

    // 3 horizontal architrave/spandrel rings between piers (creating open Roman arch bays)
    const mx = Math.cos(midA) * rx;
    const mz = Math.sin(midA) * rz;
    const span = Math.hypot(
      (Math.cos(nextA) - Math.cos(a)) * rx,
      (Math.sin(nextA) - Math.sin(a)) * rz,
    );
    for (const ry of [3.8, 7.6, 11.4, 13.0]) {
      const bandH = ry === 13.0 ? 1.2 : 1.05;
      const band = new THREE.Mesh(new THREE.BoxGeometry(span * 1.05, bandH, 1.9), ry === 13.0 ? MAT.travertineDark : MAT.travertine);
      band.position.set(mx, 0.4 + ry, mz);
      band.rotation.y = -midA + Math.PI / 2;
      g.add(band);
    }
  }

  return g;
}

/** 5. Temple of Jupiter (hexastyle Roman marble temple on raised podium for TOUR_LANDMARK). */
function buildTempleOfJupiter() {
  const g = new THREE.Group();
  g.name = 'roman-temple-jupiter';

  // Wide raised travertine podium & front grand staircase (+Z)
  addBox(g, 16.0, 2.2, 22.0, MAT.travertine, 0, 0, -1.0);
  for (let s = 0; s < 5; s++) {
    addBox(g, 14.0, 0.44, 1.0, MAT.marble, 0, s * 0.44, 10.4 + (4 - s) * 0.72);
  }

  // Inner stone cella sanctuary
  addBox(g, 10.6, 8.2, 12.6, MAT.marble, 0, 2.2, -4.6);
  addBox(g, 3.2, 5.2, 0.3, MAT.timber, 0, 2.2, 1.8);
  addBox(g, 3.8, 0.45, 0.45, MAT.gold, 0, 7.4, 1.85);

  // Peripteral & hexastyle marble columns
  for (const cx of [-6.4, -3.84, -1.28, 1.28, 3.84, 6.4]) {
    addCyl(g, 0.42, 0.5, 8.2, MAT.marble, cx, 2.2, 8.6, 14);
  }
  for (const cz of [5.4, 2.2, -1.0, -4.2, -7.4, -10.6]) {
    addCyl(g, 0.42, 0.5, 8.2, MAT.marble, -6.4, 2.2, cz, 14);
    addCyl(g, 0.42, 0.5, 8.2, MAT.marble, 6.4, 2.2, cz, 14);
  }

  // Entablature & gilded frieze
  addBox(g, 15.2, 1.2, 21.4, MAT.marble, 0, 10.4, -1.0);
  addBox(g, 15.4, 0.35, 21.6, MAT.gold, 0, 11.1, -1.0);

  // Classical triangular gable roof (terracotta)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-7.8, 0);
  gableShape.lineTo(7.8, 0);
  gableShape.lineTo(0, 3.8);
  gableShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 22.0, bevelEnabled: false });
  roofGeo.translate(0, 11.6, -12.0);
  const roof = new THREE.Mesh(roofGeo, MAT.terracotta);
  g.add(roof);

  return g;
}

/** 6. Curia & Forum (Roman Senate/Civic Hall with colonnaded portico for GOV_CITY_HALL). */
function buildCuriaForum() {
  const g = new THREE.Group();
  g.name = 'roman-curia-forum';

  // Paved marble forum plaza
  addBox(g, 22.0, 0.35, 22.0, MAT.travertineDark, 0, 0, 0);
  addBox(g, 19.0, 0.12, 19.0, MAT.marble, 0, 0.35, 0);

  // Curia civic hall on rear podium
  addBox(g, 13.6, 1.2, 11.4, MAT.travertine, 0, 0.45, -3.5);
  addBox(g, 12.2, 8.0, 9.2, MAT.plaster, 0, 1.65, -4.2);

  // Front colonnaded portico
  for (const cx of [-4.8, -2.4, 0, 2.4, 4.8]) {
    addCyl(g, 0.32, 0.38, 6.4, MAT.marble, cx, 1.65, 1.6, 12);
  }
  addBox(g, 11.6, 0.85, 2.4, MAT.travertine, 0, 8.05, 1.0);
  addBox(g, 2.8, 4.4, 0.25, MAT.timber, 0, 1.65, 0.45);

  // Terracotta gabled roof over Curia
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-6.6, 0);
  gableShape.lineTo(6.6, 0);
  gableShape.lineTo(0, 3.0);
  gableShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 10.6, bevelEnabled: false });
  roofGeo.translate(0, 9.65, -9.5);
  g.add(new THREE.Mesh(roofGeo, MAT.terracotta));

  // Marble Rostra speaker's platform in the foreground forum
  addBox(g, 5.4, 1.1, 2.6, MAT.marble, 0, 0.45, 6.8);
  addBox(g, 5.8, 0.22, 2.9, MAT.gold, 0, 1.55, 6.8);
  addCypress(g, -7.6, 0.45, 6.8, 1.0);
  addCypress(g, 7.6, 0.45, 6.8, 1.0);

  return g;
}

/** Spoked Roman wooden wheel lying in the XY plane (axle along Z), bottom touching y=0. */
function addSpokedWheel(group, radius, x, z, spokes = 8) {
  const wg = new THREE.Group();
  wg.position.set(x, radius, z);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.04, 0.045, 8, 20), MAT.timber);
  wg.add(rim);
  const tire = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.018, 6, 20), MAT.iron);
  wg.add(tire);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 10).rotateX(Math.PI / 2), MAT.bronze);
  wg.add(hub);
  for (let i = 0; i < spokes; i++) {
    const a = (i * Math.PI) / spokes;
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.035, (radius - 0.05) * 2, 0.03), MAT.timber);
    sp.rotation.z = a;
    wg.add(sp);
  }
  group.add(wg);
}

/** Stylized Roman horse facing +X with hooves resting on Y=0. */
function addHorse(group, x, z, coatMat) {
  const h = new THREE.Group();
  h.position.set(x, 0, z);
  // 4 legs
  for (const [lx, lz] of [[-0.45, -0.14], [-0.45, 0.14], [0.45, -0.14], [0.45, 0.14]]) {
    addBox(h, 0.11, 0.82, 0.11, coatMat, lx, 0.06, lz);
    addBox(h, 0.12, 0.07, 0.12, MAT.horseMane, lx, 0, lz);
  }
  // Barrel torso
  addBox(h, 1.18, 0.46, 0.42, coatMat, 0, 0.82, 0);
  // Harness collar
  addBox(h, 0.12, 0.5, 0.46, MAT.crimson, 0.42, 0.8, 0);
  // Angled neck
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.56, 0.24), coatMat);
  neck.position.set(0.62, 1.38, 0);
  neck.rotation.z = -0.38;
  h.add(neck);
  // Mane
  const mane = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.1), MAT.horseMane);
  mane.position.set(0.52, 1.42, 0);
  mane.rotation.z = -0.38;
  h.add(mane);
  // Head & muzzle (+X)
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.2), coatMat);
  head.position.set(0.86, 1.62, 0);
  head.rotation.z = -0.22;
  h.add(head);
  // Tail (-X)
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.56, 0.1), MAT.horseMane);
  tail.position.set(-0.64, 0.94, 0);
  tail.rotation.z = 0.24;
  h.add(tail);
  group.add(h);
}

/** 7. Roman Biga Chariot (nose +X, wheels & hooves on Y=0, ~4.2m long). */
function buildChariot() {
  const g = new THREE.Group();
  g.name = 'roman-chariot';
  // Axle & two spoked wheels
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.56, 8).rotateX(Math.PI / 2), MAT.timber);
  axle.position.set(-1.1, 0.52, 0);
  g.add(axle);
  addSpokedWheel(g, 0.52, -1.1, -0.74, 8);
  addSpokedWheel(g, 0.52, -1.1, 0.74, 8);

  // Chariot floorboard & imperial crimson-and-bronze armored front dash
  addBox(g, 1.05, 0.08, 1.12, MAT.timber, -1.05, 0.5, 0);
  addBox(g, 0.12, 0.88, 1.16, MAT.crimson, -0.56, 0.54, 0);
  addBox(g, 0.88, 0.72, 0.1, MAT.crimson, -0.96, 0.54, -0.54);
  addBox(g, 0.88, 0.72, 0.1, MAT.crimson, -0.96, 0.54, 0.54);
  // Gilded bronze top rail & eagle crest
  addBox(g, 0.16, 0.1, 1.24, MAT.gold, -0.56, 1.4, 0);
  addBox(g, 0.92, 0.08, 0.12, MAT.gold, -0.96, 1.24, -0.54);
  addBox(g, 0.92, 0.08, 0.12, MAT.gold, -0.96, 1.24, 0.54);

  // Central draft pole & yoke
  addBox(g, 2.2, 0.07, 0.08, MAT.timber, 0.5, 0.76, 0);
  addBox(g, 0.1, 0.08, 1.28, MAT.bronze, 1.48, 0.96, 0);

  // Twin horses
  addHorse(g, 1.1, -0.44, MAT.horseWhite);
  addHorse(g, 1.1, 0.44, MAT.horseChestnut);
  return g;
}

/** 8. Roman Plaustrum Amphora Cart (nose +X, ~4.7m long). */
function buildAmphoraCart() {
  const g = new THREE.Group();
  g.name = 'roman-amphora-cart';
  // Heavy wooden axle & large spoked wheels
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.72, 8).rotateX(Math.PI / 2), MAT.timber);
  axle.position.set(-1.15, 0.62, 0);
  g.add(axle);
  addSpokedWheel(g, 0.62, -1.15, -0.82, 8);
  addSpokedWheel(g, 0.62, -1.15, 0.82, 8);

  // Flatbed & slatted oak side rails
  addBox(g, 2.05, 0.12, 1.38, MAT.timber, -1.15, 0.6, 0);
  for (const sz of [-0.66, 0.66]) {
    addBox(g, 2.05, 0.1, 0.07, MAT.timber, -1.15, 0.96, sz);
    addBox(g, 2.05, 0.1, 0.07, MAT.timber, -1.15, 1.26, sz);
    for (const px of [-2.05, -1.15, -0.25]) {
      addBox(g, 0.08, 0.72, 0.08, MAT.timber, px, 0.68, sz);
    }
  }
  addBox(g, 0.08, 0.68, 1.36, MAT.timber, -2.14, 0.68, 0);
  addBox(g, 0.08, 0.56, 1.36, MAT.timber, -0.16, 0.68, 0);

  // Cargo: 6 terracotta Roman amphorae & linen grain sacks
  for (const ax of [-1.7, -1.2, -0.7]) {
    for (const az of [-0.32, 0.32]) {
      addCyl(g, 0.16, 0.12, 0.52, MAT.terracotta, ax, 0.72, az, 10);
      addCyl(g, 0.07, 0.11, 0.24, MAT.terracottaDark, ax, 1.24, az, 8);
    }
  }
  addBox(g, 0.56, 0.34, 0.84, MAT.linen, -1.78, 0.72, 0);

  // Twin shafts & single draft horse
  addBox(g, 1.9, 0.07, 0.07, MAT.timber, 0.75, 0.84, -0.34);
  addBox(g, 1.9, 0.07, 0.07, MAT.timber, 0.75, 0.84, 0.34);
  addHorse(g, 1.25, 0, MAT.horseChestnut);
  return g;
}

/** 9. Roman Raeda Patrician Carriage (4-wheeled covered carriage, nose +X, ~5.1m long). */
function buildPatricianCarriage() {
  const g = new THREE.Group();
  g.name = 'roman-patrician-carriage';
  // Front & rear axles + 4 spoked wheels
  addSpokedWheel(g, 0.56, -1.85, -0.82, 8);
  addSpokedWheel(g, 0.56, -1.85, 0.82, 8);
  addSpokedWheel(g, 0.44, -0.45, -0.82, 8);
  addSpokedWheel(g, 0.44, -0.45, 0.82, 8);

  // Carriage chassis & crimson/timber coach body
  addBox(g, 2.25, 0.12, 1.36, MAT.timber, -1.18, 0.52, 0);
  addBox(g, 1.65, 0.72, 1.36, MAT.crimson, -1.48, 0.64, 0);
  addBox(g, 1.7, 0.08, 1.42, MAT.gold, -1.48, 1.32, 0);
  // Front driver's bench
  addBox(g, 0.46, 0.44, 1.24, MAT.timber, -0.38, 0.64, 0);

  // Corner canopy posts & vaulted ivory/crimson linen roof
  for (const [cx, cz] of [[-2.24, -0.62], [-2.24, 0.62], [-0.72, -0.62], [-0.72, 0.62]]) {
    addBox(g, 0.07, 0.84, 0.07, MAT.bronze, cx, 1.34, cz);
  }
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.72, 1.76, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2),
    MAT.linen,
  );
  canopy.position.set(-1.48, 2.02, 0);
  g.add(canopy);
  addBox(g, 1.8, 0.1, 1.46, MAT.crimson, -1.48, 2.0, 0);

  // Central draft pole, yoke, and twin horses
  addBox(g, 2.1, 0.07, 0.08, MAT.timber, 0.88, 0.78, 0);
  addBox(g, 0.1, 0.08, 1.3, MAT.bronze, 1.78, 0.96, 0);
  addHorse(g, 1.42, -0.44, MAT.horseWhite);
  addHorse(g, 1.42, 0.44, MAT.horseWhite);
  return g;
}

/** 10. Roman Trireme Galley (bow +X, waterline Y=0). */
function buildTrireme() {
  const g = new THREE.Group();
  g.name = 'roman-trireme';
  // Main sleek timber hull + crimson trim
  addBox(g, 11.2, 1.15, 2.8, MAT.timber, 0, 0, 0);
  addBox(g, 11.4, 0.24, 2.95, MAT.crimson, 0, 1.0, 0);
  // Tapered bow & bronze naval ram (rostrum) at +X
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.42, 2.8, 4).rotateY(Math.PI / 4).rotateZ(-Math.PI / 2), MAT.timber);
  bow.scale.set(1, 0.8, 1);
  bow.position.set(7.0, 0.65, 0);
  g.add(bow);
  const ram = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.8, 6).rotateZ(-Math.PI / 2), MAT.bronze);
  ram.position.set(8.3, 0.35, 0);
  g.add(ram);
  // Tapered stern & curved aplustre ornament at -X
  const stern = new THREE.Mesh(new THREE.ConeGeometry(1.38, 2.2, 4).rotateY(Math.PI / 4).rotateZ(Math.PI / 2), MAT.timber);
  stern.scale.set(1, 0.82, 1);
  stern.position.set(-6.7, 0.72, 0);
  g.add(stern);
  addBox(g, 0.45, 1.6, 0.7, MAT.gold, -7.2, 1.1, 0);

  // Stern command canopy
  addBox(g, 2.0, 1.1, 2.1, MAT.crimson, -4.4, 1.24, 0);
  addBox(g, 2.15, 0.16, 2.25, MAT.gold, -4.4, 2.3, 0);

  // 10 pairs of banked wooden oars
  for (let i = 0; i < 10; i++) {
    const ox = -3.8 + i * 0.85;
    for (const side of [-1, 1]) {
      const oar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 3.2), MAT.timber);
      oar.position.set(ox, 0.52, side * 2.35);
      oar.rotation.x = side * 0.24;
      g.add(oar);
    }
  }

  // Central mast, yardarm, and billowing imperial crimson-and-gold square sail
  addCyl(g, 0.14, 0.18, 6.8, MAT.timber, 0.8, 1.15, 0, 8);
  addBox(g, 0.18, 0.18, 6.2, MAT.timber, 0.95, 6.5, 0);
  addBox(g, 0.12, 3.8, 5.8, MAT.crimson, 1.12, 2.8, 0);
  addBox(g, 0.16, 0.55, 5.84, MAT.gold, 1.13, 4.4, 0);
  return g;
}

/** 11. Roman Corbita Merchant Ship (broad-beamed grain & amphora ship, bow +X, waterline Y=0). */
function buildCorbita() {
  const g = new THREE.Group();
  g.name = 'roman-corbita';
  // Broad rounded timber hull
  addBox(g, 8.6, 1.45, 3.9, MAT.timber, 0, 0, 0);
  addBox(g, 8.8, 0.24, 4.05, MAT.ochre, 0, 1.25, 0);
  // Rounded bow (+X) & raised stern (-X)
  const bow = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.5, 1.45, 8), MAT.timber);
  bow.position.set(4.3, 0.72, 0);
  g.add(bow);
  const stern = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.5, 1.7, 8), MAT.timber);
  stern.position.set(-4.3, 0.85, 0);
  g.add(stern);

  // Stern cabin & twin steering oars
  addBox(g, 2.2, 1.25, 3.1, MAT.plaster, -3.5, 1.45, 0);
  addBox(g, 2.4, 0.22, 3.3, MAT.terracotta, -3.5, 2.7, 0);
  for (const side of [-1, 1]) {
    const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.8, 0.32), MAT.timber);
    rudder.position.set(-4.8, 0.65, side * 1.85);
    rudder.rotation.z = 0.38;
    g.add(rudder);
  }

  // Deck cargo: terracotta wine amphorae & linen grain sacks
  for (const ax of [-1.2, -0.4, 0.4, 1.2]) {
    for (const az of [-1.1, -0.45, 0.45, 1.1]) {
      addCyl(g, 0.22, 0.16, 0.72, MAT.terracotta, ax, 1.45, az, 8);
    }
  }
  addBox(g, 1.6, 0.55, 2.2, MAT.linen, 2.6, 1.45, 0);

  // Sturdy mast, yardarm, and wide ivory linen square sail with crimson stripe
  addCyl(g, 0.16, 0.22, 7.2, MAT.timber, 0.4, 1.45, 0, 8);
  addBox(g, 0.2, 0.2, 6.8, MAT.timber, 0.58, 7.0, 0);
  addBox(g, 0.14, 4.1, 6.4, MAT.linen, 0.76, 3.0, 0);
  addBox(g, 0.18, 0.45, 6.44, MAT.crimson, 0.77, 6.3, 0);
  addBox(g, 0.18, 0.45, 6.44, MAT.crimson, 0.77, 3.3, 0);
  return g;
}

/** 12. Vigiles Fire Siphon Water Wagon (serviceRole: 'fire', nose +X). */
function buildVigilesWagon() {
  const g = new THREE.Group();
  g.name = 'roman-vigiles-wagon';
  addSpokedWheel(g, 0.56, -1.7, -0.8, 8);
  addSpokedWheel(g, 0.56, -1.7, 0.8, 8);
  addSpokedWheel(g, 0.44, -0.4, -0.8, 8);
  addSpokedWheel(g, 0.44, -0.4, 0.8, 8);
  addBox(g, 2.2, 0.12, 1.34, MAT.crimson, -1.08, 0.52, 0);
  // Large horizontal oak water barrel with iron hoops
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.45, 14).rotateZ(Math.PI / 2), MAT.timber);
  barrel.position.set(-1.35, 1.14, 0);
  g.add(barrel);
  for (const hx of [-1.85, -1.35, -0.85]) {
    const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.08, 14).rotateZ(Math.PI / 2), MAT.iron);
    hoop.position.set(hx, 1.14, 0);
    g.add(hoop);
  }
  // Bronze siphon pump turret on top
  addCyl(g, 0.12, 0.15, 0.42, MAT.bronze, -1.35, 1.62, 0, 10);
  addBox(g, 0.65, 0.06, 0.06, MAT.gold, -1.35, 1.98, 0);
  addBox(g, 0.44, 0.42, 1.2, MAT.timber, -0.32, 0.64, 0);
  addBox(g, 2.1, 0.07, 0.08, MAT.timber, 0.85, 0.78, 0);
  addBox(g, 0.1, 0.08, 1.28, MAT.bronze, 1.72, 0.96, 0);
  addHorse(g, 1.38, -0.44, MAT.horseChestnut);
  addHorse(g, 1.38, 0.44, MAT.horseChestnut);
  return g;
}

/** 13. Cohortes Urbanae Patrol Chariot (serviceRole: 'police', nose +X). */
function buildPraetorianChariot() {
  const g = new THREE.Group();
  g.name = 'roman-praetorian-chariot';
  addSpokedWheel(g, 0.54, -1.1, -0.76, 8);
  addSpokedWheel(g, 0.54, -1.1, 0.76, 8);
  addBox(g, 1.08, 0.08, 1.14, MAT.timber, -1.06, 0.52, 0);
  addBox(g, 0.14, 0.92, 1.18, MAT.purple, -0.56, 0.56, 0);
  addBox(g, 0.9, 0.76, 0.1, MAT.purple, -0.96, 0.56, -0.54);
  addBox(g, 0.9, 0.76, 0.1, MAT.purple, -0.96, 0.56, 0.54);
  addBox(g, 0.18, 0.12, 1.26, MAT.gold, -0.56, 1.46, 0);
  // Roman Vexillum imperial patrol standard
  addCyl(g, 0.03, 0.035, 1.65, MAT.gold, -1.35, 0.6, 0, 8);
  addBox(g, 0.06, 0.06, 0.72, MAT.gold, -1.35, 2.15, 0);
  addBox(g, 0.04, 0.52, 0.62, MAT.purple, -1.35, 1.62, 0);
  addBox(g, 2.2, 0.07, 0.08, MAT.timber, 0.5, 0.78, 0);
  addBox(g, 0.1, 0.08, 1.28, MAT.gold, 1.48, 0.96, 0);
  addHorse(g, 1.12, -0.44, MAT.horseWhite);
  addHorse(g, 1.12, 0.44, MAT.horseWhite);
  return g;
}

/** 14. Valetudinarium Medicus Cart (serviceRole: 'ambulance', nose +X). */
function buildMedicusCart() {
  const g = new THREE.Group();
  g.name = 'roman-medicus-cart';
  addSpokedWheel(g, 0.54, -1.75, -0.78, 8);
  addSpokedWheel(g, 0.54, -1.75, 0.78, 8);
  addSpokedWheel(g, 0.42, -0.45, -0.78, 8);
  addSpokedWheel(g, 0.42, -0.45, 0.78, 8);
  addBox(g, 2.15, 0.12, 1.32, MAT.timber, -1.12, 0.52, 0);
  addBox(g, 1.62, 0.66, 1.32, MAT.linen, -1.42, 0.64, 0);
  addBox(g, 1.66, 0.12, 1.36, MAT.crimson, -1.42, 0.96, 0);
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.68, 1.68, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2),
    MAT.linen,
  );
  canopy.position.set(-1.42, 1.72, 0);
  g.add(canopy);
  addBox(g, 0.42, 0.4, 1.18, MAT.timber, -0.38, 0.64, 0);
  addBox(g, 1.9, 0.07, 0.07, MAT.timber, 0.78, 0.84, -0.34);
  addBox(g, 1.9, 0.07, 0.07, MAT.timber, 0.78, 0.84, 0.34);
  addHorse(g, 1.28, 0, MAT.horseWhite);
  return g;
}

/** 15. Cloaca Refuse Cart (serviceRole: 'garbage', nose +X). */
function buildCloacaCart() {
  const g = new THREE.Group();
  g.name = 'roman-cloaca-cart';
  addSpokedWheel(g, 0.58, -1.15, -0.8, 8);
  addSpokedWheel(g, 0.58, -1.15, 0.8, 8);
  addBox(g, 2.0, 0.12, 1.36, MAT.timber, -1.15, 0.58, 0);
  addBox(g, 1.92, 0.82, 1.32, MAT.travertineDark, -1.15, 0.7, 0);
  addBox(g, 1.98, 0.1, 1.38, MAT.iron, -1.15, 1.48, 0);
  addBox(g, 1.9, 0.07, 0.07, MAT.timber, 0.75, 0.84, -0.34);
  addBox(g, 1.9, 0.07, 0.07, MAT.timber, 0.75, 0.84, 0.34);
  addHorse(g, 1.25, 0, MAT.horseChestnut);
  return g;
}

/** 16. Triumphal Arch (Arcus Triumphalis for GOV_MONUMENT). */
function buildTriumphalArch() {
  const g = new THREE.Group();
  g.name = 'roman-triumphal-arch';
  addBox(g, 16.0, 0.5, 9.0, MAT.travertineDark, 0, 0, 0);
  // Four marble piers forming a triple triumphal arch
  for (const px of [-6.2, -2.5, 2.5, 6.2]) {
    addBox(g, 2.0, 8.4, 5.2, MAT.marble, px, 0.5, 0);
    // Engaged decorative front & back columns
    addCyl(g, 0.32, 0.36, 7.6, MAT.travertine, px, 0.8, 2.75, 12);
    addCyl(g, 0.32, 0.36, 7.6, MAT.travertine, px, 0.8, -2.75, 12);
  }
  // Spandrels over side arches & grand central arch
  addBox(g, 14.8, 2.4, 5.4, MAT.marble, 0, 8.9, 0);
  addBox(g, 15.4, 0.5, 6.0, MAT.travertineDark, 0, 11.3, 0);
  // Inscribed imperial attic
  addBox(g, 14.4, 2.8, 5.0, MAT.marble, 0, 11.8, 0);
  addBox(g, 7.6, 1.6, 5.18, MAT.gold, 0, 12.4, 0);
  addBox(g, 15.2, 0.45, 5.6, MAT.travertineDark, 0, 14.6, 0);
  // Bronze quadriga victory trophy atop the arch
  addBox(g, 3.6, 1.1, 2.0, MAT.bronze, 0, 15.05, 0);
  addBox(g, 1.4, 1.8, 1.4, MAT.gold, 0, 16.15, 0);
  return g;
}

/** 17. Roman Semicircular Theater (for ART_THEATER). */
function buildRomanTheater() {
  const g = new THREE.Group();
  g.name = 'roman-theater';
  addBox(g, 22.0, 0.4, 20.0, MAT.travertineDark, 0, 0, 0);
  // Tall colonnaded Scaenae Frons stage wall along +Z
  addBox(g, 19.6, 8.6, 3.2, MAT.marble, 0, 0.4, 7.2);
  addBox(g, 20.2, 0.9, 3.8, MAT.terracotta, 0, 9.0, 7.2);
  for (const cx of [-7.2, -3.6, 0, 3.6, 7.2]) {
    addCyl(g, 0.3, 0.35, 7.2, MAT.travertine, cx, 0.8, 5.3, 10);
  }
  // Semicircular orchestra floor
  const orch = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 0.3, 20, 1, false, Math.PI, Math.PI), MAT.marble);
  orch.position.set(0, 0.55, 5.2);
  g.add(orch);
  // 4 tiered semicircular stepped travertine cavea seating rings
  for (let t = 0; t < 4; t++) {
    const r = 6.2 + t * 1.45;
    const h = 1.6 + t * 1.65;
    const segs = 14;
    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI + (i / segs) * Math.PI;
      const a1 = Math.PI + ((i + 1) / segs) * Math.PI;
      const am = (a0 + a1) / 2;
      const chord = 2 * r * Math.sin(Math.PI / (2 * segs));
      const seat = new THREE.Mesh(new THREE.BoxGeometry(chord * 1.08, h, 1.5), t === 3 ? MAT.travertine : MAT.travertineDark);
      seat.position.set(Math.cos(am) * r, 0.4 + h / 2, 5.2 + Math.sin(am) * r);
      seat.rotation.y = -am + Math.PI / 2;
      g.add(seat);
    }
  }
  return g;
}

/** 18. Roman Basilica (colonnaded civic law court for GOV_COURTHOUSE). */
function buildBasilica() {
  const g = new THREE.Group();
  g.name = 'roman-basilica';
  addBox(g, 20.0, 0.8, 16.0, MAT.travertine, 0, 0, 0);
  // Central clerestory nave & lower side aisles
  addBox(g, 14.4, 8.4, 7.2, MAT.marble, 0, 0.8, 0);
  addBox(g, 16.4, 4.8, 12.4, MAT.plaster, 0, 0.8, 0);
  // Outer perimeter colonnade
  for (const cx of [-7.4, -4.4, -1.5, 1.5, 4.4, 7.4]) {
    addCyl(g, 0.28, 0.34, 4.6, MAT.marble, cx, 0.8, 6.6, 10);
    addCyl(g, 0.28, 0.34, 4.6, MAT.marble, cx, 0.8, -6.6, 10);
  }
  // Semicircular magistrate apse on -X end
  const apse = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 6.4, 14), MAT.marble);
  apse.position.set(-7.4, 4.0, 0);
  g.add(apse);
  // Terracotta nave & aisle roofs
  addBox(g, 17.2, 0.9, 13.4, MAT.terracottaDark, 0, 5.6, 0);
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-4.0, 0);
  gableShape.lineTo(4.0, 0);
  gableShape.lineTo(0, 2.4);
  gableShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 15.2, bevelEnabled: false });
  roofGeo.rotateY(Math.PI / 2);
  roofGeo.translate(-7.6, 9.2, 0);
  g.add(new THREE.Mesh(roofGeo, MAT.terracotta));
  return g;
}

/** 19. Imperial Thermae (Roman Bathhouse complex for HEALTH_HOSPITAL). */
function buildThermae() {
  const g = new THREE.Group();
  g.name = 'roman-thermae';
  addBox(g, 24.0, 0.5, 22.0, MAT.travertineDark, 0, 0, 0);
  // Central domed Caldarium hall
  addBox(g, 10.6, 6.4, 10.6, MAT.travertine, 0, 0.5, -2.5);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5.0, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), MAT.terracotta);
  dome.position.set(0, 6.9, -2.5);
  g.add(dome);
  // Flanking bath wings
  addBox(g, 6.2, 4.8, 12.6, MAT.plaster, -8.2, 0.5, -1.5);
  addBox(g, 6.2, 4.8, 12.6, MAT.plaster, 8.2, 0.5, -1.5);
  addBox(g, 6.8, 0.8, 13.2, MAT.terracottaDark, -8.2, 5.3, -1.5);
  addBox(g, 6.8, 0.8, 13.2, MAT.terracottaDark, 8.2, 5.3, -1.5);
  // Front open-air Natatio thermal swimming pool & colonnade
  addBox(g, 12.4, 0.55, 6.2, MAT.marble, 0, 0.5, 6.2);
  addBox(g, 10.8, 0.14, 4.8, MAT.water, 0, 0.96, 6.2);
  for (const cx of [-4.8, -1.6, 1.6, 4.8]) {
    addCyl(g, 0.28, 0.34, 5.0, MAT.marble, cx, 0.5, 2.8, 10);
  }
  addCypress(g, -9.2, 0.5, 7.6, 1.1);
  addCypress(g, 9.2, 0.5, 7.6, 1.1);
  return g;
}

/** 20. Senate House (Curia Julia for GOV_PARLIAMENT). */
function buildSenateHouse() {
  const g = new THREE.Group();
  g.name = 'roman-senate-house';
  addBox(g, 24.0, 0.5, 22.0, MAT.travertineDark, 0, 0, 0);
  // Wide marble approach steps (+Z)
  for (let s = 0; s < 4; s++) {
    addBox(g, 16.0, 0.4, 1.1, MAT.marble, 0, 0.5 + s * 0.4, 8.6 - s * 0.8);
  }
  addBox(g, 18.0, 2.0, 14.0, MAT.travertine, 0, 0.5, -1.5);
  // Monumental Senate hall
  addBox(g, 15.6, 10.2, 11.4, MAT.marble, 0, 2.5, -2.5);
  addBox(g, 3.6, 6.2, 0.3, MAT.bronze, 0, 2.5, 3.3);
  addBox(g, 4.4, 0.5, 0.5, MAT.gold, 0, 8.7, 3.35);
  // Octastyle front colonnade
  for (const cx of [-6.6, -4.4, -2.2, 0, 2.2, 4.4, 6.6]) {
    addCyl(g, 0.34, 0.4, 8.2, MAT.marble, cx, 2.5, 4.8, 12);
  }
  addBox(g, 15.8, 1.0, 2.6, MAT.marble, 0, 10.7, 4.2);
  addBox(g, 16.0, 0.32, 2.8, MAT.gold, 0, 11.4, 4.2);
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-8.2, 0);
  gableShape.lineTo(8.2, 0);
  gableShape.lineTo(0, 3.6);
  gableShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 15.6, bevelEnabled: false });
  roofGeo.translate(0, 12.7, -9.2);
  g.add(new THREE.Mesh(roofGeo, MAT.terracotta));
  addCypress(g, -9.6, 0.5, 6.8, 1.15);
  addCypress(g, 9.6, 0.5, 6.8, 1.15);
  return g;
}

/** 21. Imperial Bibliotheca (Roman Scroll Library for EDU_LIBRARY). */
function buildBibliotheca() {
  const g = new THREE.Group();
  g.name = 'roman-bibliotheca';
  addBox(g, 18.0, 0.6, 16.0, MAT.travertine, 0, 0, 0);
  // Central rotunda reading hall with shallow dome
  addCyl(g, 4.8, 5.0, 6.4, MAT.marble, 0, 0.6, -0.5, 18);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4.6, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), MAT.terracotta);
  dome.position.set(0, 7.0, -0.5);
  g.add(dome);
  // Flanking scroll archive wings
  addBox(g, 5.2, 4.8, 9.6, MAT.plaster, -6.0, 0.6, 0.2);
  addBox(g, 5.2, 4.8, 9.6, MAT.plaster, 6.0, 0.6, 0.2);
  addBox(g, 5.8, 0.8, 10.2, MAT.terracottaDark, -6.0, 5.4, 0.2);
  addBox(g, 5.8, 0.8, 10.2, MAT.terracottaDark, 6.0, 5.4, 0.2);
  // Front portico
  for (const cx of [-2.8, -0.95, 0.95, 2.8]) {
    addCyl(g, 0.24, 0.28, 4.6, MAT.marble, cx, 0.6, 5.2, 10);
  }
  addBox(g, 7.0, 0.7, 2.0, MAT.marble, 0, 5.2, 4.8);
  return g;
}

/** 22. Roman Athenaeum (Classical Academy for EDU_UNIVERSITY). */
function buildAthenaeum() {
  const g = new THREE.Group();
  g.name = 'roman-athenaeum';
  addBox(g, 24.0, 0.5, 22.0, MAT.travertineDark, 0, 0, 0);
  addBox(g, 22.0, 0.12, 20.0, MAT.garden, 0, 0.5, 0);
  // U-shaped colonnaded lecture halls
  addBox(g, 20.0, 6.2, 5.4, MAT.marble, 0, 0.5, -6.8);
  addBox(g, 5.2, 5.2, 12.0, MAT.plaster, -7.4, 0.5, 1.4);
  addBox(g, 5.2, 5.2, 12.0, MAT.plaster, 7.4, 0.5, 1.4);
  addBox(g, 20.8, 0.9, 6.0, MAT.terracotta, 0, 6.7, -6.8);
  addBox(g, 5.8, 0.8, 12.6, MAT.terracottaDark, -7.4, 5.7, 1.4);
  addBox(g, 5.8, 0.8, 12.6, MAT.terracottaDark, 7.4, 5.7, 1.4);
  // Inner courtyard colonnade
  for (const cx of [-3.6, -1.2, 1.2, 3.6]) {
    addCyl(g, 0.24, 0.28, 4.6, MAT.marble, cx, 0.5, -3.4, 10);
  }
  // Central marble statue plinth & pool
  addBox(g, 4.4, 0.5, 4.4, MAT.marble, 0, 0.6, 2.2);
  addCyl(g, 0.65, 0.8, 2.4, MAT.marble, 0, 1.1, 2.2, 10);
  addCyl(g, 0.42, 0.45, 1.4, MAT.bronze, 0, 3.5, 2.2, 10);
  addCypress(g, -3.4, 0.6, 6.8, 1.0);
  addCypress(g, 3.4, 0.6, 6.8, 1.0);
  return g;
}

/** 23. Cohortes Urbanae Watch Barracks (for POLICE_STATION). */
function buildCohortesBarracks() {
  const g = new THREE.Group();
  g.name = 'roman-cohortes-barracks';
  addBox(g, 16.0, 0.4, 16.0, MAT.travertineDark, 0, 0, 0);
  // Fortified travertine barracks block
  addBox(g, 12.8, 4.8, 8.6, MAT.travertine, -0.8, 0.4, -2.0);
  addBox(g, 13.4, 0.85, 9.2, MAT.terracotta, -0.8, 5.2, -2.0);
  // Corner stone watchtower with imperial purple banner
  addBox(g, 4.2, 8.6, 4.2, MAT.travertine, 4.6, 0.4, -3.6);
  addBox(g, 4.6, 0.5, 4.6, MAT.travertineDark, 4.6, 9.0, -3.6);
  const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(3.5, 2.0, 4).rotateY(Math.PI / 4), MAT.terracottaDark);
  towerRoof.position.set(4.6, 10.5, -3.6);
  g.add(towerRoof);
  // Vexillum standard at front gate
  addCyl(g, 0.08, 0.1, 4.2, MAT.gold, -4.6, 0.4, 5.2, 8);
  addBox(g, 1.4, 1.1, 0.12, MAT.purple, -4.6, 3.2, 5.2);
  addBox(g, 3.2, 3.4, 0.3, MAT.timber, -0.8, 0.4, 2.4);
  return g;
}

/** 24. Vigiles Watch Station (Roman Fire Brigade for FIRE_STATION). */
function buildVigilesStation() {
  const g = new THREE.Group();
  g.name = 'roman-vigiles-station';
  addBox(g, 16.0, 0.4, 16.0, MAT.travertineDark, 0, 0, 0);
  // Brick & travertine Vigiles hall
  addBox(g, 12.4, 4.6, 8.4, MAT.ochre, 0.6, 0.4, -2.0);
  addBox(g, 13.0, 0.85, 9.0, MAT.terracotta, 0.6, 5.0, -2.0);
  // Lookout fire-watch tower with glowing bronze brazier
  addBox(g, 3.8, 9.0, 3.8, MAT.travertine, -4.8, 0.4, -3.6);
  addBox(g, 4.3, 0.45, 4.3, MAT.travertineDark, -4.8, 9.4, -3.6);
  addCyl(g, 0.85, 0.55, 0.7, MAT.bronze, -4.8, 9.85, -3.6, 10);
  // Forecourt stone water cistern trough for filling buckets & siphons
  addBox(g, 5.6, 0.9, 2.8, MAT.travertine, 1.2, 0.4, 4.8);
  addBox(g, 4.8, 0.18, 2.0, MAT.water, 1.2, 1.15, 4.8);
  return g;
}

/** 25. Portus Romanus (Roman Harbor with Pharos Lighthouse & Horrea for TRANS_HARBOR). */
function buildPortusRomanus() {
  const g = new THREE.Group();
  g.name = 'roman-portus-romanus';
  // Stone quay platform
  addBox(g, 24.0, 1.2, 20.0, MAT.travertineDark, 0, 0, 0);
  // Twin vaulted Roman horrea (grain & wine warehouses)
  addBox(g, 11.4, 4.4, 6.2, MAT.ochre, -4.6, 1.2, -4.6);
  addBox(g, 12.0, 0.9, 6.8, MAT.terracotta, -4.6, 5.6, -4.6);
  addBox(g, 11.4, 4.4, 6.2, MAT.plaster, -4.6, 1.2, 4.2);
  addBox(g, 12.0, 0.9, 6.8, MAT.terracottaDark, -4.6, 5.6, 4.2);
  // Stepped marble Roman Pharos Lighthouse on the harbor headland
  addBox(g, 5.4, 6.0, 5.4, MAT.marble, 7.6, 1.2, -2.5);
  addCyl(g, 2.1, 2.4, 5.4, MAT.marble, 7.6, 7.2, -2.5, 8);
  addCyl(g, 1.5, 1.6, 2.8, MAT.travertine, 7.6, 12.6, -2.5, 8);
  addCyl(g, 1.2, 0.8, 0.9, MAT.bronze, 7.6, 15.4, -2.5, 10);
  addCyl(g, 0.75, 0.75, 0.7, MAT.gold, 7.6, 16.2, -2.5, 8);
  // Quay amphora stacks
  for (const ax of [3.5, 4.4, 5.3]) {
    for (const az of [4.2, 5.2, 6.2]) {
      addCyl(g, 0.25, 0.18, 0.9, MAT.terracotta, ax, 1.2, az, 8);
    }
  }
  return g;
}

/** 26. Roman Piazza & Fountain (Horti & Piazza for PARK). */
function buildRomanPiazza() {
  const g = new THREE.Group();
  g.name = 'roman-piazza';
  addBox(g, 11.2, 0.25, 11.2, MAT.travertine, 0, 0, 0);
  // Four corner garden beds with tall cypresses
  for (const [cx, cz] of [[-3.6, -3.6], [3.6, -3.6], [-3.6, 3.6], [3.6, 3.6]]) {
    addBox(g, 2.8, 0.3, 2.8, MAT.travertineDark, cx, 0.25, cz);
    addBox(g, 2.3, 0.12, 2.3, MAT.garden, cx, 0.5, cz);
    addCypress(g, cx, 0.55, cz, 0.95);
  }
  // Central tiered marble Roman fountain
  addCyl(g, 2.3, 2.4, 0.65, MAT.marble, 0, 0.25, 0, 16);
  addCyl(g, 1.95, 1.95, 0.14, MAT.water, 0, 0.78, 0, 16);
  addCyl(g, 0.35, 0.48, 1.65, MAT.marble, 0, 0.8, 0, 10);
  addCyl(g, 1.05, 0.55, 0.32, MAT.marble, 0, 2.25, 0, 14);
  addCyl(g, 0.82, 0.82, 0.1, MAT.water, 0, 2.52, 0, 14);
  return g;
}

/** 27. Castra Praetoria (Fortified Praetorian Fortress for POLICE_HQ). */
function buildCastraPraetoria() {
  const g = new THREE.Group();
  g.name = 'roman-castra-praetoria';
  addBox(g, 24.0, 0.5, 22.0, MAT.travertineDark, 0, 0, 0);
  // Curtain fortress walls
  addBox(g, 22.0, 5.2, 2.2, MAT.travertine, 0, 0.5, -9.2);
  addBox(g, 2.2, 5.2, 18.0, MAT.travertine, -10.0, 0.5, 0);
  addBox(g, 2.2, 5.2, 18.0, MAT.travertine, 10.0, 0.5, 0);
  addBox(g, 7.6, 5.2, 2.2, MAT.travertine, -6.8, 0.5, 9.2);
  addBox(g, 7.6, 5.2, 2.2, MAT.travertine, 6.8, 0.5, 9.2);
  // 4 corner fortress towers
  for (const [tx, tz] of [[-10.2, -9.2], [10.2, -9.2], [-10.2, 9.2], [10.2, 9.2]]) {
    addBox(g, 4.0, 8.6, 4.0, MAT.travertine, tx, 0.5, tz);
    addBox(g, 4.5, 0.5, 4.5, MAT.travertineDark, tx, 9.1, tz);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.3, 1.9, 4).rotateY(Math.PI / 4), MAT.terracottaDark);
    roof.position.set(tx, 10.55, tz);
    g.add(roof);
  }
  // Central Principia headquarters hall inside the courtyard
  addBox(g, 11.4, 6.6, 8.2, MAT.marble, 0, 0.5, -1.8);
  addBox(g, 12.0, 0.9, 8.8, MAT.terracotta, 0, 7.1, -1.8);
  // Twin purple Praetorian vexillum banners flanking the main gate
  for (const sx of [-2.8, 2.8]) {
    addCyl(g, 0.08, 0.1, 4.6, MAT.gold, sx, 0.5, 10.4, 8);
    addBox(g, 1.4, 1.15, 0.12, MAT.purple, sx, 3.6, 10.4);
  }
  return g;
}

/** 28. Prefecture of the Vigiles (Roman Fire HQ for FIRE_HQ). */
function buildVigilesHq() {
  const g = new THREE.Group();
  g.name = 'roman-vigiles-hq';
  addBox(g, 24.0, 0.5, 22.0, MAT.travertineDark, 0, 0, 0);
  // Grand ochre brick & travertine prefecture wings
  addBox(g, 19.0, 6.2, 7.4, MAT.ochre, 0, 0.5, -5.2);
  addBox(g, 19.6, 0.9, 8.0, MAT.terracotta, 0, 6.7, -5.2);
  addBox(g, 5.2, 4.8, 10.2, MAT.plaster, -7.2, 0.5, 2.2);
  addBox(g, 5.2, 4.8, 10.2, MAT.plaster, 7.2, 0.5, 2.2);
  addBox(g, 5.8, 0.8, 10.8, MAT.terracottaDark, -7.2, 5.3, 2.2);
  addBox(g, 5.8, 0.8, 10.8, MAT.terracottaDark, 7.2, 5.3, 2.2);
  // Twin fire-watch beacon towers
  for (const tx of [-8.2, 8.2]) {
    addBox(g, 4.0, 10.2, 4.0, MAT.travertine, tx, 0.5, -5.2);
    addBox(g, 4.5, 0.5, 4.5, MAT.travertineDark, tx, 10.7, -5.2);
    addCyl(g, 0.95, 0.65, 0.75, MAT.bronze, tx, 11.2, -5.2, 10);
  }
  // Large central stone water cistern basin
  addBox(g, 8.2, 1.1, 4.6, MAT.travertine, 0, 0.5, 4.2);
  addBox(g, 7.2, 0.2, 3.6, MAT.water, 0, 1.45, 4.2);
  return g;
}

/** 29. Roman Odeon (Roofed Semicircular Music Hall for ART_CONCERT_HALL). */
function buildOdeon() {
  const g = new THREE.Group();
  g.name = 'roman-odeon';
  addBox(g, 20.0, 0.5, 18.0, MAT.travertineDark, 0, 0, 0);
  // Semicircular marble drum & domed terracotta roof
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(7.6, 7.8, 7.2, 20, 1, false, Math.PI, Math.PI), MAT.marble);
  drum.position.set(0, 4.1, 3.2);
  g.add(drum);
  const roof = new THREE.Mesh(new THREE.SphereGeometry(7.8, 20, 10, Math.PI, Math.PI, 0, Math.PI / 2), MAT.terracotta);
  roof.position.set(0, 7.7, 3.2);
  g.add(roof);
  // Colonnaded front facade (+Z)
  addBox(g, 16.0, 7.4, 3.0, MAT.marble, 0, 0.5, 4.6);
  addBox(g, 16.6, 0.9, 3.6, MAT.terracottaDark, 0, 7.9, 4.6);
  for (const cx of [-6.0, -3.6, -1.2, 1.2, 3.6, 6.0]) {
    addCyl(g, 0.28, 0.34, 6.4, MAT.marble, cx, 0.8, 6.8, 10);
  }
  addBox(g, 14.8, 0.7, 2.0, MAT.marble, 0, 7.2, 6.4);
  return g;
}

/** 30. Tabularium (Monumental Arched Roman State Archive for TOUR_MUSEUM). */
function buildTabularium() {
  const g = new THREE.Group();
  g.name = 'roman-tabularium';
  // Massive travertine substruction podium
  addBox(g, 22.0, 4.2, 15.0, MAT.travertineDark, 0, 0, 0);
  // Upper vaulted gallery hall
  addBox(g, 21.0, 6.4, 13.8, MAT.travertine, 0, 4.2, 0);
  // Classical arched bays & engaged Doric columns across front (+Z)
  for (const cx of [-8.4, -5.6, -2.8, 0, 2.8, 5.6, 8.4]) {
    addCyl(g, 0.28, 0.34, 5.6, MAT.marble, cx, 4.4, 7.05, 10);
  }
  for (const ax of [-7.0, -4.2, -1.4, 1.4, 4.2, 7.0]) {
    addBox(g, 1.8, 4.2, 0.35, MAT.archVoid, ax, 4.5, 6.95);
  }
  addBox(g, 21.6, 0.8, 14.4, MAT.marble, 0, 10.6, 0);
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-7.4, 0);
  gableShape.lineTo(7.4, 0);
  gableShape.lineTo(0, 2.6);
  gableShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 21.8, bevelEnabled: false });
  roofGeo.rotateY(Math.PI / 2);
  roofGeo.translate(-10.9, 11.4, 0);
  g.add(new THREE.Mesh(roofGeo, MAT.terracotta));
  return g;
}

/** 31. Roman Necropolis (Roadside Marble Mausoleums & Cypresses for HEALTH_CEMETERY). */
function buildNecropolis() {
  const g = new THREE.Group();
  g.name = 'roman-necropolis';
  addBox(g, 20.0, 0.3, 20.0, MAT.garden, 0, 0, 0);
  // Low travertine perimeter walls
  addBox(g, 20.0, 1.1, 0.6, MAT.travertineDark, 0, 0.3, -9.7);
  addBox(g, 0.6, 1.1, 19.4, MAT.travertineDark, -9.7, 0.3, 0);
  addBox(g, 0.6, 1.1, 19.4, MAT.travertineDark, 9.7, 0.3, 0);
  // Central cylindrical marble Roman mausoleum (inspired by Cecilia Metella)
  addBox(g, 6.8, 1.4, 6.8, MAT.travertine, 0, 0.3, -2.5);
  addCyl(g, 2.8, 3.0, 4.8, MAT.marble, 0, 1.7, -2.5, 16);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(3.0, 1.6, 16), MAT.terracotta);
  cap.position.set(0, 7.3, -2.5);
  g.add(cap);
  // Travertine central path & flanking carved stone sarcophagi
  addBox(g, 2.8, 0.14, 13.0, MAT.travertine, 0, 0.3, 3.2);
  for (const sx of [-5.2, 5.2]) {
    for (const sz of [1.5, 5.2]) {
      addBox(g, 2.6, 1.2, 1.5, MAT.marble, sx, 0.3, sz);
      addBox(g, 2.8, 0.35, 1.7, MAT.travertineDark, sx, 1.5, sz);
    }
  }
  for (const [cx, cz] of [[-7.2, -6.5], [7.2, -6.5], [-7.2, 7.2], [7.2, 7.2], [-3.2, -6.8], [3.2, -6.8]]) {
    addCypress(g, cx, 0.3, cz, 1.1);
  }
  return g;
}

/** 32. Ludus Litterarius (Roman Primary School for EDU_ELEMENTARY). */
function buildLudusSchool() {
  const g = new THREE.Group();
  g.name = 'roman-ludus';
  addBox(g, 15.0, 0.4, 14.0, MAT.travertineDark, 0, 0, 0);
  addBox(g, 12.6, 4.2, 7.6, MAT.plaster, 0, 0.4, -2.0);
  addBox(g, 13.2, 0.8, 8.2, MAT.terracotta, 0, 4.6, -2.0);
  for (const cx of [-4.2, -1.4, 1.4, 4.2]) {
    addCyl(g, 0.2, 0.24, 3.8, MAT.marble, cx, 0.4, 2.8, 10);
  }
  addBox(g, 10.6, 0.5, 1.6, MAT.travertine, 0, 4.2, 2.4);
  addBox(g, 11.0, 0.12, 3.8, MAT.garden, 0, 0.4, 4.6);
  addCypress(g, -5.2, 0.4, 5.0, 0.85);
  addCypress(g, 5.2, 0.4, 5.0, 0.85);
  return g;
}

/** 33. Grammaticus School (Classical Rhetoric Hall for EDU_HIGH_SCHOOL). */
function buildGrammaticusSchool() {
  const g = new THREE.Group();
  g.name = 'roman-grammaticus';
  addBox(g, 18.0, 0.45, 16.0, MAT.travertineDark, 0, 0, 0);
  addBox(g, 15.0, 5.2, 6.2, MAT.marble, 0, 0.45, -3.6);
  addBox(g, 15.6, 0.85, 6.8, MAT.terracotta, 0, 5.65, -3.6);
  addBox(g, 4.0, 4.4, 7.2, MAT.plaster, -5.5, 0.45, 2.4);
  addBox(g, 4.0, 4.4, 7.2, MAT.plaster, 5.5, 0.45, 2.4);
  addBox(g, 4.5, 0.75, 7.8, MAT.terracottaDark, -5.5, 4.85, 2.4);
  addBox(g, 4.5, 0.75, 7.8, MAT.terracottaDark, 5.5, 4.85, 2.4);
  addBox(g, 6.4, 0.14, 6.4, MAT.garden, 0, 0.45, 2.8);
  addCyl(g, 0.5, 0.6, 1.8, MAT.marble, 0, 0.55, 2.8, 10);
  return g;
}

/** 34. Medicus Practice (Roman Physician & Herbalist for HEALTH_CLINIC). */
function buildMedicusPractice() {
  const g = new THREE.Group();
  g.name = 'roman-medicus-practice';
  addBox(g, 14.0, 0.4, 14.0, MAT.travertineDark, 0, 0, 0);
  addBox(g, 10.8, 4.4, 8.2, MAT.marble, 0, 0.4, -1.6);
  addBox(g, 11.4, 0.8, 8.8, MAT.terracotta, 0, 4.8, -1.6);
  // Crimson healing frieze & columned porch
  addBox(g, 11.0, 0.35, 8.4, MAT.crimson, 0, 4.45, -1.6);
  for (const cx of [-3.2, -1.1, 1.1, 3.2]) {
    addCyl(g, 0.2, 0.24, 3.9, MAT.marble, cx, 0.4, 3.4, 10);
  }
  addBox(g, 8.2, 0.5, 1.6, MAT.marble, 0, 4.3, 3.0);
  // Herbal garden bed
  addBox(g, 8.0, 0.25, 2.4, MAT.garden, 0, 0.4, 5.4);
  return g;
}

/** 35. Carcer (Roman Stone Holding Prison for POLICE_JAIL). */
function buildCarcer() {
  const g = new THREE.Group();
  g.name = 'roman-carcer';
  addBox(g, 16.0, 0.5, 16.0, MAT.travertineDark, 0, 0, 0);
  // Heavy rusticated stone keep
  addBox(g, 12.2, 6.2, 11.4, MAT.travertineDark, 0, 0.5, -0.5);
  addBox(g, 12.8, 0.65, 12.0, MAT.travertine, 0, 6.7, -0.5);
  // Iron-barred high cell windows
  for (const wx of [-3.6, 0, 3.6]) {
    addBox(g, 1.4, 1.2, 0.25, MAT.archVoid, wx, 4.2, 5.22);
    addBox(g, 0.14, 1.2, 0.28, MAT.iron, wx - 0.3, 4.2, 5.26);
    addBox(g, 0.14, 1.2, 0.28, MAT.iron, wx + 0.3, 4.2, 5.26);
  }
  addBox(g, 2.8, 3.4, 0.3, MAT.iron, 0, 0.5, 5.22);
  return g;
}

/** 36. Portico of Statues (Colonnaded Gallery for ART_GALLERY). */
function buildPorticoGallery() {
  const g = new THREE.Group();
  g.name = 'roman-portico-gallery';
  addBox(g, 18.0, 0.6, 14.0, MAT.travertine, 0, 0, 0);
  addBox(g, 15.4, 5.4, 7.6, MAT.marble, 0, 0.6, -2.0);
  addBox(g, 16.0, 0.85, 8.2, MAT.terracotta, 0, 6.0, -2.0);
  // Long front colonnade with bronze & marble statues between columns
  for (const cx of [-6.4, -3.2, 0, 3.2, 6.4]) {
    addCyl(g, 0.24, 0.28, 4.8, MAT.marble, cx, 0.6, 3.6, 10);
  }
  addBox(g, 14.6, 0.6, 2.2, MAT.marble, 0, 5.4, 3.2);
  for (const sx of [-4.8, -1.6, 1.6, 4.8]) {
    addBox(g, 0.9, 1.0, 0.9, MAT.travertineDark, sx, 0.6, 4.8);
    addCyl(g, 0.28, 0.32, 1.5, MAT.bronze, sx, 1.6, 4.8, 8);
  }
  return g;
}

/** 37. Forum of Statues (Open Marble Plaza for ART_SCULPTURE_PARK). */
function buildForumStatues() {
  const g = new THREE.Group();
  g.name = 'roman-forum-statues';
  addBox(g, 18.0, 0.35, 18.0, MAT.travertine, 0, 0, 0);
  addBox(g, 14.4, 0.12, 14.4, MAT.marble, 0, 0.35, 0);
  // Central equestrian bronze monument on marble pedestal
  addBox(g, 3.2, 1.8, 3.2, MAT.marble, 0, 0.45, 0);
  addBox(g, 3.5, 0.28, 3.5, MAT.gold, 0, 2.25, 0);
  addBox(g, 1.8, 1.6, 1.2, MAT.bronze, 0, 2.53, 0);
  // Four corner victory columns
  for (const [cx, cz] of [[-5.6, -5.6], [5.6, -5.6], [-5.6, 5.6], [5.6, 5.6]]) {
    addBox(g, 1.4, 0.9, 1.4, MAT.travertineDark, cx, 0.45, cz);
    addCyl(g, 0.34, 0.4, 4.6, MAT.marble, cx, 1.35, cz, 12);
    addCyl(g, 0.45, 0.35, 0.7, MAT.gold, cx, 5.95, cz, 10);
  }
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
  await exportGlb(buildInsula(), 'insula.glb');
  await exportGlb(buildDomus(), 'domus.glb');
  await exportGlb(buildVilla(), 'villa.glb');
  await exportGlb(buildColosseum(), 'colosseum.glb');
  await exportGlb(buildTempleOfJupiter(), 'temple-of-jupiter.glb');
  await exportGlb(buildCuriaForum(), 'curia-forum.glb');
  await exportGlb(buildChariot(), 'chariot.glb');
  await exportGlb(buildAmphoraCart(), 'amphora-cart.glb');
  await exportGlb(buildPatricianCarriage(), 'patrician-carriage.glb');
  await exportGlb(buildTrireme(), 'trireme.glb');
  await exportGlb(buildCorbita(), 'corbita.glb');
  await exportGlb(buildVigilesWagon(), 'vigiles-wagon.glb');
  await exportGlb(buildPraetorianChariot(), 'praetorian-chariot.glb');
  await exportGlb(buildMedicusCart(), 'medicus-cart.glb');
  await exportGlb(buildCloacaCart(), 'cloaca-cart.glb');
  await exportGlb(buildTriumphalArch(), 'triumphal-arch.glb');
  await exportGlb(buildRomanTheater(), 'roman-theater.glb');
  await exportGlb(buildBasilica(), 'basilica.glb');
  await exportGlb(buildThermae(), 'thermae.glb');
  await exportGlb(buildSenateHouse(), 'senate-house.glb');
  await exportGlb(buildBibliotheca(), 'bibliotheca.glb');
  await exportGlb(buildAthenaeum(), 'athenaeum.glb');
  await exportGlb(buildCohortesBarracks(), 'cohortes-barracks.glb');
  await exportGlb(buildVigilesStation(), 'vigiles-station.glb');
  await exportGlb(buildPortusRomanus(), 'portus-romanus.glb');
  await exportGlb(buildRomanPiazza(), 'roman-piazza.glb');
  await exportGlb(buildCastraPraetoria(), 'castra-praetoria.glb');
  await exportGlb(buildVigilesHq(), 'vigiles-hq.glb');
  await exportGlb(buildOdeon(), 'odeon.glb');
  await exportGlb(buildTabularium(), 'tabularium.glb');
  await exportGlb(buildNecropolis(), 'necropolis.glb');
  await exportGlb(buildLudusSchool(), 'ludus-school.glb');
  await exportGlb(buildGrammaticusSchool(), 'grammaticus-school.glb');
  await exportGlb(buildMedicusPractice(), 'medicus-practice.glb');
  await exportGlb(buildCarcer(), 'carcer.glb');
  await exportGlb(buildPorticoGallery(), 'portico-gallery.glb');
  await exportGlb(buildForumStatues(), 'forum-statues.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
