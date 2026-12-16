import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, CityRoom, createEmptyGrid } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { createPoleSiter } = await import('../src/world/PowerPoles.ts');

test('a pole on a road bridge stands on the parapet, clear of the carriageway', () => {
  const room = new CityRoom('c', 'Test', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 1e10;
  for (let x = 10; x < 20; x++) for (let z = 0; z < 40; z++) room.state.grid[x][z].terrain = 'water';
  for (let x = 8; x < 22; x++) {
    assert.equal(room.placeBuilding('p1', { x, z: 15 }, BuildingType.ROAD_STREET, undefined, 'EW').success, true);
  }
  const siteOf = createPoleSiter(room.state);
  for (let x = 10; x < 20; x++) {
    const site = siteOf(x, 15);
    assert.ok(Math.abs(site.z - 15.968) < 1e-9, `pole ${x} stands at z ${site.z}`);
    assert.ok(site.x > x && site.x < x + 1);
  }
});
