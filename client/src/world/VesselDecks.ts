import { CELL_SIZE } from '@cityzen/shared';
import type { Group } from 'three';
import type { Obstacle } from './explore/ObstacleMap.js';

export interface DockedVesselAccess {
  group: Group;
  boxes: readonly Obstacle[];
  pierY: number;
  dispose(): void;
}

export function vesselPoint(x: number, z: number, yaw: number, along: number, across: number): [number, number] {
  const fx = Math.round(Math.cos(yaw)), fz = Math.round(-Math.sin(yaw));
  return [x + fx * along - fz * across, z + fz * along + fx * across];
}

export function vesselCollision(x: number, z: number, yaw: number, waterY: number) {
  const base = waterY / CELL_SIZE;
  const fx = Math.round(Math.cos(yaw)), fz = Math.round(-Math.sin(yaw));
  const boxes: Obstacle[] = [];
  const add = (x0: number, x1: number, z0: number, z1: number, top: number, walkable: boolean,
    bottom?: number, slope?: Obstacle['slope']) => {
    const a = vesselPoint(x, z, yaw, x0, z0);
    const b = vesselPoint(x, z, yaw, x1, z1);
    boxes.push({
      x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]),
      z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]),
      base, top, walkable, bottom: bottom === undefined ? undefined : base + bottom,
      slope: slope && {
        low: slope.low,
        dirX: fx * slope.dirX - fz * slope.dirZ,
        dirZ: fz * slope.dirX + fx * slope.dirZ,
      },
    });
  };
  return { base, boxes, add };
}
