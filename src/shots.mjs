import { WALK, poseAt } from './robot.mjs';
import { mix, smoother, smooth, sub, add, mul, norm, cross, len, xf } from './math.mjs';
export const FPS = 30, DURATION = 13, FRAMES = FPS * DURATION;
export const CUTS = [0, 96, 246, FRAMES];
const rz = t => WALK.z0 + WALK.speed * t;
const hand = (t, s) => [Math.sin(t * 1.7 + s) * 0.6 + Math.sin(t * 2.9 + s * 2.1) * 0.4, Math.sin(t * 1.3 + s * 1.7) * 0.6 + Math.sin(t * 3.3 + s) * 0.4];
const SHOTS = [
  t => {
    const u = smoother(0, 3.4, t), h = hand(t, 1);
    const pos = [mix(1.0, 0.82, u) + h[0] * 0.004, mix(0.15, 0.2, u) + h[1] * 0.003, mix(-0.55, -0.7, u)];
    return { pos, target: [mix(0.12, 0.14, u), mix(0.98, 0.86, u), rz(t)], fov: 46, ap: 0.0075, focus: [WALK.x, mix(1.2, 0.45, u), rz(t) + 0.12] };
  },
  t => {
    const u = smooth(3.2, 8.2, t), a = mix(-0.40, 0.42, u), d = mix(2.95, 2.25, u), h = hand(t, 4), z = rz(t);
    const pos = [WALK.x + Math.sin(a) * d + h[0] * 0.007, mix(1.12, 1.42, u) + h[1] * 0.006, z + Math.cos(a) * d];
    return { pos, target: [WALK.x + mix(0.05, -0.04, u), mix(1.27, 1.45, u), z], fov: mix(33, 30, u), ap: 0.0125, focus: xf(poseAt(t).head, [0, 0.14, 0.15]) };
  },
  t => {
    const u = smoother(8.0, 12.9, t), z = rz(t), h = hand(t, 9);
    const pos = [mix(-0.85, -0.25, u) + h[0] * 0.008, mix(0.62, 3.05, u) + h[1] * 0.007, z - mix(2.45, 5.6, u)];
    return { pos, target: [mix(0.25, 0.1, u), mix(1.0, 1.5, u), z + mix(1.2, 5.0, u)], fov: mix(42, 48, u), ap: mix(0.011, 0.006, u), focus: [WALK.x, 1.2, z] };
  },
];
export const shotOf = f => f < CUTS[1] ? 0 : f < CUTS[2] ? 1 : 2;
export function filmLights(shot, t) {
  const z = rz(t), L = (x, y, dz, w, e) => ({ c: [x, y, z + dz], aim: [WALK.x, 1.15, z], w, e });
  return [
    [L(-2.5, 2.3, -1.1, 0.5, [52, 5.5, 27]), L(2.5, 1.9, -1.0, 0.5, [3.5, 24, 46]), L(-1.2, 2.7, 2.7, 0.6, [4.4, 3.0, 3.0])],
    [L(-2.5, 2.2, -0.95, 0.5, [52, 5.5, 27]), L(2.5, 2.0, -0.9, 0.5, [3.5, 24, 46]), L(1.5, 2.6, 2.3, 0.6, [4.6, 3.3, 3.1])],
    [L(-2.5, 2.2, 0.9, 0.5, [50, 5.5, 26]), L(2.1, 2.1, 1.0, 0.5, [3.0, 20, 39]), L(1.2, 3.1, -2.5, 0.6, [3.6, 2.7, 3.6])],
  ][shot];
}
export function camera(shot, t) {
  const c = SHOTS[shot](t), fwd = norm(sub(c.target, c.pos)), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd), f = sub(c.focus, c.pos);
  return { pos: c.pos, fwd, right, up, tanY: Math.tan(c.fov * Math.PI / 360), aperture: c.ap, focus: Math.max(0.3, f[0] * fwd[0] + f[1] * fwd[1] + f[2] * fwd[2]), time: t };
}
