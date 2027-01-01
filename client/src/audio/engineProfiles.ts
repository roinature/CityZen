/**
 * Per-vehicle engine sound profiles for CityZen.
 *
 * Each vehicle combines the 6 recorded engine loops (`engine-0..5.wav`) with
 * Web Audio tone shaping and synchronized procedural layers (exhaust formant
 * resonance, soft saturation, firing-order harmonic oscillators, rhythmic
 * cylinder-pulse modulation, and turbocharger spool) so every car, truck,
 * motorbike, and service vehicle has its own recognizable engine voice.
 */

export type EngineModelId =
  | 'civic'
  | 'fiesta'
  | 'mini'
  | 'kansai'
  | 'cheetah'
  | 'kawasaki'
  | 'ridgeback'
  | 'longhaul'
  | 'pickup'
  | 'police'
  | 'taxi'
  | 'fire'
  | 'daf'
  | 'tractor'
  | 'ambulance'
  | 'garbage'
  | 'bus'
  | 'boat'
  | 'default';

export interface EngineProfile {
  /** Multiplier applied to the recorded loop pitch (1 = baseline 4-cyl). */
  pitchScale: number;
  /** Exponent controlling how steeply pitch climbs with RPM (0.45..0.72). */
  rpmExponent: number;
  /** Expected idle RPM for normalizing the rev curve. */
  idleRpm: number;
  /** Expected redline RPM for normalizing the rev curve. */
  redlineRpm: number;
  /** Overall engine bus loudness multiplier. */
  gain: number;
  /** Relative mix of the recorded engine loops (0..1.3). */
  sampleMix: number;

  // Low-pass tone (opens up with throttle & revs)
  cutoffIdle: number;
  cutoffLoad: number;
  cutoffRevSpan: number;

  // Resonant exhaust body (peaking EQ that gives each exhaust its timbre)
  exhaustFreq: number;
  exhaustQ: number;
  exhaustGainDb: number;

  // Subtle low-shelf warmth / sub-bass chest
  bassFreq: number;
  bassGainDb: number;

  // Soft exhaust grit / saturation (0 = clean, 1 = aggressive rasp)
  drive: number;

  // Synchronized cylinder harmonic layer (oscillators locked to engine RPM)
  /** Firing frequency (Hz) at 1000 RPM (e.g., 4-cyl = 33.3, V8 = 66.7, V10 = 83.3, V-twin = 16.7). */
  firingHzPer1k: number;
  /** Primary harmonic oscillator waveform. */
  oscType: OscillatorType;
  /** Secondary overtone ratio relative to firing frequency (e.g. 1.5 = fifth, 2 = octave). */
  overtoneRatio: number;
  /** Secondary overtone waveform. */
  overtoneType: OscillatorType;
  /** Mix level of the harmonic synth layer (0..0.55). */
  synthMix: number;
  /** Relative balance of the overtone oscillator vs fundamental (0..1). */
  overtoneMix: number;

  // Rhythmic cylinder pulse (AM modulation for V-twin lope & heavy diesel chug)
  /** Depth of firing-rate amplitude modulation (0 = smooth, up to 0.45 = strong lope). */
  pulseDepth: number;
  /** Pulse LFO frequency multiplier relative to firing frequency. */
  pulseRateMult: number;

  // Turbocharger spool whistle (audible under throttle & mid-to-high revs)
  /** Turbo whistle level (0 = naturally aspirated, up to 0.22 = prominent turbo). */
  turboLevel: number;
  /** Base frequency of the turbo spool (Hz) at idle. */
  turboBaseHz: number;
  /** Additional frequency sweep (Hz) at full boost. */
  turboSpanHz: number;
}

export const ENGINE_PROFILES: Record<EngineModelId, EngineProfile> = {
  // Compact 1.5L inline-4 economy hatch: clean, light, slightly buzzy high-revving note.
  civic: {
    pitchScale: 1.04,
    rpmExponent: 0.56,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 0.92,
    sampleMix: 1.0,
    cutoffIdle: 740,
    cutoffLoad: 1450,
    cutoffRevSpan: 3400,
    exhaustFreq: 310,
    exhaustQ: 1.4,
    exhaustGainDb: 3.5,
    bassFreq: 110,
    bassGainDb: -1.5,
    drive: 0.12,
    firingHzPer1k: 33.3,
    oscType: 'triangle',
    overtoneRatio: 2.0,
    overtoneType: 'sawtooth',
    synthMix: 0.16,
    overtoneMix: 0.45,
    pulseDepth: 0,
    pulseRateMult: 0.5,
    turboLevel: 0,
    turboBaseHz: 1800,
    turboSpanHz: 1800,
  },

  // Nimble 1.2L 3-cylinder / small subcompact: zippy, higher-pitched, perky thrum.
  fiesta: {
    pitchScale: 1.14,
    rpmExponent: 0.58,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 0.9,
    sampleMix: 0.96,
    cutoffIdle: 820,
    cutoffLoad: 1650,
    cutoffRevSpan: 3700,
    exhaustFreq: 390,
    exhaustQ: 1.8,
    exhaustGainDb: 4.5,
    bassFreq: 120,
    bassGainDb: -2.5,
    drive: 0.16,
    firingHzPer1k: 25.0,
    oscType: 'triangle',
    overtoneRatio: 3.0,
    overtoneType: 'sawtooth',
    synthMix: 0.2,
    overtoneMix: 0.5,
    pulseDepth: 0.08,
    pulseRateMult: 0.5,
    turboLevel: 0.04,
    turboBaseHz: 2200,
    turboSpanHz: 2400,
  },

  // Peppy turbocharged 4-cylinder crossover: punchy mid-bass growl with audible turbo whistle.
  mini: {
    pitchScale: 1.08,
    rpmExponent: 0.58,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 0.98,
    sampleMix: 0.98,
    cutoffIdle: 780,
    cutoffLoad: 1600,
    cutoffRevSpan: 3900,
    exhaustFreq: 260,
    exhaustQ: 1.9,
    exhaustGainDb: 5.5,
    bassFreq: 105,
    bassGainDb: 2.0,
    drive: 0.28,
    firingHzPer1k: 33.3,
    oscType: 'sawtooth',
    overtoneRatio: 1.5,
    overtoneType: 'triangle',
    synthMix: 0.22,
    overtoneMix: 0.55,
    pulseDepth: 0.05,
    pulseRateMult: 0.5,
    turboLevel: 0.11,
    turboBaseHz: 2100,
    turboSpanHz: 2900,
  },

  // Kansai Spirit 3.0 TDI: fast turbo-diesel saloon — deep resonant mid-range pull + crisp turbo spool.
  kansai: {
    pitchScale: 0.86,
    rpmExponent: 0.54,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.04,
    sampleMix: 0.95,
    cutoffIdle: 640,
    cutoffLoad: 1380,
    cutoffRevSpan: 3500,
    exhaustFreq: 195,
    exhaustQ: 2.1,
    exhaustGainDb: 6.5,
    bassFreq: 95,
    bassGainDb: 4.0,
    drive: 0.34,
    firingHzPer1k: 50.0,
    oscType: 'sawtooth',
    overtoneRatio: 1.5,
    overtoneType: 'sawtooth',
    synthMix: 0.26,
    overtoneMix: 0.48,
    pulseDepth: 0.1,
    pulseRateMult: 0.5,
    turboLevel: 0.16,
    turboBaseHz: 1850,
    turboSpanHz: 3100,
  },

  // Cheetah mid-engined exotic supercar: screaming high-revving V10 wail, metallic rasp, crisp bite.
  cheetah: {
    pitchScale: 1.32,
    rpmExponent: 0.65,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.12,
    sampleMix: 0.85,
    cutoffIdle: 960,
    cutoffLoad: 2200,
    cutoffRevSpan: 5200,
    exhaustFreq: 520,
    exhaustQ: 2.6,
    exhaustGainDb: 7.5,
    bassFreq: 120,
    bassGainDb: 2.5,
    drive: 0.58,
    firingHzPer1k: 83.3,
    oscType: 'sawtooth',
    overtoneRatio: 1.5,
    overtoneType: 'sawtooth',
    synthMix: 0.38,
    overtoneMix: 0.72,
    pulseDepth: 0,
    pulseRateMult: 0.5,
    turboLevel: 0,
    turboBaseHz: 2400,
    turboSpanHz: 3200,
  },

  // Kawasaki Ninja ZX-10R: high-revving inline-4 sportbike (1250-13500 RPM) with razor-sharp buzz/scream.
  kawasaki: {
    pitchScale: 1.48,
    rpmExponent: 0.62,
    idleRpm: 1250,
    redlineRpm: 13500,
    gain: 1.06,
    sampleMix: 0.78,
    cutoffIdle: 1100,
    cutoffLoad: 2500,
    cutoffRevSpan: 5600,
    exhaustFreq: 680,
    exhaustQ: 2.8,
    exhaustGainDb: 7.0,
    bassFreq: 140,
    bassGainDb: -3.0,
    drive: 0.52,
    firingHzPer1k: 33.3,
    oscType: 'sawtooth',
    overtoneRatio: 2.0,
    overtoneType: 'square',
    synthMix: 0.36,
    overtoneMix: 0.65,
    pulseDepth: 0.04,
    pulseRateMult: 0.5,
    turboLevel: 0,
    turboBaseHz: 2600,
    turboSpanHz: 3000,
  },

  // Ridgeback 1200: heavy V-twin cruiser — deep chesty thump and unmistakable low-end potato-potato lope.
  ridgeback: {
    pitchScale: 0.68,
    rpmExponent: 0.52,
    idleRpm: 900,
    redlineRpm: 5800,
    gain: 1.12,
    sampleMix: 0.72,
    cutoffIdle: 480,
    cutoffLoad: 1150,
    cutoffRevSpan: 2600,
    exhaustFreq: 135,
    exhaustQ: 2.4,
    exhaustGainDb: 8.5,
    bassFreq: 80,
    bassGainDb: 6.5,
    drive: 0.48,
    firingHzPer1k: 16.7,
    oscType: 'sawtooth',
    overtoneRatio: 2.0,
    overtoneType: 'triangle',
    synthMix: 0.42,
    overtoneMix: 0.55,
    pulseDepth: 0.42,
    pulseRateMult: 0.5,
    turboLevel: 0,
    turboBaseHz: 1500,
    turboSpanHz: 1500,
  },

  // Longhaul 121: a bigger V-twin through two long mufflers — deeper, rounder and smoother than the Ridgeback.
  longhaul: {
    pitchScale: 0.62,
    rpmExponent: 0.52,
    idleRpm: 850,
    redlineRpm: 5600,
    gain: 1.1,
    sampleMix: 0.72,
    cutoffIdle: 430,
    cutoffLoad: 1020,
    cutoffRevSpan: 2300,
    exhaustFreq: 112,
    exhaustQ: 2.4,
    exhaustGainDb: 8.5,
    bassFreq: 72,
    bassGainDb: 7.5,
    drive: 0.4,
    firingHzPer1k: 16.7,
    oscType: 'sawtooth',
    overtoneRatio: 2.0,
    overtoneType: 'triangle',
    synthMix: 0.42,
    overtoneMix: 0.55,
    pulseDepth: 0.38,
    pulseRateMult: 0.5,
    turboLevel: 0,
    turboBaseHz: 1500,
    turboSpanHz: 1500,
  },

  // Construction pickup truck: burly V8 rumble with throaty low-mid bark.
  pickup: {
    pitchScale: 0.78,
    rpmExponent: 0.53,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.05,
    sampleMix: 0.92,
    cutoffIdle: 560,
    cutoffLoad: 1250,
    cutoffRevSpan: 2800,
    exhaustFreq: 165,
    exhaustQ: 2.0,
    exhaustGainDb: 6.5,
    bassFreq: 90,
    bassGainDb: 5.5,
    drive: 0.38,
    firingHzPer1k: 66.7,
    oscType: 'sawtooth',
    overtoneRatio: 0.5,
    overtoneType: 'triangle',
    synthMix: 0.3,
    overtoneMix: 0.7,
    pulseDepth: 0.16,
    pulseRateMult: 0.25,
    turboLevel: 0,
    turboBaseHz: 1600,
    turboSpanHz: 1800,
  },

  // Police interceptor: muscular high-output V8 growl with aggressive midrange snarl under throttle.
  police: {
    pitchScale: 0.88,
    rpmExponent: 0.58,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.08,
    sampleMix: 0.9,
    cutoffIdle: 640,
    cutoffLoad: 1550,
    cutoffRevSpan: 3900,
    exhaustFreq: 215,
    exhaustQ: 2.2,
    exhaustGainDb: 7.0,
    bassFreq: 95,
    bassGainDb: 5.0,
    drive: 0.46,
    firingHzPer1k: 66.7,
    oscType: 'sawtooth',
    overtoneRatio: 0.5,
    overtoneType: 'sawtooth',
    synthMix: 0.32,
    overtoneMix: 0.65,
    pulseDepth: 0.12,
    pulseRateMult: 0.25,
    turboLevel: 0,
    turboBaseHz: 1800,
    turboSpanHz: 2000,
  },

  // City taxi: warm, slightly worn V6 cruiser hum.
  taxi: {
    pitchScale: 0.92,
    rpmExponent: 0.53,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 0.95,
    sampleMix: 1.0,
    cutoffIdle: 600,
    cutoffLoad: 1220,
    cutoffRevSpan: 2800,
    exhaustFreq: 230,
    exhaustQ: 1.5,
    exhaustGainDb: 4.0,
    bassFreq: 100,
    bassGainDb: 2.5,
    drive: 0.18,
    firingHzPer1k: 50.0,
    oscType: 'triangle',
    overtoneRatio: 0.5,
    overtoneType: 'triangle',
    synthMix: 0.2,
    overtoneMix: 0.6,
    pulseDepth: 0.06,
    pulseRateMult: 0.25,
    turboLevel: 0,
    turboBaseHz: 1600,
    turboSpanHz: 1600,
  },

  // Fire truck: massive heavy-duty diesel roar with deep bass and turbo whine.
  fire: {
    pitchScale: 0.62,
    rpmExponent: 0.49,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.15,
    sampleMix: 0.85,
    cutoffIdle: 460,
    cutoffLoad: 1080,
    cutoffRevSpan: 2300,
    exhaustFreq: 125,
    exhaustQ: 2.3,
    exhaustGainDb: 8.0,
    bassFreq: 75,
    bassGainDb: 7.5,
    drive: 0.44,
    firingHzPer1k: 50.0,
    oscType: 'sawtooth',
    overtoneRatio: 0.5,
    overtoneType: 'square',
    synthMix: 0.34,
    overtoneMix: 0.72,
    pulseDepth: 0.24,
    pulseRateMult: 0.25,
    turboLevel: 0.15,
    turboBaseHz: 1450,
    turboSpanHz: 2400,
  },

  // DAF XF semi-truck: colossal low-RPM inline-6 diesel chug & prominent turbocharger spool.
  daf: {
    pitchScale: 0.54,
    rpmExponent: 0.47,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.16,
    sampleMix: 0.82,
    cutoffIdle: 410,
    cutoffLoad: 980,
    cutoffRevSpan: 2100,
    exhaustFreq: 105,
    exhaustQ: 2.5,
    exhaustGainDb: 8.5,
    bassFreq: 68,
    bassGainDb: 8.0,
    drive: 0.46,
    firingHzPer1k: 50.0,
    oscType: 'sawtooth',
    overtoneRatio: 0.5,
    overtoneType: 'sawtooth',
    synthMix: 0.36,
    overtoneMix: 0.75,
    pulseDepth: 0.28,
    pulseRateMult: 0.25,
    turboLevel: 0.2,
    turboBaseHz: 1300,
    turboSpanHz: 2500,
  },

  // Farm tractor: slow, raw agricultural diesel clatter with pronounced rhythmic chug.
  tractor: {
    pitchScale: 0.58,
    rpmExponent: 0.46,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.08,
    sampleMix: 0.74,
    cutoffIdle: 520,
    cutoffLoad: 1120,
    cutoffRevSpan: 1900,
    exhaustFreq: 170,
    exhaustQ: 2.8,
    exhaustGainDb: 7.5,
    bassFreq: 80,
    bassGainDb: 5.5,
    drive: 0.56,
    firingHzPer1k: 25.0,
    oscType: 'square',
    overtoneRatio: 1.5,
    overtoneType: 'sawtooth',
    synthMix: 0.38,
    overtoneMix: 0.55,
    pulseDepth: 0.4,
    pulseRateMult: 0.5,
    turboLevel: 0,
    turboBaseHz: 1200,
    turboSpanHz: 1400,
  },

  // Ambulance: heavy commercial diesel van rumble.
  ambulance: {
    pitchScale: 0.74,
    rpmExponent: 0.51,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.02,
    sampleMix: 0.92,
    cutoffIdle: 540,
    cutoffLoad: 1220,
    cutoffRevSpan: 2600,
    exhaustFreq: 185,
    exhaustQ: 1.8,
    exhaustGainDb: 5.5,
    bassFreq: 88,
    bassGainDb: 4.5,
    drive: 0.3,
    firingHzPer1k: 50.0,
    oscType: 'sawtooth',
    overtoneRatio: 0.5,
    overtoneType: 'triangle',
    synthMix: 0.26,
    overtoneMix: 0.62,
    pulseDepth: 0.14,
    pulseRateMult: 0.25,
    turboLevel: 0.08,
    turboBaseHz: 1650,
    turboSpanHz: 2100,
  },

  // Garbage truck: heavy low-end industrial diesel rumble with gravelly clatter.
  garbage: {
    pitchScale: 0.6,
    rpmExponent: 0.48,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.12,
    sampleMix: 0.84,
    cutoffIdle: 440,
    cutoffLoad: 1020,
    cutoffRevSpan: 2100,
    exhaustFreq: 130,
    exhaustQ: 2.2,
    exhaustGainDb: 7.5,
    bassFreq: 72,
    bassGainDb: 7.0,
    drive: 0.5,
    firingHzPer1k: 50.0,
    oscType: 'sawtooth',
    overtoneRatio: 0.5,
    overtoneType: 'square',
    synthMix: 0.34,
    overtoneMix: 0.7,
    pulseDepth: 0.3,
    pulseRateMult: 0.25,
    turboLevel: 0.09,
    turboBaseHz: 1400,
    turboSpanHz: 1900,
  },

  // City bus: the garbage truck's big diesel, smoother and better muffled.
  bus: {
    pitchScale: 0.6,
    rpmExponent: 0.48,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 1.02,
    sampleMix: 0.84,
    cutoffIdle: 440,
    cutoffLoad: 900,
    cutoffRevSpan: 2100,
    exhaustFreq: 130,
    exhaustQ: 2.2,
    exhaustGainDb: 7.5,
    bassFreq: 72,
    bassGainDb: 7.0,
    drive: 0.36,
    firingHzPer1k: 50.0,
    oscType: 'sawtooth',
    overtoneRatio: 0.5,
    overtoneType: 'square',
    synthMix: 0.34,
    overtoneMix: 0.7,
    pulseDepth: 0.3,
    pulseRateMult: 0.25,
    turboLevel: 0.09,
    turboBaseHz: 1400,
    turboSpanHz: 1900,
  },

  // Boat outboard: deeper and more muffled than a car.
  boat: {
    pitchScale: 0.8,
    rpmExponent: 0.55,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 0.85,
    sampleMix: 1.0,
    cutoffIdle: 385,
    cutoffLoad: 770,
    cutoffRevSpan: 1980,
    exhaustFreq: 160,
    exhaustQ: 1.4,
    exhaustGainDb: 3.5,
    bassFreq: 90,
    bassGainDb: 3.0,
    drive: 0.15,
    firingHzPer1k: 33.3,
    oscType: 'triangle',
    overtoneRatio: 1.5,
    overtoneType: 'triangle',
    synthMix: 0.14,
    overtoneMix: 0.4,
    pulseDepth: 0.1,
    pulseRateMult: 0.5,
    turboLevel: 0,
    turboBaseHz: 1500,
    turboSpanHz: 1500,
  },

  // Generic traffic car: smooth everyday 4-cylinder sedan.
  default: {
    pitchScale: 1.0,
    rpmExponent: 0.55,
    idleRpm: 850,
    redlineRpm: 6500,
    gain: 0.96,
    sampleMix: 1.0,
    cutoffIdle: 700,
    cutoffLoad: 1400,
    cutoffRevSpan: 3400,
    exhaustFreq: 270,
    exhaustQ: 1.3,
    exhaustGainDb: 2.5,
    bassFreq: 105,
    bassGainDb: 0.5,
    drive: 0.14,
    firingHzPer1k: 33.3,
    oscType: 'triangle',
    overtoneRatio: 2.0,
    overtoneType: 'triangle',
    synthMix: 0.14,
    overtoneMix: 0.4,
    pulseDepth: 0,
    pulseRateMult: 0.5,
    turboLevel: 0,
    turboBaseHz: 1800,
    turboSpanHz: 1800,
  },
};

/** Resolves any vehicle model string to its dedicated EngineProfile. */
export function resolveEngineProfile(model?: string): { id: EngineModelId; profile: EngineProfile } {
  if (model && model in ENGINE_PROFILES) {
    const id = model as EngineModelId;
    return { id, profile: ENGINE_PROFILES[id] };
  }
  return { id: 'default', profile: ENGINE_PROFILES.default };
}
