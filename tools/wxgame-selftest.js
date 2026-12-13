// 微信小游戏自动化自测 v2：**每个场景都从全新启动开始**（互不污染），跑真实入口。
// 之前「本地通过 / 真机失败」的教训之一是：长链路自测会被上一步残留状态影响，失败点会漂移。
// 这里每个 phase 独立 reload，失败只属于那一段。
//
//   node tools/wxgame-selftest.js            # 全量
//   node tools/wxgame-selftest.js --quick    # 只跑「启动/开局/走位/残留自愈」
//   node tools/wxgame-selftest.js --keep     # 保留截图与日志
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.workbuddy/selftest');
const LOG = path.join(OUT, 'run.log');
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const QUICK = process.argv.includes('--quick');
const KEEP = process.argv.includes('--keep');
const PAGE = 'file:///' + path.join(ROOT, 'tools/wxgame-shot.html').replace(/\\/g, '/') + '?stage=title';

const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

// 量具自对齐（2026-12-13 14:3x）：本页跑的是 tools/wxgame-shot/wxgame.bundle.js 那份**打包副本**，
// 它不会自己跟着源码变。副本停在 11:54 那版时，新导出的 `__tm.shopBuy` 在自测里根本不存在，
// 于是「买货没扣钱」假红了一次——量具量的是旧代码，比没有量具更坏。开跑前先比 mtime。
function newestMs(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = newestMs(p, out);
    else { const m = fs.statSync(p).mtimeMs; if (m > out) out = m; }
  }
  return out;
}
const SHOT_BUNDLE = path.join(ROOT, 'tools/wxgame-shot/wxgame.bundle.js');
const srcNewest = Math.max(newestMs(path.join(ROOT, 'js'), 0), newestMs(path.join(ROOT, 'wechat/wxgame/src'), 0));
if (!fs.existsSync(SHOT_BUNDLE) || fs.statSync(SHOT_BUNDLE).mtimeMs < srcNewest) {
  console.log('[selftest] 截图副本落后源码，先重打（--build-only）');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/wxgame-shot.js'), '--build-only'], { stdio: 'inherit', cwd: ROOT });
  if (r.status !== 0) console.log('! 重打失败：本轮量到的是旧代码，结论不可信');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(LOG, '');
  const log = (s) => { console.log(s); try { fs.appendFileSync(LOG, s + '\n'); } catch (e) {} };

  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-self2-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--mute-audio', '--hide-scrollbars',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });
  const kill = () => { try { chrome.kill(); } catch (e) {} };
  process.on('exit', kill);

  const rows = [];
  let ws = null;
  try {
    let list = null;
    for (let i = 0; i < 100 && !list; i++) {
      try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {}
      if (!list) await sleep(200);
    }
    if (!list) throw new Error('无法启动 headless Chrome');
    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

    // 页面求值一律带超时：某段代码卡死时报 TIMEOUT，而不是整轮不动
    const E = async (expr) => {
      const r = await Promise.race([
        send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }),
        sleep(8000).then(() => ({ __timeout: true })),
      ]);
      if (r && r.__timeout) return 'TIMEOUT';
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        return 'EXC ' + String((d.exception && d.exception.description) || d.text).split('\n')[0];
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    const S = async (expr) => {
      const v = await E(`(function(){ try { return JSON.stringify(${expr}); } catch(e) { return '"ERR"'; } })()`);
      try { return JSON.parse(v); } catch (e) { return null; }
    };
    const shot = async (name) => {
      const png = await Promise.race([send('Page.captureScreenshot', { format: 'png' }), sleep(6000).then(() => null)]);
      if (!png || !png.result) return '';
      const f = path.join(OUT, name + '.png');
      fs.writeFileSync(f, Buffer.from(png.result.data, 'base64'));
      return f;
    };

    const chk = (name, ok, extra) => {
      rows.push({ name, ok: !!ok, extra: extra || '' });
      log((ok ? '  ok   ' : '  FAIL ') + name + (extra ? '   ' + extra : ''));
      if (!ok) shot('fail-' + String(rows.length));
      return !!ok;
    };
    const soft = (name, ok, extra) => {
      rows.push({ name, ok: !!ok, soft: true, extra: extra || '' });
      log((ok ? '  ok   ' : '  warn ') + name + (extra ? '   ' + extra : ''));
    };

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 388, height: 837, deviceScaleFactor: 2, mobile: true });

    // ---------- 公共动作 ----------
    const boot = async (W, H) => {
      if (W && H) await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
      // navigate 也要带超时：上一步把页面留在重绘循环里时，navigate 可能迟迟不回
      const nav = await Promise.race([send('Page.navigate', { url: PAGE }), sleep(12000).then(() => 'TIMEOUT')]);
      if (nav === 'TIMEOUT') {
        try { await send('Page.stopLoading', {}); } catch (e) {}
        log('  .. navigate 超时，已 stopLoading，继续等 boot');
      }
      for (let i = 0; i < 70; i++) {
        await sleep(200);
        const ok = await E('!!(window.__wxTap && window.__TM_HITBOXES__ && (window.__TM_HITBOXES__().title||[]).length)');
        if (ok === true) {
          await E('(function(){try{Settings.fast = true;globalThis.__TM_SHOW_DIAG__ = true;return 1}catch(e){return 0}})()');
          return true;
        }
      }
      return false;
    };
    const tap = async (x, y) => { await E(`window.__wxTap(${x}, ${y})`); };
    const tapBox = async (kind, i) => {
      const r = await E(`(function(){var a=(window.__TM_HITBOXES__()['${kind}']||[]);var b=a[${i || 0}];if(!b)return '';return [(b.x+b.w/2),(b.y+b.h/2)].join(',')})()`);
      if (!r || typeof r !== 'string' || r.indexOf('EXC') === 0) return false;
      const [x, y] = r.split(',').map(Number);
      await tap(x, y);
      return true;
    };
    const pos = () => S('(function(){var s=window.Engine&&Engine.state();return s?[s.x,s.y,s.floor]:null})()');
    const typing = () => E('window.__tm && __tm.typingInfo ? !!__tm.typingInfo() : false');
    const shown = (id) => E(`!!(window.__DOMSHIM__ && window.__DOMSHIM__.document.getElementById('${id}') && window.__DOMSHIM__.document.getElementById('${id}').classList.contains('show'))`);
    const clearDialogs = async () => {
      for (let i = 0; i < 40; i++) {
        if (!(await typing())) break;
        await tap(195, 700);
        await sleep(200);
      }
    };
    const startRun = async () => {
      if (!(await boot())) return false;
      await tapBox('title', 0); await sleep(600);
      await tapBox('tower', 0); await sleep(700);
      await tapBox('vow', 0); await sleep(900);
      await clearDialogs();
      return Array.isArray(await pos());
    };
    const cellPoint = async (cx, cy) => S(`(function(){var r=window.__DOMSHIM__.document.getElementById('game')._rect;return r?[r.left+((${cx}+0.5)*r.w/13), r.top+((${cy}+0.5)*r.h/13)]:null})()`);

    // ========== Phase A：启动 / 开局 / 走位 / 残留自愈 ==========
    log('— Phase A 开局与走位');
    if (!(await boot())) { chk('游戏启动（标题屏）', false); throw new Error('boot-fail'); }
    chk('游戏启动（标题屏）', true);
    await tapBox('title', 0); await sleep(600);
    chk('点「开始游戏」进入选塔页', (await E('(window.__TM_HITBOXES__().tower||[]).length')) > 0);
    await tapBox('tower', 0); await sleep(700);
    chk('选塔后进入立誓页', (await E('(window.__TM_HITBOXES__().vow||[]).length')) > 0);
    await tapBox('vow', 0); await sleep(600);
    const p1 = await pos();
    chk('立誓一次点击即开局', Array.isArray(p1), 'pos=' + JSON.stringify(p1));
    await sleep(800); await clearDialogs();
    chk('序章对白可翻完', !(await typing()));

    const a = await pos();
    await tap(100, 600); await sleep(1500); await clearDialogs();
    const b = await pos();
    chk('点远处连续走（≥2 格）', a && b && (a[0] !== b[0] || a[1] !== b[1]), `${JSON.stringify(a)} → ${JSON.stringify(b)}`);

    // 残留对白层 → 仍要走（真机「点了不走」回归）
    const e0 = await pos();
    await E(`(function(){window.__DOMSHIM__.document.getElementById('dialogOverlay').classList.add('show');return 1})()`);
    const far = await S(`(function(){var s=Engine.state(),rows=GAME_DATA.floors[s.floor].map,best=null,bd=0;
      for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){var p=null;try{p=Engine.pathTo(x,y)}catch(e){}
        var n=p?(p.path?p.path.length:(p.length||0)):0; if(n>bd){bd=n;best=[x,y]}}
      return best})()`);
    if (far) { const fxy = await cellPoint(far[0], far[1]); if (fxy) await tap(fxy[0], fxy[1]); await sleep(1600); await clearDialogs(); }
    const e1 = await pos();
    chk('对白层残留时点格仍能走', JSON.stringify(e0) !== JSON.stringify(e1), `${JSON.stringify(e0)} → ${JSON.stringify(e1)}`);
    const errA = await E('window.__TM_ERR__||""');
    chk('运行期无异常(A)', !errA, errA ? String(errA).split('\n')[0] : '');

    if (!QUICK) {
      // ========== Phase B：战斗面板（全新启动，确定性） ==========
      log('— Phase B 战斗');
      await startRun();
      const fought = await E(`(function(){try{
        var s=Engine.state(); var rows=GAME_DATA.floors[s.floor].map;
        // 必须「打得过 且 四邻有空地」：只挑到打不过或贴墙的怪，测试会假红
        var pick=null;
        for(var y=0;y<rows.length&&!pick;y++)for(var x=0;x<rows[y].length;x++){
          var ch=rows[y][x]; if(!GAME_DATA.monsters[ch]) continue;
          var pr=null; try{ pr=Engine.predictOpt(ch,true)||Engine.predict(ch) }catch(e){}
          if(!pr||!pr.win) continue;
          var spot=null;
          [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){
            if(spot) return;
            var nx=x+d[0], ny=y+d[1], c2=Engine.tile(nx,ny);
            if(c2&&c2!=='#'&&!GAME_DATA.monsters[c2]&&c2!=='!') spot=[nx,ny];
          });
          if(spot) pick={ m:[x,y], at:spot };
        }
        if(!pick) return 'no-winnable-monster';
        s.x=pick.at[0]; s.y=pick.at[1];
        __tm.resolveBattle(pick.m[0]-s.x, pick.m[1]-s.y);
        return 'fired';
        __tm.resolveBattle(hit[0]-s.x, hit[1]-s.y);
        return 'fired'
      }catch(e){ return 'ERR '+e.message }})()`);
      let combat = false;
      for (let i = 0; i < 10 && !combat; i++) {
        await sleep(350);
        if (await typing()) { await tap(195, 700); continue; }
        combat = !!(await E(`(function(){var d=window.__DOMSHIM__.document;return d.getElementById('prepOverlay').classList.contains('show')||d.getElementById('battleScene').classList.contains('show')})()`));
      }
      chk('战斗面板可打开', combat, String(fought));
      if (combat) await shot('screen-combat');

      // ========== Phase C：商店（全新启动，上二层有货） ==========
      log('— Phase C 商店');
      await startRun();
      await E('(function(){var s=Engine.state();s.floor=1;__tm.enterFloor(true);return 1})()');
      await sleep(700);
      await clearDialogs();
      await E('(function(){Engine.state().gold=500;__tm.openShop();return 1})()');
      await sleep(700);
      chk('商店可打开', await shown('shopOverlay'));
      await shot('screen-shop');
      const buy = await E(`(function(){try{
        // 2026-12-13 14:0x：货架行改成「真节点 + data-row」之后，shim 里
        // querySelector('.si-buy') 只剩空壳、children 是 innerHTML 快照的副本（dataset 不跟随），
        // 自测原先点空壳 ⇒ gold 500->500 的假红。货架**画没画出来**由冒烟那边的画布探针
        // (__TM_SHOP_ROWS__) 守；这里只验玩家真正的结果：走 __tm.shopBuy 下单，钱是不是真少了。
        var st=Engine.state(), stock=Engine.shopStock()||[], pick=null;
        for(var i=0;i<stock.length;i++){
          var it=stock[i], pr=(typeof Engine.priceOf==='function')?Engine.priceOf(it):it.price;
          if(pr!=null && pr<=st.gold){ pick=it; break }
        }
        if(!pick) return 'no-affordable stock='+stock.length+' gold='+st.gold;
        var g0=st.gold;
        __tm.shopBuy(pick.id);
        return 'gold '+g0+'->'+Engine.state().gold+' id='+pick.id+' n='+stock.length
      }catch(e){return 'ERR '+e.message}})()`);
      await sleep(500);
      const m = /gold (\d+)->(\d+)/.exec(String(buy || ''));
      chk('商店能买（真扣钱）', !!m && Number(m[2]) < Number(m[1]), String(buy));
      await E(`(function(){var b=window.__DOMSHIM__.document.getElementById('shopClose');if(b)b.click();return 1})()`);
      await sleep(500);
      chk('商店可关闭', !(await shown('shopOverlay')));

      // ========== Phase D：拾取 / 上楼（全新启动） ==========
      log('— Phase D 拾取与上楼');
      await startRun();
      const before = await S('(function(){var s=Engine.state();return {gold:s.gold,y:s.keys.y,r:s.keys.r,hp:s.hp}})()');
      const itemCell = await S(`(function(){var s=Engine.state(),rows=GAME_DATA.floors[s.floor].map,best=null,bd=1e9;
        for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){var ch=rows[y][x];
          if('$*+kp'.indexOf(ch)<0)continue; var p=null;try{p=Engine.pathTo(x,y)}catch(e){}
          var n=p?(p.path?p.path.length:(p.length||0)):0; if(!n)continue; if(n<bd){bd=n;best=[x,y]}}
        return best})()`);
      if (itemCell) {
        const ixy = await cellPoint(itemCell[0], itemCell[1]);
        if (ixy) await tap(ixy[0], ixy[1]);
        await sleep(1800); await clearDialogs();
        const after = await S('(function(){var s=Engine.state&&Engine.state();return s?{gold:s.gold,y:s.keys.y,r:s.keys.r,hp:s.hp}:null})()');
        if (after) {
          chk('走到道具格能拾取', after.gold !== before.gold || after.y !== before.y || after.r !== before.r || after.hp !== before.hp,
            JSON.stringify(itemCell) + ' ' + JSON.stringify(before) + '→' + JSON.stringify(after));
        } else { soft('拾取途中阵亡，跳过', true); }
      } else { soft('本层无可达道具', true); }

      const stair = await S(`(function(){var s=Engine.state(),rows=GAME_DATA.floors[s.floor].map;
        for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){var ch=rows[y][x];
          if(ch!=='u'&&ch!=='n')continue; var p=null;try{p=Engine.pathTo(x,y)}catch(e){}
          var n=p?(p.path?p.path.length:(p.length||0)):0; if(n)return [x,y,s.floor]}
        return null})()`);
      if (stair) {
        let fl = stair[2];
        for (let k = 0; k < 2 && fl <= stair[2]; k++) {
          const sxy = await cellPoint(stair[0], stair[1]);
          await clearDialogs();
          if (sxy) await tap(sxy[0], sxy[1]);
          for (let i = 0; i < 12; i++) {
            await sleep(350);
            if (await typing()) { await tap(195, 700); continue; }
            const now = await S('(function(){var s=Engine.state&&Engine.state();return s?s.floor:null})()');
            if (now !== null && now > stair[2]) { fl = now; break; }
          }
        }
        chk('踩楼梯能上一层', fl > stair[2], `floor ${stair[2]} → ${fl}`);
      } else { soft('本层无可达楼梯', true); }

      // ========== Phase E：面板（全新启动） ==========
      log('— Phase E 面板');
      await startRun();
      await E('(function(){try{var s=Engine.state();s.flags.codex=true;__tm.openCodex();return 1}catch(e){return 0}})()');
      await sleep(600); chk('图鉴可打开', await shown('codexOverlay')); await shot('screen-codex');
      await E(`(function(){window.__DOMSHIM__.document.getElementById('codexOverlay').classList.remove('show');return 1})()`);
      await E('(function(){try{__tm.openAltar();return 1}catch(e){return 0}})()');
      await sleep(600); chk('祭坛可打开', await shown('altarOverlay')); await shot('screen-altar');
      await E(`(function(){window.__DOMSHIM__.document.getElementById('altarOverlay').classList.remove('show');return 1})()`);
      await E('(function(){try{__tm.showEnd();return 1}catch(e){return 0}})()');
      await sleep(600); chk('结算屏可打开', await shown('endOverlay')); await shot('screen-end');
      await E(`(function(){window.__DOMSHIM__.document.getElementById('endOverlay').classList.remove('show');return 1})()`);

      // ========== Phase F：稳定性（全新启动，连续随机点） ==========
      log('— Phase F 稳定性');
      await startRun();
      let okF = true, errF = '';
      for (let i = 0; i < 20; i++) {
        const r2 = await S('(function(){var r=window.__DOMSHIM__.document.getElementById("game")._rect;return r?[r.left,r.top,r.w,r.h]:null})()');
        if (!r2) { okF = false; break; }
        await tap(r2[0] + r2[2] * (0.1 + 0.8 * Math.random()), r2[1] + r2[3] * (0.1 + 0.8 * Math.random()));
        await sleep(160);
        if (await typing()) { await tap(195, 700); await sleep(120); }
        errF = await E('window.__TM_ERR__||""');
        if (errF) break;
        if (!Array.isArray(await pos())) { okF = false; break; }
      }
      chk('连续 20 次点击无异常', okF && !errF, errF ? String(errF).split('\n').slice(0, 2).join(' ⏎ ') : 'ok');

      // ========== Phase G：多机型（全新启动） ==========
      log('— Phase G 多机型');
      for (const [W, H] of [[360, 780], [414, 896]]) {
        const up = await boot(W, H);
        if (!up) { chk(`机型 ${W}x${H} 启动`, false); continue; }
        await tapBox('title', 0); await sleep(600);
        await tapBox('tower', 0); await sleep(700);
        await tapBox('vow', 0); await sleep(900);
        await clearDialogs();
        const q0 = await pos();
        const rect = await S('(function(){var r=window.__DOMSHIM__.document.getElementById("game")._rect;return r?[r.left,r.top,r.w,r.h]:null})()');
        if (rect) await tap(rect[0] + rect[2] * 0.25, rect[1] + rect[3] * 0.75);
        await sleep(1400); await clearDialogs();
        const q1 = await pos();
        chk(`机型 ${W}x${H} 可开局并走动`, Array.isArray(q0) && Array.isArray(q1) && JSON.stringify(q0) !== JSON.stringify(q1),
          `${JSON.stringify(q0)} → ${JSON.stringify(q1)}`);
      }
      await send('Emulation.setDeviceMetricsOverride', { width: 388, height: 837, deviceScaleFactor: 2, mobile: true });
    }

    const hard = rows.filter((r) => !r.soft);
    const bad = hard.filter((r) => !r.ok);
    log('');
    log(`自测：${hard.filter((r) => r.ok).length}/${hard.length} 通过` + (bad.length ? '  ❌' : '  ✅'));
    const softBad = rows.filter((r) => r.soft && !r.ok).length;
    if (softBad) log(`（另有 ${softBad} 条提示级未通过）`);
    if (bad.length) { log('截图目录：' + OUT); process.exitCode = 1; }
    else if (!KEEP) { try { fs.rmSync(OUT, { recursive: true, force: true }); } catch (e) {} }
  } catch (e) {
    log('[selftest] 异常：' + (e && e.message));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
  }
})();
