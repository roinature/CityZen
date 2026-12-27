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
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
