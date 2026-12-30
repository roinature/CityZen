import * as THREE from 'three';
import { DEFAULT_GRID_SIZE, CELL_SIZE } from '@cityzen/shared';
import { SKY_GLSL } from './skyShader.js';
import type { WeatherLightingSnapshot } from './WeatherSystem.js';
import { computeUnderwaterFogParams } from '../world/explore/UnderwaterEnvironment.js';

export interface LightingControls {
  /** Switches lamps and lit windows baked into materials on or off. */
  setNight(isNight: boolean): void;
  /**
   * Where the sun is (a unit vector, below the horizon at night), how dark it
   * is (0 day .. 1 night) and how golden the low sun is (0 .. 1).
   */
  setSky(sunDir: THREE.Vector3, night: number, golden: number): void;
  /** Applies weather atmosphere modulation (cloud cover, sun dimming, tint, lightning). */
  setWeather(weather: Readonly<WeatherLightingSnapshot>): void;
  /** Modulates sky visibility, background, and lighting tint while the camera is underwater. */
  setUnderwater(active: boolean, depth?: number): void;
  /** Drifts the clouds. Call once per frame. */
  update(deltaTime: number): void;
  /** 0 day .. 1 night. */
  getNight(): number;
  /** Unit direction towards the sun (the moon by night), written into `out`. */
  getSunDir(out: THREE.Vector3): THREE.Vector3;
}

interface LightPreset {
  sunIntensity: number;
  sunColor: THREE.Color;
  ambientIntensity: number;
  ambientColor: THREE.Color;
  hemiIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  background: THREE.Color;
}

const DAY: LightPreset = {
  sunIntensity: 2.75,
  sunColor: new THREE.Color(0xfff0d6),
  ambientIntensity: 0.14,
  ambientColor: new THREE.Color(0xc8dcff),
  hemiIntensity: 1.55,
  hemiSky: new THREE.Color(0x9ec5ff),
  hemiGround: new THREE.Color(0x4d5a70),
  background: new THREE.Color(0xc6d8ec),
};

const NIGHT: LightPreset = {
  sunIntensity: 0.9,
  sunColor: new THREE.Color(0x9db0e6),
  ambientIntensity: 0.1,
  ambientColor: new THREE.Color(0x404a80),
  hemiIntensity: 0.9,
  hemiSky: new THREE.Color(0x5a6aa8),
  hemiGround: new THREE.Color(0x1c2438),
  background: new THREE.Color(0x131b33),
};

/** Low sun's light and the sky behind it at sunrise and sunset. */
const GOLD_SUN = new THREE.Color(0xffa35a);
const GOLD_BACKGROUND = new THREE.Color(0xf2b48e);
const GOLD_HEMI_SKY = new THREE.Color(0xf6b896);
const OVERCAST_BG_DAY = new THREE.Color(0x96a4b5);
const STORM_BG_DAY = new THREE.Color(0x536073);
const OVERCAST_BG_NIGHT = new THREE.Color(0x0d1324);
/** The sky and the haze in a sandstorm. */
const DUST_DAY = new THREE.Color(0xcfa56c);
const DUST_NIGHT = new THREE.Color(0x1d1712);
const LIGHTNING_COLOR = new THREE.Color(0xdbe8ff);

/** How far the light sits from the middle of the plot, inside the shadow camera's reach. */
const LIGHT_DISTANCE = 75;
/** The shadow-casting light never drops below this height (unit y), so shadows stay readable. */
const MIN_LIGHT_Y = 0.3;
/** The light only moves once it has turned this far (radians): each move redraws every shadow map. */
const LIGHT_STEP = 0.012;

// Where the sun stood before the day cycle: well off the camera's diagonals.
const START_SUN = new THREE.Vector3(-52, 46, 24).normalize();

const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uNight;
  uniform float uTime;
  uniform float uCloudCover;
  uniform float uCloudDarkness;
  uniform float uSkyDesat;
  uniform float uLightning;
  uniform float uDust;
  uniform vec3 uDustColor;
  varying vec3 vWorldDir;
  ${SKY_GLSL}
  void main() {
    gl_FragColor = vec4(
      skyRadianceWeather(
        normalize(vWorldDir),
        normalize(uSunDir),
        uNight,
        uTime,
        uCloudCover,
        uCloudDarkness,
        uSkyDesat,
        uLightning
      ),
      1.0
    );
    // Thickest along the ground, where the sky meets the haze.
    float dust = uDust * mix(0.95, 0.55, smoothstep(0.0, 0.8, normalize(vWorldDir).y));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uDustColor, dust);
  }`;

function createSkyDome(sunDir: THREE.Vector3): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const material = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uNight: { value: 0 },
      uTime: { value: 0 },
      uCloudCover: { value: 0.45 },
      uCloudDarkness: { value: 0.12 },
      uSkyDesat: { value: 0.0 },
      uLightning: { value: 0.0 },
      uDust: { value: 0.0 },
      uDustColor: { value: new THREE.Color() },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 20), material);
  mesh.name = 'sky-dome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return { mesh, material };
}

function bakeSkyEnvironment(renderer: THREE.WebGLRenderer, sunDir: THREE.Vector3, night: number): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const { mesh, material } = createSkyDome(sunDir);
  material.uniforms.uNight.value = night;
  envScene.add(mesh);
  const rt = pmrem.fromScene(envScene, 0.02);
  mesh.geometry.dispose();
  material.dispose();
  pmrem.dispose();
  return rt.texture;
}

export function setupLighting(scene: THREE.Scene, renderer?: THREE.WebGLRenderer): LightingControls {
  const center = (DEFAULT_GRID_SIZE * CELL_SIZE) / 2;

  // Directional light (sun), aimed at the middle of the plot so the shadow
  // frustum covers the whole grid rather than the corner around the origin
  const sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.target.position.set(center, 0, center);
  scene.add(sun.target);
  sun.castShadow = true;
  const shadowSize = matchMedia('(pointer: coarse)').matches ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.camera.left = -50;
  sun.shadow.camera.right = 50;
  sun.shadow.camera.top = 50;
  sun.shadow.camera.bottom = -50;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 200;
  scene.add(sun);

  // Ambient fill light
  const ambient = new THREE.AmbientLight(0x404060, 0.6);
  scene.add(ambient);

  // Hemisphere light for natural sky/ground color
  const hemi = new THREE.HemisphereLight(0x87ceeb, 0x7ec850, 0.3);
  scene.add(hemi);

  const background = new THREE.Color();
  scene.background = background;

  const sunDir = START_SUN.clone();
  const sky = createSkyDome(sunDir);
  sky.mesh.position.set(center, 0, center);
  scene.add(sky.mesh);

  // Pre-baked sky environment maps (IBL) for crisp PBR reflections on cars, glass, and asphalt
  const dayEnv = renderer ? bakeSkyEnvironment(renderer, sunDir, 0) : null;
  const nightEnv = renderer ? bakeSkyEnvironment(renderer, sunDir, 1) : null;
  if (dayEnv) {
    scene.environment = dayEnv;
    scene.environmentIntensity = 0.9;
  }

  let night = 0;
  let elapsed = 0;
  let underwaterActive = false;
  let underwaterDepth = 0;
  const uwSunTint = new THREE.Color(0x6bd8ee);
  const uwHemiSky = new THREE.Color(0x3ba8c8);
  const uwHemiGround = new THREE.Color(0x0a3448);
  const uwFogColor = new THREE.Color();
  const lightDir = new THREE.Vector3();
  const placed = new THREE.Vector3(0, -1, 0);
  const weatherBgScratch = new THREE.Color();
  const weatherTintScratch = new THREE.Color(1, 1, 1);

  const weatherState: WeatherLightingSnapshot = {
    cloudCover: 0.45,
    cloudDarkness: 0.12,
    sunMultiplier: 1.0,
    ambientTintR: 1.0,
    ambientTintG: 1.0,
    ambientTintB: 1.0,
    skyDesaturation: 0.0,
    lightningFlash: 0.0,
    dust: 0.0,
  };

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  function apply(sunDirection: THREE.Vector3, t: number, golden: number): void {
    night = t;
    // By day the sun casts the shadows, by night the moon, opposite it; each fades out by the horizon.
    const moon = sunDirection.y < 0;
    lightDir.copy(sunDirection);
    if (moon) lightDir.negate();
    const across = Math.hypot(lightDir.x, lightDir.z) || 1;
    const y = Math.max(lightDir.y, MIN_LIGHT_Y);
    const k = Math.sqrt(1 - y * y) / across;
    lightDir.set(lightDir.x * k, y, lightDir.z * k);
    if (lightDir.angleTo(placed) > LIGHT_STEP) {
      placed.copy(lightDir);
      sun.position.copy(sun.target.position).addScaledVector(lightDir, LIGHT_DISTANCE);
    }

    const sunMul = moon ? lerp(1.0, 0.55, weatherState.cloudDarkness) : weatherState.sunMultiplier;
    const flash = weatherState.lightningFlash;

    sun.intensity = (moon
      ? NIGHT.sunIntensity * smooth(0, -0.2, sunDirection.y)
      : DAY.sunIntensity * smooth(-0.04, 0.25, sunDirection.y) * (1 - t)) * sunMul;
    if (moon) sun.color.copy(NIGHT.sunColor);
    else sun.color.lerpColors(DAY.sunColor, GOLD_SUN, golden * (1 - weatherState.cloudDarkness * 0.6));

    weatherTintScratch.setRGB(
      weatherState.ambientTintR,
      weatherState.ambientTintG,
      weatherState.ambientTintB,
    );

    ambient.intensity = lerp(DAY.ambientIntensity, NIGHT.ambientIntensity, t) * lerp(1.0, 1.35, weatherState.cloudDarkness * 0.5) + flash * 0.9;
    ambient.color.lerpColors(DAY.ambientColor, NIGHT.ambientColor, t).multiply(weatherTintScratch);
    if (flash > 0.001) ambient.color.lerp(LIGHTNING_COLOR, Math.min(1, flash * 0.75));

    hemi.intensity = lerp(DAY.hemiIntensity, NIGHT.hemiIntensity, t) * lerp(1.0, 0.78, weatherState.cloudDarkness * 0.65) + flash * 1.1;
    hemi.color.lerpColors(DAY.hemiSky, GOLD_HEMI_SKY, golden * 0.4 * (1 - weatherState.cloudDarkness * 0.5)).lerp(NIGHT.hemiSky, t).multiply(weatherTintScratch);
    if (flash > 0.001) hemi.color.lerp(LIGHTNING_COLOR, Math.min(1, flash * 0.7));
    hemi.groundColor.lerpColors(DAY.hemiGround, NIGHT.hemiGround, t);

    background.lerpColors(DAY.background, GOLD_BACKGROUND, golden * 0.6 * (1 - weatherState.cloudDarkness * 0.6)).lerp(NIGHT.background, t);
    weatherBgScratch.lerpColors(OVERCAST_BG_DAY, STORM_BG_DAY, weatherState.cloudDarkness).lerp(OVERCAST_BG_NIGHT, t);
    background.lerp(weatherBgScratch, weatherState.skyDesaturation * 0.85);
    const dustColor = sky.material.uniforms.uDustColor.value.lerpColors(DUST_DAY, DUST_NIGHT, t);
    background.lerp(dustColor, weatherState.dust * 0.95);
    sky.material.uniforms.uDust.value = weatherState.dust;
    if (flash > 0.001) background.lerp(LIGHTNING_COLOR, Math.min(0.65, flash * 0.5));

    sky.material.uniforms.uNight.value = t;
    sky.material.uniforms.uSunDir.value.copy(sunDirection);
    sky.material.uniforms.uCloudCover.value = weatherState.cloudCover;
    sky.material.uniforms.uCloudDarkness.value = weatherState.cloudDarkness;
    sky.material.uniforms.uSkyDesat.value = weatherState.skyDesaturation;
    sky.material.uniforms.uLightning.value = flash;

    if (dayEnv && nightEnv) {
      scene.environment = t > 0.5 ? nightEnv : dayEnv;
      scene.environmentIntensity = lerp(0.9, 0.35, t) * lerp(1.0, 0.62, weatherState.cloudDarkness);
    }

    // Underwater view: hide the above-water sky dome, match background to underwater fog,
    // and bathe the scene in filtered turquoise-blue light that deepens smoothly with depth.
    sky.mesh.visible = !underwaterActive;
    if (underwaterActive) {
      const depthT = THREE.MathUtils.clamp(underwaterDepth / 1.8, 0, 1);
      computeUnderwaterFogParams(underwaterDepth, t, uwFogColor);
      background.copy(uwFogColor);
      sun.intensity *= lerp(0.76, 0.44, depthT);
      sun.color.lerp(uwSunTint, lerp(0.55, 0.78, depthT));
      ambient.intensity = Math.max(ambient.intensity, lerp(0.28, 0.14, t));
      ambient.color.lerp(uwHemiSky, 0.72);
      hemi.intensity *= lerp(0.92, 0.68, depthT);
      hemi.color.lerp(uwHemiSky, 0.75);
      hemi.groundColor.lerp(uwHemiGround, 0.85);
      if (dayEnv && nightEnv) scene.environmentIntensity *= lerp(0.45, 0.25, depthT);
    }
  }

  apply(START_SUN, 0, 0);

  return {
    setNight(isNight: boolean): void {
      // Update emissive glow for buildings and cars
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material) {
          const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of materials) {
            if (mat instanceof THREE.MeshStandardMaterial && mat.emissive.getHex() !== 0) {
              if (mat.userData?.alwaysEmissive) continue;
              // Buildings have an emissiveMap, cars only have emissive color
              if (mat.emissiveMap) {
                mat.emissiveIntensity = isNight ? 0.4 : 0;
              } else {
                // Car lights: keep crisp daytime LED glow, brighter at night
                mat.emissiveIntensity = isNight ? 2.8 : 1.15;
              }
            }
          }
        }
      });
    },

    setSky(sunDirection: THREE.Vector3, t: number, golden: number): void {
      apply(sunDirection, t, golden);
    },

    setUnderwater(active: boolean, depth = 0): void {
      underwaterActive = active;
      underwaterDepth = active ? Math.max(0, depth) : 0;
    },

        setWeather(weather: Readonly<WeatherLightingSnapshot>): void {
      weatherState.cloudCover = weather.cloudCover;
      weatherState.cloudDarkness = weather.cloudDarkness;
      weatherState.sunMultiplier = weather.sunMultiplier;
      weatherState.ambientTintR = weather.ambientTintR;
      weatherState.ambientTintG = weather.ambientTintG;
      weatherState.ambientTintB = weather.ambientTintB;
      weatherState.skyDesaturation = weather.skyDesaturation;
      weatherState.lightningFlash = weather.lightningFlash;
      weatherState.dust = weather.dust;
    },

    update(deltaTime: number): void {
      elapsed += deltaTime;
      sky.material.uniforms.uTime.value = elapsed;
    },

    getNight(): number {
      return night;
    },

    getSunDir(out: THREE.Vector3): THREE.Vector3 {
      return out.copy(sky.material.uniforms.uSunDir.value as THREE.Vector3);
    },
  };
}
