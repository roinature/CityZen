import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { Ocean } from '../Ocean.js';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { BoatSpray } from './BoatSpray.js';
import { PlayerFigure } from './PlayerFigure.js';
import type { ExploreWorld } from './ExploreWorld.js';
import { METRES_PER_CELL, angleDelta, approach, type CameraShot, type ExploreInput, type ExplorePose, type Handoff, type Traveller } from './types.js';

const WATER_Y = 0.012;
const H = EXPLORE_HUMAN_HEIGHT;
/** Swimming, sprinting and backing speeds (cells/s), and how quickly they are reached. */
const SWIM = 0.08;
const SPRINT = 0.14;
const BACK = 0.035;
const ACCEL = 0.25;
/** Turning rate (rad/s), a little quicker treading water than swimming. */
const TURN = 1.8;
/** Keeps this far from anything solid, in cells: the walker's own radius. */
const RADIUS = 0.05 * H / 0.21;
/** Arm strokes per second treading, and swimming flat out. */
const TREAD_RATE = 0.55;
const STROKE_RATE = 0.9;
/** How far the body tips forward from upright: a little treading water, nearly flat swimming. */
const TREAD_TILT = 0.25;
const SWIM_TILT = 1.3;
/** Height of the chest above the feet, where the body pivots as it tips. */
const CHEST = 0.72 * H;
/** How far the chest sits under the surface treading and swimming. */
const TREAD_DEPTH = 0.12 * H;
const SWIM_DEPTH = 0.04 * H;
/** Depth offset when the prone Mixamo swim clip drives the pose (negative lifts the pelvis up to the waterline). */
const CLIP_SWIM_DEPTH = -0.18 * H;
/** How far to look for water to start in, in cells. */
const MAX_PICK_DISTANCE = 4;
/** Our body's id in the wake field: the player's hull, as a boat's would be. */
const PLAYER_HULL = 0;

/** Anything still going on that the swimmer left behind, such as a car going down. */
export interface Wreck {
  readonly object: THREE.Object3D;
  /** Moves it on; true once it is done and can go. */
  update(dt: number): boolean;
  dispose(): void;
}

/** In the water: swim to a bank and climb out onto it. */
export class SwimTraveller implements Traveller {
  readonly kind = 'swim';
  readonly views = ['Chase', 'High'] as const;
  readonly object = new THREE.Group();
  readonly environment = new THREE.Group();
  handoff: Handoff | null = null;
  x = 0;
  z = 0;
  yaw = 0;
  v = 0;
  private tilt = new THREE.Group();
  private character = new PlayerFigure(true);
  private ownsCharacter = true;
  private ocean: Ocean | null;
  private spray = new BoatSpray();
  private splashDebt = 0;
  /** Arm cycle in radians, and how much of the pose is the crawl's. */
  private stroke = 0;
  private moving = 0;
  private time = 0;
  private camYaw = 0;
  private distance = 0;
  private wreck: Wreck | null = null;
  /** A splash owed to the sound from jumping in, heard on the next update. */
  private plunge = 0;

  constructor(ocean: Ocean | null = null) {
    this.ocean = ocean;
    this.object.name = 'swimmer';
    this.object.add(this.tilt);
    this.tilt.add(this.character.group);
    this.character.group.position.y = -CHEST;
    this.environment.add(this.spray.points);
  }

  /** Takes over the character that climbed out of a car, so it is the same person. */
  acceptCharacter(character: PlayerFigure): void {
    if (this.ownsCharacter) this.character.dispose();
    this.character = character;
    this.ownsCharacter = true;
    character.reset();
    character.group.position.y = -CHEST;
    this.tilt.add(character.group);
  }

  /** Hands the character on (to the walker climbing out), leaving none here. */
  takeCharacter(): PlayerFigure | null {
    if (!this.ownsCharacter) return null;
    this.ownsCharacter = false;
    this.character.group.removeFromParent();
    return this.character;
  }

  /** Keeps something left behind (the car going down) moving until it is done. */
  adoptWreck(wreck: Wreck): void {
    this.wreck?.dispose();
    this.wreck = wreck;
  }

  place(world: ExploreWorld, tx: number, tz: number, strict: boolean, resume?: ExplorePose): boolean {
    let best: [number, number] | null = this.swimmable(world, tx, tz) ? [tx, tz] : null;
    // Otherwise the nearest open water a little way off.
    const limit = strict ? MAX_PICK_DISTANCE : world.size;
    let bestDist = best ? 0 : Infinity;
    for (let r = 1; !best && r <= limit; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = Math.floor(tx) + dx + 0.5, z = Math.floor(tz) + dz + 0.5;
          const dist = Math.hypot(x - tx, z - tz);
          if (dist >= bestDist || !this.swimmable(world, x, z)) continue;
          best = [x, z];
          bestDist = dist;
        }
      }
    }
    if (!best) return false;
    [this.x, this.z] = best;
    this.yaw = this.camYaw = resume?.yaw ?? this.yaw;
    this.v = 0;
    this.pose(0);
    return true;
  }

  /** Jumped or stepped in off a bank: a splash where the body went in. */
  splashIn(): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    this.spray.burst(cx, this.waterAt(cx, cz), cz, Math.cos(this.yaw), -Math.sin(this.yaw), 0.35);
    this.plunge = 0.6;
  }

  face(yaw: number): void {
    this.yaw = this.camYaw = yaw;
  }

  /** Open water a swimmer fits in here: not land, and clear of quays, hulls and piers. */
  private swimmable(world: ExploreWorld, x: number, z: number): boolean {
    for (const [ox, oz] of [[0, 0], [RADIUS, 0], [-RADIUS, 0], [0, RADIUS], [0, -RADIUS]]) {
      if (!world.isWater(x + ox, z + oz)) return false;
    }
    const y = this.waterAt(x * CELL_SIZE, z * CELL_SIZE);
    return !world.obstacles?.hits(x, z, RADIUS, y - 0.05 * H, y + 0.3 * H);
  }

  /** A bank someone can climb out onto at (x, z): level ground, a lot or a street with nothing in the way. */
  private standable(world: ExploreWorld, x: number, z: number): boolean {
    const s = world.surfaceAt(x, z);
    if (s !== 'ground' && s !== 'lot' && s !== 'road') return false;
    const y = world.groundY(x, z);
    return !world.obstacles?.hits(x, z, RADIUS, y + 0.06, y + H);
  }

  update(dt: number, input: ExploreInput, world: ExploreWorld): void {
    dt = Math.max(0, Math.min(dt, 0.25));
    this.time += dt;
    if (this.wreck?.update(dt)) {
      this.wreck.dispose();
      this.wreck = null;
    }
    const steer = Number(input.left) - Number(input.right);
    this.yaw += steer * TURN * (1 - 0.3 * this.moving) * dt;
    const top = input.forward ? (input.shift ? SPRINT : SWIM) : input.back ? -BACK : 0;
    this.v = approach(this.v, top, ACCEL * dt);

    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const dx = fx * this.v * dt, dz = fz * this.v * dt;
    // Reaching a bank: climb out onto it and go on foot.
    if (this.v > 0) {
      const reach = RADIUS * 2;
      const bx = this.x + fx * (this.v * dt + reach), bz = this.z + fz * (this.v * dt + reach);
      if (!world.isWater(bx, bz) && this.standable(world, bx + fx * RADIUS, bz + fz * RADIUS)) {
        this.handoff = { kind: 'walk', x: bx + fx * RADIUS, z: bz + fz * RADIUS, yaw: this.yaw, exact: true };
      }
    }
    const before = [this.x, this.z];
    if (this.swimmable(world, this.x + dx, this.z + dz)) {
      this.x += dx;
      this.z += dz;
    } else if (this.swimmable(world, this.x + dx, this.z)) {
      this.x += dx;
    } else if (this.swimmable(world, this.x, this.z + dz)) {
      this.z += dz;
    } else {
      this.v = 0;
    }
    this.distance += Math.hypot(this.x - before[0], this.z - before[1]);

    // The arms keep going while treading; they speed up into a crawl on the move.
    const pace = Math.min(1, Math.abs(this.v) / SWIM);
    this.moving = THREE.MathUtils.damp(this.moving, Math.abs(top) > 0 || Math.abs(this.v) > 0.01 ? 1 : 0, 3, dt);
    const sprint = Math.max(0, (Math.abs(this.v) - SWIM) / (SPRINT - SWIM));
    const was = this.stroke;
    this.stroke += Math.PI * 2 * dt * (TREAD_RATE + (STROKE_RATE * (1 + 0.5 * sprint) - TREAD_RATE) * pace) * Math.sign(this.v || 1);
    // A hand goes in every half cycle: a slap when swimming, a soft slosh treading.
    if (Math.floor(this.stroke / Math.PI) !== Math.floor(was / Math.PI)) {
      world.onSplash?.(0.06 + this.moving * (0.12 + 0.12 * pace + 0.15 * sprint) * (0.85 + Math.random() * 0.3));
    }
    if (this.plunge) {
      world.onSplash?.(this.plunge);
      this.plunge = 0;
    }
    this.camYaw += angleDelta(this.camYaw, this.yaw) * (1 - Math.exp(-dt * 3));
    this.splash(dt);
    this.pose(dt);
    world.traffic.setPlayer(null);
  }

  private waterAt(x: number, z: number): number {
    const ocean = this.ocean?.isVisible() ? this.ocean : null;
    return ocean ? ocean.heightAt(x, z) : WATER_Y;
  }

  private pose(dt: number): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    const ocean = this.ocean?.isVisible() ? this.ocean : null;
    const surface = ocean ? ocean.heightAt(cx, cz) : WATER_Y + Math.sin(this.time * 1.9) * 0.003;
    // Each stroke lifts the head and shoulders a touch; treading bobs gently.
    const heave = Math.sin(this.stroke * 2) * 0.012 * H * this.moving + Math.sin(this.stroke) * 0.015 * H * (1 - this.moving);
    const hasClip = this.character.hasSwimClip;
    const swimDepth = hasClip ? CLIP_SWIM_DEPTH : SWIM_DEPTH;
    const depth = TREAD_DEPTH + (swimDepth - TREAD_DEPTH) * this.moving;
    this.object.position.set(cx, surface - depth + heave, cz);
    this.object.rotation.y = this.yaw;
    if (hasClip) {
      // The retargeted swim clip is already prone with natural body motion; avoid double-pitching or double-rolling.
      this.tilt.rotation.z = 0;
      this.tilt.rotation.x = 0;
    } else {
      this.tilt.rotation.z = -(TREAD_TILT + (SWIM_TILT - TREAD_TILT) * this.moving);
      // Swimming rolls the body from side to side with the stroke.
      this.tilt.rotation.x = Math.sin(this.stroke) * 0.35 * this.moving;
    }
    this.character.swim(this.stroke, this.moving);
    if (dt) ocean?.stir({ id: PLAYER_HULL, x: cx, z: cz, yaw: this.yaw, halfLength: 0.06, halfBeam: 0.025, v: this.v });
  }

  /** White water: a splash where each hand goes in, a kick behind, rings when treading. */
  private splash(dt: number): void {
    const pace = Math.min(1.5, Math.abs(this.v) / SWIM);
    this.splashDebt += (4 + 60 * pace * this.moving) * dt;
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const rx = -fz, rz = fx;
    while (this.splashDebt >= 1) {
      this.splashDebt -= 1;
      const front = Math.random() < 0.6;
      // Hands go in ahead of the head, on the side whose arm is coming over; the feet churn behind.
      const side = Math.sin(this.stroke) > 0 ? 1 : -1;
      const along = front ? 0.45 * H : -0.75 * H * this.moving;
      const across = front ? side * 0.12 * H : (Math.random() - 0.5) * 0.1 * H;
      const x = (this.x * CELL_SIZE) + fx * along + rx * across, z = (this.z * CELL_SIZE) + fz * along + rz * across;
      const up = 0.08 + Math.random() * 0.12 * (0.5 + pace);
      this.spray.emit(x, this.waterAt(x, z), z,
        (Math.random() - 0.5) * 0.08 + fx * this.v * 0.3, up, (Math.random() - 0.5) * 0.08 + fz * this.v * 0.3,
        0.005 + Math.random() * 0.006, 0.25 + Math.random() * 0.25);
    }
    this.spray.update(dt, (x, z) => this.waterAt(x, z));
  }

  prompt(): string | null {
    return 'Swimming · reach a bank to climb out';
  }

  gauge(): [string, string] {
    return [(Math.abs(this.v) * METRES_PER_CELL * 3.6).toFixed(1), 'km/h'];
  }

  shot(view: number, out: CameraShot): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    const fx = Math.cos(this.camYaw), fz = -Math.sin(this.camYaw);
    // The explore camera's orbit turns and zooms this round the swimmer.
    const [back, up, ahead] = view === 0 ? [0.55, 0.22, 0.5] : [2.2, 2.2, 0.3];
    const surface = this.waterAt(cx, cz);
    out.position.set(cx - fx * back, surface + up, cz - fz * back);
    out.look.set(cx + fx * ahead, surface + 0.03, cz + fz * ahead);
    out.rigid = false;
  }

  dispose(): void {
    this.wreck?.dispose();
    this.wreck = null;
    this.spray.dispose();
    this.environment.removeFromParent();
    if (this.ownsCharacter) this.character.dispose();
  }
}
