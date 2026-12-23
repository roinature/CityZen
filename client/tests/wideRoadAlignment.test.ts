import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  createEmptyGrid,
  setGridBuilding,
  type CityState,
  type PlacedBuilding,
  type RoadOrientation,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { computeWideRoadStroke, isWideRoadType, resolveWideRoadPlacement } = await import(
  '../src/input/wideRoadAlignment.ts'
);

function createCityWithBuildings(items: PlacedBuilding[]): CityState {
  const grid = createEmptyGrid();
  for (const b of items) {
    setGridBuilding(grid, b);
  }
  return {
    id: 'test-city',
    name: 'Test City',
    ownerId: 'player-1',
    grid,
    buildings: items,
    resources: {
      money: 100_000,
      population: 0,
      happiness: 50,
      taxRate: 10,
      demand: { residential: 0, commercial: 0, industrial: 0 },
    },
    tick: 0,
    gameSpeed: 1,
    createdAt: 0,
    updatedAt: 0,
  };
}

function makeBuilding(
  id: string,
  type: BuildingType,
  x: number,
  z: number,
  orientation?: RoadOrientation,
): PlacedBuilding {
  return {
    id,
    type,
    position: { x, z },
    placedBy: 'tester',
    placedAt: 0,
    ...(orientation ? { orientation } : {}),
  };
}

test('isWideRoadType identifies multi-lane directional roads (avenues and highways)', () => {
  assert.equal(isWideRoadType(BuildingType.ROAD_AVENUE), true);
  assert.equal(isWideRoadType(BuildingType.ROAD_HIGHWAY), true);
  assert.equal(isWideRoadType(BuildingType.ROAD_STREET), false);
  assert.equal(isWideRoadType(BuildingType.ROAD_DIRT), false);
  assert.equal(isWideRoadType(BuildingType.ROAD_ROUNDABOUT), false);
});

test('hovering either lane at the end of an NS avenue snaps orientation to NS and aligns x to the built avenue', () => {
  // NS avenue at x=10..11, z=20, with a nuclear plant beside x=12..15 so unaligned x=11..12 would collide
  const state = createCityWithBuildings([
    makeBuilding('av-1', BuildingType.ROAD_AVENUE, 10, 21, 'NS'),
    makeBuilding('av-2', BuildingType.ROAD_AVENUE, 10, 20, 'NS'),
    makeBuilding('nuke', BuildingType.ENERGY_NUCLEAR_PLANT, 12, 18),
  ]);

  // Hover left lane continuation (10, 19), even if mouse-move preferredOrientation was 'EW'
  const left = resolveWideRoadPlacement(state, { x: 10, z: 19 }, BuildingType.ROAD_AVENUE, 'EW');
  assert.equal(left.orientation, 'NS');
  assert.deepEqual(left.pos, { x: 10, z: 19 });
  assert.equal(left.tier, 3);

  // Hover right lane continuation (11, 19) — must shift anchor x from 11 -> 10 to match built avenue
  const right = resolveWideRoadPlacement(state, { x: 11, z: 19 }, BuildingType.ROAD_AVENUE, 'EW');
  assert.equal(right.orientation, 'NS');
  assert.deepEqual(right.pos, { x: 10, z: 19 });
  assert.equal(right.tier, 3);
});

test('hovering either lane at the end of an EW avenue snaps orientation to EW and aligns z to the built avenue', () => {
  // EW avenue at x=20, z=10..11
  const state = createCityWithBuildings([
    makeBuilding('av-1', BuildingType.ROAD_AVENUE, 19, 10, 'EW'),
    makeBuilding('av-2', BuildingType.ROAD_AVENUE, 20, 10, 'EW'),
  ]);

  const topLane = resolveWideRoadPlacement(state, { x: 21, z: 10 }, BuildingType.ROAD_AVENUE, 'NS');
  assert.equal(topLane.orientation, 'EW');
  assert.deepEqual(topLane.pos, { x: 21, z: 10 });

  const bottomLane = resolveWideRoadPlacement(state, { x: 21, z: 11 }, BuildingType.ROAD_AVENUE, 'NS');
  assert.equal(bottomLane.orientation, 'EW');
  assert.deepEqual(bottomLane.pos, { x: 21, z: 10 });
});

test('hovering any of the 3 lanes at the end of a highway aligns all 3 lanes to the built highway', () => {
  // NS highway at x=15..17, z=30
  const state = createCityWithBuildings([
    makeBuilding('hw-1', BuildingType.ROAD_HIGHWAY, 15, 30, 'NS'),
  ]);

  for (const hx of [15, 16, 17]) {
    const res = resolveWideRoadPlacement(state, { x: hx, z: 29 }, BuildingType.ROAD_HIGHWAY, 'EW');
    assert.equal(res.orientation, 'NS');
    assert.deepEqual(res.pos, { x: 15, z: 29 });
  }
});

test('continuing an avenue straight across a perpendicular road or rail crossing aligns with the avenue beyond', () => {
  // NS avenue running x=10..11, plus an EW avenue coming from West (x=8..9, z=19..20) stopping at the NS avenue
  const state = createCityWithBuildings([
    makeBuilding('ns-1', BuildingType.ROAD_AVENUE, 10, 18, 'NS'),
    makeBuilding('ns-2', BuildingType.ROAD_AVENUE, 10, 19, 'NS'),
    makeBuilding('ns-3', BuildingType.ROAD_AVENUE, 10, 20, 'NS'),
    makeBuilding('ns-4', BuildingType.ROAD_AVENUE, 10, 21, 'NS'),
    makeBuilding('ew-west', BuildingType.ROAD_AVENUE, 9, 19, 'EW'),
  ]);

  // Hover East of the NS avenue on the lower lane (12, 20): should snap z to 19 to continue ew-west straight across!
  const across = resolveWideRoadPlacement(state, { x: 12, z: 20 }, BuildingType.ROAD_AVENUE, 'NS');
  assert.equal(across.orientation, 'EW');
  assert.deepEqual(across.pos, { x: 12, z: 19 });
  assert.equal(across.tier, 2);
});

test('turning a 90-degree corner at the end of an avenue aligns flush with the outer edge', () => {
  // EW avenue running x=5..10, z=20..21 (ending at x=10)
  const state = createCityWithBuildings([
    makeBuilding('ew-1', BuildingType.ROAD_AVENUE, 8, 20, 'EW'),
    makeBuilding('ew-2', BuildingType.ROAD_AVENUE, 9, 20, 'EW'),
    makeBuilding('ew-3', BuildingType.ROAD_AVENUE, 10, 20, 'EW'),
  ]);

  // Hovering (10, 22) South of the East end turns NS and aligns x to 9..10 (2 road contacts) instead of overhanging 10..11
  const corner = resolveWideRoadPlacement(state, { x: 10, z: 22 }, BuildingType.ROAD_AVENUE, 'EW');
  assert.equal(corner.orientation, 'NS');
  assert.deepEqual(corner.pos, { x: 9, z: 22 });
});

test('dragging an avenue from either lane of a built avenue or into a built avenue snaps the entire stroke', () => {
  const state = createCityWithBuildings([
    makeBuilding('av-1', BuildingType.ROAD_AVENUE, 10, 20, 'NS'),
  ]);

  // Dragging North from right lane (11, 19) -> (11, 15) keeps x=10 across every segment
  const outward = computeWideRoadStroke(state, { x: 11, z: 19 }, { x: 11, z: 15 }, BuildingType.ROAD_AVENUE, 'EW');
  assert.equal(outward.orientation, 'NS');
  assert.deepEqual(outward.positions, [
    { x: 10, z: 19 },
    { x: 10, z: 18 },
    { x: 10, z: 17 },
    { x: 10, z: 16 },
    { x: 10, z: 15 },
  ]);

  // Dragging South from open ground (11, 16) into the built avenue's right lane (11, 19) snaps the stroke to x=10
  const inward = computeWideRoadStroke(state, { x: 11, z: 16 }, { x: 11, z: 19 }, BuildingType.ROAD_AVENUE, 'EW');
  assert.equal(inward.orientation, 'NS');
  assert.deepEqual(inward.positions, [
    { x: 10, z: 16 },
    { x: 10, z: 17 },
    { x: 10, z: 18 },
    { x: 10, z: 19 },
  ]);

  // Single click without dragging on right lane (11, 19) places one NS segment at (10, 19)
  const click = computeWideRoadStroke(state, { x: 11, z: 19 }, { x: 11, z: 19 }, BuildingType.ROAD_AVENUE, 'EW');
  assert.equal(click.orientation, 'NS');
  assert.deepEqual(click.positions, [{ x: 10, z: 19 }]);
});

test('hovering open ground respects preferredOrientation when no road is nearby', () => {
  const state = createCityWithBuildings([]);

  const ns = resolveWideRoadPlacement(state, { x: 25, z: 25 }, BuildingType.ROAD_AVENUE, 'NS');
  assert.equal(ns.orientation, 'NS');
  assert.deepEqual(ns.pos, { x: 25, z: 25 });

  const ew = resolveWideRoadPlacement(state, { x: 25, z: 25 }, BuildingType.ROAD_AVENUE, 'EW');
  assert.equal(ew.orientation, 'EW');
  assert.deepEqual(ew.pos, { x: 25, z: 25 });
});

function eastWestStreet(z: number): PlacedBuilding[] {
  return [20, 21, 22, 23, 24].map(x => makeBuilding(`s${x}`, BuildingType.ROAD_STREET, x, z, 'EW'));
}

test('an avenue over a street widens toward the half of the street the pointer is on', () => {
  const state = createCityWithBuildings(eastWestStreet(30));

  const north = resolveWideRoadPlacement(state, { x: 22, z: 30 }, BuildingType.ROAD_AVENUE, 'NS', undefined, { x: 22.5, z: 30.2 });
  assert.equal(north.orientation, 'EW');
  assert.deepEqual(north.pos, { x: 22, z: 29 });

  const south = resolveWideRoadPlacement(state, { x: 22, z: 30 }, BuildingType.ROAD_AVENUE, 'NS', undefined, { x: 22.5, z: 30.8 });
  assert.equal(south.orientation, 'EW');
  assert.deepEqual(south.pos, { x: 22, z: 30 });
});

test('a highway over a street is centred on it', () => {
  const state = createCityWithBuildings(eastWestStreet(30));

  for (const z of [30.1, 30.9]) {
    const hw = resolveWideRoadPlacement(state, { x: 22, z: 30 }, BuildingType.ROAD_HIGHWAY, 'NS', undefined, { x: 22.5, z });
    assert.equal(hw.orientation, 'EW');
    assert.deepEqual(hw.pos, { x: 22, z: 29 });
  }
});

test('a highway over an avenue covers all of it and widens toward the pointer', () => {
  const state = createCityWithBuildings([20, 21, 22, 23].map(x => makeBuilding(`a${x}`, BuildingType.ROAD_AVENUE, x, 30, 'EW')));

  const north = resolveWideRoadPlacement(state, { x: 21, z: 30 }, BuildingType.ROAD_HIGHWAY, 'NS', undefined, { x: 21.5, z: 30.4 });
  assert.deepEqual(north.pos, { x: 21, z: 29 });

  const south = resolveWideRoadPlacement(state, { x: 21, z: 31 }, BuildingType.ROAD_HIGHWAY, 'NS', undefined, { x: 21.5, z: 31.6 });
  assert.deepEqual(south.pos, { x: 21, z: 30 });
});

test('dragging an avenue along a street lays it over the whole street', () => {
  const state = createCityWithBuildings(eastWestStreet(30));

  const stroke = computeWideRoadStroke(
    state, { x: 20, z: 30 }, { x: 24, z: 30 }, BuildingType.ROAD_AVENUE, 'EW', null,
    { x: 20.5, z: 30.7 }, { x: 24.5, z: 30.3 },
  );

  assert.equal(stroke.orientation, 'EW');
  assert.deepEqual(stroke.positions, [20, 21, 22, 23, 24].map(x => ({ x, z: 30 })));
});
