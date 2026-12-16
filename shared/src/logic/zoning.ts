import { BuildingType, ZoneDensity, isZone, type PlacedBuilding, type ZoneType } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Position } from '../types/grid.js';
import type { ZoningSummary } from '../types/world.js';

/**
 * How a town's land is zoned, in cells. Roads, rail, services, water and
 * steep ground are left out: they are neither a zone nor free to become one.
 */
export function summarizeZoning({ grid, buildings }: Pick<CityState, 'grid' | 'buildings'>): ZoningSummary {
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
    if (!length || !isZone(b.type)) continue;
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
