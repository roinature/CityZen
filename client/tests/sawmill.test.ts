import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { SIDES, indexRoads } = await import('../src/world/RoadSurface.ts');
const { worksFamily } = await import('../src/world/IndustrialWorks.ts');
const { sawmillGeometry } = await import('../src/world/Sawmill.ts');

const placed = { placedBy: 'p', placedAt: 0 };
/** One lot with a street on `side`, or none. */
function build(x: number, z: number, side: number | undefined, density = ZoneDensity.LOW, developmentLevel = 1) {
  const lots: PlacedBuilding[] = [{ ...placed, id: 'mill', type: BuildingType.ZONE_INDUSTRIAL, position: { x, z }, density, developmentLevel }];
  if (side !== undefined) lots.push({ ...placed, id: 'road', type: BuildingType.ROAD_STREET, position: { x: x + SIDES[side][0], z: z + SIDES[side][1] } });
  const city = new CityBuildings();
  city.rebuild(lots, indexRoads(lots), { style: CITY_STYLES.classic, skyline: 1 });
  city.update(1);
  return city;
}
/** World bounds, in cells, of the only instance of a module. */
function bounds(city: InstanceType<typeof CityBuildings>, module: string) {
  const mesh = (city.group.getObjectByName(`sawmill-${module}`) ?? city.group.getObjectByName(`sawmill-${module}-mirrored`)) as THREE.InstancedMesh;
  assert.ok(mesh, module);
  assert.equal(mesh.count, 1);
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(0, matrix);
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
  box.min.divideScalar(CELL_SIZE); box.max.divideScalar(CELL_SIZE);
  return { box, mirrored: mesh.name.endsWith('-mirrored') };
}
const timber: Array<[number, number]> = [];
for (let x = 0; x < 26; x++) for (let z = 1; z < 14; z++) if (worksFamily(x, z) === 'timber') timber.push([x, z]);

test('first-level sawmills stand on their lot, facing the street, both ways round', () => {
  const seen = new Set<string>();
  for (const [x, z] of timber.slice(0, 12)) for (const side of [0, 1, 2, 3]) {
    const city = build(x, z, side);
    const [fx, fz] = SIDES[side];
    const accent = bounds(city, 'accent'), logs = bounds(city, 'logs').box, trim = bounds(city, 'trim').box;
    const middle = accent.box.getCenter(new THREE.Vector3());
    // The coloured header is over the doors, on the street side.
    assert.ok((middle.x - x - 0.5) * fx + (middle.z - z - 0.5) * fz > 0.05, `faces side ${side}`);
    assert.ok(trim.min.x > x && trim.max.x < x + 1 && trim.min.z > z && trim.max.z < z + 1, 'stays on its cell');
    assert.ok(Math.abs(trim.min.y - 0.03) < 0.001, 'stands on the ground');
    // What blocks the way in the yard is where the logs are drawn.
    const pile = logs.getCenter(new THREE.Vector3());
    assert.ok(city.getFootprints().some(o => Math.abs((o.x0 + o.x1) / 2 - pile.x) < 0.02 && Math.abs((o.z0 + o.z1) / 2 - pile.z) < 0.02), 'logs block the way');
    seen.add(`${side}:${accent.mirrored}`);
    city.clear();
    assert.equal(city.group.children.length, 0);
  }
  assert.equal(seen.size, 8);
});

test('the cyclone stays round on a shallow lot', () => {
  const [x, z] = timber[0];
  const city = build(x, z, 1);
  const mesh = (city.group.getObjectByName('sawmill-cyclone') ?? city.group.getObjectByName('sawmill-cyclone-mirrored')) as THREE.InstancedMesh;
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
  mesh.getMatrixAt(0, matrix);
  scale.setFromMatrixScale(matrix);
  assert.ok(Math.abs(scale.x - scale.z) < 1e-4);
  city.clear();
});

test('other levels and densities keep the works drawn in code', () => {
  const [x, z] = timber[0];
  for (const [density, level] of [[ZoneDensity.LOW, 2], [ZoneDensity.MEDIUM, 1], [ZoneDensity.HIGH, 1]] as const) {
    const city = build(x, z, 1, density, level);
    assert.ok(!city.group.children.some(child => child.name.startsWith('sawmill-')));
    assert.ok(city.group.getObjectByName('works-gables'));
    city.clear();
  }
});

test('a mirrored module faces outward like the original', () => {
  const volume = (geometry: THREE.BufferGeometry) => {
    const p = geometry.attributes.position, [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let sum = 0;
    for (let i = 0; i < p.count; i += 3) sum += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2)));
    return sum;
  };
  const [plain, mirrored] = [false, true].map(m => volume(sawmillGeometry('roof', m)));
  assert.ok(Math.abs(plain - mirrored) < 1e-6 && plain !== 0);
});
