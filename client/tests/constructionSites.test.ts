import { registerHooks } from 'node:module';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType, DEFAULT_GRID_SIZE, resolveCultureScaffolding, validateCultureConfig,
  type CultureConfig, type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { ConstructionSites } = await import('../src/world/ConstructionSites.ts');
const { registerCulture, unregisterCulture } = await import('../src/cart/cultureRegistry.ts');

const SIZE = DEFAULT_GRID_SIZE;

test('a delivery reservation keeps the site visible and its work mask closed until crew arrival', () => {
  const site = new ConstructionSites();
  const b: PlacedBuilding = { id: 'delivery', type: BuildingType.ROAD_STREET, position: { x: 2, z: 2 },
    placedBy: 'p', placedAt: 0, construction: { start: 0, end: 100, dx: 1, crewPending: true } };
  site.start([b], () => ({ rect: { x: 2, z: 2, w: 1, d: 1 }, height: 0, base: 0 }));
  site.update(500, 500);
  assert.equal(site.group.children.length, 1, 'Old completion time cannot remove a reserved site');
  const arrived = { ...b, construction: { start: 500, end: 600, dx: 1, crewStarted: true } };
  site.reconcile([arrived]);
  site.update(550, 550);
  assert.equal(site.group.children.length, 1);
  site.update(600, 600);
  assert.equal(site.group.children.length, 0);
  site.clear();
});

test('one roller works a road stroke, from its first segment to its last, and none waits on the rest', () => {
  const site = new ConstructionSites();
  const segments: PlacedBuilding[] = [2, 3, 4].map(x => ({ id: `s${x}`, type: BuildingType.ROAD_STREET,
    position: { x, z: 2 }, placedBy: 'p', placedAt: 0, construction: { start: (x - 2) * 100, end: (x - 1) * 100, dx: 1, crewPending: true } }));
  site.start(segments, b => ({ rect: { x: b.position.x, z: 2, w: 1, d: 1 }, height: 0, base: 0 }));
  const shown = () => site.group.children.filter(prop => prop.visible).length;
  site.update(500, 500);
  assert.equal(shown(), 0, 'no roller before the crew arrives');
  // The crew arrives at 500 and goes on through the stroke.
  const started = segments.map((b, i) => ({ ...b, construction: { start: 500 + i * 100, end: 600 + i * 100, dx: 1, crewStarted: true } }));
  site.reconcile(started);
  for (const now of [550, 650, 750]) {
    site.update(now, now);
    assert.equal(shown(), 1, `one roller at ${now}`);
  }
  site.clear();
});

/** A town on the tile at `tx`, laying one road cell and drawing with `material`. */
function town(tx: number, cell: number, material: THREE.Material) {
  const tile = new THREE.Group();
  tile.position.x = tx * SIZE;
  const sites = new ConstructionSites();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  tile.add(sites.group, mesh);
  const road = {
    id: `road-${tx}`, type: BuildingType.ROAD_STREET, position: { x: cell, z: 0 }, orientation: 'EW',
    placedBy: 'p', placedAt: 0, construction: { start: 0, end: 100, dx: 1, dz: 0 },
  } as unknown as PlacedBuilding;
  sites.start([road], () => ({ rect: { x: cell, z: 0, w: 1, d: 1 }, height: 0, base: 0 }));
  sites.bind(mesh);
  sites.update(50, 50);
  return { tile, sites };
}

function compile(material: THREE.Material) {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: '#include <project_vertex>', fragmentShader: '#include <clipping_planes_fragment>',
  };
  material.onBeforeCompile(shader as never, null as never);
  return shader;
}

test('an expansion keeps its old roofline and reveals the new height before opening', () => {
  const sites = new ConstructionSites();
  const b: PlacedBuilding = {
    id: 'building', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 2, z: 2 },
    placedBy: 'p', placedAt: 0, developmentLevel: 3, construction: { start: 0, end: 100 },
  };
  sites.start([b], () => ({ rect: { x: 2, z: 2, w: 1, d: 1 }, base: 0.4, standing: 1, height: 2 }));
  const material = new THREE.MeshStandardMaterial();
  sites.bind(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const mask = compile(material).uniforms.workMask.value as THREE.DataArrayTexture;
  const pixels = mask.image.data as Float32Array;
  const cutoff = () => pixels[(2 * SIZE + 2) * 4 + 2];

  sites.update(0, 0);
  assert.ok(Math.abs(cutoff() - 1.4) < 1e-6);
  sites.update(55, 55);
  assert.ok(cutoff() > 1.4 && cutoff() < 2.4);
  sites.update(95, 95);
  assert.ok(cutoff() > 2.4);
  assert.equal(sites.group.children.length, 1);
  sites.update(100, 100);
  assert.equal(sites.group.children.length, 0);
  sites.clear();
});

/** What kind of work the shared mask holds at a cell of the tile at `tx`: 0 for none. */
function workAt(mask: THREE.DataArrayTexture, tx: number, cell: number): number {
  const layer = THREE.MathUtils.euclideanModulo(tx, 5);
  return (mask.image.data as Float32Array)[(layer * 2 * SIZE * SIZE + cell) * 4 + 3];
}

test('towns building at once share one patch of a shared material, each with its own mask', () => {
  const material = new THREE.MeshStandardMaterial();
  const original = material.onBeforeCompile;
  const west = town(-1, 3, material), home = town(0, 8, material);

  const { uniforms, vertexShader, fragmentShader } = compile(material);
  assert.equal(vertexShader.match(/uniform vec3 workOrigin/g)?.length, 1);
  assert.equal(fragmentShader.match(/uniform sampler2DArray workMask/g)?.length, 1);
  const mask = uniforms.workMask.value as THREE.DataArrayTexture;
  assert.deepEqual([workAt(mask, -1, 3), workAt(mask, -1, 8)], [1, 0]);
  assert.deepEqual([workAt(mask, 0, 3), workAt(mask, 0, 8)], [0, 1]);

  // The town that patched the material finishes first: the other is still building.
  west.sites.clear();
  assert.notEqual(material.onBeforeCompile, original);
  assert.equal(workAt(mask, -1, 3), 0);
  assert.equal(workAt(mask, 0, 8), 1);

  home.sites.clear();
  assert.equal(material.onBeforeCompile, original);
  assert.equal(uniforms.workMask.value, null);
});

test('the work of towns that trade places moves with them', () => {
  const material = new THREE.MeshStandardMaterial();
  const a = town(0, 3, material), b = town(1, 8, material);
  a.tile.position.x = SIZE;
  b.tile.position.x = 0;
  a.sites.place();
  b.sites.place();
  const mask = compile(material).uniforms.workMask.value as THREE.DataArrayTexture;
  assert.deepEqual([workAt(mask, 0, 3), workAt(mask, 0, 8)], [0, 1]);
  assert.deepEqual([workAt(mask, 1, 3), workAt(mask, 1, 8)], [1, 0]);
  a.sites.clear();
  b.sites.clear();
});

test('every DLC pack defines a valid per-DLC scaffolding config and builds distinct geometry', () => {
  const dlcRoot = join(process.cwd(), 'dlc');
  const dirs = readdirSync(dlcRoot).sort();
  const methodsSeen = new Set<string>();
  const building: PlacedBuilding = {
    id: 'house', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 4, z: 4 },
    placedBy: 'p', placedAt: 0, developmentLevel: 2, construction: { start: 0, end: 1000 },
  };
  let packCount = 0;

  for (const dir of dirs) {
    const file = join(dlcRoot, dir, 'pack.json');
    if (!existsSync(file)) continue;
    const pack = JSON.parse(readFileSync(file, 'utf8')) as { cultures?: CultureConfig[] };
    for (const culture of pack.cultures ?? []) {
      packCount++;
      assert.ok(culture.scaffolding, `${culture.id} defines a scaffolding block in pack.json`);
      const spec = resolveCultureScaffolding(culture);
      assert.equal(spec.method, culture.scaffolding!.method);
      assert.equal(spec.hoist, culture.scaffolding!.hoist);
      assert.equal(spec.perimeter, culture.scaffolding!.perimeter);
      methodsSeen.add(spec.method);

      registerCulture(culture);
      const sites = new ConstructionSites();
      sites.setCulture(culture.id);
      sites.start([building], () => ({ rect: { x: 4, z: 4, w: 1, d: 1 }, base: 0, height: 1.2 }));
      assert.equal(sites.group.children.length, 1);
      const prop = sites.group.children[0];
      assert.equal(prop.userData.scaffoldingCulture, culture.id);
      assert.equal(prop.userData.scaffoldingMethod, spec.method);
      assert.equal(prop.userData.scaffoldingHoist, spec.hoist);
      assert.equal(prop.userData.scaffoldingPerimeter, spec.perimeter);
      let meshes = 0;
      prop.traverse(o => { if (o instanceof THREE.Mesh) meshes++; });
      assert.ok(meshes >= 10, `${culture.id} scaffolding should build geometry (got ${meshes} meshes)`);
      sites.clear();
      unregisterCulture(culture.id);
    }
  }

  assert.ok(packCount >= 24, `expected at least 24 DLC cultures, checked ${packCount}`);
  assert.ok(methodsSeen.size >= 10, `expected broad era diversity across scaffolding methods (got ${methodsSeen.size})`);
});

test('custom third-party DLC scaffolding config works without core branches and validation catches bad fields', () => {
  const custom: CultureConfig = {
    id: 'bronze-age-test',
    name: 'Bronze Age Test',
    scaffolding: {
      method: 'rammed-earth',
      hoist: 'sheerlegs',
      perimeter: 'stone-blocks',
      colors: { pole: '#654321', deck: '#c0a070', accent: '#992211', perimeter: '#d8ccb8', crane: '#543210' },
    },
  };
  assert.deepEqual(validateCultureConfig(custom), []);
  registerCulture(custom);
  const sites = new ConstructionSites();
  sites.setCulture(custom.id);
  const b: PlacedBuilding = {
    id: 'custom-b', type: BuildingType.ZONE_COMMERCIAL, position: { x: 2, z: 2 },
    placedBy: 'p', placedAt: 0, construction: { start: 0, end: 500 },
  };
  sites.start([b], () => ({ rect: { x: 2, z: 2, w: 1, d: 1 }, base: 0, height: 1.0 }));
  assert.equal(sites.group.children[0].userData.scaffoldingMethod, 'rammed-earth');
  assert.equal(sites.group.children[0].userData.scaffoldingHoist, 'sheerlegs');
  assert.equal(sites.group.children[0].userData.scaffoldingPerimeter, 'stone-blocks');
  sites.clear();
  unregisterCulture(custom.id);

  const badErrors = validateCultureConfig({
    id: 'bad-scaff',
    name: 'Bad Scaffolding',
    scaffolding: { method: 'not-a-method' as never, hoist: 'invalid-hoist' as never, propScale: -2 },
  });
  assert.ok(badErrors.some(e => e.includes('scaffolding.method')));
  assert.ok(badErrors.some(e => e.includes('scaffolding.hoist')));
  assert.ok(badErrors.some(e => e.includes('scaffolding.propScale')));
});

test('a building waiting for a crew is staked out without a scaffold, and gets one when its crew comes', () => {
  const sites = new ConstructionSites();
  const b: PlacedBuilding = { id: 'waiting', type: BuildingType.FIRE_STATION, position: { x: 2, z: 2 },
    placedBy: 'p', placedAt: 0, construction: { start: 0, end: 100, queued: true } };
  const bounds = () => ({ rect: { x: 2, z: 2, w: 2, d: 2 }, height: 1, base: 0 });
  const shown = () => sites.group.children.filter(child => child.visible).map(child => child.name);
  sites.start([b], bounds);
  sites.update(500, 500);
  assert.deepEqual(shown(), ['plot-stakes'], 'it does not open at the end of work that never began');
  assert.deepEqual(sites.getObstacles(), [], 'there is nothing to walk into yet');

  const revision = sites.revision;
  sites.start([{ ...b, construction: { start: 500, end: 600 } }], bounds);
  sites.update(550, 550);
  assert.equal(shown().length, 1);
  assert.notDeepEqual(shown(), ['plot-stakes']);
  assert.equal(sites.getObstacles().length, 1);
  assert.notEqual(sites.revision, revision);
  sites.update(600, 600);
  assert.equal(sites.group.children.length, 0, 'the stakes go with the site');
  sites.clear();
});
