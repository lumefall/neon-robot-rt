struct Frame { w: u32, h: u32, sample: u32, nSub: u32, seed: u32, nInst: u32, nLights: u32, bounces: u32, sigma: f32, nCells: u32, cellZ0: f32, cellDz: f32, row0: u32, row1: u32, pad0: u32, pad1: u32, foot: array<vec4f, 6> };
struct Cam { pos: vec3f, tanY: f32, right: vec3f, aperture: f32, up: vec3f, focus: f32, fwd: vec3f, time: f32, rmin: vec4f, rmax: vec4f };
struct Node { lmin: vec3f, l: u32, lmax: vec3f, ln: u32, rmin: vec3f, r: u32, rmax: vec3f, rn: u32 };
struct Tri { v0: vec3f, mat: u32, e1: vec3f, fl: u32, e2: vec3f, pad: u32 };
struct Att { n0: u32, n1: u32, n2: u32, t0: u32, t1: u32, t2: u32, cav: u32, wear: u32 };
struct Mat { c: vec3f, r: f32, e: vec3f, m: f32, ty: u32, fl: u32, p: f32, pad: f32 };
struct Inst { r0: vec4f, r1: vec4f, r2: vec4f, bmin: vec3f, root: u32, bmax: vec3f, pad: u32 };
struct Light { c: vec3f, ty: u32, u: vec3f, area: f32, v: vec3f, p0: f32, e: vec3f, p1: f32, n: vec3f, p2: f32 };
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> atts: array<Att>;
@group(0) @binding(4) var<storage, read> mats: array<Mat>;
@group(0) @binding(5) var<storage, read> insts: array<Inst>;
@group(0) @binding(6) var<storage, read> cams: array<Cam>;
@group(0) @binding(7) var<storage, read> lights: array<Light>;
@group(0) @binding(8) var<storage, read> cdf: array<f32>;
@group(0) @binding(9) var<storage, read_write> acc: array<vec4f>;
@group(0) @binding(10) var atlas: texture_2d<f32>;
@group(0) @binding(11) var samp: sampler;
const PI = 3.14159265;
const TEXA = 1u; const TEXE = 2u; const INLIGHT = 4u; const NOSHADOW = 8u; const DECAL = 16u;
var<private> rs: u32;
var<private> sub: u32;
fn pcg(v: u32) -> u32 { let s = v * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
fn rnd() -> f32 { rs = rs * 747796405u + 2891336453u; let w = ((rs >> ((rs >> 28u) + 4u)) ^ rs) * 277803737u; return f32(((w >> 22u) ^ w) >> 8u) / 16777216.0; }
fn owen(x0: u32, s: u32) -> u32 { var x = reverseBits(x0) + s; x ^= x * 0x6c50b47cu; x ^= x * 0xb82f1e52u; x ^= x * 0xc7afe638u; x ^= x * 0x8d22f6e6u; return reverseBits(x); }
fn even(k: u32, s: u32) -> vec2f { let i = owen(k, pcg(s)) & 1023u; var y = 0u; var v = 0x80000000u; for (var j = i; j != 0u; j >>= 1u) { if ((j & 1u) != 0u) { y ^= v; } v ^= v >> 1u; } return vec2f(f32(owen(reverseBits(i), pcg(s + 1u)) >> 8u), f32(owen(y, pcg(s + 2u)) >> 8u)) / 16777216.0; }
fn h21(p: vec2f) -> f32 { let i = vec2u(bitcast<u32>(i32(floor(p.x))), bitcast<u32>(i32(floor(p.y)))); return f32(pcg(i.x + pcg(i.y)) >> 8u) / 16777216.0; }
fn vn(p: vec2f) -> f32 { let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2f(1, 0)), u.x), mix(h21(i + vec2f(0, 1)), h21(i + vec2f(1, 1)), u.x), u.y); }
fn fbm(p0: vec2f) -> f32 { var p = p0; var a = 0.5; var s = 0.0; for (var i = 0; i < 4; i++) { s += a * vn(p); p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; } return s / 0.9375; }
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn dec(u: u32) -> vec3f { let e = unpack2x16snorm(u); var v = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); if (v.z < 0.0) { let s = select(vec2f(-1), vec2f(1), v.xy >= vec2f(0)); v = vec3f((1.0 - abs(v.yx)) * s, v.z); } return normalize(v); }
fn duv(u: u32) -> vec2f { return unpack2x16unorm(u) * 3.0 - 1.0; }
struct Hit { t: f32, u: f32, v: f32, tri: u32, inst: u32 };
fn box(lo: vec3f, hi: vec3f, ro: vec3f, inv: vec3f, tm: f32) -> f32 { let a = (lo - ro) * inv; let b = (hi - ro) * inv; let mn = min(a, b); let mx = max(a, b); let t0 = max(max(mn.x, mn.y), max(mn.z, 0.0)); let t1 = min(min(mx.x, mx.y), min(mx.z, tm)); return select(1e30, t0, t0 <= t1); }
fn traverse(root: u32, ro: vec3f, rd: vec3f, inst: u32, hit: ptr<function, Hit>, anyHit: bool) -> bool {
  var st: array<u32, 44>; var sp = 0; var cur = root;
  let iv = 1.0 / select(rd, vec3f(1e-9), abs(rd) < vec3f(1e-9));
  loop {
    let n = nodes[cur];
    var dl = box(n.lmin, n.lmax, ro, iv, (*hit).t); var dr = box(n.rmin, n.rmax, ro, iv, (*hit).t);
    for (var k = 0; k < 2; k++) {
      let left = k == 0; let d = select(dr, dl, left); let cnt = select(n.rn, n.ln, left); let s = select(n.r, n.l, left);
      if (d < 1e29 && cnt > 0u) {
        for (var i = s; i < s + cnt; i++) {
          let T = tris[i]; if (anyHit && (T.fl & NOSHADOW) != 0u) { continue; }
          let p = cross(rd, T.e2); let det = dot(T.e1, p); if (abs(det) < 1e-14) { continue; }
          let id = 1.0 / det; let tv = ro - T.v0; let u = dot(tv, p) * id; if (u < 0.0 || u > 1.0) { continue; }
          let q = cross(tv, T.e1); let v = dot(rd, q) * id; if (v < 0.0 || u + v > 1.0) { continue; }
          let t = dot(T.e2, q) * id; if (t > 0.0 && t < (*hit).t) { (*hit) = Hit(t, u, v, i, inst); if (anyHit) { return true; } }
        }
        if (left) { dl = 1e30; } else { dr = 1e30; }
      }
    }
    let gl = dl < 1e29; let gr = dr < 1e29;
    if (gl && gr) { let near = dl <= dr; if (sp < 44) { st[sp] = select(n.l, n.r, near); sp++; } cur = select(n.r, n.l, near); }
    else if (gl) { cur = n.l; } else if (gr) { cur = n.r; }
    else { if (sp == 0) { break; } sp--; cur = st[sp]; }
  }
  return false;
}
fn scene(ro: vec3f, rd: vec3f, tm: f32, anyHit: bool) -> Hit {
  var h = Hit(tm, 0.0, 0.0, 0xffffffffu, 0xffffffffu);
  if (traverse(0u, ro, rd, 0xffffffffu, &h, anyHit)) { return h; }
  let iv = 1.0 / select(rd, vec3f(1e-9), abs(rd) < vec3f(1e-9)); let C = &cams[sub];
  if (box((*C).rmin.xyz, (*C).rmax.xyz, ro, iv, h.t) < 1e29) {
    for (var i = 0u; i < F.nInst; i++) {
      let I = insts[sub * F.nInst + i];
      let o = vec3f(dot(I.r0.xyz, ro) + I.r0.w, dot(I.r1.xyz, ro) + I.r1.w, dot(I.r2.xyz, ro) + I.r2.w); let d = vec3f(dot(I.r0.xyz, rd), dot(I.r1.xyz, rd), dot(I.r2.xyz, rd));
      let v = 1.0 / select(d, vec3f(1e-9), abs(d) < vec3f(1e-9));
      if (box(I.bmin, I.bmax, o, v, h.t) < 1e29) { if (traverse(I.root, o, d, i, &h, anyHit)) { return h; } }
    }
  }
  return h;
}
struct Surf { p: vec3f, ng: vec3f, n: vec3f, alb: vec3f, r: f32, f0: vec3f, m: f32, e: vec3f, ty: u32, fl: u32 };
fn grad2(p: vec2f, f: f32) -> vec2f { let e = 0.35; let a = vn(p * f); return vec2f(vn(p * f + vec2f(e, 0)) - a, vn(p * f + vec2f(0, e)) - a) / e; }
fn ripples(p: vec2f, t: f32) -> vec2f {
  var g = vec2f(0);
  for (var l = 0; l < 3; l++) {
    let s = 0.21 + 0.07 * f32(l); let q = p / s + f32(l) * 17.3; let c = floor(q); let h = h21(c + 3.1); let per = 0.75 + 0.5 * h; let ph = t / per + h * 9.0; let k = floor(ph); let a = ph - k;
    let o = vec2f(h21(c + k * 7.7 + 1.0), h21(c - k * 5.1 + 40.0)) * 0.4 + 0.3; let d = (fract(q) - o) * s; let r = length(d); let R = a * 0.15; let w = r - R; let env = exp(-w * w / 0.00005) * (1.0 - a) * (1.0 - a) * smoothstep(0.0, 0.08, a) * smoothstep(s * 0.3, s * 0.2, r);
    g += d / max(r, 1e-3) * env * sin(w * 420.0) * 0.30;
  }
  for (var i = 0; i < 6; i++) { let f = F.foot[i]; if (f.w <= 0.0) { continue; } let a = t - f.z; if (a < 0.0 || a > 2.2) { continue; }
    let d = p - f.xy; let r = length(d); let w = r - 0.10 - a * 0.62; let env = exp(-w * w / (0.004 + 0.012 * a)) * exp(-a * 1.9) * f.w * smoothstep(0.0, 0.05, a); g += d / max(r, 1e-3) * env * sin(w * 70.0) * 0.20; }
  return g;
}
fn puddle(p: vec2f) -> f32 {
  let b = (fbm(p * 0.62 + vec2f(3.7, 11.2)) - 0.5) + 0.22 * exp(-dot((p - vec2f(0.35, -2.9)) / vec2f(1.35, 1.6), (p - vec2f(0.35, -2.9)) / vec2f(1.35, 1.6))) + 0.2 * exp(-dot((p - vec2f(-0.4, 8.6)) / vec2f(1.3, 2.6), (p - vec2f(-0.4, 8.6)) / vec2f(1.3, 2.6)));
  return smoothstep(0.045, 0.095, b + 0.05 * (vn(p * 9.0) - 0.5));
}
fn surface(h: Hit, ro: vec3f, rd: vec3f) -> Surf {
  let T = tris[h.tri]; let A = atts[h.tri]; let M = mats[T.mat]; let w = 1.0 - h.u - h.v; var s: Surf;
  s.p = ro + rd * h.t; var ng = normalize(cross(T.e1, T.e2)); var n = normalize(dec(A.n0) * w + dec(A.n1) * h.u + dec(A.n2) * h.v); var lp = s.p;
  if (h.inst != 0xffffffffu) { let I = insts[sub * F.nInst + h.inst]; lp = vec3f(dot(I.r0.xyz, s.p) + I.r0.w, dot(I.r1.xyz, s.p) + I.r1.w, dot(I.r2.xyz, s.p) + I.r2.w) + f32(h.inst) * 0.37; ng = normalize(I.r0.xyz * ng.x + I.r1.xyz * ng.y + I.r2.xyz * ng.z); n = normalize(I.r0.xyz * n.x + I.r1.xyz * n.y + I.r2.xyz * n.z); }
  if (dot(ng, rd) > 0.0) { ng = -ng; } if (dot(n, ng) < 0.0) { n = -n; }
  let a0 = duv(A.t0); let a1 = duv(A.t1); let a2 = duv(A.t2); let uv = a0 * w + a1 * h.u + a2 * h.v;
  s.ng = ng; s.n = n; s.alb = M.c; s.r = M.r; s.m = M.m; s.e = M.e; s.ty = M.ty; s.fl = M.fl; var f0 = 0.04; let t = cams[sub].time;
  if ((M.fl & TEXA) != 0u) { s.alb = textureSampleLevel(atlas, samp, uv, 0.0).rgb * 0.8; }
  if ((M.fl & TEXE) != 0u) { s.e = M.e * textureSampleLevel(atlas, samp, uv, 0.0).rgb; if (M.ty == 10u) { s.e *= mix(0.45, 1.15, abs(dot(n, rd))); } }
  let wall = abs(n.y) < 0.5; let q = select(lp.xz, vec2f(select(lp.x, lp.z, abs(n.x) > abs(n.z)), lp.y), wall); let tu = select(vec3f(1, 0, 0), vec3f(0, 0, 1), abs(n.x) > abs(n.z)); let tv = select(vec3f(0, 0, 1), vec3f(0, 1, 0), wall);
  switch (M.ty) {
    case 1u: {
      let pd = puddle(q); let big = fbm(q * 0.9); let near = exp(-h.t * 0.05); let g = grad2(q, 85.0) * 0.16 * near + grad2(q, 23.0) * 0.05; let rp = ripples(q, t); let dm = q - vec2f(-0.95, 2.4); let mh = length(dm);
      s.alb = M.c * (0.55 + 0.9 * big) * (0.75 + 0.5 * vn(q * 120.0)); s.r = mix(0.24 + 0.16 * vn(q * 2.3), 0.025, pd);
      let ln = smoothstep(0.055, 0.05, abs(abs(q.x) - 2.08)) * smoothstep(0.36, 0.5, fbm(q * 5.0) + 0.1 * vn(q * 60.0)); s.alb = mix(s.alb, vec3f(0.42, 0.41, 0.38), ln * 0.8);
      var gg = g * (1.0 - pd) + rp * pd;
      if (mh < 0.36) { s.alb = vec3f(0.12, 0.115, 0.11); s.r = 0.3; let c = abs(fract(dm * 14.0) - 0.5); let b = smoothstep(0.30, 0.2, max(c.x, c.y)); let ring = smoothstep(0.33, 0.335, mh); gg = (fract(dm * 14.0) - 0.5) * 0.35 * (1.0 - ring) * step(0.2, max(c.x, c.y)); s.m = 0.5; s.alb *= 1.0 - 0.6 * smoothstep(0.012, 0.0, abs(mh - 0.335)); }
      s.n = normalize(n - vec3f(gg.x, 0, gg.y)); f0 = mix(0.035, 0.022, pd); s.alb *= mix(1.0, 0.55, pd); }
    case 2u: {
      if (!wall) { let c = q / 0.3; let r = floor(c.y); let cc = vec2f(c.x + 0.5 * (r - 2.0 * floor(r * 0.5)), c.y); let id = floor(cc); let f = fract(cc); let e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)); let k = h21(id); let j = smoothstep(0.012, 0.03, e); let wet = smoothstep(0.42, 0.62, fbm(q * 0.8 + 9.0));
        s.alb = M.c * (0.65 + 0.5 * k) * (0.6 + 0.7 * fbm(q * 3.0)) * mix(0.35, 1.0, j); s.r = mix(0.36 + 0.15 * k, 0.09, wet * 0.85); let g = grad2(q, 70.0) * 0.09 * (1.0 - wet) + (vec2f(h21(id + 5.0), h21(id + 9.0)) - 0.5) * 0.035 + ripples(q, t) * wet * 0.4; s.n = normalize(n - vec3f(g.x, 0, g.y)); } }
    case 4u, 7u: {
      let st = fbm(vec2f(q.x * 5.5, q.y * 0.35)); let b = fbm(q * 1.4); s.alb = M.c * (0.45 + 0.65 * b) * mix(0.45, 1.1, smoothstep(0.25, 0.6, st)); s.r = M.r - 0.25 * smoothstep(0.55, 0.3, st); let g = grad2(q, 55.0) * 0.10 + grad2(q, 9.0) * 0.04; s.n = normalize(n - tu * g.x - tv * g.y); }
    case 5u: {
      let sz = select(vec2f(0.108, 0.054), vec2f(0.1, 0.1), M.p > 0.5); let c = q / sz; let r = floor(c.y); let cc = vec2f(c.x + select(0.5 * (r - 2.0 * floor(r * 0.5)), 0.0, M.p > 0.5), c.y); let id = floor(cc); let f = fract(cc); let e = min(min(f.x, 1.0 - f.x) * sz.x, min(f.y, 1.0 - f.y) * sz.y); let j = smoothstep(0.0022, 0.005, e); let k = h21(id); let gr = fbm(vec2f(q.x * 4.0, q.y * 0.5));
      s.alb = M.c * (0.6 + 0.7 * k) * mix(0.3, 1.0, j) * (0.5 + 0.8 * gr); s.r = mix(0.75, M.r * (0.6 + 0.6 * k), j); let g = (vec2f(h21(id + 3.0), h21(id + 8.0)) - 0.5) * 0.05; s.n = normalize(n - tu * g.x - tv * g.y); }
    case 6u: {
      if (wall) { let sz = select(vec2f(1.25, 1.75), vec2f(0.95, 2.1), M.p > 0.5); let c = q / sz; let id = floor(c); let f = fract(c); let k = h21(id + floor(lp.x * 0.05) * 13.0); let on = step(k, 0.24) * step(0.18, f.x) * step(f.x, 0.85) * step(0.3, f.y) * step(f.y, 0.8); s.e = mix(vec3f(1.0, 0.62, 0.30), vec3f(0.45, 0.75, 1.0), step(0.6, h21(id + 77.0))) * on * (0.12 + 0.9 * h21(id + 31.0) * h21(id + 57.0)); } }
    case 8u: {
      let c = smoothstep(0.60, 0.68, fbm(q * 7.0) + 0.12 * vn(q * 60.0)); s.alb = mix(M.c * (0.65 + 0.5 * fbm(q * 2.0)), vec3f(0.10, 0.045, 0.022), c); s.r = mix(M.r, 0.8, c); }
    case 9u: { let g = cos(q.y * 6.2832 / 0.075); s.n = normalize(n + tv * g * 0.55); let c = fbm(vec2f(q.x * 3.0, q.y * 0.6)); s.alb = M.c * (0.35 + 0.8 * c); s.r = 0.32 + 0.25 * c; }
    case 11u: {
      let cv = dot(vec3f(unpack4x8unorm(A.cav).xyz), vec3f(w, h.u, h.v)); let we = dot(vec3f(unpack4x8unorm(A.wear).xyz), vec3f(w, h.u, h.v)); let q3 = vec2f(lp.x + lp.z * 0.7, lp.y + lp.z * 0.45);
      let no = fbm(q3 * 26.0); let dirt = smoothstep(0.35, 0.85, fbm(q3 * 7.0 + 4.0)) * 0.22;
      if ((M.fl & DECAL) != 0u && min(min(min(a0.x, a0.y), min(a1.x, a1.y)), min(a2.x, a2.y)) > -0.5) { let ink = textureSampleLevel(atlas, samp, uv, 0.0).rgb / vec3f(0.807, 0.761, 0.658); s.alb *= mix(vec3f(1), min(ink, vec3f(1)), smoothstep(0.78, 0.66, fbm(q3 * 40.0 + 2.0))); }
      s.alb *= (1.0 - 0.72 * smoothstep(0.05, 0.6, cv)) * (1.0 - dirt); let ch = smoothstep(0.80, 0.9, we * 0.62 + no * 0.62); s.alb = mix(s.alb, vec3f(0.16, 0.15, 0.145), ch); s.m = max(M.m, ch * 0.8); s.r = mix(M.r + 0.18 * (fbm(q3 * 11.0) - 0.5) + dirt * 0.6, 0.36, ch);
      let dq = q3 * 95.0; let di = floor(dq); let dc = fract(dq) - 0.5 - (vec2f(h21(di + 2.0), h21(di + 6.0)) - 0.5) * 0.4; let dr = 0.10 + 0.22 * h21(di + 11.0); let dl = length(dc); let bead = step(0.62, h21(di + 21.0)) * smoothstep(dr, dr * 0.8, dl); if (bead > 0.0) { let up = select(vec3f(0, 1, 0), vec3f(0, 0, 1), abs(n.y) > 0.8); let tx = normalize(cross(up, n)); let ty = cross(n, tx); s.n = normalize(n + (tx * dc.x + ty * dc.y) * 1.3 * bead / dr * 0.6); s.r = mix(s.r, 0.05, bead); } }
    default: {}
  }
  if (dot(s.n, rd) > -0.02) { s.n = normalize(s.n - rd * (dot(s.n, rd) + 0.03)); }
  s.r = clamp(s.r, 0.02, 1.0); s.f0 = mix(vec3f(f0), s.alb, s.m); s.alb *= 1.0 - s.m; return s;
}
fn basis(n: vec3f) -> mat3x3f { let s = select(-1.0, 1.0, n.z >= 0.0); let a = -1.0 / (s + n.z); let b = n.x * n.y * a; return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n); }
fn fres(f0: vec3f, c: f32) -> vec3f { let x = clamp(1.0 - c, 0.0, 1.0); let x2 = x * x; return f0 + (1.0 - f0) * x2 * x2 * x; }
fn specF(s: Surf, v: vec3f, l: vec3f) -> vec3f { let h = normalize(v + l); let nv = max(dot(s.n, v), 1e-3); let nl = max(dot(s.n, l), 0.0); let nh = max(dot(s.n, h), 0.0); let a = s.r * s.r; let a2 = a * a; let d = nh * nh * (a2 - 1.0) + 1.0; let D = a2 / (PI * d * d); let G = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2) + 1e-6); return fres(s.f0, max(dot(v, h), 0.0)) * D * G; }
fn neeW(r: f32) -> f32 { return smoothstep(0.11, 0.30, r); }
fn pickLight(z: f32, x: f32) -> vec2f {
  let cell = u32(clamp((z - F.cellZ0) / F.cellDz, 0.0, f32(F.nCells - 1u))); let c = cell * F.nLights; let g = F.nCells * F.nLights + cell * 257u + u32(x * 256.0); var lo = u32(cdf[g]); var hi = u32(cdf[g + 1u]);
  while (lo < hi) { let m = (lo + hi) / 2u; if (cdf[c + m] < x) { lo = m + 1u; } else { hi = m; } }
  return vec2f(f32(lo), cdf[c + lo] - select(0.0, cdf[c + lo - 1u], lo > 0u));
}
struct LS { l: vec3f, d: f32, e: vec3f };
fn lightAt(i: u32, p: vec3f, dmin: f32, ab: vec2f) -> LS {
  let L = lights[i]; let a = ab.x * 2.0 - 1.0; let b = ab.y * 2.0 - 1.0; var o: LS; let q = select(L.c + L.u * a, L.c + L.u * a + L.v * b, L.ty == 0u); let d = q - p; let r2 = dot(d, d); let r = sqrt(r2); o.l = d / r; let g = 1.0 / max(r2, dmin);
  if (L.ty == 0u) { o.d = r - 0.004; o.e = L.e * L.area * max(-dot(o.l, L.n), 0.0) * g; } else { let ax = normalize(L.u); let c = dot(ax, o.l); o.d = r - L.v.x; o.e = L.e * L.area * 2.0 * L.v.x * sqrt(max(1.0 - c * c, 0.0)) * g; }
  return o;
}
fn keep(u: ptr<function, f32>, k: f32, ws: f32) -> bool { let p = k / ws; if (*u < p) { *u = *u / p; return true; } *u = min((*u - p) / (1.0 - p), 0.9999999); return false; }
struct Pair { d: vec3f, s: vec3f };
fn direct(s: Surf, v: vec3f, cnt: i32, r: vec4f) -> Pair {
  let w = neeW(s.r); var ws = 0.0; var ph = 0.0; var u = r.y; var pick: LS; var fd = vec3f(0); var fs = vec3f(0);
  for (var i = 0; i < cnt; i++) {
    let c = pickLight(s.p.z, min((f32(i) + r.x) / f32(cnt), 0.9999999)); if (c.y <= 0.0) { continue; } var l = lightAt(u32(c.x), s.p, 0.01, r.zw); if (s.ty != 11u && u32(c.x) + 3u >= F.nLights) { l.e *= 0.14; } let nl = dot(s.n, l.l); if (nl <= 0.0 || dot(s.ng, l.l) <= 0.0) { continue; }
    let d = (l.e * nl / PI) * (1.0 - fres(s.f0, nl)); var q = vec3f(0); if (w > 0.0) { q = l.e * nl * specF(s, v, l.l) * w; } let t = lum(d * s.alb + q); let k = t / c.y; ws += k; if (t > 0.0 && keep(&u, k, ws)) { pick = l; ph = t; fd = d; fs = q; }
  }
  if (ph <= 0.0) { return Pair(vec3f(0), vec3f(0)); }
  let h = scene(s.p + s.ng * 6e-4, pick.l, pick.d - 1e-3, true); if (h.tri != 0xffffffffu) { return Pair(vec3f(0), vec3f(0)); }
  let W = ws / (f32(cnt) * ph); return Pair(fd * W, cl(fs * W, 8.0));
}
fn sky(d: vec3f) -> vec3f { let y = max(d.y, 0.0); return mix(vec3f(0.060, 0.022, 0.075), vec3f(0.006, 0.008, 0.022), pow(y, 0.45)) * (0.8 + 0.5 * vn(d.xz / (y + 0.25) * 1.7)); }
const FOGAMB = vec3f(0.030, 0.014, 0.046);
fn cl(c: vec3f, m: f32) -> vec3f { let l = max(c.x, max(c.y, c.z)); return select(c, c * (m / l), l > m); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let px = vec2u(g.x, g.y + F.row0); if (px.x >= F.w || px.y >= min(F.h, F.row1)) { return; }
  let idx = px.y * F.w + px.x; let np = F.w * F.h; sub = F.sample % F.nSub; let hp = pcg(px.x + pcg(px.y + pcg(F.seed))); rs = pcg(hp + F.sample * 7919u); let C = cams[sub]; let si = f32(F.sample);
  let j = fract(vec2f(f32(hp & 0xffffu), f32(hp >> 16u)) / 65536.0 + si * vec2f(0.7548776662, 0.5698402910));
  let tent = vec2f(select(1.0 - sqrt(2.0 - 2.0 * j.x), sqrt(2.0 * j.x) - 1.0, j.x < 0.5), select(1.0 - sqrt(2.0 - 2.0 * j.y), sqrt(2.0 * j.y) - 1.0, j.y < 0.5)) * 0.8;
  let nd = (vec2f(px) + 0.5 + tent) / vec2f(f32(F.w), f32(F.h)) * 2.0 - 1.0; let dir = C.fwd + C.right * nd.x * C.tanY * f32(F.w) / f32(F.h) - C.up * nd.y * C.tanY;
  let h2 = pcg(hp + 99u); let lj = fract(vec2f(f32(h2 & 0xffffu), f32(h2 >> 16u)) / 65536.0 + si * vec2f(0.8191725134, 0.6710436067)); let la = lj.x * 2.0 * PI; let lr = sqrt(lj.y) * C.aperture; let lo = (C.right * cos(la) + C.up * sin(la)) * lr;
  var ro = C.pos + lo; var rd = normalize(dir * C.focus - lo);
  var thr = vec3f(1); var D = vec3f(0); var S = vec3f(0); var V = vec3f(0); var gn = vec3f(0); var gz = 200.0; var ga = vec3f(1); var inD = false; var first = true; var ew = 1.0; var depth0 = 0.0; var glassN = 0; var gi = 0.0;
  for (var b = 0u; b <= F.bounces; b++) {
    let h = scene(ro, rd, 400.0, false); let miss = h.tri == 0xffffffffu;
    if (b == 0u && F.sample % 4u == 0u) {
      let tm = min(h.t, 48.0); let h3 = pcg(hp + 777u); let u = fract(f32(h3 >> 8u) / 16777216.0 + si * 0.61803398875); let t = u * u * tm; let jac = 2.0 * u * tm; let p = ro + rd * t; var ws = 0.0; var ph = 0.0; var pk: LS; let r = vec4f(even(F.sample, hp + 11u), even(F.sample, hp + 21u)); var q = r.y;
      for (var i = 0; i < 5; i++) { let c = pickLight(p.z, min((f32(i) + r.x) / 5.0, 0.9999999)); if (c.y <= 0.0 || u32(c.x) + 3u >= F.nLights) { continue; } let l = lightAt(u32(c.x), p, 0.12, r.zw); let k = lum(l.e) / c.y; ws += k; if (k > 0.0 && keep(&q, k, ws)) { pk = l; ph = lum(l.e); } }
      if (ph > 0.0) { let o = scene(p, pk.l, pk.d - 2e-3, true); if (o.tri == 0xffffffffu) { let mu = dot(rd, pk.l); let gg = 0.45; let hg = (1.0 - gg * gg) / (4.0 * PI * pow(1.0 + gg * gg - 2.0 * gg * mu, 1.5)); V = cl(pk.e * ws / (5.0 * ph) * hg * F.sigma * exp(-F.sigma * t) * jac, 6.0) * 4.0; } }
    }
    let T = exp(-F.sigma * h.t); let amb = FOGAMB * (1.0 - T); var add = thr * amb; thr *= T;
    if (miss) { add += thr * sky(rd); if (inD) { D += add; } else { S += add; } if (first) { gn = -rd; } break; }
    let s = surface(h, ro, rd); depth0 += h.t;
    var e = s.e; if ((s.fl & INLIGHT) != 0u) { e *= ew; } add += thr * e; let lim = select(6.0, 60.0, first); if (inD) { D += cl(add, lim); } else { S += cl(add, lim); }
    let v = -rd;
    if (s.ty == 3u) {
      let f = 0.04 + 0.96 * pow(1.0 - abs(dot(s.n, v)), 5.0); let R = 2.0 * f / (1.0 + f); let pr = clamp(R, select(0.15, 0.4, first), 0.85); if (rnd() < pr) { thr *= R / pr; rd = reflect(rd, s.ng); ro = s.p + s.ng * 6e-4; ew = 1.0; if (first) { first = false; gn = s.n; gz = depth0; gi = f32(h.inst + 1u); } } else { thr *= (1.0 - R) / (1.0 - pr) * mats[tris[h.tri].mat].c; ro = s.p - s.ng * 6e-4; } glassN++; if (glassN > 4) { break; } continue; }
    var rl: vec4f; if (b < 2u) { rl = vec4f(even(F.sample, hp + 31u + b * 100u), even(F.sample, hp + 41u + b * 100u)); } else { rl = vec4f(rnd(), rnd(), rnd(), rnd()); } let di = direct(s, v, select(4, 8, first), rl);
    if (first) { gn = s.n; gz = depth0; gi = f32(h.inst + 1u); ga = max(s.alb, vec3f(0.004)); D += thr * di.d; S += thr * di.s; }
    else { let c = cl(thr * (di.d * s.alb + di.s), 7.0); if (inD) { D += c; } else { S += c; } }
    if (b == F.bounces) { break; }
    let Fv = fres(s.f0, max(dot(s.n, v), 0.0)); let ps = clamp(lum(Fv) / (lum(Fv) + lum(s.alb) * (1.0 - lum(Fv)) + 1e-5), 0.12, 0.92);
    let B = basis(s.n); var r3: vec3f; if (b < 2u) { r3 = vec3f(even(F.sample, hp + 51u + b * 100u), even(F.sample, hp + 61u + b * 100u).x); } else { r3 = vec3f(rnd(), rnd(), rnd()); } let r1 = r3.x; let r2 = r3.y;
    if (r3.z < ps) {
      let a = s.r * s.r; let ve = v * B; let vh = normalize(vec3f(a * ve.xy, max(ve.z, 1e-3))); let l2 = dot(vh.xy, vh.xy); let t1 = select(vec3f(1, 0, 0), vec3f(-vh.y, vh.x, 0) / sqrt(l2), l2 > 1e-9); let t2 = cross(vh, t1); let r = sqrt(r1); let ph = 2.0 * PI * r2; let x = r * cos(ph); let sS = 0.5 * (1.0 + vh.z); let y = mix(sqrt(max(1.0 - x * x, 0.0)), r * sin(ph), sS);
      let nh = t1 * x + t2 * y + vh * sqrt(max(1.0 - x * x - y * y, 0.0)); let hl = B * normalize(vec3f(a * nh.xy, max(nh.z, 1e-5))); let l = reflect(rd, hl); let nl = dot(s.n, l); if (nl <= 0.0 || dot(s.ng, l) <= 0.0) { break; }
      let a2 = a * a; let G1 = 2.0 * nl / (nl + sqrt(a2 + (1.0 - a2) * nl * nl)); thr *= fres(s.f0, max(dot(v, hl), 0.0)) * G1 / ps; ew = 1.0 - neeW(s.r); rd = l;
    } else { let r = sqrt(r1); let ph = 2.0 * PI * r2; let l = B * vec3f(r * cos(ph), r * sin(ph), sqrt(max(1.0 - r1, 0.0))); if (dot(s.ng, l) <= 0.0) { break; } let k = (1.0 - fres(s.f0, max(dot(s.n, l), 0.0))) / (1.0 - ps); if (first) { inD = true; thr *= k; } else { thr *= k * s.alb; } ew = 0.0; rd = l; }
    first = false; ro = s.p + s.ng * 6e-4;
    if (b > 0u) {
      let im = thr * select(vec3f(1), ga, inD); let q = clamp(max(im.x, max(im.y, im.z)) * 2.0, 0.05, 1.0); if (rnd() > q) { break; } thr /= q; }
  }
  if (any(D != D)) { D = vec3f(0); } if (any(S != S)) { S = vec3f(0); } if (any(V != V)) { V = vec3f(0); }
  if (F.sample == 0u) { for (var k = 0u; k < 5u; k++) { acc[idx + np * k] = vec4f(0); } }
  let ld = lum(D); let ls = lum(S); acc[idx] += vec4f(D * ga, ld * ld); acc[idx + np] += vec4f(S, ls * ls); acc[idx + np * 2u] += vec4f(V, 1.0); acc[idx + np * 3u] += vec4f(gn, min(gz, 200.0)); acc[idx + np * 4u] += vec4f(ga, select(0.0, gi, F.sample == 0u));
}
