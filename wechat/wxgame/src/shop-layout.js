// 画布货架的行高（2026-12-13 17:0x；18:0x 补「窄屏压扁」这一档）
//
// 单独成模块的唯一理由：这里藏着「这台秤的第 6 件会不会被静默丢掉」的判据，
// 而画布截图量的是**渲染分支**——烘焙底图没加载时 `paintShopBaked` 压根不跑（走兜底 painter），
// 探针在那种环境里给出的绿/红都不作数（12-04 12:0x 剪影探针假红同族）。
// 抽成纯函数后，Node 里直接喂典型面积/件数就能判，与管线无关。
//
// 布局口径：内容区先扣掉顶留白、底留白与「更多货」折叠行，剩下的按件数均分。
// 行高夹两端：58（再高就是浪费一屏）/ 30（三行字的下限）/ 24（两行字的「压缩档」）。
// 压缩档的来由（2026-12-13 18:0x）：底图是 390×844 设计坐标、被拉伸到实际屏，320×568 上
// 纵向只剩 0.67 ⇒ 内容区 168px。6 件按 30 算要 204px，放不下 ⇒ 最后一件又会被 break 掉。
// 这一档**同时**要求画布少画第三行（效果说明，见 main-entry 的 `compact`），
// 换「六件都在、都能买」，而不是「六件里少一件」。
const PAD_TOP = 14;
const PAD_BOTTOM = 10;
const ROW_MAX = 58;
const ROW_MIN = 24;

function rowH(areaH, count, moreH) {
  const n = Math.max(1, count | 0);
  const avail = Math.max(0, (areaH | 0) - PAD_TOP - PAD_BOTTOM - (moreH | 0));
  return Math.min(ROW_MAX, Math.max(ROW_MIN, Math.floor(avail / n)));
}

// 压缩档：行高不足 30 ⇒ 只排两行字（名字 + 价钱），把效果说明让出去。
// 判据挂行高而不是挂屏宽——屏宽不是原因，压扁后的内容区高度才是。
function compact(h) { return h < 30; }

// 「这些件数在这么高的内容区里放得下吗」——放不下就说明还会有货被丢掉（只允许 1px 取整误差）
function fits(areaH, count, moreH) {
  const n = Math.max(1, count | 0);
  const need = rowH(areaH, count, moreH) * n + PAD_TOP + PAD_BOTTOM + (moreH | 0);
  return need <= Math.max(0, areaH | 0) + 1;
}

module.exports = { rowH, fits, compact, PAD_TOP, PAD_BOTTOM, ROW_MAX, ROW_MIN };
