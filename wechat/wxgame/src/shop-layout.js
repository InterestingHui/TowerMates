// 画布货架的行高（2026-12-13 17:0x）
//
// 单独成模块的唯一理由：这里藏着「这台秤的第 6 件会不会被静默丢掉」的判据，
// 而画布截图量的是**渲染分支**——烘焙底图没加载时 `paintShopBaked` 压根不跑（走兜底 painter），
// 探针在那种环境里给出的绿/红都不作数（12-04 12:0x 剪影探针假红同族）。
// 抽成纯函数后，Node 里直接喂典型面积/件数就能判，与管线无关。
//
// 布局口径：内容区先扣掉顶留白、底留白与「更多货」折叠行，剩下的按件数均分；
// 行高只夹 30（再矮三行字就压成一团）与 58（再高就是浪费一屏）两端。
const PAD_TOP = 14;
const PAD_BOTTOM = 10;
const ROW_MAX = 58;
const ROW_MIN = 30;

function rowH(areaH, count, moreH) {
  const n = Math.max(1, count | 0);
  const avail = Math.max(0, (areaH | 0) - PAD_TOP - PAD_BOTTOM - (moreH | 0));
  return Math.min(ROW_MAX, Math.max(ROW_MIN, Math.floor(avail / n)));
}

// 「这些件数在这么高的内容区里放得下吗」——放不下就说明还会有货被丢掉（只允许 1px 取整误差）
function fits(areaH, count, moreH) {
  const n = Math.max(1, count | 0);
  const need = rowH(areaH, count, moreH) * n + PAD_TOP + PAD_BOTTOM + (moreH | 0);
  return need <= Math.max(0, areaH | 0) + 1;
}

module.exports = { rowH, fits, PAD_TOP, PAD_BOTTOM, ROW_MAX, ROW_MIN };
