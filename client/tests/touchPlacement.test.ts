import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, type PlaceBuildingsPayload, type Position } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { BuildMode } = await import('../src/input/BuildMode.ts');

// A top-down orthographic view where screen pixels equal world units (screen y → world z).
const VIEW = 40 * CELL_SIZE;
function setup() {
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: VIEW, height: VIEW }) } as HTMLCanvasElement;
  const camera = new THREE.OrthographicCamera(-VIEW / 2, VIEW / 2, VIEW / 2, -VIEW / 2, 0.1, 1000);
  camera.position.set(VIEW / 2, 100, VIEW / 2);
  camera.up.set(0, 0, -1);
  camera.lookAt(VIEW / 2, 0, VIEW / 2);
  camera.updateMatrixWorld();
  const build = new BuildMode(new THREE.Scene(), () => camera, canvas);
  const painted: PlaceBuildingsPayload[] = [];
  const placed: Position[] = [];
  const pending: Array<{ rotatable: boolean } | null> = [];
  build.onPaint = (stroke) => painted.push(stroke);
  build.onPlace = (pos) => placed.push(pos);
  build.onTouchPendingChange = (p) => pending.push(p);
  build.setToolMode('build');
  return { build, painted, placed, pending };
}
const at = (cell: number) => cell * CELL_SIZE + CELL_SIZE / 2;

test('touch zone: tap sets start, drag extends, nothing is built until confirm', () => {
  const { build, painted, pending } = setup();
  build.select(BuildingType.ZONE_RESIDENTIAL);

  assert.equal(build.touchTap(at(2), at(2)), true);
  assert.equal(build.hasTouchPending(), true);
  assert.deepEqual(pending.at(-1), { rotatable: false });

  // Gesture resets between touches must not drop the pending stroke.
  build.cancelInteraction();
  build.clearHover();

  // Drag starting away from the stroke moves its end by the finger's movement (+2, +1 cells).
  build.touchDragBegin(at(10), at(10));
  build.touchDragMove(at(12), at(11));
  build.touchDragEnd();
  assert.equal(painted.length, 0);

  build.confirmTouch();
  assert.equal(painted.length, 1);
  assert.equal(painted[0].positions.length, 6); // 3 × 2 cells from (2,2) to (4,3)
  assert.equal(build.hasTouchPending(), false);
  assert.equal(pending.at(-1), null);
});

test('touch road: a second tap sets the end of the stroke', () => {
  const { build, painted } = setup();
  build.select(BuildingType.ROAD_DIRT);
  build.touchTap(at(1), at(5));
  build.touchTap(at(6), at(5));
  build.confirmTouch();
  assert.equal(painted.length, 1);
  assert.deepEqual(painted[0].positions.map(p => p.x), [1, 2, 3, 4, 5, 6]);
});

test('touch building: ghost can be nudged, cancel builds nothing, confirm places at the final cell', () => {
  const { build, placed } = setup();
  build.select(BuildingType.PARK);

  build.touchTap(at(3), at(3));
  build.cancelTouch();
  assert.equal(placed.length, 0);
  assert.equal(build.hasTouchPending(), false);

  build.touchTap(at(3), at(3));
  build.touchDragBegin(at(20), at(20));
  build.touchDragMove(at(21), at(19));
  build.touchDragEnd();
  assert.equal(placed.length, 0);
  build.confirmTouch();
  assert.deepEqual(placed, [{ x: 4, z: 2 }]);
});

test('switching tools drops a pending touch placement', () => {
  const { build, placed, pending } = setup();
  build.select(BuildingType.PARK);
  build.touchTap(at(3), at(3));
  build.setToolMode('pointer');
  assert.equal(build.hasTouchPending(), false);
  assert.equal(pending.at(-1), null);
  build.confirmTouch();
  assert.equal(placed.length, 0);
  assert.equal(build.touchTap(at(3), at(3)), false);
});
