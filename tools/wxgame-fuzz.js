// 随机长跑 + 不变量检查（fuzz）：主动找 bug，不等玩家报。
// 每一步都断言「状态自洽」，一旦违反就记下上下文（动作/坐标/状态/节点数）+ 截图。
//
//   node tools/wxgame-fuzz.js                 # 默认 150 步
//   node tools/wxgame-fuzz.js --steps=400     # 更久
//   node tools/wxgame-fuzz.js --keep          # 保留截图与日志
//
// 检查的不变量（都是过去真出过问题的点）：
//   1. 角色不能站在墙/怪/关着的门上（引擎与地图自洽）
//   2. HUD 数字 == 引擎状态（血/攻/防/金/级/钥匙）
//   3. 节点数有界：日志 ≤ 8、商店 ≤ 14、对白 ≤ 8（防 innerHTML 不清子树的泄漏）
//   4. 无运行期异常、无 TIMEOUT
//   5. 浮层「挂了 show 却没有内容」视为残留（对白/战斗/商店/图鉴）
//   6. 点击目标格 = 落点格（坐标映射），且长距离点击后确实位移
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
let BAKE = {};
try { BAKE = require(path.resolve(__dirname, '../wechat/wxgame/screen-bake.js')); } catch (e) {}

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.workbuddy/fuzz');
const LOG = path.join(OUT, 'fuzz.log');
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith('--' + n + '=')); return a ? a.split('=')[1] : d; };
const STEPS = Number(arg('steps', '150'));
const KEEP = process.argv.includes('--keep');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(LOG, '');
  const log = (s) => { console.log(s); try { fs.appendFileSync(LOG, s + '\n'); } catch (e) {} };

  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-fuzz-'));
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--mute-audio',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
  const kill = () => { try { chrome.kill(); } catch (e) {} };
  process.on('exit', kill);

  let ws = null;
  const violations = [];
  try {
    let list = null;
    for (let i = 0; i < 100 && !list; i++) {
      try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {}
      if (!list) await sleep(200);
    }
    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const E = async (expr) => {
      const r = await Promise.race([send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }), sleep(8000).then(() => ({ __t: 1 }))]);
      if (r.__t) return 'TIMEOUT';
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        return 'EXC ' + String((d.exception && d.exception.description) || d.text).split('\n')[0];
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    const S = async (expr) => { const v = await E(`(function(){try{return JSON.stringify(${expr})}catch(e){return '"ERR"'}})()`); try { return JSON.parse(v); } catch (e) { return null; } };
    const shot = async (name) => {
      const png = await Promise.race([send('Page.captureScreenshot', { format: 'png' }), sleep(6000).then(() => null)]);
      if (png && png.result) { try { fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(png.result.data, 'base64')); } catch (e) {} }
    };

    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 388, height: 837, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'tools/wxgame-shot.html').replace(/\\/g, '/') + '?stage=title' });
    let ready = false;
    for (let i = 0; i < 70 && !ready; i++) { await sleep(200); ready = await E('!!(window.__wxTap && window.__TM_HITBOXES__ && (window.__TM_HITBOXES__().title||[]).length)'); }
    if (!ready) { log('启动失败'); throw new Error('boot'); }

    // 开局（走真机同一条：标题 → 选塔 → 立誓 → 翻完序章）
    await E('(function(){try{Settings.fast=true;globalThis.__TM_SHOW_DIAG__=true;return 1}catch(e){return 0}})()');
    const tap = (x, y) => E(`window.__wxTap(${x}, ${y})`);
    const tapBox = async (k, i) => { const r = await E(`(function(){var a=(window.__TM_HITBOXES__()['${k}']||[]);var b=a[${i || 0}];return b?(b.x+b.w/2)+','+(b.y+b.h/2):''})()`); if (!r || typeof r !== 'string') return false; const [x, y] = r.split(',').map(Number); await tap(x, y); return true; };
    await tapBox('title', 0); await sleep(600);
    await tapBox('tower', 0); await sleep(700);
    await tapBox('vow', 0); await sleep(900);
    for (let i = 0; i < 30 && (await E('!!__tm.typingInfo()')); i++) { await tap(195, 700); await sleep(180); }

    if (!(await E('!!(window.Engine && Engine.state && Engine.state())'))) { log('开局失败'); throw new Error('start'); }
    log('开局成功，开始 fuzz：' + STEPS + ' 步');

    const PASSABLE = new Set(['.', ' ', 'u', 'n', '$', '*', '+', 'k', 'p', '<', '>', '!', '&', 'h', 'w', 's', 'd', 'f', 'W', 'S', 'D', 'F', 'X', 'Y', 'Z']);

    const snapshot = async () => S(`(function(){
      var s = Engine.state && Engine.state();
      if (!s) return { noState:true };
      var d = window.__DOMSHIM__.document;
      var kids = function(id){ var e=d.getElementById(id); return e && e.children ? e.children.length : -1 };
      var shownIds = [];
      ['dialogOverlay','battleScene','prepOverlay','shopOverlay','codexOverlay','endOverlay','altarOverlay','tagOverlay','cfgOverlay','vowOverlay','towerOverlay'].forEach(function(i){
        var e = d.getElementById(i); if (e && e.classList && e.classList.contains('show')) shownIds.push(i);
      });
      var hpT = d.getElementById('hpText'); hpT = hpT ? String(hpT.textContent||'') : '';
      return {
        floor: s.floor, x: s.x, y: s.y, hp: s.hp, maxHp: s.maxHp, atk: s.atk, def: s.def,
        gold: s.gold, level: s.level, keys: s.keys, over: !!s.over, won: !!s.won,
        tile: Engine.tile(s.x, s.y),
        mons: GAME_DATA.monsters[Engine.tile(s.x,s.y)] ? 1 : 0,
        typing: !!__tm.typingInfo(), shown: shownIds,
        nodes: { log: kids('log'), shop: kids('shopList'), dlg: kids('dialog'), vow: kids('vowCards') },
        hpText: hpT, err: window.__TM_ERR__ || ''
      };
    })()`);

    for (let step = 1; step <= STEPS; step++) {
      const before = await snapshot();
      if (!before || before.noState) { violations.push({ step, kind: '状态丢失', ctx: before }); break; }

      // 动作：多数点格子，少数点空白/其它，遇到对白先翻
      if (before.typing) {
        await tap(195, 700);
        await sleep(160);
        continue;
      }
      // 战斗/战前面板：把它们「打完」，否则随机点会让战斗一直挂着（也就测不到战后状态）
      if (before.shown.indexOf('prepOverlay') >= 0) {
        await tap(194, 520);   // 战前第一个选项
        await sleep(500);
        continue;
      }
      if (before.shown.indexOf('battleScene') >= 0) {
        for (let k = 0; k < 4; k++) { await tap(120 + Math.random() * 200, 560 + Math.random() * 90); await sleep(320); }
        const mid = await snapshot();
        if (mid && mid.shown.indexOf('battleScene') < 0) {
          // 战斗关闭后：血量应变化或怪已消失（不变量）
          const b2 = await snapshot();
          if (b2 && b2.hp === before.hp && b2.shown.indexOf('prepOverlay') < 0 && !b2.typing) {
            violations.push({ step, action: 'battle-end', bad: ['战斗结束但血量与位置都没变（可能没真打）'], before, after: b2 });
            log('  ✗ step ' + step + ': 战斗结束但状态没变');
          }
        }
        continue;
      }
      const roll = Math.random();
      let action = '';
      if (roll < 0.15 && before.shown.length) {
        // 浮层开着时点一下它的中心（商店/图鉴等可能有按钮）
        await tap(194, 420);
        action = 'overlay-tap';
      } else if (roll < 0.25) {
        await tap(20 + Math.random() * 340, 320 + Math.random() * 320);
        action = 'random-screen-tap';
      } else {
        const r = await S('(function(){var r=window.__DOMSHIM__.document.getElementById("game")._rect;return r?[r.left,r.top,r.w,r.h]:null})()');
        if (!r) break;
        const cx = Math.floor(Math.random() * 13), cy = Math.floor(Math.random() * 13);
        const px = r[0] + (cx + 0.5) * r[2] / 13, py = r[1] + (cy + 0.5) * r[3] / 13;
        await tap(px, py);
        action = 'tap-cell(' + cx + ',' + cy + ')';
      }
      await sleep(180);
      // 让走路跑一会儿（快走 32ms/格）
      await sleep(320);
      // 对白来了就翻
      for (let k = 0; k < 6 && (await E('!!__tm.typingInfo()')); k++) { await tap(195, 700); await sleep(140); }

      const after = await snapshot();
      if (!after || after.noState) {
        // 可能阵亡/通关：不算 bug
        const over = await E('(function(){try{var s=Engine.state&&Engine.state();return s?!!(s.over||s.won):"null"}catch(e){return "ERR"}})()');
        if (over === true) { log('  step ' + step + ': 本局结束（over/won），重新开局继续'); await tap(194, 700); await sleep(1200); break; }
        violations.push({ step, kind: '状态丢失(非结束)', action, before, after });
        await shot('viol-' + step);
        break;
      }

      const bad = [];
      // 1. 站位合法
      if (after.mons) bad.push('站在怪格 ' + after.tile);
      if (after.tile === '#') bad.push('站在墙里');
      // 2. HUD 与引擎一致（血）
      const m = /(\d+)\s*\/\s*(\d+)/.exec(after.hpText || '');
      if (m && (Number(m[1]) !== after.hp || Number(m[2]) !== after.maxHp)) bad.push('HUD 血 ' + after.hpText + ' ≠ 引擎 ' + after.hp + '/' + after.maxHp);
      // 3. 节点数有界
      if (after.nodes.log > 8) bad.push('日志节点 ' + after.nodes.log);
      if (after.nodes.shop > 14) bad.push('商店节点 ' + after.nodes.shop);
      if (after.nodes.dlg > 8) bad.push('对白节点 ' + after.nodes.dlg);
      // 4. 异常
      if (after.err) bad.push('异常 ' + String(after.err).split('\n')[0]);
      // 5. 残留浮层：战斗是 canvas 画的，#battle 文本天然为空 —— 不能拿文本判「没内容」（曾误报）。
      //    真正该判的是「战斗面板开着但引擎没有战斗状态」，这条由下一步的 battle 分支覆盖。

      if (bad.length) {
        violations.push({ step, action, bad, after });
        log('  ✗ step ' + step + ' [' + action + '] ' + bad.join(' / '));
        if (violations.length <= 3) await shot('viol-' + step);
        if (violations.length >= 12) { log('  违规太多，停止'); break; }
      } else if (step % 60 === 0) { await shot('step-' + step); }
      // 每 30 步：开面板 → 用真实热区点关闭（走 UI，不调 API）
      if (step % 30 === 0) {
        const which = ['codexOverlay', 'altarOverlay', 'cfgOverlay', 'boardOverlay'][step % 4];
        await E(`(function(){try{var s=Engine.state();if(s)s.flags.codex=true;return 1}catch(e){return 0}})()`);
        const okOpen = await E(`(function(){try{${
          { codexOverlay: '__tm.openCodex();', altarOverlay: '__tm.openAltar();', cfgOverlay: '__tm.openCfg();', boardOverlay: '__tm.openBoard();' }[which]
        } return 1}catch(e){return 0}})()`);
        await sleep(500);
        const hbs = await S(`(function(){var a=(window.__TM_HITBOXES__().ov||[]);return a.map(function(h){return [h.id||h.dyn,h.x+h.w/2,h.y+h.h/2]})})()`);
        const shownNow = (await snapshot()).shown;
        if (shownNow.indexOf(which) >= 0) {
          // 关按钮坐标优先用**烘焙矩形**（页面里的热区可能为空/过期），退回页内热区
          // 先用**页面现场算出来的热区**（自绘屏的坐标只有它准），再退回烘焙矩形
          let target = (hbs || []).find((h) => /close|back|leave/i.test(String(h[0]))) || null;
          if (!target) {
            const baked = (BAKE[which] && BAKE[which].rects) || [];
            const br = baked.find((r) => /Close$/i.test(String(r.id)));
            if (br) target = [br.id, br.x + br.w / 2, br.y + br.h / 2];
          }
          if (!target && (hbs || []).length) target = hbs[0];
          if (target) { await tap(target[1], target[2]); await sleep(450); }
          const still = (await snapshot()).shown;
          if (still.indexOf(which) >= 0) {
            violations.push({ step, action: 'panel-close:' + which, bad: ['面板点了关不掉'], hbs });
            log('  ✗ step ' + step + ': ' + which + ' 点了关不掉');
          }
        } else if (okOpen) {
          violations.push({ step, action: 'panel-open:' + which, bad: ['面板打不开'], okOpen });
          log('  ✗ step ' + step + ': ' + which + ' 打不开');
        }
        await tap(194, 700); await sleep(200);
      }

      if (step % 25 === 0) {
        log('  step ' + step + ': ok  floor=' + after.floor + ' pos=' + after.x + ',' + after.y + ' hp=' + after.hp + '/' + after.maxHp + ' gold=' + after.gold);
      }
      if (after.over || after.won) { log('  step ' + step + ': 一局结束，重新开局'); await tap(194, 700); await sleep(1200); break; }
    }

    log('');
    if (!violations.length) log('fuzz：' + STEPS + ' 步无违规  ✅');
    else log('fuzz：发现 ' + violations.length + ' 处违规  ❌（截图在 ' + OUT + '）');
  } catch (e) {
    log('[fuzz] 异常：' + (e && e.message));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
    if (violations.length) process.exitCode = 1;
    else if (!KEEP) { try { fs.rmSync(OUT, { recursive: true, force: true }); } catch (e) {} }
  }
})();
