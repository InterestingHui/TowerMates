// 同层稳定性量具（2026-12-01）
//
// 治的病：用户报「在某一层待了一会儿，地图自己变了——从没点缀变成有点缀」。
// 渲染侧只有两条路径能让同一层在**几分钟内换一张脸**：
//   ① 静态层建失败 ⇒ 素底（没有砖缝/磨损点/刻痕/地毯），过几秒重试成功又“长”出细节；
//   ② 任一装饰层抛错 ⇒ 整帧退成安全帧（光/火把/暗角全没），5 秒后一起回来。
// 两条都已改掉（buildStatic 逐格兜底 + 一次性重试；draw 里逐层 try/catch）。
// 这条闸门把结论钉住：**同一层，隔 5 秒，静态层的像素指纹必须一字不差，降级计数必须为 0**。
//
// 用法：node tools/map-stable.js [--floors=0,3,4,12,26,40,45] [--wait=5200] [--url=线上链接]
// 退出码 0 = 全部稳定；1 = 有一层漂移或有降级。
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('! 没找到 Chrome/Edge，跳过同层稳定性'); process.exit(0); }

const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};
const FLOORS = String(arg('floors', '0,3,4,12,26,40,45')).split(',').map(Number);
const WAIT = Number(arg('wait', 5200));
const URL_ARG = arg('url', '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

(async () => {
  const WEB = URL_ARG ? 0 : await freePort();
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tm-stable-'));
  const server = URL_ARG ? null : spawn(process.execPath, [path.join(ROOT, 'tools/serve.js'), String(WEB), ROOT], { cwd: ROOT, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--disable-extensions',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let list = null;
    for (let i = 0; i < 80 && !list; i++) { try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {} if (!list) await sleep(250); }
    if (!list) throw new Error('CDP 没起来');
    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0; const pending = new Map();
    ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (m, p) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
    const E = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        throw new Error(String((d.exception && (d.exception.description || d.exception.value)) || d.text).split('\n')[0]);
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    const target = URL_ARG ? URL_ARG + (URL_ARG.indexOf('?') >= 0 ? '&' : '?') + 'dev=1'
      : 'http://127.0.0.1:' + WEB + '/index.html?dev=1';
    await send('Page.navigate', { url: target });
    let booted = false;
    for (let i = 0; i < 30 && !booted; i++) {
      await sleep(400);
      booted = await E('typeof GAME_DATA !== "undefined" && !!window.Engine && !!window.Renderer').catch(() => false);
    }
    if (!booted) throw new Error('没进游戏（' + target + '）');
    if (!(await E('!!Engine.state()'))) {
      await E('(()=>{try{Engine.newGame({})}catch(e){};document.querySelectorAll(".overlay.show").forEach(function(e){e.classList.remove("show")});return 1})()');
      await sleep(700);
    }
    if (!(await E('!!Engine.state()'))) throw new Error('开局失败');

    let bad = 0;
    for (const f of FLOORS) {
      await E('window.__tmRenderErrors=[]');
      await E('Engine.devJump(' + f + ')');
      await sleep(450);
      const a = await E('JSON.stringify(Renderer.__staticHash && Renderer.__staticHash())');
      await sleep(WAIT);
      const b = await E('JSON.stringify(Renderer.__staticHash && Renderer.__staticHash())');
      const dg = await E('JSON.stringify(Renderer.__degrade ? Renderer.__degrade() : null)');
      const errs = await E('JSON.stringify((window.__tmRenderErrors||[]).map(r=>r.msg))');
      const A = a ? JSON.parse(a) : null;
      const B = b ? JSON.parse(b) : null;
      const same = A && B && A.hash === B.hash && A.w === B.w;
      const deg = dg ? JSON.parse(dg) : null;
      const noDeg = !deg || (deg.safe === 0 && deg.rescue === 0 && deg.cell === 0);
      const line = '第 ' + (f + 1) + ' 层 ' + (same ? '静态层一致' : '静态层变了！') + ' · 降级 ' + dg + ' · 错误 ' + errs;
      if (!same || !noDeg) { bad++; console.log('✗ ' + line); }
      else console.log('✓ ' + line);
    }
    console.log(bad ? '✗ ' + bad + ' 层不稳定' : '✓ ' + FLOORS.length + ' 层同层稳定（静态层指纹不变、无降级）');
    process.exitCode = bad ? 1 : 0;
  } catch (err) {
    console.log('! 同层稳定性没跑完：' + (err && err.message || err));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  }
  process.exit(process.exitCode || 0);
})();
