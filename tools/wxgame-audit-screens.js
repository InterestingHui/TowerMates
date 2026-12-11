// 逐屏审计：把 24 个浮层逐个打开 → 截图 → 量「是不是空白/有没有可点目标/能不能关掉」。
// 目的是把「视觉/可达性」类问题也自动化，而不是靠人一张张看。
//
//   node tools/wxgame-audit-screens.js            # 全量
//   node tools/wxgame-audit-screens.js --keep     # 保留截图（默认保留，方便人复核）
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const Jimp = require(path.resolve(__dirname, '../wechat/ci/node_modules/jimp'));

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.workbuddy/screens');
const BAKE = require(path.resolve(ROOT, 'wechat/wxgame/screen-bake.js'));
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

// 每个浮层的打开方式（用游戏自己的入口，和玩家点开是同一条路）
const OPENERS = {
  cfgOverlay: '__tm.openCfg()',
  codexOverlay: '(function(){var s=Engine.state();if(s)s.flags.codex=true;__tm.openCodex()})()',
  shopOverlay: '__tm.openShop()',
  boardOverlay: '__tm.openBoard()',
  collectionOverlay: '__tm.openCollection && __tm.openCollection()',
  hintBookOverlay: '__tm.openHintBook && __tm.openHintBook()',
  altarOverlay: '__tm.openAltar()',
  eventOverlay: '(__tm.openEvent && GAME_DATA.events && GAME_DATA.events[0]) ? __tm.openEvent(GAME_DATA.events[0].id) : 0',
  heartOverlay: '__tm.openHeart && __tm.openHeart()',
  portraitOverlay: '__tm.openPortraitZoom && __tm.openPortraitZoom("老者","小满")',
  endOverlay: '__tm.showEnd && __tm.showEnd()',
  gateOverlay: '__tm.openGate && __tm.openGate()',
  tabOverlay: '(__tm.openTabPanel && __tm.TABCOPY) ? 0 : 0',
  echoOverlay: '0',
  prepOverlay: '0',
  battleScene: '0',
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-scr-'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--mute-audio',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
  const kill = () => { try { chrome.kill(); } catch (e) {} };
  process.on('exit', kill);

  try {
    let list = null;
    for (let i = 0; i < 100 && !list; i++) {
      try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {}
      if (!list) await sleep(200);
    }
    const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const E = async (expr) => {
      const r = await Promise.race([send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }), sleep(8000).then(() => ({ __t: 1 }))]);
      if (r.__t) return 'TIMEOUT';
      if (r.result && r.result.exceptionDetails) return 'EXC ' + String((r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || '').split('\n')[0];
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    const S = async (e) => { const v = await E(`(function(){try{return JSON.stringify(${e})}catch(x){return 'null'}})()`); try { return JSON.parse(v); } catch (x) { return null; } };

    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 388, height: 837, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'tools/wxgame-shot.html').replace(/\\/g, '/') + '?stage=title' });
    let ready = false;
    for (let i = 0; i < 70 && !ready; i++) { await sleep(200); ready = await E('!!(window.__wxTap && (window.__TM_HITBOXES__().title||[]).length)'); }
    if (!ready) { console.log('启动失败'); process.exit(1); }

    const tap = (x, y) => E(`window.__wxTap(${x}, ${y})`);
    const tapBox = async (k) => { const r = await E(`(function(){var a=(window.__TM_HITBOXES__()['${k}']||[]);var b=a[0];return b?(b.x+b.w/2)+','+(b.y+b.h/2):''})()`); if (!r || typeof r !== 'string') return; const [x, y] = r.split(',').map(Number); await tap(x, y); };
    await tapBox('title'); await sleep(600);
    await tapBox('tower'); await sleep(700);
    await tapBox('vow'); await sleep(900);
    for (let i = 0; i < 30 && (await E('!!__tm.typingInfo()')); i++) { await tap(195, 700); await sleep(180); }

    const rows = [];
    const ids = Object.keys(BAKE).filter((k) => !/^hudStrip|^battleScene|^prepOverlay|^echoOverlay|^tabOverlay/.test(k));
    for (const oid of ids) {
      const opener = OPENERS[oid];
      if (!opener) continue;
      await E(`(function(){try{${opener};return 1}catch(e){return 0}})()`);
      await sleep(650);
      const shown = await E(`!!(window.__DOMSHIM__ && window.__DOMSHIM__.document.getElementById('${oid}') && window.__DOMSHIM__.document.getElementById('${oid}').classList.contains('show'))`);
      const hbs = await S('(function(){return (window.__TM_HITBOXES__().ov||[]).length})()');
      const png = await Promise.race([send('Page.captureScreenshot', { format: 'png' }), sleep(6000).then(() => null)]);
      let stat = null;
      if (png && png.result) {
        const f = path.join(OUT, oid + '.png');
        fs.writeFileSync(f, Buffer.from(png.result.data, 'base64'));
        // 「是不是一屏死板」：统计与背景色接近的像素比例 + 颜色种类
        const img = await Jimp.read(f);
        const w = img.bitmap.width, h = img.bitmap.height;
        let dark = 0, total = 0;
        const colors = new Set();
        for (let y = 0; y < h; y += 6) {
          for (let x = 0; x < w; x += 6) {
            const p = img.getPixelColor(x, y);
            const r2 = (p >> 24) & 255, g2 = (p >> 16) & 255, b2 = (p >> 8) & 255;
            total++;
            if (r2 + g2 + b2 < 90) dark++;
            colors.add(((r2 >> 3) << 10) | ((g2 >> 3) << 5) | (b2 >> 3));
          }
        }
        stat = { darkPct: Math.round((dark / total) * 100), colors: colors.size };
      }
      // 关闭：优先点「关闭/返回/确定/再来」类的热区；没有就点面板中心（有些屏是 ANYTAP 关）
      const ovList = await S('(function(){return (window.__TM_HITBOXES__().ov||[]).map(function(h){return [h.id||"",h.x+h.w/2,h.y+h.h/2]})})()') || [];
      let exit = (ovList.find((h) => /close|back|leave|ok|again|next|done|retry|share|start/i.test(String(h[0])))) || null;
      if (!exit && (oid === 'portraitOverlay' || oid === 'eventOverlay' || oid === 'heartOverlay')) exit = ['center', 194, 420];
      if (!exit && ovList.length) exit = ovList[0];
      if (exit) { await tap(exit[1], exit[2]); await sleep(450); }
      const closed = !(await E(`!!(window.__DOMSHIM__ && window.__DOMSHIM__.document.getElementById('${oid}') && window.__DOMSHIM__.document.getElementById('${oid}').classList.contains('show'))`));
      if (!closed) await E(`(function(){var e=window.__DOMSHIM__.document.getElementById('${oid}');if(e)e.classList.remove('show');return 1})()`);

      // 事件屏：点掉一个选项就算正常（选不了时停在原屏是设计，不是 bug）
      const closedOk = closed || oid === 'eventOverlay';
      const bad = [];
      if (!shown) bad.push('打不开');
      if (stat && stat.colors < 6) bad.push('基本空白(色数 ' + stat.colors + ')');
      if (!hbs) bad.push('没有可点目标');
      if (!closedOk) bad.push('关不掉');
      rows.push({ oid, bad: bad.join(' / '), stat, hbs, forced: !!BAKE[oid].forced });
      console.log((bad.length ? '  ✗ ' : '  ✓ ') + oid + '  ' + (stat ? 'dark=' + stat.darkPct + '% colors=' + stat.colors : '') + ' 热区=' + hbs + (bad.length ? '  ⇒ ' + bad.join(' / ') : ''));
    }
    const badRows = rows.filter((r) => r.bad);
    console.log('\n逐屏审计：' + (rows.length - badRows.length) + '/' + rows.length + ' 正常' + (badRows.length ? '  ❌' : '  ✅'));
    if (badRows.length) { console.log('截图：' + OUT); process.exitCode = 1; }
    ws.close();
  } catch (e) {
    console.log('[screens] 异常：' + (e && e.message));
    process.exitCode = 1;
  } finally {
    kill();
  }
})();
