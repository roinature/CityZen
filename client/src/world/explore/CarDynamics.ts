import { CAR_SCALE } from '../CarScale.js';
import type { TripoRoadVehicleId } from '../TripoVehicles.js';
import { approach, steerOf, type ExploreInput } from './types.js';

/** A passenger car is about 4 m long; a two-lane street spans about 10 m. */
export const DRIVING_METRES_PER_CELL = 10;
export const CAR_WHEELBASE = 0.34 * CAR_SCALE;
/** Sportbike wheelbase (~0.62x sedan) for agile low-speed city turns and lane-splitting. */
export const MOTORCYCLE_WHEELBASE = CAR_WHEELBASE * 0.62;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export type DriveModel = 'pickup' | 'cheetah' | 'mini' | 'civic' | 'fiesta' | 'kansai' | 'kawasaki' | 'ridgeback' | 'longhaul' | 'gigant' | 'police' | 'fire' | 'taxi' | 'tractor' | 'daf' | 'bus' | 'battle-tank' | 'half-track' | 'lorry' | 'ambulance' | TripoRoadVehicleId | 'default';
interface Handling { topSpeed: number; acceleration: number; brake: number; handbrake: number; grip: number; steering: number }
const HANDLING: Record<DriveModel, Handling> = {
  'adventure-motorcycle': { topSpeed: 210, acceleration: .85, brake: 1.4, handbrake: 1.1, grip: 1.15, steering: 1.1 },
  'ducati-motorcycle': { topSpeed: 290, acceleration: 1, brake: 1.55, handbrake: 1.2, grip: 1.18, steering: 1.16 },
  'race-car': { topSpeed: 300, acceleration: .95, brake: 1.55, handbrake: 1.15, grip: 1.2, steering: 1.12 },
  'sports-car': { topSpeed: 280, acceleration: .88, brake: 1.45, handbrake: 1.15, grip: 1.12, steering: 1.08 },
  'police-station-wagon': { topSpeed: 220, acceleration: .78, brake: 1.4, handbrake: 1.1, grip: 1.02, steering: 1 },
  'haunted-carriage': { topSpeed: 45, acceleration: .25, brake: .8, handbrake: .85, grip: .85, steering: .8 },
  'cafe-racer': { topSpeed: 200, acceleration: .85, brake: 1.4, handbrake: 1.1, grip: 1.12, steering: 1.12 },
  'fifties-coupe': { topSpeed: 150, acceleration: .5, brake: 1.05, handbrake: .9, grip: .88, steering: .9 },
  'drag-muscle-car': { topSpeed: 265, acceleration: .95, brake: 1.3, handbrake: 1.1, grip: .98, steering: .94 },
  'tailfin-coupe': { topSpeed: 185, acceleration: .55, brake: 1.05, handbrake: .9, grip: .84, steering: .84 },
  'lead-sled': { topSpeed: 165, acceleration: .55, brake: 1.1, handbrake: .9, grip: .88, steering: .88 },
  'hot-rod-coupe': { topSpeed: 230, acceleration: .86, brake: 1.3, handbrake: 1.1, grip: 1, steering: .98 },
  'six-wheel-camper': { topSpeed: 140, acceleration: .42, brake: .95, handbrake: .8, grip: .82, steering: .8 },
  'bubble-car': { topSpeed: 85, acceleration: .34, brake: 1, handbrake: .9, grip: .95, steering: 1.2 },
  'eighties-hatchback': { topSpeed: 170, acceleration: .6, brake: 1.2, handbrake: 1, grip: 1.03, steering: 1.08 },
  'ecto-1': { topSpeed: 170, acceleration: .52, brake: 1.05, handbrake: .85, grip: .84, steering: .82 },
  'military-jeep': { topSpeed: 110, acceleration: .48, brake: 1.1, handbrake: .95, grip: 1.02, steering: 1 },
  'wasteland-racer': { topSpeed: 250, acceleration: .9, brake: 1.3, handbrake: 1.1, grip: 1.02, steering: .98 },
  'rusty-muscle-car': { topSpeed: 215, acceleration: .8, brake: 1.15, handbrake: 1, grip: .92, steering: .92 },
  'vintage-saloon': { topSpeed: 142, acceleration: .48, brake: 1.05, handbrake: .95, grip: .92, steering: 1 },
  'tin-snail': { topSpeed: 115, acceleration: .38, brake: 1.05, handbrake: .95, grip: .92, steering: 1.04 },
  'brass-era-tourer': { topSpeed: 75, acceleration: .3, brake: .8, handbrake: .8, grip: .82, steering: .92 },
  'seventies-station-wagon': { topSpeed: 175, acceleration: .55, brake: 1.05, handbrake: .9, grip: .86, steering: .86 },
  'white-pickup': { topSpeed: 155, acceleration: .52, brake: 1.1, handbrake: .9, grip: .9, steering: .92 },
  'off-road-pickup': { topSpeed: 150, acceleration: .55, brake: 1.1, handbrake: .9, grip: 1.05, steering: .95 },
  'abrams-tank': { topSpeed: 67, acceleration: .22, brake: 1, handbrake: 1, grip: 1.1, steering: .8 },
  pickup:   { topSpeed: 145, acceleration: 0.48, brake: 1.1, handbrake: 0.9, grip: 0.88, steering: 0.88 },
  cheetah:  { topSpeed: 280, acceleration: 0.88, brake: 1.45, handbrake: 1.15, grip: 1.12, steering: 1.08 },
  mini:     { topSpeed: 190, acceleration: 0.64, brake: 1.25, handbrake: 1.0, grip: 1.08, steering: 1.12 },
  civic:    { topSpeed: 205, acceleration: 0.68, brake: 1.25, handbrake: 1.0, grip: 1.0, steering: 1.0 },
  fiesta:   { topSpeed: 185, acceleration: 0.65, brake: 1.25, handbrake: 1.0, grip: 1.05, steering: 1.08 },
  kansai:   { topSpeed: 230, acceleration: 0.72, brake: 1.3, handbrake: 1.05, grip: 0.95, steering: 0.96 },
  gigant:   { topSpeed: 45, acceleration: 0.4, brake: 1.1, handbrake: 0.9, grip: 1.0, steering: 1.1 },
  kawasaki: { topSpeed: 300, acceleration: 1.0, brake: 1.55, handbrake: 1.2, grip: 1.18, steering: 1.16 },
  // Heavy, long and low: strong off the line, slower to tip in than the sportbike.
  ridgeback: { topSpeed: 190, acceleration: 0.78, brake: 1.3, handbrake: 1.05, grip: 1.06, steering: 1.04 },
  // Heavier still under its fairing and panniers, with the bigger engine to pull them.
  longhaul: { topSpeed: 185, acceleration: 0.8, brake: 1.3, handbrake: 1.05, grip: 1.04, steering: 1.0 },
  police:   { topSpeed: 220, acceleration: 0.78, brake: 1.4, handbrake: 1.1, grip: 1.02, steering: 1.0 },
  taxi:     { topSpeed: 200, acceleration: 0.6, brake: 1.2, handbrake: 0.95, grip: 0.95, steering: 0.94 },
  fire:     { topSpeed: 135, acceleration: 0.42, brake: 0.95, handbrake: 0.75, grip: 0.78, steering: 0.82 },
  // Geared for the field: slow, but its tall tyres hold on grass.
  tractor:  { topSpeed: 62, acceleration: 0.34, brake: 1.0, handbrake: 0.9, grip: 1.15, steering: 0.92 },
  // Articulated DAF XF tractor-trailer: strong diesel pull, nimble short-wheelbase cab steering lock.
  daf:      { topSpeed: 120, acceleration: 0.38, brake: 0.95, handbrake: 0.85, grip: 0.92, steering: 1.05 },
  bus:      { topSpeed: 95, acceleration: 0.3, brake: 0.95, handbrake: 0.75, grip: 0.82, steering: 0.72 },
  // Wartime armour: some thirty tonnes behind a few hundred horsepower.
  'battle-tank': { topSpeed: 42, acceleration: 0.16, brake: 0.9, handbrake: 0.9, grip: 1.05, steering: 0.75 },
  'half-track': { topSpeed: 70, acceleration: 0.26, brake: 0.9, handbrake: 0.8, grip: 1.0, steering: 0.78 },
  lorry:    { topSpeed: 100, acceleration: 0.32, brake: 0.95, handbrake: 0.78, grip: 0.82, steering: 0.8 },
  ambulance: { topSpeed: 150, acceleration: 0.5, brake: 1.1, handbrake: 0.85, grip: 0.86, steering: 0.88 },
  default:  { topSpeed: 175, acceleration: 0.6, brake: 1.2, handbrake: 0.95, grip: 1.0, steering: 1.0 },
};
/** Vehicles without steered wheels. */
const TRACKED: ReadonlySet<DriveModel> = new Set<DriveModel>(['abrams-tank', 'battle-tank']);
/** Steered by its tracks: how fast it turns on the spot (rad/s), and how much slower per cell/s of speed. */
const TRACK_TURN = 1.1;
const TRACK_TURN_FADE = 0.7;
const TRACK_RESPONSE = 7;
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
/** How far over the steering must be for that; a key always is. */
const CORNER_STEER = 0.6;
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
/** Sportbike (Kawasaki ZX-10R) inline-4 rev range and quickshifter cadence. */
const MOTO_REVS: Partial<Record<DriveModel, { idle: number; redline: number }>> = {
  kawasaki: { idle: 1250, redline: 13500 },
  'adventure-motorcycle': { idle: 1100, redline: 10000 },
  'ducati-motorcycle': { idle: 1250, redline: 14000 },
  'cafe-racer': { idle: 1150, redline: 10500 },
  // A big V-twin: a slow idle and an early redline.
  ridgeback: { idle: 900, redline: 5800 },
  longhaul: { idle: 850, redline: 5600 },
};
const MOTO_SHIFT_TIME = 0.095;
const MOTO_SHIFT_POWER = 0.38;
/** Effective lateral gravity (cells/s²) coupling lean angle to turn rate: a_lat = G * tan(lean). */
const MOTO_ROAD_G = 1.85;
const MOTO_GRASS_G = 0.95;
/** Extra bite of a leaned bike at town speeds, fading as speed builds so it stays calm on the open road. */
const MOTO_AGILITY = 1.6;
const MOTO_AGILITY_FADE = 2.4;
/** How much harder than a car's a bike's tyres hold a corner at town speeds. */
const MOTO_GRIP = 1.6;
/** A turn held on the throttle eases a bike down to this (cells/s, about 49 km/h); tucked in, it keeps its speed. */
const MOTO_CORNER_SPEED = 1.35;
/** Where the gearbox changes up and down, as shares of the redline. */
const MOTO_UPSHIFT = 0.904;
const MOTO_DOWNSHIFT = 0.356;
/** Maximum physical lean angle on asphalt (~48°) vs off-road grass/dirt (~25°). */
const MOTO_MAX_LEAN_ROAD = 0.84;
const MOTO_MAX_LEAN_GRASS = 0.44;

/** Automatic six-speed drivetrain with steering inertia and tyre-limited cornering.
 * Distances and speeds are in cells; 1 cell/s is 36 km/h.
 */
export class CarDynamics {
  steer = 0;
  yawRate = 0;
  slip = 0;
  /** Physical motorcycle cornering lean angle in radians (negative = left, positive = right); 0 for cars. */
  lean = 0;
  /** Brief quickshifter pitch pulse on sportbike upshifts (0..1). */
  shiftPulse = 0;
  /** Active engine braking intensity (0..1) when coasting off-throttle on the motorcycle. */
  engineBraking = 0;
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
    this.rpm = this.idleRpm();
  }

  private idleRpm(): number {
    return MOTO_REVS[this.model]?.idle ?? IDLE_RPM;
  }

  private redlineRpm(): number {
    return MOTO_REVS[this.model]?.redline ?? REDLINE_RPM;
  }

  reset(): void {
    this.steer = this.yawRate = this.slip = this.lean = 0;
    this.shiftPulse = this.engineBraking = 0;
    this.throttle = this.brake = this.brakeHold = 0;
    this.steerSide = this.steerHeld = 0;
    this.gear = 1;
    this.rpm = this.idleRpm();
    this.shiftTime = 0;
  }

  /** Stopped dead by a wall: no turning or sliding, but the wheels keep their lock and the pedals their travel. */
  stopDead(): void {
    this.yawRate = this.slip = this.lean = 0;
    this.shiftPulse = this.engineBraking = 0;
    this.gear = 1;
    this.rpm = this.idleRpm();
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
    const idle = this.idleRpm();
    const redline = this.redlineRpm();
    const gearMax = this.handling.topSpeed * GEAR_SPEED[this.gear - 1];
    this.rpm = Math.round(clamp(idle + kmh / gearMax * (redline - idle), idle, redline));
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
    if (MOTO_REVS[this.model]) {
      return this.stepMotorcycle(dt, speed, input, onRoad, roadMultiplier, boost);
    }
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
    const key = steerOf(input);
    const side = Math.sign(key);
    this.steerHeld = side && side === this.steerSide ? this.steerHeld + dt : 0;
    this.steerSide = side;
    const ramp = Math.min(1, this.steerHeld / (STEER_RAMP + STEER_RAMP_PER_SPEED * Math.abs(speed)));
    // A stick is wound on by the thumb itself.
    const wind = input.steer !== undefined ? 1 : STEER_TAP + (1 - STEER_TAP) * ramp * ramp * (3 - 2 * ramp);
    // Holding a turn on the throttle lifts off, easing the car to a speed the corner can be taken at.
    const cornering = Math.abs(key) > CORNER_STEER && input.forward && !pressing && ramp > CORNER_HOLD && speed > CORNER_SPEED;
    this.brake = approach(this.brake, pressing ? 1 : 0, dt / BRAKE_TIME);
    this.throttle = approach(this.throttle, input.forward && !pressing && !cornering ? 1 : 0, dt / THROTTLE_TIME);
    const isSportRwd = this.model === 'cheetah' || this.model === 'kansai';
    const isFourWheel = this.model !== 'gigant';
    const activeSlide = onRoad && input.action && speed > 0.7 && (key !== 0 || Math.abs(this.slip) > 0.08);
    // The foot brake acts on all wheels. Space locks the rear wheels and keeps
    // enough momentum for a controlled slide; while actively drifting around a
    // corner, reduce speed scrubbing so power slides carry smoothly.
    if (pressing) {
      const settle = 0.8 + 0.2 * Math.min(1, Math.abs(speed) / BRAKE_SETTLE_SPEED);
      const before = speed;
      const handbrakeRate = input.action
        ? this.handling.handbrake * (activeSlide ? 0.55 : 1)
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
    const wheelbase = CAR_WHEELBASE;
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
    const time = unwinding ? STEER_OUT_TIME + STEER_OUT_PER_SPEED * v : STEER_IN_TIME + STEER_IN_PER_SPEED * v;
    this.steer = approach(this.steer, target, Math.max(lock, Math.abs(this.steer)) / (time / this.handling.steering) * dt);
    if (TRACKED.has(this.model)) {
      // One track runs faster than the other, or against it when stopped: it turns left or right whichever way it rolls.
      if (v < 0.002 && (braking || (!input.forward && !input.back))) speed = 0;
      const turn = this.fuelled ? steerInput * Math.min(TRACK_TURN / (1 + TRACK_TURN_FADE * v), grip / Math.max(v, 0.12)) : 0;
      this.yawRate += (turn - this.yawRate) * (1 - Math.exp(-dt * TRACK_RESPONSE));
      if (!turn && Math.abs(this.yawRate) < 0.01) this.yawRate = 0;
      this.slip = 0;
      this.updateRpm(v * 36);
      return speed;
    }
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
    const yawSlipFactor = sliding ? (counterSteering ? 0.45 : 0.9) : 0.3;
    // Subtle rear tire step-out under hard throttle mid-corner for high-power RWD sports cars (cheetah, kansai).
    const powerSlip = (isSportRwd && onRoad && input.forward && !pressing && key !== 0 && speed > 1.1 && !counterSteering)
      ? -Math.sign(this.yawRate || steerInput) * Math.min(0.55, 0.24 + (speed - 1.1) * 0.22) * dt
      : 0;
    const maxSlip = 0.58;
    this.slip = clamp(this.slip - this.yawRate * dt * yawSlipFactor + powerSlip
      + (beta - this.slip) * (1 - Math.exp(-dt * alignRate)), -maxSlip, maxSlip);
    if (Math.abs(speed) < 0.002 && (braking || (!input.forward && !input.back))) speed = 0;
    if (speed === 0) this.yawRate = this.slip = 0;
    this.updateRpm(Math.abs(speed) * 36);
    return speed;
  }

  /**
   * Dedicated sportbike dynamics for the Kawasaki Ninja ZX-10R:
   * - Low-speed nimble fork steering (< ~27 km/h) blending smoothly into lean-driven carving at road speed
   * - Inline-4 6-speed powerband, punchy quickshifter cadence, and real off-throttle engine braking
   * - Friction-circle coupling between lean angle, acceleration traction, and trail braking (with mild stand-up torque)
   * - Crisp asphalt grip vs noticeably looser off-road grass/dirt traction & reduced max lean
   */
  private stepMotorcycle(
    dt: number,
    speed: number,
    input: ExploreInput,
    onRoad: boolean,
    roadMultiplier: number,
    boost?: { topSpeed?: number; accel?: number },
  ): number {
    const topMult = boost?.topSpeed ?? 1;
    const accelMult = boost?.accel ?? 1;
    const health = 1 - (1 - WRECKED_POWER) * this.damage;
    const roadLimit = (0.48 + 0.26 * Math.max(0, roadMultiplier)) * this.handling.topSpeed;
    const offRoadCap = onRoad ? 1 : 0.72;
    const top = Math.min(this.handling.topSpeed, roadLimit) * topMult * offRoadCap / 36 * health;

    // Brake hold at a stop before reverse/walk-back engages.
    if (this.brakeHold > 0) {
      const holding = speed === 0 && (this.holdingBack ? input.back : input.forward) && !(input.forward && input.back);
      this.brakeHold = holding ? Math.max(0, this.brakeHold - dt) : 0;
      if (holding) input = { ...input, forward: false, back: false };
    }

    const footBraking = (input.back && speed > 0) || (input.forward && speed < 0);
    const rearBraking = input.action && speed > 0.05;
    const braking = rearBraking || footBraking;
    const kmh = Math.abs(speed) * 36;

    // 6-speed inline-4 quickshifter & rev-matched downshifts.
    this.shiftTime = Math.max(0, this.shiftTime - dt);
    this.shiftPulse = Math.max(0, this.shiftPulse - dt * 5.5);
    if (Math.abs(speed) < 0.05) { this.gear = 1; this.shiftTime = 0; }
    this.updateRpm(kmh);
    if (speed >= 0 && this.shiftTime === 0) {
      if (input.forward && this.gear < 6 && this.rpm > MOTO_UPSHIFT * this.redlineRpm()) {
        this.gear++;
        this.shiftTime = MOTO_SHIFT_TIME;
        this.shiftPulse = 1;
      } else if (this.gear > 1 && this.rpm < MOTO_DOWNSHIFT * this.redlineRpm()) {
        this.gear--;
      }
      this.updateRpm(kmh);
    }

    const pressing = braking || (input.forward && input.back);
    const key = steerOf(input);
    const side = Math.sign(key);
    this.steerHeld = side && side === this.steerSide ? this.steerHeld + dt : 0;
    this.steerSide = side;

    // A tap only nudges the bike over; holding the key winds the turn on in full.
    const ramp = Math.min(1, this.steerHeld / (0.13 + 0.11 * Math.abs(speed)));
    const wind = input.steer !== undefined ? 1 : 0.28 + 0.72 * ramp * ramp * (3 - 2 * ramp);
    const steerInput = clamp(key * wind + WRECKED_PULL * this.damage, -1, 1);

    this.brake = approach(this.brake, pressing ? 1 : 0, dt / 0.065);
    const cornering = onRoad && input.forward && !pressing && Math.abs(key) > CORNER_STEER && ramp >= CORNER_HOLD && topMult <= 1.02 && speed > MOTO_CORNER_SPEED;
    this.throttle = approach(this.throttle, input.forward && !pressing && !cornering ? 1 : 0, dt / 0.10);

    // Friction circle: tire grip is shared between cornering lean and longitudinal drive/braking.
    const maxLean = onRoad ? MOTO_MAX_LEAN_ROAD : MOTO_MAX_LEAN_GRASS;
    const leanRatio = clamp(Math.abs(this.lean) / MOTO_MAX_LEAN_ROAD, 0, 1);
    const driveTraction = Math.sqrt(Math.max(0.28, 1 - 0.55 * leanRatio * leanRatio)) * (onRoad ? 1 : 0.64);
    const brakeTraction = Math.sqrt(Math.max(0.32, 1 - 0.58 * leanRatio * leanRatio)) * (onRoad ? 1 : 0.62);

    const revs = clamp((this.rpm - this.idleRpm()) / (this.redlineRpm() - this.idleRpm()), 0, 1);
    this.engineBraking = 0;

    if (pressing) {
      const settle = 0.82 + 0.18 * Math.min(1, Math.abs(speed) / BRAKE_SETTLE_SPEED);
      const before = speed;
      const activeSlide = onRoad && rearBraking && speed > 0.65 && (key !== 0 || Math.abs(this.lean) > 0.18 || Math.abs(this.slip) > 0.06);
      // Strong progressive front-biased braking when upright; scaled by friction circle when trail-braking.
      // Rear brake (Space) gives controlled slide decel without killing all corner momentum.
      const decel = rearBraking && !footBraking
        ? this.handling.handbrake * (activeSlide ? 0.54 : 0.88) * (onRoad ? 1 : 0.7)
        : this.handling.brake * 1.95 * brakeTraction;
      speed = approach(speed, 0, decel * this.brake * settle * dt);
      if (footBraking && Math.abs(speed) < BRAKE_STOP_SPEED) speed = 0;
      if (footBraking && speed === 0 && before !== 0) {
        this.brakeHold = BRAKE_HOLD;
        this.holdingBack = before > 0;
      }
    } else if (cornering) {
      speed = approach(speed, MOTO_CORNER_SPEED, CORNER_EASE * dt);
    } else if (input.forward) {
      // Inline-4 sportbike powerband: crisp low-end launch, surging mid-range & screaming top-end rush.
      const torque = 0.72 + 0.50 * Math.sin(Math.PI * Math.pow(revs, 0.75));
      const power = this.shiftTime > 0 ? MOTO_SHIFT_POWER : 1;
      // Slightly reduced aero drag when tucked (topMult > 1.02).
      const aeroDrag = topMult > 1.02 ? 0.0028 : 0.0042;
      speed += health * this.handling.acceleration * accelMult * GEAR_FORCE[this.gear - 1] * torque * power
        * this.throttle * driveTraction * Math.max(0, 1 - (speed / top) ** 2) * dt;
      speed = Math.max(0, speed - (0.011 + aeroDrag * speed * speed) * dt);
    } else if (input.back) {
      // Walking the bike backward slowly.
      const reverseTop = Math.min(top, 0.35);
      speed -= health * 0.45 * Math.max(0, 1 - (speed / reverseTop) ** 2) * dt;
      speed = Math.max(speed, -reverseTop);
    } else if (speed > 0.04) {
      // Real sportbike engine braking: stronger in lower gears and higher RPM.
      const gearFactor = (7 - this.gear) / 6;
      const engBrake = 0.14 + 0.25 * gearFactor * (0.35 + 0.65 * revs);
      const aeroDrag = 0.014 + 0.012 * speed * speed;
      this.engineBraking = clamp((engBrake - 0.10) / 0.30, 0, 1);
      speed = approach(speed, 0, (engBrake + aeroDrag) * dt);
    } else {
      speed = approach(speed, 0, 0.08 * dt);
    }
    if (speed > top) speed = approach(speed, top, 0.16 * dt);

    const v = Math.abs(speed);
    // Smooth blend from low-speed nimble fork steering (< ~27 km/h) to high-speed lean-driven carving.
    const tBlend = clamp((v - 0.35) / 0.70, 0, 1);
    const leanBlend = tBlend * tBlend * (3 - 2 * tBlend);

    // 1. Update physical lean angle (the primary turning state at road speed).
    // Turning left (steerInput > 0) leans left (lean < 0).
    let targetLean = 0;
    if (speed > 0.08) {
      const speedLeanScale = clamp((v - 0.08) / 0.65, 0.22, 1);
      targetLean = -steerInput * maxLean * speedLeanScale;
      // Trail-braking self-righting torque: hard front braking at deep lean gently stands the bike up.
      if (footBraking && Math.abs(this.lean) > 0.22) {
        const standUp = 0.20 * this.brake * clamp((Math.abs(this.lean) - 0.22) / 0.55, 0, 1);
        targetLean *= (1 - standUp);
      }
    }
    const speedCalm = 1 / (1 + v * 0.10);
    const flipping = targetLean * this.lean < -0.02;
    let leanRate: number;
    if (key === 0) {
      // Natural caster/trail self-righting; rolling onto throttle exiting a corner stands the bike up briskly.
      leanRate = 5.8 + this.throttle * 3.4;
    } else if (flipping) {
      // Crisp chicane left-to-right counter-steer flick.
      leanRate = 12.0 * (0.68 + 0.32 * speedCalm);
    } else {
      leanRate = 9.0 * (0.68 + 0.32 * speedCalm);
    }
    this.lean += (targetLean - this.lean) * (1 - Math.exp(-dt * leanRate));
    this.lean = clamp(this.lean, -maxLean, maxLean);
    if (Math.abs(this.lean) < 1e-4 && targetLean === 0) this.lean = 0;

    // 2. Front fork steering angle (drives low-speed turning & visual wheel turn).
    const townShare = 1 / (1 + (v / MOTO_AGILITY_FADE) ** 2);
    const grip = (1 + (MOTO_GRIP - 1) * townShare) * (onRoad ? (rearBraking ? SLIDING_GRIP * 1.15 : footBraking ? BRAKING_GRIP : ROAD_GRIP) : GRASS_GRIP * 0.78) * this.handling.grip;
    const gripLock = Math.atan(STEER_GRIP_SHARE * grip * MOTORCYCLE_WHEELBASE / Math.max(v * v, 1e-4));
    const lock = Math.min(0.60 * this.handling.steering, gripLock);
    const targetSteer = steerInput * lock;
    const unwinding = Math.abs(targetSteer) < Math.abs(this.steer) || targetSteer * this.steer < 0;
    const steerTime = (unwinding ? STEER_OUT_TIME + STEER_OUT_PER_SPEED * v : STEER_IN_TIME + STEER_IN_PER_SPEED * v) * 0.85;
    this.steer = approach(this.steer, targetSteer, Math.max(lock, Math.abs(this.steer)) / (steerTime / this.handling.steering) * dt);

    // 3. Yaw rate physically coupled to lean angle at road speed, fork-steered at low speed.
    const beta = Math.atan(0.5 * Math.tan(this.steer));
    const yawLimit = grip / Math.max(v, 0.12);
    const forkYaw = clamp(speed * Math.cos(beta) * Math.tan(this.steer) / MOTORCYCLE_WHEELBASE, -yawLimit, yawLimit);
    const gEff = (onRoad ? MOTO_ROAD_G : MOTO_GRASS_G) + (onRoad ? 1 : 0.4) * MOTO_AGILITY * this.handling.steering * townShare;
    const leanYaw = speed > 0.05
      ? clamp(-Math.tan(this.lean) * gEff / Math.max(v, 0.35), -yawLimit, yawLimit)
      : 0;
    const baseYaw = forkYaw * (1 - leanBlend) + leanYaw * leanBlend;

    // Rear brake (Space) subtly tightens corner entry or initiates a smooth, recoverable rear slide.
    const sliding = rearBraking && speed > 0.65;
    const counterSteering = steerInput * this.slip > 0 && Math.abs(this.slip) > 0.04;
    let slideYaw = 0;
    if (sliding) {
      if (counterSteering) {
        slideYaw = -Math.sign(this.slip) * Math.min(0.14, Math.abs(this.slip) * 0.4);
      } else {
        const dir = steerInput !== 0 ? Math.sign(steerInput) : -Math.sign(this.lean);
        slideYaw = dir * Math.min(0.30, speed * 0.11) * (Math.abs(steerInput) > 0.05 ? Math.abs(steerInput) : Math.min(1, Math.abs(this.lean) * 2));
      }
    }

    const targetYaw = baseYaw + slideYaw;
    const yawEase = 1 - Math.exp(-dt * (12.5 * this.handling.steering));
    this.yawRate += (targetYaw - this.yawRate) * yawEase;
    this.yawRate = clamp(this.yawRate, -yawLimit - Math.abs(slideYaw), yawLimit + Math.abs(slideYaw));

    // 4. Rear tire slip: tight on asphalt, looser off-road, subtle drive step-out at deep lean (>30°).
    const alignRate = sliding ? (counterSteering ? 2.4 : 1.45) : (onRoad ? 9.5 : 3.2);
    const yawSlipFactor = sliding ? (counterSteering ? 0.38 : 0.65) : (onRoad ? 0.16 : 0.34);
    let powerSlip = 0;
    if (input.forward && !pressing && speed > 1.3 && Math.abs(this.lean) > 0.52) {
      // Deep-lean throttle drive feel (>30° lean): subtle, controllable rear step-out.
      const excess = (Math.abs(this.lean) - 0.52) / 0.32;
      powerSlip = -Math.sign(this.yawRate || -this.lean) * (onRoad ? 0.12 : 0.28) * excess * this.throttle * dt;
    }
    this.slip = clamp(
      this.slip - this.yawRate * dt * yawSlipFactor + powerSlip + (beta * (1 - leanBlend) - this.slip) * (1 - Math.exp(-dt * alignRate)),
      -0.36,
      0.36,
    );

    if (Math.abs(speed) < 0.002 && (braking || (!input.forward && !input.back))) speed = 0;
    if (speed === 0) { this.yawRate = this.slip = this.lean = 0; this.engineBraking = 0; }
    this.updateRpm(Math.abs(speed) * 36);
    return speed;
  }
}
