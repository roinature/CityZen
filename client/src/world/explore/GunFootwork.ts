import * as THREE from 'three';

/**
 * The legs of someone with a gun up: braced with one foot ahead when standing, and stepping in whatever
 * direction they move while the body goes on facing the aim. The steps are the character's own gaits,
 * turned from straight ahead to the way they go, so the feet stay planted.
 * Directions are in the body's frame: +X ahead, +Y up, +Z right. Lengths are in metres.
 */
export interface GunStep {
  /** The way they go: +1 ahead, -1 back; +1 right, -1 left. */
  forward: number;
  right: number;
  /** The gait is being played backwards. */
  reversed: boolean;
  /** 0 standing, 1 on the move. */
  moving: number;
  /** 0 carrying the gun, 1 aiming it. */
  aim: number;
  /** 0 upright, 1 crouched. */
  crouch: number;
  /** 1 as `reversed` changes, easing to 0: how much of the difference that makes to the feet is still held back. */
  settle: number;
}

/** One foot: its ankle, and its toe from there. */
export interface Foot { ankle: THREE.Vector3; toe: THREE.Vector3 }

/** Steps other than straight ahead are shorter, and so quicker. */
const SHORT_STEP = 0.72;
/** Standing: how far the left foot is ahead and the right behind, and each out to its side. */
const BRACE = { ahead: 0.17, out: 0.13, toeOut: [0.1, 0.6] } as const;
/** Going sideways the feet pass one ahead of the other. */
const PASS = { ahead: 0.13, out: 0.1 } as const;
/** How far the hips sink into bent knees: carrying, and more when aiming, standing or moving, or crouched. */
const SINK = { carrying: 0.025, standing: 0.055, moving: 0.035, crouched: 0.4 } as const;
/** A gait turns to run backwards, or ahead again, past these, so that a sidestep does not flicker between the two. */
const TURN_BACK = -0.3, TURN_AHEAD = 0.05;

const { clamp, lerp } = THREE.MathUtils;

/** Length of a step going this way, as a share of the gait's own. */
export function stepLength(forward: number): number {
  return lerp(SHORT_STEP, 1, clamp(forward, 0, 1));
}

export function runsReversed(forward: number, reversed: boolean): boolean {
  return reversed ? forward < TURN_AHEAD : forward < TURN_BACK;
}

/** Where in the loop the gait goes on from as it reverses: each foot at the opposite reach, still up or still down. */
export function mirroredPhase(phase: number): number {
  return 0.5 - phase;
}

export function sinkOf(step: GunStep): number {
  return lerp(lerp(SINK.carrying, lerp(SINK.standing, SINK.moving, step.moving), step.aim), SINK.crouched, step.crouch);
}

/** Moves a foot of the gait to where it goes in this step. `side` is -1 for the left, 1 for the right; `rest` is the foot standing. */
export function placeFoot(foot: Foot, rest: Foot, side: -1 | 1, step: GunStep): Foot {
  const { forward, right, moving } = step;
  const across = clamp(Math.abs(right), 0, 1);
  const { ankle, toe } = foot;
  // How far the whole foot is off the ground, whether it is on its heel, flat or on its toes.
  const clear = Math.max(0, Math.min(ankle.y - rest.ankle.y, ankle.y + toe.y - rest.ankle.y - rest.toe.y));
  const swing = ankle.x * (step.reversed ? -1 : 1) * stepLength(forward);
  // Sideways the foot stays flatter: less of the heel's rise.
  const height = rest.ankle.y + clear + lerp(1, 0.35, across) * (ankle.y - rest.ankle.y - clear);
  const step_ = new THREE.Vector3(
    swing * forward - side * PASS.ahead * across,
    height,
    lerp(ankle.z, side * PASS.out, across) + swing * right,
  );
  const stand = new THREE.Vector3(-side * BRACE.ahead, rest.ankle.y, side * BRACE.out);
  const length = rest.toe.length();
  const pointing = (turn: number, drop: number) => {
    const flat = Math.sqrt(Math.max(0, length * length - drop * drop));
    return new THREE.Vector3(Math.cos(turn) * flat, drop, Math.sin(turn) * flat);
  };
  const toeOut = side * BRACE.toeOut[side < 0 ? 0 : 1];
  const flatToe = pointing(side * 0.12, clamp(rest.ankle.y + rest.toe.y + clear - height, -length, length));
  return {
    ankle: stand.clone().lerp(step_, moving),
    toe: pointing(toeOut, rest.toe.y).lerp(toe.clone().lerp(flatToe, across), moving).normalize(),
  };
}
