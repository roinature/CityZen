import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, createEmptyGrid, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { DECK_HEIGHT, LOW_DECK_HEIGHT, hasBridgePier, isDeckGround, raiseBridgeDecks } = await import('../src/world/bridgeDeck.ts');
const { WaterNetwork } = await import('../src/world/BoatManager.ts');

/** A river along z, x = 20..29, crossed by a street along x at z = 30. */
function river() {
  const grid = createEmptyGrid();
  for (let x = 20; x < 30; x++) for (let z = 0; z < 64; z++) grid[x][z].terrain = 'water';
  const buildings: PlacedBuilding[] = [];
  for (let x = 10; x < 40; x++) {
    const id = `road-${x}`;
    buildings.push({ id, type: BuildingType.ROAD_STREET, position: { x, z: 30 }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding);
    grid[x][30].buildingId = id;
  }
  const isWater = (x: number, z: number) => grid[x]?.[z]?.terrain === 'water';
  return { grid, buildings, isWater };
}

test('a road bridge stands high over the water and its approaches ramp down to the land', () => {
  const { grid, buildings, isWater } = river();
  const field = raiseBridgeDecks(null, buildings, grid.length, isWater);
  assert.ok(isDeckGround(field));
  // Over the water the deck is level and clear of ships.
  for (const x of [20.5, 24.5, 29.5]) assert.ok(Math.abs(field.heightAt(x, 30.5) - DECK_HEIGHT) < 1e-6);
  // The ramp falls steadily away from the bank, and the road is back on the ground further out.
  const ramp = [30, 31, 32, 33, 34, 35].map(x => field.heightAt(x, 30.5));
  for (let i = 1; i < ramp.length; i++) assert.ok(ramp[i] < ramp[i - 1]);
  assert.equal(field.heightAt(36.5, 30.5), 0);
  // The lots beside the ramp keep to the ground, and so do buildings.
  assert.equal(field.heightAt(31.5, 31.5), 0);
  assert.equal(field.padY({ x: 31, z: 31, w: 1, d: 1 }), 0);
});

/** A street along x at z = 30 over water of the given size, whose corner is (20, 30 - north). */
function crossing(width: number, north: number, length: number, extra: PlacedBuilding[] = []) {
  const { grid, buildings, isWater } = river();
  for (const column of grid) for (const cell of column) cell.terrain = undefined;
  for (let x = 20; x < 20 + width; x++) for (let z = 30 - north; z < 30 - north + length; z++) grid[x][z].terrain = 'water';
  return raiseBridgeDecks(null, [...buildings, ...extra], grid.length, isWater)!;
}

test('a bridge over a pond or creek with no boats stays low, with a short gentle ramp', () => {
  for (const [name, field] of [
    ['puddle', crossing(1, 0, 1)], ['pond', crossing(6, 3, 6)], ['creek', crossing(2, 25, 50)],
  ] as const) {
    assert.ok(Math.abs(field.heightAt(20.5, 30.5) - LOW_DECK_HEIGHT) < 1e-6, name);
    assert.equal(field.heightAt(16.5, 30.5), 0, `${name} ramp is short`);
    for (let x = 12; x < 38; x++) {
      assert.ok(Math.abs(field.heightAt(x + 1, 30.5) - field.heightAt(x, 30.5)) < 0.1, `${name} is steep at ${x}`);
    }
  }
});

test('a pond with a marina keeps its bridge clear of masts', () => {
  const marina = { id: 'm', type: BuildingType.WATERFRONT_MARINA, position: { x: 21, z: 34 }, orientation: 'EW', ownerId: 'p1' } as PlacedBuilding;
  assert.ok(Math.abs(crossing(6, 3, 6, [marina]).heightAt(22.5, 30.5) - DECK_HEIGHT) < 1e-6);
});

test('a town without bridges keeps its ground', () => {
  const { grid, isWater } = river();
  assert.equal(raiseBridgeDecks(null, [], grid.length, isWater), null);
});

test('ships sail under a road bridge, between its piers', () => {
  const { grid, buildings } = river();
  const net = new WaterNetwork(grid, buildings);
  for (let x = 20; x < 30; x++) {
    assert.equal(net.isNavigable(x, 30), !hasBridgePier({ orientation: 'EW' }, x, 30, () => false), `cell ${x}`);
  }
  // The river is still one stretch of water from one side of the bridge to the other.
  assert.equal(net.component[21 * 64 + 10], net.component[21 * 64 + 50]);
});

/** The same river crossed by a railway along x at z = 12, laid without an orientation. */
function railRiver() {
  const { grid, isWater } = river();
  const buildings: PlacedBuilding[] = [];
  for (let x = 10; x < 40; x++) {
    const id = `rail-${x}`;
    buildings.push({ id, type: BuildingType.RAIL_TRACK, position: { x, z: 12 }, ownerId: 'p1' } as PlacedBuilding);
    grid[x][12].railId = id;
  }
  return { grid, buildings, isWater };
}

test('a railway bridge stands as high as a road bridge, with ramps for the track', () => {
  const { grid, buildings, isWater } = railRiver();
  const field = raiseBridgeDecks(null, buildings, grid.length, isWater);
  assert.ok(isDeckGround(field));
  assert.ok(Math.abs(field.heightAt(25.5, 12.5) - DECK_HEIGHT) < 1e-6);
  assert.ok(field.heightAt(31.5, 12.5) > 0 && field.heightAt(31.5, 12.5) < DECK_HEIGHT);
  assert.equal(field.heightAt(36.5, 12.5), 0);
  assert.equal(field.heightAt(25.5, 13.5), 0);
});

test('ships sail under a railway bridge, between its piers', () => {
  const { grid, buildings } = railRiver();
  const net = new WaterNetwork(grid, buildings);
  let open = 0;
  for (let x = 20; x < 30; x++) {
    assert.equal(net.isNavigable(x, 12), x % 4 !== 0, `cell ${x}`);
    if (net.isNavigable(x, 12)) open++;
  }
  assert.ok(open > 0);
  assert.equal(net.component[21 * 64 + 5], net.component[21 * 64 + 20]);
});

test('nothing under a ramp pokes up through the road, even where a side street joins it', async () => {
  const THREE = await import('three');
  const { BridgeStructures } = await import('../src/world/BridgeStructures.ts');
  const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
  const { withGround, groundAt } = await import('../src/world/ground.ts');
  const { grid, buildings, isWater } = river();
  // A side street crossing the ramp twists the cells where it joins.
  for (let z = 20; z < 40; z++) {
    if (z !== 30) buildings.push({ id: `side-${z}`, type: BuildingType.ROAD_STREET, position: { x: 33, z }, orientation: 'NS', ownerId: 'p1' } as PlacedBuilding);
  }
  withGround(raiseBridgeDecks(null, buildings, grid.length, isWater), () => {
    const structures = new BridgeStructures();
    structures.rebuild(buildings, grid.length, Object.values(CITY_STYLES)[0], isWater);
    structures.group.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let above = 0;
    structures.group.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const position = o.geometry.attributes.position;
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
        // On land, along the ramp and the side street.
        if (v.x > 30.05 && v.x < 39.95 && ((v.z > 30.05 && v.z < 30.95) || (v.x > 33.05 && v.x < 33.95))) {
          above = Math.max(above, v.y - groundAt(v.x, v.z));
        }
      }
    });
    assert.ok(above < 1e-4, `${above} above the road`);
  });
});
