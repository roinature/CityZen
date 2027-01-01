import { parcelAt, BUILDING_DEFS, BuildingType, isRoad, type CarService, type CityState, type Grid } from '@cityzen/shared';
import type { VehicleWeaponShot } from './VehicleWeapon.js';
import type { StreetBikes } from '../BikeRacks.js';
import type { HorseKeeper } from './HorseKeeper.js';
import type { HoofShape } from './GroundTrack.js';
import type { BoatManager } from '../BoatManager.js';
import type { AirTraffic, BoardablePlane } from '../AirTraffic.js';
import type { LandedPlaneStore } from './PlaneTraveller.js';
import { SIDEWALK, WALK_Y, isPaved, lotSlabY } from '../RoadSurface.js';
import type { BuildingEntrance, ObstacleMap, Obstacles } from './ObstacleMap.js';
import type * as THREE from 'three';
import { shopOpenAt, type GunShape, type PlayerWallet, type ShopKind } from './PlayerWallet.js';
import type { Traffic, Trains } from './RegionFleet.js';
import { RegionObstacles } from './RegionObstacles.js';
import { groundAt } from '../ground.js';

export type Surface = 'road' | 'ground' | 'lot' | 'water' | 'steep' | 'outside';
/** What a footstep lands on, for its sound. */
export type FootSurface = 'concrete' | 'grass' | 'wood' | 'mud';

const ROAD_Y = 0.02;
const GROUND_Y = 0.01;
const LOT_Y = 0.035;

/** What explore mode needs to know of one tile of the region: its cells, and what stands on them. */
export interface ExploreTile {
  /** The player's town standing on this tile; absent for open land. */
  town?: ExploreTown;
  grid: Grid;
  buildings?: CityState['buildings'];
  typeOf(id: string): BuildingType | undefined;
  /** Height of the raised slab the building with this id stands on, if it has one (RoadSurface.lotSlabY). */
  slabOf(id: string): number | undefined;
  /** Null for open land. */
  obstacles: ObstacleMap | null;
}

export interface ExploreTown {
  cityId: string;
  name: string;
}

/**
 * The tile at an offset from the town on screen, or null where the player
 * can't go: beyond the region, or land that isn't drawn.
 */
export type RegionLookup = (dx: number, dz: number) => ExploreTile | null;

const NO_DOORS: readonly BuildingEntrance[] = [];

/** How the people in the street take what the player does; places in cells, (dx, dz) a unit vector. */
export interface CrowdReactions {
  /** Whoever is nearest ahead waves back; null with nobody there. */
  greet(x: number, z: number, dx: number, dz: number): { readonly x: number; readonly z: number } | null;
  /** Whoever is nearest ahead loses their temper or runs; null with nobody there. */
  threaten(x: number, z: number, dx: number, dz: number): { readonly x: number; readonly z: number } | null;
  /** Everyone within `radius` runs; returns how many. */
  startle(x: number, z: number, radius: number): number;
}

/** The city as the explore modes see it: what each cell is, and how high the ground stands. */
export class ExploreWorld {
  state!: CityState;
  private typeById = new Map<string, BuildingType>();
  private slabById = new Map<string, number>();
  private indexed: CityState['buildings'] | null = null;
  private indexedCount = -1;
  obstacles!: Obstacles;
  /** The rest of the region; without it, everything past the town's edge is 'outside'. */
  region: RegionLookup | null = null;
  /** Countryside tree trunk obstacles for the tile at offset (dx, dz). */
  woods: ((dx: number, dz: number) => ObstacleMap | null) | null = null;
  private home: ExploreTile = { grid: [], typeOf: id => this.typeById.get(id), slabOf: id => this.slabById.get(id), obstacles: null };
  /** Told of every crash the player's car is in, with its strength 0..1 (for sound). */
  onCrash?: (strength: number) => void;
  /** Something of the player's hit the water: 0 a hand going in, 1 a car. */
  onSplash?: (strength: number) => void;
  /** A footfall of the explorer; strength 1 is a walking step. */
  /** A ridden animal's hoof came down at (x, z), in cells; `size` is the length of its print in metres. */
  onHoofprint?: (x: number, z: number, yaw: number, shape: HoofShape, size: number, strength: number) => void;
  onFootstep?: (surface: FootSurface, strength: number) => void;
  /** Optional local deformable ground, sampled only for the player's footing. */
  surfaceHeight?: (x: number, z: number, base: number) => number;
  surfaceGrip?: (x: number, z: number) => number;
  /** An authoritative shell impact in one town's local cells. */
  shellBlast?: (cityId: string, x: number, z: number, elevation: number, struckId?: string) => void;

  blastAt(x: number, y: number, z: number, insideX: number, insideZ: number): void {
    const dx = Math.floor(insideX / this.size), dz = Math.floor(insideZ / this.size);
    const tile = this.locate(insideX, insideZ)?.tile;
    const cityId = tile?.town?.cityId ?? (!dx && !dz ? this.state.id : undefined);
    const buildings = !dx && !dz ? this.state.buildings : tile?.buildings ?? [];
    const struckId = parcelAt(buildings, { x: insideX - dx * this.size, z: insideZ - dz * this.size })?.id ?? this.buildingIdAt(insideX, insideZ);
    if (cityId) this.shellBlast?.(cityId, x - dx * this.size, z - dz * this.size,
      Math.max(0, y - this.groundY(x, z)), struckId);
  }
  /** Charges the treasury of the town `cityId` for `amount` (0..1) of repairs or fuel; absent offline. */
  payService?: (service: CarService, buildingId: string, amount: number, cityId: string) => Promise<{ success: boolean; cost?: number; error?: string }>;
  /** The bikes standing in the town's streets, to ride; absent where there are none. */
  bikes?: StreetBikes;
  /** The horses about: in the pastures, and the one the player last got off. */
  horses?: HorseKeeper;
  /** Airport planes parked at gates that the player can board and fly. */
  airTraffic?: AirTraffic;
  /** Planes previously landed by the player, parked and re-boardable. */
  landedPlanes?: LandedPlaneStore;
  /** The explorer's own money and belongings; absent when nothing is kept for them. */
  wallet?: PlayerWallet;
  /** Hour of the day (0..24) by the sky's clock: shops keep their hours by it. */
  hour = 12;
  /** Shows what the shop behind this door sells. */
  openShop?: (door: BuildingEntrance) => void;
  /** Fires the explorer's gun once, from where its barrel ends (in the world), by someone standing at (x, z). */
  fireVehicle?: (shot: VehicleWeaponShot) => void;
  shoot?: (gun: GunShape, muzzle: THREE.Vector3, x: number, z: number) => boolean | void;
  /** Swings a melee attack (bare hands or baseball bat) from (x, z) along unit (dirX, dirZ). Returns true if anything was struck. */
  melee?: (kind: 'fists' | 'bat', x: number, z: number, dirX: number, dirZ: number, power: number) => boolean;
  /** Soft radial separation between the walking player and nearby crowd pedestrians. */
  separateCrowd?: (x: number, z: number, radius: number) => { dx: number; dz: number } | null;
  /** People in the street reacting to the player; absent where there are none. */
  crowd?: CrowdReactions;
  private shops: readonly BuildingEntrance[] = [];
  private shopsOf: ObstacleMap | null = null;

  constructor(
    readonly traffic: Traffic,
    readonly boats: BoatManager,
    readonly trains: Trains,
    private loadObstacles: () => ObstacleMap,
  ) {}

  /** Returns true when the layout changed since the last call. */
  sync(state: CityState): boolean {
    this.state = state;
    // The renderer caches this map and refreshes it when an imported asset finishes loading.
    const obstacles = this.loadObstacles();
    const changed = obstacles !== this.home.obstacles;
    this.home.grid = state.grid;
    this.home.town = { cityId: state.id, name: state.name };
    this.home.obstacles = obstacles;
    if (changed) this.obstacles = new RegionObstacles(obstacles, state.grid.length,
      (dx, dz) => this.region?.(dx, dz)?.obstacles ?? null, () => this.boats.dockedVesselObstacles?.() ?? null,
      (dx, dz) => this.woods?.(dx, dz) ?? null);
    if (state.buildings === this.indexed && state.buildings.length === this.indexedCount) return false;
    this.indexed = state.buildings;
    this.indexedCount = state.buildings.length;
    this.typeById.clear();
    this.slabById.clear();
    for (const b of state.buildings) {
      this.typeById.set(b.id, b.type);
      const slab = lotSlabY(b);
      if (slab !== undefined) this.slabById.set(b.id, slab);
    }
    return true;
  }

  /** Nearest parked airport plane or player-landed plane within `maxDist` cells. */
  nearestPlane(x: number, z: number, maxDist: number): BoardablePlane | null {
    const landed = this.landedPlanes?.nearest(x, z, maxDist) ?? null;
    const airport = this.airTraffic?.nearestBoardable(x, z, maxDist) ?? null;
    if (!landed) return airport;
    if (!airport) return landed;
    return Math.hypot(landed.x - x, landed.z - z) <= Math.hypot(airport.x - x, airport.z - z) ? landed : airport;
  }

  /** Whether a shop of this kind is open now. */
  shopOpen(kind: ShopKind): boolean {
    return shopOpenAt(kind, this.hour);
  }

  /** Every street door of the town on screen; the same list until the town is redrawn. */
  doors(): readonly BuildingEntrance[] {
    return this.home.obstacles?.entrances ?? NO_DOORS;
  }

  /** The shop doors of the town on screen; the same list until the town is redrawn. */
  shopDoors(): readonly BuildingEntrance[] {
    const obstacles = this.home.obstacles;
    if (obstacles !== this.shopsOf) {
      this.shopsOf = obstacles;
      this.shops = obstacles?.entrances.filter(door => door.shop) ?? [];
    }
    return this.shops;
  }

  get grid(): Grid {
    return this.state.grid;
  }

  get size(): number {
    return this.state.grid.length;
  }

  /** The tile a point falls on and the point's cell on it; null where the player can't go. */
  private locate(x: number, z: number): { tile: ExploreTile; cx: number; cz: number } | null {
    const size = this.size;
    const dx = Math.floor(x / size), dz = Math.floor(z / size);
    const tile = dx || dz ? this.region?.(dx, dz) ?? null : this.home;
    return tile && { tile, cx: Math.floor(x) - dx * size, cz: Math.floor(z) - dz * size };
  }

  typeAt(x: number, z: number): BuildingType | undefined {
    const at = this.locate(x, z);
    const cell = at?.tile.grid[at.cx]?.[at.cz];
    const id = cell?.buildingId ?? cell?.railId;
    return id ? at!.tile.typeOf(id) : undefined;
  }

  /** Id of the building standing on this point's cell, if any, in whichever town it is. */
  buildingIdAt(x: number, z: number): string | undefined {
    const at = this.locate(x, z);
    return at?.tile.grid[at.cx]?.[at.cz]?.buildingId ?? undefined;
  }

  /** The player's town at this point; null on open land and where the player can't go. */
  townAt(x: number, z: number): ExploreTown | null {
    return this.locate(x, z)?.tile.town ?? null;
  }

  typeOf(id: string): BuildingType | undefined {
    return this.typeById.get(id);
  }

  surfaceAt(x: number, z: number): Surface {
    const at = this.locate(x, z);
    const cell = at?.tile.grid[at.cx]?.[at.cz];
    if (!cell) return 'outside';
    const bid = cell.buildingId ?? cell.railId;
    const type = bid ? at!.tile.typeOf(bid) : undefined;
    if (type && (isRoad(type) || type === BuildingType.RAIL_CROSSING)) return 'road';
    if (cell.terrain === 'water') return 'water';
    if (cell.terrain === 'steep') return 'steep';
    return type ? 'lot' : 'ground';
  }

  /** Whether the ground at this point is under water, bridge or not. */
  isWater(x: number, z: number): boolean {
    const at = this.locate(x, z);
    return at?.tile.grid[at.cx]?.[at.cz]?.terrain === 'water';
  }

  /**
   * How far out into water a point lies, in cells, from the nearest dry cell: 0
   * on land, and no more than `reach`. A puddle, pond or narrow stream stays
   * near 0 all across; open water passes `reach` a couple of cells out.
   */
  shoreDistance(x: number, z: number, reach = 2): number {
    const cellAt = (px: number, pz: number) => {
      const at = this.locate(px, pz);
      return at?.tile.grid[at.cx]?.[at.cz];
    };
    if (cellAt(x, z)?.terrain !== 'water') return 0;
    const cx = Math.floor(x), cz = Math.floor(z), r = Math.ceil(reach);
    let best = reach;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const nx = cx + dx, nz = cz + dz;
        const cell = cellAt(nx + 0.5, nz + 0.5);
        if (!cell || cell.terrain === 'water') continue;
        // Distance from the point to that cell's square.
        const ex = Math.max(nx - x, 0, x - nx - 1), ez = Math.max(nz - z, 0, z - nz - 1);
        best = Math.min(best, Math.hypot(ex, ez));
      }
    }
    return best;
  }

  /** Top speed multiplier of the road here, 1 off-road. */
  roadSpeedAt(x: number, z: number): number {
    const type = this.typeAt(x, z);
    return type ? BUILDING_DEFS[type].speedMultiplier ?? 1 : 1;
  }

  /** Height of the raised slab of the lot at this point, if it has one. */
  private slabAt(x: number, z: number): number | undefined {
    const at = this.locate(x, z);
    const id = at?.tile.grid[at.cx]?.[at.cz]?.buildingId;
    return id ? at!.tile.slabOf(id) : undefined;
  }

  /** Whether this point is on the raised sidewalk along a paved street. */
  onSidewalk(x: number, z: number): boolean {
    const cx = Math.floor(x), cz = Math.floor(z);
    const fx = x - cx, fz = z - cz;
    const paved = (dx: number, dz: number) => isPaved(this.typeAt(cx + dx, cz + dz));
    return (fx > 1 - SIDEWALK && paved(1, 0)) || (fx < SIDEWALK && paved(-1, 0))
      || (fz > 1 - SIDEWALK && paved(0, 1)) || (fz < SIDEWALK && paved(0, -1))
      || (fx > 1 - SIDEWALK && fz > 1 - SIDEWALK && paved(1, 1))
      || (fx < SIDEWALK && fz > 1 - SIDEWALK && paved(-1, 1))
      || (fx > 1 - SIDEWALK && fz < SIDEWALK && paved(1, -1))
      || (fx < SIDEWALK && fz < SIDEWALK && paved(-1, -1));
  }

  /** Height of the walkable surface at a point, in cells: the surface on top of the town's ground. */
  groundY(x: number, z: number): number {
    const base = groundAt(x, z) + this.surfaceY(x, z);
    return this.surfaceAt(x, z) === 'ground' && !this.onSidewalk(x, z)
      ? this.surfaceHeight?.(x, z, base) ?? base : base;
  }

  /** Height of the surface above the ground: road, pavement, lot or grass. */
  private surfaceY(x: number, z: number): number {
    switch (this.surfaceAt(x, z)) {
      case 'road': return ROAD_Y;
      case 'water': return 0;
      case 'lot': return this.onSidewalk(x, z) ? WALK_Y : this.typeAt(x, z) === BuildingType.PARK ? 0.024 : this.slabAt(x, z) ?? LOT_Y;
      default: return this.onSidewalk(x, z) ? WALK_Y : GROUND_Y;
    }
  }
}
