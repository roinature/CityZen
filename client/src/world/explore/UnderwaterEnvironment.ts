import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { ExploreWorld } from './ExploreWorld.js';

/** Default calm water surface height in world units. */
export const WATER_Y = 0.012;
/** Shallowest seabed depth right at the shoreline (world units). */
export const SEABED_MIN_DEPTH = 0.18;
/** Maximum open-ocean seabed depth (world units; ~13m at 5m/cell). */
export const SEABED_MAX_DEPTH = 2.6;
/** Minimum vertical clearance kept between the swimmer's centre and the seabed. */
export const SEABED_CLEARANCE = 0.085;
/** Minimum vertical clearance kept between the underwater camera and the seabed. */
export const CAMERA_SEABED_CLEARANCE = 0.065;

export interface UnderwaterWorldSample {
  isWater(x: number, z: number): boolean;
  shoreDistance?(x: number, z: number, reach?: number): number;
  groundY(x: number, z: number): number;
}

/**
 * Bathymetric seabed height in world units at cell coordinates (x, z).
 * Slopes smoothly from shallow water near the shore down to open-water depth,
 * and respects any sculpted terrain that dips even lower.
 */
export function seabedAt(world: UnderwaterWorldSample, x: number, z: number): number {
  const ground = world.groundY(x, z);
  if (!world.isWater(x, z)) return ground;
  const shore = typeof world.shoreDistance === 'function' ? Math.max(0, world.shoreDistance(x, z, 8)) : 4;
  const depth = SEABED_MIN_DEPTH + (SEABED_MAX_DEPTH - SEABED_MIN_DEPTH) * (1 - Math.exp(-shore * 0.45));
  const bathymetryY = WATER_Y - depth;
  return Math.min(bathymetryY, ground);
}

export interface UnderwaterFogParams {
  color: THREE.Color;
  near: number;
  far: number;
}

const UW_SHALLOW_DAY = new THREE.Color(0x116982);
const UW_DEEP_DAY = new THREE.Color(0x063852);
const UW_NIGHT = new THREE.Color(0x041826);

/**
 * Computes underwater fog color and visibility range for a given camera submersion
 * depth (in world units below the waterline) and night factor (0 day .. 1 night).
 */
export function computeUnderwaterFogParams(depth: number, night: number, outColor?: THREE.Color): UnderwaterFogParams {
  const depthT = THREE.MathUtils.clamp(depth / 1.8, 0, 1);
  const nightT = THREE.MathUtils.clamp(night, 0, 1);
  const color = (outColor ?? new THREE.Color()).lerpColors(UW_SHALLOW_DAY, UW_DEEP_DAY, depthT);
  color.lerp(UW_NIGHT, nightT * 0.85);
  const near = THREE.MathUtils.lerp(0.14, 0.06, depthT);
  const far = THREE.MathUtils.lerp(4.4, 2.3, depthT) * THREE.MathUtils.lerp(1.0, 0.72, nightT);
  return { color, near, far };
}

// ── Rising Underwater Bubbles ──────────────────────────────────────────────

const MAX_BUBBLES = 240;

const BUBBLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uScale;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uScale / max(0.05, -mv.z), 1.5, 22.0);
    vAlpha = aAlpha * smoothstep(0.08, 0.35, -mv.z);
  }
`;

const BUBBLE_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    // Translucent rim + crisp top-left specular highlight like a real air bubble.
    float rim = smoothstep(0.45, 0.92, r) * (1.0 - smoothstep(0.88, 1.0, r));
    float spec = exp(-dot(p - vec2(-0.32, 0.34), p - vec2(-0.32, 0.34)) * 18.0);
    float body = (1.0 - r * r) * 0.22;
    float alpha = vAlpha * clamp(body + rim * 0.72 + spec * 0.95, 0.0, 1.0);
    if (alpha < 0.01) discard;
    vec3 col = mix(vec3(0.68, 0.93, 1.0), vec3(1.0), clamp(spec + rim * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

/** Lightweight rising air bubbles emitted around a submerged swimmer. */
export class UnderwaterBubbles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX_BUBBLES * 3);
  private vel = new Float32Array(MAX_BUBBLES * 3);
  private size = new Float32Array(MAX_BUBBLES);
  private alpha = new Float32Array(MAX_BUBBLES);
  private life = new Float32Array(MAX_BUBBLES);
  private maxLife = new Float32Array(MAX_BUBBLES);
  private phase = new Float32Array(MAX_BUBBLES);
  private next = 0;
  private time = 0;
  private material: THREE.ShaderMaterial;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      vertexShader: BUBBLE_VERT,
      fragmentShader: BUBBLE_FRAG,
      uniforms: { uScale: { value: 500 } },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.name = 'underwater-bubbles';
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    const drawSize = new THREE.Vector2();
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      const target = renderer.getRenderTarget();
      if (target) drawSize.set(target.width, target.height);
      else renderer.getDrawingBufferSize(drawSize);
      const proj = (camera as THREE.PerspectiveCamera).projectionMatrix.elements[5] || 1;
      this.material.uniforms.uScale.value = drawSize.y * 0.5 * proj;
    };
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, diameter: number, life: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX_BUBBLES;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.size[i] = diameter;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.phase[i] = Math.random() * Math.PI * 2;
  }

  update(dt: number, waterAt: (x: number, z: number) => number): void {
    this.time += dt;
    const drag = Math.exp(-dt * 2.2);
    let any = false;
    for (let i = 0; i < MAX_BUBBLES; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const idx = i * 3;
      this.vel[idx] *= drag;
      this.vel[idx + 2] *= drag;
      // Buoyancy accelerates bubbles gently upward with a sideways wobble.
      this.vel[idx + 1] = Math.min(0.32, this.vel[idx + 1] + 0.28 * dt);
      const wobble = Math.sin(this.time * 6.5 + this.phase[i]) * 0.025;
      this.pos[idx] += (this.vel[idx] + wobble) * dt;
      this.pos[idx + 1] += this.vel[idx + 1] * dt;
      this.pos[idx + 2] += (this.vel[idx + 2] + Math.cos(this.time * 5.2 + this.phase[i]) * 0.02) * dt;
      const surface = waterAt(this.pos[idx], this.pos[idx + 2]);
      if (this.pos[idx + 1] >= surface - 0.005 || this.life[i] <= 0) {
        this.life[i] = 0;
        this.alpha[i] = 0;
        continue;
      }
      any = true;
      const t = 1 - this.life[i] / this.maxLife[i];
      const fadeIn = Math.min(1, t * 6);
      const fadeOut = Math.min(1, (1 - t) * 3.5);
      this.alpha[i] = 0.72 * fadeIn * fadeOut;
    }
    this.points.visible = any;
    if (any) {
      (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.points.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

// ── Procedural Caustic Seabed ──────────────────────────────────────────────

const SEABED_SPAN = 14;
const SEABED_SEGS = 42;
const SEABED_SNAP = 0.5;

const SEABED_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const SEABED_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uWaterY;
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  #include <fog_pars_fragment>

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  // Overlapping sine-warped caustic web projected onto the sand from waves above.
  float caustics(vec2 p, float t) {
    vec2 q = p * 3.8;
    float a = sin(q.x + sin(q.y * 1.15 + t * 1.4)) * cos(q.y + cos(q.x * 1.1 - t * 1.2));
    vec2 r = mat2(0.8, -0.6, 0.6, 0.8) * (p * 5.2 + vec2(t * 0.45, -t * 0.35));
    float b = sin(r.x + cos(r.y * 1.3 - t * 1.7)) * cos(r.y + sin(r.x * 1.2 + t * 1.5));
    float c = 1.0 - abs(a + b) * 0.65;
    return pow(clamp(c, 0.0, 1.0), 4.0);
  }

  void main() {
    float depth = max(0.0, uWaterY - vWorldPos.y);
    // Gentle sand ripples + subtle grain variation.
    float ripple = sin(vWorldPos.x * 14.0 + vWorldPos.z * 6.0 + vnoise(vWorldPos.xz * 2.5) * 2.5) * 0.5 + 0.5;
    float grain = vnoise(vWorldPos.xz * 18.0);
    vec3 shallowSand = vec3(0.46, 0.43, 0.31);
    vec3 deepSand = vec3(0.14, 0.23, 0.26);
    vec3 sand = mix(shallowSand, deepSand, smoothstep(0.2, 2.5, depth));
    sand *= 0.86 + 0.16 * ripple + 0.08 * grain;

    // Directional underwater sunlight + shimmering caustics that soften with depth.
    vec3 sunDir = normalize(vec3(0.35, 0.92, 0.2));
    float ndl = max(dot(normalize(vNormalW), sunDir), 0.25);
    float causticFade = exp(-depth * 0.55);
    float caust = caustics(vWorldPos.xz, uTime) * causticFade;
    vec3 col = sand * (0.45 + 0.65 * ndl) + vec3(0.22, 0.52, 0.58) * caust * 0.55;

    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
  }
`;

/**
 * Bathymetric sandy seabed mesh that tracks the swimmer when submerged so diving
 * reveals a contoured ocean floor with animated sunlight caustics.
 */
export class UnderwaterSeabed {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private lastSnapX = NaN;
  private lastSnapZ = NaN;

  constructor() {
    const geo = new THREE.PlaneGeometry(SEABED_SPAN, SEABED_SPAN, SEABED_SEGS, SEABED_SEGS);
    geo.rotateX(-Math.PI / 2);
    this.material = new THREE.ShaderMaterial({
      vertexShader: SEABED_VERT,
      fragmentShader: SEABED_FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 },
        uWaterY: { value: WATER_Y },
      }]),
      fog: true,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'underwater-seabed';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  update(dt: number, visible: boolean, world: ExploreWorld, x: number, z: number, waterY: number): void {
    this.mesh.visible = visible;
    if (!visible) return;
    this.material.uniforms.uTime.value += dt;
    this.material.uniforms.uWaterY.value = waterY;

    const snapX = Math.round(x / SEABED_SNAP) * SEABED_SNAP;
    const snapZ = Math.round(z / SEABED_SNAP) * SEABED_SNAP;
    if (snapX === this.lastSnapX && snapZ === this.lastSnapZ) return;
    this.lastSnapX = snapX;
    this.lastSnapZ = snapZ;

    this.mesh.position.set(snapX * CELL_SIZE, 0, snapZ * CELL_SIZE);
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const wx = snapX + pos.getX(i) / CELL_SIZE;
      const wz = snapZ + pos.getZ(i) / CELL_SIZE;
      // Gently tuck dry-land vertices slightly below y=0 so the seabed stays cleanly beneath the shoreline.
      const y = world.isWater(wx, wz) ? seabedAt(world, wx, wz) : Math.min(world.groundY(wx, wz) - 0.03, -0.02);
      pos.setY(i, y);
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
