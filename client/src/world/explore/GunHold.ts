import * as THREE from 'three';
import type { GunShape } from './PlayerWallet.js';

/**
 * How a gun is held. Guns are built in metres with the pistol grip at the
 * origin, the barrel along +X and the sights up along +Y (see createGun).
 */
export interface GunHold {
  /** Held with both hands: the left hand comes up under the forend. */
  twoHanded: boolean;
  /** Where the left hand cradles the gun, in gun metres: the handguard, forend or pump. */
  forend: readonly [number, number, number];
  /** Where the butt plate meets the shoulder, in gun metres (stocked guns); null for guns without a stock. */
  butt: readonly [number, number, number] | null;
}

/**
 * Per-gun hold specs. A new gun model only needs an entry here (or falls back to
 * its shape's default) to be held properly: the carry and aim poses place the
 * right hand on the grip and the left hand on `forend` from these points.
 */
export const GUN_HOLDS: Record<GunShape, GunHold> = {
  pistol: { twoHanded: false, forend: [0.06, -0.03, 0], butt: null },
  revolver: { twoHanded: false, forend: [0.07, -0.03, 0], butt: null },
  // Compact: the left hand cups the magazine / front of the receiver from below.
  smg: { twoHanded: true, forend: [0.12, -0.035, 0], butt: null },
  // The wooden pump under the barrel.
  shotgun: { twoHanded: true, forend: [0.30, -0.012, 0], butt: [-0.27, -0.025, 0] },
  // The AK-74's lower wooden handguard.
  rifle: { twoHanded: true, forend: [0.31, -0.012, 0], butt: [-0.31, -0.035, 0] },
  // The AWM's forend ahead of the magazine; its butt plate sits at the rear of the thumbhole stock.
  sniper: { twoHanded: true, forend: [0.36, -0.012, 0], butt: [-0.26, -0.02, 0] },
  // The HK416's railed handguard, held like the AK-74's (same grip frame and length).
  hk416: { twoHanded: true, forend: [0.31, -0.012, 0], butt: [-0.35, -0.035, 0] },
};

export const gunHold = (shape: GunShape | null | undefined): GunHold | null => (shape ? GUN_HOLDS[shape] ?? null : null);

/** Whether the character holds this gun with both hands (rifle, shotgun, SMG). */
export function isTwoHandedGun(shape: GunShape | null | undefined): boolean {
  return !!gunHold(shape)?.twoHanded;
}

type V3 = readonly [number, number, number];

/**
 * Where a two-handed gun sits on the body, in metres in the avatar's own frame
 * (+X ahead, +Y up, +Z the character's right), measured from the middle of the
 * shoulders. The pose blends from `carry` to `aim` as the gun comes up.
 */
export interface TwoHandedStance {
  /** The grip in the right hand. */
  grip: V3;
  /** The way the barrel points. */
  barrel: V3;
  /** How far the gun rolls about its barrel, radians; positive tips the sights toward the left. */
  roll: number;
}

export const TWO_HANDED_CARRY: TwoHandedStance = {
  grip: [0.20, -0.27, 0.13],
  barrel: [0.80, -0.36, -0.48],
  roll: 0.25,
};

export const TWO_HANDED_AIM: TwoHandedStance = {
  grip: [0.27, -0.13, 0.075],
  barrel: [1, 0, 0],
  roll: 0,
};

/** A gun's orientation from its barrel direction and roll, as a quaternion (gun frame → body frame). */
export function gunOrientation(barrel: THREE.Vector3, roll: number, out = new THREE.Quaternion()): THREE.Quaternion {
  const x = barrel.clone().normalize();
  const side = new THREE.Vector3().crossVectors(x, THREE.Object3D.DEFAULT_UP);
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
  side.normalize();
  const up = new THREE.Vector3().crossVectors(side, x).normalize();
  out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, side));
  if (roll) out.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), roll));
  return out;
}
