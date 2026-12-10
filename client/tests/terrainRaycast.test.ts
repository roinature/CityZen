import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType,
  TRUE_TERRAIN_SCALE,
  buildHeightField,
  type CityState,
  type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { GridRaycaster, intersectGround } = await import('../src/input/Raycaster.ts');

const hills = buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE });
const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) } as unknown as HTMLCanvasElement;

/** An orthographic city camera looking at the plot from the south-east, 35° down. */
function cityCamera(): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-40, 40, 30, -30, 0.1, 1000);
  camera.position.set(32 + 60, 60, 32 + 60);
  camera.lookAt(32, 0, 32);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return camera;
}

function toScreen(point: THREE.Vector3, camera: THREE.Camera): [number, number] {
  const ndc = point.clone().project(camera);
  return [((ndc.x + 1) / 2) * 800, ((-ndc.y + 1) / 2) * 600];
}

test('flat ground is still the plane y = 0', () => {
  const flat = buildHeightField('judean-hills', undefined, { scale: 0 });
  const ray = new THREE.Ray(new THREE.Vector3(10, 50, 10), new THREE.Vector3(0.3, -1, 0.2).normalize());
  const expected = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())!;
  for (const field of [null, flat]) {
    const hit = intersectGround(ray, field, new THREE.Vector3())!;
    assert.ok(hit.distanceTo(expected) < 1e-9);
  }
  // Looking up never hits the ground.
  assert.equal(intersectGround(new THREE.Ray(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)), hills, new THREE.Vector3()), null);
});

test('rays stop on the first ground they meet, ridges included', () => {
  const camera = cityCamera();
  const raycaster = new THREE.Raycaster();
  let checked = 0;
  for (let sx = -0.9; sx <= 0.9; sx += 0.15) {
    for (let sy = -0.9; sy <= 0.9; sy += 0.15) {
      raycaster.setFromCamera(new THREE.Vector2(sx, sy), camera);
      const ray = raycaster.ray;
      const hit = intersectGround(ray, hills, new THREE.Vector3());
      if (!hit) continue;
      assert.ok(Math.abs(hit.y - hills.heightAt(hit.x, hit.z)) < 2e-3, `hit lies on the ground at ${hit.x.toFixed(2)},${hit.z.toFixed(2)}`);
      // Nothing earlier on the ray is underground.
      const tHit = ray.origin.distanceTo(hit);
      for (let t = tHit - 0.02; t > tHit - 60 && t > 0; t -= 0.02) {
        const p = ray.at(t, new THREE.Vector3());
        assert.ok(p.y >= hills.heightAt(p.x, p.z) - 1e-3, 'the ray passed under a ridge before the hit');
      }
      checked++;
    }
  }
  assert.ok(checked > 100);
});

test('clicks pick the cell and building drawn on the raised ground', () => {
  // The highest cell of the hills, where a flat-plane raycast is furthest off.
  let best = { x: 0, z: 0, y: -Infinity };
  for (let x = 2; x < 60; x++) {
    for (let z = 2; z < 60; z++) {
      const y = hills.heightAt(x + 0.5, z + 0.5);
      if (y > best.y) best = { x, z, y };
    }
  }
  assert.ok(best.y > 3, 'the test needs real hills');

  const camera = cityCamera();
  const raycaster = new GridRaycaster(canvas);
  GridRaycaster.setGround(hills);
  try {
    const [sx, sy] = toScreen(new THREE.Vector3(best.x + 0.5, best.y, best.z + 0.5), camera);
    assert.deepEqual(raycaster.getGridPosition(sx, sy, camera), { x: best.x, z: best.z });

    const hospital: PlacedBuilding = {
      id: 'h1', type: BuildingType.HEALTH_HOSPITAL, position: { x: best.x - 1, z: best.z - 1 }, placedBy: 'p1', placedAt: 0,
    };
    const state = { buildings: [hospital], grid: [] } as unknown as CityState;
    const pad = hills.padY({ x: best.x - 1, z: best.z - 1, w: 3, d: 3 });
    const [bx, by] = toScreen(new THREE.Vector3(best.x + 0.5, pad + 0.3, best.z + 0.5), camera);
    assert.equal(raycaster.pickBuilding(bx, by, camera, state)?.id, 'h1');
  } finally {
    GridRaycaster.setGround(null);
  }
});
