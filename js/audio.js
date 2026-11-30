// Synthetisierter Sound (WebAudio) – keine Audiodateien nötig.
const A = { ctx: null, master: null, music: null, muted: false, noiseBuf: null };

export function audioInit() {
  if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume(); return; }
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  A.ctx = new C();
  A.master = A.ctx.createGain();
  A.master.gain.value = A.muted ? 0 : 0.6;
  A.master.connect(A.ctx.destination);
  A.music = A.ctx.createGain();
  A.music.gain.value = 0.5;
  A.music.connect(A.master);
  const len = A.ctx.sampleRate;
  A.noiseBuf = A.ctx.createBuffer(1, len, A.ctx.sampleRate);
  const d = A.noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
}

export function setMuted(m) {
  A.muted = m;
  if (A.master) A.master.gain.setTargetAtTime(m ? 0 : 0.6, A.ctx.currentTime, 0.05);
}
export const isMuted = () => A.muted;
export const audioTime = () => (A.ctx ? A.ctx.currentTime : 0);

function env(g, t, a, d, v) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

export function tone(f, d, { type = 'sine', v = 0.2, at = 0, slide = null, a = 0.005, dest = null, abs = null } = {}) {
  if (!A.ctx) return;
  const t = abs ?? A.ctx.currentTime + at;
  const o = A.ctx.createOscillator();
  const g = A.ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + a + d);
  env(g, t, a, d, v);
  o.connect(g).connect(dest || A.master);
  o.start(t);
  o.stop(t + a + d + 0.05);
}

export function noise(d, { v = 0.2, at = 0, freq = 3000, q = 1, type = 'bandpass', a = 0.003, dest = null, abs = null, sweep = null } = {}) {
  if (!A.ctx) return;
  const t = abs ?? A.ctx.currentTime + at;
  const src = A.ctx.createBufferSource();
  src.buffer = A.noiseBuf;
  const f = A.ctx.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + a + d);
  const g = A.ctx.createGain();
  env(g, t, a, d, v);
  src.connect(f).connect(g).connect(dest || A.master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + a + d + 0.05);
}

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19];
const C5 = 523.25;
const note = semi => C5 * 2 ** (semi / 12);

export const sfx = {
  peg(row) { tone(note(SCALE[row] ?? 19), 0.09, { type: 'triangle', v: 0.13 }); },
  whoosh() { noise(0.25, { type: 'lowpass', freq: 400, sweep: 3000, v: 0.12 }); },
  thud() { tone(120, 0.18, { v: 0.3, slide: 55 }); },
  coin(n = 3) {
    for (let i = 0; i < n; i++) {
      tone(1568 + (i % 3) * 200, 0.07, { type: 'square', v: 0.045, at: i * 0.055 });
      tone(3136, 0.05, { type: 'sine', v: 0.03, at: i * 0.055 + 0.02 });
    }
  },
  big() {
    this.coin(10);
    [0, 4, 7, 12, 16].forEach((s, i) => tone(note(s), 0.18, { type: 'sawtooth', v: 0.06, at: i * 0.08 }));
  },
  mega() {
    [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((s, i) => tone(note(s - 12), 0.25, { type: 'sawtooth', v: 0.08, at: i * 0.09 }));
    tone(note(-12), 1.2, { type: 'square', v: 0.06, at: 0.8 });
    noise(1.8, { freq: 1400, q: 0.6, v: 0.16, a: 0.4, at: 0.2 });
    this.coin(24);
  },
  heartbeat() {
    tone(60, 0.14, { v: 0.6, slide: 38 });
    tone(60, 0.14, { v: 0.4, slide: 38, at: 0.2 });
  },
  drumroll(ms) {
    let t = 0; let gap = 0.09; const end = ms / 1000;
    while (t < end) {
      noise(0.04, { at: t, freq: 900, q: 0.8, v: 0.06 + 0.16 * (t / end) });
      t += gap; gap = Math.max(0.028, gap * 0.94);
    }
  },
  reelStop() { tone(240, 0.06, { type: 'square', v: 0.07 }); noise(0.03, { freq: 2500, v: 0.08 }); },
  tick() { tone(1900, 0.02, { type: 'square', v: 0.04 }); },
  aww() { tone(420, 0.45, { type: 'triangle', v: 0.12, slide: 180 }); },
  overdrive() {
    tone(180, 0.7, { type: 'sawtooth', v: 0.08, slide: 1800 });
    noise(0.7, { type: 'highpass', freq: 800, sweep: 6000, v: 0.08 });
  },
  combo() { [0, 7, 12, 19].forEach((s, i) => tone(note(s), 0.15, { type: 'square', v: 0.06, at: i * 0.07 })); },
  fail() { tone(330, 0.8, { type: 'sawtooth', v: 0.09, slide: 70 }); tone(311, 0.8, { type: 'sawtooth', v: 0.06, slide: 65 }); },
  clear() { [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(note(s), 0.2, { type: 'triangle', v: 0.1, at: i * 0.06 })); },
  click() { tone(900, 0.03, { type: 'square', v: 0.04 }); },
  boom() {
    tone(90, 0.6, { v: 0.6, slide: 30 });
    noise(0.5, { type: 'lowpass', freq: 900, sweep: 80, v: 0.35 });
  },
  sparkle() { [24, 28, 31, 36, 40].forEach((s, i) => tone(note(s), 0.12, { type: 'sine', v: 0.05, at: i * 0.045 })); },
  whooshUp() { noise(0.6, { type: 'bandpass', freq: 300, sweep: 5000, q: 1.5, v: 0.18 }); tone(200, 0.6, { type: 'sawtooth', v: 0.05, slide: 1200 }); },
  countTick(p) { tone(700 + p * 1400, 0.03, { type: 'square', v: 0.035 }); },
  coinHit() { tone(2400 + Math.random() * 600, 0.04, { type: 'sine', v: 0.03 }); },
  stamp() { tone(70, 0.3, { v: 0.5, slide: 40 }); noise(0.15, { freq: 400, v: 0.25 }); },
};

// Simple Musik: Bass + Hi-Hats, Tempo und Layer reagieren auf Heat und Overdrive.
let nextT = 0, step = 0;
const BASS = [0, 0, 12, 0, 3, 3, 15, 3, 5, 5, 17, 5, 7, 7, 19, 10];
export function musicTick(heat, overdrive, playing) {
  if (!A.ctx || A.muted || !playing) { nextT = 0; return; }
  const now = A.ctx.currentTime;
  if (nextT < now) nextT = now + 0.05;
  const bpm = overdrive ? 152 : 100 + heat * 0.3;
  const spb = 60 / bpm / 2;
  while (nextT < now + 0.25) {
    const s = step % 16;
    tone(55 * 2 ** (BASS[s] / 12), spb * 0.9, { type: 'triangle', v: 0.09, abs: nextT, dest: A.music });
    if (heat > 35 || overdrive) noise(0.03, { type: 'highpass', freq: 7000, v: s % 2 ? 0.03 : 0.05, abs: nextT, dest: A.music });
    if (overdrive && s % 4 === 0) tone(110, 0.12, { v: 0.25, slide: 40, abs: nextT, dest: A.music });
    if (overdrive && s % 8 === 4) noise(0.12, { freq: 1800, v: 0.08, abs: nextT, dest: A.music });
    nextT += spb; step++;
  }
}

export function vib(p) {
  try { if (navigator.vibrate) navigator.vibrate(p); } catch { /* ignore */ }
}
