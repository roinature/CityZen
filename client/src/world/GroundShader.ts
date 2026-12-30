import * as THREE from 'three';

/*
 * Procedural ground shading, adapted from Soil Studio
 * (https://github.com/achrefelouafi/GrassSystemThreeJS, MIT).
 *
 * World-space noise breaks up the flat ground texture: broad dry/rich tone
 * patches, darker and glossier damp hollows, and a gentle relief that only
 * bends the shading normals. Nothing is displaced, so roads, zone pads and the
 * ground-plane raycast stay flat. Soil Studio's moss and dry cracks are left
 * out: they need texture sets and several Worley taps per pixel, which is too
 * much for phones rendering the whole plot.
 *
 * One world unit is one grid cell, so the scales below are per cell.
 */

/** Show the grain of grass on every ground, or for bare land only a trace of it. */
export function setGroundGrassy(grassy: boolean): void {
  grassAmount.value = grassy ? 1.5 : 0.3;
}

export interface GroundShaderOptions {
  /** Tone-variation frequency; smaller is broader patches. */
  toneScale?: number;
  /** Dry/rich contrast of the tone patches. */
  toneAmount?: number;
  /** 0 is dry everywhere, 1 is damp everywhere. */
  moisture?: number;
  /** Damp-patch frequency. */
  moistScale?: number;
  /** How dark damp ground gets (1 is no change). */
  wetDarken?: number;
  /** Roughness of damp ground. Only affects standard materials. */
  wetRoughness?: number;
  /** Relief frequency for the shading normals. */
  reliefScale?: number;
  /** How strongly the relief tilts the shading. */
  reliefStrength?: number;
  /** Pans every noise field, so neighbouring planes need not match. */
  seed?: THREE.Vector2;
}

/** Cells that one copy of the grass covers. */
const GRASS_CELLS = 1.7;
/** How strongly the grass shows, shared by every ground: sand has only a little of its grain. */
const grassAmount = { value: 1.5 };
let grassTexture: THREE.DataTexture | undefined;

/**
 * Tufts of grass seen from above, as light and shade around mid grey, that
 * tile. One copy serves every ground, and it is made without a canvas.
 */
function grassDetail(): THREE.DataTexture {
  if (grassTexture) return grassTexture;
  const size = 256;
  const values = new Float32Array(size * size).fill(0.5);
  let seed = 90127;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 9000; i++) {
    let x = random() * size, z = random() * size;
    const angle = random() * Math.PI * 2;
    const length = 4 + random() * 9;
    const light = (random() - 0.5) * 0.5;
    // Each blade is dark at its root and catches the light at its tip.
    for (let step = 0; step < length; step++) {
      const at = (Math.floor(z) & (size - 1)) * size + (Math.floor(x) & (size - 1));
      const shade = 0.5 + light + (step / length - 0.55) * 0.45;
      values[at] += (shade - values[at]) * 0.7;
      x += Math.cos(angle);
      z += Math.sin(angle);
    }
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const data = new Uint8Array(size * size * 4);
  values.forEach((value, i) => data.fill(Math.min(255, Math.max(0, (value - mean + 0.5) * 255)), i * 4, i * 4 + 4));
  grassTexture = new THREE.DataTexture(data, size, size);
  grassTexture.wrapS = grassTexture.wrapT = THREE.RepeatWrapping;
  grassTexture.magFilter = THREE.LinearFilter;
  grassTexture.minFilter = THREE.LinearMipmapLinearFilter;
  grassTexture.generateMipmaps = true;
  grassTexture.anisotropy = 8;
  grassTexture.needsUpdate = true;
  return grassTexture;
}

export type GroundUniforms = ReturnType<typeof createGroundUniforms>;

function createGroundUniforms(options: GroundShaderOptions) {
  return {
    uGroundToneScale: { value: options.toneScale ?? 0.06 },
    uGroundToneAmount: { value: options.toneAmount ?? 0.12 },
    uGroundMoisture: { value: options.moisture ?? 0.25 },
    uGroundMoistScale: { value: options.moistScale ?? 0.09 },
    uGroundWetDarken: { value: options.wetDarken ?? 0.9 },
    uGroundWetRoughness: { value: options.wetRoughness ?? 0.55 },
    uGroundReliefScale: { value: options.reliefScale ?? 0.18 },
    uGroundReliefStrength: { value: options.reliefStrength ?? 0.12 },
    uGroundGrass: { value: grassDetail() },
    uGroundGrassAmount: grassAmount,
    uGroundSeed: { value: options.seed?.clone() ?? new THREE.Vector2(8.3, 2.1) },
  };
}

const GROUND_FUNCTIONS = /* glsl */ `
varying vec3 vGroundWorldPos;
uniform float uGroundToneScale;
uniform float uGroundToneAmount;
uniform float uGroundMoisture;
uniform float uGroundMoistScale;
uniform float uGroundWetDarken;
uniform float uGroundWetRoughness;
uniform float uGroundReliefScale;
uniform float uGroundReliefStrength;
uniform vec2 uGroundSeed;
uniform sampler2D uGroundGrass;
uniform float uGroundGrassAmount;

// Ashima 2D simplex noise.
vec3 groundPermute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float groundSnoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                     -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = groundPermute(groundPermute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x  = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

// Three octaves instead of Soil Studio's five: the far octaves are sub-pixel
// from the city camera, and this runs on every ground pixel.
float groundFbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    value += amp * groundSnoise(p);
    p *= 2.0;
    amp *= 0.5;
  }
  return value;
}

float groundRelief(vec2 xz) {
  return groundFbm(xz * uGroundReliefScale + uGroundSeed + 31.0);
}
`;

/**
 * Add the procedural ground shading to a Standard or Lambert material. The
 * material keeps its map, lighting, shadows and fog. Returns the uniforms so
 * callers can tune them live, for example moisture after rain.
 */
export function applyGroundShader(
  material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  options: GroundShaderOptions = {},
): GroundUniforms {
  const uniforms = createGroundUniforms(options);
  material.customProgramCacheKey = () => `cityzen-ground-v3-${material.type}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGroundWorldPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGroundWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${GROUND_FUNCTIONS}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 groundXZ = vGroundWorldPos.xz;

        // Broad dry/rich tone patches, centred on 1 so the average colour holds.
        float groundTone = groundFbm(groundXZ * uGroundToneScale + uGroundSeed);
        diffuseColor.rgb *= 1.0 + uGroundToneAmount * groundTone;

        // Damp hollows: coverage 0 is dry everywhere, 1 is damp everywhere.
        float groundWetN = groundFbm(groundXZ * uGroundMoistScale + uGroundSeed + 17.0) * 0.5 + 0.5;
        float groundWetEdge = 0.12;
        float groundWetT = mix(1.0 + groundWetEdge, -groundWetEdge, uGroundMoisture);
        float groundWet = smoothstep(groundWetT - groundWetEdge, groundWetT + groundWetEdge, groundWetN);
        diffuseColor.rgb *= mix(1.0, uGroundWetDarken, groundWet);

        // Grass at two sizes, so neither repeats visibly; mipmaps fade it out with
        // distance. Not on the sea, the one ground more blue than green.
        float groundGrass = texture2D(uGroundGrass, groundXZ / ${GRASS_CELLS.toFixed(2)}).r * 0.6
          + texture2D(uGroundGrass, groundXZ.yx / ${(GRASS_CELLS * 4.3).toFixed(2)}).r * 0.4 - 0.5;
        diffuseColor.rgb *= 1.0 + groundGrass * uGroundGrassAmount * step(diffuseColor.b, diffuseColor.g);`)
      // Absent from Lambert, where this replace does nothing.
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, uGroundWetRoughness, groundWet);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Tilt the shading as if the ground had soft mounds, without moving it.
          float e = 0.5;
          float h0 = groundRelief(groundXZ);
          vec2 grad = vec2(groundRelief(groundXZ + vec2(e, 0.0)) - h0,
                           groundRelief(groundXZ + vec2(0.0, e)) - h0) / e;
          // Tilt the real surface normal (in world space, so raised ground keeps
          // its slope) by the mound gradient. The 0.6 keeps the plot as bright
          // as the countryside around it.
          vec3 worldNormal = (vec4(normal, 0.0) * viewMatrix).xyz;
          worldNormal += 0.6 * uGroundReliefStrength * vec3(-grad.x, 0.0, -grad.y);
          normal = normalize((viewMatrix * vec4(worldNormal, 0.0)).xyz);
        }`);
  };
  material.needsUpdate = true;
  return uniforms;
}
