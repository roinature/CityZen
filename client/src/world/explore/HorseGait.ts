/**
 * How a horse moves its legs, in the livestock model's own units (one unit is about a body length).
 * Everything here is a plain function of speed and phase, so hooves stay where they are set down.
 */

/** The legs in the order their footfalls are listed: left hind, left fore, right hind, right fore. */
export const LEGS = ['LH', 'LF', 'RH', 'RF'] as const;
export type Leg = typeof LEGS[number];

/** Speeds the gaits are ridden at, in cells per second. A walker strolls at 0.19 and runs at 0.55. */
export const HORSE_SPEED = { back: 0.1, walk: 0.2, trot: 0.42, canter: 0.75, gallop: 1.25 } as const;
export const GAIT_NAMES = ['walk', 'trot', 'canter', 'gallop'] as const;
export type HorseGaitName = 'stand' | 'back' | typeof GAIT_NAMES[number];

export interface GaitShape {
  /** When in the stride each leg comes down, by LEGS. */
  falls: readonly [number, number, number, number];
  /** Share of the stride a hoof is on the ground. */
  duty: number;
  /** How high the hooves are carried. */
  lift: number;
  /** Rise and fall of the body twice a stride, once a stride, and its rocking once a stride (radians). */
  bob2: number; bob1: number; rock: number;
  /** Rolling from side to side once a stride (radians). */
  sway?: number;
}

const SHAPES: readonly GaitShape[] = [
  // Four even beats, never fewer than two feet down.
  { falls: [0, 0.25, 0.5, 0.75], duty: 0.6, lift: 0.05, bob2: 0.006, bob1: 0, rock: 0 },
  // Diagonal pairs, with a moment in the air between them.
  { falls: [0, 0.5, 0.5, 1], duty: 0.42, lift: 0.09, bob2: 0.02, bob1: 0, rock: 0 },
  // Three beats: a hind, the other hind with its opposite fore, then the leading fore.
  { falls: [0, 0.33, 0.33, 0.62], duty: 0.31, lift: 0.12, bob2: 0, bob1: 0.028, rock: 0.075 },
  // Four quick beats, then all four feet off the ground.
  { falls: [0, 0.42, 0.12, 0.56], duty: 0.2, lift: 0.16, bob2: 0, bob1: 0.03, rock: 0.055 },
];
/** A camel has no trot: it paces, both legs of a side together, and sways from one side to the other. */
export const CAMEL_SHAPES: readonly GaitShape[] = [
  { falls: [0, 0.18, 0.5, 0.68], duty: 0.62, lift: 0.045, bob2: 0.006, bob1: 0, rock: 0.012, sway: 0.03 },
  { falls: [0, 0.06, 0.5, 0.56], duty: 0.46, lift: 0.07, bob2: 0.014, bob1: 0, rock: 0.015, sway: 0.055 },
  { ...SHAPES[2], sway: 0.02 },
  SHAPES[3],
];
/** Speeds between which one gait gives way to the next. */
const CHANGES = [[0.26, 0.32], [0.5, 0.6], [0.92, 1.06]] as const;
/** Ground covered in a stride at a speed (cells per second), in model units. */
const STRIDES = [[0, 0.5], [HORSE_SPEED.walk, 0.7], [HORSE_SPEED.trot, 1.15], [HORSE_SPEED.canter, 1.75], [HORSE_SPEED.gallop, 2.7]] as const;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where a speed falls among the gaits: 0 a walk to 3 a gallop, in between while changing. */
export function gaitIndex(speed: number): number {
  const v = Math.abs(speed);
  return CHANGES.reduce((index, [from, to]) => index + smooth(from, to, v), 0);
}

export function gaitName(speed: number): HorseGaitName {
  if (Math.abs(speed) < 0.012) return 'stand';
  return speed < 0 ? 'back' : GAIT_NAMES[Math.round(gaitIndex(speed))];
}

/** Ground covered in one stride at this speed, in model units. */
export function strideAt(speed: number): number {
  const v = Math.abs(speed);
  for (let i = 1; i < STRIDES.length; i++) {
    const [v0, s0] = STRIDES[i - 1], [v1, s1] = STRIDES[i];
    if (v <= v1) return mix(s0, s1, (v - v0) / (v1 - v0));
  }
  return STRIDES[STRIDES.length - 1][1];
}

export function gaitAt(speed: number, shapes: readonly GaitShape[] = SHAPES): GaitShape {
  const index = gaitIndex(speed);
  const i = Math.min(shapes.length - 2, Math.floor(index)), t = index - i;
  const a = shapes[i], b = shapes[i + 1];
  // Footfalls go the short way round the stride from one gait to the next.
  const fall = (k: number) => a.falls[k] + (((b.falls[k] - a.falls[k]) % 1 + 1.5) % 1 - 0.5) * t;
  return {
    falls: [fall(0), fall(1), fall(2), fall(3)],
    duty: mix(a.duty, b.duty, t), lift: mix(a.lift, b.lift, t),
    bob2: mix(a.bob2, b.bob2, t), bob1: mix(a.bob1, b.bob1, t), rock: mix(a.rock, b.rock, t),
    sway: mix(a.sway ?? 0, b.sway ?? 0, t),
  };
}

export interface HoofPlace {
  /** Ahead of where the leg hangs, and above the ground. */
  x: number; y: number;
  /** How far the hoof is folded back, in radians: 0 flat on the ground. */
  fold: number;
  down: boolean;
}

/** Where a hoof is at `phase` of the stride (in strides). On the ground it travels back exactly as fast as the horse goes on. */
export function hoofAt(gait: GaitShape, leg: number, phase: number, stride: number, out: HoofPlace): HoofPlace {
  const p = ((phase - gait.falls[leg]) % 1 + 1) % 1;
  const reach = stride * gait.duty;
  if (p < gait.duty) {
    const t = p / gait.duty;
    out.x = reach * (0.5 - t);
    out.y = 0;
    // The heel comes up first as the leg trails.
    out.fold = 0.5 * smooth(0.65, 1, t);
    out.down = true;
    return out;
  }
  const t = (p - gait.duty) / (1 - gait.duty);
  out.x = reach * (smooth(0, 1, t) - 0.5);
  out.y = gait.lift * Math.sin(Math.PI * t ** 0.8);
  out.fold = 0.5 * (1 - smooth(0, 0.5, t)) + 0.9 * Math.sin(Math.PI * Math.min(1, t * 1.25));
  out.down = false;
  return out;
}

/**
 * The legs that come down between two moments of the stride, each with how far ahead of where it hangs it lands.
 * Backing up, a hoof lands where going forward it would lift.
 */
export function hoofLandings(gait: GaitShape, from: number, to: number, stride: number): Array<{ leg: number; ahead: number }> {
  const back = to < from, ahead = stride * gait.duty / 2;
  return gait.falls.flatMap((fall, leg) => {
    const at = back ? fall + gait.duty : fall;
    return Math.floor(to - at) !== Math.floor(from - at) ? [{ leg, ahead: back ? -ahead : ahead }] : [];
  });
}

/** Hooves that have come down between two moments of the stride. */
export function hoofbeats(gait: GaitShape, from: number, to: number): number {
  let beats = 0;
  for (const fall of gait.falls) beats += Math.abs(Math.floor(to - fall) - Math.floor(from - fall));
  return beats;
}
