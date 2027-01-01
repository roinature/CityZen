import { registerHooks } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { BuildingType, CityRoom, createEmptyGrid, validateCultureConfig } from '@cityzen/shared';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { BoatManager } = await import('../src/world/BoatManager.ts');
const { TRIPO_VESSELS, tripoVessel } = await import('../src/world/TripoVessels.ts');
const { WIND_TURBINES, splitTurbine, windTurbineForLevel } = await import('../src/world/WindTurbines.ts');

const root = new URL('../../', import.meta.url);
function readModel(path: string) {
  const bytes = readFileSync(new URL(path, root)), length = bytes.readUInt32LE(12);
  return { bytes, gltf: JSON.parse(bytes.subarray(20, 20 + length).toString()), binary: bytes.subarray(28 + length) };
}
const MODELS = [
  ...TRIPO_VESSELS.map(v => `client/public/models/tripo-vessels/${v.id}.glb`),
  ...WIND_TURBINES.map(t => `client/public/models/tripo-turbines/${t.id}.glb`),
  'client/public/models/freight-port/quay-gantry.glb', 'client/public/models/freight-port/dockyard-crane.glb',
];
const PACK_BOATS: Record<string, string[]> = {
  'cyberpunk-2099': ['wave-gun-battleship'], 'ww2-times': ['midget-submarine'], 'medieval-europe': ['crusader-carrack'],
  'abyssal-reef': ['brass-bathysphere', 'glass-nose-submersible', 'ironclad-nautilus', 'salvage-submarine'],
  'viking-norse': ['clinker-faering'], 'islamic-golden-age': ['lateen-fishing-boat'], 'polynesian-island': ['crab-claw-canoe'],
  'second-temple-days': ['galilee-boat'], 'early-israel-1933-1950': ['coasting-ketch'], 'wild-west': ['trading-sloop'],
};

test('every vessel, turbine and crane is one light mesh standing on y = 0', () => {
  const packed = Object.entries(PACK_BOATS).flatMap(([pack, ids]) => ids.map(id => `dlc/${pack}/models/${id}.glb`));
  for (const path of [...MODELS, ...packed]) {
    const { bytes, gltf } = readModel(path);
    assert.ok(bytes.length < 8e5, `${path}: ${bytes.length} bytes`);
    assert.equal(gltf.meshes.length, 1);
    assert.equal(gltf.materials.length, 1);
    assert.ok(Math.abs(gltf.accessors[0].min[1]) < 1e-3, path);
  }
  assert.equal(readdirSync(new URL('client/public/models/tripo-vessels/', root)).filter(f => f.endsWith('.glb')).length, TRIPO_VESSELS.length);
});

test('each vessel is as wide as the game takes it to be, and floats', () => {
  for (const vessel of TRIPO_VESSELS) {
    const { min, max } = readModel(`client/public/models/tripo-vessels/${vessel.id}.glb`).gltf.accessors[0];
    assert.ok(Math.abs(max[0] - min[0] - 1) < 1e-2);
    assert.ok(Math.abs((max[2] - min[2]) * vessel.length - vessel.beam) < 0.02, `${vessel.id}: ${(max[2] - min[2]) * vessel.length}`);
    assert.ok(vessel.draft < (max[1] - min[1]) / 2, vessel.id);
  }
});

test('the packs list their boats, with their files', () => {
  for (const [pack, ids] of Object.entries(PACK_BOATS)) {
    const culture = JSON.parse(readFileSync(new URL(`dlc/${pack}/pack.json`, root), 'utf8')).cultures[0];
    assert.equal(culture.rules.boats, true, pack);
    for (const id of ids) {
      const boat = culture.boats.find((b: { id: string }) => b.id === id);
      assert.ok(boat && existsSync(new URL(`dlc/${pack}/${boat.file}`, root)), `${pack}: ${id}`);
      assert.ok(boat.length > 0 && boat.draft >= 0 && boat.draft <= 0.5);
    }
  }
});

test('blades are cut free of every turbine, and no tower goes with them', async () => {
  await MeshoptDecoder.ready;
  for (const turbine of WIND_TURBINES) {
    const { gltf, binary } = readModel(`client/public/models/tripo-turbines/${turbine.id}.glb`);
    const read = (index: number) => {
      const view = gltf.bufferViews[gltf.accessors[index].bufferView].extensions.EXT_meshopt_compression;
      const out = new Uint8Array(view.count * view.byteStride);
      MeshoptDecoder.decodeGltfBuffer(out, view.count, view.byteStride, binary.subarray(view.byteOffset, view.byteOffset + view.byteLength), view.mode, view.filter);
      return out.buffer;
    };
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(read(0)), 3))
      .setIndex(new THREE.BufferAttribute(new Uint32Array(read(3)), 1));
    const { tower, rotor } = splitTurbine(geometry, turbine);
    assert.equal(tower.index!.count + rotor.index!.count, geometry.index!.count);
    rotor.computeBoundingBox(); tower.computeBoundingBox();
    const size = rotor.boundingBox!.getSize(new THREE.Vector3()), span = turbine.radius * turbine.height;
    assert.ok(size.z < span * 0.65, `${turbine.id} turns in a plane: ${size.z}`);
    const reach = (at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
      const sectors = [0, 0, 0];
      for (let i = 0; i < at.count; i++) {
        const angle = Math.atan2(at.getY(i), at.getX(i)) * 180 / Math.PI;
        turbine.blades.forEach((blade, b) => { if (Math.abs(((angle - blade + 540) % 360) - 180) < 30) sectors[b] = Math.max(sectors[b], Math.hypot(at.getX(i), at.getY(i))); });
      }
      return sectors;
    };
    for (const blade of reach(rotor.getAttribute('position'))) assert.ok(blade > span * 0.9 && blade < span * 1.1, `${turbine.id} has whole blades: ${blade} of ${span}`);
    assert.ok(tower.boundingBox!.max.y < (turbine.hub[1] + 0.14) * turbine.height, `${turbine.id} leaves no blade on the tower: ${tower.boundingBox!.max.y}`);
    assert.ok(Math.abs(tower.boundingBox!.min.y) < 0.01);
  }
  assert.equal(windTurbineForLevel(0).id, 'striped-turbine');
  assert.equal(windTurbineForLevel(3).id, 'slim-turbine');
});

function coast() {
  const room = new CityRoom('c-ships', 'Port Zen', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 100e9;
  for (let x = 0; x < 22; x++) for (let z = 0; z < 64; z++) room.state.grid[x][z].terrain = 'water';
  assert.equal(room.placeBuilding('p1', { x: 21, z: 24 }, BuildingType.WATERFRONT_FERRY).success, true);
  assert.equal(room.placeBuilding('p1', { x: 21, z: 32 }, BuildingType.WATERFRONT_MARINA).success, true);
  return room;
}
function launch(id: string) {
  const room = coast(), manager = new BoatManager(new THREE.Scene()) as any, vessel = tripoVessel(id)!;
  manager.setMaxBoats(1);
  manager.syncNetwork(room.state);
  const path = { xs: [8, 9], zs: [40, 40], ss: [0, 1], length: 1 };
  const boat = manager.instantiateBoat(vessel.kind, path, null, vessel);
  manager.boats.push(boat);
  return { room, manager, boat };
}

test('a passing ferry never takes the car ferry’s berth, even with the player aboard', () => {
  const { room, manager, boat } = launch('island-ferry');
  assert.equal(boat.spec.length, tripoVessel('island-ferry')!.length);
  manager.setRiding(boat);
  for (let i = 0; i < 3000; i++) {
    manager.update(0.05, room.state);
    assert.equal(boat.targetBerth, null);
  }
  assert.ok(manager.boats.includes(boat), 'a ridden ship sails on');
});

test('ghost ships are gone by morning, but not from under the player', () => {
  for (const ridden of [false, true]) {
    const { room, manager, boat } = launch('flying-dutchman');
    manager.setNight(true);
    for (let i = 0; i < 20; i++) manager.update(0.05, room.state);
    assert.ok(boat.leaving < 0);
    if (ridden) manager.setRiding(boat);
    manager.setNight(false);
    for (let i = 0; i < 20; i++) manager.update(0.05, room.state);
    assert.equal(manager.boats.includes(boat), ridden);
  }
});

test('a pack boat needs a sensible length and draught', () => {
  const culture = JSON.parse(readFileSync(new URL('dlc/viking-norse/pack.json', root), 'utf8')).cultures[0];
  const errors = (more: object) => validateCultureConfig({ ...culture, boats: [{ id: 'x', file: 'models/x.glb', ...more }] });
  assert.ok(JSON.stringify(errors({ length: 0 })).includes('invalid length'));
  assert.ok(JSON.stringify(errors({ draft: 0.8 })).includes('invalid draft'));
  assert.ok(!JSON.stringify(errors({ length: 1, draft: 0.1 })).includes('invalid'));
});
