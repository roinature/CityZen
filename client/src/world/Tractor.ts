import * as THREE from 'three';
import { CAR_SCALE } from './CarScale.js';
import { createWheelPivot } from './VehicleWheels.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
interface WheelPart extends Part { centre: THREE.Vector3; radius: number; front: boolean }
let model: { body: Part[]; wheels: WheelPart[] } | undefined;
let pending: Promise<void> | undefined;

/** The model is one unit long. A 4.2 m tractor is about as long as a passenger car, and twice as tall. */
export const TRACTOR_SCALE = CAR_SCALE * 0.53;

/** Takes the tractor's parts from its loaded file: the body, and each wheel as a node sitting on its axle. */
export function readTractor(scene: THREE.Object3D): void {
  const body: Part[] = [];
  const wheels: WheelPart[] = [];
  scene.updateMatrixWorld(true);
  for (const node of scene.children) {
    const wheel = node.name.startsWith('wheel-');
    const centre = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
    node.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
      child.geometry.dispose();
      if (!wheel) {
        body.push({ geometry, material: child.material });
        return;
      }
      geometry.translate(-centre.x, -centre.y, -centre.z);
      // A wheel stands on the ground, so its axle is one radius up.
      wheels.push({ geometry, material: child.material, centre, radius: centre.y, front: node.name.startsWith('wheel-front') });
    });
  }
  if (!body.length || !wheels.length) throw new Error('Tractor GLB is missing its body or wheels');
  model = { body, wheels };
}

/** Load the farm tractor once; every tractor shares its mesh buffers. */
export function loadTractor(): Promise<void> {
  if (model) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    readTractor((await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/tractor/tractor.glb`)).scene);
  }).catch(error => { pending = undefined; throw error; });
}

/** A tractor facing +X, or null until loadTractor() has finished. */
export function createTractor(createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!model) return null;
  const group = new THREE.Group();
  group.name = 'farm-tractor';
  for (const part of model.body) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const pivots = new Map<THREE.Vector3, THREE.Group>();
  for (const part of model.wheels) {
    let spinner = pivots.get(part.centre);
    if (!spinner) {
      spinner = createWheelPivot(group, part.centre.x, part.centre.y, part.centre.z, part.radius, part.front).spinner;
      pivots.set(part.centre, spinner);
    }
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    spinner.add(mesh);
  }
  // The shadow is sized for a car in a group scaled by CAR_SCALE.
  const shadow = createShadow();
  shadow.scale.set(1.9, 1, 2.6);
  group.add(shadow);
  group.scale.setScalar(TRACTOR_SCALE);
  group.userData.trafficScale = TRACTOR_SCALE;
  group.userData.vehicleModel = 'tractor';
  group.userData.disposeVehicle = () => {
    shadow.geometry.dispose();
    (shadow.material as THREE.Material).dispose();
  };
  return group;
}
