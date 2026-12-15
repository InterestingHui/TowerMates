// 路遇选项那行小字的宽度适配（2026-12-11 23:0x）
//
// 旧的写法是 `note.slice(0, 26)` —— 定长截断。26 是按 390 宽、12px 调的，于是两件事：
//   ①长句被砍掉尾巴，而且**没有省略号**，玩家读到的是半句报价；
//   ②12-11 23:0x 把「回复 20% 生命」换成「回复 20 生命（20%）」之后，最长那句
//     「还差 1 金 · 金币 −1，随他哼的歌回 20 生命（8%）」有 31 字 ⇒ 必然被砍。
// 这里按**实测宽度**缩字号（12→10），缩到最小还放不下才收字并补「…」，
// 保证「回去多少」这个数字永远不会被砍掉——砍数字等于把报价变成空话。
//
// 纯函数：`measure(text, size)` 由调用方注入（浏览器里是 ctx.measureText），
// 所以 Node 里可以直接喂一个字宽表做单测。

const SIZES = [12, 11.5, 11, 10.5, 10];

function pickNote(text, availW, measure) {
  const t = String(text == null ? '' : text);
  if (!t) return { text: '', size: SIZES[0] };
  const w = Number(availW) || 0;
  if (typeof measure !== 'function' || w <= 0) return { text: t, size: SIZES[0] };
  for (const size of SIZES) {
    if (measure(t, size) <= w) return { text: t, size };
  }
  const size = SIZES[SIZES.length - 1];
  let cut = t;
  while (cut.length && measure(cut + '…', size) > w) cut = cut.slice(0, -1);
  return { text: cut ? cut + '…' : '', size };
}

// 单行按实测宽度截断并补「…」（2026-12-15 12:0x）。
// 榜的画布端原来有两套「while 缩字再补 …」（页脚码/无码占位）和一套「只 slice 不补 …」（勇者列
// 名字——320 档把「第八位勇者·川」砍成「第八位」且没有任何截断信号）。收成一份纯函数：
// `measure(候选串)` 由调用方注入（浏览器里是 ctx.measureText(x).width），保持「截断必带…」。
function fitEllipsis(text, availW, measure) {
  const t = String(text == null ? '' : text);
  const w = Number(availW) || 0;
  if (!t || w <= 0 || typeof measure !== 'function' || measure(t) <= w) return t;
  let cut = t;
  while (cut.length && measure(cut + '…') > w) cut = cut.slice(0, -1);
  return cut ? cut + '…' : '';
}

module.exports = { pickNote, fitEllipsis, SIZES };
