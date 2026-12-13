// 临时探针（2026-12-13）：塔门（矮塔第 1 层的 `n`）误触不再当场退塔。
// 跑法：先 node tools/serve.js 8123 . ，再 node tools/_door-probe.js 8123
// 断言：①踩门只弹确认、人不动、进度不动 ②取消＝原地 ③确认＝回塔群 ④重进从门厅重来
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const PORT = process.argv[2] || '8123';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('! no chrome/edge'); process.exit(1); }

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('✓ ' + m); } else { fail++; console.log('✗ ' + m); } };

(async () => {
  const CDP = await new Promise((res) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const getJSON = (u) => new Promise((res, rej) => {
    http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-doorprobe-'));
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
    if (r && r.exceptionDetails) console.log('! js error:', JSON.stringify(r.exceptionDetails.text || r.exceptionDetails));
    return r && r.result ? r.result.value : null;
  };

  await send('Page.enable', {});
  await send('Runtime.enable', {});
  await send('Network.enable', {});
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 900, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
  await sleep(2500);
  console.log('act 源码含 towerDoor：', await E(`String(window.__tm.act).indexOf('towerDoor') >= 0`));

  await E(`(function(){var b=document.getElementById('btnNew'); if(b) b.click(); return 1;})()`);
  await sleep(900);
  await E(`(function(){ return window.__tm && window.__tm.pickTower ? window.__tm.pickTower('rust') : 0; })()`);
  await sleep(900);
  await E(`(function(){ var b=document.querySelector('#vowOverlay [data-vow]')||document.querySelector('#vowOverlay .vow-none')||document.getElementById('btnSkip'); if(b){b.click();return 'vow';} return 'none'; })()`);
  await sleep(700);
  await E(`(function(){ var b=document.querySelector('.tut-go')||document.getElementById('btnSkip')||document.getElementById('btnSkipTut'); if(b){b.click();return 1;} var all=document.querySelectorAll('button'); for(var i=0;i<all.length;i++){ if(/知道了|开始走|跳过/.test(all[i].textContent)){all[i].click();return 2;} } return 0; })()`);
  await sleep(600);

  // 序章对白：连点「跳过」直到真的收起来（否则 act 全被 advanceDialog 吃掉）
  for (let i = 0; i < 30; i++) {
    const done = await E(`(function(){ var o=document.getElementById('dialogOverlay');
      if (!o || !o.classList.contains('show')) return 1;
      var s=document.getElementById('dlgSkip'); if (s) { s.click(); return 0; }
      var b=document.getElementById('dlgBox'); if (b) { b.click(); return 0; }
      return 2; })()`);
    await sleep(350);
    if (done === 1) break;
  }
  await sleep(400);

  // 站在门砖的邻居上，朝门走
  const setup = await E(`(function(){
    var s = Engine.state();
    var m = s.maps[s.floor];
    var nx = -1, ny = -1;
    for (var y = 0; y < m.length && nx < 0; y++) for (var x = 0; x < m[y].length; x++) if (m[y][x] === 'n') { nx = x; ny = y; break; }
    if (nx < 0) return 'nodoor';
    var dirs = [[0,-1],[-1,0],[1,0],[0,1]];
    for (var i = 0; i < dirs.length; i++) {
      var ax = nx + dirs[i][0], ay = ny + dirs[i][1];
      if (m[ay] && m[ay][ax] === '.') {
        s.x = ax; s.y = ay;
        return JSON.stringify({ door: [nx, ny], at: [ax, ay], d: [-dirs[i][0], -dirs[i][1]] });
      }
    }
    return 'noway';
  })()`);
  console.log('setup:', setup);
  const cfg = JSON.parse(setup);
  const [ddx, ddy] = cfg.d;

  // 记号：金币 +7，确认后要还在
  await E(`(function(){ Engine.state().gold += 7; Engine.save(); return 1; })()`);
  const g0 = await E(`Engine.state().gold`);
  const p0 = await E(`Engine.state().x + ',' + Engine.state().y + ',' + Engine.state().floor`);

  // ①踩门
  const diag = await E(`JSON.stringify(Engine.tryMove(${ddx}, ${ddy}))`);
  console.log('tryMove →', diag);
  const diag2 = await E(`JSON.stringify({ busy: window.__tm.busyState(), dialog: document.getElementById('dialogOverlay').className, tower: document.getElementById('towerOverlay').className, shop: document.getElementById('shopOverlay').className })`);
  console.log('diag2:', diag2);
  await E(`(function(){ window.__tm.act(${ddx}, ${ddy}); return 1; })()`);
  await sleep(400);
  const shown = await E(`document.getElementById('resetConfirmOverlay').classList.contains('show')`);
  ok(shown === true, '踩上塔门：弹确认框（不直接退塔）');
  try {
    fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(__dirname, 'out', 'door-confirm.png'), Buffer.from(shot.data, 'base64'));
  } catch (e) {}
  const title = await E(`document.querySelector('#resetConfirmOverlay .rc-title').textContent`);
  const txt = await E(`document.querySelector('#resetConfirmOverlay .rc-text').textContent`);
  const okTxt = await E(`document.getElementById('resetConfirm').textContent`);
  console.log('  标题:', title, '｜按钮:', okTxt);
  console.log('  正文:', txt);
  ok(/锈塔/.test(title || ''), '标题点了这座塔的名');
  ok(/门厅重来/.test(txt || ''), '正文说清「再进来从门厅重来」');
  ok(!/重置这一局/.test(title || ''), '不再借用「重置这一局」那句默认文案');
  const p1 = await E(`Engine.state().x + ',' + Engine.state().y + ',' + Engine.state().floor`);
  const g1 = await E(`Engine.state().gold`);
  ok(p1 === p0, '问这一句时人没动（' + p0 + ' → ' + p1 + '）');
  ok(g1 === g0, '进度没丢（金币 ' + g0 + ' → ' + g1 + '）');

  // ②取消
  await E(`(function(){ document.getElementById('resetCancel').click(); return 1; })()`);
  await sleep(300);
  const closed = await E(`!document.getElementById('resetConfirmOverlay').classList.contains('show')`);
  const p2 = await E(`Engine.state().x + ',' + Engine.state().y + ',' + Engine.state().floor`);
  ok(closed === true, '点「取消」：弹窗收起');
  ok(p2 === p0, '取消后原地不动、还在塔里（' + p2 + '）');

  // ③再踩一次，这次点头
  await E(`(function(){ window.__tm.act(${ddx}, ${ddy}); return 1; })()`);
  await sleep(300);
  const shown2 = await E(`document.getElementById('resetConfirmOverlay').classList.contains('show')`);
  ok(shown2 === true, '再踩一次仍然先问（不会因为问过就直接走）');
  await E(`(function(){ document.getElementById('resetConfirm').click(); return 1; })()`);
  await sleep(700);
  const towerOpen = await E(`document.getElementById('towerOverlay').classList.contains('show')`);
  ok(towerOpen === true, '点头之后回到塔群');
  const banner = await E(`document.getElementById('towerBanner').innerHTML`);
  ok(/你退出了/.test(banner || ''), '塔群上有一句「你退出了「锈塔」」');
  const fl = await E(`Engine.state().flags.tower + '/' + Engine.state().floor`);
  ok(fl === 'rust/0', '退塔后 floor 没被乱改（' + fl + '）');

  // ④重进：设计上从门厅重来（金币归零、怪和钥匙归位）
  await E(`(function(){ window.__tm.pickTower('rust'); return 1; })()`);
  await sleep(900);
  const re = await E(`(function(){ var s = Engine.state(); return JSON.stringify({ tower: s.flags.tower, floor: s.floor, gold: s.gold, tile: Engine.state() && (function(){var m=s.maps[s.floor]; return m[s.y][s.x];})() }); })()`);
  console.log('re-enter:', re);
  const r = JSON.parse(re);
  ok(r.tower === 'rust' && r.floor === 0, '重进：回到锈塔第 1 层');
  ok(r.gold === 0, '重进：金币归零（塔从门厅重来，这是设计，不是 bug）');
  ok(r.tile === 'n', '重进：人站在塔门上（门留着，随时还能出去）');

  kill();
  console.log(fail ? `✗ ${fail} 项失败` : '✓ 全部通过（' + pass + ' 项）');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
