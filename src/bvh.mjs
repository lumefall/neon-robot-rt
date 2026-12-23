export class SceneBuffers {
  constructor(maxTris) {
    this.tri = new Float32Array(maxTris * 12); this.triU = new Uint32Array(this.tri.buffer);
    this.att = new Uint32Array(maxTris * 8); this.nt = 0; this.maxTris = maxTris;
    this.node = new Float32Array(maxTris * 16); this.nodeU = new Uint32Array(this.node.buffer); this.nn = 0;
  }
  add(mesh, matFlags) {
    const { P, N, UV, X, I, M } = mesh, n = M.length, base = this.nt;
    if (base + n > this.maxTris) throw new Error('三角形が多すぎます');
    const bmin = new Float32Array(n * 3), bmax = new Float32Array(n * 3), cen = new Float32Array(n * 3), idx = new Uint32Array(n);
    for (let t = 0; t < n; t++) {
      idx[t] = t;
      for (let a = 0; a < 3; a++) {
        const p = P[I[t * 3] * 3 + a], q = P[I[t * 3 + 1] * 3 + a], r = P[I[t * 3 + 2] * 3 + a];
        const lo = Math.min(p, q, r), hi = Math.max(p, q, r); bmin[t * 3 + a] = lo; bmax[t * 3 + a] = hi; cen[t * 3 + a] = (lo + hi) / 2;
      }
    }
    const bounds = (s, e) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = s; i < e; i++) { const t = idx[i] * 3; for (let a = 0; a < 3; a++) { if (bmin[t + a] < b[a]) b[a] = bmin[t + a]; if (bmax[t + a] > b[a + 3]) b[a + 3] = bmax[t + a]; } } return b; };
    const area = b => { const x = b[3] - b[0], y = b[4] - b[1], z = b[5] - b[2]; return x * y + y * z + z * x; };
    const BINS = 16;
    const split = (s, e) => {
      let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let i = s; i < e; i++) for (let a = 0; a < 3; a++) { const c = cen[idx[i] * 3 + a]; if (c < lo[a]) lo[a] = c; if (c > hi[a]) hi[a] = c; }
      let best = [Infinity, 0, 0];
      for (let a = 0; a < 3; a++) {
        const w = hi[a] - lo[a]; if (w < 1e-7) continue;
        const cnt = new Uint32Array(BINS), bb = new Float32Array(BINS * 6); for (let b = 0; b < BINS; b++) { bb.fill(1e9, b * 6, b * 6 + 3); bb.fill(-1e9, b * 6 + 3, b * 6 + 6); }
        for (let i = s; i < e; i++) { const t = idx[i] * 3, b = Math.min(BINS - 1, (cen[t + a] - lo[a]) / w * BINS | 0); cnt[b]++; for (let q = 0; q < 3; q++) { if (bmin[t + q] < bb[b * 6 + q]) bb[b * 6 + q] = bmin[t + q]; if (bmax[t + q] > bb[b * 6 + 3 + q]) bb[b * 6 + 3 + q] = bmax[t + q]; } }
        const R = new Float64Array(BINS); let acc = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], c = 0;
        const grow = b => { for (let q = 0; q < 3; q++) { acc[q] = Math.min(acc[q], bb[b * 6 + q]); acc[q + 3] = Math.max(acc[q + 3], bb[b * 6 + 3 + q]); } c += cnt[b]; };
        for (let b = BINS - 1; b > 0; b--) { grow(b); R[b] = c ? c * area(acc) : 0; }
        acc = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; c = 0;
        for (let b = 0; b < BINS - 1; b++) { grow(b); if (!c || c === e - s) continue; const cost = c * area(acc) + R[b + 1]; if (cost < best[0]) best = [cost, a, lo[a] + w * (b + 1) / BINS]; }
      }
      let m = s;
      if (best[0] < Infinity) { const [, a, v] = best; let i = s, j = e - 1; while (i <= j) { if (cen[idx[i] * 3 + a] < v) i++; else { const t = idx[i]; idx[i] = idx[j]; idx[j] = t; j--; } } m = i; }
      return m <= s || m >= e ? (s + e) >> 1 : m;
    };
    const root = this.nn++;
    const work = [[root, 0, n]];
    while (work.length) {
      const [nd, s, e] = work.pop(), m = n > 1 ? split(s, e) : e, o = nd * 16;
      for (const [k, a, b] of [[0, s, m], [8, m, e]]) {
        const bb = b > a ? bounds(a, b) : [1e9, 1e9, 1e9, 1e9, 1e9, 1e9];
        for (let q = 0; q < 3; q++) { this.node[o + k + q] = bb[q]; this.node[o + k + 4 + q] = bb[q + 3]; }
        if (b - a <= 3) { this.nodeU[o + k + 3] = base + a; this.nodeU[o + k + 7] = b > a ? b - a : 1; }
        else { const c = this.nn++; this.nodeU[o + k + 3] = c; this.nodeU[o + k + 7] = 0; work.push([c, a, b]); }
      }
    }
    const enc = v => Math.round(Math.max(0, Math.min(1, (v + 1) / 3)) * 65535);
    const oct = (x, y, z) => { const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= l; y /= l; if (z < 0) { const a = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), b = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = a; y = b; } const q = v => Math.round(Math.max(-1, Math.min(1, v)) * 32767) & 0xffff; return (q(x) | (q(y) << 16)) >>> 0; };
    for (let i = 0; i < n; i++) {
      const t = idx[i], o = (base + i) * 12, a = (base + i) * 8, v = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
      for (let q = 0; q < 3; q++) { const p0 = P[v[0] * 3 + q]; this.tri[o + q] = p0; this.tri[o + 4 + q] = P[v[1] * 3 + q] - p0; this.tri[o + 8 + q] = P[v[2] * 3 + q] - p0; }
      this.triU[o + 3] = M[t]; this.triU[o + 7] = matFlags[M[t]];
      let ex = 0, ey = 0;
      for (let q = 0; q < 3; q++) {
        const w = v[q]; this.att[a + q] = oct(N[w * 3], N[w * 3 + 1], N[w * 3 + 2]);
        this.att[a + 3 + q] = (enc(UV[w * 2]) | (enc(UV[w * 2 + 1]) << 16)) >>> 0;
        ex |= Math.round(X[w * 2] * 255) << (q * 8); ey |= Math.round(X[w * 2 + 1] * 255) << (q * 8);
      }
      this.att[a + 6] = ex >>> 0; this.att[a + 7] = ey >>> 0;
    }
    this.nt += n;
    return { root, bounds: bounds(0, n), tris: n };
  }
}
