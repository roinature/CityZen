/**
 * SoundManager – Web Audio sound engine for CityZen, built on recorded
 * sounds in public/audio (made by scripts/build-sounds.mjs; credits in
 * public/audio/CREDITS.md).
 *
 * Layers:
 *   1. Music        – two calm tracks streamed from <audio> elements, with a
 *                     quiet gap between them so the city can be heard
 *   2. Ambience     – seamless loops mixed from what is on screen: distant
 *                     city hum, nearby traffic, birds near parks, waves on
 *                     the coast, a construction site while building
 *   3. One-shots    – building, demolition, crashes, alerts; a random variant
 *                     at a slightly varied pitch, so repeats do not sound alike
 *   4. City life    – the odd car horn when traffic is close
 *   5. Exploring    – footsteps on what is underfoot; the engine of a car or
 *                     boat (recorded loops at rising revs, crossfaded and
 *                     pitched to follow the rpm); a helicopter's rotor
 *
 * Mixing follows zoom: zoomFactor 1 is fully zoomed in (or exploring at
 * street level), 0 is zoomed out, where the city melts into a hum and the
 * music comes forward.
 */

import type { FootSurface } from '../world/explore/ExploreWorld.js';
import type { EngineState } from '../world/explore/types.js';
import { resolveEngineProfile, type EngineModelId, type EngineProfile } from './engineProfiles.js';

const AUDIO_BASE = `${import.meta.env.BASE_URL}audio/`;

const LOOPS = {
    cityHum: 'amb/city-hum.mp3',
    trafficNear: 'amb/traffic-near.mp3',
    birds: 'amb/birds.mp3',
    waves: 'amb/waves.mp3',
    construction: 'amb/construction.mp3',
} as const;
type LoopName = keyof typeof LOOPS;

const variants = (name: string, count: number) => Array.from({ length: count }, (_, i) => `sfx/${name}-${i}.mp3`);
const SFX = {
    notify: ['sfx/notify.mp3'],
    siren: ['sfx/siren.mp3'],
    horn: ['sfx/horn.mp3'],
    build: variants('build', 5),
    bulldoze: variants('bulldoze', 5),
    rubble: variants('rubble', 5),
    crashLight: variants('crash-light', 5),
    crashHeavy: variants('crash-heavy', 5),
    glass: variants('glass', 5),
    stepConcrete: variants('step-concrete', 5),
    stepGrass: variants('step-grass', 5),
    stepWood: variants('step-wood', 5),
} as const;
type SfxName = keyof typeof SFX;

/**
 * Engine loops from low to high revs, with the rpm each was recorded at in
 * the game's scale. They are proportional to each loop's measured pitch
 * (42.8, 60.2, 64.5, 69.6, 72.7 and 76.2 Hz), so neighbours match in pitch
 * while they crossfade.
 */
const ENGINE_LOOPS = Array.from({ length: 6 }, (_, i) => `sfx/engine-${i}.wav`);
const ENGINE_NATIVE_RPM = [42.8, 60.2, 64.5, 69.6, 72.7, 76.2].map(hz => hz * 28);

const MUSIC = ['music/pleasant-creek.mp3', 'music/beautiful-city.mp3'];
/** Seconds of ambience only between two music tracks. */
const MUSIC_GAP_MIN = 20;
const MUSIC_GAP_MAX = 45;
const MUSIC_FADE = 3;

/** At most this many one-shot effects sound at once; extra triggers are dropped. */
const MAX_ONE_SHOTS = 8;

/** What the ambience follows; the game reports it every frame. */
export interface SoundScene {
    /** Road tiles in the city. */
    roads: number;
    /** Park tiles in the city. */
    parks: number;
    /** The city lies on a coast. */
    coast: boolean;
    /** The player is exploring at street level. */
    exploring: boolean;
    /** 0-1, how close the explorer is to open water. */
    nearWater: number;
}

/**
 * Move a parameter smoothly toward a value. Earlier automation is cleared
 * first, so repeated calls never pile up events on the audio thread.
 */
function glide(ctx: AudioContext, param: AudioParam, value: number, seconds = 0.1): void {
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.setTargetAtTime(value, now, seconds / 3);
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);

/**
 * The rpm the recorded engine loops play at for a given vehicle profile.
 * Normalizes against the vehicle's idle RPM and applies its pitch scale and
 * rev exponent so each vehicle sits in its own tonal register.
 */
const soundRpm = (rpm: number, profile: EngineProfile) =>
    ENGINE_NATIVE_RPM[0] * profile.pitchScale * (Math.max(rpm, 300) / profile.idleRpm) ** profile.rpmExponent;

/** Soft saturation curve for exhaust grit/rasp (0 = linear, 1 = aggressive). */
function makeDriveCurve(drive: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const k = Math.max(0, drive) * 6;
    for (let i = 0; i < samples; i++) {
        const x = (i * 2) / (samples - 1) - 1;
        curve[i] = k > 0.001 ? ((1 + k) * x) / (1 + k * Math.abs(x)) : x;
    }
    return curve;
}

export class SoundManager {
    private ctx: AudioContext | null = null;
    private masterGain!: GainNode;
    private musicGain!: GainNode;
    private sfxGain!: GainNode;
    /** The player's city noise channel: ambience loops and the odd horn. */
    private ambienceGain!: GainNode;
    /** Music level set by the mix, under the player's music volume. */
    private musicBus!: GainNode;
    private ambienceBus!: GainNode;

    // User-configurable volumes (0-1)
    private _masterVolume = 0.5;
    private _musicVolume = 0.7;
    private _sfxVolume = 0.8;
    private _ambienceVolume = 0.8;
    private _enabled = true;
    // Per-channel switches, so one layer can be silenced without touching its volume.
    private _musicOn = true;
    private _sfxOn = true;
    /** The rush of water from broken hydrants, while one is in earshot. */
    private gush: { source: AudioBufferSourceNode; bus: GainNode; level: number } | null = null;
    /** White noise the gunshots are cut from. */
    private shotNoise: AudioBuffer | null = null;
    private _ambienceOn = true;
    /** The player has interacted, so the browser lets sound play. */
    private unlocked = false;

    // Mix inputs
    private zoomFactor = 0.5; // 0 = far, 1 = close
    private scene: SoundScene = { roads: 0, parks: 0, coast: false, exploring: false, nearWater: 0 };
    private constructionActive = false;
    private constructionFadeTimer: ReturnType<typeof setTimeout> | null = null;
    /** Last level sent to each gain, so unchanged frames send nothing. */
    private applied = new Map<GainNode, number>();

    // Loaded sounds
    private loops = new Map<LoopName, GainNode>();
    private sfx = new Map<SfxName, AudioBuffer[]>();
    private lastVariant = new Map<SfxName, number>();
    private oneShotEnds: number[] = [];
    private lastBulldozeAt = 0;
    private lastCrashAt = 0;

    // Music
    private tracks: { el: HTMLAudioElement; gain: GainNode }[] = [];
    private currentTrack = -1;
    private musicPlaying = false;
    private musicTimer: ReturnType<typeof setTimeout> | null = null;

    // City life
    private hornTimer: ReturnType<typeof setTimeout> | null = null;

    // Engine
    private engineBuffers: AudioBuffer[] = [];
    private engine: {
        modelId: EngineModelId;
        bus: GainNode;
        pulseBus: GainNode;
        sampleBus: GainNode;
        synthBus: GainNode;
        shaper: WaveShaperNode;
        exhaustFilter: BiquadFilterNode;
        bassFilter: BiquadFilterNode;
        filter: BiquadFilterNode;
        voices: { source: AudioBufferSourceNode; gain: GainNode }[];
        osc1: OscillatorNode;
        osc2: OscillatorNode;
        osc2Gain: GainNode;
        pulseLfo: OscillatorNode;
        pulseDepthGain: GainNode;
        turboOsc: OscillatorNode;
        turboGain: GainNode;
    } | null = null;
    private engineStop: ReturnType<typeof setTimeout> | null = null;
    private engineRates: number[] = [];
    private engineCutoff = 0;
    private engineFiringHz = 0;
    private engineTurboHz = 0;
    private rotorBuffer: AudioBuffer | null = null;
    private rotor: { bus: GainNode; source: AudioBufferSourceNode; rate: number; level: number } | null = null;
    private rotorStop: ReturnType<typeof setTimeout> | null = null;
    private jet: { bus: GainNode; hiss: BiquadFilterNode; roar: GainNode; source: AudioBufferSourceNode; level: number; cutoff: number } | null = null;
    private jetStop: ReturnType<typeof setTimeout> | null = null;

    // ---------------------------------------------------------------------------
    // Initialization
    // ---------------------------------------------------------------------------

    /**
     * Builds the audio graph and starts loading sounds while the game loads.
     * Creating an AudioContext can block the main thread for a moment, so it
     * must not happen inside the player's first click. Without a user gesture
     * the context starts suspended and makes no sound until resume().
     */
    prepare(): void {
        if (this.ctx) return;
        const ctx = this.ctx = new AudioContext({ latencyHint: 'balanced' });

        // A gentle compressor keeps stacked layers from clipping.
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -10;
        limiter.knee.value = 8;
        limiter.ratio.value = 4;
        limiter.attack.value = 0.005;
        limiter.release.value = 0.25;
        limiter.connect(ctx.destination);

        this.masterGain = ctx.createGain();
        this.masterGain.gain.value = this._enabled ? this._masterVolume : 0;
        this.masterGain.connect(limiter);

        this.musicGain = ctx.createGain();
        this.musicGain.gain.value = this.musicLevel();
        this.musicGain.connect(this.masterGain);
        this.musicBus = ctx.createGain();
        this.musicBus.connect(this.musicGain);

        this.sfxGain = ctx.createGain();
        this.sfxGain.gain.value = this.sfxLevel();
        this.sfxGain.connect(this.masterGain);
        this.ambienceGain = ctx.createGain();
        this.ambienceGain.gain.value = this.ambienceLevel();
        this.ambienceGain.connect(this.masterGain);
        this.ambienceBus = ctx.createGain();
        this.ambienceBus.connect(this.ambienceGain);

        void this.loadSounds();

        // Stop the audio thread (and the music stream) while the tab is hidden.
        document.addEventListener('visibilitychange', () => this.syncRunning());
    }

    /** Starts sound after a user gesture (browser autoplay policy). */
    resume(): void {
        this.unlocked = true;
        this.prepare();
        this.syncRunning();
    }

    /** Runs the context only when sound is on, unlocked and the tab is visible. */
    private syncRunning(): void {
        const ctx = this.ctx;
        if (!ctx) return;
        const shouldRun = this.unlocked && this._enabled && document.visibilityState === 'visible';
        if (shouldRun) {
            if (ctx.state === 'suspended') void ctx.resume().then(() => this.applyMix());
            if (this._musicOn) this.startMusic();
            else this.pauseMusic();
            this.scheduleHorn();
        } else {
            if (ctx.state === 'running') void ctx.suspend();
            this.pauseMusic();
        }
    }

    private async fetchBuffer(file: string): Promise<AudioBuffer | null> {
        try {
            const res = await fetch(AUDIO_BASE + file, { priority: 'low' } as RequestInit);
            if (!res.ok) throw new Error(`${res.status}`);
            return await this.ctx!.decodeAudioData(await res.arrayBuffer());
        } catch (err) {
            console.warn(`Sound ${file} did not load`, err);
            return null;
        }
    }

    /** Loads effects first (short), then the ambience loops. */
    private async loadSounds(): Promise<void> {
        await Promise.all((Object.keys(SFX) as SfxName[]).map(async name => {
            const buffers = (await Promise.all(SFX[name].map(f => this.fetchBuffer(f)))).filter((b): b is AudioBuffer => !!b);
            if (buffers.length) this.sfx.set(name, buffers);
        }));
        await Promise.all((Object.keys(LOOPS) as LoopName[]).map(async name => {
            const buffer = await this.fetchBuffer(LOOPS[name]);
            if (buffer) this.startLoop(name, buffer);
        }));
        const engine = await Promise.all(ENGINE_LOOPS.map(f => this.fetchBuffer(f)));
        if (engine.every(b => b)) this.engineBuffers = engine as AudioBuffer[];
        this.rotorBuffer = await this.fetchBuffer('sfx/rotor.wav');
    }

    private startLoop(name: LoopName, buffer: AudioBuffer): void {
        const ctx = this.ctx!;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(this.ambienceBus);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain);
        // Start each loop at a random point so layers never line up the same way.
        source.start(0, Math.random() * buffer.duration);
        this.loops.set(name, gain);
        this.applyMix();
    }

    // ---------------------------------------------------------------------------
    // Music
    // ---------------------------------------------------------------------------

    private startMusic(): void {
        if (!this.ctx || this.musicPlaying) return;
        this.musicPlaying = true;
        if (!this.tracks.length) {
            for (const file of MUSIC) {
                const el = new Audio(AUDIO_BASE + file);
                el.preload = 'auto';
                const gain = this.ctx.createGain();
                gain.gain.value = 0;
                this.ctx.createMediaElementSource(el).connect(gain).connect(this.musicBus);
                el.addEventListener('timeupdate', () => this.onTrackTime(el, gain));
                el.addEventListener('ended', () => this.onTrackEnded(el));
                this.tracks.push({ el, gain });
            }
        }
        const current = this.tracks[this.currentTrack];
        if (current && current.el.currentTime > 0 && !current.el.ended) {
            void current.el.play().catch(() => {});
        } else if (!this.musicTimer) {
            // The first track starts after a few seconds of city sound.
            this.musicTimer = setTimeout(() => this.playNextTrack(), this.currentTrack < 0 ? 4000 : 1000);
        }
    }

    private pauseMusic(): void {
        this.musicPlaying = false;
        if (this.musicTimer) {
            clearTimeout(this.musicTimer);
            this.musicTimer = null;
        }
        for (const { el } of this.tracks) el.pause();
    }

    private playNextTrack(): void {
        this.musicTimer = null;
        if (!this.ctx || !this.musicPlaying || !this.tracks.length) return;
        this.currentTrack = (this.currentTrack + 1) % this.tracks.length;
        const { el, gain } = this.tracks[this.currentTrack];
        el.currentTime = 0;
        gain.gain.cancelScheduledValues(this.ctx.currentTime);
        gain.gain.setValueAtTime(0, this.ctx.currentTime);
        void el.play().then(() => {
            if (this.ctx) glide(this.ctx, gain.gain, 1, MUSIC_FADE);
        }).catch(err => console.warn('Music did not start', err));
    }

    /** Fades a track out over its last seconds. */
    private onTrackTime(el: HTMLAudioElement, gain: GainNode): void {
        if (!this.ctx || !Number.isFinite(el.duration)) return;
        const left = el.duration - el.currentTime;
        if (left < MUSIC_FADE + 0.5 && !el.dataset.fading) {
            el.dataset.fading = '1';
            glide(this.ctx, gain.gain, 0, Math.max(0.3, left - 0.3));
        } else if (left > MUSIC_FADE + 1 && el.dataset.fading) {
            delete el.dataset.fading;
        }
    }

    private onTrackEnded(el: HTMLAudioElement): void {
        delete el.dataset.fading;
        if (!this.musicPlaying || this.musicTimer) return;
        this.musicTimer = setTimeout(() => this.playNextTrack(), rand(MUSIC_GAP_MIN, MUSIC_GAP_MAX) * 1000);
    }

    // ---------------------------------------------------------------------------
    // One-shot SFX
    // ---------------------------------------------------------------------------

    /** Whether a one-shot effect may play now; reserves a slot until it ends. */
    private claimOneShot(seconds: number): boolean {
        if (!this.ctx || !this._enabled || this.ctx.state !== 'running') return false;
        const now = this.ctx.currentTime;
        this.oneShotEnds = this.oneShotEnds.filter(end => end > now);
        if (this.oneShotEnds.length >= MAX_ONE_SHOTS) return false;
        this.oneShotEnds.push(now + seconds);
        return true;
    }

    /** A random variant of an effect, never the same one twice in a row. */
    private pick(name: SfxName): AudioBuffer | null {
        const list = this.sfx.get(name);
        if (!list) return null;
        let i = Math.floor(Math.random() * list.length);
        if (list.length > 1 && i === this.lastVariant.get(name)) i = (i + 1) % list.length;
        this.lastVariant.set(name, i);
        return list[i];
    }

    /** Plays a buffer once; does nothing for a sound that has not loaded. */
    private play(buffer: AudioBuffer | null, opts: { gain?: number; rate?: number; pan?: number; delay?: number; offset?: number; length?: number; out?: GainNode } = {}): void {
        const ctx = this.ctx;
        if (!ctx || !buffer) return;
        const { gain = 1, rate = 1, pan = 0, delay = 0, offset = 0, length, out = this.sfxGain } = opts;
        // A switched-off channel plays nothing rather than playing silently.
        if (out === this.sfxGain ? !this._sfxOn : !this._ambienceOn) return;
        const at = ctx.currentTime + delay;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        const level = ctx.createGain();
        level.gain.value = gain;
        let tail: AudioNode = level;
        if (pan) {
            const panner = ctx.createStereoPanner();
            panner.pan.value = pan;
            level.connect(panner);
            tail = panner;
        }
        tail.connect(out);
        source.connect(level);
        if (length !== undefined) {
            // A cut-short clip ends on a quick fade, not a click.
            level.gain.setValueAtTime(gain, at + length - 0.04);
            level.gain.linearRampToValueAtTime(0, at + length);
            source.start(at, offset, length);
        } else {
            source.start(at, offset);
        }
        source.onended = () => tail.disconnect();
    }

    /** Play a bulldoze / demolition sound effect. */
    triggerBulldoze(): void {
        if (!this.ctx) return;
        const nowMs = performance.now();
        if (nowMs - this.lastBulldozeAt < 50) return;
        const hit = this.pick('bulldoze');
        if (!hit || !this.claimOneShot(hit.duration)) return;
        this.lastBulldozeAt = nowMs;
        this.play(hit, { gain: 0.8, rate: rand(0.85, 1.0) });
        this.play(this.pick('rubble'), { gain: 0.55, rate: rand(0.8, 1.0), delay: rand(0.05, 0.12) });
    }

    /**
     * Car crash, scaled by impact strength (0 = a scrape, 1 = a heavy smash):
     * metal for every hit, heavier metal and breaking glass for hard ones.
     */
    triggerCrash(strength: number): void {
        if (!this.ctx) return;
        const nowMs = performance.now();
        if (nowMs - this.lastCrashAt < 120) return;
        const s = Math.max(0, Math.min(1, strength));
        const hit = this.pick(s < 0.4 ? 'crashLight' : 'crashHeavy');
        if (!hit || !this.claimOneShot(hit.duration + 0.2)) return;
        this.lastCrashAt = nowMs;
        this.play(hit, { gain: 0.45 + 0.55 * s, rate: rand(0.9, 1.05) - 0.1 * s });
        if (s >= 0.4) this.play(this.pick('crashLight'), { gain: 0.5 * s, rate: rand(0.8, 0.95), delay: rand(0.03, 0.08) });
        if (s > 0.55) this.play(this.pick('glass'), { gain: 0.3 + 0.6 * (s - 0.55), rate: rand(0.95, 1.1), delay: rand(0.02, 0.06) });
    }

    /**
     * Someone on foot hit by a car (0 = a knock, 1 = thrown hard): a dull thud
     * off the bodywork, and for a hard hit the body coming down after it.
     */
    triggerPedestrianHit(strength: number): void {
        if (!this.ctx) return;
        const s = Math.max(0, Math.min(1, strength));
        const thud = this.pick('crashLight');
        if (!thud) return;
        this.play(thud, { gain: 0.35 + 0.45 * s, rate: rand(0.5, 0.6) });
        if (s > 0.2) this.play(this.pick('rubble'), { gain: 0.25 + 0.35 * s, rate: rand(0.55, 0.7), delay: 0.35 + 0.6 * s });
    }

    /**
     * A car knocking over street furniture: a hollow bin, a bench going over,
     * a sign pole's clang, or a lamp post coming down with its glass.
     */
    triggerPropHit(kind: 'bin' | 'bench' | 'sign' | 'lamp' | 'hydrant' | 'bike' | 'bikeRack', strength: number): void {
        if (!this.ctx) return;
        const s = Math.max(0, Math.min(1, strength));
        if (kind === 'bin') {
            this.play(this.pick('crashLight'), { gain: 0.3 + 0.3 * s, rate: rand(1.15, 1.35) });
            this.play(this.pick('rubble'), { gain: 0.2, rate: rand(1.1, 1.3), delay: rand(0.25, 0.45) });
        } else if (kind === 'bench') {
            this.play(this.pick('crashLight'), { gain: 0.45 + 0.35 * s, rate: rand(0.75, 0.9) });
            this.play(this.pick('rubble'), { gain: 0.35, rate: rand(0.8, 1), delay: rand(0.3, 0.5) });
        } else if (kind === 'bike') {
            // A light frame clattering over, its bell and spokes ringing.
            this.play(this.pick('crashLight'), { gain: 0.3 + 0.3 * s, rate: rand(1.5, 1.75) });
            this.play(this.pick('crashLight'), { gain: 0.2, rate: rand(1.8, 2), delay: rand(0.3, 0.45) });
        } else if (kind === 'bikeRack') {
            // Steel torn from its bolts and dragged along.
            this.play(this.pick('crashHeavy'), { gain: 0.4 + 0.35 * s, rate: rand(1.2, 1.35) });
            this.play(this.pick('rubble'), { gain: 0.3, rate: rand(1.2, 1.4), delay: rand(0.2, 0.35) });
        } else if (kind === 'sign') {
            this.play(this.pick('crashLight'), { gain: 0.4 + 0.3 * s, rate: rand(1.4, 1.6) });
            this.play(this.pick('crashLight'), { gain: 0.3, rate: rand(1.5, 1.7), delay: rand(0.7, 0.9) });
        } else if (kind === 'hydrant') {
            // Cast iron cracking off its pipe, then clanking down the road.
            this.play(this.pick('crashHeavy'), { gain: 0.5 + 0.4 * s, rate: rand(1.25, 1.45) });
            this.play(this.pick('crashLight'), { gain: 0.35, rate: rand(1.6, 1.8), delay: rand(0.35, 0.5) });
        } else {
            this.play(this.pick('crashHeavy'), { gain: 0.55 + 0.4 * s, rate: rand(0.9, 1.05) });
            this.play(this.pick('glass'), { gain: 0.5, rate: rand(0.95, 1.1), delay: rand(0.02, 0.06) });
            // The post hits the ground a moment later.
            this.play(this.pick('crashHeavy'), { gain: 0.45, rate: rand(0.7, 0.8), delay: rand(1, 1.3) });
        }
    }

    /**
     * A gunshot, made on the spot: a crack of noise that dies away fast over a
     * low thump. `weight` 0 is a light pistol, 1 a shotgun.
     */
    triggerGunshot(weight: number): void {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running' || !this._sfxOn) return;
        const w = Math.max(0, Math.min(1, weight));
        this.whiteNoise(ctx);
        const now = ctx.currentTime, length = 0.16 + 0.22 * w;
        const crack = ctx.createBufferSource();
        crack.buffer = this.shotNoise;
        crack.playbackRate.value = rand(0.9, 1.1) * (1.25 - 0.5 * w);
        const tone = ctx.createBiquadFilter();
        tone.type = 'lowpass';
        tone.frequency.setValueAtTime(7000 - 3000 * w, now);
        tone.frequency.exponentialRampToValueAtTime(500, now + length);
        const level = ctx.createGain();
        level.gain.setValueAtTime(0.5 + 0.3 * w, now);
        level.gain.exponentialRampToValueAtTime(0.001, now + length);
        crack.connect(tone).connect(level).connect(this.sfxGain);
        crack.start(now, Math.random() * 0.2);
        crack.stop(now + length + 0.02);
        const thump = ctx.createOscillator();
        thump.frequency.setValueAtTime(170 - 60 * w, now);
        thump.frequency.exponentialRampToValueAtTime(45, now + 0.12);
        const body = ctx.createGain();
        body.gain.setValueAtTime(0.5 + 0.4 * w, now);
        body.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        thump.connect(body).connect(this.sfxGain);
        thump.start(now);
        thump.stop(now + 0.16);
        thump.onended = () => { level.disconnect(); body.disconnect(); };
    }

    /** Half a second of white noise, made once, for sounds built on the spot. */
    private whiteNoise(ctx: AudioContext): AudioBuffer {
        if (!this.shotNoise) {
            this.shotNoise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
            const data = this.shotNoise.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        return this.shotNoise;
    }

    /**
     * Water, made on the spot: a slap of filtered noise that darkens as the
     * spray falls back, now and then a bubble's bloop, and for a big one (a body
     * jumping in, a car going in) the deep thump of the plunge under it.
     * `strength` 0 is a hand slipping in, 1 a car hitting the water.
     */
    triggerSplash(strength: number): void {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running' || !this._sfxOn) return;
        const s = Math.max(0, Math.min(1, strength));
        const noise = this.whiteNoise(ctx);
        const now = ctx.currentTime;
        const pan = ctx.createStereoPanner();
        pan.pan.value = rand(-0.25, 0.25);
        pan.connect(this.sfxGain);
        const parts: AudioNode[] = [pan];
        // Whichever part ends last frees the lot.
        let latest: { node: AudioScheduledSourceNode; end: number } | null = null;
        const ending = (node: AudioScheduledSourceNode, end: number) => {
            if (!latest || end > latest.end) latest = { node, end };
        };
        const burst = (length: number, peak: number, from: number, to: number, centre: number, rate: number, delay = 0) => {
            const at = now + delay;
            const source = ctx.createBufferSource();
            source.buffer = noise;
            source.loop = true;
            source.playbackRate.value = rate;
            const band = ctx.createBiquadFilter();
            band.type = 'bandpass';
            band.frequency.value = centre;
            band.Q.value = 0.7;
            const tone = ctx.createBiquadFilter();
            tone.type = 'lowpass';
            tone.frequency.setValueAtTime(from, at);
            tone.frequency.exponentialRampToValueAtTime(to, at + length);
            const level = ctx.createGain();
            level.gain.setValueAtTime(0.0001, at);
            level.gain.exponentialRampToValueAtTime(peak, at + 0.012);
            level.gain.exponentialRampToValueAtTime(0.0001, at + length);
            source.connect(band).connect(tone).connect(level).connect(pan);
            source.start(at, Math.random() * 0.4);
            source.stop(at + length + 0.02);
            parts.push(band, tone, level);
            ending(source, at + length);
        };
        // The slap, and its spray pattering back down a moment later.
        burst(0.16 + 0.45 * s, 0.12 + 0.5 * s, 5500 + 2500 * s, 700, rand(1100, 1600) + 600 * s, rand(0.85, 1.15));
        if (s > 0.15) burst(0.2 + 0.5 * s, 0.05 + 0.18 * s, 7000, 1500, 2600, rand(1.1, 1.3), 0.07 + 0.1 * s);
        if (s > 0.45) burst(0.4 + 0.5 * s, 0.25 + 0.4 * s, 900, 120, 260, rand(0.5, 0.65));
        // A bubble: a sine sweeping quickly up as it closes.
        if (Math.random() < 0.6) {
            const at = now + rand(0.03, 0.12);
            const bloop = ctx.createOscillator();
            bloop.frequency.setValueAtTime(rand(280, 420), at);
            bloop.frequency.exponentialRampToValueAtTime(rand(900, 1300), at + 0.05);
            const level = ctx.createGain();
            level.gain.setValueAtTime(0.0001, at);
            level.gain.exponentialRampToValueAtTime(0.05 + 0.08 * s, at + 0.008);
            level.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
            bloop.connect(level).connect(pan);
            bloop.start(at);
            bloop.stop(at + 0.08);
            parts.push(level);
            ending(bloop, at + 0.08);
        }
        latest!.node.onended = () => { for (const node of parts) node.disconnect(); };
    }

    /**
     * Distant rolling thunder synced with storm lightning: low-pass filtered
     * noise with a soft crackle and slow tail. Respects mute and SFX toggle.
     */
    triggerThunder(strength = 0.8): void {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running' || !this._sfxOn) return;
        const s = Math.max(0.15, Math.min(1, strength));
        const now = ctx.currentTime + 0.18 + Math.random() * 0.35;
        const duration = 1.6 + s * 1.1;
        const source = ctx.createBufferSource();
        source.buffer = this.whiteNoise(ctx);
        source.loop = true;
        source.playbackRate.value = 0.25 + Math.random() * 0.12;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(220 + s * 140, now);
        filter.frequency.exponentialRampToValueAtTime(52, now + duration);
        filter.Q.value = 1.2;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.16 * s, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        source.connect(filter).connect(gain).connect(this.sfxGain);
        source.start(now, Math.random() * 0.5);
        source.stop(now + duration + 0.04);
        source.onended = () => {
            source.disconnect();
            filter.disconnect();
            gain.disconnect();
        };
    }

    /**
     * The rush of a broken hydrant: filtered noise, its loudness 0-1 by how
     * near the nearest one is. Called every frame; silent when 0.
     */
    setWaterGush(level: number): void {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        const target = Math.max(0, Math.min(1, level));
        if (!this.gush) {
            if (target <= 0) return;
            const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
            const data = noise.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
            const source = ctx.createBufferSource();
            source.buffer = noise;
            source.loop = true;
            const body = ctx.createBiquadFilter();
            body.type = 'bandpass';
            body.frequency.value = 900;
            body.Q.value = 0.5;
            const hiss = ctx.createBiquadFilter();
            hiss.type = 'lowpass';
            hiss.frequency.value = 4500;
            const bus = ctx.createGain();
            bus.gain.value = 0;
            source.connect(body).connect(hiss).connect(bus).connect(this.sfxGain);
            source.start();
            this.gush = { source, bus, level: 0 };
        }
        const gush = this.gush;
        if (Math.abs(target - gush.level) < 0.01) return;
        gush.level = target;
        gush.bus.gain.setTargetAtTime(target * 0.35, ctx.currentTime, 0.25);
        if (target > 0) return;
        // Out of earshot: let it fade, then free it.
        setTimeout(() => {
            if (this.gush !== gush || gush.level > 0) return;
            gush.source.stop();
            gush.bus.disconnect();
            this.gush = null;
        }, 1500);
    }

    /** Play a notification chime. */
    triggerNotification(): void {
        const chime = this.pick('notify');
        if (!chime || !this.claimOneShot(chime.duration)) return;
        this.play(chime, { gain: 0.6 });
    }

    /** Play a siren when an emergency starts. */
    triggerEmergencyAlert(): void {
        const siren = this.pick('siren');
        if (!siren || !this.claimOneShot(siren.duration)) return;
        this.play(siren, { gain: 0.9, pan: rand(-0.4, 0.4) });
    }

    /** Play a construction placement sound (a hammer knock). */
    triggerConstruction(): void {
        if (!this.ctx) return;
        // Placing many tiles in one drag keeps the site going even when the
        // knock itself is dropped by the one-shot cap.
        this.activateConstructionAmbience();
        const knock = this.pick('build');
        if (!knock || !this.claimOneShot(knock.duration)) return;
        this.play(knock, { gain: 0.7, rate: rand(0.92, 1.08) });
    }

    private activateConstructionAmbience(): void {
        const wasActive = this.constructionActive;
        this.constructionActive = true;
        if (!wasActive) this.applyMix();
        if (this.constructionFadeTimer) clearTimeout(this.constructionFadeTimer);
        // The site falls quiet after 6 seconds without new building.
        this.constructionFadeTimer = setTimeout(() => {
            this.constructionFadeTimer = null;
            this.constructionActive = false;
            this.applyMix();
        }, 6000);
    }

    /** A footfall while exploring; strength 1 is a walking step. */
    triggerFootstep(surface: FootSurface, strength: number): void {
        if (!this.ctx || !this._enabled || this.ctx.state !== 'running') return;
        // Footsteps skip the one-shot cap: they are tiny and must never block a crash.
        const name = surface === 'grass' || surface === 'mud' ? 'stepGrass' : surface === 'wood' ? 'stepWood' : 'stepConcrete';
        this.play(this.pick(name), { gain: Math.min(1, (surface === 'mud' ? 0.43 : 0.32) * strength), rate: surface === 'mud' ? rand(0.62, 0.77) : rand(0.9, 1.08) });
    }

    // ---------------------------------------------------------------------------
    // Engine
    // ---------------------------------------------------------------------------

    /**
     * Follows the engine of the car, boat or helicopter being driven; null on
     * foot. Called every frame while exploring; the graph is touched only when
     * the note has changed audibly.
     */
    private hoofPhase = 0;
    private hoofLast = 0;
    private hoofBeats: number | null = null;
    private creakIn = 0;

    private stopHooves(): void {
        this.hoofBeats = null;
        this.hoofPhase = 0;
        this.hoofLast = 0;
    }

    /**
     * Hoof beats of a draft team, paced by its gait (slow and heavy for oxen), with an occasional
     * wooden-wheel creak. Built from the footstep recordings: a hard step for the hoof, a wooden one for the creak.
     */
    private updateHooves(state: Extract<EngineState, { kind: 'hooves' }>): void {
        const ctx = this.ctx!;
        const now = ctx.currentTime;
        const dt = this.hoofLast ? Math.min(0.1, now - this.hoofLast) : 0;
        this.hoofLast = now;
        if (state.beats !== undefined) {
            // Each hoof as it comes down, a little apart when several do at once.
            const beats = Math.min(4, Math.max(0, state.beats - (this.hoofBeats ?? state.beats)));
            this.hoofBeats = state.beats;
            for (let i = 0; i < beats; i++) {
                const strength = 0.55 + Math.min(0.6, state.kmh / 45);
                this.play(this.pick(state.rough ? 'stepGrass' : 'stepConcrete'),
                    { gain: 0.3 * strength, rate: 0.74 + 0.1 * Math.random(), delay: i * 0.035 });
            }
            return;
        }
        if (state.kmh < 0.4) { this.hoofPhase = 0; return; }
        // Strides per second: about 1 at a walk, rising toward 2.6 at a gallop; oxen slower.
        const rate = state.ox ? Math.min(1.2, 0.5 + state.kmh * 0.12) : Math.min(2.7, 0.5 + state.kmh * 0.065);
        this.hoofPhase += rate * dt;
        if (this.hoofPhase >= 1) {
            this.hoofPhase -= 1;
            const strength = Math.min(1.2, 0.45 + state.kmh / 30) * (state.ox ? 1.15 : 1);
            const hoof = state.rough ? 'stepGrass' : 'stepConcrete';
            this.play(this.pick(hoof), { gain: Math.min(0.5, 0.3 * strength), rate: state.ox ? 0.62 : 0.78 });
            // A pair of animals: the second hoof lands a beat later.
            this.play(this.pick(hoof), { gain: Math.min(0.35, 0.2 * strength), rate: state.ox ? 0.58 : 0.72, delay: 0.09 / Math.max(0.6, rate) });
        }
        this.creakIn -= dt;
        if (this.creakIn <= 0) {
            this.creakIn = 1.6 + Math.random() * 2.2;
            this.play(this.pick('stepWood'), { gain: 0.12, rate: 0.45 });
        }
    }

    updateEngine(state: EngineState | null): void {
        const ctx = this.ctx;
        if (!ctx || ctx.state !== 'running') return;
        if (state?.kind === 'hooves') {
            this.stopEngine();
            this.stopRotor();
            this.stopJet();
            this.updateHooves(state);
            return;
        }
        this.stopHooves();
        if (state?.kind === 'jet') {
            this.stopEngine();
            this.stopRotor();
            this.updateJet(state);
            return;
        }
        this.stopJet();
        if (state?.kind === 'rotor') {
            this.stopEngine();
            this.updateRotor(state);
            return;
        }
        this.stopRotor();
        if (!state || !state.running) {
            this.stopEngine();
            return;
        }
        const { id, profile } = resolveEngineProfile(state.kind === 'boat' ? 'boat' : state.model);
        if (!this.engine && !this.startEngine(id, profile)) return;
        const engine = this.engine!;
        if (this.engineStop) {
            clearTimeout(this.engineStop);
            this.engineStop = null;
        }
        if (engine.modelId !== id) {
            this.configureEngineProfile(engine, id, profile);
        }

        // Crossfade (equal power) between the two loops nearest the note. Only
        // those two are touched each frame, with one automation call per
        // parameter, so revving costs a handful of events a frame.
        const note = soundRpm(state.rpm, profile);
        const native = ENGINE_NATIVE_RPM;
        let k = 0;
        while (k < native.length - 2 && note > native[k + 1]) k++;
        const t = Math.max(0, Math.min(1, (note - native[k]) / (native[k + 1] - native[k])));
        const now = ctx.currentTime;
        engine.voices.forEach((voice, i) => {
            const level = i === k ? Math.cos(t * Math.PI / 2) : i === k + 1 ? Math.sin(t * Math.PI / 2) : 0;
            const last = this.applied.get(voice.gain) ?? 0;
            if (Math.abs(level - last) > 0.01 || (level === 0 && last !== 0)) {
                this.applied.set(voice.gain, level);
                voice.gain.gain.setTargetAtTime(level, now, 0.03);
            }
            if (level === 0) return;
            const rate = Math.max(0.25, Math.min(3.5, note / native[i]));
            if (Math.abs(rate / (this.engineRates[i] || 1) - 1) > 0.003) {
                // A voice coming in jumps straight to pitch; one already sounding slides.
                if (last === 0) voice.source.playbackRate.setValueAtTime(rate, now);
                else voice.source.playbackRate.setTargetAtTime(rate, now, 0.02);
                this.engineRates[i] = rate;
            }
        });

        // Under load the engine is louder and brighter; off the pedal it burbles.
        const revSpan = Math.max(1000, profile.redlineRpm - profile.idleRpm);
        const revs = Math.max(0, Math.min(1, (state.rpm - profile.idleRpm) / revSpan));
        const level = ((state.throttle ? 0.5 : 0.3) + 0.3 * revs) * profile.gain;
        if (Math.abs(level - (this.applied.get(engine.bus) ?? -1)) > 0.01) {
            this.applied.set(engine.bus, level);
            engine.bus.gain.setTargetAtTime(level, now, 0.05);
        }
        const cutoff = (state.throttle ? profile.cutoffLoad : profile.cutoffIdle)
            + profile.cutoffRevSpan * revs * (state.throttle ? 1 : 0.45);
        if (Math.abs(cutoff - this.engineCutoff) > 35) {
            this.engineCutoff = cutoff;
            engine.filter.frequency.setTargetAtTime(cutoff, now, 0.05);
        }

        // Synchronized cylinder harmonic layer (firing frequency + overtone)
        const firingHz = Math.max(14, Math.min(720, (Math.max(state.rpm, 300) / 1000) * profile.firingHzPer1k));
        if (Math.abs(firingHz - this.engineFiringHz) > 0.4) {
            this.engineFiringHz = firingHz;
            engine.osc1.frequency.setTargetAtTime(firingHz, now, 0.025);
            engine.osc2.frequency.setTargetAtTime(firingHz * profile.overtoneRatio, now, 0.025);
            engine.pulseLfo.frequency.setTargetAtTime(Math.max(4, firingHz * profile.pulseRateMult), now, 0.04);
        }
        const synthLevel = profile.synthMix * (0.45 + 0.55 * revs) * (state.throttle ? 1.15 : 0.72);
        if (Math.abs(synthLevel - (this.applied.get(engine.synthBus) ?? -1)) > 0.008) {
            this.applied.set(engine.synthBus, synthLevel);
            engine.synthBus.gain.setTargetAtTime(synthLevel, now, 0.04);
        }

        // Rhythmic cylinder pulse (strong at idle/low revs for V-twins & heavy diesels)
        const depth = profile.pulseDepth * (1 - 0.55 * revs);
        const pulseCenter = 1 - depth * 0.5;
        if (Math.abs(pulseCenter - (this.applied.get(engine.pulseBus) ?? -1)) > 0.01) {
            this.applied.set(engine.pulseBus, pulseCenter);
            engine.pulseBus.gain.setTargetAtTime(pulseCenter, now, 0.06);
            engine.pulseDepthGain.gain.setTargetAtTime(depth * 0.5, now, 0.06);
        }

        // Turbocharger spool whistle (lags slightly behind throttle/revs)
        const turboGain = profile.turboLevel > 0
            ? profile.turboLevel * (state.throttle ? 0.25 + 0.75 * revs : 0.1 * revs)
            : 0;
        if (Math.abs(turboGain - (this.applied.get(engine.turboGain) ?? -1)) > 0.005) {
            this.applied.set(engine.turboGain, turboGain);
            engine.turboGain.gain.setTargetAtTime(turboGain, now, 0.2);
        }
        if (profile.turboLevel > 0) {
            const turboHz = profile.turboBaseHz + profile.turboSpanHz * (revs * (state.throttle ? 1 : 0.65));
            if (Math.abs(turboHz - this.engineTurboHz) > 25) {
                this.engineTurboHz = turboHz;
                engine.turboOsc.frequency.setTargetAtTime(turboHz, now, 0.22);
            }
        }
    }

    /** Applies a vehicle's static timbre parameters to the live engine graph. */
    private configureEngineProfile(
        engine: NonNullable<SoundManager['engine']>,
        id: EngineModelId,
        profile: EngineProfile,
    ): void {
        const now = this.ctx!.currentTime;
        engine.modelId = id;
        engine.sampleBus.gain.setTargetAtTime(profile.sampleMix, now, 0.04);
        engine.shaper.curve = makeDriveCurve(profile.drive);
        engine.exhaustFilter.frequency.setTargetAtTime(profile.exhaustFreq, now, 0.04);
        engine.exhaustFilter.Q.setTargetAtTime(profile.exhaustQ, now, 0.04);
        engine.exhaustFilter.gain.setTargetAtTime(profile.exhaustGainDb, now, 0.04);
        engine.bassFilter.frequency.setTargetAtTime(profile.bassFreq, now, 0.04);
        engine.bassFilter.gain.setTargetAtTime(profile.bassGainDb, now, 0.04);
        engine.osc1.type = profile.oscType;
        engine.osc2.type = profile.overtoneType;
        engine.osc2Gain.gain.setTargetAtTime(profile.overtoneMix, now, 0.04);
        this.engineRates = [];
        this.engineCutoff = 0;
        this.engineFiringHz = 0;
        this.engineTurboHz = 0;
    }

    /** Starts the engine voices with a short fade in; false until the loops load. */
    private startEngine(id: EngineModelId, profile: EngineProfile): boolean {
        const ctx = this.ctx!;
        if (this.engineBuffers.length !== ENGINE_LOOPS.length) return false;
        const bus = ctx.createGain();
        bus.gain.value = 0;
        bus.connect(this.sfxGain);

        const pulseBus = ctx.createGain();
        pulseBus.gain.value = 1;
        pulseBus.connect(bus);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = profile.cutoffIdle;
        filter.Q.value = 0.7;

        const bassFilter = ctx.createBiquadFilter();
        bassFilter.type = 'lowshelf';
        bassFilter.frequency.value = profile.bassFreq;
        bassFilter.gain.value = profile.bassGainDb;

        const exhaustFilter = ctx.createBiquadFilter();
        exhaustFilter.type = 'peaking';
        exhaustFilter.frequency.value = profile.exhaustFreq;
        exhaustFilter.Q.value = profile.exhaustQ;
        exhaustFilter.gain.value = profile.exhaustGainDb;

        const shaper = ctx.createWaveShaper();
        shaper.curve = makeDriveCurve(profile.drive);
        shaper.oversample = '2x';

        shaper.connect(exhaustFilter).connect(bassFilter).connect(filter).connect(pulseBus);

        const sampleBus = ctx.createGain();
        sampleBus.gain.value = profile.sampleMix;
        sampleBus.connect(shaper);

        const voices = this.engineBuffers.map(buffer => {
            const gain = ctx.createGain();
            gain.gain.value = 0;
            gain.connect(sampleBus);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            source.connect(gain);
            source.start(0, Math.random() * buffer.duration);
            return { source, gain };
        });

        // Synchronized harmonic cylinder layer
        const synthBus = ctx.createGain();
        synthBus.gain.value = 0;
        synthBus.connect(shaper);

        const osc1 = ctx.createOscillator();
        osc1.type = profile.oscType;
        osc1.frequency.value = (profile.idleRpm / 1000) * profile.firingHzPer1k;
        osc1.connect(synthBus);
        osc1.start();

        const osc2Gain = ctx.createGain();
        osc2Gain.gain.value = profile.overtoneMix;
        osc2Gain.connect(synthBus);
        const osc2 = ctx.createOscillator();
        osc2.type = profile.overtoneType;
        osc2.frequency.value = osc1.frequency.value * profile.overtoneRatio;
        osc2.connect(osc2Gain);
        osc2.start();

        // Firing-rate amplitude modulation for V-twin lope & heavy diesel chug
        const pulseLfo = ctx.createOscillator();
        pulseLfo.type = 'sine';
        pulseLfo.frequency.value = Math.max(4, osc1.frequency.value * profile.pulseRateMult);
        const pulseDepthGain = ctx.createGain();
        pulseDepthGain.gain.value = 0;
        pulseLfo.connect(pulseDepthGain).connect(pulseBus.gain);
        pulseLfo.start();

        // Turbocharger spool whistle
        const turboGain = ctx.createGain();
        turboGain.gain.value = 0;
        turboGain.connect(bus);
        const turboOsc = ctx.createOscillator();
        turboOsc.type = 'sine';
        turboOsc.frequency.value = profile.turboBaseHz;
        turboOsc.connect(turboGain);
        turboOsc.start();

        this.engine = {
            modelId: id,
            bus,
            pulseBus,
            sampleBus,
            synthBus,
            shaper,
            exhaustFilter,
            bassFilter,
            filter,
            voices,
            osc1,
            osc2,
            osc2Gain,
            pulseLfo,
            pulseDepthGain,
            turboOsc,
            turboGain,
        };
        this.engineRates = [];
        this.engineCutoff = profile.cutoffIdle;
        this.engineFiringHz = 0;
        this.engineTurboHz = 0;
        return true;
    }

    /** Fades the engine out, then frees its voices. */
    private stopEngine(): void {
        const engine = this.engine;
        if (!engine || this.engineStop || !this.ctx) return;
        glide(this.ctx, engine.bus.gain, 0, 0.35);
        this.applied.delete(engine.bus);
        this.engineStop = setTimeout(() => {
            this.engineStop = null;
            if (this.engine !== engine) return;
            for (const { source } of engine.voices) source.stop();
            engine.osc1.stop();
            engine.osc2.stop();
            engine.pulseLfo.stop();
            engine.turboOsc.stop();
            engine.bus.disconnect();
            for (const { gain } of engine.voices) this.applied.delete(gain);
            this.applied.delete(engine.synthBus);
            this.applied.delete(engine.pulseBus);
            this.applied.delete(engine.turboGain);
            this.engine = null;
        }, 500);
    }

    /**
     * The helicopter: one rotor loop whose speed and loudness follow the
     * rotor (idling on the ground or flying), climb and airspeed. It spools
     * up when started.
     */
    private updateRotor(state: Extract<EngineState, { kind: 'rotor' }>): void {
        const ctx = this.ctx!;
        if (!this.rotorBuffer) return;
        if (this.rotorStop) {
            clearTimeout(this.rotorStop);
            this.rotorStop = null;
        }
        const now = ctx.currentTime;
        if (!this.rotor) {
            const bus = ctx.createGain();
            bus.gain.value = 0;
            bus.connect(this.sfxGain);
            const source = ctx.createBufferSource();
            source.buffer = this.rotorBuffer;
            source.loop = true;
            source.playbackRate.value = 0.5;
            source.connect(bus);
            source.start(0, Math.random() * this.rotorBuffer.duration);
            this.rotor = { bus, source, rate: 0.5, level: 0 };
        }
        const rotor = this.rotor;
        const climb = Math.max(0, state.lift);
        const rate = (state.light ? 1.25 : 1) * (0.78 + 0.18 * state.spin + 0.07 * state.lift + 0.04 * state.speed);
        const level = 0.4 + 0.3 * state.spin + 0.2 * climb + 0.1 * state.speed;
        // Slow time constants: rotors spool, they do not snap.
        if (Math.abs(rate / rotor.rate - 1) > 0.003) {
            rotor.rate = rate;
            rotor.source.playbackRate.setTargetAtTime(rate, now, 0.6);
        }
        if (Math.abs(level - rotor.level) > 0.01) {
            rotor.level = level;
            rotor.bus.gain.setTargetAtTime(level, now, 0.4);
        }
    }

    /** Spools the rotor down, then frees it. */
    private stopRotor(): void {
        const rotor = this.rotor;
        if (!rotor || this.rotorStop || !this.ctx) return;
        const now = this.ctx.currentTime;
        rotor.source.playbackRate.cancelScheduledValues(now);
        rotor.source.playbackRate.setTargetAtTime(0.45, now, 0.8);
        rotor.bus.gain.cancelScheduledValues(now);
        rotor.bus.gain.setTargetAtTime(0, now, 0.5);
        rotor.rate = 0.45;
        rotor.level = 0;
        this.rotorStop = setTimeout(() => {
            this.rotorStop = null;
            if (this.rotor !== rotor) return;
            rotor.source.stop();
            rotor.bus.disconnect();
            this.rotor = null;
        }, 2500);
    }

    /**
     * The jetpack: looped noise, made on the spot rather than loaded. A
     * lowpassed hiss opens up and a band of low roar swells with thrust;
     * idling through a glide it falls to a soft hiss.
     */
    private updateJet(state: Extract<EngineState, { kind: 'jet' }>): void {
        const ctx = this.ctx!;
        if (this.jetStop) {
            clearTimeout(this.jetStop);
            this.jetStop = null;
        }
        const now = ctx.currentTime;
        if (!this.jet) {
            const length = ctx.sampleRate * 2;
            const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
            const data = buffer.getChannelData(0);
            // Slightly brown noise: rougher and less hissy than white.
            let last = 0;
            for (let i = 0; i < length; i++) {
                last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
                data[i] = last * 1.6;
            }
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            const bus = ctx.createGain();
            bus.gain.value = 0;
            bus.connect(this.sfxGain);
            const hiss = ctx.createBiquadFilter();
            hiss.type = 'lowpass';
            hiss.frequency.value = 500;
            hiss.Q.value = 0.8;
            source.connect(hiss).connect(bus);
            const band = ctx.createBiquadFilter();
            band.type = 'bandpass';
            band.frequency.value = 110;
            band.Q.value = 1.2;
            const roar = ctx.createGain();
            roar.gain.value = 0;
            source.connect(band).connect(roar).connect(bus);
            source.start(0, Math.random() * buffer.duration);
            this.jet = { bus, hiss, roar, source, level: 0, cutoff: 500 };
        }
        const jet = this.jet;
        const power = Math.max(0, Math.min(1, state.power));
        const level = 0.08 + 0.5 * power;
        const cutoff = 450 + 2600 * power * power;
        // Quick time constants: a jet lights and cuts with a whoosh.
        if (Math.abs(level - jet.level) > 0.01) {
            jet.level = level;
            jet.bus.gain.setTargetAtTime(level, now, 0.08);
            jet.roar.gain.setTargetAtTime(2.5 * power, now, 0.08);
        }
        if (Math.abs(cutoff - jet.cutoff) > 30) {
            jet.cutoff = cutoff;
            jet.hiss.frequency.setTargetAtTime(cutoff, now, 0.08);
        }
    }

    /** Fades the jetpack out, then frees it. */
    private stopJet(): void {
        const jet = this.jet;
        if (!jet || this.jetStop || !this.ctx) return;
        jet.bus.gain.cancelScheduledValues(this.ctx.currentTime);
        jet.bus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
        jet.level = 0;
        this.jetStop = setTimeout(() => {
            this.jetStop = null;
            if (this.jet !== jet) return;
            jet.source.stop();
            jet.bus.disconnect();
            this.jet = null;
        }, 800);
    }

    /** Every so often, a car horn somewhere nearby when traffic is close. */
    private scheduleHorn(): void {
        if (this.hornTimer) return;
        this.hornTimer = setTimeout(() => {
            this.hornTimer = null;
            if (!this.ctx || this.ctx.state !== 'running' || document.visibilityState !== 'visible') return;
            const near = this.trafficNearLevel();
            const horn = this.pick('horn');
            if (horn && this._ambienceOn && near > 0.2 && Math.random() < near && this.claimOneShot(1.2)) {
                // A short beep, sometimes two, from a random direction.
                const gain = rand(0.12, 0.3) * near;
                const pan = rand(-0.8, 0.8);
                const rate = rand(0.9, 1.1);
                const out = this.ambienceGain;
                this.play(horn, { gain, pan, rate, offset: rand(0, 1), length: rand(0.18, 0.5), out });
                if (Math.random() < 0.35) this.play(horn, { gain, pan, rate, offset: rand(0, 1), length: rand(0.12, 0.25), delay: 0.6, out });
            }
            this.scheduleHorn();
        }, rand(7, 20) * 1000);
    }

    // ---------------------------------------------------------------------------
    // Mix
    // ---------------------------------------------------------------------------

    /** Update the zoom factor. Called each frame from game loop. */
    updateZoom(frustumSize: number): void {
        // frustumSize ranges from 5 (close) to 120 (far)
        this.zoomFactor = Math.max(0, Math.min(1, 1 - (frustumSize - 5) / 115));
        this.applyMix();
    }

    /** Update traffic intensity based on road count. */
    updateTrafficLevel(roadCount: number): void {
        this.updateScene({ roads: roadCount });
    }

    /** Update what the ambience follows. Called each frame from game loop. */
    updateScene(scene: Partial<SoundScene>): void {
        Object.assign(this.scene, scene);
        this.applyMix();
    }

    private closeness(): number {
        return this.scene.exploring ? 1 : this.zoomFactor;
    }

    private trafficNearLevel(): number {
        const traffic = Math.min(1, this.scene.roads / 50);
        return traffic * this.closeness() ** 1.5;
    }

    /** Sends a level to a gain only when it has moved audibly. */
    private setLevel(gain: GainNode | undefined, level: number, seconds = 0.4): void {
        if (!gain || !this.ctx) return;
        const last = this.applied.get(gain);
        if (last !== undefined && Math.abs(level - last) < 0.01) return;
        this.applied.set(gain, level);
        glide(this.ctx, gain.gain, level, seconds);
    }

    /**
     * Sets every layer's level from zoom and the scene. Called every frame,
     * so it only touches the audio graph when a level has moved audibly.
     */
    private applyMix(): void {
        if (!this.ctx || this.ctx.state !== 'running') return;
        const { exploring, coast, nearWater } = this.scene;
        const z = this.closeness();
        const traffic = Math.min(1, this.scene.roads / 50);
        const parks = Math.min(1, this.scene.parks / 8);

        // Music comes forward as the view pulls back; quieter at street level.
        this.setLevel(this.musicBus, exploring ? 0.5 : 0.65 + 0.35 * (1 - z), 1);

        // Far away the city is a hum; close up it is passing cars.
        this.setLevel(this.loops.get('cityHum'), traffic > 0 ? (0.2 + 0.5 * Math.sqrt(traffic)) * (1 - 0.5 * z) : 0, 1);
        this.setLevel(this.loops.get('trafficNear'), 0.85 * this.trafficNearLevel(), 0.6);
        this.setLevel(this.loops.get('birds'), (0.12 + 0.6 * parks) * z * (1 - 0.4 * traffic * z), 1);
        const waves = !coast ? 0 : exploring ? nearWater : 0.2 + 0.35 * z;
        this.setLevel(this.loops.get('waves'), 0.9 * waves, 1);
        this.setLevel(this.loops.get('construction'), this.constructionActive ? 0.45 + 0.4 * z : 0, this.constructionActive ? 0.5 : 2);
    }

    // ---------------------------------------------------------------------------
    // Volume Controls
    // ---------------------------------------------------------------------------

    setEnabled(enabled: boolean): void {
        this._enabled = enabled;
        if (!this.ctx) return;
        glide(this.ctx, this.masterGain.gain, enabled ? this._masterVolume : 0);
        if (enabled) {
            this.syncRunning();
        } else {
            // Let the fade finish, then stop the audio thread entirely.
            setTimeout(() => this.syncRunning(), 150);
        }
    }

    setMasterVolume(v: number): void {
        this._masterVolume = v;
        if (this.ctx && this._enabled) glide(this.ctx, this.masterGain.gain, v);
    }

    setMusicVolume(v: number): void {
        this._musicVolume = v;
        if (this.ctx) glide(this.ctx, this.musicGain.gain, this.musicLevel());
    }

    setSfxVolume(v: number): void {
        this._sfxVolume = v;
        if (this.ctx) glide(this.ctx, this.sfxGain.gain, this.sfxLevel());
    }

    /** City noise: the ambience loops and passing horns. */
    setAmbienceVolume(v: number): void {
        this._ambienceVolume = v;
        if (this.ctx) glide(this.ctx, this.ambienceGain.gain, this.ambienceLevel());
    }

    /** Switches music on or off; off also stops streaming the track. */
    setMusicEnabled(on: boolean): void {
        if (this._musicOn === on) return;
        this._musicOn = on;
        if (!this.ctx) return;
        glide(this.ctx, this.musicGain.gain, this.musicLevel());
        if (on) this.syncRunning();
        else this.pauseMusic();
    }

    /** Switches one-shots, footsteps and engines on or off. */
    setSfxEnabled(on: boolean): void {
        this._sfxOn = on;
        if (this.ctx) glide(this.ctx, this.sfxGain.gain, this.sfxLevel());
    }

    /** Switches city noise (ambience loops and horns) on or off. */
    setAmbienceEnabled(on: boolean): void {
        this._ambienceOn = on;
        if (this.ctx) glide(this.ctx, this.ambienceGain.gain, this.ambienceLevel());
    }

    private musicLevel(): number { return this._musicOn ? this._musicVolume : 0; }
    private sfxLevel(): number { return this._sfxOn ? this._sfxVolume : 0; }
    private ambienceLevel(): number { return this._ambienceOn ? this._ambienceVolume : 0; }
}
