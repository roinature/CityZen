import * as THREE from 'three';
import { getActiveCulture, resolveTownCulture } from '../cart/cultureRegistry.js';

/**
 * City walls modelled for an era, from a GLB in its DLC cart (`wallModel`, made by scripts/build-wall-kits.mjs).
 * Sizes are in cells. CityWalls.ts lays the pieces out, and builds plain walls until they arrive or without them.
 */
export interface WallPiece {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  box: THREE.Box3;
}

export interface WallKit {
  /** Half a cell each, from 0 along +x; eight in a row join up, and so do the last and the first. */
  wall: readonly WallPiece[];
  /** The tops of the same, to carry the wall over a road too wide for the gate. */
  deck: readonly WallPiece[];
  tower: WallPiece;
  /** Over one cell of road, along x, facing +z. When it ends short of the middle of the cells beside it, towers stand there. Without one the deck goes over every road. */
  gate: WallPiece | null;
}

const HALVES = 8;

/** Reads a kit from a loaded GLB scene. Throws when it is not one. */
export function wallKitFrom(scene: THREE.Object3D): WallKit {
  const pieces = new Map<string, WallPiece>();
  scene.updateMatrixWorld(true);
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh) || !(child.material instanceof THREE.MeshStandardMaterial)) return;
    const geometry = (child.geometry as THREE.BufferGeometry).clone().applyMatrix4(child.matrixWorld);
    geometry.computeBoundingBox();
    pieces.set(child.name, { geometry, material: child.material, box: geometry.boundingBox! });
  });
  const piece = (name: string): WallPiece => {
    const found = pieces.get(name);
    if (!found) throw new Error(`A city wall model needs a mesh named "${name}"`);
    return found;
  };
  const row = (name: string) => Array.from({ length: HALVES }, (_, i) => piece(`${name}-${i}`));
  return { wall: row('wall'), deck: row('deck'), tower: piece('tower'), gate: pieces.get('gate') ?? null };
}

const kits = new Map<string, WallKit>();
const pending = new Map<string, Promise<WallKit | null>>();

function modelUrl(cultureId?: string): string | undefined {
  return (cultureId ? resolveTownCulture(cultureId) : getActiveCulture()).wallModelUrl;
}

/** The kit of a culture (by default the active one), once loaded. */
export function getWallKit(cultureId?: string): WallKit | null {
  return kits.get(modelUrl(cultureId) ?? '') ?? null;
}

/** Fetches a culture's kit; null when it has none or it fails, which a later call tries again. */
export function loadWallKit(cultureId?: string): Promise<WallKit | null> {
  const url = modelUrl(cultureId);
  // Node-side tests do not fetch browser assets.
  if (!url || typeof window === 'undefined') return Promise.resolve(null);
  const ready = kits.get(url);
  if (ready) return Promise.resolve(ready);
  let request = pending.get(url);
  if (!request) {
    const started: Promise<WallKit | null> = import('three/addons/loaders/GLTFLoader.js')
      .then(async ({ GLTFLoader }) => {
        const kit = wallKitFrom((await new GLTFLoader().loadAsync(url)).scene);
        // The cart may have been taken out meanwhile.
        if (pending.get(url) !== started) return null;
        kits.set(url, kit);
        return kit;
      })
      .catch(error => {
        console.warn('City wall model unavailable; keeping the plain one.', error);
        return null;
      })
      .finally(() => { if (pending.get(url) === started) pending.delete(url); });
    pending.set(url, request = started);
  }
  return request;
}

/** Drops a kit whose cart was taken out, so another version at the same address is read afresh. */
export function forgetWallKit(url: string): void {
  pending.delete(url);
  const kit = kits.get(url);
  kits.delete(url);
  if (!kit) return;
  for (const { geometry, material } of [...kit.wall, ...kit.deck, kit.tower, ...(kit.gate ? [kit.gate] : [])]) {
    geometry.dispose();
    for (const map of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap]) map?.dispose();
    material.dispose();
  }
}
