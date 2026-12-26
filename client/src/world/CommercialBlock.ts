import * as THREE from 'three';
import { BLOCK_MODULES, PACKED_UNIT } from './CommercialBlockModules.js';

/** Frontage and depth of one block's walls as modelled, in game units. */
const MODEL_SIZE = 0.88;
/** Where the modelled front door stands, across the frontage from the block's middle. */
const DOOR_X = 0.205;
/** Height of its walls, for rooflines and the town seen from afar. */
export const COMMERCIAL_BLOCK_HEIGHT = 0.875;

export type CommercialBlockModule = keyof typeof BLOCK_MODULES;

/** A lot that merges two tiles takes two blocks along its long side, rather than stretching one. */
const copies = (length: number) => Math.max(1, Math.round(length));

/** Where the walk-in entrance belongs on this frontage: the door of its first block. */
export function commercialBlockDoor(frontage: number): number {
  const across = copies(frontage);
  return ((0.5 + DOOR_X / MODEL_SIZE) / across - 0.5) * frontage;
}

/** The blocks' parts in a unit footprint with its front on +z, its base `base` below the building's foot. */
export function layoutCommercialBlock(frontage: number, depth: number, base: number, wall: number) {
  const across = copies(frontage), back = copies(depth);
  const parts = [];
  for (let i = 0; i < across; i++) for (let k = 0; k < back; k++) {
    for (const module of Object.keys(BLOCK_MODULES) as CommercialBlockModule[]) parts.push({
      module, x: (i + 0.5) / across - 0.5, y: -base, z: (k + 0.5) / back - 0.5,
      sx: 1 / MODEL_SIZE / across, sy: 1, sz: 1 / MODEL_SIZE / back, yaw: 0,
      color: module === 'walls' ? wall : 0xffffff,
    });
  }
  return parts;
}

const modules = new Map<CommercialBlockModule, THREE.BufferGeometry>();
export function commercialBlockGeometry(module: CommercialBlockModule) {
  let geometry = modules.get(module);
  if (!geometry) modules.set(module, geometry = buildModule(module));
  return geometry.clone();
}

/** As `night` rises the shopfronts light up, and about half of the windows above them. */
export function commercialBlockMaterial(module: CommercialBlockModule, night: { value: number }) {
  const glass = module === 'windows' || module === 'shopfronts';
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: glass ? 0.12 : 0.85, metalness: glass ? 0.35 : 0,
  });
  if (!glass) return material;
  material.customProgramCacheKey = () => `cityzen-block-${module}-v2`;
  material.onBeforeCompile = shader => {
    shader.uniforms.uNight = night;
    // One roll per window: its side, column and storey, and where the block stands.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLit;\nvarying vec2 vPaneLocal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float acrossPos = abs(normal.x) > 0.5 ? position.z : position.x;
        vec2 pane = floor(vec2(acrossPos / 0.22, position.y / 0.285));
        float roll = fract(sin(dot(pane + normal.xz * 7.0 + instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        vPaneLocal = vec2(acrossPos / 0.22, position.y / 0.285);
        vLit = ${module === 'shopfronts' ? '0.68 + 0.32 * roll' : 'step(roll, 0.45) * (0.45 + 0.55 * roll)'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vLit;\nvarying vec2 vPaneLocal;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // Interior depth gradient: recessed edge vignette + ceiling-to-floor falloff
        vec2 paneUv = fract(vPaneLocal);
        float innerV = mix(0.48, 1.0, smoothstep(0.06, 0.68, paneUv.y)) * mix(0.66, 1.0, smoothstep(1.0, 0.80, paneUv.y));
        float innerH = mix(0.62, 1.0, smoothstep(0.0, 0.18, paneUv.x) * smoothstep(1.0, 0.82, paneUv.x));
        totalEmissiveRadiance += uNight * vLit * innerV * innerH * vec3(1.0, 0.68, 0.32) * 0.42;`);
  };
  return material;
}

/** Unpacks a module modelled in commercial-medium-1.pipe: flat-shaded, coloured by vertex. */
function buildModule(module: CommercialBlockModule) {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const [color, packed] of BLOCK_MODULES[module]) {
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
