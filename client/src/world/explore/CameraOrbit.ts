import * as THREE from 'three';
import type { CameraShot } from './types.js';

/** Radians turned per pixel dragged. */
const LOOK_RATE = 0.005;
/** Nearest and farthest zoom, as a share of a view's own distance. */
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 5;
/** Seconds after a drag before the camera of a moving vehicle swings back behind it. */
const RETURN_DELAY = 1.5;
const RETURN_RATE = 2.5;
/** Slower than this, in cells per second, the camera stays where it was dragged. */
const MOVING = 0.1;
/** Lowest and highest the camera goes round what it follows, in radians above level. */
const LOWEST = -0.5;
const HIGHEST = 1.45;

export const clampZoom = (zoom: number) => THREE.MathUtils.clamp(zoom, ZOOM_MIN, ZOOM_MAX);

/** The player's own say over a camera that trails a vehicle: dragged round it, and zoomed. */
export class CameraOrbit {
  zoom = 1;
  private yaw = 0;
  private pitch = 0;
  private sinceDrag = Infinity;

  reset(): void {
    this.yaw = this.pitch = 0;
    this.sinceDrag = Infinity;
  }

  /** `held` while the pointer is down, so a still hand keeps the view. */
  update(dt: number, dragX: number, dragY: number, held: boolean, speed: number): void {
    this.yaw = Math.atan2(Math.sin(this.yaw - dragX * LOOK_RATE), Math.cos(this.yaw - dragX * LOOK_RATE));
    this.pitch += dragY * LOOK_RATE;
    if (held || dragX || dragY) {
      this.sinceDrag = 0;
      return;
    }
    this.sinceDrag += dt;
    if (this.sinceDrag < RETURN_DELAY || Math.abs(speed) < MOVING) return;
    const keep = Math.exp(-dt * RETURN_RATE);
    this.yaw *= keep;
    this.pitch *= keep;
  }

  /** Turns and zooms a shot round the point (x, z), at the height it looks at. */
  apply(shot: CameraShot, x: number, z: number): void {
    const { position, look } = shot;
    const dx = position.x - x, dy = position.y - look.y, dz = position.z - z;
    const flat = Math.hypot(dx, dz);
    const radius = Math.hypot(flat, dy) * this.zoom;
    const level = Math.atan2(dy, flat);
    const elevation = THREE.MathUtils.clamp(level + this.pitch, LOWEST, HIGHEST);
    this.pitch = elevation - level;
    const yaw = Math.atan2(-dz, dx) + this.yaw;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const lx = look.x - x, lz = look.z - z;
    position.set(
      x + Math.cos(yaw) * Math.cos(elevation) * radius,
      look.y + Math.sin(elevation) * radius,
      z - Math.sin(yaw) * Math.cos(elevation) * radius,
    );
    look.x = x + lx * c + lz * s;
    look.z = z + lz * c - lx * s;
  }
}
