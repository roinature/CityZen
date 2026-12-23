import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  flasher?: 'red' | 'white';
}

interface DoorPart {
  name: 'rear-door-left' | 'rear-door-right';
  position: THREE.Vector3;
  parts: Part[];
}

export interface AmbulanceModel {
  parts: Part[];
  doors: DoorPart[];
}

let pendingAmbulance: Promise<AmbulanceModel> | undefined;
let pendingGurney: Promise<THREE.Group> | undefined;

function flasherKind(materialName: string): 'red' | 'white' | undefined {
  if (materialName === 'ambulance-flasher-red') return 'red';
  if (materialName === 'ambulance-flasher-white') return 'white';
  return undefined;
}

/** Bake the loaded ambulance GLB into a grounded +X-facing model with articulated rear double doors. */
export function prepareAmbulance(scene: THREE.Object3D): AmbulanceModel {
  scene.updateMatrixWorld(true);
  const parts: Part[] = [];
  const doors: DoorPart[] = [];
  const doorNodes = new Map<string, THREE.Object3D>();
  for (const name of ['rear-door-left', 'rear-door-right'] as const) {
    const node = scene.getObjectByName(name);
    if (node) doorNodes.set(name, node);
  }
  const isInsideDoor = (obj: THREE.Object3D): string | undefined => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur.name === 'rear-door-left' || cur.name === 'rear-door-right') return cur.name;
      cur = cur.parent;
    }
    return undefined;
  };

  const doorBuckets = new Map<'rear-door-left' | 'rear-door-right', Part[]>();
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    if (Array.isArray(child.material)) throw new Error('Expected one material per ambulance primitive');
    const doorName = isInsideDoor(child) as 'rear-door-left' | 'rear-door-right' | undefined;
    const geometry = child.geometry.clone();
    if (doorName) {
      const doorNode = doorNodes.get(doorName)!;
      const rel = new THREE.Matrix4().multiplyMatrices(doorNode.matrixWorld.clone().invert(), child.matrixWorld);
      geometry.applyMatrix4(rel);
      const list = doorBuckets.get(doorName) ?? [];
      list.push({ geometry, material: child.material, flasher: flasherKind(child.material.name) });
      doorBuckets.set(doorName, list);
    } else {
      geometry.applyMatrix4(child.matrixWorld);
      parts.push({ geometry, material: child.material, flasher: flasherKind(child.material.name) });
    }
  });

  if (!parts.length) throw new Error('Ambulance has no geometry');
  for (const name of ['rear-door-left', 'rear-door-right'] as const) {
    const node = doorNodes.get(name);
    const list = doorBuckets.get(name);
    if (node && list?.length) {
      const pos = new THREE.Vector3();
      node.getWorldPosition(pos);
      doors.push({ name, position: pos, parts: list });
    }
  }
  return { parts, doors };
}

export function loadAmbulance(): Promise<AmbulanceModel> {
  return pendingAmbulance ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/ambulance/ambulance.glb`);
    const model = prepareAmbulance(scene);
    scene.traverse(child => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
    return model;
  }).catch(error => { pendingAmbulance = undefined; throw error; });
}

export function createAmbulance(model: AmbulanceModel): { group: THREE.Group; flashers: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group();
  group.name = 'imported-ambulance';

  const redFlasher = new THREE.MeshStandardMaterial({
    name: 'ambulance-flasher-red', color: 0xff1744, emissive: 0xff1744, emissiveIntensity: 0.2, roughness: 0.2, metalness: 0.1,
  });
  const whiteFlasher = new THREE.MeshStandardMaterial({
    name: 'ambulance-flasher-white', color: 0xf8fbff, emissive: 0xffffff, emissiveIntensity: 0.2, roughness: 0.2, metalness: 0.1,
  });
  const flashers = [redFlasher, whiteFlasher];

  const materialFor = (part: Part): THREE.Material =>
    part.flasher === 'red' ? redFlasher : part.flasher === 'white' ? whiteFlasher : part.material;

  for (const part of model.parts) {
    const mesh = new THREE.Mesh(part.geometry, materialFor(part));
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const door of model.doors) {
    const pivot = new THREE.Group();
    pivot.name = door.name;
    pivot.position.copy(door.position);
    for (const part of door.parts) {
      const mesh = new THREE.Mesh(part.geometry, materialFor(part));
      mesh.receiveShadow = true;
      pivot.add(mesh);
    }
    group.add(pivot);
  }

  group.userData.disposeVehicle = () => flashers.forEach(m => m.dispose());
  rigVehicleWheels(group, 'ambulance');
  return { group, flashers };
}

/** Swing the ambulance's rear double doors open (0 = closed, 1 = ~120° open). */
export function poseAmbulanceRearDoors(root: THREE.Object3D, amount: number): void {
  const clamped = Math.max(0, Math.min(1, amount));
  const angle = clamped * 2.1;
  const left = root.getObjectByName('rear-door-left');
  if (left) left.rotation.y = angle === 0 ? 0 : -angle;
  const right = root.getObjectByName('rear-door-right');
  if (right) right.rotation.y = angle;
}

export function loadGurney(): Promise<THREE.Group> {
  return pendingGurney ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/ambulance/gurney.glb`);
    return scene;
  }).catch(error => { pendingGurney = undefined; throw error; });
}

/** Create a gurney instance from the loaded GLB template, or a lightweight procedural stand-in. */
export function createGurney(template?: THREE.Group): { group: THREE.Group; dispose: () => void } {
  if (template) {
    const clone = template.clone(true);
    clone.name = 'ambulance-gurney';
    clone.traverse(o => { if (o instanceof THREE.Mesh) { o.receiveShadow = true; o.castShadow = false; } });
    // Shared geometries/materials belong to the cached template; only remove from parent on dispose.
    return { group: clone, dispose: () => { clone.removeFromParent(); } };
  }
  const group = new THREE.Group();
  group.name = 'ambulance-gurney';
  const alum = new THREE.MeshStandardMaterial({ color: 0xd8dfe6, roughness: 0.3, metalness: 0.8 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xe65100, roughness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.8 });
  const geos: THREE.BufferGeometry[] = [];
  const add = (parent: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    geos.push(g);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
  };
  const deck = new THREE.Group();
  deck.name = 'gurney-deck';
  deck.position.set(0, 0.058, 0);
  add(deck, 0.17, 0.008, 0.056, alum, 0, 0, 0);
  add(deck, 0.16, 0.012, 0.052, orange, 0, 0.01, 0);
  group.add(deck);
  for (const [name, px] of [['gurney-legs-front', 0.046], ['gurney-legs-rear', -0.046]] as const) {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(px, 0.054, 0);
    for (const s of [-1, 1]) add(leg, 0.005, 0.052, 0.005, alum, 0, -0.026, s * 0.024);
    add(leg, 0.012, 0.012, 0.054, dark, 0, -0.048, 0);
    group.add(leg);
  }
  return {
    group,
    dispose: () => {
      group.removeFromParent();
      geos.forEach(g => g.dispose());
      alum.dispose(); orange.dispose(); dark.dispose();
    },
  };
}

/** Animate the gurney's undercarriage legs (0 = extended on ground, 1 = folded flat for loading into bay). */
export function poseGurneyLegs(gurney: THREE.Object3D, fold: number): void {
  const f = Math.max(0, Math.min(1, fold));
  const front = gurney.getObjectByName('gurney-legs-front');
  if (front) front.rotation.z = f === 0 ? 0 : -f * 1.48;
  const rear = gurney.getObjectByName('gurney-legs-rear');
  if (rear) rear.rotation.z = f * 1.48;
  const brace = gurney.getObjectByName('gurney-brace');
  if (brace) {
    brace.scale.y = Math.max(0.05, 1 - f * 0.9);
    brace.position.y = 0.0267 + f * 0.025;
  }
}
