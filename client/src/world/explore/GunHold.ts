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
 * Per-gun hold specs measured directly from the GLB models. A new gun model only
 * needs an entry here (or falls back to its shape's default) to be held properly:
 * the carry and aim poses place the right hand on the grip and the left hand on
 * `forend` from these points.
 */
export const GUN_HOLDS: Record<GunShape, GunHold> = {
  pistol: { twoHanded: false, forend: [0.06, -0.03, 0], butt: null },
  revolver: { twoHanded: false, forend: [0.07, -0.03, 0], butt: null },
  // Uzi: left hand cups the front receiver / lower guard ahead of the grip.
  smg: { twoHanded: true, forend: [0.135, -0.025, 0], butt: [-0.20, 0.06, 0] },
  // Pump shotgun: center underside of the wooden pump forend (x=0.295..0.437, minY=-0.004).
  shotgun: { twoHanded: true, forend: [0.36, -0.004, 0], butt: [-0.28, -0.045, 0] },
  // AK-74: underside of the lower wooden handguard ahead of the magazine (x=0.261..0.440, minY=0.002).
  rifle: { twoHanded: true, forend: [0.35, 0.005, -0.012], butt: [-0.32, -0.005, -0.012] },
  // AWM sniper: underside of the forend ahead of the magazine (x=0.24..0.45, minY=0.054..0.085).
  sniper: { twoHanded: true, forend: [0.34, 0.072, 0], butt: [-0.27, 0.05, 0] },
  // HK416: underside of the railed handguard ahead of the magazine (x=0.28..0.50, minY=0.001).
  hk416: { twoHanded: true, forend: [0.36, 0.0, -0.008], butt: [-0.365, -0.015, -0.02] },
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
  grip: [0.14, -0.29, 0.11],
  barrel: [0.75, -0.34, -0.56],
  roll: 0.22,
};

export const TWO_HANDED_AIM: TwoHandedStance = {
  grip: [0.19, -0.10, 0.105],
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
