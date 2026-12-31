import * as THREE from 'three';
import { EXPLORE_HUMAN_HEIGHT } from '../HumanScale.js';
import { CharacterCarPose, type BikePlant, type BikeRig, type BikeTrickPose, type CarLegPose } from './CharacterCarPose.js';
import { mirroredPhase, runsReversed, stepLength } from './GunFootwork.js';
import type { SwimPoseFrame } from './SwimStrokes.js';
import { createGun, disposeGun, haircutTexture, lookTextures, tattooMaterial } from './PlayerAppearance.js';
import { createScubaKit, disposeScubaKit, SCUBA_MOUNT_SPECS, type ScubaKit, type ScubaMountSlot } from './ScubaGear.js';
import { createAccessory, disposeWearable } from './WearableAccessories.js';
import { DEFAULT_BODY, activeWallet, type PlayerLook } from './PlayerWallet.js';
import {
  eyeAlong, gunOrientation, GunRecoilSpring, holdOf, isTwoHandedGun, sightHeight,
  PISTOL_EYE, TWO_HANDED_AIM, TWO_HANDED_CARRY, type GunHold,
} from './GunHold.js';

/**
 * Gaits from slowest to fastest. `hurry` is how far past its recorded pace a
 * gait is played before the next one starts to blend in.
 */
const GAITS = [{ clip: 'walk', hurry: 1.5 }, { clip: 'jog', hurry: 1 }, { clip: 'run', hurry: 1 }] as const;
const IDLE = 'idle';
const JUMP = 'jump';
const LAND = 'land';
const CAR_HIT = 'car-hit';
/** Clips of gestures.glb and hurt.glb: upper body only, so they play over standing and walking alike. */
export type GestureKind = 'wave' | 'threaten' | 'hit';
/** Seconds each gesture takes to blend in, and out. */
const GESTURES: Readonly<Record<GestureKind, readonly [number, number]>> = { wave: [0.22, 0.22], threaten: [0.22, 0.22], hit: [0.05, 0.16] };
const DEATH = 'death';
/** Most of the upper body's pose a gesture takes: a weight has to stay finite. */
const GESTURE_SHARE = 0.985;

/** Clips that take the whole body over: with a car, or going down for good. */
export type CarActionClip = 'car-hit' | 'death';

interface Explorer { scene: THREE.Object3D; clips: THREE.AnimationClip[]; /** World units per metre. */ unit: number }
interface Gait { action: THREE.AnimationAction; /** World units per loop. */ stride: number; /** World units per second up to which this gait plays alone. */ speed: number }

/** The player's own head, bare, under a hat, and on his default body (scripts/build-outfits.py). */
const HIS_HEADS = ['player_head', 'player_head_hat', 'explorer_man'];

/** Headwear his hair does not go under: it is worn round the head, or on the face. */
const OPEN_HEADWEAR = new Set<string>(['laurel', 'lei-crown', 'cyber-visor']);
/** The wearables are made to the measure of explorer.glb's head; his is larger, and further forward (in heights). */
const HIS_HAT = { scale: 1.12, ahead: 0.011 };

let pending: Promise<Explorer> | undefined;
/** Which of the player's sheet is hair; without it the barber can only cut, not dye. */
let hairMask: HTMLImageElement | null = null;
const customBodies = new Map<string, Promise<THREE.Object3D>>();

const baseUrl = (): string => (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

/** Loads a custom rigged Bip01 body GLB once, the game's own from under its base URL; every avatar clones it and shares geometry/textures. */
function loadCustomBody(url: string): Promise<THREE.Object3D> {
  let cached = customBodies.get(url);
  if (!cached) {
    cached = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const loader = new GLTFLoader();
      const { scene } = await loader.loadAsync(url.startsWith('models/explorer/') ? `${baseUrl()}${url}` : url);
      return scene;
    }).catch(error => {
      customBodies.delete(url);
      throw error;
    });
    customBodies.set(url, cached);
  }
  return cached;
}

/** Loads the character once; every avatar clones it and shares its geometry and textures. */
function loadExplorer(): Promise<Explorer> {
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const base = baseUrl();
    const loader = new GLTFLoader();
    const optionalClip = (file: string) =>
      loader.loadAsync(`${base}models/explorer/${file}`).catch(() => ({ animations: [] as THREE.AnimationClip[] }));
    const [{ scene, animations }, gesturesGltf, hurtGltf, mask] = await Promise.all([
      loader.loadAsync(`${base}models/explorer/explorer.glb`),
      optionalClip('gestures.glb'),
      optionalClip('hurt.glb'),
      new THREE.ImageLoader().loadAsync(`${base}models/explorer/outfits/hair.png`).catch(() => null),
    ]);
    hairMask = mask;
    const clips = [
      ...animations,
      ...gesturesGltf.animations,
      ...hurtGltf.animations,
    ];
    return { scene, clips, unit: EXPLORE_HUMAN_HEIGHT / (scene.userData.height as number) };
  }).catch(error => { pending = undefined; throw error; });
}

/** Fetches the character (and the cloning code) ahead of the first trip, so it is there when the trip starts. */
export function preloadExplorer(): Promise<unknown> {
  return Promise.all([
    loadExplorer(), import('three/addons/utils/SkeletonUtils.js'),
    loadCustomBody(activeWallet()?.getLook().modelUrl ?? DEFAULT_BODY).catch(() => undefined), // Without it the player walks in explorer.glb's own body.
  ]);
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
  private carHit?: THREE.AnimationAction;
  private death?: THREE.AnimationAction;
  private gestures: Partial<Record<GestureKind, THREE.AnimationAction>> = {};
  /** The gesture being made, and the seconds into it. */
  private gesturing: { kind: GestureKind; time: number } | null = null;
  /** Smooth blend (0 unarmed/melee → 1 stepping as with a gun up). */
  private gunLocomotion = 0;
  /** The gait is being played backwards under the gun. */
  private gunReversed = false;
  /** 1 as that changes, easing to 0. */
  private gunSettle = 0;
  /** Local velocity direction relative to facing yaw (+1 forward/-1 back, +1 right/-1 left). */
  private moveForward = 1;
  private moveRight = 0;
  /** Procedural crouch weight (0 standing → 1 crouched). */
  private crouch = 0;
  /** Current aim weight (0 relaxed carry → 1 raised on sights), used for 1H pistol stance blending. */
  private aimWeight = 0;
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
  private explorer?: Explorer;
  private cloneFn?: (source: THREE.Object3D) => THREE.Object3D;
  private activeModelUrl = '';
  private modelTicket = 0;
  private carRig?: CharacterCarPose;
  /** World units per metre of the character. */
  private unit = 1;
  /** What the player has bought to wear and carry; null for the character as it comes. */
  private look: PlayerLook | null = null;
  private lookKey = '';
  /** The character's own skins, and this avatar's repainted copies of them. */
  private skins: { mesh: THREE.Mesh; original: THREE.MeshStandardMaterial; own?: THREE.MeshStandardMaterial; /** `own` wears a picture that outlives it. */ shared?: boolean }[] = [];
  private gun?: THREE.Group;
  /** Where a gun sits in the right hand, worked out once in the standing pose. */
  private gunMount?: THREE.Matrix4;
  /** Mounted 3D scuba kit when wearing the scuba suit or swimming while owning it. */
  private scubaKit?: ScubaKit;
  /** Bone-local matrices for each scuba piece, captured once in the standing pose. */
  private scubaMounts?: Partial<Record<ScubaMountSlot, { bone: THREE.Object3D; matrix: THREE.Matrix4 }>>;
  /** Standing-pose bone frames for mounting era wearable accessories. */
  private wearableBones = new Map<string, { bone: THREE.Object3D; posInGroup: THREE.Vector3; boneToGroupInv: THREE.Matrix4 }>();
  /** Currently mounted 3D era wearable accessories. */
  private wearables: THREE.Group[] = [];
  /** Forced scuba visibility while swimming when the player owns the scuba dive suit. */
  private swimScuba = false;
  /** How the gun sits in the hand while it hangs at the side. */
  private gunRest = new THREE.Quaternion();
  private gunRestAt = new THREE.Vector3();
  /** Where the eye looks along the sights, in the avatar's frame (world units); null with no gun raised. */
  private sightAt: THREE.Vector3 | null = null;
  /** The view is from the eye, so the head is not drawn. */
  private headless = false;
  /** Where the middle of the shoulders is as the figure stands, in the avatar's frame (metres). */
  private shoulderMid = new THREE.Vector3();
  /** Standing-pose local rotations of the finger bones, so grips curl deterministically. */
  private fingerRest = new Map<string, THREE.Quaternion>();
  /** Damped recoil spring & post-shot action cycle (pump / bolt). */
  private recoil = new GunRecoilSpring();
  /** Active reload progress (0 = idle, 0..1 = reloading). */
  private reloadProgress = 0;
  /** Smooth draw/equip transition (0 = holstered/low, 1 = ready). */
  private equipBlend = 1;
  /** Active melee swing (bare-hands punch combo or baseball bat swing). */
  private melee: { kind: 'fists' | 'bat'; combo: number; elapsed: number; duration: number } | null = null;
  /** Combat guard weight (0 = relaxed, 1 = fists up / bat ready on shoulder). */
  private guard = 0;
  /** Things to fix to bones once the figure has loaded. */
  private pendingKit: { bone: string; object: THREE.Object3D; place: (bone: THREE.Vector3) => THREE.Vector3 }[] = [];
  /** In the water: the pose of the stroke. */
  private swimming: SwimPoseFrame | null = null;
  private skydiving: { mode: 'freefall' | 'canopy' | 'dive'; bank: number; track: number; time: number } | null = null;
  /** Meshes seen only with an outfit's hat on (`worn`), or only with it off. */
  private hats: { mesh: THREE.Mesh; worn: boolean }[] = [];
  /** Patches of skin to be tattooed; a `bare` one is under the hat's hood. */
  private inks: { mesh: THREE.Mesh; name: string; bare: boolean }[] = [];
  private seated: { amount: number; duck: number; steer: number; recline?: number; bike?: boolean; swing?: number; side?: number; entry?: CarLegPose; rig?: BikeRig; tricks?: BikeTrickPose; plant?: BikePlant } | null = null;
  /** The whole-body clip the last pose came from. */
  private lastClip: CarActionClip | null = null;
  private actionClip: { kind: CarActionClip; progress: number } | null = null;

  get hipHeight(): number | undefined { return this.carRig?.hipHeight; }

  get crouchAmount(): number { return this.crouch; }

  constructor(onReady: () => void) {
    this.group.name = 'explore-person';
    void Promise.all([loadExplorer(), import('three/addons/utils/SkeletonUtils.js')]).then(([explorer, { clone }]) => {
      if (this.disposed) return;
      this.explorer = explorer;
      this.cloneFn = clone;
      this.activeModelUrl = '';
      this.installFigure(explorer.scene);
      onReady();
    }).catch(error => console.warn('Explore figure unavailable; keeping the original Explore character.', error));
  }

  /** An outfit's hat comes off under a car's roof and in the water; the head under it has its hair pressed flat. */
  private showHat(): void {
    const off = !!this.look?.bareheaded || !!this.swimming || (!!this.seated && !this.seated.bike && this.seated.amount > 0.3);
    for (const { mesh, worn } of this.hats) mesh.visible = worn !== off;
    for (const { mesh, name, bare } of this.inks) mesh.visible = (off || !bare) && !!this.look?.tattoos.includes(name);
  }

  private installFigure(sourceScene: THREE.Object3D): void {
    const explorer = this.explorer, clone = this.cloneFn;
    if (!explorer || !clone) return;
    const seated = this.seated;
    this.clearLook();
    this.lookKey = '';
    if (this.mixer && this.figure) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.figure);
    }
    if (this.figure) {
      this.group.remove(this.figure);
    }
    this.skins = [];
    this.gestures = {};
    this.headless = false;
    this.wearableBones.clear();

    const figure = clone(sourceScene);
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
    const optionalAction = (name: string, clamp = false) => {
      const clip = THREE.AnimationClip.findByName(explorer.clips, name);
      if (!clip) return undefined;
      const action = mixer.clipAction(clip).play();
      if (clamp) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      action.setEffectiveWeight(0);
      return action;
    };
    this.carHit = optionalAction(CAR_HIT, true);
    this.death = optionalAction(DEATH, true);
    for (const kind of Object.keys(GESTURES) as GestureKind[]) this.gestures[kind] = optionalAction(kind);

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
      if (['body', 'head', 'opacity', 'garment_main', 'garment_trim', 'garment_accent', ...HIS_HEADS].includes(child.material.name)) {
        this.skins.push({ mesh: child, original: child.material });
      }
    });
    this.hats = [];
    this.inks = [];
    figure.traverse(child => {
      if (!(child instanceof THREE.Mesh) || Array.isArray(child.material)) return;
      const name = child.material.name;
      const patch = /^tattoo_([a-z]+)(_bare)?$/.exec(name);
      if (patch) {
        child.visible = false;
        const ink = tattooMaterial(patch[1]);
        if (!ink) return;
        child.material = ink;
        this.inks.push({ mesh: child, name: patch[1], bare: !!patch[2] });
      }
      if (name === 'outfit_hat' || name === 'player_head_hat') this.hats.push({ mesh: child, worn: true });
    });
    if (this.hats.length) figure.traverse(child => {
      if (child instanceof THREE.Mesh && !Array.isArray(child.material) && child.material.name === 'player_head') this.hats.push({ mesh: child, worn: false });
    });
    this.gunMount = this.mountGun(figure);
    this.scubaMounts = this.mountScuba(figure);
    this.captureWearableBones(figure);
    this.measureShoulders(figure);
    for (const kit of this.pendingKit.splice(0)) this.fix(kit.bone, kit.object, kit.place);
    this.applyLook();
    this.seated = seated;
    this.pose();
  }

  /**
   * `distance` is the ground covered; `rise` the upward speed in the air as a
   * share of a jump's at take-off, so 1 down to -1 over a jump, or null on the ground.
   * `moveDot` is cos(angle between facing and travel direction): +1 forward, -1 backpedal, 0 strafe.
   */
  update(dt: number, distance: number, rise: number | null, moveDot = 1, moveRight = 0, crouch = 0, aim = 0): void {
    if (this.seated || this.swimming) this.carRig?.reset();
    if (this.skydiving && this.figure) {
      this.figure.rotation.set(0, 0, 0);
      this.figure.position.set(0, 0, 0);
    }
    this.seated = this.swimming = this.skydiving = this.actionClip = null;
    if (!this.figure || dt <= 0) return;
    const { damp, clamp } = THREE.MathUtils;
    this.idleTime += dt;
    this.recoil.update(dt, this.look?.gun);
    if (this.equipBlend < 1) this.equipBlend = Math.min(1, this.equipBlend + dt * 3.4);
    if (this.melee) {
      this.melee.elapsed += dt;
      if (this.melee.elapsed >= this.melee.duration) this.melee = null;
    }
    if (this.gesturing) {
      this.gesturing.time += dt;
      const clip = this.gestures[this.gesturing.kind]?.getClip();
      if (!clip || this.gesturing.time >= clip.duration || (this.gesturing.kind !== 'hit' && (rise !== null || this.melee || this.guard > 0.01))) this.gesturing = null;
    }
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
    this.crouch = clamp(crouch, 0, 1);
    this.aimWeight = clamp(aim, 0, 1);
    this.moving = damp(this.moving, moving ? 1 : 0, 12, dt);
    if (moving) {
      this.gait = damp(this.gait, this.gaitFor(distance / dt), 8, dt);
      this.moveForward = damp(this.moveForward, clamp(moveDot, -1, 1), 7, dt);
      this.moveRight = damp(this.moveRight, clamp(moveRight, -1, 1), 7, dt);
    } else {
      this.moveForward = damp(this.moveForward, 1, 8, dt);
      this.moveRight = damp(this.moveRight, 0, 8, dt);
    }
    const pistolEngaged = this.hasFirearm() && (this.aimWeight > 0.01 || this.reloadProgress > 0 || this.recoil.active);
    const wantGunLocomotion = this.twoHandedCarry() || pistolEngaged ? 1 : 0;
    this.gunLocomotion = damp(this.gunLocomotion, wantGunLocomotion, 10, dt);
    const stepDir = moveDot < -0.35 ? -1 : Math.abs(moveDot) < 0.35 ? 0.75 : 1;
    this.gunSettle = Math.max(0, this.gunSettle - dt * 6);
    const reversed = runsReversed(this.moveForward, this.gunReversed);
    if (reversed !== this.gunReversed) {
      this.gunReversed = reversed;
      if (this.gunLocomotion > 0.01) {
        this.phase = mirroredPhase(this.phase);
        this.gunSettle = 1;
      }
    }
    const gunDir = (reversed ? -1 : 1) / stepLength(this.moveForward);
    this.phase += (distance / this.strideAt(this.gait)) * THREE.MathUtils.lerp(stepDir, gunDir, this.gunLocomotion);
    this.pose();
  }

  /** Kicks the weapon recoil spring (and pump/bolt cycle where applicable). */
  triggerRecoil(): void {
    const shape = this.look?.gun;
    if (shape) this.recoil.trigger(shape);
  }

  /** Updates the active reload choreography progress (0 when not reloading, 0..1 while reloading). */
  setReloadProgress(progress: number): void {
    this.reloadProgress = THREE.MathUtils.clamp(progress, 0, 1);
  }

  /** Starts a bare-hands punch (combo 0..2) or baseball bat swing (combo 0..1). */
  triggerMelee(kind: 'fists' | 'bat', combo: number): void {
    const duration = kind === 'bat' ? 0.48 : combo === 2 ? 0.42 : 0.32;
    this.melee = { kind, combo, elapsed: 0, duration };
  }

  /** Waves, threatens or flinches; ignored until the clips have loaded, and a wave or a threat with a gun in hand. */
  gesture(kind: GestureKind): void {
    if (!this.gestures[kind]) return;
    // A flinch breaks off a wave, and comes with a gun in hand too.
    if (kind !== 'hit' && (this.gesturing || this.look?.gun)) return;
    this.gesturing = { kind, time: 0 };
  }

  get gestureKind(): GestureKind | null { return this.gesturing?.kind ?? null; }

  /** Sets the melee guard/ready stance weight (0 = relaxed, 1 = fists raised / bat cocked). */
  setCombatGuard(weight: number): void {
    this.guard = THREE.MathUtils.clamp(weight, 0, 1);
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

  /** Shows or hides the 3D scuba kit while swimming (in addition to wearing the scuba outfit). */
  setSwimScuba(active: boolean): void {
    if (this.swimScuba === active) return;
    this.swimScuba = active;
    if (this.figure) this.syncScubaKit();
  }

  private applyLook(): void {
    const look = this.look;
    const wantModel = look?.modelUrl ?? '';
    if (wantModel !== this.activeModelUrl && this.explorer && this.cloneFn) {
      const ticket = ++this.modelTicket;
      if (!wantModel) {
        this.activeModelUrl = '';
        this.installFigure(this.explorer.scene);
        return;
      }
      void loadCustomBody(wantModel).then(scene => {
        if (this.disposed || ticket !== this.modelTicket) return;
        this.activeModelUrl = wantModel;
        this.installFigure(scene);
      }).catch(error => console.warn('Custom explorer model unavailable; keeping base explorer.', wantModel, error));
    }
    const key = look ? JSON.stringify(look) : '';
    if (key === this.lookKey) return;
    this.lookKey = key;
    this.clearLook();
    if (!look) return;
    const sheet = (name: string) => this.skins.find(skin => skin.original.name === name)?.original.map ?? null;
    // Patches take the ink where the body has them; otherwise it is painted on the sheet.
    const painted = this.inks.length ? { ...look, tattoos: [] } : look;
    const textures = lookTextures(sheet('body'), sheet('head'), sheet('opacity'), painted);
    for (const skin of this.skins) {
      const name = skin.original.name;
      // The tufts on top are the first thing a barber's clippers take off.
      if (name === 'opacity') skin.mesh.visible = !look.hair.crop;
      if (HIS_HEADS.includes(name)) {
        const press = skin.mesh.morphTargetDictionary?.crop;
        if (press !== undefined) skin.mesh.morphTargetInfluences![press] = Math.min(1, (look.hair.crop ?? 0) * 1.25);
        const cut = hairMask && skin.original.map && haircutTexture(skin.original.map, hairMask, look.hair);
        if (!cut) continue;
        skin.own = skin.original.clone();
        skin.own.map = cut;
        skin.shared = true;
        skin.mesh.material = skin.own;
        continue;
      }
      if (look.outfit && (name === 'garment_main' || name === 'garment_trim' || name === 'garment_accent')) {
        skin.own = skin.original.clone();
        const hex = name === 'garment_main'
          ? look.outfit.jacket
          : name === 'garment_trim'
            ? look.outfit.shirt
            : look.outfit.trousers;
        skin.own.color.setHex(hex);
        skin.mesh.material = skin.own;
        continue;
      }
      const map = name === 'body' ? textures.body : name === 'head' ? textures.head : textures.tufts;
      if (!map) continue;
      skin.own = skin.original.clone();
      skin.own.map = map;
      skin.mesh.material = skin.own;
    }
    const hand = this.figure!.getObjectByName('Bip01_R_Hand');
    const prevGun = this.gun?.name ?? '';
    if (look.gun && hand && this.gunMount) {
      this.gun = createGun(look.gun, look.gunModel);
      this.gunMount.decompose(this.gun.position, this.gun.quaternion, this.gun.scale);
      this.gunRest.copy(this.gun.quaternion);
      this.gunRestAt.copy(this.gun.position);
      this.gun.visible = !this.seated;
      hand.add(this.gun);
      if (prevGun !== this.gun.name) {
        this.recoil.reset();
        this.reloadProgress = 0;
        this.equipBlend = 0;
      }
    } else {
      this.recoil.reset();
      this.reloadProgress = 0;
      this.equipBlend = 1;
    }
    this.syncScubaKit();
    this.syncWearables(look);
    this.showHat();
  }

  private captureWearableBones(figure: THREE.Object3D): void {
    this.wearableBones.clear();
    this.group.updateWorldMatrix(true, true);
    const toGroup = this.group.matrixWorld.clone().invert();
    for (const name of ['Bip01_Head', 'Bip01_Spine2', 'Bip01_Pelvis', 'Bip01_L_Foot', 'Bip01_R_Foot']) {
      const bone = figure.getObjectByName(name);
      if (!bone) continue;
      const posInGroup = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toGroup);
      const boneToGroupInv = toGroup.clone().multiply(bone.matrixWorld).invert();
      this.wearableBones.set(name, { bone, posInGroup, boneToGroupInv });
    }
  }

  private syncWearables(look: PlayerLook): void {
    this.clearWearables();
    const list = look.accessories;
    if (!list?.length) return;
    const his = this.skins.filter(skin => HIS_HEADS.includes(skin.original.name));
    for (const id of list) {
      const mount = createAccessory(id, look.accessoryColor);
      const frame = this.wearableBones.get(mount.bone);
      if (!frame) {
        disposeWearable(mount.object);
        continue;
      }
      const at = frame.posInGroup.clone().add(mount.offset);
      const fit = new THREE.Vector3(1, 1, 1);
      if (his.length && mount.bone === 'Bip01_Head') {
        fit.setScalar(HIS_HAT.scale);
        at.x += HIS_HAT.ahead * EXPLORE_HUMAN_HEIGHT;
        if (id === 'medieval-hood') at.y += 0.016 * EXPLORE_HUMAN_HEIGHT; // Clear of his eyes.
        if (!OPEN_HEADWEAR.has(id)) for (const { mesh } of his) {
          const press = mesh.morphTargetDictionary?.crop;
          if (press !== undefined) mesh.morphTargetInfluences![press] = 1;
        }
      }
      const worn = new THREE.Matrix4().compose(at, new THREE.Quaternion(), fit);
      frame.boneToGroupInv.clone().multiply(worn).decompose(
        mount.object.position,
        mount.object.quaternion,
        mount.object.scale,
      );
      frame.bone.add(mount.object);
      this.wearables.push(mount.object);
    }
  }

  private clearWearables(): void {
    for (const obj of this.wearables) disposeWearable(obj);
    this.wearables = [];
  }

  private syncScubaKit(): void {
    const want = Boolean(this.look?.scuba || this.swimScuba);
    if (!want) {
      if (this.scubaKit) {
        disposeScubaKit(this.scubaKit);
        this.scubaKit = undefined;
      }
      return;
    }
    if (this.scubaKit || !this.scubaMounts) return;
    const kit = createScubaKit();
    for (const spec of SCUBA_MOUNT_SPECS) {
      const mount = this.scubaMounts[spec.slot];
      if (!mount) continue;
      const part = kit[spec.slot];
      mount.matrix.decompose(part.position, part.quaternion, part.scale);
      mount.bone.add(part);
    }
    this.scubaKit = kit;
  }

  private mountScuba(figure: THREE.Object3D): Partial<Record<ScubaMountSlot, { bone: THREE.Object3D; matrix: THREE.Matrix4 }>> {
    this.group.updateWorldMatrix(true, true);
    const toGroup = this.group.matrixWorld.clone().invert();
    const mounts: Partial<Record<ScubaMountSlot, { bone: THREE.Object3D; matrix: THREE.Matrix4 }>> = {};
    for (const spec of SCUBA_MOUNT_SPECS) {
      const bone = figure.getObjectByName(spec.bone);
      if (!bone) continue;
      const pos = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(toGroup).add(spec.offset);
      const worn = new THREE.Matrix4().compose(pos, new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      const matrix = toGroup.clone().multiply(bone.matrixWorld).invert().multiply(worn);
      mounts[spec.slot] = { bone, matrix };
    }
    return mounts;
  }

  private clearLook(): void {
    for (const skin of this.skins) {
      skin.mesh.visible = true;
      if (!skin.own) continue;
      skin.mesh.material = skin.original;
      if (!skin.shared) skin.own.map?.dispose();
      skin.shared = false;
      skin.own.dispose();
      skin.own = undefined;
    }
    if (this.gun) disposeGun(this.gun);
    this.gun = undefined;
    if (this.scubaKit && !this.swimScuba) {
      disposeScubaKit(this.scubaKit);
      this.scubaKit = undefined;
    }
    this.clearWearables();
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
   * Raises the carried gun along `direction`, a unit vector in the world.
   * Two-handed guns come up to the shoulder; pistols/revolvers come up into a
   * two-handed Weaver/isosceles grip. Call after the walking pose each frame.
   */
  aimGun(direction: THREE.Vector3, weight: number): void {
    const figure = this.figure, gun = this.gun;
    if (!figure || !gun || !this.carRig || this.seated) return;
    if (weight <= 0 && this.reloadProgress <= 0 && !this.recoil.active) return;
    if (this.twoHandedCarry()) {
      this.holdTwoHanded(direction, weight);
      return;
    }
    this.holdPistolAim(direction, weight);
  }

  /** Rotates `bone` around `axisInGroup` (in this.group's frame) by `angle` radians. */
  private rotateBoneInGroup(bone: THREE.Object3D | undefined, axisInGroup: THREE.Vector3, angle: number): void {
    if (!bone || !bone.parent || Math.abs(angle) < 1e-5) return;
    const groupQ = this.group.getWorldQuaternion(new THREE.Quaternion());
    const deltaWorld = groupQ.clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(axisInGroup, angle))
      .multiply(groupQ.clone().invert());
    const nextWorld = deltaWorld.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
    bone.quaternion.copy(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(nextWorld));
    bone.updateWorldMatrix(false, true);
  }

  /**
   * Upper-body posture while holding a long gun, aiming or recoiling: blades the torso (support
   * shoulder forward, so that arm reaches the forend), pitches spine and
   * head to follow aim elevation, lifts clavicles, and absorbs shoulder recoil punch.
   */
  private aimUpperBody(figure: THREE.Object3D, w: number, aimPitch: number, twoHanded: boolean): void {
    const punch = this.recoil.punch;
    if (w <= 0 && punch <= 0 && !twoHanded) return;
    const axisY = new THREE.Vector3(0, 1, 0);
    const axisZ = new THREE.Vector3(0, 0, 1);
    const axisX = new THREE.Vector3(1, 0, 0);
    const pitchClamped = THREE.MathUtils.clamp(aimPitch, -0.85, 0.85);
    const twist = twoHanded ? -0.26 - 0.26 * w : -0.12 * w;

    // Spine1: tactical blade twist + partial elevation pitch + recoil kick-back.
    const spine1 = figure.getObjectByName('Bip01_Spine1');
    this.rotateBoneInGroup(spine1, axisY, twist);
    this.rotateBoneInGroup(spine1, axisZ, pitchClamped * 0.25 * w + punch * 0.65);

    // Spine2 (chest): follows elevation pitch with slight forward combat lean + recoil.
    const spine2 = figure.getObjectByName('Bip01_Spine2');
    this.rotateBoneInGroup(spine2, axisZ, pitchClamped * 0.35 * w - 0.06 * w + punch * 0.45);

    // Clavicles: subtle brace/lift when shouldering or raising arms.
    if (w > 0) {
      this.rotateBoneInGroup(figure.getObjectByName('Bip01_R_Clavicle'), axisZ, 0.08 * w);
      this.rotateBoneInGroup(figure.getObjectByName('Bip01_L_Clavicle'), axisZ, 0.06 * w);
    }

    if (twoHanded) this.rotateBoneInGroup(figure.getObjectByName('Bip01_L_Clavicle'), axisY, -0.2 - 0.1 * w);

    // Neck & head: counter-yaw onto the sightline, pitch with aim, subtle cheek weld on rifles.
    const neck = figure.getObjectByName('Bip01_Neck');
    const head = figure.getObjectByName('Bip01_Head');
    this.rotateBoneInGroup(neck, axisY, -twist * 0.45);
    this.rotateBoneInGroup(neck, axisZ, pitchClamped * 0.18 * w - punch * 0.25);
    this.rotateBoneInGroup(head, axisY, -twist * 0.45);
    this.rotateBoneInGroup(head, axisZ, pitchClamped * 0.22 * w - punch * 0.2);
    if (twoHanded && w > 0) {
      // Cheek down onto the stock.
      this.rotateBoneInGroup(neck, axisZ, -0.2 * w);
      this.rotateBoneInGroup(neck, axisX, 0.12 * w);
      this.rotateBoneInGroup(head, axisX, 0.16 * w);
      this.rotateBoneInGroup(head, axisZ, 0.12 * w);
    }
  }

  /** Sets a hand bone's world orientation from desired gun-space finger (+X) and palm (+Y) directions. */
  private orientHand(hand: THREE.Object3D, gq: THREE.Quaternion, fingerGun: THREE.Vector3, palmGun: THREE.Vector3): void {
    const ax = fingerGun.clone().normalize().applyQuaternion(gq);
    const ayHint = palmGun.clone().normalize().applyQuaternion(gq);
    const az = new THREE.Vector3().crossVectors(ax, ayHint).normalize();
    const ay = new THREE.Vector3().crossVectors(az, ax).normalize();
    const wq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, ay, az));
    hand.quaternion.copy(hand.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq));
    hand.updateWorldMatrix(false, true);
  }

  /** Curls a hand's fingers deterministically from their standing rest pose (+Z curls inward toward +Y palm). */
  private curlFingers(figure: THREE.Object3D, side: 'L' | 'R', map: Record<string, number>): void {
    for (const [f, angle] of Object.entries(map)) {
      const name = `Bip01_${side}_${f}`;
      const b = figure.getObjectByName(name);
      const rest = this.fingerRest.get(name);
      if (!b || !rest) continue;
      b.quaternion.copy(rest);
      b.rotateZ(angle);
    }
  }

  /**
   * Computes reload choreography offsets for the gun (cant/lift) and support hand
   * (reach to mag well -> hip pouch -> insert -> rack charging handle/slide -> return).
   */
  private reloadChoreography(twoHanded: boolean): {
    gunShift: THREE.Vector3; gunPitch: number; gunRoll: number;
    leftHandLocal: THREE.Vector3 | null; leftBlend: number;
  } {
    const p = this.reloadProgress;
    if (p <= 0) {
      return { gunShift: new THREE.Vector3(), gunPitch: 0, gunRoll: 0, leftHandLocal: null, leftBlend: 0 };
    }
    const { smoothstep } = THREE.MathUtils;
    // Envelope: smoothly enter reload pose (0..0.15) and exit back to ready (0.85..1.0).
    const env = smoothstep(p, 0, 0.14) * (1 - smoothstep(p, 0.86, 1));
    const gunShift = new THREE.Vector3(-0.04 * env, -0.03 * env, -0.02 * env);
    // Small jolt when seating mag (~0.62) and racking slide/bolt (~0.80).
    const magTap = Math.exp(-Math.pow((p - 0.62) / 0.04, 2));
    const rackJolt = Math.exp(-Math.pow((p - 0.80) / 0.045, 2));
    gunShift.y += 0.014 * magTap;
    gunShift.x -= 0.022 * rackJolt;
    const gunPitch = (0.20 * env) + 0.05 * rackJolt;
    const gunRoll = (twoHanded ? 0.44 : -0.42) * env;

    // Support hand path in gun-local metres:
    // 0.08..0.28: move to mag well -> 0.28..0.46: drop to belt pouch -> 0.46..0.64: seat mag -> 0.64..0.84: rack slide/charging handle -> 0.84..1.0: return
    const magWell = twoHanded ? new THREE.Vector3(0.14, -0.09, 0) : new THREE.Vector3(0.0, -0.09, 0);
    const hipPouch = twoHanded ? new THREE.Vector3(-0.04, -0.34, -0.14) : new THREE.Vector3(-0.14, -0.34, -0.14);
    const rackStart = twoHanded ? new THREE.Vector3(0.12, 0.05, -0.04) : new THREE.Vector3(0.08, 0.06, 0);
    const rackEnd = twoHanded ? new THREE.Vector3(0.01, 0.05, -0.04) : new THREE.Vector3(-0.02, 0.06, 0);

    let leftHandLocal: THREE.Vector3;
    let leftBlend = 1;
    if (p < 0.22) {
      leftBlend = smoothstep(p, 0.06, 0.22);
      leftHandLocal = magWell.clone();
    } else if (p < 0.42) {
      leftHandLocal = magWell.clone().lerp(hipPouch, smoothstep(p, 0.22, 0.42));
    } else if (p < 0.64) {
      leftHandLocal = hipPouch.clone().lerp(magWell, smoothstep(p, 0.42, 0.60));
      // Crisp upward seating push at 0.60..0.64
      leftHandLocal.y += 0.03 * smoothstep(p, 0.58, 0.64);
    } else if (p < 0.76) {
      leftHandLocal = magWell.clone().lerp(rackStart, smoothstep(p, 0.64, 0.74));
    } else if (p < 0.86) {
      leftHandLocal = rackStart.clone().lerp(rackEnd, smoothstep(p, 0.76, 0.84));
    } else {
      leftHandLocal = rackEnd.clone();
      leftBlend = 1 - smoothstep(p, 0.86, 0.98);
    }
    return { gunShift, gunPitch, gunRoll, leftHandLocal, leftBlend };
  }

  /**
   * Two-handed Weaver/isosceles pistol aiming & reload stance.
   * Both hands lock onto the pistol grip with downward elbows, full upper-body
   * aim pitch tracking, and snappy recoil kickback + muzzle rise.
   */
  private holdPistolAim(direction: THREE.Vector3 | null, weight: number): void {
    const figure = this.figure!, gun = this.gun!, rig = this.carRig!;
    const handR = figure.getObjectByName('Bip01_R_Hand'), fingerR = figure.getObjectByName('Bip01_R_Finger1');
    const handL = figure.getObjectByName('Bip01_L_Hand'), fingerL = figure.getObjectByName('Bip01_L_Finger1');
    if (!handR || !fingerR || !handL || !fingerL) return;
    const reloading = this.reloadProgress > 0;
    const w = reloading ? Math.max(0.85, Math.min(1, weight)) : THREE.MathUtils.smoothstep(Math.min(1, weight), 0, 1);
    if (w <= 0) return;

    this.group.updateWorldMatrix(true, true);
    const groupQ0 = this.group.getWorldQuaternion(new THREE.Quaternion());
    const aimBody = direction ? direction.clone().applyQuaternion(groupQ0.clone().invert()).normalize() : new THREE.Vector3(1, 0, 0);
    const aimPitch = Math.asin(THREE.MathUtils.clamp(aimBody.y, -1, 1));
    this.aimUpperBody(figure, w, aimPitch, false);

    this.group.updateWorldMatrix(true, true);
    const groupQ = this.group.getWorldQuaternion(new THREE.Quaternion());
    const rel = this.reloadChoreography(false);

    // Grip in body frame (metres from shoulder midpoint), with subtle breathing + recoil kickback.
    // The gun comes up to the eye: its sight line runs through it, along the aim.
    const hold = holdOf(gun, this.look!.gun!);
    const eyeBody = new THREE.Vector3(...PISTOL_EYE);
    const gripBody = this.fromEye(hold, aimBody, eyeBody);
    const breathe = Math.sin(this.idleTime * 2.1) * (1 - 0.55 * w);
    const sway = Math.sin(this.phase * Math.PI * 4) * this.moving * 0.5;
    gripBody.y += 0.004 * breathe + 0.005 * sway;
    gripBody.add(rel.gunShift);
    // Raise slightly from holstered/low during draw blend.
    const drawDrop = (1 - THREE.MathUtils.smoothstep(this.equipBlend, 0, 1));
    gripBody.y -= 0.18 * drawDrop;
    gripBody.x -= 0.12 * drawDrop;

    // Barrel direction along aim + recoil muzzle rise + reload cant.
    const barrelBody = this.sightedBarrel(hold, aimBody);
    const pitchTotal = this.recoil.rise + rel.gunPitch - 0.45 * drawDrop;
    if (Math.abs(pitchTotal) > 1e-5) {
      const rightAxis = new THREE.Vector3().crossVectors(barrelBody, THREE.Object3D.DEFAULT_UP);
      if (rightAxis.lengthSq() < 1e-6) rightAxis.set(0, 0, 1);
      rightAxis.normalize();
      barrelBody.applyAxisAngle(rightAxis, pitchTotal).normalize();
    }
    // Kickback drives the grip straight back along the barrel.
    gripBody.addScaledVector(barrelBody, -this.recoil.kick);
    const orientBody = gunOrientation(barrelBody, this.recoil.roll + rel.gunRoll);

    const mid = new THREE.Vector3();
    const sl = figure.getObjectByName('Bip01_L_UpperArm'), sr = figure.getObjectByName('Bip01_R_UpperArm');
    if (sl && sr) {
      const toGroup = this.group.matrixWorld.clone().invert();
      mid.copy(sl.getWorldPosition(new THREE.Vector3()).add(sr.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5).applyMatrix4(toGroup)).divideScalar(this.unit);
    } else mid.copy(this.shoulderMid);

    this.sightAt = mid.clone().add(eyeBody).multiplyScalar(this.unit);
    const gripWorld = mid.clone().add(gripBody).multiplyScalar(this.unit).applyMatrix4(this.group.matrixWorld);
    const gunWorldQ = groupQ.clone().multiply(orientBody);
    const palm = (hand: THREE.Object3D, finger: THREE.Object3D) =>
      hand.getWorldPosition(new THREE.Vector3()).lerp(finger.getWorldPosition(new THREE.Vector3()), 0.75);

    // Right hand grips the pistol frame.
    // The wrist comes in behind the grip, not over it, or it would hide the sights.
    const rightFingerDir = new THREE.Vector3(0.95, 0.16, -0.24);
    const rightPalmDir = new THREE.Vector3(0.0, 0.14, -1.0);
    const rightPole = new THREE.Vector3(-0.25, -1.0, 0.40);
    for (let i = 0; i < 4; i++) {
      this.group.updateWorldMatrix(true, true);
      this.orientHand(handR, gunWorldQ, rightFingerDir, rightPalmDir);
      const delta = gripWorld.clone().sub(palm(handR, fingerR));
      rig.reachForDoor(handR.getWorldPosition(new THREE.Vector3()).add(delta), w, 'R', true, rightPole);
    }
    this.group.updateWorldMatrix(true, true);
    this.orientHand(handR, gunWorldQ, rightFingerDir, rightPalmDir);

    // Blend gun orientation from rest (hanging) to aimed.
    const aimedLocalQ = handR.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(gunWorldQ);
    this.seatGun(gun, handR, hold, gripWorld, gunWorldQ);
    gun.position.lerp(this.gunRestAt, 1 - w);
    gun.quaternion.copy(this.gunRest).slerp(aimedLocalQ, w);
    gun.updateWorldMatrix(false, true);

    // Left support hand cups the front/left of the right grip (or executes reload choreography).
    const gq = gun.getWorldQuaternion(new THREE.Quaternion());
    const supportLocal = new THREE.Vector3(0.02, -0.012, -0.028).add(new THREE.Vector3(...hold.grip));
    const leftTargetLocal = rel.leftHandLocal
      ? supportLocal.clone().lerp(rel.leftHandLocal, rel.leftBlend)
      : supportLocal;
    const leftWorld = leftTargetLocal.applyMatrix4(gun.matrixWorld);
    const leftFingerDir = new THREE.Vector3(0.6, 0.1, 0.8);
    const leftPalmDir = new THREE.Vector3(-0.35, 0.25, 0.90);
    const leftPole = new THREE.Vector3(-0.20, -1.0, -0.45);
    const leftWeight = reloading ? Math.max(w, 0.9) : w;
    for (let i = 0; i < 4; i++) {
      this.group.updateWorldMatrix(true, true);
      this.orientHand(handL, gq, leftFingerDir, leftPalmDir);
      const delta = leftWorld.clone().sub(palm(handL, fingerL));
      rig.reachForDoor(handL.getWorldPosition(new THREE.Vector3()).add(delta), leftWeight, 'L', true, leftPole);
    }
    this.group.updateWorldMatrix(true, true);
    this.orientHand(handL, gq, leftFingerDir, leftPalmDir);

    this.curlFingers(figure, 'R', {
      Finger01: 0.35, Finger02: 0.35,
      Finger1: 0.25, Finger11: 0.38, Finger12: 0.28,
      Finger2: 0.74, Finger21: 0.86, Finger22: 0.66,
      Finger3: 0.76, Finger31: 0.86, Finger32: 0.66,
      Finger4: 0.74, Finger41: 0.84, Finger42: 0.62,
    });
    this.curlFingers(figure, 'L', {
      Finger01: 0.25, Finger02: 0.30,
      Finger1: 0.60, Finger11: 0.74, Finger12: 0.55,
      Finger2: 0.62, Finger21: 0.76, Finger22: 0.56,
      Finger3: 0.62, Finger31: 0.76, Finger32: 0.56,
      Finger4: 0.58, Finger41: 0.72, Finger42: 0.52,
    });
    this.group.updateWorldMatrix(true, true);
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
    const shape = this.look?.gun;
    const hold = shape && holdOf(gun, shape);
    const handR = figure.getObjectByName('Bip01_R_Hand'), fingerR = figure.getObjectByName('Bip01_R_Finger1');
    const handL = figure.getObjectByName('Bip01_L_Hand'), fingerL = figure.getObjectByName('Bip01_L_Finger1');
    if (!hold || !handR || !fingerR || !handL || !fingerL) return;
    const w = direction ? THREE.MathUtils.smoothstep(Math.min(1, weight), 0, 1) : 0;
    this.group.updateWorldMatrix(true, true);
    const groupQ0 = this.group.getWorldQuaternion(new THREE.Quaternion());
    const aimBody = direction ? direction.clone().applyQuaternion(groupQ0.clone().invert()).normalize() : new THREE.Vector3(1, 0, 0);
    const aimPitch = Math.asin(THREE.MathUtils.clamp(aimBody.y, -1, 1));
    this.aimUpperBody(figure, w, aimPitch, true);

    this.group.updateWorldMatrix(true, true);
    const groupQ = this.group.getWorldQuaternion(new THREE.Quaternion());
    const rel = this.reloadChoreography(true);

    // Blend the stance from carry to aim, in the body's frame.
    const mix = (a: readonly [number, number, number], b: readonly [number, number, number]) =>
      new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), w);
    const buttBody = mix(TWO_HANDED_CARRY.butt, TWO_HANDED_AIM.butt);
    // Aiming turns the gun until its sight line is on the line of fire, pitched up or down with it.
    const barrelBody = new THREE.Vector3(...TWO_HANDED_CARRY.barrel).normalize().lerp(this.sightedBarrel(hold, aimBody), w).normalize();
    let roll = TWO_HANDED_CARRY.roll + (TWO_HANDED_AIM.roll - TWO_HANDED_CARRY.roll) * w;
    // Anchored to the right shoulder as it is now, so the gun rides with the torso's walk bob and the arms keep their reach.
    const shoulderR = figure.getObjectByName('Bip01_R_UpperArm');
    if (shoulderR) buttBody.add(this.group.worldToLocal(shoulderR.getWorldPosition(new THREE.Vector3())).divideScalar(this.unit));
    else buttBody.add(this.shoulderMid);
    // The grip lies where the butt in the shoulder puts it, before sway and recoil move the gun.
    const steady = gunOrientation(barrelBody, roll);
    const gripBody = new THREE.Vector3(...hold.grip).sub(new THREE.Vector3(...hold.butt ?? [-0.25, 0, 0])).applyQuaternion(steady).add(buttBody);
    this.sightAt = w > 0
      ? new THREE.Vector3(eyeAlong(hold), sightHeight(hold, eyeAlong(hold)), 0).sub(new THREE.Vector3(...hold.grip)).applyQuaternion(steady).add(gripBody).multiplyScalar(this.unit)
      : null;

    // Sprint-carry tuck: when running fast unaimed, pull the rifle slightly tighter across the chest.
    const sprintTuck = THREE.MathUtils.clamp((this.gait - 1.1) / 0.9, 0, 1) * this.moving * (1 - w) * (this.reloadProgress > 0 ? 0 : 1);
    if (sprintTuck > 0) {
      gripBody.y += 0.03 * sprintTuck;
      gripBody.z -= 0.02 * sprintTuck;
      barrelBody.y += 0.10 * sprintTuck;
      barrelBody.z -= 0.14 * sprintTuck;
      barrelBody.normalize();
      roll += 0.14 * sprintTuck;
    }

    // Idle breathing & walking sway (steadied while aiming down sights).
    const breathe = Math.sin(this.idleTime * 2.1) * (1 - this.moving) * (1 - 0.65 * w);
    const sway = Math.sin(this.phase * Math.PI * 4) * this.moving * (1 - 0.65 * w);
    gripBody.y += 0.005 * breathe + 0.008 * sway;
    gripBody.x += 0.004 * Math.cos(this.phase * Math.PI * 4) * this.moving * (1 - w);
    barrelBody.y += 0.012 * breathe + 0.03 * sway;
    barrelBody.normalize();

    // Smooth weapon draw/equip raise from low-ready.
    const drawDrop = 1 - THREE.MathUtils.smoothstep(this.equipBlend, 0, 1);
    if (drawDrop > 0) {
      gripBody.y -= 0.14 * drawDrop;
      gripBody.x -= 0.05 * drawDrop;
      barrelBody.y -= 0.35 * drawDrop;
      barrelBody.normalize();
    }

    // Apply reload cant/shift and recoil muzzle rise + roll chatter.
    gripBody.add(rel.gunShift);
    const pitchKick = this.recoil.rise + rel.gunPitch;
    if (Math.abs(pitchKick) > 1e-5) {
      const rightAxis = new THREE.Vector3().crossVectors(barrelBody, THREE.Object3D.DEFAULT_UP);
      if (rightAxis.lengthSq() < 1e-6) rightAxis.set(0, 0, 1);
      rightAxis.normalize();
      barrelBody.applyAxisAngle(rightAxis, pitchKick).normalize();
    }
    // Kickback drives the stock straight back into the shoulder along the barrel axis.
    gripBody.addScaledVector(barrelBody, -this.recoil.kick);
    roll += this.recoil.roll + rel.gunRoll;

    // Sniper bolt-action cycle cants the rifle slightly left while the right hand works the bolt.
    const boltCycle = shape === 'sniper' && this.recoil.cycle > 0.15
      ? Math.sin(THREE.MathUtils.clamp((this.recoil.cycle - 0.15) / 0.85, 0, 1) * Math.PI)
      : 0;
    if (boltCycle > 0) roll -= 0.16 * boltCycle;

    const orientBody = gunOrientation(barrelBody, roll);
    const gripGroup = gripBody.clone().multiplyScalar(this.unit);
    const gunWorldQ = groupQ.clone().multiply(orientBody);
    const gripWorld = gripGroup.clone().applyMatrix4(this.group.matrixWorld);

    const palm = (hand: THREE.Object3D, finger: THREE.Object3D) =>
      hand.getWorldPosition(new THREE.Vector3()).lerp(finger.getWorldPosition(new THREE.Vector3()), 0.75);

    // Right (trigger) hand round the pistol grip, or over the wrist of a straight stock (or lifting to cycle the sniper bolt).
    const rightFingerDir = hold.wrist ? new THREE.Vector3(0.95, -0.16, -0.24) : new THREE.Vector3(0.95, -0.06, -0.24);
    const rightPalmDir = new THREE.Vector3(0.0, 0.14, -1.0);
    const rightPole = new THREE.Vector3(-0.35 + 0.10 * w, -1.0, 0.45 - 0.05 * w);
    const rightTarget = gripWorld.clone();
    if (boltCycle > 0) {
      // Pull right hand up and back along the bolt handle, then forward again.
      const boltOffset = new THREE.Vector3(-0.07 * boltCycle, 0.08 * boltCycle, 0.04 * boltCycle)
        .applyQuaternion(gunWorldQ).multiplyScalar(this.unit);
      rightTarget.add(boltOffset);
    }
    for (let i = 0; i < 4; i++) {
      this.group.updateWorldMatrix(true, true);
      this.orientHand(handR, gunWorldQ, rightFingerDir, rightPalmDir);
      const delta = rightTarget.clone().sub(palm(handR, fingerR));
      rig.reachForDoor(handR.getWorldPosition(new THREE.Vector3()).add(delta), 1, 'R', true, rightPole);
    }
    this.group.updateWorldMatrix(true, true);
    this.orientHand(handR, gunWorldQ, rightFingerDir, rightPalmDir);

    // The gun rides in the right fist, turned to the stance rather than hanging with the wrist.
    gun.quaternion.copy(handR.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(gunWorldQ));
    this.seatGun(gun, handR, hold, gripWorld, gunWorldQ);

    // Left (support) hand under the forend — slides back/forward on shotgun pump, or runs reload choreography.
    const forendSpec: [number, number, number] = [...hold.forend];
    if (shape === 'shotgun' && this.recoil.cycle > 0.12) {
      const pump = Math.sin(THREE.MathUtils.clamp((this.recoil.cycle - 0.12) / 0.88, 0, 1) * Math.PI);
      forendSpec[0] -= 0.095 * pump;
    }
    const forendTarget = this.reachableForend(figure, gun, forendSpec);
    // Offset the bone centerline slightly below the forend bottom so the palm surface sits cleanly against it without clipping through the barrel.
    const gunUp = new THREE.Vector3(0, 1, 0).applyQuaternion(gunWorldQ);
    let forendWorld = forendTarget.clone().addScaledVector(gunUp, hold.foregrip ? 0 : -0.012 * this.unit);
    if (rel.leftHandLocal && rel.leftBlend > 0) {
      const reloadWorld = rel.leftHandLocal.clone().applyMatrix4(gun.matrixWorld);
      forendWorld = forendWorld.lerp(reloadWorld, rel.leftBlend);
    }
    // Under a forend the palm faces up; round an upright foregrip it is a fist, as on the pistol grip.
    const leftFingerDir = hold.foregrip ? new THREE.Vector3(0.90, 0.10, 0.42) : new THREE.Vector3(0.28, 0.25, 0.93);
    const leftPalmDir = hold.foregrip ? new THREE.Vector3(-0.25, 0.10, 1.0) : new THREE.Vector3(-0.10, 0.96, -0.26);
    const leftPole = new THREE.Vector3(-0.10, -1.0, -0.35);
    const gq = gun.getWorldQuaternion(new THREE.Quaternion());
    for (let i = 0; i < 4; i++) {
      this.group.updateWorldMatrix(true, true);
      this.orientHand(handL, gq, leftFingerDir, leftPalmDir);
      const delta = forendWorld.clone().sub(palm(handL, fingerL));
      rig.reachForDoor(handL.getWorldPosition(new THREE.Vector3()).add(delta), 1, 'L', true, leftPole);
    }
    this.group.updateWorldMatrix(true, true);
    this.orientHand(handL, gq, leftFingerDir, leftPalmDir);

    this.curlFingers(figure, 'R', {
      Finger01: 0.35, Finger02: 0.35,
      Finger1: 0.28, Finger11: 0.40, Finger12: 0.30,
      Finger2: 0.72, Finger21: 0.85, Finger22: 0.65,
      Finger3: 0.75, Finger31: 0.85, Finger32: 0.65,
      Finger4: 0.72, Finger41: 0.82, Finger42: 0.60,
    });
    this.curlFingers(figure, 'L', {
      Finger01: 0.22, Finger02: 0.28,
      Finger1: 0.55, Finger11: 0.70, Finger12: 0.50,
      Finger2: 0.58, Finger21: 0.72, Finger22: 0.52,
      Finger3: 0.58, Finger31: 0.72, Finger32: 0.52,
      Finger4: 0.55, Finger41: 0.68, Finger42: 0.48,
    });
    this.group.updateWorldMatrix(true, true);
  }

  /** The way the barrel points for the sight line, not the bore, to lie along `aim`. */
  private sightedBarrel({ sight: { rear, front } }: GunHold, aim: THREE.Vector3): THREE.Vector3 {
    const side = new THREE.Vector3().crossVectors(aim, THREE.Object3D.DEFAULT_UP);
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
    return aim.clone().applyAxisAngle(side.normalize(), -Math.atan2(front[1] - rear[1], front[0] - rear[0]));
  }

  /** Where the grip is for a handgun whose sight line runs from `eye` along `aim`. */
  private fromEye(hold: GunHold, aim: THREE.Vector3, eye: THREE.Vector3): THREE.Vector3 {
    const along = eyeAlong(hold);
    return new THREE.Vector3(...hold.grip).sub(new THREE.Vector3(along, sightHeight(hold, along), 0))
      .applyQuaternion(gunOrientation(this.sightedBarrel(hold, aim), 0)).add(eye);
  }

  /** Puts the gun's grip at `at` in the world: guns are modelled about a point that need not be the grip. */
  private seatGun(gun: THREE.Object3D, hand: THREE.Object3D, hold: GunHold, at: THREE.Vector3, q: THREE.Quaternion): void {
    const origin = new THREE.Vector3(...hold.grip).multiplyScalar(-this.unit).applyQuaternion(q).add(at);
    gun.position.copy(hand.worldToLocal(origin));
    gun.updateWorldMatrix(false, true);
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

  /** Where the eye is to look along the raised gun's sights, in the world, clear of recoil and sway; false with none raised. */
  sightEye(out: THREE.Vector3): boolean {
    if (!this.sightAt || !this.gun?.visible) return false;
    this.group.updateWorldMatrix(true, false);
    out.copy(this.sightAt).applyMatrix4(this.group.matrixWorld);
    return true;
  }

  /** What the raised gun is sighted with. */
  get optic(): 'iron' | 'scope' | 'dot' {
    const shape = this.look?.gun;
    return (this.gun && shape && holdOf(this.gun, shape).optic) || 'iron';
  }

  /** Looking along the sights, the head would fill the view: it goes, and whatever is worn on it. */
  setSighted(on: boolean): void {
    if (on === this.headless) return;
    this.headless = on;
    this.figure?.getObjectByName('Bip01_Head')?.scale.setScalar(on ? 1e-4 : 1);
  }

  /** Swimming or treading water; call each frame it lasts, in place of `update`. */
  swimPose(pose: SwimPoseFrame): void {
    this.seated = this.actionClip = null;
    this.swimming = pose;
    if (this.figure) this.pose();
  }

  private actionFor(kind: CarActionClip): THREE.AnimationAction | undefined {
    return kind === 'death' ? this.death : this.carHit;
  }

  /**
   * Plays a whole-body clip (`car-hit` or `death`)
   * at normalized progress `0..1`. Returns `true` when the clip is loaded and active,
   * or `false` so callers can fall back to procedural posing.
   */
  carActionPose(kind: CarActionClip | null, progress = 0): boolean {
    if (!kind) {
      this.actionClip = null;
      return false;
    }
    const action = this.actionFor(kind);
    if (!action) {
      this.actionClip = null;
      return false;
    }
    this.seated = this.swimming = this.skydiving = null;
    this.actionClip = { kind, progress: THREE.MathUtils.clamp(progress, 0, 1) };
    if (this.figure) this.pose();
    return true;
  }

  /** Horizontal spread-eagle belly-to-earth freefall arch, or upright harness hang gripping canopy toggles. */
  skydivingPose(mode: 'freefall' | 'canopy' | 'dive' | null, bank = 0, track = 0, time = 0): void {
    if (!mode) {
      if (this.skydiving && this.figure) {
        this.figure.rotation.set(0, 0, 0);
        this.figure.position.set(0, 0, 0);
      }
      this.skydiving = null;
      return;
    }
    if (this.seated || this.swimming) {
      this.carRig?.reset();
      this.seated = this.swimming = null;
    }
    this.skydiving = { mode, bank, track, time };
    if (this.figure) this.pose();
  }

  /** Blend the same skinned character into the seat without swapping models or clips. */
  carPose(amount: number, duck: number, steer = 0, recline = 0, entry?: CarLegPose): void {
    this.actionClip = null;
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

  bikePose(amount: number, swing = 0, side = 1, steer = 0, rig?: BikeRig, tricks?: BikeTrickPose, plant?: BikePlant): void {
    this.actionClip = null;
    this.seated = { amount, duck: 0, steer, bike: true, swing, side, rig, tricks, plant };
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

  private hasFirearm(): boolean {
    return !!this.look?.gun && this.look.gun !== 'bat';
  }

  private pose(): void {
    this.showHat();
    const lastClip = this.lastClip;
    this.lastClip = null;
    this.carRig?.clearGunStep();
    this.carHit?.setEffectiveWeight(0);
    this.death?.setEffectiveWeight(0);
    for (const action of Object.values(this.gestures)) action?.setEffectiveWeight(0);
    if (this.gun) {
      this.gun.visible = !this.seated && !this.actionClip;
      this.gun.quaternion.copy(this.gunRest);
      this.gun.position.copy(this.gunRestAt);
      this.sightAt = null;
    }
    if (this.actionClip) {
      const action = this.actionFor(this.actionClip.kind);
      if (action) {
        this.figure!.position.set(0, 0, 0);
        this.figure!.rotation.set(0, Math.PI / 2, 0);
        // The mixer writes only what has changed since its last update: reset under someone lying
        // still, their bones would be left standing.
        const { kind } = this.actionClip;
        if (kind !== lastClip) this.carRig?.reset();
        this.lastClip = kind;
        for (const { action: g } of this.gaits) g.setEffectiveWeight(0);
        this.idle!.setEffectiveWeight(0);
        this.jump!.setEffectiveWeight(0);
        this.land!.setEffectiveWeight(0);
        action.time = this.actionClip.progress * action.getClip().duration;
        action.setEffectiveWeight(1);
        this.mixer!.update(0);
        return;
      }
    }
    if (this.skydiving) {
      if (this.gun) this.gun.visible = false;
      const fig = this.figure!;
      this.carRig?.reset();
      for (const { action } of this.gaits) action.setEffectiveWeight(0);
      this.idle!.time = 0;
      this.idle!.setEffectiveWeight(1);
      this.jump!.setEffectiveWeight(0); this.land!.setEffectiveWeight(0);
      this.mixer!.update(0);
      fig.rotation.set(0, 0, 0);
      fig.position.set(0, 0, 0);
      this.group.updateMatrixWorld(true);
      this.applySkydivingPose(fig, this.skydiving);
      return;
    }
    if (this.figure && (this.figure.rotation.z !== 0 || this.figure.rotation.x !== 0 || this.figure.position.x !== 0)) {
      this.figure.rotation.set(0, 0, 0);
      this.figure.position.set(0, 0, 0);
    }
    if (this.swimming) {
      if (this.gun) this.gun.visible = false;
      this.figure!.position.y = 0;
      this.carRig?.reset();
      for (const { action } of this.gaits) action.setEffectiveWeight(0);
      this.jump!.setEffectiveWeight(0); this.land!.setEffectiveWeight(0);
      this.idle!.time = 0;
      this.idle!.setEffectiveWeight(1);
      this.mixer!.update(0);
      this.carRig?.swimPose(this.swimming);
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
      if (this.seated.bike) this.carRig?.bikePose(this.seated.amount, this.seated.swing ?? 0, this.seated.side ?? 1, this.seated.steer, this.seated.rig, this.seated.tricks, this.seated.plant);
      else this.carRig?.apply(this.seated.amount, this.seated.duck, this.seated.steer, this.seated.recline, this.seated.entry);
      return;
    }
    const loop = ((this.phase % 1) + 1) % 1;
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
    const gesture = this.gesturing && this.gestures[this.gesturing.kind];
    if (this.gesturing && gesture) {
      const { time } = this.gesturing, { duration } = gesture.getClip();
      const [fadeIn, fadeOut] = GESTURES[this.gesturing.kind];
      const fade = Math.min(1, time / fadeIn, Math.max(0, duration - time) / fadeOut);
      const share = GESTURE_SHARE * fade * fade * (3 - 2 * fade);
      gesture.time = Math.min(time, duration);
      // The other clips' weights add up to 1, and the mixer blends by share of the total.
      gesture.setEffectiveWeight(share / (1 - share));
    }
    this.mixer!.update(0);
    // Last frame's crouch lowered the whole figure; the feet are measured from the ground.
    this.figure!.position.y = 0;
    const gunLegs = this.gunLocomotion * upright;
    this.carRig?.gunStep({ forward: this.moveForward, right: this.moveRight, reversed: this.gunReversed, moving: this.moving, aim: this.aimWeight, crouch: this.crouch, settle: this.gunSettle },
      gunLegs, this.unit);
    if (this.crouch > 0.001 && !this.flying) this.applyCrouch(1 - gunLegs);
    this.plant();
    if (this.twoHandedCarry()) this.holdTwoHanded(null, 0);
    else if (this.look?.gun === 'bat' && this.gun && this.carRig && !this.seated && !this.swimming) this.holdBat();
    else if (!this.look?.gun && this.carRig && !this.seated && !this.swimming && (this.guard > 0.01 || this.melee?.kind === 'fists')) this.holdFists();
    else if (this.gun && this.carRig && !this.seated && !this.swimming && this.reloadProgress > 0) this.holdPistolAim(null, 0);
  }

  /**
   * Bare-hands fighting: boxer's guard (both fists up protecting chin/cheek) and
   * a 3-hit combo (0: left jab, 1: right cross, 2: left power hook).
   */
  private applySkydivingPose(figure: THREE.Object3D, state: { mode: 'freefall' | 'canopy' | 'dive'; bank: number; track: number; time: number }): void {
    const axisX = new THREE.Vector3(1, 0, 0);
    const axisY = new THREE.Vector3(0, 1, 0);
    const axisZ = new THREE.Vector3(0, 0, 1);

    if (state.mode === 'freefall') {
      const flutter = Math.sin(state.time * 14) * 0.05;
      const flutterAlt = Math.cos(state.time * 12.5) * 0.05;
      this.rotateBoneInGroup(figure.getObjectByName('Bip01_Spine1'), axisZ, 0.16);
      this.rotateBoneInGroup(figure.getObjectByName('Bip01_Spine2'), axisZ, 0.22);
      this.rotateBoneInGroup(figure.getObjectByName('Bip01_Neck'), axisZ, 0.28);
      this.rotateBoneInGroup(figure.getObjectByName('Bip01_Head'), axisZ, 0.34);

      const lArm = figure.getObjectByName('Bip01_L_UpperArm');
      const rArm = figure.getObjectByName('Bip01_R_UpperArm');
      const lFore = figure.getObjectByName('Bip01_L_Forearm');
      const rFore = figure.getObjectByName('Bip01_R_Forearm');
      this.rotateBoneInGroup(lArm, axisX, 1.35 + flutter);
      this.rotateBoneInGroup(rArm, axisX, -1.35 - flutterAlt);
      this.rotateBoneInGroup(lArm, axisZ, -0.30 - state.track * 0.15);
      this.rotateBoneInGroup(rArm, axisZ, -0.30 - state.track * 0.15);
      this.rotateBoneInGroup(lFore, axisY, -0.80);
      this.rotateBoneInGroup(rFore, axisY, 0.80);

      const lThigh = figure.getObjectByName('Bip01_L_Thigh');
      const rThigh = figure.getObjectByName('Bip01_R_Thigh');
      const lCalf = figure.getObjectByName('Bip01_L_Calf');
      const rCalf = figure.getObjectByName('Bip01_R_Calf');
      this.rotateBoneInGroup(lThigh, axisX, 0.48 + flutterAlt * 0.4);
      this.rotateBoneInGroup(rThigh, axisX, -0.48 - flutter * 0.4);
      this.rotateBoneInGroup(lThigh, axisZ, -0.18);
      this.rotateBoneInGroup(rThigh, axisZ, -0.18);
      this.rotateBoneInGroup(lCalf, axisZ, -0.42 + flutter * 0.5);
      this.rotateBoneInGroup(rCalf, axisZ, -0.42 - flutterAlt * 0.5);

      figure.rotation.set(state.bank * 0.35, 0, -Math.PI * 0.47 - state.track * 0.14);
      figure.position.set(EXPLORE_HUMAN_HEIGHT * 0.42, EXPLORE_HUMAN_HEIGHT * 0.50, 0);
      return;
    }

    if (state.mode === 'dive') {
      // `track` carries the reach: arms swing forward and up past the ears, head tucked between them.
      const reach = state.track;
      for (const side of ['L', 'R']) {
        this.rotateBoneInGroup(figure.getObjectByName(`Bip01_${side}_UpperArm`), axisZ, Math.PI * 0.94 * reach);
      }
      this.rotateBoneInGroup(figure.getObjectByName('Bip01_Neck'), axisZ, -0.2 * reach);
      figure.rotation.set(0, 0, 0);
      figure.position.set(0, 0, 0);
      return;
    }

    const lArm = figure.getObjectByName('Bip01_L_UpperArm');
    const rArm = figure.getObjectByName('Bip01_R_UpperArm');
    const lFore = figure.getObjectByName('Bip01_L_Forearm');
    const rFore = figure.getObjectByName('Bip01_R_Forearm');
    this.rotateBoneInGroup(lArm, axisX, 2.35);
    this.rotateBoneInGroup(rArm, axisX, -2.35);
    this.rotateBoneInGroup(lArm, axisZ, 0.36);
    this.rotateBoneInGroup(rArm, axisZ, 0.36);
    this.rotateBoneInGroup(lFore, axisX, -0.55);
    this.rotateBoneInGroup(rFore, axisX, 0.55);

    const lThigh = figure.getObjectByName('Bip01_L_Thigh');
    const rThigh = figure.getObjectByName('Bip01_R_Thigh');
    const lCalf = figure.getObjectByName('Bip01_L_Calf');
    const rCalf = figure.getObjectByName('Bip01_R_Calf');
    this.rotateBoneInGroup(lThigh, axisZ, 0.24);
    this.rotateBoneInGroup(rThigh, axisZ, 0.16);
    this.rotateBoneInGroup(lCalf, axisZ, -0.36);
    this.rotateBoneInGroup(rCalf, axisZ, -0.28);

    figure.rotation.set(state.bank * 0.14, 0, -0.06);
    figure.position.set(0, 0, 0);
  }

  private holdFists(): void {
    const figure = this.figure!, rig = this.carRig!;
    const handR = figure.getObjectByName('Bip01_R_Hand'), fingerR = figure.getObjectByName('Bip01_R_Finger1');
    const handL = figure.getObjectByName('Bip01_L_Hand'), fingerL = figure.getObjectByName('Bip01_L_Finger1');
    if (!handR || !fingerR || !handL || !fingerL) return;
    const active = this.melee?.kind === 'fists' ? this.melee : null;
    const g = active ? 1 : THREE.MathUtils.smoothstep(this.guard, 0, 1);
    if (g <= 0.005) return;

    const { smoothstep } = THREE.MathUtils;
    const p = active ? Math.min(1, active.elapsed / active.duration) : 0;
    // Strike envelope: brief windup (0..0.20), fast punch (0.20..0.46), hold (0.46..0.56), recover (0.56..1.0).
    const windup = active ? smoothstep(p, 0, 0.18) * (1 - smoothstep(p, 0.18, 0.34)) : 0;
    const ext = active ? smoothstep(p, 0.18, 0.44) * (1 - smoothstep(p, 0.54, 1.0)) : 0;
    const combo = active ? active.combo % 3 : -1;

    this.group.updateWorldMatrix(true, true);
    const axisY = new THREE.Vector3(0, 1, 0);
    const axisZ = new THREE.Vector3(0, 0, 1);
    const spine1 = figure.getObjectByName('Bip01_Spine1');
    const spine2 = figure.getObjectByName('Bip01_Spine2');
    const neck = figure.getObjectByName('Bip01_Neck');
    const head = figure.getObjectByName('Bip01_Head');

    // Boxer stance: slight left-lead blade + dynamic torso drive on each punch.
    let torsoYaw = 0.24 * g;
    let torsoLean = -0.08 * g;
    if (combo === 0) {
      torsoYaw += 0.12 * windup - 0.38 * ext;
      torsoLean -= 0.10 * ext;
    } else if (combo === 1) {
      torsoYaw += -0.18 * windup + 0.52 * ext;
      torsoLean -= 0.14 * ext;
    } else if (combo === 2) {
      torsoYaw += 0.28 * windup - 0.58 * ext;
      torsoLean += 0.06 * ext;
    }
    this.rotateBoneInGroup(spine1, axisY, torsoYaw);
    this.rotateBoneInGroup(spine2, axisZ, torsoLean);
    this.rotateBoneInGroup(neck, axisY, -torsoYaw * 0.45);
    this.rotateBoneInGroup(head, axisY, -torsoYaw * 0.45);
    this.group.updateWorldMatrix(true, true);

    const mid = new THREE.Vector3();
    const sl = figure.getObjectByName('Bip01_L_UpperArm'), sr = figure.getObjectByName('Bip01_R_UpperArm');
    if (sl && sr) {
      const toGroup = this.group.matrixWorld.clone().invert();
      mid.copy(sl.getWorldPosition(new THREE.Vector3()).add(sr.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5).applyMatrix4(toGroup)).divideScalar(this.unit);
    } else mid.copy(this.shoulderMid);

    // Subtle boxer guard bob.
    const bob = Math.sin(this.idleTime * 5.2) * 0.014 * g * (1 - ext);
    const leftBody = new THREE.Vector3(0.30, -0.05 + bob, -0.14);
    const rightBody = new THREE.Vector3(0.20, -0.06 - bob * 0.6, 0.16);
    if (combo === 0) {
      // Left jab: snap straight out ahead.
      leftBody.lerp(new THREE.Vector3(0.23, -0.07, -0.16), windup);
      leftBody.lerp(new THREE.Vector3(0.66, -0.02, -0.03), ext);
      rightBody.lerp(new THREE.Vector3(0.17, -0.05, 0.14), ext);
    } else if (combo === 1) {
      // Right cross: drive straight through with power.
      rightBody.lerp(new THREE.Vector3(0.12, -0.08, 0.22), windup);
      rightBody.lerp(new THREE.Vector3(0.68, -0.01, 0.01), ext);
      leftBody.lerp(new THREE.Vector3(0.19, -0.07, -0.17), ext);
    } else if (combo === 2) {
      // Left power hook / uppercut arc.
      leftBody.lerp(new THREE.Vector3(0.16, -0.16, -0.32), windup);
      leftBody.lerp(new THREE.Vector3(0.56, 0.07, 0.10), ext);
      rightBody.lerp(new THREE.Vector3(0.16, -0.07, 0.18), ext);
    }

    const leftWorld = mid.clone().add(leftBody).multiplyScalar(this.unit).applyMatrix4(this.group.matrixWorld);
    const rightWorld = mid.clone().add(rightBody).multiplyScalar(this.unit).applyMatrix4(this.group.matrixWorld);
    rig.reachForDoor(leftWorld, g, 'L', true, new THREE.Vector3(-0.25, -1.0, -0.55));
    rig.reachForDoor(rightWorld, g, 'R', true, new THREE.Vector3(-0.25, -1.0, 0.55));

    // Clench both hands into tight fists.
    const fistCurl = {
      Finger01: 0.65 * g, Finger02: 0.70 * g,
      Finger1: 1.05 * g, Finger11: 1.25 * g, Finger12: 0.95 * g,
      Finger2: 1.10 * g, Finger21: 1.30 * g, Finger22: 1.00 * g,
      Finger3: 1.10 * g, Finger31: 1.30 * g, Finger32: 1.00 * g,
      Finger4: 1.05 * g, Finger41: 1.25 * g, Finger42: 0.95 * g,
    };
    this.curlFingers(figure, 'L', fistCurl);
    this.curlFingers(figure, 'R', fistCurl);
    this.group.updateWorldMatrix(true, true);
  }

  /**
   * Baseball bat carry, two-handed batting ready stance, and 2-hit swing combo
   * (0: forehand home-run swing right->left, 1: backhand return swing left->right).
   */
  private holdBat(): void {
    const figure = this.figure!, gun = this.gun!, rig = this.carRig!;
    const handR = figure.getObjectByName('Bip01_R_Hand'), fingerR = figure.getObjectByName('Bip01_R_Finger1');
    const handL = figure.getObjectByName('Bip01_L_Hand'), fingerL = figure.getObjectByName('Bip01_L_Finger1');
    if (!handR || !fingerR || !handL || !fingerL) return;

    const active = this.melee?.kind === 'bat' ? this.melee : null;
    const ready = active ? 1 : THREE.MathUtils.smoothstep(this.guard, 0, 1);
    const { smoothstep } = THREE.MathUtils;
    const p = active ? Math.min(1, active.elapsed / active.duration) : 0;
    const backhand = active ? (active.combo % 2) === 1 : false;

    this.group.updateWorldMatrix(true, true);
    const axisY = new THREE.Vector3(0, 1, 0);
    const axisZ = new THREE.Vector3(0, 0, 1);

    // Torso twist for batting stance & swing follow-through.
    let torsoYaw = -0.22 * ready;
    let torsoLean = -0.06 * ready;
    if (active) {
      const coil = smoothstep(p, 0, 0.24) * (1 - smoothstep(p, 0.24, 0.42));
      const whip = smoothstep(p, 0.22, 0.56) * (1 - smoothstep(p, 0.66, 1.0));
      if (!backhand) {
        torsoYaw = -0.22 - 0.38 * coil + 0.96 * whip;
        torsoLean = -0.12 * whip;
      } else {
        torsoYaw = 0.24 + 0.32 * coil - 0.88 * whip;
        torsoLean = -0.10 * whip;
      }
    }
    this.rotateBoneInGroup(figure.getObjectByName('Bip01_Spine1'), axisY, torsoYaw);
    this.rotateBoneInGroup(figure.getObjectByName('Bip01_Spine2'), axisZ, torsoLean);
    this.rotateBoneInGroup(figure.getObjectByName('Bip01_Neck'), axisY, -torsoYaw * 0.4);
    this.rotateBoneInGroup(figure.getObjectByName('Bip01_Head'), axisY, -torsoYaw * 0.4);
    this.group.updateWorldMatrix(true, true);
    const groupQ = this.group.getWorldQuaternion(new THREE.Quaternion());

    // Carry pose (relaxed at right side) -> Ready pose (cocked over right shoulder) -> Swing arc.
    const sway = Math.sin(this.phase * Math.PI * 4) * this.moving * (1 - ready);
    const carryGrip = new THREE.Vector3(0.14, -0.34 + 0.015 * sway, 0.22);
    const carryBarrel = new THREE.Vector3(0.52, 0.78, 0.18).normalize();
    const readyGrip = new THREE.Vector3(0.16, -0.04, 0.22);
    const readyBarrel = new THREE.Vector3(-0.22, 0.86, 0.45).normalize();

    const gripBody = carryGrip.clone().lerp(readyGrip, ready);
    const barrelBody = carryBarrel.clone().lerp(readyBarrel, ready).normalize();

    if (active) {
      const wind = smoothstep(p, 0, 0.26);
      const strike = smoothstep(p, 0.24, 0.56);
      const ret = smoothstep(p, 0.66, 1.0);
      if (!backhand) {
        // Forehand: right shoulder -> straight out front -> left follow-through -> ready.
        const p0 = new THREE.Vector3(0.08, 0.02, 0.28);
        const pMid = new THREE.Vector3(0.44, -0.05, 0.02);
        const pEnd = new THREE.Vector3(0.22, -0.02, -0.24);
        const b0 = new THREE.Vector3(-0.45, 0.68, 0.58).normalize();
        const bMid = new THREE.Vector3(1.0, -0.06, 0.04).normalize();
        const bEnd = new THREE.Vector3(-0.22, 0.36, -0.90).normalize();
        const g1 = readyGrip.clone().lerp(p0, wind);
        const g2 = strike < 0.5 ? p0.clone().lerp(pMid, strike * 2) : pMid.clone().lerp(pEnd, (strike - 0.5) * 2);
        const b1 = readyBarrel.clone().lerp(b0, wind).normalize();
        const b2 = (strike < 0.5 ? b0.clone().lerp(bMid, strike * 2) : bMid.clone().lerp(bEnd, (strike - 0.5) * 2)).normalize();
        gripBody.copy(p < 0.24 ? g1 : g2).lerp(readyGrip, ret);
        barrelBody.copy(p < 0.24 ? b1 : b2).lerp(readyBarrel, ret).normalize();
      } else {
        // Backhand: left side -> straight out front -> right follow-through -> ready.
        const p0 = new THREE.Vector3(0.16, -0.04, -0.26);
        const pMid = new THREE.Vector3(0.42, -0.05, -0.02);
        const pEnd = new THREE.Vector3(0.14, 0.02, 0.28);
        const b0 = new THREE.Vector3(-0.28, 0.42, -0.86).normalize();
        const bMid = new THREE.Vector3(1.0, -0.04, -0.04).normalize();
        const bEnd = new THREE.Vector3(-0.35, 0.58, 0.74).normalize();
        const g1 = readyGrip.clone().lerp(p0, wind);
        const g2 = strike < 0.5 ? p0.clone().lerp(pMid, strike * 2) : pMid.clone().lerp(pEnd, (strike - 0.5) * 2);
        const b1 = readyBarrel.clone().lerp(b0, wind).normalize();
        const b2 = (strike < 0.5 ? b0.clone().lerp(bMid, strike * 2) : bMid.clone().lerp(bEnd, (strike - 0.5) * 2)).normalize();
        gripBody.copy(p < 0.24 ? g1 : g2).lerp(readyGrip, ret);
        barrelBody.copy(p < 0.24 ? b1 : b2).lerp(readyBarrel, ret).normalize();
      }
    }

    const drawDrop = 1 - smoothstep(this.equipBlend, 0, 1);
    gripBody.y -= 0.14 * drawDrop;

    const orientBody = gunOrientation(barrelBody, 0);
    const mid = new THREE.Vector3();
    const sl = figure.getObjectByName('Bip01_L_UpperArm'), sr = figure.getObjectByName('Bip01_R_UpperArm');
    if (sl && sr) {
      const toGroup = this.group.matrixWorld.clone().invert();
      mid.copy(sl.getWorldPosition(new THREE.Vector3()).add(sr.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5).applyMatrix4(toGroup)).divideScalar(this.unit);
    } else mid.copy(this.shoulderMid);

    const gripWorld = mid.clone().add(gripBody).multiplyScalar(this.unit).applyMatrix4(this.group.matrixWorld);
    const batWorldQ = groupQ.clone().multiply(orientBody);
    const palm = (hand: THREE.Object3D, finger: THREE.Object3D) =>
      hand.getWorldPosition(new THREE.Vector3()).lerp(finger.getWorldPosition(new THREE.Vector3()), 0.75);

    const rightFingerDir = new THREE.Vector3(0.25, 0.0, -0.96);
    const rightPalmDir = new THREE.Vector3(0.0, 1.0, 0.0);
    const rightPole = new THREE.Vector3(-0.20, -1.0, 0.55);
    for (let i = 0; i < 4; i++) {
      this.group.updateWorldMatrix(true, true);
      this.orientHand(handR, batWorldQ, rightFingerDir, rightPalmDir);
      const delta = gripWorld.clone().sub(palm(handR, fingerR));
      rig.reachForDoor(handR.getWorldPosition(new THREE.Vector3()).add(delta), 1, 'R', true, rightPole);
    }
    this.group.updateWorldMatrix(true, true);
    this.orientHand(handR, batWorldQ, rightFingerDir, rightPalmDir);
    gun.quaternion.copy(handR.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(batWorldQ));
    gun.updateWorldMatrix(false, true);

    // When ready or swinging, bring the left hand onto the bat handle for a two-handed grip.
    if (ready > 0.02) {
      const gq = gun.getWorldQuaternion(new THREE.Quaternion());
      const leftHandleWorld = new THREE.Vector3(0.085, 0, 0).applyMatrix4(gun.matrixWorld);
      const leftFingerDir = new THREE.Vector3(0.25, 0.0, 0.96);
      const leftPalmDir = new THREE.Vector3(0.0, 1.0, 0.0);
      const leftPole = new THREE.Vector3(-0.20, -1.0, -0.55);
      for (let i = 0; i < 4; i++) {
        this.group.updateWorldMatrix(true, true);
        this.orientHand(handL, gq, leftFingerDir, leftPalmDir);
        const delta = leftHandleWorld.clone().sub(palm(handL, fingerL));
        rig.reachForDoor(handL.getWorldPosition(new THREE.Vector3()).add(delta), ready, 'L', true, leftPole);
      }
      this.group.updateWorldMatrix(true, true);
      this.orientHand(handL, gq, leftFingerDir, leftPalmDir);
    }

    const gripCurl = {
      Finger01: 0.50, Finger02: 0.55,
      Finger1: 0.95, Finger11: 1.15, Finger12: 0.90,
      Finger2: 1.00, Finger21: 1.20, Finger22: 0.95,
      Finger3: 1.00, Finger31: 1.20, Finger32: 0.95,
      Finger4: 0.95, Finger41: 1.15, Finger42: 0.90,
    };
    this.curlFingers(figure, 'R', gripCurl);
    if (ready > 0.02) this.curlFingers(figure, 'L', gripCurl);
    this.group.updateWorldMatrix(true, true);
  }

  /**
   * A landing blended into a stride crouches the hips over a straight leg, which
   * would push that foot through the ground: lift the body until no ankle or toe
   * is lower than it stands.
   */
  /**
   * Procedural crouch posture applied post-mixer and pre-gun-IK so both unarmed
   * and armed aiming/reloading stay aligned cleanly over bent knees and grounded feet.
   * `legs` is how much of the crouch the legs still need: with a gun up, the footwork has bent them.
   */
  private applyCrouch(legs: number): void {
    const c = this.crouch;
    const figure = this.figure;
    if (!figure || c <= 0.001) return;
    const pelvis = figure.getObjectByName('Bip01_Pelvis');
    if (pelvis && pelvis.parent) {
      figure.updateMatrixWorld(true);
      const worldPos = pelvis.getWorldPosition(new THREE.Vector3());
      worldPos.y -= 0.34 * c * legs * this.unit;
      pelvis.position.copy(pelvis.parent.worldToLocal(worldPos));
    }
    const axisZ = new THREE.Vector3(0, 0, 1);
    for (const side of ['L', 'R'] as const) {
      const thigh = figure.getObjectByName(`Bip01_${side}_Thigh`);
      const calf = figure.getObjectByName(`Bip01_${side}_Calf`);
      const foot = figure.getObjectByName(`Bip01_${side}_Foot`);
      const thighAngle = (side === 'L' ? 0.96 : 0.88) * c * legs;
      const kneeAngle = (side === 'L' ? -1.78 : -1.66) * c * legs;
      const ankleAngle = -(thighAngle + kneeAngle) * 0.85;
      this.rotateBoneInGroup(thigh, axisZ, thighAngle);
      this.rotateBoneInGroup(calf, axisZ, kneeAngle);
      this.rotateBoneInGroup(foot, axisZ, ankleAngle);
    }
    // Rotate Spine1/Spine2 (above the thigh parent Bip01_Spine) so torso lean never shifts the legs.
    this.rotateBoneInGroup(figure.getObjectByName('Bip01_Spine1'), axisZ, -0.12 * c);
    this.rotateBoneInGroup(figure.getObjectByName('Bip01_Spine2'), axisZ, -0.08 * c);
    this.rotateBoneInGroup(figure.getObjectByName('Bip01_Neck'), axisZ, 0.14 * c);
    figure.updateMatrixWorld(true);
  }

  private plant(): void {
    const figure = this.figure!;
    figure.position.y = 0;
    if (this.flying) return;
    if (this.crouch > 0.001) {
      const minClearance = Math.min(...this.feet.map(({ bone, rest }) => this.heightOf(bone) - rest));
      figure.position.y = -minClearance;
      return;
    }
    if (!this.landing || !this.moving) return;
    figure.position.y = Math.max(0, ...this.feet.map(({ bone, rest }) => rest - this.heightOf(bone)));
  }

  /** A bone's height above the group's origin, the ground under the feet. */
  private heightOf(bone: THREE.Object3D): number {
    return this.group.worldToLocal(bone.getWorldPosition(new THREE.Vector3())).y;
  }

  dispose(): void {
    this.disposed = true;
    this.swimScuba = false;
    if (this.scubaKit) {
      disposeScubaKit(this.scubaKit);
      this.scubaKit = undefined;
    }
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
