import * as THREE from 'three';
import { CAMEL_HEIGHT, loadAnimalModel, type AnimalModel } from '../GrazingAnimals.js';
import { straightenCamel } from './CamelShape.js';
import { CAMEL_SHAPES } from './HorseGait.js';
import { HORSE, skin, type BoneWeights, type Breed, type Joints, type MountKind, type Parts, type Tack } from './HorseFigure.js';

/** The camel of the pastures, fitted for riding as HorseFigure fits the horse. Its model faces +X, its left side is -Z. */

/** Height of the model standing, at the top of the hump. */
const MODEL_HEIGHT = 0.808;

const JOINTS: Joints = {
  body: [-0.1, 0.55, 0, null], loins: [-0.2, 0.56, 0, 'body'], chest: [0, 0.56, 0, 'body'],
  neck: [0.17, 0.53, 0, 'chest'], crest: [0.32, 0.53, 0, 'neck'], head: [0.375, 0.71, 0, 'crest'],
  tail: [-0.44, 0.56, 0, 'loins'], tail2: [-0.462, 0.47, 0, 'tail'], tail3: [-0.48, 0.4, 0, 'tail2'],
  LH: [-0.34, 0.47, -0.055, 'loins'], LH2: [-0.43, 0.21, -0.055, 'LH'], LH3: [-0.385, 0.045, -0.08, 'LH2'],
  RH: [-0.34, 0.47, 0.055, 'loins'], RH2: [-0.43, 0.21, 0.055, 'RH'], RH3: [-0.385, 0.045, 0.08, 'RH2'],
  LF: [0.06, 0.42, -0.05, 'chest'], LF2: [0.055, 0.215, -0.045, 'LF'], LF3: [0.04, 0.05, -0.055, 'LF2'],
  RF: [0.06, 0.42, 0.05, 'chest'], RF2: [0.055, 0.215, 0.045, 'RF'], RF3: [0.04, 0.05, 0.055, 'RF2'],
};

const smooth = THREE.MathUtils.smoothstep;

/** Which bones carry a point of the camel's body, and how much. */
export function camelWeights(x: number, y: number, z: number): BoneWeights {
  // The tail hangs clear behind the thighs.
  const tail = (1 - smooth(x, -0.455, -0.43)) * (1 - smooth(Math.abs(z), 0.022, 0.034)) * smooth(y, 0.3, 0.32);
  const high = smooth(y, 0.45, 0.52), low = 1 - smooth(y, 0.38, 0.44);
  const out: BoneWeights = [['tail', tail * high], ['tail2', tail * (1 - high - low)], ['tail3', tail * low]];
  // The neck runs forward from the chest, then turns up to the head.
  const neck = (1 - tail) * smooth(x, 0.1, 0.24) * smooth(y, 0.38, 0.44);
  const crest = neck * smooth(x + (y - 0.53) * 0.35, 0.26, 0.37);
  const head = crest * smooth(y + (x - 0.38) * 0.35, 0.655, 0.715);
  out.push(['head', head], ['crest', crest - head], ['neck', neck - crest]);
  let rest = 1 - tail - neck;
  const fore = x > -0.12;
  const hang = fore ? (1 - smooth(y, 0.36, 0.5)) * smooth(x, -0.015, 0.03) : (1 - smooth(y, 0.33, 0.54)) * (1 - smooth(x, -0.3, -0.22));
  const leg = rest * (y < (fore ? 0.37 : 0.3) ? 1 : hang * smooth(Math.abs(z), 0.002, 0.035));
  if (leg > 0) {
    const name = `${z < 0 ? 'L' : 'R'}${fore ? 'F' : 'H'}` as 'LF';
    const joint = JOINTS[`${name}2`][1];
    const lower = 1 - smooth(y, joint - 0.025, joint + 0.025), foot = 1 - smooth(y, 0.035, 0.07);
    out.push([`${name}3`, leg * foot], [`${name}2`, leg * (lower - foot)], [name, leg * (1 - lower)]);
    rest -= leg;
  }
  const loins = 1 - smooth(x, -0.32, -0.14), chest = smooth(x, -0.08, 0.1);
  out.push(['loins', rest * loins], ['chest', rest * chest], ['body', rest * (1 - loins - chest)]);
  return out;
}

/** Cuts a high desert saddle, set before the hump on a long rug, and a halter: each is laid on the skin by casting rays at it. */
function cutTack(geometry: THREE.BufferGeometry): Tack {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  /** The skin around `middle` in the direction `out`, no further than `reach`, and `gap` above it. */
  const touch = (middle: THREE.Vector3, out: THREE.Vector3, gap: number, reach = 0.3): THREE.Vector3 => {
    ray.set(middle.clone().addScaledVector(out, reach), out.clone().negate());
    ray.far = reach;
    const hit = ray.intersectObject(mesh)[0];
    return middle.clone().addScaledVector(out, (hit ? reach - hit.distance : 0.05) + gap);
  };
  const around = (a: number) => new THREE.Vector3(0, Math.cos(a), Math.sin(a));
  const sheet = (x0: number, x1: number, down: number, gap: (u: number, a: number) => number): THREE.BufferGeometry => {
    const plane = new THREE.PlaneGeometry(1, 1, 12, 22), at = plane.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      const u = at.getX(i) + 0.5, a = at.getY(i) * 2 * down;
      const p = touch(new THREE.Vector3(x0 + (x1 - x0) * u, 0.55, 0), around(a), gap(u, a));
      at.setXYZ(i, p.x, p.y, p.z);
    }
    plane.computeVertexNormals();
    return plane;
  };
  const strap = (points: THREE.Vector3[], closed: boolean, radius = 0.0045) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), points.length * 2, radius, 5, closed);
  const { seat, stirrup } = CAMEL;
  // Pommel and cantle stand up at either end of the seat, over the spine only.
  const saddle = sheet(-0.02, 0.115, 0.75, (u, a) => {
    const spine = Math.max(0, 1 - (a / 0.6) ** 2);
    return 0.013 + spine * (0.006 + 0.045 * smooth(u, 0.72, 1) + 0.04 * (1 - smooth(u, 0, 0.3)));
  });
  const girth = Array.from({ length: 20 }, (_, i) => touch(new THREE.Vector3(-0.03, 0.55, 0), around(i * Math.PI / 10), 0.004));
  const leathers = [-1, 1].map(side => strap([
    new THREE.Vector3(seat.x + 0.01, 0.66, side * 0.118), new THREE.Vector3(stirrup.x, 0.6, side * stirrup.z),
    new THREE.Vector3(stirrup.x, stirrup.y + 0.035, side * stirrup.z),
  ], false));
  const irons = [-1, 1].map(side => new THREE.TorusGeometry(0.02, 0.0035, 5, 14)
    .rotateY(Math.PI / 2).translate(stirrup.x, stirrup.y + 0.013, side * stirrup.z));

  // Tassels along both hems of the rug, and a braid above them.
  const RUG = [-0.07, 0.135, 1.5] as const;
  const hem = (u: number, side: number, up = 0) =>
    touch(new THREE.Vector3(RUG[0] + (RUG[1] - RUG[0]) * u, 0.55, 0), around(side * (RUG[2] - up)), 0.011);
  const trim: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    trim.push(strap(Array.from({ length: 9 }, (_, i) => hem(i / 8, side, 0.06)), false, 0.004));
    for (let i = 0; i < 8; i++) {
      const p = hem((i + 0.5) / 8, side);
      trim.push(new THREE.ConeGeometry(0.0075, 0.034, 6).translate(p.x, p.y - 0.014, p.z));
    }
  }
  // The post of the pommel, with its knob.
  const post = touch(new THREE.Vector3(0.108, 0.55, 0), around(0), 0.075);
  trim.push(new THREE.SphereGeometry(0.0125, 10, 8).translate(post.x, post.y, 0));

  const ring = (middle: THREE.Vector3, tilt: number) => {
    const up = new THREE.Vector3(Math.sin(tilt), Math.cos(tilt), 0), side = new THREE.Vector3(0, 0, 1);
    return Array.from({ length: 16 }, (_, i) => {
      const a = i / 8 * Math.PI;
      return touch(middle, up.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)), 0.003, 0.11);
    });
  };
  const nose = ring(NOSE, 0.35), brow = ring(BROW, -0.25);
  const cheeks = [-1, 1].map(side => strap([0, 0.33, 0.67, 1].map(t =>
    touch(NOSE.clone().lerp(BROW, t), new THREE.Vector3(0, 0, side), 0.003, 0.11)), false));
  return {
    body: [saddle, strap(girth, true, 0.006), ...leathers], blanket: sheet(...RUG, () => 0.007), trim,
    head: [strap(nose, true), strap(brow, true), ...cheeks], metal: irons,
  };
}
/** The middle of the halter's noseband, and of the strap behind its ears. */
const NOSE = new THREE.Vector3(0.485, 0.708, 0), BROW = new THREE.Vector3(0.385, 0.73, 0);

let parts: Promise<Parts | null> | null = null;
const loadCamel = (): Promise<Parts | null> => parts ??= loadAnimalModel('camel').then(model => model && fitCamel(model));

export function fitCamel(model: AnimalModel): Parts {
  const geometry = skin(straightenCamel(model.geometry), camelWeights);
  return { geometry, material: model.material, tack: cutTack(geometry), fittings: null };
}

export const CAMEL: Breed = {
  kind: 'camel', scale: CAMEL_HEIGHT / MODEL_HEIGHT, joints: JOINTS,
  seat: new THREE.Vector3(0.045, 0.748, 0), stirrup: new THREE.Vector3(0.075, 0.51, 0.132),
  hands: new THREE.Vector3(0.165, 0.805, 0.03), bit: new THREE.Vector3(0.487, 0.69, 0.034),
  rest: new THREE.Vector3(0.265, 0.592, 0.03),
  shapes: CAMEL_SHAPES, trot: 'pace', graze: [-0.95, -0.75, 0.7],
  // Slower off the mark and at full stretch than a horse, but it keeps going.
  gallop: 1.1, wind: 32, nimble: 0.78, kneel: 1.1,
  saddles: {
    farm: { leather: 0x6b3d20, cloth: 0x8c3129, trim: 0xe0b04a },
    english: { leather: 0x211915, cloth: 0xeceae3, trim: 0x33302c },
    western: { leather: 0xb4763a, cloth: 0x2f6f6a, trim: 0xd8662f },
    royal: { leather: 0x8d1226, cloth: 0x20316b, trim: 0xd9ab3c },
  },
  load: loadCamel,
};

export const breedOf = (kind: MountKind = 'horse'): Breed => kind === 'camel' ? CAMEL : HORSE;
