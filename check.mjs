import { spawnSync, spawn } from 'node:child_process';
import { CUTS, FPS, FRAMES } from './src/shots.mjs';
import { BLINKS } from './src/robot.mjs';
const file = process.argv[2], want = +(process.argv[3] ?? FRAMES);
const pr = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=codec_name,profile,width,height,pix_fmt,r_frame_rate,avg_frame_rate,nb_read_frames,color_space,color_transfer,color_primaries:format=duration,size:packet=pts_time', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 28 });
if (pr.status) { console.error(pr.stderr); process.exit(1); }
const j = JSON.parse(pr.stdout), s = j.streams[0], n = +s.nb_read_frames, pts = j.packets.map(p => +p.pts_time).sort((a, b) => a - b);
const W = 480, H = 270, dec = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
let err = ''; dec.stderr.on('data', d => err += d); const cs = []; for await (const c of dec.stdout) cs.push(c); const px = Buffer.concat(cs), N = px.length / (W * H) | 0;
const BX = 16, BY = 9, mean = [], blk = [], diff = [0];
for (let f = 0; f < N; f++) { const o = f * W * H, b = new Float64Array(BX * BY); let m = 0, d = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = px[o + y * W + x]; m += v; b[(y * BY / H | 0) * BX + (x * BX / W | 0)] += v; if (f) d += Math.abs(v - px[o + y * W + x - W * H]); } mean.push(m / W / H); blk.push(b.map(v => v / (W * H / BX / BY))); if (f) diff.push(d / W / H); }
const cut = f => CUTS.includes(f), med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const dup = [], jump = [], fl = [], bf = []; const dd = diff.filter((_, f) => f && !cut(f));
for (let f = 1; f < N; f++) { if (cut(f)) continue; if (diff[f] < med(dd) * 0.25) dup.push(f); const near = []; for (let k = Math.max(1, f - 4); k <= Math.min(N - 1, f + 4); k++) if (k !== f && !cut(k)) near.push(diff[k]); if (diff[f] > 1.8 * med(near)) jump.push(f); }
const blink = f => BLINKS.some(b => Math.abs(f / FPS - b) < 0.16), osc = [], single = [], prev = new Float64Array(BX * BY), run = new Uint8Array(BX * BY);
for (let f = 1; f + 1 < N; f++) {
  if (cut(f) || cut(f + 1)) { run.fill(0); continue; }
  fl.push([Math.abs(mean[f] - (mean[f - 1] + mean[f + 1]) / 2), f]); if (blink(f)) { run.fill(0); continue; }
  let w = 0; for (let b = 0; b < BX * BY; b++) { const d = blk[f][b] - (blk[f - 1][b] + blk[f + 1][b]) / 2; run[b] = Math.abs(d) > 1.5 ? (run[b] && d * prev[b] < 0 ? run[b] + 1 : 1) : 0; prev[b] = d; if (run[b] === 6) osc.push(`${f}(列${b % BX}行${b / BX | 0})`); w = Math.max(w, Math.abs(d)); }
  bf.push([w, f]); if (w > 8) single.push(`${f}(${w.toFixed(1)})`);
}
const mx = a => a.reduce((p, q) => q[0] > p[0] ? q : p), F = mx(fl), G = mx(bf), gaps = pts.slice(1).filter((t, i) => Math.abs(t - pts[i] - 1 / FPS) > 0.002).length;
const ok = (c, t) => console.log((c ? 'OK  ' : 'NG  ') + t), res = [
  [n === want && N === want, `コマ数 ${n}（期待 ${want}）`], [Math.abs(j.format.duration - want / FPS) < 0.05, `長さ ${(+j.format.duration).toFixed(3)} 秒`], [s.r_frame_rate === `${FPS}/1` && s.avg_frame_rate === `${FPS}/1`, `${s.width}x${s.height} / ${s.r_frame_rate} fps / ${s.codec_name} ${s.profile} ${s.pix_fmt} ${s.color_primaries}`],
  [!err && gaps === 0, `読み込みエラー ${err ? err.slice(0, 200) : 'なし'}・時刻の抜け ${gaps} か所`], [dup.length === 0, `止まったコマ ${dup.length ? dup.join(',') : 'なし'}`], [jump.length === 0, `動きの跳び ${jump.length ? jump.join(',') : 'なし'}`],
  [F[0] < 0.5, `画面全体の明滅 最大 ${F[0].toFixed(2)} / 255（コマ ${F[1]}）`]];
res.forEach(r => ok(...r)); console.log(osc.length ? `要確認 同じ場所で続く明滅 ${osc.join(' ')}（雨粒でも出る。--rain=0 で描いて比べる）` : 'OK  同じ場所で続く明滅 なし'); console.log(`参考: 単発の明るさ変化（雨粒や看板の横切り） ${single.join(' ') || 'なし'}`); console.log(`容量 ${(j.format.size / 1e6).toFixed(1)} MB`); process.exit(res.every(r => r[0]) ? 0 : 1);
