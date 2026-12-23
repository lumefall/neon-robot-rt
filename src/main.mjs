import { Atlas, Materials, buildCity, FL } from './city.mjs';
import { buildRobot, poseAt, footStrikes, WALK } from './robot.mjs';
import { SceneBuffers } from './bvh.mjs';
import { inv, xf, rng, srgb, mul, sub, dot, norm, cross } from './math.mjs';
import { camera, filmLights, shotOf, FPS } from './shots.mjs';
const text = u => fetch(u).then(r => r.text());
let G;
export async function init(W, H) {
  const log = [], t0 = performance.now(), tick = s => log.push(`${s} ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const lim = {}; for (const k of ['maxStorageBufferBindingSize', 'maxBufferSize', 'maxStorageBuffersPerShaderStage', 'maxTextureDimension2D']) lim[k] = ad.limits[k];
  const dev = await ad.requestDevice({ requiredLimits: lim }); dev.addEventListener('uncapturederror', e => console.error('GPU: ' + e.error.message)); dev.lost.then(i => console.error('GPU lost: ' + i.message));
  const mt = new Materials(), atlas = new Atlas(), city = buildCity(mt, atlas); tick('街');
  const E = (h, k) => mul(srgb(h), k), RB = (c, r, m, fl = 0) => mt.add({ c, r, m, ty: 11, fl });
  const rm = { cream: RB([0.74, 0.70, 0.62], 0.30, 0, FL.DECAL), dark: RB([0.035, 0.036, 0.042], 0.38, 0), orange: RB([0.80, 0.19, 0.022], 0.30, 0), metal: RB([0.62, 0.62, 0.64], 0.26, 1), rubber: RB([0.022, 0.022, 0.024], 0.55, 0), visor: mt.add({ c: [0.006, 0.007, 0.010], r: 0.045 }), eye: mt.add({ c: [0, 0, 0], r: 0.2, e: E(0x5cf0ff, 11) }), glow: mt.add({ c: [0, 0, 0], r: 0.2, e: E(0x38d8ff, 9) }), tail: mt.add({ c: [0, 0, 0], r: 0.2, e: E(0xff3a18, 10) }) };
  const parts = buildRobot(rm, city.robotRects); tick('ロボット');
  const nt = city.mesh.count + parts.reduce((a, p) => a + p.mesh.count, 0), sb = new SceneBuffers(nt), root = sb.add(city.mesh, mt.flags); if (root.root !== 0) throw new Error('root');
  for (const p of parts) Object.assign(p, sb.add(p.mesh, mt.flags)); tick(`BVH 三角形${nt} 光源${city.lights.length}`);
  const buf = (data, usage = GPUBufferUsage.STORAGE) => { const b = dev.createBuffer({ size: Math.ceil(data.byteLength / 16) * 16, usage: usage | GPUBufferUsage.COPY_DST }); dev.queue.writeBuffer(b, 0, data); return b; };
  const empty = (size, usage) => dev.createBuffer({ size, usage });
  const ST = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, NL = city.lights.length + 3, LB = new Float32Array(NL * 20), LU = new Uint32Array(LB.buffer);
  const packLight = (l, i) => { const o = i * 20; LB.set(l.c, o); LU[o + 3] = l.type; LB.set(l.u, o + 4); LB[o + 7] = l.area; LB.set(l.v, o + 8); LB.set(l.e, o + 12); LB.set(l.n, o + 16); }; city.lights.forEach(packLight);
  const NC = 104, CZ0 = -78, CDZ = 1.5, GUIDE = 257, cdf = new Float32Array(NC * (NL + GUIDE));
  const all = [...city.lights]; const buildCdf = () => { for (let c = 0; c < NC; c++) { const z = CZ0 + (c + 0.5) * CDZ; let s = 0; for (let i = 0; i < NL; i++) { const l = all[i], e = 0.3 * l.e[0] + 0.6 * l.e[1] + 0.1 * l.e[2] + 0.02, pw = e * (l.type === 2 ? l.area * 2 * l.v[0] : l.area * (!l.film && Math.abs(l.n[2]) > 0.9 ? (Math.sign(l.n[2]) * (z - l.c[2]) > -0.8 ? 1 : 0) : 1)); s += pw / ((z - l.c[2]) ** 2 + 5); cdf[c * NL + i] = s; } for (let i = 0; i < NL; i++) cdf[c * NL + i] /= s; cdf[c * NL + NL - 1] = 1; for (let g = 0, i = 0; g < GUIDE; g++) { while (i < NL - 1 && cdf[c * NL + i] < g / (GUIDE - 1)) i++; cdf[NC * NL + c * GUIDE + g] = i; } } };
  const setFilm = (shot, t) => { filmLights(shot, t).forEach((f, k) => { const n = norm(sub(f.aim, f.c)), u = norm(cross([0, 1, 0], n)), v = cross(n, u), i = NL - 3 + k; all[i] = { film: true, type: 0, c: f.c, u: mul(u, f.w), v: mul(v, f.w), e: f.e, n, area: 4 * f.w * f.w }; packLight(all[i], i); }); buildCdf(); dev.queue.writeBuffer(lightB, 0, LB); dev.queue.writeBuffer(cdfB, 0, cdf); };
  let lightB, cdfB;
  const at = dev.createTexture({ size: [atlas.W, atlas.H], format: 'rgba8unorm-srgb', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
  dev.queue.copyExternalImageToTexture({ source: atlas.cv }, { texture: at }, [atlas.W, atlas.H]);
  const linear = dev.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const mod = async n => { const m = dev.createShaderModule({ code: await text('src/' + n) }), i = await m.getCompilationInfo(); for (const x of i.messages) if (x.type === 'error') throw new Error(`${n}:${x.lineNum}:${x.linePos} ${x.message}`); return m; };
  const [mT, mP, mR] = await Promise.all(['tracer.wgsl', 'post.wgsl', 'rain.wgsl'].map(mod));
  const np = W * H, C = GPUShaderStage.COMPUTE, HF = 'rgba16float';
  const B = { frame: empty(256, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST), acc: empty(np * 80, ST), a: empty(np * 48, ST), b: empty(np * 48, ST), inst: empty(64 * parts.length * 96, ST), cams: empty(64 * 96, ST), out: empty(np * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC), read: empty(np * 4, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST), drops: empty(20000 * 32, ST), rainU: empty(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST) };
  const ro = { buffer: { type: 'read-only-storage' } }, rw = { buffer: { type: 'storage' } }, un = { buffer: { type: 'uniform' } }, L = es => dev.createBindGroupLayout({ entries: es.map((e, i) => ({ binding: i, visibility: C, ...e })) }), bg = (layout, rs) => dev.createBindGroup({ layout, entries: rs.map((r, i) => ({ binding: i, resource: r instanceof GPUBuffer ? { buffer: r } : r })) });
  const lT = L([un, ro, ro, ro, ro, ro, ro, ro, ro, rw, { texture: {} }, { sampler: {} }]), l0 = L([un, ro, ro, rw]), l1 = L([{ storageTexture: { format: HF } }]), l2 = L([{ texture: {} }, { sampler: {} }, { storageTexture: { format: HF } }, { texture: {} }]), l3 = L([{ texture: {} }, { texture: {} }, { sampler: {} }, rw]), lE = L([]);
  const cp = (module, entryPoint, ls) => dev.createComputePipelineAsync({ layout: dev.createPipelineLayout({ bindGroupLayouts: ls }), compute: { module, entryPoint } });
  const [pT, pRes, pAt, pCo, pDn, pUp, pFi, pRain] = await Promise.all([cp(mT, 'main', [lT]), cp(mP, 'resolve', [l0]), cp(mP, 'atrous', [l0]), cp(mP, 'compose', [l0, l1]), cp(mP, 'down', [l0, lE, l2]), cp(mP, 'up', [l0, lE, l2]), cp(mP, 'finish', [l0, lE, lE, l3]),
    dev.createRenderPipelineAsync({ layout: 'auto', vertex: { module: mR }, fragment: { module: mR, targets: [{ format: HF, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }] }, primitive: { topology: 'triangle-list' } })]); tick('シェーダー');
  const tex = (w, h) => dev.createTexture({ size: [w, h], format: HF, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT }), hdr = tex(W, H), dn = [], up = []; for (let i = 1; i <= 7; i++) { const s = [Math.max(1, W >> i), Math.max(1, H >> i)]; dn.push(tex(...s)); up.push(tex(...s)); }
  const PU = Array.from({ length: 16 }, () => empty(48, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)), one = empty(16, ST);
  lightB = buf(LB); cdfB = buf(cdf); setFilm(0, 0); const matB = buf(mt.pack()), bT = bg(lT, [B.frame, buf(sb.node.subarray(0, sb.nn * 16)), buf(sb.tri), buf(sb.att), matB, B.inst, B.cams, lightB, cdfB, B.acc, at.createView(), linear]);
  const bE = bg(lE, []), b0 = (u, a, b) => bg(l0, [PU[u], B.acc, a, b]);
  const chain = []; { const V = t => t.createView(), D = (s, d, f) => bg(l2, [V(s), linear, V(d), V(f)]); let s = hdr; for (const d of dn) { chain.push([pDn, D(s, d, s === hdr ? dn[6] === d ? dn[0] : dn[6] : hdr), d]); s = d; } let c = dn[6]; chain.mid = chain.length; for (let i = 5; i >= 0; i--) { chain.push([pUp, D(c, up[i], dn[i]), up[i]]); c = up[i]; } }
  G = { LB, cdf, scene: { sb, mats: mt.pack(), atlas, counts: [city.mesh.count, ...parts.map(p => p.mesh.count)] }, setFilm, W, H, np, dev, parts, B, PU, NL, NC, CZ0, CDZ, pT, pRes, pAt, pCo, pFi, pRain, bT, bE, b0, chain, hdr, dn, up, bCo: bg(l1, [hdr.createView()]), bFi: bg(l3, [hdr.createView(), up[0].createView(), linear, B.out]), l3, linear, one,
    bRain: dev.createBindGroup({ layout: pRain.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: B.rainU } }, { binding: 1, resource: { buffer: B.drops } }, { binding: 2, resource: { buffer: B.acc } }, { binding: 3, resource: dn[3].createView() }, { binding: 4, resource: linear }] }), drops: makeDrops() };
  return log.join(' / ');
}
const BOX = [9, 9, 16];
function makeDrops() { const R = rng(77), d = []; for (let i = 0; i < 9000; i++) d.push([R() * BOX[0], R() * BOX[1], R() * BOX[2], R.range(7.2, 9.2), R.range(0.6, 1)]); return d; }
const wrap = (x, m) => x - Math.floor(x / m) * m;
function rainFrame(c0, c1, t0, t1, out) {
  const { W, H } = G; let n = 0;
  const pj = (c, p) => { const d = sub(p, c.pos), z = dot(d, c.fwd); return z < 0.35 ? null : [(dot(d, c.right) / (z * c.tanY * W / H) * 0.5 + 0.5) * W, (0.5 - dot(d, c.up) / (z * c.tanY) * 0.5) * H, z]; };
  const put = (p0, p1, rad, al) => { const a = pj(c0, p0), b = pj(c1, p1); if (!a || !b || n >= 20000) return; const z = (a[2] + b[2]) / 2; if (z < 1.1) return; const px = H / (2 * z * c0.tanY), coc = Math.abs(1 / z - 1 / c0.focus) * z * c0.aperture * px, w = rad * px, ww = Math.max(w, 0.55 * H / 1080) + coc; if (Math.max(a[0], b[0]) < -20 || Math.min(a[0], b[0]) > W + 20 || Math.max(a[1], b[1]) < -20 || Math.min(a[1], b[1]) > H + 20) return; const ln = Math.hypot(a[0] - b[0], a[1] - b[1]); out.set([a[0], a[1], b[0], b[1], ww, al * Math.min(1, w / ww) * ln / (ln + coc * 2 + 1e-3), z, 0], n++ * 8); };
  const o = [c0.pos[0] - BOX[0] / 2, -0.2, c0.pos[2] + c0.fwd[2] * 7 - BOX[2] / 2];
  for (const [x, y, z, v, a] of G.drops) { const P = t => { const wx = 0.5 * t; return [x + wx, y - v * t, z + 0.15 * t]; }, q = P(t0), k = [0, 1, 2].map(i => Math.floor((q[i] - o[i]) / BOX[i]) * BOX[i]), e = P(t1), p0 = sub(q, k), p1 = sub(e, k); if (Math.abs(p0[0]) > 3.55 || p1[1] < 0) continue; put(p0, p1, 0.0011, a * 1.1); }
  for (const f of footStrikes(t1, 0.6)) { const R = rng(Math.round(f.t * 1000) + 5), pd = Math.exp(-(((f.x - 0.35) / 1.35) ** 2) - ((f.z + 2.9) / 1.6) ** 2) + Math.exp(-(((f.x + 0.4) / 1.3) ** 2) - ((f.z - 8.6) / 2.6) ** 2), num = Math.round(20 + 80 * Math.min(1, pd));
    for (let i = 0; i < num; i++) { const a = R() * 6.283, sp = R.range(0.2, 0.95) * (0.55 + 0.6 * pd), vy = R.range(0.5, 1.9) * (0.5 + 0.6 * pd), r0 = R.range(0.06, 0.13), sz = R.range(0.0009, 0.0026), P = t => { const s = Math.max(0, t - f.t); return [f.x + Math.cos(a) * (r0 * 0.7 + sp * s), 0.012 + vy * s - 4.9 * s * s, f.z + Math.sin(a) * (r0 * 1.5 + sp * s)]; }, p0 = P(t0), p1 = P(t1); if (t0 < f.t || p1[1] < 0) continue; put(p0, p1, sz, 1.15); } }
  return n;
}
function frameData(frame, o, nSub) {
  const { W, H, parts } = G, t0 = frame / FPS, sh = 0.5 / FPS, shot = o.shot ?? shotOf(frame), NI = parts.length;
  G.setFilm(shot, t0 + sh / 2);
  const cam = i => camera(shot, t0 + sh * i), cd = new Float32Array(nSub * 24), id = new Float32Array(nSub * NI * 20), iu = new Uint32Array(id.buffer);
  for (let s = 0; s < nSub; s++) {
    const u = (s + 0.5) / nSub, c = cam(u), p = poseAt(t0 + sh * u), k = s * 24; cd.set([...c.pos, c.tanY, ...c.right, c.aperture, ...c.up, c.focus, ...c.fwd, c.time], k); const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    parts.forEach((q, i) => { const m = p[q.name], v = inv(m), e = (s * NI + i) * 20, b = q.bounds; id.set(v, e); id.set(b.slice(0, 3), e + 12); iu[e + 15] = q.root; id.set(b.slice(3), e + 16); for (let c = 0; c < 8; c++) { const w = xf(m, [b[c & 1 ? 3 : 0], b[c & 2 ? 4 : 1], b[c & 4 ? 5 : 2]]); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], w[a]); hi[a] = Math.max(hi[a], w[a]); } } });
    cd.set([...lo, 0, ...hi, 0], k + 16);
  }
  const fb = new ArrayBuffer(256), fu = new Uint32Array(fb), ff = new Float32Array(fb), seed = frame * 131 + 17 + (o.seed ?? 0); fu.set([W, H, 0, nSub, seed, NI, G.NL, o.bounces ?? 4]); ff[8] = o.sigma ?? 0.017; fu[9] = G.NC; ff[10] = G.CZ0; ff[11] = G.CDZ;
  footStrikes(t0 + sh).slice(0, 6).forEach((f, i) => ff.set([f.x, f.z, f.t, 1], 16 + i * 4));
  const dr = new Float32Array(20000 * 8), n = rainFrame(cam(0), cam(1), t0, t0 + sh, dr);
  return { cd, id, fb, fu, seed, dr, n };
}
export async function render(frame, o = {}) {
  const { W, H, np, dev, B, PU } = G, spp = o.spp ?? 32, nSub = Math.min(o.sub ?? 16, spp), { cd, id, fb, fu, seed, dr, n } = frameData(frame, o, nSub);
  dev.queue.writeBuffer(B.cams, 0, cd); dev.queue.writeBuffer(B.inst, 0, id);
  let wait = null; const slice = o.slice ?? H;
  for (let s = 0; s < spp; s++) { for (let r = 0; r < H; r += slice) { fu[2] = s; fu[12] = r; fu[13] = Math.min(H, r + slice); dev.queue.writeBuffer(B.frame, 0, fb); const e = dev.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(G.pT); p.setBindGroup(0, G.bT); p.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(Math.min(slice, H - r) / 8)); p.end(); dev.queue.submit([e.finish()]); } if (s % 8 === 7) { await wait; wait = dev.queue.onSubmittedWorkDone(); } }
  await wait;
  const pu = (i, step, a = 0) => { const b = new ArrayBuffer(48), u = new Uint32Array(b), f = new Float32Array(b), v = new Int32Array(b); u[0] = W; u[1] = H; f[2] = spp; v[3] = step; u[4] = seed; f[5] = o.exposure ?? 1.25; f[6] = o.denoise ?? 1.4; f[7] = o.fade ?? 1; f[9] = a; f[10] = o.bloom ?? 0.10; f[11] = o.grain ?? 1; dev.queue.writeBuffer(PU[i], 0, b); };
  const steps = (o.denoise ?? 1.4) > 0 ? [1, 2, 4, 8, 16] : []; pu(0, 1); steps.forEach((s, i) => pu(i + 1, s)); pu(10, 1, o.bloomR ?? 0.62);
  const e = dev.createCommandEncoder(); let p = e.beginComputePass(); const go = (pl, gs, w = W, h = H) => { p.setPipeline(pl); gs.forEach((g, i) => p.setBindGroup(i, g)); p.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8)); };
  let a = B.a, b = B.b; go(G.pRes, [G.b0(0, b, a)]); steps.forEach((_, i) => { go(G.pAt, [G.b0(i + 1, a, b)]); [a, b] = [b, a]; }); go(G.pCo, [G.b0(0, a, b), G.bCo]);
  G.chain.slice(0, G.chain.mid).forEach(([pl, g, d]) => go(pl, [G.b0(10, a, b), G.bE, g], d.width, d.height)); p.end();
  if (o.rain ?? true) { dev.queue.writeBuffer(B.drops, 0, dr); dev.queue.writeBuffer(B.rainU, 0, new Float32Array([W, H, spp, o.rainGain ?? 1])); const r = e.beginRenderPass({ colorAttachments: [{ view: G.hdr.createView(), loadOp: 'load', storeOp: 'store' }] }); r.setPipeline(G.pRain); r.setBindGroup(0, G.bRain); r.draw(6, n); r.end(); }
  p = e.beginComputePass(); G.chain.slice(G.chain.mid).forEach(([pl, g, d]) => go(pl, [G.b0(10, a, b), G.bE, g], d.width, d.height)); go(G.pFi, [G.b0(0, a, b), G.bE, G.bE, G.bFi]); p.end();
  e.copyBufferToBuffer(B.out, 0, B.read, 0, np * 4); dev.queue.submit([e.finish()]);
  await B.read.mapAsync(GPUMapMode.READ); const px = new Uint8Array(B.read.getMappedRange()).slice(); B.read.unmap();
  const r = await fetch(`frame/${frame}`, { method: 'POST', body: px }); if (!r.ok) throw new Error('送信失敗 ' + r.status); return frame;
}
async function blob(name, list) {
  const parts = list.map(a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength)), out = new Uint8Array(parts.reduce((s, p) => s + 4 + p.length, 0)), dv = new DataView(out.buffer); let o = 0;
  for (const p of parts) { dv.setUint32(o, p.length, true); out.set(p, o + 4); o += 4 + p.length; }
  const r = await fetch('blob/' + name, { method: 'POST', body: out }); if (!r.ok) throw new Error('送信失敗 ' + r.status);
}
export async function dumpScene() {
  const { sb, mats, atlas, counts } = G.scene, px = atlas.cv.getContext('2d').getImageData(0, 0, atlas.W, atlas.H).data;
  await blob('scene.bin', [new Uint32Array([atlas.W, atlas.H, ...counts]), sb.tri, sb.att, mats, px]); return sb.nt;
}
export async function dumpFrame(frame, o = {}) {
  const nSub = o.sub ?? 16, { cd, id, fb, dr, n } = frameData(frame, o, nSub);
  await blob(`f${String(frame).padStart(4, '0')}.bin`, [new Uint32Array([nSub, G.parts.length, G.NL, G.NC, n, o.shot ?? shotOf(frame)]), new Uint8Array(fb), cd, id, G.LB, G.cdf, dr.subarray(0, Math.max(1, n) * 8)]);
}
window.api = { init, render, dumpScene, dumpFrame };
