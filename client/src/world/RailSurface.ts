import * as THREE from 'three';
import {
  BuildingType,
  CELL_SIZE,
  transportTopology,
  type TransportCrossing,
  getEffectiveSize,
  getRailStationTrackCells,
  isRailStation,
  isRailTrack,
  isRoad,
  type PlacedBuilding,
  type RoadOrientation,
} from '@cityzen/shared';
import { drapeGeometry } from './drape.js';
import { getGround, groundAt } from './ground.js';
import type { CityStyle } from './CityStyle.js';
import { MeshBuilder, type Point } from './MeshBuilder.js';
import { LANE_OFFSET, TRACK_GAUGE } from './RailNetwork.js';

/** East, south, west, north, as [dx, dz] matching RoadSurface. */
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

const BALLAST_Y = 0.025;
const TIE_Y = 0.033;
const RAIL_Y = 0.045;
/** Ballast bed wide enough for both tracks. */
const BALLAST_HALF = 0.43;
/** Half the length of one track's sleepers. */
const TIE_HALF = 0.125;
const TIE_THICK = 0.04;
const RAIL_GAUGE = TRACK_GAUGE;
const RAIL_HALF = 0.014;
/** Lateral offsets of the two track centrelines. */
const TRACKS = [-LANE_OFFSET, LANE_OFFSET] as const;

const BALLAST_COLOR = 0x6f695f;
const BALLAST_ELEC_COLOR = 0x7b7872;
const TIE_WOOD_COLOR = 0x5d432c;
const TIE_CONCRETE_COLOR = 0xa2a7ad;
const RAIL_STEEL_COLOR = 0x9aa4ae;
const PLANK_COLOR = 0x6d5843;

interface RailCell {
  x: number;
  z: number;
  type: BuildingType;
  building: PlacedBuilding;
  stationAxis?: RoadOrientation;
}

interface CrossingRig {
  keys: string[];
  gates: THREE.Object3D[];
  lampsA: THREE.MeshStandardMaterial[];
  lampsB: THREE.MeshStandardMaterial[];
  /** 0 = open (up), 1 = closed (down). */
  closedAmount: number;
}

function axisPoint(cx: number, cz: number, dir: number, along: number, across: number): Point {
  const [dx, dz] = SIDES[dir & 3];
  const [rx, rz] = SIDES[(dir + 1) & 3];
  return [cx + dx * along + rx * across, cz + dz * along + rz * across];
}

function addQuad(
  mesh: MeshBuilder,
  cx: number,
  cz: number,
  dir: number,
  a0: number,
  a1: number,
  c0: number,
  c1: number,
  y: number,
  color: number,
): void {
  mesh.polygon(
    [
      axisPoint(cx, cz, dir, a0, c0),
      axisPoint(cx, cz, dir, a1, c0),
      axisPoint(cx, cz, dir, a1, c1),
      axisPoint(cx, cz, dir, a0, c1),
    ],
    y,
    color,
  );
}

/**
 * Renders the city's double-track railroad network: crushed-stone ballast, timber/concrete sleepers,
 * two parallel tracks (one per direction) with smooth curves & switches, dead-end buffer stops, electrified overhead
 * catenary gantries, and animated level crossings with flashing signals & barrier gates.
 */
export class RailSurface {
  readonly group = new THREE.Group();
  private crossings: CrossingRig[] = [];
  private flashClock = 0;

  constructor() {
    this.group.name = 'rail-surface';
  }

  rebuild(buildings: readonly PlacedBuilding[], gridSize: number, _style: CityStyle): void {
    this.clear();

    const nativeCrossings = transportTopology(buildings).crossings.filter(c => c.native);
    const nativeCrossingCells = new Set(nativeCrossings.flatMap(c => c.cells));
    const cells = new Map<string, RailCell>();
    const roadTileMap = new Map<string, { type: BuildingType; orientation?: RoadOrientation; native: boolean }>();

    for (const b of buildings) {
      if (isRoad(b.type)) {
        const { w, d } = getEffectiveSize(b.type, b.orientation);
        for (let dx = 0; dx < w; dx++) {
          for (let dz = 0; dz < d; dz++) {
            roadTileMap.set(`${b.position.x + dx},${b.position.z + dz}`, {
              native: !!b.freeformSegments,
              type: b.type,
              orientation: b.orientation,
            });
          }
        }
      }
      if (isRailTrack(b.type)) {
        cells.set(`${b.position.x},${b.position.z}`, {
          x: b.position.x,
          z: b.position.z,
          type: b.type,
          building: b,
        });
      } else if (isRailStation(b.type)) {
        for (const tc of getRailStationTrackCells(b)) {
          cells.set(`${tc.x},${tc.z}`, {
            x: tc.x,
            z: tc.z,
            type: b.type,
            building: b,
            stationAxis: tc.axis,
          });
        }
      }
    }

    if (cells.size === 0) return;

    const mesh = new MeshBuilder();
    const propsGroup = new THREE.Group();
    propsGroup.name = 'rail-props';
    const crossingCells = new Map<string, { x: number; z: number; ew: boolean }>();

    const canConnect = (cell: RailCell, dir: number): boolean => {
      const [dx, dz] = SIDES[dir];
      const nx = cell.x + dx;
      const nz = cell.z + dz;
      // Extend cleanly off the map edge when a track reaches the border
      if (nx < 0 || nz < 0 || nx >= gridSize || nz >= gridSize) {
        if (cell.stationAxis) return false;
        const opp = cells.get(`${cell.x - dx},${cell.z - dz}`);
        if (opp) return true;
        // Single edge tile: follow its stored orientation
        const ew = (cell.building.orientation ?? 'EW') === 'EW';
        return ew ? (dir === 0 || dir === 2) : (dir === 1 || dir === 3);
      }
      const neighbor = cells.get(`${nx},${nz}`);
      if (!neighbor) return false;
      if (neighbor.stationAxis === 'EW' && dz !== 0) return false;
      if (neighbor.stationAxis === 'NS' && dx !== 0) return false;
      return true;
    };

    // A station's platform track carries on the style of the line it was built over.
    const electrifiedStations = new Set<string>();
    for (const cell of cells.values()) {
      if (!cell.stationAxis || electrifiedStations.has(cell.building.id)) continue;
      const [dx, dz] = cell.stationAxis === 'EW' ? [1, 0] : [0, 1];
      for (const side of [-1, 1]) {
        const n = cells.get(`${cell.x + dx * side},${cell.z + dz * side}`);
        if (n && !n.stationAxis && n.type === BuildingType.RAIL_ELECTRIFIED) electrifiedStations.add(cell.building.id);
      }
    }

    for (const cell of cells.values()) {
      if (cell.building.freeformSegments) continue;
      const { x, z, type } = cell;
      const cx = x + 0.5;
      const cz = z + 0.5;
      const links = [0, 1, 2, 3].map(d => canConnect(cell, d));
      const count = links.filter(Boolean).length;
      const key = `${x},${z}`;
      const roadInfo = roadTileMap.get(key);
      const isElec = type === BuildingType.RAIL_ELECTRIFIED || electrifiedStations.has(cell.building.id);
      // Under a platform canopy, depot shed or yard crane: contact wires only, no portal masts.
      const masts = !cell.stationAxis;
      const isCrossing = !nativeCrossingCells.has(key) && (type === BuildingType.RAIL_CROSSING || (!!roadInfo && !roadInfo.native));
      const ballastColor = isElec ? BALLAST_ELEC_COLOR : BALLAST_COLOR;
      const tieColor = isElec ? TIE_CONCRETE_COLOR : TIE_WOOD_COLOR;

      // Determine crossing rail axis (following connected rail, or perpendicular to underlying/adjacent road)
      if (isCrossing) {
        const railEW = links[0] || links[2];
        const railNS = links[1] || links[3];
        const roadEW = roadTileMap.has(`${x + 1},${z}`) || roadTileMap.has(`${x - 1},${z}`);
        const roadNS = roadTileMap.has(`${x},${z + 1}`) || roadTileMap.has(`${x},${z - 1}`);
        let ew: boolean;
        if (railEW && !railNS) ew = true;
        else if (railNS && !railEW) ew = false;
        else if (roadInfo?.orientation) ew = roadInfo.orientation !== 'EW';
        else if (roadNS && !roadEW) ew = true;
        else if (roadEW && !roadNS) ew = false;
        else ew = (cell.building.orientation ?? 'EW') === 'EW';

        const dir = ew ? 0 : 1;
        const isDirt = roadInfo?.type === BuildingType.ROAD_DIRT;
        const panelColor = isDirt ? PLANK_COLOR : 0x585e66;

        // Grade-crossing deck panel across both tracks, dark flangeway grooves, hazard edge strips, flush steel rails
        addQuad(mesh, cx, cz, dir, -0.5, 0.5, -0.45, 0.45, 0.0305, panelColor);
        if (!isDirt) {
          for (const side of [-1, 1]) {
            addQuad(mesh, cx, cz, dir, -0.5, 0.5, side * 0.45, side * 0.47, 0.0315, 0xd4a017);
          }
        }
        for (const track of TRACKS) {
          for (const side of [-1, 1]) {
            const c = track + side * RAIL_GAUGE;
            addQuad(mesh, cx, cz, dir, -0.5, 0.5, c - side * (RAIL_HALF + 0.014), c - side * RAIL_HALF, 0.0312, 0x1b1f24);
            addQuad(mesh, cx, cz, dir, -0.5, 0.5, c - RAIL_HALF, c + RAIL_HALF, RAIL_Y, RAIL_STEEL_COLOR);
          }
        }
        if (railEW && railNS) {
          const crossDir = ew ? 1 : 0;
          for (const track of TRACKS) {
            for (const side of [-1, 1]) {
              const c = track + side * RAIL_GAUGE;
              addQuad(mesh, cx, cz, crossDir, -0.5, 0.5, c - RAIL_HALF, c + RAIL_HALF, RAIL_Y - 0.001, RAIL_STEEL_COLOR);
            }
          }
        }
        if (isElec) {
          this.addCrossingCatenary(propsGroup, cx, cz, ew, roadTileMap, x, z);
        }
        crossingCells.set(key, { x, z, ew });
        continue;
      }

      // Smooth 90-degree curve when exactly 2 perpendicular neighbors connect
      if (count === 2 && links[0] !== links[2]) {
        const a = links[0] ? 1 : -1;
        const b = links[1] ? 1 : -1;
        const px = a > 0 ? x + 1 : x;
        const pz = b > 0 ? z + 1 : z;
        const mid = Math.atan2(-b, -a);
        const from = mid - Math.PI / 4;
        const to = mid + Math.PI / 4;

        mesh.ring(px, pz, 0.5 - BALLAST_HALF, 0.5 + BALLAST_HALF, from, to, BALLAST_Y, ballastColor);
        // Two concentric tracks: radial sleepers and curved twin steel rails
        for (const track of TRACKS) {
          const rc = 0.5 + track;
          const tieCount = Math.max(3, Math.round(rc * 9));
          for (let i = 0; i < tieCount; i++) {
            const ang = from + ((to - from) * (i + 0.5)) / tieCount;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const tx = -sa, tz = ca;
            const r0 = rc - TIE_HALF;
            const r1 = rc + TIE_HALF;
            const ht = TIE_THICK * 0.5;
            mesh.polygon(
              [
                [px + ca * r0 - tx * ht, pz + sa * r0 - tz * ht],
                [px + ca * r1 - tx * ht, pz + sa * r1 - tz * ht],
                [px + ca * r1 + tx * ht, pz + sa * r1 + tz * ht],
                [px + ca * r0 + tx * ht, pz + sa * r0 + tz * ht],
              ],
              TIE_Y,
              tieColor,
            );
          }
          for (const side of [-1, 1]) {
            const r = rc + side * RAIL_GAUGE;
            mesh.ring(px, pz, r - RAIL_HALF, r + RAIL_HALF, from, to, RAIL_Y, RAIL_STEEL_COLOR);
          }
        }
        if (isElec) {
          const mastAng = (from + to) * 0.5;
          const mx = px + Math.cos(mastAng) * 0.96;
          const mz = pz + Math.sin(mastAng) * 0.96;
          const bx = px + Math.cos(mastAng) * (0.5 - LANE_OFFSET);
          const bz = pz + Math.sin(mastAng) * (0.5 - LANE_OFFSET);
          this.addCurvedCatenaryMast(propsGroup, mx, mz, bx, bz);
        }
        continue;
      }

      // Straight track, dead end, or switch/junction (3-4 ways)
      if (count === 0) {
        const dir = (cell.building.orientation ?? 'EW') === 'EW' ? 0 : 1;
        this.addStraightSegment(mesh, cx, cz, dir, -0.5, 0.5, ballastColor, tieColor);
        if (isElec) this.addCatenaryGantry(propsGroup, cx, cz, dir === 0, masts);
        continue;
      }

      if (count === 1) {
        const d = links.indexOf(true);
        // Extend from connected side (+0.5) to center-ish (-0.28) with a buffer stop at the end
        this.addStraightSegment(mesh, cx, cz, d, -0.28, 0.5, ballastColor, tieColor);
        for (const track of TRACKS) this.addBufferStop(propsGroup, cx, cz, d, track);
        if (isElec) this.addCatenaryGantry(propsGroup, cx, cz, d === 0 || d === 2, masts);
        continue;
      }

      if (count === 2 && links[0] === links[2]) {
        const dir = links[0] ? 0 : 1;
        this.addStraightSegment(mesh, cx, cz, dir, -0.5, 0.5, ballastColor, tieColor);
        if (isElec) this.addCatenaryGantry(propsGroup, cx, cz, dir === 0, masts);
        continue;
      }

      // 3-way switch or 4-way diamond crossing
      mesh.rect(
        cx - BALLAST_HALF, cz - BALLAST_HALF,
        cx + BALLAST_HALF, cz + BALLAST_HALF,
        BALLAST_Y, ballastColor,
      );
      for (let d = 0; d < 4; d++) {
        if (!links[d]) continue;
        this.addStraightSegment(mesh, cx, cz, d, 0, 0.5, ballastColor, tieColor);
      }
      // Curved turnout rails connecting perpendicular branches cleanly
      for (let d = 0; d < 4; d++) {
        const nextD = (d + 1) & 3;
        if (!links[d] || !links[nextD]) continue;
        const a = d === 0 || nextD === 0 ? 1 : -1;
        const b = d === 1 || nextD === 1 ? 1 : -1;
        const px = a > 0 ? x + 1 : x;
        const pz = b > 0 ? z + 1 : z;
        const mid = Math.atan2(-b, -a);
        const from = mid - Math.PI / 4;
        const to = mid + Math.PI / 4;
        for (const track of TRACKS) {
          for (const side of [-1, 1]) {
            const r = 0.5 + track + side * RAIL_GAUGE;
            mesh.ring(px, pz, r - RAIL_HALF * 0.85, r + RAIL_HALF * 0.85, from, to, RAIL_Y - 0.001, RAIL_STEEL_COLOR);
          }
        }
      }
      if (isElec) this.addCatenaryGantry(propsGroup, cx, cz, links[0] && links[2], masts);
    }

    if (crossingCells.size > 0) {
      this.buildAllCrossingClusters(propsGroup, crossingCells);
    }

    for (const crossing of nativeCrossings) this.buildNativeCrossing(mesh, propsGroup, crossing);

    const flat = mesh.build();
    flat.scale(CELL_SIZE, CELL_SIZE, CELL_SIZE);
    const geometry = drapeGeometry(flat, getGround());
    if (geometry !== flat) flat.dispose();
    const surfaceMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.18,
      side: THREE.DoubleSide,
    });
    const surfaceMesh = new THREE.Mesh(geometry, surfaceMat);
    surfaceMesh.name = 'rail-track-surface';
    surfaceMesh.receiveShadow = true;
    this.group.add(surfaceMesh);

    if (propsGroup.children.length > 0) {
      // Gantries, crossing gates and masts stand on the ground at their cell (in cells, like the group).
      for (const prop of propsGroup.children) prop.position.y += groundAt(prop.position.x, prop.position.z) / CELL_SIZE;
      propsGroup.scale.setScalar(CELL_SIZE);
      this.group.add(propsGroup);
    }
  }

  private buildNativeCrossing(mesh: MeshBuilder, parent: THREE.Group, c: TransportCrossing): void {
    const sine = Math.max(.12, Math.abs(c.road.x * c.rail.z - c.road.z * c.rail.x));
    const extent = Math.min(8, c.road.half / sine);
    const point = (a: number, n: number): Point => [c.point.x + c.rail.x * a - c.rail.z * n, c.point.z + c.rail.z * a + c.rail.x * n];
    const quad = (a: number, b: number, n: number, m: number, y: number, color: number) =>
      mesh.polygon([point(a,n),point(b,n),point(b,m),point(a,m)], y, color);
    quad(-extent, extent, -.43, .43, .041, 0x585e66);
    for (const track of TRACKS) for (const side of [-1, 1]) {
      const n = track + side * RAIL_GAUGE;
      quad(-extent, extent, n-.028, n+.028, .046, 0x1b1f24);
      quad(-extent, extent, n-RAIL_HALF, n+RAIL_HALF, .048, RAIL_STEEL_COLOR);
    }
    this.buildCrossingClusterProps(parent, [{ x: Math.floor(c.point.x), z: Math.floor(c.point.z), ew: true }], c.cells,
      { point: c.point, rail: c.rail, halfRoad: extent, halfTrack: .53 });
  }

  private addStraightSegment(
    mesh: MeshBuilder,
    cx: number,
    cz: number,
    dir: number,
    a0: number,
    a1: number,
    ballastColor: number,
    tieColor: number,
  ): void {
    addQuad(mesh, cx, cz, dir, a0, a1, -BALLAST_HALF, BALLAST_HALF, BALLAST_Y, ballastColor);
    const span = a1 - a0;
    const step = 0.125;
    const n = Math.max(1, Math.floor(span / step));
    const offset = (span - (n - 1) * step) * 0.5;
    for (const track of TRACKS) {
      for (let i = 0; i < n; i++) {
        const a = a0 + offset + i * step;
        addQuad(mesh, cx, cz, dir, a - TIE_THICK * 0.5, a + TIE_THICK * 0.5, track - TIE_HALF, track + TIE_HALF, TIE_Y, tieColor);
      }
      for (const side of [-1, 1]) {
        const c = track + side * RAIL_GAUGE;
        addQuad(mesh, cx, cz, dir, a0, a1, c - RAIL_HALF, c + RAIL_HALF, RAIL_Y, RAIL_STEEL_COLOR);
      }
    }
  }

  private addBufferStop(parent: THREE.Group, cx: number, cz: number, connectedDir: number, track: number): void {
    const g = new THREE.Group();
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.6, metalness: 0.4 });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.5 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.5 });

    // Crossbeam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.24), beamMat);
    beam.position.set(-0.26, 0.1, track);
    g.add(beam);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.024, 0.1), stripeMat);
    stripe.position.set(-0.26, 0.1, track);
    g.add(stripe);

    // Twin angled struts anchored to the rails
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.025), metalMat);
      strut.position.set(-0.2, 0.075, track + side * RAIL_GAUGE);
      strut.rotation.z = -0.45;
      g.add(strut);
    }

    g.position.set(cx, 0, cz);
    // connectedDir: 0=E, 1=S, 2=W, 3=N -> rotate so -x faces away from connectedDir
    g.rotation.y = -connectedDir * (Math.PI / 2);
    parent.add(g);
  }

  private addCatenaryGantry(parent: THREE.Group, cx: number, cz: number, ew: boolean, masts = true): void {
    const g = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x78909c, roughness: 0.45, metalness: 0.55 });
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.4, metalness: 0.7 });

    // Overhead contact wire above each track, spanning the full tile
    for (const track of TRACKS) {
      const wire = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.012, 0.012), wireMat);
      wire.position.set(0, 0.68, track);
      g.add(wire);
    }

    // Steel portal on every other tile: masts either side, a headspan beam & droppers
    if (masts && (Math.floor(cx) + Math.floor(cz)) % 2 === 0) {
      for (const side of [-1, 1]) {
        const mast = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.78, 0.036), steelMat);
        mast.position.set(0, 0.39, side * 0.47);
        g.add(mast);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.98), steelMat);
      beam.position.set(0, 0.76, 0);
      g.add(beam);
      for (const track of TRACKS) {
        const dropper = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.08, 0.014), steelMat);
        dropper.position.set(0, 0.71, track);
        g.add(dropper);
      }
    }

    g.position.set(cx, 0, cz);
    if (!ew) g.rotation.y = Math.PI / 2;
    parent.add(g);
  }

  private addCurvedCatenaryMast(parent: THREE.Group, mx: number, mz: number, bx: number, bz: number): void {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x78909c, roughness: 0.45, metalness: 0.55 });
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.78, 0.036), steelMat);
    mast.position.set(mx, 0.39, mz);
    parent.add(mast);

    const dx = bx - mx;
    const dz = bz - mz;
    const len = Math.hypot(dx, dz) || 0.01;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.022, 0.022), steelMat);
    arm.position.set((mx + bx) * 0.5, 0.73, (mz + bz) * 0.5);
    arm.rotation.y = Math.atan2(-dz, dx);
    parent.add(arm);
  }

  private addCrossingCatenary(
    parent: THREE.Group,
    cx: number,
    cz: number,
    ew: boolean,
    roadTileMap: ReadonlyMap<string, unknown>,
    x: number,
    z: number,
  ): void {
    const g = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x78909c, roughness: 0.45, metalness: 0.55 });
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.4, metalness: 0.7 });

    // Continuous overhead contact wires across the road crossing
    for (const track of TRACKS) {
      const wire = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.012, 0.012), wireMat);
      wire.position.set(0, 0.68, track);
      g.add(wire);
    }

    // Only place a support mast if one of the perpendicular shoulders is outside the roadway
    const sidePosClear = ew ? !roadTileMap.has(`${x},${z + 1}`) : !roadTileMap.has(`${x + 1},${z}`);
    const sideNegClear = ew ? !roadTileMap.has(`${x},${z - 1}`) : !roadTileMap.has(`${x - 1},${z}`);
    const mastSide = sidePosClear ? 1 : sideNegClear ? -1 : 0;
    if (mastSide !== 0 && (x + z) % 2 === 0) {
      const mast = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.78, 0.036), steelMat);
      mast.position.set(-0.44, 0.39, mastSide * 0.48);
      g.add(mast);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.72), steelMat);
      arm.position.set(-0.44, 0.73, mastSide * 0.13);
      g.add(arm);
    }

    g.position.set(cx, 0, cz);
    if (!ew) g.rotation.y = Math.PI / 2;
    parent.add(g);
  }

  /**
   * Groups contiguous crossing cells (e.g. multi-lane Avenues/Highways or parallel double tracks)
   * into unified intersections so signal posts & gates stand cleanly on the outer road curbs
   * rather than between lanes or between parallel tracks.
   */
  private buildAllCrossingClusters(
    parent: THREE.Group,
    crossingCells: ReadonlyMap<string, { x: number; z: number; ew: boolean }>,
  ): void {
    const visited = new Set<string>();
    for (const [key, seed] of crossingCells) {
      if (visited.has(key)) continue;
      visited.add(key);
      const cluster = [seed];
      const keys = [key];
      let head = 0;
      while (head < cluster.length) {
        const cur = cluster[head++];
        for (const [dx, dz] of SIDES) {
          const nk = `${cur.x + dx},${cur.z + dz}`;
          if (visited.has(nk)) continue;
          const next = crossingCells.get(nk);
          if (!next || next.ew !== seed.ew) continue;
          visited.add(nk);
          cluster.push(next);
          keys.push(nk);
        }
      }
      this.buildCrossingClusterProps(parent, cluster, keys);
    }
  }

  private buildCrossingClusterProps(
    parent: THREE.Group,
    cluster: ReadonlyArray<{ x: number; z: number; ew: boolean }>,
    keys: string[],
    frame?: { point: { x: number; z: number }; rail: { x: number; z: number }; halfRoad: number; halfTrack: number },
  ): void {
    const railEW = cluster[0].ew;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const c of cluster) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.z < minZ) minZ = c.z;
      if (c.z > maxZ) maxZ = c.z;
    }

    const midX = (minX + maxX + 1) * 0.5;
    const midZ = (minZ + maxZ + 1) * 0.5;
    const halfRoad = frame?.halfRoad ?? (railEW ? maxX - minX + 1 : maxZ - minZ + 1) * 0.5;
    const halfTrack = frame?.halfTrack ?? (railEW ? maxZ - minZ + 1 : maxX - minX + 1) * 0.5;

    const root = new THREE.Group();
    root.position.set(midX, 0, midZ);
    if (frame) {
      root.name = 'freeform-level-crossing';
      root.position.set(frame.point.x, 0, frame.point.z);
      root.rotation.y = -Math.atan2(frame.rail.z, frame.rail.x);
    } else if (!railEW) root.rotation.y = Math.PI / 2;

    const postMat = new THREE.MeshStandardMaterial({ color: 0x455a64, roughness: 0.5, metalness: 0.4 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.5 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.5 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x1e2226, roughness: 0.6 });

    const lampMatA = new THREE.MeshStandardMaterial({
      color: 0x551111,
      emissive: 0xff1744,
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    const lampMatB = new THREE.MeshStandardMaterial({
      color: 0x551111,
      emissive: 0xff1744,
      emissiveIntensity: 0,
      roughness: 0.3,
    });

    const gates: THREE.Object3D[] = [];
    const wideCrossing = halfRoad >= 0.95;
    const postHeight = wideCrossing ? 0.86 : 0.54;
    const segLen = 0.155;
    const segCount = Math.max(4, Math.ceil((halfRoad + 0.02) / segLen));

    // Two opposing right-hand curb signal posts + counterweighted barrier arms guarding the outer road approaches
    for (const side of [-1, 1] as const) {
      const px = side * (halfRoad + 0.055);
      const pz = side * (halfTrack - 0.03);
      const dir = -side; // points inward across the approaching lanes toward the road centerline

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, postHeight, 8), postMat);
      post.position.set(px, postHeight * 0.5, pz);
      root.add(post);

      // White St. Andrew's crossbuck X
      for (const tilt of [0.65, -0.65]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.028, 0.014), whiteMat);
        bar.position.set(px, 0.45, pz);
        bar.rotation.z = tilt;
        root.add(bar);
      }

      // Twin red flashing warning lights on the curb post
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.042, 0.032), housingMat);
      housing.position.set(px, 0.34, pz);
      root.add(housing);

      const lamp1 = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), lampMatA);
      lamp1.position.set(px - 0.045, 0.34, pz);
      root.add(lamp1);
      const lamp2 = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), lampMatB);
      lamp2.position.set(px + 0.045, 0.34, pz);
      root.add(lamp2);

      // Multi-lane Avenue / Highway overhead cantilever warning signal arm
      if (wideCrossing) {
        const reach = Math.min(1.15, halfRoad * 0.72);
        const cantArm = new THREE.Mesh(new THREE.BoxGeometry(reach, 0.026, 0.026), postMat);
        cantArm.position.set(px + dir * reach * 0.5, postHeight - 0.04, pz);
        root.add(cantArm);

        const ohX = px + dir * reach * 0.82;
        const ohBox = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.046, 0.034), housingMat);
        ohBox.position.set(ohX, postHeight - 0.09, pz);
        root.add(ohBox);

        const ohLamp1 = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), lampMatB);
        ohLamp1.position.set(ohX - 0.048, postHeight - 0.09, pz);
        root.add(ohLamp1);
        const ohLamp2 = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), lampMatA);
        ohLamp2.position.set(ohX + 0.048, postHeight - 0.09, pz);
        root.add(ohLamp2);
      }

      // Pivoting red-and-white barrier arm spanning across the approaching lane(s)
      const pivot = new THREE.Group();
      pivot.position.set(px, 0.19, pz);
      const counterweight = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.042, 0.036), housingMat);
      counterweight.position.set(-dir * 0.055, 0, 0);
      pivot.add(counterweight);

      for (let seg = 0; seg < segCount; seg++) {
        const piece = new THREE.Mesh(
          new THREE.BoxGeometry(segLen, 0.024, 0.02),
          seg % 2 === 0 ? redMat : whiteMat,
        );
        piece.position.set(dir * (0.08 + seg * segLen), 0, 0);
        pivot.add(piece);
      }
      // Open position: angled up ~78 degrees
      pivot.rotation.z = side * -1.36;
      pivot.userData.side = side;
      root.add(pivot);
      gates.push(pivot);
    }

    parent.add(root);
    this.crossings.push({
      keys,
      gates,
      lampsA: [lampMatA],
      lampsB: [lampMatB],
      closedAmount: 0,
    });
  }

  /** Smoothly lowers/raises crossing gates and flashes warning lights when trains approach. */
  updateCrossings(closedKeys: ReadonlySet<string>, dt: number): void {
    if (this.crossings.length === 0) return;
    this.flashClock += dt;
    const blinkA = Math.floor(this.flashClock * 4.5) % 2 === 0;

    for (const rig of this.crossings) {
      const isClosed = rig.keys.some(k => closedKeys.has(k));
      const target = isClosed ? 1 : 0;
      const speed = 2.4;
      if (rig.closedAmount < target) {
        rig.closedAmount = Math.min(1, rig.closedAmount + dt * speed);
      } else if (rig.closedAmount > target) {
        rig.closedAmount = Math.max(0, rig.closedAmount - dt * speed);
      }

      for (const gate of rig.gates) {
        const side = (gate.userData.side as number) || 1;
        // 0 -> open (-1.36 * side), 1 -> closed (0)
        gate.rotation.z = side * -1.36 * (1 - rig.closedAmount);
      }

      const active = target > 0 || rig.closedAmount > 0.05;
      for (const m of rig.lampsA) {
        m.emissiveIntensity = active && blinkA ? 2.4 : 0;
      }
      for (const m of rig.lampsB) {
        m.emissiveIntensity = active && !blinkA ? 2.4 : 0;
      }
    }
  }

  clear(): void {
    this.crossings = [];
    this.group.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) m.dispose();
    });
    this.group.clear();
  }
}
