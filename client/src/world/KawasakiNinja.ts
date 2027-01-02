import * as THREE from 'three';
import { rigVehicleWheels, type WheelModel } from './VehicleWheels.js';
import { PlayerFigure } from './explore/PlayerFigure.js';
import { bikePlant, sampleBikeEntry, BIKE_ENTRY_DURATION } from './explore/BikeEntryMotion.js';
import { CAR_SCALE, UNITS_PER_METRE } from './CarScale.js';
import type { TripoBikeId } from './TripoVehicles.js';
import { extraModelUrl } from './ExtraModels.js';
import type { BikeRig } from './explore/CharacterCarPose.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }

interface BikeModel {
  id: WheelModel | TripoBikeId;
  /** Root name; CarLights looks its lamp layout up by this name. */
  name: string;
  file: string;
  /** Rider hips sit at this point (in cells) when seated. */
  seat: readonly [number, number];
  /** Cells per unit of the model as loaded. */
  scale: number;
  /** A motorcycle's clip-on grips and footpegs, in the model as loaded (before `scale`). */
  pegs?: { grips: readonly [number, number, number]; feet: readonly [number, number, number]; /** Sat upright, feet forward, rather than crouched over the tank. */ cruiser?: boolean };
  /** A bicycle's cranks, grips and the rider's lean, in the model as loaded; a motorcycle has pegs instead. */
  pedals?: {
    /** Bottom bracket (x, y), crank length, and how far out from the middle each pedal is. */
    bracket: readonly [number, number]; crank: number; tread: number;
    /** Where the hands hold the bars (x, y, out from the middle). */
    grips: readonly [number, number, number];
    /** Turns of the cranks per turn of the back wheel, and the wheel's radius. */
    gear: number; wheel: number;
  };
  parts?: Part[];
  pending?: Promise<void>;
}

const NINJA: BikeModel = {
  id: 'kawasaki', name: 'kawasaki-ninja-zx10r-2007', file: 'models/kawasaki-ninja/kawasaki-ninja.glb', seat: [-.033, .096], scale: CAR_SCALE,
  // Clip-on grips and footpegs measured on the turned model (model units, x0.28 when loaded).
  pegs: { grips: [.222, .375, .168], feet: [-.128, .156, .118] },
};
/** An original V-twin cruiser (scripts/build-ridgeback.mjs); its measurements are in the model's manifest. */
const RIDGEBACK: BikeModel = {
  id: 'ridgeback', name: 'ridgeback-1200', file: 'models/ridgeback/ridgeback.glb', seat: [-.0215, .0665], scale: CAR_SCALE,
  // The wrists and ankles, so a palm's length behind the grips and a little above the pegs.
  pegs: { grips: [.078, .472, .168], feet: [.150, .150, .097], cruiser: true },
};
/** An original V-twin touring bagger (scripts/build-longhaul.mjs): a low saddle, high bars and floorboards. */
const LONGHAUL: BikeModel = {
  id: 'longhaul', name: 'longhaul-121', file: 'models/longhaul/longhaul.glb', seat: [-.022, .0588], scale: CAR_SCALE,
  pegs: { grips: [.042, .496, .162], feet: [.088, .124, .114], cruiser: true },
};
const ADVENTURE: BikeModel = {
  id: 'adventure-motorcycle', name: 'adventure-motorcycle', file: 'models/tripo-vehicles/adventure-motorcycle.glb',
  scale: 2.2 * UNITS_PER_METRE / .28, seat: [-.025, .075],
  pegs: { grips: [.07, .47, .16], feet: [-.08, .17, .12] },
};
const DUCATI: BikeModel = {
  id: 'ducati-motorcycle', name: 'ducati-motorcycle', file: 'models/tripo-vehicles/ducati-motorcycle.glb',
  scale: 2.1 * UNITS_PER_METRE / .28, seat: [-.025, .068],
  pegs: { grips: [.2, .39, .15], feet: [-.13, .16, .12] },
};
const CAFE_RACER: BikeModel = {
  id: 'cafe-racer', name: 'cafe-racer', file: 'models/tripo-vehicles/cafe-racer.glb',
  scale: 2.1 * UNITS_PER_METRE / .28, seat: [-.03, .071],
  pegs: { grips: [.17, .47, .15], feet: [-.08, .165, .11] },
};
const TRIPO_BIKES: Record<TripoBikeId, BikeModel> = { 'adventure-motorcycle': ADVENTURE, 'ducati-motorcycle': DUCATI, 'cafe-racer': CAFE_RACER };
export const isTripoBike = (id: unknown): id is TripoBikeId => typeof id === 'string' && Object.hasOwn(TRIPO_BIKES, id);

/**
 * Sized to its rider rather than to the cars: at this scale an explorer seated on the saddle (whose top
 * is at .1655 in the model) reaches the pedals at the bottom of the stroke with the leg nearly straight.
 */
const GIGANT_SCALE = .44;
const GIGANT: BikeModel = {
  id: 'gigant', name: 'gigant-road', file: 'models/gigant-road/gigant-road.glb', scale: GIGANT_SCALE,
  // Hips a little behind the middle of the saddle and just above it.
  seat: [-.052 * GIGANT_SCALE, .1655 * GIGANT_SCALE + .005],
  pedals: { bracket: [-.0141, .0449], crank: .029, tread: .02, grips: [.083, .148, .035], gear: 1 / 2.4, wheel: .0562 },
};
/** Model units per metre of the Gigant Road: its 700c wheels are .1124 across in the model. */
export const GIGANT_UNITS_PER_METRE = .1124 / .67;
/** Cells per metre of a Gigant Road as ridden. */
export const GIGANT_CELLS_PER_METRE = GIGANT_SCALE * GIGANT_UNITS_PER_METRE;

/** Options for a bike made to be ridden by the player. */
export interface BikeOptions {
  /** Repaint the frame. */
  paint?: number;
  /** Comes without a rider of its own (a bike standing in the street). */
  riderless?: boolean;
  /** Leaning on its side stand, until it is next ridden. */
  onStand?: boolean;
}

/** How far a bike leans to its left on the stand, in radians. */
const STAND_LEAN = .13;

/** Two-wheelers: the models whose rider sits astride rather than behind a door. */
export function isMotorcycleModel(model: unknown): boolean {
  return model === 'kawasaki' || model === 'ridgeback' || model === 'longhaul' || model === 'gigant' || isTripoBike(model);
}

/** Share each bike's geometry; riders have independent skinned skeletons. */
function loadBike(bike: BikeModel): Promise<void> {
  if (bike.parts) return Promise.resolve();
  return bike.pending ??= Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(isTripoBike(bike.id) ? extraModelUrl(bike.id, 'models/tripo-vehicles') : `${import.meta.env.BASE_URL}${bike.file}`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      // Unit-length GLB, +X forward, Y-up. A 2.1m bike is about half a car's length.
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(0.28, 0.28, 0.28);
      // The Ninja GLB was baked with its nose toward -X; turn it round so it faces +X like every other vehicle.
      if (bike.id === 'kawasaki') geometry.rotateY(Math.PI);
      child.geometry.dispose();
      const material = child.material as THREE.Material;
      if (material.name.startsWith('Rider ')) { geometry.dispose(); return; }
      loaded.push({ geometry, material });
    });
    if (!loaded.length) throw new Error(`${bike.name} GLB contains no geometry`);
    bike.parts = loaded;
  }).catch(error => { bike.pending = undefined; throw error; });
}

/** The frame paint of a Gigant Road, recoloured once per colour and shared. */
const repaints = new Map<string, THREE.Material>();
function repaint(material: THREE.Material, paint: number): THREE.Material {
  if (material.name !== 'glossycolor' || !('color' in material)) return material;
  const key = `${material.uuid}:${paint}`;
  let painted = repaints.get(key);
  if (!painted) {
    painted = material.clone();
    (painted as THREE.MeshStandardMaterial).color.setHex(paint);
    repaints.set(key, painted);
  }
  return painted;
}

/**
 * Where a bicycle's rider puts feet and hands, in cells in the bike's frame, with the cranks turned to
 * `crank` (0 the right pedal at the top, rising forward of it as the bike goes forward).
 */
function bikeRig(bike: BikeModel, crank: number): BikeRig | null {
  const p = bike.pedals;
  if (!p) {
    const m = bike.pegs;
    if (!m) return null;
    const k = bike.scale * .28;
    const pair = (c: readonly [number, number, number]): [THREE.Vector3, THREE.Vector3] =>
      [new THREE.Vector3(c[0] * k, c[1] * k, -c[2] * k), new THREE.Vector3(c[0] * k, c[1] * k, c[2] * k)];
    return { feet: pair(m.feet), hands: pair(m.grips), pegs: true, cruiser: m.cruiser };
  }
  const s = bike.scale;
  const pedal = (turn: number, side: number) => new THREE.Vector3(
    (p.bracket[0] + Math.sin(turn) * p.crank) * s,
    (p.bracket[1] + Math.cos(turn) * p.crank) * s,
    side * p.tread * s,
  );
  return {
    // The left foot is on the -z side; its crank is half a turn on from the right one.
    feet: [pedal(crank + Math.PI, -1), pedal(crank, 1)],
    hands: [new THREE.Vector3(p.grips[0] * s, p.grips[1] * s, -p.grips[2] * s), new THREE.Vector3(p.grips[0] * s, p.grips[1] * s, p.grips[2] * s)],
  };
}

function createBike(bike: BikeModel, createShadow: () => THREE.Mesh, options: BikeOptions = {}): THREE.Group | null {
  if (!bike.parts) return null;
  const group = new THREE.Group();
  group.name = bike.name;
  const visual = new THREE.Group();
  visual.name = 'motorcycle-bank';
  if (options.onStand) visual.rotation.x = -STAND_LEAN;
  group.add(visual);
  for (const part of bike.parts) {
    const material = options.paint === undefined || Array.isArray(part.material) ? part.material : repaint(part.material, options.paint);
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.receiveShadow = true;
    visual.add(mesh);
  }
  const shadow = createShadow();
  shadow.scale.set(0.54, 1, 0.4);
  group.add(shadow);
  group.scale.setScalar(bike.scale);
  group.userData.bikeSeat = bike.seat;
  // A bicycle runs on its rider's legs: no tank to fill, no engine to hear.
  group.userData.pedalled = !!bike.pedals;
  // The cranks turn with the back wheel, and say where the rider's feet go.
  let crank = 0;
  group.userData.bikeRig = () => bikeRig(bike, crank);
  group.userData.bikeCrank = () => crank;
  group.userData.bikeShadow = shadow;
  const rider = new PlayerFigure();
  rider.group.scale.setScalar(1 / bike.scale);
  if (options.riderless) rider.dispose();
  else visual.add(rider.group);
  let departure: number | null = null;
  let released = !!options.riderless;
  let departureSide = 1;
  /** Whether a rider of its own is on it, or still stepping off. */
  group.userData.hasRider = () => !released;
  const seat = new THREE.Vector3(), start = new THREE.Vector3(-.03, 0, .13);
  const frame = { position: new THREE.Vector3(), yaw: 0, seated: 1, duck: 0, swing: 0 };
  group.userData.dismountRider = (side = 1) => { departureSide = side; departure ??= 0; };
  group.userData.updateVehicleMotion = (distance: number, steer: number, dt: number) => {
    if (bike.pedals) crank += distance / (bike.pedals.wheel * bike.scale) * bike.pedals.gear;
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
      } else rider.bikePose(frame.seated, frame.swing, departureSide, 0, rigFor(bike, crank, frame.position, frame.yaw), undefined, bikePlant(frame));
      rider.group.rotation.y = frame.yaw;
      rider.group.position.copy(frame.position).divideScalar(bike.scale);
      if (departure > BIKE_ENTRY_DURATION + 1.5) { rider.dispose(); released = true; }
    } else {
      rider.group.position.copy(seat).divideScalar(bike.scale);
      rider.bikePose(1, 0, 1, steer, rigFor(bike, crank, seat));
    }
  };
  group.userData.disposeVehicle = () => {
    rider.dispose();
    shadow.geometry.dispose();
    (shadow.material as THREE.Material).dispose();
  };
  if (!isTripoBike(bike.id)) rigVehicleWheels(visual, bike.id);
  group.userData.vehicleModel = bike.id;
  group.userData.updateVehicleMotion(0, 0, 0);
  return group;
}

export function loadKawasakiNinja(): Promise<void> { return loadBike(NINJA); }
export function createKawasakiNinja(createShadow: () => THREE.Mesh): THREE.Group | null { return createBike(NINJA, createShadow); }
export function loadRidgeback(): Promise<void> { return loadBike(RIDGEBACK); }
export function createRidgeback(createShadow: () => THREE.Mesh, options?: BikeOptions): THREE.Group | null { return createBike(RIDGEBACK, createShadow, options); }
export function loadLonghaul(): Promise<void> { return loadBike(LONGHAUL); }
export function createLonghaul(createShadow: () => THREE.Mesh, options?: BikeOptions): THREE.Group | null { return createBike(LONGHAUL, createShadow, options); }
export function loadGigantRoad(): Promise<void> { return loadBike(GIGANT); }
/**
 * The Gigant Road's parts as loaded (+X forward, Y up, ground at 0, in model units: GIGANT_SCALE cells
 * each), for drawing it parked; null until loadGigantRoad has finished. Shared: do not dispose.
 */
export function gigantRoadParts(): ReadonlyArray<{ geometry: THREE.BufferGeometry; material: THREE.Material }> | null {
  return GIGANT.parts?.filter((part): part is { geometry: THREE.BufferGeometry; material: THREE.Material } => !Array.isArray(part.material)) ?? null;
}
export function createGigantRoad(createShadow: () => THREE.Mesh, options?: BikeOptions): THREE.Group | null { return createBike(GIGANT, createShadow, options); }

/** The rig a rider at `at` (turned `yaw`) holds on to, in the rider's own frame; undefined without one. */
function rigFor(bike: BikeModel, crank: number, at: THREE.Vector3, yaw = 0): BikeRig | undefined {
  const rig = bikeRig(bike, crank);
  return rig ? riderRig(rig, at, yaw) : undefined;
}

/**
 * A bike's rig moved into the frame of a rider standing at `at` (in the bike's frame, turned `yaw` from
 * it), which is where the rider's pose wants it.
 */
export function riderRig(rig: BikeRig, at: THREE.Vector3, yaw = 0): BikeRig {
  const into = (p: THREE.Vector3) => p.clone().sub(at).applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
  return { feet: [into(rig.feet[0]), into(rig.feet[1])], hands: [into(rig.hands[0]), into(rig.hands[1])], pegs: rig.pegs, cruiser: rig.cruiser };
}

export function loadTripoBike(id: TripoBikeId): Promise<void> {
  return loadBike(TRIPO_BIKES[id]);
}
export function createTripoBike(id: TripoBikeId, shadow: () => THREE.Mesh, options?: BikeOptions): THREE.Group | null {
  const group = createBike(TRIPO_BIKES[id], shadow, options);
  if (group) group.userData.trafficScale = group.scale.x;
  return group;
}
