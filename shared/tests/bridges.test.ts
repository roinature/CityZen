import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIDGE_UPGRADES, BuildingType, CityRoom, S2C, createEmptyGrid, getBridge, getBuildingMaintenance, getNextBridgeUpgrade,
} from '@cityzen/shared';

/** A river from x = 10 to 19, with a street over it at z = 15. */
function riverRoom() {
  const events: Array<{ event: string; data: any }> = [];
  class TestRoom extends CityRoom {
    protected override broadcast(event: string, data: unknown): void { events.push({ event, data }); }
  }
  const room = new TestRoom('c-bridge', 'Bridgeton', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.unlimitedMoney = false;
  room.state.resources.money = 1e9;
  for (let x = 10; x < 20; x++) for (let z = 0; z < 64; z++) room.state.grid[x][z].terrain = 'water';
  const road = (x: number, z = 15) => {
    assert.equal(room.placeBuilding('p1', { x, z }, BuildingType.ROAD_STREET, undefined, 'EW').success, true);
    return at(x, z);
  };
  const at = (x: number, z = 15) => room.state.buildings.find(b => b.position.x === x && b.position.z === z)!;
  const bridgeAt = (x: number, z = 15) => getBridge(room.state.grid, room.state.buildings, at(x, z));
  return { room, events, road, at, bridgeAt };
}

test('connected roads over water form one bridge, and roads on land are not part of it', () => {
  const { road, bridgeAt } = riverRoom();
  for (let x = 8; x < 22; x++) road(x);
  road(12, 30);
  assert.equal(bridgeAt(9), null);
  assert.equal(bridgeAt(14)!.cells, 10);
  assert.equal(bridgeAt(12, 30)!.cells, 1, 'a separate crossing is its own bridge');
});

test('upgrading charges for the whole bridge and raises its upkeep', () => {
  const { room, events, road, at, bridgeAt } = riverRoom();
  for (let x = 9; x < 21; x++) road(x);
  const upkeep = getBuildingMaintenance(at(12));
  const money = room.state.resources.money;
  events.length = 0;

  assert.equal(room.upgradeBridge(at(12).id).success, true);
  assert.equal(money - room.state.resources.money, 10 * BRIDGE_UPGRADES[0].costPerCell);
  assert.equal(bridgeAt(19)!.level, 1);
  assert.equal(at(9).bridgeLevel, undefined, 'the road on land is left alone');
  assert.ok(getBuildingMaintenance(at(12)) > upkeep);
  const updates = events.filter(e => e.event === S2C.BUILDINGS_UPDATED);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].data.buildings.length, 10);

  room.upgradeBridge(at(12).id);
  room.upgradeBridge(at(12).id);
  assert.equal(room.upgradeBridge(at(12).id).success, false, 'no tier past the last');
  assert.equal(room.upgradeBridge(at(9).id).success, false, 'a road on land is no bridge');

  // Bulldozing a piece gives back half of what its upgrades cost.
  room.state.resources.money = 0;
  room.demolishBuilding({ x: 12, z: 15 });
  const spent = BRIDGE_UPGRADES.reduce((sum, t) => sum + t.costPerCell, 0);
  assert.ok(room.state.resources.money >= spent / 2);
});

test('an upgrade the city cannot pay for changes nothing', () => {
  const { room, road, at, bridgeAt } = riverRoom();
  road(10);
  room.state.resources.money = 10;
  assert.match(room.upgradeBridge(at(10).id).error!, /Insufficient funds/);
  assert.equal(bridgeAt(10)!.level, 0);
  assert.equal(room.state.resources.money, 10);
});

test('an extension takes on the look of the bridge, and only its own tiles are charged for the upgrade', () => {
  const { room, road, at, bridgeAt } = riverRoom();
  for (let x = 9; x < 15; x++) road(x);
  assert.equal(room.styleBridge(at(12).id, { style: 'suspension', paint: 'orange' }).success, true);
  room.upgradeBridge(at(12).id);

  for (let x = 15; x < 21; x++) road(x);
  assert.equal(at(17).bridgeStyle, 'suspension');
  assert.equal(at(17).bridgePaint, 'orange');
  assert.equal(at(20).bridgeStyle, undefined);
  assert.equal(bridgeAt(12)!.level, 0);
  assert.equal(getNextBridgeUpgrade(room.state.grid, bridgeAt(12)!)!.cost, 5 * BRIDGE_UPGRADES[0].costPerCell);
});

test('styles can be changed one part at a time and put back to the default', () => {
  const { room, road, at, bridgeAt } = riverRoom();
  for (let x = 10; x < 20; x++) road(x);
  room.styleBridge(at(10).id, { style: 'arch' });
  room.styleBridge(at(15).id, { paint: 'green' });
  assert.deepEqual([bridgeAt(19)!.style, bridgeAt(19)!.paint], ['arch', 'green']);
  room.styleBridge(at(15).id, { style: 'standard', paint: 'steel' });
  assert.equal('bridgeStyle' in at(12) || 'bridgePaint' in at(12), false);
  assert.equal(room.styleBridge(at(15).id, { style: 'rope' as never }).success, false);
});
