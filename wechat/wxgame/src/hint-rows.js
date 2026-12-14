// 重看提示（设置 → 重看提示）的列表解析：把 `#hbList.innerHTML` 拆成「组标题」与「一条台词」。
//
// ─ why 单独一个模块 ─
// 2026-12-14 21:0x 第一次给这一屏拍画布截图（`tools/wxgame-shot.js --stage=hintbook`）：
// 屏上是一面**七行大字墙**，因为 `paintBakedGeneric` 只认 `elemText(容器)` —— 那是整棵子树
// 拍平成一段话，于是「常规提示 / 精灵 / 别急着往上冲…」21 条台词连着三个组标题变成 5768 字，
// 被塞进 hbList 那个 316×439 的矩形里折 6 行、行距按 `r.h/6 ≈ 73px` 摊开。
//
// 抽成纯函数（不碰 DOM、不碰 canvas）的理由和 `text-wrap.js` 一样：判据要能在 Node 里跑。
// 埋在 main-entry 里就只能靠人眼看截图——这一屏恰恰就是从建屏起零截图、错了很久没人发现的那类。
//
// 入参是**字符串**（`el._innerHTML || el.innerHTML`），不是元素：shim 的节点会把最后赋进去的
// 字符串留着，而 `elemText` 那条路会把它拍平——本模块存在的意义就是这个区别。
'use strict';

// 五个体量最小的实体，够用即可（H5 写 data-text 时只转 `"`，其余由 richHtml 产出标签）
function ent(s) {
  return String(s == null ? '' : s)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

const strip = (s) => ent(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// H5 的强调是 `**…**` → `<strong>`（main.js `richHtml`，只认这一种）。画布端没有富文本层，
// 第一版直接把 `data-text` 画出来 ⇒ 屏上印着「人会**自己绕路走过去**」（实拍）。
// 这里把标记去掉：强调在画布版降级成纯文字，总比在正文里露出排版符号强。
const unBold = (s) => String(s || '').replace(/\*\*([^*]+)\*\*/g, '$1');

// 返回：`[{g:'组标题'}]` 或 `[{key:'.hb-item#n', who:'精灵', t:'台词', unseen:bool}]`，顺序即 DOM 顺序。
// `key` 与 `dynButtons()` 的口径一致（同名 class 的第 n 个，从 0 起），点击时才找得回那个节点。
function parseHintRows(html) {
  const src = String(html || '');
  const out = [];
  const re = /<div[^>]*class="[^"]*\bhb-group\b[^"]*"[^>]*>([\s\S]*?)<\/div>|<button([^>]*)>([\s\S]*?)<\/button>/g;
  let m;
  let idx = 0;
  while ((m = re.exec(src))) {
    if (m[1] != null) {
      const g = strip(m[1]);
      if (g) out.push({ g });
      continue;
    }
    const attrs = m[2] || '';
    const body = m[3] || '';
    const whoM = body.match(/class="hb-who"[^>]*>([\s\S]*?)<\/span>/);
    const txtAttr = (attrs.match(/data-text="([^"]*)"/) || [])[1];
    // data-text 是 main.js 填好占位符之后那份（`{compass}` 之类已现算），优先用它；
    // 没有就退回按钮正文（who 那一截会被剥掉，但总比空着强）。
    const t = unBold(txtAttr != null && txtAttr !== '' ? ent(txtAttr) : strip(String(body).replace(/<span[^>]*class="hb-who"[^>]*>[\s\S]*?<\/span>/, '')));
    out.push({
      key: '.hb-item#' + idx,
      who: whoM ? strip(whoM[1]) : '',
      t,
      unseen: /\bunseen\b/.test(attrs),
      group: ent((attrs.match(/data-group="([^"]*)"/) || [])[1] || ''),
    });
    idx++;
  }
  return out;
}

module.exports = { parseHintRows, ent };

