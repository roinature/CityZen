/**
 * Haussmann (Paris) apartment blocks for high-density residential lots.
 *
 * Ported from ProceduralBuildingsThreeJS's French building (MIT, see
 * THIRD_PARTY_NOTICES.md): the FR_Facade_Side layout of 3 m bays, a 4.2 m ground
 * floor, 3.2 m upper floors with balconies on the étage noble and the top floor,
 * corner piers, a cornice and a zinc mansard with dormers, built from the same
 * module kit (public/models/haussmann/kit.glb) and textures.
 *
 * Changes for a city of many buildings:
 * - full facades only on the sides that front a street; the others are plain
 *   stone party walls (a core box), still with corners, cornice and mansard;
 * - no ornamented wall detail (too many triangles), no interiors or curtains;
 * - glass is opaque and reflective, and some windows light up at night;
 * - the triplanar materials keep colour, roughness, grime and vertical
 *   darkening, but drop the sub-pixel bump.
 *
 * The kit is modelled Blender Z-up; instances are laid out in that space, as
 * the original generator does, then turned Y-up when placed in the world.
 */
import * as THREE from 'three';
import { METRES_PER_CELL } from './explore/PascalInterior.js';

const GROUND = ['G0_Ground_Window', 'G1_Ground_Door'] as const;
const UPPER = ['U0_Upper_Window', 'U1_Upper_Balcony', 'U2_Upper_ExtBalcony'] as const;
const CORNER = ['C0_Corner_Ground', 'C1_Corner_Upper', 'C2_Corner_Balcony'] as const;
const ROOF = ['R0_Mansard_Dormer', 'R1_Mansard_Plain'] as const;
const DETAIL = ['D0_Detail_Refends', 'D1_Detail_Pilasters'] as const;
/** The stone core behind the facades, and the zinc roof cap: built here, not in the kit. */
export const HAUSSMANN_CORE = 'core';
export const HAUSSMANN_CAP = 'cap';

const GROUND_HEIGHT = 4.2;
const FLOOR_HEIGHT = 3.2;
const BAY = 3;
/** Cap top above the cornice: mansard at +0.55, cap from +3.55 to +4.45. */
const ROOF_HEIGHT = 4.45;
/** The modules are 0.4 m deep; the core sits just behind their faces. */
const CORE_INSET = 0.3;

export interface HaussmannDesign {
  /** Upper floors above the ground floor, below the mansard. */
  floors: number;
  dormers: boolean;
  /** Small balconies on the floors without the continuous one. */
  exteriorBalconies: boolean;
  /** Wall detail between windows: none, rusticated (refends) or pilasters. */
  detail: -1 | 0 | 1;
}

export interface HaussmannPlacement {
  /** Centre of the footprint, in cells. */
  x: number;
  z: number;
  /** Footprint along world x and z, in cells. */
  w: number;
  d: number;
  /** Ground level, in cells. */
  y: number;
  /** Outward direction of the main (door) facade. */
  facing: readonly [number, number];
  /** Outward directions that front a street, as [dx, dz]. */
  streets: ReadonlyArray<readonly [number, number]>;
}

export interface HaussmannInstance {
  key: string;
  matrix: THREE.Matrix4;
}

/** Height from the ground to the top of the roof cap, in cells. */
export function haussmannHeight(floors: number): number {
  return (GROUND_HEIGHT + floors * FLOOR_HEIGHT + ROOF_HEIGHT) / METRES_PER_CELL;
}

/** Column-major translation × rotation about Z (Blender space). */
function placeZ(x: number, y: number, z: number, angle = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationZ(angle).setPosition(x, y, z);
}

/** FR_Facade_Side, in the side's frame: facade plane y = 0, outward −Y, x along the side. */
function facadeSide(bays: number, design: HaussmannDesign, full: boolean, door: boolean, out: HaussmannInstance[]): void {
  const { floors } = design;
  const top = GROUND_HEIGHT + floors * FLOOR_HEIGHT;
  const bayX = (i: number) => i * BAY + 2.5;
  // The continuous balcony runs along the étage noble and the top floor.
  const balconyRow = (row: number) => row === 1 || row === floors - 1;
  const push = (key: string, x: number, z: number) => out.push({ key, matrix: placeZ(x, 0, z) });

  if (full) {
    const doorBay = Math.floor(bays / 2);
    for (let i = 0; i < bays; i++) push(GROUND[door && i === doorBay ? 1 : 0], bayX(i), 0);
    for (let row = 0; row < floors; row++) {
      const z = GROUND_HEIGHT + row * FLOOR_HEIGHT;
      const key = UPPER[balconyRow(row) ? 1 : design.exteriorBalconies ? 2 : 0];
      for (let i = 0; i < bays; i++) {
        push(key, bayX(i), z);
        if (design.detail !== -1) push(DETAIL[design.detail], bayX(i), z);
      }
    }
  }
  for (let i = 0; i <= floors; i++) {
    push(CORNER[i === 0 ? 0 : balconyRow(i - 1) ? 2 : 1], 0, i === 0 ? 0 : GROUND_HEIGHT + (i - 1) * FLOOR_HEIGHT);
  }
  for (let i = 0; i < bays; i++) push('T0_Cornice', bayX(i), top);
  push('T1_Cornice_Corner', 0, top);
  for (let i = 0; i < bays; i++) push(ROOF[design.dormers ? 0 : 1], bayX(i), top + 0.55);
  push('T2_Mansard_Corner', 0, top + 0.55);
}

const BLENDER_TO_WORLD = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
/** Outward direction of each side, in the building's frame once it is turned Y-up (x, z). */
const SIDE_OUTWARD: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** Every module of one building, with world matrices (cells). */
export function layoutHaussmann(place: HaussmannPlacement, design: HaussmannDesign): HaussmannInstance[] {
  const [fx, fz] = place.facing;
  // Across the main facade, and back from it, in cells.
  const across = fx ? place.d : place.w;
  const deep = fx ? place.w : place.d;
  const baysX = Math.max(1, Math.round((across * METRES_PER_CELL - 2) / BAY));
  const baysY = Math.max(1, Math.round((deep * METRES_PER_CELL - 2) / BAY));
  const W = baysX * BAY + 2, L = baysY * BAY + 2;
  const angle = Math.atan2(fx, fz);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const fronts = (side: number) => {
    const [lx, lz] = SIDE_OUTWARD[side];
    const wx = Math.round(lx * cos + lz * sin), wz = Math.round(-lx * sin + lz * cos);
    return side === 0 || place.streets.some(([sx, sz]) => sx === wx && sz === wz);
  };

  const local: HaussmannInstance[] = [];
  const sides = [
    { bays: baysX, at: placeZ(0, 0, 0) },
    { bays: baysY, at: placeZ(W, 0, 0, Math.PI / 2) },
    { bays: baysX, at: placeZ(W, L, 0, Math.PI) },
    { bays: baysY, at: placeZ(0, L, 0, Math.PI * 1.5) },
  ];
  sides.forEach(({ bays, at }, side) => {
    const start = local.length;
    facadeSide(bays, design, fronts(side), side === 0, local);
    for (let i = start; i < local.length; i++) local[i].matrix.premultiply(at);
  });
  const top = GROUND_HEIGHT + design.floors * FLOOR_HEIGHT;
  local.push({
    key: HAUSSMANN_CORE,
    matrix: new THREE.Matrix4().makeScale(W - 2 * CORE_INSET, L - 2 * CORE_INSET, top).setPosition(W / 2, L / 2, 0),
  });
  local.push({
    key: HAUSSMANN_CAP,
    matrix: new THREE.Matrix4().makeScale(W - 2, L - 2, ROOF_HEIGHT - 3.55).setPosition(W / 2, L / 2, top + 3.55),
  });

  const world = new THREE.Matrix4().makeRotationY(angle)
    .multiply(new THREE.Matrix4().makeScale(across / W, 1 / METRES_PER_CELL, deep / L))
    .multiply(BLENDER_TO_WORLD)
    .multiply(new THREE.Matrix4().makeTranslation(-W / 2, -L / 2, 0))
    .premultiply(new THREE.Matrix4().makeTranslation(place.x, place.y, place.z));
  for (const inst of local) inst.matrix.premultiply(world);
  return local;
}

// ── Kit ─────────────────────────────────────────────────────

export interface HaussmannKit {
  modules: Map<string, Array<{ geometry: THREE.BufferGeometry; material: string }>>;
  textures: Map<string, { color: THREE.Texture; rd: THREE.Texture }>;
}

/** Faceted normals, so the four roof slopes read as planes. */
function flat(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const faceted = geometry.toNonIndexed();
  geometry.dispose();
  faceted.computeVertexNormals();
  return faceted;
}

/** A unit box on the ground and the zinc frustum, in Blender space like the kit. */
function builtModules(): HaussmannKit['modules'] {
  const core = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
  // Cone(4 vertices, r 0.7071 → 0.3889) turned 45°: a square of half-size 0.5 under one of 0.275.
  const cap = new THREE.CylinderGeometry(0.275 * Math.SQRT2, 0.5 * Math.SQRT2, 1, 4, 1)
    .rotateY(Math.PI / 4).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  return new Map([
    [HAUSSMANN_CORE, [{ geometry: core, material: 'FR_Stone' }]],
    [HAUSSMANN_CAP, [{ geometry: flat(cap), material: 'FR_Zinc' }]],
  ]);
}

const TEXTURES = ['stone', 'trim', 'zinc', 'frame', 'iron', 'door'] as const;
let pending: Promise<HaussmannKit> | undefined;

export function loadHaussmannKit(): Promise<HaussmannKit> {
  pending ??= (async () => {
    const base = `${import.meta.env.BASE_URL}models/haussmann/`;
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new THREE.TextureLoader();
    const texture = async (url: string, srgb: boolean) => {
      const t = await loader.loadAsync(url);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      return t;
    };
    const [gltf, maps] = await Promise.all([
      new GLTFLoader().loadAsync(`${base}kit.glb`),
      Promise.all(TEXTURES.flatMap(name => [texture(`${base}tex/${name}_color.jpg`, true), texture(`${base}tex/${name}_rd.png`, false)])),
    ]);
    const modules = builtModules();
    for (const node of gltf.scene.children) {
      const list: Array<{ geometry: THREE.BufferGeometry; material: string }> = [];
      node.traverse(child => {
        // Multi-material modules load as one child mesh per primitive, already module-local.
        if (child instanceof THREE.Mesh) list.push({ geometry: child.geometry, material: (child.material as THREE.Material).name });
      });
      modules.set(node.name, list);
    }
    const textures = new Map(TEXTURES.map((name, i) => [name, { color: maps[i * 2], rd: maps[i * 2 + 1] }]));
    return { modules, textures };
  })();
  return pending;
}

// ── Materials ───────────────────────────────────────────────

interface SurfaceSpec {
  tex: typeof TEXTURES[number];
  /** Texture repeats per metre. */
  scale: number;
  tint: [number, number, number];
  tintMix: number;
  rough: [number, number];
  metalness?: number;
  grime?: { ramp: [number, number, number]; mix: number };
  verticalDarken?: [number, number, number];
  zinc?: boolean;
}

/** Per-material values from FrenchBuilding.blend, as the original port has them. */
const SURFACES: Record<string, SurfaceSpec> = {
  FR_Stone: {
    tex: 'stone', scale: 0.5, tint: [0.86, 0.78, 0.64], tintMix: 0.85, rough: [0.7, 0.95],
    grime: { ramp: [0.72, 0.68, 0.62], mix: 0.8 }, verticalDarken: [0.55, 0.5, 0.45],
  },
  FR_StoneTrim: {
    tex: 'trim', scale: 0.8333, tint: [0.9, 0.83, 0.7], tintMix: 0.85, rough: [0.65, 0.9],
    grime: { ramp: [0.72, 0.68, 0.62], mix: 0.6 },
  },
  FR_Zinc: {
    tex: 'zinc', scale: 0.6667, tint: [0.2283, 0.25, 0.2826], tintMix: 1, rough: [0.45, 0.7],
    metalness: 0.15, grime: { ramp: [0.8, 0.82, 0.85], mix: 0.35 }, zinc: true,
  },
  FR_WindowFrame: { tex: 'frame', scale: 1.25, tint: [0.88, 0.86, 0.8], tintMix: 0.6, rough: [0.35, 0.55] },
  FR_Iron: { tex: 'iron', scale: 2, tint: [0.05, 0.05, 0.055], tintMix: 0.7, rough: [0.35, 0.6], metalness: 0.6 },
  FR_DoorWood: { tex: 'door', scale: 1, tint: [1, 1, 1], tintMix: 0, rough: [0.25, 0.45] },
};

const WORLD_VARYINGS = /* glsl */ `
varying vec3 vHmWorld;
varying vec3 vHmNormal;`;

const WORLD_VERTEX = /* glsl */ `
#ifdef USE_INSTANCING
  vHmWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  vHmNormal = mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal;
#else
  vHmWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vHmNormal = mat3(modelMatrix) * objectNormal;
#endif`;

function surfaceMaterial(name: string, spec: SurfaceSpec, maps: { color: THREE.Texture; rd: THREE.Texture }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ name, roughness: 1, metalness: spec.metalness ?? 0 });
  const defines = [spec.zinc && 'HM_ZINC', spec.grime && 'HM_GRIME', spec.verticalDarken && 'HM_DARKEN'].filter(Boolean) as string[];
  material.customProgramCacheKey = () => `haussmann-surface|${defines.join(',')}`;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      uHmColor: { value: maps.color },
      uHmRD: { value: maps.rd },
      uHmScale: { value: spec.scale * METRES_PER_CELL },
      uHmTint: { value: new THREE.Vector3(...spec.tint) },
      uHmTintMix: { value: spec.tintMix },
      uHmRough: { value: new THREE.Vector2(...spec.rough) },
      uHmGrime: { value: new THREE.Vector3(...(spec.grime?.ramp ?? [1, 1, 1])) },
      uHmGrimeMix: { value: spec.grime?.mix ?? 0 },
      uHmDarken: { value: new THREE.Vector3(...(spec.verticalDarken ?? [1, 1, 1])) },
    });
    shader.defines = { ...shader.defines, ...Object.fromEntries(defines.map(d => [d, ''])) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${WORLD_VARYINGS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${WORLD_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${WORLD_VARYINGS}
        uniform sampler2D uHmColor;
        uniform sampler2D uHmRD;
        uniform float uHmScale;
        uniform vec3 uHmTint;
        uniform float uHmTintMix;
        uniform vec2 uHmRough;
        uniform vec3 uHmGrime;
        uniform float uHmGrimeMix;
        uniform vec3 uHmDarken;
        vec2 hmRD;
        float hmHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float hmNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hmHash(i), hmHash(i + vec3(1, 0, 0)), f.x),
                         mix(hmHash(i + vec3(0, 1, 0)), hmHash(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(hmHash(i + vec3(0, 0, 1)), hmHash(i + vec3(1, 0, 1)), f.x),
                         mix(hmHash(i + vec3(0, 1, 1)), hmHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // World-space triplanar projection, in metres; weights |N|^4.
          vec3 n = normalize(vHmNormal);
          vec3 w = n * n; w *= w; w /= dot(w, vec3(1.0));
          vec3 p = vHmWorld * uHmScale;
          vec3 col = texture2D(uHmColor, p.zy).rgb * w.x + texture2D(uHmColor, p.xz).rgb * w.y + texture2D(uHmColor, p.xy).rgb * w.z;
          hmRD = texture2D(uHmRD, p.zy).rg * w.x + texture2D(uHmRD, p.xz).rg * w.y + texture2D(uHmRD, p.xy).rg * w.z;
          #ifdef HM_ZINC
            float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
            vec3 c = (lum / 0.0149 * 0.5 + 0.5) * uHmTint;
          #else
            vec3 c = mix(col, col * uHmTint, uHmTintMix);
          #endif
          #ifdef HM_DARKEN
            c = mix(c, c * uHmDarken, 1.0 - w.y);
          #endif
          #ifdef HM_GRIME
            // Vertical streaks of soot.
            vec3 g = vHmWorld * ${METRES_PER_CELL.toFixed(1)} * vec3(3.6, 0.21, 3.6);
            float s = (hmNoise(g) * 0.57 + hmNoise(g * 2.0) * 0.29 + hmNoise(g * 4.0) * 0.14);
            c = mix(c, c * mix(vec3(1.0), uHmGrime, clamp((s - 0.45) / 0.3, 0.0, 1.0)), uHmGrimeMix);
          #endif
          diffuseColor.rgb *= c;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(uHmRough.x, uHmRough.y, clamp(hmRD.x, 0.0, 1.0));`);
  };
  return material;
}

/** Opaque, reflective panes; at night about a third of the windows are lit. */
function glassMaterial(night: { value: number }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ name: 'FR_Glass', color: 0x6d7880, metalness: 0.85, roughness: 0.08 });
  material.customProgramCacheKey = () => 'haussmann-glass-v2';
  material.onBeforeCompile = shader => {
    shader.uniforms.uNight = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying float vHmLit;
        varying float vHmY;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vHmY = clamp(position.z / 3.2, 0.0, 1.0);
        #ifdef USE_INSTANCING
          vec3 hmAt = floor(instanceMatrix[3].xyz * 40.0);
          vHmLit = fract(sin(dot(hmAt, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        #else
          vHmLit = 0.0;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        varying float vHmLit;
        varying float vHmY;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float hmInterior = mix(0.52, 1.0, smoothstep(0.15, 0.75, vHmY)) * mix(0.68, 1.0, smoothstep(0.95, 0.78, vHmY));
        totalEmissiveRadiance += vec3(1.0, 0.70, 0.36) * 0.48 * hmInterior * uNight * step(vHmLit, 0.36) * (0.65 + 0.35 * fract(vHmLit * 7.0));`);
  };
  return material;
}

/** A fresh set of materials by kit name; the city disposes them on every rebuild. */
export function createHaussmannMaterials(kit: HaussmannKit, night: { value: number }): Map<string, THREE.Material> {
  const materials = new Map<string, THREE.Material>();
  for (const [name, spec] of Object.entries(SURFACES)) materials.set(name, surfaceMaterial(name, spec, kit.textures.get(spec.tex)!));
  materials.set('FR_Glass', glassMaterial(night));
  return materials;
}
