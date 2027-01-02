/**
 * Pure OpenStreetMap (Overpass JSON) + optional elevation lattice -> CityZen CityState converter.
 * No DOM, no MapLibre, no network: safe to unit-test with small fixtures and lazy-loaded only
 * during real-city import. The resulting CityState is a normal offline-playable CityZen town save.
 */
import {
  BUILDING_DEFS,
  BuildingType,
  DEFAULT_GRID_SIZE,
  INITIAL_RESOURCES,
  SCULPT_MAX_DELTA,
  SCULPT_MIN_DELTA,
  SCULPT_QUANT_SCALE,
  SCULPT_SUBDIVISIONS,
  UNITS_PER_METRE,
  ZoneDensity,
  createEmptyGrid,
  normalizeGeoAnchor,
  normalizeGridSlots,
  sculptSideCount,
  setGridBuilding,
  type CityState,
  type Grid,
  type PlacedBuilding,
  type TerrainEdits,
} from '@cityzen/shared';
import type { GeoBounds } from './realMapModel.js';

/** CityZen's 64x64 grid at 12 m/cell is 768 m x 768 m. */
export const IDEAL_IMPORT_SPAN_METRES = 768;
/** Smallest importable span per axis (at least ~10 cells wide). */
export const MIN_IMPORT_SPAN_METRES = 120;
/** Largest importable span per axis (keeps Overpass fast & streets legible on a 64x64 grid). */
export const MAX_IMPORT_SPAN_METRES = 1600;

export const OSM_ATTRIBUTION_CREDIT = '© OpenStreetMap contributors';
export const MAPZEN_ELEVATION_CREDIT = 'Elevation: USGS and NOAA via Mapzen Terrain Tiles';

/** Depressed terrain delta (world units) for imported water cells (below WATER_FLOOD_THRESHOLD = -0.08). */
const WATER_BED_DELTA = -0.6;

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

export interface OsmImportSummary {
  roads: number;
  rails: number;
  buildings: number;
  civicBuildings: number;
  parks: number;
  waterCells: number;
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

function createProjector(bounds: GeoBounds, gridSize: number) {
  const m = measureBounds(bounds);
  const spanM = Math.max(m.widthMetres, m.heightMetres, 1);
  const cosLat = Math.max(0.05, Math.cos((m.centerLat * Math.PI) / 180));
  const halfGrid = gridSize / 2;
  const scale = gridSize / spanM;
  return (lat: number, lon: number): Pt => {
    const dxM = (lon - m.centerLon) * METRES_PER_DEG_LAT * cosLat;
    // CityZen: North is -z, South is +z
    const dzM = -(lat - m.centerLat) * METRES_PER_DEG_LAT;
    return {
      x: halfGrid + dxM * scale,
      z: halfGrid + dzM * scale,
    };
  };
}

function isClosedWay(nodes: readonly number[]): boolean {
  return nodes.length >= 4 && nodes[0] === nodes[nodes.length - 1];
}

function inGrid(x: number, z: number, n: number): boolean {
  return x >= 0 && x < n && z >= 0 && z < n;
}

/** 4-connected line rasterizer so diagonal roads never leave disconnected diagonal gaps. */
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

  // Determine land elevation datum (min elevation over dry land vertices)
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
      // Check if any adjacent cell (within 0.5 cell) is water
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
 * Converts an Overpass JSON payload + optional elevation grid into a playable CityZen CityState.
 * Throws an Error with a clear user-facing message if bounds are invalid or the area has no mappable features.
 */
export function convertOsmToCityState(opts: ConvertOsmOptions): ConvertOsmResult {
  const validation = validateImportBounds(opts.bounds);
  if (!validation.ok) {
    throw new Error(validation.message);
  }
  const { metrics } = validation;
  const n = DEFAULT_GRID_SIZE;
  const now = opts.now ?? Date.now();
  const project = createProjector(opts.bounds, n);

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

  const grid = createEmptyGrid();
  const buildings: PlacedBuilding[] = [];
  let nextBldgSeq = 1;
  const makeId = (prefix: string) => `osm_${prefix}_${nextBldgSeq++}`;

  // Track cell intents before finalizing buildings
  const roadCells = new Map<string, BuildingType>(); // "x,z" -> road type
  const railCells = new Map<string, BuildingType>(); // "x,z" -> rail type
  const parkCells = new Set<string>();
  const landuseZones = new Map<string, BuildingType>(); // fallback from landuse=* polygons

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

  // 2. Roads & Railways pass
  for (const way of ways) {
    const tags = way.tags;
    if (!tags) continue;
    const roadType = classifyRoad(tags);
    const railType = classifyRail(tags);
    if (!roadType && !railType) continue;
    const pts = wayPoints(way);
    if (pts.length < 2) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      rasterizeLine4(pts[i], pts[i + 1], n, (x, z) => {
        const key = `${x},${z}`;
        if (roadType) {
          const prev = roadCells.get(key);
          // Prefer ROAD_STREET over ROAD_DIRT when both pass through a cell
          if (!prev || prev === BuildingType.ROAD_DIRT) roadCells.set(key, roadType);
        }
        if (railType && !railCells.has(key)) {
          railCells.set(key, railType);
        }
      });
    }
  }

  // Place roads (roads over water become bridges automatically in CityZen!)
  let roadsPlaced = 0;
  let railsPlaced = 0;
  for (const [key, rType] of roadCells) {
    const [x, z] = key.split(',').map(Number);
    const isCrossing = railCells.has(key) && grid[x][z].terrain !== 'water';
    const type = isCrossing ? BuildingType.RAIL_CROSSING : rType;
    const b: PlacedBuilding = {
      id: makeId('road'),
      type,
      position: { x, z },
      placedBy: opts.ownerId,
      placedAt: 0,
    };
    buildings.push(b);
    setGridBuilding(grid, b);
    roadsPlaced++;
    if (isCrossing) {
      railCells.delete(key);
      railsPlaced++;
    }
  }

  // Place remaining rail tracks
  for (const [key, railType] of railCells) {
    const [x, z] = key.split(',').map(Number);
    if (grid[x][z].terrain === 'water') continue;
    const b: PlacedBuilding = {
      id: makeId('rail'),
      type: railType,
      position: { x, z },
      placedBy: opts.ownerId,
      placedAt: 0,
    };
    buildings.push(b);
    setGridBuilding(grid, b);
    railsPlaced++;
  }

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
    // Try centering around (cx, cz), then small spiral search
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
        const b: PlacedBuilding = {
          id: makeId('civic'),
          type,
          position: { x: px, z: pz },
          placedBy: opts.ownerId,
          placedAt: 0,
        };
        buildings.push(b);
        setGridBuilding(grid, b);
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
      const b: PlacedBuilding = {
        id: makeId('zone'),
        type: zoneType,
        position: { x, z },
        placedBy: opts.ownerId,
        placedAt: 0,
        density,
        developmentLevel: level,
        developedAt: 0,
      };
      buildings.push(b);
      setGridBuilding(grid, b);
      zonesPlaced++;
    });
  }

  // 6. Fallback: if OSM has landuse polygons with sparse individual buildings, populate cells near roads
  if (zonesPlaced < 40 && landuseZones.size > 0) {
    const hasNearbyRoad = (x: number, z: number): boolean => {
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (roadCells.has(`${x + dx},${z + dz}`)) return true;
        }
      }
      return false;
    };
    for (const [key, zoneType] of landuseZones) {
      if (parkCells.has(key)) continue;
      const [x, z] = key.split(',').map(Number);
      if (grid[x][z].terrain === 'water' || grid[x][z].buildingId !== null || grid[x][z].railId) continue;
      if (roadsPlaced > 0 && !hasNearbyRoad(x, z)) continue;
      const b: PlacedBuilding = {
        id: makeId('lu'),
        type: zoneType,
        position: { x, z },
        placedBy: opts.ownerId,
        placedAt: 0,
        density: ZoneDensity.LOW,
        developmentLevel: 1,
        developedAt: 0,
      };
      buildings.push(b);
      setGridBuilding(grid, b);
      zonesPlaced++;
    }
  }

  // 7. Parks pass
  let parksPlaced = 0;
  for (const key of parkCells) {
    const [x, z] = key.split(',').map(Number);
    if (grid[x][z].terrain === 'water' || grid[x][z].buildingId !== null || grid[x][z].railId) continue;
    const b: PlacedBuilding = {
      id: makeId('park'),
      type: BuildingType.PARK,
      position: { x, z },
      placedBy: opts.ownerId,
      placedAt: 0,
    };
    buildings.push(b);
    setGridBuilding(grid, b);
    parksPlaced++;
  }

  // Empty-area guard
  if (roadsPlaced === 0 && railsPlaced === 0 && zonesPlaced === 0 && civicPlaced === 0 && parksPlaced === 0 && waterCells === 0) {
    throw new Error('No roads, buildings, parks, or water were found in this area. Try a neighbourhood or town centre.');
  }

  normalizeGridSlots(grid, buildings);

  // 8. Terrain height edits (elevation + depressed water beds)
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
      rails: railsPlaced,
      buildings: zonesPlaced,
      civicBuildings: civicPlaced,
      parks: parksPlaced,
      waterCells,
      elevationApplied,
      elevationRangeMetres,
    },
  };
}
