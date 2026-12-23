import { isRoadDrivable, type PlacedBuilding } from '../types/building.js';
import { getEffectiveSize } from './placement.js';

/** Key of a cell in the set `findUnconnectedRoadCells` returns. */
export const roadCellKey = (x: number, z: number, size: number): number => x * size + z;

interface RoadComponent {
  cells: number[];
  reachesEdge: boolean;
}

/** Connected road cells and whether each network reaches the town boundary. */
export function getRoadComponents(buildings: readonly PlacedBuilding[], size: number): RoadComponent[] {
  const left = new Set<number>();
  for (const b of buildings) {
    if (!isRoadDrivable(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = Math.max(0, b.position.x); x < Math.min(size, b.position.x + w); x++) {
      for (let z = Math.max(0, b.position.z); z < Math.min(size, b.position.z + d); z++) left.add(roadCellKey(x, z, size));
    }
  }

  const components: RoadComponent[] = [];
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
    components.push({ cells: network, reachesEdge: atEdge });
  }

  return components;
}

/**
 * Road cells without a drive to the map edge. With no road reaching the edge,
 * the largest network serves as the town's main road network.
 */
export function findUnconnectedRoadCells(buildings: readonly PlacedBuilding[], size: number): Set<number> {
  const components = getRoadComponents(buildings, size);
  const inland = components.filter(component => !component.reachesEdge);
  if (inland.length === components.length && inland.length) {
    let main = 0;
    inland.forEach((network, i) => { if (network.cells.length > inland[main].cells.length) main = i; });
    inland.splice(main, 1);
  }
  return new Set(inland.flatMap(component => component.cells));
}
