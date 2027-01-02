import type { DemandState, UtilityWarnings } from './resources.js';
import type { BuildingType } from './building.js';
import type { GameClock } from './time.js';

/**
 * A town's optional real-world anchor (WGS84 degrees), used only by the optional real-world
 * map view of the World Map. Absent for every town that was never placed there; nothing else
 * in the game reads or requires it.
 */
export interface GeoAnchor {
  lat: number;
  lon: number;
}

/** Returns a clean anchor, or undefined when the value is missing or not a valid lat/lon. */
export function normalizeGeoAnchor(value: unknown): GeoAnchor | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { lat, lon } = value as { lat?: unknown; lon?: unknown };
  if (typeof lat !== 'number' || typeof lon !== 'number') return undefined;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return undefined;
  return { lat, lon };
}

export interface WorldPosition {
  wx: number;
  wz: number;
}

/** A town's offset from its region's home tile, in 64×64 tiles (+tx east, +tz south). */
export interface TilePosition {
  tx: number;
  tz: number;
}

// Edge directions for road connections between city plots
export type EdgeDirection = 'north' | 'south' | 'east' | 'west';

// Represents roads at a specific edge of a city plot
export interface EdgeConnection {
  direction: EdgeDirection;
  positions: number[]; // Grid positions along the edge where roads exist
  /** Grid positions along the edge where rail track meets it; absent when none. */
  rails?: number[];
  /**
   * Road type at each of `positions` (same order), for a planner joining this edge to
   * lay the same road; absent when every crossing is a plain street.
   */
  roadTypes?: BuildingType[];
  /** Track type at each of `rails` (same order); absent when every crossing is plain track. */
  railTypes?: BuildingType[];
}

/** Cells of a town's land in each zone, and those still free to be zoned. */
export interface ZoningSummary {
  agriculture?: number;
  residential: number;
  commercial: number;
  industrial: number;
  unzoned: number;
}

export interface WorldCityEntry {
  siteId?: string;
  /** Offset from the region's home site; absent means the home tile. */
  tile?: TilePosition;
  cityId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  position: WorldPosition;
  population: number;
  happiness: number;
  edgeConnections?: EdgeConnection[]; // Roads at plot edges
  /** Absent for a town last heard from before these were shared. */
  zoning?: ZoningSummary;
  /** Filled jobs in town, whether the people in them live there or commute in. */
  workers?: number;
  demand?: DemandState;
  utilityWarnings?: UtilityWarnings;
  /** Optional distributed P2P presence metadata (ignored by central server). */
  online?: boolean;
  /** True when a local read-only cached snapshot exists for an offline peer's city. */
  hasCachedSnapshot?: boolean;
  /** Last timestamp (ms) when this city's summary was heard from its owner. */
  lastSeen?: number;
  /** Creation timestamp (ms), used for deterministic tie-breaking on offline site claims. */
  createdAt?: number;
  /**
   * The town's own era/culture id (e.g. "imperial-rome"), so mixed-era worlds can show each
   * town's era on the World Map and tint its distant preview. Absent for Modern towns and
   * for towns last heard from before eras were shared.
   */
  cultureId?: string;
  /** Town grid size in cells per side; absent for legacy saves/peers (defaults to 64). */
  gridSize?: number;
  /** Optional real-world anchor placed on the real-world map; copied from the town's save. */
  geo?: GeoAnchor;
}

export interface WorldState {
  id: string;
  name: string;
  gridSize: number;
  maxCities: number;
  cities: WorldCityEntry[];
  clock: GameClock;
  totalPopulation: number;
  initialPopulation: number;
  createdAt: number;
  updatedAt: number;
}
