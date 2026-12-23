import * as THREE from 'three';

export interface CarLegPose { yaw: number; legs: number; side: number }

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

  constructor(private root: THREE.Object3D) {
    root.traverse(node => {
      if (node instanceof THREE.Bone) this.bones.set(node.name.replace(/[ _]/g, ''), node);
    });
    root.updateWorldMatrix(true, true);
    const pelvis = this.bones.get('Bip01Pelvis');
    this.hipHeight = pelvis ? root.worldToLocal(pelvis.getWorldPosition(new THREE.Vector3())).y : .077;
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
    // Lean from the waist to pass beneath the door frame, then settle back.
    // Rocketbox parents its thighs to the lowest spine bone. Bend the next
    // joint instead so leaning does not drag the hips or the planted legs.
    this.aim('Bip01Spine1', 'Bip01Spine2', (.2 - recline) * seated + 2 * duck, 1, 0, Math.max(seated, duck));
    this.aim('Bip01Neck', 'Bip01Head', .3 * duck, 1, 0, Math.max(duck, recline > 0 ? seated : 0));
    if (head?.parent && headLook) {
      // A reclined back should not leave the driver looking up at the roof.
      const localLook = head.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(headLook);
      head.quaternion.slerp(localLook, seated * (1 - duck));
      head.updateWorldMatrix(false, true);
    }
    for (const side of ['L', 'R']) {
      const spread = side === 'L' ? -1 : 1;
      const prefix = `Bip01${side}`;
      // Keep both feet outside while the hips settle. The inside leg comes in
      // first; the trailing leg follows after the body is supported by the seat.
      const first = entry && spread === -entry.side;
      const legTurn = entry ? THREE.MathUtils.smoothstep(entry.legs, first ? 0 : .28, first ? .72 : 1) : 1;
      const yaw = entry ? -entry.side * Math.PI / 2 * (1 - legTurn) - entry.yaw : 0;
      const legAim = (name: string, child: string, x: number, y: number, z: number) => {
        this.aim(prefix + name, prefix + child, x * Math.cos(yaw) + z * Math.sin(yaw), y,
          z * Math.cos(yaw) - x * Math.sin(yaw), seated);
      };
      // Thighs reach forward, knees bend, and the feet stay pointed at the pedals.
      legAim('Thigh', 'Calf', 1, .55, spread * .05);
      legAim('Calf', 'Foot', 1, -.6, 0);
      legAim('Foot', 'Toe0', 1, -.08, 0);
      // Both hands move from the sides to the steering wheel.
      this.aim(prefix + 'UpperArm', prefix + 'Forearm', .48, -.85, spread * .08, seated);
      this.aim(prefix + 'Forearm', prefix + 'Hand', 1, .35 + spread * steer * .25, -spread * .18, seated);
    }
  }

  /** Two-bone IK: keep a bent elbow while the hand follows a moving door handle. */
  reachForDoor(target: THREE.Vector3, weight: number, hand?: 'L' | 'R'): 'L' | 'R' {
    this.root.updateWorldMatrix(true, true);
    if (!hand) {
      const distance = (side: string) => this.bones.get(`Bip01${side}UpperArm`)?.getWorldPosition(new THREE.Vector3()).distanceToSquared(target) ?? Infinity;
      hand = distance('L') < distance('R') ? 'L' : 'R';
    }
    const prefix = `Bip01${hand}`, upper = this.bones.get(prefix + 'UpperArm');
    const elbow = this.bones.get(prefix + 'Forearm'), palm = this.bones.get(prefix + 'Hand');
    if (!upper || !elbow || !palm || weight <= 0) return hand;
    const localTarget = this.root.worldToLocal(target.clone());
    if (localTarget.y < this.hipHeight + .045) {
      this.aim('Bip01Spine1', 'Bip01Spine2', .55, 1, 0, weight * .85);
    }
    const shoulder = upper.getWorldPosition(new THREE.Vector3());
    const joint = elbow.getWorldPosition(new THREE.Vector3()), end = palm.getWorldPosition(new THREE.Vector3());
    const a = shoulder.distanceTo(joint), b = joint.distanceTo(end);
    const direction = target.clone().sub(shoulder);
    const d = THREE.MathUtils.clamp(direction.length(), Math.abs(a - b) + 1e-6, a + b - 1e-6);
    direction.normalize();
    // Bend down and away from the chest rather than locking the elbow straight.
    const pole = new THREE.Vector3(0, -1, hand === 'L' ? -.35 : .35).transformDirection(this.root.matrixWorld);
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

  /** Sport riding: hips straddle the saddle, feet fold back onto the pegs. */
  bikePose(amount: number, swing: number, side: number, steer = 0): void {
    amount = THREE.MathUtils.clamp(amount, 0, 1);
    this.root.updateWorldMatrix(true, true);
    this.aim('Bip01Spine1', 'Bip01Spine2', .7, 1, 0, amount);
    for (const [name, spread] of [['L', -1], ['R', 1]] as const) {
      const prefix = `Bip01${name}`;
      const lift = spread === -side ? swing : 0;
      this.aim(prefix + 'Thigh', prefix + 'Calf', .7, -.65 + lift * 1.5, spread * (.45 + lift), amount);
      this.aim(prefix + 'Calf', prefix + 'Foot', -.55, -1, spread * .08, amount);
      this.aim(prefix + 'Foot', prefix + 'Toe0', 1, -.1, 0, amount);
      this.aim(prefix + 'UpperArm', prefix + 'Forearm', .7, -1.1, spread * .2, amount);
      this.aim(prefix + 'Forearm', prefix + 'Hand', 1, -.65 + spread * steer * .3, 0, amount);
    }
  }

  /**
   * In the water: treading at rest (arms sculling out to the sides, legs
   * cycling under), front crawl on the move. `stroke` is the arm cycle in
   * radians; `moving` blends 0 treading → 1 crawl. Directions are in the
   * body's own frame (+Y to the head, +X the way the chest faces), so the
   * caller tips the whole figure forward to lie it in the water.
   */
  swimPose(stroke: number, moving: number): void {
    moving = THREE.MathUtils.clamp(moving, 0, 1);
    this.root.updateWorldMatrix(true, true);
    const mix = (a: number, b: number) => a + (b - a) * moving;
    // Arch the back a little and lift the head to look the way it swims.
    this.aim('Bip01Spine1', 'Bip01Spine2', mix(.05, -.15), 1, 0, 1);
    this.aim('Bip01Neck', 'Bip01Head', mix(.1, -.7), 1, 0, 1);
    for (const [name, spread] of [['L', -1], ['R', 1]] as const) {
      const prefix = `Bip01${name}`;
      // Crawl: the arms take turns, reaching overhead, pulling down under the chest, recovering over the back.
      const t = stroke + (spread > 0 ? Math.PI : 0);
      const s = Math.sin(t), c = Math.cos(t);
      // Treading: both hands scull out and in together, just under the surface.
      const scull = Math.sin(stroke);
      this.aim(prefix + 'UpperArm', prefix + 'Forearm',
        mix(.35 + .25 * scull, .9 * s), mix(-.35, c), spread * mix(.85, .22), 1);
      this.aim(prefix + 'Forearm', prefix + 'Hand',
        mix(.75 + .3 * scull, .9 * s + .35), mix(-.15, c), spread * mix(.45, .12), 1);
      // Legs: an eggbeater kick treading, a quick flutter (three to a stroke) swimming.
      const kick = 3 * stroke + (spread > 0 ? Math.PI : 0);
      const cycle = stroke * .8 + (spread > 0 ? Math.PI : 0);
      this.aim(prefix + 'Thigh', prefix + 'Calf',
        mix(.45 + .2 * Math.sin(cycle), .22 * Math.sin(kick)), -1, spread * mix(.35, .06), 1);
      this.aim(prefix + 'Calf', prefix + 'Foot',
        mix(-.3 + .2 * Math.cos(cycle), -.25 + .25 * Math.sin(kick - 1)), -1, spread * mix(.2, .03), 1);
      this.aim(prefix + 'Foot', prefix + 'Toe0', mix(1, -.15), mix(-.1, -1), 0, 1);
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
