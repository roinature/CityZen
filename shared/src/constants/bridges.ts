import { MAX_BUILDING_UPGRADE_LEVEL, isRoad, type PlacedBuilding } from '../types/building.js';
import { BRIDGE_COST_PER_CELL } from './buildings.js';

/** What a road bridge is built as. `standard` is the plain deck a new bridge starts with. */
export const BRIDGE_STYLES = ['standard', 'stone', 'arch', 'truss', 'suspension', 'cable_stayed'] as const;
export type BridgeStyle = (typeof BRIDGE_STYLES)[number];

export const BRIDGE_STYLE_LABELS: Record<BridgeStyle, string> = {
  standard: 'Standard',
  stone: 'Stone',
  arch: 'Steel Arch',
  truss: 'Truss',
  suspension: 'Suspension',
  cable_stayed: 'Cable-Stayed',
};

/** Paint on a bridge's steelwork. `steel` is the default. */
export const BRIDGE_PAINTS = ['steel', 'white', 'orange', 'red', 'green', 'blue'] as const;
export type BridgePaint = (typeof BRIDGE_PAINTS)[number];

export const BRIDGE_PAINT_DEFS: Record<BridgePaint, { label: string; color: number }> = {
  steel: { label: 'Steel Grey', color: 0x5c6b77 },
  white: { label: 'White', color: 0xe4e8ea },
  orange: { label: 'International Orange', color: 0xc0432b },
  red: { label: 'Barn Red', color: 0x8c2f2f },
  green: { label: 'Heritage Green', color: 0x3f6f58 },
  blue: { label: 'Harbour Blue', color: 0x3a6793 },
};

export interface BridgeUpgradeTier {
  tier: 1 | 2 | 3;
  name: string;
  description: string;
  /** $ per tile of bridge over water. */
  costPerCell: number;
  /** Cumulative multiplier on how fast traffic drives over the bridge. */
  speedMultiplier: number;
  /** Cumulative multiplier on the road's upkeep. */
  upkeepMultiplier: number;
}

const perCell = (share: number): number => Math.round(BRIDGE_COST_PER_CELL * share / 1000) * 1000;

export const BRIDGE_UPGRADES: readonly BridgeUpgradeTier[] = [
  {
    tier: 1, name: 'Reinforced Deck', description: 'Stiffer joints and heavy steel railings let traffic cross faster.',
    costPerCell: perCell(0.25), speedMultiplier: 1.15, upkeepMultiplier: 1.25,
  },
  {
    tier: 2, name: 'Lit Crossing', description: 'Street lamps along both sides keep traffic moving after dark.',
    costPerCell: perCell(0.5), speedMultiplier: 1.3, upkeepMultiplier: 1.55,
  },
  {
    tier: 3, name: 'Landmark Bridge', description: 'A smooth expressway surface, with light strips tracing the whole span.',
    costPerCell: perCell(0.75), speedMultiplier: 1.5, upkeepMultiplier: 1.9,
  },
];

/** The upgrade tier a road was given as part of a bridge, or 0. Roads can't move, so only bridges have one. */
export function getBridgeLevel(building: Pick<PlacedBuilding, 'type' | 'bridgeLevel'>): number {
  if (!isRoad(building.type)) return 0;
  return Math.max(0, Math.min(MAX_BUILDING_UPGRADE_LEVEL, Math.round(building.bridgeLevel ?? 0)));
}

export function getBridgeSpeedMultiplier(building: Pick<PlacedBuilding, 'type' | 'bridgeLevel'>): number {
  return BRIDGE_UPGRADES[getBridgeLevel(building) - 1]?.speedMultiplier ?? 1;
}

export function getBridgeUpkeepMultiplier(building: Pick<PlacedBuilding, 'type' | 'bridgeLevel'>): number {
  return BRIDGE_UPGRADES[getBridgeLevel(building) - 1]?.upkeepMultiplier ?? 1;
}
