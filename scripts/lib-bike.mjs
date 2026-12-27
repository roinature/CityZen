// Shared by the motorcycles modelled in code (build-ridgeback.mjs, build-longhaul.mjs): sculpting helpers and a GLB packer.
// Pieces are sculpted in metres (+X forward, Y up, +Z the rider's right).
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptEncoder } from 'meshoptimizer';

export const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
/** Runs a builder for the right side (1), then the left (-1). */
export const both = fn => { fn(1); fn(-1); };
/** Turns a closed skin the right way out: its enclosed volume must be positive. */
export function outward(geometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.attributes.position, a = V(0, 0), b = V(0, 0), c = V(0, 0);
  let volume = 0;
  for (let i = 0; i < p.count; i += 3) volume += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2)));
  if (volume < 0) for (let i = 0; i < p.count; i += 3) { b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); p.setXYZ(i + 1, c.x, c.y, c.z); p.setXYZ(i + 2, b.x, b.y, b.z); }
  return g;
}

/** Quads following a polyline, `width` wide and `offset` to its left, mitred at the corners: a pinstripe for a livery. */
export function stripe(points, width, offset = 0) {
  const normals = points.slice(1).map((b, i) => { const a = points[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]; });
  const moved = o => points.map((p, i) => {
    const m = normals[Math.max(0, i - 1)], n = normals[Math.min(normals.length - 1, i)], k = o / (1 + m[0] * n[0] + m[1] * n[1]);
    return [p[0] + (m[0] + n[0]) * k, p[1] + (m[1] + n[1]) * k];
  });
  const near = moved(offset), far = moved(offset + width);
  return normals.map((_, i) => [near[i], near[i + 1], far[i + 1], far[i]]);
}

/** Cuts a triangle soup along the convex outlines of `layers`; the first layer a piece falls in gets it, `emit(null, …)` the rest. */
function cut(geometry, layers, emit) {
  const p = geometry.attributes.position, n = geometry.attributes.normal, out = new Map();
  const file = (m, piece) => { if (!out.has(m)) out.set(m, []); for (let i = 1; i + 1 < piece.length; i++) out.get(m).push(piece[0], piece[i], piece[i + 1]); };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const ready = layers.map(({ m, outline, axes = 'xy', when }) => {
    const area = outline.reduce((s, a, i) => { const b = outline[(i + 1) % outline.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
    return { m, when, outline: area < 0 ? [...outline].reverse() : outline, u: 'xyz'.indexOf(axes[0]), v: 'xyz'.indexOf(axes[1]) };
  });
  for (let i = 0; i < p.count; i += 3) {
    let pieces = [[0, 1, 2].map(k => [p.getX(i + k), p.getY(i + k), p.getZ(i + k), n.getX(i + k), n.getY(i + k), n.getZ(i + k)])];
    for (const { m, when, outline, u, v } of ready) {
      const rest = [];
      for (const piece of pieces) {
        if (when && !when(...[0, 1, 2].map(k => piece.reduce((s, q) => s + q[k], 0) / piece.length))) { rest.push(piece); continue; }
        let inside = piece; const outside = [];
        for (let e = 0; e < outline.length && inside.length; e++) {
          const a = outline[e], b = outline[(e + 1) % outline.length], keep = [], lose = [];
          const far = inside.map(q => (b[0] - a[0]) * (q[v] - a[1]) - (b[1] - a[1]) * (q[u] - a[0]));
          inside.forEach((q, j) => {
            const k = (j + 1) % inside.length;
            (far[j] >= 0 ? keep : lose).push(q);
            if ((far[j] >= 0) !== (far[k] >= 0)) { const x = mix(q, inside[k], far[j] / (far[j] - far[k])); keep.push(x); lose.push(x); }
          });
          if (lose.length > 2) outside.push(lose);
          inside = keep;
        }
        if (inside.length > 2) { file(m, inside); rest.push(...outside); } else rest.push(piece);
      }
      pieces = rest;
    }
    for (const piece of pieces) file(null, piece);
  }
  for (const [m, list] of out) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap(q => q.slice(0, 3)), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(list.flatMap(q => q.slice(3)), 3));
    emit(m, g);
  }
}

/** A bike called `id`, its materials given as { name: [colour, roughness, metalness, opacity?] }. */
export function bikeKit(id, materials) {
  const parts = new Map(Object.keys(materials).map(k => [k, []]));
  const liveries = new Map();
  /**
   * Names a paint scheme that pieces can be made of in place of a material: `base`, with layers
   * { m, outline, axes, when } over it, each a convex outline projected through the bike along the axis not in `axes`.
   */
  const livery = (name, base, layers) => liveries.set(name, { base, layers });
  /** Files a piece under its material. Edges sharper than `crease` radians stay crisp. */
  function put(material, geometry, crease = .6) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    g = toCreasedNormals(g, crease);
    const scheme = liveries.get(material);
    if (scheme) cut(g, scheme.layers, (m, piece) => parts.get(`${id}-${m ?? scheme.base}`).push(piece));
    else parts.get(`${id}-${material}`).push(g);
  }
  /** A cylinder (or cone) between two points. */
  function rod(m, a, b, r, r2 = r, seg = 12) {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r2, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
    put(m, g.translate(...a.clone().add(b).multiplyScalar(.5).toArray()));
  }
  const tube = (m, points, r, steps = 24, seg = 10) =>
    put(m, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'centripetal'), steps, r, seg));
  const ball = (m, at, r, sx = 1, sy = 1, sz = 1) => put(m, new THREE.SphereGeometry(r, 12, 7).scale(sx, sy, sz).translate(at.x, at.y, at.z), 1.2);
  /** A plate drawn in the XY plane, bevelled, centred at depth z and optionally turned about its own origin. */
  function plate(m, outline, depth, z, bevel = .004, holes = [], bend = null) {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(.0005, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 });
    g.translate(0, 0, z - depth / 2 + bevel);
    if (bend) { const p = g.attributes.position, q = V(0, 0); for (let i = 0; i < p.count; i++) { bend(q.fromBufferAttribute(p, i)); p.setXYZ(i, q.x, q.y, q.z); } }
    put(m, g);
  }
  /** Superellipse sections skinned along X: { x, y, up, down, w, n } with n the squareness (2 is round). */
  function loft(m, sections, seg = 36, crease = .75) {
    const pos = [], idx = [];
    const curve = k => new THREE.CatmullRomCurve3(sections.map((s, i) => V(i, s[k], 0)), false, 'catmullrom', .5);
    const curves = Object.fromEntries(['x', 'y', 'up', 'down', 'w', 'n'].map(k => [k, curve(k)]));
    const rows = (sections.length - 1) * 3;
    for (let i = 0; i <= rows; i++) {
      const s = Object.fromEntries(Object.entries(curves).map(([k, c]) => [k, c.getPoint(i / rows).y]));
      for (let j = 0; j < seg; j++) {
        const a = j / seg * 2 * Math.PI, c = Math.cos(a), q = Math.sin(a), e = 2 / s.n;
        pos.push(s.x, s.y + Math.sign(q) * Math.abs(q) ** e * (q > 0 ? s.up : s.down), Math.sign(c) * Math.abs(c) ** e * s.w);
      }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + (j + 1) % seg;
      idx.push(a, b, a + seg, b, b + seg, a + seg);
    }
    for (const [row, flip] of [[0, true], [rows, false]]) {
      const c = pos.length / 3, first = row * seg;
      let y = 0; for (let j = 0; j < seg; j++) y += pos[(first + j) * 3 + 1] / seg;
      pos.push(pos[first * 3], y, 0);
      for (let j = 0; j < seg; j++) idx.push(...(flip ? [c, first + (j + 1) % seg, first + j] : [c, first + j, first + (j + 1) % seg]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    put(m, outward(g), crease);
  }
  /**
   * A smooth panel through a grid of points, rows of [x, y, z] running from one side's edge to the middle (z = 0) and mirrored,
   * facing away from `inside`. Returns its rows of points.
   */
  function sheet(m, grid, rowSteps, colSteps, inside, crease = .8) {
    const curve = points => new THREE.CatmullRomCurve3(points, false, 'catmullrom', .5);
    const across = grid.map(row => { const half = row.map(p => V(...p)); return curve([...half, ...half.slice(0, -1).reverse().map(p => V(p.x, p.y, -p.z))]); });
    const rows = [], nr = (grid.length - 1) * rowSteps, nc = (grid[0].length - 1) * 2 * colSteps;
    const columns = Array.from({ length: nc + 1 }, (_, j) => curve(across.map(c => c.getPoint(j / nc))));
    for (let i = 0; i <= nr; i++) rows.push(columns.map(c => c.getPoint(i / nr)));
    const pos = [];
    for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) {
      const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j], d = rows[i + 1][j + 1];
      for (const t of [[a, b, c], [b, d, c]]) {
        const normal = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0]));
        if (normal.dot(t[0].clone().sub(inside)) < 0) t.reverse();
        for (const p of t) pos.push(p.x, p.y, p.z);
      }
    }
    put(m, new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)), crease);
    return rows;
  }
  /** A mudguard: a crowned channel swept round an axle between two angles (degrees, 0 ahead, 90 up). */
  function fender(m, axle, radius, width, from, to, skirt = .05) {
    const outer = [], n = 12;
    for (let i = 0; i <= n; i++) { const t = i / n * 2 - 1; outer.push([radius + .022 * (1 - t * t) - (Math.abs(t) > .8 ? skirt * (Math.abs(t) - .8) / .2 : 0), t * width / 2]); }
    const ring = [...outer, ...outer.map(([r, z]) => [r - .006, z * .95]).reverse()];
    const pos = [], idx = [], steps = 28, k = ring.length;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, a = THREE.MathUtils.degToRad(from + (to - from) * t);
      const taper = 1 - .45 * Math.max(0, Math.abs(t * 2 - 1) - .8) / .2;
      for (const [r, z] of ring) pos.push(axle.x + Math.cos(a) * r, axle.y + Math.sin(a) * r, z * taper);
    }
    for (let i = 0; i < steps; i++) for (let j = 0; j < k; j++) { const a = i * k + j, b = i * k + (j + 1) % k; idx.push(a, a + k, b, b, a + k, b + k); }
    for (const [row, flip] of [[0, false], [steps, true]]) for (let j = 0; j < k / 2 - 1; j++) {
      const a = row * k + j, b = a + 1, c = row * k + k - 1 - j, d = c - 1;
      idx.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); put(m, outward(g), .9);
  }
  const lathe = (m, profile, x, y, z = 0, seg = 40, crease = .6) =>
    put(m, outward(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg)).rotateX(Math.PI / 2).translate(x, y, z), crease);

  /** Merges, centres, grounds and scales the bike to unit length, then writes `<out>/<id>.glb`. */
  async function pack(out) {
    // ── Merge, normalise and pack ───────────────────────────────────────────────────────────────────────
    if (process.argv.includes('--stats')) for (const [n, l] of parts) console.log(n, l.reduce((a, g) => a + g.attributes.position.count / 3, 0));
    const merged = [...parts].map(([name, list]) => [name, mergeGeometries(list)]);
    const bounds = new THREE.Box3(); for (const [, g] of merged) { g.computeBoundingBox(); bounds.union(g.boundingBox); }
    const k = 1 / (bounds.max.x - bounds.min.x), cx = (bounds.max.x + bounds.min.x) / 2, cy = bounds.min.y;
    await MeshoptEncoder.ready;
    const chunks = []; let offset = 0, fallback = 0, triangles = 0;
    const gltf = { asset: { version: '2.0', generator: `CityZen build-${id}` }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], extensionsUsed: ['EXT_meshopt_compression', 'KHR_mesh_quantization'], extensionsRequired: ['EXT_meshopt_compression', 'KHR_mesh_quantization'] };
    function view(typed, count, stride, mode, target) {
      const packed = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength), count, stride, mode);
      gltf.bufferViews.push({ buffer: 1, byteOffset: fallback, byteLength: count * stride, target, ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}),
        extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: offset, byteLength: packed.length, byteStride: stride, count, mode } } });
      const pad = (4 - packed.length % 4) % 4; chunks.push(Buffer.from(packed), Buffer.alloc(pad)); offset += packed.length + pad; fallback += Math.ceil(count * stride / 4) * 4;
      return gltf.bufferViews.length - 1;
    }
    for (const [name, raw] of merged) {
      raw.translate(-cx, -cy, 0).scale(k, k, k);
      const g = mergeVertices(raw, 1e-6), p = g.attributes.position, n = g.attributes.normal;
      let index = new Uint32Array(g.index.array); const [remap, unique] = MeshoptEncoder.reorderMesh(index, true, true);
      const P = new Int16Array(unique * 4), N = new Int8Array(unique * 4), min = [1, 1, 1], max = [-1, -1, -1];
      for (let i = 0; i < p.count; i++) { const to = remap[i]; if (to === 0xffffffff) continue; for (let c = 0; c < 3; c++) { const q = Math.round(p.getComponent(i, c) * 32767); P[to * 4 + c] = q; min[c] = Math.min(min[c], q); max[c] = Math.max(max[c], q); N[to * 4 + c] = Math.round(n.getComponent(i, c) * 127); } }
      for (let c = 0; c < 3; c++) { min[c] = Infinity; max[c] = -Infinity; for (let i = 0; i < unique; i++) { min[c] = Math.min(min[c], P[i * 4 + c]); max[c] = Math.max(max[c], P[i * 4 + c]); } }
      const small = unique < 65535, I = small ? new Uint16Array(index) : index; triangles += I.length / 3;
      const [hex, roughness, metallic, opacity = 1] = materials[name], color = new THREE.Color(hex), m = gltf.materials.length;
      gltf.materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [color.r, color.g, color.b, opacity], roughnessFactor: roughness, metallicFactor: metallic }, ...(opacity < 1 ? { alphaMode: 'BLEND', doubleSided: true } : {}) });
      const a = gltf.accessors.length;
      gltf.accessors.push({ bufferView: view(P, unique, 8, 'ATTRIBUTES', 34962), componentType: 5122, normalized: true, count: unique, type: 'VEC3', min, max },
        { bufferView: view(N, unique, 4, 'ATTRIBUTES', 34962), componentType: 5120, normalized: true, count: unique, type: 'VEC3' },
        { bufferView: view(I, I.length, small ? 2 : 4, 'TRIANGLES', 34963), componentType: small ? 5123 : 5125, count: I.length, type: 'SCALAR' });
      gltf.meshes.push({ name, primitives: [{ attributes: { POSITION: a, NORMAL: a + 1 }, indices: a + 2, material: m }] });
      gltf.nodes.push({ name, mesh: m }); gltf.scenes[0].nodes.push(m);
    }
    gltf.buffers = [{ byteLength: offset }, { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }];
    let json = Buffer.from(JSON.stringify(gltf)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
    const bin = Buffer.concat(chunks), header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
    header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + bin.length, 8); header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
    binHeader.writeUInt32LE(bin.length, 0); binHeader.writeUInt32LE(0x004e4942, 4);
    await fs.mkdir(out, { recursive: true });
    await fs.writeFile(`${out}/${id}.glb`, Buffer.concat([header, json, binHeader, bin]));
    const unit = p => [(p.x - cx) * k, (p.y - cy) * k, p.z * k].map(n => +n.toFixed(4));
    return { unit, k, triangles, bytes: 28 + json.length + bin.length, metres: bounds.getSize(new THREE.Vector3()).toArray().map(n => +n.toFixed(3)) };
  }
  return { parts, livery, put, sheet, rod, tube, ball, plate, loft, fender, lathe, pack };
}
