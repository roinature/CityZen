import fs from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Polyfill FileReader for Three.js GLTFExporter binary export in Node.js.
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then(buf => {
        this.result = buf;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buf => {
        const b64 = Buffer.from(buf).toString('base64');
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      });
    }
  };
}

const OUT_DIR = path.resolve('client/public/models/police-car');

function mat(name, color, roughness = 0.4, metalness = 0.15, extra = {}) {
  return new THREE.MeshStandardMaterial({ name, color, roughness, metalness, ...extra });
}

function buildLoftGeo(rings, { closeU = false, closeV = false, capStart = false, capEnd = false, flip = false } = {}) {
  const nU = rings.length;
  const nV = rings[0].length;
  const positions = [];
  const indices = [];

  for (let u = 0; u < nU; u++) {
    for (let v = 0; v < nV; v++) {
      const p = rings[u][v];
      positions.push(p[0], p[1], p[2]);
    }
  }

  const uMax = closeU ? nU : nU - 1;
  const vMax = closeV ? nV : nV - 1;
  for (let u = 0; u < uMax; u++) {
    const uNext = (u + 1) % nU;
    for (let v = 0; v < vMax; v++) {
      const vNext = (v + 1) % nV;
      const a = u * nV + v;
      const b = uNext * nV + v;
      const c = uNext * nV + vNext;
      const d = u * nV + vNext;
      if (flip) indices.push(a, c, b, a, d, c);
      else indices.push(a, b, c, a, c, d);
    }
  }

  const addCap = (ringIdx, reverse) => {
    const ring = rings[ringIdx];
    let cx = 0, cy = 0, cz = 0;
    for (const p of ring) { cx += p[0]; cy += p[1]; cz += p[2]; }
    cx /= nV; cy /= nV; cz /= nV;
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, cz);
    const base = ringIdx * nV;
    for (let v = 0; v < nV - 1; v++) {
      if (reverse) indices.push(centerIdx, base + v + 1, base + v);
      else indices.push(centerIdx, base + v, base + v + 1);
    }
    if (closeV) {
      if (reverse) indices.push(centerIdx, base, base + nV - 1);
      else indices.push(centerIdx, base + nV - 1, base);
    }
  };

  if (capStart) addCap(0, !flip);
  if (capEnd) addCap(nU - 1, flip);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addLoft(parent, rings, material, opts = {}) {
  const geo = buildLoftGeo(rings, opts);
  const mesh = new THREE.Mesh(geo, material);
  parent.add(mesh);
  return mesh;
}

function addTube(parent, p0, p1, r0, r1, segs, material) {
  const v0 = new THREE.Vector3(...p0);
  const v1 = new THREE.Vector3(...p1);
  const dir = v1.clone().sub(v0);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, segs);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(v0).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(mesh);
  return mesh;
}

function addBox(parent, w, h, d, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function addCyl(parent, rTop, rBot, h, segs, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function addCapsule(parent, r, len, material, x, y, z, rx = 0, ry = 0, rz = 0, segs = 8) {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, segs), material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function mergeGroupByMaterial(group) {
  group.updateMatrixWorld(true);
  const inverseRoot = group.matrixWorld.clone().invert();
  const buckets = new Map();
  const toRemove = [];
  group.traverse(child => {
    if (child === group || !child.isMesh) return;
    const g = child.geometry.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const rel = new THREE.Matrix4().multiplyMatrices(inverseRoot, child.matrixWorld);
    g.applyMatrix4(rel);
    const nonIndexed = g.index ? g.toNonIndexed() : g;
    if (!nonIndexed.getAttribute('uv')) {
      const count = nonIndexed.getAttribute('position').count;
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const attr of Object.keys(nonIndexed.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') nonIndexed.deleteAttribute(attr);
    }
    const key = child.material;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(nonIndexed);
    toRemove.push(child);
  });
  group.clear();
  for (const [material, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    if (!merged) throw new Error(`Failed to merge geometries for material ${material.name}`);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = material.name || 'part';
    group.add(mesh);
    geos.forEach(g => g.dispose());
  }
  toRemove.forEach(m => m.geometry.dispose());
}

function archLift(x, wheelX, wheelY, archR, baseY) {
  const dx = x - wheelX;
  if (Math.abs(dx) >= archR) return baseY;
  const archTop = wheelY + Math.sqrt(Math.max(0, archR * archR - dx * dx));
  return Math.max(baseY, archTop);
}

/** Exact outer side Z of a sedanBodyRing at given station parameters and height y. */
function sampleSideZ(halfW, botY, beltY, y) {
  const t = Math.max(0, Math.min(1, (y - botY) / Math.max(1e-4, beltY - botY)));
  const sillW = halfW * 0.93;
  const bulgeW = halfW * 1.035;
  if (t <= 0.48) {
    const u = t / 0.48;
    return sillW + (bulgeW - sillW) * u;
  }
  const u = (t - 0.48) / 0.52;
  return bulgeW + (halfW - bulgeW) * u;
}

function sedanBodyRing(x, halfW, botY, beltY, crownY, shoulderW, archWheelX = null) {
  const yBot = archWheelX !== null ? archLift(x, archWheelX, 0.038, 0.0465, botY) : botY;
  const midY = yBot + (beltY - yBot) * 0.48;
  const bulgeW = halfW * 1.035;
  const sillW = halfW * 0.93;
  const shY = beltY + (crownY - beltY) * 0.52;
  return [
    [x, yBot, -sillW],
    [x, midY, -bulgeW],
    [x, beltY, -halfW],
    [x, shY, -shoulderW],
    [x, crownY - 0.0022, -shoulderW * 0.52],
    [x, crownY, 0],
    [x, crownY - 0.0022, shoulderW * 0.52],
    [x, shY, shoulderW],
    [x, beltY, halfW],
    [x, midY, bulgeW],
    [x, yBot, sillW],
  ];
}

/** Build a clean, zero-clip NYPD stripe ribbon hugging a list of body stations. */
function addStationStripe(parent, stations, archWheelX, yBot, yTop, side, material, zPad = 0.0028) {
  const rings = stations.map(([x, hw, botY, beltY]) => {
    const yB = archWheelX !== null ? archLift(x, archWheelX, 0.038, 0.0465, botY) : botY;
    const clampedBot = Math.max(yBot, yB + 0.002);
    const clampedTop = Math.max(clampedBot + 0.002, Math.min(yTop, beltY - 0.002));
    const yMid = (clampedBot + clampedTop) * 0.5;
    return [
      [x, clampedBot, side * (sampleSideZ(hw, yB, beltY, clampedBot) + zPad)],
      [x, yMid, side * (sampleSideZ(hw, yB, beltY, yMid) + zPad)],
      [x, clampedTop, side * (sampleSideZ(hw, yB, beltY, clampedTop) + zPad)],
    ];
  });
  // Ensure outward normals on both left (-1) and right (+1) sides
  addLoft(parent, rings, material, { flip: side < 0 });
}

function buildWheel(tyreMat, rimMat, hubMat, brakeMat, x, y, z, radius, width, side, label) {
  const group = new THREE.Group();
  group.name = `wheel-${label}-${side > 0 ? 'right' : 'left'}`;

  const hw = width * 0.5;
  const rInner = radius * 0.58;
  const rMid = radius * 0.92;
  const profile = [
    new THREE.Vector2(rInner, -hw * 0.88),
    new THREE.Vector2(rMid, -hw),
    new THREE.Vector2(radius, -hw * 0.76),
    new THREE.Vector2(radius, hw * 0.76),
    new THREE.Vector2(rMid, hw),
    new THREE.Vector2(rInner, hw * 0.88),
    new THREE.Vector2(rInner, -hw * 0.88),
  ];
  const tyreGeo = new THREE.LatheGeometry(profile, 20);
  tyreGeo.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(tyreGeo, tyreMat));

  const rimBarrel = new THREE.Mesh(new THREE.CylinderGeometry(rInner * 1.03, rInner * 1.03, width * 0.72, 16), rimMat);
  rimBarrel.rotation.x = Math.PI / 2;
  group.add(rimBarrel);

  const faceZ = side * (hw * 0.42);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(rInner * 1.72, 0.0052, 0.0042), rimMat);
    spoke.position.set(0, 0, faceZ);
    spoke.rotation.z = a;
    group.add(spoke);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.25, radius * 0.27, width * 0.84, 14), hubMat);
  hub.rotation.x = Math.PI / 2;
  group.add(hub);

  const brake = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.46, radius * 0.46, width * 0.22, 12), brakeMat);
  brake.rotation.x = Math.PI / 2;
  brake.position.z = -side * hw * 0.26;
  group.add(brake);

  group.position.set(x, y, z);
  mergeGroupByMaterial(group);
  return group;
}

function addWheelArchFlare(parent, wx, wy, wz, radius, material) {
  const arcGeo = new THREE.TorusGeometry(radius, 0.004, 6, 16, Math.PI * 0.94);
  const mesh = new THREE.Mesh(arcGeo, material);
  mesh.position.set(wx, wy, wz);
  mesh.rotation.z = Math.PI * 0.03;
  mesh.scale.set(1.02, 1.0, 1.35);
  parent.add(mesh);
}

/** Build a sleek sculpted flat-curved automotive pillar (A or C sail) instead of a round pipe! */
function addSculptedPillar(parent, botFront, botRear, topFront, topRear, side, material) {
  const thick = 0.008;
  const rings = [0, 0.5, 1].map(t => {
    const fx = botFront[0] + (topFront[0] - botFront[0]) * t;
    const fy = botFront[1] + (topFront[1] - botFront[1]) * t;
    const fz = botFront[2] + (topFront[2] - botFront[2]) * t + Math.sin(t * Math.PI) * side * 0.003;
    const rx = botRear[0] + (topRear[0] - botRear[0]) * t;
    const ry = botRear[1] + (topRear[1] - botRear[1]) * t;
    const rz = botRear[2] + (topRear[2] - botRear[2]) * t + Math.sin(t * Math.PI) * side * 0.003;
    const inZ = -side * thick;
    return [
      [fx, fy, fz],
      [rx, ry, rz],
      [rx, ry, rz + inZ],
      [fx, fy, fz + inZ],
    ];
  });
  addLoft(parent, rings, material, { closeV: true, capStart: true, capEnd: true, flip: side > 0 });
}

function buildPoliceCar() {
  const root = new THREE.Group();
  root.name = 'police-car-root';

  // Iconic NYPD Materials
  const whitePaint = mat('police-white', 0xf6f8fc, 0.24, 0.14);
  const nypdBlue = mat('police-nypd-blue', 0x0052b4, 0.28, 0.18);
  const nypdLightBlue = mat('police-nypd-accent', 0x2d8cf0, 0.30, 0.16);
  const goldBadge = mat('police-gold', 0xe6b432, 0.28, 0.65);
  const darkTrim = mat('police-trim', 0x1e232b, 0.60, 0.18);
  const chrome = mat('police-chrome', 0xdbe3ed, 0.16, 0.88);
  const glass = mat('police-glass', 0x182b3d, 0.08, 0.14, { transparent: true, opacity: 0.36 });
  const lightbarLens = mat('police-lightbar-lens', 0xe3f2fd, 0.10, 0.08, { transparent: true, opacity: 0.42 });
  const interior = mat('police-interior', 0x282d36, 0.86, 0.05);
  const seatVinyl = mat('police-seat', 0x353c48, 0.78, 0.06);
  const cageSteel = mat('police-cage', 0x4b5462, 0.42, 0.68);
  const mdtScreen = mat('police-mdt', 0x29b6f6, 0.25, 0.1, { emissive: 0x0288d1, emissiveIntensity: 0.55 });
  const headlight = mat('police-headlight', 0xf5f9ff, 0.12, 0.1, { emissive: 0xfff8e1, emissiveIntensity: 0.55 });
  const taillight = mat('police-taillight', 0xd50000, 0.22, 0.1, { emissive: 0xb71c1c, emissiveIntensity: 0.45 });
  const amber = mat('police-amber', 0xff9800, 0.22, 0.1, { emissive: 0xe65100, emissiveIntensity: 0.32 });
  const flasherRed = mat('police-flasher-red', 0xff1744, 0.20, 0.1, { emissive: 0xff1744, emissiveIntensity: 0.2 });
  const flasherBlue = mat('police-flasher-blue', 0x2979ff, 0.20, 0.1, { emissive: 0x2979ff, emissiveIntensity: 0.2 });
  const takedown = mat('police-takedown', 0xffffff, 0.15, 0.1, { emissive: 0xffffff, emissiveIntensity: 0.35 });
  const tyreMat = mat('police-tyre', 0x1d2025, 0.88, 0.04);
  const rimMat = mat('police-rim', 0x252a32, 0.34, 0.68);
  const hubMat = mat('police-hub', 0xd4dde8, 0.18, 0.86);
  const brakeMat = mat('police-brake', 0x6f7782, 0.45, 0.70);

  const body = new THREE.Group();
  body.name = 'police-body';

  // ---- 1. CHASSIS, UNDERBODY & SCULPTED ROCKER SILLS ----
  addBox(body, 0.49, 0.012, 0.156, darkTrim, 0.0, 0.036, 0);
  addBox(body, 0.236, 0.008, 0.202, interior, -0.014, 0.044, 0);
  for (const s of [-1, 1]) {
    const sillRings = [-0.120, -0.04, 0.04, 0.098].map(x => [
      [x, 0.034, s * 0.098],
      [x, 0.040, s * 0.110],
      [x, 0.046, s * 0.109],
      [x, 0.046, s * 0.095],
    ]);
    addLoft(body, sillRings, darkTrim, { closeV: true, capStart: true, capEnd: true, flip: s < 0 });
  }

  // ---- 2. SLEEK LOFTED FRONT CLIP (CURVED HOOD, FENDERS, ROUNDED NOSE & WHEEL ARCHES) ----
  const frontStations = [
    [0.094, 0.113, 0.040, 0.114, 0.119, 0.094],
    [0.116, 0.113, 0.040, 0.112, 0.118, 0.094],
    [0.132, 0.114, 0.040, 0.110, 0.117, 0.093],
    [0.148, 0.114, 0.040, 0.108, 0.115, 0.092],
    [0.168, 0.114, 0.040, 0.105, 0.113, 0.091],
    [0.188, 0.113, 0.040, 0.102, 0.110, 0.090],
    [0.208, 0.111, 0.040, 0.098, 0.106, 0.088],
    [0.232, 0.108, 0.040, 0.093, 0.101, 0.084],
    [0.256, 0.101, 0.042, 0.086, 0.094, 0.076],
    [0.268, 0.090, 0.046, 0.076, 0.084, 0.064],
    [0.274, 0.074, 0.052, 0.066, 0.072, 0.048],
  ];
  const frontRings = frontStations.map(([x, hw, by, bly, cy, sw]) => sedanBodyRing(x, hw, by, bly, cy, sw, 0.168));
  addLoft(body, frontRings, whitePaint, { capStart: true, capEnd: true, flip: true });

  // Inner dark wheel-well tubs
  addBox(body, 0.125, 0.056, 0.138, darkTrim, 0.168, 0.064, 0);
  addBox(body, 0.125, 0.058, 0.138, darkTrim, -0.164, 0.066, 0);

  // Curved front wheel-arch flare lips + seamless NYPD front fender blue stripes
  const frontStripePreArch = frontStations.slice(0, 3);  // x = 0.094..0.132 (behind front wheel)
  const frontStripePostArch = frontStations.slice(6, 9); // x = 0.208..0.256 (ahead of front wheel)
  for (const s of [-1, 1]) {
    addWheelArchFlare(body, 0.168, 0.038, s * 0.112, 0.045, whitePaint);
    addStationStripe(body, frontStripePreArch, 0.168, 0.076, 0.092, s, nypdBlue);
    addStationStripe(body, frontStripePreArch, 0.168, 0.094, 0.098, s, nypdLightBlue);
    addStationStripe(body, frontStripePostArch, 0.168, 0.068, 0.081, s, nypdBlue);
  }

  // Lower front air dam / valance
  const damRings = [
    [0.240, 0.102, 0.035],
    [0.262, 0.095, 0.036],
    [0.273, 0.076, 0.040],
  ].map(([x, hw, y]) => [
    [x, y, -hw],
    [x, y + 0.015, -hw * 1.02],
    [x, y + 0.015, 0],
    [x, y + 0.015, hw * 1.02],
    [x, y, hw],
  ]);
  addLoft(body, damRings, darkTrim, { capEnd: true, flip: true });

  // Sculpted front grille + chrome bar + NYPD emblem
  const grilleRings = [0.271, 0.277].map((x, idx) => {
    const hw = idx === 0 ? 0.056 : 0.050;
    const h = idx === 0 ? 0.013 : 0.011;
    const pts = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      pts.push([x - Math.abs(Math.cos(a)) * 0.004, 0.071 + Math.sin(a) * h, Math.cos(a) * hw]);
    }
    return pts;
  });
  addLoft(body, grilleRings, darkTrim, { closeV: true, capEnd: true, flip: false });
  addCapsule(body, 0.0022, 0.088, chrome, 0.276, 0.071, 0, Math.PI / 2, 0, 0);
  addCyl(body, 0.0055, 0.0055, 0.003, 10, nypdBlue, 0.277, 0.071, 0, 0, 0, Math.PI / 2);

  // Crisp wraparound swept-back headlights + dark bezel + amber corner markers (proud of nose!)
  for (const s of [-1, 1]) {
    // Dark headlight housing bezel
    addBox(body, 0.014, 0.018, 0.044, darkTrim, 0.264, 0.076, s * 0.076, 0, -s * 0.24, 0);
    // Glowing LED headlight lens proud of the fascia
    addBox(body, 0.012, 0.014, 0.038, headlight, 0.267, 0.076, s * 0.076, 0, -s * 0.24, 0);
    // Amber wraparound corner indicator
    addBox(body, 0.018, 0.012, 0.010, amber, 0.252, 0.077, s * 0.102, 0, -s * 0.55, 0);
    // Lower fog lamps
    addCapsule(body, 0.0046, 0.014, headlight, 0.269, 0.049, s * 0.074, Math.PI / 2, s * 0.25, 0);
  }

  // Contoured NYPD Heavy-Duty Push Bumper + Red/Blue Grille Strobes
  for (const s of [-1, 1]) {
    addTube(body, [0.278, 0.042, s * 0.044], [0.283, 0.066, s * 0.044], 0.0046, 0.0050, 8, darkTrim);
    addTube(body, [0.283, 0.066, s * 0.044], [0.278, 0.091, s * 0.044], 0.0050, 0.0042, 8, darkTrim);
    addTube(body, [0.278, 0.088, s * 0.044], [0.272, 0.086, s * 0.080], 0.0030, 0.0030, 6, darkTrim);
    addTube(body, [0.281, 0.056, s * 0.044], [0.274, 0.056, s * 0.080], 0.0030, 0.0030, 6, darkTrim);
    addTube(body, [0.272, 0.086, s * 0.080], [0.274, 0.056, s * 0.080], 0.0030, 0.0030, 6, darkTrim);
  }
  addTube(body, [0.279, 0.088, -0.046], [0.279, 0.088, 0.046], 0.0038, 0.0038, 8, darkTrim);
  addTube(body, [0.282, 0.054, -0.046], [0.282, 0.054, 0.046], 0.0038, 0.0038, 8, darkTrim);
  addCapsule(body, 0.0036, 0.016, flasherRed, 0.284, 0.088, -0.020, Math.PI / 2, 0, 0);
  addCapsule(body, 0.0036, 0.016, flasherBlue, 0.284, 0.088, 0.020, Math.PI / 2, 0, 0);

  // ---- 3. SLEEK LOFTED REAR CLIP (CURVED QUARTERS, FASTBACK TRUNK DECK & BUMPER) ----
  const rearStations = [
    [-0.118, 0.113, 0.040, 0.116, 0.123, 0.094],
    [-0.132, 0.114, 0.040, 0.117, 0.124, 0.094],
    [-0.148, 0.114, 0.040, 0.117, 0.124, 0.093],
    [-0.164, 0.114, 0.040, 0.117, 0.124, 0.092],
    [-0.184, 0.113, 0.040, 0.116, 0.123, 0.090],
    [-0.208, 0.111, 0.040, 0.114, 0.120, 0.087],
    [-0.234, 0.107, 0.042, 0.110, 0.116, 0.082],
    [-0.256, 0.100, 0.045, 0.103, 0.109, 0.074],
    [-0.268, 0.089, 0.048, 0.094, 0.099, 0.062],
    [-0.273, 0.074, 0.054, 0.082, 0.086, 0.048],
  ];
  const rearRings = rearStations.map(([x, hw, by, bly, cy, sw]) => sedanBodyRing(x, hw, by, bly, cy, sw, -0.164));
  addLoft(body, rearRings, whitePaint, { capStart: true, capEnd: true, flip: false });

  // Curved rear wheel-arch flares + seamless NYPD rear quarter blue stripes (reversed so X increases!)
  const rearStripeStations = [...rearStations.slice(0, 8)].reverse();
  for (const s of [-1, 1]) {
    addWheelArchFlare(body, -0.164, 0.038, s * 0.112, 0.045, whitePaint);
    addStationStripe(body, rearStripeStations, -0.164, 0.082, 0.096, s, nypdBlue);
    addStationStripe(body, rearStripeStations, -0.164, 0.098, 0.102, s, nypdLightBlue);
  }

  // Sculpted dark rear lower diffuser + dual chrome exhaust tips
  addCapsule(body, 0.008, 0.150, darkTrim, -0.267, 0.043, 0, Math.PI / 2, 0, 0);
  for (const s of [-1, 1]) {
    addCyl(body, 0.006, 0.006, 0.018, 10, chrome, -0.274, 0.040, s * 0.062, 0, 0, Math.PI / 2);
  }

  // Crisp wraparound LED taillights proud of rear fascia + trunk spoiler & plate
  for (const s of [-1, 1]) {
    addBox(body, 0.012, 0.019, 0.046, darkTrim, -0.266, 0.089, s * 0.068, 0, s * 0.24, 0);
    addBox(body, 0.011, 0.015, 0.042, taillight, -0.269, 0.089, s * 0.068, 0, s * 0.24, 0);
    addBox(body, 0.010, 0.005, 0.020, amber, -0.270, 0.084, s * 0.064, 0, s * 0.24, 0);
    // Side wrap taillight lens
    addBox(body, 0.020, 0.013, 0.008, taillight, -0.252, 0.091, s * 0.099, 0, s * 0.55, 0);
  }
  addCapsule(body, 0.0036, 0.164, darkTrim, -0.256, 0.112, 0, Math.PI / 2, 0, 0);
  addBox(body, 0.004, 0.015, 0.036, whitePaint, -0.274, 0.068, 0);
  addBox(body, 0.0045, 0.004, 0.030, nypdBlue, -0.2745, 0.073, 0);
  addCyl(body, 0.0055, 0.0055, 0.003, 10, nypdBlue, -0.272, 0.091, 0, 0, 0, Math.PI / 2);

  // ---- 4. HOLLOW CABIN INTERIOR (FRONT CAB + PRISONER CAGE + REAR BENCH) ----
  addCapsule(body, 0.016, 0.164, interior, 0.084, 0.096, 0, Math.PI / 2, 0, 0);
  const swMesh = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0024, 6, 14), darkTrim);
  swMesh.position.set(0.056, 0.106, -0.054);
  swMesh.rotation.set(0, Math.PI / 2, 0.35);
  body.add(swMesh);
  addBox(body, 0.084, 0.026, 0.032, interior, 0.034, 0.060, 0);
  addBox(body, 0.005, 0.019, 0.025, darkTrim, 0.062, 0.101, 0.004, 0, 0.25, -0.22);
  addBox(body, 0.003, 0.015, 0.021, mdtScreen, 0.060, 0.101, 0.004, 0, 0.25, -0.22);

  for (const s of [-1, 1]) {
    addCapsule(body, 0.012, 0.036, seatVinyl, 0.026, 0.056, s * 0.054, Math.PI / 2, 0, 0);
    addBox(body, 0.015, 0.062, 0.048, seatVinyl, -0.002, 0.092, s * 0.054, 0, 0, 0.16);
    addCapsule(body, 0.0085, 0.014, seatVinyl, -0.008, 0.132, s * 0.054, Math.PI / 2, 0, 0);
  }

  // PRISONER SECURITY PARTITION / CAGE (at x = -0.020)
  addBox(body, 0.007, 0.062, 0.188, cageSteel, -0.020, 0.077, 0);
  addTube(body, [-0.020, 0.168, -0.084], [-0.020, 0.168, 0.084], 0.003, 0.003, 6, cageSteel);
  addTube(body, [-0.020, 0.110, -0.094], [-0.020, 0.110, 0.094], 0.003, 0.003, 6, cageSteel);
  for (const bz of [-0.072, -0.044, -0.015, 0.015, 0.044, 0.072]) {
    addTube(body, [-0.020, 0.110, bz], [-0.020, 0.168, bz * 0.90], 0.0024, 0.0024, 6, cageSteel);
  }

  // REAR PRISONER BENCH SEAT
  addCapsule(body, 0.014, 0.148, seatVinyl, -0.074, 0.058, 0, Math.PI / 2, 0, 0);
  addBox(body, 0.018, 0.064, 0.174, seatVinyl, -0.106, 0.094, 0, 0, 0, 0.22);
  addBox(body, 0.044, 0.008, 0.176, interior, -0.136, 0.120, 0);

  // ---- 5. ARCHED LOFTED ROOFLINE, SCULPTED FLAT-CURVED PILLARS & CURVED WINDSHIELDS ----
  const roofStations = [
    [-0.130, 0.085, 0.174, 0.179],
    [-0.085, 0.088, 0.179, 0.186],
    [-0.025, 0.089, 0.181, 0.188],
    [0.025, 0.088, 0.179, 0.186],
    [0.056, 0.084, 0.174, 0.179],
  ];
  const roofRings = roofStations.map(([x, hw, sideY, midY]) => [
    [x, sideY - 0.004, -hw * 1.02],
    [x, sideY, -hw],
    [x, midY - 0.0015, -hw * 0.55],
    [x, midY, 0],
    [x, midY - 0.0015, hw * 0.55],
    [x, sideY, hw],
    [x, sideY - 0.004, hw * 1.02],
  ]);
  addLoft(body, roofRings, whitePaint, { capStart: true, capEnd: true, flip: true });
  addBox(body, 0.168, 0.004, 0.162, interior, -0.036, 0.174, 0);
  addCapsule(body, 0.0032, 0.014, darkTrim, -0.102, 0.186, 0, 0, 0, 0.55);

  // Sleek sculpted A-pillars, B-pillars, and fastback C-pillar sails (NO round pipes!)
  for (const s of [-1, 1]) {
    // Sculpted raked A-pillar blending smoothly from fender to roof
    addSculptedPillar(
      body,
      [0.112, 0.112, s * 0.109],
      [0.098, 0.112, s * 0.110],
      [0.058, 0.174, s * 0.085],
      [0.048, 0.175, s * 0.086],
      s,
      whitePaint,
    );
    // Clean B-pillar separating front & rear doors
    addBox(body, 0.011, 0.068, 0.010, darkTrim, -0.018, 0.080, s * 0.107);
    addSculptedPillar(
      body,
      [-0.013, 0.112, s * 0.111],
      [-0.023, 0.112, s * 0.111],
      [-0.013, 0.179, s * 0.088],
      [-0.023, 0.179, s * 0.088],
      s,
      darkTrim,
    );
    // Sculpted fastback C-pillar sail flowing seamlessly from roof into rear quarter panel!
    addSculptedPillar(
      body,
      [-0.120, 0.116, s * 0.112],
      [-0.188, 0.116, s * 0.109],
      [-0.114, 0.176, s * 0.086],
      [-0.132, 0.174, s * 0.085],
      s,
      whitePaint,
    );
    // Roof side drip-rail trim
    addTube(body, [-0.128, 0.175, s * 0.086], [0.054, 0.175, s * 0.085], 0.0028, 0.0028, 6, darkTrim);

    // Chrome NYPD A-pillar police spotlights
    addTube(body, [0.094, 0.122, s * 0.106], [0.096, 0.126, s * 0.118], 0.0022, 0.0022, 6, darkTrim);
    const spotHousing = new THREE.Mesh(new THREE.SphereGeometry(0.0074, 10, 8), chrome);
    spotHousing.scale.set(1.15, 0.95, 0.95);
    spotHousing.position.set(0.098, 0.127, s * 0.119);
    body.add(spotHousing);
    addCyl(body, 0.0058, 0.0058, 0.0025, 10, headlight, 0.105, 0.127, s * 0.119, 0, 0, Math.PI / 2);
  }

  // Curved raked front windshield
  const wsRings = [0, 0.35, 0.7, 1].map(t => {
    const xBase = 0.106 + (0.054 - 0.106) * t;
    const yBase = 0.114 + (0.175 - 0.114) * t;
    const hw = 0.104 + (0.082 - 0.104) * t;
    return [-1, -0.5, 0, 0.5, 1].map(u => [
      xBase + (1 - u * u) * 0.010,
      yBase + (1 - u * u) * 0.003,
      u * hw,
    ]);
  });
  addLoft(body, wsRings, glass, { flip: false });
  addTube(body, [0.108, 0.117, -0.072], [0.105, 0.121, -0.008], 0.0015, 0.0015, 5, darkTrim);
  addTube(body, [0.108, 0.117, 0.006], [0.105, 0.121, 0.070], 0.0015, 0.0015, 5, darkTrim);

  // Curved sloped fastback rear glass
  const rwRings = [0, 0.35, 0.7, 1].map(t => {
    const xBase = -0.186 + (-0.128 - -0.186) * t;
    const yBase = 0.119 + (0.174 - 0.119) * t;
    const hw = 0.100 + (0.080 - 0.100) * t;
    return [-1, -0.5, 0, 0.5, 1].map(u => [
      xBase - (1 - u * u) * 0.009,
      yBase + (1 - u * u) * 0.003,
      u * hw,
    ]);
  });
  addLoft(body, rwRings, glass, { flip: true });

  // ---- 6. SLEEK AERODYNAMIC NYPD LOW-PROFILE LED LIGHTBAR ----
  const lbX = -0.016;
  const lbY = 0.196;
  for (const s of [-1, 1]) {
    addTube(body, [lbX, 0.184, s * 0.064], [lbX, 0.192, s * 0.064], 0.0046, 0.0038, 6, darkTrim);
  }
  addCapsule(body, 0.004, 0.136, darkTrim, lbX, 0.191, 0, Math.PI / 2, 0, 0);
  addCapsule(body, 0.0075, 0.022, darkTrim, lbX, lbY, 0, Math.PI / 2, 0, 0);
  addCapsule(body, 0.004, 0.018, takedown, lbX + 0.009, lbY, 0, Math.PI / 2, 0, 0);
  addCapsule(body, 0.0055, 0.044, flasherRed, lbX, lbY, -0.042, Math.PI / 2, 0, 0);
  addCapsule(body, 0.0055, 0.044, flasherBlue, lbX, lbY, 0.042, Math.PI / 2, 0, 0);
  for (const s of [-1, 1]) {
    const lens = new THREE.Mesh(new THREE.CapsuleGeometry(0.0082, 0.050, 4, 10), lightbarLens);
    lens.position.set(lbX, lbY, s * 0.044);
    lens.rotation.x = Math.PI / 2;
    lens.scale.set(1.45, 1.0, 0.88);
    body.add(lens);
  }

  mergeGroupByMaterial(body);
  root.add(body);

  // ---- 7. CURVED ARTICULATED FRONT & REAR DOORS (WITH TUMBLEHOME GLASS & NYPD LIVERY) ----
  const buildDoor = (name, hingeX, doorLen, side, isFront) => {
    const door = new THREE.Group();
    door.name = name;
    const hingeY = 0.044;
    const hingeZ = side * 0.111;
    door.position.set(hingeX, hingeY, hingeZ);

    const lowerRings = [0, -doorLen * 0.5, -doorLen].map(lx => [
      [lx, 0.000, -side * 0.004],
      [lx, 0.032, side * 0.006],
      [lx, 0.068, side * 0.002],
      [lx, 0.068, -side * 0.007],
      [lx, 0.000, -side * 0.009],
    ]);
    addLoft(door, lowerRings, whitePaint, { closeV: true, capStart: true, capEnd: true, flip: side > 0 });

    addBox(door, doorLen - 0.008, 0.056, 0.003, interior, -doorLen / 2, 0.034, -side * 0.0085);

    // Classic NYPD Royal Blue + Light Blue curved side stripes (zero clipping!)
    const doorZ = (y) => {
      if (y <= 0.032) return -0.004 + (0.010) * (y / 0.032);
      return 0.006 - 0.004 * ((y - 0.032) / 0.036);
    };
    const addDoorStripe = (yBot, yTop, m) => {
      const yMid = (yBot + yTop) * 0.5;
      const rings = [-doorLen + 0.002, -doorLen * 0.5, -0.002].map(lx => [
        [lx, yBot, side * (doorZ(yBot) + 0.0024)],
        [lx, yMid, side * (doorZ(yMid) + 0.0024)],
        [lx, yTop, side * (doorZ(yTop) + 0.0024)],
      ]);
      addLoft(door, rings, m, { flip: side < 0 });
    };
    addDoorStripe(0.032, 0.048, nypdBlue);
    addDoorStripe(0.050, 0.054, nypdLightBlue);

    // NYPD Door Shield Emblem on front doors (proud of stripe!)
    if (isFront) {
      const bx = -doorLen * 0.48;
      const bz = side * (doorZ(0.040) + 0.0042);
      addCyl(door, 0.011, 0.010, 0.0026, 6, nypdBlue, bx, 0.040, bz, Math.PI / 2, 0, 0);
      addCyl(door, 0.0076, 0.0072, 0.0030, 6, goldBadge, bx, 0.040, bz + side * 0.0007, Math.PI / 2, 0, 0);
      addCyl(door, 0.0045, 0.0045, 0.0034, 8, whitePaint, bx, 0.040, bz + side * 0.0012, Math.PI / 2, 0, 0);
    }

    // Contoured door handle
    addCapsule(door, 0.0024, 0.014, darkTrim, -doorLen + 0.022, 0.056, side * (doorZ(0.056) + 0.004), 0, 0, Math.PI / 2, 6);

    // Aerodynamic side wing mirror on front doors
    if (isFront) {
      addTube(door, [-0.014, 0.068, side * 0.002], [-0.018, 0.075, side * 0.016], 0.0022, 0.0022, 6, darkTrim);
      const mirror = new THREE.Mesh(new THREE.SphereGeometry(0.0082, 10, 8), darkTrim);
      mirror.scale.set(0.85, 0.72, 1.35);
      mirror.position.set(-0.018, 0.076, side * 0.018);
      door.add(mirror);
    }

    // Tapered Tumblehome Upper Window Frame & Curved Side Glass
    const topZ = -side * 0.023;
    const topY = 0.132;
    const botY = 0.068;
    const frontTopX = isFront ? -0.036 : -0.004;
    const rearTopX = isFront ? -doorLen + 0.004 : -doorLen + 0.006;

    addTube(door, [frontTopX, topY, topZ], [rearTopX, topY, topZ], 0.0028, 0.0028, 6, darkTrim);
    addTube(door, [-0.004, botY, 0], [frontTopX, topY, topZ], 0.0028, 0.0028, 6, darkTrim);
    addTube(door, [-doorLen + 0.004, botY, 0], [rearTopX, topY, topZ], 0.0028, 0.0028, 6, darkTrim);

    const gRings = [0, 0.5, 1].map(t => {
      const y = botY + (topY - botY) * t;
      const z = topZ * t + Math.sin(t * Math.PI) * side * 0.003;
      const x0 = -0.005 + (frontTopX - -0.005) * t;
      const x1 = -doorLen + 0.005 + (rearTopX - (-doorLen + 0.005)) * t;
      return [[x0, y, z], [x1, y, z]];
    });
    addLoft(door, gRings, glass, { flip: side < 0 });

    mergeGroupByMaterial(door);
    root.add(door);
  };

  for (const side of [-1, 1]) {
    buildDoor(side < 0 ? 'front-door-left' : 'front-door-right', 0.094, 0.108, side, true);
    buildDoor(side < 0 ? 'rear-door-left' : 'rear-door-right', -0.020, 0.096, side, false);
  }

  // ---- 8. FOUR RIGGED INTERCEPTOR WHEELS ----
  const wheelRadius = 0.038;
  const wheelWidth = 0.032;
  const wheelZ = 0.104;
  for (const side of [-1, 1]) {
    root.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, 0.168, wheelRadius, side * wheelZ, wheelRadius, wheelWidth, side, 'front'));
    root.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, -0.164, wheelRadius, side * wheelZ, wheelRadius, wheelWidth, side, 'rear'));
  }

  return root;
}

function buildLootBag() {
  const root = new THREE.Group();
  root.name = 'loot-bag-root';

  const canvasMat = mat('loot-canvas', 0xd6c7a1, 0.88, 0.04);
  const ropeMat = mat('loot-rope', 0x5c4033, 0.85, 0.05);
  const cashMat = mat('loot-cash', 0x2e7d32, 0.72, 0.08);
  const goldMat = mat('loot-gold', 0xffca28, 0.28, 0.78);
  const darkMark = mat('loot-mark', 0x263238, 0.78, 0.05);

  const sackGeo = new THREE.SphereGeometry(0.022, 16, 12);
  sackGeo.scale(1.12, 0.92, 0.95);
  const sack = new THREE.Mesh(sackGeo, canvasMat);
  sack.position.set(0, 0.0205, 0);
  root.add(sack);

  addCyl(root, 0.009, 0.014, 0.010, 12, canvasMat, 0, 0.039, 0);
  addCyl(root, 0.011, 0.011, 0.004, 12, ropeMat, 0, 0.041, 0);
  addCyl(root, 0.016, 0.009, 0.011, 12, canvasMat, 0, 0.048, 0);

  addBox(root, 0.014, 0.008, 0.007, cashMat, 0.004, 0.053, 0.002, 0.2, 0.4, -0.25);
  addBox(root, 0.013, 0.007, 0.007, cashMat, -0.005, 0.052, -0.003, -0.15, -0.5, 0.2);
  addCyl(root, 0.005, 0.005, 0.003, 12, goldMat, 0.001, 0.055, -0.002, 0.3, 0, 0.2);
  addCyl(root, 0.004, 0.004, 0.003, 12, goldMat, -0.006, 0.054, 0.004, -0.2, 0, -0.3);

  for (const s of [-1, 1]) {
    addBox(root, 0.010, 0.014, 0.003, darkMark, 0, 0.022, s * 0.020);
    addBox(root, 0.006, 0.004, 0.0035, goldMat, 0, 0.022, s * 0.0205);
  }

  mergeGroupByMaterial(root);
  return root;
}

async function exportGlb(object, outPath) {
  const exporter = new GLTFExporter();
  const ab = await new Promise((resolve, reject) => {
    exporter.parse(object, resolve, reject, { binary: true });
  });
  await fs.writeFile(outPath, Buffer.from(ab));
  let tris = 0;
  object.traverse(c => {
    if (!c.isMesh) return;
    const idx = c.geometry.index;
    tris += idx ? idx.count / 3 : c.geometry.attributes.position.count / 3;
  });
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  console.log(`Wrote ${path.relative(process.cwd(), outPath)} (${(ab.byteLength / 1024).toFixed(1)} KB, ${Math.round(tris)} tris, size=${size.x.toFixed(3)}x${size.y.toFixed(3)}x${size.z.toFixed(3)}, minY=${box.min.y.toFixed(4)})`);
}

await fs.mkdir(OUT_DIR, { recursive: true });
await exportGlb(buildPoliceCar(), path.join(OUT_DIR, 'police-car.glb'));
await exportGlb(buildLootBag(), path.join(OUT_DIR, 'loot-bag.glb'));
