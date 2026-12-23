import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';
import { createVehicleDoorPivots } from './VehicleDoors.js';
import { carScaleFor } from './CarScale.js';

/** The unit-length GLB is baked to this, then scaled to a real pickup's length. */
const BAKE = 0.55;
const SCALE = carScaleFor('pickup', BAKE);

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; door: -1 | 1 | null; rear: boolean }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Load once, only when traffic first needs a pickup. Geometry stays shared. */
export function loadPickupTruck(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/chevrolet-pickup/pickup-doors.glb`);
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
        const match = /^pickup-door-(rear-)?(left|right)/.exec(node.name);
        if (match) { rear = !!match[1]; door = match[2] === 'left' ? 1 : -1; break; }
        node = node.parent;
      }
      loaded.push({ geometry, material: child.material as THREE.MeshStandardMaterial, door, rear });
    });
    if (!loaded.length) throw new Error('Pickup GLB contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createPickupTruck(color: number, createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group(); group.name = 'chevrolet-pickup';
  const owned: THREE.Material[] = [];
  const front = createVehicleDoorPivots(group, 'pickup');
  const rear = createVehicleDoorPivots(group, 'pickup', 'rear');
  for (const part of parts) {
    let material = part.material;
    if (material.name === 'pickup-paint') {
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
  group.userData.disposePickup = () => {
    for (const material of owned) material.dispose();
    shadow.geometry.dispose(); (shadow.material as THREE.Material).dispose();
  };
  rigVehicleWheels(group, 'pickup');
  return group;
}
