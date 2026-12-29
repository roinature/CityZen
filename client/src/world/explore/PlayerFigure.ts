import * as THREE from 'three';
import type { BikeRig, BikeTrickPose, BikePlant } from './CharacterCarPose.js';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { PersonAvatar, type CarActionClip, type GestureKind } from './PersonAvatar.js';
import type { CarLegPose } from './CharacterCarPose.js';
import { activeWallet } from './PlayerWallet.js';

const BODY_SCALE = EXPLORE_HUMAN_HEIGHT / .21;
const SHIRTS = [0x2f6fb0, 0xc2453a, 0x3c8d5a, 0xe0a23a, 0x6b4fa0, 0x2d2f33];

/** One owned character, handed between the walking and driving controllers. */
export class PlayerFigure {
  readonly group = new THREE.Group();
  readonly fallback = new THREE.Group();
  readonly avatar: PersonAvatar;
  private hips: THREE.Group[] = [];
  private knees: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private elbows: THREE.Group[] = [];
  private torso = new THREE.Group();
  private disposed = false;
  private unfollow: (() => void) | null = null;

  /** `player`: the explorer themselves, dressed from their wallet; otherwise the character as it comes. */
  constructor(player = false) {
    this.group.name = 'player-figure';
    const mat = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: .8 });
    const skin = mat(0xd9a77f), cloth = mat(SHIRTS[Math.floor(Math.random() * SHIRTS.length)]);
    const trousers = mat(0x30353d), shoe = mat(0x1d1d1f), hair = mat(0x3a2a1f);
    const box = (w: number, h: number, d: number, material: THREE.Material, parent: THREE.Object3D, x: number, y: number, z = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z); parent.add(mesh);
    };
    for (const side of [-1, 1]) {
      const hip = new THREE.Group(), knee = new THREE.Group();
      hip.position.set(0, .09, side * .017);
      box(.026, .0425, .026, trousers, hip, 0, -.02125);
      knee.position.y = -.0425; hip.add(knee);
      box(.026, .0425, .026, trousers, knee, 0, -.02125);
      box(.04, .012, .026, shoe, knee, .007, -.0415);
      this.fallback.add(hip); this.hips.push(hip); this.knees.push(knee);
      const shoulder = new THREE.Group(), elbow = new THREE.Group();
      shoulder.position.set(0, .065, side * .04);
      box(.018, .035, .018, cloth, shoulder, 0, -.0175);
      elbow.position.y = -.035; shoulder.add(elbow);
      box(.018, .035, .018, cloth, elbow, 0, -.0175);
      box(.016, .014, .016, skin, elbow, 0, -.037);
      this.torso.add(shoulder); this.arms.push(shoulder); this.elbows.push(elbow);
    }
    this.torso.position.y = .09; this.fallback.add(this.torso);
    box(.038, .075, .064, cloth, this.torso, 0, .035);
    box(.034, .036, .032, skin, this.torso, 0, .093);
    box(.036, .012, .034, hair, this.torso, -.002, .114);
    this.fallback.scale.setScalar(BODY_SCALE);
    this.avatar = new PersonAvatar(() => { this.fallback.visible = false; });
    this.group.add(this.fallback, this.avatar.group);
    const wallet = player ? activeWallet() : null;
    if (wallet) {
      this.avatar.setLook(wallet.getLook());
      this.unfollow = wallet.subscribe(() => this.avatar.setLook(wallet.getLook()));
    }
  }

  get hipHeight(): number { return this.avatar.hipHeight ?? .09 * BODY_SCALE; }
  get hasCarEnterClip(): boolean { return this.avatar.hasCarEnterClip; }
  get hasCarExitClip(): boolean { return this.avatar.hasCarExitClip; }
  get hasCarHitClip(): boolean { return this.avatar.hasCarHitClip; }
  get hasGunLocomotionClips(): boolean { return this.avatar.hasGunLocomotionClips; }

  walk(dt: number, distance: number, rise: number | null, swing = 0, moveDot = 1, moveRight = 0, crouch = 0, aim = 0): void {
    this.resetFallback();
    this.fallback.rotation.set(0, 0, 0);
    this.fallback.position.set(0, -crouch * 0.036 * BODY_SCALE, 0);
    this.avatar.skydivingPose(null);
    this.hips[0].rotation.z = swing + crouch * 0.55; this.hips[1].rotation.z = -swing + crouch * 0.55;
    this.knees[0].rotation.z = -crouch * 1.05; this.knees[1].rotation.z = -crouch * 1.05;
    this.torso.rotation.z = -crouch * 0.14;
    this.arms[0].rotation.z = -swing * .8; this.arms[1].rotation.z = swing * .8;
    this.avatar.update(dt, distance, rise, moveDot, moveRight, crouch, aim);
  }

  skydivingPose(mode: 'freefall' | 'canopy' | null, bank = 0, track = 0, time = 0): void {
    this.resetFallback();
    if (!mode) {
      this.fallback.rotation.set(0, 0, 0);
      this.fallback.position.set(0, 0, 0);
      this.avatar.skydivingPose(null);
      return;
    }
    if (mode === 'freefall') {
      this.fallback.rotation.set(bank * 0.35, 0, -Math.PI * 0.47 - track * 0.14);
      this.fallback.position.set(EXPLORE_HUMAN_HEIGHT * 0.42, EXPLORE_HUMAN_HEIGHT * 0.50, 0);
      this.arms[0].rotation.x = 1.3; this.arms[1].rotation.x = -1.3;
      this.elbows[0].rotation.z = 0.5; this.elbows[1].rotation.z = 0.5;
      this.hips[0].rotation.x = 0.45; this.hips[1].rotation.x = -0.45;
      this.knees[0].rotation.z = -0.65; this.knees[1].rotation.z = -0.65;
    } else {
      this.fallback.rotation.set(bank * 0.14, 0, -0.06);
      this.fallback.position.set(0, 0, 0);
      this.arms[0].rotation.x = 2.3; this.arms[1].rotation.x = -2.3;
      this.hips[0].rotation.z = 0.22; this.hips[1].rotation.z = 0.16;
      this.knees[0].rotation.z = -0.35; this.knees[1].rotation.z = -0.28;
    }
    this.avatar.skydivingPose(mode, bank, track, time);
  }

  /** Head-first dive: `reach` 0 upright → 1 stretched out with the arms past the head. The caller tips the body. */
  divePose(reach: number): void {
    this.resetFallback();
    this.fallback.rotation.set(0, 0, 0);
    this.fallback.position.set(0, 0, 0);
    for (const arm of this.arms) arm.rotation.z = Math.PI * 0.96 * reach;
    this.avatar.skydivingPose('dive', 0, reach);
  }

  carActionPose(kind: CarActionClip | null, progress = 0): boolean {
    this.resetFallback();
    if (!kind) {
      this.fallback.rotation.set(0, 0, 0);
      this.fallback.position.set(0, 0, 0);
      return this.avatar.carActionPose(null);
    }
    if (kind === 'car-hit') {
      const p = THREE.MathUtils.clamp(progress, 0, 1);
      const fall = THREE.MathUtils.smoothstep(p, 0, 0.42);
      this.fallback.rotation.set(0, 0, -fall * (Math.PI / 2));
      this.fallback.position.set(fall * EXPLORE_HUMAN_HEIGHT * 0.9, 0, 0);
    }
    if (kind === 'death') {
      const fall = THREE.MathUtils.smoothstep(progress, 0.1, 0.5);
      this.fallback.rotation.set(0, 0, fall * (Math.PI / 2));
      this.fallback.position.set(0, 0.012 * fall, 0);
    }
    return this.avatar.carActionPose(kind, progress);
  }

  carPose(seated: number, duck: number, steer = 0, recline = 0, entry?: CarLegPose): void {
    this.resetFallback();
    this.hips.forEach((hip, i) => {
      hip.rotation.z = seated * Math.PI / 2;
      if (entry) {
        const first = (i ? 1 : -1) === -entry.side;
        const turn = THREE.MathUtils.smoothstep(entry.legs, first ? 0 : .28, first ? .72 : 1);
        hip.rotation.y = -entry.side * Math.PI / 2 * (1 - turn) - entry.yaw;
      }
    });
    for (const knee of this.knees) knee.rotation.z = -seated * Math.PI / 2;
    this.torso.rotation.z = -((.1 - Math.atan(recline)) * seated + .32 * duck);
    const wheelBlend = entry ? seated * THREE.MathUtils.smoothstep(entry.legs, .18, .92) : seated;
    for (const arm of this.arms) arm.rotation.z = wheelBlend * .5;
    for (const elbow of this.elbows) elbow.rotation.z = wheelBlend * .9;
    this.avatar.carPose(seated, duck, steer, recline, entry);
  }

  reachForDoor(target: THREE.Vector3, weight: number, hand?: 'L' | 'R', skipLean = false): 'L' | 'R' | undefined {
    const chosen = this.avatar.reachForDoor(target, weight, hand, skipLean);
    if (this.fallback.visible) {
      const local = this.group.worldToLocal(target.clone());
      const index = (chosen ?? hand ?? (local.z < 0 ? 'L' : 'R')) === 'L' ? 0 : 1;
      const arm = this.arms[index];
      arm.rotation.z = Math.atan2(local.x, .155 * BODY_SCALE - local.y) * weight;
      this.elbows[index].rotation.z = .6 * weight;
    }
    return chosen;
  }

  pullDriver(target: THREE.Vector3, weight: number, lean: number, side: number): void {
    this.avatar.pullDriver(target, weight, lean, side);
    if (this.fallback.visible) {
      this.torso.rotation.z = -.25 * lean;
      for (const arm of this.arms) arm.rotation.z = weight * .95;
      for (const elbow of this.elbows) elbow.rotation.z = weight * .5;
    }
  }

  reactPose(react: number, stumble: number, side: number): void {
    this.avatar.reactPose(react, stumble, side);
    if (this.fallback.visible) {
      this.torso.rotation.z += .22 * stumble;
      const near = side === 1 ? 1 : 0;
      this.arms[near].rotation.z = Math.max(this.arms[near].rotation.z, react * 1.1);
      if (stumble > 0) {
        this.arms[0].rotation.x = -stumble * .5;
        this.arms[1].rotation.x = stumble * .5;
      }
    }
  }

  /** Raises the carried gun along a unit vector in the world; call after `walk`, each frame it is aimed. */
  aimGun(direction: THREE.Vector3, weight: number): void {
    this.avatar.aimGun(direction, weight);
  }

  /** Kicks the carried gun's recoil spring on firing. */
  triggerRecoil(): void {
    this.avatar.triggerRecoil();
  }

  /** Updates the reload choreography progress (0 = idle, 0..1 = reloading). */
  setReloadProgress(progress: number): void {
    this.avatar.setReloadProgress(progress);
  }

  /** Starts a bare-hands punch (combo 0..2) or baseball bat swing (combo 0..1). */
  triggerMelee(kind: 'fists' | 'bat', combo: number): void {
    this.avatar.triggerMelee(kind, combo);
  }

  /** Waves, threatens or flinches with the upper body, over whatever the legs are doing. */
  gesture(kind: GestureKind): void {
    this.avatar.gesture(kind);
  }

  /** Sets the fighting guard / batting ready stance weight (0..1). */
  setCombatGuard(weight: number): void {
    this.avatar.setCombatGuard(weight);
  }

  /** Where the carried gun's barrel ends, in the world; false when none is in sight. */
  muzzle(out: THREE.Vector3): boolean {
    return this.group.visible && this.avatar.muzzle(out);
  }

  bikePose(amount: number, swing = 0, side = 1, steer = 0, rig?: BikeRig, tricks?: BikeTrickPose, plant?: BikePlant): void {
    this.resetFallback();
    this.hips.forEach((hip, i) => {
      hip.rotation.z = amount * .8;
      hip.rotation.x = (i ? 1 : -1) * amount * (.35 + swing);
    });
    for (const knee of this.knees) knee.rotation.z = -amount * 1.5;
    this.torso.rotation.z = -amount * (.55 - (tricks?.wheelie ?? 0) * .35 + (tricks?.stoppie ?? 0) * .15);
    for (const arm of this.arms) arm.rotation.z = amount * .75;
    for (const elbow of this.elbows) elbow.rotation.z = amount * .5;
    this.avatar.bikePose(amount, swing, side, steer, rig, tricks, plant);
  }

  /** True once the retargeted swimming animation clip is ready on the avatar. */
  get hasSwimClip(): boolean { return this.avatar.hasSwimClip; }

  /** Equips or stows the 3D scuba kit while swimming when owned by the player. */
  setSwimScuba(active: boolean): void {
    this.avatar.setSwimScuba(active);
  }

  /** In the water: `stroke` is the arm cycle in radians, `moving` 0 treading → 1 swimming. */
  swim(stroke: number, moving: number): void {
    this.resetFallback();
    const arm = (t: number) => Math.PI * moving * (t / (Math.PI * 2) % 1) * 2 + (1 - moving) * (.6 + .3 * Math.sin(stroke));
    this.arms[0].rotation.z = arm(stroke);
    this.arms[1].rotation.z = arm(stroke + Math.PI);
    this.hips[0].rotation.z = .25 * Math.sin(3 * stroke) * moving + (1 - moving) * .4;
    this.hips[1].rotation.z = -.25 * Math.sin(3 * stroke) * moving + (1 - moving) * .4;
    for (const knee of this.knees) knee.rotation.z = -(1 - moving) * .6;
    this.avatar.swimPose(stroke, moving);
  }

  reset(): void {
    this.group.position.set(0, 0, 0); this.group.rotation.set(0, 0, 0); this.group.visible = true;
    this.avatar.setSwimScuba(false);
    this.walk(1 / 60, 0, null);
  }

  private resetFallback(): void {
    for (const part of [...this.hips, ...this.knees, ...this.arms, ...this.elbows, this.torso]) part.rotation.set(0, 0, 0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unfollow?.();
    this.avatar.dispose();
    const materials = new Set<THREE.Material>();
    this.fallback.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      node.geometry.dispose();
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
    });
    for (const material of materials) material.dispose();
    this.group.removeFromParent(); this.group.clear();
  }
}
