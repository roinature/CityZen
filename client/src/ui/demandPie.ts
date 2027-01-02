import type { DemandState } from '@cityzen/shared';
import { DEMAND_NAMES, type DemandKind } from './demandAdvice.js';

/** Zone colours, as on the toolbar's demand meters and the town labels. */
export const DEMAND_COLORS: Record<DemandKind, string> = {
  residential: '#66BB6A', commercial: '#42A5F5', industrial: '#FFA726',
};
export const DEMAND_KINDS: readonly DemandKind[] = ['residential', 'commercial', 'industrial'];

/** Demand as the meters show it: from -1 to 1, and 0 when there is no telling. */
export const clampDemand = (value: number): number => Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0));

/** Demand in words: "+40%", "-15%" or "0%". */
export function demandPercent(value: number): string {
  const pct = Math.round(clampDemand(value) * 100);
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

/**
 * A circle with a third for each zone, filled clockwise as far as that zone is wanted.
 * The rest of a third stays a faint shade of its colour; a zone nobody wants is faint throughout.
 */
export function demandCircle(demand: DemandState): { background: string; text: string } {
  const third = 100 / DEMAND_KINDS.length;
  const slices = DEMAND_KINDS.flatMap((kind, i) => {
    const color = DEMAND_COLORS[kind];
    const from = i * third;
    const full = from + third * Math.max(0, clampDemand(demand[kind]));
    return [
      `${color} ${from.toFixed(1)}% ${full.toFixed(1)}%`,
      `color-mix(in srgb, ${color} 26%, #15221b) ${full.toFixed(1)}% ${(from + third).toFixed(1)}%`,
    ];
  });
  return {
    background: `conic-gradient(${slices.join(', ')})`,
    text: DEMAND_KINDS.map(kind => `${DEMAND_NAMES[kind].toLowerCase()} ${demandPercent(demand[kind])}`).join(', '),
  };
}
