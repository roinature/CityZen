import * as THREE from 'three';
import { streetCurvePoint, streetCurveNormal, type StreetCurve } from './StreetFrontage.js';
import { BuildingType, CELL_SIZE, freeformHalfWidth, isCityWall, isRailStation, isRailTrack, isRoad, isStuntPiece, isUtilityConduit, isWaterfront, type Position } from '@cityzen/shared';
import type { RoadMap } from './RoadSurface.js';
import type { Obstacle } from './explore/ObstacleMap.js';
import { projectOnFreeform } from './FreeformNetwork.js';

export interface RoadFit { cx: number; cz: number; yaw: number; scale: number; curve?: StreetCurve }
export interface PlotRect { x: number; z: number; w: number; d: number }

export function canAlignToRoad(type: BuildingType): boolean {
  return !isRoad(type) && !isRailTrack(type) && !isRailStation(type) && !isUtilityConduit(type)
    && !isWaterfront(type) && !isCityWall(type) && !isStuntPiece(type)
    && ![BuildingType.ZONE_AGRICULTURE, BuildingType.PARK, BuildingType.PARKING,
      BuildingType.TRANS_AIRPORT, BuildingType.TRANS_SMALL_AIRPORT, BuildingType.TRANS_HARBOR,
      BuildingType.ENERGY_WIND_TURBINE, BuildingType.ENERGY_SOLAR_FARM].includes(type);
}

/** Turn the actual front toward the road's normal and keep the complete building inside its plot. */
export function roadFacingFit(site: PlotRect, front: Position, roads: RoadMap, bounds = { x0: site.x, z0: site.z, x1: site.x + site.w, z1: site.z + site.d }, conform = false): RoadFit | undefined {
  const cx = site.x + site.w / 2, cz = site.z + site.d / 2;
  let best: { x: number; z: number; nx: number; nz: number; side: number; distance: number; edge: number } | undefined;
  let tiled = Infinity;
  const seen = new Set<string>();
  const nearby = new Set<NonNullable<ReturnType<RoadMap['get']>>>();
  for (let x = Math.floor(site.x - 3); x <= Math.ceil(site.x + site.w + 3); x++) {
    for (let z = Math.floor(site.z - 3); z <= Math.ceil(site.z + site.d + 3); z++) {
      const tile = roads.get(`${x},${z}`); if (tile) nearby.add(tile);
    }
  }
  for (const tile of nearby) {
    const b = tile.building;
    if (!b.freeformSegments) { tiled = Math.min(tiled, Math.hypot(cx - tile.x - .5, cz - tile.z - .5) - .5); continue; }
    if (seen.has(b.id)) continue; seen.add(b.id);
    const q = projectOnFreeform({ x: cx, z: cz }, b.freeformSegments);
    if (!q) continue;
    const edge = q.distance - freeformHalfWidth(b.type);
    if (best && best.edge <= edge) continue;
    best = { x: q.x, z: q.z, nx: q.nx, nz: q.nz, side: (cx - q.x) * q.nx + (cz - q.z) * q.nz >= 0 ? -1 : 1, distance: q.distance, edge };
  }
  if (!best || best.edge > Math.hypot(site.w, site.d) / 2 + .8 || tiled + .05 < best.edge) return undefined;
  const targetX = best.nx * best.side, targetZ = best.nz * best.side;
  let yaw = Math.atan2(front.z, front.x) - Math.atan2(targetZ, targetX);
  yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let extentX = 0, extentZ = 0;
  for (const x of [bounds.x0, bounds.x1]) for (const z of [bounds.z0, bounds.z1]) {
    extentX = Math.max(extentX, Math.abs((x - cx) * c + (z - cz) * s));
    extentZ = Math.max(extentZ, Math.abs(-(x - cx) * s + (z - cz) * c));
  }
  const scale = Math.min(1, Math.max(.01, site.w / 2 - .04) / (extentX || 1), Math.max(.01, site.d / 2 - .04) / (extentZ || 1));
  const fit: RoadFit = { cx, cz, yaw, scale };
  if (conform) {
    const nx = -targetX, nz = -targetZ, tx = nz, tz = -nx;
    const offset = (cx - best.x) * nx + (cz - best.z) * nz;
    const range = Math.max(1.2, Math.hypot(site.w, site.d));
    const points = new Map<string, Position>();
    for (const tile of nearby) for (const s of tile.building.freeformSegments ?? []) {
      const length = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) || 1;
      if (Math.abs((s.b.x - s.a.x) * tx + (s.b.z - s.a.z) * tz) / length < .8) continue;
      for (const p of [s.a, s.b]) points.set(`${p.x},${p.z}`, p);
    }
    let numerator = 0, denominator = 0;
    for (const p of points.values()) {
      const dx = p.x - best.x, dz = p.z - best.z, u = dx * tx + dz * tz, v = dx * nx + dz * nz;
      if (Math.abs(u) > range || Math.abs(v) > range * .65 || Math.abs(u) < .05) continue;
      const weight = Math.exp(-2 * u * u / (range * range));
      numerator += weight * u * u * v; denominator += weight * u ** 4;
    }
    const limit = .45 / Math.max(.5, Math.abs(offset) + Math.hypot(site.w, site.d) / 2);
    const curvature = Math.max(-limit, Math.min(limit, denominator > 1e-8 ? 2 * numerator / denominator : 0));
    if (Math.abs(curvature) > .002) {
      fit.curve = { cx, cz, tx, tz, curvature, offset };
      // Keep the whole curved perimeter in the reserved parcel, including the middle of each bowed edge.
      for (let pass = 0; pass < 12; pass++) {
        let fits = true;
        for (let edge = 0; edge < 4; edge++) for (let i = 0; i <= 8; i++) {
          const corners = [{ x: bounds.x0, z: bounds.z0 }, { x: bounds.x1, z: bounds.z0 }, { x: bounds.x1, z: bounds.z1 }, { x: bounds.x0, z: bounds.z1 }];
          const a = corners[edge], b = corners[(edge + 1) % 4], t = i / 8;
          const p = roadFitPoint({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, fit);
          if (p.x < site.x + .015 || p.x > site.x + site.w - .015 || p.z < site.z + .015 || p.z > site.z + site.d - .015) fits = false;
        }
        if (fits) break; fit.scale *= .95;
      }
    }
  }
  return fit;
}

export function roadFitPoint(p: Position, f: RoadFit): Position {
  const c = Math.cos(f.yaw) * f.scale, s = Math.sin(f.yaw) * f.scale;
  const point = { x: f.cx + (p.x - f.cx) * c + (p.z - f.cz) * s, z: f.cz - (p.x - f.cx) * s + (p.z - f.cz) * c };
  return f.curve ? streetCurvePoint(point, f.curve) : point;
}

export function roadFitDirection(p: Position, f: RoadFit, at?: Position): Position {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  const normal = { x: p.x * c + p.z * s, z: -p.x * s + p.z * c };
  if (!f.curve || !at) return normal;
  const point = { x: f.cx + ((at.x - f.cx) * c + (at.z - f.cz) * s) * f.scale,
    z: f.cz + (-(at.x - f.cx) * s + (at.z - f.cz) * c) * f.scale };
  return streetCurveNormal(point, normal, f.curve);
}

/** Apply a cell-space fit to a world-space instance matrix without changing its height or growth. */
export function roadFitMatrix(matrix: THREE.Matrix4, f: RoadFit): void {
  const m = matrix.elements, c = Math.cos(f.yaw) * f.scale, s = Math.sin(f.yaw) * f.scale;
  for (let col = 0; col < 4; col++) {
    const i = col * 4, x = m[i], z = m[i + 2];
    m[i] = x * c + z * s; m[i + 2] = -x * s + z * c;
  }
  m[12] += f.cx * CELL_SIZE * (1 - c) - f.cz * CELL_SIZE * s;
  m[14] += f.cz * CELL_SIZE * (1 - c) + f.cx * CELL_SIZE * s;
}

export function roadFitObstacle(o: Obstacle, fit: RoadFit): Obstacle {
  const base = [{ x: o.x0, z: o.z0 }, { x: o.x1, z: o.z0 }, { x: o.x1, z: o.z1 }, { x: o.x0, z: o.z1 }];
  const corners = fit.curve ? base.flatMap((a, edge) => Array.from({ length: 9 }, (_, i) => {
    const b = base[(edge + 1) % 4], t = i / 9;
    return roadFitPoint({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, fit);
  })) : base.map(p => roadFitPoint(p, fit));
  const centre = roadFitPoint({ x: (o.x0 + o.x1) / 2, z: (o.z0 + o.z1) / 2 }, { ...fit, curve: undefined });
  const entrance = o.entrance;
  const normal = entrance && roadFitDirection({ x: entrance.fx, z: entrance.fz }, fit, entrance);
  return { ...o,
    x0: Math.min(...corners.map(p => p.x)), x1: Math.max(...corners.map(p => p.x)),
    z0: Math.min(...corners.map(p => p.z)), z1: Math.max(...corners.map(p => p.z)),
    ...(fit.curve ? { polygon: corners, streetCurve: fit.curve } : {}),
    oriented: { cx: centre.x, cz: centre.z, hx: (o.x1 - o.x0) / 2 * fit.scale, hz: (o.z1 - o.z0) / 2 * fit.scale, yaw: fit.yaw },
    ...(entrance ? { entrance: { ...entrance, ...roadFitPoint(entrance, fit), fx: normal!.x, fz: normal!.z } } : {}),
  };
}

/** Align a standalone model and its public door using its measured bounds. */
export function alignModelToRoad(model: THREE.Group, site: PlotRect, roads: RoadMap, front: Position, canonicalPlot = false): RoadFit | undefined {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  if (box.isEmpty()) return undefined;
  const fit = roadFacingFit(site, front, roads, canonicalPlot ? undefined : { x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE, x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE });
  if (!fit) return undefined;
  const at = roadFitPoint({ x: model.position.x / CELL_SIZE, z: model.position.z / CELL_SIZE }, fit);
  model.position.x = at.x * CELL_SIZE; model.position.z = at.z * CELL_SIZE;
  model.rotation.y += fit.yaw; model.scale.x *= fit.scale; model.scale.z *= fit.scale;
  if (model.userData.entrance) {
    const e = model.userData.entrance, normal = roadFitDirection({ x: e.fx, z: e.fz }, fit);
    model.userData.entrance = { ...e, ...roadFitPoint(e, fit), fx: normal.x, fz: normal.z };
  }
  model.updateMatrixWorld(true);
  return fit;
}
