import { registerHooks } from 'node:module';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, resolveStreetFurniture, type CultureEraRules, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};
(globalThis as { ProgressEvent?: unknown }).ProgressEvent ??= class extends Event {};

const { StreetFurniture } = await import('../src/world/StreetFurniture.ts');
const { Streetlights } = await import('../src/world/Streetlights.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { whenFurnitureLoaded } = await import('../src/world/furnitureLoads.ts');

const packs = readdirSync('dlc').filter(id => existsSync(`dlc/${id}/pack.json`)).flatMap(id => {
  const rules = JSON.parse(readFileSync(`dlc/${id}/pack.json`, 'utf8')).cultures?.[0]?.rules as CultureEraRules | undefined;
  const { lampModel } = resolveStreetFurniture(rules);
  return lampModel ? [{ id, rules, url: `data:model/gltf-binary;base64,${readFileSync(`dlc/${id}/${lampModel}`).toString('base64')}` }] : [];
});

const settle = async () => { await whenFurnitureLoaded(); await new Promise(done => setTimeout(done, 0)); };

const town: PlacedBuilding[] = Array.from({ length: 24 }, (_, i) => ({
  id: `r${i}`, type: BuildingType.ROAD_STREET, position: { x: 10 + i, z: 20 }, placedBy: 'p', placedAt: 0, orientation: 'EW',
}));
const roads = indexRoads(town);

function build(rules?: CultureEraRules, url?: string) {
  const furniture = new StreetFurniture();
  const rebuild = (r = rules, u = url) => furniture.rebuild(town, roads, 64, CITY_STYLES.classic, false, undefined, undefined, undefined, r, u);
  rebuild();
  const lamps = () => furniture.group.getObjectByName('forma-streetlights')!.children as THREE.InstancedMesh[];
  const standIns = () => furniture.group.children.filter(c => c.name === 'era-lantern' || c.name === 'procedural-streetlight');
  return { furniture, rebuild, lamps, standIns };
}

test('packs do name street lamps', () => assert.ok(packs.length >= 10));

for (const { id, rules, url } of packs) {
  test(`${id}: its own lamp stands along the street in place of the built-in one`, async () => {
    const { furniture, rebuild, lamps, standIns } = build(rules, url);
    assert.ok(standIns().length && standIns().every(c => c.visible), 'the simple lamps stand in while it loads');
    await settle();
    assert.ok(lamps().length, 'drawn once loaded');
    assert.ok(standIns().every(c => !c.visible));
    const box = new THREE.Box3();
    for (const mesh of lamps()) {
      mesh.geometry.computeBoundingBox();
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(m));
    }
    const height = (box.max.y - box.min.y) / CELL_SIZE;
    assert.ok(height > 0.4 && height < 1.15, `${height.toFixed(2)} cells tall`);
    const lit = () => Math.max(...lamps().map(l => {
      const m = l.material as THREE.MeshStandardMaterial;
      return m.emissive?.getHex() ? m.emissiveIntensity : 0;
    }));
    furniture.setNight(0);
    const day = lit();
    furniture.setNight(1);
    assert.ok(lit() > day * 2, 'brighter at night');
    rebuild();
    assert.ok(lamps().length && standIns().every(c => !c.visible), 'a rebuild draws it straight away');
    furniture.clear();
  });
}

test('an era without a lamp model keeps its lanterns, and a town can change from one to the other', async () => {
  const edo = packs.find(p => p.id === 'edo-japan')!;
  const { furniture, rebuild, lamps, standIns } = build({ streetFurniture: 'lantern' } as CultureEraRules, undefined);
  await settle();
  assert.equal(lamps().length, 0);
  assert.ok(standIns().length && standIns().every(c => c.visible));
  rebuild(edo.rules, edo.url);
  await settle();
  assert.ok(lamps().length);
  furniture.rebuild(town, roads, 64, CITY_STYLES.classic, false, undefined, undefined, undefined, { streetFurniture: 'lantern' } as CultureEraRules);
  assert.equal(lamps().length, 0);
  assert.ok(standIns().every(c => c.visible));
  furniture.clear();
});

test('a lamp model that cannot be loaded leaves the lanterns up', async t => {
  t.mock.method(console, 'warn', () => {});
  const { furniture, lamps, standIns } = build({ streetFurniture: 'lantern' } as CultureEraRules, 'data:model/gltf-binary;base64,AAAA');
  await settle();
  assert.equal(lamps().length, 0);
  assert.ok(standIns().length && standIns().every(c => c.visible));
  furniture.clear();
});

test('an arm along the model\'s +x reaches over the road, and a knocked lamp goes dark', async () => {
  const west = packs.find(p => p.id === 'wild-west')!;
  let ready = 0;
  const lights = new Streetlights(() => ready++);
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  lights.rebuild(dirs.map(([dx, dz], i) => ({ x: i * 5, z: 0, dx, dz })), west.url);
  await settle();
  lights.setNight(1);
  const mesh = lights.group.children[0] as THREE.InstancedMesh, m = new THREE.Matrix4();
  dirs.forEach(([dx, dz], i) => {
    mesh.getMatrixAt(i, m);
    const arm = new THREE.Vector3(1, 0, 0).transformDirection(m);
    assert.ok(Math.abs(arm.x - dx) < 1e-6 && Math.abs(arm.z - dz) < 1e-6, `arm ${arm.toArray()} for ${dx},${dz}`);
  });
  const copy = lights.knockOut(0)!;
  copy.traverse(o => {
    if (o instanceof THREE.Mesh) assert.equal((o.material as THREE.MeshStandardMaterial).emissive.getHex(), 0);
  });
  assert.ok(lights.isDown(0) && !lights.isDown(1));
  lights.clear();
});
