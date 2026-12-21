import * as THREE from 'three';
import { angleDelta } from './types.js';
import type { DoorSide } from '../VehicleDoors.js';

export const CAR_DOOR_WAIT = .4;
export const CAR_ENTRY_DURATION = 1.25;
export const CAR_EXIT_DURATION = CAR_DOOR_WAIT + CAR_ENTRY_DURATION;
const ease = (a: number, b: number, value: number) => THREE.MathUtils.smoothstep(value, a, b);

export interface CarEntryFrame { position: THREE.Vector3; yaw: number; seated: number; duck: number }

/** A continuous route from beside the open door to the seat, in the car's frame. */
export function sampleCarEntry(
  progress: number, start: THREE.Vector3, seat: THREE.Vector3, side: DoorSide, startYaw: number, scale: number,
  out: CarEntryFrame, doorwayPosition: readonly [number, number] = [.015, .105],
): void {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  const doorway = new THREE.Vector3(doorwayPosition[0] * scale, start.y, side * doorwayPosition[1] * scale);
  if (t < .24) out.position.lerpVectors(start, doorway, ease(0, .24, t));
  else out.position.lerpVectors(doorway, seat, ease(.24, .88, t));
  // Lower the hips before crossing the sill so the head clears the low roof.
  out.position.y = THREE.MathUtils.lerp(start.y, seat.y, ease(.12, .78, t))
    - .004 * scale * Math.sin(Math.PI * ease(.12, .88, t));
  const faceDoor = side * Math.PI / 2;
  const approachYaw = startYaw + angleDelta(startYaw, faceDoor) * ease(0, .24, t);
  out.yaw = approachYaw + angleDelta(approachYaw, 0) * ease(.32, .9, t);
  out.seated = ease(.14, .82, t);
  out.duck = Math.sin(Math.PI * ease(.08, .93, t));
}
