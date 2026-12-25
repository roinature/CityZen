import * as THREE from 'three';

/**
 * Surface PBR maps for the street-level view: asphalt, paving concrete and
 * brick (ambientCG, CC0; see client/public/textures/street/ATTRIBUTION.txt),
 * plus plaster and dressed stone grown procedurally with Matsynth (MPL-2.0).
 *
 * The city keeps its own colours. A map is used only for its detail: its
 * colour divided by its own average (its smallest mipmap), so a red brick map
 * on a yellow-brick house gives yellow bricks, and a surface seen from far off
 * (where the mipmaps average the map out) looks exactly as it did before.
 *
 * Off (streetDetail 0) the shaders skip all of it: the overview stays as it was.
 */

export type StreetFinish = 'asphalt' | 'concrete' | 'brick' | 'plaster' | 'stone';

export interface FinishMaps {
  color: THREE.Texture;
  normal: THREE.Texture;
  rough: THREE.Texture;
}

/** 1 while the camera is at street level and the photos are drawn, else 0. Shared by every material that uses them. */
export const streetDetail = { value: 0 };

let finishes: Record<StreetFinish, FinishMaps> | null = null;

/** The maps, loaded on first use; null outside a browser page Vite serves (tests, some of which stub document). */
export function streetFinishes(): Record<StreetFinish, FinishMaps> | null {
  if (finishes || typeof document === 'undefined' || !import.meta.env) return finishes;
  const loader = new THREE.TextureLoader();
  const load = (name: string, srgb: boolean) => {
    const t = loader.load(`${import.meta.env.BASE_URL}textures/street/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    // At street level the ground is seen at a low angle: without anisotropic filtering it blurs a few metres ahead.
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const set = (name: StreetFinish): FinishMaps => ({
    color: load(`${name}_color`, true), normal: load(`${name}_normal`, false), rough: load(`${name}_rough`, false),
  });
  finishes = {
    asphalt: set('asphalt'),
    concrete: set('concrete'),
    brick: set('brick'),
    plaster: set('plaster'),
    stone: set('stone'),
  };
  return finishes;
}

/** The uniforms for `finishUniforms` names, to add to a shader's uniforms. */
export function finishUniforms(prefix: string, maps: FinishMaps | undefined): Record<string, THREE.IUniform> {
  return {
    [`${prefix}Color`]: { value: maps?.color ?? null },
    [`${prefix}Normal`]: { value: maps?.normal ?? null },
    [`${prefix}Rough`]: { value: maps?.rough ?? null },
  };
}

export const finishDeclarations = (prefix: string) =>
  `uniform sampler2D ${prefix}Color, ${prefix}Normal, ${prefix}Rough;`;

/**
 * GLSL helpers, once per shader. Expects `uniform float streetDetail;` and the
 * view-space `vViewPosition` three's lit materials declare.
 */
export const STREET_FINISH_GLSL = /* glsl */ `
  uniform float streetDetail;
  // Where a photo is read, and how that changes across the pixel. Take it with
  // finishPlace in uniform control flow (as inside "if (streetDetail > 0.5)");
  // the reads below use these gradients, so may then be made in any branch.
  struct FinishPlace { vec2 uv, dx, dy; vec3 q0, q1; };
  FinishPlace finishPlace(vec2 uv) {
    vec3 eye = -vViewPosition;
    return FinishPlace(uv, dFdx(uv), dFdy(uv), dFdx(eye), dFdy(eye));
  }
  // How much of the photo can still be made out, 1 near .. 0 where a pixel spans
  // so much of it that its mipmaps have averaged it away: from there on it is not read.
  float finishNear(FinishPlace p) {
    return 1.0 - smoothstep(0.08, 0.25, max(length(p.dx), length(p.dy)));
  }
  vec4 finishRead(sampler2D map, vec2 uv, FinishPlace p, mat2 turn) {
    return textureGrad(map, uv, turn * p.dx, turn * p.dy);
  }
  // A photo's colour relative to its own average: 1 where it is average.
  vec3 finishDetail(sampler2D map, vec2 uv, FinishPlace p, mat2 turn) {
    vec3 mean = textureLod(map, vec2(0.5), 12.0).rgb;
    return finishRead(map, uv, p, turn).rgb / max(mean, vec3(0.02));
  }
  // A second reading of a photo, at another scale and turned, blended in by a
  // slow pattern, so the repeat of one tile is not seen across a whole street.
  const mat2 FINISH_TURN = mat2(0.8, -0.6, 0.6, 0.8) * 0.61;
  float finishBlend(vec2 uv) {
    vec2 i = floor(uv * 0.35), f = fract(uv * 0.35);
    f = f * f * (3.0 - 2.0 * f);
    float a = fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453);
    float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453);
    float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453);
    return smoothstep(0.3, 0.7, mix(mix(a, b, f.x), mix(c, d, f.x), f.y));
  }
  struct Finish { vec3 detail; vec3 normal; float rough; };
  const Finish NO_FINISH = Finish(vec3(1.0), vec3(0.0, 0.0, 1.0), 0.5);
  Finish finishOne(sampler2D color, sampler2D normalMap, sampler2D rough, vec2 uv, FinishPlace p, mat2 turn) {
    vec3 n = finishRead(normalMap, uv, p, turn).xyz * 2.0 - 1.0;
    // a turned reading's normal, turned back into uv's frame
    n.xy = transpose(turn) * n.xy / 0.61;
    return Finish(finishDetail(color, uv, p, turn), n, finishRead(rough, uv, p, turn).r);
  }
  // Everything a photo set gives at p, faded out with distance (finishNear).
  // Patterns that must stay square to the wall, like brick courses, take one reading
  // (turned false): a turned second one would lay their courses aslant.
  Finish finishAt(sampler2D color, sampler2D normalMap, sampler2D rough, FinishPlace p, bool turned) {
    float near = finishNear(p);
    if (near <= 0.0) return NO_FINISH;
    const mat2 STRAIGHT = mat2(1.0);
    float w = turned ? finishBlend(p.uv) : 0.0;
    // (WebGL's GLSL has no ?: for structs, hence the ifs)
    Finish f = NO_FINISH;
    if (w < 1.0) f = finishOne(color, normalMap, rough, p.uv, p, STRAIGHT);
    if (w > 0.0) {
      Finish g = finishOne(color, normalMap, rough, FINISH_TURN * p.uv + vec2(0.37, 0.71), p, FINISH_TURN);
      f = Finish(mix(f.detail, g.detail, w), mix(f.normal, g.normal, w), mix(f.rough, g.rough, w));
    }
    return Finish(mix(vec3(1.0), f.detail, near), normalize(mix(vec3(0.0, 0.0, 1.0), f.normal, near)), mix(0.5, f.rough, near));
  }
  // A normal map read in the frame the uv runs in on screen (no tangents needed:
  // the frame comes from how uv and position change across the pixel).
  vec3 finishNormal(vec3 n, FinishPlace p, vec3 mapN) {
    vec3 q1perp = cross(p.q1, n), q0perp = cross(n, p.q0);
    vec3 T = q1perp * p.dx.x + q0perp * p.dy.x;
    vec3 B = q1perp * p.dx.y + q0perp * p.dy.y;
    float det = max(dot(T, T), dot(B, B));
    if (det == 0.0) return n;
    float s = inversesqrt(det);
    return normalize(T * (mapN.x * s) + B * (mapN.y * s) + n * mapN.z);
  }
`;
