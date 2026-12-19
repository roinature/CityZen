/** Share of full width and height the scene may be drawn at, from best to fastest. */
const STEPS = [1, 0.85, 0.7, 0.6, 0.5];
/**
 * Slower than this, in seconds per frame, the resolution drops. Close to the 60 a second
 * of most screens: an average of 50 is one frame in five shown twice as long, which makes
 * everything that moves stutter.
 */
const TOO_SLOW = 1 / 54;
/** Faster than this, there may be room to raise it again. */
const FAST_ENOUGH = 1 / 57;
/** Each judgement is made over at least this long and this many frames. */
const WINDOW_SECONDS = 1.5;
const WINDOW_FRAMES = 8;
/** Left out of the judgement: the frames just after a change, and at the start while models load. */
const SETTLE_SECONDS = 0.5;
const START_SECONDS = 5;
/** A longer gap than this is a hidden tab or a closed screen, not a slow frame. */
const GAP_SECONDS = 1;
/** The least that going all the way down must save to be worth the softer picture. */
const WORTHWHILE = 0.15;
/** How long to stay at full resolution after finding that lowering it does not help. */
const GIVE_UP_SECONDS = 60;
/** How long before checking again that the lowest resolution helps; doubled each time it proves to. */
const RECHECK_SECONDS = 60;
/** How long things must run well before trying a step up; doubled each time that fails. */
const PATIENCE_SECONDS = 5;
const MAX_PATIENCE_SECONDS = 120;

/**
 * Lowers the resolution the scene is drawn at while frames are slow, and
 * raises it again when there is room.
 *
 * The time between frames does not say what made them slow, or how much room
 * is left once they keep up with the screen. So it finds out by trying. When
 * the lowest resolution seems hardly faster than the full one was, it looks
 * at full resolution again, as the town may have changed since: if that is no
 * slower, pixels were not the trouble and the picture stays sharp. When a step
 * up turns out too slow it is undone, and the next try waits longer.
 */
export class AdaptiveResolution {
  private step = 0;
  private lowest: number;
  private last = NaN;
  /** When to start, or go on, measuring. */
  private measureFrom = NaN;
  private frames: number[] = [];
  private elapsed = 0;
  /** Seconds per frame at full resolution, when it was last left. */
  private fullTime = 0;
  private noLoweringUntil = -Infinity;
  /** While looking at full resolution again: seconds per frame at the lowest. */
  private lowTime: number | null = null;
  private noRecheckUntil = -Infinity;
  private recheckWait = RECHECK_SECONDS;
  private patience = PATIENCE_SECONDS;
  private goodSince = NaN;
  private justRaised = false;

  /** `pixelRatio` is the screen's: the fewer pixels it has, the less it can spare. */
  constructor(pixelRatio: number) {
    // A sharp screen goes down to one pixel per point; an ordinary one no further than 70%.
    const floor = Math.min(0.7, Math.max(0.5, 1 / pixelRatio));
    this.lowest = STEPS.filter(step => step >= floor - 1e-6).length - 1;
  }

  get scale(): number {
    return STEPS[this.step];
  }

  /** Call once per frame with the time in seconds; returns the scale to draw at. */
  frame(now: number): number {
    const time = now - this.last;
    this.last = now;
    if (Number.isNaN(this.measureFrom)) this.measureFrom = now + START_SECONDS;
    if (!(time < GAP_SECONDS)) {
      this.measureAfter(now);
      return this.scale;
    }
    if (now - time < this.measureFrom) return this.scale;
    this.frames.push(time);
    this.elapsed += time;
    if (this.elapsed >= WINDOW_SECONDS && this.frames.length >= WINDOW_FRAMES) {
      const typical = typicalTime(this.frames);
      this.frames = [];
      this.elapsed = 0;
      this.judge(typical, now);
    }
    return this.scale;
  }

  private judge(time: number, now: number): void {
    const raised = this.justRaised;
    this.justRaised = false;
    const lowTime = this.lowTime;
    this.lowTime = null;
    if (time > TOO_SLOW) {
      this.goodSince = NaN;
      if (raised) {
        this.patience = Math.min(MAX_PATIENCE_SECONDS, this.patience * 2);
        this.change(this.step + 1, now);
      } else if (this.step < this.lowest) {
        if (this.step === 0) {
          if (now < this.noLoweringUntil) return;
          this.fullTime = time;
          if (lowTime !== null) {
            if (lowTime > time * (1 - WORTHWHILE)) {
              this.noLoweringUntil = now + GIVE_UP_SECONDS;
            } else {
              this.noRecheckUntil = now + this.recheckWait;
              this.recheckWait *= 2;
              this.change(this.lowest, now);
            }
            return;
          }
        }
        this.change(this.step + 1, now);
      } else if (time > this.fullTime * (1 - WORTHWHILE) && now >= this.noRecheckUntil) {
        this.lowTime = time;
        this.change(0, now);
      }
      return;
    }
    if (raised) this.patience = PATIENCE_SECONDS;
    if (time > FAST_ENOUGH || this.step === 0) {
      this.goodSince = NaN;
      return;
    }
    if (Number.isNaN(this.goodSince)) this.goodSince = now;
    if (now - this.goodSince < this.patience) return;
    this.goodSince = NaN;
    this.justRaised = true;
    this.change(this.step - 1, now);
  }

  private change(step: number, now: number): void {
    this.step = step;
    this.measureAfter(now);
  }

  private measureAfter(now: number): void {
    this.measureFrom = Math.max(this.measureFrom, now + SETTLE_SECONDS);
    this.frames = [];
    this.elapsed = 0;
  }
}

/** The mean without the slowest tenth, so one hitch says nothing about the rest. */
function typicalTime(frames: readonly number[]): number {
  const kept = [...frames].sort((a, b) => a - b).slice(0, Math.floor(frames.length * 0.9));
  return kept.reduce((sum, time) => sum + time, 0) / kept.length;
}
