import { INFRA_TRANS_TYPES, INFRA_WATERFRONT_TYPES, isRailBuilding, isRoad, type BuildingType } from '@cityzen/shared';

const FACILITIES: ReadonlySet<BuildingType> = new Set<BuildingType>([...INFRA_TRANS_TYPES, ...INFRA_WATERFRONT_TYPES]);

/** Whether the Transport layer draws this: roads, railways, and the stations, depots and docks that serve them. */
export function isTransportType(type: BuildingType): boolean {
  return isRoad(type) || isRailBuilding(type) || FACILITIES.has(type);
}
