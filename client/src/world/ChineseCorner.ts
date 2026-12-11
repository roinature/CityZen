import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import kit from './chineseCornerKit.json' with { type: 'json' };

const GROUND = 0.34;
const FLOOR = 0.255;
const FRONT = 0.42;
const shops = ['CNK_Shop_00_Glazed', 'CNK_Shop_01_StripCurtain', 'CNK_Shop_03_ShutterHalf', 'CNK_Shop_04_OpenStall'] as const;
const awnings = ['CNK_Awn_00_BlueWhite', 'CNK_Awn_01_RedWhite', 'CNK_Awn_02_GreenWhite'] as const;
const lettering = ['CNK_Text_00', 'CNK_Text_01', 'CNK_Text_02', 'CNK_Text_03', 'CNK_Text_04', 'CNK_Text_07', 'CNK_Text_08', 'CNK_Text_09'] as const;
const windows = ['CNK_Win_00_Slide2', 'CNK_Win_01_Slide3', 'CNK_Win_02_Casement'] as const;
const shopColors = [0x34666b, 0x973d33, 0x496946, 0x30486a, 0x9e6636];
const band = 0xd6cbb6;
type KitModule = keyof typeof kit;
type Module = KitModule | 'panel' | 'tile';

export function planChineseCorner(draw: (channel: number) => number) {
  const pick = <T>(channel: number, values: readonly T[]) => values[Math.floor(draw(channel) * values.length)];
  return {
    wall: pick(0, [0xcea984, 0xbd927d, 0xb8b184, 0xc5bda8]),
    bays: pick(1, [4, 5, 6]),
    signColor: pick(2, [0x9e342b, 0x276477, 0x285b4c, 0x9e5d2f]),
    shop: Math.floor(draw(3) * shops.length),
    lobby: draw(4) < 0.5 ? -1 : 1,
    enclosed: draw(5) < 0.5 ? 0 : 1,
    sign: pick(6, ['CNK_Text_00', 'CNK_Text_01', 'CNK_Text_04', 'CNK_Text_09'] as const),
    props: draw(7) < 0.5 ? 'CNK_RoofProp_01_TankV' as const : 'CNK_RoofProp_05_Clothesline' as const,
    seed: Math.floor(draw(8) * 10000),
  };
}
export type ChineseCornerPlan = ReturnType<typeof planChineseCorner>;
export const chineseCornerDoor = (plan: ChineseCornerPlan) => (FRONT - FRONT / plan.bays) * plan.lobby;
const roofHeight = (stage: number) => GROUND + (stage + 1) * FLOOR;
export const chineseCornerHeight = (stage: number) => roofHeight(stage) + (stage === 3 ? 0.275 : 0.205);

export function layoutChineseCorner(plan: ChineseCornerPlan, stage: number) {
  const parts: { module: Module; x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number; yaw: number }[] = [];
  const put = (module: Module, x: number, y: number, z: number, sx: number, sy: number, sz: number, color = 0xffffff, yaw = 0) =>
    parts.push({ module, x, y, z, sx, sy, sz, color, yaw });
  const storeys = stage + 1, top = roofHeight(stage);
  put('panel', 0, 0, 0, 0.814, GROUND, 0.814, 0x65594d);
  for (let floor = 0; floor < storeys; floor++)
    put('tile', 0, GROUND + floor * FLOOR, 0, 0.836, FLOOR, 0.836, plan.wall);

  for (let face = 0; face < 4; face++) {
    const yaw = face * Math.PI / 2, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const street = face < 2;
    const place = (module: Module, x: number, y: number, depth: number, w: number, h: number, d: number, color = 0xffffff) =>
      put(module, x * fz + fx * depth, y, depth * fz - x * fx, w, h, d, color, yaw);
    const count = street ? plan.bays : Math.max(3, plan.bays - 1);
    const width = 0.84 / count;
    for (let bay = 0; bay < count; bay++) {
      const x = -FRONT + width * (bay + 0.5);
      const entry = face === 0 && Math.abs(x - chineseCornerDoor(plan)) < 1e-6;
      const shop = (plan.shop + bay + face * 2) % shops.length;
      const paint = shopColors[(bay + face * 2 + plan.shop) % shopColors.length];
      if (street) {
        place('tile', x + width * 0.46, 0, 0.414, width * 0.08, GROUND, 0.034, 0xa29480);
        place('tile', x - width * 0.46, 0, 0.414, width * 0.08, GROUND, 0.034, 0xa29480);
        place(entry ? 'CNK_Ent_00_Door' : shops[shop], x, 0.014, 0.422, width * 0.88, 0.237, 0.032);
        if (entry) {
          place('panel', x, 0, 0.453, width * 0.94, 0.017, 0.068, band);
        } else {
          place('panel', x, 0.258, 0.421, width * 0.92, 0.067, 0.039, paint);
          place(lettering[(plan.shop + bay + face * 3) % lettering.length], x, 0.270, 0.444, width * 0.75, 0.040, 0.005, 0xf5d8ab);
          if (shop !== 2) place(awnings[shop % awnings.length], x, 0.201, 0.430, width * 0.93, 0.054, 0.092,
            [0x4c7d9f, 0xb65c4b, 0x668257][shop % awnings.length]);
          if (shop === 3) place('CNK_ShopProp_00_Fruit', x, 0.004, 0.475, width * 0.58, 0.071, 0.056);
          if (shop === 1) place('CNK_ShopProp_01_Stools', x, 0.004, 0.477, width * 0.64, 0.041, 0.053);
        }
      }
      for (let floor = 0; floor < storeys; floor++) {
        const y = GROUND + floor * FLOOR;
        const variation = (plan.seed + bay * 13 + face * 7 + floor * 3) % 11;
        const balcony = street && (bay + face + plan.enclosed) % 3 !== 0;
        if (balcony) {
          const module = variation === 2 ? 'CNK_Balc_00_OpenRail' : variation === 5 ? 'CNK_Balc_02_Solid' : 'CNK_Balc_01_Enclosed';
          place(module, x, y + 0.029, 0.416, width * 0.88, module === 'CNK_Balc_01_Enclosed' ? 0.207 : 0.091, 0.084);
          if (module !== 'CNK_Balc_01_Enclosed')
            place('CNK_Laundry_00_Rack', x, y + 0.076, 0.469, width * 0.71, 0.091, 0.051, variation === 2 ? 0xbdc1aa : 0xba8e82);
          place('panel', x, y + 0.227, 0.457, width * 0.90, 0.015, 0.084, band);
        }
        if (!balcony || variation === 2 || variation === 5) {
          place(windows[(variation + bay) % windows.length], x, y + 0.070, 0.422, width * 0.65, 0.143, 0.020);
          place('panel', x, y + 0.065, 0.426, width * 0.73, 0.012, 0.035, band);
          if (variation % 3 === 0) place('CNK_AC_00_Std', x + width * 0.19, y + 0.025, 0.428, width * 0.36, 0.049, 0.038);
          if (variation === 4) place('CNK_Plant_00_Sill', x, y + 0.069, 0.439, width * 0.49, 0.048, 0.035);
        }
      }
    }
    place('panel', 0, GROUND - 0.014, 0.415, 0.859, 0.030, 0.039, band);
    for (let floor = 0; floor < storeys; floor++) {
      const y = GROUND + floor * FLOOR;
      place('panel', 0, y + FLOOR - 0.013, 0.415, 0.853, 0.013, 0.024, band);
      place('tile', -0.411, y, 0.418, 0.025, FLOOR, 0.023, 0xb4a08a);
    }
    place('tile', 0, top, 0.417, 0.85, 0.042, 0.024, plan.wall);
  }
  put('panel', 0, top - 0.005, 0, 0.837, 0.015, 0.837, 0x7d7772);
  const signWidth = stage === 3 ? 0.60 : 0.48;
  const signHeight = stage === 3 ? 0.124 : 0.095;
  for (const x of [-0.21, 0.21]) put('panel', x, top + 0.01, 0.29, 0.018, 0.126, 0.022, 0x5b524b);
  put('panel', 0, top + 0.078, 0.300, signWidth + 0.014, signHeight + 0.014, 0.029, 0xe4c892);
  put('panel', 0, top + 0.084, 0.312, signWidth, signHeight, 0.015, plan.signColor);
  put(plan.sign, 0, top + 0.099, 0.325, signWidth * 0.84, signHeight * 0.70, 0.009, 0xf7dab1);
  put('CNK_RoofBulk_00_Stair', -0.20, top + 0.008, -0.18, 0.245, stage === 3 ? 0.249 : 0.152, 0.253);
  put(plan.props, 0.20, top + 0.011, -0.19, 0.23, 0.144, 0.134);
  if (stage >= 2) put('CNK_RoofProp_03_Planters', 0.21, top + 0.010, 0.12, 0.20, 0.066, 0.115);
  if (stage === 3) put('CNK_RoofSmall_02_Antenna', 0.29, top + 0.012, -0.313, 0.17, 0.250, 0.14);
  return parts;
}

const colors: Record<string, number> = {
  Glass: 0x56818a, GlassFrosted: 0xaebbb6, Aluminum: 0xb9c2bd, Stainless: 0x8e9b98,
  SteelBlack: 0x3d4645, Concrete: 0xbcb19f, Band: 0xd1c6b6, PlasticDirty: 0x9b998b,
  Plastic: 0xc5c4b2, WallStucco: 0xc4b59b, PaintWhite: 0xdcd5c6, Stone: 0xbeb19b,
  Shutter: 0x848873, Wood: 0x82654f, PVC: 0xa5b7ab, RedPaper: 0xa64233, Gold: 0xd9a457,
  SignBoard: 0x814235, Emissive: 0xdcc59b, Soil: 0x695543, Leaves: 0x687d53, Fabric: 0xf1eee1,
};
const templates = new Map<Module, THREE.BufferGeometry>();
export function chineseCornerGeometry(module: Module) {
  const cached = templates.get(module);
  if (cached) return cached.clone();
  const pieces: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, tint: number, fabric = false) {
    const geometry = g.index ? g.toNonIndexed() : g;
    if (geometry !== g) g.dispose();
    const count = geometry.attributes.position.count;
    const color = new THREE.Color(tint);
    const vertexColors = new Float32Array(count * 3);
    const stripes = new Float32Array(count).fill(fabric ? 1 : 0);
    for (let i = 0; i < count; i++) color.toArray(vertexColors, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(vertexColors, 3));
    geometry.setAttribute('stripe', new THREE.BufferAttribute(stripes, 1));
    pieces.push(geometry);
  }
  if (module === 'panel' || module === 'tile') {
    add(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).deleteAttribute('normal').deleteAttribute('uv'), 0xffffff);
  } else {
    const data = kit[module];
    const bounds = new THREE.Box3().setFromArray(data.positions);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const flush = /CNK_(Balc|Awn|AC)/.test(module);
    for (const [i, index] of data.indices.entries()) {
      if (!index.length) continue;
      const g = new THREE.BufferGeometry().setIndex(index);
      g.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
      g.translate(-center.x, -bounds.min.y, -(flush ? bounds.min.z : center.z));
      g.scale(1 / size.x, 1 / size.y, 1 / size.z);
      const material = data.materials[i]?.replace('M_CN_', '');
      add(g, colors[material] ?? 0xffffff, module.startsWith('CNK_Awn') && material === 'Fabric');
    }
  }
  const geometry = mergeGeometries(pieces)!;
  pieces.forEach(piece => piece.dispose());
  geometry.computeVertexNormals();
  templates.set(module, geometry);
  return geometry.clone();
}

export function chineseCornerMaterial(kind: 'tile' | 'awning' | 'plain') {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.83 });
  mat.customProgramCacheKey = () => 'chinese-corner-' + kind;
  if (kind === 'tile') mat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 vTiles;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 p = (instanceMatrix * vec4(position, 1.)).xyz;
      vec3 n = mat3(instanceMatrix) * normal;
      vTiles = vec2(abs(n.x) > abs(n.z) ? p.z : p.x, p.y);`);
    shader.fragmentShader = 'varying vec2 vTiles;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 p = vTiles * vec2(74., 82.);
      vec2 edge = min(fract(p), 1.-fract(p));
      vec2 aa = min(fwidth(p), vec2(.45));
      vec2 fill = smoothstep(vec2(.012)-aa,vec2(.053)+aa,edge);
      float grain = fract(sin(dot(floor(p),vec2(57.1,35.2)))*2317.2);
      diffuseColor.rgb *= mix(.70,.88+grain*.23,fill.x*fill.y);`);
  };
  if (kind === 'awning') mat.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float stripe; varying float vStripe; varying float vAcross;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStripe = stripe; vAcross = position.x;');
    shader.fragmentShader = 'varying float vStripe; varying float vAcross;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float stripeColor = step(.5,fract((vAcross + .5)*6.));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78,.75,.65), stripeColor*vStripe*.85);`);
  };
  return mat;
}
