export type UtilityLayer = 'surface' | 'power' | 'water' | 'sewage';

export interface Position {
  x: number;
  z: number;
}

export interface GridCell {
  /** Coarse lookup only: several disjoint polygon lots may intersect one cell. */
  parcelIds?: string[];
  terrain?: 'water' | 'steep';
  buildingId: string | null;
  railId?: string | null;
  powerLineId?: string | null;
  waterPipeId?: string | null;
  sewagePipeId?: string | null;
}

export type Grid = GridCell[][];
