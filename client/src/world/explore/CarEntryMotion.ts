import * as THREE from 'three';
import { angleDelta } from './types.js';
import type { DoorSide } from '../VehicleDoors.js';

export const CAR_DOOR_WAIT = .4;
export const CAR_ENTRY_DURATION = 2.1;
export const CAR_EXIT_DURATION = CAR_DOOR_WAIT + CAR_ENTRY_DURATION;
const ease = (a: number, b: number, value: number) => THREE.MathUtils.smoothstep(value, a, b);

export interface CarEntryFrame { position: THREE.Vector3; yaw: number; seated: number; duck: number; legs?: number }

/** Step to the sill, turn away, lower hips onto the seat, then bring the legs in. */
export function sampleCarEntry(
  progress: number, start: THREE.Vector3, seat: THREE.Vector3, side: DoorSide, startYaw: number, scale: number,
  out: CarEntryFrame, doorwayPosition: readonly [number, number] = [.015, .105],
): void {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  const doorway = new THREE.Vector3(doorwayPosition[0] * scale, start.y,
    side * Math.max(doorwayPosition[1] * scale, Math.abs(seat.z) + .07 * scale));
  if (t < .24) out.position.lerpVectors(start, doorway, ease(0, .24, t));
  else out.position.lerpVectors(doorway, seat, ease(.30, .66, t));
  // The back faces the cabin as the hips cross the sill. Both feet still face
  // the street; turning into the footwell starts only after the hips are seated.
  out.position.y = THREE.MathUtils.lerp(start.y, seat.y, ease(.26, .64, t));
  const faceStreet = -side * Math.PI / 2;
  const approachYaw = startYaw + angleDelta(startYaw, faceStreet) * ease(0, .26, t);
  out.yaw = approachYaw + angleDelta(approachYaw, 0) * ease(.66, .98, t);
  out.seated = ease(.26, .64, t);
  out.legs = ease(.66, .98, t);
  out.duck = Math.sin(Math.PI * ease(.20, .98, t));
}
