import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType,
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

const { RailNetwork, sampleRailPath } = await import('../src/world/RailNetwork.ts');
const { TrainManager } = await import('../src/world/TrainManager.ts');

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

  assert.equal(manager.dispatchTrain('st1', state), true);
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
  manager.clear();
});
