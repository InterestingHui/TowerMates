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

// #game 元素先占位；真正绑哪张画布在 §1.6 决定（棋盘走离屏，主画布只做合成）
const gameElem = shim.ensureElem('game', 'canvas');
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

// 版面分区：顶栏要画楼层/属性，底部留一行日志，中间是棋盘
const HUD_H = 76, FOOT_H = 52;
function layoutBox() {
  const g2 = shim.gameScreen();
  return { x: 0, y: HUD_H, w: g2.w, h: Math.max(90, g2.h - HUD_H - FOOT_H) };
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

// ---------- 2. 触控 → 鼠标 + 屏幕状态点击路由 ----------
function touchListCs(tl) { return (tl || []).map((t) => ({ clientX: t.clientX ?? t.x, clientY: t.clientY ?? t.y })); }
function routeOverlayTap(x, y) {
  // 热区是 paintOverlays 在 interval 里建的——点击可能发生在两次 interval 之间，
  // 这里先同步刷一遍（代价 <1ms），保证热区与当前 DOM 状态一致
  const inGameNow = shim.window.__tm && shim.window.__tm.Engine && shim.window.__tm.Engine.state && shim.window.__tm.Engine.state();
  if (!inGameNow) paintOverlays();
  // 标题屏（开始游戏 / 继续 / 塔友榜 / 玩法 / 齿轮）：热区来自 paintTitle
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
  // 打完整 stack：真机上红字只有一行 message，定位不到是哪一句
  console.error('[wxgame] bundle load fail', (e && e.stack) || e);
  paintFatal(e);
  throw e;
}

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

function paintTitle() {
  const scr = shim.gameScreen();
  const w = scr.w, h = scr.h;
  const ctx = realCtx;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  _titleHitboxes = [];

  // ---- 底图：object-fit:cover + object-position:100% 50%（右对齐保住塔） ----
  ensureTitlePhoto();
  if (_titlePhoto && _titlePhoto.width > 0) {
    const iw = _titlePhoto.width, ih = _titlePhoto.height;
    const sc = Math.max(w / iw, h / ih);
    ctx.drawImage(_titlePhoto, w - iw * sc, (h - ih * sc) / 2, iw * sc, ih * sc);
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
  drawSigil(ctx, cx, y + sigilH / 2, sigilW);
  y += sigilH + 9;

  // 标题：叙体 + 熔金渐变 + 0.13em 字距（实色打底再叠渐变，和 CSS 一个思路）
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
  y += logoH + 15;

  // 分隔线 + ✦（.ts-rule）
  const ry = Math.round(y) + 0.5;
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
  y += 1 + 11;

  // 副标（只留一个钩子）
  ctx.fillStyle = 'rgba(214,219,230,0.7)';
  ctx.font = '12px sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(TITLE_TAGLINE, cx, y);
  ctx.textBaseline = 'alphabetic';
  y += descLh;

  // ---- 菜单 ----
  y += mainGap;
  const bx = cx - menuW / 2;
  const primaryId = hasSave ? 'btnContinue' : 'btnNew';
  drawTitleBtn(ctx, cx, bx, y, menuW, btnH, hasSave ? '继续游戏' : '开始游戏', hasSave ? 'play' : 'flame');
  _titleHitboxes.push({ id: primaryId, x: bx, y: y, w: menuW, h: btnH });
  y += btnH + btnGap;

  if (showNewRun) {
    ctx.fillStyle = 'rgba(154,165,184,0.8)';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('开新局 · 放弃当前进度', cx, y + 14);
    _titleHitboxes.push({ id: 'btnNewRun', x: bx, y: y, w: menuW, h: linkH });
    y += linkH + 4;
  }

  // 工具行：塔友榜 · 玩法（.ts-utils）
  const utilY = y + utilH / 2 + 2;
  ctx.font = '11.5px sans-serif';
  ctx.fillStyle = 'rgba(154,165,184,0.8)';
  ctx.textAlign = 'right';
  ctx.fillText('塔友榜', cx - 22, utilY);
  ctx.textAlign = 'left';
  ctx.fillText('玩法', cx + 22, utilY);
  ctx.fillStyle = 'rgba(154,165,184,0.35)';
  ctx.textAlign = 'center';
  ctx.fillText('·', cx, utilY - 1);
  _titleHitboxes.push({ id: 'btnBoard2', x: cx - 70, y: y, w: 48, h: utilH });
  _titleHitboxes.push({ id: 'btnHelp', x: cx + 22, y: y, w: 48, h: utilH });

  // ---- 顶栏：只有齿轮（.ts-chrome / .ts-gear） ----
  const gs = 40, gx = w - 14 - gs, gy = 12;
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
  _titleHitboxes.push({ id: 'btnTitleCfg', x: gx - 6, y: gy - 6, w: gs + 12, h: gs + 12 });

  // ---- 底部履历（.ts-meta #startEmber，首局为空） ----
  const ember = (textOf('startEmber') || '').trim();
  if (ember) {
    ctx.fillStyle = 'rgba(140,150,168,0.75)';
    ctx.font = '10.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ember.length > 30 ? ember.slice(0, 30) : ember, cx, h - 34);
  }
  ctx.textAlign = 'center';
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
  // 没有任何浮层时这里必须让位给标题屏——否则会拿暗幕把封面糊掉
  if (!overlayShown('towerOverlay') && !overlayShown('vowOverlay')) {
    paintTitle();
    return;
  }
  _titleHitboxes = [];
  const ctx = realCtx;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // 暗幕
  ctx.fillStyle = 'rgba(4,6,10,0.88)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';

  if (overlayShown('towerOverlay')) paintTowerScreen(ctx, w, h);
  else _towerHitboxes = [];

  if (overlayShown('vowOverlay')) paintVowScreen(ctx, w, h);
  else _vowHitboxes = [];
}

// 中文按字折行（canvas 没有 text-wrap，H5 的 balance 也做不到——这里只保证不超宽）
function wrapText(ctx, text, maxW, maxLines) {
  const out = [];
  let line = '';
  for (const ch of String(text)) {
    if (ch === '\n') { out.push(line); line = ''; continue; }
    const t = line + ch;
    if (ctx.measureText(t).width > maxW && line) { out.push(line); line = ch; } else line = t;
    if (maxLines && out.length >= maxLines) return out;
  }
  if (line) out.push(line);
  return out;
}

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
      id: c.id, st: c.st, x: x0, y: top, w: cardW, h: cardH,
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
  let y = Math.max(52, h * 0.075);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(232,196,106,0.9)';
  ctx.font = '12px sans-serif';
  drawTracked(ctx, (textOf('vowKicker') || '入 塔 立 誓').trim(), w / 2, y, 9);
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
      y: cy, h: cardH, x: x0, w: cardW, name: c.name,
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
  ctx.textBaseline = 'alphabetic';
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

// 统一重绘：标题 / 选塔 / 立誓 三态。点击后立刻调一次（别等 800ms 的 interval，
// 否则点完屏幕会停在上一个状态上）。
function repaintScreens() {
  const W = shim.window;
  const inGame = W.__tm && W.Engine && W.Engine.state && W.Engine.state();
  if (inGame) return;
  if (overlayShown('towerOverlay') || overlayShown('vowOverlay')) paintOverlays();
  else paintTitle();
}

// 标题帧保活 + 浮层状态帧：每 400ms 检查一次 DOM 状态，跟着 DOM 走
// （开局后 render.js 自己的 loop 会接管主 canvas 的连续绘制，这里只在标题/选塔/立誓时画）
setInterval(() => {
  const W = shim.window;
  const inGame = W.__tm && W.Engine && W.Engine.state && W.Engine.state();
  if (!inGame) repaintScreens();
}, 400);


// ---------- 3.8 开局后：主画布 = 贴棋盘 + 顶栏 HUD + 底部日志 ----------
// Renderer 在离屏 boardCanvas 里画棋盘（尺寸、帧率都由它自己管），这里每帧把它贴到主画布上，
// 再画 canvas 版顶栏/日志。顺序无所谓：哪怕我们比 Renderer 早一帧，看到的也只是上一帧（16ms）。
function gameState() {
  const W = shim.window;
  return (W.__tm && W.Engine && W.Engine.state) ? W.Engine.state() : null;
}

function paintHud(ctx, w, h) {
  // 顶栏
  const g1 = ctx.createLinearGradient(0, 0, 0, HUD_H);
  g1.addColorStop(0, 'rgba(12,15,22,0.98)');
  g1.addColorStop(1, 'rgba(7,9,14,0.98)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, HUD_H);
  ctx.fillStyle = 'rgba(232,196,106,0.18)';
  ctx.fillRect(0, HUD_H - 1, w, 1);

  const floorName = textOf('floorName') || '';
  const ky = textOf('keyY'), kr = textOf('keyR');
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e8c46a';
  ctx.font = '600 14px sans-serif';
  ctx.fillText(floorName, 14, 28);

  // 钥匙只在有钥匙时出现（黄/红各一个数）
  ctx.textAlign = 'right';
  ctx.font = '12px sans-serif';
  let kx = w - 14;
  if (String(kr) && String(kr) !== '0') { ctx.fillStyle = '#e06a6a'; ctx.fillText('红 ' + kr, kx, 28); kx -= 52; }
  if (String(ky) && String(ky) !== '0') { ctx.fillStyle = '#e8c46a'; ctx.fillText('黄 ' + ky, kx, 28); }

  // 属性行：攻 / 防 / 金 / 等级
  ctx.textAlign = 'left';
  ctx.font = '12px sans-serif';
  const stats = [['攻', textOf('statAtk'), '#e0a56a'], ['防', textOf('statDef'), '#9fb0c8'],
    ['金', textOf('statGold'), '#e8c46a'], ['', textOf('statLv'), '#8b93a5']];
  let x = 14;
  for (const [label, val, color] of stats) {
    if (val === '' || val === undefined) continue;
    const txt = label ? label + ' ' + val : String(val);
    ctx.fillStyle = color;
    ctx.fillText(txt, x, 54);
    x += ctx.measureText(txt).width + 16;
  }

  // 底部日志：只留最后一行（H5 那种可滚动日志在 canvas 里没有意义）
  const log = textOf('log');
  ctx.fillStyle = 'rgba(7,9,14,0.95)';
  ctx.fillRect(0, h - FOOT_H, w, FOOT_H);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(0, h - FOOT_H, w, 1);
  // shim 的父节点不会聚合子节点文本，textContent 常是空的——退回去剥 innerHTML 的标签
  const raw = String(log || '').trim() || String((_ov('log') && _ov('log').innerHTML) || '')
    .replace(/<[^>]*>/g, '\n');
  if (raw) {
    const lines = raw.split('\n').map((x) => x.trim()).filter(Boolean);
    const last = lines[lines.length - 1] || '';
    ctx.fillStyle = '#8b93a5';
    ctx.font = '11.5px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(last.length > 26 ? last.slice(0, 26) + '…' : last, 14, h - FOOT_H + 24);
  }
}

function paintGameFrame() {
  const g2 = shim.gameScreen();
  const w = g2.w, h = g2.h;
  // 清屏走设备像素空间：离屏棋盘是 dpr 放大的，1:1 贴上去最清晰
  realCtx.setTransform(1, 0, 0, 1, 0, 0);
  realCtx.fillStyle = '#07090f';
  realCtx.fillRect(0, 0, w * DPR, h * DPR);

  const bb = layoutBox();
  const bw = boardCanvas.width / DPR, bh = boardCanvas.height / DPR;
  if (bw > 0 && bh > 0) {
    // 棋盘在中区居中（H5 是 CSS flex 居中，canvas 里得自己算）
    const ox = bb.x + Math.max(0, (bb.w - bw) / 2);
    const oy = bb.y + Math.max(0, (bb.h - bh) / 2);
    try { realCtx.drawImage(boardCanvas, ox * DPR, oy * DPR, bw * DPR, bh * DPR); } catch (e) {}
  }

  realCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
  paintHud(realCtx, w, h);
}

// 开局后的合成循环。标题/选塔/立誓阶段完全不碰主画布（那几屏自己会画）。
let _frameOn = false;
function startFrameLoop() {
  if (_frameOn) return;
  _frameOn = true;
  // 量具（tools/wxgame-shot.js）里必须限帧：无限定时器链会让 headless Chrome 永远等不到 idle，
  // 截图/取 DOM 全被卡死。真机不设这个上限。
  const cap = typeof globalThis.__TM_FRAME_CAP__ === 'number' ? globalThis.__TM_FRAME_CAP__ : Infinity;
  let frames = 0;
  const tick = () => {
    try { if (gameState()) paintGameFrame(); } catch (e) {}
    if (++frames >= cap) return;
    // 用 setTimeout 而不是 rAF：部分机型切后台再回来 rAF 会停摆，棋盘就冻住了
    setTimeout(tick, 16);
  };
  tick();
}
startFrameLoop();

// ---------- 4. 首帧兜底渲染 ----------
// H5 的 render.js 自带 rAF 循环；若 boot 未跑起来，这里保证屏幕不是纯黑
setTimeout(() => {
  // bundle 若已接管渲染，这里再画一次也只是重复首帧，无副作用
}, 100);

// ---------- 5. 热区读数（只给本地冒烟用）----------
// 真机不需要；冒烟脚本靠它按「当前这屏真实热区」去点，而不是写死坐标——
// 布局一改（多半是改了 CSS 又同步改 paintTitle），写死坐标的冒烟会假红或假绿。
globalThis.__TM_HITBOXES__ = () => ({ title: _titleHitboxes, tower: _towerHitboxes, vow: _vowHitboxes });
