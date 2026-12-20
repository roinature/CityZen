import * as THREE from 'three';
import { angleDelta } from './types.js';
import type { CarEntryFrame } from './CarEntryMotion.js';

export const BIKE_ENTRY_DURATION = 1.5;
export interface BikeEntryFrame extends CarEntryFrame { swing: number }

/** Approach, lift the far leg over the saddle, then settle onto the pegs. Reversible for exit. */
export function sampleBikeEntry(
  progress: number, start: THREE.Vector3, seat: THREE.Vector3, side: number, startYaw: number, out: BikeEntryFrame,
): void {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  const ease = (a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
  const beside = new THREE.Vector3(seat.x, start.y, side * .065);
  if (t < .25) out.position.lerpVectors(start, beside, ease(0, .25));
  else out.position.lerpVectors(beside, seat, ease(.25, .9));
  out.position.y = THREE.MathUtils.lerp(start.y, seat.y, ease(.25, .9)) + .018 * Math.sin(Math.PI * ease(.2, .9));
  out.yaw = startYaw + angleDelta(startYaw, 0) * ease(0, .4);
  out.seated = ease(.2, .85);
  out.duck = 0;
  out.swing = Math.sin(Math.PI * ease(.25, .85));
}
