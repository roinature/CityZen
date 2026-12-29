import * as THREE from 'three';
import { angleDelta } from './types.js';
import type { CarEntryFrame } from './CarEntryMotion.js';
import type { BikePlant } from './CharacterCarPose.js';

const UP = new THREE.Vector3(0, 1, 0);

export const BIKE_ENTRY_DURATION = 1.5;
export interface BikeEntryFrame extends CarEntryFrame {
  swing: number;
  /** How firmly the near foot is held to what it stands on, 0 to 1. */
  plant?: number;
  /** Whether that is the ground (0) or, once they step up, the near peg (1). */
  peg?: number;
  /** The spot on the ground, close in beside the bike. */
  foot?: THREE.Vector3;
}

/** What the near foot stands on, in the rider's own frame, for `bikePose`; none while they walk up or ride. */
export function bikePlant(frame: BikeEntryFrame): BikePlant | undefined {
  if (!frame.foot || !frame.plant) return undefined;
  return { at: frame.foot.clone().sub(frame.position).applyAxisAngle(UP, -frame.yaw), weight: frame.plant, peg: frame.peg ?? 0 };
}

/**
 * Approach, lift the far leg over the saddle, then settle onto the pegs. Reversible for exit.
 * A saddle below the hips is straddled from the ground; for a taller one they step up onto the near peg.
 */
export function sampleBikeEntry(
  progress: number, start: THREE.Vector3, seat: THREE.Vector3, side: number, startYaw: number, out: BikeEntryFrame,
): void {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  const ease = (a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
  const beside = new THREE.Vector3(seat.x, start.y, side * .065);
  if (t < .25) out.position.lerpVectors(start, beside, ease(0, .25));
  else out.position.lerpVectors(beside, seat, ease(.25, .9));
  const tall = seat.y > start.y;
  out.position.y = tall
    ? THREE.MathUtils.lerp(start.y, seat.y, ease(.34, .7)) + .004 * Math.sin(Math.PI * ease(.34, .9))
    : THREE.MathUtils.lerp(start.y, seat.y, ease(.55, .9));
  out.yaw = startYaw + angleDelta(startYaw, 0) * ease(0, .4);
  out.seated = ease(.2, .85);
  out.duck = 0;
  out.swing = Math.sin(Math.PI * ease(.33, .83));
  // The near foot takes the weight until they sit.
  out.plant = t < .2 ? 0 : ease(.2, .3) * (1 - ease(.74, .95));
  out.peg = tall ? ease(.24, .38) : 0;
  (out.foot ??= new THREE.Vector3()).set(beside.x, beside.y, beside.z * .6);
}
