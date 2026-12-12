import { finishConstruction } from './finishConstruction.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  MaslowNeed,
  BUS_STOP_COST,
  BUS_STOP_WALK_RADIUS,
  BUS_DEPOT_STANDALONE_SHARE,
  BUILDING_DEFS,
  CityRoom,
  calculateCityMaslowCapacity,
  calculateMaintenance,
  createEmptyGrid,
  evaluateBusNetwork,
  getBusLineUpkeep,
  getTransitCoverageShare,
  routeBusLine,
  sanitizeBusLine,
  shortestStopOrder,
  type BusLine,
} from '../dist/index.js';

/** A street from x=2 to 30 along z=10, a side street up x=20, and a depot north of the main street. */
function town() {
  const room = new CityRoom('c-bus', 'Busville', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.unlimitedMoney = true;
  room.addPlayer('p1', 'Mayor');
  for (let x = 2; x <= 30; x++) room.placeBuilding('p1', { x, z: 10 }, BuildingType.ROAD_STREET);
  for (let z = 11; z <= 20; z++) room.placeBuilding('p1', { x: 20, z }, BuildingType.ROAD_STREET);
  assert.ok(room.placeBuilding('p1', { x: 5, z: 8 }, BuildingType.TRANS_BUS_DEPOT).success);
  const depot = room.state.buildings.find(b => b.type === BuildingType.TRANS_BUS_DEPOT)!;
  room.unlimitedMoney = false;
  room.state.resources.money = 10_000;
  finishConstruction(room.state);
  return { room, depot };
}

const draft = (depotId: string, extra: Partial<BusLine> = {}) => ({
  name: 'Red Line', color: '#e53935', startDepotId: depotId, endDepotId: depotId,
  stops: [{ x: 15, z: 10 }, { x: 20, z: 18 }], buses: 2, ...extra,
});

test('a line drives from its depot through each stop and back', () => {
  const { room, depot } = town();
  const route = routeBusLine(room.state, { id: 'L', ...draft(depot.id) });
  assert.ok(route.ok, route.error);
  const at = (x: number, z: number) => route.path.findIndex(p => p.x === x && p.z === z);
  assert.ok(at(15, 10) >= 0 && at(20, 18) > at(15, 10), 'calls at the stops in order');
  // Starts and ends beside the depot (its footprint is x 5-6, z 8-9; the street is z 10).
  for (const end of [route.path[0], route.path[route.path.length - 1]]) {
    assert.equal(end.z, 10);
    assert.ok(end.x >= 5 && end.x <= 6);
  }
  for (let i = 1; i < route.path.length; i++) {
    const a = route.path[i - 1], b = route.path[i];
    assert.equal(Math.abs(a.x - b.x) + Math.abs(a.z - b.z), 1, 'each step is to a neighbouring road cell');
  }
});

test('lines are checked before they are saved', () => {
  const { room, depot } = town();
  const ok = (extra: Partial<BusLine>) => sanitizeBusLine(room.state, draft(depot.id, extra), 'new');
  assert.ok(ok({}).line);
  assert.match(ok({ stops: [{ x: 15, z: 10 }] }).error!, /stops/);
  assert.match(ok({ stops: [{ x: 15, z: 10 }, { x: 15, z: 10 }] }).error!, /once/);
  assert.match(ok({ stops: [{ x: 15, z: 10 }, { x: 15, z: 4 }] }).error!, /streets/);
  assert.match(ok({ buses: 0 }).error!, /buses/);
  assert.match(ok({ name: '  ' }).error!, /names/);
  assert.match(ok({ startDepotId: 'nope' }).error!, /Bus Depot/);
  assert.equal(ok({ color: 'hotpink' }).line!.color, '#e53935', 'unknown colours fall back to the first');
});

test('saving a line charges for new stops only, and its buses and stops cost upkeep', () => {
  const { room, depot } = town();
  const before = room.state.resources.money;
  const upkeepBefore = calculateMaintenance(room.state);
  const saved = room.saveBusLine(draft(depot.id));
  assert.ok(saved.success, saved.error);
  assert.equal(room.state.resources.money, before - 2 * BUS_STOP_COST);
  assert.ok(calculateMaintenance(room.state) > upkeepBefore);
  assert.equal(getBusLineUpkeep(room.state), getBusLineUpkeep({ busLines: room.state.busLines }));

  // Editing: one stop kept, one new.
  const edited = room.saveBusLine({ ...draft(depot.id), id: saved.lineId, stops: [{ x: 15, z: 10 }, { x: 25, z: 10 }] });
  assert.ok(edited.success, edited.error);
  assert.equal(room.state.resources.money, before - 3 * BUS_STOP_COST);
  assert.equal(room.state.busLines!.length, 1);
});

test('stops serve the homes within walking distance', () => {
  const { room, depot } = town();
  room.unlimitedMoney = true;
  const near = { x: 16, z: 11 };
  const far = { x: 28, z: 18 };
  for (const p of [near, far]) room.placeBuilding('p1', p, BuildingType.ZONE_RESIDENTIAL);
  for (const b of room.state.buildings) if (b.type === BuildingType.ZONE_RESIDENTIAL) b.developmentLevel = 1;

  const alone = calculateCityMaslowCapacity(room.state)[MaslowNeed.LOVE_BELONGING];
  const depotDef = BUILDING_DEFS[BuildingType.TRANS_BUS_DEPOT].effects.maslowContributions![0];
  // At most the standalone share (less while the depot is unpowered in this test town).
  assert.ok(alone.totalCapacity <= Math.round(depotDef.capacityServed * BUS_DEPOT_STANDALONE_SHARE), 'a depot on its own gives a small share');
  assert.equal(getTransitCoverageShare(room.state), 0);

  assert.ok(room.saveBusLine(draft(depot.id, { stops: [{ x: 15, z: 10 }, { x: 10, z: 10 }] })).success);
  const report = evaluateBusNetwork(room.state);
  assert.equal(report.providers.length, 2);
  assert.ok(report.providers.every(p => p.radius === BUS_STOP_WALK_RADIUS));
  const served = calculateCityMaslowCapacity(room.state)[MaslowNeed.LOVE_BELONGING];
  assert.ok(served.totalCapacity > alone.totalCapacity);
  // One of the two homes is near a stop.
  assert.equal(getTransitCoverageShare(room.state), 0.5);
});

test('a cut road stops the line, and demolishing its depot removes it', () => {
  const { room, depot } = town();
  room.unlimitedMoney = true;
  assert.ok(room.saveBusLine(draft(depot.id)).success);
  room.demolishBuilding({ x: 20, z: 14 });
  const route = evaluateBusNetwork(room.state).routes.get(room.state.busLines![0].id)!;
  assert.equal(route.ok, false);
  assert.equal(evaluateBusNetwork(room.state).providers.length, 0, 'a broken line serves no one');

  room.demolishBuilding(depot.position);
  assert.deepEqual(room.state.busLines, []);
});

/** An east-west avenue (rows z=10 westbound, z=11 eastbound) with a side street at x=15 and a depot north of it. */
function avenueTown() {
  const room = new CityRoom('c-ave', 'Avenue', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.unlimitedMoney = true;
  room.addPlayer('p1', 'Mayor');
  for (let x = 2; x <= 30; x++) assert.ok(room.placeBuilding('p1', { x, z: 10 }, BuildingType.ROAD_AVENUE, undefined, 'EW').success);
  for (let z = 2; z <= 9; z++) room.placeBuilding('p1', { x: 15, z }, BuildingType.ROAD_STREET);
  assert.ok(room.placeBuilding('p1', { x: 13, z: 6 }, BuildingType.TRANS_BUS_DEPOT).success);
  const depot = room.state.buildings.find(b => b.type === BuildingType.TRANS_BUS_DEPOT)!;
  finishConstruction(room.state);
  return { room, depot };
}

test('on an avenue a route keeps to the carriageway for its direction, as traffic drives', () => {
  const { room, depot } = avenueTown();
  const route = routeBusLine(room.state, { startDepotId: depot.id, endDepotId: depot.id, stops: [{ x: 25, z: 10 }, { x: 6, z: 10 }] });
  assert.ok(route.ok, route.error);
  let checked = 0;
  for (let i = 1; i < route.path.length; i++) {
    const a = route.path[i - 1], b = route.path[i];
    if (a.z !== b.z || a.z < 10) continue;
    checked++;
    // Eastbound on the southern row (z = 11), westbound on the northern (z = 10).
    assert.equal(a.z, b.x > a.x ? 11 : 10, `drove ${b.x > a.x ? 'east' : 'west'} on row ${a.z} at x=${a.x}`);
  }
  assert.ok(checked > 20, `the route runs along the avenue (${checked} steps)`);
});

test('a stop on an avenue is served from either carriageway', () => {
  const { room, depot } = avenueTown();
  const line = (z: number) => ({ startDepotId: depot.id, endDepotId: depot.id, stops: [{ x: 25, z }, { x: 6, z }] });
  // The same stops, clicked on either side of the avenue, make the same drive.
  assert.equal(routeBusLine(room.state, line(10)).path.length, routeBusLine(room.state, line(11)).path.length);
});

test('stops can be put in the order that makes the drive shortest', () => {
  const { room, depot } = town();
  const line = { startDepotId: depot.id, endDepotId: depot.id, stops: [{ x: 25, z: 10 }, { x: 8, z: 10 }, { x: 20, z: 18 }, { x: 15, z: 10 }] };
  const before = routeBusLine(room.state, line).path.length;
  const order = shortestStopOrder(room.state, line);
  const after = routeBusLine(room.state, { ...line, stops: order }).path.length;
  assert.ok(after < before, `${after} < ${before}`);
  assert.deepEqual([...order].sort((a, b) => a.x - b.x || a.z - b.z), [...line.stops].sort((a, b) => a.x - b.x || a.z - b.z), 'the same stops');
  // Already the shortest: left alone.
  assert.deepEqual(shortestStopOrder(room.state, { ...line, stops: order }), order);
});

test('a route says where the buses pull up for each stop, and from which way', () => {
  const { room, depot } = town();
  const route = routeBusLine(room.state, { id: 'L', ...draft(depot.id) });
  assert.ok(route.ok && route.calls);
  assert.deepEqual(route.calls!.map(c => ({ x: c.x, z: c.z })), [{ x: 15, z: 10 }, { x: 20, z: 18 }]);
  // Out of the depot eastward to the first stop, then south down the side street.
  assert.equal(route.calls![0].heading, 0);
  assert.equal(route.calls![1].heading, 1);
  // On an avenue the bus calls on the carriageway for its direction: the kerb on its right is the outer one.
  const av = avenueTown();
  const westbound = routeBusLine(av.room.state, { startDepotId: av.depot.id, endDepotId: av.depot.id, stops: [{ x: 25, z: 11 }, { x: 6, z: 11 }] });
  assert.ok(westbound.ok && westbound.calls);
  const last = westbound.calls![1];
  assert.equal(last.heading, 2);
  assert.equal(last.z, 10, 'westbound buses use the northern row, whose right-hand kerb is the north sidewalk');
});
