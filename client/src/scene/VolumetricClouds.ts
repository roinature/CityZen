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
  uniform vec3 uWeatherOffset;
  uniform vec3 uDetailOffset;
  uniform float uCloudScale;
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

  const float BASE_SHAPE_PERIOD = 56.0;
  const float BASE_WEATHER_PERIOD = 280.0;
  const float BASE_DETAIL_PERIOD = 14.0;

  float hg(float c, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
  }

  // Coverage varies across the sky so clouds bunch into fields with clear gaps between them.
  // Modulation scales down with uCoverage so clear skies stay clear instead of spawning clouds.
  float localCoverage(vec3 p) {
    float ws = BASE_WEATHER_PERIOD * uCloudScale;
    float wm = texture(uShape, vec3(p.x / ws + uWeatherOffset.x, 0.31, p.z / ws + uWeatherOffset.z)).r;
    float variation = (wm - 0.52) * 0.85 * smoothstep(0.0, 0.35, uCoverage) * (1.0 - uCoverage * 0.5);
    return clamp(uCoverage + variation, 0.0, 1.0);
  }

  // Flat base, rounded tops; heavy cover flattens into a fuller stratus-like deck
  float heightProfile(float h, float cov) {
    float bottom = smoothstep(0.0, mix(0.16, 0.06, cov), h);
    float top = 1.0 - smoothstep(mix(0.38, 0.72, cov), 1.0, h);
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
    float s = texture(uShape, p / (BASE_SHAPE_PERIOD * uCloudScale) + uWindOffset).r;
    float thr = mix(0.95, 0.34, cov);
    float d = (s * heightProfile(h, cov) - thr) / max(1.0 - thr, 0.05) * 1.9;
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
      float cov = localCoverage(p);
      float d = shapeDensity(p, cov);
      if (d <= 0.0) continue;

      float h = clamp((p.y - uBase) / (uTop - uBase), 0.0, 1.0);
      // Detail erosion: wispy bottoms, billowy tops (scales with uCloudScale)
      float det = texture(uDetail, p / (BASE_DETAIL_PERIOD * uCloudScale) + uDetailOffset).r;
      d = clamp((d - det * mix(0.65, 0.4, h)) * 1.25, 0.0, 1.0);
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
      float powder = 1.0 - exp(-d * uDensity * (uTop - uBase) * 0.35);
      float light = max(beer, multi) * mix(1.0, powder, 0.45);

      vec3 col = uSunColor * light * phase + mix(uAmbientBottom, uAmbientTop, h * h * (3.0 - 2.0 * h));
      // Self-shadow toward the base: grey bellies, bright crowns
      col *= mix(0.55, 1.0, smoothstep(0.0, 0.75, h));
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

const BASE_SHAPE_PERIOD = 56;
const BASE_WEATHER_PERIOD = 280;
const BASE_DETAIL_PERIOD = 14;

export class VolumetricClouds {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly drift = new THREE.Vector3();
  private readonly weatherDrift = new THREE.Vector3();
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
  private readonly camUp = new THREE.Vector3();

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
        uWeatherOffset: { value: new THREE.Vector3() },
        uDetailOffset: { value: new THREE.Vector3() },
        uCloudScale: { value: 1 },
        uSunDir: { value: new THREE.Vector3(-0.6, 0.7, 0.35).normalize() },
        uSunColor: { value: new THREE.Color() },
        uAmbientTop: { value: new THREE.Color() },
        uAmbientBottom: { value: new THREE.Color() },
        uLightning: { value: 0 },
        uOpacity: { value: 1 },
      },
      // Always render back faces of the slab bounding box so the camera near plane
      // (especially orthographic near planes at high zoom) never clips the top face
      // and creates a horizontal cutoff across the bottom of the viewport.
      side: THREE.BackSide,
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

    const cam = f.camera;
    const camPos = cam.position;
    const isOrtho = (cam as THREE.OrthographicCamera).isOrthographicCamera === true;
    cam.getWorldDirection(this.camDir);

    // Slab: seen from a raised camera it floats between the camera and the city, drifting over
    // the skyline; from a low camera (street view, explore mode) it sits high and deep overhead.
    // Zooming between the two carries the camera up through the layer.
    const camY = camPos.y;
    const o = Math.max(k, 1 - THREE.MathUtils.smoothstep(camY, 13, 19));

    // Scale cloud formations smoothly with altitude in overview so high regional views show
    // broad, natural weather systems instead of tiny repeating noise tiles.
    const viewScale = lerp(Math.max(1, camY / 42), 1, o);

    let belowBase = Math.max(9, Math.min(camY * 0.16, 10 + 4.5 * viewScale));
    if (isOrtho) {
      // Keep the bottom face strictly behind the orthographic near plane at every zoom/pitch.
      const orthoCam = cam as THREE.OrthographicCamera;
      this.camUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
      const nearBottomY = camPos.y + orthoCam.near * this.camDir.y + orthoCam.bottom * this.camUp.y;
      belowBase = Math.min(belowBase, Math.max(4, nearBottomY - 1.5));
    }
    const belowThick = Math.max(8, Math.min(camY * 0.24, 10 * viewScale));
    const belowTop = belowBase + belowThick;
    const aboveBase = Math.max(20, camY + 14);
    const base = lerp(belowBase, aboveBase, o);
    const top = lerp(belowTop, aboveBase + 18 + f.cover * 6, o);
    const radius = lerp(Math.max(110, camY * 4.5), 240, o);

    this.mesh.position.set(f.anchor.x, (base + top) / 2, f.anchor.z);
    this.mesh.scale.set(radius * 2, top - base, radius * 2);
    this.mesh.updateMatrixWorld();

    (u.uCamPos.value as THREE.Vector3).copy(camPos);
    (u.uCamDir.value as THREE.Vector3).copy(this.camDir);
    u.uOrtho.value = isOrtho ? 1 : 0;
    u.uBase.value = base;
    u.uTop.value = top;
    (u.uAnchor.value as THREE.Vector3).copy(f.anchor);
    u.uRadius.value = radius;
    u.uCloudScale.value = viewScale;

    // From above, cap coverage so even a storm leaves the city readable through gaps
    u.uCoverage.value = lerp(Math.min(f.cover * 0.78, 0.58), f.cover, o);
    // Normalize optical density against slab thickness so scaled-up high-altitude clouds
    // stay soft and volumetric instead of collapsing into solid opaque blobs.
    const thickness = Math.max(8, top - base);
    const densityScale = 16 / thickness;
    u.uDensity.value = lerp(1.5, 3.0, f.darkness) * lerp(0.85, 0.95, o) * densityScale;
    u.uCenterClear.value = 0.55 * (1 - o);
    u.uOpacity.value = lerp(0.82, 1, o);
    u.uLightning.value = f.lightning;

    // Wind drift accumulated in UV space (0..1) so wrapping is exact at any uCloudScale
    const vx = 1.3 * f.windSpeed, vz = 0.52 * f.windSpeed;
    const shapeStep = BASE_SHAPE_PERIOD * viewScale;
    const weatherStep = BASE_WEATHER_PERIOD * viewScale;
    const detailStep = BASE_DETAIL_PERIOD * viewScale;
    this.drift.x = (this.drift.x - (vx * dt) / shapeStep) % 1;
    this.drift.z = (this.drift.z - (vz * dt) / shapeStep) % 1;
    this.weatherDrift.x = (this.weatherDrift.x - (vx * dt) / weatherStep) % 1;
    this.weatherDrift.z = (this.weatherDrift.z - (vz * dt) / weatherStep) % 1;
    this.detailDrift.x = (this.detailDrift.x - (vx * 1.35 * dt) / detailStep) % 1;
    this.detailDrift.y = (this.detailDrift.y - (0.18 * dt) / detailStep) % 1;
    this.detailDrift.z = (this.detailDrift.z - (vz * 1.35 * dt) / detailStep) % 1;
    (u.uWindOffset.value as THREE.Vector3).copy(this.drift);
    (u.uWeatherOffset.value as THREE.Vector3).copy(this.weatherDrift);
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
