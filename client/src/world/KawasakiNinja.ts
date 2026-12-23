import * as THREE from 'three';
import { rigVehicleWheels, type WheelModel } from './VehicleWheels.js';
import { PlayerFigure } from './explore/PlayerFigure.js';
import { sampleBikeEntry, BIKE_ENTRY_DURATION } from './explore/BikeEntryMotion.js';
import { CAR_SCALE } from './CarScale.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }

interface BikeModel {
  id: WheelModel;
  /** Root name; CarLights looks its lamp layout up by this name. */
  name: string;
  file: string;
  /** Rider hips sit at this point (cells, before CAR_SCALE) when seated. */
  seat: readonly [number, number];
  parts?: Part[];
  pending?: Promise<void>;
}

const NINJA: BikeModel = {
  id: 'kawasaki', name: 'kawasaki-ninja-zx10r-2007', file: 'models/kawasaki-ninja/kawasaki-ninja.glb', seat: [-.033, .096],
};
const GIGANT: BikeModel = {
  id: 'gigant', name: 'gigant-road', file: 'models/gigant-road/gigant-road.glb', seat: [-.05, .138],
};

/** Two-wheelers: the models whose rider sits astride rather than behind a door. */
export function isMotorcycleModel(model: unknown): boolean {
  return model === 'kawasaki' || model === 'gigant';
}

/** Share each bike's geometry; riders have independent skinned skeletons. */
function loadBike(bike: BikeModel): Promise<void> {
  if (bike.parts) return Promise.resolve();
  return bike.pending ??= Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${import.meta.env.BASE_URL}${bike.file}`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      // Unit-length GLB, +X forward, Y-up. A 2.1m bike is about half a car's length.
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(0.28, 0.28, 0.28);
      child.geometry.dispose();
      const material = child.material as THREE.Material;
      if (material.name.startsWith('Rider ')) { geometry.dispose(); return; }
      loaded.push({ geometry, material });
    });
    if (!loaded.length) throw new Error(`${bike.name} GLB contains no geometry`);
    bike.parts = loaded;
  }).catch(error => { bike.pending = undefined; throw error; });
}

function createBike(bike: BikeModel, createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!bike.parts) return null;
  const group = new THREE.Group();
  group.name = bike.name;
  const visual = new THREE.Group();
  visual.name = 'motorcycle-bank';
  group.add(visual);
  for (const part of bike.parts) {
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
    seat.set(bike.seat[0], bike.seat[1] - rider.hipHeight, 0);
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
  rigVehicleWheels(visual, bike.id);
  group.userData.vehicleModel = bike.id;
  group.userData.updateVehicleMotion(0, 0, 0);
  return group;
}

export function loadKawasakiNinja(): Promise<void> { return loadBike(NINJA); }
export function createKawasakiNinja(createShadow: () => THREE.Mesh): THREE.Group | null { return createBike(NINJA, createShadow); }
export function loadGigantRoad(): Promise<void> { return loadBike(GIGANT); }
export function createGigantRoad(createShadow: () => THREE.Mesh): THREE.Group | null { return createBike(GIGANT, createShadow); }
