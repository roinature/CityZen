import * as THREE from 'three';
import { placeFoot, sinkOf, type GunStep } from './GunFootwork.js';
import type { SwimPoseFrame, Way } from './SwimStrokes.js';

export interface CarLegPose { yaw: number; legs: number; side: number; step?: CarStep }

/**
 * Stepping into a car one foot at a time, in the car's frame: where the body is, the seat it is going to,
 * where it started and where it stands beside the car. `leadUp` and `trailUp` bring each foot from the
 * start (0) to the stand (1); then `lead` (the leg nearest the car) and `trail` go from 0, planted on the
 * ground, to 1, in the footwell.
 */
export interface CarStep {
  position: THREE.Vector3; seat: THREE.Vector3; stand: THREE.Vector3; standYaw: number;
  start: THREE.Vector3; startYaw: number; leadUp: number; trailUp: number; lead: number; trail: number;
}

/** Seated: thighs a little up, shins angled down to the pedals. */
const SEATED_THIGH_RISE = .28, SEATED_SHIN_DROP = -.6;

/**
 * A bicycle's controls in the rider's own frame (+X the way they face, Y up, +Z their right): the
 * pedals under the left and right feet, and the left and right grips.
 */
export interface BikeRig {
  feet: readonly [THREE.Vector3, THREE.Vector3];
  hands: readonly [THREE.Vector3, THREE.Vector3];
  /** A motorcycle's: the feet rest on the pegs rather than going round on pedals. */
  pegs?: boolean;
  /** A cruiser's: the back upright and the feet out ahead on forward pegs. */
  cruiser?: boolean;
  /** A horse's: sitting up in the saddle, feet in the stirrups, and the far leg swung over behind. */
  saddle?: boolean;
}

/**
 * Getting on or off: how firmly the near foot is held (0 to 1), to the spot `at` on the ground in the
 * rider's frame, or to the rig's peg as `peg` goes to 1.
 */
export interface BikePlant { at: THREE.Vector3; weight: number; peg: number }

/** Trick & handling posture weights for a bicycle or motorcycle rider. */
export interface BikeTrickPose {
  /** Standing up on the pedals (sprint boost / pumping). */
  stand: number;
  /** Leaning back in a wheelie with arms extended to the bars. */
  wheelie: number;
  /** Weight shifted forward over the bars in a stoppie. */
  stoppie: number;
  /** Tucked athletic stance while airborne in a bunny hop. */
  airborne: number;
  /** Brief knee/torso compression on landing. */
  compress: number;
  /** Aero tuck behind a motorcycle windscreen (0..1). */
  tuck?: number;
  /** Cornering body lean into the turn (-1 left .. +1 right). */
  lean?: number;
}

/** The ankle rides this far above and behind the pedal it pushes, ball of the foot on the pedal, in the rider's frame. */
const ANKLE_OVER_PEDAL = new THREE.Vector3(-.004, .006, 0);

/** Poses the existing explorer skeleton in its controller's +X-forward frame. */
export class CharacterCarPose {
  private bones = new Map<string, THREE.Bone>();
  private standing: Array<{ bone: THREE.Bone; rotation: THREE.Quaternion; position: THREE.Vector3; scale: THREE.Vector3 }> = [];
  private point = new THREE.Vector3();
  private end = new THREE.Vector3();
  private direction = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private world = new THREE.Quaternion();
  private parent = new THREE.Quaternion();
  readonly hipHeight: number;
  /** Where each ankle is as the figure stands, in the root's frame. */
  private ankles = new Map<string, THREE.Vector3>();
  /** Which way each foot points as the figure stands, in the root's frame. */
  private toes = new Map<string, THREE.Vector3>();
  /** Each foot as the figure stands, in the root's frame. */
  private restFeet = new Map<string, { ankle: THREE.Vector3; toe: THREE.Vector3 }>();
  /** Where each ankle and toe was put last, and how far that is from where a turned gait puts it. */
  private steps = new Map<string, Record<'ankle' | 'toe', { last: THREE.Vector3; carry: THREE.Vector3 }>>();
  /** The mixer's own pose of the bones the gun footwork last moved. */
  private stepped: Array<{ bone: THREE.Bone; rotation: THREE.Quaternion; position: THREE.Vector3 }> = [];

  constructor(private root: THREE.Object3D) {
    root.traverse(node => {
      if (node instanceof THREE.Bone) this.bones.set(node.name.replace(/[ _]/g, ''), node);
    });
    root.updateWorldMatrix(true, true);
    const pelvis = this.bones.get('Bip01Pelvis');
    this.hipHeight = pelvis ? root.worldToLocal(pelvis.getWorldPosition(new THREE.Vector3())).y : .077;
    for (const name of ['Bip01LFoot', 'Bip01RFoot']) {
      const foot = this.bones.get(name);
      if (!foot) continue;
      const ankle = root.worldToLocal(foot.getWorldPosition(new THREE.Vector3()));
      this.ankles.set(name, ankle);
      const toe = this.bones.get(name.replace('Foot', 'Toe0'));
      if (!toe) continue;
      const reach = root.worldToLocal(toe.getWorldPosition(new THREE.Vector3())).sub(ankle);
      this.restFeet.set(name, { ankle, toe: reach });
      this.toes.set(name, reach.clone().normalize());
    }
    this.standing = [...this.bones.values()].map(bone => ({ bone, rotation: bone.quaternion.clone(), position: bone.position.clone(), scale: bone.scale.clone() }));
  }

  reset(): void {
    for (const { bone, rotation, position, scale } of this.standing) {
      bone.quaternion.copy(rotation); bone.position.copy(position); bone.scale.copy(scale);
    }
  }

  /** Call after the mixer restores the standing pose. Zero is standing; one is seated. */
  apply(seated: number, duck: number, steer = 0, recline = 0, entry?: CarLegPose): void {
    seated = THREE.MathUtils.clamp(seated, 0, 1);
    duck = THREE.MathUtils.clamp(duck, 0, 1);
    this.root.updateWorldMatrix(true, true);
    const head = this.bones.get('Bip01Head');
    const headLook = recline > 0 ? head?.getWorldQuaternion(new THREE.Quaternion()) : undefined;
    if (recline > 0) {
      // Recline the lower back in a low sports seat. Rocketbox attaches the
      // thighs to this spine joint, so retain their world-space hip anchors.
      const hips = ['L', 'R'].flatMap(side => {
        const bone = this.bones.get(`Bip01${side}Thigh`);
        return bone ? [{ bone, world: bone.matrixWorld.clone() }] : [];
      });
      this.aim('Bip01Spine', 'Bip01Spine1', -recline, 1, 0, seated * (1 - duck));
      for (const { bone, world } of hips) {
        const local = bone.parent!.matrixWorld.clone().invert().multiply(world);
        local.decompose(bone.position, bone.quaternion, bone.scale);
        bone.updateWorldMatrix(false, true);
      }
    }
    // Natural duck under the roof rail (~32 deg) rather than an extreme fold.
    // Rocketbox parents its thighs to the lowest spine bone. Bend the next
    // joint instead so leaning does not drag the hips or the planted legs.
    this.aim('Bip01Spine1', 'Bip01Spine2', (.18 - recline) * seated + .68 * duck, 1, 0, Math.max(seated, duck));
    this.aim('Bip01Neck', 'Bip01Head', .24 * duck, 1, 0, Math.max(duck, recline > 0 ? seated : 0));
    if (head?.parent && headLook) {
      // A reclined back should not leave the driver looking up at the roof.
      const localLook = head.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(headLook);
      head.quaternion.slerp(localLook, seated * (1 - duck));
      head.updateWorldMatrix(false, true);
    }
    // Only bring hands onto the steering wheel as the torso pivots forward
    // into the cabin; while lowering onto the seat facing the street, keep arms relaxed.
    const wheelBlend = entry ? seated * THREE.MathUtils.smoothstep(entry.legs, .18, .92) : seated;
    for (const side of ['L', 'R']) {
      const spread = side === 'L' ? -1 : 1;
      const prefix = `Bip01${side}`;
      // Keep both feet outside while the hips settle. The inside leg comes in
      // first; the trailing leg follows after the body is supported by the seat.
      const first = entry && spread === -entry.side;
      if (entry?.step) {
        this.stepLeg(prefix, spread, entry.yaw, entry.step,
          first ? entry.step.leadUp : entry.step.trailUp, first ? entry.step.lead : entry.step.trail);
        this.wheelArm(prefix, spread, steer, wheelBlend);
        continue;
      }
      const legTurn = entry ? THREE.MathUtils.smoothstep(entry.legs, first ? 0 : .28, first ? .72 : 1) : 1;
      const yaw = entry ? -entry.side * Math.PI / 2 * (1 - legTurn) - entry.yaw : 0;
      const legAim = (name: string, child: string, x: number, y: number, z: number) => {
        this.aim(prefix + name, prefix + child, x * Math.cos(yaw) + z * Math.sin(yaw), y,
          z * Math.cos(yaw) - x * Math.sin(yaw), seated);
      };
      // Natural seated thigh angle; shins hang toward the pavement while outside,
      // then angle smoothly toward the pedals as each leg enters the footwell.
      const calfY = THREE.MathUtils.lerp(-1.1, SEATED_SHIN_DROP, legTurn);
      legAim('Thigh', 'Calf', 1, SEATED_THIGH_RISE, spread * .05);
      legAim('Calf', 'Foot', 1, calfY, 0);
      legAim('Foot', 'Toe0', 1, -.08, 0);
      this.wheelArm(prefix, spread, steer, wheelBlend);
    }
  }

  /** A hand moves from the side to the steering wheel once facing forward. */
  private wheelArm(prefix: string, spread: number, steer: number, weight: number): void {
    this.aim(prefix + 'UpperArm', prefix + 'Forearm', .48, -.85, spread * .08, weight);
    this.aim(prefix + 'Forearm', prefix + 'Hand', 1, .35 + spread * steer * .25, -spread * .18, weight);
  }

  /**
   * One leg of getting into a car. `up` steps it from the start to beside the seat. `k` 0 holds the foot where it stood on the ground however the hips
   * move; to 1 it lifts over the sill and in, ending exactly where the seated pose has it.
   */
  private stepLeg(prefix: string, spread: number, yaw: number, step: CarStep, up: number, k: number): void {
    const ankle = this.ankles.get(prefix + 'Foot');
    const hip = this.bones.get(prefix + 'Thigh'), knee = this.bones.get(prefix + 'Calf'), foot = this.bones.get(prefix + 'Foot');
    if (!ankle || !hip || !knee || !foot) return;
    const local = (bone: THREE.Bone) => this.root.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
    const at = local(hip), bend = local(knee), end = local(foot);
    // The ankle of the seated pose, in the car's frame: the hips sit over the seat, facing ahead.
    const inside = at.clone()
      .addScaledVector(new THREE.Vector3(1, SEATED_THIGH_RISE, spread * .05).normalize(), at.distanceTo(bend))
      .addScaledVector(new THREE.Vector3(1, SEATED_SHIN_DROP, 0).normalize(), bend.distanceTo(end))
      .add(step.seat);
    const axis = THREE.Object3D.DEFAULT_UP;
    const pace = THREE.MathUtils.smoothstep(up, 0, 1);
    const goal = ankle.clone().applyAxisAngle(axis, step.startYaw).add(step.start)
      .lerp(ankle.clone().applyAxisAngle(axis, step.standYaw).add(step.stand), pace);
    goal.y += .008 * Math.sin(Math.PI * up) ** 2;
    // Up first, then across, so the shoe clears the sill.
    const across = THREE.MathUtils.smoothstep(k, .15, 1);
    goal.x += (inside.x - goal.x) * across;
    goal.z += (inside.z - goal.z) * across;
    goal.y += (inside.y - goal.y) * THREE.MathUtils.smoothstep(k, 0, .6) + .012 * Math.sin(Math.PI * k) ** 2;
    goal.sub(step.position).applyAxisAngle(axis, -yaw);
    this.reach(prefix + 'Thigh', prefix + 'Calf', prefix + 'Foot', goal, 1, 1, 0, 1);
    const toe = (this.toes.get(prefix + 'Foot') ?? new THREE.Vector3(1, 0, 0)).clone()
      .applyAxisAngle(axis, THREE.MathUtils.lerp(step.startYaw, step.standYaw, pace))
      .lerp(new THREE.Vector3(1, -.08, 0).normalize(), THREE.MathUtils.smoothstep(k, 0, 1)).applyAxisAngle(axis, -yaw);
    this.aim(prefix + 'Foot', prefix + 'Toe0', toe.x, toe.y, toe.z, 1);
  }

  /**
   * Two-bone IK: keep a bent elbow while the hand follows a moving door handle or grab point.
   * `pole`, in the body's frame (+X ahead, +Y up, +Z right), is the way the elbow bends.
   */
  reachForDoor(target: THREE.Vector3, weight: number, hand?: 'L' | 'R', skipLean = false, bendWay?: THREE.Vector3): 'L' | 'R' {
    this.root.updateWorldMatrix(true, true);
    if (!hand) {
      const distance = (side: string) => this.bones.get(`Bip01${side}UpperArm`)?.getWorldPosition(new THREE.Vector3()).distanceToSquared(target) ?? Infinity;
      hand = distance('L') < distance('R') ? 'L' : 'R';
    }
    const prefix = `Bip01${hand}`, upper = this.bones.get(prefix + 'UpperArm');
    const elbow = this.bones.get(prefix + 'Forearm'), palm = this.bones.get(prefix + 'Hand');
    if (!upper || !elbow || !palm || weight <= 0) return hand;
    if (!skipLean) {
      const localTarget = this.root.worldToLocal(target.clone());
      if (localTarget.y < this.hipHeight + .018) {
        this.aim('Bip01Spine1', 'Bip01Spine2', .26, 1, 0, weight * .75);
      }
      // A low handle is still out of reach: bend towards it by as much as the arm falls short.
      const chest = this.bones.get('Bip01Spine2'), spine = this.bones.get('Bip01Spine1');
      const arm = upper.getWorldPosition(new THREE.Vector3()).distanceTo(elbow.getWorldPosition(new THREE.Vector3()))
        + elbow.getWorldPosition(new THREE.Vector3()).distanceTo(palm.getWorldPosition(new THREE.Vector3()));
      const upright = spine?.quaternion.clone();
      for (let round = 0; round < 12 && chest && spine; round++) {
        const short = upper.getWorldPosition(new THREE.Vector3()).distanceTo(target) - arm * .995;
        if (short <= 0) break;
        const from = this.root.worldToLocal(spine.getWorldPosition(new THREE.Vector3()));
        const up = this.root.worldToLocal(chest.getWorldPosition(new THREE.Vector3())).sub(from).normalize();
        const way = localTarget.clone().sub(from).normalize();
        const bent = up.addScaledVector(way, Math.min(.5, short / arm)).normalize();
        this.aim('Bip01Spine1', 'Bip01Spine2', bent.x, bent.y, bent.z, 1);
      }
      // Solved in full, then eased in and out once with the grip, so letting go never jerks.
      if (spine && upright) {
        spine.quaternion.copy(upright.slerp(spine.quaternion, THREE.MathUtils.clamp(weight, 0, 1)));
        spine.updateWorldMatrix(false, true);
      }
    }
    const shoulder = upper.getWorldPosition(new THREE.Vector3());
    const joint = elbow.getWorldPosition(new THREE.Vector3()), end = palm.getWorldPosition(new THREE.Vector3());
    const a = shoulder.distanceTo(joint), b = joint.distanceTo(end);
    const direction = target.clone().sub(shoulder);
    const d = THREE.MathUtils.clamp(direction.length(), Math.abs(a - b) + 1e-6, a + b - 1e-6);
    direction.normalize();
    // Bend down and away from the chest rather than locking the elbow straight.
    const pole = (bendWay ?? new THREE.Vector3(0, -1, hand === 'L' ? -.35 : .35)).clone().transformDirection(this.root.matrixWorld);
    pole.addScaledVector(direction, -pole.dot(direction)).normalize();
    const along = (a * a + d * d - b * b) / (2 * d);
    const bend = shoulder.clone().addScaledVector(direction, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
    const aimAt = (bone: THREE.Bone, child: THREE.Bone, point: THREE.Vector3) => {
      const origin = bone.getWorldPosition(new THREE.Vector3());
      const from = child.getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
      const to = point.clone().sub(origin).normalize();
      const rotation = new THREE.Quaternion().setFromUnitVectors(from, to).multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
      rotation.premultiply(bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert());
      bone.quaternion.slerp(rotation, THREE.MathUtils.clamp(weight, 0, 1));
      bone.updateWorldMatrix(false, true);
    };
    aimAt(upper, elbow, bend);
    aimAt(elbow, palm, target);
    return hand;
  }

  /** Lean into the doorway and reach both hands toward the seated driver to pull them out. */
  pullDriverPose(target: THREE.Vector3, weight: number, lean: number, side: number): void {
    const w = THREE.MathUtils.clamp(weight, 0, 1);
    const l = THREE.MathUtils.clamp(lean, 0, 1);
    if (w <= 0 && l <= 0) return;
    this.root.updateWorldMatrix(true, true);
    if (l > 0) this.aim('Bip01Spine1', 'Bip01Spine2', .38 * l, 1, 0, l);
    if (w <= 0) return;
    // Lead hand (on the driver's side as the player steps aside) grips the collar/shoulder;
    // off hand braces slightly lower on the torso without crossing behind the door.
    const offset = new THREE.Vector3(0, -.010, -side * .014).transformDirection(this.root.matrixWorld);
    const lead: 'L' | 'R' = side === 1 ? 'L' : 'R';
    const off: 'L' | 'R' = lead === 'L' ? 'R' : 'L';
    this.reachForDoor(target, w, lead, true);
    this.reachForDoor(target.clone().add(offset), w * .65, off, true);
  }

  /** Driver defensive reaction when grabbed and stumble/recovery posture on landing. */
  driverReactPose(react: number, stumble: number, side: number): void {
    const r = THREE.MathUtils.clamp(react, 0, 1);
    const s = THREE.MathUtils.clamp(stumble, 0, 1);
    if (r <= 0 && s <= 0) return;
    this.root.updateWorldMatrix(true, true);
    if (r > 0) {
      // Turn head toward the open door and raise the near arm defensively.
      this.aim('Bip01Neck', 'Bip01Head', .2, 1, side * .55, r);
      const near = side === 1 ? 'R' : 'L';
      this.aim(`Bip01${near}UpperArm`, `Bip01${near}Forearm`, .35, -.25, side * .85, r * .85);
      this.aim(`Bip01${near}Forearm`, `Bip01${near}Hand`, .65, .75, side * .35, r * .85);
    }
    if (s > 0) {
      // Slight backward-outward stumble lean with arms out for balance.
      this.aim('Bip01Spine1', 'Bip01Spine2', -.28 * s, 1, side * .22 * s, s);
      for (const [name, spread] of [['L', -1], ['R', 1]] as const) {
        this.aim(`Bip01${name}UpperArm`, `Bip01${name}Forearm`, .25, -.65, spread * .75, s * .75);
        this.aim(`Bip01${name}Forearm`, `Bip01${name}Hand`, .55, -.15, spread * .45, s * .75);
      }
    }
  }

  /**
   * Astride a bike. With a `rig` (a bicycle) the back leans down to the bars, the feet stay on the pedals
   * as they go round and the hands on the grips; without one (a motorcycle) the feet fold back onto the
   * pegs. `swing` lifts the leg on the far side from `side` over the frame while getting on or off.
   */
  bikePose(amount: number, swing: number, side: number, steer = 0, rig?: BikeRig, tricks?: BikeTrickPose, plant?: BikePlant): void {
    amount = THREE.MathUtils.clamp(amount, 0, 1);
    this.root.updateWorldMatrix(true, true);
    if (rig && !rig.pegs && !rig.saddle) {
      // Down to a road bike's bars from the lower back, the head lifted to see ahead. The thighs hang
      // from the lowest spine bone, but the legs are put on the pedals after, wherever the hips end up.
      // Tricks modulate spine lean & head pitch cleanly:
      // - Wheelie: rider leans back (more upright relative to world) with arms extended to the bars.
      // - Stoppie: rider braces forward over the stem/bars, looking ahead.
      // - Stand/boost: athletic forward sprint crouch over the bottom bracket.
      // - Airborne/compress: compact tucked crouch absorbing takeoff and landing.
      const stand = tricks?.stand ?? 0;
      const wheelie = tricks?.wheelie ?? 0;
      const stoppie = tricks?.stoppie ?? 0;
      const air = tricks?.airborne ?? 0;
      const compress = tricks?.compress ?? 0;
      const spineLean = THREE.MathUtils.clamp(1.1 - wheelie * 0.52 + stand * 0.15 + stoppie * 0.08 + air * 0.15 + compress * 0.25, 0.35, 1.65);
      const upperLean = THREE.MathUtils.clamp(1.4 - wheelie * 0.62 + stand * 0.1 + stoppie * 0.05 + air * 0.1 + compress * 0.2, 0.55, 1.85);
      const headPitch = THREE.MathUtils.clamp(0.3 + wheelie * 0.2 + stoppie * 0.15 + stand * 0.05, 0.1, 0.75);
      this.aim('Bip01Spine', 'Bip01Spine1', spineLean, 1, 0, amount);
      this.aim('Bip01Spine1', 'Bip01Spine2', upperLean, 1, 0, amount);
      this.aim('Bip01Neck', 'Bip01Head', headPitch, 1, 0, amount);
    } else if (rig?.saddle) {
      // Upright, folding forward from the hips out of the saddle at a gallop or over a jump.
      const fold = tricks?.stand ?? 0;
      this.aim('Bip01Spine', 'Bip01Spine1', .06 + fold * .75, 1, 0, amount);
      this.aim('Bip01Spine1', 'Bip01Spine2', .08 + fold * .85, 1, 0, amount);
      this.aim('Bip01Neck', 'Bip01Head', .12 + fold * .1, 1, 0, amount);
    } else if (rig?.pegs) {
      // A sportbike's rider crouches forward over the tank to reach the low clip-on grips,
      // modulating cleanly for aero tuck, corner hang-off lean, power wheelies, and stoppies.
      const tuck = tricks?.tuck ?? 0;
      const lean = THREE.MathUtils.clamp(tricks?.lean ?? 0, -1, 1);
      const wheelie = tricks?.wheelie ?? 0;
      const stoppie = tricks?.stoppie ?? 0;
      const spineLean = THREE.MathUtils.clamp((rig.cruiser ? .16 : 1.25) + tuck * 0.95 - wheelie * 0.58 + stoppie * 0.14, rig.cruiser ? 0 : 0.42, 2.4);
      const upperLean = THREE.MathUtils.clamp((rig.cruiser ? .22 : 1.55) + tuck * 1.15 - wheelie * 0.68 + stoppie * 0.10, rig.cruiser ? 0 : 0.55, 2.8);
      const spineUp = THREE.MathUtils.clamp(1 - tuck * 0.52, 0.35, 1);
      const upperUp = THREE.MathUtils.clamp(1 - tuck * 0.68, 0.25, 1);
      const headPitch = THREE.MathUtils.clamp(0.22 + tuck * 0.38 + wheelie * 0.18 + stoppie * 0.14, 0.08, 0.85);
      // Shift torso laterally into the inside of the turn (-Z for left lean < 0, +Z for right lean > 0).
      const torsoSide = lean * 0.55;
      const headSide = lean * 0.22;
      this.aim('Bip01Spine', 'Bip01Spine1', spineLean, spineUp, torsoSide * 0.65, amount);
      this.aim('Bip01Spine1', 'Bip01Spine2', upperLean, upperUp, torsoSide, amount);
      this.aim('Bip01Neck', 'Bip01Head', headPitch, 1 - tuck * 0.18, headSide, amount);
    } else this.aim('Bip01Spine1', 'Bip01Spine2', .7, 1, 0, amount);
    for (const [name, spread, i] of [['L', -1, 0], ['R', 1, 1]] as const) {
      const prefix = `Bip01${name}`;
      const lift = spread === -side ? swing : 0;
      if (rig?.saddle) {
        // Knees round the horse's sides, heels down; the far leg goes over its back behind the saddle.
        this.reach(prefix + 'Thigh', prefix + 'Calf', prefix + 'Foot', this.point.copy(rig.feet[i]).add(ANKLE_OVER_PEDAL), 1, .35, spread * .55, amount);
        this.aim(prefix + 'Foot', prefix + 'Toe0', 1, -.1, spread * .2, amount);
        this.aim(prefix + 'Thigh', prefix + 'Calf', -.75, -.1, spread * .75, lift);
        this.aim(prefix + 'Calf', prefix + 'Foot', -1, .05, spread * .35, lift);
      } else if (rig && !rig.pegs && !lift) {
        // The knee bends forward and a little out, over the pedal.
        this.reach(prefix + 'Thigh', prefix + 'Calf', prefix + 'Foot', this.point.copy(rig.feet[i]).add(ANKLE_OVER_PEDAL), 1, 0, spread * .15, amount);
        this.aim(prefix + 'Foot', prefix + 'Toe0', 1, -.25, 0, amount);
      } else if (rig?.cruiser && !lift) {
        this.reach(prefix + 'Thigh', prefix + 'Calf', prefix + 'Foot', this.point.copy(rig.feet[i]).add(ANKLE_OVER_PEDAL), .4, 1, spread * .35, amount);
        this.aim(prefix + 'Foot', prefix + 'Toe0', 1, .25, spread * .15, amount);
      } else if (rig?.pegs && !lift) {
        // Sportbike rearsets: boots fold back onto the pegs behind the hips, opening the inside knee into corners.
        const lean = THREE.MathUtils.clamp(tricks?.lean ?? 0, -1, 1);
        const insideKnee = Math.max(0, spread * lean);
        const tuck = tricks?.tuck ?? 0;
        this.aim(prefix + 'Thigh', prefix + 'Calf', .72 + tuck * .12, -.65 + tuck * .08, spread * (.45 + insideKnee * .45 - tuck * .08), amount);
        this.aim(prefix + 'Calf', prefix + 'Foot', -.55 - tuck * .1, -1, spread * (.08 + insideKnee * .12), amount);
        this.aim(prefix + 'Foot', prefix + 'Toe0', 1, -.12, 0, amount);
      } else {
        this.aim(prefix + 'Thigh', prefix + 'Calf', .7, -.65 + lift * 1.5, spread * (.45 + lift), amount);
        this.aim(prefix + 'Calf', prefix + 'Foot', -.55, -1, spread * .08, amount);
        this.aim(prefix + 'Foot', prefix + 'Toe0', 1, -.1, 0, amount);
      }
      const ankle = this.ankles.get(prefix + 'Foot');
      if (plant && ankle && spread === side) {
        const hold = this.point.copy(plant.at).add(ankle);
        if (rig) hold.lerp(this.direction.copy(rig.feet[i]).add(ANKLE_OVER_PEDAL), plant.peg);
        this.reach(prefix + 'Thigh', prefix + 'Calf', prefix + 'Foot', hold, 1, 0, spread * .1, plant.weight);
        this.aim(prefix + 'Foot', prefix + 'Toe0', 1, -.55 + plant.peg * .4, 0, plant.weight);
      }
      if (rig) {
        // Elbows bend down and out; flare wider in stoppie/stand/air, tuck tight in aero tuck, relax in wheelie.
        const flare = Math.max(0.22,
          .6 + (tricks?.stoppie ?? 0) * .35 + (tricks?.stand ?? 0) * .2 + (tricks?.airborne ?? 0) * .2
          - (tricks?.wheelie ?? 0) * .25 - (tricks?.tuck ?? 0) * .28);
        this.reach(prefix + 'UpperArm', prefix + 'Forearm', prefix + 'Hand', this.point.copy(rig.hands[i]), -.3, -1, spread * flare, amount);
      } else {
        this.aim(prefix + 'UpperArm', prefix + 'Forearm', .7, -1.1, spread * .2, amount);
        this.aim(prefix + 'Forearm', prefix + 'Hand', 1, -.65 + spread * steer * .3, 0, amount);
      }
    }
  }

  /**
   * Steps the feet as someone does with a gun up (see GunFootwork), over the gait the mixer has posed.
   * `unit` is the root's units per metre. Undo it with `clearGunStep` before the mixer runs again.
   */
  gunStep(step: GunStep, weight: number, unit: number): void {
    const pelvis = this.bones.get('Bip01Pelvis');
    if (weight <= 0 || !pelvis?.parent) return;
    this.root.updateWorldMatrix(true, true);
    for (const name of ['Pelvis', 'LThigh', 'LCalf', 'LFoot', 'RThigh', 'RCalf', 'RFoot']) {
      const bone = this.bones.get(`Bip01${name}`);
      if (bone) this.stepped.push({ bone, rotation: bone.quaternion.clone(), position: bone.position.clone() });
    }
    const local = (bone: THREE.Bone) => this.root.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
    const metres = (foot: { ankle: THREE.Vector3; toe: THREE.Vector3 }) =>
      ({ ankle: foot.ankle.clone().divideScalar(unit), toe: foot.toe.clone().divideScalar(unit) });
    const goals = ([['L', -1], ['R', 1]] as const).flatMap(([name, side]) => {
      const prefix = `Bip01${name}`, rest = this.restFeet.get(prefix + 'Foot');
      const foot = this.bones.get(prefix + 'Foot'), toe = this.bones.get(prefix + 'Toe0');
      if (!rest || !foot || !toe) return [];
      const ankle = local(foot);
      const to = placeFoot(metres({ ankle, toe: local(toe).sub(ankle) }), metres(rest), side, step);
      let held = this.steps.get(prefix);
      if (!held) {
        const from = (at: THREE.Vector3) => ({ last: at.clone(), carry: new THREE.Vector3() });
        this.steps.set(prefix, held = { ankle: from(to.ankle), toe: from(to.toe) });
      }
      for (const part of ['ankle', 'toe'] as const) {
        const { last, carry } = held[part];
        if (step.settle >= 1) carry.subVectors(last, to[part]);
        last.copy(to[part].addScaledVector(carry, step.settle));
      }
      // Eased in from the gait's own step, so the legs do not jump as the gun comes up.
      return [{ prefix, side, ankle: ankle.lerp(to.ankle.multiplyScalar(unit), weight), toe: to.toe }];
    });
    const hips = local(pelvis);
    hips.y -= sinkOf(step) * unit * weight;
    pelvis.position.copy(pelvis.parent.worldToLocal(this.root.localToWorld(hips)));
    pelvis.updateWorldMatrix(false, true);
    for (const { prefix, side, ankle, toe } of goals) {
      this.reach(prefix + 'Thigh', prefix + 'Calf', prefix + 'Foot', ankle, 1, 0, side * .22, 1);
      this.aim(prefix + 'Foot', prefix + 'Toe0', toe.x, toe.y, toe.z, weight);
    }
  }

  /** Gives the bones back to the mixer, which writes only those its clips have moved since. */
  clearGunStep(): void {
    for (const { bone, rotation, position } of this.stepped) {
      bone.quaternion.copy(rotation); bone.position.copy(position);
    }
    this.stepped.length = 0;
  }

  private target = new THREE.Vector3();
  private bend = new THREE.Vector3();
  private elbow = new THREE.Vector3();
  private joint = new THREE.Vector3();

  /**
   * Two-bone reach: turns `upper` and `middle` so that `tip` lands on `goal` (in the root's frame), or as
   * near as the limb stretches, with the middle joint bending toward (bx, by, bz) in the root's frame.
   */
  private reach(upper: string, middle: string, tip: string, goal: THREE.Vector3, bx: number, by: number, bz: number, weight: number): void {
    if (weight <= 0) return;
    const a = this.bones.get(upper), b = this.bones.get(middle), c = this.bones.get(tip);
    if (!a || !b || !c) return;
    const base = a.getWorldPosition(this.joint);
    const upperLength = base.distanceTo(b.getWorldPosition(this.elbow));
    const lowerLength = this.elbow.distanceTo(c.getWorldPosition(this.end));
    const target = this.target.copy(goal).applyMatrix4(this.root.matrixWorld);
    const toward = this.end.copy(target).sub(base);
    const distance = THREE.MathUtils.clamp(toward.length(), Math.abs(upperLength - lowerLength) + 1e-5, (upperLength + lowerLength) * .999);
    toward.normalize();
    // The bend, square to the reach, in the plane the bend hint makes with it.
    const bend = this.bend.set(bx, by, bz).transformDirection(this.root.matrixWorld);
    bend.addScaledVector(toward, -bend.dot(toward));
    if (bend.lengthSq() < 1e-8) bend.set(0, 1, 0).addScaledVector(toward, -toward.y);
    bend.normalize();
    // Law of cosines: how far off the straight line to the goal the upper bone points.
    const cos = (upperLength ** 2 + distance ** 2 - lowerLength ** 2) / (2 * upperLength * distance);
    const angle = Math.acos(THREE.MathUtils.clamp(cos, -1, 1));
    const upperDirection = toward.clone().multiplyScalar(Math.cos(angle)).addScaledVector(bend, Math.sin(angle));
    const knee = base.clone().addScaledVector(upperDirection, upperLength);
    const end = base.clone().addScaledVector(toward, distance);
    this.aimWorld(a, b, upperDirection, weight);
    this.aimWorld(b, c, end.sub(knee).normalize(), weight);
  }

  /** Turns `bone` so the way to `child` points along a world direction. */
  private aimWorld(bone: THREE.Bone, child: THREE.Bone, direction: THREE.Vector3, weight: number): void {
    if (!bone.parent) return;
    bone.getWorldPosition(this.point);
    child.getWorldPosition(this.end).sub(this.point).normalize();
    this.turn.setFromUnitVectors(this.end, direction);
    bone.getWorldQuaternion(this.world);
    this.world.premultiply(this.turn);
    bone.parent.getWorldQuaternion(this.parent).invert();
    this.world.premultiply(this.parent);
    bone.quaternion.slerp(this.world, weight);
    bone.updateWorldMatrix(false, true);
  }

  /**
   * In the water, in the pose of a stroke (see SwimStrokes). Directions are in the body's own frame, so
   * the caller tips the whole figure to lie it on its front or back.
   */
  swimPose(pose: SwimPoseFrame): void {
    this.root.updateWorldMatrix(true, true);
    // The thighs hang from the lowest spine bone; they are aimed after it.
    this.aim('Bip01Spine', 'Bip01Spine1', pose.spine, 1, 0, 1);
    this.aim('Bip01Spine1', 'Bip01Spine2', pose.chest, 1, 0, 1);
    this.aim('Bip01Neck', 'Bip01Head', pose.neck, 1, 0, 1);
    const head = this.bones.get('Bip01Head');
    if (head?.parent && pose.headTurn) {
      this.direction.set(0, 1, 0).transformDirection(this.root.matrixWorld);
      this.world.setFromAxisAngle(this.direction, -pose.headTurn).multiply(head.getWorldQuaternion(this.turn));
      head.quaternion.copy(this.world.premultiply(head.parent.getWorldQuaternion(this.parent).invert()));
      head.updateWorldMatrix(false, true);
    }
    for (const [name, spread, i] of [['L', -1, 0], ['R', 1, 1]] as const) {
      const prefix = `Bip01${name}`;
      const aim = (bone: string, child: string, [x, y, z]: Way) => this.aim(prefix + bone, prefix + child, x, y, z * spread, 1);
      aim('UpperArm', 'Forearm', pose.arms[i].upper);
      aim('Forearm', 'Hand', pose.arms[i].lower);
      aim('Thigh', 'Calf', pose.legs[i].upper);
      aim('Calf', 'Foot', pose.legs[i].lower);
      aim('Foot', 'Toe0', pose.legs[i].foot);
    }
  }

  private aim(name: string, childName: string, x: number, y: number, z: number, weight: number): void {
    if (weight <= 0) return;
    const bone = this.bones.get(name), child = this.bones.get(childName);
    if (!bone || !child || !bone.parent) return;
    bone.getWorldPosition(this.point);
    child.getWorldPosition(this.end).sub(this.point).normalize();
    this.direction.set(x, y, z).transformDirection(this.root.matrixWorld);
    this.turn.setFromUnitVectors(this.end, this.direction);
    bone.getWorldQuaternion(this.world);
    this.world.premultiply(this.turn);
    bone.parent.getWorldQuaternion(this.parent).invert();
    this.world.premultiply(this.parent);
    bone.quaternion.slerp(this.world, weight);
    bone.updateWorldMatrix(false, true);
  }
}
