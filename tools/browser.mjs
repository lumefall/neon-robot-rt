import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
export async function launch(url, { onConsole = console.log } = {}) {
  const exe = CANDIDATES.find(existsSync);
  if (!exe) throw new Error('Chrome / Edge が見つかりません。環境変数 CHROME_PATH を指定してください。');
  const profile = mkdtempSync(join(tmpdir(), 'neon-robot-'));
  const proc = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update',
    '--enable-unsafe-webgpu', '--force-high-performance-gpu',
    '--enable-dawn-features=disable_robustness,skip_validation',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((res, rej) => {
    let buf = '';
    const t = setTimeout(() => rej(new Error('Chrome が起動しません: ' + buf)), 20000);
    proc.stderr.on('data', d => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(t); res(m[1]); }
    });
    proc.on('exit', c => rej(new Error('Chrome が終了しました: ' + c + buf)));
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = new Map(); let sessionId;
  let crashed; const crash = new Promise((_, j) => { crashed = j; }); crash.catch(() => {});
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else if (m.method === 'Runtime.consoleAPICalled') {
      onConsole(`[${m.params.type}] ` + m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
    } else if (m.method === 'Runtime.exceptionThrown') {
      const e = m.params.exceptionDetails; onConsole('[exception] ' + (e.exception?.description ?? e.text));
    } else if (m.method === 'Inspector.targetCrashed') crashed(new Error('ページが落ちました'));
  };
  ws.onclose = () => { crashed(new Error('Chrome との接続が切れました')); };
  const send = (method, params = {}, sid = sessionId) => new Promise((res, rej) => {
    const i = ++id; pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params, ...(sid ? { sessionId: sid } : {}) }));
  });
  const { targetInfos } = await send('Target.getTargets');
  const page = targetInfos.find(t => t.type === 'page');
  sessionId = (await send('Target.attachToTarget', { targetId: page.targetId, flatten: true })).sessionId;
  await send('Runtime.enable'); await send('Page.enable'); await send('Inspector.enable');
  await send('Page.navigate', { url });
  return {
    async eval(expression) {
      const r = await Promise.race([send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }), crash]);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async close() {
      try { await Promise.race([send('Browser.close', {}, null), new Promise(r => setTimeout(r, 3000))]); } catch {}
      if (proc.exitCode === null) proc.kill();
      await new Promise(r => setTimeout(r, 500));
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
    },
  };
}
