import * as THREE from 'three';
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
  RAIL_DX,
  RAIL_DZ,
  RailNetwork,
  sampleRailPath,
  type RailPath,
  type RailStop,
  type RailTile,
} from './RailNetwork.js';

export type TrainKind = 'commuter' | 'express' | 'freight';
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
}

interface TrainCar {
  mesh: THREE.Group;
  windowMats: THREE.MeshStandardMaterial[];
  headlightMats: THREE.MeshStandardMaterial[];
}

interface Train {
  id: number;
  kind: TrainKind;
  cars: TrainCar[];
  carSpacing: number;
  path: RailPath;
  s: number;
  v: number;
  phase: TrainPhase;
  dwell: number;
  age: number;
  leaving: number;
  /** Building IDs of origin/destination stations (if any). */
  originBuildingId: string | null;
  destBuildingId: string | null;
  destTile: RailTile;
  destIsEdge: boolean;
  lastHeadingDir: number;
  x: number;
  z: number;
}

const ACCEL = 0.72;
const BRAKE = 1.05;
const DWELL_SECONDS = 4.6;
const FADE_SECONDS = 0.65;
const CROSSING_WARN_AHEAD = 3.6;
const CROSSING_CLEAR_BEHIND = 0.8;

const CAR_SPACING: Record<TrainKind, number> = {
  commuter: 0.74,
  express: 0.78,
  freight: 0.72,
};

const CAR_COUNTS: Record<TrainKind, number> = {
  commuter: 4,
  express: 4,
  freight: 5,
};

const TRAIN_LABELS: Record<TrainKind, string> = {
  commuter: 'Commuter Train',
  express: 'High-Speed Express',
  freight: 'Freight Train',
};

export const TRAIN_KIND_LABELS = TRAIN_LABELS;

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function railSignature(buildings: readonly PlacedBuilding[]): string {
  let sig = '';
  for (const b of buildings) {
    if (isRailBuilding(b.type) || isRoad(b.type)) {
      sig += `${b.id}@${b.type}:${b.position.x},${b.position.z}${b.orientation ?? ''};`;
    }
  }
  return sig;
}

function createTrainCarMesh(kind: TrainKind, carIdx: number, totalCars: number, isNight: boolean): TrainCar {
  const group = new THREE.Group();
  const windowMats: THREE.MeshStandardMaterial[] = [];
  const headlightMats: THREE.MeshStandardMaterial[] = [];

  const isLead = carIdx === 0;
  const isTail = carIdx === totalCars - 1;
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e2227, roughness: 0.75 });
  const bogieMat = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.7 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x455a64, roughness: 0.55, metalness: 0.25 });

  const winMat = new THREE.MeshStandardMaterial({
    color: 0x263238,
    emissive: 0xffe082,
    emissiveIntensity: isNight ? 1.35 : 0.05,
    roughness: 0.2,
    metalness: 0.3,
  });
  windowMats.push(winMat);

  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e1,
    emissive: 0xfff3c4,
    emissiveIntensity: isNight ? 2.4 : 0.6,
    roughness: 0.2,
  });
  headlightMats.push(headMat);

  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xb71c1c,
    emissive: 0xff1744,
    emissiveIntensity: isNight ? 1.8 : 0.5,
    roughness: 0.25,
  });

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // Undercarriage & twin bogies sitting cleanly on top of the rails (RAIL_Y = 0.045)
  add(new THREE.BoxGeometry(0.58, 0.045, 0.21), bogieMat, 0, 0.075, 0);
  for (const bx of [-0.19, 0.19]) {
    add(new THREE.BoxGeometry(0.14, 0.036, 0.23), wheelMat, bx, 0.06, 0);
  }

  if (kind === 'express') {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.32, metalness: 0.18 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x1565c0, roughness: 0.35 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.35 });

    // Sleek streamlined body
    add(new THREE.BoxGeometry(0.62, 0.165, 0.24), bodyMat, 0, 0.175, 0);
    add(new THREE.BoxGeometry(0.625, 0.035, 0.246), stripeMat, 0, 0.14, 0);
    add(new THREE.BoxGeometry(0.58, 0.03, 0.2), roofMat, 0, 0.268, 0);
    // Continuous dark tinted window band
    add(new THREE.BoxGeometry(0.54, 0.055, 0.248), winMat, 0, 0.2, 0);

    if (isLead || isTail) {
      const sign = isLead ? 1 : -1;
      // Aerodynamic sloped nose cone
      const nose = add(new THREE.BoxGeometry(0.15, 0.11, 0.22), bodyMat, sign * 0.34, 0.145, 0);
      nose.rotation.z = sign * -0.35;
      add(new THREE.BoxGeometry(0.1, 0.025, 0.225), noseMat, sign * 0.36, 0.125, 0);
      add(new THREE.BoxGeometry(0.03, 0.03, 0.14), isLead ? headMat : tailMat, sign * 0.4, 0.125, 0);
    }
    // Roof pantograph on car 1
    if (carIdx === 1) {
      const pantoMat = new THREE.MeshStandardMaterial({ color: 0x78909c, roughness: 0.4, metalness: 0.6 });
      add(new THREE.BoxGeometry(0.18, 0.014, 0.08), pantoMat, 0, 0.36, 0);
      const arm1 = add(new THREE.BoxGeometry(0.16, 0.012, 0.012), pantoMat, -0.04, 0.315, 0);
      arm1.rotation.z = 0.55;
      const arm2 = add(new THREE.BoxGeometry(0.16, 0.012, 0.012), pantoMat, 0.04, 0.315, 0);
      arm2.rotation.z = -0.55;
    }
  } else if (kind === 'commuter') {
    const bodyMat = new THREE.MeshStandardMaterial({ color: isLead ? 0x00695c : 0xeceff1, roughness: 0.45 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x00897b, roughness: 0.45 });

    add(new THREE.BoxGeometry(0.62, 0.17, 0.24), bodyMat, 0, 0.18, 0);
    add(new THREE.BoxGeometry(0.625, 0.032, 0.245), accentMat, 0, 0.12, 0);
    add(new THREE.BoxGeometry(0.6, 0.026, 0.22), roofMat, 0, 0.275, 0);
    // Passenger windows
    for (const wx of [-0.21, -0.07, 0.07, 0.21]) {
      add(new THREE.BoxGeometry(0.095, 0.06, 0.246), winMat, wx, 0.195, 0);
    }
    if (isLead) {
      add(new THREE.BoxGeometry(0.04, 0.055, 0.18), winMat, 0.305, 0.2, 0);
      for (const lz of [-0.07, 0.07]) {
        add(new THREE.BoxGeometry(0.02, 0.026, 0.032), headMat, 0.315, 0.135, lz);
      }
    }
    if (isTail) {
      for (const lz of [-0.07, 0.07]) {
        add(new THREE.BoxGeometry(0.02, 0.026, 0.032), tailMat, -0.315, 0.135, lz);
      }
    }
  } else {
    // Freight train: heavy diesel locomotive + container flatcars / boxcars
    if (isLead) {
      const locoMat = new THREE.MeshStandardMaterial({ color: 0xe65100, roughness: 0.5 });
      const hoodMat = new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.55 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0xffd54f, roughness: 0.4 });
      // Long hood + high cab
      add(new THREE.BoxGeometry(0.42, 0.14, 0.21), hoodMat, -0.1, 0.165, 0);
      add(new THREE.BoxGeometry(0.22, 0.2, 0.24), locoMat, 0.19, 0.195, 0);
      add(new THREE.BoxGeometry(0.62, 0.025, 0.246), stripeMat, 0, 0.105, 0);
      add(new THREE.BoxGeometry(0.04, 0.06, 0.19), winMat, 0.295, 0.23, 0);
      add(new THREE.BoxGeometry(0.02, 0.032, 0.06), headMat, 0.315, 0.15, 0);
      // Exhaust stack
      add(new THREE.CylinderGeometry(0.022, 0.026, 0.07, 8), wheelMat, -0.05, 0.26, 0);
    } else {
      const palette = [0xc62828, 0x1565c0, 0x2e7d32, 0xef6c00, 0x455a64];
      const cargoMat = new THREE.MeshStandardMaterial({
        color: palette[(carIdx * 2 + 1) % palette.length],
        roughness: 0.6,
      });
      const deckMat = new THREE.MeshStandardMaterial({ color: 0x3e3a36, roughness: 0.8 });
      // Flatcar deck + stacked shipping container
      add(new THREE.BoxGeometry(0.62, 0.03, 0.24), deckMat, 0, 0.11, 0);
      add(new THREE.BoxGeometry(0.54, 0.155, 0.22), cargoMat, 0, 0.2, 0);
      if (isTail) {
        add(new THREE.BoxGeometry(0.02, 0.025, 0.05), tailMat, -0.315, 0.12, 0);
      }
    }
  }

  group.scale.setScalar(CELL_SIZE);
  return { mesh: group, windowMats, headlightMats };
}

function disposeTrainCar(car: TrainCar): void {
  car.mesh.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.dispose();
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of mats) m.dispose();
  });
}

/**
 * Simulates articulated multi-car passenger, high-speed express, and freight trains
 * operating across the city's railroad network, driving level-crossing signals & gates.
 */
export class TrainManager {
  private scene: THREE.Scene;
  private trains: Train[] = [];
  private network: RailNetwork | null = null;
  private closedCrossings = new Set<string>();
  private railSig = '';
  private enabled = true;
  private isNight = false;
  private maxTrains = 6;
  private nextId = 1;
  private spawnCooldown = 0;

  constructor(scene: THREE.Scene) {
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
        for (const m of car.windowMats) m.emissiveIntensity = night ? 1.35 : 0.05;
        for (const m of car.headlightMats) m.emissiveIntensity = night ? 2.4 : 0.6;
      }
    }
  }

  getClosedCrossings(): ReadonlySet<string> {
    return this.closedCrossings;
  }

  isCrossingClosed(x: number, z: number): boolean {
    return this.closedCrossings.has(`${x},${z}`);
  }

  clear(): void {
    this.clearTrains();
    this.network = null;
    this.railSig = '';
    this.closedCrossings.clear();
  }

  private clearTrains(): void {
    for (const t of this.trains) {
      for (const car of t.cars) {
        this.scene.remove(car.mesh);
        disposeTrainCar(car);
      }
    }
    this.trains = [];
  }

  private syncNetwork(state: CityState): void {
    const sig = railSignature(state.buildings);
    if (sig === this.railSig && this.network) return;
    this.railSig = sig;
    this.network = new RailNetwork(state.buildings, state.grid.length);
    if (this.network.tiles.size < 3) {
      this.clearTrains();
      return;
    }
    // Gracefully fade out trains whose tracks were demolished
    for (const train of this.trains) {
      const head = sampleRailPath(train.path, train.s);
      if (!this.network.tiles.has(head.cellKey) && train.leaving < 0) {
        train.leaving = 0;
      }
    }
  }

  update(deltaTime: number, state: CityState | null): void {
    if (!state || !this.enabled) {
      this.closedCrossings.clear();
      return;
    }
    const dt = Math.min(deltaTime, 0.05);
    this.syncNetwork(state);
    const net = this.network;
    if (!net || net.tiles.size < 3) {
      if (this.trains.length > 0) this.clearTrains();
      this.closedCrossings.clear();
      return;
    }

    // Desired train count scales with stations, depots, and track network size
    const depots = net.stops.filter(s => s.type === BuildingType.RAIL_DEPOT).length;
    const stations = net.stops.length;
    const hasEndpoints = stations + net.edgePortals.length >= 2;
    const desired = hasEndpoints
      ? Math.min(this.maxTrains, Math.max(1, Math.min(stations + depots, Math.floor(net.tiles.size / 10) + 1)))
      : 0;

    const active = this.trains.filter(t => t.leaving < 0).length;
    this.spawnCooldown -= dt;
    if (active < desired && this.spawnCooldown <= 0) {
      this.spawnCooldown = 1.6;
      const train = this.spawnAmbientTrain(net);
      if (train) this.trains.push(train);
    }

    // Advance trains
    for (let i = this.trains.length - 1; i >= 0; i--) {
      if (!this.stepTrain(this.trains[i], net, dt)) {
        for (const car of this.trains[i].cars) {
          this.scene.remove(car.mesh);
          disposeTrainCar(car);
        }
        this.trains.splice(i, 1);
      }
    }

    // Compute which level crossings are currently closed by approaching/passing trains
    this.updateClosedCrossings(net);
  }

  private updateClosedCrossings(net: RailNetwork): void {
    this.closedCrossings.clear();
    if (net.crossings.size === 0 || this.trains.length === 0) return;

    for (const train of this.trains) {
      if (train.leaving >= 0) continue;
      const tailS = Math.max(0, train.s - (train.cars.length - 1) * train.carSpacing - CROSSING_CLEAR_BEHIND);
      const aheadS = Math.min(train.path.length, train.s + CROSSING_WARN_AHEAD);
      const { ss, cellKeys } = train.path;
      for (let i = 0; i < ss.length; i++) {
        if (ss[i] < tailS) continue;
        if (ss[i] > aheadS) break;
        const key = cellKeys[i];
        if (net.crossings.has(key)) {
          const cluster = net.crossingClusters.get(key);
          if (cluster) {
            for (const ck of cluster) this.closedCrossings.add(ck);
          } else {
            this.closedCrossings.add(key);
          }
        }
      }
    }
  }

  private isTrackHeadClear(x: number, z: number, excludeId = -1): boolean {
    for (const other of this.trains) {
      if (other.id === excludeId) continue;
      if (Math.hypot(other.x - x, other.z - z) < 3.2) return false;
    }
    return true;
  }

  private chooseTrainKind(originType: BuildingType | null, destType: BuildingType | null, electrifiedShare: number): TrainKind {
    if (originType === BuildingType.RAIL_FREIGHT_YARD || destType === BuildingType.RAIL_FREIGHT_YARD) {
      return 'freight';
    }
    if (electrifiedShare >= 0.5) return 'express';
    return 'commuter';
  }

  private spawnAmbientTrain(net: RailNetwork): Train | null {
    // Candidate origins: stations, depots, freight yards, and map-edge portals
    type Endpoint =
      | { kind: 'stop'; stop: RailStop }
      | { kind: 'edge'; tile: RailTile; inDir: number; outDir: number };

    const endpoints: Endpoint[] = [
      ...net.stops.map(stop => ({ kind: 'stop' as const, stop })),
      ...net.edgePortals.map(p => ({ kind: 'edge' as const, tile: p.tile, inDir: p.inDir, outDir: p.outDir })),
    ];
    if (endpoints.length < 2) return null;

    for (let attempt = 0; attempt < 8; attempt++) {
      const a = pick(endpoints);
      const b = pick(endpoints);
      if (a.kind === 'stop' && b.kind === 'stop' && a.stop.buildingId === b.stop.buildingId) continue;
      if (a.kind === 'edge' && b.kind === 'edge' && a.tile === b.tile) continue;

      const startTile = a.kind === 'stop' ? a.stop.centerTile : a.tile;
      const startDirs = a.kind === 'stop'
        ? (a.stop.axis === 'EW' ? [0, 2] : [1, 3])
        : [a.inDir];
      const goalTile = b.kind === 'stop' ? b.stop.centerTile : b.tile;

      const steps = net.findRoute(startTile, startDirs, goalTile);
      if (!steps || steps.length < 3) continue;

      const enterFromEdge = a.kind === 'edge';
      const exitToEdge = b.kind === 'edge';
      const path = net.buildPath(steps, enterFromEdge, exitToEdge);
      const startSample = sampleRailPath(path, enterFromEdge ? 0 : 1.0);
      if (!this.isTrackHeadClear(startSample.x, startSample.z)) continue;

      const kind = this.chooseTrainKind(
        a.kind === 'stop' ? a.stop.type : null,
        b.kind === 'stop' ? b.stop.type : null,
        path.electrifiedShare,
      );
      return this.createTrain({
        kind,
        path,
        originBuildingId: a.kind === 'stop' ? a.stop.buildingId : null,
        destBuildingId: b.kind === 'stop' ? b.stop.buildingId : null,
        destTile: goalTile,
        destIsEdge: exitToEdge,
        lastHeadingDir: steps[steps.length - 1].dir,
        startFromEdge: enterFromEdge,
      });
    }
    return null;
  }

  private createTrain(opts: {
    kind: TrainKind;
    path: RailPath;
    originBuildingId: string | null;
    destBuildingId: string | null;
    destTile: RailTile;
    destIsEdge: boolean;
    lastHeadingDir: number;
    startFromEdge: boolean;
  }): Train {
    const count = CAR_COUNTS[opts.kind];
    const spacing = CAR_SPACING[opts.kind];
    const cars: TrainCar[] = [];
    for (let i = 0; i < count; i++) {
      const car = createTrainCarMesh(opts.kind, i, count, this.isNight);
      this.scene.add(car.mesh);
      cars.push(car);
    }

    const initialS = opts.startFromEdge ? 0 : Math.min(opts.path.length * 0.25, (count - 1) * spacing * 0.5);
    const head = sampleRailPath(opts.path, initialS);

    const train: Train = {
      id: this.nextId++,
      kind: opts.kind,
      cars,
      carSpacing: spacing,
      path: opts.path,
      s: initialS,
      v: opts.startFromEdge ? head.speed * 0.8 : 0,
      phase: 'running',
      dwell: 0,
      age: 0,
      leaving: -1,
      originBuildingId: opts.originBuildingId,
      destBuildingId: opts.destBuildingId,
      destTile: opts.destTile,
      destIsEdge: opts.destIsEdge,
      lastHeadingDir: opts.lastHeadingDir,
      x: head.x,
      z: head.z,
    };
    this.positionCars(train);
    return train;
  }

  private stepTrain(train: Train, net: RailNetwork, dt: number): boolean {
    train.age += dt;
    if (train.leaving >= 0) {
      train.leaving += dt;
      this.positionCars(train);
      return train.leaving < FADE_SECONDS;
    }

    if (train.phase === 'boarding') {
      train.v = 0;
      train.dwell -= dt;
      if (train.dwell <= 0) {
        if (!this.planNextLeg(train, net)) {
          train.leaving = 0;
        }
      }
      this.positionCars(train);
      return true;
    }

    const head = sampleRailPath(train.path, train.s);
    let vmax = head.speed;

    // Look ahead for curves or upcoming slower segments
    const lookStep = 0.5;
    for (let ahead = lookStep; ahead <= 2.5; ahead += lookStep) {
      const sample = sampleRailPath(train.path, train.s + ahead);
      if (sample.speed < vmax) {
        vmax = Math.min(vmax, Math.sqrt(sample.speed * sample.speed + 2 * BRAKE * ahead));
      }
    }

    // Brake smoothly into station stops (non-edge destinations)
    const distToEnd = Math.max(0, train.path.length - train.s);
    if (!train.destIsEdge) {
      vmax = Math.min(vmax, Math.sqrt(2 * BRAKE * distToEnd) + 0.08);
    }

    // Simple block-signal headway: slow down if another train is right ahead
    const dirX = Math.cos(head.yaw);
    const dirZ = -Math.sin(head.yaw);
    for (const other of this.trains) {
      if (other === train || other.leaving >= 0) continue;
      const dx = other.x - train.x;
      const dz = other.z - train.z;
      const along = dx * dirX + dz * dirZ;
      const perp = Math.abs(-dx * dirZ + dz * dirX);
      if (along > 0.3 && along < 3.6 && perp < 0.75) {
        const safeGap = Math.max(0, along - 2.2);
        vmax = Math.min(vmax, Math.sqrt(2 * BRAKE * safeGap));
      }
    }

    train.v = vmax > train.v
      ? Math.min(vmax, train.v + ACCEL * dt)
      : Math.max(vmax, train.v - BRAKE * dt);

    train.s = Math.min(train.path.length, train.s + train.v * dt);

    if (train.s >= train.path.length - 0.02) {
      if (train.destIsEdge) {
        train.leaving = 0;
      } else {
        train.phase = 'boarding';
        train.dwell = DWELL_SECONDS;
        train.v = 0;
      }
    }

    this.positionCars(train);
    return true;
  }

  private planNextLeg(train: Train, net: RailNetwork): boolean {
    const startTile = train.destTile;
    if (!net.tiles.has(startTile.key)) return false;

    const currentStop = train.destBuildingId ? net.stopByBuildingId.get(train.destBuildingId) : undefined;
    const allowedDirs = currentStop
      ? (currentStop.axis === 'EW' ? [0, 2] : [1, 3])
      : [0, 1, 2, 3];

    // Prefer continuing forward, but allow reversing out of a terminus
    const forwardFirst = allowedDirs.sort((a, b) =>
      (a === train.lastHeadingDir ? -1 : b === train.lastHeadingDir ? 1 : 0),
    );

    const candidates: Array<{ tile: RailTile; buildingId: string | null; isEdge: boolean }> = [];
    for (const stop of net.stops) {
      if (stop.buildingId === train.destBuildingId) continue;
      candidates.push({ tile: stop.centerTile, buildingId: stop.buildingId, isEdge: false });
    }
    for (const portal of net.edgePortals) {
      candidates.push({ tile: portal.tile, buildingId: null, isEdge: true });
    }
    if (candidates.length === 0) return false;

    // Try a few random reachable destinations
    for (let attempt = 0; attempt < 6; attempt++) {
      const target = pick(candidates);
      const steps = net.findRoute(startTile, forwardFirst, target.tile);
      if (!steps || steps.length < 3) continue;
      const path = net.buildPath(steps, false, target.isEdge);
      train.originBuildingId = train.destBuildingId;
      train.destBuildingId = target.buildingId;
      train.destTile = target.tile;
      train.destIsEdge = target.isEdge;
      train.lastHeadingDir = steps[steps.length - 1].dir;
      train.path = path;
      train.s = 0;
      train.v = 0;
      train.phase = 'running';
      return true;
    }
    return false;
  }

  private positionCars(train: Train): void {
    const fadeIn = Math.min(1, train.age / FADE_SECONDS);
    const fadeOut = train.leaving >= 0 ? Math.max(0, 1 - train.leaving / FADE_SECONDS) : 1;
    const scaleY = Math.max(0.01, Math.min(fadeIn, fadeOut));

    for (let i = 0; i < train.cars.length; i++) {
      const carS = train.s - i * train.carSpacing;
      const sample = sampleRailPath(train.path, carS);
      const car = train.cars[i];
      // If car hasn't entered the path yet (emerging from station/edge), extrapolate smoothly backward
      let cx = sample.x;
      let cz = sample.z;
      if (carS < 0) {
        const dx = Math.cos(sample.yaw);
        const dz = -Math.sin(sample.yaw);
        cx += dx * carS;
        cz += dz * carS;
      }
      car.mesh.position.set(cx * CELL_SIZE, 0, cz * CELL_SIZE);
      car.mesh.rotation.y = sample.yaw;
      car.mesh.scale.set(CELL_SIZE, CELL_SIZE * scaleY, CELL_SIZE);
      if (i === 0) {
        train.x = cx;
        train.z = cz;
      }
    }
  }

  /** Live telemetry for a Train Station, Train Depot, or Freight Yard card. */
  getStationRailStatus(buildingId: string, state?: CityState | null): BuildingRailStatus {
    if (state) this.syncNetwork(state);
    const report = state ? evaluateRailNetwork(state) : null;
    const networkInfo = report?.stations.get(buildingId) ?? null;

    const trains: ActiveTrainInfo[] = [];
    for (const t of this.trains) {
      if (t.leaving >= 0) continue;
      if (t.destBuildingId === buildingId || t.originBuildingId === buildingId) {
        const destName = t.destIsEdge
          ? 'Inter-City Line'
          : t.destBuildingId === buildingId
            ? 'This Station'
            : 'City Station';
        trains.push({
          id: t.id,
          kind: t.kind,
          phase: t.phase,
          x: t.x,
          z: t.z,
          destinationName: destName,
        });
      }
    }

    const canDispatch = Boolean(
      networkInfo?.connected
      && (networkInfo.reachableStations > 0 || networkInfo.hasEdgeConnection),
    );
    return { networkInfo, trains, canDispatch };
  }

  /** Manually dispatches a train from `buildingId` right away. */
  dispatchTrain(buildingId: string, state?: CityState | null): boolean {
    if (state) this.syncNetwork(state);
    const net = this.network;
    if (!net) return false;
    const stop = net.stopByBuildingId.get(buildingId);
    if (!stop) return false;

    const startDirs = stop.axis === 'EW' ? [0, 2] : [1, 3];
    const targets: Array<{ tile: RailTile; buildingId: string | null; type: BuildingType | null; isEdge: boolean }> = [];
    for (const other of net.stops) {
      if (other.buildingId === buildingId) continue;
      targets.push({ tile: other.centerTile, buildingId: other.buildingId, type: other.type, isEdge: false });
    }
    for (const portal of net.edgePortals) {
      targets.push({ tile: portal.tile, buildingId: null, type: null, isEdge: true });
    }
    if (targets.length === 0) return false;

    for (const target of targets) {
      const steps = net.findRoute(stop.centerTile, startDirs, target.tile);
      if (!steps || steps.length < 3) continue;
      const path = net.buildPath(steps, false, target.isEdge);
      const kind = this.chooseTrainKind(stop.type, target.type, path.electrifiedShare);
      const train = this.createTrain({
        kind,
        path,
        originBuildingId: buildingId,
        destBuildingId: target.buildingId,
        destTile: target.tile,
        destIsEdge: target.isEdge,
        lastHeadingDir: steps[steps.length - 1].dir,
        startFromEdge: false,
      });
      this.trains.push(train);
      return true;
    }
    return false;
  }
}

void RAIL_DX;
void RAIL_DZ;
