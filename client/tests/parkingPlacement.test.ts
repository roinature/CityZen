import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CELL_SIZE, CityRoom, type PlaceBuildingsPayload } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { BuildMode } = await import('../src/input/BuildMode.ts');
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');
const { registerDLCBuildingModel, unregisterDLCBuildingModel } = await import('../src/world/DLCBuildingModels.ts');

const VIEW = 40 * CELL_SIZE;
const at = (cell: number) => cell * CELL_SIZE + CELL_SIZE / 2;
/** A top-down view of a bare town with a street along z = 20. */
function setup() {
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: VIEW, height: VIEW }) } as HTMLCanvasElement;
  const camera = new THREE.OrthographicCamera(-VIEW / 2, VIEW / 2, VIEW / 2, -VIEW / 2, 0.1, 1000);
  camera.position.set(VIEW / 2, 100, VIEW / 2); camera.up.set(0, 0, -1); camera.lookAt(VIEW / 2, 0, VIEW / 2); camera.updateMatrixWorld();
  const scene = new THREE.Scene(), build = new BuildMode(scene, () => camera, canvas);
  const room = new CityRoom('a', 'A', 'me', 'Me');
  for (const column of room.state.grid) for (const cell of column) Object.assign(cell, { buildingId: null, terrain: undefined });
  room.state.buildings = []; room.state.resources.money = 1e9;
  for (let x = 5; x < 35; x++) assert.ok(room.placeBuilding('me', { x, z: 20 }, BT.ROAD_STREET).success);
  const painted: PlaceBuildingsPayload[] = [], quotes: Array<{ cost: number | null; reason?: string; note?: string }> = [];
  build.onPaint = stroke => painted.push(stroke);
  build.onDragCostUpdate = (cost, _ok, _grading, reason, note) => quotes.push({ cost, reason, note });
  build.setToolMode('build'); build.select(BT.PARKING);
  build.setCityState(room.state);
  const drag = (x0: number, z0: number, x1: number, z1: number) => {
    build.updatePreview(room.state);
    assert.ok(build.startDraw(at(x0), at(z0)));
    build.hover(at(x1), at(z1)); build.updatePreview(room.state);
    const quote = quotes.at(-1)!;
    build.finishDraw(at(x1), at(z1));
    return quote;
  };
  return { build, room, scene, painted, quotes, drag };
}

test('a lot is drawn as a rectangle, and costs what its preview says', () => {
  const { room, painted, drag } = setup();
  const quote = drag(10, 16, 14, 19);
  assert.match(quote.note!, /^5×4 tiles · \d+ spaces$/);
  assert.equal(painted[0].positions.length, 20);
  const before = room.state.resources.money;
  assert.equal(room.placeBuildings('me', painted[0]).buildings.length, 20);
  assert.equal(before - room.state.resources.money, quote.cost);
});

test('a click builds the smallest lot, and a lot away from any street says so', () => {
  const { painted, drag } = setup();
  assert.match(drag(10, 10, 10, 10).note!, /^2×2 tiles · \d+ spaces · no street/);
  assert.equal(painted[0].positions.length, 4);
});

test('drawing over a standing lot enlarges it and charges only for the new tiles', () => {
  const { room, painted, drag } = setup();
  const first = drag(10, 18, 11, 19);
  room.placeBuildings('me', painted[0]);
  const second = drag(10, 16, 13, 19);
  assert.equal(painted[1].positions.length, 12);
  assert.equal(second.cost, first.cost! * 3);
});

test('a rectangle over a street or another building is refused whole', () => {
  const { painted, quotes, drag } = setup();
  assert.ok(drag(10, 18, 13, 21).reason);
  assert.equal(painted.length, 0);
  assert.ok(quotes.length);
});

test('an era that parks in a building still places it on one tile', () => {
  const { build } = setup();
  assert.equal(build.canDraw(), true);
  registerDLCBuildingModel('qa:parking-tower', BT.PARKING, 'qa.glb');
  try { assert.equal(build.canDraw(), false); } finally { unregisterDLCBuildingModel('qa:parking-tower'); }
  registerDLCBuildingModel('ww2-times:ww2-motor-pool', BT.PARKING, 'qa.glb');
  try { assert.equal(build.canDraw(), true, 'an open motor pool is drawn like any lot'); } finally { unregisterDLCBuildingModel('ww2-times:ww2-motor-pool'); }
});

test('the host takes a drawn lot as it takes any other stroke', () => {
  const { room, painted, drag } = setup();
  drag(10, 16, 13, 19);
  const record = { version: 2 as const, worldId: 'w', clock: room.state.clock, population: [], cities: [{ city: room.state, createdAt: 1, savedAt: 1 }], savedAt: 1 };
  const host = new LocalCityHost('w', 'me', record as never, { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} } as never);
  try {
    const result = host.handleCommand(room.id, 'placeBatch', { ...painted[0] }, 'me', 'local') as { success: boolean; error?: string; placement?: { buildings: unknown[] } };
    assert.equal(result.error, undefined);
    assert.ok(result.success);
    assert.equal(result.placement!.buildings.length, 16);
    // Other single buildings are still not painted in strokes.
    assert.equal((host.handleCommand(room.id, 'placeBatch', { type: BT.POLICE_STATION, positions: [{ x: 20, z: 10 }] }, 'me', 'local') as { success: boolean }).success, false);
  } finally { host.stop(); }
});
