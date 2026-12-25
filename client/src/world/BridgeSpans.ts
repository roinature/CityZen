import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BRIDGE_PAINT_DEFS, getBridgeLevel, getEffectiveSize, isRoundabout, type Bridge, type PlacedBuilding } from '@cityzen/shared';
import { groundAt } from './ground.js';

/** A straight stretch of bridge deck with nothing joining it from the side. */
export interface DeckRun {
  /** Runs along x (EW) rather than z. */
  alongX: boolean;
  /** First tile along the run, and how many there are. */
  start: number;
  length: number;
  /** First tile across the run, and how many lanes of tiles wide it is. */
  across: number;
  width: number;
  /** Upgrade tier of each tile along the run. */
  levels: number[];
}

type Cell = { x: number; z: number; alongX: boolean; level: number; open: boolean };

/**
 * Splits a bridge into straight runs. Tiles where a road or railway joins from the
 * side are left out, so that no truss, arch or cable is built across the way in.
 */
export function findDeckRuns(
  bridge: Bridge,
  isWater: (x: number, z: number) => boolean,
  isRoadway: (x: number, z: number) => boolean,
  isRail: (x: number, z: number) => boolean,
): DeckRun[] {
  const cells = new Map<string, Cell>();
  for (const b of bridge.pieces) {
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) {
        if (!isWater(x, z)) continue;
        cells.set(`${x},${z}`, {
          x, z, alongX: runsAlongX(b, x, z, w === 1 && d === 1, isRoadway),
          level: getBridgeLevel(b), open: !isRoundabout(b.type) && !isRail(x, z),
        });
      }
    }
  }

  // Cross-sections: the tiles side by side at one point along the road.
  const slices = new Map<string, { alongX: boolean; at: number; across: number; width: number; level: number }>();
  for (const cell of cells.values()) {
    const { alongX } = cell;
    const at = alongX ? cell.x : cell.z;
    const lane = alongX ? cell.z : cell.x;
    const find = (l: number) => {
      const c = cells.get(alongX ? `${at},${l}` : `${l},${at}`);
      return c?.alongX === alongX ? c : undefined;
    };
    if (find(lane - 1)) continue;
    const lanes = [cell];
    for (let next = find(lane + 1); next; next = find(lane + lanes.length)) lanes.push(next);
    const joined = [lane - 1, lane + lanes.length].some(l => alongX ? isRoadway(at, l) || isRail(at, l) : isRoadway(l, at) || isRail(l, at));
    if (joined || lanes.some(l => !l.open)) continue;
    slices.set(`${alongX}:${lane}:${lanes.length}:${at}`, {
      alongX, at, across: lane, width: lanes.length, level: Math.min(...lanes.map(l => l.level)),
    });
  }

  const runs: DeckRun[] = [];
  for (const s of slices.values()) {
    const key = (at: number) => `${s.alongX}:${s.across}:${s.width}:${at}`;
    if (slices.has(key(s.at - 1))) continue;
    const levels = [s.level];
    for (let next = slices.get(key(s.at + 1)); next; next = slices.get(key(s.at + levels.length))) levels.push(next.level);
    runs.push({ alongX: s.alongX, start: s.at, length: levels.length, across: s.across, width: s.width, levels });
  }
  return runs;
}

function runsAlongX(
  b: PlacedBuilding, x: number, z: number, single: boolean, isRoadway: (x: number, z: number) => boolean,
): boolean {
  if (single) {
    const ew = isRoadway(x - 1, z) || isRoadway(x + 1, z);
    const ns = isRoadway(x, z - 1) || isRoadway(x, z + 1);
    if (ew !== ns) return ew;
  }
  return (b.orientation ?? 'EW') === 'EW';
}

/** Headroom over the deck below which nothing may cross it. */
const CLEARANCE = 0.55;
/** From the edge of the deck to the line of the parapet, where the structure stands. */
const EDGE = 0.04;

type Point = readonly [along: number, up: number, across: number];

/** Collects a bridge's parts by material, to draw each as one mesh. */
class Parts {
  private byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();

  constructor(private readonly run: DeckRun) {}

  /** Point of the run in city tiles, standing on the ground beneath it. */
  private place([along, up, across]: Point): THREE.Vector3 {
    const { run } = this;
    const a = run.start + along;
    const c = run.across + run.width / 2 + across;
    const x = run.alongX ? a : c;
    const z = run.alongX ? c : a;
    return new THREE.Vector3(x, groundAt(x, z) + up, z);
  }

  private add(mat: THREE.Material, geo: THREE.BufferGeometry): void {
    const list = this.byMaterial.get(mat);
    if (list) list.push(geo);
    else this.byMaterial.set(mat, [geo]);
  }

  /** A box centred on `at`, sized along, up and across the run. */
  box(mat: THREE.Material, at: Point, along: number, up: number, across: number): void {
    const { x, y, z } = this.place(at);
    const geo = new THREE.BoxGeometry(this.run.alongX ? along : across, up, this.run.alongX ? across : along);
    geo.translate(x, y, z);
    // Follow the deck: laid flat at its centre height, a long parapet would float off a
    // sloped deck and per-tile railings would step down it.
    const position = geo.attributes.position;
    const centre = groundAt(x, z);
    for (let i = 0; i < position.count; i++) {
      position.setY(i, position.getY(i) + groundAt(position.getX(i), position.getZ(i)) - centre);
    }
    position.needsUpdate = true;
    geo.computeVertexNormals();
    this.add(mat, geo);
  }

  /** A square bar, or a round cable, from one point to another. */
  bar(mat: THREE.Material, from: Point, to: Point, thick: number, round = false): void {
    const a = this.place(from);
    const b = this.place(to);
    const dir = b.clone().sub(a);
    const length = dir.length();
    if (length < 1e-4) return;
    const geo = round
      ? new THREE.CylinderGeometry(thick / 2, thick / 2, length, 5, 1, true)
      : new THREE.BoxGeometry(thick, length, thick);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    const mid = a.add(b).multiplyScalar(0.5);
    this.add(mat, geo.translate(mid.x, mid.y, mid.z));
  }

  addTo(group: THREE.Object3D): void {
    for (const [mat, geos] of this.byMaterial) {
      const merged = mergeGeometries(geos);
      for (const g of geos) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = mat.name !== 'bridge-light';
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.byMaterial.clear();
  }
}

export interface BridgeMaterials {
  paint: THREE.Material;
  cable: THREE.Material;
  stone: THREE.Material;
  light: THREE.Material;
}

export function bridgePaintColor(bridge: Bridge): number {
  return BRIDGE_PAINT_DEFS[bridge.paint].color;
}

/** Builds what stands above one run of a bridge: its style, and the fittings of each upgrade. */
export function addDeckRun(group: THREE.Object3D, run: DeckRun, bridge: Bridge, mats: BridgeMaterials): void {
  const parts = new Parts(run);
  const side = run.width / 2 - EDGE;
  switch (bridge.style) {
    case 'stone': stone(parts, run, side, mats); break;
    case 'arch': arch(parts, run, side, mats); break;
    case 'truss': truss(parts, run, side, mats); break;
    case 'suspension': suspension(parts, run, side, mats); break;
    case 'cable_stayed': cableStayed(parts, run, side, mats); break;
  }
  fittings(parts, run, side, mats);
  parts.addTo(group);
}

const SIDES = [-1, 1] as const;

function stone(parts: Parts, run: DeckRun, side: number, { stone: mat }: BridgeMaterials): void {
  for (const s of SIDES) {
    parts.box(mat, [run.length / 2, 0.085, s * side], run.length, 0.17, 0.09);
    parts.box(mat, [run.length / 2, 0.18, s * side], run.length, 0.025, 0.12);
    const refuges = Math.max(1, Math.round(run.length / 2));
    for (let i = 0; i <= refuges; i++) {
      const along = Math.min(run.length - 0.09, Math.max(0.09, run.length * i / refuges));
      const tall = i === 0 || i === refuges;
      const h = tall ? 0.42 : 0.26;
      // Piers bulge out over the water, past the edge of the deck.
      parts.box(mat, [along, h / 2, s * (side + 0.05)], 0.18, h, 0.18);
      parts.box(mat, [along, h + 0.015, s * (side + 0.05)], 0.22, 0.03, 0.22);
    }
  }
}

function arch(parts: Parts, run: DeckRun, side: number, { paint, cable }: BridgeMaterials): void {
  const count = Math.max(1, Math.ceil(run.length / 10));
  const span = run.length / count;
  const rise = Math.min(1.7, Math.max(0.3, span * 0.22));
  const steps = Math.max(8, Math.round(span * 3));
  const height = (t: number) => 0.04 + rise * 4 * t * (1 - t);
  for (let n = 0; n < count; n++) {
    const from = n * span;
    for (const s of SIDES) {
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps;
        const t1 = (i + 1) / steps;
        parts.bar(paint, [from + t0 * span, height(t0), s * side], [from + t1 * span, height(t1), s * side], 0.065);
      }
      for (let u = 0.5; u < span; u += 0.5) {
        const top = height(u / span);
        if (top > 0.2) parts.bar(cable, [from + u, 0.03, s * side], [from + u, top, s * side], 0.014, true);
      }
    }
    for (let i = 1; i < steps; i += 2) {
      const t = i / steps;
      if (height(t) < CLEARANCE) continue;
      parts.bar(paint, [from + t * span, height(t), -side], [from + t * span, height(t), side], 0.04);
    }
  }
  parts.box(paint, [run.length / 2, 0.03, -side], run.length, 0.06, 0.06);
  parts.box(paint, [run.length / 2, 0.03, side], run.length, 0.06, 0.06);
}

function truss(parts: Parts, run: DeckRun, side: number, { paint }: BridgeMaterials): void {
  const top = 0.62;
  const L = run.length;
  const panels = L * 2;
  const panel = L / panels;
  for (const s of SIDES) {
    const v = s * side;
    parts.box(paint, [L / 2, 0.04, v], L, 0.05, 0.05);
    // The top chord slopes down to the deck at both ends.
    parts.box(paint, [L / 2, top, v], L - 2 * panel, 0.05, 0.05);
    parts.bar(paint, [0, 0.04, v], [panel, top, v], 0.05);
    parts.bar(paint, [L, 0.04, v], [L - panel, top, v], 0.05);
    for (let i = 1; i < panels; i++) {
      parts.bar(paint, [i * panel, 0.04, v], [i * panel, top, v], 0.032);
      if (i === panels - 1) continue;
      const up = i < panels / 2;
      parts.bar(paint, [i * panel, up ? top : 0.04, v], [(i + 1) * panel, up ? 0.04 : top, v], 0.026);
    }
  }
  for (let i = 1; i < panels; i += 2) parts.bar(paint, [i * panel, top, -side], [i * panel, top, side], 0.034);
  parts.bar(paint, [L - panel, top, -side], [L - panel, top, side], 0.034);
}

/** Where the towers stand, with side spans `SIDE_SPAN` of the main ones. */
const SIDE_SPAN = 0.4;
function towers(run: DeckRun, reach: number): { at: number[]; main: number; sideSpan: number } {
  const count = Math.max(2, Math.round(run.length / reach) + 1);
  const main = run.length / (count - 1 + 2 * SIDE_SPAN);
  const sideSpan = main * SIDE_SPAN;
  return { at: Array.from({ length: count }, (_, i) => sideSpan + i * main), main, sideSpan };
}

function tower(parts: Parts, at: number, side: number, height: number, mat: THREE.Material): void {
  for (const s of SIDES) {
    parts.box(mat, [at, height / 2 - 0.05, s * side], 0.11, height + 0.1, 0.08);
    parts.box(mat, [at, height, s * side], 0.14, 0.04, 0.11);
  }
  for (let y = height - 0.12; y > CLEARANCE; y -= 0.5) parts.box(mat, [at, y, 0], 0.07, 0.07, side * 2);
}

function suspension(parts: Parts, run: DeckRun, side: number, { paint, cable }: BridgeMaterials): void {
  const { at, main, sideSpan } = towers(run, 12);
  const H = Math.min(2.4, Math.max(0.75, 0.5 + main * 0.16));
  const low = 0.2;
  for (const u of at) tower(parts, u, side, H, paint);
  for (const s of SIDES) {
    const v = s * side;
    parts.box(paint, [run.length / 2, 0.035, v], run.length, 0.07, 0.05);
    const cableRun = (from: number, length: number, height: (t: number) => number) => {
      const steps = Math.max(5, Math.round(length * 2));
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps;
        const t1 = (i + 1) / steps;
        parts.bar(paint, [from + t0 * length, height(t0), v], [from + t1 * length, height(t1), v], 0.032, true);
        if (i && height(t0) > 0.16) parts.bar(cable, [from + t0 * length, 0.06, v], [from + t0 * length, height(t0), v], 0.011, true);
      }
    };
    for (let i = 0; i + 1 < at.length; i++) cableRun(at[i], main, t => low + (H - low) * (2 * t - 1) ** 2);
    cableRun(0, sideSpan, t => 0.08 + (H - 0.08) * t ** 1.5);
    cableRun(run.length - sideSpan, sideSpan, t => 0.08 + (H - 0.08) * (1 - t) ** 1.5);
  }
}

function cableStayed(parts: Parts, run: DeckRun, side: number, { paint, cable }: BridgeMaterials): void {
  const { at, main, sideSpan } = towers(run, 10);
  const H = Math.min(3, Math.max(0.9, 0.5 + main * 0.26));
  for (const u of at) tower(parts, u, side, H, paint);
  for (const s of SIDES) {
    const v = s * side;
    parts.box(paint, [run.length / 2, 0.035, v], run.length, 0.07, 0.05);
    at.forEach((u, i) => {
      for (const dir of [-1, 1]) {
        const outer = (i === 0 && dir < 0) || (i === at.length - 1 && dir > 0);
        const reach = (outer ? sideSpan : main / 2) - 0.06;
        const count = Math.max(3, Math.round(main / 2 / 0.6));
        for (let c = 1; c <= count; c++) {
          const f = c / count;
          parts.bar(cable, [u + dir * reach * f, 0.06, v], [u, H * (0.5 + 0.46 * f), v], 0.014, true);
        }
      }
    });
  }
}

/** What each upgrade adds: heavy railings, then street lamps, then strips of light along the deck. */
function fittings(parts: Parts, run: DeckRun, side: number, { paint, light }: BridgeMaterials): void {
  run.levels.forEach((level, i) => {
    const mid = i + 0.5;
    for (const s of SIDES) {
      if (level >= 1) {
        parts.box(paint, [mid, 0.2, s * side], 1, 0.026, 0.05);
        for (const u of [0, 0.25, 0.5, 0.75]) parts.box(paint, [i + u + 0.125, 0.15, s * side], 0.03, 0.1, 0.03);
      }
      // Lamps on alternate sides.
      if (level >= 2 && (i % 2 === 0) === (s > 0)) {
        const inner = s * (side - 0.17);
        parts.box(paint, [mid, 0.27, s * side], 0.024, 0.5, 0.024);
        parts.bar(paint, [mid, 0.51, s * side], [mid, 0.54, inner], 0.018);
        parts.box(light, [mid, 0.527, inner], 0.045, 0.014, 0.09);
      }
      if (level >= 3) parts.box(light, [mid, 0.045, s * (side + 0.05)], 1, 0.018, 0.012);
    }
  });
}
