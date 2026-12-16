/**
 * Every sound is synthesised with Web Audio: no audio files, nothing to license.
 * Voices go through a small mix bus: a dry path, a short generated room reverb, and a gentle compressor
 * that glues them together and keeps peaks polite on booth speakers.
 */
let ctx: AudioContext | undefined;
let dry: GainNode | undefined;
let wet: GainNode | undefined;
let muted = false;

export const isMuted = () => muted;
export function toggleMute(): boolean {
  muted = !muted;
  return muted;
}

/** A decaying stereo noise burst: a cheap, pleasant small-room impulse response. */
function impulse(c: AudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2;
  }
  return buf;
}

function bus(): AudioContext | undefined {
  if (muted) return undefined;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 12;
      comp.ratio.value = 3;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;
      const master = ctx.createGain();
      master.gain.value = 1.15;
      comp.connect(master).connect(ctx.destination);
      dry = ctx.createGain();
      dry.connect(comp);
      const verb = ctx.createConvolver();
      verb.buffer = impulse(ctx, 1.3);
      wet = ctx.createGain();
      wet.gain.value = 0.22;
      wet.connect(verb).connect(comp);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return undefined; // audio blocked: play on silently
  }
}

interface Voice {
  type?: OscillatorType;
  freq: number;
  endFreq?: number;
  dur: number;
  gain: number;
  /** seconds from now */
  at?: number;
  attack?: number;
  /** cents, for a second detuned oscillator that thickens the tone */
  detune?: number;
  /** 0..1 send to the reverb */
  verb?: number;
  /** stereo position -1..1 */
  pan?: number;
}

function voice(v: Voice): void {
  const c = bus();
  if (!c) return;
  const t = c.currentTime + (v.at ?? 0);
  const amp = c.createGain();
  const atk = v.attack ?? 0.006;
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(v.gain, t + atk);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + v.dur);
  const pan = c.createStereoPanner();
  pan.pan.value = v.pan ?? 0;
  amp.connect(pan);
  pan.connect(dry!);
  if (v.verb) {
    const send = c.createGain();
    send.gain.value = v.verb;
    pan.connect(send).connect(wet!);
  }
  for (const cents of v.detune ? [-v.detune, v.detune] : [0]) {
    const osc = c.createOscillator();
    osc.type = v.type ?? 'sine';
    osc.detune.value = cents;
    osc.frequency.setValueAtTime(v.freq, t);
    if (v.endFreq) osc.frequency.exponentialRampToValueAtTime(v.endFreq, t + v.dur);
    osc.connect(amp);
    osc.start(t);
    osc.stop(t + v.dur + 0.03);
  }
}

/** Filtered noise: air for the whoosh, grit for the thud. */
function noise(o: { dur: number; gain: number; from: number; to: number; q?: number; at?: number; verb?: number; type?: BiquadFilterType }): void {
  const c = bus();
  if (!c) return;
  const t = c.currentTime + (o.at ?? 0);
  const len = Math.ceil(c.sampleRate * o.dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.Q.value = o.q ?? 1.2;
  f.frequency.setValueAtTime(o.from, t);
  f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
  const amp = c.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(o.gain, t + o.dur * 0.35);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(amp).connect(dry!);
  if (o.verb) {
    const send = c.createGain();
    send.gain.value = o.verb;
    amp.connect(send).connect(wet!);
  }
  src.start(t);
  src.stop(t + o.dur + 0.02);
}

/** Short tick while the hidden number counts up; pitch rises with progress. */
export const tick = (progress: number) =>
  voice({ type: 'square', freq: 300 + 600 * progress, dur: 0.04, gain: 0.02, attack: 0.002 });

/** Right answer: a bright two-note bell, one semitone higher per streak point. */
export function chime(streak: number): void {
  const base = 523.25 * 2 ** (Math.min(streak, 24) / 12);
  voice({ type: 'triangle', freq: base, dur: 0.32, gain: 0.12, detune: 6, verb: 0.5, pan: -0.15 });
  voice({ type: 'sine', freq: base * 2, dur: 0.18, gain: 0.04, verb: 0.4 });
  voice({ type: 'triangle', freq: base * 1.5, dur: 0.45, gain: 0.1, detune: 6, verb: 0.6, at: 0.085, pan: 0.15 });
  voice({ type: 'sine', freq: base * 3, dur: 0.25, gain: 0.025, verb: 0.6, at: 0.085 });
}

/** Wrong answer or time out: a falling buzz with a low body and a gritty hit. */
export function thud(): void {
  voice({ type: 'sawtooth', freq: 190, endFreq: 48, dur: 0.5, gain: 0.08, detune: 18, verb: 0.3 });
  voice({ type: 'sine', freq: 110, endFreq: 40, dur: 0.45, gain: 0.2 });
  noise({ dur: 0.22, gain: 0.08, from: 1800, to: 200, type: 'lowpass', q: 0.7 });
}

/** New round: a rising air sweep under a tonal swoop. */
export function whoosh(): void {
  noise({ dur: 0.6, gain: 0.09, from: 350, to: 5200, q: 1.6, verb: 0.5 });
  voice({ type: 'sine', freq: 220, endFreq: 880, dur: 0.5, gain: 0.06, verb: 0.4 });
  voice({ type: 'triangle', freq: 880, dur: 0.5, gain: 0.05, detune: 8, verb: 0.7, at: 0.42 });
}

/** Streak milestone: a quick rising arpeggio that lands on a held major chord. */
export function fanfare(): void {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
    voice({ type: 'triangle', freq: f, dur: 0.2, gain: 0.08, detune: 5, verb: 0.5, at: i * 0.075, pan: -0.3 + i * 0.2 }));
  [523.25, 659.25, 783.99, 1046.5].forEach((f) =>
    voice({ type: 'triangle', freq: f, dur: 0.9, gain: 0.045, detune: 7, verb: 0.8, at: 0.3, attack: 0.02 }));
  noise({ dur: 0.5, gain: 0.03, from: 6000, to: 9000, q: 0.8, at: 0.3, verb: 0.6, type: 'highpass' });
}

/** Picking a game on the title screen. */
export function select(): void {
  voice({ type: 'triangle', freq: 660, endFreq: 990, dur: 0.16, gain: 0.1, detune: 6, verb: 0.4 });
  voice({ type: 'sine', freq: 1320, dur: 0.22, gain: 0.03, verb: 0.6, at: 0.06 });
}
