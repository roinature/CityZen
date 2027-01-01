import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { loadGltf } from '../../scripts/lib-gltf-node.mjs';
import { BuildingType, CITY_WALL_STYLES, type HeightField, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { CityWalls, GATE_CLEARANCE, createCityWallTile } = await import('../src/world/CityWalls.ts');
const { wallKitFrom } = await import('../src/world/WallKit.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { withGround } = await import('../src/world/ground.ts');

const put = (type: BuildingType, x: number, z: number): PlacedBuilding =>
  ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0 });
const town = [
  ...[2, 3, 4, 6, 7].map(x => put(BuildingType.CITY_WALL, x, 5)),
  ...[4, 5, 6].map(z => put(BuildingType.ROAD_STREET, 5, z)),
];

test('walls block the way, gates let traffic through', () => {
  for (const style of CITY_WALL_STYLES) {
    const walls = new CityWalls();
    walls.rebuild(town, style);
    const map = new ObstacleMap(20, [...walls.getObstacles()]);
    assert.ok(map.hits(3.5, 5.5, 0.03, 0), `${style} wall stops a walker`);
    for (const x of [5.1, 5.5, 5.9]) assert.ok(!map.hits(x, 5.5, 0.05, 0, GATE_CLEARANCE - 0.02), `${style} gate is open at ${x}`);
    walls.clear();
    assert.equal(walls.group.children.length, 0);
  }
});

test('the wall follows sloping ground, and its faces look outwards', () => {
  const slope = { scale: 1, heightAt: (x: number) => x * 0.2, padY: () => 0 } as unknown as HeightField;
  withGround(slope, () => {
    const walls = new CityWalls();
    walls.rebuild([put(BuildingType.CITY_WALL, 2, 5), put(BuildingType.CITY_WALL, 3, 5)], 'stone');
    const box = new THREE.Box3().setFromObject(walls.group);
    assert.ok(box.min.y < 0.5 && box.max.y > 1.2, `${box.min.y}..${box.max.y}`);
  });
  for (const style of CITY_WALL_STYLES) {
    const { position } = ((createCityWallTile(style, ['E', 'W'], true).children[0] as THREE.Mesh).geometry).attributes;
    // The signed volume of closed boxes and stakes is positive when their faces turn outwards.
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let volume = 0;
    for (let i = 0; i < position.count; i += 3) {
      a.fromBufferAttribute(position, i); b.fromBufferAttribute(position, i + 1); c.fromBufferAttribute(position, i + 2);
      volume += a.dot(b.clone().cross(c)) / 6;
    }
    assert.ok(volume > 0, `${style} ${volume}`);
  }
});

const packFile = (pack: string, file: string) => new URL(`../../dlc/${pack}/${file}`, import.meta.url).pathname;
/** Packs with modelled walls, by the ones that share theirs. */
const WALLED = [['roman-times', 'ancient-greece', 'hasmonean-crossroads', 'second-temple-days', 'kingdom-of-israel'], ['medieval-europe'], ['islamic-golden-age', 'ancient-india'],
  ['age-of-pyramids', 'imperial-ethiopia'], ['ming-china', 'edo-japan', 'tibetan-plateau'], ['maya-aztec-inca']];
const KITS = WALLED.map(([pack]) => pack);

test('packs with modelled walls name them, and allow walls to be built', () => {
  for (const pack of WALLED.flat()) {
    const [culture] = JSON.parse(readFileSync(packFile(pack, 'pack.json'), 'utf8')).cultures;
    assert.equal(culture.wallModel, 'models/city-wall.glb', pack);
    assert.ok(culture.rules.cityWalls, pack);
  }
  for (const [first, ...rest] of WALLED) {
    const kit = readFileSync(packFile(first, 'models/city-wall.glb'));
    for (const pack of rest) assert.ok(kit.equals(readFileSync(packFile(pack, 'models/city-wall.glb'))), `${pack} has the walls of ${first}`);
  }
});

for (const pack of KITS) test(`the pieces of the walls of ${pack} join up`, async () => {
  const kit = wallKitFrom((await loadGltf(packFile(pack, 'models/city-wall.glb'))).scene);
  /** Heights and depths at which a piece is cut, at one end of it. */
  const end = ({ geometry }: (typeof kit.wall)[number], x: number) => {
    const { position } = geometry.attributes, found = new Set<string>();
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getX(i) - x) < 1e-4) found.add(`${position.getY(i).toFixed(3)},${position.getZ(i).toFixed(3)}`);
    }
    return [...found].sort();
  };
  for (const row of [kit.wall, kit.deck]) row.forEach((piece, i) => {
    const edge = end(piece, 0.5), next = new Set(end(row[(i + 1) % row.length], 0));
    assert.ok(edge.length > 8, `piece ${i} is cut at its end`);
    const shared = edge.filter(at => next.has(at)).length;
    assert.ok(shared / edge.length > 0.9, `piece ${i} meets the next: ${shared} of ${edge.length}`);
  });
  for (const { box } of kit.deck) assert.ok(box.min.y >= GATE_CLEARANCE - 1e-4, 'the deck clears the road');
  assert.ok(kit.tower.box.max.y > kit.wall[0].box.max.y && (!kit.gate || kit.gate.box.max.y > kit.tower.box.max.y));
  assert.throws(() => wallKitFrom(new THREE.Group()), /wall-0/);
});

for (const pack of KITS) test(`modelled walls of ${pack} block the way both ways round, and their gates are open`, async () => {
  const kit = wallKitFrom((await loadGltf(packFile(pack, 'models/city-wall.glb'))).scene);
  // The town, a street and then a road of two cells, along x and along z.
  const line = (i: number, j: number, turned: boolean, type: BuildingType) => turned ? put(type, j, i) : put(type, i, j);
  for (const turned of [false, true]) {
    const roads = [5, 8, 9].flatMap(i => [4, 5, 6].map(j => line(i, j, turned, BuildingType.ROAD_STREET)));
    const walls = new CityWalls();
    walls.rebuild([...[2, 3, 4, 6, 7, 10, 11].map(i => line(i, 5, turned, BuildingType.CITY_WALL)), ...roads], 'stone', kit);
    const map = new ObstacleMap(20, [...walls.getObstacles()]);
    const hits = (i: number, r = 0.03) => turned ? map.hits(5.5, i, r, 0, 0.3) : map.hits(i, 5.5, r, 0, 0.3);
    for (const i of [2.5, 3.5, 4.9, 6.1, 7.5]) assert.ok(hits(i), `stone at ${i}`);
    for (const i of [5.12, 5.5, 5.88, 8.1, 9, 9.9]) assert.ok(!hits(i), `open at ${i}`);
    const box = new THREE.Box3().setFromObject(walls.group);
    const [low, high] = turned ? [box.min.z, box.max.z] : [box.min.x, box.max.x];
    assert.ok(low > 1.9 && high < 12.1, `${low}..${high}`);
    walls.setOpacity(0.3);
    walls.rebuild([line(2, 5, turned, BuildingType.CITY_WALL)], 'stone', kit);
    for (const mesh of walls.group.children as THREE.Mesh[]) assert.equal((mesh.material as THREE.Material).opacity, 0.3, 'walls built under an open layer are faded too');
    walls.clear();
    assert.equal(walls.group.children.length, 0);
    assert.ok(kit.tower.geometry.attributes.position, 'the kit is kept for the next town');
  }
});

test('a gate with a front shows it to those outside, on every side of the town', async () => {
  const kit = wallKitFrom((await loadGltf(packFile('medieval-europe', 'models/city-wall.glb'))).scene);
  const { min, max } = kit.gate!.box;
  assert.ok(max.z > -min.z + 0.1, 'the gatehouse stands out in front');
  const cells: PlacedBuilding[] = [];
  for (let i = 2; i <= 12; i++) for (const side of [2, 12]) for (const [x, z] of [[i, side], [side, i]]) {
    if (i === 7) for (const d of [-1, 0, 1]) cells.push(put(BuildingType.ROAD_STREET, x + (z === 7 ? d : 0), z + (x === 7 ? d : 0)));
    else cells.push(put(BuildingType.CITY_WALL, x, z));
  }
  const walls = new CityWalls();
  walls.rebuild(cells, 'stone', kit);
  const box = new THREE.Box3().setFromObject(walls.group);
  for (const [name, out] of [['west', 2.5 - box.min.x], ['north', 2.5 - box.min.z], ['east', box.max.x - 12.5], ['south', box.max.z - 12.5]] as const) {
    assert.ok(Math.abs(out - max.z) < 1e-3, `${name}: ${out}`);
  }
  // What stops a walker reaches as far as the stone does: beside the way through, before and behind each gate.
  const map = new ObstacleMap(20, [...walls.getObstacles()]), front = max.z - 0.03, past = -min.z + 0.1;
  for (const [x, z, dx, dz] of [[2.5, 7.5, -1, 0], [12.5, 7.5, 1, 0], [7.5, 2.5, 0, -1], [7.5, 12.5, 0, 1]]) {
    const at = (out: number) => map.hits(x + dx * out + (dz ? 0.6 : 0), z + dz * out + (dx ? 0.6 : 0), 0.01, 0, 0.2);
    assert.ok(at(front), `solid in front at ${x},${z}`);
    assert.ok(!at(-past), `clear behind at ${x},${z}`);
  }
});
