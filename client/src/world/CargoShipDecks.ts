import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { rampGeometry } from './FoundationRamps.js';
import { FREIGHT_BERTH_GAP, FREIGHT_SHIP_LENGTH } from './MaritimeLayout.js';
import { vesselCollision, vesselPoint, type DockedVesselAccess } from './VesselDecks.js';

export const CARGO_DECK_HEIGHT = .055 * FREIGHT_SHIP_LENGTH;
const AFT = -1.47;
const FORE = 1.55;
const EDGE = .462;
const INNER = .275;
const LOOKOUT = 1.285;
const GATE_X = 1.415;
const GATE_HALF_WIDTH = .092;
const GANGWAY_IN = .404;
const GANGWAY_HINGE = EDGE + .046;
const GANGWAY_OUT = FREIGHT_BERTH_GAP + .034;
const GANGWAY_END = FREIGHT_BERTH_GAP + .205;
const RAIL_HEIGHT = .094;

function rail(group: THREE.Group, material: THREE.Material, a: [number, number, number], b: [number, number, number]): void {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(.004, .004, start.distanceTo(end), 6), material);
  mesh.position.copy(start).lerp(end, .5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.sub(start).normalize());
  group.add(mesh);
}

function guard(group: THREE.Group, material: THREE.Material, x0: number, z0: number, x1: number, z1: number): void {
  const posts = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / .31);
  for (let i = 0; i <= posts; i++) {
    const x = THREE.MathUtils.lerp(x0, x1, i / posts), z = THREE.MathUtils.lerp(z0, z1, i / posts);
    rail(group, material, [x, CARGO_DECK_HEIGHT, z], [x, CARGO_DECK_HEIGHT + RAIL_HEIGHT, z]);
  }
  for (const h of [.047, RAIL_HEIGHT]) {
    rail(group, material, [x0, CARGO_DECK_HEIGHT + h, z0], [x1, CARGO_DECK_HEIGHT + h, z1]);
  }
}

export function addCargoWeatherDeck(ship: THREE.Group): void {
  const deck = new THREE.Mesh(new THREE.BoxGeometry(FORE - AFT, .027, EDGE * 2),
    new THREE.MeshStandardMaterial({ color: 0x59656a, roughness: .84 }));
  deck.position.set((AFT + FORE) / 2, CARGO_DECK_HEIGHT - .0135, 0);
  deck.receiveShadow = true;
  ship.add(deck);
  const safety = new THREE.MeshStandardMaterial({ color: 0xe3b947, roughness: .57, metalness: .15 });
  for (const side of [-1, 1]) {
    guard(ship, safety, AFT, side * EDGE, GATE_X - GATE_HALF_WIDTH, side * EDGE);
    guard(ship, safety, GATE_X + GATE_HALF_WIDTH, side * EDGE, FORE, side * EDGE);
    guard(ship, safety, AFT, side * INNER, LOOKOUT, side * INNER);
  }
  guard(ship, safety, LOOKOUT, -INNER, LOOKOUT, INNER);
  guard(ship, safety, FORE, -EDGE, FORE, EDGE);
  guard(ship, safety, AFT, -EDGE, AFT, EDGE);
}

export function cargoGangwayLanding(x: number, z: number, yaw: number, side: number): [number, number] {
  return vesselPoint(x, z, yaw, GATE_X, side * (GANGWAY_END - .035));
}

export function createDockedCargoAccess(
  x: number, z: number, yaw: number, waterY: number, pierY: number, side: number,
): DockedVesselAccess {
  const { base, boxes, add } = vesselCollision(x, z, yaw, waterY);
  const pier = pierY - base;
  const x0 = GATE_X - GATE_HALF_WIDTH, x1 = GATE_X + GATE_HALF_WIDTH;
  const across = (a: number, b: number): [number, number] => side > 0 ? [a, b] : [-b, -a];

  add(AFT, FORE, -EDGE, EDGE, CARGO_DECK_HEIGHT, true, CARGO_DECK_HEIGHT - .027);
  // The rails keep pedestrians clear of the container stacks and the crane landing area.
  add(AFT, LOOKOUT, -INNER, INNER, CARGO_DECK_HEIGHT + RAIL_HEIGHT, false, CARGO_DECK_HEIGHT);
  const barrier = (a: number, b: number, c: number, d: number) =>
    add(a, b, c, d, CARGO_DECK_HEIGHT + RAIL_HEIGHT, false, CARGO_DECK_HEIGHT);
  barrier(AFT, AFT + .009, -EDGE, EDGE);
  barrier(FORE - .009, FORE, -EDGE, EDGE);
  barrier(AFT, FORE, ...across(-EDGE, -EDGE + .009));
  barrier(AFT, x0, ...across(EDGE - .009, EDGE));
  barrier(x1, FORE, ...across(EDGE - .009, EDGE));

  add(x0, x1, ...across(GANGWAY_IN, GANGWAY_HINGE + .005), CARGO_DECK_HEIGHT, true, CARGO_DECK_HEIGHT - .014);
  add(x0, x1, ...across(GANGWAY_HINGE, GANGWAY_OUT), Math.max(pier, CARGO_DECK_HEIGHT), true,
    Math.min(pier, CARGO_DECK_HEIGHT) - .014,
    { low: Math.min(pier, CARGO_DECK_HEIGHT), dirX: 0, dirZ: pier >= CARGO_DECK_HEIGHT ? side : -side });
  add(x0, x1, ...across(GANGWAY_OUT - .005, GANGWAY_END), pier, true, pier - .014);

  const group = new THREE.Group();
  group.name = 'cargo-gangway';
  group.position.set(x * CELL_SIZE, waterY, z * CELL_SIZE);
  group.rotation.y = yaw;
  group.scale.setScalar(CELL_SIZE);
  const steel = new THREE.MeshStandardMaterial({ color: 0x889ca5, roughness: .58, metalness: .28 });
  const safety = new THREE.MeshStandardMaterial({ color: 0xe3b947, roughness: .57, metalness: .15 });
  const ramp = new THREE.Mesh(rampGeometry([{
    startX: side > 0 ? x1 : x0, startZ: side * GANGWAY_HINGE, dirX: 0, dirZ: side, outX: -side, outZ: 0,
    length: GANGWAY_OUT - GANGWAY_HINGE, landing: GANGWAY_END - GANGWAY_OUT, width: x1 - x0,
    low: CARGO_DECK_HEIGHT, top: pier, bottom: Math.min(pier, CARGO_DECK_HEIGHT) - .012,
  }]).scale(1 / CELL_SIZE, 1, 1 / CELL_SIZE), steel);
  ramp.receiveShadow = true;
  const threshold = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, .013, GANGWAY_HINGE - GANGWAY_IN), steel);
  threshold.position.set(GATE_X, CARGO_DECK_HEIGHT - .0065, side * (GANGWAY_HINGE + GANGWAY_IN) / 2);
  threshold.receiveShadow = true;
  group.add(ramp, threshold);

  for (const edge of [x0, x1]) {
    const start = GANGWAY_HINGE, end = GANGWAY_OUT - .012;
    const yAt = (z: number) => THREE.MathUtils.lerp(CARGO_DECK_HEIGHT, pier, (z - GANGWAY_HINGE) / (GANGWAY_OUT - GANGWAY_HINGE));
    for (const z of [start, (start + end) / 2, end]) {
      rail(group, safety, [edge, yAt(z), side * z], [edge, yAt(z) + RAIL_HEIGHT, side * z]);
    }
    rail(group, safety, [edge, yAt(start) + RAIL_HEIGHT, side * start], [edge, yAt(end) + RAIL_HEIGHT, side * end]);
  }
  guard(group, safety, x0, -side * EDGE, x1, -side * EDGE);

  return { group, boxes, pierY, dispose() {
    group.removeFromParent();
    for (const child of group.children) if (child instanceof THREE.Mesh) child.geometry.dispose();
    steel.dispose();
    safety.dispose();
  } };
}
