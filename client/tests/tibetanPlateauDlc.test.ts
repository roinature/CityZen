import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  BUILD_COST, BuildingType, CityRoom, EARTH_SITES, applyCultureToCity, isBuildingAllowedInEra, validateCultureConfig,
  type CultureConfig,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
const { validateDLCPack } = await import('../src/cart/dlcManager.ts');
const { readCartFile } = await import('../src/cart/cartFile.ts');
const { assembleVehicle, prepareVehicleJoints, vehicleJointOf, walkFramesOf } = await import('../src/world/DLCVehicleJoints.ts');
const { advanceVehicleWheels } = await import('../src/world/VehicleWheels.ts');
type Part = import('../src/world/DLCVehicleJoints.ts').VehiclePart;

const DIR = fileURLToPath(new URL('../../dlc/tibetan-plateau/', import.meta.url));
const PACK = JSON.parse(readFileSync(path.join(DIR, 'pack.json'), 'utf8'));
const TIBET: CultureConfig = PACK.cultures[0];
const TYPES = Object.values(BuildingType);
const files = ['models', 'icons'].flatMap(folder => readdirSync(path.join(DIR, folder)).map(file => `${folder}/${file}`));

async function load(file: string): Promise<THREE.Group> {
  const bytes = readFileSync(path.join(DIR, file));
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, '');
  scene.updateMatrixWorld(true);
  return scene;
}

describe('Tibetan Plateau (1645) DLC pack', () => {
  it('is a valid pack and uses every file it ships', () => {
    assert.deepEqual(validateCultureConfig(TIBET, new Set<string>(TYPES), files), []);
    assert.deepEqual(validateDLCPack(PACK, ['pack.json', ...files]), []);
    const text = JSON.stringify(PACK);
    for (const file of files) assert.ok(text.includes(`"${file}"`), `${file} is not used`);
  });

  it('brings the alpine climate to any site', () => {
    for (const site of EARTH_SITES.filter(s => ['lhasa-valley', 'halifax-harbour'].includes(s.id) || s === EARTH_SITES[0])) {
      const room = new CityRoom(site.id, 'Lhasa', 'owner', 'Mayor');
      applyCultureToCity(room.state, TIBET);
      const climate = room.state.climate;
      assert.equal(typeof climate === 'string' ? climate : climate?.preset, 'alpine', site.id);
    }
  });

  it('gives every civic building it allows a model, a label and an icon, inside a toolbar group', () => {
    const room = new CityRoom('t', 'Lhasa', 'owner', 'Mayor');
    applyCultureToCity(room.state, TIBET);
    const plain = /^(road_|rail_|utility_|stunt_|zone_|city_wall$)/;
    const modelled = new Set(TIBET.buildings!.map(b => b.buildingType));
    const grouped = new Set(TIBET.toolbar!.services!.flatMap(s => s.types));
    for (const type of TYPES.filter(t => !plain.test(t) && isBuildingAllowedInEra(t, room.state))) {
      if (type === BuildingType.WATER_PUMP_STATION) assert.ok(TIBET.waterworksModels?.pump);
      else if (type === BuildingType.WATER_TOWER) assert.ok(TIBET.waterworksModels?.tower);
      else assert.ok(modelled.has(type), `${type} has no model`);
      const override = TIBET.buildingOverrides?.[type];
      assert.ok(override?.label && override.description && override.icon, `${type} has no label or icon`);
      if (type !== BuildingType.PARK && !/^(waterfront_|trans_harbor)/.test(type)) assert.ok(grouped.has(type), `${type} is in no toolbar group`);
    }
  });

  it('has traffic without wheels, whose animals and people walk', async () => {
    for (const vehicle of TIBET.vehicles!) {
      const scene = await load(vehicle.file);
      const size = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());
      assert.ok(Math.abs(size.x - vehicle.lengthMeters!) < 0.15, `${vehicle.id} is ${size.x.toFixed(2)} m long, not ${vehicle.lengthMeters}`);
      const parts: Part[] = [], origins = new Map<string, THREE.Vector3>();
      scene.traverse(node => {
        assert.doesNotMatch(node.name, /^axle-/);
        if (!(node instanceof THREE.Mesh)) return;
        const joint = vehicleJointOf(node);
        if (joint) origins.set(joint.name, joint.getWorldPosition(new THREE.Vector3()));
        parts.push({ geometry: node.geometry.clone().applyMatrix4(node.matrixWorld), material: node.material as THREE.Material, joint: joint?.name, walk: walkFramesOf(node) });
      });
      const root = new THREE.Group();
      assembleVehicle(root, parts, prepareVehicleJoints(parts, origins), 1);
      const walkers: THREE.Mesh[] = [];
      root.traverse(node => { if (node instanceof THREE.Mesh && node.morphTargetInfluences?.length) walkers.push(node); });
      assert.ok(walkers.length >= 2, `${vehicle.id} has no walking legs`);
      for (let i = 0; i < 60; i++) advanceVehicleWheels(root, 0.03, 0.2, 1 / 60);
      for (const walker of walkers) assert.ok(Math.abs(walker.morphTargetInfluences!.reduce((a, b) => a + b, 0) - 1) < 0.05, `${vehicle.id} is not in stride`);
      root.traverse(node => assert.ok(Number.isFinite(node.rotation.y) && Number.isFinite(node.position.x), `${vehicle.id} lost its place`));
      // Every pose keeps the feet near the ground.
      for (const { geometry } of walkers) for (const pose of geometry.morphAttributes.position) {
        for (let i = 0; i < pose.count; i++) {
          const y = geometry.attributes.position.getY(i) + (geometry.morphTargetsRelative ? pose.getY(i) : pose.getY(i) - geometry.attributes.position.getY(i));
          assert.ok(y > -0.06, `${vehicle.id} steps ${y.toFixed(2)} m into the ground`);
        }
      }
    }
  });

  it('links its story together, with a scenario that can be paid for', () => {
    const facts = new Set(TIBET.facts!.map(f => f.id)), missions = new Map(TIBET.missions!.map(m => [m.id, m])), events = TIBET.storyEvents!;
    for (const fact of TIBET.facts!) {
      assert.match(fact.sourceUrl ?? '', /^https:\/\//);
      for (const id of fact.relatedMissionIds ?? []) assert.ok(missions.get(id)?.factIds?.includes(fact.id), `${fact.id} and ${id} disagree`);
    }
    for (const id of [...TIBET.missions!, ...events].flatMap(e => e.factIds ?? [])) assert.ok(facts.has(id), id);
    for (const event of events) for (const choice of event.choices ?? []) {
      assert.ok(events.some(e => e.trigger.kind === 'choice_made' && e.trigger.choiceId === choice.id), `${choice.id} has no consequence`);
    }
    const [scenario] = TIBET.scenarios!;
    assert.ok(EARTH_SITES.some(s => s.id === scenario.siteId));
    let money = scenario.startingMoney! - 250_000;
    for (const id of scenario.missionIds) {
      const mission = missions.get(id)!;
      for (const o of mission.objectives) {
        assert.ok(o.kind === 'build' || o.kind === 'zone_count');
        const type = (o.kind === 'build' ? o.buildingType : `zone_${o.zone}`) as BuildingType;
        assert.ok(!TIBET.disabledBuildings!.includes(type), type);
        money -= BUILD_COST[type] * (o.count ?? 1);
      }
      assert.ok(money > 5e6, `${id}: the treasury runs out`);
      money += mission.reward?.money ?? 0;
    }
  });

  it('ships a cart that matches the pack', async () => {
    const cart = path.join(DIR, 'cityzen-culture-tibetan-plateau.cart.png');
    assert.ok(existsSync(cart));
    const packed = await readCartFile(new Uint8Array(readFileSync(cart)), 'pack.json', 1 << 20);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(packed!)).cultures[0].buildings, TIBET.buildings);
    for (const file of files) {
      const inCart = await readCartFile(new Uint8Array(readFileSync(cart)), file, 1 << 23);
      assert.ok(inCart && Buffer.compare(Buffer.from(inCart), readFileSync(path.join(DIR, file))) === 0, `${file} is out of date in the cart`);
    }
  });
});
