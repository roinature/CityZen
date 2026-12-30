import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { registerHooks } from 'node:module';
import type { WeatherUpdateContext } from '../src/scene/WeatherSystem.ts';

// WeatherSystem imports its cloud module the way the bundler resolves it, with `.js`.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const {
  WeatherSystem,
  WEATHER_KINDS,
  WEATHER_PRESETS,
  SEASON_WEATHER_WEIGHTS,
  pickSeasonalWeather,
} = await import('../src/scene/WeatherSystem.ts');

function makeContext(overrides: Partial<WeatherUpdateContext> = {}): WeatherUpdateContext {
  const camera = new THREE.PerspectiveCamera(40, 1.6, 0.1, 1000);
  camera.position.set(40, 18, 40);
  return {
    camera,
    focusTarget: new THREE.Vector3(32, 0, 32),
    closeness: 0,
    night: 0,
    golden: 0,
    season: 'spring',
    indoors: false,
    ...overrides,
  };
}

describe('WeatherSystem', () => {
  it('smoothly interpolates atmospheric parameters between weather states', () => {
    const scene = new THREE.Scene();
    const weather = new WeatherSystem(scene, 'clear');
    const ctx = makeContext();

    assert.equal(weather.getKind(), 'clear');
    assert.equal(weather.getParams().rainIntensity, 0);
    assert.equal(weather.getParams().sunMultiplier, 1);

    // Switch to rain (non-immediate) and verify smooth gliding rather than popping
    weather.setWeather('rain');
    weather.update(0.25, ctx);
    const early = weather.getParams();
    assert.ok(early.rainIntensity > 0 && early.rainIntensity < WEATHER_PRESETS.rain.rainIntensity,
      `expected partial rain transition, got ${early.rainIntensity}`);
    assert.ok(early.cloudCover > WEATHER_PRESETS.clear.cloudCover && early.cloudCover < WEATHER_PRESETS.rain.cloudCover);

    // Advance several seconds until converged near rain preset
    for (let i = 0; i < 160; i++) weather.update(0.2, ctx);
    const settled = weather.getParams();
    assert.ok(Math.abs(settled.rainIntensity - WEATHER_PRESETS.rain.rainIntensity) < 0.02);
    assert.ok(Math.abs(settled.cloudCover - WEATHER_PRESETS.rain.cloudCover) < 0.02);
    assert.ok(Math.abs(settled.sunMultiplier - WEATHER_PRESETS.rain.sunMultiplier) < 0.02);

    // Transition rain -> snow
    weather.setWeather('snow');
    for (let i = 0; i < 160; i++) weather.update(0.2, ctx);
    assert.ok(weather.getParams().rainIntensity < 0.02);
    assert.ok(weather.getParams().snowIntensity > 0.88);

    // Transition snow -> fog
    weather.setWeather('fog');
    for (let i = 0; i < 160; i++) weather.update(0.2, ctx);
    assert.ok(weather.getParams().fogDensity > 0.88);
    assert.ok(weather.getParams().snowIntensity < 0.02);
  });

  it('weights seasonal weather properly (snow only in winter, sunnier in summer)', () => {
    assert.equal(SEASON_WEATHER_WEIGHTS.spring.snow ?? 0, 0);
    assert.equal(SEASON_WEATHER_WEIGHTS.summer.snow ?? 0, 0);
    assert.equal(SEASON_WEATHER_WEIGHTS.autumn.snow ?? 0, 0);
    assert.ok(SEASON_WEATHER_WEIGHTS.winter.snow > 0.15);
    assert.ok(SEASON_WEATHER_WEIGHTS.summer.clear > SEASON_WEATHER_WEIGHTS.winter.clear);

    // Sample 200 draws per season with deterministic PRNG
    const seasons = ['spring', 'summer', 'autumn', 'winter'] as const;
    for (const season of seasons) {
      let seed = 1337;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const counts: Record<string, number> = {};
      for (const k of WEATHER_KINDS) counts[k] = 0;
      for (let i = 0; i < 200; i++) counts[pickSeasonalWeather(season, rng)]++;

      if (season === 'winter') {
        assert.ok(counts.snow > 20, `expected winter snow draws, got ${counts.snow}`);
      } else {
        assert.equal(counts.snow, 0, `expected 0 snow draws in ${season}, got ${counts.snow}`);
      }
    }
  });

  it('supports auto seasonal evolution and manual override', () => {
    let seed = 99;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const weather = new WeatherSystem(undefined, 'clear', rng);
    assert.equal(weather.isAuto(), true);

    // Manual override disables auto mode and prevents timer-driven changes
    weather.setWeather('storm', true);
    assert.equal(weather.isAuto(), false);
    assert.equal(weather.getKind(), 'storm');

    const ctx = makeContext({ season: 'summer' });
    for (let i = 0; i < 800; i++) weather.update(0.25, ctx);
    assert.equal(weather.getKind(), 'storm', 'manual override must stay locked');

    // Switching back to null re-enables auto mode and allows seasonal evolution
    weather.setWeather(null);
    assert.equal(weather.isAuto(), true);
    const observed = new Set<string>([weather.getKind()]);
    for (let i = 0; i < 2400; i++) {
      weather.update(0.25, ctx);
      observed.add(weather.getKind());
    }
    assert.ok(observed.size >= 2, 'auto mode should evolve weather over time');
  });

  it('suppresses precipitation and softens fog while indoors, then restores outdoors', () => {
    const scene = new THREE.Scene();
    const weather = new WeatherSystem(scene, 'rain');
    weather.setWeather('rain', true);

    const outdoorCtx = makeContext({ closeness: 1, indoors: false });
    weather.update(0.016, outdoorCtx);
    const { rain, snow, clouds } = weather.getMeshes();
    assert.equal(rain.visible, true);
    assert.equal(snow.visible, false);
    assert.equal(clouds.visible, true);
    const outdoorFog = weather.getEffectiveFogDensity();
    assert.ok(outdoorFog > 0.35);

    // Step indoors: rain and exterior clouds hide, fog softens sharply
    const indoorCtx = makeContext({ closeness: 1, indoors: true });
    weather.update(0.016, indoorCtx);
    assert.equal(rain.visible, false);
    assert.equal(snow.visible, false);
    assert.equal(clouds.visible, false);
    assert.ok(weather.getEffectiveFogDensity() < outdoorFog * 0.25);

    // Step back outdoors: rain and clouds return immediately
    weather.update(0.016, outdoorCtx);
    assert.equal(rain.visible, true);
    assert.equal(clouds.visible, true);

    // Same indoor suppression for snow
    weather.setWeather('snow', true);
    weather.update(0.016, outdoorCtx);
    assert.equal(snow.visible, true);
    assert.equal(rain.visible, false);
    weather.update(0.016, indoorCtx);
    assert.equal(snow.visible, false);
  });

  it('triggers storm lightning with thunder callback and decays cleanly', () => {
    const weather = new WeatherSystem(undefined, 'storm', () => 0.2);
    weather.setWeather('storm', true);
    const thunderStrengths: number[] = [];
    weather.onThunder = (s) => thunderStrengths.push(s);

    const ctx = makeContext({ closeness: 1 });
    let sawFlash = false;
    for (let i = 0; i < 80; i++) {
      weather.update(0.15, ctx);
      if (weather.getParams().lightningFlash > 0.5) sawFlash = true;
    }
    assert.ok(sawFlash, 'expected lightning flash during storm');
    assert.ok(thunderStrengths.length >= 1, 'expected onThunder callback');

    // Switch to clear and verify lightning decays to 0
    weather.setWeather('clear', true);
    for (let i = 0; i < 30; i++) weather.update(0.1, ctx);
    assert.equal(weather.getParams().lightningFlash, 0);
  });

  it('enforces single-draw-call non-shadow-casting meshes, zero-alloc snapshot, and view adaptation', () => {
    const scene = new THREE.Scene();
    const weather = new WeatherSystem(scene, 'rain');
    weather.setWeather('rain', true);
    const { clouds, rain, snow } = weather.getMeshes();

    assert.ok(clouds instanceof THREE.Mesh);
    for (const mesh of [clouds, rain, snow]) {
      assert.equal(mesh.castShadow, false);
      assert.equal(mesh.receiveShadow, false);
      assert.equal(mesh.frustumCulled, false);
    }

    // Zero-allocation lighting snapshot reuses the same object reference
    const snap1 = weather.getLightingSnapshot();
    const snap2 = weather.getLightingSnapshot();
    assert.equal(snap1, snap2);

    // Rain box scales wider in city overview (closeness=0) and tighter at street level (closeness=1)
    weather.update(0.016, makeContext({ closeness: 0 }));
    const overviewBoxX = ((rain.material as THREE.ShaderMaterial).uniforms.uBoxSize.value as THREE.Vector3).x;
    weather.update(0.016, makeContext({ closeness: 1 }));
    const streetBoxX = ((rain.material as THREE.ShaderMaterial).uniforms.uBoxSize.value as THREE.Vector3).x;
    assert.ok(overviewBoxX > streetBoxX * 2, `expected overview box (${overviewBoxX}) >> street box (${streetBoxX})`);
  });

  it('scales clouds with camera altitude and keeps orthographic slab behind near plane', () => {
    const weather = new WeatherSystem(undefined, 'partly-cloudy');
    weather.setWeather('partly-cloudy', true);
    const { clouds } = weather.getMeshes();
    const mat = clouds.material as THREE.ShaderMaterial;

    // Street-level perspective view: base scale = 1
    const streetCam = new THREE.PerspectiveCamera(40, 1.6, 0.1, 1000);
    streetCam.position.set(32, 2, 32);
    streetCam.lookAt(32, 2, 0);
    weather.update(0.016, makeContext({ camera: streetCam, closeness: 1 }));
    const streetScale = mat.uniforms.uCloudScale.value as number;
    assert.ok(Math.abs(streetScale - 1) < 0.01, `expected street uCloudScale ~1, got ${streetScale}`);
    assert.equal(mat.side, THREE.BackSide);

    // High regional perspective view: clouds scale up and density normalizes with slab thickness
    const highCam = new THREE.PerspectiveCamera(40, 1.6, 1, 3000);
    highCam.position.set(300, 260, 300);
    highCam.lookAt(32, 0, 32);
    weather.update(0.016, makeContext({ camera: highCam, closeness: 0 }));
    const highScale = mat.uniforms.uCloudScale.value as number;
    const highDensity = mat.uniforms.uDensity.value as number;
    const highThick = (mat.uniforms.uTop.value as number) - (mat.uniforms.uBase.value as number);
    assert.ok(highScale > 4, `expected high-altitude uCloudScale > 4, got ${highScale}`);
    assert.ok(highDensity * highThick < 35, `expected normalized optical depth, got ${highDensity * highThick}`);

    // High orthographic (isometric) view: bottom of cloud slab stays below ortho near plane bottom
    const frustum = 448;
    const aspect = 1.6;
    const orthoCam = new THREE.OrthographicCamera(
      (-frustum * aspect) / 2, (frustum * aspect) / 2, frustum / 2, -frustum / 2, 0.1, 1000,
    );
    const dist = 433;
    const pitch = THREE.MathUtils.degToRad(35.26);
    const flat = dist * Math.cos(pitch);
    orthoCam.position.set(32 + flat * Math.SQRT1_2, dist * Math.sin(pitch), 32 + flat * Math.SQRT1_2);
    orthoCam.lookAt(32, 0, 32);
    orthoCam.updateMatrixWorld();
    weather.update(0.016, makeContext({ camera: orthoCam, closeness: 0 }));

    const camDir = new THREE.Vector3();
    orthoCam.getWorldDirection(camDir);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(orthoCam.quaternion);
    const nearBottomY = orthoCam.position.y + orthoCam.near * camDir.y + orthoCam.bottom * camUp.y;
    const cloudBase = mat.uniforms.uBase.value as number;
    assert.equal(mat.side, THREE.BackSide);
    assert.ok(cloudBase < nearBottomY, `expected cloud base (${cloudBase}) < ortho near bottom (${nearBottomY})`);
  });
});
