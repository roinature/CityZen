import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { rampGeometry } from './FoundationRamps.js';
import type { Obstacle } from './explore/ObstacleMap.js';

const STERN_PLATFORM = .035;
const AFT_DECK = .087;
const SIDE_DECK = .102;
const SUN_DECK = .223;
const GANGWAY_X = -.855;
const GANGWAY_IN = .108;
const GANGWAY_OUT = .36;
const GANGWAY_END = .45;
const GANGWAY_HALF_WIDTH = .075;

export interface DockedYachtAccess {
  group: THREE.Group;
  boxes: readonly Obstacle[];
  pierY: number;
  dispose(): void;
}

/** The supplied superyacht faces +X. The marina is on its local +Z side. */
export function yachtGangwayLanding(x: number, z: number, yaw: number): [number, number] {
  const fx = Math.round(Math.cos(yaw)), fz = Math.round(-Math.sin(yaw));
  return [x + fx * GANGWAY_X - fz * GANGWAY_END, z + fz * GANGWAY_X + fx * GANGWAY_END];
}

/** Walkable exterior decks measured against the traffic model at its in-game scale. */
export function createDockedYachtAccess(
  x: number, z: number, yaw: number, waterY: number, pierY: number,
): DockedYachtAccess {
  const base = waterY / CELL_SIZE;
  const pier = pierY - base;
  const fx = Math.round(Math.cos(yaw)), fz = Math.round(-Math.sin(yaw));
  const boxes: Obstacle[] = [];
  const add = (x0: number, x1: number, z0: number, z1: number, top: number, walkable: boolean,
    bottom?: number, slope?: Obstacle['slope']) => {
    const a = [x + fx * x0 - fz * z0, z + fz * x0 + fx * z0];
    const b = [x + fx * x1 - fz * z1, z + fz * x1 + fx * z1];
    boxes.push({
      x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]),
      z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]),
      base, top, walkable, bottom: bottom === undefined ? undefined : base + bottom,
      slope: slope && {
        low: slope.low,
        dirX: fx * slope.dirX - fz * slope.dirZ,
        dirZ: fz * slope.dirX + fx * slope.dirZ,
      },
    });
  };
  const deck = (x0: number, x1: number, z0: number, z1: number, y: number) =>
    add(x0, x1, z0, z1, y, true, y - .012);
  const wall = (x0: number, x1: number, z0: number, z1: number, bottom: number, top: number) =>
    add(x0, x1, z0, z1, top, false, bottom);

  deck(-.92, -.794, -.165, .166, STERN_PLATFORM);
  deck(-.74, -.49, -.167, .167, AFT_DECK);
  for (const side of [-1, 1]) {
    const inner = side * .064, outer = side * .163;
    add(-.82, -.72, Math.min(inner, outer), Math.max(inner, outer), AFT_DECK, true, STERN_PLATFORM - .01,
      { low: STERN_PLATFORM, dirX: 1, dirZ: 0 });
  }
  // The port-side promenade leads around the cabin to the foredeck.
  deck(-.54, .62, -.187, -.085, SIDE_DECK);
  deck(.56, .744, -.154, .14, .132);
  deck(.69, .82, -.099, .098, SIDE_DECK);
  wall(-.771, -.628, -.062, .062, AFT_DECK, .158);
  wall(-.437, .54, -.083, .085, AFT_DECK - .01, .211);

  const stairX = -.551, stairEnd = -.352, stairInner = .034, stairOuter = .177;
  add(stairX, stairEnd, stairInner, stairOuter, SUN_DECK, true, AFT_DECK - .012,
    { low: AFT_DECK, dirX: 1, dirZ: 0 });
  deck(stairEnd, .046, -.095, .17, SUN_DECK);
  wall(-.265, -.15, -.093, -.056, SUN_DECK, .299);
  wall(.006, .047, -.072, .08, SUN_DECK, .286);

  const gangwayX0 = GANGWAY_X - GANGWAY_HALF_WIDTH, gangwayX1 = GANGWAY_X + GANGWAY_HALF_WIDTH;
  // Let a player step across the overlap at either end without a lip at the hull or pier.
  const gangwayTop = Math.max(STERN_PLATFORM, pier);
  add(gangwayX0, gangwayX1, GANGWAY_IN, GANGWAY_OUT, gangwayTop, true, Math.min(STERN_PLATFORM, pier) - .013,
    { low: Math.min(STERN_PLATFORM, pier), dirX: 0, dirZ: pier >= STERN_PLATFORM ? 1 : -1 });
  deck(gangwayX0, gangwayX1, GANGWAY_OUT - .01, GANGWAY_END, pier);

  const group = new THREE.Group();
  group.name = 'superyacht-gangway';
  group.position.set(x * CELL_SIZE, waterY, z * CELL_SIZE);
  group.rotation.y = yaw;
  group.scale.setScalar(CELL_SIZE);

  const aluminum = new THREE.MeshStandardMaterial({ color: 0x9aabb0, roughness: .56, metalness: .3 });
  const teak = new THREE.MeshStandardMaterial({ color: 0x927051, roughness: .78 });
  const deckMesh = new THREE.Mesh(rampGeometry([{
    startX: gangwayX1, startZ: GANGWAY_IN, dirX: 0, dirZ: 1, outX: -1, outZ: 0,
    length: GANGWAY_OUT - GANGWAY_IN, landing: GANGWAY_END - GANGWAY_OUT,
    width: GANGWAY_HALF_WIDTH * 2, low: STERN_PLATFORM, top: pier, bottom: Math.min(STERN_PLATFORM, pier) - .009,
  }]).scale(1 / CELL_SIZE, 1, 1 / CELL_SIZE), aluminum);
  deckMesh.receiveShadow = true;
  group.add(deckMesh);
  const beam = (a: THREE.Vector3, b: THREE.Vector3) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.003, .003, a.distanceTo(b), 6), aluminum);
    post.position.copy(a).add(b).multiplyScalar(.5);
    post.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(post);
  };
  for (const edge of [gangwayX0, gangwayX1]) {
    // Leave the rails clear of the deck at either end of the gangway.
    const railStart = GANGWAY_IN + .047, railEnd = GANGWAY_OUT - .01;
    const railY = (z: number) => STERN_PLATFORM + (pier - STERN_PLATFORM) * (z - GANGWAY_IN) / (GANGWAY_OUT - GANGWAY_IN);
    for (const z of [railStart, railEnd]) beam(new THREE.Vector3(edge, railY(z), z), new THREE.Vector3(edge, railY(z) + .091, z));
    beam(new THREE.Vector3(edge, railY(railStart) + .091, railStart), new THREE.Vector3(edge, railY(railEnd) + .091, railEnd));
  }

  for (let step = 0; step < 7; step++) {
    const tread = (stairEnd - stairX) / 7;
    const y = AFT_DECK + (SUN_DECK - AFT_DECK) * (step + 1) / 7;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(tread + .005, .01, stairOuter - stairInner), teak);
    mesh.position.set(stairX + tread * (step + .5), y - .005, (stairInner + stairOuter) / 2);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return { group, boxes, pierY, dispose() {
    group.removeFromParent();
    for (const child of group.children) if (child instanceof THREE.Mesh) child.geometry.dispose();
    aluminum.dispose();
    teak.dispose();
  } };
}
