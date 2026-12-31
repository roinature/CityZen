/** The mission's sounds, made on the spot with Web Audio: nothing to download. */
export class MissionSound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private rumble!: GainNode;
  muted = false;

  /** Browsers only allow sound after a click. */
  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = this.ctx = new AudioContext();
    this.out = ctx.createGain(); this.out.gain.value = this.muted ? 0 : 0.7; this.out.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const loop = (frequency: number, gain: number) => {
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), level = ctx.createGain();
      source.buffer = this.noise; source.loop = true;
      filter.type = 'lowpass'; filter.frequency.value = frequency; level.gain.value = gain;
      source.connect(filter).connect(level).connect(this.out); source.start();
      return level;
    };
    const wind = loop(320, 0.07), sway = ctx.createOscillator(), depth = ctx.createGain();
    sway.frequency.value = 0.11; depth.gain.value = 0.035;
    sway.connect(depth).connect(wind.gain); sway.start();
    this.rumble = loop(120, 0);
  }
  stop(): void { void this.ctx?.close(); this.ctx = null; }
  toggle(): boolean {
    this.muted = !this.muted;
    if (this.ctx) this.out.gain.value = this.muted ? 0 : 0.7;
    return this.muted;
  }
  private hiss(frequency: number, gain: number, seconds: number, type: BiquadFilterType = 'lowpass', delay = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const at = ctx.currentTime + delay, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), level = ctx.createGain();
    source.buffer = this.noise; filter.type = type; filter.frequency.value = frequency;
    level.gain.setValueAtTime(gain, at); level.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    source.connect(filter).connect(level).connect(this.out);
    source.start(at, Math.random() * 1.5, seconds);
  }
  private tone(from: number, to: number, gain: number, seconds: number, type: OscillatorType = 'sine'): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const at = ctx.currentTime, osc = ctx.createOscillator(), level = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(from, at); osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
    level.gain.setValueAtTime(gain, at); level.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    osc.connect(level).connect(this.out); osc.start(at); osc.stop(at + seconds);
  }
  /** `near` 0..1: how close the train is. */
  train(near: number): void { if (this.ctx) this.rumble.gain.setTargetAtTime(near * 1.6, this.ctx.currentTime, 0.3); }
  step(loud: number): void { this.hiss(650 + Math.random() * 300, 0.04 + loud * 0.14, 0.12); }
  shot(distance: number): void {
    const g = Math.max(0.12, 1 - distance / 80);
    this.hiss(3200, g * 0.8, 0.16); this.hiss(700, g * 0.45, 0.9); this.tone(150, 45, g * 0.5, 0.18);
  }
  explosion(): void { this.hiss(420, 1.6, 3.4); this.hiss(2400, 0.7, 0.5); this.tone(75, 24, 1.1, 1.8); this.hiss(1800, 0.18, 2.6, 'bandpass', 0.7); }
  spotted(): void { this.tone(520, 700, 0.13, 0.22, 'triangle'); }
  hurt(): void { this.tone(170, 70, 0.4, 0.25); }
  click(): void { this.hiss(2800, 0.16, 0.05, 'bandpass'); }
  reload(): void { this.click(); this.hiss(2200, 0.16, 0.07, 'bandpass', 0.8); this.hiss(2600, 0.18, 0.06, 'bandpass', 1.9); }
  thud(): void { this.hiss(260, 0.5, 0.22); }
}
