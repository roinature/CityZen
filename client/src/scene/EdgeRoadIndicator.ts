import * as THREE from 'three';
import {
    type PlacedBuilding,
    type WorldState,
    type WorldCityEntry,
    type EdgeDirection,
    calculateEdgeConnections,
    findAdjacentCity,
    getOppositeDirection,
    getStarterEntranceX,
    isStarterEntranceRoad,
    buildHeightField,
    getSite,
    hasSiteRegion,
    isTileInRegion,
    loadSiteRegion,
    tileOf,
    BUILDING_DEFS,
    BuildingType,
    CELL_SIZE,
    DEFAULT_GRID_SIZE,
    type HeightField,
} from '@cityzen/shared';
import { groundAt } from '../world/ground.js';
import { terrainScale } from '../world/terrainScale.js';

/** How far an edge road is drawn into open land next door, in cells. */
const STUB_CELLS = 3;
const EDGE_OFFSET: Record<EdgeDirection, { dx: number; dz: number }> = {
    north: { dx: 0, dz: -1 },
    south: { dx: 0, dz: 1 },
    west: { dx: -1, dz: 0 },
    east: { dx: 1, dz: 0 },
};

/**
 * Renders arrow indicators at edge road cells.
 *  - Green arrows for edges connected to a neighbor city with matching roads.
 *  - Orange arrows for unconnected edge roads (no neighbor or no matching road).
 *  - Cyan inward arrows for neighbor city roads the current city could connect to.
 * Edge roads facing open land (no town next door) also run a few cells on
 * into it, so the road visibly leads somewhere a new town could pick it up.
 */
export class EdgeRoadIndicator {
    private scene: THREE.Scene;
    private group: THREE.Group = new THREE.Group();

    private connectedMaterial: THREE.MeshStandardMaterial;
    private unconnectedMaterial: THREE.MeshStandardMaterial;
    private neighborMaterial: THREE.MeshStandardMaterial;
    private stubRoadMaterial: THREE.MeshLambertMaterial;
    private stubVergeMaterial: THREE.MeshLambertMaterial;
    private stubMarkMaterial: THREE.MeshBasicMaterial;
    /** Ground of the open tiles next door, by site, tile and terrain scale. */
    private fields = new Map<string, HeightField>();

    /** What the arrows were last drawn from, so they can be redrawn when the ground changes. */
    private last: { buildings: PlacedBuilding[]; worldState: WorldState | null; cityId: string } | null = null;

    constructor(scene: THREE.Scene) {
        this.scene = scene;
        this.group.name = 'edge-road-indicators';
        this.scene.add(this.group);

        this.connectedMaterial = new THREE.MeshStandardMaterial({
            color: 0x4caf50,
            emissive: 0x4caf50,
            emissiveIntensity: 0.8,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide,
        });

        this.unconnectedMaterial = new THREE.MeshStandardMaterial({
            color: 0xff9800,
            emissive: 0xff9800,
            emissiveIntensity: 0.6,
            transparent: true,
            opacity: 0.75,
            side: THREE.DoubleSide,
        });

        this.neighborMaterial = new THREE.MeshStandardMaterial({
            color: 0x00bcd4,
            emissive: 0x00bcd4,
            emissiveIntensity: 0.7,
            transparent: true,
            opacity: 0.7,
            side: THREE.DoubleSide,
        });

        // The same look as the countryside entrance road (see Terrain.ts).
        this.stubRoadMaterial = new THREE.MeshLambertMaterial({ color: BUILDING_DEFS[BuildingType.ROAD_STREET].color });
        this.stubVergeMaterial = new THREE.MeshLambertMaterial({ color: 0x82765d });
        this.stubMarkMaterial = new THREE.MeshBasicMaterial({ color: 0xe8e7df });
    }

    /**
     * Recalculate and render edge road indicators.
     * Colors depend on whether the neighboring city has matching roads.
     */
    update(
        buildings: PlacedBuilding[],
        worldState: WorldState | null,
        cityId: string,
    ): void {
        this.last = { buildings, worldState, cityId };
        this.clearMeshes();

        const connections = calculateEdgeConnections(buildings);
        const entranceX = getStarterEntranceX(DEFAULT_GRID_SIZE);
        const hasEntrance = buildings.some(building => isStarterEntranceRoad(building, DEFAULT_GRID_SIZE));

        // Find current city in world state to determine world position
        const currentCity = worldState?.cities.find(c => c.cityId === cityId) ?? null;

        // Own edge roads: green (connected) / orange (unconnected)
        for (const conn of connections) {
            const connected = this.isEdgeConnected(
                conn.direction,
                conn.positions,
                currentCity,
                worldState,
            );

            const material = connected ? this.connectedMaterial : this.unconnectedMaterial;

            for (const pos of conn.positions) {
                // The exterior road already marks this entrance in the scene.
                if (hasEntrance && !connected && conn.direction === 'south' && pos === entranceX) continue;
                this.addArrow(conn.direction, pos, material);
            }
        }

        // Neighbor roads: cyan inward arrows where neighbors have roads we don't
        this.addNeighborIndicators(connections, currentCity, worldState);

        // Edge roads running on into open land next door.
        for (const conn of connections) {
            const ground = this.openLandGround(conn.direction, currentCity, worldState);
            if (!ground) continue;
            for (const pos of conn.positions) {
                // The exterior road already leads out of this entrance.
                if (hasEntrance && conn.direction === 'south' && pos === entranceX) continue;
                this.addRoadStub(conn.direction, pos, ground);
            }
        }
    }

    /** Redraw the last arrows, e.g. once the town's ground has been raised. */
    refresh(): void {
        if (this.last) this.update(this.last.buildings, this.last.worldState, this.last.cityId);
    }

    /**
     * Remove all indicator meshes from the scene.
     */
    clear(): void {
        this.last = null;
        this.clearMeshes();
    }

    dispose(): void {
        this.clearMeshes();
        this.connectedMaterial.dispose();
        this.unconnectedMaterial.dispose();
        this.neighborMaterial.dispose();
        this.stubRoadMaterial.dispose();
        this.stubVergeMaterial.dispose();
        this.stubMarkMaterial.dispose();
        this.scene.remove(this.group);
    }

    // --- Private ---

    /**
     * The ground height of the open tile beyond an edge, in that tile's own
     * cells, or null when a town stands there or the edge is the end of the region.
     */
    private openLandGround(
        direction: EdgeDirection,
        currentCity: WorldCityEntry | null,
        worldState: WorldState | null,
    ): ((x: number, z: number) => number) | null {
        if (!currentCity || !worldState) return null;
        if (findAdjacentCity(currentCity.position, direction, worldState.cities)) return null;
        const siteId = getSite(currentCity.siteId)?.id;
        if (!siteId) return () => 0;
        const home = tileOf(currentCity);
        const tile = { tx: home.tx + EDGE_OFFSET[direction].dx, tz: home.tz + EDGE_OFFSET[direction].dz };
        if (!isTileInRegion(tile)) return null;
        const scale = terrainScale();
        if (scale <= 0) return () => 0;
        if (!hasSiteRegion(siteId)) {
            // Lay the road flat for now, and on the real ground once it has loaded.
            void loadSiteRegion(siteId).then(() => this.refresh()).catch(() => {});
            return () => 0;
        }
        const key = `${siteId}@${tile.tx},${tile.tz}@${scale}`;
        let field = this.fields.get(key);
        if (!field) {
            field = buildHeightField(siteId, tile, { scale });
            this.fields.set(key, field);
        }
        return (x, z) => field.heightAt(x, z);
    }

    /**
     * A length of street from the edge cell out into the open land beyond it,
     * laid on that land's ground. `ground` takes the next tile's own cells.
     */
    private addRoadStub(direction: EdgeDirection, along: number, ground: (x: number, z: number) => number): void {
        const n = DEFAULT_GRID_SIZE;
        const { dx, dz } = EDGE_OFFSET[direction];
        const horizontal = direction === 'north' || direction === 'south';
        // Grid point (in this plot's cells) at `along` across the road and `out` cells beyond the edge.
        const at = (across: number, out: number): { x: number; z: number } => {
            const edge = dx + dz > 0 ? n : 0;
            const outward = edge + (dx + dz) * out;
            return horizontal ? { x: along + across, z: outward } : { x: outward, z: along + across };
        };
        const heightAt = (x: number, z: number) => ground(x - dx * n, z - dz * n);

        const strip = (halfWidth: number, lift: number, material: THREE.Material): void => {
            const positions: number[] = [];
            const indices: number[] = [];
            for (let i = 0; i <= STUB_CELLS; i++) {
                for (const across of [0.5 - halfWidth, 0.5 + halfWidth]) {
                    const p = at(across, i);
                    positions.push(p.x * CELL_SIZE, heightAt(p.x, p.z) + lift, p.z * CELL_SIZE);
                }
                if (i > 0) {
                    const a = (i - 1) * 2;
                    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
                }
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geometry.setIndex(indices);
            geometry.computeVertexNormals();
            // Winding depends on the edge; flip normals that came out facing down.
            if (geometry.attributes.normal.getY(0) < 0) {
                for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
                geometry.setIndex(indices);
                geometry.computeVertexNormals();
            }
            const mesh = new THREE.Mesh(geometry, material);
            mesh.receiveShadow = true;
            this.group.add(mesh);
        };
        strip(0.72, 0.004, this.stubVergeMaterial);
        strip(0.5, 0.012, this.stubRoadMaterial);

        // Centre-line dashes, as on the entrance road.
        for (let i = 0; i < STUB_CELLS; i++) {
            for (const dash of [0.15, 0.5, 0.85]) {
                const p = at(0.5, i + dash);
                const geometry = new THREE.PlaneGeometry(CELL_SIZE * 0.025, CELL_SIZE * 0.2).rotateX(-Math.PI / 2);
                if (!horizontal) geometry.rotateY(Math.PI / 2);
                const mark = new THREE.Mesh(geometry, this.stubMarkMaterial);
                mark.position.set(p.x * CELL_SIZE, heightAt(p.x, p.z) + 0.018, p.z * CELL_SIZE);
                this.group.add(mark);
            }
        }
    }

    /**
     * Check if a neighbor city has matching road positions on the opposite edge.
     */
    private isEdgeConnected(
        direction: EdgeDirection,
        positions: number[],
        currentCity: WorldCityEntry | null,
        worldState: WorldState | null,
    ): boolean {
        if (!currentCity || !worldState) return false;

        const neighbor = findAdjacentCity(currentCity.position, direction, worldState.cities);
        if (!neighbor) return false;

        // Check if the neighbor has roads on the opposite edge at matching positions
        const oppositeDir = getOppositeDirection(direction);
        const neighborEdge = neighbor.edgeConnections?.find(e => e.direction === oppositeDir);
        if (!neighborEdge) return false;

        // At least one position must match
        return positions.some(p => neighborEdge.positions.includes(p));
    }

    private clearMeshes(): void {
        while (this.group.children.length > 0) {
            const child = this.group.children[0];
            this.group.remove(child);
            if (child instanceof THREE.Mesh) {
                child.geometry.dispose();
            }
        }
    }

    /**
     * Show inward-pointing cyan arrows where neighbor cities have edge roads
     * that the current city does not yet have a road at.
     */
    private addNeighborIndicators(
        ownConnections: { direction: EdgeDirection; positions: number[] }[],
        currentCity: WorldCityEntry | null,
        worldState: WorldState | null,
    ): void {
        if (!currentCity || !worldState) return;

        const directions: EdgeDirection[] = ['north', 'south', 'east', 'west'];

        for (const dir of directions) {
            const neighbor = findAdjacentCity(currentCity.position, dir, worldState.cities);
            if (!neighbor) continue;

            const oppositeDir = getOppositeDirection(dir);
            const neighborEdge = neighbor.edgeConnections?.find(e => e.direction === oppositeDir);
            if (!neighborEdge) continue;

            // Positions where the current city already has roads on this edge
            const ownPositions = ownConnections.find(c => c.direction === dir)?.positions ?? [];

            for (const pos of neighborEdge.positions) {
                // Only show if the current city does NOT have a road here
                if (!ownPositions.includes(pos)) {
                    this.addInwardArrow(dir, pos, this.neighborMaterial);
                }
            }
        }
    }

    /**
     * Place a small arrow on the ground at an edge cell, pointing inward (toward city center).
     */
    private addInwardArrow(
        direction: EdgeDirection,
        positionAlongEdge: number,
        material: THREE.MeshStandardMaterial,
    ): void {
        const gridMax = DEFAULT_GRID_SIZE - 1;
        let worldX: number;
        let worldZ: number;
        let rotY: number;

        // Same positions as addArrow, but rotation is flipped by PI (pointing inward)
        switch (direction) {
            case 'north':
                worldX = positionAlongEdge * CELL_SIZE + CELL_SIZE / 2;
                worldZ = 0 * CELL_SIZE + CELL_SIZE / 2;
                rotY = 0; // flipped from Math.PI
                break;
            case 'south':
                worldX = positionAlongEdge * CELL_SIZE + CELL_SIZE / 2;
                worldZ = gridMax * CELL_SIZE + CELL_SIZE / 2;
                rotY = Math.PI; // flipped from 0
                break;
            case 'west':
                worldX = 0 * CELL_SIZE + CELL_SIZE / 2;
                worldZ = positionAlongEdge * CELL_SIZE + CELL_SIZE / 2;
                rotY = -Math.PI / 2; // flipped from Math.PI / 2
                break;
            case 'east':
                worldX = gridMax * CELL_SIZE + CELL_SIZE / 2;
                worldZ = positionAlongEdge * CELL_SIZE + CELL_SIZE / 2;
                rotY = Math.PI / 2; // flipped from -Math.PI / 2
                break;
            default:
                return;
        }

        const arrow = this.createArrowMesh(material);
        arrow.position.set(worldX, groundAt(worldX / CELL_SIZE, worldZ / CELL_SIZE) + 0.05, worldZ);
        arrow.rotation.y = rotY;
        this.group.add(arrow);
    }

    /**
     * Place a small arrow on the ground at an edge cell, pointing outward.
     *
     * Grid coordinate system:
     *   x increases to the east, z increases to the south.
     *   north edge → z = 0, south edge → z = gridSize-1
     *   west  edge → x = 0, east  edge → x = gridSize-1
     */
    private addArrow(
        direction: string,
        positionAlongEdge: number,
        material: THREE.MeshStandardMaterial,
    ): void {
        const gridMax = DEFAULT_GRID_SIZE - 1;
        let worldX: number;
        let worldZ: number;
        let rotY: number;

        switch (direction) {
            case 'north':
                worldX = positionAlongEdge * CELL_SIZE + CELL_SIZE / 2;
                worldZ = 0 * CELL_SIZE + CELL_SIZE / 2;
                rotY = Math.PI;
                break;
            case 'south':
                worldX = positionAlongEdge * CELL_SIZE + CELL_SIZE / 2;
                worldZ = gridMax * CELL_SIZE + CELL_SIZE / 2;
                rotY = 0;
                break;
            case 'west':
                worldX = 0 * CELL_SIZE + CELL_SIZE / 2;
                worldZ = positionAlongEdge * CELL_SIZE + CELL_SIZE / 2;
                rotY = Math.PI / 2;
                break;
            case 'east':
                worldX = gridMax * CELL_SIZE + CELL_SIZE / 2;
                worldZ = positionAlongEdge * CELL_SIZE + CELL_SIZE / 2;
                rotY = -Math.PI / 2;
                break;
            default:
                return;
        }

        const arrow = this.createArrowMesh(material);
        arrow.position.set(worldX, groundAt(worldX / CELL_SIZE, worldZ / CELL_SIZE) + 0.05, worldZ);
        arrow.rotation.y = rotY;
        this.group.add(arrow);
    }

    /**
     * Create a flat arrow shape (triangle head + rectangular stem) on the XZ plane.
     * Points in +Z by default.
     */
    private createArrowMesh(material: THREE.MeshStandardMaterial): THREE.Mesh {
        const shape = new THREE.Shape();
        const s = CELL_SIZE;

        const stemW = s * 0.15;
        const stemH = s * 0.3;
        const headW = s * 0.35;
        const headH = s * 0.25;

        shape.moveTo(-stemW / 2, 0);
        shape.lineTo(-stemW / 2, stemH);
        shape.lineTo(-headW / 2, stemH);
        shape.lineTo(0, stemH + headH);
        shape.lineTo(headW / 2, stemH);
        shape.lineTo(stemW / 2, stemH);
        shape.lineTo(stemW / 2, 0);
        shape.closePath();

        const geometry = new THREE.ShapeGeometry(shape);
        geometry.rotateX(-Math.PI / 2);

        return new THREE.Mesh(geometry, material);
    }
}
