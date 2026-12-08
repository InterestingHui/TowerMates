// 像素化验收 · H5 真页截图（2026-12-08）
// 用 CDP 开本地 index.html → 自动点「开始游戏」→「锈塔」→ 等棋盘 →
// 读 window.__tmRenderErrors + 截图存 tools/out/pixel-*.png
// 用法：node tools/pixel-shot.js [port]
// 依赖：本机 Chrome/Edge；服务器已在 <port> 起好（serve.js）
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const PORT = process.argv[2] || '8123';
const OUT = path.join(__dirname, 'out');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('! no chrome/edge'); process.exit(1); }

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  // CDP 端口
  const CDP = await new Promise((res) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const getJSON = (u) => new Promise((res, rej) => {
    http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-pixel-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--mute-audio',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile,
    '--window-size=420,900', 'about:blank',
  ], { stdio: 'ignore' });
  const kill = () => { try { chrome.kill(); } catch (e) {} };
  process.on('exit', kill);

  let list = null;
  for (let i = 0; i < 80 && !list; i++) {
    try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {}
    if (!list) await sleep(200);
  }
  if (!list) throw new Error('CDP not up');
  const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await new Promise((r) => ws.addEventListener('open', r));
  const send = (method, params) => new Promise((res) => {
    const i = ++id;
    pending.set(i, res);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const E = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      const d = r.result.exceptionDetails;
      throw new Error('page err: ' + String((d.exception && d.exception.description) || d.text).split('\n')[0]);
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 2, mobile: true });

  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
  await sleep(3000);

  // 点「开始游戏」→ 进选塔 → 点第一座塔 → 等棋盘
  const clickAt = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  // 找可见元素中心：要求 offsetParent 非空 + rect 在视口内 + 元素尺寸合理，
  // 从命中的多个里取「文本最短」的（避免点到大容器）
  const findAndClick = async (text) => {
    const r = await E(`(function(){
      const els = [...document.querySelectorAll('button,.hot,.btn,div,span,a')].filter(e => {
        const t = (e.textContent||'').trim();
        if (!t.includes(${JSON.stringify(text)})) return false;
        const b = e.getBoundingClientRect();
        if (b.width < 20 || b.height < 10) return false;
        if (b.width > window.innerWidth * 0.98 && t.length < 30) return false;  // 大容器
        return b.bottom > 0 && b.top < window.innerHeight && e.offsetParent !== null;
      });
      if (!els.length) return null;
      els.sort((a,b) => (a.textContent||'').length - (b.textContent||'').length);
      const b = els[0].getBoundingClientRect();
      return { x: b.x + b.width/2, y: b.y + b.height/2, tag: els[0].tagName, t: (els[0].textContent||'').trim().slice(0,20) };
    })()`);
    if (r) {
      console.log('  hit:', JSON.stringify(r));
      await clickAt(r.x, r.y);
    }
    return r;
  };
  const clicked = await findAndClick('开始游戏');
  console.log('开始游戏:', clicked ? 'clicked' : 'NOT FOUND');
  await sleep(2000);
  // 标题点击后可能弹出「立誓/序章」浮层：截图看一步
  const shotA = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'pixel-step1.png'), Buffer.from(shotA.result.data, 'base64'));
  const stateA = await E('(function(){ const s = window.Engine && Engine.state(); return s ? ("floor=" + s.floor) : "no state"; })()');
  console.log('state after title:', stateA);
  const tower = await findAndClick('从这里起');
  console.log('锈塔卡片:', tower ? 'clicked' : 'NOT FOUND');
  if (!tower) {
    // 兜底：点锈塔行按钮本体（页面顶部第一张卡）
    const b = await E(`(function(){
      const btn = [...document.querySelectorAll('button')].find(e => (e.textContent||'').includes('锈塔') && (e.textContent||'').includes('第一课'));
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      return { x: r.x + r.width/2, y: r.y + r.height/2 };
    })()`);
    if (b) await clickAt(b.x, b.y);
  }
  await sleep(2600);
  // 誓约页：点「不立誓」（或第一张誓约卡）
  const vow = await findAndClick('不立誓');
  console.log('不立誓:', vow ? 'clicked' : 'NOT FOUND');
  await sleep(3000);
  // 序章 CG 可能出现：点「跳过」关掉它（出现才点）
  const skip = await findAndClick('跳过');
  console.log('跳过:', skip ? 'clicked' : '(no intro)');
  await sleep(1200);
  // 对白框 ▼ 继续：点几次把开场对白点完
  for (let i = 0; i < 4; i++) {
    const dlg = await E(`(function(){
      const el = [...document.querySelectorAll('div,span,p')].find(e => {
        const t = (e.textContent||'').trim();
        return (t === '▼' || t === '›' || t === '»') && e.offsetParent;
      });
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: b.x + b.width/2, y: b.y + b.height/2 };
    })()`);
    if (!dlg) break;
    await clickAt(dlg.x, dlg.y);
    await sleep(700);
  }
  // 教学浮层「知道了」：出现就点
  const know = await findAndClick('知道了');
  console.log('教学浮层:', know ? 'dismissed' : '(none)');
  await sleep(1000);
  const shotB = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'pixel-step2.png'), Buffer.from(shotB.result.data, 'base64'));
  const stateB = await E('(function(){ const s = window.Engine && Engine.state(); return s ? ("floor=" + s.floor) : "no state"; })()');
  console.log('state after tower:', stateB);
  // 若还没进塔（可能在立誓页），截一张当前页面判断
  const errs = await E('(window.__tmRenderErrors || []).map(e => e.msg).join(" | ") || "(no render errors)"');
  console.log('renderErrors:', errs);

  // 截图
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(shot.result.data, 'base64');
  fs.writeFileSync(path.join(OUT, 'pixel-board.png'), buf);
  console.log('saved tools/out/pixel-board.png', (buf.length / 1024).toFixed(0) + 'KB');
  kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
