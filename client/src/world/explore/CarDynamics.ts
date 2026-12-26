import { CAR_SCALE } from '../CarScale.js';
import { approach, type ExploreInput } from './types.js';

/** A passenger car is about 4 m long; a two-lane street spans about 10 m. */
export const DRIVING_METRES_PER_CELL = 10;
export const CAR_WHEELBASE = 0.34 * CAR_SCALE;
/** Sportbike wheelbase (~0.62x sedan) for agile low-speed city turns and lane-splitting. */
export const MOTORCYCLE_WHEELBASE = CAR_WHEELBASE * 0.62;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export type DriveModel = 'pickup' | 'cheetah' | 'mini' | 'civic' | 'fiesta' | 'kansai' | 'kawasaki' | 'gigant' | 'police' | 'fire' | 'taxi' | 'tractor' | 'daf' | 'default';
interface Handling { topSpeed: number; acceleration: number; brake: number; handbrake: number; grip: number; steering: number }
const HANDLING: Record<DriveModel, Handling> = {
  pickup:   { topSpeed: 145, acceleration: 0.48, brake: 1.1, handbrake: 0.9, grip: 0.88, steering: 0.88 },
  cheetah:  { topSpeed: 280, acceleration: 0.88, brake: 1.45, handbrake: 1.15, grip: 1.12, steering: 1.08 },
  mini:     { topSpeed: 190, acceleration: 0.64, brake: 1.25, handbrake: 1.0, grip: 1.08, steering: 1.12 },
  civic:    { topSpeed: 205, acceleration: 0.68, brake: 1.25, handbrake: 1.0, grip: 1.0, steering: 1.0 },
  fiesta:   { topSpeed: 185, acceleration: 0.65, brake: 1.25, handbrake: 1.0, grip: 1.05, steering: 1.08 },
  kansai:   { topSpeed: 230, acceleration: 0.72, brake: 1.3, handbrake: 1.05, grip: 0.95, steering: 0.96 },
  gigant:   { topSpeed: 45, acceleration: 0.4, brake: 1.1, handbrake: 0.9, grip: 1.0, steering: 1.1 },
  kawasaki: { topSpeed: 300, acceleration: 1.0, brake: 1.55, handbrake: 1.2, grip: 1.18, steering: 1.16 },
  police:   { topSpeed: 220, acceleration: 0.78, brake: 1.4, handbrake: 1.1, grip: 1.02, steering: 1.0 },
  taxi:     { topSpeed: 200, acceleration: 0.6, brake: 1.2, handbrake: 0.95, grip: 0.95, steering: 0.94 },
  fire:     { topSpeed: 135, acceleration: 0.42, brake: 0.95, handbrake: 0.75, grip: 0.78, steering: 0.82 },
  // Geared for the field: slow, but its tall tyres hold on grass.
  tractor:  { topSpeed: 62, acceleration: 0.34, brake: 1.0, handbrake: 0.9, grip: 1.15, steering: 0.92 },
  // Articulated DAF XF tractor-trailer: strong diesel pull, nimble short-wheelbase cab steering lock.
  daf:      { topSpeed: 120, acceleration: 0.38, brake: 0.95, handbrake: 0.85, grip: 0.92, steering: 1.05 },
  default:  { topSpeed: 175, acceleration: 0.6, brake: 1.2, handbrake: 0.95, grip: 1.0, steering: 1.0 },
};
const GEAR_SPEED = [0.17, 0.3, 0.44, 0.61, 0.8, 1];
const GEAR_FORCE = [1.65, 1.4, 1.2, 1.04, 0.9, 0.78];
/** Reverse gear: about 40 km/h. */
const REVERSE_TOP = 1.1;
const REVERSE_FORCE = 0.85;
/**
 * Cornering grip, in cells/s² of sideways acceleration. Arcade-strong, so a
 * city corner can be taken at 60-80 km/h and a sweeping bend at 100+; at top
 * speed the car still needs a wide arc. Grass is as fast but looser.
 */
const ROAD_GRIP = 1.9;
/** Braking loads the front tyres: trail-braking tightens the line instead of widening it. */
const BRAKING_GRIP = 2.05;
const SLIDING_GRIP = 0.85;
const GRASS_GRIP = 1.2;
/** Full key input asks for this share of the available grip, so a held key corners hard without scrubbing. */
const STEER_GRIP_SHARE = 0.95;
/** Seconds for the steering to wind on fully: quick when parking, calmer at speed. */
const STEER_IN_TIME = 0.15;
const STEER_IN_PER_SPEED = 0.05;
/** Seconds to unwind or swap sides: always quicker than winding on. */
const STEER_OUT_TIME = 0.1;
const STEER_OUT_PER_SPEED = 0.025;
/**
 * A steering key winds on with how long it is held: a tap asks for this share
 * of the lock, a hold the whole of it after STEER_RAMP (+ per cell/s) seconds.
 */
const STEER_TAP = 0.3;
const STEER_RAMP = 0.12;
const STEER_RAMP_PER_SPEED = 0.14;
/**
 * Corner assist: with a turn held on the throttle, the car eases down to a
 * speed it can take a city corner at (cells/s, about 40 km/h), at this rate (cells/s²).
 */
const CORNER_SPEED = 1.1;
const CORNER_EASE = 0.8;
/** Share of the steering ramp past which a held key counts as a turn, not a lane change. */
const CORNER_HOLD = 0.6;
/** Seconds for the pedals to build to full: removes the on/off lurch of keys. */
const THROTTLE_TIME = 0.12;
const BRAKE_TIME = 0.05;
/** Below this speed (cells/s) the brakes ease off a little so the car settles instead of jerking to a stop. */
const BRAKE_SETTLE_SPEED = 0.35;
/** Arcade foot-brake bite: about 2.2 g at full pedal on a street car, so it stops where you mean it to. */
const BRAKE_BITE = 1.75;
/** At a crawl under the foot brake (cells/s, about 1.5 km/h) the car is simply stopped. */
const BRAKE_STOP_SPEED = 0.04;
/** Seconds a car braked to a stop stays put with the key still held, before reverse (or drive) takes over. */
const BRAKE_HOLD = 0.5;
/** Power kept through a gearshift, and how long a shift takes. */
const SHIFT_POWER = 0.5;
const SHIFT_TIME = 0.14;
/** A wrecked car keeps this share of its power and top speed, and pulls to one side. */
const WRECKED_POWER = 0.45;
const WRECKED_PULL = 0.08;
const IDLE_RPM = 850;
const REDLINE_RPM = 6500;

/** Automatic six-speed drivetrain with steering inertia and tyre-limited cornering.
 * Distances and speeds are in cells; 1 cell/s is 36 km/h.
 */
export class CarDynamics {
  steer = 0;
  yawRate = 0;
  slip = 0;
  gear = 1;
  rpm = IDLE_RPM;
  private shiftTime = 0;
  /** Pedal positions, 0..1, eased from the on/off keys. */
  private throttle = 0;
  private brake = 0;
  /** Seconds left holding the car where the foot brake stopped it; 0 once the key is let go. */
  private brakeHold = 0;
  /** Whether that stop was braking forward motion with the back key (else reverse with the forward key). */
  private holdingBack = true;
  /** Which way a steering key is held (1 left, -1 right) and for how long. */
  private steerSide = 0;
  private steerHeld = 0;
  /** Crash damage, 0..1: costs power and top speed, and bends the steering. */
  damage = 0;
  /** False once the tank is empty. */
  fuelled = true;

  readonly model: DriveModel;
  private readonly handling: Handling;

  constructor(model: DriveModel = 'civic') {
    this.model = model;
    this.handling = HANDLING[model] ?? HANDLING.default;
  }

  reset(): void {
    this.steer = this.yawRate = this.slip = 0;
    this.throttle = this.brake = this.brakeHold = 0;
    this.steerSide = this.steerHeld = 0;
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.shiftTime = 0;
  }

  /** Stopped dead by a wall: no turning or sliding, but the wheels keep their lock and the pedals their travel. */
  stopDead(): void {
    this.yawRate = this.slip = 0;
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.shiftTime = 0;
  }

  /** Match the transmission to a traffic car's speed when taking control. */
  synchronize(speed: number): void {
    const kmh = Math.abs(speed) * 36;
    this.gear = 1;
    while (this.gear < 6 && kmh > this.handling.topSpeed * GEAR_SPEED[this.gear - 1] * 0.86) this.gear++;
    this.shiftTime = 0;
    this.updateRpm(kmh);
  }

  private updateRpm(kmh: number): void {
    const gearMax = this.handling.topSpeed * GEAR_SPEED[this.gear - 1];
    this.rpm = Math.round(clamp(IDLE_RPM + kmh / gearMax * (REDLINE_RPM - IDLE_RPM), IDLE_RPM, REDLINE_RPM));
  }

  step(
    dt: number,
    speed: number,
    input: ExploreInput,
    onRoad: boolean,
    roadMultiplier: number,
    boost?: { topSpeed?: number; accel?: number },
  ): number {
    // Out of fuel the engine is dead: the pedals can still brake, but not drive.
    if (!this.fuelled) input = { ...input, forward: input.forward && speed < 0, back: input.back && speed > 0 };
    // Streets let each vehicle reach a useful cruising speed; avenues and highways
    // progressively unlock its full top speed. Open ground counts as a street.
    const topMult = boost?.topSpeed ?? 1;
    const accelMult = boost?.accel ?? 1;
    const health = 1 - (1 - WRECKED_POWER) * this.damage;
    const roadLimit = (0.48 + 0.26 * Math.max(0, roadMultiplier)) * this.handling.topSpeed;
    const top = Math.min(this.handling.topSpeed, roadLimit) * topMult / 36 * health;
    // Braked to a stop: stay stopped while the key is held a moment longer, rather than rolling straight back.
    if (this.brakeHold > 0) {
      const holding = speed === 0 && (this.holdingBack ? input.back : input.forward) && !(input.forward && input.back);
      this.brakeHold = holding ? Math.max(0, this.brakeHold - dt) : 0;
      if (holding) input = { ...input, forward: false, back: false };
    }
    const footBraking = (input.back && speed > 0) || (input.forward && speed < 0);
    const braking = input.action || footBraking;
    const kmh = Math.abs(speed) * 36;
    this.shiftTime = Math.max(0, this.shiftTime - dt);
    if (Math.abs(speed) < 0.05) { this.gear = 1; this.shiftTime = 0; }
    this.updateRpm(kmh);
    // Downshifts while braking or coasting are rev-matched: only upshifts under power cut drive.
    if (speed >= 0 && this.shiftTime === 0) {
      if (input.forward && this.gear < 6 && this.rpm > 5600) { this.gear++; this.shiftTime = SHIFT_TIME; }
      else if (this.gear > 1 && this.rpm < 2100) this.gear--;
      this.updateRpm(kmh);
    }
    const pressing = braking || (input.forward && input.back);
    const key = Number(input.left) - Number(input.right);
    this.steerHeld = key && key === this.steerSide ? this.steerHeld + dt : 0;
    this.steerSide = key;
    const ramp = Math.min(1, this.steerHeld / (STEER_RAMP + STEER_RAMP_PER_SPEED * Math.abs(speed)));
    const wind = STEER_TAP + (1 - STEER_TAP) * ramp * ramp * (3 - 2 * ramp);
    // Holding a turn on the throttle lifts off, easing the car to a speed the corner can be taken at.
    const cornering = key !== 0 && input.forward && !pressing && ramp > CORNER_HOLD && speed > CORNER_SPEED;
    this.brake = approach(this.brake, pressing ? 1 : 0, dt / BRAKE_TIME);
    this.throttle = approach(this.throttle, input.forward && !pressing && !cornering ? 1 : 0, dt / THROTTLE_TIME);
    const isMotorcycle = this.model === 'kawasaki';
    const isSportRwd = this.model === 'cheetah' || this.model === 'kansai';
    const isFourWheel = !isMotorcycle && this.model !== 'gigant';
    const activeSlide = onRoad && input.action && speed > 0.7 && (key !== 0 || Math.abs(this.slip) > 0.08);
    // The foot brake acts on all wheels. Space locks the rear wheels and keeps
    // enough momentum for a controlled slide; while actively drifting around a
    // corner, reduce speed scrubbing so power slides carry smoothly.
    if (pressing) {
      const settle = 0.8 + 0.2 * Math.min(1, Math.abs(speed) / BRAKE_SETTLE_SPEED);
      const before = speed;
      const handbrakeRate = input.action
        ? this.handling.handbrake * (activeSlide ? (isMotorcycle ? 0.62 : 0.55) : 1)
        : this.handling.brake * BRAKE_BITE;
      speed = approach(speed, 0, handbrakeRate * this.brake * settle * dt);
      if (footBraking && Math.abs(speed) < BRAKE_STOP_SPEED) speed = 0;
      if (footBraking && speed === 0 && before !== 0) {
        this.brakeHold = BRAKE_HOLD;
        this.holdingBack = before > 0;
      }
    }
    else if (cornering) speed = approach(speed, CORNER_SPEED, CORNER_EASE * dt);
    else if (input.forward) {
      const revs = clamp((this.rpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
      const torque = 0.68 + 0.32 * Math.sin(Math.PI * revs);
      const power = this.shiftTime > 0 ? SHIFT_POWER : 1;
      speed += health * this.handling.acceleration * accelMult * GEAR_FORCE[this.gear - 1] * torque * power * this.throttle
        * Math.max(0, 1 - (speed / top) ** 2) * dt;
      speed = Math.max(0, speed - (0.012 + 0.004 * speed * speed) * dt);
    }
    else if (input.back) {
      // Reverse pulls like first gear, tapering off towards its own top speed.
      const reverseTop = Math.min(top, REVERSE_TOP);
      speed -= health * this.handling.acceleration * GEAR_FORCE[0] * REVERSE_FORCE
        * Math.max(0, 1 - (speed / reverseTop) ** 2) * dt;
      speed = Math.max(speed, -reverseTop);
    }
    else speed = approach(speed, 0, (0.025 + 0.018 * speed * speed) * dt);
    if (speed > top) speed = approach(speed, top, 0.12 * dt);

    // A bent track rod pulls a damaged car to the left.
    const steerInput = key * wind + WRECKED_PULL * this.damage;
    const sliding = onRoad && input.action && speed > 0.7;
    const wheelbase = isMotorcycle ? MOTORCYCLE_WHEELBASE : CAR_WHEELBASE;
    const grip = (onRoad ? (sliding ? SLIDING_GRIP : footBraking ? BRAKING_GRIP : ROAD_GRIP) : GRASS_GRIP) * this.handling.grip;
    // Full parking lock at low speed; at road speed a held key asks for just
    // under the tyres' grip, so steering stays progressive instead of snapping
    // to the grip limit, and corrections are proportional to how long a key is held.
    const v = Math.abs(speed);
    const gripLock = Math.atan(STEER_GRIP_SHARE * (sliding ? ROAD_GRIP * this.handling.grip : grip) * wheelbase / Math.max(v * v, 1e-4));
    const lock = Math.min(0.58 * this.handling.steering, gripLock);
    const target = steerInput * lock;
    // The rack moves in a fixed time across its useful range: snappy when
    // parking, calmer at speed, and always quicker to unwind or counter-steer.
    const unwinding = Math.abs(target) < Math.abs(this.steer) || target * this.steer < 0;
    const motoFlick = isMotorcycle && unwinding ? 0.85 : 1;
    const time = (unwinding ? STEER_OUT_TIME + STEER_OUT_PER_SPEED * v : STEER_IN_TIME + STEER_IN_PER_SPEED * v) * motoFlick;
    this.steer = approach(this.steer, target, Math.max(lock, Math.abs(this.steer)) / (time / this.handling.steering) * dt);
    const beta = Math.atan(0.5 * Math.tan(this.steer));
    const yawLimit = grip / Math.max(Math.abs(speed), 0.12);
    const roadYaw = clamp(speed * Math.cos(beta) * Math.tan(this.steer) / wheelbase, -yawLimit, yawLimit);

    // Counter-steer detection: turning left gives yawRate > 0 and slip < 0, so steering
    // opposite the slip (steerInput * slip > 0) catches and stabilizes a slide.
    const counterSteering = steerInput * this.slip > 0 && Math.abs(this.slip) > 0.04;
    let driftYaw = 0;
    if (sliding) {
      if (counterSteering) {
        // Holding opposite lock stabilizes the drift angle smoothly instead of spinning out.
        driftYaw = -Math.sign(this.slip) * Math.min(0.18, Math.abs(this.slip) * 0.45);
      } else if (isMotorcycle) {
        // Subtle, always-recoverable rear-wheel step-out under rear brake at lean.
        driftYaw = steerInput * Math.min(0.28, speed * 0.10);
      } else {
        const cap = isSportRwd ? 0.56 : 0.46;
        const gain = isSportRwd ? 0.19 : 0.155;
        driftYaw = steerInput * Math.min(cap, speed * gain);
      }
    } else if (isSportRwd && onRoad && input.forward && !pressing && key !== 0 && speed > 1.1 && !counterSteering) {
      // Subtle throttle-on oversteer for high-power RWD sports cars (cheetah, kansai) mid-corner.
      driftYaw = steerInput * Math.min(0.16, (speed - 1.1) * 0.075);
    }

    const targetYaw = roadYaw + driftYaw;
    const yawResponsiveness = (isFourWheel && counterSteering) ? 12 * this.handling.steering : 9 * this.handling.steering;
    this.yawRate += (targetYaw - this.yawRate) * (1 - Math.exp(-dt * yawResponsiveness));
    this.yawRate = clamp(this.yawRate, -yawLimit - Math.abs(driftYaw), yawLimit + Math.abs(driftYaw));
    // Travel direction keeps its momentum as the body rotates. With the rear
    // wheels locked it aligns slowly; counter-steering holds a clean drift arc,
    // and releasing Space restores grip promptly.
    const alignRate = sliding
      ? (counterSteering ? 1.85 : 1.05)
      : counterSteering ? 11 : (onRoad ? 8 : 2.5);
    const yawSlipFactor = sliding ? (counterSteering ? 0.45 : (isMotorcycle ? 0.65 : 0.9)) : 0.3;
    // Subtle rear tire step-out under hard throttle mid-corner:
    // - High-power RWD sports cars (cheetah, kansai) kick the tail out progressively
    // - Kawasaki motorcycle steps out slightly at deep cornering load
    let powerSlip = 0;
    if (isSportRwd && onRoad && input.forward && !pressing && key !== 0 && speed > 1.1 && !counterSteering) {
      powerSlip = -Math.sign(this.yawRate || steerInput) * Math.min(0.55, 0.24 + (speed - 1.1) * 0.22) * dt;
    } else if (isMotorcycle && onRoad && input.forward && !pressing && key !== 0 && speed > 1.8 && Math.abs(this.yawRate * speed) > 1.35) {
      powerSlip = -Math.sign(this.yawRate) * 0.055 * dt;
    }
    const maxSlip = isMotorcycle ? 0.38 : 0.58;
    this.slip = clamp(this.slip - this.yawRate * dt * yawSlipFactor + powerSlip
      + (beta - this.slip) * (1 - Math.exp(-dt * alignRate)), -maxSlip, maxSlip);
    if (Math.abs(speed) < 0.002 && (braking || (!input.forward && !input.back))) speed = 0;
    if (speed === 0) this.yawRate = this.slip = 0;
    this.updateRpm(Math.abs(speed) * 36);
    return speed;
  }
}
