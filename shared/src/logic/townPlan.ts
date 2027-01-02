import { DEFAULT_GRID_SIZE } from '../constants/grid.js';
import { BuildingType, ZoneDensity, isWaterConduit, isZone, type PlacedBuilding, type RoadOrientation } from '../types/building.js';
import { isBuildingAllowedInEra, type CityEra } from '../types/culture.js';
import type { Grid } from '../types/grid.js';
import type { EdgeConnection, EdgeDirection, WorldCityEntry } from '../types/world.js';
import { findAdjacentCity, getOppositeDirection } from './edgeConnections.js';
import { getEffectiveSize, getWaterfrontBasin, getWaterfrontFacing, setGridBuilding, waterfrontBasinIsClear } from './placement.js';
import { getStarterEntranceX } from './starterLayout.js';
import { AQUEDUCT_TRUNK_RADIUS, WATER_CANAL_RADIUS, hasWaterSourceInFootprint, isPowerConductorBuilding, isSewageFacilityBuilding, isWaterFacilityBuilding } from './utilities.js';

/**
 * Seeded town plans on the city grid. The vocabulary (town characters, downtown
 * core, curving residential streets, cul-de-sacs, districts) follows hxtnv/citygen
 * (MIT, see THIRD_PARTY_NOTICES.md); the planner itself works in whole cells so
 * the result is ordinary roads and zones. Same settings and terrain, same town.
 */

export const TOWN_CHARACTERS = ['city', 'crossroads', 'hill', 'river', 'village'] as const;
export type TownCharacter = (typeof TOWN_CHARACTERS)[number];

export interface TownSettings {
  seed: number;
  character: TownCharacter;
  /** Direction of the main street. */
  mainStreet: RoadOrientation;
  /** Share of the plot the town covers. */
  extent: number;
  /** Cells between neighbouring streets. */
  block: number;
  /** How much the downtown grid is uneven and broken up. */
  irregular: number;
  /** How much residential streets bend. */
  curvy: number;
  /** Share of residential streets that end in a cul-de-sac. */
  culdesacs: number;
  /** Share of the area round downtown that gets streets. */
  density: number;
  /** Size of the downtown grid. */
  core: number;
  crossStreet: boolean;
  /** Map edges a road leaves through. */
  exits: EdgeDirection[];
  /** How far out downtown towers reach. */
  downtown: number;
  /** Share of suburban land near streets that gets a lot. */
  lots: number;
  parks: number;
  parking: number;
  /** Include power, water, police, fire, health and a school. */
  services: boolean;
  /** Share of lots that start with a building already on them. */
  built: number;
}

type CharacterKnobs = Pick<TownSettings, 'irregular' | 'curvy' | 'culdesacs' | 'density' | 'core' | 'crossStreet' | 'downtown'>;

export const TOWN_CHARACTER_KNOBS: Record<TownCharacter, CharacterKnobs> = {
  city: { irregular: 0.2, curvy: 0.1, culdesacs: 0.05, density: 0.85, core: 0.65, crossStreet: true, downtown: 0.42 },
  crossroads: { irregular: 0.15, curvy: 0.1, culdesacs: 0.15, density: 0.65, core: 0.4, crossStreet: true, downtown: 0.3 },
  hill: { irregular: 0.45, curvy: 0.65, culdesacs: 0.45, density: 0.65, core: 0.2, crossStreet: false, downtown: 0.2 },
  river: { irregular: 0.3, curvy: 0.25, culdesacs: 0.2, density: 0.6, core: 0.4, crossStreet: false, downtown: 0.3 },
  village: { irregular: 0.4, curvy: 0.35, culdesacs: 0.35, density: 0.45, core: 0.15, crossStreet: false, downtown: 0.16 },
};

export const DEFAULT_TOWN: TownSettings = {
  seed: 1,
  character: 'city',
  mainStreet: 'EW',
  extent: 0.85,
  block: 5,
  ...TOWN_CHARACTER_KNOBS.city,
  exits: ['south'],
  lots: 1,
  parks: 0.1,
  parking: 0.15,
  services: true,
  built: 0.15,
};

const EDGES: readonly EdgeDirection[] = ['north', 'east', 'south', 'west'];

/** Neighbours' facing road and rail crossings, expressed on this town's edges. */
export function getTownNeighborConnections(cityId: string, cities: readonly WorldCityEntry[]): EdgeConnection[] {
  const city = cities.find(c => c.cityId === cityId);
  if (!city) return [];
  const entries = [...cities];
  return EDGES.flatMap(direction => {
    const neighbor = findAdjacentCity(city.position, direction, entries);
    if (!neighbor) return [];
    const facing = neighbor.edgeConnections?.find(e => e.direction === getOppositeDirection(direction));
    const rails = facing?.rails ?? [];
    return [{
      direction,
      positions: [...(facing?.positions ?? [])],
      ...(rails.length ? { rails: [...rails] } : {}),
      ...(facing?.roadTypes ? { roadTypes: [...facing.roadTypes] } : {}),
      ...(facing?.railTypes ? { railTypes: [...facing.railTypes] } : {}),
    }];
  });
}

/** Clean up settings from an untrusted source. */
export function normalizeTownSettings(input: unknown): TownSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const number = (key: keyof TownSettings, min: number, max: number) => {
    const value = raw[key];
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.min(max, Math.max(min, value)) : DEFAULT_TOWN[key] as number;
  };
  const flag = (key: keyof TownSettings) => typeof raw[key] === 'boolean' ? raw[key] as boolean : DEFAULT_TOWN[key] as boolean;
  return {
    seed: Math.floor(number('seed', 0, 999_999)),
    character: TOWN_CHARACTERS.find(name => name === raw.character) ?? DEFAULT_TOWN.character,
    mainStreet: raw.mainStreet === 'NS' ? 'NS' : 'EW',
    extent: number('extent', 0.3, 1),
    block: Math.round(number('block', 3, 8)),
    irregular: number('irregular', 0, 1),
    curvy: number('curvy', 0, 1),
    culdesacs: number('culdesacs', 0, 1),
    density: number('density', 0, 1),
    core: number('core', 0, 1),
    crossStreet: flag('crossStreet'),
    exits: Array.isArray(raw.exits) ? EDGES.filter(edge => (raw.exits as unknown[]).includes(edge)) : [...DEFAULT_TOWN.exits],
    downtown: number('downtown', 0, 1),
    lots: number('lots', 0, 1),
    parks: number('parks', 0, 0.5),
    parking: number('parking', 0, 1),
    services: flag('services'),
    built: number('built', 0, 1),
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
/** How far from a street lots are zoned: as deep as street water and sewage mains reach. */
const LOT_DEPTH = 3;
const NONE = 0, STREET = 1, MAIN_STREET = 2, AVENUE = 3, DIRT = 4, HIGHWAY = 5;
const TRACK = 1, ELECTRIFIED = 2;
/** Roads several cells wide, by how many cells they take across. */
const WIDE_ROADS: Partial<Record<BuildingType, { kind: number; width: number }>> = {
  [BuildingType.ROAD_AVENUE]: { kind: AVENUE, width: 2 },
  [BuildingType.ROAD_HIGHWAY]: { kind: HIGHWAY, width: 3 },
};

type Plan = Array<Pick<PlacedBuilding, 'type' | 'position' | 'orientation' | 'density' | 'developmentLevel'>>;

type UtilityAnchor = { type: BuildingType; x: number; z: number };

class TownPlanner {
  private n = DEFAULT_GRID_SIZE;
  private rand: () => number;
  private road: Uint8Array;
  private protectedRoad: Uint8Array;
  private rail: Uint8Array;
  private used: Uint8Array;
  private plan: Plan = [];
  private cx = 0;
  private cz = 0;
  private ru = 0;
  private rv = 0;
  private coreU: number[] = [];
  private coreV: number[] = [];

  constructor(private grid: Grid, private s: TownSettings, private neighbors: readonly EdgeConnection[], private era: CityEra) {
    this.n = grid.length;
    this.rand = mulberry32(s.seed * 7919 + TOWN_CHARACTERS.indexOf(s.character) * 101);
    this.road = new Uint8Array(this.n * this.n);
    this.protectedRoad = new Uint8Array(this.n * this.n);
    this.rail = new Uint8Array(this.n * this.n);
    this.used = new Uint8Array(this.n * this.n);
  }

  run(): Plan {
    const { s } = this;
    this.ru = Math.max(8, s.extent * (this.n / 2 - 2));
    this.rv = Math.max(8, this.ru * (s.character === 'village' ? 0.6 : s.character === 'river' ? 0.7 : 1));
    this.findCentre();
    this.layMainStreets();
    this.layCore();
    this.growStreets();
    this.pruneStranded();
    for (const edge of s.exits) {
      if (!this.neighbors.some(n => n.direction === edge)) this.layExit(edge);
    }
    // Route to the surviving street network before lots can occupy the corridors.
    for (const neighbor of this.neighbors) this.layNeighborRoads(neighbor);
    this.layNeighborRails();
    // Big service plots are claimed first; the streets that fill the town go round them.
    const utilityAnchors = s.services ? this.placeServices() : [];
    this.fillStreets();
    this.pruneUselessStreets();
    this.emitStreets();
    this.emitRails();
    if (s.services) {
      this.layUtilities(utilityAnchors);
      this.placeWaterfront();
    }
    this.zoneLots();
    return this.plan.filter(item => this.allowed(item.type));
  }

  /** Whether the town's era has this building, and any use for it. */
  private allowed(type: BuildingType): boolean {
    const { requiresPower, requiresWater, requiresSewage } = this.era.eraRules ?? {};
    if (requiresPower === false && isPowerConductorBuilding(type)) return false;
    if (requiresWater === false && (isWaterConduit(type) || isWaterFacilityBuilding(type))) return false;
    if (requiresSewage === false && (type === BuildingType.UTILITY_SEWAGE_PIPE || isSewageFacilityBuilding(type))) return false;
    return isBuildingAllowedInEra(type, this.era);
  }

  // ── Grid helpers ──────────────────────────────────────────

  private inside(x: number, z: number): boolean {
    return x >= 0 && z >= 0 && x < this.n && z < this.n;
  }

  private open(x: number, z: number): boolean {
    return this.inside(x, z) && !this.grid[x][z].terrain;
  }

  private roadAt(x: number, z: number): number {
    return this.inside(x, z) ? this.road[x * this.n + z] : NONE;
  }

  private setRoad(x: number, z: number, kind: number, keep = false): void {
    this.road[x * this.n + z] = kind;
    if (keep || kind === AVENUE || kind === HIGHWAY) this.protectedRoad[x * this.n + z] = 1;
  }

  /** Minimum buildable cells kept between parallel streets. */
  private minParallelGap(): number {
    return Math.max(3, Math.min(this.s.block - 1, 4));
  }

  /** Street-to-street period for a clean block of `s.block` interior cells. */
  private blockStride(): number {
    return Math.max(4, this.s.block + 1);
  }

  /** Distance from the town centre, 1 at the edge of town. */
  private reach(x: number, z: number): number {
    const along = this.s.mainStreet === 'EW' ? x - this.cx : z - this.cz;
    const across = this.s.mainStreet === 'EW' ? z - this.cz : x - this.cx;
    return Math.hypot(along / this.ru, across / this.rv);
  }

  /** Main-street coordinates (u along, v across, from the centre) to cells. */
  private cell(u: number, v: number): [number, number] {
    return this.s.mainStreet === 'EW' ? [this.cx + u, this.cz + v] : [this.cx + v, this.cz + u];
  }

  private noise(x: number, z: number, salt: number): number {
    let h = Math.imul(x + 31, 374761393) ^ Math.imul(z + 57, 668265263) ^ Math.imul(this.s.seed + salt * 97, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /** Put the centre where the most open land is, near the middle of the plot. */
  private findCentre(): void {
    const mid = this.n / 2;
    let best = -Infinity;
    for (let x = Math.floor(this.n * 0.25); x <= this.n * 0.75; x += 2) {
      for (let z = Math.floor(this.n * 0.25); z <= this.n * 0.75; z += 2) {
        if (!this.open(x, z) || !this.open(x + 1, z + 1) || !this.open(x, z + 1) || !this.open(x + 1, z)) continue;
        let score = -Math.hypot(x - mid, z - mid) * 4;
        for (let dx = -14; dx <= 14; dx += 2) {
          for (let dz = -14; dz <= 14; dz += 2) if (this.open(x + dx, z + dz)) score += 2;
        }
        if (score > best) {
          best = score;
          this.cx = x;
          this.cz = z;
        }
      }
    }
    if (best === -Infinity) this.cx = this.cz = mid;
  }

  // ── Streets ───────────────────────────────────────────────

  private layMainStreets(): void {
    const { s } = this;
    if (s.character === 'city' || s.character === 'crossroads') {
      this.layAvenue(true);
      if (s.crossStreet) this.layAvenue(false);
      return;
    }
    // Small towns grow along a clean primary spine (only shifting in long deliberate legs).
    this.meander(0, 0);
    if (s.character === 'river') {
      // A parallel boulevard on the far bank, joined by straight bridges at regular intervals.
      const bank = Math.max(5, Math.min(7, s.block + 2));
      this.meander(0, bank);
      const bridgeStride = Math.max(6, this.blockStride() * 2);
      for (let u = 0; u <= this.ru * 0.85; u += bridgeStride) {
        for (const at of u ? [u, -u] : [u]) this.bridge(at, bank);
      }
    }
    if (s.crossStreet) {
      for (const v of [-1, 1]) {
        for (let k = v; Math.abs(k) < this.rv * 0.85; k += v) {
          const [x, z] = this.cell(0, k);
          if (!this.open(x, z)) break;
          if (!this.roadAt(x, z)) this.setRoad(x, z, MAIN_STREET);
        }
      }
    }
  }

  private layAvenue(along: boolean): void {
    const half = Math.floor(along ? this.ru * 0.95 : this.rv * 0.95);
    for (const step of [1, -1]) {
      for (let k = step > 0 ? 0 : -1; Math.abs(k) <= half; k += step) {
        const pair = along ? [this.cell(k, 0), this.cell(k, 1)] : [this.cell(0, k), this.cell(1, k)];
        if (!pair.every(([x, z]) => this.open(x, z))) break;
        if (pair.some(([x, z]) => this.roadAt(x, z))) continue;
        const [x, z] = pair[0];
        const orientation: RoadOrientation = along === (this.s.mainStreet === 'EW') ? 'EW' : 'NS';
        for (const [px, pz] of pair) this.setRoad(px, pz, AVENUE, true);
        this.plan.push({ type: BuildingType.ROAD_AVENUE, position: { x, z }, orientation });
      }
    }
  }

  /**
   * Primary spine for non-avenue towns: long straight runs with at most gentle, deliberate
   * shifts (never 1-cell staircase zig-zags).
   */
  private meander(u0: number, v0: number): void {
    const minRun = Math.max(9, this.blockStride() + 4);
    const bendChance = this.s.curvy > 0.25 ? (this.s.curvy - 0.25) * 0.14 : 0;
    const shift = 3;
    const maxOffset = this.s.character === 'hill' ? 3 : 3;
    const maxRun = this.ru * 0.92;
    for (const step of [1, -1]) {
      let v = v0;
      let straight = 0;
      for (let u = u0; Math.abs(u - u0) <= maxRun; u += step) {
        const [x, z] = this.cell(u, v);
        if (!this.open(x, z)) break;
        this.setRoad(x, z, MAIN_STREET);
        straight++;
        if (straight >= minRun && Math.abs(u - u0) + minRun <= maxRun && this.rand() < bendChance) {
          const dv = this.rand() < 0.5 ? 1 : -1;
          if (Math.abs(v + dv * shift - v0) <= maxOffset) {
            const leg = Array.from({ length: shift }, (_, i) => this.cell(u, v + dv * (i + 1)));
            if (leg.every(c => this.open(...c) && !this.roadAt(...c))) {
              for (const [lx, lz] of leg) this.setRoad(lx, lz, MAIN_STREET);
              v += dv * shift;
              straight = 0;
            }
          }
        }
      }
    }
  }

  /** Join the two banks straight across, if nothing is in the way. */
  private bridge(u: number, bank: number): void {
    const path: Array<[number, number]> = [];
    let from = false;
    for (let v = -3; v <= bank + 3; v++) {
      const at = this.cell(u, v);
      if (this.roadAt(...at)) {
        if (path.length > 2) break;
        path.length = 0;
        from = true;
      } else if (from) {
        if (!this.clear(at[0], at[1], this.dirAcross(1), 1, path)) return;
        path.push(at);
      }
    }
    if (path.length > 2 && path.length < bank + 2) for (const [x, z] of path) this.setRoad(x, z, STREET);
  }

  /** Water or slopes can cut a street off; keep only what connects to the centre. */
  private pruneStranded(): void {
    let start: [number, number] | null = null;
    let nearest = Infinity;
    for (let x = 0; x < this.n; x++) {
      for (let z = 0; z < this.n; z++) {
        const distance = Math.hypot(x - this.cx, z - this.cz);
        if (this.roadAt(x, z) && distance < nearest) {
          nearest = distance;
          start = [x, z];
        }
      }
    }
    if (!start) return;
    const reached = new Uint8Array(this.n * this.n);
    const stack = [start];
    reached[start[0] * this.n + start[1]] = 1;
    while (stack.length) {
      const [x, z] = stack.pop()!;
      for (const [dx, dz] of DIRS) {
        if (!this.roadAt(x + dx, z + dz) || reached[(x + dx) * this.n + z + dz]) continue;
        reached[(x + dx) * this.n + z + dz] = 1;
        stack.push([x + dx, z + dz]);
      }
    }
    for (let i = 0; i < reached.length; i++) if (!reached[i]) this.road[i] = NONE;
    this.plan = this.plan.filter(({ position }) => reached[position.x * this.n + position.z]);
  }

  /** Build clean axis coordinates stepping outward from the main/cross street. */
  private axisLines(halfSpan: number, hasDoubleSpine: boolean, stride: number, allowJitter: boolean): number[] {
    const lines: number[] = hasDoubleSpine ? [0, 1] : [0];
    const jitter = () => allowJitter && this.rand() < this.s.irregular * 0.35
      ? (this.rand() < 0.5 ? 1 : -1) : 0;
    for (const side of [1, -1]) {
      let p = side > 0 && hasDoubleSpine ? 1 : 0;
      for (;;) {
        const step = Math.max(4, Math.min(7, stride + jitter()));
        p += side * step;
        if (Math.abs(p) > halfSpan) break;
        lines.push(p);
      }
    }
    return lines.sort((a, b) => a - b);
  }

  /**
   * Lay a straight street segment along `u` (when `along` is true) or `v`, from `start` to `end`
   * (exclusive of endpoints that already have a road), respecting parallel clearance and map margin.
   * Returns true if any cells were laid.
   */
  private laySegment(fixed: number, start: number, end: number, along: boolean, gap: number, requireConnect = true): boolean {
    if (start === end) return false;
    const step = end > start ? 1 : -1;
    const dir = along ? (step > 0 ? this.dirAlong() : (this.dirAlong() + 2) & 3) : this.dirAcross(step);
    const cells: Array<[number, number]> = [];
    let touchesStart = false;
    let touchesEnd = false;
    for (let k = start; k !== end + step; k += step) {
      const [x, z] = along ? this.cell(k, fixed) : this.cell(fixed, k);
      if (this.roadAt(x, z)) {
        if (k === start) touchesStart = true;
        else { touchesEnd = true; break; }
        continue;
      }
      if (x < 2 || z < 2 || x >= this.n - 2 || z >= this.n - 2) break;
      if (!this.clear(x, z, dir, gap, cells, true)) break;
      cells.push([x, z]);
    }
    if (cells.length < 2) return false;
    if (requireConnect && !touchesStart && !touchesEnd) return false;
    // Check that at least one end attaches to the road network.
    if (!touchesStart && !touchesEnd) {
      const first = cells[0], last = cells[cells.length - 1];
      const attached = [first, last].some(([x, z]) => DIRS.some(([dx, dz]) => this.roadAt(x + dx, z + dz) !== NONE));
      if (!attached) return false;
    }
    for (const [x, z] of cells) this.setRoad(x, z, STREET);
    return true;
  }

  private layCore(): void {
    const { s } = this;
    const cu = Math.round(s.core * this.ru * 0.82);
    const cv = Math.round(s.core * this.rv * 0.72);
    const stride = this.blockStride();
    if (cu < stride - 1 || cv < 4) return;

    const hasAvenue = s.character === 'city' || s.character === 'crossroads';
    const uLines = this.axisLines(cu, hasAvenue && s.crossStreet, stride, s.irregular > 0.25);
    const vLines = this.axisLines(cv, hasAvenue, stride, false);
    this.coreU = uLines;
    this.coreV = vLines;
    const gap = this.minParallelGap();

    const maxPosV = vLines[vLines.length - 1];
    const minNegV = vLines[0];

    // Lay full-length core columns from the main street out to the core perimeter row,
    // so downtown streets always terminate cleanly on a cross street instead of dangling.
    for (const u of uLines) {
      if (hasAvenue && s.crossStreet && (u === 0 || u === 1)) continue;
      for (const side of [1, -1]) {
        const targetV = side > 0 ? maxPosV : minNegV;
        if (Math.abs(targetV) < 3) continue;
        // Find the main street anchor in this column.
        let v0 = 0;
        for (let k = 0; Math.abs(k) <= Math.abs(targetV); k += side) {
          if (this.roadAt(...this.cell(u, k))) v0 = k;
        }
        if (!this.roadAt(...this.cell(u, v0))) continue;
        this.laySegment(u, v0, targetV, false, gap, true);
      }
    }

    // Connect core columns with clean cross streets; `irregular` occasionally merges two
    // adjacent interior blocks into a double-wide plaza block instead of breaking streets.
    for (const v of vLines) {
      if (v === 0 || (hasAvenue && v === 1)) continue;
      const isPerimeter = v === maxPosV || v === minNegV;
      for (let i = 0; i + 1 < uLines.length; i++) {
        const from = uLines[i], to = uLines[i + 1];
        if (to - from < 3) continue;
        // Only merge interior blocks when the block depth stays within buildable range.
        if (!isPerimeter && to - from <= 6 && this.rand() < s.irregular * 0.18) continue;
        if (!this.roadAt(...this.cell(from, v)) || !this.roadAt(...this.cell(to, v))) continue;
        this.laySegment(v, from, to, true, gap, true);
      }
    }
  }

  private dirAlong(): number {
    return this.s.mainStreet === 'EW' ? 0 : 1;
  }

  private dirAcross(side: number): number {
    const base = this.s.mainStreet === 'EW' ? 1 : 0;
    return side > 0 ? base : base + 2;
  }

  /**
   * Whether a street heading `dir` may take this cell: open land with no other
   * street beside it (adjacent road cells always connect) within `gap` cells.
   */
  private clear(x: number, z: number, dir: number, gap: number, own: Array<[number, number]>, between = false): boolean {
    if (!this.open(x, z) || this.roadAt(x, z)) return false;
    const [lx, lz] = DIRS[(dir + 1) & 3];
    for (let k = 1; k <= gap; k++) {
      for (const side of [1, -1]) {
        const px = x + lx * k * side, pz = z + lz * k * side;
        if (this.roadAt(px, pz)) return false;
        // A path may run beside its own last corner, but not double back.
        const index = own.findIndex(([ox, oz]) => ox === px && oz === pz);
        if (index >= 0 && index < own.length - 2) return false;
      }
    }
    return between || this.reach(x, z) <= 1.02;
  }

  /**
   * Calculated outer-town street network: structured collector avenues and clean rectangular
   * or brick-bond staggered neighborhood blocks, with purposeful straight cul-de-sacs where
   * requested — zero random walks or 1-cell S-bends.
   */
  private growStreets(): void {
    const { s } = this;
    if (s.density <= 0.02) return;

    const hasAvenue = s.character === 'city' || s.character === 'crossroads';
    const stride = this.blockStride();
    const gap = this.minParallelGap();
    const limit = Math.min(1.0, 0.35 + s.density * 0.65);
    const maxU = Math.floor(this.ru * limit);
    const maxV = Math.floor(this.rv * limit);

    // Start from the exact core/main axis lines, then extend them cleanly to the town boundary.
    const uSet = new Set<number>(this.coreU.length ? this.coreU : (hasAvenue && s.crossStreet ? [0, 1] : [0]));
    const vSet = new Set<number>(this.coreV.length ? this.coreV : (hasAvenue ? [0, 1] : [0]));
    if (s.character === 'river') {
      vSet.add(Math.max(5, Math.min(7, s.block + 2)));
    }

    const extendAxis = (existing: Set<number>, maxSpan: number): number[] => {
      const sorted = [...existing].sort((a, b) => a - b);
      // Fill outward from the outermost existing lines on each side with clean `stride` spacing.
      let pos = sorted[sorted.length - 1] ?? 0;
      while (pos + stride <= maxSpan) {
        pos += stride;
        existing.add(pos);
      }
      let neg = sorted[0] ?? 0;
      while (neg - stride >= -maxSpan) {
        neg -= stride;
        existing.add(neg);
      }
      // Also fill any overly wide internal gap (> stride + 2) cleanly.
      const all = [...existing].sort((a, b) => a - b);
      for (let i = 0; i + 1 < all.length; i++) {
        const span = all[i + 1] - all[i];
        if (span > stride + 2) {
          const steps = Math.round(span / stride);
          for (let k = 1; k < steps; k++) existing.add(all[i] + Math.round((span * k) / steps));
        }
      }
      return [...existing].sort((a, b) => a - b);
    };

    const uLines = extendAxis(uSet, maxU);
    const vLines = extendAxis(vSet, maxV);
    const staggered = s.character === 'hill' || s.character === 'village' || s.curvy >= 0.4;

    // 1. Lay primary collectors along `v` bands (parallel to main street) within the town ellipse.
    for (let vi = 0; vi < vLines.length; vi++) {
      const v = vLines[vi];
      if (v === 0 || (hasAvenue && v === 1)) continue;
      // Compute the horizontal span inside the town boundary at this `v`.
      const ratio = v / this.rv;
      if (Math.abs(ratio) >= limit) continue;
      const halfU = Math.floor(this.ru * Math.sqrt(Math.max(0, limit * limit - ratio * ratio)));
      const bandUs = uLines.filter(u => Math.abs(u) <= halfU);
      if (bandUs.length < 2) continue;

      const leftU = bandUs[0];
      const rightU = bandUs[bandUs.length - 1];
      // Connect this collector back to the spine via a clean cross-connector first so it attaches.
      const anchorU = bandUs.reduce((best, u) => Math.abs(u) < Math.abs(best) ? u : best, bandUs[0]);
      const towardSpine = v > 0 ? vLines[vi - 1] : vLines[vi + 1];
      if (towardSpine !== undefined) {
        this.laySegment(anchorU, towardSpine, v, false, gap, true);
      }
      // Lay the collector cleanly across the band from leftU to rightU, segment by segment.
      const centerIdx = bandUs.indexOf(anchorU);
      for (let i = centerIdx; i + 1 < bandUs.length; i++) {
        this.laySegment(v, bandUs[i], bandUs[i + 1], true, gap, true);
      }
      for (let i = centerIdx; i > 0; i--) {
        this.laySegment(v, bandUs[i], bandUs[i - 1], true, gap, true);
      }
      // Ensure left and right ends close cleanly to the neighbouring inner band.
      if (towardSpine !== undefined && !staggered) {
        if (leftU !== anchorU) this.laySegment(leftU, towardSpine, v, false, gap, true);
        if (rightU !== anchorU) this.laySegment(rightU, towardSpine, v, false, gap, true);
      }
    }

    // 2. Lay cross streets between consecutive `v` bands, forming closed blocks or clean cul-de-sacs.
    for (let vi = 0; vi + 1 < vLines.length; vi++) {
      const v0 = vLines[vi], v1 = vLines[vi + 1];
      if (v1 - v0 < 3) continue;
      const midV = (v0 + v1) / 2;
      const ratio = midV / this.rv;
      if (Math.abs(ratio) >= limit) continue;
      const halfU = Math.floor(this.ru * Math.sqrt(Math.max(0, limit * limit - ratio * ratio)));

      // In terraced/organic towns (`hill`, `village`, high `curvy`), stagger cross-streets
      // by half a block in alternating bands for clean brick-bond T-junctions without zig-zags.
      const offset = staggered && (vi & 1) === 1 ? Math.floor(stride / 2) : 0;
      const crossUs = uLines
        .map(u => u + offset)
        .filter(u => Math.abs(u) <= halfU);

      for (let ui = 0; ui < crossUs.length; ui++) {
        const u = crossUs[ui];
        if (hasAvenue && s.crossStreet && (u === 0 || u === 1)) continue;
        const [x0, z0] = this.cell(u, v0);
        const [x1, z1] = this.cell(u, v1);
        const r0 = this.roadAt(x0, z0) !== NONE;
        const r1 = this.roadAt(x1, z1) !== NONE;
        if (!r0 && !r1) continue;

        const d = this.reach(...this.cell(u, Math.round(midV)));
        const isEdge = ui === 0 || ui === crossUs.length - 1;
        // Occasionally merge two residential blocks along `u` when `irregular` is set,
        // while keeping the block narrow enough along `v` (<= 6) to remain 100% buildable.
        if (!isEdge && v1 - v0 <= 7 && d > s.core * 0.7 && this.noise(u, v0, 17) < s.irregular * 0.28) continue;

        // Clean, purposeful straight cul-de-sac in outer residential bands when `culdesacs` is set.
        const wantCuldesac = !isEdge && d > Math.max(0.35, s.core * 0.75) && v1 - v0 >= 5
          && this.noise(u, v0, 29) < s.culdesacs * 0.5;
        if (wantCuldesac) {
          const from = r0 ? v0 : v1;
          const dirSign = from === v0 ? 1 : -1;
          const stopAt = (from === v0 ? v1 : v0) - dirSign * 2;
          if (Math.abs(stopAt - from) >= 3) {
            this.laySegment(u, from, stopAt, false, gap, true);
          }
          continue;
        }

        const startV = r0 ? v0 : v1;
        const endV = r0 ? v1 : v0;
        this.laySegment(u, startV, endV, false, gap, true);
      }
    }
  }

  /** Steps over buildable land from each cell to the nearest street; -1 where there is no way. */
  private streetDistance(passable: (x: number, z: number) => boolean): Int16Array {
    const distance = new Int16Array(this.n * this.n).fill(-1);
    const queue: number[] = [];
    this.road.forEach((kind, i) => {
      if (!kind) return;
      distance[i] = 0;
      queue.push(i);
    });
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      const x = Math.floor(i / this.n), z = i % this.n;
      for (const [dx, dz] of DIRS) {
        const next = (x + dx) * this.n + z + dz;
        if (!this.inside(x + dx, z + dz) || distance[next] >= 0 || !passable(x + dx, z + dz)) continue;
        distance[next] = distance[i] + 1;
        queue.push(next);
      }
    }
    return distance;
  }

  /**
   * Run straight side streets into any pocket of land still too far from a street to build on
   * (beyond `LOT_DEPTH`), preferring through-streets that join cleanly at both ends.
   */
  private fillStreets(): void {
    const { s } = this;
    const depth = LOT_DEPTH;
    const gap = this.minParallelGap();
    const limit = Math.min(1, 0.45 + s.density);
    const maxLength = s.block * 4 + 6;
    const unserved = new Uint8Array(this.n * this.n);

    /** Straight street from a road cell, cut off where it stops opening up unserved land. */
    const survey = (x: number, z: number, dir: number): { cells: Array<[number, number]>; served: number[]; score: number } | null => {
      const [dx, dz] = DIRS[dir];
      const [lx, lz] = DIRS[(dir + 1) & 3];
      const cells: Array<[number, number]> = [];
      const served: number[] = [];
      let useful = 0;
      let joins = false;
      for (let step = 1; step <= maxLength; step++) {
        const px = x + dx * step, pz = z + dz * step;
        if (this.roadAt(px, pz)) { joins = step > 2; break; }
        if (px < 2 || pz < 2 || px >= this.n - 2 || pz >= this.n - 2) break;
        if (!this.free(px, pz) || !this.clear(px, pz, dir, gap, [])) break;
        cells.push([px, pz]);
        const before = served.length;
        if (unserved[px * this.n + pz]) served.push(px * this.n + pz);
        for (const side of [1, -1]) {
          for (let k = 1; k <= depth; k++) {
            const sx = px + lx * k * side, sz = pz + lz * k * side;
            if (!this.free(sx, sz)) break;
            if (unserved[sx * this.n + sz]) served.push(sx * this.n + sz);
          }
        }
        if (served.length > before) useful = step;
      }
      // Prefer through-streets; only leave a dead end if it genuinely opens up unserved lots.
      if (!joins) cells.length = useful;
      else if (cells.length >= 6 && this.noise(x, z, 41 + dir) < s.culdesacs * 0.45) cells.length -= 2;
      if (cells.length < 3 || served.length < 4 || served.length < cells.length * 0.9) return null;
      const continues = this.roadAt(x - dx, z - dz) !== NONE;
      return {
        cells,
        served,
        score: served.length / (cells.length + 2) * (joins ? 1.5 : 1) * (continues ? 1.35 : 1) + this.noise(x, z, 43 + dir) * 0.08,
      };
    };

    for (let round = 0; round < 12; round++) {
      const distance = this.streetDistance((x, z) => this.free(x, z));
      for (let i = 0; i < unserved.length; i++) {
        unserved[i] = distance[i] > depth && this.reach(Math.floor(i / this.n), i % this.n) <= limit ? 1 : 0;
      }
      const candidates: Array<{ x: number; z: number; dir: number; score: number }> = [];
      for (let x = 0; x < this.n; x++) {
        for (let z = 0; z < this.n; z++) {
          if (!this.roadAt(x, z)) continue;
          for (let dir = 0; dir < 4; dir++) {
            const street = survey(x, z, dir);
            if (street) candidates.push({ x, z, dir, score: street.score });
          }
        }
      }
      if (!candidates.length) return;
      candidates.sort((a, b) => b.score - a.score);
      for (const { x, z, dir, score } of candidates) {
        // Streets laid earlier this round may have taken its land; leave those for the next.
        const street = survey(x, z, dir);
        if (!street || street.score < score * 0.8) continue;
        for (const [px, pz] of street.cells) this.setRoad(px, pz, STREET);
        for (const i of street.served) unserved[i] = 0;
      }
    }
  }

  /**
   * Trim short dead-end stubs (<= 2 cells off a junction) and trailing dead-end cells whose
   * adjacent buildable land is already served by another street, so no street leads to nothing.
   */
  private pruneUselessStreets(): void {
    const degree = (x: number, z: number): number => {
      let deg = 0;
      for (const [dx, dz] of DIRS) if (this.roadAt(x + dx, z + dz)) deg++;
      return deg;
    };

    const isProtected = (x: number, z: number): boolean =>
      this.protectedRoad[x * this.n + z] !== 0
      || x === 0 || z === 0 || x === this.n - 1 || z === this.n - 1;

    const pruneShortStubs = () => {
      let changed = true;
      while (changed) {
        changed = false;
        for (let x = 1; x < this.n - 1; x++) {
          for (let z = 1; z < this.n - 1; z++) {
            if (!this.roadAt(x, z) || isProtected(x, z) || degree(x, z) !== 1) continue;
            // Walk along the stub to see how far the nearest junction (degree >= 3) is.
            const chain: Array<[number, number]> = [[x, z]];
            let cx = x, cz = z;
            let prevX = -1, prevZ = -1;
            let hitJunction = false;
            while (chain.length <= 2) {
              const next = DIRS.map(([dx, dz]) => [cx + dx, cz + dz] as [number, number])
                .find(([nx, nz]) => (nx !== prevX || nz !== prevZ) && this.roadAt(nx, nz) !== NONE);
              if (!next) break;
              if (degree(next[0], next[1]) >= 3) { hitJunction = true; break; }
              if (isProtected(next[0], next[1])) break;
              prevX = cx; prevZ = cz;
              cx = next[0]; cz = next[1];
              chain.push([cx, cz]);
            }
            if (hitJunction && chain.length <= 2) {
              for (const [rx, rz] of chain) this.road[rx * this.n + rz] = NONE;
              changed = true;
            }
          }
        }
      }
    };

    // 1. Remove short 1-2 cell dead-end stubs branching off an intersection.
    pruneShortStubs();

    // 2. Trim dead-end tips that don't bring any buildable cell into LOT_DEPTH reach.
    const hasOtherStreetWithin = (sx: number, sz: number, ignoreX: number, ignoreZ: number): boolean => {
      for (let dx = -LOT_DEPTH; dx <= LOT_DEPTH; dx++) {
        const rem = LOT_DEPTH - Math.abs(dx);
        for (let dz = -rem; dz <= rem; dz++) {
          const nx = sx + dx, nz = sz + dz;
          if ((nx === ignoreX && nz === ignoreZ) || !this.roadAt(nx, nz)) continue;
          return true;
        }
      }
      return false;
    };

    for (let pass = 0; pass < 8; pass++) {
      let trimmed = false;
      for (let x = 1; x < this.n - 1; x++) {
        for (let z = 1; z < this.n - 1; z++) {
          if (!this.roadAt(x, z) || isProtected(x, z) || degree(x, z) !== 1) continue;
          let needed = false;
          for (let dx = -LOT_DEPTH; dx <= LOT_DEPTH && !needed; dx++) {
            const rem = LOT_DEPTH - Math.abs(dx);
            for (let dz = -rem; dz <= rem; dz++) {
              const bx = x + dx, bz = z + dz;
              if (!this.free(bx, bz) || this.reach(bx, bz) > 1.02) continue;
              if (!hasOtherStreetWithin(bx, bz, x, z)) { needed = true; break; }
            }
          }
          if (!needed) {
            this.road[x * this.n + z] = NONE;
            trimmed = true;
          }
        }
      }
      if (!trimmed) break;
    }

    // 3. Clean up any 1-2 cell stubs left after trimming redundant tips.
    pruneShortStubs();
  }

  /** Straightest route from the map edge to the streets, aligned to an existing arterial when nearby. */
  private layExit(edge: EdgeDirection): void {
    const last = this.n - 1;
    const vertical = edge === 'north' || edge === 'south';
    const preferred = edge === 'south' ? getStarterEntranceX(this.n) : vertical ? this.cx : this.cz;
    const at = (k: number): [number, number] => edge === 'north' ? [k, 0] : edge === 'south' ? [k, last] : edge === 'west' ? [0, k] : [last, k];
    const inward = edge === 'north' ? 1 : edge === 'south' ? 3 : edge === 'west' ? 0 : 2;
    const [dx, dz] = DIRS[inward];

    // If an existing street or avenue already runs toward this edge near `preferred`, extend it straight out.
    const candidates: number[] = [];
    for (let delta = 0; delta <= 6; delta++) {
      for (const k of delta === 0 ? [preferred] : [preferred - delta, preferred + delta]) {
        if (k <= 2 || k >= last - 2 || !this.open(...at(k))) continue;
        // Scan inward to see if we hit a road cleanly along a straight line.
        const [sx, sz] = at(k);
        let clear = true;
        let hit = false;
        const straight: Array<[number, number]> = [];
        for (let step = 0; step < last; step++) {
          const px = sx + dx * step, pz = sz + dz * step;
          if (this.roadAt(px, pz)) { hit = true; break; }
          if (!this.open(px, pz)) { clear = false; break; }
          straight.push([px, pz]);
        }
        if (clear && hit && straight.length) {
          // Prefer aligning with an avenue or a street heading in the same axis.
          const hx = sx + dx * straight.length, hz = sz + dz * straight.length;
          const sameAxis = this.roadAt(hx + dx, hz + dz) !== NONE;
          if (sameAxis) {
            for (const [x, z] of straight) this.setRoad(x, z, STREET, true);
            return;
          }
          candidates.push(k);
        }
      }
    }

    const gates = Array.from({ length: this.n }, (_, k) => k)
      .filter(k => k > 2 && k < last - 2 && this.open(...at(k)))
      .sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));

    for (const gate of [...candidates, ...gates.filter((_, i) => i % 4 === 0)]) {
      const path = this.route(at(gate), inward);
      if (!path) continue;
      for (const [x, z] of path) this.setRoad(x, z, STREET, true);
      return;
    }
  }

  /** Cheapest street from `start` to the network; cells in `skip` are neither touched nor crossed. */
  private route(start: [number, number], heading: number, skip?: ReadonlySet<number>): Array<[number, number]> | null {
    if (this.roadAt(...start)) return [];
    const states = this.n * this.n * 4;
    const cost = new Float64Array(states).fill(Infinity);
    const previous = new Int32Array(states).fill(-1);
    const key = (x: number, z: number, d: number) => (x * this.n + z) * 4 + d;
    const touches = (x: number, z: number) => DIRS.some(([dx, dz]) =>
      this.roadAt(x + dx, z + dz) !== NONE && !skip?.has((x + dx) * this.n + z + dz));
    const first = key(start[0], start[1], heading);
    cost[first] = 0;
    // Costs are small integers, so buckets serve as the priority queue.
    const buckets: number[][] = [[first]];
    for (let c = 0; c < buckets.length; c++) {
      for (const state of buckets[c] ?? []) {
        if (cost[state] !== c) continue;
        const d = state & 3;
        const x = Math.floor((state >> 2) / this.n), z = (state >> 2) % this.n;
        if (touches(x, z)) {
          const path: Array<[number, number]> = [];
          for (let at = state; at >= 0; at = previous[at]) path.push([Math.floor((at >> 2) / this.n), (at >> 2) % this.n]);
          return path;
        }
        for (const turn of [0, 1, 3]) {
          if (state === first && turn) continue;
          const nd = (d + turn) & 3;
          const nx = x + DIRS[nd][0], nz = z + DIRS[nd][1];
          // Stay inside, except for the first step in from a corner crossing.
          const cornerStep = state === first
            && (start[0] === 0 || start[0] === this.n - 1)
            && (start[1] === 0 || start[1] === this.n - 1);
          if (!this.open(nx, nz) || (!cornerStep && (nx < 1 || nz < 1 || nx >= this.n - 1 || nz >= this.n - 1))) continue;
          if (skip?.has(nx * this.n + nz)) continue;
          const next = key(nx, nz, nd);
          const nextCost = c + (turn ? 6 : 1);
          if (nextCost >= cost[next]) continue;
          cost[next] = nextCost;
          previous[next] = state;
          (buckets[nextCost] ??= []).push(next);
        }
      }
    }
    return null;
  }

  /**
   * Carry each neighbour's roads over the edge as the same road: dirt as dirt, an avenue
   * or highway as one as wide, running in until it meets the street network.
   */
  private layNeighborRoads({ direction: edge, positions, roadTypes }: EdgeConnection): void {
    const crossings = new Map<number, BuildingType>();
    positions.forEach((position, i) => {
      if (Number.isInteger(position) && position >= 0 && position < this.n && !crossings.has(position)) {
        crossings.set(position, roadTypes?.[i] ?? BuildingType.ROAD_STREET);
      }
    });
    const sorted = [...crossings.keys()].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length;) {
      const position = sorted[i];
      const type = crossings.get(position)!;
      const wide = WIDE_ROADS[type];
      // Side by side crossings of one wide road, a road's width at a time.
      let run = 1;
      while (wide && run < wide.width && sorted[i + run] === position + run && crossings.get(sorted[i + run]) === type) run++;
      if (wide && run === wide.width && this.allowed(type) && this.layWideExit(edge, position, type, wide.kind, wide.width)) {
        i += run;
        continue;
      }
      // A road this era does not build carries on as one street, not one for each of its lanes.
      if (wide && run === wide.width && !this.allowed(type)) {
        this.layNeighborExit(edge, position + (run >> 1));
        i += run;
        continue;
      }
      this.layNeighborExit(edge, position, type === BuildingType.ROAD_DIRT ? DIRT : STREET);
      i++;
    }
  }

  /** Match every reachable neighbour crossing exactly, even outside the chosen town extent. */
  private layNeighborExit(edge: EdgeDirection, position: number, kind = STREET): void {
    if (!Number.isInteger(position) || position < 0 || position >= this.n) return;
    const last = this.n - 1;
    const start: [number, number] = edge === 'north' ? [position, 0]
      : edge === 'south' ? [position, last] : edge === 'west' ? [0, position] : [last, position];
    if (!this.open(...start)) return;
    const heading = edge === 'north' ? 1 : edge === 'south' ? 3 : edge === 'west' ? 0 : 2;
    const path = this.route(start, heading);
    if (path) for (const [x, z] of path) this.setRoad(x, z, kind, true);
  }

  /**
   * Run a wide road straight in from the edge, `width` cells across from `position`, until
   * it meets a street or stops heading for town; a street joins it to the network from
   * there. False, with nothing laid, when it cannot be joined up.
   */
  private layWideExit(edge: EdgeDirection, position: number, type: BuildingType, kind: number, width: number): boolean {
    const last = this.n - 1;
    const heading = edge === 'north' ? 1 : edge === 'south' ? 3 : edge === 'west' ? 0 : 2;
    const across = edge === 'north' || edge === 'south';
    /** The road's cells `k` steps in from the edge. */
    const row = (k: number): Array<[number, number]> => Array.from({ length: width }, (_, i) => {
      const along = position + i;
      return edge === 'north' ? [along, k] : edge === 'south' ? [along, last - k] : edge === 'west' ? [k, along] : [last - k, along];
    });
    const rows: Array<Array<[number, number]>> = [];
    let met = false;
    for (let k = 0; k < last; k++) {
      const cells = row(k);
      if (!cells.every(([x, z]) => this.open(x, z) && !this.roadAt(x, z))) {
        met = k > 0 && cells.some(([x, z]) => this.roadAt(x, z) !== NONE);
        break;
      }
      // Past the town's nearest point, a street finds a better way in.
      const middle = cells[Math.floor(width / 2)];
      if (rows.length > 1 && this.reach(...middle) > this.reach(...rows[rows.length - 1][Math.floor(width / 2)])) break;
      rows.push(cells);
      const sides = DIRS.filter((_, d) => d !== heading && d !== ((heading + 2) & 3));
      const touching = cells.some(([x, z]) => sides.some(([dx, dz]) => {
        const nx = x + dx, nz = z + dz;
        return this.roadAt(nx, nz) !== NONE && !cells.some(([cx, cz]) => cx === nx && cz === nz);
      }));
      if (touching) {
        met = true;
        break;
      }
    }
    if (!rows.length) return false;

    // Back off until a street can join the end of the road to the network.
    let path: Array<[number, number]> | null = met ? [] : null;
    while (!path && rows.length) {
      const skip = new Set(rows.flat().map(([x, z]) => x * this.n + z));
      const end = rows[rows.length - 1][Math.floor(width / 2)];
      const ahead: [number, number] = [end[0] + DIRS[heading][0], end[1] + DIRS[heading][1]];
      path = this.open(...ahead) && this.inside(...ahead) && ahead[0] > 0 && ahead[1] > 0 && ahead[0] < last && ahead[1] < last
        ? this.route(ahead, heading, skip) : null;
      if (!path) rows.pop();
    }
    if (!path || !rows.length) return false;

    const orientation: RoadOrientation = across ? 'NS' : 'EW';
    for (const cells of rows) {
      for (const [x, z] of cells) this.setRoad(x, z, kind, true);
      const x = Math.min(...cells.map(c => c[0])), z = Math.min(...cells.map(c => c[1]));
      this.plan.push({ type, position: { x, z }, orientation });
    }
    for (const [x, z] of path) if (!this.roadAt(x, z)) this.setRoad(x, z, STREET, true);
    return true;
  }

  private emitStreets(): void {
    for (let x = 0; x < this.n; x++) {
      for (let z = 0; z < this.n; z++) {
        const kind = this.roadAt(x, z);
        if (kind !== STREET && kind !== MAIN_STREET && kind !== DIRT) continue;
        const ns = this.roadAt(x, z - 1) || this.roadAt(x, z + 1);
        const ew = this.roadAt(x - 1, z) || this.roadAt(x + 1, z);
        const orientation = z === 0 || z === this.n - 1 ? 'NS'
          : x === 0 || x === this.n - 1 ? 'EW' : ns && !ew ? 'NS' : 'EW';
        this.plan.push({ type: kind === DIRT ? BuildingType.ROAD_DIRT : BuildingType.ROAD_STREET, position: { x, z }, orientation });
      }
    }
  }

  // ── Rail ──────────────────────────────────────────────────

  private railAt(x: number, z: number): boolean {
    return this.inside(x, z) && this.rail[x * this.n + z] !== 0;
  }

  /**
   * Carry every neighbour's track over the edge and join it all into one line: the first
   * crossing runs to the next one across town, and the rest branch onto that line. Track
   * from a single neighbour runs into the middle of town. Blocked crossings are left out.
   */
  private layNeighborRails(): void {
    if (!this.allowed(BuildingType.RAIL_TRACK)) return;
    const electrified = this.allowed(BuildingType.RAIL_ELECTRIFIED);
    const last = this.n - 1;
    const crossings: Array<{ start: [number, number]; inner: [number, number]; heading: number; kind: number }> = [];
    for (const { direction: edge, rails, railTypes } of this.neighbors) {
      const kinds = new Map<number, number>();
      (rails ?? []).forEach((p, i) => {
        if (!kinds.has(p)) kinds.set(p, electrified && railTypes?.[i] === BuildingType.RAIL_ELECTRIFIED ? ELECTRIFIED : TRACK);
      });
      const positions = [...kinds.keys()].filter(p => Number.isInteger(p) && p >= 0 && p < this.n).sort((a, b) => a - b);
      const heading = edge === 'north' ? 1 : edge === 'south' ? 3 : edge === 'west' ? 0 : 2;
      for (const position of positions) {
        const start: [number, number] = edge === 'north' ? [position, 0]
          : edge === 'south' ? [position, last] : edge === 'west' ? [0, position] : [last, position];
        const inner: [number, number] = [start[0] + DIRS[heading][0], start[1] + DIRS[heading][1]];
        if (this.open(...start) && this.inside(...inner)) crossings.push({ start, inner, heading, kind: kinds.get(position)! });
      }
    }

    let laid = false;
    for (const [i, { start, heading, kind }] of crossings.entries()) {
      if (this.railAt(...start)) continue;
      // Branch off plain track, never at a level crossing.
      const touchesRail = (x: number, z: number) => DIRS.some(([dx, dz]) => this.railAt(x + dx, z + dz) && !this.roadAt(x + dx, z + dz));
      const join: { at?: [number, number]; kind?: number } = {};
      const goal = laid ? touchesRail
        : crossings.length > 1 ? (x: number, z: number) => {
          // Track side by side on one edge is one line: aim across town, not next door.
          const other = crossings.find((c, j) => j !== i && c.inner[0] === x && c.inner[1] === z
            && Math.abs(c.start[0] - start[0]) + Math.abs(c.start[1] - start[1]) > 2);
          if (other) {
            join.at = other.start;
            join.kind = other.kind;
          }
          return !!other;
        }
        : (x: number, z: number) => this.reach(x, z) <= 0.3;
      let path = this.railRoute(start, heading, goal);
      // Nothing across town to reach: run into town instead.
      if (!path && !laid) path = this.railRoute(start, heading, (x, z) => this.reach(x, z) <= 0.3);
      if (!path) continue;
      // A line between two crossings is electrified if either end is.
      const lineKind = Math.max(kind, join.at ? join.kind ?? TRACK : TRACK);
      for (const [x, z] of path) this.rail[x * this.n + z] = lineKind;
      if (join.at) this.rail[join.at[0] * this.n + join.at[1]] = lineKind;
      laid = true;
    }
  }

  /**
   * Gentlest route for track over open land, from an edge crossing to the first cell that
   * meets `goal`. Track only crosses a street square on, and never turns on a street.
   */
  private railRoute(
    start: [number, number], heading: number, goal: (x: number, z: number) => boolean,
  ): Array<[number, number]> | null {
    const states = this.n * this.n * 4;
    const cost = new Float64Array(states).fill(Infinity);
    const previous = new Int32Array(states).fill(-1);
    const key = (x: number, z: number, d: number) => (x * this.n + z) * 4 + d;
    const first = key(start[0], start[1], heading);
    cost[first] = 0;
    const buckets: number[][] = [[first]];
    for (let c = 0; c < buckets.length; c++) {
      for (const state of buckets[c] ?? []) {
        if (cost[state] !== c) continue;
        const d = state & 3;
        const x = Math.floor((state >> 2) / this.n), z = (state >> 2) % this.n;
        const onRoad = this.roadAt(x, z) !== NONE;
        // Track ends, and branches, off the street.
        if (state !== first && !onRoad && goal(x, z)) {
          const path: Array<[number, number]> = [];
          for (let at = state; at >= 0; at = previous[at]) path.push([Math.floor((at >> 2) / this.n), (at >> 2) % this.n]);
          return path;
        }
        for (const turn of [0, 1, 3]) {
          if ((state === first || onRoad) && turn) continue;
          const nd = (d + turn) & 3;
          const [dx, dz] = DIRS[nd];
          const nx = x + dx, nz = z + dz;
          if (!this.open(nx, nz) || this.railAt(nx, nz) || nx < 1 || nz < 1 || nx >= this.n - 1 || nz >= this.n - 1) continue;
          let step = turn ? 7 : 1;
          if (this.roadAt(nx, nz)) {
            // Straight over a street or avenue, at most two cells wide, and out the other side.
            if (turn) continue;
            const ahead = this.roadAt(nx + dx, nz + dz) !== NONE;
            if (onRoad ? ahead : ahead && this.roadAt(nx + dx * 2, nz + dz * 2) !== NONE) continue;
            if (!onRoad) step += 4;
          }
          const next = key(nx, nz, nd);
          const nextCost = c + step;
          if (nextCost >= cost[next]) continue;
          cost[next] = nextCost;
          previous[next] = state;
          (buckets[nextCost] ??= []).push(next);
        }
      }
    }
    return null;
  }

  private emitRails(): void {
    for (let x = 0; x < this.n; x++) {
      for (let z = 0; z < this.n; z++) {
        if (!this.railAt(x, z)) continue;
        const ns = this.railAt(x, z - 1) || this.railAt(x, z + 1);
        const ew = this.railAt(x - 1, z) || this.railAt(x + 1, z);
        const orientation: RoadOrientation = z === 0 || z === this.n - 1 ? 'NS'
          : x === 0 || x === this.n - 1 ? 'EW' : ns && !ew ? 'NS' : 'EW';
        const type = this.rail[x * this.n + z] === ELECTRIFIED ? BuildingType.RAIL_ELECTRIFIED : BuildingType.RAIL_TRACK;
        this.plan.push({ type, position: { x, z }, orientation });
      }
    }
  }

  // ── Lots ──────────────────────────────────────────────────

  private free(x: number, z: number): boolean {
    return this.open(x, z) && !this.roadAt(x, z) && !this.railAt(x, z) && !this.used[x * this.n + z];
  }

  private fronts(x: number, z: number, kinds: readonly number[] = [STREET, MAIN_STREET, AVENUE, DIRT, HIGHWAY]): boolean {
    return DIRS.some(([dx, dz]) => kinds.includes(this.roadAt(x + dx, z + dz)));
  }

  /** Claim plots for public services, and return where they went. */
  private placeServices(): UtilityAnchor[] {
    // A village's taxes only carry the basics, but without care and safety people leave.
    const services: Array<[BuildingType, number]> = this.s.character === 'village' ? [
      [BuildingType.WATER_TOWER, 0.55],
      [BuildingType.SEWAGE_PUMP_STATION, 0.8],
      [BuildingType.ENERGY_SOLAR_FARM, 0.85],
      [BuildingType.ENERGY_SUBSTATION, 0.3],
      [BuildingType.HEALTH_CLINIC, 0.35],
      [BuildingType.EDU_ELEMENTARY, 0.45],
      [BuildingType.POLICE_STATION, 0.4],
      [BuildingType.FIRE_STATION, 0.5],
    ] : [
      [BuildingType.GOV_CITY_HALL, 0.35],
      [BuildingType.POLICE_STATION, 0.5],
      [BuildingType.FIRE_STATION, 0.55],
      [BuildingType.HEALTH_CLINIC, 0.5],
      [BuildingType.EDU_ELEMENTARY, 0.6],
      [BuildingType.ENERGY_SUBSTATION, 0.25],
      [BuildingType.ENERGY_SUBSTATION, 0.6],
      [BuildingType.WATER_TOWER, 0.55],
      [BuildingType.SEWAGE_PUMP_STATION, 0.9],
      [BuildingType.ENERGY_SOLAR_FARM, 0.95],
      [BuildingType.ENERGY_SOLAR_FARM, 0.85],
    ];
    if (this.s.character === 'hill') services.shift();

    const utilityAnchors: UtilityAnchor[] = [];

    // Place a Water Pump Station on a valid water source (coastline or aquifer)
    if (this.allowed(BuildingType.WATER_PUMP_STATION)) {
      const { w, d } = getEffectiveSize(BuildingType.WATER_PUMP_STATION);
      let bestPump: [number, number] | null = null;
      let bestPumpScore = Infinity;
      for (let x = 1; x + w < this.n; x++) {
        for (let z = 1; z + d < this.n; z++) {
          let fits = true;
          for (let dx = 0; dx < w && fits; dx++) {
            for (let dz = 0; dz < d && fits; dz++) fits = this.free(x + dx, z + dz);
          }
          if (!fits || !hasWaterSourceInFootprint(this.grid, { x, z }, w, d)) continue;
          const score = Math.abs(this.reach(x, z) - 0.65) + (this.fronts(x, z) ? 0 : 0.3);
          if (score < bestPumpScore) {
            bestPumpScore = score;
            bestPump = [x, z];
          }
        }
      }
      if (bestPump) {
        const [px, pz] = bestPump;
        for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) this.used[(px + dx) * this.n + pz + dz] = 1;
        this.plan.push({ type: BuildingType.WATER_PUMP_STATION, position: { x: px, z: pz } });
        utilityAnchors.push({ type: BuildingType.WATER_PUMP_STATION, x: px, z: pz });
      }
    }

    for (const [type, distance] of services) {
      if (!this.allowed(type)) continue;
      const { w, d } = getEffectiveSize(type);
      let best: [number, number] | null = null;
      let bestScore = Infinity;
      for (let x = 1; x + w < this.n; x++) {
        for (let z = 1; z + d < this.n; z++) {
          let fits = true;
          let frontage = false;
          for (let dx = 0; dx < w && fits; dx++) {
            for (let dz = 0; dz < d && fits; dz++) {
              fits = this.free(x + dx, z + dz);
              frontage ||= this.fronts(x + dx, z + dz);
            }
          }
          if (!fits || !frontage) continue;
          const score = Math.abs(this.reach(x, z) - distance) + this.noise(x, z, services.length + distance * 50) * 0.35;
          if (score < bestScore) {
            bestScore = score;
            best = [x, z];
          }
        }
      }
      if (!best) continue;
      const [x, z] = best;
      for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) this.used[(x + dx) * this.n + z + dz] = 1;
      this.plan.push({ type, position: { x, z } });
      utilityAnchors.push({ type, x, z });
    }

    return utilityAnchors;
  }

  /**
   * Lay underground water & sewage mains under streets; zoned neighborhoods conduct
   * electricity automatically, so only stretch spaced power pylons to outlying utilities.
   */
  private layUtilities(utilityAnchors: readonly UtilityAnchor[]): void {
    const waterSet = new Set<number>();
    const sewageSet = new Set<number>();
    const powerSet = new Set<number>();
    const addConduit = (set: Set<number>, type: BuildingType, x: number, z: number) => {
      if (!this.inside(x, z) || this.grid[x][z].terrain === 'water') return;
      const key = x * this.n + z;
      if (set.has(key)) return;
      set.add(key);
      this.plan.push({ type, position: { x, z } });
    };
    const connectManhat = (set: Set<number>, type: BuildingType, x0: number, z0: number, x1: number, z1: number) => {
      const sx = x1 >= x0 ? 1 : -1;
      for (let x = x0; x !== x1 + sx; x += sx) addConduit(set, type, x, z0);
      const sz = z1 >= z0 ? 1 : -1;
      for (let z = z0; z !== z1 + sz; z += sz) addConduit(set, type, x1, z);
    };
    const connectSpacedPylons = (x0: number, z0: number, x1: number, z1: number) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const dist = Math.hypot(dx, dz);
      if (dist <= 3) return;
      const segs = Math.max(1, Math.ceil(dist / 5));
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        let px = Math.round(x0 + dx * t);
        let pz = Math.round(z0 + dz * t);
        if (!this.inside(px, pz)) continue;
        if (this.grid[px][pz].terrain === 'water') {
          // Nudge onto dry bank if crossing a narrow stream
          for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (this.inside(px + ox, pz + oz) && this.grid[px + ox][pz + oz].terrain !== 'water') {
              px += ox;
              pz += oz;
              break;
            }
          }
        }
        addConduit(powerSet, BuildingType.UTILITY_POWER_LINE, px, pz);
      }
    };

    const zonedCells: Array<[number, number]> = [];
    for (const item of this.plan) {
      if (
        item.type === BuildingType.ZONE_RESIDENTIAL
        || item.type === BuildingType.ZONE_COMMERCIAL
        || item.type === BuildingType.ZONE_INDUSTRIAL
      ) {
        zonedCells.push([item.position.x, item.position.z]);
      }
    }

    const useAqueductCanals = Boolean(this.era.eraRules?.aqueducts) && this.allowed(BuildingType.UTILITY_WATER_CANAL);
    let roadAnchor: [number, number] | null = null;
    const roadCells: Array<[number, number]> = [];
    for (let x = 0; x < this.n; x++) {
      for (let z = 0; z < this.n; z++) {
        if (this.roadAt(x, z)) {
          roadCells.push([x, z]);
          if (!roadAnchor || Math.hypot(x - this.cx, z - this.cz) < Math.hypot(roadAnchor[0] - this.cx, roadAnchor[1] - this.cz)) {
            roadAnchor = [x, z];
          }
          if (!useAqueductCanals) {
            addConduit(waterSet, BuildingType.UTILITY_WATER_PIPE, x, z);
          }
          addConduit(sewageSet, BuildingType.UTILITY_SEWAGE_PIPE, x, z);
        }
      }
    }

    if (roadAnchor) {
      for (const anchor of utilityAnchors) {
        let nearestTown: [number, number] = roadAnchor;
        let bestDist = Math.hypot(anchor.x - roadAnchor[0], anchor.z - roadAnchor[1]);
        for (const [zx, zz] of zonedCells) {
          const d = Math.hypot(anchor.x - zx, anchor.z - zz);
          if (d < bestDist) {
            bestDist = d;
            nearestTown = [zx, zz];
          }
        }

        if (anchor.type === BuildingType.WATER_PUMP_STATION || anchor.type === BuildingType.WATER_TOWER) {
          connectManhat(waterSet, BuildingType.UTILITY_WATER_PIPE, anchor.x, anchor.z, roadAnchor[0], roadAnchor[1]);
          if (bestDist > 3) connectSpacedPylons(anchor.x, anchor.z, nearestTown[0], nearestTown[1]);
        } else if (anchor.type === BuildingType.SEWAGE_PUMP_STATION || anchor.type === BuildingType.WATER_SEWAGE_PLANT) {
          connectManhat(sewageSet, BuildingType.UTILITY_SEWAGE_PIPE, anchor.x, anchor.z, roadAnchor[0], roadAnchor[1]);
          if (bestDist > 3) connectSpacedPylons(anchor.x, anchor.z, nearestTown[0], nearestTown[1]);
        } else if (
          anchor.type === BuildingType.ENERGY_COAL_PLANT
          || anchor.type === BuildingType.ENERGY_DIESEL_GENERATOR
          || anchor.type === BuildingType.ENERGY_SOLAR_FARM
          || anchor.type === BuildingType.ENERGY_WIND_TURBINE
          || anchor.type === BuildingType.ENERGY_SUBSTATION
        ) {
          if (bestDist > 4) connectSpacedPylons(anchor.x, anchor.z, nearestTown[0], nearestTown[1]);
        }
      }

      // In aqueduct eras, keep one bold elevated Main Aqueduct trunk into the town centre
      // and splinter low ground-level Side Canals off it to water surrounding blocks & fields.
      if (useAqueductCanals) {
        if (waterSet.size === 0) {
          addConduit(waterSet, BuildingType.UTILITY_WATER_PIPE, roadAnchor[0], roadAnchor[1]);
        }
        const waterCovered = new Uint8Array(this.n * this.n);
        const markCovered = (cx: number, cz: number, radius: number) => {
          const x0 = Math.max(0, cx - radius), x1 = Math.min(this.n - 1, cx + radius);
          const z0 = Math.max(0, cz - radius), z1 = Math.min(this.n - 1, cz + radius);
          for (let x = x0; x <= x1; x++) {
            for (let z = z0; z <= z1; z++) waterCovered[x * this.n + z] = 1;
          }
        };
        for (const key of waterSet) {
          markCovered(Math.floor(key / this.n), key % this.n, Math.max(1, AQUEDUCT_TRUNK_RADIUS - 1));
        }
        const canalReach = Math.max(2, WATER_CANAL_RADIUS - 2);
        // Splinter side canals from the nearest trunk/canal tile to reach every uncovered street.
        for (let guard = 0; guard < 64; guard++) {
          let bestTarget: [number, number] | null = null;
          let bestSource: [number, number] | null = null;
          let bestDist = Infinity;
          for (const [rx, rz] of roadCells) {
            if (waterCovered[rx * this.n + rz]) continue;
            for (const key of waterSet) {
              const sx = Math.floor(key / this.n), sz = key % this.n;
              const d = Math.abs(rx - sx) + Math.abs(rz - sz);
              if (d < bestDist) {
                bestDist = d;
                bestTarget = [rx, rz];
                bestSource = [sx, sz];
              }
            }
          }
          if (!bestTarget || !bestSource) break;
          const [sx, sz] = bestSource;
          const [tx, tz] = bestTarget;
          // Step from the trunk/canal toward the target, stopping once the target is within canal reach.
          let cx = sx, cz = sz;
          const stepX = tx >= sx ? 1 : -1;
          while (cx !== tx && Math.max(Math.abs(tx - cx), Math.abs(tz - cz)) > canalReach) {
            cx += stepX;
            addConduit(waterSet, BuildingType.UTILITY_WATER_CANAL, cx, cz);
            markCovered(cx, cz, canalReach);
          }
          const stepZ = tz >= sz ? 1 : -1;
          while (cz !== tz && Math.max(Math.abs(tx - cx), Math.abs(tz - cz)) > canalReach) {
            cz += stepZ;
            addConduit(waterSet, BuildingType.UTILITY_WATER_CANAL, cx, cz);
            markCovered(cx, cz, canalReach);
          }
          if (!waterCovered[tx * this.n + tz]) {
            addConduit(waterSet, BuildingType.UTILITY_WATER_CANAL, tx, tz);
            markCovered(tx, tz, canalReach);
          }
        }
      }
    }
  }

  /** On coastal or river plots, add waterfront docks/marina where streets approach the shore. */
  private placeWaterfront(): void {
    const waterfrontTypes: BuildingType[] = this.s.character === 'village'
      ? [BuildingType.WATERFRONT_DOCK]
      : [BuildingType.WATERFRONT_MARINA, BuildingType.WATERFRONT_DOCK];
    for (const wfType of waterfrontTypes) {
      if (!this.allowed(wfType)) continue;
      let best: { x: number; z: number; orientation: RoadOrientation; score: number } | null = null;
      for (const orientation of ['EW', 'NS'] as const) {
        const { w, d } = getEffectiveSize(wfType, orientation);
        for (let x = 1; x + w < this.n; x++) {
          for (let z = 1; z + d < this.n; z++) {
            let clear = true;
            let nearRoad = false;
            for (let dx = 0; dx < w && clear; dx++) {
              for (let dz = 0; dz < d && clear; dz++) {
                const cx = x + dx, cz = z + dz;
                const t = this.grid[cx][cz].terrain;
                if (t === 'steep' || this.roadAt(cx, cz) || this.used[cx * this.n + cz]) clear = false;
                if (this.fronts(cx, cz)) nearRoad = true;
              }
            }
            if (!clear) continue;
            const facing = getWaterfrontFacing(this.grid, { x, z }, wfType, orientation);
            if (!facing) continue;
            const basin = getWaterfrontBasin({ x, z }, wfType, facing, orientation);
            if (!waterfrontBasinIsClear(this.grid, basin)) continue;
            if (basin) {
              for (let bx = basin.x; bx < basin.x + basin.w && clear; bx++) {
                for (let bz = basin.z; bz < basin.z + basin.d; bz++) {
                  if (this.used[bx * this.n + bz] || this.roadAt(bx, bz)) clear = false;
                }
              }
              if (!clear) continue;
            }
            const score = (nearRoad ? 0 : 1.5) + this.reach(x, z) * 0.5 + this.noise(x, z, 77) * 0.3;
            if (!best || score < best.score) best = { x, z, orientation, score };
          }
        }
      }
      if (!best) continue;
      const { w, d } = getEffectiveSize(wfType, best.orientation);
      for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) this.used[(best.x + dx) * this.n + best.z + dz] = 1;
      const position = { x: best.x, z: best.z };
      const facing = getWaterfrontFacing(this.grid, position, wfType, best.orientation);
      const basin = facing && getWaterfrontBasin(position, wfType, facing, best.orientation);
      if (basin) {
        for (let x = basin.x; x < basin.x + basin.w; x++) {
          for (let z = basin.z; z < basin.z + basin.d; z++) this.used[x * this.n + z] = 1;
        }
      }
      this.plan.push({ type: wfType, position, orientation: best.orientation });
    }
  }

  private zoneLots(): void {
    const { s } = this;
    const industry = Math.floor(this.rand() * 4) * Math.PI / 2 + Math.PI / 4;
    // Without industrial jobs nobody moves in, so a village gets a corner of small workshops.
    const village = s.character === 'village';
    // It has the countryside around it, and few taxpayers to keep up parks.
    const parks = village ? s.parks / 2 : s.parks;

    const depth = this.streetDistance((x, z) => this.free(x, z));

    for (let x = 0; x < this.n; x++) {
      for (let z = 0; z < this.n; z++) {
        if (!this.free(x, z)) continue;
        const d = this.reach(x, z);
        const central = d < s.downtown * 1.5;
        // Blocks fill to the middle in town; roads leading out of it are only lined with lots.
        const back = depth[x * this.n + z];
        if (back < 1 || back > (d <= 1.02 ? LOT_DEPTH + 1 : 1)) continue;
        if (back > LOT_DEPTH) {
          if (d > 0.9 || !s.parks) continue;
          // Too far in for the mains, so the middle of a large block is a green.
          this.plan.push({ type: BuildingType.PARK, position: { x, z } });
          continue;
        }
        if (!central && this.noise(Math.floor(x / 3), Math.floor(z / 3), 31) >= s.lots) continue;

        const onMain = this.fronts(x, z, [MAIN_STREET, AVENUE]);
        let type = BuildingType.ZONE_RESIDENTIAL;
        let density = ZoneDensity.LOW;
        const block = this.noise(Math.floor(x / 4), Math.floor(z / 4), 3);
        const sector = Math.cos(Math.atan2(z - this.cz, x - this.cx) - industry);
        if (d < s.downtown) {
          type = onMain || block < 0.5 ? BuildingType.ZONE_COMMERCIAL : BuildingType.ZONE_RESIDENTIAL;
          density = s.character !== 'village' && d < s.downtown * 0.65 ? ZoneDensity.HIGH : ZoneDensity.MEDIUM;
        } else if (d > 0.55 && sector > (village ? 0.88 : 0.82)) {
          type = BuildingType.ZONE_INDUSTRIAL;
          density = village || block < 0.5 ? ZoneDensity.LOW : ZoneDensity.MEDIUM;
        } else if ((onMain && d < 0.85) || (central && block < 0.35)) {
          type = BuildingType.ZONE_COMMERCIAL;
          density = central ? ZoneDensity.MEDIUM : ZoneDensity.LOW;
        } else if (central) {
          density = ZoneDensity.MEDIUM;
        }

        const green = this.noise(Math.floor(x / 3), Math.floor(z / 3), 11);
        if (type === BuildingType.ZONE_RESIDENTIAL && !onMain && green < parks) {
          this.plan.push({ type: BuildingType.PARK, position: { x, z } });
          continue;
        }
        const shops = this.allowed(BuildingType.PARKING) && type !== BuildingType.ZONE_RESIDENTIAL && density !== ZoneDensity.HIGH;
        if (shops && this.noise(Math.floor(x / 2), Math.floor(z / 2), 23) < s.parking * 0.6) {
          this.plan.push({ type: BuildingType.PARKING, position: { x, z } });
          continue;
        }

        const built = this.rand() < s.built * (d < s.downtown ? 1 : 0.95);
        const level = built ? Math.min(3, 1 + Math.floor(this.rand() * s.built * 3.2 * (1.15 - Math.min(1, d) * 0.6))) : 0;
        this.plan.push({ type, position: { x, z }, density, developmentLevel: level });
      }
    }
  }
}

export interface TownPlan {
  grid: Grid;
  buildings: PlacedBuilding[];
}

/** Lay out a town on a grid that has its terrain applied, with what its era has. Existing buildings are ignored. */
export function planTown(terrain: Grid, settings: TownSettings, idPrefix: string, ownerId: string, neighbors: readonly EdgeConnection[] = [], era: CityEra = {}): TownPlan {
  const grid: Grid = terrain.map(column => column.map(cell => ({
    ...(cell.terrain ? { terrain: cell.terrain } : {}),
    buildingId: null,
  })));
  const buildings = new TownPlanner(grid, settings, neighbors, era).run().map((item, index): PlacedBuilding => {
    const { type, position, orientation, density, developmentLevel } = item;
    return {
      id: `${idPrefix}:${index}`,
      type,
      position,
      placedBy: ownerId,
      placedAt: 0,
      ...(orientation ? { orientation } : {}),
      ...(isZone(type) ? { density, developmentLevel: developmentLevel ?? 0, ...(developmentLevel ? { developedAt: 0 } : {}) } : {}),
    };
  });
  for (const building of buildings) {
    setGridBuilding(grid, building);
  }
  return { grid, buildings };
}
