import { BuildingType, getEffectiveSize, type PlacedBuilding } from '@cityzen/shared';
import { worksFamily } from './IndustrialWorks.js';
import type { PortTruckBay } from './FreightPortOperations.js';
import { DX, DZ, type RoadNetwork, type Tile } from './traffic/RoadNetwork.js';

export interface FreightStop {
  x: number;
  z: number;
  dir: number;
  arrival: Tile;
  departure: Tile;
}

function throughTile(tile: Tile | null | undefined, dir: number): tile is Tile {
  return !!tile?.connected && !tile.junction && !tile.roundabout && !tile.railCrossing
    && !!(tile.links & (1 << dir)) && !!(tile.links & (1 << ((dir + 2) & 3)));
}

export function freightWarehouse(building: PlacedBuilding): boolean {
  if (building.type !== BuildingType.ZONE_INDUSTRIAL || !(building.developmentLevel && building.developmentLevel > 0)) return false;
  const family = worksFamily(building.position.x, building.position.z);
  return family === 'warehouse' || family === 'logistics';
}

export function portTruckStop(net: RoadNetwork, building: PlacedBuilding, bay: PortTruckBay): FreightStop | null {
  const { w, d } = getEffectiveSize(building.type, building.orientation);
  const { x, z } = building.position;
  const inlandX = -bay.dz, inlandZ = bay.dx;
  const dir = DX.findIndex((dx, i) => dx === -bay.dx && DZ[i] === -bay.dz);
  if (dir < 0) return null;

  const candidates: Tile[] = [];
  const span = inlandX ? d : w;
  for (let i = 0; i < span; i++) {
    const tile = net.tileAt(inlandX < 0 ? x - 1 : inlandX > 0 ? x + w : x + i,
      inlandZ < 0 ? z - 1 : inlandZ > 0 ? z + d : z + i);
    if (throughTile(tile, dir)) candidates.push(tile);
  }
  const ahead = (tile: Tile) => (tile.x + .5 - bay.x) * DX[dir] + (tile.z + .5 - bay.z) * DZ[dir];
  const arrival = candidates.filter(tile => ahead(tile) < -.32 && ahead(tile) > -1.7).sort((a, b) => ahead(b) - ahead(a))[0];
  const departure = candidates.filter(tile => ahead(tile) > .32 && ahead(tile) < 1.7).sort((a, b) => ahead(a) - ahead(b))[0];
  return arrival && departure ? { x: bay.x, z: bay.z, dir, arrival, departure } : null;
}

export function warehouseTruckStops(net: RoadNetwork, building: PlacedBuilding): FreightStop[] {
  const { x, z } = building.position;
  const { w, d } = getEffectiveSize(building.type, building.orientation);
  const stops: FreightStop[] = [];
  for (let side = 0; side < 4; side++) {
    const span = DX[side] ? d : w;
    // Prefer the lane beside the loading bay. The opposite heading lets a
    // truck use a driveway on a one-direction loop when the near lane has no round trip.
    for (const dir of [(side + 3) & 3, (side + 1) & 3]) {
      for (let i = 0; i < span; i++) {
        const tile = net.tileAt(DX[side] > 0 ? x - 1 : DX[side] < 0 ? x + w : x + i,
          DZ[side] > 0 ? z - 1 : DZ[side] < 0 ? z + d : z + i);
        if (!throughTile(tile, dir)) continue;
        const departure = net.neighbor(tile, dir);
        if (!throughTile(departure, dir)) continue;
        stops.push({
          x: tile.x + .5 + DX[side] * .48 + DX[dir] * .36,
          z: tile.z + .5 + DZ[side] * .48 + DZ[dir] * .36,
          dir, arrival: tile, departure,
        });
      }
    }
  }
  return stops;
}
