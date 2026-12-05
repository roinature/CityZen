import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material; lights: boolean }
export interface FireTruckModel { parts: Part[] }
let pending: Promise<FireTruckModel> | undefined;

/** Bake the source transforms into a grounded, +X-facing service vehicle. */
export function prepareFireTruck(scene: THREE.Object3D): FireTruckModel {
  scene.updateMatrixWorld(true);
  const rotation = new THREE.Matrix4().makeRotationY(-Math.PI / 2); // Source nose -Z → +X.
  const parts: Part[] = [];
  const bounds = new THREE.Box3();
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    if (Array.isArray(child.material)) throw new Error('Expected one material per fire truck primitive');
    const geometry = child.geometry.clone();
    const lights = child.material.name === 'bomberbase';
    if (lights) {
      // The raised light bar is part of the body mesh in this static export.
      const position = geometry.getAttribute('position');
      const body: number[] = [], red: number[] = [], amber: number[] = [];
      const count = geometry.index?.count ?? position.count;
      for (let i = 0; i < count; i += 3) {
        const triangle = [0, 1, 2].map(k => geometry.index?.getX(i + k) ?? i + k);
        const onBar = triangle.every(index => position.getZ(index) > 17.4
          && position.getY(index) > -3 && position.getY(index) < 6);
        const side = triangle.reduce((sum, index) => sum + position.getX(index), 0);
        (onBar ? side >= 0 ? red : amber : body).push(...triangle);
      }
      if (!red.length || !amber.length) throw new Error('Fire truck roof light bar not found');
      geometry.setIndex([...body, ...red, ...amber]);
      geometry.clearGroups();
      geometry.addGroup(0, body.length, 0);
      geometry.addGroup(body.length, red.length, 1);
      geometry.addGroup(body.length + red.length, amber.length, 2);
    }
    geometry.applyMatrix4(child.matrixWorld).applyMatrix4(rotation);
    geometry.computeBoundingBox(); bounds.union(geometry.boundingBox!);
    parts.push({ geometry, material: child.material, lights });
  });
  const size = bounds.getSize(new THREE.Vector3());
  if (!parts.length || ![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0))
    throw new Error('Fire truck has invalid geometry');
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = 0.66 / size.x;
  for (const { geometry } of parts) geometry.translate(-center.x, -bounds.min.y, -center.z).scale(scale, scale, scale);
  return { parts };
}

export function loadFireTruck(): Promise<FireTruckModel> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/fire-truck/fire-truck.glb`);
    const model = prepareFireTruck(scene);
    scene.traverse(child => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
    return model;
  }).catch(error => { pending = undefined; throw error; });
}

export function createFireTruck(model: FireTruckModel): { group: THREE.Group; flashers: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group(); group.name = 'imported-fire-truck';
  const flashers: THREE.MeshStandardMaterial[] = [];
  for (const part of model.parts) {
    let material: THREE.Material | THREE.Material[] = part.material;
    if (part.lights) {
      const banks = [0xff1744, 0xff6d00].map(color => new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.15, roughness: 0.25,
      }));
      flashers.push(...banks);
      material = [part.material, ...banks];
    }
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.userData.disposeVehicle = () => flashers.forEach(material => material.dispose());
  rigVehicleWheels(group, 'fire');
  return { group, flashers };
}
