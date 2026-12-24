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

/** Fraction of canvas width on each side that triggers smooth continuous edge-turning. */
const EDGE_ZONE = 0.06;
/** Maximum continuous edge-turn speed (equivalent drag pixels per second). */
const EDGE_TURN_PX_PER_SEC = 320;
/** Vertical sensitivity multiplier for hover-look so sideways touchpad swipes stay level. */
const HOVER_PITCH_SCALE = 0.45;
/** Ignore single-event cursor teleports larger than this many pixels (e.g. re-entering window). */
const MAX_HOVER_JUMP = 250;

/**
 * Touchpad-friendly hover-to-look: moving the cursor across the view without
 * holding a button rotates the camera as if dragging, and resting near the
 * left/right edges gently continues turning for seamless 360° rotation.
 */
export class HoverLook {
  private last: { x: number; y: number } | null = null;

  reset(): void {
    this.last = null;
  }

  /** Syncs the last cursor position without producing camera movement (e.g. during an active drag). */
  sync(x: number, y: number): void {
    this.last = { x, y };
  }

  /** Feeds a hover pointer position and returns equivalent (dx, dy) look deltas. */
  move(x: number, y: number): { x: number; y: number } {
    if (!this.last) {
      this.last = { x, y };
      return { x: 0, y: 0 };
    }
    const dx = x - this.last.x;
    const dy = y - this.last.y;
    this.last.x = x;
    this.last.y = y;
    if (Math.hypot(dx, dy) > MAX_HOVER_JUMP) return { x: 0, y: 0 };
    return { x: dx, y: dy * HOVER_PITCH_SCALE };
  }

  /** Continuous horizontal look delta (pixels) when hovering in the outer left/right edge zone. */
  edgeDelta(dt: number, rectLeft: number, rectWidth: number): number {
    if (!this.last || rectWidth <= 0 || dt <= 0) return 0;
    const u = (this.last.x - rectLeft) / rectWidth;
    if (u < 0 || u > 1) return 0;
    if (u < EDGE_ZONE) {
      const t = 1 - u / EDGE_ZONE;
      return -EDGE_TURN_PX_PER_SEC * t * t * dt;
    }
    if (u > 1 - EDGE_ZONE) {
      const t = (u - (1 - EDGE_ZONE)) / EDGE_ZONE;
      return EDGE_TURN_PX_PER_SEC * t * t * dt;
    }
    return 0;
  }
}
