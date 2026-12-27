import * as THREE from 'three';
import type { WorksPart } from './IndustrialWorks.js';
import { PACKED_UNIT, SAWMILL_MODULES } from './SawmillModules.js';

/** Frontage and depth of the lot the sawmill was modelled for, in game units. */
const MODEL_SIZE = 0.88;
/** Where the cyclone stands on the roof, across the frontage and towards the street. */
const CYCLONE_X = 0.085, CYCLONE_Z = -0.229;
/** The yard's middle, across the frontage, and how far the board packs stand from it towards the street and back. */
const YARD_X = -0.266, PACK_Z = 0.293, PACK_DEPTH = 0.202, STACK_WIDTH = 0.32;
/** Half the depth the logs and their stakes take, and half the gap between the packs. */
const LOGS_HALF = 0.119, GAP_HALF = PACK_Z - PACK_DEPTH / 2;

export type SawmillModule = keyof typeof SAWMILL_MODULES;

/** A first-level low-density sawmill: the side of its street, its colours, and whether the mill is left of the yard. */
export interface SawmillDesign {
  facing: number;
  mirrored: boolean;
  wood: number;
  metal: number;
  accent: number;
}

/** Room for the logs between the packs: they stay round on a shallow lot, as far as there is space. */
const logScale = (deep: number) => Math.min(1, deep * GAP_HALF / LOGS_HALF);

/** The sawmill's parts in a unit footprint with its front on +z, its base `base` below the building's foot. */
export function layoutSawmill({ mirrored, wood, metal, accent }: SawmillDesign, frontage: number, depth: number, base: number) {
  const wide = frontage / MODEL_SIZE, deep = depth / MODEL_SIZE, flip = mirrored ? -1 : 1;
  const round = Math.min(1, wide, deep);
  const colors: Partial<Record<SawmillModule, number>> = { walls: wood, roof: metal, accent };
  return (Object.keys(SAWMILL_MODULES) as SawmillModule[]).map(module => {
    // Sizes in game units; the footprint's own scale is divided out again.
    const [x, z, sx, sz] = module === 'cyclone' ? [flip * CYCLONE_X * (wide - round), CYCLONE_Z * (deep - round), round, round]
      : module === 'logs' ? [0, 0, wide, logScale(deep)] : [0, 0, wide, deep];
    return {
      module, x: x / frontage, y: -base, z: z / depth, sx: sx / frontage, sy: 1, sz: sz / depth, yaw: 0,
      color: colors[module] ?? 0xffffff,
    };
  });
}

/** What stands in the yard, for collision and the town seen from afar; `fx, fz` points at the street. */
export function sawmillYard(
  { mirrored }: SawmillDesign, lot: { x: number; z: number; w: number; d: number }, [fx, fz]: readonly [number, number],
): WorksPart[] {
  const frontage = fx ? lot.d : lot.w, depth = fx ? lot.w : lot.d;
  const wide = frontage / MODEL_SIZE, deep = depth / MODEL_SIZE;
  const right = YARD_X * wide * (mirrored ? -1 : 1);
  const stack = (outward: number, long: number, h: number, color: number): WorksPart => ({
    shape: 'box', x: lot.x + fx * outward + fz * right, z: lot.z + fz * outward - fx * right, y: 0,
    w: fx ? long : STACK_WIDTH * wide, d: fx ? STACK_WIDTH * wide : long, h, color, solid: true,
  });
  return [
    stack(-PACK_Z * deep, PACK_DEPTH * deep, 0.205, 0xd9b47c),
    stack(PACK_Z * deep, PACK_DEPTH * deep, 0.205, 0xd9b47c),
    stack(0, LOGS_HALF * 2 * logScale(deep), 0.205, 0x6f5138),
  ];
}

const modules = new Map<string, THREE.BufferGeometry>();
export function sawmillGeometry(module: SawmillModule, mirrored: boolean) {
  const key = `${module}:${mirrored}`;
  let geometry = modules.get(key);
  if (!geometry) modules.set(key, geometry = buildModule(module, mirrored));
  return geometry.clone();
}

/** As `night` rises the workshop's windows and rooflights light up, more in some mills than in others. */
export function sawmillMaterial(module: SawmillModule, night: { value: number }) {
  const glass = module === 'windows';
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: glass ? 0.12 : module === 'cyclone' ? 0.5 : 0.85, metalness: glass ? 0.35 : module === 'cyclone' ? 0.1 : 0,
  });
  if (!glass) return material;
  material.customProgramCacheKey = () => 'cityzen-sawmill-windows-v1';
  material.onBeforeCompile = shader => {
    shader.uniforms.uNight = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLit;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLit = 0.35 + 0.65 * fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vLit;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uNight * vLit * vec3(1.0, 0.68, 0.32) * 0.42;`);
  };
  return material;
}

/** Unpacks a module modelled in industrial-low-1.pipe: flat-shaded, coloured by vertex. */
function buildModule(module: SawmillModule, mirrored: boolean) {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const [color, packed] of SAWMILL_MODULES[module]) {
    const bytes = Uint8Array.from(atob(packed as string), c => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < bytes.length; i += 18) {
      // A mirrored triangle runs the other way round, so that it still faces outward.
      for (const corner of mirrored ? [0, 2, 1] : [0, 1, 2]) {
        const at = (axis: number) => view.getInt16(i + corner * 6 + axis * 2, true) / PACKED_UNIT;
        positions.push(mirrored ? -at(0) : at(0), at(1), at(2));
        colors.push(...color as number[]);
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Unshared corners, so every face gets its own normal.
  geometry.computeVertexNormals();
  return geometry;
}
