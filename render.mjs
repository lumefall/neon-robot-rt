import http from 'node:http';
import zlib from 'node:zlib';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './tools/browser.mjs';
import { FPS, FRAMES } from './src/shots.mjs';
const ROOT = dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2), mode = args[0];
const opt = Object.fromEntries(args.slice(1).filter(a => a.startsWith('--')).map(a => { const [k, v] = a.slice(2).split('='); return [k, v === undefined ? true : isNaN(+v) ? v : +v]; }));
const PRE = { still: { w: 1920, h: 1080, spp: 96, dir: 'out/stills' }, preview: { w: 640, h: 360, spp: 16, dir: 'out/preview' }, final: { w: 1920, h: 1080, spp: 112, dir: 'out/frames' }, scene: { w: 3840, h: 2160, dir: 'out/rt' } }[mode];
if (!PRE) { console.log('node render.mjs still --f=60,170,330 | preview | final | scene'); process.exit(1); }
const o = { ...PRE, ...opt }, outDir = join(ROOT, o.dir); await mkdir(outDir, { recursive: true });
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c; });
const chunk = (type, d) => { const b = Buffer.alloc(d.length + 12); b.writeUInt32BE(d.length); b.write(type, 4, 'latin1'); d.copy(b, 8); let c = -1; for (let i = 4; i < d.length + 8; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); b.writeInt32BE(~c, d.length + 8); return b; };
async function png(px, w, h) { const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0, i = 0, k = 0; y < h; y++) { raw[i++] = 1; const s = i; for (let x = 0; x < w; x++, k += 4) for (let c = 0; c < 3; c++) raw[i++] = px[k + c] - (x ? px[k + c - 4] : 0); void s; } const z = await new Promise((r, j) => zlib.deflate(raw, { level: 3 }, (e, b) => e ? j(e) : r(b))); const hd = Buffer.alloc(13); hd.writeUInt32BE(w); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', z), chunk('IEND', Buffer.alloc(0))]); }
const name = f => join(outDir, `f${String(f).padStart(4, '0')}.png`), saving = [];
const TYPES = { '.mjs': 'text/javascript', '.wgsl': 'text/plain', '.html': 'text/html' };
const srv = http.createServer(async (q, r) => {
  try {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (q.method === 'POST' && p.startsWith('/frame/')) { const cs = []; for await (const c of q) cs.push(c); const f = +p.slice(7), px = Buffer.concat(cs); r.end('ok'); if (px.length !== o.w * o.h * 4) throw new Error('画素数が合いません'); saving.push(png(px, o.w, o.h).then(async b => { await writeFile(name(f) + '.tmp', b); await rename(name(f) + '.tmp', name(f)); })); return; }
    if (q.method === 'POST' && /^\/blob\/[\w.]+$/.test(p)) { const cs = []; for await (const c of q) cs.push(c); await writeFile(join(outDir, p.slice(6)), Buffer.concat(cs)); r.end('ok'); return; }
    if (p === '/') { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><meta charset="utf-8"><script type="module" src="src/main.mjs"></script>'); return; }
    if (!/^\/src\/[\w.-]+$/.test(p)) { r.statusCode = 404; r.end(); return; }
    r.setHeader('content-type', TYPES[extname(p)] ?? 'application/octet-stream'); r.end(await readFile(join(ROOT, p)));
  } catch (e) { console.error(e.message); r.statusCode = 500; r.end(); }
}).listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
let list = mode === 'still' ? String(o.f ?? '45,170,330').split(',').map(Number) : Array.from({ length: Math.ceil(((o.to ?? FRAMES) - (o.from ?? 0)) / (o.skip ?? 1)) }, (_, i) => (o.from ?? 0) + i * (o.skip ?? 1));
if (mode === 'final' && !o.force) { const n = list.length; list = list.filter(f => !existsSync(name(f))); if (list.length < n) console.log(`続きから: 残り ${list.length} コマ`); }
if (list.length) {
  const b = await launch(`http://127.0.0.1:${srv.address().port}/`); let ok = false;
  try {
    for (let i = 0; i < 100 && !(await b.eval('!!window.api')); i++) await new Promise(r => setTimeout(r, 50));
    console.log(await b.eval(`api.init(${o.w},${o.h})`)); const { w, h, dir, f: _, ...ro } = o, t0 = Date.now(); let last = t0;
    if (mode === 'scene') { console.log('三角形', await b.eval('api.dumpScene()')); for (const f of list) await b.eval(`api.dumpFrame(${f},${JSON.stringify(ro)})`); console.log(`${list.length} コマ分のデータを書き出しました: ${outDir}`); list.length = 0; }
    for (const [i, f] of list.entries()) { await b.eval(`api.render(${f},${JSON.stringify(ro)})`); if (saving.length > 6) await Promise.all(saving.splice(0)); const now = Date.now(); if (mode === 'still' || now - last > 20000 || i === list.length - 1) { last = now; const s = (now - t0) / 1000 / (i + 1); console.log(`${i + 1}/${list.length} コマ目 ${f}  1コマ ${s.toFixed(2)}秒  残り約 ${(s * (list.length - i - 1) / 60).toFixed(1)}分`); } }
    await Promise.all(saving); ok = true;
  } finally { await b.close(); if (!ok) process.exitCode = 1; }
}
srv.close(); srv.closeAllConnections();
if (mode === 'preview' && !process.exitCode) { const out = join(ROOT, 'out/preview.mp4'), p = spawn('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS / (o.skip ?? 1)), ...(o.skip ? ['-pattern_type', 'sequence'] : []), '-start_number', String(o.from ?? 0), '-i', join(outDir, 'f%04d.png'), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', out], { stdio: 'inherit' }); await new Promise(r => p.on('exit', r)); console.log(out); }
