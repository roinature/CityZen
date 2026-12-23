import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';
import { createVehicleDoorPivots } from './VehicleDoors.js';
import { carScaleFor } from './CarScale.js';

/** The unit-length GLB is baked to this, then scaled to a real mini's length. */
const BAKE = 0.52;
const SCALE = carScaleFor('mini', BAKE);

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; door: -1 | 1 | null; rear: boolean }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Load once, only when traffic first needs a mini-countryman. Geometry stays shared. */
export function loadMiniCountryman(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/mini-countryman/mini-countryman-doors.glb`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      // The source GLB is unit length, nose +X, with its wheels on Y=0.
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(BAKE, BAKE, BAKE);
      child.geometry.dispose();
      let node: THREE.Object3D | null = child;
      let door: -1 | 1 | null = null;
      let rear = false;
      while (node) {
        const match = /^mini-door-(rear-)?(left|right)/.exec(node.name);
        if (match) { rear = !!match[1]; door = match[2] === 'left' ? 1 : -1; break; }
        node = node.parent;
      }
      loaded.push({ geometry, material: child.material as THREE.MeshStandardMaterial, door, rear });
    });
    if (!loaded.length) throw new Error('MiniCountryman GLB contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createMiniCountryman(color: number, createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group(); group.name = 'mini-countryman-jcw';
  const owned: THREE.Material[] = [];
  const front = createVehicleDoorPivots(group, 'mini');
  const rear = createVehicleDoorPivots(group, 'mini', 'rear');
  for (const part of parts) {
    let material = part.material;
    if (material.name === 'mini-paint') {
      material = material.clone(); material.color.setHex(color); owned.push(material);
      material.userData.paint = true; // The one thing that differs between cars: see CarBatches.
    }
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.receiveShadow = true;
    // Match ordinary traffic: use a contact shadow instead of redrawing sun shadows.
    if (part.door) {
      const pivot = (part.rear ? rear : front)[part.door];
      mesh.position.copy(pivot.position).negate();
      pivot.add(mesh);
    } else group.add(mesh);
  }
  const shadow = createShadow(); group.add(shadow);
  group.scale.setScalar(SCALE);
  group.userData.trafficScale = SCALE;
  group.userData.disposeVehicle = () => {
    for (const material of owned) material.dispose();
    shadow.geometry.dispose(); (shadow.material as THREE.Material).dispose();
  };
  rigVehicleWheels(group, 'mini');
  return group;
}
