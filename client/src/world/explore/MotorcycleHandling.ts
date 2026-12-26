import * as THREE from 'three';
import { CAR_SCALE } from '../CarScale.js';
import { DRIVING_METRES_PER_CELL } from './CarDynamics.js';
import type { BikeTrickPose } from './CharacterCarPose.js';
import type { ExploreInput } from './types.js';

/** Kawasaki Ninja ZX-10R wheel geometry in cells (scaled by CAR_SCALE = 0.65). */
export const MOTORCYCLE_WHEELS = {
  frontAxleX: 0.1013 * CAR_SCALE,
  frontAxleY: 0.0372 * CAR_SCALE,
  frontRadius: 0.0408 * CAR_SCALE,
  rearAxleX: -0.0947 * CAR_SCALE,
  rearAxleY: 0.0380 * CAR_SCALE,
  rearRadius: 0.0415 * CAR_SCALE,
} as const;

/** Maximum cornering lean angle (radians, ~48°). */
export const MOTORCYCLE_MAX_LEAN = 0.84;
/** Peak manual power-wheelie nose-up pitch (radians, ~35.5°). */
export const MOTORCYCLE_WHEELIE_MAX_PITCH = 0.62;
/** Peak stoppie nose-down pitch (radians, ~-30°). */
export const MOTORCYCLE_STOPPIE_MAX_PITCH = -0.52;
/** Aero tuck top-speed multiplier (+9%). */
export const MOTORCYCLE_TUCK_TOP_SPEED_MULT = 1.09;
/** Aero tuck acceleration multiplier (+10%). */
export const MOTORCYCLE_TUCK_ACCEL_MULT = 1.10;
/** Extra front-brake deceleration applied during a stoppie (cells/s²). */
const STOPPIE_BRAKE_DECEL = 2.15;
/** Minimum forward speed (cells/s) to initiate or hold a stoppie. */
const STOPPIE_MIN_SPEED = 0.25;
/** Minimum forward speed (cells/s) to hold a wheelie without throttle. */
const WHEELIE_COAST_SPEED = 0.08;
/** Lean angle (radians, ~28°) past which wheelies and stoppies are fully suppressed. */
const TRICK_LEAN_CUTOFF = 0.49;

export interface MotorcycleHandlingStep {
  /** Body pitch in radians (+Z nose up = wheelie/launch lift, -Z nose down = stoppie/dive). */
  pitch: number;
  /** Cornering roll/lean in radians (-X tilts left into left turns, +X tilts right). */
  roll: number;
  /** Pivot translation in object-local space so the planted tire stays on the road. */
  pivotOffsetX: number;
  pivotOffsetY: number;
  /** Speed & acceleration multipliers for CarDynamics (aero tuck). */
  topSpeedMult: number;
  accelMult: number;
  /** Extra braking deceleration (cells/s²) for stoppie front-brake bite. */
  stoppieBrake: number;
  /** Rider pose weights (tuck, lean, wheelie, stoppie). */
  pose: BikeTrickPose;
  /** Rider hip shift in bike-local cells (x forward, y up, z right). */
  hipOffsetX: number;
  hipOffsetY: number;
  hipOffsetZ: number;
}

/**
 * Pure state machine and kinematics for Kawasaki Ninja motorcycle handling:
 * - Lean-driven cornering up to ~48° with progressive counter-steer feel & rider hang-off.
 * - Aero tuck (Shift): rider crouches behind the windscreen for reduced drag and stronger top-end pull.
 * - Power wheelies (Q + subtle automatic 1st/2nd-gear launch lift) pivoting around the rear wheel axle,
 *   automatically dipping when leaning hard into a corner.
 * - Stoppie (F): front-brake endo pivoting around the front wheel axle, settling smoothly near zero speed.
 */
export class MotorcycleHandling {
  /** Current smoothed cornering lean (radians, negative = left turn, positive = right turn). */
  lean = 0;
  /** Current smoothed pitch (radians, +nose up, -nose down). */
  pitch = 0;
  /** 0..1 aero tuck weight. */
  tuck = 0;
  /** 0..1 manual power wheelie weight. */
  wheelie = 0;
  /** 0..1 stoppie weight. */
  stoppie = 0;
  /** 0..1 automatic launch-lift weight. */
  launchLift = 0;
  /** Elapsed time for subtle balance wobble during wheelies. */
  private time = 0;
  /** Active pivot side: -1 rear axle, +1 front axle, 0 neutral. */
  private pivotSide = 0;

  reset(): void {
    this.lean = 0;
    this.pitch = 0;
    this.tuck = 0;
    this.wheelie = 0;
    this.stoppie = 0;
    this.launchLift = 0;
    this.time = 0;
    this.pivotSide = 0;
  }

  /**
   * Computes exact object-local (x, y) translation so rotating by `pitch` around Z
   * keeps the circular wheel centered at `(axleX, axleY)` at the same ground contact height.
   */
  static axlePivotOffset(axleX: number, axleY: number, pitch: number): { x: number; y: number } {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    return {
      x: axleX - (axleX * c - axleY * s),
      y: axleY - (axleX * s + axleY * c),
    };
  }

  /** Current HUD status label for active trick, aero tuck, or deep corner lean. */
  label(): string | null {
    if (this.wheelie > 0.25) return 'WHEELIE';
    if (this.stoppie > 0.25) return 'STOPPIE';
    if (this.tuck > 0.35) return 'TUCK';
    const deg = Math.round(Math.abs(this.lean) * 180 / Math.PI);
    if (deg >= 20) return `${deg}° LEAN`;
    return null;
  }

  update(
    dt: number,
    input: ExploreInput,
    speed: number,
    yawRate: number,
    accel: number,
    gear: number,
    airborne: boolean,
    dynLean?: number,
    engineBraking = 0,
    shiftPulse = 0,
  ): MotorcycleHandlingStep {
    const safeDt = Math.max(0, Math.min(dt, 0.25));
    this.time += safeDt;

    // 1. Lean-driven cornering angle: use CarDynamics' physical lean directly when provided
    // so bike visuals and cornering curvature stay in 1:1 lockstep; fall back to lateral G
    // estimate for standalone pose previews.
    if (dynLean !== undefined) {
      const targetLean = airborne ? 0 : THREE.MathUtils.clamp(dynLean, -MOTORCYCLE_MAX_LEAN, MOTORCYCLE_MAX_LEAN);
      this.lean = THREE.MathUtils.damp(this.lean, targetLean, airborne ? 8 : 28, safeDt);
      if (Math.abs(this.lean) < 1e-4 && targetLean === 0) this.lean = 0;
    } else {
      const latAccel = airborne ? 0 : yawRate * speed * DRIVING_METRES_PER_CELL;
      const targetLean = -THREE.MathUtils.clamp(
        Math.atan(latAccel * 0.52 / 9.81),
        -MOTORCYCLE_MAX_LEAN,
        MOTORCYCLE_MAX_LEAN,
      );
      const speedCalm = 1 / (1 + Math.abs(speed) * 0.12);
      const flipping = targetLean * this.lean < -0.02;
      const leanRate = (flipping ? 12.5 : 8.5) * (0.65 + 0.35 * speedCalm);
      this.lean = THREE.MathUtils.damp(this.lean, targetLean, leanRate, safeDt);
      if (Math.abs(this.lean) < 1e-4 && targetLean === 0) this.lean = 0;
    }

    // Lean suppression factor: you can't hold a full wheelie or stoppie while leaned hard into a turn.
    const leanFrac = Math.min(1, Math.abs(this.lean) / TRICK_LEAN_CUTOFF);
    const leanCap = Math.max(0, 1 - leanFrac * leanFrac);

    // 2. Trick & aero-tuck intents.
    const wantsStoppie = !airborne && !!input.stoppie && speed > STOPPIE_MIN_SPEED && !input.wheelie && leanCap > 0.15;
    const wantsWheelie = !airborne && !!input.wheelie && !wantsStoppie && leanCap > 0.1
      && (speed >= WHEELIE_COAST_SPEED || (input.forward && speed >= -0.02));
    const wantsTuck = !airborne && !!input.shift && !wantsWheelie && !wantsStoppie
      && (speed > 0.25 || (input.forward && speed >= 0));

    // Subtle automatic nose lift on hard 1st/2nd-gear launches.
    const wantsLaunch = !airborne && !wantsWheelie && !wantsStoppie && input.forward && !input.action
      && gear <= 2 && accel > 0.65 && speed > 0.06 && speed < 2.3 && leanCap > 0.6;

    this.wheelie = THREE.MathUtils.damp(this.wheelie, wantsWheelie ? leanCap : 0, wantsWheelie ? 7.5 : 11, safeDt);
    this.stoppie = THREE.MathUtils.damp(this.stoppie, wantsStoppie ? leanCap : 0, wantsStoppie ? 9.5 : 11, safeDt);
    this.tuck = THREE.MathUtils.damp(this.tuck, wantsTuck ? 1 : 0, 9.5, safeDt);
    this.launchLift = THREE.MathUtils.damp(
      this.launchLift,
      wantsLaunch ? THREE.MathUtils.clamp((accel - 0.65) / 0.85, 0, 1) * leanCap : 0,
      wantsLaunch ? 10 : 12,
      safeDt,
    );

    // 3. Target pitch by active state.
    let targetPitch = 0;
    if (airborne) {
      targetPitch = 0;
    } else if (wantsWheelie) {
      const speedShare = THREE.MathUtils.clamp((speed + 0.15) / 1.1, 0.72, 1);
      const wobble = Math.sin(this.time * 4.8) * 0.018;
      targetPitch = (MOTORCYCLE_WHEELIE_MAX_PITCH * speedShare + wobble) * leanCap;
    } else if (wantsStoppie) {
      const speedShare = THREE.MathUtils.clamp((speed - 0.16) / 0.85, 0, 1);
      targetPitch = MOTORCYCLE_STOPPIE_MAX_PITCH * speedShare * leanCap;
    } else if (this.launchLift > 0.01) {
      targetPitch = 0.14 * this.launchLift - shiftPulse * 0.03;
    } else {
      // Crisp front-fork dive under hard braking, rear squat under power,
      // subtle nose-down settle on engine braking, and brief quickshifter nod on upshifts.
      const forkDive = accel < 0
        ? THREE.MathUtils.clamp(accel * 0.048, -0.115, 0)
        : THREE.MathUtils.clamp(accel * 0.042, 0, 0.055);
      targetPitch = forkDive - engineBraking * 0.024 - shiftPulse * 0.022;
    }

    const brakingDive = !wantsWheelie && !wantsStoppie && accel < -0.3;
    const pitchRate = wantsWheelie ? 7.5 : wantsStoppie ? 9.5 : brakingDive ? 13 : 9.5;
    this.pitch = THREE.MathUtils.damp(this.pitch, targetPitch, pitchRate, safeDt);
    if (Math.abs(this.pitch) < 1e-4 && targetPitch === 0) this.pitch = 0;

    // 4. Exact axle-pivot translation so the planted tire never sinks or floats.
    let targetPivotSide = 0;
    if (!airborne) {
      if (this.pitch > 0.008) targetPivotSide = -1;
      else if (this.pitch < -0.008) targetPivotSide = 1;
    }
    this.pivotSide = airborne
      ? THREE.MathUtils.damp(this.pivotSide, 0, 16, safeDt)
      : targetPivotSide;

    let pivotOffsetX = 0;
    let pivotOffsetY = 0;
    if (!airborne && Math.abs(this.pitch) > 1e-4 && Math.abs(this.pivotSide) > 1e-3) {
      const rear = this.pivotSide < 0;
      const axleX = rear ? MOTORCYCLE_WHEELS.rearAxleX : MOTORCYCLE_WHEELS.frontAxleX;
      const axleY = rear ? MOTORCYCLE_WHEELS.rearAxleY : MOTORCYCLE_WHEELS.frontAxleY;
      const off = MotorcycleHandling.axlePivotOffset(axleX, axleY, this.pitch);
      const blend = Math.abs(this.pivotSide);
      pivotOffsetX = off.x * blend;
      pivotOffsetY = off.y * blend;
    }

    // 5. Rider hang-off & hip offsets in bike-local cells.
    const riderLean = THREE.MathUtils.clamp(this.lean / MOTORCYCLE_MAX_LEAN, -1, 1);
    const hipOffsetX =
      -this.tuck * 0.006
      - this.wheelie * 0.004
      + this.stoppie * 0.008;
    const hipOffsetY =
      -this.tuck * 0.003
      + this.wheelie * 0.001
      + this.stoppie * 0.004;
    // Shift hips toward the inside of the turn (-Z for left lean < 0, +Z for right lean > 0).
    const hipOffsetZ = riderLean * 0.014;

    return {
      pitch: this.pitch,
      roll: this.lean,
      pivotOffsetX,
      pivotOffsetY,
      topSpeedMult: 1 + (MOTORCYCLE_TUCK_TOP_SPEED_MULT - 1) * this.tuck,
      accelMult: 1 + (MOTORCYCLE_TUCK_ACCEL_MULT - 1) * this.tuck,
      stoppieBrake: wantsStoppie ? STOPPIE_BRAKE_DECEL * leanCap : 0,
      pose: {
        stand: 0,
        wheelie: this.wheelie,
        stoppie: this.stoppie,
        airborne: 0,
        compress: 0,
        tuck: this.tuck,
        lean: riderLean,
      },
      hipOffsetX,
      hipOffsetY,
      hipOffsetZ,
    };
  }
}
