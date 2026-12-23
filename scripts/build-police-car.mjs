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

function mat(name, color, roughness = 0.5, metalness = 0.15, extra = {}) {
  return new THREE.MeshStandardMaterial({ name, color, roughness, metalness, ...extra });
}

function addBox(parent, w, h, d, material, x, y, z, rx = 0, ry = 0, rz = 0, name = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function addCyl(parent, rTop, rBot, h, segs, material, x, y, z, rx = 0, ry = 0, rz = 0, name = '') {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function addExtrude(parent, points2D, depth, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const shape = new THREE.Shape();
  points2D.forEach(([px, py], i) => {
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

/** Merge all child meshes inside a group by material to keep draw calls minimal. */
function mergeGroupByMaterial(group) {
  group.updateMatrixWorld(true);
  const inverseRoot = group.matrixWorld.clone().invert();
  const buckets = new Map();
  const toRemove = [];
  group.traverse(child => {
    if (child === group || !child.isMesh) return;
    const g = child.geometry.clone();
    const rel = new THREE.Matrix4().multiplyMatrices(inverseRoot, child.matrixWorld);
    g.applyMatrix4(rel);
    const nonIndexed = g.index ? g.toNonIndexed() : g;
    if (!nonIndexed.getAttribute('normal')) nonIndexed.computeVertexNormals();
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

function buildWheel(tyreMat, rimMat, hubMat, brakeMat, x, y, z, radius, width, side, label) {
  const group = new THREE.Group();
  group.name = `wheel-${label}-${side > 0 ? 'right' : 'left'}`;

  const hw = width * 0.5;
  const rInner = radius * 0.58;
  const rMid = radius * 0.92;
  const profile = [
    new THREE.Vector2(rInner, -hw * 0.88),
    new THREE.Vector2(rMid, -hw),
    new THREE.Vector2(radius, -hw * 0.78),
    new THREE.Vector2(radius, hw * 0.78),
    new THREE.Vector2(rMid, hw),
    new THREE.Vector2(rInner, hw * 0.88),
    new THREE.Vector2(rInner, -hw * 0.88),
  ];
  const tyreGeo = new THREE.LatheGeometry(profile, 22);
  tyreGeo.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(tyreGeo, tyreMat));

  // Interceptor steel wheel barrel
  const rimBarrel = new THREE.Mesh(new THREE.CylinderGeometry(rInner * 1.03, rInner * 1.03, width * 0.72, 18), rimMat);
  rimBarrel.rotation.x = Math.PI / 2;
  group.add(rimBarrel);

  // 5-spoke interceptor wheel face
  const faceZ = side * (hw * 0.42);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(rInner * 1.72, 0.0055, 0.0045), rimMat);
    spoke.position.set(0, 0, faceZ);
    spoke.rotation.z = a;
    group.add(spoke);
  }
  // Chrome center hubcap
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width * 0.84, 12), hubMat);
  hub.rotation.x = Math.PI / 2;
  group.add(hub);

  // Inner brake disc
  const brake = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.46, radius * 0.46, width * 0.22, 14), brakeMat);
  brake.rotation.x = Math.PI / 2;
  brake.position.z = -side * hw * 0.26;
  group.add(brake);

  group.position.set(x, y, z);
  mergeGroupByMaterial(group);
  return group;
}

function buildPoliceCar() {
  const root = new THREE.Group();
  root.name = 'police-car-root';

  // Materials
  const navyBody = mat('police-navy', 0x1d2d48, 0.32, 0.26);
  const whitePaint = mat('police-white', 0xf3f6fa, 0.30, 0.14);
  const blueStripe = mat('police-blue-stripe', 0x1d5fd6, 0.36, 0.22);
  const goldBadge = mat('police-gold', 0xe6b432, 0.30, 0.65);
  const darkTrim = mat('police-trim', 0x1d222a, 0.65, 0.18);
  const chrome = mat('police-chrome', 0xd8e0ea, 0.18, 0.88);
  const glass = mat('police-glass', 0x1a2c3e, 0.10, 0.12, { transparent: true, opacity: 0.36 });
  const lightbarLens = mat('police-lightbar-lens', 0xdceeff, 0.12, 0.08, { transparent: true, opacity: 0.40 });
  const interior = mat('police-interior', 0x2a2f38, 0.85, 0.05);
  const seatVinyl = mat('police-seat', 0x353b46, 0.78, 0.06);
  const cageSteel = mat('police-cage', 0x454d59, 0.45, 0.65);
  const mdtScreen = mat('police-mdt', 0x29b6f6, 0.25, 0.1, { emissive: 0x0288d1, emissiveIntensity: 0.55 });
  const headlight = mat('police-headlight', 0xf5f9ff, 0.15, 0.1, { emissive: 0xfff8e1, emissiveIntensity: 0.45 });
  const taillight = mat('police-taillight', 0xd50000, 0.25, 0.1, { emissive: 0x9b0000, emissiveIntensity: 0.35 });
  const amber = mat('police-amber', 0xff9800, 0.25, 0.1, { emissive: 0xe65100, emissiveIntensity: 0.25 });
  const flasherRed = mat('police-flasher-red', 0xff1744, 0.22, 0.1, { emissive: 0xff1744, emissiveIntensity: 0.2 });
  const flasherBlue = mat('police-flasher-blue', 0x2979ff, 0.22, 0.1, { emissive: 0x2979ff, emissiveIntensity: 0.2 });
  const takedown = mat('police-takedown', 0xffffff, 0.18, 0.1, { emissive: 0xffffff, emissiveIntensity: 0.3 });
  const tyreMat = mat('police-tyre', 0x1e2126, 0.88, 0.04);
  const rimMat = mat('police-rim', 0x2b3038, 0.35, 0.70);
  const hubMat = mat('police-hub', 0xcfd8e3, 0.20, 0.85);
  const brakeMat = mat('police-brake', 0x6f7782, 0.45, 0.70);

  const body = new THREE.Group();
  body.name = 'police-body';

  // ---- 1. CHASSIS & FLOOR PAN ----
  // Lower chassis rail between axles (clear of wheel wells)
  addBox(body, 0.50, 0.014, 0.175, darkTrim, 0.0, 0.036, 0);
  // Rocker sills beneath doors (left & right)
  for (const s of [-1, 1]) {
    addBox(body, 0.222, 0.018, 0.022, darkTrim, -0.014, 0.038, s * 0.108);
  }
  // Cabin floor pan (spanned under front & rear seats)
  addBox(body, 0.232, 0.008, 0.206, interior, -0.016, 0.044, 0);

  // ---- 2. FRONT END (HOOD, FENDERS, GRILLE, HEADLIGHTS, PUSH BUMPER) ----
  // Front engine bay core (narrower at wheel wells so tyres have clean arches)
  addBox(body, 0.165, 0.056, 0.140, navyBody, 0.178, 0.072, 0);
  // Sloped contoured hood (extruded side profile)
  addExtrude(body, [
    [0.092, 0.114],
    [0.258, 0.100],
    [0.270, 0.088],
    [0.270, 0.068],
    [0.092, 0.068],
  ], 0.224, navyBody, 0, 0, 0);
  // Subtle hood power-bulge ridge
  addBox(body, 0.145, 0.006, 0.118, navyBody, 0.175, 0.109, 0, 0, 0, -0.08);
  // Front fender flares over front wheels (x = 0.168)
  for (const s of [-1, 1]) {
    // Upper fender crest above front wheel
    addBox(body, 0.096, 0.026, 0.046, navyBody, 0.168, 0.096, s * 0.096);
    // Fender forward of wheel
    addBox(body, 0.048, 0.064, 0.044, navyBody, 0.244, 0.068, s * 0.094);
    // Fender behind front wheel (joining A-pillar door jamb)
    addBox(body, 0.032, 0.068, 0.044, navyBody, 0.104, 0.072, s * 0.094);
    // Wheel arch lip trim
    addBox(body, 0.088, 0.007, 0.010, darkTrim, 0.168, 0.086, s * 0.118);
  }
  // Front bumper & lower air dam
  addBox(body, 0.026, 0.034, 0.228, navyBody, 0.264, 0.052, 0);
  addBox(body, 0.016, 0.014, 0.186, darkTrim, 0.270, 0.038, 0);
  // Front grille + chrome surround
  addBox(body, 0.008, 0.030, 0.116, chrome, 0.272, 0.078, 0);
  addBox(body, 0.010, 0.024, 0.108, darkTrim, 0.274, 0.078, 0);
  // Grille horizontal slats
  for (const gy of [0.071, 0.078, 0.085]) {
    addBox(body, 0.004, 0.0025, 0.104, chrome, 0.278, gy, 0);
  }
  // Front badge on grille
  addBox(body, 0.005, 0.010, 0.012, goldBadge, 0.279, 0.078, 0);
  // Headlights & amber corners
  for (const s of [-1, 1]) {
    addBox(body, 0.014, 0.020, 0.040, headlight, 0.268, 0.082, s * 0.084);
    addBox(body, 0.014, 0.010, 0.012, amber, 0.265, 0.080, s * 0.108);
    // Fog lamps in lower bumper
    addBox(body, 0.008, 0.010, 0.022, headlight, 0.275, 0.048, s * 0.082);
  }

  // Heavy-duty Police Push Bumper (Bull Bar) at x = 0.280
  for (const s of [-1, 1]) {
    // Vertical steel uprights
    addBox(body, 0.012, 0.064, 0.009, darkTrim, 0.278, 0.068, s * 0.048);
    // Rubberized push face pads
    addBox(body, 0.005, 0.056, 0.010, tyreMat, 0.285, 0.068, s * 0.048);
    // Wrap-around headlight guard wings
    addBox(body, 0.008, 0.006, 0.042, darkTrim, 0.276, 0.094, s * 0.072);
    addBox(body, 0.008, 0.006, 0.042, darkTrim, 0.276, 0.062, s * 0.072);
    addBox(body, 0.008, 0.036, 0.006, darkTrim, 0.276, 0.078, s * 0.093);
  }
  // Upper & lower crossbars
  addBox(body, 0.009, 0.008, 0.104, darkTrim, 0.279, 0.094, 0);
  addBox(body, 0.009, 0.008, 0.104, darkTrim, 0.279, 0.052, 0);
  // Red & Blue Grille Strobe LEDs mounted on push bumper crossbar
  addBox(body, 0.007, 0.008, 0.022, flasherRed, 0.283, 0.094, -0.022);
  addBox(body, 0.007, 0.008, 0.022, flasherBlue, 0.283, 0.094, 0.022);

  // ---- 3. REAR QUARTER PANELS, TRUNK & TAILLIGHTS ----
  // Rear wheel arch core
  addBox(body, 0.148, 0.066, 0.140, navyBody, -0.194, 0.080, 0);
  // Stepped trunk deck (extruded profile)
  addExtrude(body, [
    [-0.268, 0.062],
    [-0.120, 0.062],
    [-0.120, 0.124],
    [-0.172, 0.124],
    [-0.262, 0.114],
    [-0.268, 0.102],
  ], 0.224, navyBody, 0, 0, 0);
  // Rear fenders over rear wheels (x = -0.164)
  for (const s of [-1, 1]) {
    addBox(body, 0.096, 0.032, 0.046, navyBody, -0.164, 0.102, s * 0.096);
    addBox(body, 0.056, 0.068, 0.044, navyBody, -0.240, 0.074, s * 0.094);
    addBox(body, 0.016, 0.070, 0.044, navyBody, -0.122, 0.076, s * 0.094);
    addBox(body, 0.088, 0.007, 0.010, darkTrim, -0.164, 0.086, s * 0.118);
  }
  // Rear trunk lip spoiler
  addBox(body, 0.016, 0.006, 0.204, darkTrim, -0.262, 0.120, 0);
  // Rear bumper & diffuser
  addBox(body, 0.022, 0.032, 0.228, navyBody, -0.268, 0.052, 0);
  addBox(body, 0.014, 0.014, 0.186, darkTrim, -0.274, 0.039, 0);
  // Dual chrome exhaust tips
  for (const s of [-1, 1]) {
    addCyl(body, 0.0065, 0.0065, 0.018, 10, chrome, -0.278, 0.038, s * 0.068, 0, 0, Math.PI / 2);
  }
  // Wrap-around LED taillights & license plate
  for (const s of [-1, 1]) {
    addBox(body, 0.012, 0.020, 0.046, taillight, -0.268, 0.096, s * 0.082);
    addBox(body, 0.008, 0.008, 0.018, amber, -0.270, 0.090, s * 0.068);
  }
  // Rear white license plate & gold trunk emblem
  addBox(body, 0.005, 0.016, 0.036, whitePaint, -0.271, 0.074, 0);
  addBox(body, 0.005, 0.010, 0.012, goldBadge, -0.270, 0.098, 0);
  // Rear blue/gold accent stripe across trunk sides
  for (const s of [-1, 1]) {
    addBox(body, 0.140, 0.012, 0.003, blueStripe, -0.192, 0.094, s * 0.114);
    addBox(body, 0.140, 0.004, 0.003, goldBadge, -0.192, 0.102, s * 0.114);
  }

  // ---- 4. HOLLOW CABIN INTERIOR (FRONT CAB + SECURITY CAGE + PRISONER BACKSEAT) ----
  // Dashboard & instrument binnacle
  addBox(body, 0.034, 0.038, 0.196, interior, 0.082, 0.096, 0);
  // Steering wheel (driver left, z = -0.056)
  addCyl(body, 0.015, 0.015, 0.004, 12, darkTrim, 0.058, 0.106, -0.056, 0, 0, Math.PI / 2 - 0.35);
  // Center console + Police MDT laptop screen
  addBox(body, 0.088, 0.028, 0.036, interior, 0.034, 0.062, 0);
  addBox(body, 0.005, 0.020, 0.026, darkTrim, 0.062, 0.102, 0.004, 0, 0.25, -0.2);
  addBox(body, 0.003, 0.016, 0.022, mdtScreen, 0.060, 0.102, 0.004, 0, 0.25, -0.2);

  // Two Front Bucket Seats
  for (const s of [-1, 1]) {
    // Cushion
    addBox(body, 0.054, 0.018, 0.056, seatVinyl, 0.026, 0.058, s * 0.056);
    // Backrest
    addBox(body, 0.016, 0.066, 0.054, seatVinyl, -0.002, 0.094, s * 0.056, 0, 0, 0.14);
    // Headrest
    addBox(body, 0.012, 0.020, 0.028, seatVinyl, -0.008, 0.136, s * 0.056);
  }

  // PRISONER SECURITY PARTITION / CAGE (at x = -0.020, dividing front cab from rear prisoner compartment)
  // Solid lower steel bulkhead
  addBox(body, 0.008, 0.064, 0.198, cageSteel, -0.020, 0.078, 0);
  // Upper steel perimeter frame
  addBox(body, 0.007, 0.007, 0.196, cageSteel, -0.020, 0.174, 0);
  addBox(body, 0.007, 0.007, 0.196, cageSteel, -0.020, 0.112, 0);
  // Vertical prison cage bars (clearly visible when rear door opens!)
  for (const bz of [-0.076, -0.046, -0.016, 0.016, 0.046, 0.076]) {
    addBox(body, 0.005, 0.064, 0.005, cageSteel, -0.020, 0.143, bz);
  }

  // REAR PRISONER BENCH SEAT (inside hollow rear compartment x = -0.120..-0.022)
  // Molded bench cushion
  addBox(body, 0.066, 0.022, 0.184, seatVinyl, -0.076, 0.058, 0);
  // Contoured bench backrest
  addBox(body, 0.018, 0.068, 0.184, seatVinyl, -0.110, 0.096, 0, 0, 0, 0.18);
  // Rear parcel shelf behind seat
  addBox(body, 0.042, 0.010, 0.188, interior, -0.136, 0.122, 0);

  // ---- 5. ROOF, PILLARS, WINDSHIELDS & SPOTLIGHTS ----
  // White roof panel + dark interior headliner
  addBox(body, 0.184, 0.010, 0.198, whitePaint, -0.028, 0.184, 0);
  addBox(body, 0.176, 0.004, 0.186, interior, -0.028, 0.178, 0);
  // Roof side rails (navy-black trim)
  for (const s of [-1, 1]) {
    addBox(body, 0.184, 0.007, 0.010, darkTrim, -0.028, 0.185, s * 0.098);
  }
  // Shark-fin radio antenna
  addBox(body, 0.022, 0.014, 0.006, darkTrim, -0.100, 0.194, 0, 0, 0, 0.35);

  // Pillars (left & right)
  for (const s of [-1, 1]) {
    // A-pillar (sloped from x=0.098,y=0.114 to x=0.062,y=0.184)
    addBox(body, 0.011, 0.082, 0.011, darkTrim, 0.080, 0.149, s * 0.101, 0, 0, 0.48);
    // B-pillar (vertical hinge post between front & rear doors at x = -0.018)
    addBox(body, 0.012, 0.138, 0.014, darkTrim, -0.018, 0.114, s * 0.106);
    // C-pillar (sloped from x=-0.116,y=0.184 to x=-0.168,y=0.122)
    addBox(body, 0.016, 0.072, 0.014, navyBody, -0.142, 0.150, s * 0.102, 0, 0, -0.68);
    // Police A-pillar spotlights!
    addCyl(body, 0.0085, 0.0075, 0.014, 10, chrome, 0.092, 0.128, s * 0.116, 0, 0, Math.PI / 2);
    addCyl(body, 0.007, 0.007, 0.003, 10, headlight, 0.099, 0.128, s * 0.116, 0, 0, Math.PI / 2);
    addBox(body, 0.005, 0.005, 0.018, darkTrim, 0.089, 0.126, s * 0.108);
  }

  // Front windshield (sloped glass)
  addBox(body, 0.005, 0.080, 0.194, glass, 0.081, 0.148, 0, 0, 0, 0.48);
  // Windshield wipers
  addBox(body, 0.003, 0.003, 0.068, darkTrim, 0.100, 0.117, -0.036, 0, 0.12, 0);
  addBox(body, 0.003, 0.003, 0.064, darkTrim, 0.100, 0.117, 0.040, 0, 0.12, 0);
  // Rear windshield (sloped glass)
  addBox(body, 0.005, 0.072, 0.192, glass, -0.142, 0.150, 0, 0, 0, -0.68);

  // ---- 6. ROOF AERODYNAMIC LED LIGHTBAR ----
  const lbX = -0.012;
  const lbY = 0.198;
  // Mounting feet
  for (const s of [-1, 1]) {
    addBox(body, 0.022, 0.008, 0.012, darkTrim, lbX, 0.190, s * 0.068);
  }
  // Base plate
  addBox(body, 0.034, 0.005, 0.168, darkTrim, lbX, 0.194, 0);
  // Center black control pod & white takedown LEDs
  addBox(body, 0.032, 0.014, 0.034, darkTrim, lbX, lbY + 0.002, 0);
  addBox(body, 0.004, 0.009, 0.024, takedown, lbX + 0.016, lbY + 0.002, 0);
  // Left (Red) & Right (Blue) internal LED banks
  addBox(body, 0.022, 0.011, 0.056, flasherRed, lbX, lbY + 0.002, -0.048);
  addBox(body, 0.022, 0.011, 0.056, flasherBlue, lbX, lbY + 0.002, 0.048);
  // Semi-transparent polycarbonate outer lightbar lens housings (2nd glass material)
  for (const s of [-1, 1]) {
    addBox(body, 0.034, 0.015, 0.064, lightbarLens, lbX, lbY + 0.002, s * 0.050);
  }

  mergeGroupByMaterial(body);
  root.add(body);

  // ---- 7. ARTICULATED FRONT DOORS (hinged at A-pillar x = +0.092) ----
  for (const side of [-1, 1]) {
    const door = new THREE.Group();
    door.name = side < 0 ? 'front-door-left' : 'front-door-right';
    const hingeX = 0.092;
    const hingeY = 0.046;
    const hingeZ = side * 0.112;
    door.position.set(hingeX, hingeY, hingeZ);

    const doorLen = 0.104; // covers x = -0.012 to +0.092
    const cx = -doorLen / 2;
    const outZ = side * 0.003;
    const inZ = -side * 0.004;

    // White interceptor door skin
    addBox(door, doorLen, 0.072, 0.009, whitePaint, cx, 0.038, 0);
    // Interior dark door card
    addBox(door, doorLen - 0.008, 0.062, 0.004, interior, cx, 0.038, inZ);
    // Blue & gold police livery stripes on outer door
    addBox(door, doorLen - 0.002, 0.012, 0.003, blueStripe, cx, 0.048, outZ + side * 0.002);
    addBox(door, doorLen - 0.002, 0.004, 0.003, goldBadge, cx, 0.056, outZ + side * 0.002);
    // Gold police shield badge in center of front door
    addBox(door, 0.018, 0.020, 0.003, goldBadge, cx + 0.004, 0.040, outZ + side * 0.003);
    addBox(door, 0.012, 0.012, 0.003, navyBody, cx + 0.004, 0.040, outZ + side * 0.004);
    // Black door handle
    addBox(door, 0.016, 0.005, 0.006, darkTrim, -doorLen + 0.020, 0.058, outZ + side * 0.003);
    // Side wing mirror
    addBox(door, 0.012, 0.014, 0.022, darkTrim, -0.012, 0.076, side * 0.014);
    // Upper window frame & tinted glass
    addBox(door, doorLen - 0.022, 0.006, 0.006, darkTrim, cx - 0.010, 0.132, -side * 0.007);
    addBox(door, 0.006, 0.060, 0.006, darkTrim, -doorLen + 0.004, 0.102, -side * 0.004);
    addBox(door, doorLen - 0.018, 0.056, 0.004, glass, cx - 0.008, 0.101, -side * 0.004);

    mergeGroupByMaterial(door);
    root.add(door);
  }

  // ---- 8. ARTICULATED REAR PASSENGER DOORS (hinged at B-pillar x = -0.022) ----
  for (const side of [-1, 1]) {
    const door = new THREE.Group();
    door.name = side < 0 ? 'rear-door-left' : 'rear-door-right';
    const hingeX = -0.022;
    const hingeY = 0.046;
    const hingeZ = side * 0.112;
    door.position.set(hingeX, hingeY, hingeZ);

    const doorLen = 0.096; // covers x = -0.118 to -0.022
    const cx = -doorLen / 2;
    const outZ = side * 0.003;
    const inZ = -side * 0.004;

    // White rear passenger door skin
    addBox(door, doorLen, 0.072, 0.009, whitePaint, cx, 0.038, 0);
    // Interior door trim
    addBox(door, doorLen - 0.008, 0.062, 0.004, interior, cx, 0.038, inZ);
    // Matching blue & gold police stripes
    addBox(door, doorLen - 0.002, 0.012, 0.003, blueStripe, cx, 0.048, outZ + side * 0.002);
    addBox(door, doorLen - 0.002, 0.004, 0.003, goldBadge, cx, 0.056, outZ + side * 0.002);
    // Black door handle
    addBox(door, 0.016, 0.005, 0.006, darkTrim, -doorLen + 0.020, 0.058, outZ + side * 0.003);
    // Upper rear window frame & tinted glass
    addBox(door, doorLen - 0.008, 0.006, 0.006, darkTrim, cx, 0.132, -side * 0.007);
    addBox(door, 0.006, 0.060, 0.006, darkTrim, -0.004, 0.102, -side * 0.004);
    addBox(door, 0.006, 0.060, 0.006, darkTrim, -doorLen + 0.004, 0.102, -side * 0.004);
    addBox(door, doorLen - 0.012, 0.056, 0.004, glass, cx, 0.101, -side * 0.004);

    mergeGroupByMaterial(door);
    root.add(door);
  }

  // ---- 9. FOUR RIGGED INTERCEPTOR WHEELS ----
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

  // Bulging sack lower body (grounded at y = 0)
  const sackGeo = new THREE.SphereGeometry(0.022, 14, 12);
  sackGeo.scale(1.12, 0.92, 0.95);
  const sack = new THREE.Mesh(sackGeo, canvasMat);
  sack.position.set(0, 0.020, 0);
  root.add(sack);

  // Cinched neck & rope tie
  addCyl(root, 0.009, 0.014, 0.010, 10, canvasMat, 0, 0.039, 0);
  addCyl(root, 0.011, 0.011, 0.004, 10, ropeMat, 0, 0.041, 0);
  // Flared sack top ruffle
  addCyl(root, 0.016, 0.009, 0.011, 10, canvasMat, 0, 0.048, 0);

  // Green cash bundles & gold coins peeking out the top!
  addBox(root, 0.014, 0.008, 0.007, cashMat, 0.004, 0.053, 0.002, 0.2, 0.4, -0.25);
  addBox(root, 0.013, 0.007, 0.007, cashMat, -0.005, 0.052, -0.003, -0.15, -0.5, 0.2);
  addCyl(root, 0.005, 0.005, 0.003, 10, goldMat, 0.001, 0.055, -0.002, 0.3, 0, 0.2);
  addCyl(root, 0.004, 0.004, 0.003, 10, goldMat, -0.006, 0.054, 0.004, -0.2, 0, -0.3);

  // Stylized dark emblem patch on both sides of the sack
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
