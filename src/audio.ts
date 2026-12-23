/**
 * Procedural Web Audio engine — zero asset files, so the single-file build
 * stays intact. Every sound is synthesized on the fly: UI blips, gunfire,
 * explosions, the alarm siren, body thuds and the outcome stingers.
 *
 * Browsers require a user gesture before audio starts, so call `unlock()`
 * from the first pointerdown/keydown (App wires this once).
 */

export type SfxName =
  | "click"
  | "gunshot"
  | "explosion"
  | "knife"
  | "alarm"
  | "thud"
  | "pickup"
  | "beep"
  | "lure"
  | "success"
  | "fail"
  | "warn";

const MUTED_KEY = "commandos.muted";

type Synth = (ctx: AudioContext, dest: AudioNode, at: number) => void;

let noise: AudioBuffer | null = null;
function noiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === ctx.sampleRate) return noise;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise = buffer;
  return buffer;
}

function env(ctx: AudioContext, dest: AudioNode, at: number, peak: number, attack: number, decay: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  gain.connect(dest);
  return gain;
}

function tone(
  ctx: AudioContext,
  dest: AudioNode,
  at: number,
  type: OscillatorType,
  freqA: number,
  freqB: number,
  peak: number,
  attack: number,
  decay: number,
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freqA, at);
  if (freqB !== freqA) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqB), at + attack + decay);
  osc.connect(env(ctx, dest, at, peak, attack, decay));
  osc.start(at);
  osc.stop(at + attack + decay + 0.05);
}

function burst(
  ctx: AudioContext,
  dest: AudioNode,
  at: number,
  peak: number,
  decay: number,
  filterType: BiquadFilterType,
  freqA: number,
  freqB: number,
  q = 1,
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(freqA, at);
  if (freqB !== freqA) filter.frequency.exponentialRampToValueAtTime(Math.max(10, freqB), at + decay);
  src.connect(filter);
  filter.connect(env(ctx, dest, at, peak, 0.008, decay));
  src.start(at);
  src.stop(at + decay + 0.1);
}

const SYNTHS: Record<SfxName, Synth> = {
  click: (ctx, dest, at) => tone(ctx, dest, at, "triangle", 1350, 900, 0.1, 0.004, 0.045),
  gunshot: (ctx, dest, at) => {
    burst(ctx, dest, at, 0.5, 0.16, "lowpass", 3600, 380);
    tone(ctx, dest, at, "square", 170, 48, 0.28, 0.004, 0.1);
  },
  explosion: (ctx, dest, at) => {
    burst(ctx, dest, at, 0.7, 0.85, "lowpass", 1100, 110);
    tone(ctx, dest, at, "sine", 78, 32, 0.5, 0.01, 0.55);
  },
  knife: (ctx, dest, at) => burst(ctx, dest, at, 0.34, 0.14, "bandpass", 4600, 950, 2.2),
  alarm: (ctx, dest, at) => {
    const osc = ctx.createOscillator();
    osc.type = "square";
    for (let i = 0; i < 9; i++) osc.frequency.setValueAtTime(i % 2 ? 660 : 880, at + i * 0.17);
    const gain = env(ctx, dest, at, 0.14, 0.03, 1.5);
    osc.connect(gain);
    osc.start(at);
    osc.stop(at + 1.65);
  },
  thud: (ctx, dest, at) => {
    tone(ctx, dest, at, "sine", 96, 52, 0.5, 0.006, 0.2);
    burst(ctx, dest, at, 0.2, 0.08, "lowpass", 500, 200);
  },
  pickup: (ctx, dest, at) => burst(ctx, dest, at, 0.2, 0.1, "bandpass", 1700, 900, 1.4),
  beep: (ctx, dest, at) => tone(ctx, dest, at, "square", 1050, 1050, 0.14, 0.004, 0.07),
  lure: (ctx, dest, at) => {
    tone(ctx, dest, at, "square", 1400, 1400, 0.12, 0.004, 0.05);
    tone(ctx, dest, at + 0.12, "square", 1000, 1000, 0.12, 0.004, 0.05);
    tone(ctx, dest, at + 0.24, "square", 1400, 1400, 0.12, 0.004, 0.05);
  },
  success: (ctx, dest, at) => {
    [523.25, 659.25, 783.99].forEach((freq, i) => tone(ctx, dest, at + i * 0.11, "triangle", freq, freq, 0.16, 0.01, 0.16));
  },
  fail: (ctx, dest, at) => {
    [392, 311.13].forEach((freq, i) => tone(ctx, dest, at + i * 0.2, "triangle", freq, freq, 0.16, 0.01, 0.24));
  },
  warn: (ctx, dest, at) => {
    tone(ctx, dest, at, "square", 620, 620, 0.16, 0.005, 0.09);
    tone(ctx, dest, at + 0.14, "square", 620, 620, 0.16, 0.005, 0.09);
  },
};

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private windStarted = false;
  private unlocked = false;
  private muted = readMuted();

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(value: boolean): void {
    this.muted = value;
    try {
      localStorage.setItem(MUTED_KEY, value ? "1" : "0");
    } catch {
      /* private mode */
    }
    if (value) {
      if (this.master && this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    } else {
      const ctx = this.ensure();
      if (this.master && ctx) this.master.gain.setTargetAtTime(1, ctx.currentTime, 0.04);
      if (this.unlocked) this.startWind();
    }
  }

  /** Resume/start the context from a user gesture; begins the wind ambience. */
  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    const ctx = this.ensure();
    if (ctx && !this.muted) this.startWind();
  }

  play(name: SfxName): void {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    try {
      SYNTHS[name](ctx, this.master, ctx.currentTime + 0.001);
    } catch {
      /* never let audio break gameplay */
    }
  }

  private ensure(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    try {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 1;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      return ctx;
    } catch {
      return null;
    }
  }

  /** Quiet filtered-noise breeze — the battlefield's bed layer. Idempotent. */
  private startWind(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.windStarted) return;
    this.windStarted = true;
    try {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 420;
      const gain = ctx.createGain();
      gain.gain.value = 0.016;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.007;
      lfo.connect(lfoDepth);
      lfoDepth.connect(gain.gain);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start();
      lfo.start();
    } catch {
      /* ambience is optional */
    }
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === "1";
  } catch {
    return false;
  }
}

export const audio = new AudioEngine();
