import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, CityRoom, FARM_USES, ZoneDensity, type PlaceBuildingsPayload, type Position } from '@cityzen/shared';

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
  const scene = new THREE.Scene();
  const build = new BuildMode(scene, () => camera, canvas);
  const painted: PlaceBuildingsPayload[] = [];
  const placed: Position[] = [];
  const pending: Array<{ rotatable: boolean } | null> = [];
  build.onPaint = (stroke) => painted.push(stroke);
  build.onPlace = (pos) => placed.push(pos);
  build.onTouchPendingChange = (p) => pending.push(p);
  build.setToolMode('build');
  return { build, scene, painted, placed, pending };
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

test('agriculture shows a hover ghost before drawing and switches to the parcel preview during the drag', () => {
  const { build, scene, painted } = setup();
  const room = new CityRoom('farm-hover', 'Farm Hover', 'me', 'Me');
  room.state.buildings = [];
  for (const column of room.state.grid) for (const cell of column) Object.assign(cell, { buildingId: null, terrain: undefined });
  room.state.grid[8][8].terrain = 'water';
  room.state.resources.money = 1e9;

  build.setCityState(room.state);
  build.select(BuildingType.ZONE_AGRICULTURE, 'greenhouse');
  build.hover(at(6), at(6));
  build.updatePreview(room.state);
  assert.equal(scene.children.length, 1);
  const ghost = scene.children[0];
  const padColor = () => (scene.children[0].children[0] as THREE.Mesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>).material.color.getHexString();
  assert.equal(padColor(), FARM_USES.greenhouse.color.slice(1));
  assert.deepEqual([ghost.position.x, ghost.position.z], [at(6), at(6)]);

  build.hover(at(7), at(7));
  build.updatePreview(room.state);
  assert.equal(scene.children[0], ghost);
  assert.deepEqual([ghost.position.x, ghost.position.z], [at(7), at(7)]);
  build.hover(at(8), at(8));
  build.updatePreview(room.state);
  assert.notEqual(padColor(), FARM_USES.greenhouse.color.slice(1));
  assert.equal(painted.length, 0);

  assert.ok(build.startDraw(at(10), at(10)));
  build.hover(at(13), at(13));
  build.updatePreview(room.state);
  assert.ok(scene.children[0].children[0] instanceof THREE.InstancedMesh);
  build.finishDraw(at(13), at(13));
  assert.equal(painted[0].positions.length, 16);
  assert.equal(painted[0].farmUse, 'greenhouse');
});

test('zone preview quotes the streets and leveling the host then charges for', () => {
  const { build, painted } = setup();
  const room = new CityRoom('a', 'A', 'me', 'Me');
  for (const column of room.state.grid) for (const cell of column) Object.assign(cell, { buildingId: null, terrain: undefined });
  room.state.buildings = [];
  // A slope beside the street: leveled with it, so its lots can be zoned in the same stroke.
  for (let x = 12; x < 16; x++) room.state.grid[x][11].terrain = 'steep';
  room.state.resources.money = 1e9;
  let quoted: number | null = null;
  let leveling = 0;
  build.onDragCostUpdate = (cost, _affordable, gradingCost = 0) => { quoted = cost; leveling = gradingCost; };
  build.setCityState(room.state);
  build.select(BuildingType.ZONE_RESIDENTIAL);
  build.setDensity(ZoneDensity.LOW);
  build.touchTap(at(10), at(10));
  build.touchTap(at(19), at(14));
  build.updatePreview(room.state);
  const preview = { quoted, leveling };
  build.confirmTouch();

  assert.equal(painted[0].streets, true);
  const { buildings } = room.placeBuildings('me', painted[0]);
  assert.ok(buildings.some(b => b.type === BuildingType.ROAD_STREET));
  assert.equal(buildings.length, 50);
  assert.ok(preview.leveling > 0);
  assert.equal(preview.quoted, 1e9 - room.state.resources.money);
});

test('a stunt ramp turns a quarter with each rotate, and is placed pointing that way', () => {
  const place = (turns: number) => {
    const { build, pending } = setup();
    const headings: Array<string | undefined> = [];
    build.onPlace = (_pos, _type, _density, _orientation, heading) => headings.push(heading);
    build.select(BuildingType.STUNT_RAMP);
    build.touchTap(at(4), at(4));
    assert.deepEqual(pending.at(-1), { rotatable: true });
    for (let i = 0; i < turns; i++) build.rotateSelection();
    build.confirmTouch();
    assert.equal(headings.length, 1);
    return headings[0];
  };
  // Left alone it faces its road; turned, it goes clockwise from north and comes back round.
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(place), [undefined, 'E', 'S', 'W', 'N', 'E']);
  // Picking the tool again forgets the turn.
  const { build } = setup();
  const headings: Array<string | undefined> = [];
  build.onPlace = (_pos, _type, _density, _orientation, heading) => headings.push(heading);
  build.select(BuildingType.STUNT_RAMP);
  build.rotateSelection();
  build.select(BuildingType.STUNT_RAMP);
  build.touchTap(at(4), at(4));
  build.confirmTouch();
  assert.deepEqual(headings, [undefined]);
});
