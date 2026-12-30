/**
 * How each swimming stroke moves the body, as directions for the limbs at a point in the arm cycle.
 * Directions are in the body's own frame whichever way it lies: +X the way the chest faces, +Y to the
 * head, +Z out to the side the limb is on. They need not be unit length.
 */
export const SWIM_STYLES = ['tread', 'breast', 'crawl', 'butterfly', 'back', 'dolphin', 'fins'] as const;
export type SwimStyle = typeof SWIM_STYLES[number];

export type Way = [number, number, number];
/** The upper and lower part of a limb, and for a leg the foot. */
export interface LimbWays { upper: Way; lower: Way; foot: Way }

export interface SwimPoseFrame {
  /** Tip of the body from upright in radians: positive on the front, negative on the back. */
  pitch: number;
  /** Roll about the way it swims, positive with the right side down. */
  roll: number;
  /** Lift of the body over a cycle, in body heights. */
  heave: number;
  /** Which way the lower back, upper back and neck point, by how far they lean to the chest side. */
  spine: number;
  chest: number;
  neck: number;
  /** Turn of the face to the right, in radians, for a breath to the side. */
  headTurn: number;
  /** Left, then right. */
  arms: [LimbWays, LimbWays];
  legs: [LimbWays, LimbWays];
}

const TAU = Math.PI * 2;
const FOOT: Way = [-.12, -1, 0];
const wrap = (t: number) => ((t % 1) + 1) % 1;
/** A smooth bump of 1 at `centre`, down to 0 `half` a cycle either side of it. */
const bump = (t: number, centre: number, half: number) => {
  const d = Math.abs(wrap(t - centre + .5) - .5);
  return d >= half ? 0 : (1 + Math.cos(Math.PI * d / half)) / 2;
};

/** A key: where in the cycle, then the upper and the lower limb's ways. */
type Key = readonly [number, ...number[]];

/** Runs smoothly through keys round the cycle and back into the first. */
function along(keys: readonly Key[], at: number): number[] {
  const t = wrap(at), n = keys.length;
  let i = n - 1;
  while (i > 0 && keys[i][0] > t) i--;
  const key = (k: number) => keys[(k + n) % n];
  const a = key(i), b = key(i + 1);
  const span = wrap(b[0] - a[0]) || 1, u = wrap(t - a[0]) / span;
  const before = wrap(a[0] - key(i - 1)[0]) || 1, after = wrap(key(i + 2)[0] - b[0]) || 1;
  const u2 = u * u, u3 = u2 * u;
  return a.slice(1).map((from, j) => {
    const to = b[j + 1];
    const slopeA = (to - key(i - 1)[j + 1]) / (before + span) * span;
    const slopeB = (key(i + 2)[j + 1] - from) / (span + after) * span;
    return (2 * u3 - 3 * u2 + 1) * from + (u3 - 2 * u2 + u) * slopeA + (3 * u2 - 2 * u3) * to + (u3 - u2) * slopeB;
  });
}
const limb = (v: number[], foot: Way = FOOT): LimbWays => ({ upper: [v[0], v[1], v[2]], lower: [v[3], v[4], v[5]], foot });

/** Entry ahead, catch with the elbow high, pull under the body, out by the hip, elbow-first back over the water. */
const CRAWL_ARM: Key[] = [
  [0, .15, 1, .12, .1, 1, -.02],
  [.15, .35, 1, .15, .5, .9, 0],
  [.3, .55, .6, .5, 1, .15, -.15],
  [.45, .5, -.1, .6, 1, -.4, -.35],
  [.6, .1, -.9, .3, .35, -1, .05],
  [.67, -.35, -.85, .35, 0, -1, .25],
  [.8, -.7, -.05, .75, .3, .05, .8],
  [.91, -.3, .75, .5, .3, .9, .2],
];
/** Hands glide out ahead, sweep wide, round under the chin and shoot forward again. */
const BREAST_ARM: Key[] = [
  [0, .06, 1, 0, .06, 1, -.4],
  [.2, .08, 1, .03, .1, 1, -.32],
  [.32, .15, .9, .5, .2, .9, .45],
  [.45, .3, .35, .9, .8, .5, .1],
  [.55, .45, -.35, .5, .9, .35, -.55],
  [.65, .75, -.1, .18, .6, .8, -.25],
  [.8, .5, .85, .05, .3, 1, -.35],
];
/** Heels drawn up as the hands come in, feet turned out, then whipped round together. */
const BREAST_LEG: Key[] = [
  [0, 0, -1, .04, -.04, -1, 0],
  [.3, 0, -1, .04, -.04, -1, 0],
  [.52, .08, -1, .12, -.2, -1, .02],
  [.66, .55, -.85, .5, -.95, .2, .1],
  [.76, .6, -.75, .65, -.7, -.35, .6],
  [.86, .25, -1, .5, -.2, -1, .3],
  [.94, .04, -1, .14, -.06, -1, .02],
];
/** Both arms at once: in at the shoulders, a deep pull to the hips, and flung wide back over the water. */
const FLY_ARM: Key[] = [
  [0, .1, 1, .28, .05, 1, .05],
  [.15, .3, 1, .4, .4, .9, .1],
  [.3, .5, .45, .7, 1, .1, -.2],
  [.45, .45, -.3, .6, .9, -.5, -.5],
  [.58, .05, -1, .35, .2, -1, .2],
  [.68, -.35, -.7, .6, -.2, -.8, .6],
  [.8, -.35, .1, 1, -.15, .15, 1],
  [.91, -.1, .8, .65, 0, .9, .45],
];
/** Lying on the back: a straight arm up past the face, in behind the head, and a bent-elbow pull at the side. */
const BACK_ARM: Key[] = [
  [0, -.05, 1, .15, -.1, 1, .1],
  [.15, -.3, .75, .65, -.2, .85, .6],
  [.3, -.35, -.1, .95, .1, .7, .75],
  [.42, -.25, -.85, .5, 0, -.45, .7],
  [.52, -.1, -1, .16, -.05, -1, .06],
  [.65, .7, -.75, .12, .7, -.75, .04],
  [.77, 1, .05, .1, 1, .05, .03],
  [.9, .6, .85, .14, .6, .85, .08],
];

/** A leg of the quick alternating kick from the hip, `beats` to a cycle; the knee only gives backwards. */
function flutter(t: number, side: number, beats: number, size: number): LimbWays {
  const k = TAU * beats * t + (side > 0 ? Math.PI : 0);
  return { upper: [size * Math.sin(k), -1, .05], lower: [size * (.9 * Math.sin(k - .9) - .55), -1, .02], foot: [size * .6 * Math.sin(k - 1.6) - .15, -1, 0] };
}
/** Both legs together, whipped from the hips, twice to a cycle. */
function whip(t: number, size: number, beats = 2): LimbWays {
  const k = TAU * beats * t;
  return { upper: [size * Math.cos(k), -1, .04], lower: [size * (1.1 * Math.cos(k - 1) - .8), -1, 0], foot: [size * Math.cos(k - 1.7) - .15, -1, 0] };
}

/** The pose of one stroke `t` arm cycles in. */
export function strokePose(style: SwimStyle, t: number): SwimPoseFrame {
  switch (style) {
    case 'crawl': {
      const right = t + .5, breath = bump(right, .78, .2);
      return {
        pitch: 1.48, roll: -.55 * Math.cos(TAU * (right - .8)), heave: .008 * Math.cos(TAU * 2 * t),
        spine: 0, chest: -.05, neck: -.12, headTurn: breath * .95,
        arms: [limb(along(CRAWL_ARM, t)), limb(along(CRAWL_ARM, right))],
        legs: [flutter(t, -1, 3, .2), flutter(t, 1, 3, .2)],
      };
    }
    case 'breast': {
      const lift = bump(t, .56, .26), turned = bump(t, .76, .12);
      const arm = limb(along(BREAST_ARM, t)), leg = limb(along(BREAST_LEG, t), [-.12 + .3 * turned, -1 + .7 * turned, turned]);
      return {
        pitch: 1.46 - .34 * lift, roll: 0, heave: .035 * lift - .012,
        spine: -.1 * lift, chest: -.05 - .2 * lift, neck: .12 - .75 * lift, headTurn: 0, arms: [arm, arm], legs: [leg, leg],
      };
    }
    case 'butterfly': {
      const lift = bump(t, .66, .24), wave = Math.cos(TAU * (t - .08));
      const arm = limb(along(FLY_ARM, t)), leg = whip(t, .3);
      return {
        pitch: 1.52 + .12 * wave - .22 * lift, roll: 0, heave: .05 * lift - .02,
        spine: .12 * wave, chest: .1 * wave - .15 * lift, neck: .2 - .75 * lift, headTurn: 0, arms: [arm, arm], legs: [leg, leg],
      };
    }
    case 'back': {
      const right = t + .5;
      return {
        pitch: -1.42, roll: -.45 * Math.cos(TAU * (right - .77)), heave: .006 * Math.cos(TAU * 2 * t),
        spine: .03, chest: .08, neck: .22, headTurn: 0,
        arms: [limb(along(BACK_ARM, t)), limb(along(BACK_ARM, right))],
        legs: [flutter(t, -1, 3, .2), flutter(t, 1, 3, .2)],
      };
    }
    case 'dolphin': {
      const wave = Math.cos(TAU * t), leg = whip(t, .34, 1);
      const arm: LimbWays = { upper: [.02 - .08 * wave, 1, 0], lower: [-.08 * wave, 1, -.5], foot: FOOT };
      return {
        pitch: 1.5 + .12 * wave, roll: 0, heave: .02 * Math.sin(TAU * t),
        spine: .2 * wave, chest: .14 * Math.cos(TAU * t + .8), neck: .06, headTurn: 0, arms: [arm, arm], legs: [leg, leg],
      };
    }
    case 'fins': {
      const drift = .05 * Math.sin(TAU * t);
      const arm: LimbWays = { upper: [.12 + drift, -1, .3], lower: [.25 + drift, -1, .05], foot: FOOT };
      return {
        pitch: 1.42, roll: .06 * Math.sin(TAU * t), heave: 0, spine: 0, chest: -.08, neck: -.45, headTurn: 0,
        arms: [arm, arm], legs: [flutter(t, -1, 1, .38), flutter(t, 1, 1, .38)],
      };
    }
    default: {
      // Upright: the hands scull out and in just under the surface, the legs take turns cycling under.
      const scull = Math.sin(TAU * t);
      const arm: LimbWays = { upper: [.35 + .25 * scull, -.35, .85], lower: [.75 + .3 * scull, -.15, .45], foot: FOOT };
      const leg = (side: number): LimbWays => {
        const k = TAU * t + (side > 0 ? Math.PI : 0);
        return { upper: [.45 + .2 * Math.sin(k), -1, .35], lower: [-.3 + .2 * Math.cos(k), -1, .2], foot: [1, -.1, 0] };
      };
      return {
        pitch: .25, roll: 0, heave: .015 * scull, spine: 0, chest: .05, neck: .1, headTurn: 0,
        arms: [arm, arm], legs: [leg(-1), leg(1)],
      };
    }
  }
}

export type StrokeWeights = Record<SwimStyle, number>;

/** Mixes the strokes by weight, so changing from one to another passes through in-between poses. */
export function blendStrokes(weights: StrokeWeights, t: number): SwimPoseFrame {
  const none = (): LimbWays => ({ upper: [0, 0, 0], lower: [0, 0, 0], foot: [0, 0, 0] });
  const out: SwimPoseFrame = {
    pitch: 0, roll: 0, heave: 0, spine: 0, chest: 0, neck: 0, headTurn: 0, arms: [none(), none()], legs: [none(), none()],
  };
  const total = SWIM_STYLES.reduce((sum, style) => sum + weights[style], 0) || 1;
  let most = 0;
  for (const style of SWIM_STYLES) {
    const w = weights[style] / total;
    if (w < 1e-4) continue;
    most = Math.max(most, w);
    const pose = strokePose(style, t);
    for (const key of ['pitch', 'roll', 'heave', 'spine', 'chest', 'neck', 'headTurn'] as const) out[key] += pose[key] * w;
    for (const limbs of ['arms', 'legs'] as const) for (const side of [0, 1]) for (const part of ['upper', 'lower', 'foot'] as const) {
      const way = pose[limbs][side][part], length = Math.hypot(...way);
      for (let i = 0; i < 3; i++) out[limbs][side][part][i] += way[i] / length * w;
    }
  }
  // An arm above the head in one stroke and by the hip in the other goes round by the side, not through the body.
  const between = 1 - most;
  for (const arm of out.arms) { arm.upper[2] += between * .6; arm.lower[2] += between * .4; }
  return out;
}
