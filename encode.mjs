import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FRAMES, FPS } from './src/shots.mjs';
const R = dirname(fileURLToPath(import.meta.url)), out = join(R, 'out'), K = process.argv.includes('--4k'), dir = K ? 'rt4k' : 'frames', name = K ? 'neon-robot_4k' : 'neon-robot', miss = Array.from({ length: FRAMES }, (_, i) => i).filter(i => !existsSync(join(out, dir, `f${String(i).padStart(4, '0')}.png`)));
if (miss.length) { console.error(`足りないコマが ${miss.length} 枚あります: ${miss.slice(0, 10)}...`); process.exit(1); }
const tag = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'], ff = a => new Promise((r, j) => spawn('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: 'inherit' }).on('exit', c => c ? j(new Error('ffmpeg ' + c)) : r())), run = a => ff(['-framerate', String(FPS), '-i', join(out, dir, 'f%04d.png'), ...a]);
const vf = f => ['-vf', `scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=${f},setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709`];
await Promise.all([
  run([...vf('yuv420p'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-profile:v', 'high', '-g', '30', ...tag, '-movflags', '+faststart', join(out, name + '.mp4')]),
  run([...vf('yuv422p'), '-c:v', 'dnxhd', '-profile:v', 'dnxhr_hq', ...tag, join(out, name + '_dnxhr.mov')])]);
const mix = join(out, 'audio/mix.wav');
if (K && existsSync(mix)) await ff(['-i', join(out, name + '.mp4'), '-i', mix, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', join(out, name + '_sound.mp4')]);
console.log('書き出し完了');
