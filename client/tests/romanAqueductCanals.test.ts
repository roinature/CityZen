import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, type CityState, type HeightField, type UtilityGridReport } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { createSideCanalTile } = await import('../src/world/Aqueduct.ts');
const { UtilityOverlay } = await import('../src/world/UtilityOverlay.ts');
const { withGround } = await import('../src/world/ground.ts');

test('createSideCanalTile builds a low ground-level channel preview', () => {
  const tile = createSideCanalTile(['E', 'W']);
  const box = new THREE.Box3().setFromObject(tile);
  const size = box.getSize(new THREE.Vector3());
  assert.ok(box.min.y >= -1e-6);
  assert.ok(size.y > 0.15 && size.y < 0.30, `Expected low canal height ~0.22, got ${size.y}`);
});

test('Main Aqueduct bordering a Side Canal renders a castellum step-down spout instead of a high arch', () => {
  const overlay = new UtilityOverlay();
  const state = {
    eraRules: { aqueducts: true },
    buildings: [
      { id: 'aq1', type: BuildingType.UTILITY_WATER_PIPE, position: { x: 2, z: 2 }, placedBy: 'p', placedAt: 0 },
      { id: 'aq2', type: BuildingType.UTILITY_WATER_PIPE, position: { x: 3, z: 2 }, placedBy: 'p', placedAt: 0 },
      { id: 'c1', type: BuildingType.UTILITY_WATER_CANAL, position: { x: 3, z: 3 }, placedBy: 'p', placedAt: 0 },
      { id: 'c2', type: BuildingType.UTILITY_WATER_CANAL, position: { x: 3, z: 4 }, placedBy: 'p', placedAt: 0 },
    ],
  } as unknown as CityState;
  const report = {
    gridSize: 10,
    waterPipeState: new Map([['aq1', 'pressurized'], ['aq2', 'pressurized'], ['c1', 'pressurized'], ['c2', 'pressurized']]),
  } as unknown as UtilityGridReport;
  const flat = { scale: 1, heightAt: () => 0 } as unknown as HeightField;

  withGround(flat, () => (overlay as unknown as { rebuildAqueducts(s: CityState, r: UtilityGridReport): void }).rebuildAqueducts(state, report));

  // Only 2 high arch arms (aq1->aq2 and aq2->aq1), NOT a high arch toward c1!
  const highArms = overlay.aqueductsGroup.getObjectByName('aqueduct-arm_stone') as THREE.InstancedMesh;
  assert.equal(highArms.count, 2);

  // 1 castellum step-down spout on aq2 facing south toward c1
  const castellum = overlay.aqueductsGroup.getObjectByName('aqueduct-arm_castellum_box') as THREE.InstancedMesh;
  const chuteWater = overlay.aqueductsGroup.getObjectByName('aqueduct-arm_chute_water') as THREE.InstancedMesh;
  assert.ok(castellum && chuteWater);
  assert.equal(castellum.count, 1);
  assert.equal(chuteWater.count, 1);

  // 2 Side Canal basins (c1, c2) and 3 low canal arms (c1->aq2, c1->c2, c2->c1)
  const canalBeds = overlay.aqueductsGroup.getObjectByName('aqueduct-pier_canal_bed') as THREE.InstancedMesh;
  const canalArms = overlay.aqueductsGroup.getObjectByName('aqueduct-arm_canal_water') as THREE.InstancedMesh;
  assert.ok(canalBeds && canalArms);
  assert.equal(canalBeds.count, 2);
  assert.equal(canalArms.count, 3);
});
