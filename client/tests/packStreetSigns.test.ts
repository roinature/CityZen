import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  BuildingType,
  CELL_SIZE,
  resolveStreetFurniture,
  validateCultureConfig,
  type CultureEraRules,
  type PlacedBuilding,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const canvasFillStyles: string[] = [];
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {},
      measureText: (t: string) => ({ width: t.length * 24 }),
      fillText: () => {},
      set fillStyle(v: string) { canvasFillStyles.push(v); },
      get fillStyle() { return canvasFillStyles[canvasFillStyles.length - 1] ?? ''; },
      textAlign: 'center',
      textBaseline: 'middle',
      font: '',
    }),
  }),
};
(globalThis as { ProgressEvent?: unknown }).ProgressEvent ??= class extends Event {};
(globalThis as { FileReader?: unknown }).FileReader ??= class {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) {
    void blob.arrayBuffer().then(buf => {
      this.result = buf;
      this.onloadend?.();
    });
  }
};

const { StreetFurniture } = await import('../src/world/StreetFurniture.ts');
const { StreetSigns, forgetStreetSignModel } = await import('../src/world/StreetSigns.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { whenFurnitureLoaded } = await import('../src/world/furnitureLoads.ts');

const settle = async () => { await whenFurnitureLoaded(); await new Promise(done => setTimeout(done, 0)); };

async function exportGlbDataUrl(root: THREE.Object3D): Promise<string> {
  const exporter = new GLTFExporter();
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(root, result => resolve(result as ArrayBuffer), reject, { binary: true });
  });
  return `data:model/gltf-binary;base64,${Buffer.from(buffer).toString('base64')}`;
}

/** A 2.4 m wooden frontier signpost with custom-height named label panels. */
async function makeCustomSignGlb(materialName: string, upperY: number, lowerY: number): Promise<string> {
  const root = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ name: materialName, color: 0x6e4726 });
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.40, 0.10).translate(0, 1.20, 0), wood);
  post.name = 'post';
  const upperPanel = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.18, 0.04).translate(0, upperY, 0), wood);
  upperPanel.name = 'upper_panel';
  const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.96).translate(0, lowerY, 0), wood);
  lowerPanel.name = 'lower_panel';
  root.add(post, upperPanel, lowerPanel);
  return exportGlbDataUrl(root);
}

const defaultSignUrl = `data:model/gltf-binary;base64,${readFileSync('client/public/models/street-sign/street-sign.glb').toString('base64')}`;

// A simple crossroad so StreetFurniture places a street sign at the junction.
const crossroad: PlacedBuilding[] = [
  ...Array.from({ length: 7 }, (_, i) => ({
    id: `ew${i}`, type: BuildingType.ROAD_STREET, position: { x: 10 + i, z: 13 }, placedBy: 'p', placedAt: 0, orientation: 'EW' as const,
  })),
  ...Array.from({ length: 7 }, (_, i) => ({
    id: `ns${i}`, type: BuildingType.ROAD_STREET, position: { x: 13, z: 10 + i }, placedBy: 'p', placedAt: 0, orientation: 'NS' as const,
  })).filter(b => b.position.z !== 13),
];
const roads = indexRoads(crossroad);

test('resolveStreetFurniture and validateCultureConfig handle signModel and signLabelColor', () => {
  const rules: CultureEraRules = {
    streetFurniture: {
      style: 'lantern',
      lampModel: 'models/lamp.glb',
      signModel: 'models/frontier-sign.glb',
      signLabelColor: '#2b1b0e',
      hideModernProps: true,
    },
  };
  const resolved = resolveStreetFurniture(rules);
  assert.equal(resolved.signModel, 'models/frontier-sign.glb');
  assert.equal(resolved.signLabelColor, '#2b1b0e');

  const baseCulture = { id: 'test-era', name: 'Test Era', rules };
  const okErrors = validateCultureConfig(baseCulture, undefined, ['models/lamp.glb', 'models/frontier-sign.glb']);
  assert.deepEqual(okErrors, []);

  const missingErrors = validateCultureConfig(baseCulture, undefined, ['models/lamp.glb']);
  assert.ok(missingErrors.some(e => e.includes('rules.streetFurniture.signModel')));
});

test('custom DLC sign model replaces procedural signs, auto-fits named panels, and applies signLabelColor', async () => {
  const frontierUrl = await makeCustomSignGlb('frontier_wood', 2.10, 1.75);
  const rules: CultureEraRules = {
    streetFurniture: {
      style: 'lantern',
      signModel: 'models/frontier-sign.glb',
      signLabelColor: '#1f140b',
      hideModernProps: true,
    },
  };
  const furniture = new StreetFurniture();
  canvasFillStyles.length = 0;
  furniture.rebuild(crossroad, roads, 32, CITY_STYLES.classic, false, undefined, undefined, undefined, rules, undefined, frontierUrl);

  const signGroup = () => furniture.group.getObjectByName('forma-street-signs')!;
  const signMeshes = () => signGroup().children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh);
  const labelMeshes = () => signGroup().children.filter((c): c is THREE.Mesh => c.name === 'street-sign-live-labels');
  const standIns = () => furniture.group.children.filter(c => c.name === 'procedural-street-sign');

  assert.ok(standIns().length && standIns().every(c => c.visible), 'procedural signs stand in while the DLC sign loads');
  await settle();

  assert.ok(signMeshes().length > 0, 'DLC sign instanced meshes are built');
  assert.ok(signMeshes().some(m => m.name === 'street-sign-frontier_wood'), 'uses the DLC sign material');
  assert.ok(standIns().every(c => !c.visible), 'procedural signs are hidden once DLC sign loads');
  assert.equal(labelMeshes().length, 1, 'live street-name labels are built');
  assert.ok(canvasFillStyles.includes('#1f140b'), 'applies custom signLabelColor to label canvas');

  // Verify auto-detected panel heights (~1.75 m to ~2.10 m scaled by 0.10 * CELL_SIZE above WALK_Y).
  const labelBox = new THREE.Box3().setFromObject(labelMeshes()[0]);
  const scale = 0.30 * CELL_SIZE / 3.0;
  const expectedMinY = 0.03 + (1.75 - 0.09) * scale;
  const expectedMaxY = 0.03 + (2.10 + 0.09) * scale;
  assert.ok(Math.abs(labelBox.min.y - expectedMinY) < 0.05, `label min.y ${labelBox.min.y} near ${expectedMinY}`);
  assert.ok(Math.abs(labelBox.max.y - expectedMaxY) < 0.05, `label max.y ${labelBox.max.y} near ${expectedMaxY}`);

  // Switching to a second DLC sign model replaces the meshes cleanly.
  const neonUrl = await makeCustomSignGlb('cyber_neon', 2.70, 2.35);
  furniture.rebuild(crossroad, roads, 32, CITY_STYLES.classic, false, undefined, undefined, undefined, rules, undefined, neonUrl);
  await settle();
  assert.ok(signMeshes().some(m => m.name === 'street-sign-cyber_neon'), 'switches to the second DLC sign model');
  assert.ok(!signMeshes().some(m => m.name === 'street-sign-frontier_wood'));

  // Rebuilding with the already-cached first DLC sign renders synchronously.
  furniture.rebuild(crossroad, roads, 32, CITY_STYLES.classic, false, undefined, undefined, undefined, rules, undefined, frontierUrl);
  assert.ok(signMeshes().some(m => m.name === 'street-sign-frontier_wood'));
  assert.ok(standIns().every(c => !c.visible));

  furniture.clear();
  forgetStreetSignModel(frontierUrl);
  forgetStreetSignModel(neonUrl);
});

test('a DLC sign model without named panels falls back to default blade label faces and supports knock-out', async () => {
  let ready = 0;
  const signs = new StreetSigns(() => { ready++; });
  signs.rebuild([{ x: 5, z: 5, fx: 0, fz: 1, upperName: 'Main St', lowerName: 'Oak Ave' }], defaultSignUrl, '#ffe08a');
  await settle();
  assert.equal(ready, 1);
  assert.equal(signs.items().length, 1);

  const copy = signs.knockOut(0);
  assert.ok(copy, 'custom sign can be knocked over');
  assert.equal(signs.isDown(0), true);
  signs.standUp(0);
  assert.equal(signs.isDown(0), false);

  signs.clear();
  forgetStreetSignModel(defaultSignUrl);
});

test('a broken DLC sign URL leaves procedural signs visible', async t => {
  t.mock.method(console, 'warn', () => {});
  const furniture = new StreetFurniture();
  const brokenUrl = 'data:model/gltf-binary;base64,AAAA';
  furniture.rebuild(crossroad, roads, 32, CITY_STYLES.classic, false, undefined, undefined, undefined, undefined, undefined, brokenUrl);
  await settle();

  const signGroup = furniture.group.getObjectByName('forma-street-signs')!;
  assert.equal(signGroup.children.length, 0);
  const standIns = furniture.group.children.filter(c => c.name === 'procedural-street-sign');
  assert.ok(standIns.length && standIns.every(c => c.visible));
  furniture.clear();
});
