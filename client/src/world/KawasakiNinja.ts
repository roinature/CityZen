import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';
import { PlayerFigure } from './explore/PlayerFigure.js';
import { sampleBikeEntry, BIKE_ENTRY_DURATION } from './explore/BikeEntryMotion.js';
import { CAR_SCALE } from './CarScale.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Share the motorcycle geometry; riders have independent skinned skeletons. */
export function loadKawasakiNinja(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kawasaki-ninja/kawasaki-ninja.glb`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      // Unit-length GLB, +X forward, Y-up. A 2.1m bike is about half a car's length.
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(0.28, 0.28, 0.28);
      child.geometry.dispose();
      const material = child.material as THREE.Material;
      if (material.name.startsWith('Rider ')) { geometry.dispose(); return; }
      // The old helmet shared the fairing material. It is above all bodywork.
      if (material.name === 'Kawasaki lime green fairings') {
        const p = geometry.getAttribute('position'), index = geometry.index;
        const kept: number[] = [];
        for (let i = 0; i < (index?.count ?? p.count); i += 3) {
          const triangle = [0, 1, 2].map(k => index?.getX(i + k) ?? i + k);
          if (triangle.some(v => p.getY(v) < .18)) kept.push(...triangle);
        }
        geometry.setIndex(kept);
        geometry.computeBoundingBox(); geometry.computeBoundingSphere();
      }
      loaded.push({ geometry, material });
    });
    if (!loaded.length) throw new Error('Kawasaki Ninja GLB contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createKawasakiNinja(createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group();
  group.name = 'kawasaki-ninja-zx10r-2007';
  const visual = new THREE.Group();
  visual.name = 'motorcycle-bank';
  group.add(visual);
  for (const part of parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    visual.add(mesh);
  }
  const shadow = createShadow();
  shadow.scale.set(0.54, 1, 0.4);
  group.add(shadow);
  group.scale.setScalar(CAR_SCALE);
  const rider = new PlayerFigure();
  rider.group.scale.setScalar(1 / CAR_SCALE);
  visual.add(rider.group);
  let departure: number | null = null;
  let released = false;
  let departureSide = 1;
  const seat = new THREE.Vector3(), start = new THREE.Vector3(-.03, 0, .13);
  const frame = { position: new THREE.Vector3(), yaw: 0, seated: 1, duck: 0, swing: 0 };
  group.userData.dismountRider = (side = 1) => { departureSide = side; departure ??= 0; };
  group.userData.updateVehicleMotion = (distance: number, steer: number, dt: number) => {
    const controlled = !!group.userData.playerControlled;
    const speed = dt > 0 ? distance / dt : 0;
    const bank = controlled ? 0 : -THREE.MathUtils.clamp(Math.atan(speed * speed * Math.tan(steer) / .9), -.5, .5);
    visual.rotation.x = THREE.MathUtils.damp(visual.rotation.x, bank, 8, dt);
    if (released) return;
    seat.set(-.033, .087 - rider.hipHeight, 0);
    if (departure !== null) {
      departure += dt;
      start.z = departureSide * .13;
      sampleBikeEntry(1 - departure / BIKE_ENTRY_DURATION, start, seat, departureSide, 0, frame);
      if (departure > BIKE_ENTRY_DURATION) {
        frame.position.z += departureSide * (departure - BIKE_ENTRY_DURATION) * .09;
        frame.yaw = -departureSide * Math.PI / 2;
        rider.walk(dt, dt * .09, null);
      } else rider.bikePose(frame.seated, frame.swing, departureSide);
      rider.group.rotation.y = frame.yaw;
      rider.group.position.copy(frame.position).divideScalar(CAR_SCALE);
      if (departure > BIKE_ENTRY_DURATION + 1.5) { rider.dispose(); released = true; }
    } else {
      rider.group.position.copy(seat).divideScalar(CAR_SCALE);
      rider.bikePose(1, 0, 1, steer);
    }
  };
  group.userData.disposeVehicle = () => {
    rider.dispose();
    shadow.geometry.dispose();
    (shadow.material as THREE.Material).dispose();
  };
  rigVehicleWheels(visual, 'kawasaki');
  group.userData.vehicleModel = 'kawasaki';
  group.userData.updateVehicleMotion(0, 0, 0);
  return group;
}
