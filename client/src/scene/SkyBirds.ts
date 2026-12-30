import * as THREE from 'three';

/**
 * Occasional sky wildlife for CityZen: either a small undulating flock of songbirds
 * crossing the skyline or a lone eagle wheeling slowly on a thermal overhead.
 *
 * Performance design:
 *  - 0 draw calls while idle between appearances
 *  - 1 InstancedMesh draw call while a small-bird flock is in the sky
 *  - 1 Mesh draw call while a lone eagle is soaring
 *  - 0 shadow casting, 0 raycast interception, 0 per-frame allocations
 */

export type SkyBirdEventKind = 'flock' | 'eagle';

export interface SkyBirdsUpdateContext {
  camera: THREE.Camera;
  focusTarget: THREE.Vector3;
  /** 0 in city overview .. 1 at street/explore level. */
  closeness: number;
  /** 0 by day .. 1 by night. */
  night: number;
  /** 0 .. 1 golden-hour warmth near dawn/dusk. */
  golden: number;
  /** True while indoors, underwater, or in an underwater culture. */
  indoors: boolean;
  /** Current rain intensity (0..1). */
  rainIntensity: number;
  /** Current blown-dust intensity (0..1). */
  dustIntensity: number;
  /** Unit direction toward the sun. */
  sunDir: THREE.Vector3;
  /** When true (game clock speed 0), bird flight pauses in place. */
  paused: boolean;
}

export interface SkyBirdsSnapshot {
  activeKind: SkyBirdEventKind | null;
  activeCount: number;
  cooldown: number;
  opacity: number;
}

const MAX_FLOCK_SIZE = 15;
const MIN_FLOCK_SIZE = 7;

/** Short initial quiet period so players spot birds soon after opening a city. */
const INITIAL_DELAY_MIN_SEC = 7;
const INITIAL_DELAY_MAX_SEC = 14;
/** Occasional quiet interval between appearances. */
const COOLDOWN_MIN_SEC = 20;
const COOLDOWN_MAX_SEC = 46;

/** Weather / night thresholds above which new birds stay roosted. */
const MAX_SPAWN_NIGHT = 0.72;
const MAX_SPAWN_RAIN = 0.52;
const MAX_SPAWN_DUST = 0.45;

// ---------------------------------------------------------------------------
// Procedural 3D Geometries (normalized wingspan = 1.0 along ±X, forward = +Z)
// ---------------------------------------------------------------------------

interface MeshBuilderData {
  positions: number[];
  colors: number[];
  indices: number[];
}

function pushTri(
  b: MeshBuilderData,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  r: number, g: number, bl: number,
): void {
  const base = b.positions.length / 3;
  b.positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  b.colors.push(r, g, bl, r, g, bl, r, g, bl);
  b.indices.push(base, base + 1, base + 2);
}

function pushQuad(
  b: MeshBuilderData,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  dx: number, dy: number, dz: number,
  r: number, g: number, bl: number,
): void {
  const base = b.positions.length / 3;
  b.positions.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
  b.colors.push(r, g, bl, r, g, bl, r, g, bl, r, g, bl);
  b.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function finalizeGeometry(b: MeshBuilderData): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
  geo.setIndex(b.indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sleek swallow/songbird silhouette: tapered 3D body, forked tail, and
 * 3-segment swept wings along ±X so the vertex shader can flex them smoothly.
 */
function createSmallBirdGeometry(): THREE.BufferGeometry {
  const b: MeshBuilderData = { positions: [], colors: [], indices: [] };

  // Colors (linear-friendly mid-dark plumage with lighter underside for sky readability)
  const backR = 0.16, backG = 0.19, backB = 0.24;
  const bellyR = 0.64, bellyG = 0.67, bellyB = 0.71;
  const wingR = 0.20, wingG = 0.23, wingB = 0.28;
  const tipR = 0.11, tipG = 0.13, tipB = 0.17;
  const tailR = 0.15, tailG = 0.18, tailB = 0.22;

  // Body (4-sided tapered prism: nose -> chest/back -> rump)
  const nose: [number, number, number] = [0, 0.008, 0.26];
  const top: [number, number, number] = [0, 0.042, 0.04];
  const bot: [number, number, number] = [0, -0.036, 0.05];
  const left: [number, number, number] = [-0.044, 0.002, 0.04];
  const right: [number, number, number] = [0.044, 0.002, 0.04];
  const rump: [number, number, number] = [0, 0.004, -0.21];

  // Forward cone (head/chest)
  pushTri(b, ...nose, ...left, ...top, backR, backG, backB);
  pushTri(b, ...nose, ...top, ...right, backR, backG, backB);
  pushTri(b, ...nose, ...bot, ...left, bellyR, bellyG, bellyB);
  pushTri(b, ...nose, ...right, ...bot, bellyR, bellyG, bellyB);

  // Rear cone (back/belly to tail root)
  pushTri(b, ...rump, ...top, ...left, backR, backG, backB);
  pushTri(b, ...rump, ...right, ...top, backR, backG, backB);
  pushTri(b, ...rump, ...left, ...bot, bellyR, bellyG, bellyB);
  pushTri(b, ...rump, ...bot, ...right, bellyR, bellyG, bellyB);

  // Forked swallow tail (left & right plumes)
  pushTri(b, -0.025, 0.004, -0.19, -0.095, 0.008, -0.40, 0, 0.004, -0.29, tailR, tailG, tailB);
  pushTri(b, 0.025, 0.004, -0.19, 0, 0.004, -0.29, 0.095, 0.008, -0.40, tailR, tailG, tailB);

  // Segmented swept wings (left and right)
  const stations: Array<{ x: number; leadZ: number; trailZ: number; y: number }> = [
    { x: 0.042, leadZ: 0.11, trailZ: -0.09, y: 0.012 },
    { x: 0.19, leadZ: 0.13, trailZ: -0.07, y: 0.022 },
    { x: 0.36, leadZ: 0.07, trailZ: -0.09, y: 0.014 },
    { x: 0.50, leadZ: -0.05, trailZ: -0.12, y: 0.002 },
  ];

  for (const side of [-1, 1]) {
    for (let i = 0; i < stations.length - 1; i++) {
      const s0 = stations[i];
      const s1 = stations[i + 1];
      const cR = i === 2 ? tipR : wingR;
      const cG = i === 2 ? tipG : wingG;
      const cB = i === 2 ? tipB : wingB;
      if (side > 0) {
        pushQuad(
          b,
          s0.x, s0.y, s0.leadZ,
          s1.x, s1.y, s1.leadZ,
          s1.x, s1.y, s1.trailZ,
          s0.x, s0.y, s0.trailZ,
          cR, cG, cB,
        );
      } else {
        pushQuad(
          b,
          -s0.x, s0.y, s0.leadZ,
          -s0.x, s0.y, s0.trailZ,
          -s1.x, s1.y, s1.trailZ,
          -s1.x, s1.y, s1.leadZ,
          cR, cG, cB,
        );
      }
    }
  }

  return finalizeGeometry(b);
}

/**
 * Majestic soaring eagle silhouette: dark umber torso & broad wings with
 * slotted primary wingtip feathers, bright white head/neck, golden hooked beak,
 * and fanned white wedge tail.
 */
function createEagleGeometry(): THREE.BufferGeometry {
  const b: MeshBuilderData = { positions: [], colors: [], indices: [] };

  const bodyDarkR = 0.20, bodyDarkG = 0.13, bodyDarkB = 0.08;
  const chestR = 0.27, chestG = 0.18, chestB = 0.12;
  const headR = 0.90, headG = 0.88, headB = 0.83;
  const beakR = 0.90, beakG = 0.68, beakB = 0.16;
  const tailR = 0.88, tailG = 0.86, tailB = 0.80;
  const wingR = 0.22, wingG = 0.14, wingB = 0.09;
  const tipR = 0.11, tipG = 0.08, tipB = 0.06;

  // Torso
  const neckTop: [number, number, number] = [0, 0.036, 0.17];
  const neckBot: [number, number, number] = [0, -0.024, 0.17];
  const neckL: [number, number, number] = [-0.036, 0.008, 0.17];
  const neckR: [number, number, number] = [0.036, 0.008, 0.17];

  const midTop: [number, number, number] = [0, 0.044, 0.01];
  const midBot: [number, number, number] = [0, -0.038, 0.02];
  const midL: [number, number, number] = [-0.056, 0.004, 0.02];
  const midR: [number, number, number] = [0.056, 0.004, 0.02];

  const rump: [number, number, number] = [0, 0.006, -0.18];

  // Torso front (neck -> mid)
  pushQuad(b, ...neckTop, ...neckL, ...midL, ...midTop, bodyDarkR, bodyDarkG, bodyDarkB);
  pushQuad(b, ...neckR, ...neckTop, ...midTop, ...midR, bodyDarkR, bodyDarkG, bodyDarkB);
  pushQuad(b, ...neckL, ...neckBot, ...midBot, ...midL, chestR, chestG, chestB);
  pushQuad(b, ...neckBot, ...neckR, ...midR, ...midBot, chestR, chestG, chestB);

  // Torso rear (mid -> rump)
  pushTri(b, ...rump, ...midTop, ...midL, bodyDarkR, bodyDarkG, bodyDarkB);
  pushTri(b, ...rump, ...midR, ...midTop, bodyDarkR, bodyDarkG, bodyDarkB);
  pushTri(b, ...rump, ...midL, ...midBot, chestR, chestG, chestB);
  pushTri(b, ...rump, ...midBot, ...midR, chestR, chestG, chestB);

  // White head & neck
  const headTip: [number, number, number] = [0, 0.016, 0.255];
  pushTri(b, ...headTip, ...neckL, ...neckTop, headR, headG, headB);
  pushTri(b, ...headTip, ...neckTop, ...neckR, headR, headG, headB);
  pushTri(b, ...headTip, ...neckBot, ...neckL, headR, headG, headB);
  pushTri(b, ...headTip, ...neckR, ...neckBot, headR, headG, headB);

  // Golden beak
  const beakTip: [number, number, number] = [0, -0.004, 0.30];
  const beakTop: [number, number, number] = [0, 0.020, 0.25];
  const beakLeft: [number, number, number] = [-0.014, 0.006, 0.245];
  const beakRight: [number, number, number] = [0.014, 0.006, 0.245];
  pushTri(b, ...beakTip, ...beakLeft, ...beakTop, beakR, beakG, beakB);
  pushTri(b, ...beakTip, ...beakTop, ...beakRight, beakR, beakG, beakB);
  pushTri(b, ...beakTip, ...beakRight, ...beakLeft, beakR, beakG, beakB);

  // Broad fanned white wedge tail (3 feathers)
  pushTri(b, 0, 0.006, -0.17, -0.115, 0.008, -0.36, -0.042, 0.010, -0.39, tailR, tailG, tailB);
  pushTri(b, 0, 0.006, -0.17, -0.042, 0.010, -0.39, 0.042, 0.010, -0.39, tailR, tailG, tailB);
  pushTri(b, 0, 0.006, -0.17, 0.042, 0.010, -0.39, 0.115, 0.008, -0.36, tailR, tailG, tailB);

  // Broad soaring wings (4 spanwise sections + slotted primary wingtip fingers)
  const stations: Array<{ x: number; leadZ: number; trailZ: number; y: number }> = [
    { x: 0.052, leadZ: 0.14, trailZ: -0.11, y: 0.014 },
    { x: 0.18, leadZ: 0.15, trailZ: -0.11, y: 0.024 },
    { x: 0.31, leadZ: 0.13, trailZ: -0.10, y: 0.020 },
    { x: 0.42, leadZ: 0.08, trailZ: -0.09, y: 0.014 },
  ];

  for (const side of [-1, 1]) {
    for (let i = 0; i < stations.length - 1; i++) {
      const s0 = stations[i];
      const s1 = stations[i + 1];
      const cR = i === 2 ? tipR * 1.45 : wingR;
      const cG = i === 2 ? tipG * 1.45 : wingG;
      const cB = i === 2 ? tipB * 1.45 : wingB;
      if (side > 0) {
        pushQuad(
          b,
          s0.x, s0.y, s0.leadZ,
          s1.x, s1.y, s1.leadZ,
          s1.x, s1.y, s1.trailZ,
          s0.x, s0.y, s0.trailZ,
          cR, cG, cB,
        );
      } else {
        pushQuad(
          b,
          -s0.x, s0.y, s0.leadZ,
          -s0.x, s0.y, s0.trailZ,
          -s1.x, s1.y, s1.trailZ,
          -s1.x, s1.y, s1.leadZ,
          cR, cG, cB,
        );
      }
    }

    // 4 fingered primary feathers at wingtip (classic soaring raptor silhouette)
    const rootX = 0.42;
    const tipX = 0.50;
    const fingers: Array<{ zRoot0: number; zRoot1: number; zTip: number; yTip: number }> = [
      { zRoot0: 0.08, zRoot1: 0.04, zTip: 0.075, yTip: 0.026 },
      { zRoot0: 0.04, zRoot1: 0.00, zTip: 0.020, yTip: 0.022 },
      { zRoot0: 0.00, zRoot1: -0.045, zTip: -0.035, yTip: 0.017 },
      { zRoot0: -0.045, zRoot1: -0.09, zTip: -0.095, yTip: 0.011 },
    ];
    for (const f of fingers) {
      if (side > 0) {
        pushTri(
          b,
          rootX, 0.014, f.zRoot0,
          tipX, f.yTip, f.zTip,
          rootX, 0.014, f.zRoot1,
          tipR, tipG, tipB,
        );
      } else {
        pushTri(
          b,
          -rootX, 0.014, f.zRoot0,
          -rootX, 0.014, f.zRoot1,
          -tipX, f.yTip, f.zTip,
          tipR, tipG, tipB,
        );
      }
    }
  }

  return finalizeGeometry(b);
}

// ---------------------------------------------------------------------------
// Custom GPU Wing-Articulation Shaders
// ---------------------------------------------------------------------------

const BIRD_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientColor;
  uniform float uOpacity;

  varying vec3 vColor;
  varying vec3 vWorldNormal;

  void main() {
    vec3 n = normalize(vWorldNormal);
    if (!gl_FrontFacing) n = -n;
    float ndl = max(dot(n, normalize(uSunDir)), 0.0);
    // Soft wrap lighting so undersides remain gently legible against bright sky
    float wrap = max(dot(n, normalize(uSunDir)) * 0.5 + 0.5, 0.0);
    vec3 lit = vColor * (uAmbientColor + uSunColor * (0.28 * wrap + 0.72 * ndl));
    gl_FragColor = vec4(lit, uOpacity);
  }
`;

function createSmallBirdMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec3 aBirdData; // x = phaseOffset, y = flapRate, z = glideBlend (0..1)
      uniform float uTime;

      varying vec3 vColor;
      varying vec3 vWorldNormal;

      void main() {
        vColor = color;
        vec3 pos = position;
        vec3 norm = normal;

        float absX = abs(pos.x);
        float side = pos.x < 0.0 ? -1.0 : 1.0;
        float span = max(0.0, absX - 0.042);
        float wingNorm = clamp(span / 0.458, 0.0, 1.0);

        float amp = mix(1.0, 0.08, aBirdData.z);
        float basePhase = uTime * aBirdData.y + aBirdData.x;
        // Outer wingtip lags inner arm for fluid avian wingbeat
        float bend = sin(basePhase - wingNorm * 0.65) * 0.68 * amp + 0.08 * aBirdData.z * wingNorm;

        if (span > 0.0001) {
          float c = cos(bend);
          float s = sin(bend);
          pos.x = side * (0.042 + span * c);
          pos.y += span * s;
          // Approximate rotated normal for crisp wing shading
          float nx = norm.x * c - norm.y * s * side;
          float ny = norm.x * s * side + norm.y * c;
          norm.x = nx;
          norm.y = ny;
        } else {
          // Subtle counter-bob of torso during downstroke
          pos.y -= sin(basePhase) * 0.022 * amp;
        }

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(pos, 1.0);
        mat3 worldMat3 = mat3(modelMatrix) * mat3(instanceMatrix);
        vWorldNormal = normalize(worldMat3 * norm);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: BIRD_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(-0.5, 0.7, 0.4).normalize() },
      uSunColor: { value: new THREE.Color(1.0, 0.96, 0.90) },
      uAmbientColor: { value: new THREE.Color(0.42, 0.48, 0.58) },
      uOpacity: { value: 1 },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    fog: false,
  });
}

function createEagleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec3 color;
      uniform float uFlapPhase;
      uniform float uFlapAmp;
      uniform float uDihedral;

      varying vec3 vColor;
      varying vec3 vWorldNormal;

      void main() {
        vColor = color;
        vec3 pos = position;
        vec3 norm = normal;

        float absX = abs(pos.x);
        float side = pos.x < 0.0 ? -1.0 : 1.0;
        float span = max(0.0, absX - 0.052);
        float wingNorm = clamp(span / 0.448, 0.0, 1.0);

        float bend = sin(uFlapPhase - wingNorm * 0.55) * 0.54 * uFlapAmp + uDihedral * wingNorm;
        if (span > 0.0001) {
          float c = cos(bend);
          float s = sin(bend);
          pos.x = side * (0.052 + span * c);
          pos.y += span * s;
          float nx = norm.x * c - norm.y * s * side;
          float ny = norm.x * s * side + norm.y * c;
          norm.x = nx;
          norm.y = ny;
        } else {
          pos.y -= sin(uFlapPhase) * 0.018 * uFlapAmp;
        }

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * norm);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: BIRD_FRAGMENT_SHADER,
    uniforms: {
      uFlapPhase: { value: 0 },
      uFlapAmp: { value: 0.08 },
      uDihedral: { value: 0.14 },
      uSunDir: { value: new THREE.Vector3(-0.5, 0.7, 0.4).normalize() },
      uSunColor: { value: new THREE.Color(1.0, 0.96, 0.90) },
      uAmbientColor: { value: new THREE.Color(0.42, 0.48, 0.58) },
      uOpacity: { value: 1 },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    fog: false,
  });
}

// ---------------------------------------------------------------------------
// Flight State Types
// ---------------------------------------------------------------------------

interface FlockMember {
  /** Formation offset: lateral (right), vertical, longitudinal (forward). */
  lateral: number;
  vertical: number;
  along: number;
  /** Individual scale variation (0.85..1.18). */
  scale: number;
  /** Wingbeat phase offset & rate (rad/s). */
  phaseOffset: number;
  flapRate: number;
  /** Individual weave frequency & phase for organic motion. */
  weaveFreq: number;
  weavePhase: number;
  /** Glide-burst cycle parameters so birds periodically tuck & glide. */
  glidePeriod: number;
  glidePhase: number;
}

interface FlockFlight {
  kind: 'flock';
  elapsed: number;
  duration: number;
  /** Center point around which the flock traverses. */
  originX: number;
  originZ: number;
  altitude: number;
  /** Forward heading (radians in XZ plane) and gentle curve rate (rad/s). */
  heading: number;
  curveRate: number;
  /** Half-length of traverse along the flight path. */
  halfSpan: number;
  members: FlockMember[];
}

interface EagleFlight {
  kind: 'eagle';
  elapsed: number;
  duration: number;
  /** Thermal center in XZ. */
  centerX: number;
  centerZ: number;
  /** Starting altitude and gentle thermal climb over the flight. */
  baseAltitude: number;
  climbTotal: number;
  /** Thermal circle radius and direction (+1 CCW / -1 CW). */
  radius: number;
  turnDir: 1 | -1;
  /** Starting azimuth on the thermal circle. */
  startAngle: number;
  /** Total radians swept during the soaring loop. */
  totalSweep: number;
  /** Entry & exit straight-glide durations (seconds). */
  entryDuration: number;
  exitDuration: number;
  /** Flap burst state (soaring interspersed with slow powerful wingbeats). */
  flapPhase: number;
  flapAmp: number;
  flapBurstRemaining: number;
  flapCooldown: number;
  /** Smoothed roll angle (radians) for banking into thermal turns. */
  currentRoll: number;
}

type ActiveFlight = FlockFlight | EagleFlight;

// ---------------------------------------------------------------------------
// SkyBirds Controller
// ---------------------------------------------------------------------------

export class SkyBirds {
  readonly group = new THREE.Group();
  private readonly flockMesh: THREE.InstancedMesh;
  private readonly flockMaterial: THREE.ShaderMaterial;
  private readonly birdDataAttr: THREE.InstancedBufferAttribute;
  private readonly birdDataArray = new Float32Array(MAX_FLOCK_SIZE * 3);

  private readonly eagleMesh: THREE.Mesh;
  private readonly eagleMaterial: THREE.ShaderMaterial;

  private readonly rng: () => number;
  private active: ActiveFlight | null = null;
  private cooldown: number;
  private lastKind: SkyBirdEventKind | null = null;
  private streakCount = 0;
  private simTime = 0;
  private currentOpacity = 0;

  // Scratch objects reused every frame (zero GC)
  private readonly scratchAnchor = new THREE.Vector3();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchMat = new THREE.Matrix4();
  private readonly scratchEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly scratchSunDay = new THREE.Color(1.05, 0.99, 0.92);
  private readonly scratchSunGold = new THREE.Color(1.15, 0.68, 0.36);
  private readonly scratchSunNight = new THREE.Color(0.14, 0.19, 0.30);
  private readonly scratchAmbDay = new THREE.Color(0.45, 0.52, 0.62);
  private readonly scratchAmbGold = new THREE.Color(0.46, 0.36, 0.38);
  private readonly scratchAmbNight = new THREE.Color(0.08, 0.10, 0.16);

  constructor(scene?: THREE.Scene, rng: () => number = Math.random) {
    this.rng = rng;
    this.cooldown = this.randRange(INITIAL_DELAY_MIN_SEC, INITIAL_DELAY_MAX_SEC);

    this.group.name = 'sky-birds';

    const smallGeo = createSmallBirdGeometry();
    this.birdDataAttr = new THREE.InstancedBufferAttribute(this.birdDataArray, 3);
    smallGeo.setAttribute('aBirdData', this.birdDataAttr);
    this.flockMaterial = createSmallBirdMaterial();
    this.flockMesh = new THREE.InstancedMesh(smallGeo, this.flockMaterial, MAX_FLOCK_SIZE);
    this.flockMesh.name = 'sky-birds-flock';
    this.flockMesh.count = 0;
    this.flockMesh.visible = false;
    this.flockMesh.castShadow = false;
    this.flockMesh.receiveShadow = false;
    this.flockMesh.frustumCulled = false;
    this.flockMesh.renderOrder = 1;
    this.flockMesh.raycast = () => {};

    const eagleGeo = createEagleGeometry();
    this.eagleMaterial = createEagleMaterial();
    this.eagleMesh = new THREE.Mesh(eagleGeo, this.eagleMaterial);
    this.eagleMesh.name = 'sky-birds-eagle';
    this.eagleMesh.visible = false;
    this.eagleMesh.castShadow = false;
    this.eagleMesh.receiveShadow = false;
    this.eagleMesh.frustumCulled = false;
    this.eagleMesh.renderOrder = 1;
    this.eagleMesh.raycast = () => {};

    this.group.add(this.flockMesh, this.eagleMesh);
    if (scene) scene.add(this.group);
  }

  private randRange(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }

  /** Read-only snapshot of current sky-bird activity (useful for tests/debug). */
  getSnapshot(): SkyBirdsSnapshot {
    return {
      activeKind: this.active?.kind ?? null,
      activeCount: this.active ? (this.active.kind === 'flock' ? this.active.members.length : 1) : 0,
      cooldown: this.cooldown,
      opacity: this.currentOpacity,
    };
  }

  /** Immediately spawns a flock of small birds or a lone eagle around the current context. */
  spawn(kind: SkyBirdEventKind, ctx: SkyBirdsUpdateContext): void {
    const k = THREE.MathUtils.clamp(ctx.closeness, 0, 1);
    this.scratchAnchor.lerpVectors(ctx.focusTarget, ctx.camera.position, k);
    const camY = ctx.camera.position.y;
    const anchorY = this.scratchAnchor.y;

    if (kind === 'flock') {
      const count = MIN_FLOCK_SIZE + Math.floor(this.rng() * (MAX_FLOCK_SIZE - MIN_FLOCK_SIZE + 1));
      const desiredAlt = anchorY + THREE.MathUtils.lerp(this.randRange(4.8, 9.5), this.randRange(3.4, 7.2), k);
      // In overview, keep birds below the camera so they glide through the visible sky
      const altitude = k < 0.5 ? Math.min(desiredAlt, Math.max(anchorY + 3.0, camY - 3.5)) : desiredAlt;
      const halfSpan = THREE.MathUtils.lerp(32, 24, k);
      const speed = this.randRange(2.4, 3.3);
      const duration = (halfSpan * 2) / speed;
      const heading = this.randRange(0, Math.PI * 2);
      const curveRate = this.randRange(-0.045, 0.045);

      // Offset slightly from anchor so the flock crosses across the viewer's field
      const crossAngle = heading + Math.PI * 0.5;
      const lateralOffset = this.randRange(-5.5, 5.5);
      const originX = this.scratchAnchor.x + Math.cos(crossAngle) * lateralOffset;
      const originZ = this.scratchAnchor.z + Math.sin(crossAngle) * lateralOffset;

      const members: FlockMember[] = [];
      for (let i = 0; i < count; i++) {
        // Loose organic V / trailing cluster behind the lead bird
        const rank = Math.ceil(i / 2);
        const side = i === 0 ? 0 : (i % 2 === 1 ? 1 : -1);
        const spread = THREE.MathUtils.lerp(0.62, 0.42, k);
        members.push({
          lateral: side * rank * spread * this.randRange(0.75, 1.3) + this.randRange(-0.25, 0.25),
          along: -rank * spread * this.randRange(0.7, 1.25) + this.randRange(-0.25, 0.25),
          vertical: this.randRange(-0.35, 0.35),
          scale: this.randRange(0.84, 1.18),
          phaseOffset: this.randRange(0, Math.PI * 2),
          flapRate: this.randRange(9.5, 13.0),
          weaveFreq: this.randRange(0.6, 1.25),
          weavePhase: this.randRange(0, Math.PI * 2),
          glidePeriod: this.randRange(2.8, 5.2),
          glidePhase: this.randRange(0, Math.PI * 2),
        });
      }

      this.active = {
        kind: 'flock',
        elapsed: 0,
        duration,
        originX,
        originZ,
        altitude,
        heading,
        curveRate,
        halfSpan,
        members,
      };
    } else {
      const desiredAlt = anchorY + THREE.MathUtils.lerp(this.randRange(7.5, 13.5), this.randRange(6.8, 12.2), k);
      const altitude = k < 0.5 ? Math.min(desiredAlt, Math.max(anchorY + 4.5, camY - 3.0)) : desiredAlt;
      const radius = THREE.MathUtils.lerp(this.randRange(7.5, 11.5), this.randRange(6.0, 9.5), k);
      const turnDir: 1 | -1 = this.rng() < 0.5 ? 1 : -1;
      const loops = this.randRange(1.2, 1.8);
      const totalSweep = loops * Math.PI * 2;
      const entryDuration = 4.5;
      const exitDuration = 5.0;
      const circleDuration = (totalSweep * radius) / this.randRange(3.2, 4.0);
      const duration = entryDuration + circleDuration + exitDuration;

      const offsetAngle = this.randRange(0, Math.PI * 2);
      const offsetDist = this.randRange(1.5, 5.0);
      this.active = {
        kind: 'eagle',
        elapsed: 0,
        duration,
        centerX: this.scratchAnchor.x + Math.cos(offsetAngle) * offsetDist,
        centerZ: this.scratchAnchor.z + Math.sin(offsetAngle) * offsetDist,
        baseAltitude: altitude,
        climbTotal: this.randRange(0.8, 2.2),
        radius,
        turnDir,
        startAngle: this.randRange(0, Math.PI * 2),
        totalSweep,
        entryDuration,
        exitDuration,
        flapPhase: 0,
        flapAmp: 0.72,
        flapBurstRemaining: 2.0,
        flapCooldown: this.randRange(6.5, 11.0),
        currentRoll: 0,
      };
    }

    if (kind === this.lastKind) {
      this.streakCount++;
    } else {
      this.lastKind = kind;
      this.streakCount = 1;
    }
    this.cooldown = this.randRange(COOLDOWN_MIN_SEC, COOLDOWN_MAX_SEC);
  }

  private pickNextKind(): SkyBirdEventKind {
    // Avoid repeating the same type 3 times in a row so both flocks and eagles feel present
    if (this.streakCount >= 2 && this.lastKind) {
      return this.lastKind === 'flock' ? 'eagle' : 'flock';
    }
    return this.rng() < 0.65 ? 'flock' : 'eagle';
  }

  private canSpawn(ctx: SkyBirdsUpdateContext): boolean {
    return (
      !ctx.indoors &&
      ctx.night <= MAX_SPAWN_NIGHT &&
      ctx.rainIntensity <= MAX_SPAWN_RAIN &&
      ctx.dustIntensity <= MAX_SPAWN_DUST
    );
  }

  update(dt: number, ctx: SkyBirdsUpdateContext): void {
    const step = ctx.paused ? 0 : Math.min(Math.max(dt, 0), 0.1);

    // Always hide cleanly while indoors/underwater
    if (ctx.indoors) {
      this.flockMesh.visible = false;
      this.eagleMesh.visible = false;
      this.currentOpacity = 0;
      return;
    }

    this.simTime += step;

    // Schedule next occasional appearance while idle
    if (!this.active) {
      this.flockMesh.visible = false;
      this.eagleMesh.visible = false;
      this.currentOpacity = 0;
      if (step > 0 && this.canSpawn(ctx)) {
        this.cooldown -= step;
        if (this.cooldown <= 0) {
          this.spawn(this.pickNextKind(), ctx);
        }
      }
      if (!this.active) return;
    }

    // Advance active flight
    this.active.elapsed += step;
    if (this.active.elapsed >= this.active.duration) {
      this.active = null;
      this.flockMesh.visible = false;
      this.eagleMesh.visible = false;
      this.currentOpacity = 0;
      return;
    }

    // Shared sun & sky lighting for the active shader
    const sunColor = this.scratchSunDay
      .setRGB(1.05, 0.99, 0.92)
      .lerp(this.scratchSunGold, ctx.golden * 0.85)
      .lerp(this.scratchSunNight, ctx.night * 0.9);
    const ambColor = this.scratchAmbDay
      .setRGB(0.45, 0.52, 0.62)
      .lerp(this.scratchAmbGold, ctx.golden * 0.7)
      .lerp(this.scratchAmbNight, ctx.night * 0.85);

    const k = THREE.MathUtils.clamp(ctx.closeness, 0, 1);
    const camY = ctx.camera.position.y;
    // Scale gently with camera altitude in overview so birds remain crisp and readable
    const overviewBoost = THREE.MathUtils.clamp(camY / 26, 0.9, 2.2);

    const t = this.active.elapsed / this.active.duration;
    // Smooth fade-in and fade-out at entry/exit so birds never pop into or out of the sky
    const fadeIn = THREE.MathUtils.smoothstep(t, 0, 0.12);
    const fadeOut = 1 - THREE.MathUtils.smoothstep(t, 0.88, 1);
    const opacity = fadeIn * fadeOut;
    this.currentOpacity = opacity;

    if (this.active.kind === 'flock') {
      this.updateFlock(this.active, k, overviewBoost, opacity, ctx.sunDir, sunColor, ambColor);
    } else {
      this.updateEagle(this.active, step, k, overviewBoost, opacity, ctx.sunDir, sunColor, ambColor);
    }
  }

  private updateFlock(
    flight: FlockFlight,
    closeness: number,
    overviewBoost: number,
    opacity: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    ambColor: THREE.Color,
  ): void {
    this.eagleMesh.visible = false;
    this.flockMesh.visible = opacity > 0.004;
    if (!this.flockMesh.visible) return;

    const u = this.flockMaterial.uniforms;
    u.uTime.value = this.simTime;
    (u.uSunDir.value as THREE.Vector3).copy(sunDir);
    (u.uSunColor.value as THREE.Color).copy(sunColor);
    (u.uAmbientColor.value as THREE.Color).copy(ambColor);
    u.uOpacity.value = opacity;

    const t = flight.elapsed / flight.duration;
    const progress = (t * 2 - 1) * flight.halfSpan;
    const heading = flight.heading + flight.curveRate * (flight.elapsed - flight.duration * 0.5);
    const fwdX = Math.sin(heading);
    const fwdZ = Math.cos(heading);
    const rightX = fwdZ;
    const rightZ = -fwdX;

    // Gentle arc offset from curveRate
    const arcSide = 0.5 * flight.curveRate * progress * progress * 0.12;
    const centerX = flight.originX + fwdX * progress + rightX * arcSide;
    const centerZ = flight.originZ + fwdZ * progress + rightZ * arcSide;
    const baseScale = THREE.MathUtils.lerp(0.24 * overviewBoost, 0.13, closeness);
    const bank = THREE.MathUtils.clamp(-flight.curveRate * 4.5, -0.32, 0.32);

    const count = flight.members.length;
    this.flockMesh.count = count;

    for (let i = 0; i < count; i++) {
      const m = flight.members[i];
      const weaveLat = Math.sin(this.simTime * m.weaveFreq + m.weavePhase) * 0.18;
      const weaveVert = Math.cos(this.simTime * m.weaveFreq * 0.85 + m.weavePhase) * 0.14;
      const weaveVertVel = -Math.sin(this.simTime * m.weaveFreq * 0.85 + m.weavePhase) * m.weaveFreq * 0.12;

      const lat = m.lateral + weaveLat;
      const px = centerX + fwdX * m.along + rightX * lat;
      const pz = centerZ + fwdZ * m.along + rightZ * lat;
      const py = flight.altitude + m.vertical + weaveVert;

      const pitch = THREE.MathUtils.clamp(-weaveVertVel * 0.55, -0.22, 0.22);
      const localRoll = bank + Math.cos(this.simTime * m.weaveFreq + m.weavePhase) * 0.10;
      this.scratchEuler.set(pitch, heading, localRoll, 'YXZ');
      this.scratchQuat.setFromEuler(this.scratchEuler);

      const s = baseScale * m.scale;
      this.scratchPos.set(px, py, pz);
      this.scratchScale.set(s, s, s);
      this.scratchMat.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
      this.flockMesh.setMatrixAt(i, this.scratchMat);

      // Periodic brief glide tucked between rapid wingbeat bursts
      const glideWave = Math.sin((this.simTime / m.glidePeriod) * Math.PI * 2 + m.glidePhase);
      const glideBlend = THREE.MathUtils.smoothstep(glideWave, 0.45, 0.85);
      const off = i * 3;
      this.birdDataArray[off] = m.phaseOffset;
      this.birdDataArray[off + 1] = m.flapRate;
      this.birdDataArray[off + 2] = glideBlend;
    }

    this.flockMesh.instanceMatrix.needsUpdate = true;
    this.birdDataAttr.needsUpdate = true;
  }

  private updateEagle(
    flight: EagleFlight,
    step: number,
    closeness: number,
    overviewBoost: number,
    opacity: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    ambColor: THREE.Color,
  ): void {
    this.flockMesh.visible = false;
    this.eagleMesh.visible = opacity > 0.004;
    if (!this.eagleMesh.visible) return;

    const circleDuration = Math.max(0.1, flight.duration - flight.entryDuration - flight.exitDuration);
    const omega = (flight.totalSweep / circleDuration) * flight.turnDir;
    const linearSpeed = Math.abs(omega) * flight.radius;

    let px: number;
    let pz: number;
    let heading: number;
    let targetRoll: number;

    if (flight.elapsed < flight.entryDuration) {
      // Straight tangent entry gliding into the thermal circle
      const rem = flight.entryDuration - flight.elapsed;
      const a0 = flight.startAngle;
      const tangX = -Math.sin(a0) * flight.turnDir;
      const tangZ = Math.cos(a0) * flight.turnDir;
      px = flight.centerX + Math.cos(a0) * flight.radius - tangX * linearSpeed * rem;
      pz = flight.centerZ + Math.sin(a0) * flight.radius - tangZ * linearSpeed * rem;
      heading = Math.atan2(tangX, tangZ);
      const blendIn = THREE.MathUtils.smoothstep(flight.elapsed / flight.entryDuration, 0.65, 1);
      targetRoll = flight.turnDir * 0.34 * blendIn;
    } else if (flight.elapsed <= flight.entryDuration + circleDuration) {
      // Wide lazy thermal soaring loop
      const circleT = flight.elapsed - flight.entryDuration;
      const angle = flight.startAngle + omega * circleT;
      const tangX = -Math.sin(angle) * flight.turnDir;
      const tangZ = Math.cos(angle) * flight.turnDir;
      px = flight.centerX + Math.cos(angle) * flight.radius;
      pz = flight.centerZ + Math.sin(angle) * flight.radius;
      heading = Math.atan2(tangX, tangZ);
      targetRoll = flight.turnDir * 0.34;
    } else {
      // Peel off smoothly along the exit tangent
      const past = flight.elapsed - (flight.entryDuration + circleDuration);
      const aEnd = flight.startAngle + flight.totalSweep * flight.turnDir;
      const tangX = -Math.sin(aEnd) * flight.turnDir;
      const tangZ = Math.cos(aEnd) * flight.turnDir;
      px = flight.centerX + Math.cos(aEnd) * flight.radius + tangX * linearSpeed * past;
      pz = flight.centerZ + Math.sin(aEnd) * flight.radius + tangZ * linearSpeed * past;
      heading = Math.atan2(tangX, tangZ);
      const blendOut = 1 - THREE.MathUtils.smoothstep(past / flight.exitDuration, 0, 0.35);
      targetRoll = flight.turnDir * 0.34 * blendOut;
    }

    // Smooth thermal altitude rise + subtle buoyant drift
    const normT = flight.elapsed / flight.duration;
    const py = flight.baseAltitude + flight.climbTotal * normT + Math.sin(flight.elapsed * 0.7) * 0.16;

    // Soaring / slow wingbeat cadence
    if (step > 0) {
      if (flight.flapBurstRemaining > 0) {
        flight.flapBurstRemaining -= step;
      } else {
        flight.flapCooldown -= step;
        if (flight.flapCooldown <= 0) {
          flight.flapBurstRemaining = this.randRange(1.8, 3.0);
          flight.flapCooldown = this.randRange(6.5, 11.5);
        }
      }
      const targetAmp = flight.flapBurstRemaining > 0 ? 0.78 : 0.05;
      const ampBlend = 1 - Math.exp(-step * 2.8);
      flight.flapAmp += (targetAmp - flight.flapAmp) * ampBlend;
      const flapFreq = THREE.MathUtils.lerp(1.6, 4.9, flight.flapAmp);
      flight.flapPhase += step * flapFreq;

      const rollBlend = 1 - Math.exp(-step * 2.5);
      flight.currentRoll += (targetRoll - flight.currentRoll) * rollBlend;
    }

    const baseScale = THREE.MathUtils.lerp(0.56 * overviewBoost, 0.34, closeness);
    this.eagleMesh.position.set(px, py, pz);
    this.scratchEuler.set(-0.03, heading, flight.currentRoll, 'YXZ');
    this.eagleMesh.quaternion.setFromEuler(this.scratchEuler);
    this.eagleMesh.scale.setScalar(baseScale);

    const u = this.eagleMaterial.uniforms;
    u.uFlapPhase.value = flight.flapPhase;
    u.uFlapAmp.value = flight.flapAmp;
    u.uDihedral.value = THREE.MathUtils.lerp(0.16, 0.04, flight.flapAmp);
    (u.uSunDir.value as THREE.Vector3).copy(sunDir);
    (u.uSunColor.value as THREE.Color).copy(sunColor);
    (u.uAmbientColor.value as THREE.Color).copy(ambColor);
    u.uOpacity.value = opacity;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.flockMesh.geometry.dispose();
    this.flockMaterial.dispose();
    this.eagleMesh.geometry.dispose();
    this.eagleMaterial.dispose();
  }
}
