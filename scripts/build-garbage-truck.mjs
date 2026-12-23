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

const OUT_DIR = path.resolve('client/public/models/garbage-truck');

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

function addTorus(parent, radius, tube, rSegs, tSegs, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, rSegs, tSegs), material);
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
  const rInner = radius * 0.56;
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

  // Heavy truck steel rim dish
  const rimBarrel = new THREE.Mesh(new THREE.CylinderGeometry(rInner * 1.03, rInner * 1.03, width * 0.74, 18), rimMat);
  rimBarrel.rotation.x = Math.PI / 2;
  group.add(rimBarrel);

  // Outer rim face & 6 spokes
  const faceZ = side * (hw * 0.42);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(rInner * 1.75, 0.0065, 0.0055), rimMat);
    spoke.position.set(0, 0, faceZ);
    spoke.rotation.z = a;
    group.add(spoke);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.25, radius * 0.25, width * 0.86, 12), hubMat);
  hub.rotation.x = Math.PI / 2;
  group.add(hub);

  const brake = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.44, radius * 0.44, width * 0.24, 14), brakeMat);
  brake.rotation.x = Math.PI / 2;
  brake.position.z = -side * hw * 0.28;
  group.add(brake);

  group.position.set(x, y, z);
  mergeGroupByMaterial(group);
  return group;
}

function buildGarbageTruck() {
  const root = new THREE.Group();
  root.name = 'garbage-truck';

  // Materials
  const cabWhite = mat('garbage-cab-white', 0xf0f2f4, 0.34, 0.14);
  const bodyGreen = mat('garbage-green', 0x266a32, 0.42, 0.18);
  const darkGreen = mat('garbage-dark-green', 0x1b4d24, 0.50, 0.16);
  const safetyYellow = mat('garbage-safety-yellow', 0xfbc02d, 0.38, 0.12);
  const darkSteel = mat('garbage-dark-steel', 0x2b343b, 0.52, 0.45);
  const chassisMat = mat('garbage-chassis', 0x1e2429, 0.68, 0.38);
  const hopperInterior = mat('garbage-hopper-interior', 0x1b2024, 0.78, 0.25);
  const bladeSteel = mat('garbage-blade-steel', 0x6c7e8c, 0.40, 0.58);
  const chrome = mat('garbage-chrome', 0xd8dee4, 0.20, 0.85);
  const brass = mat('garbage-brass', 0xc89d3c, 0.32, 0.78);
  const hoseBlack = mat('garbage-hose-black', 0x1d2226, 0.72, 0.10);
  const glass = mat('garbage-glass', 0x192c3c, 0.12, 0.68);
  const grilleMat = mat('garbage-grille', 0x1a2026, 0.58, 0.36);
  const headlight = mat('garbage-headlight', 0xfffde7, 0.15, 0.2, { emissive: 0xfff59d, emissiveIntensity: 0.45 });
  const taillight = mat('garbage-taillight', 0xc62828, 0.22, 0.2, { emissive: 0xb71c1c, emissiveIntensity: 0.45 });
  const reverseLight = mat('garbage-reverse-light', 0xeceff1, 0.20, 0.15);
  const amberLens = mat('garbage-amber-lens', 0xff9800, 0.22, 0.2, { emissive: 0xf57c00, emissiveIntensity: 0.35 });
  const flasherAmber = mat('garbage-flasher-amber', 0xffab00, 0.16, 0.22, { emissive: 0xff8f00, emissiveIntensity: 0.55 });

  // Wheel materials (matched by VehicleWheels.ts 'garbage' layout)
  const tyreMat = mat('garbage-tyre', 0x1a1e22, 0.86, 0.05);
  const rimMat = mat('garbage-rim', 0xc4cdd4, 0.30, 0.72);
  const hubMat = mat('garbage-hub', 0x3b444c, 0.46, 0.55);
  const brakeMat = mat('garbage-brake', 0x4e5861, 0.56, 0.50);

  const staticBody = new THREE.Group();
  staticBody.name = 'garbage-truck-body';

  // === 1. CHASSIS & UNDERBODY ===
  for (const side of [-1, 1]) {
    addBox(staticBody, 0.56, 0.022, 0.018, chassisMat, -0.02, 0.060, side * 0.066);
  }
  addBox(staticBody, 0.50, 0.014, 0.15, chassisMat, -0.02, 0.056, 0);
  // Front & tandem axle housings
  addCyl(staticBody, 0.011, 0.011, 0.22, 10, chassisMat, 0.205, 0.048, 0, Math.PI / 2, 0, 0);
  addCyl(staticBody, 0.013, 0.013, 0.22, 10, chassisMat, -0.105, 0.048, 0, Math.PI / 2, 0, 0);
  addCyl(staticBody, 0.013, 0.013, 0.22, 10, chassisMat, -0.210, 0.048, 0, Math.PI / 2, 0, 0);
  // Fuel tank (left) & hydraulic reservoir (right) between front and rear axles
  addBox(staticBody, 0.11, 0.036, 0.034, darkSteel, 0.035, 0.066, -0.112);
  addBox(staticBody, 0.10, 0.036, 0.034, darkSteel, 0.035, 0.066, 0.112);
  // Tandem wheel arch mudguards & mudflaps
  for (const side of [-1, 1]) {
    addBox(staticBody, 0.215, 0.010, 0.042, darkSteel, -0.157, 0.106, side * 0.122);
    addBox(staticBody, 0.012, 0.046, 0.042, darkSteel, -0.264, 0.078, side * 0.122);
    addBox(staticBody, 0.012, 0.042, 0.042, darkSteel, -0.050, 0.080, side * 0.122);
    // Front fender lip
    addBox(staticBody, 0.105, 0.010, 0.038, darkSteel, 0.205, 0.104, side * 0.122);
  }

  // === 2. CAB-OVER SANITATION CAB (x = +0.105 .. +0.292) ===
  // Lower cab body
  addBox(staticBody, 0.184, 0.098, 0.254, cabWhite, 0.198, 0.116, 0);
  // Upper cab greenhouse core
  addBox(staticBody, 0.168, 0.084, 0.244, cabWhite, 0.190, 0.204, 0);
  // Sloped windshield brow & roof fairing
  addBox(staticBody, 0.152, 0.016, 0.232, cabWhite, 0.186, 0.252, 0);
  addBox(staticBody, 0.022, 0.088, 0.242, cabWhite, 0.274, 0.200, 0, 0, 0, 0.14);
  // Green & yellow livery accent bands on cab lower sides and front
  addBox(staticBody, 0.186, 0.024, 0.257, bodyGreen, 0.198, 0.082, 0);
  addBox(staticBody, 0.187, 0.012, 0.258, safetyYellow, 0.198, 0.098, 0);

  // Wraparound windshield + side windows + rear cab window
  addBox(staticBody, 0.010, 0.068, 0.218, glass, 0.281, 0.202, 0, 0, 0, 0.14);
  for (const side of [-1, 1]) {
    // Side door window
    addBox(staticBody, 0.112, 0.062, 0.008, glass, 0.196, 0.204, side * 0.121);
    // Corner quarter glass
    addBox(staticBody, 0.020, 0.060, 0.008, glass, 0.264, 0.204, side * 0.121);
    // A-pillar & B-pillar trim
    addBox(staticBody, 0.010, 0.070, 0.012, darkSteel, 0.254, 0.204, side * 0.122);
    addBox(staticBody, 0.010, 0.070, 0.012, darkSteel, 0.136, 0.204, side * 0.122);
    // Door handle & cab step bar
    addBox(staticBody, 0.018, 0.006, 0.006, darkSteel, 0.165, 0.150, side * 0.129);
    addBox(staticBody, 0.044, 0.008, 0.018, darkSteel, 0.130, 0.062, side * 0.131);
    addCyl(staticBody, 0.003, 0.003, 0.065, 6, darkSteel, 0.144, 0.155, side * 0.130);
    // Side mirrors on twin arms
    addBox(staticBody, 0.010, 0.044, 0.014, darkSteel, 0.268, 0.198, side * 0.146);
    addBox(staticBody, 0.006, 0.038, 0.010, chrome, 0.264, 0.198, side * 0.146);
    addCyl(staticBody, 0.0022, 0.0022, 0.026, 6, darkSteel, 0.266, 0.218, side * 0.133, Math.PI / 2, 0, 0);
    addCyl(staticBody, 0.0022, 0.0022, 0.026, 6, darkSteel, 0.266, 0.178, side * 0.133, Math.PI / 2, 0, 0);
  }
  // Windshield wipers
  for (const wz of [-0.045, 0.045]) {
    addBox(staticBody, 0.004, 0.034, 0.004, darkSteel, 0.288, 0.178, wz, 0.55, 0, 0.14);
  }

  // Front grille, bumper, headlights & turn signals
  addBox(staticBody, 0.012, 0.052, 0.184, grilleMat, 0.289, 0.126, 0);
  for (let i = 0; i < 4; i++) {
    addBox(staticBody, 0.006, 0.0045, 0.176, darkSteel, 0.294, 0.108 + i * 0.012, 0);
  }
  addBox(staticBody, 0.007, 0.008, 0.056, chrome, 0.295, 0.138, 0);
  // Heavy front steel bumper
  addBox(staticBody, 0.026, 0.030, 0.268, darkSteel, 0.289, 0.068, 0);
  addBox(staticBody, 0.006, 0.012, 0.120, safetyYellow, 0.301, 0.068, 0);
  for (const side of [-1, 1]) {
    // Headlights
    addBox(staticBody, 0.008, 0.018, 0.034, headlight, 0.291, 0.098, side * 0.098);
    // Amber corner turn signals
    addBox(staticBody, 0.012, 0.018, 0.012, amberLens, 0.288, 0.098, side * 0.124);
    // Tow hooks
    addBox(staticBody, 0.012, 0.008, 0.008, chrome, 0.303, 0.062, side * 0.075);
  }

  // Roof amber warning lightbar (wired to flashers)
  addBox(staticBody, 0.032, 0.010, 0.188, darkSteel, 0.205, 0.264, 0);
  for (const side of [-1, 1]) {
    addBox(staticBody, 0.028, 0.022, 0.044, flasherAmber, 0.205, 0.278, side * 0.068);
  }
  addCyl(staticBody, 0.013, 0.015, 0.024, 12, flasherAmber, 0.205, 0.279, 0);

  // Vertical chrome exhaust stack behind cab (right side) & air intake (left side)
  addCyl(staticBody, 0.009, 0.009, 0.185, 10, chrome, 0.098, 0.172, 0.116);
  addCyl(staticBody, 0.012, 0.012, 0.085, 10, darkSteel, 0.098, 0.145, 0.116);
  addCyl(staticBody, 0.011, 0.011, 0.130, 10, darkSteel, 0.098, 0.160, -0.116);

  // === 3. RIBBED FOREST-GREEN COMPACTOR BODY (x = -0.244 .. +0.088) ===
  const bodyLen = 0.332;
  const bodyX = -0.078;
  // Main compactor drum box
  addBox(staticBody, bodyLen, 0.188, 0.268, bodyGreen, bodyX, 0.172, 0);
  // Chamfered roof crown
  addBox(staticBody, bodyLen - 0.014, 0.020, 0.236, bodyGreen, bodyX, 0.272, 0);
  addBox(staticBody, 0.075, 0.012, 0.110, darkGreen, -0.04, 0.284, 0);
  // Lower dark steel skirt
  addBox(staticBody, bodyLen, 0.024, 0.272, darkSteel, bodyX, 0.082, 0);

  // Vertical structural ribs along both sides of compactor body
  for (let i = 0; i < 6; i++) {
    const rx = -0.218 + i * 0.056;
    for (const side of [-1, 1]) {
      addBox(staticBody, 0.014, 0.178, 0.010, darkGreen, rx, 0.174, side * 0.137);
    }
  }
  // Yellow safety stripe & hazard blocks along both sides
  for (const side of [-1, 1]) {
    addBox(staticBody, bodyLen - 0.004, 0.018, 0.006, safetyYellow, bodyX, 0.112, side * 0.136);
    for (let i = 0; i < 5; i++) {
      addBox(staticBody, 0.022, 0.014, 0.008, darkSteel, -0.195 + i * 0.058, 0.112, side * 0.137);
    }
    // Side service access door with chrome latch
    addBox(staticBody, 0.068, 0.058, 0.006, darkGreen, 0.036, 0.175, side * 0.136);
    addBox(staticBody, 0.010, 0.006, 0.008, chrome, 0.060, 0.175, side * 0.138);
  }

  // === 4. VACUUM SEWAGE TANK, HOSE REEL & SUCTION PORTS (both sides at x = -0.01) ===
  for (const side of [-1, 1]) {
    const zBase = side * 0.138;
    // Auxiliary vacuum manifold housing
    addBox(staticBody, 0.072, 0.044, 0.018, darkSteel, -0.010, 0.106, zBase);
    // Coiled suction hose reel mounted on the side manifold
    addTorus(staticBody, 0.020, 0.0065, 8, 16, hoseBlack, -0.014, 0.106, zBase + side * 0.010, 0, 0, 0);
    addCyl(staticBody, 0.010, 0.010, 0.014, 10, darkSteel, -0.014, 0.106, zBase + side * 0.009, Math.PI / 2, 0, 0);
    // Brass quick-connect suction port coupling (where dynamic sewage hose plugs in!)
    addCyl(staticBody, 0.0085, 0.0085, 0.018, 10, brass, 0.016, 0.100, zBase + side * 0.011, Math.PI / 2, 0, 0);
    // Pressure gauge & control valve handle
    addCyl(staticBody, 0.006, 0.006, 0.006, 10, chrome, 0.016, 0.120, zBase + side * 0.009, Math.PI / 2, 0, 0);
  }

  // === 5. HOLLOW REAR COMPACTOR HOPPER (x = -0.334 .. -0.244) ===
  // Hopper floor trough (angled down slightly into the throat)
  addBox(staticBody, 0.092, 0.014, 0.254, hopperInterior, -0.288, 0.078, 0, 0, 0, 0.16);
  // Rear loading lip / sill
  addBox(staticBody, 0.016, 0.042, 0.264, darkSteel, -0.328, 0.096, 0);
  addBox(staticBody, 0.018, 0.012, 0.266, safetyYellow, -0.328, 0.116, 0);
  // Recessed dark interior back wall of hopper cavity
  addBox(staticBody, 0.012, 0.160, 0.244, hopperInterior, -0.246, 0.165, 0);
  // Left & right hopper side walls (framing the hollow open bay!)
  for (const side of [-1, 1]) {
    addBox(staticBody, 0.092, 0.175, 0.016, bodyGreen, -0.288, 0.170, side * 0.128);
    // Sloped rear edge reinforcement
    addBox(staticBody, 0.016, 0.145, 0.020, darkSteel, -0.330, 0.176, side * 0.128, 0, 0, -0.14);
    // Exterior hydraulic packer ram cylinder along hopper side (barrel + concentric chrome piston)
    addCyl(staticBody, 0.009, 0.009, 0.088, 10, darkGreen, -0.274, 0.184, side * 0.140, 0, 0, -0.52);
    addCyl(staticBody, 0.0055, 0.0055, 0.072, 8, chrome, -0.274 - Math.sin(0.52) * 0.056, 0.184 - Math.cos(0.52) * 0.056, side * 0.140, 0, 0, -0.52);
    // Rear riding step & vertical yellow grab handle
    addBox(staticBody, 0.032, 0.008, 0.036, darkSteel, -0.326, 0.056, side * 0.122);
    addCyl(staticBody, 0.0032, 0.0032, 0.095, 8, safetyYellow, -0.336, 0.165, side * 0.130);
    // Rear taillight cluster (red brake + white reverse)
    addBox(staticBody, 0.008, 0.016, 0.022, taillight, -0.337, 0.100, side * 0.108);
    addBox(staticBody, 0.008, 0.012, 0.014, reverseLight, -0.337, 0.084, side * 0.108);
    // Rear upper amber warning beacon (wired to flashers)
    addBox(staticBody, 0.012, 0.016, 0.022, flasherAmber, -0.324, 0.246, side * 0.114);
  }
  // Upper rear hopper header bar
  addBox(staticBody, 0.044, 0.020, 0.268, bodyGreen, -0.264, 0.262, 0);

  mergeGroupByMaterial(staticBody);
  root.add(staticBody);

  // === 6. ARTICULATED COMPACTOR BLADE (pivots at x = -0.254, y = 0.194) ===
  const blade = new THREE.Group();
  blade.name = 'hopper-blade';
  blade.position.set(-0.254, 0.194, 0);
  // Twin packer push arms
  for (const side of [-1, 1]) {
    addBox(blade, 0.012, 0.068, 0.012, darkSteel, -0.024, -0.028, side * 0.096, 0, 0, -0.45);
  }
  // Wide heavy steel compactor sweep plate
  addBox(blade, 0.014, 0.062, 0.228, bladeSteel, -0.044, -0.052, 0, 0, 0, -0.38);
  // Yellow hazard wear edge at bottom of blade
  addBox(blade, 0.016, 0.012, 0.228, safetyYellow, -0.054, -0.078, 0, 0, 0, -0.38);
  mergeGroupByMaterial(blade);
  root.add(blade);

  // === 7. ARTICULATED REAR HOPPER TAILGATE / LID (pivots at x = -0.248, y = 0.262) ===
  const tailgate = new THREE.Group();
  tailgate.name = 'hopper-tailgate';
  tailgate.position.set(-0.248, 0.262, 0);
  // Top canopy section extending back to rear edge
  addBox(tailgate, 0.084, 0.016, 0.262, bodyGreen, -0.042, 0.002, 0, 0, 0, 0.18);
  // Angled upper splash shield over the hopper opening
  addBox(tailgate, 0.014, 0.062, 0.254, darkGreen, -0.082, -0.032, 0, 0, 0, 0.24);
  addBox(tailgate, 0.016, 0.012, 0.256, safetyYellow, -0.088, -0.056, 0, 0, 0, 0.24);
  // Side hinge brackets
  for (const side of [-1, 1]) {
    addBox(tailgate, 0.024, 0.020, 0.012, darkSteel, -0.006, 0.0, side * 0.126);
  }
  mergeGroupByMaterial(tailgate);
  root.add(tailgate);

  // === 8. SIX SPOKED WHEELS (1 front + 2 rear tandem axles) ===
  root.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, 0.205, 0.048, -0.122, 0.048, 0.036, -1, 'front'));
  root.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, 0.205, 0.048, 0.122, 0.048, 0.036, 1, 'front'));
  root.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, -0.105, 0.048, -0.122, 0.048, 0.038, -1, 'rear1'));
  root.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, -0.105, 0.048, 0.122, 0.048, 0.038, 1, 'rear1'));
  root.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, -0.210, 0.048, -0.122, 0.048, 0.038, -1, 'rear2'));
  root.add(buildWheel(tyreMat, rimMat, hubMat, brakeMat, -0.210, 0.048, 0.122, 0.048, 0.038, 1, 'rear2'));

  return root;
}

function buildTrashCart() {
  const root = new THREE.Group();
  root.name = 'trash-cart';

  const binGreen = mat('cart-bin-green', 0x2a5c34, 0.58, 0.08);
  const lidDark = mat('cart-lid-dark', 0x1e3f24, 0.54, 0.08);
  const handleMat = mat('cart-handle', 0x252c31, 0.62, 0.22);
  const wheelTyre = mat('cart-wheel-tyre', 0x171a1d, 0.85, 0.05);
  const wheelHub = mat('cart-wheel-hub', 0x9aa4ad, 0.40, 0.50);
  const bagBlack = mat('cart-bag-black', 0x1c2024, 0.64, 0.06);
  const bagGreen = mat('cart-bag-green', 0x355e3b, 0.62, 0.06);
  const bagTie = mat('cart-bag-tie', 0xfbc02d, 0.50, 0.05);

  const body = new THREE.Group();
  body.name = 'cart-body';

  // Tapered bin body (slightly wider at top than bottom), sitting above ground clearance
  const wheelR = 0.015;
  addBox(body, 0.056, 0.086, 0.054, binGreen, 0.002, 0.058, 0);
  // Reinforced upper rim collar
  addBox(body, 0.066, 0.011, 0.062, binGreen, 0.002, 0.100, 0);
  // Vertical stiffening ribs on sides
  for (const side of [-1, 1]) {
    for (const rx of [-0.014, 0.014]) {
      addBox(body, 0.005, 0.072, 0.004, lidDark, rx, 0.056, side * 0.028);
    }
  }
  // Front metal grab bar (for mechanical tipper / worker grip)
  addCyl(body, 0.0022, 0.0022, 0.044, 8, handleMat, 0.034, 0.070, 0, Math.PI / 2, 0, 0);
  // Rear push handle bar
  addCyl(body, 0.0028, 0.0028, 0.056, 8, handleMat, -0.034, 0.102, 0, Math.PI / 2, 0, 0);
  for (const side of [-1, 1]) {
    addBox(body, 0.010, 0.007, 0.006, handleMat, -0.029, 0.102, side * 0.024);
    // Front support foot grounded at y = 0
    addBox(body, 0.010, 0.016, 0.008, handleMat, 0.022, 0.008, side * 0.020);
    // Rear wheels grounded at exact y = 0 (center y = wheelR)
    addCyl(body, wheelR, wheelR, 0.008, 14, wheelTyre, -0.022, wheelR, side * 0.031, Math.PI / 2, 0, 0);
    addCyl(body, wheelR * 0.45, wheelR * 0.45, 0.009, 10, wheelHub, -0.022, wheelR, side * 0.031, Math.PI / 2, 0, 0);
  }
  // Steel wheel axle
  addCyl(body, 0.0025, 0.0025, 0.064, 8, handleMat, -0.022, wheelR, 0, Math.PI / 2, 0, 0);

  mergeGroupByMaterial(body);
  root.add(body);

  // Articulated hinged lid (pivots at rear top hinge)
  const lid = new THREE.Group();
  lid.name = 'cart-lid';
  lid.position.set(-0.028, 0.106, 0);
  addBox(lid, 0.068, 0.009, 0.064, lidDark, 0.030, 0.004, 0);
  addBox(lid, 0.044, 0.005, 0.046, lidDark, 0.030, 0.010, 0);
  addBox(lid, 0.008, 0.005, 0.024, handleMat, 0.062, 0.006, 0);
  mergeGroupByMaterial(lid);
  root.add(lid);

  // Trash bags nestled inside the cart (visible when lid opens, hidden after dumping)
  const bags = new THREE.Group();
  bags.name = 'cart-bags';
  const bagSpecs = [
    { x: 0.008, y: 0.098, z: -0.008, r: 0.019, mat: bagBlack },
    { x: -0.006, y: 0.096, z: 0.010, r: 0.018, mat: bagGreen },
    { x: 0.004, y: 0.106, z: 0.004, r: 0.015, mat: bagBlack },
  ];
  for (const b of bagSpecs) {
    const s = new THREE.Mesh(new THREE.DodecahedronGeometry(b.r, 1), b.mat);
    s.position.set(b.x, b.y, b.z);
    s.scale.set(1.0, 0.88, 0.95);
    bags.add(s);
    addCyl(bags, 0.004, 0.006, 0.008, 6, b.mat, b.x, b.y + b.r * 0.82, b.z);
    addCyl(bags, 0.0048, 0.0048, 0.0025, 6, bagTie, b.x, b.y + b.r * 0.72, b.z);
  }
  mergeGroupByMaterial(bags);
  root.add(bags);

  return root;
}

function buildVacuumWand() {
  const root = new THREE.Group();
  root.name = 'vacuum-wand';

  const pipeMetal = mat('wand-metal', 0xb8c2cc, 0.34, 0.74);
  const nozzleDark = mat('wand-nozzle', 0x262e35, 0.56, 0.42);
  const squeegee = mat('wand-squeegee', 0x161a1e, 0.84, 0.05);
  const gripYellow = mat('wand-grip', 0xfbc02d, 0.45, 0.10);
  const brass = mat('wand-brass', 0xc89d3c, 0.30, 0.80);

  const wand = new THREE.Group();
  wand.name = 'wand-body';

  // Main aluminum suction tube along +X
  addCyl(wand, 0.0065, 0.0065, 0.135, 12, pipeMetal, 0.0, 0.0, 0, 0, 0, Math.PI / 2);
  // Reinforcement collar & shutoff valve lever
  addCyl(wand, 0.0095, 0.0095, 0.016, 12, nozzleDark, -0.025, 0.0, 0, 0, 0, Math.PI / 2);
  addBox(wand, 0.022, 0.004, 0.005, gripYellow, -0.025, 0.012, 0.008, 0, 0.3, 0);
  // Ergonomic twin handle grips
  addCyl(wand, 0.0042, 0.0042, 0.028, 8, gripYellow, -0.042, 0.018, 0, 0, 0, 0.25);
  addCyl(wand, 0.0042, 0.0042, 0.026, 8, gripYellow, 0.014, 0.017, 0, 0, 0, -0.2);
  // Flared wide-mouth vacuum intake scoop at front (+X)
  addCyl(wand, 0.014, 0.007, 0.032, 12, nozzleDark, 0.080, -0.005, 0, 0, 0, Math.PI / 2 + 0.32);
  addBox(wand, 0.012, 0.010, 0.044, nozzleDark, 0.095, -0.012, 0, 0, 0, 0.32);
  addBox(wand, 0.006, 0.005, 0.048, squeegee, 0.100, -0.016, 0, 0, 0, 0.32);
  // Brass rear quick-connect hose coupling at x = -0.074
  addCyl(wand, 0.0085, 0.0085, 0.018, 12, brass, -0.074, 0.0, 0, 0, 0, Math.PI / 2);

  mergeGroupByMaterial(wand);
  root.add(wand);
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
await exportGlb(buildGarbageTruck(), 'garbage-truck.glb');
await exportGlb(buildTrashCart(), 'trash-cart.glb');
await exportGlb(buildVacuumWand(), 'vacuum-wand.glb');
