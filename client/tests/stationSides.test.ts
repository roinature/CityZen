import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType, CELL_SIZE, CityRoom, createEmptyGrid, type PlacedBuilding, type Position, type RoadOrientation,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { BuildMode } = await import('../src/input/BuildMode.ts');
const { createServiceModel } = await import('../src/world/ServiceModels.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');

// A top-down orthographic view where screen pixels equal world units (screen y → world z).
const VIEW = 40 * CELL_SIZE;
function setup(axis: RoadOrientation) {
  const room = new CityRoom('sides', 'Sides', 0, 0);
  room.setUnlimitedMoney(true);
  room.state.buildings = [];
  room.state.grid = createEmptyGrid();
  for (let a = 5; a <= 20; a++) {
    const pos = axis === 'EW' ? { x: a, z: 12 } : { x: 12, z: a };
    assert.equal(room.placeBuilding('p', pos, BuildingType.RAIL_TRACK, undefined, axis).success, true);
  }
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: VIEW, height: VIEW }) } as HTMLCanvasElement;
  const camera = new THREE.OrthographicCamera(-VIEW / 2, VIEW / 2, VIEW / 2, -VIEW / 2, 0.1, 1000);
  camera.position.set(VIEW / 2, 100, VIEW / 2);
  camera.up.set(0, 0, -1);
  camera.lookAt(VIEW / 2, 0, VIEW / 2);
  camera.updateMatrixWorld();
  const build = new BuildMode(new THREE.Scene(), () => camera, canvas);
  build.setCityState(room.state);
  build.setUnlimitedMoney(true);
  const placed: { pos: Position; orientation?: RoadOrientation }[] = [];
  build.onPlace = (pos, _type, _density, orientation) => placed.push({ pos, orientation });
  build.setToolMode('build');
  build.select(BuildingType.TRANS_TRAIN_STATION);
  /** Clicks `across` cells from the top / left edge of the map, at cell 10 along the line. */
  const click = (across: number) => {
    const [x, z] = axis === 'EW' ? [10.5, across] : [across, 10.5];
    build.tap(x * CELL_SIZE, z * CELL_SIZE);
    const { pos, orientation } = placed.at(-1)!;
    assert.equal(orientation, axis);
    return axis === 'EW' ? pos.z : pos.x;
  };
  return { room, click };
}

for (const axis of ['EW', 'NS'] as const) {
  test(`a station is placed on the side of the ${axis} track that was clicked`, () => {
    const { room, click } = setup(axis);
    assert.equal(click(12.8), 12); // Near half of the track: body at 13
    assert.equal(click(12.2), 11); // Far half: body at 11
    assert.equal(click(13.5), 12); // Beside the track
    assert.equal(click(11.5), 11);

    // With one side built up, clicking the track uses the free side.
    const block = axis === 'EW' ? { x: 10, z: 13 } : { x: 13, z: 10 };
    assert.equal(room.placeBuilding('p', block, BuildingType.PARK).success, true);
    assert.equal(click(12.8), 11);
  });

  test(`a flipped ${axis} station model keeps clear of its track row`, () => {
    for (const flipped of [false, true]) {
      const station: PlacedBuilding = {
        id: 's', type: BuildingType.TRANS_TRAIN_STATION, position: { x: 4, z: 4 },
        placedBy: 'p', placedAt: 0, orientation: axis, flipped,
      };
      const centre = new THREE.Box3().setFromObject(createServiceModel(station, CITY_STYLES.classic))
        .getCenter(new THREE.Vector3()).divideScalar(CELL_SIZE);
      const across = axis === 'EW' ? centre.z : centre.x;
      assert.equal(across > 5, !flipped, `centre ${across}, flipped ${flipped}`);
    }
  });
}
