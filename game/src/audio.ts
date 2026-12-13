/** Every sound is synthesised with Web Audio: no audio files, nothing to license. */
let ctx: AudioContext | undefined;
let muted = false;

export const isMuted = () => muted;
export function toggleMute(): boolean {
  muted = !muted;
  return muted;
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, endFreq?: number): void {
  if (muted) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  } catch {
    /* audio blocked: play on silently */
  }
}

/** Short tick while the hidden number counts up; pitch rises with progress. */
export const tick = (progress: number) => tone(260 + 520 * progress, 0.035, 'square', 0.025);

/** Right answer: a two-note chime one semitone higher per streak point. */
export function chime(streak: number): void {
  const base = 523.25 * 2 ** (Math.min(streak, 24) / 12);
  tone(base, 0.2, 'triangle', 0.13);
  setTimeout(() => tone(base * 1.5, 0.28, 'triangle', 0.11), 90);
}

/** Wrong answer or time out. */
export const thud = () => tone(170, 0.4, 'sawtooth', 0.09, 45);

/** New level: a quick rising sweep. */
export const whoosh = () => tone(220, 0.45, 'sine', 0.08, 880);

/** Streak milestone: a quick rising arpeggio. */
export const fanfare = () => {
  [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'triangle', 0.09), i * 85));
};

/** Picking a game on the title screen. */
export const select = () => tone(660, 0.12, 'triangle', 0.1, 990);
