import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';
import { createVehicleDoorPivots } from './VehicleDoors.js';
import { carScaleFor } from './CarScale.js';

/** The unit-length GLB is baked to this, then scaled to a real kansai's length. */
const BAKE = 0.52;
const SCALE = carScaleFor('kansai', BAKE);

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; door: -1 | 1 | null }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Load once, only when traffic first needs a Kansai Spirit. Geometry stays shared. */
export function loadKansaiSpirit(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kansai-spirit/kansai-spirit-doors.glb`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      // The source GLB is unit length, nose +X, with its wheels on Y=0.
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(BAKE, BAKE, BAKE);
      child.geometry.dispose();
      let node: THREE.Object3D | null = child;
      let door: -1 | 1 | null = null;
      while (node) {
        if (node.name.startsWith('kansai-door-left')) { door = 1; break; }
        if (node.name.startsWith('kansai-door-right')) { door = -1; break; }
        node = node.parent;
      }
      loaded.push({ geometry, material: child.material as THREE.MeshStandardMaterial, door });
    });
    if (!loaded.length) throw new Error('Kansai Spirit GLB contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createKansaiSpirit(color: number, createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group(); group.name = 'kansai-spirit-30-tdi';
  const owned: THREE.Material[] = [];
  const pivots = createVehicleDoorPivots(group, 'kansai');
  for (const part of parts) {
    let material = part.material;
    if (material.name === 'kansai-body_one' || material.name === 'kansai-body_two') {
      material = material.clone(); material.color.setHex(color); owned.push(material);
      material.userData.paint = true; // The one thing that differs between cars: see CarBatches.
    }
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.receiveShadow = true;
    // Match ordinary traffic: use a contact shadow instead of redrawing sun shadows.
    if (part.door) {
      mesh.position.copy(pivots[part.door].position).negate();
      pivots[part.door].add(mesh);
    } else group.add(mesh);
  }
  const shadow = createShadow(); group.add(shadow);
  group.scale.setScalar(SCALE);
  group.userData.trafficScale = SCALE;
  group.userData.disposeVehicle = () => {
    for (const material of owned) material.dispose();
    shadow.geometry.dispose(); (shadow.material as THREE.Material).dispose();
  };
  rigVehicleWheels(group, 'kansai');
  return group;
}
