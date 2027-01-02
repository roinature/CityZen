import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BuildingType, CELL_SIZE, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { PACK_RESIDENTIAL_MODELS, availableComplexes, prepareResidentialModel, RESIDENTIAL_MODELS, RESIDENTIAL_MODEL_FOOTPRINTS } = await import('../src/world/ResidentialModels.ts');
const { registerExtraModel, unregisterExtraModel } = await import('../src/world/ExtraModels.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads, SIDES } = await import('../src/world/RoadSurface.ts');
const options = { style: CITY_STYLES.classic, skyline: 1 };

for (const id of RESIDENTIAL_MODELS) test(`${id}: real geometry fits lots and participates in the building lifecycle`, async () => {
  const packed = PACK_RESIDENTIAL_MODELS.includes(id);
  for (const other of PACK_RESIDENTIAL_MODELS) registerExtraModel(other, 'test', `${other}.glb`);
  const bytes = await readFile(new URL(packed ? `../../dlc/modern-extras/models/${id}.glb` : `../public/models/${id}/${id}.glb`, import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Geometry/material validation in Node; image decoding is provided by the browser in production.
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-texture-placeholder' };
  });
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.traverse(child => {
    assert.ok(!/^SM_W04[35]_(Road|MeshyVehicles)(_|$)/.test(child.name), 'Game provides roads and cars');
    if (child instanceof THREE.Mesh && (child.name.startsWith('SM_W045_CityPlinth')
      || child.parent?.name === 'SM_W045_CityPlinth')) {
      assert.equal((child.material as THREE.Material).name, 'M_ConcreteWeathered', 'Plinth retains only its foundation');
    }
  });
  const models = SIDES.map((_, facing) => prepareResidentialModel(scene, facing));
  assert.ok(models.every(m => m.parts.length > 0));
  for (const model of models) for (const { geometry } of model.parts) {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    assert.ok(box.min.x >= -0.50001 && box.max.x <= 0.50001);
    assert.ok(box.min.z >= -0.50001 && box.max.z <= 0.50001);
    assert.ok(box.min.y >= -0.00001 && box.max.y <= 1.00001);
  }
  for (let facing = 0; facing < 4; facing++) {
    const city = new CityBuildings();
    city['residentialModels'].set(id, models);
    let placed: PlacedBuilding[] = [];
    const { w, d } = RESIDENTIAL_MODEL_FOOTPRINTS[id];
    for (let x = 0; x < 100; x++) {
      const lot: PlacedBuilding = { id: 'lot', type: BuildingType.ZONE_RESIDENTIAL, position: { x: x * 3, z: 5 },
        placedBy: 'test', placedAt: 0, developmentLevel: 3, density: ZoneDensity.MEDIUM };
      placed = Array.from({ length: w * d }, (_, i) => ({ ...lot, id: `lot-${i}`,
        position: { x: lot.position.x + Math.floor(i / d), z: 5 + i % d } }));
      const roadPosition = [
        { x: lot.position.x + w, z: 5 }, { x: lot.position.x, z: 5 + d },
        { x: lot.position.x - 1, z: 5 }, { x: lot.position.x, z: 4 },
      ][facing];
      placed.push({ ...lot, id: 'road', type: BuildingType.ROAD_STREET, position: roadPosition });
      if (city['layOut'](placed, indexRoads(placed), options)[0].importedResidential === id) break;
    }
    const roads = indexRoads(placed);
    const unit = city['layOut'](placed, roads, options)[0];
    assert.equal(unit.importedResidential, id);
    assert.deepEqual(unit.cells, { ...placed[0].position, w, d });
    assert.equal(unit.residential!.facing, facing);
    assert.ok(Math.max(unit.w, unit.d) > 2.5, 'Complex keeps a multi-tile physical scale');
    assert.ok(Math.abs(unit.w / unit.h - models[facing].size.x / models[facing].size.y) < 1e-6);
    city.rebuild([], new Map(), options);
    city.rebuild(placed, roads, options);
    city.update(1);
    for (const tile of placed.slice(0, -1)) assert.deepEqual(city.getDevelopedLot(tile), unit.cells);
    assert.ok(city.group.children.some(c => c.name.startsWith(id)));
    assert.equal(city.group.getObjectByName('residential-entries'), undefined);
    const bounds = new THREE.Box3().setFromObject(city.group.children.find(c => c.name.startsWith(id))!);
    const obstacle = city.getFootprints()[0];
    const entrance = obstacle.entrance!;
    assert.ok(entrance, 'Imported complex exposes an entrance');
    assert.equal(entrance.label, 'apartment complex');
    const [fx, fz] = SIDES[facing];
    assert.equal(entrance.fx, fx);
    assert.equal(entrance.fz, fz);
    const portals = city.group.getObjectByName('complex-entries') as THREE.InstancedMesh;
    assert.ok(portals, 'Imported complex has a visible lobby portal');
    const doorMatrix = new THREE.Matrix4();
    portals.getMatrixAt(1, doorMatrix);
    const door = new THREE.Vector3().setFromMatrixPosition(doorMatrix).divideScalar(CELL_SIZE);
    assert.ok(Math.hypot(door.x - entrance.x, door.z - entrance.z) < 0.01,
      'Interaction point matches the rendered lobby door');
    assert.ok(bounds.min.x / CELL_SIZE >= obstacle.x0 - 1e-5);
    assert.ok(bounds.max.x / CELL_SIZE <= obstacle.x1 + 1e-5);
    assert.ok(bounds.min.z / CELL_SIZE >= obstacle.z0 - 1e-5);
    assert.ok(bounds.max.z / CELL_SIZE <= obstacle.z1 + 1e-5);
    assert.ok(bounds.max.y / CELL_SIZE <= obstacle.top + 1e-5);
    // A road, vacant tile, or incompatible zone inside the complex prevents its development.
    for (const replacement of [undefined, BuildingType.ROAD_STREET, BuildingType.ZONE_COMMERCIAL]) {
      const blocked = placed.filter((_, i) => i !== 1);
      if (replacement) blocked.push({ ...placed[1], type: replacement });
      const units = city['layOut'](blocked, indexRoads(blocked), options);
      assert.ok(units.every(u => !u.importedResidential), 'Never squeeze the complex into smaller lots');
    }
    const isolated = [placed[0]];
    assert.equal(city['layOut'](isolated, indexRoads(isolated), options)[0].importedResidential, undefined);
    for (const change of [{ density: ZoneDensity.LOW }, { developmentLevel: 1 }]) {
      const incompatible = placed.map((tile, i) => i === 1 ? { ...tile, ...change } : tile);
      assert.ok(city['layOut'](incompatible, indexRoads(incompatible), options).every(u => !u.importedResidential));
    }
    const unloaded = new CityBuildings();
    assert.ok(unloaded['layOut'](placed, roads, options).every(u => !u.importedResidential));
    const lowSkyline = city['layOut'](placed, roads, { ...options, skyline: 0.5 })[0];
    assert.equal(lowSkyline.h, unit.h, 'Complex height follows its original proportions at its lot scale');
    const matrix = new THREE.Matrix4();
    city.setPreviewClearance(unit.cells!);
    for (const { parts } of city['zoneUnitParts']) for (const part of parts) {
      part.mesh.getMatrixAt(part.index, matrix);
      assert.equal(new THREE.Vector3().setFromMatrixScale(matrix).y, 0);
    }
    city.setPreviewClearance(null);
    city.setLayerOpacity(0.3);
    for (const child of city.group.children) if (child.name.startsWith(id))
      assert.equal(((child as THREE.Mesh).material as THREE.Material).opacity, 0.3);
    city.clear();
    assert.equal(city.group.children.length, 0);
    assert.equal(city.getFootprints().length, 0);
  }
});

test('without the Modern Extras pack only the brick block is offered', () => {
  for (const id of PACK_RESIDENTIAL_MODELS) unregisterExtraModel(id, 'test');
  assert.deepEqual(availableComplexes(), ['brick-block']);
  registerExtraModel('canal-ward', 'test', 'canal-ward.glb');
  assert.deepEqual(availableComplexes(), ['canal-ward', 'brick-block']);
  unregisterExtraModel('canal-ward', 'test');
});

test('homes whose model is on its way hold their site undrawn, then appear full-grown', async () => {
  const lot: PlacedBuilding = { id: 'lot', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 5, z: 5 },
    placedBy: 'test', placedAt: 0, developmentLevel: 2, density: ZoneDensity.HIGH };
  const city = new CityBuildings();
  let fail!: (error: Error) => void;
  city['fetchModel']('haussmann', new Promise<void>((_, reject) => { fail = reject; }));
  city.rebuild([lot], new Map(), options);
  assert.equal(city.getFootprints().length, 0);
  assert.equal(city.group.getObjectByName('walls'), undefined, 'No stand-in is drawn');

  const warn = console.warn;
  console.warn = () => {};
  fail(new Error('offline'));
  await city.whenDrawn();
  console.warn = warn;
  assert.ok(city.group.getObjectByName('walls'), 'Without its model the home is still built');
  assert.equal(city['growing'].length, 0);
  city.clear();
});

test('content pack models on lots with no residential design are drawn and face the street', async () => {
  const { registerDLCResidentialModel, unregisterDLCResidentialModel, setActiveCultureResidentialFilter } = await import('../src/world/ResidentialModels.ts');
  const source = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(2, 1, 2), new THREE.MeshStandardMaterial()));
  const models = SIDES.map((_, facing) => prepareResidentialModel(source, facing));
  for (const [zoneType, type, density] of [
    ['commercial', BuildingType.ZONE_COMMERCIAL, ZoneDensity.LOW],
    ['industrial', BuildingType.ZONE_INDUSTRIAL, ZoneDensity.MEDIUM],
    ['residential', BuildingType.ZONE_RESIDENTIAL, ZoneDensity.HIGH],
  ] as const) {
    const id = `test-${zoneType}`;
    registerDLCResidentialModel(id, 'unused.glb', { w: 1, d: 1 }, 'test-culture', zoneType);
    setActiveCultureResidentialFilter('test-culture', true);
    try {
      const city = new CityBuildings();
      city['residentialModels'].set(id, models);
      const lot: PlacedBuilding = { id: 'lot', type, position: { x: 5, z: 5 }, placedBy: 'test', placedAt: 0,
        developmentLevel: 1, density };
      const placed = [lot, { ...lot, id: 'road', type: BuildingType.ROAD_STREET, position: { x: 6, z: 5 } }];
      const roads = indexRoads(placed);
      const withCulture = { ...options, cultureId: 'test-culture' };
      const unit = city['layOut'](placed, roads, withCulture)[0];
      assert.equal(unit.importedResidential, id);
      assert.equal(unit.importedFacing, 0);
      city.rebuild(placed, roads, withCulture);
      assert.ok(city.group.children.some(c => c.name.startsWith(id)), `${zoneType} model is drawn`);
    } finally {
      unregisterDLCResidentialModel(id);
      setActiveCultureResidentialFilter(undefined);
    }
  }
});
