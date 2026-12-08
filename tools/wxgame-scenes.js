// 把 H5 的矢量场景（SVG）预烘成位图 —— 小游戏的 canvas 画不了 SVG，这就是对白全黑的根因之一。
//
// 做法：打开 H5 页面（它本来就会把场景 SVG 拼进 #dlgScene），直接取 Backdrops.layer(id) 的
// SVG 字符串，塞进 <img src="data:image/svg+xml,..."> 再画到 canvas，导出 jpg。
// 有 CG 的场景不需要这一步（CG 直接贴），但一起烘也没坏处：图挂了还有一层兜底。
//
// 用法：node tools/wxgame-scenes.js
// 产物：wechat/wxgame/pkg/ui/scene-<id>.jpg + wechat/wxgame/scene-map.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PKG = path.join(ROOT, 'wechat/wxgame');
const OUT = path.join(PKG, 'pkg/ui');

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('! 没找到 Chrome'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-scene-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--hide-scrollbars',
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
    if (!list) throw new Error('CDP 没起来');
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
        throw new Error(String((d.exception && d.exception.description) || d.text).split('\n')[0]);
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 900, deviceScaleFactor: 1, mobile: true });
    await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') });

    // 等 Backdrops 就位（H5 启动会加载一串脚本）
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      await sleep(250);
      ready = await E('!!(window.Backdrops && Backdrops.ids)').catch(() => false);
    }
    if (!ready) throw new Error('H5 页面没起来（Backdrops.ids 不存在）');

    // 序章四幕的 SVG 不在 Backdrops 里（那是 scenes.js 自己的 INTRO_SCENES 分镜），
    // 只能真的驱动一次对白、再从 #dlgScene 的 DOM 里把 SVG 抠出来。
    await E(`(function(){ document.getElementById('dialogOverlay').classList.add('show'); return 'ok'; })()`);

    const ids = await E('JSON.stringify(Backdrops.ids())').then(JSON.parse);
    console.log('[scenes]', ids.length, '个场景');
    // 计划表：[{ sid, paint }]，paint 提供取 HTML 的表达式，key 就是写进映射表的 id
    const plan = [];
    for (let i = 0; i < 4; i++) {
      plan.push({
        key: 'intro' + i,
        expr: `(function(){ try {
            window.Scenes.sync({ key: 'intro', idx: ${i}, floor: 0 });
            return document.getElementById('dlgScene').innerHTML || '';
          } catch(e) { return ''; } })()`,
      });
    }
    for (const sid of ids) plan.push({ key: sid, expr: `(function(){ try { return Backdrops.layer(${JSON.stringify(sid)}) || ''; } catch(e) { return ''; } })()` });

    const map = {};
    let ok = 0;
    for (const item of plan) {
      const sid = item.key;
      const html = await E(item.expr);
      if (!html || html.indexOf('<svg') < 0) { console.log('  - 跳过（无矢量）', sid); continue; }
      // 去掉 CG 那层：这一步只烘矢量
      let svg = html.replace(/<div class="bd-shot"[\s\S]*?<\/div>/, '');
      // 内联 SVG 片段常常没写 xmlns，当作 img 源解码会直接失败（ERR img）——补上
      if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
      const data = await E(`(function(){
        return new Promise(function(done){
          var svg = ${JSON.stringify(svg)};
          var im = new Image();
          im.onload = function(){
            try {
              var cv = document.createElement('canvas');
              cv.width = 430; cv.height = 900;
              var c = cv.getContext('2d');
              c.fillStyle = '#05070b'; c.fillRect(0,0,430,900);
              c.drawImage(im, 0, 0, 430, 900);
              done(cv.toDataURL('image/jpeg', 0.72).split(',')[1]);
            } catch (e) { done('ERR ' + e.message); }
          };
          im.onerror = function(){ done('ERR img'); };
          im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        });
      })()`);
      if (!data || String(data).startsWith('ERR')) { console.log('  ! 失败', sid, data); continue; }
      const key = item.key;
      const file = 'scene-' + key.replace(/[^\w-]/g, '_') + '.jpg';
      fs.writeFileSync(path.join(OUT, file), Buffer.from(data, 'base64'));
      map[key] = 'pkg/ui/' + file;
      ok++;
      process.stdout.write('.');
    }
    console.log('');
    fs.writeFileSync(path.join(PKG, 'scene-map.js'),
      '// auto-generated by tools/wxgame-scenes.js：矢量场景 → 预烘位图（小游戏 canvas 画不了 SVG）\n' +
      'module.exports = ' + JSON.stringify(map, null, 1) + ';\n');
    console.log('[scenes] 烘好', ok, '张 →', path.relative(ROOT, OUT));
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
  }
})().catch((e) => { console.error('[scenes] FAIL', e && e.message); process.exit(1); });
