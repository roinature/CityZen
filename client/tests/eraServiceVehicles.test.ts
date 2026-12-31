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
  eraConstructionLook,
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
const { createServiceVehicleMesh, createConstructionVehicleMesh, resolveServiceVehicleForTown } = await import('../src/world/ServiceVehicles.ts');

const PACKS = [
  'abyssal-reef', 'age-of-pyramids', 'ancient-greece', 'art-deco-1920s', 'cyberpunk-2099', 'edo-japan',
  'medieval-europe', 'polynesian-island', 'roman-times', 'tibetan-plateau', 'viking-norse', 'wild-west', 'ww2-times',
  'ming-china', 'ancient-india', 'maya-aztec-inca', 'imperial-ethiopia',
];
const PRE_INDUSTRIAL = ['age-of-pyramids', 'ancient-greece', 'edo-japan', 'medieval-europe', 'polynesian-island', 'imperial-rome', 'tibetan-plateau', 'viking-norse', 'wild-west',
  'ming-china', 'ancient-india', 'maya-aztec-inca', 'imperial-ethiopia',
];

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

const CONSTRUCTION_IDS: Record<string, string> = {
  'age-of-pyramids': 'stone-block-sledge',
  'ancient-greece': 'marble-ox-wagon',
  'imperial-rome': 'plaustrum-stone-cart',
  'medieval-europe': 'masons-timber-wagon',
  'viking-norse': 'timber-haul-sledge',
  'edo-japan': 'daiku-timber-cart',
  'tibetan-plateau': 'timber-yaks',
  'ming-china': 'timber-cart',
  'ancient-india': 'stone-cart',
  'maya-aztec-inca': 'stone-haulers',
  'imperial-ethiopia': 'timber-oxen',
  'polynesian-island': 'thatch-log-handcart',
  'wild-west': 'lumber-wagon',
  'art-deco-1920s': 'deco-flatbed-truck',
  'ww2-times': 'ww2-utility-lorry',
  'cyberpunk-2099': 'construction-mech-hauler',
  'abyssal-reef': 'reef-construction-sub',
};

describe('era construction crews', () => {
  it('every era sends its own construction vehicle, and the modern city keeps its pickup', async () => {
    const packs = await loadPacks();
    const ids = packs.flatMap(({ culture }) => registerPackVehicles(culture));
    for (const { culture } of packs) registerCulture(culture);
    try {
      for (const { culture } of packs) {
        setActiveCulture(culture.id);
        const mesh = createConstructionVehicleMesh();
        assert.equal(mesh.userData.eraServiceSource, 'pack', `${culture.id} construction vehicle comes from its pack`);
        assert.equal(mesh.userData.eraServiceVehicleId, `${culture.id}:${CONSTRUCTION_IDS[culture.id]}`);
        assert.notEqual(mesh.userData.vehicleModel, 'pickup', `${culture.id} does not use the contractor pickup`);
        if (PRE_INDUSTRIAL.includes(culture.id)) {
          assert.ok((mesh.userData.serviceSpeedFactor as number) < 0.7, `${culture.id} construction vehicle keeps an era pace`);
        }
      }
      setActiveCulture('modern');
      const modern = createConstructionVehicleMesh();
      assert.equal(modern.userData.eraServiceSource, 'modern');
      assert.equal(modern.userData.vehicleModel, 'pickup');
    } finally {
      setActiveCulture('modern');
      for (const { culture } of packs) unregisterCulture(culture.id);
      ids.forEach(unregisterDLCVehicleModel);
    }
  });

  it('a pre-industrial town without a construction vehicle gets a hand cart, never a motor vehicle', () => {
    const culture: CultureConfig = { id: 'test-iron-age', name: 'Test Iron Age', startYear: -700, rules: { requiresPower: false } };
    registerCulture(culture);
    try {
      setActiveCulture(culture.id);
      const mesh = createConstructionVehicleMesh();
      assert.equal(mesh.userData.eraServiceSource, 'fallback');
      assert.equal(mesh.userData.eraServiceVehicleId, 'era-construction-handcart');
      assert.notEqual(mesh.userData.vehicleModel, 'pickup');
    } finally {
      setActiveCulture('modern');
      unregisterCulture(culture.id);
    }
  });

  it('construction workers dress for their town era, with no hard hat or tool belt before motor eras', async () => {
    const packs = await loadPacks();
    const expected: Record<string, { headwear: string; tool: string }> = {
      'age-of-pyramids': { headwear: 'none', tool: 'rope' },
      'ancient-greece': { headwear: 'none', tool: 'mallet' },
      'imperial-rome': { headwear: 'none', tool: 'mallet' },
      'medieval-europe': { headwear: 'none', tool: 'hammer' },
      'viking-norse': { headwear: 'none', tool: 'axe' },
      'edo-japan': { headwear: 'headband', tool: 'adze' },
      'tibetan-plateau': { headwear: 'none', tool: 'mallet' },
      'ming-china': { headwear: 'headband', tool: 'adze' },
      'ancient-india': { headwear: 'headband', tool: 'mallet' },
      'maya-aztec-inca': { headwear: 'none', tool: 'rope' },
      'imperial-ethiopia': { headwear: 'none', tool: 'axe' },
      'polynesian-island': { headwear: 'none', tool: 'adze' },
      'wild-west': { headwear: 'cowboy', tool: 'hammer' },
    };
    for (const { culture } of packs) {
      const look = eraConstructionLook(culture);
      assert.equal(look.cultureId, culture.id);
      assert.notEqual(look.worker, eraConstructionLook(null).worker, `${culture.id} has its own crew look`);
      if (PRE_INDUSTRIAL.includes(culture.id)) {
        assert.equal(look.preIndustrial, true);
        assert.notEqual(look.headwear, 'hardhat', `${culture.id} crew wears no hard hat`);
        assert.equal(look.toolBelt, false, `${culture.id} crew wears no modern tool belt`);
        assert.equal(look.headwear, expected[culture.id].headwear);
        assert.equal(look.tool, expected[culture.id].tool);
        assert.ok(['timber', 'edo', 'bamboo', 'frontier'].includes(look.site), `${culture.id} sites use timber-era scaffolding`);
      }
    }
    const modern = eraConstructionLook(null);
    assert.equal(modern.headwear, 'hardhat');
    assert.equal(modern.toolBelt, true);
    assert.equal(modern.site, 'modern');
    assert.equal(eraConstructionLook({ id: 'art-deco-1920s', startYear: 1925 }).headwear, 'flatcap');
    assert.equal(eraConstructionLook({ id: 'cyberpunk-2099', startYear: 2099 }).headwear, 'visor');
    assert.equal(eraConstructionLook({ id: 'abyssal-reef', startYear: 2085 }).headwear, 'divehood');
    // Mixed-era worlds: each town's own culture decides its crew, whatever the town on screen.
    assert.equal(eraConstructionLook({ id: 'edo-japan' }).headwear, 'headband');
    assert.equal(eraConstructionLook({ id: 'age-of-pyramids' }).tool, 'rope');
  });
});
