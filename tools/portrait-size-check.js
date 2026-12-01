// 立绘尺寸量具：同一个人、不同句数的对白，立绘应当一样大。
// 用法：node tools/portrait-size-check.js
// 输出每个 (角色 × 句数 × 画面内/全屏) 的 .pt 盒子像素尺寸；同角色同场景下不一致就退出码 1。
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

// 在页面里临时搭一条对白：句数可变，其余与真实对白同构
const FAKE = (who, lines, inmap) => `(()=>{
  const ov = document.querySelector('.overlay.dialog');
  ov.classList.add('show');
  ov.classList.toggle('inmap', ${inmap ? 'true' : 'false'});
  const pt = document.getElementById('dlgPortrait');
  pt.innerHTML = Portraits.render('${who}', 'calm');
  const text = document.getElementById('dlgText');
  text.textContent = ${JSON.stringify(lines)};
  document.getElementById('dlgWho').textContent = '${who}';
  return 1;
})()`;

const MEASURE = `(()=>{const pt=document.querySelector('#dlgPortrait .pt');const box=document.querySelector('#dlgBox')||document.querySelector('.dlg-box');
  const r=pt.getBoundingClientRect();const b=box.getBoundingClientRect();
  return JSON.stringify({w:+r.width.toFixed(1),h:+r.height.toFixed(1),boxH:+b.height.toFixed(1),overflowTop:+(b.top-r.top).toFixed(1)})})()`;

(async () => {
  const WEB = await freePort();
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tm-ptsize-'));
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.js'), String(WEB), ROOT], { cwd: ROOT, stdio: 'ignore' });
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
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        throw new Error(String((d.exception && (d.exception.description || d.exception.value)) || d.text).split('\n')[0]);
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: 'http://127.0.0.1:' + WEB + '/index.html?dev=1' });
    let booted = false;
    for (let i = 0; i < 30 && !booted; i++) {
      await sleep(400);
      booted = await E('typeof GAME_DATA !== "undefined" && !!window.Portraits && !!document.getElementById("dlgPortrait")').catch(() => false);
    }
    if (!booted) throw new Error('没进游戏');
    await E('Engine.newGame({})');
    await E('document.querySelectorAll(".overlay.show").forEach(e=>e.classList.remove("show"))');
    await sleep(400);

    const CASES = [
      ['老者', '一句。', false],
      ['老者', '两句话。把话说长一点，让它折到第二行上去看看盒子的高度会不会跟着变。', false],
      ['老者', '四句话。第一句写得长一些，让文字折行；第二句再长一点，逼出第三行；第三句接着写，直到盒子的高度明显撑开；最后一句收个尾，看立绘会不会跟着一起变大。', false],
      ['薇洛', '一句。', false],
      ['薇洛', '四句话。第一句写得长一些，让文字折行；第二句再长一点，逼出第三行；第三句接着写，直到盒子的高度明显撑开；最后一句收个尾，看立绘会不会跟着一起变大。', false],
      ['薇洛', '一句。', true],
      ['薇洛', '四句话。第一句写得长一些，让文字折行；第二句再长一点，逼出第三行；第三句接着写，直到盒子的高度明显撑开；最后一句收个尾，看立绘会不会跟着一起变大。', true],
    ];
    const out = {};
    let bad = 0;
    for (const [who, lines, inmap] of CASES) {
      await E(FAKE(who, lines, inmap));
      await sleep(120);
      const m = JSON.parse(await E(MEASURE));
      const n = (lines.match(/。/g) || []).length;
      const tag = who + ' ' + (inmap ? '画面内' : '全屏') + ' ' + n + '句';
      console.log(tag + ' → ' + m.w + '×' + m.h + '（框高 ' + m.boxH + '，上沿溢出 ' + m.overflowTop + '）');
      out[tag] = m;
      if (m.overflowTop > 1) { console.log('    ! 立绘超出对话框上沿 ' + m.overflowTop + 'px'); bad++; }
    }
    // 一致性：同一角色、同一场景下，各句数的宽高必须相同
    const groups = {};
    for (const [tag, m] of Object.entries(out)) {
      const k = tag.split(' ')[0] + '|' + tag.split(' ')[1];
      (groups[k] = groups[k] || []).push([tag, m]);
    }
    for (const k of Object.keys(groups)) {
      const g = groups[k];
      const w0 = g[0][1].w, h0 = g[0][1].h;
      for (const [tag, m] of g) {
        if (Math.abs(m.w - w0) > 0.6 || Math.abs(m.h - h0) > 0.6) {
          console.log('    ✗ ' + k + ' 尺寸不一致：' + g[0][0] + ' ' + w0 + '×' + h0 + ' vs ' + tag + ' ' + m.w + '×' + m.h);
          bad++;
        }
      }
    }
    console.log(bad ? '✗ ' + bad + ' 处问题' : '✓ 立绘尺寸稳定、无溢出');
    // --shot：留一张实拍，肉眼过一遍「人是不是真在框里」
    if (process.argv.includes('--shot')) {
      await E(FAKE('老者', '碰之前先掂量，掂量不清就绕——第四层摊上有面镜子。照一眼，怪的血、攻、防，全写着。', false));
      await sleep(600);
      const r = await send('Page.captureScreenshot', { format: 'png' });
      const f = path.join(ROOT, 'tools/art-test', 'dialogue-portrait.png');
      fs.writeFileSync(f, Buffer.from(r.result.data, 'base64'));
      console.log('截图：' + f);
    }
    process.exitCode = bad ? 1 : 0;
  } catch (e) {
    console.log('! ' + (e && e.message || e));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  }
  process.exit(process.exitCode || 0);
})();
