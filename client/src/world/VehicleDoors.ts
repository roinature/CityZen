import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { Rideable } from './CarManager.js';
import { VEHICLE_CABINS, vehicleCabin } from './VehicleCabins.js';

export type DoorSide = -1 | 1;
export type DoorRow = 'front' | 'rear';
interface Door {
  pivot: THREE.Group;
  side: DoorSide;
  row: DoorRow;
  center: number;
  open: boolean;
  /** Seconds to hold fully open before automatically closing; null leaves it alone. */
  hold: number | null;
  lift: boolean;
  controlled?: boolean;
}
const doors = new WeakMap<THREE.Object3D, Door[]>();
const animating = new Set<THREE.Object3D>();
const OPEN_ANGLE = Math.PI * .38;
const SPEED = 3.4;

/** The prepared Civic's geometry is baked at 0.52 of its unit-length source. */
export function createCivicDoorPivots(root: THREE.Group): Record<DoorSide, THREE.Group> {
  return createVehicleDoorPivots(root, 'civic');
}

export function createVehicleDoorPivots(root: THREE.Group, model: keyof typeof VEHICLE_CABINS, row: DoorRow = 'front'): Record<DoorSide, THREE.Group> {
  const cabin = VEHICLE_CABINS[model];
  if (row === 'rear' && !cabin.rear) throw new Error(`${model} has no rear doors`);
  const hinge = row === 'rear' ? cabin.rear!.hinge : cabin.hinge;
  const make = (side: DoorSide) => {
    const pivot = new THREE.Group();
    pivot.name = `door-${row === 'rear' ? 'rear-' : ''}${side === 1 ? 'left' : 'right'}`;
    pivot.position.set(hinge[0], hinge[1], side * hinge[2]);
    root.add(pivot);
    return { pivot, side, row, center: row === 'rear' ? cabin.rear!.center : cabin.frontCenter ?? 0,
      open: false, hold: null, lift: !!cabin.lift } satisfies Door;
  };
  const left = make(1), right = make(-1);
  doors.set(root, [...(doors.get(root) ?? []), left, right]);
  return { 1: left.pivot, [-1]: right.pivot };
}

export function hasVehicleDoors(root: THREE.Object3D | undefined): boolean {
  return !!root && doors.has(root);
}

export function vehicleDoorIsOpen(root: THREE.Object3D, side: DoorSide, row: DoorRow = 'front'): boolean {
  return doors.get(root)?.find(door => door.side === side && door.row === row)?.open ?? false;
}

/** The actual moving grip point, including the instance's scale, slope and door swing. */
export function vehicleDoorHandle(root: THREE.Object3D, side: DoorSide, row: DoorRow = 'front', out = new THREE.Vector3()): THREE.Vector3 {
  const door = doors.get(root)?.find(door => door.side === side && door.row === row);
  const cabin = vehicleCabin(root);
  const handle = row === 'rear' ? cabin?.rear?.handle : cabin?.handle;
  if (!door || !handle) return root.getWorldPosition(out);
  out.set(handle[0], handle[1], side * handle[2]).sub(door.pivot.position);
  return door.pivot.localToWorld(out);
}

export function vehicleDoorOpenness(root: THREE.Object3D, side: DoorSide, row: DoorRow = 'front'): number {
  const door = doors.get(root)?.find(door => door.side === side && door.row === row);
  return door ? Math.abs(door.pivot.rotation[door.lift ? 'z' : 'y']) / OPEN_ANGLE : 0;
}

/** Keep this car out of static traffic batches until both doors are shut. */
export function vehicleDoorsInUse(root: THREE.Object3D): boolean {
  return doors.get(root)?.some(door => door.open || Math.abs(door.pivot.rotation.y) + Math.abs(door.pivot.rotation.z) > 1e-6) ?? false;
}

export function setVehicleDoor(root: THREE.Object3D, side: DoorSide, open: boolean, closeAfter: number | null = null, row: DoorRow = 'front'): boolean {
  const door = doors.get(root)?.find(door => door.side === side && door.row === row);
  if (!door) return false;
  door.open = open;
  door.controlled = false;
  door.hold = open ? closeAfter : null;
  animating.add(root);
  return true;
}

/** During a hand pull, the character and door share one animation clock. */
export function poseVehicleDoor(root: THREE.Object3D, side: DoorSide, progress: number, row: DoorRow = 'front'): void {
  const door = doors.get(root)?.find(door => door.side === side && door.row === row);
  if (!door) return;
  door.controlled = true;
  const angle = THREE.MathUtils.clamp(progress, 0, 1) * OPEN_ANGLE;
  door.pivot.rotation[door.lift ? 'z' : 'y'] = (door.lift ? -1 : side) * angle;
  if (door.lift) door.pivot.rotation.y = angle / OPEN_ANGLE * side * .16;
  animating.add(root);
}

export function toggleVehicleDoor(root: THREE.Object3D, side: DoorSide, row: DoorRow = 'front'): void {
  setVehicleDoor(root, side, !vehicleDoorIsOpen(root, side, row), null, row);
}

/** Shut passenger doors behind the player, including any manually opened rear doors. */
export function autoCloseVehicleDoors(root: THREE.Object3D, delay: number): void {
  for (const door of doors.get(root) ?? []) {
    if (door.open) setVehicleDoor(root, door.side, true, delay, door.row);
  }
}

/** Uses real frame time, so interaction keeps working when the city is paused. */
export function updateVehicleDoors(dt: number): void {
  dt = Math.max(0, Math.min(dt, .05));
  for (const root of animating) {
    let pending = false;
    for (const door of doors.get(root) ?? []) {
      if (door.controlled) { pending = true; continue; }
      // +X is the nose: the trailing edge swings outwards on each side.
      const target = door.open ? (door.lift ? -1 : door.side) * OPEN_ANGLE : 0;
      const axis = door.lift ? 'z' : 'y';
      const delta = target - door.pivot.rotation[axis];
      if (Math.abs(delta) > 1e-6) {
        door.pivot.rotation[axis] += Math.sign(delta) * Math.min(Math.abs(delta), SPEED * dt);
        if (door.lift) door.pivot.rotation.y = -door.pivot.rotation.z / OPEN_ANGLE * door.side * .16;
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
  const angles = rig.map(door => door.pivot.rotation.clone());
  for (const door of rig) door.pivot.rotation.set(0, 0, 0);
  root.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3();
  root.traverse(node => {
    if (node instanceof THREE.Mesh && node.name !== 'contact-shadow') bounds.expandByObject(node, false);
  });
  rig.forEach((door, i) => { door.pivot.rotation.copy(angles[i]); });
  root.updateWorldMatrix(true, true);
  return bounds;
}

/** Choose the side the walker is beside, using the rideable's region coordinates. */
export function vehicleDoorSide(car: Rideable, x: number, z: number): DoorSide {
  return (x - car.x) * Math.sin(car.yaw) + (z - car.z) * Math.cos(car.yaw) < 0 ? -1 : 1;
}

/** Only a stopped car's side doors can be operated on foot, within arm's reach. */
export function nearbyVehicleDoor(cars: readonly (Rideable & { readonly leaving?: number })[], x: number, z: number): { target: Rideable; side: DoorSide; row: DoorRow } | null {
  let best: { target: Rideable; side: DoorSide; row: DoorRow } | null = null;
  let distance = .28;
  for (const target of cars) {
    if ((target.leaving ?? -1) >= 0 || !hasVehicleDoors(target.mesh) || Math.abs(target.v) > .02) continue;
    const dx = x - target.x, dz = z - target.z;
    const along = dx * Math.cos(target.yaw) - dz * Math.sin(target.yaw);
    const across = dx * Math.sin(target.yaw) + dz * Math.cos(target.yaw);
    const side = vehicleDoorSide(target, x, z);
    const halfWidth = (vehicleCabin(target.mesh)?.hinge[2] ?? .19 * .52) * target.mesh.scale.x / CELL_SIZE;
    for (const door of doors.get(target.mesh) ?? []) {
      if (door.side !== side) continue;
      let d = Math.hypot(along - door.center * target.mesh.scale.x / CELL_SIZE, across - side * halfWidth);
      // An open rear door's handle can swing beside the front door. Keep the
      // door being held selectable at its live position, rather than selecting
      // the neighbouring closed door when the player tries to push it shut.
      if (door.open || Math.abs(door.pivot.rotation.y) + Math.abs(door.pivot.rotation.z) > 1e-6) {
        const cabin = vehicleCabin(target.mesh);
        const handle = door.row === 'rear' ? cabin?.rear?.handle : cabin?.handle;
        if (handle) {
          const grip = new THREE.Vector3(handle[0], handle[1], side * handle[2])
            .sub(door.pivot.position).applyEuler(door.pivot.rotation).add(door.pivot.position);
          d = Math.min(d, Math.hypot(along - grip.x * target.mesh.scale.x / CELL_SIZE, across - grip.z * target.mesh.scale.z / CELL_SIZE));
        }
      }
      if (d < distance) { distance = d; best = { target, side, row: door.row }; }
    }
  }
  return best;
}
