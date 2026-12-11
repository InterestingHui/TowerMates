// 临时：钥匙图标验收截图（2026-12-11 用户「红钥匙图标还是没变」）。
// 在棋盘上摆一把黄钥匙 + 一把红钥匙，redraw 后截图到 tools/out/key-icons.png。
// 用法：node tools/_key-shot.js [port]（服务器已起）
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const PORT = process.argv[2] || '8125';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

(async () => {
  const CDP = await new Promise((res) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-key-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--window-size=430,900', 'about:blank',
  ], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(150);
    try { target = (await getJSON(`http://127.0.0.1:${CDP}/json/list`)).find((t) => t.type === 'page'); } catch (e) {}
  }
  if (!target) { console.log('! no target'); chrome.kill(); process.exit(1); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const pend = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  const evalJS = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) return { err: JSON.stringify(r.result.exceptionDetails.exception) };
    return r.result && r.result.result ? r.result.result.value : null;
  };

  try {
    await send('Page.enable');
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html?dev=1#demo=3,8,5` });
    await sleep(3500);
    const placed = await evalJS(`(() => {
      const s = window.Engine.state(); if (!s) return { noState: true };
      const map = s.maps[s.floor];
      // 找两格空地摆钥匙（避开主角脚下与已有道具）
      const spots = [];
      for (let y = 0; y < map.length && spots.length < 2; y++) {
        for (let x = 0; x < map[y].length && spots.length < 2; x++) {
          if (map[y][x] !== '.') continue;
          if (Math.abs(x - s.x) + Math.abs(y - s.y) < 2) continue;
          spots.push([x, y]);
        }
      }
      if (spots.length < 2) return { few: spots.length };
      map[spots[0][1]][spots[0][0]] = 'k';
      map[spots[1][1]][spots[1][0]] = 'L';
      window.__tm.redraw();
      return { spots: spots, floor: s.floor };
    })()`);
    console.log('placed:', JSON.stringify(placed));
    await sleep(400);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot && shot.result && shot.result.data) {
      fs.writeFileSync(path.join(__dirname, 'out', 'key-icons.png'), Buffer.from(shot.result.data, 'base64'));
      console.log('saved tools/out/key-icons.png');
    }
    // 局部放大 4×：30px 格上的钥匙细节，整屏图看不出来
    const box = await evalJS(`(() => { const c = document.getElementById('game'); const r = c.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
    if (box && box.w) {
      const crop = await send('Page.captureScreenshot', { format: 'png', clip: { x: box.x - 2, y: box.y - 2, width: Math.min(190, box.w), height: Math.min(150, box.h), scale: 4 } });
      if (crop && crop.result && crop.result.data) {
        fs.writeFileSync(path.join(__dirname, 'out', 'key-icons-zoom.png'), Buffer.from(crop.result.data, 'base64'));
        console.log('saved tools/out/key-icons-zoom.png');
      }
    }
  } catch (e) {
    console.log('! ' + e.message);
  } finally {
    try { ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
  process.exit(0);
})();
