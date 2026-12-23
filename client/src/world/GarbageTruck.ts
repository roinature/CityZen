import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  flasher?: 'amber';
}

interface ArticulatedPart {
  name: 'hopper-blade' | 'hopper-tailgate';
  position: THREE.Vector3;
  parts: Part[];
}

export interface GarbageTruckModel {
  parts: Part[];
  articulated: ArticulatedPart[];
}

let pendingTruck: Promise<GarbageTruckModel> | undefined;
let pendingTrashCart: Promise<THREE.Group> | undefined;
let pendingVacuumWand: Promise<THREE.Group> | undefined;

function flasherKind(materialName: string): 'amber' | undefined {
  return materialName === 'garbage-flasher-amber' ? 'amber' : undefined;
}

const ARTICULATED_NAMES = ['hopper-blade', 'hopper-tailgate'] as const;
type ArticulatedName = typeof ARTICULATED_NAMES[number];

/** Bake the loaded garbage truck GLB into a grounded +X-facing model with articulated hopper blade & tailgate. */
export function prepareGarbageTruck(scene: THREE.Object3D): GarbageTruckModel {
  scene.updateMatrixWorld(true);
  const parts: Part[] = [];
  const articulated: ArticulatedPart[] = [];
  const nodes = new Map<ArticulatedName, THREE.Object3D>();
  for (const name of ARTICULATED_NAMES) {
    const node = scene.getObjectByName(name);
    if (node) nodes.set(name, node);
  }
  const insideArticulated = (obj: THREE.Object3D): ArticulatedName | undefined => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur.name === 'hopper-blade' || cur.name === 'hopper-tailgate') return cur.name;
      cur = cur.parent;
    }
    return undefined;
  };

  const buckets = new Map<ArticulatedName, Part[]>();
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    if (Array.isArray(child.material)) throw new Error('Expected one material per garbage truck primitive');
    const artName = insideArticulated(child);
    const geometry = child.geometry.clone();
    if (artName) {
      const node = nodes.get(artName)!;
      const rel = new THREE.Matrix4().multiplyMatrices(node.matrixWorld.clone().invert(), child.matrixWorld);
      geometry.applyMatrix4(rel);
      const list = buckets.get(artName) ?? [];
      list.push({ geometry, material: child.material, flasher: flasherKind(child.material.name) });
      buckets.set(artName, list);
    } else {
      geometry.applyMatrix4(child.matrixWorld);
      parts.push({ geometry, material: child.material, flasher: flasherKind(child.material.name) });
    }
  });

  if (!parts.length) throw new Error('Garbage truck has no geometry');
  for (const name of ARTICULATED_NAMES) {
    const node = nodes.get(name);
    const list = buckets.get(name);
    if (node && list?.length) {
      const pos = new THREE.Vector3();
      node.getWorldPosition(pos);
      articulated.push({ name, position: pos, parts: list });
    }
  }
  return { parts, articulated };
}

export function loadGarbageTruck(): Promise<GarbageTruckModel> {
  return pendingTruck ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/garbage-truck/garbage-truck.glb`);
    const model = prepareGarbageTruck(scene);
    scene.traverse(child => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
    return model;
  }).catch(error => { pendingTruck = undefined; throw error; });
}

export function createGarbageTruck(model: GarbageTruckModel): { group: THREE.Group; flashers: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group();
  group.name = 'imported-garbage-truck';

  const amberFlasher = new THREE.MeshStandardMaterial({
    name: 'garbage-flasher-amber', color: 0xffab00, emissive: 0xff8f00, emissiveIntensity: 0.25, roughness: 0.2, metalness: 0.15,
  });
  const flashers = [amberFlasher];
  const materialFor = (part: Part): THREE.Material => part.flasher === 'amber' ? amberFlasher : part.material;

  for (const part of model.parts) {
    const mesh = new THREE.Mesh(part.geometry, materialFor(part));
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const art of model.articulated) {
    const pivot = new THREE.Group();
    pivot.name = art.name;
    pivot.position.copy(art.position);
    for (const part of art.parts) {
      const mesh = new THREE.Mesh(part.geometry, materialFor(part));
      mesh.receiveShadow = true;
      pivot.add(mesh);
    }
    group.add(pivot);
  }

  group.userData.disposeVehicle = () => flashers.forEach(m => m.dispose());
  rigVehicleWheels(group, 'garbage');
  return { group, flashers };
}

/**
 * Pose the rear compactor hopper tailgate and sweeping packer blade.
 * @param tailgateAmount 0 = closed flush, 1 = lifted open for trash dumping (~41 deg).
 * @param bladeAmount 0 = retracted high, 1 = swept down & inward crushing trash (~46 deg).
 */
export function poseGarbageHopper(root: THREE.Object3D, tailgateAmount: number, bladeAmount: number): void {
  const t = Math.max(0, Math.min(1, tailgateAmount));
  const b = Math.max(0, Math.min(1, bladeAmount));
  const tailgate = root.getObjectByName('hopper-tailgate');
  const blade = root.getObjectByName('hopper-blade');
  if (tailgate) tailgate.rotation.z = t > 0 ? -t * 0.72 : 0;
  if (blade) blade.rotation.z = b * 0.80;
}

export function loadTrashCart(): Promise<THREE.Group> {
  return pendingTrashCart ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/garbage-truck/trash-cart.glb`);
    return scene;
  }).catch(error => { pendingTrashCart = undefined; throw error; });
}

/** Clone a loaded trash cart GLB or build a compact procedural fallback. */
export function createTrashCart(template?: THREE.Object3D): { group: THREE.Group; dispose: () => void } {
  if (template) {
    const group = new THREE.Group();
    group.name = 'trash-cart-instance';
    group.add(template.clone(true));
    group.traverse(o => { if (o instanceof THREE.Mesh) o.receiveShadow = true; });
    return { group, dispose: () => { group.removeFromParent(); } };
  }
  const group = new THREE.Group();
  group.name = 'trash-cart-fallback';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const binMat = new THREE.MeshStandardMaterial({ color: 0x2a5c34, roughness: 0.6 });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0x1e3f24, roughness: 0.55 });
  const bagMat = new THREE.MeshStandardMaterial({ color: 0x1c2024, roughness: 0.65 });
  mats.push(binMat, lidMat, bagMat);
  const bodyGeo = new THREE.BoxGeometry(0.056, 0.095, 0.054);
  geos.push(bodyGeo);
  const body = new THREE.Mesh(bodyGeo, binMat);
  body.position.set(0, 0.055, 0);
  group.add(body);
  const lid = new THREE.Group();
  lid.name = 'cart-lid';
  lid.position.set(-0.028, 0.106, 0);
  const lidGeo = new THREE.BoxGeometry(0.066, 0.010, 0.062);
  geos.push(lidGeo);
  const lidMesh = new THREE.Mesh(lidGeo, lidMat);
  lidMesh.position.set(0.030, 0.004, 0);
  lid.add(lidMesh);
  group.add(lid);
  const bags = new THREE.Group();
  bags.name = 'cart-bags';
  const bagGeo = new THREE.DodecahedronGeometry(0.018, 1);
  geos.push(bagGeo);
  const bagMesh = new THREE.Mesh(bagGeo, bagMat);
  bagMesh.position.set(0, 0.098, 0);
  bags.add(bagMesh);
  group.add(bags);
  return {
    group,
    dispose: () => {
      group.removeFromParent();
      geos.forEach(g => g.dispose());
      mats.forEach(m => m.dispose());
    },
  };
}

/** Open or close the wheeled trash cart's hinged lid (0 = closed, 1 = flipped open). */
export function poseTrashCartLid(cart: THREE.Object3D, openAmount: number): void {
  const clamped = Math.max(0, Math.min(1, openAmount));
  const lid = cart.getObjectByName('cart-lid');
  if (lid) lid.rotation.z = clamped * 1.85;
}

/** Toggle visibility of the trash bags inside the wheeled cart. */
export function setTrashCartBagsVisible(cart: THREE.Object3D, visible: boolean): void {
  const bags = cart.getObjectByName('cart-bags');
  if (bags) bags.visible = visible;
}

export function loadVacuumWand(): Promise<THREE.Group> {
  return pendingVacuumWand ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/garbage-truck/vacuum-wand.glb`);
    return scene;
  }).catch(error => { pendingVacuumWand = undefined; throw error; });
}

/** Clone a loaded sewage vacuum wand GLB or build a compact procedural fallback. */
export function createVacuumWand(template?: THREE.Object3D): { group: THREE.Group; dispose: () => void } {
  if (template) {
    const group = new THREE.Group();
    group.name = 'vacuum-wand-instance';
    group.add(template.clone(true));
    group.traverse(o => { if (o instanceof THREE.Mesh) o.receiveShadow = true; });
    return { group, dispose: () => { group.removeFromParent(); } };
  }
  const group = new THREE.Group();
  group.name = 'vacuum-wand-fallback';
  const pipeGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.14, 10);
  pipeGeo.rotateZ(Math.PI / 2);
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.35, metalness: 0.7 });
  const nozzleGeo = new THREE.BoxGeometry(0.014, 0.012, 0.044);
  const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x262e35, roughness: 0.55, metalness: 0.4 });
  const pipe = new THREE.Mesh(pipeGeo, pipeMat);
  const nozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
  nozzle.position.set(0.088, -0.012, 0);
  group.add(pipe, nozzle);
  return {
    group,
    dispose: () => {
      group.removeFromParent();
      pipeGeo.dispose(); nozzleGeo.dispose();
      pipeMat.dispose(); nozzleMat.dispose();
    },
  };
}
