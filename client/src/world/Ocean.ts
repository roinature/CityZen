import * as THREE from 'three';
import { CELL_SIZE, TRUE_TERRAIN_SCALE } from '@cityzen/shared';
import { SKY_GLSL } from '../scene/skyShader.js';
import type { LightingControls } from '../scene/LightingSetup.js';
import { WakeField, type WakeHull } from './WakeField.js';
import { waterGrain } from './waterGrain.js';

/*
 * The sea in explore mode, adapted from WaterThreeJS
 * (https://github.com/achrefelouafi/WaterThreeJS, MIT): a spectral Gerstner
 * wave field with scrolling detail normals, Fresnel sky reflection, depth-
 * tinted water, sun glints, subsurface light through back-lit crests and
 * layered foam. Only the surface seen from above is kept: there is no
 * refraction pass, no screen-space reflection, no underwater view, no
 * floating bodies and no volumetric clouds.
 *
 * The shader works in metres, as the original does, and the world is one unit
 * per 50 m cell: positions are scaled up on the way in and displacements
 * scaled down on the way out, so the original's wave and foam constants are
 * kept as they are.
 *
 * Without a depth buffer of the seabed, the water column is read from a map of
 * the region's cells: 0 on land, else the distance to the nearest land cell,
 * taken as so many metres of depth per cell. The same map hides the surface
 * over land (so towns stand clear of it, even drawn flat) and stills the waves
 * along the shore.
 *
 * Round the camera a finer grid carries what boats do to the water (see
 * WakeField). Foam of every kind, the aerated water under it and the dark pool
 * beside a hull are shaded after WateryJS's offshore study
 * (https://github.com/MaxLiebscher/WateryJS, MIT).
 */

/** Metres in one world unit. */
const METRES = 1 / TRUE_TERRAIN_SCALE;
/** Where the surface rests, in world units: the height the boats float at. */
const SURFACE_Y = 0.012;
/**
 * The lowest a trough may fall, in world units: above the flat water painted
 * on the terrain beneath, which would otherwise show through it.
 */
const TROUGH_Y = 0.004;
/** Furthest shore distance stored in the cell map, in cells. */
const DIST_RANGE = 16;

export const OCEAN_LOOK = {
  windDir: new THREE.Vector2(1.0, 0.55).normalize(),
  waveCount: 20,
  baseWavelength: 150.0, // metres: the longest swell
  amplitude: 0.2,        // metres: a calm coast
  choppy: 0.5,
  dirSpread: 0.95,
  freqMul: 1.19,
  ampMul: 0.82,
  speed: 1.0,
  detailScale: 0.3,
  detailStrength: 0.12,
  clarity: 1.0,
  depthFalloff: 0.16,
  sssStrength: 0.35,
  sunGlitter: 0.35,
  roughness: 0.08,
  foamThreshold: 0.2,
  foamSoftness: 0.4,
  crestFoamStart: 1.4,
  shoreFoamWidth: 3.4,   // metres of depth over which shore foam builds
  foamCoverage: 1.0,
  foamOpacity: 0.95,
  /** Metres of depth gained per cell away from the shore. */
  depthPerCell: 6.0,
  maxDepth: 40.0,
  deepColor: new THREE.Color(0.0016, 0.032, 0.065),
  shallowColor: new THREE.Color(0.13, 0.56, 0.55),
  foamColor: new THREE.Color(0.95, 0.98, 1.0),
  sssColor: new THREE.Color(0.1, 0.52, 0.46),
  seabedColor: new THREE.Color(0.42, 0.36, 0.24),
  airColor: new THREE.Color(0.1, 0.42, 0.46),
};

/** What changes in a tropical lagoon: a long shelf of white sand under clear, quiet water. */
const LAGOON_LOOK = {
  depthPerCell: 2.4,
  shoreFoamWidth: 0.9,
  foamCoverage: 0.12,
  /** Less than real water's, or the pale horizon would hide the colour of the shallows from the beach. */
  glare: 0.25,
  clarity: 1.1,
  depthFalloff: 0.09,
  shallowColor: new THREE.Color(0.03, 0.4, 0.42),
  // Sand as it looks under a little of this water, which is paler than any sand once lit.
  seabedColor: new THREE.Color(0.2, 0.42, 0.36),
};

/* Hashing + value noise with analytic derivatives (after Inigo Quilez). */
const NOISE = /* glsl */ `
  float hash21(vec2 p){
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Returns value in .x and its 2D gradient in .yz.
  vec3 noised(vec2 x){
    vec2 p = floor(x);
    vec2 f = fract(x);
    vec2 u  = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
    float a = hash21(p + vec2(0.0, 0.0));
    float b = hash21(p + vec2(1.0, 0.0));
    float c = hash21(p + vec2(0.0, 1.0));
    float d = hash21(p + vec2(1.0, 1.0));
    float k1 = b - a;
    float k2 = c - a;
    float k3 = a - b - c + d;
    float n  = a + k1 * u.x + k2 * u.y + k3 * u.x * u.y;
    vec2  g  = du * vec2(k1 + k3 * u.y, k2 + k3 * u.x);
    return vec3(n, g);
  }

  const mat2 FBM_M = mat2(1.6, 1.2, -1.2, 1.6);

  float fbm(vec2 p, int oct){
    float amp = 0.5, sum = 0.0;
    for (int i = 0; i < 8; i++){
      if (i >= oct) break;
      sum += amp * noised(p).x;
      p = FBM_M * p;
      amp *= 0.5;
    }
    return sum;
  }
`;

/* Summed Gerstner waves with deep-water dispersion; positions in metres. */
const GERSTNER = /* glsl */ `
  #define MAX_WAVES 32

  uniform vec2  uWindDir;
  uniform float uWaveCount;
  uniform float uBaseFreq;
  uniform float uAmplitude;
  uniform float uChoppy;
  uniform float uDirSpread;
  uniform float uFreqMul;
  uniform float uAmpMul;
  uniform float uSpeed;

  struct WaveSample {
    vec3  displacement;
    vec3  normal;
    float fold;      // <0 where the surface pinches: foam
    float height;    // vertical displacement only
  };

  WaveSample sampleOcean(vec2 pos){
    vec3  disp = vec3(0.0);
    vec3  nrm  = vec3(0.0, 1.0, 0.0);
    float jxx = 1.0, jzz = 1.0, jxz = 0.0;

    float baseAngle = atan(uWindDir.y, uWindDir.x);
    float freq  = uBaseFreq;
    float amp   = uAmplitude;
    int   count = int(uWaveCount);

    for (int i = 0; i < MAX_WAVES; i++){
      if (i >= count) break;
      float fi = float(i);
      // Deterministic per-wave randomness so the field never visibly tiles.
      float r0 = hash21(vec2(fi, 1.7));
      float r1 = hash21(vec2(fi, 9.1));

      float angle = baseAngle + (r0 * 2.0 - 1.0) * uDirSpread;
      vec2  d = vec2(cos(angle), sin(angle));

      float w = freq;
      float A = amp;
      // Deep-water dispersion: phase speed ~ sqrt(g/k).
      float phase = sqrt(9.81 * w) * uSpeed;
      // Bounded steepness so crests sharpen but don't self-intersect.
      float Q = uChoppy / max(w * A * uWaveCount, 1e-3);

      float arg = w * dot(d, pos) + uTime * phase + r1 * 6.2831853;
      float s = sin(arg);
      float c = cos(arg);
      float WA = w * A;

      disp.x += Q * A * d.x * c;
      disp.z += Q * A * d.y * c;
      disp.y += A * s;

      nrm.x -= d.x * WA * c;
      nrm.z -= d.y * WA * c;
      nrm.y -= Q * WA * s;

      // Jacobian of the horizontal map: foam where it folds.
      jxx -= Q * d.x * d.x * WA * s;
      jzz -= Q * d.y * d.y * WA * s;
      jxz -= Q * d.x * d.y * WA * s;

      freq *= uFreqMul;
      amp  *= uAmpMul;
    }

    WaveSample o;
    o.displacement = disp;
    o.normal = normalize(nrm);
    o.height = disp.y;
    o.fold = jxx * jzz - jxz * jxz;
    return o;
  }
`;

const DETAIL_NORMAL = /* glsl */ `
  vec3 detailNormal(vec2 p, float t, float strength){
    vec2 g = vec2(0.0);
    float amp = 1.0;
    mat2 m = mat2(1.7, 1.1, -1.1, 1.7);
    vec2 flow = uWindDir * t * 0.6;
    for (int i = 0; i < DETAIL_OCTAVES; i++){
      vec3 n = noised(p + flow);
      g += amp * n.yz;
      p = m * p;
      flow = -flow * 0.85;
      amp *= 0.55;
    }
    return normalize(vec3(-g.x, 1.0 / max(strength, 1e-3), -g.y));
  }
`;

/* What both shaders need of the cell map. */
const CELLS = /* glsl */ `
  uniform sampler2D uCells;
  uniform vec2 uCellsOrigin;
  uniform vec2 uCellsSize;
  vec2 cellUv(vec2 xz){ return (xz - uCellsOrigin) / uCellsSize; }
`;

/* The wake field: height, foam, air and hull shade round the camera. */
const WAKES = /* glsl */ `
  uniform sampler2D uWakes;
  uniform vec2 uWakeOrigin;
  uniform float uWakeSpan;
  vec4 wakeAt(vec2 xz){
    vec2 uv = (xz - uWakeOrigin) / uWakeSpan;
    vec2 in2 = step(vec2(0.0), uv) * step(uv, vec2(1.0));
    return texture2D(uWakes, uv) * in2.x * in2.y;
  }
`;

const VERTEX = /* glsl */ `
  uniform float uTime;
  uniform vec3 uFine;       // centre and half size of the fine grid
  uniform float uMetres;
  uniform float uSurfaceY;
  uniform float uTroughY;
  ${CELLS}
  ${WAKES}
  ${NOISE}
  ${GERSTNER}

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFold;
  varying float vHeight;
  varying vec2 vCellUv;
  #include <fog_pars_vertex>

  void main(){
    vec3 worldPos = (modelMatrix * vec4(position, 1.0)).xyz;
    worldPos.y = uSurfaceY;

    // The swell dies away over the last cell before the shore.
    vec4 cells = texture2D(uCells, cellUv(worldPos.xz));
    float open = smoothstep(0.0, 1.2 / ${DIST_RANGE.toFixed(1)}, cells.g);

    WaveSample w = sampleOcean(worldPos.xz * uMetres);
    vec3 displaced = worldPos + w.displacement * (open / uMetres);
    // Wakes have real height where the grid is fine enough to show them.
    vec2 fromFine = abs(worldPos.xz - uFine.xy);
    float fine = 1.0 - smoothstep(0.75, 0.97, max(fromFine.x, fromFine.y) / uFine.z);
    if (fine > 0.0) displaced.y += wakeAt(displaced.xz).x * fine;
    displaced.y = max(displaced.y, uTroughY);

    vWorldPos = displaced;
    vNormal   = normalize(mix(vec3(0.0, 1.0, 0.0), w.normal, open));
    vFold     = mix(1.0, w.fold, open);
    vHeight   = w.height * open;
    vCellUv   = cellUv(displaced.xz);

    vec4 mvPosition = viewMatrix * vec4(displaced, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3  uSunDir;
  uniform float uNight;
  uniform vec2  uWindDir;
  uniform float uMetres;
  uniform float uDetailScale;
  uniform float uDetailStrength;
  uniform float uClarity;
  uniform float uDepthFalloff;
  uniform float uSSSStrength;
  uniform float uSunGlitter;
  uniform float uRoughness;
  uniform float uFoamThreshold;
  uniform float uFoamSoftness;
  uniform float uCrestFoamStart;
  uniform float uShoreFoamWidth;
  uniform float uFoamCoverage;
  uniform float uFoamOpacity;
  uniform float uDepthPerCell;
  uniform float uMaxDepth;
  uniform vec3  uDeepColor;
  uniform vec3  uShallowColor;
  uniform vec3  uFoamColor;
  uniform vec3  uSSSColor;
  uniform vec3  uSeabedColor;
  uniform vec3  uAirColor;
  uniform sampler2D uGrain;
  uniform float uWakeTexel;
  uniform float uIce;
  /** How much of the sky and sun the surface throws back: 1 as real water does. */
  uniform float uGlare;
  ${CELLS}
  ${WAKES}
  ${NOISE}
  ${SKY_GLSL}

  // Drifting ice: broken floes, uIce of them there. x: how much ice, y: how near its rim, z: its own shade.
  vec3 iceAt(vec2 p, float cover){
    vec2 cell = floor(p);
    float first = 9.0, second = 9.0, own = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 at = cell + vec2(float(i), float(j));
      float away = length(at + vec2(hash21(at + 3.1), hash21(at + 17.7)) - p);
      if (away < first) { second = first; first = away; own = hash21(at + 41.3); }
      else second = min(second, away);
    }
    float rim = second - first;
    float edge = max(fwidth(rim), 0.012);
    return vec3(step(own, cover) * smoothstep(0.07 - edge, 0.07 + edge, rim), 1.0 - smoothstep(0.07, 0.2, rim), fract(own * 57.0));
  }
  ${DETAIL_NORMAL}

  // Red light dies first; blue travels, but the deep still darkens.
  const vec3 ABSORB = vec3(0.45, 0.09, 0.04);

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFold;
  varying float vHeight;
  varying vec2 vCellUv;
  #include <fog_pars_fragment>

  float fresnelF(float c, float f0){
    return f0 + (1.0 - f0) * pow(clamp(1.0 - c, 0.0, 1.0), 5.0);
  }
  // GGX / Trowbridge-Reitz normal distribution: the shape of a glint.
  float dggx(float NoH, float a){
    float a2 = a * a;
    float d = (NoH * a2 - NoH) * NoH + 1.0;
    return a2 / (3.14159265 * d * d);
  }

  void main(){
    vec4 cells = texture2D(uCells, vCellUv);
    if (cells.r < 0.5) discard;
    // The water column, in metres, from how far the shore is.
    float thickness = min(cells.g * ${DIST_RANGE.toFixed(1)} * uDepthPerCell, uMaxDepth);

    vec3 sunDir = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float sunElev = clamp(sunDir.y, 0.0, 1.0);
    // By night the moon stands where the sun did, far dimmer.
    float sunLight = sunElev * mix(1.0, 0.12, uNight);
    float dist = length(cameraPosition - vWorldPos) * uMetres;
    vec2 pm = vWorldPos.xz * uMetres;

    // Base Gerstner normal + scrolling ripple cascades (coarse to capillary).
    // The finest fade with distance so the horizon doesn't shimmer.
    vec3 N = normalize(vNormal);
    float detFade = exp(-dist * 0.012);
    vec3 dN1 = detailNormal(pm * uDetailScale, uTime, 1.0);
    vec3 dN2 = detailNormal(pm * uDetailScale * 3.7 + 11.0, uTime * 1.35, 1.0);
    vec2 dsum = dN1.xz * uDetailStrength
              + dN2.xz * uDetailStrength * 0.5 * mix(0.35, 1.0, detFade);
    #ifndef OCEAN_LOW
    vec3 dN3 = detailNormal(pm * uDetailScale * 11.0 + 31.0, uTime * 1.9, 1.0);
    dsum += dN3.xz * uDetailStrength * 0.28 * detFade;
    #endif
    // The wake's own slopes, and the fine ripples of the disturbed water in it.
    vec4 wake = wakeAt(vWorldPos.xz);
    vec2 wakeSlope = vec2(
      wakeAt(vWorldPos.xz + vec2(uWakeTexel, 0.0)).x - wakeAt(vWorldPos.xz - vec2(uWakeTexel, 0.0)).x,
      wakeAt(vWorldPos.xz + vec2(0.0, uWakeTexel)).x - wakeAt(vWorldPos.xz - vec2(0.0, uWakeTexel)).x
    ) / (2.0 * uWakeTexel);
    vec2 churn = (texture2D(uGrain, pm / 7.6 - uWindDir * uTime * 0.09).xy
                + texture2D(uGrain, vec2(0.72 * pm.x + 0.69 * pm.y, 0.72 * pm.y - 0.69 * pm.x) / 2.75 + vec2(0.064, 0.113) * uTime).xy - 1.0)
               * 0.5 * smoothstep(0.02, 0.5, wake.z + wake.y * 0.5);
    N = normalize(vec3(N.x + dsum.x + churn.x - wakeSlope.x, N.y, N.z + dsum.y + churn.y - wakeSlope.y));
    vec3 Ns = N.y >= 0.0 ? N : -N;      // geometric up (points to the air)
    if (!gl_FrontFacing) {
      // Viewed from underwater looking up at the surface: Snell's window lets refracted
      // sky and sunlight filter through overhead while grazing angles reflect the deep teal.
      vec3 Ndown = -Ns;
      float cosTheta = clamp(dot(Ndown, V), 0.0, 1.0);
      // Water-to-air critical angle is ~48.6 deg (cos ~0.66); waves ripple the window rim.
      float windowMask = smoothstep(0.54, 0.80, cosTheta);
      vec3 refr = refract(-V, Ndown, 1.333);
      vec3 skyDir = length(refr) > 0.001 ? normalize(vec3(refr.x, max(abs(refr.y), 0.08), refr.z)) : vec3(0.0, 1.0, 0.0);
      vec3 skyThrough = skyRadiance(skyDir, sunDir, uNight, uTime) * vec3(0.68, 0.96, 1.0);
      float sunSpot = pow(max(dot(skyDir, sunDir), 0.0), 48.0) * sunLight * 1.4;
      float rippleSheen = pow(1.0 - cosTheta, 2.0) * (0.25 + 0.75 * abs(dsum.x + dsum.y) * 6.0);
      vec3 lightMul = vec3((0.45 + 0.55 * sunElev) * mix(1.0, 0.22, uNight));
      vec3 tirColor = mix(uDeepColor * 2.2, uShallowColor * 0.78, 0.45 + 0.35 * cosTheta) * lightMul
                    + uSSSColor * rippleSheen * sunLight * 0.45;
      vec3 underside = mix(tirColor, skyThrough + vec3(0.75, 0.97, 1.0) * sunSpot, windowMask);
      gl_FragColor = vec4(underside, 1.0);
      #include <fog_fragment>
      return;
    }
    if (dot(N, V) < 0.0) N = -N;         // shading normal faces the viewer

    // Sky reflection, with the reflected sun shattered into glitter.
    vec3 Nr = N;
    #ifndef OCEAN_LOW
    vec3 spk = detailNormal(pm * uDetailScale * 16.0, uTime * 2.5, 1.0);
    Nr = normalize(N + vec3(spk.x, 0.0, spk.z) * uSunGlitter * detFade);
    #endif
    vec3 R = reflect(-V, Nr);
    // Rays that dip below the horizon mirror back up, and none skim it: the
    // haze there is near white, and the sea would read as grey.
    R.y = max(abs(R.y), 0.06);
    vec3 reflection = skyRadiance(R, sunDir, uNight, uTime);

    float fres = fresnelF(max(dot(N, V), 0.0), 0.02);

    // Clear-water transmission: the seabed shows through, tinted and dimmed by
    // the water column. Bright turquoise over shallow sand, fading to dark
    // saturated deep.
    float light = (0.5 + 0.5 * sunElev) * mix(1.0, 0.2, uNight);
    vec3 T = exp(-(ABSORB / uClarity) * thickness);
    vec3 waterCol = mix(uShallowColor, uDeepColor, 1.0 - exp(-thickness * uDepthFalloff)) * light;
    vec3 seabed = uSeabedColor * light * (0.6 + 0.4 * sunElev);
    vec3 transmitted = seabed * T + waterCol * (1.0 - T);
    // Entrained air scatters light back out: churned water glows turquoise.
    transmitted = mix(transmitted, uAirColor * light, 1.0 - exp(-wake.z * 1.1));

    vec3 color = mix(transmitted, reflection, fres * uGlare);

    // Shoreline: a textured, advecting foam band where the water gets shallow.
    float shore = smoothstep(uShoreFoamWidth, 0.12, thickness);
    float sTex = fbm(pm * 0.5 - uWindDir * uTime * 0.6, 4);
    float shoreFoam = shore * smoothstep(0.15, 0.55, sTex);

    // Beside a hull the water mirrors its side instead of the sky.
    color *= 1.0 - 0.5 * wake.w;

    // Subsurface translucency: a glow through thin, back-lit crests.
    float back  = pow(max(dot(V, -sunDir), 0.0), 4.0);
    float crest = smoothstep(0.4, 1.8, vHeight) * max(N.y, 0.0);
    color += uSSSColor * back * crest * sunLight * uSSSStrength;

    // GGX sun glints, a little rougher in the distance so the horizon reads
    // as a soft streak instead of fireflies.
    vec3 H = normalize(V + sunDir);
    float rough = clamp(uRoughness + (1.0 - detFade) * 0.10, 0.02, 0.6);
    float D = dggx(max(dot(N, H), 0.0), rough * rough);
    float fh = fresnelF(max(dot(H, V), 0.0), 0.02);
    float sunNoL = max(dot(Ns, sunDir), 0.0);
    // Capped: the glow pass would smear thousands of tiny over-bright glints
    // into a white haze over the whole sea.
    color += vec3(1.0, 0.94, 0.82) * min(D * fh * sunNoL * 3.0 * sunLight, 1.2) * uGlare;

    // Foam: from breaking folds, whitecap crests and the shoreline band.
    float breakE = smoothstep(uFoamThreshold, uFoamThreshold - uFoamSoftness, vFold);
    float crestE = smoothstep(uCrestFoamStart, uCrestFoamStart + 1.6, vHeight);
    float wakeE = 0.75 * smoothstep(0.02, 0.085, wake.x);
    float energy = clamp((breakE + crestE * 0.7 + shoreFoam + wakeE) * uFoamCoverage, 0.0, 1.2);

    // Foam is a film on the water: long fibres drawn out down the wind, torn
    // threads across them, and bubbles up close. It rides the slopes it is on.
    vec2 m = 0.6 * pm - uWindDir * uTime * 0.25 - wakeSlope * 0.6;
    vec2 band = vec2(dot(m, uWindDir), dot(m, vec2(-uWindDir.y, uWindDir.x)));
    vec2 shear = vec2(0.58 * m.x + 0.82 * m.y, 0.82 * m.x - 0.58 * m.y);
    vec4 nB = texture2D(uGrain, m / 13.0 + vec2(0.37, 0.71));
    vec4 broad = texture2D(uGrain, shear / vec2(58.0, 24.0));
    vec2 warp = (nB.xy - 0.5) * 0.49 + (broad.xy - 0.5) * 0.68;
    vec4 nA = texture2D(uGrain, (band + warp) / vec2(39.0, 6.35));
    vec4 torn = texture2D(uGrain, (shear + warp * 0.59) / vec2(37.0, 4.24));
    vec4 nC = texture2D(uGrain, (m + warp * 0.25) / 3.2 + vec2(0.11, 0.53));
    float streak = smoothstep(0.38, 0.77, nA.z * 0.78 + nB.z * 0.22);
    float shred = smoothstep(0.32, 0.77, torn.z + 0.27 * (nB.z - 0.5));
    float fibres = 0.29 * nC.z + 0.14 * nB.z + 0.24 * nA.z + 0.28 * torn.z + 0.05 * nC.w;

    float ribbon = clamp(energy * (0.22 + 0.36 * shred + 0.28 * streak), 0.0, 1.0);
    float film = clamp(wake.y * (0.18 + 0.53 * nB.z + 0.31 * shred), 0.0, 1.0);
    float cover = 1.0 - (1.0 - ribbon) * (1.0 - film);
    // Far off a pixel covers many threads: let them blur together.
    float soft = 0.15 + 0.17 * smoothstep(30.0, 400.0, dist);
    float thr = 0.49 - (1.82 + 0.75 * film) * (fibres - 0.47);
    float foam = clamp(cover * (0.124 + 0.18 * streak)
      + smoothstep(thr - soft, thr + soft, cover) * smoothstep(0.035, 0.43, cover) * 0.68, 0.0, 1.0);

    // Ice stills the sea: little breaks white, and the open water between floes is dark.
    float icy = min(1.0, uIce * 2.0);
    foam *= 1.0 - 0.9 * icy * (1.0 - film);
    color = mix(color, color * 0.25 + vec3(0.004, 0.022, 0.035) * sunLight, icy * 0.8);

    // Foam is diffuse: shaded by the sun so it has form, thin foam translucent.
    float bubbles = 0.62 + 0.3 * nC.w + 0.34 * nC.z;
    float foamLight = (0.55 + 0.5 * max(dot(Ns, sunDir), 0.0)) * mix(1.0, 0.3, uNight);
    color = mix(color, uFoamColor * min(bubbles, 1.0) * foamLight, foam * uFoamOpacity);

    if (uIce > 0.0) {
      // Large floes with small ones in the water between them, thicker in towards the shore.
      float cover = min(1.0, uIce * (1.0 + 0.2 * smoothstep(20.0, 4.0, thickness)));
      vec3 ice = iceAt(vWorldPos.xz / 2.6, cover);
      vec3 brash = iceAt(vWorldPos.xz / 0.45 + 7.0, cover * 0.4);
      if (brash.x > ice.x) ice = brash;
      brash = iceAt(vWorldPos.xz / 0.11 + 3.0, cover * 0.4);
      if (brash.x > ice.x) ice = brash;
      float snowGrain = 0.93 + 0.14 * (texture2D(uGrain, pm / 11.0).z - 0.5) + 0.08 * (ice.z - 0.5);
      vec3 iceColor = mix(vec3(0.80, 0.86, 0.92), vec3(0.36, 0.62, 0.70), ice.y * 0.55) * snowGrain;
      color = mix(color, iceColor * (0.5 + 0.5 * sunElev) * mix(1.0, 0.2, uNight), ice.x * (1.0 - clamp(wake.y + wake.z, 0.0, 1.0)));
    }

    gl_FragColor = vec4(color, 1.0);
    #include <fog_fragment>
  }
`;

/**
 * A square grid of `segments` quads a side, `size` across, in the xz plane.
 * Vertices along its rim are gathered onto the corners of the coarser grid
 * round it, whose quads are `pitch` across, so no gap opens between the two.
 */
function fineGeometry(size: number, segments: number, pitch: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const gather = (v: number) => Math.round((v + size / 2) / pitch) * pitch - size / 2;
  for (let j = 0; j <= segments; j++) {
    for (let i = 0; i <= segments; i++) {
      if (i && j && i < segments && j < segments) continue;
      const k = j * (segments + 1) + i;
      pos.setXYZ(k, gather(pos.getX(k)), 0, gather(pos.getZ(k)));
    }
  }
  return geometry;
}

/** The same grid with a square hole `hole` across in the middle, for the far sea around the near grid. */
function ringGeometry(size: number, segments: number, hole: number): THREE.BufferGeometry {
  const step = size / segments;
  const positions = new Float32Array((segments + 1) * (segments + 1) * 3);
  for (let j = 0; j <= segments; j++) {
    for (let i = 0; i <= segments; i++) {
      positions.set([i * step - size / 2, 0, j * step - size / 2], (j * (segments + 1) + i) * 3);
    }
  }
  const indices: number[] = [];
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const cx = (i + 0.5) * step - size / 2;
      const cz = (j + 0.5) * step - size / 2;
      if (Math.abs(cx) < hole / 2 && Math.abs(cz) < hole / 2) continue;
      const a = j * (segments + 1) + i;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * The region's cells for the shader: red is 1 on water, green the distance to
 * the nearest land cell over DIST_RANGE (a 3-4 chamfer, close enough).
 */
function cellTexture(water: Uint8Array, width: number, height: number): THREE.DataTexture {
  const far = DIST_RANGE * 3;
  const dist = new Uint16Array(width * height);
  for (let i = 0; i < dist.length; i++) dist[i] = water[i] ? far : 0;
  const at = (x: number, z: number) => dist[z * width + x];
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      let d = at(x, z);
      if (x > 0) d = Math.min(d, at(x - 1, z) + 3);
      if (z > 0) d = Math.min(d, at(x, z - 1) + 3);
      if (x > 0 && z > 0) d = Math.min(d, at(x - 1, z - 1) + 4);
      if (x < width - 1 && z > 0) d = Math.min(d, at(x + 1, z - 1) + 4);
      dist[z * width + x] = d;
    }
  }
  for (let z = height - 1; z >= 0; z--) {
    for (let x = width - 1; x >= 0; x--) {
      let d = at(x, z);
      if (x < width - 1) d = Math.min(d, at(x + 1, z) + 3);
      if (z < height - 1) d = Math.min(d, at(x, z + 1) + 3);
      if (x < width - 1 && z < height - 1) d = Math.min(d, at(x + 1, z + 1) + 4);
      if (x > 0 && z < height - 1) d = Math.min(d, at(x - 1, z + 1) + 4);
      dist[z * width + x] = d;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < dist.length; i++) {
    data[i * 4] = water[i] ? 255 : 0;
    data[i * 4 + 1] = Math.min(255, Math.round((dist[i] / 3 / DIST_RANGE) * 255));
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export class Ocean {
  readonly group = new THREE.Group();
  private material: THREE.ShaderMaterial;
  private uniforms: Record<string, THREE.IUniform>;
  private wakes: WakeField;
  private fine: THREE.Mesh;
  private fineSize: number;
  private near: THREE.Mesh;
  private far: THREE.Mesh;
  /** Grid pitch of the far sea: the group snaps to it so vertices stay put as the camera moves. */
  private snap: number;
  private cells: THREE.DataTexture | null = null;
  private time = 0;
  private sunDir = new THREE.Vector3(0, 1, 0);
  private ahead = new THREE.Vector3();

  /** `low` halves the grid and drops the finest ripples and foam, for phones. */
  constructor(scene: THREE.Scene, low = false) {
    const c = OCEAN_LOOK;
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir },
      uNight: { value: 0 },
      uMetres: { value: METRES },
      uSurfaceY: { value: SURFACE_Y },
      uTroughY: { value: TROUGH_Y },
      uWindDir: { value: c.windDir.clone() },
      uWaveCount: { value: c.waveCount },
      uBaseFreq: { value: (2 * Math.PI) / c.baseWavelength },
      uAmplitude: { value: c.amplitude },
      uChoppy: { value: c.choppy },
      uDirSpread: { value: c.dirSpread },
      uFreqMul: { value: c.freqMul },
      uAmpMul: { value: c.ampMul },
      uSpeed: { value: c.speed },
      uDetailScale: { value: c.detailScale },
      uDetailStrength: { value: c.detailStrength },
      uClarity: { value: c.clarity },
      uDepthFalloff: { value: c.depthFalloff },
      uSSSStrength: { value: c.sssStrength },
      uSunGlitter: { value: c.sunGlitter },
      uRoughness: { value: c.roughness },
      uFoamThreshold: { value: c.foamThreshold },
      uFoamSoftness: { value: c.foamSoftness },
      uCrestFoamStart: { value: c.crestFoamStart },
      uShoreFoamWidth: { value: c.shoreFoamWidth },
      uFoamCoverage: { value: c.foamCoverage },
      uFoamOpacity: { value: c.foamOpacity },
      uDepthPerCell: { value: c.depthPerCell },
      uMaxDepth: { value: c.maxDepth },
      uDeepColor: { value: c.deepColor.clone() },
      uShallowColor: { value: c.shallowColor.clone() },
      uFoamColor: { value: c.foamColor.clone() },
      uSSSColor: { value: c.sssColor.clone() },
      uSeabedColor: { value: c.seabedColor.clone() },
      uAirColor: { value: c.airColor.clone() },
      uGrain: { value: null },
      uWakes: { value: null },
      uWakeOrigin: { value: new THREE.Vector2() },
      uWakeSpan: { value: 1 },
      uWakeTexel: { value: 1 },
      uIce: { value: 0 },
      uGlare: { value: 1 },
      uFine: { value: new THREE.Vector3(0, 0, 1) },
      uCells: { value: null },
      uCellsOrigin: { value: new THREE.Vector2() },
      uCellsSize: { value: new THREE.Vector2(1, 1) },
    }]);
    // merge clones values; keep the live sun vector.
    this.uniforms.uSunDir.value = this.sunDir;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: this.uniforms,
      defines: { DETAIL_OCTAVES: low ? 4 : 6, ...(low ? { OCEAN_LOW: 1 } : {}) },
      side: THREE.DoubleSide,
      fog: true,
      // Drawn in favour of the flat water painted on the terrain just beneath.
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.wakes = new WakeField(low);
    this.uniforms.uWakeSpan.value = this.wakes.span;
    this.uniforms.uWakeTexel.value = this.wakes.span / this.wakes.texels;

    // A fine grid round the camera for wakes, a dense one about it, and a coarse one to the horizon.
    const nearSize = 128 * CELL_SIZE;
    const nearSegments = low ? 128 : 256;
    this.fineSize = (low ? 16 : 24) * CELL_SIZE;
    const farSize = 2048 * CELL_SIZE;
    const farSegments = low ? 128 : 256;
    this.snap = farSize / farSegments;
    this.fine = new THREE.Mesh(fineGeometry(this.fineSize, low ? 160 : 384, nearSize / nearSegments), this.material);
    this.near = new THREE.Mesh(ringGeometry(nearSize, nearSegments, this.fineSize), this.material);
    this.far = new THREE.Mesh(ringGeometry(farSize, farSegments, nearSize), this.material);
    for (const mesh of [this.fine, this.near, this.far]) {
      mesh.frustumCulled = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
    }
    this.group.name = 'ocean';
    this.group.visible = false;
    scene.add(this.group);
  }

  /**
   * Which cells are water: `water[zi * width + xi]` is 1 for the cell at
   * (originX + xi, originZ + zi) in cells of the town on screen. Beyond the
   * map, the nearest edge cell carries on. Null clears the map, so no sea is drawn.
   */
  setWater(water: Uint8Array | null, width: number, height: number, originX: number, originZ: number): void {
    this.cells?.dispose();
    this.cells = water ? cellTexture(water, width, height) : null;
    this.uniforms.uCells.value = this.cells;
    (this.uniforms.uCellsOrigin.value as THREE.Vector2).set(originX * CELL_SIZE, originZ * CELL_SIZE);
    (this.uniforms.uCellsSize.value as THREE.Vector2).set(width * CELL_SIZE, height * CELL_SIZE);
    this.wakes.reset();
    if (water) this.uniforms.uGrain.value = waterGrain();
    else this.group.visible = false;
  }

  /**
   * The climate's sea, both 0–1: the share of it under drifting ice, and how
   * far the shore shelves off as a clear lagoon over pale sand. Both damp the swell.
   */
  setClimate({ seaIce, lagoon }: { seaIce: number; lagoon: number }): void {
    const u = this.uniforms, c = OCEAN_LOOK;
    const toward = (open: number, still: number) => open + (still - open) * lagoon;
    u.uIce.value = seaIce;
    u.uAmplitude.value = c.amplitude * (1 - seaIce * 0.8) * toward(1, 0.65);
    u.uDepthPerCell.value = toward(c.depthPerCell, LAGOON_LOOK.depthPerCell);
    u.uShoreFoamWidth.value = toward(c.shoreFoamWidth, LAGOON_LOOK.shoreFoamWidth);
    u.uFoamCoverage.value = toward(c.foamCoverage, LAGOON_LOOK.foamCoverage);
    u.uGlare.value = toward(1, LAGOON_LOOK.glare);
    u.uClarity.value = toward(c.clarity, LAGOON_LOOK.clarity);
    u.uDepthFalloff.value = toward(c.depthFalloff, LAGOON_LOOK.depthFalloff);
    u.uShallowColor.value.lerpColors(c.shallowColor, LAGOON_LOOK.shallowColor, lagoon);
    u.uSeabedColor.value.lerpColors(c.seabedColor, LAGOON_LOOK.seabedColor, lagoon);
  }

  setVisible(visible: boolean): void {
    const show = visible && !!this.cells;
    if (show !== this.group.visible) this.wakes.reset();
    this.group.visible = show;
  }

  /** A vessel under way: its bow wave, wake and foam are drawn from the next update on. */
  stir(hull: WakeHull): void {
    if (this.group.visible) this.wakes.stir(hull);
  }

  /** Whether the sea itself draws the wake of a boat at this point. */
  drawsWakeAt(x: number, z: number): boolean {
    return this.group.visible && this.wakes.covers(x, z);
  }

  isVisible(): boolean {
    return this.group.visible;
  }

  /** Advance the waves and keep the grid under the camera. Call once per frame. */
  update(dt: number, camera: THREE.Camera, lighting: LightingControls, renderer: THREE.WebGLRenderer): void {
    if (!this.group.visible || !this.cells) return;
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.uniforms.uNight.value = lighting.getNight();
    lighting.getSunDir(this.sunDir);
    const snap = this.snap;
    this.group.position.x = Math.round(camera.position.x / snap) * snap;
    this.group.position.z = Math.round(camera.position.z / snap) * snap;
    this.uniforms.uFine.value.set(this.group.position.x, this.group.position.z, this.fineSize / 2);

    // From high up, the water in view lies ahead of the camera rather than under it.
    camera.getWorldDirection(this.ahead).setY(0);
    const reach = Math.min(this.wakes.span, Math.max(0, camera.position.y - 1) * 1.2);
    this.wakes.update(renderer, dt, camera.position.x + this.ahead.x * reach, camera.position.z + this.ahead.z * reach,
      { map: this.cells, origin: this.uniforms.uCellsOrigin.value, size: this.uniforms.uCellsSize.value });
    this.uniforms.uWakes.value = this.wakes.texture;
    (this.uniforms.uWakeOrigin.value as THREE.Vector2).copy(this.wakes.origin);
  }

  /**
   * Height of the surface at a point, in world units: the vertical part of the
   * wave sum, with the same shore stilling and trough floor as the vertex shader.
   */
  heightAt(x: number, z: number): number {
    const u = this.uniforms;
    const wind = u.uWindDir.value as THREE.Vector2;
    const baseAngle = Math.atan2(wind.y, wind.x);
    const px = x * METRES, pz = z * METRES;
    let freq = u.uBaseFreq.value as number;
    let amp = u.uAmplitude.value as number;
    const count = u.uWaveCount.value as number;
    let h = 0;
    for (let i = 0; i < count; i++) {
      const r0 = hash21(i, 1.7);
      const r1 = hash21(i, 9.1);
      const angle = baseAngle + (r0 * 2 - 1) * (u.uDirSpread.value as number);
      const phase = Math.sqrt(9.81 * freq) * (u.uSpeed.value as number);
      const arg = freq * (Math.cos(angle) * px + Math.sin(angle) * pz) + this.time * phase + r1 * 6.2831853;
      h += amp * Math.sin(arg);
      freq *= u.uFreqMul.value as number;
      amp *= u.uAmpMul.value as number;
    }
    const origin = u.uCellsOrigin.value as THREE.Vector2;
    const size = u.uCellsSize.value as THREE.Vector2;
    let open = 1;
    if (this.cells) {
      const { data, width, height } = this.cells.image as { data: Uint8Array; width: number; height: number };
      const fx = (x - origin.x) / size.x * width - 0.5;
      const fz = (z - origin.y) / size.y * height - 0.5;
      const x0 = Math.floor(fx), z0 = Math.floor(fz);
      const sample = (ix: number, iz: number) => data[(Math.max(0, Math.min(height - 1, iz)) * width + Math.max(0, Math.min(width - 1, ix))) * 4 + 1] / 255;
      const a = fx - x0, b = fz - z0;
      const near = sample(x0, z0) * (1 - a) + sample(x0 + 1, z0) * a;
      const far = sample(x0, z0 + 1) * (1 - a) + sample(x0 + 1, z0 + 1) * a;
      const t = Math.max(0, Math.min(1, (near * (1 - b) + far * b) / (1.2 / DIST_RANGE)));
      open = t * t * (3 - 2 * t);
    }
    return Math.max(TROUGH_Y, SURFACE_Y + h * open / METRES);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.fine.geometry.dispose();
    this.near.geometry.dispose();
    this.wakes.dispose();
    this.far.geometry.dispose();
    this.material.dispose();
    this.cells?.dispose();
    this.cells = null;
  }
}

const fract = (v: number) => v - Math.floor(v);

/** The shader's hash21, exactly, so the CPU height matches the surface drawn. */
function hash21(a: number, b: number): number {
  let px = fract(a * 123.34);
  let py = fract(b * 456.21);
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d;
  py += d;
  return fract(px * py);
}
