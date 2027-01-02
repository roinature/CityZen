/**
 * Pure OpenStreetMap (Overpass JSON) + optional elevation lattice -> CityZen CityState converter.
 * No DOM, no MapLibre, no network: safe to unit-test with small fixtures and lazy-loaded only
 * during real-city import. The resulting CityState is a normal offline-playable CityZen town save.
 *
 * Street alignment & geometry:
 * 1. Computes the city's dominant street bearing (length-weighted histogram mod 90°) and rotates
 *    the square import frame so the dominant street grid aligns with CityZen's X/Z axes.
 * 2. Roads within ~9° of a cardinal axis become normal tiled roads.
 * 3. Diagonal and curved roads (and diagonal/curved surface rail) are simplified with
 *    Douglas–Peucker, snapped at junctions, and converted to CityZen freeform transport via
 *    planFreeformTransport() so cars, trains, junctions and surfaces are smooth.
 * 4. Buildings and zones near freeform streets are adapted to angled RoadParcel lots via
 *    planExistingRoadLots().
 */
import {
  BUILDING_DEFS,
  BuildingType,
  CELL_METRES,
  DEFAULT_GRID_SIZE,
  MAX_TOWN_GRID_SIZE,
  nearestTownGridSize,
  normalizeTownGridSize,
  INITIAL_RESOURCES,
  SCULPT_MAX_DELTA,
  SCULPT_MIN_DELTA,
  SCULPT_QUANT_SCALE,
  SCULPT_SUBDIVISIONS,
  UNITS_PER_METRE,
  ZoneDensity,
  clearGridBuilding,
  createEmptyGrid,
  normalizeGeoAnchor,
  normalizeGridSlots,
  planExistingRoadLots,
  planFreeformTransport,
  sculptSideCount,
  setGridBuilding,
  smoothTransportStroke,
  streetHash,
  type CityState,
  type Grid,
  type PlacedBuilding,
  type Position,
  type TerrainEdits,
} from '@cityzen/shared';
import type { GeoBounds } from './realMapModel.js';

/** CityZen's 64x64 grid at 12 m/cell is 768 m x 768 m. */
export const IDEAL_IMPORT_SPAN_METRES = 768;
/** Smallest importable span per axis (at least ~10 cells wide). */
export const MIN_IMPORT_SPAN_METRES = 120;
/** Largest importable span per axis (256 cells at 12 m/cell = 3072 m). */
export const MAX_IMPORT_SPAN_METRES = MAX_TOWN_GRID_SIZE * CELL_METRES;

/** Exact true-scale span in metres for a town grid size at 12 m/cell. */
export function idealSpanForGridSize(gridSize: number): number {
  return normalizeTownGridSize(gridSize) * CELL_METRES;
}

export const OSM_ATTRIBUTION_CREDIT = '© OpenStreetMap contributors';
export const MAPZEN_ELEVATION_CREDIT = 'Elevation: USGS and NOAA via Mapzen Terrain Tiles';

/** Depressed terrain delta (world units) for imported water cells (below WATER_FLOOD_THRESHOLD = -0.08). */
const WATER_BED_DELTA = -0.6;

/** Roads within this angle (degrees) of CityZen's X or Z axis become normal tiled roads. */
export const AXIS_ALIGNED_THRESHOLD_DEG = 9;
/** Douglas–Peucker simplification tolerance in grid cells (~2.2 m at 12 m/cell). */
const SIMPLIFY_EPSILON_CELLS = 0.18;
/** Distance in cells within which nearby freeform endpoints snap to each other or to tiled roads. */
const JUNCTION_SNAP_CELLS = 0.45;

export interface OsmNodeElement {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

export interface OsmWayElement {
  type: 'way';
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
}

export interface OsmRelationMember {
  type: 'node' | 'way' | 'relation';
  ref: number;
  role: string;
}

export interface OsmRelationElement {
  type: 'relation';
  id: number;
  members?: OsmRelationMember[];
  tags?: Record<string, string>;
}

export type OsmElement = OsmNodeElement | OsmWayElement | OsmRelationElement;

export interface OverpassResponse {
  elements: OsmElement[];
}

export interface BoundsMetrics {
  centerLat: number;
  centerLon: number;
  widthMetres: number;
  heightMetres: number;
  maxSpanMetres: number;
  minSpanMetres: number;
}

export type BoundsValidation =
  | { ok: true; metrics: BoundsMetrics }
  | { ok: false; code: 'INVALID_BOUNDS' | 'AREA_TOO_SMALL' | 'AREA_TOO_LARGE'; message: string; metrics?: BoundsMetrics };

const METRES_PER_DEG_LAT = 111_320;

export function measureBounds(bounds: GeoBounds): BoundsMetrics {
  const centerLat = (bounds.south + bounds.north) / 2;
  const centerLon = (bounds.west + bounds.east) / 2;
  const cosLat = Math.max(0.05, Math.cos((centerLat * Math.PI) / 180));
  const heightMetres = Math.abs(bounds.north - bounds.south) * METRES_PER_DEG_LAT;
  const widthMetres = Math.abs(bounds.east - bounds.west) * METRES_PER_DEG_LAT * cosLat;
  return {
    centerLat,
    centerLon,
    widthMetres,
    heightMetres,
    maxSpanMetres: Math.max(widthMetres, heightMetres),
    minSpanMetres: Math.min(widthMetres, heightMetres),
  };
}

export function formatDistance(metres: number): string {
  if (!Number.isFinite(metres)) return '—';
  if (metres >= 1000) return `${(metres / 1000).toFixed(2)} km`;
  return `${Math.round(metres)} m`;
}

export function validateImportBounds(bounds: GeoBounds): BoundsValidation {
  if (
    !bounds ||
    !Number.isFinite(bounds.west) ||
    !Number.isFinite(bounds.south) ||
    !Number.isFinite(bounds.east) ||
    !Number.isFinite(bounds.north) ||
    bounds.east <= bounds.west ||
    bounds.north <= bounds.south
  ) {
    return { ok: false, code: 'INVALID_BOUNDS', message: 'Invalid map area. Pan to a valid location and try again.' };
  }
  const metrics = measureBounds(bounds);
  if (!normalizeGeoAnchor({ lat: metrics.centerLat, lon: metrics.centerLon })) {
    return { ok: false, code: 'INVALID_BOUNDS', message: 'Selected area is outside valid Earth coordinates.' };
  }
  if (metrics.maxSpanMetres > MAX_IMPORT_SPAN_METRES) {
    return {
      ok: false,
      code: 'AREA_TOO_LARGE',
      metrics,
      message: `Area is too large (${formatDistance(metrics.widthMetres)} × ${formatDistance(metrics.heightMetres)}). Zoom in to at most ${formatDistance(MAX_IMPORT_SPAN_METRES)} per side (ideal town size is ~${IDEAL_IMPORT_SPAN_METRES} m).`,
    };
  }
  if (metrics.minSpanMetres < MIN_IMPORT_SPAN_METRES) {
    return {
      ok: false,
      code: 'AREA_TOO_SMALL',
      metrics,
      message: `Area is too small (${formatDistance(metrics.widthMetres)} × ${formatDistance(metrics.heightMetres)}). Zoom out to at least ${MIN_IMPORT_SPAN_METRES} m per side.`,
    };
  }
  return { ok: true, metrics };
}

/**
 * Computes a square GeoBounds centered on the given bounds with side length clamped to
 * the viewport's smaller dimension (or targetSpanMetres when provided).
 */
export function squareBoundsAroundCenter(bounds: GeoBounds, targetSpanMetres?: number): GeoBounds {
  const m = measureBounds(bounds);
  const span = targetSpanMetres ?? Math.min(m.widthMetres, m.heightMetres);
  const cosLat = Math.max(0.05, Math.cos((m.centerLat * Math.PI) / 180));
  const halfLat = span / (2 * METRES_PER_DEG_LAT);
  const halfLon = span / (2 * METRES_PER_DEG_LAT * cosLat);
  return {
    west: Math.max(-180, m.centerLon - halfLon),
    east: Math.min(180, m.centerLon + halfLon),
    south: Math.max(-85, m.centerLat - halfLat),
    north: Math.min(85, m.centerLat + halfLat),
  };
}

/**
 * Returns the 5-point GeoJSON [lon, lat] ring of the square import frame rotated by rotationDeg
 * (in degrees, matching computeDominantBearingDeg).
 */
export function rotatedBoundsRing(bounds: GeoBounds, rotationDeg = 0): Array<[number, number]> {
  const m = measureBounds(bounds);
  const halfW = m.widthMetres / 2;
  const halfH = m.heightMetres / 2;
  const cosLat = Math.max(0.05, Math.cos((m.centerLat * Math.PI) / 180));
  const rad = (rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const corners: Array<[number, number]> = [
    [-halfW, halfH],
    [halfW, halfH],
    [halfW, -halfH],
    [-halfW, -halfH],
    [-halfW, halfH],
  ];
  return corners.map(([rx, rz]) => {
    // Inverse of projector rotation (-rad) is +rad:
    const dxM = rx * cosR - rz * sinR;
    const dzM = rx * sinR + rz * cosR;
    const lon = m.centerLon + dxM / (METRES_PER_DEG_LAT * cosLat);
    const lat = m.centerLat - dzM / METRES_PER_DEG_LAT;
    return [lon, lat];
  });
}

export interface OsmImportSummary {
  roads: number;
  tiledRoads: number;
  freeformRoads: number;
  rails: number;
  freeformRails: number;
  buildings: number;
  roadParcels: number;
  civicBuildings: number;
  parks: number;
  waterCells: number;
  rotationDeg: number;
  elevationApplied: boolean;
  elevationRangeMetres: number;
}

export interface ConvertOsmOptions {
  bounds: GeoBounds;
  overpass: OverpassResponse;
  cityName: string;
  cityId: string;
  ownerId: string;
  /** Optional dense elevation grid in metres, size (gridSize * SCULPT_SUBDIVISIONS + 1)^2, row-major (iz * side + ix). */
  elevationMetres?: Float32Array | null;
  /** Optional explicit rotation override in degrees (otherwise auto-detected from dominant street bearing). */
  rotationDeg?: number;
  /** Optional target grid size (32..256). Defaults to 64 when omitted. */
  gridSize?: number;
  /** Optional ISO 639-1 language code (e.g. 'he', 'en') for selecting OSM name:<lang> tags. */
  preferredLang?: string;
  now?: number;
}

export interface ConvertOsmResult {
  city: CityState;
  summary: OsmImportSummary;
}

interface Pt {
  x: number;
  z: number;
}

/**
 * Computes the dominant street grid bearing in degrees within [-45, +45] using a
 * length-weighted circular histogram of OSM road segment bearings modulo 90°.
 * Rotating the projected coordinates by -rotationDeg aligns the dominant street grid
 * with CityZen's X/Z axes.
 */
export function computeDominantBearingDeg(overpass: OverpassResponse, bounds: GeoBounds): number {
  const m = measureBounds(bounds);
  const cosLat = Math.max(0.05, Math.cos((m.centerLat * Math.PI) / 180));
  const nodes = new Map<number, OsmNodeElement>();
  const ways: OsmWayElement[] = [];

  for (const el of overpass.elements ?? []) {
    if (el.type === 'node') nodes.set(el.id, el);
    else if (el.type === 'way' && el.tags && classifyRoad(el.tags)) ways.push(el);
  }

  const bins = new Float64Array(90);
  let totalWeight = 0;

  for (const way of ways) {
    // Primary/secondary/tertiary/residential roads define the city grid; slightly down-weight dirt/service
    const rType = classifyRoad(way.tags!);
    const weightScale = rType === BuildingType.ROAD_DIRT ? 0.35 : 1.0;
    for (let i = 0; i < way.nodes.length - 1; i++) {
      const a = nodes.get(way.nodes[i]);
      const b = nodes.get(way.nodes[i + 1]);
      if (!a || !b) continue;
      const dxM = (b.lon - a.lon) * METRES_PER_DEG_LAT * cosLat;
      const dzM = -(b.lat - a.lat) * METRES_PER_DEG_LAT;
      const len = Math.hypot(dxM, dzM);
      if (len < 2) continue;
      const deg = (((Math.atan2(dzM, dxM) * 180) / Math.PI) % 90 + 90) % 90;
      const bin = Math.floor(deg) % 90;
      const w = len * weightScale;
      // Smooth across neighbouring 1° bins so near-boundary bearings don't split a peak
      bins[(bin + 89) % 90] += w * 0.25;
      bins[bin] += w * 0.5;
      bins[(bin + 1) % 90] += w * 0.25;
      totalWeight += w;
    }
  }

  if (totalWeight < 20) return 0;

  let peakBin = 0;
  let peakVal = -1;
  for (let i = 0; i < 90; i++) {
    if (bins[i] > peakVal) {
      peakVal = bins[i];
      peakBin = i;
    }
  }

  // Refine with circular mean around peakBin ± 4° (mapping 90° period -> 360° circle)
  let sumSin = 0;
  let sumCos = 0;
  for (let offset = -4; offset <= 4; offset++) {
    const idx = (peakBin + offset + 90) % 90;
    const rad4 = ((idx + 0.5) * 4 * Math.PI) / 180;
    sumSin += bins[idx] * Math.sin(rad4);
    sumCos += bins[idx] * Math.cos(rad4);
  }
  const refined = (((Math.atan2(sumSin, sumCos) * 180) / Math.PI / 4) % 90 + 90) % 90;
  const signed = refined > 45 ? refined - 90 : refined;
  // Snap tiny rotations (< 1.2°) to 0 so already-aligned north-up grids stay crisp
  if (Math.abs(signed) < 1.2) return 0;
  return Math.round(signed * 10) / 10;
}

function createProjector(bounds: GeoBounds, gridSize: number, rotationDeg = 0) {
  const m = measureBounds(bounds);
  const spanM = Math.max(m.widthMetres, m.heightMetres, 1);
  const cosLat = Math.max(0.05, Math.cos((m.centerLat * Math.PI) / 180));
  const halfGrid = gridSize / 2;
  const scale = gridSize / spanM;
  const rad = -(rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  return (lat: number, lon: number): Pt => {
    const dxM = (lon - m.centerLon) * METRES_PER_DEG_LAT * cosLat;
    // CityZen: North is -z, South is +z
    const dzM = -(lat - m.centerLat) * METRES_PER_DEG_LAT;
    const rx = dxM * cosR - dzM * sinR;
    const rz = dxM * sinR + dzM * cosR;
    return {
      x: halfGrid + rx * scale,
      z: halfGrid + rz * scale,
    };
  };
}

function isClosedWay(nodes: readonly number[]): boolean {
  return nodes.length >= 4 && nodes[0] === nodes[nodes.length - 1];
}

function inGrid(x: number, z: number, n: number): boolean {
  return x >= 0 && x < n && z >= 0 && z < n;
}

/** Douglas–Peucker polyline simplification in cell coordinates. */
export function simplifyPolyline(points: readonly Pt[], epsilon = SIMPLIFY_EPSILON_CELLS): Pt[] {
  if (points.length <= 2) return points.map(p => ({ ...p }));
  const a = points[0];
  const b = points[points.length - 1];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;

  let maxDist = 0;
  let maxIdx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    let dist: number;
    if (lenSq < 1e-9) {
      dist = Math.hypot(p.x - a.x, p.z - a.z);
    } else {
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
      dist = Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
    }
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPolyline(points.slice(0, maxIdx + 1), epsilon);
    const right = simplifyPolyline(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [{ ...a }, { ...b }];
}

/**
 * Clips a polyline to the box [min, max] x [min, max], splitting it into 0 or more
 * contiguous sub-polylines whenever it leaves and re-enters the grid.
 */
function clipPolylineToBox(points: readonly Pt[], min: number, max: number): Pt[][] {
  if (points.length < 2) return [];
  const clipSeg = (a: Pt, b: Pt): [Pt, Pt] | null => {
    let t0 = 0;
    let t1 = 1;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const checks: Array<[number, number]> = [
      [-dx, a.x - min],
      [dx, max - a.x],
      [-dz, a.z - min],
      [dz, max - a.z],
    ];
    for (const [p, q] of checks) {
      if (Math.abs(p) < 1e-9) {
        if (q < 0) return null;
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) return null;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return null;
          if (r < t1) t1 = r;
        }
      }
    }
    if (t1 <= t0 + 1e-6) return null;
    return [
      { x: a.x + t0 * dx, z: a.z + t0 * dz },
      { x: a.x + t1 * dx, z: a.z + t1 * dz },
    ];
  };

  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const seg = clipSeg(points[i], points[i + 1]);
    if (!seg) {
      if (cur.length >= 2) runs.push(cur);
      cur = [];
      continue;
    }
    const [p0, p1] = seg;
    if (cur.length === 0) {
      cur.push(p0, p1);
    } else {
      const last = cur[cur.length - 1];
      if (Math.hypot(last.x - p0.x, last.z - p0.z) < 1e-3) {
        cur.push(p1);
      } else {
        if (cur.length >= 2) runs.push(cur);
        cur = [p0, p1];
      }
    }
  }
  if (cur.length >= 2) runs.push(cur);
  return runs;
}

/**
 * Returns true if the polyline is closely aligned with CityZen's cardinal X/Z axes
 * (so it maps cleanly to tiled roads without staircasing).
 */
export function isAxisAlignedPolyline(points: readonly Pt[], thresholdDeg = AXIS_ALIGNED_THRESHOLD_DEG): boolean {
  if (points.length < 2) return true;
  let totalLen = 0;
  let weightedDev = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = Math.abs(points[i + 1].x - points[i].x);
    const dz = Math.abs(points[i + 1].z - points[i].z);
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const angle = (Math.atan2(dz, dx) * 180) / Math.PI; // 0..90
    const dev = Math.min(angle, 90 - angle); // 0..45
    // Any substantial diagonal segment forces freeform so it doesn't turn into a staircase
    if (len >= 1.2 && dev > thresholdDeg + 1) return false;
    weightedDev += dev * len;
    totalLen += len;
  }
  if (totalLen < 0.1) return true;
  return weightedDev / totalLen <= thresholdDeg;
}

/** 4-connected line rasterizer for axis-aligned tiled roads and linear waterways. */
function rasterizeLine4(a: Pt, b: Pt, n: number, visit: (x: number, z: number) => void): void {
  let x0 = Math.floor(a.x);
  let z0 = Math.floor(a.z);
  const x1 = Math.floor(b.x);
  const z1 = Math.floor(b.z);
  const dx = Math.abs(x1 - x0);
  const dz = Math.abs(z1 - z0);
  const sx = x0 < x1 ? 1 : -1;
  const sz = z0 < z1 ? 1 : -1;
  let err = dx - dz;
  let guard = (dx + dz + 2) * 3;
  if (inGrid(x0, z0, n)) visit(x0, z0);
  while ((x0 !== x1 || z0 !== z1) && guard-- > 0) {
    const e2 = 2 * err;
    if (e2 > -dz) {
      err -= dz;
      x0 += sx;
      if (inGrid(x0, z0, n)) visit(x0, z0);
    }
    if (x0 === x1 && z0 === z1) break;
    if (e2 < dx) {
      err += dx;
      z0 += sz;
      if (inGrid(x0, z0, n)) visit(x0, z0);
    }
  }
}

function pointInPolygon(px: number, pz: number, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, zi = poly[i].z;
    const xj = poly[j].x, zj = poly[j].z;
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function rasterizePolygon(poly: readonly Pt[], n: number, visit: (x: number, z: number) => void): void {
  if (poly.length < 3) return;
  let minX = n, minZ = n, maxX = -1, maxZ = -1;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.x > maxX) maxX = p.x;
    if (p.z > maxZ) maxZ = p.z;
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(n - 1, Math.floor(maxX));
  const z0 = Math.max(0, Math.floor(minZ));
  const z1 = Math.min(n - 1, Math.floor(maxZ));
  let hit = false;
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      if (pointInPolygon(x + 0.5, z + 0.5, poly)) {
        visit(x, z);
        hit = true;
      }
    }
  }
  // Small footprint (< 1 cell): still mark its centroid cell if inside the grid.
  if (!hit) {
    let sx = 0, sz = 0;
    for (const p of poly) { sx += p.x; sz += p.z; }
    const cx = Math.floor(sx / poly.length);
    const cz = Math.floor(sz / poly.length);
    if (inGrid(cx, cz, n)) visit(cx, cz);
  }
}

/** Picks the best real street name from OSM tags using optional language preference. */
export function pickOsmStreetName(tags: Record<string, string> | undefined, preferredLang?: string): string | undefined {
  if (!tags) return undefined;
  const lang = preferredLang?.trim().toLowerCase().split('-')[0];
  const candidates = [
    ...(lang ? [tags[`name:${lang}`]] : []),
    tags.name,
    tags['name:en'],
  ];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const clean = raw.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 48);
    if (clean) return clean;
  }
  return undefined;
}

function appendStreetName(b: PlacedBuilding, name: string | undefined): void {
  if (!name) return;
  if (!b.streetNames) b.streetNames = [name];
  else if (!b.streetNames.includes(name)) b.streetNames.push(name);
}

function classifyRoad(tags: Record<string, string>): BuildingType | null {
  const hw = tags.highway;
  if (!hw) return null;
  if (tags.tunnel === 'yes' || tags.layer === '-1' || tags.layer === '-2') return null;
  switch (hw) {
    case 'motorway':
    case 'motorway_link':
    case 'trunk':
    case 'trunk_link':
    case 'primary':
    case 'primary_link':
    case 'secondary':
    case 'secondary_link':
    case 'tertiary':
    case 'tertiary_link':
    case 'residential':
    case 'unclassified':
    case 'living_street':
    case 'road':
      return BuildingType.ROAD_STREET;
    case 'service':
    case 'track':
    case 'pedestrian':
      return BuildingType.ROAD_DIRT;
    default:
      return null;
  }
}

function classifyRail(tags: Record<string, string>): BuildingType | null {
  if (tags.tunnel === 'yes' || tags.layer === '-1' || tags.layer === '-2') return null;
  const rw = tags.railway;
  if (rw === 'rail' || rw === 'light_rail' || rw === 'tram') {
    return tags.electrified && tags.electrified !== 'no'
      ? BuildingType.RAIL_ELECTRIFIED
      : BuildingType.RAIL_TRACK;
  }
  return null;
}

function isWaterPolygon(tags: Record<string, string>): boolean {
  if (tags.natural === 'water' || tags.natural === 'bay' || tags.natural === 'wetland') return true;
  if (tags.landuse === 'reservoir' || tags.landuse === 'basin') return true;
  if (tags.waterway === 'riverbank' || tags.waterway === 'dock') return true;
  return false;
}

function linearWaterWidth(tags: Record<string, string>): number {
  if (tags.tunnel === 'yes' || tags.covered === 'yes') return 0;
  if (tags.waterway === 'river') return 2;
  if (tags.waterway === 'canal' || tags.waterway === 'stream' || tags.waterway === 'drain') return 1;
  return 0;
}

function isParkTags(tags: Record<string, string>): boolean {
  const l = tags.leisure;
  if (l === 'park' || l === 'garden' || l === 'nature_reserve' || l === 'playground' || l === 'pitch' || l === 'recreation_ground') {
    return true;
  }
  const lu = tags.landuse;
  if (lu === 'forest' || lu === 'meadow' || lu === 'grass' || lu === 'village_green' || lu === 'recreation_ground') {
    return true;
  }
  if (tags.natural === 'wood' || tags.natural === 'grassland') return true;
  return false;
}

function classifyCivicBuilding(tags: Record<string, string>): BuildingType | null {
  const a = tags.amenity;
  const t = tags.tourism;
  const b = tags.building;
  if (a === 'hospital' || b === 'hospital') return BuildingType.HEALTH_HOSPITAL;
  if (a === 'clinic' || a === 'doctors') return BuildingType.HEALTH_CLINIC;
  if (a === 'police') return BuildingType.POLICE_STATION;
  if (a === 'fire_station') return BuildingType.FIRE_STATION;
  if (a === 'university' || a === 'college' || b === 'university') return BuildingType.EDU_UNIVERSITY;
  if (a === 'school' || a === 'kindergarten' || b === 'school') return BuildingType.EDU_ELEMENTARY;
  if (a === 'library') return BuildingType.EDU_LIBRARY;
  if (a === 'townhall') return BuildingType.GOV_CITY_HALL;
  if (a === 'courthouse') return BuildingType.GOV_COURTHOUSE;
  if (t === 'museum') return BuildingType.TOUR_MUSEUM;
  if (t === 'gallery') return BuildingType.ART_GALLERY;
  if (a === 'theatre') return BuildingType.ART_THEATER;
  if (a === 'parking' || b === 'parking') return BuildingType.PARKING;
  if (a === 'fuel') return BuildingType.GAS_STATION;
  if (tags.railway === 'station' || b === 'train_station') return BuildingType.TRANS_TRAIN_STATION;
  if (a === 'bus_station') return BuildingType.TRANS_BUS_DEPOT;
  if (tags.historic === 'monument' || tags.historic === 'memorial') return BuildingType.GOV_MONUMENT;
  if (tags.landuse === 'cemetery' || a === 'grave_yard') return BuildingType.HEALTH_CEMETERY;
  return null;
}

function inferZoneFromTags(tags: Record<string, string>): BuildingType {
  const b = tags.building ?? '';
  const lu = tags.landuse ?? '';
  if (
    b === 'industrial' || b === 'warehouse' || b === 'factory' || b === 'manufacture' ||
    lu === 'industrial'
  ) {
    return BuildingType.ZONE_INDUSTRIAL;
  }
  if (
    b === 'commercial' || b === 'retail' || b === 'office' || b === 'supermarket' ||
    b === 'hotel' || b === 'mall' || b === 'kiosk' ||
    Boolean(tags.shop) || Boolean(tags.office) ||
    lu === 'commercial' || lu === 'retail'
  ) {
    return BuildingType.ZONE_COMMERCIAL;
  }
  if (
    b === 'farm' || b === 'barn' || b === 'greenhouse' || b === 'farm_auxiliary' ||
    lu === 'farmland' || lu === 'farmyard' || lu === 'orchard' || lu === 'vineyard'
  ) {
    return BuildingType.ZONE_AGRICULTURE;
  }
  return BuildingType.ZONE_RESIDENTIAL;
}

function inferDensityAndLevel(tags: Record<string, string>, zoneType: BuildingType): { density: ZoneDensity; level: number } {
  const rawLevels = Number(tags['building:levels']);
  const rawHeight = parseFloat(String(tags.height ?? ''));
  const estLevels = Number.isFinite(rawLevels) && rawLevels > 0
    ? rawLevels
    : Number.isFinite(rawHeight) && rawHeight > 0
      ? rawHeight / 3.5
      : NaN;

  if (Number.isFinite(estLevels)) {
    if (estLevels >= 6) return { density: ZoneDensity.HIGH, level: 3 };
    if (estLevels >= 3) return { density: ZoneDensity.MEDIUM, level: 2 };
    return { density: ZoneDensity.LOW, level: 1 };
  }
  const b = tags.building ?? '';
  if (b === 'apartments' || b === 'office' || b === 'hotel' || zoneType === BuildingType.ZONE_COMMERCIAL) {
    return { density: ZoneDensity.MEDIUM, level: 2 };
  }
  return { density: ZoneDensity.LOW, level: 1 };
}

function footprintFits(grid: Grid, x: number, z: number, w: number, d: number, n: number): boolean {
  if (x < 0 || z < 0 || x + w > n || z + d > n) return false;
  for (let gx = x; gx < x + w; gx++) {
    for (let gz = z; gz < z + d; gz++) {
      const cell = grid[gx]?.[gz];
      if (!cell || cell.terrain === 'water' || cell.buildingId !== null || cell.railId) return false;
    }
  }
  return true;
}

function buildTerrainEdits(
  grid: Grid,
  n: number,
  elevationMetres?: Float32Array | null,
): { edits?: TerrainEdits; elevationApplied: boolean; elevationRangeMetres: number } {
  const side = sculptSideCount(n, SCULPT_SUBDIVISIONS);
  const expectedLen = side * side;
  const hasElev = Boolean(elevationMetres && elevationMetres.length === expectedLen);

  let minLandM = Infinity;
  let maxLandM = -Infinity;
  let hasWater = false;

  for (let x = 0; x < n; x++) {
    for (let z = 0; z < n; z++) {
      if (grid[x][z].terrain === 'water') hasWater = true;
    }
  }

  if (hasElev && elevationMetres) {
    for (let iz = 0; iz < side; iz++) {
      const cz = Math.min(n - 1, Math.floor(iz / SCULPT_SUBDIVISIONS));
      for (let ix = 0; ix < side; ix++) {
        const cx = Math.min(n - 1, Math.floor(ix / SCULPT_SUBDIVISIONS));
        if (grid[cx][cz].terrain === 'water') continue;
        const m = elevationMetres[iz * side + ix];
        if (!Number.isFinite(m)) continue;
        if (m < minLandM) minLandM = m;
        if (m > maxLandM) maxLandM = m;
      }
    }
  }

  const validElev = hasElev && Number.isFinite(minLandM) && Number.isFinite(maxLandM);
  const rangeMetres = validElev ? Math.max(0, maxLandM - minLandM) : 0;

  if (!validElev && !hasWater) {
    return { edits: undefined, elevationApplied: false, elevationRangeMetres: 0 };
  }

  const deltas: number[] = [];
  for (let iz = 0; iz < side; iz++) {
    for (let ix = 0; ix < side; ix++) {
      const cx0 = Math.max(0, Math.min(n - 1, Math.floor((ix - 0.1) / SCULPT_SUBDIVISIONS)));
      const cx1 = Math.max(0, Math.min(n - 1, Math.floor((ix + 0.1) / SCULPT_SUBDIVISIONS)));
      const cz0 = Math.max(0, Math.min(n - 1, Math.floor((iz - 0.1) / SCULPT_SUBDIVISIONS)));
      const cz1 = Math.max(0, Math.min(n - 1, Math.floor((iz + 0.1) / SCULPT_SUBDIVISIONS)));
      const touchesWater =
        grid[cx0][cz0].terrain === 'water' ||
        grid[cx1][cz0].terrain === 'water' ||
        grid[cx0][cz1].terrain === 'water' ||
        grid[cx1][cz1].terrain === 'water';
      const allWater =
        grid[cx0][cz0].terrain === 'water' &&
        grid[cx1][cz0].terrain === 'water' &&
        grid[cx0][cz1].terrain === 'water' &&
        grid[cx1][cz1].terrain === 'water';

      let delta = 0;
      if (allWater) {
        delta = WATER_BED_DELTA;
      } else if (touchesWater) {
        delta = WATER_BED_DELTA * 0.45;
      } else if (validElev && elevationMetres) {
        const m = elevationMetres[iz * side + ix];
        if (Number.isFinite(m)) {
          delta = Math.max(0, (m - minLandM) * UNITS_PER_METRE);
        }
      }

      const clamped = Math.max(SCULPT_MIN_DELTA, Math.min(SCULPT_MAX_DELTA, delta));
      const q = Math.round(clamped * SCULPT_QUANT_SCALE);
      if (Math.abs(q) >= 2) {
        deltas.push(iz * side + ix, q);
      }
    }
  }

  return {
    edits: deltas.length > 0 ? { subdivisions: SCULPT_SUBDIVISIONS, deltas } : undefined,
    elevationApplied: validElev,
    elevationRangeMetres: Math.round(rangeMetres),
  };
}

/**
 * Snaps an endpoint to a nearby tiled road cell center (so RoadNetwork.freeformTouches
 * connects mixed-mode junctions) or to a nearby merged node anchor.
 */
function snapEndpoint(
  p: Pt,
  tiledSet: ReadonlySet<string>,
  anchors: Pt[],
  n: number,
): Pt {
  const gx = Math.floor(p.x);
  const gz = Math.floor(p.z);
  let bestTile: Pt | null = null;
  let bestTileDist = JUNCTION_SNAP_CELLS + 0.55;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const tx = gx + dx;
      const tz = gz + dz;
      if (!inGrid(tx, tz, n)) continue;
      if (!tiledSet.has(`${tx},${tz}`)) continue;
      const cx = tx + 0.5;
      const cz = tz + 0.5;
      const d = Math.hypot(p.x - cx, p.z - cz);
      if (d < bestTileDist) {
        bestTileDist = d;
        bestTile = { x: cx, z: cz };
      }
    }
  }
  if (bestTile) return bestTile;

  for (const a of anchors) {
    if (Math.hypot(p.x - a.x, p.z - a.z) <= JUNCTION_SNAP_CELLS) {
      return { x: a.x, z: a.z };
    }
  }
  anchors.push({ x: p.x, z: p.z });
  return p;
}

/**
 * Converts an Overpass JSON payload + optional elevation grid into a playable CityZen CityState.
 * Throws an Error with a clear user-facing message if bounds are invalid or the area has no mappable features.
 */
export function convertOsmToCityState(opts: ConvertOsmOptions): ConvertOsmResult {
  const validation = validateImportBounds(opts.bounds);
  if (!validation.ok) {
    throw new Error(validation.message);
  }
  const { metrics } = validation;
  const n = opts.gridSize !== undefined ? normalizeTownGridSize(opts.gridSize) : DEFAULT_GRID_SIZE;
  const now = opts.now ?? Date.now();
  const rotationDeg = opts.rotationDeg ?? computeDominantBearingDeg(opts.overpass, opts.bounds);
  const project = createProjector(opts.bounds, n, rotationDeg);

  const nodes = new Map<number, OsmNodeElement>();
  const ways: OsmWayElement[] = [];
  const taggedNodes: OsmNodeElement[] = [];

  for (const el of opts.overpass.elements ?? []) {
    if (el.type === 'node') {
      nodes.set(el.id, el);
      if (el.tags && Object.keys(el.tags).length > 0) taggedNodes.push(el);
    } else if (el.type === 'way') {
      ways.push(el);
    }
  }

  const wayPoints = (way: OsmWayElement): Pt[] => {
    const pts: Pt[] = [];
    for (const ref of way.nodes) {
      const nd = nodes.get(ref);
      if (nd) pts.push(project(nd.lat, nd.lon));
    }
    return pts;
  };

  const grid = createEmptyGrid(n);
  const buildings: PlacedBuilding[] = [];
  const buildingById = new Map<string, PlacedBuilding>();
  let nextBldgSeq = 1;
  const makeId = (prefix: string) => `osm_${prefix}_${nextBldgSeq++}`;

  const addPlaced = (b: PlacedBuilding) => {
    buildings.push(b);
    buildingById.set(b.id, b);
    setGridBuilding(grid, b);
  };

  const tiledRoadCells = new Map<string, BuildingType>();
  const tiledRoadNames = new Map<string, { x?: string; z?: string; all: string[] }>();
  const streetNamingNames: Record<string, string> = {};
  const tiledRailCells = new Map<string, BuildingType>();
  const freeformRoadWays: Array<{ type: BuildingType; pts: Pt[]; name?: string }> = [];
  const freeformRailWays: Array<{ type: BuildingType; pts: Pt[] }> = [];
  const allRoadCellSet = new Set<string>();
  const parkCells = new Set<string>();
  const landuseZones = new Map<string, BuildingType>();

  // 1. Water pass (polygons & waterways)
  let waterCells = 0;
  const markWater = (x: number, z: number) => {
    if (grid[x][z].terrain !== 'water') {
      grid[x][z].terrain = 'water';
      waterCells++;
    }
  };

  for (const way of ways) {
    const tags = way.tags;
    if (!tags) continue;
    const pts = wayPoints(way);
    if (pts.length < 2) continue;
    if (isClosedWay(way.nodes) && isWaterPolygon(tags)) {
      rasterizePolygon(pts, n, markWater);
    } else {
      const wWidth = linearWaterWidth(tags);
      if (wWidth > 0) {
        for (let i = 0; i < pts.length - 1; i++) {
          rasterizeLine4(pts[i], pts[i + 1], n, (x, z) => {
            markWater(x, z);
            if (wWidth >= 2 && x + 1 < n) markWater(x + 1, z);
          });
        }
      }
    }
  }

  // 2. Classify Roads & Railways into axis-aligned (tiled) vs diagonal/curved (freeform)
  for (const way of ways) {
    const tags = way.tags;
    if (!tags) continue;
    const roadType = classifyRoad(tags);
    const railType = classifyRail(tags);
    if (!roadType && !railType) continue;
    const rawPts = wayPoints(way);
    if (rawPts.length < 2) continue;

    const clippedRuns = clipPolylineToBox(rawPts, 0.15, n - 0.15);
    for (const run of clippedRuns) {
      const simplified = simplifyPolyline(run, SIMPLIFY_EPSILON_CELLS);
      if (simplified.length < 2) continue;
      const axisAligned = isAxisAlignedPolyline(simplified, AXIS_ALIGNED_THRESHOLD_DEG);

      if (roadType) {
        const streetName = pickOsmStreetName(tags, opts.preferredLang);
        if (axisAligned) {
          for (let i = 0; i < simplified.length - 1; i++) {
            const segAxis: 'x' | 'z' =
              Math.abs(simplified[i + 1].x - simplified[i].x) >= Math.abs(simplified[i + 1].z - simplified[i].z) ? 'x' : 'z';
            rasterizeLine4(simplified[i], simplified[i + 1], n, (x, z) => {
              const key = `${x},${z}`;
              const prev = tiledRoadCells.get(key);
              if (!prev || prev === BuildingType.ROAD_DIRT) tiledRoadCells.set(key, roadType);
              if (streetName) {
                let rec = tiledRoadNames.get(key);
                if (!rec) { rec = { all: [] }; tiledRoadNames.set(key, rec); }
                if (!rec[segAxis]) rec[segAxis] = streetName;
                if (!rec.all.includes(streetName)) rec.all.push(streetName);
              }
            });
          }
        } else {
          freeformRoadWays.push({ type: roadType, pts: simplified, name: streetName });
        }
      }

      if (railType) {
        if (axisAligned) {
          for (let i = 0; i < simplified.length - 1; i++) {
            rasterizeLine4(simplified[i], simplified[i + 1], n, (x, z) => {
              const key = `${x},${z}`;
              if (!tiledRailCells.has(key)) tiledRailCells.set(key, railType);
            });
          }
        } else {
          freeformRailWays.push({ type: railType, pts: simplified });
        }
      }
    }
  }

  // 2a. Place axis-aligned tiled roads first (mixed junctions keep tiled road cells)
  let tiledRoadsPlaced = 0;
  let freeformRoadsPlaced = 0;
  let railsPlaced = 0;
  let freeformRailsPlaced = 0;

  for (const [key, rType] of tiledRoadCells) {
    const [x, z] = key.split(',').map(Number);
    const isCrossing = tiledRailCells.has(key) && grid[x][z].terrain !== 'water';
    const type = isCrossing ? BuildingType.RAIL_CROSSING : rType;
    const nameRec = tiledRoadNames.get(key);
    if (nameRec?.x) streetNamingNames[`x:${key}`] = nameRec.x;
    if (nameRec?.z) streetNamingNames[`z:${key}`] = nameRec.z;
    addPlaced({
      id: makeId('road'),
      type,
      position: { x, z },
      placedBy: opts.ownerId,
      placedAt: 0,
      ...(nameRec?.all.length ? { streetNames: [...nameRec.all] } : {}),
    });
    allRoadCellSet.add(key);
    tiledRoadsPlaced++;
    if (isCrossing) {
      tiledRailCells.delete(key);
      railsPlaced++;
    }
  }

  // 2b. Place diagonal & curved freeform roads (merging segments at freeform junctions)
  const tiledRoadKeySet = new Set(tiledRoadCells.keys());
  const roadAnchors: Pt[] = [];
  // Process primary/street freeform roads before dirt/service so main streets win shared cells
  freeformRoadWays.sort((a, b) => (a.type === BuildingType.ROAD_DIRT ? 1 : 0) - (b.type === BuildingType.ROAD_DIRT ? 1 : 0));

  for (const way of freeformRoadWays) {
    const pts = way.pts.map(p => ({ ...p }));
    pts[0] = snapEndpoint(pts[0], tiledRoadKeySet, roadAnchors, n);
    pts[pts.length - 1] = snapEndpoint(pts[pts.length - 1], tiledRoadKeySet, roadAnchors, n);
    // Smooth only curved polylines (3+ vertices); 2-vertex diagonals stay razor-straight
    const path: Position[] = pts.length > 2 ? smoothTransportStroke(pts) : pts;
    const pieces = planFreeformTransport(path, way.type, n);
    const wayAxis: 'x' | 'z' =
      Math.abs(pts[pts.length - 1].x - pts[0].x) >= Math.abs(pts[pts.length - 1].z - pts[0].z) ? 'x' : 'z';
    const altAxis: 'x' | 'z' = wayAxis === 'x' ? 'z' : 'x';

    const recordCellName = (key: string) => {
      if (!way.name) return;
      if (!streetNamingNames[`${wayAxis}:${key}`]) streetNamingNames[`${wayAxis}:${key}`] = way.name;
      else if (streetNamingNames[`${wayAxis}:${key}`] !== way.name && !streetNamingNames[`${altAxis}:${key}`]) {
        streetNamingNames[`${altAxis}:${key}`] = way.name;
      }
    };

    for (const piece of pieces) {
      const { x, z } = piece.position;
      const key = `${x},${z}`;
      const cell = grid[x]?.[z];
      if (!cell) continue;

      if (cell.terrain === 'water') {
        // Freeform routes require dry ground; fall back to a tiled bridge over water
        if (cell.buildingId === null) {
          recordCellName(key);
          addPlaced({
            id: makeId('bridge'),
            type: way.type,
            position: { x, z },
            placedBy: opts.ownerId,
            placedAt: 0,
            ...(way.name ? { streetNames: [way.name] } : {}),
          });
          allRoadCellSet.add(key);
          tiledRoadsPlaced++;
        }
        continue;
      }

      if (cell.buildingId !== null) {
        const old = buildingById.get(cell.buildingId);
        // Merge freeform strokes on shared cells (exact CityRoom.applyFreeformTransport behaviour);
        // tiled roads remain tiles at mixed-mode junctions. Preserve street names on merged junctions.
        if (old) {
          if (old.freeformSegments) {
            old.freeformSegments = [...old.freeformSegments, ...piece.segments];
          }
          appendStreetName(old, way.name);
          recordCellName(key);
        }
        continue;
      }

      recordCellName(key);
      addPlaced({
        id: makeId('ffroad'),
        type: way.type,
        position: { x, z },
        orientation: 'EW',
        placedBy: opts.ownerId,
        placedAt: 0,
        freeformSegments: piece.segments,
        ...(way.name ? { streetNames: [way.name] } : {}),
      });
      allRoadCellSet.add(key);
      freeformRoadsPlaced++;
    }
  }

  // 2c. Place tiled rail tracks
  const tiledRailKeySet = new Set(tiledRailCells.keys());
  for (const [key, railType] of tiledRailCells) {
    const [x, z] = key.split(',').map(Number);
    if (grid[x][z].terrain === 'water') continue;
    addPlaced({
      id: makeId('rail'),
      type: railType,
      position: { x, z },
      placedBy: opts.ownerId,
      placedAt: 0,
    });
    railsPlaced++;
  }

  // 2d. Place freeform rail tracks
  const railAnchors: Pt[] = [];
  for (const way of freeformRailWays) {
    const pts = way.pts.map(p => ({ ...p }));
    pts[0] = snapEndpoint(pts[0], tiledRailKeySet, railAnchors, n);
    pts[pts.length - 1] = snapEndpoint(pts[pts.length - 1], tiledRailKeySet, railAnchors, n);
    const path: Position[] = pts.length > 2 ? smoothTransportStroke(pts) : pts;
    const pieces = planFreeformTransport(path, way.type, n);

    for (const piece of pieces) {
      const { x, z } = piece.position;
      const cell = grid[x]?.[z];
      if (!cell || cell.terrain === 'water') continue;
      if (cell.railId) {
        const old = buildingById.get(cell.railId);
        if (old && old.freeformSegments) {
          old.freeformSegments = [...old.freeformSegments, ...piece.segments];
        }
        continue;
      }
      addPlaced({
        id: makeId('ffrail'),
        type: way.type,
        position: { x, z },
        orientation: 'EW',
        placedBy: opts.ownerId,
        placedAt: 0,
        freeformSegments: piece.segments,
      });
      railsPlaced++;
      freeformRailsPlaced++;
    }
  }

  const roadsPlaced = tiledRoadsPlaced + freeformRoadsPlaced;

  // 3. Parks & Landuse polygons pass
  for (const way of ways) {
    const tags = way.tags;
    if (!tags || !isClosedWay(way.nodes)) continue;
    const pts = wayPoints(way);
    if (pts.length < 3) continue;
    if (isParkTags(tags)) {
      rasterizePolygon(pts, n, (x, z) => {
        if (grid[x][z].terrain !== 'water' && grid[x][z].buildingId === null && !grid[x][z].railId) {
          parkCells.add(`${x},${z}`);
        }
      });
    } else if (tags.landuse && !tags.building) {
      const lu = tags.landuse;
      if (lu === 'residential' || lu === 'commercial' || lu === 'retail' || lu === 'industrial' || lu === 'farmland' || lu === 'orchard' || lu === 'vineyard') {
        const zType = inferZoneFromTags(tags);
        rasterizePolygon(pts, n, (x, z) => {
          const key = `${x},${z}`;
          if (!landuseZones.has(key)) landuseZones.set(key, zType);
        });
      }
    }
  }

  // 4. Civic buildings pass (both closed ways and POI nodes)
  let civicPlaced = 0;
  const tryPlaceCivic = (type: BuildingType, cx: number, cz: number): boolean => {
    const def = BUILDING_DEFS[type];
    const w = def?.size.w ?? 1;
    const d = def?.size.d ?? 1;
    const ox = Math.floor(cx - w / 2);
    const oz = Math.floor(cz - d / 2);
    const offsets = [
      [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1],
      [1, 1], [-1, -1], [1, -1], [-1, 1],
    ];
    for (const [dx, dz] of offsets) {
      const px = ox + dx;
      const pz = oz + dz;
      if (footprintFits(grid, px, pz, w, d, n)) {
        addPlaced({
          id: makeId('civic'),
          type,
          position: { x: px, z: pz },
          placedBy: opts.ownerId,
          placedAt: 0,
        });
        for (let gx = px; gx < px + w; gx++) {
          for (let gz = pz; gz < pz + d; gz++) parkCells.delete(`${gx},${gz}`);
        }
        civicPlaced++;
        return true;
      }
    }
    return false;
  };

  for (const way of ways) {
    const tags = way.tags;
    if (!tags) continue;
    const civic = classifyCivicBuilding(tags);
    if (!civic) continue;
    const pts = wayPoints(way);
    if (pts.length === 0) continue;
    let sx = 0, sz = 0;
    for (const p of pts) { sx += p.x; sz += p.z; }
    tryPlaceCivic(civic, sx / pts.length, sz / pts.length);
  }

  for (const nd of taggedNodes) {
    const tags = nd.tags!;
    const civic = classifyCivicBuilding(tags);
    if (!civic) continue;
    const p = project(nd.lat, nd.lon);
    if (inGrid(Math.floor(p.x), Math.floor(p.z), n)) {
      tryPlaceCivic(civic, p.x, p.z);
    }
  }

  // 5. General buildings pass -> Zones with inferred density & development level
  let zonesPlaced = 0;
  for (const way of ways) {
    const tags = way.tags;
    if (!tags || !tags.building || tags.building === 'no') continue;
    if (classifyCivicBuilding(tags)) continue;
    const pts = wayPoints(way);
    if (pts.length < 3) continue;
    const zoneType = inferZoneFromTags(tags);
    const { density, level } = inferDensityAndLevel(tags, zoneType);
    rasterizePolygon(pts, n, (x, z) => {
      if (grid[x][z].terrain === 'water' || grid[x][z].buildingId !== null || grid[x][z].railId) return;
      parkCells.delete(`${x},${z}`);
      addPlaced({
        id: makeId('zone'),
        type: zoneType,
        position: { x, z },
        placedBy: opts.ownerId,
        placedAt: 0,
        density,
        developmentLevel: level,
        developedAt: 0,
      });
      zonesPlaced++;
    });
  }

  // 6. Fallback: if OSM has landuse polygons with sparse individual buildings, populate cells near roads
  if (zonesPlaced < 40 && landuseZones.size > 0) {
    const hasNearbyRoad = (x: number, z: number): boolean => {
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (allRoadCellSet.has(`${x + dx},${z + dz}`)) return true;
        }
      }
      return false;
    };
    for (const [key, zoneType] of landuseZones) {
      if (parkCells.has(key)) continue;
      const [x, z] = key.split(',').map(Number);
      if (grid[x][z].terrain === 'water' || grid[x][z].buildingId !== null || grid[x][z].railId) continue;
      if (roadsPlaced > 0 && !hasNearbyRoad(x, z)) continue;
      addPlaced({
        id: makeId('lu'),
        type: zoneType,
        position: { x, z },
        placedBy: opts.ownerId,
        placedAt: 0,
        density: ZoneDensity.LOW,
        developmentLevel: 1,
        developedAt: 0,
      });
      zonesPlaced++;
    }
  }

  // 7. Parks pass
  let parksPlaced = 0;
  for (const key of parkCells) {
    const [x, z] = key.split(',').map(Number);
    if (grid[x][z].terrain === 'water' || grid[x][z].buildingId !== null || grid[x][z].railId) continue;
    addPlaced({
      id: makeId('park'),
      type: BuildingType.PARK,
      position: { x, z },
      placedBy: opts.ownerId,
      placedAt: 0,
    });
    parksPlaced++;
  }

  // Empty-area guard
  if (roadsPlaced === 0 && railsPlaced === 0 && zonesPlaced === 0 && civicPlaced === 0 && parksPlaced === 0 && waterCells === 0) {
    throw new Error('No roads, buildings, parks, or water were found in this area. Try a neighbourhood or town centre.');
  }

  // 8. Adapt zones near freeform streets into angled RoadParcel lots facing the real streets
  let roadParcelsPlaced = 0;
  if (freeformRoadsPlaced > 0 && zonesPlaced > 0) {
    normalizeGridSlots(grid, buildings);
    const parcelChanges = planExistingRoadLots({ grid, buildings });
    for (const change of parcelChanges) {
      const b = buildingById.get(change.buildingId);
      if (!b) continue;
      clearGridBuilding(grid, b);
      b.parcel = change.parcel;
      setGridBuilding(grid, b);
      roadParcelsPlaced++;
    }
  }

  normalizeGridSlots(grid, buildings);

  // 9. Terrain height edits (elevation + depressed water beds)
  const { edits: terrainEdits, elevationApplied, elevationRangeMetres } = buildTerrainEdits(grid, n, opts.elevationMetres);

  const cityName = opts.cityName.trim().slice(0, 40) || 'Imported City';
  const city: CityState = {
    id: opts.cityId,
    name: cityName,
    ownerId: opts.ownerId,
    geo: {
      lat: Math.round(metrics.centerLat * 1e6) / 1e6,
      lon: Math.round(metrics.centerLon * 1e6) / 1e6,
    },
    mapAttribution: {
      source: 'OpenStreetMap',
      credit: OSM_ATTRIBUTION_CREDIT,
      ...(elevationApplied ? { elevationCredit: MAPZEN_ELEVATION_CREDIT } : {}),
      bounds: { ...opts.bounds },
      importedAt: now,
    },
    roadLotAdaptationVersion: 1,
    ...(Object.keys(streetNamingNames).length > 0 ? { streetNaming: { theme: 'garden' as const, seed: streetHash(opts.cityId), names: streetNamingNames } } : {}),
    ...(n !== DEFAULT_GRID_SIZE ? { gridSize: n } : {}),
    grid,
    buildings,
    resources: {
      ...INITIAL_RESOURCES,
      taxRates: { ...INITIAL_RESOURCES.taxRates },
      claimedMilestones: [],
      demand: { ...INITIAL_RESOURCES.demand },
    },
    clock: { gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 },
    tick: 0,
    createdAt: now,
    updatedAt: now,
    ...(terrainEdits ? { terrainEdits } : {}),
  };

  return {
    city,
    summary: {
      roads: roadsPlaced,
      tiledRoads: tiledRoadsPlaced,
      freeformRoads: freeformRoadsPlaced,
      rails: railsPlaced,
      freeformRails: freeformRailsPlaced,
      buildings: zonesPlaced,
      roadParcels: roadParcelsPlaced,
      civicBuildings: civicPlaced,
      parks: parksPlaced,
      waterCells,
      rotationDeg,
      elevationApplied,
      elevationRangeMetres,
    },
  };
}
