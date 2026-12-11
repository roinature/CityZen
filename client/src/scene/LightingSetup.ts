import * as THREE from 'three';
import { DEFAULT_GRID_SIZE, CELL_SIZE } from '@cityzen/shared';
import { SKY_GLSL } from './skyShader.js';

export interface LightingControls {
  setNight(isNight: boolean): void;
  /** Advance the day/night fade. Call once per frame. */
  update(deltaTime: number): void;
  /** Where the fade is: 0 day .. 1 night, eased. */
  getNight(): number;
  /** Unit direction towards the sun (the moon by night), written into `out`. */
  getSunDir(out: THREE.Vector3): THREE.Vector3;
}

interface LightPreset {
  sunIntensity: number;
  sunColor: THREE.Color;
  sunHeight: number;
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
  sunHeight: 46,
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
  sunHeight: 62,
  ambientIntensity: 0.1,
  ambientColor: new THREE.Color(0x404a80),
  hemiIntensity: 0.9,
  hemiSky: new THREE.Color(0x5a6aa8),
  hemiGround: new THREE.Color(0x1c2438),
  background: new THREE.Color(0x131b33),
};

const TRANSITION_SECONDS = 1.2;

// The camera looks along the grid diagonals (and rotates in 90° steps). A sun on
// the same diagonal hides every shadow behind its building and lights both
// visible walls identically, so keep it well off-diagonal.
const SUN_OFFSET_X = -52;
const SUN_OFFSET_Z = 24;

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
  varying vec3 vWorldDir;
  ${SKY_GLSL}
  void main() {
    gl_FragColor = vec4(skyRadiance(normalize(vWorldDir), normalize(uSunDir), uNight, uTime), 1.0);
  }`;

function createSkyDome(sunDir: THREE.Vector3): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const material = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uNight: { value: 0 },
      uTime: { value: 0 },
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
  const shadowSize = matchMedia('(pointer: coarse)').matches ? 2048 : 4096;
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

  const sunDir = new THREE.Vector3(SUN_OFFSET_X, DAY.sunHeight, SUN_OFFSET_Z).normalize();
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

  let blend = 0;  // 0 = day, 1 = night
  let target = 0;
  let eased = 0;
  let elapsed = 0;

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

  function apply(t: number): void {
    sun.intensity = lerp(DAY.sunIntensity, NIGHT.sunIntensity, t);
    sun.color.lerpColors(DAY.sunColor, NIGHT.sunColor, t);
    const sunY = lerp(DAY.sunHeight, NIGHT.sunHeight, t);
    sun.position.set(center + SUN_OFFSET_X, sunY, center + SUN_OFFSET_Z);
    ambient.intensity = lerp(DAY.ambientIntensity, NIGHT.ambientIntensity, t);
    ambient.color.lerpColors(DAY.ambientColor, NIGHT.ambientColor, t);
    hemi.intensity = lerp(DAY.hemiIntensity, NIGHT.hemiIntensity, t);
    hemi.color.lerpColors(DAY.hemiSky, NIGHT.hemiSky, t);
    hemi.groundColor.lerpColors(DAY.hemiGround, NIGHT.hemiGround, t);
    background.lerpColors(DAY.background, NIGHT.background, t);
    sky.material.uniforms.uNight.value = t;
    sky.material.uniforms.uSunDir.value.set(SUN_OFFSET_X, sunY, SUN_OFFSET_Z).normalize();
    if (dayEnv && nightEnv) {
      scene.environment = t > 0.5 ? nightEnv : dayEnv;
      scene.environmentIntensity = lerp(0.9, 0.35, t);
    }
  }

  apply(0);

  return {
    setNight(isNight: boolean): void {
      target = isNight ? 1 : 0;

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

    update(deltaTime: number): void {
      elapsed += deltaTime;
      sky.material.uniforms.uTime.value = elapsed;
      if (blend === target) return;
      const step = deltaTime / TRANSITION_SECONDS;
      blend = target > blend ? Math.min(target, blend + step) : Math.max(target, blend - step);
      // Smoothstep so the fade eases in and out
      eased = blend * blend * (3 - 2 * blend);
      apply(eased);
    },

    getNight(): number {
      return eased;
    },

    getSunDir(out: THREE.Vector3): THREE.Vector3 {
      return out.copy(sky.material.uniforms.uSunDir.value as THREE.Vector3);
    },
  };
}
