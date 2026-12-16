import {
  BRIDGE_UPGRADES, getBridgeLevel, type BridgePaint, type BridgeStyle, type BridgeUpgradeTier,
} from '../constants/bridges.js';
import { isRoad, type PlacedBuilding } from '../types/building.js';
import type { Grid } from '../types/grid.js';
import { getBridgeCells, getEffectiveSize } from './placement.js';

/** Every road over water that can be driven along without touching land: upgraded and styled as one. */
export interface Bridge {
  pieces: PlacedBuilding[];
  /** Tiles of deck over water. */
  cells: number;
  style: BridgeStyle;
  paint: BridgePaint;
  /** The tier every piece has reached; a new extension starts at 0. */
  level: number;
}

export type BridgeLook = Pick<Bridge, 'style' | 'paint'>;

/** Groups the roads in `buildings` that stand over water into bridges. */
export function findBridges(
  buildings: readonly PlacedBuilding[],
  isWater: (x: number, z: number) => boolean,
): Bridge[] {
  const at = new Map<string, PlacedBuilding>();
  const waterCells = new Map<PlacedBuilding, string[]>();
  for (const b of buildings) {
    if (!isRoad(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    const cells: string[] = [];
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) {
        if (!isWater(x, z)) continue;
        cells.push(`${x},${z}`);
        at.set(`${x},${z}`, b);
      }
    }
    if (cells.length) waterCells.set(b, cells);
  }

  const seen = new Set<PlacedBuilding>();
  const bridges: Bridge[] = [];
  for (const first of waterCells.keys()) {
    if (seen.has(first)) continue;
    seen.add(first);
    const pieces = [first];
    let cells = 0;
    for (let i = 0; i < pieces.length; i++) {
      for (const key of waterCells.get(pieces[i])!) {
        cells++;
        const [x, z] = key.split(',').map(Number);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const next = at.get(`${x + dx},${z + dz}`);
          if (!next || seen.has(next)) continue;
          seen.add(next);
          pieces.push(next);
        }
      }
    }
    bridges.push({
      pieces,
      cells,
      style: pieces.find(b => b.bridgeStyle)?.bridgeStyle ?? 'standard',
      paint: pieces.find(b => b.bridgePaint)?.bridgePaint ?? 'steel',
      level: Math.min(...pieces.map(getBridgeLevel)),
    });
  }
  return bridges;
}

/** The bridge a road is part of, or null for a road on land. */
export function getBridge(grid: Grid, buildings: readonly PlacedBuilding[], building: PlacedBuilding): Bridge | null {
  if (!getBridgeCells(grid, building.position, building.type, building.orientation).length || !isRoad(building.type)) return null;
  return findBridges(buildings, (x, z) => grid[x]?.[z]?.terrain === 'water')
    .find(bridge => bridge.pieces.some(b => b.id === building.id)) ?? null;
}

/** The next upgrade for a bridge, and its price for the pieces that don't have it yet. */
export function getNextBridgeUpgrade(grid: Grid, bridge: Bridge): { tier: BridgeUpgradeTier; cost: number } | null {
  const tier = BRIDGE_UPGRADES[bridge.level];
  if (!tier) return null;
  const cells = bridge.pieces
    .filter(b => getBridgeLevel(b) < tier.tier)
    .reduce((sum, b) => sum + getBridgeCells(grid, b.position, b.type, b.orientation).length, 0);
  return { tier, cost: cells * tier.costPerCell };
}

/** What has been spent on upgrading one road of a bridge. */
export function getBridgeUpgradeSpend(grid: Grid, building: PlacedBuilding): number {
  const level = getBridgeLevel(building);
  if (!level) return 0;
  const cells = getBridgeCells(grid, building.position, building.type, building.orientation).length;
  return cells * BRIDGE_UPGRADES.slice(0, level).reduce((sum, tier) => sum + tier.costPerCell, 0);
}

/** The style and paint a road laid here takes on from the bridge it extends. */
export function getAdjoiningBridgeLook(
  grid: Grid, buildings: readonly PlacedBuilding[], road: Pick<PlacedBuilding, 'position' | 'type' | 'orientation'>,
): Pick<PlacedBuilding, 'bridgeStyle' | 'bridgePaint'> {
  for (const { x, z } of getBridgeCells(grid, road.position, road.type, road.orientation)) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cell = grid[x + dx]?.[z + dz];
      if (cell?.terrain !== 'water' || !cell.buildingId) continue;
      const beside = buildings.find(b => b.id === cell.buildingId);
      if (beside && isRoad(beside.type) && (beside.bridgeStyle || beside.bridgePaint)) {
        return {
          ...(beside.bridgeStyle ? { bridgeStyle: beside.bridgeStyle } : {}),
          ...(beside.bridgePaint ? { bridgePaint: beside.bridgePaint } : {}),
        };
      }
    }
  }
  return {};
}
