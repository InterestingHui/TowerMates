// TowerMates · 微信小游戏主入口 v2
// 结构：dom-shim 安装全局 → 打包好的 H5 游戏代码 IIFE 执行 → main.js boot()
// 画布：主 canvas 全屏，Renderer.init 把它当 #game 画布用
// 帧循环：H5 代码内部自带 rAF 循环（render.js 的 schedule），shim 只透传
// 触控：wx.onTouchStart/Move/End → 合成 click/mousedown/mouseup 派发给虚拟 DOM
/* eslint-disable */
const shim = require('./dom-shim.js');
const { pickNote, fitEllipsis } = require('./textfit.js');
const SHOP_LAYOUT = require('./shop-layout.js');
// 中文折行单源（避头尾 + 末行补「…」+ 末行孤字再平衡），见 src/text-wrap.js 顶部说明。
const { wrapText, wrapBalanced } = require('./text-wrap.js');
// 重看提示的列表解析（组标题 / 每条台词 / 未读标记），纯函数 ⇒ Node 里可判，见 src/hint-rows.js。
const { parseHintRows } = require('./hint-rows.js');

// ids.js：index.html 扫出的 258 个元素 id，preload 用（必须在 buildTree 之前）
let TM_IDS = [];
try { TM_IDS = require('../ids.js'); } catch (e) {}
// main.js 动态 getElementById 的 9 个 id 不在静态 HTML 里（运行时 createElement/innerHTML 注入）：
// achBrokenHint/brokenSaveHint/cfgBrokenHint/noStoreHint/ssGo/ssStay/ssSub/ssTitle/stairOverlay
// shim 的 ensureElem 惰性补齐，$() 永不为 null
for (const extra of ['achBrokenHint','brokenSaveHint','cfgBrokenHint','noStoreHint','ssGo','ssStay','ssSub','ssTitle','stairOverlay']) {
  if (!TM_IDS.includes(extra)) TM_IDS.push(extra);
}
globalThis.__TM_ELEMENT_IDS__ = TM_IDS;

// ---------- 1. 安装全局 ----------
const g = GameGlobal || globalThis;
const canvas = wx.createCanvas();
const sysInfo = wx.getSystemInfoSync();
const DPR = Math.min(sysInfo.pixelRatio || 1, 2);
canvas.width = sysInfo.screenWidth * DPR;
canvas.height = sysInfo.screenHeight * DPR;

shim.gameScreen().w = sysInfo.screenWidth;
shim.gameScreen().h = sysInfo.screenHeight;
shim.gameScreen().dpr = DPR;
shim.window.devicePixelRatio = DPR;
shim.window.innerWidth = sysInfo.screenWidth;
shim.window.innerHeight = sysInfo.screenHeight;

// #game 元素先占位；真正绑哪张画布在 §1.6 决定（棋盘走离屏，主画布只做合成）
const gameElem = shim.ensureElem('game', 'canvas');
gameElem.style.width = sysInfo.screenWidth + 'px';
gameElem.style.height = sysInfo.screenHeight + 'px';

// WXBridge（js/wxbridge.js）读的是 window.wx；shim 的 window 是假对象，得把真 wx 挂上去，
// 否则「结算上报 + 请子域画榜」两条都会静默降级成空实现。
try { shim.window.wx = wx; } catch (e) {}
// 剪贴板桥（2026-12-17 04:0x 加练 社交）：H5 侧所有「复制」出口（结算页「把这一局发给朋友」、
// 榜面板的复制按钮……）都走 main.js 那一份 `writeClipboard` → `navigator.clipboard.writeText`。
// 小游戏里 shim 的 navigator.clipboard 是 null、execCommand 恒 false、也没有 createRange ⇒
// 结算页底部那颗点下去只会显示「复制失败，请手动复制」，而画布上没有可手动选中的文字。
// 这里只补平台能力（wx.setClipboardData），占位符判别 / 文案 / 回执仍只有 main.js 一份。
try {
  shim.window.navigator.clipboard = {
    writeText(text) {
      return new Promise((res, rej) => {
        if (typeof wx === 'undefined' || typeof wx.setClipboardData !== 'function') { rej(new Error('no clipboard')); return; }
        wx.setClipboardData({
          data: String(text == null ? '' : text),
          success: () => res(),
          fail: (e) => rej(e || new Error('setClipboardData fail')),
        });
      });
    },
  };
} catch (e) {}
// 按住选路圆盘（js/touch.js）：2026-12-11 起小游戏也接这套手势——用户要求「按住出轮盘」在新手引导里出现，
// 两个版本得是同一件事。真机手指按得比鼠标久，按住时限从 220ms 放宽到 380ms，
// 否则「点一下没走、反而冒出个盘」的老毛病会回来。
try { shim.window.__TM_ROUTE_HOLD_MS = 380; } catch (e) {}

shim.preload(TM_IDS);
shim.buildTree();
shim.installAudioClasses();

g.window = shim.window;
g.document = shim.document;
// rAF 真身存起来给 shim 用（shim 里 window.requestAnimationFrame 若直接引用自身会无限递归）
globalThis.__realRAF__ = typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame : (fn) => setTimeout(() => fn(Date.now()), 16);
globalThis.__realCAF__ = typeof cancelAnimationFrame !== 'undefined' ? cancelAnimationFrame : clearTimeout;
g.navigator = shim.window.navigator;
// Node 22（冒烟）里 globalThis.navigator 是只读 getter（没有 setter），上面那行赋值会静默失效
// ⇒ H5 代码读到的还是宿主 navigator、与真机不是同一份（剪贴板桥就白补了）。这里补一次 defineProperty。
try { Object.defineProperty(g, 'navigator', { value: shim.window.navigator, configurable: true, writable: true }); } catch (e) {}
g.location = shim.window.location;
g.localStorage = shim.window.localStorage;
g.sessionStorage = shim.window.localStorage;
g.requestAnimationFrame = shim.window.requestAnimationFrame;
g.cancelAnimationFrame = shim.window.cancelAnimationFrame;
g.performance = shim.window.performance;
g.Image = shim.window.Image;
g.AudioContext = shim.window.AudioContext;
g.webkitAudioContext = shim.window.webkitAudioContext;
g.getComputedStyle = shim.window.getComputedStyle;
g.ResizeObserver = shim.window.ResizeObserver;
g.MutationObserver = shim.window.MutationObserver;
g.IntersectionObserver = shim.window.IntersectionObserver;

// ---------- 1.5 Web API polyfill（小游戏环境缺的常用件） ----------
// URLSearchParams：backdrops/main/view 三处读 location.search 用
if (typeof g.URLSearchParams !== 'function' && typeof globalThis.URLSearchParams !== 'function') {
  class URLSearchParamsPoly {
    constructor(init) {
      this._m = new Map();
      const s = String(init == null ? '' : init);
      const q = s.startsWith('?') ? s.slice(1) : s;
      for (const kv of q.split('&')) {
        if (!kv) continue;
        const i = kv.indexOf('=');
        const k = i < 0 ? kv : kv.slice(0, i);
        const v = i < 0 ? '' : kv.slice(i + 1);
        this._m.set(decodeURIComponent(k), decodeURIComponent(v));
      }
    }
    get(k) { return this._m.has(k) ? this._m.get(k) : null; }
    has(k) { return this._m.has(k); }
    set(k, v) { this._m.set(k, String(v)); }
    delete(k) { this._m.delete(k); }
    forEach(cb) { this._m.forEach((v, k) => cb(v, k, this)); }
    toString() { return [...this._m].map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&'); }
  }
  g.URLSearchParams = URLSearchParamsPoly;
  shim.window.URLSearchParams = URLSearchParamsPoly;
}
// 其余常见缺件按需补：确保真机下一处一错不至于整包崩
if (typeof g.TextEncoder !== 'function') { g.TextEncoder = class { encode(s) { const b = new Uint8Array(String(s).length); for (let i = 0; i < b.length; i++) b[i] = String(s).charCodeAt(i) & 0xff; return b; } }; }
if (typeof g.TextDecoder !== 'function') { g.TextDecoder = class { decode() { return ''; } }; }
g.requestIdleCallback = shim.window.requestIdleCallback;
g.matchMedia = shim.window.matchMedia;

// ---------- 1.5b 分包预下载（CG 6.2MB 只能放分包） ----------
// 不等它完成：真下载完之前请求的 CG 会失败一次，但剧情是进塔后才看，正常来得及。
try {
  if (wx && typeof wx.loadSubpackage === 'function') {
    ['ui', 'ui2', 'cg1', 'cg2'].forEach((name) => wx.loadSubpackage({ name, fail() {} }));
  }
} catch (e) {}

// ---------- 1.6 棋盘用离屏画布，主画布只负责合成 ----------
// 为什么必须分开：H5 里棋盘是 #game 这张独立 canvas，靠 CSS 摆在 #stage 中区；
// 小游戏只有一块全屏画布，而 Renderer.layout() 会把 canvas.width/height 改成「棋盘大小」
// ——直接绑主画布的话，棋盘会缩在左上角，而且一改尺寸就把标题屏擦掉。
// 所以：#game 绑到离屏画布，Renderer 在离屏里随便折腾；主画布每帧只做「清屏 + 贴棋盘 + 画 HUD」。
const realCtx = canvas.getContext('2d');
const boardCanvas = wx.createCanvas();
shim.bindCanvas('game', boardCanvas);
const boardElem = shim.ensureElem('game', 'canvas');
boardElem.getContext = function (type) { return type === '2d' ? boardCanvas.getContext('2d') : null; };
// Renderer 会写 canvas.width/height（它以为这就是真画布）——必须转发到离屏画布上，
// 否则 Elem 上只是存了个数字，离屏画布还是默认 300×150，棋盘被裁掉。
try {
  Object.defineProperty(boardElem, 'width', {
    configurable: true, get: () => boardCanvas.width, set: (v) => { boardCanvas.width = v; },
  });
  Object.defineProperty(boardElem, 'height', {
    configurable: true, get: () => boardCanvas.height, set: (v) => { boardCanvas.height = v; },
  });
} catch (e) {}
// 走路/长按速查全靠 getBoundingClientRect 换算格子：必须给出去重合成后的真实位置，
// 不能让它用 shim 的近似布局表（那样点哪儿都偏，等于走不了路）。
boardElem.getBoundingClientRect = function () {
  const r = boardRect();
  return { left: r.left, top: r.top, width: r.w, height: r.h, right: r.left + r.w, bottom: r.top + r.h, x: r.left, y: r.top };
};

// 版面分区：顶栏要画楼层/属性，底部留一行日志，中间是棋盘
// 底栏那颗的宽度：借用按钮（paintStuckAid）与徽记行（paintPips）都要按它让位，
// 三处各写一遍 92 那天，改宽度就只改一处（同族坑：同一阈值多处硬编码）。
const GIVE_BTN_W = 92;
let HUD_H = 159, FOOT_H = 52;   // 159 = H5 顶栏实测高度（tools/wxgame-bake.js 拍下来的）
function layoutBox() {
  const g2 = shim.gameScreen();
  // 和 H5 一样：棋盘外面留一圈边距，外面再垫一块圆角暗板（H5 是 .board-wrap 的 padding + 底）
  const pad = 8;
  return { x: pad, y: HUD_H + 6, w: Math.max(80, g2.w - pad * 2), h: Math.max(90, g2.h - HUD_H - FOOT_H - 10) };
}
// Renderer 只认容器尺寸：把 #stage 的 clientWidth/Height 说成中区大小（shim 的 LAYOUT 是近似值，不能用）
const stageElem = shim.ensureElem('stage', 'main');
try {
  Object.defineProperty(stageElem, 'clientWidth', { configurable: true, get: () => layoutBox().w });
  Object.defineProperty(stageElem, 'clientHeight', { configurable: true, get: () => layoutBox().h });
} catch (e) {}

// 标题屏余烬画布 #titleEmbers：给一个小离屏（画到主画布之外，先不显示但接口要通）
// 小游戏 wx.createCanvas() 第二次调用返回离屏画布
const embersCanvas = wx.createCanvas();
embersCanvas.width = 400; embersCanvas.height = 400;
shim.bindCanvas('titleEmbers', embersCanvas);

// 全部浮层（index.html 里的 .overlay），顺序即 DOM 顺序：后面的盖住前面的
const OVERLAY_IDS = ['startOverlay', 'vowOverlay', 'towerOverlay', 'portraitOverlay', 'bossIntroOverlay',
  'dialogOverlay', 'shopOverlay', 'boardOverlay', 'prepOverlay', 'battleScene', 'codexOverlay', 'devOverlay',
  'cfgOverlay', 'hintBookOverlay', 'collectionOverlay', 'resetConfirmOverlay', 'altarOverlay', 'echoOverlay',
  'gateOverlay', 'tabOverlay', 'eventOverlay', 'heartOverlay', 'choiceOverlay', 'endOverlay',
  // 借一把力（广告位 aid 的选择屏，2026-12-12）：自绘，见 paintAdAidSelf
  'adAidOverlay'];

// ---------- 2. 触控 → 鼠标 + 屏幕状态点击路由 ----------
function touchListCs(tl) { return (tl || []).map((t) => ({ clientX: t.clientX ?? t.x, clientY: t.clientY ?? t.y })); }
let _lastTap = '';
let _curOverlay = '';
let _tapMiss = 0;
// 烘焙屏的纵向滚动：图鉴/结算这类内容比一屏高，H5 里是可滚动的，小游戏必须自己滚
const _ovScroll = {};
let _scrollDrag = null;
function _ovContentH(b) {
  let m = 0;
  for (const r of (b && b.rects) || []) m = Math.max(m, (r.y || 0) + (r.h || 0));
  return m;
}
// 内容区裁剪给底部留的 104px（吸底的「再来一局/榜单」条也在这条带里）：滚动上限必须按它算。
// 旧式 `_ovContentH - h + 24` 按整屏高算 ⇒ 滚到最底，内容下沿还差 80px 落在裁剪带下面：
// 结算页滚到底，「挑战码」值被切一半、「把这一局发给朋友」整颗在裁剪带外（只留一个能点的空热区）；
// 图鉴滚到底，成就末段 80px 永远看不到（2026-12-17 06:0x 实拍 + 逐屏算 rects 确认）。
const OV_CLIP_BOTTOM = 104;
function _ovMaxScroll(b) {
  const view = Math.max(0, shim.gameScreen().h - OV_CLIP_BOTTOM);
  return Math.max(0, _ovContentH(b) - view + 12);
}
function _ovScrollOf(id, b) { return Math.max(0, Math.min(_ovMaxScroll(b), _ovScroll[id] || 0)); }
let _dlgIdleAt = 0;   // 对白层「挂着 show 但没内容」的起始时刻
// 探针：把 UI 内部状态暴露出来（真机排查时同一条信息也画在左下角）
globalThis.__TM_UI_STATE__ = () => ({
  cur: _curOverlay, tap: _lastTap, miss: _tapMiss,
  tower: (_towerHitboxes || []).length, vow: (_vowHitboxes || []).length,
  towerIds: (_towerHitboxes || []).map((b) => b.id).join(','),
  forceVow: _forceVow, goal: _walkGoal ? (_walkGoal.x + ',' + _walkGoal.y) : '', walking: !!_walkTimer, err: globalThis.__TM_ERR__ ? String(globalThis.__TM_ERR__).split('\n')[0] : '',
});

function routeOverlayTap(x, y) {
  const cur = currentOverlay();
  _lastTap = Math.round(x) + ',' + Math.round(y);
  _curOverlay = cur || '(none)';

  // ① 标题屏：热区来自 paintTitle
  if (!cur || cur === 'startOverlay') {
    if (!inGame()) paintTitle();
    for (const hb of _titleHitboxes) {
      if (x >= hb.x && x <= hb.x + hb.w && y >= hb.y && y <= hb.y + hb.h) {
        const el = shim.document.getElementById(hb.id);
        if (el) {
          el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} });
          repaintScreens();
          return true;
        }
      }
    }
    return false;
  }

  // ② 选塔 / 立誓：两屏有各自的热区（卡里存着动态 Elem 引用）
  if (cur === 'towerOverlay' || cur === 'vowOverlay') {
    paintOverlays();
    const list = cur === 'towerOverlay' ? _towerHitboxes : _vowHitboxes;
    // 真机上画布尺寸与触摸坐标若有偏差，按矩形精确命中会全部落空（现象就是「点了没反应」）。
    // 兜底一：落在最近卡片 ±200px 内，就认作点了那张。
    let nearHb = null, nearD = 1e9;
    for (const hb of list) {
      const d = Math.hypot(x - (hb.x + hb.w / 2), y - (hb.y + hb.h / 2));
      if (d < nearD) { nearD = d; nearHb = hb; }
    }
    let hitHb = null;
    for (const hb of list) {
      if (x < hb.x || x > hb.x + hb.w || y < hb.y || y > hb.y + hb.h) continue;
      hitHb = hb; break;
    }
    if (!hitHb && nearHb && nearD < 200) hitHb = nearHb;
    if (hitHb) {
      const hb = hitHb;
      _tapMiss = 0;
      if (hb.id && cur === 'towerOverlay') _towerTapAt = Date.now();
      // 选塔：**直接调 openVow/enterTower**，不再依赖 DOM 派发。
      // 真机诊断行证明「点中了但没反应」：shim 的卡片节点和游戏绑监听的那批不是同一实例，
      // dispatch 出去没人接。业务函数是同一个入口，跳过 DOM 这一层最可靠。
      if (cur === 'towerOverlay' && hb.id) {
        try {
          const tm0 = (shim.window && shim.window.__tm) || g.__tm;
          const doc0 = (shim && shim.document) || document;
          const twEl = (doc0 && doc0.getElementById) ? doc0.getElementById('towerOverlay') : _ov('towerOverlay');
          _lastTowerId = hb.id;
          if (hb.st !== 'locked' && tm0 && tm0.openVow) {
            if (twEl && twEl.classList) { try { twEl.classList.remove('show'); } catch (e) {} }
            _vowScrollY = 0; _vowDrag = null;   // 每次进立誓页都从头看
            tm0.openVow(hb.id);
            // 复核：openVow 之后再摘一次（有的路径会把它重新挂上）
            if (twEl && twEl.classList && twEl.classList.contains && twEl.classList.contains('show')) {
              try { twEl.classList.remove('show'); } catch (e) {}
            }
            return true;
          }
          // 没有 openVow（或锁着）：直接切自绘选卡，保证能进游戏
          if (twEl && twEl.classList) { try { twEl.classList.remove('show'); } catch (e) {} }
          _forceVow = true;
          return true;
        } catch (e) {
          globalThis.__TM_ERR__ = String((e && e.stack) || e);
          // openVow 在真机上抛错 ⇒ 立刻用自绘选卡顶上，绝不把玩家留在选塔页
          try {
            const doc1 = (shim && shim.document) || document;
            const tw1 = doc1 && doc1.getElementById ? doc1.getElementById('towerOverlay') : null;
            if (tw1 && tw1.classList) tw1.classList.remove('show');
          } catch (e2) {}
          _forceVow = true;
          return true;
        }
      }
      // 立誓卡：先走业务函数（不依赖 DOM 实例身份），DOM 派发只作兜底
      if (cur === 'vowOverlay' && hb.vowId) { startRunDirect(hb.vowId); return true; }
      if (hb.elem) {
        try { hb.elem.dispatch('click', { target: hb.elem, preventDefault() {}, stopPropagation() {} }); }
        catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
        return true;
      }
      // 塔卡：直接按 id 让游戏自己走「点卡片」那条路
      if (cur === 'towerOverlay' && hb.id) {
        try {
          const tm2 = (shim.window && shim.window.__tm) || g.__tm;
          if (tm2 && tm2.pickTower) { tm2.pickTower(hb.id); return true; }
        } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
      }
      // elem 没拿到（innerHTML 结构变了/解析失败）：按索引回退到真实节点
      try {
        const sel = cur === 'towerOverlay' ? '.tw-card' : '.vow-card';
        const nodes = window.__DOMSHIM__ ? window.__DOMSHIM__.document.querySelectorAll(sel) : [];
        const node = nodes[hb.idx];
        if (node && node.dispatch) { node.dispatch('click', { target: node, preventDefault() {}, stopPropagation() {} }); return true; }
      } catch (e) {}
      return false;
    }
    // 兜底二：三次都没点中 ⇒ 自动替玩家选第一张可走的卡，绝不让流程停在这一屏
    _tapMiss = (_tapMiss || 0) + 1;
    if (_tapMiss >= 1 && list.length) {
      _tapMiss = 0;
      try {
        const tm3 = (shim.window && shim.window.__tm) || g.__tm;
        if (cur === 'towerOverlay') {
          const hb = list.find((b) => b.st !== 'locked') || list[0];
          // 先用卡片节点派发（这条最可靠），拿不到再退回 __tm.pickTower
          if (hb && hb.elem) {
            try { hb.elem.dispatch('click', { target: hb.elem, preventDefault() {}, stopPropagation() {} }); return true; } catch (e) {}
          }
          if (hb && hb.id && tm3 && tm3.pickTower) { tm3.pickTower(hb.id); return true; }
        } else {
          const id = (list[0] && list[0].vowId) || 'none';
          if (tm3 && tm3.chooseVow) { tm3.chooseVow(id); return true; }
        }
      } catch (e) {}
    }
    return false;
  }

  // ③ 其余浮层：先重画（热区/内容可能已变），再走通用按钮路由。
  //    浮层开着时绝不能把点击透给棋盘——否则点商店会顺手走一步。
  paintOverlays();
  if (_bakedCur === cur) {
    // 自绘屏（祭坛/设置）：热区来自它们自己的排版，先走通用路由，别落到烘焙底图那条
    if (cur === 'altarOverlay' || cur === 'cfgOverlay' || cur === 'eventOverlay' || cur === 'portraitOverlay') {
      paintOverlays();
      if (routeGenericOverlay(x, y, cur)) return true;
    }
    // 进烘焙屏先重建一次热区：有些屏（设置/图鉴）不是走 paintBakedGeneric 画的，
    // 只在那里登记会让它们「没有热区」⇒ 玩家点关闭没反应。
    try { _collectBakedHitboxes(bakeOf(cur)); } catch (e) {}
    // 重看提示：行/页脚的热区是自绘那份（`_hbRows`），先于 routeBaked 认
    if (cur === 'hintBookOverlay' && routeHintBook(x, y)) return true;
    // 货架：买 /「更多货」。热区是 paintShopBaked 按**这一帧的排版**登记的（`_shopHitboxes`），
    // 不走下面那个 `_ovHitboxes` 循环——那个数组在 `paintOverlays` 结尾就被清空，
    // 登记进去等于每帧归零（微信里点「买」一直静默，根在这里）。
    if (cur === 'shopOverlay' && (_shopHitboxes || []).length) {
      const tm = globalThis.window && globalThis.window.__tm;
      for (const hb of _shopHitboxes) {
        if (x < hb.x || x > hb.x + hb.w || y < hb.y || y > hb.y + hb.h) continue;
        // 不下发 DOM click：shim 里那两颗 `.si-buy` 是空壳，真监听的 node 在 H5 的
        // `shopRowCache` 里，派发过去也是石沉大海。直接走 H5 那一个入口（同一份逻辑）。
        if (hb.more) { if (tm && tm.shopExpand) tm.shopExpand(); }
        else if (tm && tm.shopBuy) tm.shopBuy(hb.dynId, hb.deny);
        return true;
      }
    }
    // 商店的「买」：按 data-id 找回真实的按钮元素
    for (const hb of _ovHitboxes) {
      if (!hb.dynId) continue;
      if (x < hb.x || x > hb.x + hb.w || y < hb.y || y > hb.y + hb.h) continue;
      const listEl = _ov('shopList');
      const keys = dynButtons(listEl);
      const hit = keys.find((k) => k.dataId === hb.dynId);
      const el = hit && listEl && listEl._dynChildren ? listEl._dynChildren.get(hit.key) : null;
      if (el) { el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} }); return true; }
      return false;
    }
    if (routeBaked(x, y, bakeOf(cur))) return true;
    return true;
  }
  if (routeGenericOverlay(x, y, cur)) { return true; }
  return true;
}

// 开局后：把触摸直接喂给棋盘元素（game 的 click 处理器 = 点格子走路；pointerdown 长按 = 怪物速查）。
// 关键是不再走 shim 的 hitTest（它按近似布局表命中，坐标必然偏），而是把真实 clientX/Y 发给画布，
// 由画布自己的 getBoundingClientRect（已在 §1.6 给出真实矩形）换算格子。
function inGame() {
  const W = shim.window;
  const st = (W.__tm && W.Engine && W.Engine.state) ? W.Engine.state() : null;
  return !!st;
}
function anyOverlayShown() {
  for (const id of OVERLAY_IDS) if (overlayShown(id)) return true;
  return false;
}
function boardEvent(type, x, y) {
  const ev = {
    type, clientX: x, clientY: y, pageX: x, pageY: y,
    pointerId: 1, pointerType: 'touch', button: 0, which: 1, isPrimary: true,
    target: boardElem, currentTarget: boardElem,
    preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {},
  };
  try { boardElem.dispatch(type, ev); } catch (e) {}
}
function feedBoard(type, x, y) {
  if (!inGame() || anyOverlayShown()) return false;
  const r = boardRect();
  if (x < r.left || x > r.left + r.w || y < r.top || y > r.top + r.h) return false;
  // 点格走路走我们自己的走位器：坐标 → 格子，然后整段走完。
  if (type === 'click') {
    try {
      // 46 层现图实测全是 13×13；render.js 的 COLS/ROWS 是跟着当前层 map 变的，
      // 这里写死会在换图尺寸时静默点偏（2026-12-17 05:2x 自检留待办：改从当前层 map 取）
      const cols = 13, rows = 13;
      const cx = Math.floor((x - r.left) / (r.w / cols));
      const cy = Math.floor((y - r.top) / (r.h / rows));
      const s0 = g.Engine && g.Engine.state ? g.Engine.state() : null;
      if (USE_WX_WALK && s0 && !(cx === s0.x && cy === s0.y)) {
        _walkRetry = 0;
        if (startWalkWx(cx, cy)) return true;
      }
    } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  }
  boardEvent(type, x, y);
  return true;
}

wx.onTouchStart((ev) => {
  const t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]);
  if (!t) return;
  const x = t.clientX ?? t.x, y = t.clientY ?? t.y;
  if (feedBoard('pointerdown', x, y)) return;
  // 顶栏三颗图标按下去当场亮一下（2026-12-17 02:1x 加练 游戏性 焦点A · 手感回归）：
  // H5 `.icon-btn:active` 按下去就有 scale(.94)；画布此前要等 touchEnd 把浮层画出来才有回应，
  // 轻点（按下到松手 <1 帧）时像没点上。只认局内且无浮层；命中记 _hudPress，paintHud 同一帧画亮底。
  try {
    if (!anyOverlayShown() && gameState()) {
      const hid = hudTopHitAt(x, y);
      if (hid) { _hudPress = { id: hid, at: Date.now() }; paintGameFrame(); }
    }
  } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  // 标题屏点按迸溅（2026-12-17 09:1x 加练 游戏性 焦点A · 手感回归）：与 H5 `js/title.js`
  // 在 `.ts-btn / .ts-gear` 的 pointerdown 同一条——按下去那一刻就迸，不等松手换屏。
  // 只认标题屏（无浮层或 startOverlay）；命中当前热区才迸（主按钮 20 颗 / 其余 12 颗，照 H5 primary 口径）。
  try {
    const tcur = currentOverlay();
    if (!tcur || tcur === 'startOverlay') {
      for (const hb of _titleHitboxes) {
        if (x >= hb.x && x <= hb.x + hb.w && y >= hb.y && y <= hb.y + hb.h) {
          _titleBurst(x, y, (hb.id === 'btnNew' || hb.id === 'btnContinue') ? 20 : 12);
          paintTitle();
          break;
        }
      }
    }
  } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  shim.dispatchPointer('mousedown', x, y);
});
wx.onTouchMove((ev) => {
  const t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]);
  if (!t) return;
  const x = t.clientX ?? t.x, y = t.clientY ?? t.y;
  // 立誓页纵向拖动（2026-12-16 22:0x）：内容比一屏高才接手势；上推（y 变小）向下滚，口径同烘焙屏
  try {
    if (currentOverlay() === 'vowOverlay' && _vowContentH > shim.gameScreen().h + 8) {
      if (!_vowDrag) _vowDrag = { y, moved: false };
      const dy = _vowDrag.y - y;
      if (Math.abs(dy) > 2) {
        _vowDrag.y = y; _vowDrag.moved = true;
        _vowScrollY = Math.max(0, Math.min(_vowContentH - shim.gameScreen().h + 24, _vowScrollY + dy));
        paintOverlays();
      }
      return;
    }
  } catch (e) {}
  // 烘焙屏纵向拖动：图鉴/结算的内容比一屏高
  try {
    const cur = currentOverlay();
    const bb = cur && bakeOf(cur);
    if (cur && bb && _ovContentH(bb) > shim.gameScreen().h + 8 && cur !== 'cfgOverlay') {
      if (_scrollDrag) {
        const dy = _scrollDrag.y - y;
        if (Math.abs(dy) > 2) {
          _ovScroll[cur] = _ovScrollOf(cur, bb) + dy;
          _scrollDrag.y = y;
          paintOverlays();
        }
      } else { _scrollDrag = { y, id: cur }; }
      return;
    }
  } catch (e) {}
  if (feedBoard('pointermove', x, y)) return;
  shim.dispatchPointer('mousemove', x, y);
});
wx.onTouchEnd((ev) => {
  _scrollDrag = null;
  _hudPress = null;   // 顶栏图标按压态松手即清（同 H5 :active；重画在下面各分支里发生）
  // 立誓页拖过的手势不算点（否则松手那一下会被当成点了某张誓约卡、直接开局）
  const vowDragMoved = !!(_vowDrag && _vowDrag.moved);
  _vowDrag = null;
  const t = (ev.changedTouches && ev.changedTouches[0]) || (ev.touches && ev.touches[0]);
  if (!t) return;
  const x = t.clientX ?? t.x, y = t.clientY ?? t.y;
  // 点下去的这一刻就自愈：对白层残留 show 但没内容 ⇒ 先摘掉，这一下点击直接落到棋盘上，
  // 玩家不用「点一次没反应、再点一次才走」。
  try {
    if (overlayShown('dialogOverlay')) {
      const typingNow = !!(g.__tm && __tm.typingInfo && __tm.typingInfo());
      if (!typingNow) {
        const de = _ov('dialogOverlay');
        if (de && de.classList) de.classList.remove('show');
        _dlgIdleAt = 0;
      }
    }
  } catch (e) {}

  // 自绘选卡：没有浮层但要选誓约（真机 openVow 抛错时的兜底路径）
  if (_forceVow) {
    const list = _selfVowPick || [];
    for (let i = 0; i < list.length; i++) {
      const hb = (_vowHitboxes || [])[i];
      if (!hb) continue;
      if (x < hb.x || x > hb.x + hb.w || y < hb.y || y > hb.y + hb.h) continue;
      try {
        startRunDirect(list[i]);
      } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
      _forceVow = false;
      return;
    }
    return;
  }
  // 中断行径（2026-12-11）：按钮是 paintWalkStop 画的，热区就是它自己的矩形。
  // 只在这一帧真画着（_walkBtn.on＝正在自动行走）时接管，且不能被浮层抢——浮层开着时按钮不画。
  if (_walkBtn.on && !anyOverlayShown()
      && x >= _walkBtn.x && x <= _walkBtn.x + _walkBtn.w
      && y >= _walkBtn.y && y <= _walkBtn.y + _walkBtn.h) {
    const tmW = (shim.window && shim.window.__tm) || g.__tm;
    try {
      if (tmW && tmW.stopWalkNow && tmW.stopWalkNow()) { repaintScreens(); return; }
    } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  }
  // 认输重来：命中就派发 H5 那颗 #giveUp 的 click，让 main.js 的监听器走同一条二次确认。
  // 小游戏不另写一套重置逻辑——两条路分叉迟早只有一条被修。
  if (_giveBtn.on && !anyOverlayShown()
      && x >= _giveBtn.x && x <= _giveBtn.x + _giveBtn.w
      && y >= _giveBtn.y && y <= _giveBtn.y + _giveBtn.h) {
    try {
      const gb = shim.document.getElementById('giveUp');
      if (gb && gb.click) { gb.click(); repaintScreens(); return; }
    } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  }
  // 借一把力（广告位 aid）：底栏那颗金边按钮，命中就打开选择屏——
  // 与 H5 卡关条里的 #sbAdBtn 是同一件事、同一个入口（__tm.openAidSheet）
  if (_aidBtn.on && !anyOverlayShown()
      && x >= _aidBtn.x && x <= _aidBtn.x + _aidBtn.w
      && y >= _aidBtn.y && y <= _aidBtn.y + _aidBtn.h) {
    const tmA = (shim.window && shim.window.__tm) || g.__tm;
    try {
      if (tmA && tmA.openAidSheet) { tmA.openAidSheet(); repaintScreens(); return; }
    } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  }
  // 卡关条（2026-12-14 00:0x）：条子是 DOM，热区是 paintStuckBar 记下的矩形。命中就派发 H5 那颗
  // #stuckBar 的 click——main.js 那一份监听器会念出「差 4 点防御」的完整办法，这里不另写一遍台词。
  if (_stuckBar.on && !anyOverlayShown()
      && x >= _stuckBar.x && x <= _stuckBar.x + _stuckBar.w
      && y >= _stuckBar.y && y <= _stuckBar.y + _stuckBar.h) {
    try {
      const sb = shim.document.getElementById('stuckBar');
      if (sb && sb.click) { sb.click(); try { paintGameFrame(); } catch (e) {} return; }
    } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  }
  // 顶栏「试」「⚙」（2026-12-16 08:0x）：烘焙进 hudStrip 的两颗图标此前没有热区（点了没反应）
  if (!anyOverlayShown() && hudTopTap(x, y)) { try { paintGameFrame(); } catch (e) {} return; }
  // 战备罗盘开关（2026-12-16 07:0x）：烘焙顶栏右下那颗胶囊，命中就派发 H5 #autoPrepBtn 的 click
  // （toggle + 音效 + 震动 + warn 顶栏提示条全走 main.js 那一条，同 giveUp/stuckBar）。
  if (!anyOverlayShown() && apTap(x, y)) { try { paintGameFrame(); } catch (e) {} return; }
  // 顶栏五枚徽记（2026-12-13 16:0x）：点一下念含义。H5 那五颗各自绑了 click → warn，
  // 这里不重写句子，只把它们的 `title` 抄出来画两行（`pipTap` 里那一句）。
  if (!anyOverlayShown() && pipTap(x, y)) { try { paintGameFrame(); } catch (e) {} return; }
  // 浮层屏（标题/选塔/立誓/其余 16 屏）优先
  if (vowDragMoved) return;
  if (routeOverlayTap(x, y)) return;
  if (feedBoard('pointerup', x, y) && feedBoard('click', x, y)) return;
  shim.dispatchPointer('mouseup', x, y);
  shim.dispatchPointer('click', x, y);
});
// 手势被系统打断（来电、切后台、通知栏下拉……）时 wx 只发 cancel 不发 end（2026-12-17 05:2x
// 变体4 自检·时序面）：拖动状态与顶栏按压亮底会原地粘住——亮底是画在画布上的静态像素，没人重画
// 就一直留在屏上（HUD_PRESS_MAX 只在重画时判）。这里对齐 onTouchEnd 的清态部分，不派发 click。
if (typeof wx.onTouchCancel === 'function') {
  wx.onTouchCancel(() => {
    _scrollDrag = null;
    _vowDrag = null;
    if (_hudPress) { _hudPress = null; try { paintGameFrame(); } catch (e) {} }
  });
}

// ---------- 2.9 冷启动带码：转发消息的 query 塞回 location.search ----------
// 小游戏没有地址栏：朋友点开转发消息进来时，码在 `wx.getLaunchOptionsSync().query` 里，
// H5 的落地逻辑只认 `location.search`。这里把它拼回去，**必须在 bundle 之前**——
// main.js boot() 只在启动时读一次 location.search，之后不再读。
// 自己编一遍「收下挑战」的第二个实现才是真该避的（两份迟早只有一份被修）。
let _appliedRival = '';
try {
  const lo = typeof wx.getLaunchOptionsSync === 'function' ? wx.getLaunchOptionsSync() : null;
  const lq = lo && lo.query;
  if (lq && lq.rival) {
    _appliedRival = String(lq.rival);
    shim.window.location.search = '?rival=' + encodeURIComponent(_appliedRival);
  }
} catch (e) { globalThis.__TM_ERR__ = 'launch query: ' + String((e && e.message) || e); }

// ---------- 3. 加载游戏代码（esbuild 产出的 bundle） ----------
try {
  require('../bundle.js');
  // H5 代码大量裸用 Engine/Renderer/GAME_DATA 等（浏览器里靠 window.xxx 成为全局）。
  // bundle IIFE 里裸标识符解析到 globalThis，这里把 window 上的游戏全局同步过去。
  const W = shim.window;
  const aliasKeys = ['Engine', 'Renderer', 'GAME_DATA', 'STORY', 'View', 'SCORE', 'Challenge', 'Daily', 'Ads', 'WXBridge', 'TouchGestures', 'Scenes', 'Achievements', 'Portraits', 'Backdrops', 'VowIcons', 'Meta', '__tm', '__tmCfg', '__tmTitleFx', 'TM_AD_UNITS'];
  for (const k of aliasKeys) {
    if (W[k] !== undefined && g[k] === undefined) {
      try { g[k] = W[k]; } catch (e) {}
    }
  }
} catch (e) {
  // 打完整 stack：真机上红字只有一行 message，定位不到是哪一句
  console.error('[wxgame] bundle load fail', (e && e.stack) || e);
  paintFatal(e);
  throw e;
}

// ---------- 3.2 转发（微信端此前零分享出口，2026-12-12 补） ----------
// 口径与 H5 一致：码只从**已经打完的那一局**来（`#myCode` / `#endCode` 由 main.js 写入），
// 本文件不另编一遍码——两套编码器分叉那天，「这链接是谁的那一局」就说不清了。
// imageUrl 用一张**专门按 5:4 裁过的卡**（assets/share/wxcard.webp → 转码成 jpg）。
// 2026-12-14：原先指向 `pkg/cg2/gate.jpg`，两处都不对——
//   ①构图：整批 CG 都是 860×1800（1:2.09），微信转发卡按 5:4 裁**中间 38%**，塔门那张裁完只剩一片栏杆纹理
//     （没有主体、缩略图里认不出是什么），等于每次转发都在替游戏发一张「铁栅栏照片」；
//   ②路径：`pkg/cg1` / `pkg/cg2` 是转码时**按体积均分算出来的**（`split:true` 的装箱结果），
//     写死一个 bin，下次任何一张 CG 变大变小都可能把它挪到另一个分包 ⇒ 静默指到不存在的文件，
//     微信回落成游戏截图且不报错（真机上完全看不出来）。
// 所以：图从改名表（assets-ext.js，转码器每次都重写）里查，查不到才退回空串。
// **不用 share-card.png**——那张卡印着「扫码即玩」的二维码，扫码去的是网页版，
// 网页版 12-11 起停止维护，发在微信里等于把玩家导去一个旧入口。
const SHARE_SRC = 'wxcard.webp';
function shareImage() {
  try {
    const map = require('../assets-ext.js');
    const hit = map && map[SHARE_SRC];
    if (hit) return hit;
    globalThis.__TM_ERR__ = 'share: 改名表里没有 ' + SHARE_SRC + '（跑 tools/wxgame-img-convert.js --only=share）';
  } catch (e) { globalThis.__TM_ERR__ = 'share: 读不到 assets-ext.js：' + String((e && e.message) || e); }
  return '';
}
const SHARE_TAGLINE = '第九十九位勇者，从今夜开始';
function shareCode() {
  for (const id of ['myCode', 'endCode']) {
    let t = '';
    try { const el = _ov(id); t = String((el && el.textContent) || '').trim(); } catch (e) { t = ''; }
    // 「—— 未达结局 ——」「—— 打完一局就有 ——」是占位符不是码（H5 的复制按钮也按这个前缀判）
    if (t && t.indexOf('——') !== 0) return t;
  }
  // 两处都没码 ≠ 玩家没打过：`#myCode` 只在**开过榜面板**时才写（`main.js` 写码那段的触发条件），
  // 而「战斗中随手点右上角转发」是社交面最常见的一次 ⇒ 那时卡片退回标语、query 为空，等于白转一次。
  // 回退到 main.js 那份判据（取哪一局 + 编码 + 落款）。本文件不另编一遍码，理由见上一段注释。
  try {
    const W = shim.window;
    const fn = W.__tm && W.__tm.myCode;
    if (typeof fn === 'function') {
      const t2 = String(fn() || '').trim();
      if (t2) return t2;
    }
  } catch (e) {}
  return '';
}
function sharePayload() {
  const code = shareCode();
  const q = code ? 'rival=' + code : '';
  let title = SHARE_TAGLINE;
  if (code) {
    try {
      const W = shim.window;
      const r = W.Challenge && typeof W.Challenge.decode === 'function' ? W.Challenge.decode(code) : null;
      const D = W.GAME_DATA;
      // 层号走 D.floorLabel（吃进度号 1–46），与 H5 榜上那句话同一个刻度
      if (r && D && typeof D.floorLabel === 'function') title = `我爬到${D.floorLabel(r.floor)}了，来追我`;
    } catch (e) {}
  }
  return { title, imageUrl: shareImage(), query: q };
}
try {
  if (typeof wx.onShareAppMessage === 'function') wx.onShareAppMessage(() => sharePayload());
  // 菜单里只留「转发」：小游戏右上角默认还带别的项，这一版只承诺得了这一条
  if (typeof wx.showShareMenu === 'function') wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage'] });
} catch (e) { globalThis.__TM_ERR__ = 'share: ' + String((e && e.message) || e); }

// 热启动：游戏在后台时点同事的转发消息进来走 onShow（不是冷启动），query 在这里。
// 同一条码只收一次（连点两条消息各收一次是应该的，重复 onShow 不该重复弹提示）。
try {
  if (typeof wx.onShow === 'function') {
    wx.onShow((res) => {
      try {
        const q = res && res.query;
        const code = q && q.rival ? String(q.rival) : '';
        if (!code || code === _appliedRival) return;
        _appliedRival = code;
        const land = shim.window.__tmLandRival;
        if (typeof land === 'function') land(code);
      } catch (e) { globalThis.__TM_ERR__ = 'onShow rival: ' + String((e && e.message) || e); }
    });
  }
} catch (e) {}

// ---------- 3.5 启动即画：标题屏垫底帧 ----------
// 微信启动页要等主 canvas 出现第一笔绘制才切走；H5 的标题屏是 DOM+CSS，shim 下没有样式引擎，
// 所以标题屏由这里直接在主 canvas 上手绘（游戏内棋盘则由 render.js 的 loop 正常接管）。
// 真机上 rAF 循环只画「开局后」的棋盘（covered()=true 时跳过），标题帧不会被覆盖，正好当背景。
// ⚠️ 这里是「照抄 CSS 的 canvas 版」：视觉参数全部来自 css/style.css 的
// .ts-photo / .ts-vignette / .ts-sigil / .ts-logo / .ts-rule / .ts-btn / .ts-util。
// 改 H5 首屏（换图、改字号、改文案、改菜单项）必须同步改这里，否则两版又长得不一样。
const TITLE_PHOTO = 'assets/title/one-ember.jpg';  // build.js 从 ../assets/title 拷进包
const TITLE_TAGLINE = '塔里的事，没有一件是它看起来的样子。';
let _titlePhoto = null, _titlePhotoState = 'idle';
let _titleHitboxes = [];

function ensureTitlePhoto() {
  if (_titlePhotoState !== 'idle') return;
  _titlePhotoState = 'loading';
  try {
    // 必须用 wx.createImage：shim 的 Image 只报宽高，不能 drawImage
    const im = (typeof wx !== 'undefined' && typeof wx.createImage === 'function')
      ? wx.createImage() : new g.Image();
    im.onload = () => {
      if (im.width > 0) { _titlePhoto = im; _titlePhotoState = 'ready'; }
      else { _titlePhotoState = 'fail'; }
      try { paintTitle(); } catch (e) {}
    };
    im.onerror = () => { _titlePhotoState = 'fail'; };
    im.src = TITLE_PHOTO;
  } catch (e) { _titlePhotoState = 'fail'; }
}

// canvas 没有 letter-spacing：按字逐个画，整体居中
function drawTracked(ctx, text, cx, baseline, spacing) {
  const chars = String(text).split('');
  let total = 0;
  const ws = chars.map((ch) => { const wd = ctx.measureText(ch).width; total += wd; return wd; });
  total += spacing * (chars.length - 1);
  let x = cx - total / 2;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  chars.forEach((ch, i) => { ctx.fillText(ch, x, baseline); x += ws[i] + spacing; });
  ctx.textAlign = prev;
}

// 塔徽（.ts-sigil 的 SVG 路径照着画：外菱 + 内菱 + 火苗）
function drawSigil(ctx, cx, cy, size) {
  const k = size / 48;                     // SVG viewBox 48×62
  const p = (x, y) => [cx + (x - 24) * k, cy + (y - 31) * k];
  ctx.save();
  ctx.lineWidth = 1.2;
  let a = p(24, 3), b = p(45, 31), c = p(24, 59), d = p(3, 31);
  ctx.strokeStyle = 'rgba(232,196,106,0.4)';
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.closePath(); ctx.stroke();
  a = p(24, 10); b = p(38, 31); c = p(24, 52); d = p(10, 31);
  ctx.strokeStyle = 'rgba(232,196,106,0.15)';
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.closePath(); ctx.stroke();
  // 火苗：底部圆鼓 + 尖端（近似 SVG 的泪滴）
  const f0 = p(24, 17), f1 = p(28.6, 28.4), f2 = p(24, 31);
  ctx.fillStyle = 'rgba(232,196,106,0.92)';
  ctx.beginPath();
  ctx.moveTo(f0[0], f0[1]);
  ctx.bezierCurveTo(f0[0] + 3 * k, f0[1] + 6 * k, f1[0], f1[1] - 4 * k, f1[0], f1[1]);
  ctx.arc(f2[0], f1[1], 4.6 * k, 0, Math.PI, false);
  ctx.bezierCurveTo(f0[0] - 2 * k, f0[1] + 8 * k, f0[0], f0[1] + 2 * k, f0[0], f0[1]);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

// 主按钮（.ts-btn.primary）：底部暖光 + 金描边 + 图标 + 字距 + 右侧 ›
function drawTitleBtn(ctx, cx, bx, by, bw, bh, label, icon) {
  ctx.save();
  _roundRect(ctx, bx, by, bw, bh, 14);
  ctx.clip();
  const bg = ctx.createLinearGradient(0, by, 0, by + bh);
  bg.addColorStop(0, 'rgba(58,45,27,0.92)');
  bg.addColorStop(1, 'rgba(21,17,13,0.95)');
  ctx.fillStyle = bg; ctx.fillRect(bx, by, bw, bh);
  const glow = ctx.createRadialGradient(cx, by + bh * 1.18, 2, cx, by + bh * 1.18, bw * 0.62);
  glow.addColorStop(0, 'rgba(255,138,60,0.26)');
  glow.addColorStop(1, 'rgba(255,138,60,0)');
  ctx.fillStyle = glow; ctx.fillRect(bx, by, bw, bh);
  ctx.restore();

  ctx.strokeStyle = 'rgba(232,196,106,0.52)';
  ctx.lineWidth = 1;
  _roundRect(ctx, bx, by, bw, bh, 14);
  ctx.stroke();

  const cy = by + bh / 2;
  ctx.fillStyle = '#ffe6b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '600 15px sans-serif';
  const track = 15 * 0.2;
  const labelW = ctx.measureText(label).width + track * (label.length - 1);
  const icoW = 18, gap = 10;
  const startX = cx - (labelW + icoW + gap) / 2;
  // 图标（火苗 / 播放三角）
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  if (icon === 'play') {
    ctx.moveTo(startX + 6, cy - 7); ctx.lineTo(startX + 6, cy + 7); ctx.lineTo(startX + 18, cy); ctx.closePath();
    ctx.fillStyle = '#ffe6b8'; ctx.fill();
  } else {
    ctx.moveTo(startX + 12, cy - 8);
    ctx.bezierCurveTo(startX + 13.5, cy - 2, startX + 17, cy, startX + 17, cy + 3);
    ctx.arc(startX + 12, cy + 3, 5, 0, Math.PI, false);
    ctx.bezierCurveTo(startX + 7, cy + 1, startX + 10.5, cy - 3, startX + 12, cy - 8);
    ctx.closePath();
    ctx.strokeStyle = '#ffe6b8'; ctx.lineWidth = 1.2; ctx.stroke();
  }
  ctx.restore();
  // 文字（带字距）
  ctx.fillStyle = '#ffe6b8';
  let tx = startX + icoW + gap;
  for (const ch of label) { ctx.fillText(ch, tx, cy + 1); tx += ctx.measureText(ch).width + track; }
  // ›
  ctx.textAlign = 'right';
  ctx.font = '20px sans-serif';
  ctx.fillStyle = 'rgba(255,230,184,0.42)';
  ctx.fillText('›', bx + bw - 16, cy + 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
}

function styleOf(id) { const el = _ov(id); return (el && el.style && el.style.display) || ''; }
function textOf(id) { const el = _ov(id); return (el && el.textContent) || ''; }
// 静态文案（index.html 里的死字：main.js 只改 hidden、不写 textContent）在 shim 里 textContent 恒空，
// 要从同一份生成的 screens.js 取（它就是从 index.html 抽的）。仅自绘屏需要（泛型屏已走 it.t 兜底）。
function screenEntryText(overlayId, id) {
  for (const it of (SCREENS[overlayId] || [])) if (it.id === id && it.t) return it.t;
  return '';
}

// 首页那几条「读不出来」的灰字（`.start-broken`）：H5 里是 main.js 动态插在 #startEmber
// 后面的 <p>，靠 CSS 排版；小游戏 CSS 全不生效 ⇒ 这里不读它，玩家就永远看不到
// 「存档损坏 / 旧数值版本 / 存不了 / 成就档坏 / 设置档坏」这五句话（2026-12-11 20:0x 记的 P1，
// 押了两轮）。多条并存时 main.js 会把次要的置 `hidden`（320 宽折行口径在那边），
// 所以这里只认没被藏起来的那一条——顺序照 main.js 的 ORDER 抄（进度 > 存不了 > 成就 > 设置）。
const HINT_IDS = ['brokenSaveHint', 'noStoreHint', 'achBrokenHint', 'cfgBrokenHint'];
function brokenHintText() {
  for (const id of HINT_IDS) {
    const el = _ov(id);
    if (!el || el.hidden) continue;
    const t = String(el.textContent || '').trim();
    if (t) return t;
  }
  return '';
}

// ---------- 标题屏入场（2026-12-16 23:0x · 加练 美术 焦点C）----------
// H5 标题屏是整页错峰动画：底图 1.4s 淡入（`.ts-photo img` tsPhotoIn ease-out），徽/标/线/副标/
// 主按钮/新局行各 0.62s 上浮 13px + 淡入（tsRise cubic-bezier(.2,.7,.2,1)，延迟 0.1/0.18/0.3/
// 0.38/0.46/0.52s），齿轮 0.8s@0.1、工具行 0.7s@0.74、底部履历 0.8s@0.8 只淡入（tsFade）。
// 画布端此前一帧硬切出整屏（还是 30 分频重画）——首屏是玩家看到的第一个东西，补同一套错峰。
// 热区始终按最终落点登记（与 H5 一样：元素在就能点，动画不拦手）。不缩放不 blur；一帧只多几个 alpha。
const TITLE_PHOTO_MS = 1400;
const TITLE_IN_MS = 620, TITLE_RISE = 13, TITLE_TOTAL_MS = 1600;
const TITLE_DELAY = { gear: 100, sigil: 100, logo: 180, rule: 300, desc: 380, main: 460, newRun: 520, utils: 740, meta: 800 };
const TITLE_FADE_MS = { gear: 800, utils: 700, meta: 800 };
const _titleIn = { active: false, at: 0 };
function _titleEnterEnd() { _titleIn.active = false; _titleIn.at = 0; }
function _titleEnterStart() { if (!_titleIn.at) { _titleIn.at = Date.now(); _titleIn.active = true; } }
// CSS cubic-bezier(x1,y1,x2,y2) 在 k 处的值（二分求 x(t)=k 再算 y(t)，12 步精度 ~1/4096）
function _cbz(k, x1, y1, x2, y2) {
  const kk = Math.max(0, Math.min(1, k));
  if (kk <= 0) return 0;
  if (kk >= 1) return 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2, u = 1 - m;
    const x = 3 * u * u * m * x1 + 3 * u * m * m * x2 + m * m * m;
    if (x < kk) lo = m; else hi = m;
  }
  const t = (lo + hi) / 2, u = 1 - t;
  return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t;
}
// 纯函数：给毫秒偏移，返回每个元素的 {a: 透明度, dy: 下移像素} 与 photo 透明度（绘制/探针同读）
function titlePlan(elapsed) {
  const t = Math.max(0, Number(elapsed) || 0);
  const rise = (d) => {
    const k = Math.max(0, Math.min(1, (t - d) / TITLE_IN_MS));
    const p = _cbz(k, 0.2, 0.7, 0.2, 1);
    return { a: p, dy: Math.round((1 - p) * TITLE_RISE * 10) / 10 };
  };
  const fade = (d, dur) => ({ a: _cbz(Math.max(0, Math.min(1, (t - d) / dur)), 0, 0, 0.58, 1), dy: 0 });
  return {
    done: t >= TITLE_TOTAL_MS,
    photo: _cbz(Math.max(0, Math.min(1, t / TITLE_PHOTO_MS)), 0, 0, 0.58, 1),
    els: {
      gear: fade(TITLE_DELAY.gear, TITLE_FADE_MS.gear),
      sigil: rise(TITLE_DELAY.sigil),
      logo: rise(TITLE_DELAY.logo),
      rule: rise(TITLE_DELAY.rule),
      desc: rise(TITLE_DELAY.desc),
      main: rise(TITLE_DELAY.main),
      newRun: rise(TITLE_DELAY.newRun),
      utils: fade(TITLE_DELAY.utils, TITLE_FADE_MS.utils),
      meta: fade(TITLE_DELAY.meta, TITLE_FADE_MS.meta),
    },
  };
}
function _titleFxLow() {
  try {
    const tm = (shim.window && shim.window.__tm) || g.__tm;
    const st = (tm && tm.Settings) || g.Settings || (shim.window && shim.window.Settings);
    return !!(st && st.fx === 'low');
  } catch (e) { return false; }
}

// ---------- 标题余烬粒子层（2026-12-17 03:0x · 加练 美术 焦点D · 对齐 H5 js/title.js）----------
// H5 标题屏在底图之上有一层 `#titleEmbers`（z-index 9，盖在正文/顶栏上面）：十来粒余烬从地面/塔门
// 慢慢升起（初始 y 偏下、向上 4–13px/s、左右轻摆+闪烁、三档色温），把「这地方还在烧」画出来；
// fx-low 整层静态落定。画布端此前只有静态底图 + 入场错峰，没有这层。
// 口径照 title.js：粒数 clamp(round(w*h/24000), 7, 22)、初始 y pow(rand,0.62) 偏下、
// 三色 #ffc37a/#ff9a4a/#ff6a26、dt 封顶 0.05s、到顶/到期在屏幕下沿重新生成、加法混合。
// 只画不碰状态：失败最多是没这层氛围，不影响「开始游戏」；点按迸溅（title.js burst）不在此层。
const TITLE_EMB_TINTS = ['#ffc37a', '#ff9a4a', '#ff6a26'];
const TITLE_EMB_MIN = 7, TITLE_EMB_MAX = 22;
let _titleEmbSpr = null;
const _titleEmb = { w: 0, h: 0, list: [], last: 0, drawn: 0, frames: 0 };
function _titleEmbSprites() {
  if (_titleEmbSpr) return _titleEmbSpr;
  const out = [];
  for (let i = 0; i < TITLE_EMB_TINTS.length; i++) {
    const c = wx.createCanvas();
    c.width = 32; c.height = 32;
    const gc = c.getContext('2d');
    const col = TITLE_EMB_TINTS[i];
    const n2 = parseInt(col.slice(1), 16);
    const rgb = ((n2 >> 16) & 255) + ',' + ((n2 >> 8) & 255) + ',' + (n2 & 255);
    const grd = gc.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, col);
    grd.addColorStop(0.3, col);
    grd.addColorStop(0.62, 'rgba(' + rgb + ',0.32)');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    gc.fillStyle = grd;
    gc.beginPath(); gc.arc(16, 16, 16, 0, Math.PI * 2); gc.fill();
    out.push(c);
  }
  _titleEmbSpr = out;
  return out;
}
function _titleEmbCount(w, h) {
  return Math.max(TITLE_EMB_MIN, Math.min(TITLE_EMB_MAX, Math.round((w * h) / 24000)));
}
function _titleEmbMake(initial, w, h) {
  const y = initial ? h * (0.12 + 0.88 * Math.pow(Math.random(), 0.62)) : h + 5 + Math.random() * 55;
  return {
    x: Math.random() * w,
    y,
    vy: -(4 + Math.random() * 9),
    drift: 3 + Math.random() * 6,
    ph: Math.random() * Math.PI * 2,
    sp: 0.5 + Math.random(),
    r: 1 + Math.random() * 1.5,
    a: (0.3 + Math.random() * 0.4) * (0.4 + 0.6 * (y / Math.max(1, h))),
    life: 0,
    max: 7 + Math.random() * 8,
    tint: (Math.random() * TITLE_EMB_TINTS.length) | 0,
  };
}
function _titleEmbSync(w, h) {
  if (_titleEmb.w === w && _titleEmb.h === h && _titleEmb.list.length) return;
  _titleEmb.w = w; _titleEmb.h = h;
  const n2 = _titleEmbCount(w, h);
  const list = [];
  for (let i = 0; i < n2; i++) list.push(_titleEmbMake(true, w, h));
  _titleEmb.list = list;
  _titleEmb.last = 0;
  _titleSparks.length = 0;   // 尺寸变了同一屏的旧火星不留（同 H5 seed() 清 sparks）
}
// —— 点按迸溅火星（js/title.js burst；2026-12-17 09:1x 加练 游戏性 焦点A · 手感回归）——
// H5 在 `.ts-btn / .ts-gear` 的 pointerdown 当场迸 12 颗（主按钮 primary 20 颗）：向上扇面
// （-π*0.92..-π*0.08）、初速 36–170px/s、重力 26、每帧 vx×0.985、寿命 0.45–1.15s、r 0.7–1.8、三色温随机。
// 画布端此前按下去要等松手（touchEnd 换屏）才有回应，轻点像没点上；同一层（#titleEmbers 之上、加法混合）补上。
// 只画不碰状态：fx-low（reduced）不迸；总量封顶 80 颗（连点不无限涨）。参数全部照 title.js 同值。
const TITLE_SPARK_MAX = 80;
const _titleSparks = [];
let _titleSparkBorn = 0;
function _titleBurst(x, y, count) {
  if (_titleFxLow()) return;
  const n = count || 12;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI * 0.92 + Math.random() * (Math.PI * 0.84);
    const sp = 36 + Math.random() * 134;
    _titleSparks.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0, max: 0.45 + Math.random() * 0.7,
      r: 0.7 + Math.random() * 1.1,
      tint: (Math.random() * TITLE_EMB_TINTS.length) | 0,
    });
    _titleSparkBorn++;
  }
  if (_titleSparks.length > TITLE_SPARK_MAX) _titleSparks.splice(0, _titleSparks.length - TITLE_SPARK_MAX);
}
function _titleSparkAdvance(dt) {
  for (let i = _titleSparks.length - 1; i >= 0; i--) {
    const s = _titleSparks[i];
    s.life += dt;
    s.vy += 26 * dt;
    s.vx *= 0.985;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.life > s.max) _titleSparks.splice(i, 1);
  }
}
// 按真实时钟推进（dt 封顶 0.05s：切后台回来不会瞬移）
function _titleEmbAdvance(w, h) {
  _titleEmbSync(w, h);
  const now = Date.now();
  const dt = _titleEmb.last ? Math.min(0.05, Math.max(0, (now - _titleEmb.last) / 1000)) : 0;
  _titleEmb.last = now;
  _titleEmb.frames++;
  const list = _titleEmb.list;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    p.life += dt;
    p.x += (p.drift * 0.35 + Math.sin(p.ph + p.life * p.sp) * 9) * dt;
    p.y += p.vy * dt;
    if (p.y < -24 || p.life > p.max) {
      const np = _titleEmbMake(false, w, h);
      for (const k in np) p[k] = np[k];
    }
  }
  _titleSparkAdvance(dt);   // 迸溅火星与余烬同一时钟推进
}
function _titleEmbDraw(ctx, w, h) {
  const spr = _titleEmbSprites();
  const list = _titleEmb.list;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const fadeIn = Math.min(1, p.life * 1.2);
    const fadeOut = Math.max(0, 1 - p.life / p.max);
    const flicker = 0.72 + 0.28 * Math.sin(p.ph + p.life * 3.1);
    const size = p.r * 8.5;
    const heightFade = 0.42 + 0.58 * Math.min(1, p.y / Math.max(1, h));
    const a = p.a * fadeIn * fadeOut * flicker * heightFade;
    ctx.globalAlpha = Math.min(1, a * 0.8);
    ctx.drawImage(spr[p.tint], p.x - size / 2, p.y - size / 2, size, size);
    // 实心核（同 title.js）：只有晕光时手机上缩成 1px 就等于没有
    ctx.globalAlpha = Math.min(1, a * 1.6);
    ctx.fillStyle = '#ffe0b0';
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, p.r * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  // 点按迸溅（同 title.js paintSpark）：只画晕光 sprite，大小随寿命缩、透明随寿命退
  for (let i = 0; i < _titleSparks.length; i++) {
    const s = _titleSparks[i];
    const k = 1 - s.life / s.max;
    const sz = s.r * 9 * (0.5 + k * 0.7);
    ctx.globalAlpha = Math.min(1, k * 1.6) * 0.9;
    ctx.drawImage(spr[s.tint], s.x - sz / 2, s.y - sz / 2, sz, sz);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  _titleEmb.drawn = list.length;
}
function paintTitle() {
  // 浮层开着时绝不许画封面：底图是异步 load 的，onload 常常晚到一步，
  // 会把已经画好的选塔/立誓/商店整屏盖掉（量具里就是这样抓到「封面压在卡上」的）。
  const busy = currentOverlay();
  if (busy && busy !== 'startOverlay') return;
  const scr = shim.gameScreen();
  const w = scr.w, h = scr.h;
  const ctx = realCtx;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  _titleHitboxes = [];
  // H5 `html.fx-low .ts-photo img / .ts-anim … { animation: none !important }`：
  // 设置里「画面特效·减弱」= 整页直接静态落定，不播错峰（两条入口都停，画布同口径）
  const fxLow = _titleFxLow();
  if (!fxLow) _titleEnterStart();
  const tPlan = titlePlan(fxLow ? TITLE_TOTAL_MS : Date.now() - _titleIn.at);
  if (tPlan.done) _titleIn.active = false;
  const TE = tPlan.els;
  // 余烬粒子：fx-low 不推进也不画（同 H5 整层停）；高特效档按真实时钟推进
  const embOn = !fxLow;
  if (embOn) _titleEmbAdvance(w, h); else _titleEmb.drawn = 0;
  if (!embOn) _titleSparks.length = 0;   // 减弱档：同「静态余烬」口径，迸溅不画也不留

  // ---- 底图：object-fit:cover + object-position:100% 50%（右对齐保住塔） ----
  // 底垫照 H5 `.overlay.title-screen` 的 #04060a（淡入期间透出它，不是主画布清屏的 #07090f）
  ctx.fillStyle = '#04060a';
  ctx.fillRect(0, 0, w, h);
  ensureTitlePhoto();
  if (_titlePhoto && _titlePhoto.width > 0) {
    const iw = _titlePhoto.width, ih = _titlePhoto.height;
    const sc = Math.max(w / iw, h / ih);
    ctx.save();
    ctx.globalAlpha = tPlan.photo;
    ctx.drawImage(_titlePhoto, w - iw * sc, (h - ih * sc) / 2, iw * sc, ih * sc);
    ctx.restore();
  } else {
    // 图还没到（启动首帧）或加载失败：先铺夜色，保证启动页能切走
    const grd = ctx.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#04060a');
    grd.addColorStop(0.58, '#0a0d14');
    grd.addColorStop(1, '#07080c');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
  }

  // ---- 暗幕（.ts-vignette 三层，数值照抄） ----
  let vg = ctx.createLinearGradient(0, 0, w * 0.52, 0);
  vg.addColorStop(0, 'rgba(3,5,9,0.56)');
  vg.addColorStop(0.5, 'rgba(3,5,9,0.3)');
  vg.addColorStop(1, 'rgba(3,5,9,0)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w * 0.52, h);

  vg = ctx.createLinearGradient(0, 0, 0, h);
  vg.addColorStop(0, 'rgba(3,5,9,0.24)');
  vg.addColorStop(0.24, 'rgba(3,5,9,0)');
  vg.addColorStop(0.64, 'rgba(3,5,9,0)');
  vg.addColorStop(0.84, 'rgba(3,5,9,0.3)');
  vg.addColorStop(0.97, 'rgba(4,6,10,0.68)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  // radial-gradient(132% 100% at 58% 44%)：用缩放后的圆近似椭圆
  ctx.save();
  ctx.translate(w * 0.58, h * 0.44);
  ctx.scale(1.32, 1);
  const rr = Math.max(w, h) * 0.56;
  const rgr = ctx.createRadialGradient(0, 0, rr * 0.52, 0, 0, rr);
  rgr.addColorStop(0, 'rgba(2,4,8,0)');
  rgr.addColorStop(1, 'rgba(2,4,8,0.36)');
  ctx.fillStyle = rgr;
  ctx.fillRect(-w, -h, w * 3, h * 3);
  ctx.restore();

  // ---- 排版：字号/间距按 CSS 的 clamp 换算 ----
  const cx = w / 2;
  const logoSize = Math.max(40, Math.min(62, w * 0.114));
  const logoH = logoSize * 1.12;
  const sigilW = 44, sigilH = sigilW * 62 / 48;
  const descLh = 22;
  const ruleW = Math.min(220, w * 0.64);
  const menuW = Math.min(360, w - 44);
  const btnH = 52, btnGap = 9, utilH = 30;
  const mainGap = Math.min(46, Math.max(24, h * 0.052));

  const hasSave = styleOf('btnContinue') !== 'none';   // 有存档时主按钮换成「继续游戏」
  const showNewRun = styleOf('newRunRow') !== 'none';
  const linkH = showNewRun ? 22 : 0;

  const totalH = sigilH + 9 + logoH + 15 + 1 + 11 + descLh + mainGap + btnH + btnGap + utilH
    + (showNewRun ? linkH + 4 : 0);
  let y = Math.max(56, Math.min(h - totalH - 44, (h - totalH) / 2 + 6));

  // 塔徽
  ctx.save();
  ctx.globalAlpha = TE.sigil.a; ctx.translate(0, TE.sigil.dy);
  drawSigil(ctx, cx, y + sigilH / 2, sigilW);
  ctx.restore();
  y += sigilH + 9;

  // 标题：叙体 + 熔金渐变 + 0.13em 字距（实色打底再叠渐变，和 CSS 一个思路）
  ctx.save();
  ctx.globalAlpha = TE.logo.a; ctx.translate(0, TE.logo.dy);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '700 ' + logoSize.toFixed(1) + 'px "Songti SC","STSong","Noto Serif SC","Source Han Serif SC",serif';
  const baseline = y + logoSize * 0.86;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#f2d79a';
  drawTracked(ctx, '再生魔塔', cx, baseline, logoSize * 0.13);
  ctx.restore();
  const lg = ctx.createLinearGradient(0, y + logoSize * 0.08, 0, y + logoSize * 1.02);
  lg.addColorStop(0, '#fff7dc');
  lg.addColorStop(0.3, '#f4dda6');
  lg.addColorStop(0.52, '#e8c46a');
  lg.addColorStop(0.78, '#b9853f');
  lg.addColorStop(1, '#a8783c');
  ctx.fillStyle = lg;
  drawTracked(ctx, '再生魔塔', cx, baseline, logoSize * 0.13);
  ctx.restore();
  y += logoH + 15;

  // 分隔线 + ✦（.ts-rule）
  const ry = Math.round(y) + 0.5;
  ctx.save();
  ctx.globalAlpha = TE.rule.a; ctx.translate(0, TE.rule.dy);
  const rg = ctx.createLinearGradient(cx - ruleW / 2, 0, cx + ruleW / 2, 0);
  rg.addColorStop(0, 'rgba(232,196,106,0)');
  rg.addColorStop(0.5, 'rgba(232,196,106,0.42)');
  rg.addColorStop(1, 'rgba(232,196,106,0)');
  ctx.strokeStyle = rg;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - ruleW / 2, ry); ctx.lineTo(cx - 13, ry);
  ctx.moveTo(cx + 13, ry); ctx.lineTo(cx + ruleW / 2, ry);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,159,107,0.8)';
  ctx.font = '9px serif';
  ctx.textAlign = 'center';
  ctx.fillText('✦', cx, ry + 3.5);
  ctx.restore();
  y += 1 + 11;

  // 副标（只留一个钩子）
  ctx.save();
  ctx.globalAlpha = TE.desc.a; ctx.translate(0, TE.desc.dy);
  ctx.fillStyle = 'rgba(214,219,230,0.7)';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(TITLE_TAGLINE, cx, y);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';
  y += descLh;

  // ---- 菜单 ----
  y += mainGap;
  const bx = cx - menuW / 2;
  const primaryId = hasSave ? 'btnContinue' : 'btnNew';
  ctx.save();
  ctx.globalAlpha = TE.main.a; ctx.translate(0, TE.main.dy);
  drawTitleBtn(ctx, cx, bx, y, menuW, btnH, hasSave ? '继续游戏' : '开始游戏', hasSave ? 'play' : 'flame');
  ctx.restore();
  _titleHitboxes.push({ id: primaryId, x: bx, y: y, w: menuW, h: btnH });
  y += btnH + btnGap;

  if (showNewRun) {
    ctx.save();
    ctx.globalAlpha = TE.newRun.a; ctx.translate(0, TE.newRun.dy);
    ctx.fillStyle = 'rgba(154,165,184,0.8)';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('开新局 · 放弃当前进度', cx, y + 14);
    ctx.restore();
    _titleHitboxes.push({ id: 'btnNewRun', x: bx, y: y, w: menuW, h: linkH });
    y += linkH + 4;
  }

  // 工具行：塔友榜 · 玩法（.ts-utils）
  const utilY = y + utilH / 2 + 2;
  ctx.save();
  ctx.globalAlpha = TE.utils.a;
  ctx.font = '11.5px sans-serif';
  ctx.fillStyle = 'rgba(154,165,184,0.8)';
  ctx.textAlign = 'right';
  ctx.fillText('塔友榜', cx - 22, utilY);
  ctx.textAlign = 'left';
  ctx.fillText('玩法', cx + 22, utilY);
  ctx.fillStyle = 'rgba(154,165,184,0.35)';
  ctx.textAlign = 'center';
  ctx.fillText('·', cx, utilY - 1);
  ctx.restore();
  _titleHitboxes.push({ id: 'btnBoard2', x: cx - 70, y: y, w: 48, h: utilH });
  _titleHitboxes.push({ id: 'btnHelp', x: cx + 22, y: y, w: 48, h: utilH });

  // 版本号：真机上「他跑的到底是哪一版」只能靠这个，别再加一轮猜
  if (WX_VER) {
    ctx.save();
    ctx.globalAlpha = TE.meta.a;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(154,165,184,0.45)';
    ctx.font = '10px sans-serif';
    ctx.fillText('wx ' + WX_VER, w - 10, h - 8);
    ctx.restore();
    ctx.textAlign = 'left';
  }

  // ---- 顶栏：只有齿轮（.ts-chrome / .ts-gear） ----
  const gs = 40, gx = w - 14 - gs, gy = 12;
  ctx.save();
  ctx.globalAlpha = TE.gear.a;
  ctx.fillStyle = 'rgba(6,9,15,0.5)';
  ctx.beginPath(); ctx.arc(gx + gs / 2, gy + gs / 2, gs / 2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const gcx = gx + gs / 2, gcy = gy + gs / 2;
  ctx.strokeStyle = 'rgba(214,219,230,0.62)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(gcx, gcy, 5.4, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const a2 = (Math.PI / 3) * i;
    ctx.beginPath();
    ctx.moveTo(gcx + Math.cos(a2) * 6.4, gcy + Math.sin(a2) * 6.4);
    ctx.lineTo(gcx + Math.cos(a2) * 8.2, gcy + Math.sin(a2) * 8.2);
    ctx.stroke();
  }
  ctx.restore();
  _titleHitboxes.push({ id: 'btnTitleCfg', x: gx - 6, y: gy - 6, w: gs + 12, h: gs + 12 });

  // ---- 底部：灰字提示（.start-broken）+ 履历（.ts-meta #startEmber） ----
  // 排版照 CSS：灰字在履历**下面**（DOM 里插在 #startEmber 之后），上边一条极淡的分隔线，
  // 字号 10.5 / 行高 1.55 / 色 #b58a68。320 宽最坏是「旧数值版本」那句 60 字 ⇒ 4 行，
  // 底边距 12px，履历整体上提到灰字块之上（原来固定 h-34，有灰字时会被压在底下看不见）。
  ctx.save();
  ctx.globalAlpha = TE.meta.a;
  const hintTxt = brokenHintText();
  let emberY = h - 34;
  if (hintTxt) {
    const hintW = Math.min(330, w - 44);
    const hintLh = 16;
    ctx.font = '10.5px sans-serif';
    const lines = wrapBalanced(ctx, hintTxt, hintW, 4);
    // 底边留 26px：右下角那颗 `wx 0.5.x` 版本号的基线在 h-8，末行压到 h-12 会跟它叠字
    // （320×480 实拍抓到，「从新的一局开始吧」的「吧」正好盖在版本号上）。
    const lastBase = h - 26;
    const topBase = lastBase - (lines.length - 1) * hintLh;
    ctx.strokeStyle = 'rgba(216,191,133,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - hintW / 2, topBase - 12.5);
    ctx.lineTo(cx + hintW / 2, topBase - 12.5);
    ctx.stroke();
    ctx.fillStyle = 'rgba(181,138,104,0.95)';
    ctx.textAlign = 'center';
    lines.forEach((ln, i) => ctx.fillText(ln, cx, topBase + i * hintLh));
    emberY = topBase - 26;
  }
  const ember = (textOf('startEmber') || '').trim();
  if (ember) {
    ctx.fillStyle = 'rgba(140,150,168,0.75)';
    ctx.font = '10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ember.length > 30 ? ember.slice(0, 30) : ember, cx, emberY);
  }
  ctx.restore();
  ctx.textAlign = 'center';
  // ---- 余烬粒子层（H5 #titleEmbers z-index 9：盖在正文与顶栏之上，不拦手） ----
  if (embOn) {
    try { _titleEmbDraw(ctx, w, h); } catch (e) { _titleEmb.drawn = 0; }
  }
}
globalThis.__TM_TITLE__ = () => {
  const t = _titleIn.at ? Math.max(0, Date.now() - _titleIn.at) : TITLE_TOTAL_MS;
  const p = titlePlan(t);
  return { on: _titleIn.active, t, photo: p.photo, els: p.els, done: p.done };
};
globalThis.__TM_TITLE_PLAN__ = (ms) => titlePlan(ms);
globalThis.__TM_TITLE_RESTART__ = () => { _titleEnterEnd(); paintTitle(); };
globalThis.__TM_TITLE_EMBERS__ = () => {
  const low = _titleFxLow();
  const list = _titleEmb.list;
  return {
    on: !low && _titleEmb.drawn > 0,
    low, w: _titleEmb.w, h: _titleEmb.h,
    n: list.length, drawn: _titleEmb.drawn,
    frames: _titleEmb.frames,
    list: list.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, r: p.r, a: p.a, tint: p.tint, life: p.life })),
    sparks: _titleSparks.map((s) => ({ x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10, vx: s.vx, vy: s.vy, r: s.r, life: s.life, max: s.max, tint: s.tint })),
    sparkBorn: _titleSparkBorn,
  };
};

// ---------- 3.6 屏幕状态渲染器：把 shim DOM 的关键状态画上画布 ----------
// 选塔页 / 立誓页 / 游戏内 HUD+棋盘。棋盘交由 render.js 的 loop（开局后 covered()=false 才画）。
// 这里负责「overlay 屏」——它们在 H5 是 DOM 浮层，shim 下画成 canvas 版式。
const _ov = (id) => shim.document.getElementById(id);
function overlayShown(id) {
  const el = _ov(id);
  return !!(el && el.classList && el.classList.contains('show'));
}
// DOM 顺序里最后一个 show 的浮层＝当前这屏（后面的盖住前面的）
function currentOverlay() {
  // 立誓页一旦显示就压过选塔页：openVow 不会替我们摘掉 towerOverlay，
  // 两个同时挂 show 时按列表顺序会一直画选塔页 —— 玩家看到的就是「点了没反应」。
  if (overlayShown('vowOverlay')) return 'vowOverlay';
  let cur = null;
  for (const id of OVERLAY_IDS) if (overlayShown(id)) cur = id;
  return cur;
}

// ---------- 浮层进场叠化（2026-12-16 11:0x · 加练 美术 焦点C）----------
// H5 每个 `.overlay.show` 都带 `animation: fadeIn 0.18s ease-out`（css 738 行）——新屏从旧屏上淡出来；
// 画布端各浮层此前全是一帧硬切（标题→选塔、点 ⚙、开榜、弹路遇/祭坛/对白，整块突然出现）。
// 画布没有 CSS 透明度动画：切屏那一帧先把主画布整幅存一张离屏快照（＝上一屏最后的样子），
// 之后 180ms 内每帧把新屏画完，再把快照按 (1-k)² 叠回去（＝新屏 ease-out 淡入，与 H5 同一档）。
// 快照失败/上下文拿不到就退回硬切（画出来比看着顺重要）；k≥1 即停叠，之后的重画把最后那点残影冲掉。
// 注意：`_ovEnter.cur` 只在切屏时改（同一屏重画不重播），浮层收起/回标题由渲染循环与入口分支清掉。
const OV_ENTER_MS = 180;
const _ovEnter = { cur: '', at: 0 };
let _ovSnapCv = null, _ovSnapCtx = null;
function _ovEnterSkip(cur) {
  const c = cur || '';
  if (_ovEnter.cur !== c) { _ovEnter.cur = c; _ovEnter.at = 0; }
}
function _ovEnterBegin(cur) {
  if (_ovEnter.cur === cur) return;
  _ovEnter.cur = cur;
  _ovEnter.at = 0;
  try {
    if (!_ovSnapCv) _ovSnapCv = wx.createCanvas();
    const tw = canvas.width, th = canvas.height;
    if (!(tw > 0) || !(th > 0)) return;
    if (_ovSnapCv.width !== tw || _ovSnapCv.height !== th) {
      _ovSnapCv.width = tw; _ovSnapCv.height = th;
      _ovSnapCtx = null;
    }
    if (!_ovSnapCtx) _ovSnapCtx = _ovSnapCv.getContext('2d');
    if (!_ovSnapCtx) return;
    _ovSnapCtx.setTransform(1, 0, 0, 1, 0, 0);
    _ovSnapCtx.globalAlpha = 1;
    _ovSnapCtx.clearRect(0, 0, tw, th);
    _ovSnapCtx.drawImage(canvas, 0, 0);
    _ovEnter.at = Date.now();
  } catch (e) { _ovEnter.at = 0; }
}
function _ovEnterBlend(ctx) {
  if (!_ovEnter.at || !_ovSnapCv) return;
  const k = Math.min(1, (Date.now() - _ovEnter.at) / OV_ENTER_MS);
  if (k >= 1) { _ovEnter.at = 0; return; }
  try {
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = (1 - k) * (1 - k);
      ctx.drawImage(_ovSnapCv, 0, 0);
    } finally { ctx.restore(); }
  } catch (e) { _ovEnter.at = 0; }
}
globalThis.__TM_OVENTER__ = () => {
  const k = _ovEnter.at ? Math.max(0, Math.min(1, (Date.now() - _ovEnter.at) / OV_ENTER_MS)) : 1;
  const on = !!_ovEnter.at && k < 1;
  return { cur: _ovEnter.cur, on, k, old: on ? (1 - k) * (1 - k) : 0 };
};

function paintOverlays() {
  _foldBtns = [];   // 每帧重算：这一帧没画烘焙浮层就没有折叠线按钮（探针不撒谎）
  const g2 = shim.gameScreen();
  const w = g2.w, h = g2.h;
  const cur = currentOverlay();
  if (!cur || cur === 'startOverlay') { _ovEnterSkip(cur); paintTitle(); return; }
  _titleEnterEnd();
  _titleHitboxes = [];
  const ctx = realCtx;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // 切屏那一帧：先把上一屏（此刻画布上那幅）存快照，再往下画新屏（见上方 _ovEnterBegin 注释）
  _ovEnterBegin(cur);

  const cw = canvas.width / DPR, chh = canvas.height / DPR;   // 以画布为准，免得游戏屏尺寸滞后
  if (cur === 'towerOverlay') {
    ctx.fillStyle = 'rgba(4,6,10,0.88)'; ctx.fillRect(0, 0, cw, chh);
    try { paintTowerScreen(ctx, w, h); _vowHitboxes = []; }
    catch (e) { __TM_ERR__ = String((e && e.stack) || e); try { paintVowFallback(ctx, w, h); } catch (e2) {} }
  } else if (cur === 'vowOverlay') {
    ctx.fillStyle = 'rgba(4,6,10,0.88)'; ctx.fillRect(0, 0, cw, chh);
    try { paintVowScreen(ctx, w, h); _towerHitboxes = []; }
    catch (e) { __TM_ERR__ = String((e && e.stack) || e); try { paintVowFallback(ctx, w, h); _towerHitboxes = []; } catch (e2) {} }
  } else if (cur === 'altarOverlay' || cur === 'cfgOverlay' || cur === 'eventOverlay' || cur === 'adAidOverlay' || cur === 'devOverlay') {
    // 自绘屏：热区来自自己的排版，**进 paintOverlays 就画**，不依赖烘焙分支是否命中
    _towerHitboxes = []; _vowHitboxes = [];
    if (cur === 'altarOverlay') paintAltarSelf(ctx, w, h, bakeOf(cur) || {});
    else if (cur === 'eventOverlay') paintEventSelf(ctx, w, h, bakeOf(cur) || {});
    else if (cur === 'adAidOverlay') paintAdAidSelf(ctx, w, h);
    else if (cur === 'devOverlay') paintDevSelf(ctx, w, h);
    else paintCfgSelf(ctx, w, h, bakeOf(cur) || {});
  } else if (cur === 'boardOverlay') {
    _towerHitboxes = []; _vowHitboxes = [];
    paintBoardScreen(ctx, w, h);
  } else if (cur === 'echoOverlay') {
    // 章末回响：烘焙底图是空面板、内容全是动态 DOM ⇒ 自绘（见 paintEchoSelf 注释）
    _towerHitboxes = []; _vowHitboxes = [];
    paintEchoSelf(ctx, w, h);
  } else if (bakeOf(cur) && !NO_BAKE[cur] && !bakeOf(cur).forced) {
    _towerHitboxes = []; _vowHitboxes = [];
    const b = bakeOf(cur);
    _bakedCur = cur;
    ctx.fillStyle = '#05070b'; ctx.fillRect(0, 0, w, h);
    // 所有烘焙屏进画之前先登记一次可点热区（之前只在「点了一下」之后才登记，
    // 于是「能不能点」在第一次触摸前永远是空的）
    try { _collectBakedHitboxes(b); } catch (e) {}
    if (cur === 'altarOverlay') {
      paintAltarSelf(ctx, w, h, b);
    } else if (cur === 'cfgOverlay') {
      // 设置页内容比一屏高（H5 里排到 1800px）⇒ 用自绘紧凑列表，别套那张截不全的底图
      paintCfgSelf(ctx, w, h, b);
    } else if (cur === 'hintBookOverlay') {
      // 重看提示：列表是 21 条子项，通用烘焙版式只会把整棵子树画成一段话（见 paintHintBookSelf 注释）
      paintHintBookSelf(ctx, w, h, b);
    } else if (cur === 'shopOverlay') {
      if (!paintShopBaked(ctx, w, h, b)) paintGenericOverlay(ctx, w, h, cur);
    } else {
      if (!drawBaked(ctx, b, w, h)) paintGenericOverlay(ctx, w, h, cur);
      else {
        // 设置/收藏/提示书：底图就是 APK 的样子，只把会变的数值补上
        if (!paintBakedGeneric(ctx, w, h, cur, b)) paintGenericOverlay(ctx, w, h, cur);
      }
    }
    _ovHitboxes = [];
  } else if (cur === 'resetConfirmOverlay') {
    _towerHitboxes = []; _vowHitboxes = [];
    paintConfirmScreen(ctx, w, h);
  } else {
    _towerHitboxes = []; _vowHitboxes = [];
    paintGenericOverlay(ctx, w, h, cur);
  }
  // 演示广告的播放态：假播放器是 DOM 节点（canvas 里看不见），画在**浮层之上**——
  // 五个卡点全在浮层里触发，画在棋盘那一层会被浮层整块盖掉（第一版就是这样，
  // 玩家只看到「点了没反应、两秒后奖却到账」）。
  paintAdMock(ctx, cw, chh);
  // 进场叠化（2026-12-16 11:0x）：新屏画完再压上一层「旧屏残影」，alpha 按 180ms 衰减到 0
  _ovEnterBlend(ctx);
  // 浮层开着时的提示条（2026-12-16 12:0x）：浮层是整屏不透明的，而提示条只在 paintGameFrame 里画
  // ⇒ 榜行解读 / 贴码回执这类「浮层内触发的 warn」以前在真机上一闪都看不见（每两帧重画浮层就盖掉）。
  paintWarnOverOverlay(ctx, cw, chh);
  paintToastOverOverlay(ctx, cw, chh);
  paintFxOverlays(ctx, cw, chh);   // 全屏闪在 H5 是 z-index 30/31，盖在浮层（20）之上
}

// 中文按字折行（canvas 没有 text-wrap）——实现搬到 `src/text-wrap.js`（2026-12-14 15:0x，顶部 require）：
// 全项目原来有三份逐字折行（本文件一份 + 路遇面板正文 + 路遇选项说明各一份），三份都缺避头尾，
// 序章实拍出过「，」起行。现在只留一份纯函数，Node 里可直接判。


// 立誓页降级版式：正版绘制抛错时（真机字体/渐变差异）用它顶上，
// 至少让玩家能点一张卡继续，而不是卡在上一帧的画面上。
function paintVowFallback(ctx, w, h) {
  ctx.fillStyle = 'rgba(6,8,12,0.95)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '700 16px sans-serif';
  ctx.fillText('立 誓', w / 2, 90);
  const nodes = (shim.document.querySelectorAll('.vow-card') || []);
  const cards = nodes.map((n) => ({ id: n.dataset && n.dataset.vow, t: String(n.textContent || '').slice(0, 14) }));
  const list = cards.length ? cards : [{ id: 'none', t: '不立誓' }];
  _vowHitboxes = [];
  const cw = Math.min(320, w - 60);
  let y = 130;
  list.forEach((c, i) => {
    if (y > h - 80) return;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    _roundRect(ctx, (w - cw) / 2, y, cw, 52, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.3)';
    _roundRect(ctx, (w - cw) / 2 + 0.5, y + 0.5, cw - 1, 51, 12); ctx.stroke();
    ctx.fillStyle = '#e6e9f0';
    ctx.font = '13px sans-serif';
    ctx.fillText(c.t || c.id, w / 2, y + 32);
    _vowHitboxes.push({ x: (w - cw) / 2, y, w: cw, h: 52, idx: i, elem: nodes[i] || null });
    y += 62;
  });
  ctx.textAlign = 'left';
}


// 自绘选卡：绕开 main.js 的 DOM 渲染（真机上那条路会抛）。
// 只列开局必有的三路，点了就 chooseVow(id)，和玩家点卡片是同一个入口。
function paintVowSelfPick() {
  _titleEnterEnd();   // 唯一不经 paintOverlays/paintGameFrame 的绘制入口：兜底选卡也清标题入场态
  const ctx = realCtx;
  const w = shim.gameScreen().w, h = shim.gameScreen().h;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = 'rgba(6,8,12,0.96)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '700 18px sans-serif';
  ctx.fillText('立 誓', w / 2, 110);
  ctx.fillStyle = 'rgba(154,165,184,0.8)';
  ctx.font = '12px sans-serif';
  ctx.fillText('选一条，走进塔里去', w / 2, 138);

  const vows = (typeof GAME_DATA !== 'undefined' && GAME_DATA.vows) ? GAME_DATA.vows : {};
  const ids = ['none', 'dmg10', 'dmg20'].filter((id) => vows[id]);
  const cw = Math.min(320, w - 56);
  let y = 180;
  _vowHitboxes = [];
  ids.forEach((id, i) => {
    const v = vows[id] || {};
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    _roundRect(ctx, (w - cw) / 2, y, cw, 76, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.32)';
    _roundRect(ctx, (w - cw) / 2 + 0.5, y + 0.5, cw - 1, 75, 14); ctx.stroke();
    ctx.fillStyle = '#f0e6cc';
    ctx.font = '700 14px sans-serif';
    ctx.fillText(v.name || id, w / 2, y + 32);
    ctx.fillStyle = '#9aa3b5';
    ctx.font = '11px sans-serif';
    ctx.fillText(String(v.desc || '').slice(0, 22), w / 2, y + 54);
    _vowHitboxes.push({ x: (w - cw) / 2, y, w: cw, h: 76, idx: i, vowId: id, elem: null });
    y += 88;
  });
  ctx.textAlign = 'left';
  // 这一屏的点击直接派发 chooseVow（painter 里注册的热区由 routeOverlayTap 的 fallback 处理）
  _selfVowPick = ids;
}



// 自带走位：点格子后按 Engine.pathTo 的最短路逐格 act，直到走完。
// 为什么不用 main.js 的 walkAlong：它的停止条件直接读 DOM（el.dialogOverlay.show / shopOpen /
// el.codexOverlay.show），这些 class 在小游戏里会残留 ⇒ 真机表现「点一下只走一步」。
// 这里只认引擎状态，不读任何 DOM。
let _walkTimer = null, _walkQueue = null, _walkGoal = null;
// 连续「人没挪窝、也没弹出任何东西」的步数：对白/战斗常常比 act 晚一拍才露面，
// 用一次「立刻就判死」会把整段路当成撞墙（用户报的「点一次动一格」就是这么来的）。
let _walkStuck = 0;
// 「这一步没挪窝也不算弹出东西」的累计次数：给一个上限，免得真被墙挡住时每帧重试。
// 只要玩家重新点一下（feedBoard 的 click）就归零——那是新的一次寻路。
let _walkRetry = 0;
const USE_WX_WALK = true;

// Engine.pathTo 返回的是 [{dx,dy}...] 数组（不是 {path}）；pathToNear 返回 {path,x,y}
function wxPathTo(cx, cy) {
  const eng = g.Engine;
  if (!eng) return null;
  // ① 先按 H5 的「连续寻路」算：普通怪当可通行（Boss / NPC / 摊子仍是墙）。
  // 不打这一条，小游戏里怪就是墙 ⇒ 点远处只走到怪跟前一格就停，玩家得一路戳——
  // 这正是用户反复报的「点一次动一格，没法连续前进」（H5 的 walkAlong({chain}) 早就有，
  // 小游戏这套自带走位器当年只接了 pathTo，没接 pathChain）。
  try {
    if (eng.pathChain) {
      const c = eng.pathChain(cx, cy);
      if (Array.isArray(c) && c.length) return { path: c, x: cx, y: cy, chain: true };
    }
  } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  let p = null;
  try { p = eng.pathTo ? eng.pathTo(cx, cy) : null; } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  if (Array.isArray(p) && p.length) return { path: p, x: cx, y: cy };
  if (p && p.path && p.path.length) return { path: p.path, x: p.x, y: p.y };
  // 走不进去（墙/锁门/没钥匙的锁）⇒ 走到它旁边（和 APK 手感一致）
  try {
    const n = eng.pathTo && eng.pathToNear ? eng.pathToNear(cx, cy) : null;
    if (n && n.path && n.path.length) return { path: n.path, x: n.x, y: n.y };
    if (Array.isArray(n) && n.length) return { path: n, x: cx, y: cy };
  } catch (e) {}
  return null;
}

let _walkWhy = '';   // 上一段路为什么停（真机没有 console，量具要用它）
function stopWalkWx(clearGoal, why) {
  if (why) _walkWhy = why + (clearGoal ? ' / 丢目标' : ' / 留目标');
  if (_walkTimer) { clearInterval(_walkTimer); _walkTimer = null; }
  _walkQueue = null;
  _walkStuck = 0;
  if (clearGoal) _walkGoal = null;
}

function startWalkWx(cx, cy) {
  stopWalkWx(true, 'start');
  const r = wxPathTo(cx, cy);
  if (!r) { _walkGoal = null; _walkWhy = 'no-path'; return false; }
  _walkQueue = r.path.slice();
  // 目标是怪：走到旁边后再补一步「撞上去」，交给游戏的战斗入口
  let isMon = false;
  try { const ch = g.Engine.tile(cx, cy); isMon = !!(GAME_DATA.monsters && GAME_DATA.monsters[ch]); } catch (e) {}
  _walkGoal = { x: r.x, y: r.y, mon: isMon ? { x: cx, y: cy } : null };
  // 跟随游戏的「快走」设置（自测会打开它，否则一次长距离寻路要十几秒）
  let stepMs = 105;
  try { const st2 = g.Settings || (shim.window && shim.window.Settings); if (st2 && st2.fast) stepMs = 32; } catch (e) {}
  _walkTimer = setInterval(() => {
    const eng = g.Engine;
    const s0 = eng && eng.state ? eng.state() : null;
    const tm = (shim.window && shim.window.__tm) || g.__tm;
    // 队列走完：**到没到**才是「走完」的判据，不能只看队列空。
    // 打一场仗时人没有挪窝（怪格那一步被吃掉了），后面的相对步就整体错开一格——
    // 队列会在半路耗光，人停在离目标好几格的地方。原来这里无条件判「达成」，
    // 于是玩家看到「走到一半就停」（用户报的「点一次动一格」正是它的另一面）。
    if (!_walkQueue || !_walkQueue.length) {
      const atGoal = _walkGoal && s0 && s0.x === _walkGoal.x && s0.y === _walkGoal.y;
      if (!atGoal && _walkGoal) {
        if (_walkRetry >= 4) { stopWalkWx(true, 'no-progress'); return; }
        _walkRetry++;
        if (!startWalkWx(_walkGoal.x, _walkGoal.y)) stopWalkWx(true, 'repath-fail');
        return;
      }
      // 目标是怪时补最后一步（只在这一步还没打的时候）
      if (_walkGoal && _walkGoal.mon && !_battleOpen()) {
        const mx = _walkGoal.mon.x - s0.x, my = _walkGoal.mon.y - s0.y;
        _walkGoal.mon = null;
        if (Math.abs(mx) + Math.abs(my) === 1) {
          try { if (tm && tm.act) tm.act(mx, my); } catch (e) {}
        }
      }
      stopWalkWx(true, 'done');
      return;
    }
    if (!s0 || s0.over || s0.won) { stopWalkWx(true, 'over'); return; }
    // 任何浮层（对白 / 战斗 / 商店 / 图鉴…）一开就停，且保留目标：关掉之后自动续走。
    // 判据必须用 anyOverlayShown() 而不是只看 typingInfo()——对白刚弹出、字还没开始打时
    // typingInfo 是 false，光看它就会当成「没开」，于是每一步都白算一次重试。
    const talking = !!(tm && tm.typingInfo && tm.typingInfo());
    if (talking || _battleOpen() || anyOverlayShown()) { stopWalkWx(false, 'busy-before'); return; }
    const d = _walkQueue.shift();
    const px = s0.x, py = s0.y;
    try { if (!tm || !tm.act) { stopWalkWx(true, 'no-act'); return; } tm.act(d[0], d[1]); }
    catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); stopWalkWx(true, 'act-throw'); return; }
    const s1 = eng.state ? eng.state() : null;
    // 这一步可能「人没挪窝，因为弹了东西」：踩进怪格开战、踩到剧情格弹对白、走进摊子。
    // 判「有没有弹出东西」必须排在「有没有挪动」前面——反过来的话，第一步就被当成撞墙，
    // 整段路连同目标一起丢掉，玩家看到的就是「点一次动一格」（用户反复报的那条）。
    // 注意别只认 typingInfo()：对白刚弹出、字还没开始打时它是 false。
    const talking2 = !!(tm && tm.typingInfo && tm.typingInfo());
    const popped = _battleOpen() || talking2 || anyOverlayShown();
    if (popped) { _walkStuck = 0; stopWalkWx(false, 'popped'); return; }   // 保留目标：读完 / 打完自动续走
    if (!s1 || (s1.x === px && s1.y === py)) {
      // 没挪窝：**先留着目标**。对白/战斗常常比 act 晚一拍才露面，一次就判死会把整段路丢掉
      // （用户报的「点一次动一格」）。真的走不通时由下面的重试上限收口。
      _walkStuck++;
      _walkRetry++;
      if (_walkRetry >= 4) { stopWalkWx(true, 'stuck'); return; }   // 真的走不通：撞墙/打不过/被门挡住
      stopWalkWx(false, 'nomove');   // 停一下，等下一帧的「续走」再试
      return;
    }
    _walkStuck = 0;
    _walkStuck = 0;
    _walkRetry = 0;   // 人真的挪了：这一次寻路的进度是有效的，重试额度重新给
    if (s1.over || s1.won) { stopWalkWx(false); return; }
  }, stepMs);
  return true;
}

// 战斗面板是否开着：只看元素 class，但**不参与走路的持续判定**（只在开战时停一下）
function _battleOpen() {
  try {
    const d = (shim && shim.document) || document;
    const e = d && d.getElementById ? d.getElementById('battleScene') : null;
    const pr = d && d.getElementById ? d.getElementById('prepOverlay') : null;
    return !!((e && e.classList && e.classList.contains('show')) || (pr && pr.classList && pr.classList.contains('show')));
  } catch (err) { return false; }
}

// 开局兜底：先走游戏自己的 chooseVow；若 250ms 后仍没有存档（真机上 flashVow/vibrate
// 之类的副作用会抛，把 startGame 挡在前面），就直接调引擎 newGame + 进层，
// 绕开所有 DOM 副作用。这是「必须能进去」的最后一道保险。
let _lastTowerId = 'rust';
function startRunDirect(vowId, towerId) {
  const id = towIdOf(towerId);
  try {
    const tm = (shim.window && shim.window.__tm) || g.__tm;
    if (tm && tm.chooseVow) tm.chooseVow(vowId);
  } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  // 立刻检查：chooseVow 若在真机上前面的副作用里抛错，state 仍为空 ⇒ 马上接管，
  // 不再等 250ms（那 250ms 就是玩家看到的「卡了一下、画面没动」）。
  const eng0 = g.Engine || (shim.window && shim.window.Engine);
  if (eng0 && !eng0.state()) {
    try {
      eng0.newGame(vowId, { tower: id, carry: true });
      const tm2 = (shim.window && shim.window.__tm) || g.__tm;
      if (tm2 && tm2.enterFloor) tm2.enterFloor(true);
      if (tm2 && tm2.redraw) tm2.redraw();
    } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  }
  _forceVow = false;
}
function towIdOf(id) { return id || _lastTowerId || 'rust'; }

// ---------- 选塔页（照 css/style.css 的 .tower-stage / .tw-card 还原）----------
function paintTowerScreen(ctx, w, h) {
  const cardW = Math.min(430, w - 36);
  const x0 = (w - cardW) / 2;

  // 抬头
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(232,196,106,0.9)';
  ctx.font = '12px sans-serif';
  let y = Math.max(58, h * 0.11);
  drawTracked(ctx, (textOf('towerKicker') || '塔 群').trim(), w / 2, y, 9);
  y += 26;

  // 说明
  ctx.fillStyle = '#b9bfcc';
  ctx.font = '12.5px sans-serif';
  const descLines = wrapText(ctx, textOf('towerDesc') || '', cardW, 3);
  for (const ln of descLines) { ctx.fillText(ln, w / 2, y); y += 22; }
  y += 10;

  // 塔卡
  const list = _ov('towerList');
  const html = (list && list.innerHTML) || '';
  const cards = [];
  const re = /<button class="tw-card ([^"]*)" data-id="([^"]+)" data-st="([^"]+)" style="([^"]*)">([\s\S]*?)<\/button>/g;
  let m;
  while ((m = re.exec(html)) && cards.length < 6) {
    const inner = m[5];
    const pick = (r) => { const mm = inner.match(r); return mm ? mm[1] : ''; };
    cards.push({
      cls: m[1], id: m[2], st: m[3],
      tw: (m[4].match(/--tw:\s*([^;"]+)/) || [, '#e8c46a'])[1],
      wash: (m[4].match(/--tw-wash:\s*([^;"]+)/) || [, 'rgba(232,196,106,0.10)'])[1],
      ico: pick(/<span class="tw-ico">([^<]*)<\/span>/),
      name: pick(/<b>([^<]*)<\/b>/),
      kick: pick(/<i>([^<]*)<\/i>/),
      meta: pick(/<em>([^<]*)<\/em>/),
      state: pick(/<span class="tw-state">([^<]*)<\/span>/),
    });
  }

  const cardH = 74, gap = 9;
  const dyn = list && list._dynChildren;
  _towerHitboxes = [];
  cards.forEach((c, i) => {
    const locked = c.st === 'locked';
    const done = c.st === 'done';
    const top = y + i * (cardH + gap);

    // 卡底：竖向渐变 + 左缘着色晕
    ctx.save();
    _roundRect(ctx, x0, top, cardW, cardH, 14);
    ctx.clip();
    const bg = ctx.createLinearGradient(0, top, 0, top + cardH);
    bg.addColorStop(0, 'rgba(30,28,24,0.95)');
    bg.addColorStop(1, 'rgba(11,11,15,0.96)');
    ctx.fillStyle = bg;
    ctx.fillRect(x0, top, cardW, cardH);
    const wash = ctx.createLinearGradient(x0, 0, x0 + cardW * 0.22, 0);
    wash.addColorStop(0, c.wash || 'rgba(232,196,106,0.10)');
    wash.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wash;
    ctx.fillRect(x0, top, cardW * 0.22, cardH);
    if (locked) { ctx.fillStyle = 'rgba(6,7,10,0.55)'; ctx.fillRect(x0, top, cardW, cardH); }
    ctx.restore();

    // 描边：当前可进用塔色，已通关偏绿，其余弱金
    ctx.lineWidth = 1;
    ctx.strokeStyle = done ? 'rgba(111,227,160,0.25)'
      : (c.st === 'now' ? c.tw : 'rgba(232,196,106,0.20)');
    _roundRect(ctx, x0 + 0.5, top + 0.5, cardW - 1, cardH - 1, 14);
    ctx.stroke();

    // 左竖条
    ctx.fillStyle = c.tw || '#e8c46a';
    ctx.globalAlpha = locked ? 0.35 : 0.9;
    _roundRect(ctx, x0 + 1.5, top + 11, 2, cardH - 22, 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 图标
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '21px sans-serif';
    ctx.fillStyle = locked ? '#5c6270' : '#e8e2d4';
    ctx.fillText(c.ico || (locked ? '🔒' : '🗼'), x0 + 29, top + cardH / 2);

    // 文字三行
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const tx = x0 + 52;
    const dim = locked;
    ctx.fillStyle = dim ? '#6b7180' : (c.tw || '#e8c46a');
    ctx.font = '700 13px sans-serif';
    ctx.fillText(c.name, tx, top + 27);
    ctx.fillStyle = dim ? '#5c6270' : '#8b93a5';
    ctx.font = '11px sans-serif';
    ctx.fillText(c.kick, tx, top + 44);
    ctx.fillStyle = dim ? '#565c6a' : '#9aa3b5';
    ctx.fillText(c.meta, tx, top + 60);

    // 右侧状态
    ctx.textAlign = 'right';
    ctx.font = '11px sans-serif';
    ctx.fillStyle = done ? 'rgba(111,227,160,0.9)' : (c.st === 'now' ? (c.tw || '#e8c46a') : '#7a8294');
    ctx.fillText(c.state, x0 + cardW - 14, top + cardH / 2 + 4);

    _towerHitboxes.push({
      id: c.id, st: c.st, x: x0, y: top, w: cardW, h: cardH, idx: i,
      elem: dyn ? dyn.get('.tw-card#' + i) : null,
    });
  });

  // 底部提示
  const hint = textOf('towerHint');
  if (hint && cards.length) {
    ctx.textAlign = 'center';
    ctx.font = '11px sans-serif';
    ctx.fillStyle = 'rgba(140,150,168,0.7)';
    ctx.fillText(hint, w / 2, y + cards.length * (cardH + gap) + 16);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
}

// ---------- 立誓页（照 .vow-stage / .vow-card 还原）----------
function paintVowScreen(ctx, w, h) {
  const cardW = Math.min(430, w - 36);
  const x0 = (w - cardW) / 2;
  // 滚动量：上限按上一帧量的内容高（首帧 _vowContentH=0 ⇒ 不滚）；一屏放得下时恒为 0（390×844 行为不变）
  const maxSy = Math.max(0, _vowContentH - h + 24);
  if (_vowScrollY > maxSy) _vowScrollY = maxSy;
  if (_vowScrollY < 0) _vowScrollY = 0;
  const sy = _vowScrollY;
  let y = Math.max(52, h * 0.075) - sy;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(232,196,106,0.9)';
  ctx.font = '12px sans-serif';
  drawTracked(ctx, (textOf('vowKicker') || '入 塔 立 誓').trim(), w / 2, y, 9);
  // 余额（照 H5 `.vow-head` 右侧 #vowEmber）：画布此前没读过它 ⇒ 微信玩家只看得到 🔒 6 ✦ 的价，
  // 看不到自己手里有多少 ✦，读不出「攒够」还差多少。字仍取同一份 DOM。
  const emberTxt = String(textOf('vowEmber') || '').trim();
  if (emberTxt) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e8c46a';
    ctx.font = '11.5px sans-serif';
    ctx.fillText(emberTxt, x0 + cardW - 2, y);
    ctx.textAlign = 'center';
  }
  y += 24;

  // 这座塔（vowTower 里是 emoji + 塔名 + 副标）
  const tw = _ov('vowTower');
  if (tw && !(tw.hidden === true || (tw.style && tw.style.display === 'none'))) {
    const tIco = (tw.innerHTML.match(/<span class="vt-ico">([^<]*)<\/span>/) || [, ''])[1];
    const tName = (tw.innerHTML.match(/<b>([^<]*)<\/b>/) || [, ''])[1];
    const tSub = (tw.innerHTML.match(/<i>([^<]*)<\/i>/) || [, ''])[1];
    if (tName) {
      ctx.font = '19px sans-serif';
      ctx.fillText(tIco, w / 2, y + 6);
      ctx.fillStyle = (tw.style && tw.style['--tw']) || '#e8c46a';
      ctx.font = '700 13px sans-serif';
      ctx.fillText(tName, w / 2, y + 26);
      ctx.fillStyle = '#8b93a5';
      ctx.font = '11px sans-serif';
      ctx.fillText(tSub, w / 2, y + 42);
      y += 52;
    }
  }

  // 门楣那句
  ctx.fillStyle = '#b9bfcc';
  ctx.font = '12px sans-serif';
  const dLines = wrapText(ctx, '门楣上刻着：立过的誓，塔才认得你。', cardW, 2);
  for (const ln of dLines) { ctx.fillText(ln, w / 2, y + 4); y += 20; }
  y += 10;

  // 「✦ 是什么」（照 H5 #vowEmberNote）：「✦ 是塔的记忆：走完一局才留下，越难越远留得越多」——
  // H5 只要还有锁着的助力就显示、全解锁自动收掉（main.js 写 hidden）；画布此前同样没读。
  const noteEl = _ov('vowEmberNote');
  const noteTxt = noteEl && noteEl.hidden !== true
    ? (String(textOf('vowEmberNote') || '').trim() || screenEntryText('vowOverlay', 'vowEmberNote'))
    : '';
  if (noteTxt) {
    ctx.fillStyle = '#8b93a5';
    ctx.font = '11px sans-serif';
    for (const ln of wrapText(ctx, noteTxt, cardW - 8, 2)) { ctx.fillText(ln, w / 2, y + 2); y += 17; }
    y += 6;
  }

  // 誓约卡：两组模板不一样——路径卡用 vp-*，助力卡用 vc-*（照着 renderVowPanel 的实际模板抠）
  const list = _ov('vowCards');
  const html = (list && list.innerHTML) || '';
  const cards = [];
  const sectM = html.match(/<div class="vow-sect"><b>([^<]*)<\/b><span>([^<]*)<\/span><\/div>/);
  const re = /<button class="vow-card([^"]*)" data-vow="([^"]+)" style="([^"]*)">([\s\S]*?)<\/button>/g;
  let m;
  while ((m = re.exec(html)) && cards.length < 8) {
    const inner = m[4];
    const pick = (...rs) => { for (const r of rs) { const mm = inner.match(r); if (mm) return mm[1]; } return ''; };
    cards.push({
      cls: m[1], id: m[2],
      vy: (m[3].match(/--vy:\s*([^;"]+)/) || [, '#e8c46a'])[1],
      name: pick(/<span class="vp-name">([^<]*)<\/span>/, /<span class="vc-name">([^<]*)<\/span>/),
      desc: pick(/<span class="vp-desc">([^<]*)<\/span>/, /<span class="vc-desc">([^<]*)<\/span>/),
      reward: pick(/<b class="vp-reward">([^<]*)<\/b>/, /<span class="vc-unlock[^"]*">([^<]*)<\/span>/),
      pips: (inner.match(/<b class="vp-pip on">/g) || []).length,
      shelf: m[1].indexOf('shelf') >= 0,
      dim: m[1].indexOf('dim') >= 0,
      can: m[1].indexOf('can') >= 0,
    });
  }

  const dynV = list && list._dynChildren;
  _vowHitboxes = [];
  let cy = y;
  let sectDrawn = false;
  cards.forEach((c, i) => {
    const isPath = c.cls.indexOf('vow-path') >= 0;
    // 助力组的节标题（「助力 · 攒够 ✦ 才解锁 · 0/5」）
    if (!isPath && !sectDrawn) {
      sectDrawn = true;
      if (sectM) {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#e8c46a';
        ctx.font = '700 12px sans-serif';
        ctx.fillText(sectM[1], x0 + 2, cy + 14);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#8b93a5';
        ctx.font = '11px sans-serif';
        ctx.fillText(sectM[2], x0 + cardW - 2, cy + 14);
        cy += 24;
      }
    }
    // 卡高随描述行数变（2 行起）
    ctx.font = '11px sans-serif';
    const lines = wrapText(ctx, c.desc, cardW - 60 - 56, 3);
    const cardH = Math.max(56, 18 + lines.length * 17 + 14);

    ctx.save();
    _roundRect(ctx, x0, cy, cardW, cardH, 12);
    ctx.clip();
    const bg = ctx.createLinearGradient(0, cy, 0, cy + cardH);
    bg.addColorStop(0, 'rgba(26,26,32,0.96)');
    bg.addColorStop(1, 'rgba(10,10,14,0.96)');
    ctx.fillStyle = bg;
    ctx.fillRect(x0, cy, cardW, cardH);
    ctx.restore();

    ctx.lineWidth = 1;
    // 首局展柜 / 余烬不够：边框和字一起压暗（H5 是灰虚线，canvas 没有 dash 就用低透明度近似）
    const dead = c.shelf || c.dim;
    ctx.strokeStyle = dead ? 'rgba(120,126,140,0.22)' : (c.vy + (c.can ? 'aa' : '55'));
    _roundRect(ctx, x0 + 0.5, cy + 0.5, cardW - 1, cardH - 1, 12);
    ctx.stroke();

    // 左侧色条
    ctx.fillStyle = c.vy;
    ctx.globalAlpha = isPath ? 0.95 : (dead ? 0.25 : 0.55);
    _roundRect(ctx, x0 + 1.5, cy + 10, 2, cardH - 20, 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = dead ? '#6b7180' : c.vy;
    ctx.font = '700 13.5px sans-serif';
    ctx.fillText(c.name, x0 + 16, cy + 25);
    ctx.fillStyle = dead ? '#5c6270' : '#8b93a5';
    ctx.font = '11px sans-serif';
    lines.forEach((ln, k) => ctx.fillText(ln, x0 + 16, cy + 43 + k * 17));

    // 右侧：难度点 + 余烬价 / 已解锁
    if (c.reward) {
      ctx.textAlign = 'right';
      ctx.fillStyle = dead ? '#6b7180' : (c.reward.indexOf('已解锁') >= 0 ? 'rgba(111,227,160,0.85)' : c.vy);
      ctx.font = '700 11.5px sans-serif';
      ctx.fillText(c.reward, x0 + cardW - 14, cy + 25);
      if (c.pips) {
        ctx.fillStyle = c.vy;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.globalAlpha = k < c.pips ? 0.85 : 0.18;
          ctx.arc(x0 + cardW - 20 - k * 9, cy + 39, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }

    _vowHitboxes.push({
      y: cy, h: cardH, x: x0, w: cardW, name: c.name, idx: i, vowId: c.id,
      elem: dynV ? dynV.get('.vow-card#' + i) : null,
    });
    cy += cardH + 8;
  });

  // 换一座塔（放最下面，别和卡抢注意力）
  ctx.textAlign = 'center';
  ctx.font = '11.5px sans-serif';
  ctx.fillStyle = 'rgba(154,165,184,0.8)';
  ctx.fillText('换一座塔 ›', w / 2, cy + 20);
  _vowHitboxes.push({ y: cy + 4, h: 26, x: w / 2 - 60, w: 120, name: '换一座塔', elem: _ov('vowBack') });
  // 内容真实高（屏内 cy 已减 sy，加回来）——滚动上限据此算；一屏放得下时 h 更大 ⇒ maxSy=0
  _vowContentH = cy + 30 + sy;
  ctx.textBaseline = 'alphabetic';
}

// ---------- 通用浮层渲染（其余 16+ 屏）----------
// 结构来自 build 时抽的 screens.js（标题/正文/按钮），内容现读 shim DOM：
// 这样「每一屏都能看见、按钮都能点」，逐屏的精细版式（货单分栏、立绘、条形血条）后面再补。
let _ovHitboxes = [];
let _bakedCur = null;
// 榜面板本帧画出来的行（冒烟判据用：从真画出去的那份记，不另按数据排一遍）
let _boardRows = [];
let _boardHint = { lines: [], y: 0, h: 0 };
// 版本号**单源**＝`wechat/wxgame/version.json`：`build.js` 每次构建把它写成 `src/_gen-ver.js`
// （一个真模块），这里 require 它；`upload-game.js` 也读同一个 json。
// 原先这里是字面量（0.5.21）、upload 那边另写一个（0.5.23）、version.json 停在 0.5.20 ⇒
// 2026-12-11 22:0x 三处已经分叉两版。屏上这颗号唯一的用途就是回答「他跑的到底是哪一版」，
// 对不上就等于没有这颗号。
let WX_VER = '';
try { WX_VER = require('./_gen-ver.js').v || ''; } catch (e) { WX_VER = ''; }
globalThis.__TM_VER_MARK__ = 'TMVERMARK-' + WX_VER;
let SCREENS = {};
let SCENE_MAP = {};
try { SCENE_MAP = require('../scene-map.js'); } catch (e) { SCENE_MAP = {}; }

try { SCREENS = require('../screens.js'); } catch (e) { SCREENS = {}; }
globalThis.__TM_SCREENS__ = SCREENS;

// 点任何地方就推进/关闭的屏（对白、Boss 亮相、战斗、结算、看立绘）
const ANYTAP = { dialogOverlay: 1, bossIntroOverlay: 1, battleScene: 1, endOverlay: 1, portraitOverlay: 1 };

// shim 的父节点不聚合子节点的文本：对白是 createElement('span') + appendChild 拼出来的，
// 读 el.textContent 只能拿到空串。这里递归把子树拼起来（顺序：自身文本 → 子节点）。
function deepText(el) {
  if (!el) return '';
  let out = String(el.textContent || '');
  for (const c of (el.children || [])) out += deepText(c);
  if (!out.trim() && el._innerHTML) out = String(el._innerHTML).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ');
  return out;
}

function elemText(el, fallback) {
  if (!el) return fallback || '';
  const t = deepText(el);
  return t.replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

// 容器 innerHTML 里的动态按钮（商店货单 / 战备选项 / 抉择 / 誓约…）
// 直接点不了：要拿 shim 的惰性子树实例（_dynChildren 的键是 '.类名#序号'）
function dynButtons(container) {
  const html = (container && container.innerHTML) || '';
  const out = [];
  const re = /<button([^>]*)>([\s\S]*?)<\/button>/g;
  let m;
  const seen = {};
  while ((m = re.exec(html)) && out.length < 24) {
    const attrs = m[1];
    const clsM = attrs.match(/class="([^"]*)"/);
    const cls = clsM ? clsM[1].split(/\s+/)[0] : '';
    const label = String(m[2]).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cls || !label) continue;
    seen[cls] = (seen[cls] || 0);
    const key = '.' + cls + '#' + seen[cls];
    seen[cls]++;
    const dataId = (attrs.match(/data-[\w-]+="([^"]+)"/) || [])[1] || '';
    out.push({ cls, key, t: label.slice(0, 24), dataId });
  }
  return out;
}

// 浮层里的 <img>（对白立绘、Boss 亮相、看立绘）：DOM 里只是个标签，canvas 里要自己画。
// 只在「容器 innerHTML 里写了 img src」时取第一张——这些屏都只放一张图。
function firstImgSrc(el) {
  const html = (el && el.innerHTML) || '';
  const m = html.match(/<img[^>]+src="([^"]+)"/i);
  return m ? m[1] : '';
}
const _imgCache = {};
function imgOf(src) {
  if (!src) return null;
  if (_imgCache[src]) return _imgCache[src].ready ? _imgCache[src].im : null;
  const rec = { ready: false, im: null };
  _imgCache[src] = rec;
  try {
    const im = (typeof wx !== 'undefined' && wx.createImage) ? wx.createImage() : new g.Image();
    im.onload = () => { rec.ready = true; rec.im = im; };
    // 立绘在 innerHTML 里是裸路径（assets/portraits/x.webp），必须换成包内真实路径
    im.src = shim.resolveAsset ? shim.resolveAsset(src) : src;
  } catch (e) {}
  return null;
}

function paintGenericOverlay(ctx, w, h, id, contentOnly) {
  const items = SCREENS[id] || [];
  const isAny = !!ANYTAP[id];
  // 有背景幕的屏（对白/Boss 亮相/战斗）：先把 CG 铺满，否则整屏黑（用户两张截图都是这个问题）
  const hasScene = !contentOnly && (id === 'dialogOverlay' || id === 'bossIntroOverlay' || id === 'battleScene');
  if (hasScene) paintSceneBackdrop(ctx, w, h);
  if (!hasScene && !contentOnly) {
    ctx.fillStyle = isAny ? 'rgba(4,6,10,0.72)' : 'rgba(4,6,10,0.92)';
    ctx.fillRect(0, 0, w, h);
  }
  if (contentOnly) _ovHitboxes = [];
  _ovHitboxes = [];

  const padX = 12;
  const bw = Math.min(430, w - padX * 2), bx = (w - bw) / 2;
  const innerW = bw - 28;

  // ---- 收集文本行与按钮（正文现读 DOM；按钮分「静态 id」和「容器内动态」两种） ----
  const texts = [];
  const btns = [];
  for (const it of items) {
    if (it.k === 'btn') {
      const el = _ov(it.id);
      if (el && el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) continue;
      const t = it.t || elemText(el, '');
      if (t) btns.push({ id: it.id, t });
      continue;
    }
    if (it.id === 'dlgOpts') continue;   // 选项另由 optList 排
    const tEl = _ov(it.id);
    // H5 写过的空串不再退回烘焙旧字
    const t = elemText(tEl, '') || (tEl && tEl._textSet ? '' : (it.t || ''));
    if (!t) continue;
    texts.push({ k: it.k, t });
  }
  const dynRows = [];
  for (const it of items) {
    if (it.k !== 'text') continue;
    const el = _ov(it.id);
    if (!el) continue;
    for (const b of dynButtons(el)) dynRows.push({ container: el, ...b });
  }
  // 对白选项：appendChild 真子节点（innerHTML 空），dynButtons 看不到
  const optBox = _ov('dlgOpts');
  const optList = (optBox && !optBox.hidden && optBox.children ? Array.prototype.slice.call(optBox.children) : [])
    .filter((k) => k && elemText(k, ''))
    .map((k, ki) => ({
      id: 'dlgOpt:' + ((k.dataset && k.dataset.choice) || ki), dlgChild: k, t: elemText(k, ''),
      plain: /\bplain\b/.test(String(k.className || '')),
    }));

  // ---- 先量：正文折行（标题 15px，正文 12px/行 19px） ----
  const blocks = [];
  let textH = 0;
  for (const t of texts) {
    if (t.k === 'title') {
      ctx.font = '700 15px sans-serif';
      const lines = wrapText(ctx, t.t, innerW, 3);
      blocks.push({ lines, font: '700 15px sans-serif', color: '#e8c46a', lh: 21, center: true });
      textH += lines.length * 21 + 6;
    } else {
      ctx.font = '12px sans-serif';
      // 对白正文走 `wrapBalanced`（2026-12-14 15:0x）：序章那句折到最后只剩「收。」两字独占一行，
      // 看着像被截断——这套「末行太短就收窄重折」的逻辑本文件早有（提示条在用），只是正文没接。
      const lines = wrapBalanced(ctx, t.t, innerW, 12);
      blocks.push({ lines, font: '12px sans-serif', color: '#b9bfcc', lh: 19, center: false });
      textH += lines.length * 19 + 8;
    }
  }

  // ---- 版式：对白/战斗/结算这类「点任意处」的屏，盒子压在屏幕下方（视觉小说式）；
  //      商店/图鉴/设置这类表单屏，盒子按内容高度居中 ----
  const btnRowH = 34;
  const btnStackH = btns.length * (btnRowH + 6) + dynRows.length * (btnRowH + 4);
  const optStackH = optList.length * (btnRowH + 6);
  let panelH, panelTop;
  if (isAny) {
    panelH = Math.min(h * 0.46, Math.max(160, textH + btnRowH + 64 + optStackH));
    panelTop = h - 26 - panelH;
  } else {
    panelH = Math.min(h - 70, Math.max(180, textH + btnStackH + optStackH + 44));
    panelTop = Math.max(52, (h - panelH) / 2);
  }
  const panelBottom = panelTop + panelH;
  let by = isAny ? panelBottom - 16 - (btns.length ? btnRowH : 0) : 0;
  const optTop = optList.length ? by - (btns.length ? 8 : 0) - optStackH : panelBottom;

  if (!contentOnly) {
    ctx.fillStyle = 'rgba(16,19,26,0.97)';
    _roundRect(ctx, bx, panelTop, bw, panelH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.22)';
    ctx.lineWidth = 1;
    _roundRect(ctx, bx + 0.5, panelTop + 0.5, bw - 1, panelH - 1, 16);
    ctx.stroke();
  }

  // ---- 立绘（对白/亮相屏）----
  const pBox = _ov('dlgPortrait') || _ov('biPortrait');
  if (pBox) {
    const src = firstImgSrc(pBox);
    if (src) {
      const im = imgOf(src);
      if (im && im.width) {
        const maxH = Math.min(panelH - 40, h * 0.34);
        const scale = Math.min(maxH / im.height, (bw * 0.42) / im.width);
        const dw = im.width * scale, dh = im.height * scale;
        try { ctx.drawImage(im, bx + 14, panelTop - dh + 18, dw, dh); } catch (e) {}
      } else {
        imgOf(src);   // 首次请求，加载好后由帧循环补画
      }
    }
  }

  // ---- 正文 ----
  ctx.textBaseline = 'alphabetic';
  let y = panelTop + 22;
  for (const b of blocks) {
    ctx.font = b.font;
    ctx.fillStyle = b.color;
    ctx.textAlign = b.center ? 'center' : 'left';
    const tx = b.center ? bx + bw / 2 : bx + 14;
    for (const ln of b.lines) {
      if (y > (optList.length ? optTop - 14 : panelBottom - 12)) break;
      ctx.fillText(ln, tx, y);
      y += b.lh;
    }
    y += 8;
  }

  // ---- 按钮：一行放得下就并排（对白那种「上一句 / 跳过」），放不下就竖排 ----
  const placeButtons = (list, fromY, stack) => {
    const total = list.length;
    const gap = 8;
    const perW = (bw - 24 - gap * (total - 1)) / Math.max(1, total);
    if (isAny && total <= 3 && !stack) {
      let x = bx + 12;
      list.forEach((b) => {
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        _roundRect(ctx, x, fromY, perW, btnRowH, 9); ctx.fill();
        ctx.strokeStyle = 'rgba(232,196,106,0.3)';
        _roundRect(ctx, x + 0.5, fromY + 0.5, perW - 1, btnRowH - 1, 9); ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e8dcc0';
        ctx.font = '12.5px sans-serif';
        ctx.fillText(b.t, x + perW / 2, fromY + btnRowH / 2 + 4);
        _ovHitboxes.push({ ...b, x, y: fromY, w: perW, h: btnRowH });
        x += perW + gap;
      });
      return btnRowH;
    }
    let yy = fromY;
    for (const b of list) {
      if (yy + btnRowH > panelBottom - 6) break;
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      _roundRect(ctx, bx + 12, yy, bw - 24, btnRowH, 9); ctx.fill();
      ctx.strokeStyle = b.plain ? 'rgba(232,196,106,0.22)' : 'rgba(232,196,106,0.34)';
      _roundRect(ctx, bx + 12.5, yy + 0.5, bw - 25, btnRowH - 1, 9); ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = b.plain ? '#b9bfcc' : '#ffe6b8';
      ctx.font = (b.plain ? '' : '600 ') + '13px sans-serif';
      ctx.fillText(b.t, bx + bw / 2, yy + btnRowH / 2 + 4);
      _ovHitboxes.push({ ...b, x: bx + 12, y: yy, w: bw - 24, h: btnRowH });
      yy += btnRowH + 6;
    }
    return yy - fromY;
  };

  if (!isAny) by = y + 6;
  placeButtons(btns, by);
  if (optList.length) placeButtons(optList, optTop, true);

  // 容器里的动态按钮（货单/选项/抉择）：竖排贴在最下面
  if (dynRows.length) {
    let yy = Math.min(by + btnRowH + 4, panelBottom - 8 - dynRows.length * (btnRowH + 4));
    for (const b of dynRows) {
      if (yy + btnRowH > panelBottom - 6) break;
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      _roundRect(ctx, bx + 12, yy, bw - 24, btnRowH, 9); ctx.fill();
      ctx.strokeStyle = 'rgba(232,196,106,0.2)';
      _roundRect(ctx, bx + 12.5, yy + 0.5, bw - 25, btnRowH - 1, 9); ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#cfd6e2';
      ctx.font = '12.5px sans-serif';
      ctx.fillText(b.t, bx + 22, yy + btnRowH / 2 + 4);
      _ovHitboxes.push({ dyn: b.key, container: b.container, x: bx + 12, y: yy, w: bw - 24, h: btnRowH });
      yy += btnRowH + 4;
    }
  }

  // 塔友榜：子域画面贴在下方（子域没起来就明说，别给一块空白）
  if (id === 'boardOverlay') {
    const oy = Math.min(panelBottom - 12, y + 6);
    const ah = Math.min(360, panelBottom - oy - 10);
    if (ah > 90) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      _roundRect(ctx, bx + 12, oy, bw - 24, ah, 10); ctx.fill();
      const ok = paintOpenDataBoard(ctx, bx + 12, oy, bw - 24, ah);
      if (!ok) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#6b7180';
        ctx.font = '11.5px sans-serif';
        const tip = odc ? '好友榜加载中…' : '好友榜要在微信里才显示（当前环境没有开放数据域）';
        for (const [i, ln] of wrapText(ctx, tip, bw - 60, 2).entries()) {
          ctx.fillText(ln, bx + bw / 2, oy + ah / 2 - 6 + i * 18);
        }
        ctx.textAlign = 'left';
      }
    }
  }

  // 有选项时不写「点任意处继续」（点外面＝选 decline）
  if (isAny && !optList.length) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(154,165,184,0.45)';
    ctx.font = '10.5px sans-serif';
    ctx.fillText('点任意处继续', bx + bw / 2, Math.min(panelBottom + 16, h - 8));
  }
  ctx.textAlign = 'left';
}

// ---------- 塔友榜（6 列：位/勇者/结局/层/步/用时）----------
// 不套通用竖排版式：榜单是一张表，套竖排会变成「一堆句子叠在面板里」（用户截图里那面字墙）。
// 榜页脚的次级按钮皮（「复制」「贴朋友的码」同一套）：10px 字 + 金边细框
function _drawBoardPill(ctx, txt, x, y, w, h) {
  ctx.fillStyle = 'rgba(232,196,106,0.14)';
  _roundRect(ctx, x, y, w, h, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.34)'; ctx.lineWidth = 1;
  _roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 8); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe6b8';
  ctx.font = '10px sans-serif';
  ctx.fillText(txt, x + w / 2, y + 15);
  ctx.textAlign = 'left';
}
function paintBoardScreen(ctx, w, h) {
  const bw = Math.min(430, w - 20), bx = (w - bw) / 2;
  ctx.fillStyle = 'rgba(4,6,10,0.94)';
  ctx.fillRect(0, 0, w, h);
  _ovHitboxes = [];

  const top = 44;
  const bottom = h - 22;
  ctx.fillStyle = 'rgba(16,19,26,0.98)';
  _roundRect(ctx, bx, top, bw, bottom - top, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.22)'; ctx.lineWidth = 1;
  _roundRect(ctx, bx + 0.5, top + 0.5, bw - 1, bottom - top - 1, 16); ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '700 15px sans-serif';
  ctx.fillText('塔 友 榜', bx + 16, top + 26);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8b93a5';
  ctx.font = '11.5px sans-serif';
  const ach = textOf('achCount') || '';
  if (ach) ctx.fillText(ach, bx + bw - 16, top + 26);
  ctx.textAlign = 'left';

  let y = top + 44;

  const tabsHtml = (_ov('boardTabs') && _ov('boardTabs').innerHTML) || '';
  const tabs = [];
  // data-f 也要抓：页签此前只画不点（2026-12-15 06:0x）——`boardOverlay` 不走烘焙底图，
  // 画布没有 `.btab` 的可派发节点，热区得由这一帧自己登记（见循环里的 boardTab 热区）。
  const tre = /<button class="btab([^"]*)"[^>]*data-f="([^"]*)"[^>]*>([^<]*)<\/button>/g;
  let tm;
  while ((tm = tre.exec(tabsHtml)) && tabs.length < 8) tabs.push({ on: tm[1].indexOf('on') >= 0, id: tm[2], t: tm[3] });
  if (tabs.length) {
    let x = bx + 14;
    for (const t of tabs) {
      ctx.font = '11px sans-serif';
      const tw = ctx.measureText(t.t).width + 16;
      if (x + tw > bx + bw - 12) break;
      if (t.on) { ctx.fillStyle = 'rgba(232,196,106,0.16)'; _roundRect(ctx, x, y - 12, tw, 22, 11); ctx.fill(); }
      ctx.fillStyle = t.on ? '#ffe6b8' : '#8b93a5';
      ctx.textAlign = 'center';
      ctx.fillText(t.t, x + tw / 2, y + 4);
      ctx.textAlign = 'left';
      // 指尖友好：热区比药丸外扩 2px（同页脚「复制」）
      _ovHitboxes.push({ id: 'boardTab-' + t.id, boardTab: t.id, x: x - 2, y: y - 14, w: tw + 4, h: 26 });
      x += tw + 6;
    }
    y += 26;
  }

  const listHtml = (_ov('boardList') && _ov('boardList').innerHTML) || '';
  // ── 榜的读法与交代（2026-12-15 06:0x 加练 社交）──
  // H5 榜面板在表头上方有 `.bd-note`（今日之约 / 前十截断 / 旧世界记录…）、表头下 `.bd-legend`
  // （「层是四塔合计…」）、`.bd-legend2`（榜上那几位勇者是谁）、空榜 `.bd-empty`（按档不同）——
  // 全部由 `View.boardModel` 现算写进 `#boardList`。画布旧版只正则抓 `.bd-row` 六列
  // ⇒ 微信玩家（主交付端）整张榜**没有一句读法**：「31层」不知道是四塔合计、今日档不知道自己
  // 和别人守的是不是同一条、空档只剩画布里写死的一句「通关一次」。这里一律从同一份 DOM 读出来
  // 画（措辞不在画布写第二份）；行也照 H5 整行可点念 `data-tip`。
  const blockText = (cls) => {
    const mm = listHtml.match(new RegExp('<div class="' + cls + '">([\\s\\S]*?)<\\/div>'));
    if (!mm) return '';
    return String(mm[1]).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
      .split('\n').map((s) => s.trim()).filter(Boolean).join('\n');
  };
  const noteTxt = blockText('bd-note');
  const legendTxt = blockText('bd-legend');
  const whoTxt = blockText('bd-legend bd-legend2');
  const emptyTxt = blockText('bd-empty');
  const rows = [];
  const rre = /<div class="bd-row([^"]*)"([^>]*)>([\s\S]*?)<\/div>/g;
  let rm;
  const stripTags = (s) => String(s == null ? '' : s).replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const pickField = (s2, cls) => {
    const mm = s2.match(new RegExp('<span class="' + cls + '[^"]*"[^>]*>([\\s\\S]*?)</span>'));
    return mm ? stripTags(mm[1]) : '';
  };
  // 「勇者」格与「结局」格不是一段话，是多段（2026-12-15 12:0x）：
  // H5 的 `.bd-name` 是 `名字<br><i class="bd-rnote">脚注</i><i class="bd-vowtag">誓约</i>`，
  // `.bd-end` 是 `结局<i class="bd-margin">余裕档</i>`；旧版 `pickField` 整格剥标签拍平成一句，
  // 「第八位勇者·川 剑断在第 31 层」被塞进 40–104px 的名字列再硬砍 ⇒ 脚注只剩「剑断在」、
  // 名字只剩「第八位」且没有省略号；结局列读成「未竟 S」像结局名。这里仍只从同一份 DOM 取段，
  // 不另写措辞。
  const pickNameParts = (raw) => {
    const r = String(raw || '');
    const note = (r.match(/<i class="bd-rnote">([\s\S]*?)<\/i>/) || ['', ''])[1];
    const vow = (r.match(/<i class="bd-vowtag">([\s\S]*?)<\/i>/) || ['', ''])[1];
    const world = (r.match(/<i class="bd-vowtag is-world">([\s\S]*?)<\/i>/) || ['', ''])[1];
    const name = stripTags(r.replace(/<i[^>]*>[\s\S]*?<\/i>/g, ' '));
    return { name, note: stripTags(note), vow: stripTags(vow), world: stripTags(world) };
  };
  const pickEndParts = (raw) => {
    const r = String(raw || '');
    const margin = (r.match(/<i class="bd-margin"[^>]*>([\s\S]*?)<\/i>/) || ['', ''])[1];
    const end = stripTags(r.replace(/<i[^>]*>[\s\S]*?<\/i>/g, ' '));
    return { end, margin: stripTags(margin) };
  };
  while ((rm = rre.exec(listHtml)) && rows.length < 40) {
    const inner = rm[3];
    const tipM = String(rm[2] || '').match(/data-tip="([^"]*)"/);
    const nm = pickNameParts((inner.match(/<span class="bd-name[^"]*"[^>]*>([\s\S]*?)<\/span>/) || ['', ''])[1]);
    const ed = pickEndParts((inner.match(/<span class="bd-end[^"]*"[^>]*>([\s\S]*?)<\/span>/) || ['', ''])[1]);
    rows.push({
      mine: rm[1].indexOf('mine') >= 0,
      tip: tipM ? tipM[1] : '',
      rank: pickField(inner, 'bd-rank'),
      name: nm.name,
      note: nm.note,
      vow: nm.vow,
      world: nm.world,
      end: ed.end,
      margin: ed.margin,
      floor: pickField(inner, 'bd-floor'),
      steps: pickField(inner, 'bd-steps'),
      time: pickField(inner, 'bd-time'),
    });
  }

  // 页脚「我的码」（2026-12-13 09:1x 加练 社交）：H5 榜面板底部有 `#myCode` + 「复制码」两颗，
  // 画布版此前两样都没有 ⇒ 玩家在微信里**看不到自己那串码**，只能靠转发把码带出去
  // （想手抄给别人、或想贴进群里时无路）。码本身不在这里编：文本仍读 `#myCode`
  // （main.js 开榜时用 `myCodeRun()` 写好），复制优先走 wx 剪贴板，拿不到 API 才退回
  // 派发 `#btnCopyCode` 的 click —— 「占位符不复制、失败就说失败」那份判据仍只有一份。
  // 标签照 H5 那份改口（「我的挑战码」/「最近一局」）：写死一句会在「最近一局是败局」时说谎，
  // 而那句话的判据在 main.js（`myCodeLabel`）里——这里只转述，不另判一遍。
  const codeTxt = String(textOf('myCode') || '').trim();
  // 「——」开头的是 H5 那句占位（`main.js` 写「—— 打完一局就有 ——」），不是码。
  const codeIsPlaceholder = !!codeTxt && codeTxt.indexOf('——') === 0;
  const hasCode = !!codeTxt && !codeIsPlaceholder;
  const codeLabel = hasCode ? (String(textOf('myCodeLabel') || '').trim() || '我的码') : '';
  // 页脚预算（2026-12-13 10:1x）：无码时不再整块让给列表 —— 空态也要占一行，否则玩家不知道
  // 这屏有「码」这回事（待办 9149）。68 是「一行 10.5px 字 + 与关闭键的呼吸」实拍量出来的：
  // 320×480 那档再多吃 10px，好友榜带就会把第三行切成半行（首版 90 就是这么踩的）。
  // 2026-12-15 06:0x：挪到排版之前——行数预算现在要同时扣「榜的读法」（note/图例/图例2）。
  // 页脚上方那句「怎么发出去 / 收到后谁更远、下一步干什么」（2026-12-16 21:0x 加练 社交）：
  // H5 `.code-hint#boardHint` 一直在贴码框下——默认教「把这串码发给朋友…」，收码/落地后由
  // main.js `refreshBoardHint` 写成判定句（「他比你高 N 层…去追」/「把这串码发给他，让他追。」/
  // 「已更新…」/ 名录满让位）。画布此前从没读过这个节点（grep `boardHint` 零命中）：微信玩家
  // 贴完朋友的码，只在顶部提示条闪一句「XX 进榜了」，判定与下一步一个字也看不到。
  // 文本只读 DOM 那一份（措辞不在画布写第二份）；占几行由下方「提示句预算」的让位规则定。
  const hintTxt = String(textOf('boardHint') || '').trim();
  // 页脚原预算（无提示句时）：有码 100 / 无码 72。
  const baseFoot = hasCode ? 100 : 72;

  // 六列列宽（2026-12-15 12:0x）：照 H5 的 `20px 1fr 68px 30px 44px 54px`——名字列吃剩余宽度。
  // 旧版把除名/位外的列按右缘写死（结局列 56、层列 54…），名字列在 390 只剩 104px、320 只剩 40px
  // （比 H5 的 132/79 窄得多），拆出脚注第二行后连「剑断在第 31 层」都放不下。
  // 断点照 H5 css 那两档 @media（2026-12-15 14:0x 加练 社交）：≤380 结局列 70→58；
  // ≤340 **整列藏「步」**（H5 `.bd-steps{display:none}`）——旧版不分断点写死六列，320 名字列
  // 只剩 58px，「第八位勇者·川」被截成「第八位勇…」，区分三位影子勇者的那个字（川/岩/鸦）
  // 读不到。藏掉「步」后名字列 58→113px（实测 7 字约 77px），三个名字全读得出。
  const narrow = w <= 340, mid = w <= 380;
  const showSteps = !narrow;
  const innerL = bx + 14, innerR = bx + bw - 14;
  const endW = mid ? 58 : 70, floorW = 26, stepsW = 40, timeW = 48, colGap = 3;
  const colX = (i) => {
    if (i === 0) return innerL;
    if (i === 1) return innerL + 18;
    if (i === 5) return innerR - timeW;
    if (i === 4) return innerR - timeW - colGap - stepsW;
    if (i === 3) return innerR - timeW - colGap - (showSteps ? stepsW + colGap : 0) - floorW;
    return colX(3) - colGap - endW;
  };
  const nameMax = Math.max(40, colX(2) - colX(1) - colGap);
  // 和自己比 + 距第 N 名差 X 层（2026-12-15 03:0x）：先折行再把高度留给行数预算
  // （旧 maxRows 没扣这行，是「满榜 10 行时恰好没撞上」——本轮加了读法后必须真扣）。
  const selfTxt = textOf('boardSelf');
  let selfLines = [];
  if (selfTxt) {
    ctx.font = '11px sans-serif';
    // 折行用 `wrapBalanced`（同对白正文）：两行版里单用 `wrapText` 会把收尾的「层」孤零零
    // 留在第二行（320 实拍），平衡一次把两行折匀。
    selfLines = wrapBalanced(ctx, selfTxt, bw - 28, 2);
  }
  const selfH = selfLines.length ? selfLines.length * 15 + 3 : 0;

  // 10.5px 说明文字（note / 图例 / 图例2）：每行 15px；`bar` 画 `.bd-note` 那根金色左边线。
  const drawNote = (txt, color, maxLines, bar, gapAfter) => {
    if (!txt) return;
    ctx.font = '10.5px sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    const lines = wrapText(ctx, txt, bw - 28, maxLines);
    if (!lines.length) return;
    if (bar) {
      ctx.fillStyle = 'rgba(232,196,106,0.4)';
      ctx.fillRect(bx + 9, y - 10, 2, lines.length * 15 - 3);
      ctx.fillStyle = color;
    }
    for (const ln of lines) { ctx.fillText(ln, bx + 14, y); y += 15; }
    y += gapAfter;
  };

  // 顺序照 H5：备注 → 表头 → 表头注解 → 第二段（谁在先来）→ 数据行
  if (rows.length) drawNote(noteTxt, '#8a93a5', 8, true, 4);
  if (rows.length) {
    ctx.font = '10.5px sans-serif';
    ctx.fillStyle = '#6b7180';
    ['位', '勇者', '结局', '层', '步', '用时'].forEach((t, i) => {
      if (i === 4 && !showSteps) return;
      ctx.fillText(t, colX(i), y);
    });
    y += 8;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(bx + 14, y, bw - 28, 1);
    y += 15;
  }
  drawNote(legendTxt, '#767e90', 4, false, 2);
  if (whoTxt) {
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(bx + 14, y - 12, bw - 28, 1);
    drawNote(whoTxt, '#767e90', 3, false, 2);
  }

  // 行高两档（2026-12-15 12:0x）：只有一行名字的 26px；带脚注/世界戳（第二行）的 33px。
  // 多出来的高度从好友榜带里让（`ah` 是弹性段）：320×568 实拍好友榜带仍画得下（鼓手一行完整可见）。
  const rowH = 26, rowH2 = 33;
  const hasSub = (r) => !!(r.note || r.world);
  const rowHeightOf = (r) => (hasSub(r) ? rowH2 : rowH);
  // 行数预算：扣页脚 + 自比行；装不下时尾行「还有 N 行」也算占位（逐行累加，不再拿单一 rowH 估）。
  // 提示句预算（2026-12-16 21:0x 加练 社交）：先按「没有提示句」算行数预算与到页脚的空间，
  // 提示句只吃**余量**——不挤出任何一行（行数是榜的主体，320×480 原来就只剩 3 行），也不把
  // 好友榜带压到 80 以下（80 是画带的下限；320×568 的带只有 87px、只余 7px ⇒ 那一档不画提示句，
  // 维持原样；390/430 上带封顶 300 后有整段空余，360/375 也够整句）。行数本身仍按 `availH` 算。
  const baseAvail = bottom - baseFoot - y - selfH;
  let maxBase = 0, accBase = 0;
  for (let i = 0; i < rows.length; i++) {
    const hh0 = rowHeightOf(rows[i]);
    if (accBase + hh0 + (i + 1 < rows.length ? 15 : 0) > baseAvail) break;
    accBase += hh0; maxBase = i + 1;
  }
  const yEndBase = y + accBase + (rows.length > maxBase ? 15 : 0) + selfH;
  const bandSpaceBase = bottom - baseFoot - yEndBase;
  const bandKeep = bandSpaceBase >= 80 ? 80 : 0;
  const hintBudget = Math.max(0, Math.min(bandSpaceBase - bandKeep, baseAvail - accBase));
  const maxHintLines = hintBudget >= 20 ? Math.min(4, Math.floor((hintBudget - 4) / 16)) : 0;
  ctx.font = '11px sans-serif';
  const hintLines = (hintTxt && maxHintLines > 0) ? wrapText(ctx, hintTxt, bw - 28, maxHintLines) : [];
  const hintH = hintLines.length ? hintLines.length * 16 + 4 : 0;
  const footH = baseFoot + hintH;
  const availH = bottom - footH - y - selfH;
  let maxRows = 0, accH = 0;
  for (let i = 0; i < rows.length; i++) {
    const hh = rowHeightOf(rows[i]);
    if (accH + hh + (i + 1 < rows.length ? 15 : 0) > availH) break;
    accH += hh; maxRows = i + 1;
  }
  // 小徽记（誓约末字 / 决战余裕档 / 世界戳）：H5 是金框小章；这里同色同形（9.5px 字 + 1px 框）。
  const drawTag = (t, x, by, opt) => {
    const o = opt || {};
    ctx.font = (o.bold ? '700 ' : '') + '9.5px sans-serif';
    const tw = Math.ceil(ctx.measureText(t).width) + 8;
    const ty = by - 10;
    if (o.fill) {
      ctx.fillStyle = o.fill;
      _roundRect(ctx, x, ty, tw, 14, 4); ctx.fill();
    }
    ctx.strokeStyle = o.stroke || 'rgba(169,179,199,0.4)'; ctx.lineWidth = 1;
    _roundRect(ctx, x + 0.5, ty + 0.5, tw - 1, 13, 4); ctx.stroke();
    ctx.fillStyle = o.color || '#a9b3c7';
    ctx.textAlign = 'center';
    ctx.fillText(t, x + tw / 2, by);
    ctx.textAlign = 'left';
    return tw;
  };
  _boardRows = [];
  for (const [ri, r] of rows.slice(0, maxRows).entries()) {
    const rh = rowHeightOf(r);
    const rowTop = y - 14;
    if (r.mine) { ctx.fillStyle = 'rgba(232,196,106,0.08)'; ctx.fillRect(bx + 12, rowTop, bw - 24, rh - 2); }
    ctx.font = '11px sans-serif';
    ctx.fillStyle = r.mine ? '#ffe6b8' : '#cfd6e2';
    ctx.fillText(r.rank, colX(0), y);
    const meas = (s) => ctx.measureText(s).width;
    // 名字：誓约小章先留位，余下的宽度不够就截断并补「…」（H5 是 nowrap + text-overflow:ellipsis）
    ctx.font = '9.5px sans-serif';
    const vowW = r.vow ? Math.ceil(ctx.measureText(r.vow).width) + 8 : 0;
    ctx.font = '11px sans-serif';
    const nameShown = fitEllipsis(r.name, Math.max(20, nameMax - (vowW ? vowW + 4 : 0)), meas);
    ctx.fillStyle = r.mine ? '#ffe6b8' : '#cfd6e2';
    ctx.fillText(nameShown, colX(1), y);
    if (r.vow) drawTag(r.vow, colX(1) + Math.ceil(ctx.measureText(nameShown).width) + 4, y - 1, { color: '#d8bf85', stroke: 'rgba(232,196,106,0.3)' });
    // 结局：结局名 + 决战余裕小章拆开画（旧版拼成一句「未竟 S」像结局名）
    ctx.font = '11px sans-serif';
    ctx.fillStyle = r.end === '未竟' ? '#8b93a5' : '#9fd8ff';
    let endWid = 0;
    if (r.margin) { ctx.font = '700 9.5px sans-serif'; endWid = Math.ceil(ctx.measureText(r.margin).width) + 8; ctx.font = '11px sans-serif'; }
    const endShown = fitEllipsis(r.end, Math.max(12, endW - (endWid ? endWid + 3 : 0)), meas);
    ctx.fillText(endShown, colX(2), y);
    if (r.margin) drawTag(r.margin, colX(2) + Math.ceil(ctx.measureText(endShown).width) + 3, y - 1,
      { bold: true, fill: 'rgba(232,196,106,0.12)', stroke: 'rgba(232,196,106,0.28)', color: '#cbb997' });
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#cfd6e2';
    ctx.fillText(fitEllipsis(r.floor, floorW, meas), colX(3), y);
    ctx.fillStyle = '#8b93a5';
    const stepsShown = showSteps ? fitEllipsis(r.steps, stepsW, meas) : '';
    if (stepsShown) ctx.fillText(stepsShown, colX(4), y);
    ctx.fillText(fitEllipsis(r.time, timeW, meas), colX(5), y);
    // 第二行：脚注（「剑断在第 31 层」/「停在第 28 层」）+ 世界戳（旧版）。H5 把脚注放在名字列下方小字；
    // 画布名字列窄（320 档 58px），让它借到「层」列前，一行读得全（旧版被拍进名字列后砍成「剑断在」）。
    let noteShown = '';
    if (hasSub(r)) {
      const by2 = y + 11;
      ctx.font = '9.5px sans-serif';
      const worldW = r.world ? Math.ceil(ctx.measureText(r.world).width) + 12 : 0;
      const noteMaxW = Math.max(40, colX(3) - colX(1) - 2 - (r.world ? worldW + 4 : 0));
      noteShown = r.note ? fitEllipsis(r.note, noteMaxW, (s) => ctx.measureText(s).width) : '';
      ctx.fillStyle = '#8b93a5';
      if (noteShown) ctx.fillText(noteShown, colX(1), by2);
      if (r.world) {
        const nw = noteShown ? Math.ceil(ctx.measureText(noteShown).width) + 4 : 0;
        drawTag(r.world, colX(1) + nw, by2 + 1, { color: '#a9b3c7', stroke: 'rgba(169,179,199,0.4)' });
      }
    }
    _boardRows.push({
      rank: r.rank, name: r.name, nameShown, vow: r.vow, note: r.note, noteShown, world: r.world,
      end: r.end, endShown, margin: r.margin, steps: r.steps, stepsShown, narrow, y: rowTop, h: rh - 2,
    });
    // 整行可点念「这一行怎么读」（data-tip）：同 H5 tapTip，可点的单位是整行不是格子
    if (r.tip) _ovHitboxes.push({ id: 'boardRow' + ri, tip: r.tip, x: bx + 10, y: rowTop, w: bw - 20, h: rh - 2 });
    y += rh;
  }
  if (rows.length > maxRows) {
    ctx.font = '10px sans-serif';
    ctx.fillStyle = '#767e90';
    ctx.fillText(`…还有 ${rows.length - maxRows} 行没画下`, bx + 14, y - 2);
    y += 15;
  }
  if (!rows.length) {
    // 空榜照 `.bd-empty` 那份文案（按档不同：今日档「今天还没走完一局」/ 锁誓约的档「要 ✦ N 解锁」…），
    // 不再用画布里写死的那句「通关一次」替所有档说话。
    if (emptyTxt) {
      ctx.font = '11.5px sans-serif';
      ctx.fillStyle = '#767e90';
      ctx.textAlign = 'center';
      const elLines = wrapBalanced(ctx, emptyTxt, bw - 40, 4);
      let ey = y + 18;
      for (const ln of elLines) { ctx.fillText(ln, bx + bw / 2, ey); ey += 18; }
      ctx.textAlign = 'left';
      y = ey + 6;
    } else {
      y += 20;
    }
  }

  // 「和自己比」/「距第 N 名差 X 层」（2026-12-13 上屏 / 2026-12-15 03:0x 接上第二段）：
  // H5 把这句挂在榜下面那行小字（`#boardSelf`）；画布没有 DOM 流，读文本再自己排。
  // 没有这句（第一局且榜上没自己）就整行不画——与 H5 的 `hidden` 同一个判据来源。
  if (selfLines.length) {
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#e8c46a';
    for (const ln of selfLines) {
      ctx.fillText(ln, bx + 14, y + 2);
      y += 15;
    }
    y += 3;
  }

  // 页脚两行：第一行标签 + 「复制」，第二行整串码单独铺满内宽（9.5px）。挤在标签右边只剩 25 字，
  // 手抄就断了；50 余字的码在 430 档两行版正好装得下，320 档收尾最多吃一个「…」。
  const codeBandTop = bottom - 92;
  const ah = Math.min(300, bottom - footH - y);
  if (ah > 80) {
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    _roundRect(ctx, bx + 12, y, bw - 24, ah, 10); ctx.fill();
    if (!paintOpenDataBoard(ctx, bx + 12, y, bw - 24, ah)) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#6b7180';
      ctx.font = '11px sans-serif';
      ctx.fillText(odc ? '好友榜加载中…' : '好友榜要在微信里才显示', bx + bw / 2, y + ah / 2);
      ctx.textAlign = 'left';
    }
  }

  // 「怎么发出去 / 判定句」画在好友榜带下方、码区上方（顺序照 H5：贴码框下、关闭键上）。
  // 颜色 `#9aa5b8` = H5 `.code-hint` 的 var(--muted)，字号 11 = var(--fs-tag)。
  if (hintLines.length) {
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#9aa5b8';
    ctx.textAlign = 'left';
    let hy = bottom - footH + 12;
    for (const ln of hintLines) { ctx.fillText(ln, bx + 14, hy); hy += 16; }
    _boardHint = { lines: hintLines.slice(), y: bottom - footH, h: hintH };
  } else _boardHint = { lines: [], y: 0, h: 0 };

  if (hasCode) {
    const cwBtn = 44, chb = 22, cyb = codeBandTop + 1;
    const cxb = bx + bw - 14 - cwBtn;
    // 榜页脚「贴码」（2026-12-16 12:0x 加练 社交）：H5 榜面板有「贴朋友的挑战码」输入框+贴码，
    // 微信画布端此前**一个字都没有** ⇒ 朋友发来一串码（APK/网页端复制出来的就是码）在微信里无处可贴。
    // 放「复制」左边同高；名字胶囊的可排宽度跟着让出 66px（320 档仍够「落款：未填 ✎」）。
    const pwb = 60, pxb = cxb - 6 - pwb;
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8b93a5';
    ctx.fillText(codeLabel, bx + 14, codeBandTop + 15);
    // 落款胶囊（2026-12-15 18:0x 加练 社交）：H5 榜有 #myName 输入框，画布此前没入口 ⇒ 微信
    // 玩家的码不带落款、朋友贴进来全叫「挑战·朋友」。点它弹原生键盘（wx.showKeyboard），
    // 确认只调 __tm.setMyName（与 H5 同写口）。10px 让 320 档（余 139px）也放得下。
    const tmN = (shim.window && shim.window.__tm) || g.__tm;
    const nameNow = tmN && typeof tmN.myName === 'function' ? String(tmN.myName() || '') : '';
    const nameTxt = '落款：' + (nameNow || '未填') + ' ✎';
    const labelW = Math.ceil(ctx.measureText(codeLabel).width);
    const npx = bx + 14 + labelW + 10;
    const nMaxW = Math.max(40, pxb - 4 - npx);
    ctx.font = '10px sans-serif';
    const nameShown = fitEllipsis(nameTxt, nMaxW, (s) => ctx.measureText(s).width);
    const pillW = Math.ceil(ctx.measureText(nameShown).width) + 12;
    const pillY = codeBandTop + 4, pillH = 18;
    ctx.fillStyle = 'rgba(232,196,106,0.08)';
    _roundRect(ctx, npx, pillY, pillW, pillH, 9); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.30)'; ctx.lineWidth = 1;
    _roundRect(ctx, npx + 0.5, pillY + 0.5, pillW - 1, pillH - 1, 9); ctx.stroke();
    ctx.fillStyle = '#d8bf85';
    ctx.textAlign = 'center';
    ctx.fillText(nameShown, npx + pillW / 2, pillY + 13);
    ctx.textAlign = 'left';
    _ovHitboxes.push({ id: 'boardName', nameEdit: 1, x: npx - 4, y: pillY - 4, w: pillW + 8, h: pillH + 8 });
    // 贴码按钮（同「复制」一档：10px 字 + 金边描框；热区外扩 2px）
    _drawBoardPill(ctx, '贴朋友的码', pxb, cyb, pwb, chb);
    _ovHitboxes.push({ id: 'boardPaste', pasteCode: 1, x: pxb - 2, y: cyb - 2, w: pwb + 4, h: chb + 4 });
    ctx.font = '11px sans-serif';
    ctx.fillStyle = 'rgba(232,196,106,0.14)';
    _roundRect(ctx, cxb, cyb, cwBtn, chb, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.34)'; ctx.lineWidth = 1;
    _roundRect(ctx, cxb + 0.5, cyb + 0.5, cwBtn - 1, chb - 1, 8); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe6b8';
    ctx.fillText('复制', cxb + cwBtn / 2, cyb + 15);
    ctx.textAlign = 'left';
    // 整串码：只在小到装不下时收「…」（读不全不影响用途——这条的用处是把它交到剪贴板，
    // 而手抄的人要的是完整一串，能不截就不截）
    ctx.font = '9.5px sans-serif';
    ctx.fillStyle = '#cfd6e2';
    let t = fitEllipsis(codeTxt, bw - 28, (s) => ctx.measureText(s).width);
    ctx.fillText(t, bx + 14, codeBandTop + 34);
    // 热区给按钮外扩 2px（11px 字的按钮用指尖点容易差一格）
    _ovHitboxes.push({ id: 'boardCopyCode', copyCode: 1, x: cxb - 2, y: cyb - 2, w: cwBtn + 4, h: chb + 4 });
  } else {
    // 无码（第一局还没打完）：页脚画一行交代，别整块消失——H5 那边一直有这一行
    // （`.code-row` 里 `#myCode` 的占位「—— 打完一局就有 ——」），画布版此前只在有码时才画，
    // 于是这一屏对「码」这件事一个字都不说（待办 9149）。字不在这里写第二份：读 `#myCode` 的
    // 现成占位，读不到就退成与 `index.html` 初值同一个「——」（判据仍只有 main.js 一份）。
    // 基线比有码那版低一行（`bottom-58`＝原来好友榜带的下沿）：那 8px 原本就是空着的呼吸。
    const hint = codeTxt || '——';
    ctx.font = '10.5px sans-serif';
    ctx.textAlign = 'left';
    // 用与「我的码」标签同一个灰（#8b93a5）：#6b7180 在 10.5px 上只有 3.8:1，
    // 而这行是这一屏唯一一句「这里有码」的话，暗过列表的辅助字就本末倒置了。
    ctx.fillStyle = '#8b93a5';
    // 无码的人也收得了朋友的码（H5 的贴码框也在——不跟「我的码」绑在一起）⇒ 贴码按钮两态都摆
    const pwb2 = 60, pxb2 = bx + bw - 14 - pwb2, pyb2 = bottom - 71;
    const ht = fitEllipsis(hint, bw - 28 - (pwb2 + 6), (s) => ctx.measureText(s).width);
    ctx.fillText(ht, bx + 14, bottom - 57);
    _drawBoardPill(ctx, '贴朋友的码', pxb2, pyb2, pwb2, 22);
    _ovHitboxes.push({ id: 'boardPaste', pasteCode: 1, x: pxb2 - 2, y: pyb2 - 1, w: pwb2 + 4, h: 24 });
  }

  const cw = Math.min(220, bw - 60);
  const cbtnY = bottom - 46;
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  _roundRect(ctx, bx + (bw - cw) / 2, cbtnY, cw, 34, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.34)';
  _roundRect(ctx, bx + (bw - cw) / 2 + 0.5, cbtnY + 0.5, cw - 1, 33, 10); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe6b8';
  ctx.font = '600 12.5px sans-serif';
  ctx.fillText('关闭', bx + bw / 2, cbtnY + 22);
  _ovHitboxes.push({ id: 'boardClose', x: bx + (bw - cw) / 2, y: cbtnY, w: cw, h: 34 });
  ctx.textAlign = 'left';
}

// ---------- 对白/战斗的背景幕 ----------
// H5 的 #dlgScene 是一段内联 SVG（矢量底图）+ 可选 .bd-shot（CG 位图）。canvas 里 SVG 渲染不了，
// 所以取 CG 那张位图铺满；没有 CG 的纯矢量场景退成一层渐变，至少不是纯黑。
function paintSceneBackdrop(ctx, w, h) {
  const box = _ov('dlgScene') || _ov('biScene') || _ov('bsScene');
  let url = '';
  if (box) {
    // 只认 background-image 里的 url：SVG 内部还有大量 fill="url(#scA-sky)" 的渐变引用，
    // 用裸 url() 正则会先抓到 #scA-sky，然后当成图片去加载（必然失败，屏幕就一直是黑的）。
    const mm = /background-image:\s*url\(["']?([^"')]+)/i.exec(String(box.innerHTML || ''));
    if (mm) url = mm[1];
    if (!url) {
      const styleBg = String(((box.style && box.style.backgroundImage) || ''));
      const m2 = /url\(["']?([^"')]+)/.exec(styleBg);
      if (m2) url = m2[1];
    }
  }
  // 兜底渐变：从塔顶的冷灰到谷底的墨黑
  const g0 = ctx.createLinearGradient(0, 0, 0, h);
  g0.addColorStop(0, '#141a24');
  g0.addColorStop(0.55, '#0b0f16');
  g0.addColorStop(1, '#05070b');
  ctx.fillStyle = g0;
  ctx.fillRect(0, 0, w, h);

  // 没有 CG 的场景（序章四幕、钟面、镜厅…）：用 build 时预烘的位图（tools/wxgame-scenes.js）
  if (!url && box) {
    let sid = '';
    try { sid = String((box.dataset && box.dataset.scene) || ''); } catch (e) {}
    const bid = sid.replace(/^bd:/, '').replace(/:\d+$/, '');
    if (bid && SCENE_MAP[bid]) url = SCENE_MAP[bid];
  }
  if (!url) return false;
  const im = imgOf(url);
  if (!im || !im.width) return false;
  // cover：铺满整屏，不拉伸
  const s = Math.max(w / im.width, h / im.height);
  const dw = im.width * s, dh = im.height * s;
  try { ctx.drawImage(im, (w - dw) / 2, (h - dh) / 2, dw, dh); } catch (e) { return false; }
  // 压暗：下三分之一要留给对话框
  const g1 = ctx.createLinearGradient(0, h * 0.28, 0, h);
  g1.addColorStop(0, 'rgba(4,6,10,0)');
  g1.addColorStop(0.55, 'rgba(4,6,10,0.55)');
  g1.addColorStop(1, 'rgba(4,6,10,0.86)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);
  return true;
}

// ---------- 二次确认（重置这一局）----------
// 通用竖排版式放在这种小弹窗上很难看：面板拉满一屏、按钮挤在角上。
// 这里单独画一张居中的小卡片。
function paintConfirmScreen(ctx, w, h) {
  const box = _ov('resetConfirmOverlay');
  const stub = (sel, dflt) => {
    const m = box && box._classStubs && box._classStubs.get(sel);
    const t = m ? String(m.textContent || '').trim() : '';
    return t || dflt;
  };
  const emoji = stub('.rc-emoji', '🗘');
  const title = stub('.rc-title', '重置这一局？');
  const text = stub('.rc-text', '放弃当前进度，从立誓重新开始。');

  ctx.fillStyle = 'rgba(4,6,10,0.86)';
  ctx.fillRect(0, 0, w, h);
  _ovHitboxes = [];

  const cw = Math.min(340, w - 56);
  const textLines = (function () {
    ctx.font = '12.5px sans-serif';
    // 行数预算 4 → 7（2026-12-13）：这张卡不只服务「重置这一局」，塔门确认也走它，
    // 而塔门那句要说清会丢什么（金币/塔里捡的/练出来的攻防和等级）＋「塔外的进度不受影响」，
    // 320 档 = 49 + 21 字，按 17 字/行要 5 行。原来的 4 行会把「塔外的进度不受影响」整句吞掉
    // （wrapText 只在末行补「…」——玩家读到的是半句），而 H5 那边没有行数上限 ⇒ 两端不一致。
    // 卡高按行数长（ch = 118 + n*19 + 54），7 行 = 305px，320×568 装得下。
    return wrapText(ctx, text, cw - 40, 7);
  })();
  const ch = 118 + textLines.length * 19 + 54;
  const cx = (w - cw) / 2;
  const cy = Math.max(80, (h - ch) / 2);

  ctx.fillStyle = 'rgba(16,19,26,0.98)';
  _roundRect(ctx, cx, cy, cw, ch, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.26)'; ctx.lineWidth = 1;
  _roundRect(ctx, cx + 0.5, cy + 0.5, cw - 1, ch - 1, 18); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  // 图标自己画：emoji 在部分机型上是缺字方框（.rc-emoji 里那个 🗘 在真机上就会变「()」）
  ctx.save();
  ctx.translate(cx + cw / 2, cy + 42);
  ctx.strokeStyle = '#e8c46a';
  ctx.fillStyle = '#e8c46a';
  if (/🚪/.test(emoji)) {
    // 塔门确认（2026-12-13）：这张卡不再只服务「重置这一局」——矮塔第 1 层的门砖退出前也走它。
    // 图标跟着 `.rc-emoji` 走：门就画一道拱门，别让玩家在「走出这座塔？」上面看见一个重置箭头。
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-11, 13);
    ctx.lineTo(-11, -4);
    ctx.quadraticCurveTo(0, -17, 11, -4);
    ctx.lineTo(11, 13);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = 'rgba(232,196,106,0.4)';
    ctx.fillRect(-1.1, -3, 2.2, 16);
  } else {
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, 12, Math.PI * 0.35, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(9.5, -10.5);
    ctx.lineTo(15.5, -4.5);
    ctx.lineTo(7.5, -2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.font = '700 16px sans-serif';
  ctx.fillStyle = '#f2e6c8';
  ctx.fillText(title, cx + cw / 2, cy + 82);

  ctx.font = '12.5px sans-serif';
  ctx.fillStyle = '#9aa3b5';
  textLines.forEach((ln, i) => ctx.fillText(ln, cx + cw / 2, cy + 108 + i * 19));

  // 两个按钮并排：左取消（描边），右确认（暗红实底）
  const by = cy + ch - 46;
  const gap = 10;
  const bw2 = (cw - 40 - gap) / 2;
  const x1 = cx + 20, x2 = x1 + bw2 + gap;
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  _roundRect(ctx, x1, by, bw2, 36, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.3)';
  _roundRect(ctx, x1 + 0.5, by + 0.5, bw2 - 1, 35, 10); ctx.stroke();
  ctx.fillStyle = '#cfd6e2';
  ctx.font = '600 13px sans-serif';
  ctx.fillText('取消', x1 + bw2 / 2, by + 23);
  _ovHitboxes.push({ id: 'resetCancel', x: x1, y: by, w: bw2, h: 36 });

  ctx.fillStyle = 'rgba(180,64,64,0.22)';
  _roundRect(ctx, x2, by, bw2, 36, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(226,106,106,0.55)';
  _roundRect(ctx, x2 + 0.5, by + 0.5, bw2 - 1, 35, 10); ctx.stroke();
  ctx.fillStyle = '#ffb8b8';
  let okTxt = '确认重置';
  try {
    const okEl = shim.document.getElementById('resetConfirm');
    if (okEl && String(okEl.textContent || '').trim()) okTxt = String(okEl.textContent).trim();
  } catch (e) {}
  ctx.fillText(okTxt, x2 + bw2 / 2, by + 23);
  _ovHitboxes.push({ id: 'resetConfirm', x: x2, y: by, w: bw2, h: 36 });
  ctx.textAlign = 'left';
}

// ---------- 复用 APK 界面：贴底图 + 只画动态内容 ----------
// 小游戏没有 DOM/CSS，手写 canvas 版永远和美术走偏。这里直接贴 H5 自己渲染的截图
// （tools/wxgame-bake.js 拍的），canvas 只叠动态文字/数值，热区用拍下来的控件矩形。
let SCREEN_BAKE = {};
try { SCREEN_BAKE = require('../screen-bake.js'); } catch (e) { SCREEN_BAKE = {}; }
// 顶栏真实高度（H5 拍下来的），布局分界跟着它走
try { if (SCREEN_BAKE.hudStrip && SCREEN_BAKE.hudStrip.h) HUD_H = SCREEN_BAKE.hudStrip.h; } catch (e) {}
// 底图是 390×844 的设计坐标、又被 drawBaked 拉伸到当前屏 ⇒ rects 一次性换算到当前屏。
// 不做这一步，只有 390 宽的机器是对的：320 宽货架整块跑出面板（压住「离开商店」、尾行出屏），
// 360/430 上字与热区相对画出来的边框偏 8%–10%（按钮点不准）。算式在 src/bake-scale.js（可单测）。
const BAKE_SCALE = require('./bake-scale.js');
const _scr0 = shim.gameScreen();
try {
  BAKE_SCALE.applyAll(SCREEN_BAKE, _scr0.w, _scr0.h, HUD_H);
  // 探针：真机/冒烟读一次就知道这一帧用的是哪套系数（390 上必须恰好 1:1）
  globalThis.__TM_BAKE_K__ = () => ({ kx: _scr0.w / BAKE_SCALE.DESIGN_W, ky: _scr0.h / BAKE_SCALE.DESIGN_H, w: _scr0.w, h: _scr0.h });
} catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }

function bakeOf(id) {
  const b = SCREEN_BAKE[id];
  return b && b.img ? b : null;
}

// 把底图铺满（拍的时候就是 390×844）
function drawBaked(ctx, b, w, h) {
  const im = imgOf(b.img);
  if (!im || !im.width) return false;
  // 底图是 2x 设备像素（780×1688），主画布已经 setTransform(DPR)，所以这里按 CSS 尺寸画，
  // 直接拿 im.width 会画成两倍大、被裁掉一大半（第一次接进来就是这样，设置页只剩左半边）。
  try { ctx.drawImage(im, 0, 0, w, h); } catch (e) { return false; }
  return true;
}

// 底图上那些「每次打开都变」的文字：按拍下来的矩形位置补画，字号贴着矩形高度估
function drawLiveText(ctx, b, ids, color, align) {
  if (!ids || !ids.length) return;
  ctx.textBaseline = 'middle';
  for (const id of ids) {
    const r = (b.rects || []).find((x) => x.id === id);
    const el = _ov(id);
    if (!r || !el) continue;
    const t = String(elemText(el, '')).trim();
    if (!t) continue;
    const fs = Math.max(10, Math.min(16, Math.round(r.h * 0.46)));
    ctx.font = fs + 'px sans-serif';
    ctx.fillStyle = color || '#cfd6e2';
    ctx.textAlign = align === 'right' ? 'right' : 'left';
    const tx = align === 'right' ? r.x + r.w : r.x;
    ctx.fillText(t.length > 18 ? t.slice(0, 18) + '…' : t, tx, r.y + r.h / 2);
  }
  ctx.textAlign = 'left';
}

// 点底图上的控件＝点真实 DOM 元素（热区来自 bake 的矩形，坐标即真机坐标）



// 事件屏：选项是按 class 动态生成的（.ev-opt，无 id）⇒ 小游戏里点不了、也退不出去（真机就是卡死）。
// 这里自绘标题/正文/选项，热区指到对应动态节点。
function paintEventSelf(ctx, w, h, b) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = 'rgba(6,8,12,0.94)';
  ctx.fillRect(0, 0, w, h);
  _ovHitboxes = [];

  const emoji = String(elemText(_ov('evEmoji'), '') || '').trim();
  const name = String(elemText(_ov('evName'), '') || '').trim();
  const text = String(deepText(_ov('evText')) || '').trim();

  const pad = 18;
  let y = 96;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffe6b8';
  ctx.font = '600 16px sans-serif';
  ctx.fillText((emoji ? emoji + ' ' : '') + name, pad, y); y += 26;

  ctx.fillStyle = 'rgba(214,224,236,0.86)';
  ctx.font = '13px sans-serif';
  // 折行走单源（2026-12-14 15:0x）：这里原是第二份内联逐字折行——同样会把「，」甩到行首，
  // 而且超出 330 就直接 break（玩家读到半句、看不出被截过）。行数上限按可用高现算，行距不变。
  const evMax = Math.max(1, Math.floor((330 - y) / 19) + 1);
  for (const ln of wrapText(ctx, text, w - pad * 2, evMax)) {
    if (y > 330) break;
    ctx.fillText(ln, pad, y); y += 19;
  }
  y += 14;

  const host = _ov('evOpts');
  const html = String((host && (host._innerHTML || host.innerHTML)) || '');
  const blocks = html.split(/<button/i).slice(1);
  const keys = host && host._dynChildren ? Array.from(host._dynChildren.keys()) : [];
  blocks.forEach((raw, i) => {
    const label = (raw.match(/<b[^>]*>([^<]*)/) || [, ''])[1].trim();
    const note = (raw.match(/<small[^>]*>([^<]*)/) || [, ''])[1].trim();
    const idx = Number((raw.match(/data-i="(\d+)"/) || [, i])[1]);
    const bh = note ? 58 : 44;
    if (y + bh > h - 24) return;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    _roundRect(ctx, pad, y, w - pad * 2, bh, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.34)';
    _roundRect(ctx, pad + 0.5, y + 0.5, w - pad * 2 - 1, bh - 1, 10); ctx.stroke();
    ctx.fillStyle = '#e9eef6';
    ctx.font = '600 14px sans-serif';
    ctx.fillText(label || ('选项 ' + (i + 1)), pad + 14, y + 24);
    if (note) {
      ctx.fillStyle = 'rgba(200,212,228,0.75)';
      // 按实测宽度缩字号（旧的 `note.slice(0, 26)` 会把「回复 300 生命（30%）」的尾巴砍掉，
      // 且没有省略号 ⇒ 玩家读到半句报价）。见 src/textfit.js。
      const availW = w - pad * 2 - 28;
      const fit = pickNote(note, availW, (tt, sz) => {
        ctx.font = sz + 'px sans-serif';
        return ctx.measureText(tt).width;
      });
      ctx.font = fit.size + 'px sans-serif';
      ctx.fillText(fit.text, pad + 14, y + 44);
    }
    _ovHitboxes.push({ dyn: keys[i] || ('.ev-opt#' + i), container: host, evIdx: idx, x: pad, y, w: w - pad * 2, h: bh });
    y += bh + 10;
  });
}

// 祭坛：卡片是按 class 动态生成的（.altar-card，无 id），烘焙底图里没有它们的位置，
// 于是小游戏里「三选一」根本点不了。这里自己排三张卡，并把热区指到对应的动态节点。
function paintAltarSelf(ctx, w, h, b) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = 'rgba(6,8,12,0.94)';
  ctx.fillRect(0, 0, w, h);
  _ovHitboxes = [];

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '700 17px sans-serif';
  ctx.fillText('祭 坛', w / 2, 52);
  ctx.fillStyle = 'rgba(200,210,225,0.65)';
  ctx.font = '12px sans-serif';
  // 2026-12-11 遗物可叠：同件再拿一层（H5 的祭坛说明也写了同一句，两边不许各说一套）
  ctx.fillText('只能带走一件 · 同一件再拿一次，效果叠一层', w / 2, 74);

  const host = _ov('altarCards');
  const keys = host && host._dynChildren ? Array.from(host._dynChildren.keys()) : [];
  const n = Math.min(3, keys.length || 0);
  const pad = 16;
  const top = 96;
  const gap = 10;
  const bottom = 70;
  const ch = Math.floor((h - top - bottom - gap * (n - 1)) / Math.max(1, n));

  for (let i = 0; i < n; i++) {
    // 卡的文案在**父容器的 innerHTML** 里（动态节点只带了 class/dataset，没有内容）
    const html = String((host && (host._innerHTML || host.innerHTML)) || '');
    const blocks = html.split(/<button/i).slice(1);
    const raw = String(blocks[i] || '');
    const emoji = (raw.match(/ac-emoji[^>]*>([^<]*)/) || [, ''])[1].trim();
    const name = (raw.match(/ac-name[^>]*>([^<]*)/) || [, ''])[1].trim() || ('选项 ' + (i + 1));
    const desc = (raw.match(/ac-desc[^>]*>([^<]*)/) || [, ''])[1].trim();
    // 已有层数（2026-12-11 遗物可叠）：H5 卡面那颗「已 N 层 · 再拿一层」小药丸，
    // 小游戏这边得手画一遍——DOM 的 span 不会被烘焙进 canvas
    const have = (raw.match(/ac-have[^>]*>([^<]*)/) || [, ''])[1].trim();
    const y = top + i * (ch + gap);

    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    _roundRect(ctx, pad, y, w - pad * 2, ch, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.30)';
    _roundRect(ctx, pad + 0.5, y + 0.5, w - pad * 2 - 1, ch - 1, 12); ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffe6b8';
    ctx.font = '600 15px sans-serif';
    ctx.fillText((emoji ? emoji + ' ' : '') + name, pad + 14, y + 26);

    // 说明按真实字宽换行（行数按卡内余高现算；有层数药丸时下沿让出 22px，别压上去）
    const descBottom = have ? y + ch - 30 : y + ch - 8;
    ctx.fillStyle = 'rgba(210,220,232,0.82)';
    ctx.font = '12px sans-serif';
    // 折行走单源（2026-12-14 15:0x）：这里原是第三份内联逐字折行——同样缺避头尾，
    // 且碰 descBottom 就 break（半句话消失且没「…」）。
    const dMax = Math.max(1, Math.floor((descBottom - (y + 46)) / 16) + 1);
    let ly = y + 46;
    for (const ln of wrapText(ctx, desc, w - pad * 2 - 28, dMax)) {
      if (ly > descBottom) break;
      ctx.fillText(ln, pad + 14, ly); ly += 16;
    }

    if (have) {
      ctx.font = '700 11px sans-serif';
      const tw = ctx.measureText(have).width + 14;
      const bx = pad + 12, by = y + ch - 23;
      ctx.fillStyle = 'rgba(185,143,53,0.18)';
      _roundRect(ctx, bx, by, tw, 16, 8); ctx.fill();
      ctx.strokeStyle = 'rgba(232,196,106,0.5)';
      _roundRect(ctx, bx + 0.5, by + 0.5, tw - 1, 15, 8); ctx.stroke();
      ctx.fillStyle = '#ffdf9a';
      ctx.fillText(have, bx + 7, by + 12);
    }

    const cardId = (raw.match(/data-id="([^"]*)"/) || [, ''])[1];
    _ovHitboxes.push({ dyn: keys[i], container: host, id2: cardId, x: pad, y, w: w - pad * 2, h: ch });
  }
  ctx.textAlign = 'left';
}

// ---------- 借一把力（广告位 aid 的选择屏，2026-12-12）----------
// H5 那屏是 #adAidOverlay 的面板 + 两颗由 JS 建出来的按钮；小游戏没有 CSS，照 altar 的做法：
// 文案从容器 _innerHTML 里读（动态子节点只带 class/dataset，没有文字），热区自己排。
// 点选项**不走 DOM 派发**（shim 里的节点和 main.js 绑监听的那批不是同一实例），直接调 __tm.pickAid。
function paintAdAidSelf(ctx, w, h) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = 'rgba(6,8,12,0.9)';
  ctx.fillRect(0, 0, w, h);
  _ovHitboxes = [];

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '700 17px sans-serif';
  ctx.fillText('借 一 把 力', w / 2, 52);
  ctx.fillStyle = 'rgba(200,210,225,0.65)';
  ctx.font = '12px sans-serif';
  ctx.fillText('看一段视频，换一样东西 · 借来的只在这一层', w / 2, 74);

  const host = _ov('adAidOpts');
  // 这两颗按钮是 main.js 用 createElement + appendChild 建的（不是 innerHTML 批量刷的），
  // 所以内容不在容器 _innerHTML 里，而在 children 自己身上——照 shim 的建法读，别照 altar 的读法套。
  const kids = host && host.children ? Array.prototype.slice.call(host.children) : [];
  const pad = 18;
  const bh = 64, gap = 12;
  const top = 96;
  for (let i = 0; i < kids.length; i++) {
    const bel = kids[i];
    const raw = String((bel && (bel._innerHTML || bel.innerHTML)) || '');
    const lead = ((raw.match(/^([^<]*)/) || [, ''])[1] || '').trim().replace(/📺\s*/g, '');
    const big = ((raw.match(/<b>([^<]*)/) || [, ''])[1] || '').trim();
    const note = ((raw.match(/<small>([^<]*)/) || [, ''])[1] || '').trim();
    const aidId = (bel && bel.dataset && bel.dataset.aid) || (raw.match(/data-aid="([^"]*)"/) || [, ''])[1];
    if (!aidId) continue;
    const y = top + i * (bh + gap);
    if (y + bh > h - 100) break;   // 320 档屏矮：别把选项排出屏外（底下的关闭才是唯一出口）
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    _roundRect(ctx, pad, y, w - pad * 2, bh, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.32)';
    _roundRect(ctx, pad + 0.5, y + 0.5, w - pad * 2 - 1, bh - 1, 12); ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffe6b8';
    ctx.font = '600 14px sans-serif';
    ctx.fillText(lead, pad + 14, y + 26);
    if (big) {
      // 数值单独写一遍金色（H5 里那一段是 <b>）
      ctx.fillStyle = '#ffd479';
      ctx.fillText(big, pad + 14 + ctx.measureText(lead).width, y + 26);
    }
    ctx.fillStyle = 'rgba(205,214,228,0.78)';
    ctx.font = '11.5px sans-serif';
    const lines = wrapText(ctx, note, w - pad * 2 - 28, 2);
    for (let k = 0; k < lines.length; k++) ctx.fillText(lines[k], pad + 14, y + 46 + k * 15);

    _ovHitboxes.push({ aidId, x: pad, y, w: w - pad * 2, h: bh });
  }

  // 关闭：与 H5 那句是同一个出口（#adAidClose 的 click 由 main.js 绑）
  const cw2 = 210, cb = 44;
  const cx = (w - cw2) / 2, cy = h - 74;
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  _roundRect(ctx, cx, cy, cw2, cb, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  _roundRect(ctx, cx + 0.5, cy + 0.5, cw2 - 1, cb - 1, 10); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(210,214,224,0.9)';
  ctx.font = '13px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('算了，我自己想办法', w / 2, cy + cb / 2 + 0.5);
  _ovHitboxes.push({ id: 'adAidClose', x: cx, y: cy, w: cw2, h: cb });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

// 设置页：烘焙底图只有一屏高，而 H5 的内容排到 1800px（下半部分「清除存档/擦除」根本够不到）。
// 这里不套底图，改画一列紧凑行：每行 = 标签 + 当前值，点一行就派发它自己的 click。
let _cfgRows = [], _cfgCols = 1, _cfgRowH = 0;
function paintCfgSelf(ctx, w, h, b) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = 'rgba(6,8,12,0.94)';
  ctx.fillRect(0, 0, w, h);
  _ovHitboxes = [];
  _cfgRows = [];

  const rows = (b.rects || []).filter((r) => /cfgRow|cfg-row/i.test(r.cls || '') || (!r.cls && /^cfg[A-Z]/.test(r.id || '') && !/Val$/.test(r.id)));
  const list = rows.length ? rows : [];
  const top = 74, bottom = 96;
  const avail = h - top - bottom;
  const pad = 18;
  const bw = w - pad * 2;
  // 2026-12-16 08:0x（收 ⚙ 顶栏图标）：矮屏（320×568 / 320×480）上 16 行按一列排不下——
  // 旧写法行高下限写死 30，16×(30+6)-6=570 > 可用 398，行盖过底部「关闭」，而热区里行排在前，
  // 点「关闭」实际点到的是「重看序章」（关掉设置还重播序章）。一列排不下就改两列（标签在上、
  // 值在下），行高从可用高度现推：保证每行 + 关闭都在屏内、互不重叠、触控高度 ≥ 24。
  const n = Math.max(1, list.length);
  let cols = 1, perCol = n, rowH = Math.min(46, Math.floor(avail / n) - 6);
  if (rowH < 24) {
    cols = 2;
    perCol = Math.ceil(n / cols);
    rowH = Math.min(46, Math.floor(avail / perCol) - 6);
  }
  rowH = Math.max(24, rowH);
  _cfgCols = cols; _cfgRowH = rowH;
  const gap = 8;
  const colW = cols === 1 ? bw : Math.floor((bw - gap) / cols);
  const fit = (txt, maxW) => {
    if (ctx.measureText(txt).width <= maxW) return txt;
    let cut = txt;
    while (cut.length > 1 && ctx.measureText(cut + '…').width > maxW) cut = cut.slice(0, -1);
    return cut + '…';
  };

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '700 17px sans-serif';
  ctx.fillText('设置', w / 2, 46);

  list.forEach((r, i) => {
    const c = cols === 1 ? 0 : Math.floor(i / perCol);
    const ri = cols === 1 ? i : (i % perCol);
    const x = pad + c * (colW + gap);
    const y = top + ri * (rowH + 6);
    const el = _ov(r.id);
    // 标签优先用烘焙时抓到的文字（行标签在 <span> 里，shim 读不到），其次 deepText，最后 id
    let label = String(r.text || '').replace(/\s+/g, ' ').trim();
    if (!label) label = String(deepText(el) || '').replace(/\s+/g, ' ').trim();
    if (!label) label = String(r.id);
    const valEl = _ov(String(r.id) + 'Val');
    const val = String(elemText(valEl, '') || '').trim();
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    _roundRect(ctx, x, y, colW, rowH, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.22)';
    _roundRect(ctx, x + 0.5, y + 0.5, colW - 1, rowH - 1, 10); ctx.stroke();
    if (cols === 2) {
      // 两列：一格里两行——标签 / 值各占一行，都按列宽截断。
      // 2026-12-16 15:0x：值太长时单行 fit 会把后半截整段吃掉（「快速模式」开＝
      // 「开（演出 ×0.42 · 走路 ×0.65）」155px > 格宽 120 ⇒ 旧版画成「开（演出 ×0…」，
      // 「走路 ×0.65」玩家永远看不到）。现在单行放不下就折两行（值 9.5/8.5px 两行、标签上移），
      // 仍放不下才由 wrapText 末行补「…」；行高 32–46 都装得下（末行底 ≤ 行高）。
      ctx.textAlign = 'left';
      const maxW = colW - 18;
      ctx.font = '10.5px sans-serif';
      if (ctx.measureText(val).width > maxW) {
        const vfs = rowH >= 38 ? 9.5 : 8.5;
        const vgap = rowH >= 38 ? 11.5 : 9.8;
        const lb = y + Math.max(10, rowH * 0.30);
        ctx.font = '11.5px sans-serif';
        ctx.fillStyle = '#dfe5ee';
        ctx.fillText(fit(label, maxW), x + 9, lb);
        ctx.font = vfs + 'px sans-serif';
        ctx.fillStyle = 'rgba(232,196,106,0.85)';
        const vlines = wrapText(ctx, val, maxW, 2);
        vlines.forEach((ln, k) => ctx.fillText(ln, x + 9, lb + vgap * (k + 1)));
        _cfgRows.push({ id: r.id, val, lines: vlines, fs: vfs, lastBottom: lb + vgap * vlines.length, cardBottom: y + rowH, truncated: vlines.join('').indexOf('…') >= 0 });
      } else {
        ctx.fillStyle = '#dfe5ee';
        ctx.font = '12px sans-serif';
        ctx.fillText(fit(label, maxW), x + 9, y + rowH * 0.44 + 2);
        ctx.fillStyle = 'rgba(232,196,106,0.85)';
        ctx.font = '10.5px sans-serif';
        ctx.fillText(val, x + 9, y + rowH * 0.84 + 2);
        _cfgRows.push({ id: r.id, val, lines: [val], fs: 10.5, lastBottom: y + rowH * 0.84 + 2, cardBottom: y + rowH, truncated: false });
      }
    } else {
      // 按真实宽度截断（中文按字号算），别用「前 12 个字」这种估法
      if (ctx.measureText(label).width > bw - 120) {
        let cut = label;
        while (cut.length > 2 && ctx.measureText(cut + '…').width > bw - 120) cut = cut.slice(0, -1);
        label = cut + '…';
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = '#dfe5ee';
      ctx.font = '13px sans-serif';
      ctx.fillText(label, pad + 14, y + rowH / 2 + 4);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(232,196,106,0.85)';
      ctx.font = '12px sans-serif';
      ctx.fillText(val, pad + bw - 14, y + rowH / 2 + 4);
      _cfgRows.push({ id: r.id, val, lines: [val], fs: 12, lastBottom: y + rowH / 2 + 4, cardBottom: y + rowH, truncated: false });
    }
    _ovHitboxes.push({ id: r.id, x, y, w: colW, h: rowH });
  });

  // 关闭
  const cy = h - 62;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(232,196,106,0.16)';
  _roundRect(ctx, pad, cy, bw, 44, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.45)';
  _roundRect(ctx, pad + 0.5, cy + 0.5, bw - 1, 43, 12); ctx.stroke();
  ctx.fillStyle = '#ffe6b8';
  ctx.font = '600 14px sans-serif';
  ctx.fillText('关 闭', w / 2, cy + 27);
  _ovHitboxes.push({ id: 'cfgClose', x: pad, y: cy, w: bw, h: 44 });
  ctx.textAlign = 'left';
}

// 烘焙屏的点击：**以「这个元素到底有没有绑 click」为准**，不再靠 tag/cls 猜。
// 以前只认 tag=BUTTON，而烘焙快照里 tag 常常缺失 ⇒ 设置/图鉴的「关闭」在小游戏里没有热区，
// 玩家点了没反应（2026-12-11 fuzz 抓到 6 次「面板点了关不掉」）。
function _elClickable(el) {
  if (!el) return false;
  const l = el._listeners && el._listeners.click;
  if (l && l.length) return true;
  // 有些按钮的监听挂在子节点上（span/b），退一层看
  for (const c of (el.children || [])) {
    const cl = c._listeners && c._listeners.click;
    if (cl && cl.length) return true;
  }
  return false;
}
// 吸底的「主操作行」（H5 `.panel > .actions { position: sticky; bottom: -18px }`）：内容比一屏高时
// 它钉在面板底边、不随内容滚。烘焙 rect 记的是拍图那一刻（scrollTop=0）的位置，视觉上它也烘在底图里
// 固定不动 ⇒ 命中判据不许减滚动量。旧版对所有 rect 统一减：滚过之后点「再来一局 / 榜单」落到正文区，
// 点了没反应（2026-12-17 06:0x 实拍：endOverlay 拖到底点「再来一局」overlay 一动不动）；
// 图鉴的「关闭」同一条规则、同一个后果。
const OV_STICKY_IDS = { endOverlay: ['btnAgain', 'btnBoard3'], collectionOverlay: ['colClose'] };
function routeBaked(x, y, b) {
  const rects = b.rects || [];
  let fallback = null;
  const sy = (b.__scroll || _ovScrollOf(_bakedCur, b) || 0);
  const stickyIds = OV_STICKY_IDS[_bakedCur] || [];
  for (const r of rects) {
    const dy = (r.id && stickyIds.indexOf(r.id) >= 0) ? 0 : sy;   // 吸底行不减滚动量
    if (x < r.x || x > r.x + r.w || y < r.y - dy || y > r.y - dy + r.h) continue;
    if (!r.id) continue;
    const el = _ov(r.id);
    if (!el) continue;
    // 精确优先：本身就是按钮/行
    if (/^(BUTTON|INPUT)$/.test(r.tag || '') || /btn|row|tab|item|close|buy/i.test(r.cls || '') || _elClickable(el)) {
      try { el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} }); } catch (e) {}
      return true;
    }
    if (!fallback) fallback = el;
  }
  if (fallback && _elClickable(fallback)) {
    try { fallback.dispatch('click', { target: fallback, preventDefault() {}, stopPropagation() {} }); } catch (e) {}
    return true;
  }
  return false;
}

// ---------- 货架取数：直接读 shim 的活节点（画布端唯一一份解析） ----------
// 2026-12-13 14:0x（P0）：12-13 04:1x 为了「买同一件不再整表重建」把货架行从
// 「innerHTML 里的一段字符串」改成了**真实子节点**（buildShopRow/patchShopRow）。
// 可 shim 的 `innerHTML` getter 只回放最后一次赋进去的字符串（重建时赋的正是 `''`），
// 而 patch 之后的真值（价格 / 效果说明 / 按钮态 / data-id）只落在 `_dynChildren` 那些
// **活节点**上，压根不在任何字符串里 ⇒ 画布端起正则一行都读不到：微信里每台秤只剩标题、
// 让价和「这一层没有货」，买货热区也取不到 data-id（点了不买）。
// 修法：不再把子树拼回 html，直接按 class 从活节点取字段——同一份数据也就不会再分裂成
// 「字符串里的旧模板」和「节点上的新值」两套。
function _clsOf(el) {
  const a = String((el && el.className) || '').split(/\s+/);
  const b = el && el._classList ? String(el._classList).split(/\s+/) : [];
  return [...new Set([...a, ...b].filter(Boolean))].join(' ');
}
// 货架行：[{emoji,name,tip,price,id,label,disabled,deny}]，行数上限 12（一屏放不下更多）。
// 字段来自 H5 `patchShopRow` 写在行上的 `data-row`（JSON），**不从节点里捞文字**：
// shim 的 `querySelector('.si-buy')` 给的是一颗空壳，pached 后的值只挂在 H5 自己那份
// 缓存节点上 ⇒ 按节点读只会读到空字符串（而画布也就画出「一行空白 + 一颗灰按钮」）。
function parseShopRows(listEl) {
  const out = [];
  for (const row of (listEl && listEl.children) || []) {
    if (out.length >= 12) break;
    if (!/\bshop-item\b/.test(_clsOf(row))) continue;
    let d = null;
    try { d = JSON.parse(String((row.dataset || {}).row || '')); } catch (e) { d = null; }
    if (!d) continue;
    out.push({
      emoji: d.e || '',
      name: d.n || '',
      tip: d.t || '',
      price: d.p || '',
      id: d.id || '',
      label: d.l || '买',
      disabled: !!d.off,
      deny: d.deny || '',
    });
  }
  return out;
}
// 「更多货」那颗折叠按钮（H5 里是 append 进 #shopList 的真节点，id 是 shopMore）
function _shopMoreOf(listEl) {
  const kids = (listEl && listEl.children) || [];
  for (const c of kids) {
    if (c.id === 'shopMore' || /\bshop-more\b/.test(_clsOf(c))) {
      const txt = String(elemText(c) || '').replace(/\s+/g, ' ').trim();
      return { el: c, text: txt };
    }
  }
  return null;
}
// 货架热区自管一份：`paintOverlays` 结尾会把 `_ovHitboxes` 清空（那是「点一下就重画」的
// 通用按钮用的），货架的买/折叠热区放进去等于每帧都被抹掉 —— 微信里点「买」静默的根。
let _shopHitboxes = [];
// 探针出口：画布端「读到的货架」原样吐出来（冒烟据此判「货架到底画没画出来」，
// 不看 `_ovHitboxes` 那种每帧会被清的中转数组）。
globalThis.__TM_SHOP_ROWS__ = () => parseShopRows(_ov('shopList'));
// 「这一帧真的画了几行、给了几个买热区」——`__TM_SHOP_ROWS__` 读的是 H5 的货单（DOM 里几件），
// 画布上少画一行它也照样是 6 ⇒ 冒烟要判「件数 == 买热区数」（2026-12-13 17:0x：6 件只画 5 行）。
globalThis.__TM_SHOP_HITS__ = () => (_shopHitboxes || []).filter((h) => h && h.dynId).length;
// 重看提示这一帧真的排出了几行、哪些可点（冒烟据此按玩家路径点一条，判「点了有没有反应」）。
// 与 `__TM_SHOP_ROWS__` 同一条理由：`_ovHitboxes` 每帧被清空，量具读它永远是空。
globalThis.__TM_HB_ROWS__ = () => (_hbRows || []).map((r) => ({ kind: r.kind, key: r.key || '', d: r.d || 0, l: r.l || [], x: r.x, y: r.y, w: r.w, h: r.h }));
// 组标题行右端那 6 字「金点＝没读过」这一帧画了没有（冒烟/截图据此判「金点的含义有交代」）。
globalThis.__TM_CFG__ = () => ({ cols: _cfgCols, rowH: _cfgRowH, rows: (_cfgRows || []).map((r) => Object.assign({}, r)) });
globalThis.__TM_HB_LEGEND__ = () => (_hbLegend ? Object.assign({}, _hbLegend) : null);

// 商店：底图用 APK 的（面板/边框/按钮都是原样），货架自己画（每次货不同）
function paintShopBaked(ctx, w, h, b) {
  if (!drawBaked(ctx, b, w, h)) return false;
  // 标题与金币（拍的时候隐掉了）
  const tr = (b.rects || []).find((x) => x.id === 'shopTitle');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e8dcb0';
  ctx.font = '700 14px sans-serif';
  const title = elemText(_ov('shopTitle'), '') || '秤';
  if (tr) ctx.fillText(title, tr.x, tr.y + tr.h / 2);

  const gr = (b.rects || []).find((x) => x.id === 'shopGold');
  const gold = elemText(_ov('shopGold'), '0');
  if (gr) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#b9bfcc';
    ctx.font = '11.5px sans-serif';
    ctx.fillText('金币 ' + gold, gr.x + gr.w, gr.y + gr.h / 2);
    ctx.textAlign = 'left';
  }

  // 货架：从 shopList 的**真实子节点**里取每一行，按拍下来的内容区排版。
  const listEl = _ov('shopList');
  const lr = (b.rects || []).find((x) => x.id === 'shopList');
  const areaX = lr ? lr.x : 34;
  const areaW = lr ? lr.w : Math.max(120, w - 68);
  const areaY = lr ? lr.y : 250;
  const areaH = lr ? lr.h : 400;

  const rows = parseShopRows(listEl);
  const moreBtn = _shopMoreOf(listEl);
  _shopHitboxes = [];
  // 一行能放多宽就截多宽：按 measureText 现算，不按字数（320 档中英混排的字宽差一倍）
  const fit = (t, maxW) => {
    if (!t) return '';
    if (ctx.measureText(t).width <= maxW) return t;
    let s = t;
    while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
    return s + '…';
  };

  const moreH = moreBtn ? 26 : 0;
  // 行高按「把这台秤的货全部放下」现算（算式在 src/shop-layout.js，Node 可单测）。
  // 原先写的是 `Math.max(42, …)` + 循环里「放不下就 break」⇒ 货单一多，最后一件**静默不画也不登记热区**：
  // 锈塔第 4 层那台秤有 6 件，微信端第 6 件「窥探之镜」从来没上过屏（2026-12-13 17:0x 320/390 实拍抓到，H5 同屏 6 行都在）。
  const rowH = SHOP_LAYOUT.rowH(areaH, rows.length, moreH);
  // 压扁档（320×568 这类窄屏：底图纵向被拉到 0.67）：行高只剩 24，三行字会叠在一起 ⇒
  // 让掉第三行（效果说明），换「六件都在、都能买」。判据在 shop-layout.compact（纯函数）。
  const compact = SHOP_LAYOUT.compact(rowH);
  let y = areaY + 14;
  for (const r of rows) {
    if (y + rowH > areaY + areaH + 1) break;   // 极端货单（>12 件）才可能走到：留给「更多货」兜底
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    _roundRect(ctx, areaX, y, areaW, rowH - 8, 10); ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#cfd6e2';
    ctx.fillText(r.emoji, areaX + 10, y + (rowH - 8) / 2);
    const cy = y + (rowH - 8) / 2;
    ctx.font = '12.5px sans-serif';
    ctx.fillStyle = '#e6e9f0';
    // 压扁档把名字与价钱各挪半行、往行中收（24 的行放不下「-9/+1/+11」那套三行间距）
    ctx.fillText(r.name.length > 12 ? r.name.slice(0, 12) + '…' : r.name, areaX + 34, compact ? cy - 5 : cy - 9);
    ctx.fillStyle = '#8b93a5';
    ctx.font = '10.5px sans-serif';
    ctx.fillText(r.price, areaX + 34, compact ? cy + 5 : cy + 1);
    // 第三行＝效果说明（H5 的 `.si-tip`）。买按钮右侧那块地方要留出来，
    // 所以宽度按「货架内宽 − 左边距 − 按钮与它两侧留白」现算。
    if (r.tip && !compact) {
      ctx.fillStyle = '#9aa3b6';
      ctx.font = '10px sans-serif';
      ctx.fillText(fit(r.tip, areaW - 34 - 104), areaX + 34, cy + 11);
    }
    // 买
    const bw2 = 54, bx2 = areaX + areaW - bw2 - 8;
    ctx.fillStyle = r.disabled ? 'rgba(255,255,255,0.05)' : 'rgba(232,196,106,0.2)';
    _roundRect(ctx, bx2, y + 6, bw2, rowH - 20, 8); ctx.fill();
    ctx.strokeStyle = r.disabled ? 'rgba(255,255,255,0.08)' : 'rgba(232,196,106,0.5)';
    _roundRect(ctx, bx2 + 0.5, y + 6.5, bw2 - 1, rowH - 21, 8); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = r.disabled ? '#5d6577' : '#ffe6b8';
    ctx.font = '11.5px sans-serif';
    ctx.fillText(r.label || '买', bx2 + bw2 / 2, y + 6 + (rowH - 20) / 2);
    ctx.textAlign = 'left';
    // 灰按钮也要能点：H5 给买不了的货挂了 `data-deny`（「还差 20 金 · 本层还剩 3 只怪可刷」），
    // 点一下就抖 + 顶部说清。画布端此前**不给灰行热区** ⇒ 玩家点灰卡全场静默，
    // 连「为什么买不了」都问不出来（2026-12-13 14:0x 顺手补上）。
    if (r.id) _shopHitboxes.push({ dynId: r.id, deny: r.disabled ? r.deny : '', x: bx2, y: y + 6, w: bw2, h: rowH - 20 });
    y += rowH;
  }
  // 「更多货」折叠行（H5 的 `#shopMore`）：画布端此前从不画它 ⇒ 首屏折起来的那几件货
  // 在微信里既看不见也点不开（主塔第一台秤折进去的正是红钥匙）。文案直接用 H5 那份摘要，
  // 不在这里另拼一件「N 件」——两处拼数必然分叉。
  if (moreBtn) {
    const my = Math.min(y, areaY + areaH - 26);
    if (my >= areaY + 4) {
      ctx.strokeStyle = 'rgba(232,196,106,0.26)';
      if (ctx.setLineDash) ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(areaX + 8, my + 1); ctx.lineTo(areaX + areaW - 8, my + 1); ctx.stroke();
      if (ctx.setLineDash) ctx.setLineDash([]);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e0c580';
      ctx.font = '11.5px sans-serif';
      ctx.fillText(fit(moreBtn.text, areaW - 20), areaX + areaW / 2, my + 14);
      ctx.textAlign = 'left';
      _shopHitboxes.push({ more: 1, x: areaX, y: my, w: areaW, h: 26 });
    }
  }
  if (!rows.length) {
    ctx.fillStyle = '#6b7180';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('这一层没有货', areaX + areaW / 2, areaY + 40);
    ctx.textAlign = 'left';
  }
  return true;
}


// ---------- 通用底图渲染：APK 的 chrome + 运行时文字 ----------
// 拍图时把「文字项」全隐掉了，所以底图只有边框/标题条/按钮/图标；字在这里按矩形补。
// 手绘版式与 APK 差得远（24 屏里 16 屏是这个问题），这一层是把差距一次性抹平的关键。
const NO_BAKE = { startOverlay: 1, boardOverlay: 1, resetConfirmOverlay: 1, dialogOverlay: 1 };

// ── 折叠线下的烘焙按钮（2026-12-17 06:0x 加练 美术 焦点B 可读性）──
// 烘焙底图是「首屏截图」：拍图那一刻还在折叠线以下（rect.y ≥ 屏高）的控件根本没进图里。
// 结算页的 #btnEndShare（设计稿 y=1333 vs 屏高 844）就是这样一颗：它又不在 textIds 里（字是烘死的），
// 于是画布上滚到最底也看不见它——只留一个点得中、点了真的会复制的空热区；就算画出来，
// `flashBtn` 把字换成「已复制 ✓」也看不见（textContent 改了、屏上没反应）。
// 这里按 rect 现画：文字读元素 textContent（拒绝态「还没码」/ 成功态「已复制 ✓」都走 main.js 那一份），
// 亮态读 classList.contains('done')（= flashBtn 加的类），死亡页读 endOverlay 的 death-mode——
// 三套色直接抄 css `#btnEndShare` 的普通 / .done / `#endOverlay.death-mode .code-acts .si-buy` 三条规则。
let _foldBtns = [];
globalThis.__TM_FLOWBTN__ = () => _foldBtns.map((b) => ({ ...b }));
function foldBtnPlan(h, id, b, sy) {
  const list = [];
  for (const r of b.rects || []) {
    if (!r.id || r.tag !== 'BUTTON' || r.y < h) continue;   // 折叠线以上（已经烘进底图）的按钮不动
    const el = _ov(r.id);
    if (!el) continue;
    const text = String(elemText(el, '')).trim() || String(r.text || '').trim();
    if (!text) continue;
    const ry = r.y - sy;
    if (ry + r.h < 0 || ry > h) continue;                   // 还在屏外
    const done = !!(el.classList && el.classList.contains('done'));
    const ovEnd = id === 'endOverlay' ? _ov('endOverlay') : null;
    const death = !!(ovEnd && ovEnd.classList && ovEnd.classList.contains('death-mode'));
    let st;
    if (death) st = { bg: 'rgba(174,184,198,0.06)', bd: 'rgba(174,184,198,0.4)', fg: '#a9b3c7' };
    else if (done) st = { bg: 'rgba(232,196,106,0.26)', bd: 'rgba(232,196,106,0.62)', fg: '#fff3d0' };
    else st = { bg: 'rgba(232,196,106,0.1)', bd: 'rgba(232,196,106,0.38)', fg: '#e8c46a' };
    list.push({ id: r.id, x: r.x, y: ry, w: r.w, h: r.h, text, done, death, st });
  }
  return list;
}
// 探针：按当前滚动位置算这一帧该画哪些折叠线按钮（冒烟里没有底图 ⇒ 走兜底 painter，
// 真画由 wxgame-shot 实拍核；这里与 paintBakedFoldButtons 读同一份 foldBtnPlan）
globalThis.__TM_FLOWBTN_OF__ = (id, sy) => {
  const b = bakeOf(id);
  if (!b) return null;
  const s = sy == null ? _ovScrollOf(id, b) : sy;
  return foldBtnPlan(shim.gameScreen().h, id, b, s).map((o) => ({ ...o, st: { ...o.st } }));
};
function paintBakedFoldButtons(ctx, h, id, b, sy) {
  const list = foldBtnPlan(h, id, b, sy);
  for (const it of list) {
    const rad = Math.min(8, it.h / 2);
    // 先垫不透底的实色（同 .panel 底色）：底图这一格里可能压着别的字，半透明叠上去会透出来
    ctx.fillStyle = '#0a0e15';
    _roundRect(ctx, it.x, it.y, it.w, it.h, rad); ctx.fill();
    ctx.fillStyle = it.st.bg;
    _roundRect(ctx, it.x, it.y, it.w, it.h, rad); ctx.fill();
    ctx.strokeStyle = it.st.bd; ctx.lineWidth = 1;
    _roundRect(ctx, it.x + 0.5, it.y + 0.5, it.w - 1, it.h - 1, rad); ctx.stroke();
    ctx.font = Math.max(10, Math.min(12, Math.round(it.h * 0.4))) + 'px sans-serif';
    ctx.fillStyle = it.st.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(it.text, it.x + it.w / 2, it.y + it.h / 2 + 0.5);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  return list.map((it) => ({ id: it.id, x: it.x, y: it.y, w: it.w, h: it.h, text: it.text, done: it.done, death: it.death }));
}

function paintBakedGeneric(ctx, w, h, id, b) {
  if (!drawBaked(ctx, b, w, h)) return false;
  b.__scroll = _ovScrollOf(id, b);
  // 每次重绘都按「有绑 click 的元素」重建热区（图鉴/设置/塔友榜的关闭按钮就靠这个）
  _collectBakedHitboxes(b);
  const textIds = new Set(b.textIds || []);
  const bsPlan = id === 'battleScene' ? battleNamePlan(ctx, b) : null;
  if (id === 'battleScene') _bsNameInfo = bsPlan;
  ctx.textBaseline = 'middle';
  // 兜一层「内容区」裁剪：结算这类动态内容比底图长，正文会压到底部按钮、甚至溢出面板。
  // 底部 104px 留给按钮行，顶部 26px 留给标题条。
  ctx.save();
  ctx.beginPath();
  // 会滚动的屏（图鉴/结算）内容要在标题条下面、关闭按钮上面裁剪，否则文字会压到标题上
  const scrollable = _ovContentH(b) > h + 8;
  const clipTop = scrollable ? Math.max(96, (b.__clipTop || 96)) : 26;
  ctx.rect(6, clipTop, w - 12, Math.max(40, h - clipTop - (scrollable ? OV_CLIP_BOTTOM : 130)));
  ctx.clip();
  for (const r of b.rects || []) {
    if (!r.id || !textIds.has(r.id)) continue;
    const elR = _ov(r.id);
    // hidden 的块不画（2026-12-16 06:0x）：H5 的 `[hidden]` 由 UA 隐藏，画布这里原先照画 innerHTML——
    // 盾账在「上一场有盾、这一场没有」时残留上一次的「这一场承伤 85 → 64 · 挡下 21」，
    // 数值是上一场的（实拍复现）。与 H5 对齐：hidden 一律不画。
    if (elR && elR.hidden) continue;
    const t = String(elemText(elR, '')).trim();
    if (!t) continue;
    if (bsPlan && bsPlan.dropHint && r.id === 'bsHint') continue;
    if (bsPlan && r.id === 'bsName') {
      // 名字行 + 规则行（见 battleNamePlan 顶部说明）：居中、规则 warn 色、行盒按 plan
      const cx = r.x + r.w / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e4e8f1';
      ctx.font = bsPlan.nameFs + 'px sans-serif';
      ctx.fillText(bsPlan.title, cx, r.y + bsPlan.nameH / 2);
      ctx.fillStyle = '#ffd27d';
      ctx.font = bsPlan.whyFs + 'px sans-serif';
      for (let i = 0; i < bsPlan.lines.length; i++) {
        ctx.fillText(bsPlan.lines[i], cx, r.y + bsPlan.nameH + bsPlan.gap + i * bsPlan.lh + bsPlan.lh / 2);
      }
      ctx.textAlign = 'left';
      continue;
    }
    const sy = (b.__scroll || 0);
    const dy = bsPlan && bsPlan.shift[r.id] ? bsPlan.shift[r.id] : 0;
    const ry = r.y + dy;
    if (ry + r.h < sy || ry - sy > h) continue;   // 滚出视野的块跳过
    const fs = Math.max(9, Math.min(14, Math.round(r.h * 0.58)));
    ctx.font = fs + 'px sans-serif';
    ctx.fillStyle = '#cfd6e2';
    const right = r.x + r.w / 2 > w * 0.62;
    const narrow = r.w < 46;
    ctx.textAlign = right ? 'right' : (narrow ? 'center' : 'left');
    const tx = right ? r.x + r.w : (narrow ? r.x + r.w / 2 : r.x);
    // 按真实字宽换行：中文一个字≈fs 宽，旧公式按 0.62*fs 估，长句会横向冲出面板
    // （结算屏「你把王冠和绣帕带回灰港镇…」整行被切到屏幕外就是这个）。
    // 裁到这块文本自己的矩形：结算屏正文比面板高，不裁会压到底部按钮上
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x - 2, ry - 2 - sy, r.w + 4, r.h + 4);
    ctx.clip();
    const lines = wrapText(ctx, t, r.w, 6);
    const lh = Math.max(fs + 3, Math.round(r.h / Math.max(1, lines.length)));
    const startY = ry - sy + Math.min(r.h / 2, lh / 2);
    for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], tx, startY + i * lh);
    ctx.restore();
  }
  // 折叠线下的烘焙按钮（见 paintBakedFoldButtons）：现画 + 记探针（探针只记这一帧真画上去的）
  _foldBtns = paintBakedFoldButtons(ctx, h, id, b, b.__scroll || 0);
  ctx.textAlign = 'left';
  ctx.restore();
  return true;
}

// 战斗面板下沿（烘焙底图量得：pkg/ui2/screen-battleScene.png 的面板底色渐变在 CSS y 534 收口，下沿 535）
const BS_PANEL_BOTTOM = 535;

// 2026-12-16 06:0x（加练 美术 焦点B）：战斗面板的「名字块」bsName 装两种内容——
// 平时只有名字（+ 特性徽记）一行；首遇那一战在**同一个块**里多念一句规则
// （View.foeName：`名字 <i class="bs-trait">…</i><em class="bs-why">精灵：规则</em>`）。
// H5 是 `.bs-why { display:block }` 自己折行、整块面板跟着撑高；画布底图是烘焙死的、
// rect 只按单行量（390×844 下 308×16），paintBakedGeneric「裁在 r.h+4」把第二行拦腰切掉——
// 实拍：连击规则只读到「…每一点防御的收益」，下一行「依然很高」剩半截字压在盾账上；
// 320 档连第一行都只到「每一点」。
// 所以这里按 H5 的结构重排：名字行居中 → 规则另起一块折行（--warn 色）→ 下面的块
// （盾账 / 提示行）按溢出量往下让，最多让到面板下沿；让不下时先收掉最底那行提示
// （只在 320 档 + 带盾 + 首遇同时成立时），再不行压行高。
function battleNamePlan(ctx, b) {
  const el = _ov('bsName');
  const nm = (b.rects || []).find((r) => r.id === 'bsName');
  if (!el || !nm) return null;
  const raw = String(el.innerHTML || '');
  const mW = raw.match(/<em[^>]*class="bs-why"[^>]*>([\s\S]*?)<\/em>/i);
  if (!mW) return null;
  const clean = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const why = clean(mW[1]);
  if (!why) return null;
  const NF = 10.5, WF = 9;
  ctx.font = NF + 'px sans-serif';
  const title = fitEllipsis(clean(raw.slice(0, mW.index)), nm.w, (t) => ctx.measureText(t).width);
  const linesFor = (wf) => { ctx.font = wf + 'px sans-serif'; return wrapText(ctx, why, nm.w, 6); };
  const lines = linesFor(WF);
  if (!lines.length) return null;
  const bottomSafe = BS_PANEL_BOTTOM * (b.ky || 1) - 1.5;
  // 下面真会画的块：与主循环同判据（非 hidden 且有字）——隐藏块的残字不许算进让位
  const vis = [];
  for (const r of b.rects || []) {
    if (r.id !== 'bsShield' && r.id !== 'bsHint') continue;
    const e = _ov(r.id);
    if (!e || e.hidden) continue;
    if (!String(elemText(e, '')).trim()) continue;
    vis.push(r);
  }
  vis.sort((a, c) => a.y - c.y);
  const tryPlan = (nameH, gap, lh, dropHint, wf) => {
    const whyFs = wf || WF;
    const py = wf ? linesFor(whyFs) : lines;
    const blks = vis.filter((r) => !(dropHint && r.id === 'bsHint'));
    const nextTop = blks.length ? blks[0].y : bottomSafe;
    const lastBottom = blks.length ? blks[blks.length - 1].y + blks[blks.length - 1].h : nm.y + nm.h;
    const totalH = nameH + gap + py.length * lh;
    const extra = Math.max(0, nm.y + totalH + 2 - nextTop);
    if (extra > bottomSafe - lastBottom + 0.01) return null;
    const shift = {};
    for (const r of blks) shift[r.id] = extra;
    return { title, lines: py, nameH, gap, lh, shift, dropHint, totalH, nameFs: NF, whyFs };
  };
  // 2026-12-17 07:0x（收 12-17 05:0x 变体4 留的低待办 · 320×480 首遇规则）：最矮屏 ky≈0.57 把
  // 面板压到 bsName 247.4 / bsShield 259.3 / bsHint 289.5 / 下沿 302.8 —— 名字块与下一个块
  // 之间只有 ~12px，原五档最小一档（11+1+3 行×10.5）仍让不开（余量 17.3），落到「不挪块、只留
  // 一行且丢字」的兜底（实拍：规则被截断、压在盾账上）。加最后一档小字（名 9 / 规则 8 / 行高 8）：
  // 规则 32 字在 252.7 宽折两行＝17px，收掉提示行后盾账让 16.1px 正好进下沿。只在上面五档都
  // 让不开时才走（390 档 与 320×568 走前几档，行为不变）。
  let plan = tryPlan(12, 1.5, 11.5, false)
    || tryPlan(11, 1, 10.5, false)
    || tryPlan(12, 1.5, 11.5, true)
    || tryPlan(11, 1, 10.5, true)
    || tryPlan(10.5, 1, 10, true)
    || tryPlan(9, 1, 8, true, 8);
  if (!plan) {
    // 兜底（现数据走不到）：不挪任何块，规则按到下一块为止能放的整行数收，末行带「…」
    const nextTop = vis.length ? vis[0].y : bottomSafe;
    const room = Math.max(0, Math.min(nextTop, bottomSafe) - 2 - nm.y - 12 - 1.5);
    const maxL = Math.max(1, Math.floor(room / 11));
    const cut = wrapText(ctx, why, nm.w, maxL);
    plan = { title, lines: cut, nameH: 12, gap: 1.5, lh: 11, shift: {}, dropHint: false, totalH: 12 + 1.5 + cut.length * 11, nameFs: NF, whyFs: WF };
  }
  plan.reason = why;
  plan.y = nm.y;
  plan.bottom = bottomSafe;
  plan.vis = vis.map((r) => r.id);
  return plan;
}
let _bsNameInfo = null;
globalThis.__TM_BS_NAME__ = () => _bsNameInfo;
// 量具用：按当前 shim DOM + 烘焙 rects 现算一份首遇名字块计划（与真机同一条 battleNamePlan）
globalThis.__TM_BS_PLAN__ = () => { const b = bakeOf('battleScene'); return b ? battleNamePlan(realCtx, b) : null; };


// ---------- 重看提示（设置 → 重看提示）· 自绘 ----------
// 2026-12-14 21:0x 第一次拍这一屏（`node tools/wxgame-shot.js --stage=hintbook`），屏上是
// **一面七行大字墙**：`paintBakedGeneric` 把 `elemText(hbList)` 当成一段话——那是 21 条台词
// 连着三个组标题拍平成的 5768 字，塞进 316×439 的列表矩形里折 6 行、行距按 `r.h/6 ≈ 73px`，
// 于是「常规提示精灵别急着往上冲…」这种把组标题焊在正文里的句子，配 73px 行距。
// 行还点不动（这一屏的热区只有 hbClose）。
// 结论：**「容器里塞 N 条子项」的屏不能套烘焙通用版式**（它只会把内容画成一段）。这类屏得自己排版：
// 组标题 + 每条一张小卡（谁 + 台词两行内）+ 分页（H5 是滚动，画布这边没有滚动条）。
const HB_GROUP_H = 26;
const HB_LINE_H = 16;
// 每条台词最多折几行（2026-12-14 22:1x 从 2 改 3）：2 行时「格挡」「硬拼这一战」两条的结尾
// （「省着用」「用它」）被截掉——那正是玩家回来查这一屏要拿的动作。实测代价：390 宽 3→4 页、
// 320 宽仍 6 页（前四行本来就是 2 行），格挡那条仍在第 1 页 ⇒ 值。
const HB_MAX_LINES = 3;
// 金点（未读）在画布上没有 H5 的 opacity 语义可参考，玩家只看到行右缘一颗金点却没人说它是什么
// （2026-12-15 21:0x 加练 美术 焦点B）：在有未读的组标题行右端补 6 字说明，不单独立图例。
const HB_UNSEEN_HINT = '金点＝没读过';
let _hbLegend = null;
const HB_FOOT_H = 30;
// 翻页过渡（2026-12-15 05:0x · 加练 美术 焦点C）：原来点「下一页」整块正文一帧硬切，只剩页码变；
// 补 160ms 淡入 + 顺方向几像素滑入（与 H5 浮层 fadeIn 0.18s 同一档，不给拖沓）。淡入从 0.25 起，
// 第一帧就有字——不会点完先闪一帧空白。
const HB_PAGE_MS = 160;
const HB_PAGE_SLIDE = 7;
let _hbPage = 0;
let _hbPageAt = 0;     // 上次翻页的时刻（0／远古值 ⇒ 不做过渡，首开直接整页到位）
let _hbPageBy = 0;     // 翻页方向：+1 下一页（自右滑入）/ −1 上一页（自左滑入）
let _hbSig = '';
// 这一帧的行/页脚热区。**不能塞 `_ovHitboxes`**：那个数组在 `paintOverlays` 结尾被清空
// （烘焙屏每帧清一次），点击路由读到它永远是空的——货架那次的「点买静默」就是这条。
let _hbRows = [];

function paintHintBookSelf(ctx, w, h, b) {
  if (!drawBaked(ctx, b, w, h)) return false;
  _collectBakedHitboxes(b);          // 「关闭」仍走烘焙热区（与其它屏同一条路）
  _hbRows = [];
  _hbLegend = null;
  const listEl = _ov('hbList');
  const rows = parseHintRows(listEl && (listEl._innerHTML || listEl.innerHTML));
  // 换了一批台词（换局/新碰到的怪）就回到第一页：否则停在「第 2 页」而内容只剩一页
  const sig = rows.length + '|' + ((rows.find((r) => r.t) || {}).t || '');
  if (sig !== _hbSig) { _hbSig = sig; _hbPage = 0; _hbPageAt = 0; _hbPageBy = 0; }
  const box = (b.rects || []).find((r) => r.id === 'hbList')
    || { x: 12, y: Math.round(h * 0.25), w: w - 24, h: Math.round(h * 0.5) };
  const innerX = box.x + 6;
  const innerW = box.w - 12;

  // 一、量：组标题固定高；每条按 12px 折行，三行封顶（`HB_MAX_LINES`；`wrapText` 到上限补「…」，不静默吞字）
  const items = [];
  const unseenGroups = {};
  let curGroup = '';
  let total = 0;
  for (const r of rows) {
    if (r.g != null) { curGroup = r.g; items.push({ g: r.g, hh: HB_GROUP_H }); total += HB_GROUP_H; continue; }
    if (r.unseen) unseenGroups[curGroup] = true;
    ctx.font = '12px sans-serif';
    const lines = wrapText(ctx, (r.who ? r.who + '：' : '') + r.t, innerW - 20, HB_MAX_LINES);
    const hh = 10 + Math.max(1, lines.length) * HB_LINE_H;
    items.push(Object.assign({}, r, { lines, hh }));
    total += hh + 6;
  }
  if (!items.length) return true;    // 一条都没有：底图上那句「点一条重播」已经是全部信息，别画空框

  // 二、分页：一页装得下就不出页脚（不出页脚也就不留那 30px）
  const bodyTop = box.y + 4;
  const bodyBottom = box.y + box.h - 4;
  const pageable = total > box.h - 8;
  const bottom = pageable ? bodyBottom - HB_FOOT_H : bodyBottom;
  const pages = [[]];
  let yy = bodyTop;
  let lastGroup = '';
  for (const it of items) {
    const need = it.hh + (it.g != null ? 0 : 6);
    if (yy + need > bottom && pages[pages.length - 1].length) {
      pages.push([]);
      yy = bodyTop;
      // 换页时把组标题重复一遍：一页从「半条组」中间开始，读的人不知道这些台词归哪一类
      if (it.g == null && lastGroup) {
        pages[pages.length - 1].push({ g: lastGroup, hh: HB_GROUP_H });
        yy += HB_GROUP_H;
      }
    }
    if (it.g != null) lastGroup = it.g;
    pages[pages.length - 1].push(it);
    yy += need;
  }
  if (_hbPage > pages.length - 1) _hbPage = pages.length - 1;
  if (_hbPage < 0) _hbPage = 0;

  // 三、画这一页（翻页那 160ms：正文淡入 + 顺方向滑入；页脚不参与，免得按钮跟着抖）
  const hbPa = _hbPageAt ? Math.max(0, Math.min(1, (Date.now() - _hbPageAt) / HB_PAGE_MS)) : 1;
  const hbPe = 1 - Math.pow(1 - hbPa, 2);
  const hbPdx = (1 - hbPe) * _hbPageBy * HB_PAGE_SLIDE;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.globalAlpha = 0.25 + 0.75 * hbPe;
  if (hbPdx) ctx.translate(hbPdx, 0);
  let y = bodyTop;
  for (const it of pages[_hbPage]) {
    if (it.g != null) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(232,196,106,0.92)';
      ctx.font = '600 11.5px sans-serif';
      ctx.fillText(it.g, innerX, y + 13);
      // 这一组有未读（行右缘会画金点）才补说明；全读过时一行不画（不出现「金点在哪儿」的悬空图例）
      if (unseenGroups[it.g]) {
        const titleW = ctx.measureText(it.g).width;
        ctx.font = '10.5px sans-serif';
        const legW = ctx.measureText(HB_UNSEEN_HINT).width;
        if (titleW + 10 + legW <= innerW) {
          ctx.textAlign = 'right';
          ctx.fillStyle = 'rgba(154,165,184,0.85)';
          ctx.fillText(HB_UNSEEN_HINT, innerX + innerW, y + 13);
          _hbLegend = { g: it.g, text: HB_UNSEEN_HINT, x: innerX + innerW - legW, y: y + 4, w: legW, h: 18 };
        }
      }
      y += HB_GROUP_H;
      continue;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    _roundRect(ctx, innerX, y, innerW, it.hh, 8);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#cfd6e2';
    for (let i = 0; i < it.lines.length; i++) ctx.fillText(it.lines[i], innerX + 9, y + 7 + i * HB_LINE_H);
    // 没读过的（H5 `.unseen`）在右缘点一颗金点：画布没有下划线小样式，但「哪条是新的」得看得见
    if (it.unseen) {
      ctx.fillStyle = 'rgba(232,196,106,0.9)';
      ctx.beginPath();
      ctx.arc(innerX + innerW - 9, y + it.hh / 2, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    _hbRows.push({ kind: 'item', key: it.key, l: it.lines, x: innerX, y, w: innerW, h: it.hh });
    y += it.hh + 6;
  }
  ctx.restore();

  // 四、页脚（只在装不下时出现）：翻到头那一侧画灰、不登记热区（不给假按钮）
  if (pages.length > 1) {
    const fy = bodyBottom - HB_FOOT_H + 2;
    const btnW = 64;
    const pager = (label, cx2, enabled, d) => {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '12.5px sans-serif';
      ctx.fillStyle = enabled ? 'rgba(232,196,106,0.95)' : 'rgba(154,165,184,0.32)';
      ctx.fillText(label, cx2, fy + 14);
      if (enabled) _hbRows.push({ kind: 'page', d, x: cx2 - btnW / 2, y: fy, w: btnW, h: HB_FOOT_H - 4 });
    };
    pager('‹ 上一页', box.x + 8 + btnW / 2, _hbPage > 0, -1);
    pager('下一页 ›', box.x + box.w - 8 - btnW / 2, _hbPage < pages.length - 1, 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(154,165,184,0.75)';
    ctx.font = '11.5px sans-serif';
    ctx.fillText((_hbPage + 1) + ' / ' + pages.length, box.x + box.w / 2, fy + 14);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  return true;
}

// 重看簿的点击：行 → 派发到那条 `.hb-item`（H5 那边就是「点一条重播」）；页脚 → 翻页。
// 不能走 `routeGenericOverlay`：这一屏在烘焙分支里，`_ovHitboxes` 每帧被清空 ⇒ 它读不到任何行。
function routeHintBook(x, y) {
  for (const r of _hbRows) {
    if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) continue;
    if (r.kind === 'page') {
      const was = _hbPage;
      _hbPage += r.d;
      if (_hbPage !== was) { _hbPageAt = Date.now(); _hbPageBy = r.d; }
      return true;
    }
    const listEl = _ov('hbList');
    const el = listEl && listEl._dynChildren ? listEl._dynChildren.get(r.key) : null;
    if (!el) return false;                       // 派发不通就交给下面的 routeBaked（至少「关闭」还能点）
    try { el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} }); }
    catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
    return true;
  }
  return false;
}

// ---------- 章末回响（锁环三选一）· 自绘（2026-12-15 20:0x）----------
// 这一屏的烘焙底图是拍图时的**空面板**（bake 记 forced:true），旧路落进 paintGenericOverlay：
//   ① 把 `#echoRings` 整格拍平成一段话——三张 <button> 卡连成 4 行文字（「🔑 钥匙之环／立刻获得…」）
//   ② 再把容器里的三颗动态按钮画成三条整宽按钮，压在最下面的「继续上楼」上
// ⇒ 320×568 实拍：三枚候选环先以文字竖列出现一次、下面三条按钮再出现一次，第一条把「继续上楼」盖住。
// H5 的结构（css `.echo-panel/.echo-rings/.echo-ring`）是：标题 / 正文 / 奖励 / 已装列表 /
// 三列并排候选卡（emoji · 金名 · 说明）/ 来路 / 提示 / 可关时一颗主按钮。
// 这里照 H5 的结构自绘；文案与显隐一律读 main.js `openEcho` 写进 DOM 的那一份，不另拟一套。
const ECHO_RING_ID = 'echoRing';
let _echoFrame = null;          // 本帧真画出去的版式（冒烟 `__TM_ECHO__` 据此判「卡横排 / 不叠字」）
// 三张锁环卡的入场（2026-12-16 00:0x · 加练 美术 焦点C）：H5 `.echo-ring` 是 `ringIn 0.42s ease-out backwards`，
// 三张错峰 0 / 0.09s / 0.18s、自下 14px 上浮（`css/style.css` 的 `.echo-ring:nth-child(2|3)`）。
// 画布端 20:2x 自绘时整屏一帧硬切（面板 + 三张卡同帧到位）⇒ 补卡片的错峰淡入 + 上浮。
// 几何（热区 / `__TM_ECHO__` 的 x/y/w/h）仍是最终落点，位移只作用于绘制时的 translate——
// 动画那 0.4 秒内点到的还是那张卡。同批重绘不重置计时（sig＝候选与可关态）。
const ECHO_RING_IN_MS = 420, ECHO_RING_STAG = 90, ECHO_RING_DY = 14;
const _echoIn = { sig: '', at: 0 };

// 从 `#echoRings` 的 innerHTML 拆出候选卡（shim 的动态子节点只带 class/dataset，没有文字）
function parseEchoRings(host) {
  const html = String((host && (host._innerHTML || host.innerHTML)) || '');
  return html.split(/<button/i).slice(1).map((raw) => {
    const pick = (re) => String(((raw.match(re) || [])[1] || '')).trim();
    return {
      id: pick(/data-id="([^"]*)"/),
      emoji: pick(/class="er-emoji"[^>]*>([^<]*)/),
      name: pick(/class="er-name"[^>]*>([^<]*)/),
      desc: pick(/class="er-desc"[^>]*>([^<]*)/),
    };
  }).filter((r) => r.id && r.name);
}

// 已装锁环块（章 2 起）：`<span class="eo-kicker">已装 2 枚</span>` + 每枚一行 `<b>名</b> <i>· 说明</i>`
function parseEchoOwned(host) {
  if (!host || host.hidden) return null;
  const html = String(host._innerHTML || host.innerHTML || '');
  if (!html.trim()) return null;
  const strip = (s2) => String(s2 || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const head = strip(((html.match(/class="eo-kicker"[^>]*>([\s\S]*?)<\/span>/) || [])[1] || ''));
  const rows = html.split(/class="eo-row"/).slice(1).map((raw) => {
    const name = strip(((raw.match(/<b[^>]*>([\s\S]*?)<\/b>/) || [])[1] || ''));
    const desc = strip(((raw.match(/<i[^>]*>([\s\S]*?)<\/i>/) || [])[1] || '')).replace(/^·\s*/, '');
    return { name, desc };
  }).filter((r) => r.name);
  return { head, rows };
}

// main.js 的 renderRich 把 `**强调**` 建成 <strong> 子节点；按字符偏移把 wrapText 折出来的行
// 切回富文本段（只认 bold，不重写一套折行——折行仍只此一份）。
function echoRichSegs(el) {
  const out = [];
  for (const c of (el && el.children) || []) {
    const t = String((c && c.textContent) || '');
    if (t) out.push({ t, b: String((c && c.tagName) || '').toUpperCase() === 'STRONG' });
  }
  if (!out.length) {
    const t = String((el && el.textContent) || '');
    if (t) out.push({ t, b: false });
  }
  return out;
}
function drawEchoRichLine(ctx, segs, start, len, cx, y, baseFont, boldFont, baseColor, boldColor) {
  const chunks = [];
  let pos = 0, total = 0;
  for (const sg of segs) {
    const a = Math.max(start, pos), b = Math.min(start + len, pos + sg.t.length);
    if (b > a) {
      const t = sg.t.slice(a - pos, b - pos);
      ctx.font = sg.b ? boldFont : baseFont;
      const tw = ctx.measureText(t).width;
      chunks.push({ t, b: sg.b, w: tw });
      total += tw;
    }
    pos += sg.t.length;
  }
  let x = cx - total / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const c of chunks) {
    ctx.font = c.b ? boldFont : baseFont;
    ctx.fillStyle = c.b ? boldColor : baseColor;
    ctx.fillText(c.t, x, y);
    x += c.w;
  }
}

function paintEchoSelf(ctx, w, h) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = 'rgba(4,6,10,0.92)';
  ctx.fillRect(0, 0, w, h);
  _ovHitboxes = [];
  _echoFrame = { cards: [], close: null };

  const kicker = String(elemText(_ov('echoKicker'), '') || '').trim();
  const line = String(elemText(_ov('echoLine'), '') || '').trim();
  const rewardEl = _ov('echoReward');
  const reward = String(elemText(rewardEl, '') || '').trim();
  const rewardMuted = !!(rewardEl && rewardEl.classList && rewardEl.classList.contains('muted'));
  const owned = parseEchoOwned(_ov('echoOwned'));
  const cards = parseEchoRings(_ov('echoRings'));
  const from = String(elemText(_ov('echoFrom'), '') || '').trim();
  const hintEl = _ov('echoHint');
  const hint = String(elemText(hintEl, '') || '').trim();
  const closeEl = _ov('echoClose');
  const closable = !!(closeEl && !closeEl.hidden);
  const nowE = Date.now();
  // 这一批候选卡 / 可关态的首次绘制时刻：同屏重绘沿用，换了一批卡或换屏重开才重新计时
  const echoSig = cards.map((r) => r.id).join(',') + '|' + (closable ? 1 : 0) + '|' + kicker;
  if (echoSig !== _echoIn.sig) { _echoIn.sig = echoSig; _echoIn.at = nowE; }
  const ringAnim = [];

  const padX = 12;
  const panelW = Math.min(430, w - padX * 2);
  const px = (w - panelW) / 2;
  const narrow = w <= 340;
  const inPadX = narrow ? 12 : 16;
  const innerX = px + inPadX;
  const innerW = panelW - inPadX * 2;
  const cx = px + panelW / 2;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // ---- 一、量：逐段折行 / 算高（先量后画：面板高度才刚好吃住内容，不会排出面板） ----
  const kickH = kicker ? 20 : 0;
  ctx.font = '12px sans-serif';
  const lineLines = line ? wrapText(ctx, line, innerW, 4) : [];
  const lineBlock = lineLines.length ? lineLines.length * 19 + 8 : 0;

  ctx.font = '600 12.5px sans-serif';
  const rewardLines = reward ? wrapText(ctx, reward, innerW, 3) : [];
  const rewardBlock = rewardLines.length ? rewardLines.length * 18 + 10 : 0;

  // 已装列表：每行「名（金）＋ · 说明（灰）」，说明按名后面的剩余宽折行（挂头缩进）
  const fTag = 11;
  const owPadX = 10;
  const owW = innerW - owPadX * 2;
  let ownedHead = '';
  const ownedRows = [];
  if (owned) {
    ownedHead = owned.head;
    for (const r of owned.rows) {
      ctx.font = '600 11px sans-serif';
      const nmW = ctx.measureText(r.name + ' ').width;
      ctx.font = fTag + 'px sans-serif';
      const dLines = wrapText(ctx, '· ' + r.desc, Math.max(30, owW - nmW), 3);
      ownedRows.push({ name: r.name, nmW, dLines, h: Math.max(16, dLines.length * 16) });
    }
  }
  const ownedBoxH = owned && (ownedHead || ownedRows.length)
    ? 8 + (ownedHead ? 15 : 0) + ownedRows.reduce((s2, r) => s2 + r.h + 2, 0) + 4 : 0;
  const ownedBlock = ownedBoxH ? ownedBoxH + 10 : 0;

  // 候选环：三列并排（H5 `.echo-rings` flex 横排、等宽），列宽随屏宽现算
  const n = cards.length;
  const gap = narrow ? 6 : 9;
  const colW = n ? (innerW - gap * (n - 1)) / n : 0;
  const cardPadX = narrow ? 5 : 7;
  const fEmoji = 22;
  const fName = 11.5, fDesc = 10.5;
  const cardInnerW = Math.max(24, colW - cardPadX * 2);
  const cardItems = cards.map((r) => {
    ctx.font = '600 ' + fName + 'px sans-serif';
    const nameLines = wrapText(ctx, r.name, cardInnerW, 2);
    ctx.font = fDesc + 'px sans-serif';
    const descLines = wrapText(ctx, r.desc, cardInnerW, 4);
    return Object.assign({}, r, { nameLines, descLines });
  });
  const cardBodyH = cardItems.reduce((m, r) => Math.max(m,
    24 + 2 + r.nameLines.length * 15 + (r.descLines.length ? 3 + r.descLines.length * 15 : 0)), 0);
  const cardH = cardBodyH ? 10 + cardBodyH + 10 : 0;
  const cardsBlock = n ? cardH + 4 : 0;

  ctx.font = fTag + 'px sans-serif';
  const fromLines = from ? wrapText(ctx, from, innerW, 3) : [];
  const fromBlock = fromLines.length ? fromLines.length * 16 + 6 : 0;

  const hintSegs = echoRichSegs(hintEl);
  ctx.font = fTag + 'px sans-serif';
  const hintLines = hint ? wrapText(ctx, hint, innerW, 3) : [];
  // 到上限补过「…」（wrapText 的截断记号）⇒ 行字合起来比原文短：此时按纯文本画，不用富文本切片
  const hintTrunc = hintLines.length > 0 && hintLines.join('').length !== hint.length;
  const hintBlock = hintLines.length ? 6 + hintLines.length * 16 + 4 : 0;

  const closeH = closable ? 40 : 0;
  const contentH = (kicker ? kickH + 6 : 0) + lineBlock + rewardBlock + ownedBlock + cardsBlock
    + fromBlock + hintBlock + (closable ? 12 + closeH : 0);
  const inTop = narrow ? 18 : 22, inBot = narrow ? 16 : 20;
  const panelH = contentH + inTop + inBot;
  const panelTop = Math.max(4, Math.round((h - panelH) / 2));

  // ---- 二、画 ----
  ctx.fillStyle = 'rgba(14,17,24,0.97)';
  _roundRect(ctx, px, panelTop, panelW, panelH, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.26)';
  ctx.lineWidth = 1;
  _roundRect(ctx, px + 0.5, panelTop + 0.5, panelW - 1, panelH - 1, 16); ctx.stroke();

  let y = panelTop + inTop;
  if (kicker) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8c46a';
    ctx.font = '700 15px sans-serif';
    ctx.fillText(kicker, cx, y + 15);
    y += kickH + 6;
  }
  if (lineLines.length) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#b9bfcc';
    ctx.font = '12px sans-serif';
    for (const ln of lineLines) { ctx.fillText(ln, cx, y + 13); y += 19; }
    y += 8;
  }
  if (rewardLines.length) {
    ctx.textAlign = 'center';
    ctx.fillStyle = rewardMuted ? '#9aa5b8' : '#e8c46a';
    ctx.font = '600 12.5px sans-serif';
    for (const ln of rewardLines) { ctx.fillText(ln, cx, y + 13); y += 18; }
    y += 10;
  }
  if (ownedBlock) {
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    _roundRect(ctx, innerX, y, innerW, ownedBoxH, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.14)';
    _roundRect(ctx, innerX + 0.5, y + 0.5, innerW - 1, ownedBoxH - 1, 10); ctx.stroke();
    let oy = y + 8;
    ctx.textAlign = 'left';
    if (ownedHead) {
      ctx.fillStyle = '#8b93a5';
      ctx.font = '10.5px sans-serif';
      ctx.fillText(ownedHead, innerX + owPadX, oy + 11);
      oy += 15;
    }
    for (const r of ownedRows) {
      ctx.font = '600 11px sans-serif';
      ctx.fillStyle = '#e8c46a';
      ctx.fillText(r.name, innerX + owPadX, oy + 12);
      ctx.font = fTag + 'px sans-serif';
      ctx.fillStyle = '#9aa5b8';
      for (let i = 0; i < r.dLines.length; i++) {
        ctx.fillText(r.dLines[i], i === 0 ? innerX + owPadX + r.nmW : innerX + owPadX, oy + 12 + i * 16);
      }
      oy += r.h + 2;
    }
    y += ownedBoxH + 10;
  }
  if (n) {
    const top = y;
    for (let i = 0; i < n; i++) {
      const r = cardItems[i];
      const x = innerX + i * (colW + gap);
      const kRing = Math.max(0, Math.min(1, (nowE - _echoIn.at - i * ECHO_RING_STAG) / ECHO_RING_IN_MS));
      const eRing = 1 - Math.pow(1 - kRing, 3);
      ringAnim.push(Number(eRing.toFixed(4)));
      ctx.save();
      ctx.globalAlpha = eRing;
      ctx.translate(0, (1 - eRing) * ECHO_RING_DY);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      _roundRect(ctx, x, top, colW, cardH, 12); ctx.fill();
      ctx.strokeStyle = 'rgba(232,196,106,0.30)';
      _roundRect(ctx, x + 0.5, top + 0.5, colW - 1, cardH - 1, 12); ctx.stroke();

      const mx = x + colW / 2;
      let cy = top + 10;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ffe6b8';
      ctx.font = fEmoji + 'px sans-serif';
      ctx.fillText(r.emoji || '◈', mx, cy + 19);
      cy += 24 + 2;
      ctx.fillStyle = '#e8c46a';
      ctx.font = '600 ' + fName + 'px sans-serif';
      for (const ln of r.nameLines) { ctx.fillText(ln, mx, cy + 11); cy += 15; }
      cy += 3;
      ctx.fillStyle = '#9aa5b8';
      ctx.font = fDesc + 'px sans-serif';
      for (const ln of r.descLines) { ctx.fillText(ln, mx, cy + 11); cy += 15; }
      ctx.restore();

      _ovHitboxes.push({ id: ECHO_RING_ID, ringId: r.id, x, y: top, w: colW, h: cardH, label: r.name });
      _echoFrame.cards.push({
        id: r.id, emoji: r.emoji, name: r.name, desc: r.desc,
        nameShown: r.nameLines, descShown: r.descLines,
        x, y: top, w: colW, h: cardH,
      });
    }
    y += cardH + 4;
  }
  if (fromLines.length) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8b93a5';
    ctx.font = fTag + 'px sans-serif';
    for (const ln of fromLines) { ctx.fillText(ln, cx, y + 12); y += 16; }
    y += 6;
  }
  if (hintLines.length) {
    y += 6;
    const baseF = fTag + 'px sans-serif', boldF = '600 ' + fTag + 'px sans-serif';
    if (hintSegs.length > 1 && !hintTrunc) {
      let off = 0;
      for (const ln of hintLines) {
        drawEchoRichLine(ctx, hintSegs, off, ln.length, cx, y + 12, baseF, boldF, '#9aa5b8', '#ffe6b8');
        off += ln.length;
        y += 16;
      }
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9aa5b8';
      ctx.font = baseF;
      for (const ln of hintLines) { ctx.fillText(ln, cx, y + 12); y += 16; }
    }
    y += 4;
  }
  if (closable) {
    y += 12;
    const bw2 = Math.max(150, Math.min(180, innerW - 20));
    const bx2 = cx - bw2 / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    _roundRect(ctx, bx2, y, bw2, 40, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.42)';
    _roundRect(ctx, bx2 + 0.5, y + 0.5, bw2 - 1, 39, 11); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe6b8';
    ctx.font = '600 13px sans-serif';
    const lbl = String(elemText(closeEl, '') || '').trim() || '继续上楼';
    ctx.fillText(lbl, cx, y + 25);
    _ovHitboxes.push({ id: 'echoClose', x: bx2, y, w: bw2, h: 40, label: lbl });
    _echoFrame.close = { x: bx2, y, w: bw2, h: 40, label: lbl };
    y += 40;
  }

  Object.assign(_echoFrame, {
    kicker, line, reward, rewardMuted, from, hint, closable, cardsN: n, ringAnim,
    panel: { x: px, y: panelTop, w: panelW, h: panelH },
    contentBottom: y, contentTop: panelTop + inTop,
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}
globalThis.__TM_ECHO__ = () => (_echoFrame ? JSON.parse(JSON.stringify(_echoFrame)) : null);

// 通用浮层的点击：先按钮热区，再「点任意处」，最后返回 false 交给别的路由
// 为烘焙屏登记可点热区：自测/fuzz 要能像玩家一样点到「关闭」这类按钮
function _collectBakedHitboxes(b) {
  _ovHitboxes = [];
  for (const r of (b && b.rects) || []) {
    if (!r || !r.id) continue;
    const el = _ov(r.id);
    if (!_elClickable(el)) continue;
    _ovHitboxes.push({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h });
  }
}

// 榜面板页脚「复制」（2026-12-13 09:1x）：小游戏里没有 DOM 选择（shim 的 `navigator.clipboard` 是 null），
// H5 那条 `copyText()` 在真机上会走到「请手动复制」的退路上——而画布上根本没有可选中的文字。
// 所以真机走 wx 剪贴板（微信自己弹「内容已复制」），拿不到 API 才退回派发 `#btnCopyCode`
// ——「占位符不许复制」这种判据只留在 main.js 那一份里，这里不重复判断第三遍。
function copyBoardCode() {
  const code = String(textOf('myCode') || '').trim();
  if (!code || code.indexOf('——') === 0) return false;
  try {
    if (typeof wx !== 'undefined' && typeof wx.setClipboardData === 'function') {
      wx.setClipboardData({ data: code });
      return true;
    }
  } catch (e) { globalThis.__TM_ERR__ = 'copy code: ' + String((e && e.message) || e); }
  const el = _ov('btnCopyCode');
  if (el) {
    try { el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} }); } catch (e) {}
    return true;
  }
  return false;
}

// 榜页脚「贴朋友的码」（2026-12-16 12:0x 加练 社交）：H5 榜面板底部有贴码输入框 + 贴码按钮，
// 微信画布端此前没有入口——朋友在 APK/网页端复制出来的是**一串码**（不是转发卡片），
// 微信里收到这串字的人没有地方贴，社交闭环在微信端就是单行道。
// 画布没有可输入的框 ⇒ 读系统剪贴板（wx.getClipboardData），把字交给 `__tm.pasteCode`
// （与 H5 贴码同一个入口：解码/查重/判定句/进榜回执全在 main.js 那一份，这里不重判）。
// 摘码（链接里带 `?rival=`、聊天里带前后话）走 `View.extractRivalCode`，与 H5 贴码同一份。
// 失败/空剪贴板用 `__tm.warn` 说清下一步（画布提示条）。
function pasteBoardCode() {
  const tm = (shim.window && shim.window.__tm) || g.__tm;
  if (!tm || typeof tm.pasteCode !== 'function') return false;
  const say = (msg) => { try { if (typeof tm.warn === 'function') tm.warn(msg, null, 'info'); } catch (e) {} };
  const feed = (raw) => {
    try {
      const V = (shim.window && shim.window.View) || g.View;
      const t = String(raw == null ? '' : raw).trim();
      const code = V && typeof V.extractRivalCode === 'function' ? V.extractRivalCode(t) : t;
      if (!code) { say('剪贴板是空的——先把朋友发来的挑战码复制下来，再点这里'); return; }
      tm.pasteCode(code);
    } catch (e) { globalThis.__TM_ERR__ = 'paste code: ' + String((e && e.message) || e); }
  };
  try {
    if (typeof wx !== 'undefined' && typeof wx.getClipboardData === 'function') {
      wx.getClipboardData({
        success: (res) => feed(res && res.data),
        fail: () => say('读不到剪贴板——先把朋友发来的挑战码复制下来，再点这里'),
      });
      return true;
    }
  } catch (e) { globalThis.__TM_ERR__ = 'paste code: ' + String((e && e.message) || e); }
  say('这个微信版本读不了剪贴板');
  return true;
}

// 榜页脚「落款」（2026-12-15 18:0x 加练 社交）：画布没有可输入的 DOM 框 ⇒ 弹微信原生键盘
// （wx.showKeyboard）。回调只注册一次（连点不叠监听）；字一律交 __tm.setMyName（与 H5 同一写口，
// 本文件不另洗字/不另码）；confirm 与 complete 都接同一个幂等写口；没键盘 API 就提示一句实话。
let _kbHooked = false;
function openBoardName() {
  const tm = (shim.window && shim.window.__tm) || g.__tm;
  if (!tm || typeof tm.setMyName !== 'function') return false;
  if (typeof wx === 'undefined' || typeof wx.showKeyboard !== 'function') {
    try { if (typeof tm.warn === 'function') tm.warn('这个微信版本打不开键盘', null, 'info'); } catch (e) {}
    return false;
  }
  const cur = typeof tm.myName === 'function' ? String(tm.myName() || '') : '';
  try {
    if (!_kbHooked) {
      _kbHooked = true;
      const onDone = (res) => {
        try {
          tm.setMyName(res && res.value != null ? res.value : '');
        } catch (e) { globalThis.__TM_ERR__ = 'name: ' + String((e && e.message) || e); }
      };
      if (typeof wx.onKeyboardConfirm === 'function') wx.onKeyboardConfirm(onDone);
      if (typeof wx.onKeyboardComplete === 'function') wx.onKeyboardComplete(onDone);
    }
    wx.showKeyboard({
      defaultValue: cur, maxLength: 8, multiple: false, confirmHold: false, confirmType: 'done',
      fail: () => { try { if (typeof tm.warn === 'function') tm.warn('键盘没打开，再点一下落款', null, 'info'); } catch (e) {} },
    });
    return true;
  } catch (e) {
    globalThis.__TM_ERR__ = 'name kb: ' + String((e && e.message) || e);
    return false;
  }
}

function routeGenericOverlay(x, y, cur) {
  // 立绘大图：任意点击关闭（与 H5 一致）。以前先匹配热区，点到图片本身就没反应 ⇒ 关不掉。
  if (cur === 'portraitOverlay') {
    const el = _ov('portraitOverlay');
    if (el) { try { el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} }); } catch (e) {} }
    return true;
  }
  for (const hb of _ovHitboxes) {
    if (x < hb.x || x > hb.x + hb.w || y < hb.y || y > hb.y + hb.h) continue;
    // 榜页签（2026-12-15 06:0x）：点页签 → main.js 那次 `boardFilter=…; openBoard()`，不在画布另判一次档位。
    if (hb.boardTab) {
      const tmT2 = (shim.window && shim.window.__tm) || g.__tm;
      if (tmT2 && typeof tmT2.boardTab === 'function') { tmT2.boardTab(hb.boardTab); return true; }
      return false;
    }
    // 榜行整行可点念「这一行怎么读」（2026-12-15 06:0x）：与 H5 tapTip 同一句文案（行上的
    // data-tip 转述进画布热区），画布不另写一句；走 __tm.warn 那条已有提示条通道。
    if (hb.tip) {
      const tmW = (shim.window && shim.window.__tm) || g.__tm;
      if (tmW && typeof tmW.warn === 'function') { tmW.warn(hb.tip, null, 'info'); return true; }
      return false;
    }
    // 借一把力（aid）的选项：热区是自己排的，按下直接调 main.js 的 pickAid（同玩家点 DOM 按钮一条路）
    if (hb.aidId) {
      const tmA = (shim.window && shim.window.__tm) || g.__tm;
      if (tmA && tmA.pickAid) { tmA.pickAid(hb.aidId); return true; }
      return false;
    }
    // 章末回响的候选环（2026-12-15 20:0x）：自绘热区，直接调 main.js 的 chooseRing——与 H5
    // 点 `.echo-ring` 同一个入口（shim 的动态节点派发不到 main.js 绑监听的那批实例上）。
    if (hb.ringId) {
      const tmR = (shim.window && shim.window.__tm) || g.__tm;
      if (tmR && typeof tmR.chooseRing === 'function') { tmR.chooseRing(hb.ringId); return true; }
      return false;
    }
    // 榜页脚「复制」：没有对应 DOM 元素可派发，直接走剪贴板（见 copyBoardCode）
    if (hb.copyCode) { return copyBoardCode(); }
    // 榜页脚「贴朋友的码」：读剪贴板 → 交 __tm.pasteCode（见 pasteBoardCode）
    if (hb.pasteCode) { return pasteBoardCode(); }
    // 榜页脚「落款」：弹微信原生键盘（见 openBoardName）
    if (hb.nameEdit) { return openBoardName(); }
    // 对白选项：派发 click 回真按钮（回调＝pickDialogChoice）
    if (hb.dlgChild) {
      try { hb.dlgChild.dispatch('click', { target: hb.dlgChild, preventDefault() {}, stopPropagation() {} }); } catch (e) {}
      return true;
    }
    // 测试版 · 跳层（2026-12-16 08:0x）：自绘楼层热区，直接调 main.js 的 devJump
    // （与 H5 点 `.dev-floor` 同一份实现：引擎 devJump + 收屏 + 环境切换 + 日志）。
    if (hb.devFi != null) {
      const tmD = (shim.window && shim.window.__tm) || g.__tm;
      if (tmD && typeof tmD.devJump === 'function') { tmD.devJump(hb.devFi); return true; }
      return false;
    }
    if (hb.dyn) {
      const tm = (shim.window && shim.window.__tm) || g.__tm;
      if (hb.id2 && tm && tm.chooseAltar) { tm.chooseAltar(hb.id2); return true; }
      if (hb.evIdx != null && tm && tm.chooseEvent) { tm.chooseEvent(hb.evIdx); return true; }
      const dyn = hb.container && hb.container._dynChildren;
      const el = dyn ? dyn.get(hb.dyn) : null;
      if (el) { el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} }); return true; }
      return false;
    }
    const el = _ov(hb.id);
    if (el) { el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} }); return true; }
  }
  if (ANYTAP[cur]) {
    const el = _ov(cur);
    if (el) { el.dispatch('click', { target: el, preventDefault() {}, stopPropagation() {} }); return true; }
  }
  return false;
}

let _towerHitboxes = [];
let _vowHitboxes = [];
// 立誓页纵向滚动（2026-12-16 22:0x 加练 游戏性 焦点B）：H5 `.vow-stage` 有 `max-height:92dvh; overflow-y:auto`，
// 320×568 上从「不立誓」到「换一座塔」排到 734px ⇒ 画布版没有滚动，后两张助力誓约（贪婪/无名）与
// 「换一座塔」整块落在屏外：玩家在这一屏既选不到那两条、也换不了塔。手势照烘焙屏同一口径（上推＝向下滚）。
// `_vowContentH` 由 paintVowScreen 每帧现量（末卡底加回滚动量），`__TM_VOW_SCROLL__` 给冒烟读数。
let _vowScrollY = 0, _vowContentH = 0, _vowDrag = null;
globalThis.__TM_VOW_SCROLL__ = () => ({ sy: _vowScrollY, contentH: _vowContentH, h: shim.gameScreen().h, drag: !!_vowDrag });
function _roundRect(c, x, y, w2, h2, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w2, y, x + w2, y + h2, r);
  c.arcTo(x + w2, y + h2, x, y + h2, r);
  c.arcTo(x, y + h2, x, y, r);
  c.arcTo(x, y, x + w2, y, r);
  c.closePath();
}
function paintFatal(e) {
  try {
    realCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
    realCtx.fillStyle = '#07090f';
    realCtx.fillRect(0, 0, shim.gameScreen().w, shim.gameScreen().h);
    realCtx.fillStyle = '#ff6a6a';
    realCtx.font = '14px sans-serif';
    realCtx.fillText('启动失败：' + (e && e.message || e), 16, 80);
    realCtx.fillStyle = '#5d6577';
    realCtx.font = '11px sans-serif';
    const lines = String(e && e.stack || '').split('\n').slice(1, 6);
    lines.forEach((ln, i) => realCtx.fillText(String(ln).slice(0, 60), 16, 110 + i * 18));
  } catch (e2) {}
}
paintTitle();

// 统一重绘：标题 / 选塔 / 立誓 三态。点击后立刻调一次（别等 800ms 的 interval，
// 否则点完屏幕会停在上一个状态上）。
function repaintScreens() {
  const W = shim.window;
  const inGame = W.__tm && W.Engine && W.Engine.state && W.Engine.state();
  if (inGame) return;
  if (overlayShown('towerOverlay') || overlayShown('vowOverlay')) paintOverlays();
  else paintTitle();
}

// 只留一个绘制循环（下面的 §3.8 tick）。此前这里还有个 400ms 的 setInterval 也在画，
// 两个循环抢同一块画布 ⇒ 底图异步 load 一慢，封面就会晚一步盖在选塔页上（量具里抓到过）。
// 现在：谁的循环在跑，就由谁决定画什么，顺序不再有竞争。


// ---------- 3.8 开局后：主画布 = 贴棋盘 + 顶栏 HUD + 底部日志 ----------
// Renderer 在离屏 boardCanvas 里画棋盘（尺寸、帧率都由它自己管），这里每帧把它贴到主画布上，
// 再画 canvas 版顶栏/日志。顺序无所谓：哪怕我们比 Renderer 早一帧，看到的也只是上一帧（16ms）。
function gameState() {
  const W = shim.window;
  return (W.__tm && W.Engine && W.Engine.state) ? W.Engine.state() : null;
}

// 顶栏层名 + 进度轨的上一帧读数（2026-12-16 20:0x 焦点B）：smoke/实拍核「层名右缘 < 进度轨起点」。
let _hudName = { text: '', fs: 12, x: 0, right: 0, dotsX: 0, dotsRight: 0, gap: 0, n: 0, now: -1, segW: 0 };
globalThis.__TM_HUDNAME__ = () => _hudName;

// 顶栏层名/进度轨的唯一排版源（画与探针共用同一份 plan）。
// H5 是 flex：层名 12px 全串不缩（nowrap），`.floor-dots` flex:1 被挤短 ⇒ 任何宽度都不重叠。
// 烘焙底图里那排点曾被按「第 1 层 · 门厅」80px 预留宽度拍成静态图 ⇒ 4 字层名（钥房·再）或
// 320 档时层名压到第一颗点上（2026-12-16 20:0x 实拍）。现在 floorDots 不烘进底图（见 wxgame-bake），
// 这里照 H5 同一套规则算：轨道从层名实测右缘 + gap 起、铺到烘焙 rect 右缘；段数/当前段取 Engine 状态
// （与 main.js buildFloorDots / renderRelic 同式：n=tw.floors.length，now=floor−tw.floors[0]）。
function hudFloorPlan(ctx, label, fn, fd, kx, st) {
  const out = { text: label || '', fs: 12, x: fn ? fn.x : 0, right: 0, dotsX: 0, dotsRight: 0, gap: 0, n: 0, now: -1, segW: 0 };
  if (!fn) return out;
  ctx.font = '12px sans-serif';
  const lw = ctx.measureText(out.text).width;
  out.gap = 8 * (kx || 1);                       // H5 .floor-row gap: var(--sp-2)=8px（随烘焙系数缩放）
  out.right = fn.x + lw;
  out.dotsX = out.right + out.gap;
  out.dotsRight = fd ? fd.x + fd.w : out.dotsX;
  if (!fd || out.dotsRight - out.dotsX <= 6 || !st) return out;
  const D2 = (typeof GAME_DATA !== 'undefined') ? GAME_DATA : null;
  const tw = (D2 && D2.towerOf) ? D2.towerOf(st.floor) : null;
  const n = (tw && tw.floors) ? tw.floors.length : 0;
  const now = (tw && tw.floors) ? st.floor - tw.floors[0] : -1;
  if (n > 0 && now >= 0) {
    const gapD = 3;                              // H5 .floor-dots gap:3px（段间固定，不随屏缩）
    const segW = (out.dotsRight - out.dotsX - gapD * (n - 1)) / n;
    if (segW >= 1) { out.n = n; out.now = now; out.segW = segW; out.gapD = gapD; }
  }
  return out;
}

// 顶栏 🏆 塔友榜（2026-12-17 00:0x 加练 社交）：H5 顶栏 #btnBoard 从第 2 局起常驻
// （main.js refreshStartBadges 按 `!isFirstRun()`＝`(Meta.memory.runs||0) > 0` 显隐），
// 而 hudStrip 底图是首局状态拍的——那时 #btnBoard 是 display:none（见 pkg/ui2/screen-hudStrip.jpg
// 只有「试」「⚙」两颗）⇒ 微信端局内（第 2 局起）既看不到榜入口也点不开；H5 局中随时能开榜
// 收码/复制码。判据照 main.js isFirstRun 原式读同一份 Meta，不另判一局。
function hudMetaOn() {
  try {
    // Meta 是 main.js IIFE 里的局部 const，只经 `window.__tm.Meta` 露出（H5 的 window.Meta 没有）
    const M = (shim.window && shim.window.__tm && shim.window.__tm.Meta) || g.Meta;
    return !!((M && M.memory && M.memory.runs) || 0);
  } catch (e) { return false; }
}
// 几何单源（画与热区共用）：尺寸照 H5 `.icon-btn`（12px 字 + padding 8×2 + 1px 边 = 32×24 设计px，
// 拍图 btnDev 26×24 是汉字更窄）；排位照 `.brand-actions` flex gap 4px 贴在「试」左边，
// 随烘焙系数 kx 横向缩放——不在 rects 里另塞一份（重烘时底图状态一变就会重复/错位）。
function hudBoardRect() {
  if (!hudMetaOn()) return null;
  const b = SCREEN_BAKE.hudStrip;
  const rects = (b && b.rects) || [];
  const dev = rects.find((it) => it && it.id === 'btnDev');
  if (!dev) return null;
  const u = (b && b.kx) || 1;
  const w = Math.round(32 * u);
  return { x: Math.round((dev.x - 4 * u - w) * 10) / 10, y: dev.y, w, h: dev.h };
}

// 顶栏图标按压反馈（2026-12-17 02:1x 加练 游戏性 焦点A · 手感回归）：H5 `.icon-btn:active { transform: scale(.94) }`
// 三颗（🏆/试/⚙）此前按下去毫无变化，要等 touchEnd 把浮层画出来才知道点中了。烘焙底图里的「试」「⚙」
// 没法只缩那一块（整条底图是一张图）⇒ 三颗统一压「亮底 + 提亮边线」：底色 .055→.16、边线 .11→.30
// （同 H5 .icon-btn 的色值只提透明度，圆角 8·随 kx）。按住期间逐帧画；松手（touchEnd）即清。
let _hudPress = null;       // { id: 'btnBoard' | 'btnDev' | 'btnCfg', at: 按下时刻 }
let _hudPressDrawn = null;  // 上一帧真画了按压态的那颗 id（探针读它，证明不是只改状态）
const HUD_PRESS_MAX = 1000; // 兜底：touchEnd 丢了也不让高亮粘住
// 三颗图标「看得见的那块」矩形单源：试/⚙ 来自烘焙表 rects，🏆 来自 hudBoardRect
function hudIconRects() {
  const b = SCREEN_BAKE.hudStrip;
  const rects = (b && b.rects) || [];
  const out = [];
  const br = hudBoardRect();
  if (br) out.push({ id: 'btnBoard', x: br.x, y: br.y, w: br.w, h: br.h });
  for (const id of ['btnDev', 'btnCfg']) {
    const r = rects.find((it) => it && it.id === id);
    if (r) out.push({ id, x: r.x, y: r.y, w: r.w, h: r.h });
  }
  return out;
}
// 按下那一刻命中哪颗（与 hudTopTap 同一份 hudTopHits 热区、同一判定顺序：⚙ → 试 → 🏆）
function hudTopHitAt(x, y) {
  for (const hb of hudTopHits()) {
    if (x >= hb.x && x <= hb.x + hb.w && y >= hb.y && y <= hb.y + hb.h) return hb.id;
  }
  return null;
}

// 按在图标上时画的那层亮底（单源）：paintHud 两处调它——底图未就绪的兜底帧、正常帧 🏆 之后。
// 过期（HUD_PRESS_MAX 兜底）自清；本帧真画了就记 _hudPressDrawn＝那颗 id（探针读它）。
function paintHudPress(ctx, b) {
  _hudPressDrawn = null;
  if (!_hudPress) return;
  if (Date.now() - _hudPress.at > HUD_PRESS_MAX) { _hudPress = null; return; }
  const pr = hudIconRects().find((r) => r.id === _hudPress.id);
  if (!pr) return;
  const pu = (b && b.kx) || 1;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  _roundRect(ctx, pr.x, pr.y, pr.w, pr.h, 8 * pu); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1;
  _roundRect(ctx, pr.x + 0.5, pr.y + 0.5, pr.w - 1, pr.h - 1, 8 * pu); ctx.stroke();
  ctx.restore();
  _hudPressDrawn = pr.id;
}

function paintHud(ctx, w, h) {
  const b = SCREEN_BAKE.hudStrip;
  const im = b && b.img ? imgOf(b.img) : null;
  const R = {};
  for (const r of (b && b.rects) || []) R[r.id] = r;
  const mid = (r) => (r ? r.y + r.h / 2 : 0);
  // 层名/轨道的 plan 先算（底图没加载好也记探针读数：smoke 里图片一律加载不了）
  _hudName = hudFloorPlan(ctx, textOf('floorName') || '', R.floorName, R.floorDots, b && b.kx,
    (g.Engine && g.Engine.state && g.Engine.state()) || null);
  // 底图还没加载好：先用纯色挡一下，避免棋盘从顶栏里透出来
  if (!im || !im.width) {
    ctx.fillStyle = '#0b0f16';
    ctx.fillRect(0, 0, w, HUD_H);
    paintHudPress(ctx, b);   // 底图还没加载好也照样有按压反馈（按下那一下不能没回应）
    return;
  }
  ctx.drawImage(im, 0, 0, w, HUD_H);
  ctx.textBaseline = 'middle';

  // 顶栏 🏆（第 2 局起）：样式照 H5 `.icon-btn`（底 rgba(255,255,255,.055) / 线 rgba(255,255,255,.11) /
  // 圆角 8 / 字 #a9b3c7）；热区由 hudTopHits 读同一份 hudBoardRect。
  const br = hudBoardRect();
  if (br) {
    const u = (b && b.kx) || 1;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    _roundRect(ctx, br.x, br.y, br.w, br.h, 8 * u); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.11)'; ctx.lineWidth = 1;
    _roundRect(ctx, br.x + 0.5, br.y + 0.5, br.w - 1, br.h - 1, 8 * u); ctx.stroke();
    ctx.fillStyle = '#a9b3c7';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🏆', br.x + br.w / 2, br.y + br.h / 2 + 0.5);
    ctx.restore();
  }

  // 按压反馈（2026-12-17 02:1x）：画在图标之上；按住期间每帧画，松手后第一帧清态
  paintHudPress(ctx, b);

  // 楼层名（左侧，金色，12px 整串不缩）+ 进度轨（现画，见 hudFloorPlan）
  const fn = R.floorName;
  if (fn) {
    const pl = _hudName;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e8c46a';
    ctx.font = pl.fs + 'px sans-serif';
    ctx.fillText(pl.text, fn.x, mid(fn));
    if (pl.n > 0 && pl.segW > 0) {
      const fd = R.floorDots;
      const cy = fd.y + fd.h / 2;
      for (let i = 0; i < pl.n; i++) {
        const hh = (i === pl.now || (i + 1) % 3 === 0) ? 5 : 3;   // H5 .floor-dots i:nth-child(3n) 略高
        const x = pl.dotsX + i * (pl.segW + pl.gapD);
        _roundRect(ctx, x, cy - hh / 2, pl.segW, hh, 2);           // border-radius: 2px
        if (i === pl.now) {
          ctx.fillStyle = '#e8c46a';                               // var(--gold) + box-shadow 9px rgba(232,196,106,.8)
          ctx.shadowColor = 'rgba(232,196,106,0.8)';
          ctx.shadowBlur = 8;
        } else if (i < pl.now) {
          ctx.fillStyle = 'rgba(185,143,53,0.72)';                 // var(--gold2) #b98f35 @ opacity .72
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.11)';                // var(--line-regular)
        }
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowColor = 'transparent';
      }
    }
  }
  // 状态（头像右侧）
  const hs = R.heroState;
  if (hs) {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(200,208,222,0.85)';
    ctx.font = '11px sans-serif';
    ctx.fillText(textOf('heroState') || '', hs.x, mid(hs));
  }

  // HUD 数值优先读引擎状态：真机上 DOM 文本有时读不到（读空 ⇒ 血条显示 0/1、攻防金全空）。
  // 引擎是唯一真源，DOM 文本只作兜底。
  let stNow = null;
  try { stNow = (g.Engine && g.Engine.state && g.Engine.state()) || null; } catch (e) {}

  // 血量：2026-12-11 取消生命上限后**不画槽**——槽这个形状本身在说「还剩多少 / 最多多少」。
  // 只报当前血量（与 H5 的 .hptext 同色同字号）；低血靠数字转亮红，不靠一条永远填不满的横条。
  const hp = R.hpBar;
  if (hp) {
    // H5 的 #hpText 现在只报当前血量（没有分母），#statHp 只是给脚本读的隐藏数字
    const hpTxt = String(textOf('hpText') || '');
    const mm2 = /(\d+)\s*\/\s*(\d+)/.exec(hpTxt);
    const cur = stNow ? (stNow.hp | 0) : (mm2 ? Number(mm2[1]) : (Number(textOf('statHp') || 0) || 0));
    // 2026-12-12 17:0x：分母跟 H5 同源（Engine.hpRef = 本局峰值）——maxHp 换塔会缩回起始值，
    // 按它算比例恒 >0.3 ⇒ 数字永远是那档淡红，「低血转亮红」等于没有。
    const max = Math.max(1, stNow
      ? ((g.Engine && g.Engine.hpRef) ? g.Engine.hpRef() : (stNow.maxHp | 0))
      : (mm2 ? Number(mm2[2]) : cur || 1));
    const ratio = Math.max(0, Math.min(1, cur / max));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lowShare = (typeof GAME_DATA !== 'undefined' && GAME_DATA.hpLowShare) ? GAME_DATA.hpLowShare : 0.3;
    ctx.fillStyle = ratio > lowShare ? '#ff9b9b' : '#ff5a5a';
    ctx.font = '10px sans-serif';
    ctx.fillText(String(cur), hp.x + hp.w / 2, hp.y + hp.h / 2 + 0.5);
  }

  // 四个数值 + 两把钥匙：都按拍下来的矩形居中补
  const stVal = (id) => {
    if (stNow) {
      if (id === 'statAtk') return String(stNow.atk);
      if (id === 'statDef') return String(stNow.def);
      if (id === 'statGold') return String(stNow.gold);
      if (id === 'statLv') return 'Lv.' + (stNow.level || 1);
      if (id === 'keyY') return String((stNow.keys && stNow.keys.y) || 0);
      if (id === 'keyR') return String((stNow.keys && stNow.keys.r) || 0);
    }
    return String(textOf(id) || '');
  };
  const stats = [
    ['statAtk', '#f0c088'], ['statDef', '#a8bdd8'], ['statGold', '#e8c46a'], ['statLv', '#c9b6e0'],
    ['keyY', '#e8c46a'], ['keyR', '#e06a6a'],
  ];
  ctx.textAlign = 'center';
  for (const [id, color] of stats) {
    const r = R[id];
    if (!r) continue;
    const t = stVal(id);
    if (!t) continue;
    ctx.fillStyle = color;
    ctx.font = id === 'statLv' ? '10.5px sans-serif' : '12.5px sans-serif';
    // 矩形只有数字那么宽（<b> 本身），往两边各撑开一点，避免贴着卡片边
    const cx = r.x + r.w / 2 + (id === 'statLv' ? 4 : 2);
    ctx.fillText(t, cx, mid(r));
  }
  ctx.textAlign = 'left';
}

// ---------- 顶栏五枚徽记（2026-12-13 16:0x）----------
// H5 的 `#pipRow` 是 DOM：🛡 格挡剩几次 / 🧭 本层还剩几件 / 🗡️ 本层还剩几只怪 /
// 🎯 战意还差几只 / 💀 塔顶的账。小游戏顶栏是烘焙图 + 手画数字 ⇒ **这五颗从来没画过**，
// 而其中三颗是遗物的唯一报酬（罗盘之环 / 窥探之环 / 明镜之环给的就是这几个数）——
// 微信里买了这三件的人花的是真金，收益一格都看不见。这是「两端分叉只有人眼能发现」里最贵的一类。
//
// 这里不另算一份：**文本、显隐、含义全读 H5 那五颗**（`textContent` / `hidden` / `title`），
// 与 `#myCode` / `#myCodeLabel` 同一条路子。两份判据迟早只有一份被修，这颗按钮的语义在 main.js 里。
const PIP_IDS = ['blockPip', 'compassPip', 'scopePip', 'zealPip', 'finalPip'];
const _pipRow = { x: 0, y: 0, w: 0, h: 0, on: false };
const _pipTip = { text: '', until: 0 };

function pipItems() {
  const out = [];
  for (const id of PIP_IDS) {
    const el = _ov(id);
    if (!el) continue;
    // main.js 给 🛡 用的是 `style.display`（没有盾时整颗不存在），其余四颗用 `hidden`
    if (el.hidden === true || (el.style && el.style.display === 'none')) continue;
    const t = String(el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    // H5 用 `.used`（格挡用光）把徽记压暗：这里照同一个类名走，不自己判 left<=0
    const used = !!(el.classList && el.classList.contains && el.classList.contains('used'));
    out.push({ id, text: t, used, title: String(el.title || '').trim() });
  }
  return out;
}
globalThis.__TM_PIPS__ = () => ({ items: pipItems(), row: _pipRow });
// 探针：按坐标点一下徽记行（量具要知道「点了会不会出那句解释」；真机上就是 pipTap 那条路）
globalThis.__TM_PIPTAP__ = (x, y) => ({ hit: pipTap(x, y), tip: _pipTip.text, until: _pipTip.until });

function paintPips(ctx, w) {
  _pipRow.on = false;
  const all = pipItems();
  if (!all.length) return;
  // 浮层/战斗面板开着时不画：H5 里这些浮层压住顶栏，画布上顶栏是常驻的，
  // 不挡就会出现在商店面板上方（分层错了）
  try { if (anyOverlayShown() || _battleOpen()) return; } catch (e) { return; }
  const gap = 9;
  // 位置：**底栏**，紧挨「我认输，重来！」左侧。顶栏不是没地方，是没缝：paintHud 画数字用的是
  // 烘焙图里的原始坐标（没按 HUD_H 缩放），统计行 85–101 / 钥匙行 114–129 两行占满，
  // 五颗挤进缝里会贴着「红 0」读成「0 🛡」（320 档实拍三轮才认这件事）。
  // 底栏那条只有两颗条件按钮（认输恒在右、借用只在卡关时出现在左），中间这段是空的。
  const bb = layoutBox();
  const g2 = shim.gameScreen();
  const btnW = _giveBtn.w || GIVE_BTN_W;
  // 卡关时底栏左边会冒出「看广告 · 借力」（104 宽）——那颗优先，徽记退回顶栏那条缝。
  // 用上一帧的 `_aidBtn.on`：它就在同一帧末尾由 paintStuckAid 置位，差 16ms 看不出来，
  // 比自己再算一遍「这层借过没有」只剩一份判据。
  const aidOn = !!_aidBtn.on;
  const rightEdge = aidOn ? (w - 16) : (bb.x + bb.w - 8 - btnW - 10);
  const y = aidOn ? Math.max(HUD_H - 29, 20) : (g2.h - FOOT_H + Math.round(FOOT_H / 2));
  const leftMin = aidOn ? Math.round(w * 0.33) : 16;
  const maxW = Math.max(60, rightEdge - leftMin);
  // 放不下时砍哪颗：决战 > 格挡 > 战意 > 罗盘 > 明镜（前三颗是「决定这一场怎么打」的）
  const PRI = { finalPip: 5, blockPip: 4, zealPip: 3, compassPip: 2, scopePip: 1 };
  const items = all.slice();
  const widthAt = (list, fs2) => {
    ctx.font = fs2 + 'px sans-serif';
    return list.reduce((a, it) => a + ctx.measureText(it.text).width, 0) + gap * (list.length - 1);
  };
  let fs = 11;
  while (fs > 9 && widthAt(items, fs) > maxW) fs -= 0.5;
  let dropped = 0;
  // 砍掉的不是「悄悄消失」：行尾补一个 `+N`，点一下那行会把每颗的含义全念出来。
  // 注意 tail 只在真砍了之后才算宽度——否则一颗没砍也会为「+1」预留位置、白砍一颗。
  const wTail = () => (dropped ? gap + ctx.measureText('+' + dropped).width : 0);
  while (items.length > 1 && widthAt(items, fs) + wTail() > maxW) {
    let wi = 0;
    items.forEach((it, i) => { if ((PRI[it.id] || 0) < (PRI[items[wi].id] || 0)) wi = i; });
    items.splice(wi, 1);
    dropped++;
  }
  const tail = dropped ? '+' + dropped : '';
  const tw = widthAt(items, fs) + (tail ? gap + ctx.measureText(tail).width : 0);
  const x0 = rightEdge - tw;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let x = x0;
  for (const it of items) {
    ctx.font = fs + 'px sans-serif';
    ctx.fillStyle = it.used ? 'rgba(154,162,178,0.55)' : 'rgba(226,214,178,0.92)';
    ctx.fillText(it.text, x, y);
    x += ctx.measureText(it.text).width + gap;
  }
  if (tail) {
    ctx.font = fs + 'px sans-serif';
    ctx.fillStyle = 'rgba(154,162,178,0.75)';
    ctx.fillText(tail, x, y);
  }
  _pipRow.x = x0 - 6; _pipRow.y = y - 11; _pipRow.w = tw + 12; _pipRow.h = 22; _pipRow.on = true;
}

// 点徽记念含义（H5 每颗都绑了 click → warn 一行）。那句解释只有一份，在 H5 的 `title` 上，
// 这里只把它抄出来画成两行——不在这里另写「🛡2 是什么意思」。
function paintPipTip(ctx, w, h) {
  if (!_pipTip.text || Date.now() > _pipTip.until) return;
  const maxW = Math.min(360, w - 28);
  ctx.font = '11.5px sans-serif';
  // 五行上限：五颗徽记的解释全念一遍可能上百字（320 档一行约 26 字），压到三行会静默吞掉
  // 后半句——那正是 15:0x 修过的「到上限补 … 然后什么都不说」。到顶由 `wrapText` 补「…」。
  // 2026-12-14 15:0x：这里原是第四份内联折行，一并并进单源（顺带补上避头尾）。
  const lines = wrapText(ctx, _pipTip.text, maxW - 24, 5);
  const lh = 16;
  const ph = Math.max(30, lines.length * lh + 16);
  // 贴着底栏放（H5 的提示条就在底栏上方那条）：压在棋盘顶上会盖住玩家正要看的那几行
  const py = Math.max(HUD_H + 4, h - FOOT_H - ph - 8);
  const px = (w - Math.min(w - 16, maxW)) / 2;
  const pw = Math.min(w - 16, maxW);
  ctx.save();
  ctx.fillStyle = 'rgba(12,15,22,0.94)';
  _roundRect(ctx, px, py, pw, ph, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.4)';
  ctx.lineWidth = 1;
  _roundRect(ctx, px + 0.5, py + 0.5, pw - 1, ph - 1, 10); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e6e9f0';
  ctx.font = '11.5px sans-serif';
  lines.forEach((t, i) => ctx.fillText(t, px + 12, py + 8 + lh / 2 + i * lh));
  ctx.restore();
}

function pipTap(x, y) {
  if (!_pipRow.on) return false;
  if (x < _pipRow.x || x > _pipRow.x + _pipRow.w) return false;
  if (y < _pipRow.y || y > _pipRow.y + _pipRow.h) return false;
  const say = pipItems().map((it) => it.title).filter(Boolean).join('　');
  if (!say) return false;
  _pipTip.text = say;
  _pipTip.until = Date.now() + 4500;
  return true;
}

// ---------- 战备罗盘开关（2026-12-16 07:0x 加练 游戏性）----------
// H5 的 `#autoPrep` 是舞台右上那颗开关：买了秤上的战备罗盘（relic_tactic）才出现，
// 开着＝撞怪自动挑最省血的打法，关掉＝白打。画布端此前 `autoPrep` 零命中 ⇒ 微信里
// 花 16 金买了罗盘零可见变化、也关不掉（买完那句「右侧开关已开着」在画布上是假话）。
// 判据不另写：显隐/文案/开没开全读 H5 的 `#autoPrep` / `#autoPrepName` / `#autoPrepState`
// （`syncAutoPrep` 唯一写口），点一下派发 H5 `#autoPrepBtn` 的 click——toggle/音效/震动/
// 顶栏提示条（「自动战备已开/已关」）全走 main.js 那一条，画布不重写一句。
// 位置：烘焙顶栏右下空区（钥匙行右边；H5 的 relics/rings/pips 在这块，画布端它们不画在顶栏），
// 常驻、不挡棋盘，也不进提示条/卡关条/成就卡那摞留白。
const AN_PW = 112, AN_PH = 27, AN_Y = 108, AN_RIGHT = 12, AN_SW_W = 24, AN_SW_H = 13;
const _apRow = { x: 0, y: 0, w: 0, h: 0, on: false, stateOn: false, state: '', name: '' };
globalThis.__TM_AUTOPREP__ = () => Object.assign({}, _apRow);

function apModel() {
  const box = _ov('autoPrep');
  // 显隐只认 syncAutoPrep 写下的 hidden：它只在持有战备罗盘时置 false（不在这里再判一次
  // flags.relic_tactic——两份判据迟早只有一份被改）。shim 元素默认 hidden=false，
  // 所以还要求同一函数写下的状态字非空，避免没跑过 syncAutoPrep 时空壳冒出来。
  if (!box || box.hidden !== false) return null;
  const state = textOf('autoPrepState').replace(/\s+/g, ' ').trim();
  if (!state) return null;
  const name = textOf('autoPrepName').replace(/\s+/g, ' ').trim() || '战备罗盘';
  let on = false;
  try { on = !!(box.classList && box.classList.contains('on')); } catch (e) { on = false; }
  return { on, state, name };
}

function paintAutoPrep(ctx, w) {
  _apRow.on = false; _apRow.stateOn = false; _apRow.state = ''; _apRow.name = '';
  const m = apModel();
  if (!m) return;
  const px = w - AN_RIGHT - AN_PW, py = AN_Y, pw = AN_PW, ph = AN_PH;
  const r = ph / 2;
  ctx.save();
  // 胶囊底 + 描边：照 H5 #autoPrepBtn / #autoPrep.on（开＝金边，关＝暗边）
  ctx.fillStyle = 'rgba(16,21,32,0.94)';
  _roundRect(ctx, px, py, pw, ph, r); ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = m.on ? 'rgba(232,196,106,0.34)' : 'rgba(255,255,255,0.11)';
  _roundRect(ctx, px + 0.5, py + 0.5, pw - 1, ph - 1, r); ctx.stroke();

  // 右侧开关槽（照 H5 .ap-switch：30×17 等比收到 24×13；圆点开→右、关→左）
  const sx = px + pw - 8 - AN_SW_W, sy = py + (ph - AN_SW_H) / 2;
  ctx.fillStyle = m.on ? 'rgba(232,196,106,0.26)' : '#262d3a';
  _roundRect(ctx, sx, sy, AN_SW_W, AN_SW_H, AN_SW_H / 2); ctx.fill();
  ctx.strokeStyle = m.on ? 'rgba(232,196,106,0.34)' : 'rgba(255,255,255,0.16)';
  _roundRect(ctx, sx + 0.5, sy + 0.5, AN_SW_W - 1, AN_SW_H - 1, (AN_SW_H - 1) / 2); ctx.stroke();
  const kd = AN_SW_H - 4;
  ctx.fillStyle = m.on ? '#e8c46a' : '#8b93a5';
  ctx.beginPath();
  ctx.arc(sx + (m.on ? AN_SW_W - 2 - kd / 2 : 2 + kd / 2), sy + AN_SW_H / 2, kd / 2, 0, Math.PI * 2);
  ctx.fill();

  // 左侧两行字（H5 .ap-text：名字在上、状态在下），超宽截断，绝不压到开关上
  const maxTW = sx - 6 - (px + 8);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const fit = (t, font) => {
    ctx.font = font;
    if (ctx.measureText(t).width <= maxTW) return t;
    let cut = t;
    while (cut.length > 1 && ctx.measureText(cut + '…').width > maxTW) cut = cut.slice(0, -1);
    return cut + '…';
  };
  ctx.fillStyle = m.on ? '#e8c46a' : '#9aa3b5';
  ctx.fillText(fit(m.name, '600 9.5px sans-serif'), px + 8, py + 8.5);
  ctx.fillStyle = m.on ? '#e6c983' : '#767e90';
  ctx.fillText(fit(m.state, '8.5px sans-serif'), px + 8, py + 19);

  ctx.restore();
  // 命中区外扩 4px（触屏，同 H5 #autoPrepBtn::after 的撑法）；探针读的是这块矩形
  _apRow.x = px - 4; _apRow.y = py - 4; _apRow.w = pw + 8; _apRow.h = ph + 8;
  _apRow.on = true; _apRow.stateOn = m.on; _apRow.state = m.state; _apRow.name = m.name;
}

function apTap(x, y) {
  if (!_apRow.on) return false;
  if (x < _apRow.x || x > _apRow.x + _apRow.w) return false;
  if (y < _apRow.y || y > _apRow.y + _apRow.h) return false;
  try {
    const btn = _ov('autoPrepBtn');
    if (btn && btn.click) btn.click();
  } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
  return true;
}
// 探针：点一下开关（量具要知道「点了会不会真切」；真机就是 apTap 那条路）
globalThis.__TM_APPTAP__ = (x, y) => ({ hit: apTap(x, y), on: _apRow.on, stateOn: _apRow.stateOn, state: _apRow.state });

// ---------- 顶栏图标：🏆 / 试 / ⚙（试、⚙ 2026-12-16 08:0x；🏆 2026-12-17 00:0x）----------
// 烘焙在 hudStrip 里的「试」「⚙」此前没有热区 ⇒ 微信局内点它们毫无反应：打不开设置
// （重看提示 / 图鉴 / 连续寻路都在设置里），也进不去测试版跳层。热区来自
// hudStrip.rects 的 btnDev / btnCfg（已进烘焙表，随 BAKE_SCALE 换算到当前屏）；
// 命中派发 H5 同名按钮 click —— openCfg / openDev / openBoard 仍只有 main.js 那一条。
// 🏆 不在底图里（首局拍图时 H5 把它藏了）⇒ 现画 + 同一份 hudBoardRect 出热区，见上方注释。
// 命中区照 H5 `.icon-btn::after` 撑法：左右 ±3、上下 ±12。⚙ 先判（与 H5 后面的按钮盖在前面一致）。
function hudTopHits() {
  const b = SCREEN_BAKE.hudStrip;
  const rects = (b && b.rects) || [];
  const out = [];
  for (const id of ['btnCfg', 'btnDev']) {
    const r = rects.find((it) => it && it.id === id);
    if (!r) continue;
    out.push({ id, x: r.x - 3, y: r.y - 12, w: r.w + 6, h: r.h + 24 });
  }
  // 🏆 塔友榜（2026-12-17 00:0x）：第 2 局起才有（同 H5 #btnBoard 显隐）；排在最左、不压「试」
  // 横向外扩 3px 后与「试」的热区原本会叠 2px（gap 4）⇒ 右缘收到「试」热区左缘，不串点。
  const brd = hudBoardRect();
  if (brd) {
    const devHit = out.find((h) => h.id === 'btnDev');
    const hx = brd.x - 3;
    const hw = (devHit ? devHit.x : brd.x + brd.w) - hx;
    out.push({ id: 'btnBoard', x: hx, y: brd.y - 12, w: hw, h: brd.h + 24 });
  }
  return out;
}
function hudTopTap(x, y) {
  for (const hb of hudTopHits()) {
    if (x < hb.x || x > hb.x + hb.w || y < hb.y || y > hb.y + hb.h) continue;
    try {
      const btn = _ov(hb.id);
      if (btn && btn.click) btn.click();
    } catch (e) { globalThis.__TM_ERR__ = String((e && e.stack) || e); }
    return true;
  }
  return false;
}
// 探针：本帧热区（随屏幕换算）+ 按坐标点一下（冒烟走同一条 touchEnd 路由，不绕开它）
globalThis.__TM_HUDTOP__ = () => hudTopHits().map((hb) => Object.assign({}, hb));
globalThis.__TM_HUDTAP__ = (x, y) => hudTopTap(x, y);
// 探针：按压态（id＝当下按着哪颗，drawn＝上一帧 paintHud 真画了哪颗，max＝兜底上限）
globalThis.__TM_HUDPRESS__ = () => ({ id: _hudPress ? _hudPress.id : null, drawn: _hudPressDrawn, max: HUD_PRESS_MAX });

// ---------- 测试版 · 跳层（2026-12-16 08:0x）----------
// H5 的 #devOverlay 是四座塔 46 层的跳层面板（openDev 把 <button class="dev-floor" data-f>
// 写进 #devBody）。画布此前走通用浮层：devBody 拍平成一行数字墙、46 个楼层被 dynButtons
// 砍到 24 个、关闭键挤在中间（390 实拍）。这里按 H5 的网格自绘：四组「塔名 · 层数」
// + 楼层号按钮网格 + 当前层金框；数据只读 H5 写下的 innerHTML（唯一来源，不另排一份地图）。
// 点一层调 __tm.devJump（main.js 的 devJumpTo 单一份：引擎 devJump + 收屏 + 环境切换 + 日志）。
function parseDevGroups() {
  const html = String(((_ov('devBody') || {}).innerHTML) || '');
  const out = [];
  const blockRe = /<div class="dev-tower"><div class="dev-tower-head"><span class="dev-tower-name">([\s\S]*?)<\/span><span class="dev-tower-meta">([\s\S]*?)<\/span><\/div><div class="dev-floors">([\s\S]*?)<\/div><\/div>/g;
  let m;
  while ((m = blockRe.exec(html)) && out.length < 8) {
    const floors = [];
    const btnRe = /<button class="dev-floor( now)?" data-f="(\d+)">([^<]*)<\/button>/g;
    let b;
    while ((b = btnRe.exec(m[3])) && floors.length < 64) {
      floors.push({ fi: Number(b[2]), now: !!b[1], label: String(b[3] || '').replace(/\s+/g, ' ').trim() });
    }
    out.push({ name: String(m[1] || '').replace(/\s+/g, ' ').trim(), meta: String(m[2] || '').replace(/\s+/g, ' ').trim(), floors });
  }
  return out;
}
let _devFrame = null;
globalThis.__TM_DEV__ = () => (_devFrame ? JSON.parse(JSON.stringify(_devFrame)) : null);
function paintDevSelf(ctx, w, h) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = 'rgba(6,8,12,0.94)';
  ctx.fillRect(0, 0, w, h);
  _ovHitboxes = [];
  const groups = parseDevGroups();
  const compact = h < 640;
  const pad = 14, pw = w - pad * 2;
  const top = compact ? 14 : 22, bottom = h - (compact ? 14 : 22);
  ctx.fillStyle = 'rgba(16,19,26,0.98)';
  _roundRect(ctx, pad, top, pw, bottom - top, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.22)';
  ctx.lineWidth = 1;
  _roundRect(ctx, pad + 0.5, top + 0.5, pw - 1, bottom - top - 1, 16); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '700 16px sans-serif';
  ctx.fillText('测试版 · 跳层', w / 2, top + (compact ? 26 : 30));
  ctx.fillStyle = 'rgba(200,210,225,0.6)';
  ctx.font = '11px sans-serif';
  ctx.fillText('点任意一层直接过去', w / 2, top + (compact ? 42 : 48));

  const innerX = pad + 14, innerW = pw - 28;
  const btnH = compact ? 22 : 24, rowGap = compact ? 3 : 4;
  const headH = compact ? 16 : 18, groupGap = compact ? 6 : 8;
  const gap = 5;
  let cols = Math.floor((innerW + gap) / 50);
  cols = Math.max(4, Math.min(8, cols));
  const cellW = (innerW - gap * (cols - 1)) / cols;
  const closeH = compact ? 36 : 40;
  const closeY = bottom - closeH - (compact ? 10 : 12);
  const limit = closeY - 6;
  let y = top + (compact ? 56 : 62);
  let floorsShown = 0, curFi = -1;
  for (const g of groups) {
    if (y + headH > limit) break;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e6e9f2';
    ctx.font = '700 12.5px sans-serif';
    ctx.fillText(g.name, innerX, y + 12);
    const nw = ctx.measureText(g.name).width;
    ctx.fillStyle = '#8b93a5';
    ctx.font = '10px sans-serif';
    ctx.fillText(g.meta, innerX + nw + 8, y + 12);
    y += headH;
    for (let i = 0; i < g.floors.length; i += cols) {
      if (y + btnH > limit) break;
      const row = g.floors.slice(i, i + cols);
      for (let j = 0; j < row.length; j++) {
        const f = row[j];
        const x = innerX + j * (cellW + gap);
        ctx.fillStyle = f.now ? 'rgba(232,196,106,0.16)' : 'rgba(255,255,255,0.045)';
        _roundRect(ctx, x, y, cellW, btnH, 7); ctx.fill();
        ctx.strokeStyle = f.now ? 'rgba(232,196,106,0.85)' : 'rgba(232,196,106,0.2)';
        _roundRect(ctx, x + 0.5, y + 0.5, cellW - 1, btnH - 1, 7); ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillStyle = f.now ? '#ffe6b8' : '#b9bfcc';
        ctx.font = '11px sans-serif';
        ctx.fillText(f.label, x + cellW / 2, y + btnH / 2 + 4);
        _ovHitboxes.push({ devFi: f.fi, x, y, w: cellW, h: btnH });
        floorsShown++;
        if (f.now) curFi = f.fi;
      }
      y += btnH;
      if (i + cols < g.floors.length) y += rowGap;
    }
    y += groupGap;
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(232,196,106,0.16)';
  _roundRect(ctx, innerX, closeY, innerW, closeH, 11); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.45)';
  _roundRect(ctx, innerX + 0.5, closeY + 0.5, innerW - 1, closeH - 1, 11); ctx.stroke();
  ctx.fillStyle = '#ffe6b8';
  ctx.font = '600 14px sans-serif';
  ctx.fillText('关闭', w / 2, closeY + closeH / 2 + 5);
  _ovHitboxes.push({ id: 'devClose', x: innerX, y: closeY, w: innerW, h: closeH });
  ctx.textAlign = 'left';
  _devFrame = {
    panel: { x: pad, y: top, w: pw, h: bottom - top },
    groups: groups.length, floors: floorsShown, curFi,
    close: { x: innerX, y: closeY, w: innerW, h: closeH },
    hits: _ovHitboxes.map((hb) => ({ fi: hb.devFi != null ? hb.devFi : null, id: hb.id || '', x: hb.x, y: hb.y, w: hb.w, h: hb.h })),
  };
}

// 棋盘在主画布上的真实矩形（CSS 像素）。触摸要按它换算格子，否则点哪儿都偏。
let _boardRect = { left: 0, top: 0, w: 0, h: 0 };
function boardRect() { return _boardRect; }

// 「棋盘上沿还装得下一块高 h 的浮层吗」——提示条（paintWarnPill）与成就卡（paintToast）共用这一条判据。
// 2026-12-14 09:0x：原先两个函数各写一份一模一样的 `const fitsTop`（一个用 bh、一个用 bh0），
// 03:0x 修让位顺序时只改了其中一处 ⇒ 390 档两块卡同位、成就卡整个盖住卡关条 2.4 秒。
// 高度是参数，判据只有一处：谁要量自己的块，就把自己的高度传进来。
function fitsAboveBoard(yy, h) {
  const br = _boardRect;
  return !(br && br.h > 0) || yy + h <= br.top - 2;
}

function ctx2Panel(x, y, w, h) {
  realCtx.save();
  realCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
  realCtx.fillStyle = 'rgba(9,11,17,0.92)';
  _roundRect(realCtx, x, y, w, h, 12);
  realCtx.fill();
  realCtx.restore();
}

// 真机看不到 console：把「第一条例外」直接画在屏幕最上方，用户截图就能定位。
// 只在有错时出现，正常游玩完全看不见。
function paintErrorBadge(ctx, w) {
  if (!g.__TM_ERR__) return;
  const msg = String(g.__TM_ERR__).split('\n')[0].slice(0, 68);
  ctx.fillStyle = 'rgba(120,20,20,0.92)';
  ctx.fillRect(0, 0, w, 16);
  ctx.fillStyle = '#ffd9d9';
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(msg, 4, 8);
  ctx.textAlign = 'left';
}

// ---------- 提示条（2026-12-13 22:0x 自检 · 六面之「错误处理」）----------
// H5 的 `#warnPill` 是 DOM + CSS：`position:fixed; top:12px`，红色圆角条，最多三行。画布端
// **一份字都没读它**（`textOf` 的名单里没有 warnPill，探针实测 fillText 一条都没有）⇒ 微信里所有
// warn 全是静默的：「金币不够」「这一堆已经拿过了」「打不过，别硬闯」「存档读不出来」。玩家点买货、
// 点祭坛，屏幕上什么也不发生——正是 P0 定义里的「点了没反应」。
// 这里按 H5 的同一份内容补画（字仍然只有 main.js 那一份，这边不写任何文案）。
// 位置跟 H5 的 top:12px 不同：H5 盖住顶栏，画布顶栏是烘焙图、盖掉的是血/攻/防/金——而「金币不够」
// 那一刻玩家最想看的就是金币。所以落到棋盘上沿（第 1 行基本是墙），HUD 一个数都不遮。
function plainTextOf(el) {
  if (!el) return '';
  const kids = el.children || [];
  if (!kids.length) return String(el._text || '');
  return String(el._text || '') + kids.map(plainTextOf).join('');
}
// 11.5px 正文的行高：提示条 / 卡关条 / 日志三块同一条字线，写三遍迟早有一处跟不上（改字号时只改一处）
const UI_LINE_H = 15;
// ---------- 瞬态浮层的进场过渡（2026-12-15 10:1x · 加练 美术 焦点C）----------
// H5 的 #warnPill / #toast 有 CSS 过渡（提示条 0.26s、成就卡 0.4s）；画布端此前是一帧硬切：
// 点买货/点祭坛弹的「金币不够」、解锁成就时那张卡，都是整块突然出现、到期整块消失。
// 这里补同方向的滑入 + 淡入（ease-out cubic，时长取 H5 同一档再压短，不回弹——H5 的 1.3/1.45
// 回弹放在 0.4s 的卡片上会让人反复读同一行）。落点不在屏幕顶端（在棋盘上下留白里），位移取
// 6/14px 自上落下：提示条常落在棋盘上沿（bb.y+2），而 HUD 下沿到棋盘顶只有 8px——起点不许
// 越进 HUD（390/320 实读 box.y−6=147、bb.y+2=155），所以 6 而不是 12；成就卡从 y0=4 起，
// 14px 起点是屏幕上方两像素之外＝与 H5 一样从顶边滑进来。计时只认 Date.now()（同重看簿翻页 05:0x）；
// 同一句连着几帧不算新进场，收起时清 sig、下一句重新计。探针只多一个 anim（0..1）字段，
// x/y/w/h 仍是最终落点（几何判据不受影响）。
const WARN_IN_MS = 180, WARN_IN_DY = 6;
const TOAST_IN_MS = 240, TOAST_IN_DY = 14;
// 2026-12-15 13:0x（加练 美术 焦点C 收尾）：10:1x 只做了进场，收起仍是一帧抹掉——
// 与 H5 的 #warnPill / #toast 各自 0.26s / 0.4s 过渡（含退场）不对称。这里补 120ms 淡出：
// 短于进场（退场不该比进场还抢戏），只降 globalAlpha、不做位移；收起瞬间锁住上一帧真画出去的那块
// （_warnOut.p / _toastOut.p），on 仍报 false（不挡下一句进场、不骗几何判据），到 0 即清。
const WARN_OUT_MS = 120, TOAST_OUT_MS = 120;
function _appearFrom(st, sig, ms) {
  const now = Date.now();
  if (st.sig !== sig) { st.sig = sig; st.at = now; }
  const k = Math.max(0, Math.min(1, (now - st.at) / ms));
  return 1 - Math.pow(1 - k, 3);
}
// 收起淡出：out.p = 上一帧真画出去的块（shown 帧一直指着它、at=0；第一次发现不在场时起表）
function _fadeOutDraw(out, ms, draw) {
  if (!out.p) return 0;
  if (!out.at) out.at = Date.now();
  const k = 1 - (Date.now() - out.at) / ms;
  if (k <= 0) { out.p = null; out.at = 0; return 0; }
  draw(Math.max(0, k));
  return k;
}
const _warnAnim = { sig: '', at: 0 };
const _toastAnim = { sig: '', at: 0 };
const _warnOut = { p: null, at: 0 };
const _toastOut = { p: null, at: 0 };
let _warnPill = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, place: 'top', anim: 1, out: 0 };
globalThis.__TM_WARN__ = () => ({ on: _warnPill.on, lines: _warnPill.lines.slice(), x: _warnPill.x, y: _warnPill.y, w: _warnPill.w, h: _warnPill.h, place: _warnPill.place, anim: _warnPill.anim, out: _warnPill.out });
// 画一块提示条（进场与收起淡出共用这一份；alpha / dy 由调用方给）
function _drawWarnPill(ctx, w, p, alpha, dy) {
  ctx.save();
  ctx.globalAlpha = alpha;
  if (dy) ctx.translate(0, dy);
  ctx.font = '11.5px sans-serif';
  ctx.fillStyle = p.info ? 'rgba(24,20,12,0.96)' : 'rgba(88,21,25,0.96)';
  _roundRect(ctx, p.x, p.y, p.w, p.h, Math.min(16, p.h / 2)); ctx.fill();
  ctx.strokeStyle = p.info ? 'rgba(232,196,106,0.5)' : 'rgba(255,107,107,0.5)';
  ctx.lineWidth = 1;
  _roundRect(ctx, p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1, Math.min(16, p.h / 2)); ctx.stroke();
  ctx.fillStyle = p.info ? '#e8c46a' : '#ffb3b3';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < p.lines.length; i++) ctx.fillText(p.lines[i], w / 2, p.y + 7 + UI_LINE_H * i + UI_LINE_H / 2);
  ctx.restore();
}
function paintWarnPill(ctx, w) {
  _warnPill = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, place: 'top', anim: 1, out: 0 };
  let pill = null;
  try { pill = _ov('warnPill'); } catch (e) { pill = null; }
  if (!pill) { _warnOut.p = null; return; }
  let on = false;
  try { on = !!(pill.classList && pill.classList.contains('show')); } catch (e) { on = false; }
  const t = on ? plainTextOf(pill).replace(/\s+/g, ' ').trim() : '';
  if (!on || !t) {
    _warnAnim.sig = '';
    _warnPill.out = _fadeOutDraw(_warnOut, WARN_OUT_MS, (k) => _drawWarnPill(ctx, w, _warnOut.p, k, 0));
    return;
  }
  const bb = layoutBox();
  ctx.save();
  ctx.font = '11.5px sans-serif';
  const maxW = Math.min(w - 24, Math.round(bb.w - 24), 420);
  const lines = wrapText(ctx, t, Math.max(80, maxW - 28), 3);
  const lh = UI_LINE_H;
  let tw = 0;
  for (const ln of lines) tw = Math.max(tw, ctx.measureText(ln).width);
  const bw = Math.min(maxW, Math.max(96, Math.ceil(tw) + 28));
  const bh = lines.length * lh + 14;
  const x = (w - bw) / 2;
  // 落点三选一（2026-12-14 02:0x）：①棋盘上沿——原来的家，卡关条不在时才归它；②棋盘下沿——
  // 卡关条占了上沿就挪到这里（它是 1.6 秒的回执，让位比消失好）；③照 H5 盖顶栏——
  // H5 的 `#warnPill` 本来就是 `position:fixed; top:12px` 压着 HUD 的，两处都腾不出来时才回到它。
  // 判 guide 用的是上一帧的读数（它每帧都在，6.5 秒里差一帧无妨）。
  const br = _boardRect;
  const botY = bb.y + bb.h - bh - 2;
  const botFree = !(_stuckBar.on && _stuckBar.place === 'bottom')
    && botY > (br && br.h > 0 ? br.top + br.h + 2 : 0)
    && botY + bh <= (_guideState.on ? _guideState.y - 2 : Infinity);
  let y = bb.y + 2;
  let slot = 'top';
  if (_stuckBar.on && _stuckBar.place === 'board') {
    // 2026-12-17 05:0x：最矮屏卡关条本身压着棋盘首行（紧凑 1 行）——提示条接在它正下方竖排
    // （同「常驻带数字的块先占」顺序），不许把「防御再加 N 就能扛住」盖掉（同屏挤压段量这条）。
    y = _stuckBar.y + _stuckBar.h + 3; slot = 'board';
  } else if (_stuckBar.on && _stuckBar.place === 'top' && fitsAboveBoard(_stuckBar.y + _stuckBar.h + 3, bh)) {
    y = _stuckBar.y + _stuckBar.h + 3; slot = 'belowtop';   // 竖排：紧贴卡关条下面（同屏的第一选择）
  } else if (!(_stuckBar.on && _stuckBar.place === 'top') && fitsAboveBoard(bb.y + 2, bh)) {
    y = bb.y + 2; slot = 'top';
  } else if (!(_stuckBar.on && _stuckBar.place === 'top') && (br.top - bh - 2) >= bb.y - 4) {
    // 差几像素装不下（320 档棋盘上沿只有 30px）：往上挪进顶栏下沿那几像素，也别把金币遮掉
    y = br.top - bh - 2; slot = 'top';
  } else if (botFree) {
    y = botY; slot = 'bottom';
  } else {
    // 2026-12-15 09:0x（320×568 实拍）：卡关条退到下沿（1 行）时下沿也被占、上沿只剩 22px ⇒ 旧兜底
    // `y = 4; slot = 'hud'` 落回顶栏，实拍盖住「TOWERMATES」与页签（血/攻/金就在它下面 30px）。
    // 现在改压棋盘**第一行**（46 层地图实测首行全是墙 `#`，`code-test` 有钉）：它只活 1.6 秒，
    // 压一行永远走不进去的墙 < 压常驻数值 / 压页签 / 把卡关条的「防御再加 N」挤掉。
    // 卡关条若在上沿（更高屏）就接在它下面，绝不与它竖叠。
    y = (_stuckBar.on && _stuckBar.place === 'top') ? (_stuckBar.y + _stuckBar.h + 3) : (bb.y + 2);
    slot = 'board';
  }
  // 配色照 H5：普通告警是暗红条 + 粉字，`.info` 是暗金条 + 金字
  let info = false;
  try { info = !!(pill.classList && pill.classList.contains('info')); } catch (e) { info = false; }
  const ek = _appearFrom(_warnAnim, lines.join('|') + '|' + slot, WARN_IN_MS);
  _warnPill = { on: true, lines, x, y, w: bw, h: bh, place: slot, anim: ek };
  _warnPill.info = info;
  _drawWarnPill(ctx, w, _warnPill, 0.25 + 0.75 * ek, ek < 1 ? -(1 - ek) * WARN_IN_DY : 0);
  _warnOut.p = _warnPill;   // shown 帧：退场淡出要用的末帧（收起后 at 才起表）
  _warnOut.at = 0;
  ctx.restore();
}

// 浮层开着时的提示条（2026-12-16 12:0x）：浮层每两帧整屏重画，而提示条只在 paintGameFrame 里画
// ⇒ 浮层里触发的 tm.warn（榜行解读、贴朋友码的回执、落款提示…）在真机上一闪都看不见。
// 这里在 paintOverlays 末尾补画同一份 #warnPill（字仍只有 main.js 一份），落点照 H5 的 top:12px，
// 画在浮层之上；探针 _warnPill 同步更新，冒烟按「不强制重画游戏帧」的真路径断言。
function paintWarnOverOverlay(ctx, w, h) {
  // 入口先复位探针态（2026-12-17 17:0x）：缺元素提前 return 时不留上一帧的 on:true。
  _warnPill = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, place: 'top', anim: 1, out: 0 };
  let pill = null;
  try { pill = _ov('warnPill'); } catch (e) { pill = null; }
  if (!pill) return;
  let on = false;
  try { on = !!(pill.classList && pill.classList.contains('show')); } catch (e) { on = false; }
  const t = on ? plainTextOf(pill).replace(/\s+/g, ' ').trim() : '';
  if (!on || !t) return;
  ctx.save();
  ctx.font = '11.5px sans-serif';
  const maxW = Math.min(w - 24, 420);
  const lines = wrapText(ctx, t, Math.max(80, maxW - 28), 3);
  const lh = UI_LINE_H;
  let tw = 0;
  for (const ln of lines) tw = Math.max(tw, ctx.measureText(ln).width);
  const bw = Math.min(maxW, Math.max(96, Math.ceil(tw) + 28));
  const bh = lines.length * lh + 14;
  const x = (w - bw) / 2;
  const y = 12;
  let info = false;
  try { info = !!(pill.classList && pill.classList.contains('info')); } catch (e) { info = false; }
  const ek = _appearFrom(_warnAnim, lines.join('|') + '|overlay', WARN_IN_MS);
  _warnPill = { on: true, lines, x, y, w: bw, h: bh, place: 'overlay', anim: ek, info };
  _drawWarnPill(ctx, w, _warnPill, 0.25 + 0.75 * ek, ek < 1 ? -(1 - ek) * WARN_IN_DY : 0);
  ctx.restore();
}


// ---------- 卡关条（2026-12-14 00:0x）----------
// H5 的 `#stuckBar` 是 DOM+CSS：打不过的那一刻挂在顶栏里一直不撤，写着
// 「掌柜 · 这一战预计掉 148 血，你只有 96 · 防御再加 4 就能扛住」，点条子听掌柜把办法说完。
// 画布端此前**一次都没读过它**——22:0x 补的是 `#warnPill`（一闪而过的回执），23:0x 补的是 `#log`
// （流水），这条是第三种：**常驻、带数字、可点**。微信里打到打不过，玩家只看见自己被弹回来，
// 屏幕上没有任何一个数告诉他差多少 ⇒「打不过」变成了「不知道该怎么办」。
// 字仍然只有 main.js 那一份（`renderRich` 写进 #stuckText），这边一个字不写。
// 位置与 warnPill 同一块留白（棋盘上沿，第 1 行基本是墙），两条同时出现时竖排错开——
// 卡关条常驻、提示条闪现，压在一起等于让「金币不够」把「差 4 点防御」盖掉。
let _stuckBar = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, place: 'top', compact: false };
globalThis.__TM_STUCKBAR__ = () => ({ on: _stuckBar.on, lines: _stuckBar.lines.slice(), x: _stuckBar.x, y: _stuckBar.y, w: _stuckBar.w, h: _stuckBar.h, place: _stuckBar.place, compact: !!_stuckBar.compact });
function paintStuckBar(ctx, w) {
  _stuckBar = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, place: 'top', compact: false };
  let bar = null;
  try { bar = _ov('stuckBar'); } catch (e) { bar = null; }
  if (!bar) return;
  // 显隐照 H5 那份：main.js 用 `.hidden = false/true` 开关，别这边自己记一个计时器
  let hidden = false;
  try { hidden = !!bar.hidden; } catch (e) { hidden = false; }
  if (hidden) return;
  let txtEl = null;
  try { txtEl = _ov('stuckText'); } catch (e) { txtEl = null; }
  // 取字只取 #stuckText：条子里还有 ⚠ 图标 / 「借一把力」/「点开看办法 ›」，
  // 整棵子树一起抄会把按钮上的字也读进正文。
  const t = plainTextOf(txtEl || null).replace(/\s+/g, ' ').trim();
  if (!t) return;
  const bb = layoutBox();
  ctx.save();
  ctx.font = '11.5px sans-serif';
  const bw = Math.min(Math.max(200, Math.round(bb.w - 16)), 460);
  const x = bb.x + Math.round((bb.w - bw) / 2);
  const padL = 12, padR = 10;
  // 右边留 46px 给「查看 ›」：H5 那句「点开看办法 ›」在 380 以下是 display:none，
  // 画布这边反过来——没有鼠标悬停，不说一句「能点」玩家不会去点（触屏死句那条账）。
  const hintW = Math.min(46, Math.round(bw * 0.16));
  const lh = UI_LINE_H;
  // 落点由本条**自己先占**（2026-12-14 02:0x）：以前是「提示条在就让到它下面」，而打不过的那一刻
  // warn 与卡关条**必然同时出现**（`resolveBattle` 先 `warn(...)` 再 `showStuck(...)`）——360/320 上
  // 棋盘上沿只剩 30px，让开一条 29px 的提示条之后一行都放不下 ⇒ 卡关条整条不画：玩家最需要
  // 「差 4 点防御」的那一秒，屏幕上没有这个数。现在反过来：常驻 · 带数字 · 可点的这条先占上沿，
  // 提示条（1.6 秒一闪）让位。
  const br0 = _boardRect;
  let y = bb.y + 2;
  let place = 'top';
  let room = (br0 && br0.h > 0) ? Math.max(0, br0.top - y - 2) : (lh * 2 + 10);
  let maxLines = room >= lh * 2 + 10 ? 2 : (room >= lh + 10 ? 1 : 0);
  // 上沿一行都放不下（超矮屏）：退到棋盘下沿那块留白；日志在 paintLogLines 里按 place 让位
  // 2026-12-16 19:0x（加练 游戏性 焦点A · 320×568 实拍）：原来下沿按「棋盘下沿 +5 起、到面板底 −3 止」，
  // 只剩 34px < 两行 40px ⇒ 只排得下 1 行，「防御再加 N 就能扛住」整句被「…」切掉——而这就是玩家
  // 打不过时唯一能看到的数。底栏（认输/借力）从 g2.h-FOOT_H 起才占，面板底到它还有 4px 空着：
  // 改成贴棋盘下沿 +1、最多落到底栏上沿之前（bb.y+bb.h-1），两行 40px 正好排下（不压棋盘也不进底栏）。
  if (!maxLines && br0 && br0.h > 0) {
    const botTop = br0.top + br0.h + 1;
    const botRoom = Math.min(bb.y + bb.h - 1, shim.gameScreen().h - FOOT_H - 2) - botTop;
    if (botRoom >= lh + 10) { y = botTop; room = botRoom; place = 'bottom'; maxLines = botRoom >= lh * 2 + 10 ? 2 : 1; }
  }
  // 2026-12-17 05:0x（加练 游戏性 焦点B · 320×480 实测：上沿 2px、下沿 12.5px，两档都排不下一行）：
  // 此前这里直接 return ⇒ 最矮屏打不过那一刻屏幕上**一个数都没有**（最严重的空转）。46 层首行全是墙
  // （code-test 有地图不变量钉着：不可走、无怪、无砖）：把 1 行紧凑款压在棋盘首行（19px ≤ 一格 20px），
  // 首句就是「防御再加 N 就能扛住」；末尾截断带「…」但能做的那一步不会被切掉。行数仍只有 1 行。
  let compact = false;
  if (!maxLines && br0 && br0.h > 0) { compact = true; place = 'board'; y = br0.top; maxLines = 1; }
  if (!maxLines) { ctx.restore(); return; }
  const lines = wrapText(ctx, t, Math.max(80, bw - padL - padR - hintW), maxLines);
  const padY = compact ? 2 : 5;
  const rr = compact ? 4 : 9;
  const bh = lines.length * lh + padY * 2;
  ctx.fillStyle = 'rgba(46,19,21,0.95)';
  _roundRect(ctx, x, y, bw, bh, rr); ctx.fill();
  ctx.strokeStyle = 'rgba(255,138,128,0.34)';
  ctx.lineWidth = 1;
  _roundRect(ctx, x + 0.5, y + 0.5, bw - 1, bh - 1, rr); ctx.stroke();
  // 左侧那道 3px 竖条代替 ⚠：canvas 不认彩色 emoji（📺 会画成一块色），⚠ 在部分机型上是方框
  ctx.fillStyle = '#ff9a8f';
  _roundRect(ctx, x + 5, y + padY - 2, 3, bh - (padY - 2) * 2, 1.5); ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffc4bd';
  for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], x + padL, y + padY + lh * i + lh / 2);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(232,196,106,0.85)';
  ctx.font = '10.5px sans-serif';
  ctx.fillText('查看 ›', x + bw - padR, y + bh / 2 + 0.5);
  ctx.restore();
  _stuckBar = { on: true, lines, x, y, w: bw, h: bh, place, compact };
}

// ---------- 成就解锁卡（2026-12-14 00:0x 第 2 段）----------
// H5 的 `#toast` 是 DOM+CSS：居中浮在顶栏上，「成就解锁 · 3/12 / 初鸣 / 击败第一只怪物」，2.4–3.2 秒。
// 画布端此前**一份字都没读**（同族的第五处：徽记 / 提示条 / 日志 / 卡关条之后）⇒ 成就存在，但微信里
// 解锁的那一刻屏幕上什么都不会发生，玩家看不到任何回报。字仍然只有 main.js 那一份
// （`toastTitle` / `toastName` / `toastDesc` 三块都由它写）。
// 位置：与提示条、卡关条同一块留白（棋盘上沿），三条同时出现时按 warn → 卡关 → 吐司 竖排；
// 留白不够就先减行（先丢描述、再丢名字），宁可少一行也不许压格子。
let _toast = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, anim: 1, out: 0, place: '' };
globalThis.__TM_TOAST__ = () => ({ on: _toast.on, lines: _toast.lines.slice(), x: _toast.x, y: _toast.y, w: _toast.w, h: _toast.h, anim: _toast.anim, out: _toast.out, place: _toast.place || '' });
const TOAST_PADX = 14, TOAST_STARW = 20;
function _drawToast(ctx, p, alpha, dy) {
  ctx.save();
  ctx.globalAlpha = alpha;
  if (dy) ctx.translate(0, dy);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(20,25,36,0.96)';
  _roundRect(ctx, p.x, p.y, p.w, p.h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.45)';
  ctx.lineWidth = 1;
  _roundRect(ctx, p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1, 12); ctx.stroke();
  // 左侧那颗星代替 H5 的 24px emoji：canvas 不认彩色 emoji（会画成一块色），✦ 与余烬同一符号
  ctx.fillStyle = '#e8c46a';
  ctx.font = '13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('✦', p.x + TOAST_PADX + 6, p.y + p.h / 2);
  ctx.textAlign = 'left';
  let cy = p.y + 7;
  for (const r of p.rows) {
    ctx.font = r.f;
    ctx.fillStyle = r.c;
    ctx.fillText(r.t, p.x + TOAST_PADX + TOAST_STARW, cy + r.h / 2);
    cy += r.h;
  }
  ctx.restore();
}
// 成就卡三行（标题 / 名字 / 描述）只读 H5 那三块 DOM；行序与字号同 H5（标题小字金 / 名字 13px 粗 / 描述 11px 灰）。
// 2026-12-16 13:0x：从 paintToast 里抽出来，浮层上的 paintToastOverOverlay 共用这一份（不抄第二份行规格）。
function toastRows() {
  const pick = (id) => { try { return plainTextOf(_ov(id)).replace(/\s+/g, ' ').trim(); } catch (e) { return ''; } };
  const title = pick('toastTitle'), name = pick('toastName'), desc = pick('toastDesc');
  const rows = [];
  if (title) rows.push({ t: title, f: '11px sans-serif', c: '#e8c46a', h: 15 });
  if (name) rows.push({ t: name, f: '700 13px sans-serif', c: '#ffffff', h: 19 });
  if (desc) rows.push({ t: desc, f: '11px sans-serif', c: 'rgba(170,180,196,0.95)', h: 15 });
  return rows;
}
// 成就卡外框尺寸单源（2026-12-17 17:0x 12-16 14:0x 自检留的「卡宽高两份」收口）：paintToast 与
// paintToastOverOverlay 共用这一份，改最小宽/左右内距/星标宽只改这里。
function toastCardBox(ctx, rows, maxW) {
  let tw = 0;
  for (const r of rows) { ctx.font = r.f; tw = Math.max(tw, ctx.measureText(r.t).width); }
  const bw = Math.min(maxW, Math.max(150, Math.ceil(tw) + TOAST_PADX * 2 + TOAST_STARW));
  const bh = rows.reduce((a, r) => a + r.h, 0) + 14;
  return { bw, bh };
}
function paintToast(ctx, w) {
  _toast = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, anim: 1, out: 0, place: '' };
  let el2 = null;
  try { el2 = _ov('toast'); } catch (e) { el2 = null; }
  if (!el2) { _toastOut.p = null; return; }
  let on = false;
  try { on = !!(el2.classList && el2.classList.contains('show')); } catch (e) { on = false; }
  if (!on) {
    _toastAnim.sig = '';
    _toast.out = _fadeOutDraw(_toastOut, TOAST_OUT_MS, (k) => _drawToast(ctx, _toastOut.p, k, 0));
    return;
  }
  const rows = toastRows();
  if (!rows.length) {
    _toastAnim.sig = '';
    _toast.out = _fadeOutDraw(_toastOut, TOAST_OUT_MS, (k) => _drawToast(ctx, _toastOut.p, k, 0));
    return;
  }
  const bb = layoutBox();
  const maxW = Math.min(w - 40, Math.round(bb.w - 32), 420);
  // 与前面两条不同，成就卡**有权盖住顶栏**：H5 那张卡就是 `position:fixed; top:12px`，压的正是 HUD。
  // 它是「解锁的那一刻」的回报，只在屏幕上待 2.4–3.2 秒；而卡关条/提示条是玩家要照着做事的读数，
  // 那两条才必须让开血攻金。这里不做留白减行，只把卡宽按屏宽夹住。
  // 让位顺序（2026-12-14 02:0x）：卡关条 > 提示条 > 成就卡。注释原先写「三条竖排」，代码却只让开了
  // 提示条 ⇒ 卡关条在时两张卡同位（实拍：两块的 y 都是 187，成就卡把它整个盖住 2.4 秒）。
  const box = toastCardBox(ctx, rows, maxW);
  const bh0 = box.bh;
  // 只让「棋盘上方那两块」（top / belowtop）里最低的一条决定 y0——竖排的第三格
  let low = 0;
  if (_stuckBar.on && (_stuckBar.place === 'top' || _stuckBar.place === 'belowtop')) low = Math.max(low, _stuckBar.y + _stuckBar.h + 3);
  if (_warnPill.on && (_warnPill.place === 'top' || _warnPill.place === 'belowtop')) low = Math.max(low, _warnPill.y + _warnPill.h + 3);
  let y0 = 4;
  if (low && fitsAboveBoard(low, bh0)) y0 = low;
  // 提示条不再有「退顶栏」那一档（2026-12-15 09:0x：最后兜底改压棋盘首行墙，y ≥ bb.y+2）⇒
  // 成就卡自己 y0=4 最多 63px 高，与它（≥ bb.y+2）不可能叠，旧的那段避让分支随之删掉。
  if (y0 + bh0 > bb.y + bb.h) return;   // 极窄横屏兜底：装不下就不画，别画半张
  const bw = box.bw;
  const bh = bh0;
  const x = bb.x + Math.round((bb.w - bw) / 2);
  const ek = _appearFrom(_toastAnim, rows.map((r) => r.t).join('|') + '|' + y0, TOAST_IN_MS);
  _toast = { on: true, lines: rows.map((r) => r.t), x, y: y0, w: bw, h: bh, anim: ek };
  _toast.rows = rows;
  _drawToast(ctx, _toast, 0.25 + 0.75 * ek, ek < 1 ? -(1 - ek) * TOAST_IN_DY : 0);
  _toastOut.p = _toast;   // shown 帧：退场淡出要用的末帧（收起后 at 才起表）
  _toastOut.at = 0;
}

// 浮层开着时的成就卡（2026-12-16 13:0x）：与上一条同族——成就卡只在 paintGameFrame 里画，
// 浮层整屏不透明 ⇒ 在浮层里触发的 toast（收下挑战成功 / 解锁成就 …）被盖住，真机看不见。
// 字仍只有 main.js 那一份（三块 DOM 走 toastRows()），落点照 H5 的 top:12px；与浮层提示条
// 同屏时排在它下面（H5 `#warnPill.show ~ #toast.show` 下挪 96px 同义）。进场同 paintToast。
function paintToastOverOverlay(ctx, w, h) {
  // 入口先复位探针态（2026-12-17 17:0x）：缺元素 / 装不下提前 return 时上一帧的 on:true 不残在 __TM_TOAST__ 里。
  _toast = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, anim: 1, out: 0, place: 'overlay' };
  let el2 = null;
  try { el2 = _ov('toast'); } catch (e) { el2 = null; }
  if (!el2) return;
  let on = false;
  try { on = !!(el2.classList && el2.classList.contains('show')); } catch (e) { on = false; }
  const rows = on ? toastRows() : [];
  if (!on || !rows.length) return;
  ctx.save();
  const maxW = Math.min(w - 24, 420);
  const box = toastCardBox(ctx, rows, maxW);
  const bw = box.bw;
  const bh = box.bh;
  let y0 = 12;
  if (_warnPill.on && _warnPill.place === 'overlay') y0 = Math.max(y0, _warnPill.y + _warnPill.h + 6);
  if (y0 + bh > h) { ctx.restore(); return; }
  const x = (w - bw) / 2;
  const ek = _appearFrom(_toastAnim, rows.map((r) => r.t).join('|') + '|overlay', TOAST_IN_MS);
  _toast = { on: true, lines: rows.map((r) => r.t), x, y: y0, w: bw, h: bh, anim: ek, out: 0, place: 'overlay' };
  _toast.rows = rows;
  _drawToast(ctx, _toast, 0.25 + 0.75 * ek, ek < 1 ? -(1 - ek) * TOAST_IN_DY : 0);
  ctx.restore();
}

// ---------- 剧情/教学横幅（#guide，2026-12-14 01:0x）----------
// H5 的 `#guide` 是贴底那颗胶囊（`bottom:12px` + ✦ + 一行字，6.5 秒后淡出），全游戏只有三条走它：
// `walk`「点你想去的格子，会自动寻路过去」/ `pad1`「圆盘只亮一边＝这格只有一条路」/
// `chain`「拦路的怪会一只一只打过去，不想打完按中断行径」。**这三条就是首分钟的核心操作说明**
// （12-13 的注释写着「『怎么走』教学改为底部横幅：它以前是全屏对白」）——画布端一份字都没读
// （同族第六处、也是最后一处：徽记/提示条/日志/卡关条/成就卡之后）⇒ 微信里新玩家从没被告知
// 「点格子人会自己走过去」。字仍然只有 main.js 那一份（`Tips.banner()` 用 renderRich 写进
// #guideText），这边一个字不写。
// 位置：棋盘下沿那块留白的**最下面**（H5 就是贴底）。留白被高图占满时（9×15 的窄屏）它会
// 压到棋盘最下面那一两行——这是有意的取舍：绝不许往下越过 `bb` 底边（那条线以下是底栏，
// 徽记与「认输」的热区在那里，一句话盖住一颗按钮 6.5 秒比压两行格子糟得多）。
let _guideState = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, overBoard: false };
globalThis.__TM_GUIDE__ = () => ({
  on: _guideState.on, lines: _guideState.lines.slice(), x: _guideState.x, y: _guideState.y,
  w: _guideState.w, h: _guideState.h, overBoard: _guideState.overBoard,
});
function paintGuide(ctx, w) {
  _guideState = { on: false, lines: [], x: 0, y: 0, w: 0, h: 0, inFoot: false };
  let el = null;
  try { el = _ov('guide'); } catch (e) { el = null; }
  if (!el) return;
  let on = false;
  try { on = !!(el.classList && el.classList.contains('show')); } catch (e) { on = false; }
  if (!on) return;
  // 浮层/战斗面板开着时不画：H5 的 #guide 在 .overlay(z-index 20) 之下，那几屏里它本来就看不见
  try { if (anyOverlayShown() || _battleOpen()) return; } catch (e) { return; }
  let txtEl = null;
  try { txtEl = _ov('guideText'); } catch (e) { txtEl = null; }
  const t = plainTextOf(txtEl || el).replace(/\s+/g, ' ').trim();
  if (!t) return;
  const bb = layoutBox();
  const br = _boardRect;
  const lh = UI_LINE_H;
  const iconW = 16, padX = 14;
  const maxW = Math.min(w - 24, Math.round(bb.w - 16), 460);
  ctx.save();
  ctx.font = '12px sans-serif';
  const lines = wrapText(ctx, t, Math.max(80, maxW - padX * 2 - iconW), 2);
  let tw = 0;
  for (const ln of lines) tw = Math.max(tw, ctx.measureText(ln).width);
  const bw = Math.min(maxW, Math.max(120, Math.ceil(tw) + padX * 2 + iconW));
  const bh = lines.length * lh + 12;
  const r = Math.min(bh / 2, 18);
  const x = Math.round((w - bw) / 2);
  // 永远贴 bb 底边：底下就是底栏（徽记 + 认输），一句话不许盖到那儿去
  const y = bb.y + bb.h - bh - 2;
  const overBoard = !!(br && br.h > 0 && (br.top + br.h) > y);
  // 配色照 H5：暗底 + 淡青边 + 冷白字，图标是一颗闪着的 ✦（canvas 不认彩色 emoji，✦ 同一符号）
  ctx.fillStyle = 'rgba(10,14,22,0.95)';
  _roundRect(ctx, x, y, bw, bh, r); ctx.fill();
  ctx.strokeStyle = 'rgba(159,216,255,0.28)';
  ctx.lineWidth = 1;
  _roundRect(ctx, x + 0.5, y + 0.5, bw - 1, bh - 1, r); ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fd8ff';
  ctx.font = '11px sans-serif';
  ctx.fillText('✦', x + padX, y + bh / 2);
  ctx.fillStyle = '#cfe6ff';
  ctx.font = '12px sans-serif';
  for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], x + padX + iconW, y + 6 + lh * i + lh / 2);
  ctx.restore();
  _guideState = { on: true, lines, x, y, w: bw, h: bh, overBoard };
}

// ---------- 日志（2026-12-13 23:0x）----------
// H5 的 `#log` 在底栏（`flex:1; height:92px`，最多 7 行，最新一行满对比度、上面几行 0.42）。
// 画布端**一份字都没读它**：进层层文案（41–45 那五句是 21:0x 专门写的）、拾取回执、战斗行
// 在微信里全都不存在。22:0x 修的 `#warnPill` 是同一族的上一例（点买货没反应），这一处更宽：
// 内容写进 DOM 就再没有人接手。字仍然只有 main.js 那一份，这边一个字不写。
// 位置与 H5 不同：H5 的底栏给日志留了 92px，画布的底栏只有 52px（徽记 + 认输），
// 而棋盘在舞台里居中——13 行图上下会留出大片留白。所以落到**棋盘下沿与底栏之间**，
// 一行都不盖格子；留白不足（更高的图 / 更窄的屏）就按可用高度减行，宁可少一行也不压棋盘。
let _logState = { on: false, lines: [], rows: [], x: 0, y: 0, w: 0, h: 0 };
globalThis.__TM_LOG__ = () => ({ on: _logState.on, lines: _logState.lines.slice(), rows: _logState.rows.map((r) => ({ t: r.t, y: r.y, newest: r.newest })), x: _logState.x, y: _logState.y, w: _logState.w, h: _logState.h });
function paintLogLines(ctx, w) {
  _logState = { on: false, lines: [], rows: [], x: 0, y: 0, w: 0, h: 0 };
  const br = _boardRect;
  if (!br || !(br.h > 0)) return;
  // 浮层/战斗面板开着时不画：H5 的 #log 在 .overlay(z-index 20) 之下，那几屏里它本来就看不见
  try { if (anyOverlayShown() || _battleOpen()) return; } catch (e) { return; }
  let logEl = null;
  try { logEl = _ov('log'); } catch (e) { return; }
  const kids = (logEl && logEl.children) || [];
  if (!kids.length) return;
  // 只取最近 3 条：H5 摆 7 行，画布这块地方放不下 7 行——最新那条才是玩家刚才做的事
  const items = [];
  for (const k of kids.slice(-3)) {
    const t = plainTextOf(k).replace(/\s+/g, ' ').trim();
    if (!t) continue;
    let cls = '';
    try { cls = String(k.className || (k.classList ? k.classList.toString() : '')); } catch (e) { cls = ''; }
    items.push({ t, cls });
  }
  if (!items.length) return;
  const bb = layoutBox();
  ctx.save();
  ctx.font = '11.5px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const maxW = Math.max(120, Math.min(w - 32, Math.round(bb.w - 28), 520));
  const lh = UI_LINE_H;
  // 教学横幅（#guide）压着棋盘下沿留白的最下面 ⇒ 日志往上让，别让 6.5 秒的那句教学
  // 把「刚捡到什么」盖掉
  // 棋盘下沿这块留白按「谁先占」排序（2026-12-14 02:0x）：教学横幅贴 bb 底、卡关条/提示条
  // 被挤到这儿时也在这一条带上——日志是流水，永远最后拿剩下的那几行。
  let bottomLimit = _guideState.on ? _guideState.y - 4 : (bb.y + bb.h - 6);
  if (_warnPill.on && _warnPill.place === 'bottom') bottomLimit = Math.min(bottomLimit, _warnPill.y - 3);
  if (_stuckBar.on && _stuckBar.place === 'bottom') bottomLimit = Math.min(bottomLimit, _stuckBar.y - 3);
  const room = bottomLimit - (br.top + br.h + 6);
  // 一行都放不下就不画（以前 max(1) 会硬塞一行，越界时把棋盘最下一行盖掉）
  const slots = Math.floor(room / lh);
  if (slots <= 0) { ctx.restore(); return; }
  // 先按留白定行数预算、再折行（2026-12-15 08:0x 两处实拍缺陷）：
  // ①原实现每条约 2 行折好、再用 n 从尾巴切——最新的长条折出 2 行而留白只够 1 行时，
  //   带「…」的第 2 行被切掉，玩家读到「…发亮—」半句还看不出被截过（静默截断又回来了）；
  // ②同一条的两行也被画反：390 实拍「头，回头的人都没上来」排在「这一层的风里…」上面。
  // 现在最新那条先吃预算（最多 3 行，封顶时 wrapText 自己补「…」），旧条再拿剩下的（越新越先）。
  const LOG_MAX_LINES = 3;
  const newestEntry = items[items.length - 1];
  const newLines = wrapText(ctx, newestEntry.t, maxW, Math.min(LOG_MAX_LINES, slots));
  let budget = slots - newLines.length;
  const older = [];                        // 次新 → 旧；每条自带折好的行
  for (let i = items.length - 2; i >= 0 && budget > 0; i--) {
    const ws = wrapText(ctx, items[i].t, maxW, Math.min(LOG_MAX_LINES, budget));
    older.push({ lines: ws, cls: items[i].cls });
    budget -= ws.length;
  }
  // 画序（自上而下）：最旧的条 → … → 最新那条；每条内部第一行在上
  const stack = [];
  for (let i = older.length - 1; i >= 0; i--) for (const s of older[i].lines) stack.push({ t: s, cls: older[i].cls });
  for (const s of newLines) stack.push({ t: s, cls: newestEntry.cls });
  const n = stack.length;
  if (n <= 0) { ctx.restore(); return; }
  const blockH = n * lh;
  let top = br.top + br.h + 6;
  if (top + blockH > bottomLimit) top = Math.max(bb.y + 4, bottomLimit - blockH);
  const x = bb.x + 14;
  const COLOR = { good: '#8fe6a6', warn: '#ff9b9b', gold: '#e8c46a' };
  const drawn = [];
  for (let j = 0; j < n; j++) {
    const it = stack[j];                      // 自上而下画：最新的那条落在最下面
    const newest = j === n - 1;
    const key = it.cls.indexOf('good') >= 0 ? 'good' : it.cls.indexOf('warn') >= 0 ? 'warn' : it.cls.indexOf('gold') >= 0 ? 'gold' : '';
    ctx.globalAlpha = newest ? 1 : 0.55;     // 与 H5 的 .line:nth-last-child(1) 同一档差；
    // 0.42 是 H5 那档，但画布底色是 rgba(9,11,17,.92)、字 11.5px ⇒ 实测对比度只有 3.68:1（低于 4.5）；
    // 0.55 时 5.55:1，读得出「旧」又读得清。
    ctx.fillStyle = COLOR[key] || (newest ? '#e9eef8' : '#c7cede');
    const yRow = top + lh * j + lh / 2;
    ctx.fillText(it.t, x, yRow);
    drawn.push({ t: it.t, y: yRow, newest });
  }
  ctx.restore();
  _logState = { on: true, lines: drawn.map((r) => r.t), rows: drawn, x, y: top, w: maxW, h: blockH };
}

globalThis.__TM_PAINT__ = () => paintGameFrame();
globalThis.__TM_WALK__ = (x, y) => startWalkWx(x, y);
globalThis.__TM_WALKSTATE__ = () => ({ goal: _walkGoal, walking: !!_walkTimer, left: _walkQueue ? _walkQueue.length : 0, why: _walkWhy });
function paintGameFrame() {
  const g2 = shim.gameScreen();
  const w = g2.w, h = g2.h;
  _titleEnterEnd();
  // 清屏走设备像素空间：离屏棋盘是 dpr 放大的，1:1 贴上去最清晰
  realCtx.setTransform(1, 0, 0, 1, 0, 0);
  realCtx.fillStyle = '#07090f';
  realCtx.fillRect(0, 0, w * DPR, h * DPR);

  const bb = layoutBox();
  // 底垫：圆角暗板（H5 棋盘容器的底色）
  ctx2Panel(bb.x, bb.y, bb.w, bb.h);
  const bw = boardCanvas.width / DPR, bh = boardCanvas.height / DPR;
  if (bw > 0 && bh > 0) {
    // 棋盘在中区居中（H5 是 CSS flex 居中，canvas 里得自己算）
    const ox = bb.x + Math.max(0, (bb.w - bw) / 2);
    let oy = bb.y + Math.max(0, (bb.h - bh) / 2);
    // 2026-12-15 08:0x（320×568 实拍）：中区上下对称留白 28px，可棋盘下面只剩 18px＝**1 行**日志，
    // 层文案（41–45 那五句 47–61 字）刚写 24 字就截断。棋盘自己往上借：只要下面能站满两行日志，
    // 借到两行就停；上沿贴住 bb.y+2（不压顶栏）。借了也凑不出 1 行的超矮屏（320×480）原样不动。
    const wantRoom = UI_LINE_H * 2;
    const roomNow = (bb.y + bb.h - 6) - (oy + bh + 6);
    if (roomNow < wantRoom && oy > bb.y + 2) {
      const shift = Math.min(wantRoom - roomNow, oy - (bb.y + 2));
      if (roomNow + shift >= UI_LINE_H) oy -= shift;
    }
    _boardRect = { left: ox, top: oy, w: bw, h: bh };
    // 同步给 shim：#game 的 getBoundingClientRect 要返回棋盘真实位置，
    // 否则游戏按整屏换算格子，点远处会偏一两格（真机现象：每次只挪一步）。
    try { const be = _ov('game'); if (be) be._rect = _boardRect; } catch (e) {}
    try { realCtx.drawImage(boardCanvas, ox * DPR, oy * DPR, bw * DPR, bh * DPR); } catch (e) {}
  }

  realCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
  paintHud(realCtx, w, h);
  paintAutoPrep(realCtx, w);
  paintPips(realCtx, w);
  paintPipTip(realCtx, w, h);
  // 顺序即让位优先级（2026-12-14 02:0x）：卡关条先占棋盘上沿（常驻 · 带数字 · 可点），
  // 提示条再挑落点（上沿被占就退到下沿），成就卡最后排；三条都排完，日志才拿剩下的行。
  paintStuckBar(realCtx, w);
  paintWarnPill(realCtx, w);
  paintToast(realCtx, w);
  paintGuide(realCtx, w);
  paintLogLines(realCtx, w);
  paintWalkStop(realCtx);
  paintGiveUp(realCtx, _walkBtn.on);
  paintStuckAid(realCtx, _walkBtn.on);
  paintFxOverlays(realCtx, w, h);
}

// ---------- 全屏闪与顶栏高光（2026-12-17 08:0x 加练 美术 焦点C · 动效与转场）----------
// H5 的高光时刻（js/main.js relicShowcase / flashEdge）有三样是 DOM+CSS 的整屏/边框动效：
//   ① #relicFlash  拾取遗物(金) / Boss 倒下(红)：.on 亮起 0.1s ease-out → 停 160/220ms → .fade 0.6s ease-in → 复位
//   ② #hitFlash    重击边缘红闪：.on 亮起 0.18s ease-out → 撤类后 0.18s 退（CSS transition .18s）
//   ③ #topbar.relic-hit / .boss-hit  顶栏金/红呼吸光：1.1s / 1.2s，0%→22% 起、峰值后回落
// 画布端（shim 无样式引擎）此前三样一律不画 ⇒ 小游戏里拾到遗物 / Boss 倒下只剩棋盘上的光柱与粒子。
// 这里只读 DOM 类名（main.js 是唯一写口），用同一套时长/配色在画布上重画；零新状态写回 DOM。
// 配色/时长照 css/style.css：#relicFlash / #relicFlash.red / #hitFlash / @keyframes relicTopGlow/bossTopGlow。
const FLASH = {
  relic: { on: false, fade: false, red: false, onAt: 0, fadeAt: 0, fadeFrom: 0, alpha: 0 },
  hit: { on: false, onAt: 0, offAt: 0, offFrom: 0, alpha: 0 },
  top: { on: false, kind: '', at: 0, a: 0 },
};
const FLASH_RELIC_ON_MS = 100, FLASH_RELIC_FADE_MS = 600;
const FLASH_HIT_ON_MS = 180, FLASH_HIT_OFF_MS = 180;
const FLASH_TOP_RELIC_MS = 1100, FLASH_TOP_BOSS_MS = 1200, FLASH_TOP_PEAK = 0.22;
function _flashCls(id) {
  try { const el = _ov(id); return (el && el.classList) || null; } catch (e) { return null; }
}
function _flashTick(now) {
  // ① 遗物/Boss 全景闪：#relicFlash 的 .on → .fade → 复位
  const rf = _flashCls('relicFlash');
  const rOn = !!(rf && rf.contains('on'));
  const rFade = !!(rf && rf.contains('fade'));
  const R = FLASH.relic;
  R.red = !!(rf && rf.contains('red'));
  if (rOn) {
    if (!R.on) { R.on = true; R.onAt = now; }
    R.fade = false; R.fadeAt = 0;
    const k = Math.min(1, Math.max(0, (now - R.onAt) / FLASH_RELIC_ON_MS));
    R.alpha = 1 - (1 - k) * (1 - k);   // ease-out
  } else if (rFade) {
    if (R.on) { R.on = false; R.fade = true; R.fadeAt = now; R.fadeFrom = R.alpha > 0.002 ? R.alpha : 1; }
    if (!R.fade) { R.fade = true; R.fadeAt = now; R.fadeFrom = 1; }
    const k = Math.min(1, Math.max(0, (now - R.fadeAt) / FLASH_RELIC_FADE_MS));
    R.alpha = R.fadeFrom * (1 - k * k);   // ease-in
    if (k >= 1) { R.fade = false; R.alpha = 0; }
  } else {
    R.on = false; R.fade = false; R.fadeAt = 0; R.alpha = 0;
  }
  // ② 重击边缘红闪：#hitFlash.on（main.js 挂 190ms 后摘）；撤类后 CSS 0.18s 衰减
  const hf = _flashCls('hitFlash');
  const hOn = !!(hf && hf.contains('on'));
  const H = FLASH.hit;
  if (hOn) {
    if (!H.on) { H.on = true; H.onAt = now; H.offAt = 0; }
    const k = Math.min(1, Math.max(0, (now - H.onAt) / FLASH_HIT_ON_MS));
    H.alpha = 1 - (1 - k) * (1 - k);
  } else if (H.on) {
    H.on = false; H.offAt = now; H.offFrom = H.alpha > 0.002 ? H.alpha : 1;
    H.alpha = H.offFrom;
  } else if (H.offAt) {
    const k = Math.min(1, Math.max(0, (now - H.offAt) / FLASH_HIT_OFF_MS));
    // css `#hitFlash { transition: opacity 0.18s ease-out }` 双向生效：撤类 1→0 也是 ease-out ⇒ (1-k)²
    // （不是 (1-k) 线性：半程 H5 只剩 0.25，线性画成 0.5 会显得褪得慢一截）。
    H.alpha = H.offFrom * (1 - k) * (1 - k);
    if (k >= 1) { H.offAt = 0; H.offFrom = 0; H.alpha = 0; }
  } else { H.alpha = 0; }
  // ③ 顶栏呼吸光：#topbar.relic-hit / .boss-hit（main.js 1120/1220ms 后摘类，动画 1.1/1.2s）
  const tb = _flashCls('topbar');
  const tKind = tb && tb.contains('boss-hit') ? 'boss' : (tb && tb.contains('relic-hit') ? 'relic' : '');
  const T = FLASH.top;
  if (tKind) {
    if (!T.on || T.kind !== tKind) { T.on = true; T.kind = tKind; T.at = now; }
    const dur = tKind === 'boss' ? FLASH_TOP_BOSS_MS : FLASH_TOP_RELIC_MS;
    const p = Math.min(1, Math.max(0, (now - T.at) / dur));
    // 关键帧：0% 0 → 22% 峰值 → 100% 0
    T.a = p < FLASH_TOP_PEAK ? p / FLASH_TOP_PEAK : Math.max(0, 1 - (p - FLASH_TOP_PEAK) / (1 - FLASH_TOP_PEAK));
    if (p >= 1) { T.on = false; T.a = 0; }
  } else { T.on = false; T.at = 0; T.a = 0; }
}
function _paintHitFlash(ctx, w, h) {
  const a = FLASH.hit.alpha;
  if (a <= 0.002) return;
  // CSS: radial-gradient(120% 85% at 50% 50%, rgba(255,40,40,0) 42%, rgba(196,18,24,0.6) 100%)
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(w * 1.2, h * 0.85);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, 'rgba(255,40,40,0)');
  g.addColorStop(0.42, 'rgba(255,40,40,0)');
  g.addColorStop(1, 'rgba(196,18,24,0.6)');
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}
function _paintRelicFlash(ctx, w, h) {
  const R = FLASH.relic;
  if (R.alpha <= 0.002) return;
  ctx.save();
  ctx.globalAlpha = R.alpha;
  // CSS 第一层：radial-gradient(90% 70% at 50% 62%, ...)（椭圆半径 90%×屏宽 / 70%×屏高）
  ctx.save();
  ctx.translate(w * 0.5, h * 0.62);
  ctx.scale(w * 0.9, h * 0.7);
  const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  if (R.red) {
    rg.addColorStop(0, 'rgba(255,150,125,0.5)');
    rg.addColorStop(0.38, 'rgba(201,74,82,0.22)');
    rg.addColorStop(0.68, 'rgba(160,40,50,0)');
    rg.addColorStop(1, 'rgba(160,40,50,0)');
  } else {
    rg.addColorStop(0, 'rgba(255,236,180,0.42)');
    rg.addColorStop(0.38, 'rgba(255,210,120,0.16)');
    rg.addColorStop(0.68, 'rgba(255,196,90,0)');
    rg.addColorStop(1, 'rgba(255,196,90,0)');
  }
  ctx.fillStyle = rg;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
  // CSS 第二层：linear-gradient(180deg, ...)
  const lg = ctx.createLinearGradient(0, 0, 0, h);
  if (R.red) {
    lg.addColorStop(0, 'rgba(255,150,125,0.16)');
    lg.addColorStop(0.55, 'rgba(201,74,82,0.06)');
    lg.addColorStop(1, 'rgba(255,150,125,0.14)');
  } else {
    lg.addColorStop(0, 'rgba(255,232,170,0.14)');
    lg.addColorStop(0.55, 'rgba(255,220,140,0.05)');
    lg.addColorStop(1, 'rgba(255,232,170,0.12)');
  }
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
function _paintTopGlow(ctx, w, h) {
  const T = FLASH.top;
  if (!T.on || T.a <= 0.002) return;
  const boss = T.kind === 'boss';
  const rgb = boss ? '255,140,120' : '255,224,150';
  ctx.save();
  // CSS box-shadow 0 0 26/30px 3/4px rgba(...,.55/.62) 围绕顶栏外框
  ctx.shadowColor = 'rgba(' + rgb + ',' + (T.a * (boss ? 0.62 : 0.55)).toFixed(3) + ')';
  ctx.shadowBlur = boss ? 30 : 26;
  ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(' + rgb + ',' + (T.a * 0.5).toFixed(3) + ')';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  _roundRect(ctx, 3, 3, Math.max(8, w - 6), Math.max(8, HUD_H - 6), 10);
  ctx.stroke();
  ctx.restore();
}
// 记下绘制时刻/最近一帧的 alpha，冒烟探针不靠重算
function paintFxOverlays(ctx, w, h) {
  _flashTick(Date.now());
  try { _paintTopGlow(ctx, w, h); } catch (e) {}
  try { _paintHitFlash(ctx, w, h); } catch (e) {}
  try { _paintRelicFlash(ctx, w, h); } catch (e) {}
}
globalThis.__TM_FLASH__ = () => {
  const R = FLASH.relic, H = FLASH.hit, T = FLASH.top;
  return {
    relic: { alpha: Math.round(R.alpha * 1000) / 1000, on: R.on, fade: R.fade, red: R.red },
    hit: { alpha: Math.round(H.alpha * 1000) / 1000, on: H.on },
    top: { on: T.on, kind: T.kind, a: Math.round(T.a * 1000) / 1000 },
  };
};

// ---------- 演示广告播放中（2026-12-13）----------
// 演示模式（设置页那颗开关 / ?adsdemo=1）的假播放器是 DOM 节点：H5 里它是个居中卡片，
// 但小游戏的 canvas 只画自己画的东西 ⇒ 玩家点了选项以后屏幕上什么都没发生，两秒后奖却到账，
// 看着像「点了没反应」。这里把那两秒如实画出来（真 SDK 下 Ads.mockBusy() 恒 false，不会出现）。
function paintAdMock(ctx, w, h) {
  let on = false;
  try { const A = g.Ads || (shim.window && shim.window.Ads); on = !!(A && A.mockBusy && A.mockBusy()); } catch (e) { on = false; }
  if (!on) return;
  const bw = Math.min(300, w - 40), bh = 92;
  const x = (w - bw) / 2, y = (h - bh) / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(8,10,16,0.94)';
  _roundRect(ctx, x, y, bw, bh, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.55)';
  ctx.lineWidth = 1;
  _roundRect(ctx, x + 0.5, y + 0.5, bw - 1, bh - 1, 12); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '700 13px sans-serif';
  ctx.fillText('演 示 广 告', w / 2, y + 26);
  ctx.fillStyle = 'rgba(205,214,228,0.85)';
  ctx.font = '12px sans-serif';
  ctx.fillText('真实广告接入后这里是一段激励视频', w / 2, y + 50);
  ctx.fillStyle = 'rgba(160,170,186,0.9)';
  ctx.font = '11px sans-serif';
  ctx.fillText('演示只看「点按钮 → 播放 → 看完发奖」，2 秒后自动发奖', w / 2, y + 72);
  ctx.restore();
}

// ---------- 中断行径（2026-12-11）----------
// H5 那颗按钮是 #walkStop（DOM + CSS），小游戏没有 DOM/CSS：同一件事画在画布上。
// 位置照 H5 的口径——舞台上（棋盘外）右下角；棋盘在中区居中，竖屏时下方通常留得下一行。
// 只在自动行走期间出现（走完 / 被打断 / 打不过就自己收掉），所以它不是常驻按钮。
const _walkBtn = { x: 0, y: 0, w: 0, h: 0, on: false };
function paintWalkStop(ctx) {
  _walkBtn.on = false;
  let on = false;
  try {
    const tm = (shim.window && shim.window.__tm) || g.__tm;
    on = !!(tm && tm.walking && tm.walking());
  } catch (e) { on = false; }
  if (!on) return;
  const bb = layoutBox();
  const g2 = shim.gameScreen();
  const bw = 96, bh = 30;
  // 12:4x 与 H5 同步：从棋盘右下挪到底栏（棋盘与底栏是上下两块，压不到格子），
  // 底栏高 FOOT_H，按钮在底栏里垂直居中、右边贴 8px。
  const x = bb.x + bb.w - 8 - bw;
  const y = Math.max(bb.y + bb.h + 2, g2.h - FOOT_H + Math.round((FOOT_H - bh) / 2));
  _walkBtn.x = x; _walkBtn.y = y; _walkBtn.w = bw; _walkBtn.h = bh; _walkBtn.on = true;
  ctx.save();
  ctx.fillStyle = 'rgba(40,20,22,0.94)';
  _roundRect(ctx, x, y, bw, bh, bh / 2); ctx.fill();
  ctx.strokeStyle = 'rgba(226,106,106,0.55)';
  ctx.lineWidth = 1;
  _roundRect(ctx, x + 0.5, y + 0.5, bw - 1, bh - 1, bh / 2); ctx.stroke();
  ctx.fillStyle = '#f0c0c0';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('✕ 中断行径', x + bw / 2, y + bh / 2 + 0.5);
  ctx.restore();
}

// ---------- 认输重来（2026-12-11 用户「增加『我认输，重来！』的按钮」）----------
// H5 那颗 #giveUp 是底栏常驻按钮；小游戏没有 DOM/CSS，同一条口径画在画布上。
// 自动行走期间让位给「中断行径」——两颗按钮同一块位置，不同时出现。
// 浮层开着不画：选塔/立誓/对白/确认框下面不该挂一颗能点的重置。
const _giveBtn = { x: 0, y: 0, w: 0, h: 0, on: false };
function paintGiveUp(ctx, walkOn) {
  _giveBtn.on = false;
  if (walkOn) return;
  let blocked = false;
  try { blocked = anyOverlayShown(); } catch (e) { blocked = false; }
  if (blocked) return;
  const bb = layoutBox();
  const g2 = shim.gameScreen();
  const bw = GIVE_BTN_W, bh = 28;
  const x = bb.x + bb.w - 8 - bw;
  const y = Math.max(bb.y + bb.h + 2, g2.h - FOOT_H + Math.round((FOOT_H - bh) / 2));
  _giveBtn.x = x; _giveBtn.y = y; _giveBtn.w = bw; _giveBtn.h = bh; _giveBtn.on = true;
  ctx.save();
  ctx.fillStyle = 'rgba(24,24,28,0.9)';
  _roundRect(ctx, x, y, bw, bh, bh / 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  _roundRect(ctx, x + 0.5, y + 0.5, bw - 1, bh - 1, bh / 2); ctx.stroke();
  ctx.fillStyle = 'rgba(210,214,224,0.82)';
  ctx.font = '11.5px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('我认输，重来！', x + bw / 2, y + bh / 2 + 0.5);
  ctx.restore();
}

// ---------- 借一把力（底栏那颗广告按钮，2026-12-12）----------
// H5 那颗按钮长在卡关条里（#sbAdBtn）；小游戏里卡关条根本不画（H5 的条子是 DOM+CSS，
// 而顶栏是烘焙图），于是同一件事放到**底栏**：和「我认输，重来！」并排，认输在右、它在左。
// 判据一条都不自己编：直接读 __tm.aidOffers()——差 1 点才借力、这一层借过没有、今日还剩几次，
// 全在 main.js 那一份闸里（两份判据迟早只有一份被修）。
const _aidBtn = { x: 0, y: 0, w: 0, h: 0, on: false };
function stuckAdOffers() {
  try {
    const tm = (shim.window && shim.window.__tm) || g.__tm;
    if (!tm || !tm.aidOffers) return [];
    const st = (g.Engine && g.Engine.state) ? g.Engine.state() : null;
    if (!st || st.over || st.won) return [];
    return tm.aidOffers() || [];
  } catch (e) { return []; }
}
function paintStuckAid(ctx, walkOn) {
  _aidBtn.on = false;
  if (walkOn) return;                        // 自动行径时底栏让给「中断行径」
  let blocked = false;
  try { blocked = anyOverlayShown(); } catch (e) { blocked = false; }
  if (blocked) return;
  if (!stuckAdOffers().length) return;
  const bb = layoutBox();
  const g2 = shim.gameScreen();
  const bw = 104, bh = 28;
  // 认输那颗是 92 宽、贴右 8px（见 paintGiveUp）⇒ 这颗排在它左边，中间留 8px
  const gx = bb.x + bb.w - 8 - GIVE_BTN_W;
  const x = gx - 8 - bw;
  if (x < bb.x + 4) return;                  // 320 档挤不下就干脆不画：宁可没有，也不压住日志
  const y = Math.max(bb.y + bb.h + 2, g2.h - FOOT_H + Math.round((FOOT_H - bh) / 2));
  _aidBtn.x = x; _aidBtn.y = y; _aidBtn.w = bw; _aidBtn.h = bh; _aidBtn.on = true;
  ctx.save();
  ctx.fillStyle = 'rgba(44,33,16,0.94)';
  _roundRect(ctx, x, y, bw, bh, bh / 2); ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,106,0.55)';
  ctx.lineWidth = 1;
  _roundRect(ctx, x + 0.5, y + 0.5, bw - 1, bh - 1, bh / 2); ctx.stroke();
  ctx.fillStyle = '#ffd479';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 小游戏的 canvas 不认彩色 emoji（📺 会画成一个色块）：这里只用字，不用图标。
  ctx.fillText('看广告 · 借力', x + bw / 2, y + bh / 2 + 0.5);
  ctx.restore();
}

// 开局后的合成循环。标题/选塔/立誓阶段完全不碰主画布（那几屏自己会画）。
let _frameOn = false;
let _wasModal = false;
let _lastGateOverlay = null;
let _lastGateAt = 0;
let _towerTapAt = 0;          // 点塔的时刻
let _forceVow = false;
let _selfVowPick = [];        // 真机上 openVow 抛错时，切到我们自己的选卡界面
let _modalBasePainted = false;
function startFrameLoop() {
  if (_frameOn) return;
  _frameOn = true;
  // 量具（tools/wxgame-shot.js）里必须限帧：无限定时器链会让 headless Chrome 永远等不到 idle，
  // 截图/取 DOM 全被卡死。真机不设这个上限。
  const cap = typeof globalThis.__TM_FRAME_CAP__ === 'number' ? globalThis.__TM_FRAME_CAP__ : Infinity;
  let frames = 0;
  let n = 0;
  let _frameEma = 8;   // 绘制耗时指数平均（ms）
  const tick = () => {
    const _t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    try {
      const cur = currentOverlay();
      // 不在回响屏上就把进场计时清掉：同一批候选卡再次打开也要重新错峰入场
      if (cur !== 'echoOverlay') _echoIn.sig = '';
      // 浮层全收起 / 回标题：清掉进场叠化态，同一屏关掉重开也重新淡入（见 _ovEnterBegin）
      if (!cur || cur === 'startOverlay') _ovEnterSkip(cur);
      // 自愈：塔门/立誓屏在真机上偶发被主流程摘掉（openVow 之前先移除塔门，若随后抛错
      // 就只剩封面），这里记住最近 6 秒的这两个屏，掉回封面就把它重新挂上，
      // 别让玩家以为「选完塔游戏就退出了」。
      const nowMs = Date.now();
      if (cur === 'towerOverlay' || cur === 'vowOverlay') { _lastGateOverlay = cur; _lastGateAt = nowMs; }
      else if (cur && cur !== 'startOverlay') { _lastGateOverlay = null; }
      const modal = !!(cur && cur !== 'startOverlay');
      if (modal !== _wasModal) {
        _wasModal = modal;
        _modalBasePainted = false;   // 浮层开关时重铺一次底，避免旧画面残留
      }
      // 点塔之后 openVow 在真机上抛错（DOM 渲染路径不同）时，立誓页永远不会出现。
      // 450ms 还没动静就切到自绘的选卡界面，直接用 chooseVow(id) 开局。
      if (!gameState() && !cur && _towerTapAt && nowMs - _towerTapAt > 450 && !_forceVow) {
        _forceVow = true;
      }
      if (_forceVow && (cur === 'vowOverlay' || gameState())) _forceVow = false;

      // 掉回封面：没有存档、也没有任何浮层，但 6 秒内刚还在塔门/立誓屏 ⇒ 恢复它
      if (!gameState() && !cur && _lastGateOverlay && nowMs - _lastGateAt < 6000) {
        const el2 = _ov(_lastGateOverlay);
        if (el2) {
          try { el2.classList.add('show'); } catch (e) {}
          const st2 = _ov('startOverlay');
          if (st2) { try { st2.classList.remove('show'); } catch (e) {} }
          _lastGateAt = nowMs - 3000;   // 给一次重试窗口，别无限弹
        }
      }

      // 对白读完后接着走完剩下的路（点一次 = 走到，不要玩家一格一格戳）
      if (_walkGoal && !_walkTimer && gameState && !anyOverlayShown() && !(g.__tm && __tm.typingInfo && __tm.typingInfo())) {
        const s0 = g.Engine && g.Engine.state ? g.Engine.state() : null;
        if (!s0) { _walkGoal = null; }
        else if (s0.x === _walkGoal.x && s0.y === _walkGoal.y) { _walkGoal = null; }   // 到了就别再算
        else if (_walkRetry >= 4) { _walkGoal = null; }                                 // 连着几步都走不动：认了，别再试
        else if (!startWalkWx(_walkGoal.x, _walkGoal.y)) { _walkGoal = null; }          // 算不出路也别每帧重试
      }

      // 对白层自愈：残留 show 会让 walkAlong 第一步就停（真机「点了不走/只走一步」的元凶之一）。
      // 判定：show 挂着但 typing 为空，持续 400ms ⇒ 摘掉。
      try {
        if (overlayShown('dialogOverlay')) {
          const typingNow = !!(g.__tm && __tm.typingInfo && __tm.typingInfo());
          if (!typingNow) {
            if (!_dlgIdleAt) _dlgIdleAt = nowMs;
            else if (nowMs - _dlgIdleAt > 400) {
              const de = _ov('dialogOverlay');
              if (de && de.classList) { de.classList.remove('show'); }
              _dlgIdleAt = 0;
            }
          } else { _dlgIdleAt = 0; }
        } else { _dlgIdleAt = 0; }
      } catch (e) {}

      // 自绘选卡优先于一切（它出现就意味着「正常路径已经断了」）
      if (_forceVow) {
        paintVowSelfPick();
      } else if (gameState()) {
        if (!modal) {
          paintGameFrame();
        } else {
          // 浮层期间棋盘是静止的：只在「刚打开」那一帧贴一次底，
          // 之后每 2 帧只重画浮层——否则一帧棋盘一帧浮层，文字会像在闪。
          if (!_modalBasePainted) { paintGameFrame(); _modalBasePainted = true; }
          if (n % 2 === 0) paintOverlays();
        }
      } else if (modal) {
        // 还没有存档（标题/选塔/立誓）：没有棋盘可贴，只画浮层。
        // 注意**不能**在这里把 _modalBasePainted 置真——否则一进塔就再也不贴棋盘了，
        // 对白背后永远是那张渐变（用户看到的「全黑」有一半是这么来的）。
        if (n % 2 === 0) paintOverlays();
      } else if (n % 30 === 0 || _titleIn.active || (n % 2 === 0 && !_titleFxLow())) {
        // 标题/封面：静态图每 0.5 秒补一帧兜底；入场动画（≤1.6s）与余烬粒子（高特效档，隔帧约 30fps）
        // 逐帧画——余烬是慢飘（4–13px/s），30fps 足够顺，省掉一半整屏重绘。
        paintTitle();
      }
    } catch (e) {
      // 别静默吞：棋盘能画、浮层画不出来时，这里留一份现场给量具读
      globalThis.__TM_ERR__ = String((e && e.stack) || e);
    }
    // 诊断行（常驻）：当前浮层 / 最后一次点击 / 屏幕与画布尺寸。
    // 真机排查只靠一张截图就能判断「是没点中，还是点中了没响应」。
    try {
      realCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
      realCtx.textAlign = 'left';
      realCtx.textBaseline = 'alphabetic';
      realCtx.fillStyle = 'rgba(154,165,184,0.55)';
      realCtx.font = '9px sans-serif';
      if (globalThis.__TM_SHOW_DIAG__) realCtx.fillText('cur=' + (_curOverlay || '-') + ' tap=' + (_lastTap || '-') +
        ' s=' + shim.gameScreen().w + 'x' + shim.gameScreen().h + ' w=' + (_walkGoal ? (_walkGoal.x + ',' + _walkGoal.y) : '-') + (_walkTimer ? '*' : ''), 6, shim.gameScreen().h - 6);
    } catch (e) {}

    // 错误条与状态无关：标题/浮层阶段也要看得见（否则真机卡住时只能靠猜）
    try {
      if (globalThis.__TM_ERR__) {
        realCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
        paintErrorBadge(realCtx, w, h);
      }
    } catch (e) {}
    n++;
    // 自适应：画一帧的真实开销超过 12ms（低端机常见）就隔帧重绘，保住 30fps 的手感；
    // 开销小的机器 ema 会掉回来，自动恢复每帧。
    try {
      const dt = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - _t0;
      _frameEma = _frameEma * 0.85 + dt * 0.15;
    } catch (e) {}
    if (++frames >= cap) return;
    // 用 setTimeout 而不是 rAF：部分机型切后台再回来 rAF 会停摆，棋盘就冻住了
    setTimeout(tick, 16);
  };
  tick();
}
startFrameLoop();

// ---------- 3.9 好友榜（开放数据域）----------
// 小游戏的微信好友榜只能跑在「开放数据域」（独立 JS 环境，看不到主域数据）。
// 主域这边的职责只有两件：①把分数推过去 ②把子域画的 sharedCanvas 贴到屏幕上。
// 注意：这一块**没法在本地量具里验证**（mock 里 getOpenDataContext 返回 null），要两个微信号真机互看。
let odc = null;
try {
  if (wx && typeof wx.getOpenDataContext === 'function') odc = wx.getOpenDataContext();
} catch (e) { odc = null; }

function pushScoreToOpenData() {
  if (!odc || !odc.postMessage) return;
  try {
    const st = gameState();
    if (!st) return;
    odc.postMessage({ type: 'score', floor: st.floor, gold: st.gold, level: st.level, at: Date.now() });
  } catch (e) {}
}

// 把子域画面贴到主画布。尺寸要在这边先定好（子域拿不到主域布局），
// 定完再 postMessage 请它重画——它首帧是按旧尺寸画的，重画一次才对齐。
let _odReqAt = 0;
function paintOpenDataBoard(ctx, x, y, w2, h2) {
  if (!odc) return false;
  try {
    const cv = odc.canvas;
    if (!cv || typeof cv.getContext !== 'function') return false;
    const dpr = Math.min(2, DPR);
    const tw = Math.max(160, Math.round(w2 * dpr));
    const th = Math.max(160, Math.round(h2 * dpr));
    if (cv.width !== tw || cv.height !== th) { cv.width = tw; cv.height = th; }
    const now = Date.now();
    if (now - _odReqAt > 1500) {
      _odReqAt = now;
      const B = shim.window.WXBridge;
      if (B && typeof B.request === 'function') B.request();
      else if (typeof odc.postMessage === 'function') odc.postMessage({ type: 'tm_rank', at: now });
    }
    ctx.drawImage(cv, x, y, w2, h2);
    return true;
  } catch (e) { return false; }
}

// ---------- 4. 首帧兜底：无（2026-12-14 09:0x 删掉一条空 setTimeout）----------
// 这里原本挂着 `setTimeout(() => { /* 注释 */ }, 100)`，注释写「若 boot 未跑起来，保证屏幕不是纯黑」，
// 函数体里却只有一行注释——它从启动到现在**没画过任何一个像素**，是「有没有兜底」这件事上最贵的一句假话。
// 真正的首帧由 H5 自己的 rAF 循环 + 每帧 `paintGameFrame` 合成保证；多一条空路径只会让后来的人以为有第二层保险。

// ---------- 5. 热区读数（只给本地冒烟用）----------
// 真机不需要；冒烟脚本靠它按「当前这屏真实热区」去点，而不是写死坐标——
// 布局一改（多半是改了 CSS 又同步改 paintTitle），写死坐标的冒烟会假红或假绿。
globalThis.__TM_HITBOXES__ = () => ({
  title: _titleHitboxes, tower: _towerHitboxes, vow: _vowHitboxes,
  // 通用浮层的按钮热区：自测/fuzz 要能像玩家一样「去点那个按钮」，而不是调 API
  // 现场算：当前烘焙屏里「绑了 click 的元素」就是可点目标（别依赖上一帧的缓存，
  // 缓存会被 paintOverlays 开头的清空逻辑冲掉，导致「能不能点」永远读到 0）
  ov: (() => {
    try {
      if ((_ovHitboxes || []).length) return _ovHitboxes.map((h) => ({ id: h.id || h.dyn || '', x: h.x, y: h.y, w: h.w, h: h.h, label: h.label || '' }));
      const cur = currentOverlay();
      const bb = cur && bakeOf(cur);
      if (bb && bb.rects) {
        const sy = _ovScrollOf(cur, bb);
        return bb.rects.filter((r) => r.id && _elClickable(_ov(r.id)))
          .map((r) => ({ id: r.id, x: r.x, y: r.y - sy, w: r.w, h: r.h, label: r.text || '' }));
      }
    } catch (e) {}
    return (_ovHitboxes || []).map((h) => ({ id: h.id || '', dyn: h.dynId || '', x: h.x, y: h.y, w: h.w, h: h.h, label: h.label || '' }));
  })(),
});
globalThis.__TM_BOARD__ = () => boardRect();
// 榜面板本帧画出来的行（2026-12-15 12:0x）：名字/脚注/结局/余裕各自的实际上屏字，冒烟据此判
// 「名字与脚注有没有拆开」「截断带不带…」「结局与余裕有没有分家」。空数组＝本帧没画榜。
globalThis.__TM_BOARD_ROWS__ = () => _boardRows.map((r) => Object.assign({}, r));
globalThis.__TM_BOARD_HINT__ = () => ({ lines: _boardHint.lines.slice(), y: _boardHint.y, h: _boardHint.h });
// 中区版面框（bb.y = HUD_H + 6 ⇒ HUD 下沿 = bb.y − 6）：冒烟量「提示条不许盖 HUD」要一个现算的界，
// 别在冒烟里写死 159（12-14 的教训：夹具里与屏无关的绝对数＝定时炸弹）。
globalThis.__TM_BOX__ = () => layoutBox();
globalThis.__TM_RESOLVE__ = (p) => shim.resolveAsset(p);
globalThis.__TM_IMG__ = () => { const el = _ov('dlgPortrait'); const src = firstImgSrc(el); return { html: String((el && el.innerHTML) || '').slice(0, 60), src, hit: src ? !!(_imgCache[src] && _imgCache[src].ready) : false }; };
