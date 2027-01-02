import * as THREE from 'three';
import type { CultureBoatCrew } from '@cityzen/shared';
import { simplifyGlass } from './Glass.js';

export type DLCBoatRole = 'cargo' | 'ferry' | 'sailboat' | 'yacht' | 'fishing' | 'superyacht';

export interface DLCBoatSpec {
  id: string;
  url: string;
  roles?: DLCBoatRole[];
  /** When set, this boat only spawns when the matching culture is active. */
  cultureId?: string;
  /** In cells. Without it the boat is as long as the vessel it stands in for. */
  length?: number;
  /** Depth of the keel below the waterline, as a share of the length. */
  draft?: number;
  /** Where the game's own people are aboard, in the model's units. */
  crew?: CultureBoatCrew[];
}

/** A place for someone aboard, in the boat's own frame: between their feet, and the way they face. */
export interface BoatCrewPlace { pose: CultureBoatCrew['pose']; yaw: number; position: THREE.Vector3 }

interface LoadedBoatProto {
  parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>;
  rawLength: number;
  rawBeam: number;
  /** What was added to the model's own coordinates to centre it with its keel at 0. */
  shift: THREE.Vector3;
}

const specs = new Map<string, DLCBoatSpec>();
const loaded = new Map<string, LoadedBoatProto>();
const pending = new Map<string, Promise<boolean>>();
let activeCultureId: string | undefined;
let exclusiveCultureMode = false;

export function registerDLCBoatModel(
  id: string,
  url: string,
  options: Omit<DLCBoatSpec, 'id' | 'url'> = {},
): void {
  specs.set(id, {
    id,
    url,
    roles: options.roles,
    cultureId: options.cultureId,
    length: options.length,
    draft: options.draft,
    crew: options.crew,
  });
}

export function unregisterDLCBoatModel(id: string): void {
  const removed = specs.get(id);
  if (!removed) return;
  specs.delete(id);
  pending.delete(removed.url);
}

export function setActiveCultureBoatFilter(cultureId: string | undefined, exclusive = false): void {
  activeCultureId = cultureId;
  exclusiveCultureMode = Boolean(cultureId && exclusive);
}

export function isExclusiveCultureBoatMode(): boolean {
  return exclusiveCultureMode;
}

export function getActiveDLCBoatSpecs(
  cultureId: string | undefined = activeCultureId,
): DLCBoatSpec[] {
  const list: DLCBoatSpec[] = [];
  for (const spec of specs.values()) {
    if (cultureId) {
      if (spec.cultureId === cultureId || (!exclusiveCultureMode && !spec.cultureId)) {
        list.push(spec);
      }
    } else if (!spec.cultureId) {
      list.push(spec);
    }
  }
  return list;
}

export function pickDLCBoatSpecForRole(role: DLCBoatRole): DLCBoatSpec | undefined {
  const all = getActiveDLCBoatSpecs();
  if (!all.length) return undefined;
  const matching = all.filter(s => s.roles?.includes(role));
  const pool = matching.length ? matching : all;
  return pool[Math.floor(Math.random() * pool.length)];
}

/** A loaded boat of the era's own for this role, in an era that also has the modern ones. */
export function hasPackBoatForRole(role: DLCBoatRole): boolean {
  return getActiveDLCBoatSpecs().some(spec => spec.cultureId && spec.roles?.includes(role) && loaded.has(spec.url));
}

export function loadDLCBoatModel(spec: DLCBoatSpec): Promise<boolean> {
  if (loaded.has(spec.url)) return Promise.resolve(true);
  if (typeof window === 'undefined') return Promise.resolve(false);
  const existing = pending.get(spec.url);
  if (existing) return existing;

  const job = (async () => {
    try {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/libs/meshopt_decoder.module.js'),
      ]);
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(spec.url);
      gltf.scene.updateMatrixWorld(true);
      const parts: LoadedBoatProto['parts'] = [];
      const bounds = new THREE.Box3();
      gltf.scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
        geometry.computeBoundingBox();
        if (geometry.boundingBox) bounds.union(geometry.boundingBox);
        const mat = Array.isArray(child.material) ? child.material[0] : child.material;
        if (mat) simplifyGlass(mat);
        parts.push({ geometry, material: mat });
      });
      if (!parts.length || bounds.isEmpty()) return false;
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      // Center X/Z at 0 and sit the keel on Y=0
      for (const p of parts) {
        p.geometry.translate(-center.x, -bounds.min.y, -center.z);
      }
      loaded.set(spec.url, { parts, rawLength: Math.max(size.x, 0.01), rawBeam: size.z, shift: new THREE.Vector3(-center.x, -bounds.min.y, -center.z) });
      return true;
    } catch (err) {
      console.warn(`Failed to load DLC boat model "${spec.id}" (${spec.url}):`, err);
      return false;
    } finally {
      pending.delete(spec.url);
    }
  })();

  pending.set(spec.url, job);
  return job;
}

/**
 * Instantiates a loaded DLC boat scaled to its own length or else `targetLength` (in cell units, bow +X, waterline Y=0).
 * Triggers async loading and returns null if the GLB has not finished loading yet.
 */
export function createDLCBoatMesh(role: DLCBoatRole, targetLength: number): THREE.Group | null {
  const spec = pickDLCBoatSpecForRole(role);
  if (!spec) return null;
  const proto = loaded.get(spec.url);
  if (!proto) {
    void loadDLCBoatModel(spec);
    return null;
  }

  const group = new THREE.Group();
  group.name = `dlc-boat-${spec.id}`;
  const scale = (spec.length ?? targetLength) / proto.rawLength;
  if (spec.length) group.userData.hull = { length: spec.length, beam: proto.rawBeam * scale };
  for (const part of proto.parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.scale.setScalar(scale);
    mesh.position.y = -(spec.draft ?? 0) * proto.rawLength * scale;
    group.add(mesh);
  }
  if (spec.crew?.length) {
    const up = (spec.draft ?? 0) * proto.rawLength;
    group.userData.crew = spec.crew.map(({ at: [x, y, z], turn = 0, pose }): BoatCrewPlace => ({
      pose, yaw: Math.PI / 2 + turn * Math.PI / 180,
      position: new THREE.Vector3(x, y - up, z).add(proto.shift).multiplyScalar(scale),
    }));
  }
  return group;
}
