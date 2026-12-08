// 自动走一局：把「要真玩到才会出现」的界面（战前/战斗/塔门/事件/图鉴…）连着内容一起拍下来。
//
// 为什么必须要这个：这些屏的内容是运行时填的，直接 classList.add('show') 只有空框
// （v0.3.1 那 8 屏就是这么拍废的）。这里让角色真的走进去，触发 → 截图 → 关掉 → 继续。
//
// 用法：node tools/wxgame-autoplay.js [--steps=260]
// 产物：追加/覆盖 wechat/wxgame/pkg/ui3/screen-*.png + screen-bake.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PKG = path.join(ROOT, 'wechat/wxgame');
const OUT = path.join(PKG, 'pkg/ui3');
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};
const STEPS = Number(arg('steps', '300')) || 300;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

// 目标屏 → 关掉它的办法
const TARGETS = {
  prepOverlay: { close: `__tm.prepPick('none')` },
  battleScene: { close: null },                       // 自己打完会关
  gateOverlay: { close: `document.getElementById('gateClose') && document.getElementById('gateClose').click()` },
  eventOverlay: { close: null, dyn: true },            // 点第一个选项（动态生成）
  codexOverlay: { close: `document.getElementById('codexClose') && document.getElementById('codexClose').click()`, once: true },
  echoOverlay: { close: `document.getElementById('echoClose') && document.getElementById('echoClose').click()`, once: true },
  altarOverlay: { close: null, dyn: true, once: true },
  tabOverlay: { close: `document.getElementById('tabMain') && document.getElementById('tabMain').click()`, once: true },
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-auto-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });
  const kill = () => { try { chrome.kill(); } catch (e) {} };
  process.on('exit', kill);

  let ws = null;
  try {
    let list = null;
    for (let i = 0; i < 80 && !list; i++) {
      try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {}
      if (!list) await sleep(200);
    }
    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const E = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        return 'EXC ' + String((d.exception && d.exception.description) || d.text).split('\n')[0];
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') });

    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      await sleep(250);
      ready = await E('!!(window.__tm && window.__tm.act)').catch(() => false);
    }
    if (!ready) throw new Error('H5 没起来');

    // 开一局：走「玩家真实点击」那条路——实测 __tm 那套钩子有时点不动卡牌，
    // 而 DOM 上的 .click() 一定触发同一批监听器（标题→选塔→立誓→开局）。
    await E(`(function(){ localStorage.clear(); const b=document.getElementById('btnNew'); if(b) b.click(); return 'title'; })()`);
    await sleep(800);
    await E(`(function(){ const c=document.querySelector('.tw-card[data-id="rust"]'); if(c) c.click(); return 'tower'; })()`);
    await sleep(800);
    await E(`(function(){ const c=document.querySelector('#vowCards .vow-card[data-vow]') || document.querySelector('#vowCards .vow-card'); if(c) c.click(); return 'vow'; })()`);
    await sleep(2000);
    // 把挡路的浮层（塔门/立誓/对白）统统关掉：这一步只为了能走路，不影响游戏逻辑
    for (let i = 0; i < 12; i++) {
      const left = await E(`JSON.stringify(Array.from(document.querySelectorAll('.overlay.show')).map(e=>e.id))`);
      if (left === '[]') break;
      await E(`(function(){
        const d=document.getElementById('dialogOverlay');
        if (d && d.classList.contains('show')) { d.click(); return 'd'; }
        document.querySelectorAll('.overlay.show').forEach(function(e){ e.classList.remove('show'); });
        return 'clear';
      })()`);
      await sleep(250);
    }
    const posNow = await E(`(function(){const s=Engine.state();return s?JSON.stringify([s.x,s.y,s.floor]):'null'})()`);
    console.log('  开局位置', posNow);

    const got = {};
    const bake = (() => { try { return require(path.join(PKG, 'screen-bake.js')); } catch (e) { return {}; } })();
    const shownId = `(function(){
      const ids=${JSON.stringify(Object.keys(TARGETS))};
      for (const i of ids) { const e=document.getElementById(i); if (e && e.classList.contains('show')) return i; }
      return '';
    })()`;

    let lastX = -1, lastY = -1, stuck = 0;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let step = 0; step < STEPS; step++) {
      const cur = await E(shownId);
      if (cur && !got[cur]) {
        // 等动画/打字稳定再拍
        await sleep(650);
        const rects = await E(`(function(){
          const root = document.getElementById('${cur}');
          const out = [];
          root.querySelectorAll('[id]').forEach(function(el){
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) return;
            out.push({ id: el.id, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
                       tag: el.tagName, cls: String(el.className || '') });
          });
          return JSON.stringify(out);
        })()`).then(JSON.parse);
        const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        const file = 'screen-' + cur + '.png';
        fs.writeFileSync(path.join(OUT, file), Buffer.from(png.result.data, 'base64'));
        const dynIds = (() => {
          try {
            const sc = require(path.join(PKG, 'screens.js'))[cur] || [];
            return sc.filter((i) => i.k !== 'btn' && i.id).map((i) => i.id);
          } catch (e) { return []; }
        })();
        bake[cur] = { img: 'pkg/ui3/' + file, w: 390, h: 844, rects, forced: false, textIds: dynIds, live: true };
        got[cur] = true;
        console.log('  ✓ 拍到', cur, rects.length, '控件');
        // 关掉
        const t = TARGETS[cur];
        if (t.close) { await E(t.close); }
        else if (t.dyn) {
          await E(`(function(){
            const root=document.getElementById('${cur}');
            const btn=root.querySelector('button');
            if (btn) { btn.click(); return 'clicked'; }
            return 'no-btn';
          })()`);
        }
        // 战斗自己会关，等它
        if (!t.close && !t.dyn) {
          for (let i = 0; i < 40; i++) {
            const still = await E(`(function(){const e=document.getElementById('${cur}');return !!(e&&e.classList.contains('show'))})()`);
            if (!still) break;
            await sleep(250);
          }
        }
        await sleep(300);
        continue;
      }

      // 还在面板里（对白/结算等）：先点掉
      const blocked = await E(`(function(){
        const d=document.getElementById('dialogOverlay');
        if (d && d.classList.contains('show')) { d.click(); return 'dialog'; }
        return '';
      })()`);
      if (blocked === 'dialog') { await sleep(220); continue; }

      const st = await E(`(function(){const s=Engine.state();return s?JSON.stringify({x:s.x,y:s.y,over:s.over}):''})()`);
      if (!st) break;
      const pos = JSON.parse(st);
      if (pos.over) { console.log('  · 这一局结束了'); break; }
      if (pos.x === lastX && pos.y === lastY) stuck++;
      lastX = pos.x; lastY = pos.y;
      const d = dirs[(Math.random() * 4) | 0];
      // 卡住就换方向（简单防抖：连续原地不动时随机跳一格方向）
      const r = await E(`__tm.act(${d[0]}, ${d[1]})`);
      if (step % 10 === 0) {
        const shownAll = await E(`JSON.stringify(Array.from(document.querySelectorAll('.overlay.show,.floor-card.show,.fc.show')).map(e=>e.id||e.className))`);
        console.log('  step', step, 'pos', pos.x + ',' + pos.y, 'act=>', r, 'shown', shownAll);
      }
      await sleep(stuck > 6 ? 420 : 240);
      if (stuck > 12) stuck = 0;
    }

    fs.writeFileSync(path.join(PKG, 'screen-bake.js'),
      '// auto-generated by tools/wxgame-bake.js / tools/wxgame-autoplay.js\n' +
      'module.exports = ' + JSON.stringify(bake, null, 1) + ';\n');
    console.log('[autoplay] 拍到', Object.keys(got).join(',') || '(无)', '→', path.relative(ROOT, OUT));
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
  }
})().catch((e) => { console.error('[autoplay] FAIL', e && e.message); process.exit(1); });
