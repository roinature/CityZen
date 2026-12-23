import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { CharacterCarPose, type BikeRig, type CarLegPose } from './CharacterCarPose.js';
import { createGun, disposeGun, lookTextures } from './PlayerAppearance.js';
import type { PlayerLook } from './PlayerWallet.js';
import { gunHold, gunOrientation, isTwoHandedGun, TWO_HANDED_AIM, TWO_HANDED_CARRY } from './GunHold.js';

/**
 * Gaits from slowest to fastest. `hurry` is how far past its recorded pace a
 * gait is played before the next one starts to blend in.
 */
const GAITS = [{ clip: 'walk', hurry: 1.5 }, { clip: 'jog', hurry: 1 }, { clip: 'run', hurry: 1 }] as const;
const IDLE = 'idle';
const JUMP = 'jump';
const LAND = 'land';

interface Explorer { scene: THREE.Object3D; clips: THREE.AnimationClip[]; /** World units per metre. */ unit: number }
interface Gait { action: THREE.AnimationAction; /** World units per loop. */ stride: number; /** World units per second up to which this gait plays alone. */ speed: number }

let pending: Promise<Explorer> | undefined;

/** Loads the character once; every avatar clones it and shares its geometry and textures. */
function loadExplorer(): Promise<Explorer> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene, animations } = await new GLTFLoader().loadAsync(`${(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? `/`}models/explorer/explorer.glb`);
    return { scene, clips: animations, unit: EXPLORE_HUMAN_HEIGHT / (scene.userData.height as number) };
  }).catch(error => { pending = undefined; throw error; });
}

/** Fetches the character (and the cloning code) ahead of the first trip, so it is there when the trip starts. */
export function preloadExplorer(): Promise<unknown> {
  return Promise.all([loadExplorer(), import('three/addons/utils/SkeletonUtils.js')]);
}

/**
 * The explore character (Microsoft Rocketbox, baked by scripts/build-explorer.py),
 * with its poses blended: the two gaits nearest its speed, standing, and the
 * jump and the landing over them. Feet stay planted: the gait advances with the
 * ground covered.
 */
export class PersonAvatar {
  readonly group = new THREE.Group();
  private figure?: THREE.Object3D;
  private mixer?: THREE.AnimationMixer;
  private gaits: Gait[] = [];
  private idle?: THREE.AnimationAction;
  private phase = 0;
  private idleTime = 0;
  /** 0 standing, 1 on the move. */
  private moving = 0;
  /** Fractional index into the gaits. */
  private gait = 0;
  private jump?: THREE.AnimationAction;
  private land?: THREE.AnimationAction;
  /** How much of the pose is the flight's, 0 to 1, and how far through it is: 0.5 at the top. */
  private flying = 0;
  private flight = 0;
  private leapt = false;
  /** How much of the pose is the landing's, and the seconds since touchdown. */
  private landing = 0;
  private landTime = 0;
  /** Ankles and toes, with the height above the ground each kind sits at standing. */
  private feet: { bone: THREE.Object3D; rest: number }[] = [];
  private disposed = false;
  private carRig?: CharacterCarPose;
  /** World units per metre of the character. */
  private unit = 1;
  /** What the player has bought to wear and carry; null for the character as it comes. */
  private look: PlayerLook | null = null;
  private lookKey = '';
  /** The character's own skins, and this avatar's repainted copies of them. */
  private skins: { mesh: THREE.Mesh; original: THREE.MeshStandardMaterial; own?: THREE.MeshStandardMaterial }[] = [];
  private gun?: THREE.Group;
  /** Where a gun sits in the right hand, worked out once in the standing pose. */
  private gunMount?: THREE.Matrix4;
  /** How the gun sits in the hand while it hangs at the side. */
  private gunRest = new THREE.Quaternion();
  /** Where the middle of the shoulders is as the figure stands, in the avatar's frame (metres). */
  private shoulderMid = new THREE.Vector3();
  /** Standing-pose local rotations of the finger bones, so two-handed grips curl deterministically. */
  private fingerRest = new Map<string, THREE.Quaternion>();
  /** Things to fix to bones once the figure has loaded. */
  private pendingKit: { bone: string; object: THREE.Object3D; place: (bone: THREE.Vector3) => THREE.Vector3 }[] = [];
  /** In the water: the arm cycle in radians, and 0 treading → 1 swimming. */
  private swimming: { stroke: number; moving: number } | null = null;
  private seated: { amount: number; duck: number; steer: number; recline?: number; bike?: boolean; swing?: number; side?: number; entry?: CarLegPose; rig?: BikeRig } | null = null;

  get hipHeight(): number | undefined { return this.carRig?.hipHeight; }

  constructor(onReady: () => void) {
    this.group.name = 'explore-person';
    void Promise.all([loadExplorer(), import('three/addons/utils/SkeletonUtils.js')]).then(([explorer, { clone }]) => {
      if (this.disposed) return;
      const figure = clone(explorer.scene);
      const mixer = new THREE.AnimationMixer(figure);
      const play = (name: string) => {
        const clip = THREE.AnimationClip.findByName(explorer.clips, name);
        if (!clip) throw new Error(`The explore character has no ${name} clip`);
        return mixer.clipAction(clip).play();
      };
      this.gaits = GAITS.map(({ clip, hurry }) => {
        const action = play(clip);
        const stride = (explorer.scene.userData[`stride_${clip}`] as number) * explorer.unit;
        return { action, stride, speed: stride / action.getClip().duration * hurry };
      });
      this.idle = play(IDLE);
      this.jump = play(JUMP);
      this.land = play(LAND);

      figure.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = false; // The traveller draws a contact shadow.
        child.receiveShadow = true;
        child.frustumCulled = false;
      });
      figure.scale.setScalar(explorer.unit);
      figure.rotation.y = Math.PI / 2; // The figure faces +Z; the controller walks along +X.
      this.group.add(figure);
      this.figure = figure;
      this.mixer = mixer;
      // Sample the standing hips before applying any seated pose requested while loading.
      const seated = this.seated;
      this.seated = null;
      this.pose();
      this.feet = ['Foot', 'Toe0'].flatMap(part => {
        const bones = ['L', 'R'].map(side => {
          const bone = figure.getObjectByName(`Bip01_${side}_${part}`);
          if (!bone) throw new Error(`The explore character has no ${side} ${part} bone`);
          return bone;
        });
        const rest = Math.min(...bones.map(bone => this.heightOf(bone)));
        return bones.map(bone => ({ bone, rest }));
      });
      this.carRig = new CharacterCarPose(this.group);
      this.unit = explorer.unit;
      figure.traverse(child => {
        if (!(child instanceof THREE.Mesh) || Array.isArray(child.material)) return;
        if (['body', 'head', 'opacity'].includes(child.material.name)) this.skins.push({ mesh: child, original: child.material });
      });
      this.gunMount = this.mountGun(figure);
      this.measureShoulders(figure);
      for (const kit of this.pendingKit.splice(0)) this.fix(kit.bone, kit.object, kit.place);
      this.applyLook();
      this.seated = seated;
      this.pose();
      onReady();
    }).catch(error => console.warn('Explore figure unavailable; keeping the original Explore character.', error));
  }

  /**
   * `distance` is the ground covered; `rise` the upward speed in the air as a
   * share of a jump's at take-off, so 1 down to -1 over a jump, or null on the ground.
   */
  update(dt: number, distance: number, rise: number | null): void {
    if (this.seated || this.swimming) this.carRig?.reset();
    this.seated = this.swimming = null;
    if (!this.figure || dt <= 0) return;
    const { damp, clamp } = THREE.MathUtils;
    this.idleTime += dt;
    if (rise !== null) {
      // The gait waits where it was, to carry on from there after landing.
      if (!this.flying) this.leapt = rise > 0;
      // A step off a kerb is over before the legs have tucked far.
      this.flying = damp(this.flying, 1, this.leapt ? 25 : 5, dt);
      this.flight = clamp((1 - rise) / 2, 0, 1);
      this.landing = damp(this.landing, 0, 25, dt);
      this.pose();
      return;
    }
    const moving = distance > 1e-7;
    if (this.flying) {
      // The landing starts in the pose the flight ends in, so it takes straight over.
      this.landing = this.flying;
      this.landTime = this.flying = 0;
    } else if (this.landing) {
      this.landTime += dt;
      // On the move the legs run on out of the landing; standing, it plays out.
      if (moving) this.landing = damp(this.landing, 0, 9, dt);
      if (this.landTime >= this.land!.getClip().duration || this.landing < 0.001) this.landing = 0;
    }
    this.moving = damp(this.moving, moving ? 1 : 0, 12, dt);
    if (moving) this.gait = damp(this.gait, this.gaitFor(distance / dt), 8, dt);
    this.phase += distance / this.strideAt(this.gait);
    this.pose();
  }

  /**
   * Fixes something worn (a cap, a badge) to a bone, such as 'Bip01_Head'. The
   * object is built in world units facing +X; `place` is told where the bone
   * is as the figure stands, in the avatar's frame (feet at the origin,
   * facing +X), and answers where the object goes. Call before the walking starts.
   */
  attach(bone: string, object: THREE.Object3D, place: (bone: THREE.Vector3) => THREE.Vector3): void {
    if (this.figure) this.fix(bone, object, place);
    else this.pendingKit.push({ bone, object, place });
  }

  private fix(name: string, object: THREE.Object3D, place: (bone: THREE.Vector3) => THREE.Vector3): void {
    const bone = this.figure?.getObjectByName(name);
    if (!bone) return;
    this.group.updateWorldMatrix(true, true);
    const toGroup = this.group.matrixWorld.clone().invert();
    const at = place(new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toGroup));
    const worn = new THREE.Matrix4().compose(at, new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    toGroup.multiply(bone.matrixWorld).invert().multiply(worn).decompose(object.position, object.quaternion, object.scale);
    bone.add(object);
  }

  /** Dresses the character in what the player has bought; null puts it back as it came. */
  setLook(look: PlayerLook | null): void {
    this.look = look;
    if (this.figure) this.applyLook();
  }

  private applyLook(): void {
    const look = this.look;
    const key = look ? JSON.stringify(look) : '';
    if (key === this.lookKey) return;
    this.lookKey = key;
    this.clearLook();
    if (!look) return;
    const sheet = (name: string) => this.skins.find(skin => skin.original.name === name)?.original.map ?? null;
    const textures = lookTextures(sheet('body'), sheet('head'), sheet('opacity'), look);
    for (const skin of this.skins) {
      const name = skin.original.name;
      // The tufts on top are the first thing a barber's clippers take off.
      if (name === 'opacity') skin.mesh.visible = !look.hair.crop;
      const map = name === 'body' ? textures.body : name === 'head' ? textures.head : textures.tufts;
      if (!map) continue;
      skin.own = skin.original.clone();
      skin.own.map = map;
      skin.mesh.material = skin.own;
    }
    const hand = this.figure!.getObjectByName('Bip01_R_Hand');
    if (look.gun && hand && this.gunMount) {
      this.gun = createGun(look.gun);
      this.gunMount.decompose(this.gun.position, this.gun.quaternion, this.gun.scale);
      this.gunRest.copy(this.gun.quaternion);
      this.gun.visible = !this.seated;
      hand.add(this.gun);
    }
  }

  private clearLook(): void {
    for (const skin of this.skins) {
      skin.mesh.visible = true;
      if (!skin.own) continue;
      skin.mesh.material = skin.original;
      skin.own.map?.dispose();
      skin.own.dispose();
      skin.own = undefined;
    }
    if (this.gun) disposeGun(this.gun);
    this.gun = undefined;
  }

  /**
   * A gun's place in the right hand, as a matrix under the hand bone: gripped
   * in the fist, pointing ahead and down as the arm hangs. Call in the standing pose.
   */
  private mountGun(figure: THREE.Object3D): THREE.Matrix4 | undefined {
    const hand = figure.getObjectByName('Bip01_R_Hand'), finger = figure.getObjectByName('Bip01_R_Finger1');
    if (!hand || !finger) return undefined;
    this.group.updateWorldMatrix(true, true);
    const toGroup = this.group.matrixWorld.clone().invert();
    const at = (bone: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toGroup);
    // The avatar faces +X in its group.
    const held = new THREE.Matrix4().compose(
      at(hand).lerp(at(finger), 0.75),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.95),
      new THREE.Vector3().setScalar(this.unit),
    );
    return toGroup.multiply(hand.matrixWorld).invert().multiply(held);
  }

  /**
   * Raises the right arm and points the carried gun along `direction`, a unit
   * vector in the world. A two-handed gun comes up to the shoulder instead,
   * both hands on it. Call after the walking pose, each frame it is aimed.
   */
  aimGun(direction: THREE.Vector3, weight: number): void {
    const figure = this.figure, gun = this.gun;
    if (!figure || !gun || !this.carRig || this.seated || weight <= 0) return;
    if (this.twoHandedCarry()) {
      this.holdTwoHanded(direction, weight);
      return;
    }
    const bone = (part: string) => figure.getObjectByName(`Bip01_R_${part}`);
    const upper = bone('UpperArm'), fore = bone('Forearm'), hand = bone('Hand');
    if (!upper || !fore || !hand) return;
    this.group.updateWorldMatrix(true, true);
    const at = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    const shoulder = at(upper), elbow = at(fore);
    const arm = shoulder.distanceTo(elbow) + elbow.distanceTo(at(hand));
    // A handgun is held out at arm's length; a long one is kept in closer.
    const reach = this.look?.gun === 'pistol' || this.look?.gun === 'revolver' ? 0.94 : 0.72;
    this.carRig.reachForDoor(shoulder.addScaledVector(direction, arm * reach), weight, 'R');
    // The barrel along the line of fire, the sights on top.
    const side = new THREE.Vector3().crossVectors(direction, THREE.Object3D.DEFAULT_UP);
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
    side.normalize();
    const aimed = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(direction, new THREE.Vector3().crossVectors(side, direction), side));
    hand.updateWorldMatrix(true, false);
    aimed.premultiply(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
    gun.quaternion.copy(this.gunRest).slerp(aimed, Math.min(1, weight));
    gun.updateWorldMatrix(false, true);
  }

  private measureShoulders(figure: THREE.Object3D): void {
    const l = figure.getObjectByName('Bip01_L_UpperArm'), r = figure.getObjectByName('Bip01_R_UpperArm');
    if (!l || !r) return;
    this.group.updateWorldMatrix(true, true);
    const toGroup = this.group.matrixWorld.clone().invert();
    const at = (bone: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toGroup);
    this.shoulderMid.copy(at(l).add(at(r)).multiplyScalar(0.5)).divideScalar(this.unit);
    this.fingerRest.clear();
    for (const side of ['L', 'R'] as const) {
      for (const f of ['Finger0', 'Finger01', 'Finger02', 'Finger1', 'Finger11', 'Finger12', 'Finger2', 'Finger21', 'Finger22', 'Finger3', 'Finger31', 'Finger32', 'Finger4', 'Finger41', 'Finger42']) {
        const name = `Bip01_${side}_${f}`;
        const b = figure.getObjectByName(name);
        if (b) this.fingerRest.set(name, b.quaternion.clone());
      }
    }
  }

  /** On foot, not swimming, with a two-handed gun in hand. */
  private twoHandedCarry(): boolean {
    return !!this.gun && !!this.carRig && !this.seated && !this.swimming && isTwoHandedGun(this.look?.gun);
  }

  /**
   * Two-handed hold. The gun is placed on the body (not hung from the arm): at
   * low-ready across the chest, angled forward-left and down, and as `weight`
   * rises toward `direction` it comes up to the shoulder with the barrel along
   * the aim. The right hand is brought to the pistol grip and the left hand to
   * the gun's forend, both by IK, so the hands follow the gun through the
   * walking sway and stay on it.
   */
  private holdTwoHanded(direction: THREE.Vector3 | null, weight: number): void {
    const figure = this.figure!, gun = this.gun!, rig = this.carRig!;
    const hold = gunHold(this.look?.gun);
    const handR = figure.getObjectByName('Bip01_R_Hand'), fingerR = figure.getObjectByName('Bip01_R_Finger1');
    const handL = figure.getObjectByName('Bip01_L_Hand'), fingerL = figure.getObjectByName('Bip01_L_Finger1');
    if (!hold || !handR || !fingerR || !handL || !fingerL) return;
    const w = direction ? THREE.MathUtils.smoothstep(Math.min(1, weight), 0, 1) : 0;
    this.group.updateWorldMatrix(true, true);
    // Aiming a long gun, the shooter blades the torso a little, left shoulder toward the target.
    const spine = figure.getObjectByName('Bip01_Spine1');
    if (spine && w > 0) {
      const twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.34 * w);
      const groupQ0 = this.group.getWorldQuaternion(new THREE.Quaternion());
      const world = spine.getWorldQuaternion(new THREE.Quaternion()).premultiply(groupQ0.clone().multiply(twist).multiply(groupQ0.invert()));
      spine.quaternion.copy(spine.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
      spine.updateWorldMatrix(false, true);
    }
    this.group.updateWorldMatrix(true, true);
    const groupQ = this.group.getWorldQuaternion(new THREE.Quaternion());

    // Blend the stance from carry to aim, in the body's frame.
    const mix = (a: readonly [number, number, number], b: readonly [number, number, number]) =>
      new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), w);
    const gripBody = mix(TWO_HANDED_CARRY.grip, TWO_HANDED_AIM.grip);
    const barrelBody = mix(TWO_HANDED_CARRY.barrel, TWO_HANDED_AIM.barrel).normalize();
    const roll = TWO_HANDED_CARRY.roll + (TWO_HANDED_AIM.roll - TWO_HANDED_CARRY.roll) * w;
    // Walking: a small bob and sway of the gun, the arms following it.
    const sway = Math.sin(this.phase * Math.PI * 4) * this.moving * (1 - 0.6 * w);
    gripBody.y += 0.008 * sway;
    gripBody.x += 0.004 * Math.cos(this.phase * Math.PI * 4) * this.moving * (1 - w);
    barrelBody.y += 0.03 * sway;
    barrelBody.normalize();

    // Aiming turns the gun onto the line of fire, pitched up or down with it.
    const aimBody = direction ? direction.clone().applyQuaternion(groupQ.clone().invert()).normalize() : new THREE.Vector3(1, 0, 0);
    if (w > 0) {
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), aimBody);
      barrelBody.applyQuaternion(new THREE.Quaternion().slerp(turn, w)).normalize();
    }

    const orientBody = gunOrientation(barrelBody, roll);
    // Anchored to the shoulders as they are now, so the gun rides with the torso's walk bob and the arms keep their reach.
    const mid = new THREE.Vector3();
    const sl = figure.getObjectByName('Bip01_L_UpperArm'), sr = figure.getObjectByName('Bip01_R_UpperArm');
    if (sl && sr) {
      const toGroup = this.group.matrixWorld.clone().invert();
      mid.copy(sl.getWorldPosition(new THREE.Vector3()).add(sr.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5).applyMatrix4(toGroup)).divideScalar(this.unit);
    } else mid.copy(this.shoulderMid);
    const gripGroup = mid.add(gripBody).multiplyScalar(this.unit);
    const gunWorldQ = groupQ.clone().multiply(orientBody);
    const gripWorld = gripGroup.clone().applyMatrix4(this.group.matrixWorld);

    // Helper: set a hand bone's world orientation from desired gun-space finger (+X) and palm (+Y) directions.
    // On this rig, both L and R hands have +X along fingers and +Y out of the palm (R: +Z thumb; L: -Z thumb).
    const orientHand = (hand: THREE.Object3D, gq: THREE.Quaternion, fingerGun: THREE.Vector3, palmGun: THREE.Vector3) => {
      const ax = fingerGun.clone().normalize().applyQuaternion(gq);
      const ayHint = palmGun.clone().normalize().applyQuaternion(gq);
      const az = new THREE.Vector3().crossVectors(ax, ayHint).normalize();
      const ay = new THREE.Vector3().crossVectors(az, ax).normalize();
      const wq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, ay, az));
      hand.quaternion.copy(hand.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq));
      hand.updateWorldMatrix(false, true);
    };

    const palm = (hand: THREE.Object3D, finger: THREE.Object3D) =>
      hand.getWorldPosition(new THREE.Vector3()).lerp(finger.getWorldPosition(new THREE.Vector3()), 0.75);

    // Right (trigger) hand onto the pistol grip / stock wrist: fingers forward-down, palm pressed left (-Z) against the grip, thumb on top (+Y).
    const rightFingerDir = new THREE.Vector3(0.92, -0.28, -0.24);
    const rightPalmDir = new THREE.Vector3(0.0, 0.14, -1.0);
    const rightPole = new THREE.Vector3(-0.35 + 0.10 * w, -1.0, 0.45 - 0.05 * w);
    for (let i = 0; i < 4; i++) {
      this.group.updateWorldMatrix(true, true);
      orientHand(handR, gunWorldQ, rightFingerDir, rightPalmDir);
      const delta = gripWorld.clone().sub(palm(handR, fingerR));
      rig.reachForDoor(handR.getWorldPosition(new THREE.Vector3()).add(delta), 1, 'R', true, rightPole);
    }
    this.group.updateWorldMatrix(true, true);
    orientHand(handR, gunWorldQ, rightFingerDir, rightPalmDir);

    // The gun rides in the right fist, turned to the stance rather than hanging with the wrist.
    gun.quaternion.copy(handR.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(gunWorldQ));
    gun.updateWorldMatrix(false, true);

    // Left (support) hand under the forend: forearm arrives from the left (-Z), fingers wrap across to the right (+Z) and slightly forward/up,
    // palm faces UP (+Y) and slightly inward (-Z) cradling the forend, thumb (-Z of L_Hand) lies forward along +X.
    const forendTarget = this.reachableForend(figure, gun, hold.forend);
    // Offset the bone centerline slightly below the forend bottom so the palm surface sits cleanly against it without clipping through the barrel.
    const gunUp = new THREE.Vector3(0, 1, 0).applyQuaternion(gunWorldQ);
    const forendWorld = forendTarget.clone().addScaledVector(gunUp, -0.012 * this.unit);
    const leftFingerDir = new THREE.Vector3(0.28, 0.25, 0.93);
    const leftPalmDir = new THREE.Vector3(-0.10, 0.96, -0.26);
    const leftPole = new THREE.Vector3(-0.10, -1.0, -0.35);
    const gq = gun.getWorldQuaternion(new THREE.Quaternion());
    for (let i = 0; i < 4; i++) {
      this.group.updateWorldMatrix(true, true);
      orientHand(handL, gq, leftFingerDir, leftPalmDir);
      const delta = forendWorld.clone().sub(palm(handL, fingerL));
      rig.reachForDoor(handL.getWorldPosition(new THREE.Vector3()).add(delta), 1, 'L', true, leftPole);
    }
    this.group.updateWorldMatrix(true, true);
    orientHand(handL, gq, leftFingerDir, leftPalmDir);

    // Curl both hands' fingers deterministically from their standing rest pose (+Z curls inward toward the +Y palm).
    const curl = (side: 'L' | 'R', map: Record<string, number>) => {
      for (const [f, angle] of Object.entries(map)) {
        const name = `Bip01_${side}_${f}`;
        const b = figure.getObjectByName(name);
        const rest = this.fingerRest.get(name);
        if (!b || !rest) continue;
        b.quaternion.copy(rest);
        b.rotateZ(angle);
      }
    };
    curl('R', {
      Finger01: 0.35, Finger02: 0.35,
      Finger1: 0.28, Finger11: 0.40, Finger12: 0.30,
      Finger2: 0.72, Finger21: 0.85, Finger22: 0.65,
      Finger3: 0.75, Finger31: 0.85, Finger32: 0.65,
      Finger4: 0.72, Finger41: 0.82, Finger42: 0.60,
    });
    curl('L', {
      Finger01: 0.22, Finger02: 0.28,
      Finger1: 0.55, Finger11: 0.70, Finger12: 0.50,
      Finger2: 0.58, Finger21: 0.72, Finger22: 0.52,
      Finger3: 0.58, Finger31: 0.72, Finger32: 0.52,
      Finger4: 0.55, Finger41: 0.68, Finger42: 0.48,
    });
    this.group.updateWorldMatrix(true, true);
  }

  /**
   * The gun's forend point in the world. If the left arm cannot reach it (a long
   * gun held out at the shoulder, or the torso turning mid-stride), the point
   * slides back along the gun toward the grip, so the left hand still lands on
   * the handguard rather than stopping short of it in the air.
   */
  private reachableForend(figure: THREE.Object3D, gun: THREE.Object3D, forend: readonly [number, number, number]): THREE.Vector3 {
    const shoulder = figure.getObjectByName('Bip01_L_UpperArm'), elbow = figure.getObjectByName('Bip01_L_Forearm'), hand = figure.getObjectByName('Bip01_L_Hand');
    const finger = figure.getObjectByName('Bip01_L_Finger1');
    const point = new THREE.Vector3(...forend);
    if (!shoulder || !elbow || !hand) return point.applyMatrix4(gun.matrixWorld);
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    // Total reach from shoulder to the palm (0.75 along wrist -> knuckle), leaving a slight natural bend in the elbow.
    const armLen = at(shoulder).distanceTo(at(elbow)) + at(elbow).distanceTo(at(hand));
    const palmLen = finger ? at(hand).distanceTo(at(finger)) * 0.75 : 0;
    const reach = armLen * 0.96 + palmLen * 0.85;
    const from = at(shoulder);
    const nearest = Math.max(0.1, forend[0] * 0.65);
    for (let i = 0; i < 12 && point.x > nearest; i++) {
      if (point.clone().applyMatrix4(gun.matrixWorld).distanceTo(from) <= reach) break;
      point.x -= 0.012;
    }
    return point.applyMatrix4(gun.matrixWorld);
  }

  /** Where the carried gun's barrel ends, in the world; false with no gun in hand. */
  muzzle(out: THREE.Vector3): boolean {
    const gun = this.gun;
    if (!gun || !gun.visible) return false;
    const [along, up] = gun.userData.muzzle as [number, number];
    gun.updateWorldMatrix(true, false);
    out.set(along, up, 0).applyMatrix4(gun.matrixWorld);
    return true;
  }

  /** Swimming or treading water; call each frame it lasts, in place of `update`. */
  swimPose(stroke: number, moving: number): void {
    this.seated = null;
    this.swimming = { stroke, moving };
    if (this.figure) this.pose();
  }

  /** Blend the same skinned character into the seat without swapping models or clips. */
  carPose(amount: number, duck: number, steer = 0, recline = 0, entry?: CarLegPose): void {
    this.seated = { amount, duck, steer, recline, entry };
    if (this.figure) this.pose();
  }

  reachForDoor(target: THREE.Vector3, weight: number, hand?: 'L' | 'R', skipLean = false): 'L' | 'R' | undefined {
    return this.carRig?.reachForDoor(target, weight, hand, skipLean);
  }

  pullDriver(target: THREE.Vector3, weight: number, lean: number, side: number): void {
    this.carRig?.pullDriverPose(target, weight, lean, side);
  }

  reactPose(react: number, stumble: number, side: number): void {
    this.carRig?.driverReactPose(react, stumble, side);
  }

  bikePose(amount: number, swing = 0, side = 1, steer = 0, rig?: BikeRig): void {
    this.seated = { amount, duck: 0, steer, bike: true, swing, side, rig };
    if (this.figure) this.pose();
  }

  /** Where `speed` falls among the gaits' own paces, as a fractional index. */
  private gaitFor(speed: number): number {
    const g = this.gaits;
    if (speed <= g[0].speed) return 0;
    for (let i = 0; i < g.length - 1; i++) {
      if (speed <= g[i + 1].speed) return i + (speed - g[i].speed) / (g[i + 1].speed - g[i].speed);
    }
    return g.length - 1;
  }

  private strideAt(gait: number): number {
    const i = Math.floor(gait), t = gait - i;
    const a = this.gaits[i], b = this.gaits[Math.min(i + 1, this.gaits.length - 1)];
    return a.stride + (b.stride - a.stride) * t;
  }

  private pose(): void {
    if (this.gun) {
      this.gun.visible = !this.seated;
      this.gun.quaternion.copy(this.gunRest);
    }
    if (this.swimming) {
      if (this.gun) this.gun.visible = false;
      this.figure!.position.y = 0;
      this.carRig?.reset();
      for (const { action } of this.gaits) action.setEffectiveWeight(0);
      this.idle!.time = 0;
      this.idle!.setEffectiveWeight(1);
      this.jump!.setEffectiveWeight(0); this.land!.setEffectiveWeight(0);
      this.mixer!.update(0);
      this.carRig?.swimPose(this.swimming.stroke, this.swimming.moving);
      return;
    }
    if (this.seated) {
      this.figure!.position.y = 0;
      this.carRig?.reset();
      for (const { action } of this.gaits) action.setEffectiveWeight(0);
      this.idle!.time = 0;
      this.idle!.setEffectiveWeight(1);
      this.jump!.setEffectiveWeight(0); this.land!.setEffectiveWeight(0);
      this.mixer!.update(0);
      if (this.seated.bike) this.carRig?.bikePose(this.seated.amount, this.seated.swing ?? 0, this.seated.side ?? 1, this.seated.steer, this.seated.rig);
      else this.carRig?.apply(this.seated.amount, this.seated.duck, this.seated.steer, this.seated.recline, this.seated.entry);
      return;
    }
    const loop = this.phase % 1;
    const upright = (1 - this.flying) * (1 - this.landing);
    this.gaits.forEach(({ action }, i) => {
      action.time = loop * action.getClip().duration;
      action.setEffectiveWeight(Math.max(0, 1 - Math.abs(this.gait - i)) * this.moving * upright);
    });
    this.idle!.time = this.idleTime % this.idle!.getClip().duration;
    this.idle!.setEffectiveWeight((1 - this.moving) * upright);
    this.jump!.time = this.flight * this.jump!.getClip().duration;
    this.jump!.setEffectiveWeight(this.flying);
    this.land!.time = Math.min(this.landTime, this.land!.getClip().duration);
    this.land!.setEffectiveWeight((1 - this.flying) * this.landing);
    this.mixer!.update(0);
    this.plant();
    if (this.twoHandedCarry()) this.holdTwoHanded(null, 0);
  }

  /**
   * A landing blended into a stride crouches the hips over a straight leg, which
   * would push that foot through the ground: lift the body until no ankle or toe
   * is lower than it stands.
   */
  private plant(): void {
    const figure = this.figure!;
    figure.position.y = 0;
    if (!this.landing || !this.moving || this.flying) return;
    figure.position.y = Math.max(0, ...this.feet.map(({ bone, rest }) => rest - this.heightOf(bone)));
  }

  /** A bone's height above the group's origin, the ground under the feet. */
  private heightOf(bone: THREE.Object3D): number {
    return this.group.worldToLocal(bone.getWorldPosition(new THREE.Vector3())).y;
  }

  dispose(): void {
    this.disposed = true;
    this.clearLook();
    if (this.figure) {
      this.mixer!.stopAllAction();
      this.mixer!.uncacheRoot(this.figure);
      // Geometry and materials stay with the shared character.
      this.figure.traverse(child => { if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose(); });
    }
    this.figure = undefined;
    this.group.clear();
  }
}
