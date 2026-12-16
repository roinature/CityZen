export type Offset = readonly [dx: number, dz: number];
export const CARDINAL: readonly Offset[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export interface Field {
  dist: Float64Array;
  prev: Int32Array;
}

/** Dijkstra over grid cells. Entering a cell costs `cellCost` (Infinity blocks it). */
export function searchField(size: number, sources: ReadonlyMap<number, number>, steps: readonly Offset[], cellCost: Float64Array): Field {
  const dist = new Float64Array(size * size).fill(Infinity);
  const prev = new Int32Array(size * size).fill(-1);
  const heap: Array<[number, number]> = [];
  const push = (d: number, cell: number) => {
    let i = heap.length;
    heap.push([d, cell]);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent][0] <= heap[i][0]) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let next = i;
        for (const child of [2 * i + 1, 2 * i + 2]) {
          if (child < heap.length && heap[child][0] < heap[next][0]) next = child;
        }
        if (next === i) break;
        [heap[next], heap[i]] = [heap[i], heap[next]];
        i = next;
      }
    }
    return top;
  };

  for (const [cell, d] of sources) {
    if (d < dist[cell]) {
      dist[cell] = d;
      push(d, cell);
    }
  }
  while (heap.length) {
    const [d, cell] = pop();
    if (d > dist[cell]) continue;
    const x = Math.floor(cell / size);
    const z = cell % size;
    for (const [dx, dz] of steps) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      const next = nx * size + nz;
      const nd = d + cellCost[next];
      if (nd < dist[next]) {
        dist[next] = nd;
        prev[next] = cell;
        push(nd, next);
      }
    }
  }
  return { dist, prev };
}
