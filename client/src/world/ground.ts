import * as THREE from 'three';
import { CELL_SIZE, getEffectiveSize, type BuildingType, type HeightField, type RoadOrientation } from '@cityzen/shared';
import { isDeckGround, type TunnelRun } from './bridgeDeck.js';

/**
 * The ground of the town on screen, for code that places things on it outside
 * the main render pass (build previews, the raycaster). Null is flat ground.
 * Terrain.ts sets it through main.ts whenever the town changes.
 */
let current: HeightField | null = null;

export function setGround(field: HeightField | null): void {
  current = field && field.scale > 0 ? field : null;
}

export function getGround(): HeightField | null {
  return current;
}

/**
 * Run `fn` with another ground in place of the town on screen's, then put it
 * back: for drawing a different town, such as a neighbour in the region view.
 */
export function withGround<T>(field: HeightField | null, fn: () => T): T {
  const previous = current;
  setGround(field);
  try {
    return fn();
  } finally {
    current = previous;
  }
}

/** The y a building of this type and footprint would stand at, with its north-west cell at (x, z). */
export function groundPad(type: BuildingType, orientation: RoadOrientation | undefined, x: number, z: number): number {
  if (!current) return 0;
  const { w, d } = getEffectiveSize(type, orientation);
  return current.padY({ x, z, w, d });
}

/** How far bridge decks and their ramps raise a point above the ground (see bridgeDeck.ts). */
export function deckLiftAt(x: number, z: number): number {
  return isDeckGround(current) ? current.liftAt(x, z) : 0;
}

/** Whether cell (x, z) is a land viaduct spanning a dip (see bridgeDeck.ts). */
export function isViaductAt(x: number, z: number): boolean {
  return isDeckGround(current) && current.isViaductCell ? current.isViaductCell(x, z) : false;
}

/** Whether point (x, z) in cells lies inside a hill tunnel (see bridgeDeck.ts). */
export function isTunnelAt(x: number, z: number): boolean {
  return isDeckGround(current) && current.isTunnel ? current.isTunnel(x, z) : false;
}

/** The bore whose footprint contains a point in cells. */
export function tunnelRunAt(x: number, z: number): TunnelRun | undefined {
  return isDeckGround(current) ? current.tunnelRunAt?.(x, z) : undefined;
}

/** Tunnel ceiling y in world units at (x, z), or null outside tunnels. */
export function tunnelCeilingAt(x: number, z: number): number | null {
  return isDeckGround(current) && current.tunnelCeilingAt ? current.tunnelCeilingAt(x, z) : null;
}

/** How far past the road edge a kerbside lamp may stand and still belong to a bridge deck. */
const DECK_EDGE_REACH = 0.12;

/**
 * Ground y for a street lamp or kerbside prop at (x, z).
 *
 * Lamps stand just outside the road edge (on the sidewalk strip). Beside a
 * raised bridge or land viaduct that strip is not part of the deck, so the
 * ground there is the valley or water far below and the lamp would stand under
 * the deck with its head poking up past the parapet. When the point itself is
 * not raised but a raised deck lies within a short reach, stand it on that deck.
 */
export function kerbsideGroundAt(x: number, z: number): number {
  const here = groundAt(x, z);
  if (!isDeckGround(current) || current.liftAt(x, z) > 0.02) return here;
  let best = here;
  const r = DECK_EDGE_REACH;
  for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [r, -r], [-r, r], [-r, -r]] as const) {
    if (current.liftAt(x + dx, z + dz) > 0.02) best = Math.max(best, current.heightAt(x + dx, z + dz));
  }
  return best;
}

/** Ground y at a point. */
export function groundAt(x: number, z: number): number {
  return current ? current.heightAt(x, z) : 0;
}

/**
 * Tilt of the ground along a heading, in radians, nose up positive. `yaw`
 * follows the vehicle convention (0 faces +x, turning towards -z), and the
 * slope is measured `reach` cells ahead of and behind (x, z).
 */
export function groundPitch(x: number, z: number, yaw: number, reach: number): number {
  if (!current) return 0;
  const fx = Math.cos(yaw);
  const fz = -Math.sin(yaw);
  const ahead = current.heightAt(x + fx * reach, z + fz * reach);
  const behind = current.heightAt(x - fx * reach, z - fz * reach);
  return Math.atan2(ahead - behind, 2 * reach * CELL_SIZE);
}

/**
 * Cross-slope of the ground across a heading, in radians. Positive when the
 * left side is higher than the right, which rolls a +x-forward vehicle about
 * its own nose so its right side drops. The vehicle's right is (sin yaw, cos yaw).
 */
export function groundRoll(x: number, z: number, yaw: number, reach: number): number {
  if (!current || !(reach > 0)) return 0;
  const rx = Math.sin(yaw);
  const rz = Math.cos(yaw);
  const left = current.heightAt(x - rx * reach, z - rz * reach);
  const right = current.heightAt(x + rx * reach, z + rz * reach);
  return Math.atan2(left - right, 2 * reach * CELL_SIZE);
}

const basisForward = new THREE.Vector3();
const basisUp = new THREE.Vector3();
const basisRight = new THREE.Vector3();
const basisMatrix = new THREE.Matrix4();

/**
 * Turn a +x-forward object to `yaw` and lay it on a surface pitched by `pitch`
 * (nose up positive) and rolled by `roll` (right side down positive).
 *
 * Built as an orthonormal basis rather than Euler angles: the default XYZ
 * order applies rotation.x about the world x axis, which turns into pitch once
 * the vehicle faces along z. The nose stays in the vertical plane of the
 * heading, and the roof follows the surface normal.
 */
export function orientOnSurface(object: THREE.Object3D, yaw: number, pitch: number, roll: number): void {
  const fx = Math.cos(yaw);
  const fz = -Math.sin(yaw);
  const rx = Math.sin(yaw);
  const rz = Math.cos(yaw);
  const tanPitch = Math.tan(pitch);
  // Positive roll lowers the right side, so the surface rises towards the left.
  const tanRight = -Math.tan(roll);
  basisForward.set(fx, tanPitch, fz).normalize();
  const gx = tanPitch * fx + tanRight * rx;
  const gz = tanPitch * fz + tanRight * rz;
  basisUp.set(-gx, 1, -gz).normalize();
  basisRight.crossVectors(basisForward, basisUp).normalize();
  // Keep the frame exactly orthonormal.
  basisUp.crossVectors(basisRight, basisForward).normalize();
  basisMatrix.makeBasis(basisForward, basisUp, basisRight);
  object.quaternion.setFromRotationMatrix(basisMatrix);
}

/**
 * Stand a vehicle facing +x in its own frame on the ground at (x, z) cells:
 * `lift` above it, turned to `yaw` and tilted with the slope both along its
 * heading and across it, so its wheels sit on a road that banks or tilts.
 * The height is the mean of the four samples, the plane through the wheels.
 */
export function placeOnGround(object: THREE.Object3D, x: number, z: number, yaw: number, lift: number, reach: number): void {
  let y = groundAt(x, z);
  let pitch = 0;
  let roll = 0;
  if (current && reach > 0) {
    const fx = Math.cos(yaw);
    const fz = -Math.sin(yaw);
    const rx = Math.sin(yaw);
    const rz = Math.cos(yaw);
    const ahead = current.heightAt(x + fx * reach, z + fz * reach);
    const behind = current.heightAt(x - fx * reach, z - fz * reach);
    const left = current.heightAt(x - rx * reach, z - rz * reach);
    const right = current.heightAt(x + rx * reach, z + rz * reach);
    const span = 2 * reach * CELL_SIZE;
    pitch = Math.atan2(ahead - behind, span);
    roll = Math.atan2(left - right, span);
    y = (ahead + behind + left + right) / 4;
  }
  object.position.set(x * CELL_SIZE, y + lift, z * CELL_SIZE);
  orientOnSurface(object, yaw, pitch, roll);
}

/**
 * Nose-up pitch of a placed +x-forward object, in radians, read from its
 * orientation (its Euler z is not the pitch once it also rolls).
 */
export function pitchOf(object: THREE.Object3D): number {
  basisForward.set(1, 0, 0).applyQuaternion(object.quaternion);
  return Math.atan2(basisForward.y, Math.hypot(basisForward.x, basisForward.z));
}

const alignForward = new THREE.Vector3();
const alignUp = new THREE.Vector3();
const alignRight = new THREE.Vector3();
const alignMatrix = new THREE.Matrix4();
const alignQuat = new THREE.Quaternion();
const parentQuat = new THREE.Quaternion();

/**
 * Lay an articulated semi-trailer on the road under it.
 *
 * The trailer pivot hangs from the tractor, so it inherits the tractor's roll.
 * That is right while the trailer runs straight behind, but once it swings
 * round a corner its own length points elsewhere, and a road that tilts
 * across the tractor tilts along the trailer. So the trailer is given the
 * orientation of the road under its own heading: its roof follows the road
 * normal there and its nose follows that road's slope, whatever the tractor
 * is doing. `cabYaw` is the tractor's heading.
 */
export function alignTrailerToRoad(
  pivot: THREE.Object3D,
  cabYaw: number,
  deltaYaw: number,
  x: number,
  z: number,
  groundYAt: (x: number, z: number) => number,
  reach: number,
): void {
  const parent = pivot.parent;
  if (!parent || !(reach > 0)) return;
  const yaw = cabYaw + deltaYaw;
  const fx = Math.cos(yaw), fz = -Math.sin(yaw);
  const rx = Math.sin(yaw), rz = Math.cos(yaw);
  const ahead = groundYAt(x + fx * reach, z + fz * reach);
  const behind = groundYAt(x - fx * reach, z - fz * reach);
  const left = groundYAt(x - rx * reach, z - rz * reach);
  const right = groundYAt(x + rx * reach, z + rz * reach);
  const span = 2 * reach * CELL_SIZE;
  const tanPitch = (ahead - behind) / span;
  const tanRight = (right - left) / span;
  if (![ahead, behind, left, right].every(Number.isFinite)) return;
  alignForward.set(fx, tanPitch, fz).normalize();
  alignUp.set(-(tanPitch * fx + tanRight * rx), 1, -(tanPitch * fz + tanRight * rz)).normalize();
  alignRight.crossVectors(alignForward, alignUp).normalize();
  alignUp.crossVectors(alignRight, alignForward).normalize();
  alignMatrix.makeBasis(alignForward, alignUp, alignRight);
  alignQuat.setFromRotationMatrix(alignMatrix);
  parent.updateWorldMatrix(true, false);
  parent.getWorldQuaternion(parentQuat);
  pivot.quaternion.copy(parentQuat).invert().multiply(alignQuat);
}
