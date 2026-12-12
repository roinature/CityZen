import { BuildingType } from '@cityzen/shared';
import type { BoatKind } from './BoatManager.js';

export interface MaritimeSlot {
  suffix: string;
  alongOffset: number;
  outDist: number;
  bowIn: boolean;
  kinds: readonly BoatKind[];
}

/** Canonical north-facing layout, shared by visible landing structures and boat navigation. */
export function maritimeSlots(type: BuildingType): readonly MaritimeSlot[] {
  switch (type) {
    case BuildingType.WATERFRONT_MARINA: return [
      { suffix: 'a', alongOffset: -.65, outDist: .72, bowIn: true, kinds: ['sailboat', 'yacht'] },
      { suffix: 'b', alongOffset: .65, outDist: .72, bowIn: true, kinds: ['yacht', 'sailboat'] },
    ];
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
