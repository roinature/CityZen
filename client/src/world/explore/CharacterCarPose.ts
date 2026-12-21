import * as THREE from 'three';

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
  apply(seated: number, duck: number, steer = 0, recline = 0): void {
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
      // Thighs reach forward, knees bend, and the feet stay pointed at the pedals.
      this.aim(prefix + 'Thigh', prefix + 'Calf', 1, .55, spread * .05, seated);
      this.aim(prefix + 'Calf', prefix + 'Foot', 1, -.6, 0, seated);
      this.aim(prefix + 'Foot', prefix + 'Toe0', 1, -.08, 0, seated);
      // Both hands move from the sides to the steering wheel.
      this.aim(prefix + 'UpperArm', prefix + 'Forearm', .48, -.85, spread * .08, seated);
      this.aim(prefix + 'Forearm', prefix + 'Hand', 1, .35 + spread * steer * .25, -spread * .18, seated);
    }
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
