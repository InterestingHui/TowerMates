// 临时量具（12-12 20:2x）：直跳某座塔的某层，截图看「地纹」在真实棋盘上的样子。
// 用法：node tools/_tower-shot.js <port> <floorIndex> <outName> [waitMs]
// 只为看一眼，不进任何闸门；看完即删。
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const PORT = process.argv[2] || '8123';
const FI = Number(process.argv[3] || 13);
const NAME = process.argv[4] || ('fi' + FI);
const WAIT = Number(process.argv[5] || 1400);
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
  const CDP = await new Promise((res) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const getJSON = (u) => new Promise((res, rej) => {
    http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-tshot-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--mute-audio',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile,
    '--window-size=430,900', 'about:blank',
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
    pending.set(i, (m) => res(m.result || m.error));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const E = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    return r && r.result ? r.result.value : null;
  };

  await send('Page.enable', {});
  await send('Runtime.enable', {});
  await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 900, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
  await sleep(2500);

  // 开始游戏 → 锈塔 → 开场白跳过
  await E(`(function(){var b=document.getElementById('btnNew'); if(b) b.click(); return 1;})()`);
  await sleep(900);
  await E(`(function(){ return window.__tm && window.__tm.pickTower ? window.__tm.pickTower('rust') : 0; })()`);
  await sleep(900);
  await E(`(function(){ var b=document.querySelector('#vowOverlay [data-vow]')||document.querySelector('#vowOverlay .vow-none')||document.getElementById('btnSkip'); if(b){b.click();return 'vow';} return 'none'; })()`);
  await sleep(700);
  await E(`(function(){ var b=document.querySelector('.tut-go')||document.getElementById('btnSkip')||document.getElementById('btnSkipTut'); if(b){b.click();return 1;} var all=document.querySelectorAll('button'); for(var i=0;i<all.length;i++){ if(/知道了|开始走|跳过/.test(all[i].textContent)){all[i].click();return 2;} } return 0; })()`);
  await sleep(600);

  const st = await E(`(function(){ var s=window.Engine&&Engine.state(); return s? s.flags.tower+'/'+s.floor : 'nostate'; })()`);
  console.log('state:', st);

  await E(`(function(){ Engine.devJump(${FI}); window.__tm.enterFloor(false); return 1; })()`);
  await sleep(WAIT);
  // 换塔会播 t('towerXxx') 那几句——连点「跳过」把它们清掉，否则拍到的是大图不是棋盘
  for (let i = 0; i < 12; i++) {
    const done = await E(`(function(){ var o=document.getElementById('dialogOverlay');
      if(!o || !o.classList.contains('show')) return 1;
      var s=document.getElementById('dlgSkip'); if(s) s.click(); else { var b=document.getElementById('dlgBox'); if(b) b.click(); }
      return 0; })()`);
    await sleep(450);
    if (done) break;
  }
  await sleep(400);
  // 教学浮层（换塔会再弹一次「怎么走」）
  await E(`(function(){ var all=document.querySelectorAll('button'); for(var i=0;i<all.length;i++){ if(/知道了|开始走/.test(all[i].textContent)){all[i].click();} } return 1; })()`);
  await sleep(500);
  await E(`(function(){ window.__tm.redraw(); return 1; })()`);
  await sleep(300);

  const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const file = path.join(OUT, NAME + '.png');
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  console.log('saved', file);

  kill();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
