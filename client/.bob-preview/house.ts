import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { load, shoot, dump } from './preview.ts';

interface Block { x: number; z: number; w: number; d: number; h: number; door?: number }
interface P { module: string; x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; color: number }

const FOOT = 0.03, TRIM = 0xfbf7ec, WHITE = 0xffffff;
const ACCENTS = [0x3f6b66, 0x8e4a3f, 0x47607a, 0x5e6e4a];

/** The street is toward +z, as in the gallery lot. */
function layout(blocks: Block[], wall: number, roofColor: number, seed: number): P[] {
  const out: P[] = [];
  const accent = ACCENTS[Math.floor(seed * ACCENTS.length) % ACCENTS.length];
  const add = (module: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, color = TRIM, yaw = 0) =>
    out.push({ module, x, y, z, sx, sy, sz, yaw, color });
  const inside = (self: Block, x: number, z: number) => blocks.some(o => o !== self
    && Math.abs(x - o.x) < o.w / 2 + 0.004 && Math.abs(z - o.z) < o.d / 2 + 0.004);
  const roofs = blocks.map(b => ({ b, alongX: b.w >= b.d, rh: Math.min(b.w, b.d) * 0.46 }));
  for (const r of roofs) {
    const { b, alongX } = r;
    // A wing that runs into another block carries its roof back to that block's ridge, no higher than it.
    let lo = -(alongX ? b.w : b.d) * 0.57, hi = -lo;
    let buriedLo = false, buriedHi = false;
    for (const o of roofs) {
      if (o === r || o.alongX === alongX) continue;
      const half = (alongX ? b.w : b.d) / 2, at = alongX ? b.x : b.z, their = alongX ? o.b.x : o.b.z;
      if (inside(b, alongX ? b.x - half - 0.01 : b.x, alongX ? b.z : b.z - half - 0.01) && their < at) { lo = their - at; buriedLo = true; r.rh = Math.min(r.rh, o.rh); }
    }
    const rh = r.rh, top = FOOT + b.h, yaw = alongX ? Math.PI / 2 : 0;
    const across = (alongX ? b.d : b.w);
    const roofAt = (module: string, from: number, to: number, turn = yaw) => {
      const mid = (from + to) / 2;
      add(module, b.x + (alongX ? mid : 0), top, b.z + (alongX ? 0 : mid), across * 1.14, rh, to - from, roofColor, turn);
    };
    const from = lo;
    roofAt('roof', from, hi);
    const mid = (from + hi) / 2;
    add('fascia', b.x + (alongX ? mid : 0), top, b.z + (alongX ? 0 : mid), across * 1.14, rh, hi - from, TRIM, yaw);
    for (const [end, buried, sign] of [[lo, buriedLo, -1], [hi, buriedHi, 1]] as const) {
      if (buried) continue;
      const at = (o: number) => [b.x + (alongX ? o : 0), b.z + (alongX ? 0 : o)] as const;
      const [vx, vz] = at(end);
      add('verge', vx, top, vz, across * 1.14, rh, 0.3, TRIM, yaw);
      const wallEnd = sign * (alongX ? b.w : b.d) / 2;
      const [gx, gz] = at(wallEnd - sign * 0.006);
      add('gable-end', gx, top, gz, across, rh, 0.012, wall, yaw);
      const [ax, az] = at(wallEnd);
      add('vent', ax, top + rh * 0.2, az, 0.046, 0.05, 1, TRIM, alongX ? sign * Math.PI / 2 : (sign > 0 ? 0 : Math.PI));
    }
  }
  for (const b of blocks) {
    add('stone', b.x, FOOT - 0.002, b.z, b.w + 0.012, 0.026, b.d + 0.012, WHITE);
    const floors = Math.max(1, Math.floor(b.h / 0.34 + 0.2)), floor = b.h / floors;
    // South, east, north, west: outward normal, run of the face and how far out it stands.
    for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const span = nx ? b.d : b.w, out_ = (nx ? b.w : b.d) / 2, yaw = Math.atan2(nx, nz);
      const spot = (along: number, off = 0) => [b.x + nx * (out_ + off) + nz * along, b.z + nz * (out_ + off) - nx * along] as const;
      const columns = Math.max(1, Math.floor(span / 0.22 + 0.25)), cell = span / columns;
      const door = nz === 1 && b.door !== undefined ? b.door : undefined;
      const doorW = Math.min(0.105, span * 0.32), doorH = Math.min(0.23, b.h * 0.72);
      // The entrance bay takes in the door and every window it would otherwise stand in front of.
      let bay: [number, number] | undefined = door === undefined ? undefined : [door - doorW / 2 - 0.014, door + doorW / 2 + 0.014];
      for (let i = 0; i < columns; i++) {
        const a = (i + 0.5) * cell - span / 2;
        const covered = door !== undefined && Math.abs(a - door) < cell * 0.335 + doorW / 2;
        if (covered) bay = [Math.min(bay![0], a - cell * 0.35), Math.max(bay![1], a + cell * 0.35)];
        for (let j = 0; j < floors; j++) {
          if (covered && j === 0) continue;
          if ([a - cell * 0.34, a, a + cell * 0.34].some(s => inside(b, ...spot(s, 0.006)))) continue;
          const y = FOOT + (j + 0.28) * floor, gw = cell * 0.56, gh = floor * 0.52;
          const [x, z] = spot(a);
          add('window', x, y, z, gw, gh, 1, TRIM, yaw);
          for (const side of [-1, 1]) {
            const s = a + side * cell * 0.415;
            if ([s - cell * 0.065, s + cell * 0.065].some(v => inside(b, ...spot(v, 0.012)))) continue;
            const [sx, sz] = spot(s);
            add('shutter', sx, y, sz, cell * 0.12, gh, 1, accent, yaw);
          }
          if (nz === 1) add('planter', x, y - 0.052, z, gw * 1.3, 0.055, 1, WHITE, yaw);
        }
      }
      if (!bay) continue;
      const [left, right] = bay, wide = right - left, middle = (left + right) / 2;
      const bayTop = Math.min(b.h - 0.035, Math.max(doorH + 0.07, floor * 0.87));
      const flat = (module: string, along: number, y: number, off: number, w: number, h: number, d: number, color = TRIM) => {
        const [x, z] = spot(along, off);
        add(module, x, y, z, w, h, d, color, yaw);
      };
      flat('panel', middle, FOOT, 0.005, wide, bayTop, 0.01, 0xe4dccb);
      for (const edge of [left + 0.007, right - 0.007]) flat('panel', edge, FOOT, 0.008, 0.014, bayTop, 0.016);
      flat('panel', middle, FOOT + bayTop - 0.012, 0.009, wide + 0.012, 0.018, 0.018);
      flat('door', door!, FOOT + 0.008, 0.01, doorW, doorH - 0.008, 1, accent);
      flat('fitting', door!, FOOT + 0.008, 0.01, doorW, doorH - 0.008, 1, WHITE);
      flat('glass', door!, FOOT + doorH + 0.016, 0.011, doorW, Math.max(0.02, bayTop - doorH - 0.038), 0.003, WHITE);
      for (const [from, to] of [[left + 0.022, door! - doorW / 2 - 0.012], [door! + doorW / 2 + 0.012, right - 0.022]]) {
        if (to - from < 0.025) continue;
        flat('glass', (from + to) / 2, FOOT + 0.09, 0.011, to - from, doorH - 0.09, 0.003, WHITE);
        flat('panel', (from + to) / 2, FOOT + 0.09, 0.0135, 0.006, doorH - 0.09, 0.003);
        flat('panel', (from + to) / 2, FOOT + 0.078, 0.014, to - from + 0.012, 0.012, 0.012);
        flat('panel', (from + to) / 2, FOOT + 0.02, 0.0115, to - from - 0.008, 0.043, 0.004);
      }
      // Porch: a gabled hood on two posts over the whole bay.
      const hoodY = FOOT + bayTop + 0.008, reach = 0.095, rise = 0.058;
      flat('roof', middle, hoodY, reach / 2, wide * 1.08, rise, reach + 0.008, roofColor);
      flat('fascia', middle, hoodY, reach / 2, wide * 1.08, rise, reach + 0.008);
      flat('verge', middle, hoodY, reach + 0.004, wide * 1.08, rise, 0.3);
      flat('gable-end', middle, hoodY, reach - 0.012, wide * 0.93, rise, 0.008);
      flat('panel', middle, hoodY - 0.02, reach - 0.012, wide, 0.02, 0.014);
      for (const edge of [left + 0.007, right - 0.007]) {
        flat('panel', edge, FOOT, reach - 0.012, 0.014, hoodY - FOOT - 0.004, 0.014);
        flat('stone', edge, FOOT - 0.002, reach - 0.012, 0.024, 0.024, 0.024, WHITE);
      }
      flat('stone', middle, FOOT - 0.026, reach / 2 + 0.004, wide + 0.02, 0.036, reach + 0.014, WHITE);
      flat('stone', door!, FOOT - 0.028, reach + 0.026, doorW + 0.03, 0.022, 0.032, WHITE);
    }
    const r = roofs.find(o => o.b === b)!;
    if (b.door !== undefined) add('chimney', b.x + b.w * 0.24, FOOT + b.h, b.z + b.d * 0.16, 0.052, r.rh + 0.038, 0.052, 0x9c6b57);
    else add('downpipe', b.x + b.w / 2 - 0.016, FOOT, b.z + b.d / 2, 1, b.h, 1, WHITE);
  }
  return out;
}

async function kit(base64: string) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '');
  gltf.scene.updateMatrixWorld(true);
  const groups = new Map<string, THREE.BufferGeometry[]>();
  gltf.scene.traverse((o: any) => {
    if (!o.isMesh) return;
    const name = (o.name || o.parent.name).split('__')[0].replaceAll('_', '-');
    const geo = o.geometry.clone().applyMatrix4(o.matrixWorld).toNonIndexed();
    const color = o.material.color as THREE.Color;
        // As the build script would: drop faces against a wall or the ground, which no view reaches.
    const mounted = ['window', 'shutter', 'door', 'fitting', 'vent', 'glass', 'planter'].includes(name);
    const standing = ['panel', 'stone', 'chimney', 'downpipe'].includes(name);
    const from = geo.attributes.position, kept: number[] = [], keptColors: number[] = [];
    const a = new THREE.Triangle(), n = new THREE.Vector3();
    for (let i = 0; i < from.count; i += 3) {
      a.a.fromBufferAttribute(from, i); a.b.fromBufferAttribute(from, i + 1); a.c.fromBufferAttribute(from, i + 2);
      a.getNormal(n);
      if (mounted && n.z < -0.99) continue;
      if (standing && n.y < -0.99 && Math.max(a.a.y, a.b.y, a.c.y) < 0.001) continue;
      for (const v of [a.a, a.b, a.c]) { kept.push(v.x, v.y, v.z); keptColors.push(color.r, color.g, color.b); }
    }
    const clean = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(kept, 3))
      .setAttribute('color', new THREE.Float32BufferAttribute(keptColors, 3));
    clean.computeVertexNormals();
    let list = groups.get(name);
    if (!list) groups.set(name, list = []);
    list.push(clean);
  });
  return new Map([...groups].map(([name, list]) => [name, mergeGeometries(list)!]));
}

export async function render(glb: string, views: any[], size = 700) {
  const modules = await kit(glb);
  const item = await load('zone_residential-low-1');
  const parts = dump(item.object);
  const walls = parts.filter((p: any) => p.name === 'walls');
  const door = parts.find((p: any) => p.name === 'residential-entries' && p.c === '29383f');
  const blocks: Block[] = walls.map((p: any) => ({ x: p.p[0], z: p.p[2], w: p.s[0], d: p.s[2], h: p.s[1],
    door: Math.abs(door.p[2] - (p.p[2] + p.s[2] / 2)) < 0.04 ? door.p[0] - p.p[0] : undefined }));
  const roof = parseInt(parts.find((p: any) => p.name.startsWith('gable-roofs'))!.c, 16);
  const list = layout(blocks, parseInt(walls[0].c, 16), roof, walls[0].facade[1]);
  // As in the game: one city unit is one cell, so scale by the walls' own matrix.
  const wallMesh = item.object.getObjectByName('walls') as THREE.InstancedMesh;
  const m = new THREE.Matrix4(); wallMesh.getMatrixAt(0, m);
  const cell = Math.round(new THREE.Vector3().setFromMatrixScale(m).x / walls[0].s[0] * 10) / 10;
  const group = new THREE.Group();
  for (const child of [...item.object.children]) if (child.name === 'walls' || child.name === 'zone-tints') group.add(child);
  group.getObjectByName('zone-tints')!.visible = true;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const triangles: Record<string, number> = {};
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const p of list) {
    const geometry = modules.get(p.module)!;
    const mesh = new THREE.Mesh(geometry, material.clone());
    mesh.material.color.setHex(p.color);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.sx, p.sy, p.sz))
      .premultiply(new THREE.Matrix4().makeScale(cell, cell, cell));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    triangles[p.module] = (triangles[p.module] ?? 0) + geometry.attributes.position.count / 3;
  }
  const bounds = new THREE.Box3();
  group.updateMatrixWorld(true);
  group.traverse((o: any) => { if (o.isMesh && o.name !== 'zone-tints') bounds.expandByObject(o); });
  const size3 = bounds.getSize(new THREE.Vector3()).divideScalar(cell);
  const total = Object.values(triangles).reduce((a, b) => a + b, 0) + walls.length * 12;
  return { total, triangles, size: size3.toArray(), cell, top: bounds.max.y / cell, shots: shoot(group, views, size) };
}
