import * as THREE from 'three';
import { getActiveCulture, resolveTownCulture } from '../cart/cultureRegistry.js';

/**
 * Roman aqueducts, put together tile by tile from a kit: a pier for every tile,
 * and a half-arch arm towards each neighbour (modelled towards +x). The culture's
 * DLC cart supplies the kit as a GLB with meshes named pier_* and arm_*, of which
 * *_water is tinted by pressure. Plain boxes stand in until it arrives, when a cart
 * has none, and far from the camera.
 */
export interface AqueductPart {
  name: string;
  slot: 'pier' | 'arm';
  water: boolean;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}
export type AqueductKit = readonly AqueductPart[];

export type AqueductDirection = 'E' | 'N' | 'W' | 'S';
/** Turns an arm from +x towards a neighbour; north is -z. */
export const AQUEDUCT_YAW: Record<AqueductDirection, number> = { E: 0, N: Math.PI / 2, W: Math.PI, S: -Math.PI / 2 };
export const AQUEDUCT_WATER = 0x29a8df;

function boxKit(): AqueductKit {
  const stone = new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.88, metalness: 0.04 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xb9ac96, roughness: 0.9, metalness: 0.04 });
  const water = new THREE.MeshStandardMaterial({ color: AQUEDUCT_WATER, roughness: 0.22, metalness: 0.1 });
  const part = (name: string, material: THREE.MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number): AqueductPart => ({
    name, slot: name.startsWith('arm_') ? 'arm' : 'pier', water: material === water, material,
    geometry: new THREE.BoxGeometry(w, h, d).translate(x, y, 0),
  });
  return [
    part('pier_stone', stone, 0.28, 0.96, 0.28, 0, 0.48),
    part('pier_trim', trim, 0.38, 0.12, 0.38, 0, 1),
    part('pier_water', water, 0.26, 0.04, 0.26, 0, 1.07),
    part('arm_stone', stone, 0.54, 0.28, 0.26, 0.25, 0.9),
    part('arm_water', water, 0.54, 0.04, 0.16, 0.25, 1.06),
  ];
}

export const AQUEDUCT_BOXES: AqueductKit = boxKit();

/** Low ground-level open Roman stone side canal (~0.24 cell height), tinted by water pressure. */
function sideCanalKit(): AqueductKit {
  const stone = new THREE.MeshStandardMaterial({ color: 0xd5cab4, roughness: 0.9, metalness: 0.04 });
  const curb = new THREE.MeshStandardMaterial({ color: 0xbcb09a, roughness: 0.88, metalness: 0.04 });
  const water = new THREE.MeshStandardMaterial({ color: AQUEDUCT_WATER, roughness: 0.2, metalness: 0.1 });
  const part = (name: string, material: THREE.MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z = 0): AqueductPart => ({
    name, slot: name.startsWith('arm_') ? 'arm' : 'pier', water: material === water, material,
    geometry: new THREE.BoxGeometry(w, h, d).translate(x, y, z),
  });
  return [
    // Center junction basin
    part('pier_canal_bed', stone, 0.40, 0.08, 0.40, 0, 0.04),
    part('pier_canal_post_nw', curb, 0.10, 0.18, 0.10, -0.16, 0.13, -0.16),
    part('pier_canal_post_ne', curb, 0.10, 0.18, 0.10, 0.16, 0.13, -0.16),
    part('pier_canal_post_sw', curb, 0.10, 0.18, 0.10, -0.16, 0.13, 0.16),
    part('pier_canal_post_se', curb, 0.10, 0.18, 0.10, 0.16, 0.13, 0.16),
    part('pier_canal_water', water, 0.26, 0.04, 0.26, 0, 0.14),
    // Half-tile channel arm towards +x
    part('arm_canal_bed', stone, 0.54, 0.08, 0.40, 0.25, 0.04),
    part('arm_canal_curb_l', curb, 0.36, 0.16, 0.08, 0.34, 0.14, -0.16),
    part('arm_canal_curb_r', curb, 0.36, 0.16, 0.08, 0.34, 0.14, 0.16),
    part('arm_canal_water', water, 0.54, 0.04, 0.24, 0.25, 0.14),
  ];
}

export const SIDE_CANAL_KIT: AqueductKit = sideCanalKit();

/**
 * Stone castellum step-down & sluice chute attached to a Main Aqueduct pier where it
 * splinters into a ground-level Side Canal (oriented towards +x).
 */
function castellumSpoutKit(): AqueductKit {
  const stone = new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.88, metalness: 0.04 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xb9ac96, roughness: 0.9, metalness: 0.04 });
  const water = new THREE.MeshStandardMaterial({ color: AQUEDUCT_WATER, roughness: 0.2, metalness: 0.1 });
  const boxPart = (name: string, material: THREE.MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z = 0, rotZ = 0): AqueductPart => {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (rotZ) geo.rotateZ(rotZ);
    geo.translate(x, y, z);
    return { name, slot: 'arm', water: material === water, material, geometry: geo };
  };
  // Chute runs from (x=0.20, y=0.92) down to (x=0.46, y=0.16): dx=0.26, dy=-0.76 -> length ~0.80, angle ~-1.24 rad
  const chuteAngle = Math.atan2(-0.76, 0.26);
  const chuteLen = Math.hypot(0.26, 0.76);
  return [
    // Upper stone castellum distribution box projecting off the aqueduct pier
    boxPart('arm_castellum_box', stone, 0.24, 0.30, 0.36, 0.18, 0.90),
    boxPart('arm_castellum_cap', trim, 0.28, 0.06, 0.40, 0.18, 1.07),
    boxPart('arm_castellum_buttress', stone, 0.22, 0.74, 0.28, 0.22, 0.37),
    // Sloped stone sluice chute & side rails descending to ground-level canal height
    boxPart('arm_chute_bed', trim, chuteLen, 0.07, 0.26, 0.33, 0.54, 0, chuteAngle),
    boxPart('arm_chute_wall_l', stone, chuteLen, 0.12, 0.05, 0.34, 0.55, -0.11, chuteAngle),
    boxPart('arm_chute_wall_r', stone, chuteLen, 0.12, 0.05, 0.34, 0.55, 0.11, chuteAngle),
    boxPart('arm_chute_water', water, chuteLen * 0.96, 0.04, 0.16, 0.35, 0.56, 0, chuteAngle),
    // Catch-basin apron meeting the neighbouring Side Canal seamlessly
    boxPart('arm_basin_apron', stone, 0.20, 0.12, 0.40, 0.44, 0.06),
    boxPart('arm_basin_curb_l', trim, 0.20, 0.16, 0.08, 0.44, 0.14, -0.16),
    boxPart('arm_basin_curb_r', trim, 0.20, 0.16, 0.08, 0.44, 0.14, 0.16),
    boxPart('arm_basin_water', water, 0.18, 0.04, 0.24, 0.44, 0.14),
  ];
}

export const CASTELLUM_SPOUT_KIT: AqueductKit = castellumSpoutKit();

/** Reads a kit from a loaded GLB scene. Throws when it is not one. */
export function aqueductKitFrom(scene: THREE.Object3D): AqueductKit {
  const kit: AqueductPart[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const slot = /^(pier|arm)_/.exec(child.name)?.[1] as AqueductPart['slot'] | undefined;
    if (!slot || !(child.material instanceof THREE.MeshStandardMaterial)) throw new Error(`Unexpected aqueduct part "${child.name}"`);
    kit.push({
      name: child.name, slot, water: child.name.endsWith('_water'), material: child.material,
      geometry: child.geometry.clone().applyMatrix4(child.matrixWorld),
    });
  });
  if (!kit.some(p => p.slot === 'pier') || !kit.some(p => p.slot === 'arm')) throw new Error('An aqueduct needs pier_* and arm_* meshes');
  return kit;
}

const kits = new Map<string, AqueductKit>();
const pending = new Map<string, Promise<AqueductKit | null>>();

function modelUrl(cultureId?: string): string | undefined {
  return (cultureId ? resolveTownCulture(cultureId) : getActiveCulture()).aqueductModelUrl;
}

/** The kit of a culture (by default the active one), once loaded. */
export function getAqueductKit(cultureId?: string): AqueductKit | null {
  return kits.get(modelUrl(cultureId) ?? '') ?? null;
}

/** Fetches a culture's kit; null when it has none or it fails, which a later call tries again. */
export function loadAqueductKit(cultureId?: string): Promise<AqueductKit | null> {
  const url = modelUrl(cultureId);
  // Node-side tests do not fetch browser assets.
  if (!url || typeof window === 'undefined') return Promise.resolve(null);
  const ready = kits.get(url);
  if (ready) return Promise.resolve(ready);
  let request = pending.get(url);
  if (!request) {
    const started: Promise<AqueductKit | null> = import('three/addons/loaders/GLTFLoader.js')
      .then(async ({ GLTFLoader }) => {
        const kit = aqueductKitFrom((await new GLTFLoader().loadAsync(url)).scene);
        // The cart may have been taken out meanwhile.
        if (pending.get(url) !== started) return null;
        kits.set(url, kit);
        return kit;
      })
      .catch(error => {
        console.warn('Aqueduct model unavailable; keeping the plain one.', error);
        return null;
      })
      .finally(() => { if (pending.get(url) === started) pending.delete(url); });
    pending.set(url, request = started);
  }
  return request;
}

/** Drops a kit whose cart was taken out, so another version at the same address is read afresh. */
export function forgetAqueductKit(url: string): void {
  pending.delete(url);
  for (const { geometry, material } of kits.get(url) ?? []) {
    geometry.dispose();
    material.dispose();
  }
  kits.delete(url);
}

/** One tile centred on the origin, with its own geometry and materials, for previews and the gallery. */
/** One low ground-level Roman Side Canal tile centred on the origin, for previews and the gallery. */
export function createSideCanalTile(directions: readonly AqueductDirection[]): THREE.Group {
  return createAqueductTile(directions, SIDE_CANAL_KIT);
}

export function createAqueductTile(directions: readonly AqueductDirection[], kit: AqueductKit = getAqueductKit() ?? AQUEDUCT_BOXES): THREE.Group {
  const group = new THREE.Group();
  for (const part of kit) {
    for (const yaw of part.slot === 'pier' ? [0] : directions.map(d => AQUEDUCT_YAW[d])) {
      const mesh = new THREE.Mesh(part.geometry.clone(), part.material.clone());
      mesh.name = part.name;
      mesh.rotation.y = yaw;
      group.add(mesh);
    }
  }
  return group;
}
