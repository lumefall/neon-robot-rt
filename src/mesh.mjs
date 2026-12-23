import { cross, norm, sub, add, mul } from './math.mjs';
export class Mesh {
  constructor() { this.P = []; this.N = []; this.UV = []; this.X = []; this.I = []; this.M = []; }
  get count() { return this.M.length; }
  vert(p, n, uv = [0, 0], x = [0, 0]) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.UV.push(uv[0], uv[1]); this.X.push(x[0], x[1]); return this.P.length / 3 - 1; }
  tri(a, b, c, m) { this.I.push(a, b, c); this.M.push(m); }
  quad(p, u, v, m, r = [0, 0, 1, 1]) {
    const n = norm(cross(u, v));
    const a = this.vert(p, n, [r[0], r[3]]), b = this.vert(add(p, u), n, [r[2], r[3]]), c = this.vert(add(add(p, u), v), n, [r[2], r[1]]), d = this.vert(add(p, v), n, [r[0], r[1]]);
    this.tri(a, b, c, m); this.tri(a, c, d, m);
  }
  box(lo, hi, m, faces = {}, rects = {}) {
    const [x0, y0, z0] = lo, [x1, y1, z1] = hi, dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const f = (k, p, u, v) => { const mm = faces[k] === undefined ? m : faces[k]; if (mm !== null) this.quad(p, u, v, mm, rects[k]); };
    f('px', [x1, y0, z1], [0, 0, -dz], [0, dy, 0]); f('nx', [x0, y0, z0], [0, 0, dz], [0, dy, 0]);
    f('py', [x0, y1, z1], [dx, 0, 0], [0, 0, -dz]); f('ny', [x0, y0, z0], [dx, 0, 0], [0, 0, dz]);
    f('pz', [x0, y0, z1], [dx, 0, 0], [0, dy, 0]); f('nz', [x1, y0, z0], [-dx, 0, 0], [0, dy, 0]);
  }
  tube(pts, r, m, seg = 8, closed = false) {
    const n = pts.length, rings = []; let ref = null;
    for (let i = 0; i < n; i++) {
      const a = closed ? pts[(i + n - 1) % n] : pts[Math.max(0, i - 1)], b = closed ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)];
      const t = norm(sub(b, a));
      if (!ref) ref = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const s = norm(cross(t, ref)), q = cross(s, t); ref = q;
      const ring = [];
      for (let k = 0; k < seg; k++) {
        const g = k / seg * Math.PI * 2, d = add(mul(s, Math.cos(g)), mul(q, Math.sin(g)));
        ring.push(this.vert(add(pts[i], mul(d, r)), d, [k / seg, i / n]));
      }
      rings.push(ring);
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < seg; k++) {
      const A = rings[i], B = rings[(i + 1) % n], j = (k + 1) % seg;
      this.tri(A[k], A[j], B[j], m); this.tri(A[k], B[j], B[k], m);
    }
    if (!closed) for (const [ring, e, s] of [[rings[0], 0, -1], [rings[n - 1], n - 1, 1]]) {
      const t = mul(norm(e ? sub(pts[n - 1], pts[n - 2]) : sub(pts[1], pts[0])), s), c = this.vert(pts[e], t), rr = ring.map((v, k) => this.vert(this.P.slice(v * 3, v * 3 + 3), t));
      for (let k = 0; k < seg; k++) this.tri(c, rr[k], rr[(k + 1) % seg], m);
    }
  }
  lathe(c, prof, m, seg = 24, rect = [0, 0, 1, 1]) {
    const rows = prof.map(([r, y], i) => {
      const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)], ny = -(b[0] - a[0]), nr = b[1] - a[1], l = Math.hypot(ny, nr) || 1, row = [];
      for (let k = 0; k <= seg; k++) { const g = k / seg * Math.PI * 2, cx = Math.sin(g), cz = Math.cos(g); row.push(this.vert([c[0] + r * cx, c[1] + y, c[2] + r * cz], [cx * nr / l, ny / l, cz * nr / l], [rect[0] + (rect[2] - rect[0]) * k / seg, rect[3] + (rect[1] - rect[3]) * i / (prof.length - 1)])); }
      return row;
    });
    for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < seg; k++) { this.tri(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], m); this.tri(rows[i][k], rows[i + 1][k + 1], rows[i + 1][k], m); }
  }
}
export const L2 = (x, y) => Math.sqrt(x * x + y * y);
export const L3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
export const rbox = (x, y, z, bx, by, bz, r) => {
  const qx = Math.abs(x) - bx + r, qy = Math.abs(y) - by + r, qz = Math.abs(z) - bz + r;
  return L3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
};
export const rcyl = (rad, h, R, H, r) => { const a = rad - R + r, b = Math.abs(h) - H + r; return L2(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
export const caps = (x, y, z, a, b, r0, r1 = r0) => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return L3(px - bx * h, py - by * h, pz - bz * h) - (r0 + (r1 - r0) * h);
};
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const groove = (d, dist, w, depth) => smax(d, -Math.max(Math.abs(dist) - w, -(d + depth)), 0.0025);
export function meshSDF(out, f, lo, hi, cell, mat, uvf) {
  const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / cell) + 1), [nx, ny, nz] = n;
  const V = new Float32Array(nx * ny * nz), B = 6;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = f(lo[0] + (i + B / 2) * cell, lo[1] + (j + B / 2) * cell, lo[2] + (k + B / 2) * cell), far = Math.abs(c) > B * cell * 1.15;
    for (let kk = k; kk < Math.min(nz, k + B); kk++) for (let jj = j; jj < Math.min(ny, j + B); jj++) for (let ii = i; ii < Math.min(nx, i + B); ii++)
      V[ii + nx * (jj + ny * kk)] = far ? c : f(lo[0] + ii * cell, lo[1] + jj * cell, lo[2] + kk * cell);
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), e = cell * 0.4;
  const grad = (x, y, z) => { const g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]; return norm(g); };
  const o = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = i + nx * (j + ny * k); let mask = 0;
    for (let q = 0; q < 8; q++) if (V[c + o[q]] < 0) mask |= 1 << q;
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, m = 0;
    for (const [a, b] of edges) {
      const va = V[c + o[a]], vb = V[c + o[b]]; if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb); m++;
      x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
    }
    let p = [lo[0] + (i + x / m) * cell, lo[1] + (j + y / m) * cell, lo[2] + (k + z / m) * cell], g = grad(...p);
    for (let q = 0; q < 2; q++) { const d = Math.max(-cell, Math.min(cell, f(...p))); p = [p[0] - g[0] * d * 0.8, p[1] - g[1] * d * 0.8, p[2] - g[2] * d * 0.8]; g = grad(...p); }
    const h = 0.012, cav = Math.max(0, 1 - f(p[0] + g[0] * h, p[1] + g[1] * h, p[2] + g[2] * h) / h), h2 = 0.007;
    const wear = Math.max(0, 1 + f(p[0] - g[0] * h2, p[1] - g[1] * h2, p[2] - g[2] * h2) / h2);
    id[c] = out.vert(p, g, uvf ? uvf(p, g) : [-1, -1], [Math.min(1, cav), Math.min(1, wear)]);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) { out.tri(a, c, b, mat); out.tri(a, d, c, mat); } else { out.tri(a, b, c, mat); out.tri(a, c, d, mat); } };
  const X = 1, Y = nx, Z = nx * ny;
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const c = i + nx * (j + ny * k), s = V[c] < 0;
    if (s !== V[c + X] < 0) quad(id[c - Y - Z], id[c - Z], id[c], id[c - Y], !s);
    if (s !== V[c + Y] < 0) quad(id[c - X - Z], id[c - X], id[c], id[c - Z], !s);
    if (s !== V[c + Z] < 0) quad(id[c - X - Y], id[c - Y], id[c], id[c - X], !s);
  }
}
