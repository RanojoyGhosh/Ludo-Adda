// Tiny synthesized sound kit. No files to load, works offline.
let ctx = null;
let muted = false;
try { muted = localStorage.getItem('rg-mute') === '1'; } catch (e) {}

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function unlockAudio() { ac(); }
export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('rg-mute', m ? '1' : '0'); } catch (e) {}
}

function noise(dur) {
  const c = ac();
  const len = Math.floor(c.sampleRate * dur);
  const b = c.createBuffer(1, len, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = b;
  return src;
}

function env(g, t, a, peak, rel) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + rel);
}

function tone(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  env(g, t, 0.008, vol, dur);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + dur + 0.05);
}

function knock(when = 0, vol = 0.35, freq = 1800) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + when;
  const n = noise(0.06);
  const f = c.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 3;
  const g = c.createGain();
  env(g, t, 0.002, vol, 0.05);
  n.connect(f).connect(g).connect(c.destination);
  n.start(t);
}

export const sfx = {
  dice() {
    if (muted || !ac()) return;
    // rattle in the hand, then a few bounces on wood
    for (let i = 0; i < 5; i++) knock(i * 0.045 + Math.random() * 0.02, 0.12, 2400 + Math.random() * 900);
    [0.32, 0.5, 0.62, 0.7].forEach((w, i) => knock(w, 0.4 - i * 0.08, 900 + Math.random() * 300));
  },
  hop(i = 0) {
    if (muted || !ac()) return;
    knock(0, 0.22, 1300 + (i % 3) * 120);
  },
  pick() { if (!muted && ac()) tone(660, 0.08, 'triangle', 0.12); },
  click() { if (!muted && ac()) tone(520, 0.05, 'triangle', 0.08); },
  turn() { if (!muted && ac()) { tone(587, 0.12, 'sine', 0.1); tone(880, 0.16, 'sine', 0.08, 0.08); } },
  six() { if (!muted && ac()) { tone(784, 0.1, 'triangle', 0.12); tone(1046, 0.18, 'triangle', 0.12, 0.09); } },
  ladder() {
    if (muted || !ac()) return;
    [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.12, 'triangle', 0.1, i * 0.07));
  },
  snake() {
    if (muted || !ac()) return;
    const c = ac();
    const t = c.currentTime;
    const n = noise(0.9);
    const f = c.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 3500;
    const g = c.createGain();
    env(g, t, 0.05, 0.18, 0.8);
    n.connect(f).connect(g).connect(c.destination);
    n.start(t);
    tone(300, 0.6, 'sawtooth', 0.05, 0.1, 90);
  },
  capture() {
    if (muted || !ac()) return;
    knock(0, 0.5, 600);
    tone(440, 0.35, 'square', 0.06, 0.02, 110);
  },
  home() {
    if (muted || !ac()) return;
    [659, 784, 988, 1318].forEach((f, i) => tone(f, 0.18, 'sine', 0.1, i * 0.08));
  },
  win() {
    if (muted || !ac()) return;
    const notes = [523, 659, 784, 1046, 784, 1046, 1318];
    notes.forEach((f, i) => tone(f, 0.22, 'triangle', 0.12, i * 0.12));
  },
  pop() { if (!muted && ac()) tone(900, 0.07, 'sine', 0.1, 0, 1400); },
};
