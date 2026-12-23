import * as THREE from 'three';
import { simplifyGlass } from './Glass.js';
import { rigVehicleWheels } from './VehicleWheels.js';

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  flasher?: 'red' | 'blue';
  lights?: boolean;
}

interface DoorPart {
  name: 'front-door-left' | 'front-door-right' | 'rear-door-left' | 'rear-door-right';
  side: -1 | 1;
  row: 'front' | 'rear';
  pivot: THREE.Vector3;
  parts: Part[];
}

export interface PoliceCarModel {
  parts: Part[];
  doors: DoorPart[];
}

export interface LootBagModel {
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
}

interface PoliceDoorRig {
  front: Record<-1 | 1, THREE.Group | undefined>;
  rear: Record<-1 | 1, THREE.Group | undefined>;
}

/**
 * The GLB is ~0.57 long: under the service wrapper's 0.9 that drew the cruiser half again
 * as long as traffic (unit-length GLBs x CAR_SCALE ~= 0.34). Baked in so the fleet, the
 * station forecourt and the arrest sequence all share one size: ~0.385 once wrapped.
 */
export const POLICE_CAR_SCALE = 0.75;

/** Rear prisoner compartment bench center in cruiser local coordinates (+X forward, +Y up). */
export const POLICE_BACKSEAT_LOCAL = {
  x: -0.072 * POLICE_CAR_SCALE, y: 0.068 * POLICE_CAR_SCALE, z: 0,
} as const;

const FRONT_DOOR_MAX_RAD = Math.PI * 0.38; // ~68 deg
const REAR_DOOR_MAX_RAD = Math.PI * 0.40;  // ~72 deg

const DOOR_SPECS: Record<DoorPart['name'], { side: -1 | 1; row: 'front' | 'rear' }> = {
  'front-door-left': { side: -1, row: 'front' },
  'front-door-right': { side: 1, row: 'front' },
  'rear-door-left': { side: -1, row: 'rear' },
  'rear-door-right': { side: 1, row: 'rear' },
};

let pendingCar: Promise<PoliceCarModel> | undefined;
let pendingLootBag: Promise<LootBagModel> | undefined;

function flasherKind(materialName: string): 'red' | 'blue' | undefined {
  if (materialName === 'police-flasher-red') return 'red';
  if (materialName === 'police-flasher-blue') return 'blue';
  return undefined;
}

export function preparePoliceCar(scene: THREE.Object3D): PoliceCarModel {
  scene.updateMatrixWorld(true);
  const parts: Part[] = [];
  const doors: DoorPart[] = [];
  const doorNodes = new Map<THREE.Object3D, DoorPart['name']>();

  scene.traverse(node => {
    if (node.name in DOOR_SPECS) doorNodes.set(node, node.name as DoorPart['name']);
  });

  const bounds = new THREE.Box3();
  const doorMeshes = new Map<DoorPart['name'], { node: THREE.Object3D; meshes: THREE.Mesh[] }>();
  for (const [node, name] of doorNodes) doorMeshes.set(name, { node, meshes: [] });

  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    if (Array.isArray(child.material)) throw new Error('Expected one material per police car primitive');
    simplifyGlass(child.material);
    if (child.material.transparent && child.material.opacity < 1 && child.material.userData.glassOpacity === undefined) {
      child.material.userData.glassOpacity = child.material.opacity;
      child.material.depthWrite = false;
    }

    let ownerDoor: DoorPart['name'] | undefined;
    for (let p: THREE.Object3D | null = child.parent; p; p = p.parent) {
      const found = doorNodes.get(p);
      if (found) { ownerDoor = found; break; }
    }

    const worldGeo = child.geometry.clone().applyMatrix4(child.matrixWorld);
    worldGeo.computeBoundingBox();
    bounds.union(worldGeo.boundingBox!);

    if (ownerDoor) {
      worldGeo.dispose();
      doorMeshes.get(ownerDoor)!.meshes.push(child);
    } else {
      const fk = flasherKind(child.material.name);
      parts.push({ geometry: worldGeo, material: child.material, flasher: fk, lights: !!fk });
    }
  });

  const size = bounds.getSize(new THREE.Vector3());
  if ((!parts.length && !doors.length) || ![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0)) {
    throw new Error('Police car has invalid geometry');
  }

  const center = bounds.getCenter(new THREE.Vector3());
  const offset = new THREE.Vector3(-center.x, -bounds.min.y, -center.z);

  for (const part of parts) {
    part.geometry.translate(offset.x, offset.y, offset.z).scale(POLICE_CAR_SCALE, POLICE_CAR_SCALE, POLICE_CAR_SCALE);
  }

  for (const [name, entry] of doorMeshes) {
    if (!entry.meshes.length) continue;
    const spec = DOOR_SPECS[name];
    const pivotWorld = new THREE.Vector3().setFromMatrixPosition(entry.node.matrixWorld);
    const invPivot = entry.node.matrixWorld.clone().invert();
    const doorParts: Part[] = [];
    for (const mesh of entry.meshes) {
      const rel = new THREE.Matrix4().multiplyMatrices(invPivot, mesh.matrixWorld);
      const localGeo = mesh.geometry.clone().applyMatrix4(rel).scale(POLICE_CAR_SCALE, POLICE_CAR_SCALE, POLICE_CAR_SCALE);
      const mat = mesh.material as THREE.Material;
      const fk = flasherKind(mat.name);
      doorParts.push({ geometry: localGeo, material: mat, flasher: fk, lights: !!fk });
    }
    doors.push({
      name,
      side: spec.side,
      row: spec.row,
      pivot: pivotWorld.add(offset).multiplyScalar(POLICE_CAR_SCALE),
      parts: doorParts,
    });
  }

  return { parts, doors };
}

export function loadPoliceCar(): Promise<PoliceCarModel> {
  return pendingCar ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/police-car/police-car.glb`);
    const model = preparePoliceCar(scene);
    scene.traverse(child => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
    return model;
  }).catch(error => { pendingCar = undefined; throw error; });
}

/** Instance materials for flashers; geometry and original materials remain cached. */
export function createPoliceCar(model: PoliceCarModel): { group: THREE.Group; flashers: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group();
  group.name = 'imported-police-car';

  const redMat = new THREE.MeshStandardMaterial({
    name: 'police-flasher-red',
    color: 0xff1744,
    emissive: 0xff1744,
    emissiveIntensity: 0.15,
    roughness: 0.22,
  });
  const blueMat = new THREE.MeshStandardMaterial({
    name: 'police-flasher-blue',
    color: 0x2979ff,
    emissive: 0x2979ff,
    emissiveIntensity: 0.15,
    roughness: 0.22,
  });
  const flashers: THREE.MeshStandardMaterial[] = [redMat, blueMat];

  const resolveMat = (part: Part): THREE.Material =>
    part.flasher === 'red' ? redMat : part.flasher === 'blue' ? blueMat : part.material;

  for (const part of model.parts) {
    const mesh = new THREE.Mesh(part.geometry, resolveMat(part));
    mesh.name = part.material.name || 'police-part';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const doorRig: PoliceDoorRig = {
    front: { [-1]: undefined, [1]: undefined },
    rear: { [-1]: undefined, [1]: undefined },
  };

  for (const door of model.doors) {
    const pivot = new THREE.Group();
    pivot.name = door.name;
    pivot.position.copy(door.pivot);
    for (const part of door.parts) {
      const mesh = new THREE.Mesh(part.geometry, resolveMat(part));
      mesh.name = `${door.name}-${part.material.name || 'panel'}`;
      mesh.receiveShadow = true;
      pivot.add(mesh);
    }
    group.add(pivot);
    doorRig[door.row][door.side] = pivot;
  }

  group.userData.policeDoors = doorRig;
  group.userData.disposeVehicle = () => {
    flashers.forEach(material => material.dispose());
    const disposePrisoner = group.userData.disposePrisoner as (() => void) | undefined;
    disposePrisoner?.();
    group.userData.disposePrisoner = undefined;
  };

  rigVehicleWheels(group, 'police');
  return { group, flashers };
}

function findPoliceDoorRig(root: THREE.Object3D): PoliceDoorRig | undefined {
  let rig = root.userData.policeDoors as PoliceDoorRig | undefined;
  if (rig) return rig;
  root.traverse(child => {
    if (!rig && child.userData.policeDoors) rig = child.userData.policeDoors as PoliceDoorRig;
  });
  return rig;
}

export function hasPoliceFrontDoors(root: THREE.Object3D): boolean {
  const rig = findPoliceDoorRig(root);
  return !!(rig?.front[-1] && rig?.front[1]);
}

export function posePoliceFrontDoor(root: THREE.Object3D, side: -1 | 1, amount: number): void {
  const rig = findPoliceDoorRig(root);
  const pivot = rig?.front[side];
  if (!pivot) return;
  const t = Math.max(0, Math.min(1, amount));
  pivot.rotation.y = side * FRONT_DOOR_MAX_RAD * t;
}

export function posePoliceRearDoor(root: THREE.Object3D, side: -1 | 1, amount: number): void {
  const rig = findPoliceDoorRig(root);
  const pivot = rig?.rear[side];
  if (!pivot) return;
  const t = Math.max(0, Math.min(1, amount));
  pivot.rotation.y = side * REAR_DOOR_MAX_RAD * t;
}

export function prepareLootBag(scene: THREE.Object3D): LootBagModel {
  scene.updateMatrixWorld(true);
  const parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
  const bounds = new THREE.Box3();
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    if (Array.isArray(child.material)) throw new Error('Expected one material per loot bag primitive');
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
    parts.push({ geometry, material: child.material });
  });
  if (!parts.length) throw new Error('Loot bag has no geometry');
  const center = bounds.getCenter(new THREE.Vector3());
  for (const part of parts) part.geometry.translate(-center.x, -bounds.min.y, -center.z);
  return { parts };
}

export function loadLootBag(): Promise<LootBagModel> {
  return pendingLootBag ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/police-car/loot-bag.glb`);
    const model = prepareLootBag(scene);
    scene.traverse(child => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
    return model;
  }).catch(error => { pendingLootBag = undefined; throw error; });
}

export function createLootBag(model: LootBagModel): THREE.Group {
  const group = new THREE.Group();
  group.name = 'loot-bag';
  for (const part of model.parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.name = part.material.name || 'loot-part';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
