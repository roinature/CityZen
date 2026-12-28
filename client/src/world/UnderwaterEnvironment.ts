import * as THREE from 'three';
import {
  resolveCultureEnvironment,
  type CultureConfig,
  type ResolvedCultureEnvironmentConfig,
} from '@cityzen/shared';

/** Seconds for the surface <-> underwater cross-fade. */
const FADE_SECONDS = 1.2;

/** Shared 0..1 fade of the underwater atmosphere, so switching between surface and underwater towns cross-fades. */
const sharedFade = { value: 1 };

export interface UnderwaterUpdateOptions {
  /** Optional 0..1 night factor (0 = midday, 1 = midnight). Derived from timeOfDay if omitted. */
  night?: number;
  /** Optional unit sun direction vector for Snell's window and light-shaft angle. */
  sunDir?: THREE.Vector3;
  /** True when Explore Mode's own close-range diving camera is submerged in surface water. */
  cameraSubmerged?: boolean;
}

const CEILING_VERTEX = /* glsl */ `
  varying vec2 vWorldXZ;
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldXZ = wp.xz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CEILING_FRAGMENT = /* glsl */ `
  uniform float uFade;
  uniform float uTime;
  uniform float uNight;
  uniform vec3 uWaterColor;
  uniform vec2 uCenterXZ;
  uniform vec2 uSunXZ;
  varying vec2 vWorldXZ;
  varying vec3 vWorldPos;

  float wave(vec2 p, float t) {
    float a = sin(p.x * 0.14 + t * 1.15) * cos(p.y * 0.12 - t * 0.85);
    float b = sin((p.x * 0.23 - p.y * 0.19) + t * 1.55);
    float c = cos((p.x * 0.37 + p.y * 0.31) - t * 2.05);
    return (a * 0.5 + b * 0.3 + c * 0.2);
  }

  float caustics(vec2 p, float t) {
    vec2 q = p * 0.095;
    float w1 = sin(q.x * 2.3 + sin(q.y * 1.9 + t * 0.9) + t * 1.2);
    float w2 = cos(q.y * 2.5 - cos(q.x * 2.1 - t * 1.1) + t * 0.85);
    float ridge = 1.0 - abs(w1 + w2) * 0.5;
    return pow(clamp(ridge, 0.0, 1.0), 4.0);
  }

  void main() {
    vec2 rel = vWorldXZ - uCenterXZ;
    float dist = length(rel);
    float horizonFade = 1.0 - smoothstep(140.0, 420.0, dist);

    // Snell's window bright overhead glow offset slightly toward sun
    vec2 sunRel = rel - uSunXZ * 38.0;
    float snell = exp(-dot(sunRel, sunRel) / 9500.0);

    float w = wave(vWorldXZ, uTime) * 0.5 + 0.5;
    float c = caustics(vWorldXZ, uTime);

    vec3 dayShallow = vec3(0.18, 0.72, 0.88);
    vec3 dayBright = vec3(0.62, 0.95, 1.00);
    vec3 nightShallow = vec3(0.05, 0.22, 0.34);
    vec3 nightBright = vec3(0.16, 0.45, 0.58);

    vec3 shallow = mix(dayShallow, nightShallow, uNight);
    vec3 bright = mix(dayBright, nightBright, uNight);

    vec3 col = mix(uWaterColor, shallow, 0.42 + w * 0.32 + snell * 0.45);
    col += bright * (c * mix(0.55, 0.22, uNight) + snell * mix(0.42, 0.14, uNight));
    col = mix(uWaterColor, col, horizonFade);

    float alpha = clamp((0.55 + snell * 0.28 + c * 0.18) * horizonFade, 0.0, 0.92);
    gl_FragColor = vec4(col, alpha * uFade);
  }
`;

const SHAFT_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SHAFT_FRAGMENT = /* glsl */ `
  uniform float uFade;
  uniform float uTime;
  uniform float uNight;
  uniform float uPhase;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.45);
    float vertical = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.82, 1.0, vUv.y));
    float shimmer = 0.72 + 0.28 * sin(uTime * 0.9 + uPhase + vUv.x * 12.566);
    float strength = mix(0.11, 0.025, uNight) * edge * vertical * shimmer;
    vec3 dayCol = vec3(0.32, 0.88, 0.98);
    vec3 nightCol = vec3(0.10, 0.48, 0.62);
    gl_FragColor = vec4(mix(dayCol, nightCol, uNight), strength * uFade);
  }
`;

const PLANKTON_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  attribute float aPhase;
  varying float vTwinkle;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.45 + aPhase) * 1.4;
    p.y += sin(uTime * 0.35 + aPhase * 1.7) * 0.9;
    p.z += cos(uTime * 0.4 + aPhase * 1.3) * 1.4;
    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    vTwinkle = 0.55 + 0.45 * sin(uTime * 1.8 + aPhase * 3.1);
    gl_PointSize = clamp(uSize * (120.0 / max(8.0, -mvPos.z)), 1.5, 7.5);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PLANKTON_FRAGMENT = /* glsl */ `
  uniform float uFade;
  uniform float uNight;
  varying float vTwinkle;
  void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float r = length(d);
    if (r > 0.5) discard;
    float soft = pow(1.0 - r * 2.0, 2.0);
    vec3 dayCol = vec3(0.58, 0.94, 1.0);
    vec3 nightCol = vec3(0.18, 0.96, 0.85);
    vec3 col = mix(dayCol, nightCol, uNight);
    float alpha = soft * vTwinkle * mix(0.45, 0.72, uNight);
    gl_FragColor = vec4(col, alpha * uFade);
  }
`;

const FISH_VERTEX = /* glsl */ `
  uniform float uTime;
  attribute float aPhase;
  varying vec3 vNormal;
  varying vec3 vColor;
  void main() {
    vec3 pos = position;
    // S-curve tail wag along local -X (fish head is +X, tail is -X)
    float tailFactor = clamp((-pos.x + 0.15) * 1.4, 0.0, 1.6);
    float wag = sin(uTime * 7.5 + aPhase + pos.x * 5.0) * 0.11 * tailFactor;
    pos.z += wag;

    vec4 worldPos = modelMatrix * instanceMatrix * vec4(pos, 1.0);
    vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(0.25, 0.85, 0.95);
    #endif
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FISH_FRAGMENT = /* glsl */ `
  uniform float uFade;
  uniform float uNight;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vNormal;
  varying vec3 vColor;
  void main() {
    vec3 n = normalize(vNormal);
    float topLight = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    float key = clamp(dot(n, normalize(vec3(0.3, 0.85, 0.35))) * 0.5 + 0.5, 0.0, 1.0);
    vec3 lit = vColor * (0.45 + 0.65 * key) + vec3(0.08, 0.28, 0.34) * topLight;
    // Subtle bioluminescent sheen at night
    lit = mix(lit, vColor * 0.85 + vec3(0.05, 0.25, 0.32), uNight * 0.55);
    float depth = gl_FragCoord.z / gl_FragCoord.w;
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * depth * depth);
    vec3 col = mix(lit, uFogColor, clamp(fogFactor, 0.0, 0.88));
    gl_FragColor = vec4(col, uFade);
  }
`;

const GLIDER_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform float uFlapMode; // 0 = shark S-curve, 1 = manta wing flap
  varying vec3 vNormal;
  void main() {
    vec3 pos = position;
    if (uFlapMode > 0.5) {
      // Manta ray graceful wing undulation along Z wingspan
      float wing = abs(pos.z);
      pos.y += sin(uTime * 2.1 + uPhase - wing * 0.9) * wing * 0.16;
    } else {
      // Shark body S-curve swim along -X
      float tail = clamp((-pos.x + 0.4) * 0.45, 0.0, 1.4);
      pos.z += sin(uTime * 3.4 + uPhase + pos.x * 1.4) * 0.24 * tail;
    }
    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GLIDER_FRAGMENT = /* glsl */ `
  uniform float uFade;
  uniform vec3 uColor;
  uniform vec3 uBellyColor;
  uniform float uNight;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vNormal;
  void main() {
    vec3 n = normalize(vNormal);
    float dorsal = smoothstep(-0.2, 0.35, n.y);
    vec3 base = mix(uBellyColor, uColor, dorsal);
    float key = clamp(dot(n, normalize(vec3(0.25, 0.9, 0.3))) * 0.5 + 0.5, 0.0, 1.0);
    vec3 lit = base * (0.4 + 0.7 * key) * mix(1.0, 0.58, uNight);
    float depth = gl_FragCoord.z / gl_FragCoord.w;
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * depth * depth);
    gl_FragColor = vec4(mix(lit, uFogColor, clamp(fogFactor, 0.0, 0.9)), uFade);
  }
`;

/** Builds a crisp low-poly fish geometry facing +X. */
function buildFishGeometry(): THREE.BufferGeometry {
  // Vertices for diamond body + forked tail + dorsal fin
  const verts = new Float32Array([
    // Nose (+X) to mid-body (left & right)
    0.42, 0.0, 0.0,   0.05, 0.14, 0.0,   0.05, 0.0, 0.09,
    0.42, 0.0, 0.0,   0.05, 0.0, -0.09,  0.05, 0.14, 0.0,
    0.42, 0.0, 0.0,   0.05, 0.0, 0.09,   0.05, -0.12, 0.0,
    0.42, 0.0, 0.0,   0.05, -0.12, 0.0,  0.05, 0.0, -0.09,
    // Mid-body to tail peduncle (-X)
    0.05, 0.14, 0.0,  -0.30, 0.0, 0.0,   0.05, 0.0, 0.09,
    0.05, 0.14, 0.0,   0.05, 0.0, -0.09, -0.30, 0.0, 0.0,
    0.05, -0.12, 0.0,  0.05, 0.0, 0.09,  -0.30, 0.0, 0.0,
    0.05, -0.12, 0.0, -0.30, 0.0, 0.0,   0.05, 0.0, -0.09,
    // Forked tail fin (double-sided)
    -0.26, 0.0, 0.0,  -0.48, 0.16, 0.0,  -0.38, 0.0, 0.0,
    -0.26, 0.0, 0.0,  -0.38, 0.0, 0.0,   -0.48, 0.16, 0.0,
    -0.26, 0.0, 0.0,  -0.38, 0.0, 0.0,   -0.48, -0.15, 0.0,
    -0.26, 0.0, 0.0,  -0.48, -0.15, 0.0, -0.38, 0.0, 0.0,
    // Dorsal fin
    0.10, 0.11, 0.0,  -0.12, 0.22, 0.0,  -0.16, 0.05, 0.0,
    0.10, 0.11, 0.0,  -0.16, 0.05, 0.0,  -0.12, 0.22, 0.0,
  ]);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geom.computeVertexNormals();
  return geom;
}

/** Builds a graceful low-poly manta ray geometry facing +X with wings along ±Z. */
function buildMantaGeometry(): THREE.BufferGeometry {
  const verts = new Float32Array([
    // Top surface (left & right swept diamond wings)
    1.25, 0.04, 0.0,   -0.15, 0.08, 2.55,  -0.95, 0.0, 0.0,
    1.25, 0.04, 0.0,   -0.95, 0.0, 0.0,    -0.15, 0.08, -2.55,
    // Bottom surface
    1.25, -0.08, 0.0,  -0.95, -0.06, 0.0,  -0.15, 0.02, 2.55,
    1.25, -0.08, 0.0,  -0.15, 0.02, -2.55, -0.95, -0.06, 0.0,
    // Dorsal ridge thickness
    1.25, 0.04, 0.0,   0.15, 0.24, 0.0,    -0.15, 0.08, 2.55,
    1.25, 0.04, 0.0,  -0.15, 0.08, -2.55,   0.15, 0.24, 0.0,
    -0.95, 0.0, 0.0,  -0.15, 0.08, 2.55,    0.15, 0.24, 0.0,
    -0.95, 0.0, 0.0,   0.15, 0.24, 0.0,    -0.15, 0.08, -2.55,
    // Whip tail
    -0.90, 0.0, 0.06,  -2.95, -0.03, 0.0,  -0.90, 0.0, -0.06,
    -0.90, 0.0, -0.06, -2.95, -0.03, 0.0,  -0.90, 0.0, 0.06,
  ]);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geom.computeVertexNormals();
  return geom;
}

/** Builds a sleek low-poly reef shark geometry facing +X. */
function buildSharkGeometry(): THREE.BufferGeometry {
  const verts = new Float32Array([
    // Nose to mid-body
    1.85, 0.0, 0.0,    0.25, 0.34, 0.0,    0.25, 0.0, 0.36,
    1.85, 0.0, 0.0,    0.25, 0.0, -0.36,   0.25, 0.34, 0.0,
    1.85, 0.0, 0.0,    0.25, 0.0, 0.36,    0.25, -0.26, 0.0,
    1.85, 0.0, 0.0,    0.25, -0.26, 0.0,   0.25, 0.0, -0.36,
    // Mid-body to tail
    0.25, 0.34, 0.0,  -1.65, 0.04, 0.0,    0.25, 0.0, 0.36,
    0.25, 0.34, 0.0,   0.25, 0.0, -0.36,  -1.65, 0.04, 0.0,
    0.25, -0.26, 0.0,  0.25, 0.0, 0.36,   -1.65, 0.04, 0.0,
    0.25, -0.26, 0.0, -1.65, 0.04, 0.0,    0.25, 0.0, -0.36,
    // Tall dorsal fin
    0.45, 0.28, 0.0,  -0.15, 0.92, 0.0,   -0.45, 0.20, 0.0,
    0.45, 0.28, 0.0,  -0.45, 0.20, 0.0,   -0.15, 0.92, 0.0,
    // Pectoral fins
    0.55, -0.08, 0.25,  0.05, -0.24, 1.15,  -0.30, -0.10, 0.22,
    0.55, -0.08, 0.25, -0.30, -0.10, 0.22,   0.05, -0.24, 1.15,
    0.55, -0.08, -0.25, -0.30, -0.10, -0.22, 0.05, -0.24, -1.15,
    0.55, -0.08, -0.25,  0.05, -0.24, -1.15, -0.30, -0.10, -0.22,
    // Crescent tail fin
    -1.50, 0.04, 0.0,  -2.35, 0.72, 0.0,  -1.85, 0.04, 0.0,
    -1.50, 0.04, 0.0,  -1.85, 0.04, 0.0,  -2.35, 0.72, 0.0,
    -1.50, 0.04, 0.0,  -1.85, 0.04, 0.0,  -2.18, -0.45, 0.0,
    -1.50, 0.04, 0.0,  -2.18, -0.45, 0.0, -1.85, 0.04, 0.0,
  ]);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geom.computeVertexNormals();
  return geom;
}

interface SchoolSpec {
  orbitRadius: number;
  speed: number;
  baseY: number;
  phase: number;
  offsetX: number;
  offsetZ: number;
  color: THREE.Color;
}

interface FishMember {
  school: number;
  localOffset: THREE.Vector3;
  scale: number;
  bobPhase: number;
}

interface GliderEntity {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  orbitRadius: number;
  speed: number;
  baseY: number;
  phase: number;
  centerX: number;
  centerZ: number;
  figure8: boolean;
}

/**
 * Self-contained Three.js controller that renders an opt-in underwater atmosphere
 * (deep ocean sky/fog, overhead shimmering ocean surface ceiling, volumetric light shafts,
 * floating plankton/bioluminescent marine snow, and overhead schooling fish, manta rays, & sharks)
 * whenever the active town's culture resolves to `environment.mode === 'underwater'`.
 *
 * Cleanly deactivates and restores normal surface sky, fog, and background when switching
 * back to any surface culture.
 */
export class UnderwaterEnvironment {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private built = false;
  private active = false;
  private elapsed = 0;
  /** 0 = fully surface, 1 = fully underwater; eased between the two when the town's environment changes. */
  private blend = 0;

  // Saved scene state for clean deactivation
  private prevFog: THREE.Fog | THREE.FogExp2 | null = null;
  private prevBackground: THREE.Color | THREE.Texture | THREE.CubeTexture | null = null;
  private prevSkyVisible: boolean | null = null;

  private readonly expFog = new THREE.FogExp2(0x08354f, 0.0045);
  private readonly waterColor = new THREE.Color(0x06263a);
  private readonly fogColor = new THREE.Color(0x08354f);
  private readonly dayLift = new THREE.Color(0x0e5c7a);
  private readonly nightDeep = new THREE.Color(0x02101b);
  private readonly workBg = new THREE.Color();
  private readonly workFog = new THREE.Color();
  private readonly surfaceBg = new THREE.Color();

  // Ceiling
  private ceilingMesh: THREE.Mesh | null = null;
  private ceilingMat: THREE.ShaderMaterial | null = null;

  // Light shafts
  private readonly shaftGroup = new THREE.Group();
  private readonly shaftMats: THREE.ShaderMaterial[] = [];
  private readonly shaftOffsets: { x: number; z: number }[] = [];

  // Marine snow / plankton
  private planktonPoints: THREE.Points | null = null;
  private planktonMat: THREE.ShaderMaterial | null = null;

  // Marine life
  private readonly marineGroup = new THREE.Group();
  private fishMesh: THREE.InstancedMesh | null = null;
  private fishMat: THREE.ShaderMaterial | null = null;
  private readonly schools: SchoolSpec[] = [];
  private readonly fishMembers: FishMember[] = [];
  private readonly gliders: GliderEntity[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly posScratch = new THREE.Vector3();
  private readonly nextScratch = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root.name = 'culture-underwater-environment';
    this.root.visible = false;
  }

  isActive(): boolean {
    return this.active;
  }

  private ensureBuilt(): void {
    if (this.built) return;
    this.built = true;

    // 1. Overhead shimmering ocean surface ceiling
    const ceilGeom = new THREE.PlaneGeometry(920, 920, 1, 1);
    ceilGeom.rotateX(Math.PI / 2);
    this.ceilingMat = new THREE.ShaderMaterial({
      vertexShader: CEILING_VERTEX,
      fragmentShader: CEILING_FRAGMENT,
      uniforms: {
        uFade: sharedFade,
        uTime: { value: 0 },
        uNight: { value: 0 },
        uWaterColor: { value: new THREE.Color(0x06263a) },
        uCenterXZ: { value: new THREE.Vector2(0, 0) },
        uSunXZ: { value: new THREE.Vector2(-0.5, 0.35) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.ceilingMesh = new THREE.Mesh(ceilGeom, this.ceilingMat);
    this.ceilingMesh.name = 'underwater-ceiling';
    this.ceilingMesh.frustumCulled = false;
    this.ceilingMesh.renderOrder = -20;
    this.root.add(this.ceilingMesh);

    // 2. Volumetric-style light shafts
    const shaftGeom = new THREE.CylinderGeometry(1.8, 8.5, 1, 10, 1, true);
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2 + (i % 3) * 0.27;
      const radius = 14 + (i % 4) * 16;
      const ox = Math.cos(angle) * radius;
      const oz = Math.sin(angle) * radius;
      this.shaftOffsets.push({ x: ox, z: oz });

      const mat = new THREE.ShaderMaterial({
        vertexShader: SHAFT_VERTEX,
        fragmentShader: SHAFT_FRAGMENT,
        uniforms: {
        uFade: sharedFade,
          uTime: { value: 0 },
          uNight: { value: 0 },
          uPhase: { value: i * 1.13 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.shaftMats.push(mat);

      const cone = new THREE.Mesh(shaftGeom, mat);
      cone.position.set(ox, 27, oz);
      cone.rotation.z = 0.14;
      cone.rotation.x = -0.08;
      cone.renderOrder = -10;
      this.shaftGroup.add(cone);
    }
    this.root.add(this.shaftGroup);

    // 3. Floating plankton / bioluminescent marine snow
    const count = 420;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 130;
      positions[i * 3 + 1] = 1.5 + rand() * 48;
      positions[i * 3 + 2] = (rand() - 0.5) * 130;
      phases[i] = rand() * Math.PI * 2;
    }
    const pGeom = new THREE.BufferGeometry();
    pGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    this.planktonMat = new THREE.ShaderMaterial({
      vertexShader: PLANKTON_VERTEX,
      fragmentShader: PLANKTON_FRAGMENT,
      uniforms: {
        uFade: sharedFade,
        uTime: { value: 0 },
        uNight: { value: 0 },
        uSize: { value: 2.2 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.planktonPoints = new THREE.Points(pGeom, this.planktonMat);
    this.planktonPoints.frustumCulled = false;
    this.root.add(this.planktonPoints);

    // 4. Overhead ambient marine life: 5 schools of colorful reef fish (125 fish)
    const schoolPalette = [0x22e8ff, 0xff8c42, 0xffd147, 0x3bf5a8, 0x7a9cff];
    for (let s = 0; s < 5; s++) {
      this.schools.push({
        orbitRadius: 16 + s * 6.5,
        speed: (s % 2 === 0 ? 1 : -1) * (0.14 + s * 0.025),
        baseY: 12 + s * 5.2,
        phase: s * 1.35,
        offsetX: (s - 2) * 7,
        offsetZ: ((s % 3) - 1) * 8,
        color: new THREE.Color(schoolPalette[s]),
      });
    }
    const totalFish = 125;
    const fishGeom = buildFishGeometry();
    const fishPhases = new Float32Array(totalFish);
    for (let i = 0; i < totalFish; i++) {
      const s = i % this.schools.length;
      fishPhases[i] = rand() * Math.PI * 2;
      this.fishMembers.push({
        school: s,
        localOffset: new THREE.Vector3(
          (rand() - 0.5) * 6.5,
          (rand() - 0.5) * 2.6,
          (rand() - 0.5) * 6.5,
        ),
        scale: 0.55 + rand() * 0.55,
        bobPhase: rand() * Math.PI * 2,
      });
    }
    fishGeom.setAttribute('aPhase', new THREE.InstancedBufferAttribute(fishPhases, 1));
    this.fishMat = new THREE.ShaderMaterial({
      vertexShader: FISH_VERTEX,
      fragmentShader: FISH_FRAGMENT,
      uniforms: {
        uFade: sharedFade,
        uTime: { value: 0 },
        uNight: { value: 0 },
        uFogColor: { value: new THREE.Color(0x08354f) },
        uFogDensity: { value: 0.0045 },
      },
      side: THREE.DoubleSide,
      transparent: true,
    });
    this.fishMesh = new THREE.InstancedMesh(fishGeom, this.fishMat, totalFish);
    this.fishMesh.frustumCulled = false;
    const tint = new THREE.Color();
    for (let i = 0; i < totalFish; i++) {
      const base = this.schools[this.fishMembers[i].school].color;
      tint.copy(base).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.08);
      this.fishMesh.setColorAt(i, tint);
    }
    if (this.fishMesh.instanceColor) this.fishMesh.instanceColor.needsUpdate = true;
    this.marineGroup.add(this.fishMesh);

    // 5. Graceful manta rays (4) & distant reef sharks (3)
    const mantaGeom = buildMantaGeometry();
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: GLIDER_VERTEX,
        fragmentShader: GLIDER_FRAGMENT,
        uniforms: {
        uFade: sharedFade,
          uTime: { value: 0 },
          uPhase: { value: i * 1.7 },
          uFlapMode: { value: 1.0 },
          uColor: { value: new THREE.Color(0x163852) },
          uBellyColor: { value: new THREE.Color(0x7ac7d9) },
          uNight: { value: 0 },
          uFogColor: { value: new THREE.Color(0x08354f) },
          uFogDensity: { value: 0.0045 },
        },
        side: THREE.DoubleSide,
        transparent: true,
      });
      const mesh = new THREE.Mesh(mantaGeom, mat);
      const scale = 1.15 + (i % 2) * 0.35;
      mesh.scale.setScalar(scale);
      mesh.frustumCulled = false;
      this.marineGroup.add(mesh);
      this.gliders.push({
        mesh,
        material: mat,
        orbitRadius: 24 + i * 9,
        speed: (i % 2 === 0 ? 1 : -1) * (0.085 + i * 0.012),
        baseY: 22 + i * 5.2,
        phase: i * 1.55,
        centerX: (i - 1.5) * 9,
        centerZ: ((i % 2) - 0.5) * 14,
        figure8: i % 2 === 0,
      });
    }

    const sharkGeom = buildSharkGeometry();
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: GLIDER_VERTEX,
        fragmentShader: GLIDER_FRAGMENT,
        uniforms: {
        uFade: sharedFade,
          uTime: { value: 0 },
          uPhase: { value: i * 2.1 + 0.6 },
          uFlapMode: { value: 0.0 },
          uColor: { value: new THREE.Color(0x2a4d64) },
          uBellyColor: { value: new THREE.Color(0x9bc4d4) },
          uNight: { value: 0 },
          uFogColor: { value: new THREE.Color(0x08354f) },
          uFogDensity: { value: 0.0045 },
        },
        side: THREE.DoubleSide,
        transparent: true,
      });
      const mesh = new THREE.Mesh(sharkGeom, mat);
      mesh.scale.setScalar(1.1 + i * 0.18);
      mesh.frustumCulled = false;
      this.marineGroup.add(mesh);
      this.gliders.push({
        mesh,
        material: mat,
        orbitRadius: 34 + i * 11,
        speed: (i % 2 === 0 ? -1 : 1) * (0.11 + i * 0.015),
        baseY: 26 + i * 6.0,
        phase: i * 2.2,
        centerX: (i - 1) * 12,
        centerZ: (1 - i) * 10,
        figure8: false,
      });
    }

    this.root.add(this.marineGroup);
    this.scene.add(this.root);
  }

  private activate(): void {
    this.ensureBuilt();
    this.prevFog = this.scene.fog;
    this.prevBackground = this.scene.background instanceof THREE.Color
      ? this.scene.background.clone()
      : this.scene.background;
    const skyDome = this.scene.getObjectByName('sky-dome');
    if (skyDome) {
      this.prevSkyVisible = skyDome.visible;
      skyDome.visible = false;
    }
    this.root.visible = true;
    this.active = true;
  }

  private deactivate(): void {
    if (!this.active) return;
    this.active = false;
    this.root.visible = false;

    const skyDome = this.scene.getObjectByName('sky-dome');
    if (skyDome && this.prevSkyVisible !== null) {
      skyDome.visible = this.prevSkyVisible;
    }
    this.prevSkyVisible = null;

    if (this.scene.fog === this.expFog) {
      this.scene.fog = this.prevFog;
    }
    if (this.prevBackground !== null) {
      if (this.scene.background instanceof THREE.Color && this.prevBackground instanceof THREE.Color) {
        this.scene.background.copy(this.prevBackground);
      } else {
        this.scene.background = this.prevBackground;
      }
    }
    this.prevFog = null;
    this.prevBackground = null;
  }

  /**
   * Advances underwater atmosphere visuals and synchronizes with the active culture.
   * Call once per frame after lighting/scene sky & fog updates.
   */
  update(
    dt: number,
    timeOfDay: number,
    cameraPos: THREE.Vector3,
    activeCulture?: Pick<CultureConfig, 'environment'> | null,
    opts?: UnderwaterUpdateOptions,
  ): void {
    const config: ResolvedCultureEnvironmentConfig = resolveCultureEnvironment(activeCulture);
    const wantUnderwater = config.mode === 'underwater';
    const step = Math.max(0, Math.min(dt, 0.1));
    if (!wantUnderwater) {
      if (!this.active) return;
      // Fade the deep-sea atmosphere back out to the surface sky and fog.
      this.blend = Math.max(0, this.blend - step / FADE_SECONDS);
      if (this.blend <= 0) {
        sharedFade.value = 0;
        this.deactivate();
        return;
      }
    } else {
      if (!this.active) {
        this.activate();
        this.blend = 0;
      }
      this.blend = Math.min(1, this.blend + step / FADE_SECONDS);
    }
    // Smoothstep so the cross-fade eases in and out.
    const fade = this.blend * this.blend * (3 - 2 * this.blend);
    sharedFade.value = fade;
    // Lighting has just written this frame's surface background and fog; fade from those.
    const surfaceBg = this.scene.background instanceof THREE.Color ? this.surfaceBg.copy(this.scene.background) : null;
    const surfaceFog = this.scene.fog;
    this.elapsed += step;

    // Derive 0..1 night factor (0 at noon, 1 at midnight)
    const night = opts?.night !== undefined
      ? THREE.MathUtils.clamp(opts.night, 0, 1)
      : THREE.MathUtils.clamp(0.5 + 0.5 * Math.cos(((timeOfDay - 12) / 12) * Math.PI), 0, 1);

    // Deep ocean background & exponential fog modulated by time of day
    this.waterColor.set(config.waterColor);
    this.fogColor.set(config.fogColor);
    const dayFactor = 1 - night;
    this.workBg.copy(this.waterColor).lerp(this.dayLift, dayFactor * 0.28).lerp(this.nightDeep, night * 0.62);
    this.workFog.copy(this.fogColor).lerp(this.dayLift, dayFactor * 0.24).lerp(this.nightDeep, night * 0.58);

    const skyDome = this.scene.getObjectByName('sky-dome');
    if (skyDome) skyDome.visible = false;

    if (!opts?.cameraSubmerged) {
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.copy(this.workBg);
      } else {
        this.scene.background = this.workBg.clone();
      }
      this.expFog.color.copy(this.workFog);
      this.expFog.density = config.fogDensity;
      this.scene.fog = this.expFog;
      if (fade < 1) {
        if (surfaceBg && this.scene.background instanceof THREE.Color) {
          this.scene.background.copy(surfaceBg).lerp(this.workBg, fade);
        }
        if (surfaceFog && surfaceFog !== this.expFog) {
          this.expFog.color.copy(surfaceFog.color).lerp(this.workFog, fade);
          // Linear surface fog has no density; match its far plane roughly.
          const surfaceDensity = surfaceFog instanceof THREE.FogExp2
            ? surfaceFog.density
            : 1.6 / Math.max(1, (surfaceFog as THREE.Fog).far ?? 400);
          this.expFog.density = surfaceDensity + (config.fogDensity - surfaceDensity) * fade;
        }
      }
    }

    const ceilY = config.ceilingHeight;
    const cx = cameraPos.x;
    const cz = cameraPos.z;

    // Update ocean surface ceiling
    if (this.ceilingMesh && this.ceilingMat) {
      this.ceilingMesh.position.set(cx, ceilY, cz);
      this.ceilingMat.uniforms.uTime.value = this.elapsed;
      this.ceilingMat.uniforms.uNight.value = night;
      this.ceilingMat.uniforms.uWaterColor.value.copy(this.workBg);
      this.ceilingMat.uniforms.uCenterXZ.value.set(cx, cz);
      if (opts?.sunDir) {
        this.ceilingMat.uniforms.uSunXZ.value.set(opts.sunDir.x, opts.sunDir.z);
      }
    }

    // Update light shafts around camera XZ
    const shaftHeight = Math.max(12, ceilY * 0.94);
    for (let i = 0; i < this.shaftGroup.children.length; i++) {
      const cone = this.shaftGroup.children[i];
      const off = this.shaftOffsets[i];
      cone.position.set(cx + off.x, ceilY - shaftHeight * 0.5, cz + off.z);
      cone.scale.set(1, shaftHeight, 1);
      const mat = this.shaftMats[i];
      mat.uniforms.uTime.value = this.elapsed;
      mat.uniforms.uNight.value = night;
    }

    // Update marine snow / plankton
    if (this.planktonPoints && this.planktonMat) {
      this.planktonPoints.position.set(cx, 0, cz);
      this.planktonMat.uniforms.uTime.value = this.elapsed;
      this.planktonMat.uniforms.uNight.value = night;
    }

    // Update overhead ambient marine life
    this.marineGroup.visible = config.ambientMarineLife;
    if (config.ambientMarineLife) {
      this.updateMarineLife(cx, cz, ceilY, night, config.fogDensity);
    }
  }

  private updateMarineLife(
    anchorX: number,
    anchorZ: number,
    ceilingHeight: number,
    night: number,
    fogDensity: number,
  ): void {
    const t = this.elapsed;
    const maxY = Math.max(16, ceilingHeight - 6);

    if (this.fishMesh && this.fishMat) {
      this.fishMat.uniforms.uTime.value = t;
      this.fishMat.uniforms.uNight.value = night;
      this.fishMat.uniforms.uFogColor.value.copy(this.workFog);
      this.fishMat.uniforms.uFogDensity.value = fogDensity;

      for (let i = 0; i < this.fishMembers.length; i++) {
        const m = this.fishMembers[i];
        const s = this.schools[m.school];
        const ang = t * s.speed + s.phase;
        const nextAng = ang + s.speed * 0.1;

        const y = Math.min(maxY, s.baseY + m.localOffset.y + Math.sin(t * 1.1 + m.bobPhase) * 0.65);
        this.posScratch.set(
          anchorX + s.offsetX + Math.cos(ang) * s.orbitRadius + m.localOffset.x,
          y,
          anchorZ + s.offsetZ + Math.sin(ang) * s.orbitRadius + m.localOffset.z,
        );
        this.nextScratch.set(
          anchorX + s.offsetX + Math.cos(nextAng) * s.orbitRadius + m.localOffset.x,
          y,
          anchorZ + s.offsetZ + Math.sin(nextAng) * s.orbitRadius + m.localOffset.z,
        );

        const dx = this.nextScratch.x - this.posScratch.x;
        const dz = this.nextScratch.z - this.posScratch.z;
        const heading = Math.atan2(-dz, dx);

        this.dummy.position.copy(this.posScratch);
        this.dummy.rotation.set(0, heading, 0);
        this.dummy.scale.setScalar(m.scale);
        this.dummy.updateMatrix();
        this.fishMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.fishMesh.instanceMatrix.needsUpdate = true;
    }

    for (const g of this.gliders) {
      const ang = t * g.speed + g.phase;
      const nextAng = ang + g.speed * 0.08;

      const evalPos = (a: number, out: THREE.Vector3) => {
        const x = anchorX + g.centerX + Math.cos(a) * g.orbitRadius;
        const z = anchorZ + g.centerZ + (g.figure8 ? Math.sin(a * 2) * g.orbitRadius * 0.55 : Math.sin(a) * g.orbitRadius);
        const y = Math.min(maxY, g.baseY + Math.sin(a * 1.5) * 1.8);
        return out.set(x, y, z);
      };

      evalPos(ang, this.posScratch);
      evalPos(nextAng, this.nextScratch);
      const dx = this.nextScratch.x - this.posScratch.x;
      const dy = this.nextScratch.y - this.posScratch.y;
      const dz = this.nextScratch.z - this.posScratch.z;
      const heading = Math.atan2(-dz, dx);
      const pitch = Math.atan2(dy, Math.hypot(dx, dz) || 1) * 0.5;

      g.mesh.position.copy(this.posScratch);
      g.mesh.rotation.set(0, heading, pitch);
      g.material.uniforms.uTime.value = t;
      g.material.uniforms.uNight.value = night;
      g.material.uniforms.uFogColor.value.copy(this.workFog);
      g.material.uniforms.uFogDensity.value = fogDensity;
    }
  }

  dispose(): void {
    this.deactivate();
    if (!this.built) return;
    this.scene.remove(this.root);

    this.ceilingMesh?.geometry.dispose();
    this.ceilingMat?.dispose();
    const sharedShaftGeom = (this.shaftGroup.children[0] as THREE.Mesh | undefined)?.geometry;
    sharedShaftGeom?.dispose();
    for (const m of this.shaftMats) m.dispose();
    this.planktonPoints?.geometry.dispose();
    this.planktonMat?.dispose();
    this.fishMesh?.geometry.dispose();
    this.fishMat?.dispose();

    const disposedGeoms = new Set<THREE.BufferGeometry>();
    for (const g of this.gliders) {
      if (!disposedGeoms.has(g.mesh.geometry)) {
        g.mesh.geometry.dispose();
        disposedGeoms.add(g.mesh.geometry);
      }
      g.material.dispose();
    }
    this.built = false;
  }
}
