import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { rampGeometry } from './FoundationRamps.js';
import { vesselCollision, vesselPoint, type DockedVesselAccess } from './VesselDecks.js';

// Measured from passenger-ferry.pipe, whose constants these mirror. The ferry faces +X;
// its boarding gate is on the +Z side, and the stair to the sun deck on the -Z side.
const MAIN_DECK = .0752;
const SUN_DECK = .1492;
const STERN = -.437;
const CABIN_AFT = -.262;
const SUN_AFT = -.266;
const UPPER_AFT = -.085;
const RAIL = .125;
const SUN_RAIL = .1175;
const RAIL_THICKNESS = .008;
/** Solid height of the rails: enough to keep a walker in, whatever their drawn height. */
const GUARD = .09;
const GATE_X = -.372;
const GATE_HALF_WIDTH = .054;
const STAIR = { x0: -.366, x1: -.258, z0: -.116, z1: -.022 };
const GANGWAY_IN = .124;
const GANGWAY_OUT = .285;
const GANGWAY_END = .335;
const HANDRAIL = .085;

/** Where a passenger stands, in the ferry's own frame: along, across, and the deck's height. */
export interface FerryDeckSpot {
  along: number;
  across: number;
  y: number;
}

/** Amidships on the sun deck, between the benches. */
export const FERRY_SUN_DECK_SPOT: FerryDeckSpot = { along: -.18, across: 0, y: SUN_DECK };

/** Where someone at (x, z) stands once the ferry sails: by them on the same deck, or the sun deck from anywhere else. */
export function ferryDeckSpot(x: number, z: number, ferry: { x: number; z: number; yaw: number }): FerryDeckSpot {
  const fx = Math.cos(ferry.yaw), fz = -Math.sin(ferry.yaw);
  const dx = x - ferry.x, dz = z - ferry.z;
  const along = dx * fx + dz * fz, across = -dx * fz + dz * fx;
  if (along > STERN && along < CABIN_AFT && across > STAIR.z1 && across < RAIL) {
    return { along: THREE.MathUtils.clamp(along, -.39, -.305), across: THREE.MathUtils.clamp(across, .025, .08), y: MAIN_DECK };
  }
  if (along > STAIR.x1 && along < UPPER_AFT && Math.abs(across) < SUN_RAIL) {
    return { along: THREE.MathUtils.clamp(along, -.215, -.13), across: THREE.MathUtils.clamp(across, -.045, .045), y: SUN_DECK };
  }
  return { ...FERRY_SUN_DECK_SPOT };
}

export function ferryGangwayLanding(x: number, z: number, yaw: number): [number, number] {
  return vesselPoint(x, z, yaw, GATE_X, GANGWAY_END - .015);
}

/** The aft deck, the stair and the sun deck of a moored ferry, and a gangway from the terminal's finger pier. */
export function createDockedFerryAccess(
  x: number, z: number, yaw: number, waterY: number, pierY: number,
): DockedVesselAccess {
  const { base, boxes, add } = vesselCollision(x, z, yaw, waterY);
  const pier = pierY - base;
  const deck = (x0: number, x1: number, z0: number, z1: number, y: number) =>
    add(x0, x1, z0, z1, y, true, y - .008);
  const wall = (x0: number, x1: number, z0: number, z1: number, bottom: number, top: number) =>
    add(x0, x1, z0, z1, top, false, bottom);
  const guard = (x0: number, x1: number, z0: number, z1: number, y: number) => wall(x0, x1, z0, z1, y, y + GUARD);
  const gate0 = GATE_X - GATE_HALF_WIDTH, gate1 = GATE_X + GATE_HALF_WIDTH;

  deck(STERN, CABIN_AFT, -RAIL - .004, RAIL + .004, MAIN_DECK);
  guard(STERN, STERN + RAIL_THICKNESS, -RAIL, RAIL, MAIN_DECK);
  guard(STERN, CABIN_AFT, -RAIL - RAIL_THICKNESS, -RAIL, MAIN_DECK);
  guard(STERN, gate0, RAIL, RAIL + RAIL_THICKNESS, MAIN_DECK);
  guard(gate1, CABIN_AFT, RAIL, RAIL + RAIL_THICKNESS, MAIN_DECK);
  wall(CABIN_AFT, .25, -.12, .12, MAIN_DECK - .01, .142);

  add(STAIR.x0, STAIR.x1, STAIR.z0, STAIR.z1, SUN_DECK, true, MAIN_DECK - .01, { low: MAIN_DECK, dirX: 1, dirZ: 0 });
  deck(SUN_AFT, UPPER_AFT, -.123, .123, SUN_DECK);
  for (const side of [-1, 1]) {
    const inner = side * SUN_RAIL, outer = side * (SUN_RAIL + RAIL_THICKNESS);
    guard(SUN_AFT, UPPER_AFT, Math.min(inner, outer), Math.max(inner, outer), SUN_DECK);
  }
  guard(SUN_AFT, SUN_AFT + RAIL_THICKNESS, STAIR.z1 + .004, SUN_RAIL, SUN_DECK);
  wall(UPPER_AFT, .24, -.101, .101, SUN_DECK - .01, .21);
  // Benches face each other from along the rails.
  wall(-.238, -.098, .088, SUN_RAIL, SUN_DECK, SUN_DECK + .07);
  wall(-.164, -.098, -SUN_RAIL, -.088, SUN_DECK, SUN_DECK + .07);

  const low = Math.min(MAIN_DECK, pier);
  add(gate0, gate1, GANGWAY_IN, GANGWAY_OUT, Math.max(MAIN_DECK, pier), true, low - .012,
    { low, dirX: 0, dirZ: pier >= MAIN_DECK ? 1 : -1 });
  deck(gate0, gate1, GANGWAY_OUT - .005, GANGWAY_END, pier);

  const group = new THREE.Group();
  group.name = 'ferry-gangway';
  group.position.set(x * CELL_SIZE, waterY, z * CELL_SIZE);
  group.rotation.y = yaw;
  group.scale.setScalar(CELL_SIZE);
  const aluminum = new THREE.MeshStandardMaterial({ color: 0x9aabb0, roughness: .56, metalness: .3 });
  const ramp = new THREE.Mesh(rampGeometry([{
    startX: gate1, startZ: GANGWAY_IN, dirX: 0, dirZ: 1, outX: -1, outZ: 0,
    length: GANGWAY_OUT - GANGWAY_IN, landing: GANGWAY_END - GANGWAY_OUT, width: GATE_HALF_WIDTH * 2,
    low: MAIN_DECK + .002, top: pier + .002, bottom: low - .006,
  }]).scale(1 / CELL_SIZE, 1, 1 / CELL_SIZE), aluminum);
  ramp.receiveShadow = true;
  group.add(ramp);
  const beam = (a: THREE.Vector3, b: THREE.Vector3) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(.0025, .0025, a.distanceTo(b), 6), aluminum);
    mesh.position.copy(a).add(b).multiplyScalar(.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(mesh);
  };
  const start = GANGWAY_IN + .012, end = GANGWAY_OUT - .01;
  const yAt = (across: number) => THREE.MathUtils.mapLinear(across, GANGWAY_IN, GANGWAY_OUT, MAIN_DECK, pier);
  for (const edge of [gate0, gate1]) {
    for (const across of [start, end]) {
      beam(new THREE.Vector3(edge, yAt(across), across), new THREE.Vector3(edge, yAt(across) + HANDRAIL, across));
    }
    for (const height of [HANDRAIL / 2, HANDRAIL]) {
      beam(new THREE.Vector3(edge, yAt(start) + height, start), new THREE.Vector3(edge, yAt(end) + height, end));
    }
  }

  return { group, boxes, pierY, dispose() {
    group.removeFromParent();
    for (const child of group.children) if (child instanceof THREE.Mesh) child.geometry.dispose();
    aluminum.dispose();
  } };
}
