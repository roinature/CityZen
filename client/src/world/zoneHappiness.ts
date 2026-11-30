import {
  BuildingType,
  calculateBudgetPenalty,
  calculateCityMaslowCapacity,
  calculateLocalMaslowTargets,
  calculateTaxPenalty,
  getPersonHappiness,
  type CityState,
  type ResidentCluster,
} from '@cityzen/shared';

export interface ZoneHappiness {
  zoneId: string;
  x: number;
  z: number;
  population: number;
  /** 0–100: the happiness residents of this home are trending toward. */
  happiness: number;
}

/**
 * Per-home happiness, using the same neighbourhood model as the simulation
 * (WorldTickEngine): radius-limited services only count for homes in reach,
 * and budget / tax penalties scale every target. Only occupied homes are listed.
 */
export function computeZoneHappiness(state: CityState): ZoneHappiness[] {
  const zones = new Map(
    state.buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL).map(b => [b.id, b] as const),
  );
  const clusters: ResidentCluster[] = (state.resources.zonePopulations ?? []).flatMap(entry => {
    const zone = zones.get(entry.buildingId);
    return zone && entry.population > 0
      ? [{ zoneId: zone.id, x: zone.position.x, z: zone.position.z, population: entry.population }]
      : [];
  });
  if (clusters.length === 0) return [];

  const population = Math.max(state.resources.population, clusters.reduce((s, c) => s + c.population, 0));
  const local = calculateLocalMaslowTargets(calculateCityMaslowCapacity(state), clusters, population);
  const penalty = calculateBudgetPenalty(state.resources.money) * calculateTaxPenalty(state.resources);

  return clusters.map(c => {
    const targets = { ...local.byZone.get(c.zoneId)! };
    if (penalty !== 1) {
      for (const need of Object.keys(targets) as Array<keyof typeof targets>) targets[need] *= penalty;
    }
    const happiness = Math.max(0, Math.min(100, getPersonHappiness(targets)));
    return { zoneId: c.zoneId, x: c.x, z: c.z, population: c.population, happiness };
  });
}

/** Happiness bands shared by the map tint, legend and inspector. */
export const HAPPINESS_BANDS = [
  { min: 70, color: '#69f0ae', label: 'Happy (70+)' },
  { min: 50, color: '#d4e157', label: 'Content (50–69)' },
  { min: 35, color: '#ffab40', label: 'Unhappy (35–49)' },
  { min: 0, color: '#ff5252', label: 'Miserable (<35)' },
] as const;

/** Continuous red → amber → green colour for a 0–100 happiness value. */
export function happinessColorHex(h: number): string {
  const stops: Array<[number, [number, number, number]]> = [
    [20, [0xff, 0x52, 0x52]],
    [45, [0xff, 0xab, 0x40]],
    [60, [0xd4, 0xe1, 0x57]],
    [80, [0x69, 0xf0, 0xae]],
  ];
  if (h <= stops[0][0]) return rgbHex(stops[0][1]);
  for (let i = 1; i < stops.length; i++) {
    const [h1, c1] = stops[i];
    if (h <= h1) {
      const [h0, c0] = stops[i - 1];
      const t = (h - h0) / (h1 - h0);
      return rgbHex([0, 1, 2].map(k => Math.round(c0[k] + (c1[k] - c0[k]) * t)) as [number, number, number]);
    }
  }
  return rgbHex(stops[stops.length - 1][1]);
}

function rgbHex([r, g, b]: [number, number, number]): string {
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
