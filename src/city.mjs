import { Mesh, meshSDF, smin, L3 } from './mesh.mjs';
import { rng, srgb, add, mul, mix, norm, cross, clamp } from './math.mjs';
export const TY = { STD: 0, ASPHALT: 1, PAVE: 2, GLASS: 3, CONCRETE: 4, TILE: 5, TOWER: 6, PLASTER: 7, PAINT: 8, METALW: 9, LANTERN: 10 };
export const FL = { TEXA: 1, TEXE: 2, INLIGHT: 4, NOSHADOW: 8, DECAL: 16 };
export class Materials {
  constructor() { this.list = []; this.flags = []; }
  add({ c = [0.5, 0.5, 0.5], r = 0.6, m = 0, e = [0, 0, 0], ty = 0, fl = 0, p = 0 }) { this.list.push([...c, r, ...e, m, ty, fl, p, 0]); this.flags.push(fl); return this.list.length - 1; }
  pack() { const f = new Float32Array(this.list.length * 12), u = new Uint32Array(f.buffer); this.list.forEach((a, i) => { f.set(a, i * 12); u[i * 12 + 8] = a[8]; u[i * 12 + 9] = a[9]; }); return f; }
}
export class Atlas {
  constructor(size = 8192, h = 4096) { this.W = size; this.H = h; this.cv = new OffscreenCanvas(size, h); this.g = this.cv.getContext('2d', { willReadFrequently: true }); this.x = 0; this.y = 0; this.row = 0; }
  add(w, h, draw) {
    if (this.x + w + 4 > this.W) { this.x = 0; this.y += this.row + 4; this.row = 0; }
    if (this.y + h > this.H) throw new Error('看板の画像が入りきりません');
    const g = this.g, x = this.x, y = this.y; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(g, w, h); g.restore();
    this.x += w + 4; this.row = Math.max(this.row, h);
    const d = g.getImageData(x, y, w, h).data, avg = [0, 0, 0]; let n = 0;
    for (let i = 0; i < d.length; i += 4 * 37) { for (let c = 0; c < 3; c++) avg[c] += (d[i + c] / 255) ** 2.2; n++; }
    return { r: [(x + 1) / this.W, (y + 1) / this.H, (x + w - 1) / this.W, (y + h - 1) / this.H], avg: avg.map(a => a / n), asp: w / h };
  }
}
const GOTH = '"BIZ UDGothic","Yu Gothic UI","Yu Gothic","Meiryo",sans-serif', MIN = '"Yu Mincho","BIZ UDMincho","MS Mincho",serif';
const css = (h, a = 1) => `rgba(${h >> 16 & 255},${h >> 8 & 255},${h & 255},${a})`;
const PAL = { pink: 0xff2d87, cyan: 0x19d8ff, red: 0xff2a1f, amber: 0xffa01e, green: 0x2dff9a, violet: 0x9a4dff, blue: 0x2f6bff, white: 0xf4f0ff, yellow: 0xffd83a };
function neonText(g, s, x, y, px, col, font = GOTH, weight = 700, core = 0.72) {
  if (/[\u4e00-\u9fff]/.test(s)) {
    g.font = `${weight} ${px}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = css(col); g.shadowColor = css(col); for (const b of [0.3, 0.12]) { g.shadowBlur = px * b; g.fillText(s, x, y); } g.shadowBlur = 0;
    g.fillStyle = `rgb(${[16, 8, 0].map(k => Math.round(mix(col >> k & 255, 255, 0.42)))})`; g.font = `400 ${px}px ${font}`; g.fillText(s, x, y); return;
  }
  g.font = `${weight} ${px}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.shadowColor = css(col); g.shadowBlur = px * 0.28; g.strokeStyle = css(col, 0.85); g.lineWidth = px * 0.075; g.strokeText(s, x, y);
  g.shadowBlur = px * 0.1; g.strokeText(s, x, y); g.shadowBlur = 0;
  const w = [16, 8, 0].map(k => Math.round(mix(col >> k & 255, 255, core))); g.strokeStyle = `rgb(${w})`; g.lineWidth = px * 0.028; g.strokeText(s, x, y);
}
const fitPx = (n, w, h, vert) => vert ? Math.min(w * 0.74, h * 0.92 / n) : Math.min(h * 0.72, w * 0.9 / n);
function signArt(g, w, h, { text, col, bg, vert, style, sub }) {
  const n = [...text].length;
  if (style === 'panel') {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, css(bg)); gr.addColorStop(1, css(bg, 1)); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = css(col, 0.9); g.lineWidth = Math.min(w, h) * 0.03; g.strokeRect(g.lineWidth * 1.6, g.lineWidth * 1.6, w - g.lineWidth * 3.2, h - g.lineWidth * 3.2);
  } else { g.fillStyle = '#06050a'; g.fillRect(0, 0, w, h); const m = Math.min(w, h) * 0.07; g.shadowColor = css(bg); g.shadowBlur = m * 1.5; g.strokeStyle = css(bg); g.lineWidth = m * 0.42; g.beginPath(); g.roundRect(m, m, w - 2 * m, h - 2 * m, m * 1.2); g.stroke(); g.shadowBlur = 0; g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = m * 0.14; g.stroke(); }
  const H = sub ? (vert ? h * 0.86 : h * 0.76) : h, px = fitPx(n, w, H, vert) * (style === 'panel' ? 1 : 0.94);
  const put = (s, x, y) => { if (style === 'panel') { g.font = `900 ${px}px ${GOTH}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = css(col); g.fillText(s, x, y); } else neonText(g, s, x, y, px, col); };
  if (vert) { const step = H * 0.94 / n; [...text].forEach((c, i) => { const y = H * 0.03 + step * (i + 0.5); if (c === 'ー') { g.save(); g.translate(w / 2, y); g.rotate(Math.PI / 2); g.scale(1, -1); put(c, 0, 0); g.restore(); } else put(c, w / 2, y); }); }
  else put(text, w / 2, H * 0.52);
  if (sub) { g.font = `700 ${vert ? w * 0.2 : h * 0.17}px ${GOTH}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = css(style === 'panel' ? col : bg); g.fillText(sub, w / 2, vert ? h * 0.92 : h * 0.87); }
}
export function buildCity(mt, atlas) {
  const R = rng(20261223), M = new Mesh(), lights = [];
  const W = 3.7, ROAD = 2.35, CURB = 0.11, Z0 = -72, Z1 = 78;
  const A = (o) => mt.add(o);
  const E = (hex, k) => mul(srgb(hex), k);
  const mats = {
    asphalt: A({ c: [0.035, 0.036, 0.04], r: 0.3, ty: TY.ASPHALT }), pave: A({ c: [0.10, 0.098, 0.10], r: 0.4, ty: TY.PAVE }), curb: A({ c: [0.16, 0.16, 0.16], r: 0.5, ty: TY.CONCRETE }),
    dark: A({ c: [0.025, 0.026, 0.03], r: 0.42 }), black: A({ c: [0.012, 0.012, 0.014], r: 0.3 }), steel: A({ c: [0.45, 0.46, 0.48], r: 0.34, m: 1 }), rust: A({ c: [0.16, 0.10, 0.07], r: 0.7, ty: TY.PAINT }),
    ac: A({ c: [0.52, 0.52, 0.49], r: 0.5, ty: TY.PAINT }), wood: A({ c: [0.17, 0.085, 0.04], r: 0.5, ty: TY.PAINT }), glass: A({ c: [0.9, 0.95, 0.96], r: 0.02, ty: TY.GLASS, fl: FL.NOSHADOW }), dglass: A({ c: [0.012, 0.014, 0.018], r: 0.06 }),
    cable: A({ c: [0.012, 0.012, 0.013], r: 0.5 }), ceil: A({ c: [0.6, 0.58, 0.55], r: 0.7 }), red: A({ c: [0.55, 0.03, 0.025], r: 0.35, ty: TY.PAINT }), blue: A({ c: [0.03, 0.09, 0.32], r: 0.35, ty: TY.PAINT }), yellow: A({ c: [0.65, 0.40, 0.03], r: 0.4, ty: TY.PAINT }),
    bag: A({ c: [0.02, 0.022, 0.03], r: 0.22 }), leaf: A({ c: [0.03, 0.10, 0.03], r: 0.45 }), pot: A({ c: [0.30, 0.13, 0.07], r: 0.6, ty: TY.CONCRETE }),
    tower: A({ c: [0.03, 0.03, 0.04], r: 0.5, ty: TY.TOWER, p: 0.0 }), tower2: A({ c: [0.03, 0.03, 0.04], r: 0.4, ty: TY.TOWER, p: 1.0 }),
  };
  const walls = [
    A({ c: [0.20, 0.195, 0.19], r: 0.7, ty: TY.CONCRETE }), A({ c: [0.17, 0.12, 0.10], r: 0.24, ty: TY.TILE, p: 0 }), A({ c: [0.10, 0.13, 0.15], r: 0.2, ty: TY.TILE, p: 0 }), A({ c: [0.26, 0.24, 0.21], r: 0.65, ty: TY.PLASTER }),
    A({ c: [0.12, 0.14, 0.17], r: 0.6, ty: TY.PLASTER }), A({ c: [0.26, 0.25, 0.25], r: 0.22, ty: TY.TILE, p: 1 }), A({ c: [0.19, 0.10, 0.085], r: 0.6, ty: TY.PLASTER })];
  const shutter = A({ c: [0.30, 0.31, 0.33], r: 0.38, ty: TY.METALW });
  const light = (type, c, u, v, e, n) => { const area = type === 2 ? 2 * Math.hypot(...u) : 4 * Math.hypot(...cross(u, v)); lights.push({ type, c, u, v, e, n: n ?? norm(cross(u, v)), area }); };
  const texLight = (avg, k) => mul(avg, k);
  const glowQuad = (p, u, v, tex, k, list = true) => {
    const m = A({ c: [0, 0, 0], r: 0.25, e: [k, k, k], fl: FL.TEXE | (list ? FL.INLIGHT : 0) });
    M.quad(p, u, v, m, tex.r); if (list) light(0, add(p, mul(add(u, v), 0.5)), mul(u, 0.5), mul(v, 0.5), texLight(tex.avg, k));
  };
  const tubeMats = new Map();
  const neonTube = (pts, hex, k = 16, r = 0.014, closed = false) => {
    const key = hex + ':' + k; if (!tubeMats.has(key)) { const e = E(hex, k), w = e.map(x => x + k * 0.05); tubeMats.set(key, [A({ c: [0, 0, 0], r: 0.3, e: w, fl: FL.INLIGHT | FL.NOSHADOW }), w]); }
    const [m, w] = tubeMats.get(key); M.tube(pts, r, m, 7, closed);
    const n = pts.length, segs = closed ? n : n - 1, step = Math.max(1, Math.ceil(segs / 6));
    for (let i = 0; i < segs; i += step) { const a = pts[i], b = pts[Math.min(i + step, closed ? 1e9 : n - 1) % n], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; if (Math.hypot(...d) < 0.02) continue; light(2, mul(add(a, b), 0.5), mul(d, 0.5), [r, 0, 0], w, [0, 1, 0]); }
  };
  const SG = [];
  const sign = (text, col, bg, vert, w, h, style = 'neon', sub) => { const s = atlas.add(w, h, (g, W, H) => signArt(g, W, H, { text, col: PAL[col], bg: PAL[bg] ?? bg, vert, style, sub })); s.text = text; s.style = style; return s; };
  const V = [
    sign('ラーメン', 'red', 'amber', 1, 300, 1080), sign('電脳喫茶', 'cyan', 'pink', 1, 300, 1080), sign('居酒屋', 'white', 0xc01810, 1, 300, 860, 'panel'), sign('カラオケ', 'pink', 'cyan', 1, 300, 1080), sign('薬', 'green', 'green', 1, 340, 400),
    sign('麻雀', 'amber', 'red', 1, 300, 640), sign('充電所', 'cyan', 0x062a4a, 1, 300, 860, 'panel', '24時間'), sign('部品', 'yellow', 'blue', 1, 300, 640), sign('ホテル銀河', 'violet', 'cyan', 1, 300, 1300), sign('珈琲', 'amber', 0x2a1206, 1, 300, 640, 'panel'),
    sign('占い', 'violet', 'pink', 1, 300, 640), sign('夜光堂', 'white', 0x5a16b0, 1, 300, 860, 'panel'), sign('寿司', 'white', 0x0d3fa8, 1, 300, 640, 'panel'), sign('餃子', 'red', 0xffd9a0, 1, 300, 640, 'panel'), sign('ネオン湯', 'cyan', 'violet', 1, 300, 1080), sign('質', 'red', 0xfff0d0, 1, 340, 400, 'panel')];
  const HZ = [
    sign('中華そば 月光軒', 'yellow', 0xa3130c, 0, 1400, 260, 'panel'), sign('ロボット整備', 'cyan', 'pink', 0, 1300, 300), sign('酒場 流星', 'amber', 'red', 0, 1100, 300), sign('中古部品', 'white', 0x0b4fae, 0, 1100, 260, 'panel', '買取・修理・交換'), sign('ゲーム', 'pink', 'blue', 0, 900, 320),
    sign('喫茶 ひかり', 'white', 0x146b4a, 0, 1200, 260, 'panel'), sign('スナック 星', 'pink', 'violet', 0, 1200, 300), sign('深夜営業', 'red', 'amber', 0, 1100, 300)];
  const ARCH = sign('電脳横丁', 'pink', 'cyan', 0, 2000, 460);
  const bill = atlas.add(1200, 800, (g, w, h) => {
    const a = g.createLinearGradient(0, 0, 0, h); a.addColorStop(0, '#14043a'); a.addColorStop(0.5, '#c0186e'); a.addColorStop(0.62, '#ff7a2a'); a.addColorStop(0.63, '#081c4a'); a.addColorStop(1, '#03122a'); g.fillStyle = a; g.fillRect(0, 0, w, h);
    const s = g.createLinearGradient(0, h * 0.2, 0, h * 0.63); s.addColorStop(0, '#fff2a0'); s.addColorStop(1, '#ff3a7a'); g.fillStyle = s; g.beginPath(); g.arc(w / 2, h * 0.5, h * 0.27, 0, 7); g.fill();
    g.fillStyle = '#c0186e'; for (let i = 0; i < 6; i++) g.fillRect(w * 0.2, h * (0.44 + i * 0.036), w * 0.6, h * 0.005 * (i + 1)); g.fillStyle = a; g.fillRect(0, h * 0.63, w, h);
    g.strokeStyle = 'rgba(40,220,255,.8)'; g.lineWidth = 3; for (let i = -14; i <= 14; i++) { g.beginPath(); g.moveTo(w / 2 + i * 14, h * 0.63); g.lineTo(w / 2 + i * 130, h); g.stroke(); } for (let i = 0; i < 9; i++) { const y = h * (0.63 + 0.37 * (i / 9) ** 2); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } });
  const win = [];
  for (let i = 0; i < 9; i++) win.push(atlas.add(220, 260, (g, w, h) => {
    const base = ['#ffcf8a', '#ffe3b8', '#bfe0ff', '#ffb36a', '#ff9ac8', '#d8ffe8'][i % 6], gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, base); gr.addColorStop(1, '#5a4030'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    if (i % 3 === 0) { g.fillStyle = 'rgba(30,18,12,.55)'; for (let y = 0; y < h * R.range(0.4, 1); y += 13) g.fillRect(0, y, w, 7); }
    else if (i % 3 === 1) { for (const sx of [0, w * 0.66]) for (let x = 0; x < w * 0.34; x += 12) { g.fillStyle = `rgba(${120 + 60 * Math.sin(x)},70,50,.75)`; g.fillRect(sx + x, 0, 12, h); } }
    else { g.fillStyle = 'rgba(25,15,15,.8)'; g.fillRect(w * 0.1, h * 0.62, w * 0.35, h); g.beginPath(); g.ellipse(w * 0.68, h * 0.72, 24, 30, 0, 0, 7); g.fill(); g.fillRect(w * 0.55, h * 0.83, w * 0.28, h); }
    g.fillStyle = '#0a0808'; g.fillRect(w / 2 - 4, 0, 8, h);
  }));
  const inter = [];
  for (let i = 0; i < 4; i++) inter.push(atlas.add(900, 560, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, ['#ffd9a0', '#e8f4ff', '#ffc890', '#ffd0e8'][i]); gr.addColorStop(1, ['#6a3a1c', '#4a6a80', '#5a2a14', '#6a3050'][i]); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let s = 0; s < 4; s++) { const y = h * (0.24 + s * 0.2); g.fillStyle = 'rgba(30,16,10,.9)'; g.fillRect(0, y, w, 12); for (let x = 12; x < w - 30;) { const bw = R.range(12, 44), bh = R.range(30, 92); g.fillStyle = css(R.pick([0xb8321e, 0x2a6a8a, 0xd8a030, 0x3a7a4a, 0xe8e0d0, 0x6a2a6a, 0x202028]), 0.9); if (i % 2) g.fillRect(x, y - bh, bw, bh); else { g.fillRect(x + bw * 0.1, y - bh * 0.7, bw * 0.8, bh * 0.7); g.fillRect(x + bw * 0.34, y - bh, bw * 0.32, bh * 0.4); } const lw = bw * (i % 2 ? 0.76 : 0.6), lx = x + (bw - lw) / 2; g.fillStyle = 'rgba(245,238,220,.85)'; g.fillRect(lx, y - bh * 0.52, lw, bh * 0.3); g.fillStyle = css(R.pick([0xb02018, 0x203060, 0x206040, 0x181818]), 0.9); g.fillRect(lx + lw * 0.15, y - bh * 0.46, lw * 0.7, bh * 0.05); g.fillRect(lx + lw * 0.3, y - bh * 0.37, lw * 0.4, bh * 0.1); g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(x + bw * 0.16, y - bh * (i % 2 ? 0.97 : 0.68), bw * 0.1, bh * 0.6); x += bw + R.range(3, 14); } }
  }));
  const vend = [0, 1].map(i => atlas.add(420, 760, (g, w, h) => {
    g.fillStyle = i ? '#e8f2ff' : '#fff4e6'; g.fillRect(0, 0, w, h); g.fillStyle = i ? '#0a4aa0' : '#b01810'; g.fillRect(0, 0, w, h * 0.09); g.font = `900 ${h * 0.055}px ${GOTH}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(i ? 'つめた〜い' : 'あったか〜い', w / 2, h * 0.047);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) { const x = w * (0.07 + c * 0.125), y = h * (0.13 + r * 0.155), k = R.pick([0xd82a20, 0x1a6ad0, 0x1a9a50, 0xe8b020, 0x603018, 0x18181c, 0xf0f0f0, 0xe05a90]); g.fillStyle = css(k); g.beginPath(); g.roundRect(x, y, w * 0.088, h * 0.095, 6); g.fill(); g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(x + 6, y + h * 0.03, w * 0.088 - 12, h * 0.022); g.fillStyle = '#e02020'; g.fillRect(x + 4, y + h * 0.105, w * 0.06, h * 0.012); }
    g.fillStyle = i ? '#1a5ab8' : '#c02a1a'; g.fillRect(0, h * 0.61, w, h * 0.39); g.fillStyle = '#101014'; g.fillRect(w * 0.12, h * 0.84, w * 0.62, h * 0.09); g.fillRect(w * 0.8, h * 0.66, w * 0.12, h * 0.12); g.fillStyle = '#fff'; g.font = `900 ${h * 0.1}px ${GOTH}`; g.fillText(i ? '冷' : '温', w * 0.4, h * 0.73); }));
  const noren = [['らーめん', '#8a1410'], ['酒', '#14285a']].map(([s, c]) => atlas.add(900, 300, (g, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = '#efe6d2'; g.font = `900 ${h * 0.6}px ${MIN}`; g.textAlign = 'center'; g.textBaseline = 'middle'; const a = [...s]; a.forEach((ch, i) => g.fillText(ch, w * (i + 0.5) / a.length, h * 0.52)); g.fillStyle = '#050505'; for (let i = 1; i < 4; i++) g.fillRect(w * i / 4 - 3, h * 0.22, 6, h); }));
  const lant = atlas.add(900, 420, (g, w, h) => { g.fillStyle = '#ff3a18'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 26) { g.fillStyle = 'rgba(90,5,0,.55)'; g.fillRect(0, y, w, 5); } g.fillStyle = '#1a0402'; g.font = `900 ${h * 0.36}px ${MIN}`; g.textAlign = 'center'; for (const x of [0, 0.25, 0.5, 0.75, 1]) { g.fillText('酒', w * x, h * 0.46); g.fillText('処', w * x, h * 0.84); } });
  const fan = atlas.add(360, 300, (g, w, h) => { g.fillStyle = '#8d8d86'; g.fillRect(0, 0, w, h); g.fillStyle = '#141414'; g.beginPath(); g.arc(w * 0.42, h / 2, h * 0.42, 0, 7); g.fill(); g.strokeStyle = '#777770'; g.lineWidth = 3; for (let r = 0.08; r < 0.42; r += 0.055) { g.beginPath(); g.arc(w * 0.42, h / 2, h * r, 0, 7); g.stroke(); } for (let a = 0; a < 6; a++) { g.beginPath(); g.moveTo(w * 0.42, h / 2); g.lineTo(w * 0.42 + h * 0.42 * Math.cos(a * 1.047), h / 2 + h * 0.42 * Math.sin(a * 1.047)); g.stroke(); } g.fillStyle = '#5a5a55'; for (let y = 30; y < h - 30; y += 14) g.fillRect(w * 0.83, y, w * 0.12, 5); });
  const poster = [0, 1, 2, 3].map(i => atlas.add(260, 360, (g, w, h) => { g.fillStyle = ['#c8c0a8', '#b03a2a', '#1a3a6a', '#d0a030'][i]; g.fillRect(0, 0, w, h); g.fillStyle = ['#a01810', '#f0e0c0', '#e8e8f0', '#201008'][i]; g.font = `900 ${w * 0.3}px ${GOTH}`; g.textAlign = 'center'; const s = ['求人', '祭', '月夜', '特売'][i]; g.fillText(s, w / 2, h * 0.32); g.beginPath(); g.arc(w / 2, h * 0.62, w * 0.22, 0, 7); g.fill(); g.font = `700 ${w * 0.08}px ${GOTH}`; g.fillText(['ロボット可', '今夜 七時', '新曲 発売中', '電池 半額'][i], w / 2, h * 0.93); }));
  const rob = {
    num: atlas.add(256, 256, (g, w, h) => { g.fillStyle = '#e8e2d4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c1c20'; g.font = `900 ${h * 0.8}px "Arial Black",${GOTH}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('07', w / 2, h * 0.54, w * 0.96); }).r,
    back: atlas.add(360, 560, (g, w, h) => { g.fillStyle = '#e8e2d4'; g.fillRect(0, 0, w, h); g.fillStyle = '#e0560e'; g.fillRect(0, h * 0.78, w, h * 0.09); g.fillStyle = '#1c1c20'; g.font = `900 ${w * 0.6}px ${GOTH}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('配', w / 2, h * 0.21); g.fillText('達', w / 2, h * 0.58); }).r,
    head: atlas.add(400, 100, (g, w, h) => { g.fillStyle = '#e8e2d4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c1c20'; g.font = `800 ${h * 0.8}px ${GOTH}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N-07', w / 2, h * 0.55); }).r,
    arm: atlas.add(256, 256, (g, w, h) => { g.fillStyle = '#e8e2d4'; g.fillRect(0, 0, w, h); g.strokeStyle = '#1c1c20'; g.lineWidth = 20; g.beginPath(); g.arc(w / 2, h / 2, w * 0.36, 0, 7); g.stroke(); g.fillStyle = '#e0560e'; g.beginPath(); g.moveTo(w * 0.56, h * 0.2); g.lineTo(w * 0.32, h * 0.56); g.lineTo(w * 0.48, h * 0.56); g.lineTo(w * 0.42, h * 0.82); g.lineTo(w * 0.68, h * 0.44); g.lineTo(w * 0.52, h * 0.44); g.fill(); }).r,
    leg: atlas.add(180, 360, (g, w, h) => { g.fillStyle = '#e8e2d4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c1c20'; g.font = `800 ${w * 0.34}px ${GOTH}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('注意', w / 2, h * 0.3); g.fillStyle = '#e0560e'; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(w * (0.02 + i * 0.25), h * 0.62); g.lineTo(w * (0.16 + i * 0.25), h * 0.62); g.lineTo(w * (0.08 + i * 0.25), h * 0.78); g.lineTo(w * (-0.06 + i * 0.25), h * 0.78); g.fill(); } }).r,
  };
  const texMat = (t, r = 0.6) => A({ c: [1, 1, 1], r, fl: FL.TEXA });
  const fanM = texMat(fan), norenM = noren.map(() => texMat(0, 0.8)), postM = poster.map(() => texMat(0, 0.5));
  M.quad([-ROAD, 0, Z1], [2 * ROAD, 0, 0], [0, 0, Z0 - Z1], mats.asphalt);
  for (const s of [-1, 1]) { const a = s > 0 ? ROAD : -W - 4, b = s > 0 ? W + 4 : -ROAD; M.box([a, -0.2, Z0], [b, CURB, Z1], mats.pave, { nx: mats.curb, px: mats.curb }); for (let z = Z0; z < Z1; z += 1.2) M.box([s > 0 ? ROAD - 0.004 : -ROAD - 0.13, 0, z + 0.006], [s > 0 ? ROAD + 0.13 : -ROAD + 0.004, CURB + 0.006, z + 1.194], mats.curb); }
  const facade = (s, z0, y0, wz, hy, out, m, r) => s > 0 ? M.quad([W - out, y0, z0], [0, 0, wz], [0, hy, 0], m, r) : M.quad([-W + out, y0, z0 + wz], [0, 0, -wz], [0, hy, 0], m, r);
  const facadeGlow = (s, z0, y0, wz, hy, out, t, k, list) => s > 0 ? glowQuad([W - out, y0, z0], [0, 0, wz], [0, hy, 0], t, k, list) : glowQuad([-W + out, y0, z0 + wz], [0, 0, -wz], [0, hy, 0], t, k, list);
  const bx = (s, o0, o1, y0, y1, z0, z1, m, f) => M.box([s > 0 ? W - o1 : -W + o0, y0, z0], [s > 0 ? W - o0 : -W + o1, y1, z1], m, f);
  const acUnit = (s, y, z, o = 0) => { bx(s, o + 0.02, o + 0.32, y, y + 0.56, z, z + 0.78, mats.ac); facade(s, z + 0.03, y + 0.03, 0.72, 0.5, o + 0.3225, fanM, fan.r); bx(s, 0, o + 0.3, y - 0.04, y - 0.01, z + 0.08, z + 0.12, mats.dark); bx(s, 0, o + 0.3, y - 0.04, y - 0.01, z + 0.64, z + 0.68, mats.dark); const x = s * (W - 0.05); M.tube([[x, y + 0.1, z + 0.8], [x, y - 0.3, z + 0.86], [x, y - 1.6, z + 0.86]], 0.018, mats.ac, 6); };
  const lantern = (x, y, z, k = 3.2, r = 0.17) => {
    const m = A({ c: [0.2, 0.02, 0.01], r: 0.6, e: [k, k, k], fl: FL.TEXE | FL.INLIGHT | FL.NOSHADOW, ty: TY.LANTERN }), pr = []; for (let i = 0; i <= 14; i++) { const a = -1 + 2 * i / 14; pr.push([r * Math.sqrt(1 - 0.86 * a * a) * (1 + 0.02 * (i % 2)), a * r * 1.35]); }
    M.lathe([x, y, z], pr, m, 24, lant.r); M.lathe([x, y + r * 1.35, z], [[0.001, 0.03], [r * 0.45, 0.03], [r * 0.45, -0.02]], mats.black, 16); M.lathe([x, y - r * 1.35, z], [[r * 0.45, 0.02], [r * 0.45, -0.03], [0.001, -0.03]], mats.black, 16); M.tube([[x, y + r * 1.4, z], [x, y + r * 1.4 + 0.25, z]], 0.005, mats.cable, 5);
    light(2, [x, y, z], [0, r * 1.2, 0], [r * 0.85, 0, 0], mul(lant.avg, k), [0, 1, 0]);
  };
  const blade = (s, z, y, t, w, k, off = 0.18) => {
    const h = w / t.asp, x0 = s > 0 ? W - off - w : -W + off, x1 = x0 + w, d = 0.11;
    M.box([x0 - 0.03, y - 0.03, z - d], [x1 + 0.03, y + h + 0.03, z + d], mats.dark);
    glowQuad([x0, y, z + d + 0.004], [w, 0, 0], [0, h, 0], t, k); glowQuad([x1, y, z - d - 0.004], [-w, 0, 0], [0, h, 0], t, k);
    for (const yy of [y + h * 0.15, y + h * 0.85]) M.tube([[s * (W + 0.02), yy, z], [s > 0 ? x1 : x0, yy, z]], 0.022, mats.steel, 6);
  };
  const vending = (s, z, i) => { const o = 0.42; bx(s, -0.3, o, CURB, CURB + 1.83, z, z + 1.0, i ? mats.blue : mats.red); facadeGlow(s, z + 0.04, CURB + 0.05, 0.92, 1.73, o + 0.004, vend[i], 2.6); };
  const crate = (x, y, z, a, m) => { const c = Math.cos(a), q = Math.sin(a), tmp = new Mesh(); for (let i = 0; i < 4; i++) { const h = i * 0.072; tmp.box([-0.2, h, -0.15], [0.2, h + 0.05, 0.15], m); } tmp.box([-0.185, 0, -0.135], [0.185, 0.27, 0.135], mats.black); const b = M.P.length / 3; for (let i = 0; i < tmp.P.length; i += 3) { const [px, py, pz] = tmp.P.slice(i, i + 3), [nx, ny, nz] = tmp.N.slice(i, i + 3); M.vert([x + px * c + pz * q, y + py, z - px * q + pz * c], [nx * c + nz * q, ny, -nx * q + nz * c]); } tmp.I.forEach((v, i) => M.I.push(v + b)); tmp.M.forEach(v => M.M.push(v)); };
  const bag = (x, y, z, r, sd) => meshSDF(M, (px, py, pz) => { const a = px - x, b = py - y, c = pz - z, w = 0.016 * Math.sin(a * 38 + sd) * Math.sin(c * 31 + sd * 2) * Math.sin(b * 23 + 1) + 0.008 * Math.sin((a + b * 0.6) * 71 + sd); return (smin(L3(a, (b - r * 0.72) * 1.18, c) - r, Math.max(L3(a, 0, c) - 0.035 - Math.max(0, b - r * 1.62) * 0.7, Math.abs(b - r * 1.68) - 0.07), 0.09) + w) * 0.7; }, [x - r * 1.3, y, z - r * 1.3], [x + r * 1.3, y + r * 2.1, z + r * 1.3], 0.02, mats.bag);
  const plant = (x, y, z, h) => { M.lathe([x, y, z], [[0.001, 0], [0.11, 0], [0.15, 0.24], [0.135, 0.24], [0.001, 0.2]], mats.pot, 14); for (let i = 0; i < 46; i++) { const a = R() * 6.28, e = R.range(0.2, 1.25), l = R.range(0.12, 0.22), b = [x + Math.cos(a) * 0.05, y + 0.22 + R() * h * 0.8, z + Math.sin(a) * 0.05], d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], sd = [-Math.sin(a) * 0.045, 0, Math.cos(a) * 0.045], t = add(b, mul(d, l)), n = norm(cross(sd, d)), m = add(b, mul(d, l * 0.45)); const v = [b, add(m, sd), t, add(m, mul(sd, -1))].map(p => M.vert(p, n)); M.tri(v[0], v[1], v[2], mats.leaf); M.tri(v[0], v[2], v[3], mats.leaf); } };
  const cone = (x, z) => { M.box([x - 0.17, 0, z - 0.17], [x + 0.17, 0.03, z + 0.17], mats.black); M.lathe([x, 0.03, z], [[0.13, 0], [0.024, 0.62], [0.001, 0.63]], A({ c: [0.85, 0.12, 0.02], r: 0.4 }), 18); M.lathe([x, 0.03, z], [[0.094, 0.25], [0.071, 0.38]], A({ c: [0.75, 0.75, 0.72], r: 0.3 }), 18); };
  const aSign = (x, z, t, k) => { const w = 0.52, h = w / t.asp; M.box([x - w / 2 - 0.03, CURB, z - 0.13], [x + w / 2 + 0.03, CURB + h + 0.16, z + 0.13], mats.dark); glowQuad([x - w / 2, CURB + 0.1, z + 0.134], [w, 0, 0], [0, h, 0], t, k); glowQuad([x + w / 2, CURB + 0.1, z - 0.134], [-w, 0, 0], [0, h, 0], t, k); };
  const bike = (x, z, s) => { const y = CURB + 0.33, a = 0.52, c = A({ c: R.pick([[0.35, 0.03, 0.03], [0.05, 0.2, 0.25], [0.4, 0.4, 0.4]]), r: 0.25 }), L = s * 0.06; for (const q of [-a, a]) { const p = []; for (let i = 0; i < 28; i++) p.push([x, y + 0.32 * Math.sin(i / 28 * 6.2832), z + q + 0.32 * Math.cos(i / 28 * 6.2832)]); M.tube(p, 0.017, mats.black, 6, true); for (let i = 0; i < 9; i++) { const g = i / 9 * Math.PI; M.tube([[x, y + 0.31 * Math.sin(g), z + q + 0.31 * Math.cos(g)], [x, y - 0.31 * Math.sin(g), z + q - 0.31 * Math.cos(g)]], 0.002, mats.steel, 4); } } const bb = [x, y - 0.03, z - 0.04], seat = [x + L * 0.3, y + 0.42, z - 0.18], hd = [x, y + 0.42, z + 0.36]; for (const q of [[bb, seat], [bb, hd], [seat, hd], [[x, y, z - a], bb], [[x, y, z - a], seat], [hd, [x, y, z + a]]]) M.tube(q, 0.015, c, 7); M.tube([hd, [x, y + 0.58, z + 0.32]], 0.013, mats.steel, 6); M.tube([[x - 0.26, y + 0.6, z + 0.2], [x - 0.1, y + 0.58, z + 0.33], [x + 0.1, y + 0.58, z + 0.33], [x + 0.26, y + 0.6, z + 0.2]], 0.012, mats.steel, 6); M.box([x - 0.07, y + 0.45, z - 0.32], [x + 0.07, y + 0.5, z - 0.08], mats.black); M.box([x - 0.16, y + 0.32, z + 0.42], [x + 0.16, y + 0.55, z + 0.68], mats.dark, { py: null }); };
  let vi = 0, hi = 0; const nextV = () => V[vi++ % V.length], nextH = () => HZ[hi++ % HZ.length];
  const DEEP = 3.0, GF = 3.15;
  const building = (s, z0, z1, floors, kind) => {
    const L = z1 - z0, FH = 2.9, H = GF + floors * FH, wall = R.pick(walls), x0 = s > 0 ? W : -W - 9, x1 = s > 0 ? W + 9 : -W, inner = s > 0 ? 'nx' : 'px';
    M.box([x0, GF, z0 + 0.03], [x1, H, z1 - 0.03], wall); bx(s, -0.3, 0.1, H - 0.08, H + 0.5, z0 + 0.03, z1 - 0.03, walls[0]);
    const pil = 0.32; bx(s, -DEEP, 0, 0, GF, z0 + 0.03, z0 + pil, wall); bx(s, -DEEP, 0, 0, GF, z1 - pil, z1 - 0.03, wall);
    const a = z0 + pil, b = z1 - pil, w = b - a;
    if (kind === 'shop' || kind === 'izakaya') {
      const it = R.pick(inter), k = R.range(0.75, 1.25), warm = kind === 'izakaya' || R.chance(0.5), hY = 2.45;
      bx(s, -DEEP - 0.1, -DEEP, 0, GF, a, b, mats.dark); facadeGlow(s, a, CURB + 0.02, w, hY, -DEEP + 0.01, it, k, false);
      bx(s, -DEEP, 0, CURB, CURB + 0.012, a, b, mats.wood); bx(s, -DEEP, 0, hY + 0.12, GF, a, b, mats.ceil);
      const lw = mul(warm ? [1, 0.62, 0.30] : [0.75, 0.9, 1], 7), lm = A({ c: [0, 0, 0], e: lw, fl: FL.INLIGHT });
      const xc = s * (W + 1.0), zc = (a + b) / 2, hw = 0.35, hl = w * 0.3; M.quad([xc - hw, hY + 0.115, zc - hl], [2 * hw, 0, 0], [0, 0, 2 * hl], lm); light(0, [xc, hY + 0.114, zc], [hw, 0, 0], [0, 0, hl], lw, [0, -1, 0]);
      for (let i = 0; i < 4; i++) { const zz = mix(a + 0.4, b - 0.4, i / 3); M.box([s * (W + 1.25) - 0.16, CURB, zz - 0.16], [s * (W + 1.25) + 0.16, CURB + 0.72, zz + 0.16], mats.wood); } bx(s, -2.2, -1.7, CURB, CURB + 1.05, a + 0.1, b - 0.1, mats.wood);
      const door = a + w * R.pick([0.12, 0.6]), dw = Math.min(1.1, w * 0.3);
      facade(s, a, CURB + 0.02, w, hY - 0.1, -0.12, mats.glass); const nb = Math.max(3, Math.round(w / 0.95)); for (let i = 0; i <= nb; i++) { const zz = a + w * i / nb; bx(s, -0.16, -0.08, CURB, hY + 0.12, zz - 0.025, zz + 0.025, kind === 'izakaya' ? mats.wood : mats.dark); } bx(s, -0.17, -0.07, CURB, CURB + (kind === 'izakaya' ? 0.7 : 0.35), a, b, kind === 'izakaya' ? mats.wood : mats.dark); bx(s, -0.16, -0.08, 1.98, 2.04, a, b, kind === 'izakaya' ? mats.wood : mats.dark);
      if (kind === 'izakaya') { const q = R() < 0.5 ? 0 : 1; facade(s, door, 1.72, Math.max(1.5, dw), 0.55, 0.05, norenM[q], noren[q].r); M.tube([[s * (W - 0.05), 2.28, door - 0.1], [s * (W - 0.05), 2.28, door + Math.max(1.5, dw) + 0.1]], 0.014, mats.wood, 6); for (let i = 0; i < 3; i++) lantern(s * (W - 0.32), 2.16, a + 0.35 + i * (w - 0.7) / 2); }
      const t = nextH(), sh = Math.min(0.72, (w - 0.1) / t.asp), sw = sh * t.asp, zs = (a + b) / 2 - sw / 2; bx(s, 0, 0.2, 2.66, 2.72 + sh + 0.06, zs - 0.05, zs + sw + 0.05, mats.dark); facadeGlow(s, zs, 2.69, sw, sh, 0.204, t, t.style === 'panel' ? 2.4 : 5.5);
      bx(s, 0, 0.75, 2.56, 2.6, a, b, kind === 'izakaya' ? mats.wood : mats.dark);
    } else {
      bx(s, -0.4, -0.18, 0, GF, a, b, mats.dark); facade(s, a, CURB, w * 0.62, 2.5, -0.17, shutter); bx(s, -0.18, 0.06, 2.5 + CURB, 2.9, a, a + w * 0.62, mats.dark); bx(s, -0.17, -0.12, CURB, 2.2, a + w * 0.7, a + w * 0.7 + 0.9, mats.rust);
      for (let i = 0; i < 3; i++) { const p = R.int?.(4) ?? Math.floor(R() * 4); facade(s, a + 0.2 + i * 0.75, 1.15 + 0.12 * R(), 0.5, 0.69, -0.165, postM[p], poster[p].r); }
      if (kind === 'vend') { vending(s, a + w * 0.2, 0); vending(s, a + w * 0.2 + 1.08, 1); }
      const t = nextH(), sh = 0.6, sw = Math.min(w * 0.9, sh * t.asp); bx(s, 0, 0.16, 2.95, 3.0 + sw / t.asp + 0.05, a, a + sw + 0.1, mats.dark); facadeGlow(s, a + 0.05, 2.98, sw, sw / t.asp, 0.164, t, t.style === 'panel' ? 1.8 : 5);
    }
    const nw = Math.max(2, Math.round(L / 1.9)), cw = (L - 0.5) / nw, balc = R.chance(0.3);
    for (let f = 0; f < floors; f++) {
      const y = GF + f * FH; bx(s, 0, 0.09, y - 0.06, y + 0.08, z0 + 0.03, z1 - 0.03, walls[0]);
      for (let i = 0; i < nw; i++) {
        const zz = z0 + 0.25 + cw * i + cw * 0.16, ww = cw * 0.68, wy = y + 0.85, wh = 1.45;
        if (R.chance(0.42)) facadeGlow(s, zz, wy, ww, wh, 0.02, R.pick(win), R.range(0.35, 1.5), false); else facade(s, zz, wy, ww, wh, 0.02, mats.dglass);
        bx(s, 0, 0.07, wy - 0.07, wy, zz - 0.06, zz + ww + 0.06, mats.steel); bx(s, 0, 0.06, wy + wh, wy + wh + 0.05, zz - 0.05, zz + ww + 0.05, mats.dark); bx(s, 0, 0.06, wy, wy + wh, zz - 0.05, zz, mats.dark); bx(s, 0, 0.06, wy, wy + wh, zz + ww, zz + ww + 0.05, mats.dark); bx(s, 0, 0.045, wy, wy + wh, zz + ww / 2 - 0.02, zz + ww / 2 + 0.02, mats.dark);
        if (balc && f > 0) { bx(s, 0, 0.6, y - 0.05, y + 0.05, zz - 0.15, zz + ww + 0.15, walls[0]); for (let q = 0; q <= 9; q++) { const bz = mix(zz - 0.13, zz + ww + 0.13, q / 9); M.tube([[s * (W - 0.57), y + 0.05, bz], [s * (W - 0.57), y + 0.92, bz]], 0.009, mats.dark, 5); } M.tube([[s * (W - 0.57), y + 0.93, zz - 0.15], [s * (W - 0.57), y + 0.93, zz + ww + 0.15]], 0.018, mats.dark, 6); }
        else if (R.chance(0.34)) acUnit(s, y + 0.18, zz + ww * 0.1);
      }
    }
    for (let i = 0; i < 2; i++) { const zz = R.range(z0 + 0.1, z0 + 0.22) + i * (L - 0.35), x = s * (W - 0.06); M.tube([[x, 0.1, zz], [x, H, zz]], 0.035 + 0.015 * R(), R.pick([mats.steel, mats.rust, mats.ac]), 8); }
    if (R.chance(0.75)) { const c = PAL[R.pick(['pink', 'cyan', 'violet', 'amber', 'green'])], y = GF + FH * Math.floor(R.range(0, Math.min(3, floors))) + 0.14, x = s * (W - 0.13); neonTube([[x, y, z0 + 0.2], [x, y, (z0 + z1) / 2], [x, y, z1 - 0.2]], c, 13); }
    return H;
  };
  const kinds = { 1: ['shop', 'vend', 'izakaya', 'shop', 'shut', 'izakaya', 'shop', 'vend', 'izakaya', 'shop', 'shut', 'shop'], '-1': ['izakaya', 'shop', 'shut', 'vend', 'izakaya', 'shop', 'izakaya', 'shop', 'vend', 'shop', 'izakaya', 'shut'] };
  for (const s of [1, -1]) {
    let z = -46 + (s > 0 ? 0 : 2.3), i = 0;
    while (z < 54) {
      const L = R.range(5.4, 8.2), H = building(s, z, z + L, 2 + Math.floor(R() * 5), kinds[s][i % 12]); i++;
      const t = nextV(), w = R.range(0.72, 1.0), h = w / t.asp; blade(s, z + 0.5, R.range(3.7, 4.6), t, w, t.style === 'panel' ? 2.6 : 6.5);
      if (H > 9.5) { const t2 = nextV(), w2 = R.range(0.8, 1.15); if (4.6 + h + w2 / t2.asp < H + 1) blade(s, z + L * 0.55, 4.9 + h * 0.75, t2, w2, t2.style === 'panel' ? 2.2 : 6, 0.2); }
      z += L;
    }
    M.box([s > 0 ? W : -W - 9, 0, Z0], [s > 0 ? W + 9 : -W, 14, -46], mats.tower); M.box([s > 0 ? W : -W - 9, 0, 54], [s > 0 ? W + 9 : -W, 16, Z1], mats.tower2);
  }
  for (let i = 0; i < 46; i++) { const back = i % 2 ? 1 : -1, x = R.range(-46, 46), z = back > 0 ? R.range(82, 150) : R.range(-150, -78), w = R.range(7, 15), h = R.range(20, 82) * (Math.abs(x) < 8 ? 0.55 : 1); M.box([x - w / 2, 0, z - w / 2], [x + w / 2, h, z + w / 2], i % 3 ? mats.tower : mats.tower2); }
  for (let i = 0; i < 22; i++) { const s = i % 2 ? 1 : -1, z = R.range(-60, 60), w = R.range(8, 14), h = R.range(22, 46); M.box([s * 24 - w / 2, 0, z - w / 2], [s * 24 + w / 2, h, z + w / 2], mats.tower); }
  const gate = (z, k) => {
    for (const s of [-1, 1]) { M.lathe([s * 3.15, 0, z], [[0.13, 0], [0.13, 0.5], [0.085, 0.55], [0.085, 5.3]], mats.red, 16); neonTube([[s * 3.02, 0.7, z + 0.02], [s * 3.02, 4.6, z + 0.02]], PAL.cyan, 14); }
    const w = 4.7, h = w / ARCH.asp, y = 4.75; M.box([-w / 2 - 0.08, y - 0.08, z - 0.14], [w / 2 + 0.08, y + h + 0.08, z + 0.14], mats.dark); glowQuad([-w / 2, y, z + 0.145], [w, 0, 0], [0, h, 0], ARCH, k); glowQuad([w / 2, y, z - 0.145], [-w, 0, 0], [0, h, 0], ARCH, k);
    M.box([-3.3, y - 0.24, z - 0.07], [3.3, y - 0.1, z + 0.07], mats.red); const p = []; for (let i = 0; i <= 20; i++) { const a = -1 + i / 10; p.push([a * 3.2, y + h + 0.12 + 0.75 * (1 - a * a), z]); } neonTube(p, PAL.pink, 15, 0.02); neonTube(p.map(q => [q[0] * 0.96, q[1] - 0.12, z]), PAL.amber, 12, 0.014);
  };
  gate(19.5, 5.2); gate(-19, 5.2);
  glowQuad([-6, 13, -77], [12, 0, 0], [0, 8, 0], bill, 2.2); glowQuad([6.5, 12, 80], [-13, 0, 0], [0, 8.7, 0], bill, 2.4);
  const poles = [-31, -17, -9.5, 3.6, 12.5, 26, 39].map((z, i) => [i % 2 ? 2.62 : -2.62, z]);
  for (const [x, z] of poles) { M.lathe([x, 0, z], [[0.14, 0], [0.1, 9]], walls[0], 14); for (const y of [7.4, 8.2]) M.box([x - 0.7, y, z - 0.05], [x + 0.7, y + 0.09, z + 0.05], mats.steel); M.lathe([x + (x > 0 ? 0.28 : -0.28), 6.2, z], [[0.001, 0], [0.2, 0], [0.2, 0.75], [0.001, 0.8]], mats.ac, 14); }
  const sag = (a, b, d, r) => { const p = []; for (let i = 0; i <= 14; i++) { const t = i / 14; p.push([mix(a[0], b[0], t), mix(a[1], b[1], t) - d * 4 * t * (1 - t), mix(a[2], b[2], t)]); } M.tube(p, r, mats.cable, 5); };
  for (let i = 0; i + 1 < poles.length; i++) for (const o of [-0.62, -0.25, 0.25, 0.62]) for (const y of [7.5, 8.3]) sag([poles[i][0] + o, y, poles[i][1]], [poles[i + 1][0] + o, y, poles[i + 1][1]], R.range(0.25, 0.6), 0.011);
  for (let i = 0; i < 26; i++) { const z = R.range(-34, 42); sag([-W, R.range(4.2, 9), z], [W, R.range(4.2, 9), z + R.range(-4, 4)], R.range(0.15, 0.7), R.range(0.006, 0.014)); }
  for (const [z, y] of [[-13.5, 7.0], [-4.2, 5.0], [6.6, 5.0], [14.5, 7.4]]) { sag([-W, y, z], [W, y, z], 0.45, 0.007); for (let i = 1; i < 6; i++) { const t = i / 6; lantern(mix(-W, W, t), y - 0.45 * 4 * t * (1 - t) - 0.42, z, 2.8, 0.15); } }
  crate(2.95, CURB, -7.6, 0.2, mats.yellow); crate(2.98, CURB + 0.29, -7.63, 0.05, mats.red); crate(2.9, CURB, -7.1, -0.25, mats.red); crate(-3.2, CURB, -1.2, 0.1, mats.blue); crate(-3.15, CURB + 0.29, -1.2, 0.35, mats.yellow); crate(3.2, CURB, 9.8, 0.5, mats.yellow);
  bag(-3.15, CURB, -5.3, 0.27, 1); bag(-2.75, CURB, -5.0, 0.22, 2.2); bag(-3.2, CURB, -4.75, 0.24, 3.1); bag(3.2, CURB, 2.2, 0.26, 4); bag(3.05, CURB, 2.7, 0.21, 5); bag(-3.2, CURB, 11.2, 0.26, 6);
  plant(3.2, CURB, -3.4, 0.6); plant(3.15, CURB, -2.95, 0.45); plant(-3.25, CURB, 3.4, 0.6); plant(-3.2, CURB, 3.85, 0.5); plant(3.25, CURB, 7.0, 0.55); plant(-3.2, CURB, -10, 0.6);
  cone(-2.05, -3.6); cone(2.0, 5.2); cone(2.05, 5.9);
  aSign(-2.85, 0.6, V[9], 2.2); aSign(2.9, -5.2, V[13], 2.0); aSign(-2.9, 7.6, V[6], 2.2); aSign(2.85, 11.6, V[2], 2.0); aSign(2.9, -12.5, V[12], 2.0);
  bike(-2.95, 5.3, 1); bike(3.0, 0.3, -1); bike(-2.95, -8.2, 1);
  return { mesh: M, lights, robotRects: rob };
}
