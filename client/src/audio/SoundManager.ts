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
 *
 * Mixing follows zoom: zoomFactor 1 is fully zoomed in (or exploring at
 * street level), 0 is zoomed out, where the city melts into a hum and the
 * music comes forward.
 */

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
} as const;
type SfxName = keyof typeof SFX;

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

export class SoundManager {
    private ctx: AudioContext | null = null;
    private masterGain!: GainNode;
    private musicGain!: GainNode;
    private sfxGain!: GainNode;
    /** Music level set by the mix, under the player's music volume. */
    private musicBus!: GainNode;
    private ambienceBus!: GainNode;

    // User-configurable volumes (0-1)
    private _masterVolume = 0.5;
    private _musicVolume = 0.7;
    private _sfxVolume = 0.8;
    private _enabled = true;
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
        this.musicGain.gain.value = this._musicVolume;
        this.musicGain.connect(this.masterGain);
        this.musicBus = ctx.createGain();
        this.musicBus.connect(this.musicGain);

        this.sfxGain = ctx.createGain();
        this.sfxGain.gain.value = this._sfxVolume;
        this.sfxGain.connect(this.masterGain);
        this.ambienceBus = ctx.createGain();
        this.ambienceBus.connect(this.sfxGain);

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
            this.startMusic();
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
    private play(buffer: AudioBuffer | null, opts: { gain?: number; rate?: number; pan?: number; delay?: number; offset?: number; length?: number } = {}): void {
        const ctx = this.ctx;
        if (!ctx || !buffer) return;
        const { gain = 1, rate = 1, pan = 0, delay = 0, offset = 0, length } = opts;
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
        tail.connect(this.sfxGain);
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

    /** Every so often, a car horn somewhere nearby when traffic is close. */
    private scheduleHorn(): void {
        if (this.hornTimer) return;
        this.hornTimer = setTimeout(() => {
            this.hornTimer = null;
            if (!this.ctx || this.ctx.state !== 'running' || document.visibilityState !== 'visible') return;
            const near = this.trafficNearLevel();
            const horn = this.pick('horn');
            if (horn && near > 0.2 && Math.random() < near && this.claimOneShot(1.2)) {
                // A short beep, sometimes two, from a random direction.
                const gain = rand(0.12, 0.3) * near;
                const pan = rand(-0.8, 0.8);
                const rate = rand(0.9, 1.1);
                this.play(horn, { gain, pan, rate, offset: rand(0, 1), length: rand(0.18, 0.5) });
                if (Math.random() < 0.35) this.play(horn, { gain, pan, rate, offset: rand(0, 1), length: rand(0.12, 0.25), delay: 0.6 });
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
        if (this.ctx) glide(this.ctx, this.musicGain.gain, v);
    }

    setSfxVolume(v: number): void {
        this._sfxVolume = v;
        if (this.ctx) glide(this.ctx, this.sfxGain.gain, v);
    }
}
