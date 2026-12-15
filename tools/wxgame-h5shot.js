// H5（＝APK 里跑的那份代码）指定画面截图，用来和 wxgame 版并排比。
//
// 为什么需要：之前一直是「看着量具图猜 APK 长什么样」。比对必须两端同尺寸、同步骤、同一份数据，
// 否则改的只是我脑子里的印象。这个工具只负责把 H5 那半边拍下来。
//
// 用法：node tools/wxgame-h5shot.js --scene=board,cfg,shop,dialog
// 产物：.workbuddy/h5-<scene>.png（390×844 @2x）
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.workbuddy');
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

// 每一幕：怎么把 H5 推到那个状态
const SCENES = {
  title: [],
  board: ['__tm.openTower({ fresh: true })', '__tm.pickTower("rust")', '__tm.chooseVow("none")', '__closeDialog()'],
  dialog: ['__tm.playStory([["老者","碰之前先掂量，掂量不清就绕。"]])'],
  // 序章第一幕（2026-12-12 加）：intro1 换图后要看「上屏那张」——
  // 单看 webp 会误判，.bd-shot 是 cover + 38% 取景，服不服帖只有整屏能看出来。
  intro: ['__tm.playStory("intro")'],
  // 序章第四幕（2026-12-13 加）：进门那幕的人物会被底部对白框压住多少，只能整屏看。
  // 三次点击跳过前三段（每次点击按游戏自己的「先补完打字、再进下一段」走），停在推门那幕。
  intro4: ['__tm.playStory("intro")', '__tmNextDlg()', '__tmNextDlg()', '__tmNextDlg()'],
  cfg: ['__closeDialog()', '__tm.openCfg(true)'],
  shop: ['__closeDialog()', '__tm.openShop()'],
  codex: ['__closeDialog()', '__tm.openCodex()'],
  // 章末回响（2026-12-15 19:0x 加练·叙事）：给 #echoFrom 那一行留整屏证据（H5 同 wxgame 并排比）
  echo: ['__tm.openTower({ fresh: true })', '__tm.pickTower("rust")', '__tm.chooseVow("none")', '__closeDialog()',
    '(function(){var s=Engine.state();s.floor=2;s.flags.goal_0=s.flags.goal_1=s.flags.goal_2=true;__tm.openEcho(Engine.settleChapter(1))})()'],
  echo2: ['__tm.openTower({ fresh: true })', '__tm.pickTower("rust")', '__tm.chooseVow("none")', '__closeDialog()',
    '(function(){var s=Engine.state();s.flags.rings=["lamp","coin"];s.floor=5;s.flags.goal_0=s.flags.goal_1=s.flags.goal_2=true;__tm.openEcho(Engine.settleChapter(2))})()'],
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-h5-'));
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
    // --w= / --h=：窄屏/矮屏（320×480）实拍用，默认仍是 390×844
    const VW = Number(arg('w', '390')), VH = Number(arg('h', '844'));
    await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });

    const want = arg('scene', 'title,board,dialog,cfg,shop').split(',').map((s) => s.trim()).filter(Boolean);
    for (const sc of want) {
      const steps = SCENES[sc] || [];
      await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?h5shot=1' });
      let ready = false;
      for (let i = 0; i < 60 && !ready; i++) {
        await sleep(250);
        ready = await E('!!(window.__tm && window.__tm.openTower)').catch(() => false);
      }
      if (!ready) { console.log('! H5 没起来，跳过', sc); continue; }
      await E(`window.__closeDialog = function(){ try { document.getElementById('dialogOverlay').classList.remove('show'); if (window.Scenes) Scenes.hide(); } catch(e){} };`);
      // 推进一段对白（点遮罩本身）：只在这一页注入，别进产品代码。
      await E(`window.__tmNextDlg = function(){ var d = document.getElementById('dialogOverlay'); if (d) d.dispatchEvent(new MouseEvent('click', { bubbles: true })); };`);
      for (const st of steps) {
        await E(st);
        await sleep(500);
      }
      await sleep(700);
      const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const file = path.join(OUT, 'h5-' + sc + (VW === 390 && VH === 844 ? '' : '@' + VW) + '.png');
      fs.writeFileSync(file, Buffer.from(png.result.data, 'base64'));
      console.log('  ✓ h5', sc, (fs.statSync(file).size / 1024).toFixed(0) + 'KB');
    }
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
  }
})().catch((e) => { console.error('[h5shot] FAIL', e && e.message); process.exit(1); });
