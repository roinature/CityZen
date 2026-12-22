import { isUnderConstruction } from './construction.js';
import type { CityState } from '../types/city.js';
import type { Position } from '../types/grid.js';
import {
  BuildingType,
  isRailStation,
  isRailTrack,
  isRoad,
  type PlacedBuilding,
  type RoadOrientation,
} from '../types/building.js';
import type { EdgeDirection } from '../types/world.js';
import { DEFAULT_GRID_SIZE } from '../constants/grid.js';
import { getEffectiveSize, getRailStationTrackRow } from './placement.js';

export interface StationTrackCell {
  x: number;
  z: number;
  axis: RoadOrientation;
}

export interface RailStationNetworkInfo {
  buildingId: string;
  type: BuildingType;
  /** Whether at least one external rail track connects to this station's track row. */
  connected: boolean;
  /** Number of other rail stations reachable on the same connected rail network. */
  reachableStations: number;
  /** Whether the connected rail network reaches any edge of the city map (inter-city line). */
  hasEdgeConnection: boolean;
  /** Whether a train can actually leave the map through this component. */
  hasOutboundTrack: boolean;
  /** Whether at least half of the connected rail line is electrified. */
  electrified: boolean;
  /** Total rail track tiles in this station's connected component. */
  connectedTrackCount: number;
}

/** One connected stretch of track in a town, with the stations on it. */
export interface RailLine {
  /** Passenger stations on the line; depots and freight yards don't count. */
  passengerStations: number;
  /** Where its track runs off the map: the edge, and the cell along it. */
  borders: Array<{ direction: EdgeDirection; along: number }>;
}

export interface RailNetworkReport {
  lines: RailLine[];
  totalTracks: number;
  electrifiedTracks: number;
  crossingCount: number;
  stationCount: number;
  edgePortalCount: number;
  stations: Map<string, RailStationNetworkInfo>;
}

/**
 * Returns the grid cells occupied by a rail station's integrated track row
 * (`TRANS_TRAIN_STATION`, `RAIL_DEPOT`, `RAIL_FREIGHT_YARD`).
 *
 * Station bodies stand south (EW) or east (NS) of their track, or north / west when `flipped`.
 */
export function getRailStationTrackCells(
  building: Pick<PlacedBuilding, 'type' | 'position' | 'orientation' | 'flipped'>,
): StationTrackCell[] {
  const axis: RoadOrientation = building.orientation === 'NS' ? 'NS' : 'EW';
  return getRailStationTrackRow(building.type, building.position, building.orientation, building.flipped)
    .map(c => ({ ...c, axis }));
}

/**
 * Evaluates the city's rail network connectivity: connected components across
 * rail tracks and station track rows, inter-city edge portals, and electrification.
 */
export function evaluateRailNetwork(
  state: Pick<CityState, 'buildings' | 'grid'> & Partial<Pick<CityState, 'clock'>>,
): RailNetworkReport {
  const size = state.grid.length || DEFAULT_GRID_SIZE;
  const trackCells = new Map<string, { x: number; z: number; type: BuildingType; buildingId: string; stationAxis?: RoadOrientation }>();
  const stationIds: string[] = [];

  const buildings = state.buildings.filter(b => !isUnderConstruction(b, state.clock?.gameTimeMs ?? 0));
  const roadCells = new Set<string>();
  for (const b of buildings) {
    if (!isRoad(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < d; dz++) {
        roadCells.add(`${b.position.x + dx},${b.position.z + dz}`);
      }
    }
  }

  let totalTracks = 0;
  let electrifiedTracks = 0;
  let crossingCount = 0;

  for (const b of buildings) {
    if (isRailTrack(b.type)) {
      const key = `${b.position.x},${b.position.z}`;
      totalTracks++;
      if (b.type === BuildingType.RAIL_ELECTRIFIED) electrifiedTracks++;
      if (b.type === BuildingType.RAIL_CROSSING || roadCells.has(key)) crossingCount++;
      trackCells.set(key, {
        x: b.position.x,
        z: b.position.z,
        type: b.type,
        buildingId: b.id,
      });
    } else if (isRailStation(b.type)) {
      stationIds.push(b.id);
      for (const cell of getRailStationTrackCells(b)) {
        trackCells.set(`${cell.x},${cell.z}`, {
          x: cell.x,
          z: cell.z,
          type: b.type,
          buildingId: b.id,
          stationAxis: cell.axis,
        });
      }
    }
  }

  const visited = new Set<string>();
  const stations = new Map<string, RailStationNetworkInfo>();
  const lines: RailLine[] = [];
  let edgePortalCount = 0;

  // Check if two adjacent rail cells can connect (station track cells only connect along their track axis)
  const canStep = (
    from: { x: number; z: number; stationAxis?: RoadOrientation },
    to: { x: number; z: number; stationAxis?: RoadOrientation },
    dx: number,
    dz: number,
  ): boolean => {
    if (from.stationAxis === 'EW' && dz !== 0) return false;
    if (from.stationAxis === 'NS' && dx !== 0) return false;
    if (to.stationAxis === 'EW' && dz !== 0) return false;
    if (to.stationAxis === 'NS' && dx !== 0) return false;
    return true;
  };

  const DIRS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  /** The edges this track runs straight off, as trains do; track along an edge doesn't leave the map. */
  const bordersAt = (cell: { x: number; z: number }): RailLine['borders'] => {
    const { x, z } = cell;
    const leaves = (dx: number, dz: number): boolean => {
      const inward = trackCells.get(`${x + dx},${z + dz}`);
      return !!inward && canStep(cell, inward, dx, dz);
    };
    const borders: RailLine['borders'] = [];
    if (z === 0 && leaves(0, 1)) borders.push({ direction: 'north', along: x });
    if (z === size - 1 && leaves(0, -1)) borders.push({ direction: 'south', along: x });
    if (x === 0 && leaves(1, 0)) borders.push({ direction: 'west', along: z });
    if (x === size - 1 && leaves(-1, 0)) borders.push({ direction: 'east', along: z });
    return borders;
  };

  for (const [key, start] of trackCells) {
    if (visited.has(key)) continue;
    const queue = [start];
    visited.add(key);

    const compStations = new Set<string>();
    const stationTypes = new Map<string, BuildingType>();
    const borders: RailLine['borders'] = [];
    let compTracks = 0;
    let compElectrified = 0;
    let compEdgePortals = 0;

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      if (isRailTrack(cur.type)) {
        compTracks++;
        if (cur.type === BuildingType.RAIL_ELECTRIFIED) compElectrified++;
        if (cur.x === 0 || cur.z === 0 || cur.x === size - 1 || cur.z === size - 1) {
          compEdgePortals++;
          borders.push(...bordersAt(cur));
        }
      } else if (isRailStation(cur.type)) {
        compStations.add(cur.buildingId);
        stationTypes.set(cur.buildingId, cur.type);
      }

      for (const [dx, dz] of DIRS) {
        const nk = `${cur.x + dx},${cur.z + dz}`;
        if (visited.has(nk)) continue;
        const next = trackCells.get(nk);
        if (!next || !canStep(cur, next, dx, dz)) continue;
        visited.add(nk);
        queue.push(next);
      }
    }

    edgePortalCount += compEdgePortals;
    lines.push({
      passengerStations: [...stationTypes.values()].filter(t => t === BuildingType.TRANS_TRAIN_STATION).length,
      borders,
    });
    const connected = compTracks > 0;
    const electrified = compTracks > 0 && compElectrified * 2 >= compTracks;

    for (const sid of compStations) {
      stations.set(sid, {
        buildingId: sid,
        type: stationTypes.get(sid)!,
        connected,
        reachableStations: Math.max(0, compStations.size - 1),
        hasEdgeConnection: compEdgePortals > 0,
        hasOutboundTrack: borders.length > 0,
        electrified,
        connectedTrackCount: compTracks,
      });
    }
  }

  return {
    lines,
    totalTracks,
    electrifiedTracks,
    crossingCount,
    stationCount: stationIds.length,
    edgePortalCount,
    stations,
  };
}

/** Returns true if a grid position is directly adjacent to any rail track tile. */
export function hasAdjacentRailTrack(
  buildings: readonly PlacedBuilding[],
  pos: Position,
): boolean {
  for (const b of buildings) {
    if (!isRailTrack(b.type)) continue;
    const dist = Math.abs(b.position.x - pos.x) + Math.abs(b.position.z - pos.z);
    if (dist === 1) return true;
  }
  return false;
}
