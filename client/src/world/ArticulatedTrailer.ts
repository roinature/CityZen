import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { Extents } from './VehicleExtents.js';

/** Maximum trailer articulation relative to the tractor cab (~64°), preventing cab clipping / jackknife lock. */
export const MAX_ARTICULATION_ANGLE = (64 * Math.PI) / 180;

/** Maximum vertical pitch offset of the trailer relative to the tractor over hills and ramps. */
export const MAX_TRAILER_PITCH = 0.28;

export interface ArticulatedRig {
  /** Trailer pivot group mounted at the tractor's fifth-wheel hitch. */
  pivot: THREE.Group;
  /** Signed X offset of the fifth-wheel hitch from the tractor's origin, in cells (negative = behind centre). */
  hitchOffsetX: number;
  /** Distance from the fifth-wheel kingpin to the trailer's rear axle centre, in cells (positive). */
  trailerWheelbase: number;
  /** Distance from the fifth-wheel kingpin to the trailer's geometric centre, in cells (positive). */
  trailerCenterOffset: number;
  /** Compact collision extents of the tractor cab alone, in cells. */
  tractorExtents: Extents;
  /** Collision extents of the semi-trailer box, in cells. */
  trailerExtents: Extents;
  /** Maximum |deltaYaw| before hitting the fifth-wheel articulation stop, in radians. */
  maxAngle: number;
  /** Current articulation angle: trailerYaw - cabYaw, in radians. */
  deltaYaw: number;
  /** Current vertical pitch offset of the trailer relative to the tractor, in radians. */
  deltaPitch: number;
}

export interface TrailerWorldPose {
  hitchX: number;
  hitchZ: number;
  centerX: number;
  centerZ: number;
  rearAxleX: number;
  rearAxleZ: number;
  yaw: number;
}

/** Shortest signed angle wrapped to [-π, π]. */
function wrapAngle(angle: number): number {
  let a = (angle + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/**
 * Advance articulated tractor-trailer fifth-wheel kinematics for one step.
 *
 * Uses the exact planar single-hitch tractor-trailer kinematic equation:
 *   d(trailerYaw) = (travel / L_t) * sin(cabYaw - trailerYaw)
 *                   - (h * cabDeltaYaw / L_t) * cos(cabYaw - trailerYaw)
 * where:
 *   - travel is the tractor's signed longitudinal displacement in cells (+ forward, - reverse)
 *   - cabDeltaYaw is the tractor's yaw change during the step (+ left / CCW from above)
 *   - h = -hitchOffsetX is the distance of the fifth-wheel behind the tractor's pivot (cells)
 *   - L_t = trailerWheelbase is the kingpin-to-trailer-axle wheelbase (cells)
 *   - deltaYaw = trailerYaw - cabYaw
 */
export function stepArticulatedTrailer(
  rig: ArticulatedRig,
  travel: number,
  cabDeltaYaw: number,
): number {
  const L = Math.max(1e-4, rig.trailerWheelbase);
  const h = -rig.hitchOffsetX;
  const max = rig.maxAngle;

  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(travel) / (L * 0.25), Math.abs(cabDeltaYaw) / 0.12)));
  const ds = travel / steps;
  const dCab = cabDeltaYaw / steps;
  let delta = rig.deltaYaw;

  for (let i = 0; i < steps; i++) {
    const dTrailer = -(ds / L) * Math.sin(delta) - ((h * dCab) / L) * Math.cos(delta);
    delta = wrapAngle(delta + dTrailer - dCab);
    if (delta > max) delta = max;
    else if (delta < -max) delta = -max;
  }

  rig.deltaYaw = delta;
  return delta;
}

/**
 * Compute world-space coordinates of the fifth-wheel hitch, trailer centre,
 * and trailer rear tri-axle centre for collision checks and terrain grounding.
 */
export function trailerWorldPose(
  cabX: number,
  cabZ: number,
  cabYaw: number,
  rig: ArticulatedRig,
  deltaYaw = rig.deltaYaw,
): TrailerWorldPose {
  const cfx = Math.cos(cabYaw);
  const cfz = -Math.sin(cabYaw);
  const hitchX = cabX + cfx * rig.hitchOffsetX;
  const hitchZ = cabZ + cfz * rig.hitchOffsetX;

  const yaw = cabYaw + deltaYaw;
  const tfx = Math.cos(yaw);
  const tfz = -Math.sin(yaw);

  return {
    hitchX,
    hitchZ,
    centerX: hitchX - tfx * rig.trailerCenterOffset,
    centerZ: hitchZ - tfz * rig.trailerCenterOffset,
    rearAxleX: hitchX - tfx * rig.trailerWheelbase,
    rearAxleZ: hitchZ - tfz * rig.trailerWheelbase,
    yaw,
  };
}

/**
 * Update the trailer's vertical pitch so its rear tri-axle stays grounded on
 * hills, bridge ramps, and slopes without floating or clipping into the road.
 */
export function updateTrailerPitch(
  rig: ArticulatedRig,
  cabX: number,
  cabZ: number,
  cabYaw: number,
  cabPitch: number,
  groundYAt: (x: number, z: number) => number,
  dt: number,
  snap = false,
): number {
  const pose = trailerWorldPose(cabX, cabZ, cabYaw, rig);
  const yHitch = groundYAt(pose.hitchX, pose.hitchZ);
  const yRear = groundYAt(pose.rearAxleX, pose.rearAxleZ);
  const slope = THREE.MathUtils.clamp(
    Math.atan2(yHitch - yRear, Math.max(1e-4, rig.trailerWheelbase * CELL_SIZE)),
    -MAX_TRAILER_PITCH,
    MAX_TRAILER_PITCH,
  );
  const target = THREE.MathUtils.clamp(
    slope - cabPitch * Math.cos(rig.deltaYaw),
    -MAX_TRAILER_PITCH,
    MAX_TRAILER_PITCH,
  );
  if (snap || dt <= 0) {
    rig.deltaPitch = target;
  } else {
    rig.deltaPitch += (target - rig.deltaPitch) * (1 - Math.exp(-dt * 12));
  }
  return rig.deltaPitch;
}

/** Apply the rig's current articulation angles to the trailer pivot Object3D. */
export function syncArticulatedRig(rig: ArticulatedRig): void {
  rig.pivot.rotation.order = 'YXZ';
  rig.pivot.rotation.y = rig.deltaYaw;
  rig.pivot.rotation.z = rig.deltaPitch;
}

/** Reset the trailer straight behind the tractor (0° articulation, level pitch). */
export function resetArticulatedRig(rig: ArticulatedRig): void {
  rig.deltaYaw = 0;
  rig.deltaPitch = 0;
  syncArticulatedRig(rig);
}

/** Read the articulated rig attached to a vehicle root group, if any. */
export function articulatedRigOf(root: THREE.Object3D | undefined): ArticulatedRig | undefined {
  return root?.userData.articulated as ArticulatedRig | undefined;
}
