// TowerMates · 微信小游戏主入口 v2
// 结构：dom-shim 安装全局 → 打包好的 H5 游戏代码 IIFE 执行 → main.js boot()
// 画布：主 canvas 全屏，Renderer.init 把它当 #game 画布用
// 帧循环：H5 代码内部自带 rAF 循环（render.js 的 schedule），shim 只透传
// 触控：wx.onTouchStart/Move/End → 合成 click/mousedown/mouseup 派发给虚拟 DOM
/* eslint-disable */
const shim = require('./dom-shim.js');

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

// 把 game canvas 挂给 #game，让 Renderer.init(el.canvas) 拿到的就是它
const gameElem = shim.ensureElem('game', 'canvas');
gameElem._bindCanvas = canvas;
gameElem.width = canvas.width;
gameElem.height = canvas.height;
gameElem.style.width = sysInfo.screenWidth + 'px';
gameElem.style.height = sysInfo.screenHeight + 'px';

shim.preload(TM_IDS);
shim.buildTree();
shim.installAudioClasses();

g.window = shim.window;
g.document = shim.document;
// rAF 真身存起来给 shim 用（shim 里 window.requestAnimationFrame 若直接引用自身会无限递归）
globalThis.__realRAF__ = typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame : (fn) => setTimeout(() => fn(Date.now()), 16);
globalThis.__realCAF__ = typeof cancelAnimationFrame !== 'undefined' ? cancelAnimationFrame : clearTimeout;
g.navigator = shim.window.navigator;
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

// Renderer.init 期望 canvas 元素上的 getContext —— 把主画布的 2d 上下文桥给它
const realCtx = canvas.getContext('2d');
gameElem.getContext = function (type) {
  if (type === '2d') return realCtx;
  return null;
};
gameElem._bindCanvas = canvas;

// 标题屏余烬画布 #titleEmbers：给一个小离屏（画到主画布之外，先不显示但接口要通）
// 小游戏 wx.createCanvas() 第二次调用返回离屏画布
const embersCanvas = wx.createCanvas();
embersCanvas.width = 400; embersCanvas.height = 400;
shim.bindCanvas('titleEmbers', embersCanvas);

// ---------- 2. 触控 → 鼠标 + 屏幕状态点击路由 ----------
function touchListCs(tl) { return (tl || []).map((t) => ({ clientX: t.clientX ?? t.x, clientY: t.clientY ?? t.y })); }
function routeOverlayTap(x, y) {
  // 热区是 paintOverlays 在 interval 里建的——点击可能发生在两次 interval 之间，
  // 这里先同步刷一遍（代价 <1ms），保证热区与当前 DOM 状态一致
  const inGameNow = shim.window.__tm && shim.window.__tm.Engine && shim.window.__tm.Engine.state && shim.window.__tm.Engine.state();
  if (!inGameNow) paintOverlays();
  // 选塔卡 → 直接触发对应 tw-card 的 click（热区里存着动态 Elem 引用）
  for (const hb of _towerHitboxes) {
    if (x >= hb.x && x <= hb.x + hb.w && y >= hb.y && y <= hb.y + hb.h) {
      const el = hb.elem || (shim.document.getElementById('towerList')._dynChildren || new Map()).get('.tw-card#0');
      if (el) { el.dispatch('click', { target: el, preventDefault(){}, stopPropagation(){} }); return true; }
    }
  }
  // 誓约卡 → 同样用热区里的 Elem 引用
  for (const hb of _vowHitboxes) {
    if (x >= hb.x && x <= hb.x + hb.w && y >= hb.y && y <= hb.y + hb.h) {
      if (hb.elem) { hb.elem.dispatch('click', { target: hb.elem, preventDefault(){}, stopPropagation(){} }); return true; }
    }
  }
  return false;
}
wx.onTouchStart((ev) => {
  const t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]);
  if (!t) return;
  const x = t.clientX ?? t.x, y = t.clientY ?? t.y;
  shim.dispatchPointer('mousedown', x, y);
});
wx.onTouchMove((ev) => {
  const t = (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]);
  if (!t) return;
  const x = t.clientX ?? t.x, y = t.clientY ?? t.y;
  shim.dispatchPointer('mousemove', x, y);
});
wx.onTouchEnd((ev) => {
  const t = (ev.changedTouches && ev.changedTouches[0]) || (ev.touches && ev.touches[0]);
  if (!t) return;
  const x = t.clientX ?? t.x, y = t.clientY ?? t.y;
  shim.dispatchPointer('mouseup', x, y);
  // 浮层屏（选塔/立誓）优先路由到对应卡片；没命中再走通用点击
  if (routeOverlayTap(x, y)) return;
  shim.dispatchPointer('click', x, y);
});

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
  console.error('[wxgame] bundle load fail', e);
  paintFatal(e);
  throw e;
}

// ---------- 3.5 启动即画：标题屏垫底帧 ----------
// 微信启动页要等主 canvas 出现第一笔绘制才切走；H5 的标题屏是 DOM+CSS，shim 下没有样式引擎，
// 所以标题屏由这里直接在主 canvas 上手绘（游戏内棋盘则由 render.js 的 loop 正常接管）。
// 真机上 rAF 循环只画「开局后」的棋盘（covered()=true 时跳过），标题帧不会被覆盖，正好当背景。
function paintTitle() {
  const g2 = shim.gameScreen();
  const w = g2.w, h = g2.h;
  realCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // 夜色底：上深下更深的垂直渐变（对齐 H5 的 #07090f 基调）
  const grd = realCtx.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#07090f');
  grd.addColorStop(0.55, '#0b0e17');
  grd.addColorStop(1, '#141019');
  realCtx.fillStyle = grd;
  realCtx.fillRect(0, 0, w, h);

  // 塔门：居中偏上的暖光拱门
  const cx = w / 2, doorY = h * 0.34, doorW = Math.min(150, w * 0.32), doorH = doorW * 1.45;
  const dGrd = realCtx.createRadialGradient(cx, doorY + doorH * 0.4, 8, cx, doorY + doorH * 0.4, doorW);
  dGrd.addColorStop(0, 'rgba(255,170,80,0.95)');
  dGrd.addColorStop(0.45, 'rgba(255,120,40,0.35)');
  dGrd.addColorStop(1, 'rgba(255,100,30,0)');
  realCtx.fillStyle = dGrd;
  realCtx.fillRect(cx - doorW, doorY - doorH * 0.3, doorW * 2, doorH * 1.6);

  // 门框（两根柱 + 楣）
  realCtx.strokeStyle = '#3a2f24';
  realCtx.lineWidth = 6;
  realCtx.strokeRect(cx - doorW * 0.52, doorY - doorH * 0.12, doorW * 1.04, doorH);

  // 标题
  realCtx.textAlign = 'center';
  realCtx.fillStyle = '#e8c46a';
  realCtx.font = '700 34px sans-serif';
  realCtx.fillText('TowerMates', cx, h * 0.20);
  realCtx.fillStyle = '#8b93a5';
  realCtx.font = '13px sans-serif';
  realCtx.fillText('再 生 魔 塔 · 微 信 版', cx, h * 0.20 + 30);

  // 按钮（进入塔门）
  const bw = 200, bh = 52, bx = cx - bw / 2, by = h * 0.72;
  const bGrd = realCtx.createLinearGradient(0, by, 0, by + bh);
  bGrd.addColorStop(0, '#8a6d3b');
  bGrd.addColorStop(1, '#5e4a26');
  realCtx.fillStyle = bGrd;
  _roundRect(realCtx, bx, by, bw, bh, 10);
  realCtx.fill();
  realCtx.fillStyle = '#f5e2b0';
  realCtx.font = '700 18px sans-serif';
  realCtx.fillText('进 入 塔 门', cx, by + bh / 2 + 6);

  // 底部小字
  realCtx.fillStyle = '#5d6577';
  realCtx.font = '11px sans-serif';
  realCtx.fillText('继续爬塔', cx, h * 0.72 + 64 + 30);
  realCtx.fillText('图鉴', cx, h * 0.72 + 118 + 28);
  realCtx.fillText('设置', cx, h * 0.72 + 172 + 28);
}

// ---------- 3.6 屏幕状态渲染器：把 shim DOM 的关键状态画上画布 ----------
// 选塔页 / 立誓页 / 游戏内 HUD+棋盘。棋盘交由 render.js 的 loop（开局后 covered()=false 才画）。
// 这里负责「overlay 屏」——它们在 H5 是 DOM 浮层，shim 下画成 canvas 版式。
const _ov = (id) => shim.document.getElementById(id);
function overlayShown(id) {
  const el = _ov(id);
  return !!(el && el.classList && el.classList.contains('show'));
}
function paintOverlays() {
  const g2 = shim.gameScreen();
  const w = g2.w, h = g2.h;
  realCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // 暗幕
  realCtx.fillStyle = 'rgba(4,6,10,0.88)';
  realCtx.fillRect(0, 0, w, h);
  realCtx.textAlign = 'center';

  if (overlayShown('towerOverlay')) {
    realCtx.fillStyle = '#e8c46a';
    realCtx.font = '700 24px sans-serif';
    realCtx.fillText('选 塔', w / 2, h * 0.12);
    const kicker = _ov('towerKicker');
    const desc = _ov('towerDesc');
    realCtx.fillStyle = '#8b93a5';
    realCtx.font = '12px sans-serif';
    if (desc && desc.textContent) realCtx.fillText(desc.textContent.slice(0, 26), w / 2, h * 0.12 + 34);
    // 塔卡：从 towerList 的 innerHTML 抠 data-id（shim 无子树，读原始 HTML 串）
    const list = _ov('towerList');
    const html = (list && list.innerHTML) || '';
    const cards = [];
    const re = /data-id="([^"]+)" data-st="([^"]+)"[^>]*>[\s\S]*?<b>([^<]+)<\/b><i>([^<]*)<\/i><em>([^<]*)<\/em>/g;
    let m;
    while ((m = re.exec(html)) && cards.length < 6) cards.push({ id: m[1], st: m[2], name: m[3], sub: m[4], meta: m[5] });
    const cardH = 96, gap = 14, cardW = Math.min(340, w - 48);
    let y = h * 0.20;
    for (const c of cards) {
      const locked = c.st === 'locked';
      realCtx.fillStyle = locked ? '#171b26' : '#1c2230';
      _roundRect(realCtx, (w - cardW) / 2, y, cardW, cardH, 12);
      realCtx.fill();
      realCtx.strokeStyle = locked ? '#2a3140' : '#c9a45c';
      realCtx.lineWidth = 1.5;
      _roundRect(realCtx, (w - cardW) / 2, y, cardW, cardH, 12);
      realCtx.stroke();
      realCtx.textAlign = 'left';
      realCtx.fillStyle = locked ? '#5d6577' : '#e8c46a';
      realCtx.font = '700 18px sans-serif';
      realCtx.fillText(c.name, (w - cardW) / 2 + 66, y + 32);
      realCtx.fillStyle = '#8b93a5';
      realCtx.font = '11px sans-serif';
      realCtx.fillText(String(c.meta || '').slice(0, 30), (w - cardW) / 2 + 66, y + 54);
      realCtx.fillStyle = locked ? '#464d5e' : '#9fb0c8';
      realCtx.font = '10px sans-serif';
      realCtx.fillText(locked ? '未解锁' : '点这进', (w - cardW) / 2 + 66, y + 74);
      // 图标
      realCtx.font = '26px sans-serif';
      realCtx.textAlign = 'center';
      realCtx.fillText(locked ? '🔒' : '🗼', (w - cardW) / 2 + 34, y + 46);
      realCtx.textAlign = 'center';
      y += cardH + gap;
    }
    // 记录塔卡热区（点击路由用）；直接存动态 Elem 引用，点按免查选择器
    const dyn = list._dynChildren;
    _towerHitboxes = cards.map((c, i) => ({
      id: c.id, st: c.st, y: h * 0.20 + i * (cardH + gap), h: cardH, x: (w - cardW) / 2, w: cardW,
      elem: dyn ? dyn.get('.tw-card#' + i) : null,
    }));
  } else {
    _towerHitboxes = [];
  }

  if (overlayShown('vowOverlay')) {
    const tag = _ov('vowTag');
    realCtx.fillStyle = '#e8c46a';
    realCtx.font = '700 22px sans-serif';
    realCtx.fillText('立 誓', w / 2, h * 0.14);
    realCtx.fillStyle = '#8b93a5';
    realCtx.font = '12px sans-serif';
    realCtx.fillText((tag && tag.textContent || '为这座塔立一条誓').slice(0, 30), w / 2, h * 0.14 + 32);
    // 誓约卡：vowCards innerHTML 抠按钮
    const list = _ov('vowCards');
    const html = (list && list.innerHTML) || '';
    const cards = [];
    const re = /<button[^>]*class="vow-card[^"]*"[^>]*>([\s\S]*?)<\/button>/g;
    let m;
    while ((m = re.exec(html)) && cards.length < 4) {
      const inner = m[1];
      const nameM = inner.match(/<b>([^<]+)<\/b>/);
      const descM = inner.match(/<i>([^<]+)<\/i>/);
      cards.push({ name: nameM ? nameM[1] : '誓约', desc: descM ? descM[1].slice(0, 30) : '' });
    }
    const cardH = 110, gap = 14, cardW = Math.min(340, w - 48);
    let y = h * 0.24;
    _vowHitboxes = [];
    for (const c of cards) {
      realCtx.fillStyle = '#1e2430';
      _roundRect(realCtx, (w - cardW) / 2, y, cardW, cardH, 12);
      realCtx.fill();
      realCtx.strokeStyle = '#8a6d3b';
      realCtx.lineWidth = 1.5;
      _roundRect(realCtx, (w - cardW) / 2, y, cardW, cardH, 12);
      realCtx.stroke();
      realCtx.textAlign = 'center';
      realCtx.fillStyle = '#e8c46a';
      realCtx.font = '700 16px sans-serif';
      realCtx.fillText(c.name, w / 2, y + 36);
      realCtx.fillStyle = '#8b93a5';
      realCtx.font = '11px sans-serif';
      // 描述可能多行：粗切 26 字/行
      const d = c.desc || '';
      realCtx.fillText(d.slice(0, 26), w / 2, y + 62);
      realCtx.fillText(d.slice(26, 52), w / 2, y + 80);
      _vowHitboxes.push({ y, h: cardH, x: (w - cardW) / 2, w: cardW, name: c.name, elem: (function () {
        const vc2 = _ov('vowCards');
        return vc2 && vc2._dynChildren ? vc2._dynChildren.get('.vow-card#' + cards.indexOf(c)) : null;
      })() });
      y += cardH + gap;
    }
  } else {
    _vowHitboxes = [];
  }
}
let _towerHitboxes = [];
let _vowHitboxes = [];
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

// 标题帧保活 + 浮层状态帧：每 800ms 检查一次 DOM 状态，有 overlay 打开就画对应屏
// （开局后 render.js 自己的 loop 会接管主 canvas 的连续绘制，这里只在标题/选塔/立誓时画）
setInterval(() => {
  const W = shim.window;
  const inGame = W.__tm && W.Engine && W.Engine.state && W.Engine.state();
  if (!inGame) {
    // 有 overlay 打开 → 画浮层屏；否则画标题
    if (overlayShown('towerOverlay') || overlayShown('vowOverlay')) paintOverlays();
    else paintTitle();
  }
}, 800);

// ---------- 4. 首帧兜底渲染 ----------
// H5 的 render.js 自带 rAF 循环；若 boot 未跑起来，这里保证屏幕不是纯黑
setTimeout(() => {
  // bundle 若已接管渲染，这里再画一次也只是重复首帧，无副作用
}, 100);
