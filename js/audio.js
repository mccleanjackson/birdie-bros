// Tiny synthesized sound effects with the Web Audio API: no audio files needed.
let ctx = null;
let enabled = true;
let noiseBuf = null;

export function setSoundEnabled(v) { enabled = v; }

/** iOS only allows audio after a user gesture: call this from the first tap. */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function env(node, t0, a, peak, d) {
  node.gain.setValueAtTime(0.0001, t0);
  node.gain.exponentialRampToValueAtTime(peak, t0 + a);
  node.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
}

function noise(t0, dur, filterType, freq, q, peak, attack = 0.005) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = filterType; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  env(g, t0, attack, peak, dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t0, Math.random() * 0.5, dur + attack + 0.05);
  return f;
}

function tone(t0, freq, dur, type = 'sine', peak = 0.2, endFreq = null) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  const g = ctx.createGain();
  env(g, t0, 0.004, peak, dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

const ok = () => enabled && ctx && ctx.state === 'running';

export const sfx = {
  swing(power = 1) {
    if (!ok()) return;
    const t = ctx.currentTime;
    const f = noise(t, 0.22, 'bandpass', 900, 1.2, 0.18 * power, 0.08);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.2);
  },
  hit(power = 1, driver = false) {
    if (!ok()) return;
    const t = ctx.currentTime;
    tone(t, driver ? 1500 : 2200, 0.06, 'triangle', 0.35 * power, 600);
    noise(t, 0.08, 'highpass', 2500, 0.7, 0.4 * power);
  },
  putt() {
    if (!ok()) return;
    const t = ctx.currentTime;
    tone(t, 1300, 0.05, 'sine', 0.25, 900);
  },
  land(soft = false) {
    if (!ok()) return;
    noise(ctx.currentTime, soft ? 0.1 : 0.15, 'lowpass', soft ? 500 : 800, 0.8, soft ? 0.15 : 0.25);
  },
  sand() {
    if (!ok()) return;
    noise(ctx.currentTime, 0.3, 'bandpass', 1800, 0.6, 0.2);
  },
  tree() {
    if (!ok()) return;
    const t = ctx.currentTime;
    noise(t, 0.35, 'bandpass', 2500, 0.5, 0.22);
    tone(t + 0.02, 300, 0.08, 'square', 0.06, 150);
  },
  splash() {
    if (!ok()) return;
    const t = ctx.currentTime;
    noise(t, 0.6, 'lowpass', 1400, 0.4, 0.35, 0.01);
    tone(t, 400, 0.15, 'sine', 0.15, 120);
  },
  /** A ball dropping into the cup: a hollow plastic knock, a smaller rattle, then the settle. */
  cup() {
    if (!ok()) return;
    const t = ctx.currentTime;
    const knock = (at, vol) => {
      noise(at, 0.035, 'bandpass', 2600, 2.5, vol * 0.5, 0.001);
      tone(at, 1250, 0.05, 'triangle', vol * 0.35, 700);
      tone(at, 340, 0.14, 'sine', vol * 0.45, 260);   // the cup's hollow body
    };
    knock(t, 1);
    knock(t + 0.085, 0.45);
    knock(t + 0.14, 0.22);
    noise(t + 0.17, 0.12, 'bandpass', 1800, 1.5, 0.05, 0.01);
  },
  /** Ball striking the metal flagstick: a bright clank with a short ring. */
  pin(hard = 1) {
    if (!ok()) return;
    const t = ctx.currentTime, v = Math.min(1, 0.45 + hard * 0.55);
    noise(t, 0.03, 'highpass', 3500, 0.8, 0.3 * v, 0.001);
    tone(t, 2350, 0.22, 'sine', 0.16 * v, 2250);
    tone(t, 3620, 0.16, 'sine', 0.09 * v, 3500);
    tone(t, 900, 0.05, 'triangle', 0.12 * v, 600);
  },
  lip() {
    if (!ok()) return;
    tone(ctx.currentTime, 700, 0.06, 'triangle', 0.2, 500);
  },
  cheer(big = false) {
    if (!ok()) return;
    const t = ctx.currentTime;
    const dur = big ? 2.4 : 1.4;
    const f = noise(t, dur, 'bandpass', 1100, 0.5, big ? 0.35 : 0.22, 0.25);
    f.frequency.linearRampToValueAtTime(1500, t + dur);
    if (big) for (let i = 0; i < 6; i++) tone(t + 0.1 + i * 0.12, 2000 + Math.random() * 800, 0.05, 'sine', 0.05);
  },
  groan() {
    if (!ok()) return;
    const t = ctx.currentTime;
    const f = noise(t, 0.9, 'bandpass', 500, 1.0, 0.18, 0.15);
    f.frequency.linearRampToValueAtTime(250, t + 0.9);
  },
  /** For a truly awful shot: a wet, wobbling raspberry, a little different every time. */
  fart() {
    if (!ok()) return;
    const t = ctx.currentTime;
    const dur = 0.55 + Math.random() * 0.45;
    const f0 = 85 + Math.random() * 40;
    // Buzzy low tone, sagging in pitch, through a resonant low-pass.
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * 1.15, t);
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 6;
    lp.frequency.linearRampToValueAtTime(260, t + dur);
    // Flutter: the sound chops on and off ~30 times a second, speeding up a touch.
    const amp = ctx.createGain();
    amp.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.setValueAtTime(24 + Math.random() * 8, t);
    lfo.frequency.linearRampToValueAtTime(34 + Math.random() * 10, t + dur);
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(amp.gain);
    const out = ctx.createGain();
    env(out, t, 0.02, 0.55, dur);
    o.connect(lp).connect(amp).connect(out).connect(ctx.destination);
    o.start(t); lfo.start(t);
    o.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
    // Breathy air under it.
    noise(t, dur * 0.9, 'bandpass', 380, 1.2, 0.12, 0.02);
    // Sometimes it ends on a squeak.
    if (Math.random() < 0.45) tone(t + dur * 0.92, 300 + Math.random() * 120, 0.12, 'sawtooth', 0.06, 520);
  },
  coin() {
    if (!ok()) return;
    const t = ctx.currentTime;
    tone(t, 988, 0.08, 'square', 0.08);
    tone(t + 0.08, 1319, 0.2, 'square', 0.08);
  },
  click() {
    if (!ok()) return;
    tone(ctx.currentTime, 600, 0.03, 'sine', 0.12);
  },
  tick() {
    if (!ok()) return;
    tone(ctx.currentTime, 1200, 0.02, 'square', 0.04);
  },
};
