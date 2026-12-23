struct R { w: f32, h: f32, n: f32, gain: f32 };
struct Drop { a: vec2f, b: vec2f, wid: f32, alpha: f32, z: f32, pad: f32 };
@group(0) @binding(0) var<uniform> U: R;
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var<storage, read> acc: array<vec4f>;
@group(0) @binding(3) var blur: texture_2d<f32>;
@group(0) @binding(4) var sm: sampler;
struct VO { @builtin(position) p: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) i: u32 };
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VO {
  let d = drops[i]; let c = array<vec2f, 6>(vec2f(-1, 0), vec2f(1, 0), vec2f(1, 1), vec2f(-1, 0), vec2f(1, 1), vec2f(-1, 1))[v]; let t = d.b - d.a; let l = max(length(t), 1e-3); let u = t / l; let n = vec2f(-u.y, u.x);
  let p = mix(d.a - u * d.wid * 0.5, d.b + u * d.wid * 0.5, c.y) + n * c.x * d.wid; var o: VO; o.p = vec4f(p.x / U.w * 2.0 - 1.0, 1.0 - p.y / U.h * 2.0, 0.5, 1.0); o.uv = c; o.i = i; return o;
}
@fragment fn fs(o: VO) -> @location(0) vec4f {
  let d = drops[o.i]; let q = vec2u(o.p.xy); let i = q.y * u32(U.w) + q.x; let z = acc[i + u32(U.w) * u32(U.h) * 3u].w / U.n; if (z < d.z) { discard; }
  let uv = o.p.xy / vec2f(U.w, U.h); let c = textureSampleLevel(blur, sm, vec2f(uv.x, uv.y - 0.06), 0.0).rgb; let e = exp(-o.uv.x * o.uv.x * 3.0) * smoothstep(0.0, 0.2, o.uv.y) * smoothstep(1.0, 0.8, o.uv.y);
  return vec4f((c * 1.6 + vec3f(0.035, 0.035, 0.05)) * e * d.alpha * U.gain, 0.0);
}
