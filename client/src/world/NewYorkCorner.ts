import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import kit from './nycCornerKit.json' with { type: 'json' };

export const CORNER_FRONT = 0.42;
const GROUND = 0.39, FLOOR = 0.285;
const iron = 0x333c3e;
type KitModule = keyof typeof kit;
type Module = KitModule | 'brick' | 'stone' | 'deck' | 'stairs' | 'stairs-reverse' | 'ladder' | 'tank';
export const cornerHeight = (stage: number) => GROUND + (stage + 1) * FLOOR + (stage === 3 ? 0.28 : 0.23);

export function planCorner(draw: (channel: number) => number) {
  const choose = <T>(channel: number, options: readonly T[]) => options[Math.floor(draw(channel) * options.length)];
  return {
    brick: choose(0, [0x8f4939, 0xab684e, 0xb3825e, 0x774b43]),
    stone: choose(1, [0xcabb9f, 0xcdb29b, 0xb9aa91]),
    bays: choose(2, [4, 5, 6]),
    sash: choose(3, ['SASH_0_Single', 'SASH_1_Split', 'SASH_2_Grid'] as const),
    lintel: choose(4, ['L_0_Stone', 'L_1_Brick', 'L_2_Deco'] as const),
    escape: choose(5, ['R_0_Vertical', 'R_2_Industrial'] as const),
    lobby: choose(6, [-1, 1]),
    shop: choose(7, [0, 1, 2]),
    accent: choose(8, [0x963f38, 0x426660, 0x514b66, 0x8d692d]),
    orielShift: choose(9, [-1, 0, 1]),
  };
}
export type CornerPlan = ReturnType<typeof planCorner>;
const awnings = ['SHOP_Awning_0', 'SHOP_Awning_1', 'SHOP_Awning_2'] as const;
const signs = ['TS_03', 'TS_04', 'TS_05'] as const;
export const cornerDoor = (plan: CornerPlan) => (0.42 - 0.42 / plan.bays) * plan.lobby;

export function layoutCorner(plan: CornerPlan, stage: number, side: number) {
  const parts: { module: Module; x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number; yaw: number }[] = [];
  const put = (module: Module, x: number, y: number, z: number, sx: number, sy: number, sz: number, color = 0xffffff, yaw = 0) =>
    parts.push({ module, x, y, z, sx, sy, sz, color, yaw });
  const floors = stage + 1;
  const top = GROUND + floors * FLOOR;
  const shell = (y: number, h: number) => put('brick', 0, y, 0, 0.832, h, 0.832, plan.brick);
  shell(0, GROUND);
  for (const face of [0, side]) {
    const yaw = face * Math.PI / 2, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const facePart = (module: Module, x: number, y: number, depth: number, w: number, h: number, d: number, color = 0xffffff, localYaw = 0) =>
      put(module, x * fz + fx * depth, y, depth * fz - x * fx, w, h, d, color, yaw + localYaw);
    const width = 0.84 / plan.bays;
    for (let bay = 0; bay < plan.bays; bay++) {
      const x = -0.42 + width * (bay + 0.5);
      const entry = face === 0 && Math.abs(x - cornerDoor(plan)) < 1e-6;
      const shop = (plan.shop + bay + (face === 0 ? 0 : 1)) % 3;
      const storefront = entry ? plan.stone : plan.accent;
      facePart('stone', x, 0, CORNER_FRONT, width, 0.038, 0.03, storefront);
      facePart('stone', x - width * 0.46, 0, CORNER_FRONT, width * 0.09, GROUND, 0.036, storefront);
      facePart('stone', x + width * 0.46, 0, CORNER_FRONT, width * 0.09, GROUND, 0.036, storefront);
      facePart('stone', x, 0.315, CORNER_FRONT, width * 0.91, 0.070, 0.034, storefront);
      facePart(entry || bay % 2 === 0 ? 'SHOP_Door' : 'SASH_1_Split', x, 0.044, 0.438, width * 0.87, 0.265, 0.048);
      if (!entry) {
        facePart(signs[shop], x, 0.334, 0.439, width * 0.78, 0.034, 0.005, 0xf5dec0);
        if ((shop + bay) % 3 !== 1) facePart(awnings[shop], x, 0.239, 0.435, width * 0.95, 0.075, 0.096, storefront);
      } else {
        facePart('stone', x, 0.012, 0.464, width * 0.94, 0.022, 0.078, plan.stone);
      }
    }
    facePart('CRN_Profile', 0, GROUND - 0.015, 0.405, 0.85, 0.043, 0.039, plan.stone);

    for (let floor = 0; floor < floors; floor++) {
      const y = GROUND + floor * FLOOR;
      for (let bay = 0; bay < plan.bays; bay++) {
        const x = -0.42 + width * (bay + 0.5);
        const escape = face === side && bay === (side === 1 ? 1 : plan.bays - 2);
        const oriel = !escape && bay === (face === 0 ? Math.floor(plan.bays / 2) + plan.orielShift : plan.bays - 1);
        facePart('stone', x, y + 0.043, oriel ? 0.456 : 0.430, width * 0.76, 0.019, oriel ? 0.093 : 0.036, plan.stone);
        if (oriel) {
          facePart('stone', x, y + 0.060, 0.431, width * 0.61, 0.169, 0.065, plan.stone);
          for (const flank of [-1, 1]) facePart(plan.sash, x + flank * width * 0.228, y + 0.071, 0.461,
            width * 0.27, 0.142, 0.013, 0xffffff, flank * Math.PI / 4);
          facePart(plan.sash, x, y + 0.070, 0.470, width * 0.31, 0.144, 0.013);
        } else facePart(plan.sash, x, y + 0.065, 0.427, width * 0.60, 0.163, 0.021);
        facePart(plan.lintel, x, y + 0.226, oriel ? 0.451 : 0.425, width * 0.72, 0.037, 0.035, plan.stone);
        if (escape) {
          facePart('deck', x, y + 0.042, 0.427, width * 1.30, 0.018, 0.107);
          facePart(plan.escape, x, y + 0.058, 0.431, width * 1.24, 0.078, 0.105);
          if (floor === 0) facePart('ladder', x + width * 0.42, y - 0.15, 0.525, 0.041, 0.206, 0.011);
          else facePart(floor % 2 ? 'stairs' : 'stairs-reverse', x, y - FLOOR + 0.05, 0.502, width * 1.18, FLOOR, 0.047);
        } else if (!oriel && (bay + floor + plan.shop) % 5 === 2) {
          facePart('AC_1_Split', x + width * 0.21, y + 0.059, 0.438, width * 0.35, 0.050, 0.030);
        }
      }
      if (floor === 1) facePart('stone', 0, y + FLOOR - 0.022, 0.426, 0.85, 0.017, 0.04, plan.stone);
    }
    facePart('CRN_Profile', 0, top, 0.401, 0.896, 0.058, 0.053, plan.stone);
  }

  // Additive storeys keep the street modules and the old fire escape runs at their original coordinates.
  for (let floor = 0; floor < floors; floor++) {
    const y = GROUND + floor * FLOOR;
    shell(y, FLOOR);
    for (const yaw of [-side * Math.PI / 2, Math.PI]) {
      for (const across of [-0.24, 0, 0.24])
        put(plan.sash, Math.sin(yaw) * 0.425 + Math.cos(yaw) * across, y + 0.063,
          Math.cos(yaw) * 0.425 - Math.sin(yaw) * across, 0.111, 0.145, 0.019, 0xffffff, yaw);
    }
  }
  put('stone', 0, top, 0, 0.85, 0.026, 0.85, 0x555957);
  for (const edge of [-1, 1]) {
    put('brick', edge * 0.422, top, 0, 0.027, 0.077, 0.86, plan.brick);
    put('brick', 0, top, edge * 0.422, 0.86, 0.077, 0.027, plan.brick);
  }
  if (stage === 3) {
    put('brick', -side * 0.095, top + 0.026, -0.07, 0.47, 0.231, 0.47, plan.brick);
    for (const x of [-0.23, -0.095, 0.04]) put(plan.sash, x * side, top + 0.085, 0.17, 0.092, 0.111, 0.015);
    put('stone', -side * 0.095, top + 0.251, -0.07, 0.49, 0.024, 0.49, 0x595d5d);
  }
  put('tank', side * 0.264, top + 0.025, -0.258, 0.122, 0.196, 0.122);
  return parts;
}

const materialColors: Record<string, number> = {
  NYC_Frame: 0xc9b8a5, NYC_Glass: 0x4b7079, NYC_ShopFrame: 0x4d4540, NYC_Chrome: 0xcfb288,
  NYC_AC: 0xc1c4b8, NYC_Iron: iron, NYC_Metal: 0x394343,
};
const templates = new Map<Module, THREE.BufferGeometry>();
export function cornerGeometry(module: Module) {
  const cached = templates.get(module);
  if (cached) return cached.clone();
  const pieces: THREE.BufferGeometry[] = [];
  const add = (input: THREE.BufferGeometry, tint: number) => {
    const g = input.index ? input.toNonIndexed() : input;
    if (g !== input) input.dispose();
    const color = new THREE.Color(tint);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(g);
  };
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, tint = iron, angle = 0) =>
    add(new THREE.BoxGeometry(w, h, d).rotateZ(angle).translate(x, y + h / 2, z), tint);
  if (module in kit) {
    const asset = kit[module as KitModule];
    const bounds = new THREE.Box3().setFromArray(asset.positions);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const flush = module.startsWith('SHOP_Awning') || module.startsWith('R_') || module === 'CRN_Profile';
    for (const [i, index] of asset.indices.entries()) {
      if (!index.length) continue;
      const g = new THREE.BufferGeometry().setIndex(index);
      g.setAttribute('position', new THREE.Float32BufferAttribute(asset.positions, 3));
      g.translate(-center.x, -bounds.min.y, -(flush ? bounds.min.z : center.z));
      g.scale(1 / size.x, 1 / size.y, 1 / size.z);
      add(g, materialColors[asset.materials[i]] ?? 0xffffff);
    }
  } else switch (module) {
    case 'stone': case 'brick':
      box(0, 0, 0, 1, 1, 1, 0xffffff);
      break;
    case 'deck':
      for (let i = 0; i < 9; i++) box((i - 4) / 9, 0, 0.5, 0.04, 0.36, 1);
      for (const z of [0.013, 0.97]) box(0, 0, z, 1, 0.55, 0.063);
      break;
    case 'ladder':
      for (const x of [-0.44, 0.44]) box(x, 0, 0, 0.12, 1, 0.5);
      for (let i = 0; i < 8; i++) box(0, i / 8, 0, 0.88, 0.021, 0.79);
      break;
    case 'stairs': case 'stairs-reverse': {
      const direction = module === 'stairs' ? 1 : -1;
      for (let i = 0; i < 10; i++) box(direction * (i - 4.5) / 10, i / 10, 0, 0.118, 0.021, 0.78);
      for (const z of [-0.42, 0.42]) {
        box(0, 0.53, z, 1.31, 0.028, 0.09, iron, direction * Math.PI / 4);
        box(0, 0.64, z, 1.31, 0.019, 0.07, iron, direction * Math.PI / 4);
      }
      break;
    }
    case 'tank':
      for (const x of [-0.31, 0.31]) for (const z of [-0.31, 0.31]) box(x, 0, z, 0.065, 0.42, 0.065);
      add(new THREE.CylinderGeometry(0.47, 0.47, 0.47, 14).translate(0, 0.58, 0), 0x77614b);
      for (const y of [0.37, 0.53, 0.72])
        add(new THREE.CylinderGeometry(0.48, 0.48, 0.027, 14).translate(0, y, 0), iron);
      add(new THREE.ConeGeometry(0.5, 0.14, 14).translate(0, 0.88, 0), 0x4f5553);
      break;
  }
  const geometry = mergeGeometries(pieces)!;
  pieces.forEach(g => g.dispose());
  geometry.computeVertexNormals();
  templates.set(module, geometry);
  return geometry.clone();
}

export function cornerMaterial(brick: boolean) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
  if (brick) material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 vMasonry;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 p = (instanceMatrix * vec4(position, 1.)).xyz;
      vec3 n = mat3(instanceMatrix) * normal;
      vMasonry = vec2(abs(n.x) > abs(n.z) ? p.z : p.x, p.y);`);
    shader.fragmentShader = 'varying vec2 vMasonry;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 p = vMasonry * vec2(30.,72.);
      p.x += mod(floor(p.y),2.)*.5;
      vec2 edge = min(fract(p),1.-fract(p));
      vec2 aa = min(fwidth(p),vec2(.45));
      vec2 mortar = smoothstep(vec2(.012,.03)-aa,vec2(.035,.075)+aa,edge);
      float tone = fract(sin(dot(floor(p),vec2(42.8,31.7)))*4375.2);
      diffuseColor.rgb = mix(diffuseColor.rgb*.58 + .11,diffuseColor.rgb*(.82+.34*tone),mortar.x*mortar.y);`);
  };
  return material;
}
