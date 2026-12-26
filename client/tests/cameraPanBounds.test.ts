import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

Object.assign(globalThis, { window: Object.assign(new EventTarget(), { innerWidth: 1280, innerHeight: 800 }) });

const { CameraController, mapPanBounds } = await import('../src/scene/CameraController.ts');
const { setGround } = await import('../src/world/ground.ts');

const SIZE = DEFAULT_GRID_SIZE * CELL_SIZE;
/** The pan reach past the town on screen, as it always was. */
const MARGIN = SIZE * 0.75;

function fakeScene() {
  let frustum = 50;
  return {
    camera: new THREE.PerspectiveCamera(40, 1.6, 0.1, 3000),
    getFrustumSize: () => frustum,
    setFrustumSize: (size: number) => { frustum = size; },
    isPerspective: () => true,
    getViewDistance: () => frustum * 1.37,
    setPerspective: () => {},
  };
}

function controller() {
  setGround(null);
  return new CameraController(fakeScene() as never);
}

/** Pan as far as it goes towards (x, z) and return where the view stopped. */
function panTo(camera: InstanceType<typeof CameraController>, x: number, z: number) {
  camera.lookAt(x, z);
  const t = camera.getTarget();
  return { x: t.x, z: t.z };
}

function zoomOutLimit(camera: InstanceType<typeof CameraController>): number {
  camera.setZoomPercent(0);
  camera.zoomByWheel(-1e6);
  return (camera as unknown as { targetZoom: number }).targetZoom;
}

const middle = (tile: number) => (tile + 0.5) * SIZE;
const SINGLE = { minX: -MARGIN, maxX: SIZE + MARGIN, minZ: -MARGIN, maxZ: SIZE + MARGIN };

test('a world of one town keeps the usual bounds around that town', () => {
  const camera = controller();
  camera.setWorldTowns([{ dx: 0, dz: 0 }]);
  assert.deepEqual(camera.getPanBounds(), SINGLE);
  assert.deepEqual(mapPanBounds(SIZE, []), SINGLE);
  const stopped = panTo(camera, -10000, -10000);
  assert.equal(stopped.x, -MARGIN);
  assert.equal(stopped.z, -MARGIN);
});

test('a multi-city world lets the view pan to every outermost town, including negative tiles', () => {
  const camera = controller();
  const towns = [
    { dx: 0, dz: 0 },
    { dx: -6, dz: 1 },
    { dx: -4, dz: -3 },
    { dx: 3, dz: 0 },
    { dx: 1, dz: 4 },
    { dx: -2, dz: 2 },
  ];
  camera.setWorldTowns(towns);
  const bounds = camera.getPanBounds();
  assert.equal(bounds.minX, -6 * SIZE - MARGIN);
  assert.equal(bounds.maxX, 4 * SIZE + MARGIN);
  assert.equal(bounds.minZ, -3 * SIZE - MARGIN);
  assert.equal(bounds.maxZ, 5 * SIZE + MARGIN);
  for (const { dx, dz } of towns) {
    const at = panTo(camera, middle(dx), middle(dz));
    assert.ok(Math.abs(at.x - middle(dx)) < 1e-9, 'town at dx=' + dx + ' can be centred');
    assert.ok(Math.abs(at.z - middle(dz)) < 1e-9, 'town at dz=' + dz + ' can be centred');
  }
  // A margin past the outermost town, so it can sit comfortably on screen.
  const past = panTo(camera, -6 * SIZE - MARGIN / 2, middle(1));
  assert.ok(Math.abs(past.x - (-6 * SIZE - MARGIN / 2)) < 1e-9);
  assert.equal(panTo(camera, -1e6, 0).x, bounds.minX);
});

test('founding a town or moving to another town keeps the whole world pannable', () => {
  const camera = controller();
  camera.setWorldTowns([{ dx: 0, dz: 0 }, { dx: -2, dz: 0 }]);
  assert.equal(camera.getPanBounds().minX, -2 * SIZE - MARGIN);

  // A new town founded further west.
  camera.setWorldTowns([{ dx: 0, dz: 0 }, { dx: -2, dz: 0 }, { dx: -5, dz: -1 }]);
  assert.equal(camera.getPanBounds().minX, -5 * SIZE - MARGIN);
  assert.equal(camera.getPanBounds().minZ, -1 * SIZE - MARGIN);

  // Moving into the town at dx=-5: offsets shift by +5 and the old towns are now east.
  camera.setWorldTowns([{ dx: 5, dz: 0 }, { dx: 3, dz: 0 }, { dx: 0, dz: 0 }, { dx: 1, dz: 1 }]);
  const bounds = camera.getPanBounds();
  assert.equal(bounds.minX, -MARGIN);
  assert.equal(bounds.maxX, 6 * SIZE + MARGIN);
  assert.ok(Math.abs(panTo(camera, middle(5), middle(0)).x - middle(5)) < 1e-9);
  assert.ok(Math.abs(panTo(camera, middle(1), middle(1)).z - middle(1)) < 1e-9);

  // A lone town again brings the usual bounds back.
  camera.setWorldTowns([]);
  assert.deepEqual(camera.getPanBounds(), SINGLE);
});

test('a wide world can zoom out far enough to frame all its towns; a single town keeps its zoom', () => {
  const single = controller();
  single.setWorldTowns([{ dx: 0, dz: 0 }]);
  const singleOut = zoomOutLimit(single);

  const wide = controller();
  wide.setWorldTowns([{ dx: 0, dz: 0 }, { dx: -8, dz: 0 }, { dx: 0, dz: 6 }, { dx: -3, dz: -4 }]);
  const wideOut = zoomOutLimit(wide);
  const bounds = wide.getPanBounds();
  assert.ok(wideOut > singleOut, 'a wide world zooms out further than a single town');
  assert.ok(wideOut >= bounds.maxX - bounds.minX, 'the whole width of the world fits');
  assert.ok(wideOut >= bounds.maxZ - bounds.minZ, 'the whole depth of the world fits');

  const small = controller();
  small.setWorldTowns([{ dx: 0, dz: 0 }, { dx: 1, dz: 0 }]);
  assert.equal(zoomOutLimit(small), singleOut, 'a small world keeps the usual zoom-out');
});
