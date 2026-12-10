import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { TRAIN_KIND_LABELS, type TrainManager, type TrainRideInfo } from '../TrainManager.js';
import type { ExploreWorld } from './ExploreWorld.js';
import { METRES_PER_CELL, angleDelta, type CameraShot, type ExploreInput, type Handoff, type Traveller } from './types.js';
import { groundAt } from '../ground.js';

/** How far from a clicked spot, in cells, a train or station may be picked. */
const PICK_RADIUS = 6;
const LOOSE_PICK_RADIUS = 14;
/** How far Space reaches when hopping across to another train. */
const HOP_RADIUS = 3;
/** Radians turned per pixel dragged. */
const LOOK_RATE = 0.005;
/** Eye height in a cab or carriage, and the top of a car. */
const EYE_Y = 0.24;
const CAR_TOP = 0.3;
/**
 * The cab eye sits just past the tip of the longest nose (the express, ~0.42 cells from
 * the car's middle) and the window eye just outside the bodyside (~0.114 cells), so the
 * near plane never lands inside the train's own boxes.
 */
const CAB_AHEAD = 0.45;
const WINDOW_SIDE = 0.135;
const WINDOW_Y = 0.2;

/**
 * A passenger on the railway: rides a commuter, express or freight train from station
 * to station, watching from the driver's cab, a window seat, or outside.
 */
export class TrainTraveller implements Traveller {
  readonly kind = 'train';
  readonly views = ['Cab', 'Window', 'Chase', 'High'] as const;
  readonly object = new THREE.Group();
  handoff: Handoff | null = null;
  x = 0;
  z = 0;
  yaw = 0;
  v = 0;
  private trains: TrainManager | null = null;
  private trainId: number | null = null;
  private info: TrainRideInfo | null = null;
  private camYaw = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  /** Space was held last frame, so one press makes one hop. */
  private hopped = true;

  /** Boards the train nearest the spot, or calls one at the nearest station. */
  place(world: ExploreWorld, tx: number, tz: number, strict: boolean): boolean {
    const radius = strict ? PICK_RADIUS : LOOSE_PICK_RADIUS;
    let id = world.trains.nearestTrain(tx, tz, radius);
    if (id === null) {
      const station = world.trains.nearestStation(tx, tz, radius);
      if (station) id = world.trains.dispatchFrom(station.buildingId, world.state);
    }
    if (id === null) return false;
    this.board(world, id);
    return true;
  }

  private board(world: ExploreWorld, id: number): void {
    this.trains = world.trains;
    this.trains.setRiding(id);
    this.trainId = id;
    this.follow();
    this.camYaw = this.yaw;
  }

  private follow(): void {
    if (this.trainId === null || !this.trains) return;
    const info = this.trains.getRide(this.trainId);
    this.info = info;
    if (!info) return;
    this.x = info.x;
    this.z = info.z;
    this.yaw = info.yaw;
    this.v = info.v;
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    this.follow();
    if (!this.info || this.info.gone) return this.getOff();
    if (input.use) return this.getOff();
    if (input.action && !this.hopped) {
      const next = world.trains.nearestTrain(this.x, this.z, HOP_RADIUS, this.trainId);
      if (next !== null) this.board(world, next);
    }
    this.hopped = input.action;

    this.camYaw += angleDelta(this.camYaw, this.yaw) * (1 - Math.exp(-dt * 3));
    this.lookYaw -= input.lookX * LOOK_RATE;
    this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - input.lookY * LOOK_RATE, -0.6, 0.5);
  }

  /** Steps down onto the platform (or the nearest place to stand). */
  private getOff(): void {
    this.handoff = { kind: 'walk', x: this.x, z: this.z, yaw: this.yaw };
  }

  prompt(): string | null {
    const r = this.info;
    if (!r) return null;
    const label = TRAIN_KIND_LABELS[r.kind];
    if (r.atStation) {
      const wait = Math.ceil(r.dwell);
      return `${label} at ${r.atStation}${wait > 0 ? ` · departs in ${wait}s` : ''} · E get off · V camera`;
    }
    if (r.phase === 'boarding') return `${label} · waiting for the line to clear · E get off · V camera`;
    const metres = Math.round((r.nextStopDistance * METRES_PER_CELL) / 10) * 10;
    const next = r.nextStop && r.nextStop !== r.finalDestination
      ? `Next stop ${r.nextStop} (${metres} m) · then ${r.finalDestination}`
      : `${r.finalDestination === 'Inter-City Line' ? 'Leaving the city' : `Next stop ${r.finalDestination}`} (${metres} m)`;
    return `${label} · ${next} · E get off · Space hop trains · V camera`;
  }

  setView(): void {
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  gauge(): [string, string] {
    return [String(Math.round(Math.abs(this.v) * METRES_PER_CELL * 3.6)), 'km/h'];
  }

  shot(view: number, out: CameraShot): void {
    const lead = this.carPose(0);
    if (view === 0 || view === 1) {
      // Cab: at the driver's window looking down the line. Window: a seat in the second car, facing the side.
      const pose = view === 0 ? lead : this.carPose(1);
      const hx = Math.cos(pose.yaw), hz = -Math.sin(pose.yaw);
      const seatYaw = pose.yaw + (view === 1 ? Math.PI / 2 : 0) + this.lookYaw;
      const sx = Math.cos(seatYaw), sz = -Math.sin(seatYaw);
      const ahead = view === 0 ? CAB_AHEAD : 0;
      const side = view === 1 ? WINDOW_SIDE : 0;
      const eye = view === 0 ? EYE_Y : WINDOW_Y;
      // Left-hand side of the train: platforms are on the right, so this window looks out
      // across the other track at the open view instead of into a platform canopy.
      const rx = -Math.sin(pose.yaw), rz = -Math.cos(pose.yaw);
      const ground = groundAt(pose.x, pose.z);
      out.position.set(
        (pose.x + hx * ahead + rx * side) * CELL_SIZE,
        ground + eye * CELL_SIZE,
        (pose.z + hz * ahead + rz * side) * CELL_SIZE,
      );
      out.look.set(
        out.position.x + sx * 3,
        ground + eye * CELL_SIZE - 0.08 + this.lookPitch * 3,
        out.position.z + sz * 3,
      );
      out.rigid = true;
      return;
    }
    const cx = lead.x * CELL_SIZE, cz = lead.z * CELL_SIZE;
    const yaw = this.camYaw + this.lookYaw;
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const length = Math.max(1.5, (this.info?.carCount ?? 4) * 0.72);
    const [back, up] = view === 2 ? [0.9 + length * 0.55, 0.45 + CAR_TOP] : [3.4, 3.4];
    const lift = Math.max(0.05, up - this.lookPitch * back);
    const ground = groundAt(lead.x, lead.z);
    out.position.set(cx - fx * back, ground + lift, cz - fz * back);
    out.look.set(cx + fx * 1.2, ground + CAR_TOP * 0.6, cz + fz * 1.2);
    out.rigid = false;
  }

  private carPose(index: number): { x: number; z: number; yaw: number } {
    const pose = this.trainId !== null ? this.trains?.carPose(this.trainId, index) : null;
    return pose ?? { x: this.x, z: this.z, yaw: this.yaw };
  }

  dispose(): void {
    this.trains?.setRiding(null);
    this.trains = null;
    this.trainId = null;
  }
}
