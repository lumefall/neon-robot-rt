struct T { w: u32, h: u32, n: f32, pad: u32, c: array<vec4f, 4>, m: array<vec4f, 4>, mot: array<vec4f, 192> };
@group(0) @binding(0) var<storage, read> U: T;
@group(0) @binding(1) var<storage, read> cur: array<vec4f>;
@group(0) @binding(2) var<storage, read> nb: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> sum: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> aux: array<vec4f>;
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
struct R { d: vec4f, s: vec4f };
fn raw(d0: vec4f, s0: vec4f, ga: vec3f) -> R {
  let k = 1.0 / U.n; let D = d0.rgb * k / max(ga * k, vec3f(0.002)); let S = s0.rgb * k; let ld = lum(D); let ls = lum(S);
  return R(vec4f(D, max(d0.w * k - ld * ld, 0.0) * k + 1e-7), vec4f(S, max(s0.w * k - ls * ls, 0.0) * k + 1e-7));
}
fn rc(i: u32) -> R { let np = U.w * U.h; return raw(cur[i], cur[i + np], cur[i + np * 4u].rgb); }
fn rn(i: u32) -> R { let np = U.w * U.h; return raw(nb[i], nb[i + np], nb[i + np * 4u].rgb); }
fn at(p: vec2i) -> u32 { let q = clamp(p, vec2i(0), vec2i(i32(U.w), i32(U.h)) - 1); return u32(q.y) * U.w + u32(q.x); }
@compute @workgroup_size(8, 8) fn init(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let np = U.w * U.h; let i = g.y * U.w + g.x; let r = rc(i);
  sum[i] = vec4f(r.d.rgb, 1.0); sum[i + np] = vec4f(r.s.rgb, 1.0); sum[i + np * 2u] = vec4f(cur[i + np * 2u].rgb / U.n, 1.0); aux[i] = vec4f(r.d.w, r.s.w, 0.0, 0.0);
}
struct Place { q: vec2f, z: f32, part: u32, ok: bool };
fn place(p: vec2i) -> Place {
  let np = U.w * U.h; let i = at(p); let res = vec2f(f32(U.w), f32(U.h)); let asp = res.x / res.y; let part = u32(cur[i + np * 4u].w + 0.5); let none = Place(vec2f(0), 0.0, part, false);
  let nd = (vec2f(p) + 0.5) / res * 2.0 - 1.0; let dir = normalize(U.c[3].xyz + U.c[1].xyz * nd.x * U.c[0].w * asp - U.c[2].xyz * nd.y * U.c[0].w);
  let X = vec4f(U.c[0].xyz + dir * cur[i + np * 3u].w / U.n, 1.0); let M = part * 3u; let v = vec3f(dot(U.mot[M], X), dot(U.mot[M + 1u], X), dot(U.mot[M + 2u], X)) - U.m[0].xyz;
  let f = dot(v, U.m[3].xyz); if (f < 0.05) { return none; }
  let q = (vec2f(dot(v, U.m[1].xyz) / (f * U.m[0].w * asp), -dot(v, U.m[2].xyz) / (f * U.m[0].w)) * 0.5 + 0.5) * res - 0.5; if (any(q < vec2f(0)) || any(q > res - 1.0)) { return none; }
  return Place(q, length(v), part, true);
}
fn hue(a: vec3f, b: vec3f, va: f32) -> f32 { let g = max(a, b) / max(max(lum(a), lum(b)), 1e-6); let q = (a - b) * (a - b) / (va * max(g * g, vec3f(0.15))); return max(q.x, max(q.y, q.z)); }
struct Match { w: vec2f, geo: f32, d: vec4f, s: vec4f, v: vec3f, noise: vec2f, shift: vec2f };
fn compare(p: vec2i, t: Place) -> Match {
  var o: Match; let np = U.w * U.h; let i = at(p); let gc = cur[i + np * 3u] / U.n; let z = gc.w; let nc = normalize(gc.xyz + 1e-6);
  var gr = 0.0; for (var k = 0; k < 4; k++) { let e = array<vec2i, 4>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1))[k]; gr = max(gr, abs(cur[at(p + e) + np * 3u].w / U.n - z)); }
  let tol = 0.008 * t.z + min(gr * 1.5, 0.08 * t.z); let b = vec2i(floor(t.q)); let fr = t.q - floor(t.q); let bw = array<f32, 4>((1.0 - fr.x) * (1.0 - fr.y), fr.x * (1.0 - fr.y), (1.0 - fr.x) * fr.y, fr.x * fr.y);
  var L: array<vec4f, 16>; var CD: array<vec3f, 16>; var CS: array<vec3f, 16>;
  for (var y = 0; y < 4; y++) { for (var x = 0; x < 4; x++) {
    let j = at(b + vec2i(x - 1, y - 1)); let r = rn(j); L[y * 4 + x] = vec4f(lum(r.d.rgb), r.d.w, lum(r.s.rgb), r.s.w); CD[y * 4 + x] = r.d.rgb; CS[y * 4 + x] = r.s.rgb;
    if ((x == 1 || x == 2) && (y == 1 || y == 2)) {
      let gq = nb[j + np * 3u] / U.n; let w = bw[(y - 1) * 2 + x - 1];
      if (abs(gq.w - t.z) < tol && dot(nc, normalize(gq.xyz + 1e-6)) > 0.85) { o.geo += w; o.d += vec4f(r.d.rgb * w, r.d.w * w * w); o.s += vec4f(r.s.rgb * w, r.s.w * w * w); o.v += nb[j + np * 2u].rgb / U.n * w; } }
  } }
  if (o.geo < 0.05) { o.geo = 0.0; return o; }
  let g = 1.0 / o.geo; o.d *= vec4f(g, g, g, g * g); o.s *= vec4f(g, g, g, g * g); o.v *= g;
  var aD = vec3f(0); var bD = vec3f(0); var aS = vec3f(0); var bS = vec3f(0);
  var e2 = vec2f(0); var va = vec2f(0);
  for (var y = 0; y < 3; y++) { for (var x = 0; x < 3; x++) {
    let r = rc(at(p + vec2i(x - 1, y - 1))); var m = vec4f(0); var s2 = vec4f(0); for (var k = 0; k < 4; k++) { let a = L[(y + k / 2) * 4 + x + k % 2]; m += a * bw[k]; s2 += a * bw[k] * bw[k]; bD += CD[(y + k / 2) * 4 + x + k % 2] * bw[k]; bS += CS[(y + k / 2) * 4 + x + k % 2] * bw[k]; }
    aD += r.d.rgb; aS += r.s.rgb;
    let l = vec2f(lum(r.d.rgb), lum(r.s.rgb)); let df = l - m.xz; let fl = vec2f(0.002) + 0.01 * l; e2 += df * df; va += vec2f(r.d.w, r.s.w) + s2.yw + fl * fl;
  } }
  o.noise = e2 / va; o.shift = vec2f(hue(aD, bD, va.x), hue(aS, bS, va.y)); o.w = (1.0 - smoothstep(vec2f(1.3), vec2f(3.0), o.noise)) * (1.0 - smoothstep(vec2f(3.0), vec2f(8.0), o.shift)); return o;
}
@compute @workgroup_size(8, 8) fn gather(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let np = U.w * U.h; let i = g.y * U.w + g.x; let t = place(vec2i(g.xy)); if (!t.ok) { return; } let m = compare(vec2i(g.xy), t); if (m.geo <= 0.0) { return; }
  sum[i] += vec4f(m.d.rgb, 1.0) * m.w.x; sum[i + np] += vec4f(m.s.rgb, 1.0) * m.w.y; sum[i + np * 2u] += vec4f(m.v, 1.0); aux[i] += vec4f(m.d.w * m.w.x * m.w.x, m.s.w * m.w.y * m.w.y, 0.0, 0.0);
}
@compute @workgroup_size(8, 8) fn probe(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let np = U.w * U.h; let i = g.y * U.w + g.x; let t = place(vec2i(g.xy)); var m: Match; if (t.ok) { m = compare(vec2i(g.xy), t); }
  let c = rc(i); let gn = nb[at(vec2i(round(t.q))) + np * 3u] / U.n; aux[i] = vec4f(t.q - vec2f(g.xy), select(-1.0, gn.w / t.z - 1.0, t.ok), f32(t.part) + select(1000.0, 0.0, t.ok)); aux[i + np] = vec4f(m.w, m.geo, lum(c.d.rgb) - lum(m.d.rgb)); aux[i + np * 2u] = vec4f(m.noise, lum(c.s.rgb) - lum(m.s.rgb), cur[i + np * 3u].w / U.n);
}
@compute @workgroup_size(8, 8) fn settle(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let np = U.w * U.h; let i = g.y * U.w + g.x; let D = sum[i]; let S0 = sum[i + np]; let V = sum[i + np * 2u]; let va = aux[i].xy / vec2f(D.w * D.w, S0.w * S0.w);
  var S = S0.rgb / S0.w; var mx = 0.0; for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let q = vec2i(g.xy) + vec2i(x, y); if ((x == 0 && y == 0) || q.x < 0 || q.y < 0 || q.x >= i32(U.w) || q.y >= i32(U.h)) { continue; } let t = sum[at(q) + np]; mx = max(mx, lum(t.rgb) / t.w); } }
  let l = lum(S); let f = select(1.0, mx / max(l, 1e-9), l > mx);
  aux[i] = vec4f(D.rgb / D.w, va.x + 1e-7); aux[i + np] = vec4f(S * f, va.y * f * f + 1e-7); aux[i + np * 2u] = vec4f(V.rgb / V.w, 1.0);
}
