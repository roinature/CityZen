import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, CityRoom, S2C, ZoneDensity, ZONE_DENSITY_COSTS, createEmptyGrid, getEffectiveSize, isZone,
  type PlacedBuilding, type Position,
} from '../dist/index.js';

const rect = (x: number, z: number, w: number, d: number): Position[] =>
  Array.from({ length: w * d }, (_, i) => ({ x: x + Math.floor(i / d), z: z + i % d }));

class TestRoom extends CityRoom {
  sent: Array<{ event: string; payload: any }> = [];
  protected broadcast(event: string, payload: any): void { this.sent?.push({ event, payload }); }
  at(x: number, z: number): PlacedBuilding | undefined {
    const id = this.state.grid[x][z].buildingId;
    return this.state.buildings.find(b => b.id === id);
  }
}

const PLANT = BuildingType.ENERGY_COAL_PLANT;
const { w, d } = getEffectiveSize(PLANT);

/** A plant with industry on three sides and homes on the fourth. */
function plantAmongLots(zoned = true) {
  const room = new TestRoom('a', 'A', 'me', 'Me');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 1e11;
  assert.ok(room.placeBuilding('me', { x: 20, z: 20 }, PLANT).success);
  if (zoned) {
    room.placeBuildings('me', { positions: rect(19, 21, w + 2, d), type: BuildingType.ZONE_INDUSTRIAL, density: ZoneDensity.HIGH });
    room.placeBuildings('me', { positions: rect(20, 19, w, 1), type: BuildingType.ZONE_RESIDENTIAL, density: ZoneDensity.LOW });
  }
  room.sent = [];
  return { room, plant: room.at(20, 20)! };
}
const site = rect(20, 20, w, d);

test('a moved building leaves its site zoned like most of the lots around it, at the usual price', () => {
  const { room, plant } = plantAmongLots();
  const before = room.state.resources.money;
  assert.ok(room.moveBuilding(plant.id, { x: 40, z: 40 }).success);
  for (const { x, z } of site) {
    const lot = room.at(x, z);
    assert.equal(lot?.type, BuildingType.ZONE_INDUSTRIAL);
    assert.equal(lot?.density, ZoneDensity.HIGH);
    assert.equal(lot?.developmentLevel, 0);
  }
  assert.equal(before - room.state.resources.money, site.length * ZONE_DENSITY_COSTS[ZoneDensity.HIGH]);
  const placed = room.sent.filter(m => m.event === S2C.BUILDINGS_PLACED).flatMap(m => m.payload.buildings);
  assert.equal(placed.length, site.length, 'players are told about the new lots');
});

test('a short move zones only the cells it uncovers', () => {
  const { room, plant } = plantAmongLots();
  assert.ok(room.moveBuilding(plant.id, { x: 20, z: 21 }).success);
  for (const { x, z } of rect(20, 21, w, d)) assert.equal(room.at(x, z)?.id, plant.id);
  for (const { x, z } of rect(20, 20, w, 1)) assert.ok(isZone(room.at(x, z)!.type));
});

test('a retired plant leaves zoned land', () => {
  const { room, plant } = plantAmongLots();
  plant.retireAt = 0;
  room['removeRetired']();
  assert.ok(site.every(({ x, z }) => room.at(x, z)?.type === BuildingType.ZONE_INDUSTRIAL));
});

test('a roundabout zones the half of an avenue it leaves uncovered', () => {
  const { room } = plantAmongLots(false);
  // On an avenue, tool position 41,41 gives a 5x5 roundabout over 40..44. A second avenue spans its last row and the next.
  assert.ok(room.placeBuilding('me', { x: 42, z: 42 }, BuildingType.ROAD_AVENUE, undefined, 'EW').success);
  assert.ok(room.placeBuilding('me', { x: 42, z: 44 }, BuildingType.ROAD_AVENUE, undefined, 'EW').success);
  assert.ok(room.placeBuilding('me', { x: 42, z: 46 }, BuildingType.ZONE_COMMERCIAL, ZoneDensity.LOW).success);
  assert.ok(room.placeBuilding('me', { x: 41, z: 41 }, BuildingType.ROAD_ROUNDABOUT).success);
  assert.equal(room.at(42, 44)?.type, BuildingType.ROAD_ROUNDABOUT_AVENUE);
  assert.equal(room.at(42, 45)?.type, BuildingType.ZONE_COMMERCIAL);
});

test('land stays bare when bulldozed, away from any zone, or when the lots cannot be paid for', () => {
  const isBare = (room: TestRoom) => site.every(({ x, z }) => !room.state.grid[x][z].buildingId);
  const bulldozed = plantAmongLots();
  bulldozed.room.demolishBuilding({ x: 20, z: 20 });
  assert.ok(isBare(bulldozed.room));
  const alone = plantAmongLots(false);
  alone.room.moveBuilding(alone.plant.id, { x: 40, z: 40 });
  assert.ok(isBare(alone.room));
  const broke = plantAmongLots();
  broke.room.state.resources.money = ZONE_DENSITY_COSTS[ZoneDensity.HIGH];
  broke.room.moveBuilding(broke.plant.id, { x: 40, z: 40 });
  assert.ok(isBare(broke.room));
  assert.equal(broke.room.state.resources.money, ZONE_DENSITY_COSTS[ZoneDensity.HIGH]);
});
