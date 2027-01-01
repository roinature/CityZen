import { planRoadTransitions } from './RoadTransitions.js';
import { SNOW_GLSL, snowCover } from './snowCover.js';
import * as THREE from 'three';
import {
  isRoundabout, getRoundaboutGeometry,
  BuildingType, CELL_SIZE, DEFAULT_GRID_SIZE, ZoneDensity, getEffectiveSize, isRailStation, isRailTrack, isRoad, isRoadDrivable, isCityWall, isUtilityConduit, isZone,
  collectStreets, streetHash, hasRoadMarkings,
  freeformTransportKey, type CultureEraRules, type HeightField, type PlacedBuilding,
} from '@cityzen/shared';
import type { CityStyle } from './CityStyle.js';
import { hasParkingStructure, layoutParkingLots, paintParkingLot } from './ParkingLayout.js';
import { MeshBuilder, arc, type Point } from './MeshBuilder.js';
import { drapeGeometry } from './drape.js';
import { getGround , isTunnelAt, isViaductAt } from './ground.js';
import { isDeckGround } from './bridgeDeck.js';
import { ViewScale, detailFor, type DetailLevel } from './DetailLevels.js';
import { STREET_FINISH_GLSL, finishDeclarations, finishUniforms, streetDetail, streetFinishes } from './StreetTextures.js';
import {
  DRIVEWAY_CUT_HALF,
  findDepotDriveway,
  isFleetBuilding,
  type DepotDriveway,
} from './DepotDriveway.js';

/** Width of the sidewalk, taken from the lots along a street. */
export const SIDEWALK = 0.26;
export const ROAD_Y = 0.02;
const PAINT_Y = 0.026;
// Road is 0.02; the 0.015 rise is a typical driveable curb at this scale.
export const WALK_Y = 0.035;
const BULB = 0.64;
/** Details on the asphalt stack up between it and the paint: wear, gutter, patches, ironwork. */
const WEAR_Y = 0.0215;
const GUTTER_Y = 0.0225;
const PATCH_Y = 0.023;
const IRON_Y = 0.024;
const IRON_TOP_Y = 0.025;
/** Joints and the kerb cap sit just proud of the sidewalk. */
const WALK_DETAIL_Y = WALK_Y + 0.003;
const GUTTER = 0.04;

/** Deterministic 0..1 noise per tile. */
function hash(x: number, z: number, salt: number): number {
  const v = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

/** A colour lightened (f > 1) or darkened (f < 1). */
function shade(color: number, f: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((color >> 8) & 255) * f));
  const b = Math.min(255, Math.round((color & 255) * f));
  return (r << 16) | (g << 8) | b;
}

/** East, south, west, north, as [dx, dz]; right of `d` (as seen travelling) is `d + 1`. */
export const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

export interface RoadTile {
  building: PlacedBuilding;
  type: BuildingType;
  x: number;
  z: number;
}

export type RoadMap = ReadonlyMap<string, RoadTile>;

export function indexRoads(buildings: readonly PlacedBuilding[]): Map<string, RoadTile> {
  const roads = new Map<string, RoadTile>();
  for (const building of buildings) {
    if (!isRoadDrivable(building.type)) continue;
    const { w, d } = getEffectiveSize(building.type, building.orientation);
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < d; dz++) {
        const x = building.position.x + dx;
        const z = building.position.z + dz;
        const key = `${x},${z}`;
        // Explicit road buildings (Street, Dirt, Avenue, Highway) take precedence over standalone RAIL_CROSSING
        if (building.type === BuildingType.RAIL_CROSSING && roads.has(key)) continue;
        roads.set(key, { building, type: building.type, x, z });
      }
    }
  }
  return roads;
}

/** Roads with a kerb and a sidewalk beside them. */
export function isPaved(type: BuildingType | undefined): boolean {
  return type === BuildingType.ROAD_STREET
    || type === BuildingType.ROAD_AVENUE
    || (type !== undefined && isRoundabout(type) && type !== BuildingType.ROAD_ROUNDABOUT_DIRT)
    || type === BuildingType.RAIL_CROSSING;
}

const isWide = (type: BuildingType) => type === BuildingType.ROAD_AVENUE || type === BuildingType.ROAD_HIGHWAY;

interface Axis {
  /** Map (along, across) offsets from a point to grid coordinates. */
  point(along: number, across: number): Point;
}

export interface RoadSurfaceOptions {
  style: CityStyle;
  crossings: boolean;
  /** Cells of open water, which get no sidewalk. */
  isWater?: (x: number, z: number) => boolean;
  /** Per-town era rules controlling road markings. */
  eraRules?: CultureEraRules;
}

/**
 * The street network as one mesh: carriageways with rounded bends and
 * cul-de-sacs, kerbs and sidewalks with filleted corners, and lane markings.
 */
class RoadSurfaceBuilder {
  readonly mesh = new MeshBuilder();
  /**
   * What is finer than a pixel from any distance but near: gutters, wheel
   * wear, drains, manholes, patches, kerb stones and paving joints. Each lies
   * on the surface in `mesh`, which is whole without it.
   */
  readonly detail = new MeshBuilder();
  private roads: RoadMap;
  /** One surface treatment per connected straight run, including both halves of a wide road. */
  private streetTone = new Map<string, { tone: number; axis: 'x' | 'z'; phase: number; seed: number }>();
  private railCells = new Set<string>();
  private transitioned = new Set<string>();
  private transitionDirections = new Map<string, number>();
  private gridSize: number;
  private o: RoadSurfaceOptions;

  constructor(roads: RoadMap, gridSize: number, o: RoadSurfaceOptions) {
    this.detail.enableWear();
    this.roads = roads;
    this.gridSize = gridSize;
    this.o = o;
  }

  private assignStreetTones(buildings: readonly PlacedBuilding[]): void {
    for (const street of collectStreets(buildings)) {
      const seed = streetHash(street.id);
      const character = { tone: 0.93 + (seed % 1000) / 1000 * 0.14, axis: street.axis, phase: (seed >>> 12) % 9, seed };
      for (const cell of street.cells) {
        const key = cell.slice(2);
        // Intersections belong to both runs; the first one sets the shared surface.
        if (!this.streetTone.has(key)) this.streetTone.set(key, character);
      }
    }
  }

  private roadColor(x: number, z: number): number {
    const street = this.streetTone.get(`${x},${z}`);
    if (!street) return this.o.style.asphalt;
    // Repair crews resurface whole stretches, not a checkerboard of individual cells.
    const along = street.axis === 'x' ? x : z;
    const stretch = Math.floor((along + street.phase) / 9);
    return shade(this.o.style.asphalt, street.tone * (0.98 + hash(stretch, street.seed, 8) * 0.04));
  }

  private walkColor(x: number, z: number): number {
    // The paving has a quieter range than the asphalt, but keeps the same run's age.
    const tone = this.streetTone.get(`${x},${z}`)?.tone ?? 1;
    return shade(this.o.style.walk, 1 + (tone - 1) * 0.55);
  }

  private at(x: number, z: number): RoadTile | undefined {
    return this.roads.get(`${x},${z}`);
  }

  private links(tile: RoadTile): boolean[] {
    const joining = this.transitionDirections.get(tile.building.id);
    if (joining !== undefined) return SIDES.map(([dx, dz], d) => {
      const next = this.at(tile.x + dx, tile.z + dz);
      return d === joining || Boolean(next && !next.building.freeformSegments);
    });
    return SIDES.map(([dx, dz], d) => !!this.at(tile.x + dx, tile.z + dz)
      // Roads run off the edge of the map.
      || (this.leavesMap(tile, d) && !!this.at(tile.x - dx, tile.z - dz)));
  }

  private leavesMap(tile: RoadTile, d: number): boolean {
    const x = tile.x + SIDES[d][0], z = tile.z + SIDES[d][1];
    return x < 0 || z < 0 || x >= this.gridSize || z >= this.gridSize;
  }

  build(buildings: readonly PlacedBuilding[], entrances: readonly DepotDriveway[] = []): void {
    this.assignStreetTones(buildings);
    const joins = planRoadTransitions(buildings);
    this.transitioned = new Set(joins.map(t => t.tileId));
    this.transitionDirections = new Map(joins.map(t => [t.tileId, t.direction]));
    this.railCells.clear();
    for (const b of buildings) {
      if (isRailTrack(b.type)) {
        this.railCells.add(`${b.position.x},${b.position.z}`);
      }
    }

    const driveways: DepotDriveway[] = [...entrances];
    for (const building of buildings) {
      if (building.freeformSegments || this.transitioned.has(building.id)) continue;
      if (building.type === BuildingType.RAIL_CROSSING) {
        const tile = this.at(building.position.x, building.position.z);
        if (tile?.building.id === building.id) {
          this.street(tile);
        }
      } else if (isRoad(building.type)) {
        if (isRoundabout(building.type)) this.roundabout(building);
        else if (isWide(building.type)) this.wideRoad(building);
        else this.street(this.at(building.position.x, building.position.z)!);
      } else if (isFleetBuilding(building.type)) {
        const dw = findDepotDriveway(building, this.roads);
        if (dw.hasRoad) driveways.push(dw);
      }
    }
    this.sidewalks(driveways);
  }

  // ── Carriageways ──────────────────────────────────────────

  private street(tile: RoadTile): void {
    const { style } = this.o;
    const { x, z } = tile;
    const dirt = tile.type === BuildingType.ROAD_DIRT;
    const surface = dirt ? style.dirt : this.roadColor(x, z);
    const onRail = this.railCells.has(`${x},${z}`);
    const links = this.links(tile);
    const count = links.filter(Boolean).length;
    const cx = x + 0.5, cz = z + 0.5;

    if (onRail) {
      // Grade crossing cell: flat roadbed without cul-de-sac curbs or manholes across the rails
      this.mesh.rect(x, z, x + 1, z + 1, ROAD_Y, dirt ? surface : shade(surface, 0.98));
      return;
    }

    if (count <= 1) {
      const radius = dirt ? 0.5 : BULB;
      this.mesh.sector(cx, cz, radius, 0, Math.PI * 2, ROAD_Y + 0.001, surface);
      if (count === 1) {
        const d = links.indexOf(true);
        const axis = this.axis(cx, cz, d);
        this.mesh.polygon([axis.point(0, -0.5), axis.point(0.5, -0.5), axis.point(0.5, 0.5), axis.point(0, 0.5)], ROAD_Y, surface);
        if (!dirt) this.bulb(cx, cz, d * Math.PI / 2, Math.asin(0.5 / BULB));
      } else if (!dirt) {
        this.bulb(cx, cz, 0, 0);
      }
      return;
    }

    if (count === 2 && links[0] !== links[2]) {
      const a = links[0] ? 1 : -1;
      const b = links[1] ? 1 : -1;
      this.bend(x, z, a, b, dirt);
      return;
    }

    this.mesh.rect(x, z, x + 1, z + 1, ROAD_Y, surface);
    if (dirt || count > 2) return;

    // Straight: a dashed centre line, held back from junctions and rail crossings.
    const d = links[0] ? 0 : 1;
    const axis = this.axis(cx, cz, d);
    this.wear(axis, -0.5, 0.5, [-0.25, 0.25], this.roadColor(x, z));
    this.roadDetails(axis, x, z, 0.5);
    const starts = [-0.375, -0.125, 0.125, 0.375];
    const ahead = this.isJunction(tile, d), behind = this.isJunction(tile, d + 2);
    const aheadRail = !ahead && this.isRailCrossingAhead(tile, d);
    const behindRail = !behind && this.isRailCrossingAhead(tile, d + 2);
    starts.forEach((s, i) => {
      if ((i > 1 && (ahead || aheadRail)) || (i < 2 && (behind || behindRail)) || i % 2) return;
      this.paint(axis, s - 0.07, s + 0.18, -0.012, 0.012, style.centreLine);
    });
    if (ahead) this.approach(axis, 0.5, 0.5, 1);
    else if (aheadRail) this.railApproach(axis, 0.5, 1);
    if (behind) this.approach(this.axis(cx, cz, d + 2), 0.5, 0.5, 1);
    else if (behindRail) this.railApproach(this.axis(cx, cz, d + 2), 0.5, 1);
  }

  /** A quarter-circle carriageway about the tile's inner corner. */
  private bend(x: number, z: number, a: number, b: number, dirt: boolean): void {
    const { style } = this.o;
    const px = a > 0 ? x + 1 : x;
    const pz = b > 0 ? z + 1 : z;
    const mid = Math.atan2(-b, -a);
    const from = mid - Math.PI / 4, to = mid + Math.PI / 4;
    this.mesh.sector(px, pz, 1, from, to, ROAD_Y, dirt ? style.dirt : this.roadColor(x, z));
    if (dirt) return;
    for (let i = 0; i < 3; i++) {
      const s = from + (Math.PI / 2) * (i / 3 + 0.06);
      if (hasRoadMarkings(this.o.eraRules)) {
        this.mesh.ring(px, pz, 0.488, 0.512, s, s + 0.32, PAINT_Y, style.centreLine);
      }
    }
    // A round kerb and sidewalk outside, running into the straight ones.
    const outer = 1 + SIDEWALK;
    this.mesh.ring(px, pz, 1 - GUTTER, 1, from, to, GUTTER_Y, shade(style.kerb, 1.04));
    this.mesh.polygon([[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]], 0.004, style.lawn);
    this.mesh.ring(px, pz, 1, outer, from, to, WALK_Y, this.walkColor(x, z));
    this.mesh.walls(arc(px, pz, 1, from, to), 0, WALK_Y, style.kerb);
    this.mesh.walls(arc(px, pz, outer, from, to), 0, WALK_Y, style.kerb);
  }

  /** Sidewalk round a cul-de-sac, open towards `mouth`. */
  private bulb(cx: number, cz: number, mouth: number, half: number): void {
    const { style } = this.o;
    const from = mouth + half, to = mouth + Math.PI * 2 - half;
    this.mesh.ring(cx, cz, BULB, BULB + SIDEWALK * 0.8, from, to, WALK_Y + 0.001, this.walkColor(Math.floor(cx), Math.floor(cz)));
    this.mesh.walls(arc(cx, cz, BULB, from, to), 0, WALK_Y, style.kerb);
    this.mesh.walls(arc(cx, cz, BULB + SIDEWALK * 0.8, from, to), 0, WALK_Y, style.kerb);
  }

  private wideRoad(building: PlacedBuilding): void {
    const { style } = this.o;
    const { x, z } = building.position;
    const { w, d } = getEffectiveSize(building.type, building.orientation);
    const highway = building.type === BuildingType.ROAD_HIGHWAY;
    this.mesh.rect(x, z, x + w, z + d, ROAD_Y, this.roadColor(x, z));

    let onRail = false;
    for (let dx = 0; dx < w && !onRail; dx++) {
      for (let dz = 0; dz < d; dz++) {
        if (this.railCells.has(`${x + dx},${z + dz}`)) {
          onRail = true;
          break;
        }
      }
    }

    if (this.isWideJunction(building)) return;

    const ew = (building.orientation ?? 'EW') === 'EW';
    const half = (ew ? d : w) / 2;
    const axis = this.axis(x + w / 2, z + d / 2, ew ? 0 : 1);
    const lanes: number[] = [];
    for (let lane = 0.25; lane < half - 0.1; lane += 0.5) lanes.push(lane, -lane);
    this.wear(axis, -0.5, 0.5, lanes, this.roadColor(x, z));
    if (!highway && !onRail) this.roadDetails(axis, x, z, half);

    const spans: readonly [number, number][] = onRail ? [[-0.5, -0.31], [0.31, 0.5]] : [[-0.5, 0.5]];
    for (const [s0, s1] of spans) {
      for (const side of [-1, 1]) {
        this.paint(axis, s0, s1, side * 0.035 - 0.012, side * 0.035 + 0.012, style.centreLine);
        const edge = side * (half - 0.07);
        this.paint(axis, s0, s1, edge - 0.012, edge + 0.012, style.paint);
      }
    }
    if (!onRail) {
      for (const side of [-1, 1]) {
        for (let lane = 0.5; lane < half - 0.1; lane += 0.5) {
          this.paint(axis, -0.2, 0.2, side * lane - 0.012, side * lane + 0.012, style.paint);
        }
      }
    }

    if (onRail) return;

    for (const dir of ew ? [0, 2] : [1, 3]) {
      const [dx, dz] = SIDES[dir];
      const nx = dir === 0 ? x + w : dir === 2 ? x - 1 : x;
      const nz = dir === 1 ? z + d : dir === 3 ? z - 1 : z;
      const next = this.at(nx, nz);
      if (!next || !isWide(next.type)) continue;
      const out = this.axis(x + w / 2, z + d / 2, dir);
      let nextHasRail = false;
      for (let k = 0; k < (ew ? d : w); k++) {
        if (this.railCells.has(`${ew ? nx : x + k},${ew ? z + k : nz}`)) {
          nextHasRail = true;
          break;
        }
      }
      if (this.isWideJunction(next.building)) {
        if (!highway) this.approach(out, 0.5, half, Math.round(half / 0.5));
      } else if (nextHasRail) {
        this.railApproach(out, half, Math.round(half / 0.5));
      } else if (!highway) {
        // One segment back from the junction, lane arrows point the way.
        const beyond = this.at(next.x + dx, next.z + dz);
        if (beyond && isWide(beyond.type) && this.isWideJunction(beyond.building)) {
          this.arrow(out, 0.25, 'left');
          this.arrow(out, 0.75, 'straight');
        }
      }
    }
  }

  /** A wide segment something joins from the side or meets at an angle. */
  private isWideJunction(building: PlacedBuilding): boolean {
    const { x, z } = building.position;
    const { w, d } = getEffectiveSize(building.type, building.orientation);
    const ew = (building.orientation ?? 'EW') === 'EW';
    for (let k = -1; k <= (ew ? d : w); k++) {
      const outside = k === -1 || k === (ew ? d : w);
      if (outside && this.at(ew ? x : x + k, ew ? z + k : z)) return true;
    }
    for (const side of [-1, 1]) {
      const next = this.at(ew ? x + side : x, ew ? z : z + side);
      if (next && isWide(next.type) && (next.building.orientation ?? 'EW') !== (building.orientation ?? 'EW')) return true;
    }
    return false;
  }

  /** Whether leaving a street tile on heading `d` runs into a junction. */
  private isJunction(tile: RoadTile, d: number): boolean {
    const next = this.at(tile.x + SIDES[d & 3][0], tile.z + SIDES[d & 3][1]);
    if (!next || next.type === BuildingType.ROAD_DIRT) return false;
    if (isWide(next.type) || isRoundabout(next.type)) return true;
    return this.links(next).filter(Boolean).length > 2;
  }

  /** Whether leaving a street tile on heading `d` enters a rail level crossing. */
  private isRailCrossingAhead(tile: RoadTile, d: number): boolean {
    const nx = tile.x + SIDES[d & 3][0];
    const nz = tile.z + SIDES[d & 3][1];
    return Boolean(this.at(nx, nz)) && this.railCells.has(`${nx},${nz}`);
  }

  private roundabout(building: PlacedBuilding): void {
    const { style } = this.o;
    const { x, z } = building.position;
    const { w, d } = getEffectiveSize(building.type);
    const cx = x + w / 2, cz = z + d / 2;
    const { radius, islandRadius: island, lanes } = getRoundaboutGeometry(building.type);
    const dirt = building.type === BuildingType.ROAD_ROUNDABOUT_DIRT;
    // Corners are cut back to a round kerb.
    for (let q = 0; !dirt && q < 4; q++) {
      const sx = q === 0 || q === 3 ? 1 : -1;
      const sz = q < 2 ? 1 : -1;
      const ox = cx + sx * radius, oz = cz + sz * radius;
      const inner: Point[] = arc(cx, cz, radius * 1.06, Math.atan2(sz, sx) - 0.42, Math.atan2(sz, sx) + 0.42);
      for (let i = 0; i + 1 < inner.length; i++) this.mesh.polygon([[ox, oz], inner[i], inner[i + 1]], WALK_Y, style.walk);
      this.mesh.walls(inner, 0, WALK_Y, style.kerb);
    }
    const surface = dirt ? style.dirt : this.roadColor(x, z);
    this.mesh.sector(cx, cz, radius, 0, Math.PI * 2, ROAD_Y, surface);
    // Carry each connected approach's full width to the circular carriageway.
    for (let offset = 0; offset < w; offset++) {
      if (this.at(x + offset, z - 1)) this.mesh.rect(x + offset, z, x + offset + 1, cz, ROAD_Y, surface);
      if (this.at(x + offset, z + d)) this.mesh.rect(x + offset, cz, x + offset + 1, z + d, ROAD_Y, surface);
      if (this.at(x - 1, z + offset)) this.mesh.rect(x, z + offset, cx, z + offset + 1, ROAD_Y, surface);
      if (this.at(x + w, z + offset)) this.mesh.rect(cx, z + offset, x + w, z + offset + 1, ROAD_Y, surface);
    }
    this.mesh.ring(cx, cz, island - 0.07, island, 0, Math.PI * 2, WALK_Y + 0.01, dirt ? style.dirt : style.walk);
    this.mesh.walls(arc(cx, cz, island, 0, Math.PI * 2), 0, WALK_Y + 0.01, style.kerb);
    this.mesh.sector(cx, cz, island - 0.06, 0, Math.PI * 2, WALK_Y + 0.005, style.lawn);
    if (!dirt) {
      const dashes = Math.round(radius * 16);
      for (let lane = 1; lane <= lanes; lane++) {
        const r = island + (radius * 0.95 - island) * lane / lanes;
        for (let i = 0; i < dashes; i++) {
          const a = (i / dashes) * Math.PI * 2;
          if (hasRoadMarkings(this.o.eraRules)) {
            this.mesh.ring(cx, cz, r, r + 0.025, a, a + Math.PI / dashes, PAINT_Y, style.paint);
          }
        }
      }
    }
  }

  // ── Surface detail ────────────────────────────────────────

  /** Soft wheel paths worn into each lane by traffic; the shader fades them at a distance. */
  private wear(axis: Axis, a0: number, a1: number, lanes: readonly number[], asphalt: number): void {
    const old = !hasRoadMarkings(this.o.eraRules);
    const strength = old ? 0.09 : 0.14;
    for (const lane of lanes) {
      for (const wheel of [-0.075, 0.075]) {
        const c = lane + wheel;
        const left = axis.point(a0, c - 0.022), right = axis.point(a0, c + 0.022);
        const dx = right[0] - left[0], dz = right[1] - left[1], len = Math.hypot(dx, dz) || 1;
        const across: Point = [dx / len, dz / len];
        const a = axis.point(a0, c), b = axis.point(a1, c);
        this.detail.wear([left, axis.point(a1, c - 0.022), b, a], WEAR_Y, asphalt,
          [0, 0, strength, strength], across);
        this.detail.wear([a, b, axis.point(a1, c + 0.022), right], WEAR_Y, asphalt,
          [strength, strength, 0, 0], across);
      }
    }
  }

  /** Gutters along the kerbs, and now and then a manhole, a drain or a patched repair. */
  private roadDetails(axis: Axis, x: number, z: number, half: number): void {
    const { style } = this.o;
    for (const side of [-1, 1]) {
      const c0 = side * (half - GUTTER), c1 = side * half;
      this.detail.polygon([axis.point(-0.5, c0), axis.point(0.5, c0), axis.point(0.5, c1), axis.point(-0.5, c1)], GUTTER_Y, shade(style.kerb, 1.04));
    }
    if (hash(x, z, 2) < 0.45) {
      // A storm drain grate in the gutter.
      const side = hash(x, z, 3) < 0.5 ? -1 : 1;
      const a = (hash(x, z, 4) - 0.5) * 0.6;
      const c0 = side * (half - GUTTER * 0.95), c1 = side * (half - 0.004);
      this.detail.polygon([axis.point(a - 0.05, c0), axis.point(a + 0.05, c0), axis.point(a + 0.05, c1), axis.point(a - 0.05, c1)], IRON_Y, 0x2b2d30);
      for (let i = -2; i <= 2; i++) {
        const s = a + i * 0.018;
        this.detail.polygon([axis.point(s - 0.003, c0), axis.point(s + 0.003, c0), axis.point(s + 0.003, c1), axis.point(s - 0.003, c1)], IRON_TOP_Y, 0x55585c);
      }
    }
    if (hash(x, z, 5) < 0.3) {
      // A manhole cover in the middle of a lane.
      const [mx, mz] = axis.point((hash(x, z, 6) - 0.5) * 0.6, (hash(x, z, 7) < 0.5 ? -1 : 1) * (half > 0.6 ? 0.75 : 0.25));
      this.detail.sector(mx, mz, 0.042, 0, Math.PI * 2, IRON_Y, 0x3c3e42);
      this.detail.ring(mx, mz, 0.03, 0.036, 0, Math.PI * 2, IRON_TOP_Y, 0x5c5f63);
    }
    if (hash(x, z, 8) < 0.22) {
      // A patched repair: a darker rectangle of fresher asphalt.
      const a = (hash(x, z, 9) - 0.5) * 0.5, c = (hash(x, z, 10) - 0.5) * half;
      const la = 0.08 + hash(x, z, 11) * 0.12, lc = 0.06 + hash(x, z, 12) * 0.1;
      this.detail.polygon([axis.point(a - la, c - lc), axis.point(a + la, c - lc), axis.point(a + la, c + lc), axis.point(a - la, c + lc)], PATCH_Y, shade(this.roadColor(x, z), 0.84));
    }
  }

  // ── Markings ──────────────────────────────────────────────

  private axis(x: number, z: number, d: number): Axis {
    const [dx, dz] = SIDES[d & 3];
    const [rx, rz] = SIDES[(d + 1) & 3];
    return { point: (along, across) => [x + dx * along + rx * across, z + dz * along + rz * across] };
  }

  private paint(axis: Axis, a0: number, a1: number, c0: number, c1: number, color: number): void {
    if (!hasRoadMarkings(this.o.eraRules)) return;
    this.mesh.polygon([axis.point(a0, c0), axis.point(a1, c0), axis.point(a1, c1), axis.point(a0, c1)], PAINT_Y, color);
  }

  /** Zebra crossing and stop bar at the end (`end` along the axis) of a road facing a junction. */
  private approach(axis: Axis, end: number, half: number, lanes: number): void {
    const { style, crossings } = this.o;
    if (crossings) {
      const stripes = lanes * 6;
      const pitch = (half * 2 - 0.12) / stripes;
      for (let i = 0; i < stripes; i++) {
        const c = -half + 0.06 + pitch * (i + 0.25);
        this.paint(axis, end - 0.24, end - 0.05, c, c + pitch * 0.5, style.paint);
      }
    }
    const bar = end - (crossings ? 0.33 : 0.12);
    this.paint(axis, bar - 0.035, bar, 0.05, half - 0.06, style.paint);
  }

  /** Stop bar and advance railroad crossbuck ('X') pavement markings before a level crossing. */
  private railApproach(axis: Axis, half: number, lanes: number): void {
    const { paint } = this.o.style;
    // Heavy white stop line where cars halt before the crossing gate
    this.paint(axis, 0.32, 0.365, 0.05, half - 0.06, paint);
    for (let l = 0; l < lanes; l++) {
      const lc = 0.25 + l * 0.5;
      // Twin transverse bars framing the RXR 'X' symbol in each approaching lane
      this.paint(axis, -0.16, -0.135, lc - 0.12, lc + 0.12, paint);
      this.paint(axis, 0.145, 0.17, lc - 0.12, lc + 0.12, paint);
      const t = 0.015;
      this.mesh.polygon(
        [
          axis.point(-0.1, lc - 0.1 - t),
          axis.point(0.11, lc + 0.1 - t),
          axis.point(0.11, lc + 0.1 + t),
          axis.point(-0.1, lc - 0.1 + t),
        ],
        PAINT_Y,
        paint,
      );
      this.mesh.polygon(
        [
          axis.point(-0.1, lc + 0.1 - t),
          axis.point(0.11, lc - 0.1 - t),
          axis.point(0.11, lc - 0.1 + t),
          axis.point(-0.1, lc + 0.1 + t),
        ],
        PAINT_Y,
        paint,
      );
    }
  }

  private arrow(axis: Axis, across: number, kind: 'straight' | 'left'): void {
    const { paint } = this.o.style;
    this.paint(axis, -0.2, 0.08, across - 0.018, across + 0.018, paint);
    if (kind === 'straight') {
      this.mesh.polygon([axis.point(0.24, across), axis.point(0.06, across - 0.07), axis.point(0.06, across + 0.07)], PAINT_Y, paint);
    } else {
      this.paint(axis, 0.05, 0.086, across - 0.1, across, paint);
      this.mesh.polygon([axis.point(0.068, across - 0.2), axis.point(-0.005, across - 0.08), axis.point(0.14, across - 0.08)], PAINT_Y, paint);
    }
  }

  // ── Sidewalks ─────────────────────────────────────────────

  private sidewalks(driveways: readonly DepotDriveway[]): void {
    const { style } = this.o;
    const cells = new Set<string>();
    for (const { x, z, type, building } of this.roads.values()) {
      if (building.freeformSegments || this.transitioned.has(building.id)) continue;
      if (!isPaved(type)) continue;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) cells.add(`${x + dx},${z + dz}`);
    }
    const paved = (x: number, z: number) => !this.at(x, z)?.building.freeformSegments && !this.transitioned.has(this.at(x, z)?.building.id ?? '') && isPaved(this.at(x, z)?.type);
    const bends = new Set<string>();
    for (const [key, tile] of this.roads) {
      if (tile.building.freeformSegments) continue;
      if (tile.type !== BuildingType.ROAD_STREET) continue;
      const links = this.links(tile);
      if (links.filter(Boolean).length === 2 && links[0] !== links[2]) bends.add(key);
    }
    const W = SIDEWALK;

    /** Returns the driveway or rail curb-cut interval [c0, c1] in cell-edge `across` coords, or null. */
    const cutOnSide = (x: number, z: number, d: number): { range: [number, number]; kind: 'driveway' | 'rail' } | null => {
      const [dx, dz] = SIDES[d];
      if (this.railCells.has(`${x},${z}`) && this.railCells.has(`${x + dx},${z + dz}`)) {
        return { range: [-0.29, 0.29], kind: 'rail' };
      }
      const cx = x + 0.5, cz = z + 0.5;
      const [rx, rz] = SIDES[(d + 1) & 3];
      for (const dw of driveways) {
        if (((dw.side + 2) & 3) !== d) continue;
        const along = (dw.mouthX - cx) * dx + (dw.mouthZ - cz) * dz;
        if (Math.abs(along - 0.5) > 0.05) continue;
        const across = (dw.mouthX - cx) * rx + (dw.mouthZ - cz) * rz;
        const c0 = across - DRIVEWAY_CUT_HALF;
        const c1 = across + DRIVEWAY_CUT_HALF;
        if (c1 > -0.5 + 1e-3 && c0 < 0.5 - 1e-3) return { range: [c0, c1], kind: 'driveway' };
      }
      return null;
    };

    const subtractCut = (u0: number, u1: number, cut: [number, number] | null): [number, number][] => {
      if (!cut || cut[1] <= u0 + 1e-4 || cut[0] >= u1 - 1e-4) return [[u0, u1]];
      const out: [number, number][] = [];
      if (cut[0] > u0 + 1e-4) out.push([u0, Math.min(u1, cut[0])]);
      if (cut[1] < u1 - 1e-4) out.push([Math.max(u0, cut[1]), u1]);
      return out;
    };

    for (const key of cells) {
      const [x, z] = key.split(',').map(Number);
      if (x < 0 || z < 0 || x >= this.gridSize || z >= this.gridSize || this.roads.has(key) || this.o.isWater?.(x, z)) continue;
      // Bends bring their own sidewalk; a lot only ever touches the outside of one.
      const side = SIDES.map(([dx, dz]) => {
        const rx = x + dx, rz = z + dz;
        return paved(rx, rz) && !bends.has(`${rx},${rz}`) && !isViaductAt(rx, rz) && !isTunnelAt(rx + 0.5, rz + 0.5);
      });
      const cutInfos = [0, 1, 2, 3].map(d => (side[d] ? cutOnSide(x, z, d) : null));
      const cuts = cutInfos.map(info => info?.range ?? null);
      const cx = x + 0.5, cz = z + 0.5;
      const top = WALK_Y;

      for (let d = 0; d < 4; d++) {
        if (!side[d]) continue;
        const axis = this.axis(cx, cz, d);
        const roadX = x + SIDES[d][0], roadZ = z + SIDES[d][1];
        const paving = this.walkColor(roadX, roadZ);
        const cutInfo = cutInfos[d];
        const cut = cuts[d];
        if (cut && cutInfo) {
          if (cutInfo.kind === 'driveway') {
            // Flush asphalt apron across the curb cut so vehicles enter the driveway smoothly.
            const a0 = Math.max(-0.5, cut[0]);
            const a1 = Math.min(0.5, cut[1]);
            this.mesh.polygon(
              [axis.point(0.5 - W, a0), axis.point(0.5, a0), axis.point(0.5, a1), axis.point(0.5 - W, a1)],
              ROAD_Y + 0.002, this.roadColor(roadX, roadZ),
            );
          } else {
            // Tactile yellow pedestrian warning strips where sidewalks stop at railroad tracks.
            for (const [t0, t1] of [[cut[0] - 0.032, cut[0] - 0.004], [cut[1] + 0.004, cut[1] + 0.032]] as const) {
              if (t0 >= -0.5 && t1 <= 0.5) {
                this.mesh.polygon(
                  [axis.point(0.5 - W, t0), axis.point(0.5, t0), axis.point(0.5, t1), axis.point(0.5 - W, t1)],
                  WALK_DETAIL_Y + 0.001, 0xfbc02d,
                );
              }
            }
          }
          if (cut[0] > -0.5 + 1e-4 && cut[0] < 0.5 - 1e-4) {
            this.mesh.wall(axis.point(0.5 - W, cut[0]), axis.point(0.5, cut[0]), 0, top, style.kerb);
          }
          if (cut[1] > -0.5 + 1e-4 && cut[1] < 0.5 - 1e-4) {
            this.mesh.wall(axis.point(0.5 - W, cut[1]), axis.point(0.5, cut[1]), 0, top, style.kerb);
          }
        }
        // Strip along this side (split around any driveway curb cut); corners are added below.
        for (const [u0, u1] of subtractCut(-0.5 + W, 0.5 - W, cut)) {
          this.mesh.polygon([axis.point(0.5 - W, u0), axis.point(0.5, u0), axis.point(0.5, u1), axis.point(0.5 - W, u1)], top, paving);
          this.mesh.wall(axis.point(0.5, u0), axis.point(0.5, u1), 0, top, style.kerb);
          this.mesh.wall(axis.point(0.5 - W, u0), axis.point(0.5 - W, u1), 0, top, paving);
          // A lighter kerb stone along the edge, and the joints between paving slabs.
          this.detail.polygon([axis.point(0.5 - 0.03, u0), axis.point(0.5, u0), axis.point(0.5, u1), axis.point(0.5 - 0.03, u1)], WALK_DETAIL_Y, shade(style.kerb, 1.12));
          for (let j = -0.5 + W + 0.12; j < 0.5 - W - 0.02; j += 0.12) {
            if (j - 0.004 < u0 || j + 0.004 > u1) continue;
            this.detail.polygon([axis.point(0.5 - W, j - 0.004), axis.point(0.5 - 0.03, j - 0.004), axis.point(0.5 - 0.03, j + 0.004), axis.point(0.5 - W, j + 0.004)], WALK_DETAIL_Y, shade(paving, 0.86));
          }
        }
      }

      for (let d = 0; d < 4; d++) {
        const e = (d + 1) & 3;
        const diagonal = paved(x + SIDES[d][0] + SIDES[e][0], z + SIDES[d][1] + SIDES[e][1]);
        // Streets only leave a bare diagonal at bends and dead ends, which have rings.
        const across = this.at(x + SIDES[d][0] + SIDES[e][0], z + SIDES[d][1] + SIDES[e][1])?.type;
        if (!side[d] && !side[e] && (!diagonal || across === BuildingType.ROAD_STREET)) continue;
        const axis = this.axis(cx, cz, d);
        if (side[d] && side[e] && diagonal) {
          // Street corner: a filleted kerb with asphalt in the cut.
          const [ix, iz] = axis.point(0.5 - W, 0.5 - W);
          const start = d * Math.PI / 2;
          const kerb = arc(ix, iz, W, start, start + Math.PI / 2);
          this.mesh.polygon([[ix, iz], ...kerb], top, this.walkColor(x + SIDES[d][0], z + SIDES[d][1]));
          this.mesh.walls(kerb, 0, top, style.kerb);
          this.mesh.polygon([axis.point(0.5 - W, 0.5 - W), axis.point(0.5, 0.5 - W), axis.point(0.5, 0.5), axis.point(0.5 - W, 0.5)], ROAD_Y, this.roadColor(x + SIDES[d][0], z + SIDES[d][1]));
        } else if (side[d] && !side[e] && cuts[d]) {
          for (const [u0, u1] of subtractCut(0.5 - W, 0.5, cuts[d])) {
            this.mesh.polygon([axis.point(0.5 - W, u0), axis.point(0.5, u0), axis.point(0.5, u1), axis.point(0.5 - W, u1)], top, this.walkColor(x + SIDES[d][0], z + SIDES[d][1]));
            this.mesh.wall(axis.point(0.5, u0), axis.point(0.5, u1), 0, top, style.kerb);
          }
        } else if (!side[d] && side[e] && cuts[e]) {
          const eAxis = this.axis(cx, cz, e);
          for (const [u0, u1] of subtractCut(-0.5, -0.5 + W, cuts[e])) {
            this.mesh.polygon([eAxis.point(0.5 - W, u0), eAxis.point(0.5, u0), eAxis.point(0.5, u1), eAxis.point(0.5 - W, u1)], top, this.walkColor(x + SIDES[e][0], z + SIDES[e][1]));
            eAxis && this.mesh.wall(eAxis.point(0.5, u0), eAxis.point(0.5, u1), 0, top, style.kerb);
          }
        } else {
          this.mesh.polygon([axis.point(0.5 - W, 0.5 - W), axis.point(0.5, 0.5 - W), axis.point(0.5, 0.5), axis.point(0.5 - W, 0.5)], top, style.walk);
          if (side[d]) this.mesh.wall(axis.point(0.5, 0.5 - W), axis.point(0.5, 0.5), 0, top, style.kerb);
          if (side[e]) this.mesh.wall(axis.point(0.5 - W, 0.5), axis.point(0.5, 0.5), 0, top, style.kerb);
        }
      }
    }
  }
}

/**
 * Height of the raised concrete slab a built downtown or industrial lot stands on,
 * undefined for any other lot. The slab stops at the sidewalk, which keeps WALK_Y.
 */
export function lotSlabY(b: Pick<PlacedBuilding, 'type' | 'density' | 'developmentLevel'>): number | undefined {
  if (!((b.developmentLevel ?? 0) > 0)) return undefined;
  if (b.type === BuildingType.ZONE_COMMERCIAL || (b.type === BuildingType.ZONE_RESIDENTIAL && b.density === ZoneDensity.HIGH)) return 0.05;
  if (b.type === BuildingType.ZONE_INDUSTRIAL) return 0.04;
  return undefined;
}

/**
 * A lot's slab at `y`, cut back from the sidewalk band along every paved side
 * (the same band ExploreWorld.onSidewalk walks on), with a step up at its edge.
 */
function raisedSlab(mesh: MeshBuilder, x: number, z: number, y: number, paved: (dx: number, dz: number) => boolean, color: number): void {
  const edges = [0, SIDEWALK, 1 - SIDEWALK, 1];
  const walk = (i: number, j: number) => {
    const dx = i - 1, dz = j - 1;
    return (dx !== 0 && paved(dx, 0)) || (dz !== 0 && paved(0, dz)) || (dx !== 0 && dz !== 0 && paved(dx, dz));
  };
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const x0 = x + edges[i], x1 = x + edges[i + 1], z0 = z + edges[j], z1 = z + edges[j + 1];
      // Under the sidewalk: a backing below it, so no gap shows where a bend leaves the band undrawn.
      if (walk(i, j)) {
        mesh.rect(x0, z0, x1, z1, 0.022, color);
        continue;
      }
      mesh.rect(x0, z0, x1, z1, y, color);
      if (i > 0 && walk(i - 1, j)) mesh.wall([x0, z0], [x0, z1], 0, y, color);
      if (i < 2 && walk(i + 1, j)) mesh.wall([x1, z0], [x1, z1], 0, y, color);
      if (j > 0 && walk(i, j - 1)) mesh.wall([x0, z0], [x1, z0], 0, y, color);
      if (j < 2 && walk(i, j + 1)) mesh.wall([x0, z1], [x1, z1], 0, y, color);
    }
  }
}

/** Ground cover of the lots themselves: plazas, lawns, yards, parks and parking asphalt (its bays span cells: see paintParkingLot). */
function addLots(mesh: MeshBuilder, buildings: readonly PlacedBuilding[], roads: RoadMap, style: CityStyle): void {
  const frontage = (x: number, z: number, d: number) => isPaved(roads.get(`${x + SIDES[d][0]},${z + SIDES[d][1]}`)?.type);
  for (const b of buildings) {
    if (b.parcel) continue;
    // Freeform-fronting developed lots bring their curved parcel surface with their building.
    if (isZone(b.type) && (b.developmentLevel ?? 0) > 0 && !b.farm) {
      let curvedNeighbourhood = false;
      for (let dx = -3; dx <= 3 && !curvedNeighbourhood; dx++) for (let dz = -3; dz <= 3; dz++) {
        if (roads.get(`${b.position.x + dx},${b.position.z + dz}`)?.building.freeformSegments) { curvedNeighbourhood = true; break; }
      }
      if (curvedNeighbourhood) continue;
    }
    // Pipes, cables, and rail tracks sit on their own surface layer: no concrete lot slab.
    if (b.farm || isCityWall(b.type) || isUtilityConduit(b.type) || isRailTrack(b.type)) continue;
    const { x, z } = b.position;
    const built = (b.developmentLevel ?? 0) > 0;
    if (b.type === BuildingType.PARK) {
      mesh.rect(x, z, x + 1, z + 1, 0.024, style.lawn);
      const path = [0, 1, 2, 3].map(d => frontage(x, z, d));
      for (let d = 0; d < 4; d++) {
        if (!path[d]) continue;
        const [dx, dz] = SIDES[d];
        mesh.rect(x + 0.5 + Math.min(0, dx) * 0.3 - 0.05, z + 0.5 + Math.min(0, dz) * 0.3 - 0.05,
          x + 0.5 + Math.max(0, dx) * 0.3 + 0.05, z + 0.5 + Math.max(0, dz) * 0.3 + 0.05, 0.03, style.walk);
      }
    } else if (b.type === BuildingType.PARKING) {
      mesh.rect(x, z, x + 1, z + 1, 0.03, style.asphalt);
    } else if (isRailStation(b.type)) {
      // Forecourt only: the station's track row is railway, drawn by the rail surface.
      const near = b.flipped ? 0 : 1;
      const far = 1 - near;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      if (b.orientation === 'NS') mesh.rect(x + near, z, x + w - far, z + d, 0.028, style.concrete);
      else mesh.rect(x, z + near, x + w, z + d - far, 0.028, style.concrete);
    } else if (!isRoad(b.type) && !isZone(b.type)) {
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      mesh.rect(x, z, x + w, z + d, 0.028, style.concrete);
    } else if (lotSlabY(b) !== undefined) {
      raisedSlab(mesh, x, z, lotSlabY(b)!, (dx, dz) => isPaved(roads.get(`${x + dx},${z + dz}`)?.type), style.concrete);
    } else if (built) {
      mesh.rect(x, z, x + 1, z + 1, 0.022, style.lawn);
    }
  }
}

/**
 * World-space procedural PBR surface for streets, sidewalks, concrete plazas and lawns:
 * - Asphalt gets fine mineral grain, subtle weathered patches, and low-roughness sheen
 *   so streets catch sky reflections at grazing angles.
 * - Sidewalks and plazas get concrete paving-slab joints, per-slab tonal variation, and grit.
 * - Lawns get soft organic mottling.
 * - At street level (StreetTextures) asphalt and paving also take the detail of
 *   photographed asphalt and concrete: cracks, patches, stains and their bumps.
 */
const roadWetness = { value: 0 };

/** Rain response for the existing street and pavement meshes. */
export function setRoadWetness(value: number): void { roadWetness.value = THREE.MathUtils.clamp(value, 0, 1); }

export function createRoadSurfaceMaterial(withWear = false): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  material.customProgramCacheKey = () => withWear ? 'cityzen-road-pbr-v3-wear' : 'cityzen-road-pbr-v3';
  const finishes = streetFinishes();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { streetDetail, roadWetness, snowCover },
      finishUniforms('roadAsphalt', finishes?.asphalt), finishUniforms('roadConcrete', finishes?.concrete));
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRoadWorldPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRoadWorldPos;
        float roadSurfaceRough;
        ${finishDeclarations('roadAsphalt')}
        ${finishDeclarations('roadConcrete')}
        ${STREET_FINISH_GLSL}
        uniform float roadWetness;
        uniform float snowCover;
        // How much of each photo this pixel takes, and what they give: set in color_fragment, used for the normal.
        float roadAsphaltShare, roadConcreteShare;
        Finish roadAsphaltFinish, roadConcreteFinish;
        FinishPlace roadAsphaltPlace, roadConcretePlace;
        float roadHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float roadNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), f.x),
            mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        roadSurfaceRough = 0.86;
        vec2 rp = vRoadWorldPos.xz;
        float luma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float maxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float minC = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float sat = (maxC - minC) / max(maxC, 0.001);

        // Asphalt: dark, low-saturation roadway
        float isAsphalt = (1.0 - smoothstep(0.11, 0.22, luma)) * (1.0 - smoothstep(0.18, 0.35, sat));
        // Concrete / sidewalks: mid-to-light neutral grey/beige, below bright white road paint
        float isConcrete = smoothstep(0.20, 0.30, luma) * (1.0 - smoothstep(0.62, 0.76, luma)) * (1.0 - smoothstep(0.22, 0.38, sat));
        // Grass / lawns: green-dominant
        float isLawn = smoothstep(0.04, 0.14, diffuseColor.g - max(diffuseColor.r, diffuseColor.b) * 0.92);

        if (isAsphalt > 0.01) {
          float fine = roadNoise(rp * 38.0);
          float med = roadNoise(rp * 9.5);
          float macro = roadNoise(rp * 1.9);
          float grain = (fine - 0.5) * 0.14 + (med - 0.5) * 0.10 + (macro - 0.5) * 0.08;
          diffuseColor.rgb *= 1.0 + grain * isAsphalt;
          // Sleek urban asphalt sheen: smoother patches catch cool sky reflections
          float asphaltRough = clamp(0.36 + med * 0.22 + (1.0 - macro) * 0.10, 0.30, 0.68);
          roadSurfaceRough = mix(roadSurfaceRough, asphaltRough, isAsphalt);
        }

        if (isConcrete > 0.01) {
          // Paving slab grid (~0.26 world-unit squares) with mortar joints and per-slab variation
          vec2 tileCoord = rp * 3.85;
          vec2 tileId = floor(tileCoord);
          vec2 tileF = fract(tileCoord);
          float edge = min(min(tileF.x, 1.0 - tileF.x), min(tileF.y, 1.0 - tileF.y));
          float fw = max(fwidth(tileCoord.x), fwidth(tileCoord.y));
          float joint = (1.0 - smoothstep(0.025, 0.055 + fw, edge)) * (1.0 - smoothstep(0.22, 0.45, fw));
          float slabTone = (roadHash(tileId) - 0.5) * 0.09;
          float grit = (roadNoise(rp * 26.0) - 0.5) * 0.08;
          diffuseColor.rgb *= mix(1.0, 1.0 + slabTone + grit - joint * 0.16, isConcrete);
          roadSurfaceRough = mix(roadSurfaceRough, clamp(0.72 + slabTone * 0.9 + joint * 0.2, 0.62, 0.94), isConcrete);
        }

        roadAsphaltShare = 0.0;
        roadConcreteShare = 0.0;
        roadAsphaltFinish = roadConcreteFinish = NO_FINISH;
        if (streetDetail > 0.5) {
          // About 3 m of street to a tile of the asphalt photo, and 2 m to the concrete one.
          // v runs against z so the maps' frame (x, -z, up) is right-handed.
          roadAsphaltPlace = finishPlace(vec2(rp.x, -rp.y) * 2.6);
          roadConcretePlace = finishPlace(vec2(rp.x, -rp.y) * 3.4);
          // isAsphalt's saturation test is measured in linear colour, where a blue-grey asphalt
          // (0x383d46) already reads as 0.35 saturated: the photo takes a looser one.
          roadAsphaltShare = (1.0 - smoothstep(0.11, 0.22, luma)) * (1.0 - smoothstep(0.45, 0.6, sat));
          roadConcreteShare = isConcrete;
          // each pixel reads only the photo it shows
          if (roadAsphaltShare > 0.0) roadAsphaltFinish = finishAt(roadAsphaltColor, roadAsphaltNormal, roadAsphaltRough, roadAsphaltPlace, true);
          if (roadConcreteShare > 0.0) roadConcreteFinish = finishAt(roadConcreteColor, roadConcreteNormal, roadConcreteRough, roadConcretePlace, true);
          // The photo is a soft one: its cracks and patches drawn a little stronger.
          diffuseColor.rgb *= mix(vec3(1.0), pow(roadAsphaltFinish.detail, vec3(1.5)), roadAsphaltShare);
          // Only the concrete's light and dark: its own stains would tint every pavement.
          float concreteLight = dot(roadConcreteFinish.detail, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb *= mix(1.0, mix(1.0, concreteLight, 0.7), isConcrete);
          roadSurfaceRough = mix(roadSurfaceRough, mix(0.5, 0.95, roadAsphaltFinish.rough), roadAsphaltShare);
          roadSurfaceRough = mix(roadSurfaceRough, mix(0.6, 1.0, roadConcreteFinish.rough), isConcrete);
        }

        if (isLawn > 0.01) {
          float mottle = (roadNoise(rp * 6.5) - 0.5) * 0.14 + (roadNoise(rp * 22.0) - 0.5) * 0.09;
          diffuseColor.rgb *= 1.0 + mottle * isLawn;
          roadSurfaceRough = mix(roadSurfaceRough, 0.95, isLawn);
          // Streets are kept clear of snow; lawns are not.
          diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_GLSL}, snowCover * isLawn * 0.92);
        }
        float rainFilm = roadWetness * (1.0 - isLawn) * (1.0 - smoothstep(0.72, 0.86, luma));
        diffuseColor.rgb *= 1.0 - rainFilm * (0.17 + 0.05 * isAsphalt);
        roadSurfaceRough = mix(roadSurfaceRough, mix(0.34, 0.58, isConcrete), rainFilm);
        ${withWear ? `
          {
            // How much ground one pixel covers across the wheel track.
            vec2 wearAcross = vRoadWear.yz;
            float wearFootprint = abs(dot(dFdx(rp), wearAcross)) + abs(dot(dFdy(rp), wearAcross));
            float wearPixels = ${(CELL_SIZE * 0.044).toFixed(6)} / max(wearFootprint, 0.000001);
            float wearFade = smoothstep(3.0, 10.0, wearPixels);
            // Uneven wear breaks up continuous lines without changing the road beneath.
            float wearVariation = 0.55 + 0.45 * roadNoise(rp / ${CELL_SIZE.toFixed(6)} * 5.0);
            diffuseColor.rgb *= 1.0 - vRoadWear.x * wearFade * wearVariation;
          }
          ` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = roadSurfaceRough;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (streetDetail > 0.5) {
          if (roadAsphaltShare > 0.0) normal = normalize(mix(normal, finishNormal(normal, roadAsphaltPlace, roadAsphaltFinish.normal), roadAsphaltShare));
          if (roadConcreteShare > 0.0) normal = normalize(mix(normal, finishNormal(normal, roadConcretePlace, roadConcreteFinish.normal), roadConcreteShare));
        }`);
    if (withWear) {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
          attribute vec3 roadWear;
          varying vec3 vRoadWear;`);
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vRoadWear = roadWear;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vRoadWear;`);
    }
  };
  return material;
}

export function createRoadSurface(
  buildings: readonly PlacedBuilding[], roads: RoadMap, gridSize: number, options: RoadSurfaceOptions,
): THREE.Mesh {
  return new RoadSurface().build(buildings, roads, gridSize, options);
}

const SURFACE_ATTRIBUTES = ['position', 'normal', 'color'] as const;
const DETAIL_ATTRIBUTES = [...SURFACE_ATTRIBUTES, 'roadWear'] as const;
/** The values of each of SURFACE_ATTRIBUTES, for one part of the surface as it lies on the ground. */
type SurfacePiece = readonly Float32Array[];
/** One part of the town's surface as laid, and its fine detail (see RoadSurfaceBuilder.detail). */
interface LaidPiece { surface: SurfacePiece; detail: SurfacePiece }

/** Cells across a patch of fine detail, shown or hidden together. */
const DETAIL_CHUNK = 8;

/** A patch of the fine detail, drawn only while the camera is near enough to make it out. */
interface DetailChunk {
  mesh: THREE.Mesh;
  box: THREE.Box3;
  level: DetailLevel;
}

/**
 * Builds one town's surface again and again as it grows. Laying it over hills is
 * slow, so the street network and every lot are kept as they were laid, and only
 * the ones that have changed since are done again.
 */
export class RoadSurface {
  private pieces = new Map<string, LaidPiece>();
  private ground: HeightField | null = null;
  private style: CityStyle | null = null;
  /** The fine detail of the surface last built, in patches that are children of it. */
  private chunks: DetailChunk[] = [];
  private view = new ViewScale();

  build(buildings: readonly PlacedBuilding[], roads: RoadMap, gridSize: number, options: RoadSurfaceOptions): THREE.Mesh {
    // Streets stand on the bridge decks and their ramps; lots keep to the ground beneath.
    const streetGround = getGround();
    const lotGround = isDeckGround(streetGround) ? streetGround.base : streetGround;
    if (this.ground !== lotGround || this.style !== options.style) this.clear();
    this.ground = lotGround;
    this.style = options.style;
    const before = this.pieces;
    this.pieces = new Map();
    const keep = (key: string, draw: () => MeshBuilder | readonly [MeshBuilder, MeshBuilder], ground = lotGround) => {
      if (this.pieces.has(key)) return;
      const kept = before.get(key);
      if (kept) {
        this.pieces.set(key, kept);
        return;
      }
      const drawn = draw();
      const [surface, detail] = drawn instanceof MeshBuilder ? [drawn, null] : drawn;
      this.pieces.set(key, { surface: layOnGround(surface, ground), detail: detail ? layOnGround(detail, ground, true) : NO_DETAIL });
    };

    // The decks depend on the water as well as the roads.
    const romanRoads = !hasRoadMarkings(options.eraRules);
    let streets = `${gridSize}:${options.crossings}:${romanRoads ? 'roman' : 'modern'}:${streetGround === lotGround ? '' : 'deck'}`;
    for (const b of buildings) {
      if (isRoad(b.type) || isRoadDrivable(b.type) || isRailTrack(b.type) || isFleetBuilding(b.type)) streets += `;${footprintKey(b)}:${freeformTransportKey(b)}`;
    }
    const parking = hasParkingStructure() ? [] : layoutParkingLots(buildings, roads);
    const entrances = parking.flatMap(lot => lot.entrances);
    for (const { mouthX, mouthZ, side } of entrances) streets += `;entrance:${mouthX},${mouthZ},${side}`;
    keep(streets, () => {
      const builder = new RoadSurfaceBuilder(roads, gridSize, options);
      builder.build(buildings, entrances);
      return [builder.mesh, builder.detail] as const;
    }, streetGround);
    for (const b of buildings) {
      // Everything addLots draws a lot from: the lot itself, and which of the cells around it are paved.
      let lot = `${footprintKey(b)},${b.flipped ? 1 : 0},${b.density ?? ''},${b.developmentLevel ? 1 : 0},`;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) lot += isPaved(roads.get(`${b.position.x + dx},${b.position.z + dz}`)?.type) ? 1 : 0;
      }
      keep(lot, () => {
        const mesh = new MeshBuilder();
        addLots(mesh, [b], roads, options.style);
        return mesh;
      });
    }
    for (const { bays, borders, entrances } of parking) {
      keep(`parking:${JSON.stringify([bays, borders, entrances])}`, () => {
        const mesh = new MeshBuilder();
        paintParkingLot(mesh, { bays, borders, entrances }, options.style);
        return mesh;
      });
    }

    const material = createRoadSurfaceMaterial();
    const mesh = new THREE.Mesh(joinPieces([...this.pieces.values()].map(piece => piece.surface)), material);
    mesh.name = 'road-surface';
    mesh.receiveShadow = true;
    // Wheel wear is a colour on the road, not a raised object. Keep its depth out
    // of the buffer so screen-space ambient occlusion does not draw dark lines
    // along every track. Draw it after the opaque road and the other details,
    // still testing depth so anything above it hides it.
    const wearMaterial = createRoadSurfaceMaterial(true);
    wearMaterial.depthWrite = false;
    this.chunks = chunkDetail([...this.pieces.values()].map(piece => piece.detail)).map(geometry => {
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!.clone();
      const [details, wearGeometry] = splitWear(geometry);
      geometry.dispose();
      const chunk = new THREE.Mesh(details, material);
      chunk.name = 'road-details';
      chunk.receiveShadow = true;
      chunk.visible = false;
      mesh.add(chunk);
      if (wearGeometry.getAttribute('position').count > 0) {
        const wear = new THREE.Mesh(wearGeometry, wearMaterial);
        wear.name = 'road-wear';
        wear.receiveShadow = true;
        wear.renderOrder = 0.5;
        chunk.add(wear);
      }
      return { mesh: chunk, box, level: 2 };
    });
    return mesh;
  }

  /**
   * The surface's solid fine detail, in patches that are children of the mesh `build` returned. Wheel wear is left
   * out: it is see-through, so lamplight laid on it as well as on the road below would show as bright stripes.
   */
  detailMeshes(): THREE.Mesh[] {
    return this.chunks.map(chunk => chunk.mesh);
  }

  /**
   * Call before drawing each frame: shows the fine detail only where a cell is
   * large enough on screen to make it out (DetailLevels' level 0). From further,
   * its pieces would be slivers smaller than a pixel, slow to draw for nothing.
   * `hide` leaves all of it out, as for a town far off.
   */
  prepareDraw(camera: THREE.Camera, hide = false): void {
    const space = this.chunks[0]?.mesh.parent;
    if (!space) return;
    if (!hide) this.view.set(camera, space);
    for (const chunk of this.chunks) {
      if (!hide) chunk.level = detailFor(this.view.spanNear(CELL_SIZE, chunk.box), chunk.level);
      chunk.mesh.visible = !hide && chunk.level === 0;
    }
  }

  clear(): void {
    this.pieces = new Map();
    this.chunks = [];
  }
}

/** Pieces of surface as one geometry. */
function joinPieces(pieces: readonly SurfacePiece[], attributes: readonly string[] = SURFACE_ATTRIBUTES): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  attributes.forEach((name, i) => {
    let length = 0;
    for (const piece of pieces) length += piece[i].length;
    const values = new Float32Array(length);
    let at = 0;
    for (const piece of pieces) {
      values.set(piece[i], at);
      at += piece[i].length;
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(values, 3));
  });
  geometry.computeBoundingSphere();
  return geometry;
}

/** Fine detail, sorted into patches DETAIL_CHUNK cells across by where each triangle lies. */
function chunkDetail(pieces: readonly SurfacePiece[]): THREE.BufferGeometry[] {
  const chunks = new Map<number, number[][]>();
  for (const piece of pieces) {
    const [positions] = piece;
    for (let t = 0; t < positions.length; t += 9) {
      const x = (positions[t] + positions[t + 3] + positions[t + 6]) / 3 / CELL_SIZE;
      const z = (positions[t + 2] + positions[t + 5] + positions[t + 8]) / 3 / CELL_SIZE;
      const key = Math.floor(x / DETAIL_CHUNK) * 4096 + Math.floor(z / DETAIL_CHUNK);
      let chunk = chunks.get(key);
      if (!chunk) chunks.set(key, chunk = DETAIL_ATTRIBUTES.map(() => []));
      DETAIL_ATTRIBUTES.forEach((_, i) => {
        for (let k = 0; k < 9; k++) chunk[i].push(piece[i][t + k]);
      });
    }
  }
  return [...chunks.values()].map(chunk => joinPieces([chunk.map(values => Float32Array.from(values))], DETAIL_ATTRIBUTES));
}

const footprintKey = (b: PlacedBuilding) => `${b.type},${b.position.x},${b.position.z},${b.orientation ?? ''},${b.freeformSegments ? 'freeform' : 'tile'}`;

const NOTHING: SurfacePiece = SURFACE_ATTRIBUTES.map(() => new Float32Array(0));

const NO_DETAIL: SurfacePiece = DETAIL_ATTRIBUTES.map(() => new Float32Array(0));

function layOnGround(mesh: MeshBuilder, ground: HeightField | null, detailed = false): SurfacePiece {
  const flat = mesh.build();
  const attributes: readonly string[] = detailed ? DETAIL_ATTRIBUTES : SURFACE_ATTRIBUTES;
  if (!flat.getAttribute('position').count) return detailed ? NO_DETAIL : NOTHING;
  flat.scale(CELL_SIZE, CELL_SIZE, CELL_SIZE);
  const laid = drapeGeometry(flat, ground);
  return attributes.map(name => {
    const attribute = laid.getAttribute(name);
    if (attribute) return attribute.array as Float32Array;
    return new Float32Array(laid.getAttribute('position').count * 3);
  });
}

/** Separate wheel wear from the other fine details of one patch. */
function splitWear(geometry: THREE.BufferGeometry): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const wear = geometry.getAttribute('roadWear');
  const count = geometry.getAttribute('position').count;
  let wearCount = 0;
  const isWear = new Uint8Array(count / 3);
  for (let t = 0; t < count; t += 3) {
    if (wear && (wear.getY(t) !== 0 || wear.getZ(t) !== 0)) {
      isWear[t / 3] = 1;
      wearCount += 3;
    }
  }
  const build = (surface: boolean): THREE.BufferGeometry => {
    const size = surface ? wearCount : count - wearCount;
    const out = new THREE.BufferGeometry();
    for (const name of surface ? DETAIL_ATTRIBUTES : SURFACE_ATTRIBUTES) {
      const source = geometry.getAttribute(name).array as Float32Array;
      const values = new Float32Array(size * 3);
      let at = 0;
      for (let t = 0; t < count; t += 3) {
        if ((isWear[t / 3] === 1) !== surface) continue;
        values.set(source.subarray(t * 3, t * 3 + 9), at);
        at += 9;
      }
      out.setAttribute(name, new THREE.BufferAttribute(values, 3));
    }
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
  };
  return [build(false), build(true)];
}
