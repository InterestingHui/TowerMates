// TowerMates · 小游戏本地冒烟（上传前必跑，30 秒）
// 在 Node 里伪造 wx 环境，require 小游戏入口，走真机触控路径点到开局。
// 用法：node wechat/ci/smoke-game.js
// 期望：选塔页: OK | 立誓页: OK | 开局: OK floor=0
'use strict';
const path = require('path');

// 冒烟用哪块屏：默认 390×844（= 烘焙 rects 的设计稿）。窄屏回归用 TM_SMOKE_W=320 TM_SMOKE_H=568。
const SW = Number(process.env.TM_SMOKE_W) || 390;
const SH = Number(process.env.TM_SMOKE_H) || 844;
const DESIGN_SCREEN = SW === 390 && SH === 844;

const SHIELD = {
  __mem: new Map(),
  __share: null,
  // 画到屏上的字（2026-12-13）：代理 ctx 把所有绘制都吞掉了 ⇒ 「有没有画这句」无从断言。
  // 只记 fillText 的文本，够做「空态有没有交代」这一类检查，不记坐标（改布局不该让它假红）。
  __texts: [],
  createCanvas() {
    return {
      width: 100, height: 100, style: {},
      getContext: () => chain,
    };
  },
  // 屏尺寸（2026-12-13 23:0x）：长期以来写死 390×844，于是「320 档窄屏」这条路径
  // 在本管子里一次也没跑过——画布几何全是按宽算的，窄屏才是压板/裁字的高发区。
  // 现在可用 TM_SMOKE_W / TM_SMOKE_H 换一块屏（默认仍是 390×844，与烧进 rects 的设计稿对齐）。
  getSystemInfoSync: () => ({ screenWidth: SW, screenHeight: SH, pixelRatio: 2 }),
  onTouchStart() {}, onTouchMove() {}, onTouchEnd() {},
  // 存档：内存真表（2026-12-12 18:0x）。此前三个方法都是空实现 ⇒ 冒烟里**永远读不到上一局**，
  // 「没开过榜面板时转发有没有码」这一类存档驱动的分支根本测不出来（本轮修的就是它）。
  // 初始为空表，与原行为等价；要造场景就在 SHIELD.__mem 里放。
  getStorageSync: (k) => (SHIELD.__mem.has(k) ? SHIELD.__mem.get(k) : ''),
  setStorageSync: (k, v) => { SHIELD.__mem.set(k, String(v)); },
  removeStorageSync: (k) => { SHIELD.__mem.delete(k); },
  clearStorageSync: () => { SHIELD.__mem.clear(); },
  getImageInfo: (o) => o.fail && o.fail(new Error('no image in smoke')),
  // 小游戏原生 createImage：Node 里没法真解码，给一个「赋 src 即 onload、报个尺寸」的假图
  createImage: () => {
    const im = { width: 0, height: 0, onload: null, onerror: null };
    let v = '';
    Object.defineProperty(im, 'src', {
      get: () => v,
      set: (nv) => {
        v = nv;
        setTimeout(() => {
          if (typeof v === 'string' && v.indexOf('assets/title/') === 0) { im.width = 1536; im.height = 2205; if (im.onload) im.onload(); }
          else if (im.onerror) im.onerror(new Error('404 ' + v));
        }, 0);
      },
    });
    return im;
  },
  getOpenDataContext: () => null,
  // 转发（2026-12-12）：接住 onShareAppMessage 注册，冒烟最后按真实路径取 payload。
  // 真机才有的菜单/热启动也补空实现——入口里那几段 try/catch 一旦被 mock 的「缺函数」绕过，
  // 「注册了转发但没有内容」这种半成品就永远测不出来。
  onShareAppMessage: (h) => { SHIELD.__share = h; },
  showShareMenu() {},
  onShow: (h) => { SHIELD.__show = h; },
  getLaunchOptionsSync: () => ({ query: {} }),
  // 剪贴板（2026-12-13）：榜页脚「复制码」在真机走 wx.setClipboardData，这里接住并记下内容——
  // 不接的话 `copyBoardCode()` 会静默退回 DOM 那条路，「复制出去的是不是屏上那串」无从断言。
  setClipboardData: (o) => {
    SHIELD.__clip = String((o && o.data) || '');
    if (o && typeof o.success === 'function') o.success({});
  },
  // 读剪贴板（2026-12-16 12:0x）：榜页脚「贴朋友的码」调 wx.getClipboardData，与上面共用 __clip
  // （先 set 再 get 就是「朋友复制了码 → 我读剪贴板贴进来」那条路）。
  getClipboardData: (o) => {
    SHIELD.__clipReads = (SHIELD.__clipReads || 0) + 1;
    if (o && typeof o.success === 'function') o.success({ data: String(SHIELD.__clip || '') });
  },
  __clipReads: 0,
  // 键盘（2026-12-15 18:0x）：榜页脚「落款」在真机弹 wx.showKeyboard。接住调用与两条回调——
  // 不接的话 `openBoardName()` 一进就退回「版本打不开键盘」，「点了没弹 / 回调没落盘」本地测不出。
  __kb: null, __kbConfirm: null, __kbComplete: null,
  showKeyboard: (o) => {
    SHIELD.__kb = o || {};
    if (o && typeof o.success === 'function') o.success({});
  },
  onKeyboardConfirm: (f) => { SHIELD.__kbConfirm = f; },
  onKeyboardComplete: (f) => { SHIELD.__kbComplete = f; },
};

// 万能 canvas 上下文：任何属性/方法都返回自身，setter 吞掉。
// 例外：measureText 必须回数字宽度，否则 canvas 里的排版计算（字距/居中）会拿代理对象去算。
const chain = new Proxy(function () {}, {
  get: (t, p) => {
    if (typeof p === 'symbol') return undefined;
    if (p === 'measureText') return (str) => ({ width: String(str == null ? '' : str).length * 8 });
    // 记字不记位置：判据是「这句有没有上屏」，布局怎么排不该让它红。
    if (p === 'fillText') return (s) => { SHIELD.__texts.push(String(s)); return chain; };
    return chain;
  },
  set: () => true,
  apply: () => chain,
});

const touchStartHandlers = [], touchEndHandlers = [], touchMoveHandlers = [];
SHIELD.onTouchStart = (h) => touchStartHandlers.push(h);
SHIELD.onTouchMove = (h) => touchMoveHandlers.push(h);
SHIELD.onTouchEnd = (h) => touchEndHandlers.push(h);
globalThis.wx = SHIELD;
globalThis.GameGlobal = globalThis;

const entry = path.resolve(__dirname, '../wxgame/game.js');
try {
  require(entry);
} catch (e) {
  console.error('SMOKE_FAIL 入口抛错:', e && e.message);
  console.error((e && e.stack || '').split('\n').slice(0, 6).join('\n'));
  process.exit(1);
}

// 必须走 onTouchEnd 处理器（直接调 dispatchPointer 会绕过浮层热区路由）
const tap = (x, y) => touchEndHandlers.forEach((h) => h({ changedTouches: [{ clientX: x, clientY: y }] }));
// 纵向拖动（2026-12-16 22:0x）：start → 多次 move → end，走 onTouchStart/Move/End 真机同一条路
const touchStart = (x, y) => touchStartHandlers.forEach((h) => h({ touches: [{ clientX: x, clientY: y }] }));
const touchMove = (x, y) => touchMoveHandlers.forEach((h) => h({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }] }));
const swipe = (x, y0, y1) => {
  touchStart(x, y0);
  const step = y1 < y0 ? -20 : 20;
  for (let y = y0 + step; step < 0 ? y >= y1 : y <= y1; y += step) touchMove(x, y);
  tap(x, y1);
};
const doc = () => globalThis.document;

const show = (id) => doc().getElementById(id).classList.contains('show');
// 按「当前这屏的真实热区」点，不写死坐标（布局一改就对不上）
const box = (kind, i) => {
  const all = globalThis.__TM_HITBOXES__ ? globalThis.__TM_HITBOXES__() : {};
  const list = all[kind] || [];
  return list[i || 0] || null;
};
const tapBox = (kind, i) => {
  const b = box(kind, i);
  if (!b) return null;
  tap(b.x + b.w / 2, b.y + b.h / 2);
  return b;
};

// ---------- 转发出口（2026-12-12）----------
// 入口只注册了监听、回调里却永远返回空（或图路径写错，微信静默回落成游戏截图），
// 在真机上看不出来。这里按「玩家真的点右上角转发」那条路取三次 payload：
// 没打完（占位符）不许带码 / 有码必须 rival=码 / 图必须指回包内那张。
function shareCheck() {
  const h = SHIELD.__share;
  if (typeof h !== 'function') return ['没有注册 wx.onShareAppMessage'];
  const bad = [];
  const myEl = doc().getElementById('myCode');
  const endEl = doc().getElementById('endCode');
  if (!myEl || !endEl) return ['myCode / endCode 元素不在 shim 注册表里（码从这两处读）'];
  const p0 = h();
  if (!p0 || typeof p0 !== 'object') return ['回调没返回对象'];
  // 转发图（2026-12-14）：要的是「包里真有一张 5:4 的卡」，不是「等于某句写死的路径」。
  // 旧断言背死 'pkg/cg2/gate.jpg'，等于把装箱结果当契约；而且那张图 1:2.09，
  // 被微信按 5:4 裁完只剩栏杆纹理。
  const imgUrl = String(p0.imageUrl || '');
  if (!imgUrl) bad.push('imageUrl 为空（微信会回落到游戏截图）');
  else {
    const fs = require('fs');
    const abs = path.join(path.resolve(__dirname, '..', 'wxgame'), imgUrl);
    if (!fs.existsSync(abs)) bad.push('imageUrl 指的文件不在包里（' + imgUrl + '）');
    else if (fs.statSync(abs).size < 20000) bad.push('imageUrl 指向的图太小（' + Math.round(fs.statSync(abs).size / 1024) + 'KB，像是空图）');
    // 改名表里查得到 ⇒ 这条路径不是手写的
    let map = {};
    try { map = require(path.join(path.resolve(__dirname, '..', 'wxgame'), 'assets-ext.js')); } catch (e) { map = {}; }
    if (!Object.keys(map).some((k) => map[k] === imgUrl)) bad.push('imageUrl 不在改名表里（像是写死的路径，转码一装箱就失配）');
  }
  if (!p0.title) bad.push('title 为空');
  // ① 占位符态（开局那屏两个码就是 `——`）：不许拼出一条 rival=—— 的消息
  myEl.textContent = '——'; endEl.textContent = '——';
  const p1 = h();
  if (p1.query) bad.push('占位符被当成码发了出去（query=' + p1.query + '）');
  // ② 有码态：query 必须带 rival=，而且码只从元素读（不另编一遍）
  myEl.textContent = 'TESTCODE.9.1'; endEl.textContent = '——';
  const p2 = h();
  if (p2.query !== 'rival=TESTCODE.9.1') bad.push('有码时 query 不是 rival=码（' + p2.query + '）');
  // 读不出来（不是合法码）时标题回落成标语——不许把半截码当层号念到标题里
  if (p2.title !== '第九十九位勇者，从今夜开始') bad.push('读不出的码却改了标题（' + p2.title + '）');
  // ③ 只读最后一局：myCode 是占位符、endCode 有码时，取 endCode 那份
  myEl.textContent = '——'; endEl.textContent = 'ENDCODE.3.2';
  const p3 = h();
  if (p3.query !== 'rival=ENDCODE.3.2') bad.push('myCode 空时不回落到 endCode（' + p3.query + '）');
  myEl.textContent = '——'; endEl.textContent = '——';
  // ④ 热启动收码：模拟「游戏在后台时点开同事的转发消息」——wx.onShow 带着 query 进来。
  // 这一支最容易写成死代码（注册了 onShow 却没接 main.js 那份落地），所以要真走一遍。
  // 计数靠包一层 spy：提示条在 shim 里读不出字（renderRich 写的是子树，textContent 只有 _text），
  // 但「落地被调了几次」正是去重语义本身。
  const C = globalThis.window && globalThis.window.Challenge;
  const show = SHIELD.__show;
  if (typeof show !== 'function') bad.push('没有注册 wx.onShow（热启动收不到码）');
  else if (C && typeof C.encode === 'function') {
    const real = globalThis.window.__tmLandRival;
    let calls = 0;
    globalThis.window.__tmLandRival = (c) => { calls++; return real(c); };
    const codeA = C.encode({ floor: 9 });
    const codeB = C.encode({ floor: 12 });
    show({ query: { rival: codeA } });
    const shown = !!(doc().getElementById('warnPill') || { classList: { contains: () => false } }).classList.contains('show');
    if (calls !== 1) bad.push('热启动收到码没落地（落地被调 ' + calls + ' 次）');
    if (!shown) bad.push('收到码却没弹提示（玩家唯一的信息来源）');
    show({ query: { rival: codeA } });        // 同一条码再来一次
    if (calls !== 1) bad.push('同一条码重复 onShow 又落了一次（' + calls + ' 次）');
    show({ query: { rival: codeB } });        // 另一条码：应当再收
    if (calls !== 2) bad.push('换一条码却没落地（共 ' + calls + ' 次）');
    show({ query: {} });                      // 自己启动/无码：不许动
    if (calls !== 2) bad.push('没有码的 onShow 也落了地（共 ' + calls + ' 次）');
    globalThis.window.__tmLandRival = real;
  }
  // ⑤ 打过一局、但**没开过榜面板**（`#myCode` 因此仍是占位符）就点右上角转发——社交面最常见的
  // 那一次（战斗中随手发）。此前 `shareCode()` 只读这两个元素 ⇒ query 恒空、卡片退回标语。
  // 判据看**解出来的层号**与「标题不再是裸标语」，不钉具体码串（码是现编的，钉串会随版本假红）。
  myEl.textContent = '——'; endEl.textContent = '——';
  const mkLast = (over) => JSON.stringify(Object.assign({
    fs: 46, vow: 'none', floor: 12, level: 5, steps: 300, time: 600,
    seal: '', goals: 0, margin: '', daily: '', ending: '',
  }, over || {}));
  const readFloor = (p) => {
    const q = String((p && p.query) || '');
    const d = q.indexOf('rival=') === 0 && C && typeof C.decode === 'function'
      ? C.decode(q.slice(6)) : null;
    return d ? d.floor : -1;
  };
  SHIELD.__mem.set('tm_towermates_lastrun', mkLast());
  const p5 = h();
  if (readFloor(p5) !== 12) bad.push('没开榜面板就转发，码没带出来（query=' + String(p5 && p5.query) + '）');
  if (p5 && p5.title === '第九十九位勇者，从今夜开始') bad.push('有码可发时标题还是裸标语（码没读到）');
  // ⑥ 旧刻度的最近一局（22 层时代的 13 层）：必须迁到 46 刻度（+17）再编码——
  // 直接编码会让朋友贴进来看到「13 层」，比真值低一整座塔。无戳的存量按本版当（不许一律 +17）。
  SHIELD.__mem.set('tm_towermates_lastrun', mkLast({ fs: 22, floor: 13 }));
  const p6 = h();
  if (readFloor(p6) !== 30) {
    bad.push('旧刻度的最近一局没有迁移（解出 ' + readFloor(p6) + '层，应为 30）');
  }
  // ⑦ 榜面板页脚的「我的码」（2026-12-13 加练 社交）：小游戏此前没有展示位——玩家只能靠转发
  // 把码带出去，想手抄/贴群时无路。判据走玩家那条路：打得开榜 → 热区里有「复制」→ 点下去
  // 剪贴板收到的正是屏上那串（不钉码串本身：码是现编的，钉串会随版本假红）。
  SHIELD.__mem.set('tm_towermates_lastrun', mkLast());
  SHIELD.__clip = '';
  const tm = globalThis.window && globalThis.window.__tm;
  if (!tm || typeof tm.openBoard !== 'function') {
    bad.push('__tm.openBoard 没导出（榜面板打不开，码也就没处看）');
  } else {
    tm.openBoard();
    tap(4, 4);   // 空点一下：路由里先重画浮层，热区随之重建（不点就还是标题屏那份）
    const ovs = globalThis.__TM_HITBOXES__().ov || [];
    const hb = ovs.find((b) => b.id === 'boardCopyCode');
    const close = ovs.find((b) => b.id === 'boardClose');
    if (!hb) bad.push('榜面板里没有「复制」热区（页脚没画出来）');
    else {
      // 页脚是后加的：满榜时它最容易压在关闭按钮上（行数预算得跟着让位）
      if (close && hb.y + hb.h > close.y) bad.push('「复制」压到了关闭按钮（y=' + hb.y + ' 关闭 y=' + close.y + '）');
      tap(hb.x + hb.w / 2, hb.y + hb.h / 2);
      const mine = String((doc().getElementById('myCode') || {}).textContent || '').trim();
      if (!SHIELD.__clip) bad.push('点了复制，剪贴板没收到（' + SHIELD.__clip + '）');
      else if (mine && SHIELD.__clip !== mine) bad.push('复制出去的不是屏上那串码（' + SHIELD.__clip + ' vs ' + mine + '）');
    }
    if (tm.openBoard && doc().getElementById('boardOverlay')) {
      doc().getElementById('boardOverlay').classList.remove('show');
    }
  }
  // ⑧ 无码时的页脚空态（2026-12-13 10:1x，待办 9149）：页脚此前整块不画 ⇒ 第一局还没打完的人
  // 打开榜，这一屏对「码」一个字都不说（H5 那边一直有那行占位）。判据走屏幕：清掉最近一局、重开榜，
  // 画出来的字里得有一句以「——」开头的占位。不钉措辞（措辞在 main.js，改口不该让它红）。
  if (tm && typeof tm.openBoard === 'function') {
    SHIELD.__mem.delete('tm_towermates_lastrun');
    const codeEl2 = doc().getElementById('myCode');
    SHIELD.__texts.length = 0;
    tm.openBoard();
    tap(4, 4);   // 空点重画浮层（与 ⑦ 同一条路）
    const placeholder = String((codeEl2 || {}).textContent || '').trim();
    const drawnLines = SHIELD.__texts.map((s) => String(s).trim());
    if (placeholder.indexOf('——') !== 0) {
      bad.push('无码时 #myCode 不是占位句（' + placeholder + '）——空态判据没得读');
    } else if (drawnLines.indexOf(placeholder) < 0 && !drawnLines.some((s) => s.indexOf('——') === 0)) {
      bad.push('无码时页脚整块不画（空态没交代）');
    }
    if (doc().getElementById('boardOverlay')) doc().getElementById('boardOverlay').classList.remove('show');
  }
  SHIELD.__mem.delete('tm_towermates_lastrun');
  return bad;
}

// ---------- ⑰ 榜下「距第 N 名差 X 层」（2026-12-15 03:0x 加练 社交）----------
// 画布版把 `#boardSelf` 折成最多 2 行画出来。判据走「有我真成绩」的场景：
// 我自己 15 层、影子勇者 28/29/31、朋友 30/20 ⇒ 我第 6 名，第 5 名是 20 层 ⇒ 差 5 层。
function boardSelfCheck() {
  const bad = [];
  const tm = globalThis.window && globalThis.window.__tm;
  if (!tm || typeof tm.openBoard !== 'function') return ['__tm.openBoard 没导出'];
  const D0 = doc();
  const wNow = globalThis.window.Challenge.WORLD;
  const mk = (name, floor, extra) => Object.assign({ name, floor, level: 18, steps: 500, time: 400, ending: 'plain', fs: 46, w: wNow }, extra || {});
  SHIELD.__mem.set('tm_towermates_board', JSON.stringify([mk('你', 15, { steps: 800, time: 600 })]));
  SHIELD.__mem.set('tm_towermates_rivals', JSON.stringify([mk('甲', 30), mk('乙', 20)]));
  SHIELD.__mem.set('tm_towermates_lastrun', JSON.stringify(mk('你', 20, { steps: 480, time: 700 })));
  SHIELD.__mem.set('tm_towermates_prevrun', JSON.stringify(mk('你', 14, { steps: 520, time: 900 })));
  SHIELD.__texts.length = 0;
  tm.openBoard();
  tap(4, 4);
  const selfDom = String((D0.getElementById('boardSelf') || {}).textContent || '').trim();
  if (selfDom.indexOf('比上一局深 6 层') < 0) bad.push('榜下没写出「比自己」那段（' + selfDom + '）');
  if (selfDom.indexOf('距第 5 名差 5 层') < 0) bad.push('榜下没写出「距第 5 名差 5 层」（' + selfDom + '）');
  const drawn = SHIELD.__texts.map((s) => String(s).trim());
  if (!drawn.some((s) => s.indexOf('距第 5 名差 5 层') >= 0)) bad.push('画布没把这句画出来（H5 有、微信没有）');
  ['tm_towermates_board', 'tm_towermates_rivals', 'tm_towermates_lastrun', 'tm_towermates_prevrun']
    .forEach((k) => SHIELD.__mem.delete(k));
  const ov = D0.getElementById('boardOverlay');
  if (ov && ov.classList) ov.classList.remove('show');
  return bad;
}

// ---------- ⑰b 榜的读法 + 页签 + 行解读（2026-12-15 06:0x 加练 社交）----------
// H5 榜有 `.bd-note` / `.bd-legend` / `.bd-legend2` / `.bd-empty`、六个可点页签、整行点开念解读；
// 画布旧版只画六列 ⇒ 微信里（主交付端）「31层」没人解释、页签画着点不动、空档只有一句写死的
// 话。判据走玩家那条路：开榜 → 画布读到的字 → 点「今日」页签 → 空态文案 → 点回「全部」→ 点一行 →
// 提示条收到这行的解读。
function boardReadCheck() {
  const bad = [];
  const tm = globalThis.window && globalThis.window.__tm;
  if (!tm || typeof tm.openBoard !== 'function') return ['__tm.openBoard 没导出'];
  const D0 = doc();
  const wNow = globalThis.window.Challenge.WORLD;
  const mk = (name, floor, extra) => Object.assign({ name, floor, level: 18, steps: 500, time: 400, ending: 'plain', fs: 46, w: wNow }, extra || {});
  const KEYS = ['tm_towermates_board', 'tm_towermates_rivals', 'tm_towermates_lastrun', 'tm_towermates_prevrun'];
  const drawnAll = () => SHIELD.__texts.map((s) => String(s)).join('');
  const ovs = () => (globalThis.__TM_HITBOXES__().ov || []);
  const wipe = () => {
    KEYS.forEach((k) => SHIELD.__mem.delete(k));
    const ov = D0.getElementById('boardOverlay');
    if (ov && ov.classList) ov.classList.remove('show');
  };
  // 1) 有影子的榜：图例 / 图例2 必须上屏（文案源是 `#boardList` 里的 `.bd-legend*`，画布只转述）
  SHIELD.__mem.set('tm_towermates_board', JSON.stringify([mk('你', 15, { steps: 800, time: 600 })]));
  SHIELD.__mem.set('tm_towermates_rivals', JSON.stringify([mk('甲', 40), mk('乙', 20)]));
  SHIELD.__mem.set('tm_towermates_lastrun', JSON.stringify(mk('你', 20)));
  SHIELD.__mem.set('tm_towermates_prevrun', JSON.stringify(mk('你', 14)));
  SHIELD.__texts.length = 0;
  tm.openBoard();
  tap(4, 4);
  const d1 = drawnAll();
  if (d1.indexOf('四塔合计') < 0) bad.push('榜的画布没画图例（H5 有「层是四塔合计…」，微信看不到）');
  if (d1.indexOf('比你先来的人') < 0) bad.push('榜的画布没画图例2（影子是谁 / 东西在哪）');
  // 2) 页签：画着就点得动。点「今日」→ 这几条成绩没有 daily，该档为空 ⇒ 画布得画按档空态
  const tabDaily = ovs().find((b) => b.id === 'boardTab-daily');
  if (!tabDaily) bad.push('榜页签没有热区（画着点不动）');
  if (tabDaily) {
    SHIELD.__texts.length = 0;
    tap(tabDaily.x + tabDaily.w / 2, tabDaily.y + tabDaily.h / 2);
    tap(4, 4);
    const listHtml = String((D0.getElementById('boardList') || {}).innerHTML || '');
    const mm = listHtml.match(/<div class="bd-empty">([\s\S]*?)<\/div>/);
    if (!mm) bad.push('点了「今日」页签，榜没切到这一档的空态（页签点击没传回 openBoard）');
    else {
      const emptyTxt = String(mm[1]).replace(/<[^>]*>/g, '').trim();
      const d2 = drawnAll();
      if (emptyTxt && d2.indexOf(emptyTxt.slice(0, 6)) < 0) {
        bad.push('今日空档没画按档空态（应画「' + emptyTxt.slice(0, 14) + '…」）');
      }
    }
    // 3) 点回「全部」→ 行解读：整行可点，提示条收到这行的 data-tip
    const tabAll = ovs().find((b) => b.id === 'boardTab-all');
    if (!tabAll) bad.push('「全部」页签没有热区');
    else {
      tap(tabAll.x + tabAll.w / 2, tabAll.y + tabAll.h / 2);
      tap(4, 4);
      const rowHb = ovs().find((b) => /^boardRow\d+$/.test(b.id));
      if (!rowHb) bad.push('榜行没有可点热区（图例写着「点一行看解读」）');
      else {
        const rowDom = String((D0.getElementById('boardList') || {}).innerHTML || '');
        const tipM = rowDom.match(/data-tip="([^"]+)"/);
        tap(rowHb.x + rowHb.w / 2, rowHb.y + rowHb.h / 2);
        globalThis.__TM_PAINT__();   // 提示条是每帧合成层画的（同 warnCheck）
        const w = globalThis.__TM_WARN__ ? globalThis.__TM_WARN__() : null;
        if (!w || !w.on) bad.push('点榜行没有弹出解读（提示条没出来）');
        else if (tipM && w.lines.join('').indexOf('四塔合计') < 0) {
          bad.push('点榜行弹的不是这一行的解读（' + w.lines.join('/').slice(0, 30) + '）');
        }
      }
    }
  }
  wipe();
  return bad;
}

// ---------- ⑰c 榜「勇者」列拆段 + 省略号 + 结局/余裕分家（2026-12-15 12:0x）----------
// 画布旧版把 `.bd-name` / `.bd-end` 整格剥标签拍平：名字和脚注挤成一句再被硬砍（390 实读
// 「第八位勇者·川 剑断在」、320「第八位」无省略号），结局读成「未竟 S」。判据走玩家那条路开榜，
// 读 `__TM_BOARD_ROWS__`（本帧真画出去的行，不是按数据再排一遍）。
function boardRowsCheck() {
  const bad = [];
  const tm = globalThis.window && globalThis.window.__tm;
  if (!tm || typeof tm.openBoard !== 'function') return ['__tm.openBoard 没导出'];
  const probe = globalThis.__TM_BOARD_ROWS__;
  if (typeof probe !== 'function') return ['__TM_BOARD_ROWS__ 没导出（画出来的行没有判据）'];
  const D0 = doc();
  const wNow = globalThis.window.Challenge.WORLD;
  const mk = (name, floor, extra) => Object.assign({ name, floor, level: 18, steps: 500, time: 400, ending: 'plain', fs: 46, w: wNow }, extra || {});
  const KEYS = ['tm_towermates_board', 'tm_towermates_rivals', 'tm_towermates_lastrun', 'tm_towermates_prevrun'];
  // 长名字 10 字（榜上名字上限，View.plainName 截 10；量具字宽 8px ⇒ 80px）：
  // 旧 320 名字列 58px 放不下（截成 5 字+…）、≤340 藏「步」后 113px 放得下；390 名字列 128 也放得下。
  // + 余裕档 S
  SHIELD.__mem.set('tm_towermates_rivals', JSON.stringify([mk('甲乙丙丁戊己庚辛壬癸', 25, { margin: 'S' })]));
  SHIELD.__mem.set('tm_towermates_lastrun', JSON.stringify(mk('你', 15)));
  SHIELD.__texts.length = 0;
  tm.openBoard();
  tap(4, 4);
  const brows = probe();
  if (!brows || !brows.length) bad.push('打开榜后一行都没画（探针空）');
  else {
    const notes = brows.filter((r) => r.note);
    if (!notes.length) bad.push('影子勇者的脚注一行都没画（H5 有「剑断在第 31 层」第二行）');
    notes.forEach((r) => {
      if (/剑断在|停在/.test(r.nameShown)) bad.push('名字列把脚注拍平进去了（' + r.nameShown + '）');
      if (r.noteShown !== r.note) bad.push('脚注没完整上屏：' + r.name + ' 画出「' + r.noteShown + '」≠「' + r.note + '」');
    });
    const sw = Number(process.env.TM_SMOKE_W) || 390;
    const longRow = brows.find((r) => r.name.length >= 10);
    if (!longRow) bad.push('长名字那一行没画出来（夹具没上屏）');
    else {
      if (longRow.nameShown !== longRow.name && !/…$/.test(longRow.nameShown)) {
        bad.push('名字被截断却没带「…」（' + longRow.name + ' → ' + longRow.nameShown + '）');
      }
      // ≤340 藏「步」列后名字列 58→113px：榜上名字上限 10 字在这里读得全（旧版 58px 截成 5 字+…）
      if (sw <= 340 && longRow.nameShown !== longRow.name) {
        bad.push('320 档 10 字名仍被截（名字列没吃回「步」列宽？）：' + longRow.nameShown);
      }
    }
    const mRow = brows.find((r) => r.margin === 'S');
    if (!mRow) bad.push('带余裕档的那一行没画出来');
    else {
      if (!mRow.endShown) bad.push('结局名没画（只剩余裕徽记）');
      if (/S/.test(mRow.endShown)) bad.push('结局列把余裕档拼进结局名了（' + mRow.endShown + '）');
    }
    // 断点（2026-12-15 14:0x）：H5 ≤340 藏「步」列（`.bd-steps{display:none}`），名字列吃回
    // 那 40px ⇒ 320 档「第八位勇者·川」读得全（旧版截成「第八位勇…」，川/岩/鸦全丢）。
    if (sw <= 340) {
      if (brows.some((r) => r.stepsShown)) bad.push('320 档「步」列还画着（H5 ≤340 已藏，名字列吃不到宽度）');
      brows.filter((r) => /勇者/.test(r.name)).forEach((r) => {
        if (r.nameShown !== r.name) bad.push('320 档勇者名读不全：' + r.name + ' → ' + r.nameShown);
      });
    } else if (!brows.some((r) => r.steps && r.stepsShown === r.steps)) {
      bad.push('宽屏「步」列没照常画：' + brows.map((r) => r.stepsShown).join('|'));
    }
    brows.forEach((r) => {
      if (r.nameShown !== r.name && !/…$/.test(r.nameShown)) bad.push('名字截断必带「…」（' + r.name + '）');
      if (r.endShown !== r.end && !/…$/.test(r.endShown)) bad.push('结局截断必带「…」（' + r.end + '）');
    });
  }
  KEYS.forEach((k) => SHIELD.__mem.delete(k));
  const ov = D0.getElementById('boardOverlay');
  if (ov && ov.classList) ov.classList.remove('show');
  return bad;
}

// ---------- ⑰d 榜页脚「落款」（2026-12-15 18:0x 加练 社交）----------
// H5 榜面板在码上方有 `#myName` 输入框；画布端此前没有入口 ⇒ 微信玩家发出去的码一律没有落款，
// 朋友贴进来全叫「挑战·朋友」。判据走玩家那条路：开榜 → 热区里有「落款」→ 点它弹键盘（maxLength 8）
// → 确认回调拿到的字写进 Meta 并把屏上那串码重编（解回来名字对）→ 画布胶囊改口念新名。
function boardNameCheck() {
  const bad = [];
  const tm = globalThis.window && globalThis.window.__tm;
  if (!tm || typeof tm.openBoard !== 'function') return ['__tm.openBoard 没导出'];
  if (typeof tm.setMyName !== 'function' || typeof tm.myName !== 'function') {
    return ['__tm.setMyName / myName 没导出（画布落款没处落）'];
  }
  const D0 = doc();
  const wNow = globalThis.window.Challenge.WORLD;
  const mk = (name, floor, extra) => Object.assign({ name, floor, level: 18, steps: 500, time: 400, ending: 'plain', fs: 46, w: wNow }, extra || {});
  const ovs = () => (globalThis.__TM_HITBOXES__().ov || []);
  const wipe = () => {
    ['tm_towermates_board', 'tm_towermates_rivals', 'tm_towermates_lastrun', 'tm_towermates_prevrun']
      .forEach((k) => SHIELD.__mem.delete(k));
    const ov = D0.getElementById('boardOverlay');
    if (ov && ov.classList) ov.classList.remove('show');
  };
  // 先清成「无码」：H5 的落款行只在有码时摆（没码时它是个改不动的空设置），画布同判据
  wipe();
  tm.openBoard();
  tap(4, 4);
  if (ovs().some((b) => b.id === 'boardName')) bad.push('没码时也画了「落款」（H5 那时不摆这一行）');
  wipe();
  // 有码：点「落款」→ 键盘
  SHIELD.__mem.set('tm_towermates_lastrun', JSON.stringify(mk('你', 15)));
  SHIELD.__kb = null;
  SHIELD.__texts.length = 0;
  tm.openBoard();
  tap(4, 4);
  const drawn0 = SHIELD.__texts.map((s) => String(s)).join('');
  if (drawn0.indexOf('落款：未填') < 0) bad.push('有码时画布页脚没画「落款：未填」胶囊（旧版没入口）');
  const hb = ovs().find((b) => b.id === 'boardName');
  if (!hb) bad.push('榜页脚没有「落款」热区（画着点不动）');
  else {
    const close = ovs().find((b) => b.id === 'boardClose');
    const copy = ovs().find((b) => b.id === 'boardCopyCode');
    if (close && hb.y + hb.h > close.y) bad.push('「落款」压到了关闭按钮');
    if (copy && hb.x + hb.w > copy.x) bad.push('「落款」压到了「复制」按钮（x 撞上 ' + copy.x + '）');
    const codeEl = D0.getElementById('myCode');
    const before = String((codeEl || {}).textContent || '');
    tap(hb.x + hb.w / 2, hb.y + hb.h / 2);
    if (!SHIELD.__kb) bad.push('点「落款」没弹键盘（wx.showKeyboard 没调用）');
    else {
      if (SHIELD.__kb.maxLength !== 8) bad.push('键盘 maxLength 不是 8（落款上限是 8 字：' + SHIELD.__kb.maxLength + '）');
      if (SHIELD.__kb.defaultValue !== '') bad.push('键盘没带当前落款（defaultValue=' + SHIELD.__kb.defaultValue + '）');
      if (typeof SHIELD.__kbConfirm !== 'function') bad.push('没注册 wx.onKeyboardConfirm（确认了名字落不到盘）');
      else {
        SHIELD.__kbConfirm({ value: '  鼓.手  ' });   // 喂不规范输入：收字必须与 H5 同一份 nameOf（去点号/收空白）
        const after = String((codeEl || {}).textContent || '').trim();
        if (!after || after === before) bad.push('确认落款后屏上那串码没重编（还是旧名字）');
        else {
          const dec = globalThis.window.Challenge.decode(after);
          if (!dec || dec.name !== '鼓手') bad.push('重编后的码解出来落款不是「鼓手」（' + (dec && dec.name) + '）');
        }
        if (tm.myName() !== '鼓手') bad.push('落款没按 nameOf 收字入库（' + tm.myName() + '）');
        const kb2 = SHIELD.__kbConfirm;      // 连点两下不许叠一层回调（只注册一次）
        tap(hb.x + hb.w / 2, hb.y + hb.h / 2);
        if (SHIELD.__kbConfirm !== kb2) bad.push('第二次点「落款」重新注册了键盘回调（会叠监听）');
        else if (SHIELD.__kb && SHIELD.__kb.defaultValue !== '鼓手') {
          bad.push('第二次弹键盘没带已填的落款（defaultValue=' + SHIELD.__kb.defaultValue + '）');
        }
        SHIELD.__texts.length = 0;
        tap(4, 4);          // 空点一下：路由入口先 paintOverlays（同各榜检查的重画路径）
        const drawn1 = SHIELD.__texts.map((s) => String(s)).join('');
        if (drawn1.indexOf('落款：鼓手') < 0) bad.push('确认后画布胶囊没改口念新落款（应画「落款：鼓手」）');
      }
    }
  }
  // 复位：落款写口也清回空，别污染后面的检查（Meta 跨局存）
  tm.setMyName('');
  wipe();
  return bad;
}

// ---------- ⑰f 榜页脚「贴朋友的码」（2026-12-16 12:0x 加练 社交）----------
// H5 榜面板底部有「贴朋友的挑战码」输入框 + 贴码按钮；微信画布端此前一个入口都没有
// ⇒ 朋友从 APK/网页端复制来的**一串码**（不是转发卡片），在微信里收到的人无处可贴。
// 判据走玩家那条路：开榜 → 热区里有「贴朋友的码」→ 剪贴板放朋友码 → 点它 → 名录进人、
// 判定句写进 #boardHint、名字画上画布；链接（?rival=）与带前后话的字也认（同一份 extractRivalCode）；
// 空剪贴板说清下一步、不进榜；无码态（第一局还没打完）也摆这颗按钮。
function boardPasteCheck() {
  const bad = [];
  const tm = globalThis.window && globalThis.window.__tm;
  const Ch = globalThis.window && globalThis.window.Challenge;
  if (!tm || typeof tm.openBoard !== 'function' || !Ch) return ['__tm.openBoard / Challenge 没导出'];
  if (typeof tm.pasteCode !== 'function') return ['__tm.pasteCode 没导出（画布贴码没处落）'];
  const D0 = doc();
  const wNow = Ch.WORLD;
  const mkRec = (name, floor) => ({ name, floor, level: 18, steps: 500, time: 400, ending: 'plain', vow: 'none', seal: '', goals: 0, margin: '', daily: '', fs: 46, w: wNow });
  const codeOf = (name, floor) => Ch.encode(mkRec(name, floor));
  const KEYS = ['tm_towermates_board', 'tm_towermates_rivals', 'tm_towermates_lastrun', 'tm_towermates_prevrun'];
  const ovs = () => (globalThis.__TM_HITBOXES__().ov || []);
  const rivals = () => { try { return JSON.parse(SHIELD.__mem.get('tm_towermates_rivals') || '[]'); } catch (e) { return []; } };
  const wipe = () => {
    KEYS.forEach((k) => SHIELD.__mem.delete(k));
    SHIELD.__clip = '';
    const ov = D0.getElementById('boardOverlay');
    if (ov && ov.classList) ov.classList.remove('show');
  };
  // 1) 有码态：贴码按钮热区在、不压「复制」「关闭」、不出屏
  wipe();
  SHIELD.__mem.set('tm_towermates_lastrun', JSON.stringify(mkRec('你', 15)));
  tm.openBoard();
  tap(4, 4);
  // 1b) 榜页脚那句读法/判定句（2026-12-16 21:0x 加练 社交）：H5 #boardHint 一直在贴码框下，
  // 画布此前从没读过它（收码后「谁更远 / 把这串码发给他」一句话也看不到）。默认「把这串码发给朋友…」
  // 在余量够的档（390）必须真画上画布且不压码区；320×568 好友榜带只余 7px ⇒ 允许不画（不许压带）。
  SHIELD.__texts.length = 0;
  tap(4, 4);
  const h0 = globalThis.__TM_BOARD_HINT__ ? globalThis.__TM_BOARD_HINT__() : null;
  if (!h0) bad.push('__TM_BOARD_HINT__ 没导出（榜页脚提示句没判据）');
  else if (h0.lines.length) {
    const d0 = SHIELD.__texts.map((s) => String(s)).join('');
    if (d0.indexOf(h0.lines[0]) < 0) bad.push('榜页脚提示句记了行却没画上画布（' + String(h0.lines[0]).slice(0, 14) + '）');
    const nm0 = ovs().find((b) => b.id === 'boardName');
    if (nm0 && h0.y + h0.h > nm0.y) bad.push('榜页脚提示句压到码区（' + (h0.y + h0.h) + ' > ' + nm0.y + '）');
  }
  const hb = ovs().find((b) => b.id === 'boardPaste');
  if (!hb) bad.push('榜页脚没有「贴朋友的码」热区（画着点不动）');
  else {
    const copy = ovs().find((b) => b.id === 'boardCopyCode');
    const close = ovs().find((b) => b.id === 'boardClose');
    if (copy && hb.x + hb.w > copy.x) bad.push('「贴朋友的码」压到了「复制」按钮（' + (hb.x + hb.w) + ' > ' + copy.x + '）');
    if (close && hb.y + hb.h > close.y) bad.push('「贴朋友的码」压到了关闭按钮');
    if (hb.x < 0 || hb.x + hb.w > SW) bad.push('「贴朋友的码」跑出屏幕（x=' + hb.x + ' w=' + hb.w + '）');
    // 2) 剪贴板里是朋友码 → 点它 → 真读剪贴板、名录进人、判定句、名字上屏
    SHIELD.__clip = codeOf('阿明', 30);
    const reads0 = SHIELD.__clipReads || 0;
    tap(hb.x + hb.w / 2, hb.y + hb.h / 2);
    if ((SHIELD.__clipReads || 0) <= reads0) bad.push('点「贴朋友的码」没读剪贴板（wx.getClipboardData 没调用）');
    const rs = rivals();
    if (rs.length !== 1) bad.push('贴了朋友的码，名录没进人（' + rs.length + '）');
    else if (String(rs[0].name || '') !== '阿明') bad.push('名录里的名字不对（' + rs[0].name + '）');
    const hintDom = String((D0.getElementById('boardHint') || {}).textContent || '');
    if (hintDom.indexOf('阿明') < 0) bad.push('贴码后的判定句没写进 #boardHint（' + hintDom.slice(0, 30) + '）');
    SHIELD.__texts.length = 0;
    tap(4, 4);
    const drawn = SHIELD.__texts.map((s) => String(s)).join('');
    if (drawn.indexOf('阿明') < 0) bad.push('贴进来的朋友名字没画上画布榜');
    // 收码后的判定句（「他比你高 N 层……去追」/「把这串码发给他，让他追」）必须真画出来：
    // 行里的名字只能证明进榜，证明不了判定句上屏（此前 drawn.indexOf('阿明') 绿着，句子永远没画）。
    const h2 = globalThis.__TM_BOARD_HINT__ ? globalThis.__TM_BOARD_HINT__() : null;
    if (!h2 || !h2.lines.length) bad.push('收码后画布榜页脚没画出判定句（只在 DOM #boardHint 里）');
    else {
      if (h2.lines.join('').indexOf('阿明') < 0) bad.push('收码后画布榜页脚不是判定句（' + h2.lines.join('').slice(0, 20) + '）');
      const miss = h2.lines.filter((ln) => drawn.indexOf(ln) < 0);
      if (miss.length) bad.push('收码后的判定句没画上画布榜（缺「' + String(miss[0]).slice(0, 14) + '」）');
    }
  }
  // 3) 剪贴板里是挑战链接（?rival=）+ 前后话 → 也认（与 H5 贴码同用 extractRivalCode）
  wipe();
  SHIELD.__mem.set('tm_towermates_lastrun', JSON.stringify(mkRec('你', 15)));
  tm.openBoard();
  tap(4, 4);
  const hb2 = ovs().find((b) => b.id === 'boardPaste');
  SHIELD.__clip = '帮我看看 https://example.invalid/?rival=' + codeOf('小北', 20) + ' 这局';
  if (hb2) tap(hb2.x + hb2.w / 2, hb2.y + hb2.h / 2);
  const rs2 = rivals();
  if (rs2.length !== 1 || String(rs2[0].name || '') !== '小北') {
    bad.push('贴链接 / 带前后话的码没摘出来（' + JSON.stringify(rs2.map((r) => r.name)) + '）');
  }
  // 4) 空剪贴板：说清下一步、不进榜
  wipe();
  const wp = D0.getElementById('warnPill');
  if (wp) { if (wp.classList) wp.classList.remove('show'); wp.textContent = ''; }
  SHIELD.__mem.set('tm_towermates_lastrun', JSON.stringify(mkRec('你', 15)));
  tm.openBoard();
  tap(4, 4);
  const hb3 = ovs().find((b) => b.id === 'boardPaste');
  SHIELD.__clip = '';
  if (hb3) tap(hb3.x + hb3.w / 2, hb3.y + hb3.h / 2);
  if (rivals().length) bad.push('空剪贴板也往名录里塞了人');
  // 空点一下 → routeOverlayTap 先 paintOverlays（真路径，不强制重画游戏帧）→ 浮层上的提示条探针
  tap(4, 4);
  const w3 = globalThis.__TM_WARN__ ? globalThis.__TM_WARN__() : null;
  const warnDom = w3 && w3.on ? w3.lines.join('') : '';
  if (!w3 || !w3.on) bad.push('空剪贴板点了贴码，浮层上没画出提示条（真机看不见）');
  else if (warnDom.indexOf('剪贴板') < 0) bad.push('空剪贴板点了贴码没有提示（' + warnDom.slice(0, 30) + '）');
  // 5) 无码态（第一局还没打完）也摆贴码按钮（H5 贴码框不跟我的码绑在一起）
  wipe();
  tm.openBoard();
  tap(4, 4);
  if (!ovs().some((b) => b.id === 'boardPaste')) bad.push('没码时「贴朋友的码」整块不画（第一局的人收不了朋友的码）');
  wipe();
  return bad;
}

// ---------- 结算页「把这一局发给朋友」（2026-12-17 04:0x 加练 社交）----------
// 结算面板底部那颗出口走 H5 的 `copyLinkOf → copyText → writeClipboard`，而小游戏 shim 里
// `navigator.clipboard` 是 null、`document.execCommand()` 恒 false、`document.createRange` 也不存在
// ⇒ 真机点下去必落「复制失败，请手动复制」，而画布上没有可以手动选中的文字。
// 判据走玩家那条路：开结算浮层 → 点热区 → 剪贴板真收到屏上那串码 + 回执是「已复制」不是「复制失败」。
function endShareCheck(done) {
  const bad = [];
  const Ch = globalThis.window && globalThis.window.Challenge;
  const D0 = doc();
  if (!Ch) { done(['缺 Challenge']); return; }
  const ov = D0.getElementById('endOverlay');
  const codeEl = D0.getElementById('endCode');
  if (!ov || !codeEl) { done(['endOverlay / endCode 不在 shim 注册表里']); return; }
  // 前面的榜检查可能还开着浮层：摘掉只留结算屏（currentOverlay 取列表最后一个）
  ['boardOverlay', 'towerOverlay', 'vowOverlay', 'cfgOverlay'].forEach((id) => {
    const o = D0.getElementById(id);
    if (o && o.classList) o.classList.remove('show');
  });
  // 真码（不是占位符）：copyLinkOf 会把「——」开头判成「还没码」
  const code = Ch.encode({ name: '鼓手', floor: 18, level: 20, steps: 500, time: 420, ending: 'plain', vow: 'none', seal: '', goals: 0, margin: '', daily: '', fs: 46, w: Ch.WORLD });
  const oldTxt = codeEl.textContent;
  codeEl.textContent = code;
  ov.classList.add('show');
  tap(4, 4);   // 空点 ⇒ 重画浮层并登记本帧热区
  // 2026-12-17 06:0x（加练 美术 焦点B）：烘焙底图是首屏截图——「把这一局发给朋友」在设计稿 y=1333（屏高 844），
  // 既没烘进底图、也不在 textIds 里 ⇒ 以前滚到最底也看不见它，只留一个点得中的空热区（上一版的 tap 打在
  // 屏外静态 rect 上，测的是「看不见的按钮能不能点」）。这里按玩家那条路量：滚动之前不该在；拖到底必须真画出来
  // 且在裁剪带之上；点它剪贴板收到码、字换成「已复制 ✓」并亮（`.done`）；1.4 秒后字换回原文案。
  const probe = () => (typeof globalThis.__TM_FLOWBTN_OF__ === 'function' ? globalThis.__TM_FLOWBTN_OF__('endOverlay') : null);
  const fb0 = probe();
  if (!fb0) bad.push('没有 __TM_FLOWBTN_OF__ 探针（折叠线下的烘焙按钮没接探针）');
  else if (fb0.some((b) => b.id === 'btnEndShare')) bad.push('还没滚动就画了「把这一局发给朋友」（它本来在折叠线以下）');
  // 拖动滚到底（与玩家同一条手势：start → move×N → end；松手点落在面板标题上方，不命中任何按钮）
  touchStart(SW / 2, SH - 30);
  for (let i = 1; i <= 16; i++) touchMove(SW / 2, SH - 30 - i * 70);
  tap(SW / 2, 8);
  const fb = probe() || [];
  const btn = fb.find((b) => b.id === 'btnEndShare');
  if (!btn) bad.push('滚到底「把这一局发给朋友」还是没画出来（折叠线下的烘焙按钮没补画）');
  else {
    if (String(btn.text).indexOf('把这一局发给朋友') < 0) bad.push('按钮字不对（' + btn.text + '）');
    if (btn.y + btn.h > SH - 104 + 1) bad.push('按钮画进了底部裁剪带（y+h=' + (btn.y + btn.h) + ' > ' + (SH - 104) + '）');
    if (btn.y < 96) bad.push('按钮滚到标题条上了（y=' + btn.y + '）');
  }
  SHIELD.__clip = '';
  if (btn) tap(btn.x + btn.w / 2, btn.y + btn.h / 2);
  if (SHIELD.__clip !== code) bad.push('点了「把这一局发给朋友」剪贴板没收到屏上那串码（收到「' + String(SHIELD.__clip).slice(0, 12) + '」）');
  // 回执（writeClipboard 的 then 在微任务里）：等一拍再读提示条探针 + 按钮亮态
  setTimeout(() => {
    tap(4, 4);
    const w = globalThis.__TM_WARN__ ? globalThis.__TM_WARN__() : null;
    const wt = w && w.on ? w.lines.join('') : '';
    if (wt.indexOf('复制失败') >= 0) bad.push('点了「把这一局发给朋友」弹出「' + wt.slice(0, 20) + '」（真机复制不了）');
    else if (wt.indexOf('已复制') < 0) bad.push('点了「把这一局发给朋友」没有复制成功回执（' + (wt || '无提示条') + '）');
    const fb2 = probe() || [];
    const b2 = fb2.find((b) => b.id === 'btnEndShare');
    if (!b2) bad.push('点完后「把这一局发给朋友」不见了');
    else if (String(b2.text).indexOf('已复制') < 0 || !b2.done) bad.push('点完按钮没换字/没亮（text=' + b2.text + ' done=' + b2.done + '）');
    setTimeout(() => {
      tap(4, 4);
      const fb3 = probe() || [];
      const b3 = fb3.find((b) => b.id === 'btnEndShare');
      if (!b3) bad.push('1.4 秒后按钮不见了');
      else if (String(b3.text).indexOf('把这一局发给朋友') < 0 || b3.done) bad.push('1.4 秒后按钮没换回原文案（text=' + b3.text + ' done=' + b3.done + '）');
      ov.classList.remove('show');
      codeEl.textContent = oldTxt;
      done(bad);
    }, 1500);
  }, 40);
}

// ---------- ⑰e 章末回响：锁环三选一（2026-12-15 20:0x）----------
// 画布旧版走通用浮层：把 #echoRings 拍平成一列文字，又把三颗动态按钮画成三条整宽按钮、
// 压在「继续上楼」上（320×568 实拍）。判据走玩家那条路：开回响屏 → 看本帧自绘探头
// `__TM_ECHO__`：三张卡必须同一行横排、互不重叠、都在面板里、热区是环卡（不是整宽按钮）；
// 点第一张 → 装上并关屏；已拿过的屏只有一颗「继续上楼」，点它关屏。
function echoCheck() {
  const bad = [];
  const tm = globalThis.window && globalThis.window.__tm;
  const E = globalThis.window.Engine;
  if (!tm || typeof tm.openEcho !== 'function' || typeof tm.chooseRing !== 'function' || !E) {
    return ['__tm.openEcho / chooseRing 没导出（回响屏打不开）'];
  }
  const probe = globalThis.__TM_ECHO__;
  if (typeof probe !== 'function') return ['__TM_ECHO__ 没导出（回响屏版式没有判据）'];
  const ov = () => (globalThis.__TM_HITBOXES__().ov || []);
  const hide = () => {
    const o = doc().getElementById('echoOverlay');
    if (o && o.classList) o.classList.remove('show');
  };
  const st0 = E.state();
  // 回到「第一章还没挑」的状态（冒烟前段的开局流程可能碰过）
  if (st0 && st0.flags) ['ringDone_1', 'ringPending_1', 'ringChoices_1', 'ringRound_1', 'rings'].forEach((k) => { delete st0.flags[k]; });
  hide();
  // ① 待选：三张候选环（H5 是三列并排卡）
  SHIELD.__texts.length = 0;
  tm.openEcho(E.settleChapter(1));
  tap(1, 1);                      // 空点 ⇒ 重画整层并登记本帧热区（同各榜检查的路由入口）
  const f = probe();
  if (!f) return ['开了回响屏但 __TM_ECHO__ 是空（自绘没跑）'];
  const cards = f.cards || [];
  if (cards.length !== 3) bad.push('候选环不是三张（' + cards.length + '）');
  else {
    const y0 = cards[0].y;
    if (cards.some((c) => Math.abs(c.y - y0) > 0.5)) bad.push('三张候选环不在同一行（竖列＝旧通用版式）：y=' + cards.map((c) => c.y).join('/'));
    for (let i = 1; i < cards.length; i++) {
      if (cards[i].x + 0.5 < cards[i - 1].x + cards[i - 1].w) bad.push('候选环横叠：' + cards[i - 1].name + ' 与 ' + cards[i].name);
    }
    cards.forEach((c) => {
      if (c.x < f.panel.x - 0.5 || c.x + c.w > f.panel.x + f.panel.w + 0.5) bad.push('候选环越出面板左右：' + c.name);
      if (!(c.nameShown || []).join('')) bad.push('候选环没画名字：' + c.id);
      const ds = (c.descShown || []).join('');
      if (!ds) bad.push('候选环没画说明：' + c.name);
      else if (ds !== c.desc && !/…$/.test(ds)) bad.push('候选环说明被截断却没带「…」：' + c.name + ' → ' + ds);
    });
    if (f.contentBottom > f.panel.y + f.panel.h + 0.5) bad.push('回响屏内容越出面板下沿（contentBottom=' + f.contentBottom + ' > ' + (f.panel.y + f.panel.h) + '）');
  }
  // 2026-12-16 00:0x（加练 美术 焦点C）：候选卡进场对齐 H5 `.echo-ring` 的错峰 ringIn——
  // 刚开那帧三张卡还没落定（第 1 张 <1、后两张不高于前一张＝错峰），+600ms 重画后全部落定到 1；
  // 几何仍是最终落点（上面的同行/热区断言本来就在动画未落定时判过了）。
  {
    const ra = f.ringAnim;
    if (!Array.isArray(ra) || ra.length !== 3) bad.push('回响屏没报候选卡动画进度（ringAnim=' + JSON.stringify(ra) + '）');
    else if (!(ra[0] < 1)) bad.push('候选卡一帧硬切（刚开那帧 ringAnim[0]=' + ra[0] + '，应 <1）');
    else {
      if (!(ra[0] >= ra[1] && ra[1] >= ra[2])) bad.push('三张卡没有错峰（ringAnim=' + ra.join('/') + '）');
      if (ra.some((v) => v < 0 || v > 1)) bad.push('动画进度越界（ringAnim=' + ra.join('/') + '）');
      // 拨到 +100ms：第 1 张已起（>0）、第 2 张刚起步（>0 但小于第 1 张）、第 3 张还没开始（=0，delay 180ms）
      const realNowE = Date.now;
      Date.now = () => realNowE() + 100;
      tap(1, 1);
      const fMid = probe();
      const rm = fMid && fMid.ringAnim;
      if (!Array.isArray(rm) || !(rm[0] > rm[1] && rm[1] > 0 && rm[2] === 0)) {
        bad.push('三张卡没有按 0/90/180ms 错峰（+100ms 应为 第1张>第2张>0、第3张=0，实得 ' + JSON.stringify(rm) + '）');
      }
      Date.now = () => realNowE() + 600;
      tap(1, 1);
      const fEnd = probe();
      Date.now = realNowE;
      if (!fEnd || !Array.isArray(fEnd.ringAnim) || !fEnd.ringAnim.every((v) => v === 1)) {
        bad.push('+600ms 后候选卡动画没落定到 1（' + JSON.stringify(fEnd && fEnd.ringAnim) + '）');
      }
    }
  }
  const hbs = ov();
  const ringHs = hbs.filter((h) => h.id === 'echoRing');
  if (ringHs.length !== 3) bad.push('候选环可点热区不是 3 块（' + ringHs.length + '）');
  if (hbs.length !== 3) bad.push('待选回响屏上还画了别的按钮（叠字/假出口）：' + hbs.map((h) => h.id).join(','));
  if (f.close) bad.push('待选（不能关）时也画了「继续上楼」');
  if (f.rewardMuted) bad.push('待选奖励行被画成 muted 灰（H5 待选是金句）');
  const drawn = SHIELD.__texts.map(String).join('\n');
  if (drawn.indexOf('选了不能换') < 0) bad.push('提示的强调句「选了不能换」没上屏');
  if (drawn.indexOf('继续上楼') >= 0) bad.push('待选时屏上出现了「继续上楼」');
  cards.forEach((c) => { if (drawn.indexOf(c.name) < 0) bad.push('候选环名没上屏：' + c.name); });
  // 点第一张卡 → 装上并关屏
  if (cards.length === 3) {
    const first = cards[0];
    const hb = ringHs.find((h) => h.x <= first.x + 1 && Math.abs(h.y - first.y) < 1);
    if (!hb) bad.push('第一张候选环的热区对不上画的位置');
    else {
      tap(hb.x + hb.w / 2, hb.y + hb.h / 2);
      if (show('echoOverlay')) bad.push('点了候选环回响屏没关');
      const rings = E.rings ? E.rings() : (E.state().flags.rings || []);
      if (rings.indexOf(first.id) < 0) bad.push('点了候选环没装上（' + first.id + ' 不在 rings 里）');
      if (E.state().flags['ringPending_1']) bad.push('选完还挂着 ringPending_1');
    }
  }
  // ② 已拿过（非待选）：只有一颗「继续上楼」，点它关屏
  hide();
  if (st0 && st0.flags) { st0.flags.ringDone_1 = true; st0.flags.ringRound_1 = 9; delete st0.flags.ringPending_1; }
  SHIELD.__texts.length = 0;
  tm.openEcho(E.settleChapter(1));
  tap(1, 1);
  const f2 = probe();
  if (!f2) bad.push('已拿过的回响屏没画出来');
  else {
    if ((f2.cards || []).length) bad.push('已拿过的回响屏还摆着候选环');
    if (!f2.rewardMuted) bad.push('已拿过的奖励行没画成 muted 灰');
    if (!f2.close) bad.push('已拿过时没画「继续上楼」');
    else if (f2.close.y < f2.panel.y - 0.5 || f2.close.y + f2.close.h > f2.panel.y + f2.panel.h + 0.5) bad.push('「继续上楼」越出面板');
    const d2 = SHIELD.__texts.map(String).join('');
    if (d2.indexOf('继续上楼') < 0) bad.push('已拿过时屏上没有「继续上楼」');
    const cb = ov().find((h) => h.id === 'echoClose');
    if (!cb) bad.push('「继续上楼」没有热区（点了没反应）');
    else {
      tap(cb.x + cb.w / 2, cb.y + cb.h / 2);
      if (show('echoOverlay')) bad.push('点「继续上楼」回响屏没关');
    }
  }
  hide();
  return bad;
}

// ---------- ⑨ 货架（2026-12-13 14:0x P0 收口）----------
// 12-13 04:1x 把货架行从 innerHTML 字符串改成真节点后，画布端的正则读到的是空串 ⇒
// 微信里每台秤只剩标题、让价和「这一层没有货」，连买都点不动（买货热区取不到 data-id）。
// 判据走玩家的那条路：开秤 → 画布**读到的行**＝本摊件数 → 每件都能在行里找到名字价格 →
// 点一件（`__tm.shopBuy`，画布热区调的正是它）钱真的少了。
function shopCheck() {
  const bad = [];
  const tm = globalThis.window && globalThis.window.__tm;
  const st = globalThis.window.Engine.state();
  if (!tm || typeof tm.shopBuy !== 'function') return ['__tm.shopBuy 没导出（画布买货无路）'];
  const stock = globalThis.window.Engine.shopStock();
  tm.openShop();
  tap(4, 4);
  const rows = globalThis.__TM_SHOP_ROWS__ ? globalThis.__TM_SHOP_ROWS__() : [];
  if (rows.length !== stock.length) {
    bad.push('货架行数 ' + rows.length + ' ≠ 本摊件数 ' + stock.length + '（读不到行＝微信里货架是空的）');
  }
  const names = rows.map((r) => r.name).join(',');
  // 「H5 货单几件」≠「画布画了几行」：行高不够时旧实现直接 break，第 6 件静默不上屏也没有买热区
  // （2026-12-13 17:0x 实拍：锈塔第 4 层 6 件只画 5 行，「窥探之镜」微信端永远买不到）。
  // 判据只在本机真的走烘焙分支时成立（没有 pkg/ui2 的底图就落到兜底 painter，热区天然是 0）——
  // 那种情况下不静默放过：打印「跳过」并交给 code-test 里与管线无关的纯函数判据。
  const hits = globalThis.__TM_SHOP_HITS__ ? globalThis.__TM_SHOP_HITS__() : -1;
  if (hits === -1) bad.push('__TM_SHOP_HITS__ 没导出（件数 vs 画出来的行数没有判据）');
  else if (hits > 0 && hits !== rows.length) {
    bad.push('画布只画了 ' + hits + ' 行的买热区（货单 ' + rows.length + ' 件，少画的那几件点不到）');
  } else if (hits === 0) {
    console.log('  · 货架画布行数：本机走兜底 painter（无烘焙底图），跳过 ⇒ 由 code-test 的 shop-layout 单测兜');
  }
  stock.forEach((it) => { if (names.indexOf(it.name) < 0) bad.push('行里没有「' + it.name + '」'); });
  if (rows.some((r) => !r.name || !r.price)) bad.push('有行缺名字或价格（画出来是一行空白）');
  st.gold = Math.max(st.gold, 500);
  const before = st.gold;
  tm.shopBuy('potion');
  if (globalThis.window.Engine.state().gold >= before) bad.push('买红药水没扣钱（买货入口没通）');
  const ov = doc().getElementById('shopOverlay');
  if (ov) ov.classList.remove('show');
  return bad;
}

// ---------- ⑩ 顶栏徽记（2026-12-13 16:0x）----------
// H5 的 `#pipRow` 五颗是 DOM，画布端从来不画 ⇒ 罗盘/窥探/明镜三件环在微信里没有任何可见收益。
// 判据走玩家的那条路：H5 写好文字后画一帧，画布**读到的行**＝那几颗 → 点一下出解释。
// 不钉措辞、不钉表情（那些都在 main.js），只钉「读到了 / 画了 / 点了有反应」。
function pipCheck() {
  const bad = [];
  const doc0 = doc();
  const eng = globalThis.window && globalThis.window.Engine;
  if (!eng) return ['引擎没起来，徽记判不了'];
  // 先把这一局的浮层（进层对白）收掉：H5 里它们压住顶栏，画布端也让位
  ['dialogOverlay', 'prepOverlay', 'battleScene', 'shopOverlay', 'boardOverlay'].forEach((id) => {
    const el = doc0.getElementById(id);
    if (el && el.classList) el.classList.remove('show');
  });
  // 空态：一颗都不该画（没盾没环的新人屏幕上不该有这行）
  if (globalThis.__TM_PIPS__) {
    const zero = globalThis.__TM_PIPS__();
    if (zero && zero.row && zero.row.on) bad.push('没有任何徽记时却画出了徽记行');
  }
  // 造两颗（模拟 H5 的 refreshHud 写好之后）：文本/显隐/标题都按 H5 那套写法置
  const b = doc0.getElementById('blockPip');
  const c = doc0.getElementById('compassPip');
  if (!b || !c) return ['shim 里没有 #blockPip / #compassPip（ids.js 缺项 ⇒ 画布端永远读不到）'];
  b.style.display = '';
  b.textContent = '🛡2';
  b.title = '本层还能挡 2 次';
  c.hidden = false;
  c.textContent = '🧭 3';
  c.title = '本层还有 3 件东西没捡';
  if (!globalThis.__TM_PAINT__) return ['没有 __TM_PAINT__，徽记画不出来'];
  globalThis.__TM_PAINT__();
  const got = globalThis.__TM_PIPS__ ? globalThis.__TM_PIPS__() : null;
  if (!got || !got.row || !got.row.on) bad.push('徽记行没画出来（row.on=false）');
  else if (got.items.length !== 2) bad.push('画出来的徽记数 ' + got.items.length + ' ≠ 2');
  else if (got.items[0].text !== '🛡2' || got.items[1].text !== '🧭 3') bad.push('画出来的不是 H5 那两颗');
  if (globalThis.__TM_PIPTAP__ && got && got.row) {
    const t = globalThis.__TM_PIPTAP__(got.row.x + 6, got.row.y + got.row.h / 2);
    if (!t || !t.hit) bad.push('点徽记行没有命中（玩家点不出「这是什么」）');
    else if (String(t.tip).indexOf('挡') < 0) bad.push('点开那句解释里没有 H5 的 title（' + t.tip + '）');
  } else bad.push('没有 __TM_PIPTAP__ 探针');
  b.style.display = 'none';
  b.textContent = '';
  c.hidden = true;
  c.textContent = '';
  return bad;
}

// ---------- ⑪ 提示条（2026-12-13 22:0x 自检）----------
// H5 的 `#warnPill` 是 DOM+CSS（fixed 顶端、暗红圆角条、最多三行），画布端此前**一份字都没读**
// （探针：置好文案画一帧，fillText 里一条都没有）⇒ 微信里所有 warn 静默，玩家点买货/点祭坛没反应。
// 判据按玩家的那条路：H5 写好内容 → 画一帧 → 画布读到的行就是那句 → 收起后不许留着。
function warnCheck() {
  const bad = [];
  const d = doc();
  const p = d.getElementById('warnPill');
  if (!p) return ['shim 里没有 #warnPill（提示条无从读起）'];
  if (!globalThis.__TM_WARN__) return ['没有 __TM_WARN__ 探针（画布有没有画提示条无从断言）'];
  // 空态：没弹提示时不许画
  if (p.classList) p.classList.remove('show');
  globalThis.__TM_PAINT__();
  let r = globalThis.__TM_WARN__();
  if (r && r.on) bad.push('没弹提示时画布也画了提示条');
  // 有内容：仿 renderRich 的写法（清子树 + 追加文本节点；textContent 读不到正是当初漏掉的根因）
  p.textContent = '';
  p.appendChild(d.createTextNode('金币不够'));
  if (p.classList) p.classList.add('show');
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_WARN__();
  if (!r || !r.on) bad.push('提示条没画出来（微信里「金币不够」这类回执全是静默）');
  else if (r.lines.join('').indexOf('金币不够') < 0) bad.push('画出来的不是提示条那句（' + r.lines.join('/') + '）');
  // 2026-12-15 09:0x：旧兜底 `y=4, place='hud'` 在 320×568 卡关条退下沿时落回顶栏，盖掉标题与页签。
  // 判据用版面框现算 HUD 下沿（bb.y − 6），不在夹具里写死 159。
  if (r && r.on) {
    if (r.place === 'hud') bad.push('提示条落回了顶栏（place=hud）');
    const box = globalThis.__TM_BOX__ ? globalThis.__TM_BOX__() : null;
    if (box && r.y < box.y - 6) bad.push('提示条压住 HUD（y=' + r.y + ' HUD 下沿=' + (box.y - 6) + '）');
  }
  // 2026-12-15 10:1x（加练 美术 焦点C）：进场不再是硬切——刚 .show 那一帧 anim<1（滑入 + 淡入在跑），
  // 过了提示条过渡时长（180ms）落定到 1。探针的 x/y/w/h 仍是最终落点（几何判据不受位移动画影响）。
  if (r && r.on) {
    if (!(typeof r.anim === 'number' && r.anim >= 0 && r.anim < 1)) {
      bad.push('提示条一帧硬切（刚弹出那帧 anim=' + r.anim + '，应 <1）');
    }
    const realNowW = Date.now;
    Date.now = () => realNowW() + 600;
    globalThis.__TM_PAINT__();
    const r2 = globalThis.__TM_WARN__();
    Date.now = realNowW;
    if (!r2 || r2.anim !== 1) bad.push('提示条进场没落定到 1（+600ms 后 anim=' + (r2 && r2.anim) + '）');
  }
  // 收起后必须跟着消失（否则屏幕上常驻一条早就过期的红字）
  if (p.classList) p.classList.remove('show');
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_WARN__();
  if (r && r.on) bad.push('提示收起后画布还留着');
  // 2026-12-15 13:0x：收起不再一帧抹掉——第一帧 on=false 但 out>0（120ms 淡出在跑），
  // 过 600ms（>120ms）后 out 必须归 0（淡出有尽头，别变成一条常驻半透明鬼影）。
  if (!r || !(typeof r.out === 'number' && r.out > 0)) bad.push('提示条收起一帧硬切（out=' + (r && r.out) + '，应 >0 的淡出）');
  if (r && !r.on) {
    const realNowW2 = Date.now;
    Date.now = () => realNowW2() + 600;
    globalThis.__TM_PAINT__();
    const r3 = globalThis.__TM_WARN__();
    Date.now = realNowW2;
    if (!r3 || r3.out !== 0) bad.push('提示条淡出没有尽头（+600ms 后 out=' + (r3 && r3.out) + '）');
  }
  return bad;
}

// ---------- ⑫ 日志（2026-12-13 23:0x）----------
// H5 的 `#log` 是底栏那一摞行（层文案 / 拾取 / 战斗行都写在那儿），画布端此前**一份字都没读**
// ⇒ 微信里 41–45 那五句层文案等于没上线。判据同 ⑪：写内容 → 画一帧 → 画布读到的就是它 →
// 清空后不许留着；另加一条几何：不许压棋盘（棋盘下沿那条留白才是它的位置）。
function logCheck() {
  const bad = [];
  const d = doc();
  const lg = d.getElementById('log');
  if (!lg) return ['shim 里没有 #log（日志无从读起）'];
  if (!globalThis.__TM_LOG__) return ['没有 __TM_LOG__ 探针（画布有没有画日志无从断言）'];
  const br = globalThis.__TM_BOARD__ ? globalThis.__TM_BOARD__() : null;
  // 空态：没有日志行时不许画
  lg.textContent = '';
  globalThis.__TM_PAINT__();
  let r = globalThis.__TM_LOG__();
  if (r && r.on) bad.push('日志为空时画布也画了字');
  // 有内容：仿 main.js 的 log()（一个 div.line + 文本节点；className 决定颜色档）
  const mk = (txt, cls) => {
    const e = d.createElement('div');
    e.className = 'line' + (cls ? ' ' + cls : '');
    e.appendChild(d.createTextNode(txt));
    lg.appendChild(e);
  };
  mk('拾起 黄钥匙', 'good');
  mk('这一层没有怪，也没有东西——只有墙上那行字。');
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_LOG__();
  let drewShort = false;
  if (!r || !r.on) bad.push('日志没画出来（微信里层文案/拾取回执全不可见）');
  else {
    drewShort = true;
    const all = r.lines.join('');
    if (all.indexOf('墙上那行字') < 0) bad.push('最新那条没画出来（画出来的是：' + all + '）');
    // 上一条只在「留白够两行」时求（320 档棋盘下面的缝只有 12px，按可用高度减行是有意为之：
    // 少的永远是旧的那条，最新那条必须在）
    if (r.lines.length >= 2 && all.indexOf('拾起 黄钥匙') < 0) bad.push('上一条没画出来（画出来的是：' + all + '）');
    if (br && br.h > 0 && r.y < br.top + br.h) bad.push('日志压住了棋盘（y=' + r.y + ' 棋盘底=' + (br.top + br.h) + '）');
  }
  // 长条（2026-12-15 08:0x）：按留白预算折行——封顶时末行必须带「…」（旧实现每条约 2 行折好、
  // 留白只够 1 行时把带「…」的第 2 行整个切掉＝读半句还看不出被截）；同一条的两行也不许上下颠倒
  // （旧实拍「头，回头的人都没上来」排在「这一层的风里…」上面）。画序用 rows（自上而下）。
  lg.textContent = '';
  const LONG = '长句测试起头，' + '甲乙丙丁戊己庚辛壬癸'.repeat(18) + '结尾记号';
  mk(LONG);
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_LOG__();
  if (drewShort && (!r || !r.on)) bad.push('长日志条没画出来');
  else if (r && r.on) {
    const shown = r.lines.join('');
    if (shown.indexOf('长句测试起头') < 0) bad.push('长条第一行没画出来（画出来的是：' + shown.slice(0, 40) + '）');
    if (shown.indexOf('结尾记号') < 0 && r.lines[r.lines.length - 1].slice(-1) !== '…') {
      bad.push('长条被截了却没补「…」（末行：' + r.lines[r.lines.length - 1] + '）');
    }
    if (!r.rows || r.rows.length !== r.lines.length) bad.push('日志 rows 探针与 lines 条数对不上');
    else {
      if (r.rows.length > 4) bad.push('一条日志吃了超过 4 行预算（' + r.rows.length + ' 行）');
      for (let i = 1; i < r.rows.length; i++) {
        if (!(r.rows[i].y > r.rows[i - 1].y)) { bad.push('日志行 y 不是自上而下递增'); break; }
      }
      if (r.rows[0].t.indexOf('长句测试起头') !== 0) bad.push('长条第一行没排在自己的后续行上面（rows[0]=' + r.rows[0].t.slice(0, 16) + '）');
      if (r.rows[r.rows.length - 1].newest !== true) bad.push('最下面那行没标成最新（最新那条该占满对比度的底行）');
      // 320×568 回归：棋盘不往上借时这里只有 1 行（层文案刚写 24 字就截）
      if (SW === 320 && SH === 568 && r.rows.length < 2) bad.push('320×568 长条只给了一行（rows=' + r.rows.length + '）');
    }
  }
  // 清空后必须跟着消失（否则层文案会一直挂在那儿冒充当前状态）
  lg.textContent = '';
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_LOG__();
  if (r && r.on) bad.push('日志清空后画布还留着');
  return bad;
}

// ---------- ⑬ 卡关条（2026-12-14 00:0x）----------
// H5 的 `#stuckBar` 是顶栏里那条常驻的「打不过」指引（带差多少攻/防的数字），画布端此前一次没读过
// ⇒ 微信里撞上打不过的怪只看见自己弹回来，屏幕上没有任何一个数告诉他差多少。
// 判据同 ⑪⑫：写内容 → 画一帧 → 画布读到的就是它 → 收起后不许留着；再加一条**点了要有反应**
// （条子本身可点，点开听掌柜说完办法——这里只验「点中会走到 H5 那颗条子上」，不验台词）。
function stuckCheck() {
  const bad = [];
  const d = doc();
  const bar = d.getElementById('stuckBar');
  const txt = d.getElementById('stuckText');
  if (!bar || !txt) return ['shim 里没有 #stuckBar / #stuckText（卡关条无从读起）'];
  if (!globalThis.__TM_STUCKBAR__) return ['没有 __TM_STUCKBAR__ 探针（画布有没有画卡关条无从断言）'];
  const br = globalThis.__TM_BOARD__ ? globalThis.__TM_BOARD__() : null;
  // 空态：没卡关时条子是 hidden，画布也不许画
  bar.hidden = true;
  txt.textContent = '';
  globalThis.__TM_PAINT__();
  let r = globalThis.__TM_STUCKBAR__();
  if (r && r.on) bad.push('没卡关时画布也画了卡关条');
  // 有内容：仿 renderRich 的写法（子节点文本；textContent 读不到子树正是 22:0x 漏掉的根因）
  txt.textContent = '';
  txt.appendChild(d.createTextNode('掌柜 · 这一战预计掉 148 血，你只有 96'));
  bar.hidden = false;
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_STUCKBAR__();
  if (!r || !r.on) bad.push('卡关条没画出来（微信里「差多少」一直是静默的）');
  else {
    if (r.lines.join('').indexOf('这一战预计掉') < 0) bad.push('画出来的不是条子那句（' + r.lines.join('/') + '）');
    // 不许压格子：条子自己报落点（`place`）。棋盘上沿那块留白够时贴在上沿（底 ≤ 棋盘顶）；
    // 2026-12-15 08:0x 起 320×568 的棋盘会往上借 12px 给日志（上沿只剩 22px，装不下一条），
    // 卡关条按既定让位规则退到棋盘下沿（顶 ≥ 棋盘底、底 ≤ 底栏），所以判据按落点分两支，不钉死一侧。
    if (br && br.h > 0) {
      const bot = br.top + br.h;
      if (r.place === 'bottom') {
        if (r.y < bot - 0.5) bad.push('卡关条（下沿）压住了棋盘（顶=' + r.y + ' 棋盘底=' + bot + '）');
        if (r.y + r.h > SH - 52 + 0.5) bad.push('卡关条（下沿）越过底栏（底=' + (r.y + r.h) + '）');
      } else if (r.place === 'board') {
        // 2026-12-17 05:0x 紧凑款（320×480 上下沿都排不下一行）：只许压棋盘首行这一格（行高 20px，贴顶）
        if (Math.abs(r.y - br.top) > 1) bad.push('紧凑卡关条没贴棋盘首行（y=' + r.y + ' 棋盘顶=' + br.top + '）');
        if (r.h > 21) bad.push('紧凑卡关条高过一格（h=' + r.h + '）');
        if (!r.compact) bad.push('压首行却没标 compact（几何判据看不出来是紧凑款）');
      } else if (r.y + r.h > br.top + 0.5) bad.push('卡关条压住了棋盘（底=' + (r.y + r.h) + ' 棋盘顶=' + br.top + '）');
    }
  }
  // 点一下：热区必须把点击送到 H5 那颗条子上（这边不另写一份台词）
  let hits = 0;
  if (bar.addEventListener) bar.addEventListener('click', () => { hits++; });
  if (r && r.on) tap(r.x + Math.min(40, r.w / 2), r.y + r.h / 2);
  if (!hits) bad.push('点卡关条没有反应（热区没送到 #stuckBar）');
  // 2026-12-16 19:0x（加练 游戏性 焦点A）：真实那句（血够时带「防御再加 N 就能扛住」+ 格挡尾句）——
  // 320×568 只排得下 1 行时被「…」切掉的正是「防御再加 4」（玩家唯一能照做的那步）；
  // 现在先排下沿两行 ⇒ 全句读得到、不出现截断省略号。
  txt.textContent = '';
  txt.appendChild(d.createTextNode('掌柜 · 防御再加 4 就能扛住 · 这一战预计掉 148 血，你只有 96 · 学会格挡省三成血'));
  bar.hidden = false;
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_STUCKBAR__();
  if (!r || !r.on) bad.push('真实长句的卡关条没画出来（打不过时玩家读不到差多少）');
  else {
    const joined = r.lines.join('');
    if (joined.indexOf('防御再加 4 就能扛住') < 0) bad.push('卡关条把「防御再加 4 就能扛住」截掉了（' + r.lines.join('/') + '）');
    if (!r.compact && joined.indexOf('…') >= 0) bad.push('卡关条两行还把句子截断（' + r.lines.join('/') + '）');
    if (r.compact && (r.place !== 'board' || r.lines.length !== 1)) bad.push('紧凑款落点/行数不对（' + r.place + ' / ' + r.lines.length + ' 行）');
  }
  // 收起后必须跟着消失（打赢了还挂着「差 4 点防御」是假读数）
  bar.hidden = true;
  txt.textContent = '';
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_STUCKBAR__();
  if (r && r.on) bad.push('卡关收起后画布还留着');
  return bad;
}

// ---------- ⑭ 成就解锁卡（2026-12-14 00:0x 第 2 段）----------
// H5 的 `#toast` 是 DOM+CSS（居中三行、2.4–3.2 秒），画布端此前一份字都没读 ⇒ 微信里解锁成就
// 屏幕上什么都不会发生。判据同 ⑪⑫⑬：写内容 → 画一帧 → 画布读到的就是它 → 收起后不许留着。
function toastCheck() {
  const bad = [];
  const d = doc();
  const t = d.getElementById('toast');
  if (!t) return ['shim 里没有 #toast（成就卡无从读起）'];
  if (!globalThis.__TM_TOAST__) return ['没有 __TM_TOAST__ 探针（画布有没有画成就卡无从断言）'];
  const br = globalThis.__TM_BOARD__ ? globalThis.__TM_BOARD__() : null;
  // 空态：没有 .show 时不许画
  if (t.classList) t.classList.remove('show');
  globalThis.__TM_PAINT__();
  let r = globalThis.__TM_TOAST__();
  if (r && r.on) bad.push('没解锁成就时画布也画了成就卡');
  // 有内容：仿 pumpToast 的三块（标题整句由 main.js 写，前缀在那边）
  const put = (id, s) => {
    const e = d.getElementById(id);
    if (!e) return null;
    e.textContent = '';
    e.appendChild(d.createTextNode(s));
    return e;
  };
  if (!put('toastTitle', '成就解锁 · 3/12') || !put('toastName', '初鸣') || !put('toastDesc', '击败第一只怪物')) {
    return ['shim 里缺 toastTitle / toastName / toastDesc 之一（ids.js 漏登记 ⇒ 画布永远读空）'];
  }
  if (t.classList) t.classList.add('show');
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_TOAST__();
  if (!r || !r.on) bad.push('成就卡没画出来（微信里成就等于没解锁）');
  else {
    const all = r.lines.join('|');
    if (all.indexOf('3/12') < 0) bad.push('标题没画出来（画出来的是：' + all + '）');
    if (all.indexOf('初鸣') < 0) bad.push('成就名没画出来（画出来的是：' + all + '）');
    if (br && br.h > 0 && r.y + r.h > br.top + 0.5) bad.push('成就卡压住了棋盘（底=' + (r.y + r.h) + ' 棋盘顶=' + br.top + '）');
    // 2026-12-15 10:1x（加练 美术 焦点C）：成就卡进场同样是滑入淡入（硬切→过渡），+600ms 落定到 1
    if (!(typeof r.anim === 'number' && r.anim >= 0 && r.anim < 1)) {
      bad.push('成就卡一帧硬切（刚弹出那帧 anim=' + r.anim + '，应 <1）');
    }
    const realNowT = Date.now;
    Date.now = () => realNowT() + 600;
    globalThis.__TM_PAINT__();
    const r2 = globalThis.__TM_TOAST__();
    Date.now = realNowT;
    if (!r2 || r2.anim !== 1) bad.push('成就卡进场没落定到 1（+600ms 后 anim=' + (r2 && r2.anim) + '）');
  }
  // 收起后必须跟着消失
  if (t.classList) t.classList.remove('show');
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_TOAST__();
  if (r && r.on) bad.push('成就卡收起后画布还留着');
  // 2026-12-15 13:0x：同提示条——收起第一帧 on=false 但 out>0（淡出中），+600ms 后归 0
  if (!r || !(typeof r.out === 'number' && r.out > 0)) bad.push('成就卡收起一帧硬切（out=' + (r && r.out) + '，应 >0 的淡出）');
  if (r && !r.on) {
    const realNowT2 = Date.now;
    Date.now = () => realNowT2() + 600;
    globalThis.__TM_PAINT__();
    const r3 = globalThis.__TM_TOAST__();
    Date.now = realNowT2;
    if (!r3 || r3.out !== 0) bad.push('成就卡淡出没有尽头（+600ms 后 out=' + (r3 && r3.out) + '）');
  }
  return bad;
}

// ---------- ⑭b 浮层上的成就卡（2026-12-16 13:0x）----------
// 成就卡只在 paintGameFrame 里画，浮层整屏不透明 ⇒ 浮层里触发的 toast（收下挑战成功 / 解锁成就）
// 在真机被盖住。判据：开榜浮层 → 三块 toast DOM 写内容 + .show → 空点一下（走浮层真重画路径，
// 不强制重画游戏帧）→ 探针必须来自浮层分支（place=overlay）、三行都在、不出屏；与浮层提示条
// 同屏时排在它下面不叠；收起后不留着。
function toastOverlayCheck() {
  const bad = [];
  const d = doc();
  const t = d.getElementById('toast');
  if (!t) return ['shim 里没有 #toast（浮层成就卡无从造场景）'];
  if (!globalThis.__TM_TOAST__ || !globalThis.__TM_WARN__) return ['缺 __TM_TOAST__ / __TM_WARN__ 探针'];
  const tm = globalThis.window && globalThis.window.__tm;
  if (!tm || typeof tm.openBoard !== 'function') return ['__tm.openBoard 没导出'];
  const put = (id, s) => {
    const e = d.getElementById(id);
    if (!e) return false;
    e.textContent = '';
    e.appendChild(d.createTextNode(s));
    return true;
  };
  const wp = d.getElementById('warnPill');
  tm.openBoard();
  tap(4, 4);   // 浮层真重画（routeOverlayTap → paintOverlays）
  if (wp && wp.classList) wp.classList.remove('show');
  if (t.classList) t.classList.remove('show');
  put('toastTitle', '成就解锁 · 3/12');
  put('toastName', '初鸣');
  put('toastDesc', '击败第一只怪物');
  if (t.classList) t.classList.add('show');
  tap(4, 4);
  let r = globalThis.__TM_TOAST__();
  if (!r || !r.on) bad.push('浮层开着时成就卡没画出来（微信里在榜/设置里解锁成就＝屏幕没动静）');
  else {
    if (r.place !== 'overlay') bad.push('浮层里的成就卡不是浮层分支画的（place=' + r.place + '）');
    const all = r.lines.join('|');
    if (all.indexOf('3/12') < 0 || all.indexOf('初鸣') < 0 || all.indexOf('击败第一只怪物') < 0) {
      bad.push('浮层成就卡三行没读全（画出来的是：' + all + '）');
    }
    if (r.x < 0 || r.x + r.w > SW || r.y < 0 || r.y + r.h > SH) {
      bad.push('浮层成就卡出屏（x=' + r.x + ' y=' + r.y + ' w=' + r.w + ' h=' + r.h + '）');
    }
    if (!(typeof r.anim === 'number' && r.anim >= 0 && r.anim < 1)) bad.push('浮层成就卡进场一帧硬切（anim=' + r.anim + '，应 <1）');
  }
  // 与浮层提示条同屏：提示条在 y=12，成就卡排在它下面、不叠
  if (wp) {
    wp.textContent = '';
    wp.appendChild(d.createTextNode('榜上这一行的解读'));
    if (wp.classList) wp.classList.add('show');
    tap(4, 4);
    const W = globalThis.__TM_WARN__(), T = globalThis.__TM_TOAST__();
    if (!W || !W.on || W.place !== 'overlay') bad.push('浮层提示条没出来（浮层成就卡让位的前置没造出来）');
    else if (!T || !T.on) bad.push('浮层提示条出来时成就卡被挤掉了');
    else if (T.y < W.y + W.h) bad.push('浮层成就卡与浮层提示条竖叠（卡 y=' + T.y + ' 提示条底=' + (W.y + W.h) + '）');
  }
  if (wp && wp.classList) wp.classList.remove('show');
  if (t.classList) t.classList.remove('show');
  tap(4, 4);
  r = globalThis.__TM_TOAST__();
  if (r && r.on) bad.push('浮层成就卡收起后画布还留着');
  const ov = d.getElementById('boardOverlay');
  if (ov && ov.classList) ov.classList.remove('show');
  return bad;
}

// ---------- ⑮ 教学/剧情横幅（2026-12-14 01:0x）----------
// H5 的 `#guide` 是贴底那颗胶囊，全游戏只有三条一次性教学走它（walk「点格子会自己走过去」/
// pad1「圆盘只亮一边」/ chain「拦路的怪一只一只打」），而那三条正是**首分钟的核心操作说明**。
// 画布端此前一份字都没读（同族第六处），⇒ 微信里新玩家从没被告知「点格子会走」。
// 判据同 ⑪⑫⑬⑭：写内容 → 画一帧 → 画布读到的就是它 → 收起后不许留着；另加一条几何：
// 胶囊底下就是底栏（徽记 + 认输的热区），一句话绝不许盖到那儿去。
function guideCheck() {
  const bad = [];
  const d = doc();
  const gl = d.getElementById('guide');
  const gt = d.getElementById('guideText');
  if (!gl || !gt) return ['shim 里没有 #guide / #guideText（横幅无从读起）'];
  if (!globalThis.__TM_GUIDE__) return ['没有 __TM_GUIDE__ 探针（画布有没有画横幅无从断言）'];
  // 空态：没有 .show 时不许画
  if (gl.classList) gl.classList.remove('show');
  globalThis.__TM_PAINT__();
  let r = globalThis.__TM_GUIDE__();
  if (r && r.on) bad.push('没有 .show 时画布也画了横幅');
  // 有内容：仿 renderRich（子节点文本，textContent 读不到子树）
  gt.textContent = '';
  gt.appendChild(d.createTextNode('点你想去的格子，人会自己绕路走过去。'));
  if (gl.classList) gl.classList.add('show');
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_GUIDE__();
  if (!r || !r.on) bad.push('横幅没画出来（微信里「点格子会走」这句一直是静默的）');
  else {
    if (r.lines.join('').indexOf('绕路走过去') < 0) bad.push('画出来的不是横幅那句（' + r.lines.join('/') + '）');
    // 底栏高 52（HUD_H 可变，FOOT_H 不会）：胶囊必须整颗留在底栏之上
    if (r.y + r.h > SH - 52 - 4 + 0.5) bad.push('横幅压到底栏了（底=' + (r.y + r.h) + ' 底栏顶=' + (SH - 52) + '）');
    if (!(r.w > 0 && r.h > 0)) bad.push('横幅尺寸异常（' + r.w + '×' + r.h + '）');
  }
  // 收起后必须跟着消失（6.5 秒的临时句不许变常驻）
  if (gl.classList) gl.classList.remove('show');
  globalThis.__TM_PAINT__();
  r = globalThis.__TM_GUIDE__();
  if (r && r.on) bad.push('横幅收起后画布还留着');
  return bad;
}

// ---------- ⑯ 同屏挤压（2026-12-14 02:0x）----------
// ---------- ⑲ 对白选项（低血急救，2026-12-16 01:0x）----------
// 12-15 22:12 上线「低血急救由精灵开口、对白里选」；画布端 main.js 的 renderLine 用
// createElement + appendChild 建的是真子节点（shim 的 innerHTML 仍是空串）⇒ 旧
// paintGenericOverlay 看不到选项：两颗标签被拼成一句正文「…回到 20 血不看了，接着走」，
// 屏上没有可点热区，点任意处反而走 advanceDialog 的默认项「不看了」（还把 firstAidNo 置 1）。
// 这里照 renderLine 的写法把同一份 DOM 摆上（真子节点 + dataset.choice + click 监听），
// 验画布：两颗标签各画各的 → 两颗热区都在 → 点第一颗派发回它的回调（不是默认 decline）。
function dialogChoiceCheck(done) {
  const bad = [];
  const d = doc();
  const dlg = d.getElementById('dialogOverlay');
  const optsEl = d.getElementById('dlgOpts');
  const txtEl = d.getElementById('dlgText');
  const whoEl = d.getElementById('dlgWho');
  const skipEl = d.getElementById('dlgSkip');
  const prevEl = d.getElementById('dlgPrev');
  if (!dlg || !optsEl || !txtEl) { done(['shim 里缺对白节点（对白选项测不了）']); return; }
  dlg.classList.remove('show');
  optsEl.hidden = true;
  optsEl.innerHTML = '';
  let picked = '';
  const mk = (id, label, plain) => {
    const b = d.createElement('button');
    b.type = 'button';
    b.className = 'dlg-opt' + (plain ? ' plain' : '');
    b.dataset.choice = id;
    b.textContent = label;
    b.addEventListener('click', (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      picked = id;
      optsEl.hidden = true; optsEl.innerHTML = '';
      dlg.classList.remove('show');
    });
    return b;
  };
  if (whoEl) whoEl.textContent = '精灵';
  txtEl.textContent = '血只剩 6 了。要不要看一段护持？';
  optsEl.hidden = false;
  optsEl.innerHTML = '';
  optsEl.appendChild(mk('ad', '📺 看一段 · 回到 20 血', false));
  optsEl.appendChild(mk('no', '不看了，接着走', true));
  if (skipEl) skipEl.style.visibility = 'hidden';
  if (prevEl) prevEl.style.visibility = 'hidden';
  dlg.classList.add('show');
  setTimeout(() => {
    SHIELD.__texts.length = 0;
    globalThis.__TM_PAINT__();
    setTimeout(() => {
      const hbs = globalThis.__TM_HITBOXES__().ov || [];
      const ids = hbs.map((h) => h.id);
      const adH = hbs.find((h) => h.id === 'dlgOpt:ad');
      if (!adH) bad.push('对白选项没有可点热区（' + ids.join(',') + '）');
      if (!hbs.find((h) => h.id === 'dlgOpt:no')) bad.push('「不看了」那颗没有热区');
      if (ids.indexOf('dlgSkip') >= 0) bad.push('出选项时还画着「跳过」按钮（H5 此时 hidden）');
      if (ids.indexOf('dlgPrev') >= 0) bad.push('第一句就画着「上一句」（H5 此时隐藏）');
      if (adH) {
        const drawn = SHIELD.__texts.map(String).join('/');
        if (drawn.indexOf('血不看了') >= 0) bad.push('两个选项标签被拼成一段正文（旧 bug）');
        if (drawn.indexOf('不看了，接着走') < 0) bad.push('选项标签没画上屏');
        if (drawn.indexOf('点任意处继续') >= 0) bad.push('有选项时底部还写「点任意处继续」（点外面＝选不看了）');
        tap(adH.x + adH.w / 2, adH.y + adH.h / 2);
        if (picked !== 'ad') bad.push('点了第一颗选项却没走它的回调（picked=' + picked + '）');
        if (dlg.classList.contains('show')) bad.push('选完选项对白没关');
        picked = '';
        optsEl.hidden = false;
        optsEl.innerHTML = '';
        optsEl.appendChild(mk('no', '不看了，接着走', true));
        dlg.classList.add('show');
        setTimeout(() => {
          globalThis.__TM_PAINT__();
          const h2 = (globalThis.__TM_HITBOXES__().ov || []).find((h) => h.id === 'dlgOpt:no');
          if (!h2) bad.push('第二次摆选项没热区');
          else {
            tap(h2.x + h2.w / 2, h2.y + h2.h / 2);
            if (picked !== 'no') bad.push('点「不看了」没走它的回调（picked=' + picked + '）');
            if (dlg.classList.contains('show')) bad.push('点「不看了」对白没关');
          }
          optsEl.hidden = true; optsEl.innerHTML = '';
          dlg.classList.remove('show');
          if (skipEl) skipEl.style.visibility = '';
          if (prevEl) prevEl.style.visibility = '';
          done(bad);
        }, 130);
      } else {
        optsEl.innerHTML = ''; optsEl.hidden = true; dlg.classList.remove('show');
        if (skipEl) skipEl.style.visibility = '';
        if (prevEl) prevEl.style.visibility = '';
        done(bad);
      }
    }, 170);
  }, 60);
}

// ⑳ 战斗面板的名字块 bsName（2026-12-16 06:0x 加练 美术 焦点B）：
// 首遇那一战 View.foeName 把规则折进同一个块（`<em class="bs-why">精灵：规则</em>`）。
// 底图 rect 只按单行量（308×16），paintBakedGeneric 的「按矩形裁」把第二行拦腰切掉
// （实拍：连击规则只剩「…每一点防御的收益」，下一行「依然很高」半截压盾账）。
// 现在按 H5 结构重排：名字行 → 规则行（warn 色）→ 盾账/提示按溢出让位、让不下收最底提示。
function bsNameLayoutCheck() {
  const bad = [];
  const d = doc();
  const nm = d.getElementById('bsName');
  const sh = d.getElementById('bsShield');
  const hint = d.getElementById('bsHint');
  if (!nm || !sh || !hint) return ['shim 里缺 bsName/bsShield/bsHint（首遇规则画不出来）'];
  const SC = (function () { try { return require(path.join(__dirname, '..', 'wxgame', 'screen-bake.js')).battleScene; } catch (e) { return null; } })();
  const rectOf = (id) => ((SC && SC.rects) || []).find((r) => r.id === id);
  if (!globalThis.__TM_BS_PLAN__ || !SC || !rectOf('bsName')) return ['没有 __TM_BS_PLAN__ / 烘焙 rects（battleNamePlan 没接上）'];
  const RULE = '精灵：每回合打两下，第二下只有七成力——每一点防御的收益依然很高';
  const NAME = '锈牙 🗡️连击';
  nm.innerHTML = '锈牙 <i class="bs-trait">🗡️连击</i><em class="bs-why">' + RULE + '</em>';
  sh.hidden = false;
  sh.innerHTML = '<b>🛡 守誓之盾×2 −24%</b> <span>这一场承伤 85 → 64 · 挡下 21</span>';
  hint.textContent = '自动战斗中 · 点击跳过';
  let plan = null;
  try { plan = globalThis.__TM_BS_PLAN__(); } catch (e) { return ['battleNamePlan 抛错：' + (e && e.message)]; }
  if (!plan) return ['有 .bs-why 却没产出重排计划（退回单行裁字）'];
  if (plan.title !== NAME) bad.push('名字行应只剩「名字 + 徽记」（实测「' + plan.title + '」）');
  if (plan.lines.join('') !== RULE) bad.push('规则折行后丢字（' + plan.lines.join('|') + '）');
  const bottom = plan.bottom;
  const ruleEnd = plan.y + plan.totalH;
  const rSh = rectOf('bsShield');
  const rHint = rectOf('bsHint');
  const shTop = rSh.y + (plan.shift.bsShield || 0);
  const hiTop = rHint.y + (plan.shift.bsHint || 0);
  if (ruleEnd + 2 > Math.min(shTop, plan.dropHint ? bottom : hiTop) + 0.01) {
    bad.push('规则块压住下一块 / 越出面板（ruleEnd=' + ruleEnd.toFixed(1) + ' next=' + Math.min(shTop, hiTop).toFixed(1) + ' bottom=' + bottom.toFixed(1) + '）');
  }
  if (ruleEnd > bottom + 0.01) bad.push('规则块越过面板下沿');
  if (!plan.dropHint && hiTop + rHint.h > bottom + 0.01) bad.push('提示行让位后越出面板');
  if (plan.dropHint && plan.shift.bsHint) bad.push('收了提示行却还算它的让位');
  if (shTop + rSh.h > bottom + 0.01) bad.push('盾账让位后越出面板');
  if (plan.lines.length < 1) bad.push('规则一行都没排出来');
  // ② 无 why（普通战斗）：不走重排
  nm.innerHTML = '锈牙 <i class="bs-trait">🗡️连击</i>';
  if (globalThis.__TM_BS_PLAN__() !== null) bad.push('无 why 的普通战斗也走了首遇重排');
  // ③ hidden 的块不进让位名单（上一场的盾账残留 hidden 时不算这一场有盾）
  nm.innerHTML = '锈牙 <i class="bs-trait">🗡️连击</i><em class="bs-why">' + RULE + '</em>';
  sh.hidden = true;
  const p2 = globalThis.__TM_BS_PLAN__();
  if (!p2) bad.push('隐藏盾账时有 why 仍应产出计划');
  else {
    if ((p2.vis || []).indexOf('bsShield') >= 0) bad.push('hidden 的盾账仍被算进可见块（让位按残字算）');
    if (p2.shift && p2.shift.bsShield) bad.push('hidden 的盾账还被让位');
  }
  bsNameCleanup();
  return bad;
}
function bsNameCleanup() {
  const d = doc();
  const bs = d.getElementById('battleScene');
  const nm = d.getElementById('bsName');
  const sh = d.getElementById('bsShield');
  const hint = d.getElementById('bsHint');
  if (bs) bs.classList.remove('show');
  if (nm) nm.innerHTML = '';
  if (sh) { sh.hidden = true; sh.innerHTML = ''; }
  if (hint) hint.textContent = '';
  if (globalThis.__TM_PAINT__) globalThis.__TM_PAINT__();
}
function bsNameCheck(done) {
  done(bsNameLayoutCheck());
}

// ---------- ㉑ 战备罗盘开关（2026-12-16 07:0x 加练 游戏性，收中待办「画布无战备罗盘开关」）----------
// H5 的 `#autoPrep` 是舞台右上那颗开关：买了秤上的战备罗盘（relic_tactic）才出现，
// 开着＝撞怪自动挑最省血的打法、关掉＝白打。画布端此前 `autoPrep` 零命中 ⇒ 微信里
// 花 16 金买了罗盘零可见变化、也关不掉。判据走玩家那条路：引擎状态里有罗盘 → H5
// `refreshHud`（syncAutoPrep 唯一写口）写好显隐/状态字 → 画一帧 → 画布读的就是那套 →
// 真点一下（touchEnd 路由）→ 派发 H5 `#autoPrepBtn` 的 click ⇒ 自动战备翻转 + 回执上屏。
function autoPrepCheck() {
  const bad = [];
  const d = doc();
  const box = d.getElementById('autoPrep');
  const st = d.getElementById('autoPrepState');
  const nm = d.getElementById('autoPrepName');
  if (!box || !st || !nm) return ['shim 缺 #autoPrep / #autoPrepState / #autoPrepName'];
  if (!globalThis.__TM_AUTOPREP__ || !globalThis.__TM_APPTAP__ || !globalThis.__TM_PAINT__) {
    return ['缺 __TM_AUTOPREP__ / __TM_APPTAP__ / __TM_PAINT__ 探针'];
  }
  const tm = globalThis.window && globalThis.window.__tm;
  const eng = globalThis.window && globalThis.window.Engine;
  if (!tm || typeof tm.autoPrepOn !== 'function' || !tm.refreshHud) return ['__tm.autoPrepOn / refreshHud 没导出'];
  const s0 = eng && eng.state && eng.state();
  if (!s0 || !s0.flags) return ['引擎没有 state，战备罗盘判不了'];
  const prevFlag = !!s0.flags.relic_tactic;
  const wasOn = tm.autoPrepOn();
  // ① 未持有（没买罗盘）：不许画（syncAutoPrep 会把 hidden 置 true）
  s0.flags.relic_tactic = false;
  tm.refreshHud();
  st.textContent = '自动战备 · 开';   // 残留状态字：显隐仍只认 hidden（别被一个旧字骗出开关）
  globalThis.__TM_PAINT__();
  if (globalThis.__TM_AUTOPREP__().on) bad.push('没买罗盘时画布也画了开关');
  // ② 持有：真的写进引擎状态 → refreshHud 走真实 syncAutoPrep → 画一帧
  s0.flags.relic_tactic = true;
  tm.refreshHud();
  SHIELD.__texts.length = 0;
  globalThis.__TM_PAINT__();
  const a = globalThis.__TM_AUTOPREP__();
  if (!a || !a.on) bad.push('买了罗盘后画布上没有开关（微信里仍然是零可见变化）');
  else {
    if (a.state !== '自动战备 · 开' && a.state !== '自动战备 · 关') bad.push('读到的状态字不是 H5 那份（' + a.state + '）');
    if (a.stateOn !== tm.autoPrepOn()) bad.push('画出来的开关状态与自动战备实际设置不一致');
    if (SHIELD.__texts.indexOf(a.name) < 0) bad.push('名字没上屏（fillText 里没有「' + a.name + '」）');
    if (SHIELD.__texts.indexOf(a.state) < 0) bad.push('状态字没上屏（fillText 里没有「' + a.state + '」）');
    // 几何：在顶栏里（HUD 下沿＝版面框上沿−6）、不出右边界、不压棋盘
    const bx = globalThis.__TM_BOX__ ? globalThis.__TM_BOX__() : null;
    const br = globalThis.__TM_BOARD__ ? globalThis.__TM_BOARD__() : null;
    if (bx && a.y + a.h > bx.y - 6) bad.push('开关越出顶栏下沿（底=' + (a.y + a.h) + ' HUD 下沿=' + (bx.y - 6) + '）');
    if (a.x + a.w > SW || a.x < 0) bad.push('开关出屏（x=' + a.x + ' w=' + a.w + ' 屏宽=' + SW + '）');
    if (br && br.h > 0 && a.y + a.h > br.top) bad.push('开关压住棋盘（底=' + (a.y + a.h) + ' 棋盘上沿=' + br.top + '）');
  }
  // ③ 真点一下：走 touchEnd 路由 → apTap → H5 #autoPrepBtn click → toggle + syncAutoPrep + warn
  if (a && a.on) {
    const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
    tap(cx, cy);
    const b = globalThis.__TM_AUTOPREP__();
    if (tm.autoPrepOn() === wasOn) bad.push('点开关没把「自动战备」翻过来（autoPrepOn 仍为 ' + wasOn + '）');
    if (!b || !b.on) bad.push('点一下后开关不见/没重画（syncAutoPrep 写回的显隐没被读到）');
    else {
      if (b.stateOn === a.stateOn) bad.push('点一下后开关外观没换状态（stateOn 没变）');
      if (b.state === a.state) bad.push('点一下后状态字没换（仍是「' + b.state + '」）');
    }
    const w = globalThis.__TM_WARN__ ? globalThis.__TM_WARN__() : null;
    if (!w || !w.on) bad.push('点开关没有任何回执（提示条没出来）');
    else if (w.lines.join('').indexOf('战备罗盘') < 0) bad.push('回执不是 H5 那句战备罗盘台词（' + w.lines.join('/') + '）');
    // 点回去：连点幂等，也把设置还原
    if (b && b.on) {
      tap(cx, cy);
      if (tm.autoPrepOn() !== wasOn) bad.push('再点一下没回到原设置（连点两次该归位）');
    }
  }
  // 清场：还原设置/引擎标志/DOM，摘掉提示条
  if (tm.autoPrepOn() !== wasOn) tm.setAutoPrep(wasOn);
  s0.flags.relic_tactic = prevFlag;
  tm.refreshHud();
  const p = d.getElementById('warnPill'); if (p && p.classList) p.classList.remove('show');
  if (globalThis.__TM_PAINT__) globalThis.__TM_PAINT__();
  return bad;
}

// ⑪⑫⑬⑭⑮ 各自单独造一块、各自都绿；但真实路径里「打不过」那一刻 warn 与 stuckBar **必然同时出现**
// （`js/main.js` 的 resolveBattle：先 `warn(...)` 再 `showStuck(...)`）。此前画布按「提示条在就让到它下面」
// 排，360/320 上棋盘上沿只有 30px、让开一条 29px 的提示条之后一行都放不下 ⇒ **卡关条整条不画**：
// 玩家最需要「防御再加 4」的那一秒，屏幕上没有这个数（探针实测 stuck off）。这一段量的是「同屏」，
// 单块全绿的地方正是它漏掉的地方。
function stackCheck() {
  const bad = [];
  const d = doc();
  const p = d.getElementById('warnPill');
  const bar = d.getElementById('stuckBar');
  const txt = d.getElementById('stuckText');
  if (!p || !bar || !txt) return ['shim 里缺 #warnPill / #stuckBar（同屏检查无从造场景）'];
  if (!globalThis.__TM_WARN__ || !globalThis.__TM_STUCKBAR__ || !globalThis.__TM_TOAST__) {
    return ['缺 __TM_WARN__ / __TM_STUCKBAR__ / __TM_TOAST__ 探针'];
  }
  const lim = (r) => (r && r.on ? r.y + r.h : 0);
  // 照真实那一刻造：提示条 + 卡关条一起上（文案仍由 main.js 那份决定，这里只造内容）
  p.textContent = '';
  p.appendChild(d.createTextNode('精灵：这一战会要你的命，先变强吧'));
  if (p.classList) p.classList.add('show');
  txt.textContent = '';
  txt.appendChild(d.createTextNode('掌柜 · 这一战预计掉 148 血，你只有 96 · 防御再加 4 就能扛住'));
  bar.hidden = false;
  // 画两帧：真机 60fps 上「上一块的位置」总是上一帧的读数，一帧的滞后不该让判据失真
  globalThis.__TM_PAINT__();
  globalThis.__TM_PAINT__();
  const W = globalThis.__TM_WARN__();
  const S = globalThis.__TM_STUCKBAR__();
  if (!S.on) bad.push('提示条在时卡关条整条没画（打不过那一刻屏幕上没有「差多少」这个数）');
  if (!W.on) bad.push('卡关条在时提示条被挤掉了（点买货/点祭坛零回执 = 点了没反应）');
  if (W.on && S.on && W.y < S.y + S.h && S.y < W.y + W.h) bad.push('提示条与卡关条竖叠（y=' + W.y + ' / ' + S.y + '）');
  for (const [n, r] of [['提示条', W], ['卡关条', S]]) {
    if (!r || !r.on) continue;
    if (r.y < 0 || r.y + r.h > SH - 52) bad.push(n + '越过舞台边界（y=' + r.y + ' 底=' + (r.y + r.h) + ' 底栏顶=' + (SH - 52) + '）');
    if (n === '提示条') {
      const box0 = globalThis.__TM_BOX__ ? globalThis.__TM_BOX__() : null;
      if (box0 && r.y < box0.y - 6) bad.push('同屏时提示条压住 HUD（y=' + r.y + ' HUD 下沿=' + (box0.y - 6) + ' place=' + r.place + '）');
    }
  }
  // 再盖上成就卡：三块两两不许叠（此前卡关条与成就卡的 y 都是 187，成就卡把它整个盖了 2.4 秒）
  const t = d.getElementById('toast');
  const put = (id, s2) => {
    const e = d.getElementById(id);
    if (!e) return null;
    e.textContent = '';
    e.appendChild(d.createTextNode(s2));
    return e;
  };
  put('toastTitle', '成就解锁 · 3/12');
  put('toastName', '初鸣');
  put('toastDesc', '击败第一只怪物');
  if (t && t.classList) t.classList.add('show');
  globalThis.__TM_PAINT__();
  globalThis.__TM_PAINT__();
  const W2 = globalThis.__TM_WARN__(), S2 = globalThis.__TM_STUCKBAR__(), T2 = globalThis.__TM_TOAST__();
  if (!T2.on) bad.push('成就卡在三块同屏时没画出来（解锁的那一刻屏幕什么都不发生）');
  if (T2.on) {
    for (const [n, r] of [['提示条', W2], ['卡关条', S2]]) {
      if (r && r.on && r.y < T2.y + T2.h && T2.y < r.y + r.h) bad.push('成就卡与' + n + '竖叠（y=' + T2.y + ' / ' + r.y + '）');
    }
    if (T2.y + T2.h > SH - 52) bad.push('成就卡越过底栏（底=' + (T2.y + T2.h) + '）');
  }
  // 顺序也要守住：三块同时在时不许出现「常驻的那条被一闪而过的那条压住」
  if (S2.on && W2.on && S2.y > W2.y && S2.y < W2.y + W2.h) bad.push('卡关条被排在提示条下面（常驻的该占上沿）');
  // 清场：别给后面的检查留脏
  if (p.classList) p.classList.remove('show');
  bar.hidden = true;
  txt.textContent = '';
  if (t && t.classList) t.classList.remove('show');
  globalThis.__TM_PAINT__();
  return bad;
}

// ---------- ㉒ 顶栏两颗图标：试 / ⚙（2026-12-16 08:0x）----------
// 烘焙进 hudStrip 的「试」「⚙」此前没有热区 ⇒ 微信局内点了没反应：打不开设置（重看提示 /
// 图鉴 / 连续寻路都在里面），也进不去测试版跳层。设置里那行「测试版 · 跳层」打开的是同一个
// devOverlay，画布此前落进通用浮层 ⇒ 数字墙 + 46 层被砍到 24 个（390 实拍）。
// 判据走玩家那条路：按探针给的顶栏热区真点 → H5 的 cfgOverlay / devOverlay 真的 show →
// 画一帧读自绘探针 → 点关闭 / 点一层 → 屏关了、楼层真的换了。
function hudTopCheck() {
  const bad = [];
  const d = doc();
  const tm = globalThis.window && globalThis.window.__tm;
  const E = globalThis.window && globalThis.window.Engine;
  const GD = globalThis.window && globalThis.window.GAME_DATA;
  if (!globalThis.__TM_HUDTOP__ || !globalThis.__TM_HUDTAP__ || !globalThis.__TM_DEV__ || !globalThis.__TM_PAINT__) {
    return ['缺 __TM_HUDTOP__ / __TM_HUDTAP__ / __TM_DEV__ / __TM_PAINT__ 探针'];
  }
  const hits = globalThis.__TM_HUDTOP__();
  // 清场（2026-12-16 08:0x）：上一批检查结束时，首局的序章对白可能还在播（320 档实测残留
  // typing.key='intro'）——画布端对白开着时顶栏必须让路，这是对的，但本段量的是顶栏本身。
  // 像玩家那样连点把在播的对白翻完（走真 touchEnd 路径），不用 remove('show') 假装它没开。
  for (let i = 0; i < 24 && show('dialogOverlay'); i++) {
    tap(SW / 2, SH / 2);
  }
  if (show('dialogOverlay')) {
    return ['开场对白清不掉（点了 ' + 24 + ' 下仍挂着），后面顶栏测不了'];
  }
  const cfgHit = hits.filter((h) => h.id === 'btnCfg')[0];
  const devHit = hits.filter((h) => h.id === 'btnDev')[0];
  if (!cfgHit || !devHit) return ['顶栏热区缺 ⚙ / 试（' + hits.map((h) => h.id).join(',') + '）'];
  for (const h of [cfgHit, devHit]) {
    if (h.x < 0 || h.x + h.w > SW) bad.push(h.id + ' 热区出屏（x=' + h.x + ' w=' + h.w + '）');
    const box0 = globalThis.__TM_BOX__ ? globalThis.__TM_BOX__() : null;
    if (box0 && h.y + h.h > box0.y - 6) bad.push(h.id + ' 热区越过顶栏下沿（底=' + (h.y + h.h) + '）');
  }
  const cx = (h) => h.x + h.w / 2, cy = (h) => h.y + h.h / 2;
  const hide = (id) => { const e = d.getElementById(id); if (e && e.classList) e.classList.remove('show'); };
  // 顶栏 🏆 塔友榜（2026-12-17 00:0x 加练 社交）：H5 #btnBoard 第 2 局起才露（!isFirstRun），
  // 底图是首局拍的、没有它 ⇒ 画布按 Meta.memory.runs 现画现给热区。两态都测：
  // 首局（runs=0）没有热区；第 2 局起出现、不越顶栏、不压「试」、点它真开榜、关闭关得掉；测完还原。
  {
    const tmM = tm.Meta || (globalThis.window && globalThis.window.Meta);
    if (!tmM || !tmM.memory) bad.push('读不到 Meta.memory（顶栏 🏆 显隐没有判据来源）');
    else {
      const runsWas = tmM.memory.runs || 0;
      const hitOf = (id) => (globalThis.__TM_HUDTOP__() || []).filter((h) => h.id === id)[0];
      tmM.memory.runs = 0;
      if (globalThis.__TM_PAINT__) globalThis.__TM_PAINT__();
      if (hitOf('btnBoard')) bad.push('首局（未结算过）就给了顶栏 🏆 热区（H5 首局不摆榜入口）');
      tmM.memory.runs = runsWas > 0 ? runsWas : 1;
      if (globalThis.__TM_PAINT__) globalThis.__TM_PAINT__();
      const bh = hitOf('btnBoard');
      if (!bh) bad.push('第 2 局起顶栏没有 🏆 塔友榜热区（微信局内开不了榜）');
      else {
        if (bh.x < 0 || bh.x + bh.w > SW) bad.push('顶栏 🏆 热区出屏（x=' + bh.x + ' w=' + bh.w + '）');
        if (bh.x + bh.w > devHit.x) bad.push('顶栏 🏆 压到「试」的热区（' + (bh.x + bh.w) + ' > ' + devHit.x + '）');
        const box1 = globalThis.__TM_BOX__ ? globalThis.__TM_BOX__() : null;
        if (box1 && bh.y + bh.h > box1.y - 6) bad.push('顶栏 🏆 热区越过顶栏下沿');
        hide('boardOverlay');
        tap(cx(bh), cy(bh));
        if (!show('boardOverlay')) bad.push('点顶栏 🏆 打不开塔友榜（微信局内收不了码）');
        else {
          tap(1, 1);
          const bc = (globalThis.__TM_HITBOXES__().ov || []).filter((h) => h.id === 'boardClose')[0];
          if (!bc) bad.push('从顶栏开的榜没有「关闭」热区');
          else tap(cx(bc), cy(bc));
          if (show('boardOverlay')) bad.push('从顶栏开的榜点「关闭」关不掉');
        }
      }
      tmM.memory.runs = runsWas;
      if (globalThis.__TM_PAINT__) globalThis.__TM_PAINT__();
    }
  }
  // ② 顶栏图标按压反馈（2026-12-17 02:1x 加练 游戏性 焦点A · 手感回归）：H5 `.icon-btn:active` 按下即变。
  // touchStart 命中图标那一帧就得画出按压态（__TM_HUDPRESS__.drawn 读 paintHud 真画了哪颗）；
  // 空白处按下不许误亮；按下 ⚙ 后在空白处松手不算点（不开浮层）且按压态随即清掉。
  {
    const HP = globalThis.__TM_HUDPRESS__;
    hide('cfgOverlay'); hide('devOverlay');
    if (typeof HP !== 'function') bad.push('缺 __TM_HUDPRESS__ 探针（顶栏按压反馈没有可读证据）');
    else {
      touchStart(cx(cfgHit), cy(cfgHit));
      const p1 = HP();
      if (!p1.id || p1.drawn !== p1.id) bad.push('按顶栏 ⚙ 没有按压反馈（state=' + p1.id + ' drawn=' + p1.drawn + '）');
      else if (p1.id !== 'btnCfg') bad.push('按 ⚙ 亮成了 ' + p1.id);
      // 按下 ⚙ 后在空白处松手：不算点（不开设置），且按压态被清掉
      tap(1, 1);
      if (show('cfgOverlay') || show('devOverlay')) bad.push('按下 ⚙ 在空白处松手却开了浮层（松手不该算点）');
      if (globalThis.__TM_PAINT__) globalThis.__TM_PAINT__();
      const p2 = HP();
      if (p2.id || p2.drawn) bad.push('松手后按压态没清（state=' + p2.id + ' drawn=' + p2.drawn + '）');
      // 空白处按下：不许亮
      touchStart(1, 1);
      const p3 = HP();
      if (p3.id) bad.push('空白处按下也亮了按压态（' + p3.id + '）');
      tap(1, 1);
    }
  }
  // ① 点 ⚙：H5 的 openCfg 走通，设置屏真的画出来（不是空浮层）
  hide('cfgOverlay'); hide('devOverlay');
  tap(cx(cfgHit), cy(cfgHit));
  if (!show('cfgOverlay')) bad.push('点顶栏 ⚙ 打不开设置（微信局内打不开设置）');
  else {
    tap(1, 1);   // 空点 ⇒ 重画浮层并登记本帧热区
    const ov = globalThis.__TM_HITBOXES__().ov || [];
    const closeH = ov.filter((h) => h.id === 'cfgClose')[0];
    if (!closeH) bad.push('设置屏没画出来（没有 cfgClose 热区）');
    else {
      // 2026-12-16 08:0x：矮屏上 16 行曾盖过「关闭」（点关闭命中「重看序章」⇒ 设置关了、序章重播）。
      // 钉住：所有行在屏内、互不重叠、都在「关闭」上方，「关闭」中心不落在任何别的热区里。
      const rowsH = ov.filter((h) => h.id !== 'cfgClose');
      if (!rowsH.length) bad.push('设置屏一行都没画（热区为空）');
      rowsH.forEach((h) => {
        if (h.x < -0.5 || h.x + h.w > SW + 0.5 || h.y < -0.5 || h.y + h.h > SH + 0.5) {
          bad.push('设置行出屏（' + h.id + ' y=' + h.y + ' 底=' + (h.y + h.h) + ' / 屏高 ' + SH + '）');
        }
        if (h.y + h.h > closeH.y + 0.5) bad.push('设置行盖到「关闭」上（' + h.id + ' 底=' + (h.y + h.h) + ' / 关闭顶=' + closeH.y + '）');
      });
      for (let i = 0; i < rowsH.length; i++) {
        for (let j = i + 1; j < rowsH.length; j++) {
          const a = rowsH[i], b = rowsH[j];
          const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          if (ox > 0.5 && oy > 0.5) bad.push('两行设置热区重叠（' + a.id + ' × ' + b.id + '）');
        }
      }
      const ccx = cx(closeH), ccy = cy(closeH);
      const blocker = rowsH.filter((h) => ccx >= h.x && ccx <= h.x + h.w && ccy >= h.y && ccy <= h.y + h.h)[0];
      if (blocker) bad.push('「关闭」中心落在 ' + blocker.id + ' 行里（点关闭会点到它）');
      // 2026-12-16 15:0x：两列长值不许再被截成「开（演出 ×0…」——真点「快速模式」行把它打开，重画后读
      // __TM_CFG__：值折两行、拼起来等于原文、无省略号、末行不越出卡片；测完点回去别留脏。
      const CFG = globalThis.__TM_CFG__;
      if (!CFG) bad.push('缺 __TM_CFG__ 探针（设置行读数）');
      else {
        const rowOf = (id) => ((CFG().rows) || []).filter((r) => r.id === id)[0];
        const f0 = rowOf('cfgFast');
        if (!f0) bad.push('设置屏读数里找不到 cfgFast 行');
        else {
          const wasOn = /^开/.test(f0.val);
          const clickRow = (id) => {
            const h = (globalThis.__TM_HITBOXES__().ov || []).filter((x) => x.id === id)[0];
            if (h) tap(cx(h), cy(h));
            tap(1, 1);
          };
          if (!wasOn) clickRow('cfgFast');
          const c2 = CFG();
          const r2 = (c2.rows || []).filter((r) => r.id === 'cfgFast')[0];
          if (!r2) bad.push('点开快速模式后读数里没有 cfgFast 行');
          else {
            if (!/×0\.65/.test(r2.val)) bad.push('快速模式值不是原文（' + r2.val + '）');
            if (c2.cols === 2) {
              if (r2.lines.length < 2) bad.push('两列设置长值没折行（' + JSON.stringify(r2.lines) + '）');
              if (r2.lines.join('') !== r2.val) bad.push('两列设置长值被截断（画了「' + r2.lines.join('／') + '」/ 原文「' + r2.val + '」）');
              if (r2.truncated) bad.push('两列设置长值带省略号（' + r2.lines.join('／') + '）');
              if (r2.lastBottom > r2.cardBottom + 0.5) bad.push('两列设置长值末行越出卡片（底=' + r2.lastBottom.toFixed(1) + ' / 卡底=' + r2.cardBottom + '）');
            }
          }
          if (!wasOn) clickRow('cfgFast');
        }
      }
    }
    // 浮层开着时顶栏热区必须让路（别让点设置行时顺手又触发顶栏）
    tap(cx(devHit), cy(devHit));
    if (show('devOverlay')) bad.push('浮层开着时顶栏热区还在抢点击（打开跳层屏）');
    if (!show('cfgOverlay')) bad.push('浮层开着时顶栏点击把设置关掉了');
    if (closeH) tap(cx(closeH), cy(closeH));
    if (show('cfgOverlay')) bad.push('设置屏点「关闭」关不掉');
  }
  // ② 点 试：跳层屏自绘（四组塔 + 全部楼层 + 当前层金框 + 每层热区都在面板里）
  hide('cfgOverlay'); hide('devOverlay');
  tap(cx(devHit), cy(devHit));
  if (!show('devOverlay')) bad.push('点顶栏 试 打不开测试版跳层');
  else {
    tap(1, 1);
    const f = globalThis.__TM_DEV__();
    if (!f) bad.push('开了跳层屏但 __TM_DEV__ 是空（自绘没跑）');
    else {
      const total = GD && GD.floors ? GD.floors.length : 46;
      if (f.groups !== 4) bad.push('跳层屏塔组不是 4 组（' + f.groups + '）');
      if (f.floors !== total) bad.push('跳层屏楼层没画全（画了 ' + f.floors + ' / 共 ' + total + ' 层）');
      const fh = (f.hits || []).filter((h) => h.fi != null);
      if (fh.length !== total) bad.push('可点楼层热区不是 ' + total + ' 个（' + fh.length + '）');
      fh.forEach((h) => {
        if (h.x < f.panel.x - 0.5 || h.x + h.w > f.panel.x + f.panel.w + 0.5) bad.push('楼层按钮越出面板左右（fi=' + h.fi + '）');
        if (h.y < f.panel.y - 0.5 || h.y + h.h > f.panel.y + f.panel.h + 0.5) bad.push('楼层按钮越出面板上下（fi=' + h.fi + '）');
        if (h.y + h.h > f.close.y + 0.5) bad.push('楼层按钮压到「关闭」上（fi=' + h.fi + '）');
      });
      if (!(f.close && f.close.x >= f.panel.x && f.close.y + f.close.h <= f.panel.y + f.panel.h + 0.5)) bad.push('跳层屏「关闭」越出面板');
      if (f.curFi !== (E && E.state() ? E.state().floor : -1)) bad.push('跳层屏没标出当前层（curFi=' + f.curFi + '）');
      // 真点一层（进度 20 ＝ 钟塔 7 层 → 下标 19）：楼真的换了、屏关了
      const target = fh.filter((h) => h.fi === 19)[0];
      if (!target) bad.push('找不到第 20 层那颗按钮（fi=19）');
      else {
        const before = E.state().floor;
        tap(cx(target), cy(target));
        if (E.state().floor !== 19) bad.push('点跳层按钮楼层没换（' + before + ' → ' + E.state().floor + '）');
        if (show('devOverlay')) bad.push('跳完层跳层屏没关');
        // 再开一次：当前层金框跟到 19；点「关闭」关得掉
        tap(cx(devHit), cy(devHit));
        if (!show('devOverlay')) bad.push('跳完层后再次点 试 打不开跳层屏');
        else {
          tap(1, 1);
          const f2 = globalThis.__TM_DEV__();
          if (!f2 || f2.curFi !== 19) bad.push('跳完后当前层没跟到 19（curFi=' + (f2 && f2.curFi) + '）');
          if (f2 && f2.close) tap(cx(f2.close), cy(f2.close));
          if (show('devOverlay')) bad.push('跳层屏点「关闭」关不掉');
        }
      }
    }
  }
  // 清场：回到第一层并收起浮层（别给后续检查留脏）
  hide('cfgOverlay'); hide('devOverlay');
  if (tm && typeof tm.devJump === 'function' && E && E.state && E.state() && E.state().floor !== 0) {
    try { tm.devJump(0); } catch (e) {}
  }
  return bad;
}

// ---------- ㉓ 浮层进场叠化（2026-12-16 11:0x 加练 美术 焦点C）----------
// H5 每个 `.overlay.show` 都是 `fadeIn 0.18s ease-out`；画布此前一帧硬切。现在切屏第一帧先存旧屏快照，
// 180ms 内按 (1-k)² 叠回去。这里按真实点按路径量：刚切屏那帧 on 且 old≈1（不是硬切）、半程 0<old<0.5、
// +600ms 落定（on=false old=0，别一直压着旧屏）、同一屏空点重画不重播、换一屏（cfg→dev）重新从旧屏淡入。
function ovEnterCheck() {
  const bad = [];
  const d = doc();
  const P = globalThis.__TM_OVENTER__;
  const HT = globalThis.__TM_HUDTOP__;
  if (!P || !HT) return ['缺 __TM_OVENTER__ / __TM_HUDTOP__ 探针'];
  const hits = HT();
  const cfgHit = hits.filter((h) => h.id === 'btnCfg')[0];
  const devHit = hits.filter((h) => h.id === 'btnDev')[0];
  if (!cfgHit || !devHit) return ['顶栏 ⚙ / 试 热区不在（前一段应已核过）'];
  const cx = (h) => h.x + h.w / 2, cy = (h) => h.y + h.h / 2;
  const hide = (id) => { const e = d.getElementById(id); if (e && e.classList) e.classList.remove('show'); };
  hide('cfgOverlay'); hide('devOverlay');
  const realNow = Date.now;
  let off = 0;
  Date.now = () => realNow() + off;
  try {
    // ① 开设置那一帧：从旧屏整幅开始（旧帧权重 1），不是硬切
    // 阈值 0.5 而不是 0.99：Date.now 是真时钟，画这一帧本身就要 1–5ms，0.99 只给 0.9ms 余量
    // （2026-12-16 12:0x 实测 old=0.9889 就过了 1ms 判红，是量具的钟抖、不是进场坏了）。硬切＝old 0。
    tap(cx(cfgHit), cy(cfgHit));
    if (!show('cfgOverlay')) return ['点 ⚙ 打不开设置（前置段失败）'];
    tap(1, 1);   // 空点 ⇒ 重画浮层并登记本帧热区
    const p0 = P();
    if (!p0 || p0.cur !== 'cfgOverlay') bad.push('进场探针没记到 cfgOverlay（' + (p0 && p0.cur) + '）');
    if (!(p0 && p0.on && p0.old > 0.5)) bad.push('浮层切屏第一帧就是硬切（on=' + (p0 && p0.on) + ' old=' + (p0 && p0.old) + '，应旧屏整幅）');
    // ② 半程（90ms）：旧屏正在淡出（0 < old < 0.5）
    off = 90;
    tap(1, 1);
    const p1 = P();
    if (!(p1 && p1.on && p1.old > 0.05 && p1.old < 0.5)) bad.push('进场半程旧屏权重不对（on=' + (p1 && p1.on) + ' old=' + (p1 && p1.old) + '，应 0<old<0.5）');
    // ③ +600ms：落定，不再叠旧屏
    off = 600;
    tap(1, 1);
    const p2 = P();
    if (!p2 || p2.on || p2.old !== 0) bad.push('进场 600ms 后还在叠旧屏（on=' + (p2 && p2.on) + ' old=' + (p2 && p2.old) + '）');
    // ④ 同一屏停着空点重画：不许重播进场
    tap(1, 1);
    const p3 = P();
    if (!p3 || p3.on) bad.push('同一屏重画又触发进场（on=' + (p3 && p3.on) + '）');
    // ⑤ 关掉设置、开跳层屏：换一屏要重新从旧屏淡入
    const closeH = (globalThis.__TM_HITBOXES__().ov || []).filter((h) => h.id === 'cfgClose')[0];
    if (closeH) tap(cx(closeH), cy(closeH));
    if (show('cfgOverlay')) bad.push('设置屏点关闭关不掉');
    off = 1000;
    tap(cx(devHit), cy(devHit));
    if (!show('devOverlay')) bad.push('点 试 打不开跳层屏');
    else {
      tap(1, 1);
      const p4 = P();
      if (!p4 || p4.cur !== 'devOverlay') bad.push('换屏后进场探针没跟到 devOverlay（' + (p4 && p4.cur) + '）');
      if (!(p4 && p4.on && p4.old > 0.5)) bad.push('换屏后没有重新淡入（on=' + (p4 && p4.on) + ' old=' + (p4 && p4.old) + '）');
      off = 5000;
      tap(1, 1);
      const p5 = P();
      if (!p5 || p5.on || p5.old !== 0) bad.push('跳层屏 4 秒后还在叠旧屏（on=' + (p5 && p5.on) + ' old=' + (p5 && p5.old) + '）');
    }
  } finally {
    Date.now = realNow;
    hide('cfgOverlay'); hide('devOverlay');
  }
  return bad;
}

// ---------- ㉖ 顶栏层名 vs 进度轨（2026-12-16 20:0x 美术焦点B）----------
// 现象：画布进度轨是烘进 hudStrip 底图的静态图（按「第 1 层 · 门厅」80px 预留宽度拍死），
// 320 档或 4 字层名（钥房·再）时层名 12px 压到第一颗点上（实拍重叠 4–6px）。
// 改法：floorDots 不再烘进底图，paintHud 照 H5 flex 规则现画（层名全串不动、轨道从层名右缘 +8 起）。
// 判据：两档 × 短名/四字名，层名右缘必须留出间距在轨起点左侧、段数/当前段与 H5 同式（D.towerOf）。
function hudNameCheck() {
  const bad = [];
  const H = globalThis.__TM_HUDNAME__;
  const E = globalThis.window && globalThis.window.Engine;
  const GD = globalThis.window && globalThis.window.GAME_DATA;
  if (!H) return ['缺 __TM_HUDNAME__ 探针'];
  if (!E || !GD || !GD.towerOf) return ['缺 Engine / GAME_DATA.towerOf'];
  const redraw = (fn) => {
    try { fn(); } catch (e) { bad.push('跳层抛错：' + e.message); }
    if (globalThis.__TM_PAINT__) globalThis.__TM_PAINT__();
    return H();
  };
  const cases = [
    { fi: 0, must: '门厅' },
    { fi: 38, must: '钥房·再' },   // 进度 39：无名塔 13 层，四字层名 + 20 段轨（最挤的一档）
  ];
  for (const c of cases) {
    const s = redraw(() => { if (globalThis.window.__tm && globalThis.window.__tm.devJump) globalThis.window.__tm.devJump(c.fi); });
    if (E.state().floor !== c.fi) { bad.push('跳不到层下标 ' + c.fi + '（floor=' + E.state().floor + '）'); continue; }
    const tw = GD.towerOf(c.fi);
    const n = tw.floors.length, now = c.fi - tw.floors[0];
    if (s.text.indexOf(c.must) < 0) bad.push('顶栏层名不是全串（fi=' + c.fi + ' 读出「' + s.text + '」不含「' + c.must + '」）');
    if (s.n !== n) bad.push('进度轨段数不对（fi=' + c.fi + ' 画 ' + s.n + ' 段 / 应 ' + n + '）');
    if (s.now !== now) bad.push('进度轨当前段不对（fi=' + c.fi + ' now=' + s.now + ' / 应 ' + now + '）');
    if (!(s.right <= s.dotsX - 0.5)) bad.push('层名压到进度轨（fi=' + c.fi + ' 层名右缘 ' + s.right.toFixed(1) + ' / 轨起点 ' + s.dotsX.toFixed(1) + '）');
    if (!(s.dotsX >= s.x) || !(s.dotsRight <= SW + 0.5)) bad.push('进度轨越出屏（fi=' + c.fi + ' ' + s.dotsX.toFixed(1) + '..' + s.dotsRight.toFixed(1) + ' / 屏宽 ' + SW + '）');
    if (!(s.segW >= 1)) bad.push('进度轨单段宽 <1px（fi=' + c.fi + ' segW=' + s.segW.toFixed(2) + '）');
  }
  redraw(() => { if (globalThis.window.__tm && globalThis.window.__tm.devJump) globalThis.window.__tm.devJump(0); });
  return bad;
}

// ---------- ㉗ 立誓页滚动 + 余额/说明（2026-12-16 22:0x 加练 游戏性 焦点B）----------
// H5 `.vow-stage` 有 `max-height:92dvh; overflow-y:auto`；画布版此前不接纵向拖动 ⇒ 320×568 内容 ~757px，
// 后两张助力（贪婪 40✦ / 无名 48✦）与「换一座塔」整块在屏外，选不到也换不了；余额 ✦ N 与说明句也没读。
// 判据：一屏放得下（390）不滚且末项在屏内；超屏（320）上推能滚到底、末项进屏、拖过松手不算点、
// 下拉能回顶；余额/说明句真上屏。
function vowScrollCheck() {
  const bad = [];
  const S0 = globalThis.__TM_VOW_SCROLL__ ? globalThis.__TM_VOW_SCROLL__() : null;
  if (!S0) return ['缺 __TM_VOW_SCROLL__ 探针'];
  if (!show('vowOverlay')) return ['进立誓页时 vowOverlay 没 show'];
  const E = globalThis.window && globalThis.window.Engine;
  const started = () => !!(E && E.state && E.state());
  if (started()) bad.push('还没点誓约卡，局就已经开了（判据起点失效）');
  const getHb = () => (globalThis.__TM_HITBOXES__ ? globalThis.__TM_HITBOXES__().vow : []) || [];
  const last0 = getHb().find((b) => b.name === '换一座塔');
  if (!last0) return ['立誓页缺「换一座塔」热区'];
  const drawn = SHIELD.__texts.map((s) => String(s));
  if (!drawn.some((s) => /^✦\s*\d+$/.test(s.trim()))) bad.push('余额 ✦ 数量没画上屏（#vowEmber 没读）');
  if (drawn.join('').indexOf('是塔的记忆') < 0) bad.push('「✦ 是塔的记忆」说明句没画上屏（#vowEmberNote 没读）');

  if (S0.contentH <= SH + 8) {
    if (S0.sy !== 0) bad.push('一屏放得下却滚了（sy=' + S0.sy + '）');
    if (last0.y + last0.h > SH + 0.5) bad.push('一屏放得下但「换一座塔」在屏外（' + (last0.y + last0.h).toFixed(0) + '>' + SH + '）');
  } else {
    if (S0.sy !== 0) bad.push('刚进立誓页 sy 不是 0（' + S0.sy + '）');
    if (last0.y + last0.h <= SH) bad.push('内容超屏但「换一座塔」本来就在屏内（判据失效：' + S0.contentH + ' vs ' + SH + '）');
    const tx = Math.round(SW / 2);
    swipe(tx, Math.min(SH - 40, 520), 260);
    // 2026-12-17 07:0x：320×480 一屏只够 180px 手势行程（520→260 走不满），而内容高 734、
    // maxSy≈301 ⇒ 单手滑到不了底（不是滚不动，是探针把「滚到底」当一次滑到了）。照真玩家
    // 反复上推，直到 sy 不再增长（最多 5 次），再判末项进屏。
    let S1 = globalThis.__TM_VOW_SCROLL__();
    if (!(S1.sy > 0)) bad.push('上推没滚起来（sy=' + S1.sy + '）');
    for (let k = 0; k < 5; k++) {
      const want = Math.max(0, S1.contentH - SH + 24);
      if (S1.sy >= want - 0.5) break;
      swipe(tx, Math.min(SH - 40, 520), 260);
      const nx = globalThis.__TM_VOW_SCROLL__();
      if (!(nx.sy > S1.sy + 0.5)) { S1 = nx; break; }
      S1 = nx;
    }
    if (S1.sy > Math.max(0, S1.contentH - SH + 24) + 0.5) bad.push('滚过头（sy=' + S1.sy + ' > max ' + (S1.contentH - SH + 24) + '）');
    if (S1.sy < Math.max(0, S1.contentH - SH + 24) - 0.5) bad.push('反复上推仍滚不到底（sy=' + S1.sy.toFixed(1) + ' / max ' + (S1.contentH - SH + 24).toFixed(1) + '）');
    if (!show('vowOverlay')) bad.push('拖完松手被当成点（立誓页没了）');
    if (started()) bad.push('拖完松手把局开起来了（松手被当成点中卡片）');
    const all = getHb();
    const last1 = all.find((b) => b.name === '换一座塔');
    if (!last1 || last1.y + last1.h > SH + 0.5) bad.push('滚到底「换一座塔」仍在屏外（' + (last1 ? (last1.y + last1.h).toFixed(0) : '?') + '>' + SH + '）');
    const vows = all.filter((b) => b.vowId).sort((a, b) => b.y - a.y);
    if (!vows.length || vows[0].y < 0 || vows[0].y + vows[0].h > SH + 0.5) {
      bad.push('滚到底最后一张助力卡不在屏内（' + (vows[0] ? vows[0].y.toFixed(0) : '?') + '）');
    }
    // 拉回顶部，让流程照旧点第一张卡（与上推同：一屏行程不够就反复下拖，最多 5 次）
    swipe(tx, 260, Math.min(SH - 40, 520));
    let S2 = globalThis.__TM_VOW_SCROLL__();
    for (let k = 0; k < 5 && S2.sy > 0.5; k++) {
      swipe(tx, 260, Math.min(SH - 40, 520));
      const nx = globalThis.__TM_VOW_SCROLL__();
      if (!(nx.sy < S2.sy - 0.5)) { S2 = nx; break; }
      S2 = nx;
    }
    if (S2.sy !== 0) bad.push('下拖拉不回顶部（sy=' + S2.sy + '）');
  }
  return bad;
}

// ---------- ㉘ 标题屏入场错峰（2026-12-16 23:0x 加练 美术 焦点C）----------
// H5 标题是整页错峰（底图 1.4s 淡入 + 各件 0.62s 上浮 13px，延迟 0.1..0.8s）；画布此前一帧硬切。
// 判据：纯函数四拍（0 / 450 / 900 / 1600ms 错峰顺序）+ 实画重开一次用 Date.now 偏置量三拍
// （与 ovEnterCheck 同一套）；动画起点热区就要在（不等落定才能点）。
function titleEnterCheck() {
  const bad = [];
  const P = globalThis.__TM_TITLE_PLAN__, T = globalThis.__TM_TITLE__, R = globalThis.__TM_TITLE_RESTART__;
  if (!P || !T || !R) return ['缺 __TM_TITLE__ / __TM_TITLE_PLAN__ / __TM_TITLE_RESTART__ 探针'];
  const p0 = P(0), p450 = P(450), p900 = P(900), pEnd = P(1600);
  if (!(p0.photo === 0 && p0.els.sigil.a === 0 && p0.els.logo.a === 0 && p0.els.main.a === 0 && p0.els.meta.a === 0)) {
    bad.push('标题入场起点不对（t=0 应全透明，实测 photo=' + p0.photo + ' sigil=' + p0.els.sigil.a + ' main=' + p0.els.main.a + '）');
  }
  if (!(p0.els.sigil.dy === 13 && p0.els.logo.dy === 13 && p0.els.main.dy === 13 && p0.els.newRun.dy === 13)) {
    bad.push('标题入场起点位移不是 13px（sigil=' + p0.els.sigil.dy + ' logo=' + p0.els.logo.dy + '）');
  }
  if (!(p0.els.gear.dy === 0 && p0.els.utils.dy === 0 && p0.els.meta.dy === 0)) {
    bad.push('只淡入件（齿轮/工具行/履历）不该有位移（gear.dy=' + p0.els.gear.dy + '）');
  }
  if (!(p450.els.logo.a > 0 && p450.els.logo.a < 1 && p450.els.logo.dy > 0 && p450.els.logo.dy < 13)) {
    bad.push('标题入场 450ms 标题应在上浮途中（a=' + p450.els.logo.a + ' dy=' + p450.els.logo.dy + '）');
  }
  if (!(p450.els.main.a === 0 && p450.els.utils.a === 0 && p450.els.meta.a === 0)) {
    bad.push('标题件提前出现（450ms 主按钮/工具行/履历应仍为 0，实测 main=' + p450.els.main.a + '）');
  }
  if (!(p450.els.gear.a > 0 && p450.els.gear.a < 1)) bad.push('齿轮 450ms 应在淡入途中（a=' + p450.els.gear.a + '）');
  if (!(p900.els.sigil.a === 1 && p900.els.sigil.dy === 0 && p900.els.logo.a === 1)) {
    bad.push('标题入场 900ms 徽记/标题应已落定（sigil=' + p900.els.sigil.a + ' logo=' + p900.els.logo.a + '）');
  }
  if (!(p900.els.rule.a > 0 && p900.els.rule.a < 1 && p900.els.utils.a > 0 && p900.els.meta.a > 0)) {
    bad.push('标题入场 900ms 线/工具行/履历应在淡入途中（rule=' + p900.els.rule.a + ' meta=' + p900.els.meta.a + '）');
  }
  if (!(p450.photo > 0 && p450.photo < 1 && p900.photo > p450.photo && P(1400).photo === 1)) {
    bad.push('底图淡入 1.4s 不对（450=' + p450.photo + ' 900=' + p900.photo + ' 1400=' + P(1400).photo + '）');
  }
  if (!pEnd.done || !(pEnd.photo === 1 && pEnd.els.sigil.a === 1 && pEnd.els.main.a === 1 && pEnd.els.meta.a === 1 && pEnd.els.meta.dy === 0)) {
    bad.push('标题入场 1600ms 后未落定（done=' + pEnd.done + ' meta=' + pEnd.els.meta.a + ' photo=' + pEnd.photo + '）');
  }
  const realNow = Date.now;
  let off = 0;
  Date.now = () => realNow() + off;
  try {
    R();   // 重开入场（at = 当前时钟）
    const l0 = T();
    if (!l0.on) bad.push('标题入场重开后没起表（on=false）');
    if (!(l0.photo < 0.01)) bad.push('实画起点 photo 应透明（' + l0.photo + '）');
    const hb = (globalThis.__TM_HITBOXES__ && globalThis.__TM_HITBOXES__().title) || [];
    if (!hb.length) bad.push('动画起点热区不在（首帧就点不了）');
    off = 450;
    const l1 = T();
    if (!(l1.on && l1.photo > 0.05 && l1.photo < 1 && l1.els.main.a === 0 && l1.els.gear.a > 0)) {
      bad.push('实画 450ms 拍不对（on=' + l1.on + ' photo=' + l1.photo + ' main=' + l1.els.main.a + ' gear=' + l1.els.gear.a + '）');
    }
    off = 1700;
    tap(1, 1);   // 空点重画（标题路由会 paintTitle）
    const l2 = T();
    if (l2.on) bad.push('实画 1700ms 后仍在入场（on=true）');
    if (!(l2.photo === 1 && l2.els.meta.a === 1 && l2.els.main.dy === 0)) {
      bad.push('实画落定后数值不对（photo=' + l2.photo + ' meta=' + l2.els.meta.a + '）');
    }
    // 减弱特效档（H5 html.fx-low 把整页 animation 关掉）：画布同口径直接落定
    const S = globalThis.window && globalThis.window.__tm && globalThis.window.__tm.Settings;
    if (!S) bad.push('拿不到 Settings（减弱特效档没法核）');
    else {
      const oldFx = S.fx;
      if (oldFx !== 'low') S.cycleFx();   // fx 是只读 getter：只许走 cycleFx 同一入口
      if (S.fx !== 'low') bad.push('设置切不到减弱档（fx=' + S.fx + '）');
      R();
      const l3 = T();
      if (l3.on || l3.photo !== 1 || l3.els.meta.a !== 1 || l3.els.sigil.dy !== 0) {
        bad.push('减弱特效档标题仍在播入场（on=' + l3.on + ' photo=' + l3.photo + ' meta=' + l3.els.meta.a + '）');
      }
      if (S.fx !== oldFx) S.cycleFx();    // 还原（后续流程按全效档）
    }
  } finally {
    Date.now = realNow;
  }
  return bad;
}

// ---------- ㉙ 标题余烬粒子层（2026-12-17 03:0x 加练 美术 焦点D）----------
// H5 标题屏有一层 #titleEmbers（十余粒余烬慢飘，见 js/title.js），画布此前只有静态底图 + 入场错峰。
// 判据：高特效档画满 n 粒（7..22）且位置/透明度在图内 → 拨时钟多帧重画后余烬真在飘 →
// 减弱特效档整层不画（drawn=0）→ 切回高特效档又画回来。
function titleEmbersCheck() {
  const bad = [];
  const E = globalThis.__TM_TITLE_EMBERS__, R = globalThis.__TM_TITLE_RESTART__;
  if (!E || !R) return ['缺 __TM_TITLE_EMBERS__ 探针'];
  const S = globalThis.window && globalThis.window.__tm && globalThis.window.__tm.Settings;
  if (!S) return ['拿不到 Settings（余烬减弱档没法核）'];
  const realNow = Date.now;
  const oldFx = S.fx;
  let off = 0;
  Date.now = () => realNow() + off;
  try {
    if (S.fx === 'low') S.cycleFx();
    R();
    const e0 = E();
    if (!(e0.n >= 7 && e0.n <= 22)) bad.push('余烬粒数不在 7..22（' + e0.n + '）');
    if (!(e0.on && e0.drawn === e0.n)) bad.push('高特效档标题没画余烬（on=' + e0.on + ' drawn=' + e0.drawn + ' n=' + e0.n + '）');
    if (e0.w !== SW || e0.h !== SH) bad.push('余烬画布尺寸不对（' + e0.w + 'x' + e0.h + ' vs ' + SW + 'x' + SH + '）');
    // x 允许飘出左右缘（同 H5：只靠长度寿命退场，最远约 10px/s × 15s）；y 上界 h+60 是重生落点
    const out = e0.list.filter((p) => !(p.x >= -220 && p.x <= SW + 220 && p.y >= -24 && p.y <= SH + 60 && p.a > 0 && p.a <= 1 && p.tint >= 0 && p.tint < 3));
    if (out.length) bad.push('余烬粒子越界/坏值（' + out.length + ' 粒）');
    const before = e0.list.map((p) => p.y);
    // dt 封顶 0.05s/帧：拨 2s 一次不够（最多走 0.65px），按真实节奏拨 20 帧×50ms
    for (let i = 0; i < 20; i++) { off += 50; tap(1, 1); }   // 空点 → 标题路由重画并推进
    const e1 = E();
    const moved = e1.list.filter((p, i) => Math.abs(p.y - before[i]) > 0.5).length;
    if (!(moved >= Math.ceil(e1.n * 0.6))) bad.push('余烬没在飘（动 ' + moved + '/' + e1.n + ' 粒）');
    if (!(e1.frames - e0.frames >= 20)) bad.push('余烬帧计数没涨够（' + e0.frames + '→' + e1.frames + '）');
    // 减弱特效档：整层不画（同 H5 html.fx-low）
    S.cycleFx();   // → low
    R();
    const e2 = E();
    if (!(e2.low && !e2.on && e2.drawn === 0)) bad.push('减弱特效档仍在画余烬（low=' + e2.low + ' on=' + e2.on + ' drawn=' + e2.drawn + '）');
    S.cycleFx();   // → full
    R();
    const e3 = E();
    if (!(e3.on && e3.drawn === e3.n)) bad.push('切回高特效档余烬没回来（on=' + e3.on + ' drawn=' + e3.drawn + '）');
  } finally {
    Date.now = realNow;
    if (S.fx !== oldFx) S.cycleFx();
  }
  return bad;
}

// ---------- 标题屏点按迸溅（2026-12-17 09:1x 加练 游戏性 焦点A · 手感回归）----------
// H5 js/title.js 在 .ts-btn/.ts-gear 的 pointerdown 当场迸火星（主按钮 20 / 其余 12，向上扇面
// -π*0.92..-π*0.08、初速 36–170、重力 26、寿命 0.45–1.15s）。画布此前按下去要等松手换屏才有回应。
// 判据走真 touchStart：按在「当前这屏真实热区」上 → 当场生 20/12 颗、位置在触点、vy<0、参数在带内；
// 隔帧随余烬同一时钟上飘并受重力；寿命到了全退场；空点不生；fx-low 不生且清空。
function titleBurstCheck() {
  const bad = [];
  const E = globalThis.__TM_TITLE_EMBERS__, R = globalThis.__TM_TITLE_RESTART__;
  if (!E || !R) return ['缺 __TM_TITLE_EMBERS__ / __TM_TITLE_RESTART__ 探针'];
  const S = globalThis.window && globalThis.window.__tm && globalThis.window.__tm.Settings;
  if (!S) return ['拿不到 Settings（迸溅的减弱档没法核）'];
  const realNow = Date.now;
  const oldFx = S.fx;
  let off = 0;
  Date.now = () => realNow() + off;
  try {
    if (S.fx === 'low') S.cycleFx();
    R();   // 重画标题并落定热区
    const boxes = (globalThis.__TM_HITBOXES__().title || []);
    const prim = boxes.find((b) => b.id === 'btnNew' || b.id === 'btnContinue');
    const gear = boxes.find((b) => b.id === 'btnTitleCfg');
    if (!prim || !gear) { bad.push('标题热区缺主按钮或齿轮（' + boxes.map((b) => b.id).join(',') + '）'); return bad; }
    const s0 = E();
    const born0 = s0.sparkBorn;
    // ① 按主按钮中心 → 当场生 20 颗（不等松手）
    const px = prim.x + prim.w / 2, py = prim.y + prim.h / 2;
    touchStart(px, py);
    const s1 = E();
    if (s1.sparks.length !== 20) bad.push('按主按钮没当场迸 20 颗（' + s1.sparks.length + ' 颗）');
    if (s1.sparkBorn - born0 !== 20) bad.push('迸溅计数没 +20（' + (s1.sparkBorn - born0) + '）');
    const near = s1.sparks.filter((s) => Math.abs(s.x - px) <= 2 && Math.abs(s.y - py) <= 2);
    if (near.length !== s1.sparks.length) bad.push('火星没生在按下的那一点（' + (s1.sparks.length - near.length) + ' 颗偏了）');
    const badSp = s1.sparks.filter((s) => !(s.vy < 0 && s.r >= 0.7 - 1e-9 && s.r <= 1.8 + 1e-9 && s.max >= 0.45 - 1e-9 && s.max <= 1.15 + 1e-9
      && s.tint >= 0 && s.tint < 3 && Math.hypot(s.vx, s.vy) >= 36 - 1e-6 && Math.hypot(s.vx, s.vy) <= 170 + 1e-6));
    if (badSp.length) bad.push('火星参数越带（' + badSp.length + ' 颗不在 title.js 同值范围）');
    // ② 隔 3 帧（各 50ms）：同余烬时钟推进——往上飘（y 变小）、重力让 vy 变大
    const y0 = s1.sparks.reduce((a, s) => a + s.y, 0) / Math.max(1, s1.sparks.length);
    const vy0 = s1.sparks.reduce((a, s) => a + s.vy, 0) / Math.max(1, s1.sparks.length);
    for (let i = 0; i < 3; i++) { off += 50; tap(1, 1); }
    const s2 = E();
    const y2 = s2.sparks.reduce((a, s) => a + s.y, 0) / Math.max(1, s2.sparks.length);
    const vy2 = s2.sparks.reduce((a, s) => a + s.vy, 0) / Math.max(1, s2.sparks.length);
    if (!(s2.sparks.length && y2 < y0 - 0.5)) bad.push('火星没往上飘（y ' + y0.toFixed(1) + '→' + y2.toFixed(1) + '）');
    if (!(s2.sparks.length && vy2 > vy0 + 1)) bad.push('火星没吃重力（vy ' + vy0.toFixed(1) + '→' + vy2.toFixed(1) + '）');
    // ③ 寿命到（最长 1.15s）：再走 1.3s 应全退场
    for (let i = 0; i < 26; i++) { off += 50; tap(1, 1); }
    const s3 = E();
    if (s3.sparks.length) bad.push('火星寿命到了没退场（还剩 ' + s3.sparks.length + ' 颗）');
    // ④ 齿轮（非主按钮）→ 12 颗；空点不生
    touchStart(gear.x + gear.w / 2, gear.y + gear.h / 2);
    const s4 = E();
    if (s4.sparkBorn - born0 !== 32) bad.push('按齿轮没迸 12 颗（累计 ' + (s4.sparkBorn - born0) + '，应 32）');
    touchStart(2, SH - 2);
    const s5 = E();
    if (s5.sparkBorn !== s4.sparkBorn) bad.push('点空白处也迸了火星（' + (s5.sparkBorn - s4.sparkBorn) + ' 颗）');
    // ⑤ 减弱特效档：不迸、已有火星也不留
    S.cycleFx();   // → low
    R();
    const s6 = E();
    if (s6.sparks.length !== 0) bad.push('减弱档还留着火星（' + s6.sparks.length + ' 颗）');
    touchStart(px, py);
    const s7 = E();
    if (s7.sparkBorn !== s5.sparkBorn) bad.push('减弱档按主按钮仍迸火星（+' + (s7.sparkBorn - s5.sparkBorn) + '）');
    S.cycleFx();   // → full
    R();
  } finally {
    Date.now = realNow;
    if (S.fx !== oldFx) S.cycleFx();
  }
  return bad;
}

// ---------- ㉛ 全屏闪与顶栏高光（2026-12-17 08:0x 加练 美术 焦点C · 动效与转场）----------
// H5 高光时刻有三样 DOM+CSS 全屏/边框动效：#relicFlash（.on→.fade，金/红全景闪）、#hitFlash（.on 红边闪）、
// #topbar.relic-hit/.boss-hit（金/红呼吸光）。画布此前一样都不画（grep 零命中）——拾到遗物 / Boss 倒下只剩棋盘上
// 的光柱与粒子；H5 自己那份 #relicFlash 也从未挂上 `on`（js/main.js 只写基础类名）。本轮按同一组类名/时长/配色补画。
// 判据（假时钟拨表 + 真类名 + 真重画）：无类全 0 → 金 on 0.1s ease-out 亮起（半程 .75/满 1）→ fade 0.6s 退到 0 →
// 红 red 变体同亮 → hitFlash on(0.18s)/撤类 0.18s 退 → 顶栏金 1.1s / 红 1.2s 呼吸（22% 峰值、回落、归零）。
function flashCheck() {
  const bad = [];
  const F = globalThis.__TM_FLASH__;
  const P = globalThis.__TM_PAINT__;
  if (!F || !P) return ['缺 __TM_FLASH__ / __TM_PAINT__ 探针'];
  const d = doc();
  const rf = d.getElementById('relicFlash');
  const hf = d.getElementById('hitFlash');
  const tb = d.getElementById('topbar');
  if (!rf || !hf || !tb) return ['shim 缺 #relicFlash / #hitFlash / #topbar'];
  const realNow = Date.now;
  let off = 0;
  Date.now = () => realNow() + off;
  const clearAll = () => {
    rf.classList.remove('on', 'fade', 'red');
    hf.classList.remove('on');
    tb.classList.remove('relic-hit', 'boss-hit');
  };
  try {
    clearAll();
    off = 5000; P();   // 先把任何残留衰减走完
    let s = F();
    if (s.relic.alpha !== 0 || s.hit.alpha !== 0 || s.top.on) {
      bad.push('无类名时仍在闪（relic=' + s.relic.alpha + ' hit=' + s.hit.alpha + ' top=' + s.top.on + '）');
    }
    // ① 遗物金闪：.on 亮 0.1s ease-out
    off = 6000; rf.classList.add('on'); P();
    s = F();
    if (!(s.relic.on && !s.relic.fade && !s.relic.red && s.relic.alpha < 0.02)) {
      bad.push('金闪亮起第一帧不对（on=' + s.relic.on + ' alpha=' + s.relic.alpha + ' red=' + s.relic.red + '）');
    }
    off = 6050; P();
    s = F();
    if (Math.abs(s.relic.alpha - 0.75) > 0.02) bad.push('金闪 50ms 应 0.75（ease-out，实测 ' + s.relic.alpha + '）');
    off = 6100; P();
    s = F();
    if (s.relic.alpha !== 1) bad.push('金闪 100ms 应满亮（实测 ' + s.relic.alpha + '）');
    off = 6160; rf.classList.remove('on'); rf.classList.add('fade'); P();
    s = F();
    if (!(s.relic.fade && !s.relic.on && Math.abs(s.relic.alpha - 1) < 0.01)) {
      bad.push('金闪转 fade 起点不对（fade=' + s.relic.fade + ' on=' + s.relic.on + ' alpha=' + s.relic.alpha + '）');
    }
    off = 6460; P();   // 淡出半程 300ms：1 - 0.5² = 0.75
    s = F();
    if (Math.abs(s.relic.alpha - 0.75) > 0.02) bad.push('金闪淡出半程应 0.75（实测 ' + s.relic.alpha + '）');
    off = 6760; P();   // 600ms 归零
    s = F();
    if (!(s.relic.alpha === 0 && !s.relic.fade)) bad.push('金闪 0.6s 未退完（alpha=' + s.relic.alpha + ' fade=' + s.relic.fade + '）');
    rf.classList.remove('fade');
    // ② Boss 红闪（red 类 + 同一套时序）
    off = 7000; rf.classList.add('red'); rf.classList.add('on'); P();
    s = F();
    if (!(s.relic.red && s.relic.on && s.relic.alpha < 0.02)) bad.push('红闪没读 red 类（red=' + s.relic.red + ' on=' + s.relic.on + '）');
    off = 7120; P();
    s = F();
    if (s.relic.alpha !== 1) bad.push('红闪 100ms 应满亮（实测 ' + s.relic.alpha + '）');
    off = 7220; rf.classList.remove('on'); rf.classList.add('fade'); P();
    off = 7820; P();
    s = F();
    if (s.relic.alpha !== 0 || s.relic.fade) bad.push('红闪 0.6s 未退完（alpha=' + s.relic.alpha + ' fade=' + s.relic.fade + '）');
    rf.classList.remove('on', 'fade', 'red');
    // ③ 重击边缘红闪：on 0.18s ease-out → 撤类后 0.18s 线性退
    off = 8000; hf.classList.add('on'); P();
    s = F();
    if (!(s.hit.on && s.hit.alpha < 0.02)) bad.push('重击闪亮起第一帧不对（on=' + s.hit.on + ' alpha=' + s.hit.alpha + '）');
    off = 8090; P();
    s = F();
    if (Math.abs(s.hit.alpha - 0.75) > 0.02) bad.push('重击闪 90ms 应 0.75（实测 ' + s.hit.alpha + '）');
    off = 8180; P();
    s = F();
    if (s.hit.alpha !== 1) bad.push('重击闪 180ms 应满亮（实测 ' + s.hit.alpha + '）');
    off = 8200; hf.classList.remove('on'); P();
    s = F();
    if (s.hit.on || s.hit.alpha !== 1) bad.push('重击闪撤类起点不对（on=' + s.hit.on + ' alpha=' + s.hit.alpha + '）');
    off = 8290; P();
    s = F();
    if (Math.abs(s.hit.alpha - 0.25) > 0.02) bad.push('重击闪淡出半程应 0.25（ease-out 双向，实测 ' + s.hit.alpha + '）');
    off = 8380; P();
    s = F();
    if (s.hit.alpha !== 0) bad.push('重击闪 0.18s 未退完（实测 ' + s.hit.alpha + '）');
    // ④ 顶栏呼吸光：金 1.1s / 红 1.2s，22% 峰值后回落到 0
    off = 9000; tb.classList.add('relic-hit'); P();
    s = F();
    if (!(s.top.on && s.top.kind === 'relic' && s.top.a < 0.02)) bad.push('顶栏金晕没起（on=' + s.top.on + ' kind=' + s.top.kind + ' a=' + s.top.a + '）');
    off = 9242; P();
    s = F();
    if (!(s.top.a > 0.97)) bad.push('顶栏金晕 22% 应到峰值（实测 ' + s.top.a + '）');
    off = 9550; P();
    s = F();
    if (Math.abs(s.top.a - 0.641) > 0.03) bad.push('顶栏金晕 50% 应回落 ~0.64（实测 ' + s.top.a + '）');
    off = 10100; P();
    s = F();
    if (!(s.top.a === 0 && !s.top.on)) bad.push('顶栏金晕 1.1s 未落（a=' + s.top.a + ' on=' + s.top.on + '）');
    tb.classList.remove('relic-hit');
    off = 11000; tb.classList.add('boss-hit'); P();
    s = F();
    if (!(s.top.on && s.top.kind === 'boss')) bad.push('顶栏红晕没起（kind=' + s.top.kind + '）');
    off = 11264; P();
    s = F();
    if (!(s.top.a > 0.97)) bad.push('顶栏红晕 22% 应到峰值（实测 ' + s.top.a + '）');
    off = 12300; P();
    s = F();
    if (s.top.on || s.top.a !== 0) bad.push('顶栏红晕撤类后未归零（on=' + s.top.on + ' a=' + s.top.a + '）');
  } finally {
    Date.now = realNow;
    clearAll();
  }
  return bad;
}

setTimeout(() => {
  // 烘焙 rect 的换算探针（2026-12-13 18:0x）：390×844 是设计稿那块屏，系数必须恰好 1:1——
  // 不等于 1 说明 applyAll 被重复调用/用了错的基准，那会把所有实拍与热区一起缩偏。
  // 换成别的屏（TM_SMOKE_W/H）时这条不适用：那时系数本来就该不是 1。
  const k = globalThis.__TM_BAKE_K__ ? globalThis.__TM_BAKE_K__() : null;
  const kBad = !DESIGN_SCREEN ? []
    : !k ? ['没有 __TM_BAKE_K__ 探针（换算没接上）']
    : (Math.abs(k.kx - 1) > 1e-9 || Math.abs(k.ky - 1) > 1e-9) ? ['390×844 上系数不是 1:1（' + k.kx.toFixed(3) + ',' + k.ky.toFixed(3) + '）'] : [];
  if (kBad.length) { console.error('SMOKE_FAIL ' + kBad.join('；')); process.exit(1); }
  const titleBad = titleEnterCheck();
  const titleEmbBad = titleEmbersCheck();
  const titleBurstBad = titleBurstCheck();
  if (!tapBox('title')) { console.error('SMOKE_FAIL 标题屏没有热区（paintTitle 没跑？）'); process.exit(1); }
  setTimeout(() => {
    const towerOk = show('towerOverlay');
    tapBox('tower', 0); // 选塔页第一张塔卡
    setTimeout(() => {
      const vowOk = show('vowOverlay');
      const vowScrollBad = vowScrollCheck();
      tapBox('vow', 0);   // 立誓页第一条誓约
      setTimeout(() => {
        const s = globalThis.window.Engine && globalThis.window.Engine.state && globalThis.window.Engine.state();
        const shopBad = shopCheck();
        const pipBad = pipCheck();
        const warnBad = warnCheck();
        const logBad = logCheck();
        const stuckBad = stuckCheck();
        const toastBad = toastCheck();
        const toastOvBad = toastOverlayCheck();
        const guideBad = guideCheck();
        const stackBad = stackCheck();
        const flashBad = flashCheck();
        const shareBad = shareCheck();
        const boardBad = boardSelfCheck();
        const readBad = boardReadCheck();
        const rowsBad = boardRowsCheck();
        const nameBad = boardNameCheck();
        const pasteBad = boardPasteCheck();
        const echoBad = echoCheck();
        const apBad = autoPrepCheck();
        const hudBad = hudTopCheck();
        const hudNBad = hudNameCheck();
        const ovBad = ovEnterCheck();
        endShareCheck((endShareBad) => {
        dialogChoiceCheck((choiceBad) => {
          bsNameCheck((bsBad) => {
          console.log('选塔页:', towerOk ? 'OK' : 'FAIL',
            '| 标题入场:', titleBad.length ? 'FAIL ' + titleBad.join('；') : 'OK',
            '| 标题余烬:', titleEmbBad.length ? 'FAIL ' + titleEmbBad.join('；') : 'OK',
            '| 标题迸溅:', titleBurstBad.length ? 'FAIL ' + titleBurstBad.join('；') : 'OK',
            '| 立誓页:', vowOk ? 'OK' : 'FAIL',
            '| 立誓滚动:', vowScrollBad.length ? 'FAIL ' + vowScrollBad.join('；') : 'OK',
            '| 开局:', s ? 'OK floor=' + s.floor : 'FAIL',
            '| 货架:', shopBad.length ? 'FAIL ' + shopBad.join('；') : 'OK',
            '| 转发:', shareBad.length ? 'FAIL ' + shareBad.join('；') : 'OK',
            '| 榜下差距:', boardBad.length ? 'FAIL ' + boardBad.join('；') : 'OK',
            '| 榜读法:', readBad.length ? 'FAIL ' + readBad.join('；') : 'OK',
            '| 榜拆段:', rowsBad.length ? 'FAIL ' + rowsBad.join('；') : 'OK',
            '| 榜落款:', nameBad.length ? 'FAIL ' + nameBad.join('；') : 'OK',
            '| 榜贴码:', pasteBad.length ? 'FAIL ' + pasteBad.join('；') : 'OK',
            '| 回响屏:', echoBad.length ? 'FAIL ' + echoBad.join('；') : 'OK',
            '| 战备罗盘:', apBad.length ? 'FAIL ' + apBad.join('；') : 'OK',
            '| 顶栏图标:', hudBad.length ? 'FAIL ' + hudBad.join('；') : 'OK',
            '| 层名进度轨:', hudNBad.length ? 'FAIL ' + hudNBad.join('；') : 'OK',
            '| 浮层进场:', ovBad.length ? 'FAIL ' + ovBad.join('；') : 'OK',
            '| 结算转发:', endShareBad.length ? 'FAIL ' + endShareBad.join('；') : 'OK',
            '| 对白选项:', choiceBad.length ? 'FAIL ' + choiceBad.join('；') : 'OK',
            '| 首遇规则:', bsBad.length ? 'FAIL ' + bsBad.join('；') : 'OK',
            '| 徽记:', pipBad.length ? 'FAIL ' + pipBad.join('；') : 'OK',
            '| 提示条:', warnBad.length ? 'FAIL ' + warnBad.join('；') : 'OK',
            '| 日志:', logBad.length ? 'FAIL ' + logBad.join('；') : 'OK',
            '| 卡关条:', stuckBad.length ? 'FAIL ' + stuckBad.join('；') : 'OK',
            '| 成就卡:', toastBad.length ? 'FAIL ' + toastBad.join('；') : 'OK',
            '| 浮层成就卡:', toastOvBad.length ? 'FAIL ' + toastOvBad.join('；') : 'OK',
            '| 教学横幅:', guideBad.length ? 'FAIL ' + guideBad.join('；') : 'OK',
            '| 同屏挤压:', stackBad.length ? 'FAIL ' + stackBad.join('；') : 'OK',
            '| 高光闪:', flashBad.length ? 'FAIL ' + flashBad.join('；') : 'OK');
          process.exit(towerOk && vowOk && !titleBad.length && !titleEmbBad.length && !titleBurstBad.length && !vowScrollBad.length && s && !shopBad.length && !shareBad.length && !boardBad.length && !readBad.length && !rowsBad.length && !nameBad.length && !pasteBad.length && !echoBad.length && !apBad.length && !hudBad.length && !hudNBad.length && !ovBad.length && !endShareBad.length && !choiceBad.length && !bsBad.length && !pipBad.length && !warnBad.length && !logBad.length && !stuckBad.length && !toastBad.length && !toastOvBad.length && !guideBad.length && !stackBad.length && !flashBad.length ? 0 : 1);
          });
          });
        });
      }, 600);
    }, 500);
  }, 600);
}, 1000);
