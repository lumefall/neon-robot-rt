struct P { w: u32, h: u32, n: f32, step: i32, seed: u32, exposure: f32, denoise: f32, fade: f32, flags: u32, a: f32, b: f32, c: f32 };
@group(0) @binding(0) var<uniform> U: P;
@group(0) @binding(1) var<storage, read> acc: array<vec4f>;
@group(0) @binding(2) var<storage, read> A: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> B: array<vec4f>;
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
@compute @workgroup_size(8, 8) fn resolve(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let i = g.y * U.w + g.x; let np = U.w * U.h; let k = 1.0 / U.n;
  let ga = acc[i + np * 4u].rgb * k; let d = acc[i] * k; let D = d.rgb / max(ga, vec3f(0.002)); var s = acc[i + np] * k; var mx = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let q = vec2i(g.xy) + vec2i(x, y); if ((x == 0 && y == 0) || q.x < 0 || q.y < 0 || q.x >= i32(U.w) || q.y >= i32(U.h)) { continue; } mx = max(mx, lum(acc[u32(q.y) * U.w + u32(q.x) + np].rgb) * k); } }
  let l0 = lum(s.rgb); if (l0 > mx) { let f = mx / l0; s = vec4f(s.rgb * f, s.w * f * f); } let ls = lum(s.rgb); let ld = lum(D);
  B[i] = vec4f(D, max(d.w - ld * ld, 0.0) * k + 1e-7); B[i + np] = vec4f(s.rgb, max(s.w - ls * ls, 0.0) * k + 1e-7); B[i + np * 2u] = vec4f(acc[i + np * 2u].rgb * k, 1.0);
}
const K = array<f32, 3>(0.375, 0.25, 0.0625);
@compute @workgroup_size(8, 8) fn atrous(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let i = g.y * U.w + g.x; let np = U.w * U.h; let gd = acc[i + np * 3u] / U.n; let n0 = normalize(gd.xyz + 1e-6); let z0 = gd.w;
  let c0 = A[i]; let c1 = A[i + np]; var vd = 0.0; var vs = 0.0; var vw = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let q = vec2i(g.xy) + vec2i(x, y); if (q.x < 0 || q.y < 0 || q.x >= i32(U.w) || q.y >= i32(U.h)) { continue; } let j = u32(q.y) * U.w + u32(q.x); let w = exp2(-f32(abs(x) + abs(y))); vd += A[j].w * w; vs += A[j + np].w * w; vw += w; } }
  let l0 = lum(c0.rgb); let l1 = lum(c1.rgb); let sd = U.denoise * 3.0 * sqrt(vd / vw) + 1e-4; let ss = U.denoise * 2.0 * sqrt(vs / vw) + 1e-4;
  var sD = vec4f(0); var sS = vec4f(0); var sV = vec3f(0); var wD = 0.0; var wS = 0.0; var wV = 0.0;
  for (var y = -2; y <= 2; y++) { for (var x = -2; x <= 2; x++) {
    let q = vec2i(g.xy) + vec2i(x, y) * U.step; if (q.x < 0 || q.y < 0 || q.x >= i32(U.w) || q.y >= i32(U.h)) { continue; } let j = u32(q.y) * U.w + u32(q.x); var kk = K; let k = kk[abs(x)] * kk[abs(y)];
    let gq = acc[j + np * 3u] / U.n; let wn = pow(max(dot(n0, normalize(gq.xyz + 1e-6)), 0.0), 48.0); let dz = abs(gq.w - z0) / (0.02 * z0 * f32(U.step) * 0.35 + 0.01); let wz = exp(-dz * 0.7);
    let a = A[j]; let w0 = k * wn * wz * exp(-abs(lum(a.rgb) - l0) / sd); sD += vec4f(a.rgb * w0, a.w * w0 * w0); wD += w0;
    let b = A[j + np]; let w1 = k * wn * wz * exp(-abs(lum(b.rgb) - l1) / ss); sS += vec4f(b.rgb * w1, b.w * w1 * w1); wS += w1;
    let w2 = k * exp(-abs(gq.w - z0) / (0.35 * z0 + 0.3)); sV += A[j + np * 2u].rgb * w2; wV += w2;
  } }
  B[i] = select(c0, vec4f(sD.rgb / wD, sD.w / (wD * wD)), wD > 1e-6); if (U.step <= 4) { B[i + np] = select(c1, vec4f(sS.rgb / wS, sS.w / (wS * wS)), wS > 1e-6); } else { B[i + np] = c1; } B[i + np * 2u] = vec4f(sV / wV, 1.0);
}
@group(1) @binding(0) var outT: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn compose(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let i = g.y * U.w + g.x; let np = U.w * U.h; let ga = acc[i + np * 4u].rgb / U.n; let c = A[i].rgb * max(ga, vec3f(0.002)) + A[i + np].rgb + A[i + np * 2u].rgb; textureStore(outT, g.xy, vec4f(max(c, vec3f(0)), 1.0));
}
@group(2) @binding(0) var src: texture_2d<f32>;
@group(2) @binding(1) var ls: sampler;
@group(2) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@group(2) @binding(3) var fine: texture_2d<f32>;
fn tx(uv: vec2f) -> vec3f { return textureSampleLevel(src, ls, uv, 0.0).rgb; }
@compute @workgroup_size(8, 8) fn down(@builtin(global_invocation_id) g: vec3u) {
  let ds = vec2f(textureDimensions(dst)); let uv = (vec2f(g.xy) + 0.5) / ds; let e = 1.0 / vec2f(textureDimensions(src));
  var c = tx(uv) * 0.125; for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { if (x == 0 && y == 0) { continue; } let w = select(0.03125, 0.0625, x == 0 || y == 0); c += tx(uv + vec2f(f32(x), f32(y)) * 2.0 * e) * w; } }
  c += (tx(uv + e * vec2f(1, 1)) + tx(uv + e * vec2f(-1, 1)) + tx(uv + e * vec2f(1, -1)) + tx(uv + e * vec2f(-1, -1))) * 0.125; textureStore(dst, g.xy, vec4f(min(c, vec3f(60.0)), 1.0));
}
@compute @workgroup_size(8, 8) fn up(@builtin(global_invocation_id) g: vec3u) {
  let uv = (vec2f(g.xy) + 0.5) / vec2f(textureDimensions(dst)); let e = 1.0 / vec2f(textureDimensions(src)); var c = vec3f(0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { c += tx(uv + vec2f(f32(x), f32(y)) * e) * (f32(2 - abs(x)) * f32(2 - abs(y)) / 16.0); } }
  textureStore(dst, g.xy, vec4f(mix(textureLoad(fine, g.xy, 0).rgb, c, U.a), 1.0));
}
@group(3) @binding(0) var hdr: texture_2d<f32>;
@group(3) @binding(1) var bloom: texture_2d<f32>;
@group(3) @binding(2) var fs: sampler;
@group(3) @binding(3) var<storage, read_write> outB: array<u32>;
// 行列と多項式は Benjamin Wrensch の Minimal AgX Implementation（MIT License）による。THIRD_PARTY.md を参照
fn agx(c0: vec3f) -> vec3f {
  let m = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  let mi = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  var v = clamp((log2(max(m * c0, vec3f(1e-10))) + 12.47393) / 16.5, vec3f(0), vec3f(1)); let x2 = v * v; let x4 = x2 * x2; v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
  v = pow(max(v, vec3f(0)), vec3f(1.32)); let l = lum(v); v = l + (v - l) * 1.42; return max(mi * v, vec3f(0));
}
fn pcg(v: u32) -> u32 { let s = v * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
fn hd(uv: vec2f) -> vec3f { return textureSampleLevel(hdr, fs, uv, 0.0).rgb; }
@compute @workgroup_size(8, 8) fn finish(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let r = vec2f(f32(U.w), f32(U.h)); let uv = (vec2f(g.xy) + 0.5) / r; let q = uv - 0.5; let ca = q * dot(q, q) * 0.0045;
  var c = vec3f(hd(uv + ca).r, hd(uv).g, hd(uv - ca).b); let b = textureSampleLevel(bloom, fs, uv, 0.0).rgb; c = mix(c, b, U.b) * U.exposure;
  c *= 1.0 - 0.42 * smoothstep(0.25, 1.0, dot(q * vec2f(1.15, 1.0), q * vec2f(1.15, 1.0)) * 2.4);
  var o = agx(c); o = mix(o, o * vec3f(0.97, 0.99, 1.05), 0.6);
  let s = pcg(g.x + pcg(g.y + pcg(U.seed))); let gn = (f32(s & 0xffffu) + f32(s >> 16u)) / 65535.0 - 1.0; let l = lum(o); o += gn * (0.007 + 0.011 * sqrt(max(l, 0.0)) * (1.0 - l)) * U.c; o *= U.fade;
  outB[g.y * U.w + g.x] = pack4x8unorm(vec4f(clamp(o, vec3f(0), vec3f(1)), 1.0));
}
