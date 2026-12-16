import { BuildingType } from '../types/building.js';
import type { CityState } from '../types/city.js';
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
