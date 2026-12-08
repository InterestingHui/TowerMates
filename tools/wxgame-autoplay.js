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

    // 开一局：**先清档再重载**。之前直接 clear 后点开局，内存里还挂着上一局的 state，
    // 塔门浮层会被「不是新局」的分支重新挂上 show，人就一步也走不动（卡了半天的真凶）。
    const nav = async () => {
      await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') });
      await sleep(4200);
    };
    await E('localStorage.clear()');
    await nav();
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) {
      await sleep(200);
      ok = await E('!!(window.__tm && window.__tm.act)').catch(() => false);
    }
    if (!ok) throw new Error('H5 没起来');

    await E(`(function(){ const b=document.getElementById('btnNew'); if(b) b.click(); return 'title'; })()`);
    await sleep(700);
    await E(`(function(){ const c=document.querySelector('.tw-card[data-id="rust"]'); if(c) c.click(); return 'tower'; })()`);
    await sleep(700);
    await E(`(function(){
      const cards = Array.from(document.querySelectorAll('#vowCards .vow-card'));
      const c = cards.find((x) => !/locked|shelf/.test(x.className)) || cards[0];
      if (c) c.click();
      return c ? 'vow:' + c.dataset.vow : 'no-vow';
    })()`);
    await sleep(1800);

    const got = {};
    const bake = (() => { try { return require(path.join(PKG, 'screen-bake.js')); } catch (e) { return {}; } })();
    const shownId = `(function(){
      const ids=${JSON.stringify(Object.keys(TARGETS))};
      for (const i of ids) { const e=document.getElementById(i); if (e && e.classList.contains('show')) return i; }
      return '';
    })()`;

    // 走路不用随机步进，直接「点目标格」——H5 的 clickMove 就是玩家的那套寻路：
    // 点怪会走过去开打，点事件格会触发事件，点到门上会开塔门。
    // 选目标要用「能不能走到」来筛：之前只按曼哈顿距离挑最近的怪，结果那只在墙后面，
    // clickMove 一次也没动，循环就在原地打转。这里用地图字符做一遍 BFS（'#'/'!' 是墙）。
    const plan = `(function(){
      const s = Engine.state(); if (!s) return 'nostate';
      const rows = GAME_DATA.floors[s.floor].map;
      const H = rows.length, W = rows[0].length;
      const wall = (ch) => ch === '#' || ch === '!';
      const seen = new Set([s.y * W + s.x]);
      const q = [[s.x, s.y, 0]];
      const goals = { mon: [], ev: [], gate: [] };
      while (q.length) {
        const [x, y, d] = q.shift();
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const id = ny * W + nx;
          if (seen.has(id)) continue;
          const ch = rows[ny][nx];
          if (wall(ch)) continue;
          seen.add(id);
          if (GAME_DATA.monsters[ch]) { goals.mon.push([nx, ny, d + 1]); continue; }  // 怪格停住，不再往外扩
          if (ch === '?' || ch === '!') goals.ev.push([nx, ny, d + 1]);
          if (ch === 'G') goals.gate.push([nx, ny, d + 1]);
          q.push([nx, ny, d + 1]);
        }
      }
      const order = ${JSON.stringify(arg('order', 'mon,ev,gate').split(','))};
      for (const k of order) {
        const best = goals[k].sort((a, b) => a[2] - b[2])[0];
        if (!best) continue;
        if (k === 'mon' && best[2] === 1) {
          // 贴脸了：clickMove 走不进怪格，得直接开打
          const dx = best[0] - s.x, dy = best[1] - s.y;
          __tm.resolveBattle(dx, dy);
          return 'atk:' + dx + ',' + dy;
        }
        __tm.clickMove(best[0], best[1]);
        return k + ':' + best[0] + ',' + best[1] + ' d' + best[2];
      }
      return 'nothing';
    })()`;

    for (let step = 0; step < STEPS; step++) {
      const cur = await E(shownId);
      if (cur && !got[cur]) {
        await sleep(700);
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
        let dynIds = [];
        try {
          const sc = require(path.join(PKG, 'screens.js'))[cur] || [];
          dynIds = sc.filter((i) => i.k !== 'btn' && i.id).map((i) => i.id);
        } catch (e) {}
        bake[cur] = { img: 'pkg/ui3/' + file, w: 390, h: 844, rects, forced: false, textIds: dynIds, live: true };
        got[cur] = true;
        console.log('  ✓ 拍到', cur, rects.length, '控件');
        const t = TARGETS[cur];
        if (t.close) await E(t.close);
        else if (t.dyn) {
          await E(`(function(){ const root=document.getElementById('${cur}'); const b=root.querySelector('button'); if (b) b.click(); return 'x'; })()`);
        }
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

      // 对白挡着就点掉。判据直接用 typingInfo（权威），别再靠 DOM 类名猜——
      // 之前那一版 handle 分支拿到异常字符串也算「真」，于是每轮都 continue，一步没动。
      const typing = await E('window.__tm && __tm.typingInfo() ? 1 : 0');
      if (typing === 1) {
        await E(`(function(){ const d=document.getElementById('dialogOverlay'); if (d) d.click(); return 'd'; })()`);
        await sleep(380);
        continue;
      }

      const act = await E(plan);
      if (step % 6 === 0) console.log('  step', step, act, await E(`JSON.stringify((function(){const s=Engine.state();return s?[s.x,s.y]:null})())`));
      if (act === 'nothing' || act === 'nostate') break;
      await sleep(900);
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
