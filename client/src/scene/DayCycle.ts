import * as THREE from 'three';

/**
 * What sets the time of day:
 * - `relaxed`: the sky's own clock, one day in DAY_SECONDS at 1x game speed;
 * - `game`: the simulation clock, where an hour passes each tick;
 * - `real`: the computer's local time.
 */
export type DayCycleSource = 'relaxed' | 'game' | 'real';

export const DAY_CYCLE_SOURCES: Record<DayCycleSource, { label: string }> = {
  relaxed: { label: 'Relaxed (12 min day)' },
  game: { label: 'Game Clock (24 s day)' },
  real: { label: 'Real Time' },
};

/** Real seconds in a relaxed day at 1x. */
export const DAY_SECONDS = 12 * 60;
/** Game hours each game-speed unit adds per real second: one tick (an hour) a second. */
const GAME_HOURS_PER_SECOND = 1;
/** Hours a skip to dusk or dawn moves the clock each second, so the change is seen. */
const SKIP_HOURS_PER_SECOND = 8;
export const DAWN_HOUR = 6.5;
export const DUSK_HOUR = 18.5;
/** Where the relaxed clock starts. */
const START_HOUR = 9;
/** Latitude-like tilt of the sun's path towards the south (+z), radians. */
const PATH_TILT = THREE.MathUtils.degToRad(35);

export interface DayClock {
  gameTimeMs: number;
  speed: number;
}

const wrap = (h: number) => ((h % 24) + 24) % 24;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Unit direction towards the sun at an hour: up from the east at 6, high in the south at 12, down in the west at 18. */
export function sunDirectionAt(hour: number, out = new THREE.Vector3()): THREE.Vector3 {
  const a = ((hour - 6) / 12) * Math.PI;
  return out.set(Math.cos(a), Math.sin(a) * Math.cos(PATH_TILT), Math.sin(a) * Math.sin(PATH_TILT));
}

/** 0 by day .. 1 by night, from how high the sun is: dusk runs from just above the horizon to well below it. */
export function nightAt(sunY: number): number {
  return smooth(0.1, -0.12, sunY);
}

/** 0 .. 1: how golden the light is, strongest as the sun nears the horizon. */
export function goldenAt(sunY: number): number {
  return smooth(-0.1, 0.02, sunY) * (1 - smooth(0.08, 0.38, sunY));
}

/** The time of day, the sun's place and how dark it is, from the chosen clock. */
export class DayCycle {
  source: DayCycleSource = 'relaxed';
  /** 0 ..< 24. */
  hour = START_HOUR;
  readonly sunDir = sunDirectionAt(START_HOUR);
  night = 0;
  golden = 0;

  private relaxedHour = START_HOUR;
  /** Hours added to the clock by skips. */
  private offset = 0;
  /** Hours of a skip still to play out. */
  private pending = 0;
  private gameSample = NaN;
  private gameFraction = 0;

  constructor(private now: () => Date = () => new Date()) {
    this.update(0, null);
  }

  get isNight(): boolean {
    return this.night > 0.5;
  }

  setSource(source: DayCycleSource): void {
    if (source === this.source) return;
    this.source = source;
    // A skip belongs to the clock it was made on.
    this.offset = this.pending = 0;
  }

  /** Moves the clock on to the next dusk, or to dawn if it is night. */
  skip(): void {
    const target = this.isNight ? DAWN_HOUR : DUSK_HOUR;
    let hours = wrap(target - this.hour - this.pending);
    if (hours < 0.25) hours += 24;
    this.pending += hours;
  }

  update(dt: number, clock: DayClock | null): void {
    const speed = clock?.speed ?? 1;
    if (this.pending > 0) {
      const step = Math.min(this.pending, dt * SKIP_HOURS_PER_SECOND);
      this.pending -= step;
      this.offset += step;
    }
    let base: number;
    if (this.source === 'real') {
      const d = this.now();
      base = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
    } else if (this.source === 'game' && clock) {
      // Ticks come once a second; glide between them at the clock's pace.
      if (clock.gameTimeMs !== this.gameSample) {
        this.gameSample = clock.gameTimeMs;
        this.gameFraction = 0;
      }
      this.gameFraction = Math.min(speed, this.gameFraction + dt * speed * GAME_HOURS_PER_SECOND);
      base = clock.gameTimeMs / 3_600_000 + this.gameFraction;
    } else {
      this.relaxedHour = wrap(this.relaxedHour + dt * speed * 24 / DAY_SECONDS);
      base = this.relaxedHour;
    }
    this.hour = wrap(base + this.offset);
    sunDirectionAt(this.hour, this.sunDir);
    this.night = nightAt(this.sunDir.y);
    this.golden = goldenAt(this.sunDir.y);
  }
}

/** "07:30" */
export function formatHour(hour: number): string {
  const minutes = Math.floor(wrap(hour) * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
