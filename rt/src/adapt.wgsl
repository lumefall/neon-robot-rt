struct P { w: u32, h: u32, n0: f32, n: f32, gain: f32, dark: f32, most: f32, pad: f32 };
@group(0) @binding(0) var<uniform> U: P;
@group(0) @binding(1) var<storage, read_write> acc: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> need: array<u32>;
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
var<workgroup> total: array<f32, 64>;
@compute @workgroup_size(8, 8) fn plan(@builtin(global_invocation_id) g: vec3u, @builtin(workgroup_id) t: vec3u, @builtin(local_invocation_index) l: u32) {
  var e = 0.0;
  if (g.x < U.w && g.y < U.h) {
    let np = U.w * U.h; let i = g.y * U.w + g.x; let k = 1.0 / U.n0; let ga = max(acc[i + np * 4u].rgb * k, vec3f(0.002)); let d = acc[i] * k; let s = acc[i + np] * k; let ld = lum(d.rgb / ga); let ls = lum(s.rgb); let a = lum(ga);
    let v = max(d.w - ld * ld, 0.0) * a * a + max(s.w - ls * ls, 0.0); let b = lum(d.rgb) + ls + lum(acc[i + np * 2u].rgb) * k + U.dark; e = v / (b * b);
  }
  total[l] = e; workgroupBarrier();
  if (l == 0u) { var s = 0.0; for (var i = 0; i < 64; i++) { s += total[i]; } need[t.y * ((U.w + 7u) / 8u) + t.x] = u32(clamp(ceil(U.gain * sqrt(s / 64.0) / 16.0) * 16.0, U.n0, U.most)); }
}
@compute @workgroup_size(8, 8) fn level(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= U.w || g.y >= U.h) { return; } let np = U.w * U.h; let i = g.y * U.w + g.x; let c = acc[i + np * 2u].w; if (c == U.n || c < 1.0) { return; } let f = U.n / c;
  let ga = max(acc[i + np * 4u].rgb / c, vec3f(0.002)); let d = acc[i] / c; let s = acc[i + np] / c; let ld = lum(d.rgb / ga); let ls = lum(s.rgb);
  acc[i] = vec4f(d.rgb, ld * ld + max(d.w - ld * ld, 0.0) * f) * U.n; acc[i + np] = vec4f(s.rgb, ls * ls + max(s.w - ls * ls, 0.0) * f) * U.n;
  acc[i + np * 2u] *= f; acc[i + np * 3u] *= f; acc[i + np * 4u] = vec4f(acc[i + np * 4u].rgb * f, acc[i + np * 4u].w);
}
