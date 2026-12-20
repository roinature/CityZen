import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { Rideable } from './CarManager.js';

export type DoorSide = -1 | 1;
interface Door {
  pivot: THREE.Group;
  side: DoorSide;
  open: boolean;
  /** Seconds to hold fully open before automatically closing; null leaves it alone. */
  hold: number | null;
}
const doors = new WeakMap<THREE.Object3D, Door[]>();
const animating = new Set<THREE.Object3D>();
const OPEN_ANGLE = Math.PI * .38;
const SPEED = 3.4;

/** The prepared Civic's geometry is baked at 0.52 of its unit-length source. */
export function createCivicDoorPivots(root: THREE.Group): Record<DoorSide, THREE.Group> {
  const make = (side: DoorSide) => {
    const pivot = new THREE.Group();
    pivot.name = side === 1 ? 'door-left' : 'door-right';
    pivot.position.set(.196 * .52, .075 * .52, side * .19 * .52);
    root.add(pivot);
    return { pivot, side, open: false, hold: null } satisfies Door;
  };
  const left = make(1), right = make(-1);
  doors.set(root, [left, right]);
  return { 1: left.pivot, [-1]: right.pivot };
}

export function hasVehicleDoors(root: THREE.Object3D | undefined): boolean {
  return !!root && doors.has(root);
}

export function vehicleDoorIsOpen(root: THREE.Object3D, side: DoorSide): boolean {
  return doors.get(root)?.find(door => door.side === side)?.open ?? false;
}

/** Keep this car out of static traffic batches until both doors are shut. */
export function vehicleDoorsInUse(root: THREE.Object3D): boolean {
  return doors.get(root)?.some(door => door.open || Math.abs(door.pivot.rotation.y) > 1e-6) ?? false;
}

export function setVehicleDoor(root: THREE.Object3D, side: DoorSide, open: boolean, closeAfter: number | null = null): boolean {
  const door = doors.get(root)?.find(door => door.side === side);
  if (!door) return false;
  door.open = open;
  door.hold = open ? closeAfter : null;
  animating.add(root);
  return true;
}

export function toggleVehicleDoor(root: THREE.Object3D, side: DoorSide): void {
  setVehicleDoor(root, side, !vehicleDoorIsOpen(root, side));
}

/** Uses real frame time, so interaction keeps working when the city is paused. */
export function updateVehicleDoors(dt: number): void {
  dt = Math.max(0, Math.min(dt, .05));
  for (const root of animating) {
    let pending = false;
    for (const door of doors.get(root) ?? []) {
      // +X is the nose: the trailing edge swings outwards on each side.
      const target = door.open ? door.side * OPEN_ANGLE : 0;
      const delta = target - door.pivot.rotation.y;
      if (Math.abs(delta) > 1e-6) {
        door.pivot.rotation.y += Math.sign(delta) * Math.min(Math.abs(delta), SPEED * dt);
        pending = true;
      } else if (door.open && door.hold !== null) {
        door.hold -= dt;
        if (door.hold <= 0) { door.open = false; door.hold = null; }
        pending = true;
      }
    }
    if (!pending) animating.delete(root);
  }
}

export function disposeVehicleDoors(root: THREE.Object3D): void {
  animating.delete(root);
  doors.delete(root);
}

/** Measure the closed body, even when boarding through an already open door. */
export function closedVehicleBounds(root: THREE.Object3D): THREE.Box3 {
  const rig = doors.get(root) ?? [];
  const angles = rig.map(door => door.pivot.rotation.y);
  for (const door of rig) door.pivot.rotation.y = 0;
  root.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3();
  root.traverse(node => {
    if (node instanceof THREE.Mesh && node.name !== 'contact-shadow') bounds.expandByObject(node, false);
  });
  rig.forEach((door, i) => { door.pivot.rotation.y = angles[i]; });
  root.updateWorldMatrix(true, true);
  return bounds;
}

/** Choose the side the walker is beside, using the rideable's region coordinates. */
export function vehicleDoorSide(car: Rideable, x: number, z: number): DoorSide {
  return (x - car.x) * Math.sin(car.yaw) + (z - car.z) * Math.cos(car.yaw) < 0 ? -1 : 1;
}

/** Only a stopped car's side doors can be operated on foot, within arm's reach. */
export function nearbyVehicleDoor(cars: readonly Rideable[], x: number, z: number): { target: Rideable; side: DoorSide } | null {
  let best: { target: Rideable; side: DoorSide } | null = null;
  let distance = .28;
  for (const target of cars) {
    if (!hasVehicleDoors(target.mesh) || Math.abs(target.v) > .02) continue;
    const dx = x - target.x, dz = z - target.z;
    const along = dx * Math.cos(target.yaw) - dz * Math.sin(target.yaw);
    const across = dx * Math.sin(target.yaw) + dz * Math.cos(target.yaw);
    const side = vehicleDoorSide(target, x, z);
    const halfWidth = .19 * .52 * target.mesh.scale.x / CELL_SIZE;
    const d = Math.hypot(along, across - side * halfWidth);
    if (d < distance) { distance = d; best = { target, side }; }
  }
  return best;
}
