import * as THREE from 'three';
import {
  BuildingType,
  CELL_SIZE,
  findBridges,
  getEffectiveSize,
  isRailTrack,
  isRoad,
  isRoadDrivable,
  type Bridge,
  type PlacedBuilding,
} from '@cityzen/shared';
import { deckLiftAt, groundAt, isViaductAt } from './ground.js';
import type { Obstacle } from './explore/ObstacleMap.js';
import { PIER_SPACING } from './bridgeDeck.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addDeckRun, bridgePaintColor, findDeckRuns } from './BridgeSpans.js';
import type { CityStyle } from './CityStyle.js';

/** East, south, west, north as [dx, dz]. */
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

interface BridgeTile {
  x: number;
  z: number;
  type: BuildingType;
  building: PlacedBuilding;
  kind: 'road' | 'rail' | 'crossing';
}

/**
 * Renders 3D bridge supports whenever roads or railroads span water cells:
 * - Timber trestle decks & pilings for dirt roads
 * - Reinforced concrete decks, guardrails, bridge piers, shoreline abutments,
 *   and cable-stayed towers for streets, avenues, and highways
 * - The style, paint and upgrades chosen for a road bridge (see BridgeSpans)
 * - Riveted steel Pratt truss spans, plate-girder curves, and concrete piers for railroads
 */
const slopePoint = new THREE.Vector3();
const slopeToCell = new THREE.Matrix4();
const slopeFromCell = new THREE.Matrix4();

/**
 * Shear every deck-following part of one bridge/viaduct tile so it follows the
 * continuous deck surface instead of standing as a flat horizontal step.
 *
 * Each tile is built around its centre height `deckY`. On a sloped viaduct or
 * bridge ramp the deck rises or falls across the tile, so a flat box sits above
 * the road on the downhill side and below it on the uphill side, and neighbouring
 * tiles meet with a vertical jump. Moving every vertex up or down by how far the
 * deck at that vertex differs from the tile centre makes slabs, fascia girders,
 * parapets, handrails, posts and pier caps parallel to the deck. Vertices on a
 * shared tile edge land on the same height from both tiles, so the pieces join
 * into one continuous ramp. Parts stay vertical-sided, and pier columns keep
 * standing straight (only their tops follow the deck).
 */
function slopeWithDeck(cellGroup: THREE.Object3D, cx: number, cz: number, deckY: number): void {
  cellGroup.updateMatrixWorld(true);
  const inverseCell = new THREE.Matrix4().copy(cellGroup.matrixWorld).invert();
  cellGroup.traverse(child => {
    if (!(child instanceof THREE.Mesh) || child.userData.followDeck === false) return;
    slopeToCell.multiplyMatrices(inverseCell, child.matrixWorld);
    slopeFromCell.copy(slopeToCell).invert();
    const geometry = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry;
    if (geometry !== child.geometry) {
      child.geometry.dispose();
      child.geometry = geometry;
    }
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      slopePoint.fromBufferAttribute(position, i).applyMatrix4(slopeToCell);
      slopePoint.y += groundAt(cx + slopePoint.x, cz + slopePoint.z) / CELL_SIZE - deckY;
      slopePoint.applyMatrix4(slopeFromCell);
      position.setXYZ(i, slopePoint.x, slopePoint.y, slopePoint.z);
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
  });
}

export class BridgeStructures {
  readonly group = new THREE.Group();
  private lights: THREE.MeshStandardMaterial[] = [];
  private obstacles: Obstacle[] = [];
  private night = 0;

  constructor() {
    this.group.name = 'bridge-structures';
  }

  rebuild(
    buildings: readonly PlacedBuilding[],
    gridSize: number,
    _style: CityStyle,
    isWater: (x: number, z: number) => boolean,
  ): void {
    this.clear();

    const isSpan = (x: number, z: number) => isWater(x, z) || isViaductAt(x, z);
    const bridgeTiles = new Map<string, BridgeTile>();
    const allRoadCells = new Set<string>();
    const allRailCells = new Set<string>();

    for (const b of buildings) {
      const road = isRoad(b.type);
      const rail = isRailTrack(b.type);
      if (!road && !rail) continue;

      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          const x = b.position.x + dx;
          const z = b.position.z + dz;
          if (x < 0 || z < 0 || x >= gridSize || z >= gridSize) continue;
          const key = `${x},${z}`;
          if (isRoadDrivable(b.type)) allRoadCells.add(key);
          if (rail) allRailCells.add(key);
          if (!isSpan(x, z)) continue;

          const prev = bridgeTiles.get(key);
          const nextKind: BridgeTile['kind'] =
            b.type === BuildingType.RAIL_CROSSING || (prev && ((prev.kind === 'road' && rail) || (prev.kind === 'rail' && road)))
              ? 'crossing'
              : prev?.kind === 'crossing'
                ? 'crossing'
                : rail ? 'rail' : 'road';

          bridgeTiles.set(key, {
            x,
            z,
            type: road ? b.type : (prev?.kind === 'road' ? prev.type : b.type),
            building: road ? b : (prev?.kind === 'road' ? prev.building : b),
            kind: nextKind,
          });
        }
      }
    }

    if (bridgeTiles.size === 0) return;

    const bridgeOf = new Map<string, Bridge>();
    const bridges = findBridges(buildings, isWater);
    for (const bridge of bridges) for (const piece of bridge.pieces) bridgeOf.set(piece.id, bridge);

    // Shared materials (disposed on clear)
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xa99c86, roughness: 0.95 });
    const paintMats = new Map<number, THREE.MeshStandardMaterial>();
    const paintMat = (bridge: Bridge): THREE.MeshStandardMaterial => {
      const color = bridgePaintColor(bridge);
      let mat = paintMats.get(color);
      if (!mat) paintMats.set(color, mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.3 }));
      return mat;
    };
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8a9096, roughness: 0.85, metalness: 0.05 });
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x676e75, roughness: 0.9, metalness: 0.04 });
    const footingMat = new THREE.MeshStandardMaterial({ color: 0x4f565c, roughness: 0.92 });
    const girderMat = new THREE.MeshStandardMaterial({ color: 0x45505a, roughness: 0.6, metalness: 0.35 });
    const steelTrussMat = new THREE.MeshStandardMaterial({ color: 0x3b4852, roughness: 0.5, metalness: 0.45 });
    const railPostMat = new THREE.MeshStandardMaterial({ color: 0x5c6670, roughness: 0.5, metalness: 0.4 });
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x735238, roughness: 0.9 });
    const darkTimberMat = new THREE.MeshStandardMaterial({ color: 0x4e3623, roughness: 0.92 });
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0xd5dade, roughness: 0.65, metalness: 0.1 });
    const cableMat = new THREE.MeshStandardMaterial({ color: 0xeceff1, roughness: 0.4, metalness: 0.35 });

    const root = new THREE.Group();
    const addSolid = (x: number, z: number, w: number, d: number, minY: number, maxY: number, bottom?: number) => {
      const top = maxY - minY;
      if (top <= 0.08) return;
      const box: Obstacle = { x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2, base: minY, top };
      if (bottom !== undefined) box.bottom = bottom;
      this.obstacles.push(box);
    };

    const addBox = (
      parent: THREE.Object3D,
      mat: THREE.Material,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      rotZ = 0,
      rotX = 0,
      /** Deck slabs, girders, parapets and rails follow the deck slope (see slopeWithDeck). */
      followDeck = true,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      if (rotZ) m.rotation.z = rotZ;
      if (rotX) m.rotation.x = rotX;
      m.userData.followDeck = followDeck;
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    const addCyl = (
      parent: THREE.Object3D,
      mat: THREE.Material,
      rt: number,
      rb: number,
      h: number,
      x: number,
      y: number,
      z: number,
      /** Pier columns follow the deck slope at their top (see slopeWithDeck). */
      followDeck = true,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 8), mat);
      m.position.set(x, y, z);
      m.userData.followDeck = followDeck;
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    for (const tile of bridgeTiles.values()) {
      const { x, z, type, kind } = tile;
      const cx = x + 0.5;
      const cz = z + 0.5;
      const isDirt = type === BuildingType.ROAD_DIRT;
      const bridge = bridgeOf.get(tile.building.id);
      const deckMat = bridge?.style === 'stone' ? stoneMat : concreteMat;
      const handrailMat = bridge ? paintMat(bridge) : railPostMat;
      const isWideRoad = type === BuildingType.ROAD_AVENUE || type === BuildingType.ROAD_HIGHWAY;

      const cellGroup = new THREE.Group();
      const deckY = groundAt(cx, cz) / CELL_SIZE;
      cellGroup.position.set(cx, deckY, cz);
      // Down from the deck to the water, or down to the valley floor under a land viaduct.
      const lift = deckLiftAt(cx, cz) / CELL_SIZE;
      const onWater = isWater(x, z);
      const drop = onWater
        ? Math.max(0.1, deckY - Math.min(0, deckY - lift))
        : Math.max(0.12, lift);

      // ── 1. Bridge Deck Fascia / Underside Support ────────────────────
      if (kind === 'rail') {
        // Steel & concrete rail bridge deck beneath the ballast
        addBox(cellGroup, girderMat, 1.0, 0.032, 1.0, 0, 0.004, 0);
        if (drop > 0.3) addBox(cellGroup, girderMat, 1.0, 0.12, 0.9, 0, -0.07, 0);
      } else if (isDirt) {
        // Timber plank bridge deck
        addBox(cellGroup, timberMat, 1.0, 0.03, 1.0, 0, 0.004, 0);
      } else {
        // Reinforced concrete bridge deck slab under the asphalt
        addBox(cellGroup, deckMat, 1.0, 0.032, 1.0, 0, 0.003, 0);
        // A raised deck shows its girders from below.
        if (drop > 0.3) addBox(cellGroup, girderMat, 1.0, 0.1, 0.9, 0, -0.06, 0);
      }

      // ── 2. Exposed Edges: Guardrails, Parapets & Shoreline Abutments ─
      const neighborSet = kind === 'rail' ? allRailCells : allRoadCells;
      const connected = SIDES.map(([dx, dz]) => neighborSet.has(`${x + dx},${z + dz}`));
      // The way the bridge runs: along its neighbours, or failing that its orientation.
      const runsEW = (connected[0] || connected[2]) !== (connected[1] || connected[3])
        ? connected[0] || connected[2]
        : (tile.building.orientation ?? 'EW') === 'EW';

      for (let d = 0; d < 4; d++) {
        const [dx, dz] = SIDES[d];
        const nx = x + dx;
        const nz = z + dz;
        const hasNeighbor = connected[d];

        if (!hasNeighbor) {
          // Exposed edge over water -> add structural fascia girder & safety parapet/railing
          const edgeGroup = new THREE.Group();
          edgeGroup.rotation.y = -d * (Math.PI / 2);

          if (kind === 'rail') {
            // Steel plate girder flange along exposed rail edge
            addBox(edgeGroup, girderMat, 0.055, 0.09, 1.02, 0.47, 0.045, 0);
          } else if (isDirt) {
            // Timber curb + wooden fence posts & top rail
            addBox(edgeGroup, darkTimberMat, 0.05, 0.06, 1.0, 0.475, 0.04, 0);
            for (const pz of [-0.36, 0, 0.36]) {
              addBox(edgeGroup, darkTimberMat, 0.035, 0.14, 0.035, 0.475, 0.09, pz);
            }
            addBox(edgeGroup, timberMat, 0.03, 0.025, 1.02, 0.475, 0.15, 0);
          } else {
            // Concrete bridge parapet + steel top handrail + support posts
            addBox(edgeGroup, deckMat, 0.065, 0.085, 1.02, 0.468, 0.055, 0);
            addBox(edgeGroup, handrailMat, 0.026, 0.022, 1.02, 0.468, 0.145, 0);
            for (const pz of [-0.38, -0.13, 0.13, 0.38]) {
              addBox(edgeGroup, handrailMat, 0.024, 0.065, 0.024, 0.468, 0.115, pz);
            }
          }
          cellGroup.add(edgeGroup);
        } else if (nx >= 0 && nz >= 0 && nx < gridSize && nz < gridSize && !isSpan(nx, nz)) {
          // Connects to dry land -> add concrete/stone shoreline abutment wing walls!
          const abutGroup = new THREE.Group();
          abutGroup.rotation.y = -d * (Math.PI / 2);
          const abutMat = isDirt ? darkTimberMat : pierMat;
          // Kept below the road surface, with wing walls only at the road's outer edges.
          // A raised deck's abutment reaches down to the bank.
          const wall = Math.max(0.22, drop + 0.12);
          addBox(abutGroup, abutMat, 0.16, wall, 1.12, 0.48, 0.01 - wall / 2, 0);
          // Solid shoreline abutment wall strictly below the deck surface so deck traffic crosses freely.
          addSolid(cx + dx * 0.48, cz + dz * 0.48, dx ? 0.16 : 1.0, dx ? 1.0 : 0.16, deckY - wall, deckY - 0.03);
          for (const side of [-1, 1]) {
            if (connected[(d + side + 4) % 4]) continue;
            addBox(abutGroup, concreteMat, 0.18, 0.14, 0.09, 0.46, 0.04, side * 0.5);
          }
          cellGroup.add(abutGroup);
        }
      }

      // ── 3. Bridge Piers / Pilings Seated Into Water ──────────────────
      // Bridges leave room between their piers for ships to pass (see BoatManager).
      const showPier = onWater ? (runsEW ? x : z) % PIER_SPACING === 0 : (runsEW ? x : z) % 3 === 0;
      if (showPier) {
        const tall = drop + 0.1;
        if (isDirt) {
          for (const [px, pz] of [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]]) {
            addCyl(cellGroup, darkTimberMat, 0.045, 0.055, tall, px, 0.01 - tall / 2, pz);
            addSolid(cx + px, cz + pz, 0.11, 0.11, deckY - tall, deckY - 0.03);
          }
        } else if (drop > 0.3) {
          // A tall pier: a cap beam under the girders, twin columns, and footings at the waterline.
          const ew = runsEW;
          const capW = ew ? 0.24 : 0.96;
          const capD = ew ? 0.96 : 0.24;
          addBox(cellGroup, concreteMat, capW, 0.08, capD, 0, -0.14, 0);
          addSolid(cx, cz, capW, capD, deckY - 0.18, deckY - 0.10, deckY - 0.18);
          for (const side of [-0.32, 0.32]) {
            const px = ew ? 0 : side;
            const pz = ew ? side : 0;
            addCyl(cellGroup, pierMat, 0.085, 0.11, tall, px, -0.1 - tall / 2 + 0.05, pz);
            addBox(cellGroup, footingMat, 0.28, 0.06, 0.28, px, -drop + 0.02, pz);
            addSolid(cx + px, cz + pz, 0.24, 0.24, deckY - drop - 0.05, deckY - 0.10);
          }
        } else {
          // Pier cap beam + twin heavy concrete columns + waterline footings
          const ew = runsEW;
          const capW = ew ? 0.22 : 0.92;
          const capD = ew ? 0.92 : 0.22;
          addBox(cellGroup, concreteMat, capW, 0.055, capD, 0, -0.025, 0);
          for (const side of [-0.32, 0.32]) {
            const px = ew ? 0 : side;
            const pz = ew ? side : 0;
            addCyl(cellGroup, pierMat, 0.095, 0.115, 0.2, px, -0.13, pz);
            addBox(cellGroup, footingMat, 0.26, 0.045, 0.26, px, -0.02, pz);
            addSolid(cx + px, cz + pz, 0.24, 0.24, deckY - Math.max(drop, 0.25), deckY - 0.03);
          }
        }
      }

      // ── 4. Railroad Steel Truss Superstructure ───────────────────────
      if (kind === 'rail') {
        const hasEW = connected[0] && connected[2] && !connected[1] && !connected[3];
        const hasNS = connected[1] && connected[3] && !connected[0] && !connected[2];
        const singleEW = (connected[0] || connected[2]) && !connected[1] && !connected[3];
        const singleNS = (connected[1] || connected[3]) && !connected[0] && !connected[2];

        if (hasEW || hasNS || singleEW || singleNS) {
          const truss = new THREE.Group();
          if (hasNS || singleNS) truss.rotation.y = Math.PI / 2;

          const trussH = 0.58;
          const halfSpan = 0.47; // outside both tracks

          for (const side of [-1, 1]) {
            const sz = side * halfSpan;
            // Lower & upper longitudinal steel chords
            addBox(truss, steelTrussMat, 1.02, 0.042, 0.042, 0, 0.045, sz);
            addBox(truss, steelTrussMat, 1.02, 0.042, 0.042, 0, trussH, sz);
            // Vertical truss posts
            for (const vx of [-0.48, 0, 0.48]) {
              addBox(truss, steelTrussMat, 0.038, trussH - 0.04, 0.038, vx, trussH * 0.5 + 0.02, sz);
            }
            // Diagonal Pratt/Warren truss web members
            addBox(truss, steelTrussMat, 0.03, 0.68, 0.028, -0.24, trussH * 0.5 + 0.02, sz, -0.74);
            addBox(truss, steelTrussMat, 0.03, 0.68, 0.028, 0.24, trussH * 0.5 + 0.02, sz, 0.74);
          }
          // Overhead portal cross-beams bracing the two trusses together
          for (const vx of [-0.48, 0.48]) {
            addBox(truss, steelTrussMat, 0.038, 0.036, halfSpan * 2 + 0.04, vx, trussH, 0);
          }
          cellGroup.add(truss);
        }
      }

      // ── 5. Cable-Stayed Bridge Pylons on Wide Bridges (Avenue/Highway)
      if (kind === 'road' && isWideRoad && (!bridge || bridge.style === 'standard')) {
        const ew = (tile.building.orientation ?? 'EW') === 'EW';
        const spanIndex = ew ? x : z;
        // Place iconic twin towers every 4 tiles along an exposed outer lane edge
        if (spanIndex % 4 === 0) {
          const exposedNorth = ew && !connected[3];
          const exposedSouth = ew && !connected[1];
          const exposedWest = !ew && !connected[2];
          const exposedEast = !ew && !connected[0];
          const towerSides: number[] = [];
          if (exposedNorth) towerSides.push(3);
          if (exposedSouth) towerSides.push(1);
          if (exposedWest) towerSides.push(2);
          if (exposedEast) towerSides.push(0);

          for (const d of towerSides) {
            const tower = new THREE.Group();
            tower.rotation.y = -d * (Math.PI / 2);
            // Sleek tall concrete pylon rising along the outer edge
            addBox(tower, pylonMat, 0.11, 1.35, 0.14, 0.45, 0.66, 0, 0, 0, false);
            addBox(tower, girderMat, 0.13, 0.06, 0.16, 0.45, 1.34, 0, 0, 0, false);
            // Fanning diagonal steel stay cables fore and aft along the bridge deck
            for (const dir of [-1, 1]) {
              for (let c = 0; c < 2; c++) {
                const topY = 1.24 - c * 0.22;
                const deckZ = dir * (0.95 - c * 0.35);
                const len = Math.hypot(topY - 0.08, deckZ);
                const angle = Math.atan2(deckZ, topY - 0.08);
                addBox(
                  tower,
                  cableMat,
                  0.014,
                  len,
                  0.014,
                  0.45,
                  (topY + 0.08) * 0.5,
                  deckZ * 0.5,
                  0,
                  angle,
                  false,
                );
              }
            }
            cellGroup.add(tower);
          }
        }
      }

      slopeWithDeck(cellGroup, cx, cz, deckY);
      root.add(cellGroup);
    }

    // ── 5b. Embankments Under the Ramps Up to Raised Decks ──────────────
    const banks: THREE.BufferGeometry[] = [];
    for (const key of new Set([...allRoadCells, ...allRailCells])) {
      const [x, z] = key.split(',').map(Number);
      if (isSpan(x, z)) continue;
      const lifts = [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]].map(([px, pz]) => deckLiftAt(px, pz) / CELL_SIZE);
      if (Math.max(...lifts) < 0.02) continue;
      // Only the sides: the road is the top. A box's top would fold along the other
      // diagonal from the road's and poke up through it wherever the ramp twists.
      const top = (px: number, pz: number) => groundAt(px, pz) / CELL_SIZE - 0.012;
      const foot = (px: number, pz: number) => top(px, pz) + 0.012 - deckLiftAt(px, pz) / CELL_SIZE - 0.05;
      const ring = [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]];
      const verts: number[] = [];
      for (let i = 0; i < 4; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[(i + 1) % 4];
        // Wound to face out of the cell.
        verts.push(
          ax, top(ax, az), az, bx, foot(bx, bz), bz, ax, foot(ax, az), az,
          ax, top(ax, az), az, bx, top(bx, bz), bz, bx, foot(bx, bz), bz,
        );
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.computeVertexNormals();
      banks.push(geo);
    }
    if (banks.length) {
      const bank = new THREE.Mesh(mergeGeometries(banks), pierMat);
      for (const g of banks) g.dispose();
      bank.castShadow = true;
      bank.receiveShadow = true;
      root.add(bank);
    }

    // ── 6. Chosen Style & Upgrade Fittings, Built Over Whole Spans ──────
    const isRoadway = (x: number, z: number) => allRoadCells.has(`${x},${z}`);
    const isRail = (x: number, z: number) => allRailCells.has(`${x},${z}`);
    const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff3d6, emissive: 0xffd89a, roughness: 0.4 });
    lightMat.name = 'bridge-light';
    this.lights = [lightMat];
    this.setNight(this.night);
    for (const bridge of bridges) {
      if (bridge.style === 'standard' && !bridge.pieces.some(b => b.bridgeLevel)) continue;
      const mats = { paint: paintMat(bridge), cable: cableMat, stone: stoneMat, light: lightMat };
      for (const run of findDeckRuns(bridge, isWater, isRoadway, isRail)) addDeckRun(root, run, bridge, mats);
    }

    root.scale.setScalar(CELL_SIZE);
    this.group.add(root);
  }

  /** Lamps and light strips come on as night falls (0 by day, 1 at night). */
  setNight(amount: number): void {
    this.night = amount;
    for (const mat of this.lights) mat.emissiveIntensity = 0.05 + amount * 2.4;
  }

  /** Solid obstacles for bridge piers, pilings, columns, and shoreline abutments (below deck level). */
  getObstacles(): readonly Obstacle[] {
    return this.obstacles;
  }

  clear(): void {
    this.lights = [];
    this.obstacles = [];
    const mats = new Set<THREE.Material>();
    this.group.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        for (const m of child.material) mats.add(m);
      } else {
        mats.add(child.material);
      }
    });
    for (const m of mats) m.dispose();
    this.group.clear();
  }
}
