import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType as BT, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { SIDES, SIDEWALK, indexRoads, isPaved } = await import('../src/world/RoadSurface.ts');
const { layoutParkingLots, parkingRect } = await import('../src/world/ParkingLayout.ts');

type Box = { x0: number; z0: number; x1: number; z1: number };
const at = (type: BT, x: number, z: number): PlacedBuilding => ({ id: `${type}:${x}:${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0 });
const fill = (type: BT, x: number, z: number, w: number, d: number) => Array.from({ length: w * d }, (_, i) => at(type, x + i % w, z + Math.floor(i / w)));
const overlap = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-6;
const inside = (b: Box, x: number, z: number) => x > b.x0 - 1e-6 && x < b.x1 + 1e-6 && z > b.z0 - 1e-6 && z < b.z1 + 1e-6;

/** Every rule a lot must keep, whatever its shape. */
function check(buildings: PlacedBuilding[], label: string) {
  const roads = indexRoads(buildings), lots = layoutParkingLots(buildings, roads);
  const cells = new Set(buildings.filter(b => b.type === BT.PARKING).map(b => `${b.position.x},${b.position.z}`));
  const onSidewalk = (x: number, z: number) => {
    const cx = Math.floor(x), cz = Math.floor(z), fx = x - cx, fz = z - cz;
    return SIDES.some(([dx, dz]) => isPaved(roads.get(`${cx + dx},${cz + dz}`)?.type)
      && (dx ? (dx > 0 ? fx > 1 - SIDEWALK : fx < SIDEWALK) : (dz > 0 ? fz > 1 - SIDEWALK : fz < SIDEWALK)));
  };
  for (const lot of lots) {
    assert.ok(lot.bays.length > 0, `${label}: has bays`);
    const drive = [...lot.aisles, ...lot.lanes];
    for (const [i, bay] of lot.bays.entries()) {
      for (const [x, z] of [[bay.x0, bay.z0], [bay.x1, bay.z0], [bay.x0, bay.z1], [bay.x1, bay.z1]]) {
        assert.ok(cells.has(`${Math.floor(x)},${Math.floor(z)}`), `${label}: bay on the lot`);
        assert.ok(!onSidewalk(x, z), `${label}: bay off the sidewalk`);
      }
      assert.ok(!drive.some(d => overlap(d, bay)), `${label}: bay clear of where cars drive`);
      assert.ok(!lot.bays.slice(i + 1).some(other => overlap(other, bay)), `${label}: bays apart`);
      const x = (bay.x0 + bay.x1) / 2, z = (bay.z0 + bay.z1) / 2, reach = (bay.out[0] ? bay.x1 - bay.x0 : bay.z1 - bay.z0) / 2 + 0.05;
      assert.ok(lot.aisles.some(a => inside(a, x + bay.out[0] * reach, z + bay.out[1] * reach)), `${label}: bay opens on an aisle`);
      assert.ok(cells.has(`${Math.floor(x)},${Math.floor(z)}`) && bay.lotId === `${BT.PARKING}:${Math.floor(x)}:${Math.floor(z)}`, `${label}: bay knows its tile`);
    }
    // From one entrance, every aisle can be driven to.
    const touch = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > -0.05 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > -0.05;
    const seen = new Set<Box>([drive[0]]);
    for (const box of seen) for (const next of drive) if (touch(box, next)) seen.add(next);
    assert.equal(seen.size, drive.length, `${label}: every aisle is joined`);
    for (const gate of lot.entrances) {
      assert.ok(roads.has(`${gate.roadX},${gate.roadZ}`), `${label}: entrance is on a street`);
      assert.ok(lot.lanes.some(l => inside(l, gate.mouthX, gate.mouthZ)), `${label}: a lane leads in from the entrance`);
    }
  }
  return lots;
}

test('a lot of any size keeps its bays off the sidewalk, apart, and on an aisle joined to the street', () => {
  for (const street of [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [1, 1, 0, 0], [1, 0, 1, 0], [0, 1, 0, 1], [1, 1, 1, 1]]) {
    for (let w = 1; w <= 9; w++) for (let d = 1; d <= 9; d++) {
      const [e, s, n, o] = street, road = BT.ROAD_STREET;
      const label = `${w}x${d} streets E${e} S${s} W${n} N${o}`;
      const lots = check([...fill(BT.PARKING, 10, 10, w, d),
        ...(e ? fill(road, 10 + w, 8, 1, d + 4) : []), ...(s ? fill(road, 8, 10 + d, w + 4, 1) : []),
        ...(n ? fill(road, 9, 8, 1, d + 4) : []), ...(o ? fill(road, 8, 9, w + 4, 1) : [])], label);
      assert.equal(lots.length, 1);
      assert.ok(lots[0].entrances.length >= 1, `${label}: has an entrance`);
    }
  }
});

test('a bigger lot holds more cars, in proportion', () => {
  const spaces = (size: number) => check([...fill(BT.PARKING, 10, 10, size, size), ...fill(BT.ROAD_STREET, 5, 10 + size, 20, 1)], `${size}`)[0].bays.length;
  const sizes = [2, 3, 4, 5, 6, 8].map(spaces);
  for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] > sizes[i - 1], sizes.join());
  assert.ok(sizes[0] >= 6, sizes.join());
});

test('lots that touch become one, whatever their shape, and all of it is reached from the street', () => {
  const street = fill(BT.ROAD_STREET, 5, 20, 20, 1);
  const shapes = {
    L: [...fill(BT.PARKING, 8, 14, 2, 6), ...fill(BT.PARKING, 10, 14, 5, 2)],
    T: [...fill(BT.PARKING, 11, 16, 2, 4), ...fill(BT.PARKING, 8, 13, 8, 3)],
    ragged: [...fill(BT.PARKING, 8, 17, 4, 3), at(BT.PARKING, 12, 18), at(BT.PARKING, 9, 16)],
  };
  for (const [name, cells] of Object.entries(shapes)) {
    const lots = check([...cells, ...street], name);
    assert.equal(lots.length, 1, name);
    // The order they were built in changes nothing.
    const reversed = check([...cells.slice().reverse(), ...street], name);
    const spots = (lot: typeof lots[0]) => lot.bays.map(b => [b.x0, b.z0].map(v => v.toFixed(3)).join()).sort();
    assert.deepEqual(spots(reversed[0]), spots(lots[0]), name);
  }
  assert.equal(check([...fill(BT.PARKING, 6, 18, 2, 2), ...fill(BT.PARKING, 12, 18, 2, 2), ...street], 'two').length, 2);
});

test('a lot with no street beside it has bays but no entrance, and a highway is no way in', () => {
  const lot = fill(BT.PARKING, 10, 10, 4, 4);
  assert.equal(check(lot, 'alone')[0].entrances.length, 0);
  assert.equal(check([...lot, ...fill(BT.ROAD_HIGHWAY, 8, 14, 8, 1).filter((_, i) => i % 1 === 0)], 'highway')[0].entrances.length, 0);
});

test('a drawn lot is at least two tiles each way and stays on the map', () => {
  assert.deepEqual(parkingRect({ x: 5, z: 5 }, { x: 5, z: 5 }, 64), { x: 5, z: 5, w: 2, d: 2 });
  assert.deepEqual(parkingRect({ x: 5, z: 5 }, { x: 2, z: 5 }, 64), { x: 2, z: 5, w: 4, d: 2 });
  assert.deepEqual(parkingRect({ x: 63, z: 63 }, { x: 63, z: 63 }, 64), { x: 62, z: 62, w: 2, d: 2 });
});
