import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { Ocean } from '../Ocean.js';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { BoatSpray } from './BoatSpray.js';
import { PlayerFigure } from './PlayerFigure.js';
import type { ExploreWorld } from './ExploreWorld.js';
import type { VesselHull } from '../BoatManager.js';
import { METRES_PER_CELL, angleDelta, approach, type CameraShot, type ExploreInput, type ExplorePose, type Handoff, type Traveller } from './types.js';
import { SEABED_CLEARANCE, UnderwaterBubbles, UnderwaterSeabed, WATER_Y, seabedAt } from './UnderwaterEnvironment.js';
import { SeaFlora } from './SeaFlora.js';
import { SWIM_STYLES, blendStrokes, type StrokeWeights, type SwimStyle } from './SwimStrokes.js';

const H = EXPLORE_HUMAN_HEIGHT;
/** Swimming, sprinting and backing speeds (cells/s), and how quickly they are reached. */
const SWIM = 0.08;
const SPRINT = 0.14;
const BACK = 0.035;
const ACCEL = 0.25;
/** Vertical diving and surfacing speeds (world units/s), boosted slightly when sprinting. */
const DIVE_SPEED = 0.24;
const DIVE_SPRINT = 0.36;
const ASCEND_SPEED = 0.28;
const ASCEND_SPRINT = 0.40;
const VERTICAL_ACCEL = 1.4;
/** Peak body pitch while diving nose-down or ascending nose-up (radians). */
const MAX_DIVE_PITCH = 0.62;
/** Carrying on down after a head-first dive: how quickly the water stops it, sinking (units/s²) and gliding (cells/s²). */
const PLUNGE_DRAG = 0.9;
const PLUNGE_GLIDE_DRAG = 0.6;
/** Share of the kick rate kept up gliding down, stretched out. */
const PLUNGE_STROKE = 0.1;
/** Turning rate (rad/s), a little quicker treading water than swimming. */
const TURN = 1.8;
/** Keeps this far from anything solid, in cells: the walker's own radius. */
const RADIUS = 0.05 * H / 0.21;
/** Arm cycles per second at an ordinary pace; sprinting takes them half as fast again. */
const STROKE_RATES: Record<SwimStyle, number> = {
  tread: 0.55, breast: 0.8, crawl: 0.85, butterfly: 0.8, back: 0.7, dolphin: 1.1, fins: 0.8,
};
/** What X goes through: by pace (breaststroke, and crawl in a sprint), or always the one stroke. */
const STROKE_CHOICES = [
  [null, 'Breaststroke, crawl to sprint'], ['crawl', 'Front crawl'], ['butterfly', 'Butterfly'], ['breast', 'Breaststroke'],
] as const;
/** How quickly one stroke turns into another. */
const STROKE_BLEND = 4.5;
/** Height of the chest above the feet, where the body pivots as it tips. */
const CHEST = 0.72 * H;
/** How far the chest sits under the surface treading and swimming. */
const TREAD_DEPTH = 0.12 * H;
const SWIM_DEPTH = 0.01 * H;
/** How far to look for water to start in, in cells. */
const MAX_PICK_DISTANCE = 4;
/** Underwater breath duration in seconds without a scuba dive suit. */
export const BREATH_DURATION_BASE = 38;
/** Underwater oxygen duration in seconds with the Scuba dive suit equipped. */
export const BREATH_DURATION_SCUBA = 240;
/** Extra oxygen drain multiplier while sprint-swimming underwater. */
export const BREATH_SPRINT_DRAIN_MULT = 1.25;
/** Seconds to refill oxygen from 0 to full once back at the surface. */
export const BREATH_REFILL_SECONDS = 3.5;
/** Normalized oxygen threshold at or below which low-oxygen warnings appear. */
export const BREATH_LOW_THRESHOLD = 0.25;
/** Seconds between drowning damage ticks once oxygen reaches 0. */
export const DROWN_DAMAGE_INTERVAL = 1.0;
/** Health lost per drowning damage tick at 0 oxygen. */
export const DROWN_DAMAGE_AMOUNT = 12;
/** Underwater swim speed multiplier when wearing the scuba suit & flippers. */
export const SCUBA_UNDERWATER_SPEED_MULT = 1.2;
/** Our body's id in the wake field: the player's hull, as a boat's would be. */
const PLAYER_HULL = 0;

/** Anything still going on that the swimmer left behind, such as a car going down. */
export interface Wreck {
  readonly object: THREE.Object3D;
  /** Moves it on; true once it is done and can go. */
  update(dt: number): boolean;
  dispose(): void;
}

/** In the water: swim at the surface, dive underwater with C, or climb out onto a bank. */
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
  private bubbles = new UnderwaterBubbles();
  private seabed = new UnderwaterSeabed();
  private seaFlora = new SeaFlora();
  private splashDebt = 0;
  private bubbleDebt = 0;
  /** Arm cycle in radians, and how far from treading water to swimming. */
  private stroke = 0;
  private moving = 0;
  /** The stroke being swum, how much of each is in the pose, and which one X chose. */
  private style: SwimStyle = 'tread';
  private weights = Object.fromEntries(SWIM_STYLES.map(s => [s, s === 'tread' ? 1 : 0])) as StrokeWeights;
  private choice = 0;
  private time = 0;
  private camYaw = 0;
  private distance = 0;
  private wreck: Wreck | null = null;
  /** A splash owed to the sound from jumping in, heard on the next update. */
  private plunge = 0;
  /** Current depth below the water surface in world units (0 = surface). */
  private depth = 0;
  /** Vertical velocity in world units/s (negative = diving down, positive = ascending). */
  private vy = 0;
  /** Smoothed body pitch in radians (negative = nose down while diving, positive = nose up ascending). */
  private divePitch = 0;
  /** Normalized oxygen supply (1 = full, 0 = out of air). */
  private oxygen = 1;
  /** Accumulated seconds at 0 oxygen waiting for the next drowning damage tick. */
  private drownTimer = 0;
  /** Accumulated drowning health damage waiting to be applied by ExploreMode. */
  private pendingDrownDamage = 0;
  /** True when the explorer owns/equips the Scuba dive suit. */
  private scubaEquipped = false;
  /** After a dive off a ledge: gliding down on its speed, then floating back up; null once at the surface or steered. */
  private diving: 'down' | 'up' | null = null;

  constructor(ocean: Ocean | null = null) {
    this.ocean = ocean;
    this.object.name = 'swimmer';
    this.object.add(this.tilt);
    this.tilt.add(this.character.group);
    this.character.group.position.y = -CHEST;
    this.environment.add(this.spray.points, this.bubbles.points, this.seabed.mesh, this.seaFlora.group);
  }

  /** The stroke being swum now. */
  get swimStyle(): SwimStyle {
    return this.style;
  }

  /** Goes on to the next surface stroke, and says which it is. */
  cycleStroke(): string {
    this.choice = (this.choice + 1) % STROKE_CHOICES.length;
    return STROKE_CHOICES[this.choice][1];
  }

  /** The stroke for what the swimmer is doing. */
  private strokeFor(input: ExploreInput): SwimStyle {
    if (this.diving === 'down') return 'dolphin';
    const vertical = Math.abs(this.vy) > 0.02;
    if (this.isSubmerged) {
      if (!input.forward && !vertical) return 'tread';
      return this.scubaEquipped ? 'fins' : input.shift ? 'dolphin' : 'breast';
    }
    // Backing on the surface is swum lying on the back, head first.
    if (input.back && !input.forward) return 'back';
    if (input.forward || this.v > 0.01 || vertical) return STROKE_CHOICES[this.choice][0] ?? (input.shift ? 'crawl' : 'breast');
    return this.v < -0.01 ? 'back' : 'tread';
  }

  private blendTo(style: SwimStyle, dt: number): void {
    this.style = style;
    for (const s of SWIM_STYLES) this.weights[s] = THREE.MathUtils.damp(this.weights[s], s === style ? 1 : 0, STROKE_BLEND, dt);
  }

  /** Current depth below the water surface in world units (0 at the surface). */
  get diveDepth(): number {
    return this.depth;
  }

  /** True when the swimmer is submerged beneath the surface. */
  get isSubmerged(): boolean {
    return this.depth > 0.04;
  }

  /** Current body pitch in radians (negative = nose down, positive = nose up). */
  get pitch(): number {
    return this.divePitch;
  }

  /** Normalized oxygen level (0..1). */
  get breath(): number {
    return this.oxygen;
  }

  /** True when oxygen is at or below the low-oxygen warning threshold. */
  get isBreathLow(): boolean {
    return this.oxygen <= BREATH_LOW_THRESHOLD;
  }

  /** True when the Scuba dive suit is equipped for this swim. */
  get hasScuba(): boolean {
    return this.scubaEquipped;
  }

  /** Enables or disables the Scuba dive suit (extended O₂ tank, flippers speed boost & 3D gear). */
  setScubaEquipped(equipped: boolean): void {
    if (this.scubaEquipped === equipped) return;
    this.scubaEquipped = equipped;
    this.character.setSwimScuba(equipped);
  }

  /** Returns and clears any drowning health damage accumulated since the last check. */
  consumeDrownDamage(): number {
    const dmg = this.pendingDrownDamage;
    this.pendingDrownDamage = 0;
    return dmg;
  }

  /** Applies a gentle horizontal knockback impulse (cell units) when struck underwater, staying in swimmable water. */
  applyKnockback(dx: number, dz: number, world: ExploreWorld): void {
    const nx = this.x + dx;
    const nz = this.z + dz;
    if (this.swimmable(world, nx, nz)) {
      this.x = nx;
      this.z = nz;
      this.object.position.x = this.x * CELL_SIZE;
      this.object.position.z = this.z * CELL_SIZE;
    }
  }

  /** Water surface elevation in world units at world coordinates (wx, wz). */
  waterSurfaceAt(wx: number, wz: number): number {
    return this.waterAt(wx, wz);
  }

  /** Takes over the character that climbed out of a car, so it is the same person. */
  acceptCharacter(character: PlayerFigure): void {
    if (this.ownsCharacter) this.character.dispose();
    this.character = character;
    this.ownsCharacter = true;
    character.reset();
    character.setSwimScuba(this.scubaEquipped);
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
    this.depth = 0;
    this.vy = 0;
    this.divePitch = 0;
    this.oxygen = 1;
    this.drownTimer = 0;
    this.pendingDrownDamage = 0;
    this.diving = null;
    this.seaFlora.preload();
    this.pose(0);
    return true;
  }

  /** Jumped or stepped in off a bank: a splash where the body went in. */
  splashIn(): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    this.spray.burst(cx, this.waterAt(cx, cz), cz, Math.cos(this.yaw), -Math.sin(this.yaw), 0.35);
    this.plunge = 0.6;
  }

  /** Dived in head first: a splash, and the speed of the dive carries the body on under water. */
  plungeIn(entry: { v: number; vy: number; pitch: number }): void {
    this.splashIn();
    this.v = entry.v;
    this.vy = Math.min(0, entry.vy);
    this.divePitch = entry.pitch;
    this.moving = 1;
    this.stroke = 0;
    this.diving = 'down';
    this.style = 'dolphin';
    for (const s of SWIM_STYLES) this.weights[s] = s === 'dolphin' ? 1 : 0;
    this.pose(0);
  }

  face(yaw: number): void {
    this.yaw = this.camYaw = yaw;
  }

  /** Underwater hull draft in world units by vessel class; diving deeper clears the keel. */
  private static vesselDraft(kind: VesselHull['kind']): number {
    if (kind === 'cargo' || kind === 'superyacht') return 0.22;
    if (kind === 'ferry') return 0.14;
    return 0.08;
  }

  /** Whether (x, z) at the swimmer's current depth intersects any afloat boat or ship hull. */
  private hitsVessel(world: ExploreWorld, x: number, z: number): boolean {
    const hulls = world.boats?.getHulls?.() ?? [];
    for (const hull of hulls) {
      if (this.depth > SwimTraveller.vesselDraft(hull.kind) + 0.08) continue;
      const c = Math.cos(hull.yaw), s = Math.sin(hull.yaw);
      const dx = x - hull.x, dz = z - hull.z;
      const along = dx * c - dz * s;
      const across = dx * s + dz * c;
      if (Math.abs(along) <= hull.halfLength + RADIUS && Math.abs(across) <= hull.halfBeam + RADIUS) return true;
    }
    return false;
  }

  /** Pushes the swimmer clear if a moving vessel sweeps into them. */
  private pushOutOfVessels(world: ExploreWorld): void {
    const hulls = world.boats?.getHulls?.() ?? [];
    for (const hull of hulls) {
      if (this.depth > SwimTraveller.vesselDraft(hull.kind) + 0.08) continue;
      const c = Math.cos(hull.yaw), s = Math.sin(hull.yaw);
      const dx = this.x - hull.x, dz = this.z - hull.z;
      const along = dx * c - dz * s;
      const across = dx * s + dz * c;
      const padL = hull.halfLength + RADIUS + 0.015;
      const padB = hull.halfBeam + RADIUS + 0.015;
      const penL = padL - Math.abs(along);
      const penB = padB - Math.abs(across);
      if (penL <= 0 || penB <= 0) continue;
      let newAlong = along, newAcross = across;
      if (penB <= penL) newAcross = (across >= 0 ? 1 : -1) * padB;
      else newAlong = (along >= 0 ? 1 : -1) * padL;
      const nx = hull.x + newAlong * c + newAcross * s;
      const nz = hull.z - newAlong * s + newAcross * c;
      if (world.isWater(nx, nz)) {
        this.x = nx;
        this.z = nz;
      }
    }
  }

  /** Open water a swimmer fits in here: not land, and clear of quays, hulls and piers. */
  private swimmable(world: ExploreWorld, x: number, z: number): boolean {
    for (const [ox, oz] of [[0, 0], [RADIUS, 0], [-RADIUS, 0], [0, RADIUS], [0, -RADIUS]]) {
      if (!world.isWater(x + ox, z + oz)) return false;
    }
    const y = this.waterAt(x * CELL_SIZE, z * CELL_SIZE) - this.depth;
    if (world.obstacles?.hits(x, z, RADIUS, y - 0.05 * H, y + 0.3 * H)) return false;
    return !this.hitsVessel(world, x, z);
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
    const speedMult = this.scubaEquipped && this.isSubmerged ? SCUBA_UNDERWATER_SPEED_MULT : 1;
    const top = (input.forward ? (input.shift ? SPRINT : SWIM) : input.back ? -BACK : 0) * speedMult;
    this.v = approach(this.v, top, (this.diving === 'down' ? PLUNGE_GLIDE_DRAG : ACCEL) * speedMult * dt);

    // Vertical dive (C) and surface/ascend (Space) control with neutral buoyancy underwater.
    const wantDive = !!input.dive && !input.action;
    const wantSurface = !!input.action && !input.dive;
    const targetVy = (wantDive
      ? -(input.shift ? DIVE_SPRINT : DIVE_SPEED)
      : wantSurface
        ? (input.shift ? ASCEND_SPRINT : ASCEND_SPEED)
        : 0) * speedMult;
    if (wantDive || wantSurface) this.diving = null;
    if (this.diving === 'down') {
      this.vy = approach(this.vy, 0, PLUNGE_DRAG * dt);
      if (this.vy === 0) this.diving = 'up';
    } else {
      this.vy = approach(this.vy, this.diving ? ASCEND_SPEED : targetVy, VERTICAL_ACCEL * speedMult * dt);
    }

    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const dx = fx * this.v * dt, dz = fz * this.v * dt;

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
    this.pushOutOfVessels(world);
    this.distance += Math.hypot(this.x - before[0], this.z - before[1]);

    // Integrate depth and clamp cleanly between the water surface (0) and seabed clearance.
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    const surface = this.waterAt(cx, cz);
    const seabedY = seabedAt(world, this.x, this.z);
    const maxDepth = Math.max(0, surface - (seabedY + SEABED_CLEARANCE));
    this.depth -= this.vy * dt;
    if (this.depth <= 0) {
      this.depth = 0;
      if (this.vy > 0) this.vy = 0;
      if (this.diving === 'up') this.diving = null;
    } else if (this.depth >= maxDepth) {
      // Smoothly lift the swimmer as the seabed rises in shallow water near shore.
      this.depth = maxDepth;
      if (this.vy < 0) this.vy = 0;
    }

    // Update underwater breathing meter and drowning damage ticks.
    if (this.isSubmerged) {
      const duration = this.scubaEquipped ? BREATH_DURATION_SCUBA : BREATH_DURATION_BASE;
      const sprinting = Boolean(input.shift && (input.forward || input.dive || input.action));
      const drainMult = sprinting ? BREATH_SPRINT_DRAIN_MULT : 1;
      this.oxygen = Math.max(0, this.oxygen - (dt * drainMult) / duration);
      if (this.oxygen <= 0) {
        this.drownTimer += dt;
        while (this.drownTimer >= DROWN_DAMAGE_INTERVAL) {
          this.drownTimer -= DROWN_DAMAGE_INTERVAL;
          this.pendingDrownDamage += DROWN_DAMAGE_AMOUNT;
        }
      }
    } else {
      this.oxygen = Math.min(1, this.oxygen + dt / BREATH_REFILL_SECONDS);
      this.drownTimer = 0;
    }

    // Reaching a bank near the surface: climb out onto it and go on foot.
    if (this.v > 0 && this.depth <= 0.14) {
      const reach = RADIUS * 2;
      const bx = this.x + fx * (this.v * dt + reach), bz = this.z + fz * (this.v * dt + reach);
      if (!world.isWater(bx, bz) && this.standable(world, bx + fx * RADIUS, bz + fz * RADIUS)) {
        this.handoff = { kind: 'walk', x: bx + fx * RADIUS, z: bz + fz * RADIUS, yaw: this.yaw, exact: true };
      }
    }

    // Smoothly pitch the body nose-down while diving and nose-up while ascending.
    const pitchTarget = (this.depth > 0.005 || this.vy < -0.01)
      ? THREE.MathUtils.clamp(this.vy / DIVE_SPEED, -1, 1) * MAX_DIVE_PITCH
      : 0;
    this.divePitch = THREE.MathUtils.damp(this.divePitch, pitchTarget, 6, dt);
    if (Math.abs(this.divePitch) < 1e-4 && pitchTarget === 0) this.divePitch = 0;

    // The arms keep going while treading; they speed up into a stroke when swimming or diving.
    const verticalEffort = Math.min(1, Math.abs(this.vy) / DIVE_SPEED);
    const pace = Math.min(1, Math.max(Math.abs(this.v) / SWIM, verticalEffort * 0.85));
    this.blendTo(this.strokeFor(input), dt);
    this.moving = THREE.MathUtils.damp(this.moving, this.style === 'tread' ? 0 : 1, 3, dt);
    const sprint = Math.max(0, (Math.abs(this.v) - SWIM) / (SPRINT - SWIM));
    const was = this.stroke;
    this.stroke += (this.diving === 'down' ? PLUNGE_STROKE : 1) * Math.PI * 2 * dt * (STROKE_RATES.tread + (STROKE_RATES[this.style] * (1 + 0.5 * sprint) - STROKE_RATES.tread) * (this.style === 'back' ? 1 : pace));
    // Surface splashes sound only when near the surface.
    const surfaceFactor = Math.max(0, 1 - this.depth / 0.14);
    if (surfaceFactor > 0.05 && Math.floor(this.stroke / Math.PI) !== Math.floor(was / Math.PI)) {
      world.onSplash?.(surfaceFactor * (0.06 + this.moving * (0.12 + 0.12 * pace + 0.15 * sprint) * (0.85 + Math.random() * 0.3)));
    }
    if (this.plunge) {
      world.onSplash?.(this.plunge);
      this.plunge = 0;
    }
    this.camYaw += angleDelta(this.camYaw, this.yaw) * (1 - Math.exp(-dt * 3));
    this.splash(dt, surfaceFactor);
    this.emitBubbles(dt, pace);
    this.seabed.update(dt, this.depth > 0.015, world, this.x, this.z, surface);
    this.seaFlora.update(dt, this.depth > 0.015, world, this.x, this.z);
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
    const submergeBlend = THREE.MathUtils.clamp(this.depth / 0.14, 0, 1);
    const pose = blendStrokes(this.weights, this.stroke / (Math.PI * 2));
    // Each stroke lifts the head and shoulders a touch at the surface; underwater glides smoothly.
    const heave = pose.heave * H * (1 - 0.65 * submergeBlend);
    const baseDepth = TREAD_DEPTH + (SWIM_DEPTH - TREAD_DEPTH) * this.moving;
    this.object.position.set(cx, surface - baseDepth - this.depth + heave, cz);
    this.object.rotation.y = this.yaw;
    this.tilt.rotation.z = this.divePitch - pose.pitch;
    this.tilt.rotation.x = pose.roll;
    this.character.swim(pose);
    if (dt && this.depth < 0.12) {
      ocean?.stir({ id: PLAYER_HULL, x: cx, z: cz, yaw: this.yaw, halfLength: 0.06, halfBeam: 0.025, v: this.v });
    }
  }

  /** White water: a splash where each hand goes in, a kick behind, rings when treading. */
  private splash(dt: number, surfaceFactor: number): void {
    const pace = Math.min(1.5, Math.abs(this.v) / SWIM);
    if (surfaceFactor > 0.05) {
      this.splashDebt += (4 + 60 * pace * this.moving) * surfaceFactor * dt;
      const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
      const rx = -fz, rz = fx;
      while (this.splashDebt >= 1) {
        this.splashDebt -= 1;
        const front = Math.random() < 0.6;
        // On the back the head leads the other way.
        const ahead = this.style === 'back' ? -1 : 1;
        const bothArms = this.style === 'breast' || this.style === 'butterfly';
        // Hands go in ahead of the head, on the side whose arm is coming over; the feet churn behind.
        const side = (bothArms ? Math.random() < 0.5 : Math.sin(this.stroke) > 0) ? 1 : -1;
        const along = ahead * (front ? 0.45 * H : -0.75 * H * this.moving);
        const across = front ? side * 0.12 * H : (Math.random() - 0.5) * 0.1 * H;
        const x = (this.x * CELL_SIZE) + fx * along + rx * across, z = (this.z * CELL_SIZE) + fz * along + rz * across;
        const up = 0.08 + Math.random() * 0.12 * (0.5 + pace);
        this.spray.emit(x, this.waterAt(x, z), z,
          (Math.random() - 0.5) * 0.08 + fx * this.v * 0.3, up, (Math.random() - 0.5) * 0.08 + fz * this.v * 0.3,
          0.005 + Math.random() * 0.006, 0.25 + Math.random() * 0.25);
      }
    }
    this.spray.update(dt, (x, z) => this.waterAt(x, z));
  }

  /** Rising streams of tiny air bubbles around the swimmer when submerged. */
  private emitBubbles(dt: number, pace: number): void {
    if (this.depth > 0.04) {
      this.bubbleDebt += (6 + 24 * pace + (Math.abs(this.vy) > 0.04 ? 10 : 0)) * dt;
      const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
      const cy = this.waterAt(cx, cz) - this.depth;
      const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
      const rx = -fz, rz = fx;
      while (this.bubbleDebt >= 1) {
        this.bubbleDebt -= 1;
        const fromHead = Math.random() < 0.55;
        const along = fromHead ? 0.26 * H : -0.45 * H * Math.random();
        const across = (Math.random() - 0.5) * 0.18 * H;
        const x = cx + fx * along + rx * across;
        const z = cz + fz * along + rz * across;
        const y = cy + (Math.random() - 0.5) * 0.04;
        this.bubbles.emit(
          x, y, z,
          (Math.random() - 0.5) * 0.04 - fx * this.v * 0.15,
          0.06 + Math.random() * 0.08,
          (Math.random() - 0.5) * 0.04 - fz * this.v * 0.15,
          0.006 + Math.random() * 0.012,
          1.2 + Math.random() * 1.4,
        );
      }
    }
    this.bubbles.update(dt, (x, z) => this.waterAt(x, z));
  }

  prompt(): string | null {
    return this.isSubmerged
      ? 'Underwater · C dive · Space surface'
      : 'Swimming · X stroke · C dive · reach a bank to climb out';
  }

  gauge(): [string, string] {
    const speed = (Math.abs(this.v) * METRES_PER_CELL * 3.6).toFixed(1);
    if (this.depth > 0.05) {
      const depthM = (this.depth * METRES_PER_CELL).toFixed(1);
      return [speed, `km/h · ${depthM}m deep`];
    }
    return [speed, 'km/h'];
  }

  shot(view: number, out: CameraShot): void {
    const cx = this.x * CELL_SIZE, cz = this.z * CELL_SIZE;
    const fx = Math.cos(this.camYaw), fz = -Math.sin(this.camYaw);
    const surface = this.waterAt(cx, cz);
    const submergeT = THREE.MathUtils.clamp(this.depth / 0.22, 0, 1);
    const targetY = surface - this.depth;
    // The explore camera's orbit turns and zooms this round the swimmer.
    const back = view === 0 ? 0.55 : 2.2;
    const ahead = view === 0 ? 0.5 : 0.3;
    const up = view === 0
      ? THREE.MathUtils.lerp(0.22, 0.09, submergeT)
      : THREE.MathUtils.lerp(2.2, 0.65, submergeT);
    const lookOffset = view === 0
      ? THREE.MathUtils.lerp(0.03, 0.01, submergeT) + this.divePitch * 0.14
      : 0.02;
    out.position.set(cx - fx * back, targetY + up, cz - fz * back);
    out.look.set(cx + fx * ahead, targetY + lookOffset, cz + fz * ahead);
    out.rigid = false;
  }

  dispose(): void {
    this.wreck?.dispose();
    this.wreck = null;
    this.spray.dispose();
    this.bubbles.dispose();
    this.seabed.dispose();
    this.seaFlora.dispose();
    this.environment.removeFromParent();
    if (this.ownsCharacter) this.character.dispose();
  }
}
