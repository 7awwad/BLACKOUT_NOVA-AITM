'use client';
// Big-screen sound, synthesised with Web Audio so there are no files to load.
// Browsers only allow audio after a click, so the screen asks once.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

export function enableSound(): boolean {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!ctx) { ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination); }
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  } catch { return false; }
}
export function soundReady() { return !!ctx && ctx.state === 'running'; }

function tone(freq: number, start: number, dur: number, type: OscillatorType, peak: number, endFreq?: number) {
  if (!ctx || !master) return;
  const t0 = ctx.currentTime + start;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.02, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
}

function noise(start: number, dur: number, peak: number, cutoff = 1200) {
  if (!ctx || !master) return;
  const t0 = ctx.currentTime + start;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(master); src.start(t0);
}

export const sfx = {
  /** Mains hum that sags and dies, with the clunk of a breaker. */
  blackout() {
    noise(0, 0.12, 0.9, 3000);
    tone(100, 0.02, 1.8, 'sawtooth', 0.35, 28);
    tone(50, 0.02, 2.2, 'sine', 0.5, 18);
    noise(1.9, 0.5, 0.25, 400);
  },
  /** Stadium horn for a goal. */
  horn() {
    for (const f of [233, 294, 349]) tone(f, 0, 0.9, 'sawtooth', 0.16);
    for (const f of [233, 294, 349]) tone(f, 1.0, 0.6, 'sawtooth', 0.14);
  },
  /** A new game arrives. */
  chime() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.5, 'triangle', 0.22)); },
  /** Last-minute clock. */
  tick(high: boolean) { tone(high ? 1600 : 1200, 0, 0.04, 'square', 0.12); },
  go() { tone(880, 0, 0.28, 'square', 0.25); tone(1320, 0, 0.28, 'sine', 0.2); },
  decoy() { tone(140, 0, 0.35, 'sawtooth', 0.3); },
  winner() { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, i === 4 ? 1.2 : 0.3, 'triangle', 0.28)); },
};
