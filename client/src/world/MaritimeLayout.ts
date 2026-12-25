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
export const MARITIME_DECK_TOP = .064;

export interface MaritimeSlot {
  suffix: string;
  alongOffset: number;
  outDist: number;
  bowIn: boolean;
  kinds: readonly BoatKind[];
  /** Staging point and unit bow direction in the model's along/out coordinates. */
  approach?: { along: number; out: number };
  bow?: { along: number; out: number };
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

/** Canonical north-facing layout, shared by visible landing structures and boat navigation. */
export function maritimeSlots(type: BuildingType, superyachtAccess = true): readonly MaritimeSlot[] {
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
        alongOffset: side * (CARGO_QUAY_WIDTH / 2 + .64),
        outDist: CARGO_QUAY_LENGTH / 2,
        bowIn: true,
        approach: { along: side * (CARGO_QUAY_WIDTH / 2 + .64), out: CARGO_QUAY_LENGTH + 2.3 },
        bow: { along: 0, out: -1 },
        kinds: ['cargo'],
      }));
    case BuildingType.WATERFRONT_FERRY: return [
      { suffix: 'slip', alongOffset: 0, outDist: .78, bowIn: true, kinds: ['ferry'] },
    ];
    case BuildingType.WATERFRONT_DOCK: return [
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
  return undefined;
}
