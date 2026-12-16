import { isRoadDrivable, type PlacedBuilding } from '../types/building.js';
import { getEffectiveSize } from './placement.js';

/** Key of a cell in the set `findUnconnectedRoadCells` returns. */
export const roadCellKey = (x: number, z: number, size: number): number => x * size + z;

/**
 * Cells of every unconnected road: one that no drive leads to from the map
 * edge, so no car can be on it. A town whose roads never reach the edge has
 * its largest road network stand in for the way out; only the rest of its
 * roads are unconnected. Road cells side by side always join.
 */
export function findUnconnectedRoadCells(buildings: readonly PlacedBuilding[], size: number): Set<number> {
  const left = new Set<number>();
  for (const b of buildings) {
    if (!isRoadDrivable(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = Math.max(0, b.position.x); x < Math.min(size, b.position.x + w); x++) {
      for (let z = Math.max(0, b.position.z); z < Math.min(size, b.position.z + d); z++) left.add(roadCellKey(x, z, size));
    }
  }

  const inland: number[][] = [];
  let reachesEdge = false;
  for (const start of left) {
    left.delete(start);
    const network = [start];
    let atEdge = false;
    for (const cell of network) {
      const x = Math.floor(cell / size), z = cell % size;
      if (x === 0 || z === 0 || x === size - 1 || z === size - 1) atEdge = true;
      if (x > 0 && left.delete(cell - size)) network.push(cell - size);
      if (x < size - 1 && left.delete(cell + size)) network.push(cell + size);
      if (z > 0 && left.delete(cell - 1)) network.push(cell - 1);
      if (z < size - 1 && left.delete(cell + 1)) network.push(cell + 1);
    }
    if (atEdge) reachesEdge = true;
    else inland.push(network);
  }

  if (!reachesEdge && inland.length) {
    let main = 0;
    inland.forEach((network, i) => { if (network.length > inland[main].length) main = i; });
    inland.splice(main, 1);
  }
  return new Set(inland.flat());
}
