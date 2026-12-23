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

const OUT_DIR = path.resolve('client/public/models/ambulance');

function mat(name, color, roughness = 0.5, metalness = 0.15, extra = {}) {
  return new THREE.MeshStandardMaterial({ name, color, roughness, metalness, ...extra });
}

function addBox(parent, w, h, d, material, x, y, z, name = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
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
    // Ensure consistent attributes (position, normal, uv) and non-indexed/indexed consistency
    const nonIndexed = g.index ? g.toNonIndexed() : g;
    if (!nonIndexed.getAttribute('normal')) nonIndexed.computeVertexNormals();
    if (!nonIndexed.getAttribute('uv')) {
      const count = nonIndexed.getAttribute('position').count;
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip extra attributes if any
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

function buildWheel(tyreMat, rimMat, hubMat, brakeMat, x, y, z, radius, width, side) {
  const group = new THREE.Group();
  group.name = `wheel-${x > 0 ? 'front' : 'rear'}-${side > 0 ? 'right' : 'left'}`;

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
  const tyreGeo = new THREE.LatheGeometry(profile, 24);
  tyreGeo.rotateX(Math.PI / 2);
  const tyre = new THREE.Mesh(tyreGeo, tyreMat);
  tyre.position.set(x, y, z);
  group.add(tyre);

  const rimGeo = new THREE.CylinderGeometry(rInner * 1.03, rInner * 1.03, width * 0.76, 18);
  rimGeo.rotateX(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.position.set(x, y, z);
  group.add(rim);

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(rInner * 0.88, rInner * 0.2, width * 0.14), rimMat);
    spoke.position.set(x + Math.cos(a) * rInner * 0.44, y + Math.sin(a) * rInner * 0.44, z + side * hw * 0.62);
    spoke.rotation.z = a;
    group.add(spoke);
  }

  const hubGeo = new THREE.CylinderGeometry(rInner * 0.3, rInner * 0.34, width * 0.24, 12);
  hubGeo.rotateX(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, hubMat);
  hub.position.set(x, y, z + side * hw * 0.68);
  group.add(hub);

  const discGeo = new THREE.CylinderGeometry(rInner * 0.78, rInner * 0.78, width * 0.12, 16);
  discGeo.rotateX(Math.PI / 2);
  const disc = new THREE.Mesh(discGeo, brakeMat);
  disc.position.set(x, y, z - side * hw * 0.35);
  group.add(disc);

  return group;
}

function addMedicalCross(parent, redMat, whiteMat, x, y, z, size, thickness, axis) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const arm = size;
  const bar = size * 0.34;
  if (axis === 'z') {
    const bg = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.66, size * 0.66, thickness * 0.6, 20), whiteMat);
    bg.rotation.x = Math.PI / 2;
    g.add(bg);
    addBox(g, arm, bar, thickness, redMat, 0, 0, 0);
    addBox(g, bar, arm, thickness, redMat, 0, 0, 0);
  } else if (axis === 'y') {
    addBox(g, arm, thickness, bar, redMat, 0, 0, 0);
    addBox(g, bar, thickness, arm, redMat, 0, 0, 0);
  } else {
    addBox(g, thickness, arm, bar, redMat, 0, 0, 0);
    addBox(g, thickness, bar, arm, redMat, 0, 0, 0);
  }
  parent.add(g);
}

function buildAmbulance() {
  const root = new THREE.Group();
  root.name = 'ambulance';

  const body = new THREE.Group();
  body.name = 'ambulance-static-body';

  // Materials
  const whitePaint = mat('ambulance-body', 0xf4f6f9, 0.32, 0.14);
  const redStripe = mat('ambulance-red', 0xcf1f24, 0.36, 0.12);
  const goldAccent = mat('ambulance-gold', 0xf5a623, 0.35, 0.25);
  const darkTrim = mat('ambulance-trim', 0x20252b, 0.72, 0.15);
  const chassisMat = mat('ambulance-chassis', 0x1a1e23, 0.85, 0.2);
  const chrome = mat('ambulance-chrome', 0xdce2e8, 0.2, 0.88);
  const glass = mat('ambulance-glass', 0x1c2d3d, 0.08, 0.65);
  const headlightMat = mat('ambulance-headlight', 0xfffde7, 0.12, 0.1, { emissive: 0xfff8c4, emissiveIntensity: 0.45 });
  const amberLightMat = mat('ambulance-amber', 0xff9800, 0.2, 0.1, { emissive: 0xff8f00, emissiveIntensity: 0.35 });
  const taillightMat = mat('ambulance-taillight', 0xb71c1c, 0.2, 0.1, { emissive: 0xd50000, emissiveIntensity: 0.4 });
  const reverseLightMat = mat('ambulance-reverse', 0xeceff1, 0.2, 0.1);
  const flasherRed = mat('ambulance-flasher-red', 0xff1744, 0.18, 0.1, { emissive: 0xff1744, emissiveIntensity: 0.25 });
  const flasherWhite = mat('ambulance-flasher-white', 0xf8fbff, 0.18, 0.1, { emissive: 0xffffff, emissiveIntensity: 0.2 });
  const lightbarHousing = mat('ambulance-lightbar-housing', 0x263238, 0.4, 0.5);

  const bayFloorMat = mat('ambulance-bay-floor', 0x69737d, 0.78, 0.12);
  const bayWallMat = mat('ambulance-bay-wall', 0xe6ebef, 0.62, 0.05);
  const benchMat = mat('ambulance-bench', 0x3b5978, 0.75, 0.05);
  const cabinetMat = mat('ambulance-cabinet', 0xd2dae0, 0.48, 0.1);
  const monitorScreen = mat('ambulance-monitor', 0x0f2d2e, 0.2, 0.1, { emissive: 0x26c6da, emissiveIntensity: 0.7 });
  const oxygenGreen = mat('ambulance-oxygen', 0x2e7d32, 0.35, 0.4);
  const bayLightMat = mat('ambulance-bay-light', 0xfff8e1, 0.2, 0.05, { emissive: 0xfff3c4, emissiveIntensity: 0.85 });

  // Wheel materials (matched by VehicleWheels.ts)
  const tyreMat = mat('ambulance-tyre', 0x1b1d20, 0.88, 0.05);
  const rimMat = mat('ambulance-rim', 0xcfd6dd, 0.26, 0.82);
  const hubMat = mat('ambulance-rim-hub', 0x9aa4ae, 0.3, 0.78);
  const brakeMat = mat('ambulance-brake', 0x5c646c, 0.5, 0.7);

  // 1. Chassis & undercarriage
  addBox(body, 0.54, 0.022, 0.135, chassisMat, 0.0, 0.046, 0);
  addCyl(body, 0.011, 0.011, 0.21, 10, chassisMat, -0.155, 0.044, 0, Math.PI / 2, 0, 0);
  addCyl(body, 0.009, 0.009, 0.20, 10, chassisMat, 0.185, 0.044, 0, Math.PI / 2, 0, 0);
  addCyl(body, 0.006, 0.006, 0.10, 8, chrome, -0.22, 0.036, 0.085, 0, 0, Math.PI / 2);

  // 2. Contoured cab
  const cabProfile = new THREE.Shape();
  cabProfile.moveTo(0.068, 0.052);
  cabProfile.lineTo(0.288, 0.052);
  cabProfile.lineTo(0.295, 0.072);
  cabProfile.lineTo(0.292, 0.130);
  cabProfile.lineTo(0.238, 0.144);
  cabProfile.lineTo(0.194, 0.222);
  cabProfile.lineTo(0.175, 0.232);
  cabProfile.lineTo(0.068, 0.232);
  cabProfile.closePath();

  const cabExtrude = new THREE.ExtrudeGeometry(cabProfile, {
    depth: 0.218,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  cabExtrude.translate(0, 0, -0.109);
  body.add(new THREE.Mesh(cabExtrude, whitePaint));

  for (const side of [-1, 1]) {
    addBox(body, 0.20, 0.020, 0.004, redStripe, 0.175, 0.112, side * 0.117);
    addBox(body, 0.20, 0.004, 0.004, goldAccent, 0.175, 0.125, side * 0.117);
  }

  const wsGroup = new THREE.Group();
  wsGroup.position.set(0.220, 0.184, 0);
  wsGroup.rotation.z = 0.514;
  addBox(wsGroup, 0.008, 0.084, 0.196, darkTrim, -0.001, 0, 0);
  addBox(wsGroup, 0.009, 0.074, 0.184, glass, 0.001, 0, 0);
  body.add(wsGroup);

  for (const side of [-1, 1]) {
    const z = side * 0.116;
    addBox(body, 0.108, 0.068, 0.006, darkTrim, 0.145, 0.182, z);
    addBox(body, 0.098, 0.058, 0.007, glass, 0.145, 0.182, z + side * 0.001);
    addBox(body, 0.020, 0.007, 0.007, darkTrim, 0.115, 0.132, z + side * 0.003);
    addBox(body, 0.068, 0.008, 0.016, darkTrim, 0.104, 0.046, side * 0.116);
    addBox(body, 0.012, 0.005, 0.022, darkTrim, 0.205, 0.168, side * 0.124);
    addBox(body, 0.014, 0.032, 0.010, darkTrim, 0.206, 0.178, side * 0.136);
    addBox(body, 0.084, 0.008, 0.008, darkTrim, 0.185, 0.094, side * 0.116);
  }

  addBox(body, 0.012, 0.050, 0.145, darkTrim, 0.296, 0.098, 0);
  for (let i = -2; i <= 2; i++) {
    addBox(body, 0.014, 0.005, 0.134, chrome, 0.297, 0.098 + i * 0.009, 0);
  }
  addBox(body, 0.024, 0.024, 0.236, chrome, 0.296, 0.058, 0);
  addBox(body, 0.016, 0.014, 0.228, darkTrim, 0.293, 0.043, 0);
  for (const side of [-1, 1]) {
    addBox(body, 0.012, 0.024, 0.034, headlightMat, 0.295, 0.104, side * 0.088);
    addBox(body, 0.012, 0.014, 0.018, amberLightMat, 0.294, 0.084, side * 0.096);
    addBox(body, 0.010, 0.010, 0.022, side > 0 ? flasherRed : flasherWhite, 0.301, 0.108, side * 0.042);
  }

  // 3. Hollow patient module box
  const boxX0 = -0.285;
  const boxX1 = 0.075;
  const boxLen = boxX1 - boxX0;
  const boxXC = (boxX0 + boxX1) / 2;
  const boxY0 = 0.056;
  const boxY1 = 0.284;
  const boxH = boxY1 - boxY0;
  const boxYC = (boxY0 + boxY1) / 2;
  const boxHalfW = 0.128;
  const wallT = 0.014;

  addBox(body, boxLen, 0.012, boxHalfW * 2, bayFloorMat, boxXC, 0.058, 0);
  for (const side of [-1, 1]) {
    addBox(body, boxLen, boxH, wallT, whitePaint, boxXC, boxYC, side * (boxHalfW - wallT / 2));
    addBox(body, boxLen - 0.018, boxH - 0.02, 0.004, bayWallMat, boxXC + 0.004, boxYC, side * (boxHalfW - wallT - 0.002));
    addBox(body, boxLen + 0.002, 0.036, 0.004, redStripe, boxXC, 0.145, side * (boxHalfW + 0.001));
    addBox(body, boxLen + 0.002, 0.006, 0.004, goldAccent, boxXC, 0.166, side * (boxHalfW + 0.001));
    addBox(body, boxLen + 0.002, 0.005, 0.004, goldAccent, boxXC, 0.124, side * (boxHalfW + 0.001));
    addMedicalCross(body, redStripe, whitePaint, -0.09, 0.218, side * (boxHalfW + 0.002), 0.058, 0.004, 'z');
    for (const lx of [-0.24, -0.08, 0.04]) {
      addBox(body, 0.003, 0.085, 0.003, darkTrim, lx, 0.098, side * (boxHalfW + 0.001));
    }
    addBox(body, 0.014, 0.006, 0.005, chrome, -0.02, 0.105, side * (boxHalfW + 0.002));
    addBox(body, 0.014, 0.006, 0.005, chrome, -0.21, 0.105, side * (boxHalfW + 0.002));
    addBox(body, 0.088, 0.008, 0.006, darkTrim, -0.155, 0.094, side * (boxHalfW + 0.001));
    addBox(body, 0.028, 0.012, 0.006, flasherWhite, -0.01, 0.264, side * (boxHalfW + 0.002));
    addBox(body, 0.028, 0.012, 0.006, flasherWhite, -0.21, 0.264, side * (boxHalfW + 0.002));
    addBox(body, 0.020, 0.012, 0.006, flasherRed, -0.11, 0.264, side * (boxHalfW + 0.002));
    addCyl(body, 0.008, 0.008, boxLen, 8, whitePaint, boxXC, boxY1 - 0.003, side * (boxHalfW - 0.006), 0, 0, Math.PI / 2);
  }

  addBox(body, boxLen, 0.014, boxHalfW * 2 - 0.012, whitePaint, boxXC, boxY1 - 0.007, 0);
  addMedicalCross(body, redStripe, whitePaint, -0.105, boxY1 + 0.002, 0, 0.115, 0.004, 'y');

  addBox(body, wallT, boxH, boxHalfW * 2, whitePaint, boxX1 - wallT / 2, boxYC, 0);
  addBox(body, 0.016, 0.055, 0.088, glass, boxX1 - wallT / 2, 0.195, 0);
  addBox(body, 0.005, 0.032, boxHalfW * 2 - 0.016, redStripe, boxX1 + 0.001, 0.258, 0);
  for (const side of [-1, 1]) {
    addBox(body, 0.008, 0.016, 0.026, flasherRed, boxX1 + 0.002, 0.260, side * 0.088);
  }

  for (const side of [-1, 1]) {
    addBox(body, 0.014, boxH, 0.014, whitePaint, boxX0 + 0.007, boxYC, side * (boxHalfW - 0.007));
    addBox(body, 0.008, 0.056, 0.016, darkTrim, boxX0 - 0.002, 0.115, side * (boxHalfW - 0.009));
    addBox(body, 0.010, 0.020, 0.012, taillightMat, boxX0 - 0.003, 0.130, side * (boxHalfW - 0.009));
    addBox(body, 0.010, 0.014, 0.012, amberLightMat, boxX0 - 0.003, 0.111, side * (boxHalfW - 0.009));
    addBox(body, 0.010, 0.012, 0.012, reverseLightMat, boxX0 - 0.003, 0.096, side * (boxHalfW - 0.009));
    addBox(body, 0.008, 0.016, 0.022, flasherRed, boxX0 - 0.002, 0.264, side * 0.098);
  }
  addBox(body, 0.014, 0.022, boxHalfW * 2, whitePaint, boxX0 + 0.007, boxY1 - 0.011, 0);

  addBox(body, 0.026, 0.014, boxHalfW * 2 + 0.006, chrome, boxX0 - 0.013, 0.052, 0);
  addBox(body, 0.022, 0.004, boxHalfW * 1.6, darkTrim, boxX0 - 0.013, 0.060, 0);

  // 4. Interior patient bay details
  addBox(body, 0.30, 0.004, 0.036, chrome, -0.115, 0.066, 0);
  addBox(body, 0.024, 0.008, 0.048, darkTrim, 0.02, 0.068, 0);
  addBox(body, 0.28, 0.068, 0.034, cabinetMat, -0.10, 0.098, -0.094);
  addBox(body, 0.28, 0.042, 0.028, cabinetMat, -0.10, 0.242, -0.097);
  addBox(body, 0.042, 0.032, 0.014, darkTrim, -0.06, 0.158, -0.098);
  addBox(body, 0.036, 0.026, 0.015, monitorScreen, -0.06, 0.158, -0.096);
  addCyl(body, 0.011, 0.011, 0.072, 10, oxygenGreen, 0.02, 0.110, -0.092);
  addBox(body, 0.26, 0.046, 0.036, cabinetMat, -0.10, 0.087, 0.093);
  addBox(body, 0.26, 0.012, 0.038, benchMat, -0.10, 0.115, 0.092);
  addBox(body, 0.045, 0.024, 0.024, redStripe, -0.19, 0.132, 0.092);
  addBox(body, 0.24, 0.005, 0.026, bayLightMat, -0.105, boxY1 - 0.016, 0);

  // 6. Roof lightbars
  addBox(body, 0.034, 0.018, 0.21, lightbarHousing, 0.088, 0.293, 0);
  addBox(body, 0.036, 0.014, 0.064, flasherRed, 0.088, 0.295, -0.072);
  addBox(body, 0.036, 0.014, 0.064, flasherRed, 0.088, 0.295, 0.072);
  addBox(body, 0.036, 0.014, 0.068, flasherWhite, 0.088, 0.295, 0);

  addBox(body, 0.028, 0.016, 0.19, lightbarHousing, -0.264, 0.292, 0);
  addBox(body, 0.030, 0.012, 0.058, flasherRed, -0.264, 0.294, -0.064);
  addBox(body, 0.030, 0.012, 0.058, flasherRed, -0.264, 0.294, 0.064);
  addBox(body, 0.030, 0.012, 0.060, flasherWhite, -0.264, 0.294, 0);

  // 7. Wheels (added to static body so VehicleWheels.ts splits them cleanly by material!)
  const wheelR = 0.044;
  for (const side of [-1, 1]) {
    body.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, 0.185, wheelR, side * 0.106, wheelR, 0.032, side));
    body.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, -0.155, wheelR, side * 0.108, wheelR, 0.034, side));
  }

  mergeGroupByMaterial(body);
  for (const child of [...body.children]) root.add(child);

  // 5. Rigged rear double doors (kept as separate named pivot nodes, merged internally by material)
  const doorH = boxH - 0.024;
  const doorY = boxY0 + 0.008 + doorH / 2;
  const doorW = boxHalfW - 0.015;
  const doorT = 0.012;

  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.name = side < 0 ? 'rear-door-left' : 'rear-door-right';
    pivot.position.set(boxX0, 0, side * (boxHalfW - 0.013));
    const cz = -side * (doorW * 0.5);

    addBox(pivot, doorT, doorH, doorW - 0.002, whitePaint, 0, doorY, cz);
    addBox(pivot, 0.004, doorH - 0.012, doorW - 0.012, bayWallMat, 0.005, doorY, cz);
    addBox(pivot, 0.015, 0.056, doorW * 0.64, darkTrim, 0, doorY + 0.046, cz);
    addBox(pivot, 0.016, 0.048, doorW * 0.56, glass, 0, doorY + 0.046, cz);
    addBox(pivot, 0.004, 0.036, doorW - 0.004, redStripe, -0.006, 0.145, cz);
    addBox(pivot, 0.004, 0.006, doorW - 0.004, goldAccent, -0.006, 0.166, cz);
    addBox(pivot, 0.004, 0.018, doorW - 0.008, goldAccent, -0.006, 0.095, cz);
    addBox(pivot, 0.005, 0.018, doorW * 0.42, redStripe, -0.0065, 0.095, cz - side * 0.018);
    addBox(pivot, 0.008, 0.024, 0.008, chrome, -0.008, 0.145, -side * (doorW - 0.014));
    addBox(pivot, 0.010, 0.014, 0.008, darkTrim, -0.004, 0.225, -side * 0.004);
    addBox(pivot, 0.010, 0.014, 0.008, darkTrim, -0.004, 0.105, -side * 0.004);

    mergeGroupByMaterial(pivot);
    root.add(pivot);
  }

  return root;
}

function buildGurney() {
  const root = new THREE.Group();
  root.name = 'gurney';

  const alum = mat('gurney-aluminum', 0xd8dfe6, 0.26, 0.82);
  const darkMetal = mat('gurney-joint', 0x2c343c, 0.45, 0.6);
  const mattressMat = mat('gurney-mattress', 0xe65100, 0.72, 0.05);
  const pillowMat = mat('gurney-pillow', 0xf5f7fa, 0.82, 0.02);
  const strapMat = mat('gurney-strap', 0x1e242b, 0.8, 0.08);
  const buckleMat = mat('gurney-buckle', 0xcfd8dc, 0.25, 0.85);
  const casterTyre = mat('gurney-caster', 0x1a1d20, 0.85, 0.1);
  const safetyYellow = mat('gurney-accent', 0xffb300, 0.35, 0.2);

  // Dimensions in world units (matches HUMAN_HEIGHT = 0.142, ambulance bay floor y ~ 0.058)
  const deckY = 0.058;
  const len = 0.176;
  const wid = 0.058;

  const deck = new THREE.Group();
  deck.name = 'gurney-deck';
  deck.position.set(0, deckY, 0);

  for (const side of [-1, 1]) {
    addCyl(deck, 0.0026, 0.0026, len, 8, alum, 0, 0, side * (wid / 2), 0, 0, Math.PI / 2);
    addCyl(deck, 0.0020, 0.0020, len * 0.62, 8, alum, 0.004, 0.017, side * (wid / 2 + 0.002), 0, 0, Math.PI / 2);
    for (const rx of [-0.044, 0.0, 0.052]) {
      addCyl(deck, 0.0018, 0.0018, 0.018, 6, alum, rx, 0.0085, side * (wid / 2 + 0.002));
    }
    addCyl(deck, 0.0025, 0.0025, 0.024, 8, safetyYellow, 0.004, 0.017, side * (wid / 2 + 0.002), 0, 0, Math.PI / 2);
  }
  for (const ex of [-len / 2, len / 2]) {
    addCyl(deck, 0.0026, 0.0026, wid, 8, alum, ex, 0, 0, Math.PI / 2, 0, 0);
  }
  addCyl(deck, 0.0024, 0.0024, wid * 0.86, 8, safetyYellow, -len / 2 - 0.012, 0.014, 0, Math.PI / 2, 0, 0);
  for (const side of [-1, 1]) {
    addCyl(deck, 0.0022, 0.0022, 0.018, 6, alum, -len / 2 - 0.006, 0.007, side * (wid * 0.42), 0, 0, 0.65);
    addCyl(deck, 0.006, 0.006, 0.004, 12, casterTyre, len / 2 + 0.004, -0.002, side * 0.018, Math.PI / 2, 0, 0);
  }

  addBox(deck, len * 0.68, 0.012, wid * 0.90, mattressMat, -0.022, 0.008, 0);
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(len * 0.28, 0.012, wid * 0.88), mattressMat);
  backrest.position.set(0.056, 0.014, 0);
  backrest.rotation.z = 0.22;
  deck.add(backrest);
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.009, wid * 0.62), pillowMat);
  pillow.position.set(0.068, 0.024, 0);
  pillow.rotation.z = 0.22;
  deck.add(pillow);

  for (const sx of [-0.032, 0.018]) {
    addBox(deck, 0.008, 0.014, wid * 0.94, strapMat, sx, 0.009, 0);
    addBox(deck, 0.010, 0.003, 0.010, buckleMat, sx, 0.016, 0);
  }
  mergeGroupByMaterial(deck);
  root.add(deck);

  // Articulated front & rear legs grounded at exact y = 0
  const pivotY = deckY - 0.004; // 0.054
  const casterR = 0.0065;
  const wheelCenterY = casterR; // so bottom of caster touches y = 0 exactly
  const dy = wheelCenterY - pivotY; // -0.0475

  function buildLegAssembly(name, pivotX, tiltAngle) {
    const legGroup = new THREE.Group();
    legGroup.name = name;
    legGroup.position.set(pivotX, pivotY, 0);

    const endX = Math.tan(tiltAngle) * (-dy);
    const strutLen = Math.hypot(endX, dy);

    for (const side of [-1, 1]) {
      const z = side * (wid * 0.44);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.0023, 0.0023, strutLen, 8), alum);
      strut.position.set(endX * 0.5, dy * 0.5, z);
      strut.rotation.z = tiltAngle;
      legGroup.add(strut);
      addBox(legGroup, 0.008, 0.007, 0.007, darkMetal, 0, 0, z);
      addBox(legGroup, 0.007, 0.008, 0.006, darkMetal, endX, dy + 0.003, z);
      addCyl(legGroup, casterR, casterR, 0.0045, 12, casterTyre, endX, dy, z, Math.PI / 2, 0, 0);
    }
    addCyl(legGroup, 0.0021, 0.0021, wid * 0.88, 8, alum, endX, dy + 0.006, 0, Math.PI / 2, 0, 0);
    mergeGroupByMaterial(legGroup);
    return legGroup;
  }

  root.add(buildLegAssembly('gurney-legs-front', 0.046, 0.22));
  root.add(buildLegAssembly('gurney-legs-rear', -0.046, -0.22));

  const brace = new THREE.Group();
  brace.name = 'gurney-brace';
  brace.position.set(0, deckY * 0.46, 0);
  for (const side of [-1, 1]) {
    addCyl(brace, 0.0018, 0.0018, 0.105, 6, darkMetal, 0, 0, side * (wid * 0.42), 0, 0, Math.PI / 2);
  }
  mergeGroupByMaterial(brace);
  root.add(brace);

  return root;
}

async function exportGlb(object, filename) {
  object.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  const arrayBuffer = await new Promise((resolve, reject) => {
    exporter.parse(object, resolve, reject, { binary: true });
  });
  const outPath = path.join(OUT_DIR, filename);
  await fs.writeFile(outPath, Buffer.from(arrayBuffer));

  let tris = 0, meshes = 0;
  object.traverse(o => {
    if (o.isMesh) {
      meshes++;
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    }
  });
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  console.log(`Wrote ${outPath} (${arrayBuffer.byteLength} bytes, ${meshes} meshes, ${Math.round(tris)} tris)`);
  console.log(`  bounds: min=[${box.min.toArray().map(n => n.toFixed(4))}] max=[${box.max.toArray().map(n => n.toFixed(4))}] size=[${size.toArray().map(n => n.toFixed(4))}]`);
}

await fs.mkdir(OUT_DIR, { recursive: true });
await exportGlb(buildAmbulance(), 'ambulance.glb');
await exportGlb(buildGurney(), 'gurney.glb');
