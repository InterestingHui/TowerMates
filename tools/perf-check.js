// 帧耗时量具：把 Renderer.drawSafe 包一层计时，跑几秒，报 p50 / p95 / 最慢，以及该层实体数。
//
// 为什么要它：性能这件事不量化就只能凭感觉——「好像快了点」不算结论，也没法回滚判断。
// 这里量的是**纯绘制**耗时（rAF 的空转不算），并在同一层、同一分辨率下对比改前改后。
//
// 用法：node tools/perf-check.js [--floor=<自动挑最挤的一层>] [--ms=3000] [--width=390] [--json]
// 退出码 0 总是（它是量具不是闸门）；--json 输出机器可读的一行，便于前后对比。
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
if (!CHROME) { console.log('! 没找到 Chrome/Edge，跳过'); process.exit(0); }

const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};
const FLOOR = arg('floor', '');
const MS = Number(arg('ms', 3000));
const WIDTH = Number(arg('width', 390));
const DPR = Number(arg('dpr', 1));
const SHOT = arg('shot', '');
const JSON_OUT = process.argv.indexOf('--json') >= 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

(async () => {
  const WEB = await freePort();
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tm-perf-'));
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.js'), String(WEB), ROOT], { cwd: ROOT, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--disable-extensions',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--window-size=' + WIDTH + ',844', 'about:blank'], { stdio: 'ignore' });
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
        throw new Error(String((d.exception && d.exception.description) || d.text).split('\n')[0]);
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    if (DPR > 1) {
      // 真机是 2–3 倍像素密度：画布像素数按 dpr² 涨，才是手机上真正的成本
      await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 844, deviceScaleFactor: DPR, mobile: true });
    }
    await send('Page.navigate', { url: 'http://127.0.0.1:' + WEB + '/index.html?dev=1#demo=0,1,1' });
    let ok = false;
    for (let i = 0; i < 20 && !ok; i++) { await sleep(400); ok = await E('!!(window.Engine && Engine.state())').catch(() => false); }
    if (!ok) throw new Error('没进局面（#demo 没生效）');

    // 挑最挤的一层：非墙格最多 = 实体/装饰最多
    const target = FLOOR !== '' ? Number(FLOOR) : await E(`(()=>{
      let best = 0, bestN = -1;
      GAME_DATA.floors.forEach((f, i) => {
        let n = 0;
        f.map.forEach((row) => { for (const ch of row) if (ch !== '#' && ch !== 'x') n++; });
        if (n > bestN) { bestN = n; best = i; }
      });
      return best;
    })()`);
    await E('Engine.devJump(' + target + ')');
    await sleep(700);
    const meta = JSON.parse(await E(`(()=>{
      const s = Engine.state(); const m = s.maps[s.floor];
      let cells = 0, ents = 0;
      for (let y = 0; y < m.length; y++) for (let x = 0; x < m[y].length; x++) {
        const ch = m[y][x];
        if (ch !== '#' && ch !== 'x') { cells++; if (GAME_DATA.monsters[ch] || GAME_DATA.items[ch] || ch === '&') ents++; }
      }
      return JSON.stringify({ floor: s.floor, cells: cells, ents: ents, tile: Renderer.__tile ? Renderer.__tile() : null });
    })()`));

    // 包一层计时（steady：稳定态；cold：换层后的第一帧 = 静态层重画，玩家最可能感到的卡顿）
    await E(`(()=>{
      window.__perf = { t: [], cold: [] };
      window.__cold = false;
      if (!window.__perfWrapped) {
        const orig = Renderer.drawSafe;
        Renderer.drawSafe = function (s) {
          const t0 = performance.now();
          const r = orig.call(Renderer, s);
          const dt = performance.now() - t0;
          if (window.__cold) { window.__perf.cold.push(dt); window.__cold = false; }
          else window.__perf.t.push(dt);
          return r;
        };
        window.__perfWrapped = true;
      }
      window.__perf.t = []; window.__perf.cold = [];
      return 1;
    })()`);
    await sleep(MS);
    const t = JSON.parse(await E('JSON.stringify(window.__perf.t)'));
    if (!t.length) throw new Error('没采到样本（主循环没在画？）');
    // 换层 8 次：每次都量「新层第一帧」
    for (let i = 0; i < 8; i++) {
      const f = (target + i * 5) % (await E('GAME_DATA.floors.length'));
      await E('window.__cold = true; Engine.devJump(' + f + ')');
      await sleep(220);
    }
    const cold = JSON.parse(await E('JSON.stringify(window.__perf.cold)'));
    if (SHOT) {
      await E('Engine.devJump(' + target + ')');
      await sleep(900);
      const cap = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(SHOT, Buffer.from(cap.result.data, 'base64'));
      console.log('已存图 ' + SHOT);
    }
    t.sort((a, b) => a - b);
    const pick = (p) => t[Math.min(t.length - 1, Math.floor(t.length * p))];
    const avg = t.reduce((a, b) => a + b, 0) / t.length;
    cold.sort((a, b) => a - b);
    const coldPick = (p) => (cold.length ? cold[Math.min(cold.length - 1, Math.floor(cold.length * p))] : 0);
    const out = {
      floor: meta.floor, cells: meta.cells, ents: meta.ents, width: WIDTH, dpr: DPR,
      frames: t.length, avg: +avg.toFixed(2), p50: +pick(0.5).toFixed(2), p95: +pick(0.95).toFixed(2), max: +t[t.length - 1].toFixed(2),
      coldN: cold.length, coldP50: +coldPick(0.5).toFixed(2), coldMax: +(cold.length ? cold[cold.length - 1] : 0).toFixed(2),
    };
    if (JSON_OUT) console.log(JSON.stringify(out));
    else {
      console.log(`第 ${out.floor} 层（${out.cells} 格 / ${out.ents} 个实体）· ${out.frames} 帧 · 屏宽 ${WIDTH} dpr ${DPR}`);
      console.log(`稳定态 avg ${out.avg}ms · p50 ${out.p50}ms · p95 ${out.p95}ms · max ${out.max}ms`);
      console.log(`换层首帧（${out.coldN} 次） p50 ${out.coldP50}ms · max ${out.coldMax}ms`);
      console.log(out.p95 < 8 && out.coldMax < 33 ? '✓ 稳定态与换层都在预算内（16.7 / 33ms）' : '! 有超出预算的帧，掉帧风险');
    }
  } catch (err) {
    console.log('! 帧耗时量具没跑完：' + (err && err.message || err));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  }
  process.exit(process.exitCode || 0);
})();
