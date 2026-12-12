import { CAR_SCALE } from '../CarScale.js';
import { approach, type ExploreInput } from './types.js';

/** A passenger car is about 4 m long; a two-lane street spans about 10 m. */
export const DRIVING_METRES_PER_CELL = 10;
export const CAR_WHEELBASE = 0.34 * CAR_SCALE;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export type DriveModel = 'pickup' | 'cheetah' | 'mini' | 'civic' | 'fiesta' | 'kansai' | 'kawasaki' | 'police' | 'fire' | 'taxi' | 'default';
interface Handling { topSpeed: number; acceleration: number; brake: number; handbrake: number; grip: number; steering: number }
const HANDLING: Record<DriveModel, Handling> = {
  pickup:   { topSpeed: 145, acceleration: 0.48, brake: 1.1, handbrake: 0.9, grip: 0.88, steering: 0.88 },
  cheetah:  { topSpeed: 280, acceleration: 0.88, brake: 1.45, handbrake: 1.15, grip: 1.12, steering: 1.08 },
  mini:     { topSpeed: 190, acceleration: 0.64, brake: 1.25, handbrake: 1.0, grip: 1.08, steering: 1.12 },
  civic:    { topSpeed: 205, acceleration: 0.68, brake: 1.25, handbrake: 1.0, grip: 1.0, steering: 1.0 },
  fiesta:   { topSpeed: 185, acceleration: 0.65, brake: 1.25, handbrake: 1.0, grip: 1.05, steering: 1.08 },
  kansai:   { topSpeed: 230, acceleration: 0.72, brake: 1.3, handbrake: 1.05, grip: 0.95, steering: 0.96 },
  kawasaki: { topSpeed: 300, acceleration: 1.0, brake: 1.55, handbrake: 1.2, grip: 1.18, steering: 1.16 },
  police:   { topSpeed: 220, acceleration: 0.78, brake: 1.4, handbrake: 1.1, grip: 1.02, steering: 1.0 },
  taxi:     { topSpeed: 200, acceleration: 0.6, brake: 1.2, handbrake: 0.95, grip: 0.95, steering: 0.94 },
  fire:     { topSpeed: 135, acceleration: 0.42, brake: 0.95, handbrake: 0.75, grip: 0.78, steering: 0.82 },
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
const BRAKING_GRIP = 1.6;
const SLIDING_GRIP = 0.85;
const GRASS_GRIP = 1.2;
/** Speed (cells/s) at which steering travel has halved: about 65 km/h. */
const STEER_FADE_SPEED = 1.8;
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
  /** Crash damage, 0..1: costs power and top speed, and bends the steering. */
  damage = 0;
  /** False once the tank is empty. */
  fuelled = true;

  private readonly handling: Handling;

  constructor(model: DriveModel = 'civic') {
    this.handling = HANDLING[model] ?? HANDLING.default;
  }

  reset(): void {
    this.steer = this.yawRate = this.slip = 0;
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

  step(dt: number, speed: number, input: ExploreInput, onRoad: boolean, roadMultiplier: number): number {
    // Out of fuel the engine is dead: the pedals can still brake, but not drive.
    if (!this.fuelled) input = { ...input, forward: input.forward && speed < 0, back: input.back && speed > 0 };
    // Streets let each vehicle reach a useful cruising speed; avenues and highways
    // progressively unlock its full top speed. Open ground counts as a street.
    const health = 1 - (1 - WRECKED_POWER) * this.damage;
    const roadLimit = (0.48 + 0.26 * Math.max(0, roadMultiplier)) * this.handling.topSpeed;
    const top = Math.min(this.handling.topSpeed, roadLimit) / 36 * health;
    const footBraking = (input.back && speed > 0) || (input.forward && speed < 0);
    const braking = input.action || footBraking;
    const kmh = Math.abs(speed) * 36;
    this.shiftTime = Math.max(0, this.shiftTime - dt);
    if (Math.abs(speed) < 0.05) { this.gear = 1; this.shiftTime = 0; }
    this.updateRpm(kmh);
    if (speed >= 0 && this.shiftTime === 0) {
      if (input.forward && this.gear < 6 && this.rpm > 5600) { this.gear++; this.shiftTime = 0.22; }
      else if (this.gear > 1 && this.rpm < 2100) { this.gear--; this.shiftTime = 0.22; }
      this.updateRpm(kmh);
    }
    // The foot brake acts on all wheels. Space locks the rear wheels and keeps
    // enough momentum for a controlled slide.
    if (braking || (input.forward && input.back)) speed = approach(speed, 0, (input.action ? this.handling.handbrake : this.handling.brake) * dt);
    else if (input.forward) {
      const revs = clamp((this.rpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
      const torque = 0.68 + 0.32 * Math.sin(Math.PI * revs);
      const power = this.shiftTime > 0 ? 0.08 : 1;
      speed += health * this.handling.acceleration * GEAR_FORCE[this.gear - 1] * torque * power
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
    const steerInput = Number(input.left) - Number(input.right) + WRECKED_PULL * this.damage;
    // Full parking lock, progressively less steering travel at road speeds.
    const lock = 0.58 * this.handling.steering / (1 + (Math.abs(speed) / STEER_FADE_SPEED) ** 2);
    this.steer = approach(this.steer, steerInput * lock, (steerInput ? 1.3 : 1.8) * this.handling.steering * dt);
    const beta = Math.atan(0.5 * Math.tan(this.steer));
    const sliding = onRoad && input.action && speed > 0.7;
    const grip = (onRoad ? (sliding ? SLIDING_GRIP : footBraking ? BRAKING_GRIP : ROAD_GRIP) : GRASS_GRIP) * this.handling.grip;
    const yawLimit = grip / Math.max(Math.abs(speed), 0.12);
    const roadYaw = clamp(speed * Math.cos(beta) * Math.tan(this.steer) / CAR_WHEELBASE, -yawLimit, yawLimit);
    const driftYaw = sliding ? steerInput * Math.min(0.42, speed * 0.14) : 0;
    const targetYaw = roadYaw + driftYaw;
    this.yawRate += (targetYaw - this.yawRate) * (1 - Math.exp(-dt * 7 * this.handling.steering));
    this.yawRate = clamp(this.yawRate, -yawLimit - Math.abs(driftYaw), yawLimit + Math.abs(driftYaw));
    // Travel direction keeps its momentum as the body rotates. With the rear
    // wheels locked it aligns slowly; releasing Space restores grip promptly.
    const alignRate = sliding ? 1.1 : onRoad ? 8 : 2.5;
    this.slip = clamp(this.slip - this.yawRate * dt * (sliding ? 0.9 : 0.3)
      + (beta - this.slip) * (1 - Math.exp(-dt * alignRate)), -0.55, 0.55);
    if (Math.abs(speed) < 0.002 && (braking || (!input.forward && !input.back))) speed = 0;
    if (speed === 0) this.yawRate = this.slip = 0;
    this.updateRpm(Math.abs(speed) * 36);
    return speed;
  }
}
