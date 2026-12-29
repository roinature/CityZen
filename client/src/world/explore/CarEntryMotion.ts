import * as THREE from 'three';
import { angleDelta } from './types.js';
import type { DoorSide } from '../VehicleDoors.js';
import type { CarStep } from './CharacterCarPose.js';

export const CAR_DOOR_WAIT = .4;
export const CAR_ENTRY_DURATION = 2.2;
export const CAR_EXIT_DURATION = CAR_DOOR_WAIT + CAR_ENTRY_DURATION;
export const CAR_PULLOUT_DURATION = 1.25;
export const CAR_DRIVER_FLEE_DURATION = 2.6;
export const CAR_DOOR_CLOSE_DURATION = .55;

const OPEN_ANGLE = Math.PI * .38;
const ease = (a: number, b: number, value: number) => THREE.MathUtils.smoothstep(value, a, b);

export interface CarEntryFrame { position: THREE.Vector3; yaw: number; seated: number; duck: number; legs?: number; step?: CarStep }

export interface DoorSwingStand { position: THREE.Vector3; yaw: number }

export interface DriverPullOutFrame {
  playerPos: THREE.Vector3;
  playerYaw: number;
  playerLean: number;
  playerGrab: number;
  grabTarget: THREE.Vector3;
  driverPos: THREE.Vector3;
  driverYaw: number;
  driverSeated: number;
  driverDuck: number;
  driverLegs: number;
  driverReact: number;
  driverStumble: number;
  driverFleeing: boolean;
}

export interface DoorCloseFrame {
  doorOpenness: number;
  reachWeight: number;
}

/**
 * Compute a grounded stand-off position beside a swinging car door so the
 * character stays within arm's reach of the handle while staying completely
 * clear of the door panel's sweep arc (perpendicular clearance >= 0.036).
 */
export function sampleDoorSwingStand(
  handleWorld: THREE.Vector3,
  carYaw: number,
  side: DoorSide,
  openness: number,
  lift: boolean,
  out: DoorSwingStand,
): void {
  const p = THREE.MathUtils.clamp(openness, 0, 1);
  const fx = Math.cos(carYaw), fz = -Math.sin(carYaw);
  const ox = Math.sin(carYaw) * side, oz = Math.cos(carYaw) * side;
  const theta = lift ? 0 : p * OPEN_ANGLE;
  const c = Math.cos(theta), s = Math.sin(theta);
  // Orthonormal door frame: T points hinge -> handle (past trailing edge),
  // N_out points perpendicular outward from the door panel (T · N_out === 0).
  const tx = -c * fx + s * ox;
  const tz = -c * fz + s * oz;
  const nx = s * fx + c * ox;
  const nz = s * fz + c * oz;
  if (lift) {
    const dOut = .038 + .012 * p;
    out.position.set(handleWorld.x + nx * dOut + tx * .008, handleWorld.y, handleWorld.z + nz * dOut + tz * .008);
  } else {
    // Orbit around the trailing edge from outside (+90 deg) past the tip (0 deg)
    // into the open doorway (-60 deg). Because cos(phi) >= 0 throughout, the
    // distance to the entire door panel [hinge, handle] is identically R = 0.038.
    const radius = .038;
    const phi = THREE.MathUtils.lerp(Math.PI * .46, -Math.PI * .34, p);
    const along = Math.cos(phi) * radius;
    const perp = Math.sin(phi) * radius;
    out.position.set(
      handleWorld.x + tx * along + nx * perp,
      handleWorld.y,
      handleWorld.z + tz * along + nz * perp,
    );
  }
  // Face the car at rest, turning gently toward the open doorway as the door swings out.
  out.yaw = carYaw + side * (Math.PI / 2 - (lift ? .08 : .30) * p);
}

/** Share of the move spent stepping up beside the seat, one foot and then the other. */
const CAR_ENTRY_APPROACH = .2;

/**
 * Step up beside the seat, put the leg nearest the car into the footwell, sit down across onto the seat,
 * then lift the outside leg in after. Played backwards it is getting out: the outside leg first, stand
 * up on it, then bring the other leg out.
 */
export function sampleCarEntry(
  progress: number, start: THREE.Vector3, seat: THREE.Vector3, side: DoorSide, startYaw: number, scale: number,
  out: CarEntryFrame, standAt?: readonly [number, number],
): void {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  // Close beside the sill, or the outside foot could not stay on the ground while the hips reach the seat.
  const stand = standAt ? new THREE.Vector3(standAt[0] * scale, start.y, side * standAt[1] * scale)
    : new THREE.Vector3(seat.x + .008 * scale, start.y, seat.z + side * .045 * scale);
  const standYaw = side * .3;
  // The weight shifts in a little as the first leg goes in, and the rest of the way sitting down.
  const across = .3 * ease(.2, .44, t) + .7 * ease(.45, .74, t);
  if (t < CAR_ENTRY_APPROACH) out.position.lerpVectors(start, stand, ease(0, CAR_ENTRY_APPROACH, t));
  else out.position.lerpVectors(stand, seat, across);
  out.position.y = THREE.MathUtils.lerp(start.y, seat.y, ease(.4, .66, t));
  // Half turned to the car on the way in, the back a little to the seat sitting down, then straight ahead.
  const approachYaw = startYaw + angleDelta(startYaw, standYaw) * ease(0, CAR_ENTRY_APPROACH, t);
  out.yaw = approachYaw + (-side * .22 - standYaw) * ease(.36, .68, t) + side * .22 * ease(.7, .96, t);
  // Head and hips go down before they go across, under the roof rail.
  out.seated = ease(.42, .7, t);
  out.duck = ease(.24, .48, t) * (1 - ease(.68, .92, t));
  const part = (from: number, to: number) => THREE.MathUtils.clamp((t - from) / (to - from), 0, 1);
  const trail = part(.72, .97);
  out.legs = ease(0, 1, trail);
  out.step = {
    position: out.position, seat, stand, standYaw, start, startYaw: standYaw - angleDelta(startYaw, standYaw),
    leadUp: part(0, CAR_ENTRY_APPROACH * .7), trailUp: part(CAR_ENTRY_APPROACH * .3, CAR_ENTRY_APPROACH),
    lead: part(CAR_ENTRY_APPROACH, .44), trail,
  };
}

/**
 * Sample the full driver pull-out sequence in car-local coordinates:
 * - 0.00..0.30s: player steps into doorway and reaches to grab the seated driver's shoulder
 * - 0.30..0.95s: player sidesteps forward-outward while pulling driver out & rearward (zero overlap)
 * - 0.95..1.25s: player releases and steps to doorway sill ready to board; driver stumbles & recovers
 * - 1.25..2.60s: driver flees away on foot (grounded at start.y) while player boards
 */
export function sampleDriverPullOut(
  elapsed: number,
  playerStart: THREE.Vector3,
  seat: THREE.Vector3,
  side: DoorSide,
  playerStartYaw: number,
  scale: number,
  out: DriverPullOutFrame,
  doorwayPosition: readonly [number, number] = [.015, .105],
): void {
  const t = Math.max(0, elapsed);
  const groundY = playerStart.y;
  const doorwayX = doorwayPosition[0] * scale;
  const doorwayZ = side * Math.max(doorwayPosition[1] * scale, Math.abs(seat.z) + .068 * scale);

  const grabPos = new THREE.Vector3(doorwayX + .010 * scale, groundY, doorwayZ + side * .026 * scale);
  const asidePos = new THREE.Vector3(doorwayX + .034 * scale, groundY, doorwayZ + side * .058 * scale);
  const boardStart = new THREE.Vector3(doorwayX, groundY, doorwayZ);

  const sillPos = new THREE.Vector3(doorwayX - .030 * scale, groundY, doorwayZ + side * .018 * scale);
  const landPos = new THREE.Vector3(doorwayX - .086 * scale, groundY, doorwayZ + side * .076 * scale);
  const staggerPos = new THREE.Vector3(doorwayX - .138 * scale, groundY, doorwayZ + side * .114 * scale);

  // --- Player trajectory ---
  const grabYaw = side * (Math.PI / 2 - .22);
  const pullYaw = side * (Math.PI * .72);
  const boardYaw = side * (Math.PI / 2);

  if (t <= .30) {
    const k = ease(0, .30, t);
    out.playerPos.lerpVectors(playerStart, grabPos, k);
    out.playerYaw = playerStartYaw + angleDelta(playerStartYaw, grabYaw) * k;
    out.playerLean = .55 * k;
    out.playerGrab = ease(.08, .30, t);
  } else if (t <= .95) {
    const k = ease(.30, .95, t);
    out.playerPos.lerpVectors(grabPos, asidePos, k);
    out.playerYaw = grabYaw + angleDelta(grabYaw, pullYaw) * k;
    out.playerLean = THREE.MathUtils.lerp(.55, .30, k);
    out.playerGrab = 1 - ease(.80, .95, t);
  } else {
    const k = ease(.95, CAR_PULLOUT_DURATION, Math.min(t, CAR_PULLOUT_DURATION));
    out.playerPos.lerpVectors(asidePos, boardStart, k);
    out.playerYaw = pullYaw + angleDelta(pullYaw, boardYaw) * k;
    out.playerLean = THREE.MathUtils.lerp(.30, 0, k);
    out.playerGrab = 0;
  }
  out.playerPos.y = groundY;

  // --- Ejected driver trajectory ---
  const faceStreet = -side * Math.PI / 2;
  const fleeYaw = Math.atan2(-side * .42, -.91);

  if (t <= .30) {
    out.driverPos.copy(seat);
    out.driverYaw = angleDelta(0, faceStreet * .25) * ease(.08, .30, t);
    out.driverSeated = 1;
    out.driverLegs = 1;
    out.driverDuck = 0;
    out.driverReact = ease(.05, .30, t);
    out.driverStumble = 0;
    out.driverFleeing = false;
  } else if (t <= .62) {
    const k = ease(.30, .62, t);
    out.driverPos.lerpVectors(seat, sillPos, k);
    out.driverPos.y = THREE.MathUtils.lerp(seat.y, groundY, ease(.30, .54, t));
    const yaw0 = faceStreet * .25;
    out.driverYaw = yaw0 + angleDelta(yaw0, faceStreet) * k;
    out.driverSeated = 1 - .78 * k;
    out.driverLegs = 1 - k;
    out.driverDuck = Math.sin(Math.PI * k) * .75;
    out.driverReact = 1;
    out.driverStumble = 0;
    out.driverFleeing = false;
  } else if (t <= .95) {
    const k = ease(.62, .95, t);
    out.driverPos.lerpVectors(sillPos, landPos, k);
    out.driverPos.y = groundY;
    out.driverYaw = faceStreet + angleDelta(faceStreet, faceStreet - side * .35) * k;
    out.driverSeated = .22 * (1 - k);
    out.driverLegs = 0;
    out.driverDuck = 0;
    out.driverReact = 1 - .45 * k;
    out.driverStumble = .80 * ease(.65, .92, t);
    out.driverFleeing = false;
  } else if (t <= CAR_PULLOUT_DURATION) {
    const k = ease(.95, CAR_PULLOUT_DURATION, t);
    out.driverPos.lerpVectors(landPos, staggerPos, k);
    out.driverPos.y = groundY;
    const yaw0 = faceStreet - side * .35;
    out.driverYaw = yaw0 + angleDelta(yaw0, fleeYaw) * k;
    out.driverSeated = 0;
    out.driverLegs = 0;
    out.driverDuck = 0;
    out.driverReact = .6 * (1 - k);
    out.driverStumble = .95 * (1 - k);
    out.driverFleeing = false;
  } else {
    const dtFlee = t - CAR_PULLOUT_DURATION;
    const speed = .22;
    out.driverPos.set(
      staggerPos.x - .91 * speed * dtFlee,
      groundY,
      staggerPos.z + side * .42 * speed * dtFlee,
    );
    out.driverYaw = fleeYaw;
    out.driverSeated = 0;
    out.driverLegs = 0;
    out.driverDuck = 0;
    out.driverReact = 0;
    out.driverStumble = 0;
    out.driverFleeing = true;
  }

  // Target on driver's upper chest/shoulder (car-local) for the player's grab IK.
  out.grabTarget.set(
    out.driverPos.x,
    out.driverPos.y + .112,
    out.driverPos.z + side * .014 * (1 - ease(.62, .95, t)),
  );
}

/** Seated player reaches out to the open door handle, pulls it shut, and returns hand to wheel. */
export function sampleDoorClose(progress: number, out: DoorCloseFrame): void {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  if (t < .25) {
    out.reachWeight = ease(0, .25, t);
    out.doorOpenness = 1;
  } else if (t < .80) {
    out.reachWeight = 1;
    out.doorOpenness = 1 - ease(.25, .80, t);
  } else {
    out.reachWeight = 1 - ease(.80, 1, t);
    out.doorOpenness = 0;
  }
}
