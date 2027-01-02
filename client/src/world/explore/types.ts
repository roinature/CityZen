import type * as THREE from 'three';
import type { ExploreWorld } from './ExploreWorld.js';
import type { Rideable } from '../CarManager.js';
import type { StreetBike } from '../BikeRacks.js';
import type { StreetHorse } from './HorseKeeper.js';
import type { BoardablePlane } from '../AirTraffic.js';

export type ExploreKind = 'drive' | 'walk' | 'fly' | 'plane' | 'boat' | 'ride' | 'train' | 'swim' | 'horse';

/** A stationary pose to resume after reloading; height is in world units. */
export interface ExplorePose {
  yaw: number;
  y?: number;
}

/** The engine of the vehicle being driven, for its sound. */
export type EngineState =
  | {
    kind: 'car' | 'boat';
    /** Vehicle model identifier (e.g. 'civic', 'cheetah', 'daf', 'kawasaki') for per-car engine sound. */
    model?: string;
    rpm: number;
    /** A pedal (or the boat's throttle) is held. */
    throttle: boolean;
    /** False when the tank is empty and the engine has cut out. */
    running: boolean;
  }
  | {
    kind: 'rotor';
    /** 0 idling on the ground, 1 flying. */
    spin: number;
    /** Climb rate, -1 (full descent) to 1 (full climb). */
    lift: number;
    /** Airspeed, 0-1 of top speed. */
    speed: number;
    /** A light helicopter's rotor turns faster and higher. */
    light: boolean;
  }
  | {
    /** A horse- or ox-drawn vehicle: hoof beats and wooden-wheel creaks instead of an engine. */
    kind: 'hooves';
    /** Speed over the ground, km/h. */
    kmh: number;
    /** Oxen step slower and heavier than horses. */
    ox: boolean;
    /** Off the paved road the hooves fall softer. */
    rough: boolean;
    /** A ridden horse: footfalls so far, each heard as it lands, and no wheels to creak. */
    beats?: number;
  }
  | {
    kind: 'jet';
    /** Jetpack power: about 0.25 idling through a glide, 1 at full thrust. */
    power: number;
  };

/** Held controls, merged from keyboard and touch. */
export interface ExploreInput {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  /** Space: brake, jump, or climb depending on the mode. */
  action: boolean;
  /** Shift: run, or descend when flying. */
  shift: boolean;
  /** Increase airplane thruster / throttle (Shift / R / +). */
  throttleUp?: boolean;
  /** Decrease airplane thruster / brake (Z / F / -). */
  throttleDown?: boolean;
  /** E pressed this frame: enter a building or get into or out of a vehicle. */
  use: boolean;
  /** F pressed this frame: open or close a nearby vehicle door. */
  door?: boolean;
  /** O pressed this frame: open or close a fire station's apparatus bay door. */
  garage?: boolean;
  /** The trigger is held (or was tapped): fires the gun in hand. */
  fire?: boolean;
  /** Aim down sights (right mouse button): raises the gun onto its sights without firing. */
  aim?: boolean;
  /** Q held on a bicycle: pull back into a wheelie. */
  wheelie?: boolean;
  /** F held on a bicycle: front-brake endo / stoppie. */
  stoppie?: boolean;
  /** K pressed this frame: toggle procedural crouch while on foot. */
  crouch?: boolean;
  /** Y pressed this frame: wave to whoever is ahead. */
  greet?: boolean;
  /** U pressed this frame: threaten whoever is ahead. */
  threaten?: boolean;
  /** C held while swimming: dive downward beneath the water surface. */
  dive?: boolean;
  /** A stick's sideways pull, -1 to 1 with left positive; stands in for `left` and `right` when given. */
  steer?: number;
  /** A stick's fore and aft pull, -1 to 1 with ahead positive; stands in for `forward` and `back`. */
  ahead?: number;
  /** Mouse/touch drag since last frame, in pixels. */
  lookX: number;
  lookY: number;
}

/** Steering asked for, -1 to 1 with left positive: all or nothing from keys, by degrees from a stick. */
export function steerOf(input: ExploreInput): number {
  return input.steer ?? Number(input.left) - Number(input.right);
}

/** Way asked for, -1 to 1 with ahead positive. */
export function aheadOf(input: ExploreInput): number {
  return input.ahead ?? Number(input.forward) - Number(input.back);
}

/** A request to swap travellers mid-trip, e.g. stepping out of a car onto the street. */
export interface Handoff {
  kind: ExploreKind;
  x: number;
  z: number;
  yaw: number;
  /** Keep the landing position of a completed character animation. */
  exact?: boolean;
  /** Height to stand at, in cells, where one deck lies over another. */
  y?: number;
  /** The existing vehicle to drive or ride. */
  target?: Rideable;
  /** A bike standing in the street, to ride away on. */
  bike?: StreetBike;
  /** A horse standing nearby, to ride. */
  horse?: StreetHorse;
  /** A parked or landed airplane to board and fly. */
  plane?: BoardablePlane;
  /** Bail out of a flying plane into a parachute descent. */
  parachute?: { y: number; vx: number; vz: number; yaw: number };
  vessel?: boolean;
  /** Going into the water head first: forward speed (cells/s), sink rate (world units/s, negative) and body pitch on entry. */
  plunge?: { v: number; vy: number; pitch: number };
  /** Tried when `kind` finds nowhere to start. */
  fallback?: ExploreKind;
  /** Drive out of a fire station in one of its fire engines, placed exactly at (x, z, yaw). */
  fireTruck?: boolean;
}

export interface CameraShot {
  position: THREE.Vector3;
  look: THREE.Vector3;
  /** Follow the target without easing (first-person views). */
  rigid: boolean;
  /**
   * Rate (1/s) at which the view eases towards this shot; 10 if unset. A
   * traveller that springs its own camera asks for a tighter follow, so the
   * view is not smoothed twice (which lags at speed and cuts corners).
   */
  follow?: number;
  /** Set by the caller: how far off the player wants the camera, 1 the view's own distance. */
  zoom?: number;
}

/** Something the player can take through the city: a car, a person, a helicopter, a boat. */
export interface Traveller {
  readonly kind: ExploreKind;
  readonly object: THREE.Object3D;
  /** An optional stationary environment mounted alongside the traveller. */
  readonly environment?: THREE.Object3D;
  /** Camera views V cycles through. */
  readonly views: readonly string[];
  x: number;
  z: number;
  yaw: number;
  /** Where the camera looks, for a traveller whose body turns apart from it; otherwise `yaw`. */
  readonly heading?: number;
  /** Speed in cells per second (signed for vehicles that reverse). */
  v: number;

  /** What its engine is doing, for its sound; absent for a traveller without one. */
  engineState?(): EngineState | null;
  /**
   * Finds a starting spot near (x, z); false if there is none close enough.
   * `facing` is the yaw to prefer arriving at, such as the way the overview camera looked.
   */
  place(world: ExploreWorld, x: number, z: number, strict: boolean, resume?: ExplorePose, facing?: number): boolean;
  update(dt: number, input: ExploreInput, world: ExploreWorld): void;
  /** Number and unit for the HUD gauge. */
  gauge(): [value: string, unit: string];
  shot(view: number, out: CameraShot): void;
  /** Set during update to switch to another traveller. */
  handoff?: Handoff | null;
  /** Context hint, e.g. "E: ride" when a vehicle is in reach; null shows the mode's usual hint. */
  prompt?(): string | null;
  /** Ran into something loose (a bin, a lamp post): loses this share of its speed, and may be dented. */
  bump?(loss: number): void;
  /** Told when the camera view changes (to hide the body in first person). */
  setView?(view: number): void;
  dispose(): void;
}

export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Moves `value` towards `target` by at most `rate * dt`. */
export function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

/** One cell is roughly 5 m. */
export const METRES_PER_CELL = 5;
