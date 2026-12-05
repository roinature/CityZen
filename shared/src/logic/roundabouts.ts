import { BuildingType, type PlacedBuilding, type RoundaboutType } from '../types/building.js';
import type { Position } from '../types/grid.js';
import { BUILDING_DEFS } from '../constants/buildings.js';

/** The one toolbar tool selects a persisted variant from roads it will connect to.
 * Use the initial 3x3 footprint so a larger model cannot attract unrelated roads.
 * Empty ground defaults to a street roundabout. Mixed roads use the highest tier.
 */
export function resolveRoundaboutType(position: Position, buildings: readonly PlacedBuilding[]): RoundaboutType {
  let tier = -1;
  const roads = [BuildingType.ROAD_DIRT, BuildingType.ROAD_STREET, BuildingType.ROAD_AVENUE, BuildingType.ROAD_HIGHWAY];
  for (const b of buildings) {
    const rank = roads.indexOf(b.type);
    if (rank < 0 || rank <= tier) continue;
    const size = BUILDING_DEFS[b.type].size;
    const w = b.orientation === 'NS' ? size.d : size.w;
    const d = b.orientation === 'NS' ? size.w : size.d;
    const x = b.position.x, z = b.position.z;
    const overlapX = x < position.x + 3 && x + w > position.x;
    const overlapZ = z < position.z + 3 && z + d > position.z;
    const touchesX = x + w === position.x || x === position.x + 3;
    const touchesZ = z + d === position.z || z === position.z + 3;
    const ns = b.orientation === 'NS';
    const narrow = w === 1 && d === 1;
    if ((overlapX && overlapZ) || (overlapZ && touchesX && (narrow || !ns)) || (overlapX && touchesZ && (narrow || ns))) tier = rank;
  }
  const variants: readonly RoundaboutType[] = [
    BuildingType.ROAD_ROUNDABOUT_DIRT, BuildingType.ROAD_ROUNDABOUT,
    BuildingType.ROAD_ROUNDABOUT_AVENUE, BuildingType.ROAD_ROUNDABOUT_HIGHWAY,
  ];
  return variants[tier < 0 ? 1 : tier];
}

/** Keep the tool's original center when the selected model needs more land. */
export function resolveRoundaboutPlacement(position: Position, buildings: readonly PlacedBuilding[]): { type: RoundaboutType; pos: Position } {
  const type = resolveRoundaboutType(position, buildings);
  const inset = (BUILDING_DEFS[type].size.w - 3) / 2;
  return { type, pos: { x: position.x - inset, z: position.z - inset } };
}

/** Shared by geometry and vehicle paths, in grid cells. */
export function getRoundaboutGeometry(type: BuildingType): { radius: number; islandRadius: number; laneRadius: number; lanes: number } {
  const radius = BUILDING_DEFS[type].size.w / 2;
  return { radius, islandRadius: radius * 0.45, laneRadius: radius * 0.7,
    lanes: type === BuildingType.ROAD_ROUNDABOUT_HIGHWAY ? 3 : type === BuildingType.ROAD_ROUNDABOUT_AVENUE ? 2 : 1 };
}
