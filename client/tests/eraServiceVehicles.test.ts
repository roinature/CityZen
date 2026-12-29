import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  SERVICE_VEHICLE_ROLES,
  eraAllowsElectricSirens,
  isPreIndustrialCulture,
  resolveEraServiceVehicle,
  type CultureConfig,
  type ServiceVehicleRole,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

// Contact shadows draw onto a canvas; a stub is enough off-screen.
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 64 }),
      beginPath() {}, moveTo() {}, bezierCurveTo() {}, closePath() {}, clip() {},
      fillStyle: '',
    }),
  }),
};

const { registerCulture, setActiveCulture, unregisterCulture } = await import('../src/cart/cultureRegistry.ts');
const { registerDLCVehicleModel, unregisterDLCVehicleModel } = await import('../src/world/DLCVehicleModels.ts');
const { createServiceVehicleMesh, resolveServiceVehicleForTown } = await import('../src/world/ServiceVehicles.ts');

const PACKS = [
  'abyssal-reef', 'age-of-pyramids', 'ancient-greece', 'art-deco-1920s', 'cyberpunk-2099', 'edo-japan',
  'medieval-europe', 'polynesian-island', 'roman-times', 'viking-norse', 'wild-west', 'ww2-times',
];
const PRE_INDUSTRIAL = ['age-of-pyramids', 'ancient-greece', 'edo-japan', 'medieval-europe', 'polynesian-island', 'imperial-rome', 'viking-norse', 'wild-west'];

interface Loaded { folder: string; culture: CultureConfig }

async function loadPacks(): Promise<Loaded[]> {
  const out: Loaded[] = [];
  for (const folder of PACKS) {
    const pack = JSON.parse(await readFile(new URL(`../../dlc/${folder}/pack.json`, import.meta.url), 'utf8'));
    for (const culture of pack.cultures as CultureConfig[]) out.push({ folder, culture });
  }
  return out;
}

function registerPackVehicles(culture: CultureConfig): string[] {
  const ids: string[] = [];
  for (const v of culture.vehicles ?? []) {
    const id = `${culture.id}:${v.id}`;
    registerDLCVehicleModel(id, `/dlc/${culture.id}/${v.file}`, {
      lengthMeters: v.lengthMeters, speedFactor: v.speedFactor, serviceRole: v.serviceRole, cultureId: culture.id, hasLights: v.hasLights,
    });
    ids.push(id);
  }
  return ids;
}

describe('era service vehicles', () => {
  it('every DLC pack gives every service role its own era vehicle', async () => {
    for (const { folder, culture } of await loadPacks()) {
      for (const role of SERVICE_VEHICLE_ROLES) {
        const match = (culture.vehicles ?? []).find(v => v.serviceRole === role);
        // Bus and taxi stations are disabled in some eras; those roles only need covering where they can spawn.
        const disabled = new Set(culture.disabledBuildings ?? []);
        if (!match && role === 'bus' && disabled.has('trans_bus_depot') && disabled.has('trans_train_station')) continue;
        if (!match && role === 'taxi' && disabled.has('trans_taxi_station')) continue;
        assert.ok(match, `${folder} (${culture.id}) has no ${role} service vehicle`);
        const glb = await readFile(new URL(`../../dlc/${folder}/${match!.file}`, import.meta.url));
        assert.equal(glb.subarray(0, 4).toString('ascii'), 'glTF', `${match!.file} is a GLB`);
      }
    }
  });

  it('every pre-industrial era resolves every service role to a non-modern vehicle', async () => {
    const packs = await loadPacks();
    const ids = packs.flatMap(({ culture }) => registerPackVehicles(culture));
    try {
      for (const { culture } of packs) {
        registerCulture(culture);
        const pre = PRE_INDUSTRIAL.includes(culture.id);
        assert.equal(isPreIndustrialCulture(culture), pre, `${culture.id} pre-industrial classification`);
        setActiveCulture(culture.id);
        for (const role of SERVICE_VEHICLE_ROLES) {
          const choice = resolveServiceVehicleForTown(role, culture.id);
          assert.equal(choice.source, 'pack', `${culture.id} ${role} uses its pack vehicle`);
          if (choice.source === 'pack') assert.ok(choice.spec.id.startsWith(`${culture.id}:`), `${choice.spec.id} belongs to ${culture.id}`);
          const { group } = createServiceVehicleMesh(role);
          assert.equal(group.userData.eraServiceSource, 'pack', `${culture.id} ${role} mesh is the era vehicle`);
          assert.ok(String(group.userData.eraServiceVehicleId).startsWith(`${culture.id}:`));
          if (pre) {
            assert.ok((group.userData.serviceSpeedFactor as number) < 0.85, `${culture.id} ${role} keeps an era pace`);
            assert.equal(eraAllowsElectricSirens(culture), false);
          }
          group.userData.disposeVehicle?.();
        }
      }
    } finally {
      setActiveCulture('modern');
      for (const { culture } of packs) unregisterCulture(culture.id);
      ids.forEach(unregisterDLCVehicleModel);
    }
  });

  it('the modern city still gets modern service vehicles', () => {
    setActiveCulture('modern');
    for (const role of SERVICE_VEHICLE_ROLES) {
      const { group } = createServiceVehicleMesh(role);
      assert.equal(group.userData.eraServiceSource, 'modern');
      assert.equal(group.userData.serviceSpeedFactor, 1);
      group.userData.disposeVehicle?.();
    }
    assert.equal(eraAllowsElectricSirens(null), true);
  });

  it('a pre-industrial era without a model for a role gets an era stand-in, never a modern vehicle', () => {
    const culture: CultureConfig = {
      id: 'test-bronze-age', name: 'Test Bronze Age', startYear: -1500, rules: { requiresPower: false },
      vehicles: [{ id: 'guard-cart', file: 'models/guard-cart.glb', serviceRole: 'police', speedFactor: 0.6 }],
    };
    registerCulture(culture);
    const ids = registerPackVehicles(culture);
    try {
      setActiveCulture(culture.id);
      assert.equal(resolveServiceVehicleForTown('police', culture.id).source, 'pack');
      for (const role of ['fire', 'ambulance', 'garbage', 'bus', 'taxi'] as ServiceVehicleRole[]) {
        const choice = resolveServiceVehicleForTown(role, culture.id);
        assert.equal(choice.source, 'fallback', `${role} falls back`);
        if (choice.source === 'fallback') assert.equal(choice.fallback, 'handcart');
        const { group } = createServiceVehicleMesh(role);
        assert.equal(group.userData.eraServiceSource, 'fallback');
        assert.match(group.name, /^era-service-handcart-/);
        assert.ok((group.userData.serviceSpeedFactor as number) <= 0.6);
        let meshes = 0;
        group.traverse(o => { if (o instanceof THREE.Mesh) meshes++; });
        assert.ok(meshes > 3, 'stand-in has geometry');
        group.userData.disposeVehicle?.();
      }
    } finally {
      setActiveCulture('modern');
      unregisterCulture(culture.id);
      ids.forEach(unregisterDLCVehicleModel);
    }
  });

  it('mixed-era worlds pick service vehicles per town culture', async () => {
    const packs = await loadPacks();
    const egypt = packs.find(p => p.culture.id === 'age-of-pyramids')!.culture;
    const edo = packs.find(p => p.culture.id === 'edo-japan')!.culture;
    const deco = packs.find(p => p.culture.id === 'art-deco-1920s')!.culture;
    for (const c of [egypt, edo, deco]) registerCulture(c);
    const ids = [egypt, edo, deco].flatMap(registerPackVehicles);
    try {
      // The town on screen is modern, but each town resolves from its own saved culture.
      setActiveCulture('modern');
      const pick = (kind: ServiceVehicleRole, town: string | undefined) => {
        const choice = resolveServiceVehicleForTown(kind, town);
        return choice.source === 'pack' ? choice.spec.id : choice.source;
      };
      assert.equal(pick('ambulance', 'age-of-pyramids'), 'age-of-pyramids:imhotep-litter');
      assert.equal(pick('garbage', 'age-of-pyramids'), 'age-of-pyramids:reed-basket-cart');
      assert.equal(pick('ambulance', 'edo-japan'), 'edo-japan:kusushi-medical-kago');
      assert.equal(pick('fire', 'edo-japan'), 'edo-japan:hikeshi-pump-cart');
      assert.equal(pick('ambulance', 'art-deco-1920s'), 'art-deco-1920s:deco-ambulance');
      assert.equal(pick('ambulance', undefined), 'modern');
      assert.equal(pick('ambulance', 'modern'), 'modern');
      // Viewing the Egyptian town makes its culture active, so spawned fleets use Egyptian vehicles.
      setActiveCulture('age-of-pyramids');
      const { group } = createServiceVehicleMesh('ambulance');
      assert.equal(group.userData.eraServiceVehicleId, 'age-of-pyramids:imhotep-litter');
      group.userData.disposeVehicle?.();
    } finally {
      setActiveCulture('modern');
      for (const c of [egypt, edo, deco]) unregisterCulture(c.id);
      ids.forEach(unregisterDLCVehicleModel);
    }
  });

  it('shared resolver: motor eras never borrow pre-industrial stand-ins and unscoped specs stay out of old eras', () => {
    const old = { id: 'old-era', startYear: 800, rules: { requiresPower: false } };
    const specs = [{ id: 'loose:ambulance', serviceRole: 'ambulance' }];
    const choice = resolveEraServiceVehicle('ambulance', old, specs);
    assert.equal(choice.source, 'fallback');
    const motor = resolveEraServiceVehicle('ambulance', { id: 'future', startYear: 2099, rules: { requiresPower: true } }, specs);
    assert.equal(motor.source, 'pack');
  });
});
