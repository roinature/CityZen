import * as THREE from 'three';
import { PACKED_UNIT, STATION_MODULES } from './FireStationModules.js';

export type FireStationModule = keyof typeof STATION_MODULES;

/** The modules that make up the building. */
export const BUILDING_MODULES = ['walls', 'windows', 'roofs', 'service-entries', 'roof-kit', 'roof-drums'] as const;
/** The engine bay and yard, which come with the driveway. */
export const BAY_MODULES = ['bay', 'lamps', 'asphalt', 'kerb', 'paint'] as const;

/** Wall and roof colours of the model, for the station seen from afar. */
export const FIRE_STATION_WALL = 0xb8503f;
export const FIRE_STATION_ROOF = 0x737b84;

const modules = new Map<FireStationModule, THREE.BufferGeometry>();
function shared(module: FireStationModule) {
  let geometry = modules.get(module);
  if (!geometry) {
    modules.set(module, geometry = buildModule(module));
    geometry.computeBoundingBox();
  }
  return geometry;
}

export function fireStationGeometry(module: FireStationModule) {
  return shared(module).clone();
}

export function fireStationBounds(module: FireStationModule) {
  return shared(module).boundingBox!.clone();
}

/** As `night` rises the lamps brighten and about half of the windows light up. */
export function fireStationMaterial(module: FireStationModule, night: { value: number }) {
  const glass = module === 'windows';
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: glass ? 0.12 : 0.85, metalness: glass ? 0.35 : 0,
  });
  if (!glass && module !== 'lamps') return material;
  material.customProgramCacheKey = () => `cityzen-fire-station-${module}-v1`;
  material.onBeforeCompile = shader => {
    shader.uniforms.uNight = night;
    // One roll per window: its side, column and storey, and where the station stands.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 paneCentre;\nvarying float vLit;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 lot = instanceMatrix[3].xz;
        #else
          vec2 lot = vec2(0.0);
        #endif
        vec2 pane = vec2(paneCentre.x + paneCentre.z * 3.7, paneCentre.y * 5.3);
        float roll = fract(sin(dot(pane + normal.xz * 7.0 + lot, vec2(12.9898, 78.233))) * 43758.5453);
        vLit = ${glass ? 'step(roll, 0.45) * (0.6 + roll)' : '1.6'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vLit;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += ${glass ? 'uNight' : '(0.35 + 0.65 * uNight)'} * vLit * vec3(1.0, 0.65, 0.28) * 0.8;`);
  };
  return material;
}

/** Unpacks a module modelled in fire-station.pipe: flat-shaded, coloured by vertex. */
function buildModule(module: FireStationModule) {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const [color, packed] of STATION_MODULES[module]) {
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
  if (module === 'windows' || module === 'lamps') geometry.setAttribute('paneCentre', paneCentres(positions));
  return geometry;
}

/** Each pane is two right triangles, so the middle of either one's longest side is the pane's own middle. */
function paneCentres(positions: readonly number[]) {
  const centres = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 9) {
    const corner = [0, 3, 6].map(k => new THREE.Vector3().fromArray(positions, i + k));
    const sides = [0, 1, 2].map(k => [corner[k], corner[(k + 1) % 3]] as const);
    const [a, b] = sides.reduce((longest, side) =>
      side[0].distanceToSquared(side[1]) > longest[0].distanceToSquared(longest[1]) ? side : longest);
    const middle = a.clone().add(b).multiplyScalar(0.5);
    for (let k = 0; k < 9; k += 3) middle.toArray(centres, i + k);
  }
  return new THREE.BufferAttribute(centres, 3);
}
