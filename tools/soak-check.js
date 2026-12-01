// 浸泡测试：随机走 20 秒，看有没有未捕获异常、渲染错误、堆是否持续上涨。
//
// 为什么要它：单元闸门覆盖「写死的路径」，而漏的是「走了很久之后」的问题——
// 内存只涨不降、监听器越挂越多、某条支路只在第 N 次触发时炸。这些只有真跑一段时间才看得见。
//
// 用法：node tools/soak-check.js [--ms=20000] [--step=110]
// 退出码 0 = 没崩、堆涨幅在阈值内；1 = 有异常或堆暴涨。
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
if (!CHROME) { console.log('! 没找到 Chrome/Edge，跳过浸泡'); process.exit(0); }

const arg = (n, d) => { const pre = '--' + n + '='; const h = process.argv.find((a) => a.indexOf(pre) === 0); return h ? h.slice(pre.length) : d; };
const MS = Number(arg('ms', 20000));
const STEP = Number(arg('step', 110));
const HEAP_LIMIT_MB = 24;   // 20 秒内堆涨超过这个数就是漏了（正常波动 <8MB）

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

(async () => {
  const WEB = await freePort();
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tm-soak-'));
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.js'), String(WEB), ROOT], { cwd: ROOT, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--disable-extensions',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let list = null;
    for (let i = 0; i < 80 && !list; i++) { try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {} if (!list) await sleep(250); }
    if (!list) throw new Error('CDP 没起来');
    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0; const pending = new Map();
    const pageErrors = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        pageErrors.push(String((d.exception && d.exception.description) || d.text || '').split('\n')[0]);
      }
    });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (m, p) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
    const E = async (x) => {
      const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) return 'EXC:' + String((r.result.exceptionDetails.exception || {}).description || '').split('\n')[0];
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: 'http://127.0.0.1:' + WEB + '/index.html?dev=1#demo=0,1,1' });
    let ok = false;
    for (let i = 0; i < 20 && !ok; i++) { await sleep(400); ok = await E('!!(window.Engine && Engine.state())').catch(() => false); }
    if (!ok) throw new Error('没进局面');
    await sleep(600);
    const heap0 = (await send('Runtime.getHeapUsage')).result.usedSize / 1048576;

    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const t0 = Date.now();
    let moves = 0;
    while (Date.now() - t0 < MS) {
      const d = dirs[(Math.random() * 4) | 0];
      await E('__tm.act(' + d[0] + ',' + d[1] + ')');
      moves++;
      await sleep(STEP);
    }
    const heap1 = (await send('Runtime.getHeapUsage')).result.usedSize / 1048576;
    const st = JSON.parse(await E('(()=>{const s=Engine.state();return JSON.stringify({floor:s.floor,x:s.x,y:s.y,hp:s.hp})})()'));
    const rErr = JSON.parse(await E('JSON.stringify((window.__tmRenderErrors||[]).map(r=>r.msg))'));
    const growth = heap1 - heap0;
    console.log(`${MS}ms 内 ${moves} 次移动 · 结束于第 ${st.floor} 层 (${st.x},${st.y}) HP ${st.hp}`);
    console.log(`堆 ${heap0.toFixed(1)} → ${heap1.toFixed(1)}MB（+${growth.toFixed(1)}）`);
    if (pageErrors.length) console.log('未捕获异常：' + pageErrors.slice(0, 4).join(' | '));
    if (rErr.length) console.log('渲染错误：' + rErr.slice(0, 4).join(' | '));
    const bad = pageErrors.length || rErr.length || growth > HEAP_LIMIT_MB;
    console.log(bad ? '✗ 浸泡有问题' : '✓ 浸泡通过（无异常、堆稳定）');
    process.exitCode = bad ? 1 : 0;
  } catch (err) {
    console.log('! 浸泡没跑完：' + (err && err.message || err));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  }
  process.exit(process.exitCode || 0);
})();
