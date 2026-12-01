// 渲染冒烟：把 46 层逐层过一遍，看有没有哪一层画崩（draw / static / cell 级错误）。
//
// 为什么要它：2026-12-01 用户报「遇到公主姐姐之后棋盘变成一片暗格子」——那是渲染兜底画面
// （素底 + 主角），说明某一帧抛了异常，但控制台在手机上看不到。这个量具把「逐层画一遍」
// 变成一条命令，异常会被 drawSafe / noteRenderFail 记进 `__tmRenderErrors`，这里再读出来。
//
// 用法：node tools/render-smoke.js [--frames=6] [--url=<线上地址>]
//   --url 直接冒烟线上那一版（带上 sharecode 的完整链接），本地起服务那套就跳过。
// 退出码 0 = 46 层都没有渲染错误；1 = 有（并打印楼层与错误原文）。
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
if (!CHROME) { console.log('! 没找到 Chrome/Edge，跳过渲染冒烟'); process.exit(0); }

// 注意：值里可能带 '='（线上链接的 sharecode=xxx），不能 split('=')[1]，要按前缀整段切。
const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};
const FRAMES = Math.max(2, Number(arg('frames', 6)));
const URL_ARG = arg('url', '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

(async () => {
  const WEB = URL_ARG ? 0 : await freePort();
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tm-smoke-'));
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
      if (r.result && r.result.exceptionDetails) throw new Error('页面内异常：' + r.result.exceptionDetails.text);
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    const target = URL_ARG
      ? URL_ARG + (URL_ARG.indexOf('?') >= 0 ? '&' : '?') + 'dev=1'
      : 'http://127.0.0.1:' + WEB + '/index.html?dev=1';
    await send('Page.navigate', { url: target });
    // 等游戏真的起来（线上首屏要拉 version.json + 资源，3.6 秒不一定够）
    let booted = false;
    for (let i = 0; i < 24 && !booted; i++) {
      await sleep(400);
      booted = await E('typeof GAME_DATA !== "undefined" && !!window.Engine && !!window.Renderer').catch(() => false);
    }
    if (!booted) throw new Error('页面没进游戏（' + target + '）——线上链接要带 sharecode，且首屏可能要更久');
    const floors = await E('GAME_DATA.floors.length');
    console.log('逐层渲染 ' + floors + ' 层，每层 ' + FRAMES + ' 帧');
    const bad = [];
    for (let f = 0; f < floors; f++) {
      await E('(()=>{window.__tmRenderErrors = [];Engine.devJump(' + f + ');return 1})()');
      await sleep(180 + FRAMES * 16);
      const errs = JSON.parse(await E('JSON.stringify((window.__tmRenderErrors||[]).map(r=>r.msg))'));
      if (errs.length) bad.push({ f, errs });
    }
    // 再画一遍第 0 层（换层后静态层重建 + 主角/妹妹同屏）
    await E('(()=>{window.__tmRenderErrors = [];Engine.devJump(0);return 1})()');
    await sleep(400);
    const e0 = JSON.parse(await E('JSON.stringify((window.__tmRenderErrors||[]).map(r=>r.msg))'));
    if (e0.length) bad.push({ f: 0, errs: e0 });
    if (!bad.length) {
      console.log('✓ ' + floors + ' 层逐层渲染无异常');
    } else {
      console.log('✗ ' + bad.length + ' 层出现渲染错误：');
      for (const b of bad) console.log('   第 ' + b.f + ' 层：' + b.errs.join(' | '));
      process.exitCode = 1;
    }
  } catch (err) {
    console.log('! 渲染冒烟没跑完：' + (err && err.message || err));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  }
  process.exit(process.exitCode || 0);
})();
