/** Most stars there are. */
export const MAX_STARS = 5;
/** Seconds after a crime before the heat can start to die down. */
const LIE_LOW_SECONDS = 10;
/** Seconds out of the police's sight that take one star off. */
const STAR_FADE_SECONDS = 15;
/** How far a police car sees the wanted, and how near it must be to make an arrest, in cells. */
export const POLICE_SIGHT = 5;
const ARREST_REACH = 0.7;
/** Seconds held within reach, standing or going slowly, before the arrest. */
const ARREST_SECONDS = 2;
/** Faster than this (cells/s) nobody is stopped: a brisk walk is not an escape, a run or a moving car is. */
export const ARREST_SPEED = 0.3;
/** Seconds between calls sending another patrol car after the wanted. */
const CALL_SECONDS = 9;
/** The fine for each star on being arrested. */
export const FINE_PER_STAR = 300;

export interface WantedTick {
  /** Arrested just now, with this many stars. */
  busted: number;
  /** Another patrol car should be sent to where the wanted is now. */
  call: boolean;
}

/**
 * How badly the police want the explorer: stars gained by shooting people,
 * lost again by staying out of the police's sight, and ended by an arrest.
 */
export class Wanted {
  private level = 0;
  private sinceCrime = 0;
  private hidden = 0;
  private held = 0;
  private sinceCall = 0;
  private callDue = false;

  get stars(): number { return this.level; }
  /** Out of sight and on the way to losing a star. */
  get cooling(): boolean { return this.level > 0 && this.hidden > 0; }

  /** Someone was shot: one more star, and the police are told where. */
  crime(): void {
    this.level = Math.min(MAX_STARS, this.level + 1);
    this.sinceCrime = this.hidden = 0;
    this.callDue = true;
  }

  /** Shooting an officer is worth two. */
  crimes(count: number): void {
    for (let i = 0; i < count; i++) this.crime();
  }

  clear(): void {
    this.level = this.sinceCrime = this.hidden = this.held = this.sinceCall = 0;
    this.callDue = false;
  }

  /**
   * `police` is how far off the nearest police car is, in cells (Infinity
   * with none about); `speed` how fast the wanted is going, in cells/s.
   */
  update(dt: number, police: number, speed: number): WantedTick {
    const tick: WantedTick = { busted: 0, call: false };
    if (!this.level) return tick;
    this.sinceCrime += dt;
    this.sinceCall += dt;
    if (this.callDue || this.sinceCall >= CALL_SECONDS) {
      tick.call = true;
      this.callDue = false;
      this.sinceCall = 0;
    }
    this.held = police <= ARREST_REACH && Math.abs(speed) <= ARREST_SPEED ? this.held + dt : 0;
    if (this.held >= ARREST_SECONDS) {
      tick.busted = this.level;
      tick.call = false;
      this.clear();
      return tick;
    }
    if (police <= POLICE_SIGHT || this.sinceCrime < LIE_LOW_SECONDS) {
      this.hidden = 0;
    } else {
      this.hidden += dt;
      if (this.hidden >= STAR_FADE_SECONDS) {
        this.hidden = 0;
        this.level--;
      }
    }
    return tick;
  }
}
