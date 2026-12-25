import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, TRUE_TERRAIN_SCALE, ZoneDensity, buildHeightField, createEmptyGrid, getRailStationTrackCells, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};

// Node can't fetch the imported models; the procedural stand-ins are what this test draws.
console.warn = () => {};

const { CityRenderer } = await import('../src/world/CityRenderer.ts');
const { getGround, setGround } = await import('../src/world/ground.ts');

const hills = buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE });

function town(): CityState {
  const buildings: PlacedBuilding[] = [];
  const add = (type: BuildingType, x: number, z: number, extra: Partial<PlacedBuilding> = {}) =>
    buildings.push({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0, ...extra });
  for (let x = 10; x < 50; x++) add(BuildingType.ROAD_STREET, x, 30, { orientation: 'EW' });
  for (let x = 12; x < 48; x += 2) add(BuildingType.ZONE_RESIDENTIAL, x, 29, { density: ZoneDensity.MEDIUM, developmentLevel: 2 });
  return { id: 'town', name: 'Town', ownerId: 'p', resources: {}, grid: createEmptyGrid(), buildings } as unknown as CityState;
}

/** Highest y of every mesh vertex the renderer drew. */
function topY(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root).max.y;
}

/** Lowest y of the road surface's vertices. */
function roadMinY(root: THREE.Object3D): number {
  let min = Infinity;
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh) || !/road/i.test(o.name)) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) min = Math.min(min, p.getY(i));
  });
  return min;
}

test('each town renderer stands on its own ground, whatever the town on screen stands on', () => {
  const state = town();
  setGround(hills);
  try {
    const raised = new THREE.Group();
    const home = new CityRenderer(raised, new THREE.Group());
    home.setGround(hills);
    home.syncState(state);
    home.update(0.016, false);

    // A neighbour drawn flat while the global ground is the hills.
    const level = new THREE.Group();
    const neighbour = new CityRenderer(level, new THREE.Group());
    neighbour.setGround(null);
    neighbour.syncState(state);
    neighbour.update(0.016, false);

    assert.equal(getGround(), hills, 'drawing a town leaves the town on screen its ground');
    const lowest = Math.min(...Array.from(hills.cornerY));
    assert.ok(roadMinY(raised) > lowest - 0.05, 'the home roads follow the hills');
    assert.ok(roadMinY(level) < 0.1 && roadMinY(level) > -0.05, 'the neighbour roads lie flat');
    assert.ok(topY(raised) > topY(level) + 0.5, 'home stands higher than the flat neighbour');

    home.clear();
    neighbour.clear();
  } finally {
    setGround(null);
  }
});

test('a distant town is drawn as its impostor, and its full detail comes back up close', () => {
  const root = new THREE.Group();
  const renderer = new CityRenderer(root, new THREE.Group());
  renderer.setGround(null);
  renderer.syncState(town());
  renderer.update(0.016, false);
  const impostor = () => root.children.find(o => o.name === 'town-impostor');
  const shown = () => root.children.filter(o => o.visible && o.name !== 'town-impostor');
  const near = shown();

  renderer.setDistant(true);
  renderer.update(0.016, false);
  const far = impostor();
  assert.ok(far, 'far away, the town is its impostor');
  const walls = far.getObjectByName('impostor-walls') as THREE.InstancedMesh;
  assert.ok(walls.count > 0, 'every building is one mass');
  assert.ok(walls.geometry.getAttribute('facade'), 'the masses carry the facade shader\'s windows');
  assert.ok(far.children.length <= 3, 'the impostor is at most three draw calls');
  assert.ok(shown().length < near.length, 'the detailed buildings are hidden');

  const built = far;
  renderer.update(0.016, true);
  assert.equal(impostor(), built, 'the impostor is not rebuilt while the town stands unchanged');

  renderer.setDistant(false);
  assert.equal(impostor(), undefined, 'up close, the impostor is gone');
  assert.deepEqual(shown(), near, 'every detailed group shows again');
  renderer.clear();
});

test('from afar, the line still shows through stations, depots and freight yards', () => {
  for (const type of [BuildingType.TRANS_TRAIN_STATION, BuildingType.RAIL_DEPOT, BuildingType.RAIL_FREIGHT_YARD]) {
    for (const orientation of ['EW', 'NS'] as const) {
      for (const flipped of [false, true]) {
        const stop: PlacedBuilding = { id: 'stop', type, position: { x: 20, z: 20 }, orientation, flipped, placedBy: 'p', placedAt: 0 };
        const root = new THREE.Group();
        const renderer = new CityRenderer(root, new THREE.Group());
        renderer.setGround(null);
        renderer.syncState({ ...town(), buildings: [stop] });
        renderer.setDistant(true);
        renderer.update(0.016, false);
        const boxes = root.getObjectByName('impostor-boxes') as THREE.InstancedMesh;
        const matrix = new THREE.Matrix4();
        for (const cell of getRailStationTrackCells(stop)) {
          const middle = new THREE.Vector3(cell.x + 0.5, 0.15, cell.z + 0.5);
          for (let i = 0; i < boxes.count; i++) {
            boxes.getMatrixAt(i, matrix);
            const box = new THREE.Box3().setFromBufferAttribute(boxes.geometry.attributes.position as THREE.BufferAttribute).applyMatrix4(matrix);
            assert.ok(!box.containsPoint(middle), `${type} ${orientation}${flipped ? ' flipped' : ''}: nothing solid stands on the track`);
          }
        }
        renderer.clear();
      }
    }
  }
});

test('track being laid in a distant town is finished from afar', async () => {
  const { scheduleConstruction, GAME_MS_PER_TICK } = await import('@cityzen/shared');
  const root = new THREE.Group();
  const renderer = new CityRenderer(root, new THREE.Group());
  const state = town();
  state.clock = { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 };
  state.buildings = [{ id: 'rail', type: BuildingType.RAIL_TRACK, position: { x: 11, z: 10 }, placedAt: 0, placedBy: 'p' }];
  scheduleConstruction(state.buildings, 0);
  renderer.syncState(state);
  renderer.update(0.016, false);
  const material = (root.getObjectByName('rail-track-surface') as THREE.Mesh).material as THREE.Material;
  assert.match(material.customProgramCacheKey(), /-construction-rail/, 'unfinished track is cut off where the work has got to');

  renderer.setDistant(true);
  state.clock = { ...state.clock, gameTimeMs: 5 * GAME_MS_PER_TICK };
  renderer.updateConstructionClock(state);
  renderer.update(0.016, false);
  assert.doesNotMatch(material.customProgramCacheKey(), /-construction-rail/, 'finished track is drawn whole');
  renderer.clear();
});

test('construction opens road and rail segments on the confirmed clock and keeps buildings closed until completion', async () => {
  const { scheduleConstruction, GAME_MS_PER_TICK, SEGMENT_LEAD_MS } = await import('@cityzen/shared');
  const root = new THREE.Group();
  const renderer = new CityRenderer(root, new THREE.Group());
  const state = town();
  state.clock = { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 };
  state.buildings = [
    { id: 'road', type: BuildingType.ROAD_STREET, position: { x: 10, z: 10 }, placedAt: 0, placedBy: 'p' },
    { id: 'rail', type: BuildingType.RAIL_TRACK, position: { x: 11, z: 10 }, placedAt: 0, placedBy: 'p' },
    { id: 'school', type: BuildingType.EDU_ELEMENTARY, position: { x: 12, z: 12 }, placedAt: 0, placedBy: 'p' },
  ];
  scheduleConstruction(state.buildings, 0);
  renderer.syncState(state);
  renderer.update(0.016, false);
  assert.equal(renderer.getOperatingCity()!.buildings.length, 0);
  renderer.update(10, false);
  assert.equal(renderer.getOperatingCity()!.buildings.length, 0, 'rendering alone cannot open construction');

  // Resource broadcasts advance the confirmed clock while retaining the layout.
  // Roads and railways stay marked out a moment first; the school is under way meanwhile.
  state.clock = { ...state.clock, gameTimeMs: SEGMENT_LEAD_MS };
  renderer.updateConstructionClock(state);
  assert.equal(renderer.getOperatingCity()!.buildings.length, 0);
  state.clock = { ...state.clock, gameTimeMs: SEGMENT_LEAD_MS + GAME_MS_PER_TICK };
  renderer.updateConstructionClock(state);
  assert.deepEqual(renderer.getOperatingCity()!.buildings.map(b => b.id), ['road']);
  state.clock = { ...state.clock, gameTimeMs: SEGMENT_LEAD_MS + 2 * GAME_MS_PER_TICK };
  renderer.updateConstructionClock(state);
  assert.deepEqual(renderer.getOperatingCity()!.buildings.map(b => b.id), ['road', 'rail']);
  state.clock = { ...state.clock, gameTimeMs: state.buildings[2].construction!.end };
  renderer.updateConstructionClock(state);
  assert.equal(renderer.getOperatingCity()!.buildings.length, 3);
  renderer.clear();
});
