// Measures the everyday cars for lamp placement: each lamp-like material's bounds by quarter
// (front/rear, left -z / right +z), and the body's outermost front and rear at a ladder of heights.
// Units are the vehicle group's own, before its traffic scale. Result in window.probe as JSON.
import * as THREE from 'three';
import { createContactShadow } from '../src/world/CarManager.js';
import { createPickupTruck, loadPickupTruck } from '../src/world/PickupTruck.js';
import { createCheetah, loadCheetah } from '../src/world/Cheetah.js';
import { createMiniCountryman, loadMiniCountryman } from '../src/world/MiniCountryman.js';
import { createCivic, loadCivic } from '../src/world/Civic.js';
import { createFiesta, loadFiesta } from '../src/world/Fiesta.js';
import { createKansaiSpirit, loadKansaiSpirit } from '../src/world/KansaiSpirit.js';
import { createKawasakiNinja, loadKawasakiNinja } from '../src/world/KawasakiNinja.js';
import { createDafTruck, loadDafTruck } from '../src/world/DafTruck.js';

const LAMP = /light|lamp|luz|amber|red|lens/i;
const r = (v: number) => Math.round(v * 10000) / 10000;

function measure(group: THREE.Group) {
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const points: number[][] = [];
  const lamps: Record<string, Record<string, THREE.Box3>> = {};
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  group.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o.name === 'contact-shadow') return;
    for (let p = o.parent; p && p !== group; p = p.parent) if (p.name === 'player-figure') return;
    m.multiplyMatrices(inverse, o.matrixWorld);
    const materials = Array.isArray(o.material) ? o.material : [o.material];
    const pos = o.geometry.attributes.position;
    const index = o.geometry.index;
    const groups = o.geometry.groups.length ? o.geometry.groups : [{ start: 0, count: index?.count ?? pos.count, materialIndex: 0 }];
    for (const g of groups) {
      const name = materials[g.materialIndex ?? 0]?.name ?? '';
      for (let i = g.start; i < g.start + g.count; i++) {
        v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m);
        box.expandByPoint(v);
        points.push([v.x, v.y, v.z]);
        if (!LAMP.test(name)) continue;
        const q = (v.x > 0 ? 'front' : 'rear') + (v.z < 0 ? 'L' : 'R');
        ((lamps[name] ??= {})[q] ??= new THREE.Box3()).expandByPoint(v);
      }
    }
  });
  const H = box.max.y - box.min.y, W = box.max.z - box.min.z;
  const profile: Record<string, string> = {};
  for (const zf of [0, 0.6]) for (let yf = 0.1; yf < 0.95; yf += 0.06) {
    const y = box.min.y + yf * H, z = -zf * W / 2;
    let fx = -9, rx = 9;
    for (const [px, py, pz] of points) if (Math.abs(py - y) < H * 0.03 && Math.abs(pz - z) < W * 0.06) { fx = Math.max(fx, px); rx = Math.min(rx, px); }
    profile[`z${zf} y${r(y)}`] = `front ${r(fx)} rear ${r(rx)}`;
  }
  const lens: Record<string, Record<string, string>> = {};
  for (const [name, qs] of Object.entries(lamps)) for (const [q, b] of Object.entries(qs))
    (lens[name] ??= {})[q] = `min ${b.min.toArray().map(r)} max ${b.max.toArray().map(r)}`;
  return { box: `min ${box.min.toArray().map(r)} max ${box.max.toArray().map(r)}`, lens, profile };
}

const color = 0xd0d6de;
const models: [string, () => Promise<void>, () => THREE.Group | null][] = [
  ['pickup', loadPickupTruck, () => createPickupTruck(color, createContactShadow)],
  ['cheetah', loadCheetah, () => createCheetah(color, createContactShadow)],
  ['mini', loadMiniCountryman, () => createMiniCountryman(color, createContactShadow)],
  ['civic', loadCivic, () => createCivic(color, createContactShadow)],
  ['fiesta', loadFiesta, () => createFiesta(color, createContactShadow)],
  ['kansai', loadKansaiSpirit, () => createKansaiSpirit(color, createContactShadow)],
  ['kawasaki', loadKawasakiNinja, () => createKawasakiNinja(createContactShadow)],
  ['daf', loadDafTruck, () => createDafTruck(createContactShadow)],
];
const result: Record<string, unknown> = {};
for (const [key, load, create] of models) {
  try {
    await load();
    const group = create()!;
    result[key] = { name: group.name, ...measure(group) };
  } catch (e) { result[key] = String(e); }
}
(window as any).probe = JSON.stringify(result, null, 1);
document.getElementById('out')!.textContent = 'done';
