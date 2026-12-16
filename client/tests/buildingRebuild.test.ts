import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, TRUE_TERRAIN_SCALE, ZoneDensity, buildHeightField, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');

type City = InstanceType<typeof CityBuildings>;
const hills = buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE });

/** Repeatable 0..1 numbers. */
function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

/** Blocks of zoned lots of every kind between streets, some with their first buildings, and a few public ones. */
function town(roll: () => number): PlacedBuilding[] {
  const list: PlacedBuilding[] = [];
  const put = (type: BuildingType, x: number, z: number, more: Partial<PlacedBuilding> = {}) =>
    list.push({ id: `b${x},${z}`, type, position: { x, z }, placedBy: 'p', placedAt: x * 100 + z, ...more });
  const zones = [BuildingType.ZONE_RESIDENTIAL, BuildingType.ZONE_RESIDENTIAL, BuildingType.ZONE_COMMERCIAL, BuildingType.ZONE_INDUSTRIAL];
  const densities = [ZoneDensity.LOW, ZoneDensity.MEDIUM, ZoneDensity.HIGH];
  for (let x = 5; x < 35; x++) for (let z = 5; z < 30; z++) {
    if (x % 5 === 0 || z % 5 === 0) put(BuildingType.ROAD_STREET, x, z, { orientation: z % 5 === 0 ? 'EW' : 'NS' });
    else {
      const block = Math.floor(x / 5) + Math.floor(z / 5) * 7;
      put(zones[block % 4], x, z, { density: densities[block % 3], developmentLevel: roll() < 0.5 ? 1 + Math.floor(roll() * 3) : 0 });
    }
  }
  put(BuildingType.GOV_CITY_HALL, 36, 10);
  put(BuildingType.AUTO_GARAGE, 36, 15);
  return list;
}

const options = (more = {}) => ({ style: CITY_STYLES.classic, skyline: 1, featuredApartment: true, ground: hills, ...more });
const show = (city: City, buildings: PlacedBuilding[], more = {}) => city.rebuild(buildings, indexRoads(buildings), options(more));

/** Everything drawn, in an order that does not depend on when it was added. */
function drawn(city: City) {
  const meshes: Record<string, unknown> = {};
  for (const child of city.group.children as THREE.InstancedMesh[]) {
    const { attributes } = child.geometry;
    const own = child.isInstancedMesh ? Object.keys(attributes).filter(name => (attributes[name] as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) : [];
    const instances = child.isInstancedMesh ? Array.from({ length: child.count }, (_, i) =>
      [child.instanceMatrix, child.instanceColor, ...own.map(name => attributes[name])].map(a =>
        a ? Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k).toFixed(4)).join() : '').join('|')).sort() : [];
    const key = child.isInstancedMesh && !child.count ? '' : child.name;
    if (!key) continue;
    assert.ok(!(key in meshes), `${key} is drawn twice`);
    meshes[key] = {
      instances, vertices: attributes.position.count,
      color: (child.material as THREE.MeshStandardMaterial).color?.getHex(),
      sphere: child.isInstancedMesh && child.boundingSphere ? child.boundingSphere.radius > 0 : null,
    };
  }
  return meshes;
}

test('a town rebuilt as it changes looks the same as one built afresh', () => {
  const roll = random(5);
  let buildings = town(roll);
  const city = new CityBuildings();
  show(city, buildings);
  for (let step = 0; step < 25; step++) {
    buildings = buildings.map(b => ({ ...b }));
    const lots = buildings.filter(b => b.density);
    for (let i = 0; i < 1 + step % 4; i++) {
      const lot = lots[Math.floor(roll() * lots.length)];
      lot.developmentLevel = step % 5 === 4 ? 0 : Math.min(3, lot.developmentLevel! + 1);
    }
    if (step % 6 === 5) buildings.splice(Math.floor(roll() * buildings.length), 1 + Math.floor(roll() * 3));
    const more = step === 12 ? { style: CITY_STYLES.paris ?? Object.values(CITY_STYLES)[1] } : step === 16 ? { skyline: 1.5 } : step === 19 ? { ground: null } : {};
    show(city, buildings, more);
    city.update(step % 2 ? 0.2 : 10);
    show(city, buildings, more);
    const fresh = new CityBuildings();
    show(fresh, buildings, more);
    assert.deepEqual(drawn(city), drawn(fresh), `step ${step}`);
    assert.deepEqual(city.getFootprints(), fresh.getFootprints());
    for (const b of buildings) assert.deepEqual(city.getDevelopedLot(b), fresh.getDevelopedLot(b));
    fresh.clear();
  }
  city.clear();
  assert.equal(city.group.children.length, 0);
});

test('only batches with a part of a changed building are made again', () => {
  const buildings = town(random(9));
  const city = new CityBuildings();
  show(city, buildings);
  const before = new Set(city.group.children.filter(c => (c as THREE.InstancedMesh).isInstancedMesh && c.name !== 'foundations'));
  show(city, buildings.map(b => ({ ...b })));
  assert.ok([...before].every(mesh => mesh.parent), 'nothing changed, so nothing is made again');

  const shop = buildings.find(b => b.type === BuildingType.ZONE_INDUSTRIAL && b.developmentLevel === 0)!;
  show(city, buildings.map(b => b === shop ? { ...b, developmentLevel: 1 } : b));
  const kept = [...before].filter(mesh => mesh.parent).length;
  assert.ok(kept > before.size * 0.7, `${kept} of ${before.size} kept`);
  assert.equal(city.group.getObjectByName('walls')!.parent, city.group);
  assert.ok(!before.has(city.group.getObjectByName('walls')!));
});

test('a new building still rises, and one under a preview stays hidden, while others change', () => {
  const buildings = town(random(3));
  const city = new CityBuildings();
  show(city, buildings);
  const [first, second] = buildings.filter(b => b.type === BuildingType.ZONE_INDUSTRIAL && b.developmentLevel === 0);
  const height = () => {
    const { x, z, w, d } = city.getDevelopedLot(first)!;
    const walls = city.group.getObjectByName('walls') as THREE.InstancedMesh, m = new THREE.Matrix4();
    for (let i = 0; i < walls.count; i++) {
      walls.getMatrixAt(i, m);
      const px = m.elements[12] / CELL_SIZE, pz = m.elements[14] / CELL_SIZE;
      if (px > x && px < x + w && pz > z && pz < z + d) return m.elements[5];
    }
    return NaN;
  };
  const opened = buildings.map(b => b === first ? { ...b, developmentLevel: 1 } : b);
  show(city, opened);
  const start = height();
  city.update(10);
  const full = height();
  assert.ok(start < full * 0.1, `${start} rises to ${full}`);

  city.setPreviewClearance({ ...first.position, w: 1, d: 1 } as { x: number; z: number; w: number; d: number });
  assert.equal(height(), 0);
  show(city, opened.map(b => b === second ? { ...b, developmentLevel: 1 } : b));
  assert.equal(height(), 0);
  city.setPreviewClearance(null);
  assert.equal(height(), full);
});
