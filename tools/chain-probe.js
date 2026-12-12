// 连续寻路 / 中断行径 / 选路教学 —— H5 真页验收（2026-12-11）
//
// 验三件事（都是这一轮新增的玩家可见行为）：
//   ① 点一个「路线上有怪」的格子：人一路走过去，路上三只锈鼠一只一只打完，最后停在目标格；
//   ② 走的途中右下角出现「中断行径」，按下就停（剩路不走），按钮自己收掉；
//   ③ 选路教学：脚下真有两条等长路时才教（第一层是单线，第二层「双厅」才有得选），
//      并且 `__tm.padDemo()` 给出的两条路确实一条有怪、一条没有。
//
// 用法：node tools/chain-probe.js
// 依赖：本机 Chrome/Edge；file:// 直接开 index.html（不依赖本地服务器）
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('! no chrome/edge'); process.exit(1); }

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

(async () => {
  const CDP = await new Promise((res) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const getJSON = (u) => new Promise((res, rej) => {
    http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
  });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-chain-'));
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
  const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const E = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      const d = r.result.exceptionDetails;
      throw new Error('page err: ' + String((d.exception && d.exception.description) || d.text).split('\n')[0]);
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 900, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/') + '?sharecode=U7XMLC2NKJ' });
  await sleep(2500);
  await E('try{localStorage.clear()}catch(e){}');
  await send('Page.reload');
  // 重载瞬间旧上下文还能回答求值（会假就位）：连续三次读到 ready 才算真的起来了
  let readyStreak = 0;
  for (let i = 0; i < 60 && readyStreak < 3; i++) {
    await sleep(300);
    let r = false;
    try { r = !!(await E("document.readyState === 'complete' && !!window.Engine && !!window.__tm && !!window.TouchGestures")); } catch (e) { r = false; }
    readyStreak = r ? readyStreak + 1 : 0;
  }

  // 直接把一局开起来（绕开标题页的动画与序章：这一段不是本轮要验的东西）
  const boot = await E(`(function(){
    try {
      document.querySelectorAll('.overlay.show').forEach(function(e){ e.classList.remove('show'); });
      window.Engine.newGame('none', { tower: 'rust', carry: true });
      var s = Engine.state();
      window.__tm.enterFloor(true);
      // 探针专用：给足攻防血，让「打三只锈鼠」这一段不因数值卡住（数值平衡不在本探针范围）
      s.atk = 8; s.def = 2; s.hp = 60; s.maxHp = 60;
      window.__tm.refreshHud();
      return s.floor + ',' + s.x + ',' + s.y;
    } catch (e) { return 'ERR ' + e.message; }
  })()`);
  console.log('[boot]', boot);

  // ---------- ① 连续寻路：点 (2,1)，路上先撞道口的老者、再撞三只锈鼠 ----------
  const before = await E(`(function(){var s=Engine.state();return JSON.stringify({x:s.x,y:s.y,hp:s.hp,gold:s.gold,atk:s.atk})})()`);
  console.log('[before]', before);
  const dismiss = async () => {
    let n = 0;
    for (let i = 0; i < 12; i++) {
      const shown = await E(`document.getElementById('dialogOverlay').classList.contains('show')`);
      if (!shown) break;
      await E(`document.getElementById('dialogOverlay').click()`);
      n++;
      await sleep(180);
    }
    return n;
  };
  // 这一路的账：点下去之前，目标格上就该写着几场、约掉多少血。
  // 站位借 (7,1)：入口那一格到 (2,1) 被道口老者挡着（链不认识 NPC），账要在「路真能直穿」的位置量。
  const tag = await E(`(function(){var s=Engine.state();var ox=s.x,oy=s.y;s.x=7;s.y=1;var t=__tm.chainTagOf(2,1);s.x=ox;s.y=oy;return t})()`);
  console.log('[tag]', tag);
  ok(!!tag && /^\d+ 场/.test(tag), `点 (2,1) 前目标格上的账（${tag}）`);
  ok(/^3 场/.test(tag || ''), '账里数到的场数就是路上那 3 只锈鼠');
  ok(/\+\d+💰/.test(tag || '') && /\+\d+✨/.test(tag || ''), `账上同时有金币与经验（${tag}）`);

  await E(`window.__tm.clickMove(2, 1)`);
  await sleep(300);
  ok(await E(`document.getElementById('walkStop').classList.contains('show')`), '走起来的同一刻，「中断行径」出现了');
  let dialogs = 0;
  let reached = false;
  for (let i = 0; i < 60; i++) {
    dialogs += await dismiss();
    if (await E(`(function(){var s=Engine.state();return s.x===2&&s.y===1})()`)) { reached = true; break; }
    await sleep(250);
  }
  const after = await E(`(function(){var s=Engine.state();return JSON.stringify({x:s.x,y:s.y,hp:s.hp,gold:s.gold})})()`);
  console.log('[after]', after, 'dialogs:', dialogs);
  const a = JSON.parse(after);
  ok(dialogs > 0, '路上撞到道口的老者，说了话（对白被点掉后继续走）');
  ok(reached, '人真的走到了目标格 (2,1)');
  ok(a.gold > JSON.parse(before).gold, '路上那几只怪被打了（金币变多了）');
  await sleep(250);   // 最后一步的 stopWalk 落在下一拍（105ms）
  ok(await E(`!document.getElementById('walkStop').classList.contains('show')`), '走完「中断行径」自己收掉了');

  // ---------- ①b 换层必须把上一条行程收干净（2026-12-11 用户报「刚进下一层还留着上一次行径的轨迹」）----------
  {
    // 从 (7,1) 点楼梯 (1,1)：一路打三只锈鼠、最后一格踏上楼，楼层在描着点串的时候切走
    await E(`(function(){var s=Engine.state();s.atk=9;s.def=3;s.hp=80;s.maxHp=80;s.x=7;s.y=1;__tm.refreshHud();return 1})()`);
    const f0 = await E(`Engine.state().floor`);
    await E(`window.__tm.clickMove(1,1)`);
    for (let i = 0; i < 40; i++) {
      dialogs = await dismiss();
      if ((await E(`Engine.state().floor`)) !== f0) break;
      await sleep(220);
    }
    await sleep(300);
    const landed = await E(`Engine.state().floor`);
    ok(landed !== f0, `从楼梯换层了（${f0} → ${landed}）`);
    const preview = await E(`JSON.stringify(window.Renderer.getRoutePreview())`);
    ok(preview === 'null', `新楼层没有残留的路线点串（getRoutePreview = ${preview}）`);
    ok(await E(`!window.__tm.walking()`), '换层后走位状态为空（不会接着朝旧坐标走）');
    ok(await E(`!document.getElementById('walkStop').classList.contains('show')`), '换层后中断按钮收掉');
    // 回到第 1 层继续后面的用例（用 devJump 换回，位置由引擎放在入口）
    await E(`(function(){ Engine.devJump(${f0}); window.__tm.enterFloor(false); var s=Engine.state(); s.atk=9;s.def=3;s.hp=80;s.maxHp=80; window.__tm.refreshHud(); return 1; })()`);
    await sleep(400);
    await dismiss();
  }

  // ---------- ② 中断行径 → 接着走 ----------
  await E(`window.__tm.clickMove(11, 8)`);
  await sleep(420);
  const walking = await E(`window.__tm.walking()`);
  ok(!!walking, '第二次指令在走');
  await E(`document.getElementById('walkStop').click()`);
  await sleep(120);
  const stopped1 = await E(`(function(){var s=Engine.state();return s.x+','+s.y})()`);
  await sleep(700);
  const stopped2 = await E(`(function(){var s=Engine.state();return s.x+','+s.y})()`);
  ok(stopped1 === stopped2, `按下就停住（${stopped1} → ${stopped2} 位置不再变）`);
  ok(await E(`!window.__tm.walking()`), '停住之后走位状态清空');
  // 停下后同一颗按钮变「接着走」：按一下按当前局面续上
  const resumeUi = await E(`(function(){var b=document.getElementById('walkStop');return JSON.stringify({show:b.classList.contains('show'),resume:b.classList.contains('resume'),t:(b.querySelector('.ws-t')||{}).textContent})})()`);
  console.log('[stop ui]', resumeUi);
  const RU = JSON.parse(resumeUi);
  ok(RU.show && RU.resume && RU.t === '接着走', '按钮原地变成「接着走」');
  ok(!!(await E(`window.__tm.resumeOffer()`)), '目标记着（resumeOffer 不为空）');
  // 12:4x：不再 8 秒过期——等 9 秒它还得在
  await sleep(9200);
  ok(await E(`(function(){var b=document.getElementById('walkStop');return b.classList.contains('show')&&b.classList.contains('resume')})()`),
    '9 秒后还在（不再过期，直到你点了别处）');
  // 位置：按钮在底栏里，不许和棋盘矩形相交（12:4x 挪位的目的就是这个）
  const geo = await E(`(function(){
    var b=document.getElementById('walkStop').getBoundingClientRect();
    var g=document.getElementById('game').getBoundingClientRect();
    var overlap = !(b.bottom<=g.top||b.top>=g.bottom||b.right<=g.left||b.left>=g.right);
    var box=document.getElementById('bottom').getBoundingClientRect();
    return JSON.stringify({parent:document.getElementById('walkStop').parentElement.id, overlap:overlap,
      inBottom:(b.top>=box.top-1&&b.bottom<=box.bottom+1), w:Math.round(b.width), h:Math.round(b.height)});
  })()`);
  console.log('[btn geo]', geo);
  const BG = JSON.parse(geo);
  ok(BG.parent === 'bottom', '按钮在底栏里（不是浮在棋盘上）');
  ok(!BG.overlap, '按钮与棋盘矩形不相交（永不盖格子）');
  ok(BG.inBottom, '按钮完整落在底栏范围内');
  // 项目自己的触控尺寸口径：短边 ≥30 或长边 ≥88（见 main.js 那段 tapTip 注释）
  ok(BG.h >= 30 || BG.w >= 88, `触控尺寸够（${BG.w}×${BG.h}）`);
  await E(`document.getElementById('walkStop').click()`);
  await sleep(350);
  ok(await E(`window.__tm.walking()`), '按「接着走」真的又走起来了');
  await E(`document.getElementById('walkStop').click()`);   // 收尾：再停一次，别让后面的用例带着走
  await sleep(200);
  await E(`window.__tm.stopWalkNow()`);
  await sleep(150);

  // ---------- ③ 选路教学：进层第一眼不打断，走到真有分岔的地方才教 ----------
  // 2026-12-12：第 1 层里其实有真分岔（左侧小房间：绕 2 步能捡大血瓶，直走空手），
  // 所以判据不再是「第 1 层永远不弹」，而是「入口那条单线走廊上不弹」——教学一旦在弹出的
  // 位置用不上，就成了用户说的「没有必须要用的感觉」。
  const f1 = await E(`(function(){var s=Engine.state(); s.x=6; s.y=11; return JSON.stringify(__tm.padDemo());})()`);
  ok(f1 === 'null', '第 1 层入口（单线走廊）不弹选路教学');
  // 第三课：圆盘只亮一个方向时说一句「这一格没得选」
  const pad1 = await E(`(function(){
    var s=Engine.state(); s.x=6; s.y=11;
    var r = (window.TouchGestures && window.TouchGestures.__debugRoute) ? window.TouchGestures.__debugRoute(6,9) : 'no-api';
    if (window.TouchGestures && window.TouchGestures.__releaseRoute) window.TouchGestures.__releaseRoute();
    var g=document.getElementById('guideText');
    return JSON.stringify({ r: r && r.avail ? r.avail.join('/') : r, seen: __tm.Tips.seen('pad1'), guide:(g&&g.textContent)||'' });
  })()`);
  console.log('[pad1]', pad1);
  const P1 = JSON.parse(pad1);
  // 2026-12-12：方向键语义改成「玩家脚下第一步」+ 允许 3 步绕行 ⇒ 同一目标可能亮两三个扇面
  // （这正是用户要的）。「只亮一边」的例子改用真走廊：(6,11) 到 (6,9) 左右都是墙，只有向上。
  ok(P1.r === 'up', `单路目标只亮一个方向（实得 ${P1.r}）`);
  ok(P1.seen && /只有一条路/.test(P1.guide), `只亮一边时说了「这一格只有一条路」（提示条：${P1.guide}）`);
  await E(`(function(){ Engine.devJump(1); window.__tm.enterFloor(false); var s=Engine.state(); s.keys={y:5,r:1}; s.atk=9; s.def=3; s.hp=80; s.maxHp=80; window.__tm.refreshHud(); return 1; })()`);
  await sleep(400);
  const pos2 = await E(`(function(){var s=Engine.state();return s.floor+','+s.x+','+s.y})()`);
  // 别写死格子（地图一改就失效）：扫这一层的可站格，找第一个真能教的分岔
  const placed = await E(`(function(){
    var s=Engine.state();
    var m=s.maps[s.floor];
    var ox=s.x, oy=s.y;
    for (var y=0;y<m.length;y++) for (var x=0;x<m[0].length;x++){
      if ('.@'.indexOf(m[y][x])<0) continue;
      if (Math.abs(x-ox)+Math.abs(y-oy) > 14) continue;
      s.x=x; s.y=y;
      var demo=__tm.padDemo();
      if (demo) { window.__tm.refreshHud(); return x+','+y; }
    }
    s.x=ox; s.y=oy;
    return 'none';
  })()`);
  console.log('[padDemo@2] entry', pos2, 'placed', placed);
  ok(placed !== 'none', `第 2 层有能教「两条路」的落脚点（${placed}）`);
  const demo = await E(`JSON.stringify(window.__tm.padDemo())`);
  const d = demo === 'null' ? null : JSON.parse(demo);
  ok(!!d, 'padDemo 给出的是一处真分岔');
  if (d) {
    const lab = (r) => (r.mon && r.mon.m.name) || (r.pick && r.pick.name) || '';
    // 2026-12-12：路线按 passableForPath 走，怪是墙 ⇒ 两条路的差别通常是「顺手捡到东西 vs 空手」。
    // 允许一边为空，但两边不能一样（一样就没有「选」的意义）。
    ok(lab(d.a) !== lab(d.b) && (!!lab(d.a) || !!lab(d.b)),
      `两条路上遇上的东西不一样（${lab(d.a) || '空手'} vs ${lab(d.b) || '空手'}）`);
  }
  await sleep(600);
  // 探针那一次 refreshHud 可能正撞上 800ms 的探测节流：隔一会儿再问一次（玩家那边是「多走一步」）
  await sleep(500);
  await E(`window.__tm.refreshHud()`);
  const coachOpen = await E(`(function(){var c=document.getElementById('coachCard');return c && !c.hidden})()`);
  ok(!!coachOpen, '走到分岔格上教练卡自己弹出来（两条虚线 + 说明）');
  const coachTxt = await E(`(document.getElementById('coachText')||{}).textContent||''`);
  console.log('[coach]', coachTxt);
  ok(/按住/.test(coachTxt) && /圆盘/.test(coachTxt), '教练卡教的是「按住 → 圆盘」');
  const routes = await E(`document.querySelectorAll('#coachSvg .coach-route').length`);
  ok(routes === 2, `棋盘上画了两条候选路线（实得 ${routes}）`);

  // ---------- ④ 鼠标长按 → 圆盘 → 拖向一边 → 松手走那条路 ----------
  await E(`document.getElementById('coachOk').click()`);
  await sleep(200);
  const geom = await E(`(function(){var c=document.getElementById('game');var r=c.getBoundingClientRect();return JSON.stringify({l:r.left,t:r.top,w:r.width,h:r.height})})()`);
  const G = JSON.parse(geom);
  const T = G.w / 13;
  const cxp = G.l + (d.tx + 0.5) * T;
  const cyp = G.t + (d.ty + 0.5) * T;
  const VEC = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const dv = VEC[d.a.dir] || [1, 0];
  const pointer = (type, x, y) => E(`(function(){
    var c = document.getElementById('game');
    var ev = new PointerEvent(${JSON.stringify(type)}, { clientX: ${x}, clientY: ${y}, pointerId: 11, pointerType: 'mouse', button: 0, buttons: 1, bubbles: true, cancelable: true });
    c.dispatchEvent(ev); return 'ok';
  })()`);
  const posBefore = await E(`(function(){var s=Engine.state();return s.x+','+s.y})()`);
  await pointer('pointerdown', cxp, cyp);
  await sleep(400);   // 超过按住时限（鼠标 220ms）
  await pointer('pointermove', cxp + dv[0] * 60, cyp + dv[1] * 60);
  await sleep(120);
  const padAlive = await E(`document.getElementById('game').style.touchAction || ''`);
  await pointer('pointerup', cxp + dv[0] * 60, cyp + dv[1] * 60);
  // 短路线两格就走到头：400ms 后再问 walking() 可能已经收了（假红）。
  // 100ms 问「在不在走」，最后再问一次位置有没有变——两把尺子合起来才算「松手走了那条」。
  await sleep(100);
  ok(await E(`window.__tm.walking()`), '按住 400ms 拖向一边松手：人开始走那条路（鼠标长按也出圆盘）');
  for (let i = 0; i < 20; i++) {
    if (!(await E(`window.__tm.walking()`))) break;
    await sleep(250);
  }
  const posAfter = await E(`(function(){var s=Engine.state();return s.x+','+s.y})()`);
  console.log('[pad pick]', posBefore, '→', posAfter, 'touchAction', padAlive);
  ok(posAfter !== posBefore, `人按选的那条路走开了（${posBefore} → ${posAfter}）`);

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  kill();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('[probe] FAIL', e && e.message); process.exit(1); });
