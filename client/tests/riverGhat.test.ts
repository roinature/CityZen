import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from 'three';
import { BuildingType, getWaterfrontFacing, validateCultureConfig, type CultureConfig, type Grid } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { GHAT_PLACES, RiverLife, ghatHeight, ghatRoute, ghatSteps } = await import('../src/world/RiverGhat.ts');
const { modelObstacles } = await import('../src/world/ServiceModels.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { outdoorPois } = await import('../src/world/explore/PointsOfInterest.ts');
const { WaterNetwork } = await import('../src/world/BoatManager.ts');
const { default: layout } = await import('../src/world/riverGhatLayout.json', { with: { type: 'json' } });
const ROOT = new URL('../../', import.meta.url);
const culture: CultureConfig = JSON.parse(await readFile(new URL('dlc/ancient-india/pack.json', ROOT), 'utf8')).cultures[0];
const SHORE = layout.steps.z + layout.steps.count * layout.steps.run;

/** A ghat as the game places one, without its meshes: on cells 4 and 5 both ways, its water to +Z. */
function placed(): THREE.Group {
  const model = new THREE.Group(), steps = new THREE.Group();
  steps.userData.riverGhat = true;
  steps.scale.setScalar(1 / layout.cell);
  steps.position.y = 0.03;
  model.add(steps);
  model.position.set(5, 0, 5);
  return model;
}

/** Walks from (x, z) as WalkTraveller does: up steps of 0.06 cells, stopped by anything taller. */
function walk(map: InstanceType<typeof ObstacleMap>, x: number, z: number, dz: number, far: number): { went: number; top: number } {
  let y = 0.035, went = 0, top = 0;
  for (; went < far; went += 0.01) {
    const nz = z + dz * went;
    if (map.hits(x, nz, 0.037, y + 0.06, y + 0.156)) break;
    y = Math.max(0.035, map.walkableTopAt(x, nz, y + 0.06));
    top = Math.max(top, y);
  }
  return { went, top };
}

test('an explorer can walk from the street over the terrace to the water, and back up', () => {
  const map = new ObstacleMap(12, modelObstacles(placed()));
  for (const [x, z, dz] of [[5, 3.95, 1], [4.85, 6.1, -1]]) {
    const way = walk(map, x, z, dz, 2.05);
    assert.ok(way.went >= 2.05 && way.top > 0.24, JSON.stringify(way));
  }
  assert.ok(walk(map, 5 + layout.shrine.x / layout.cell, 5.1, -1, 1).went < 0.4, 'the shrine is solid');
});

test('everyone stands on the ghat, apart from each other and clear of its walls and the walkers', () => {
  const { shrine } = layout;
  for (const { role, x, z } of GHAT_PLACES) {
    assert.ok(Math.abs(x) < layout.half && z > layout.back, `${role} is on the steps`);
    assert.ok(Math.abs(x - shrine.x) > shrine.size / 2 || Math.abs(z - shrine.z) > shrine.size / 2, `${role} is outside the shrine`);
    if (z > SHORE) assert.ok(Math.abs(x) < layout.wet.half && ghatHeight(x, z) < -0.1, `${role} is in the water`);
  }
  GHAT_PLACES.forEach((a, i) => GHAT_PLACES.slice(i + 1).forEach(b => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.3, `${a.role} and ${b.role} at ${a.x}, ${a.z}`)));
  for (let d = 0; d < 40; d += 0.05) {
    const { x, z } = ghatRoute(d);
    assert.ok(z < SHORE, 'walkers turn back at the water');
    for (const place of GHAT_PLACES) assert.ok(Math.hypot(place.x - x, place.z - z) > 0.3, `a walker passes through the ${place.role} at ${place.x}, ${place.z}`);
  }
});

test('the built models carry their marks and keep their own origin', async () => {
  const load = async (name: string) => {
    const file = await readFile(new URL(`dlc/ancient-india/models/${name}.glb`, ROOT));
    return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
  };
  const ghat = await load('bathing-ghat'), node = ghat.nodes.find((n: { extras?: { riverGhat?: boolean } }) => n.extras?.riverGhat);
  assert.equal(node.extras.unitsPerCell, layout.cell);
  for (const gltf of [ghat, await load('river-boat')]) {
    assert.ok(gltf.nodes.every((n: { translation?: number[] }) => (n.translation ?? [0, 0, 0]).every(v => v === 0)));
    assert.ok(gltf.meshes.some((m: { primitives: Array<{ attributes: { POSITION: number } }> }) => m.primitives.some(p => gltf.accessors[p.attributes.POSITION].min[1] < 0)), 'reaches below the water');
  }
});

/** Land with water from z = 20, and a dock on its shore. */
function shore(): { grid: Grid; dock: { id: string; type: BuildingType; position: { x: number; z: number }; orientation: 'EW'; placedBy: string; placedAt: number } } {
  const dock = { id: 'ghat', type: BuildingType.WATERFRONT_DOCK, position: { x: 18, z: 18 }, orientation: 'EW' as const, placedBy: 't', placedAt: 0 };
  const grid = Array.from({ length: 40 }, (_, x) => Array.from({ length: 40 }, (_, z) => ({
    x, z, buildingId: (x === 18 || x === 19) && (z === 18 || z === 19) ? 'ghat' : null, railId: null, terrain: z >= 20 ? 'water' : 'flat',
  }))) as unknown as Grid;
  return { grid, dock };
}

test('two river boats land bow first at the ghat, either side of the bathers; other docks keep their pier', () => {
  const { grid, dock } = shore();
  assert.equal(getWaterfrontFacing(grid, dock.position, dock.type, 'EW', true), 'S');
  assert.deepEqual(new WaterNetwork(grid, [dock]).berths.map(b => b.id), ['ghat:pier']);
  const { berths } = new WaterNetwork(grid, [dock], culture.buildingOverrides);
  assert.deepEqual(berths.map(b => b.id), ['ghat:steps', 'ghat:steps-2']);
  const boat = culture.boats!.find(b => b.id === 'river-boat')!;
  for (const berth of berths) {
    assert.ok(Math.abs(Math.abs(berth.x - 19) - 0.74) < 1e-9 && berth.stay! > 20);
    assert.ok(Math.abs(Math.sin(berth.dockYaw) - 1) < 1e-9, 'bow to the land');
    assert.ok(berth.z - boat.length! / 2 > 19 + SHORE / layout.cell - 0.02, 'afloat, not on the dry steps');
    assert.ok(berth.allowedKinds.every(kind => boat.roles!.includes(kind as 'fishing')), 'only boats made for it');
  }
});

test('the explore map names the ghat and gives it a mark of its own', () => {
  const { grid, dock } = shore(), pois = (c?: CultureConfig) => outdoorPois(grid, () => dock.type, 0, 0, 'Town', c);
  assert.deepEqual(pois(culture).map(p => [p.name, p.icon, p.category]), [['River Ghat', '🪔', 'boat']]);
  assert.ok(!('icon' in pois()[0]));
});

test('a pack with a mistake in its landing or crew is refused', () => {
  const errors = (change: (c: CultureConfig) => void) => { const c = structuredClone(culture); change(c); return validateCultureConfig(c).filter(e => /landing|crew|mapIcon/.test(e)).length; };
  assert.equal(errors(() => {}), 0);
  assert.equal(errors(c => { Object.assign(c.buildingOverrides![BuildingType.WATERFRONT_DOCK]!, { landing: 'beach' }); }), 1);
  assert.equal(errors(c => { Object.assign(c.boats!.find(b => b.id === 'river-boat')!, { crew: [{ at: [0, 1], pose: 'sit' }] }); }), 1);
});

test('ghats of older packs are left alone, and an empty one pushes nobody', () => {
  const old = new THREE.Group();
  old.add(new THREE.Group());
  assert.equal(ghatSteps(old), undefined);
  assert.ok(ghatSteps(placed()));
  const river = new RiverLife();
  river.update(1 / 60);
  river.prepareDraw(new THREE.PerspectiveCamera());
  assert.deepEqual(river.separateFrom(5, 5, 0.04), { dx: 0, dz: 0 });
  river.clear();
  assert.equal(river.group.children.length, 0);
});
