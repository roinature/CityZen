import { BuildingType, type PlacedBuilding, type Position } from '@cityzen/shared';

import { seededRandom } from './countryTrees.js';

/**
 * Where a working farm's tractor is parked and where its hands work. The distances are in cells from the
 * farm's corner and follow the sheds, rows, pastures and yards that FarmModels.rebuild lays out: keep the two in step.
 */

export interface Rect { x: number; z: number; w: number; d: number }
/** A place to stand. A person at yaw 0 looks along +z, and at π/2 along +x. */
export interface WorkSpot extends Position { yaw: number }

/** Crop rows: how far in from the edge the first lies, and the distance from each to the next. */
export const CROP_ROW_START = 0.30;
export const CROP_ROW_PITCH = 0.23;
/** The middle of the bare strip between a row and the next, measured from the row's near edge. */
const BETWEEN_ROWS = 0.19;
/** A cattle or horse farm: how far its barn and lean-to reach along the front edge, whatever the farm's size, and where the pasture fence runs. */
const BARN_END = 2.25;
const PASTURE_FENCE = 1.57;
/** Most hands drawn on one farm. */
const MOST_HANDS = 3;

function workingFarm(b: PlacedBuilding): b is PlacedBuilding & { farm: NonNullable<PlacedBuilding['farm']> } {
  return b.type === BuildingType.ZONE_AGRICULTURE && !!b.farm && !!b.developmentLevel;
}

/** The packed earth round a crop farm's shed, where the tractor stands. The crop rows stop short of it. */
export function cropYard(farm: Position): Rect {
  return { x: farm.x + 0.06, z: farm.z + 0.08, w: 1.72, d: 0.66 };
}

/** Where a farm keeps its tractor, as a vehicle is placed (yaw 0 faces +x); null for a farm without one. */
export function farmTractorSpot(b: PlacedBuilding): (Position & { yaw: number }) | null {
  if (!workingFarm(b) || b.farm.use !== 'crops') return null;
  // Beside the shed, past the dog.
  return { x: b.position.x + 1.42, z: b.position.z + 0.41, yaw: 0 };
}

/**
 * The round each hand of a working farm walks: a few spots to work at, in order, and then round again.
 * A straight walk from each spot to the next (and from the last to the first) is clear of the farm's buildings and fences.
 */
export function farmWorkRounds(b: PlacedBuilding): WorkSpot[][] {
  if (!workingFarm(b)) return [];
  const { x, z } = b.position;
  const { w, d, use } = b.farm;
  const random = seededRandom(x * 92821 + z * 68917 + 7);
  const between = (lo: number, hi: number) => lo + (hi - lo) * random();
  const hands = Math.min(MOST_HANDS, Math.max(1, Math.round(w * d / 12)));
  const rounds: WorkSpot[][] = [];

  for (let k = 0; k < hands; k++) {
    // Each hand keeps to a stretch of its own, so two are not sent to one spot.
    const stretch = (lo: number, hi: number) => between(lo + (hi - lo) * k / hands, lo + (hi - lo) * (k + 0.8) / hands);
    if (use === 'crops') {
      const horizontal = w >= d;
      const rows = Math.floor(((horizontal ? d : w) - 0.65) / CROP_ROW_PITCH);
      const yard = cropYard(b.position);
      // Between two rows, beyond the yard at the rows' near end.
      const clear = horizontal ? yard.x + yard.w - x + 0.2 : yard.z + yard.d - z + 0.2;
      const field = (): WorkSpot => {
        const across = CROP_ROW_START + Math.floor(random() * Math.max(1, rows - 1)) * CROP_ROW_PITCH + BETWEEN_ROWS;
        const along = stretch(clear, (horizontal ? w : d) - 0.5);
        const turned = random() < 0.5;
        return horizontal ? { x: x + along, z: z + across, yaw: turned ? Math.PI : 0 }
          : { x: x + across, z: z + along, yaw: turned ? -Math.PI / 2 : Math.PI / 2 };
      };
      // The first hand also calls at the shed's door.
      rounds.push(k ? [field(), field(), field()] : [{ x: x + 0.40, z: z + 0.71, yaw: Math.PI }, field(), field()]);
    } else if (use === 'greenhouse') {
      const rows = Math.max(2, Math.floor((d - 0.45) / 0.9));
      const depth = (d - 0.65) / rows;
      // Along the path past the ends of the glasshouses, on either side.
      const east = k % 2 === 1;
      const path = (east ? x + w - 0.2 : x + 0.2) + (k > 1 ? 0.07 : 0) * (east ? 1 : -1);
      const first = Math.floor(random() * rows);
      rounds.push([0, 1, 2].map(i => ({
        x: path, z: z + 0.325 + ((first + i) % rows + 0.5 + between(-0.2, 0.2)) * depth, yaw: east ? -Math.PI / 2 : Math.PI / 2,
      })));
    } else if (use === 'cattle' || use === 'horse') {
      // On the open ground past the barn's end, between the farm's front edge and the pasture fence.
      const rail = z + PASTURE_FENCE - 0.11;
      const fence = (): WorkSpot => ({ x: x + stretch(BARN_END + 0.2, w - 0.45), z: rail, yaw: 0 });
      rounds.push([
        { x: x + stretch(BARN_END + 0.2, w - 0.4), z: z + stretch(0.45, 1.05), yaw: -Math.PI / 2 },
        fence(),
        fence(),
      ]);
    } else {
      const rows = Math.max(1, Math.floor((d - 0.30) / 1.5));
      const depth = (d - 0.45) / rows;
      const yard = Math.min(0.58, depth - 0.66);
      // Down the path past the ends of the houses and their yards.
      const path = x + 0.25 - (k >= rows ? 0.09 : 0);
      const row = (i: number) => z + 0.35 + (i % rows) * depth;
      rounds.push([
        { x: path, z: row(k) + between(0.15, 0.35), yaw: Math.PI / 2 },
        { x: path, z: row(k) + 0.58 + yard * between(0.25, 0.75), yaw: Math.PI / 2 },
        { x: path, z: row(k + 1) + between(0.15, 0.35), yaw: Math.PI / 2 },
      ]);
    }
  }
  return rounds;
}
