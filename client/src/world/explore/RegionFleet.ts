import type * as THREE from 'three';
import type { CityState, HeightField } from '@cityzen/shared';
import type { CarManager, PlayerCar, Rideable } from '../CarManager.js';
import type { TrainCarHull, TrainManager, TrainRideInfo } from '../TrainManager.js';
import { withGround } from '../ground.js';

/** What travellers ask of the cars around them: one town's (CarManager) or the region's (RegionTraffic). */
export type Traffic = Pick<CarManager, 'getCars' | 'nearestRideable' | 'canBoard' | 'hasDriver' | 'takeControl' | 'isControlled' | 'syncControlled'
  | 'parkControlled' | 'spawnDrivenFireTruck' | 'spawnParkedVehicle' | 'setPlayer' | 'motionOf' | 'knock' | 'setRiding' | 'getRiding'>;

/** What travellers ask of the railway: one town's (TrainManager) or the region's (RegionTrains). */
export type Trains = Pick<TrainManager, 'nearestTrain' | 'setRiding' | 'getRide' | 'carPose' | 'getTrainMarkers' | 'hasNetwork'> & {
  /** Calls a train at the station nearest a point; null if there is none that can leave. */
  callTrain(x: number, z: number, radius: number, state: CityState): number | null;
  /** Oriented bounding boxes of active train carriages for collision checks. */
  getCarHulls?(): TrainCarHull[];
};

/** The running cars and trains of a town near the player. */
export interface TownFleet {
  traffic: CarManager;
  trains: TrainManager;
  /** Where the town's own cell (0, 0) is, in cells of the town on screen. */
  ox: number;
  oz: number;
  /** The town's own ground. */
  field: HeightField | null;
}

/** The towns around the one on screen that are running traffic now. */
export type FleetLookup = () => readonly TownFleet[];

/** One town's car, where it is in cells of the town on screen. */
class RegionCar implements Rideable {
  constructor(public car: Rideable & { readonly leaving?: number }, public fleet: TownFleet) {}
  get id(): number { return this.car.id; }
  get x(): number { return this.car.x + this.fleet.ox; }
  get z(): number { return this.car.z + this.fleet.oz; }
  get yaw(): number { return this.car.yaw; }
  get v(): number { return this.car.v; }
  get mesh(): THREE.Group { return this.car.mesh; }
  get leaving(): number { return this.car.leaving ?? -1; }
}

function shifted(pose: PlayerCar, fleet: TownFleet): PlayerCar {
  return { ...pose, x: pose.x - fleet.ox, z: pose.z - fleet.oz };
}

/**
 * The cars of the town on screen and of the towns around it as one, in cells
 * of the town on screen. A car keeps its mesh from town to town, so that is
 * what it is known by.
 */
export class RegionTraffic implements Traffic {
  private home: TownFleet;
  private views = new WeakMap<THREE.Object3D, RegionCar>();
  private riding: RegionCar | null = null;

  constructor(home: CarManager, trains: TrainManager, private around: FleetLookup) {
    this.home = { traffic: home, trains, ox: 0, oz: 0, field: null };
  }

  private fleets(): TownFleet[] {
    return [this.home, ...this.around()];
  }

  private view(car: Rideable, fleet: TownFleet): RegionCar {
    let view = this.views.get(car.mesh);
    if (!view) this.views.set(car.mesh, view = new RegionCar(car, fleet));
    view.car = car;
    view.fleet = fleet;
    return view;
  }

  getCars(): RegionCar[] {
    return this.fleets().flatMap(fleet => fleet.traffic.getCars().map(car => this.view(car, fleet)));
  }

  nearestRideable(x: number, z: number, radius: number, except?: Rideable | null, maxSpeed?: number): Rideable | null {
    let best: RegionCar | null = null;
    let bestD = radius;
    for (const fleet of this.fleets()) {
      const car = fleet.traffic.nearestRideable(x - fleet.ox, z - fleet.oz, bestD, (except as RegionCar | null | undefined)?.car, maxSpeed);
      if (!car) continue;
      best = this.view(car, fleet);
      bestD = Math.hypot(best.x - x, best.z - z);
    }
    return best;
  }

  canBoard(target: Rideable): boolean {
    const view = target as RegionCar;
    return view.fleet.traffic.canBoard(view.car);
  }

  /**
   * A car taken in another town joins the traffic of the town on screen, which
   * runs for as long as the trip does: its own town's may stop as it is driven away.
   */
  hasDriver(target: Rideable): boolean {
    const view = target as RegionCar;
    return view.fleet.traffic.hasDriver(view.car);
  }

  takeControl(target: Rideable): boolean {
    const view = target as RegionCar;
    const { car, fleet } = view;
    if (!fleet.traffic.takeControl(car)) return false;
    if (fleet !== this.home) {
      fleet.traffic.giveControlled(car, this.home.traffic, fleet.ox, fleet.oz);
      view.fleet = this.home;
    }
    return true;
  }

  spawnDrivenFireTruck(x: number, z: number, yaw: number): Rideable {
    return this.view(this.home.traffic.spawnDrivenFireTruck(x, z, yaw), this.home);
  }

  spawnParkedVehicle(mesh: THREE.Group, x: number, z: number, yaw: number): Rideable {
    return this.view(this.home.traffic.spawnParkedVehicle(mesh, x, z, yaw), this.home);
  }

  isControlled(target: Rideable): boolean {
    return this.home.traffic.isControlled((target as RegionCar).car);
  }

  syncControlled(target: Rideable, pose: PlayerCar): void {
    this.home.traffic.syncControlled((target as RegionCar).car, pose);
    // The other towns' cars only know of it as the player.
    for (const fleet of this.around()) fleet.traffic.setPlayer(shifted(pose, fleet));
  }

  parkControlled(target: Rideable, pose: PlayerCar): void {
    this.home.traffic.parkControlled((target as RegionCar).car, pose);
  }

  setPlayer(pose: PlayerCar | null): void {
    for (const fleet of this.fleets()) fleet.traffic.setPlayer(pose && shifted(pose, fleet));
  }

  motionOf(target: Rideable): { vx: number; vz: number; spin: number } {
    const { car, fleet } = target as RegionCar;
    return fleet.traffic.motionOf(car);
  }

  knock(target: Rideable, dvx: number, dvz: number, dspin: number, shiftX: number, shiftZ: number): boolean {
    const { car, fleet } = target as RegionCar;
    const knock = () => fleet.traffic.knock(car, dvx, dvz, dspin, shiftX, shiftZ);
    return fleet === this.home ? knock() : withGround(fleet.field, knock);
  }

  setRiding(target: Rideable | null): void {
    this.riding?.fleet.traffic.setRiding(null);
    this.riding = target as RegionCar | null;
    this.riding?.fleet.traffic.setRiding(this.riding.car);
  }

  /** The car being ridden, followed into the next town when it drives across the border. */
  getRiding(): Rideable | null {
    const view = this.riding;
    if (!view) return null;
    if (view.fleet.traffic.getRiding() === view.car) return view;
    for (const fleet of this.fleets()) {
      if (fleet.traffic === view.fleet.traffic) continue;
      const car = fleet.traffic.getCars().find(c => c.mesh === view.mesh && c.leaving < 0);
      if (!car) continue;
      fleet.traffic.setRiding(car);
      return this.view(car, fleet);
    }
    this.riding = null;
    return null;
  }
}

interface TrainRef {
  fleet: TownFleet;
  /** Its id in that town. */
  id: number;
}

/** The trains of the town on screen and of the towns around it as one, with ids and cells of their own. */
export class RegionTrains implements Trains {
  private home: TownFleet;
  private refs = new Map<number, TrainRef>();
  private nextId = 1;
  private riding: number | null = null;

  constructor(traffic: CarManager, home: TrainManager, private around: FleetLookup) {
    this.home = { traffic, trains: home, ox: 0, oz: 0, field: null };
  }

  private fleets(): TownFleet[] {
    return [this.home, ...this.around()];
  }

  private refer(fleet: TownFleet, id: number): number {
    for (const [known, ref] of this.refs) if (ref.fleet.trains === fleet.trains && ref.id === id) return known;
    this.refs.set(this.nextId, { fleet, id });
    return this.nextId++;
  }

  /** Where a train is now: in the next town, once it has driven into it. */
  private resolve(id: number): TrainRef | undefined {
    const ref = this.refs.get(id);
    const next = ref?.fleet.trains.drivenInto(ref.id);
    const fleet = next && this.fleets().find(f => f.trains === next.trains);
    if (!ref || !next || !fleet) return ref;
    if (this.riding === id) {
      ref.fleet.trains.setRiding(null);
      fleet.trains.setRiding(next.id);
    }
    ref.fleet = fleet;
    ref.id = next.id;
    return ref;
  }

  nearestTrain(x: number, z: number, radius: number, except: number | null = null): number | null {
    const not = except === null ? undefined : this.resolve(except);
    let best: TrainRef | null = null;
    let bestD = Infinity;
    for (const fleet of this.fleets()) {
      const id = fleet.trains.nearestTrain(x - fleet.ox, z - fleet.oz, radius, not?.fleet.trains === fleet.trains ? not.id : null);
      const at = id === null ? null : fleet.trains.getRide(id);
      // A train already driven into the next town is found there.
      if (id === null || !at || fleet.trains.drivenInto(id)) continue;
      const d = Math.hypot(at.x + fleet.ox - x, at.z + fleet.oz - z);
      if (d < bestD) {
        best = { fleet, id };
        bestD = d;
      }
    }
    return best && this.refer(best.fleet, best.id);
  }

  callTrain(x: number, z: number, radius: number, state: CityState): number | null {
    for (const fleet of this.fleets()) {
      const station = fleet.trains.nearestStation(x - fleet.ox, z - fleet.oz, radius);
      if (!station) continue;
      const id = fleet === this.home ? fleet.trains.dispatchFrom(station.buildingId, state)
        : withGround(fleet.field, () => fleet.trains.dispatchFrom(station.buildingId));
      if (id !== null) return this.refer(fleet, id);
    }
    return null;
  }

  setRiding(id: number | null): void {
    const set = (train: number | null, on: boolean) => {
      const ref = train === null ? undefined : this.resolve(train);
      ref?.fleet.trains.setRiding(on ? ref.id : null);
    };
    set(this.riding, false);
    this.riding = id;
    set(id, true);
    for (const known of this.refs.keys()) if (known !== id) this.refs.delete(known);
  }

  getRide(id: number): TrainRideInfo | null {
    const ref = this.resolve(id);
    const ride = ref?.fleet.trains.getRide(ref.id);
    return ride ? { ...ride, id, x: ride.x + ref!.fleet.ox, z: ride.z + ref!.fleet.oz } : null;
  }

  carPose(id: number, index: number): { x: number; z: number; yaw: number } | null {
    const ref = this.resolve(id);
    const pose = ref?.fleet.trains.carPose(ref.id, index);
    return pose ? { x: pose.x + ref!.fleet.ox, z: pose.z + ref!.fleet.oz, yaw: pose.yaw } : null;
  }

  getTrainMarkers(): ReturnType<TrainManager['getTrainMarkers']> {
    return this.fleets().flatMap(({ trains, ox, oz }) => trains.getTrainMarkers().map(t => ({ ...t, x: t.x + ox, z: t.z + oz })));
  }

  getCarHulls(): TrainCarHull[] {
    return this.fleets().flatMap(({ trains, ox, oz }) =>
      trains.getCarHulls().map(h => ({ ...h, x: h.x + ox, z: h.z + oz })),
    );
  }

  hasNetwork(state: CityState): boolean {
    return this.home.trains.hasNetwork(state) || this.around().some(fleet => fleet.trains.hasNetwork());
  }
}
