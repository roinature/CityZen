import * as THREE from 'three';
import { simplifyGlass } from './Glass.js';
import { rigVehicleWheels } from './VehicleWheels.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material; lights: boolean }
export interface PoliceCarModel { parts: Part[] }
let pending: Promise<PoliceCarModel> | undefined;

/** The supplied static export lost the wheel rig translations. Restore its rest pose. */
export function preparePoliceCar(scene: THREE.Object3D): PoliceCarModel {
  scene.traverse(node => {
    const wheel = /^DEF-Wheel(?:Brake)?\.?(Ft|Bk)\.?(L|R)_Car_Rig$/.exec(node.name);
    if (!wheel) return;
    node.position.set(wheel[2] === 'L' ? 1.02 : -1.02, wheel[1] === 'Ft' ? -2.3 : 1.65, -0.08);
  });
  scene.updateMatrixWorld(true);
  const rotation = new THREE.Matrix4().makeRotationY(Math.PI / 2); // Source nose +Z → traffic +X.
  const parts: Part[] = [];
  const bounds = new THREE.Box3();
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    if (Array.isArray(child.material)) throw new Error('Expected one material per police car primitive');
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).applyMatrix4(rotation);
    geometry.computeBoundingBox(); bounds.union(geometry.boundingBox!);
    simplifyGlass(child.material);
    parts.push({ geometry, material: child.material, lights: child.material.name === 'roof_lights' });
  });
  const size = bounds.getSize(new THREE.Vector3());
  if (!parts.length || ![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0))
    throw new Error('Police car has invalid geometry');
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = 0.54 / size.x;
  for (const part of parts) {
    const geometry = part.geometry;
    geometry.translate(-center.x, -bounds.min.y, -center.z).scale(scale, scale, scale);
    if (!part.lights) continue;
    // Split the existing light bulbs into independently flashing left/right banks.
    const position = geometry.getAttribute('position');
    const red: number[] = [], blue: number[] = [];
    const count = geometry.index?.count ?? position.count;
    for (let i = 0; i < count; i += 3) {
      const triangle = [0, 1, 2].map(k => geometry.index?.getX(i + k) ?? i + k);
      const side = triangle.reduce((sum, index) => sum + position.getZ(index), 0);
      (side >= 0 ? red : blue).push(...triangle);
    }
    geometry.setIndex([...red, ...blue]);
    geometry.clearGroups();
    geometry.addGroup(0, red.length, 0); geometry.addGroup(red.length, blue.length, 1);
  }
  return { parts };
}

export function loadPoliceCar(): Promise<PoliceCarModel> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/police-car/police-car.glb`);
    const model = preparePoliceCar(scene);
    scene.traverse(child => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
    return model;
  }).catch(error => { pending = undefined; throw error; });
}

/** Instance materials for flashers; geometry and original materials remain cached. */
export function createPoliceCar(model: PoliceCarModel): { group: THREE.Group; flashers: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group(); group.name = 'imported-police-car';
  const flashers: THREE.MeshStandardMaterial[] = [];
  for (const part of model.parts) {
    let material: THREE.Material | THREE.Material[] = part.material;
    if (part.lights) {
      material = [0xff1744, 0x2979ff].map(color => new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.15, roughness: 0.25,
      }));
      flashers.push(...material as THREE.MeshStandardMaterial[]);
    }
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.userData.disposeVehicle = () => flashers.forEach(material => material.dispose());
  rigVehicleWheels(group, 'police');
  return { group, flashers };
}
