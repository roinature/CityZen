import * as THREE from 'three';
import { getActiveCulture, resolveTownCulture } from '../cart/cultureRegistry.js';

/**
 * Optional custom GLB crane or site prop supplied by a DLC cart (`scaffolding.propModel`).
 * Loaded once per URL, normalized so its base rests on y = 0 and its max dimension is 1,
 * then cloned onto active building construction sites in ConstructionSites.ts.
 */
interface CachedProp {
  template: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

const cache = new Map<string, CachedProp>();
const pending = new Map<string, Promise<THREE.Group | null>>();

function modelUrl(cultureId?: string): string | undefined {
  return (cultureId ? resolveTownCulture(cultureId) : getActiveCulture()).scaffoldingPropModelUrl;
}

function normalizeProp(scene: THREE.Object3D): CachedProp {
  const template = new THREE.Group();
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const scale = 1 / maxDim;

  const wrapper = new THREE.Group();
  wrapper.scale.setScalar(scale);
  wrapper.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  wrapper.add(scene);
  template.add(wrapper);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  scene.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    if (obj.geometry) geometries.push(obj.geometry);
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) if (m) materials.push(m);
  });

  return { template, geometries, materials };
}

/** Returns a fresh clone of the culture's custom scaffolding prop GLB if already loaded. */
export function cloneScaffoldingProp(cultureId?: string): THREE.Group | null {
  const url = modelUrl(cultureId);
  if (!url) return null;
  const entry = cache.get(url);
  return entry ? entry.template.clone(true) : null;
}

/** Preloads a culture's optional scaffolding prop GLB. */
export function loadScaffoldingProp(cultureId?: string): Promise<THREE.Group | null> {
  const url = modelUrl(cultureId);
  if (!url || typeof window === 'undefined') return Promise.resolve(null);
  const ready = cache.get(url);
  if (ready) return Promise.resolve(ready.template.clone(true));
  let request = pending.get(url);
  if (!request) {
    const started: Promise<THREE.Group | null> = import('three/addons/loaders/GLTFLoader.js')
      .then(async ({ GLTFLoader }) => {
        const gltf = await new GLTFLoader().loadAsync(url);
        if (pending.get(url) !== started) return null;
        const entry = normalizeProp(gltf.scene);
        cache.set(url, entry);
        return entry.template.clone(true);
      })
      .catch(error => {
        console.warn('Scaffolding prop model unavailable; keeping procedural hoist.', error);
        return null;
      })
      .finally(() => { if (pending.get(url) === started) pending.delete(url); });
    pending.set(url, request = started);
  }
  return request;
}

/** Releases a cached scaffolding prop when its DLC cart is unmounted. */
export function forgetScaffoldingProp(url: string): void {
  pending.delete(url);
  const entry = cache.get(url);
  cache.delete(url);
  if (!entry) return;
  for (const g of entry.geometries) g.dispose();
  for (const m of entry.materials) m.dispose();
}
