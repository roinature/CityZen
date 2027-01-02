import { tankGroundTrack } from './TankGroundTrack.js';
import { VehicleWeapon, vehicleWeaponProfile } from './VehicleWeapon.js';
import { alignTrailerToRoad } from '../ground.js';
import { vehicleCabin } from '../VehicleCabins.js';
import * as THREE from 'three';
import { CELL_METRES, CELL_SIZE, getEffectiveSize, isRoad } from '@cityzen/shared';
import type { Traffic } from './RegionFleet.js';
import { createContactShadow, disposeCarMesh } from '../CarManager.js';
import type { Rideable } from '../CarManager.js';
import { createCivic, loadCivic } from '../Civic.js';
import { createFiesta, loadFiesta } from '../Fiesta.js';
import { createMiniCountryman, loadMiniCountryman } from '../MiniCountryman.js';
import { createKansaiSpirit, loadKansaiSpirit } from '../KansaiSpirit.js';
import { createCheetah, loadCheetah } from '../Cheetah.js';
import { createGigantRoad, createKawasakiNinja, createLonghaul, createRidgeback, isMotorcycleModel, loadGigantRoad, loadKawasakiNinja, loadLonghaul, loadRidgeback, riderRig } from '../KawasakiNinja.js';
import type { BikeRig } from './CharacterCarPose.js';
import { BicycleTricks, type BicycleTrickStep } from './BicycleTricks.js';
import { MotorcycleHandling, type MotorcycleHandlingStep } from './MotorcycleHandling.js';
import type { StreetBike, StreetBikes } from '../BikeRacks.js';
import type { BuiltinCarModelId, CarModelId } from './PlayerWallet.js';
import { heavyModelOf, heavyModelOfId } from '../HeavyVehicles.js';
import { createDLCVehicleMesh, draftOfMesh, getDLCVehicleSpecById, loadDLCVehicleModel } from '../DLCVehicleModels.js';
import { DraftDynamics, isDraftDynamics } from './DraftDynamics.js';
import type { DraftTeam } from '../DLCVehicleJoints.js';
import { BICYCLE_TRACK, CAR_TRACK, MOTORCYCLE_TRACK, type GroundTrack } from './GroundTrack.js';
import { draftSpecOf, gaitLabel, type DraftSpec } from '@cityzen/shared';
import { CAR_SCALE } from '../CarScale.js';
import { advanceVehicleWheels } from '../VehicleWheels.js';
import { autoCloseVehicleDoors, closedVehicleBounds, hasVehicleDoors, poseVehicleDoor, setVehicleDoor, vehicleDoorHandle, vehicleDoorsInUse, vehicleDoorIsOpen, type DoorSide } from '../VehicleDoors.js';
import { absorbBump, damageVehicle, restoreVehicleMaterial, updateVehicleDamage, vehicleDamage } from '../CarDamage.js';
import { LOW_FUEL, ServiceStop, burnFuel, isPedalled, vehicleFuel } from './CarServices.js';
import { CAR_WHEELBASE, CarDynamics, DRIVING_METRES_PER_CELL } from './CarDynamics.js';
import type { DriveModel } from './CarDynamics.js';
import type { ExploreWorld } from './ExploreWorld.js';
import { angleDelta, type CameraShot, type EngineState, type ExploreInput, type Handoff, type Traveller, type ExplorePose } from './types.js';
import { deckLiftAt, groundAt } from '../ground.js';
import { PlayerFigure } from './PlayerFigure.js';
import { BODY_HALF_LEN, BODY_HALF_WIDTH, bodyExtents, type Extents } from '../VehicleExtents.js';
import { articulatedRigOf, stepArticulatedTrailer, syncArticulatedRig, trailerWorldPose, updateTrailerPitch, type ArticulatedRig } from '../ArticulatedTrailer.js';
import { CAR_DOOR_CLOSE_DURATION, CAR_DOOR_WAIT, CAR_DRIVER_FLEE_DURATION, CAR_ENTRY_DURATION, CAR_EXIT_DURATION, CAR_PULLOUT_DURATION, sampleCarEntry, sampleDoorClose, sampleDriverPullOut, type CarEntryFrame, type DoorCloseFrame, type DriverPullOutFrame } from './CarEntryMotion.js';

import { BIKE_ENTRY_DURATION, bikePlant, sampleBikeEntry } from './BikeEntryMotion.js';
import { StuntRide } from './StuntRide.js';
import { BoatSpray } from './BoatSpray.js';
import type { Wreck } from './SwimTraveller.js';
import { deckSpotAt, entryApronSpot, type TrackPiece } from '../StuntTrack.js';

// All distances in cells, speeds in cells per second, angles in radians.
const PLAYER_COLOR = 0xf2f4f8;
const CAR_Y = 0.03;
/** How far in from the edge of a bridge deck its parapets and railings reach, in cells. */
const PARAPET = 0.12;
const ROAD_Y = 0.02;
/** Where the wheels touch down, as shares of the body's half length and half width. */
const WHEEL_BASE = 0.75;
const WHEEL_TRACK = 0.8;
/** Tallest step a wheel rolls up: kerbs, building plinths and their ramps. Higher is a wall. */
const CLIMB = 0.08;
/** Height of the car's origin over a stunt deck, along the deck's normal (CAR_Y over ROAD_Y). */
const TRACK_RIDE = 0.01;
const scratchA = new THREE.Vector3();
const scratchB = new THREE.Vector3();
const scratchC = new THREE.Vector3();
const scratchM = new THREE.Matrix4();
/** Points checked for collisions, as shares of half length and half width: corners, edges, centre. */
const FOOTPRINT = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]] as const;
/** Inscribed circle stations along the car's centreline so thin poles and signs cannot slip between corner samples. */
const CENTERLINE_T = [-1, -0.5, 0, 0.5, 1] as const;
/** Sample points on an articulated semi-trailer's oriented footprint (inset slightly so corners clear cleanly). */
const TRAILER_FOOTPRINT = [[0.85, 0.82], [0.85, -0.82], [-0.9, 0.82], [-0.9, -0.82], [-0.9, 0], [0, 0]] as const;
const TRAILER_CENTERLINE_T = [-1, -0.33, 0.33, 1] as const;
const CENTRE = 1 << (FOOTPRINT.length - 1);
/** Vertical separation (in cells) above which two vehicles are on different levels (overpass/tunnel/jump). */
const CAR_LEVEL_SEP = 0.25;
/**
 * Most the surface under the wheels may tilt the car, in radians.
 * Driveable roads can climb well past 25°, so this only stops a near-vertical
 * face from standing the car on its nose.
 */
const MAX_SURFACE_PITCH = 1.2;
const MAX_SURFACE_ROLL = 0.9;
/** Gravity, in cells/s². */
const GRAVITY = 9.81 / DRIVING_METRES_PER_CELL;
/**
 * Suspension droop, in cells: this far above its rest height the wheels still
 * reach the ground and grip. Higher than that, the car is flying.
 */
const DROOP = 0.02;
/** Touchdown speed into the ground (cells/s) that sounds as a thud: about a half-metre drop. */
const HARD_LANDING = 0.3;
/** Body dip on touchdown: downward speed given to the body per cell/s of impact, and how fast it recovers (rad/s). */
const LANDING_SQUAT = 0.5;
const SQUAT_RATE = 14;
/** Furthest the body dips on its springs, in cells. */
const MAX_SQUAT = 0.015;
/** Most the nose tips while airborne, following the flight path, in radians. */
const MAX_AIR_PITCH = 0.6;
/** Seconds the body takes to swing from the way a stunt track held it back to its usual stance. */
const TRACK_BLEND = 0.4;
/** Seconds before a car that left a piece of track can get back on that piece. */
const REBOARD_DELAY = 0.25;
/** Least share of its heading a car on the ground must point along a track to drive onto it. */
const BOARD_ALIGN = 0.5;
/** The cars a player can own: how each is fetched and built. */
/** The draft profile of a DLC vehicle id (culture-scoped, e.g. "wild-west:concord-stagecoach"), if it is animal-drawn. */
function draftOfId(id: string | undefined): DraftSpec | null {
  if (!id) return null;
  const spec = getDLCVehicleSpecById(id);
  if (spec?.draft) return spec.draft;
  return draftSpecOf({ id, name: spec?.name, drawnBy: spec?.drawnBy, draftBuild: spec?.draftBuild });
}

const PLAYER_CARS: Record<BuiltinCarModelId, { load(): Promise<void>; create(paint: number): THREE.Group | null }> = {
  civic: { load: loadCivic, create: paint => createCivic(paint, createContactShadow) },
  fiesta: { load: loadFiesta, create: paint => createFiesta(paint, createContactShadow) },
  mini: { load: loadMiniCountryman, create: paint => createMiniCountryman(paint, createContactShadow) },
  kansai: { load: loadKansaiSpirit, create: paint => createKansaiSpirit(paint, createContactShadow) },
  cheetah: { load: loadCheetah, create: paint => createCheetah(paint, createContactShadow) },
  kawasaki: { load: loadKawasakiNinja, create: () => createKawasakiNinja(createContactShadow) },
  ridgeback: { load: loadRidgeback, create: () => createRidgeback(createContactShadow) },
  longhaul: { load: loadLonghaul, create: () => createLonghaul(createContactShadow) },
  gigant: { load: loadGigantRoad, create: () => createGigantRoad(createContactShadow) },
};
/** Fetches a player car ahead of the first drive, so the trip does not start on an empty body. */
export function preloadPlayerCar(model: CarModelId): Promise<void> {
  if (model in PLAYER_CARS) return PLAYER_CARS[model as BuiltinCarModelId].load();
  const dlcSpec = getDLCVehicleSpecById(model);
  if (dlcSpec) return loadDLCVehicleModel(dlcSpec).then(() => undefined);
  return PLAYER_CARS.civic.load();
}
/** Builds a ready-to-park player vehicle mesh once its model has loaded (null if not yet loaded). */
export function createPlayerCarMesh(model: CarModelId, paint: number): THREE.Group | null {
  let mesh: THREE.Group | null = null;
  if (model in PLAYER_CARS) {
    mesh = PLAYER_CARS[model as BuiltinCarModelId].create(paint);
  } else {
    const dlcSpec = getDLCVehicleSpecById(model);
    if (dlcSpec) mesh = createDLCVehicleMesh(dlcSpec, createContactShadow);
  }
  if (!mesh) return null;
  if (!mesh.userData.vehicleModel) mesh.userData.vehicleModel = model;
  if (isMotorcycleModel(mesh.userData.vehicleModel)) {
    mesh.userData.playerControlled = true;
    mesh.userData.dismountRider?.();
    mesh.userData.updateVehicleMotion?.(0, 0, 60);
  }
  return mesh;
}
/**
 * Computes a curbside parking spot right outside a dealership entrance so the newly bought
 * vehicle waits parallel to the road with its driver's side (-1) facing the shop door.
 */
export function dealershipDeliverySpot(
  door: { x: number; z: number; fx: number; fz: number },
  world?: Pick<ExploreWorld, 'obstacles' | 'traffic'>,
): { x: number; z: number; yaw: number } {
  const len = Math.hypot(door.fx, door.fz) || 1;
  const fx = door.fx / len, fz = door.fz / len;
  // Parallel to the street: forward = (fz, -fx), so left/driver side (-1) = (-fx, -fz) faces the shop.
  const yaw = Math.atan2(fx, fz);
  const alongX = fz, alongZ = -fx;
  const cars = world?.traffic.getCars() ?? [];
  const clear = (x: number, z: number): boolean => {
    if (world?.obstacles.hits(x, z, 0.14)) return false;
    return !cars.some(car => Math.hypot(car.x - x, car.z - z) < 0.36);
  };
  const candidates: Array<[number, number]> = [
    [0.46, 0], [0.54, 0], [0.46, 0.42], [0.46, -0.42], [0.38, 0], [0.62, 0], [0.46, 0.8], [0.46, -0.8],
  ];
  for (const [out, shift] of candidates) {
    const x = door.x + fx * out + alongX * shift;
    const z = door.z + fz * out + alongZ * shift;
    if (clear(x, z)) return { x, z, yaw };
  }
  return { x: door.x + fx * 0.46, z: door.z + fz * 0.46, yaw };
}
// Keep the collision envelope around the imported Civic and its mirrors.
const HALF_LEN = 0.315 * CAR_SCALE;
const HALF_WIDTH = 0.162 * CAR_SCALE;
/** How far from the car's side the driver ends up on getting out, in cells: past the door, short of a car in the next bay. */
const GET_OUT = .1;
/** Sample points, in half extents, on a car's outline for overlap tests. */
const OUTLINE = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1], [0.5, 1], [0.5, -1], [-0.5, 1], [-0.5, -1], [0, 0]] as const;

/**
 * How deep a point lies inside a car's footprint, and the outward direction
 * to push it along; null when the point is outside.
 */
interface Contact { depth: number; nx: number; nz: number; px: number; pz: number }

function penetration(px: number, pz: number, x: number, z: number, yaw: number, e: Extents): Contact | null {
  const ax = Math.cos(yaw), az = -Math.sin(yaw);
  const rx = px - x, rz = pz - z;
  const along = rx * ax + rz * az;
  const across = rz * ax - rx * az;
  const da = e.halfLength - Math.abs(along);
  const db = e.halfWidth - Math.abs(across);
  if (da <= 0 || db <= 0) return null;
  return da < db
    ? { depth: da, nx: Math.sign(along) * ax, nz: Math.sign(along) * az, px, pz }
    : { depth: db, nx: -Math.sign(across) * az, nz: Math.sign(across) * ax, px, pz };
}

/** Relative mass of a car from its footprint: a lorry outweighs a hatchback, and a tank everything. */
const massOf = (e: Extents) => e.halfLength * e.halfWidth * (e.density ?? 1);
/** Moment of inertia about the vertical axis of a uniform box. */
const inertiaOf = (e: Extents) => massOf(e) * (e.halfLength ** 2 + e.halfWidth ** 2) / 3;
/** Bounciness of a crash: mostly crumple, a little rebound. */
const RESTITUTION = 0.25;
/** Share of the impact's turning effect felt as a sudden twist of the player's car. */
const PLAYER_SPIN_KICK = 0.6;
/** Closing speed (cells/s) below which a touch makes no sound or dent. */
const CRASH_MIN_SPEED = 0.12;
/** Closing speed of the loudest crash: about 70 km/h. */
const CRASH_FULL_SPEED = 2;

/**
 * Walls: a car meeting one more square-on than this (cosine of the angle) stops
 * dead; anything shallower slides along it, slowed by SCRAPE_DRAG plus
 * SCRAPE_SQUARE by how square-on it was (1/s), and turned to run with the wall
 * at WALL_ALIGN radians per cell travelled. Steering into a wall pushes the
 * body out by up to the last of PIVOT_PUSH (cells) so it can still turn.
 */
const HEAD_ON = 0.8;
const SCRAPE_DRAG = 0.6;
const SCRAPE_SQUARE = 4;
const WALL_ALIGN = 4;
const PIVOT_PUSH = [0.003, 0.008, 0.016];
/** Pressed nose-on against a wall with the wheels turned, the car scrubs round as if rolling this fast (cells/s). */
const WALL_CREEP = 0.25;
/** Distances (cells) felt round a point that hits a wall for its open side, nearest first. */
const WALL_PROBE = [0.02, 0.05, 0.1];
/** Largest distance moved per collision substep. */
const SUBSTEP = 0.08;
/**
 * Water: the car fords anything up to WADE_DEPTH cells from dry land (a
 * puddle, a pond, a stream a cell wide), dragged back by WADE_DRAG plus
 * WADE_DEEP_DRAG as it gets deeper (1/s). Past that the bottom drops away.
 */
const WADE_DEPTH = 0.55;
const WADE_DRAG = 0.6;
const WADE_DEEP_DRAG = 2.4;
/** Height of the water's surface, as the boats float at it. */
const WATER_Y = 0.012;
/** Seconds to go under, how far below the surface the roof ends up, and the nose-down tilt on the way. */
const SINK_TIME = 2.6;
const SINK_BELOW = 0.06;
const SINK_PITCH = 0.35;
/** How fast the water stops a car that drove in (1/s). */
const SINK_DRAG = 2.5;
/** Seconds the wreck stays in sight once under, before it is taken away. */
const SINK_LINGER = 0.8;
/** Seconds after going in that the driver gets out and swims. */
const SWIM_OUT = 0.7;
/** How far from a clicked spot, in cells, the car may be placed on a road. */
const MAX_PICK_DISTANCE = 6;
/** Body lean: radians of pitch per cell/s² and of roll per cell/s² of cornering. */
const PITCH_PER_ACCEL = 0.09;
const ROLL_PER_LATERAL = 0.1;
/** Per-model suspension weight transfer: agile hatchbacks, taut sports cars, balanced sedans, heavy trucks. */
const SUSPENSION_FEEL: Record<DriveModel, { pitch: number; roll: number; rate: number }> = {
  'adventure-motorcycle': { pitch: 1.1, roll: 1, rate: 9 },
  'ducati-motorcycle': { pitch: 1, roll: 1, rate: 10 },
  'race-car': { pitch: .75, roll: .65, rate: 12 },
  'sports-car': { pitch: .82, roll: .72, rate: 11.5 },
  'police-station-wagon': { pitch: .96, roll: .95, rate: 9 },
  'haunted-carriage': { pitch: 1.2, roll: 1.3, rate: 6 },
  'cafe-racer': { pitch: 1.05, roll: 1, rate: 9.5 },
  'fifties-coupe': { pitch: 1.2, roll: 1.25, rate: 6.8 },
  'drag-muscle-car': { pitch: 1.15, roll: .95, rate: 8.5 },
  'tailfin-coupe': { pitch: 1.28, roll: 1.32, rate: 6 },
  'lead-sled': { pitch: 1.1, roll: 1.1, rate: 7 },
  'hot-rod-coupe': { pitch: .95, roll: .9, rate: 9 },
  'six-wheel-camper': { pitch: 1.3, roll: 1.35, rate: 6 },
  'bubble-car': { pitch: 1.1, roll: 1.15, rate: 9 },
  'eighties-hatchback': { pitch: .95, roll: .92, rate: 9.5 },
  'ecto-1': { pitch: 1.3, roll: 1.35, rate: 6 },
  'military-jeep': { pitch: 1.25, roll: 1.25, rate: 7 },
  'wasteland-racer': { pitch: 1.05, roll: .95, rate: 9 },
  'rusty-muscle-car': { pitch: 1.2, roll: 1.15, rate: 7.5 },
  'vintage-saloon': { pitch: 1.15, roll: 1.2, rate: 7.5 },
  'tin-snail': { pitch: 1.4, roll: 1.5, rate: 5.5 },
  'brass-era-tourer': { pitch: 1.3, roll: 1.3, rate: 6.5 },
  'seventies-station-wagon': { pitch: 1.25, roll: 1.3, rate: 6.2 },
  'white-pickup': { pitch: 1.25, roll: 1.28, rate: 6.5 },
  'off-road-pickup': { pitch: 1.35, roll: 1.35, rate: 6 },
  'abrams-tank': { pitch: .8, roll: .3, rate: 5 },
  mini:     { pitch: 0.92, roll: 0.85, rate: 10 },
  fiesta:   { pitch: 0.92, roll: 0.85, rate: 10 },
  cheetah:  { pitch: 0.82, roll: 0.72, rate: 11.5 },
  kansai:   { pitch: 0.86, roll: 0.78, rate: 10.5 },
  civic:    { pitch: 1.00, roll: 1.00, rate: 8.5 },
  police:   { pitch: 0.96, roll: 0.95, rate: 9 },
  taxi:     { pitch: 1.05, roll: 1.08, rate: 7.5 },
  pickup:   { pitch: 1.28, roll: 1.32, rate: 6.2 },
  fire:     { pitch: 1.35, roll: 1.40, rate: 5.8 },
  daf:      { pitch: 1.32, roll: 1.35, rate: 6.0 },
  tractor:  { pitch: 1.25, roll: 1.30, rate: 6.0 },
  kawasaki: { pitch: 1.00, roll: 1.00, rate: 10 },
  ridgeback: { pitch: 1.05, roll: 1.00, rate: 8.5 },
  longhaul: { pitch: 1.10, roll: 1.00, rate: 7.5 },
  gigant:   { pitch: 1.00, roll: 1.00, rate: 8 },
  bus:      { pitch: 1.25, roll: 1.35, rate: 5.5 },
  'battle-tank': { pitch: 0.9, roll: 0.35, rate: 5 },
  'half-track': { pitch: 1.1, roll: 0.9, rate: 5.5 },
  lorry:    { pitch: 1.32, roll: 1.38, rate: 5.8 },
  ambulance: { pitch: 1.2, roll: 1.3, rate: 6.8 },
  default:  { pitch: 1.00, roll: 1.00, rate: 8 },
};
/**
 * Chase camera springs, in rad/s of natural frequency. Critically damped, so
 * the view eases into a turn and settles without swinging past the car. It
 * tightens with speed so the car stays framed on fast sweeping bends.
 */
const CAM_YAW_RATE = 8;
const CAM_YAW_PER_SPEED = 0.5;
const CAM_DISTANCE_RATE = 2.5;
const CAM_HEIGHT_RATE = 6;
/** Share of the slide angle the view follows, so a drift is seen from the outside. */
const CAM_SLIP_FOLLOW = 0.6;
/** The view looks a little into the corner, in radians per rad/s of yaw. */
const CAM_PEEK = 0.12;
/**
 * Behind a motorbike the view holds still through a turn, as it does behind the walker, and swings
 * round once the bike runs straight. Turning faster than this (rad/s) counts as a turn.
 */
const BIKE_CAM_TURNING = 0.25;
/** How far the bike runs straight (cells) before the view starts to follow, and the seconds it takes to follow in full. */
const BIKE_CAM_STRAIGHT = 0.25;
const BIKE_CAM_RAMP = 0.6;
const BIKE_CAM_RATE = 4;
/** The furthest a turn leaves the view behind before it is drawn along (radians): about 50 degrees in town, less at speed. */
const BIKE_CAM_HOLD = 0.9;
const BIKE_CAM_HOLD_FAST = 0.25;
/** The speed (cells/s) at which that has fully tightened. */
const BIKE_CAM_FAST = 3.5;
/** The viewer's own easing, once the car's springs have smoothed the shot. */
const CAM_FOLLOW = 30;

/** One step of a critically damped spring (implicit, stable at any frame rate). */
function spring(x: number, v: number, target: number, omega: number, dt: number): [number, number] {
  const f = 1 + 2 * dt * omega, oo = omega * omega, hoo = dt * oo, hhoo = dt * hoo;
  const det = 1 / (f + hhoo);
  return [(f * x + dt * v + hhoo * target) * det, (v + hoo * (target - x)) * det];
}

/** Grounded passenger-car handling; buildings and water are solid, grass is slow. */
export class CarTraveller implements Traveller {
  readonly kind = 'drive';
  readonly views = ['Chase', 'Hood', 'High'] as const;
  readonly object = new THREE.Group();
  handoff: Handoff | null = null;
  private body = new THREE.Group();
  private weaponController: VehicleWeapon | null = null;
  get armament(): VehicleWeapon | null {
    if (this.disposed || this.entering || this.exiting !== null || this.sinking !== null) return null;
    const model = this.body.children[0];
    if (this.weaponController?.owner !== model) {
      this.weaponController?.dispose();
      this.weaponController = model && vehicleWeaponProfile(model) ? new VehicleWeapon(model, this.body, this.halfLength * 2 * CELL_SIZE) : null;
    }
    return this.weaponController;
  }
  private disposed = false;
  x = 0;
  z = 0;
  yaw = 0;
  v = 0;
  private dynamics: CarDynamics = new CarDynamics();
  /** Distance rolled by an animal-drawn vehicle, for its sway and bounce. */
  private draftBob = 0;
  private draftBounce = 0;
  /** A pedal was held last frame (for the engine note). */
  private throttle = false;
  private pitch = 0;
  private roll = 0;
  private camYaw = 0;
  private camYawVel = 0;
  private camBack = 0;
  private camBackVel = 0;
  private camGround = 0;
  private camGroundVel = 0;
  private camFloor = 0;
  private camFloorVel = 0;
  private camPeek = 0;
  /** How far a motorbike has run straight since its last turn (cells), and how fully the view follows it again (0..1). */
  private camStraight = 0;
  private camFollow = 0;
  private target: Rideable | null = null;
  private owner: Traffic | null = null;
  private halfLength = HALF_LEN;
  private halfWidth = HALF_WIDTH;
  private top = 0.21 * CAR_SCALE;
  private rideY = CAR_Y;
  private surfacePitch = 0;
  /** Vertical speed, cells/s: up a ramp, and through the air once off an edge. */
  private vy = 0;
  /** Wheels clear of the ground: no drive, brakes or steering until it lands. */
  private airborne = false;
  /**
   * Slope of the path under the wheels along the direction of travel, in
   * radians. `v` is speed along that path, so the car covers v·cos(climb) over
   * the ground and rises at v·sin(climb). In the air it keeps the slope it left with.
   */
  private climb = 0;
  /** Height still to make up, eased out, after a kerb or step lifted the wheels at once (0 or below). */
  private kerb = 0;
  /** The body's dip on its springs after a landing, and its rate. */
  private squat = 0;
  private squatVel = 0;
  /** Height of the surface under the car's centre: road, sidewalk, plinth or deck. */
  private floor = ROAD_Y;
  private surfaceRoll = 0;
  /** The stunt track holding the car, while it rides one. */
  private ride: StuntRide | null = null;
  /** The body's attitude when it left the track, and how much of it still shows (1 → 0). */
  private trackPose = new THREE.Quaternion();
  private trackBlend = 0;
  /** The piece just left, and seconds until it can be boarded again. */
  private leftPiece: TrackPiece | null = null;
  private leftFor = 0;
  /** The garage or gas station forecourt we are on, if any. */
  private services = new ServiceStop();
  private exiting: number | null = null;
  private driver: PlayerFigure | null = null;
  private driverRoot = new THREE.Group();
  /** Left-hand drive: the driver's seat and door are on the vehicle's left (-Z, door side -1). */
  private driverSide: DoorSide = -1;
  private boardedOccupied = false;
  private entering: { phase: 'pullout' | 'board' | 'closeDoor'; elapsed: number; start: THREE.Vector3; yaw: number; pullStart?: THREE.Vector3; pullYaw?: number } | null = null;
  private ejectedDriver: PlayerFigure | null = null;
  private ejectedFlee: {
    elapsed: number; start: THREE.Vector3; seat: THREE.Vector3; side: DoorSide; yaw: number; scale: number;
    doorway?: readonly [number, number]; detached: boolean; worldPos: THREE.Vector3; worldDir: THREE.Vector3; worldYaw: number;
  } | null = null;
  private exitStart = new THREE.Vector3();
  /** The stand-in figure's stride on the way up to a bike. */
  private bikeSteps = 0;
  private entryFrame: CarEntryFrame & { swing: number } = { position: new THREE.Vector3(), yaw: 0, seated: 1, duck: 0, swing: 0 };
  private pullFrame: DriverPullOutFrame = {
    playerPos: new THREE.Vector3(), playerYaw: 0, playerLean: 0, playerGrab: 0, grabTarget: new THREE.Vector3(),
    driverPos: new THREE.Vector3(), driverYaw: 0, driverSeated: 1, driverDuck: 0, driverLegs: 1,
    driverReact: 0, driverStumble: 0, driverFleeing: false,
  };
  private closeFrame: DoorCloseFrame = { doorOpenness: 1, reachWeight: 0 };
  private glass: Array<{ mesh: THREE.Mesh; original: THREE.Material; occupied: THREE.Material }> = [];
  /** Water thrown up by the wheels and by a car going in; it lives in world space. */
  private spray = new BoatSpray();
  readonly environment: THREE.Object3D = this.spray.points;
  /** Droplets owed to the wheels' wash, carried between frames. */
  private washDebt = 0;
  /** Splash sounds owed to the wheels while wading, carried between frames. */
  private sloshDebt = 0;
  /** The wheels were in water last frame (so driving in splashes once). */
  private wading = false;
  /** Seconds since the car went into deep water, while it sinks; null until then. */
  private sinking: number | null = null;
  /** How far the body has gone down into the water. */
  private sunk = 0;

  private bikeTricks = new BicycleTricks();
  private lastBikeTrick: BicycleTrickStep | null = null;
  private motoHandling = new MotorcycleHandling();
  private lastMotoStep: MotorcycleHandlingStep | null = null;
  private lastAccel = 0;

  private get motorcycle(): boolean { return isMotorcycleModel(this.body.children[0]?.userData.vehicleModel); }
  /** True when the current vehicle is a pedal-powered bicycle. */
  get isBicycle(): boolean { return isPedalled(this.body.children[0]); }
  /** True when riding a motorized two-wheeler (e.g. Kawasaki Ninja), excluding the pedal bicycle. */
  get isSportbike(): boolean { return this.motorcycle && !this.isBicycle; }
  /** Bicycle trick & boost state machine (only active when `isBicycle`). */
  get bicycleTricks(): BicycleTricks { return this.bikeTricks; }
  /** Motorcycle lean, aero tuck, wheelie & stoppie state machine (only active when `isSportbike`). */
  get motorcycleHandling(): MotorcycleHandling { return this.motoHandling; }
  get supportsDriver(): boolean { return this.motorcycle || hasVehicleDoors(this.body.children[0]); }

  /** The walker keeps its exact skinned mesh as it bends into the seat. */
  enterCharacter(entry: { character: PlayerFigure; position: THREE.Vector3; yaw: number }): void {
    this.driver?.dispose();
    this.disposeEjectedDriver();
    this.driver = entry.character;
    this.driver.reset();
    this.driverRoot.add(this.driver.group);
    const dx = entry.position.x - this.x * CELL_SIZE, dz = entry.position.z - this.z * CELL_SIZE;
    const start = new THREE.Vector3(
      dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw), entry.position.y - this.rideY,
      dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw),
    );
    this.driverSide = start.z < 0 ? -1 : 1;
    const startYaw = angleDelta(this.yaw, entry.yaw);
    if (this.motorcycle) {
      this.body.children[0].userData.dismountRider?.(-this.driverSide);
      this.entering = { phase: 'board', elapsed: -BIKE_ENTRY_DURATION, start, yaw: startYaw };
    } else if (this.boardedOccupied && vehicleCabin(this.body.children[0])) {
      this.ejectedDriver = new PlayerFigure(false);
      this.driverRoot.add(this.ejectedDriver.group);
      this.entering = { phase: 'pullout', elapsed: 0, start, yaw: startYaw, pullStart: start.clone(), pullYaw: startYaw };
    } else {
      this.entering = { phase: 'board', elapsed: 0, start, yaw: startYaw };
    }
    this.boardedOccupied = false;
    setVehicleDoor(this.body.children[0], this.driverSide, true);
    this.updateDriver(0);
  }

  takeCharacter(): PlayerFigure | null {
    const driver = this.driver;
    this.driver = null;
    driver?.group.removeFromParent();
    return driver;
  }

  getOut(): Handoff {
    const side = this.halfWidth + GET_OUT;
    return { kind: 'walk', x: this.x + Math.sin(this.yaw) * side * this.driverSide, z: this.z + Math.cos(this.yaw) * side * this.driverSide,
      yaw: this.yaw, exact: !!this.driver, ...(this.overWater !== null && { y: this.overWater }) };
  }

  /** `own`: the player's car to set off in; without one (`loadDefault` false) a traffic car is boarded. */
  constructor(loadDefault = true, own: { model: CarModelId; paint: number } = { model: 'civic', paint: PLAYER_COLOR }) {
    this.driverRoot.name = 'car-driver';
    this.object.add(this.body, this.driverRoot);
    if (!loadDefault) return;
    const dynamicsModel: BuiltinCarModelId = own.model in PLAYER_CARS ? (own.model as BuiltinCarModelId) : 'civic';
    const ownDraft = own.model in PLAYER_CARS ? null : draftOfId(own.model);
    this.dynamics = ownDraft ? new DraftDynamics(ownDraft) : new CarDynamics(heavyModelOfId(own.model) ?? dynamicsModel);
    void preloadPlayerCar(own.model).then(() => {
      if (this.disposed || this.target) return;
      const model = createPlayerCarMesh(own.model, own.paint);
      if (!model) return;
      if (isMotorcycleModel(model.userData.vehicleModel)) {
        // The bike comes with a rider of its own: it is the player's, so send them off at once.
        model.userData.playerControlled = true;
        model.userData.dismountRider?.();
        model.userData.updateVehicleMotion?.(0, 0, 60);
        this.halfLength = .14 * model.scale.x / CELL_SIZE;
        this.halfWidth = .057 * model.scale.z / CELL_SIZE;
      } else if (own.model !== 'civic') {
        // Measured on its own, before it takes up the car's heading.
        const size = closedVehicleBounds(model).getSize(new THREE.Vector3());
        this.halfLength = Math.max(.04, size.x / (2 * CELL_SIZE));
        this.halfWidth = Math.max(.025, size.z / (2 * CELL_SIZE));
        this.top = Math.max(.08, size.y);
      }
      this.body.add(model);
      this.createDriver();
      setVehicleDoor(model, -1, true, .45);
    }).catch((error: unknown) => {
      if (!this.disposed) console.warn(`Driving ${own.model} unavailable.`, error);
    });
  }

  /** A bike taken from the street, to leave standing where the rider gets off. */
  private streetBike: { bikes: StreetBikes; paint: number } | null = null;

  /**
   * Rides off on a bike standing in the street: a Gigant Road in that bike's paint, where it stood. False
   * if the bike is gone, or the Gigant Road is not loaded yet (it is fetched for next time).
   */
  rideStreetBike(world: ExploreWorld, bike: StreetBike): boolean {
    const bikes = world.bikes;
    const model = bikes && createGigantRoad(createContactShadow, { paint: bike.paint, riderless: true });
    if (!bikes || !model) {
      void loadGigantRoad().catch(() => {});
      return false;
    }
    if (!bikes.take(bike.id)) {
      disposeCarMesh(model);
      return false;
    }
    for (const old of this.body.children) disposeCarMesh(old as THREE.Group);
    this.body.clear();
    this.streetBike = { bikes, paint: bike.paint };
    this.dynamics = new CarDynamics('gigant');
    model.userData.playerControlled = true;
    model.userData.updateVehicleMotion?.(0, 0, 0);
    this.halfLength = .14 * model.scale.x / CELL_SIZE;
    this.halfWidth = .057 * model.scale.z / CELL_SIZE;
    this.body.add(model);
    ({ x: this.x, z: this.z, yaw: this.yaw } = bike);
    this.v = this.pitch = this.roll = 0;
    this.bikeTricks.reset();
    this.lastBikeTrick = null;
    this.motoHandling.reset();
    this.lastMotoStep = null;
    this.lastAccel = 0;
    this.dynamics.reset();
    this.settle(world, 0, true);
    this.resetChaseCamera();
    this.pose();
    return true;
  }

  /** Drive the selected traffic vehicle itself, with no clone or model swap. */
  board(world: ExploreWorld, target: Rideable): boolean {
    this.boardedOccupied = world.traffic.hasDriver?.(target) ?? false;
    if (!world.traffic.takeControl(target)) { this.boardedOccupied = false; return false; }
    for (const model of this.body.children) disposeCarMesh(model as THREE.Group);
    this.body.clear();
    this.target = target;
    this.owner = world.traffic;
    const model = target.mesh.userData.vehicleModel as DriveModel | undefined;
    const boardedDraft = draftOfMesh(target.mesh) ?? draftOfId(target.mesh.userData.dlcVehicleId as string | undefined);
    this.dynamics = boardedDraft ? new DraftDynamics(boardedDraft) : new CarDynamics(heavyModelOf(target.mesh) ?? model ?? 'default');
    ({ x: this.x, z: this.z, yaw: this.yaw, v: this.v } = target);
    this.dynamics.synchronize(this.v);
    const mesh = target.mesh;
    this.body.add(mesh);
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(0, 0, 0);
    this.object.updateMatrixWorld(true);
    const bounds = closedVehicleBounds(mesh);
    const size = bounds.getSize(new THREE.Vector3());
    this.halfLength = Math.max(.04, size.x / (2 * CELL_SIZE));
    this.halfWidth = Math.max(.025, size.z / (2 * CELL_SIZE));
    this.top = Math.max(.08, size.y);
    const rig = articulatedRigOf(mesh);
    if (rig) {
      this.halfLength = rig.tractorExtents.halfLength;
      this.halfWidth = rig.tractorExtents.halfWidth;
    } else if (this.motorcycle) {
      this.halfLength = .14 * mesh.scale.x / CELL_SIZE;
      this.halfWidth = .057 * mesh.scale.z / CELL_SIZE;
    }
    if (this.motorcycle) {
      mesh.userData.playerControlled = true;
      mesh.userData.dismountRider?.();
    }
    this.createDriver();
    if (this.motorcycle && this.driver) {
      this.entering = { phase: 'board', elapsed: -BIKE_ENTRY_DURATION, start: new THREE.Vector3(0, 0, -.13), yaw: 0 };
      this.driverSide = -1;
    }
    // A walker opened the approached side before handing over control. Direct
    // map selection opens the driver's side as well, then closes it behind them.
    const side: DoorSide = vehicleDoorIsOpen(mesh, 1) && !vehicleDoorIsOpen(mesh, -1) ? 1 : -1;
    if (!this.motorcycle) this.driverSide = side;
    setVehicleDoor(mesh, side, true, .45);
    autoCloseVehicleDoors(mesh, .45);
    this.settle(world, 0, true);
    this.resetChaseCamera();
    this.pose();
    this.updateDriver(0);
    world.traffic.setPlayer(null);
    return true;
  }

  /**
   * Which way to point along a road through (x, z): the one of `yaw` and its reverse
   * nearer `facing` that isn't blocked, or just `yaw` with no preference; null if blocked.
   */
  private alongRoad(world: ExploreWorld, x: number, z: number, yaw: number, facing?: number): number | null {
    const reverse = yaw + Math.PI;
    const options = facing === undefined ? [yaw]
      : Math.abs(angleDelta(facing, yaw)) <= Math.PI / 2 ? [yaw, reverse] : [reverse, yaw];
    return options.find((option) => !this.blocked(world, x, z, option)) ?? null;
  }

  place(world: ExploreWorld, tx: number, tz: number, strict: boolean, resume?: ExplorePose, facing?: number): boolean {
    const nearby = !resume && world.traffic.nearestRideable?.(tx, tz, strict ? 0.8 : MAX_PICK_DISTANCE);
    if (nearby && this.board(world, nearby)) return true;
    let best: { x: number; z: number; yaw: number } | null = null;
    let bestDist = strict ? MAX_PICK_DISTANCE ** 2 : Infinity;
    if (resume && !this.blocked(world, tx, tz, resume.yaw)) {
      best = { x: tx, z: tz, yaw: resume.yaw };
      bestDist = 0;
    }
    for (const b of world.state.buildings) {
      if (!isRoad(b.type)) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      const x = b.position.x + w / 2;
      const z = b.position.z + d / 2;
      const dist = (x - tx) ** 2 + (z - tz) ** 2;
      if (dist >= bestDist) continue;
      // Pointing along the road: an NS road runs along z.
      const yaw = this.alongRoad(world, x, z, b.orientation === 'NS' ? -Math.PI / 2 : 0, facing);
      if (yaw === null) continue;
      best = { x, z, yaw };
      bestDist = dist;
    }
    // A spot in another town of the region: the nearest road cell there, pointing along its street.
    if (strict && world.surfaceAt(tx, tz) !== 'outside' && !world.grid[Math.floor(tx)]?.[Math.floor(tz)]) {
      for (let cx = Math.floor(tx - MAX_PICK_DISTANCE); cx <= Math.floor(tx + MAX_PICK_DISTANCE); cx++) {
        for (let cz = Math.floor(tz - MAX_PICK_DISTANCE); cz <= Math.floor(tz + MAX_PICK_DISTANCE); cz++) {
          const x = cx + 0.5, z = cz + 0.5;
          const dist = (x - tx) ** 2 + (z - tz) ** 2;
          if (dist >= bestDist || world.surfaceAt(x, z) !== 'road') continue;
          const yaw = this.alongRoad(world, x, z,
            world.surfaceAt(x + 1, z) === 'road' || world.surfaceAt(x - 1, z) === 'road' ? 0 : -Math.PI / 2, facing);
          if (yaw === null) continue;
          best = { x, z, yaw };
          bestDist = dist;
        }
      }
    }
    if (!best) return false;
    ({ x: this.x, z: this.z, yaw: this.yaw } = best);
    this.v = this.pitch = this.roll = 0;
    this.bikeTricks.reset();
    this.lastBikeTrick = null;
    this.motoHandling.reset();
    this.lastMotoStep = null;
    this.lastAccel = 0;
    this.dynamics.reset();
    this.settle(world, 0, true);
    this.resetChaseCamera();
    this.pose();
    return true;
  }

  /** How far in from a bridge deck's edge its parapets reach, in cells; 0 while already against one. */
  private parapet = PARAPET;
  /**
   * Footprint points already inside something at the start of a step (see
   * contacts): those may stay there, so a car wedged into a corner can back
   * out, but no other point may move into anything.
   */
  private stuck = 0;

  private solid(world: ExploreWorld, x: number, z: number, radius = 0): boolean {
    const s = world.surfaceAt(x, z);
    // Water is not a wall: shallow water is forded and deep water swallows the car (see update).
    if (s === 'steep' || s === 'outside') return true;
    // Up on a bridge, the parapets stand inside the deck's edge.
    const p = this.parapet;
    if (p && deckLiftAt(x, z) > 0.05
      && [[p, 0], [-p, 0], [0, p], [0, -p]].some(([ox, oz]) => world.surfaceAt(x + ox, z + oz) === 'water')) return true;
    // Curbs, sidewalks and building plinths are driveable; actual buildings and tall props are not.
    if (!world.obstacles) return s === 'lot';
    // In the air the wheels are where the car is, so it clears anything lower than them.
    const y = Math.max(this.surfaceY(world, x, z, this.footing()), this.airborne || radius > 0 ? this.footing() : -Infinity);
    return world.obstacles.hits(x, z, radius, y + CLIMB, y + this.top);
  }

  /**
   * Height a wheel would roll on at (x, z), coming from a surface at `from`:
   * the ground's own surface, or a plinth, ramp or deck within a step of it.
   */
  private surfaceY(world: ExploreWorld, x: number, z: number, from: number): number {
    const ground = world.groundY?.(x, z) ?? groundAt(x, z) + ROAD_Y;
    return world.obstacles ? Math.max(ground, world.obstacles.walkableTopAt(x, z, Math.max(from, ground) + CLIMB)) : ground;
  }

  /** Whether the car's footprint at this pose touches anything solid. */
  private blocked(world: ExploreWorld, x: number, z: number, yaw: number): boolean {
    return (this.contacts(world, x, z, yaw) & ~this.stuck) !== 0;
  }

  private articulated(): ArticulatedRig | undefined {
    return articulatedRigOf(this.body.children[0]);
  }

  /** Which points round the car's footprint (and articulated trailer, if any) touch something solid, one bit each. */
  private contacts(world: ExploreWorld, x: number, z: number, yaw: number): number {
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const rx = -fz, rz = fx;
    let mask = 0;
    FOOTPRINT.forEach(([a, b], i) => {
      if (this.solid(world, x + fx * this.halfLength * a + rx * this.halfWidth * b, z + fz * this.halfLength * a + rz * this.halfWidth * b)) mask |= 1 << i;
    });
    const r = Math.min(this.halfWidth * 0.95, this.halfLength * 0.95);
    const reach = Math.max(0, this.halfLength - r);
    const centerBase = FOOTPRINT.length;
    CENTERLINE_T.forEach((t, i) => {
      const off = t * reach;
      if (this.solid(world, x + fx * off, z + fz * off, r)) mask |= 1 << (centerBase + i);
    });
    const rig = this.articulated();
    if (rig) {
      const tp = trailerWorldPose(x, z, yaw, rig);
      const tfx = Math.cos(tp.yaw), tfz = -Math.sin(tp.yaw);
      const trx = -tfz, trz = tfx;
      const baseBit = centerBase + CENTERLINE_T.length;
      TRAILER_FOOTPRINT.forEach(([a, b], i) => {
        if (this.solid(world, tp.centerX + tfx * rig.trailerExtents.halfLength * a + trx * rig.trailerExtents.halfWidth * b,
          tp.centerZ + tfz * rig.trailerExtents.halfLength * a + trz * rig.trailerExtents.halfWidth * b)) mask |= 1 << (baseBit + i);
      });
      const tr = Math.min(rig.trailerExtents.halfWidth * 0.82, rig.trailerExtents.halfLength * 0.82);
      const tMin = -0.9 * rig.trailerExtents.halfLength + tr;
      const tMax = 0.85 * rig.trailerExtents.halfLength - tr;
      const tMid = (tMin + tMax) * 0.5;
      const tSpan = Math.max(0, (tMax - tMin) * 0.5);
      const tCenterBase = baseBit + TRAILER_FOOTPRINT.length;
      TRAILER_CENTERLINE_T.forEach((t, i) => {
        const off = tMid + t * tSpan;
        if (this.solid(world, tp.centerX + tfx * off, tp.centerZ + tfz * off, tr)) mask |= 1 << (tCenterBase + i);
      });
    }
    return mask;
  }

  /** What the engine is doing, for its sound. */
  engineState(): EngineState | null {
    // A bicycle is pedalled: there is no engine to hear.
    if (isPedalled(this.body.children[0])) return null;
    // Horses and oxen have no engine: hoof beats and wheel creaks instead.
    if (isDraftDynamics(this.dynamics)) {
      return {
        kind: 'hooves',
        kmh: Math.abs(this.v) * DRIVING_METRES_PER_CELL * 3.6,
        ox: this.dynamics.draft.drawnBy === 'ox',
        rough: false,
      };
    }
    const rawModel = this.body.children[0]?.userData?.vehicleModel as string | undefined;
    return {
      kind: 'car',
      model: rawModel ?? this.dynamics.model,
      rpm: this.dynamics.rpm,
      throttle: this.throttle,
      running: this.dynamics.fuelled && this.sinking === null,
    };
  }

  /** What it presses into soft ground; null while it is off the ground. */
  groundTrack(): GroundTrack | null {
    if (this.airborne || this.sinking !== null) return null;
    if (this.isBicycle) return BICYCLE_TRACK;
    if (this.motorcycle) return MOTORCYCLE_TRACK;
    const tank = tankGroundTrack(this.body.children[0]);
    if (tank) return tank;
    return isDraftDynamics(this.dynamics) ? this.draftTrack(this.dynamics.draft.drawnBy) : CAR_TRACK;
  }

  /** The wheels of the cart, and the hooves in front of it. */
  private draftTrack(drawnBy: DraftSpec['drawnBy']): GroundTrack {
    const mesh = this.body.children[0];
    const known = (mesh?.userData.draftTeam ?? mesh?.children.find(child => child.userData.draftTeam)?.userData.draftTeam) as DraftTeam | undefined;
    const metres = CELL_METRES / CELL_SIZE;
    // A model in one piece does not say where its animals end: take the front of it.
    const team = known ?? { front: this.halfLength * CELL_SIZE, back: 0, halfWidth: this.halfWidth * CELL_SIZE };
    const ahead = (team.front + team.back) / 2 * metres;
    const cart = (Math.min(team.back, 0) - this.halfLength * CELL_SIZE) / 2 * metres;
    const gauge = this.halfWidth * CELL_METRES * 0.85, spread = team.halfWidth * metres;
    // Wider than one animal between its shafts: a pair.
    const animals = spread > 0.65 ? [{ ahead, right: -spread / 2 }, { ahead, right: spread / 2 }] : [{ ahead, right: 0 }];
    return {
      wheels: [{ ahead: cart, right: -gauge }, { ahead: cart, right: gauge }], width: 0.1,
      team: { shape: drawnBy === 'horse' ? 'hoof' : 'cloven', size: drawnBy === 'camel' ? 0.2 : 0.15, animals },
    };
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    if (this.target && !this.owner?.isControlled(this.target)) {
      this.handoff = this.getOut();
      return;
    }
    if (this.sinking !== null) {
      this.sink(dt, input, world);
      return;
    }
    const doorModel = this.body.children[0];
    if (this.ejectedFlee) this.updateEjectedDriver(dt);
    if (this.entering) {
      // Allow the player to cancel car entry with E so controls never feel locked out.
      if (input.use && !this.motorcycle && this.entering.phase !== 'pullout') {
        // Back out from however far in they are.
        const { phase, elapsed } = this.entering;
        this.entering = null;
        this.exiting = CAR_DOOR_WAIT + (phase === 'board' ? CAR_ENTRY_DURATION - elapsed : 0);
        const outside = this.getOut();
        this.exitStart.set(0, (world.groundY?.(outside.x, outside.z) ?? this.rideY) - this.rideY, this.driverSide * (this.halfWidth + GET_OUT) * CELL_SIZE);
        setVehicleDoor(doorModel, this.driverSide, true);
        this.updateDriver(dt);
        this.holdStill(dt);
        return;
      }
      this.updateDriver(dt);
      this.holdStill(dt);
      return;
    }
    // On a stunt track the doors stay shut until the car is back on the ground.
    if (input.use && this.ride) input = { ...input, use: false };
    if (input.use && this.exiting === null) {
      if (this.motorcycle || hasVehicleDoors(doorModel)) {
        this.exiting = 0;
        this.v = 0;
        this.dynamics.synchronize(0);
        this.throttle = false;
        setVehicleDoor(doorModel, this.driverSide, true);
        const outside = this.getOut();
        this.exitStart.set(0, (world.groundY?.(outside.x, outside.z) ?? this.rideY) - this.rideY, this.driverSide * (this.halfWidth + GET_OUT) * CELL_SIZE);
      } else {
        this.handoff = this.getOut();
        return;
      }
    }
    if (this.exiting !== null) {
      this.exiting += Math.max(0, dt);
      this.holdStill(dt);
      this.updateDriver(dt);
      if (this.exiting >= (this.motorcycle ? BIKE_ENTRY_DURATION : this.driver ? CAR_EXIT_DURATION : CAR_DOOR_WAIT)) {
        setVehicleDoor(doorModel, this.driverSide, true, .2);
        this.handoff = this.getOut();
      }
      return;
    }
    // Wait for the entry door to close before applying throttle.
    if (doorModel && vehicleDoorsInUse(doorModel)) {
      this.holdStill(dt);
      this.updateDriver(0);
      return;
    }
    // Time and distance substeps keep steering, grip and collisions consistent
    // at low frame rates, including when crossing from asphalt onto grass.
    dt = Math.max(0, Math.min(dt, 0.25));
    const oldSpeed = this.v;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)), Math.ceil(Math.abs(this.v * dt) / SUBSTEP));
    const h = dt / steps;
    let wheelTravel = 0;
    const model = this.body.children[0];
    // An empty tank cuts the engine: the car only coasts and brakes.
    const bicycle = this.isBicycle;
    const sportbike = this.isSportbike;
    const crank = bicycle ? ((model?.userData.bikeCrank as (() => number) | undefined)?.() ?? 0) : 0;
    const trick = bicycle
      ? this.bikeTricks.update(dt, input, this.v, this.airborne, this.vy, crank, !this.ride)
      : null;
    const motoStep = sportbike
      ? this.motoHandling.update(
        dt, input, this.v, this.dynamics.yawRate, this.lastAccel, this.dynamics.gear, this.airborne,
        this.dynamics.lean, this.dynamics.engineBraking, this.dynamics.shiftPulse,
      )
      : null;
    this.lastBikeTrick = trick;
    this.lastMotoStep = motoStep;
    if (trick && trick.jumpVy > 0) {
      this.vy = trick.jumpVy;
      this.rideY += 0.002;
      this.airborne = true;
    }
    this.dynamics.fuelled = vehicleFuel(model) > 0;
    this.throttle = input.forward || input.back;
    this.leftFor = Math.max(0, this.leftFor - dt);
    this.trackBlend = Math.max(0, this.trackBlend - dt / TRACK_BLEND);
    // On a bicycle, Space is bunny-hop rather than handbrake.
    const stepInput = bicycle ? { ...input, action: false } : input;
    const boost = trick
      ? { topSpeed: trick.topSpeedMult, accel: trick.accelMult }
      : motoStep
        ? { topSpeed: motoStep.topSpeedMult, accel: motoStep.accelMult }
        : undefined;
    const stoppieBrake = trick?.stoppieBrake || motoStep?.stoppieBrake || 0;
    for (let i = 0; i < steps; i++) {
      if (this.ride) {
        wheelTravel += this.rideTrack(world, h, stepInput);
        continue;
      }
      // In the air the wheels have no grip: the car keeps its speed and heading.
      if (!this.airborne) {
        const onRoad = world.surfaceAt(this.x, this.z) === 'road';
        if (isDraftDynamics(this.dynamics)) this.dynamics.setSlope(this.climb);
        this.v = this.dynamics.step(h, this.v, stepInput, onRoad, world.roadSpeedAt(this.x, this.z), boost);
        if (!onRoad) this.v *= Math.exp(-h * (1 - (world.surfaceGrip?.(this.x, this.z) ?? 1)) * 1.6);
        if (stoppieBrake > 0 && this.v > 0) {
          this.v = Math.max(0, this.v - stoppieBrake * h);
          this.dynamics.synchronize(this.v);
        }
        // Wading: the water holds the car back, the more the deeper it is.
        const depth = this.depth(world);
        if (depth > 0) this.v *= Math.exp(-h * (WADE_DRAG + WADE_DEEP_DRAG * Math.min(1, depth / WADE_DEPTH)));
      }
      const x = this.x, z = this.z, prevYaw = this.yaw, sign = Math.sign(this.v);
      this.step(world, h, this.airborne ? 0 : this.dynamics.yawRate * Math.max(0.65, world.surfaceGrip?.(this.x, this.z) ?? 1));
      const moved = Math.hypot(this.x - x, this.z - z) * sign;
      wheelTravel += moved;
      const rig = this.articulated();
      if (rig) {
        stepArticulatedTrailer(rig, moved, angleDelta(prevYaw, this.yaw));
        syncArticulatedRig(rig);
      }
    }
    advanceVehicleWheels(this.body, wheelTravel * CELL_SIZE, this.dynamics.steer, dt);
    burnFuel(model, Math.abs(wheelTravel), this.dynamics.fuelled && (input.forward || input.back));
    this.services.update(world, this.x, this.z, this.v, model, dt);
    this.dynamics.damage = vehicleDamage(model);
    // A boarded car's smoke is animated by traffic, which still owns it.
    if (model && !this.target) updateVehicleDamage(model, dt, false);
    const accel = (this.v - oldSpeed) / Math.max(dt, 1e-4);
    this.lastAccel = accel;
    const yawRate = this.dynamics.yawRate;
    if (model) {
      // Brake lamps on the brake, or on the pedal that works against the way it rolls; signals follow the steering.
      const braking = input.action || (input.back && this.v > 0.05) || (input.forward && this.v < -0.05);
      const turning = Math.abs(this.v) > 0.05 || input.forward || input.back;
      model.userData.lamps = {
        brake: braking || (Math.abs(this.v) < 0.02 && !input.forward && !input.back),
        left: turning && input.left && !input.right,
        right: turning && input.right && !input.left,
      };
    }
    // Up on a track the car passes over traffic rather than into it.
    if (!this.ride) this.bumpTraffic(world);

    // The body squats under power, dives under braking and leans out of turns.
    const susp = SUSPENSION_FEEL[this.dynamics.model] ?? SUSPENSION_FEEL.default;
    const ease = 1 - Math.exp(-dt * susp.rate);
    if (trick) {
      this.pitch = trick.pitch;
      const bikeShadow = model?.userData.bikeShadow as THREE.Mesh | undefined;
      if (bikeShadow) bikeShadow.visible = !this.airborne && Math.abs(this.pitch) < 0.12;
    } else if (motoStep) {
      this.pitch = motoStep.pitch;
      const bikeShadow = model?.userData.bikeShadow as THREE.Mesh | undefined;
      if (bikeShadow) bikeShadow.visible = !this.airborne && Math.abs(this.pitch) < 0.12;
    } else {
      const targetPitch = THREE.MathUtils.clamp(accel * PITCH_PER_ACCEL * susp.pitch, -0.075, 0.05);
      this.pitch += (targetPitch - this.pitch) * ease;
    }
    if (motoStep) {
      this.roll = motoStep.roll;
    } else if (isDraftDynamics(this.dynamics)) {
      // Wooden wheels and unsprung axles: a mild sway and bounce that grows with pace and on rough ground.
      const d = this.dynamics;
      const pace = Math.min(1, Math.abs(this.v) * 36 / Math.max(1, d.draft.canter));
      const rough = world.surfaceAt(this.x, this.z) === 'road' && world.roadSpeedAt(this.x, this.z) > 0.6 ? 1 : 1.7;
      this.draftBob += dt * Math.abs(this.v) * CELL_SIZE;
      const hz = d.draft.drawnBy === 'ox' ? 1.6 : 2.2 + 1.2 * pace;
      const phase = this.draftBob * hz * 2.2;
      const amp = (this.airborne ? 0 : 1) * (0.006 + 0.016 * pace) * rough;
      this.pitch += (Math.sin(phase) * amp - this.pitch) * Math.min(1, dt * 14);
      this.roll += (Math.sin(phase * 0.5 + 1.3) * amp * 1.3 + THREE.MathUtils.clamp(yawRate * this.v * 0.02, -0.05, 0.05) - this.roll) * Math.min(1, dt * 10);
      this.draftBounce = Math.abs(Math.sin(phase)) * amp * 0.5;
    } else {
      const bank = this.motorcycle
        ? -THREE.MathUtils.clamp(Math.atan(yawRate * this.v * DRIVING_METRES_PER_CELL / 9.81), -.55, .55)
        : THREE.MathUtils.clamp(yawRate * this.v * ROLL_PER_LATERAL * susp.roll, -.095, .095);
      this.roll += (bank + (trick?.roll ?? 0) - this.roll) * ease;
    }
    this.updateChaseCamera(dt);
    if (!this.ride) {
      const was = this.footing();
      this.settle(world, dt);
      this.boardTrack(world, was);
      // Wheels down past the shallows: the bottom drops away and the car goes in.
      if (!this.airborne && !this.ride && this.depth(world) > WADE_DEPTH) this.plunge(world);
    } else {
      [this.squat, this.squatVel] = spring(this.squat, this.squatVel, 0, SQUAT_RATE, dt);
    }
    this.wash(dt, world);
    this.pose();
    this.updateDriver(dt);
    const shot = this.armament?.update(dt, input);
    if (shot) world.fireVehicle?.(shot);
    const pose = { x: this.x, z: this.z, y: this.footing(), yaw: this.yaw, v: this.v };
    if (this.target) this.owner!.syncControlled(this.target, pose);
    else {
      // Its size, so traffic and people on foot know how much road it fills.
      const model = this.body.children[0];
      world.traffic.setPlayer({ ...pose, ...(model ? bodyExtents(model) : { halfLength: BODY_HALF_LEN, halfWidth: BODY_HALF_WIDTH }) });
    }
  }

  private step(world: ExploreWorld, h: number, yawRate: number): void {
    // Already pressed against a parapet (as when put down there): free to drive away from it.
    this.parapet = PARAPET;
    if (this.blocked(world, this.x, this.z, this.yaw)) this.parapet = 0;
    // Only an edge wedged into something; a car whose centre is inside is just blocked.
    const contacts = this.contacts(world, this.x, this.z, this.yaw);
    this.stuck = contacts & CENTRE ? 0 : contacts;
    try {
      this.move(world, h, yawRate);
    } finally {
      this.parapet = PARAPET;
      this.stuck = 0;
    }
  }

  private move(world: ExploreWorld, h: number, yawRate: number): void {
    // Turning against a wall swings the body off it instead of locking the steering.
    if (yawRate) this.turnAgainstWall(world, this.yaw + yawRate * h);

    // Speed is along the surface (or the launch path): on a slope less of it is over the ground.
    const run = this.v * Math.cos(this.climb) * h;
    const dx = Math.cos(this.yaw + this.dynamics.slip) * run;
    const dz = -Math.sin(this.yaw + this.dynamics.slip) * run;
    if (!this.blocked(world, this.x + dx, this.z + dz, this.yaw)) {
      this.x += dx;
      this.z += dz;
      this.scraping = false;
      return;
    }
    if (this.glance(world, h, dx, dz)) return;
    // Scrape along the wall on whichever axis is free.
    const slideX = Math.abs(dx) > 1e-5 && !this.blocked(world, this.x + dx, this.z, this.yaw);
    const slideZ = !slideX && Math.abs(dz) > 1e-5 && !this.blocked(world, this.x, this.z + dz, this.yaw);
    if (slideX) this.x += dx;
    else if (slideZ) this.z += dz;
    // A head-on impact stops the car instead of producing a rubbery bounce.
    if (slideX || slideZ) {
      this.v *= Math.exp(-h * SCRAPE_DRAG);
      return;
    }
    this.hitWall(world, Math.cos(this.yaw) * Math.sign(this.v), -Math.sin(this.yaw) * Math.sign(this.v));
    // Pushing on into the wall with the wheels turned scrubs the nose round along it.
    const steer = this.dynamics.steer;
    if (this.throttle && Math.abs(steer) > 1e-3) {
      const creep = Math.sign(this.v || 1) * Math.max(Math.abs(run) / h, WALL_CREEP) * h;
      this.turnAgainstWall(world, this.yaw + creep * Math.tan(steer) / CAR_WHEELBASE);
    }
    this.v = 0;
    // Stopped, but the wheels stay turned so the car can steer away.
    this.dynamics.stopDead();
  }

  private turnAgainstWall(world: ExploreWorld, yaw: number): void {
    if (!this.blocked(world, this.x, this.z, yaw)) this.yaw = yaw;
    else this.pivotOffWall(world, yaw);
  }

  /** Whether the car is already sliding along a wall (so a scrape thuds once, not every step). */
  private scraping = false;

  /**
   * Which way is out of whatever the footprint at this pose touches: felt
   * round each point that hits for the side the wall is open to, or failing
   * that, from those points towards the middle of the car. Null if nothing new is hit.
   */
  private wallNormal(world: ExploreWorld, x: number, z: number, yaw: number): { nx: number; nz: number } | null {
    const mask = this.contacts(world, x, z, yaw) & ~this.stuck & ~CENTRE;
    if (!mask) return null;
    const fx = Math.cos(yaw), fz = -Math.sin(yaw), rx = -fz, rz = fx;
    let gx = 0, gz = 0, cx = 0, cz = 0;
    const probe = (ox: number, oz: number, radius: number) => {
      cx -= ox;
      cz -= oz;
      const px = x + ox, pz = z + oz;
      for (const e of WALL_PROBE) {
        const sx = Number(this.solid(world, px - e, pz, radius)) - Number(this.solid(world, px + e, pz, radius));
        const sz = Number(this.solid(world, px, pz - e, radius)) - Number(this.solid(world, px, pz + e, radius));
        if (!sx && !sz) continue;
        gx += sx;
        gz += sz;
        break;
      }
    };
    FOOTPRINT.forEach(([a, b], i) => {
      if (!(mask & 1 << i)) return;
      probe(fx * this.halfLength * a + rx * this.halfWidth * b, fz * this.halfLength * a + rz * this.halfWidth * b, 0);
    });
    const r = Math.min(this.halfWidth * 0.95, this.halfLength * 0.95);
    const reach = Math.max(0, this.halfLength - r);
    const centerBase = FOOTPRINT.length;
    CENTERLINE_T.forEach((t, i) => {
      if (!(mask & 1 << (centerBase + i))) return;
      const off = t * reach;
      probe(fx * off, fz * off, r);
    });
    const [nx, nz] = Math.hypot(gx, gz) > 1e-6 ? [gx, gz] : [cx, cz];
    const length = Math.hypot(nx, nz);
    return length < 1e-6 ? null : { nx: nx / length, nz: nz / length };
  }

  /** Steered into a wall: push the car out a little so it can turn to the new yaw. */
  private pivotOffWall(world: ExploreWorld, yaw: number): void {
    const n = this.wallNormal(world, this.x, this.z, yaw);
    if (!n) return;
    for (const push of PIVOT_PUSH) {
      const x = this.x + n.nx * push, z = this.z + n.nz * push;
      if (this.blocked(world, x, z, yaw)) continue;
      this.x = x;
      this.z = z;
      this.yaw = yaw;
      return;
    }
  }

  /**
   * A glancing hit: slide along the wall, losing the part of the motion that
   * went into it, and turn the car to run with the wall. False for a head-on hit.
   */
  private glance(world: ExploreWorld, h: number, dx: number, dz: number): boolean {
    const n = this.wallNormal(world, this.x + dx, this.z + dz, this.yaw);
    const length = Math.hypot(dx, dz);
    if (!n || length < 1e-7) return false;
    const into = -(dx * n.nx + dz * n.nz) / length;
    if (into > HEAD_ON) return false;
    const along = dx * n.nx + dz * n.nz;
    const sx = dx - along * n.nx, sz = dz - along * n.nz;
    // A hair out of the wall as it slides, so a rough edge does not catch it.
    const out = Math.max(0, into) * 2e-3;
    let moved = false;
    for (const [x, z] of [[this.x + sx + n.nx * out, this.z + sz + n.nz * out], [this.x + sx, this.z + sz]]) {
      if (this.blocked(world, x, z, this.yaw)) continue;
      this.x = x;
      this.z = z;
      moved = true;
      break;
    }
    if (!moved) return false;
    if (!this.scraping && into > 0.35) {
      const speed = Math.abs(this.v) * into;
      if (speed > CRASH_MIN_SPEED) world.onCrash?.(Math.min(1, speed / CRASH_FULL_SPEED));
    }
    this.scraping = true;
    // The wall takes speed by how square-on it was met, and turns the car to run along it.
    this.v *= Math.exp(-h * (SCRAPE_DRAG + SCRAPE_SQUARE * Math.max(0, into)));
    const heading = Math.atan2(-sz, sx) + (this.v < 0 ? Math.PI : 0);
    const most = WALL_ALIGN * Math.abs(this.v) * h;
    this.turnAgainstWall(world, this.yaw + THREE.MathUtils.clamp(angleDelta(this.yaw, heading), -most, most));
    return true;
  }

  /**
   * Crash into traffic and parked cars as rigid bodies: an impulse along the
   * contact normal, shared by mass, with a twist from where they touched.
   * Footprints are oriented boxes, so a car can pull out of a tight parking bay.
   */
  private boxOverlap(
    ax: number, az: number, ayaw: number, aExt: Extents,
    bx: number, bz: number, byaw: number, bExt: Extents,
  ): Contact | null {
    const afx = Math.cos(ayaw), afz = -Math.sin(ayaw);
    const bfx = Math.cos(byaw), bfz = -Math.sin(byaw);
    let hit: Contact | null = null;
    for (const [u, v] of OUTLINE) {
      const mine = penetration(ax + afx * aExt.halfLength * u - afz * aExt.halfWidth * v,
        az + afz * aExt.halfLength * u + afx * aExt.halfWidth * v, bx, bz, byaw, bExt);
      if (mine && (!hit || mine.depth > hit.depth)) hit = mine;
      const theirs = penetration(bx + bfx * bExt.halfLength * u - bfz * bExt.halfWidth * v,
        bz + bfz * bExt.halfLength * u + bfx * bExt.halfWidth * v, ax, az, ayaw, aExt);
      if (theirs && (!hit || theirs.depth > hit.depth)) hit = { ...theirs, nx: -theirs.nx, nz: -theirs.nz };
    }
    return hit;
  }

  private bumpTraffic(world: ExploreWorld): void {
    const model = this.body.children[0];
    const rig = articulatedRigOf(model);
    const own = rig ? rig.tractorExtents : (model ? bodyExtents(model) : { halfLength: BODY_HALF_LEN, halfWidth: BODY_HALF_WIDTH });
    const ownParts: Array<{ x: number; z: number; yaw: number; ext: Extents }> = [
      { x: this.x, z: this.z, yaw: this.yaw, ext: own },
    ];
    if (rig) {
      const tp = trailerWorldPose(this.x, this.z, this.yaw, rig);
      ownParts.push({ x: tp.centerX, z: tp.centerZ, yaw: tp.yaw, ext: rig.trailerExtents });
    }
    const maxDist2 = rig ? 4 : 1.5;
    for (const car of world.traffic.getCars()) {
      if (car === this.target || car.leaving >= 0) continue;
      if (Math.abs(car.mesh.position.y - this.footing()) >= CAR_LEVEL_SEP) continue;
      const otherRig = articulatedRigOf(car.mesh);
      const broad = otherRig ? 4 : maxDist2;
      if ((this.x - car.x) ** 2 + (this.z - car.z) ** 2 > broad) continue;
      const other = otherRig ? otherRig.tractorExtents : bodyExtents(car.mesh);
      const otherParts: Array<{ x: number; z: number; yaw: number; ext: Extents }> = [
        { x: car.x, z: car.z, yaw: car.yaw, ext: other },
      ];
      if (otherRig) {
        const otp = trailerWorldPose(car.x, car.z, car.yaw, otherRig);
        otherParts.push({ x: otp.centerX, z: otp.centerZ, yaw: otp.yaw, ext: otherRig.trailerExtents });
      }
      let hit: Contact | null = null;
      let hitOwn = own;
      let hitOther = other;
      for (const a of ownParts) {
        for (const b of otherParts) {
          const c = this.boxOverlap(a.x, a.z, a.yaw, a.ext, b.x, b.z, b.yaw, b.ext);
          if (c && (!hit || c.depth > hit.depth)) {
            hit = c;
            hitOwn = a.ext;
            hitOther = b.ext;
          }
        }
      }
      if (hit) this.collide(world, car, hit, hitOwn, hitOther);
    }
    this.bumpTrains(world, ownParts);
  }

  /** Solid rigid-body impact against active train carriages (treated as immovable moving bodies). */
  private bumpTrains(world: ExploreWorld, ownParts: ReadonlyArray<{ x: number; z: number; yaw: number; ext: Extents }>): void {
    const hulls = world.trains?.getCarHulls?.();
    if (!hulls?.length) return;
    for (const h of hulls) {
      const carY = this.footing();
      if (carY + this.top <= h.y || carY >= h.y + h.height) continue;
      if ((this.x - h.x) ** 2 + (this.z - h.z) ** 2 > 4) continue;
      const trainExt: Extents = { halfLength: h.halfLength, halfWidth: h.halfWidth };
      let hit: Contact | null = null;
      let hitOwn = ownParts[0].ext;
      for (const a of ownParts) {
        const c = this.boxOverlap(a.x, a.z, a.yaw, a.ext, h.x, h.z, h.yaw, trainExt);
        if (c && (!hit || c.depth > hit.depth)) {
          hit = c;
          hitOwn = a.ext;
        }
      }
      if (!hit) continue;
      const { nx, nz, px, pz } = hit;
      const push = hit.depth + 1e-3;
      if (!this.blocked(world, this.x + nx * push, this.z + nz * push, this.yaw)) {
        this.x += nx * push;
        this.z += nz * push;
      }
      const heading = this.yaw + this.dynamics.slip;
      const vx = Math.cos(heading) * this.v, vz = -Math.sin(heading) * this.v;
      const closing = (vx - h.vx) * nx + (vz - h.vz) * nz;
      if (closing >= 0) continue;
      const mine = massOf(hitOwn);
      const impulse = -(1 + RESTITUTION) * closing * mine;
      const strength = -closing;
      if (strength > CRASH_MIN_SPEED) {
        const model = this.body.children[0];
        const dent = model ? absorbBump(model, impulse / mine) : 0;
        if (model && dent > 0) damageVehicle(model, px, pz, nx, nz, dent, CELL_SIZE);
        world.onCrash?.(Math.min(1, strength / CRASH_FULL_SPEED));
      }
      const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
      this.v += impulse / mine * (nx * fx + nz * fz);
      const ux = px - this.x, uz = pz - this.z;
      this.dynamics.yawRate += PLAYER_SPIN_KICK * (uz * impulse * nx - ux * impulse * nz) / inertiaOf(hitOwn);
    }
  }

  /** Resolves one contact; the normal points from the other car towards us. */
  private collide(world: ExploreWorld, car: Rideable, hit: Contact, own: Extents, other: Extents): void {
    const { nx, nz, px, pz } = hit;
    const mine = massOf(own), theirs = massOf(other);
    const heading = this.yaw + this.dynamics.slip;
    const vx = Math.cos(heading) * this.v, vz = -Math.sin(heading) * this.v;
    const them = world.traffic.motionOf(car);
    // Closing speed along the normal: negative while the cars approach.
    const closing = (vx - them.vx) * nx + (vz - them.vz) * nz;
    let impulse = closing < 0 ? -(1 + RESTITUTION) * closing / (1 / mine + 1 / theirs) : 0;
    // Their share of separating the bodies, by mass.
    const share = mine / (mine + theirs);
    const rx = px - car.x, rz = pz - car.z;
    // Torque about the vertical axis from the impulse -impulse·n acting at the contact.
    const spin = (rz * -impulse * nx - rx * -impulse * nz) / inertiaOf(other);
    const moved = world.traffic.knock(car, -impulse * nx / theirs, -impulse * nz / theirs, spin,
      -nx * hit.depth * share, -nz * hit.depth * share);
    // An unmoved car is a wall: we take all of the impulse and separation.
    if (!moved && closing < 0) impulse = -(1 + RESTITUTION) * closing * mine;
    const separation = moved ? hit.depth * (1 - share) : hit.depth;
    const push = separation + 1e-3;
    if (!this.blocked(world, this.x + nx * push, this.z + nz * push, this.yaw)) {
      this.x += nx * push;
      this.z += nz * push;
    }
    if (!impulse) return;
    const strength = -closing;
    if (strength > CRASH_MIN_SPEED) {
      if (moved) damageVehicle(car.mesh, px, pz, -nx, -nz, impulse / theirs, CELL_SIZE);
      const model = this.body.children[0];
      // Our own car shrugs off scrapes and the first few knocks.
      const dent = model ? absorbBump(model, impulse / mine) : 0;
      if (model && dent > 0) damageVehicle(model, px, pz, nx, nz, dent, CELL_SIZE);
      world.onCrash?.(Math.min(1, strength / CRASH_FULL_SPEED));
    }
    // Tyres keep us rolling along our heading: only that part of the kick survives.
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    this.v += impulse / mine * (nx * fx + nz * fz);
    const ux = px - this.x, uz = pz - this.z;
    this.dynamics.yawRate += PLAYER_SPIN_KICK * (uz * impulse * nx - ux * impulse * nz) / inertiaOf(own);
  }

  /** Forecourt status first; otherwise a warning when the tank runs low. */
  prompt(): string | null {
    if (this.sinking !== null) return `${this.motorcycle ? 'The bike is' : 'Your car is'} going under… · E get out`;
    if (this.entering) return this.motorcycle ? 'Mounting the bike…' : 'Getting into the car…';
    if (this.exiting !== null) return this.motorcycle ? 'Getting off the bike…' : 'Getting out of the car…';
    const model = this.body.children[0];
    if (model && vehicleDoorsInUse(model)) return 'Closing door… · E get out';
    const forecourt = this.services.prompt(model);
    if (forecourt) return forecourt;
    const fuel = vehicleFuel(model);
    if (fuel <= 0) return 'Out of fuel · coast to a gas station, or E to get out';
    if (fuel < LOW_FUEL) return `Low fuel (${Math.round(fuel * 100)}%) · find a gas station`;
    return null;
  }

  /** Knocked something over: slowed by its weight, and dented if the bumpers cannot take it. */
  bump(loss: number): void {
    const before = Math.abs(this.v);
    this.v *= 1 - Math.max(0, Math.min(1, loss));
    const model = this.body.children[0];
    const dent = model ? absorbBump(model, before * loss) : 0;
    if (model && dent > 0) {
      const dx = Math.cos(this.yaw) * Math.sign(this.v || 1), dz = -Math.sin(this.yaw) * Math.sign(this.v || 1);
      damageVehicle(model, this.x + dx * this.halfLength, this.z + dz * this.halfLength, -dx, -dz, dent, CELL_SIZE);
      this.dynamics.damage = vehicleDamage(model);
    }
  }

  /** Height of the pier or ship's deck the car is on, out over water; null anywhere else. */
  private overWater: number | null = null;

  /** How far out into water the car's centre is, in cells; 0 on land, on a bridge and on a deck. */
  private depth(world: ExploreWorld): number {
    if (this.overWater !== null) return 0;
    if (world.surfaceAt(this.x, this.z) !== 'water') return 0;
    return world.shoreDistance?.(this.x, this.z, 1) ?? 1;
  }

  /** Drove off the shallows into deep water: a splash, and the car starts to go down. */
  private plunge(world: ExploreWorld): void {
    this.sinking = 0;
    const speed = Math.abs(this.v);
    const dir = Math.sign(this.v || 1);
    const fx = Math.cos(this.yaw) * dir, fz = -Math.sin(this.yaw) * dir;
    const strength = Math.min(1, 0.3 + speed / 1.5);
    this.spray.burst((this.x + fx * this.halfLength) * CELL_SIZE, WATER_Y, (this.z + fz * this.halfLength) * CELL_SIZE, fx, fz, strength);
    this.spray.burst((this.x - fx * this.halfLength) * CELL_SIZE, WATER_Y, (this.z - fz * this.halfLength) * CELL_SIZE, -fz, fx, strength * 0.5);
    world.onSplash?.(strength);
    this.throttle = false;
    this.dynamics.slip = this.dynamics.yawRate = 0;
    const model = this.body.children[0];
    if (model) model.userData.lamps = { brake: false, left: false, right: false };
  }

  /**
   * Going down: carried on a little by its own way, nose first, bubbling. A
   * moment after it goes in (or at E) the driver gets out and swims; the car
   * goes on sinking behind them as a wreck (see abandon).
   */
  private sink(dt: number, input: ExploreInput, world: ExploreWorld): void {
    const was = this.sinking!;
    this.sinkStep(dt);
    if (this.target) this.owner!.syncControlled(this.target, { x: this.x, z: this.z, yaw: this.yaw, v: this.v });
    else world.traffic.setPlayer(null);
    // Asked for once, as the driver gets free or at E: a failed handoff is not retried every frame.
    const free = was < SWIM_OUT && this.sinking! >= SWIM_OUT;
    if (free || (input.use && was > 0)) {
      const model = this.body.children[0];
      if (model && hasVehicleDoors(model)) setVehicleDoor(model, this.driverSide, true);
      this.handoff = { ...this.getOut(), kind: 'swim', exact: true, fallback: 'walk' };
    }
  }

  /** One frame of going under. */
  private sinkStep(dt: number): void {
    dt = Math.max(0, Math.min(dt, 0.25));
    this.sinking! += dt;
    this.v *= Math.exp(-dt * SINK_DRAG);
    this.x += Math.cos(this.yaw) * this.v * dt;
    this.z -= Math.sin(this.yaw) * this.v * dt;
    const t = Math.min(1, this.sinking! / SINK_TIME);
    this.sunk = (this.top + SINK_BELOW) * t * t;
    // The engine is the heavy end: the nose goes first.
    const ease = 1 - Math.exp(-dt * 2);
    this.surfacePitch += (-SINK_PITCH - this.surfacePitch) * ease;
    this.surfaceRoll += (0 - this.surfaceRoll) * ease;
    this.pitch += (0 - this.pitch) * ease;
    this.roll += (0 - this.roll) * ease;
    this.throttle = false;
    this.dynamics.synchronize(0);
    // Air escaping from the cabin.
    this.washDebt += (40 * (1 - t) + 6) * dt;
    while (this.washDebt >= 1) {
      this.washDebt -= 1;
      const a = (Math.random() - 0.5) * 2 * this.halfLength, b = (Math.random() - 0.5) * 2 * this.halfWidth;
      const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
      this.spray.emit((this.x + fx * a - fz * b) * CELL_SIZE, WATER_Y, (this.z + fz * a + fx * b) * CELL_SIZE,
        (Math.random() - 0.5) * 0.1, 0.15 + Math.random() * 0.25, (Math.random() - 0.5) * 0.1,
        0.006 + Math.random() * 0.01, 0.3 + Math.random() * 0.3);
    }
    this.spray.update(dt, () => WATER_Y);
    this.updateChaseCamera(dt);
    this.pose();
    this.updateDriver(dt);
  }

  /**
   * The driver has swum off: what is left is the car going down, for whoever
   * now has the player to keep moving until it is under, and then dispose of.
   * Null if the car is not sinking.
   */
  abandon(): Wreck | null {
    if (this.sinking === null) return null;
    return {
      object: this.object,
      update: (dt) => {
        this.sinkStep(dt);
        return this.sinking! >= SINK_TIME + SINK_LINGER;
      },
      dispose: () => {
        this.object.removeFromParent();
        this.dispose();
      },
    };
  }

  /** Spray off the wheels while fording, and the droplets already in the air. */
  private wash(dt: number, world: ExploreWorld): void {
    const depth = this.airborne || this.ride ? 0 : this.depth(world);
    const speed = Math.min(1, Math.abs(this.v) / 1.5);
    // Heard: a splash driving in, by how fast; then the wheels sloshing on, quicker and louder with speed and depth.
    const deep = Math.min(1, depth / WADE_DEPTH);
    if (depth > 0 && !this.wading && speed > 0.05) world.onSplash?.(Math.min(0.75, 0.15 + 0.6 * speed));
    if (depth > 0 && speed > 0.03) {
      this.sloshDebt += (1.5 + 7 * speed) * dt;
      while (this.sloshDebt >= 1) {
        this.sloshDebt -= 1;
        world.onSplash?.((0.05 + 0.3 * speed + 0.1 * deep) * (0.75 + Math.random() * 0.5));
      }
    } else this.sloshDebt = 0;
    this.wading = depth > 0;
    if (depth > 0 && speed > 0.03) {
      this.washDebt += (30 + 220 * speed) * dt;
      const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
      const rx = -fz, rz = fx;
      const dir = Math.sign(this.v);
      while (this.washDebt >= 1) {
        this.washDebt -= 1;
        // From a wheel, thrown out to its side and up, the front ones harder.
        const a = Math.random() < 0.6 ? dir : -dir;
        const b = Math.random() < 0.5 ? -1 : 1;
        const axle = this.halfLength * WHEEL_BASE, track = this.halfWidth * WHEEL_TRACK;
        const x = (this.x + fx * axle * a + rx * track * b) * CELL_SIZE, z = (this.z + fz * axle * a + rz * track * b) * CELL_SIZE;
        const out = (0.15 + 0.5 * speed) * (0.6 + Math.random() * 0.8);
        const v = this.v * CELL_SIZE * 0.4;
        this.spray.emit(x, WATER_Y + 0.005, z,
          fx * v + rx * b * out, 0.2 + 0.6 * speed * Math.random(), fz * v + rz * b * out,
          0.007 + Math.random() * 0.01 + 0.01 * speed, 0.3 + Math.random() * 0.35);
      }
    } else this.washDebt = 0;
    this.spray.update(dt, () => WATER_Y);
  }

  /** Ran nose (or tail) first into a wall moving along (dx, dz). */
  private hitWall(world: ExploreWorld, dx: number, dz: number): void {
    const speed = Math.abs(this.v);
    if (speed < CRASH_MIN_SPEED) return;
    const model = this.body.children[0];
    const dent = model ? absorbBump(model, speed) : 0;
    if (model && dent > 0) {
      damageVehicle(model, this.x + dx * this.halfLength, this.z + dz * this.halfLength, -dx, -dz, dent, CELL_SIZE);
    }
    world.onCrash?.(Math.min(1, speed / CRASH_FULL_SPEED));
  }

  /** Height the wheels are at, or are flying at: a plinth this high up is one to land on, not a wall. */
  private footing(): number {
    return Math.max(this.floor, this.rideY - CAR_Y + ROAD_Y);
  }

  /**
   * Rest the car on the surface under its wheels: road, kerb, sidewalk, lot
   * slab, plinth or ramp, tilted to their heights. A wheel over a drop takes
   * no weight: the car keeps the line of the wheels still on the ground, so it
   * stays level on a ledge and holds a ramp's angle as its nose passes the lip.
   *
   * Vertically the ground can only push the car up, never hold it down. On
   * the ground it rises and falls with the slope at v·sin(slope); when the
   * ground drops away faster than gravity brings the car down (past a ramp's
   * lip, over a crest, off a ledge) it flies on as a projectile with the
   * velocity it had, so the jump follows from its speed and the slope it left:
   * v²·sin(2·slope)/g on the level. `snap` sets it down at once.
   */
  private settle(world: ExploreWorld, dt: number, snap = false): void {
    // The car never drives into a plinth too tall to climb, so one under its
    // centre is one it stands on (or flies over): boarded, restored or rolled up there.
    const under = world.groundY?.(this.x, this.z) ?? groundAt(this.x, this.z) + ROAD_Y;
    this.floor = Math.max(under, world.obstacles?.walkableTopAt(this.x, this.z, snap ? Infinity : this.footing() + CLIMB, true) ?? -Infinity);
    this.overWater = this.floor > under + 0.02 && world.surfaceAt?.(this.x, this.z) === 'water' ? this.floor : null;
    const from = snap ? this.floor : this.footing();
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const rx = -fz, rz = fx;
    const axle = this.halfLength * WHEEL_BASE, track = this.halfWidth * WHEEL_TRACK;
    const at = (a: number, b: number) => this.surfaceY(world, this.x + fx * axle * a + rx * track * b, this.z + fz * axle * a + rz * track * b, from);
    const centre = at(0, 0);
    // A wheel within a kerb's step of the centre is on the same surface.
    // A continuous slope can differ by more than that over the wheelbase, so
    // also accept a wheel whose midpoint rises (or falls) steadily with it.
    // A ledge or a drop jumps: the midpoint stays on one level, not halfway.
    const borne = (a: number, b: number, y: number) => {
      if (Math.abs(y - centre) <= CLIMB) return true;
      const mid = at(a * 0.5, b * 0.5);
      const expected = (centre + y) / 2;
      const slack = Math.max(CLIMB * 0.5, Math.abs(y - centre) * 0.35);
      return Math.abs(mid - expected) <= slack;
    };
    // A wheel over a ledge, up or down, bears nothing: it follows the line
    // from the opposite wheel through the centre, if that one is on the ground.
    const wheel = (a: number, b: number) => {
      const y = at(a, b);
      if (borne(a, b, y)) return y;
      const opposite = at(-a, -b);
      return borne(-a, -b, opposite) ? 2 * centre - opposite : centre;
    };
    const fl = wheel(1, -1), fr = wheel(1, 1), rl = wheel(-1, -1), rr = wheel(-1, 1);
    const front = Math.max(fl, fr), rear = Math.max(rl, rr);
    const pitch = THREE.MathUtils.clamp(Math.atan2(front - rear, 2 * axle * CELL_SIZE), -MAX_SURFACE_PITCH, MAX_SURFACE_PITCH);
    const roll = track > 0 ? THREE.MathUtils.clamp(Math.atan2(Math.max(fl, rl) - Math.max(fr, rr), 2 * track * CELL_SIZE), -MAX_SURFACE_ROLL, MAX_SURFACE_ROLL) : 0;
    // Height of each contact above the centre once tilted; lift until none digs in.
    const dp = Math.tan(pitch) * axle * CELL_SIZE, dr = Math.tan(roll) * track * CELL_SIZE;
    const target = CAR_Y - ROAD_Y + Math.max(fl - dp - dr, fr - dp + dr, rl + dp - dr, rr + dp + dr, centre);
    // Slope of that surface the way the car is travelling, which in a slide is not quite where it points.
    const slip = this.dynamics.slip;
    const slope = Math.atan(Math.tan(pitch) * Math.cos(slip) + Math.tan(roll) * Math.sin(slip));

    const rig = this.articulated();
    if (snap || dt <= 0) {
      if (snap) {
        this.rideY = target;
        this.surfacePitch = pitch;
        this.surfaceRoll = roll;
        this.climb = slope;
        this.vy = this.kerb = this.squat = this.squatVel = 0;
        this.airborne = false;
        if (rig) {
          updateTrailerPitch(rig, this.x, this.z, this.yaw, pitch, (gx, gz) => this.surfaceY(world, gx, gz, from), 0, true);
          syncArticulatedRig(rig);
          const tp = trailerWorldPose(this.x, this.z, this.yaw, rig);
          alignTrailerToRoad(rig.pivot, this.yaw, rig.deltaYaw, tp.centerX, tp.centerZ, (gx, gz) => this.surfaceY(world, gx, gz, from), Math.max(0.05, this.halfLength * WHEEL_BASE));
        }
      }
      return;
    }
    const y = this.rideY;
    // Where gravity alone would take it this frame.
    const free = y + this.vy * dt - 0.5 * GRAVITY * dt * dt;
    if (free > target) {
      this.rideY = free;
      this.vy -= GRAVITY * dt;
      if (free - target > DROOP) this.airborne = true;
    } else {
      if (this.airborne) this.land(world, slope);
      const vy = this.v * Math.sin(slope);
      // A kerb or tread lifts the wheels at once; the body follows smoothly.
      // Climbing a continuous slope raises the target by about v·sin(slope)·dt,
      // which is not a kerb: only a rise beyond that predicted climb (and beyond
      // a small share of a step) drops the body behind the wheels.
      if (!this.airborne) {
        const rose = target - y;
        const climbed = Math.max(0, vy * dt);
        const kerbRise = rose - climbed;
        if (kerbRise > CLIMB * 0.35) this.kerb = Math.max(-CLIMB, this.kerb - kerbRise);
      }
      this.rideY = target;
      this.vy = vy;
      this.climb = slope;
      this.airborne = false;
    }
    this.kerb *= Math.exp(-dt * 20);
    [this.squat, this.squatVel] = spring(this.squat, this.squatVel, 0, SQUAT_RATE, dt);
    if (this.squat < -MAX_SQUAT) { this.squat = -MAX_SQUAT; this.squatVel = Math.max(0, this.squatVel); }
    if (this.airborne) {
      // The nose follows the flight path: barely at speed, tipping over the edge when slow.
      const flight = Math.atan(this.vy / Math.max(Math.abs(this.v * Math.cos(this.climb)), 0.3)) * (this.v < 0 ? -1 : 1);
      const air = THREE.MathUtils.clamp(flight, -MAX_AIR_PITCH, MAX_AIR_PITCH);
      this.surfacePitch += (air - this.surfacePitch) * (1 - Math.exp(-dt * 4));
      this.surfaceRoll += (0 - this.surfaceRoll) * (1 - Math.exp(-dt * 3));
    } else {
      const ease = 1 - Math.exp(-dt * 10);
      this.surfacePitch += (pitch - this.surfacePitch) * ease;
      this.surfaceRoll += (roll - this.surfaceRoll) * ease;
    }
    if (rig) {
      updateTrailerPitch(rig, this.x, this.z, this.yaw, this.surfacePitch, (gx, gz) => this.surfaceY(world, gx, gz, from), dt, false);
      syncArticulatedRig(rig);
      const tp = trailerWorldPose(this.x, this.z, this.yaw, rig);
      alignTrailerToRoad(rig.pivot, this.yaw, rig.deltaYaw, tp.centerX, tp.centerZ, (gx, gz) => this.surfaceY(world, gx, gz, from), Math.max(0.05, this.halfLength * WHEEL_BASE));
    }
  }

  /**
   * Touch down on a surface sloping at `slope` along the way the car travels.
   * The part of its velocity along the surface carries on as speed: all of it
   * on a down-slope matching the fall, less on the flat. The part into the
   * surface is the impact, taken by the springs, and by the bodywork if hard.
   */
  private land(world: ExploreWorld, slope: number): void {
    const over = this.v * Math.cos(this.climb);
    const impact = Math.max(0, over * Math.sin(slope) - this.vy * Math.cos(slope));
    this.v = over * Math.cos(slope) + this.vy * Math.sin(slope);
    this.dynamics.synchronize(this.v);
    this.squatVel -= impact * LANDING_SQUAT;
    if (impact < (this.isBicycle ? 0.85 : HARD_LANDING)) return;
    world.onCrash?.(Math.min(1, impact / CRASH_FULL_SPEED));
    const model = this.body.children[0];
    const dent = model ? absorbBump(model, impact) : 0;
    if (model && dent > 0) {
      // Nose first when it came down steeply, else tail first.
      const end = this.surfacePitch <= 0 ? 1 : -1;
      const dx = Math.cos(this.yaw) * end, dz = -Math.sin(this.yaw) * end;
      damageVehicle(model, this.x + dx * this.halfLength, this.z + dz * this.halfLength, -dx, -dz, dent, CELL_SIZE);
      this.dynamics.damage = vehicleDamage(model);
    }
  }

  /**
   * One substep riding a stunt track: the pedals as on a road, steering
   * across the deck. Returns the distance the wheels rolled.
   */
  private rideTrack(world: ExploreWorld, h: number, input: ExploreInput): number {
    const ride = this.ride!;
    const steer = Number(input.right) - Number(input.left);
    // Tracks let every car reach its full top speed.
    const v = this.dynamics.step(h, this.v, { ...input, left: false, right: false }, true, 2);
    const next = ride.step(h, v, steer, this.halfWidth);
    if (next === null) {
      this.leaveTrack(world);
      return v * h;
    }
    this.v = next;
    const at = ride.contact(scratchA);
    this.x = at.x;
    this.z = at.z;
    this.rideY = at.y + CAR_Y - ROAD_Y;
    this.yaw = ride.aim();
    this.dynamics.yawRate = 0;
    return next * h;
  }

  /** Off the end of a track, or fallen from it: carry on as a projectile with the velocity it had. */
  private leaveTrack(world: ExploreWorld): void {
    const ride = this.ride!;
    this.ride = null;
    this.leftPiece = ride.piece;
    this.leftFor = REBOARD_DELAY;
    this.trackPose.copy(this.object.quaternion);
    this.trackBlend = 1;
    const vel = ride.leaving;
    // Point the way the nose points over the ground, or keep the track's line when it points straight up or down.
    const f = ride.forward(scratchB);
    const flat = Math.hypot(f.x, f.z);
    this.yaw = flat > 0.3 ? Math.atan2(-f.z, f.x) : ride.aim();
    this.v = vel.x * Math.cos(this.yaw) - vel.z * Math.sin(this.yaw);
    this.vy = vel.y;
    this.climb = 0;
    this.dynamics.slip = 0;
    this.dynamics.synchronize(this.v);
    const at = ride.contact(scratchA);
    this.x = at.x;
    this.z = at.z;
    this.rideY = at.y + CAR_Y - ROAD_Y;
    this.surfacePitch = THREE.MathUtils.clamp(Math.atan2(vel.y, Math.max(Math.abs(this.v), 0.3)) * Math.sign(this.v || 1), -MAX_AIR_PITCH, MAX_AIR_PITCH);
    this.surfaceRoll = 0;
    // Clear of the ground already: flying.
    const ground = world.groundY?.(this.x, this.z) ?? groundAt(this.x, this.z) + ROAD_Y;
    this.airborne = at.y - ground > DROOP;
  }

  /**
   * Drive or drop onto a stunt track under the car: rolling onto a deck at
   * road level heading along it, or coming down onto one from the air
   * (`was` is the wheels' height before this frame's fall).
   */
  private boardTrack(world: ExploreWorld, was: number): void {
    const stunts = world.obstacles?.stunts;
    if (!stunts) return;
    const falling = this.airborne || this.vy < 0;
    const feet = this.rideY - (CAR_Y - ROAD_Y);
    const usable = (p: TrackPiece | null): p is TrackPiece => !!p && !(p === this.leftPiece && this.leftFor > 0);
    let piece = stunts.at(this.x, this.z);
    let spot = usable(piece) ? deckSpotAt(piece, this.x, this.z, feet, falling ? Infinity : CLIMB) : null;
    if (!spot && !falling) {
      // Nose over the foot of a track: get on now, before the deck rises under it.
      const ahead = stunts.at(this.x + Math.cos(this.yaw) * this.halfLength, this.z - Math.sin(this.yaw) * this.halfLength);
      const entry = usable(ahead) ? entryApronSpot(ahead, this.x, this.z) : null;
      if (entry && Math.abs(entry.y - feet) <= CLIMB) { piece = ahead; spot = entry; }
    }
    if (!spot || !piece) return;
    // From the air: only once it has come down through the deck this frame.
    if (falling && !(spot.y <= was + 1e-3 && spot.y >= feet - CLIMB)) return;
    const heading = this.yaw + this.dynamics.slip;
    const over = this.v * Math.cos(this.climb);
    const vel = scratchA.set(Math.cos(heading) * over, falling ? this.vy : this.v * Math.sin(this.climb), -Math.sin(heading) * over);
    const t = spot.frame.t;
    const along = Math.cos(this.yaw) * t.x - Math.sin(this.yaw) * t.z;
    const flatT = Math.hypot(t.x, t.z);
    if (!falling && Math.abs(along) < BOARD_ALIGN * flatT) return;
    const sign: 1 | -1 = along >= 0 ? 1 : -1;
    const impact = Math.max(0, -vel.dot(spot.frame.n));
    this.ride = new StuntRide(piece, spot.s, spot.offset, sign);
    this.v = vel.dot(t) * sign;
    this.dynamics.synchronize(this.v);
    this.airborne = false;
    this.vy = this.kerb = 0;
    this.climb = 0;
    this.surfacePitch = this.surfaceRoll = 0;
    this.trackBlend = 0;
    this.rideY = spot.y + CAR_Y - ROAD_Y;
    this.yaw = this.ride.aim();
    if (falling) this.touchDown(world, impact);
  }

  /** The springs take a landing; a hard one dents the car. */
  private touchDown(world: ExploreWorld, impact: number): void {
    this.squatVel -= impact * LANDING_SQUAT;
    if (impact < HARD_LANDING) return;
    world.onCrash?.(Math.min(1, impact / CRASH_FULL_SPEED));
    const model = this.body.children[0];
    const dent = model ? absorbBump(model, impact) : 0;
    if (model && dent > 0) {
      const dx = Math.cos(this.yaw), dz = -Math.sin(this.yaw);
      damageVehicle(model, this.x + dx * this.halfLength, this.z + dz * this.halfLength, -dx, -dz, dent, CELL_SIZE);
      this.dynamics.damage = vehicleDamage(model);
    }
  }

  private pose(): void {
    const ride = this.ride;
    if (ride) {
      // Square to the deck however it turns: nose along it, roof off it.
      const at = ride.contact(scratchA);
      const n = ride.frame.n, f = ride.forward(scratchB);
      this.object.position.set(at.x * CELL_SIZE + n.x * TRACK_RIDE, at.y + n.y * TRACK_RIDE, at.z * CELL_SIZE + n.z * TRACK_RIDE);
      this.object.quaternion.setFromRotationMatrix(scratchM.makeBasis(f, n, scratchC.crossVectors(f, n).normalize()));
      this.body.rotation.set(0, 0, this.pitch);
    } else {
      this.object.position.set(this.x * CELL_SIZE, this.rideY + this.kerb - this.sunk, this.z * CELL_SIZE);
      // Tilt with the surface under the wheels; the body's own pitch and roll from driving sit on top.
      this.object.rotation.set(0, this.yaw, this.surfacePitch);
      this.body.rotation.set(this.roll + this.surfaceRoll, 0, this.pitch);
      // Just off a track: swing round from how it held the car.
      if (this.trackBlend > 0) this.object.quaternion.slerpQuaternions(this.object.quaternion.clone(), this.trackPose, this.trackBlend * this.trackBlend);
    }
    this.driverRoot.rotation.copy(this.body.rotation);
    const activePivot = this.lastBikeTrick ?? this.lastMotoStep;
    const px = !ride && activePivot ? activePivot.pivotOffsetX : 0;
    const py = !ride && activePivot ? activePivot.pivotOffsetY : 0;
    this.body.position.set(px, this.squat + py + (isDraftDynamics(this.dynamics) ? this.draftBounce : 0), 0);
    this.driverRoot.position.copy(this.body.position);
  }

  private holdStill(dt: number): void {
    if (this.motorcycle) {
      this.roll = THREE.MathUtils.damp(this.roll, 0, 10, Math.max(0, dt));
      this.pitch = THREE.MathUtils.damp(this.pitch, 0, 10, Math.max(0, dt));
      this.pose();
    }
    this.v = 0;
    this.dynamics.synchronize(0);
    this.throttle = false;
    if (this.target) this.owner!.syncControlled(this.target, { x: this.x, z: this.z, yaw: this.yaw, v: 0 });
  }

  private createDriver(): void {
    if (!this.supportsDriver || this.driver) return;
    this.driver = new PlayerFigure(true);
    this.driverRoot.add(this.driver.group);
    // Only the occupied instance needs clear windows; ambient cars keep their shared material.
    this.body.children[0].traverse(node => {
      if (!(node instanceof THREE.Mesh) || Array.isArray(node.material) || node.material.name !== vehicleCabin(this.body.children[0])?.glass) return;
      const original = node.material, occupied = original.clone();
      occupied.transparent = true; occupied.opacity = .22; occupied.depthWrite = false;
      this.glass.push({ mesh: node, original, occupied });
      node.material = occupied;
    });
    this.updateDriver(0);
  }

  private updateDriver(dt: number): void {
    const driver = this.driver;
    if (!driver) return;
    if (this.motorcycle) {
      const mesh = this.body.children[0];
      // Traffic's previous rider gets off on the opposite side before we mount.
      if (this.entering || this.exiting !== null) mesh.userData.updateVehicleMotion?.(0, 0, Math.max(0, dt));
      const bikeSeat = (mesh.userData.bikeSeat as readonly [number, number] | undefined) ?? [-.033, .096];
      const seat = new THREE.Vector3(bikeSeat[0], bikeSeat[1] - driver.hipHeight, 0);
      const entry = this.entering;
      if (entry) {
        entry.elapsed = Math.min(BIKE_ENTRY_DURATION, entry.elapsed + Math.max(0, dt));
        sampleBikeEntry(entry.elapsed / BIKE_ENTRY_DURATION, entry.start, seat, this.driverSide, entry.yaw, this.entryFrame);
      } else if (this.exiting !== null) {
        sampleBikeEntry(1 - this.exiting / BIKE_ENTRY_DURATION, this.exitStart, seat, this.driverSide, 0, this.entryFrame);
      } else {
        this.entryFrame.position.copy(seat);
        if (this.lastBikeTrick) {
          this.entryFrame.position.x += this.lastBikeTrick.hipOffsetX;
          this.entryFrame.position.y += this.lastBikeTrick.hipOffsetY;
        } else if (this.lastMotoStep) {
          this.entryFrame.position.x += this.lastMotoStep.hipOffsetX;
          this.entryFrame.position.y += this.lastMotoStep.hipOffsetY;
          this.entryFrame.position.z += this.lastMotoStep.hipOffsetZ;
        }
        this.entryFrame.yaw = 0;
        this.entryFrame.seated = 1; this.entryFrame.swing = 0;
      }
      const stepped = Math.hypot(this.entryFrame.position.x - driver.group.position.x, this.entryFrame.position.z - driver.group.position.z);
      driver.group.position.copy(this.entryFrame.position);
      driver.group.rotation.y = this.entryFrame.yaw;
      if ((entry || this.exiting !== null) && this.entryFrame.seated === 0) {
        // Up to the bike, or away from it, on their own two feet.
        if (dt > 0) driver.walk(dt, stepped, null, Math.sin((this.bikeSteps += stepped * 26)) * .4);
        return;
      }
      // A bicycle's pedals and bars, or motorcycle's pegs and clip-ons, in the rider's frame.
      const rig = (mesh.userData.bikeRig as (() => BikeRig | null) | undefined)?.();
      const activePose = this.lastBikeTrick?.pose ?? this.lastMotoStep?.pose;
      driver.bikePose(this.entryFrame.seated, this.entryFrame.swing, this.driverSide, this.dynamics.steer,
        rig ? riderRig(rig, this.entryFrame.position, this.entryFrame.yaw) : undefined,
        !entry && this.exiting === null ? activePose : undefined,
        entry || this.exiting !== null ? bikePlant(this.entryFrame) : undefined);
      if (entry && entry.elapsed >= BIKE_ENTRY_DURATION) this.entering = null;
      return;
    }
    const scale = (this.body.children[0]?.scale.x ?? CAR_SCALE) / CAR_SCALE;
    const cabin = vehicleCabin(this.body.children[0]);
    if (!cabin) return;
    const seat = new THREE.Vector3(cabin.seat[0] * scale, cabin.seat[1] * scale - driver.hipHeight, this.driverSide * cabin.seat[2] * scale);
    const entry = this.entering;
    if (entry?.phase === 'pullout') {
      entry.elapsed = Math.min(CAR_PULLOUT_DURATION, entry.elapsed + Math.max(0, dt));
      sampleDriverPullOut(entry.elapsed, entry.start, seat, this.driverSide, entry.yaw, scale, this.pullFrame, cabin.doorway);
      const moved = driver.group.position.distanceTo(this.pullFrame.playerPos);
      driver.group.position.copy(this.pullFrame.playerPos);
      driver.group.rotation.y = this.pullFrame.playerYaw;
      driver.walk(dt, dt > 0 ? moved : 0, null, Math.sin(entry.elapsed * 18) * Math.min(1, moved / Math.max(dt * .12, 1e-6)) * .3);
      if (this.pullFrame.playerGrab > 0 || this.pullFrame.playerLean > 0) {
        this.driverRoot.updateWorldMatrix(true, false);
        const worldGrab = this.driverRoot.localToWorld(this.pullFrame.grabTarget.clone());
        driver.pullDriver(worldGrab, this.pullFrame.playerGrab, this.pullFrame.playerLean, this.driverSide);
      }
      if (this.ejectedDriver) {
        const prev = this.ejectedDriver.group.position.clone();
        this.ejectedDriver.group.position.copy(this.pullFrame.driverPos);
        this.ejectedDriver.group.rotation.y = this.pullFrame.driverYaw;
        if (this.pullFrame.driverSeated > .01) {
          this.ejectedDriver.carPose(this.pullFrame.driverSeated, this.pullFrame.driverDuck, 0, cabin.recline,
            { yaw: this.pullFrame.driverYaw, legs: this.pullFrame.driverLegs, side: this.driverSide });
        } else {
          const dMoved = prev.distanceTo(this.pullFrame.driverPos);
          this.ejectedDriver.walk(dt, dt > 0 ? dMoved : 0, null, Math.sin(entry.elapsed * 20) * .35);
        }
        if (this.pullFrame.driverReact > 0 || this.pullFrame.driverStumble > 0) {
          this.ejectedDriver.reactPose(this.pullFrame.driverReact, this.pullFrame.driverStumble, this.driverSide);
        }
      }
      if (entry.elapsed >= CAR_PULLOUT_DURATION) {
        // Hand off ejected driver to world-space fleeing so driving away never drags them along.
        if (this.ejectedDriver) {
          this.driverRoot.updateWorldMatrix(true, false);
          const worldPos = this.driverRoot.localToWorld(this.pullFrame.driverPos.clone());
          const worldYaw = this.yaw + this.pullFrame.driverYaw;
          const worldDir = new THREE.Vector3(Math.cos(worldYaw), 0, -Math.sin(worldYaw)).normalize();
          const detached = !!this.object.parent;
          if (detached) {
            this.object.parent!.add(this.ejectedDriver.group);
            this.ejectedDriver.group.position.copy(worldPos);
            this.ejectedDriver.group.rotation.y = worldYaw;
          }
          this.ejectedFlee = {
            elapsed: CAR_PULLOUT_DURATION,
            start: entry.pullStart ?? entry.start.clone(),
            seat: seat.clone(),
            side: this.driverSide,
            yaw: entry.pullYaw ?? entry.yaw,
            scale,
            doorway: cabin.doorway,
            detached,
            worldPos,
            worldDir,
            worldYaw,
          };
        }
        this.entering = { phase: 'board', elapsed: 0, start: this.pullFrame.playerPos.clone(), yaw: this.pullFrame.playerYaw };
      }
      return;
    }
    if (entry?.phase === 'closeDoor') {
      entry.elapsed = Math.min(CAR_DOOR_CLOSE_DURATION, entry.elapsed + Math.max(0, dt));
      sampleDoorClose(entry.elapsed / CAR_DOOR_CLOSE_DURATION, this.closeFrame);
      const mesh = this.body.children[0];
      poseVehicleDoor(mesh, this.driverSide, this.closeFrame.doorOpenness);
      driver.group.position.copy(seat);
      driver.group.rotation.y = 0;
      driver.carPose(1, 0, this.dynamics.steer, cabin.recline);
      if (this.closeFrame.reachWeight > 0) {
        const handle = vehicleDoorHandle(mesh, this.driverSide);
        driver.reachForDoor(handle, this.closeFrame.reachWeight, this.driverSide === 1 ? 'R' : 'L', true);
      }
      if (entry.elapsed >= CAR_DOOR_CLOSE_DURATION) {
        setVehicleDoor(mesh, this.driverSide, false);
        this.entering = null;
      }
      return;
    }
    if (entry) {
      entry.elapsed = Math.min(CAR_ENTRY_DURATION, entry.elapsed + Math.max(0, dt));
      sampleCarEntry(entry.elapsed / CAR_ENTRY_DURATION, entry.start, seat, this.driverSide, entry.yaw, scale, this.entryFrame, cabin.stand);
    } else if (this.exiting !== null) {
      const t = Math.max(0, this.exiting - CAR_DOOR_WAIT) / CAR_ENTRY_DURATION;
      sampleCarEntry(1 - t, this.exitStart, seat, this.driverSide, 0, scale, this.entryFrame, cabin.stand);
    } else {
      this.entryFrame.position.copy(seat); this.entryFrame.yaw = 0;
      this.entryFrame.seated = 1; this.entryFrame.duck = 0; this.entryFrame.legs = 1; this.entryFrame.step = undefined;
    }
    driver.group.position.copy(this.entryFrame.position);
    driver.group.rotation.y = this.entryFrame.yaw;
    driver.carPose(this.entryFrame.seated, this.entryFrame.duck, this.dynamics.steer, cabin.recline,
      { yaw: this.entryFrame.yaw, legs: this.entryFrame.legs ?? 1, side: this.driverSide, step: this.entryFrame.step });
    if (entry && entry.elapsed >= CAR_ENTRY_DURATION) {
      const mesh = this.body.children[0];
      if (hasVehicleDoors(mesh)) {
        this.entering = { phase: 'closeDoor', elapsed: 0, start: seat.clone(), yaw: 0 };
      } else {
        this.entering = null;
      }
    }
  }

  private updateEjectedDriver(dt: number): void {
    const flee = this.ejectedFlee;
    const npc = this.ejectedDriver;
    if (!flee || !npc) return;
    const step = Math.max(0, dt);
    flee.elapsed += step;
    if (flee.elapsed >= CAR_DRIVER_FLEE_DURATION) {
      this.disposeEjectedDriver();
      return;
    }
    const speed = .22;
    if (flee.detached) {
      flee.worldPos.addScaledVector(flee.worldDir, speed * step);
      npc.group.position.copy(flee.worldPos);
      npc.group.rotation.y = flee.worldYaw;
      npc.walk(step, speed * step, null, Math.sin(flee.elapsed * 22) * .4);
    } else {
      sampleDriverPullOut(flee.elapsed, flee.start, flee.seat, flee.side, flee.yaw, flee.scale, this.pullFrame, flee.doorway);
      const moved = npc.group.position.distanceTo(this.pullFrame.driverPos);
      npc.group.position.copy(this.pullFrame.driverPos);
      npc.group.rotation.y = this.pullFrame.driverYaw;
      npc.walk(step, moved, null, Math.sin(flee.elapsed * 22) * .4);
    }
  }

  private disposeEjectedDriver(): void {
    this.ejectedDriver?.dispose();
    this.ejectedDriver = null;
    this.ejectedFlee = null;
  }

  setView(view: number): void {
    this.driverRoot.visible = view !== 1;
  }

  gauge(): [string, string] {
    return [String(Math.round(Math.abs(this.v) * DRIVING_METRES_PER_CELL * 3.6)), 'km/h'];
  }

  gearLabel(): string {
    if (isPedalled(this.body.children[0])) {
      if (this.v < -0.01) return 'R';
      const pct = Math.round(this.bikeTricks.boostEnergy * 100);
      const trick = this.bikeTricks.label();
      if (trick === 'BOOST') return `BOOST ${pct}%`;
      if (trick) return trick;
      if (pct < 99) return `gear ${this.dynamics.gear} · boost ${pct}%`;
      return `gear ${this.dynamics.gear}`;
    }
    if (isDraftDynamics(this.dynamics)) {
      const d = this.dynamics;
      const animal = d.draft.drawnBy === 'ox' ? 'oxen' : d.draft.drawnBy === 'camel' ? 'camel' : 'horses';
      const gait = gaitLabel(d.gait);
      if (d.draft.gallop > d.draft.canter + 0.5) return `${animal} · ${gait} · stamina ${Math.round(d.stamina * 100)}%`;
      return `${animal} · ${gait}`;
    }
    const gear = this.v < -0.01 ? 'R' : `${this.dynamics.gear} · ${this.dynamics.rpm} rpm`;
    const fuel = `fuel ${Math.round(vehicleFuel(this.body.children[0]) * 100)}%`;
    if (this.isSportbike) {
      const status = this.motoHandling.label();
      if (status) return `${status} · ${gear} · ${fuel}`;
    }
    return `${gear} · ${fuel}`;
  }

  private chaseBack(): number {
    // Pull back a touch at speed; give articulated rigs room to frame the bending trailer behind the cab.
    const rig = this.articulated();
    const extra = rig ? rig.trailerWheelbase * 1.15 : 0;
    if (this.isSportbike) {
      const tuckPull = (this.lastMotoStep?.pose.tuck ?? 0) * 0.14;
      const accelShift = THREE.MathUtils.clamp(this.lastAccel * 0.045, -0.07, 0.09);
      return 0.88 + this.halfLength + Math.abs(this.v) * 0.17 + tuckPull + accelShift;
    }
    return 0.95 + this.halfLength + extra + Math.abs(this.v) * 0.16;
  }

  private chaseHeight(): number {
    return Math.max(.4, this.top * (this.articulated() ? 1.7 : 1.5));
  }

  /** Lowest the chase camera may sit at (x, z): clear of the terrain under it. */
  private chaseFloor(camX: number, camZ: number, ground: number): number {
    return Math.max(0, groundAt(camX, camZ) + 0.5 * CELL_SIZE - (ground + this.chaseHeight() * CELL_SIZE));
  }

  private resetChaseCamera(): void {
    this.camYaw = this.yaw;
    this.camBack = this.chaseBack();
    this.camGround = this.rideY - CAR_Y;
    this.camFloor = this.chaseFloor(this.x - Math.cos(this.yaw) * this.camBack, this.z + Math.sin(this.yaw) * this.camBack, this.camGround);
    this.camYawVel = this.camBackVel = this.camGroundVel = this.camFloorVel = this.camPeek = 0;
    this.camStraight = this.camFollow = 0;
  }

  /** Turns the view behind a motorbike: still while it turns, then round behind it once it runs straight. */
  private followBike(heading: number, omega: number, dt: number): void {
    const speed = Math.abs(this.v);
    const turning = Math.abs(this.dynamics.yawRate) > BIKE_CAM_TURNING;
    this.camStraight = turning ? 0 : this.camStraight + speed * dt;
    const follows = speed > .05 && this.camStraight >= BIKE_CAM_STRAIGHT;
    this.camFollow = follows ? Math.min(1, this.camFollow + dt / BIKE_CAM_RAMP) : 0;

    const off = angleDelta(this.camYaw, heading);
    if (follows) {
      const rate = BIKE_CAM_RATE * THREE.MathUtils.smoothstep(this.camFollow, 0, 1);
      [this.camYaw, this.camYawVel] = spring(this.camYaw, this.camYawVel, this.camYaw + off, rate, dt);
      return;
    }
    // Held, with any swing left over dying away, or drawn along at the limit of a long turn.
    const limit = THREE.MathUtils.lerp(BIKE_CAM_HOLD, BIKE_CAM_HOLD_FAST, THREE.MathUtils.smoothstep(speed, 1, BIKE_CAM_FAST));
    const excess = off - THREE.MathUtils.clamp(off, -limit, limit);
    [this.camYaw, this.camYawVel] = spring(this.camYaw, this.camYawVel, this.camYaw + excess, omega, dt);
  }

  private updateChaseCamera(dt: number): void {
    if (dt <= 0) return;
    // Follow the direction of travel rather than the nose, so a slide is
    // watched from the outside instead of swinging the whole view round.
    const heading = this.yaw + (this.v > 0.3 ? CAM_SLIP_FOLLOW * this.dynamics.slip : 0);
    const omega = CAM_YAW_RATE + CAM_YAW_PER_SPEED * Math.min(Math.abs(this.v), 4);
    const holds = this.isSportbike && !this.ride;
    if (holds) this.followBike(heading, omega, dt);
    else [this.camYaw, this.camYawVel] = spring(this.camYaw, this.camYawVel, this.camYaw + angleDelta(this.camYaw, heading), omega, dt);
    // Distance eases with speed, so hard braking or a crash doesn't yank the view in.
    [this.camBack, this.camBackVel] = spring(this.camBack, this.camBackVel, this.chaseBack(), CAM_DISTANCE_RATE, dt);
    // Curbs, kerb ramps and the ground behind the car lift the view gently.
    // Measured from the car itself (on a plinth, a deck or in the air), not the terrain below it.
    const ground = this.rideY - CAR_Y;
    [this.camGround, this.camGroundVel] = spring(this.camGround, this.camGroundVel, ground, CAM_HEIGHT_RATE, dt);
    const fx = Math.cos(this.camYaw), fz = -Math.sin(this.camYaw);
    const floor = this.chaseFloor(this.x - fx * this.camBack, this.z - fz * this.camBack, this.camGround);
    [this.camFloor, this.camFloorVel] = spring(this.camFloor, this.camFloorVel, floor, CAM_HEIGHT_RATE, dt);
    // Glance into the corner, more as the car turns harder.
    const peek = this.v > 0 && !holds ? THREE.MathUtils.clamp(this.dynamics.yawRate * CAM_PEEK, -0.2, 0.2) : 0;
    this.camPeek += (peek - this.camPeek) * (1 - Math.exp(-dt * 4));
  }

  shot(view: number, out: CameraShot): void {
    const weapon = this.armament;
    if (weapon?.aiming) { weapon.sight(out); return; }
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    if (view === 1 && this.ride) {
      // From the bonnet, round the loop with the car.
      const f = this.ride.forward(scratchB), n = this.ride.frame.n, p = this.object.position;
      out.position.copy(p).addScaledVector(f, this.halfLength * .35 * CELL_SIZE).addScaledVector(n, this.top * .85 * CELL_SIZE);
      out.look.copy(p).addScaledVector(f, 3 * CELL_SIZE).addScaledVector(n, this.top * .75 * CELL_SIZE);
      out.rigid = true;
      return;
    }
    if (view === 1) {
      const hx = Math.cos(this.yaw), hz = -Math.sin(this.yaw);
      out.position.set(cx + hx * this.halfLength * .35, this.rideY + this.kerb + this.top * .85, cz + hz * this.halfLength * .35);
      out.look.set(cx + hx * 3, this.rideY + this.kerb + this.top * .75, cz + hz * 3);
      out.rigid = true;
      return;
    }
    const fx = Math.cos(this.camYaw), fz = -Math.sin(this.camYaw);
    const [back, height, ahead] = view === 0 ? [this.camBack, this.chaseHeight(), 1.2] : [3.2, 3.2, 0.6];
    const ground = this.camGround;
    const camX = cx - fx * back * CELL_SIZE, camZ = cz - fz * back * CELL_SIZE;
    // The camera trails the car, so on a slope the terrain behind can rise above it:
    // it is kept clear of the ground under its own position, not just under the car.
    out.position.set(camX, ground + height * CELL_SIZE + this.camFloor, camZ);
    const lookYaw = this.camYaw + this.camPeek;
    out.look.set(cx + Math.cos(lookYaw) * ahead * CELL_SIZE, ground + Math.max(.12, this.top * .5), cz - Math.sin(lookYaw) * ahead * CELL_SIZE);
    out.rigid = false;
    out.follow = CAM_FOLLOW;
  }

  dispose(): void {
    this.weaponController?.dispose();
    this.weaponController = null;
    this.disposed = true;
    this.spray.dispose();
    this.driver?.dispose();
    this.driver = null;
    this.disposeEjectedDriver();
    for (const { mesh, original, occupied } of this.glass) {
      const model = this.body.children[0];
      if (model) restoreVehicleMaterial(model, occupied, original);
      // A crash can have copied the occupied glass again. Leave the dented
      // geometry with the car, but restore its normal window appearance.
      if (mesh.material instanceof THREE.Material && mesh.material !== original) {
        mesh.material.transparent = original.transparent;
        mesh.material.opacity = original.opacity;
        mesh.material.depthWrite = original.depthWrite;
        mesh.material.needsUpdate = true;
      }
      occupied.dispose();
    }
    this.glass = [];
    if (this.motorcycle) this.body.children[0].userData.playerControlled = false;
    if (this.target) {
      this.owner?.parkControlled(this.target, { x: this.x, z: this.z, yaw: this.yaw, v: 0 });
    } else for (const model of this.body.children) disposeCarMesh(model as THREE.Group);
    // A bike from the street stays standing where it was got off.
    if (this.streetBike && this.sinking === null) this.streetBike.bikes.leave(this.x, this.z, this.yaw, this.streetBike.paint, this.object.position.y);
    this.streetBike = null;
    this.body.clear();
  }
}
