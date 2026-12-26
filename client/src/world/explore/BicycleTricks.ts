import * as THREE from 'three';
import type { BikeTrickPose } from './CharacterCarPose.js';
import type { ExploreInput } from './types.js';

/** Gigant Road bicycle wheel geometry in cells (scaled by GIGANT_SCALE = 0.44). */
export const BICYCLE_WHEELS = {
  frontAxleX: 0.0838 * 0.44,
  rearAxleX: -0.0838 * 0.44,
  radius: 0.0562 * 0.44,
} as const;

/** Peak wheelie nose-up pitch (radians, ~38°). */
export const WHEELIE_MAX_PITCH = 0.66;
/** Peak stoppie nose-down pitch (radians, ~-34°). */
export const STOPPIE_MAX_PITCH = -0.59;
/** Bunny-hop vertical launch velocity (cells/s, ~0.088 cells peak height with GRAVITY = 0.981). */
export const BUNNY_HOP_VY = 0.415;
/** Boosted top speed multiplier for sprint standing on pedals (45 km/h -> ~66 km/h). */
export const BOOST_TOP_SPEED_MULT = 1.47;
/** Boosted acceleration multiplier while standing & sprinting. */
export const BOOST_ACCEL_MULT = 1.75;
/** Extra front-brake deceleration applied during a stoppie (cells/s²). */
const STOPPIE_BRAKE_DECEL = 1.65;
/** Minimum forward speed (cells/s) to hold a stoppie. */
const STOPPIE_MIN_SPEED = 0.22;
/** Minimum forward speed (cells/s) to sustain a wheelie without pedalling. */
const WHEELIE_COAST_SPEED = 0.12;
/** Boost stamina drain rate while sprinting (per second, ~3.6 s full sprint). */
const BOOST_DRAIN = 0.28;
/** Boost stamina recharge rate while not boosting (per second, ~5 s full recharge). */
const BOOST_RECHARGE = 0.2;
/** Minimum stamina needed to resume boosting after running completely empty. */
const BOOST_RESUME_THRESHOLD = 0.2;
/** Brief grace window after leaving the ground during which a bunny hop still triggers. */
const COYOTE_TIME = 0.1;

export type BicycleTrickLabel = 'WHEELIE' | 'STOPPIE' | 'AIR' | 'BOOST' | 'STAND' | null;

export interface BicycleTrickStep {
  /** Extra pitch in radians (+Z nose up = wheelie, -Z nose down = stoppie). */
  pitch: number;
  /** Extra roll in radians (standing pedal rock). */
  roll: number;
  /** Pivot translation in object-local space so the planted tire stays on the road. */
  pivotOffsetX: number;
  pivotOffsetY: number;
  /** Vertical velocity to launch into a bunny hop this frame (0 if no jump). */
  jumpVy: number;
  /** Speed & acceleration multipliers for CarDynamics. */
  topSpeedMult: number;
  accelMult: number;
  /** Extra braking deceleration (cells/s²) for stoppie front-brake bite. */
  stoppieBrake: number;
  /** Rider pose weights. */
  pose: BikeTrickPose;
  /** Rider hip shift in bike-local cells (x forward, y up). */
  hipOffsetX: number;
  hipOffsetY: number;
}

/**
 * Pure state machine and kinematics for bicycle tricks:
 * - Wheelie (Q): pivots nose-up around the rear wheel axle, rider leans back.
 * - Stoppie (F): front-brake endo pivoting around the front wheel axle, rider shifts forward.
 * - Stand & Boost (Shift): rider stands out of the saddle with rhythmic bike rock and sprint speed boost.
 * - Bunny Hop (Space): vertical jump with nose-up takeoff pop, mid-air level-out, and landing compression.
 */
export class BicycleTricks {
  /** Current smoothed trick pitch (radians, +nose up, -nose down). */
  pitch = 0;
  /** Current smoothed standing pedal rock (radians). */
  roll = 0;
  /** 0..1 standing weight. */
  stand = 0;
  /** 0..1 wheelie weight. */
  wheelie = 0;
  /** 0..1 stoppie weight. */
  stoppie = 0;
  /** 0..1 mid-air tuck weight. */
  airWeight = 0;
  /** 0..1 landing absorption pulse. */
  compress = 0;
  /** 0..1 sprint boost stamina. */
  boostEnergy = 1;
  /** True while sprint boost is actively supplying extra speed/accel. */
  boosting = false;
  /** True if boost drained to empty and must recharge past BOOST_RESUME_THRESHOLD. */
  private exhausted = false;
  /** Previous frame's Space state so bunny hops trigger on press (rising edge). */
  private prevAction = false;
  /** Remaining coyote time since last grounded frame. */
  private coyote = 0;
  /** Previous frame's airborne state to detect landing compression. */
  private wasAirborne = false;
  /** Elapsed time for subtle organic wheelie balance wobble. */
  private time = 0;
  /** Signed pivot blend: -1 = rear axle (wheelie), +1 = front axle (stoppie), 0 = centre. */
  private pivotSide = 0;

  reset(): void {
    this.pitch = 0;
    this.roll = 0;
    this.stand = 0;
    this.wheelie = 0;
    this.stoppie = 0;
    this.airWeight = 0;
    this.compress = 0;
    this.boostEnergy = 1;
    this.boosting = false;
    this.exhausted = false;
    this.prevAction = false;
    this.coyote = 0;
    this.wasAirborne = false;
    this.time = 0;
    this.pivotSide = 0;
  }

  /**
   * Computes exact object-local (x, y) translation so rotating by `pitch` around Z
   * keeps the circular wheel centered at `(axleX, radius)` tangent to y = 0.
   */
  static axlePivotOffset(axleX: number, radius: number, pitch: number): { x: number; y: number } {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    return {
      x: axleX - (axleX * c - radius * s),
      y: radius - (axleX * s + radius * c),
    };
  }

  /** Current active trick label for the HUD, or null when cruising normally. */
  label(): BicycleTrickLabel {
    if (this.airWeight > 0.25) return 'AIR';
    if (this.wheelie > 0.25) return 'WHEELIE';
    if (this.stoppie > 0.25) return 'STOPPIE';
    if (this.boosting) return 'BOOST';
    if (this.stand > 0.35) return 'STAND';
    return null;
  }

  update(
    dt: number,
    input: ExploreInput,
    speed: number,
    airborne: boolean,
    vy: number,
    crank: number,
    allowJump = true,
  ): BicycleTrickStep {
    const safeDt = Math.max(0, Math.min(dt, 0.25));
    this.time += safeDt;

    // Grounded / coyote tracking & landing compression pulse.
    if (!airborne) {
      if (this.wasAirborne) this.compress = 1;
      this.coyote = COYOTE_TIME;
    } else {
      this.coyote = Math.max(0, this.coyote - safeDt);
    }
    this.wasAirborne = airborne;
    this.compress = THREE.MathUtils.damp(this.compress, 0, 11, safeDt);

    // Bunny hop on Space rising edge while grounded (or within coyote time).
    const actionPressed = !!input.action && !this.prevAction;
    this.prevAction = !!input.action;
    let jumpVy = 0;
    if (allowJump && actionPressed && this.coyote > 0) {
      jumpVy = BUNNY_HOP_VY;
      this.coyote = 0;
      airborne = true;
      this.wasAirborne = true;
      // Crisp nose-up pop on takeoff.
      this.pitch = Math.max(this.pitch, 0.24);
    }

    // Determine trick intents (mutually exclusive ground tricks).
    const wantsStoppie = !airborne && !!input.stoppie && speed > STOPPIE_MIN_SPEED && !input.wheelie;
    const wantsWheelie = !airborne && !!input.wheelie && !wantsStoppie
      && (speed >= WHEELIE_COAST_SPEED || (input.forward && speed >= -0.02));
    const wantsStand = !airborne && !!input.shift && !wantsWheelie && !wantsStoppie;

    // Sprint boost stamina & speed multipliers (Shift + pedalling/moving forward).
    const tryingBoost = wantsStand && (input.forward || speed > 0.15);
    if (tryingBoost && !this.exhausted && this.boostEnergy > 0.01) {
      this.boosting = true;
      this.boostEnergy = Math.max(0, this.boostEnergy - BOOST_DRAIN * safeDt);
      if (this.boostEnergy <= 0.005) {
        this.boostEnergy = 0;
        this.exhausted = true;
        this.boosting = false;
      }
    } else {
      this.boosting = false;
      this.boostEnergy = Math.min(1, this.boostEnergy + BOOST_RECHARGE * safeDt);
      if (this.exhausted && this.boostEnergy >= BOOST_RESUME_THRESHOLD) {
        this.exhausted = false;
      }
    }

    // Smoothly blend pose weights.
    this.wheelie = THREE.MathUtils.damp(this.wheelie, wantsWheelie ? 1 : 0, wantsWheelie ? 7.5 : 10, safeDt);
    this.stoppie = THREE.MathUtils.damp(this.stoppie, wantsStoppie ? 1 : 0, wantsStoppie ? 9.5 : 11, safeDt);
    this.stand = THREE.MathUtils.damp(this.stand, wantsStand ? 1 : 0, 10, safeDt);
    this.airWeight = THREE.MathUtils.damp(this.airWeight, airborne ? 1 : 0, airborne ? 14 : 12, safeDt);

    // Target pitch by state.
    let targetPitch = 0;
    if (airborne) {
      // Crisp nose-up on climb, level at apex, slight nose-down on descent.
      targetPitch = THREE.MathUtils.clamp(vy * 0.65, -0.14, 0.30);
    } else if (wantsWheelie) {
      const speedShare = THREE.MathUtils.clamp((speed + 0.15) / 1.0, 0.72, 1);
      const wobble = Math.sin(this.time * 5.2) * 0.022;
      targetPitch = WHEELIE_MAX_PITCH * speedShare + wobble;
    } else if (wantsStoppie) {
      const speedShare = THREE.MathUtils.clamp((speed - 0.12) / 0.65, 0, 1);
      targetPitch = STOPPIE_MAX_PITCH * speedShare;
    }

    const pitchRate = airborne ? 9 : (wantsWheelie ? 7.5 : wantsStoppie ? 9.5 : 11);
    this.pitch = THREE.MathUtils.damp(this.pitch, targetPitch, pitchRate, safeDt);
    if (Math.abs(this.pitch) < 1e-4 && targetPitch === 0) this.pitch = 0;

    // Rhythmic side-to-side bike rock when standing and mashing the pedals.
    const rockAmp = this.stand * THREE.MathUtils.clamp(speed / 0.35, 0, 1) * (this.boosting ? 0.105 : 0.075);
    const targetRoll = Math.sin(crank) * rockAmp;
    this.roll = THREE.MathUtils.damp(this.roll, targetRoll, 14, safeDt);

    // Pivot offset: rear axle for wheelie (pitch > 0), front axle for stoppie (pitch < 0), 0 in air.
    let targetPivotSide = 0;
    if (!airborne) {
      if (this.pitch > 0.01) targetPivotSide = -1;
      else if (this.pitch < -0.01) targetPivotSide = 1;
    }
    this.pivotSide = airborne
      ? THREE.MathUtils.damp(this.pivotSide, 0, 16, safeDt)
      : targetPivotSide;

    let pivotOffsetX = 0;
    let pivotOffsetY = 0;
    if (!airborne && Math.abs(this.pitch) > 1e-4 && Math.abs(this.pivotSide) > 1e-3) {
      const axleX = this.pivotSide < 0 ? BICYCLE_WHEELS.rearAxleX : BICYCLE_WHEELS.frontAxleX;
      const off = BicycleTricks.axlePivotOffset(axleX, BICYCLE_WHEELS.radius, this.pitch);
      const blend = Math.abs(this.pivotSide);
      pivotOffsetX = off.x * blend;
      pivotOffsetY = off.y * blend;
    }

    // Rider hip offset in bike-local cells so standing clears the saddle, wheelie shifts weight back,
    // stoppie shifts weight forward over the bars, and bunny hop tucks/absorbs cleanly.
    const hipOffsetX =
      this.stand * 0.018
      - this.wheelie * 0.0015
      + this.stoppie * 0.015
      - this.airWeight * 0.002;
    const hipOffsetY =
      this.stand * 0.0075
      - this.wheelie * 0.001
      + this.stoppie * 0.0085
      + this.airWeight * 0.008
      - this.compress * 0.0055;

    return {
      pitch: this.pitch,
      roll: this.roll,
      pivotOffsetX,
      pivotOffsetY,
      jumpVy,
      topSpeedMult: this.boosting ? BOOST_TOP_SPEED_MULT : 1,
      accelMult: this.boosting ? BOOST_ACCEL_MULT : 1,
      stoppieBrake: wantsStoppie ? STOPPIE_BRAKE_DECEL : 0,
      pose: {
        stand: this.stand,
        wheelie: this.wheelie,
        stoppie: this.stoppie,
        airborne: this.airWeight,
        compress: this.compress,
      },
      hipOffsetX,
      hipOffsetY,
    };
  }
}
