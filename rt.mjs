import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const R = dirname(fileURLToPath(import.meta.url)), av = process.argv.slice(2), get = (k, d) => av.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const run = (c, a, cwd = R) => new Promise((r, j) => spawn(c, a, { cwd, stdio: 'inherit' }).on('error', j).on('exit', x => x ? j(new Error(`${c} が失敗しました（${x}）`)) : r()));
const range = av.filter(a => /^--(from|to|skip)=/.test(a)), win = +get('window', 2), near = win ? [`--from=${Math.max(0, get('from', 0) - win)}`, `--to=${Math.min(390, +get('to', 390) + win)}`] : range,
  target = process.env.CARGO_TARGET_DIR ?? join(R, 'rt/target');
await run('cargo', ['build', '--release', '--locked', ...(av.includes('--offline') ? ['--offline'] : [])], join(R, 'rt'));
await run(process.execPath, ['render.mjs', 'scene', `--w=${get('w', 3840)}`, `--h=${get('h', 2160)}`, ...near]);
await run(join(target, 'release/neon-rt' + (process.platform === 'win32' ? '.exe' : '')), [join(R, 'out/rt'), join(R, 'src'), resolve(R, get('dir', 'out/rt4k')), `--spp=${get('spp', 128)}`, `--gain=${get('gain', 45)}`, `--window=${win}`, ...range, ...(av.includes('--force') ? ['--force'] : [])]);
