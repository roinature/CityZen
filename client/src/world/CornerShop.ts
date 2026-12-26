import * as THREE from 'three';
import { PACKED_UNIT, SHOP_MODULES } from './CornerShopModules.js';

/** The frontage and depth the shop is modelled at, in game units; lots stretch it to fit. */
const MODEL_SIZE = 0.88;
/** Height of its walls, for rooflines and the town seen from afar. */
export const CORNER_SHOP_HEIGHT = 0.5;

export type CornerShopModule = keyof typeof SHOP_MODULES;

/** The shop's parts in a unit footprint with its front on +z, its base `base` below the building's foot. */
export function layoutCornerShop(base: number, wall: number) {
  const scale = 1 / MODEL_SIZE;
  return (Object.keys(SHOP_MODULES) as CornerShopModule[]).map(module => ({
    module, x: 0, y: -base, z: 0, sx: scale, sy: 1, sz: scale, yaw: 0, color: module === 'walls' ? wall : 0xffffff,
  }));
}

const modules = new Map<CornerShopModule, THREE.BufferGeometry>();
export function cornerShopGeometry(module: CornerShopModule) {
  let geometry = modules.get(module);
  if (!geometry) modules.set(module, geometry = buildModule(module));
  return geometry.clone();
}

/** Display windows light up as `night` rises, like the rest of the town's. */
export function cornerShopMaterial(module: CornerShopModule, night: { value: number }) {
  const glass = module === 'glass';
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: glass ? 0.12 : 0.85, metalness: glass ? 0.35 : 0,
  });
  if (glass) {
    material.customProgramCacheKey = () => 'cityzen-shop-glass-v2';
    material.onBeforeCompile = shader => {
      shader.uniforms.uNight = night;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vShopY;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShopY = clamp(position.y / 0.34, 0.0, 1.0);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vShopY;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float interiorFalloff = mix(0.48, 1.0, smoothstep(0.10, 0.72, vShopY)) * mix(0.62, 1.0, smoothstep(1.0, 0.80, vShopY));
          totalEmissiveRadiance += uNight * interiorFalloff * vec3(1.0, 0.70, 0.36) * 0.42;`);
    };
  }
  return material;
}

/** Unpacks a module modelled in corner-shop.pipe: flat-shaded, coloured by vertex. */
function buildModule(module: CornerShopModule) {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const [color, packed] of SHOP_MODULES[module]) {
    const bytes = Uint8Array.from(atob(packed as string), c => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < bytes.length; i += 2) positions.push(view.getInt16(i, true) / PACKED_UNIT);
    for (let i = 0; i < bytes.length; i += 6) colors.push(...color as number[]);
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Unshared corners, so every face gets its own normal.
  geometry.computeVertexNormals();
  return geometry;
}
