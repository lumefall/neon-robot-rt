import { poseAt, footAt, WALK } from '../src/robot.mjs';
import { xf } from '../src/math.mjs';
let slip = 0, low = 1, reach = -1, jump = {}, prev, prev2;
const D = 13, dt = 1 / 240;
for (let t = 0; t < D; t += dt) {
  const p = poseAt(t);
  for (const n of ['L', 'R']) {
    reach = Math.max(reach, p['reach' + n]);
    for (const [part, y, zs] of [['foot' + n, -0.09, [-0.095, 0.112]], ['toe' + n, -0.025, [0.0, 0.08]]]) for (const z of zs) low = Math.min(low, xf(p[part], [0, y, z])[1]);
    const ph = t / WALK.period + (n === 'L' ? 0 : 0.5), u = ph - Math.floor(ph);
    if (prev && u > 0.1 && u < 0.35) { const a = xf(p['foot' + n], [0, -0.09, 0]), b = xf(prev['foot' + n], [0, -0.09, 0]); slip = Math.max(slip, Math.hypot(a[0] - b[0], a[2] - b[2]) / dt); }
  }
  if (prev2) for (const k of Object.keys(p)) if (Array.isArray(p[k])) { const a = [3, 7, 11].map(i => (p[k][i] - 2 * prev[k][i] + prev2[k][i]) / dt / dt); jump[k] = Math.max(jump[k] ?? 0, Math.hypot(...a)); }
  prev2 = prev; prev = p;
}
console.log('接地中の足すべり 最大', (slip * 1000).toFixed(2), 'mm/s');
console.log('靴底の最低の高さ', (low * 1000).toFixed(1), 'mm（0 付近なら良い）');
console.log('脚の届かない量 最大', (reach * 1000).toFixed(1), 'mm（負なら届いている）');
console.log('加速度の最大 m/s²', Object.fromEntries(Object.entries(jump).map(([k, v]) => [k, +v.toFixed(0)])));
