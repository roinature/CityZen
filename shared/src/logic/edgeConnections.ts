import { BuildingType, type PlacedBuilding, isRailTrack, isRoad } from '../types/building.js';
import { getEffectiveSize } from './placement.js';
import { DEFAULT_GRID_SIZE } from '../constants/grid.js';
import type { EdgeConnection, EdgeDirection, WorldCityEntry, WorldPosition } from '../types/world.js';

/**
 * Calculate edge connections for a city based on its road and rail placements.
 * Returns an array of EdgeConnection objects indicating which edges have roads
 * (`positions`) or rail track (`rails`) and where along those edges.
 */
export function calculateEdgeConnections(
    buildings: PlacedBuilding[],
    gridSize: number = DEFAULT_GRID_SIZE
): EdgeConnection[] {
    const roads = edgeCells(buildings.filter(b => isRoad(b.type)), gridSize, roadKind);
    const rails = edgeCells(buildings.filter(b => isRailTrack(b.type)), gridSize, railKind);

    const connections: EdgeConnection[] = [];
    for (const direction of ['north', 'south', 'west', 'east'] as const) {
        const road = roads[direction];
        const rail = rails[direction];
        const positions = [...road.keys()].sort(byNumber);
        const railPositions = [...rail.keys()].sort(byNumber);
        if (positions.length === 0 && railPositions.length === 0) continue;
        const roadTypes = positions.map(p => road.get(p)!);
        const railTypes = railPositions.map(p => rail.get(p)!);
        connections.push({
            direction,
            positions,
            ...(railPositions.length > 0 ? { rails: railPositions } : {}),
            ...(roadTypes.some(t => t !== BuildingType.ROAD_STREET) ? { roadTypes } : {}),
            ...(railTypes.some(t => t !== BuildingType.RAIL_TRACK) ? { railTypes } : {}),
        });
    }
    return connections;
}

const byNumber = (a: number, b: number) => a - b;

const ROUNDABOUT_ROAD: Partial<Record<BuildingType, BuildingType>> = {
    [BuildingType.ROAD_ROUNDABOUT]: BuildingType.ROAD_STREET,
    [BuildingType.ROAD_ROUNDABOUT_DIRT]: BuildingType.ROAD_DIRT,
    [BuildingType.ROAD_ROUNDABOUT_AVENUE]: BuildingType.ROAD_AVENUE,
    [BuildingType.ROAD_ROUNDABOUT_HIGHWAY]: BuildingType.ROAD_HIGHWAY,
};

/**
 * The road a neighbour should carry on from this one. A roundabout leads on as its road;
 * an avenue or highway running along the edge, not across it, is met by a street.
 */
function roadKind(building: PlacedBuilding, edge: EdgeDirection): BuildingType {
    const type = ROUNDABOUT_ROAD[building.type] ?? building.type;
    if (type !== BuildingType.ROAD_AVENUE && type !== BuildingType.ROAD_HIGHWAY) return type;
    const across = edge === 'north' || edge === 'south' ? 'NS' : 'EW';
    return (building.orientation ?? 'EW') === across ? type : BuildingType.ROAD_STREET;
}

/** A level crossing leads on as plain track. */
function railKind(building: PlacedBuilding): BuildingType {
    return building.type === BuildingType.RAIL_ELECTRIFIED ? BuildingType.RAIL_ELECTRIFIED : BuildingType.RAIL_TRACK;
}

/** Positions along each edge covered by the given buildings, with the type each leads on as. */
function edgeCells(
    buildings: PlacedBuilding[],
    gridSize: number,
    kind: (building: PlacedBuilding, edge: EdgeDirection) => BuildingType,
): Record<EdgeDirection, Map<number, BuildingType>> {
    const cells: Record<EdgeDirection, Map<number, BuildingType>> = {
        north: new Map(), // Cells at z = 0
        south: new Map(), // Cells at z = gridSize - 1
        west: new Map(),  // Cells at x = 0
        east: new Map(),  // Cells at x = gridSize - 1
    };
    const mark = (edge: EdgeDirection, position: number, building: PlacedBuilding) => {
        if (!cells[edge].has(position)) cells[edge].set(position, kind(building, edge));
    };

    for (const building of buildings) {
        const { x, z } = building.position;
        const { w, d } = getEffectiveSize(building.type, building.orientation);
        for (let dx = 0; dx < w; dx++) {
            for (let dz = 0; dz < d; dz++) {
                const cx = x + dx;
                const cz = z + dz;
                if (cz === 0) mark('north', cx, building);
                if (cz === gridSize - 1) mark('south', cx, building);
                if (cx === 0) mark('west', cz, building);
                if (cx === gridSize - 1) mark('east', cz, building);
            }
        }
    }
    return cells;
}

/**
 * Get the opposite direction for matching edges between adjacent cities.
 */
export function getOppositeDirection(direction: EdgeDirection): EdgeDirection {
    switch (direction) {
        case 'north': return 'south';
        case 'south': return 'north';
        case 'east': return 'west';
        case 'west': return 'east';
    }
}

/**
 * Determine the expected neighbor direction based on world positions.
 * Returns null if cities are not adjacent.
 */
export function getNeighborDirection(
    cityA: WorldPosition,
    cityB: WorldPosition
): EdgeDirection | null {
    const dx = cityB.wx - cityA.wx;
    const dz = cityB.wz - cityA.wz;

    // Cities must be exactly 1 unit apart in one direction only
    if (Math.abs(dx) + Math.abs(dz) !== 1) return null;

    if (dx === 1) return 'east';
    if (dx === -1) return 'west';
    if (dz === 1) return 'south';
    if (dz === -1) return 'north';

    return null;
}

/**
 * Check if two adjacent cities have matching road connections.
 * Returns matching positions if found, or null if no match.
 */
export function findMatchingConnections(
    cityA: WorldCityEntry,
    cityB: WorldCityEntry
): { direction: EdgeDirection; positions: number[] } | null {
    const neighborDir = getNeighborDirection(cityA.position, cityB.position);
    if (!neighborDir) return null;

    const oppositeDir = getOppositeDirection(neighborDir);

    const cityAEdge = cityA.edgeConnections?.find(e => e.direction === neighborDir);
    const cityBEdge = cityB.edgeConnections?.find(e => e.direction === oppositeDir);

    if (!cityAEdge || !cityBEdge) return null;

    // Find overlapping positions
    const matchingPositions = cityAEdge.positions.filter(pos =>
        cityBEdge.positions.includes(pos)
    );

    if (matchingPositions.length === 0) return null;

    return { direction: neighborDir, positions: matchingPositions };
}

/**
 * Find the adjacent city in a given direction from the current city.
 */
export function findAdjacentCity(
    currentPosition: WorldPosition,
    direction: EdgeDirection,
    cities: WorldCityEntry[]
): WorldCityEntry | null {
    let targetWx = currentPosition.wx;
    let targetWz = currentPosition.wz;

    switch (direction) {
        case 'north': targetWz -= 1; break;
        case 'south': targetWz += 1; break;
        case 'east': targetWx += 1; break;
        case 'west': targetWx -= 1; break;
    }

    return cities.find(c =>
        c.position.wx === targetWx && c.position.wz === targetWz
    ) || null;
}
