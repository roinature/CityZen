import * as THREE from 'three';
import {
  CELL_SIZE,
  DEFAULT_GRID_SIZE,
  SCULPT_SUBDIVISIONS,
  WATER_SURFACE_Y,
  type HeightField,
  type WaterFloodingResult,
} from '@cityzen/shared';

const VERTEX_SHADER = /* glsl */ `
attribute float aFill;
attribute float aDepth;
attribute float aCrest;
attribute float aSeaFade;

uniform float uTime;

varying vec3 vWorldPos;
varying float vFill;
varying float vDepth;
varying float vCrest;
varying float vSeaFade;

void main() {
  vFill = aFill;
  vDepth = aDepth;
  vCrest = aCrest;
  vSeaFade = aSeaFade;

  vec3 pos = position;
  float waveScale = smoothstep(0.05, 0.4, aFill) * smoothstep(0.04, 0.3, aDepth) * aSeaFade;
  float w1 = sin(pos.x * 1.35 + pos.z * 0.92 + uTime * 2.1) * 0.007;
  float w2 = cos(pos.x * 2.17 - pos.z * 1.83 + uTime * 1.6) * 0.004;
  pos.y += (w1 + w2) * waveScale;

  vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPosition.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uShallowColor;
uniform vec3 uDeepColor;
uniform vec3 uFoamColor;
uniform vec3 uSkyColor;

varying vec3 vWorldPos;
varying float vFill;
varying float vDepth;
varying float vCrest;
varying float vSeaFade;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  if (vFill <= 0.01 || vSeaFade <= 0.01) discard;

  // Organic multi-octave scrolling water ripples (no grid artifacts)
  vec2 p = vWorldPos.xz;
  float n1 = valueNoise(p * 0.95 + vec2(uTime * 0.35, uTime * 0.22));
  float n2 = valueNoise(p * 2.15 + vec2(-uTime * 0.28, uTime * 0.41) + n1 * 0.6);
  float n3 = valueNoise(p * 4.4 + vec2(uTime * 0.52, -uTime * 0.31));
  float ripple = n1 * 0.45 + n2 * 0.38 + n3 * 0.17;

  // Depth-based color transition matching LandMap's coastal SEA palette
  float depthFactor = smoothstep(0.08, 1.45, vDepth);
  vec3 waterCol = mix(uShallowColor, uDeepColor, depthFactor);

  // Subtle sky Fresnel & gentle sunlit water shimmer
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fresnel = pow(1.0 - max(0.0, viewDir.y), 2.8);
  waterCol = mix(waterCol, uSkyColor, fresnel * 0.22);
  waterCol += vec3(0.055, 0.075, 0.085) * smoothstep(0.58, 0.88, ripple);

  // Soft shoreline & advancing streaming-wave foam
  float shoreFoam = (1.0 - smoothstep(0.02, 0.22, vDepth)) * (0.4 + 0.6 * n2);
  float streamFoam = vCrest * (0.5 + 0.5 * n3);
  float foam = clamp(max(shoreFoam * 0.45, streamFoam * 0.82), 0.0, 0.82);
  vec3 finalCol = mix(waterCol, uFoamColor, foam);

  // Translucent in shallow carved channels so the sandy bed shows through,
  // blending seamlessly into the natural sea via vSeaFade.
  float baseAlpha = mix(0.70, 0.94, depthFactor);
  float alpha = clamp((baseAlpha + foam * 0.12) * smoothstep(0.0, 0.22, vFill) * vSeaFade, 0.0, 0.96);

  gl_FragColor = vec4(finalCol, alpha);
}
`;

const FILL_SPEED = 2.8;   // ~0.36s per cell fill
const DRAIN_SPEED = 2.1;  // ~0.48s per cell drain
const HOP_FILL_DELAY_S = 0.055;
const MAX_FILL_DELAY_S = 0.85;
const HOP_DRAIN_DELAY_S = 0.035;
const MAX_DRAIN_DELAY_S = 0.45;

/**
 * 3D animated water surface mesh for player-sculpted flooded canals, harbors, and lakes.
 *
 * Uses BFS hop distances to drive a crisp streaming fill wave when water pours into newly
 * lowered channels, and a smooth receding drain animation when a channel is dammed.
 */
export class FloodedWaterMesh {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;

  private gridSize = DEFAULT_GRID_SIZE;
  private fill = new Float32Array(DEFAULT_GRID_SIZE * DEFAULT_GRID_SIZE);
  private targetFill = new Float32Array(DEFAULT_GRID_SIZE * DEFAULT_GRID_SIZE);
  private delay = new Float32Array(DEFAULT_GRID_SIZE * DEFAULT_GRID_SIZE);
  private lastHop = new Int16Array(DEFAULT_GRID_SIZE * DEFAULT_GRID_SIZE).fill(-1);
  private naturalWater = new Uint8Array(DEFAULT_GRID_SIZE * DEFAULT_GRID_SIZE);

  private activeField: HeightField | null = null;
  private hasActiveCells = false;
  private geometryDirty = false;
  private hiddenByOcean = false;
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.geometry = new THREE.BufferGeometry();
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uShallowColor: { value: new THREE.Color(0x5b9eb4) },
        uDeepColor: { value: new THREE.Color(0x3f7b96) },
        uFoamColor: { value: new THREE.Color(0xeaf6f9) },
        uSkyColor: { value: new THREE.Color(0xa6d2e6) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'flooded-water';
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** Clear all flooded water state (e.g. switching cities). */
  reset(): void {
    this.fill.fill(0);
    this.targetFill.fill(0);
    this.delay.fill(0);
    this.lastHop.fill(-1);
    this.naturalWater.fill(0);
    this.activeField = null;
    this.hasActiveCells = false;
    this.geometryDirty = false;
    this.mesh.visible = false;
  }

  /**
   * Sync target flooded cells from a WaterFloodingResult.
   * Newly flooded cells animate in progressively by BFS hop distance;
   * newly cut-off/drained cells recede smoothly.
   */
  sync(flooding: WaterFloodingResult, field: HeightField | null, instant = false, includeNaturalWater = false): void {
    const n = flooding.gridSize;
    if (n !== this.gridSize) {
      this.gridSize = n;
      this.fill = new Float32Array(n * n);
      this.targetFill = new Float32Array(n * n);
      this.delay = new Float32Array(n * n);
      this.lastHop = new Int16Array(n * n).fill(-1);
      this.naturalWater = new Uint8Array(n * n);
    }

    this.activeField = field;
    this.naturalWater.set(flooding.naturalWaterMask);

    let minNewHop = Infinity;
    let maxDrainHop = 0;
    const total = n * n;

    for (let i = 0; i < total; i++) {
      const nextIsFlooded = includeNaturalWater ? flooding.waterMask[i] === 1 : flooding.hopDistance[i] > 0;
      const prevTarget = this.targetFill[i] > 0.5;
      if (nextIsFlooded && !prevTarget) {
        if (flooding.hopDistance[i] < minNewHop) minNewHop = flooding.hopDistance[i];
      } else if (!nextIsFlooded && prevTarget) {
        if (this.lastHop[i] > maxDrainHop) maxDrainHop = this.lastHop[i];
      }
    }
    if (!Number.isFinite(minNewHop)) minNewHop = 1;

    let anyActive = false;
    for (let i = 0; i < total; i++) {
      const hop = flooding.hopDistance[i];
      const nextIsFlooded = includeNaturalWater ? flooding.waterMask[i] === 1 : hop > 0;
      const prevTarget = this.targetFill[i] > 0.5;

      if (nextIsFlooded) {
        this.targetFill[i] = 1;
        if (instant) {
          this.fill[i] = 1;
          this.delay[i] = 0;
        } else if (!prevTarget) {
          this.delay[i] = Math.min(MAX_FILL_DELAY_S, Math.max(0, hop - minNewHop) * HOP_FILL_DELAY_S);
        }
        this.lastHop[i] = hop;
        anyActive = true;
      } else {
        this.targetFill[i] = 0;
        if (instant) {
          this.fill[i] = 0;
          this.delay[i] = 0;
          this.lastHop[i] = -1;
        } else if (prevTarget && this.fill[i] > 0.001) {
          const oldHop = Math.max(1, this.lastHop[i]);
          this.delay[i] = Math.min(MAX_DRAIN_DELAY_S, Math.max(0, maxDrainHop - oldHop) * HOP_DRAIN_DELAY_S);
        }
        if (this.fill[i] > 0.001) anyActive = true;
      }
    }

    this.hasActiveCells = anyActive;
    this.geometryDirty = true;
    this.rebuildGeometry();
    this.mesh.visible = this.hasActiveCells && !this.hiddenByOcean;
  }

  /** Advance streaming fill/drain animations and surface ripples. Call once per frame. */
  update(dt: number, oceanVisible = false): void {
    this.hiddenByOcean = oceanVisible;
    if (!this.hasActiveCells) {
      this.mesh.visible = false;
      return;
    }

    const clampedDt = Math.min(0.1, Math.max(0, dt));
    this.time += clampedDt;
    this.material.uniforms.uTime.value = this.time;

    let animating = false;
    let stillActive = false;
    const total = this.gridSize * this.gridSize;

    for (let i = 0; i < total; i++) {
      const target = this.targetFill[i];
      const cur = this.fill[i];
      if (Math.abs(target - cur) > 1e-4) {
        animating = true;
        if (this.delay[i] > 0) {
          this.delay[i] = Math.max(0, this.delay[i] - clampedDt);
        } else if (target > cur) {
          this.fill[i] = Math.min(1, cur + clampedDt * FILL_SPEED);
        } else {
          this.fill[i] = Math.max(0, cur - clampedDt * DRAIN_SPEED);
          if (this.fill[i] <= 0.001) {
            this.fill[i] = 0;
            this.lastHop[i] = -1;
          }
        }
      }
      if (this.fill[i] > 0.001 || this.targetFill[i] > 0.5) {
        stillActive = true;
      }
    }

    this.hasActiveCells = stillActive;
    if (animating || this.geometryDirty) {
      this.geometryDirty = false;
      this.rebuildGeometry();
    }
    this.mesh.visible = this.hasActiveCells && !this.hiddenByOcean;
  }

  /**
   * Build a subdivided water mesh covering active sculpt-flooded cells (plus a subtle
   * bank overlap into sloping edges so z-buffer intersection forms smooth organic shorelines).
   */
  private rebuildGeometry(): void {
    const n = this.gridSize;
    const sub = SCULPT_SUBDIVISIONS;
    const side = n * sub + 1;
    const field = this.activeField;

    const activeCell = new Uint8Array(n * n);
    let activeCount = 0;
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const idx = z * n + x;
        if (this.fill[idx] > 0.005) {
          activeCell[idx] = 1;
          activeCount++;
        }
      }
    }

    if (activeCount === 0) {
      this.geometry.setIndex([]);
      this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
      this.geometry.setAttribute('aFill', new THREE.Float32BufferAttribute([], 1));
      this.geometry.setAttribute('aDepth', new THREE.Float32BufferAttribute([], 1));
      this.geometry.setAttribute('aCrest', new THREE.Float32BufferAttribute([], 1));
      this.geometry.setAttribute('aSeaFade', new THREE.Float32BufferAttribute([], 1));
      return;
    }

    const emitCell = new Uint8Array(activeCell);
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const idx = z * n + x;
        if (activeCell[idx]) continue;
        const touchesFlooded =
          (x > 0 && activeCell[idx - 1])
          || (x + 1 < n && activeCell[idx + 1])
          || (z > 0 && activeCell[idx - n])
          || (z + 1 < n && activeCell[idx + n]);
        if (!touchesFlooded) continue;

        const centerY = field ? field.heightAt(x + 0.5, z + 0.5) : 0;
        if (this.naturalWater[idx] === 1 || centerY > -0.04) {
          emitCell[idx] = 1;
        }
      }
    }

    const vertMap = new Int32Array(side * side).fill(-1);
    const positions: number[] = [];
    const fills: number[] = [];
    const depths: number[] = [];
    const crests: number[] = [];
    const seaFades: number[] = [];
    const indices: number[] = [];

    const sampleCellFill = (cx: number, cz: number): number => {
      if (cx < 0 || cx >= n || cz < 0 || cz >= n) return 0;
      const idx = cz * n + cx;
      if (this.fill[idx] > 0) return this.fill[idx];
      if (this.naturalWater[idx] === 1) return 1;
      return 0;
    };

    const getOrAddVertex = (ix: number, iz: number): number => {
      const key = iz * side + ix;
      const existing = vertMap[key];
      if (existing >= 0) return existing;

      const wx = ix / sub;
      const wz = iz / sub;
      const bedY = field ? field.heightAt(wx, wz) : 0;

      const cx0 = Math.max(0, Math.floor(wx - 0.001));
      const cx1 = Math.min(n - 1, Math.floor(wx + 0.001));
      const cz0 = Math.max(0, Math.floor(wz - 0.001));
      const cz1 = Math.min(n - 1, Math.floor(wz + 0.001));

      let maxFill = 0;
      let sumFill = 0;
      let count = 0;
      let touchesSculptFlooded = false;
      let allNaturalWater = true;

      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const idx = cz * n + cx;
          const f = sampleCellFill(cx, cz);
          if (f > maxFill) maxFill = f;
          sumFill += f;
          count++;
          if (activeCell[idx]) touchesSculptFlooded = true;
          if (this.naturalWater[idx] !== 1) allNaturalWater = false;
        }
      }

      const vFill = count > 0 ? Math.min(1, maxFill * 0.7 + (sumFill / count) * 0.3) : 0;
      const smoothFill = vFill * vFill * (3 - 2 * vFill);
      const startY = Math.min(WATER_SURFACE_Y - 0.02, Math.max(bedY - 0.04, WATER_SURFACE_Y - 0.42));
      const y = startY + (WATER_SURFACE_Y - startY) * smoothFill;
      const depth = Math.max(0, y - bedY);
      const crest = 4 * vFill * (1 - vFill);
      // Feather smoothly to 0 on outer natural-sea vertices so the canal mouth blends invisibly into the sea
      const seaFade = allNaturalWater && !touchesSculptFlooded ? 0.0 : 1.0;

      const vid = positions.length / 3;
      vertMap[key] = vid;
      positions.push(wx * CELL_SIZE, y, wz * CELL_SIZE);
      fills.push(vFill);
      depths.push(depth);
      crests.push(crest);
      seaFades.push(seaFade);
      return vid;
    };

    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        if (!emitCell[z * n + x]) continue;
        for (let sz = 0; sz < sub; sz++) {
          const iz = z * sub + sz;
          for (let sx = 0; sx < sub; sx++) {
            const ix = x * sub + sx;
            const a = getOrAddVertex(ix, iz);
            const b = getOrAddVertex(ix + 1, iz);
            const c = getOrAddVertex(ix, iz + 1);
            const d = getOrAddVertex(ix + 1, iz + 1);
            indices.push(a, c, b, b, c, d);
          }
        }
      }
    }

    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.geometry.setAttribute('aFill', new THREE.Float32BufferAttribute(fills, 1));
    this.geometry.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
    this.geometry.setAttribute('aCrest', new THREE.Float32BufferAttribute(crests, 1));
    this.geometry.setAttribute('aSeaFade', new THREE.Float32BufferAttribute(seaFades, 1));
    this.geometry.setIndex(indices);
    this.geometry.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
