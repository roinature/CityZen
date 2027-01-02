import { BUILDING_DEFS, BuildingType, getCultureBuildingLabel, isStuntPiece, type CultureConfig, type Grid } from '@cityzen/shared';
import type { FloorPlan } from '../floorplans/FloorPlan.js';
import { FLOOR_PLANS } from '../floorplans/index.js';
import type { BuildingEntrance } from './ObstacleMap.js';
import { getShopInfo } from './PlayerWallet.js';

/**
 * The kinds of place the explore maps point out. Only places the explorer can
 * do something at are shown: go in, shop, fix or fuel a car, take a boat, ride
 * a stunt track. Scenery (parks, monuments, car parks) is left out.
 */
export type PoiCategory = 'shop' | 'health' | 'police' | 'fire' | 'education' | 'civic' | 'culture' | 'transport' | 'car' | 'boat' | 'stunt';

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
  culture: { label: 'Culture', icon: '🎭', color: '#d4589a' },
  transport: { label: 'Transport', icon: '🚉', color: '#2fa6b3' },
  car: { label: 'Car services', icon: '⛽', color: '#9b7b45' },
  boat: { label: 'Boats', icon: '⚓', color: '#2f7fc1' },
  stunt: { label: 'Stunts', icon: '🏁', color: '#b8433f' },
};

/** Buildings with rooms to walk into (see FLOOR_PLANS). */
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
  [BuildingType.EDU_ELEMENTARY]: 'education',
  [BuildingType.EDU_HIGH_SCHOOL]: 'education',
  [BuildingType.EDU_UNIVERSITY]: 'education',
  [BuildingType.EDU_LIBRARY]: 'education',
  [BuildingType.GOV_CITY_HALL]: 'civic',
  [BuildingType.GOV_COURTHOUSE]: 'civic',
  [BuildingType.GOV_PARLIAMENT]: 'civic',
  [BuildingType.TOUR_MUSEUM]: 'culture',
  [BuildingType.ART_GALLERY]: 'culture',
  [BuildingType.ART_THEATER]: 'culture',
  [BuildingType.ART_CONCERT_HALL]: 'culture',
  [BuildingType.TRANS_BUS_DEPOT]: 'transport',
  [BuildingType.TRANS_TRAIN_STATION]: 'transport',
};

/** Places used from outside: a forecourt to stop on, or a quay boats moor at. */
const OUTDOOR_CATEGORY: Partial<Record<BuildingType, PoiCategory>> = {
  [BuildingType.AUTO_GARAGE]: 'car',
  [BuildingType.GAS_STATION]: 'car',
  [BuildingType.TRANS_HARBOR]: 'boat',
  [BuildingType.WATERFRONT_DOCK]: 'boat',
  [BuildingType.WATERFRONT_FERRY]: 'boat',
  [BuildingType.WATERFRONT_MARINA]: 'boat',
  [BuildingType.WATERFRONT_PORT]: 'boat',
};

/** Which building a door's floor plan belongs to. */
const TYPE_BY_PLAN = new Map(Object.entries(FLOOR_PLANS).map(([type, plan]) => [plan, type as BuildingType] as [FloorPlan, BuildingType]));

/** A place on the explore map, in cells of the town on screen. */
export interface Poi {
  /** Stable while the place stands: its door's key, or its building's id. */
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

/** The buildings and shops whose doors open to the explorer, each at its street door, offset by (ox, oz) cells. */
export function doorPois(doors: readonly BuildingEntrance[], ox: number, oz: number, town?: string): Poi[] {
  const pois: Poi[] = [];
  for (const door of doors) {
    const at = { key: door.key, x: ox + door.x, z: oz + door.z, town };
    if (door.shop) {
      const shop = getShopInfo(door.shop);
      pois.push({ ...at, name: shop.name, category: 'shop', icon: shop.icon });
      continue;
    }
    // Homes open too, but there is one on every lot: they would bury the rest.
    const type = door.floorPlan && TYPE_BY_PLAN.get(door.floorPlan);
    const category = type && CATEGORY_BY_TYPE[type];
    if (category) pois.push({ ...at, name: door.name ?? BUILDING_DEFS[type].label, category });
  }
  return pois;
}

/**
 * The places on one tile that are used from outside, offset by (ox, oz)
 * cells: car services, moorings and stunt tracks. A run of touching stunt
 * pieces is one place.
 */
export function outdoorPois(grid: Grid, typeOf: (id: string) => BuildingType | undefined, ox: number, oz: number, town?: string, culture?: CultureConfig): Poi[] {
  const found = new Map<string, { type: BuildingType; x0: number; z0: number; x1: number; z1: number }>();
  const stunts = new Map<string, { x: number; z: number; id: string; type: BuildingType }>();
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
      if (!type) continue;
      if (isStuntPiece(type)) stunts.set(`${x},${z}`, { x, z, id, type });
      else if (OUTDOOR_CATEGORY[type]) found.set(id, { type, x0: x, z0: z, x1: x, z1: z });
    }
  }
  const pois: Poi[] = [...found].map(([id, b]) => ({
    key: id,
    x: ox + (b.x0 + b.x1 + 1) / 2,
    z: oz + (b.z0 + b.z1 + 1) / 2,
    name: getCultureBuildingLabel(b.type, BUILDING_DEFS[b.type].label, culture),
    category: OUTDOOR_CATEGORY[b.type]!,
    ...(culture?.buildingOverrides?.[b.type]?.mapIcon && { icon: culture.buildingOverrides[b.type]!.mapIcon }),
    town,
  }));
  for (const [start, first] of stunts) {
    stunts.delete(start);
    const track = [first];
    // `track` grows as its neighbours are found.
    for (const piece of track) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${piece.x + dx},${piece.z + dz}`;
        const next = stunts.get(key);
        if (!next) continue;
        stunts.delete(key);
        track.push(next);
      }
    }
    pois.push({
      key: first.id, x: ox + first.x + 0.5, z: oz + first.z + 0.5,
      name: track.length > 1 ? 'Stunt track' : BUILDING_DEFS[first.type].label, category: 'stunt', town,
    });
  }
  return pois;
}
