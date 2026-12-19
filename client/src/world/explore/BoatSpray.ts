import * as THREE from 'three';
import { waterGrain } from '../waterGrain.js';

const MAX = 900;
const GRAVITY = 3.4;

const VERT = /* glsl */`
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSeed;
  uniform float uScale;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale / max(0.05, -mv.z);
    // A puff drifting into the lens thins out instead of filling the view.
    vAlpha = aAlpha * smoothstep(0.35, 1.5, -mv.z);
  }
`;

/* Torn puffs rather than round dots, after the spray sheets of WateryJS (MIT). */
const FRAG = /* glsl */`
  uniform sampler2D uGrain;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    vec4 cloud = texture2D(uGrain, p * 0.3 + vSeed * vec2(7.23, 2.77));
    float r = length(p * 1.15 + (cloud.xy - 0.5) * 1.3);
    float core = (1.0 - smoothstep(0.0, 0.94, r)) * (1.0 - smoothstep(0.8, 1.0, length(p)));
    float grain = 0.08 + 1.1 * smoothstep(0.32, 0.85, cloud.z) + 0.2 * cloud.w;
    float alpha = vAlpha * min(1.0, core * grain * 1.15);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(mix(vec3(0.74, 0.85, 0.92), vec3(1.0), core), alpha);
  }
`;

/**
 * Spray thrown up by boats: the outboards' rooster tail, bow spray at speed,
 * and the burst of water from a collision. Particles live in world space, so
 * a stream hangs in the air behind the boat as it moves on.
 */
export class BoatSpray {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private maxLife = new Float32Array(MAX);
  private baseSize = new Float32Array(MAX);
  private next = 0;
  private material: THREE.ShaderMaterial;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from({ length: MAX }, () => Math.random()), 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 500 }, uGrain: { value: waterGrain() } },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.name = 'boat-spray';
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    // Point sizes are in world units: scale them each frame by the height of what is drawn to,
    // which is smaller than the canvas while the resolution is lowered.
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      const target = renderer.getRenderTarget();
      if (target) size.set(target.width, target.height);
      else renderer.getDrawingBufferSize(size);
      const proj = (camera as THREE.PerspectiveCamera).projectionMatrix.elements[5] || 1;
      this.material.uniforms.uScale.value = size.y * 0.5 * proj;
    };
  }

  /** One droplet; `size` is its diameter in cells. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.baseSize[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
  }

  /** A sheet of water thrown up and out from (x, z), for a hull strike. */
  burst(x: number, y: number, z: number, nx: number, nz: number, strength: number): void {
    const count = Math.round(80 + 220 * strength);
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const out = 0.3 + Math.random() * (0.8 + 1.6 * strength);
      // Biased along the contact normal, but splashing every way.
      const dx = Math.cos(a) * 0.7 + nx * 0.6, dz = Math.sin(a) * 0.7 + nz * 0.6;
      this.emit(
        x + (Math.random() - 0.5) * 0.08, y + Math.random() * 0.04, z + (Math.random() - 0.5) * 0.08,
        dx * out, 0.8 + Math.random() * (1.2 + 2.2 * strength), dz * out,
        0.016 + Math.random() * 0.03 * (1 + strength), 0.7 + Math.random() * 0.9,
      );
    }
  }

  /** Moves every droplet on; `waterAt` gives the surface height below a point. */
  update(dt: number, waterAt: (x: number, z: number) => number): void {
    const drag = Math.exp(-dt * 0.9);
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const j = i * 3;
      this.vel[j] *= drag;
      this.vel[j + 2] *= drag;
      this.vel[j + 1] -= GRAVITY * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      // Falling back into the sea ends a droplet as a puff of foam.
      const surface = waterAt(this.pos[j], this.pos[j + 2]);
      if (this.pos[j + 1] < surface && this.vel[j + 1] < 0) {
        this.pos[j + 1] = surface;
        this.vel[j] = this.vel[j + 1] = this.vel[j + 2] = 0;
        this.life[i] = Math.min(this.life[i], 0.35);
      }
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, t * 2.5) * 0.55;
      // Droplets spread into mist as they age.
      this.size[i] = this.baseSize[i] * (1 + (1 - t) * 1.6);
    }
    const geo = this.points.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
