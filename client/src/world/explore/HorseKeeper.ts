import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { HorseFigure, standing, type MountKind } from './HorseFigure.js';
import { breedOf } from './Mounts.js';
import type { SaddleStyle } from './PlayerWallet.js';

/** A horse, or a camel, standing where someone on foot can get on it. `yaw` is a vehicle's heading: it points along (cos yaw, -sin yaw). */
export interface StreetHorse { readonly id: string; readonly x: number; readonly z: number; readonly yaw: number; readonly coat: number; readonly kind?: MountKind }

/** The horses out in the town's pastures. */
export interface Pastures {
  nearestHorse(x: number, z: number, radius: number): StreetHorse | null;
  /** Leads a horse out of its pasture; null if it is gone. */
  takeHorse(id: string): StreetHorse | null;
  /** Puts it back among the others. */
  returnHorse(id: string): void;
  /** Whether the straight way between two points crosses a pasture fence. */
  crossesFence(ax: number, az: number, bx: number, bz: number): boolean;
}

/** A saddled horse, with the pasture place it came from (null for one that came with its rider). */
export interface SaddledHorse { figure: HorseFigure; home: string | null }

/** The id of the one the player last got off. */
export const LOOSE = 'loose';
/** Half a horse's length and width, in cells. */
export const HORSE_HALF_LENGTH = 0.115;
export const HORSE_HALF_WIDTH = 0.028;
/** Left this far behind, in cells, it makes its own way home. */
const STRAYS = 12;
/** Seconds it stands before it starts on the grass. */
const SETTLES = 5;

/** Keeps the horse the player got off standing where they left it, and knows which can be ridden. */
export class HorseKeeper {
  readonly group = new THREE.Group();
  pastures: Pastures | null = null;
  private loose: (SaddledHorse & { x: number; z: number; yaw: number; since: number; grass: boolean }) | null = null;
  private readonly pose = standing();

  /** The nearest horse to get on, measured to its side rather than its middle. */
  nearest(x: number, z: number, radius: number): StreetHorse | null {
    const loose = this.loose;
    if (loose && offBody(loose, x, z) < radius) return { id: LOOSE, x: loose.x, z: loose.z, yaw: loose.yaw, coat: loose.figure.coat, kind: loose.figure.breed.kind };
    const near = this.pastures?.nearestHorse(x, z, radius + HORSE_HALF_LENGTH) ?? null;
    return near && offBody(near, x, z) < radius ? near : null;
  }

  /** Takes a horse to be ridden; null if it is gone. */
  take(horse: StreetHorse): (SaddledHorse & { x: number; z: number; yaw: number }) | null {
    if (horse.id === LOOSE) {
      const loose = this.loose;
      this.loose = null;
      loose?.figure.group.removeFromParent();
      return loose;
    }
    const taken = this.pastures?.takeHorse(horse.id);
    return taken ? { figure: new HorseFigure(taken.coat, undefined, breedOf(taken.kind)), home: taken.id, x: taken.x, z: taken.z, yaw: taken.yaw } : null;
  }

  /** Leaves a horse standing on ground `y` high (world units), on `grass` or not; the last one left goes home. */
  leave(horse: SaddledHorse, x: number, z: number, yaw: number, y: number, grass: boolean): void {
    this.sendHome();
    this.loose = { figure: horse.figure, home: horse.home, x, z, yaw, since: 0, grass };
    const { group } = horse.figure;
    group.position.set(x * CELL_SIZE, y, z * CELL_SIZE);
    group.rotation.set(0, yaw, 0);
    horse.figure.hold(null, null);
    this.group.add(group);
  }

  /** Finished with: back to its pasture, if it has one. */
  giveBack(horse: SaddledHorse): void {
    horse.figure.dispose();
    if (horse.home) this.pastures?.returnHorse(horse.home);
  }

  /** A newly bought saddle goes on the waiting horse too. */
  setSaddle(style: SaddleStyle): void {
    this.loose?.figure.setSaddle(style);
  }

  sendHome(): void {
    if (this.loose) this.giveBack(this.loose);
    this.loose = null;
  }

  update(dt: number, x: number, z: number): void {
    const horse = this.loose;
    if (!horse) return;
    if (Math.hypot(horse.x - x, horse.z - z) > STRAYS) return this.sendHome();
    horse.since += dt;
    const { pose } = this;
    pose.time = horse.since;
    // Head down for a while, then up to look about.
    // A camel stays on its knees until its rider is back.
    pose.couch = horse.figure.breed.kneel ? 1 : 0;
    const down = !pose.couch && horse.grass && horse.since > SETTLES && Math.sin((horse.since - SETTLES) * 0.35) > -0.5;
    pose.graze += ((down ? 1 : 0) - pose.graze) * (1 - Math.exp(-dt * 1.6));
    horse.figure.pose(pose);
  }

  /** Where someone at (x, z) stands once they are out of the waiting horse's body; null when clear of it. */
  clearOf(x: number, z: number, radius: number): { x: number; z: number } | null {
    const horse = this.loose;
    if (!horse) return null;
    const { along, across, fx, fz } = locate(horse, x, z);
    const wide = HORSE_HALF_WIDTH + radius, long = HORSE_HALF_LENGTH + radius;
    if (Math.abs(across) >= wide || Math.abs(along) >= long) return null;
    // Out by the nearer way: past its side, or past its nose or tail.
    const a = wide - Math.abs(across) < long - Math.abs(along) ? along : long * (Math.sign(along) || 1);
    const c = a === along ? wide * (Math.sign(across) || 1) : across;
    return { x: horse.x + fx * a - fz * c, z: horse.z + fz * a + fx * c };
  }
}

function locate(horse: { x: number; z: number; yaw: number }, x: number, z: number) {
  const fx = Math.cos(horse.yaw), fz = -Math.sin(horse.yaw), dx = x - horse.x, dz = z - horse.z;
  return { fx, fz, along: dx * fx + dz * fz, across: -dx * fz + dz * fx };
}

function offBody(horse: { x: number; z: number; yaw: number }, x: number, z: number): number {
  const { along, across } = locate(horse, x, z);
  return Math.hypot(Math.max(0, Math.abs(along) - HORSE_HALF_LENGTH), Math.max(0, Math.abs(across) - HORSE_HALF_WIDTH));
}
