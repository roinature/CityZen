import * as THREE from 'three';
import { gunPartOf, gunRigSpecOf, prepareGunParts, installVehicleGunRig, type GunPart, type GunRigSpec } from './VehicleGunRig.js';
import { installVehicleTracks, trimTrackGroundPads, type TrackBeltSpec } from './VehicleTracks.js';
import { UNITS_PER_METRE } from '@cityzen/shared';
import { simplifyGlass } from './Glass.js';
import { draftSpecOf, type DraftSpec } from '@cityzen/shared';
import { assembleVehicle, prepareVehicleJoints, restBounds, vehicleJointOf, draftAnimalOf, walkFramesOf, type VehicleJoints, type VehiclePart } from './DLCVehicleJoints.js';

export type DLCServiceVehicleRole = 'police' | 'fire' | 'ambulance' | 'garbage' | 'bus' | 'taxi' | 'construction';

export interface DLCVehicleSpec {
  weapon?: 'cannon' | 'machine-gun';
  id: string;
  url: string;
  /** Optional real-world length in metres; defaults to the GLB's native X extent. */
  lengthMeters?: number;
  /** Speed multiplier relative to modern road traffic (default 0.7). */
  speedFactor: number;
  /** When set, replaces this service fleet vehicle instead of spawning as ambient traffic. */
  serviceRole?: DLCServiceVehicleRole;
  /** When set, this vehicle only spawns when the matching culture is active. */
  cultureId?: string;
  /** Whether this DLC vehicle has working headlights/taillights at night (default false). */
  hasLights?: boolean;  /** Animal that draws this vehicle, from the pack (or recognised by id). */
  drawnBy?: string;
  /** Build of an animal-drawn vehicle, from the pack. */
  draftBuild?: string;
  /** Display name, used only to recognise animal-drawn vehicles from older carts. */
  name?: string;
  /** Horse- or ox-drawn: drives with gaits instead of car handling. */
  draft?: DraftSpec;
}

interface LoadedVehicleProto {
  parts: VehiclePart[];
  gunParts: GunPart[];
  gunSpec?: GunRigSpec;
  joints?: VehicleJoints;
  tracks: TrackBeltSpec[];
  scale: number;
}

const specs = new Map<string, DLCVehicleSpec>();
const loaded = new Map<string, LoadedVehicleProto>();
const pending = new Map<string, Promise<boolean>>();
let activeCultureId: string | undefined;
let exclusiveCultureMode = false;

export function registerDLCVehicleModel(
  id: string,
  url: string,
  options: { weapon?: 'cannon' | 'machine-gun'; lengthMeters?: number; speedFactor?: number; serviceRole?: DLCServiceVehicleRole; cultureId?: string; hasLights?: boolean; drawnBy?: string; draftBuild?: string; name?: string } = {},
): void {
  const draft = draftSpecOf({ id, name: options.name, drawnBy: options.drawnBy, draftBuild: options.draftBuild }) ?? undefined;
  specs.set(id, {
    weapon: options.weapon,
    drawnBy: options.drawnBy,
    draftBuild: options.draftBuild,
    name: options.name,
    draft,
    id,
    url,
    lengthMeters: options.lengthMeters,
    speedFactor: options.speedFactor ?? 0.7,
    serviceRole: options.serviceRole,
    cultureId: options.cultureId,
    hasLights: Boolean(options.hasLights),
  });
}

export function unregisterDLCVehicleModel(id: string): void {
  const removed = specs.get(id);
  if (!removed) return;
  specs.delete(id);
  pending.delete(removed.url);
}

/** Looks up a registered DLC vehicle spec by its full scoped id (e.g. "imperial-rome:chariot"). */
export function getDLCVehicleSpecById(id: string): DLCVehicleSpec | undefined {
  return specs.get(id);
}

export function setActiveCultureVehicleFilter(cultureId: string | undefined, exclusive = false): void {
  activeCultureId = cultureId;
  exclusiveCultureMode = Boolean(cultureId && exclusive);
}

export function isExclusiveCultureVehicleMode(): boolean {
  return exclusiveCultureMode;
}

/**
 * Returns DLC ambient road vehicle specs eligible for the active culture.
 * Culture-scoped vehicles only spawn when their culture is active; service-role vehicles are excluded.
 */
export function getActiveDLCVehicleSpecs(
  cultureId: string | undefined = activeCultureId,
): DLCVehicleSpec[] {
  const list: DLCVehicleSpec[] = [];
  for (const spec of specs.values()) {
    if (spec.serviceRole) continue;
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

/** Returns the active culture's DLC override for a service vehicle fleet (police, fire, ambulance, garbage). */
export function getActiveDLCServiceVehicleSpec(
  role: DLCServiceVehicleRole,
  cultureId: string | undefined = activeCultureId,
): DLCVehicleSpec | undefined {
  let globalMatch: DLCVehicleSpec | undefined;
  for (const spec of specs.values()) {
    if (spec.serviceRole !== role) continue;
    if (cultureId && spec.cultureId === cultureId) return spec;
    if (!spec.cultureId) globalMatch = spec;
  }
  return globalMatch;
}

/** Every registered DLC vehicle spec (ambient and service), for era-aware lookups. */
export function getRegisteredDLCVehicleSpecs(): DLCVehicleSpec[] {
  return [...specs.values()];
}

/** The culture whose vehicles the traffic filter currently uses (undefined for the modern city). */
export function getActiveVehicleCultureId(): string | undefined {
  return activeCultureId;
}

/** Instantiates a loaded DLC service vehicle body inside ServiceVehicles's 0.9 wrapper scale. */
export function createDLCServiceVehicleBody(spec: DLCVehicleSpec): THREE.Group | null {
  const proto = loaded.get(spec.url);
  if (!proto) return null;
  const body = new THREE.Group();
  body.name = `dlc-service-${spec.id}`;
  body.userData.isDlcVehicle = true;
  body.userData.vehicleWeapon = spec.weapon;
  body.userData.hasLights = Boolean(spec.hasLights);
  body.userData.dlcVehicleId = spec.id;
  body.userData.trafficScale = proto.scale;
  if (spec.draft) body.userData.draft = spec.draft;
  const scale = proto.scale / 0.9;
  body.scale.setScalar(scale);
  assembleVehicle(body, proto.parts, proto.joints, proto.scale);
  installVehicleTracks(body, proto.tracks, proto.scale);
  installVehicleGunRig(body, proto.gunParts, proto.gunSpec);
  body.userData.disposeVehicle = () => { /* shared prototype geometry & materials */ };
  return body;
}

export function loadDLCVehicleModel(spec: DLCVehicleSpec): Promise<boolean> {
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
      const parts: VehiclePart[] = [];
      const gunParts: GunPart[] = [];
      const gunSpec = gunRigSpecOf(gltf.scene);
      const origins = new Map<string, THREE.Vector3>();
      const wheelRadii = new Map<string, number>();
      const tracks: TrackBeltSpec[] = [];
      const bounds = new THREE.Box3();
      gltf.scene.traverse(child => {
        if (Array.isArray(child.userData.trackBelts)) tracks.push(...child.userData.trackBelts);
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
        if (child.name === 'military-hull-and-fixed-tracks') trimTrackGroundPads(geometry, tracks);
        bounds.union(geometry.boundingBox = restBounds(geometry));
        const mat = Array.isArray(child.material) ? child.material[0] : child.material;
        if (mat) simplifyGlass(mat);
        const gunPart = gunPartOf(child);
        if (gunPart && gunSpec) { gunParts.push({ geometry, material: mat, part: gunPart }); return; }
        const joint = vehicleJointOf(child);
        if (joint && !origins.has(joint.name)) {
          origins.set(joint.name, joint.getWorldPosition(new THREE.Vector3()));
          const radius = joint.userData.wheelRadius;
          if (typeof radius === 'number' && Number.isFinite(radius) && radius > 0) wheelRadii.set(joint.name, radius);
        }
        parts.push({ geometry, material: mat, joint: joint?.name, walk: walkFramesOf(child), draft: draftAnimalOf(child) });
      });
      if (!parts.length || bounds.isEmpty()) return false;
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      // Center X/Z at 0 and sit bottom on Y=0
      for (const p of [...parts, ...gunParts]) {
        p.geometry.translate(-center.x, -bounds.min.y, -center.z);
      }
      for (const origin of origins.values()) origin.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
      const joints = prepareVehicleJoints(parts, origins, wheelRadii);
      if (gunSpec) prepareGunParts(gunParts, gunSpec, new THREE.Vector3(center.x, bounds.min.y, center.z));
      const rawLen = Math.max(size.x, 0.01);
      const targetMeters = spec.lengthMeters ?? rawLen;
      const scale = (targetMeters * UNITS_PER_METRE) / rawLen;
      // Authored track paths use the same source coordinates as the wheel pivots.
      for (const track of tracks) {
        track.path = track.path.map(([x, y]) => [x - center.x, y - bounds.min.y]);
        track.zCenters = track.zCenters.map(z => z - center.z);
      }
      loaded.set(spec.url, { parts, joints, tracks, gunParts, gunSpec, scale });
      return true;
    } catch (err) {
      console.warn(`Failed to load DLC vehicle model "${spec.id}" (${spec.url}):`, err);
      return false;
    } finally {
      pending.delete(spec.url);
    }
  })();

  pending.set(spec.url, job);
  return job;
}

/**
 * Instantiates a loaded DLC road vehicle facing +X, grounded on Y=0, scaled to street units.
 * Returns null if the GLB is still loading (caller can trigger loadDLCVehicleModel first).
 */
export function createDLCVehicleMesh(
  spec: DLCVehicleSpec,
  createShadow: () => THREE.Mesh,
): THREE.Group | null {
  const proto = loaded.get(spec.url);
  if (!proto) {
    void loadDLCVehicleModel(spec);
    return null;
  }

  const group = new THREE.Group();
  group.name = `dlc-vehicle-${spec.id}`;
  assembleVehicle(group, proto.parts, proto.joints, proto.scale);
  installVehicleTracks(group, proto.tracks, proto.scale);
  installVehicleGunRig(group, proto.gunParts, proto.gunSpec);
  const shadow = createShadow();
  // Match shadow scale to normalized mesh space
  shadow.scale.setScalar(1 / Math.max(proto.scale, 0.01) * UNITS_PER_METRE * 0.4);
  group.add(shadow);

  group.scale.setScalar(proto.scale);
  group.userData.trafficScale = proto.scale;
  group.userData.isDlcVehicle = true;
  group.userData.vehicleWeapon = spec.weapon;
  group.userData.hasLights = Boolean(spec.hasLights);
  group.userData.dlcVehicleId = spec.id;
  if (spec.draft) group.userData.draft = spec.draft;
  group.userData.speedFactor = spec.speedFactor;
  group.userData.disposeVehicle = () => {
    shadow.geometry.dispose();
    (shadow.material as THREE.Material).dispose();
  };
  return group;
}

/** The draft profile of a vehicle mesh, looking through service-vehicle wrappers; null for motor vehicles. */
export function draftOfMesh(mesh: THREE.Object3D | null | undefined): DraftSpec | null {
  if (!mesh) return null;
  const own = mesh.userData.draft as DraftSpec | undefined;
  if (own) return own;
  for (const child of mesh.children) {
    const d = child.userData.draft as DraftSpec | undefined;
    if (d) return d;
  }
  const id = mesh.userData.dlcVehicleId as string | undefined;
  return id ? specs.get(id)?.draft ?? null : null;
}
