import { CarDynamics, DRIVING_METRES_PER_CELL, type DriveModel } from './CarDynamics.js';
import type { ExploreInput } from './types.js';
import {
  draftProfile, gaitForSpeed, draftSurfaceFactor, draftSlopeFactor,
  type DraftProfile, type DraftSpec, type Gait,
} from '@cityzen/shared';

/** km/h per cell/s. */
const KMH_PER_CELL = DRIVING_METRES_PER_CELL * 3.6;
const CELLS_PER_METRE = 1 / DRIVING_METRES_PER_CELL;
/** Gravity in cells/s². */
const G = 9.81 / DRIVING_METRES_PER_CELL;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Ground under an animal-drawn vehicle for one step. */
export interface DraftGround {
  /** Slope along the direction of travel, radians; positive uphill. */
  slope?: number;
}

/** Seconds of gallop in the team before it must drop back to a canter. */
const GALLOP_STAMINA_SECONDS = 9;
/** Seconds to recover a full gallop while trotting or slower. */
const STAMINA_RECOVER_SECONDS = 16;
/** Share of stamina needed before a blown team will gallop again. */
const STAMINA_RESUME = 0.35;
/** Seconds of holding forward at a canter before the driver is taken to be asking for a gallop (touch has no Shift). */
const CANTER_HOLD_FOR_GALLOP = 2.5;
/** Seconds for the reins to take up: animals answer the driver gradually. */
const REIN_TIME = 0.35;
/** How quickly the team swings onto a new line, per second. */
const LINE_EASE = 3.2;

/**
 * Horse- and ox-drawn vehicles under the player: gaits instead of gears, gentle pull,
 * coasting momentum, slow backing, wide turns and no slides.
 *
 * Forward asks for the canter (a trot for heavy wagons, a walk for oxen). Holding Shift,
 * or holding forward a while longer once at a canter, asks a light carriage or coach to gallop
 * until its stamina runs out. Space pulls the team up without locking anything.
 */
export class DraftDynamics extends CarDynamics {
  readonly draft: DraftProfile;
  /** Current gait, for the HUD. */
  gait: Gait = 'stand';
  /** Gallop stamina left, 0..1. */
  stamina = 1;
  private blown = false;
  private rein = 0;
  private canterHeld = 0;
  private slope = 0;

  constructor(spec: DraftSpec) {
    super('default');
    this.draft = draftProfile(spec);
  }

  /** Slope along the direction of travel for the next steps, radians; positive uphill. */
  setSlope(slope: number): void {
    this.slope = Number.isFinite(slope) ? slope : 0;
  }

  override reset(): void {
    super.reset();
    this.gait = 'stand';
    this.stamina = 1;
    this.blown = false;
    this.rein = 0;
    this.canterHeld = 0;
  }

  override stopDead(): void {
    super.stopDead();
    this.rein = 0;
  }

  /** Sustained top speed on the flat road, cells/s. */
  get sustainedTop(): number {
    const p = this.draft;
    return (p.drawnBy === 'ox' ? p.walk : p.build === 'heavy' ? p.trot : p.canter) / KMH_PER_CELL;
  }

  override step(
    dt: number,
    speed: number,
    input: ExploreInput,
    onRoad: boolean,
    roadMultiplier: number,
    _boost?: { topSpeed?: number; accel?: number },
  ): number {
    const p = this.draft;
    const kmh = (v: number) => v * KMH_PER_CELL;
    const surface = draftSurfaceFactor(p, onRoad, roadMultiplier);
    const slope = this.slope * (speed < 0 ? -1 : 1);
    const grade = Math.tan(clamp(slope, -0.6, 0.6));
    const hill = draftSlopeFactor(p, speed < 0 ? 0 : grade);

    const both = input.forward && input.back;
    const footBrake = (input.back && speed > 0.02) || (input.forward && speed < -0.02);
    const braking = (input.action || footBrake || both) && Math.abs(speed) > 0;
    const driving = input.forward && !braking && !both && speed >= -0.02;
    const reversing = input.back && !braking && !both && speed <= 0.02;

    // Reins: the team answers gradually rather than with a pedal's bite.
    this.rein += ((driving ? 1 : 0) - this.rein) * (1 - Math.exp(-dt / REIN_TIME));

    // Gallop: Shift, or forward held well past reaching the canter. Only light carriages and coaches gallop.
    const canGallop = p.gallop > p.canter + 0.5;
    const atCanter = speed >= (p.canter * 0.9) / KMH_PER_CELL;
    this.canterHeld = driving && atCanter && canGallop ? this.canterHeld + dt : 0;
    if (this.blown && this.stamina >= STAMINA_RESUME) this.blown = false;
    const wantsGallop = canGallop && driving && (input.shift || this.canterHeld > CANTER_HOLD_FOR_GALLOP);
    const galloping = wantsGallop && !this.blown && this.stamina > 0;
    if (galloping && speed > (p.canter * 0.95) / KMH_PER_CELL) {
      this.stamina = Math.max(0, this.stamina - dt / GALLOP_STAMINA_SECONDS);
      if (this.stamina <= 0) this.blown = true;
    } else if (speed <= (p.trot * 1.02) / KMH_PER_CELL) {
      this.stamina = Math.min(1, this.stamina + dt / STAMINA_RECOVER_SECONDS);
    }

    const pull = (p.accel / KMH_PER_CELL);
    if (braking) {
      // Space pulls the team up a bit harder than the foot brake; neither locks the wheels.
      const rate = (p.brake / KMH_PER_CELL) * (input.action ? 1.25 : 1);
      const before = speed;
      speed += (speed > 0 ? -1 : 1) * rate * dt;
      if (Math.sign(speed) !== Math.sign(before)) speed = 0;
    } else if (driving) {
      let top = (galloping ? p.gallop : kmh(this.sustainedTop)) / KMH_PER_CELL;
      top *= surface * hill;
      if (speed > top) {
        // Over the pace the ground or hill allows (or after a gallop): the team eases back.
        speed = Math.max(top, speed - (p.coast / KMH_PER_CELL + 0.35 * (speed - top) + 0.08) * dt);
      } else {
        // Strongest from a stand, easing off as the pace rises toward the gait asked for.
        const effort = 1 - 0.55 * clamp(speed / Math.max(top, 1e-3), 0, 1);
        // A heavier load pulls away more slowly.
        speed += pull * effort * Math.max(this.rein, 0.15) * (0.55 + 0.45 * surface) * dt;
        speed = Math.min(speed, top);
      }
    } else if (reversing) {
      const top = (p.reverse / KMH_PER_CELL) * surface;
      speed -= pull * 0.45 * Math.max(0, 1 - (-speed / top) ** 2) * dt;
      speed = Math.max(speed, -top);
    } else if (Math.abs(speed) > 0) {
      // No reins: the carriage rolls on and slows gently.
      const drag = p.coast / KMH_PER_CELL + 0.02 * Math.abs(speed) + (surface < 1 ? 0.05 : 0);
      const before = speed;
      speed -= Math.sign(speed) * drag * dt;
      if (Math.sign(speed) !== Math.sign(before)) speed = 0;
    }

    // Gravity along the slope: animals lose pace climbing and are held back, not sped up, on the way down.
    if (Math.abs(speed) > 0.005 && !braking) {
      const downhillGain = grade < 0 ? 0.3 : 1;
      const pullOfGravity = G * Math.sin(clamp(slope, -0.6, 0.6)) * downhillGain * (p.build === 'heavy' || p.drawnBy === 'ox' ? 1.25 : 1);
      // Opposes the direction of travel when climbing (travel slope > 0).
      const next = speed - Math.sign(speed) * pullOfGravity * dt;
      speed = speed > 0 ? Math.max(0, next) : Math.min(0, next);
    }
    if (Math.abs(speed) < 0.003 && !driving && !reversing) speed = 0;

    this.steerTeam(dt, speed, input, onRoad);
    this.gait = gaitForSpeed(p, kmh(speed));
    this.gear = 1;
    this.rpm = 0;
    return speed;
  }

  /**
   * Wide, slow turns: the team follows a curve no tighter than its turning circle, swings onto it
   * gradually, and cannot turn at all while standing unless it is walking forward. No slip, no slides.
   */
  private steerTeam(dt: number, speed: number, input: ExploreInput, onRoad: boolean): void {
    const p = this.draft;
    const key = Number(input.left) - Number(input.right);
    const v = Math.abs(speed);
    const radius = p.turnRadius * CELLS_PER_METRE * (onRoad ? 1 : 0.9);
    // Walking pace can pivot a little tighter; at speed the circle opens out.
    const openOut = 1 + Math.max(0, v * KMH_PER_CELL - p.trot) * 0.035;
    const maxYaw = v / (radius * openOut);
    // Standing animals do not turn the carriage.
    const target = v < 0.01 ? 0 : key * maxYaw * Math.sign(speed || 1);
    this.yawRate += (target - this.yawRate) * (1 - Math.exp(-LINE_EASE * dt));
    if (Math.abs(this.yawRate) < 1e-4) this.yawRate = 0;
    this.slip = 0;
    this.lean = 0;
    // Visual rein/shaft angle, for the hitch bend and the driver.
    this.steer = clamp(key * 0.35, -0.35, 0.35) * (v < 0.01 ? 0.5 : 1);
  }
}

export function isDraftDynamics(d: CarDynamics): d is DraftDynamics {
  return d instanceof DraftDynamics;
}

export type { DriveModel };
