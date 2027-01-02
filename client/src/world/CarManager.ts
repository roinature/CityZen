import { rejoinPath } from './traffic/rejoinPath.js';
import { roadFacingFit, roadFitPoint } from './RoadAlignment.js';
import { projectOnFreeform } from './FreeformNetwork.js';
import { freeformTransportKey } from '@cityzen/shared';
import { hasExtraModel } from './ExtraModels.js';
import { TRIPO_ROAD_VEHICLES, createTripoVehicle, loadTripoVehicle, type TripoVehicleId } from './TripoVehicles.js';
import { disposeVehicleDoors, vehicleDoorsInUse } from './VehicleDoors.js';
import type { Obstacles } from './explore/ObstacleMap.js';
import * as THREE from 'three';
import { CAR_SCALE } from './CarScale.js';
import type { TrainCarHull } from './TrainManager.js';
import { advanceVehicleWheels } from './VehicleWheels.js';
import type { EmergencyCrewControl } from './people/EmergencyCrewControl.js';
import { disposeEmergencyVehicleDoors } from './people/EmergencyVehicleDoors.js';
import { createPickupTruck, loadPickupTruck } from './PickupTruck.js';
import { createCheetah, loadCheetah } from './Cheetah.js';
import { createContainerTruck, warehouseExchange } from './ContainerTruck.js';
import { disposeFreightLoad } from './FreightContainers.js';
import type { FreightPortOperations, FreightTruckJob } from './FreightPortOperations.js';
import { freightWarehouse, portTruckStop, warehouseTruckStops, type FreightStop } from './FreightRoadStops.js';
import { createDafTruck, loadDafTruck } from './DafTruck.js';
import { articulatedRigOf, resetArticulatedRig, stepArticulatedTrailer, syncArticulatedRig, trailerWorldPose, updateTrailerPitch } from './ArticulatedTrailer.js';
import { createTractor, loadTractor } from './Tractor.js';
import { farmTractorSpot } from './FarmYard.js';
import { createMiniCountryman, loadMiniCountryman } from './MiniCountryman.js';
import { createCivic, loadCivic } from './Civic.js';
import { createFiesta, loadFiesta } from './Fiesta.js';
import { createKansaiSpirit, loadKansaiSpirit } from './KansaiSpirit.js';
import { createTripoBike, isTripoBike, loadTripoBike, isMotorcycleModel, createKawasakiNinja, createLonghaul, createRidgeback, loadKawasakiNinja, loadLonghaul, loadRidgeback } from './KawasakiNinja.js';
import {
  BuildingType,
  type CityState,
  type PlacedBuilding,
  isUnderConstruction,
  crewClaimCheck,
  CELL_SIZE,
  SERVICE_BUILDING_FLEETS,
  getEffectiveFleetSize, operatingCity,
  eraConstructionLook,
  getEffectiveSize,
  isRailTrack,
  isRoad,
  isRoadDrivable,
} from '@cityzen/shared';
import { getTransitTrafficFactor, draftProfile, type BusLine, type DraftProfile } from '@cityzen/shared';
import {
  DX,
  DZ,
  RoadNetwork,
  TURN_SPEED,
  BASE_SPEED,
  isXAxis,
  movementsConflict,
  positionAt,
  type Junction,
  type Movement,
  type Path,
  type EdgeGate,
  type PathEvent,
  type Tile,
} from './traffic/RoadNetwork.js';
import { TrafficLights, signalFor, walkSignal } from './traffic/TrafficLights.js';
import {
  EMERGENCY_SERVICE_KIND,
  SERVICE_FLEETS,
  SERVICE_PROFILES,
  createServiceVehicleMesh,
  createConstructionVehicleMesh,
  setBusLineSign,
  type ServiceKind,
} from './ServiceVehicles.js';
import { computeDepotDriveway, findDepotDriveway, type DepotDriveway } from './DepotDriveway.js';
import { policeParkingSpot } from './PoliceForecourt.js';
import { indexRoads, type RoadMap } from './RoadSurface.js';
import { commuterFlow, enteringChance, leavingChance, pickWeighted, type CommuterFlow } from './commuterFlow.js';
import { hasParkingStructure, layoutParkingLots, type ParkingBay, type ParkingLot } from './ParkingLayout.js';
import { GATE_DEPTH, gatePoint, routeIn, routeOut, type LotRoute } from './ParkingRoutes.js';
import { CarBatches } from './CarBatches.js';
import { disposeVehicleDamage, updateVehicleDamage, vehicleBurning, vehicleDestroyed, vehicleUnsafe } from './CarDamage.js';
import { detachCarOccupants, syncCarOccupants } from './CarOccupants.js';
import { StandbyBuses } from './StandbyBuses.js';
import { BODY_HALF_LEN, BODY_HALF_WIDTH, bodyExtents, type Extents } from './VehicleExtents.js';
import type { CrowdStriker } from './people/Crowd.js';
import { alignTrailerToRoad, groundAt, pitchOf, placeOnGround } from './ground.js';
import { CarLights, LAMPS_OFF, type LampState } from './CarLights.js';
import {
  createDLCVehicleMesh,
  draftOfMesh,
  getActiveDLCVehicleSpecs,
  isExclusiveCultureVehicleMode,
} from './DLCVehicleModels.js';
import { HEAVY_TRAFFIC, heavyModelOf } from './HeavyVehicles.js';
import { getActiveCulture } from '../cart/cultureRegistry.js';

const CAR_COLORS = [
  0xf2f4f8, // pearl white
  0xf6c324, // NYC yellow cab
  0x262b33, // charcoal metallic
  0xd0d6de, // silver
  0x1d4e89, // deep navy
  0xc62828, // crimson
  0xf6c324, // extra NYC yellow cab weight
  0x455a64, // slate grey
];
const CARS_PER_ROAD = 0.15; // one car per ~7 road tiles
/** People driving to or from work in another town for each car they add to the streets. */
const COMMUTERS_PER_CAR = 20;
/**
 * Traffic speed of an animal-drawn vehicle on a path segment, cells/s. It cruises at its gait pace
 * (a trot for horses, a walk for oxen), scaled down on slow roads, and takes turns slower still.
 */
export function draftTrafficSpeed(profile: DraftProfile, segmentSpeed: number, pathTop = segmentSpeed): number {
  const cruise = profile.cruise / TRAFFIC_KMH_PER_CELL;
  // Relative to the fastest stretch of its route: slower segments are turns, roundabouts, dirt roads or driveways.
  const ratio = pathTop > 1e-6 ? Math.min(1, segmentSpeed / pathTop) : 1;
  const slow = ratio < 0.7 ? (profile.drawnBy === 'ox' ? 0.75 : 0.8) : Math.max(0.6, ratio);
  return Math.min(segmentSpeed, cruise * slow);
}

const pathTops = new WeakMap<Path, number>();
/** Fastest segment speed of a path, cached until the path is rebuilt. */
function pathTopSpeed(path: Path): number {
  const cached = pathTops.get(path);
  if (cached !== undefined && cached >= 0) {
    // Paths are extended in place; recompute cheaply when the cached top is exceeded.
    let top = cached;
    for (const v of path.speed) if (v > top) top = v;
    if (top !== cached) pathTops.set(path, top);
    return top;
  }
  let top = 0;
  for (const v of path.speed) if (v > top) top = v;
  pathTops.set(path, top);
  return top;
}

const CAR_Y = 0.03; // wheels sit just above the road surface (road at 0.02)

// All distances in cells, speeds in cells per second.
const CAR_LEN = 0.5;
const HALF = CAR_LEN / 2;
/** How far ahead of a junction (cells) a driver starts signalling the turn. */
const SIGNAL_AHEAD = 1.6;
/** Slowing harder than this (cells/s²) lights the brake lamps. */
const BRAKE_LAMP_DECEL = 0.25;
/** Brake lamps stay lit at least this long (s), so they don't flicker in stop-go traffic. */
const BRAKE_LAMP_HOLD = 0.4;
const MIN_GAP = 0.12;
const LANE_TOL = 0.2;
const CROSS_TOL = 0.2;
const ACCEL = 2.2;
const BRAKE = 4;
/** km/h per cell/s of traffic speed (1 cell is 10 m of driving). */
const TRAFFIC_KMH_PER_CELL = 36;
/** Extra stopping distance (cells) kept behind the vehicle in front, for animal-drawn vehicles and for anyone following one. */
const DRAFT_FOLLOW_GAP = 0.22;
const FOLLOW_DRAFT_GAP = 0.12;
const BRAKE_MAX = 10;
const APPROACH = 3;
/** Seconds a cab waits at the kerb for its passenger, and at the far end for them to get out. */
const CAB_PICKUP_WAIT = 25;
const CAB_DROP_WAIT = 10;
/** Yield and roundabout entries are decided this close to the line. */
const DECIDE = 1.0;
const SPAWN_CLEARANCE = 0.8;
/** How long a town that sent a car next door waits for one to come back before putting a new one on its streets. */
const RETURN_SECONDS = 45;
/** Share of the cars coming into a town that only drive through; the rest have business there. */
const THROUGH_SHARE = 0.1;
const BOARDING_AGE = 0.35;
const ROUTE_RETRY_SECONDS = 3;
/** A car blocked this long by something other than a light or a give-way is in a deadlock. */
const DEADLOCK_SECONDS = 4;
const GHOST_SECONDS = 1.2;
const STUCK_REROUTE_SECONDS = 30;
/** Parking-lot asphalt sits a little above the road surface. */
const LOT_CAR_Y = CAR_Y + 0.01;
/** Half a car's wheelbase, in cells: where the slope under it is measured. */
const CAR_REACH = 0.16;
const PARKING_REFRESH_SECONDS = 1;
/** Driving on a parking lot, in cells a second: 18 km/h, 8 backing out, and a crawl between the gears. */
const LOT_SPEED = 0.5;
const LOT_REVERSE_SPEED = 0.22;
const GEAR_CHANGE_SPEED = 0.06;
/** How far along the road from an entrance a car has finished turning out of it. */
const LOT_MERGE = 0.34;
/** Seconds before a car waiting at a lot's edge settles for a smaller gap. */
const LOT_PATIENCE = 8;
/** Share of finished trips that end in a parking bay, while the lots are empty. */
const PARK_SHARE = 0.6;
/** A car that has just parked stays at least this long. */
const PARKED_SECONDS = 30;
/** Half the length of the longest car that fits a bay, in cells. */
const MAX_BAY_CAR = 0.255;
/** A hit that changes a traffic car's velocity by more than this (cells/s) wrecks it. */
const WRECK_DELTA_V = 0.25;
/** Wrecks are towed away after this long, once no driver is near. */
const WRECK_SECONDS = 45;
const WRECK_TOW_DISTANCE = 5;
/** Tyre scrub on a shoved car, in cells/s²: rolling along its heading, sliding sideways, and rad/s² of spin. */
const KNOCK_ROLL_DRAG = 1.4;
const KNOCK_SLIDE_DRAG = 5;
const KNOCK_SPIN_DRAG = 7;

const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Deterministic 0..1 noise, so a lot keeps the same cars between reloads. */
function lotRoll(x: number, z: number, salt: number): number {
  const v = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

/** A place a boardable vehicle is left standing: a parking-lot stall, or the yard of a farm with a tractor. */
interface ParkingSlot { key: string; lotId: string; x: number; z: number; yaw: number; roll: number; tractor?: boolean; police?: boolean; tank?: boolean; vehicleId?: string;
  /** A parking bay, which traffic comes and goes from. */
  bay?: ParkingBay;
  /** No car stands here to begin with; one may come. */
  empty?: boolean }
/** A farm's yard is packed earth laid just above the terrain. */
const FARM_YARD_Y = 0.014;

/** The tractor standing in a working crop farm's yard. */
function tractorSlots(b: PlacedBuilding): ParkingSlot[] {
  const spot = farmTractorSpot(b);
  return spot ? [{ key: `${b.id}#tractor`, lotId: b.id, ...spot, roll: 0, tractor: true }] : [];
}

/** The patrol car standing in a police station's parking court, on the side the station faces. */
function policeSlots(b: PlacedBuilding, roads: RoadMap): ParkingSlot[] {
  return [{ key: `${b.id}#unit`, lotId: b.id, ...policeParkingSpot(b, findDepotDriveway(b, roads).facing), roll: 0, police: true }];
}

/** Above a barracks' paved yard. */
const BARRACKS_YARD_Y = 0.065;
/** From the middle of a barracks to the middle of its tank, clear of the hall and the training dummies. */
const TANK_OUT = 0.58;

/** The tank standing in the yard of a modern town's barracks, its gun to the street. */
function tankSlots(b: PlacedBuilding): ParkingSlot[] {
  if (isExclusiveCultureVehicleMode() || eraConstructionLook(getActiveCulture()).site !== 'modern') return [];
  const { w, d } = getEffectiveSize(b.type, b.orientation);
  return [{ key: `${b.id}#tank`, lotId: b.id, x: b.position.x + w / 2, z: b.position.z + d / 2 + TANK_OUT, yaw: -Math.PI / 2, roll: 0, tank: true }];
}

/** The bays of a lot, and the cars first standing in them, noses to the aisle: drive straight out. */
function parkingSlots(lot: ParkingLot): ParkingSlot[] {
  // One tracked vehicle of the era stands in each lot.
  let military = getActiveDLCVehicleSpecs().find(spec => spec.id.split(':').pop() === 'military-vehicle');
  const slots: ParkingSlot[] = [];
  for (const bay of lot.bays) {
    const { x0, x1, z0, z1, out: [dx, dz], lotId } = bay;
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    // Named by its place, so a lot laid out anew never leaves a car where a bay used to be.
    const slot = { key: `${lotId}#${x.toFixed(2)},${z.toFixed(2)},${dx},${dz}`, lotId, x, z, yaw: Math.atan2(-dz, dx), roll: lotRoll(x, z, 8), bay };
    if (military) {
      slots.push({ ...slot, roll: 0, vehicleId: military.id });
      military = undefined;
    } else slots.push({ ...slot, empty: lotRoll(x, z, 2) >= 0.6 });
  }
  return slots;
}

/** Which imported model an ambient car is, so a stand-in can be swapped once the model loads. */
interface AmbientModel {
  pickupColor?: number;
  cheetahColor?: number;
  miniColor?: number;
  civicColor?: number;
  fiestaColor?: number;
  kansaiColor?: number;
  kawasaki?: boolean;
  ridgeback?: boolean;
  longhaul?: boolean;
  dafTruck?: boolean;
}

/** Slots of the ambient rotation that have a model now (see createAmbientMesh): ten of the game's own, then the imports. */
const ambientSlots = (): number[] => [...Array(10).keys(), ...TRIPO_ROAD_VEHICLES.flatMap((spec, i) => hasExtraModel(spec.id) ? [10 + i] : [])];
const RIDGEBACK_SLOT = 8;
const LONGHAUL_SLOT = 9;

/** Share of trips that take a passenger into a neighbouring town, when a road leads there. */
const RIDE_ACROSS_SHARE = 0.4;

/** A car driving across a border, from one town's traffic into the next. */
export interface CrossingCar {
  mesh: THREE.Group;
  model: AmbientModel;
  /** Where it crosses, in the cells of whichever town is handing it on or taking it in. */
  x: number;
  z: number;
  v: number;
}

/**
 * The borders this town shares with neighbouring towns that run their own
 * traffic (see RegionView): cars drive across joined gates instead of
 * appearing and vanishing at the map edge.
 */
export interface TrafficBorder {
  /** Whether the town across this gate takes cars through it, and sends them. */
  joined(gate: EdgeGate): boolean;
  /** Hands a car leaving through `gate` to the town across; true if it took it. */
  handOff(gate: EdgeGate, car: CrossingCar): boolean;
}

interface Car extends AmbientModel {
  /** Imported ambient vehicle selection survives asynchronous model loading. */
  pickupColor?: number;
  cheetahColor?: number;
  miniColor?: number;
  civicColor?: number;
  fiestaColor?: number;
  kansaiColor?: number;
  kawasaki?: boolean;
  ridgeback?: boolean;
  longhaul?: boolean;
  dafTruck?: boolean;
  id: number;
  mesh: THREE.Group;
  tiles: (Tile | null)[];
  dirs: number[];
  finalDir: number;
  exiting: boolean;
  entering: boolean;
  path: Path;
  s: number;
  v: number;
  seg: number;
  x: number;
  z: number;
  yaw: number;
  /** Index of the next junction/roundabout event on the path. */
  ev: number;
  /** Cleared to enter the junction of event `ev`. */
  permitted: boolean;
  movement: Movement | null;
  leader: Car | null;
  leaderGap: number;
  controlGap: number;
  ignoreLeader: boolean;
  waitMemo: number;
  stuck: number;
  stuckTotal: number;
  ghost: number;
  age: number;
  /** ≥ 0 only once fully enclosed in a garage, awaiting disposal. */
  leaving: number;
  /** Leave naturally at a map exit or garage; never shrink on the road. */
  retiring?: boolean;
  departurePlanned?: boolean;
  garage?: string;
  routeInvalid?: boolean;
  /** Hold a visible vehicle while its reshaped road is temporarily under construction. */
  roadEditPending?: boolean;
  roadRetryAt?: number;
  /** Ignore the removed footprint until the physical merge reaches the new lane. */
  roadRejoinUntil?: number;
  retryAt?: number;
  /** Player-owned vehicles stay physical, but are no longer moved by traffic AI. */
  manual?: 'driving' | 'parked';
  /** Parking-lot stall this car occupies until the player drives it away. */
  lotSlot?: string;
  /** Building id of that stall's lot. */
  lotId?: string;
  /** When it parked there, for cars that came by road. */
  parkedAt?: number;
  /** On its way into a bay or out of one. */
  parking?: ParkingTrip;
  /** On a ferry crossing, moved by FerryCars: waiting or stowed, or being driven on or off. */
  ferry?: 'parked' | 'driving';
  /** Velocity (cells/s) and spin (rad/s) after being hit, until the tyres scrub it off. */
  knock?: { vx: number; vz: number; spin: number };
  /** Time a traffic car was knocked out of its route; it is towed away later. */
  wreckedAt?: number;
  freight?: RoadFreightTrip;
  /** Set on vehicles sent out by a service building. */
  service?: ServiceTrip;
  constructionTrip?: { siteId: string; jobId: string; developedAt?: number; phase: 'claiming' | 'driving' | 'unloading' | 'working' | 'boarding' | 'returning'; notified: boolean };
  /** Driven across a border into the next town's traffic, which now owns its mesh. */
  handedOff?: boolean;
  /** Brake and turn-signal lamps, worked out each update. */
  lamps?: LampState;
  /** Speed at the last update, to tell when it is braking. */
  lampV?: number;
  /** Seconds the brake lamps stay lit. */
  brakeHold?: number;
}

interface FreightPath {
  steps: { tile: Tile; dir: number }[];
  path: Path;
}

interface RoadFreightTrip {
  portId: string;
  warehouseId: string;
  port: FreightPortOperations;
  bed: THREE.Group;
  job: FreightTruckJob;
  origin: FreightStop;
  destination: FreightStop;
  topology: RoadNetwork;
  stage: 'pickup' | 'delivery' | 'warehouse' | 'return' | 'unloading' | 'parked';
  exchange?: ReturnType<typeof warehouseExchange>;
}

interface ParkingTrip {
  way: 'in' | 'out';
  /** The bay it holds: reserved on the way in. */
  slot: string;
  lotId: string;
  lot: ParkingLot;
  gate: DepotDriveway;
  /** Path distance at which it crosses the lot's edge. */
  edgeS: number;
  /** Path distance at which it gives way: before crossing the road on the way in, at the kerb on the way out. */
  holdS: number;
  /** Driven backwards up to here. */
  reverseS: number;
  /** When it began to wait for a gap. */
  waiting?: number;
}

interface ServiceTrip {
  kind: ServiceKind;
  /** Building id of the depot it returns to. */
  home: string;
  stopsLeft: number;
  returning: boolean;
  /** True once the vehicle has driven completely inside its depot's garage bay. */
  parkedInBay?: boolean;
  /** Seconds left parked at the current stop (≤ 0 when driving). */
  dwell: number;
  flashers: THREE.MeshStandardMaterial[];
  /** Active city emergency this vehicle is responding to, if any. */
  emergencyId?: string;
  /** An arrived crew owns this stop until everyone has boarded again. */
  crew?: { incidentId: string; returning: boolean };
  /** Set on a bus running a bus line: it calls at these stops in order, then ends at `home`. */
  line?: { id: string; sig: string; stops: readonly { x: number; z: number }[] };
  /** Set on a cab fetching or carrying a passenger. */
  fare?: Fare;
}

interface Fare {
  stage: CabStage;
  /** Where the passenger gets in and out, each reached heading so that their kerb is on the right. */
  pick: Tile;
  pickDir: number;
  drop: Tile;
  dropDir: number;
}

/** coming: on its way to the passenger; waiting: at their kerb; carrying: on to the drop; arrived: they are getting out. */
export type CabStage = 'coming' | 'waiting' | 'carrying' | 'arrived';

/** A cab on a fare, as its passenger sees it. */
export interface CabState {
  id: number;
  x: number;
  z: number;
  stage: CabStage;
}

/** A kerb a passenger stands at: the road cell, and the side (0 east, 1 south, 2 west, 3 north) of it they are on. */
export interface CabKerb {
  x: number;
  z: number;
  side: number;
}

/** A bus out on its line, as people at the stops see it. */
export interface LineBus {
  id: number;
  lineId: string;
  x: number;
  z: number;
  /** Index on its line of the stop it is calling at; null while driving. */
  stop: number | null;
}

/** A service building and the road cell / driveway its vehicles pull out onto. */
interface Depot {
  inX?: number;
  inZ?: number;
  id: string;
  kind: ServiceKind;
  fleet: number;
  /** A bus waits on the forecourt between departures (see StandbyBuses). */
  standby: boolean;
  tile: Tile;
  /** Heading from the road cell into the building. */
  side: number;
  /** Driveway mouth on the building's road-facing lot edge. */
  mouthX: number;
  mouthZ: number;
  /** Garage portal threshold where the vehicle enters under cover. */
  portalX: number;
  portalZ: number;
  /** Deep interior point inside the enclosed garage bay. */
  bayX: number;
  bayZ: number;
  /** Earliest time the next vehicle may leave. */
  next: number;
}

const MAX_SERVICE_VEHICLES = 40;
const DRIVEWAY_SPEED = 0.9;
/** Contractor trucks out at once for roads and railways, and as many again for all work together. */
const CONSTRUCTION_TRUCKS = 4;
const isConstructionSegment = (b: PlacedBuilding) => isRoad(b.type) || isRailTrack(b.type);
const MIN_TRIP = 6;

const rand = ([a, b]: readonly [number, number]): number => a + Math.random() * (b - a);

/** The services called to someone knocked down by a car. */
type AccidentResponder = 'ambulance' | 'police';
/** One responder called to a road accident, by its incident id. */
interface AccidentCall {
  fallenId: number;
  kind: AccidentResponder;
  /** Where the body lies, in cells. */
  x: number;
  z: number;
  /** When it was called, for giving up on a call nobody can take. */
  since: number;
}
/** Seconds a call waits for a free vehicle before it is dropped. */
const ACCIDENT_UNANSWERED_SECONDS = 45;
/** Seconds on scene: the crew tends the body and loads it; the police stay on to secure the scene. */
const ACCIDENT_DWELL: Record<AccidentResponder, [number, number]> = { ambulance: [8, 12], police: [12, 18] };
const accidentCallId = (fallenId: number, kind: AccidentResponder): string => `accident:${fallenId}:${kind}`;

/** Adds points before the start of a path (they lead into its first point). */
function prependPoints(path: Path, pts: [number, number][], speed: number): void {
  const xs: number[] = [], zs: number[] = [], ss: number[] = [], sp: number[] = [];
  let s = 0;
  const all: [number, number][] = [...pts, [path.xs[0], path.zs[0]]];
  for (let i = 0; i < all.length - 1; i++) {
    const len = Math.hypot(all[i + 1][0] - all[i][0], all[i + 1][1] - all[i][1]);
    if (len < 1e-4) continue;
    xs.push(all[i][0]); zs.push(all[i][1]); ss.push(s); sp.push(speed);
    s += len;
  }
  if (!xs.length) return;
  path.xs = [...xs, ...path.xs];
  path.zs = [...zs, ...path.zs];
  path.ss = [...ss, ...path.ss.map(v => v + s)];
  path.speed = [...sp, ...path.speed];
  path.stepS = path.stepS.map(v => v + s);
  path.length += s;
  for (const e of path.events) {
    e.sEntry += s;
    e.sExit += s;
  }
}

/** Adds points after the end of a path. */
function appendPoints(path: Path, pts: [number, number][], speed: number): void {
  for (const [x, z] of pts) {
    const k = path.xs.length - 1;
    const len = Math.hypot(x - path.xs[k], z - path.zs[k]);
    if (len < 1e-4) continue;
    path.speed[k] = speed;
    path.xs.push(x);
    path.zs.push(z);
    path.ss.push(path.ss[k] + len);
    path.speed.push(speed);
    path.length = path.ss[k] + len;
  }
}

/** The player, as traffic sees them. */
export interface PlayerCar {
  x: number;
  z: number;
  y?: number;
  yaw: number;
  v: number;
  /** Half the body's length and width, in cells, when known. */
  halfLength?: number;
  halfWidth?: number;
  pedestrian?: {
    y: number;
    radius: number;
    yield: boolean;
    boarding?: THREE.Group;
    onImpact?: (speed: number, dirX?: number, dirZ?: number) => void;
  };
}

/** A traffic vehicle the player can ride along in. */
export interface Rideable {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly v: number;
  readonly mesh: THREE.Group;
}

export interface DepotVehicleStatus {
  id: number;
  kind: ServiceKind;
  state: 'responding' | 'on_scene' | 'patrolling' | 'at_stop' | 'returning';
  emergencyId?: string;
  x: number;
  z: number;
  stopsLeft: number;
}

export interface DepotFleetStatus {
  hasRoadAccess: boolean;
  configuredFleet: number;
  standbyCount: number;
  nextDispatchInSec: number;
  vehicles: DepotVehicleStatus[];
}

/** What a running bus needs to stay on its line: the route and where it ends. */
function lineSignature(line: BusLine): string {
  return `${line.startDepotId}>${line.stops.map(s => `${s.x},${s.z}`).join(';')}>${line.endDepotId}`;
}

function fleetSignature(buildings: readonly PlacedBuilding[]): string {
  let sig = '';
  for (const b of buildings) {
    if (SERVICE_BUILDING_FLEETS[b.type]) {
      sig += `${b.id}@${b.position.x},${b.position.z}:${b.orientation ?? ''}:${getEffectiveFleetSize(b)};`;
    }
  }
  return sig;
}

const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function roadSignature(buildings: readonly PlacedBuilding[]): string {
  let sig = '';
  for (const b of buildings) {
    if (isRoadDrivable(b.type) || isRailTrack(b.type)) {
      sig += `${b.id}@${b.type}:${b.position.x},${b.position.z}${b.orientation ?? ''}${b.bridgeLevel ?? ''}${freeformTransportKey(b)};`;
    }
  }
  return sig;
}

/**
 * Traffic. Cars plan a route between lots (or the map edges), follow lanes,
 * keep their distance, and take turns at junctions: lights at big crossings,
 * all-way give-way at small ones, and yield-on-entry at roundabouts.
 */
export class CarManager {
  private scene: THREE.Object3D;
  onVehicleExplosion?: (model: THREE.Object3D) => void;
  private cars: Car[] = [];
  private network: RoadNetwork | null = null;
  /** Signalled junctions by the road cells they cover. */
  private signalAt = new Map<string, Junction>();
  private lights: TrafficLights;
  private playerY = 0;
  private obstaclesLookup: (() => Obstacles | null) | null = null;
  private waterLookup: ((x: number, z: number) => boolean) | null = null;
  private roadSig = '';
  private fleetSig = '';
  private lastBuildings: readonly PlacedBuilding[] | null = null;
  private lastBuildingCount = -1;
  private lastCityUpdate = -1;
  private endpointAge = 0;
  private enabled = true;
  private maxCarLimit = 20;
  private nextId = 1;
  private ambientSpawnCount = 0;
  private tripoStatus = new Map<TripoVehicleId, 'loading' | 'ready' | 'failed'>();
  private kawasakiStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private ridgebackStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private longhaulStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private kansaiStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private fiestaStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private civicStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private miniStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private cheetahStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private pickupStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private dafTruckStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private tractorStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private time = 0;
  private frame = 0;
  private spawnCooldown = 0;
  private hash = new Map<number, Car[]>();
  private nearby: Car[] = [];
  /** Stand-in for the player's car: an obstacle that is always "waiting legitimately". */
  private player: Car | null = null;
  private pedestrian: PlayerCar['pedestrian'];
  private playerExtents: Extents = { halfLength: BODY_HALF_LEN, halfWidth: BODY_HALF_WIDTH };
  /** The car the player is riding in: kept on the road with a new trip whenever it arrives. */
  private riding: Car | null = null;
  private depots = new Map<string, Depot>();
  /** The city's bus lines, and when each may send out its next bus. */
  private busLines: readonly BusLine[] = [];
  private readonly standbyBuses: StandbyBuses;
  private busLinesRef: readonly BusLine[] | undefined;
  private busLineNext = new Map<string, number>();
  /** Share of car trips still made by car once riders take the bus (1 = no buses). */
  private trafficFactor = 1;
  /** Commuters driving over the town's borders; null when they are not known. */
  private commuters: CommuterFlow | null = null;
  /** When to stop waiting for a car in return for each one driven into the next town, soonest first. */
  private expected: number[] = [];
  private trafficFactorKey = '';
  private reportedResponding = new Set<string>();
  private reportedResolved = new Set<string>();
  /** Ambulance and police calls to people knocked down by cars, until each is answered or dropped. */
  private accidentCalls = new Map<string, AccidentCall>();
  private wantedCalls = 0;
  /** Fired when the ambulance has taken away someone knocked down. */
  onAccidentCleared?: (fallenId: number) => void;

  /** Fired once when a service vehicle arrives at an active city emergency. */
  onEmergencyArrived?: (emergencyId: string) => void;
  /** Fired once when a service vehicle finishes working on an emergency and resolves it. */
  onEmergencyResolved?: (emergencyId: string) => void;
  emergencyCrews?: EmergencyCrewControl;
  claimConstructionCrew?: (buildingId: string) => Promise<boolean>;
  onConstructionCrewReady?: (buildingId: string) => void;
  private constructionState: CityState | null = null;
  private constructionDone = new Map<string, number>();
  private constructionRetry = new Map<string, number>();
  /** Sites a contractor truck could reach when last tried. */
  private constructionReachable = new Set<string>();
  private constructionScanAt = 0;
  private freightPort?: (id: string) => FreightPortOperations | undefined;
  private freightDispatchAt = 0;
  private lastWarehouseDelivery = new Map<string, number>();
  private freightBuildings: readonly PlacedBuilding[] = [];
  private crossingClosed: ((x: number, z: number) => boolean) | null = null;
  /** Stalls whose car the player drove away; they stay empty while the lot stands. */
  private takenStalls = new Map<string, string>();
  /** Open lots as laid out, with every bay of each. */
  private parkingSites: Array<{ lot: ParkingLot; bays: ParkingSlot[] }> = [];
  private parkingAge = Infinity;
  private parkingBuildings: readonly PlacedBuilding[] | null = null;

  /** Borders shared with neighbouring towns' traffic; null keeps every edge a dead end. */
  border: TrafficBorder | null = null;

  private batches: CarBatches;
  private lamps: CarLights;

  /** Every car, its batches and its lamps: hidden as one on the Transport map layer. */
  private readonly layer = new THREE.Group();

  constructor(scene: THREE.Object3D) {
    this.layer.name = 'cars';
    scene.add(this.layer);
    this.scene = this.layer;
    this.batches = new CarBatches(this.layer);
    this.lamps = new CarLights(this.layer);
    this.standbyBuses = new StandbyBuses(this.layer, (mesh, x, z, yaw) => placeOnGround(mesh, x, z, yaw, CAR_Y, CAR_REACH));
    // The signals belong to the roads: they stay on the Transport layer.
    this.lights = new TrafficLights(scene);
  }

  /** The Transport map layer hides the cars; they keep driving out of sight. */
  setHidden(hidden: boolean): void {
    this.layer.visible = !hidden;
  }

  /** Headlights and tail lights come on (fading in) at night. */
  setFreightPortLookup(lookup: (id: string) => FreightPortOperations | undefined): void {
    this.freightPort = lookup;
  }

  setNight(night: boolean): void {
    this.lamps.setNight(night);
  }

  private trainHulls: (() => readonly TrainCarHull[]) | null = null;

  /** Connects rail level-crossing signals so cars stop cleanly before lowered gates. */
  setCrossingClosedChecker(checker: ((x: number, z: number) => boolean) | null): void {
    this.crossingClosed = checker;
  }

  /** Supplies active train carriage hulls so trains knock aside cars caught on the tracks. */
  setTrainHulls(source: (() => readonly TrainCarHull[]) | null): void {
    this.trainHulls = source;
  }

  /** Checks moving train carriages against cars on the rails and wrecks/shoves any struck car. */
  strikeByTrains(hulls: readonly TrainCarHull[]): number {
    let struck = 0;
    const moving = hulls.filter(h => h.speed > 0.05);
    if (!moving.length) return 0;
    for (const car of this.cars) {
      if (car.leaving >= 0 || car.handedOff || car.manual === 'driving') continue;
      if (car.knock && Math.hypot(car.knock.vx, car.knock.vz) > 0.5) continue;
      const ext = bodyExtents(car.mesh);
      const carY = car.mesh.position.y;
      for (const hull of moving) {
        if (Math.abs(carY - hull.y) > 0.25) continue;
        const reach = hull.halfLength + ext.halfLength + 0.25;
        const dx = car.x - hull.x, dz = car.z - hull.z;
        if (dx * dx + dz * dz > reach * reach) continue;
        const c = Math.cos(hull.yaw), s = Math.sin(hull.yaw);
        const along = dx * c - dz * s;
        const across = dx * s + dz * c;
        const padL = hull.halfLength + ext.halfLength * 0.7;
        const padW = hull.halfWidth + ext.halfWidth * 0.85;
        if (Math.abs(along) > padL || Math.abs(across) > padW) continue;
        const sideSign = across >= 0 ? 1 : -1;
        const sideX = s * sideSign, sideZ = c * sideSign;
        const push = Math.max(0.18, padW - Math.abs(across) + 0.06);
        const dvx = hull.vx * 0.9 + sideX * Math.max(0.6, hull.speed * 0.85);
        const dvz = hull.vz * 0.9 + sideZ * Math.max(0.6, hull.speed * 0.85);
        const dspin = sideSign * Math.min(8, 2.5 + hull.speed * 3);
        if (this.knock(car, dvx, dvz, dspin, sideX * push, sideZ * push)) struck++;
        break;
      }
    }
    return struck;
  }

  /** Connects the town's obstacles so knocked/wrecked cars bounce off buildings and walls. */
  setObstacles(lookup: (() => Obstacles | null) | null): void {
    this.obstaclesLookup = lookup;
  }

  /** Connects water terrain checks so knocked/wrecked cars stop at the shoreline instead of skidding across water. */
  setWaterChecker(lookup: ((x: number, z: number) => boolean) | null): void {
    this.waterLookup = lookup;
  }

  setEnabled(enabled: boolean): void {
    const resuming = enabled && !this.enabled;
    this.enabled = enabled;
    if (!enabled) this.standbyBuses.clear();
    if (resuming) this.resumeWaitingCars();
    if (!enabled) {
      for (let i = this.cars.length - 1; i >= 0; i--) {
        if (!this.cars[i].service?.emergencyId && !this.cars[i].service?.crew && !this.cars[i].constructionTrip && this.cars[i] !== this.riding) {
          this.requestRetirement(this.cars[i]);
        }
      }
    }
  }

  /** Make traffic queue behind (and not spawn on top of) the player's car. Null removes it. */
  setPlayer(p: PlayerCar | null): void {
    this.pedestrian = p?.pedestrian;
    if (!p) {
      this.player = null;
      return;
    }
    this.player ??= { id: -1, leader: null, waitMemo: 1 } as Car;
    this.player.x = p.x;
    this.player.z = p.z;
    this.player.yaw = p.yaw;
    this.player.v = p.v;
    this.playerY = p.y ?? p.pedestrian?.y ?? groundAt(p.x, p.z) + CAR_Y;
    this.playerExtents = { halfLength: p.halfLength ?? BODY_HALF_LEN, halfWidth: p.halfWidth ?? BODY_HALF_WIDTH };
    // Shared with waitingLegitimately(), which caches per frame on real cars only.
    this.player.waitMemo = 1;
  }

  /** The nearest car (service vehicles included) within `radius` cells, or null. */
  nearestRideable(x: number, z: number, radius: number, except?: Rideable | null, maxSpeed = Infinity): Rideable | null {
    let best: Car | null = null;
    let bestD = radius * radius;
    for (const car of this.cars) {
      if (car === except || car.leaving >= 0 || car.manual === 'driving' || car.age < BOARDING_AGE || vehicleUnsafe(car.mesh)) continue;
      if (Math.abs(car.v) > maxSpeed) continue;
      const d = (car.x - x) ** 2 + (car.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = car;
      }
    }
    return best;
  }

  /** Whether a walker could get into this vehicle now. */
  canBoard(target: Rideable): boolean {
    const car = target as Car;
    return !vehicleUnsafe(car.mesh) && !car.freight && car.leaving < 0 && car.manual !== 'driving' && car.ferry !== 'driving' && car.age >= BOARDING_AGE;
  }

  /** Whether this vehicle currently has a traffic driver inside (not parked or empty). */
  hasDriver(target: Rideable): boolean {
    const car = target as Car;
    return this.cars.includes(car) && car.leaving < 0 && !car.manual && !car.lotSlot && !car.service?.parkedInBay;
  }

  /** Transfer the actual vehicle to the driving controller, retaining its identity. */
  takeControl(target: Rideable): boolean {
    const car = target as Car;
    if (!this.cars.includes(car) || car.freight || car.leaving >= 0 || car.manual === 'driving' || vehicleUnsafe(car.mesh)) return false;
    car.ferry = undefined;
    this.release(car);
    // Someone else's car comes with whatever is left in its tank.
    car.mesh.userData.fuel ??= 0.3 + Math.random() * 0.7;
    car.manual = 'driving';
    car.knock = undefined;
    car.wreckedAt = undefined;
    if (this.riding === car) this.riding = null;
    return true;
  }

  /** Takes a car out of traffic AI and its parking bay, which stays empty. */
  private release(car: Car): void {
    if (car.constructionTrip) {
      this.emergencyCrews?.release(car.constructionTrip.jobId);
      this.onConstructionCrewReady?.(car.constructionTrip.siteId);
      car.constructionTrip = undefined;
    }
    if (car.service?.crew) {
      this.emergencyCrews?.release(car.service.crew.incidentId);
      car.service.crew = undefined;
    }
    for (const e of car.path.events) {
      e.junction?.waiting.delete(car);
      if (e.junction) e.junction.occupants = e.junction.occupants.filter(m => m.car !== car);
    }
    car.parking = undefined;
    if (car.lotSlot) {
      this.takenStalls.set(car.lotSlot, car.lotId!);
      car.lotSlot = car.lotId = undefined;
    }
    car.retiring = false;
    car.permitted = false;
    car.movement = null;
    if (car.service?.emergencyId) {
      this.reportedResponding.delete(car.service.emergencyId);
      car.service.emergencyId = undefined;
    }
  }

  /** A car's velocity in cells/s and its spin in rad/s, for collision response. */
  motionOf(target: Rideable): { vx: number; vz: number; spin: number } {
    const car = target as Car;
    if (car.knock) return { ...car.knock };
    if (car.manual === 'parked') return { vx: 0, vz: 0, spin: 0 };
    return { vx: Math.cos(car.yaw) * car.v, vz: -Math.sin(car.yaw) * car.v, spin: 0 };
  }

  /**
   * The player's car hit this one: change its velocity and spin, and move it
   * out of the overlap. Parked cars are shoved; traffic is wrecked out of its
   * route by a hard hit and shrugs off a gentle one. Returns whether it moved.
   */
  knock(target: Rideable, dvx: number, dvz: number, dspin: number, shiftX: number, shiftZ: number): boolean {
    const car = target as Car;
    if (!this.cars.includes(car) || car.leaving >= 0 || car.manual === 'driving') return false;
    if (!car.manual) {
      if (Math.hypot(dvx, dvz) < WRECK_DELTA_V) return false;
      const { vx, vz } = this.motionOf(car);
      this.release(car);
      if (this.riding === car) this.riding = null;
      car.manual = 'parked';
      car.wreckedAt = this.time;
      car.knock = { vx, vz, spin: 0 };
      car.v = 0;
    }
    if (car.lotSlot) this.release(car);
    car.ferry = undefined;
    car.knock ??= { vx: 0, vz: 0, spin: 0 };
    car.knock.vx += dvx;
    car.knock.vz += dvz;
    car.knock.spin += dspin;
    car.x += shiftX;
    car.z += shiftZ;
    placeOnGround(car.mesh, car.x, car.z, car.yaw, CAR_Y, CAR_REACH);
    return true;
  }

  /** Whether a knocked/wrecked car at (x, z, yaw) hits a solid building/wall or open water. */
  private slideBlocked(x: number, z: number, yaw: number, carY: number, ext: { halfLength: number; halfWidth: number }): boolean {
    const obs = this.obstaclesLookup?.() ?? null;
    if (this.waterLookup?.(x, z) && (!obs || obs.walkableTopAt(x, z, carY + 0.08) === -Infinity)) return true;
    if (!obs) return false;
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const r = Math.min(ext.halfWidth * 0.9, ext.halfLength * 0.9);
    const reach = Math.max(0, ext.halfLength - r);
    for (const t of [-1, 0, 1]) {
      const px = x + fx * reach * t, pz = z + fz * reach * t;
      if (this.waterLookup?.(px, pz) && obs.walkableTopAt(px, pz, carY + 0.08) === -Infinity) return true;
      if (obs.hits(px, pz, r, carY + 0.08, carY + 0.22)) return true;
    }
    return false;
  }

  /** A shoved car rolls on along its heading but scrubs off sideways slide and spin. */
  private slide(car: Car, k: NonNullable<Car['knock']>, dt: number): void {
    const fx = Math.cos(car.yaw), fz = -Math.sin(car.yaw);
    let along = approach(k.vx * fx + k.vz * fz, 0, KNOCK_ROLL_DRAG * dt);
    let side = approach(k.vz * fx - k.vx * fz, 0, KNOCK_SLIDE_DRAG * dt);
    k.spin = approach(k.spin, 0, KNOCK_SPIN_DRAG * dt);
    k.vx = along * fx - side * fz;
    k.vz = along * fz + side * fx;
    const carY = car.mesh.position.y;
    const ext = bodyExtents(car.mesh);
    const nx = car.x + k.vx * dt;
    const nz = car.z + k.vz * dt;
    const dYaw = k.spin * dt;
    const nextYaw = car.yaw + dYaw;
    if (!this.slideBlocked(nx, nz, nextYaw, carY, ext)) {
      car.x = nx;
      car.z = nz;
      car.yaw = nextYaw;
    } else if (!this.slideBlocked(nx, car.z, car.yaw, carY, ext)) {
      car.x = nx;
      k.vz *= -0.3;
      k.spin *= 0.5;
    } else if (!this.slideBlocked(car.x, nz, car.yaw, carY, ext)) {
      car.z = nz;
      k.vx *= -0.3;
      k.spin *= 0.5;
    } else {
      const speed = Math.hypot(k.vx, k.vz);
      if (speed < 0.05) {
        k.vx = k.vz = k.spin = 0;
      } else {
        k.vx *= -0.3;
        k.vz *= -0.3;
        k.spin *= 0.4;
      }
    }
    // Collide with other nearby vehicles on the same vertical level.
    for (const other of this.query(car.x, car.z, 0.8)) {
      if (other === car || other.leaving >= 0 || other.handedOff) continue;
      if (Math.abs(other.mesh.position.y - carY) >= 0.25) continue;
      const oExt = bodyExtents(other.mesh);
      const dx = car.x - other.x, dz = car.z - other.z;
      const dist = Math.hypot(dx, dz);
      const minDist = (ext.halfWidth + oExt.halfWidth) * 1.15;
      if (dist >= minDist) continue;
      const ux = dist > 1e-6 ? dx / dist : fx;
      const uz = dist > 1e-6 ? dz / dist : fz;
      const push = minDist - dist + 1e-3;
      if (!this.slideBlocked(car.x + ux * push, car.z + uz * push, car.yaw, carY, ext)) {
        car.x += ux * push;
        car.z += uz * push;
      }
      const closing = k.vx * ux + k.vz * uz;
      if (closing < 0) {
        const transfer = -closing * 0.6;
        if (other.manual === 'parked') {
          this.knock(other, -ux * transfer, -uz * transfer, 0, -ux * push * 0.3, -uz * push * 0.3);
        }
        k.vx -= ux * closing * 1.3;
        k.vz -= uz * closing * 1.3;
      }
    }
    along = k.vx * Math.cos(car.yaw) - k.vz * Math.sin(car.yaw);
    side = k.vz * Math.cos(car.yaw) + k.vx * Math.sin(car.yaw);
    placeOnGround(car.mesh, car.x, car.z, car.yaw, CAR_Y, CAR_REACH);
    const rig = articulatedRigOf(car.mesh);
    if (rig) {
      stepArticulatedTrailer(rig, along * dt, dYaw);
      updateTrailerPitch(rig, car.x, car.z, car.yaw, pitchOf(car.mesh), groundAt, dt, false);
      syncArticulatedRig(rig);
      const tp = trailerWorldPose(car.x, car.z, car.yaw, rig);
      alignTrailerToRoad(rig.pivot, car.yaw, rig.deltaYaw, tp.centerX, tp.centerZ, groundAt, CAR_REACH);
    }
    advanceVehicleWheels(car.mesh, along * dt * CELL_SIZE, 0, dt);
    if (!along && !side && !k.spin) car.knock = undefined;
  }

  /** Whether the player, or a car they drive, is close to a point. */
  private driverNear(x: number, z: number, radius: number): boolean {
    const p = this.player;
    if (p && Math.hypot(p.x - x, p.z - z) < radius) return true;
    return this.cars.some(c => c.manual === 'driving' && Math.hypot(c.x - x, c.z - z) < radius);
  }

  /** Passes a car the player has taken on to another town's traffic, whose cells start (-dx, -dz) from this one's. */
  giveControlled(target: Rideable, to: CarManager, dx: number, dz: number): void {
    const car = target as Car;
    if (to === this || !this.isControlled(car)) return;
    this.cars.splice(this.cars.indexOf(car), 1);
    this.batches.release(car.mesh);
    car.id = to.nextId++;
    car.x += dx;
    car.z += dz;
    // Its depot, garage and the cars around it stay behind.
    car.service = undefined;
    car.garage = undefined;
    car.leader = null;
    to.cars.push(car);
  }

  isControlled(target: Rideable): boolean {
    return this.cars.includes(target as Car) && (target as Car).manual === 'driving';
  }

  syncControlled(target: Rideable, pose: PlayerCar): void {
    if (this.isControlled(target)) Object.assign(target, pose);
  }

  /**
  * Puts a fire engine under the player's control at (x, z, yaw), as when one drives out of a
  * fire station's apparatus bay. It stays parked there, ready to board again, when they get out.
  */
  spawnDrivenFireTruck(x: number, z: number, yaw: number): Rideable {
    const { group, flashers } = createServiceVehicleMesh('fire');
    this.scene.add(group);
    const path: Path = { xs: [x, x], zs: [z, z], ss: [0, 0], speed: [0, 0], stepS: [0], length: 0, events: [] };
    const car: Car = {
      id: this.nextId++,
      mesh: group,
      tiles: [],
      dirs: [],
      finalDir: 0,
      exiting: false,
      entering: false,
      path,
      s: 0,
      v: 0,
      seg: 0,
      x,
      z,
      yaw,
      ev: 0,
      permitted: false,
      movement: null,
      leader: null,
      leaderGap: Infinity,
      controlGap: Infinity,
      ignoreLeader: false,
      waitMemo: 0,
      stuck: 0,
      stuckTotal: 0,
      ghost: 0,
      age: BOARDING_AGE,
      leaving: -1,
      manual: 'parked',
      service: { kind: 'fire', home: '', stopsLeft: 0, returning: false, dwell: 0, flashers },
    };
    this.cars.push(car);
    this.place(car);
    return car;
  }

  /**
   * Places a ready-to-drive parked vehicle mesh at (x, z, yaw) — e.g. a newly bought
   * dealership car waiting outside for the player to walk up and board.
   */
  spawnParkedVehicle(mesh: THREE.Group, x: number, z: number, yaw: number): Rideable {
    this.scene.add(mesh);
    const path: Path = { xs: [x, x], zs: [z, z], ss: [0, 0], speed: [0, 0], stepS: [0], length: 0, events: [] };
    const car: Car = {
      id: this.nextId++,
      mesh,
      tiles: [],
      dirs: [],
      finalDir: 0,
      exiting: false,
      entering: false,
      path,
      s: 0,
      v: 0,
      seg: 0,
      x,
      z,
      yaw,
      ev: 0,
      permitted: false,
      movement: null,
      leader: null,
      leaderGap: Infinity,
      controlGap: Infinity,
      ignoreLeader: false,
      waitMemo: 0,
      stuck: 0,
      stuckTotal: 0,
      ghost: 0,
      age: BOARDING_AGE,
      leaving: -1,
      manual: 'parked',
    };
    this.cars.push(car);
    placeOnGround(car.mesh, x, z, yaw, CAR_Y, CAR_REACH);
    return car;
  }

  /** A passenger car on a ferry crossing, for FerryCars to place; null while traffic is off or the models are loading. */
  spawnFerryCar(roll: number): Rideable | null {
    if (!this.enabled || this.maxCarLimit <= 0) return null;
    const color = CAR_COLORS[Math.floor(roll * CAR_COLORS.length)];
    const first = Math.floor(roll * 997) % 6;
    for (let i = 0; i < 6; i++) {
      const mesh = this.createAmbientMesh((first + i) % 6, color);
      if (!mesh) continue;
      mesh.scale.setScalar(mesh.userData.trafficScale ?? CAR_SCALE);
      const car = this.spawnParkedVehicle(mesh, 0, 0, 0) as Car;
      car.ferry = 'parked';
      return car;
    }
    return null;
  }

  /** Whether this car is still the ferry's: not taken by the player, hit, or cleared away. */
  isFerryCar(target: Rideable): boolean {
    return !!(target as Car).ferry && this.cars.includes(target as Car);
  }

  setFerryDriving(target: Rideable, driving: boolean): void {
    (target as Car).ferry = driving ? 'driving' : 'parked';
  }

  removeFerryCar(target: Rideable): void {
    const index = this.cars.indexOf(target as Car);
    if (index < 0) return;
    this.cars.splice(index, 1);
    this.batches.release(target.mesh);
    if (this.riding === target) this.riding = null;
    this.removeMesh(target as Car);
  }

  /** Cars standing where someone left them, which a ferry may carry; not those in a parking lot. */
  looseCars(): readonly Rideable[] {
    return this.cars.filter(car => car.manual === 'parked' && !car.ferry && !car.lotSlot && car.leaving < 0);
  }

  /** Puts a standing or ferry car somewhere the ground does not decide, such as a deck. */
  poseStanding(target: Rideable, x: number, z: number, yaw: number, position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    Object.assign(target as Car, { x, z, yaw });
    target.mesh.position.copy(position);
    target.mesh.quaternion.copy(quaternion);
  }

  /** Leave the same vehicle parked at the player's final pose, available to re-enter. */
  parkControlled(target: Rideable, pose: PlayerCar): void {
    if (!this.isControlled(target)) return;
    const car = target as Car;
    Object.assign(car, pose, { v: 0, manual: 'parked', ghost: 0 });
    this.scene.add(car.mesh);
    placeOnGround(car.mesh, car.x, car.z, car.yaw, CAR_Y, CAR_REACH);
  }

  /** Marks the car the player rides in (null when they get out). */
  setRiding(car: Rideable | null): void {
    this.riding = car && this.cars.includes(car as Car) ? car as Car : null;
  }

  /** The car being ridden, or null once it has left the road. */
  getRiding(): Rideable | null {
    return this.riding;
  }

  /**
   * The pedestrian signal for a crossing over road cell (x, z) beside a
   * signalled junction: people walking along x cross with the x-axis green
   * (the road they cross has red), and the same for z. They only step off
   * early in the green, so they are mostly over before it changes. Null where
   * no lights govern the crossing.
   */
  pedestrianSignal(x: number, z: number, walkAlongX: boolean): 'walk' | 'wait' | null {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = this.signalAt.get(`${x + dx},${z + dz}`);
      if (!j) continue;
      return walkSignal(j, walkAlongX);
    }
    return null;
  }

  /** Buses out on their lines: where each is, and the stop (index on its line) it is calling at, if any. */
  getLineBuses(): LineBus[] {
    const out: LineBus[] = [];
    for (const car of this.cars) {
      const sv = car.service;
      if (!sv?.line || car.leaving >= 0 || car.retiring) continue;
      const calling = sv.dwell > 0 && !sv.returning ? sv.line.stops.length - sv.stopsLeft : null;
      out.push({ id: car.id, lineId: sv.line.id, x: car.x, z: car.z, stop: calling });
    }
    return out;
  }

  /** Keeps a line bus at its stop a little longer, while people get on or off. */
  holdLineBus(id: number, seconds: number): void {
    const sv = this.cars.find(car => car.id === id)?.service;
    if (sv?.line && sv.dwell > 0) sv.dwell = Math.max(sv.dwell, seconds);
  }

  /** Whether the town has a taxi stand, so people may think of taking a cab. */
  hasCabs(): boolean {
    for (const depot of this.depots.values()) if (depot.kind === 'taxi' && depot.fleet > 0) return true;
    return false;
  }

  /**
   * Sends a cab for someone at kerb `from`, to take them to kerb `to`: the
   * nearest free cab out on the road, else one from a stand with a cab to
   * spare. Returns the cab's id, or null when none can come.
   */
  requestCab(from: CabKerb, to: CabKerb): number | null {
    const net = this.network;
    if (!net) return null;
    const pick = this.kerbTile(net, from), drop = this.kerbTile(net, to);
    if (!pick || !drop || pick === drop) return null;
    // Pull up heading so that the passenger's kerb is on the right.
    const fare: Fare = { stage: 'coming', pick, pickDir: (from.side + 3) & 3, drop, dropDir: (to.side + 3) & 3 };
    const near = (x: number, z: number) => Math.abs(x - pick.x - 0.5) + Math.abs(z - pick.z - 0.5);
    const free = this.cars
      .filter(c => !c.manual && c.leaving < 0 && !c.retiring && c.service?.kind === 'taxi'
        && !c.service.fare && !c.service.returning && !c.service.emergencyId && !c.service.line)
      .sort((a, b) => near(a.x, a.z) - near(b.x, b.z));
    for (const car of free.slice(0, 3)) if (this.sendCab(net, car, fare)) return car.id;

    const out = new Map<string, number>();
    let total = 0;
    for (const car of this.cars) {
      if (car.manual || !car.service) continue;
      total++;
      if (!car.service.line) out.set(car.service.home, (out.get(car.service.home) ?? 0) + 1);
    }
    if (total >= MAX_SERVICE_VEHICLES) return null;
    const stands = [...this.depots.values()]
      .filter(d => d.kind === 'taxi' && (out.get(d.id) ?? 0) < d.fleet)
      .sort((a, b) => near(a.tile.x, a.tile.z) - near(b.tile.x, b.tile.z));
    for (const depot of stands) {
      const car = this.spawnService(net, depot, pick, fare.pickDir);
      if (!car) continue;
      car.service!.fare = fare;
      this.cars.push(car);
      return car.id;
    }
    return null;
  }

  /** A cab on a fare, or null once it has dropped the fare or left the road. */
  getCab(id: number): CabState | null {
    const car = this.cars.find(c => c.id === id);
    const fare = car?.service?.fare;
    if (!car || !fare || car.leaving >= 0 || car.retiring) return null;
    return { id, x: car.x, z: car.z, stage: fare.stage };
  }

  /** The passenger is in: drive them on. */
  cabBoarded(id: number): void {
    const sv = this.cars.find(c => c.id === id)?.service;
    if (sv?.fare?.stage !== 'waiting') return;
    sv.fare.stage = 'carrying';
    sv.dwell = Math.min(sv.dwell, 0.6);
  }

  /** The passenger is out: the cab is free again. */
  cabReleased(id: number): void {
    const sv = this.cars.find(c => c.id === id)?.service;
    if (!sv?.fare) return;
    sv.fare = undefined;
    if (sv.dwell > 0) sv.dwell = Math.min(sv.dwell, 0.8);
  }

  /** The passenger no longer wants the cab. */
  cancelCab(id: number): void {
    const sv = this.cars.find(c => c.id === id)?.service;
    if (!sv?.fare || sv.fare.stage === 'carrying' || sv.fare.stage === 'arrived') return;
    sv.fare = undefined;
    if (sv.dwell > 0) sv.dwell = Math.min(sv.dwell, 0.8);
  }

  /**
   * The vehicles that can run people down, moving faster than `minSpeed`
   * (cells/s), as boxes sliding over the ground: the car the player drives, and
   * cars still skidding from a crash. Traffic minding its own way yields to
   * people instead, even where it crosses a sidewalk into a driveway.
   */
  strikers(minSpeed: number): CrowdStriker[] {
    const out: CrowdStriker[] = [];
    for (const car of this.cars) {
      if (car.leaving >= 0 || car.handedOff) continue;
      const ai = car.manual !== 'driving' && !car.knock;
      if (ai && car.manual === 'parked') continue;
      const { vx, vz } = this.motionOf(car);
      if (Math.hypot(vx, vz) < minSpeed) continue;
      out.push({
        x: car.x, z: car.z, y: car.mesh.position.y, yaw: car.yaw, vx, vz,
        ...bodyExtents(car.mesh), player: car.manual === 'driving', ai,
      });
    }
    const p = this.player;
    if (p && Math.abs(p.v) >= minSpeed) {
      out.push({
        x: p.x, z: p.z, y: this.playerY, yaw: p.yaw,
        vx: Math.cos(p.yaw) * p.v, vz: -Math.sin(p.yaw) * p.v,
        ...this.playerExtents, player: true,
      });
    }
    return out;
  }

  /** Positions of the traffic cars, in cells. */
  getCars(): readonly (Rideable & { readonly leaving: number })[] {
    return this.cars;
  }

  setMaxCars(max: number): void {
    if (max > this.maxCarLimit) this.resumeWaitingCars();
    this.maxCarLimit = max;
  }

  private resumeWaitingCars(): void {
    for (const car of this.cars) {
      if (!car.service && !car.departurePlanned && !car.routeInvalid) {
        car.retiring = false; car.retryAt = 0;
      }
    }
  }

  /**
   * Takes every car away. With `keepDriven`, the car the player is driving stays, moved into the
   * cells of a town whose origin is (dx, dz) cells from this one's: the trip goes on into it.
   */
  clear(keepDriven?: { dx: number; dz: number }): void {
    const driven = keepDriven ? this.cars.filter(car => car.manual === 'driving') : [];
    for (const car of driven) {
      this.batches.release(car.mesh);
      car.x -= keepDriven!.dx;
      car.z -= keepDriven!.dz;
      car.service = undefined;
      car.garage = undefined;
      car.leader = null;
    }
    this.cars = this.cars.filter(car => !driven.includes(car));
    this.constructionState = null; this.constructionDone.clear(); this.constructionRetry.clear(); this.constructionReachable.clear();
    this.ambientSpawnCount = 0;
    if (this.kawasakiStatus === 'failed') this.kawasakiStatus = 'idle';
    if (this.ridgebackStatus === 'failed') this.ridgebackStatus = 'idle';
    if (this.longhaulStatus === 'failed') this.longhaulStatus = 'idle';
    for (const [id, status] of this.tripoStatus) if (status === 'failed') this.tripoStatus.delete(id);
    if (this.kansaiStatus === 'failed') this.kansaiStatus = 'idle';
    if (this.fiestaStatus === 'failed') this.fiestaStatus = 'idle';
    if (this.civicStatus === 'failed') this.civicStatus = 'idle';
    if (this.miniStatus === 'failed') this.miniStatus = 'idle';
    if (this.cheetahStatus === 'failed') this.cheetahStatus = 'idle';
    if (this.pickupStatus === 'failed') this.pickupStatus = 'idle';
    if (this.dafTruckStatus === 'failed') this.dafTruckStatus = 'idle';
    if (this.tractorStatus === 'failed') this.tractorStatus = 'idle';
    for (const car of this.cars) this.removeMesh(car);
    this.batches.clear();
    this.lamps.clear();
    this.cars = driven;
    this.expected = [];
    this.riding = null;
    this.takenStalls.clear();
    this.parkingAge = Infinity;
    this.parkingBuildings = null;
    this.depots.clear();
    this.standbyBuses.clear();
    this.reportedResponding.clear();
    this.reportedResolved.clear();
    this.accidentCalls.clear();
    this.network = null;
    this.roadSig = '';
    this.fleetSig = '';
    this.lastBuildings = null;
    this.lastBuildingCount = -1;
    this.lastCityUpdate = -1;
    this.freightDispatchAt = 0;
    this.lastWarehouseDelivery.clear();
    this.freightBuildings = [];
    this.lights.clear();
  }

  update(deltaTime: number, state: CityState | null, constructionState: CityState | null = state): void {
    this.constructionState = constructionState;
    if (state) state = operatingCity(state);
    // Even if ambient traffic is toggled off, emergency vehicles must still respond when incidents happen!
    const hasEmergencies = (state?.emergencies?.length ?? 0) > 0 || this.accidentCalls.size > 0;
    if (state) this.syncParkingLots(state, Math.min(deltaTime, 0.05));
    const hasConstruction = !!this.claimConstructionCrew && !!constructionState?.buildings.some(b => b.construction && isUnderConstruction(b, constructionState.clock?.gameTimeMs ?? 0));
    if (!state || (!this.enabled && !hasEmergencies && !hasConstruction && !this.cars.length)) return;
    const dt = Math.min(deltaTime, 0.05);
    this.time += dt;
    this.frame++;

    this.syncNetwork(state, dt);
    const net = this.network;
    if (!net) return;
    for(const car of this.cars)if(car.roadEditPending && this.time >= (car.roadRetryAt ?? 0)) {
      car.roadRetryAt=this.time+.5;this.replanEditedRoad(car,net);
    }
    this.commuters = commuterFlow(state, 'road');
    this.syncBusLines(state);

    this.lights.update(dt);
    for (const j of net.junctions) {
      j.queued = j.counting;
      j.counting = [0, 0];
      j.occupants.length = 0;
      for (const [car, w] of j.waiting) if (w.frame < this.frame - 2) j.waiting.delete(car);
    }

    if (this.enabled) this.adjustCarCount(net, dt);
    this.dispatchEmergencies(net, state);
    this.dispatchConstruction(net, constructionState);
    if (this.freightPort) {
      this.freightBuildings = state.buildings;
      if (this.enabled) this.dispatchFreightTrucks(net);
    }
    if (this.enabled) this.dispatchServices(net);
    if (this.enabled) this.dispatchLineBuses(net);
    if (this.enabled) this.updateStandbyBuses(dt);
    this.buildHash();

    // Perception must be current before validating last frame's reservations.
    for (const car of this.cars) {
      car.leader = null;
      car.leaderGap = Infinity;
      car.controlGap = Infinity;
      car.ignoreLeader = false;
      car.waitMemo = 0;
      if (car.manual) { car.waitMemo = 1; continue; }
      if (car.ghost <= 0) this.scanLeader(car);
    }

    // Who is in (or cleared into) which junction.
    for (const car of this.cars) {
      if (car.manual) continue;
      const events = car.path.events;
      const halfLength = this.trafficHalfLength(car);
      while (car.ev < events.length && car.s - halfLength > events[car.ev].sExit) {
        car.ev++;
        car.permitted = false;
        car.movement = null;
      }
      const e = events[car.ev];
      if (e?.junction && car.permitted && car.s + halfLength < e.sEntry
        && (car.leaderGap < e.sEntry - car.s - halfLength + MIN_GAP || !this.exitClear(car, e))) {
        // A reservation outside the junction must not block crossing traffic
        // when its owner can no longer enter. Cars already inside keep priority.
        car.permitted = false;
        car.movement = null;
      }
      if (e?.junction && (car.permitted || car.s + halfLength >= e.sEntry)) {
        car.movement ??= this.movementFor(car, e);
        e.junction.occupants.push(car.movement);
      }
    }

    for (const car of this.cars) {
      this.control(car);
    }

    // Two cars each waiting on the other: the one with more room goes first.
    for (const car of this.cars) {
      const other = car.leader;
      if (other && other.leader === car) {
        car.ignoreLeader = car.leaderGap > other.leaderGap
          || (car.leaderGap === other.leaderGap && car.id < other.id);
      }
    }

    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      const x = car.x, z = car.z;
      const keep = this.move(car, dt);
      if (this.pedestrian?.onImpact && car.leaving < 0) this.checkPedestrianImpact(car, x, z, dt);
      if (!keep) {
        if (car === this.riding) this.riding = null;
        this.removeMesh(car);
        this.cars.splice(i, 1);
      }
    }
    if (this.trainHulls) this.strikeByTrains(this.trainHulls());

    for (const car of this.cars) this.updateLamps(car, dt);

    // Burning vehicles stop, release their AI/parking reservations, and become towable wrecks.
    for (const car of this.cars) {
      if (!car.mesh.userData.damage) continue;
      const detonated = updateVehicleDamage(car.mesh, dt, car.manual !== 'driving');
      if ((vehicleBurning(car.mesh) || vehicleDestroyed(car.mesh)) && car.wreckedAt === undefined) {
        this.release(car); car.manual = 'parked'; car.v = 0; car.wreckedAt = this.time;
        if (this.riding === car) this.riding = null;
      }
      if (detonated) this.onVehicleExplosion?.(car.mesh);
    }

    // Light bars: sirens flash on the way out (or when rushing to an emergency), work beacons whenever out.
    for (const car of this.cars) {
      const sv = car.service;
      if (!sv || !sv.flashers.length) continue;
      const emergency = SERVICE_PROFILES[sv.kind].emergency || Boolean(sv.emergencyId);
      const on = emergency ? !sv.returning : true;
      const tick = Math.floor(this.time * (emergency ? 7 : 2.5) + car.id);
      sv.flashers.forEach((m, i) => {
        m.emissiveIntensity = on && (tick + i) % 2 === 0 ? 2.2 : 0.15;
      });
    }
  }

  /**
   * Call last before drawing each frame, paused or not. Ordinary cars are drawn
   * in batches; a car with a driver, a job or a dent is drawn by itself, and
   * so is a motorbike with its rider (one standing empty is batched).
   */
  prepareDraw(camera: THREE.Camera): void {
    this.lights.prepareDraw(camera);
    this.batches.begin(camera);
    for (const car of this.cars) {
      // Everyone on the road has a driver; parked and player-driven cars stand empty, and so does
      // a service vehicle or a building crew's pickup while its crew are out at work.
      const onSite = car.constructionTrip && !['claiming', 'driving', 'returning'].includes(car.constructionTrip.phase);
      const occupied = car.leaving < 0 && (car.ferry === 'driving' || !car.manual && !car.lotSlot && !onSite
        && !car.service?.parkedInBay && !car.service?.crew);
      if (!car.handedOff && syncCarOccupants(car.mesh, car.id, occupied)) this.batches.release(car.mesh);
      if (car.manual === 'driving') {
        // The player's controller holds the mesh.
        this.batches.release(car.mesh);
      } else if (!car.service && !car.kawasaki && !(isMotorcycleModel(car.mesh.userData.vehicleModel) && car.mesh.userData.hasRider?.()) && car.mesh.userData.vehicleModel && car.mesh.userData.vehicleModel !== 'police'
        && !car.mesh.userData.damage && !vehicleDoorsInUse(car.mesh)) {
        this.batches.add(car.mesh);
      } else {
        this.batches.release(car.mesh);
        if (!car.mesh.parent) this.scene.add(car.mesh);
      }
    }
    this.batches.end();

    this.lamps.begin();
    for (const car of this.cars) {
      if (car.handedOff || car.leaving >= 0 || car.manual === 'parked') continue;
      const state = car.manual === 'driving' ? (car.mesh.userData.lamps as LampState | undefined) : car.lamps;
      this.lamps.add(car.mesh, state ?? LAMPS_OFF, isMotorcycleModel(car.mesh.userData.vehicleModel));
    }
    this.lamps.end();
  }

  /** Brake lamps when slowing or held at a stop; turn signals ahead of a turn; hazards on a wreck. */
  private updateLamps(car: Car, dt: number): void {
    if (car.manual) {
      car.lampV = undefined;
      return;
    }
    const lamps = car.lamps ??= { brake: false, left: false, right: false };
    if (car.knock || car.wreckedAt !== undefined) {
      lamps.brake = false;
      lamps.left = lamps.right = true;
      return;
    }
    const prev = car.lampV ?? car.v;
    car.lampV = car.v;
    const slowing = dt > 0 && (prev - car.v) / dt > BRAKE_LAMP_DECEL;
    const held = car.v < 0.02 && car.age > 0.5;
    car.brakeHold = slowing || held ? BRAKE_LAMP_HOLD : Math.max(0, (car.brakeHold ?? 0) - dt);
    lamps.brake = car.brakeHold > 0;

    lamps.left = lamps.right = false;
    const e = car.path.events[car.ev];
    if (e && e.inDir !== e.outDir && e.sEntry - car.s < SIGNAL_AHEAD) {
      // Heading (DX, DZ) turns to its left when the new heading points along (DZ, -DX).
      const cross = DX[e.outDir] * DZ[e.inDir] - DZ[e.outDir] * DX[e.inDir];
      // A U-turn has no side by the sum; it swings across the road, to the left.
      if (cross >= 0) lamps.left = true;
      else lamps.right = true;
    }
  }

  // ── Network ───────────────────────────────────────────────

  private syncNetwork(state: CityState, dt: number): void {
    this.endpointAge += dt;
    const buildings = state.buildings;
    const nextFleetSig = fleetSignature(buildings);
    const fleetChanged = nextFleetSig !== this.fleetSig;
    const changed = buildings !== this.lastBuildings || buildings.length !== this.lastBuildingCount || state.updatedAt !== this.lastCityUpdate || fleetChanged;
    if (!changed && this.network && this.endpointAge < 5) return;
    this.lastBuildings = buildings;
    this.lastBuildingCount = buildings.length;
    this.lastCityUpdate = state.updatedAt;
    this.fleetSig = nextFleetSig;
    this.endpointAge = 0;

    const sig = roadSignature(buildings);
    if (sig === this.roadSig && this.network) {
      // Lots changed (zones grew, buildings placed): refresh trip ends only.
      this.network.setEndpoints(buildings);
      this.refreshDepots(this.network, buildings);
      return;
    }
    this.roadSig = sig;
    const net = new RoadNetwork(buildings, state.grid.length);
    this.network = net;
    this.lights.rebuild(net.junctions);
    this.signalAt.clear();
    for (const j of net.junctions) {
      if (j.control !== 'signal') continue;
      for (const t of j.tiles) this.signalAt.set(`${t.x},${t.z}`, j);
    }
    this.refreshDepots(net, buildings);

    // Keep cars whose remaining route still exists; the rest pull away.
    for (const car of this.cars) {
      // On a parking lot with its road behind it, a car just goes on to its bay.
      if (car.manual || (car.parking?.way === 'in' && this.onLot(car))) continue;
      const current = this.currentStep(car);
      const tiles = car.tiles.map(t => {
        if (!t) return null;
        const nt = net.tileAt(t.x, t.z);
        return nt && nt.building === t.building ? nt : null;
      });
      const edited=car.roadEditPending || car.tiles.some((old,i)=>i>=current && old?.freeformSegments
        && (!tiles[i] || tiles[i]!.geometryKey!==old.geometryKey || tiles[i]!.building!==old.building));
      if(edited && car.leaving<0 && !car.lotSlot) {
        car.path.events=[];car.permitted=false;car.movement=null;
        if(!this.replanEditedRoad(car,net)) { car.roadEditPending=true;car.routeInvalid=true;car.roadRetryAt=this.time+.5; }
        continue;
      }
      car.tiles = tiles;
      car.ev = 0;
      car.permitted = false;
      car.movement = null;
      if (tiles.some((t, i) => i >= current && !t)) {
        car.path.events = [];
        car.routeInvalid = true;
        car.departurePlanned = false;
        car.garage = undefined;
        this.requestRetirement(car);
        continue;
      }
      car.path.events = net.computeEvents(car.path, tiles, car.dirs, car.finalDir);
      if(car.freight)car.freight.topology=net;
    }
  }

  /** Locate the edited lane locally; never relocate a physical vehicle to a tile midpoint. */
  private nearbyRoads(net: RoadNetwork, x:number, z:number): Tile[] {
    return net.tiles.filter(t=>t.connected&&t.links&&Math.hypot(t.x+.5-x,t.z+.5-z)<4)
      .map(tile=>({tile,distance:tile.freeformSegments?projectOnFreeform({x,z},tile.freeformSegments)?.distance??Infinity:Math.hypot(tile.x+.5-x,tile.z+.5-z)}))
      .filter(c=>c.distance<=3).sort((a,b)=>a.distance-b.distance||a.tile.idx-b.tile.idx).map(c=>c.tile);
  }

  /** Preserve the trip end and vehicle identity, replacing only its remaining driving path. */
  private replanEditedRoad(car:Car,net:RoadNetwork):boolean {
    if(car.manual || car.leaving>=0 || car.lotSlot)return false;
    const current=this.currentStep(car),old=car.tiles[current],last=car.tiles.at(-1);
    if(!last)return false;
    const goals=this.nearbyRoads(net,last.x+.5,last.z+.5).slice(0,8);
    const pref=old?net.lanePreference(old,car.dirs[current]??car.finalDir,car.x,car.z):0;
    const heading=Math.abs(Math.cos(car.yaw))>=Math.abs(Math.sin(car.yaw))?(Math.cos(car.yaw)>=0?0:2):(Math.sin(car.yaw)<=0?1:3);
    for(const from of this.nearbyRoads(net,car.x,car.z).slice(0,8))for(const goal of goals) {
      if(goal===from)continue;
      const steps=net.findRoute(from,[heading],{tile:goal,exitDir:car.exiting?car.finalDir:-1},car);
      if(!steps || steps.length<2)continue;
      const raw=net.buildPath({steps,entering:false,exitDir:car.exiting?car.finalDir:-1},pref);
      const joined=rejoinPath(raw,car);if(!joined)continue;
      const remaining=steps.slice(joined.startStep),path=joined.path;
      if(car.service)for(let i=0;i<path.speed.length;i++)path.speed[i]*=SERVICE_PROFILES[car.service.kind].speed;
      const garage=this.depots.get(car.garage??(car.service?.returning?car.service.home:''));
      if(garage&&!this.appendDriveway(path,garage,remaining.at(-1)!.dir,DRIVEWAY_SPEED))continue;
      path.events=net.computeEvents(path,remaining.map(s=>s.tile),remaining.map(s=>s.dir),car.exiting?car.finalDir:remaining.at(-1)!.dir);
      const finalDir=car.finalDir;
      this.continueFromHere(car,path,remaining.map(s=>s.tile),remaining.map(s=>s.dir));
      if(car.exiting)car.finalDir=finalDir;
      car.roadRejoinUntil=joined.joinLength;car.roadRetryAt=undefined;
      if(car.freight)car.freight.topology=net;
      return true;
    }
    return false;
  }

  private currentStep(car: Car): number {
    const { stepS } = car.path;
    let i = 0;
    while (i + 1 < stepS.length && stepS[i + 1] <= car.s) i++;
    return i;
  }

  // ── Population ────────────────────────────────────────────

  private adjustCarCount(net: RoadNetwork, dt: number): void {
    const desired = Math.min(this.maxCarLimit, Math.floor(net.connectedCount * CARS_PER_ROAD * this.trafficFactor)
      + Math.ceil((this.commuters?.total ?? 0) / COMMUTERS_PER_CAR));
    let active = 0, present = 0;
    for (const car of this.cars) {
      if (car.service || car.constructionTrip || car.freight || car.leaving >= 0 || car.lotSlot || car.ferry) continue;
      present++;
      if (!car.retiring) active++;
    }

    for (let i = this.cars.length - 1; i >= 0 && active > desired; i--) {
      if (this.cars[i].leaving < 0 && !this.cars[i].manual && !this.cars[i].retiring && !this.cars[i].roadEditPending && !this.cars[i].service && !this.cars[i].constructionTrip && !this.cars[i].freight && this.cars[i] !== this.riding) {
        this.requestRetirement(this.cars[i]);
        active--;
      }
    }

    this.spawnCooldown -= dt;
    while (this.expected.length && this.expected[0] <= this.time) this.expected.shift();
    if (present + this.expected.length >= desired || this.spawnCooldown > 0) return;
    this.spawnCooldown = 0.1;
    // Much of the traffic sets out from parking lots, the more the fuller they are.
    if (Math.random() < this.parkedShare() && this.leaveParking(net)) return;
    const car = this.spawnCar(net);
    if (car) this.cars.push(car);
  }

  private ensurePickupModel(): void {
    if (this.pickupStatus !== 'idle') return;
    this.pickupStatus = 'loading';
    void loadPickupTruck().then(() => {
      this.pickupStatus = 'ready';
      for (const car of this.cars) {
        if (car.constructionTrip && !['claiming', 'driving'].includes(car.constructionTrip.phase)) continue;
        if (car.pickupColor === undefined || car.mesh.name === 'chevrolet-pickup') continue;
        // An era construction vehicle (cart, sledge, lorry) is not the contractor pickup.
        if (car.constructionTrip && car.mesh.userData.eraServiceSource && car.mesh.userData.eraServiceSource !== 'modern') continue;
        const mesh = createPickupTruck(car.pickupColor, createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.pickupStatus = 'failed';
      console.warn('Pickup model unavailable; using the remaining imported fleet.', error);
    });
  }

  private ensureCheetahModel(): void {
    if (this.cheetahStatus !== 'idle') return;
    this.cheetahStatus = 'loading';
    void loadCheetah().then(() => {
      this.cheetahStatus = 'ready';
      for (const car of this.cars) {
        if (car.cheetahColor === undefined || car.mesh.name === 'generic-supercar-cheetah') continue;
        const mesh = createCheetah(car.cheetahColor, createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.cheetahStatus = 'failed';
      console.warn('Cheetah model unavailable; using the remaining imported fleet.', error);
    });
  }

  private ensureMiniModel(): void {
    if (this.miniStatus !== 'idle') return;
    this.miniStatus = 'loading';
    void loadMiniCountryman().then(() => {
      this.miniStatus = 'ready';
      for (const car of this.cars) {
        if (car.miniColor === undefined || car.mesh.name === 'mini-countryman-jcw') continue;
        const mesh = createMiniCountryman(car.miniColor, createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.miniStatus = 'failed';
      console.warn('Mini Countryman model unavailable; using the remaining imported fleet.', error);
    });
  }

  private ensureCivicModel(): void {
    if (this.civicStatus !== 'idle') return;
    this.civicStatus = 'loading';
    void loadCivic().then(() => {
      this.civicStatus = 'ready';
      for (const car of this.cars) {
        if (car.civicColor === undefined || car.mesh.name === 'honda-civic-dx') continue;
        const mesh = createCivic(car.civicColor, createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.civicStatus = 'failed';
      console.warn('Civic model unavailable; using the remaining imported fleet.', error);
    });
  }

  private ensureFiestaModel(): void {
    if (this.fiestaStatus !== 'idle') return;
    this.fiestaStatus = 'loading';
    void loadFiesta().then(() => {
      this.fiestaStatus = 'ready';
      for (const car of this.cars) {
        if (car.fiestaColor === undefined || car.mesh.name === 'ford-fiesta-zetec-s') continue;
        const mesh = createFiesta(car.fiestaColor, createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.fiestaStatus = 'failed';
      console.warn('Fiesta model unavailable; using the remaining imported fleet.', error);
    });
  }

  private ensureKansaiModel(): void {
    if (this.kansaiStatus !== 'idle') return;
    this.kansaiStatus = 'loading';
    void loadKansaiSpirit().then(() => {
      this.kansaiStatus = 'ready';
      for (const car of this.cars) {
        if (car.kansaiColor === undefined || car.mesh.name === 'kansai-spirit-30-tdi') continue;
        const mesh = createKansaiSpirit(car.kansaiColor, createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.kansaiStatus = 'failed';
      console.warn('Kansai Spirit model unavailable; using the remaining imported fleet.', error);
    });
  }

  private ensureKawasakiModel(): void {
    if (this.kawasakiStatus !== 'idle') return;
    this.kawasakiStatus = 'loading';
    void loadKawasakiNinja().then(() => {
      this.kawasakiStatus = 'ready';
      for (const car of this.cars) {
        if (!car.kawasaki || car.mesh.name === 'kawasaki-ninja-zx10r-2007') continue;
        const mesh = createKawasakiNinja(createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.kawasakiStatus = 'failed';
      console.warn('Kawasaki Ninja model unavailable; using the remaining imported fleet.', error);
    });
  }

  private ensureRidgebackModel(): void {
    if (this.ridgebackStatus !== 'idle') return;
    this.ridgebackStatus = 'loading';
    void loadRidgeback().then(() => {
      this.ridgebackStatus = 'ready';
      for (const car of this.cars) {
        if (!car.ridgeback || car.mesh.name === 'ridgeback-1200') continue;
        const mesh = createRidgeback(createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.ridgebackStatus = 'failed';
      console.warn('Ridgeback model unavailable; using the remaining imported fleet.', error);
    });
  }

  private ensureLonghaulModel(): void {
    if (this.longhaulStatus !== 'idle') return;
    this.longhaulStatus = 'loading';
    void loadLonghaul().then(() => {
      this.longhaulStatus = 'ready';
      for (const car of this.cars) {
        if (!car.longhaul || car.mesh.name === 'longhaul-121') continue;
        const mesh = createLonghaul(createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        mesh.scale.copy(car.mesh.scale);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.longhaulStatus = 'failed';
      console.warn('Longhaul model unavailable; using the remaining imported fleet.', error);
    });
  }

  /** Tractors only ever stand parked: a farm's yard is filled on a refresh after the model arrives. */
  private ensureTractorModel(): void {
    if (this.tractorStatus !== 'idle') return;
    this.tractorStatus = 'loading';
    void loadTractor().then(() => {
      this.tractorStatus = 'ready';
    }).catch(error => {
      this.tractorStatus = 'failed';
      console.warn('Tractor model unavailable; farm yards stay empty.', error);
    });
  }

  private ensureDafTruckModel(): void {
    if (this.dafTruckStatus !== 'idle') return;
    this.dafTruckStatus = 'loading';
    void loadDafTruck().then(() => {
      this.dafTruckStatus = 'ready';
      for (const car of this.cars) {
        if (!car.dafTruck || car.mesh.name === 'daf-xf-2013') continue;
        const mesh = createDafTruck(createContactShadow)!;
        mesh.position.copy(car.mesh.position);
        mesh.quaternion.copy(car.mesh.quaternion);
        this.scene.remove(car.mesh); disposeCarMesh(car.mesh);
        car.mesh = mesh; this.scene.add(mesh);
      }
    }).catch(error => {
      this.dafTruckStatus = 'failed';
      console.warn('DAF XF model unavailable; using the remaining imported fleet.', error);
    });
  }

  // ── Parking lots ──────────────────────────────────────────

  /**
   * Fills every parking lot's stalls with real, boardable cars of the ambient
   * fleet, and stands a tractor in every working crop farm's yard. A stall or
   * yard the player drove out of stays empty; a removed lot or farm takes its
   * still-parked vehicle with it.
   */
  private syncParkingLots(state: CityState, dt: number): void {
    this.parkingAge += dt;
    const buildings = state.buildings;
    if (buildings === this.parkingBuildings && this.parkingAge < PARKING_REFRESH_SECONDS) return;
    this.parkingBuildings = buildings;
    this.parkingAge = 0;

    const slots = new Map<string, ParkingSlot>();
    let roads: RoadMap | undefined;
    for (const b of buildings) {
      const own = b.type === BuildingType.ZONE_AGRICULTURE ? tractorSlots(b)
        : b.type === BuildingType.POLICE_STATION ? policeSlots(b, roads ??= indexRoads(buildings))
        : b.type === BuildingType.MIL_BARRACKS ? tankSlots(b) : [];
      for (const slot of own) slots.set(slot.key, slot);
    }
    const parking = buildings.filter(b => b.type === BuildingType.PARKING);
    this.parkingSites = [];
    if (parking.length && !hasParkingStructure()) {
      for (const lot of layoutParkingLots(parking, roads ??= indexRoads(buildings))) {
        const bays = parkingSlots(lot);
        for (const slot of bays) slots.set(slot.key, slot);
        this.parkingSites.push({ lot, bays });
      }
    }
    const lotIds = new Set([...slots.values()].map(slot => slot.lotId));
    for (const b of parking) lotIds.add(b.id);
    // Building ids may themselves contain ':' or '#', so the lot id is stored, never parsed.
    for (const [key, lotId] of this.takenStalls) {
      if (!lotIds.has(lotId)) this.takenStalls.delete(key);
    }

    const filled = new Set<string>();
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      if (car.parking && !slots.has(car.parking.slot)) {
        // Its lot was laid out anew or removed: on the road it goes elsewhere, on the lot it goes with it.
        if (this.onLot(car)) {
          if (car === this.riding) this.riding = null;
          this.removeMesh(car);
          this.cars.splice(i, 1);
          continue;
        }
        car.parking = undefined;
        if (!this.extendRide(car, true)) { car.routeInvalid = true; this.requestRetirement(car); }
      }
      if (!car.lotSlot) continue;
      if (slots.has(car.lotSlot)) {
        filled.add(car.lotSlot);
        continue;
      }
      if (car === this.riding) this.riding = null;
      this.removeMesh(car);
      this.cars.splice(i, 1);
    }

    for (const slot of slots.values()) {
      if (slot.empty || filled.has(slot.key) || this.takenStalls.has(slot.key)) continue;
      // Something (the player's own car, say) already stands in the bay.
      if (this.isOccupied(slot.x, slot.z, 0.12)) continue;
      const car = this.createParkedCar(slot);
      if (car) this.cars.push(car);
    }
  }

  // ── Parking trips ─────────────────────────────────────────

  /** Whether a car driving to or from a bay is off the road, on the lot. */
  private onLot(car: Car): boolean {
    const p = car.parking;
    return !!p && (p.way === 'in' ? car.s >= p.edgeS : car.s < p.edgeS);
  }

  /** Lots stand a little above the road: cars climb on over their own length. */
  private lotRise(car: Car): number {
    const p = car.parking;
    if (!p) return 0;
    const inside = p.way === 'in' ? car.s - p.edgeS : p.edgeS - car.s;
    return (LOT_CAR_Y - CAR_Y) * THREE.MathUtils.clamp(inside / 0.2, 0, 1);
  }

  /** How full the town's lots are, 0 to 1. */
  private parkedShare(): number {
    let bays = 0;
    for (const site of this.parkingSites) bays += site.bays.length;
    if (!bays) return 0;
    let parked = 0;
    for (const car of this.cars) if (car.lotSlot && car.manual === 'parked') parked++;
    return Math.min(1, parked / bays);
  }

  /** Whether traffic drives this car into and out of bays: passenger cars that fit one. */
  private usesBays(car: Car): boolean {
    return !car.service && !car.freight && !car.constructionTrip && !car.ferry && !car.dafTruck && !car.kawasaki
      && !car.mesh.userData.hasRider && !draftOfMesh(car.mesh) && !articulatedRigOf(car.mesh)
      && bodyExtents(car.mesh).halfLength <= MAX_BAY_CAR;
  }

  /** The road an entrance opens onto, when cars can turn in and out there. */
  private gateTile(net: RoadNetwork, gate: DepotDriveway): Tile | null {
    const tile = net.tileAt(gate.roadX, gate.roadZ);
    return tile?.connected && !tile.roundabout && !tile.junction && !tile.railCrossing && !tile.freeformSegments && tile.links ? tile : null;
  }

  /** At the end of a trip: on to a free bay somewhere, when there is one to drive to. */
  private headForParking(car: Car): boolean {
    const net = this.network, last = car.tiles[car.tiles.length - 1];
    const from = last && net?.tileAt(last.x, last.z);
    if (!net || !from || car.retiring || car === this.riding || !this.parkingSites.length || !this.usesBays(car)) return false;
    if (Math.random() > PARK_SHARE * (1 - this.parkedShare() * 0.7)) return false;
    const held = new Set<string>();
    for (const other of this.cars) {
      if (other.lotSlot) held.add(other.lotSlot);
      if (other.parking) held.add(other.parking.slot);
    }
    const dir = car.dirs[car.dirs.length - 1] ?? car.finalDir;
    for (let attempt = 0; attempt < 5; attempt++) {
      const site = pick(this.parkingSites);
      if (!site.lot.entrances.length) continue;
      const slot = pick(site.bays), gate = pick(site.lot.entrances), tile = this.gateTile(net, gate);
      if (!tile || held.has(slot.key) || this.isOccupied(slot.x, slot.z, 0.14)) continue;
      const route = routeIn(site.lot, gate, slot.bay!);
      // Only where it can also get out again.
      if (!route || !routeOut(site.lot, gate, slot.bay!, false)) continue;
      const trip = this.planTrip(net, from, [dir], tile, car);
      if (!trip || !this.appendLotRoute(trip.path, route, tile, gate, trip.steps[trip.steps.length - 1].dir)) continue;
      const { path, steps } = trip;
      this.continueFromHere(car, path, steps.map(st => st.tile), steps.map(st => st.dir));
      car.exiting = car.entering = false;
      car.garage = undefined; car.departurePlanned = false;
      car.parking = {
        way: 'in', slot: slot.key, lotId: slot.lotId, lot: site.lot, gate,
        edgeS: this.edgeOf(path, gate, 'in'), holdS: path.turnS!, reverseS: 0,
      };
      return true;
    }
    return false;
  }

  /** Turns a road path in at an entrance and on along `route`. */
  private appendLotRoute(path: Path, route: LotRoute, tile: Tile, gate: DepotDriveway, dir: number): boolean {
    const [mouthX, mouthZ] = gatePoint(gate, true, 0), [portalX, portalZ] = gatePoint(gate, true, GATE_DEPTH - 0.04);
    const [bayX, bayZ] = gatePoint(gate, true, GATE_DEPTH);
    const depot: Depot = {
      id: gate.buildingId, kind: 'taxi', fleet: 0, standby: false, tile, side: gate.side,
      mouthX, mouthZ, portalX, portalZ, bayX, bayZ, next: 0,
    };
    if (!this.appendDriveway(path, depot, dir, DRIVEWAY_SPEED)) return false;
    appendPoints(path, route.points, LOT_SPEED);
    return true;
  }

  /** Path distance at which a path crosses the lot's edge at an entrance. */
  private edgeOf(path: Path, gate: DepotDriveway, way: 'in' | 'out'): number {
    const dx = DX[gate.side], dz = DZ[gate.side];
    const depth = (k: number) => (path.xs[k] - gate.mouthX) * dx + (path.zs[k] - gate.mouthZ) * dz;
    if (way === 'in') {
      for (let k = path.xs.length - 1; k > 0; k--) if (depth(k - 1) <= 0 && depth(k) > 0) return path.ss[k - 1] + (path.ss[k] - path.ss[k - 1]) * (-depth(k - 1) / (depth(k) - depth(k - 1)));
      return path.length;
    }
    for (let k = 1; k < path.xs.length; k++) if (depth(k - 1) > 1e-6 && depth(k) <= 1e-6) return path.ss[k];
    return 0;
  }

  /** The end of the way in: the car stands in its bay like any other, free to board. */
  private parkInBay(car: Car, trip: ParkingTrip): void {
    car.v = 0;
    car.parking = undefined;
    car.retiring = car.exiting = car.entering = car.departurePlanned = false;
    car.lotSlot = trip.slot;
    car.lotId = trip.lotId;
    car.manual = 'parked';
    car.parkedAt = this.time;
    car.leader = null;
    car.tiles = []; car.dirs = [];
    car.path = { xs: [car.x, car.x], zs: [car.z, car.z], ss: [0, 0], speed: [0, 0], stepS: [0], length: 0, events: [] };
    car.s = car.seg = car.ev = 0;
    placeOnGround(car.mesh, car.x, car.z, car.yaw, LOT_CAR_Y, CAR_REACH);
  }

  /** Sends a parked car out into the traffic; false when none can go right now. */
  private leaveParking(net: RoadNetwork): boolean {
    const bays = new Map<string, { lot: ParkingLot; slot: ParkingSlot }>();
    for (const { lot, bays: slots } of this.parkingSites) if (lot.entrances.length) for (const slot of slots) bays.set(slot.key, { lot, slot });
    const ready = this.cars.filter(car => car.lotSlot && car.manual === 'parked' && bays.has(car.lotSlot) && car !== this.riding
      && !car.knock && car.age > 3 && this.time - (car.parkedAt ?? -Infinity) > PARKED_SECONDS
      && this.pedestrian?.boarding !== car.mesh && !vehicleDoorsInUse(car.mesh) && this.usesBays(car));
    // Cars that came by road are on errands; the rest mostly stay.
    const visitors = ready.filter(car => car.parkedAt !== undefined);
    for (let attempt = 0; attempt < 4 && ready.length; attempt++) {
      const car = pick(visitors.length && Math.random() < 0.5 ? visitors : ready), { lot, slot } = bays.get(car.lotSlot!)!;
      // A few cars at a time have room to pass each other.
      let moving = 0;
      for (const other of this.cars) if (other.parking && lot.cells.some(cell => cell.id === other.parking!.lotId)
        && (this.onLot(other) || other.parking.edgeS - other.s < 1.5)) moving++;
      if (moving >= 1 + Math.floor(lot.bays.length / 40)) continue;
      const gate = pick(lot.entrances), tile = this.gateTile(net, gate);
      const noseOut = Math.cos(car.yaw) * slot.bay!.out[0] - Math.sin(car.yaw) * slot.bay!.out[1] > 0;
      const route = tile && routeOut(lot, gate, slot.bay!, noseOut);
      if (!route) continue;
      // It sets off from where it stopped, which is never quite the middle of the bay.
      route.points[0] = [car.x, car.z];
      // Nobody in the aisle behind, nor right where it pulls out.
      const clear = route.points.slice(0, route.reverse + 12).every(([x, z]) => !this.cars.some(other =>
        other !== car && !other.lotSlot && (other.x - x) ** 2 + (other.z - z) ** 2 < 0.4 ** 2)
        && !(this.player && (this.player.x - x) ** 2 + (this.player.z - z) ** 2 < 0.4 ** 2));
      if (!clear) continue;

      const away = net.exits.length > 0 && Math.random() < (this.commuters ? leavingChance(this.commuters) : 0.2);
      const exit = away ? this.pickGate(net.exits, 'exit') : null;
      if (!exit && !net.endpoints.length) continue;
      const goal = exit ? { tile: exit.tile, exitDir: exit.dir } : { tile: pick(net.endpoints), exitDir: -1 };
      if (goal.tile === tile) continue;
      const steps = net.findRoute(tile, [0, 1, 2, 3], goal);
      if (!steps || steps.length < 2) continue;
      steps[0] = { tile: steps[0].tile, dir: steps[1].dir };
      const path = net.buildPath({ steps, entering: false, exitDir: goal.exitDir }, Math.random() < 0.5 ? 0 : 1);
      if (path.xs.length < 2 || !this.prependLotRoute(path, route, gate, steps[0].dir)) continue;

      const { lotId } = car;
      this.takenStalls.set(slot.key, lotId!);
      car.lotSlot = car.lotId = car.manual = undefined;
      car.leaving = -1; car.retiring = false;
      this.setPath(car, path, steps.map(st => st.tile), steps.map(st => st.dir));
      car.exiting = goal.exitDir >= 0; car.entering = false;
      if (car.exiting) car.finalDir = goal.exitDir;
      car.garage = undefined; car.departurePlanned = false; car.ghost = 0;
      const edgeS = this.edgeOf(path, gate, 'out');
      car.parking = {
        way: 'out', slot: slot.key, lotId: lotId!, lot, gate, edgeS, holdS: edgeS,
        reverseS: route.reverse ? this.distanceAt(path, route.points[route.reverse], edgeS) : 0,
      };
      return true;
    }
    return false;
  }

  /** Distance along a path, before `until`, of the corner nearest a point. */
  private distanceAt(path: Path, [x, z]: LotRoute['points'][number], until: number): number {
    let best = 0, nearest = Infinity;
    for (let k = 0; k < path.xs.length && path.ss[k] <= until; k++) {
      const d = Math.hypot(path.xs[k] - x, path.zs[k] - z);
      if (d < nearest) { nearest = d; best = path.ss[k]; }
    }
    return best;
  }

  /** Starts a road path at a bay: out along `route`, and round into the lane it travels in. */
  private prependLotRoute(path: Path, route: LotRoute, gate: DepotDriveway, dir: number): boolean {
    const dx = DX[dir], dz = DZ[dir], [edgeX, edgeZ] = route.points[route.points.length - 1];
    const along = (k: number) => (path.xs[k] - edgeX) * dx + (path.zs[k] - edgeZ) * dz;
    let k = 0;
    while (k < path.xs.length - 1 && along(k + 1) < LOT_MERGE) k++;
    if (k >= path.xs.length - 1) return false;
    const a = along(k), b = along(k + 1), t = Math.max(0, (LOT_MERGE - a) / (b - a || 1));
    const cut = path.ss[k] + (path.ss[k + 1] - path.ss[k]) * t;
    if (path.events.length && path.events[0].sEntry < cut) return false;
    const join: [number, number] = [path.xs[k] + (path.xs[k + 1] - path.xs[k]) * t, path.zs[k] + (path.zs[k + 1] - path.zs[k]) * t];
    // Round the corner where the way out meets the lane.
    const ox = -DX[gate.side], oz = -DZ[gate.side], across = (join[0] - edgeX) * ox + (join[1] - edgeZ) * oz;
    if (across < 0.1) return false;
    path.xs = [join[0], ...path.xs.slice(k + 1)];
    path.zs = [join[1], ...path.zs.slice(k + 1)];
    path.ss = [0, ...path.ss.slice(k + 1).map(s => s - cut)];
    path.speed = path.speed.slice(k);
    path.stepS = path.stepS.map(s => Math.max(0, s - cut));
    path.length -= cut;
    for (const e of path.events) { e.sEntry -= cut; e.sExit -= cut; }
    const corner: [number, number] = [edgeX + ox * across, edgeZ + oz * across], r = Math.min(across, LOT_MERGE) * 0.95;
    const turn: [number, number][] = [];
    for (let i = 0; i < 10; i++) {
      const s = i / 10, u = (1 - s) ** 2 * r, v = s * s * r;
      turn.push([corner[0] - ox * u + dx * v, corner[1] - oz * u + dz * v]);
    }
    prependPoints(path, turn, DRIVEWAY_SPEED * 0.65);
    const out = route.points.slice(0, route.points.length), reverse = route.reverse;
    prependPoints(path, out.slice(reverse), LOT_SPEED);
    if (reverse) {
      // Nearly stopped where it changes gear.
      const end = out[reverse], before = out[reverse - 1], length = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1;
      const slow: [number, number] = [end[0] + (before[0] - end[0]) * Math.min(0.5, 0.02 / length), end[1] + (before[1] - end[1]) * Math.min(0.5, 0.02 / length)];
      prependPoints(path, [slow], GEAR_CHANGE_SPEED);
      prependPoints(path, out.slice(0, reverse), LOT_REVERSE_SPEED);
    }
    return true;
  }

  /** Waits for a gap: at the kerb on the way out, and for oncoming cars before turning in across their lane. */
  private giveWayAtLot(car: Car, trip: ParkingTrip): void {
    const dist = trip.holdS - car.s - this.trafficHalfLength(car) * (trip.way === 'out' ? 1 : 0);
    if (dist < -0.05 || dist > 1) return;
    const dx = DX[trip.gate.side], dz = DZ[trip.gate.side];
    const travel = car.dirs[trip.way === 'in' ? car.dirs.length - 1 : 0];
    // On the near side of the road already: turning in crosses nobody.
    if (trip.way === 'in') {
      const [x, z] = positionAt(car.path, trip.holdS, car.seg);
      if ((trip.gate.mouthX - x) * dx + (trip.gate.mouthZ - z) * dz < 0.5) return;
    }
    const roadX = trip.gate.mouthX - dx * 0.5, roadZ = trip.gate.mouthZ - dz * 0.5;
    const patient = trip.waiting !== undefined && this.time - trip.waiting > LOT_PATIENCE;
    const inTheWay = (other: Car): boolean => {
      if (other === car || other.lotSlot || (other.parking && this.onLot(other))) return false;
      const rx = roadX - other.x, rz = roadZ - other.z;
      // Off this road, such as on the lot or the far sidewalk.
      if (Math.abs(rx * dx + rz * dz) > 0.55) return false;
      const hx = Math.cos(other.yaw), hz = -Math.sin(other.yaw), ahead = rx * hx + rz * hz;
      const near = Math.hypot(rx, rz) < 0.5;
      if (trip.way === 'in') return hx * DX[travel] + hz * DZ[travel] < -0.5 && ahead > -0.3 && (near || (!patient && other.v > 0.05 && ahead < Math.max(0.7, other.v * 1.2)));
      return near || (!patient && ahead > 0 && other.v > 0.05 && ahead < Math.max(0.8, other.v * 1.3));
    };
    if (!this.query(roadX, roadZ, 2.6).some(inTheWay) && !(this.player && inTheWay(this.player))) return;
    trip.waiting ??= this.time;
    this.stopAt(car, Math.max(0, dist));
  }

  private createParkedCar(slot: ParkingSlot): Car | null {
    // Passenger cars and motorcycles, including the imported Tripo fleet; no lorries, nor cars too long for a bay.
    const color = CAR_COLORS[Math.floor(slot.roll * CAR_COLORS.length)];
    const parkedModels = [0, 1, 2, 3, 4, 5, RIDGEBACK_SLOT, LONGHAUL_SLOT, ...TRIPO_ROAD_VEHICLES.flatMap((spec, i) => 'long' in spec || !hasExtraModel(spec.id) ? [] : [10 + i])];
    const first = Math.floor(slot.roll * parkedModels.length);
    let model = -1;
    let mesh: THREE.Group | null = null;
    if (slot.vehicleId) {
      const spec = getActiveDLCVehicleSpecs().find(spec => spec.id === slot.vehicleId);
      if (spec) mesh = createDLCVehicleMesh(spec, createContactShadow);
    } else if (slot.tractor) {
      this.ensureTractorModel();
      mesh = createTractor(createContactShadow);
    } else if (slot.police) {
      // The same cruiser the station sends out, which swaps in its detailed body once loaded.
      mesh = createServiceVehicleMesh('police').group;
    } else if (slot.tank) {
      if (!hasExtraModel('abrams-tank')) return null;
      this.ensureTripoModel('abrams-tank');
      mesh = createTripoVehicle('abrams-tank', createContactShadow);
    }
    for (let i = 0; i < parkedModels.length && !mesh && !slot.tractor && !slot.tank && !slot.vehicleId; i++) {
      model = parkedModels[(first + i) % parkedModels.length];
      mesh = this.createAmbientMesh(model, color, true);
    }
    // Models still loading: try again on the next refresh.
    if (!mesh) return null;
    // DLC cars must never be replaced later by a modern model from the same ambient slot.
    if (mesh.userData.isDlcVehicle) model = -1;
    // A tractor and a cruiser come at their own scale.
    if (!slot.tractor && !slot.police) mesh.scale.setScalar(mesh.userData.trafficScale ?? CAR_SCALE);
    placeOnGround(mesh, slot.x, slot.z, slot.yaw, slot.tractor ? FARM_YARD_Y : slot.tank ? BARRACKS_YARD_Y : LOT_CAR_Y, CAR_REACH);
    this.scene.add(mesh);
    const path: Path = { xs: [slot.x, slot.x], zs: [slot.z, slot.z], ss: [0, 0], speed: [0, 0], stepS: [0], length: 0, events: [] };
    return {
      pickupColor: model === 0 ? color : undefined,
      cheetahColor: model === 1 ? color : undefined,
      miniColor: model === 2 ? color : undefined,
      civicColor: model === 3 ? color : undefined,
      fiestaColor: model === 4 ? color : undefined,
      kansaiColor: model === 5 ? color : undefined,
      ridgeback: model === RIDGEBACK_SLOT,
      longhaul: model === LONGHAUL_SLOT,
      id: this.nextId++,
      mesh,
      tiles: [],
      dirs: [],
      finalDir: 0,
      exiting: false,
      entering: false,
      path,
      s: 0,
      v: 0,
      seg: 0,
      x: slot.x,
      z: slot.z,
      yaw: slot.yaw,
      ev: 0,
      permitted: false,
      movement: null,
      leader: null,
      leaderGap: Infinity,
      controlGap: Infinity,
      ignoreLeader: false,
      waitMemo: 0,
      stuck: 0,
      stuckTotal: 0,
      ghost: 0,
      // Ready to board immediately.
      age: BOARDING_AGE,
      leaving: -1,
      manual: 'parked',
      lotSlot: slot.key,
      lotId: slot.lotId,
    };
  }

  private ensureTripoModel(id: TripoVehicleId): void {
    if (this.tripoStatus.has(id)) return;
    this.tripoStatus.set(id, 'loading');
    void (isTripoBike(id) ? loadTripoBike(id) : loadTripoVehicle(id)).then(() => {
      this.tripoStatus.set(id, 'ready');
    }).catch(error => {
      this.tripoStatus.set(id, 'failed');
      console.warn(`Could not load ${id}`, error);
    });
  }

  private createAmbientMesh(slot: number, color: number, parked = false): THREE.Group | null {
    if (isExclusiveCultureVehicleMode()) {
      const dlcSpecs = getActiveDLCVehicleSpecs();
      if (!dlcSpecs.length) return null;
      // One bay is 4.8 m deep: keep heavy convoy vehicles out when the era has passenger cars.
      const passengerCars = parked ? dlcSpecs.filter(spec => spec.lengthMeters !== undefined && spec.lengthMeters <= 4.8) : [];
      const pool = passengerCars.length ? passengerCars : dlcSpecs;
      return createDLCVehicleMesh(pool[slot % pool.length], createContactShadow);
    }
    const tripo = TRIPO_ROAD_VEHICLES[slot - 10];
    if (tripo) {
      const bike = isTripoBike(tripo.id) ? tripo.id : null;
      this.ensureTripoModel(tripo.id);
      return bike ? createTripoBike(bike, createContactShadow, { riderless: parked, onStand: parked })
        : createTripoVehicle(tripo.id, createContactShadow);
    }
    switch (slot) {
      case 0: this.ensurePickupModel(); return createPickupTruck(color, createContactShadow);
      case 1: this.ensureCheetahModel(); return createCheetah(color, createContactShadow);
      case 2: this.ensureMiniModel(); return createMiniCountryman(color, createContactShadow);
      case 3: this.ensureCivicModel(); return createCivic(color, createContactShadow);
      case 4: this.ensureFiestaModel(); return createFiesta(color, createContactShadow);
      case 5: this.ensureKansaiModel(); return createKansaiSpirit(color, createContactShadow);
      case 6: this.ensureKawasakiModel(); return createKawasakiNinja(createContactShadow);
      case RIDGEBACK_SLOT: this.ensureRidgebackModel(); return createRidgeback(createContactShadow, { riderless: parked, onStand: parked });
      case LONGHAUL_SLOT: this.ensureLonghaulModel(); return createLonghaul(createContactShadow, { riderless: parked, onStand: parked });
      default: this.ensureDafTruckModel(); return createDafTruck(createContactShadow);
    }
  }

  /**
   * One of the ways in or out of town, the busier with commuters the likelier. On an
   * edge where some roads carry on into the town next door, commuters take those.
   */
  private pickGate(gates: readonly EdgeGate[], way: 'entry' | 'exit'): EdgeGate {
    const flow = this.commuters;
    if (!flow?.total) return pick(gates);
    const roads = gates.map(gate => ({
      gate, heading: way === 'exit' ? gate.dir : gate.dir ^ 2, joined: !!this.border?.joined(gate),
    }));
    return pickWeighted(roads, road => {
      const edge = roads.filter(r => r.heading === road.heading);
      const joined = edge.filter(r => r.joined).length;
      const share = !joined ? 1 / edge.length : road.joined ? 1 / joined : 0;
      return 1 + flow.byHeading[road.heading] * share;
    }).gate;
  }

  private spawnCar(net: RoadNetwork): Car | null {
    // Cars come in through a joined gate only by driving across from the town next door.
    const entries = this.border ? net.entries.filter(gate => !this.border!.joined(gate)) : net.entries;
    if (!net.endpoints.length && !entries.length) return null;

    const flow = this.commuters;
    const through = flow ? THROUGH_SHARE : 0.35;
    let start: Tile;
    let startDirs: number[];
    const entering = entries.length > 0 && (net.endpoints.length === 0
      || Math.random() < (flow ? enteringChance(flow, new Set(entries.map(gate => gate.dir ^ 2))) : 0.3));
    if (entering) {
      const gate = this.pickGate(entries, 'entry');
      start = gate.tile;
      startDirs = [gate.dir];
    } else {
      start = pick(net.endpoints);
      startDirs = [0, 1, 2, 3];
    }

    for (let attempt = 0; attempt < 4; attempt++) {
      let goal: { tile: Tile; exitDir: number };
      const leaveMap = net.exits.length > 0 && (net.endpoints.length === 0 || Math.random() < (entering ? through : flow ? leavingChance(flow) : 0.2));
      if (leaveMap) {
        const gate = this.pickGate(net.exits, 'exit');
        if (gate.tile === start) continue;
        goal = { tile: gate.tile, exitDir: gate.dir };
      } else {
        const tile = pick(net.endpoints);
        if (tile === start) continue;
        if (attempt < 3 && Math.abs(tile.x - start.x) + Math.abs(tile.z - start.z) < 5) continue;
        goal = { tile, exitDir: -1 };
      }

      const steps = net.findRoute(start, startDirs, goal);
      if (!steps || steps.length < 2) continue;
      // Pull out in the direction of travel.
      if (!entering) steps[0] = { tile: steps[0].tile, dir: steps[1].dir };

      const route = { steps, entering, exitDir: goal.exitDir };
      const path = net.buildPath(route, Math.random() < 0.5 ? 0 : 1);
      if (path.xs.length < 2) continue;
      if (this.isOccupied(path.xs[0], path.zs[0], SPAWN_CLEARANCE)) return null;

      const color = pick(CAR_COLORS);
      // When the active culture defines exclusive road vehicles (e.g. Roman chariots/carts),
      // spawn only from that culture's vehicle pool and apply its historical speed factor.
      if (isExclusiveCultureVehicleMode()) {
        const dlcSpecs = getActiveDLCVehicleSpecs();
        if (!dlcSpecs.length) return null;
        let mesh: THREE.Group | null = null;
        let pickedIndex = this.ambientSpawnCount % dlcSpecs.length;
        for (let i = 0; i < dlcSpecs.length; i++) {
          const idx = (this.ambientSpawnCount + i) % dlcSpecs.length;
          mesh = createDLCVehicleMesh(dlcSpecs[idx], createContactShadow);
          if (mesh) { pickedIndex = idx; break; }
        }
        if (!mesh) return null;
        const speedFactor = dlcSpecs[pickedIndex].speedFactor;
        if (speedFactor !== 1) {
          for (let k = 0; k < path.speed.length; k++) path.speed[k] *= speedFactor;
        }
        const extraLength = mesh.userData.trafficScale ? Math.max(0, bodyExtents(mesh).halfLength - HALF) : 0;
        if (extraLength && this.isOccupied(path.xs[0], path.zs[0], SPAWN_CLEARANCE + extraLength)) {
          disposeCarMesh(mesh);
          return null;
        }
        this.ambientSpawnCount = pickedIndex + 1;
        return this.addAmbientCar(mesh, {}, steps, path, goal.exitDir, entering, 0, entering ? path.speed[0] : 0);
      }

      // The fleet contains only detailed imported vehicles.
      const slots = ambientSlots();
      let slot = 0, turn = 0;
      let mesh: THREE.Group | null = null;
      for (let i = 0; i < slots.length; i++) {
        turn = (this.ambientSpawnCount + i) % slots.length;
        mesh = this.createAmbientMesh(slots[turn], color);
        if (mesh) { slot = slots[turn]; break; }
      }
      // Wait for a real model instead of spawning a simple or invisible car.
      if (!mesh) return null;
      const extraLength = mesh.userData.trafficScale ? Math.max(0, bodyExtents(mesh).halfLength - HALF) : 0;
      if (extraLength && this.isOccupied(path.xs[0], path.zs[0], SPAWN_CLEARANCE + extraLength)) {
        disposeCarMesh(mesh);
        return null;
      }
      this.ambientSpawnCount = turn + 1;
      const model: AmbientModel = {
        pickupColor: slot === 0 ? color : undefined,
        cheetahColor: slot === 1 ? color : undefined,
        miniColor: slot === 2 ? color : undefined,
        civicColor: slot === 3 ? color : undefined,
        fiestaColor: slot === 4 ? color : undefined,
        kansaiColor: slot === 5 ? color : undefined,
        kawasaki: slot === 6,
        ridgeback: slot === RIDGEBACK_SLOT,
        longhaul: slot === LONGHAUL_SLOT,
        dafTruck: slot === 7,
      };
      return this.addAmbientCar(mesh, model, steps, path, goal.exitDir, entering, 0, entering ? path.speed[0] : 0);
    }
    return null;
  }

  /** An ambient car on `path`, `s` cells along it; the caller adds it to the traffic. */
  private addAmbientCar(
    mesh: THREE.Group, model: AmbientModel, steps: { tile: Tile; dir: number }[], path: Path,
    exitDir: number, entering: boolean, s: number, v: number,
  ): Car {
    this.scene.add(mesh);
    let seg = 0;
    while (seg < path.ss.length - 2 && path.ss[seg + 1] <= s) seg++;
    const car: Car = {
      ...model,
      id: this.nextId++,
      mesh,
      tiles: steps.map(st => st.tile),
      dirs: steps.map(st => st.dir),
      finalDir: exitDir >= 0 ? exitDir : steps[steps.length - 1].dir,
      exiting: exitDir >= 0,
      entering,
      path,
      s,
      v,
      seg,
      x: path.xs[seg],
      z: path.zs[seg],
      yaw: Math.atan2(-(path.zs[seg + 1] - path.zs[seg]), path.xs[seg + 1] - path.xs[seg]),
      ev: 0,
      permitted: false,
      movement: null,
      leader: null,
      leaderGap: Infinity,
      controlGap: Infinity,
      ignoreLeader: false,
      waitMemo: 0,
      stuck: 0,
      stuckTotal: 0,
      ghost: 0,
      age: 0,
      leaving: -1,
    };
    this.place(car);
    return car;
  }

  /** Whether cars can drive in (`entry`) or out (`exit`) on this edge cell, heading `dir`. */
  hasGate(tileX: number, tileZ: number, dir: number, kind: 'entry' | 'exit'): boolean {
    if (!this.enabled) return false;
    const gates = kind === 'entry' ? this.network?.entries : this.network?.exits;
    return !!gates?.some(g => g.tile.x === tileX && g.tile.z === tileZ && g.dir === dir);
  }

  /**
   * Takes over a car driving in across a border, at the gate on this edge cell
   * heading `dir`, keeping its mesh and speed. False if there is no such gate,
   * or no room, and the town it came from keeps it.
   */
  receive(tileX: number, tileZ: number, dir: number, crossing: CrossingCar): boolean {
    const net = this.network;
    if (!net || !this.enabled) return false;
    const gate = net.entries.find(g => g.tile.x === tileX && g.tile.z === tileZ && g.dir === dir);
    if (!gate) return false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const leaveMap = net.exits.length > 0 && (net.endpoints.length === 0 || Math.random() < (this.commuters ? THROUGH_SHARE : 0.35));
      const goal = leaveMap ? (() => { const g = this.pickGate(net.exits, 'exit'); return { tile: g.tile, exitDir: g.dir }; })()
        : net.endpoints.length ? { tile: pick(net.endpoints), exitDir: -1 } : null;
      if (!goal || goal.tile === gate.tile) continue;
      const steps = net.findRoute(gate.tile, [gate.dir], goal);
      if (!steps || steps.length < 2) continue;
      const route = { steps, entering: true, exitDir: goal.exitDir };
      // The lane the car is in: whichever path meets the edge nearest to it.
      let best: Path | null = null;
      let bestGap = Infinity;
      for (const lane of [0, 1]) {
        const path = net.buildPath(route, lane);
        if (path.xs.length < 3) continue;
        const gap = Math.hypot(path.xs[1] - crossing.x, path.zs[1] - crossing.z);
        if (gap < bestGap) { best = path; bestGap = gap; }
      }
      if (!best) continue;
      if (this.isOccupied(best.xs[1], best.zs[1], HALF)) return false;
      this.cars.push(this.addAmbientCar(crossing.mesh, crossing.model, steps, best, goal.exitDir, true, best.ss[1], crossing.v));
      this.expected.shift();
      return true;
    }
    return false;
  }

  private isOccupied(x: number, z: number, radius: number): boolean {
    const p = this.player;
    if (p && (p.x - x) ** 2 + (p.z - z) ** 2 < (radius + Math.max(0, this.trafficHalfLength(p) - HALF)) ** 2) return true;
    for (const car of this.cars) {
      const clearance = radius + Math.max(0, this.trafficHalfLength(car) - HALF);
      if ((car.x - x) ** 2 + (car.z - z) ** 2 < clearance * clearance) return true;
    }
    return false;
  }

  // ── Service vehicles ──────────────────────────────────────

  /** Finds every service building and the road cell / driveway its vehicles use. */
  private refreshDepots(net: RoadNetwork, buildings: readonly PlacedBuilding[]): void {
    const isUsableRoad = (x: number, z: number): boolean => {
      const t = net.tileAt(x, z);
      return Boolean(t?.connected && !t.roundabout && !t.junction && !t.railCrossing && t.links);
    };
    const next = new Map<string, Depot>();
    const roads = indexRoads(buildings);
    for (const b of buildings) {
      const cfg = SERVICE_FLEETS[b.type];
      if (!cfg) continue;
      const dw = computeDepotDriveway(b, isUsableRoad);
      if (!dw.hasRoad) continue;
      const size = getEffectiveSize(b.type, b.orientation);
      const fit = roadFacingFit({ ...b.position, ...size }, { x: -DX[dw.side], z: -DZ[dw.side] }, roads);
      if (fit) {
        for (const [x, z] of [['mouthX', 'mouthZ'], ['portalX', 'portalZ'], ['bayX', 'bayZ']] as const) {
          const p = roadFitPoint({ x: dw[x], z: dw[z] }, fit); dw[x] = p.x; dw[z] = p.z;
        }
        let closest = Infinity;
        for (const t of roads.values()) {
          if (!t.building.freeformSegments) continue;
          const q = projectOnFreeform({ x: dw.mouthX, z: dw.mouthZ }, t.building.freeformSegments);
          if (q && q.distance < closest && isUsableRoad(Math.floor(q.x), Math.floor(q.z))) {
            closest = q.distance; dw.roadX = Math.floor(q.x); dw.roadZ = Math.floor(q.z);
          }
        }
      }
      const tile = net.tileAt(dw.roadX, dw.roadZ);
      if (!tile) continue;
      const old = this.depots.get(b.id);
      const fleet = getEffectiveFleetSize(b);
      next.set(b.id, {
        id: b.id, kind: cfg.kind, fleet, standby: b.type === BuildingType.TRANS_BUS_DEPOT,
        tile, side: dw.side,
        ...(fit ? { inX: (dw.bayX - dw.portalX) / (Math.hypot(dw.bayX - dw.portalX, dw.bayZ - dw.portalZ) || 1),
          inZ: (dw.bayZ - dw.portalZ) / (Math.hypot(dw.bayX - dw.portalX, dw.bayZ - dw.portalZ) || 1) } : {}),
        mouthX: dw.mouthX, mouthZ: dw.mouthZ,
        portalX: dw.portalX, portalZ: dw.portalZ,
        bayX: dw.bayX, bayZ: dw.bayZ,
        next: old?.next ?? this.time + 1 + Math.random() * 6,
      });
    }
    this.depots = next;

    // If a depot's fleet size was lowered, recall excess non-emergency vehicles cleanly.
    const activeByDepot = new Map<string, Car[]>();
    for (const car of this.cars) {
      // Line buses answer to their line, not to the depot's own fleet size.
      if (car.manual || !car.service || car.service.line || car.leaving >= 0) continue;
      const list = activeByDepot.get(car.service.home) ?? [];
      list.push(car);
      activeByDepot.set(car.service.home, list);
    }
    for (const [depotId, list] of activeByDepot) {
      if(!next.has(depotId) && buildings.some(b=>b.id===depotId))continue;
      const limit = next.get(depotId)?.fleet ?? 0;
      let over = list.length - limit;
      for (let i = list.length - 1; i >= 0 && over > 0; i--) {
        const car = list[i];
        const sv = car.service!;
        if (sv.emergencyId || sv.crew || sv.returning) continue;
        this.sendVehicleHome(car);
        over--;
      }
    }
  }

  /** Live telemetry for a service depot building, used by the building inspector card. */
  getDepotFleetStatus(buildingId: string, state?: CityState | null): DepotFleetStatus {
    if (state) this.syncNetwork(operatingCity(state), 0);
    const depot = this.depots.get(buildingId);
    const vehicles: DepotVehicleStatus[] = [];
    for (const car of this.cars) {
      const sv = car.service;
      if (car.manual || !sv || sv.home !== buildingId || car.leaving >= 0) continue;
      const state: DepotVehicleStatus['state'] = sv.emergencyId || sv.crew
        ? (sv.dwell > 0 ? 'on_scene' : 'responding')
        : sv.returning
          ? 'returning'
          : sv.dwell > 0
            ? 'at_stop'
            : 'patrolling';
      vehicles.push({
        id: car.id,
        kind: sv.kind,
        state,
        emergencyId: sv.emergencyId,
        x: car.x,
        z: car.z,
        stopsLeft: sv.stopsLeft,
      });
    }
    const configuredFleet = depot?.fleet ?? 0;
    return {
      hasRoadAccess: Boolean(depot),
      configuredFleet,
      standbyCount: Math.max(0, configuredFleet - vehicles.length),
      nextDispatchInSec: depot ? Math.max(0, depot.next - this.time) : 0,
      vehicles,
    };
  }

  /** Manually dispatches a standby service vehicle from `buildingId` right away. */
  dispatchDepotVehicle(buildingId: string, state?: CityState | null): boolean {
    if (state) this.syncNetwork(operatingCity(state), 0);
    const net = this.network;
    const depot = this.depots.get(buildingId);
    if (!net || !depot || depot.fleet <= 0) return false;
    let outCount = 0;
    let totalService = 0;
    for (const car of this.cars) {
      if (car.manual || !car.service || car.leaving >= 0) continue;
      totalService++;
      if (car.service.home === buildingId) outCount++;
    }
    if (outCount >= depot.fleet || totalService >= MAX_SERVICE_VEHICLES) return false;
    const car = this.spawnService(net, depot);
    if (!car) return false;
    this.cars.push(car);
    depot.next = this.time + 3 + Math.random() * 5;
    return true;
  }

  /** Recalls all non-emergency patrolling vehicles belonging to `buildingId` back to base. */
  recallDepotVehicles(buildingId: string): number {
    let recalled = 0;
    for (const car of this.cars) {
      const sv = car.service;
      if (car.manual || !sv || sv.home !== buildingId || car.leaving >= 0) continue;
      if (sv.emergencyId || sv.crew || sv.returning) continue;
      if (this.sendVehicleHome(car)) recalled++;
    }
    return recalled;
  }

  private sendVehicleHome(car: Car): boolean {
    if (car.manual) return false;
    const sv = car.service;
    if (!sv || sv.emergencyId || sv.crew || sv.returning || sv.fare) return false;
    if (sv.dwell > 0) {
      sv.stopsLeft = 1;
      sv.dwell = 0.01;
      return true;
    }
    const net = this.network;
    const depot = this.depots.get(sv.home);
    if (!net || !depot) {
      this.requestRetirement(car);
      return true;
    }
    const stepIdx = this.currentStep(car);
    const curTile = car.tiles[stepIdx] ?? net.tileAt(Math.floor(car.x), Math.floor(car.z));
    const curDir = car.dirs[stepIdx] ?? 0;
    if (!curTile) {
      this.requestRetirement(car);
      return true;
    }
    if (curTile === depot.tile) {
      sv.returning = true;
      sv.stopsLeft = 0;
      const path = this.garageEntryPath(car, depot);
      if (path && path.xs.length >= 2) {
        const prevEv = car.path.events[car.ev];
        prevEv?.junction?.waiting.delete(car);
        this.setPath(car, path, [curTile], [curDir]);
        return true;
      }
    }
    const trip = this.planTrip(net, curTile, [curDir], depot.tile, car);
    if (!trip) {
      sv.stopsLeft = 1;
      return true;
    }
    if (!this.appendDriveway(trip.path, depot, trip.steps[trip.steps.length - 1].dir, DRIVEWAY_SPEED)) {
      sv.stopsLeft = 1;
      return true;
    }
    const prevEv = car.path.events[car.ev];
    prevEv?.junction?.waiting.delete(car);
    sv.returning = true;
    sv.stopsLeft = 0;
    this.setPath(car, trip.path, trip.steps.map(st => st.tile), trip.steps.map(st => st.dir));
    return true;
  }

  /** The road cell fronting a building closest to its middle, with the heading into the building. */
  private findAccess(net: RoadNetwork, b: PlacedBuilding): { tile: Tile; side: number } | null {
    if (b.parcel) {
      const tile = net.tileAt(Math.floor(b.parcel.access.x), Math.floor(b.parcel.access.z));
      if (!tile?.connected || !tile.links) return null;
      const dx = b.parcel.centre.x - b.parcel.access.x, dz = b.parcel.centre.z - b.parcel.access.z;
      return {tile, side: Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : (dz > 0 ? 1 : 3)};
    }
    const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
    const cx = b.position.x + w / 2, cz = b.position.z + d / 2;
    let best: { tile: Tile; side: number } | null = null;
    let bestScore = Infinity;
    const visit = (x: number, z: number, side: number) => {
      const t = net.tileAt(x, z);
      if (!t?.connected || t.roundabout || t.junction || t.railCrossing || !t.links) return;
      const score = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (score < bestScore) {
        bestScore = score;
        best = { tile: t, side };
      }
    };
    for (let dx = 0; dx < w; dx++) {
      visit(b.position.x + dx, b.position.z - 1, 1);
      visit(b.position.x + dx, b.position.z + d, 3);
    }
    for (let dz = 0; dz < d; dz++) {
      visit(b.position.x - 1, b.position.z + dz, 0);
      visit(b.position.x + w, b.position.z + dz, 2);
    }
    return best;
  }

  /** Drive between the road lane, across the driveway apron, and deep into the depot's garage bay. */
  private driveway(depot: Depot, inbound: boolean, _travelDir: number): [number, number][] {
    const mouth: [number, number] = [depot.mouthX, depot.mouthZ];
    const portal: [number, number] = [depot.portalX, depot.portalZ];
    const bay: [number, number] = [depot.bayX, depot.bayZ];
    return inbound ? [mouth, portal, bay] : [bay, portal, mouth];
  }

  /** Turn forward into the portal; if already past it, circle the block first. */
  private garageEntryPath(car: Pick<Car, 'x' | 'z' | 'yaw'>, depot: Depot): Path | null {
    const fx = Math.cos(car.yaw), fz = -Math.sin(car.yaw);
    if ((depot.mouthX - car.x) * fx + (depot.mouthZ - car.z) * fz < -0.02) return null;
    const speed = DRIVEWAY_SPEED * 0.65;
    const path: Path = { xs: [car.x], zs: [car.z], ss: [0], speed: [speed], stepS: [0], length: 0, events: [] };
    const k = Math.max(0.15, Math.min(0.6, Math.hypot(depot.portalX - car.x, depot.portalZ - car.z) * 0.55));
    const ax = car.x + fx * k, az = car.z + fz * k;
    const bx = depot.portalX - (depot.inX ?? DX[depot.side]) * k, bz = depot.portalZ - (depot.inZ ?? DZ[depot.side]) * k;
    const points: [number, number][] = [];
    for (let i = 1; i <= 20; i++) {
      const t = i / 20, u = 1 - t;
      points.push([u ** 3 * car.x + 3 * u * u * t * ax + 3 * u * t * t * bx + t ** 3 * depot.portalX,
        u ** 3 * car.z + 3 * u * u * t * az + 3 * u * t * t * bz + t ** 3 * depot.portalZ]);
    }
    appendPoints(path, points, speed);
    appendPoints(path, [[depot.bayX, depot.bayZ]], speed);
    return path;
  }

  /**
   * Trims any slight backtrack at the start of an outbound road path when the driveway mouth
   * sits slightly ahead of `depot.tile` (e.g. centered on a 2x2 building), then prepends the driveway.
   */
  private prependDriveway(path: Path, depot: Depot, travelDir: number, speed: number): void {
    const dx = DX[travelDir];
    const dz = DZ[travelDir];
    if (path.xs.length >= 2) {
      const s0 = (path.xs[0] - depot.mouthX) * dx + (path.zs[0] - depot.mouthZ) * dz;
      const s1 = (path.xs[1] - depot.mouthX) * dx + (path.zs[1] - depot.mouthZ) * dz;
      const targetS = 0.22;
      if (s0 < targetS && s1 > targetS + 0.05 && (path.events.length === 0 || path.events[0].sEntry > path.ss[1])) {
        const t = (targetS - s0) / (s1 - s0);
        const nx = path.xs[0] + (path.xs[1] - path.xs[0]) * t;
        const nz = path.zs[0] + (path.zs[1] - path.zs[0]) * t;
        const removed = Math.hypot(nx - path.xs[0], nz - path.zs[0]);
        path.xs[0] = nx;
        path.zs[0] = nz;
        for (let i = 1; i < path.ss.length; i++) path.ss[i] = Math.max(0, path.ss[i] - removed);
        for (let i = 1; i < path.stepS.length; i++) path.stepS[i] = Math.max(0, path.stepS[i] - removed);
        path.length = Math.max(0, path.length - removed);
        for (const e of path.events) {
          e.sEntry = Math.max(0, e.sEntry - removed);
          e.sExit = Math.max(0, e.sExit - removed);
        }
      }
    }
    prependPoints(path, this.driveway(depot, false, travelDir), speed);
  }

  /**
   * Leave the road before passing the mouth, then steer forward into the bay.
   * The overshoot can span multiple road segments when the mouth is between tiles.
   */
  private appendDriveway(path: Path, depot: Depot, travelDir: number, speed: number): boolean {
    const dx = DX[travelDir];
    const dz = DZ[travelDir];
    const along = (k: number) => (path.xs[k] - depot.mouthX) * dx + (path.zs[k] - depot.mouthZ) * dz;
    const targetS = -0.22;
    const lastEventExit = path.events.length ? path.events[path.events.length - 1].sExit : -1;
    if (along(path.xs.length - 1) > targetS) {
      let trimmed = false;
      for (let k = path.xs.length - 2; k >= 0; k--) {
        const a = along(k), b = along(k + 1);
        if (a > targetS || b <= targetS) continue;
        const t = (targetS - a) / (b - a);
        const endS = path.ss[k] + (path.ss[k + 1] - path.ss[k]) * t;
        if (endS < lastEventExit) break;
        path.xs[k + 1] = path.xs[k] + (path.xs[k + 1] - path.xs[k]) * t;
        path.zs[k + 1] = path.zs[k] + (path.zs[k + 1] - path.zs[k]) * t;
        path.ss[k + 1] = endS;
        path.xs.length = path.zs.length = path.ss.length = path.speed.length = k + 2;
        path.length = endS;
        path.stepS = path.stepS.map(s => Math.min(s, endS));
        trimmed = true;
        break;
      }
      if (!trimmed) return false;
    }
    const last = path.xs.length - 1;
    path.turnS = path.ss[last];
    const entry = this.garageEntryPath({ x: path.xs[last], z: path.zs[last], yaw: Math.atan2(-dz, dx) }, depot);
    if (!entry) return false;
    appendPoints(path, entry.xs.map((x, i) => [x, entry.zs[i]]), Math.min(speed, entry.speed[0]));
    return true;
  }

  /** The road tile a cab can pull up on for a kerb, or null (junctions, roundabouts and level crossings will not do). */
  private kerbTile(net: RoadNetwork, kerb: CabKerb): Tile | null {
    const t = net.tileAt(kerb.x, kerb.z);
    return t?.connected && !t.roundabout && !t.junction && !t.railCrossing && t.links ? t : null;
  }

  /** Turns a free cab towards a fare; false if it cannot get there. */
  private sendCab(net: RoadNetwork, car: Car, fare: Fare): boolean {
    const sv = car.service!;
    if (sv.dwell > 0) {
      // Parked at a stop: it sets off for the fare at once.
      sv.fare = { ...fare };
      sv.dwell = 0.01;
      return true;
    }
    const step = this.currentStep(car);
    const tile = car.tiles[step] ?? net.tileAt(Math.floor(car.x), Math.floor(car.z));
    if (!tile) return false;
    const trip = this.planTrip(net, tile, [car.dirs[step] ?? car.finalDir], fare.pick, car, fare.pickDir);
    if (!trip) return false;
    for (let k = 0; k < trip.path.speed.length; k++) trip.path.speed[k] *= SERVICE_PROFILES[sv.kind].speed;
    car.path.events[car.ev]?.junction?.waiting.delete(car);
    this.setPath(car, trip.path, trip.steps.map(st => st.tile), trip.steps.map(st => st.dir));
    sv.fare = { ...fare };
    return true;
  }

  private pickStop(net: RoadNetwork, from: Tile): Tile | null {
    const candidates = net.endpoints;
    if (!candidates.length) return null;
    let fallback: Tile | null = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const t = pick(candidates);
      if (t === from) continue;
      fallback ??= t;
      if (Math.abs(t.x - from.x) + Math.abs(t.z - from.z) >= MIN_TRIP) return t;
    }
    return fallback;
  }

  /**
   * Someone was knocked down at (x, z), in cells: calls the nearest ambulance
   * and police to the scene. True if an ambulance is coming to take them away.
   */
  reportAccident(fallenId: number, x: number, z: number): boolean {
    let ambulance = false;
    for (const kind of ['ambulance', 'police'] as const) {
      const available = [...this.depots.values()].some(d => d.kind === kind && d.fleet > 0)
        || this.cars.some(c => !c.manual && c.service?.kind === kind);
      if (!available) continue;
      this.accidentCalls.set(accidentCallId(fallenId, kind), { fallenId, kind, x, z, since: this.time });
      if (kind === 'ambulance') ambulance = true;
    }
    return ambulance;
  }

  /**
   * Sends a patrol car to (x, z), in cells: where someone the police want was
   * last seen. False if the town has no police to send.
   */
  callPolice(x: number, z: number): boolean {
    const available = [...this.depots.values()].some(d => d.kind === 'police' && d.fleet > 0)
      || this.cars.some(c => !c.manual && c.service?.kind === 'police');
    if (!available) return false;
    this.accidentCalls.set(`wanted:${++this.wantedCalls}`, { fallenId: -1, kind: 'police', x, z, since: this.time });
    return true;
  }

  /** The road cell responders pull up on: where the body lies, or beside it if traffic is held back there. */
  private accidentTile(net: RoadNetwork, call: AccidentCall): Tile | null {
    const blocked = (t: Tile) => t.railCrossing || (this.crossingClosed?.(t.x, t.z) ?? false);
    const cx = Math.floor(call.x), cz = Math.floor(call.z);
    const here = net.tileAt(cx, cz);
    if (here && !blocked(here)) return here;
    let best: Tile | null = null, bestDist = Infinity;
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      const t = net.tileAt(cx + dx, cz + dz);
      if (!t || blocked(t)) continue;
      const d = Math.hypot(t.x + 0.5 - call.x, t.z + 0.5 - call.z);
      if (d < bestDist) { best = t; bestDist = d; }
    }
    return best;
  }

  /** Seconds a responder stays on scene once it pulls up. */
  private arrivalDwell(sv: ServiceTrip): number {
    const call = sv.emergencyId ? this.accidentCalls.get(sv.emergencyId) : undefined;
    if (!call && sv.kind === 'garbage' && sv.emergencyId) return rand([4.5, 6.5]);
    return rand(call ? ACCIDENT_DWELL[call.kind] : SERVICE_PROFILES[sv.kind].dwell);
  }

  /** Urgent dispatch to active city emergencies (fire, robbery, medical, sewage overflow) and road accidents. */
  private dispatchEmergencies(net: RoadNetwork, state: CityState): void {
    const emergencies = state.emergencies ?? [];
    const activeIds = new Set([...emergencies.map(e => e.id), ...this.accidentCalls.keys()]);

    // Clean up tracking sets and release responders whose incident already ended
    for (const id of this.reportedResponding) if (!activeIds.has(id)) this.reportedResponding.delete(id);
    for (const id of this.reportedResolved) if (!activeIds.has(id)) this.reportedResolved.delete(id);

    const assigned = new Set<string>();
    const outByDepot = new Map<string, number>();

    for (const car of this.cars) {
      const sv = car.service;
      if (car.manual || !sv) continue;
      outByDepot.set(sv.home, (outByDepot.get(sv.home) ?? 0) + 1);
      if (sv.emergencyId) {
        if (!activeIds.has(sv.emergencyId)) {
          // Incident already concluded (e.g. timed out or bulldozed): head home
          sv.emergencyId = undefined;
          sv.stopsLeft = 0;
          if (sv.crew) {
            sv.crew.returning = true;
            this.emergencyCrews?.recall(sv.crew.incidentId);
          }
          if (sv.dwell > 0) sv.dwell = 0.01;
        } else {
          assigned.add(sv.emergencyId);
        }
      }
    }

    const calls: { id: string; kind: ServiceKind; tile: Tile; nearest: boolean }[] = [];
    for (const em of emergencies) {
      if (assigned.has(em.id) || this.reportedResolved.has(em.id)) continue;
      const targetBuilding = state.buildings.find(b => b.id === em.buildingId);
      if (!targetBuilding || targetBuilding.blastFire?.collapsing) continue;
      const access = this.findAccess(net, targetBuilding);
      if (!access) continue;
      calls.push({ id: em.id, kind: EMERGENCY_SERVICE_KIND[em.kind], tile: access.tile, nearest: false });
    }
    for (const [id, call] of this.accidentCalls) {
      if (assigned.has(id) || this.reportedResponding.has(id)) continue;
      if (this.time - call.since > ACCIDENT_UNANSWERED_SECONDS) {
        // Nobody free could get there: the body is taken away in time regardless.
        this.accidentCalls.delete(id);
        continue;
      }
      const tile = this.accidentTile(net, call);
      // A patrol car already out nearby answers before one from the station.
      if (tile) calls.push({ id, kind: call.kind, tile, nearest: true });
    }

    for (const call of calls) {
      const { tile } = call;
      const dist = (x: number, z: number) => Math.abs(x - tile.x) + Math.abs(z - tile.z);

      // 1. Try spawning immediately from the nearest depot of that kind with spare fleet
      const candidateDepots = Array.from(this.depots.values())
        .filter(d => d.kind === call.kind && (outByDepot.get(d.id) ?? 0) < d.fleet)
        .sort((a, b) => dist(a.tile.x, a.tile.z) - dist(b.tile.x, b.tile.z));
      const fromDepot = (): boolean => {
        for (const depot of candidateDepots) {
          const car = this.spawnEmergencyVehicle(net, depot, tile, call.id);
          if (!car) continue;
          this.cars.push(car);
          outByDepot.set(depot.id, (outByDepot.get(depot.id) ?? 0) + 1);
          return true;
        }
        return false;
      };

      // 2. Otherwise divert an already-out non-emergency vehicle of the right kind!
      const freeCars = this.cars
        .filter(c => !c.manual && c.leaving < 0 && c.service && c.service.kind === call.kind && !c.service.emergencyId && !c.service.crew)
        .sort((a, b) => dist(a.x, a.z) - dist(b.x, b.z));
      const divert = (): boolean => freeCars.some(car => this.divertVehicleToEmergency(net, car, tile, call.id));

      const patrolFirst = call.nearest && freeCars.length > 0
        && (!candidateDepots.length || dist(freeCars[0].x, freeCars[0].z) < dist(candidateDepots[0].tile.x, candidateDepots[0].tile.z));
      if (patrolFirst ? divert() || fromDepot() : fromDepot() || divert()) assigned.add(call.id);
    }
  }

  private spawnEmergencyVehicle(
    net: RoadNetwork,
    depot: Depot,
    goalTile: Tile,
    emergencyId: string,
  ): Car | null {
    const profile = SERVICE_PROFILES[depot.kind];
    const emergencyBoost = Math.max(profile.speed, 1.3);

    let steps: { tile: Tile; dir: number }[];
    let path: Path;

    if (depot.tile === goalTile) {
      const dir = (depot.side + 1) & 3;
      steps = [{ tile: goalTile, dir }];
      path = net.buildPath({ steps, entering: false, exitDir: -1 }, 0);
      if (path.xs.length < 2) {
        appendPoints(path, [[goalTile.x + 0.5, goalTile.z + 0.5]], DRIVEWAY_SPEED);
      }
    } else {
      const trip = this.planTrip(net, depot.tile, [0, 1, 2, 3], goalTile);
      if (!trip) return null;
      steps = trip.steps;
      path = trip.path;
    }

    if (
      this.isOccupied(path.xs[0], path.zs[0], SPAWN_CLEARANCE * 0.65)
      || this.isOccupied(depot.mouthX, depot.mouthZ, SPAWN_CLEARANCE * 0.65)
      || this.isOccupied(depot.bayX, depot.bayZ, SPAWN_CLEARANCE * 0.65)
    ) return null;
    for (let k = 0; k < path.speed.length; k++) path.speed[k] *= emergencyBoost;
    this.prependDriveway(path, depot, steps[0].dir, DRIVEWAY_SPEED * 1.25);

    const { group, flashers } = createServiceVehicleMesh(depot.kind);
    this.scene.add(group);
    const car: Car = {
      id: this.nextId++,
      mesh: group,
      tiles: steps.map(st => st.tile),
      dirs: steps.map(st => st.dir),
      finalDir: steps[steps.length - 1].dir,
      exiting: false,
      entering: true,
      path,
      s: 0,
      v: 0,
      seg: 0,
      x: path.xs[0],
      z: path.zs[0],
      yaw: 0,
      ev: 0,
      permitted: false,
      movement: null,
      leader: null,
      leaderGap: Infinity,
      controlGap: Infinity,
      ignoreLeader: false,
      waitMemo: 0,
      stuck: 0,
      stuckTotal: 0,
      ghost: 0,
      age: 0,
      leaving: -1,
      service: {
        kind: depot.kind,
        home: depot.id,
        stopsLeft: 1,
        returning: false,
        dwell: 0,
        flashers,
        emergencyId,
      },
    };
    this.place(car);
    return car;
  }

  private divertVehicleToEmergency(
    net: RoadNetwork,
    car: Car,
    goalTile: Tile,
    emergencyId: string,
  ): boolean {
    if (car.manual) return false;
    const sv = car.service!;
    const stepIdx = this.currentStep(car);
    const curTile = car.tiles[stepIdx] ?? net.tileAt(Math.floor(car.x), Math.floor(car.z));
    if (!curTile) return false;
    const curDir = car.dirs[stepIdx] ?? 0;

    if (curTile === goalTile) {
      sv.emergencyId = emergencyId;
      sv.returning = false;
      sv.stopsLeft = 1;
      sv.dwell = this.arrivalDwell(sv);
      car.v = 0;
      this.notifyEmergencyArrived(emergencyId, car);
      return true;
    }

    const trip = this.planTrip(net, curTile, [curDir], goalTile, car);
    if (!trip) return false;

    const emergencyBoost = Math.max(SERVICE_PROFILES[sv.kind].speed, 1.3);
    for (let k = 0; k < trip.path.speed.length; k++) trip.path.speed[k] *= emergencyBoost;

    // Remove from any junction wait list before switching routes
    const prevEv = car.path.events[car.ev];
    prevEv?.junction?.waiting.delete(car);

    this.setPath(car, trip.path, trip.steps.map(st => st.tile), trip.steps.map(st => st.dir));
    sv.emergencyId = emergencyId;
    sv.returning = false;
    sv.stopsLeft = 1;
    sv.dwell = 0;
    return true;
  }

  /**
   * Contractor vehicles use existing road entrances/garages; unreachable sites keep automatic work.
   * Roads and railways go first, with trucks of their own: other work, such as what Auto maintain
   * orders, waits while a road or railway a truck can reach is still waiting for one.
   */
  private dispatchConstruction(net: RoadNetwork, state: CityState | null): void {
    if (!state || !this.claimConstructionCrew || !this.emergencyCrews || this.time < this.constructionScanAt) return;
    this.constructionScanAt = this.time + .2;
    const now = state.clock?.gameTimeMs ?? 0;
    const byId = new Map(state.buildings.map(b => [b.id, b]));
    let segmentTrips = 0, otherTrips = 0;
    for (const car of this.cars) {
      if (!car.constructionTrip) continue;
      const site = byId.get(car.constructionTrip.siteId);
      if (site && isConstructionSegment(site)) segmentTrips++; else otherTrips++;
    }
    // A road or railway segment already waiting for a crew is on a stroke whose crew is coming.
    // One already being built, or further along a stroke, goes on without a truck.
    const claimable = crewClaimCheck(state.buildings);
    const waiting = state.buildings.filter(b => b.construction && !b.construction.crewStarted
      && !(b.construction.crewPending && isConstructionSegment(b))
      && this.constructionDone.get(b.id) !== b.construction.start && isUnderConstruction(b, now) && claimable(b, now));
    for (const id of this.constructionRetry.keys()) {
      const site = byId.get(id);
      if (site && isUnderConstruction(site, now)) continue;
      this.constructionRetry.delete(id);
      this.constructionReachable.delete(id);
      this.constructionDone.delete(id);
    }
    let roadsWaiting = false;
    if (segmentTrips < CONSTRUCTION_TRUCKS) {
      for (const b of waiting) {
        if (!isConstructionSegment(b)) continue;
        const sent = this.sendConstructionTruck(net, b);
        if (sent === 'sent') return;
        if (sent === 'waiting') roadsWaiting = true;
      }
    } else {
      roadsWaiting = waiting.some(b => isConstructionSegment(b) && this.constructionReachable.has(b.id));
    }
    if (roadsWaiting || segmentTrips + otherTrips >= CONSTRUCTION_TRUCKS) return;
    for (const b of waiting) {
      if (!isConstructionSegment(b) && this.sendConstructionTruck(net, b) === 'sent') return;
    }
  }

  /**
   * Try to send a contractor truck to one site. 'waiting' means a truck can reach it but has not
   * left yet (tried a moment ago, or its starting spot is taken); 'unreachable' that none can.
   */
  private sendConstructionTruck(net: RoadNetwork, b: PlacedBuilding): 'sent' | 'waiting' | 'unreachable' {
    const tried = () => this.constructionReachable.has(b.id) ? 'waiting' : 'unreachable';
    if (this.time < (this.constructionRetry.get(b.id) ?? 0)) return tried();
    this.constructionRetry.set(b.id, this.time + 1);
    this.constructionReachable.delete(b.id);
    const access = this.findAccess(net, b);
    if (!access) return 'unreachable';
    const sources = [
      ...net.entries.map(gate => ({ tile: gate.tile, dirs: [gate.dir], entering: true, depot: null as Depot | null })),
      ...[...this.depots.values()].map(depot => ({ tile: depot.tile, dirs: [0, 1, 2, 3], entering: false, depot })),
    ].sort((a, b) => Math.hypot(a.tile.x - access.tile.x, a.tile.z - access.tile.z) - Math.hypot(b.tile.x - access.tile.x, b.tile.z - access.tile.z));
    for (const source of sources) {
      const steps = net.findRoute(source.tile, source.dirs, { tile: access.tile, exitDir: -1 });
      if (!steps?.length) continue;
      const path = net.buildPath({ steps, entering: source.entering, exitDir: -1 }, 0);
      if (path.xs.length < 2) continue;
      if (source.depot) this.prependDriveway(path, source.depot, steps[0].dir, DRIVEWAY_SPEED);
      if (!isConstructionSegment(b)) {
        const dir = steps[steps.length - 1].dir;
        const x = access.tile.x + 0.5 + DX[access.side] * 0.54;
        const z = access.tile.z + 0.5 + DZ[access.side] * 0.54;
        // Pull through the frontage opening and leave the traffic lane clear for the crew's shift.
        appendPoints(path, [[x, z], [x + DX[dir] * 0.13, z + DZ[dir] * 0.13]], DRIVEWAY_SPEED * 0.65);
      }
      this.constructionReachable.add(b.id);
      if (this.isOccupied(path.xs[0], path.zs[0], SPAWN_CLEARANCE)) continue;
      if (typeof window !== 'undefined') this.ensurePickupModel();
      const mesh = createConstructionVehicleMesh();
      const car = this.addAmbientCar(mesh, { pickupColor: 0xe3ac25 }, steps, path, -1, source.entering, 0, 0);
      const start = b.construction!.start;
      car.constructionTrip = { siteId: b.id, jobId: `construction:${b.id}:${start}`,
        developedAt: b.developedAt, phase: 'claiming', notified: false };
      this.cars.push(car); this.constructionDone.set(b.id, start);
      const trip = car.constructionTrip;
      void this.claimConstructionCrew!(b.id).then(accepted => {
        if (!this.cars.includes(car) || car.constructionTrip !== trip) return;
        trip.phase = accepted ? 'driving' : 'returning';
        if (!accepted) this.requestRetirement(car);
      }).catch(() => { if (this.cars.includes(car)) { trip.phase = 'returning'; this.requestRetirement(car); } });
      return 'sent';
    }
    return tried();
  }

  private moveConstructionCrew(car: Car): boolean {
    const trip = car.constructionTrip, control = this.emergencyCrews;
    if (!trip || trip.phase === 'returning') return false;
    if (car.retiring && trip.phase === 'driving') {
      trip.phase = 'returning'; this.onConstructionCrewReady?.(trip.siteId); return false;
    }
    const building = this.constructionState?.buildings.find(b => b.id === trip.siteId);
    const now = this.constructionState?.clock?.gameTimeMs ?? 0;
    if (trip.phase !== 'claiming' && (!building || building.developedAt !== trip.developedAt || !isUnderConstruction(building, now))) {
      if (trip.phase === 'driving') { trip.phase = 'returning'; this.requestRetirement(car); return false; }
      trip.phase = 'boarding'; control?.recall(trip.jobId);
    }
    if (trip.phase === 'driving') return false;
    car.v = 0;
    if (trip.phase === 'unloading' && control?.working(trip.jobId)) {
      trip.phase = 'working';
      if (!trip.notified) { trip.notified = true; this.onConstructionCrewReady?.(trip.siteId); }
    }
    if (trip.phase === 'boarding') {
      control?.recall(trip.jobId);
      if (!control || control.aboard(trip.jobId)) {
        control?.release(trip.jobId); trip.phase = 'returning'; this.requestRetirement(car);
      }
    }
    return true;
  }

  private arriveConstruction(car: Car): void {
    const trip = car.constructionTrip!;
    car.v = 0;
    const deployed = this.emergencyCrews?.deploy({ id: car.id, kind: 'construction', siteId: trip.siteId,
      incidentId: trip.jobId, mesh: car.mesh, x: car.x, z: car.z, yaw: car.yaw, ...bodyExtents(car.mesh) });
    if (deployed) trip.phase = 'unloading';
    else {
      this.onConstructionCrewReady?.(trip.siteId);
      trip.phase = 'returning'; this.requestRetirement(car);
    }
  }

  private notifyEmergencyArrived(emergencyId: string, car: Car): void {
    if (this.reportedResponding.has(emergencyId)) return;
    this.reportedResponding.add(emergencyId);
    // A road accident is the town's own: no crew walks to a building, and the server never hears of it.
    if (this.accidentCalls.has(emergencyId)) return;
    const kind = car.service?.kind;
    if ((kind === 'fire' || kind === 'police' || kind === 'ambulance' || kind === 'garbage') && this.emergencyCrews?.deploy({
      id: car.id, incidentId: emergencyId, kind, garbageMode: kind === 'garbage' ? 'sewage' : undefined,
      x: car.x, z: car.z, yaw: car.yaw, mesh: car.mesh, ...bodyExtents(car.mesh),
    })) car.service!.crew = { incidentId: emergencyId, returning: false };
    this.onEmergencyArrived?.(emergencyId);
  }

  /** Never run the work timer during the walk-in, or drive away while anyone is outside. */
  private moveEmergencyCrew(car: Car, dt: number): boolean {
    const sv = car.service, crew = sv?.crew, control = this.emergencyCrews;
    if (!sv || !crew || !control) return false;
    car.v = 0; car.age += dt;
    if (crew.returning) {
      control.recall(crew.incidentId);
      if (control.aboard(crew.incidentId)) {
        control.release(crew.incidentId);
        const wasEmergency = !!sv.emergencyId;
        sv.crew = undefined; sv.emergencyId = undefined; sv.dwell = 0;
        if (wasEmergency) sv.stopsLeft = 0;
        if (!this.continueService(car)) this.requestRetirement(car);
      }
    } else if (control.working(crew.incidentId)) {
      sv.dwell -= dt;
      if (sv.dwell <= 0) {
        crew.returning = true;
        if (sv.emergencyId) {
          sv.emergencyId = undefined; sv.stopsLeft = 0;
          this.notifyEmergencyResolved(crew.incidentId);
        }
        sv.dwell = .001;
        control.recall(crew.incidentId);
      }
    }
    this.place(car, dt);
    return true;
  }

  private notifyEmergencyResolved(emergencyId: string): void {
    if (this.reportedResolved.has(emergencyId)) return;
    this.reportedResolved.add(emergencyId);
    const accident = this.accidentCalls.get(emergencyId);
    if (accident) {
      this.accidentCalls.delete(emergencyId);
      // The ambulance takes the body with it.
      if (accident.kind === 'ambulance') this.onAccidentCleared?.(accident.fallenId);
      return;
    }
    this.onEmergencyResolved?.(emergencyId);
  }

  private dispatchServices(net: RoadNetwork): void {
    if (!this.depots.size) return;
    const out = new Map<string, number>();
    let total = 0;
    for (const car of this.cars) {
      if (car.manual || !car.service) continue;
      if (!car.service.line) out.set(car.service.home, (out.get(car.service.home) ?? 0) + 1);
      total++;
    }
    for (const depot of this.depots.values()) {
      if (total >= MAX_SERVICE_VEHICLES) return;
      if (this.time < depot.next || (out.get(depot.id) ?? 0) >= depot.fleet) continue;
      const car = this.spawnService(net, depot);
      if (!car) {
        depot.next = this.time + 2;
        continue;
      }
      this.cars.push(car);
      total++;
      // Stagger the rest of the fleet.
      depot.next = this.time + 3 + Math.random() * 6;
    }
  }

  // ── Bus lines ─────────────────────────────────────────────

  /** Follows changes to the city's bus lines: buses of a changed or removed line head home. */
  private syncBusLines(state: CityState): void {
    // Homes grow without the building list changing length, so look again every few seconds.
    const key = `${state.buildings.length}:${state.updatedAt}:${Math.floor(this.time / 10)}`;
    if (state.busLines === this.busLinesRef && key === this.trafficFactorKey) return;
    this.trafficFactorKey = key;
    this.trafficFactor = getTransitTrafficFactor(state);
    if (state.busLines === this.busLinesRef) return;
    this.busLinesRef = state.busLines;
    this.busLines = state.busLines ?? [];
    const sigs = new Map(this.busLines.map(line => [line.id, lineSignature(line)] as const));
    for (const car of this.cars) {
      const sv = car.service;
      if (!sv?.line || car.manual || sigs.get(sv.line.id) === sv.line.sig) continue;
      // The line changed under this bus: finish the trip at the depot.
      sv.line = undefined;
      if (!this.sendVehicleHome(car)) this.requestRetirement(car);
    }
    for (const id of [...this.busLineNext.keys()]) if (!sigs.has(id)) this.busLineNext.delete(id);
  }

  /** The tiles a bus may call at for a stop: on an avenue, either carriageway at that point. */
  private lineStopTiles(net: RoadNetwork, stops: readonly { x: number; z: number }[], index: number): Tile[] {
    const stop = stops[index];
    const tile = stop && net.tileAt(stop.x, stop.z);
    if (!tile) return [];
    if (!tile.wide) return [tile];
    const out: Tile[] = [];
    for (let dx = 0; dx < tile.bw; dx++) {
      for (let dz = 0; dz < tile.bd; dz++) {
        const t = net.tileAt(tile.bx + dx, tile.bz + dz);
        if (t && t.building === tile.building && (tile.axisX ? t.x === tile.x : t.z === tile.z)) out.push(t);
      }
    }
    return out;
  }

  /** Where a line bus goes after stop `index - 1`: stop `index`, or the road outside its final depot. */
  private lineTargets(net: RoadNetwork, stops: readonly { x: number; z: number }[], index: number, endDepotId: string): Tile[] {
    if (index < stops.length) return this.lineStopTiles(net, stops, index);
    const depot = this.depots.get(endDepotId);
    return depot ? [depot.tile] : [];
  }

  /**
   * Which stop tile to call at, arriving in which heading, so that this leg
   * plus the next one (on to any of `thens`) is shortest. A bus that pulls up
   * facing away from its next stop has to drive on to a dead end to turn
   * round, and on an avenue it may call at either carriageway.
   */
  private chooseLineLeg(
    net: RoadNetwork, start: Tile, startDirs: readonly number[], goals: readonly Tile[], thens: readonly Tile[], car?: Car,
  ): { goal: Tile; arriveDir?: number } | null {
    let best: { goal: Tile; arriveDir?: number } | null = null;
    let bestLength = Infinity;
    for (const goal of goals) {
      for (let dir = 0; dir < 4; dir++) {
        const leg = net.findRoute(start, startDirs, { tile: goal, exitDir: -1, arriveDir: dir }, car);
        if (!leg || leg.length < 2) continue;
        let onward = thens.length ? Infinity : 0;
        for (const then of thens) {
          const next = then === goal ? [] : net.findRoute(goal, [dir], { tile: then, exitDir: -1 });
          if (next) onward = Math.min(onward, next.length);
        }
        if (leg.length + onward < bestLength) { bestLength = leg.length + onward; best = { goal, arriveDir: dir }; }
      }
    }
    // Unreachable in every heading: let the planner find any way there.
    return best ?? (goals[0] ? { goal: goals[0] } : null);
  }

  /** Keeps each line running its number of buses, spaced out along the route. */
  private dispatchLineBuses(net: RoadNetwork): void {
    if (!this.busLines.length) return;
    const running = new Map<string, number>();
    let total = 0;
    for (const car of this.cars) {
      if (car.manual || !car.service) continue;
      total++;
      if (car.service.line) running.set(car.service.line.id, (running.get(car.service.line.id) ?? 0) + 1);
    }
    for (const line of this.busLines) {
      if (total >= MAX_SERVICE_VEHICLES) return;
      const next = this.busLineNext.get(line.id) ?? this.time + 1 + Math.random() * 3;
      this.busLineNext.set(line.id, next);
      if (this.time < next || (running.get(line.id) ?? 0) >= line.buses) continue;
      const depot = this.depots.get(line.startDepotId);
      const car = depot && this.depots.has(line.endDepotId) ? this.spawnLineBus(net, depot, line) : null;
      if (!car) {
        this.busLineNext.set(line.id, this.time + 3);
        continue;
      }
      this.cars.push(car);
      total++;
      // Space the buses of a line out, so they do not travel in a convoy.
      this.busLineNext.set(line.id, this.time + 8 + Math.random() * 4);
    }
  }

  private updateStandbyBuses(dt: number): void {
    const passing = this.cars.filter(car => car.service?.kind === 'bus' && car.leaving < 0)
      .map(car => ({ x: car.x, z: car.z, returningTo: car.garage ?? (car.service!.returning ? car.service!.home : null) }));
    this.standbyBuses.update(dt, this.depots, passing);
  }

  private spawnLineBus(net: RoadNetwork, depot: Depot, line: BusLine): Car | null {
    const leg = this.chooseLineLeg(net, depot.tile, [0, 1, 2, 3], this.lineStopTiles(net, line.stops, 0), this.lineTargets(net, line.stops, 1, line.endDepotId));
    if (!leg) return null;
    const car = this.spawnService(net, depot, leg.goal, leg.arriveDir);
    if (!car) return null;
    const sv = car.service!;
    sv.home = line.endDepotId;
    sv.stopsLeft = line.stops.length;
    sv.line = { id: line.id, sig: lineSignature(line), stops: line.stops.map(s => ({ ...s })) };
    setBusLineSign(car.mesh, line);
    return car;
  }

  /** Plans a route from `start` and builds its path, or null when unreachable. */
  private planTrip(
    net: RoadNetwork, start: Tile, startDirs: readonly number[], goal: Tile, car?: Car,
    /** The heading to reach `goal` in, when it matters (a bus lining up for its next stop). */
    arriveDir?: number,
  ): { steps: { tile: Tile; dir: number }[]; path: Path } | null {
    let steps = net.findRoute(start, startDirs, { tile: goal, exitDir: -1, arriveDir }, car);
    if (!steps && arriveDir !== undefined) steps = net.findRoute(start, startDirs, { tile: goal, exitDir: -1 }, car);
    if (!steps && car && start === goal) {
      // Returning to the same block in the same direction needs a nonzero
      // loop, not a fresh all-directions search from a parked midpoint.
      const dir = startDirs[0];
      for (const nextDir of [dir, (dir + 1) & 3, (dir + 3) & 3]) {
        if (!(start.links & (1 << nextDir))) continue;
        if (!net.canStartTowards(start, dir, nextDir, car)) continue;
        const next = net.neighbor(start, nextDir)!;
        const onward = net.findRoute(next, [nextDir], { tile: goal, exitDir: -1 });
        if (onward) { steps = [{ tile: start, dir }, ...onward]; break; }
      }
    }
    if (!car && (!steps || steps.length < 2) && startDirs.length < 4) {
      steps = net.findRoute(start, [0, 1, 2, 3], { tile: goal, exitDir: -1 });
    }
    if (!steps || steps.length < 2) return null;
    // A spawned vehicle may choose any departure heading. An existing car
    // must preserve the incoming heading and its current lane/position.
    if (!car) steps[0] = { tile: steps[0].tile, dir: steps[1].dir };
    const pref = car ? net.lanePreference(start, steps[0].dir, car.x, car.z) : Math.random() < 0.5 ? 0 : 1;
    const path = net.buildPath({ steps, entering: false, exitDir: -1 }, pref, car);
    if (path.xs.length < 2) return null;
    return { steps, path };
  }

  private freightPath(net: RoadNetwork, origin: FreightStop, destination: FreightStop): FreightPath | null {
    const steps = net.findRoute(origin.departure, [origin.dir], {
      tile: destination.arrival, exitDir: -1, arriveDir: destination.dir,
    });
    if (!steps || steps.length < 2 || steps[0].dir !== origin.dir
      || steps[steps.length - 1].dir !== destination.dir) return null;
    const path = net.buildPath({ steps, entering: false, exitDir: -1 }, 0);
    if (path.length < .1) return null;
    const curve = (ax: number, az: number, bx: number, bz: number, dir: number): [number, number][] => {
      const forward = (bx - ax) * DX[dir] + (bz - az) * DZ[dir];
      if (forward < .24) return [];
      return Array.from({ length: 9 }, (_, i) => {
        const t = i / 8;
        const blend = t * t * (3 - 2 * t);
        return [
          ax + DX[dir] * forward * t + (bx - ax - DX[dir] * forward) * blend,
          az + DZ[dir] * forward * t + (bz - az - DZ[dir] * forward) * blend,
        ];
      });
    };
    const tail = path.xs.length - 1;
    const out = curve(origin.x, origin.z, path.xs[0], path.zs[0], origin.dir);
    const into = curve(path.xs[tail], path.zs[tail], destination.x, destination.z, destination.dir);
    if (!out.length || !into.length) return null;
    prependPoints(path, out.slice(0, -1), .62);
    appendPoints(path, into.slice(1), .57);
    return { steps, path };
  }

  private dispatchFreightTrucks(net: RoadNetwork): void {
    if (this.time < this.freightDispatchAt) return;
    this.freightDispatchAt = this.time + 1;
    const booked = new Set(this.cars.flatMap(car =>
      car.freight && car.freight.stage !== 'parked' ? [car.freight.warehouseId] : []));
    const warehouses = this.freightBuildings.filter(building => freightWarehouse(building) && !booked.has(building.id));
    if (!warehouses.length) return;
    for (const building of this.freightBuildings) {
      if (building.type !== BuildingType.WATERFRONT_PORT) continue;
      const port = this.freightPort?.(building.id);
      if (!port?.hasTruckLoad()) continue;
      const existing = this.cars.find(car => car.freight?.portId === building.id);
      if (existing && existing.freight?.stage !== 'parked') continue;
      const origin = portTruckStop(net, building, port.truckBay());
      if (!origin || (!existing && this.isOccupied(origin.x, origin.z, .66))) continue;
      const ordered = [...warehouses].sort((a, b) =>
        (this.lastWarehouseDelivery.get(a.id) ?? 0) - (this.lastWarehouseDelivery.get(b.id) ?? 0)
        || Math.hypot(a.position.x - origin.x, a.position.z - origin.z)
        - Math.hypot(b.position.x - origin.x, b.position.z - origin.z));
      for (const warehouse of ordered) {
        for (const destination of warehouseTruckStops(net, warehouse)) {
          const out = this.freightPath(net, origin, destination);
          if (!out || !this.freightPath(net, destination, origin)) continue;
          const job = port.reserveTruck();
          if (!job) break;
          let truck = existing;
          let bed = truck?.freight?.bed;
          if (!truck || !bed) {
            const model = createContainerTruck(typeof document === 'undefined' ? undefined : createContactShadow());
            bed = model.bed;
            truck = this.addAmbientCar(model.mesh, {}, out.steps, out.path, -1, false, 0, 0);
            this.cars.push(truck);
          } else {
            this.continueFromHere(truck, out.path, out.steps.map(step => step.tile), out.steps.map(step => step.dir));
          }
          truck.freight = { portId: building.id, warehouseId: warehouse.id, port, bed, job, origin,
            destination, topology: net, stage: 'pickup' };
          return;
        }
      }
    }
  }

  private cancelFreight(car: Car): void {
    const freight = car.freight;
    if (!freight) return;
    freight.job.cancel();
    freight.exchange?.cancel();
    for (const crate of [...freight.bed.children]) disposeFreightLoad(crate);
    car.freight = undefined;
  }

  /** Handle cargo only at the three designated stops. Road legs use normal traffic movement. */
  private freightStop(car: Car, dt: number): boolean {
    const trip = car.freight;
    if (!trip) return false;
    const warehouse = this.freightBuildings.find(building => building.id === trip.warehouseId);
    if (!this.enabled || car.retiring || car.routeInvalid || trip.topology !== this.network
      || this.freightPort?.(trip.portId) !== trip.port
      || (trip.stage !== 'parked' && (!warehouse || !freightWarehouse(warehouse) || !trip.job.active))) {
      this.cancelFreight(car);
      this.requestRetirement(car);
      return false;
    }
    if (trip.stage === 'delivery' || trip.stage === 'return') return false;
    car.v = 0;
    car.age += dt;
    if (trip.stage === 'pickup') {
      if (trip.job.pickup(trip.bed, dt)) trip.stage = 'delivery';
    } else if (trip.stage === 'warehouse' && trip.exchange?.step(dt)) {
      trip.exchange = undefined;
      const back = this.freightPath(trip.topology, trip.destination, trip.origin);
      if (!back) { this.cancelFreight(car); this.requestRetirement(car); return false; }
      this.continueFromHere(car, back.path, back.steps.map(step => step.tile), back.steps.map(step => step.dir));
      trip.stage = 'return';
    } else if (trip.stage === 'unloading' && trip.job.dropoff(trip.bed, dt)) {
      trip.stage = 'parked';
    }
    return true;
  }

  private arriveFreight(car: Car): boolean {
    const trip = car.freight;
    if (!trip) return false;
    car.v = 0;
    if (trip.stage === 'return') {
      trip.stage = 'unloading';
      return true;
    }
    if (trip.stage !== 'delivery') return false;
    const inbound = trip.job.acceptDelivery(trip.bed);
    if (!inbound) { this.cancelFreight(car); this.requestRetirement(car); return false; }
    trip.stage = 'warehouse';
    const { dir, x, z } = trip.destination;
    const doorX = x - DZ[dir] * .36, doorZ = z + DX[dir] * .36;
    const door = this.scene.localToWorld(new THREE.Vector3(doorX * CELL_SIZE, groundAt(doorX, doorZ) + .04, doorZ * CELL_SIZE));
    trip.exchange = warehouseExchange(this.scene, trip.bed, inbound, door, () => {
      trip.job.finishDelivery();
      this.lastWarehouseDelivery.set(trip.warehouseId, this.time);
    });
    return true;
  }

  private spawnService(net: RoadNetwork, depot: Depot, toward?: Tile, arriveDir?: number): Car | null {
    const profile = SERVICE_PROFILES[depot.kind];
    const goal = toward ?? this.pickStop(net, depot.tile);
    if (!goal) return null;
    const trip = this.planTrip(net, depot.tile, [0, 1, 2, 3], goal, undefined, arriveDir);
    if (!trip) return null;
    const { steps, path } = trip;
    if (
      this.isOccupied(path.xs[0], path.zs[0], SPAWN_CLEARANCE)
      || this.isOccupied(depot.mouthX, depot.mouthZ, SPAWN_CLEARANCE * 0.7)
      || this.isOccupied(depot.bayX, depot.bayZ, SPAWN_CLEARANCE * 0.7)
    ) return null;
    for (let k = 0; k < path.speed.length; k++) path.speed[k] *= profile.speed;
    this.prependDriveway(path, depot, steps[0].dir, DRIVEWAY_SPEED);

    // The bus waiting on the forecourt is the one that goes, from where it stands.
    const waiting = depot.standby ? this.standbyBuses.take(depot) : null;
    const { group, flashers } = createServiceVehicleMesh(depot.kind, { busModel: waiting?.model });
    this.scene.add(group);
    const car: Car = {
      id: this.nextId++,
      mesh: group,
      tiles: steps.map(st => st.tile),
      dirs: steps.map(st => st.dir),
      finalDir: steps[steps.length - 1].dir,
      exiting: false,
      // Emerges from the building at full size rather than popping in.
      entering: true,
      path,
      s: waiting?.from ?? 0,
      v: 0,
      seg: 0,
      x: path.xs[0],
      z: path.zs[0],
      yaw: 0,
      ev: 0,
      permitted: false,
      movement: null,
      leader: null,
      leaderGap: Infinity,
      controlGap: Infinity,
      ignoreLeader: false,
      waitMemo: 0,
      stuck: 0,
      stuckTotal: 0,
      ghost: 0,
      age: 0,
      leaving: -1,
      service: {
        kind: depot.kind,
        home: depot.id,
        stopsLeft: Math.round(rand(profile.stops)),
        returning: false,
        dwell: 0,
        flashers,
      },
    };
    this.place(car);
    return car;
  }

  /** After a stop: on to the next one, or back to base. Returns false if the vehicle should leave. */
  private continueService(car: Car): boolean {
    const sv = car.service!;
    const net = this.network;
    const last = car.tiles[car.tiles.length - 1];
    const start = last && net ? net.tileAt(last.x, last.z) : undefined;
    if (!net || !start) return false;
    const profile = SERVICE_PROFILES[sv.kind];
    const lastDir = car.dirs[car.dirs.length - 1];

    const fare = sv.fare;
    if (fare && (fare.stage === 'coming' || fare.stage === 'carrying')) {
      const [goal, dir] = fare.stage === 'coming' ? [fare.pick, fare.pickDir] : [fare.drop, fare.dropDir];
      const trip = this.planTrip(net, start, [lastDir], goal, car, dir);
      if (trip) {
        for (let k = 0; k < trip.path.speed.length; k++) trip.path.speed[k] *= profile.speed;
        this.setPath(car, trip.path, trip.steps.map(st => st.tile), trip.steps.map(st => st.dir));
        return true;
      }
    }
    if (fare) {
      // The passenger never came, got out, or cannot be reached: back to cruising.
      sv.fare = undefined;
      sv.stopsLeft = Math.max(sv.stopsLeft, 2);
    }

    sv.stopsLeft--;
    let trip: ReturnType<CarManager['planTrip']> = null;
    let depot: Depot | undefined;
    if (sv.stopsLeft > 0) {
      if (sv.line) {
        const next = sv.line.stops.length - sv.stopsLeft;
        const leg = this.chooseLineLeg(net, start, [lastDir], this.lineStopTiles(net, sv.line.stops, next), this.lineTargets(net, sv.line.stops, next + 1, sv.home), car);
        if (leg) trip = this.planTrip(net, start, [lastDir], leg.goal, car, leg.arriveDir);
      } else {
        const goal = this.pickStop(net, start);
        if (goal) trip = this.planTrip(net, start, [lastDir], goal, car);
      }
      if (trip) for (let k = 0; k < trip.path.speed.length; k++) trip.path.speed[k] *= profile.speed;
    }
    if (!trip) {
      depot = this.depots.get(sv.home);
      if (!depot) return false;
      sv.returning = true;
      sv.stopsLeft = 0;
      if (depot.tile === start) {
        // Already outside: just pull in.
        const path = this.garageEntryPath(car, depot);
        if (path) {
          this.setPath(car, path, [start], [lastDir]);
          return true;
        }
      }
      trip = this.planTrip(net, start, [lastDir], depot.tile, car);
      if (!trip) return false;
    }

    const { steps, path } = trip;
    if (depot && !this.appendDriveway(path, depot, steps[steps.length - 1].dir, DRIVEWAY_SPEED)) return false;
    this.setPath(car, path, steps.map(st => st.tile), steps.map(st => st.dir));
    return true;
  }

  private setPath(car: Car, path: Path, tiles: Tile[], dirs: number[]): void {
    car.path = path;
    car.tiles = tiles;
    car.dirs = dirs;
    car.finalDir = dirs[dirs.length - 1];
    car.s = 0;
    car.seg = 0;
    car.ev = 0;
    car.permitted = false;
    car.movement = null;
    car.stuck = 0;
    car.stuckTotal = 0;
    car.routeInvalid = false;
    car.roadEditPending = false;
    car.roadRejoinUntil = undefined;
    car.parking = undefined;
  }

  // ── Perception ────────────────────────────────────────────

  private hashKey(cx: number, cz: number): number {
    return (cx + 16) * 4096 + (cz + 16);
  }

  private buildHash(): void {
    this.hash.clear();
    for (const car of this.cars) {
      const key = this.hashKey(Math.floor(car.x), Math.floor(car.z));
      let bucket = this.hash.get(key);
      if (!bucket) {
        bucket = [];
        this.hash.set(key, bucket);
      }
      bucket.push(car);
    }
  }

  /** Keep the usual car buffer, but let full-size freight vehicles occupy their trailer's length. */
  private trafficHalfLength(car: Car): number {
    if (car === this.player) return this.pedestrian?.radius ?? Math.max(HALF, this.playerExtents.halfLength);
    return car.mesh?.userData.trafficScale ? Math.max(HALF, bodyExtents(car.mesh).halfLength) : HALF;
  }

  /** Test the moving body along this frame's travel, including the space between poses. */
  private checkPedestrianImpact(car: Car, x: number, z: number, dt: number): void {
    const p = this.player;
    const foot = this.pedestrian;
    if (!p || !foot?.onImpact || dt <= 0 || Math.abs(car.mesh.position.y - foot.y) > 0.16) return;
    const dx = car.x - x, dz = car.z - z;
    const travel = Math.hypot(dx, dz);
    if (travel < 1e-6 || (p.x - x) * dx + (p.z - z) * dz <= 0) return;
    const { halfLength, halfWidth } = bodyExtents(car.mesh);
    const length = halfLength + foot.radius, width = halfWidth + foot.radius;
    if (Math.hypot(p.x - x, p.z - z) > Math.hypot(length, width) + travel) return;
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    const steps = Math.ceil(travel / foot.radius);
    for (let i = 1; i <= steps; i++) {
      const rx = p.x - (x + dx * i / steps), rz = p.z - (z + dz * i / steps);
      if (Math.abs(rx * c - rz * s) > length || Math.abs(rx * s + rz * c) > width) continue;
      foot.onImpact(travel / dt, dx / travel, dz / travel);
      return;
    }
  }

  private query(x: number, z: number, r: number): Car[] {
    const out = this.nearby;
    out.length = 0;
    for (let cx = Math.floor(x - r); cx <= Math.floor(x + r); cx++) {
      for (let cz = Math.floor(z - r); cz <= Math.floor(z + r); cz++) {
        const bucket = this.hash.get(this.hashKey(cx, cz));
        if (bucket) for (const car of bucket) out.push(car);
      }
    }
    return out;
  }

  /**
   * Distance along this car's path to the first car sitting on it, between
   * sFrom and sTo. Returns the gap from this car's front to that car's rear.
   */
  private findOnPath(car: Car, sFrom: number, sTo: number, slowOnly: boolean): { other: Car; gap: number } | null {
    const { xs, zs, ss } = car.path;
    const [mx, mz] = positionAt(car.path, (sFrom + sTo) / 2, car.seg);
    const reach = (sTo - sFrom) / 2 + 0.8;
    const candidates = this.query(mx, mz, reach);
    const p = this.player;
    if (p && (!this.pedestrian || this.pedestrian.yield)
      && Math.abs(p.x - mx) <= reach + 1 && Math.abs(p.z - mz) <= reach + 1) candidates.push(p);
    let best: { other: Car; gap: number } | null = null;
    let k0 = car.seg;
    while (k0 > 0 && ss[k0] > sFrom) k0--;
    while (k0 < ss.length - 2 && ss[k0 + 1] < sFrom) k0++;

    const carY = car.mesh.position.y;
    for (const other of candidates) {
      // Cars standing in their bays are beside the aisle, never in the way.
      if (other === car || other.lotSlot || (slowOnly && other.v > 0.6)) continue;
      const otherY = other === p ? this.playerY : other.mesh.position.y;
      if (Math.abs(carY - otherY) >= 0.25) continue;
      const ohx = Math.cos(other.yaw);
      const ohz = -Math.sin(other.yaw);
      for (let k = k0; k < ss.length - 1 && ss[k] <= sTo; k++) {
        const ax = xs[k], az = zs[k];
        const bx = xs[k + 1] - ax, bz = zs[k + 1] - az;
        const len2 = bx * bx + bz * bz;
        if (len2 === 0) continue;
        // The last segment extends past the path end: a car parking still
        // has to stop short of whoever is queued just beyond its spot.
        const tMax = k === ss.length - 2 ? 1 + (this.trafficHalfLength(car) + this.trafficHalfLength(other)) / Math.sqrt(len2) : 1;
        const t = Math.min(tMax, Math.max(0, ((other.x - ax) * bx + (other.z - az) * bz) / len2));
        const dx = other.x - (ax + bx * t);
        const dz = other.z - (az + bz * t);
        // A car crossing at an angle blocks more of the lane than its centre suggests.
        const len = Math.sqrt(len2);
        const tol = other === p && this.pedestrian
          ? bodyExtents(car.mesh).halfWidth + this.pedestrian.radius
          : LANE_TOL + CROSS_TOL * Math.abs(ohx * bz - ohz * bx) / len;
        if (dx * dx + dz * dz > tol * tol) continue;
        const along = ss[k] + len * t;
        if (along <= car.s + 0.02 || along < sFrom || along > sTo) continue;
        const gap = along - car.s - this.trafficHalfLength(car) - this.trafficHalfLength(other);
        if (!best || gap < best.gap) best = { other, gap };
        break;
      }
    }
    return best;
  }

  private scanLeader(car: Car): void {
    const look = Math.min(3.5, 1 + (car.v * car.v) / (2 * BRAKE) + this.trafficHalfLength(car) * 2);
    const hit = this.findOnPath(car, car.s, car.s + look + this.trafficHalfLength(car), false);
    if (hit) {
      car.leader = hit.other;
      car.leaderGap = hit.gap;
    }
  }

  // ── Junction control ──────────────────────────────────────

  private movementFor(car: Car, e: PathEvent): Movement {
    return { car, inDir: e.inDir, outDir: e.outDir, arrival: this.time, frame: this.frame };
  }

  private stopAt(car: Car, dist: number): void {
    car.controlGap = Math.min(car.controlGap, dist);
  }

  private grant(car: Car, e: PathEvent): void {
    car.permitted = true;
    if (e.junction) {
      car.movement = e.junction.waiting.get(car) ?? this.movementFor(car, e);
      e.junction.waiting.delete(car);
      e.junction.occupants.push(car.movement);
    }
  }

  private control(car: Car): void {
    if (car.manual || car.leaving >= 0) return;

    // Stop cleanly before any closed rail level crossing ahead on our route
    if (this.crossingClosed) {
      const step = this.currentStep(car);
      const curTile = car.tiles[step];
      const alreadyOnCrossing = Boolean(curTile && (curTile.railCrossing || this.crossingClosed(curTile.x, curTile.z)));
      if (!alreadyOnCrossing) {
        const front = car.s + this.trafficHalfLength(car);
        for (let k = step + 1; k <= Math.min(car.tiles.length - 1, step + 4); k++) {
          const t = car.tiles[k];
          if (!t || !this.crossingClosed(t.x, t.z)) continue;
          const stopS = car.path.stepS[k] - 0.16;
          const dist = stopS - front;
          if (dist >= -0.05 && dist <= APPROACH + 0.8) {
            this.stopAt(car, Math.max(0, dist));
            break;
          }
        }
      }
    }

    if (car.parking) this.giveWayAtLot(car, car.parking);

    const e = car.path.events[car.ev];
    if (!e || car.permitted) return;
    const front = car.s + this.trafficHalfLength(car);
    if (front >= e.sEntry) {
      car.permitted = true;
      return;
    }
    const dist = e.sEntry - front;
    if (dist > APPROACH) return;
    const first = car.leaderGap >= dist + MIN_GAP;

    if (e.junction) {
      const j = e.junction;
      j.counting[isXAxis(e.inDir) ? 0 : 1]++;
      if (j.control === 'signal') {
        if (!first) return this.stopAt(car, dist);
        const light = signalFor(j, e.inDir);
        if (light === 'red') return this.stopAt(car, dist);
        if (light === 'yellow') {
          // Too close to stop comfortably: carry on through.
          if (dist <= (car.v * car.v) / (2 * BRAKE_MAX) + 0.05) this.grant(car, e);
          else this.stopAt(car, dist);
          return;
        }
        if (dist > Math.max(0.5, (car.v * car.v) / (2 * BRAKE) + 0.1)) return;
        // Green still means giving way to whoever is already crossing your path
        // (left turns against oncoming traffic, merges into the same exit).
        const mine = this.movementFor(car, e);
        for (const other of j.occupants) {
          if (other.car !== car && movementsConflict(mine, other)) return this.stopAt(car, dist);
        }
        if (!this.exitClear(car, e)) return this.stopAt(car, dist);
        return this.grant(car, e);
      }
      this.yieldAt(car, e, j, dist, first);
      return;
    }

    // Roundabout: give way to traffic already circulating.
    this.stopAt(car, dist);
    if (!first || dist > DECIDE) return;
    const ra = e.roundabout!;
    for (const other of this.query(ra.cx, ra.cz, ra.radius + 1.3)) {
      if (other === car) continue;
      const oe = other.path.events[other.ev];
      if (!oe || oe.roundabout !== ra) continue;
      const halfLength = this.trafficHalfLength(other);
      if (other.s + halfLength < oe.sEntry || other.s - halfLength > oe.sExit) continue;
      const angle = Math.atan2(other.z - ra.cz, other.x - ra.cx);
      const upstream = ((angle - e.mergeAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      if (upstream < 1.7 || upstream > Math.PI * 2 - 0.5) return;
    }
    car.controlGap = Infinity;
    this.grant(car, e);
  }

  /** All-way give-way: first come, first served among crossing movements. */
  private yieldAt(car: Car, e: PathEvent, j: Junction, dist: number, first: boolean): void {
    this.stopAt(car, dist);
    if (!first || dist > DECIDE || !this.exitClear(car, e)) {
      j.waiting.delete(car);
      return;
    }
    let mine = j.waiting.get(car);
    if (!mine) {
      mine = this.movementFor(car, e);
      j.waiting.set(car, mine);
    }
    mine.frame = this.frame;
    for (const other of j.occupants) {
      if (other.car !== car && movementsConflict(mine, other)) return;
    }
    for (const other of j.waiting.values()) {
      if (other === mine || other.frame < this.frame - 1) continue;
      const waitingCar = other.car as Car;
      const event = waitingCar.path.events[waitingCar.ev];
      // An earlier arrival whose exit has since filled must let ready cars go.
      if (!event || !this.exitClear(waitingCar, event)) continue;
      if (other.arrival < mine.arrival && movementsConflict(mine, other)) return;
    }
    car.controlGap = Infinity;
    this.grant(car, e);
  }

  /** Don't enter a junction unless there is room to leave it. */
  private exitClear(car: Car, e: PathEvent): boolean {
    if (e.sExit >= car.path.length - 0.05) return true;
    return !this.findOnPath(car, e.sExit - 0.1, Math.min(car.path.length, e.sExit + this.trafficHalfLength(car) * 2 + 0.3), true);
  }

  /** Waiting for a light/give-way, directly or behind a queue that is. */
  private waitingLegitimately(car: Car, depth = 0): boolean {
    if (car.waitMemo) return car.waitMemo > 0;
    let result = false;
    if (Number.isFinite(car.controlGap) && car.controlGap <= car.leaderGap) result = true;
    else if (car.leader && depth < 30) result = this.waitingLegitimately(car.leader, depth + 1);
    car.waitMemo = result ? 1 : -1;
    return result;
  }

  // ── Motion ────────────────────────────────────────────────

  private requestRetirement(car: Car): void {
    if (car.manual || car.retiring) return;
    car.retiring = true;
    car.retryAt = this.time;
  }

  /** Install a path authored from the current pose, without a backward connector. */
  private continueFromHere(car: Car, path: Path, tiles: Tile[], dirs: number[]): void {
    car.path.events[car.ev]?.junction?.waiting.delete(car);
    this.setPath(car, path, tiles, dirs);
  }

  /** Sends a car on from where it is and off the map through `gate`, if it can get there. */
  private driveOut(net: RoadNetwork, car: Car, from: Tile, dir: number, gate: EdgeGate): boolean {
    const steps = from === gate.tile ? [{ tile: from, dir }]
      : net.findRoute(from, [dir], { tile: gate.tile, exitDir: gate.dir }, car);
    if (!steps) return false;
    const path = net.buildPath({ steps, entering: false, exitDir: gate.dir }, net.lanePreference(from, dir, car.x, car.z), car);
    this.continueFromHere(car, path, steps.map(st => st.tile), steps.map(st => st.dir));
    car.exiting = true; car.entering = false;
    car.garage = undefined; car.departurePlanned = false;
    return true;
  }

  /** A departure is valid only at an actual map boundary or enclosed garage. */
  private planDeparture(car: Car): boolean {
    const net = this.network;
    const approach = car.constructionTrip?.phase === 'returning' ? car.tiles[this.currentStep(car)] : undefined;
    const from = net?.tileAt(Math.floor(car.x), Math.floor(car.z))
      ?? (approach && net?.tileAt(approach.x, approach.z));
    if (!net || !from) return false;
    const dir = car.dirs[this.currentStep(car)] ?? car.finalDir;
    // Service vehicles prefer their home bay. Ambient cars use a nearby garage
    // only when no map exit is reachable.
    const garages = [...this.depots.values()].sort((a, b) =>
      Number(b.id === car.service?.home) - Number(a.id === car.service?.home)
      || Math.hypot(a.tile.x - car.x, a.tile.z - car.z) - Math.hypot(b.tile.x - car.x, b.tile.z - car.z));
    const garageRoute = (depot: Depot): boolean => {
      const local = from === depot.tile ? this.garageEntryPath(car, depot) : null;
      const trip = local ? { steps: [{ tile: from, dir }], path: local }
        : this.planTrip(net, from, [dir], depot.tile, car);
      if (!trip) return false;
      if (!local && !this.appendDriveway(trip.path, depot, trip.steps[trip.steps.length - 1].dir, DRIVEWAY_SPEED)) return false;
      this.continueFromHere(car, trip.path, trip.steps.map(st => st.tile), trip.steps.map(st => st.dir));
      car.exiting = false; car.garage = depot.id; car.departurePlanned = true;
      if (car.service) { car.service.dwell = 0; car.service.returning = true; }
      return true;
    };
    const home = car.service && this.depots.get(car.service.home);
    if (home && garageRoute(home)) return true;
    const exits = [...net.exits].sort((a, b) =>
      Math.hypot(a.tile.x - car.x, a.tile.z - car.z) - Math.hypot(b.tile.x - car.x, b.tile.z - car.z));
    for (const gate of exits) {
      if (!this.driveOut(net, car, from, dir, gate)) continue;
      car.departurePlanned = true;
      if (car.service) car.service.dwell = 0;
      return true;
    }
    for (const depot of garages) if (garageRoute(depot)) return true;
    return false;
  }

  /** Whether a car is on a road that has since become unconnected (not one the player is in or has driven). */
  private isCutOff(car: Car): boolean {
    if (car.manual || car.lotSlot || car.roadEditPending || car.s < (car.roadRejoinUntil ?? 0) || car === this.riding || !this.network) return false;
    // On a depot's driveway, the road it is leaving or heading for decides.
    const at = this.network.tileAt(Math.floor(car.x), Math.floor(car.z)) ?? car.tiles[this.currentStep(car)];
    return !!at && !at.connected;
  }

  /** Advances one car; only removes it beyond the map, fully inside a garage, or on an unconnected road. */
  private move(car: Car, dt: number): boolean {
    if (!car.manual && !car.roadEditPending && this.freightStop(car, dt)) return true;
    if (!car.manual && this.moveConstructionCrew(car)) return true;
    if (!car.manual && this.moveEmergencyCrew(car, dt)) return true;
    if (car.roadEditPending && !car.manual) {car.v=0;car.age+=dt;return true;}
    // A pedestrian may be standing in the doorway. Keep traffic stopped until it shuts.
    if (!car.manual && (this.pedestrian?.boarding === car.mesh || vehicleDoorsInUse(car.mesh))) {
      car.v = 0;
      return true;
    }
    if (car.manual) {
      car.age += dt;
      if (car.manual === 'parked' && car.knock) this.slide(car, car.knock, dt);
      // Tow a wreck once nobody is around to see it go.
      return car.wreckedAt === undefined || this.time - car.wreckedAt < WRECK_SECONDS
        || car === this.riding || this.driverNear(car.x, car.z, WRECK_TOW_DISTANCE);
    }
    if (this.isCutOff(car)) return false;
    const sv = car.service;
    car.mesh.scale.setScalar(sv ? 1 : car.mesh.userData.trafficScale ?? CAR_SCALE);
    if (car.leaving >= 0) {
      const bay = this.depots.get(car.garage ?? (sv?.returning ? sv.home : ''));
      if (!bay || Math.hypot(car.x - bay.bayX, car.z - bay.bayZ) >= 0.05) {
        car.leaving = -1; car.mesh.visible = true;
        car.departurePlanned = false; car.routeInvalid = true;
        this.requestRetirement(car);
      }
    }
    if (car.garage && !this.depots.has(car.garage)) {
      car.garage = undefined; car.departurePlanned = false; car.routeInvalid = true;
      this.requestRetirement(car);
    }
    if (car.retiring && !car.departurePlanned && this.time >= (car.retryAt ?? 0)) {
      car.retryAt = this.time + ROUTE_RETRY_SECONDS;
      if (!this.planDeparture(car) && car.routeInvalid) this.extendRide(car, true);
    }
    if (car.routeInvalid) {
      // A bulldozed road cannot justify deleting a visible car.
      car.v = 0; car.age += dt;
      return true;
    }
    if (car.leaving >= 0) {
      // The enclosed bay is the only place a car is hidden before disposal.
      car.leaving += dt;
      car.mesh.visible = false;
      return car.leaving < 0.05;
    }
    if (sv && sv.dwell > 0 && !car.retiring) {
      car.v = 0;
      car.age += dt;
      sv.dwell -= dt;
      if (sv.dwell <= 0) {
        if (sv.emergencyId) {
          const resolvedId = sv.emergencyId;
          sv.emergencyId = undefined; sv.stopsLeft = 0;
          this.notifyEmergencyResolved(resolvedId);
        }
        if (!this.continueService(car)) this.requestRetirement(car);
      }
      this.place(car, dt);
      advanceVehicleWheels(car.mesh, 0, 0, dt); // a cart's horse settles into a stand
      return true;
    }
    const path = car.path;
    car.age += dt;
    car.ghost -= dt;
    // Animal-drawn vehicles: gait-paced cruise, slower through turns, gentle pull-away and braking.
    const draft = draftOfMesh(car.mesh);
    const draftProfileNow = draft ? draftProfile(draft) : null;
    const heavyModel = draftProfileNow ? null : heavyModelOf(car.mesh);
    const heavy = heavyModel ? HEAVY_TRAFFIC[heavyModel] : null;
    const brakeEase = draftProfileNow ? BRAKE * 0.45 : BRAKE;
    let vmax = path.speed[car.seg];
    // Animal-drawn vehicles already move at their gait pace. Other era service vehicles (handcarts, litters)
    // keep their era pace on every leg of a trip.
    const eraPace = car.service || car.constructionTrip ? (car.mesh.userData.serviceSpeedFactor as number | undefined) : undefined;
    if (draftProfileNow) vmax = draftTrafficSpeed(draftProfileNow, vmax, pathTopSpeed(path));
    else if (eraPace !== undefined && eraPace !== 1) vmax *= eraPace;
    if (heavy) vmax *= heavy.pace;
    for (let k = car.seg + 1; k < path.ss.length - 1 && path.ss[k] < car.s + 2; k++) {
      const ahead = draftProfileNow ? draftTrafficSpeed(draftProfileNow, path.speed[k], pathTopSpeed(path)) : path.speed[k];
      vmax = Math.min(vmax, Math.sqrt(ahead ** 2 + 2 * brakeEase * Math.max(0, path.ss[k] - car.s)));
    }
    if (!car.exiting) vmax = Math.min(vmax, Math.sqrt(2 * brakeEase * Math.max(0, path.length - car.s)) + 0.15);
    const leaderDraft = car.leader?.mesh ? draftOfMesh(car.leader.mesh) : null;
    const gap = MIN_GAP + (draftProfileNow ? DRAFT_FOLLOW_GAP : 0) + (leaderDraft ? FOLLOW_DRAFT_GAP : 0);
    const leaderFree = car.ignoreLeader || car.ghost > 0 ? Infinity : car.leaderGap - gap;
    const free = Math.min(leaderFree, car.controlGap - 0.03);
    const target = Math.min(vmax, Math.sqrt(2 * brakeEase * Math.max(0, free)));
    const accel = draftProfileNow ? Math.min(ACCEL, draftProfileNow.accel / TRAFFIC_KMH_PER_CELL * 1.3) : ACCEL * (heavy?.accel ?? 1);
    const brakeMax = draftProfileNow ? BRAKE_MAX * 0.4 : BRAKE_MAX;
    car.v = target > car.v ? Math.min(target, car.v + accel * dt) : Math.max(target, car.v - brakeMax * dt);
    let ds = car.v * dt;
    if (ds > free) ds = Math.max(0, free);
    const previousS = car.s, previousYaw = car.yaw;
    car.s = Math.min(path.length, car.s + ds);

    if (car.v < 0.05) {
      if (!this.waitingLegitimately(car)) { car.stuck += dt; car.stuckTotal += dt; }
    } else {
      car.stuck = 0;
      car.stuckTotal = Math.max(0, car.stuckTotal - dt * 2);
    }
    if (car.stuck > DEADLOCK_SECONDS) { car.ghost = GHOST_SECONDS; car.stuck = 0; }
    if (car.stuckTotal > STUCK_REROUTE_SECONDS && car !== this.riding && !sv?.emergencyId) this.requestRetirement(car);

    this.place(car, dt);
    if (car.exiting && this.border && this.crossBorder(car)) return false;
    const travelled = (car.s - previousS) * (car.parking && previousS < car.parking.reverseS ? -1 : 1);
    const steer = Math.abs(travelled) > 1e-6 ? Math.max(-.55, Math.min(.55, Math.atan(.22 * angleDelta(previousYaw, car.yaw) / travelled))) : 0;
    advanceVehicleWheels(car.mesh, travelled * CELL_SIZE, steer, dt);
    if (car.parking?.way === 'out' && car.s > car.parking.edgeS + 0.6) car.parking = undefined;
    if (car.s >= path.length - 1e-3) {
      if (car.parking?.way === 'in') { this.parkInBay(car, car.parking); return true; }
      if (this.arriveFreight(car)) return true;
      if (car.constructionTrip?.phase === 'driving') { this.arriveConstruction(car); return true; }
      if (car === this.riding && !sv && this.extendRide(car)) return true;
      if (car.exiting) {
        const size = this.network?.size ?? Infinity;
        // The whole vehicle must have crossed the city boundary.
        const halfLength = this.trafficHalfLength(car);
        if (car.x < -halfLength || car.z < -halfLength || car.x > size + halfLength || car.z > size + halfLength) return false;
        car.exiting = false; car.departurePlanned = false;
        this.requestRetirement(car);
      }
      const garage = this.depots.get(car.garage ?? (sv?.returning ? sv.home : ''));
      if (garage && Math.hypot(car.x - garage.bayX, car.z - garage.bayZ) < 0.05) {
        if (sv) {
          garage.next = Math.max(garage.next, this.time + rand(SERVICE_PROFILES[sv.kind].rest));
          sv.parkedInBay = true;
        }
        car.leaving = 0; car.mesh.visible = false;
        return true;
      }
      if (sv && !car.retiring) {
        if (sv.returning) this.requestRetirement(car);
        else {
          if (sv.emergencyId) this.notifyEmergencyArrived(sv.emergencyId, car);
          else if (sv.kind === 'garbage' && this.emergencyCrews) {
            const stopId = `garbage-stop:${car.id}:${Math.round(this.time * 100)}`;
            if (this.emergencyCrews.deploy({
              id: car.id, incidentId: stopId, kind: 'garbage', garbageMode: 'trash',
              x: car.x, z: car.z, yaw: car.yaw, mesh: car.mesh, ...bodyExtents(car.mesh),
            })) sv.crew = { incidentId: stopId, returning: false };
          }
          sv.dwell = this.arrivalDwell(sv); car.v = 0;
          const fare = sv.fare;
          if (fare?.stage === 'coming') {
            fare.stage = 'waiting';
            sv.dwell = CAB_PICKUP_WAIT;
          } else if (fare?.stage === 'carrying') {
            fare.stage = 'arrived';
            sv.dwell = CAB_DROP_WAIT;
          }
        }
      } else if (!sv && this.time >= (car.retryAt ?? 0)) {
        car.retryAt = this.time + ROUTE_RETRY_SECONDS;
        if (this.headForParking(car) || this.extendRide(car)) return true;
      }
      car.v = 0;
    }
    return true;
  }

  /** Continue an ambient trip, or recover on a newly restored road, without teleporting. */
  private extendRide(car: Car, fromCurrent = false): boolean {
    const net = this.network;
    const last = car.tiles[car.tiles.length - 1];
    const from = fromCurrent ? net?.tileAt(Math.floor(car.x), Math.floor(car.z)) : last ? net?.tileAt(last.x, last.z) : null;
    if (!net || !from || !net.endpoints.length) return false;
    const dir = car.dirs[fromCurrent ? this.currentStep(car) : car.dirs.length - 1] ?? car.finalDir;
    // With the player aboard, some trips go on into a town next door, but never off the map.
    if (car === this.riding && !car.service && this.border && Math.random() < RIDE_ACROSS_SHARE) {
      const across = net.exits.filter(gate => this.border!.joined(gate));
      if (across.length && this.driveOut(net, car, from, dir, pick(across))) return true;
    }
    // A car stays in town for trip after trip, until one of them is a commute; not with the player aboard.
    if (this.commuters && net.exits.length && car !== this.riding && Math.random() < leavingChance(this.commuters)
      && this.driveOut(net, car, from, dir, this.pickGate(net.exits, 'exit'))) return true;
    for (let attempt = 0; attempt < 6; attempt++) {
      const goal = pick(net.endpoints);
      if (goal === from || (attempt < 4 && Math.abs(goal.x - from.x) + Math.abs(goal.z - from.z) < 6)) continue;
      const trip = this.planTrip(net, from, [dir], goal, car);
      if (!trip) continue;
      this.continueFromHere(car, trip.path, trip.steps.map(st => st.tile), trip.steps.map(st => st.dir));
      car.exiting = car.entering = false;
      car.garage = undefined; car.departurePlanned = false;
      return true;
    }
    return false;
  }

  private place(car: Car, dt = 0): void {
    const { xs, zs, ss } = car.path;
    const prevX = car.x, prevZ = car.z, prevYaw = car.yaw;
    while (car.seg < ss.length - 2 && ss[car.seg + 1] <= car.s) car.seg++;
    const k = car.seg;
    const len = ss[k + 1] - ss[k];
    const t = len > 0 ? Math.min(1, Math.max(0, (car.s - ss[k]) / len)) : 0;
    car.x = xs[k] + (xs[k + 1] - xs[k]) * t;
    car.z = zs[k] + (zs[k + 1] - zs[k]) * t;
    const backing = car.parking && ss[k + 1] <= car.parking.reverseS + 1e-6;
    const heading = Math.atan2(-(zs[k + 1] - zs[k]), xs[k + 1] - xs[k]) + (backing ? Math.PI : 0);
    car.yaw = dt > 0 ? car.yaw + angleDelta(car.yaw, heading) * (1 - Math.exp(-dt * 14))
      : car.roadRejoinUntil && car.s===0 ? car.yaw : heading;
    placeOnGround(car.mesh, car.x, car.z, car.yaw, CAR_Y + this.lotRise(car), CAR_REACH);
    const rig = articulatedRigOf(car.mesh);
    if (rig) {
      if (dt <= 0) {
        resetArticulatedRig(rig);
      } else {
        const ds = Math.hypot(car.x - prevX, car.z - prevZ);
        stepArticulatedTrailer(rig, ds, angleDelta(prevYaw, car.yaw));
        updateTrailerPitch(rig, car.x, car.z, car.yaw, pitchOf(car.mesh), groundAt, dt, false);
        syncArticulatedRig(rig);
        const tp = trailerWorldPose(car.x, car.z, car.yaw, rig);
        alignTrailerToRoad(rig.pivot, car.yaw, rig.deltaYaw, tp.centerX, tp.centerZ, groundAt, CAR_REACH);
      }
    }
  }

  /**
   * Once an ambient car leaving the map is over the edge line of a joined
   * gate, the town across takes it. True if it did: the car is no longer ours.
   */
  private crossBorder(car: Car): boolean {
    const net = this.network;
    if (!net || car.service || car.manual || car.retiring && car.departurePlanned) return false;
    const size = net.size;
    if (car.x >= 0 && car.z >= 0 && car.x <= size && car.z <= size) return false;
    const tx = Math.min(size - 1, Math.max(0, Math.floor(car.x)));
    const tz = Math.min(size - 1, Math.max(0, Math.floor(car.z)));
    // Which edge it crossed gives its heading (a rerouted car's finalDir may be stale).
    const dir = car.x > size ? 0 : car.z > size ? 1 : car.x < 0 ? 2 : 3;
    const gate = net.exits.find(g => g.tile.x === tx && g.tile.z === tz && g.dir === dir);
    if (!gate || !this.border!.joined(gate)) return false;
    const model: AmbientModel = {
      pickupColor: car.pickupColor, cheetahColor: car.cheetahColor, miniColor: car.miniColor, civicColor: car.civicColor,
      fiestaColor: car.fiestaColor, kansaiColor: car.kansaiColor, kawasaki: car.kawasaki, ridgeback: car.ridgeback, longhaul: car.longhaul, dafTruck: car.dafTruck,
    };
    if (!this.border!.handOff(gate, { mesh: car.mesh, model, x: car.x, z: car.z, v: car.v })) return false;
    car.handedOff = true;
    this.expected.push(this.time + RETURN_SECONDS);
    return true;
  }

  private removeMesh(car: Car): void {
    this.cancelFreight(car);
    if (car.constructionTrip) {
      this.emergencyCrews?.release(car.constructionTrip.jobId);
      if (car.constructionTrip.phase !== 'returning') this.onConstructionCrewReady?.(car.constructionTrip.siteId);
    }
    if (car.service?.crew) this.emergencyCrews?.release(car.service.crew.incidentId);
    // A car driven into the next town keeps its mesh there.
    if (!car.handedOff) {
      this.scene.remove(car.mesh);
      this.disposeMesh(car.mesh);
    }
    const e = car.path.events[car.ev];
    e?.junction?.waiting.delete(car);
  }

  private disposeMesh(group: THREE.Group): void {
    disposeCarMesh(group);
  }
}

// ── Car model ─────────────────────────────────────────────

let contactShadowTexture: THREE.Texture | null = null;

/** A soft dark oval under the car, shared texture, own geometry and material (cars dispose theirs). */
export function createContactShadow(): THREE.Mesh {
  if (!contactShadowTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d')!;
    const gradient = context.createRadialGradient(32, 32, 4, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(0,0,0,1)');
    gradient.addColorStop(0.55, 'rgba(0,0,0,0.75)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    contactShadowTexture = new THREE.CanvasTexture(canvas);
  }
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.72, 0.4).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: contactShadowTexture, color: 0x050814, transparent: true, opacity: 0.58,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
  );
  shadow.name = 'contact-shadow';
  shadow.position.y = 0.006;
  shadow.renderOrder = -1;
  return shadow;
}

export function disposeCarMesh(group: THREE.Group): void {
  detachCarOccupants(group);
  disposeEmergencyVehicleDoors(group);
  disposeVehicleDoors(group);
  disposeVehicleDamage(group);
  if (typeof group.userData.disposeVehicle === 'function') { group.userData.disposeVehicle(); return; }
  if (typeof group.userData.disposePickup === 'function') { group.userData.disposePickup(); return; }
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      if (child.material instanceof THREE.Material) {
        child.material.dispose();
      }
    }
  });
}
