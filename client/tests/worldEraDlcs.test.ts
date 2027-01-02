import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  BUILDING_DEFS, BuildingType, CityRoom, EARTH_SITES, applyCultureToCity, isBuildingAllowedInEra, validateCultureConfig,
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

const TYPES = Object.values(BuildingType);
/** The packs built by scripts/build-world-dlcs.mjs, with the countries each is founded in. Ming China keeps to one site: the game files Lhasa under China too. */
const PACKS: Record<string, string[]> = {
  'ming-china': ['China'],
  'ancient-india': ['India'],
  'maya-aztec-inca': ['Mexico', 'Peru'],
  'imperial-ethiopia': ['Ethiopia'],
};

for (const [id, countries] of Object.entries(PACKS)) {
  const DIR = fileURLToPath(new URL(`../../dlc/${id}/`, import.meta.url));
  const PACK = JSON.parse(readFileSync(path.join(DIR, 'pack.json'), 'utf8'));
  const CULTURE: CultureConfig = PACK.cultures[0];
  const files = ['models', 'icons', 'parts'].filter(folder => existsSync(path.join(DIR, folder))).flatMap(folder => readdirSync(path.join(DIR, folder)).map(file => `${folder}/${file}`));
  const load = async (file: string): Promise<THREE.Group> => {
    const bytes = readFileSync(path.join(DIR, file));
    const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, '');
    scene.updateMatrixWorld(true);
    return scene;
  };

  describe(`${CULTURE.name} DLC pack`, () => {
    it('is a valid pack and uses every file it ships', () => {
      assert.deepEqual(validateCultureConfig(CULTURE, new Set<string>(TYPES), files), []);
      assert.deepEqual(validateDLCPack(PACK, ['pack.json', ...files]), []);
      const text = JSON.stringify(PACK);
      for (const file of files) assert.ok(text.includes(`"${file}"`), `${file} is not used`);
    });

    it('is founded in its own countries, and each scenario starts there', () => {
      if (id === 'ming-china') assert.deepEqual(CULTURE.allowedLocations?.siteIds, ['yangtze-delta']);
      else assert.deepEqual(CULTURE.allowedLocations?.countries, countries);
      for (const scenario of CULTURE.scenarios!) {
        const site = EARTH_SITES.find(s => s.id === scenario.siteId);
        assert.ok(site && countries.includes(site.country), `${scenario.id} starts outside its lands`);
      }
      for (const country of countries) assert.ok(CULTURE.scenarios!.some(s => EARTH_SITES.find(site => site.id === s.siteId)?.country === country), `${country} has no scenario`);
    });

    it('gives every civic building it allows a model, a label and an icon, inside a toolbar group', () => {
      const room = new CityRoom('t', CULTURE.name, 'owner', 'Mayor');
      applyCultureToCity(room.state, CULTURE);
      const plain = /^(road_|rail_|utility_|stunt_|zone_|city_wall$)/;
      const modelled = new Set(CULTURE.buildings!.map(b => b.buildingType));
      const grouped = new Set(CULTURE.toolbar!.services!.flatMap(s => s.types));
      for (const type of TYPES.filter(t => !plain.test(t) && isBuildingAllowedInEra(t, room.state))) {
        if (type === BuildingType.WATER_PUMP_STATION) assert.ok(CULTURE.waterworksModels?.pump);
        else if (type === BuildingType.WATER_TOWER) assert.ok(CULTURE.waterworksModels?.tower);
        else assert.ok(modelled.has(type), `${type} has no model`);
        const override = CULTURE.buildingOverrides?.[type];
        assert.ok(override?.label && override.description && override.icon, `${type} has no label or icon`);
        if (type !== BuildingType.PARK && !/^(waterfront_|trans_harbor)/.test(type)) assert.ok(grouped.has(type), `${type} is in no toolbar group`);
      }
    });

    it('has traffic of the right length, whose wheels turn and whose animals and people walk', async () => {
      for (const vehicle of CULTURE.vehicles!) {
        const scene = await load(vehicle.file);
        const size = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());
        assert.ok(Math.abs(size.x - vehicle.lengthMeters!) < 0.15, `${vehicle.id} is ${size.x.toFixed(2)} m long, not ${vehicle.lengthMeters}`);
        const parts: Part[] = [], origins = new Map<string, THREE.Vector3>();
        scene.traverse(node => {
          if (id === 'maya-aztec-inca') assert.doesNotMatch(node.name, /^axle-/);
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

    it('links its story together, with scenarios that can be paid for', () => {
      const facts = new Set(CULTURE.facts!.map(f => f.id)), missions = new Map(CULTURE.missions!.map(m => [m.id, m])), events = CULTURE.storyEvents!;
      for (const fact of CULTURE.facts!) {
        assert.match(fact.sourceUrl ?? '', /^https:\/\//);
        for (const mission of fact.relatedMissionIds ?? []) assert.ok(missions.get(mission)?.factIds?.includes(fact.id), `${fact.id} and ${mission} disagree`);
      }
      for (const fact of [...CULTURE.missions!, ...events, ...CULTURE.scenarios!].flatMap(e => e.factIds ?? [])) assert.ok(facts.has(fact), fact);
      for (const event of events) for (const choice of event.choices ?? []) {
        assert.ok(events.some(e => e.trigger.kind === 'choice_made' && e.trigger.choiceId === choice.id), `${choice.id} has no consequence`);
      }
      const played = new Set<string>();
      for (const scenario of CULTURE.scenarios!) {
        let money = scenario.startingMoney! - 400_000;
        for (const missionId of scenario.missionIds) {
          played.add(missionId);
          const mission = missions.get(missionId)!;
          for (const o of mission.objectives) {
            assert.ok(o.kind === 'build' || o.kind === 'zone_count');
            const type = (o.kind === 'build' ? o.buildingType : `zone_${o.zone}`) as BuildingType;
            assert.ok(!CULTURE.disabledBuildings!.includes(type), type);
            money -= BUILDING_DEFS[type].cost * (o.count ?? 1);
          }
          assert.ok(money > 5e6, `${missionId}: the treasury runs out`);
          money += mission.reward?.money ?? 0;
        }
        for (const eventId of scenario.eventIds ?? []) assert.ok(events.some(e => e.id === eventId), eventId);
      }
      for (const missionId of missions.keys()) assert.ok(played.has(missionId), `${missionId} is in no scenario`);
    });

    it('ships a cart that matches the pack', async () => {
      const cart = path.join(DIR, `cityzen-culture-${id}.cart.png`);
      assert.ok(existsSync(cart));
      const packed = await readCartFile(new Uint8Array(readFileSync(cart)), 'pack.json', 1 << 20);
      assert.deepEqual(JSON.parse(new TextDecoder().decode(packed!)).cultures[0].buildings, CULTURE.buildings);
      for (const file of files) {
        const inCart = await readCartFile(new Uint8Array(readFileSync(cart)), file, 1 << 23);
        assert.ok(inCart && Buffer.compare(Buffer.from(inCart), readFileSync(path.join(DIR, file))) === 0, `${file} is out of date in the cart`);
      }
    });
  });
}
