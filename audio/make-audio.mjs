import { writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUTS, FPS, DURATION } from '../src/shots.mjs';
import { WALK } from '../src/robot.mjs';
const TARGET = { bgm: -16, rain: -22 };
const SR = 48000, N = Math.round(DURATION * SR), OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'out', 'audio');
const BEAT = WALK.period / 2, C1 = CUTS[1] / FPS, C2 = CUTS[2] / FPS, TAU = Math.PI * 2;
const rng = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const bus = () => [new Float64Array(N), new Float64Array(N)], hz = m => 440 * 2 ** ((m - 69) / 12), db = d => 10 ** (d / 20);
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const pan = p => [Math.cos((p + 1) * Math.PI / 4), Math.sin((p + 1) * Math.PI / 4)];
const mixIn = (to, from, g = 1) => { for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) to[c][i] += from[c][i] * g; };
const filt = (x, cut, q = 0.707, type = 'lp') => {
  let a = 0, b = 0; const y = new Float64Array(x.length), f = typeof cut === 'function' ? cut : null; let g = 0, k = 1 / q, a1, a2, a3;
  const set = c => { g = Math.tan(Math.PI * Math.min(c, SR * 0.45) / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }; if (!f) set(cut);
  for (let i = 0; i < x.length; i++) { if (f && !(i & 15)) set(f(i)); const v3 = x[i] - b, v1 = a1 * a + a2 * v3, v2 = b + a2 * a + a3 * v3; a = 2 * v1 - a; b = 2 * v2 - b; y[i] = type === 'lp' ? v2 : type === 'bp' ? v1 * k : x[i] - k * v1 - v2; }
  return y;
};
const reverb = (x, { t60 = 2.2, damp = 4500, pre = 0.02 }) => {
  const L = [1423, 1637, 1873, 2069, 2351, 2617, 2903, 3221], d = L.map(n => new Float64Array(n)), p = L.map(() => 0), lp = L.map(() => 0), g = L.map(n => 10 ** (-3 * n / SR / t60)), k = 1 - Math.exp(-TAU * damp / SR), y = bus(), P = Math.round(pre * SR);
  for (let i = 0; i < N; i++) {
    const il = i >= P ? x[0][i - P] : 0, ir = i >= P ? x[1][i - P] : 0, o = d.map((q, j) => q[p[j]]); let s = 0;
    for (let j = 0; j < 8; j++) { lp[j] += k * (o[j] - lp[j]); s += lp[j]; }
    y[0][i] = (o[0] - o[2] + o[4] - o[6]) * 0.35; y[1][i] = (o[1] - o[3] + o[5] - o[7]) * 0.35;
    for (let j = 0; j < 8; j++) { d[j][p[j]] = (lp[j] - s / 4) * g[j] + (j & 1 ? ir : il); if (++p[j] === L[j]) p[j] = 0; }
  }
  return y;
};
const add = (to, t0, dur, g, p, fn) => { const [l, r] = pan(p), s = Math.round(t0 * SR), n = Math.round(dur * SR); for (let i = Math.max(0, -s); i < n && s + i < N; i++) { const v = fn(i / SR) * g; to[0][s + i] += v * l; to[1][s + i] += v * r; } };
function rain() {
  const y = bus(), R = rng(7), white = () => Float64Array.from({ length: N }, () => R() * 2 - 1), common = white();
  const near = t => 1 - smooth(C1 - 0.06, C1 + 0.06, t), wide = t => smooth(C2 - 0.06, C2 + 0.06, t);
  const drift = [0, 1].map(c => { const a = R() * 9, b = R() * 9; return t => 1 + 0.10 * Math.sin(TAU * 0.13 * t + a) + 0.07 * Math.sin(TAU * 0.37 * t + b + c); });
  for (let c = 0; c < 2; c++) {
    const own = white(), w = own.map((v, i) => v * 0.8 + common[i] * 0.45);
    const body = filt(filt(w, 420, 0.6, 'hp'), 2600, 0.5), air = filt(filt(w, 3200, 0.6, 'hp'), 9500, 0.6), low = filt(filt(w, 110, 0.6), 40, 0.7, 'hp');
    for (let i = 0; i < N; i++) { const t = i / SR; y[c][i] += drift[c](t) * (body[i] * (0.20 + 0.05 * wide(t)) + air[i] * (0.10 - 0.025 * wide(t)) + low[i] * 0.14); }
  }
  const patter = bus(); let t = 0;
  while ((t += -Math.log(1 - R()) / 420) < DURATION) { const f = 1700 + 5200 * R() ** 1.4, d = 0.0012 + 0.0035 * R(), g = 0.05 * Math.exp(1.0 * (R() + R() + R() - 1.5)); add(patter, t, d * 7, g, R() * 2 - 1, x => Math.sin(TAU * f * x) * Math.exp(-x / d)); }
  mixIn(y, patter);
  const plink = bus(); t = 0;
  while ((t += -Math.log(1 - R()) / (5 + 9 * near(t) + 2 * wide(t))) < DURATION) { const f = 620 + 1500 * R() ** 1.3, d = 0.014 + 0.03 * R(), up = 2 + 5 * R(), g = (0.035 + 0.045 * near(t)) * (0.4 + R()); add(plink, t, d * 7, g, R() * 1.7 - 0.85, x => Math.sin(TAU * f * (x + up * x * x / 2)) * Math.exp(-x / d) * Math.min(1, x / 0.0015)); }
  mixIn(y, plink); mixIn(y, reverb(plink, { t60: 0.9, damp: 5000, pre: 0.008 }), 0.35);
  for (const c of y) for (let i = 0; i < N; i++) c[i] *= smooth(0, 0.25, i / SR) * (1 - smooth(DURATION - 0.7, DURATION - 0.01, i / SR));
  return y;
}
function bgm() {
  const R = rng(21), dry = bus(), wet = bus(), beat = n => n * BEAT, end = DURATION;
  const chords = [[0, C1, 33, [57, 60, 64, 67, 71]], [C1, beat(10), 29, [53, 57, 60, 64, 67]], [beat(10), C2, 36, [55, 60, 62, 64, 67]], [C2, beat(19), 38, [53, 57, 60, 64, 69]], [beat(19), end, 33, [57, 60, 64, 67, 71]]];
  const at = t => chords.find(c => t < c[1] - 0.03) ?? chords.at(-1);
  const steps = []; for (let n = 0; beat(n) < end; n++) steps.push(beat(n));
  const drums = t => t > C1 && t < beat(20.5), duck = new Float64Array(N).fill(1);
  for (const s of steps) if (drums(s)) for (let i = Math.round(s * SR), k = 0; k < 0.3 * SR && i < N; k++, i++) duck[i] = Math.min(duck[i], 1 - 0.38 * Math.exp(-k / SR / 0.085) * Math.min(1, k / 96));
  const pad = bus();
  for (const [a, b, , notes] of chords) notes.forEach((m, j) => { for (let u = 0; u < 4; u++) {
    const f = hz(m) * 2 ** ((u - 1.5) * 5.5 / 1200), ph = R(), dt = f / SR, p = (u / 1.5 - 1) * 0.8 * (j & 1 ? -1 : 1), len = b - a + 0.8; let q = ph;
    add(pad, a - 0.04, len, 0.05, p, x => { q += dt; if (q >= 1) q--; let v = 2 * q - 1; if (q < dt) { const z = q / dt; v -= z + z - z * z - 1; } else if (q > 1 - dt) { const z = (q - 1) / dt; v -= z * z + z + z + 1; } return v * smooth(0, a ? 0.22 : 1.1, x) * (1 - smooth(b - a, len, x)); });
  } });
  const bright = i => { const t = i / SR; return (430 + 520 * smooth(0, C1, t) + 650 * smooth(C1 - 0.05, C1 + 0.5, t) + 350 * smooth(C2, C2 + 1.2, t) - 900 * smooth(beat(20), end, t)) * (1 + 0.12 * Math.sin(TAU * 0.21 * t)); };
  for (let c = 0; c < 2; c++) { pad[c] = filt(filt(pad[c], bright, 0.8), 130, 0.7, 'hp'); for (let i = 0; i < N; i++) pad[c][i] *= duck[i]; }
  mixIn(dry, pad, 0.95); mixIn(wet, pad, 0.4);
  const bass = bus(), low = (t, d, m, g) => { const f = hz(m < 31 ? m + 12 : m); add(bass, t, d + 0.08, g, 0, x => (Math.sin(TAU * f * x) + 0.42 * Math.sin(TAU * 2 * f * x) + 0.16 * Math.sin(TAU * 3 * f * x)) * Math.min(1, x / 0.012) * (1 - smooth(d - 0.03, d + 0.08, x)) * (d > 1 ? smooth(0, 1.4, x) : Math.exp(-x / 0.42))); };
  low(0, C1 - 0.1, 33, 0.22); for (let n = 12; beat(n / 2) < beat(20.5); n++) low(beat(n / 2), BEAT / 2 * 0.86, at(beat(n / 2))[2] + (n % 8 === 7 ? 12 : 0), n & 1 ? 0.24 : 0.30); low(beat(21), end - beat(21) + 0.1, 33, 0.24);
  for (const c of bass) for (let i = 0; i < N; i++) c[i] *= duck[i]; mixIn(dry, bass);
  const arp = bus(), pat = [0, 2, 4, 1, 3, 2, 4, 3];
  for (let n = 0; n * BEAT / 4 < end - 0.7; n++) { const t = n * BEAT / 4, ch = at(t)[3], m = ch[pat[n % 8]] + 12 + (t > C2 && n % 16 === 10 ? 12 : 0), f = hz(m), lev = (0.028 + 0.05 * smooth(0.3, C1, t)) * (n % 4 ? 0.75 : 1) * (0.9 + 0.2 * R()), open = 5.5 - 2.5 * smooth(0, C2 + 1, t);
    add(arp, t, 0.6, lev, Math.sin(n * 1.7) * 0.45, x => { let v = 0; for (let h = 1; h <= 7 && h * f < 12000; h++) v += Math.sin(TAU * h * f * x) / h * Math.exp(-x * (6 + open * h)); return v * Math.min(1, x / 0.002); }); }
  const D = Math.round(BEAT * 0.75 * SR), echo = bus(); for (let i = D; i < N; i++) { echo[0][i] = (arp[0][i - D] + arp[1][i - D]) * 0.3 + echo[1][i - D] * 0.42; echo[1][i] = echo[0][i - D] * 0.9; }
  for (let c = 0; c < 2; c++) echo[c] = filt(echo[c], 3200); mixIn(dry, arp); mixIn(dry, echo, 0.9); mixIn(wet, arp, 0.5); mixIn(wet, echo, 0.5);
  const lead = bus(); for (const [b, d, m] of [[6, 2, 76], [8, 1, 79], [9, 1, 81], [10, 2, 79], [12, 1, 76], [13, 1.6, 74], [15, 2, 77], [17, 1, 76], [18, 1, 72], [19, 2, 71], [21, 3, 69]]) { const f = hz(m), len = d * BEAT;
    add(lead, beat(b), len + 0.5, 0.115, 0.08, x => { const vib = 0.0022 * smooth(0.25, 0.7, x) * Math.sin(TAU * 5.2 * x), z = TAU * f * x + vib * f; return (Math.sin(z + 1.1 * Math.exp(-x / 0.22) * Math.sin(2 * z)) + 0.18 * Math.sin(3 * z) * Math.exp(-x / 0.12)) * Math.min(1, x / 0.006) * Math.exp(-x / 1.1) * (1 - smooth(len, len + 0.5, x)); }); }
  mixIn(dry, lead); mixIn(wet, lead, 0.75);
  const kit = bus(), hit = (t, g) => add(kit, t, 0.32, g, 0, x => Math.sin(TAU * (47 * x + 75 * 0.032 * (1 - Math.exp(-x / 0.032)))) * Math.exp(-x / 0.115) * Math.min(1, x / 0.0015));
  steps.forEach((t, n) => { if (!drums(t)) { if (t < C1 && n && n % 2 === 0) hit(t, 0.2); return; } hit(t, n & 1 ? 0.42 : 0.55);
    if (n & 1) { const ns = filt(filt(Float64Array.from({ length: SR * 0.3 }, () => R() * 2 - 1), 900, 0.7, 'hp'), 6500), sn = bus(); add(sn, t, 0.28, 0.21, 0.05, x => ns[Math.round(x * SR)] * Math.exp(-x / 0.07) + 0.5 * Math.sin(TAU * 190 * x) * Math.exp(-x / 0.05)); mixIn(kit, sn); mixIn(wet, sn, 0.8); }
    const hn = filt(Float64Array.from({ length: SR * 0.1 }, () => R() * 2 - 1), 7000, 0.7, 'hp'); add(kit, t + BEAT / 2, 0.09, 0.10, 0.25, x => hn[Math.round(x * SR)] * Math.exp(-x / 0.018)); });
  mixIn(dry, kit);
  for (const [c, g] of [[C1, 1], [C2, 0.6]]) { const s = bus(), len = 1.1, nz = filt(Float64Array.from({ length: SR * 1.2 }, () => R() * 2 - 1), i => 500 + 3800 * (i / SR / len) ** 2, 1.1, 'bp'); add(s, c - len, len, 0.22 * g, 0, x => nz[Math.round(x * SR)] * (x / len) ** 2.6 * (1 - smooth(len - 0.012, len, x))); mixIn(dry, s); mixIn(wet, s, 0.6);
    const b = bus(); add(b, c, 1.5, 0.34 * g, 0, x => Math.sin(TAU * (38 * x + 26 * 0.12 * (1 - Math.exp(-x / 0.12)))) * Math.exp(-x / 0.42) * Math.min(1, x / 0.004)); mixIn(dry, b); mixIn(wet, b, 0.25); }
  mixIn(dry, reverb(wet.map(c => filt(c, 180, 0.7, 'hp')), { t60: 2.6, damp: 3800, pre: 0.025 }), 0.42);
  return dry.map(c => { const y = filt(c, 28, 0.7, 'hp'); for (let i = 0; i < N; i++) y[i] *= smooth(0, 0.15, i / SR) * (1 - smooth(end - 1.1, end - 0.01, i / SR)); return y; });
}
const save = (name, y) => { const b = Buffer.alloc(44 + N * 6); b.write('RIFF', 0); b.writeUInt32LE(36 + N * 6, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 6, 28); b.writeUInt16LE(6, 32); b.writeUInt16LE(24, 34); b.write('data', 36); b.writeUInt32LE(N * 6, 40);
  for (let i = 0; i < N; i++) for (let c = 0; c < 2; c++) b.writeIntLE(Math.round(Math.max(-1, Math.min(1, y[c][i])) * 8388607), 44 + i * 6 + c * 3, 3); writeFileSync(join(OUT, name), b); };
export const loud = f => { const o = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.split('Summary:')[1]; return { I: +/I:\s+(-?[\d.]+)/.exec(o)[1], peak: +/Peak:\s+(-?[\d.]+)/.exec(o)[1], LRA: +/LRA:\s+(-?[\d.]+)/.exec(o)[1] }; };
const peak = y => y.reduce((m, c) => c.reduce((a, v) => Math.max(a, Math.abs(v)), m), 0);
const level = (name, y, target, ceil) => { const n = 0.5 / peak(y); y.forEach(c => c.forEach((v, i) => { c[i] = v * n; })); save(name, y); let g = db(target - loud(join(OUT, name)).I), z;
  for (let k = 0; k < 4; k++) { z = y.map(c => c.map(v => { const x = v * g, a = Math.abs(x), t = ceil * 0.6; return a <= t ? x : Math.sign(x) * (t + (ceil - t) * Math.tanh((a - t) / (ceil - t))); })); save(name, z); const m = loud(join(OUT, name)); g *= db(target - m.I); if (Math.abs(target - m.I) < 0.1) break; } return z; };
mkdirSync(OUT, { recursive: true });
const r = level('rain.wav', rain(), TARGET.rain, 0.25), m = level('bgm.wav', bgm(), TARGET.bgm, 0.66), both = r.map((c, k) => c.map((v, i) => v + m[k][i])); save('mix.wav', both);
for (const f of ['rain.wav', 'bgm.wav', 'mix.wav']) console.log(f, loud(join(OUT, f)));
const V = join(OUT, '..'), q = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', join(V, 'neon-robot.mp4'), '-i', join(OUT, 'mix.wav'), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', join(V, 'neon-robot_sound.mp4')], { stdio: 'inherit' });
if (q.status) process.exit(1); console.log('neon-robot_sound.mp4', loud(join(V, 'neon-robot_sound.mp4')));
