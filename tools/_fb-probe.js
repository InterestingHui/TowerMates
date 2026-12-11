// 临时探针（2026-12-11 反馈审计落地验收）：验「禁用控件回执 / 连续寻路剩余 / 存档点」。
// 用法：node tools/_fb-probe.js [port]（服务器已在 <port> 起好，tools/serve.js）
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const PORT = process.argv[2] || '8124';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('! no chrome'); process.exit(1); }

const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

(async () => {
  const CDP = await new Promise((res) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-fb-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--window-size=' + (process.env.W || '430') + ',900', 'about:blank',
  ], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(150);
    try {
      const list = await getJSON(`http://127.0.0.1:${CDP}/json/list`);
      target = list.find((t) => t.type === 'page');
    } catch (e) { /* 端口还没起 */ }
  }
  if (!target) { console.log('! no target'); chrome.kill(); process.exit(1); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const pend = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  };
  const send = (method, params) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const evalJS = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) return { err: JSON.stringify(r.result.exceptionDetails.exception) };
    return r.result && r.result.result ? r.result.result.value : null;
  };

  const fails = [];
  const ok = (cond, msg, extra) => { if (!cond) fails.push(msg + (extra ? ' :: ' + extra : '')); console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg + (extra ? '  [' + extra + ']' : '')); };

  try {
    await send('Page.enable');
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html?dev=1#demo=3,8,5` });
    await sleep(3500);

    // ---------- 1) 首屏就绪态已摘（booting 不能永远挂着） ----------
    const boot = await evalJS(`({ has: document.body.classList.contains('booting'), savedCss: !!Array.from(document.styleSheets).find(s => s.href && /style\\.css/.test(s.href)) })`);
    ok(boot && boot.has === false, '首屏 booting 已摘（按钮恢复可点）', JSON.stringify(boot));

    // ---------- 2) 商店灰卡：抖 + 顶栏一句话 + 金币一分不动 ----------
    await evalJS(`(() => {
      const s = window.Engine.state(); s.gold = 0; window.Engine.save();
      window.__tm.openShop();
    })()`);
    await sleep(400);
    const shop = await evalJS(`(() => {
      const card = document.querySelector('#shopList .si-buy[aria-disabled="true"]');
      if (!card) return { none: true, html: (document.querySelector('#shopList')||{}).innerHTML ? document.querySelector('#shopList').innerHTML.slice(0,300) : 'no list' };
      const g0 = window.Engine.state().gold;
      card.click();
      const pill = document.getElementById('warnPill');
      return {
        deny: card.classList.contains('deny'),
        pill: pill.classList.contains('show'),
        text: pill.textContent,
        goldSame: window.Engine.state().gold === g0,
        bought: document.querySelectorAll('#shopList .si-buy[aria-disabled="true"]').length,
      };
    })()`);
    ok(shop && !shop.none && shop.deny, '买不起的货点一下会抖（.deny）', JSON.stringify(shop && shop.none ? shop : ''));
    ok(shop && shop.pill && /还差/.test(shop.text || ''), '顶栏说清「还差多少」', shop && shop.text);
    ok(shop && shop.goldSame, '金币一分未动（灰卡没有偷偷成交）');
    const sh = await send('Page.captureScreenshot', { format: 'png' });
    if (sh && sh.result && sh.result.data) fs.writeFileSync(path.join(__dirname, 'out', 'fb-shop.png'), Buffer.from(sh.result.data, 'base64'));

    // ---------- 3) 图鉴灰卡：抖 + 「还没遇见」 ----------
    await evalJS(`(() => {
      const s = window.Engine.state(); if (s) { s.flags.codex = true; window.Engine.save(); }
      document.getElementById('warnPill').classList.remove('show');
      window.__tm.openCodex();
    })()`);
    await sleep(300);
    const codex = await evalJS(`(() => {
      const card = document.querySelector('#codexList .cx-char.off');
      if (!card) return { none: true };
      card.click();
      const pill = document.getElementById('warnPill');
      return { deny: card.classList.contains('deny'), pill: pill.classList.contains('show'), text: pill.textContent };
    })()`);
    ok(codex && !codex.none && codex.deny, '未遇见的人物点一下会抖', JSON.stringify(codex && codex.none ? codex : ''));
    ok(codex && codex.pill && /还没遇见/.test(codex.text || ''), '顶栏说清「还没遇见」', codex && codex.text);
    const cx = await send('Page.captureScreenshot', { format: 'png' });
    if (cx && cx.result && cx.result.data) fs.writeFileSync(path.join(__dirname, 'out', 'fb-codex.png'), Buffer.from(cx.result.data, 'base64'));

    // ---------- 4) 存档点：落盘后 body.saved 亮一下 ----------
    await sleep(1400);   // 越过 1.2s 节流窗
    const dot = await evalJS(`(async () => {
      document.body.classList.remove('saved');
      window.Engine.save();
      await new Promise(r => setTimeout(r, 60));
      return { on: document.body.classList.contains('saved'), state: !!window.Engine.state() };
    })()`);
    ok(dot && dot.on === true, '落盘成功后 body.saved 亮起（顶栏那颗点）', JSON.stringify(dot));

    // ---------- 5) 连续寻路：还剩几场挂在按钮上 ----------
    const chain = await evalJS(`(async () => {
      document.getElementById('shopClose').click();            // 走真实出口，shopOpen 标志才会落
      document.getElementById('codexOverlay').classList.remove('show');
      document.getElementById('warnPill').classList.remove('show');
      const s = window.Engine.state();
      if (!s) return { noState: true };
      s.gold = 300; window.Engine.save();
      // 找一只可达的怪：用引擎的 pathChain 扫棋盘
      const map = s.maps[s.floor];
      const diag = { at: [s.x, s.y], floor: s.floor, mons: 0, reach: 0, sample: [] };
      let target = null;
      for (let y = 0; y < map.length; y++) {
        for (let x = 0; x < map[y].length; x++) {
          const ch = map[y][x];
          if (ch === '#' || ch === 'M' || ch === '&' || ch === '!') continue;
          const p = window.Engine.pathChain(x, y);
          if (!p || !p.length) continue;
          const tag = window.__tm.chainTagOf(x, y);
          diag.reach++;
          // 取路上场次最多的那一格：走路窗口足够长，note 才挂得住
          const n = (String(tag || '').match(/(\d+)\s*场/) || [])[1] || 0;
          if (!target || Number(n) > target.n) { target = { x, y, n: Number(n), len: p.length, tag: tag }; }
          if (diag.sample.length < 4) diag.sample.push([x, y, p.length, tag]);
        }
      }
      if (!target) return { none: true, diag };
      if (!target) return { none: true };
      window.__tm.clickMove(target.x, target.y);
      await new Promise(r => setTimeout(r, 320));
      const note = document.querySelector('#walkStop .ws-note');
      return { target, walking: window.__tm.walking(), note: note ? note.textContent : '(no node)', hidden: note ? note.hidden : null };
    })()`);
    ok(chain && !chain.none && /剩\s*\d+\s*场/.test(chain.note || ''), '行走按钮上挂着「还剩几场」', JSON.stringify(chain));

    // ---------- 截图 ----------
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot && shot.result && shot.result.data) {
      fs.writeFileSync(path.join(__dirname, 'out', 'fb-probe' + (process.env.W ? '-' + process.env.W : '') + '.png'), Buffer.from(shot.result.data, 'base64'));
      console.log('  saved tools/out/fb-probe.png');
    }
  } catch (e) {
    fails.push('probe: ' + e.message);
    console.log('! probe error: ' + e.message);
  } finally {
    try { ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e2) {}
  }
  console.log(fails.length ? `\n✗ ${fails.length} 项失败` : '\n✓ 全部通过');
  process.exit(fails.length ? 1 : 0);
})();
