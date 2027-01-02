import * as THREE from 'three';
import { UNITS_PER_METRE, type DraftSpec } from '@cityzen/shared';
import { TAXI_SCALE } from './CarScale.js';
import { draftOfMesh, getDLCVehicleSpecById } from './DLCVehicleModels.js';
import { FRONT_SIGNAL_LENSES, HEADLIGHT_LENSES, REAR_SIGNAL_LENSES, TAIL_LENSES, lensGeometry, lensMaterial, paneGeometry } from './LampLenses.js';

/** What a vehicle's lamps are doing this frame. */
export interface LampState {
  brake: boolean;
  /** Turn signals; both together are the hazard lights. */
  left: boolean;
  right: boolean;
}

export const LAMPS_OFF: Readonly<LampState> = Object.freeze({ brake: false, left: false, right: false });

/** Seconds for the night to fade in or out, close to the buildings' own fade. */
const NIGHT_FADE_SECONDS = 1.5;
/** Turn signal flashes per second. */
const BLINK_HZ = 1.6;
const FIRST_CAPACITY = 32;

const HEAD = new THREE.Color(1, 0.95, 0.82);
/** Tail lamps are always lit, dimmer than the brake lamps so braking shows. */
const TAIL_RUNNING = new THREE.Color(0.42, 0.02, 0.02);
/** Headlights by day when they are switched on, below their night strength. */
const DAY_HEADLIGHTS = 0.55;
/** Brake lamps grow a little when lit, to stand out from the tail lamps by day. */
const BRAKE_GROW = 1.25;
const BRAKE = new THREE.Color(1, 0.06, 0.04);
const AMBER = new THREE.Color(1, 0.55, 0.05);
const BEAM = new THREE.Color(1, 0.9, 0.7);
const BRAKE_GLOW = new THREE.Color(1, 0.05, 0.02);
/** Warm oil/candle lantern beside a big wagon's driver seat, lit at night only. */
const WAGON_LANTERN = new THREE.Color(1.35, 0.9, 0.36);
const WAGON_LANTERN_GLOW = new THREE.Color(1.0, 0.68, 0.25);
/** Minimum real-world length (metres, animal + wagon) for a draft wagon/coach to carry a driver's lantern. */
export const BIG_WAGON_MIN_METRES = 4.8;
/** A lorry's lamps reach no further than those of a vehicle this long, in a model's own units. */
const LONGEST_BEAM = 0.6;

/** A lamp's place on the body, in the model's own units: +x forward, -z left. */
/** A lamp's middle and, if it differs from the layout's usual size, its width (across) and height. */
interface Spot { x: number; y: number; z: number; w?: number; h?: number }

/** Where a model's lamps go, in its own units, placed by hand or worked out from its shape. */
export interface Layout {
  head: Spot[];
  tail: Spot[];
  /** Turn signals, left first, then right. */
  frontLeft: Spot; frontRight: Spot;
  rearLeft: Spot; rearRight: Spot;
  lampW: number; lampH: number; lampD: number;
  signalW: number;
  /** Ground under the nose and tail, and the body's width, for the beams. */
  groundY: number; frontX: number; rearX: number; width: number; length: number;
}

/** Where a big wagon's single small driver's lantern sits, in the wagon body's own units. */
export interface WagonLampLayout {
  x: number; y: number; z: number;
  size: number;
  groundY: number;
  glowDiameter: number;
  /** True when coordinates are in the `joint-cart` child's space so the lamp bends with the wagon. */
  articulated: boolean;
}

const layouts = new WeakMap<THREE.BufferGeometry, Layout>();
/** By vehicle, with what its body was made of then: a stand-in body is swapped for the loaded model later. */
const meshLayouts = new WeakMap<THREE.Object3D, { layout: Layout; body: string }>();
const wagonLampLayouts = new WeakMap<THREE.Object3D, { layout: WagonLampLayout | null; body: string }>();
/** Lamp lenses by end and vehicle name, once its model has loaded; shared by every town's traffic. */
const lenses = new Map<string, THREE.BufferGeometry>();
/** What a vehicle's body was made of when no lens was found on it, so it is not searched again each frame. */
const lensless = new WeakMap<THREE.Object3D, Map<string, string>>();
const LENSES = { head: HEADLIGHT_LENSES, tail: TAIL_LENSES, front: FRONT_SIGNAL_LENSES, rear: REAR_SIGNAL_LENSES };
/** Head and tail lamps, and the turn signals at the front and rear. */
type LampKind = keyof typeof LENSES;

/** Mirrors a lamp across the car's middle, for the right-hand one of a pair. */
const right = (s: Spot): Spot => ({ ...s, z: -s.z });

/**
 * Lamps placed by hand on imported models whose lamps are painted on rather
 * than modelled, by the vehicle's name. Units are the model's own, with the
 * nose at +x, the left side at -z and the wheels on y = 0.
 */
export const MODEL_LAMPS: Record<string, Layout> = {
  // Police car (see PoliceCar.ts): 0.47 long, 0.23 wide. Taken from its own lens meshes.
  'police-car': mirrored({
    head: { x: 0.227, y: 0.063, z: -0.0625, w: 0.033, h: 0.012 },
    tail: { x: -0.2325, y: 0.0735, z: -0.056, w: 0.034, h: 0.011 },
    frontSignal: { x: 0.21, y: 0.064, z: -0.0845, w: 0.014, h: 0.009 },
    rearSignal: { x: -0.2165, y: 0.0755, z: -0.082, w: 0.013, h: 0.01 },
    lampW: 0.034, lampH: 0.011, lampD: 0.005, signalW: 0.013,
    frontX: 0.236, rearX: -0.236, width: 0.2, length: 0.472,
  }),
  // Yellow cab (see Taxi.ts), measured when it was 0.55 long. Taken from its own lens meshes:
  // clear headlights, amber corner lamps in front, and red tail lamps that also signal.
  'yellow-cab': mirrored({
    head: { x: 0.2712, y: 0.0693, z: -0.0622 },
    tail: { x: -0.2712, y: 0.0773, z: -0.0703 },
    frontSignal: { x: 0.2672, y: 0.0693, z: -0.0868 },
    rearSignal: { x: -0.2712, y: 0.0773, z: -0.0878 },
    lampW: 0.038, lampH: 0.015, lampD: 0.004, signalW: 0.012,
    frontX: 0.275, rearX: -0.275, width: 0.213, length: 0.55,
    scale: TAXI_SCALE / 0.55,
  }),
  // Fire truck (see FireTruck.ts): 0.66 long, 0.22 wide. The cab's flat face is at x 0.301 behind
  // a bumper reaching 0.33 low down; the headlights sit on the painted lamps beside the grille. The
  // body ends at x -0.2985 above the rear step, with tail and signal lamps stacked at its corners.
  'fire-truck': mirrored({
    head: { x: 0.3012, y: 0.071, z: -0.063 },
    tail: { x: -0.2987, y: 0.07, z: -0.088 },
    frontSignal: { x: 0.3012, y: 0.071, z: -0.092 },
    rearSignal: { x: -0.2987, y: 0.084, z: -0.088 },
    lampW: 0.022, lampH: 0.011, lampD: 0.006, signalW: 0.013,
    frontX: 0.33, rearX: -0.31, width: 0.22, length: 0.66,
  }),

  // Everyday traffic. Measured with dev/lampProbe.html: lens materials where the model has them
  // (taken as they are), else the body's outermost front and rear at the lamp's height.

  // Chevrolet pickup: tall upright grille; headlights high in it, vertical tail lamps (its own lens).
  'chevrolet-pickup': mirrored({
    head: { x: 0.2615, y: 0.1, z: -0.077, w: 0.034, h: 0.016 },
    tail: { x: -0.2648, y: 0.0957, z: -0.08, w: 0.016, h: 0.037 },
    frontSignal: { x: 0.262, y: 0.083, z: -0.08, w: 0.024, h: 0.009 },
    rearSignal: { x: -0.2652, y: 0.1095, z: -0.08, w: 0.016, h: 0.01 },
    lampW: 0.03, lampH: 0.014, lampD: 0.005, signalW: 0.016,
    frontX: 0.275, rearX: -0.275, width: 0.223, length: 0.55,
  }),
  // Supercar: slim lamps on the sloping nose, and a red strip across each rear corner (its own lens).
  'generic-supercar-cheetah': mirrored({
    head: { x: 0.236, y: 0.06, z: -0.084, w: 0.04, h: 0.009 },
    tail: { x: -0.2443, y: 0.0816, z: -0.079, w: 0.05, h: 0.0126 },
    frontSignal: { x: 0.2475, y: 0.052, z: -0.106, w: 0.014, h: 0.008 },
    rearSignal: { x: -0.2447, y: 0.0816, z: -0.1, w: 0.01, h: 0.0126 },
    lampW: 0.04, lampH: 0.01, lampD: 0.005, signalW: 0.014,
    frontX: 0.265, rearX: -0.265, width: 0.256, length: 0.53,
  }),
  // Mini Countryman: round headlights up on the wings (its own lens), tail lamps on the hatch corners.
  'mini-countryman-jcw': mirrored({
    head: { x: 0.2365, y: 0.104, z: -0.086, w: 0.03, h: 0.016 },
    tail: { x: -0.2385, y: 0.118, z: -0.097, w: 0.02, h: 0.018 },
    frontSignal: { x: 0.2535, y: 0.072, z: -0.095, w: 0.02, h: 0.009 },
    rearSignal: { x: -0.2375, y: 0.132, z: -0.097, w: 0.018, h: 0.007 },
    lampW: 0.034, lampH: 0.018, lampD: 0.005, signalW: 0.02,
    frontX: 0.26, rearX: -0.26, width: 0.242, length: 0.52,
  }),
  // Honda Civic: headlight, amber corner and red tail lenses of its own.
  'honda-civic-dx': mirrored({
    head: { x: 0.248, y: 0.067, z: -0.06, w: 0.034, h: 0.022 },
    tail: { x: -0.2445, y: 0.092, z: -0.068, w: 0.034, h: 0.016 },
    frontSignal: { x: 0.245, y: 0.07, z: -0.092, w: 0.018, h: 0.014 },
    rearSignal: { x: -0.2405, y: 0.092, z: -0.096, w: 0.016, h: 0.016 },
    lampW: 0.034, lampH: 0.016, lampD: 0.005, signalW: 0.016,
    frontX: 0.26, rearX: -0.26, width: 0.252, length: 0.52,
  }),
  // Ford Fiesta: swept headlights ending at the bumper line, tall tail lamps up the hatch (its own lenses).
  'ford-fiesta-zetec-s': mirrored({
    head: { x: 0.2465, y: 0.074, z: -0.072, w: 0.034, h: 0.018 },
    tail: { x: -0.227, y: 0.126, z: -0.082, w: 0.016, h: 0.03 },
    frontSignal: { x: 0.24, y: 0.082, z: -0.1, w: 0.016, h: 0.012 },
    rearSignal: { x: -0.225, y: 0.145, z: -0.082, w: 0.014, h: 0.007 },
    lampW: 0.034, lampH: 0.018, lampD: 0.005, signalW: 0.016,
    frontX: 0.26, rearX: -0.26, width: 0.259, length: 0.52,
  }),
  // Kansai Spirit: tall, flat-fronted van; round headlights at the grille's ends, upright lamps at the rear corners.
  'kansai-spirit-30-tdi': mirrored({
    head: { x: 0.2535, y: 0.084, z: -0.092, w: 0.03, h: 0.022 },
    tail: { x: -0.2487, y: 0.102, z: -0.104, w: 0.02, h: 0.036 },
    frontSignal: { x: 0.2535, y: 0.084, z: -0.116, w: 0.012, h: 0.016 },
    rearSignal: { x: -0.2487, y: 0.127, z: -0.104, w: 0.02, h: 0.01 },
    lampW: 0.04, lampH: 0.018, lampD: 0.005, signalW: 0.016,
    frontX: 0.26, rearX: -0.26, width: 0.263, length: 0.52,
  }),
  // Kawasaki Ninja: one headlight in the fairing nose, one tail lamp under the seat, signals on stalks.
  'kawasaki-ninja-zx10r-2007': mirrored({
    head: { x: 0.117, y: 0.106, z: 0, w: 0.022, h: 0.012 },
    tail: { x: -0.1272, y: 0.111, z: 0, w: 0.018, h: 0.008 },
    frontSignal: { x: 0.105, y: 0.098, z: -0.03, w: 0.008, h: 0.006 },
    rearSignal: { x: -0.121, y: 0.104, z: -0.026, w: 0.008, h: 0.006 },
    lampW: 0.022, lampH: 0.01, lampD: 0.004, signalW: 0.008,
    frontX: 0.14, rearX: -0.14, width: 0.114, length: 0.28,
    single: true,
  }),
  // Ridgeback 1200: one headlight in the cowl, a tail blade on the mudguard, signals on short stalks.
  'ridgeback-1200': mirrored({
    head: { x: 0.0806, y: 0.1056, z: 0, w: 0.0175, h: 0.012 },
    tail: { x: -0.1375, y: 0.0637, z: 0, w: 0.0125, h: 0.004 },
    frontSignal: { x: 0.0655, y: 0.1028, z: -0.0199, w: 0.004, h: 0.004 },
    rearSignal: { x: -0.1245, y: 0.0682, z: -0.0187, w: 0.004, h: 0.004 },
    lampW: 0.0175, lampH: 0.012, lampD: 0.004, signalW: 0.004,
    frontX: 0.14, rearX: -0.14, width: 0.134, length: 0.28,
    single: true,
  }),
  // Longhaul 121: one wide headlight under the beak, upright tail lamps beside the plate, signals on the fork legs.
  'longhaul-121': mirrored({
    head: { x: 0.1105, y: 0.1103, z: 0, w: 0.073, h: 0.0127 },
    tail: { x: -0.1267, y: 0.0537, z: -0.0183, w: 0.0028, h: 0.023 },
    frontSignal: { x: 0.0884, y: 0.0753, z: -0.0126, w: 0.0034, h: 0.0084 },
    rearSignal: { x: -0.1267, y: 0.0537, z: -0.0154, w: 0.0016, h: 0.0168 },
    lampW: 0.0175, lampH: 0.012, lampD: 0.004, signalW: 0.0034,
    frontX: 0.14, rearX: -0.14, width: 0.109, length: 0.28,
    single: 'head',
  }),
  // Articulated DAF XF: headlights on the tractor cab; tail & rear signals in trailerPivot space so they bend with the trailer.
  'daf-xf-2013': mirrored({
    head: { x: 0.1765, y: 0.05, z: -0.06, w: 0.03, h: 0.012 },
    tail: { x: -0.7229, y: -0.024, z: -0.054, w: 0.025, h: 0.009 },
    frontSignal: { x: 0.1765, y: 0.05, z: -0.08, w: 0.012, h: 0.012 },
    rearSignal: { x: -0.7229, y: -0.024, z: -0.076, w: 0.012, h: 0.009 },
    lampW: 0.03, lampH: 0.012, lampD: 0.005, signalW: 0.012,
    frontX: 0.177, rearX: -0.726, width: 0.182, length: 1,
  }),
};

/** A layout from the left-hand lamps, mirrored for the right. */
function mirrored(o: {
  head: Spot; tail: Spot; frontSignal: Spot; rearSignal: Spot;
  lampW: number; lampH: number; lampD: number; signalW: number;
  frontX: number; rearX: number; width: number; length: number;
  /** One head and tail lamp on the middle, as on a motorbike; 'head' for one headlight with a pair of tail lamps. */
  single?: boolean | 'head';
  /** The model's size now over its size when these were measured. */
  scale?: number;
}): Layout {
  if (o.scale !== undefined) {
    const { scale: k, ...rest } = o;
    const spot = (s: Spot): Spot => ({ x: s.x * k, y: s.y * k, z: s.z * k, w: s.w && s.w * k, h: s.h && s.h * k });
    return mirrored({
      ...rest, head: spot(o.head), tail: spot(o.tail), frontSignal: spot(o.frontSignal), rearSignal: spot(o.rearSignal),
      lampW: o.lampW * k, lampH: o.lampH * k, lampD: o.lampD * k, signalW: o.signalW * k,
      frontX: o.frontX * k, rearX: o.rearX * k, width: o.width * k, length: o.length * k,
    });
  }
  return {
    head: o.single ? [o.head] : [o.head, right(o.head)],
    tail: o.single === true ? [o.tail] : [o.tail, right(o.tail)],
    frontLeft: o.frontSignal, frontRight: right(o.frontSignal),
    rearLeft: o.rearSignal, rearRight: right(o.rearSignal),
    lampW: o.lampW, lampH: o.lampH, lampD: o.lampD, signalW: o.signalW,
    groundY: 0.002, frontX: o.frontX, rearX: o.rearX, width: o.width, length: o.length,
  };
}

/** What a vehicle's body is made of right now: it changes when a loaded model replaces a stand-in. */
function bodyOf(mesh: THREE.Object3D): string {
  let body = mesh.name;
  for (const child of mesh.children) body += `/${child.id}`;
  return body;
}

/**
 * Head, tail, brake and turn-signal lamps for road vehicles. Tail, brake and
 * turn-signal lamps work day and night; headlights come on at night (and by
 * day if `dayHeadlights` is set). They are drawn for all of
 * them at once: the glass of the model's own lamps
 * (see LampLenses.ts), plus pools of light on the road ahead at night. Ordinary cars are drawn in shared batches, so lamps
 * cannot live on the models themselves.
 */
export class CarLights {
  /** Headlights on by day too (they are always on at night), for every town's traffic. */
  static dayHeadlights = false;

  /** Lit lamps: one pool for each model's lens, by its geometry. */
  private lit = new Map<THREE.BufferGeometry, Pool>();
  private panes = { head: paneGeometry(1), tail: paneGeometry(-1), front: paneGeometry(1), rear: paneGeometry(-1) };
  private signalGlass = lensMaterial('signal');
  private glass = { head: lensMaterial('head'), tail: lensMaterial('tail'), front: this.signalGlass, rear: this.signalGlass };
  private beams: Pool;
  private wagonLamps: Pool;
  private wagonGlows: Pool;
  private night = 0;
  private nightTarget = 0;
  private last = 0;
  private blinkOn = false;
  private sceneInverse = new THREE.Matrix4();
  private carMatrix = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private out = new THREE.Matrix4();
  private color = new THREE.Color();

  constructor(private scene: THREE.Object3D) {
    // A flat quad on the road starting at its near edge (x = 0) and reaching to x = 1.
    const beamGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
    const beamMaterial = new THREE.MeshBasicMaterial({
      map: beamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.beams = new Pool(scene, beamGeometry, beamMaterial, 'car-beams');
    this.beams.mesh.renderOrder = 2;

    // Small 3D warm lantern beside the driver's seat on big animal-drawn wagons, plus a soft pool on the road.
    const lanternGeometry = new THREE.BoxGeometry(1, 1.35, 1);
    const lanternMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.wagonLamps = new Pool(scene, lanternGeometry, lanternMaterial, 'wagon-lamps');

    const glowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const glowMaterial = new THREE.MeshBasicMaterial({
      map: lanternGlowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.wagonGlows = new Pool(scene, glowGeometry, glowMaterial, 'wagon-lamp-glows');
    this.wagonGlows.mesh.renderOrder = 2;
  }

  setNight(night: boolean): void {
    this.nightTarget = night ? 1 : 0;
  }

  /** Start a frame. Then add() each vehicle and end(). */
  begin(): void {
    const now = performance.now() / 1000;
    const dt = this.last ? Math.min(0.1, now - this.last) : 0;
    this.last = now;
    const step = dt / NIGHT_FADE_SECONDS;
    this.night = this.nightTarget > this.night ? Math.min(1, this.night + step) : Math.max(this.nightTarget, this.night - step);
    this.blinkOn = (now * BLINK_HZ) % 1 < 0.5;
    this.scene.updateWorldMatrix(true, false);
    this.sceneInverse.copy(this.scene.matrixWorld).invert();
    for (const pool of this.lit.values()) pool.begin();
    this.beams.begin();
    this.wagonLamps.begin();
    this.wagonGlows.begin();
  }

  /** Light one vehicle. `single` puts one head and tail lamp on the middle, as on a motorbike. */
  add(mesh: THREE.Object3D, state: LampState, single = false): void {
    if (!mesh.visible) return;
    const draft = draftOfMesh(mesh);
    if (draft) {
      // Animal-drawn vehicles never have car headlights, tail lights, brake lights, or turn signals.
      // Only big wagons/coaches carry a small warm driver's lantern at night.
      const night = this.night;
      if (night <= 0.01) return;
      const lamp = wagonLampOf(mesh, draft);
      if (!lamp) return;
      const ref = (lamp.articulated && mesh.getObjectByName('joint-cart')) || mesh;
      if (ref.parent) {
        ref.updateWorldMatrix(true, false);
        this.carMatrix.multiplyMatrices(this.sceneInverse, ref.matrixWorld);
      } else {
        ref.updateMatrix();
        this.carMatrix.copy(ref.matrix);
      }
      this.local.makeScale(lamp.size, lamp.size, lamp.size).setPosition(lamp.x, lamp.y, lamp.z);
      this.wagonLamps.push(this.out.multiplyMatrices(this.carMatrix, this.local), this.color.copy(WAGON_LANTERN).multiplyScalar(night));
      this.local.makeScale(lamp.glowDiameter, 1, lamp.glowDiameter).setPosition(lamp.x, lamp.groundY, lamp.z);
      this.wagonGlows.push(this.out.multiplyMatrices(this.carMatrix, this.local), this.color.copy(WAGON_LANTERN_GLOW).multiplyScalar(0.28 * night));
      return;
    }
    // Armoured tracked vehicles never receive the generic road-car lamps or ground beams.
    const vehicleId = String(mesh.userData.dlcVehicleId ?? mesh.userData.vehicleModel ?? '').split(':').pop();
    if (mesh.userData.hasLights === false || mesh.userData.vehicleGunRig || mesh.userData.vehicleWeapon === 'cannon'
      || vehicleId === 'military-vehicle' || vehicleId === 'sherman-tank' || vehicleId === 'abrams-tank' || vehicleId === 'half-track') return;
    if ((mesh.userData.isDlcVehicle || mesh.name.startsWith('dlc-service-') || mesh.name.startsWith('era-service-handcart-')) && !mesh.userData.hasLights) return;
    const night = this.night;
    const signalOn = this.blinkOn && (state.left || state.right);
    const layout = layoutOf(mesh, single);
    if (!layout) return;

    // Batched cars are out of the scene, so their own matrix is already in the scene's space.
    if (mesh.parent) {
      mesh.updateWorldMatrix(true, false);
      this.carMatrix.multiplyMatrices(this.sceneInverse, mesh.matrixWorld);
    } else {
      mesh.updateMatrix();
      this.carMatrix.copy(mesh.matrix);
    }

    this.groundY = layout.groundY;
    // Headlights: on at night, and by day only when chosen; the pool on the road only shows in the dark.
    const head = Math.max(night, CarLights.dayHeadlights ? DAY_HEADLIGHTS : 0);
    if (head > 0.01) {
      this.color.copy(HEAD).multiplyScalar(head);
      this.light('head', mesh, layout, layout.head, this.color);
    }
    if (night > 0.01) {
      this.beam(layout.frontX, Math.min(layout.length, LONGEST_BEAM) * 2.4, layout.width * 3.4, this.color.copy(BEAM).multiplyScalar(0.32 * night));
    }
    // Front turn signals stay on the tractor cab.
    if (signalOn) {
      if (state.left) this.light('front', mesh, layout, [layout.frontLeft], AMBER, 1, -1);
      if (state.right) this.light('front', mesh, layout, [layout.frontRight], AMBER, 1, 1);
    }
    // Articulated trailer: rear lamps, brake glow, and rear signals follow trailerPivot.
    const trailerPivot = mesh.userData.trailerPivot as THREE.Object3D | undefined;
    if (trailerPivot) {
      trailerPivot.updateWorldMatrix(true, false);
      if (mesh.parent) {
        this.carMatrix.multiplyMatrices(this.sceneInverse, trailerPivot.matrixWorld);
      } else {
        trailerPivot.updateMatrix();
        this.carMatrix.multiply(trailerPivot.matrix);
      }
      this.groundY = -trailerPivot.position.y + layout.groundY;
    }
    // Tail lamps day and night; brighter and a little larger on the brake.
    const grow = state.brake ? BRAKE_GROW : 1;
    this.color.copy(state.brake ? BRAKE : TAIL_RUNNING);
    this.light('tail', mesh, layout, layout.tail, this.color, grow);
    if (state.brake && night > 0.01) {
      this.beam(layout.rearX, -Math.min(layout.length, LONGEST_BEAM) * 0.7, layout.width * 2.6, this.color.copy(BRAKE_GLOW).multiplyScalar(0.3 * night));
    }
    if (signalOn) {
      if (state.left) this.light('rear', mesh, layout, [layout.rearLeft], AMBER, 1, -1);
      if (state.right) this.light('rear', mesh, layout, [layout.rearRight], AMBER, 1, 1);
    }
  }

  end(): void {
    for (const pool of this.lit.values()) pool.end();
    this.beams.end();
    this.wagonLamps.end();
    this.wagonGlows.end();
  }

  clear(): void {
    for (const pool of this.lit.values()) pool.dispose();
    this.beams.dispose();
    this.wagonLamps.dispose();
    this.wagonGlows.dispose();
  }

  private groundY = 0;

  /**
   * Lamps of one kind, on one `side` if given: the model's own glass, or plain panes at `spots`
   * (which `grow` enlarges) where it has none.
   */
  private light(kind: LampKind, mesh: THREE.Object3D, layout: Layout, spots: readonly Spot[], color: THREE.Color, grow = 1, side?: -1 | 1): void {
    const lens = lensOf(mesh, kind, side);
    if (lens) {
      this.litPool(lens, kind).push(this.carMatrix, color);
      return;
    }
    const width = side ? layout.signalW : layout.lampW;
    for (const s of spots) {
      this.local.makeScale(layout.lampD, (s.h ?? layout.lampH) * grow, (s.w ?? width) * grow).setPosition(s.x, s.y, s.z);
      this.litPool(this.panes[kind], kind).push(this.out.multiplyMatrices(this.carMatrix, this.local), color);
    }
  }

  private litPool(geometry: THREE.BufferGeometry, kind: LampKind): Pool {
    let pool = this.lit.get(geometry);
    if (!pool) {
      this.lit.set(geometry, pool = new Pool(this.scene, geometry, this.glass[kind], { head: 'car-headlights', tail: 'car-taillights', front: 'car-signals', rear: 'car-signals' }[kind]));
      // A signal is drawn over the lamp it shares.
      if (kind === 'front' || kind === 'rear') pool.mesh.renderOrder = 1;
    }
    return pool;
  }

  /** A pool of light on the road from `x`, reaching `length` (backwards when negative). */
  private beam(x: number, length: number, width: number, color: THREE.Color): void {
    this.local.makeScale(length, 1, width).setPosition(x, this.groundY, 0);
    this.beams.push(this.out.multiplyMatrices(this.carMatrix, this.local), color);
  }
}

/** One instanced mesh that grows as more is drawn with it. */
class Pool {
  mesh: THREE.InstancedMesh;
  private used = 0;

  constructor(private scene: THREE.Object3D, private geometry: THREE.BufferGeometry, private material: THREE.Material, private name: string) {
    this.mesh = this.create(FIRST_CAPACITY);
  }

  begin(): void {
    this.used = 0;
  }

  push(matrix: THREE.Matrix4, color: THREE.Color): void {
    if (this.used >= this.mesh.instanceMatrix.count) this.grow();
    this.mesh.setMatrixAt(this.used, matrix);
    this.mesh.setColorAt(this.used, color);
    this.used++;
  }

  end(): void {
    this.mesh.count = this.used;
    this.mesh.visible = this.used > 0;
    if (!this.used) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = this.create(FIRST_CAPACITY);
  }

  private create(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.name = this.name;
    mesh.renderOrder = this.mesh?.renderOrder ?? 0;
    mesh.count = 0;
    mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }

  private grow(): void {
    const old = this.mesh;
    const mesh = this.create(old.instanceMatrix.count * 2);
    mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    mesh.instanceColor!.array.set(old.instanceColor!.array);
    this.scene.remove(old);
    old.dispose();
    this.mesh = mesh;
  }
}

/** A vehicle's own meshes, without its shadow or whoever is riding on it. */
function bodyParts(mesh: THREE.Object3D): THREE.Mesh[] {
  const parts: THREE.Mesh[] = [];
  mesh.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o.name === 'contact-shadow' || !o.visible) return;
    for (let p = o.parent; p && p !== mesh; p = p.parent) if (p.name === 'player-figure') return;
    parts.push(o);
  });
  return parts;
}

/**
 * The glass of one kind of lamp on this vehicle's model, on one `side` (-1 left, 1 right) or both, if it is
 * known where that is and the model has loaded. An articulated truck's rear lamps are in the space of its trailer's pivot.
 */
export function lensOf(mesh: THREE.Object3D, kind: LampKind, side?: -1 | 1): THREE.BufferGeometry | null {
  const spec = LENSES[kind][mesh.name];
  if (!spec) return null;
  const key = `${kind}:${side ?? ''}:${mesh.name}`;
  const known = lenses.get(key);
  if (known) return known;
  const body = bodyOf(mesh);
  const missing = lensless.get(mesh);
  if (missing?.get(key) === body) return null;
  const front = kind === 'head' || kind === 'front';
  const root = (!front && mesh.userData.trailerPivot as THREE.Object3D | undefined) || mesh;
  const lens = lensGeometry(root, bodyParts(root), spec, front ? 1 : -1, side);
  if (lens) lenses.set(key, lens);
  else if (missing) missing.set(key, body);
  else lensless.set(mesh, new Map([[key, body]]));
  return lens;
}

/** Where the lamps go on this vehicle, shared by every vehicle of its model. */
export function layoutOf(mesh: THREE.Object3D, single: boolean): Layout | null {
  const body = bodyOf(mesh);
  const known = meshLayouts.get(mesh);
  if (known?.body === body) return known.layout;
  const placed = MODEL_LAMPS[mesh.name];
  if (placed) {
    meshLayouts.set(mesh, { layout: placed, body });
    return placed;
  }
  const parts = bodyParts(mesh);
  if (!parts.length) return null;
  let key = parts[0].geometry;
  for (const part of parts) if (part.geometry.attributes.position.count > key.attributes.position.count) key = part.geometry;
  let layout = layouts.get(key);
  if (!layout) {
    layout = measure(mesh, parts, single);
    layouts.set(key, layout);
  }
  meshLayouts.set(mesh, { layout, body });
  return layout;
}

/** Fits lamps to the body: each sits on the outermost surface at its height and side. */
function measure(mesh: THREE.Object3D, parts: THREE.Mesh[], single: boolean): Layout {
  mesh.updateMatrixWorld(true);
  const inverse = mesh.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const points: number[] = [];
  const box = new THREE.Box3();
  for (const part of parts) {
    relative.multiplyMatrices(inverse, part.matrixWorld);
    const position = part.geometry.attributes.position;
    // Plenty of points to find the body's outline without reading every vertex of a detailed model.
    const stride = Math.max(1, Math.floor(position.count / 4000));
    for (let i = 0; i < position.count; i += stride) {
      v.fromBufferAttribute(position, i).applyMatrix4(relative);
      points.push(v.x, v.y, v.z);
      box.expandByPoint(v);
    }
  }
  const length = box.max.x - box.min.x;
  const height = box.max.y - box.min.y;
  const width = box.max.z - box.min.z;
  const midZ = (box.max.z + box.min.z) / 2;
  const lampD = Math.max(0.004, length * 0.012);

  /** The outermost surface at the front (dir 1) or back (dir -1) around a height and side. */
  const surface = (dir: 1 | -1, y: number, z: number): number => {
    const dy = height * 0.08, dz = width * 0.1;
    let best = dir > 0 ? -Infinity : Infinity;
    for (let i = 0; i < points.length; i += 3) {
      if (Math.abs(points[i + 1] - y) > dy || Math.abs(points[i + 2] - z) > dz) continue;
      best = dir > 0 ? Math.max(best, points[i]) : Math.min(best, points[i]);
    }
    // Centred on the surface: half in the body, half out, so the lamp face shows.
    return Number.isFinite(best) ? best : dir > 0 ? box.max.x : box.min.x;
  };
  const spot = (dir: 1 | -1, y: number, z: number): Spot => ({ x: surface(dir, y, z), y, z });

  const headY = box.min.y + Math.min(height * (single ? 0.55 : 0.38), single ? height : width * 0.4);
  const tailY = box.min.y + Math.min(height * (single ? 0.5 : 0.45), single ? height : width * 0.5);
  const lampSide = single ? 0 : width * 0.3;
  const signalSide = single ? width * 0.35 : width * 0.44;
  const pairs = (dir: 1 | -1, y: number): Spot[] => single
    ? [spot(dir, y, midZ)]
    : [spot(dir, y, midZ - lampSide), spot(dir, y, midZ + lampSide)];

  return {
    head: pairs(1, headY),
    tail: pairs(-1, tailY),
    frontLeft: spot(1, headY, midZ - signalSide),
    frontRight: spot(1, headY, midZ + signalSide),
    rearLeft: spot(-1, tailY, midZ - signalSide),
    rearRight: spot(-1, tailY, midZ + signalSide),
    lampW: width * (single ? 0.22 : 0.17),
    lampH: Math.max(width * 0.08, height * 0.045),
    lampD,
    signalW: width * (single ? 0.12 : 0.09),
    groundY: box.min.y + height * 0.015,
    frontX: box.max.x,
    rearX: box.min.x,
    width,
    length,
  };
}

/**
 * A pair of lamps' light on the road, as seen from above: two soft beams that
 * start short of the bumper, spread and run together, and fade out before
 * every edge. The u axis runs away from the car.
 */
function beamTexture(): THREE.DataTexture {
  const W = 128, H = 64;
  const data = new Uint8Array(W * H * 4);
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const u = i / (W - 1), across = j / (H - 1) - 0.5;
      const apart = 0.09, spread = 0.065 + 0.24 * u;
      const lobe = (middle: number) => Math.exp(-(((across - middle) / spread) ** 2));
      const along = smooth(0, 0.24, u) * Math.pow(1 - u, 1.5) * 1.4;
      // A little brighter where the beams overlap.
      const a = Math.min(1, along * Math.max(lobe(-apart), lobe(apart), 0.72 * (lobe(-apart) + lobe(apart)))) * (1 - smooth(0.22, 0.5, Math.abs(across)));
      const k = (j * W + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(255 * a);
    }
  }
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const DRAFT_ANIMAL_NODE = /^(draft-gait|joint-horse|draft-horse|draft-ox|draft-animal)/;

function isUnderDraftAnimal(node: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = node; p && p !== root; p = p.parent) {
    if (DRAFT_ANIMAL_NODE.test(p.name)) return true;
  }
  return false;
}

/**
 * Where a big animal-drawn wagon's small driver's lantern sits, or null for small carts,
 * chariots, and buggies. Measured from the wagon body (excluding the draft animal and low
 * shafts) so the lamp hangs beside the driver's seat rather than on the horse.
 */
export function wagonLampOf(mesh: THREE.Object3D, draft: DraftSpec): WagonLampLayout | null {
  if (draft.build === 'light') return null;
  const body = bodyOf(mesh);
  const known = wagonLampLayouts.get(mesh);
  if (known?.body === body) return known.layout;

  const parts = bodyParts(mesh);
  if (!parts.length) return null;

  mesh.updateMatrixWorld(true);
  const meshInverse = mesh.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4();
  const v = new THREE.Vector3();

  const fullBox = new THREE.Box3();
  for (const part of parts) {
    relative.multiplyMatrices(meshInverse, part.matrixWorld);
    const pos = part.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(pos.count / 1000));
    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i).applyMatrix4(relative);
      fullBox.expandByPoint(v);
    }
  }
  const fullLength = fullBox.max.x - fullBox.min.x;
  const dlcId = mesh.userData.dlcVehicleId as string | undefined;
  const specLength = dlcId ? getDLCVehicleSpecById(dlcId)?.lengthMeters : undefined;
  const worldScaleX = new THREE.Vector3().setFromMatrixScale(mesh.matrixWorld).x;
  const lengthMeters = specLength ?? (fullLength * worldScaleX) / UNITS_PER_METRE;
  if (lengthMeters < BIG_WAGON_MIN_METRES) {
    wagonLampLayouts.set(mesh, { layout: null, body });
    return null;
  }

  const wagonParts = parts.filter(part => !isUnderDraftAnimal(part, mesh));
  const hasSeparateAnimal = wagonParts.length > 0 && wagonParts.length < parts.length;
  const cart = mesh.getObjectByName('joint-cart');
  const ref = cart ?? mesh;
  const refInverse = ref === mesh ? meshInverse : ref.matrixWorld.clone().invert();
  const refParts = hasSeparateAnimal ? wagonParts : parts;

  const refBox = new THREE.Box3();
  const points: number[] = [];
  for (const part of refParts) {
    relative.multiplyMatrices(refInverse, part.matrixWorld);
    const pos = part.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(pos.count / 2000));
    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i).applyMatrix4(relative);
      points.push(v.x, v.y, v.z);
      refBox.expandByPoint(v);
    }
  }

  const height = refBox.max.y - refBox.min.y;
  const width = refBox.max.z - refBox.min.z;
  const midZ = (refBox.max.z + refBox.min.z) / 2;

  let driverX: number;
  if (hasSeparateAnimal) {
    // Exclude low front shafts/tongue to find the front face of the wagon body / driver box.
    const minBodyY = refBox.min.y + height * 0.42;
    let bodyFrontX = -Infinity;
    for (let i = 0; i < points.length; i += 3) {
      if (points[i + 1] >= minBodyY && points[i] > bodyFrontX) bodyFrontX = points[i];
    }
    driverX = (Number.isFinite(bodyFrontX) ? bodyFrontX : refBox.max.x) - width * 0.08;
  } else {
    // Single-mesh wagon + horses: horses occupy the front half, driver sits at the wagon front.
    driverX = refBox.min.x + (refBox.max.x - refBox.min.x) * 0.48;
  }

  const layout: WagonLampLayout = {
    x: driverX,
    y: refBox.min.y + height * 0.62,
    z: midZ - width * 0.42,
    size: Math.max(0.01, Math.min(width * 0.085, height * 0.065)),
    groundY: refBox.min.y + height * 0.015,
    glowDiameter: width * 2.2,
    articulated: Boolean(cart),
  };
  wagonLampLayouts.set(mesh, { layout, body });
  return layout;
}

/** Soft circular warm pool of candlelight on the road beside a big wagon's driver seat. */
function lanternGlowTexture(): THREE.DataTexture {
  const N = 64;
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = (i / (N - 1)) * 2 - 1;
      const v = (j / (N - 1)) * 2 - 1;
      const r = Math.hypot(u, v);
      const a = r >= 1 ? 0 : Math.pow(1 - r, 2.2);
      const k = (j * N + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(255 * a);
    }
  }
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
