import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import type { CultureConfig } from '@cityzen/shared';
import type { Massing } from '../src/world/CityBuildings.ts';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};

const { TownImpostor } = await import('../src/world/TownImpostor.ts');
const { resolveImpostorPalette } = await import('../src/world/eraWorld.ts');
const { dlcModelOf, landmarkSilhouette, mergeLandmarks } = await import('../src/world/LandmarkSilhouette.ts');

const palette = (dir: string) => resolveImpostorPalette(
  (JSON.parse(readFileSync(new URL(`../../dlc/${dir}/pack.json`, import.meta.url), 'utf8')) as { cultures: CultureConfig[] }).cultures[0]);
const block = (extra: Partial<Massing> = {}): Massing => ({
  x0: 0, x1: 1, z0: 0, z1: 1, base: 0, wall: 0.6, roof: 0.12, hip: false, color: 0xffffff, roofColor: 0xffffff, kind: 1, seed: 0.3, facade: 0, ...extra,
});
const town = (massing: Massing[], era?: ReturnType<typeof palette>) => new TownImpostor(massing, [], { value: 0 }, 0xaaaaaa, era);
const mesh = (t: { group: THREE.Group }, name: string) => t.group.getObjectByName(name) as THREE.InstancedMesh | undefined;

/** A temple: a stepped base, two rows of finely cut columns and a red gable. */
function temple(): THREE.Group {
  const root = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0xeeeeee });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z);
    root.add(part);
  };
  add(new THREE.BoxGeometry(10, 1, 20), stone, 0, 0.5, 0);
  for (let i = 0; i < 8; i++) for (const x of [-4, 4]) add(new THREE.CylinderGeometry(0.5, 0.5, 6, 48, 12), stone, x, 4, -8.75 + i * 2.5);
  add(new THREE.CylinderGeometry(5, 5, 20, 3).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xaa2211 }), 0, 9.5, 0);
  return root;
}

test('an era with pitched roofs has them from afar too, no taller than the buildings stood', () => {
  const massing = [block(), block({ wall: 0.05, roof: 0.4 }), block({ wall: 0.012, roof: 0.012 })];
  const greek = town(massing, palette('ancient-greece'));
  assert.equal(mesh(greek, 'impostor-hips')!.count, 1, 'the building, but neither the chimney nor the field');
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), scale = new THREE.Vector3();
  mesh(greek, 'impostor-hips')!.getMatrixAt(0, matrix);
  matrix.decompose(at, new THREE.Quaternion(), scale);
  const cell = scale.x; // One cell wide.
  assert.ok(Math.abs((at.y + scale.y) / cell - 0.72) < 1e-5, 'as tall as before');
  assert.equal(mesh(town(massing, palette('age-of-pyramids')), 'impostor-hips'), undefined, 'Egypt stays flat-roofed');
  assert.equal(mesh(town(massing), 'impostor-hips'), undefined, 'and so do modern towns');
});

test('only eras before electricity have plain walls', () => {
  const key = (era?: ReturnType<typeof palette>) => (mesh(town([block()], era), 'impostor-walls')!.material as THREE.Material).customProgramCacheKey();
  for (const dir of ['ancient-greece', 'roman-times', 'age-of-pyramids']) assert.match(key(palette(dir)), /plain-walls/, dir);
  for (const dir of ['cyberpunk-2099', 'art-deco-1920s', 'ww2-times']) assert.match(key(palette(dir)), /facade/, dir);
  assert.match(key(), /facade/, 'modern');
});

test('the plain wall shader finds every place it patches', () => {
  const material = mesh(town([block()], palette('roman-times')), 'impostor-walls')!.material as THREE.Material;
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { uniforms: {} as Record<string, unknown>, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  for (const piece of ['attribute vec3 facade', 'vWallSeed = facade.y']) assert.ok(shader.vertexShader.includes(piece), piece);
  for (const piece of ['uniform float uNight', 'bool opening', 'uEraGlow * wallLamp']) assert.ok(shader.fragmentShader.includes(piece), piece);
});

test('fields keep their colours in a tinted town', () => {
  const walls = mesh(town([block({ wall: 0.012, roof: 0.012, color: 0x00ff00 })], palette('roman-times')), 'impostor-walls')!;
  const color = new THREE.Color();
  walls.getColorAt(0, color);
  assert.equal(color.getHex(), 0x00ff00);
});

test('a landmark keeps its outline and colours in few triangles, and is made once for all its copies', () => {
  const source = temple();
  const silhouette = landmarkSilhouette(source)!;
  const count = silhouette.getAttribute('position').count / 3;
  assert.ok(count > 20 && count <= 1500, `${count} triangles`);
  const full = new THREE.Box3().setFromObject(source), small = new THREE.Box3().setFromBufferAttribute(silhouette.getAttribute('position') as THREE.BufferAttribute);
  for (const axis of ['x', 'y', 'z'] as const) {
    const whole = full.max[axis] - full.min[axis];
    assert.ok(Math.abs(small.max[axis] - small.min[axis] - whole) < whole * 0.15, `as large along ${axis}`);
  }
  const reds = [...silhouette.getAttribute('color').array].filter((_, i, all) => i % 3 === 0 && all[i] > all[i + 1] * 3).length;
  assert.ok(reds > 0, 'the roof is still red');
  assert.equal(landmarkSilhouette(source.clone()), silhouette);
});

test('landmarks are one more draw call, placed where their models stand, and go with the town', () => {
  const building = new THREE.Group(), wrapper = new THREE.Group(), model = temple();
  wrapper.name = 'dlc-building-temple';
  wrapper.add(model);
  building.add(new THREE.Mesh(new THREE.BoxGeometry()), wrapper);
  building.position.set(100, 5, 0);
  assert.equal(dlcModelOf(building), model);
  assert.equal(dlcModelOf(new THREE.Group()), undefined);
  const geometry = landmarkSilhouette(model)!;
  const merged = mergeLandmarks([{ geometry, matrix: model.matrixWorld }, { geometry, matrix: model.matrixWorld }])!;
  assert.equal(mergeLandmarks([]), null);
  const greek = new TownImpostor([block()], [], { value: 0 }, 0xaaaaaa, palette('ancient-greece'), merged);
  const landmarks = greek.group.getObjectByName('impostor-landmarks') as THREE.Mesh;
  const box = new THREE.Box3().setFromObject(landmarks);
  assert.ok(Math.abs(box.getCenter(new THREE.Vector3()).x - 100) < 1 && box.min.y > 4.5);
  let disposed = false;
  merged.addEventListener('dispose', () => { disposed = true; });
  greek.dispose();
  assert.ok(disposed);
  assert.ok(geometry.getAttribute('position').count > 0, 'the shared silhouette is kept for the next time');
});
