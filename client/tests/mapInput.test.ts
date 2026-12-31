import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, type PlaceBuildingsPayload } from '@cityzen/shared';
import type { CameraController } from '../src/scene/CameraController.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { BuildMode } = await import('../src/input/BuildMode.ts');
const { MapInput } = await import('../src/input/MapInput.ts');
const VIEW = 40 * CELL_SIZE;
const at = (cell: number) => cell * CELL_SIZE + CELL_SIZE / 2;

function setup(type: BuildingType | null = BuildingType.RAIL_TRACK) {
  const classes = new Set<string>();
  const captures = new Set<number>();
  const canvas = Object.assign(new EventTarget(), {
    clientHeight: VIEW,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: VIEW, height: VIEW }),
    setPointerCapture: (id: number) => captures.add(id),
    hasPointerCapture: (id: number) => captures.has(id),
    releasePointerCapture: (id: number) => captures.delete(id),
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
  }) as unknown as HTMLCanvasElement;
  Object.assign(globalThis, { window: new EventTarget(), document: { elementFromPoint: () => canvas } });
  const camera = new THREE.OrthographicCamera(-VIEW / 2, VIEW / 2, VIEW / 2, -VIEW / 2, 0.1, 1000);
  camera.position.set(VIEW / 2, 100, VIEW / 2);
  camera.up.set(0, 0, -1);
  camera.lookAt(VIEW / 2, 0, VIEW / 2);
  camera.updateMatrixWorld();
  const build = new BuildMode(new THREE.Scene(), () => camera, canvas);
  const painted: PlaceBuildingsPayload[] = [];
  build.onPaint = stroke => painted.push(stroke);
  if (type) {
    build.setToolMode('build');
    build.select(type);
  }
  let pans = 0;
  let orbits = 0;
  const controls = {
    moveMap: () => pans++, orbit: () => orbits++, zoomByWheel: () => {},
  } as unknown as CameraController;
  const input = new MapInput(canvas, controls, build, () => false);
  function pointer(action: string, x: number, z: number, pointerType = 'touch', pointerId = 1, button = 0, buttons = action === 'up' ? 0 : button === 2 ? 2 : 1, target: EventTarget = canvas) {
    target.dispatchEvent(Object.assign(new Event(`pointer${action}`), {
      clientX: at(x), clientY: at(z), pointerType, pointerId, button, buttons,
      shiftKey: false, altKey: false, ctrlKey: false,
    }));
  }
  return { build, input, canvas, painted, pointer, pans: () => pans, orbits: () => orbits };
}

test('touch tap then drag adjusts pending rail and waits for confirmation', () => {
  const s = setup();
  s.pointer('down', 2, 3);
  s.pointer('up', 2, 3);
  s.pointer('down', 2, 3);
  s.pointer('move', 14, 3);
  s.pointer('up', 14, 3);
  assert.equal(s.pans(), 0);
  assert.equal(s.build.hasTouchPending(), true);
  assert.equal(s.painted.length, 0);
  s.build.confirmTouch();
  assert.deepEqual(s.painted[0].positions, Array.from({ length: 13 }, (_, i) => ({ x: i + 2, z: 3 })));
});

test('mouse and pen rail drags commit on release without moving the camera', () => {
  for (const pointerType of ['mouse', 'pen']) {
    const s = setup();
    s.pointer('down', 2, 3, pointerType);
    s.pointer('move', 14, 3, pointerType);
    s.pointer('up', 14, 3, pointerType);
    assert.equal(s.pans(), 0);
    assert.equal(s.painted.length, 1);
    assert.equal(s.painted[0].positions.length, 13);
    assert.equal(s.build.hasTouchPending(), false);
  }
});

test('touch pointer mode still pans the map', () => {
  const s = setup(null);
  s.pointer('down', 2, 3);
  s.pointer('move', 14, 3);
  s.pointer('up', 14, 3);
  assert.equal(s.pans(), 1);
  assert.equal(s.build.hasTouchPending(), false);
});

test('a second finger pans without extending a pending rail stroke', () => {
  const s = setup();
  s.pointer('down', 2, 3);
  s.pointer('up', 2, 3);
  s.pointer('down', 2, 3);
  s.pointer('down', 8, 3, 'touch', 2);
  s.pointer('move', 10, 3, 'touch', 2);
  s.pointer('up', 10, 3, 'touch', 2);
  s.pointer('move', 4, 3);
  s.pointer('up', 4, 3);
  assert.ok(s.pans() > 0);
  s.build.confirmTouch();
  assert.deepEqual(s.painted[0].positions, [{ x: 2, z: 3 }]);
});

test('right mouse dragging orbits without drawing rail', () => {
  const s = setup();
  s.pointer('down', 2, 3, 'mouse', 1, 2);
  s.pointer('move', 14, 3, 'mouse', 1, 2);
  s.pointer('up', 14, 3, 'mouse', 1, 2);
  assert.equal(s.orbits(), 1);
  assert.equal(s.painted.length, 0);
});

test('a drag move that reports no buttons just before the release does not drop the stroke', () => {
  for (const type of [BuildingType.RAIL_TRACK, BuildingType.ROAD_STREET, BuildingType.ZONE_RESIDENTIAL]) {
    const s = setup(type);
    s.pointer('down', 2, 3, 'mouse');
    s.pointer('move', 10, 3, 'mouse');
    // WebKit: the button is already up by the time this queued drag move is delivered.
    s.pointer('move', 12, 3, 'mouse', 1, -1, 0);
    s.pointer('up', 14, 3, 'mouse');
    assert.equal(s.painted.length, 1);
    assert.deepEqual(s.painted[0].positions.at(-1), { x: 14, z: 3 });
  }
});

test('a missed mouse release builds the stroke to where it was last held, without following hover', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup();
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 14, 3, 'mouse');
  // The webview lost pointerup; the next hover reports that no button is held.
  s.pointer('move', 20, 3, 'mouse', 1, -1, 0);
  t.mock.timers.tick(1000);
  assert.equal(s.painted.length, 1);
  assert.deepEqual(s.painted[0].positions, Array.from({ length: 13 }, (_, i) => ({ x: i + 2, z: 3 })));
  // A late release and further hovering add nothing.
  s.pointer('up', 20, 3, 'mouse');
  s.pointer('move', 22, 3, 'mouse', 1, -1, 0);
  t.mock.timers.tick(1000);
  assert.equal(s.painted.length, 1);
  // A fresh drag must start here, rather than extending the old stroke.
  s.pointer('down', 5, 8, 'mouse');
  s.pointer('move', 17, 8, 'mouse');
  s.pointer('up', 17, 8, 'mouse');
  assert.equal(s.painted.length, 2);
  assert.deepEqual(s.painted[1].positions, Array.from({ length: 13 }, (_, i) => ({ x: i + 5, z: 8 })));
});

test('cancelling while waiting for a release builds nothing', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup();
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 14, 3, 'mouse');
  s.pointer('move', 15, 3, 'mouse', 1, -1, 0);
  s.input.cancel();
  t.mock.timers.tick(1000);
  assert.equal(s.painted.length, 0);
});

test('a missed mouse release stops panning the city on hover', () => {
  const s = setup(null);
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 14, 3, 'mouse');
  const pans = s.pans();
  s.pointer('move', 20, 3, 'mouse', 1, -1, 0);
  s.pointer('move', 25, 3, 'mouse', 1, -1, 0);
  assert.equal(s.pans(), pans);
});

test('a new press recovers from a missed release even without an intervening hover', () => {
  const s = setup();
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 14, 3, 'mouse');
  s.pointer('down', 5, 8, 'mouse');
  s.pointer('move', 17, 8, 'mouse');
  s.pointer('up', 17, 8, 'mouse');
  assert.equal(s.painted.length, 2);
  assert.deepEqual(s.painted[0].positions.at(-1), { x: 14, z: 3 });
  assert.deepEqual(s.painted[1].positions[0], { x: 5, z: 8 });
});

test('window pointer cancellation clears rail drawing without placing it', () => {
  const s = setup();
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 14, 3, 'mouse');
  window.dispatchEvent(Object.assign(new Event('pointercancel'), { pointerId: 1 }));
  s.pointer('up', 14, 3, 'mouse');
  assert.equal(s.painted.length, 0);
});

test('losing pointer capture in place of a mouse release still builds the stroke', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const type of [BuildingType.RAIL_TRACK, BuildingType.ROAD_STREET, BuildingType.ZONE_RESIDENTIAL]) {
    const s = setup(type);
    s.pointer('down', 2, 3, 'mouse');
    s.pointer('move', 14, 3, 'mouse');
    // The webview drops capture at the release and never sends pointerup.
    (s.canvas as EventTarget).dispatchEvent(Object.assign(new Event('lostpointercapture'), { pointerId: 1 }));
    t.mock.timers.tick(1000);
    assert.equal(s.painted.length, 1);
    assert.deepEqual(s.painted[0].positions.at(-1), { x: 14, z: 3 });
    // Hovering afterwards neither extends nor repeats it.
    s.pointer('move', 20, 3, 'mouse', 1, -1, 0);
    t.mock.timers.tick(1000);
    assert.equal(s.painted.length, 1);
  }
});

test('a release that follows lost pointer capture ends the stroke where it was released', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup();
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 10, 3, 'mouse');
  (s.canvas as EventTarget).dispatchEvent(Object.assign(new Event('lostpointercapture'), { pointerId: 1 }));
  s.pointer('up', 14, 3, 'mouse', 1, 0, 0, window);
  t.mock.timers.tick(1000);
  assert.equal(s.painted.length, 1);
  assert.deepEqual(s.painted[0].positions.at(-1), { x: 14, z: 3 });
});

test('mouse release outside the canvas finishes the rail exactly once', () => {
  const s = setup();
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 14, 3, 'mouse');
  s.pointer('up', 14, 3, 'mouse', 1, 0, 0, window);
  assert.equal(s.painted.length, 1);
  s.pointer('up', 14, 3, 'mouse');
  assert.equal(s.painted.length, 1);
});

test('while building from a trip, drags turn the trip camera instead of the city camera', () => {
  const s = setup(null);
  const looks: Array<[number, number]> = [];
  s.input.look = { lookBy: (dx, dy) => looks.push([dx, dy]), zoomBy: () => {} };
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 14, 3, 'mouse');
  s.pointer('up', 14, 3, 'mouse');
  s.pointer('down', 14, 3, 'mouse', 1, 2);
  s.pointer('move', 14, 13, 'mouse', 1, 2);
  s.pointer('up', 14, 13, 'mouse', 1, 2);
  assert.equal(s.pans(), 0);
  assert.equal(s.orbits(), 0);
  const total = looks.reduce(([x, y], [dx, dy]) => [x + dx, y + dy], [0, 0]);
  assert.deepEqual(total, [12 * CELL_SIZE, 10 * CELL_SIZE]);
});

test('while building from a trip, a rail drag still builds', () => {
  const s = setup();
  s.input.look = { lookBy: () => assert.fail('a build drag must not look round'), zoomBy: () => {} };
  s.pointer('down', 2, 3, 'mouse');
  s.pointer('move', 14, 3, 'mouse');
  s.pointer('up', 14, 3, 'mouse');
  assert.equal(s.painted.length, 1);
});

test('optional freeform roads and rails preserve the drawn curve and switch back to tile strokes', async () => {
  const { CityRoom, createEmptyGrid } = await import('@cityzen/shared');
  for (const type of [BuildingType.ROAD_STREET, BuildingType.RAIL_TRACK]) {
    const s = setup(type);
    const room = new CityRoom('drawing', 'Town', 'owner', 'Mayor');
    room.state.grid = createEmptyGrid(); room.state.buildings = [];
    s.build.setCityState(room.state);
    s.build.setUnlimitedMoney(true);
    assert.equal(s.build.getTransportDrawMode(), 'tile');
    s.build.setTransportDrawMode('freeform');
    s.pointer('down', 2, 3, 'mouse');
    s.pointer('move', 8, 6, 'mouse');
    s.pointer('up', 14, 3, 'mouse');
    assert.equal(s.painted.length, 1);
    assert.ok(s.painted[0].freeformPath!.length > 3);
    assert.ok(s.painted[0].freeformPath!.some(p => p.z > 5));
    s.build.setTransportDrawMode('tile');
    s.pointer('down', 2, 12, 'mouse');
    s.pointer('up', 14, 12, 'mouse');
    assert.equal(s.painted.length, 2);
    assert.equal(s.painted[1].freeformPath, undefined);
    assert.ok(s.painted[1].positions.every(p => p.z === 12));
  }
});

test('a blocked freeform route reports its real reason, and lack of money only when funds are short', async () => {
  const { CityRoom, createEmptyGrid } = await import('@cityzen/shared');
  for (const type of [BuildingType.ROAD_STREET, BuildingType.RAIL_TRACK]) {
    for (const { money, water } of [{ money: 1e9, water: true }, { money: 1e9, water: false }, { money: 0, water: false }]) {
      const s = setup(type);
      const room = new CityRoom('drawing', 'Town', 'owner', 'Mayor');
      room.state.grid = createEmptyGrid(); room.state.buildings = [];
      room.state.resources.money = money;
      if (water) for (const column of room.state.grid.slice(7, 10)) for (const cell of column) cell.terrain = 'water';
      s.build.setCityState(room.state);
      s.build.setTransportDrawMode('freeform');
      let last: { affordable?: boolean; reason?: string } = {};
      s.build.onDragCostUpdate = (cost, affordable, _grading, reason) => { if (cost !== null) last = { affordable, reason }; };
      s.pointer('down', 2, 3, 'mouse');
      s.build.updatePreview(room.state); // the render loop does this every frame
      // The very start of a stroke has no pieces yet, which is not a money problem either.
      if (money) assert.equal(last.affordable, true);
      s.pointer('move', 14, 3, 'mouse');
      s.build.updatePreview(room.state);
      assert.equal(last.affordable, money > 0);
      assert.equal(last.reason, water ? 'Freeform routes need dry ground' : money ? undefined : 'Not enough money');
    }
  }
});

test('switching drawing modes discards a pending freeform touch route', async () => {
  const { CityRoom, createEmptyGrid } = await import('@cityzen/shared');
  const s = setup(BuildingType.RAIL_TRACK);
  const room = new CityRoom('drawing', 'Town', 'owner', 'Mayor');
  room.state.grid = createEmptyGrid(); room.state.buildings = [];
  s.build.setCityState(room.state);
  s.build.setTransportDrawMode('freeform');
  s.pointer('down', 2, 3); s.pointer('up', 2, 3);
  assert.equal(s.build.hasTouchPending(), true);
  s.build.setTransportDrawMode('tile');
  assert.equal(s.build.hasTouchPending(), false);
  s.build.confirmTouch();
  assert.equal(s.painted.length, 0);
});

test('double-clicking a tile in pointer mode fires onDoubleTap, but not in build mode or after a pan', () => {
  const s = setup(null);
  const drops: [number, number][] = [];
  s.input.onDoubleTap = (x, y) => drops.push([x, y]);

  // Two quick clicks on the same tile in pointer mode trigger onDoubleTap once.
  s.pointer('down', 10, 12, 'mouse');
  s.pointer('up', 10, 12, 'mouse');
  s.pointer('down', 10, 12, 'mouse');
  s.pointer('up', 10, 12, 'mouse');
  assert.deepEqual(drops, [[at(10), at(12)]]);

  // A third click right after does not re-trigger onDoubleTap.
  s.pointer('down', 10, 12, 'mouse');
  s.pointer('up', 10, 12, 'mouse');
  assert.equal(drops.length, 1);

  // Two clicks far apart do not count as a double-click.
  s.pointer('down', 28, 30, 'mouse');
  s.pointer('up', 28, 30, 'mouse');
  assert.equal(drops.length, 1);

  // Double-clicking in build mode must not trigger onDoubleTap.
  const b = setup(BuildingType.RAIL_TRACK);
  const buildDrops: [number, number][] = [];
  b.input.onDoubleTap = (x, y) => buildDrops.push([x, y]);
  b.pointer('down', 5, 5, 'mouse');
  b.pointer('up', 5, 5, 'mouse');
  b.pointer('down', 5, 5, 'mouse');
  b.pointer('up', 5, 5, 'mouse');
  assert.equal(buildDrops.length, 0);
});
