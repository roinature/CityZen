import type { Grid } from './grid.js';
import type { PlacedBuilding } from './building.js';
import type { ResourceState } from './resources.js';
import type { GameClock } from './time.js';
import type { CityEmergency } from './emergencies.js';

/** Longest name a city can have. */
export const MAX_CITY_NAME_LENGTH = 40;

export interface CityState {
  /** Existing grid zones have been considered for equal-area road-lot adaptation. */
  roadLotAdaptationVersion?: 1;
  streetNaming?: import('../logic/streetNames.js').StreetNaming;
  siteId?: string;
  /** Optional real-world anchor (lat/lon) for the optional real-world map; absent unless placed there. */
  geo?: import('./world.js').GeoAnchor;
  /** Optional attribution for towns imported from external map data (e.g. OpenStreetMap ODbL). */
  mapAttribution?: {
    source: string;
    credit: string;
    elevationCredit?: string;
    bounds?: { west: number; south: number; east: number; north: number };
    importedAt?: number;
  };
  /** Offset from the region's home site; absent means the home tile. */
  tile?: import('./world.js').TilePosition;
  id: string;
  name: string;
  ownerId: string;
  /** Square grid side length in cells (default 64 for legacy saves). */
  gridSize?: number;
  grid: Grid;
  buildings: PlacedBuilding[];
  resources: ResourceState;
  clock: GameClock;
  tick: number;
  createdAt: number;
  updatedAt: number;
  /** Active city incidents awaiting or receiving emergency vehicle response. */
  emergencies?: CityEmergency[];
  /** Bus lines run from the city's bus depots. */
  busLines?: import('../logic/busLines.js').BusLine[];
  /** Player-sculpted terrain deltas and editor-managed trees. */
  terrainEdits?: import('../terrain/sculpt.js').TerrainEdits;
  /** Active culture/era preset id (e.g. "modern", "cityzen-rome:ancient-rome"). */
  cultureId?: string;
  /** Optional historical start year override (negative = BC). */
  startYear?: number;
  /** Optional active era ruleset (e.g. requiresPower: false for historical eras). */
  eraRules?: import('./culture.js').CultureEraRules;
  /** Buildings the active era does not have, which nothing that builds by itself may place. */
  disabledBuildings?: import('./building.js').BuildingType[];
  /** The climate its region was founded with, kept so the land looks the same without the DLC. */
  climate?: import('./climate.js').Climate;
  /** Persisted DLC historical missions, unlocked facts, active scenario, and story events progress. */
  historyProgress?: import('./history.js').CityHistoryProgress;
  /** Optional C&C-style army, war resources, fortifications, and AI raid state. */
  warfare?: import('./warfare.js').CityWarfareState;
}
