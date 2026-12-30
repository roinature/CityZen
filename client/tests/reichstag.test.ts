import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BUILDING_DEFS, BuildingType, getEffectiveSize, INFRA_TOUR_TYPES, isBuildingAllowedInCulture, isBuildingAllowedInEra,
} from '@cityzen/shared';
import { REICHSTAG_METRES_TO_CELLS } from '../src/world/Reichstag.ts';

const TYPE = BuildingType.TOUR_REICHSTAG;
const file = (path: string) => new URL(`../public/${path}`, import.meta.url);

/** The size of the model in metres, from the bounds glTF keeps for every mesh. */
function modelSize(): [number, number, number] {
  const glb = readFileSync(file('models/reichstag/reichstag.glb'));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  // The game loads it with a plain GLTFLoader.
  assert.equal(json.extensionsRequired, undefined);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of json.meshes) for (const primitive of mesh.primitives) {
    const bounds = json.accessors[primitive.attributes.POSITION];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], bounds.min[i]);
      max[i] = Math.max(max[i], bounds.max[i]);
    }
  }
  assert.ok(Math.abs(min[1]) < 0.1, 'stands on the ground');
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

test('the Reichstag is a tourism building whose model fits its lot, turned or not', () => {
  assert.ok((INFRA_TOUR_TYPES as readonly BuildingType[]).includes(TYPE));
  const { w, d } = BUILDING_DEFS[TYPE].size;
  const [width, , depth] = modelSize();
  assert.ok(width * REICHSTAG_METRES_TO_CELLS <= w, 'width');
  assert.ok(depth * REICHSTAG_METRES_TO_CELLS <= d, 'depth');
  assert.deepEqual(getEffectiveSize(TYPE, 'NS'), { w: d, d: w });
});

test('only modern towns can build the Reichstag', () => {
  assert.equal(isBuildingAllowedInEra(TYPE), true);
  assert.equal(isBuildingAllowedInEra(TYPE, {}), true);
  assert.equal(isBuildingAllowedInEra(TYPE, { cultureId: 'modern' }), true);
  assert.equal(isBuildingAllowedInEra(TYPE, { cultureId: 'cityzen-culture-imperial-rome:imperial-rome' }), false);
  assert.equal(isBuildingAllowedInCulture(TYPE, null), true);
  assert.equal(isBuildingAllowedInCulture(TYPE, { id: 'modern' }), true);
  assert.equal(isBuildingAllowedInCulture(TYPE, { id: 'imperial-rome' }), false);
});

test('the Reichstag ships its icons and its photo credits', () => {
  for (const path of ['toolbar/modern/reichstag.webp', 'textures/buildings/reichstag_facade.webp']) assert.ok(existsSync(file(path)), path);
  assert.match(readFileSync(file('models/reichstag/ATTRIBUTION.txt'), 'utf8'), /Norbert Nagel, CC BY-SA/);
});
