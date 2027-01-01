import {rejoinRailPath} from './rejoinRailPath.js';
import {projectOnFreeform} from './FreeformNetwork.js';
import { freeformTransportKey } from '@cityzen/shared';
import { operatingCity } from '@cityzen/shared';
import * as THREE from 'three';
import { createClass47Car, loadClass47 } from './Class47Train.js';
import { createOldTram, loadOldTram } from './OldTram.js';
import { createVintageTramCar, loadVintageTram, VINTAGE_TRAM_OFFSETS } from './VintageTram.js';
import { createGlinkSection, GLINK_SECTION_OFFSETS, loadGlinkTram } from './GlinkTram.js';
import { coupledOffsets, createDLCTrainCar, dlcTrainFor, getDLCTrain, loadDLCTrain } from './DLCTrainModels.js';
import { createTransperthCar, loadTransperthModels } from './TransperthTrain.js';
import {
  BuildingType,
  CELL_SIZE,
  evaluateRailNetwork,
  isRailBuilding,
  isRoad,
  type CityState,
  type PlacedBuilding,
  type RailStationNetworkInfo,
} from '@cityzen/shared';
import {
  LANE_OFFSET,
  RailNetwork,
  joinRailPaths,
  sampleRailPath,
  sliceRailPath,
  type RailPath,
  type RailPoints,
  type RailSample,
  type RailStep,
  type RailStop,
  type RailTile,
} from './RailNetwork.js';
import { commuterFlow, pickWeighted, type CommuterFlow } from './commuterFlow.js';
import { placeOnGround } from './ground.js';

/** Commuters by train for each train they add to the timetable. */
const RIDERS_PER_TRAIN = 100;
/** However busy the line, it stays this much likelier at most for a train to take it than to call at a station. */
const MAX_LINE_WEIGHT = 4;

export type TrainKind = 'commuter' | 'express' | 'freight';
export type CommuterModel = 'transperth' | 'glink' | 'old-tram' | 'vintage-tram' | 'class47' | `dlc:${string}`;
/** The pack train a model names, unless its pack has gone. */
const dlcTrain = (model?: CommuterModel) => model?.startsWith('dlc:') ? getDLCTrain(model.slice(4)) : undefined;
const electricTram = (model?: CommuterModel): boolean => model === 'glink' || model === 'old-tram' || model === 'vintage-tram';
const commuterModelFor = (kind: TrainKind, id: number): CommuterModel => kind !== 'commuter' || id % 4 === 0 ? 'class47'
  : kind === 'commuter' && id % 6 === 0 ? 'vintage-tram'
  : kind === 'commuter' && id % 3 === 0 ? 'old-tram'
  : kind === 'commuter' && id % 2 === 0 ? 'glink' : 'transperth';
export type TrainPhase = 'running' | 'boarding' | 'departing';

export interface ActiveTrainInfo {
  id: number;
  kind: TrainKind;
  phase: TrainPhase;
  x: number;
  z: number;
  destinationName: string;
}

export interface BuildingRailStatus {
  networkInfo: RailStationNetworkInfo | null;
  trains: ActiveTrainInfo[];
  canDispatch: boolean;
  /** Friendly name of the station, e.g. "North Station". */
  stationName: string | null;
  /** Train services that call at this station. */
  servedBy: TrainKind[];
}

/** What a passenger riding a train needs to know. */
export interface TrainRideInfo {
  id: number;
  kind: TrainKind;
  phase: TrainPhase;
  x: number;
  z: number;
  yaw: number;
  v: number;
  /** Seconds left at the platform while boarding. */
  dwell: number;
  carCount: number;
  /** Station the train is standing at, if boarding. */
  atStation: string | null;
  nextStop: string | null;
  /** Distance to the next stop, in cells. */
  nextStopDistance: number;
  finalDestination: string;
  /** The train is fading away (track demolished, or it left the map). */
  gone: boolean;
}

export interface TrainMarker {
  x: number;
  z: number;
  yaw: number;
  length: number;
  kind: TrainKind;
}

/** One carriage's oriented bounding box in cell coordinates, for player and vehicle collision. */
export interface TrainCarHull {
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly yaw: number;
  readonly vx: number;
  readonly vz: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly height: number;
  /** Absolute speed of the train, in cells/s. */
  readonly speed: number;
}

interface TrainCar {
  /** Imported cars own only dynamic materials; geometry and atlas stay cached. */
  dispose?: () => void;
  setCabFacing?: (forward: boolean) => void;
  nightWindowIntensity?: number;
  reverse?: () => void;
  /** Moves what moves on the car, given the seconds passed and the train's speed. */
  animate?: (dt: number, speed: number) => void;
  /** Length over the couplers, and whether it is the engine or its tender: cars of a pack's train. */
  length?: number;
  engine?: boolean;
  /** Seconds until an engine that has run round its train stands there in full. */
  appearing?: number;
  mesh: THREE.Group;
  windowMats: THREE.MeshStandardMaterial[];
  /** Cab-end lamp: white headlight when leading, red tail light when trailing. */
  lampMat: THREE.MeshStandardMaterial | null;
}

interface PlannedStop {
  s: number;
  buildingId: string;
}

interface Point {
  x: number;
  z: number;
}

interface AheadPoint extends Point {
  /** Distance ahead of the train's nose. */
  d: number;
}

/** A train driving across a border, as the town it is entering needs to know it. */
export interface CrossingTrain {
  kind: TrainKind;
  commuterModel: CommuterModel;
  v: number;
  /** How far the nose already is past the border line. */
  past: number;
}

/**
 * The rail borders this town shares with neighbouring towns that run their
 * own trains (see RegionView): trains drive across joined portals, the
 * carriages on each side drawn by that side's town.
 */
export interface TrainBorder {
  /** Whether the town across this portal takes trains through it heading `dir`, or sends them. */
  joined(tile: { x: number; z: number }, dir: number, leaving: boolean): boolean;
  /**
   * Hands a train whose nose has reached the border to the town across. Returns
   * that town's train, whose progress keeps this side's carriages in step; null
   * if it was not taken.
   */
  handOff(tile: { x: number; z: number }, dir: number, train: CrossingTrain): ReceivedTrain | null;
}

/** A train as the town it drove into runs it. */
export interface ReceivedTrain {
  trains: TrainManager;
  id: number;
  /** How far along its path it is; null once it is gone. */
  progress(): number | null;
}

interface Train {
  id: number;
  /** Driving into the next town: this side's carriages follow that town's train, which reports its s. */
  follow?: { lead: ReceivedTrain; s: number; leadS: number };
  /** Only the carriages within this town's map are drawn, the rest being the next town's. */
  clip?: boolean;
  kind: TrainKind;
  cars: TrainCar[];
  carSpacing: number;
  carOffsets?: readonly number[];
  commuterModel?: CommuterModel;
  path: RailPath;
  s: number;
  v: number;
  phase: TrainPhase;
  dwell: number;
  age: number;
  leaving: number;
  railEditPending?: boolean;
  railMergeEnd?: number;
  /** Distance coordinate offset used by a neighbouring town following this formation. */
  railProgressOffset?: number;
  /** Keep old crossing barriers shut while the retained carriage trail still occupies them. */
  railCrossings?: Map<string, readonly string[]>;
  originBuildingId: string | null;
  destBuildingId: string | null;
  destTile: RailTile;
  destIsEdge: boolean;
  lastHeadingDir: number;
  /** Station calls still ahead on this leg (the final destination is the path end). */
  stops: PlannedStop[];
  /** Building being served while boarding. */
  dwellAt: string | null;
  x: number;
  z: number;
  yaw: number;
  /** Seconds spent held at a standstill by other trains. */
  stalled: number;
  /** Seconds left ignoring other trains, to break a rare gridlock. */
  ghost: number;
  /** Sampled outline of the whole train, refreshed every frame. */
  body: Point[];
  /** Sampled track ahead of the nose, as far as the train needs to see to stop. */
  ahead: AheadPoint[];
  /**
   * Opposite-track stretch a train has claimed to run into a platform it will reverse at.
   * Others keep out until it has turned round and left.
   */
  reserve: Point[];
  /** This leg ends at a platform the train reverses at, approached on the opposite track. */
  wrongWay: boolean;
  /** The opposite-track stretch has been checked clear and claimed. */
  committed: boolean;
  /** Distance the train may run while waiting to claim its stretch (Infinity when not waiting). */
  commitHold: number;
  /** Where the nose waits for the claim: on plain track, clear of junctions and road crossings. */
  claimS: number;
  /** Where the train plans to head after this leg. */
  nextTarget: Endpoint | null;
  /** It will leave this leg's destination the way it came in. */
  reverseAtEnd: boolean;
  /** Seconds spent waiting to claim the opposite track. */
  claimWait: number;
  /**
   * For a train reversing the plain way: the stretch of the opposite track its departure
   * crossover will use, claimed before it leaves (null until claimed).
   */
  departClaim: Point[] | null;
  /** The crossover stretch a train is waiting to claim; nobody else may newly claim over it. */
  pendingDepart: Point[] | null;
  /** How the current leg was built, so it can be rebuilt without its end crossover. */
  leg: LegRecipe;
  /** Closest distance ahead the train must stop short of, this frame. */
  limit: number;
  /** The train holding this one up, this frame. */
  blocker: Train | null;
}

const ACCEL = 0.72;
const BRAKE = 1.05;
const DWELL_SECONDS = 4.6;
const SHORT_DWELL_SECONDS = 3.2;
const FADE_SECONDS = 0.65;
/** An edge path starts this far outside the map (see RailNetwork.buildPath), so a nose there is on the border. */
const EDGE_LEAD_IN = 1.5;
const CROSSING_WARN_AHEAD = 3.6;
const CROSSING_CLEAR_BEHIND = 0.8;
/** Half the length of one car body. */
const CAR_HALF = 0.3;
/** Two points closer than this are on the same track (parallel tracks are 0.4 apart). */
const CONFLICT_RADIUS = 0.3;
/** Gap kept to the train or junction ahead. */
const SAFETY_GAP = 0.32;
const AHEAD_STEP = 0.2;
/** How far short of the end a train reversing there is wholly on the opposite track. */
const WRONG_TRACK_MARGIN = CAR_HALF + 0.3;
/** Seconds a train waits to claim the opposite track before reversing the plain way instead. */
const CLAIM_PATIENCE = 6;
/** Gap kept clear behind a train that will reverse by crossing over from its tail. */
const TRAIL_GAP = 2.6;
/** How close to the end of its leg a train starts keeping that gap. */
const TRAIL_WINDOW = 9;
/** Seconds a train reversing the plain way waits to claim its crossover before going anyway. */
const DEPART_PATIENCE = 15;
/** A train held up this long checks whether it is caught in a circular wait. */
const STALL_SECONDS = 2.5;
/** Last-resort limit on waiting, whatever the cause. */
const STALL_GIVE_UP = 60;
/** Trains that may be headed for one station at a time (one per track). */
const PLATFORM_CAPACITY = 2;
const GHOST_SECONDS = 4;

const CAR_SPACING: Record<TrainKind, number> = {
  commuter: 0.72,
  express: 0.76,
  freight: 0.7,
};

function trainCarCount(model: CommuterModel): number {
  const dlc = dlcTrain(model);
  if (dlc) return dlc.cars.length;
  return model === 'glink' ? GLINK_SECTION_OFFSETS.length : model === 'old-tram' ? 1 : model === 'class47' ? 4 : 2;
}

/** Offsets of the cars behind the first, for trains whose cars are not all the same length. */
function modelCarOffsets(model: CommuterModel): number[] | undefined {
  if (model === 'glink') return [...GLINK_SECTION_OFFSETS];
  if (model === 'vintage-tram') return [...VINTAGE_TRAM_OFFSETS];
  const dlc = dlcTrain(model);
  return dlc && coupledOffsets(dlc.cars.map(car => car.length));
}

/** Top-speed multipliers on straight track, and through curves & crossings. */
const SPEED_MUL: Record<TrainKind, { straight: number; electrified: number; curve: number }> = {
  commuter: { straight: 1, electrified: 1, curve: 1 },
  express: { straight: 1.15, electrified: 1.45, curve: 1.08 },
  freight: { straight: 0.78, electrified: 0.82, curve: 0.85 },
};

const TRAIN_LABELS: Record<TrainKind, string> = {
  commuter: 'Commuter Train',
  express: 'High-Speed Express',
  freight: 'Freight Train',
};

export const TRAIN_KIND_LABELS = TRAIN_LABELS;

/** Where each service may start and end a trip. */
const TERMINI: Record<TrainKind, ReadonlySet<BuildingType>> = {
  commuter: new Set([BuildingType.TRANS_TRAIN_STATION, BuildingType.RAIL_DEPOT]),
  express: new Set([BuildingType.TRANS_TRAIN_STATION]),
  freight: new Set([BuildingType.RAIL_FREIGHT_YARD]),
};

/** Stations a service calls at on the way. Express and freight run straight through. */
const CALLS_AT: Record<TrainKind, ReadonlySet<BuildingType>> = {
  commuter: new Set([BuildingType.TRANS_TRAIN_STATION]),
  express: new Set(),
  freight: new Set(),
};

const KIND_WEIGHT: Record<TrainKind, number> = {
  commuter: 1,
  express: 0.7,
  freight: 0.8,
};

const STATION_NOUN: Partial<Record<BuildingType, string>> = {
  [BuildingType.TRANS_TRAIN_STATION]: 'Station',
  [BuildingType.RAIL_DEPOT]: 'Depot',
  [BuildingType.RAIL_FREIGHT_YARD]: 'Freight Yard',
};

const COMPASS = ['East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest', 'North', 'Northeast'];

interface LegRecipe {
  steps: readonly RailStep[];
  target: Endpoint;
  prefix: RailPoints | null;
  base: { enterFromEdge?: boolean; crossover?: boolean };
}

interface Endpoint {
  tile: RailTile;
  buildingId: string | null;
  type: BuildingType | null;
  /** Heading when entering the city from off-map (edge portals only). */
  inDir: number | null;
}

function shuffled<T>(arr: readonly T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function railSignature(buildings: readonly PlacedBuilding[]): string {
  let sig = '';
  for (const b of buildings) {
    if (isRailBuilding(b.type) || isRoad(b.type)) {
      sig += `${b.id}@${b.type}:${b.position.x},${b.position.z}${b.orientation ?? ''}${freeformTransportKey(b)};`;
    }
  }
  return sig;
}

function carOffset(train: Pick<Train, 'carSpacing' | 'carOffsets'>, index: number): number {
  return train.carOffsets?.[index] ?? index * train.carSpacing;
}

function trainLength(train: Pick<Train, 'cars' | 'carSpacing' | 'carOffsets'>): number {
  return carOffset(train, train.cars.length - 1);
}

/** Imported stock only. Empty groups reserve the formation while its assets load. */
function createTrainCarMesh(carIdx: number, totalCars: number, isNight: boolean, model: CommuterModel): TrainCar {
  const dlc = dlcTrain(model);
  const car = model.startsWith('dlc:') ? dlc && createDLCTrainCar(dlc, carIdx, isNight)
    : model === 'class47' ? createClass47Car(carIdx, totalCars, isNight)
    : model === 'old-tram' ? createOldTram(isNight)
    : model === 'vintage-tram' ? createVintageTramCar(carIdx)
    : model === 'glink' ? createGlinkSection(carIdx, isNight)
    : createTransperthCar(carIdx === 0, carIdx === totalCars - 1, isNight);
  if (car) return car;
  // No geometry, materials, or substitute vehicles appear before the imported model.
  const mesh = new THREE.Group(); mesh.name = 'train-model-loading';
  mesh.scale.setScalar(CELL_SIZE);
  return { mesh, windowMats: [], lampMat: null, dispose: () => {} };
}

function disposeTrainCar(car: TrainCar): void {
  if (car.dispose) { car.dispose(); return; }
  car.mesh.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.dispose();
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of mats) m.dispose();
  });
}

/**
 * Runs commuter, high-speed express, and freight trains over the city's double-track
 * railway. Each service calls at its own kind of station; trains keep to the right-hand
 * track, look ahead along their route for other trains and give way at junctions, so
 * they never run into or lock up against each other. Also drives level-crossing gates.
 */
export class TrainManager {
  private scene: THREE.Object3D;
  private trains: Train[] = [];
  private network: RailNetwork | null = null;
  private closedCrossings = new Set<string>();
  private railSig = '';
  private enabled = true;
  private isNight = false;
  private maxTrains = 6;
  /** Commuters riding over the town's borders; null when they are not known. */
  private riders: CommuterFlow | null = null;
  private nextId = 1;
  private spawnCooldown = 0;
  private stationNames = new Map<string, string>();
  private ridingId: number | null = null;
  private modelStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private glinkStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private class47Status: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private oldTramStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private vintageTramStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  /** Pack trains being fetched or that could not be, by model. */
  private readonly dlcStatus = new Map<CommuterModel, 'loading' | 'ready' | 'failed'>();
  /** The culture of the town, whose pack may bring its own trains. */
  private cultureId: string | undefined;

  /** Borders shared with neighbouring towns' trains; null keeps every edge a dead end. */
  border: TrainBorder | null = null;

  constructor(scene: THREE.Object3D) {
    this.scene = scene;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clearTrains();
  }

  setMaxTrains(max: number): void {
    this.maxTrains = Math.max(0, max);
  }

  setNight(night: boolean): void {
    if (this.isNight === night) return;
    this.isNight = night;
    for (const train of this.trains) {
      for (const car of train.cars) {
        for (const m of car.windowMats) m.emissiveIntensity = night ? (car.nightWindowIntensity ?? 1.35) : 0.05;
      }
      this.setCabLamps(train);
    }
  }

  getClosedCrossings(): ReadonlySet<string> {
    return this.closedCrossings;
  }

  isCrossingClosed(x: number, z: number): boolean {
    return this.closedCrossings.has(`${x},${z}`);
  }

  clear(): void {
    if (this.modelStatus === 'failed') this.modelStatus = 'idle';
    if (this.glinkStatus === 'failed') this.glinkStatus = 'idle';
    if (this.class47Status === 'failed') this.class47Status = 'idle';
    if (this.oldTramStatus === 'failed') this.oldTramStatus = 'idle';
    if (this.vintageTramStatus === 'failed') this.vintageTramStatus = 'idle';
    this.dlcStatus.clear();
    this.clearTrains();
    this.network = null;
    this.railSig = '';
    this.closedCrossings.clear();
    this.stationNames.clear();
  }

  private ensureCommuterModels(): void {
    if (this.modelStatus !== 'idle') return;
    this.modelStatus = 'loading';
    void loadTransperthModels().then(() => {
      this.modelStatus = 'ready';
      // Upgrade only the current trains. Clearing/switching cities during loading is safe.
      for (const train of this.trains) {
        if (train.kind !== 'commuter' || (train.commuterModel && train.commuterModel !== 'transperth')) continue;
        train.cars = train.cars.map((old, i) => {
          const car = createTransperthCar(i === 0, i === train.cars.length - 1, this.isNight)!;
          car.mesh.position.copy(old.mesh.position);
          car.mesh.quaternion.copy(old.mesh.quaternion);
          car.mesh.scale.copy(old.mesh.scale);
          this.scene.remove(old.mesh); disposeTrainCar(old); this.scene.add(car.mesh);
          return car;
        });
        this.setCabLamps(train);
      }
    }).catch(error => {
      this.modelStatus = 'failed';
      this.retireUnloadedTrains('transperth');
      console.warn('Transperth models unavailable; service suspended until retry.', error);
    });
  }

  private ensureGlinkModel(): void {
    if (this.glinkStatus !== 'idle') return;
    this.glinkStatus = 'loading';
    void loadGlinkTram().then(() => {
      this.glinkStatus = 'ready';
      for (const train of this.trains) {
        if (train.commuterModel !== 'glink') continue;
        train.cars = train.cars.map((old, i) => {
          const car = createGlinkSection(i, this.isNight)!;
          car.mesh.position.copy(old.mesh.position);
          car.mesh.quaternion.copy(old.mesh.quaternion);
          car.mesh.scale.copy(old.mesh.scale);
          this.scene.remove(old.mesh); disposeTrainCar(old); this.scene.add(car.mesh);
          return car;
        });
        this.setCabLamps(train);
      }
    }).catch(error => {
      this.glinkStatus = 'failed';
      this.retireUnloadedTrains('glink');
      console.warn('G:link model unavailable; service suspended until retry.', error);
    });
  }

  private ensureOldTramModel(): void {
    if (this.oldTramStatus !== 'idle') return;
    this.oldTramStatus = 'loading';
    void loadOldTram().then(() => {
      this.oldTramStatus = 'ready';
      for (const train of this.trains) {
        if (train.commuterModel !== 'old-tram') continue;
        train.cars = train.cars.map(old => {
          const car = createOldTram(this.isNight)!;
          car.mesh.position.copy(old.mesh.position); car.mesh.quaternion.copy(old.mesh.quaternion); car.mesh.scale.copy(old.mesh.scale);
          this.scene.remove(old.mesh); disposeTrainCar(old); this.scene.add(car.mesh); return car;
        });
        this.setCabLamps(train);
      }
    }).catch(error => {
      this.oldTramStatus = 'failed';
      this.retireUnloadedTrains('old-tram');
      console.warn('Old tram unavailable; service suspended until retry.', error);
    });
  }

  private ensureVintageTramModel(): void {
    if (this.vintageTramStatus !== 'idle') return;
    this.vintageTramStatus = 'loading';
    void loadVintageTram().then(() => {
      this.vintageTramStatus = 'ready';
      for (const train of this.trains) {
        if (train.commuterModel !== 'vintage-tram') continue;
        train.cars = train.cars.map((old, i) => {
          const car = createVintageTramCar(i)!;
          car.mesh.position.copy(old.mesh.position); car.mesh.quaternion.copy(old.mesh.quaternion); car.mesh.scale.copy(old.mesh.scale);
          this.scene.remove(old.mesh); disposeTrainCar(old); this.scene.add(car.mesh); return car;
        });
        this.setCabLamps(train);
      }
    }).catch(error => {
      this.vintageTramStatus = 'failed';
      this.retireUnloadedTrains('vintage-tram');
      console.warn('Vintage tram unavailable; service suspended until retry.', error);
    });
  }

  private ensureClass47Model(): void {
    if (this.class47Status !== 'idle') return;
    this.class47Status = 'loading';
    void loadClass47().then(() => {
      this.class47Status = 'ready';
      for (const train of this.trains) {
        if (train.commuterModel !== 'class47') continue;
        train.cars = train.cars.map((old, i) => {
          const car = createClass47Car(i, train.cars.length, this.isNight)!;
          car.mesh.position.copy(old.mesh.position); car.mesh.quaternion.copy(old.mesh.quaternion); car.mesh.scale.copy(old.mesh.scale);
          this.scene.remove(old.mesh); disposeTrainCar(old); this.scene.add(car.mesh); return car;
        });
        this.setCabLamps(train);
      }
    }).catch(error => {
      this.class47Status = 'failed';
      this.retireUnloadedTrains('class47');
      console.warn('Class 47 unavailable; service suspended until retry.', error);
    });
  }

  /** The model that runs a service here: the pack's own train if it has one. */
  private modelFor(kind: TrainKind, id: number): CommuterModel {
    const dlc = dlcTrainFor(this.cultureId, kind, id);
    return dlc ? `dlc:${dlc.id}` : commuterModelFor(kind, id);
  }

  private ensureDLCTrain(model: CommuterModel): boolean {
    const spec = dlcTrain(model);
    if (!spec) return false;
    const status = this.dlcStatus.get(model);
    if (status) return status !== 'failed';
    this.dlcStatus.set(model, 'loading');
    void loadDLCTrain(spec).then(() => {
      this.dlcStatus.set(model, 'ready');
      for (const train of this.trains) {
        if (train.commuterModel !== model || train.cars[0]?.mesh.name !== 'train-model-loading') continue;
        train.cars = train.cars.map((old, i) => {
          const car = createTrainCarMesh(i, train.cars.length, this.isNight, model);
          car.mesh.position.copy(old.mesh.position); car.mesh.quaternion.copy(old.mesh.quaternion); car.mesh.scale.copy(old.mesh.scale);
          this.scene.remove(old.mesh); disposeTrainCar(old); this.scene.add(car.mesh); return car;
        });
        this.setCabLamps(train);
      }
    }).catch(error => {
      this.dlcStatus.set(model, 'failed');
      this.retireUnloadedTrains(model);
      console.warn(`DLC train "${spec.id}" unavailable; service suspended until retry.`, error);
    });
    return true;
  }

  private retireUnloadedTrains(model: CommuterModel): void {
    for (const train of this.trains) {
      if (train.commuterModel === model) train.leaving = 0;
    }
  }

  private ensureTrainModel(model: CommuterModel): boolean {
    switch (model) {
      case 'class47': this.ensureClass47Model(); return this.class47Status !== 'failed';
      case 'glink': this.ensureGlinkModel(); return this.glinkStatus !== 'failed';
      case 'vintage-tram': this.ensureVintageTramModel(); return this.vintageTramStatus !== 'failed';
      case 'old-tram': this.ensureOldTramModel(); return this.oldTramStatus !== 'failed';
      case 'transperth': this.ensureCommuterModels(); return this.modelStatus !== 'failed';
      default: return this.ensureDLCTrain(model);
    }
  }

  private clearTrains(): void {
    for (const t of this.trains) this.removeMeshes(t);
    this.trains = [];
    this.ridingId = null;
  }

  private removeMeshes(train: Train): void {
    for (const car of train.cars) {
      this.scene.remove(car.mesh);
      disposeTrainCar(car);
    }
  }

  private syncNetwork(state: CityState): void {
    if (state.cultureId !== this.cultureId) {
      this.cultureId = state.cultureId;
      this.clearTrains(); // Another era's trains take over.
    }
    state = operatingCity(state);
    const sig = railSignature(state.buildings);
    if (sig === this.railSig && this.network) return;
    this.railSig = sig;
    const previous=this.network;
    const net=this.network = new RailNetwork(state.buildings, state.grid.length);
    this.nameStations(net);
    for (const train of this.trains) {
      if (train.leaving >= 0 || train.follow) continue;
      const rear=Math.max(0,train.s-trainLength(train)-CAR_HALF);
      const edited=train.railEditPending || train.path.cellKeys.some((key,i)=>{
        if((train.path.ss[i+1]??train.path.length)<Math.max(rear,train.railMergeEnd??0))return false;
        const old=previous?.tiles.get(key),next=net.tiles.get(key);
        return old?.freeformSegments && (!next || old.buildingId!==next.buildingId || old.geometryKey!==next.geometryKey || old.type!==next.type);
      });
      if(edited){
        train.railCrossings ??= new Map();
        for(const [key] of previous?.crossings ?? [])train.railCrossings.set(key,previous!.crossingClusters.get(key)??[key]);
        if(net.tiles.size<3||!this.replanEditedRail(train,net)){
          train.railEditPending=true;train.v=0;train.committed=false;train.reserve=[];train.departClaim=null;train.pendingDepart=null;train.commitHold=Infinity;
        }
        continue;
      }
      const head=sampleRailPath(train.path,train.s),dest=net.tiles.get(train.destTile.key);
      if(!net.tiles.has(head.cellKey)||!dest||dest.buildingId!==train.destTile.buildingId){train.leaving=0;continue;}
      const needsWire=electricTram(train.commuterModel);
      const closed=train.path.cellKeys.some((key,i)=>{
        if((train.path.ss[i+1]??train.path.length)<Math.max(rear,train.railMergeEnd??0))return false;
        const tile=net.tiles.get(key);return !tile||(needsWire&&!tile.isElectrified);
      });
      if(closed){train.v=0;train.leaving=0;continue;}
      train.destTile=dest;
    }
    if(net.tiles.size<3) {
      this.trains=this.trains.filter(train=>{
        if(train.railEditPending||train.follow)return true;
        this.removeMeshes(train);if(train.id===this.ridingId)this.ridingId=null;return false;
      });
    }
  }

  private nearbyRails(net:RailNetwork,x:number,z:number,electric:boolean):RailTile[]{
    return [...net.tiles.values()].filter(t=>(!electric||t.isElectrified)&&t.links&&Math.hypot(t.x+.5-x,t.z+.5-z)<4)
      .map(tile=>({tile,distance:tile.freeformSegments?projectOnFreeform({x,z},tile.freeformSegments)?.distance??Infinity:Math.hypot(tile.x+.5-x,tile.z+.5-z)}))
      .filter(p=>p.distance<=3).sort((a,b)=>a.distance-b.distance||a.tile.key.localeCompare(b.tile.key)).map(p=>p.tile);
  }

  private replanEditedRail(train:Train,net:RailNetwork):boolean{
    const head=sampleRailPath(train.path,train.s),needsWire=electricTram(train.commuterModel);
    const stop=train.destBuildingId?net.stopByBuildingId.get(train.destBuildingId):null;
    if(train.destBuildingId&&!stop)return false;
    if(stop && train.phase==='boarding' && train.s>=train.path.length-.05) {
      train.destTile=stop.centerTile;train.railEditPending=false;train.railMergeEnd=train.path.length+1;
      train.committed=false;train.reserve=[];train.departClaim=null;train.pendingDepart=null;train.commitHold=Infinity;
      if(train.nextTarget) {
        const next=train.nextTarget.buildingId?net.stopByBuildingId.get(train.nextTarget.buildingId)?.centerTile:net.tiles.get(train.nextTarget.tile.key);
        if(next)train.nextTarget={...train.nextTarget,tile:next};
      }
      return true;
    }
    const wasBorder=train.destIsEdge&&(train.destTile.x===0||train.destTile.z===0||train.destTile.x===net.size-1||train.destTile.z===net.size-1);
    const goals=stop?[stop.centerTile]:this.nearbyRails(net,train.destTile.x+.5,train.destTile.z+.5,needsWire)
      .filter(t=>!wasBorder||net.edgePortals.some(p=>p.tile.key===t.key&&p.outDir===train.lastHeadingDir)).slice(0,8);
    const dir=Math.abs(Math.cos(head.yaw))>=Math.abs(Math.sin(head.yaw))?(Math.cos(head.yaw)>=0?0:2):(Math.sin(head.yaw)<=0?1:3);
    for(const from of this.nearbyRails(net,head.x,head.z,needsWire).slice(0,8))for(const goal of goals){
      if(from===goal)continue;
      const steps=net.findRoute(from,[dir],goal,{electrifiedOnly:needsWire});if(!steps||steps.length<2)continue;
      const raw=this.buildLeg(train.kind,net,steps,{exitToEdge:train.destIsEdge,endCrossover:train.wrongWay?trainLength(train)+WRONG_TRACK_MARGIN:undefined});
      const joined=rejoinRailPath(train.path,train.s,trainLength(train),raw,train.v);if(!joined)continue;
      const target:Endpoint={...train.leg.target,tile:goal};
      train.railProgressOffset=(train.railProgressOffset??0)+train.s-joined.s;
      train.path=joined.path;train.s=joined.s;train.destTile=goal;train.lastHeadingDir=steps.at(-1)!.dir;
      train.railEditPending=false;train.railMergeEnd=joined.mergeEnd;
      if(train.nextTarget) {
        const next=train.nextTarget.buildingId?net.stopByBuildingId.get(train.nextTarget.buildingId)?.centerTile:net.tiles.get(train.nextTarget.tile.key);
        if(next)train.nextTarget={...train.nextTarget,tile:next};
      }
      train.wrongWay=raw.endCrossoverS!==null;train.committed=false;train.reserve=[];train.departClaim=null;train.pendingDepart=null;
      train.commitHold=Infinity;train.claimWait=0;train.limit=Infinity;train.blocker=null;train.stalled=0;
      train.claimS=train.wrongWay?this.waitingSpot(net,train.path,train.path.endCrossoverS!,train.s+CAR_HALF):Infinity;
      train.leg={steps,target,prefix:sliceRailPath(train.path,0,joined.mergeEnd,false),base:{}};
      const served=new Set(train.originBuildingId?[train.originBuildingId]:[]);if(train.dwellAt)served.add(train.dwellAt);
      train.stops=this.plannedStops(train.kind,steps,train.path,train.s,net,served);
      this.positionCars(train);
      return true;
    }
    return false;
  }

  /** "Central Station", "North Freight Yard", … from where each stop sits in the city. */
  private nameStations(net: RailNetwork): void {
    this.stationNames.clear();
    const centre = net.size / 2;
    const used = new Map<string, number>();
    for (const stop of net.stops) {
      const dx = stop.centerTile.x + 0.5 - centre;
      const dz = stop.centerTile.z + 0.5 - centre;
      const area = Math.hypot(dx, dz) < net.size * 0.16
        ? 'Central'
        : COMPASS[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8];
      const base = `${area} ${STATION_NOUN[stop.type] ?? 'Station'}`;
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      this.stationNames.set(stop.buildingId, n === 1 ? base : `${base} ${n}`);
    }
  }

  stationName(buildingId: string | null): string {
    if (!buildingId) return 'Inter-City Line';
    return this.stationNames.get(buildingId) ?? 'Station';
  }

  update(deltaTime: number, state: CityState | null): void {
    if (!state || !this.enabled) {
      this.closedCrossings.clear();
      return;
    }
    const dt = Math.min(deltaTime, 0.05);
    this.syncNetwork(state);
    this.riders = commuterFlow(state, 'rail');
    const net = this.network;
    if (!net) {this.closedCrossings.clear();return;}

    // Desired train count scales with stations, depots, commuters, and track network size
    const depots = net.stops.filter(s => s.type === BuildingType.RAIL_DEPOT).length;
    const stations = net.stops.length;
    const hasEndpoints = stations + net.edgePortals.length >= 2;
    const desired = hasEndpoints
      ? Math.min(this.maxTrains, Math.max(1, Math.min(stations + depots + (net.edgePortals.length > 0 ? 1 : 0)
        + Math.ceil((this.riders?.total ?? 0) / RIDERS_PER_TRAIN), Math.floor(net.tiles.size / 10) + 1)))
      : 0;

    if (desired > 0 && !dlcTrainFor(this.cultureId, 'commuter')) this.ensureCommuterModels();

    const active = this.trains.filter(t => t.leaving < 0).length;
    this.spawnCooldown -= dt;
    if (active < desired && this.spawnCooldown <= 0) {
      this.spawnCooldown = 1.6;
      const freight = this.nextId % 2 ? this.spawnFarmFreight(net, state.resources.farmShipments) : null;
      const train = freight ?? this.spawnAmbientTrain(net);
      if (train) this.trains.push(train);
    }

    this.resolveConflicts(dt);
    this.breakGridlock();

    for (let i = this.trains.length - 1; i >= 0; i--) {
      const train = this.trains[i];
      if (!this.stepTrain(train, net, dt)) {
        this.removeMeshes(train);
        if (train.id === this.ridingId) this.ridingId = null;
        this.trains.splice(i, 1);
        continue;
      }
      for (const car of train.cars) {
        car.animate?.(dt, train.v);
        if (car.appearing) car.appearing = Math.max(0, car.appearing - dt);
      }
    }

    this.updateClosedCrossings(net);
  }

  private updateClosedCrossings(net: RailNetwork): void {
    this.closedCrossings.clear();
    if (this.trains.length === 0) return;

    for (const train of this.trains) {
      if (train.leaving >= 0) continue;
      const tailS = train.s - trainLength(train) - CROSSING_CLEAR_BEHIND;
      const aheadS = Math.min(train.path.length, train.s + CROSSING_WARN_AHEAD);
      const { ss, cellKeys } = train.path;
      const mark = (key: string) => {
        if (!net.crossings.has(key) && !train.railCrossings?.has(key)) return;
        for (const ck of net.crossingClusters.get(key) ?? train.railCrossings?.get(key) ?? [key]) this.closedCrossings.add(ck);
      };
      // The tail may still hang back past the start of the path
      if (tailS < 0) mark(cellKeys[0]);
      for (let i = 0; i < ss.length; i++) {
        if (ss[i] < tailS) continue;
        if (ss[i] > aheadS) break;
        mark(cellKeys[i]);
      }
    }
  }

  // ── Keeping trains apart ────────────────────────────────────────────

  /** Samples each train's outline and the track it is about to cover. */
  private measureTrain(train: Train): void {
    const body: Point[] = [];
    for (let i = 0; i < train.cars.length; i++) {
      const cs = train.s - carOffset(train, i);
      for (const off of [CAR_HALF, 0, -CAR_HALF]) {
        const p = sampleRailPath(train.path, cs + off);
        body.push({ x: p.x, z: p.z });
      }
    }
    train.body = body;

    const ahead: AheadPoint[] = [];
    if (train.leaving < 0) {
      const reach = Math.min(5, Math.max(train.v, 0.6) ** 2 / (2 * BRAKE) + 1.4);
      const nose = train.s + CAR_HALF;
      // Up to where the nose will stand once the train has drawn up at the end of its leg
      let end = Math.min(train.path.length + CAR_HALF + SAFETY_GAP, nose + reach);
      // Not going past the crossover until the opposite track is claimed
      if (train.wrongWay && !train.committed) {
        end = Math.min(end, train.claimS + AHEAD_STEP);
      }
      for (let s = nose + AHEAD_STEP; s <= end + 1e-6; s += AHEAD_STEP) {
        const p = sampleRailPath(train.path, s);
        ahead.push({ x: p.x, z: p.z, d: s - nose });
      }
    }
    train.ahead = ahead;

    if (train.leaving >= 0) {
      train.reserve = [];
    } else if (!train.wrongWay) {
      // Reversing the plain way (crossing over from the tail): keep followers back far
      // enough to leave room for that crossover.
      const reserve: Point[] = [];
      if (this.reversesPlainly(train) && train.path.length - train.s < TRAIL_WINDOW) {
        const rear = train.s - trainLength(train) - CAR_HALF;
        // Along the track the train is on now, even where its path came across from the other one
        for (let s = rear - TRAIL_GAP; s < rear; s += AHEAD_STEP) {
          reserve.push(TrainManager.onTrack(sampleRailPath(train.path, s), 1));
        }
      }
      if (train.departClaim) reserve.push(...train.departClaim);
      train.reserve = reserve;
    }
  }

  /** Whether a train standing at the end of its leg will cross over from its tail to leave. */
  private reversesPlainly(train: Train): boolean {
    if (train.wrongWay || train.stops.length > 0) return false;
    return train.destIsEdge ? train.id === this.ridingId : train.reverseAtEnd;
  }

  /**
   * The opposite-track stretch beside and behind a standing train's tail: where its
   * crossover will take it when it reverses.
   */
  private departureStretch(train: Train): Point[] {
    const pts: Point[] = [];
    const tailS = train.s - trainLength(train);
    for (let s = tailS - TRAIL_GAP; s <= tailS + CAR_HALF; s += AHEAD_STEP) {
      pts.push(TrainManager.onTrack(sampleRailPath(train.path, s), -1));
    }
    return pts;
  }

  /** A path sample moved across onto the given track (+1 right-hand for its heading, -1 the other). */
  private static onTrack(p: RailSample, lane: number): Point {
    const shift = (lane - p.lane) * LANE_OFFSET;
    // Right-hand normal of the heading
    return { x: p.x + Math.sin(p.yaw) * shift, z: p.z + Math.cos(p.yaw) * shift };
  }

  /** Distance along `ahead` to the first point that touches `points`, or Infinity. */
  private static firstHit(ahead: readonly AheadPoint[], points: readonly Point[]): number {
    const r2 = CONFLICT_RADIUS * CONFLICT_RADIUS;
    for (const a of ahead) {
      for (const p of points) {
        const dx = a.x - p.x;
        const dz = a.z - p.z;
        if (dx * dx + dz * dz < r2) return a.d;
      }
    }
    return Infinity;
  }

  /** Where two look-ahead paths first meet: distances along each, or null. */
  private static pathMeet(a: readonly AheadPoint[], b: readonly AheadPoint[]): { da: number; db: number } | null {
    const r2 = CONFLICT_RADIUS * CONFLICT_RADIUS;
    for (const p of a) {
      for (const q of b) {
        const dx = p.x - q.x;
        const dz = p.z - q.z;
        if (dx * dx + dz * dz < r2) return { da: p.d, db: q.d };
      }
    }
    return null;
  }

  /** Whether `a` keeps going when it and `b` are in each other's way. */
  private outranks(a: Train, b: Train): boolean {
    if (a.id === this.ridingId) return true;
    if (b.id === this.ridingId) return false;
    if (a.ghost > 0 !== b.ghost > 0) return a.ghost > 0;
    return a.id < b.id;
  }

  /**
   * Works out how far each train may run this frame:
   * 1. Never run into another train (same-track following, or one standing on a junction).
   * 2. Keep out of the track a terminating train has reserved to cross over on, unless
   *    that train is itself waiting for us to move.
   * 3. When two trains are heading for the same piece of track, the one further away gives way.
   * 4. If two trains end up nose to nose, the higher-ranked one goes.
   * Each train remembers who holds it up, so a rare circular wait can be spotted and broken.
   */
  private resolveConflicts(dt: number): void {
    const live = this.trains.filter(t => t.leaving < 0);
    for (const t of this.trains) {
      this.measureTrain(t);
      t.limit = Infinity;
      t.blocker = null;
    }
    if (live.length < 2) return;

    const bodyHits = new Map<Train, Map<Train, number>>();
    const reserveHits = new Map<Train, Map<Train, number>>();
    for (const t of live) {
      const bh = new Map<Train, number>();
      const rh = new Map<Train, number>();
      for (const o of live) {
        if (o === t) continue;
        const d = TrainManager.firstHit(t.ahead, o.body);
        if (d < Infinity) bh.set(o, d);
        const r = TrainManager.firstHit(t.ahead, o.reserve);
        if (r < Infinity) rh.set(o, r);
      }
      bodyHits.set(t, bh);
      reserveHits.set(t, rh);
    }

    const hold = (t: Train, o: Train, d: number) => {
      if (d < t.limit) {
        t.limit = d;
        t.blocker = o;
      }
    };

    for (const t of live) {
      if (t.ghost > 0) continue;
      const bh = bodyHits.get(t)!;
      for (const [o, d] of bh) {
        if (bodyHits.get(o)!.has(t) && this.outranks(t, o)) continue;
        hold(t, o, d);
      }
      for (const [o, d] of reserveHits.get(t)!) {
        // o's claim only gives way if o is itself waiting for t to move
        if (bodyHits.get(o)!.has(t)) continue;
        hold(t, o, d);
      }
    }

    // Paths about to cross: decided once per pair, so both trains agree on who gives way
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i];
        const b = live[j];
        // Already held by the other's body or claimed track: nothing more to settle
        if (bodyHits.get(a)!.has(b) || bodyHits.get(b)!.has(a)) continue;
        if (reserveHits.get(a)!.has(b) || reserveHits.get(b)!.has(a)) continue;
        const meet = TrainManager.pathMeet(a.ahead, b.ahead);
        if (!meet) continue;
        const aYields = meet.da > meet.db + 0.05 || (Math.abs(meet.da - meet.db) <= 0.05 && this.outranks(b, a));
        const [yielder, other] = aYields ? [a, b] : [b, a];
        if (yielder.ghost > 0) continue;
        // The first point on the yielder's own path that touches the other's path
        const d = TrainManager.firstHit(yielder.ahead, other.ahead);
        hold(yielder, other, d);
      }
    }
    this.claimWrongTrackRuns(live, dt);
  }

  /**
   * A train about to cross to the opposite track for a platform it will reverse at
   * first makes sure that stretch is empty and nobody is about to enter it, then claims
   * it. Until then it waits on its own track, short of the crossover.
   */
  private claimWrongTrackRuns(live: readonly Train[], dt: number): void {
    // Plain reversals claim their crossover while standing at the platform
    for (const t of live) {
      if (t.railEditPending || t.departClaim || t.phase !== 'boarding' || t.s < t.path.length - 0.05 || !this.reversesPlainly(t)) continue;
      const pts = this.departureStretch(t);
      let obstacle: Train | null = null;
      for (const o of live) {
        if (o === t) continue;
        const probe = pts.map(p => ({ ...p, d: 0 }));
        if (TrainManager.firstHit(probe, o.body) < Infinity || TrainManager.firstHit(probe, o.reserve) < Infinity) {
          obstacle = o;
          break;
        }
      }
      if (obstacle) {
        if (t.limit === Infinity) t.blocker = obstacle;
        t.pendingDepart = pts;
      } else {
        t.departClaim = pts;
        t.pendingDepart = null;
        t.reserve = [...t.reserve, ...pts];
      }
    }
    for (const t of live) {
      t.commitHold = Infinity;
      const startS = t.path.endCrossoverS;
      if (t.railEditPending || !t.wrongWay || t.committed || startS === null) continue;
      const toStart = t.claimS - (t.s + CAR_HALF);
      if (toStart > (t.v * t.v) / (2 * BRAKE) + 1.5) continue;
      const from = t.path.endReserveS ?? startS;
      const to = t.path.length + CAR_HALF;
      const obstacle = this.stretchObstacle(t.path, from, to, t, true)
        ?? this.reserveOnApproach(t, from);
      if (obstacle && t.claimWait > CLAIM_PATIENCE) {
        this.abandonWrongWay(t);
        continue;
      }
      if (!obstacle) {
        t.committed = true;
        const reserve: Point[] = [];
        for (let s = from; s <= to; s += AHEAD_STEP) {
          const p = sampleRailPath(t.path, s);
          reserve.push({ x: p.x, z: p.z });
        }
        t.reserve = reserve;
      } else {
        t.commitHold = Math.max(0, toStart) + SAFETY_GAP;
        if (t.v < 0.05) t.claimWait += dt;
        // Recorded so a circular wait through this train can be spotted
        if (t.limit === Infinity) t.blocker = obstacle;
      }
    }
  }

  /**
   * Gives up running into the platform on the opposite track: rebuilds the leg exactly
   * as planned but staying on the train's own track, to reverse the plain way there.
   */
  private abandonWrongWay(t: Train): void {
    const net = this.network;
    if (!net) return;
    const { steps, target, prefix, base } = t.leg;
    const leg = this.buildLeg(t.kind, net, steps, { ...base, exitToEdge: !target.buildingId });
    t.path = prefix ? joinRailPaths(prefix, leg).path : leg;
    t.wrongWay = false;
    t.committed = false;
    t.reserve = [];
    t.claimWait = 0;
    t.commitHold = Infinity;
    const skip = new Set(t.originBuildingId ? [t.originBuildingId] : []);
    t.stops = this.plannedStops(t.kind, steps, t.path, t.s, net, skip);
  }

  /**
   * Spots trains stuck waiting on each other in a circle (A waits for B waits for A)
   * and lets the highest-ranked one squeeze through, so the line never locks up.
   */
  private breakGridlock(): void {
    for (const t of this.trains) {
      if (t.ghost > 0 || t.leaving >= 0 || t.railEditPending) continue;
      if (t.stalled > STALL_GIVE_UP) {
        t.ghost = GHOST_SECONDS;
        t.stalled = 0;
        continue;
      }
      if (t.stalled < STALL_SECONDS) continue;
      const cycle: Train[] = [t];
      let cur = t.blocker;
      while (cur && cur !== t && cycle.length < 12 && !cycle.includes(cur)) {
        cycle.push(cur);
        cur = cur.blocker;
      }
      if (cur !== t) continue;
      // Prefer undoing plans nobody has acted on yet over letting a train squeeze through
      const claimer = cycle.find(c => c.commitHold < Infinity);
      if (claimer) {
        this.abandonWrongWay(claimer);
        for (const c of cycle) c.stalled = 0;
        continue;
      }
      const unstarted = cycle.find(c => c.wrongWay && c.committed && c.path.endCrossoverS !== null
        && c.s + CAR_HALF < c.path.endCrossoverS);
      if (unstarted) {
        unstarted.committed = false;
        unstarted.reserve = [];
        for (const c of cycle) c.stalled = 0;
        continue;
      }
      let lead = cycle[0];
      for (const c of cycle) if (this.outranks(c, lead)) lead = c;
      lead.ghost = GHOST_SECONDS;
      for (const c of cycle) c.stalled = 0;
    }
  }

  // ── Services & routes ───────────────────────────────────────────────

  private endpointsFor(kind: TrainKind, net: RailNetwork, electrifiedOnly = false): Endpoint[] {
    const out: Endpoint[] = [];
    for (const stop of net.stops) {
      if (TERMINI[kind].has(stop.type) && (!electrifiedOnly || stop.centerTile.isElectrified)) {
        out.push({ tile: stop.centerTile, buildingId: stop.buildingId, type: stop.type, inDir: null });
      }
    }
    for (const p of net.edgePortals) {
      if (electrifiedOnly && !p.tile.isElectrified) continue;
      out.push({ tile: p.tile, buildingId: null, type: null, inDir: p.inDir });
    }
    return out;
  }

  /** How likely a train is to go to (or come from) this end: lines out of town by how many commute on them. */
  private endWeight(kind: TrainKind, end: Endpoint, net: RailNetwork): number {
    const { riders } = this;
    if (end.inDir === null || !riders || kind === 'freight') return 1;
    const portals = net.edgePortals.filter(p => p.inDir === end.inDir).length;
    return Math.min(MAX_LINE_WEIGHT, 0.25 + riders.byHeading[end.inDir ^ 2] / portals / RIDERS_PER_TRAIN);
  }

  /** Where a train goes next, best first: stations before the map's edge, unless commuters are waiting to cross it. */
  private orderEnds(kind: TrainKind, ends: readonly Endpoint[], net: RailNetwork): Endpoint[] {
    if (!this.riders?.total || kind === 'freight') {
      return shuffled(ends).sort((a, b) => Number(!a.buildingId) - Number(!b.buildingId));
    }
    const left = [...ends], out: Endpoint[] = [];
    while (left.length) {
      const next = pickWeighted(left, end => this.endWeight(kind, end, net));
      out.push(next);
      left.splice(left.indexOf(next), 1);
    }
    return out;
  }

  /** Whether enough trains are already bound for this station to fill its platforms. */
  private isFull(endpoint: Endpoint, except: Train | null = null): boolean {
    if (!endpoint.buildingId) return false;
    let n = 0;
    for (const t of this.trains) {
      if (t !== except && t.leaving < 0 && t.destBuildingId === endpoint.buildingId) n++;
    }
    return n >= PLATFORM_CAPACITY;
  }

  /** Which services can run at all, weighted towards ones there are fewer of. */
  private pickKind(net: RailNetwork): TrainKind | null {
    const edges = net.edgePortals.length;
    const counts: Record<TrainKind, number> = { commuter: 0, express: 0, freight: 0 };
    for (const t of this.trains) if (t.leaving < 0) counts[t.kind]++;
    const options: Array<[TrainKind, number]> = [];
    for (const kind of ['commuter', 'express', 'freight'] as const) {
      const stations = net.stops.filter(s => TERMINI[kind].has(s.type)).length;
      // Needs two ends, at least one of them in the city (express & freight may also pass straight through)
      const viable = stations >= 2 || (stations >= 1 && edges >= 1) || (kind !== 'commuter' && edges >= 2);
      if (!viable) continue;
      let w = KIND_WEIGHT[kind] / (1 + counts[kind]);
      if (stations === 0) w *= 0.35;
      if (kind === 'commuter') w *= Math.min(MAX_LINE_WEIGHT, 1 + (this.riders?.total ?? 0) / RIDERS_PER_TRAIN);
      options.push([kind, w]);
    }
    if (options.length === 0) return null;
    let r = Math.random() * options.reduce((sum, [, w]) => sum + w, 0);
    for (const [kind, w] of options) {
      r -= w;
      if (r <= 0) return kind;
    }
    return options[options.length - 1][0];
  }

  private buildLeg(
    kind: TrainKind,
    net: RailNetwork,
    steps: readonly RailStep[],
    opts: { enterFromEdge?: boolean; exitToEdge?: boolean; crossover?: boolean; endCrossover?: number },
  ): RailPath {
    const mul = SPEED_MUL[kind];
    const elec = steps.filter(s => s.tile.isElectrified).length / Math.max(1, steps.length);
    return net.buildPath(steps, {
      ...opts,
      speedMul: elec >= 0.5 ? mul.electrified : mul.straight,
      curveMul: mul.curve,
    });
  }

  /**
   * Decides, when a leg is planned, what the train does at its destination: carry on
   * straight through if some next destination lies ahead, or turn back. Knowing early
   * lets a train that will turn back run into the platform on the opposite track.
   */
  private chooseEnd(kind: TrainKind, net: RailNetwork, finalDir: number, target: Endpoint, electrifiedOnly = false): { reverseAtEnd: boolean; nextTarget: Endpoint | null } {
    if (!target.buildingId) return { reverseAtEnd: false, nextTarget: null };
    const options = this.orderEnds(kind, this.endpointsFor(kind, net, electrifiedOnly).filter(e => e.tile !== target.tile), net);
    for (const c of options.slice(0, 4)) {
      const steps = net.findRoute(target.tile, [finalDir], c.tile, { electrifiedOnly });
      if (steps && steps.length >= 3) return { reverseAtEnd: false, nextTarget: c };
    }
    return { reverseAtEnd: true, nextTarget: options[0] ?? null };
  }

  /**
   * Builds a leg along `steps`, stitched onto `prefix` (where the train stands now).
   * If the train will turn back at the end and there is room, the leg finishes on the
   * opposite track.
   */
  private composeLeg(
    kind: TrainKind,
    len: number,
    net: RailNetwork,
    steps: readonly RailStep[],
    target: Endpoint,
    prefix: RailPoints | null,
    base: { enterFromEdge?: boolean; crossover?: boolean },
    startS: (path: RailPath) => number,
    electrifiedOnly = false,
  ): { path: RailPath; s: number; wrongWay: boolean; reverseAtEnd: boolean; nextTarget: Endpoint | null; recipe: LegRecipe; claimS: number } {
    const end = this.chooseEnd(kind, net, steps[steps.length - 1].dir, target, electrifiedOnly);
    const recipe: LegRecipe = { steps, target, prefix, base };
    const build = (endCrossover?: number) => {
      const leg = this.buildLeg(kind, net, steps, { ...base, exitToEdge: !target.buildingId, endCrossover });
      if (!prefix) return { path: leg, s: startS(leg) };
      const joined = joinRailPaths(prefix, leg);
      return { path: joined.path, s: joined.joinS };
    };
    if (end.reverseAtEnd && !base.crossover) {
      const wrong = build(len + WRONG_TRACK_MARGIN);
      if (wrong.path.endCrossoverS !== null && wrong.path.endCrossoverS > wrong.s + CAR_HALF + 0.6) {
        const claimS = this.waitingSpot(net, wrong.path, wrong.path.endCrossoverS, wrong.s + CAR_HALF);
        return { ...wrong, wrongWay: true, ...end, recipe, claimS };
      }
    }
    return { ...build(), wrongWay: false, ...end, recipe, claimS: Infinity };
  }

  /**
   * Backs a waiting point off from `s` until the nose stands clear of any junction or
   * road crossing, so a train held there never blocks crossing traffic.
   */
  private waitingSpot(net: RailNetwork, path: RailPath, s: number, min: number): number {
    const busy = (at: number) => {
      for (const ahead of [0, CONFLICT_RADIUS + 0.1, CONFLICT_RADIUS + 0.4]) {
        const p = sampleRailPath(path, at + ahead);
        const tile = net.tileAt(Math.floor(p.x), Math.floor(p.z));
        if (!tile) continue;
        let links = 0;
        for (let d = 0; d < 4; d++) if (tile.links & (1 << d)) links++;
        if (links >= 3 || tile.isCrossing) return true;
      }
      return false;
    };
    let spot = s;
    while (spot > min && busy(spot)) spot -= AHEAD_STEP;
    return Math.max(min, spot);
  }

  /** Station calls along a leg, after `fromS`, excluding the final destination. */
  private plannedStops(kind: TrainKind, steps: readonly RailStep[], path: RailPath, fromS: number, net: RailNetwork, skip: ReadonlySet<string>): PlannedStop[] {
    const stops: PlannedStop[] = [];
    const calls = CALLS_AT[kind];
    if (calls.size === 0) return stops;
    for (let i = 1; i < steps.length - 1; i++) {
      const tile = steps[i].tile;
      if (!tile.isStation || skip.has(tile.buildingId) || !calls.has(tile.type)) continue;
      const stop = net.stopByBuildingId.get(tile.buildingId);
      if (!stop || stop.centerTile !== tile) continue;
      const s = path.stepS[i];
      if (s > fromS + 0.5 && s < path.length - 0.5) stops.push({ s, buildingId: tile.buildingId });
    }
    return stops;
  }

  /** A train whose claimed track lies on the way from `t`'s nose to `until`. */
  private reserveOnApproach(t: Train, until: number): Train | null {
    const pts: AheadPoint[] = [];
    for (let s = t.s + CAR_HALF + AHEAD_STEP; s < until; s += AHEAD_STEP) {
      const p = sampleRailPath(t.path, s);
      pts.push({ x: p.x, z: p.z, d: 0 });
    }
    for (const o of this.trains) {
      if (o !== t && TrainManager.firstHit(pts, o.reserve) < Infinity) return o;
    }
    return null;
  }

  /** Whether a stretch of track is free of trains, now and about to be. */
  private isStretchClear(path: RailPath, from: number, to: number, except: Train | null = null): boolean {
    return this.stretchObstacle(path, from, to, except) === null;
  }

  /** The first train on, claiming, or about to enter a stretch of track; null if it is free. */
  private stretchObstacle(path: RailPath, from: number, to: number, except: Train | null, claiming = false): Train | null {
    const pts: AheadPoint[] = [];
    for (let s = from; s <= to; s += AHEAD_STEP) {
      const p = sampleRailPath(path, s);
      pts.push({ x: p.x, z: p.z, d: s - from });
    }
    for (const o of this.trains) {
      if (o === except) continue;
      if (TrainManager.firstHit(pts, o.body) < Infinity || TrainManager.firstHit(pts, o.reserve) < Infinity) return o;
      // First come, first served: don't claim over a train already waiting to claim
      if (claiming && o.pendingDepart && TrainManager.firstHit(pts, o.pendingDepart) < Infinity) return o;
      if (o.leaving < 0 && TrainManager.pathMeet(pts, o.ahead)) return o;
    }
    return null;
  }

  /** Show outbound produce moving on the same tracks used by other freight services. */
  private spawnFarmFreight(net: RailNetwork, shipments: CityState['resources']['farmShipments']): Train | null {
    for (const { yardId } of shipments ?? []) {
      const yard = net.stopByBuildingId.get(yardId);
      if (!yard || this.trains.some(t => t.kind === 'freight' && t.originBuildingId === yardId && t.destIsEdge && t.leaving < 0)) continue;
      const from: Endpoint = { tile: yard.centerTile, buildingId: yardId, type: yard.type, inDir: null };
      if (this.isFull(from)) continue;
      for (const portal of net.edgePortals) {
        const to: Endpoint = { tile: portal.tile, buildingId: null, type: null, inDir: portal.inDir };
        if (this.isFull(to)) continue;
        const train = this.launch('freight', net, from, to);
        if (train) return train;
      }
    }
    return null;
  }

  private spawnAmbientTrain(net: RailNetwork): Train | null {
    const kind = this.pickKind(net);
    if (!kind) return null;
    const electricEnds = electricTram(this.modelFor(kind, this.nextId)) ? this.endpointsFor(kind, net, true) : [];
    const endpoints = electricEnds.length >= 2 ? electricEnds : this.endpointsFor(kind, net);
    if (endpoints.length < 2) return null;

    // Trains come in through a joined portal only by driving across from the town next door.
    const origins = endpoints.filter(e => e.inDir === null || !this.border?.joined(e.tile, e.inDir, false));
    if (!origins.length) return null;
    const weight = (end: Endpoint) => this.endWeight(kind, end, net);

    for (let attempt = 0; attempt < 8; attempt++) {
      const a = pickWeighted(origins, weight);
      const b = pickWeighted(endpoints.filter(e => e.tile !== a.tile), weight);
      if (a.tile === b.tile || this.isFull(b) || this.isFull(a)) continue;
      if (!a.buildingId && !b.buildingId && kind === 'commuter') continue;
      const train = this.launch(kind, net, a, b);
      if (train) return train;
    }
    return null;
  }

  /** Puts a new train on the line from `a` to `b`, if the route exists and the track is clear. */
  private launch(kind: TrainKind, net: RailNetwork, a: Endpoint, b: Endpoint, model?: CommuterModel, startS?: number): Train | null {
    const stop = a.buildingId ? net.stopByBuildingId.get(a.buildingId) : undefined;
    const startDirs = stop ? (stop.axis === 'EW' ? [0, 2] : [1, 3]) : [a.inDir ?? 0];
    let commuterModel = model ?? this.modelFor(kind, this.nextId);
    let steps = net.findRoute(a.tile, startDirs, b.tile, { electrifiedOnly: electricTram(commuterModel) });
    if ((!steps || steps.length < 3) && electricTram(commuterModel)) {
      // A tram driving in from next door stays a tram, or doesn't come.
      if (model) return null;
      // Keep ordinary rail served without placing an electric-only tram on it.
      commuterModel = 'transperth'; steps = net.findRoute(a.tile, startDirs, b.tile);
    }
    if (!steps || steps.length < 3) return null;

    if (!this.ensureTrainModel(commuterModel)) return null;
    const enterFromEdge = !a.buildingId;
    const len = modelCarOffsets(commuterModel)?.at(-1)
      ?? (trainCarCount(commuterModel) - 1) * CAR_SPACING[kind];
    // Stand the train centred on the platform, or just off the map edge
    const leg = this.composeLeg(kind, len, net, steps, b, null, { enterFromEdge },
      path => (enterFromEdge ? startS ?? 0 : Math.min(path.length * 0.3, len * 0.5)), electricTram(commuterModel));
    const { path, s: s0 } = leg;
    if (!this.isStretchClear(path, s0 - len - 0.6, s0 + 1.6)) return null;

    return this.createTrain({
      kind, commuterModel,
      path,
      s0,
      originBuildingId: a.buildingId,
      destBuildingId: b.buildingId,
      destTile: b.tile,
      destIsEdge: !b.buildingId,
      lastHeadingDir: steps[steps.length - 1].dir,
      startFromEdge: enterFromEdge,
      stops: this.plannedStops(kind, steps, path, s0, net, new Set(a.buildingId ? [a.buildingId] : [])),
      wrongWay: leg.wrongWay,
      reverseAtEnd: leg.reverseAtEnd,
      nextTarget: leg.nextTarget,
      recipe: leg.recipe,
      claimS: leg.claimS,
    });
  }

  private createTrain(opts: {
    kind: TrainKind;
    commuterModel: CommuterModel;
    path: RailPath;
    s0: number;
    originBuildingId: string | null;
    destBuildingId: string | null;
    destTile: RailTile;
    destIsEdge: boolean;
    lastHeadingDir: number;
    startFromEdge: boolean;
    stops: PlannedStop[];
    wrongWay: boolean;
    reverseAtEnd: boolean;
    nextTarget: Endpoint | null;
    recipe: LegRecipe;
    claimS: number;
  }): Train {
    const count = trainCarCount(opts.commuterModel);
    const cars: TrainCar[] = [];
    for (let i = 0; i < count; i++) {
      const car = createTrainCarMesh(i, count, this.isNight, opts.commuterModel);
      this.scene.add(car.mesh);
      cars.push(car);
    }
    const head = sampleRailPath(opts.path, opts.s0);

    const train: Train = {
      id: this.nextId++,
      kind: opts.kind,
      cars,
      carSpacing: CAR_SPACING[opts.kind],
      carOffsets: modelCarOffsets(opts.commuterModel),
      commuterModel: opts.commuterModel,
      path: opts.path,
      s: opts.s0,
      v: opts.startFromEdge ? head.speed * 0.8 : 0,
      phase: opts.startFromEdge ? 'running' : 'boarding',
      dwell: opts.startFromEdge ? 0 : SHORT_DWELL_SECONDS,
      age: 0,
      leaving: -1,
      originBuildingId: opts.originBuildingId,
      destBuildingId: opts.destBuildingId,
      destTile: opts.destTile,
      destIsEdge: opts.destIsEdge,
      lastHeadingDir: opts.lastHeadingDir,
      stops: opts.stops,
      dwellAt: opts.startFromEdge ? null : opts.originBuildingId,
      x: head.x,
      z: head.z,
      yaw: head.yaw,
      stalled: 0,
      ghost: 0,
      body: [],
      ahead: [],
      reserve: [],
      wrongWay: opts.wrongWay,
      committed: false,
      commitHold: Infinity,
      nextTarget: opts.nextTarget,
      reverseAtEnd: opts.reverseAtEnd,
      claimWait: 0,
      claimS: opts.claimS,
      departClaim: null,
      pendingDepart: null,
      leg: opts.recipe,
      limit: Infinity,
      blocker: null,
    };
    this.setCabLamps(train);
    this.positionCars(train);
    return train;
  }

  private stepTrain(train: Train, net: RailNetwork, dt: number): boolean {
    if (train.follow) {
      // Gone into the next town: move in step with its train there until the last carriage is over.
      const leadS = train.follow.lead.progress();
      if (leadS === null) return false;
      train.s = train.follow.s + leadS - train.follow.leadS;
      this.positionCars(train);
      return train.cars.some(car => car.mesh.visible);
    }
    if (train.cars[0]?.mesh.name !== 'train-model-loading') train.age += dt;
    if (train.ghost > 0) train.ghost -= dt;
    if (train.leaving >= 0) {
      train.leaving += dt;
      this.positionCars(train);
      return train.leaving < FADE_SECONDS;
    }

    if(train.railEditPending){train.v=0;this.positionCars(train);return true;}

    // Loading formations hold their departure position and never run invisibly.
    if (train.cars[0]?.mesh.name === 'train-model-loading') return true;

    if (train.phase === 'boarding') {
      train.v = 0;
      train.dwell -= dt;
      const atEnd = train.s >= train.path.length - 0.05;
      const awaitingClaim = atEnd && !train.departClaim && this.reversesPlainly(train);
      if (train.dwell <= 0 && awaitingClaim && train.claimWait < DEPART_PATIENCE) {
        // Platform work done, but the crossover out isn't clear yet
        train.claimWait += dt;
        if (train.blocker) train.stalled += dt;
      } else if (train.dwell <= 0) {
        train.dwellAt = null;
        if (atEnd) {
          if (!this.planNextLeg(train, net)) {
            if(train.railMergeEnd!==undefined)train.railEditPending=true;
            else train.leaving=0;
          }
        } else {
          train.phase = 'departing';
        }
      }
      this.positionCars(train);
      return true;
    }

    const head = sampleRailPath(train.path, train.s);
    let vmax = head.speed;

    // Look ahead for curves or slower stretches
    for (let ahead = 0.5; ahead <= 2.5; ahead += 0.5) {
      const sample = sampleRailPath(train.path, Math.min(train.path.length, train.s + ahead));
      if (sample.speed < vmax) {
        vmax = Math.min(vmax, Math.sqrt(sample.speed * sample.speed + 2 * BRAKE * ahead));
      }
    }

    // Brake smoothly into the next station call, or the terminus
    const nextStop = train.stops[0];
    if (nextStop) {
      vmax = Math.min(vmax, Math.sqrt(2 * BRAKE * Math.max(0, nextStop.s - train.s)) + 0.08);
    } else if (!train.destIsEdge) {
      vmax = Math.min(vmax, Math.sqrt(2 * BRAKE * Math.max(0, train.path.length - train.s)) + 0.08);
    }

    // Hold back for whatever lies ahead on the track. A train waiting to claim the
    // opposite track always holds, even when squeezing through a gridlock.
    const blocked = train.limit < Infinity && train.ghost <= 0;
    const limit = Math.min(blocked ? train.limit : Infinity, train.commitHold);
    if (limit < Infinity) {
      vmax = Math.min(vmax, Math.sqrt(2 * BRAKE * Math.max(0, limit - SAFETY_GAP)));
      if (limit <= SAFETY_GAP + 0.05) vmax = 0;
    }

    train.v = vmax > train.v
      ? Math.min(vmax, train.v + ACCEL * dt)
      : Math.max(vmax, train.v - BRAKE * 1.6 * dt);
    if (train.v > 0.15 && train.phase === 'departing') train.phase = 'running';

    // Time spent held at a standstill by another train (see breakGridlock)
    if (train.blocker && train.v < 0.03 && (blocked || train.commitHold < Infinity)) train.stalled += dt;
    else train.stalled = 0;

    let nextS = Math.min(train.path.length, train.s + train.v * dt);
    if (nextStop && nextS >= nextStop.s - 0.02) {
      nextS = nextStop.s;
      train.stops.shift();
      train.s = nextS;
      train.phase = 'boarding';
      train.dwell = SHORT_DWELL_SECONDS;
      train.dwellAt = nextStop.buildingId;
      train.v = 0;
      this.positionCars(train);
      return true;
    }
    train.s = nextS;
    if (this.crossBorder(train, net)) {
      this.positionCars(train);
      return true;
    }

    if (train.s >= train.path.length - 0.02) {
      if (train.destIsEdge) {
        if (train.id === this.ridingId) {
          // Carrying a passenger: wait past the city limits, then come back in
          train.phase = 'boarding';
          train.dwell = 1.6;
          train.dwellAt = null;
          train.v = 0;
        } else {
          train.leaving = 0;
        }
      } else {
        train.phase = 'boarding';
        train.dwell = DWELL_SECONDS;
        train.dwellAt = train.destBuildingId;
        train.v = 0;
      }
    }

    this.positionCars(train);
    return true;
  }

  /**
   * Sends a train that has finished its leg somewhere new: straight on through the
   * station, or back out the way it came. A train that planned to turn back has run in
   * on the opposite track, so it now leaves on its own track without cutting across
   * anyone. The new route is stitched onto where the train stands, so it never jumps.
   */
  private planNextLeg(train: Train, net: RailNetwork): boolean {
    const riding = train.id === this.ridingId;
    let candidates = this.endpointsFor(train.kind, net, electricTram(train.commuterModel)).filter(e =>
      e.buildingId ? e.buildingId !== train.destBuildingId : e.tile !== train.destTile);
    // A passenger is shown round the stations, here and in the towns next door, rather than taken off the map
    const shown = (c: Endpoint) => !!c.buildingId || (c.inDir !== null && !!this.border?.joined(c.tile, c.inDir ^ 2, true));
    if (riding && candidates.some(shown)) candidates = candidates.filter(shown);
    if (candidates.length === 0) return false;

    // The planned next destination first, then stations with room, then full ones
    const planned = candidates.find(c => train.nextTarget && c.tile === train.nextTarget.tile);
    const rest = shuffled(candidates.filter(c => c !== planned));
    rest.sort((a, b) => Number(this.isFull(a, train)) - Number(this.isFull(b, train)));
    const targets = (planned && !this.isFull(planned, train) ? [planned, ...rest] : [...rest, ...(planned ? [planned] : [])]).slice(0, 8);

    const len = trainLength(train);
    const onWrongTrack = train.wrongWay;
    const here = net.tiles.get(train.destTile.key);
    const tail = sampleRailPath(train.path, train.s - len);
    const tailTile = net.tileAt(Math.floor(tail.x), Math.floor(tail.z)) ?? here;

    const forward = (target: Endpoint): boolean => {
      if (!here || train.destIsEdge) return false;
      const steps = net.findRoute(here, [train.lastHeadingDir], target.tile, { electrifiedOnly: electricTram(train.commuterModel) });
      if (!steps || steps.length < 3) return false;
      const prefix = sliceRailPath(train.path, train.s - len - 0.6, train.s, false);
      const leg = this.composeLeg(train.kind, len, net, steps, target, prefix, { crossover: onWrongTrack }, () => 0, electricTram(train.commuterModel));
      this.startLeg(train, net, steps, leg, target);
      return true;
    };
    const reverse = (target: Endpoint): boolean => {
      if (!tailTile) return false;
      const steps = net.findRoute(tailTile, [tail.entryDir ^ 2], target.tile, { electrifiedOnly: electricTram(train.commuterModel) });
      if (!steps || steps.length < 3) return false;
      const prefix = sliceRailPath(train.path, train.s - len, train.s, true);
      const leg = this.composeLeg(train.kind, len, net, steps, target, prefix, { crossover: !onWrongTrack }, () => 0, electricTram(train.commuterModel));
      for (const car of train.cars) car.reverse?.();
      train.cars.reverse();
      if (train.carOffsets) {
        const offsets = train.carOffsets;
        const length = offsets[offsets.length - 1];
        train.carOffsets = [...offsets].reverse().map(offset => length - offset);
      }
      this.runRound(train, leg);
      this.startLeg(train, net, steps, leg, target);
      this.setCabLamps(train);
      return true;
    };

    // Stick to the way out that was planned (and protected) on the way in; the other is a
    // last resort for when the track has changed since.
    const [first, second] = train.reverseAtEnd ? [reverse, forward] : [forward, reverse];
    for (const target of targets) if (first(target)) return true;
    for (const target of targets) if (second(target)) return true;
    return false;
  }

  /**
   * Brings the engine of a train that has turned back round to its new front, if the track there is clear; the other
   * cars stay where they stand. Otherwise it pushes the train this time.
   */
  private runRound(train: Train, leg: { path: RailPath; s: number; claimS: number }): void {
    const engine = train.cars.filter(car => car.engine), rest = train.cars.filter(car => !car.engine);
    if (!engine.length || !rest.length || train.cars[0].engine) return;
    const cars = [...engine.reverse(), ...rest];
    const offsets = coupledOffsets(cars.map(car => car.length!));
    const s = leg.s + offsets[engine.length], nose = s + CAR_HALF;
    if (nose + SAFETY_GAP > Math.min(leg.path.length, leg.claimS)) return;
    if (!this.isStretchClear(leg.path, leg.s + CAR_HALF, nose + SAFETY_GAP, train)) return;
    for (const car of engine) { car.reverse?.(); car.appearing = FADE_SECONDS; }
    train.cars = cars;
    train.carOffsets = offsets;
    leg.s = s;
  }

  private startLeg(
    train: Train,
    net: RailNetwork,
    steps: readonly RailStep[],
    leg: { path: RailPath; s: number; wrongWay: boolean; reverseAtEnd: boolean; nextTarget: Endpoint | null; recipe: LegRecipe; claimS: number },
    target: Endpoint,
  ): void {
    if (train.destBuildingId) train.originBuildingId = train.destBuildingId;
    train.destBuildingId = target.buildingId;
    train.destTile = target.tile;
    train.destIsEdge = !target.buildingId;
    train.lastHeadingDir = steps[steps.length - 1].dir;
    train.railEditPending=false;train.railMergeEnd=undefined;
    train.path = leg.path;
    train.s = leg.s;
    train.v = 0;
    train.phase = 'departing';
    train.wrongWay = leg.wrongWay;
    train.committed = false;
    train.reserve = [];
    train.reverseAtEnd = leg.reverseAtEnd;
    train.nextTarget = leg.nextTarget;
    train.leg = leg.recipe;
    train.claimS = leg.claimS;
    train.claimWait = 0;
    train.departClaim = null;
    train.pendingDepart = null;
    train.stops = this.plannedStops(train.kind, steps, leg.path, leg.s, net, new Set(train.originBuildingId ? [train.originBuildingId] : []));
  }

  private setCabLamps(train: Train): void {
    const last = train.cars.length - 1;
    train.cars.forEach((car, i) => {
      car.setCabFacing?.(i === 0);
      const m = car.lampMat;
      if (!m) return;
      if (i === 0) {
        m.color.setHex(0xfff8e1);
        m.emissive.setHex(0xfff3c4);
        m.emissiveIntensity = this.isNight ? 2.4 : 0.6;
      } else if (i === last) {
        m.color.setHex(0xb71c1c);
        m.emissive.setHex(0xff1744);
        m.emissiveIntensity = this.isNight ? 1.8 : 0.5;
      } else {
        m.emissiveIntensity = 0;
      }
    });
  }

  private positionCars(train: Train): void {
    const fadeIn = Math.min(1, train.age / FADE_SECONDS);
    const fadeOut = train.leaving >= 0 ? Math.max(0, 1 - train.leaving / FADE_SECONDS) : 1;
    const scaleY = Math.max(0.01, Math.min(fadeIn, fadeOut));

    for (let i = 0; i < train.cars.length; i++) {
      const sample = sampleRailPath(train.path, train.s - carOffset(train, i));
      const car = train.cars[i];
      // Each carriage follows the ground under it, tilted over its own length.
      placeOnGround(car.mesh, sample.x, sample.z, sample.yaw, 0, 0.4);
      car.mesh.scale.set(CELL_SIZE, CELL_SIZE * Math.max(0.01, scaleY * (1 - (car.appearing ?? 0) / FADE_SECONDS)), CELL_SIZE);
      // A train across a border: each town draws its own side's carriages.
      if (train.clip) car.mesh.visible = this.onMap(sample.x, sample.z);
      if (i === 0) {
        train.x = sample.x;
        train.z = sample.z;
        train.yaw = sample.yaw;
      }
    }
    // Once a train that came across is wholly in town, it is an ordinary train again.
    if (train.clip && !train.follow && train.cars.every(car => car.mesh.visible)) train.clip = false;
  }

  private onMap(x: number, z: number): boolean {
    const size = this.network?.size ?? Infinity;
    return x >= 0 && z >= 0 && x <= size && z <= size;
  }

  // ── Station cards ───────────────────────────────────────────────────

  /** Live telemetry for a Train Station, Train Depot, or Freight Yard card. */
  getStationRailStatus(buildingId: string, state?: CityState | null): BuildingRailStatus {
    if (state) this.syncNetwork(state);
    const report = state ? evaluateRailNetwork(state) : null;
    const networkInfo = report?.stations.get(buildingId) ?? null;
    const stop = this.network?.stopByBuildingId.get(buildingId);

    const trains: ActiveTrainInfo[] = [];
    for (const t of this.trains) {
      if (t.leaving >= 0) continue;
      const calling = t.dwellAt === buildingId || t.stops.some(s => s.buildingId === buildingId);
      if (t.destBuildingId === buildingId || t.originBuildingId === buildingId || calling) {
        trains.push({
          id: t.id,
          kind: t.kind,
          phase: t.phase,
          x: t.x,
          z: t.z,
          destinationName: t.destBuildingId === buildingId ? 'This Station' : this.stationName(t.destBuildingId),
        });
      }
    }

    const servedBy = stop
      ? (['commuter', 'express', 'freight'] as const).filter(k => TERMINI[k].has(stop.type) || CALLS_AT[k].has(stop.type))
      : [];
    const canDispatch = Boolean(
      networkInfo?.connected
      && (networkInfo.reachableStations > 0 || networkInfo.hasEdgeConnection),
    );
    return { networkInfo, trains, canDispatch, stationName: stop ? this.stationName(buildingId) : null, servedBy };
  }

  /** Whether trains can come in (`in`) or go out (`out`) through a portal on this edge cell heading `dir`. */
  hasPortal(tileX: number, tileZ: number, dir: number, way: 'in' | 'out'): boolean {
    if (!this.enabled) return false;
    return !!this.network?.edgePortals.some(p => p.tile.x === tileX && p.tile.z === tileZ
      && (way === 'in' ? p.inDir : p.outDir) === dir);
  }

  /**
   * Takes in a train driving across a border at the portal on this edge cell
   * heading `dir`, its nose just over the border line: the same kind and model, at
   * the same speed, carriages still over the border left to the town it came
   * from. Returns the train for that town to follow; null if it can't come.
   */
  receive(tileX: number, tileZ: number, dir: number, crossing: CrossingTrain): ReceivedTrain | null {
    const net = this.network;
    if (!net || !this.enabled) return null;
    const portal = net.edgePortals.find(p => p.tile.x === tileX && p.tile.z === tileZ && p.inDir === dir);
    if (!portal || !this.ensureTrainModel(crossing.commuterModel)) return null;
    const from: Endpoint = { tile: portal.tile, buildingId: null, type: null, inDir: portal.inDir };
    const ends = shuffled(this.endpointsFor(crossing.kind, net)).filter(e => e.tile !== portal.tile && !this.isFull(e));
    for (const to of ends.slice(0, 6)) {
      // An edge path starts 1.5 cells outside the map, so the nose meets the border 1.5 along it.
      const train = this.launch(crossing.kind, net, from, to, crossing.commuterModel, EDGE_LEAD_IN + crossing.past);
      if (!train) continue;
      if (train.cars[0]?.mesh.name === 'train-model-loading') {
        this.removeMeshes(train);
        return null;
      }
      train.v = crossing.v;
      train.age = FADE_SECONDS;
      train.clip = true;
      this.trains.push(train);
      this.positionCars(train);
      const id = train.id;
      return { trains: this, id, progress: () => {const t=this.trains.find(t=>t.id===id);return t?t.s+(t.railProgressOffset??0):null;} };
    }
    return null;
  }

  /**
   * Once a train bound for a joined portal has its nose over the border, the
   * town across takes it on. True if it did: this side's carriages then follow.
   */
  private crossBorder(train: Train, net: RailNetwork): boolean {
    if (!this.border || train.follow || !train.destIsEdge || !train.commuterModel) return false;
    const size = net.size;
    if (train.x >= 0 && train.z >= 0 && train.x <= size && train.z <= size) return false;
    const dir = train.x > size ? 0 : train.z > size ? 1 : train.x < 0 ? 2 : 3;
    const tile = train.destTile;
    if (!this.border.joined(tile, dir, true)) return false;
    const past = dir === 0 ? train.x - size : dir === 1 ? train.z - size : dir === 2 ? -train.x : -train.z;
    const lead = this.border.handOff(tile, dir, { kind: train.kind, commuterModel: train.commuterModel, v: train.v, past });
    const leadS = lead?.progress();
    if (!lead || leadS == null) return false;
    train.follow = { lead, s: train.s, leadS };
    train.clip = true;
    return true;
  }

  /** Manually dispatches a train from `buildingId` right away. */
  dispatchTrain(buildingId: string, state?: CityState | null): boolean {
    return this.dispatchFrom(buildingId, state) !== null;
  }

  /** Dispatches a train from a station, returning its id (or null if none could leave). */
  dispatchFrom(buildingId: string, state?: CityState | null): number | null {
    if (state) this.syncNetwork(state);
    const net = this.network;
    if (!net) return null;
    const stop = net.stopByBuildingId.get(buildingId);
    if (!stop) return null;

    const kind: TrainKind = stop.type === BuildingType.RAIL_FREIGHT_YARD
      ? 'freight'
      : stop.type === BuildingType.RAIL_DEPOT || Math.random() < 0.65 ? 'commuter' : 'express';
    const origin: Endpoint = { tile: stop.centerTile, buildingId, type: stop.type, inDir: null };
    for (const tryKind of [kind, 'commuter', 'express', 'freight'] as const) {
      if (!TERMINI[tryKind].has(stop.type)) continue;
      let targets = shuffled(this.endpointsFor(tryKind, net)).filter(e => e.buildingId !== buildingId && !this.isFull(e));
      if (origin.tile.isElectrified && electricTram(this.modelFor(tryKind, this.nextId))) {
        const wiredTargets = targets.filter(e => e.tile.isElectrified);
        if (wiredTargets.length) targets = wiredTargets;
      }
      // Prefer real stations over the map edge
      targets.sort((a, b) => Number(!a.buildingId) - Number(!b.buildingId));
      for (const target of targets) {
        const train = this.launch(tryKind, net, origin, target);
        if (!train) continue;
        this.trains.push(train);
        return train.id;
      }
    }
    return null;
  }

  // ── Riding ──────────────────────────────────────────────────────────

  /** The nearest running train within `radius` cells of a point. */
  nearestTrain(x: number, z: number, radius: number, except: number | null = null): number | null {
    let best: number | null = null;
    let bestD = radius;
    for (const t of this.trains) {
      if (t.leaving >= 0 || t.id === except || t.age < FADE_SECONDS) continue;
      for (const p of t.body) {
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bestD) {
          bestD = d;
          best = t.id;
        }
      }
    }
    return best;
  }

  /** The nearest station stop within `radius` cells. */
  nearestStation(x: number, z: number, radius: number): RailStop | null {
    let best: RailStop | null = null;
    let bestD = radius;
    for (const stop of this.network?.stops ?? []) {
      for (const c of stop.cells) {
        const d = Math.hypot(c.x + 0.5 - x, c.z + 0.5 - z);
        if (d < bestD) {
          bestD = d;
          best = stop;
        }
      }
    }
    return best;
  }

  /** The train a train of this town has become in the next one, once it has driven over the border; null if it hasn't. */
  drivenInto(id: number): ReceivedTrain | null {
    return this.trains.find(t => t.id === id)?.follow?.lead ?? null;
  }

  /** Whether there is a railway to ride; `state` first brings it up to date. */
  hasNetwork(state?: CityState): boolean {
    if (state) this.syncNetwork(state);
    return (this.network?.stops.length ?? 0) > 0 || this.trains.length > 0;
  }

  setRiding(id: number | null): void {
    this.ridingId = id;
  }

  getRide(id: number): TrainRideInfo | null {
    const t = this.trains.find(tr => tr.id === id);
    if (!t) return null;
    const next = t.stops[0];
    const nextStop = next ? this.stationName(next.buildingId) : this.stationName(t.destBuildingId);
    return {
      id: t.id,
      kind: t.kind,
      phase: t.phase,
      x: t.x,
      z: t.z,
      yaw: t.yaw,
      v: t.v,
      dwell: Math.max(0, t.dwell),
      carCount: t.cars.length,
      atStation: t.phase === 'boarding' && t.dwellAt ? this.stationName(t.dwellAt) : null,
      nextStop,
      nextStopDistance: Math.max(0, (next ? next.s : t.path.length) - t.s),
      finalDestination: this.stationName(t.destBuildingId),
      gone: t.leaving >= 0,
    };
  }

  /** Where car `index` (0 = leading) of a train is, in cells. */
  carPose(id: number, index: number): { x: number; z: number; yaw: number } | null {
    const t = this.trains.find(tr => tr.id === id);
    if (!t) return null;
    const i = Math.max(0, Math.min(t.cars.length - 1, index));
    const p = sampleRailPath(t.path, t.s - carOffset(t, i));
    return { x: p.x, z: p.z, yaw: p.yaw };
  }

  /** Positions of the trains, for maps. */
  getTrainMarkers(): TrainMarker[] {
    return this.trains
      .filter(t => t.leaving < 0)
      .map(t => ({ x: t.x, z: t.z, yaw: t.yaw, length: trainLength(t) + CAR_HALF * 2, kind: t.kind }));
  }

  /** Oriented bounding boxes of every active train carriage, for player and vehicle collision. */
  getCarHulls(): TrainCarHull[] {
    const out: TrainCarHull[] = [];
    const halfWidth = 0.14;
    const height = 0.35;
    for (const t of this.trains) {
      if (t.leaving >= 0) continue;
      for (let i = 0; i < t.cars.length; i++) {
        const car = t.cars[i];
        if (!car.mesh.visible) continue;
        const p = sampleRailPath(t.path, t.s - carOffset(t, i));
        const vx = Math.cos(p.yaw) * t.v;
        const vz = -Math.sin(p.yaw) * t.v;
        out.push({
          x: p.x,
          z: p.z,
          y: car.mesh.position.y / CELL_SIZE,
          yaw: p.yaw,
          vx,
          vz,
          halfLength: car.length ? car.length / 2 : CAR_HALF,
          halfWidth,
          height,
          speed: Math.abs(t.v),
        });
      }
    }
    return out;
  }
}
