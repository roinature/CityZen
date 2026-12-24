import * as THREE from 'three';
import { getCloudNoise } from './cloudNoise.js';

/**
 * Raymarched volumetric cloud layer (WebGL2).
 *
 * One box mesh hugging the cloud slab around the view anchor; its fragment shader marches each
 * pixel's ray through a Perlin-Worley density field baked into 3D textures, with a short light
 * march toward the sun for self-shadowing. Lighting: dual-lobe Henyey-Greenstein phase (silver
 * linings + soft back glow), Beer-Lambert with a multiple-scattering floor and powder term
 * (dark-cored, bright-edged billows), altitude ambient gradient, time-of-day tint and lightning.
 *
 * 1 draw call, depth-tested against the city, no shadows, no per-frame allocations.
 */

const VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  precision highp sampler3D;

  uniform sampler3D uShape;
  uniform sampler3D uDetail;
  uniform vec3 uCamPos;
  uniform vec3 uCamDir;
  uniform float uOrtho;
  uniform float uBase;
  uniform float uTop;
  uniform vec3 uAnchor;
  uniform float uRadius;
  uniform float uCoverage;
  uniform float uDensity;
  uniform float uCenterClear;
  uniform vec3 uWindOffset;
  uniform vec3 uDetailOffset;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientTop;
  uniform vec3 uAmbientBottom;
  uniform float uLightning;
  uniform float uOpacity;

  varying vec3 vWorldPos;

  #define STEPS 36
  #define LIGHT_STEPS 4
  #define PI 3.14159265

  const float SHAPE_SCALE = 1.0 / 48.0;
  const float WEATHER_SCALE = 1.0 / 240.0;
  const float DETAIL_SCALE = 1.0 / 12.0;

  float hg(float c, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
  }

  // Coverage varies across the sky so clouds bunch into fields with clear gaps between them
  float localCoverage(vec3 q) {
    float wm = texture(uShape, vec3(q.x * WEATHER_SCALE, 0.31, q.z * WEATHER_SCALE)).r;
    return clamp(uCoverage + (wm - 0.5) * 0.75 * (1.0 - uCoverage * 0.55), 0.0, 1.0);
  }

  // Flat base, rounded tops; heavy cover flattens into a fuller stratus-like deck
  float heightProfile(float h, float cov) {
    float bottom = smoothstep(0.0, mix(0.14, 0.05, cov), h);
    float top = 1.0 - smoothstep(mix(0.35, 0.7, cov), 1.0, h);
    return bottom * top;
  }

  float horizFade(vec3 p) {
    float r = length(p.xz - uAnchor.xz);
    float edge = 1.0 - smoothstep(uRadius * 0.6, uRadius, r);
    float centre = mix(1.0 - uCenterClear, 1.0, smoothstep(uRadius * 0.06, uRadius * 0.42, r));
    return edge * centre;
  }

  float shapeDensity(vec3 p, float cov) {
    float h = clamp((p.y - uBase) / (uTop - uBase), 0.0, 1.0);
    float s = texture(uShape, (p + uWindOffset) * SHAPE_SCALE).r;
    float thr = mix(0.74, 0.3, cov);
    float d = (s * heightProfile(h, cov) - thr) / (1.0 - thr) * 3.0;
    return clamp(d, 0.0, 1.0) * horizFade(p);
  }

  void main() {
    vec3 rd, ro;
    if (uOrtho > 0.5) {
      rd = uCamDir;
      ro = vWorldPos - rd * 2000.0;
    } else {
      ro = uCamPos;
      rd = normalize(vWorldPos - uCamPos);
    }

    // Ray vs. cloud slab
    float t0, t1;
    if (abs(rd.y) < 1e-4) {
      if (ro.y < uBase || ro.y > uTop) discard;
      t0 = 0.0; t1 = 1e5;
    } else {
      float a = (uBase - ro.y) / rd.y;
      float b = (uTop - ro.y) / rd.y;
      t0 = max(min(a, b), 0.0);
      t1 = max(a, b);
    }
    // ... clipped to the cylinder of sky around the anchor
    vec2 oc = ro.xz - uAnchor.xz;
    float A = dot(rd.xz, rd.xz);
    if (A > 1e-6) {
      float B = dot(oc, rd.xz);
      float C = dot(oc, oc) - uRadius * uRadius;
      float disc = B * B - A * C;
      if (disc < 0.0) discard;
      float sq = sqrt(disc);
      t0 = max(t0, (-B - sq) / A);
      t1 = min(t1, (-B + sq) / A);
    }
    if (t1 <= t0) discard;

    float stepSize = (t1 - t0) / float(STEPS);
    // Interleaved gradient noise jitter hides step banding
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = t0 + stepSize * jitter;

    float cosT = dot(rd, uSunDir);
    float phase = mix(1.0, (hg(cosT, 0.6) * 0.65 + hg(cosT, -0.25) * 0.35) * 4.0 * PI, 0.55);

    vec3 lightDir = normalize(vec3(uSunDir.x, max(abs(uSunDir.y), 0.25), uSunDir.z));
    float lightStep = (uTop - uBase) * 0.16 / lightDir.y;

    vec3 scat = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < STEPS; i++) {
      vec3 p = ro + rd * t;
      t += stepSize;
      float cov = localCoverage(p + uWindOffset);
      float d = shapeDensity(p, cov);
      if (d <= 0.0) continue;

      float h = clamp((p.y - uBase) / (uTop - uBase), 0.0, 1.0);
      // Detail erosion: wispy bottoms, billowy tops
      float det = texture(uDetail, (p + uDetailOffset) * DETAIL_SCALE).r;
      d = clamp((d - det * mix(0.85, 0.55, h)) * 1.25, 0.0, 1.0);
      if (uOrtho < 0.5) d *= smoothstep(6.0, 18.0, length(p - ro));
      if (d < 0.003) continue;

      // Light march toward the sun for self-shadowing
      float ld = 0.0;
      for (int j = 0; j < LIGHT_STEPS; j++) {
        ld += shapeDensity(p + lightDir * lightStep * (float(j) + 0.6), cov);
      }
      ld *= lightStep * uDensity;
      float beer = exp(-ld);
      float multi = exp(-ld * 0.25) * 0.6;
      float powder = 1.0 - exp(-d * uDensity * 6.0);
      float light = max(beer, multi) * mix(1.0, powder, 0.5);

      vec3 col = uSunColor * light * phase + mix(uAmbientBottom, uAmbientTop, h * h * (3.0 - 2.0 * h));
      // Self-shadow toward the base: grey bellies, bright crowns
      col *= mix(0.5, 1.0, smoothstep(0.0, 0.75, h));
      col += vec3(0.75, 0.84, 1.0) * uLightning * (1.0 - h * 0.6) * (0.4 + 0.6 * beer) * 2.5;

      float tr = exp(-d * uDensity * stepSize);
      scat += trans * col * (1.0 - tr);
      trans *= tr;
      if (trans < 0.02) break;
    }

    float alpha = (1.0 - trans) * uOpacity;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(scat * uOpacity, alpha);
  }
`;

export interface CloudFrame {
  camera: THREE.Camera;
  anchor: THREE.Vector3;
  /** 0 city overview .. 1 street level */
  closeness: number;
  cover: number;
  darkness: number;
  windSpeed: number;
  night: number;
  golden: number;
  lightning: number;
  sunDir?: THREE.Vector3;
}

const SHAPE_WRAP = 240;
const DETAIL_WRAP = 12;

export class VolumetricClouds {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly drift = new THREE.Vector3();
  private readonly detailDrift = new THREE.Vector3();

  private readonly daySun = new THREE.Color(1.0, 0.96, 0.9).multiplyScalar(1.9);
  private readonly goldSun = new THREE.Color(1.0, 0.62, 0.34).multiplyScalar(1.5);
  private readonly stormSun = new THREE.Color(0.16, 0.17, 0.2);
  private readonly nightSun = new THREE.Color(0.1, 0.13, 0.22);
  private readonly dayAmbTop = new THREE.Color(0.42, 0.5, 0.64);
  private readonly dayAmbBottom = new THREE.Color(0.24, 0.29, 0.38);
  private readonly goldAmbBottom = new THREE.Color(0.5, 0.36, 0.36);
  private readonly stormAmbTop = new THREE.Color(0.12, 0.13, 0.16);
  private readonly stormAmbBottom = new THREE.Color(0.07, 0.08, 0.1);
  private readonly nightAmbTop = new THREE.Color(0.05, 0.065, 0.11);
  private readonly nightAmbBottom = new THREE.Color(0.02, 0.025, 0.045);
  private readonly camDir = new THREE.Vector3();

  constructor() {
    const noise = getCloudNoise();
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uShape: { value: noise.shape },
        uDetail: { value: noise.detail },
        uCamPos: { value: new THREE.Vector3() },
        uCamDir: { value: new THREE.Vector3(0, -1, 0) },
        uOrtho: { value: 0 },
        uBase: { value: 16 },
        uTop: { value: 28 },
        uAnchor: { value: new THREE.Vector3() },
        uRadius: { value: 90 },
        uCoverage: { value: 0.5 },
        uDensity: { value: 0.6 },
        uCenterClear: { value: 0 },
        uWindOffset: { value: new THREE.Vector3() },
        uDetailOffset: { value: new THREE.Vector3() },
        uSunDir: { value: new THREE.Vector3(-0.6, 0.7, 0.35).normalize() },
        uSunColor: { value: new THREE.Color() },
        uAmbientTop: { value: new THREE.Color() },
        uAmbientBottom: { value: new THREE.Color() },
        uLightning: { value: 0 },
        uOpacity: { value: 1 },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.material);
    this.mesh.name = 'weather-clouds';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.raycast = () => {};
  }

  update(dt: number, f: CloudFrame): void {
    const u = this.material.uniforms;
    const k = THREE.MathUtils.clamp(f.closeness, 0, 1);
    const lerp = THREE.MathUtils.lerp;

    // Slab: seen from a raised camera it floats between the camera and the city, drifting over
    // the skyline; from a low camera (street view, explore mode) it sits high and deep overhead.
    // Zooming between the two carries the camera up through the layer.
    const camY = f.camera.position.y;
    const o = Math.max(k, 1 - THREE.MathUtils.smoothstep(camY, 13, 19));
    const belowTop = Math.max(12, camY * 0.6);
    const belowBase = Math.max(7, belowTop * 0.45 - f.cover * 1.5);
    const aboveBase = Math.max(20, camY + 14);
    const base = lerp(belowBase, aboveBase, o);
    const top = lerp(belowTop, aboveBase + 18 + f.cover * 6, o);
    const radius = lerp(Math.max(95, camY * 4), 240, o);

    this.mesh.position.set(f.anchor.x, (base + top) / 2, f.anchor.z);
    this.mesh.scale.set(radius * 2, top - base, radius * 2);
    this.mesh.updateMatrixWorld();

    const cam = f.camera;
    const camPos = cam.position;
    const inside = camPos.y > base && camPos.y < top
      && Math.hypot(camPos.x - f.anchor.x, camPos.z - f.anchor.z) < radius;
    this.material.side = inside ? THREE.BackSide : THREE.FrontSide;

    (u.uCamPos.value as THREE.Vector3).copy(camPos);
    cam.getWorldDirection(this.camDir);
    (u.uCamDir.value as THREE.Vector3).copy(this.camDir);
    u.uOrtho.value = (cam as THREE.OrthographicCamera).isOrthographicCamera ? 1 : 0;
    u.uBase.value = base;
    u.uTop.value = top;
    (u.uAnchor.value as THREE.Vector3).copy(f.anchor);
    u.uRadius.value = radius;
    // From above, cap coverage so even a storm leaves the city readable through gaps
    u.uCoverage.value = lerp(Math.min(f.cover * 0.82, 0.6), f.cover, o);
    u.uDensity.value = lerp(1.6, 3.2, f.darkness) * lerp(1.4, 0.9, o);
    u.uCenterClear.value = 0.6 * (1 - o);
    u.uOpacity.value = lerp(0.92, 1, o);
    u.uLightning.value = f.lightning;

    // Wind drift (wrapped on the noise periods so precision never degrades)
    const vx = 1.3 * f.windSpeed, vz = 0.52 * f.windSpeed;
    this.drift.x = (this.drift.x - vx * dt) % SHAPE_WRAP;
    this.drift.z = (this.drift.z - vz * dt) % SHAPE_WRAP;
    this.detailDrift.x = (this.detailDrift.x - vx * 1.35 * dt) % DETAIL_WRAP;
    this.detailDrift.y = (this.detailDrift.y - 0.18 * dt) % DETAIL_WRAP;
    this.detailDrift.z = (this.detailDrift.z - vz * 1.35 * dt) % DETAIL_WRAP;
    (u.uWindOffset.value as THREE.Vector3).copy(this.drift);
    (u.uDetailOffset.value as THREE.Vector3).copy(this.detailDrift);

    const sunDir = u.uSunDir.value as THREE.Vector3;
    if (f.sunDir) sunDir.copy(f.sunDir).normalize();

    // Time-of-day and storm tint
    const sun = u.uSunColor.value as THREE.Color;
    sun.copy(this.daySun).lerp(this.goldSun, f.golden * 0.8);
    sun.lerp(this.stormSun, f.darkness);
    sun.lerp(this.nightSun, f.night);
    const ambTop = u.uAmbientTop.value as THREE.Color;
    ambTop.copy(this.dayAmbTop).lerp(this.stormAmbTop, f.darkness).lerp(this.nightAmbTop, f.night);
    const ambBottom = u.uAmbientBottom.value as THREE.Color;
    ambBottom.copy(this.dayAmbBottom).lerp(this.goldAmbBottom, f.golden * 0.6)
      .lerp(this.stormAmbBottom, f.darkness).lerp(this.nightAmbBottom, f.night);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
