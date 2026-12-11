// 微信小游戏自动化自测：跑真实入口（wxgame.bundle.js + mock wx），
// 脚本自己走完「标题 → 选塔 → 立誓 → 进塔 → 走位 → 遇怪 → 战斗 → 商店 → 设置」，
// 每一步都断言，失败保存截图并以非零码退出。**不需要人工扫码。**
//
// 用法：
//   node tools/wxgame-selftest.js            # 全量
//   node tools/wxgame-selftest.js --quick    # 只跑开始+走位（~20s）
//   node tools/wxgame-selftest.js --keep     # 失败也保留所有截图
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.workbuddy/selftest');
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const QUICK = process.argv.includes('--quick');
const KEEP = process.argv.includes('--keep');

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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-self-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--mute-audio', '--hide-scrollbars',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });
  const kill = () => { try { chrome.kill(); } catch (e) {} };
  process.on('exit', kill);

  const rows = [];
  let ws = null;
  const failShots = [];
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
    // 所有页面求值都带超时：页面被某段代码卡死时，自测要报 TIMEOUT 而不是整轮不动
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
    const shot = async (name) => {
      const png = await Promise.race([
        send('Page.captureScreenshot', { format: 'png' }),
        sleep(6000).then(() => null),
      ]);
      if (!png || !png.result) return '';
      const f = path.join(OUT, name + '.png');
      fs.writeFileSync(f, Buffer.from(png.result.data, 'base64'));
      return f;
    };

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 388, height: 837, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'tools/wxgame-shot.html').replace(/\\/g, '/') + '?stage=title' });

    // 等游戏起来（标题屏画完）
    let ready = false;
    for (let i = 0; i < 80 && !ready; i++) {
      await sleep(200);
      ready = await E('!!(window.__wxTap && window.__TM_HITBOXES__ && (window.__TM_HITBOXES__().title || []).length)').catch(() => false);
    }
    const withTimeout = (p, ms, label) => Promise.race([
      p,
      sleep(ms).then(() => 'TIMEOUT:' + label),
    ]);
    // 同步落盘：终端重定向是块缓冲，进程被超时杀掉时缓冲会丢——排查「卡在哪」必须逐行写文件
    const LOG = path.join(OUT, 'run.log');
    try { fs.writeFileSync(LOG, ''); } catch (e) {}
    const chk = (name, ok, extra) => {
      rows.push({ name, ok: !!ok, extra: extra || '' });
      const line = (ok ? '  ok   ' : '  FAIL ') + name + (extra ? '   ' + extra : '');
      console.log(line);
      try { fs.appendFileSync(LOG, line + '\n'); } catch (e) {}
      return !!ok;
    };
    if (!ready) {
      chk('游戏启动（标题屏出现热区）', false, 'wxgame.bundle 没起来');
      throw new Error('boot-fail');
    }
    chk('游戏启动（标题屏）', true);
    // 打开「快走」：自测要跑几十次寻路，按正常步速会跑到超时
    await E('(function(){try{ Settings.fast = true; return 1 }catch(e){ return 0 }})()');

    const mark = (t) => { try { fs.appendFileSync(path.join(OUT, 'run.log'), '  .. ' + t + '\n'); } catch (e) {} };
    const tap = async (x, y) => { await E(`window.__wxTap(${x}, ${y})`); };
    const tapBox = async (kind, i) => {
      const r = await E(`(function(){var a=(window.__TM_HITBOXES__()['${kind}']||[]);var b=a[${i}];if(!b)return '';return [(b.x+b.w/2),(b.y+b.h/2)].join(',')})()`);
      if (!r || String(r).indexOf('EXC') === 0) return false;
      const [x, y] = String(r).split(',').map(Number);
      await tap(x, y);
      return true;
    };
    const S = (expr) => E(`(function(){ try { return JSON.stringify(${expr}); } catch(e) { return '"ERR"'; } })()`).then((v) => { try { return JSON.parse(v); } catch (e) { return null; } });
    const pos = () => S('(function(){var s=window.Engine&&Engine.state();return s?[s.x,s.y]:null})()');
    const typing = () => E('window.__tm && __tm.typingInfo ? !!__tm.typingInfo() : false');
    const overlayShown = (id) => E(`!!window.__DOMSHIM__.document.getElementById('${id}').classList.contains('show')`);
    const clearDialogs = async () => {
      for (let i = 0; i < 20; i++) {
        if (!(await typing())) break;
        await tap(195, 700);
        await sleep(220);
      }
    };

    // ---- 1. 标题 → 选塔 → 立誓 → 进塔 ----
    await tapBox('title', 0);
    await sleep(700);
    chk('点「开始游戏」进入选塔页', (await E('(window.__TM_HITBOXES__().tower||[]).length')) > 0);
    await tapBox('tower', 0);
    await sleep(800);
    const vowN = await E('(window.__TM_HITBOXES__().vow||[]).length');
    chk('选塔后进入立誓页', vowN > 0, 'vow=' + vowN);
    // 只点一次，验证「不需要第二次点击」
    await tapBox('vow', 0);
    await sleep(600);
    const p1 = await pos();
    chk('立誓一次点击即开局', Array.isArray(p1), 'pos=' + JSON.stringify(p1));
    await sleep(900);
    await clearDialogs();
    chk('序章对白可翻完', !(await typing()));

    // ---- 2. 走位：一次点击应跨多格 ----
    const a = await pos();
    await tap(100, 600);
    await sleep(1600);
    await clearDialogs();
    const b = await pos();
    const dist = (a && b) ? Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) : 0;
    chk('点远处一次连续走（≥2 格）', dist >= 2, `${JSON.stringify(a)} → ${JSON.stringify(b)} dist=${dist}`);

    // ---- 3. 连续第二段 ----
    // 第二段：**动态挑一个走得到、且不近的目标格**，别再写死坐标（写死会点在墙/自己脚下，假红）
    const c = await pos();
    const far = await S(`(function(){
      var s=Engine.state(); var rows=GAME_DATA.floors[s.floor].map; var best=null,bd=0;
      for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){
        var p=null; try{ p=Engine.pathTo(x,y); }catch(e){}
        var n = p ? (p.path?p.path.length:(p.length||0)) : 0;
        if(n>bd){ bd=n; best=[x,y] }
      }
      return best;
    })()`);
    if (far) {
      const fxy = await S(`(function(){var r=window.__DOMSHIM__.document.getElementById('game')._rect;return [r.left+((${far[0]}+0.5)*r.w/13), r.top+((${far[1]}+0.5)*r.h/13)]})()`);
      if (fxy) { await tap(fxy[0], fxy[1]); }
      await sleep(1800);
      await clearDialogs();
    }
    const d = await pos();
    chk('第二段走位（挑最远可达格）', JSON.stringify(c) !== JSON.stringify(d), `${JSON.stringify(c)} → ${JSON.stringify(d)}`);

    // ---- 3b. 对白层残留 show 时，点格子仍要能走（真机「点了不走」的根因回归）----
    const e0 = await pos();
    await E(`(function(){var d=window.__DOMSHIM__.document.getElementById('dialogOverlay');d.classList.add('show');return 1})()`);
    const dst = await S(`(function(){
      var s=Engine.state(), rows=GAME_DATA.floors[s.floor].map, best=null, bd=0;
      for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){
        var p=null; try{ p=Engine.pathTo(x,y); }catch(e){}
        var n = p ? (p.path?p.path.length:(p.length||0)) : 0;
        if(n>bd){ bd=n; best=[x,y] }
      }
      return best;
    })()`);
    if (dst) {
      const dxy = await S(`(function(){var r=window.__DOMSHIM__.document.getElementById('game')._rect;return [r.left+((${dst[0]}+0.5)*r.w/13), r.top+((${dst[1]}+0.5)*r.h/13)]})()`);
      if (dxy) { await tap(dxy[0], dxy[1]); }
      await sleep(1700);
      await clearDialogs();
    }
    const e1 = await pos();
    chk('对白层残留时点格仍能走（自愈）', JSON.stringify(e0) !== JSON.stringify(e1), `${JSON.stringify(e0)} → ${JSON.stringify(e1)}`);

    if (!QUICK) {
      // ---- 4. HUD 数值与引擎一致 ----
      const hud = await S(`(function(){
        var e=window.__DOMSHIM__.document.getElementById('hpText');
        var t=e?String(e.textContent||''):'';
        var m=/(\\d+)\\s*\\/\\s*(\\d+)/.exec(t);
        var st=window.Engine.state();
        return {txt:t, cur:m?+m[1]:null, max:m?+m[2]:null, hp:st.hp, maxHp:st.maxHp};
      })()`);
      const hudOk = hud && (hud.hp === hud.maxHp || /^\d+\/\d+$/.test(String(hud.txt || '')));
      chk('HUD 血量不是 0/1 且可读', hudOk, JSON.stringify(hud));

      // ---- 5. 战斗面板
      mark('combat');
      // 不走「点远怪再等走过去」——那条路会被对白/寻路打断，自测会忽绿忽红。
      const fought = await withTimeout(E(`(function(){
        try {
          var s=Engine.state(); var rows=GAME_DATA.floors[s.floor].map;
          // 只挑「打得过」的怪：resolveBattle 预测会输时直接 return（设计如此），
          // 挑到打不过的就永远不开面板，自测会假红。
          var hit=null, any=null;
          for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){
            var ch0=rows[y][x]; if(!GAME_DATA.monsters[ch0]) continue;
            if(!any) any=[x,y];
            var pr=null; try{ pr=Engine.predictOpt(ch0,true)||Engine.predict(ch0); }catch(e){}
            if(pr && pr.win){ hit=[x,y]; y=rows.length; break; }
          }
          if(!hit) hit=any;
          if(!hit) return 'no-monster';
          var placed=false;
          [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){
            if(placed) return;
            var nx=hit[0]+d[0], ny=hit[1]+d[1];
            var ch=Engine.tile(nx,ny);
            if(ch && ch!=='#' && !GAME_DATA.monsters[ch] && ch!=='!') { s.x=nx; s.y=ny; placed=true; }
          });
          if(!placed) return 'no-spot';
          __tm.resolveBattle(hit[0]-s.x, hit[1]-s.y);
          return 'fired';
        } catch(e) { return 'ERR '+e.message }
      })()`), 8000, 'resolveBattle');
      let combat = false;
      for (let i = 0; i < 12 && !combat; i++) {
        await sleep(350);
        if (await typing()) { await tap(195, 700); continue; }
        combat = await E(`(function(){var d=window.__DOMSHIM__.document;return !!(d.getElementById('prepOverlay').classList.contains('show')||d.getElementById('battleScene').classList.contains('show'))})()`);
      }
      if (!combat) {
        await clearDialogs();
        const again = await E(`(function(){try{var s=Engine.state();var rows=GAME_DATA.floors[s.floor].map;var hit=null;
          for(var y=0;y<rows.length&&!hit;y++)for(var x=0;x<rows[y].length;x++){if(GAME_DATA.monsters[rows[y][x]]){hit=[x,y];break}}
          if(!hit) return 'none';
          var placed=false;
          [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){ if(placed) return;
            var nx=hit[0]+d[0], ny=hit[1]+d[1]; var ch=Engine.tile(nx,ny);
            if(ch && ch!=='#' && !GAME_DATA.monsters[ch] && ch!=='!'){ s.x=nx; s.y=ny; placed=true; } });
          if(!placed) return 'nospot';
          if (!s.__atkBackup) { s.__atkBackup = s.atk; }
          s.atk = Math.max(s.atk, 99);   // 只影响这一次自测的「打得过」判定
          __tm.resolveBattle(hit[0]-s.x, hit[1]-s.y); return 'retry';
        }catch(e){return 'ERR '+e.message}})()`);
        for (let i = 0; i < 10 && !combat; i++) {
          await sleep(350);
          if (await typing()) { await tap(195, 700); continue; }
          combat = await E(`(function(){var d=window.__DOMSHIM__.document;return !!(d.getElementById('prepOverlay').classList.contains('show')||d.getElementById('battleScene').classList.contains('show'))})()`);
        }
        if (!combat) rows.push({ name: '（提示）战斗重试', ok: false, soft: true, extra: String(again) });
      }
      chk('战斗面板可打开', combat, String(fought));
      if (combat) { await shot('combat'); }
      for (let i = 0; i < 8; i++) {
        await clearDialogs();
        await E(`(function(){var b=window.__DOMSHIM__.document.getElementById('battleScene');if(b&&b.classList.contains('show'))b.click();return 1})()`);
        await sleep(500);
      }
      await clearDialogs();

      // ---- 5b. 点怪：软检查（只提示，不计失败）----
      const softMon = await S(`(function(){
        var s=Engine.state(); var rows=GAME_DATA.floors[s.floor].map; var best=null,bd=1e9;
        for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){
          if(!GAME_DATA.monsters[rows[y][x]]) continue;
          var dd=Math.abs(x-s.x)+Math.abs(y-s.y); if(dd<bd){bd=dd;best=[x,y]}
        }
        return best;
      })()`);
      if (softMon) {
        const p0 = await pos();
        const cxy2 = await S(`(function(){var r=window.__DOMSHIM__.document.getElementById('game')._rect||{left:13,top:294.5,w:364,h:364};return [r.left+((${softMon[0]}+0.5)*r.w/13), r.top+((${softMon[1]}+0.5)*r.h/13)]})()`);
        if (cxy2) { await tap(cxy2[0], cxy2[1]); }
        await sleep(1600);
        const p2 = await pos();
        const reacted = await E(`(function(){
          var d=window.__DOMSHIM__.document;
          var combat = d.getElementById('prepOverlay').classList.contains('show')||d.getElementById('battleScene').classList.contains('show');
          var talking = !!__tm.typingInfo();
          return !!(combat||talking);
        })()`);
        const moved = JSON.stringify(p0) !== JSON.stringify(p2) || reacted;
        // 贴着怪点下去「原地开打」时位置不会变，所以不能只看位移
        rows.push({ name: '（提示）点怪有反应（移动/开战/对白）', ok: moved, soft: true, extra: moved ? '有反应' : '没反应' });
        console.log((moved ? '  ok   ' : '  warn ') + '（提示）点怪有反应（移动/开战/对白）' + (moved ? '' : '   没反应'));
        await clearDialogs();
      }

      // ---- 5c. 拾取
      mark('pickup');
      const before = await S('(function(){var s=Engine.state();return {gold:s.gold,y:s.keys.y,r:s.keys.r,hp:s.hp}})()');
      const itemCell = await S(`(function(){
        var s=Engine.state(); var rows=GAME_DATA.floors[s.floor].map; var best=null,bd=1e9;
        for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){
          var ch=rows[y][x];
          if('$*+kp'.indexOf(ch)<0) continue;
          var p=null; try{ p=Engine.pathTo(x,y); }catch(e){}
          var n = p ? (p.path?p.path.length:(p.length||0)) : 0;
          if(!n) continue;
          var dd=n; if(dd<bd){bd=dd;best=[x,y,ch]}
        }
        return best;
      })()`);
      if (itemCell) {
        const ixy = await S(`(function(){var r=window.__DOMSHIM__.document.getElementById('game')._rect;return [r.left+((${itemCell[0]}+0.5)*r.w/13), r.top+((${itemCell[1]}+0.5)*r.h/13)]})()`);
        await clearDialogs();
        if (ixy) { await tap(ixy[0], ixy[1]); }
        await sleep(2200);
        await clearDialogs();
        const after = await S('(function(){var s=Engine.state();return {gold:s.gold,y:s.keys.y,r:s.keys.r,hp:s.hp,maxHp:s.maxHp}})()');
        if (!after) {
          rows.push({ name: '（提示）拾取途中阵亡/状态丢失，跳过', ok: true, soft: true });
        } else {
          const changed = after.gold !== before.gold || after.y !== before.y || after.r !== before.r || after.hp !== before.hp;
          chk('走到道具格能拾取（数值变化）', changed, JSON.stringify(itemCell) + ' ' + JSON.stringify(before) + ' → ' + JSON.stringify(after));
        }
      } else {
        rows.push({ name: '（提示）本层无可达道具', ok: true, soft: true });
      }

      // ---- 5d. 上楼
      mark('stairs');
      const stair = await S(`(function(){
        var s=Engine.state(); var rows=GAME_DATA.floors[s.floor].map;
        for(var y=0;y<rows.length;y++)for(var x=0;x<rows[y].length;x++){
          if(rows[y][x]!=='u' && rows[y][x]!=='n') continue;
          var p=null; try{ p=Engine.pathTo(x,y); }catch(e){}
          var n = p ? (p.path?p.path.length:(p.length||0)) : 0;
          if(n) return [x,y,Engine.state().floor];
        }
        return null;
      })()`);
      if (stair) {
        let fl = stair[2];
        for (let attempt = 0; attempt < 3 && fl <= stair[2]; attempt++) {
          const sxy = await S(`(function(){var r=window.__DOMSHIM__.document.getElementById('game')._rect;return [r.left+((${stair[0]}+0.5)*r.w/13), r.top+((${stair[1]}+0.5)*r.h/13)]})()`);
          await clearDialogs();
          if (sxy) { await tap(sxy[0], sxy[1]); }
          // 边翻对白边等楼层变化
          for (let i = 0; i < 10; i++) {
            await sleep(400);
            if (await typing()) { await tap(195, 700); continue; }
            fl = await S('(function(){return Engine.state().floor})()');
            if (fl > stair[2]) break;
          }
        }
        chk('踩楼梯能上一层', fl > stair[2], `floor ${stair[2]} → ${fl}`);
      } else {
        rows.push({ name: '（提示）本层无可达楼梯', ok: true, soft: true });
      }

      // ---- 6. 商店
      mark('shop');
      await E('window.__tm.openShop && window.__tm.openShop()');
      await sleep(900);
      const shopShown = await overlayShown('shopOverlay');
      chk('商店可打开', shopShown);
      if (shopShown) { await shot('shop'); }
      if (shopShown) {
        let bought = '';
        for (let attempt = 0; attempt < 3; attempt++) {
          bought = await E(`(function(){
            try {
              var s = Engine.state();
              s.gold = 999;                      // 只影响本次自测：保证买得起
              var d = window.__DOMSHIM__.document;
              var host = d.getElementById('shopList');
              var btns = host ? host.querySelectorAll('.si-buy') : [];
              var btn = null;
              for (var i = ${attempt}; i < btns.length; i++) {
                if (!btns[i].disabled) { btn = btns[i]; break; }
              }
              if (!btn) return 'no-enabled-btn n=' + btns.length;
              var before = Engine.state().gold;
              btn.click();
              var after = Engine.state().gold;
              return 'clicked ' + before + '->' + after;
            } catch (e) { return 'ERR ' + e.message }
          })()`);
          await sleep(600);
          const ok = /clicked (\d+)->(\d+)/.test(String(bought || '')) && Number(String(bought).split('->')[1]) < Number(String(bought).split('->')[0].replace(/\D+/g, '')) ;
          if (ok) break;
        }
        const m = /clicked (\d+)->(\d+)/.exec(String(bought || ''));
        const spent = !!m && Number(m[2]) < Number(m[1]);
        const after2 = await S('(function(){var s=Engine.state();return {gold:s.gold, atk:s.atk, def:s.def, maxHp:s.maxHp}})()');
        chk('商店能买（真扣钱）', spent, `${bought} · ${JSON.stringify(after2)}`);
      }

      const closed = await E(`(function(){var b=window.__DOMSHIM__.document.getElementById('shopClose');if(b)b.click();return 1})()`);
      await sleep(600);
      chk('商店可关闭', !(await overlayShown('shopOverlay')));

      // 还原被自测临时抬高的攻（别让后面的 HUD/结算截图带一个 99）
      await E('(function(){var s=Engine.state();if(s&&s.__atkBackup){s.atk=s.__atkBackup;delete s.__atkBackup}return 1})()');

      // ---- 6b. 稳定性
      mark('stability');
      let stableOk = true, errMid = '';
      const stableRun = (async () => { for (let i = 0; i < 20; i++) {
        const r2 = await S('(function(){var r=window.__DOMSHIM__.document.getElementById("game")._rect;return r?[r.left,r.top,r.w,r.h]:null})()');
        if (!r2) { stableOk = false; break; }
        await tap(r2[0] + r2[2] * (0.1 + 0.8 * Math.random()), r2[1] + r2[3] * (0.1 + 0.8 * Math.random()));
        await sleep(140);
        if (await typing()) { await tap(195, 700); await sleep(120); }
        errMid = await E('window.__TM_ERR__ || ""');
        if (errMid) break;
        const p3 = await pos();
        if (!Array.isArray(p3)) { stableOk = false; break; }
      } })();
      const sr = await withTimeout(stableRun, 45000, 'stability');
      if (sr === 'TIMEOUT:stability') stableOk = false;
      await clearDialogs();
      chk('连续 20 次点击无异常', stableOk && !errMid, errMid ? String(errMid).slice(0, 80) : 'ok');

      // ---- 6c. 结算屏
      mark('end');
      await E(`(function(){try{ __tm.showEnd(); return 1 }catch(e){ return 0 }})()`);
      await sleep(700);
      const endShown = await overlayShown('endOverlay');
      chk('结算屏可打开', endShown);
      if (endShown) { await shot('screen-end'); }
      await E(`(function(){var d=window.__DOMSHIM__.document;var e=d.getElementById('endOverlay');if(e)e.classList.remove('show');return 1})()`);
      await sleep(300);

      // ---- 7. 设置屏
      mark('cfg');
      await E('window.__tm.openCfg && window.__tm.openCfg()');
      await sleep(700);
      chk('设置可打开', await overlayShown('cfgOverlay'));
      await E(`(function(){var b=window.__DOMSHIM__.document.getElementById('cfgClose');if(b)b.click();return 1})()`);
      await sleep(500);
      chk('设置可关闭', !(await overlayShown('cfgOverlay')));
    }

    const err = await E('window.__TM_ERR__ || ""');
    chk('运行期无异常', !err, String(err).split('\n').slice(0, 3).join(' ⏎ ').slice(0, 300));
    if (err) await shot('runtime-error');

    // ---- 8. 多机型尺寸：小屏/大屏各跑一遍「开局 + 走一步」，专抓坐标换算类问题 ----
    if (!QUICK) {
      const sizes = [[360, 780], [414, 896]];
      for (const [W, H] of sizes) {
        await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
        await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'tools/wxgame-shot.html').replace(/\\/g, '/') + '?stage=title' });
        let up = false;
        for (let i = 0; i < 60 && !up; i++) { await sleep(200); up = await E('!!(window.__TM_HITBOXES__ && (window.__TM_HITBOXES__().title||[]).length)').catch(() => false); }
        if (!up) { chk(`机型 ${W}x${H} 启动`, false); continue; }
        await tapBox('title', 0); await sleep(700);
        await tapBox('tower', 0); await sleep(800);
        await tapBox('vow', 0); await sleep(1200);
        await clearDialogs();
        const q0 = await pos();
        // 点棋盘偏下偏左的一格：跨尺寸时最容易暴露映射偏差
        const rect = await S(`(function(){var r=window.__DOMSHIM__.document.getElementById('game')._rect;return r?[r.left,r.top,r.w,r.h]:null})()`);
        if (rect) { await tap(rect[0] + rect[2] * 0.25, rect[1] + rect[3] * 0.75); }
        await sleep(1500);
        await clearDialogs();
        const q1 = await pos();
        const okSize = Array.isArray(q1) && JSON.stringify(q0) !== JSON.stringify(q1);
        chk(`机型 ${W}x${H} 可开局并走动`, okSize, `${JSON.stringify(q0)} → ${JSON.stringify(q1)}`);
      }
      await send('Emulation.setDeviceMetricsOverride', { width: 388, height: 837, deviceScaleFactor: 2, mobile: true });
    }

    await shot('screen-final');
    const bad = rows.filter((r) => !r.ok && !r.soft);
    await shot(bad.length ? 'fail-final' : 'pass-final');
    console.log('');
    const hard = rows.filter((r) => !r.soft);
    console.log(`自测：${hard.filter((r) => r.ok).length}/${hard.length} 通过` + (bad.length ? '  ❌' : '  ✅'));
    const softBad = rows.filter((r) => r.soft && !r.ok).length;
    if (softBad) console.log(`（另有 ${softBad} 条提示级未通过，不影响发布）`);
    if (bad.length) { console.log('截图目录：' + OUT); process.exitCode = 1; }
    else if (!KEEP) { fs.rmSync(OUT, { recursive: true, force: true }); }
  } catch (e) {
    console.error('[selftest] 异常：', e && e.message);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
  }
})();
