// 烘焙底图的坐标换算（2026-12-13 18:0x 自动轮）
// ─ why ─
// `screen-bake.js` 里的坐标是**拍图那一刻的屏**（390×844 @2x），而 `drawBaked` 把底图**拉伸**
// 到当前画布（w×h）。rects 若照设计坐标原样用，就只有正好 390 宽的机器是对的：
//   · 320×568：货架整块从面板底缘往下画、压住「离开商店」、尾行出屏（17:0x 实拍）；
//   · 360/430 这类屏：字与热区相对画出来的边框偏 8%…10%（点按钮点不准）。
// 所以换算只做一次、放在这里，下游（绘制 / 热区登记 / 点击派发 / 探针读数）读同一份 rects，
// 谁都不必自己记得乘系数——两处各乘一遍是这类错位最常见的来路。
// 纯函数、无 canvas 依赖 ⇒ Node 里可直接单测（tools/code-test.js）。
'use strict';

// 设计尺寸兜底：拍图脚本写死 390×844（tools/wxgame-bake.js:119-120）
const DESIGN_W = 390;
const DESIGN_H = 844;

// 画布 w×h 相对设计尺寸的系数。hudStrip 是「只有顶栏那一条」的图，它的高度由 HUD_H 决定
// （底图按 w × HUD_H 画），所以纵向系数用 HUD_H / 设计高，而不是整屏高。
function factors(w, h, dw, dh) {
  const DW = dw || DESIGN_W;
  const DH = dh || DESIGN_H;
  return { kx: w / DW, ky: h / DH };
}

// 按系数换一份新 rect（不改入参：设计坐标那份要留着反复算）
function scaleRects(rects, kx, ky) {
  return (rects || []).map((r) => Object.assign({}, r, {
    x: (r.x || 0) * kx,
    y: (r.y || 0) * ky,
    w: (r.w || 0) * kx,
    h: (r.h || 0) * ky,
  }));
}

// 就地换算一整份 screen-bake 表。幂等：设计坐标另存一份（`s.design`/`s.dw`/`s.dh`），
// 每次从它重算 ⇒ 屏宽变了再调一遍也不会叠乘。
// hudH：顶栏实际绘制高度（= HUD_H）；不传则用 hudStrip 自己的设计高（纵向系数 1）。
function applyAll(screens, w, h, hudH) {
  const done = [];
  for (const id of Object.keys(screens || {})) {
    const s = screens[id];
    if (!s || !Array.isArray(s.rects)) continue;
    if (!Array.isArray(s.design)) {
      s.design = s.rects.map((r) => Object.assign({}, r));
      s.dw = s.w || DESIGN_W;
      s.dh = s.h || DESIGN_H;
    }
    const th = id === 'hudStrip' ? (hudH || s.dh) : h;
    const k = factors(w, th, s.dw, s.dh);
    s.rects = scaleRects(s.design, k.kx, k.ky);
    s.kx = k.kx;
    s.ky = k.ky;
    done.push(id);
  }
  return done;
}

module.exports = { DESIGN_W, DESIGN_H, factors, scaleRects, applyAll };
