// 把 APK/网页版的界面「拍」成底图 + 一张控件坐标表，供小游戏直接贴图复用。
//
// 为什么要这么做：小游戏容器没有 DOM、没有 CSS，只有 canvas。手写每屏 canvas 版必然
// 和美术走偏（这也是用户看到的「一坨大便」）。正确做法是让 H5 自己渲染一遍（那就是
// APK 里跑的东西），截图存成底图；canvas 只负责把动态文字/数值叠上去，并复用拍下来的
// 控件坐标当点击热区——视觉 100% 跟 APK 一致，逻辑仍然一套。
//
// 用法：node tools/wxgame-bake.js
// 产物：wechat/wxgame/pkg/ui/screen-<id>.png
//       wechat/wxgame/screen-bake.js（尺寸 + 控件矩形表）
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
// 2026-12-11：--only=cfgOverlay —— 只重拍指定那几屏（改了一屏的表单行时用）。
// 其余屏的底图与坐标原样保留（下面读旧表时会 merge 回去），不会连带把 20 多屏全换掉。
const ONLY = (process.argv.find((a) => a.indexOf('--only=') === 0) || '').slice(7)
  .split(',').map((s) => s.trim()).filter(Boolean);
const PKG = path.join(ROOT, 'wechat/wxgame');
const OUT = path.join(PKG, 'pkg/ui2');

// 要拍的屏：id + 打开方式（有 __tm 钩子就用钩子，否则直接挂 show）
// hide：拍之前要先隐掉的动态容器（列表内容每次不同，拍进来就成了假数据）
const SCREENS = [
  // 顶栏（HUD）：只截顶部 200px，小游戏里贴这张 + 叠数值
  // 2026-12-16 20:0x：进度轨（floorDots）不烘进底图——那排点是按「第 1 层 · 门厅」80px 预留
  // 宽度拍死的静态图，换 4 字层名或 320 档时层名会压到第一颗点上（实拍）。改由 paintHud 按 H5
  // 同一条 flex 规则现画（层名 12px 全串不缩、轨道 flex:1 挤短），这里只留 rect 供对齐。
  { id: 'hudStrip', open: '', needsRun: true, clipH: 210,
    // 2026-12-17 00:0x：btnBoard（🏆）也不烘——它在首局本就被 H5 藏起（display:none），
    // 第 2 局起由画布按 Meta.memory.runs 现画（paintHud/hudBoardRect）；hide 掉免得将来
    // 在有存档的窗口里重拍时把 🏆 烤进底图、与现画的那颗叠成两颗。
    hide: ['hpBar', 'hpText', 'statAtk', 'statDef', 'statGold', 'statLv', 'keyY', 'keyR', 'floorName', 'heroState', 'btnBoard', 'floorDots'], rectIds: ['floorName', 'heroState', 'statHp', 'hpBar', 'hpText', 'statAtk', 'statDef', 'statGold', 'statLv', 'keyY', 'keyR', 'btnDev', 'btnCfg', 'floorDots'] },
  { id: 'cfgOverlay', open: '__tm.openCfg(true)' },
  { id: 'hintBookOverlay', open: '__tm.openHintBook && __tm.openHintBook()' },
  { id: 'collectionOverlay', open: '__tm.openCollection && __tm.openCollection()' },
  { id: 'boardOverlay', open: '__tm.openBoard()' },
  { id: 'shopOverlay', open: '__tm.openShop()', needsRun: true, hide: ['shopList', 'shopDeal', 'shopFarm', 'shopAdSlot', 'shopGold', 'shopTitle'] },
  { id: 'gateOverlay', open: '__tm.openGate && __tm.openGate()', needsRun: true },
  // 图鉴要 s.flags.codex 才画（否则 openCodex 直接 return，拍出来是空框）
  { id: 'codexOverlay', open: '(function(){var s=Engine.state();if(s)s.flags.codex=true;__tm.openCodex()})()', needsRun: true },
  { id: 'eventOverlay', open: '__tm.openEvent(GAME_DATA.events[0].id)', needsRun: true },
  { id: 'heartOverlay', open: '__tm.openHeart && __tm.openHeart()', needsRun: true },
  { id: 'portraitOverlay', open: '__tm.openPortraitZoom && __tm.openPortraitZoom("老者", "小满")', needsRun: true },
  { id: 'endOverlay', open: '__tm.showEnd && __tm.showEnd()', needsRun: true },
  { id: 'altarOverlay', open: '__tm.openAltar()', needsRun: true },
  { id: 'echoOverlay', open: '', needsRun: true },
  { id: 'tabOverlay', open: "__tm.openTabPanel('takeover', { name: '另一页' }, function() {})", needsRun: true },
  // 盾账（2026-12-13）：bsShield 默认 hidden（没有盾的战斗一块都不占屏），
  // 烘焙时必须**先给它内容再量矩形**——否则 textIds 里没有它 ⇒ 小游戏端画不出来，
  // 变成「APK 有、小游戏没有」的两端分叉（这类分叉只有人眼能发现）。
  { id: 'battleScene', needsRun: true, forceReshoot: true, open: `(function(){
      var s = window.Engine && Engine.state && Engine.state();
      if (s) { s.flags.hasBlock = true; s.flags.relic_ward = 2; }
      var e = document.getElementById('battleScene');
      if (e) e.classList.add('show');
      var sh = document.getElementById('bsShield');
      if (sh) {
        sh.hidden = false;
        sh.innerHTML = '<b>🛡 守誓之盾×2 −24% · 🛡 格挡 −45%</b> <span>这一场承伤 40 → 31 → 17 · 挡下 23</span>';
      }
      return 'ok';
    })()` },
  { id: 'prepOverlay', open: '', needsRun: true },
];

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-bake-'));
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
    // 与手机一致：390×844 @2x
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') });

    // 等 H5 起来
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      await sleep(250);
      ready = await E('!!(window.__tm && window.__tm.openCfg)').catch(() => false);
    }
    if (!ready) throw new Error('H5 没起来');

    // 跑一局：有些面板（商店/战备）需要 Engine.state()
    const needRun = SCREENS.some((s) => s.needsRun);
    if (needRun) {
      await E(`(function(){ try {
        localStorage.clear();
        if (__tm.openTower) __tm.openTower({ fresh: true });
        if (__tm.pickTower) __tm.pickTower('rust');
        if (__tm.chooseVow) __tm.chooseVow('none');
        return 'run';
      } catch (e) { return 'ERR ' + e.message; } })()`);
      await sleep(1500);
      // 关掉开局对白
      for (let i = 0; i < 10; i++) {
        const open = await E(`(function(){const o=document.getElementById('dialogOverlay');return !!(o&&o.classList.contains('show'))})()`);
        if (!open) break;
        await E(`(function(){document.getElementById('dialogOverlay').click();return 'adv'})()`);
        await sleep(220);
      }
    }

    // 顶栏要在「干净态」拍：toast 会压暗它，任何 overlay 的 scrim 也会
    await E(`(function(){
      try {
        document.querySelectorAll('.toast,.tip-toast,#toast').forEach(function(e){ e.style.display='none'; });
        document.querySelectorAll('.overlay.show').forEach(function(e){ e.classList.remove('show'); });
      } catch(e) {}
      return 'clean';
    })()`);
    await sleep(1200);

    // 读旧表：autoplay 真跑拍到的（live:true）不许被这里的「强制 show 空框」覆盖掉
    let bake = {};
    try { bake = require(path.join(PKG, 'screen-bake.js')) || {}; } catch (e) { bake = {}; }
    for (const sc of SCREENS) {
      if (ONLY.length && ONLY.indexOf(sc.id) < 0) continue;
      if (bake[sc.id] && bake[sc.id].live && !sc.forceReshoot) {
        console.log('  = 保留真跑版', sc.id);
        continue;
      }
      // 打开
      await E(`(function(){ try { ${sc.open || ''}; return 'ok'; } catch(e) { return 'ERR ' + e.message; } })()`);
      await sleep(650);
      let forced = false;
      if (sc.id !== 'hudStrip') {
        let shown = await E(`(function(){const e=document.getElementById('${sc.id}');return !!(e&&e.classList.contains('show'))})()`);
        if (!shown) {
          // 打不开（要靠战斗/事件才弹）就强制挂 show：只拍「边框+标题+按钮」这层 chrome，
          // 内容由运行时按矩形补字。总比手绘一版和 APK 完全不同的强。
          forced = true;
          await E(`(function(){const e=document.getElementById('${sc.id}');if(e)e.classList.add('show');return 'f'})()`);
          await sleep(400);
          shown = await E(`(function(){const e=document.getElementById('${sc.id}');return !!(e&&e.classList.contains('show'))})()`);
          if (!shown) { console.log('  - 没打开，跳过', sc.id); continue; }
        }
      }
      // 隐掉动态列表 + 所有「文字项」（screens.js 里登记过的），按钮保留
      const dynIds = [];
      try {
        const screens = require(path.join(PKG, 'screens.js'));
        for (const it of screens[sc.id] || []) {
          if (it.k !== 'btn' && it.id) dynIds.push(it.id);
        }
      } catch (e) {}
      for (const did of dynIds) {
        await E(`(function(){const e=document.getElementById('${did}');if(e)e.style.visibility='hidden';return 'h'})()`);
      }
      // 隐掉动态列表（拍进来就是假数据）
      for (const hid of sc.hide || []) {
        await E(`(function(){const e=document.getElementById('${hid}');if(e)e.style.visibility='hidden';return 'h'})()`);
      }
      await sleep(180);

      // 控件矩形表（按钮/输入框/有 id 的文本），坐标是 CSS 像素
      const rects = await E(`(function(){
        const root = ${sc.rectIds ? 'document.body' : `document.getElementById('${sc.id}')`};
        const only = ${JSON.stringify(sc.rectIds || null)};
        const out = [];
        const push = (el) => {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) return;
          // 顺手记下控件里的文字（设置页这类行的标签在 <span> 里，小游戏的 shim 读不到）
          const txt = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24);
          out.push({ id: el.id, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
                     tag: el.tagName, cls: String(el.className || ''), text: txt });
        };
        if (only) only.forEach((i) => { const el = document.getElementById(i); if (el) push(el); });
        else root.querySelectorAll('[id]').forEach(push);
        return JSON.stringify(out);
      })()`).then(JSON.parse);

      const shotParams = { format: 'png', captureBeyondViewport: false };
      if (sc.clipH) {
        const hh = await E(`(function(){ const h = document.querySelector('header'); if (!h) return ${sc.clipH}; const r = h.getBoundingClientRect(); return Math.ceil(r.bottom + 4); })()`);
        shotParams.clip = { x: 0, y: 0, width: 390, height: Math.max(120, Math.min(320, hh || sc.clipH)), scale: 2 };
      }
      const png = await send('Page.captureScreenshot', shotParams);
      const file = 'screen-' + sc.id + '.png';
      fs.writeFileSync(path.join(OUT, file), Buffer.from(png.result.data, 'base64'));
      const clipH = shotParams.clip ? shotParams.clip.height : 844;
      bake[sc.id] = { img: 'pkg/ui2/' + file, w: 390, h: clipH, rects, forced, textIds: dynIds };
      console.log('  ✓', sc.id, rects.length, '个控件');

      for (const hid of dynIds) {
        await E(`(function(){const e=document.getElementById('${hid}');if(e)e.style.visibility='';return 'h'})()`);
      }
      for (const hid of sc.hide || []) {
        await E(`(function(){const e=document.getElementById('${hid}');if(e)e.style.visibility='';return 'h'})()`);
      }
      if (sc.id !== 'hudStrip') await E(`(function(){const e=document.getElementById('${sc.id}');if(e)e.classList.remove('show');return 'c'})()`);
      await sleep(150);
    }

    fs.writeFileSync(path.join(PKG, 'screen-bake.js'),
      '// auto-generated by tools/wxgame-bake.js：APK 界面底图 + 控件坐标（小游戏直接贴图复用）\n' +
      // 2026-12-15 20:2x：紧凑单行写盘（原本 null,1 缩进占 8KB 主包配额）——运行时 require 只认 JSON，不看缩进。
      'module.exports = ' + JSON.stringify(bake) + ';\n');
    console.log('[bake]', Object.keys(bake).length, '屏 →', path.relative(ROOT, OUT));
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
  }
})().catch((e) => { console.error('[bake] FAIL', e && e.message); process.exit(1); });
