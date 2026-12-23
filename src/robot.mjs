import { Mesh, meshSDF, rbox, rcyl, caps, smin, smax, groove, L2, L3 } from './mesh.mjs';
import { T, S, RX, RY, RZ, mm, xf, inv, clamp, mix, smooth, smoother } from './math.mjs';
const THIGH = 0.44, SHIN = 0.44, UARM = 0.27, FARM = 0.26;
const decal = (rect, c, hw, hh, axis, sgn) => (p, n) => {
  const a = axis === 'z' ? 2 : 0; if (n[a] * sgn < 0.6) return [-1, -1];
  const s = axis === 'z' ? (p[0] - c[0]) * sgn : (c[2] - p[2]) * sgn, t = p[1] - c[1], u = s / hw, v = -t / hh;
  if (Math.abs(u) > 1 || Math.abs(v) > 1) return [-1, -1];
  return [rect[0] + (rect[2] - rect[0]) * (u * 0.5 + 0.5), rect[1] + (rect[3] - rect[1]) * (v * 0.5 + 0.5)];
};
export function buildRobot(mats, rects) {
  const parts = [], C = 0.0036;
  const part = (name, shells) => { const m = new Mesh(); for (const [mat, f, lo, hi, uv, cell] of shells) meshSDF(m, f, lo, hi, cell ?? C, mat, uv); parts.push({ name, mesh: m }); };
  const { cream, dark, orange, metal, visor, eye, glow, tail, rubber } = mats;
  part('pelvis', [
    [dark, (x, y, z) => Math.min(rbox(x, y, z, 0.1, 0.055, 0.075, 0.03), rcyl(L2(y + 0.02, z), x, 0.05, 0.15, 0.012)), [-0.17, -0.09, -0.1], [0.17, 0.08, 0.1]],
    [cream, (x, y, z) => { const w = 0.082 + 0.35 * Math.max(0, y) - 0.25 * Math.max(0, -y); let d = rbox(x, y - 0.005, z, w, 0.068, 0.108, 0.03); d = groove(d, Math.abs(x) - 0.045, 0.002, 0.005); return smax(d, -rcyl(L2(y + 0.03, z), Math.abs(x) - 0.12, 0.074, 0.05, 0.01), 0.008); }, [-0.13, -0.09, -0.13], [0.13, 0.09, 0.13]],
    [orange, (x, y, z) => rbox(x, y - 0.012, z - 0.108, 0.02, 0.026, 0.008, 0.005), [-0.03, -0.03, 0.09], [0.03, 0.05, 0.125]],
  ]);
  part('spine', [[dark, (x, y, z) => { const r = L2(x / 1.25, z); return Math.max(r - 0.072 - 0.007 * Math.cos(y * 2 * Math.PI / 0.026), Math.abs(y - 0.06) - 0.09) * 0.7; }, [-0.12, -0.04, -0.1], [0.12, 0.16, 0.1]]]);
  const chestShell = (x, y, z, o = 0) => { const h = clamp((y - 0.0) / 0.34), w = mix(0.148, 0.212, smooth(0, 0.75, h)) + o, dz = mix(0.108, 0.142, smooth(0, 0.6, h)) - 0.02 * smooth(0.75, 1, h) + o; return rbox(x, y - 0.17, z, w, 0.17 + o, dz, 0.055) * 0.9; };
  part('chest', [
    [cream, (x, y, z) => {
      let d = chestShell(x, y, z);
      d = groove(d, y - 0.085, 0.0024, 0.007); d = groove(d, Math.abs(x) - 0.092 - 0.25 * Math.max(0, y - 0.2), 0.0024, 0.007); d = groove(d, z + 0.03, 0.002, 0.006);
      d = smax(d, -rcyl(L2(x, y - 0.205), z - 0.14, 0.056, 0.03, 0.004), 0.004);
      d = smax(d, -rcyl(L2(x, z), y - 0.35, 0.074, 0.03, 0.006), 0.008);
      d = smax(d, -(L3(Math.abs(x) - 0.252, y - 0.26, z) - 0.092), 0.01);
      for (let i = 0; i < 3; i++) d = smax(d, -rbox(Math.abs(x) - 0.125 + 0.004 * i, y - 0.03 - i * 0.016, z - 0.12, 0.018, 0.0036, 0.03, 0.003), 0.003);
      return d;
    }, [-0.23, -0.02, -0.16], [0.23, 0.36, 0.16], decal(rects.num, [-0.137, 0.17, 0], 0.036, 0.036, 'z', 1)],
    [dark, (x, y, z) => Math.min(rcyl(L2(y - 0.26, z), Math.abs(x) - 0.185, 0.06, 0.045, 0.01), rcyl(L2(x, z), y - 0.325, 0.066, 0.02, 0.008), rcyl(L2(x, y - 0.205), z - 0.1, 0.055, 0.022, 0.003)), [-0.24, 0.13, -0.08], [0.24, 0.36, 0.14]],
    [glow, (x, y, z) => { const r = L2(x, y - 0.205); return Math.min(L2(r - 0.04, z - 0.123) - 0.0055, rcyl(r, z - 0.12, 0.016, 0.006, 0.004)); }, [-0.06, 0.145, 0.105], [0.06, 0.265, 0.14], undefined, 0.0022],
    [metal, (x, y, z) => L2(L2(x, y - 0.205) - 0.056, z - 0.132) - 0.0055, [-0.07, 0.135, 0.12], [0.07, 0.275, 0.145], undefined, 0.0024],
    [orange, (x, y, z) => { const a = chestShell(x, y, z, 0.0022), b = rbox(x - 0.137, y - 0.165, z - 0.12, 0.026, 0.0085, 0.05, 0.003); return smax(a, b, 0.002); }, [0.1, 0.145, 0.07], [0.175, 0.185, 0.16], undefined, 0.0024],
    [dark, (x, y, z) => { let d = rbox(x, y - 0.19, z + 0.185, 0.14, 0.15, 0.062, 0.022); d = groove(d, y - 0.27, 0.002, 0.006); d = groove(d, Math.abs(x) - 0.055, 0.002, 0.005); return d; }, [-0.16, 0.02, -0.26], [0.16, 0.36, -0.1]],
    [cream, (x, y, z) => { let d = rbox(x, y - 0.178, z + 0.245, 0.05, 0.08, 0.018, 0.012); return d; }, [-0.07, 0.08, -0.28], [0.07, 0.28, -0.21], decal(rects.back, [0, 0.178, 0], 0.045, 0.072, 'z', -1)],
    [metal, (x, y, z) => { const r = L2(Math.abs(x) - 0.098, z + 0.245); return rcyl(r, y - 0.17, 0.034, 0.11, 0.014); }, [-0.145, 0.045, -0.29], [0.145, 0.3, -0.2]],
    [orange, (x, y, z) => { const r = L2(Math.abs(x) - 0.098, z + 0.245); return Math.min(rcyl(r, y - 0.235, 0.0362, 0.012, 0.002), rcyl(r, y - 0.105, 0.0362, 0.006, 0.002)); }, [-0.145, 0.085, -0.29], [0.145, 0.26, -0.2]],
    [tail, (x, y, z) => rbox(Math.abs(x) - 0.03, y - 0.302, z + 0.244, 0.022, 0.006, 0.006, 0.003), [-0.06, 0.288, -0.26], [0.06, 0.316, -0.23], undefined, 0.0022],
    [dark, (x, y, z) => caps(x, y, z, [0.115, 0.32, -0.2], [0.128, 0.62, -0.225], 0.0042, 0.0026), [0.1, 0.3, -0.24], [0.14, 0.64, -0.185], undefined, 0.002],
    [tail, (x, y, z) => L3(x - 0.128, y - 0.625, z + 0.225) - 0.0085, [0.11, 0.61, -0.24], [0.145, 0.64, -0.21], undefined, 0.002],
  ]);
  part('neck', [[dark, (x, y, z) => { const r = L2(x, z); return Math.max(r - 0.044 - 0.004 * Math.cos(y * 2 * Math.PI / 0.018), Math.abs(y - 0.04) - 0.06) * 0.7; }, [-0.06, -0.03, -0.06], [0.06, 0.11, 0.06]]]);
  const skull = (x, y, z, o = 0) => { const yy = y - 0.145; return rbox(x, yy, z - 0.008, 0.162 + o - 0.10 * Math.max(0, -yy - 0.03), 0.132 + o, 0.156 + o, 0.105 + o); };
  const face = (x, y, z, o = 0) => rbox(x, y - 0.143, z - 0.15, 0.124 + o, 0.068 + o, 0.13, 0.045 + o);
  part('head', [
    [cream, (x, y, z) => {
      let d = skull(x, y, z); d = smax(d, -Math.max(face(x, y, z, 0.004), -(skull(x, y, z) + 0.016)), 0.005);
      d = groove(d, z + 0.035, 0.0022, 0.006); if (z < 0.05) d = groove(d, y - 0.095, 0.002, 0.005);
      d = groove(d, face(x, y, z, 0.022) + (z < 0.02 ? 1 : 0), 0.0016, 0.004);
      return smax(d, -rcyl(L2(x, z), y - 0.0, 0.07, 0.03, 0.006), 0.008);
    }, [-0.18, 0, -0.16], [0.18, 0.29, 0.18], decal(rects.head, [0, 0.245, 0], 0.05, 0.0125, 'z', 1)],
    [visor, (x, y, z) => smax(skull(x, y, z) + 0.0045, face(x, y, z), 0.006), [-0.14, 0.06, 0.02], [0.14, 0.23, 0.18]],
    [dark, (x, y, z) => Math.min(rcyl(L2(y - 0.14, z), Math.abs(x) - 0.155, 0.056, 0.026, 0.008), rcyl(L2(x, z), y - 0.012, 0.062, 0.02, 0.006)), [-0.19, -0.02, -0.07], [0.19, 0.21, 0.07]],
    [orange, (x, y, z) => L2(L2(y - 0.14, z) - 0.044, Math.abs(x) - 0.181) - 0.0052, [-0.195, 0.08, -0.06], [0.195, 0.2, 0.06], undefined, 0.0026],
    [cream, (x, y, z) => rcyl(L2(y - 0.14, z), Math.abs(x) - 0.18, 0.031, 0.009, 0.005), [-0.2, 0.1, -0.04], [0.2, 0.18, 0.04], undefined, 0.003],
    [cream, (x, y, z) => { const q = y - 0.215; return rbox(x - 0.178, q, z + 0.016 + q * 0.35, 0.0055, 0.062, 0.02 - q * 0.08, 0.005); }, [0.165, 0.14, -0.07], [0.192, 0.29, 0.03], undefined, 0.0026],
  ]);
  part('eyes', [[eye, (x, y, z) => { const ax = Math.abs(x) - 0.05, r = caps(ax, y, 0, [0, -0.017, 0], [0, 0.017, 0], 0.0155); return smax(skull(x, y + 0.146, z) + 0.0035, r, 0.002); }, [-0.08, -0.045, 0.1], [0.08, 0.045, 0.18], undefined, 0.0022]]);
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    const pauld = (x, y, z, o = 0) => rbox(x - s * 0.03, y - 0.012, z, 0.074 + o, 0.074 + o, 0.088 + o, 0.058 + o);
    part('uarm' + n, [
      [dark, (x, y, z) => Math.min(L3(x, y, z) - 0.058, rcyl(L2(x, z), y + 0.14, 0.034, 0.13, 0.008)), [-0.07, -0.28, -0.07], [0.07, 0.07, 0.07]],
      [cream, (x, y, z) => { let d = pauld(x, y, z); d = smax(d, -(y + 0.034), 0.006); d = smax(d, -(L3(x + s * 0.012, y + 0.02, z) - 0.069), 0.006); return groove(d, z - 0.0, 0.002, 0.005); }, [-0.12, -0.07, -0.11], [0.12, 0.1, 0.11], decal(rects.arm, [0, 0.022, 0], 0.03, 0.03, 'x', s)],
      [orange, (x, y, z) => smax(pauld(x, y, z, 0.0022), Math.abs(y + 0.022) - 0.0065, 0.002) , [-0.12, -0.045, -0.11], [0.12, 0, 0.11], undefined, 0.003],
      [cream, (x, y, z) => { let d = rcyl(L2(x, z), y + 0.155, 0.05 - 0.05 * (y + 0.155) * -1 * 0.4, 0.052, 0.014); return groove(d, y + 0.128, 0.0018, 0.004); }, [-0.07, -0.225, -0.07], [0.07, -0.085, 0.07]],
    ]);
    part('farm' + n, [
      [dark, (x, y, z) => Math.min(rcyl(L2(y, z), x, 0.041, 0.042, 0.008), rcyl(L2(x, z), y + 0.14, 0.028, 0.13, 0.006), rcyl(L2(x, z), y + 0.238, 0.034, 0.008, 0.004)), [-0.06, -0.28, -0.06], [0.06, 0.06, 0.06]],
      [metal, (x, y, z) => rcyl(L2(y, z), x, 0.023, 0.05, 0.004), [-0.06, -0.035, -0.035], [0.06, 0.035, 0.035], undefined, 0.003],
      [cream, (x, y, z) => { const h = (y + 0.13) / 0.095, w = 0.05 + 0.006 * h - 0.005 * h * h; let d = rbox(x, y + 0.13, z, w, 0.093, w * 1.12, 0.028); d = groove(d, y + 0.072, 0.002, 0.005); d = groove(d, z + 0.012, 0.0018, 0.004); return smax(d, -rcyl(L2(y, z), x, 0.05, 0.1, 0.01), 0.006); }, [-0.075, -0.235, -0.08], [0.075, -0.02, 0.08]],
      [orange, (x, y, z) => { const h = (y + 0.13) / 0.095, w = 0.052 + 0.006 * h - 0.005 * h * h; return smax(rbox(x, y + 0.13, z, w, 0.093, w * 1.12 , 0.028), Math.abs(y + 0.192) - 0.008, 0.002); }, [-0.075, -0.21, -0.08], [0.075, -0.17, 0.08], undefined, 0.003],
      [glow, (x, y, z) => rbox(x - s * 0.052, y + 0.128, z - 0.012, 0.0045, 0.034, 0.003, 0.002), [s > 0 ? 0.04 : -0.066, -0.17, 0], [s > 0 ? 0.066 : -0.04, -0.085, 0.024], undefined, 0.002],
    ]);
    const fing = (x, y, z) => { let d = 1; for (let i = 0; i < 4; i++) { const zz = -0.03 + i * 0.02, l = [0.85, 1, 1.05, 0.95][i]; d = Math.min(d, caps(x, y, z, [0, -0.088, zz], [-s * 0.01, -0.088 - 0.036 * l, zz], 0.0098, 0.009), caps(x, y, z, [-s * 0.011, -0.091 - 0.036 * l, zz], [-s * 0.034, -0.088 - 0.056 * l, zz], 0.0088, 0.0075)); } return d; };
    part('hand' + n, [
      [dark, (x, y, z) => Math.min(rbox(x, y + 0.05, z, 0.0165, 0.04, 0.042, 0.012), fing(x, y, z), caps(x, y, z, [0, -0.03, 0.036], [-s * 0.016, -0.066, 0.058], 0.0115, 0.0105), caps(x, y, z, [-s * 0.017, -0.069, 0.058], [-s * 0.03, -0.096, 0.052], 0.0098, 0.008), rcyl(L2(x, z), y + 0.005, 0.022, 0.014, 0.004)), [-0.05, -0.165, -0.055], [0.05, 0.025, 0.08], undefined, 0.003],
      [cream, (x, y, z) => rbox(x - s * 0.0165, y + 0.05, z, 0.0065, 0.032, 0.034, 0.006), [-0.035, -0.095, -0.045], [0.035, -0.005, 0.045], undefined, 0.003],
    ]);
    part('thigh' + n, [
      [dark, (x, y, z) => Math.min(L3(x, y, z) - 0.06, rcyl(L2(x, z), y + 0.22, 0.043, 0.2, 0.01)), [-0.08, -0.45, -0.08], [0.08, 0.08, 0.08], undefined, 0.0045],
      [cream, (x, y, z) => { const h = clamp((y + 0.36) / 0.31), wx = mix(0.057, 0.073, h), wz = mix(0.062, 0.084, h); let d = rbox(x, y + 0.205, z - 0.004, wx, 0.158, wz, 0.042); d = groove(d, y + 0.115, 0.0022, 0.006); d = groove(d, y + 0.318, 0.0022, 0.006); d = groove(d, z + 0.02, 0.002, 0.005); return smax(d, y + 0.052 - Math.abs(x + s * 0.0) * 0.2 - s * x * 0.35, 0.02); }, [-0.09, -0.375, -0.1], [0.09, -0.01, 0.1], decal(rects.leg, [0, -0.215, 0.0], 0.03, 0.06, 'x', s)],
      [orange, (x, y, z) => { const h = clamp((y + 0.36) / 0.31), wx = mix(0.059, 0.075, h), wz = mix(0.064, 0.086, h); return smax(rbox(x, y + 0.205, z - 0.004, wx, 0.158, wz, 0.042), Math.abs(y + 0.3) - 0.0075, 0.002); }, [-0.085, -0.315, -0.095], [0.085, -0.285, 0.1], undefined, 0.003],
    ]);
    part('shin' + n, [
      [dark, (x, y, z) => Math.min(rcyl(L2(y, z), x, 0.05, 0.054, 0.01), rcyl(L2(x, z), y + 0.22, 0.034, 0.21, 0.006)), [-0.07, -0.45, -0.07], [0.07, 0.07, 0.07], undefined, 0.0045],
      [metal, (x, y, z) => Math.min(rcyl(L2(y, z), x, 0.028, 0.063, 0.005), caps(x, y, z, [0, -0.06, -0.062], [0, -0.39, -0.03], 0.0095)), [-0.07, -0.41, -0.08], [0.07, 0.04, 0.04], undefined, 0.003],
      [cream, (x, y, z) => { const h = clamp((y + 0.37) / 0.29), wx = mix(0.046, 0.061, smooth(0, 1, h)), wz = mix(0.05, 0.068, smooth(0, 1, h)); let d = rbox(x, y + 0.225, z - 0.008 - 0.01 * h, wx, 0.15, wz, 0.036); d = groove(d, y + 0.12, 0.0022, 0.006); d = groove(d, Math.abs(x) - 0.03, 0.0018, 0.004); d = smax(d, -(z + 0.04 + 0.02 * h), 0.008); return smax(d, -rcyl(L2(y, z), x, 0.062, 0.1, 0.01), 0.006); }, [-0.075, -0.39, -0.08], [0.075, -0.05, 0.1]],
      [orange, (x, y, z) => { const zz = z - 0.047; return rbox(x, y - 0.004 , zz + 1.6 * (y - 0.004) * (y - 0.004), 0.04, 0.056, 0.018, 0.015) * 0.9; }, [-0.055, -0.065, 0.015], [0.055, 0.075, 0.08], undefined, 0.003],
      [glow, (x, y, z) => rbox(x - s * 0.0565, y + 0.17, z - 0.018, 0.0045, 0.03, 0.003, 0.002), [s > 0 ? 0.045 : -0.07, -0.21, 0.004], [s > 0 ? 0.07 : -0.045, -0.13, 0.032], undefined, 0.002],
    ]);
    part('foot' + n, [
      [dark, (x, y, z) => Math.min(rcyl(L2(y, z), x, 0.038, 0.05, 0.008), rcyl(L2(x, z), y + 0.01, 0.046, 0.022, 0.008)), [-0.06, -0.05, -0.06], [0.06, 0.05, 0.06], undefined, 0.0036],
      [cream, (x, y, z) => { const top = 0.036 - 0.24 * Math.max(0, z - 0.01); let d = rbox(x, y + 0.046, z - 0.012, 0.057, 0.036, 0.105, 0.026); d = smax(d, y + 0.046 - top, 0.016); d = groove(d, z + 0.045, 0.002, 0.005); return smax(d, z - 0.112, 0.004); }, [-0.07, -0.09, -0.11], [0.07, 0.01, 0.13]],
      [rubber, (x, y, z) => { let d = rbox(x, y + 0.077, z - 0.007, 0.062, 0.013, 0.107, 0.008); d = smax(d, -rbox((((z % 0.024) + 0.036) % 0.024) - 0.012, y + 0.092, 0, 0.0035, 0.007, 1, 0.002), 0.002); return d * 0.9; }, [-0.075, -0.1, -0.115], [0.075, -0.055, 0.125], undefined, 0.003],
      [orange, (x, y, z) => rbox(x, y + 0.03, z + 0.092, 0.02, 0.016, 0.006, 0.004), [-0.03, -0.055, -0.105], [0.03, -0.005, -0.08], undefined, 0.003],
    ]);
    part('toe' + n, [
      [cream, (x, y, z) => { let d = rbox(x, y - 0.0, z - 0.036, 0.057, 0.024, 0.046, 0.022); return smax(d, y - 0.02 + 0.25 * Math.max(0, z - 0.01), 0.012); }, [-0.07, -0.035, -0.02], [0.07, 0.035, 0.095], undefined, 0.003],
      [rubber, (x, y, z) => rbox(x, y + 0.012, z - 0.036, 0.062, 0.013, 0.05, 0.008), [-0.075, -0.035, -0.025], [0.075, 0.01, 0.1], undefined, 0.003],
    ]);
  }
  return parts;
}
export const WALK = { period: 1.12, stride: 1.14, stance: 0.62, z0: -6.0, x: 0.12, track: 0.088, groundY: 0 };
WALK.speed = WALK.stride / WALK.period;
const ANK = 0.09, BALL = [-ANK, 0.115], HEEL = [-ANK, -0.095];
const pitchAbout = (ang, pv) => {
  const c = Math.cos(-ang), s = Math.sin(-ang), y = -pv[0], z = -pv[1];
  return [y * c - z * s, z * c + y * s, pv[1]];
};
export function footAt(t, side) {
  const { period, stride, stance } = WALK, ph = t / period + (side > 0 ? 0 : 0.5), k = Math.floor(ph), u = ph - k;
  const base = kk => WALK.z0 + WALK.speed * ((kk - (side > 0 ? 0 : 0.5) + stance / 2) * period) - 0.02;
  const HS = 0.30, TO = -0.62;
  const stancePose = uu => {
    if (uu < 0.09) { const a = HS * (1 - smooth(0, 0.09, uu)), [y, z, p] = pitchAbout(a, HEEL); return { y, z: z + p, pitch: a, toe: 0 }; }
    if (uu < 0.36) return { y: ANK, z: 0, pitch: 0, toe: 0 };
    const w = (uu - 0.36) / (stance - 0.36), a = TO * w * w * (1.35 - 0.35 * w), [y, z, p] = pitchAbout(a, BALL); return { y, z: z + p, pitch: a, toe: -a };
  };
  if (u < stance) { const q = stancePose(u); return { ...q, z: q.z + base(k), plantT: (k - (side > 0 ? 0 : 0.5)) * period, planted: true, contactZ: base(k) }; }
  const w = (u - stance) / (1 - stance), e = 1e-3, A = stancePose(stance - 1e-6), A0 = stancePose(stance - e), B = stancePose(0), B1 = stancePose(e);
  const sc = (1 - stance) / e, zA = A.z + base(k), zB = B.z + base(k + 1);
  const H = (p0, m0, p1, m1) => { const w2 = w * w, w3 = w2 * w; return p0 * (2 * w3 - 3 * w2 + 1) + m0 * (w3 - 2 * w2 + w) + p1 * (3 * w2 - 2 * w3) + m1 * (w3 - w2); };
  const z = H(zA, (A.z - A0.z) * sc, zB, (B1.z - B.z) * sc);
  const y = H(A.y, (A.y - A0.y) * sc * 0.6, B.y, (B1.y - B.y) * sc) + 0.045 * Math.sin(Math.PI * w) ** 2;
  const pitch = H(A.pitch, (A.pitch - A0.pitch) * sc * 0.35, B.pitch, 0);
  return { y, z, pitch, toe: A.toe * (1 - smooth(0, 0.45, w)) + 0.12 * Math.sin(Math.PI * w), planted: false, contactZ: base(k + 1) };
}
const curve = (keys, t) => { let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++; const [a, va] = keys[i], [b, vb] = keys[i + 1]; return mix(va, vb, smoother(a, b, t)); };
const LOOK_Y = [[0, 0], [4.55, 0], [5.25, 0.62], [6.7, 0.56], [7.3, -0.04], [13, 0]];
const LOOK_X = [[0, 0.02], [4.55, 0.02], [5.3, -0.34], [6.7, -0.31], [7.35, 0.03], [13, 0.0]];
export const BLINKS = [1.1, 3.75, 4.62, 6.05, 7.12];
export function poseAt(t) {
  const ph = t / WALK.period * Math.PI * 2;
  const z = WALK.z0 + WALK.speed * t, st = Math.sin(ph), ct = Math.cos(ph);
  const L = footAt(t, 1), R = footAt(t, -1);
  const bob = 0.014 * -Math.cos(2 * (ph - 0.75));
  const sway = 0.026 * Math.sin(ph - 0.1), yaw = -0.10 * Math.cos(ph - 0.15), roll = 0.045 * Math.sin(ph - 0.35);
  const hipY = WALK.groundY + 0.921 + bob;
  const root = mm(T(WALK.x + sway, hipY, z + 0.012 * Math.sin(2 * ph)), RY(yaw), RZ(roll), RX(0.02));
  const out = {};
  out.pelvis = root;
  const spine = mm(root, T(0, 0.07, 0), RY(-yaw * 0.9), RZ(-roll * 0.8), RX(0.035)); out.spine = spine;
  const chest = mm(root, T(0, 0.07, 0), RY(-yaw * 2.0), RZ(-roll * 1.35), RX(0.045 + 0.012 * Math.cos(2 * ph - 0.6)), T(0, 0.11, 0)); out.chest = chest;
  const ly = curve(LOOK_Y, t), lx = curve(LOOK_X, t);
  const neck = mm(chest, T(0, 0.332, 0), RY(yaw * 0.8 + ly * 0.4), RZ(roll * 0.4), RX(-0.03 + lx * 0.35)); out.neck = neck;
  const head = mm(neck, T(0, 0.05, 0), RY(ly * 0.6), RX(lx * 0.65 - 0.012 * Math.cos(2 * ph - 1.2)), RZ(-ly * 0.12), S(1.1, 1.1, 1.1)); out.head = head;
  let bl = 1; for (const b of BLINKS) bl = Math.min(bl, Math.max(0.06, smooth(0.0, 0.085, Math.abs(t - b) - 0.02)));
  out.eyes = mm(head, T(0, 0.146, 0), S(1, bl, 1));
  for (const [n, s, f] of [['L', 1, L], ['R', -1, R]]) {
    const hip = xf(root, [s * 0.1, -0.02, 0]), ank = [WALK.x + s * WALK.track, WALK.groundY + f.y, f.z];
    const d = [ank[0] - hip[0], ank[1] - hip[1], ank[2] - hip[2]], D = Math.hypot(...d), reach = THIGH + SHIN - 0.002, dl = Math.min(D, reach);
    const a = Math.acos(clamp((THIGH ** 2 + dl ** 2 - SHIN ** 2) / (2 * THIGH * dl), -1, 1)), k = Math.PI - Math.acos(clamp((THIGH ** 2 + SHIN ** 2 - dl ** 2) / (2 * THIGH * SHIN), -1, 1));
    const lat = Math.atan2(d[0], -d[1]), fwd = Math.atan2(d[2], Math.hypot(d[0], d[1]));
    const thigh = mm(T(...hip), RZ(lat), RX(-(fwd + a))); out['thigh' + n] = thigh;
    const shin = mm(thigh, T(0, -THIGH, 0), RX(k)); out['shin' + n] = shin;
    const foot = mm(T(...xf(shin, [0, -SHIN, 0])), RY(s * 0.07), RX(-f.pitch)); out['foot' + n] = foot;
    out['toe' + n] = mm(foot, T(0, -0.065, 0.115), RX(-f.toe));
    out['reach' + n] = D - reach;
    const q = ph + (s > 0 ? Math.PI : 0), sw = 0.36 * Math.cos(q - 0.12), el = 0.36 + 0.20 * Math.cos(q - 0.75);
    const ua = mm(chest, T(s * 0.25, 0.26, 0), RZ(s * (0.13 + 0.02 * st * s)), RX(-(sw + 0.03))); out['uarm' + n] = ua;
    const fa = mm(ua, T(0, -UARM, 0), RY(-s * 0.18), RX(-el)); out['farm' + n] = fa;
    out['hand' + n] = mm(fa, T(0, -FARM, 0), RX(-0.10 - 0.08 * Math.cos(q - 1.2)), RZ(-s * 0.05));
  }
  return out;
}
export function footStrikes(t, back = 2.2) {
  const r = [];
  for (const s of [1, -1]) for (let k = -3; k < 40; k++) {
    const pt = (k - (s > 0 ? 0 : 0.5)) * WALK.period + 0.07 * WALK.period; if (pt > t || pt < t - back) continue;
    const base = WALK.z0 + WALK.speed * ((k - (s > 0 ? 0 : 0.5) + WALK.stance / 2) * WALK.period) - 0.02;
    r.push({ x: WALK.x + s * WALK.track, z: base + 0.02, t: pt, s });
  }
  return r.sort((a, b) => b.t - a.t);
}
