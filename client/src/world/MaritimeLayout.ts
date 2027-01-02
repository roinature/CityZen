import { BuildingType } from '@cityzen/shared';
import type { BoatKind } from './BoatManager.js';

export const MARINA_PITCH = .68;
export const MARINA_FIRST_SLIP = 1.05;
export const MARINA_PIER_LENGTH = 7.55;
export const MARINA_OUTER_PIER_END = 10.6;
export const MARINA_OUTER_PIER_WIDTH = 1.15;
export const MARINA_SPINE_WIDTH = .88;
export const MARINA_FINGER_REACH = 1.38;
export const CARGO_QUAY_LENGTH = 6;
export const CARGO_QUAY_WIDTH = 3.8;
export const FREIGHT_SHIP_LENGTH = 5.6;
export const FREIGHT_SHIP_BEAM = FREIGHT_SHIP_LENGTH * .204;
export const FREIGHT_BERTH_GAP = .74;
export const FREIGHT_BAY_OFFSETS = [.18, -.175] as const;
export const FREIGHT_CRANE_LIFT = 1.1;
export const MARITIME_DECK_TOP = .064;
/** From the quay out to the middle of a moored ferry: its bow ramp spans the gap. */
export const FERRY_BERTH_OUT = 2.14;
/** Lot of the ferry terminal, in the moored ferry's frame (along it, and across to starboard): where cars wait and go. */
export const FERRY_YARD = {
  /** Middle of each lane cars wait in, and of the first and second car in it. */
  lanes: [-.42, -.63, -.84],
  waits: [3, 3.43],
  /** Way ashore from the ramp. */
  exitLane: .14,
  /** Vehicle hall, with a way in for cars off the ferry and one out for cars to it. */
  hall: { along0: 2.74, along1: 4.1, across0: .52, across1: 1.44 },
  portalIn: 3.08,
  portalOut: 3.9,
} as const;

export interface MaritimeSlot {
  suffix: string;
  alongOffset: number;
  outDist: number;
  bowIn: boolean;
  boardSide?: number;
  kinds: readonly BoatKind[];
  /** Staging point and unit bow direction in the model's along/out coordinates. */
  approach?: { along: number; out: number };
  /** Staging distances to fall back on where the water is narrower. */
  nearer?: readonly number[];
  bow?: { along: number; out: number };
  /** Seconds a boat lies here at least, where that is longer than usual. */
  stay?: number;
}

const MARINA_SUPERYACHT_BERTH: MaritimeSlot = {
  suffix: 'superyacht',
  alongOffset: MARINA_OUTER_PIER_WIDTH / 2 + .335,
  outDist: 9.15,
  bowIn: true,
  approach: { along: MARINA_OUTER_PIER_WIDTH / 2 + .335, out: 12.65 },
  bow: { along: 0, out: -1 },
  kinds: ['superyacht'],
};

/** Two river boats lie with their bows on a ghat's steps, either side of the bathers (see riverGhatLayout.json). */
const STEP_LANDINGS: readonly MaritimeSlot[] = [-1, 1].map(side => ({
  suffix: side < 0 ? 'steps' : 'steps-2', alongOffset: side * .74, outDist: .41, bowIn: true,
  approach: { along: side * .74, out: 3 }, nearer: [2.4, 1.6], bow: { along: 0, out: -1 }, kinds: ['fishing', 'sailboat'], stay: 32,
}));

/** Canonical north-facing layout, shared by visible landing structures and boat navigation. */
export function maritimeSlots(type: BuildingType, superyachtAccess = true, landing?: 'steps'): readonly MaritimeSlot[] {
  switch (type) {
    case BuildingType.WATERFRONT_MARINA: {
      const regularSlips = [-1, 1].flatMap(side => Array.from({ length: 10 }, (_, i): MaritimeSlot => {
        const outDist = MARINA_FIRST_SLIP + i * MARINA_PITCH;
        return {
          suffix: `${side < 0 ? 'west' : 'east'}-${i + 1}`,
          alongOffset: side * .96,
          outDist,
          bowIn: true,
          approach: { along: side * 2.05, out: outDist },
          bow: { along: -side, out: 0 },
          kinds: ['sailboat', 'yacht'],
        };
      }));
      return superyachtAccess ? [MARINA_SUPERYACHT_BERTH, ...regularSlips] : regularSlips;
    }
    case BuildingType.WATERFRONT_PORT:
      return [-1, 1].map(side => ({
        suffix: side < 0 ? 'quay' : 'quay-2',
        alongOffset: side * (CARGO_QUAY_WIDTH / 2 + FREIGHT_BERTH_GAP),
        outDist: CARGO_QUAY_LENGTH / 2,
        bowIn: true,
        boardSide: side,
        approach: { along: side * (CARGO_QUAY_WIDTH / 2 + FREIGHT_BERTH_GAP), out: CARGO_QUAY_LENGTH + 3.35 },
        bow: { along: 0, out: -1 },
        kinds: ['cargo'],
      }));
    case BuildingType.WATERFRONT_FERRY: return [
      {
        suffix: 'slip', alongOffset: 0, outDist: FERRY_BERTH_OUT, bowIn: true,
        approach: { along: 0, out: 7 }, nearer: [6, 5], bow: { along: 0, out: -1 }, kinds: ['ferry'],
      },
    ];
    case BuildingType.WATERFRONT_DOCK: return landing === 'steps' ? STEP_LANDINGS : [
      { suffix: 'pier', alongOffset: .05, outDist: .68, bowIn: false, kinds: ['fishing', 'yacht', 'sailboat'] },
    ];
    default: return [
      { suffix: 'quay', alongOffset: -.15, outDist: 1.25, bowIn: false, kinds: ['cargo', 'cargo', 'fishing'] },
    ];
  }
}

export function maritimeDeckExtent(type: BuildingType, superyachtAccess = true): { width: number; length: number } | undefined {
  if (type === BuildingType.WATERFRONT_MARINA) {
    return { width: MARINA_FINGER_REACH * 2, length: superyachtAccess ? MARINA_OUTER_PIER_END : MARINA_PIER_LENGTH };
  }
  if (type === BuildingType.WATERFRONT_PORT) return { width: CARGO_QUAY_WIDTH, length: CARGO_QUAY_LENGTH };
  // The slip itself: other boats keep out of it.
  if (type === BuildingType.WATERFRONT_FERRY) return { width: 3, length: 4 };
  return undefined;
}
