// 渲染冒烟：把 46 层逐层过一遍，看有没有哪一层画崩（draw / static / cell 级错误）。
//
// 为什么要它：2026-12-01 用户报「遇到公主姐姐之后棋盘变成一片暗格子」——那是渲染兜底画面
// （素底 + 主角），说明某一帧抛了异常，但控制台在手机上看不到。这个量具把「逐层画一遍」
// 变成一条命令，异常会被 drawSafe / noteRenderFail 记进 `__tmRenderErrors`，这里再读出来。
//
// 用法：node tools/render-smoke.js [--frames=6] [--variants=base,clean,flags] [--url=<线上地址>]
//   --variants 每层画哪几种状态：base 原图 / clean 门开物拿怪清 / flags 已完成分支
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
// 每层要画哪几种状态：base 原图 / clean 门开物拿怪清 / flags 各式「已完成」分支
const VARIANTS = arg('variants', 'base,clean,flags').split(',')
  .map((s) => s.trim()).filter((s) => s === 'base' || s === 'clean' || s === 'flags');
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
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        const desc = (d.exception && (d.exception.description || d.exception.value)) || d.text;
        throw new Error('页面内异常：' + String(desc).split('\n')[0]);
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    const target = (URL_ARG
      ? URL_ARG + (URL_ARG.indexOf('?') >= 0 ? '&' : '?') + 'dev=1'
      : 'http://127.0.0.1:' + WEB + '/index.html?dev=1') + '#demo=0,1,1';
    await send('Page.navigate', { url: target });
    // 等游戏真的起来（线上首屏要拉 version.json + 资源，3.6 秒不一定够）
    let booted = false;
    for (let i = 0; i < 24 && !booted; i++) {
      await sleep(400);
      booted = await E('typeof GAME_DATA !== "undefined" && !!window.Engine && !!window.Renderer').catch(() => false);
    }
    if (!booted) throw new Error('页面没进游戏（' + target + '）——线上链接要带 sharecode，且首屏可能要更久');
    // 必须在「有进行中的一局」里跑：devJump 没局直接 refuse，早期版本就是这样量了 46 次开场画面。
    // 线上首屏会因 build 不一致整页重载一次，**重载会把 hash 丢掉** ⇒ 这里补挂一次。
    let inRun = await E('!!Engine.state()');
    if (!inRun) {
      await E('location.hash = "demo=0,1,1"');
      await sleep(1800);
      inRun = await E('!!Engine.state()');
    }
    // 线上版没开 `#demo`（生产入口只认 ?dev=1，hash 在 build 重载时也会丢）：
    // 退一步直接 newGame 开局，再把开场遮罩摘掉——探针要的是「有局面可画」，不是玩家的入场仪式。
    if (!inRun) {
      await E('(()=>{try{Engine.newGame({})}catch(e){};document.querySelectorAll(".overlay.show").forEach(function(e){e.classList.remove("show")});return !!Engine.state()})()');
      await sleep(900);
      inRun = await E('!!Engine.state()');
    }
    if (!inRun) throw new Error('#demo= / newGame 都没把局面开起来，这一趟等于没量');
    const floors = await E('GAME_DATA.floors.length');
    const variants = VARIANTS;
    console.log('逐层渲染 ' + floors + ' 层 × ' + variants.length + ' 种状态（' + variants.join('/') + '），每档 ' + FRAMES + ' 帧');
    const bad = [];
    // 三种状态的意义：
    //   base  = 刚进这层（原图）
    //   clean = 门全开、物全捡、怪全清（通关后那一屏：只剩墙和楼梯）
    //   flags = 心已取 / 碑已读 / 妹妹已让开 / 门锁印还在（读各式「已完成」分支）
    const applyVariant = (mode) => `(()=>{
      const s = Engine.state(); const f = s.floor;
      s.maps[f] = JSON.parse(JSON.stringify(window.__smokeMap));
      s.flags = JSON.parse(JSON.stringify(window.__smokeFlags));
      if ('${mode}' === 'base') return 1;
      const m = s.maps[f];
      if ('${mode}' === 'clean') {
        for (let y = 0; y < m.length; y++) for (let x = 0; x < m[y].length; x++) {
          const ch = m[y][x];
          if (ch === 'y' || ch === 'r' || ch === 'K') m[y][x] = '.';
          else if (GAME_DATA.monsters[ch]) m[y][x] = '.';
          else if (GAME_DATA.items[ch] || ch === '$') m[y][x] = '.';
        }
      } else if ('${mode}' === 'flags') {
        s.flags.heart = 'taken'; s.flags.heartAt = [1, 1];
        s.flags.steleRead = true; s.flags.sisterTalk = true;
        s.flags.gateSeals = [{ floor: f, x: 2, y: 2 }, { floor: f, x: 3, y: 3 }];
        s.keys = { y: 3, r: 2 }; s.gold = 999;
      }
      return 1;
    })()`;
    const readErrs = async () => JSON.parse(await E('JSON.stringify((window.__tmRenderErrors||[]).map(r=>r.msg))'));
    for (let f = 0; f < floors; f++) {
      await E('(()=>{Engine.devJump(' + f + ');const s=Engine.state();window.__smokeMap=JSON.parse(JSON.stringify(s.maps[' + f + ']));window.__smokeFlags=JSON.parse(JSON.stringify(s.flags));return 1})()');
      await sleep(120);
      for (const v of variants) {
        await E('window.__tmRenderErrors = []');
        await E(applyVariant(v));
        await sleep(120 + FRAMES * 16);
        const errs = await readErrs();
        if (errs.length) bad.push({ f, v, errs });
      }
    }
    // 再画一遍第 0 层（换层后静态层重建 + 主角/妹妹同屏）
    await E('(()=>{window.__tmRenderErrors = [];Engine.devJump(0);return 1})()');
    await sleep(400);
    const e0 = await readErrs();
    if (e0.length) bad.push({ f: 0, errs: e0 });
    if (!bad.length) {
      console.log('✓ ' + floors + ' 层 × ' + variants.length + ' 种状态，渲染无异常');
    } else {
      console.log('✗ ' + bad.length + ' 处出现渲染错误：');
      for (const b of bad) console.log('   第 ' + b.f + ' 层 [' + (b.v || 'base') + ']：' + b.errs.join(' | '));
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
