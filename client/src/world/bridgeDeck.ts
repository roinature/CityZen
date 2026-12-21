import {
  getEffectiveSize,
  isRailTrack,
  isRoadDrivable,
  type HeightField,
  type PlacedBuilding,
} from '@cityzen/shared';

/**
 * Road and railway bridges stand high over the water, so ships pass beneath
 * them and the waves never reach the deck. Their approaches ramp up to them
 * along the roads and track on land. Everything drawn on a road (the surface, cars, people, lamps) reads
 * its height from the ground (see ground.ts), so the town's roads are drawn on
 * a ground with the decks raised into it: a DeckGround.
 */

/** Height of a bridge deck over the water, in world units: clear of the tallest ship. */
export const DECK_HEIGHT = 1.1;
/** Cells of road on land that climb up to a deck. */
const RAMP_CELLS = 4;
/** Cells along a bridge from one pier to the next. Ships sail between them. */
export const PIER_SPACING = 4;
/** Where the water is. */
const WATER_Y = 0;

/**
 * Whether a bridge stands on a pier at this cell, which ships must steer round.
 * The piers fall every PIER_SPACING cells along the way the bridge runs: the
 * way its neighbours on the same road or track lie, or failing that, the
 * piece's orientation (a wide road has neighbours both ways).
 */
export function hasBridgePier(
  building: Pick<PlacedBuilding, 'orientation'>,
  x: number,
  z: number,
  same: (x: number, z: number) => boolean,
): boolean {
  const ew = same(x - 1, z) || same(x + 1, z);
  const ns = same(x, z - 1) || same(x, z + 1);
  const alongX = ew !== ns ? ew : (building.orientation ?? 'EW') === 'EW';
  return (alongX ? x : z) % PIER_SPACING === 0;
}

export interface DeckGround extends HeightField {
  /** How far a point is raised above the ground beneath it. */
  liftAt(x: number, z: number): number;
  /** The ground beneath the decks and ramps. */
  readonly base: HeightField | null;
}

export function isDeckGround(field: HeightField | null | undefined): field is DeckGround {
  return !!field && 'liftAt' in field;
}

/**
 * The ground of a town with its bridge decks and ramps raised into it, or
 * the ground itself when the town has no road over water. Buildings keep to
 * the ground: padY and footprintRange are the ground's own.
 */
export function raiseBridgeDecks(
  base: HeightField | null,
  buildings: readonly PlacedBuilding[],
  gridSize: number,
  isWater: (x: number, z: number) => boolean,
): HeightField | null {
  const n = gridSize;
  const index = (x: number, z: number) => x * n + z;
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n;
  const baseAt = (x: number, z: number) => base ? base.heightAt(x, z) : 0;

  // Roads and track alike: where they cross, they stand at one height.
  const way = new Uint8Array(n * n);
  for (const b of buildings) {
    if (!isRailTrack(b.type) && !isRoadDrivable(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) if (inside(x, z)) way[index(x, z)] = 1;
    }
  }

  // Decks: road or track over water, in connected pieces that each stand at one height.
  const deck = new Float32Array(n * n).fill(NaN);
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  let any = false;
  for (let sx = 0; sx < n; sx++) {
    for (let sz = 0; sz < n; sz++) {
      const start = index(sx, sz);
      if (!way[start] || !Number.isNaN(deck[start]) || !isWater(sx, sz)) continue;
      any = true;
      const cells = [[sx, sz]];
      deck[start] = 0;
      // As high as the banks it leaves from, and never lower than ships need.
      let top = WATER_Y + DECK_HEIGHT;
      for (let i = 0; i < cells.length; i++) {
        const [x, z] = cells[i];
        for (const [dx, dz] of sides) {
          const nx = x + dx, nz = z + dz;
          if (!inside(nx, nz) || !way[index(nx, nz)]) continue;
          if (!isWater(nx, nz)) {
            top = Math.max(top, baseAt(nx + 0.5, nz + 0.5));
            continue;
          }
          if (!Number.isNaN(deck[index(nx, nz)])) continue;
          deck[index(nx, nz)] = 0;
          cells.push([nx, nz]);
        }
      }
      for (const [x, z] of cells) deck[index(x, z)] = top;
    }
  }
  if (!any) return base;

  // Ramps: the roads and track on land nearest a deck climb to it.
  const ramp = new Float32Array(n * n);
  const reach = new Float32Array(n * n).fill(NaN);
  const queue: number[] = [];
  for (let i = 0; i < n * n; i++) if (!Number.isNaN(deck[i])) { reach[i] = deck[i]; queue.push(i); }
  const distance = new Int16Array(n * n).fill(-1);
  for (const i of queue) distance[i] = 0;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    const x = Math.floor(i / n), z = i % n;
    if (distance[i] >= RAMP_CELLS) continue;
    for (const [dx, dz] of sides) {
      const nx = x + dx, nz = z + dz;
      if (!inside(nx, nz)) continue;
      const j = index(nx, nz);
      if (!way[j] || distance[j] >= 0) continue;
      distance[j] = distance[i] + 1;
      reach[j] = reach[i];
      ramp[j] = Math.max(0, reach[j] - baseAt(nx + 0.5, nz + 0.5)) * (1 - distance[j] / (RAMP_CELLS + 1));
      queue.push(j);
    }
  }

  // Lift at each cell corner: the most any road or track touching it needs.
  const corners = n + 1;
  const lift = new Float32Array(corners * corners);
  let maxY = -Infinity;
  for (let cx = 0; cx <= n; cx++) {
    for (let cz = 0; cz <= n; cz++) {
      const ground = baseAt(cx, cz);
      let up = 0;
      for (let x = cx - 1; x <= cx; x++) {
        for (let z = cz - 1; z <= cz; z++) {
          if (!inside(x, z)) continue;
          const i = index(x, z);
          if (!Number.isNaN(deck[i])) up = Math.max(up, deck[i] - ground);
          else if (distance[i] > 0) up = Math.max(up, ramp[i]);
        }
      }
      lift[cz * corners + cx] = up;
      maxY = Math.max(maxY, ground + up);
    }
  }

  // Only roads and track are raised: the lots beside a ramp keep to the ground. A point
  // on the line between a road and a lot belongs to the road, so its edge stays up.
  const onRoad = (x: number, z: number) => {
    const fx = Math.floor(x), fz = Math.floor(z);
    for (const cx of x === fx ? [fx - 1, fx] : [fx]) {
      for (const cz of z === fz ? [fz - 1, fz] : [fz]) {
        if (inside(cx, cz) && way[index(cx, cz)]) return true;
      }
    }
    return false;
  };

  // The same two triangles per cell as the ground (see buildHeightField).
  function liftAt(x: number, z: number): number {
    if (!(x >= 0 && z >= 0 && x <= n && z <= n) || !onRoad(x, z)) return 0;
    const x0 = Math.min(n - 1, Math.floor(x));
    const z0 = Math.min(n - 1, Math.floor(z));
    const fx = x - x0;
    const fz = z - z0;
    const at = (cx: number, cz: number) => lift[cz * corners + cx];
    const nw = at(x0, z0);
    const ne = at(x0 + 1, z0);
    const sw = at(x0, z0 + 1);
    if (fx + fz <= 1) return nw + (ne - nw) * fx + (sw - nw) * fz;
    const se = at(x0 + 1, z0 + 1);
    return se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
  }

  let range = base?.range;
  if (base && !range) {
    let min = Infinity, max = -Infinity;
    for (const y of base.cornerY) { min = Math.min(min, y); max = Math.max(max, y); }
    range = { min, max };
  }
  const flat = { min: 0, max: 0 };
  const raised: DeckGround = {
    // A flat town still needs its roads draped over the decks: any scale above 0 does that.
    scale: base?.scale || 1e-6,
    cornerY: base?.cornerY ?? new Float32Array(corners * corners),
    range: { min: (range ?? flat).min, max: Math.max((range ?? flat).max, maxY) },
    base,
    liftAt,
    heightAt: (x, z) => baseAt(x, z) + liftAt(x, z),
    footprintRange: footprint => base?.footprintRange(footprint) ?? flat,
    padY: footprint => base?.padY(footprint) ?? 0,
  };
  return raised;
}
