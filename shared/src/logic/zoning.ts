import { clipTransportPolygon } from './freeformTransport.js';
import { surfacePolygons } from './roadParcels.js';
import { polygonArea, polygonUnionArea } from './parcelGeometry.js';
import { BuildingType, ZoneDensity, isZone, type PlacedBuilding, type ZoneType } from '../types/building.js';
import { ZONE_DENSITY_COSTS } from '../constants/buildings.js';
import { GAME_MS_PER_TICK } from '../constants/simulation.js';
import { getBuildingTotalInvestedCost } from '../constants/upgrades.js';
import { isUnderConstruction } from './construction.js';
import type { CityState } from '../types/city.js';
import type { Position } from '../types/grid.js';
import type { ZoningSummary } from '../types/world.js';

/**
 * How a town's land is zoned, in cells. Roads, rail, services, water and
 * steep ground are left out: they are neither a zone nor free to become one.
 */
export function summarizeZoning({ grid, buildings }: Pick<CityState, 'grid' | 'buildings'>): ZoningSummary {
  if (buildings.some(b => b.parcel)) {
    const zoning: ZoningSummary = { residential: 0, commercial: 0, industrial: 0, unzoned: 0 };
    const byId = new Map(buildings.map(b => [b.id, b]));
    for (const b of buildings) {
      const area = b.parcel?.area ?? (b.farm ? b.farm.w * b.farm.d : 1);
      if (b.type === BuildingType.ZONE_RESIDENTIAL) zoning.residential += area;
      else if (b.type === BuildingType.ZONE_COMMERCIAL) zoning.commercial += area;
      else if (b.type === BuildingType.ZONE_INDUSTRIAL) zoning.industrial += area;
      else if (b.type === BuildingType.ZONE_AGRICULTURE) zoning.agriculture = (zoning.agriculture ?? 0) + area;
    }
    const polygons = new Map<string, ReturnType<typeof surfacePolygons>>();
    for (let x = 0; x < grid.length; x++) for (let z = 0; z < grid[x].length; z++) {
      const cell = grid[x][z]; if (cell.terrain) continue;
      const parts = [];
      for (const id of new Set([cell.buildingId, cell.railId, ...(cell.parcelIds ?? [])])) {
        if (!id) continue; const b = byId.get(id); if (!b) continue;
        let shape = polygons.get(id); if (!shape) polygons.set(id, shape = surfacePolygons(b));
        for (const p of shape) { const clipped = clipTransportPolygon(p, x, z, 1, 1); if (polygonArea(clipped) > 1e-8) parts.push(clipped); }
      }
      zoning.unzoned += Math.max(0, 1 - polygonUnionArea(parts));
    }
    return zoning;
  }
  const types = new Map(buildings.map(b => [b.id, b.type]));
  const zoning: ZoningSummary = { residential: 0, commercial: 0, industrial: 0, unzoned: 0 };
  for (const column of grid) {
    for (const cell of column) {
      if (!cell.buildingId) {
        if (!cell.railId && !cell.terrain) zoning.unzoned++;
        continue;
      }
      switch (types.get(cell.buildingId)) {
        case BuildingType.ZONE_RESIDENTIAL: zoning.residential++; break;
        case BuildingType.ZONE_COMMERCIAL: zoning.commercial++; break;
        case BuildingType.ZONE_INDUSTRIAL: zoning.industrial++; break;
        case BuildingType.ZONE_AGRICULTURE: zoning.agriculture = (zoning.agriculture ?? 0) + 1; break;
      }
    }
  }
  return zoning;
}

/** The zone, with its density, along most of the edge of an area, or null when none adjoins it. */
export function getAdjacentZone(
  { grid, buildings }: Pick<CityState, 'grid' | 'buildings'>, area: readonly Position[],
): { type: ZoneType; density: ZoneDensity } | null {
  const inside = new Set(area.map(({ x, z }) => `${x},${z}`));
  const edge = new Map<string, number>();
  for (const { x, z } of area) {
    for (const [nx, nz] of [[x, z - 1], [x + 1, z], [x, z + 1], [x - 1, z]]) {
      const id = grid[nx]?.[nz]?.buildingId;
      if (id && !inside.has(`${nx},${nz}`)) edge.set(id, (edge.get(id) ?? 0) + 1);
    }
  }
  const zones = new Map<string, { type: ZoneType; density: ZoneDensity; length: number }>();
  for (const b of buildings) {
    const length = edge.get(b.id);
    if (!length || !isZone(b.type) || b.type === BuildingType.ZONE_AGRICULTURE) continue;
    const density = b.density ?? ZoneDensity.MEDIUM;
    const key = `${b.type},${density}`;
    const zone = zones.get(key) ?? { type: b.type, density, length: 0 };
    zone.length += length;
    zones.set(key, zone);
  }
  let best: { type: ZoneType; density: ZoneDensity; length: number } | null = null;
  for (const zone of zones.values()) if (!best || zone.length > best.length) best = zone;
  return best && { type: best.type, density: best.density };
}

/** Development level at which a lot is fully grown. */
export const MATURE_ZONE_LEVEL = 3;
/** Level a fully grown lot has at the next density: it stays fully grown, and never drops back a level. */
export const DENSIFIED_ZONE_LEVEL = MATURE_ZONE_LEVEL;

const NEXT_DENSITY: Record<ZoneDensity, ZoneDensity | null> = {
  [ZoneDensity.LOW]: ZoneDensity.MEDIUM,
  [ZoneDensity.MEDIUM]: ZoneDensity.HIGH,
  [ZoneDensity.HIGH]: null,
};

/** The density a fully grown lot can move up to, or null if it isn't one or is as dense as can be. */
export function getNextZoneDensity(b: Pick<PlacedBuilding, 'type' | 'density' | 'developmentLevel'>): ZoneDensity | null {
  if (!isZone(b.type) || b.type === BuildingType.ZONE_AGRICULTURE || (b.developmentLevel ?? 0) < MATURE_ZONE_LEVEL) return null;
  return NEXT_DENSITY[b.density ?? ZoneDensity.MEDIUM];
}

/** Whether a lot has stood for `ticks` since the last work on it finished. */
export function hasStoodFor(b: PlacedBuilding, ticks: number, { tick, clock }: Pick<CityState, 'tick' | 'clock'>): boolean {
  const now = clock?.gameTimeMs ?? 0;
  if (isUnderConstruction(b, now)) return false;
  if (b.construction) return now - b.construction.end >= ticks * GAME_MS_PER_TICK;
  return tick - (b.developedAt ?? b.placedAt) >= ticks;
}

/** Price of moving a lot up to `density`: what rezoning it by hand costs, less the half refunded for the old lot. */
export function getDensifyCost(b: PlacedBuilding, density: ZoneDensity): number {
  return Math.ceil(ZONE_DENSITY_COSTS[density] * (b.parcel?.area ?? 1)) - Math.floor(getBuildingTotalInvestedCost(b) / 2);
}
