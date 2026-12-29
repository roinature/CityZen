import * as THREE from 'three';
import { HORSE_HEIGHT, loadAnimalModel, type AnimalModel } from '../GrazingAnimals.js';
import { HORSE_SPEED, gaitAt, hoofAt, strideAt, type GaitShape, type HoofPlace } from './HorseGait.js';
import { SADDLE_STYLES, type SaddleStyle } from './PlayerWallet.js';

/**
 * The farm horse with a skeleton, a face, a saddle and a bridle, for riding. The model comes with baked walking
 * poses only, so it is given bones here, by where its joints lie, and its gaits are posed from HorseGait.
 * Distances inside are the model's own units: it faces +X, stands on y = 0, and its left side is -Z.
 */

/** Height of the model standing, ears included. */
const MODEL_HEIGHT = 0.857;
/** World units to one of the model's. */
export const HORSE_SCALE = HORSE_HEIGHT / MODEL_HEIGHT;
/** Its bay coat, for one that comes from no farm. */
export const DEFAULT_COAT = 0xa5673a;

/** Where the rider's pelvis rests, where a stirrup hangs, and where the reins are held. */
const SEAT = new THREE.Vector3(-0.065, 0.652, 0);
const STIRRUP = new THREE.Vector3(-0.035, 0.385, 0.137);
const HANDS = new THREE.Vector3(0.075, 0.705, 0.02);
const BIT = new THREE.Vector3(0.435, 0.665, 0.037);

/** Bones, each with its joint and parent. */
const HORSE_JOINTS = {
  body: [-0.08, 0.5, 0, null], loins: [-0.16, 0.52, 0, 'body'], chest: [0, 0.52, 0, 'body'],
  neck: [0.11, 0.54, 0, 'chest'], crest: [0.215, 0.66, 0, 'neck'], head: [0.32, 0.755, 0, 'crest'],
  tail: [-0.46, 0.545, 0, 'loins'], tail2: [-0.525, 0.43, 0, 'tail'], tail3: [-0.53, 0.31, 0, 'tail2'],
  LH: [-0.33, 0.47, -0.055, 'loins'], LH2: [-0.42, 0.23, -0.055, 'LH'], LH3: [-0.425, 0.065, -0.055, 'LH2'],
  RH: [-0.33, 0.47, 0.055, 'loins'], RH2: [-0.42, 0.23, 0.055, 'RH'], RH3: [-0.425, 0.065, 0.055, 'RH2'],
  LF: [0.11, 0.42, -0.055, 'chest'], LF2: [0.083, 0.195, -0.055, 'LF'], LF3: [0.068, 0.065, -0.055, 'LF2'],
  RF: [0.11, 0.42, 0.055, 'chest'], RF2: [0.083, 0.195, 0.055, 'RF'], RF3: [0.068, 0.065, 0.055, 'RF2'],
} as const satisfies Record<string, readonly [number, number, number, string | null]>;
export type JointName = keyof typeof HORSE_JOINTS;
export type Joints = Readonly<Record<JointName, readonly [number, number, number, JointName | null]>>;
export type BoneWeights = Array<[JointName, number]>;
const NAMES = Object.keys(HORSE_JOINTS) as JointName[];
/** In the order of HorseGait.LEGS, with the way each middle joint folds: a hock back, a knee forward. */
const LEG_BONES = [['LH', -1], ['LF', 1], ['RH', -1], ['RF', 1]] as const;

const smooth = THREE.MathUtils.smoothstep;

/** Which bones carry a point of the body, and how much. */
export function horseWeights(x: number, y: number, z: number, hair: boolean): BoneWeights {
  if (hair && x < -0.4 && y > 0.17) {
    const low = 1 - smooth(y, 0.27, 0.35), high = smooth(y, 0.38, 0.47);
    return [['tail', high], ['tail2', Math.max(0, 1 - high - low)], ['tail3', low]];
  }
  const out: Array<[JointName, number]> = [];
  // Up the neck, from its base to the poll.
  const along = ((x - 0.11) * 0.21 + (y - 0.54) * 0.215) / 0.0903;
  const neck = x > 0.02 && y > 0.4 ? smooth(along, -0.12, 0.35) : 0;
  const crest = neck * smooth(along, 0.35, 0.75);
  const head = neck * smooth(x, 0.285, 0.335) * smooth(y, 0.58, 0.62);
  out.push(['head', head], ['crest', crest * (1 - head)], ['neck', (neck - crest) * (1 - head)]);
  let rest = Math.max(0, 1 - out.reduce((sum, [, w]) => sum + w, 0));
  // A leg hangs from the trunk and blends into it; the two sides part at the middle.
  const fore = x > -0.05;
  const hang = fore ? (1 - smooth(y, 0.3, 0.45)) * smooth(x, 0.015, 0.05) : (1 - smooth(y, 0.31, 0.52)) * (1 - smooth(x, -0.29, -0.2));
  const leg = rest * (y < 0.29 ? 1 : hang * smooth(Math.abs(z), 0.002, 0.035));
  if (leg > 0) {
    const name = `${z < 0 ? 'L' : 'R'}${fore ? 'F' : 'H'}` as 'LF';
    const joint = HORSE_JOINTS[`${name}2`][1];
    const lower = 1 - smooth(y, joint - 0.025, joint + 0.025), hoof = 1 - smooth(y, 0.045, 0.08);
    out.push([`${name}3`, leg * hoof], [`${name}2`, leg * (lower - hoof)], [name, leg * (1 - lower)]);
    rest -= leg;
  }
  const loins = 1 - smooth(x, -0.3, -0.1), chest = smooth(x, -0.06, 0.1);
  out.push(['loins', rest * loins], ['chest', rest * chest], ['body', rest * (1 - loins - chest)]);
  return out;
}

/** Kinds of animal that can be ridden. */
export type MountKind = 'horse' | 'camel';

export function skin(source: THREE.BufferGeometry, weights: typeof horseWeights): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.index);
  for (const name of ['position', 'normal', 'color', 'uv']) {
    const attribute = source.getAttribute(name);
    if (attribute) geometry.setAttribute(name, attribute);
  }
  const position = source.getAttribute('position'), color = source.getAttribute('color');
  const index = new Uint16Array(position.count * 4), weight = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    const hair = !!color && color.getX(i) < 0.08;
    const top = weights(position.getX(i), position.getY(i), position.getZ(i), hair)
      .filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((total, [, w]) => total + w, 0);
    top.forEach(([name, w], k) => {
      index[i * 4 + k] = NAMES.indexOf(name);
      weight[i * 4 + k] = w / sum;
    });
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  return geometry;
}

/** The first piece of `body` is the saddle. */
export interface Tack { body: THREE.BufferGeometry[]; head: THREE.BufferGeometry[]; blanket: THREE.BufferGeometry; metal: THREE.BufferGeometry[]; trim?: THREE.BufferGeometry[] }

/** Cuts the saddle, girth and bridle to the horse: every strap is laid on its skin by casting rays at it. */
function cutTack(geometry: THREE.BufferGeometry): Tack {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  /** The skin around `middle` in the direction `out`, and `gap` above it. */
  const touch = (middle: THREE.Vector3, out: THREE.Vector3, gap: number): THREE.Vector3 => {
    ray.set(middle.clone().addScaledVector(out, 0.4), out.clone().negate());
    ray.far = 0.4;
    // The nearest to the middle that faces out: past the mane, a leg or an ear in the way.
    const hits = ray.intersectObject(mesh).filter(hit => hit.distance > 0.2);
    const radius = hits.length ? 0.4 - hits[hits.length - 1].distance : 0.1;
    return middle.clone().addScaledVector(out, radius + gap);
  };
  const around = (a: number) => new THREE.Vector3(0, Math.cos(a), Math.sin(a));
  /** A sheet over the back from x0 to x1, down to `down` radians either side. */
  const sheet = (x0: number, x1: number, down: number, gap: (u: number, a: number) => number): THREE.BufferGeometry => {
    const columns = 10, rows = 18;
    const plane = new THREE.PlaneGeometry(1, 1, columns, rows), at = plane.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      const u = at.getX(i) + 0.5, a = at.getY(i) * 2 * down;
      const p = touch(new THREE.Vector3(x0 + (x1 - x0) * u, 0.47, 0), around(a), gap(u, a));
      at.setXYZ(i, p.x, p.y, p.z);
    }
    plane.computeVertexNormals();
    return plane;
  };
  const strap = (points: THREE.Vector3[], closed: boolean, radius = 0.0045) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), points.length * 2, radius, 5, closed);
  const girth = Array.from({ length: 20 }, (_, i) => touch(new THREE.Vector3(0.012, 0.47, 0), around(i * Math.PI / 10), 0.003));

  // Pommel and cantle stand up at either end of the seat, over the spine only.
  const rise = (u: number, a: number) => {
    const spine = Math.max(0, 1 - (a / 0.62) ** 2);
    return 0.014 + spine * (0.012 + 0.036 * smooth(u, 0.7, 1) + 0.034 * (1 - smooth(u, 0, 0.3)));
  };
  const saddle = sheet(-0.155, 0.012, 1.15, rise);
  const leathers = [-1, 1].map(side => strap([
    new THREE.Vector3(-0.045, 0.52, side * 0.128), new THREE.Vector3(-0.04, 0.45, side * 0.139),
    new THREE.Vector3(STIRRUP.x, STIRRUP.y + 0.035, side * STIRRUP.z),
  ], false));
  const irons = [-1, 1].map(side => new THREE.TorusGeometry(0.022, 0.0035, 5, 14)
    .rotateY(Math.PI / 2).translate(STIRRUP.x, STIRRUP.y + 0.014, side * STIRRUP.z));

  // The bridle: a noseband, a strap behind the ears, and the cheek pieces between them.
  const ring = (middle: THREE.Vector3, tilt: number, count = 16) => {
    const up = new THREE.Vector3(Math.sin(tilt), Math.cos(tilt), 0), side = new THREE.Vector3(0, 0, 1);
    return Array.from({ length: count }, (_, i) => {
      const a = i / count * Math.PI * 2;
      return touch(middle, up.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)), 0.003);
    });
  };
  const nose = ring(new THREE.Vector3(0.43, 0.69, 0), 0.55), brow = ring(new THREE.Vector3(0.375, 0.725, 0), 0.35);
  const cheeks = [-1, 1].map(side => strap([0, 0.33, 0.67, 1].map(t =>
    touch(new THREE.Vector3(0.435 - 0.06 * t, 0.67 + 0.07 * t, 0), new THREE.Vector3(0, 0, side), 0.003)), false));
  return {
    body: [saddle, strap(girth, true, 0.006), ...leathers], blanket: sheet(-0.18, 0.03, 1.3, () => 0.007),
    head: [strap(nose, true), strap(brow, true), ...cheeks], metal: irons,
  };
}

/** A piece of horse-tack.glb, in the model's own units. */
interface Piece { geometry: THREE.BufferGeometry; material: THREE.Material }
/** The face and saddles modelled with Bob: scripts/build-horse-tack.mjs. */
export interface Fittings { face: Piece[]; saddles: Record<SaddleStyle, Piece[]> }

export function readFittings(scene: THREE.Object3D): Fittings {
  const fittings: Fittings = { face: [], saddles: { farm: [], english: [], western: [], royal: [] } };
  scene.updateMatrixWorld(true);
  scene.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const piece = { geometry: node.geometry.clone().applyMatrix4(node.matrixWorld), material: node.material as THREE.Material };
    const style = SADDLE_STYLES.find(name => node.name.startsWith(`saddle_${name}_`));
    if (style) fittings.saddles[style].push(piece);
    else if (node.name.startsWith('face_')) fittings.face.push(piece);
  });
  return fittings;
}

/** Without them the horse still has the saddle cut here, and no face. */
async function loadFittings(): Promise<Fittings | null> {
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    return readFittings((await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/horse-tack/horse-tack.glb`)).scene);
  } catch (error) {
    console.warn('Could not load the horse tack.', error);
    return null;
  }
}

export interface Parts { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; tack: Tack; fittings: Fittings | null }
let parts: Promise<Parts | null> | null = null;

/** The model, fitted with bones and tack once and shared by every horse. */
export function loadHorse(): Promise<Parts | null> {
  return parts ??= Promise.all([loadAnimalModel('horse'), loadFittings()])
    .then(([model, fittings]) => model && fitHorse(model, fittings));
}

export function fitHorse(model: AnimalModel, fittings: Fittings | null = null): Parts {
  const geometry = skin(model.geometry, horseWeights);
  return { geometry, material: model.material, tack: cutTack(geometry), fittings };
}

/** What sets one kind of mount apart from another. Places are in its model's units. */
export interface Breed {
  kind: MountKind;
  /** World units to one of the model's. */
  scale: number;
  joints: Joints;
  seat: THREE.Vector3; stirrup: THREE.Vector3; hands: THREE.Vector3; bit: THREE.Vector3;
  /** Where the reins lie on its neck with nobody up. */
  rest: THREE.Vector3;
  shapes?: readonly GaitShape[];
  /** What its second gait is called. */
  trot: string;
  /** Turn of the neck, its crest and the head to feed. */
  graze: readonly [number, number, number];
  /** Flat-out speed in cells per second, the seconds of it in the animal, and how quickly it gathers speed and turns, to a horse's. */
  gallop: number; wind: number; nimble: number;
  /** Seconds to kneel for its rider, and to rise; 0 for one that is mounted standing. */
  kneel: number;
  /** The colours of each saddle, where the tack is cut to the animal rather than modelled. */
  saddles?: Readonly<Record<SaddleStyle, { leather: number; cloth: number; trim: number }>>;
  load(): Promise<Parts | null>;
}

export const HORSE: Breed = {
  kind: 'horse', scale: HORSE_SCALE, joints: HORSE_JOINTS, seat: SEAT, stirrup: STIRRUP, hands: HANDS, bit: BIT,
  rest: new THREE.Vector3(0.17, 0.685, 0.036), trot: 'trot', graze: [-1.62, -0.62, 0.42],
  gallop: HORSE_SPEED.gallop, wind: 14, nimble: 1, kneel: 0, load: loadHorse,
};

export interface HorsePose {
  /** Strides taken. */
  phase: number;
  /** Cells per second, negative backing up. */
  speed: number;
  /** 0 standing to 1 on the move. */
  moving: number;
  /** Bend into a turn, -1 right to 1 left. */
  bend: number;
  /** 0 on the ground to 1 in the air over a jump, and the climb, 1 going up to -1 coming down. */
  air: number;
  climb: number;
  /** Head down to the grass, 0 to 1. */
  graze: number;
  /** 0 standing to 1 knelt on the ground, for a breed that kneels. */
  couch: number;
  /** Seconds, for breathing and the tail. */
  time: number;
}
export const standing = (): HorsePose => ({ phase: 0, speed: 0, moving: 0, bend: 0, air: 0, climb: 0, graze: 0, couch: 0, time: 0 });

export class HorseFigure {
  /** Placed on the ground, in world units, facing +X. */
  readonly group = new THREE.Group();
  private readonly rig = new THREE.Group();
  private readonly bones = {} as Record<JointName, THREE.Bone>;
  private readonly owned: Array<THREE.Material | THREE.BufferGeometry | THREE.Skeleton> = [];
  private readonly reins: THREE.Mesh[] = [];
  private hands: readonly [THREE.Vector3, THREE.Vector3] | null = null;
  private readonly hoof: HoofPlace = { x: 0, y: 0, fold: 0, down: true };
  private readonly inverse = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private disposed = false;
  private style: SaddleStyle = 'farm';
  /** The materials of tack cut to the animal, coloured to the saddle in use. */
  private cut: Record<'leather' | 'cloth' | 'trim', THREE.MeshStandardMaterial> | null = null;
  private readonly saddles = new Map<SaddleStyle, THREE.Mesh[]>();

  constructor(readonly coat: number = DEFAULT_COAT, fitted?: Parts, readonly breed: Breed = HORSE) {
    const { joints } = breed;
    this.group.name = `ridden-${breed.kind}`;
    this.rig.scale.setScalar(breed.scale);
    this.group.add(this.rig);
    for (const name of NAMES) {
      const [x, y, z, parent] = joints[name];
      const bone = this.bones[name] = new THREE.Bone();
      bone.name = `${breed.kind}-${name}`;
      const from = parent ? joints[parent] : [0, 0, 0];
      bone.position.set(x - from[0], y - from[1], z - from[2]);
      (parent ? this.bones[parent] : this.rig).add(bone);
    }
    if (fitted) this.dress(fitted);
    else void breed.load().then(loaded => { if (loaded && !this.disposed) this.dress(loaded); });
  }

  /** Puts another of the saddle shop's saddles on. */
  setSaddle(style: SaddleStyle): void {
    this.style = style;
    for (const [name, meshes] of this.saddles) for (const mesh of meshes) mesh.visible = name === style;
    const look = this.breed.saddles?.[style];
    if (look && this.cut) for (const part of ['leather', 'cloth', 'trim'] as const) this.cut[part].color.set(look[part]);
  }

  private dress({ geometry, material, tack, fittings }: Parts): void {
    const { joints } = this.breed;
    const own = <T extends THREE.Material | THREE.BufferGeometry | THREE.Skeleton>(thing: T): T => {
      this.owned.push(thing);
      return thing;
    };
    const coat = own(material.clone());
    coat.color.set(this.coat);
    const mesh = new THREE.SkinnedMesh(geometry, coat);
    // Bound standing, in the model's own frame, whatever pose or place the group has by now.
    const inverses = NAMES.map(name => new THREE.Matrix4().makeTranslation(-joints[name][0], -joints[name][1], -joints[name][2]));
    mesh.bind(own(new THREE.Skeleton(NAMES.map(name => this.bones[name]), inverses)), new THREE.Matrix4());
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.rig.add(mesh);

    const leather = own(new THREE.MeshStandardMaterial({ color: 0x4a2a17, roughness: 0.55, side: THREE.DoubleSide }));
    const wool = own(new THREE.MeshStandardMaterial({ color: 0x7c2f2a, roughness: 0.95, side: THREE.DoubleSide }));
    const steel = own(new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.35, metalness: 0.8 }));
    const fasten = (shape: THREE.BufferGeometry, look: THREE.Material, bone: 'body' | 'head') => {
      const piece = new THREE.Mesh(shape, look);
      const [x, y, z] = joints[bone];
      piece.position.set(-x, -y, -z);
      piece.castShadow = true;
      this.bones[bone].add(piece);
      return piece;
    };
    const [cutSaddle, ...straps] = tack.body;
    for (const shape of straps) fasten(shape, leather, 'body');
    if (fittings) {
      for (const style of SADDLE_STYLES) {
        this.saddles.set(style, fittings.saddles[style].map(piece => fasten(piece.geometry, piece.material, 'body')));
      }
      for (const piece of fittings.face) fasten(piece.geometry, piece.material, 'head');
      this.setSaddle(this.style);
    } else {
      fasten(cutSaddle, leather, 'body');
      fasten(tack.blanket, wool, 'body');
    }
    if (this.breed.saddles) {
      const trim = own(new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }));
      for (const shape of tack.trim ?? []) fasten(shape, trim, 'body');
      this.cut = { leather, cloth: wool, trim };
      this.setSaddle(this.style);
    }
    for (const shape of tack.metal) fasten(shape, steel, 'body');
    for (const shape of tack.head) fasten(shape, leather, 'head');
    const rein = own(new THREE.CylinderGeometry(0.003, 0.003, 1, 4).translate(0, 0.5, 0));
    for (let i = 0; i < 2; i++) {
      const strap = new THREE.Mesh(rein, leather);
      this.reins.push(strap);
      this.rig.add(strap);
    }
    this.layReins();
  }

  /** A point fixed to the saddle, in the group's frame and world units. */
  private onSaddle(at: THREE.Vector3, side: number, out: THREE.Vector3): THREE.Vector3 {
    const [x, y, z] = this.breed.joints.body;
    this.bones.body.updateMatrix();
    return out.set(at.x - x, at.y - y, at.z * side - z).applyMatrix4(this.bones.body.matrix).multiplyScalar(this.breed.scale);
  }

  /** Where the rider's pelvis goes. */
  seat(out: THREE.Vector3): THREE.Vector3 { return this.onSaddle(this.breed.seat, 0, out); }
  /** Where a foot rests; `side` is -1 on the horse's left, 1 on its right. */
  stirrup(side: number, out: THREE.Vector3): THREE.Vector3 { return this.onSaddle(this.breed.stirrup, side, out); }
  /** Where a hand holds the reins, going a little with the horse's mouth. */
  grip(side: number, out: THREE.Vector3): THREE.Vector3 { return this.onSaddle(this.breed.hands, side, out); }

  /** The reins run to a rider's hands (in the group's frame), or lie on the withers with nobody up. */
  hold(left: THREE.Vector3 | null, right: THREE.Vector3 | null): void {
    this.hands = left && right ? [left, right] : null;
    this.layReins();
  }

  private layReins(): void {
    const hands = this.hands, { bit, rest, scale } = this.breed;
    this.reins.forEach((strap, i) => {
      const side = i ? 1 : -1;
      const from = this.jointPoint('head', this.point.set(bit.x, bit.y, bit.z * side));
      const to = hands ? this.end.copy(hands[i]).divideScalar(scale)
        : this.jointPoint('neck', this.end.set(rest.x, rest.y, rest.z * side));
      strap.position.copy(from);
      const length = to.sub(from).length();
      strap.scale.set(1, length, 1);
      strap.quaternion.setFromUnitVectors(UP, to.divideScalar(Math.max(length, 1e-6)));
    });
  }

  /** Takes a point given on the standing horse to where its bone now has it, in the rig's frame. */
  private jointPoint(name: JointName, point: THREE.Vector3): THREE.Vector3 {
    const [x, y, z] = this.breed.joints[name];
    point.set(point.x - x, point.y - y, point.z - z);
    for (let bone: THREE.Object3D | null = this.bones[name]; bone && bone !== this.rig; bone = bone.parent) {
      bone.updateMatrix();
      point.applyMatrix4(bone.matrix);
    }
    return point;
  }

  pose(p: HorsePose): void {
    const b = this.bones, { breed } = this;
    const gait = gaitAt(p.speed, breed.shapes), stride = strideAt(p.speed) * p.moving;
    const turn = p.phase * Math.PI * 2, down = 1 - p.air;
    const go = p.moving * down;
    const breath = Math.sin(p.time * 1.7) * (1 - p.moving);
    const pace = Math.min(1, Math.abs(p.speed) / 1.25);

    // It goes down on its knees first and comes up hindquarters first.
    const couch = smooth(p.couch, 0, 1), tip = Math.sin(Math.PI * couch) * 0.2;

    b.body.position.y = breed.joints.body[1] - COUCH.drop * couch + breath * 0.0015
      - go * (0.012 + 0.02 * pace + gait.bob2 * Math.cos(2 * (turn - gait.duty * Math.PI)) + gait.bob1 * Math.cos(turn - 2.1));
    // Up in front as the hind legs land, and down as the fore legs do.
    const rock = go * gait.rock * Math.cos(turn - 0.3);
    b.body.rotation.set(go * (gait.sway ?? 0) * Math.cos(turn - 0.6), 0, rock + p.air * p.climb * 0.3 - tip);
    b.loins.rotation.set(0, -p.bend * 0.08, -rock * 0.9 - p.air * 0.1);
    b.chest.rotation.set(0, p.bend * 0.08, rock * 0.35);

    // The neck reaches out at speed and nods against the body; grazing takes it all the way down.
    const nod = go * (0.05 * Math.cos(2 * turn + 0.6) * (1 - pace) + (gait.rock ? 1.5 : 0) * gait.rock * Math.cos(turn - 2.6));
    const low = p.graze;
    b.neck.rotation.set(0, p.bend * 0.2, nod - 0.26 * pace * p.moving - 0.12 * p.air + breed.graze[0] * low - rock * 0.8 + tip);
    b.crest.rotation.set(0, p.bend * 0.16, nod * 0.4 - 0.06 * pace * p.moving + breed.graze[1] * low + breath * 0.012);
    b.head.rotation.set(0, p.bend * 0.1, 0.14 * pace * p.moving + breed.graze[2] * low - nod * 0.6
      + (1 - p.moving) * (1 - low) * 0.04 * Math.sin(p.time * 0.6));

    const swish = Math.sin(p.time * 2.3) * Math.max(0, Math.sin(p.time * 0.45)) * (1 - p.moving);
    const stream = Math.max(p.moving * pace, p.air * 0.7);
    b.tail.rotation.set(swish * 0.22, 0, -0.75 * stream + rock);
    b.tail2.rotation.set(swish * 0.3, 0, -0.25 * stream + go * 0.12 * Math.sin(turn));
    b.tail3.rotation.set(swish * 0.25, 0, -0.1 * stream + go * 0.16 * Math.sin(turn - 1));

    LEG_BONES.forEach(([name, fold], i) => {
      const at = hoofAt(gait, i, p.phase, stride, this.hoof);
      const fore = fold > 0;
      let x = at.x * down, y = at.y * go, bent = at.fold * go;
      // Over a jump the fore legs fold up under the chest, and the hind legs push off, then follow.
      if (fore) { x += 0.07 * p.air; y += 0.2 * p.air; bent += 1.3 * p.air; }
      else { x += p.air * (p.climb > 0 ? -0.2 : 0.02) * Math.abs(p.climb); y += p.air * (0.12 - 0.07 * p.climb); bent += 0.9 * p.air; }
      const [shift, foot] = fore ? COUCH.fore : COUCH.hind;
      this.setLeg(name, fold, x + foot * couch, y, bent, shift * couch, foot * couch);
    });
    this.layReins();
  }

  /** Puts a hoof `x` ahead of where it stands and `y` off the ground, folding the leg to suit; of that, `foot` leaves the joint where it is, `shift` along. */
  private setLeg(name: 'LH' | 'LF' | 'RH' | 'RF', fold: number, x: number, y: number, bent: number, shift: number, foot: number): void {
    const { joints } = this.breed;
    const upper = this.bones[name], lower = this.bones[`${name}2`], pastern = this.bones[`${name}3`];
    const [hx, hy, hz, parentName] = joints[name], [kx, ky] = joints[`${name}2`], [fx, fy] = joints[`${name}3`];
    const parent = this.bones[parentName!], [px, py, pz] = joints[parentName!];
    // The shoulder blade and pelvis carry the joint along with the leg.
    upper.position.set(hx - px + shift + (x - foot) * 0.28, hy - py, hz - pz);
    // The fetlock rides over the toe as the hoof tips up on it.
    const tx = fx + x + 0.045 * (1 - Math.cos(bent)) + 0.02 * Math.sin(bent), ty = fy + y + 0.03 * Math.sin(Math.min(bent, 1.2));
    parent.updateMatrix(); this.bones.body.updateMatrix();
    this.inverse.multiplyMatrices(this.bones.body.matrix, parent.matrix).invert();
    const goal = this.point.set(tx, ty, hz).applyMatrix4(this.inverse).sub(upper.position);
    const upperLength = Math.hypot(kx - hx, ky - hy), lowerLength = Math.hypot(fx - kx, fy - ky);
    const distance = THREE.MathUtils.clamp(Math.hypot(goal.x, goal.y), Math.abs(upperLength - lowerLength) + 1e-3, (upperLength + lowerLength) * 0.9995);
    const line = Math.atan2(goal.y, goal.x);
    const open = Math.acos(THREE.MathUtils.clamp((upperLength ** 2 + distance ** 2 - lowerLength ** 2) / (2 * upperLength * distance), -1, 1));
    const thigh = line + fold * open;
    const shin = Math.atan2(Math.sin(line) * distance - Math.sin(thigh) * upperLength, Math.cos(line) * distance - Math.cos(thigh) * upperLength);
    upper.rotation.z = thigh - Math.atan2(ky - hy, kx - hx);
    lower.rotation.z = shin - Math.atan2(fy - ky, fx - kx) - upper.rotation.z;
    pastern.rotation.z = -bent - upper.rotation.z - lower.rotation.z - parent.rotation.z - this.bones.body.rotation.z;
  }

  /** The height of a hoof's fetlock over the ground and its place along the horse, in world units; for checks. */
  fetlock(leg: number, out: THREE.Vector3): THREE.Vector3 {
    const name = `${LEG_BONES[leg][0]}3` as const, [x, y, z] = this.breed.joints[name];
    return this.jointPoint(name, out.set(x, y, z)).multiplyScalar(this.breed.scale);
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const thing of this.owned) thing.dispose();
    this.owned.length = 0;
  }
}
const UP = new THREE.Vector3(0, 1, 0);
/** Knelt: how far the body comes down, and how far forward each leg's joint and foot go to fold under it. */
const COUCH = { drop: 0.3, fore: [0, 0.043], hind: [0.14, 0.115] } as const;
