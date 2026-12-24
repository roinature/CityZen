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
  bat: { twoHanded: false, forend: [0.16, 0, 0], butt: null },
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

/** Two-handed Weaver/isosceles pistol aiming stance (metres from shoulder midpoint). */
export const PISTOL_AIM: TwoHandedStance = {
  grip: [0.42, -0.07, 0.04],
  barrel: [1, 0, 0],
  roll: 0,
};

/** Per-weapon recoil feel: linear kickback, muzzle rise, roll chatter, shoulder punch, and spring dynamics. */
export interface GunRecoilSpec {
  /** Backward kick along the barrel (metres). */
  kickBack: number;
  /** Upward muzzle rise (radians). */
  muzzleRise: number;
  /** Lateral roll kick amplitude (radians). */
  rollKick: number;
  /** Upper-torso / shoulder pitch-back punch (radians). */
  shoulderPunch: number;
  /** Subtle camera pitch kick (radians). */
  cameraKick: number;
  /** Spring stiffness (1/s^2) and damping (1/s). */
  stiffness: number;
  damping: number;
  /** Duration (seconds) of a post-shot manual action (pump or bolt cycle), 0 if semi/auto. */
  actionCycle: number;
}

export const GUN_RECOIL: Record<GunShape, GunRecoilSpec> = {
  bat: { kickBack: 0, muzzleRise: 0, rollKick: 0, shoulderPunch: 0.08, cameraKick: 0.018, stiffness: 180, damping: 16, actionCycle: 0 },
  pistol: { kickBack: 0.032, muzzleRise: 0.17, rollKick: 0.03, shoulderPunch: 0.04, cameraKick: 0.014, stiffness: 260, damping: 20, actionCycle: 0 },
  revolver: { kickBack: 0.046, muzzleRise: 0.25, rollKick: 0.05, shoulderPunch: 0.065, cameraKick: 0.024, stiffness: 210, damping: 17, actionCycle: 0 },
  smg: { kickBack: 0.022, muzzleRise: 0.085, rollKick: 0.055, shoulderPunch: 0.028, cameraKick: 0.008, stiffness: 320, damping: 23, actionCycle: 0 },
  shotgun: { kickBack: 0.075, muzzleRise: 0.26, rollKick: 0.06, shoulderPunch: 0.13, cameraKick: 0.038, stiffness: 150, damping: 14, actionCycle: 0.42 },
  rifle: { kickBack: 0.042, muzzleRise: 0.135, rollKick: 0.045, shoulderPunch: 0.07, cameraKick: 0.016, stiffness: 220, damping: 18, actionCycle: 0 },
  hk416: { kickBack: 0.035, muzzleRise: 0.11, rollKick: 0.035, shoulderPunch: 0.058, cameraKick: 0.013, stiffness: 250, damping: 20, actionCycle: 0 },
  sniper: { kickBack: 0.085, muzzleRise: 0.29, rollKick: 0.05, shoulderPunch: 0.15, cameraKick: 0.045, stiffness: 130, damping: 13, actionCycle: 0.65 },
};

/**
 * Damped spring driving weapon recoil (kickback, muzzle rise, roll, shoulder punch)
 * and post-shot manual action cycles (shotgun pump / sniper bolt).
 */
export class GunRecoilSpring {
  kick = 0;
  private kickVel = 0;
  rise = 0;
  private riseVel = 0;
  roll = 0;
  private rollVel = 0;
  punch = 0;
  private punchVel = 0;
  /** 0 when idle, 0..1 while cycling a pump shotgun or bolt-action sniper. */
  cycle = 0;
  private cycleTime = 0;
  private cycleDuration = 0;
  private rollSign = 1;

  trigger(shape: GunShape): void {
    const spec = GUN_RECOIL[shape];
    this.rollSign = -this.rollSign;
    // Instant velocity + slight immediate displacement so recoil reads on the very first frame.
    this.kick = Math.min(spec.kickBack * 1.6, this.kick + spec.kickBack * 0.45);
    this.kickVel += spec.kickBack * 14;
    this.rise = Math.min(spec.muzzleRise * 1.8, this.rise + spec.muzzleRise * 0.4);
    this.riseVel += spec.muzzleRise * 12;
    this.rollVel += this.rollSign * spec.rollKick * 12;
    this.punch = Math.min(spec.shoulderPunch * 1.6, this.punch + spec.shoulderPunch * 0.4);
    this.punchVel += spec.shoulderPunch * 10;
    if (spec.actionCycle > 0) {
      this.cycleTime = 0;
      this.cycleDuration = spec.actionCycle;
      this.cycle = 0.001;
    }
  }

  update(dt: number, shape: GunShape | null | undefined): void {
    if (dt <= 0) return;
    const clampedDt = Math.min(dt, 0.05);
    const spec = shape ? GUN_RECOIL[shape] : GUN_RECOIL.rifle;
    const step = (val: number, vel: number, k: number, c: number): [number, number] => {
      const acc = -k * val - c * vel;
      const nextVel = vel + acc * clampedDt;
      const nextVal = val + nextVel * clampedDt;
      if (Math.abs(nextVal) < 1e-4 && Math.abs(nextVel) < 1e-3) return [0, 0];
      return [nextVal, nextVel];
    };
    [this.kick, this.kickVel] = step(this.kick, this.kickVel, spec.stiffness, spec.damping);
    [this.rise, this.riseVel] = step(this.rise, this.riseVel, spec.stiffness * 0.85, spec.damping * 0.9);
    [this.roll, this.rollVel] = step(this.roll, this.rollVel, spec.stiffness * 0.9, spec.damping * 0.95);
    [this.punch, this.punchVel] = step(this.punch, this.punchVel, spec.stiffness * 0.7, spec.damping * 0.85);
    // Clamp kickback to non-negative so the gun doesn't overshoot forward past its mount.
    if (this.kick < 0) { this.kick = 0; this.kickVel = Math.max(0, this.kickVel); }
    if (this.rise < -0.04) { this.rise = -0.04; this.riseVel = Math.max(0, this.riseVel); }
    if (this.cycleDuration > 0) {
      this.cycleTime += clampedDt;
      if (this.cycleTime >= this.cycleDuration) {
        this.cycle = 0;
        this.cycleTime = 0;
        this.cycleDuration = 0;
      } else {
        this.cycle = this.cycleTime / this.cycleDuration;
      }
    }
  }

  reset(): void {
    this.kick = this.kickVel = 0;
    this.rise = this.riseVel = 0;
    this.roll = this.rollVel = 0;
    this.punch = this.punchVel = 0;
    this.cycle = this.cycleTime = this.cycleDuration = 0;
  }

  get active(): boolean {
    return this.kick !== 0 || this.rise !== 0 || this.roll !== 0 || this.punch !== 0 || this.cycle > 0;
  }
}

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
