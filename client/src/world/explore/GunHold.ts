import * as THREE from 'three';
import type { GunShape } from './PlayerWallet.js';

type V2 = readonly [number, number];
type V3 = readonly [number, number, number];

/**
 * How a gun is held and sighted. Guns are built in metres near the pistol grip,
 * the barrel along +X and the sights up along +Y (see createGun).
 */
export interface GunHold {
  /** Held with both hands: the left hand comes up under the forend. */
  twoHanded: boolean;
  /** The middle of the right fist: on the pistol grip, or round the wrist of a straight stock. */
  grip: V3;
  /** Where the left hand cradles the gun, in gun metres: the handguard, forend or pump. */
  forend: V3;
  /** Where the butt plate meets the shoulder, in gun metres (stocked guns); null for guns without a stock. */
  butt: V3 | null;
  /** The sight line, along and up: from the rear sight to the tip of the front one, or a scope's axis from its eyepiece. */
  sight: { rear: V2; front: V2 };
  /** A straight stock: the right hand wraps over its wrist instead of round a pistol grip. */
  wrist?: boolean;
  /** `forend` is an upright foregrip, held in the left fist. */
  foregrip?: boolean;
  /** What the gun is sighted with, if not iron sights. */
  optic?: 'scope' | 'dot';
  /** What the model lacks along its sight line: a front post, or a rear notch as well. Every iron sight gets a pale bead. */
  fitSights?: 'post' | 'full';
  /** Where along the gun the eye is when sighting, if not where eyeAlong would put it. */
  eye?: number;
  /** The window of a solid modelled optic, opened to look through: from and to along, up, and half its width. */
  window?: { x: V2; y: V2; half: number };
}

/**
 * Per-shape holds, measured from the guns each shape is drawn with. The carry
 * and aim poses put the right hand on `grip`, the butt in the shoulder, the
 * left hand on `forend` and the eye behind `sight`.
 */
export const GUN_HOLDS: Record<GunShape, GunHold> = {
  bat: { twoHanded: false, grip: [0, 0, 0], forend: [0.16, 0, 0], butt: null, sight: { rear: [0, 0.03], front: [0.7, 0.03] } },
  // Glock 17.
  pistol: { twoHanded: false, grip: [-0.012, -0.034, 0], forend: [0.06, -0.03, 0], butt: null, sight: { rear: [-0.011, 0.0475], front: [0.153, 0.0475] } },
  // Korth.
  revolver: { twoHanded: false, grip: [-0.014, -0.036, 0], forend: [0.07, -0.03, 0], butt: null, sight: { rear: [0.022, 0.036], front: [0.186, 0.039] } },
  // Uzi: the left hand is round the short upright foregrip.
  smg: { twoHanded: true, grip: [0.012, 0.005, 0], forend: [0.13, 0.012, 0], butt: [-0.2, 0.06, 0], sight: { rear: [-0.039, 0.13], front: [0.1, 0.123] }, foregrip: true, eye: -0.19 },
  // Pump shotgun: under the wooden pump (x 0.295..0.437).
  shotgun: { twoHanded: true, grip: [-0.02, -0.01, 0], forend: [0.36, -0.004, 0], butt: [-0.28, -0.045, 0], sight: { rear: [0.05, 0.064], front: [0.62, 0.064] }, wrist: true, fitSights: 'post' },
  // AK-74: under the lower handguard ahead of the magazine (x 0.264..0.437).
  rifle: { twoHanded: true, grip: [-0.022, -0.045, 0], forend: [0.34, 0.005, -0.012], butt: [-0.32, -0.015, -0.012], sight: { rear: [0.163, 0.093], front: [0.642, 0.0985] } },
  // AWM: thumbhole stock, under the forend ahead of the magazine; the scope's axis.
  sniper: { twoHanded: true, grip: [0.005, 0.006, 0], forend: [0.34, 0.072, 0], butt: [-0.27, 0.05, 0], sight: { rear: [-0.01, 0.167], front: [0.32, 0.167] }, optic: 'scope' },
  // HK416: under the railed handguard (x 0.21..0.50); its own sights are folded flat.
  hk416: { twoHanded: true, grip: [0.008, -0.06, 0], forend: [0.35, 0.003, -0.008], butt: [-0.365, -0.012, -0.02], sight: { rear: [0.06, 0.112], front: [0.47, 0.112] }, fitSights: 'full' },
};

/** Guns with a model of their own, by the name of its glTF node; what is left out is as for their shape. */
export const MODEL_HOLDS: Record<string, Partial<GunHold>> = {
  'glock-19': { sight: { rear: [-0.01, 0.046], front: [0.142, 0.046] } },
  'peacemaker-revolver': { sight: { rear: [0.03, 0.059], front: [0.194, 0.06] } },
  'blued-navy-revolver': { sight: { rear: [0.016, 0.053], front: [0.271, 0.053] } },
  'engraved-navy-revolver': { sight: { rear: [0.012, 0.054], front: [0.269, 0.056] } },
  'lever-action-rifle': { grip: [-0.004, -0.025, 0], forend: [0.34, -0.003, 0], butt: [-0.265, -0.06, 0], sight: { rear: [0.295, 0.068], front: [0.698, 0.068] }, wrist: true, fitSights: 'post' },
  'm4-carbine': { grip: [0.002, -0.065, 0], forend: [0.35, 0.005, 0], butt: [-0.35, -0.012, 0], sight: { rear: [0.047, 0.136], front: [0.514, 0.136] }, fitSights: 'post' },
  'pulse-carbine': { grip: [0.01, -0.065, 0], forend: [0.21, -0.13, 0], butt: [-0.255, -0.016, 0], sight: { rear: [0.05, 0.102], front: [0.584, 0.102] }, foregrip: true, fitSights: 'post' },
  'walnut-pump-shotgun': { grip: [-0.025, -0.008, 0], forend: [0.35, -0.014, 0], butt: [-0.28, -0.056, 0], sight: { rear: [0.05, 0.06], front: [0.643, 0.06] } },
  'combat-shotgun': { grip: [0, -0.065, 0], forend: [0.34, -0.012, 0], butt: [-0.27, -0.05, 0], sight: { rear: [0.068, 0.073], front: [0.625, 0.073] }, wrist: false, fitSights: undefined },
  'breacher-shotgun': { grip: [0.004, -0.07, 0], forend: [0.45, -0.03, 0], butt: [-0.165, -0.06, 0], sight: { rear: [0.128, 0.087], front: [0.58, 0.083] }, wrist: false, fitSights: undefined },
  'riot-shotgun': { grip: [0.005, -0.085, 0], forend: [0.36, -0.047, 0], butt: [-0.3, -0.023, 0], sight: { rear: [0.12, 0.127], front: [0.18, 0.127] }, wrist: false, fitSights: undefined, optic: 'dot', window: { x: [0.1, 0.2], y: [0.111, 0.145], half: 0.017 } },
  'boarding-shotgun': { grip: [0.006, -0.06, 0], forend: [0.41, -0.032, 0], butt: [-0.23, -0.032, 0], sight: { rear: [0.09, 0.092], front: [0.608, 0.092] }, wrist: false },
  'marksman-rifle': { grip: [-0.015, -0.01, 0], forend: [0.33, 0.003, 0], butt: [-0.29, -0.024, 0], sight: { rear: [-0.01, 0.11], front: [0.32, 0.11] }, wrist: true },
};

/** The hold of a gun built by createGun: its own model's once that has loaded, else its shape's. */
export function holdOf(gun: THREE.Object3D, shape: GunShape): GunHold {
  return (gun.userData.hold as GunHold | undefined) ?? GUN_HOLDS[shape];
}

/** How high the sight line is at `along` the gun. */
export function sightHeight({ sight: { rear, front } }: GunHold, along: number): number {
  return rear[1] + (front[1] - rear[1]) * (along - rear[0]) / (front[0] - rear[0]);
}

/** Where along the gun the eye is when sighting, in metres: at arm's length for a handgun, along the stock for the rest. */
export function eyeAlong(hold: GunHold): number {
  const { rear } = hold.sight;
  if (hold.eye !== undefined) return hold.eye;
  if (!hold.butt) return rear[0] - 0.4;
  if (hold.optic === 'scope') return rear[0] - 0.08;
  // Back over the stock, clear of the receiver and of a hand over the stock: any nearer and the near plane would cut into them.
  return Math.min(hold.butt[0] + 0.07, hold.wrist ? hold.grip[0] - 0.24 : -0.2, rear[0] - 0.2);
}

export const gunHold = (shape: GunShape | null | undefined): GunHold | null => (shape ? GUN_HOLDS[shape] ?? null : null);

/** Whether the character holds this gun with both hands (rifle, shotgun, SMG). */
export function isTwoHandedGun(shape: GunShape | null | undefined): boolean {
  return !!gunHold(shape)?.twoHanded;
}

/**
 * Where a two-handed gun sits on the body, in metres in the avatar's own frame
 * (+X ahead, +Y up, +Z the character's right). The pose blends from carry to
 * aim as the gun comes up.
 */
export interface TwoHandedStance {
  /** The butt plate, from the right shoulder joint. */
  butt: V3;
  /** The way the barrel points. */
  barrel: V3;
  /** How far the gun rolls about its barrel, radians; positive tips the sights toward the left. */
  roll: number;
}

/** Low ready: the butt just under the shoulder, the muzzle down and across. */
export const TWO_HANDED_CARRY: TwoHandedStance = { butt: [0.06, -0.13, -0.02], barrel: [0.78, -0.42, -0.42], roll: 0.12 };
/** Shouldered, high enough that the sights meet a lowered cheek. */
export const TWO_HANDED_AIM: TwoHandedStance = { butt: [0.06, 0.055, -0.075], barrel: [1, 0, 0], roll: 0 };

/** Where the eye is behind a handgun held out in both hands (metres from shoulder midpoint). */
export const PISTOL_EYE: V3 = [0.09, 0.2, 0.02];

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
