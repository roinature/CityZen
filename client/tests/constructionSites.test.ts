import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, DEFAULT_GRID_SIZE, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { ConstructionSites } = await import('../src/world/ConstructionSites.ts');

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
