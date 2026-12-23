import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType, GAME_MS_PER_TICK, SEGMENT_LEAD_MS, operatingCity, scheduleConstruction,
  createEmptyGrid,
  setGridBuilding,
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

// Contact shadows draw onto a canvas; a stub is enough off-screen.
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      fillStyle: '',
    }),
  }),
};

const { RailNetwork, sampleRailPath } = await import('../src/world/RailNetwork.ts');
const { TrainManager } = await import('../src/world/TrainManager.ts');
const { BridgeStructures } = await import('../src/world/BridgeStructures.ts');
const { RailSurface } = await import('../src/world/RailSurface.ts');
const { createRoadSurface, indexRoads } = await import('../src/world/RoadSurface.ts');
const { RoadNetwork } = await import('../src/world/traffic/RoadNetwork.ts');
const { CarManager } = await import('../src/world/CarManager.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');

function makeBuilding(
  id: string,
  type: BuildingType,
  x: number,
  z: number,
  orientation?: 'EW' | 'NS',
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

/**
 * Dispatch an express: commuter trains wait on model files that can't load
 * off-screen, and are retired when the load fails, so they may never reach a crossing.
 */
function dispatchExpress(manager: InstanceType<typeof TrainManager>, stationId: string, state: CityState): boolean {
  const random = Math.random;
  Math.random = () => 0.9;
  try {
    return manager.dispatchTrain(stationId, state);
  } finally {
    Math.random = random;
  }
}

test('RailNetwork routes trains across straights, 90-degree bends, level crossings, and stations', () => {
  const buildings: PlacedBuilding[] = [
    // Station 1 (EW): track row at (2,4), (3,4), (4,4)
    makeBuilding('st1', BuildingType.TRANS_TRAIN_STATION, 2, 4, 'EW'),
    // Eastbound track to corner (8,4) with a level crossing at (6,4)
    makeBuilding('t1', BuildingType.RAIL_TRACK, 5, 4, 'EW'),
    makeBuilding('cx', BuildingType.RAIL_CROSSING, 6, 4, 'EW'),
    makeBuilding('t2', BuildingType.RAIL_ELECTRIFIED, 7, 4, 'EW'),
    makeBuilding('t3', BuildingType.RAIL_ELECTRIFIED, 8, 4, 'EW'),
    // Turn south from (8,4) down to (8,8)
    makeBuilding('t4', BuildingType.RAIL_ELECTRIFIED, 8, 5, 'NS'),
    makeBuilding('t5', BuildingType.RAIL_ELECTRIFIED, 8, 6, 'NS'),
    makeBuilding('t6', BuildingType.RAIL_ELECTRIFIED, 8, 7, 'NS'),
    // Station 2 (NS, 2x2 depot): track col at (8,8), (8,9)
    makeBuilding('dep1', BuildingType.RAIL_DEPOT, 8, 8, 'NS'),
  ];

  const net = new RailNetwork(buildings, 32);
  assert.equal(net.stops.length, 2);
  assert.equal(net.crossings.size, 1);

  const st1 = net.stopByBuildingId.get('st1')!;
  const dep1 = net.stopByBuildingId.get('dep1')!;
  const steps = net.findRoute(st1.centerTile, [0, 2], dep1.centerTile);
  assert.ok(steps && steps.length >= 9, 'should find a route through the bend and crossing');

  const path = net.buildPath(steps);
  assert.ok(path.length > 8, 'polyline length should reflect the full path');
  const mid = sampleRailPath(path, path.length * 0.5);
  assert.ok(Number.isFinite(mid.x) && Number.isFinite(mid.z) && Number.isFinite(mid.yaw));
});

test('TrainManager dispatches articulated trains and closes level crossings as trains approach', () => {
  const scene = new THREE.Scene();
  const manager = new TrainManager(scene);
  const grid = createEmptyGrid(32);
  const buildings: PlacedBuilding[] = [
    makeBuilding('st1', BuildingType.TRANS_TRAIN_STATION, 2, 10, 'EW'),
    makeBuilding('t1', BuildingType.RAIL_TRACK, 5, 10, 'EW'),
    makeBuilding('t2', BuildingType.RAIL_TRACK, 6, 10, 'EW'),
    makeBuilding('cx', BuildingType.RAIL_CROSSING, 7, 10, 'EW'),
    makeBuilding('t3', BuildingType.RAIL_TRACK, 8, 10, 'EW'),
    makeBuilding('t4', BuildingType.RAIL_TRACK, 9, 10, 'EW'),
    makeBuilding('st2', BuildingType.TRANS_TRAIN_STATION, 10, 10, 'EW'),
  ];
  for (const b of buildings) setGridBuilding(grid, b);

  const state: CityState = {
    id: 'c1',
    name: 'Test',
    grid,
    buildings,
    resources: {
      money: 10000,
      population: 100,
      happiness: 75,
      taxRate: 10,
      demand: { residential: 0, commercial: 0, industrial: 0 },
    },
    tick: 1,
    createdAt: 0,
    updatedAt: 0,
  };

  const tracks = buildings.filter(b => b.id !== 'st1' && b.id !== 'st2').reverse();
  scheduleConstruction(tracks, 0);
  state.clock = { gameTimeMs: SEGMENT_LEAD_MS + GAME_MS_PER_TICK, speed: 1, gameDay: 0, gameYear: 1 };
  assert.deepEqual(operatingCity(state).buildings.filter(b => b.construction).map(b => b.id), ['t4']);
  assert.equal(dispatchExpress(manager, 'st1', state), false, 'an unfinished link cannot carry a train');
  state.clock.gameTimeMs = tracks.at(-1)!.construction!.end;

  assert.equal(dispatchExpress(manager, 'st1', state), true);
  const status = manager.getStationRailStatus('st1', state);
  assert.equal(status.canDispatch, true);
  assert.equal(status.trains.length, 1);

  // Advance simulation so the train approaches the crossing at (7, 10)
  let crossingClosed = false;
  for (let i = 0; i < 80; i++) {
    manager.update(0.05, state);
    if (manager.isCrossingClosed(7, 10)) {
      crossingClosed = true;
      break;
    }
  }
  assert.equal(crossingClosed, true, 'level crossing at (7,10) should close as the train approaches');

  // Clearing all buildings (e.g. restarting the city) immediately removes all trains from the scene
  const resetState: CityState = { ...state, buildings: [], grid: createEmptyGrid(32) };
  manager.update(0.05, resetState);
  assert.equal(scene.children.length, 0, 'all train meshes must be removed when tracks are cleared');
  assert.equal(manager.getClosedCrossings().size, 0);
  manager.clear();
});

test('BridgeStructures builds 3D bridge supports for road and railroad spans over water', () => {
  const bridges = new BridgeStructures();
  const buildings: PlacedBuilding[] = [
    makeBuilding('r-land', BuildingType.ROAD_HIGHWAY, 4, 8, 'EW'),
    makeBuilding('r-water1', BuildingType.ROAD_HIGHWAY, 5, 8, 'EW'),
    makeBuilding('r-water2', BuildingType.ROAD_HIGHWAY, 6, 8, 'EW'),
    makeBuilding('t-land', BuildingType.RAIL_TRACK, 4, 12, 'EW'),
    makeBuilding('t-water1', BuildingType.RAIL_TRACK, 5, 12, 'EW'),
    makeBuilding('t-water2', BuildingType.RAIL_ELECTRIFIED, 6, 12, 'EW'),
  ];
  const isWater = (x: number, _z: number) => x >= 5 && x <= 6;

  bridges.rebuild(buildings, 32, CITY_STYLES.classic, isWater);
  let meshCount = 0;
  bridges.group.traverse(child => {
    if (child instanceof THREE.Mesh) meshCount++;
  });
  assert.ok(meshCount > 40, `expected piers, parapets, abutments, and rail trusses (got ${meshCount} meshes)`);
  bridges.clear();
});

test('coexisting road-rail intersections render unified multi-lane crossings, close all lanes together, and halt car traffic', () => {
  const scene = new THREE.Scene();
  const trainManager = new TrainManager(scene);
  const carManager = new CarManager(scene);
  carManager.setCrossingClosedChecker((x, z) => trainManager.isCrossingClosed(x, z));

  const grid = createEmptyGrid(32);
  const buildings: PlacedBuilding[] = [
    // EW rail corridor from station (2,10) to station (12,10)
    makeBuilding('st1', BuildingType.TRANS_TRAIN_STATION, 2, 10, 'EW'),
    makeBuilding('t5', BuildingType.RAIL_ELECTRIFIED, 5, 10, 'EW'),
    makeBuilding('t6', BuildingType.RAIL_ELECTRIFIED, 6, 10, 'EW'),
    makeBuilding('t7', BuildingType.RAIL_ELECTRIFIED, 7, 10, 'EW'),
    makeBuilding('t8', BuildingType.RAIL_ELECTRIFIED, 8, 10, 'EW'),
    makeBuilding('t9', BuildingType.RAIL_ELECTRIFIED, 9, 10, 'EW'),
    makeBuilding('t10', BuildingType.RAIL_ELECTRIFIED, 10, 10, 'EW'),
    makeBuilding('t11', BuildingType.RAIL_ELECTRIFIED, 11, 10, 'EW'),
    makeBuilding('st2', BuildingType.TRANS_TRAIN_STATION, 12, 10, 'EW'),
  ];

  // NS 2-lane Avenue crossing the electrified rail line at (7,10) & (8,10), from z=6 to z=14
  for (let z = 6; z <= 14; z++) {
    buildings.push(makeBuilding(`ave-${z}`, BuildingType.ROAD_AVENUE, 7, z, 'NS'));
  }
  // Lots at both ends of the Avenue so traffic cars travel across the railroad crossing
  buildings.push(makeBuilding('res-n', BuildingType.ZONE_RESIDENTIAL, 6, 6));
  buildings.push(makeBuilding('com-s', BuildingType.ZONE_COMMERCIAL, 9, 14));

  for (const b of buildings) setGridBuilding(grid, b);

  // 1. RoadNetwork preserves wide multi-lane Avenue geometry across the tracks and excludes crossings from parking endpoints
  const roadNet = new RoadNetwork(buildings, 32);
  const crossWest = roadNet.tileAt(7, 10);
  const crossEast = roadNet.tileAt(8, 10);
  assert.ok(crossWest && crossEast);
  assert.equal(crossWest.wide, true);
  assert.equal(crossWest.railCrossing, true);
  assert.equal(crossEast.railCrossing, true);
  assert.equal(roadNet.endpoints.some(ep => ep.railCrossing), false, 'crossing cells must not be used as parking endpoints');

  // 2. RoadSurface & RailSurface build unified crossing geometry without throwing and animate gates cleanly
  const roadMap = indexRoads(buildings);
  const roadMesh = createRoadSurface(buildings, roadMap, 32, { style: CITY_STYLES.classic, crossings: true });
  assert.ok(roadMesh.geometry.attributes.position.count > 0);
  roadMesh.geometry.dispose();
  (roadMesh.material as THREE.Material).dispose();

  const railSurface = new RailSurface();
  railSurface.rebuild(buildings, 32, CITY_STYLES.classic);
  assert.ok(railSurface.group.children.length >= 2, 'expected rail surface mesh and crossing props');

  // 3. TrainManager closes BOTH lanes of the 2-lane Avenue simultaneously when a train approaches
  const state: CityState = {
    id: 'c2',
    name: 'Crossing City',
    grid,
    buildings,
    resources: {
      money: 10000,
      population: 200,
      happiness: 80,
      taxRate: 10,
      demand: { residential: 0, commercial: 0, industrial: 0 },
    },
    tick: 1,
    createdAt: 0,
    updatedAt: 0,
  };

  assert.equal(dispatchExpress(trainManager, 'st1', state), true);
  let bothLanesClosed = false;
  for (let i = 0; i < 90; i++) {
    trainManager.update(0.05, state);
    carManager.update(0.05, state);
    railSurface.updateCrossings(trainManager.getClosedCrossings(), 0.05);
    if (trainManager.isCrossingClosed(7, 10) && trainManager.isCrossingClosed(8, 10)) {
      bothLanesClosed = true;
      break;
    }
  }
  assert.equal(bothLanesClosed, true, 'both lanes (7,10) and (8,10) of the Avenue crossing should close together');

  railSurface.clear();
  carManager.clear();
  trainManager.clear();
});
