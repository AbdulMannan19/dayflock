// Sounds are made from filtered noise: wings, taps and water. There are no notes or instruments in here.
let ctx = null;
let noise = null;
export const sound = { on: true };

function ready() {
  if (!sound.on) return null;
  if (!ctx) {
    ctx = new AudioContext();
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function puff(at, { freq, q = 0.8, gain, attack = 0.008, length, to = freq, type = 'bandpass' }) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, at);
  f.frequency.exponentialRampToValueAtTime(to, at + length);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(at, Math.random());
  src.stop(at + length + 0.02);
}

export const wings = (beats = 7) => {
  if (!ready()) return;
  for (let i = 0; i < beats; i++) puff(ctx.currentTime + i * (0.055 + i * 0.004), { freq: 900 + Math.random() * 500, gain: 0.16 * (1 - i / (beats + 2)), length: 0.05, q: 0.6 });
};
export const land = () => {
  if (!ready()) return;
  puff(ctx.currentTime, { freq: 1500, to: 500, gain: 0.2, length: 0.07 });
  puff(ctx.currentTime + 0.05, { freq: 260, to: 140, gain: 0.35, length: 0.09, type: 'lowpass' });
};
export const tap = () => ready() && puff(ctx.currentTime, { freq: 2200, to: 1200, gain: 0.12, length: 0.035 });
export const pour = () => {
  if (!ready()) return;
  puff(ctx.currentTime, { freq: 500, to: 1700, gain: 0.14, attack: 0.08, length: 0.55, q: 2 });
  for (let i = 0; i < 6; i++) puff(ctx.currentTime + 0.06 + Math.random() * 0.4, { freq: 700 + Math.random() * 900, gain: 0.08, length: 0.05, q: 3 });
};
export const flockUp = () => {
  if (!ready()) return;
  puff(ctx.currentTime, { freq: 350, to: 1400, gain: 0.12, attack: 0.5, length: 1.8, q: 0.4 });
  for (let i = 0; i < 26; i++) puff(ctx.currentTime + Math.random() * 1.5, { freq: 700 + Math.random() * 900, gain: 0.05, length: 0.05 });
};
