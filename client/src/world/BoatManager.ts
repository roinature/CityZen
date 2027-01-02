import * as THREE from 'three';
import { FREIGHT_SHIP_BEAM, FREIGHT_SHIP_LENGTH, maritimeDeckExtent, maritimeSlots } from './MaritimeLayout.js';
import type { CargoVisit, FreightPortOperations } from './FreightPortOperations.js';
import { addShipContainers, CARGO_SHIP_MODEL, createCargoShip, loadCargoShip } from './CargoShip.js';
import { createPassengerFerry, loadPassengerFerry, PASSENGER_FERRY_MODEL, setFerryBowRamp } from './PassengerFerry.js';
import { createSailboat, loadSailboat, SAILBOAT_MODEL } from './Sailboat.js';
import { buildYacht } from './YachtModel.js';
import { createVesselModel, loadVesselModel, VESSEL_MODELS } from './VesselModels.js';
import { type BoatCrewPlace, createDLCBoatMesh, hasPackBoatForRole, isExclusiveCultureBoatMode } from './DLCBoatModels.js';
import { hasExtraModel } from './ExtraModels.js';
import { createTripoVessel, hasTripoVessel, loadTripoVessel, TRIPO_VESSELS, tripoVessel, type TripoVessel } from './TripoVessels.js';
import { getActiveCulture, getCulture } from '../cart/cultureRegistry.js';
import type { Rideable } from './CarManager.js';
import type { Ocean } from './Ocean.js';
import { createDockedYachtAccess, yachtGangwayLanding } from './SuperyachtDecks.js';
import { cargoGangwayLanding, createDockedCargoAccess } from './CargoShipDecks.js';
import { createDockedFerryAccess, ferryDistance, ferryRampLanding } from './FerryDecks.js';
import { FerryCars, type FerryPerson, type FerryTraffic } from './FerryCars.js';
import type { DockedVesselAccess } from './VesselDecks.js';
import { ObstacleMap } from './explore/ObstacleMap.js';
import { BoatSpray } from './explore/BoatSpray.js';
import { hasBridgePier, MIN_BOAT_TRIP } from './bridgeDeck.js';
import {
  BuildingType,
  CELL_SIZE,
  DEFAULT_CULTURE_ID,
  canDockBoats,
  getEffectiveSize,
  getWaterfrontFacing,
  hasMarinaSuperyachtAccess,
  isRailTrack,
  isRoad,
  type CityState,
  type CultureConfig,
  type Grid,
  type PlacedBuilding,
  type WaterfrontFacing,
} from '@cityzen/shared';

export type BoatKind = 'cargo' | 'ferry' | 'sailboat' | 'yacht' | 'fishing' | 'superyacht';

interface VesselSpec {
  length: number;
  beam: number;
  speed: number;
  bobAmp: number;
  bobFreq: number;
  rollAmp: number;
}

// Water traffic moves at a measured pace relative to road vehicles.
const VESSEL_SPECS: Record<BoatKind, VesselSpec> = {
  cargo: { length: FREIGHT_SHIP_LENGTH, beam: FREIGHT_SHIP_BEAM, speed: 0.55, bobAmp: 0.004, bobFreq: 0.9, rollAmp: 0.006 },
  ferry: { length: 3.76, beam: 1.16, speed: 0.7, bobAmp: 0.005, bobFreq: 1, rollAmp: 0.008 },
  sailboat: { length: 0.66, beam: 0.2, speed: 0.45, bobAmp: 0.016, bobFreq: 2.3, rollAmp: 0.065 },
  yacht: { length: 0.72, beam: 0.22, speed: 0.9, bobAmp: 0.014, bobFreq: 2.2, rollAmp: 0.045 },
  fishing: { length: 0.7, beam: 0.24, speed: 0.6, bobAmp: 0.015, bobFreq: 2.1, rollAmp: 0.055 },
  superyacht: { length: 1.85, beam: 0.41, speed: 0.66, bobAmp: 0.007, bobFreq: 1.3, rollAmp: 0.018 },
};

// The conventional harbor retains its smaller vessel and original berth.
const HARBOR_CARGO_SPEC = { ...VESSEL_SPECS.cargo, length: 3.2, beam: 1.09 };

/** How often a modern boat is one of the imported ones, where there is one for the trip. */
const TRIPO_SHARE: Record<BoatKind, number> = { cargo: 0.7, ferry: 0.7, sailboat: 0.6, yacht: 0, fishing: 0, superyacht: 0.7 };
/** How often a passing boat is a ghost ship at night, and how often one is the era's own where the modern ones sail too. */
const GHOST_SHARE = 0.12;
const PACK_SHARE = 0.5;

const WATER_Y = 0.012;
const FADE_SECONDS = 0.6;
/** How long a struck vessel stops engines, per unit of impact strength (plus a base). */
const HALT_BASE = 2.5;
const HALT_PER_STRENGTH = 4;
const ACCEL = 0.9;
const BRAKE = 1.4;
/** Seconds a ferry waits at its terminal for people to come and go, and casts off in once its passenger is aboard. */
const FERRY_CALL = 18;
const FERRY_CAST_OFF = 3;
/** Seconds it still waits, once its cars are aboard, for anyone coming on foot. */
const FERRY_LAST_CALL = 9;
/** Seconds its ramp takes to come down or up. */
const FERRY_RAMP_SECONDS = 1.5;
/** On foot, a ferry is boarded from this near its side; other boats from their middle. */
const FERRY_REACH_ALLOWANCE = 1;

export interface Berth {
  id: string;
  buildingId: string;
  buildingType: BuildingType;
  /** World-cell position where the vessel moors. */
  x: number;
  z: number;
  /** World-cell open-water staging point outside the slip/quay. */
  approachX: number;
  approachZ: number;
  /** Grid cell coordinates for A* routing to the approach point. */
  approachCellX: number;
  approachCellZ: number;
  /** True when the docking lane is aligned with the moored hull. */
  straightSlip?: boolean;
  /** Seconds a boat lies here at least, where that is longer than usual. */
  stay?: number;
  boardSide?: number;
  /** Yaw while moored at the berth. */
  dockYaw: number;
  allowedKinds: readonly BoatKind[];
}

interface PolyPath {
  xs: number[];
  zs: number[];
  ss: number[];
  length: number;
}

export type BoatPhase = 'cruising' | 'docking' | 'docked' | 'undocking' | 'departing';

export interface BuildingMaritimeVessel {
  id: number;
  kind: BoatKind;
  phase: BoatPhase;
  berthId: string;
  x: number;
  z: number;
}

export interface BuildingMaritimeStatus {
  totalBerths: number;
  occupiedBerths: number;
  allowedKinds: BoatKind[];
  vessels: BuildingMaritimeVessel[];
}

interface Boat {
  id: number;
  kind: BoatKind;
  spec: VesselSpec;
  mesh: THREE.Group;
  wake: THREE.Mesh;
  phase: BoatPhase;
  path: PolyPath;
  s: number;
  seg: number;
  v: number;
  x: number;
  z: number;
  yaw: number;
  targetBerth: Berth | null;
  dockTimer: number;
  cargoVisit?: CargoVisit;
  bobSeed: number;
  age: number;
  leaving: number;
  /** Shoved off its course by a collision: offset from the route and its drift, in cells. */
  ox: number;
  oz: number;
  ovx: number;
  ovz: number;
  /** Rocking left by an impact, 0..1, and the all-stop time remaining after it. */
  shock: number;
  halt: number;
  /** A ferry's bow ramp: 0 stowed, 1 down on the quay. */
  ramp: number;
  /** A passenger boarded this ferry during its call, and is waiting for it to sail. */
  hurry: boolean;
  /** One of the imported vessels, if it is. */
  tripo?: TripoVessel;
  /** Of the size that calls at the harbor's quay, not the freight port's. */
  harborSize: boolean;
}

/** A vessel's footprint for collisions: an oriented box with its motion and mass. */
export interface CrewedBoat { id: number; mesh: THREE.Object3D; crew: readonly BoatCrewPlace[] }

export interface VesselHull {
  id: number;
  kind: BoatKind;
  /** What it is called, when its kind does not say. */
  name?: string;
  x: number;
  z: number;
  yaw: number;
  halfLength: number;
  halfBeam: number;
  vx: number;
  vz: number;
  /** Relative mass (footprint area); moored vessels count as much heavier. */
  mass: number;
}

function cruiseClearance(kind: BoatKind, berth?: Berth | null): number {
  if (kind === 'cargo') return berth?.buildingType === BuildingType.TRANS_HARBOR ? 2 : 3;
  return kind === 'superyacht' || kind === 'ferry' ? 2 : 1;
}

/** The modelled ferry has decks to walk; the code-built stand-in has none. */
function isBoardableFerry(boat: Pick<Boat, 'kind' | 'mesh'>): boolean {
  return boat.kind === 'ferry' && boat.mesh.name === PASSENGER_FERRY_MODEL;
}

/** A channel wide enough for the vessel; a ferry still squeezes along a narrower one to reach its terminal. */
function findRoute(net: WaterNetwork, kind: BoatKind, from: readonly [number, number], to: readonly [number, number], clearance = cruiseClearance(kind)) {
  return net.findWaterPath(from[0], from[1], to[0], to[1], clearance)
    ?? (kind === 'ferry' ? net.findWaterPath(from[0], from[1], to[0], to[1]) : null);
}

const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

/** True when every point of the route has navigable water in all eight neighbouring cells. */
function wideRoute(net: WaterNetwork, pts: ReadonlyArray<readonly [number, number]>): boolean {
  for (const [x, z] of pts) {
    const cx = Math.floor(x), cz = Math.floor(z);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const nx = cx + dx, nz = cz + dz;
        // Past the map's edge is open sea.
        if (nx < 0 || nz < 0 || nx >= net.size || nz >= net.size) continue;
        if (!net.isNavigable(nx, nz)) return false;
      }
    }
  }
  return true;
}

function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function facingNormal(facing: WaterfrontFacing): [number, number] {
  switch (facing) {
    case 'N': return [0, -1];
    case 'S': return [0, 1];
    case 'W': return [-1, 0];
    case 'E': return [1, 0];
  }
}

function overWater(grid: Grid, b: PlacedBuilding): boolean {
  const { w, d } = getEffectiveSize(b.type, b.orientation);
  for (let x = b.position.x; x < b.position.x + w; x++) {
    for (let z = b.position.z; z < b.position.z + d; z++) if (grid[x]?.[z]?.terrain === 'water') return true;
  }
  return false;
}

function waterSignature(state: CityState): string {
  let sig = `${state.id}:${state.siteId ?? ''}:${state.grid.length}|`;
  for (const b of state.buildings) {
    // Bridges too: ships pass under them, but not through their piers.
    if (canDockBoats(b.type) || ((isRoad(b.type) || isRailTrack(b.type)) && overWater(state.grid, b))) {
      sig += `${b.id}@${b.type},${b.position.x},${b.position.z},${b.orientation ?? ''};`;
    }
  }
  return sig;
}

const DIRS8 = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
] as const;

/**
 * Indexes navigable water cells, map-edge shipping entrances, and port/marina berths.
 */
export class WaterNetwork {
  readonly size: number;
  readonly navigable: Uint8Array;
  readonly clearance: Uint8Array;
  readonly component: Int32Array;
  readonly waterCount: number;
  readonly edgeGates: Array<{ x: number; z: number; comp: number }> = [];
  readonly openWaypoints: Array<{ x: number; z: number; comp: number }> = [];
  readonly berths: Berth[] = [];

  constructor(grid: Grid, buildings: readonly PlacedBuilding[], private readonly landings: CultureConfig['buildingOverrides'] = undefined) {
    const n = grid.length;
    this.size = n;
    this.navigable = new Uint8Array(n * n);
    this.clearance = new Uint8Array(n * n);
    this.component = new Int32Array(n * n).fill(-1);

    // Bridges over sailable water stand high enough for ships to pass under, between their piers.
    const byId = new Map(buildings.map(b => [b.id, b] as const));
    const roadAt = (x: number, z: number) => {
      const id = grid[x]?.[z]?.buildingId;
      const b = id ? byId.get(id) : undefined;
      return !!b && isRoad(b.type);
    };
    const railAt = (x: number, z: number) => !!grid[x]?.[z]?.railId;
    const underBridge = (cell: Grid[number][number], x: number, z: number) => {
      const road = cell.buildingId ? byId.get(cell.buildingId) : undefined;
      if (cell.buildingId && !(road && isRoad(road.type) && !hasBridgePier(road, x, z, roadAt))) return false;
      const rail = cell.railId ? byId.get(cell.railId) : undefined;
      if (cell.railId && !(rail && !hasBridgePier(rail, x, z, railAt))) return false;
      return true;
    };

    // Offshore decks are outside the saved land lots. Keep cruising routes in
    // the fairway; only the explicit docking legs enter the fingers' narrow slips.
    const decks = new Set<number>();
    for (const building of buildings) {
      const deck = maritimeDeckExtent(building.type, hasMarinaSuperyachtAccess(grid, building));
      if (!deck) continue;
      const facing = getWaterfrontFacing(grid, building.position, building.type, building.orientation, true);
      if (!facing) continue;
      const [nx, nz] = facingNormal(facing);
      const { w, d } = getEffectiveSize(building.type, building.orientation);
      const { x, z } = building.position;
      const faceX = x + w / 2 + nx * w / 2;
      const faceZ = z + d / 2 + nz * d / 2;
      for (let out = .5; out < deck.length; out++) {
        for (let along = -deck.width / 2; along < deck.width / 2; along += .5) {
          const cx = Math.floor(faceX + nx * out - nz * along);
          const cz = Math.floor(faceZ + nz * out + nx * along);
          if (cx >= 0 && cx < n && cz >= 0 && cz < n) decks.add(cx * n + cz);
        }
      }
    }

    let water = 0;
    const bfsQueue = new Int32Array(n * n);
    let head = 0, tail = 0;

    for (let x = 0; x < n; x++) {
      for (let z = 0; z < n; z++) {
        const idx = x * n + z;
        const cell = grid[x]?.[z];
        if (cell?.terrain === 'water' && !decks.has(idx) && underBridge(cell, x, z)) {
          this.navigable[idx] = 1;
          this.clearance[idx] = 255;
          water++;
        } else {
          this.clearance[idx] = 0;
          bfsQueue[tail++] = idx;
        }
      }
    }
    this.waterCount = water;
    if (water === 0) return;

    // Multi-source BFS for shore/pier clearance distance
    while (head < tail) {
      const cur = bfsQueue[head++];
      const cx = Math.floor(cur / n), cz = cur % n;
      const nextDist = Math.min(254, this.clearance[cur] + 1);
      for (let i = 0; i < 4; i++) {
        const nx = cx + DIRS8[i][0], nz = cz + DIRS8[i][1];
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        const nIdx = nx * n + nz;
        if (this.clearance[nIdx] > nextDist) {
          this.clearance[nIdx] = nextDist;
          bfsQueue[tail++] = nIdx;
        }
      }
    }

    // Connected water components so boats only pick mutually reachable endpoints
    let nextComp = 0;
    const compSizes: number[] = [];
    for (let x = 0; x < n; x++) {
      for (let z = 0; z < n; z++) {
        const startIdx = x * n + z;
        if (!this.navigable[startIdx] || this.component[startIdx] >= 0) continue;
        const compId = nextComp++;
        let count = 0;
        let qh = 0, qt = 0;
        bfsQueue[qt++] = startIdx;
        this.component[startIdx] = compId;
        while (qh < qt) {
          const cur = bfsQueue[qh++];
          count++;
          const cx = Math.floor(cur / n), cz = cur % n;
          for (let i = 0; i < 4; i++) {
            const nx = cx + DIRS8[i][0], nz = cz + DIRS8[i][1];
            if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
            const nIdx = nx * n + nz;
            if (this.navigable[nIdx] && this.component[nIdx] < 0) {
              this.component[nIdx] = compId;
              bfsQueue[qt++] = nIdx;
            }
          }
        }
        compSizes.push(count);
      }
    }

    // Collect map-edge water gates (spaced cleanly, away from immediate rocks where possible)
    const addEdgeCandidate = (x: number, z: number) => {
      const idx = x * n + z;
      if (!this.navigable[idx]) return;
      const comp = this.component[idx];
      if (compSizes[comp] < 12) return;
      if (this.clearance[idx] < 2) return;
      if (this.edgeGates.some(g => Math.abs(g.x - x) + Math.abs(g.z - z) < 3)) return;
      this.edgeGates.push({ x, z, comp });
    };
    for (let i = 1; i < n - 1; i++) {
      addEdgeCandidate(0, i);
      addEdgeCandidate(n - 1, i);
      addEdgeCandidate(i, 0);
      addEdgeCandidate(i, n - 1);
    }

    // Collect open cruising waypoints for inland lakes or coastal variety
    for (let x = 2; x < n - 2; x += 4) {
      for (let z = 2; z < n - 2; z += 4) {
        const idx = x * n + z;
        if (!this.navigable[idx] || this.clearance[idx] < 2) continue;
        const comp = this.component[idx];
        if (compSizes[comp] >= 16) this.openWaypoints.push({ x, z, comp });
      }
    }

    this.discoverBerths(grid, buildings, compSizes, underBridge);
  }

  isNavigable(x: number, z: number): boolean {
    return x >= 0 && z >= 0 && x < this.size && z < this.size && this.navigable[x * this.size + z] === 1;
  }

  private findNearestNavigable(cx: number, cz: number, maxRadius = 3): [number, number] | null {
    const rx = Math.round(cx), rz = Math.round(cz);
    if (this.isNavigable(rx, rz)) return [rx, rz];
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      for (let dz = -maxRadius; dz <= maxRadius; dz++) {
        const x = rx + dx, z = rz + dz;
        if (!this.isNavigable(x, z)) continue;
        const d = (x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2;
        if (d < bestD) {
          bestD = d;
          best = [x, z];
        }
      }
    }
    return best;
  }

  private discoverBerths(
    grid: Grid,
    buildings: readonly PlacedBuilding[],
    compSizes: readonly number[],
    clearWater: (cell: Grid[number][number], x: number, z: number) => boolean,
  ): void {
    for (const b of buildings) {
      if (!canDockBoats(b.type)) continue;
      const facing = getWaterfrontFacing(grid, b.position, b.type, b.orientation, true);
      if (!facing) continue;

      const { w, d } = getEffectiveSize(b.type, b.orientation);
      const [nx, nz] = facingNormal(facing);
      // Tangent vector along the shoreline
      const tx = -nz, tz = nx;
      const centerX = b.position.x + w / 2;
      const centerZ = b.position.z + d / 2;
      const halfOut = (facing === 'N' || facing === 'S' ? d : w) / 2;

      const slots = maritimeSlots(b.type, hasMarinaSuperyachtAccess(grid, b), this.landings?.[b.type]?.landing);

      for (const slot of slots) {
        const bx = centerX + nx * (halfOut + slot.outDist) + tx * slot.alongOffset;
        const bz = centerZ + nz * (halfOut + slot.outDist) + tz * slot.alongOffset;
        if (slot.approach && slot.bow) {
          const fx = tx * slot.bow.along + nx * slot.bow.out;
          const fz = tz * slot.bow.along + nz * slot.bow.out;
          const length = Math.max(...slot.kinds.map(kind => VESSEL_SPECS[kind].length));
          // Quays line the ferry's slip, so its sides may brush the cells beside.
          const beam = Math.min(...slot.kinds.map(kind => kind === 'ferry' ? .96 : Infinity), Math.max(...slot.kinds.map(kind => VESSEL_SPECS[kind].beam)));
          for (const out of [slot.approach.out, ...slot.nearer ?? []]) {
            const approachX = centerX + nx * (halfOut + out) + tx * slot.approach.along;
            const approachZ = centerZ + nz * (halfOut + out) + tz * slot.approach.along;
            const cellX = Math.floor(approachX), cellZ = Math.floor(approachZ);
            if (!this.isNavigable(cellX, cellZ)) continue;
            const comp = this.component[cellX * this.size + cellZ];
            if (compSizes[comp] < 12) continue;
            const gap = Math.hypot(approachX - bx, approachZ - bz);
            const samples = Math.ceil((gap + length) * 8);
            let clear = true;
            for (let i = 0; i <= samples && clear; i++) {
              const along = -length / 2 + i * (gap + length) / samples;
              for (const side of [-beam / 2, 0, beam / 2]) {
                const x = Math.floor(bx - fx * along - fz * side);
                const z = Math.floor(bz - fz * along + fx * side);
                const cell = grid[x]?.[z];
                if (cell?.terrain !== 'water' || !clearWater(cell, x, z)) {
                  clear = false;
                  break;
                }
              }
            }
            if (!clear) continue;
            this.berths.push({
              id: `${b.id}:${slot.suffix}`,
              buildingId: b.id,
              buildingType: b.type,
              x: bx,
              z: bz,
              approachX,
              approachZ,
              approachCellX: cellX,
              approachCellZ: cellZ,
              dockYaw: Math.atan2(-fz, fx),
              straightSlip: true,
              stay: slot.stay,
              boardSide: slot.boardSide,
              allowedKinds: slot.kinds,
            });
            break;
          }
          continue;
        }
        const berthCell = this.findNearestNavigable(bx - 0.5, bz - 0.5, 2);
        if (!berthCell) continue;
        const comp = this.component[berthCell[0] * this.size + berthCell[1]];
        if (comp < 0 || compSizes[comp] < 12) continue;

        // Find open-water approach point 3..4 cells outward from the water face
        let appCell: [number, number] | null = null;
        for (const dist of [3.6, 2.6, 1.8]) {
          const ax = centerX + nx * (halfOut + dist) + tx * slot.alongOffset;
          const az = centerZ + nz * (halfOut + dist) + tz * slot.alongOffset;
          const c = this.findNearestNavigable(ax - 0.5, az - 0.5, 1);
          if (c && this.component[c[0] * this.size + c[1]] === comp) {
            appCell = c;
            break;
          }
        }
        appCell ??= berthCell;

        // Parallel to quay (along tangent) vs bow-in toward slip (-normal)
        const yaw = slot.bowIn
          ? Math.atan2(nz, -nx)
          : Math.atan2(-tz, tx);

        this.berths.push({
          id: `${b.id}:${slot.suffix}`,
          buildingId: b.id,
          buildingType: b.type,
          x: Math.max(0.6, Math.min(this.size - 0.6, bx)),
          z: Math.max(0.6, Math.min(this.size - 0.6, bz)),
          approachX: appCell[0] + 0.5,
          approachZ: appCell[1] + 0.5,
          approachCellX: appCell[0],
          approachCellZ: appCell[1],
          dockYaw: yaw,
          allowedKinds: slot.kinds,
        });
      }
    }
  }

  /** A* water route between two navigable cells, favoring offshore channel clearance. */
  findWaterPath(sx: number, sz: number, gx: number, gz: number, minClearance = 1): Array<[number, number]> | null {
    const n = this.size;
    if (!this.isNavigable(sx, sz) || !this.isNavigable(gx, gz)) return null;
    const startIdx = sx * n + sz;
    const goalIdx = gx * n + gz;
    if (this.component[startIdx] !== this.component[goalIdx]) return null;
    if (this.clearance[startIdx] < minClearance || this.clearance[goalIdx] < minClearance) return null;
    if (startIdx === goalIdx) return [[sx + 0.5, sz + 0.5]];

    const gScore = new Float32Array(n * n).fill(Infinity);
    const parent = new Int32Array(n * n).fill(-1);
    const closed = new Uint8Array(n * n);
    gScore[startIdx] = 0;

    // Simple binary min-heap
    const heapKeys: number[] = [Math.hypot(gx - sx, gz - sz)];
    const heapVals: number[] = [startIdx];
    const push = (k: number, v: number) => {
      let i = heapKeys.length;
      heapKeys.push(k);
      heapVals.push(v);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapKeys[p] <= k) break;
        heapKeys[i] = heapKeys[p];
        heapVals[i] = heapVals[p];
        i = p;
      }
      heapKeys[i] = k;
      heapVals[i] = v;
    };
    const pop = (): number => {
      const top = heapVals[0];
      const lk = heapKeys.pop()!, lv = heapVals.pop()!;
      if (heapKeys.length > 0) {
        let i = 0;
        const len = heapKeys.length;
        for (;;) {
          const left = i * 2 + 1, right = left + 1;
          if (left >= len) break;
          const child = right < len && heapKeys[right] < heapKeys[left] ? right : left;
          if (heapKeys[child] >= lk) break;
          heapKeys[i] = heapKeys[child];
          heapVals[i] = heapVals[child];
          i = child;
        }
        heapKeys[i] = lk;
        heapVals[i] = lv;
      }
      return top;
    };

    while (heapKeys.length > 0) {
      const cur = pop();
      if (cur === goalIdx) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = Math.floor(cur / n), cz = cur % n;

      for (const [dx, dz, stepLen] of DIRS8) {
        const nx = cx + dx, nz = cz + dz;
        if (!this.isNavigable(nx, nz)) continue;
        // Prevent diagonal clipping past land corners
        if (dx !== 0 && dz !== 0 && (!this.isNavigable(cx + dx, cz) || !this.isNavigable(cx, cz + dz))) continue;
        const nIdx = nx * n + nz;
        if (closed[nIdx] || this.clearance[nIdx] < minClearance) continue;

        const nearEnd = Math.abs(nx - gx) + Math.abs(nz - gz) <= 3 || Math.abs(nx - sx) + Math.abs(nz - sz) <= 2;
        const shorePenalty = nearEnd ? 0 : 1.5 / Math.max(1, Math.min(5, this.clearance[nIdx]));
        const tentative = gScore[cur] + stepLen + shorePenalty;
        if (tentative < gScore[nIdx]) {
          gScore[nIdx] = tentative;
          parent[nIdx] = cur;
          push(tentative + Math.hypot(gx - nx, gz - nz), nIdx);
        }
      }
    }

    if (parent[goalIdx] < 0) return null;
    const raw: Array<[number, number]> = [];
    for (let at = goalIdx; at >= 0; at = parent[at]) {
      raw.push([Math.floor(at / n) + 0.5, (at % n) + 0.5]);
    }
    raw.reverse();
    const smoothed = smoothWaterPoints(raw);
    // Corner cutting must not round through a quay or a shoreline.
    for (let i = 1; i < smoothed.length; i++) {
      const [ax, az] = smoothed[i - 1], [bx, bz] = smoothed[i];
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) * 8);
      for (let step = 0; step <= steps; step++) {
        const x = Math.floor(ax + (bx - ax) * step / steps);
        const z = Math.floor(az + (bz - az) * step / steps);
        if (!this.isNavigable(x, z) || this.clearance[x * n + z] < minClearance) return raw;
      }
    }
    return smoothed;
  }
}

/** Subdivides & rounds sharp polyline turns for fluid maritime steering. */
function smoothWaterPoints(points: Array<[number, number]>): Array<[number, number]> {
  if (points.length <= 2) return points;
  // Thin collinear intermediate steps first, keeping every ~3rd point
  const sparse: Array<[number, number]> = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = sparse[sparse.length - 1];
    const next = points[i + 1];
    const cur = points[i];
    const cross = Math.abs((cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]));
    if (cross > 0.01 || Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) >= 2.8) {
      sparse.push(cur);
    }
  }
  sparse.push(points[points.length - 1]);

  // One Chaikin corner-cutting pass for natural curved wakes
  if (sparse.length <= 2) return sparse;
  const out: Array<[number, number]> = [sparse[0]];
  for (let i = 0; i < sparse.length - 1; i++) {
    const [ax, az] = sparse[i];
    const [bx, bz] = sparse[i + 1];
    if (i > 0) out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25]);
    if (i < sparse.length - 2) out.push([ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
  }
  out.push(sparse[sparse.length - 1]);
  return out;
}

function buildPolyPath(points: ReadonlyArray<[number, number]>): PolyPath {
  const xs: number[] = [];
  const zs: number[] = [];
  const ss: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    if (i > 0) {
      const dist = Math.hypot(x - xs[xs.length - 1], z - zs[zs.length - 1]);
      if (dist < 1e-4) continue;
      total += dist;
    }
    xs.push(x);
    zs.push(z);
    ss.push(total);
  }
  if (xs.length === 1) {
    xs.push(xs[0] + 0.01);
    zs.push(zs[0]);
    ss.push(0.01);
    total = 0.01;
  }
  return { xs, zs, ss, length: total };
}

/**
 * Simulates passing maritime vessels and boats docking at waterfront ports,
 * docks, marinas, ferry terminals, and harbors.
 */
export class BoatManager {
  private scene: THREE.Object3D;
  /** Every boat and its spray: hidden as one on the Transport map layer. */
  private readonly layer = new THREE.Group();
  private boats: Boat[] = [];
  private riding: Boat | null = null;
  private deckWalker: FerryPerson | null = null;
  private pierDeckHeight?: (x: number, z: number) => number;
  private readonly vesselAccess = new Map<Boat, DockedVesselAccess>();
  /** The cars that cross by ferry; absent until the town's traffic is known. */
  private ferryCars: FerryCars | null = null;
  private vesselObstacles: ObstacleMap | null = null;
  /** Earliest time to try again after failing to find the ridden boat somewhere to cruise to. */
  private cruiseRetry = 0;
  private network: WaterNetwork | null = null;
  private occupiedBerths = new Set<string>();
  private sig = '';
  private enabled = true;
  private night = false;
  private maxBoats = 14;
  private nextId = 1;
  private time = 0;
  private ocean: Ocean | null = null;
  /** Spray off the bows of every vessel near the camera; made when the sea is first shown. */
  private spray: BoatSpray | null = null;
  private spawnCooldown = 0;
  private freightPort?: (id: string) => FreightPortOperations | undefined;
  private cargoStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private nightMaterial = new THREE.MeshStandardMaterial({
    color: 0x263238,
    emissive: 0xffcc77,
    emissiveIntensity: 0,
    roughness: 0.3,
  });

  constructor(scene: THREE.Scene) {
    this.layer.name = 'boats';
    scene.add(this.layer);
    this.scene = this.layer;
  }

  /** The Transport map layer (roads and rail) hides the boats; main.ts also holds them still meanwhile. */
  setHidden(hidden: boolean): void {
    this.layer.visible = !hidden;
  }

  setOcean(ocean: Ocean): void {
    this.ocean = ocean;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  setMaxBoats(max: number): void {
    this.maxBoats = Math.max(0, max);
  }

  setNight(isNight: boolean): void {
    this.night = isNight;
    // Ghost ships are gone by morning, unless the player is aboard.
    if (!isNight) for (const boat of this.boats) if (boat.tripo?.sails === 'night' && boat.leaving < 0 && boat !== this.riding) boat.leaving = 0;
    this.nightMaterial.emissiveIntensity = isNight ? 0.9 : 0.05;
  }

  setFreightPortLookup(lookup: (id: string) => FreightPortOperations | undefined): void {
    this.freightPort = lookup;
  }

  setPierDeckHeight(lookup: (x: number, z: number) => number): void {
    this.pierDeckHeight = lookup;
  }

  /** The traffic whose cars the ferries carry. */
  setFerryTraffic(traffic: FerryTraffic): void {
    this.ferryCars?.clear();
    this.ferryCars = new FerryCars(traffic);
  }

  /** Where the player is, on foot or driving: a moored vessel waits for them, and cars stop for them. */
  setDeckWalker(walker: FerryPerson | null): void {
    this.deckWalker = walker;
  }

  dockedVesselObstacles(): ObstacleMap | null {
    return this.vesselObstacles;
  }

  /** A walker on a deck or gangway keeps that vessel at the berth. */
  private hasDeckWalker(boat: Boat): boolean {
    const walker = this.deckWalker;
    const access = this.vesselAccess.get(boat);
    if (!walker || !access) return false;
    return access.boxes.some(box => box.walkable && walker.x >= box.x0 && walker.x <= box.x1
      && walker.z >= box.z0 && walker.z <= box.z1 && walker.y >= (box.bottom ?? 0) - .04
      && walker.y <= (box.base ?? 0) + box.top + .45);
  }

  /** Height of the quay a ferry's ramp comes down on; undefined until the terminal has been built. */
  private quayHeight(berth: { x: number; z: number; dockYaw: number }): number | undefined {
    const [x, z] = ferryRampLanding(berth.x, berth.z, berth.dockYaw);
    const y = this.pierDeckHeight?.(x, z);
    return y !== undefined && Number.isFinite(y) ? y : undefined;
  }

  private updateFerryCars(net: WaterNetwork, dt: number): void {
    if (!this.ferryCars) return;
    const berths = net.berths.flatMap(berth => {
      if (!berth.allowedKinds.includes('ferry')) return [];
      const quay = this.quayHeight(berth);
      return quay === undefined ? [] : [{ id: berth.id, x: berth.x, z: berth.z, yaw: berth.dockYaw, quay }];
    });
    const ships = this.boats.filter(isBoardableFerry).map(boat => ({
      id: boat.id,
      mesh: boat.mesh,
      berth: boat.phase === 'docked' && this.vesselAccess.has(boat) ? boat.targetBerth?.id ?? null : null,
      base: boat.mesh.position.y / CELL_SIZE,
      afloat: boat.leaving < 0 && boat.age >= FADE_SECONDS,
      hurry: boat.hurry,
    }));
    this.ferryCars.update(dt, berths, ships, this.deckWalker ? [this.deckWalker] : []);
  }

  /** A boat with the player or their car aboard keeps to the map, and a ferry to its terminals. */
  private isBound(boat: Boat): boolean {
    return boat === this.riding || !!this.ferryCars?.hasGuest(boat.id);
  }

  private syncVesselAccess(boats: readonly Boat[], size: number): void {
    let changed = false;
    for (const [boat, access] of this.vesselAccess) {
      if (boats.includes(boat) && boat.phase === 'docked' && boat.leaving < 0) continue;
      access.dispose();
      this.vesselAccess.delete(boat);
      changed = true;
    }
    for (const boat of boats) {
      if (boat.phase !== 'docked' || boat.leaving >= 0) continue;
      const yacht = boat.kind === 'superyacht' && boat.mesh.name === 'superyacht';
      const cargoSide = boat.kind === 'cargo' && boat.mesh.name === CARGO_SHIP_MODEL ? boat.targetBerth?.boardSide : undefined;
      const ferry = isBoardableFerry(boat);
      if (ferry && boat.ramp < 1) {
        // The ramp is up, or on its way.
        const raised = this.vesselAccess.get(boat);
        raised?.dispose();
        if (this.vesselAccess.delete(boat)) changed = true;
        continue;
      }
      if (!yacht && !cargoSide && !ferry) continue;
      const [x, z] = cargoSide ? cargoGangwayLanding(boat.x, boat.z, boat.yaw, cargoSide)
        : ferry ? ferryRampLanding(boat.x, boat.z, boat.yaw)
        : yachtGangwayLanding(boat.x, boat.z, boat.yaw);
      const pierY = this.pierDeckHeight?.(x, z);
      const existing = this.vesselAccess.get(boat);
      if (existing && existing.pierY === pierY) continue;
      existing?.dispose();
      this.vesselAccess.delete(boat);
      changed ||= existing !== undefined;
      if (pierY === undefined || !Number.isFinite(pierY)) continue;
      const access = cargoSide ? createDockedCargoAccess(boat.x, boat.z, boat.yaw, boat.mesh.position.y, pierY, cargoSide)
        : ferry ? createDockedFerryAccess(boat.x, boat.z, boat.yaw, boat.mesh.position.y, pierY)
        : createDockedYachtAccess(boat.x, boat.z, boat.yaw, boat.mesh.position.y, pierY);
      this.vesselAccess.set(boat, access);
      this.scene.add(access.group);
      changed = true;
    }
    if (changed) {
      this.vesselObstacles = this.vesselAccess.size
        ? new ObstacleMap(size, [...this.vesselAccess.values()].flatMap(access => access.boxes)) : null;
    }
  }

  /** The nearest moving boat within `radius` cells, for the player to ride along. */
  nearestRideable(x: number, z: number, radius: number, except?: Rideable | null): Rideable | null {
    let best: Boat | null = null;
    let bestD = radius * radius;
    for (const boat of this.boats) {
      if (boat === except || boat.leaving >= 0 || boat.age < FADE_SECONDS) continue;
      // Moored yachts and cargo ships are only visited; a ferry takes passengers from its deck or the pier.
      if (this.vesselAccess.has(boat) && boat.kind !== 'ferry') continue;
      const d = isBoardableFerry(boat) ? (ferryDistance(x, z, boat) + FERRY_REACH_ALLOWANCE) ** 2 : (boat.x - x) ** 2 + (boat.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = boat;
      }
    }
    return best;
  }

  /** Marks the boat the player rides on: it keeps cruising instead of leaving the map. */
  setRiding(boat: Rideable | null): void {
    this.riding = boat && this.boats.includes(boat as Boat) ? boat as Boat : null;
    const ferry = this.riding;
    if (ferry?.kind === 'ferry' && ferry.phase === 'docked') {
      ferry.dockTimer = Math.min(ferry.dockTimer, FERRY_CAST_OFF);
      ferry.hurry = true;
    }
  }

  /** Whether a moored ferry is waiting for cars to finish driving on or off. */
  isLoadingCars(boat: Rideable): boolean {
    return !!this.ferryCars?.busy(boat.id);
  }

  /** Whether this ferry is moored with its ramp down, so a passenger can walk off. */
  canStepAshore(boat: Rideable): boolean {
    return isBoardableFerry(boat as Boat) && this.vesselAccess.has(boat as Boat);
  }

  /** The boat being ridden, or null once it has gone. */
  getRiding(): Rideable | null {
    return this.riding;
  }

  getBoats(): readonly { id: number; kind: BoatKind; phase: BoatPhase; x: number; z: number; berthId: string | null }[] {
    return this.boats.map(b => ({
      id: b.id,
      kind: b.kind,
      phase: b.phase,
      x: b.x,
      z: b.z,
      berthId: b.targetBerth?.id ?? null,
    }));
  }

  /** Boats with places for the game's people aboard, in the scene's frame. */
  getCrewed(): CrewedBoat[] {
    if (!this.layer.visible) return [];
    return this.boats.flatMap(({ id, mesh }) => mesh.userData.crew ? [{ id, mesh, crew: mesh.userData.crew as BoatCrewPlace[] }] : []);
  }

  /** Every vessel afloat, as an oriented box with its motion, for the player's boat to strike. */
  getHulls(): VesselHull[] {
    const hulls: VesselHull[] = [];
    for (const b of this.boats) {
      if (b.leaving >= 0 || b.age < FADE_SECONDS) continue;
      const [dx, dz] = b.phase === 'docked' ? [0, 0] : this.travelDirection(b);
      const moored = b.phase === 'docked' ? 4 : 1;
      hulls.push({
        id: b.id,
        kind: b.kind,
        name: b.tripo?.name.toLowerCase(),
        x: b.x,
        z: b.z,
        yaw: b.yaw,
        halfLength: b.spec.length * 0.48,
        halfBeam: b.spec.beam * 0.5,
        vx: dx * b.v + b.ovx,
        vz: dz * b.v + b.ovz,
        mass: b.spec.length * b.spec.beam * moored,
      });
    }
    return hulls;
  }

  /**
   * A collision: the vessel takes a change of velocity and a shove (cells), rocks,
   * and stops engines for a while. Moored vessels only rock against their lines.
   */
  strike(id: number, dvx: number, dvz: number, shoveX: number, shoveZ: number, strength: number): void {
    const boat = this.boats.find(b => b.id === id);
    if (!boat || boat.leaving >= 0) return;
    boat.shock = Math.min(1, Math.max(boat.shock, strength));
    if (strength > 0.1) boat.halt = Math.max(boat.halt, HALT_BASE + HALT_PER_STRENGTH * strength);
    if (boat.phase === 'docked') return;
    boat.ovx += dvx;
    boat.ovz += dvz;
    boat.ox += shoveX;
    boat.oz += shoveZ;
    boat.x += shoveX;
    boat.z += shoveZ;
  }

  getBerths(): readonly Berth[] {
    return this.network?.berths ?? [];
  }

  /** Live berth & vessel status for a waterfront / harbor building. */
  getBuildingMaritimeStatus(buildingId: string, state?: CityState | null): BuildingMaritimeStatus {
    if (state) this.syncNetwork(state);
    const berths = (this.network?.berths ?? []).filter(b => b.buildingId === buildingId);
    const berthIds = new Set(berths.map(b => b.id));
    const allowedSet = new Set<BoatKind>();
    for (const berth of berths) {
      for (const k of berth.allowedKinds) allowedSet.add(k);
    }
    const vessels: BuildingMaritimeVessel[] = [];
    for (const b of this.boats) {
      if (b.leaving >= 0 || !b.targetBerth || !berthIds.has(b.targetBerth.id)) continue;
      vessels.push({
        id: b.id,
        kind: b.kind,
        phase: b.phase,
        berthId: b.targetBerth.id,
        x: b.x,
        z: b.z,
      });
    }
    return {
      totalBerths: berths.length,
      occupiedBerths: berths.filter(b => this.occupiedBerths.has(b.id)).length,
      allowedKinds: Array.from(allowedSet),
      vessels,
    };
  }

  /** Requests an inbound vessel for an open berth at `buildingId`. */
  dispatchVesselToBuilding(buildingId: string, state?: CityState | null): boolean {
    if (state) this.syncNetwork(state);
    const net = this.network;
    if (!net || !this.enabled) return false;
    const freeBerths = net.berths.filter(b => b.buildingId === buildingId && !this.occupiedBerths.has(b.id));
    for (const berth of freeBerths) {
      const boat = this.spawnInbound(net, berth);
      if (!boat) continue;
      this.boats.push(boat);
      return true;
    }
    return false;
  }

  private spawnInbound(net: WaterNetwork, berth: Berth): Boat | null {
    const comp = net.component[berth.approachCellX * net.size + berth.approachCellZ];
    const kind = pick(berth.allowedKinds);
    const pool = [...net.edgeGates, ...net.openWaypoints]
      .filter(gate => gate.comp === comp && !this.isCrowded(gate.x + .5, gate.z + .5, 2.2))
      .map(gate => ({ gate, distance: Math.hypot(gate.x + .5 - berth.approachX, gate.z + .5 - berth.approachZ) }))
      .filter(({ distance }) => distance >= 5)
      .sort((a, b) => a.distance - b.distance);
    let shortest: PolyPath | undefined;
    for (const { gate, distance } of pool.slice(0, 12)) {
      if (shortest && distance >= shortest.length) break;
      const points = findRoute(net, kind, [gate.x, gate.z], [berth.approachCellX, berth.approachCellZ], cruiseClearance(kind, berth));
      if (!points || points.length < 2) continue;
      points.push([berth.approachX, berth.approachZ]);
      const route = buildPolyPath(points);
      if (!shortest || route.length < shortest.length) shortest = route;
    }
    if (!shortest) return null;
    this.occupiedBerths.add(berth.id);
    return this.instantiateBoat(kind, shortest, berth);
  }

  clear(): void {
    for (const boat of this.boats) this.removeBoatMesh(boat);
    this.boats = [];
    this.ferryCars?.clear();
    this.syncVesselAccess([], 0);
    this.deckWalker = null;
    this.spray?.dispose();
    this.spray = null;
    this.riding = null;
    this.occupiedBerths.clear();
    this.network = null;
    this.sig = '';
  }

  update(deltaTime: number, state: CityState | null): void {
    if (!state || !this.enabled) return;
    const dt = Math.min(deltaTime, 0.05);
    this.time += dt;

    this.syncNetwork(state);
    const net = this.network;
    if (!net || net.waterCount < 12) return;

    this.adjustBoatCount(net, dt);

    for (let i = this.boats.length - 1; i >= 0; i--) {
      if (!this.stepBoat(this.boats[i], net, dt)) {
        const removed = this.boats[i];
        if (removed === this.riding) this.riding = null;
        if (removed.targetBerth) this.occupiedBerths.delete(removed.targetBerth.id);
        this.removeBoatMesh(removed);
        this.boats.splice(i, 1);
      }
    }
    this.separateBoats(net, dt);
    this.syncVesselAccess(this.boats, net.size);
    this.updateFerryCars(net, dt);
    this.throwSpray(dt);
  }

  /** Water thrown aside by the bows, where the sea is drawn close enough to see it. */
  private throwSpray(dt: number): void {
    const ocean = this.ocean?.isVisible() ? this.ocean : null;
    if (!ocean) {
      if (this.spray) this.spray.points.visible = false;
      return;
    }
    if (!this.spray) {
      this.spray = new BoatSpray();
      this.scene.add(this.spray.points);
    }
    const spray = this.spray;
    spray.points.visible = true;
    for (const boat of this.boats) {
      if (boat.v < 0.35 || boat.leaving >= 0 || boat.age < FADE_SECONDS || !ocean.drawsWakeAt(boat.x * CELL_SIZE, boat.z * CELL_SIZE)) continue;
      const { length, beam } = boat.spec;
      // It comes in bursts, as the bow meets one crest after another.
      const burst = Math.max(0, Math.sin(this.time * boat.spec.bobFreq * 1.3 + boat.bobSeed)) ** 2;
      const rate = 70 * boat.v * (0.25 + burst);
      const count = Math.floor(rate * dt + Math.random());
      const fx = Math.cos(boat.yaw), fz = -Math.sin(boat.yaw);
      const tall = Math.sqrt(beam / 0.22);
      for (let i = 0; i < count; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const along = length * (0.36 + Math.random() * 0.12);
        const out = beam * (0.15 + Math.random() * 0.2) * side;
        const x = (boat.x + fx * along - fz * out) * CELL_SIZE, z = (boat.z + fz * along + fx * out) * CELL_SIZE;
        const away = side * (0.12 + Math.random() * 0.25) * tall;
        spray.emit(
          x, WATER_Y + 0.015, z,
          fx * boat.v * 0.6 - fz * away, (0.2 + Math.random() * 0.35 * (0.5 + burst)) * tall, fz * boat.v * 0.6 + fx * away,
          (0.014 + Math.random() * 0.02) * tall, 0.35 + Math.random() * 0.35,
        );
      }
    }
    spray.update(dt, () => WATER_Y);
  }

  private syncNetwork(state: CityState): void {
    const overrides = getCulture(state.cultureId)?.buildingOverrides;
    const nextSig = `${waterSignature(state)}|${overrides?.[BuildingType.WATERFRONT_DOCK]?.landing ?? ''}`;
    if (nextSig === this.sig && this.network) return;
    this.sig = nextSig;
    const net = new WaterNetwork(state.grid, state.buildings, overrides);
    this.network = net;

    const validBerths = new Map(net.berths.map(b => [b.id, b]));
    this.occupiedBerths.clear();

    for (const boat of this.boats) {
      if (boat.targetBerth) {
        const updated = validBerths.get(boat.targetBerth.id);
        if (!updated || updated.x !== boat.targetBerth.x || updated.z !== boat.targetBerth.z) {
          // A missing or moved quay can no longer serve this visit.
          boat.cargoVisit?.cancel();
          boat.cargoVisit = undefined;
          boat.targetBerth = null;
          if (boat.phase === 'docked' || boat.phase === 'docking' || boat.phase === 'cruising') {
            this.beginDeparture(boat, net);
          }
        } else {
          boat.targetBerth = updated;
          this.occupiedBerths.add(updated.id);
        }
      }
      if (!net.isNavigable(Math.floor(boat.x), Math.floor(boat.z)) && boat.phase !== 'docked' && boat.phase !== 'docking' && boat.phase !== 'undocking') {
        if (boat.leaving < 0) boat.leaving = 0;
      }
    }
  }

  private adjustBoatCount(net: WaterNetwork, dt: number): void {
    if (this.maxBoats <= 0) {
      for (const b of this.boats) if (b.leaving < 0) b.leaving = 0;
      return;
    }
    const basePassing = Math.max(2, Math.floor(net.waterCount / 220));
    const portTraffic = net.berths.length * 2;
    const desired = Math.min(this.maxBoats, basePassing + portTraffic);

    let active = 0;
    for (const b of this.boats) if (b.leaving < 0) active++;

    for (let i = this.boats.length - 1; i >= 0 && active > desired; i--) {
      if (this.boats[i].leaving < 0 && this.boats[i].phase !== 'docked' && !this.isBound(this.boats[i])) {
        this.boats[i].leaving = 0;
        active--;
      }
    }

    this.spawnCooldown -= dt;
    if (active >= desired || this.spawnCooldown > 0) return;
    this.spawnCooldown = 0.6;
    const spawned = this.spawnBoat(net);
    if (spawned) this.boats.push(spawned);
  }

  private spawnBoat(net: WaterNetwork): Boat | null {
    const starts = net.edgeGates.length >= 2 ? net.edgeGates : net.openWaypoints;
    if (starts.length < 2 && net.berths.length === 0) return null;

    const freeBerths = net.berths.filter(b => !this.occupiedBerths.has(b.id));
    if (freeBerths.length && (starts.length < 2 || Math.random() < .85)) {
      const reservations = new Map<string, number>();
      for (const boat of this.boats) {
        const id = boat.targetBerth?.buildingId;
        if (id) reservations.set(id, (reservations.get(id) ?? 0) + 1);
      }
      const choices = new Map<string, Berth[]>();
      for (const berth of freeBerths) {
        const list = choices.get(berth.buildingId) ?? [];
        list.push(berth);
        choices.set(berth.buildingId, list);
      }
      const facilities = [...choices.entries()].sort(([a], [b]) => (reservations.get(a) ?? 0) - (reservations.get(b) ?? 0));
      for (const [, berths] of facilities) {
        const outerBerth = berths.find(berth => berth.allowedKinds.includes('superyacht'));
        if (outerBerth) {
          const boat = this.spawnInbound(net, outerBerth);
          if (boat) return boat;
        }
        const regularBerths = berths.filter(berth => berth !== outerBerth);
        if (regularBerths.length) {
          const boat = this.spawnInbound(net, pick(regularBerths));
          if (boat) return boat;
        }
      }
    }

    // Passing boat cruising across open water between edge gates / waypoints
    if (starts.length < 2) return null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const a = pick(starts);
      const peers = starts.filter(s => s.comp === a.comp && Math.hypot(s.x - a.x, s.z - a.z) >= MIN_BOAT_TRIP);
      if (!peers.length) continue;
      if (this.isCrowded(a.x + 0.5, a.z + 0.5, 2.2)) continue;
      const b = pick(peers);
      const pts = net.findWaterPath(a.x, a.z, b.x, b.z);
      if (!pts || pts.length < 2) continue;
      const smallVessels = ['sailboat', 'yacht', 'fishing'] as const;
      let kind = pick<BoatKind>([...smallVessels, 'ferry', 'cargo', 'superyacht']);
      const ghost = this.pickGhost();
      if (ghost) kind = ghost.kind;
      if (kind === 'cargo') {
        const offshore = net.findWaterPath(a.x, a.z, b.x, b.z, cruiseClearance(kind));
        if (offshore && offshore.length >= 2) return this.instantiateBoat(kind, buildPolyPath(offshore), null);
        kind = pick(smallVessels);
      }
      if ((kind === 'superyacht' || kind === 'ferry') && !wideRoute(net, pts)) kind = pick(smallVessels);
      return this.instantiateBoat(kind, buildPolyPath(pts), null, ghost?.kind === kind ? ghost : undefined);
    }
    return null;
  }

  /** An imported vessel for this trip, in the modern city. One whose model has yet to arrive is fetched for next time. */
  private pickTripo(kind: BoatKind, berth: Berth | null): TripoVessel | undefined {
    if (Math.random() >= TRIPO_SHARE[kind] || (kind === 'cargo' && berth?.buildingType === BuildingType.WATERFRONT_PORT)) return undefined;
    return this.readyTripo(TRIPO_VESSELS.filter(vessel => vessel.kind === kind && (vessel.sails === 'berths' || (vessel.sails === 'passing' && !berth))));
  }

  /** At most one at a time. */
  private pickGhost(): TripoVessel | undefined {
    if (!this.night || Math.random() >= GHOST_SHARE || this.boats.some(boat => boat.tripo?.sails === 'night')) return undefined;
    return this.readyTripo(TRIPO_VESSELS.filter(vessel => vessel.sails === 'night'));
  }

  private readyTripo(choices: readonly TripoVessel[]): TripoVessel | undefined {
    const here = choices.filter(vessel => hasExtraModel(vessel.id));
    if (!here.length || getActiveCulture().id !== DEFAULT_CULTURE_ID) return undefined;
    const vessel = pick(here);
    if (hasTripoVessel(vessel.id)) return vessel;
    if (typeof document !== 'undefined' && import.meta.env?.BASE_URL !== undefined) {
      void loadTripoVessel(vessel.id).catch(error => console.warn(`Vessel model unavailable: ${vessel.id}`, error));
    }
    return undefined;
  }

  private instantiateBoat(kind: BoatKind, path: PolyPath, targetBerth: Berth | null, tripo = this.pickTripo(kind, targetBerth)): Boat {
    const pack = !tripo && !isExclusiveCultureBoatMode() && hasPackBoatForRole(kind) && Math.random() < PACK_SHARE;
    if (kind === 'cargo' && !tripo && !pack) this.ensureCargoShip();
    const harborSize = kind === 'cargo' && (!!tripo || targetBerth?.buildingType === BuildingType.TRANS_HARBOR);
    let spec = harborSize ? HARBOR_CARGO_SPEC : VESSEL_SPECS[kind];
    if (tripo) spec = { ...spec, length: tripo.length, beam: tripo.beam };
    const variants = VESSEL_MODELS.filter(model => model.kind === kind);
    const variant = tripo ? tripo.id : pack ? PACK_BOAT : kind === 'superyacht' ? variants[0].id : variants.length ? pick([...variants, undefined])?.id : undefined;
    const { group, wake } = createBoatMesh(kind, this.nightMaterial, variant, spec);
    const hull = group.userData.hull as { length: number; beam: number } | undefined;
    if (hull) spec = { ...spec, ...hull };
    this.scene.add(group);
    const yaw = Math.atan2(-(path.zs[1] - path.zs[0]), path.xs[1] - path.xs[0]);
    const boat: Boat = {
      id: this.nextId++,
      kind,
      spec,
      mesh: group,
      wake,
      phase: 'cruising',
      path,
      s: 0,
      seg: 0,
      v: spec.speed * 0.75,
      x: path.xs[0],
      z: path.zs[0],
      yaw,
      targetBerth,
      dockTimer: 0,
      bobSeed: Math.random() * Math.PI * 2,
      age: 0,
      leaving: -1,
      ox: 0,
      oz: 0,
      ovx: 0,
      ovz: 0,
      shock: 0,
      halt: 0,
      ramp: 0,
      hurry: false,
      tripo,
      harborSize,
    };
    const imported = !!tripo || pack;
    this.applyTransform(boat, 0);
    if (!imported && variant && group.name !== variant && typeof document !== 'undefined' && import.meta.env?.BASE_URL !== undefined) {
      void loadVesselModel(variant).then(() => {
        if (!this.boats.includes(boat)) return;
        this.replaceBoatModel(boat, variant);
      }, () => { /* The procedural hull remains in service. */ });
    }
    if (kind === 'sailboat' && !variant && group.name !== SAILBOAT_MODEL && typeof document !== 'undefined' && import.meta.env?.BASE_URL !== undefined) {
      void loadSailboat().then(() => {
        if (this.boats.includes(boat)) this.replaceBoatModel(boat);
      }, () => { /* The procedural hull remains in service. */ });
    }
    if (!imported && kind === 'ferry' && group.name !== PASSENGER_FERRY_MODEL && typeof document !== 'undefined' && import.meta.env?.BASE_URL !== undefined) {
      void loadPassengerFerry().then(() => {
        if (this.boats.includes(boat)) this.replaceBoatModel(boat);
      }, () => { /* The procedural ferry remains in service. */ });
    }
    return boat;
  }

  private replaceBoatModel(boat: Boat, variant?: string): void {
    const { group, wake } = createBoatMesh(boat.kind, this.nightMaterial, variant, boat.spec, boat.mesh.userData.hullColor);
    group.position.copy(boat.mesh.position);
    group.rotation.copy(boat.mesh.rotation);
    group.scale.copy(boat.mesh.scale);
    this.removeBoatMesh(boat);
    boat.mesh = group;
    boat.wake = wake;
    this.scene.add(group);
  }

  private ensureCargoShip(): void {
    if (this.cargoStatus !== 'idle' || typeof document === 'undefined') return;
    this.cargoStatus = 'loading';
    void loadCargoShip().then(() => {
      this.cargoStatus = 'ready';
      // Upgrade only current vessels, preserving navigation and docking state.
      for (const boat of this.boats) {
        // Only the stand-ins: imported ships and the era's own are already as they should be.
        if (boat.kind !== 'cargo' || boat.tripo || (boat.mesh.name.startsWith('dlc-boat') && boat.mesh.name !== 'dlc-boat-fallback')) continue;
        this.replaceBoatModel(boat);
      }
    }).catch(error => {
      this.cargoStatus = 'failed';
      console.warn('Cargo ship model unavailable; using the procedural vessel.', error);
    });
  }

  private isCrowded(x: number, z: number, radius: number): boolean {
    const r2 = radius * radius;
    for (const b of this.boats) {
      if ((b.x - x) ** 2 + (b.z - z) ** 2 < r2) return true;
    }
    return false;
  }

  /** Soft hull-to-hull separation so oncoming or close-passing AI vessels never sail through each other. */
  private separateBoats(net: WaterNetwork, dt: number): void {
    if (this.boats.length < 2) return;
    const maxStep = Math.max(0.04, dt * 1.4);
    for (let i = 0; i < this.boats.length; i++) {
      const a = this.boats[i];
      if (a.leaving >= 0) continue;
      for (let j = i + 1; j < this.boats.length; j++) {
        const b = this.boats[j];
        if (b.leaving >= 0 || (a.phase === 'docked' && b.phase === 'docked')) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const maxReach = (a.spec.length + b.spec.length) * 0.52;
        const distSq = dx * dx + dz * dz;
        if (distSq >= maxReach * maxReach) continue;
        // Project center-to-center vector into each hull's oriented frame.
        const ac = Math.cos(a.yaw), as = Math.sin(a.yaw);
        const bc = Math.cos(b.yaw), bs = Math.sin(b.yaw);
        const aAlong = Math.abs(dx * ac - dz * as);
        const aAcross = Math.abs(dx * as + dz * ac);
        const bAlong = Math.abs(dx * bc - dz * bs);
        const bAcross = Math.abs(dx * bs + dz * bc);
        const padL = (a.spec.length + b.spec.length) * 0.45;
        const padB = (a.spec.beam + b.spec.beam) * 0.5 + 0.08;
        if (aAlong > padL || aAcross > padB || bAlong > padL || bAcross > padB) continue;
        const pen = Math.min(padB - aAcross, padB - bAcross, padL - aAlong, padL - bAlong);
        if (pen <= 0) continue;
        // Push apart laterally; when nearly head-on, peel each vessel to its own starboard.
        let nx = 0, nz = 0;
        const dist = Math.hypot(dx, dz);
        if (dist > 1e-4 && aAcross > 0.04) {
          nx = dx / dist; nz = dz / dist;
        } else {
          const [hx, hz] = this.travelDirection(a);
          // Starboard of a is (-hz, hx); push a to its starboard and b to the opposite (b's starboard when oncoming).
          nx = hz; nz = -hx;
        }
        const push = Math.min(pen * 0.65, maxStep);
        const moveA = a.phase === 'docked' ? 0 : b.phase === 'docked' ? push : push * 0.5;
        const moveB = b.phase === 'docked' ? 0 : a.phase === 'docked' ? push : push * 0.5;
        if (moveA > 0) {
          const tx = a.x - nx * moveA, tz = a.z - nz * moveA;
          if (net.isNavigable(Math.floor(tx), Math.floor(tz))) {
            a.ox -= nx * moveA; a.oz -= nz * moveA;
            a.x = tx; a.z = tz;
            this.applyTransform(a, 0);
          }
        }
        if (moveB > 0) {
          const tx = b.x + nx * moveB, tz = b.z + nz * moveB;
          if (net.isNavigable(Math.floor(tx), Math.floor(tz))) {
            b.ox += nx * moveB; b.oz += nz * moveB;
            b.x = tx; b.z = tz;
            this.applyTransform(b, 0);
          }
        }
      }
    }
  }

  /** Travel follows the route even while the hull is still turning or backing out. */
  private travelDirection(boat: Boat): [number, number] {
    const k = Math.min(boat.seg, boat.path.xs.length - 2);
    const dx = boat.path.xs[k + 1] - boat.path.xs[k];
    const dz = boat.path.zs[k + 1] - boat.path.zs[k];
    const length = Math.hypot(dx, dz);
    return length > 1e-6 ? [dx / length, dz / length] : [Math.cos(boat.yaw), -Math.sin(boat.yaw)];
  }

  /** Speed cap from vessels ahead, with stable right of way at channel crossings. */
  private forwardClearSpeed(boat: Boat): number {
    if (boat.phase === 'docked') return 0;
    const [hx, hz] = this.travelDirection(boat);
    const look = boat.spec.length * 2.4 + 0.9;
    let limit = boat.spec.speed;
    for (const other of this.boats) {
      if (other === boat || other.leaving >= 0) continue;
      if (boat.phase === 'docking' && other.phase === 'docked' && other.targetBerth !== boat.targetBerth) continue;
      let oncoming = false;
      if (other.phase !== 'docked') {
        const [ox, oz] = this.travelDirection(other);
        const alignment = ox * hx + oz * hz;
        oncoming = alignment < -0.5;
        // Crossing traffic yields to the older vessel; following traffic always brakes for its leader.
        if (!oncoming && alignment < 0.85 && boat.id < other.id) continue;
      }
      const dx = other.x - boat.x, dz = other.z - boat.z;
      const ahead = dx * hx + dz * hz;
      if (ahead <= 0 || ahead > look) continue;
      const lateral = Math.abs(-dx * hz + dz * hx);
      const minBeam = (boat.spec.beam + other.spec.beam) * 0.5 + 0.18;
      if (lateral > minBeam) continue;
      if (oncoming) {
        // Steer to starboard (right-hand passing) and yield at close quarters if beams still conflict.
        const need = (minBeam - lateral) * 0.6;
        if (need > 0) {
          const rx = -hz, rz = hx;
          const nudge = Math.min(0.25, need * 0.8);
          boat.ovx += rx * nudge * 0.15;
          boat.ovz += rz * nudge * 0.15;
        }
        if (boat.id < other.id || lateral > minBeam * 0.65) continue;
      }
      const free = Math.max(0, ahead - (boat.spec.length + other.spec.length) * 0.55 - 0.15);
      limit = Math.min(limit, Math.sqrt(2 * BRAKE * free));
    }
    return limit;
  }

  private beginDeparture(boat: Boat, net: WaterNetwork): void {
    const minClearance = boat.targetBerth?.straightSlip ? cruiseClearance(boat.kind, boat.targetBerth) : 1;
    const startCellX = Math.max(0, Math.min(net.size - 1, Math.floor(boat.x)));
    const startCellZ = Math.max(0, Math.min(net.size - 1, Math.floor(boat.z)));
    const startNav = net.isNavigable(startCellX, startCellZ)
      ? [startCellX, startCellZ] as const
      : boat.targetBerth
        ? [boat.targetBerth.approachCellX, boat.targetBerth.approachCellZ] as const
        : null;

    if (boat.targetBerth) {
      this.occupiedBerths.delete(boat.targetBerth.id);
      boat.targetBerth = null;
    }

    if (startNav) {
      const comp = net.component[startNav[0] * net.size + startNav[1]];
      // Sometimes hop to another compatible port in the city!
      const otherBerths = net.berths.filter(
        b => !this.occupiedBerths.has(b.id)
          && (!boat.tripo || boat.tripo.sails === 'berths')
          && b.allowedKinds.includes(boat.kind)
          && (boat.kind !== 'cargo' || (b.buildingType === BuildingType.TRANS_HARBOR) === boat.harborSize)
          && net.component[b.approachCellX * net.size + b.approachCellZ] === comp
          && Math.hypot(b.approachCellX - startNav[0], b.approachCellZ - startNav[1]) >= 5,
      );
      // A ferry with the player or their car aboard always makes for the next terminal.
      const calls = this.isBound(boat) && boat.kind === 'ferry' ? 1 : 0.35;
      if (otherBerths.length > 0 && Math.random() < calls) {
        const nextBerth = pick(otherBerths);
        const pts = findRoute(net, boat.kind, startNav, [nextBerth.approachCellX, nextBerth.approachCellZ], cruiseClearance(boat.kind, nextBerth));
        if (pts && pts.length >= 2) {
          this.occupiedBerths.add(nextBerth.id);
          boat.targetBerth = nextBerth;
          boat.phase = 'cruising';
          boat.path = buildPolyPath([[boat.x, boat.z], ...pts, [nextBerth.approachX, nextBerth.approachZ]]);
          boat.s = 0;
          boat.seg = 0;
          return;
        }
      }

      if (this.isBound(boat) && this.returnToTerminal(boat, net, startNav)) return;

      const exits = net.edgeGates.filter(g => g.comp === comp && Math.hypot(g.x - startNav[0], g.z - startNav[1]) >= 4);
      const fallback = exits.length > 0 ? exits : net.openWaypoints.filter(w => w.comp === comp);
      for (let attempt = 0; attempt < 5 && fallback.length; attempt++) {
        const [goal] = fallback.splice(Math.floor(Math.random() * fallback.length), 1);
        const pts = findRoute(net, boat.kind, startNav, [goal.x, goal.z], minClearance);
        if (!pts || pts.length < 2) continue;
        boat.phase = 'departing';
        boat.path = buildPolyPath([[boat.x, boat.z], ...pts]);
        boat.s = 0;
        boat.seg = 0;
        return;
      }
    }

    boat.leaving = 0;
  }

  /** With no other terminal to call at, a ferry with the player or their car makes a round trip, holding its berth for the way back. */
  private returnToTerminal(boat: Boat, net: WaterNetwork, from: readonly [number, number]): boolean {
    if (boat.kind !== 'ferry' || boat.tripo) return false;
    const comp = net.component[from[0] * net.size + from[1]];
    const berth = net.berths.find(b => b.allowedKinds.includes('ferry') && !this.occupiedBerths.has(b.id)
      && net.component[b.approachCellX * net.size + b.approachCellZ] === comp);
    if (!berth) return false;
    const spots = net.openWaypoints.filter(w => w.comp === comp && Math.hypot(w.x - from[0], w.z - from[1]) >= 6);
    for (let attempt = 0; attempt < 4 && spots.length; attempt++) {
      const [turn] = spots.splice(Math.floor(Math.random() * spots.length), 1);
      const out = findRoute(net, boat.kind, from, [turn.x, turn.z]);
      const back = findRoute(net, boat.kind, [turn.x, turn.z], [berth.approachCellX, berth.approachCellZ]);
      if (!out || !back || out.length < 2 || back.length < 2) continue;
      this.occupiedBerths.add(berth.id);
      boat.targetBerth = berth;
      boat.phase = 'cruising';
      boat.path = buildPolyPath([[boat.x, boat.z], ...out, ...back.slice(1), [berth.approachX, berth.approachZ]]);
      boat.s = 0;
      boat.seg = 0;
      return true;
    }
    return false;
  }

  /** Sends a boat to open water elsewhere inside the map; false if there is nowhere to go. */
  private cruiseOn(boat: Boat, net: WaterNetwork): boolean {
    const cx = Math.max(0, Math.min(net.size - 1, Math.floor(boat.x)));
    const cz = Math.max(0, Math.min(net.size - 1, Math.floor(boat.z)));
    if (!net.isNavigable(cx, cz)) return false;
    const comp = net.component[cx * net.size + cz];
    const spots = net.openWaypoints.filter(w => w.comp === comp && Math.hypot(w.x - cx, w.z - cz) >= 6);
    for (let attempt = 0; attempt < 4 && spots.length; attempt++) {
      const goal = pick(spots);
      const pts = findRoute(net, boat.kind, [cx, cz], [goal.x, goal.z]);
      if (!pts || pts.length < 2) continue;
      boat.phase = 'cruising';
      boat.path = buildPolyPath([[boat.x, boat.z], ...pts.slice(1)]);
      boat.s = 0;
      boat.seg = 0;
      return true;
    }
    return false;
  }

  private stepBoat(boat: Boat, net: WaterNetwork, dt: number): boolean {
    boat.age += dt;
    boat.halt = Math.max(0, boat.halt - dt);
    boat.shock *= Math.exp(-dt * 0.7);

    if (boat.leaving >= 0) {
      boat.cargoVisit?.cancel();
      boat.cargoVisit = undefined;
      boat.leaving += dt;
      if (boat.leaving >= FADE_SECONDS) return false;
      this.applyTransform(boat, dt);
      return true;
    }

    if (boat.phase === 'docked') {
      boat.v = 0;
      if (boat.kind === 'cargo' && boat.targetBerth?.buildingType === BuildingType.WATERFRONT_PORT) {
        const freight = this.freightPort?.(boat.targetBerth.buildingId);
        boat.cargoVisit ??= freight?.startVisit(boat.mesh);
        if (!boat.cargoVisit && freight?.waitingForRoadCargo(boat.mesh)) {
          this.applyTransform(boat, dt);
          return true;
        }
      }
      if (boat.cargoVisit && !boat.cargoVisit.step(dt)) {
        this.applyTransform(boat, dt);
        return true;
      }
      if (this.hasDeckWalker(boat)) boat.dockTimer = Math.max(boat.dockTimer - dt, 8);
      else boat.dockTimer -= dt;
      if (isBoardableFerry(boat) && !this.workRamp(boat, dt)) {
        this.applyTransform(boat, dt);
        return true;
      }
      if (boat.dockTimer <= 0) {
        const berth = boat.targetBerth;
        if (berth) {
          boat.phase = 'undocking';
          boat.path = buildPolyPath([[boat.x, boat.z], [berth.approachX, berth.approachZ]]);
          boat.hurry = false;
          if (boat.kind === 'ferry') {
            // Double-ended: it sails straight off with its stern for a bow.
            boat.yaw += boat.yaw > 0 ? -Math.PI : Math.PI;
            this.ferryCars?.turnAbout(boat.id);
          }
          boat.s = 0;
          boat.seg = 0;
        } else {
          this.beginDeparture(boat, net);
        }
      }
      this.applyTransform(boat, dt);
      return true;
    }

    // A ridden boat never heads off the map: it wanders the water (and calls at ports) instead.
    if (this.isBound(boat) && boat.phase === 'departing' && this.time >= this.cruiseRetry) {
      // A ferry boarded on its way out to sea turns back to call at a terminal.
      if (boat.kind === 'ferry') this.beginDeparture(boat, net);
      if (boat.phase === 'departing' && !this.cruiseOn(boat, net)) this.cruiseRetry = this.time + 2;
    }

    if (boat.phase === 'docking' && boat.targetBerth?.straightSlip && boat.s === 0) {
      const turn = angleDelta(boat.yaw, boat.targetBerth.dockYaw);
      if (Math.abs(turn) > .06) {
        boat.v = 0;
        boat.yaw += Math.sign(turn) * Math.min(Math.abs(turn), dt * (boat.kind === 'cargo' ? .8 : 2.4));
        this.applyTransform(boat, dt);
        return true;
      }
    }

    const path = boat.path;
    const rem = Math.max(0, path.length - boat.s);

    let desiredSpeed = boat.spec.speed;
    if (boat.phase === 'docking') {
      desiredSpeed = Math.min(boat.spec.speed * 0.55, Math.sqrt(2 * BRAKE * rem) + 0.08);
    } else if (boat.phase === 'undocking') {
      desiredSpeed = boat.spec.speed * 0.5;
    } else if (boat.phase === 'cruising' && boat.targetBerth) {
      desiredSpeed = Math.min(boat.spec.speed, Math.sqrt(2 * BRAKE * rem) + boat.spec.speed * 0.45);
    }
    desiredSpeed = Math.min(desiredSpeed, this.forwardClearSpeed(boat));
    // After a collision the crew stops engines before getting under way again.
    if (boat.halt > 0) desiredSpeed = 0;

    boat.v = desiredSpeed > boat.v
      ? Math.min(desiredSpeed, boat.v + ACCEL * dt)
      : Math.max(desiredSpeed, boat.v - BRAKE * dt);

    boat.s = Math.min(path.length, boat.s + boat.v * dt);
    this.advanceAlongPath(boat, dt);
    this.drift(boat, net, dt);

    if (boat.s >= path.length - 1e-3) {
      if (boat.phase === 'cruising' && boat.targetBerth) {
        const b = boat.targetBerth;
        boat.phase = 'docking';
        boat.path = buildPolyPath([[boat.x, boat.z], [b.x, b.z]]);
        if (b.straightSlip) boat.v = 0;
        boat.s = 0;
        boat.seg = 0;
      } else if (boat.phase === 'docking' && boat.targetBerth) {
        boat.phase = 'docked';
        boat.x = boat.targetBerth.x;
        boat.z = boat.targetBerth.z;
        boat.yaw = boat.targetBerth.dockYaw;
        boat.v = 0;
        boat.cargoVisit = undefined;
        boat.dockTimer = boat.kind === 'superyacht' || boat.targetBerth.boardSide
          ? 40 + Math.random() * 12 : boat.targetBerth.stay ? boat.targetBerth.stay * (1 + Math.random() * .5) : isBoardableFerry(boat) ? FERRY_CALL + Math.random() * 6 : 7 + Math.random() * 7;
      } else if (boat.phase === 'undocking' || this.isBound(boat)) {
        // A ridden boat sets off again rather than sailing off the map.
        this.beginDeparture(boat, net);
      } else {
        boat.leaving = 0;
      }
    }

    this.applyTransform(boat, dt);
    return true;
  }

  /** Lowers a moored ferry's ramp, and raises it once everyone is aboard; true once it may sail. */
  private workRamp(boat: Boat, dt: number): boolean {
    if (boat.dockTimer > 0) {
      boat.ramp = Math.min(1, boat.ramp + dt / FERRY_RAMP_SECONDS);
      if (this.ferryCars?.busy(boat.id)) boat.dockTimer = Math.max(boat.dockTimer, boat.hurry ? 1.5 : FERRY_LAST_CALL);
      return true;
    }
    if (boat.ramp >= 1) this.ferryCars?.castOff(boat.id, boat);
    boat.ramp = Math.max(0, boat.ramp - dt / FERRY_RAMP_SECONDS);
    return boat.ramp <= 0;
  }

  /**
   * Knocked off course: the shove drifts on and dies away in the water, then the
   * helm steers back to the route. The offset never carries a hull onto land.
   */
  private drift(boat: Boat, net: WaterNetwork, dt: number): void {
    if (!boat.ox && !boat.oz && !boat.ovx && !boat.ovz) return;
    const nx = boat.ox + boat.ovx * dt, nz = boat.oz + boat.ovz * dt;
    if (net.isNavigable(Math.floor(boat.x + nx - boat.ox), Math.floor(boat.z + nz - boat.oz))) {
      boat.ox = nx;
      boat.oz = nz;
    } else {
      boat.ovx = boat.ovz = 0;
    }
    const damp = Math.exp(-dt * 1.2);
    boat.ovx *= damp;
    boat.ovz *= damp;
    if (boat.halt <= 0) {
      const back = Math.exp(-dt * 0.5);
      boat.ox *= back;
      boat.oz *= back;
    }
    if (Math.abs(boat.ox) + Math.abs(boat.oz) + Math.abs(boat.ovx) + Math.abs(boat.ovz) < 1e-3) boat.ox = boat.oz = boat.ovx = boat.ovz = 0;
    // advanceAlongPath put the boat on its route; the offset sits on top of that.
    boat.x += boat.ox;
    boat.z += boat.oz;
  }

  private advanceAlongPath(boat: Boat, dt: number): void {
    const { xs, zs, ss } = boat.path;
    while (boat.seg < ss.length - 2 && ss[boat.seg + 1] <= boat.s) boat.seg++;
    const k = boat.seg;
    const len = ss[k + 1] - ss[k];
    const t = len > 0 ? Math.min(1, Math.max(0, (boat.s - ss[k]) / len)) : 0;
    boat.x = xs[k] + (xs[k + 1] - xs[k]) * t;
    boat.z = zs[k] + (zs[k + 1] - zs[k]) * t;

    let desiredYaw = Math.atan2(-(zs[k + 1] - zs[k]), xs[k + 1] - xs[k]);
    if (boat.phase === 'undocking' && boat.targetBerth?.straightSlip) {
      // Back out along the slip centerline before turning into the fairway; a ferry leaves other end first.
      desiredYaw = boat.targetBerth.dockYaw + (boat.kind === 'ferry' ? Math.PI : 0);
    } else if (boat.phase === 'docking' && boat.targetBerth && boat.path.length > 0) {
      const progress = Math.min(1, boat.s / boat.path.length);
      if (progress > 0.35) {
        const blend = (progress - 0.35) / 0.65;
        desiredYaw = desiredYaw + angleDelta(desiredYaw, boat.targetBerth.dockYaw) * blend;
      }
    }
    const turnRate = boat.phase === 'docking' ? 5.5 : 3.6;
    boat.yaw = dt > 0 ? boat.yaw + angleDelta(boat.yaw, desiredYaw) * (1 - Math.exp(-dt * turnRate)) : desiredYaw;
  }

  private applyTransform(boat: Boat, _dt: number): void {
    const { spec } = boat;
    const phase = this.time * spec.bobFreq + boat.bobSeed;
    const ocean = this.ocean?.isVisible() ? this.ocean : null;
    const cx = boat.x * CELL_SIZE, cz = boat.z * CELL_SIZE;
    // A struck hull heels hard and rolls back and forth until the shock dies away.
    const lurch = boat.shock * (0.04 + 0.2 * Math.min(1, 0.4 / spec.length));
    const heave = Math.sin(phase) * spec.bobAmp - boat.shock * 0.01 * Math.abs(Math.sin(this.time * 5));
    const roll = Math.sin(phase * 0.83 + 1.1) * spec.rollAmp + Math.sin(this.time * 3.4 + boat.bobSeed) * lurch;
    const fx = Math.cos(boat.yaw), fz = -Math.sin(boat.yaw);
    const halfLen = spec.length * CELL_SIZE / 2;
    const bow = ocean?.heightAt(cx + fx * halfLen, cz + fz * halfLen);
    const stern = ocean?.heightAt(cx - fx * halfLen, cz - fz * halfLen);
    const pitch = (bow !== undefined && stern !== undefined ? Math.atan2(bow - stern, 2 * halfLen) : Math.cos(phase * 0.92) * spec.bobAmp * 0.8) + (boat.v / spec.speed) * 0.018;

    // Mooring lines keep the boarding surfaces level and aligned with the gangway.
    const levelAtBerth = (boat.kind === 'superyacht' || boat.kind === 'cargo' || isBoardableFerry(boat)) && boat.phase === 'docked';
    boat.mesh.position.set(cx, levelAtBerth ? WATER_Y : ocean ? ocean.heightAt(cx, cz) : WATER_Y + heave, cz);
    boat.mesh.rotation.order = 'YXZ';
    boat.mesh.rotation.y = boat.yaw;
    boat.mesh.rotation.x = levelAtBerth ? 0 : roll;
    boat.mesh.rotation.z = levelAtBerth ? 0 : pitch;

    if (isBoardableFerry(boat)) {
      const quay = boat.targetBerth && boat.ramp > 0 ? this.quayHeight(boat.targetBerth) : undefined;
      setFerryBowRamp(boat.mesh, boat.ramp, quay === undefined ? undefined : quay - WATER_Y / CELL_SIZE);
    }

    let scale = 1;
    if (boat.leaving >= 0) {
      scale = Math.max(0.01, 1 - boat.leaving / FADE_SECONDS);
    } else if (boat.age < FADE_SECONDS) {
      scale = 0.2 + 0.8 * (boat.age / FADE_SECONDS);
    }
    boat.mesh.scale.setScalar((boat.kind === 'cargo' ? 1 : scale) * CELL_SIZE);

    const speedRatio = Math.min(1, boat.v / spec.speed);
    const wakeMat = boat.wake.material as THREE.MeshBasicMaterial;
    wakeMat.opacity = speedRatio * 0.36;
    const afloat = boat.leaving < 0 && boat.age >= FADE_SECONDS;
    if (ocean && afloat) {
      ocean.stir({
        id: boat.id, x: cx, z: cz, yaw: boat.yaw, v: boat.v * CELL_SIZE,
        halfLength: halfLen, halfBeam: spec.beam * CELL_SIZE / 2,
      });
    }
    // The sea draws the wakes near the camera; further off this flat one stands in.
    boat.wake.visible = speedRatio > 0.06 && !ocean?.drawsWakeAt(cx, cz);
    boat.wake.scale.set(0.45 + speedRatio * 0.85, 1, 0.7 + speedRatio * 0.35);
  }

  private removeBoatMesh(boat: Boat): void {
    boat.cargoVisit?.cancel();
    boat.cargoVisit = undefined;
    this.scene.remove(boat.mesh);
    boat.mesh.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (child instanceof THREE.InstancedMesh) child.dispose();
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m !== this.nightMaterial) m.dispose();
      }
    });
  }
}

// ── Procedural 3D Maritime Vessel Meshes ──────────────────────

function createWakeMesh(length: number, beam: number): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  const sternX = -length * 0.46;
  const trailLen = length * 0.95;
  const halfSpread = beam * 1.15;
  const vertices = new Float32Array([
    sternX, 0.004, 0,
    sternX - trailLen, 0.004, -halfSpread,
    sternX - trailLen * 0.82, 0.004, 0,

    sternX, 0.004, 0,
    sternX - trailLen * 0.82, 0.004, 0,
    sternX - trailLen, 0.004, halfSpread,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({
    color: 0xeef8fc,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'wake';
  return mesh;
}

function addHull(group: THREE.Group, len: number, beam: number, height: number, hullColor: number, trimColor: number): void {
  const hullMat = new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.65, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.7, flatShading: true });

  // Main midship hull + tapered bow wedge along +x
  const midLen = len * 0.72;
  const mid = new THREE.Mesh(new THREE.BoxGeometry(midLen, height, beam), hullMat);
  mid.position.set(-len * 0.1, height * 0.5, 0);
  group.add(mid);

  const bowLen = len * 0.3;
  const bowGeo = new THREE.ConeGeometry(beam * 0.52, bowLen, 4);
  bowGeo.rotateZ(-Math.PI / 2);
  bowGeo.rotateX(Math.PI / 4);
  bowGeo.scale(1, height / (beam * 0.74), 0.96);
  const bow = new THREE.Mesh(bowGeo, hullMat.clone());
  bow.position.set(midLen * 0.5 - len * 0.1 + bowLen * 0.44, height * 0.52, 0);
  group.add(bow);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(midLen * 1.01, height * 0.24, beam * 1.02), trimMat);
  stripe.position.set(-len * 0.1, height * 0.16, 0);
  group.add(stripe);
}

/** In place of a model's id: one of the era's own boats, where the modern ones sail too. */
const PACK_BOAT = 'pack-boat';
const SAILBOAT_HULLS = [0xf8f9fa, 0x1e3a5f, 0x8d2b2b];

/**
 * A boat and its wake, whichever model it is drawn with. Like cars, boats cast no shadow:
 * they are always moving, and a moving caster redraws the whole shadow map every frame (see ShadowCache).
 */
export function createBoatMesh(...args: Parameters<typeof buildBoatMesh>): ReturnType<typeof buildBoatMesh> {
  const boat = buildBoatMesh(...args);
  boat.group.traverse(part => { part.castShadow = false; });
  return boat;
}

function buildBoatMesh(
  kind: BoatKind,
  nightMaterial?: THREE.MeshStandardMaterial,
  variant?: string,
  spec = VESSEL_SPECS[kind],
  sailboatHull = pick(SAILBOAT_HULLS),
): { group: THREE.Group; wake: THREE.Mesh } {
  if (isExclusiveCultureBoatMode() || variant === PACK_BOAT) {
    const dlcBoat = createDLCBoatMesh(kind, spec.length);
    const hull = dlcBoat?.userData.hull ?? spec;
    const wake = createWakeMesh(hull.length, hull.beam);
    if (dlcBoat) {
      dlcBoat.add(wake);
      return { group: dlcBoat, wake };
    }
    // Neutral wooden hull stand-in while the DLC vessel GLB streams in
    const group = new THREE.Group();
    group.name = 'dlc-boat-fallback';
    addHull(group, spec.length, spec.beam, Math.max(0.08, spec.beam * 0.36), 0x6b4c32, 0x4b3320);
    group.add(wake);
    return { group, wake };
  }
  const imported = variant && tripoVessel(variant) ? createTripoVessel(variant) : variant ? createVesselModel(variant, spec.length, spec.beam)
    : kind === 'cargo' ? createCargoShip(spec.length)
    : kind === 'ferry' ? createPassengerFerry(nightMaterial)
    : kind === 'sailboat' ? createSailboat(sailboatHull, nightMaterial) : null;
  const group = imported ?? new THREE.Group();
  const wake = createWakeMesh(spec.length, spec.beam);
  group.add(wake);
  // The stand-in's colour carries over when the model replaces it.
  if (kind === 'sailboat') group.userData.hullColor = sailboatHull;
  if (imported) return { group, wake };

  const winMat = nightMaterial ?? new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.3 });
  const whiteMat = () => new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.6, flatShading: true });

  if (kind === 'cargo') {
    // The procedural stand-in is laid out at its original 1.32-cell size, then scaled up.
    const ship = new THREE.Group();
    ship.scale.setScalar(spec.length / 1.32);
    group.add(ship);
    const cargoBeam = spec.beam / ship.scale.x;
    addHull(ship, 1.32, cargoBeam, 0.13, 0x2f3e46, 0x9b2226);
    // Aft bridge superstructure + funnel
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, cargoBeam * 0.82), whiteMat());
    bridge.position.set(-0.42, 0.22, 0);
    ship.add(bridge);
    const bridgeWin = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.04, cargoBeam * 0.84), winMat);
    bridgeWin.position.set(-0.42, 0.28, 0);
    ship.add(bridgeWin);
    const funnel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.034, 0.12, 8),
      new THREE.MeshStandardMaterial({ color: 0xd84315, roughness: 0.7 }),
    );
    funnel.position.set(-0.47, 0.36, 0);
    ship.add(funnel);
    addShipContainers(group, .132 * ship.scale.x, spec.length);
  } else if (kind === 'ferry') {
    // The same at both ends, like the model: open car deck, passenger deck, house and wheelhouse.
    const part = (l: number, h: number, w: number, y: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(l, h, w), material);
      mesh.position.y = y;
      group.add(mesh);
    };
    part(spec.length, 0.16, spec.beam * 0.94, 0.08, new THREE.MeshStandardMaterial({ color: 0x18365c, roughness: 0.6 }));
    part(2.9, 0.18, spec.beam * 0.86, 0.25, new THREE.MeshStandardMaterial({ color: 0x3b484b, roughness: 0.9 }));
    part(3, 0.08, spec.beam * 0.94, 0.38, whiteMat());
    part(2, 0.18, 0.54, 0.51, winMat);
    part(2.36, 0.014, 1.1, 0.607, whiteMat());
    part(0.32, 0.13, 0.74, 0.68, winMat);
    part(0.38, 0.014, 0.8, 0.75, whiteMat());
  } else if (kind === 'sailboat') {
    addHull(group, spec.length, spec.beam, 0.075, sailboatHull, 0x0288d1);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.011, 0.62, 6),
      new THREE.MeshStandardMaterial({ color: 0xcfd8dc, roughness: 0.5 }),
    );
    mast.position.set(0.03, 0.36, 0);
    group.add(mast);

    // Crisp triangular mainsail (-x) and headsail jib (+x)
    const sailGeo = new THREE.BufferGeometry();
    sailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0.025, 0.65, 0,
      0.025, 0.12, 0,
      -0.25, 0.13, 0.018,

      0.04, 0.58, 0,
      0.26, 0.11, -0.014,
      0.04, 0.12, 0,
    ]), 3));
    sailGeo.computeVertexNormals();
    const sails = new THREE.Mesh(
      sailGeo,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, side: THREE.DoubleSide }),
    );
    group.add(sails);
  } else if (kind === 'yacht' || kind === 'superyacht') {
    buildYacht(group, spec.length, spec.beam, winMat);
  } else {
    // Fishing trawler
    const trawlerColors = [0xb54434, 0x2b6cb0, 0x2f855a, 0xc07a28];
    addHull(group, spec.length, spec.beam, 0.09, pick(trawlerColors), 0xf4f1ea);
    const house = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, spec.beam * 0.76), whiteMat());
    house.position.set(0.05, 0.15, 0);
    group.add(house);
    const wheelWin = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.036, spec.beam * 0.78), winMat);
    wheelWin.position.set(0.05, 0.18, 0);
    group.add(wheelWin);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.01, 0.28, 6),
      new THREE.MeshStandardMaterial({ color: 0x5d4037, roughness: 0.8 }),
    );
    mast.position.set(-0.08, 0.22, 0);
    group.add(mast);
  }

  return { group, wake };
}
