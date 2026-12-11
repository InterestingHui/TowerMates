// 线上版本端到端验证：真实浏览器加载分享链接，核对 build 与精灵文案
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

(async () => {
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tm-live-'));
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--disable-extensions',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let list = null;
    for (let i = 0; i < 80 && !list; i++) { try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {} if (!list) await sleep(250); }
    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0; const pending = new Map();
    ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (m, p) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
    const E = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.text || 'eval fail');
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: 'https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ' });
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) { await sleep(500); ok = await E('typeof GAME_DATA !== "undefined"').catch(() => false); }
    if (!ok) throw new Error('线上页面没起来');
    const build = await E('window.__lvBuild = document.querySelector("meta[name=build]").content');
    const npcName = await E('GAME_DATA.npcOn(0) ? GAME_DATA.npcOn(0).name : "?"');
    const jAt = await E('JSON.stringify((function(){const m=GAME_DATA.floors[0].map;const out=[];m.forEach((r,y)=>{[...r].forEach((c,x)=>{if(c==="j")out.push([x,y]);});});return out;})())');
    console.log('线上 build      :', build);
    console.log('道心 NPC 名     :', npcName);
    console.log('第 1 层盾谱位置 :', jAt, '（期望 [[11,10]]——出生 10 步外，精灵 6 步先行）');
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
  }
  process.exit(0);
})();
