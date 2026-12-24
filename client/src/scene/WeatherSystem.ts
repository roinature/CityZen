import * as THREE from 'three';
import type { CropSeason } from '@cityzen/shared';

export type WeatherKind =
  | 'clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'rain'
  | 'storm'
  | 'fog'
  | 'snow';

export const WEATHER_KINDS: readonly WeatherKind[] = [
  'clear',
  'partly-cloudy',
  'overcast',
  'rain',
  'storm',
  'fog',
  'snow',
];

export interface WeatherMeta {
  kind: WeatherKind;
  icon: string;
  label: string;
}

export const WEATHER_INFO: Record<WeatherKind, WeatherMeta> = {
  'clear': { kind: 'clear', icon: '☀️', label: 'Clear' },
  'partly-cloudy': { kind: 'partly-cloudy', icon: '⛅', label: 'Cloudy' },
  'overcast': { kind: 'overcast', icon: '☁️', label: 'Overcast' },
  'rain': { kind: 'rain', icon: '🌧️', label: 'Rain' },
  'storm': { kind: 'storm', icon: '⛈️', label: 'Storm' },
  'fog': { kind: 'fog', icon: '🌫️', label: 'Fog' },
  'snow': { kind: 'snow', icon: '❄️', label: 'Snow' },
};

export interface WeatherParams {
  cloudCover: number;
  cloudDarkness: number;
  rainIntensity: number;
  snowIntensity: number;
  fogDensity: number;
  sunMultiplier: number;
  ambientTint: [number, number, number];
  skyDesaturation: number;
  lightningFlash: number;
  windSpeed: number;
}

export const WEATHER_PRESETS: Record<WeatherKind, Readonly<WeatherParams>> = {
  'clear': {
    cloudCover: 0.14,
    cloudDarkness: 0.04,
    rainIntensity: 0,
    snowIntensity: 0,
    fogDensity: 0,
    sunMultiplier: 1.0,
    ambientTint: [1.0, 1.0, 1.0],
    skyDesaturation: 0.0,
    lightningFlash: 0,
    windSpeed: 0.65,
  },
  'partly-cloudy': {
    cloudCover: 0.50,
    cloudDarkness: 0.14,
    rainIntensity: 0,
    snowIntensity: 0,
    fogDensity: 0.08,
    sunMultiplier: 0.88,
    ambientTint: [0.97, 0.98, 1.0],
    skyDesaturation: 0.12,
    lightningFlash: 0,
    windSpeed: 0.95,
  },
  'overcast': {
    cloudCover: 0.86,
    cloudDarkness: 0.46,
    rainIntensity: 0,
    snowIntensity: 0,
    fogDensity: 0.24,
    sunMultiplier: 0.48,
    ambientTint: [0.84, 0.88, 0.95],
    skyDesaturation: 0.58,
    lightningFlash: 0,
    windSpeed: 1.25,
  },
  'rain': {
    cloudCover: 0.90,
    cloudDarkness: 0.66,
    rainIntensity: 0.78,
    snowIntensity: 0,
    fogDensity: 0.44,
    sunMultiplier: 0.34,
    ambientTint: [0.74, 0.81, 0.92],
    skyDesaturation: 0.74,
    lightningFlash: 0,
    windSpeed: 1.85,
  },
  'storm': {
    cloudCover: 0.96,
    cloudDarkness: 0.84,
    rainIntensity: 1.0,
    snowIntensity: 0,
    fogDensity: 0.56,
    sunMultiplier: 0.22,
    ambientTint: [0.64, 0.71, 0.84],
    skyDesaturation: 0.84,
    lightningFlash: 0,
    windSpeed: 2.75,
  },
  'fog': {
    cloudCover: 0.62,
    cloudDarkness: 0.28,
    rainIntensity: 0,
    snowIntensity: 0,
    fogDensity: 0.92,
    sunMultiplier: 0.44,
    ambientTint: [0.88, 0.91, 0.95],
    skyDesaturation: 0.72,
    lightningFlash: 0,
    windSpeed: 0.45,
  },
  'snow': {
    cloudCover: 0.84,
    cloudDarkness: 0.26,
    rainIntensity: 0,
    snowIntensity: 0.92,
    fogDensity: 0.48,
    sunMultiplier: 0.58,
    ambientTint: [0.90, 0.94, 1.0],
    skyDesaturation: 0.54,
    lightningFlash: 0,
    windSpeed: 1.1,
  },
};

/**
 * Seasonal weather probability weights.
 * Snow only occurs naturally in winter; summer skews clear/partly-cloudy;
 * spring and autumn bring more rain, overcast, and fog.
 */
export const SEASON_WEATHER_WEIGHTS: Record<CropSeason, Readonly<Record<WeatherKind, number>>> = {
  spring: {
    'clear': 0.22,
    'partly-cloudy': 0.30,
    'overcast': 0.16,
    'rain': 0.20,
    'storm': 0.07,
    'fog': 0.05,
    'snow': 0.0,
  },
  summer: {
    'clear': 0.42,
    'partly-cloudy': 0.34,
    'overcast': 0.08,
    'rain': 0.07,
    'storm': 0.07,
    'fog': 0.02,
    'snow': 0.0,
  },
  autumn: {
    'clear': 0.16,
    'partly-cloudy': 0.24,
    'overcast': 0.22,
    'rain': 0.18,
    'storm': 0.08,
    'fog': 0.12,
    'snow': 0.0,
  },
  winter: {
    'clear': 0.15,
    'partly-cloudy': 0.20,
    'overcast': 0.22,
    'rain': 0.06,
    'storm': 0.02,
    'fog': 0.10,
    'snow': 0.25,
  },
};

export function pickSeasonalWeather(
  season: CropSeason,
  rng: () => number = Math.random,
): WeatherKind {
  const weights = SEASON_WEATHER_WEIGHTS[season];
  let total = 0;
  for (const k of WEATHER_KINDS) total += weights[k];
  let roll = rng() * total;
  for (const k of WEATHER_KINDS) {
    roll -= weights[k];
    if (roll <= 0) return k;
  }
  return 'partly-cloudy';
}

function cloneParams(p: Readonly<WeatherParams>): WeatherParams {
  return {
    cloudCover: p.cloudCover,
    cloudDarkness: p.cloudDarkness,
    rainIntensity: p.rainIntensity,
    snowIntensity: p.snowIntensity,
    fogDensity: p.fogDensity,
    sunMultiplier: p.sunMultiplier,
    ambientTint: [p.ambientTint[0], p.ambientTint[1], p.ambientTint[2]],
    skyDesaturation: p.skyDesaturation,
    lightningFlash: p.lightningFlash,
    windSpeed: p.windSpeed,
  };
}

/** Deterministic PRNG for building static cloud/precipitation GPU buffers. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const noopRaycast = () => {};

/** Exponential smoothing time constant (seconds) for weather transitions. */
const TRANSITION_TAU = 5.5;
const AUTO_MIN_HOLD_SEC = 75;
const AUTO_MAX_HOLD_SEC = 135;
const LIGHTNING_MIN_INTERVAL_SEC = 4.5;
const LIGHTNING_MAX_INTERVAL_SEC = 13.0;
const LIGHTNING_DECAY_TAU = 0.16;

export interface WeatherUpdateContext {
  camera: THREE.Camera;
  /** Target point the overview camera looks at (used as anchor in overview). */
  focusTarget: THREE.Vector3;
  /** 0 in city overview .. 1 at street level (from SceneManager.getCloseness()). */
  closeness: number;
  /** 0 day .. 1 night (from LightingControls.getNight()). */
  night: number;
  /** 0 .. 1 sunrise/sunset warmth. */
  golden: number;
  /** Current crop season for auto weather weighting. */
  season: CropSeason;
  /** True when player is inside a building (suppresses precipitation & exterior fog). */
  indoors: boolean;
}

export interface WeatherLightingSnapshot {
  cloudCover: number;
  cloudDarkness: number;
  sunMultiplier: number;
  ambientTintR: number;
  ambientTintG: number;
  ambientTintB: number;
  skyDesaturation: number;
  lightningFlash: number;
}

const CLOUD_VERTEX = /* glsl */ `
  attribute vec3 aClusterCenter;
  attribute vec3 aPuffOffset;
  attribute vec3 aPuffScale;
  attribute float aThreshold;

  uniform float uTime;
  uniform vec2 uWind;
  uniform vec3 uAnchor;
  uniform float uTileSize;
  uniform float uCloudCover;
  uniform float uAltitude;
  uniform float uCloseness;

  varying vec3 vNormal;
  varying float vLocalY;
  varying float vFade;

  void main() {
    // Visibility of this cluster scales smoothly with uCloudCover
    float appear = smoothstep(aThreshold - 0.14, aThreshold + 0.12, uCloudCover);

    // Wrap cluster center around uAnchor on XZ so clouds endlessly drift over the active view
    vec2 drift = uWind * uTime;
    vec2 rel = mod(aClusterCenter.xz + drift - uAnchor.xz + uTileSize * 0.5, uTileSize) - uTileSize * 0.5;
    float dist = length(rel);

    // Soft edge fade near tile boundary so clouds never pop in or out
    float edgeFade = 1.0 - smoothstep(uTileSize * 0.36, uTileSize * 0.49, dist);

    // In city overview (uCloseness ~ 0), keep clouds softly translucent over the town center
    // and fuller across the skyline & harbor so the city stays readable while clouds are clearly visible.
    float overviewCenterClear = mix(0.45 + 0.55 * smoothstep(10.0, 34.0, dist), 1.0, uCloseness);

    float scaleMul = appear * mix(0.75, 1.18, uCloudCover) * mix(0.68, 1.0, uCloseness);
    vec3 localPos = position * aPuffScale * scaleMul + aPuffOffset * scaleMul;
    vec3 worldPos = vec3(uAnchor.x + rel.x, uAltitude + aClusterCenter.y, uAnchor.z + rel.y) + localPos;

    vNormal = normalize(normal / max(aPuffScale, vec3(0.01)));
    vLocalY = clamp((position.y + 1.0) * 0.5, 0.0, 1.0);
    vFade = appear * edgeFade * overviewCenterClear;

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const CLOUD_FRAGMENT = /* glsl */ `
  uniform vec3 uLitColor;
  uniform vec3 uShadeColor;
  uniform vec3 uSunDir;
  uniform float uOpacity;
  uniform float uLightning;

  varying vec3 vNormal;
  varying float vLocalY;
  varying float vFade;

  void main() {
    float alpha = vFade * uOpacity;
    if (alpha < 0.01) discard;

    vec3 n = normalize(vNormal);
    float sunWrap = clamp(dot(n, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
    float topShade = clamp(vLocalY * 0.65 + sunWrap * 0.35, 0.0, 1.0);
    vec3 col = mix(uShadeColor, uLitColor, smoothstep(0.12, 0.92, topShade));

    // Storm lightning illuminates cloud undersides from within
    col += vec3(0.78, 0.87, 1.0) * uLightning * (0.45 + 0.55 * (1.0 - vLocalY));

    gl_FragColor = vec4(col, alpha);
  }
`;

const RAIN_VERTEX = /* glsl */ `
  attribute vec3 aSeed;
  attribute vec2 aCorner;
  attribute float aPhase;

  uniform float uTime;
  uniform vec3 uAnchor;
  uniform vec3 uBoxSize;
  uniform vec2 uWind;
  uniform float uFallSpeed;
  uniform float uStreakLength;
  uniform float uStreakWidth;
  uniform float uIntensity;

  varying vec2 vUv;
  varying float vAlpha;

  void main() {
    // Only render the fraction of streaks matching current rain intensity
    float vis = step(aPhase, uIntensity);
    float speedMul = 0.82 + 0.36 * fract(aPhase * 13.37);

    vec3 vel = vec3(uWind.x, -uFallSpeed, uWind.y) * speedMul;
    vec3 p = fract(aSeed + (vel * uTime - uAnchor) / uBoxSize);
    vec3 center = (p - 0.5) * uBoxSize + uAnchor;

    vec3 streakDir = normalize(vel);
    vec3 viewDir = normalize(cameraPosition - center);
    vec3 right = normalize(cross(streakDir, viewDir) + vec3(0.0001, 0.0, 0.0));

    float len = uStreakLength * (0.75 + 0.5 * fract(aPhase * 7.13));
    vec3 worldPos = center + right * (aCorner.x * uStreakWidth) + streakDir * (aCorner.y * len);

    // Soft fade near box edges so streaks never pop at volume boundaries
    vec3 edge = min(p, 1.0 - p);
    float boxFade = smoothstep(0.0, 0.14, min(edge.x, min(edge.y, edge.z)));

    vUv = aCorner * 0.5 + 0.5;
    vAlpha = vis * boxFade * (0.55 + 0.45 * fract(aPhase * 29.1));

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const RAIN_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vAlpha;

  void main() {
    if (vAlpha < 0.01) discard;
    float across = smoothstep(0.0, 0.45, 1.0 - abs(vUv.x * 2.0 - 1.0));
    float along = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.78, 1.0, vUv.y));
    float a = across * along * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

const SNOW_VERTEX = /* glsl */ `
  attribute vec3 aSeed;
  attribute vec2 aCorner;
  attribute float aPhase;

  uniform float uTime;
  uniform vec3 uAnchor;
  uniform vec3 uBoxSize;
  uniform vec2 uWind;
  uniform float uFallSpeed;
  uniform float uFlakeSize;
  uniform float uIntensity;

  varying vec2 vUv;
  varying float vAlpha;

  void main() {
    float vis = step(aPhase, uIntensity);
    float speedMul = 0.72 + 0.56 * fract(aPhase * 11.7);
    float swayPhase = aPhase * 6.2831853 + uTime * (1.1 + 0.7 * fract(aPhase * 5.3));

    vec3 vel = vec3(uWind.x * 0.45, -uFallSpeed, uWind.y * 0.45) * speedMul;
    vec3 p = fract(aSeed + (vel * uTime - uAnchor) / uBoxSize);
    vec3 center = (p - 0.5) * uBoxSize + uAnchor;
    center.x += sin(swayPhase) * 0.55;
    center.z += cos(swayPhase * 0.83) * 0.45;

    // Camera-aligned billboard quad
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float sz = uFlakeSize * (0.65 + 0.7 * fract(aPhase * 19.3));
    vec3 worldPos = center + (right * aCorner.x + up * aCorner.y) * sz;

    vec3 edge = min(p, 1.0 - p);
    float boxFade = smoothstep(0.0, 0.14, min(edge.x, min(edge.y, edge.z)));

    vUv = aCorner * 0.5 + 0.5;
    vAlpha = vis * boxFade * (0.6 + 0.4 * fract(aPhase * 23.7));

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const SNOW_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vAlpha;

  void main() {
    if (vAlpha < 0.01) discard;
    float d = length(vUv - 0.5) * 2.0;
    float circle = 1.0 - smoothstep(0.25, 1.0, d);
    float a = circle * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

function createCloudMesh(): { mesh: THREE.InstancedMesh; material: THREE.ShaderMaterial } {
  const rng = mulberry32(4219);
  const clusterCount = 32;
  const puffsPerCluster = 5;
  const totalInstances = clusterCount * puffsPerCluster;

  const baseGeo = new THREE.IcosahedronGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = baseGeo.index;
  geo.attributes.position = baseGeo.attributes.position;
  geo.attributes.normal = baseGeo.attributes.normal;
  geo.instanceCount = totalInstances;

  const clusterCenters = new Float32Array(totalInstances * 3);
  const puffOffsets = new Float32Array(totalInstances * 3);
  const puffScales = new Float32Array(totalInstances * 3);
  const thresholds = new Float32Array(totalInstances);

  const tileSize = 140;
  let idx = 0;
  for (let c = 0; c < clusterCount; c++) {
    const cx = (rng() - 0.5) * tileSize;
    const cy = (rng() - 0.5) * 9.0;
    const cz = (rng() - 0.5) * tileSize;
    // Spread appearance thresholds across 0.08..0.92 so clouds thicken gradually with cloudCover
    const threshold = 0.08 + (c / clusterCount) * 0.84;
    const clusterSize = 0.85 + rng() * 0.65;

    for (let p = 0; p < puffsPerCluster; p++) {
      const i3 = idx * 3;
      clusterCenters[i3] = cx;
      clusterCenters[i3 + 1] = cy;
      clusterCenters[i3 + 2] = cz;

      // Central dome + surrounding puffs for a classic soft cumulus silhouette
      const angle = (p / Math.max(1, puffsPerCluster - 1)) * Math.PI * 2 + rng() * 0.8;
      const radius = p === 0 ? 0 : (2.6 + rng() * 3.4) * clusterSize;
      puffOffsets[i3] = Math.cos(angle) * radius;
      puffOffsets[i3 + 1] = p === 0 ? 1.0 * clusterSize : (rng() - 0.35) * 1.1 * clusterSize;
      puffOffsets[i3 + 2] = Math.sin(angle) * radius * 0.78;

      const sx = (p === 0 ? 4.4 : 2.8 + rng() * 1.9) * clusterSize;
      const sy = (p === 0 ? 2.0 : 1.3 + rng() * 0.75) * clusterSize;
      const sz = (p === 0 ? 3.6 : 2.3 + rng() * 1.5) * clusterSize;
      puffScales[i3] = sx;
      puffScales[i3 + 1] = sy;
      puffScales[i3 + 2] = sz;

      thresholds[idx] = threshold;
      idx++;
    }
  }

  geo.setAttribute('aClusterCenter', new THREE.InstancedBufferAttribute(clusterCenters, 3));
  geo.setAttribute('aPuffOffset', new THREE.InstancedBufferAttribute(puffOffsets, 3));
  geo.setAttribute('aPuffScale', new THREE.InstancedBufferAttribute(puffScales, 3));
  geo.setAttribute('aThreshold', new THREE.InstancedBufferAttribute(thresholds, 1));

  const material = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uWind: { value: new THREE.Vector2(1.4, 0.55) },
      uAnchor: { value: new THREE.Vector3() },
      uTileSize: { value: tileSize },
      uCloudCover: { value: 0.45 },
      uAltitude: { value: 38 },
      uCloseness: { value: 0 },
      uLitColor: { value: new THREE.Color(0xffffff) },
      uShadeColor: { value: new THREE.Color(0x9ab0cc) },
      uSunDir: { value: new THREE.Vector3(-0.6, 0.7, 0.35) },
      uOpacity: { value: 0.55 },
      uLightning: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  // Use InstancedMesh wrapper with identity matrices so Three.js treats it as a single instanced draw call
  const mesh = new THREE.InstancedMesh(geo, material, totalInstances);
  mesh.name = 'weather-clouds';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.raycast = noopRaycast;
  const identity = new THREE.Matrix4();
  for (let i = 0; i < totalInstances; i++) mesh.setMatrixAt(i, identity);
  mesh.instanceMatrix.needsUpdate = true;
  return { mesh, material };
}

function createBatchedQuadGeometry(count: number, seedNum: number): THREE.BufferGeometry {
  const rng = mulberry32(seedNum);
  const vertsPerQuad = 4;
  const idxPerQuad = 6;
  const totalVerts = count * vertsPerQuad;
  const totalIndices = count * idxPerQuad;

  const positions = new Float32Array(totalVerts * 3);
  const seeds = new Float32Array(totalVerts * 3);
  const corners = new Float32Array(totalVerts * 2);
  const phases = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);

  const cornerCoords: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (let i = 0; i < count; i++) {
    const sx = rng();
    const sy = rng();
    const sz = rng();
    const phase = i / count; // evenly stratified 0..1 so uIntensity smoothly scales particle density
    const vBase = i * vertsPerQuad;

    for (let c = 0; c < 4; c++) {
      const v = vBase + c;
      const v3 = v * 3;
      const v2 = v * 2;
      seeds[v3] = sx;
      seeds[v3 + 1] = sy;
      seeds[v3 + 2] = sz;
      corners[v2] = cornerCoords[c][0];
      corners[v2 + 1] = cornerCoords[c][1];
      phases[v] = phase;
    }

    const iBase = i * idxPerQuad;
    indices[iBase] = vBase;
    indices[iBase + 1] = vBase + 1;
    indices[iBase + 2] = vBase + 2;
    indices[iBase + 3] = vBase;
    indices[iBase + 4] = vBase + 2;
    indices[iBase + 5] = vBase + 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aCorner', new THREE.BufferAttribute(corners, 2));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

function createRainMesh(): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const geo = createBatchedQuadGeometry(1400, 9001);
  const material = new THREE.ShaderMaterial({
    vertexShader: RAIN_VERTEX,
    fragmentShader: RAIN_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uAnchor: { value: new THREE.Vector3() },
      uBoxSize: { value: new THREE.Vector3(26, 15, 26) },
      uWind: { value: new THREE.Vector2(2.8, 1.0) },
      uFallSpeed: { value: 24.0 },
      uStreakLength: { value: 0.55 },
      uStreakWidth: { value: 0.018 },
      uIntensity: { value: 0 },
      uColor: { value: new THREE.Color(0xc8dcf0) },
      uOpacity: { value: 0.45 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'weather-rain';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 10;
  mesh.raycast = noopRaycast;
  return { mesh, material };
}

function createSnowMesh(): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const geo = createBatchedQuadGeometry(1100, 7717);
  const material = new THREE.ShaderMaterial({
    vertexShader: SNOW_VERTEX,
    fragmentShader: SNOW_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uAnchor: { value: new THREE.Vector3() },
      uBoxSize: { value: new THREE.Vector3(26, 15, 26) },
      uWind: { value: new THREE.Vector2(1.1, 0.4) },
      uFallSpeed: { value: 2.3 },
      uFlakeSize: { value: 0.065 },
      uIntensity: { value: 0 },
      uColor: { value: new THREE.Color(0xf2f7ff) },
      uOpacity: { value: 0.85 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'weather-snow';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 10;
  mesh.raycast = noopRaycast;
  return { mesh, material };
}

/**
 * Dynamic clouds and weather system for CityZen.
 *
 * Performance design:
 *  - 1 InstancedMesh draw call for stylized 3D cloud puffs (GPU-drifted, 0 CPU matrix updates)
 *  - 1 Mesh draw call for GPU camera-anchored rain streaks (hidden when dry or indoors)
 *  - 1 Mesh draw call for GPU camera-anchored snow flakes (hidden when dry or indoors)
 *  - 0 shadow casting from clouds or precipitation
 *  - 0 per-frame allocations (all Vector3/Color scratch objects pre-allocated)
 */
export class WeatherSystem {
  private readonly group = new THREE.Group();
  private readonly clouds: { mesh: THREE.InstancedMesh; material: THREE.ShaderMaterial };
  private readonly rain: { mesh: THREE.Mesh; material: THREE.ShaderMaterial };
  private readonly snow: { mesh: THREE.Mesh; material: THREE.ShaderMaterial };

  private autoMode = true;
  private targetKind: WeatherKind;
  private params: WeatherParams;
  private indoors = false;
  private elapsed = 0;
  private autoTimer: number;
  private lightningCooldown = 5.5;
  private lightningSecondary = 0;
  private readonly rng: () => number;

  /** Called whenever a storm lightning strike triggers (e.g. for subtle thunder audio). */
  onThunder: ((strength: number) => void) | null = null;
  /** Called when the target weather kind or auto mode changes. */
  onChange: ((kind: WeatherKind, auto: boolean) => void) | null = null;

  // Scratch objects reused every frame (zero GC)
  private readonly scratchAnchor = new THREE.Vector3();
  private readonly scratchLit = new THREE.Color();
  private readonly scratchShade = new THREE.Color();
  private readonly scratchNightLit = new THREE.Color(0x283450);
  private readonly scratchNightShade = new THREE.Color(0x111728);
  private readonly scratchDayLit = new THREE.Color(0xffffff);
  private readonly scratchDayShade = new THREE.Color(0x98afc8);
  private readonly scratchGoldLit = new THREE.Color(0xffc99e);
  private readonly scratchStormLit = new THREE.Color(0x6d7788);
  private readonly scratchStormShade = new THREE.Color(0x2c3340);
  private readonly scratchRainDay = new THREE.Color(0xc8dcf0);
  private readonly scratchRainNight = new THREE.Color(0x526480);
  private readonly scratchSnowDay = new THREE.Color(0xf4f8ff);
  private readonly scratchSnowNight = new THREE.Color(0x7c8eb0);
  private readonly lightingSnapshot: WeatherLightingSnapshot = {
    cloudCover: 0.5,
    cloudDarkness: 0.14,
    sunMultiplier: 0.88,
    ambientTintR: 0.97,
    ambientTintG: 0.98,
    ambientTintB: 1.0,
    skyDesaturation: 0.12,
    lightningFlash: 0,
  };

  constructor(
    scene?: THREE.Scene,
    initialKind: WeatherKind = 'partly-cloudy',
    rng: () => number = Math.random,
  ) {
    this.rng = rng;
    this.targetKind = initialKind;
    this.params = cloneParams(WEATHER_PRESETS[initialKind]);
    this.autoTimer = this.nextAutoHold();

    this.group.name = 'weather-system';
    this.clouds = createCloudMesh();
    this.rain = createRainMesh();
    this.snow = createSnowMesh();
    this.group.add(this.clouds.mesh, this.rain.mesh, this.snow.mesh);
    if (scene) scene.add(this.group);
  }

  private nextAutoHold(): number {
    return AUTO_MIN_HOLD_SEC + this.rng() * (AUTO_MAX_HOLD_SEC - AUTO_MIN_HOLD_SEC);
  }

  private nextLightningInterval(): number {
    return LIGHTNING_MIN_INTERVAL_SEC + this.rng() * (LIGHTNING_MAX_INTERVAL_SEC - LIGHTNING_MIN_INTERVAL_SEC);
  }

  /** Whether weather evolves automatically by season. */
  isAuto(): boolean {
    return this.autoMode;
  }

  /** The active target weather kind (what parameters are gliding toward). */
  getKind(): WeatherKind {
    return this.targetKind;
  }

  /** Current smoothly interpolated atmospheric parameters (read-only view). */
  getParams(): Readonly<WeatherParams> {
    return this.params;
  }

  /** Whether exterior precipitation/fog are currently suppressed because the player is indoors. */
  isIndoors(): boolean {
    return this.indoors;
  }

  /**
   * Sets a manual weather override, or passes `null` to return to seasonal Auto mode.
   * When `immediate` is true (useful for tests/previews), snaps parameters without waiting.
   */
  setWeather(kind: WeatherKind | null, immediate = false): void {
    if (kind === null) {
      this.autoMode = true;
      this.autoTimer = this.nextAutoHold();
      this.onChange?.(this.targetKind, true);
      return;
    }
    this.autoMode = false;
    this.targetKind = kind;
    if (immediate) {
      const preset = WEATHER_PRESETS[kind];
      this.params.cloudCover = preset.cloudCover;
      this.params.cloudDarkness = preset.cloudDarkness;
      this.params.rainIntensity = preset.rainIntensity;
      this.params.snowIntensity = preset.snowIntensity;
      this.params.fogDensity = preset.fogDensity;
      this.params.sunMultiplier = preset.sunMultiplier;
      this.params.ambientTint[0] = preset.ambientTint[0];
      this.params.ambientTint[1] = preset.ambientTint[1];
      this.params.ambientTint[2] = preset.ambientTint[2];
      this.params.skyDesaturation = preset.skyDesaturation;
      this.params.windSpeed = preset.windSpeed;
      if (kind !== 'storm') this.params.lightningFlash = 0;
    }
    this.onChange?.(this.targetKind, false);
  }

  /** Cycles through manual weather presets or returns to Auto. */
  cycleWeather(): WeatherKind {
    const nextIdx = (WEATHER_KINDS.indexOf(this.targetKind) + 1) % WEATHER_KINDS.length;
    const next = WEATHER_KINDS[nextIdx];
    this.setWeather(next);
    return next;
  }

  /** Trigger a lightning flash immediately (also used by storm timer and tests). */
  triggerLightning(strength = 1.0): void {
    this.params.lightningFlash = Math.min(1, Math.max(this.params.lightningFlash, strength));
    this.lightningSecondary = this.rng() < 0.45 ? 0.14 : 0;
    this.onThunder?.(strength);
  }

  /** Accessors for visual mesh inspection & tests. */
  getMeshes(): { clouds: THREE.InstancedMesh; rain: THREE.Mesh; snow: THREE.Mesh } {
    return { clouds: this.clouds.mesh, rain: this.rain.mesh, snow: this.snow.mesh };
  }

  /** Reusable zero-allocation lighting snapshot for LightingSetup.setWeather(). */
  getLightingSnapshot(): Readonly<WeatherLightingSnapshot> {
    const p = this.params;
    const s = this.lightingSnapshot;
    s.cloudCover = p.cloudCover;
    s.cloudDarkness = p.cloudDarkness;
    s.sunMultiplier = p.sunMultiplier;
    s.ambientTintR = p.ambientTint[0];
    s.ambientTintG = p.ambientTint[1];
    s.ambientTintB = p.ambientTint[2];
    s.skyDesaturation = p.skyDesaturation;
    s.lightningFlash = p.lightningFlash;
    return s;
  }

  /** Effective exterior fog density (softened when indoors). */
  getEffectiveFogDensity(): number {
    return this.indoors ? this.params.fogDensity * 0.12 : this.params.fogDensity;
  }

  /** Advances weather state, lightning, and GPU shader uniforms. Zero allocations per frame. */
  update(deltaTime: number, ctx: WeatherUpdateContext, sunDir?: THREE.Vector3): void {
    const dt = Math.min(0.25, Math.max(0, deltaTime));
    this.elapsed += dt;
    this.indoors = ctx.indoors;

    // 1. Auto seasonal evolution
    if (this.autoMode) {
      this.autoTimer -= dt;
      if (this.autoTimer <= 0) {
        const next = pickSeasonalWeather(ctx.season, this.rng);
        this.autoTimer = this.nextAutoHold();
        if (next !== this.targetKind) {
          this.targetKind = next;
          this.onChange?.(this.targetKind, true);
        }
      }
    }

    // 2. Smooth exponential interpolation toward target preset
    const preset = WEATHER_PRESETS[this.targetKind];
    const alpha = dt > 0 ? 1 - Math.exp(-dt / TRANSITION_TAU) : 0;
    const p = this.params;
    p.cloudCover += (preset.cloudCover - p.cloudCover) * alpha;
    p.cloudDarkness += (preset.cloudDarkness - p.cloudDarkness) * alpha;
    p.rainIntensity += (preset.rainIntensity - p.rainIntensity) * alpha;
    p.snowIntensity += (preset.snowIntensity - p.snowIntensity) * alpha;
    p.fogDensity += (preset.fogDensity - p.fogDensity) * alpha;
    p.sunMultiplier += (preset.sunMultiplier - p.sunMultiplier) * alpha;
    p.ambientTint[0] += (preset.ambientTint[0] - p.ambientTint[0]) * alpha;
    p.ambientTint[1] += (preset.ambientTint[1] - p.ambientTint[1]) * alpha;
    p.ambientTint[2] += (preset.ambientTint[2] - p.ambientTint[2]) * alpha;
    p.skyDesaturation += (preset.skyDesaturation - p.skyDesaturation) * alpha;
    p.windSpeed += (preset.windSpeed - p.windSpeed) * alpha;

    // 3. Storm lightning timer, double-flicker & exponential decay
    if (p.lightningFlash > 0.001) {
      p.lightningFlash *= Math.exp(-dt / LIGHTNING_DECAY_TAU);
      if (p.lightningFlash < 0.001) p.lightningFlash = 0;
    }
    if (this.lightningSecondary > 0) {
      this.lightningSecondary -= dt;
      if (this.lightningSecondary <= 0) {
        this.lightningSecondary = 0;
        p.lightningFlash = Math.min(1, Math.max(p.lightningFlash, 0.72));
      }
    }
    if (this.targetKind === 'storm' && p.rainIntensity > 0.5) {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningCooldown = this.nextLightningInterval();
        this.triggerLightning(0.75 + this.rng() * 0.25);
      }
    } else {
      this.lightningCooldown = Math.min(this.lightningCooldown, 3.0);
    }

    // 4. Compute anchor point (street view: camera position; overview: look target)
    const k = Math.min(1, Math.max(0, ctx.closeness));
    this.scratchAnchor.lerpVectors(ctx.focusTarget, ctx.camera.position, k);

    // 5. Update 3D cloud canopy uniforms (1 draw call)
    const cloudVisible = p.cloudCover > 0.03 && !ctx.indoors;
    this.clouds.mesh.visible = cloudVisible;
    if (cloudVisible) {
      const u = this.clouds.material.uniforms;
      u.uTime.value = this.elapsed;
      (u.uWind.value as THREE.Vector2).set(1.6 * p.windSpeed, 0.65 * p.windSpeed);
      (u.uAnchor.value as THREE.Vector3).copy(this.scratchAnchor);
      u.uCloudCover.value = p.cloudCover;
      u.uCloseness.value = k;
      // Float clouds cleanly above the skyline in overview (y~17.5) and high overhead in street view (y~34)
      u.uAltitude.value = THREE.MathUtils.lerp(17.5, 34, k);
      u.uTileSize.value = THREE.MathUtils.lerp(130, 175, k);
      u.uOpacity.value = THREE.MathUtils.lerp(0.46, 0.88, k);
      u.uLightning.value = p.lightningFlash;
      if (sunDir) (u.uSunDir.value as THREE.Vector3).copy(sunDir);

      // Blend cloud lit & shade colors by cloudDarkness, golden hour, and night
      this.scratchLit.copy(this.scratchDayLit).lerp(this.scratchGoldLit, ctx.golden * 0.55);
      this.scratchLit.lerp(this.scratchStormLit, p.cloudDarkness * 0.85);
      this.scratchLit.lerp(this.scratchNightLit, ctx.night);

      this.scratchShade.copy(this.scratchDayShade).lerp(this.scratchStormShade, p.cloudDarkness * 0.9);
      this.scratchShade.lerp(this.scratchNightShade, ctx.night);

      (u.uLitColor.value as THREE.Color).copy(this.scratchLit);
      (u.uShadeColor.value as THREE.Color).copy(this.scratchShade);
    }

    // 6. Update GPU Rain uniforms (1 draw call, hidden when dry or indoors)
    const rainActive = !ctx.indoors && p.rainIntensity > 0.005;
    this.rain.mesh.visible = rainActive;
    if (rainActive) {
      const u = this.rain.material.uniforms;
      u.uTime.value = this.elapsed;
      // Anchor slightly elevated in overview so rain falls through the visible city volume
      (u.uAnchor.value as THREE.Vector3).set(
        this.scratchAnchor.x,
        this.scratchAnchor.y + THREE.MathUtils.lerp(16, 4.5, k),
        this.scratchAnchor.z,
      );
      (u.uBoxSize.value as THREE.Vector3).set(
        THREE.MathUtils.lerp(76, 26, k),
        THREE.MathUtils.lerp(42, 15, k),
        THREE.MathUtils.lerp(76, 26, k),
      );
      (u.uWind.value as THREE.Vector2).set(2.2 * p.windSpeed, 0.85 * p.windSpeed);
      u.uFallSpeed.value = THREE.MathUtils.lerp(28, 22, k) * (0.85 + 0.25 * p.windSpeed);
      u.uStreakLength.value = THREE.MathUtils.lerp(2.1, 0.85, k);
      u.uStreakWidth.value = THREE.MathUtils.lerp(0.075, 0.022, k);
      u.uIntensity.value = p.rainIntensity;
      u.uOpacity.value = THREE.MathUtils.lerp(0.54, 0.72, k) * (0.60 + 0.40 * p.rainIntensity);
      (u.uColor.value as THREE.Color)
        .copy(this.scratchRainDay)
        .lerp(this.scratchRainNight, ctx.night * 0.7)
        .offsetHSL(0, 0, p.lightningFlash * 0.25);
    }

    // 7. Update GPU Snow uniforms (1 draw call, hidden when dry or indoors)
    const snowActive = !ctx.indoors && p.snowIntensity > 0.005;
    this.snow.mesh.visible = snowActive;
    if (snowActive) {
      const u = this.snow.material.uniforms;
      u.uTime.value = this.elapsed;
      (u.uAnchor.value as THREE.Vector3).set(
        this.scratchAnchor.x,
        this.scratchAnchor.y + THREE.MathUtils.lerp(15, 4.5, k),
        this.scratchAnchor.z,
      );
      (u.uBoxSize.value as THREE.Vector3).set(
        THREE.MathUtils.lerp(76, 26, k),
        THREE.MathUtils.lerp(40, 15, k),
        THREE.MathUtils.lerp(76, 26, k),
      );
      (u.uWind.value as THREE.Vector2).set(1.2 * p.windSpeed, 0.45 * p.windSpeed);
      u.uFallSpeed.value = THREE.MathUtils.lerp(3.2, 2.2, k);
      u.uFlakeSize.value = THREE.MathUtils.lerp(0.24, 0.085, k);
      u.uIntensity.value = p.snowIntensity;
      u.uOpacity.value = THREE.MathUtils.lerp(0.76, 0.88, k);
      (u.uColor.value as THREE.Color)
        .copy(this.scratchSnowDay)
        .lerp(this.scratchSnowNight, ctx.night * 0.55);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.clouds.mesh.geometry.dispose();
    this.clouds.material.dispose();
    this.rain.mesh.geometry.dispose();
    this.rain.material.dispose();
    this.snow.mesh.geometry.dispose();
    this.snow.material.dispose();
  }
}
