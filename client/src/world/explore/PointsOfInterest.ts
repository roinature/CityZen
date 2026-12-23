import { BUILDING_DEFS, BuildingType, type Grid } from '@cityzen/shared';

/** The kinds of place the explore map points out. */
export type PoiCategory = 'shop' | 'health' | 'police' | 'fire' | 'education' | 'civic' | 'culture' | 'transport' | 'car' | 'park';

export interface PoiCategoryInfo {
  label: string;
  icon: string;
  color: string;
}

export const POI_CATEGORIES: Record<PoiCategory, PoiCategoryInfo> = {
  shop: { label: 'Shops', icon: '🛍', color: '#e0a23a' },
  health: { label: 'Health', icon: '✚', color: '#e5484d' },
  police: { label: 'Police', icon: '★', color: '#3b6fd8' },
  fire: { label: 'Fire', icon: '🔥', color: '#ef6c2f' },
  education: { label: 'Schools', icon: '🎓', color: '#8a5fd0' },
  civic: { label: 'Civic', icon: '🏛', color: '#7a8796' },
  culture: { label: 'Sights', icon: '🎭', color: '#d4589a' },
  transport: { label: 'Transport', icon: '🚉', color: '#2fa6b3' },
  car: { label: 'Car services', icon: '⛽', color: '#9b7b45' },
  park: { label: 'Parks', icon: '🌳', color: '#4c9a4f' },
};

const CATEGORY_BY_TYPE: Partial<Record<BuildingType, PoiCategory>> = {
  [BuildingType.HEALTH_CLINIC]: 'health',
  [BuildingType.HEALTH_HOSPITAL]: 'health',
  [BuildingType.HEALTH_RESEARCH_CENTER]: 'health',
  [BuildingType.POLICE_STATION]: 'police',
  [BuildingType.POLICE_HQ]: 'police',
  [BuildingType.POLICE_JAIL]: 'police',
  [BuildingType.POLICE_ACADEMY]: 'police',
  [BuildingType.FIRE_STATION]: 'fire',
  [BuildingType.FIRE_HQ]: 'fire',
  [BuildingType.FIRE_HELICOPTER]: 'fire',
  [BuildingType.FIRE_TRAINING]: 'fire',
  [BuildingType.EDU_ELEMENTARY]: 'education',
  [BuildingType.EDU_HIGH_SCHOOL]: 'education',
  [BuildingType.EDU_UNIVERSITY]: 'education',
  [BuildingType.EDU_LIBRARY]: 'education',
  [BuildingType.GOV_CITY_HALL]: 'civic',
  [BuildingType.GOV_COURTHOUSE]: 'civic',
  [BuildingType.GOV_PARLIAMENT]: 'civic',
  [BuildingType.GOV_MONUMENT]: 'culture',
  [BuildingType.TOUR_LANDMARK]: 'culture',
  [BuildingType.TOUR_MUSEUM]: 'culture',
  [BuildingType.TOUR_STADIUM]: 'culture',
  [BuildingType.TOUR_AMUSEMENT]: 'culture',
  [BuildingType.ART_GALLERY]: 'culture',
  [BuildingType.ART_THEATER]: 'culture',
  [BuildingType.ART_CONCERT_HALL]: 'culture',
  [BuildingType.ART_SCULPTURE_PARK]: 'park',
  [BuildingType.PARK]: 'park',
  [BuildingType.TRANS_BUS_DEPOT]: 'transport',
  [BuildingType.TRANS_TAXI_STATION]: 'transport',
  [BuildingType.TRANS_TRAIN_STATION]: 'transport',
  [BuildingType.TRANS_AIRPORT]: 'transport',
  [BuildingType.TRANS_HARBOR]: 'transport',
  [BuildingType.WATERFRONT_FERRY]: 'transport',
  [BuildingType.WATERFRONT_MARINA]: 'transport',
  [BuildingType.WATERFRONT_PORT]: 'transport',
  [BuildingType.AUTO_GARAGE]: 'car',
  [BuildingType.GAS_STATION]: 'car',
  [BuildingType.PARKING]: 'car',
  [BuildingType.STUNT_RAMP]: 'car',
  [BuildingType.STUNT_STRAIGHT]: 'car',
  [BuildingType.STUNT_CLIMB]: 'car',
  [BuildingType.STUNT_LANDING]: 'car',
  [BuildingType.STUNT_TURN_LEFT]: 'car',
  [BuildingType.STUNT_TURN_RIGHT]: 'car',
  [BuildingType.STUNT_LOOP]: 'car',
  [BuildingType.STUNT_CORKSCREW]: 'car',
  [BuildingType.STUNT_WALL_RIDE]: 'car',
};

/** The category a building of this type is pointed out under; null for one the map leaves out. */
export function poiCategoryOf(type: BuildingType): PoiCategory | null {
  return CATEGORY_BY_TYPE[type] ?? null;
}

/** A place on the explore map, in cells of the town on screen. */
export interface Poi {
  /** Stable while the place stands: its building's id, or its door's key. */
  key: string;
  x: number;
  z: number;
  name: string;
  category: PoiCategory;
  /** The town it is in; absent on open land. */
  town?: string;
  /** Its own icon, where it has one (a shop's); otherwise its category's. */
  icon?: string;
}

/**
 * The places of interest standing on one tile's cells, at the middle of
 * each building's footprint, offset by (ox, oz) cells.
 */
export function tilePois(grid: Grid, typeOf: (id: string) => BuildingType | undefined, ox: number, oz: number, town?: string): Poi[] {
  const found = new Map<string, { type: BuildingType; category: PoiCategory; x0: number; z0: number; x1: number; z1: number }>();
  for (let x = 0; x < grid.length; x++) {
    const column = grid[x];
    for (let z = 0; z < column.length; z++) {
      const id = column[z].buildingId;
      if (!id) continue;
      const seen = found.get(id);
      if (seen) {
        seen.x0 = Math.min(seen.x0, x); seen.x1 = Math.max(seen.x1, x);
        seen.z0 = Math.min(seen.z0, z); seen.z1 = Math.max(seen.z1, z);
        continue;
      }
      const type = typeOf(id);
      const category = type && poiCategoryOf(type);
      if (!type || !category) continue;
      found.set(id, { type, category, x0: x, z0: z, x1: x, z1: z });
    }
  }
  return [...found].map(([id, b]) => ({
    key: id,
    x: ox + (b.x0 + b.x1 + 1) / 2,
    z: oz + (b.z0 + b.z1 + 1) / 2,
    name: BUILDING_DEFS[b.type].label,
    category: b.category,
    town,
  }));
}
