// 画布中文折行（2026-12-14 15:0x 从 main-entry.js 抽成纯函数）
//
// 为什么单独成模块：全项目原来有**三份**逐字折行——`wrapText`（多数屏）+ 路遇面板正文
// + 路遇选项说明各写了一遍 `for (const ch of text)`。三份都缺同一件事：**避头尾**。
// 实拍（0.5.112 序章）：「第九十八个去救她的勇者／，昨天也死在了塔里」——逗号被甩到行首，
// 读起来像排版坏了。H5 那边是 CSS（`pre-wrap` + `text-wrap: pretty`），浏览器默认做避头尾，
// 只有画布这版是手折行 ⇒ 必须自己做。
//
// 抽出来的第二个理由：判据要能在 Node 里跑。这条规则的真身是「折完之后每一行的第一个字
// 不许是收尾标点」，喂一个假 ctx 就能判；埋在 main-entry（要用整份 bundle + DOM shim 才加载）
// 里就只能靠截图人眼比。
//
// 口径（与 CSS 默认的 `line-break: normal` 对齐）：
// - 行首禁则：收尾类标点不许起行；
// - 行尾禁则：开括号/开引号不许压行尾（`（` 落在行尾，下一行开头就成了正文孤悬）；
// - 挪法：把上一行最后一个字一起带下来（单字行不动，否则会折出空行）。
// 字数守恒、不超宽两条老约束不变；到 `maxLines` 仍补「…」（12-13 那条，别回退成静默吞字）。

// 不许出现在行首（收尾标点 / 闭括号 / 百分号 / 常见半角标点）
// 2026-12-14 22:0x：补全角「％」「‰」「°」「℃」——`GLUE_UNIT` 只负责「连着数字一起挪」，
// 起不起行由这张表说了算；漏登记就等于那个符号压根可以起行，单位规则再聪明也轮不到它。
const NO_LINE_START = '，。、；：！？）〕】》」』”’～·%,.;:!?)]}％‰°℃';
// 不许压在行尾：开括号 / 开引号，外加**破折号与省略号**——这两个是「两个码位拼一个标点」，
// 留在行尾等于被拆到两行（实拍序列：只带一个「—」下来，第 3 行仍以「—」起行）。
// 整对带到下一行后，行首出现「——」「……」是正常的，不算违规。
// 2026-12-16 15:0x：补「×」（乘号压在行尾＝「走路 ×」／「0.65）」把倍数拆成两行，实拍 320 档设置「快速模式」）。
// 宁可整枚乘号带到下一行跟读数走，也不让它孤零零收尾。
const NO_LINE_END = '（〔【《「『“‘([{—…×';

// 单位类符号（2026-12-14 22:0x）：它们除了不许起行，还**不许和自己前面那个数拆开**。
// 实拍（0.5.123 重看提示·格挡那条）：第一行收在「…承伤 −45」，第二行以「%。这座塔里…」起行——
// 挪字规则挪了**一个**字（%），把读数拆成了「45」和「%」。挪法改成「数一起走」。
const GLUE_UNIT = '％%‰°';
// 能与单位贴着一起走的前半截（数字、小数点、千分位、正负号）
const GLUE_PREV = /[0-9０-９.,+\-−]/;

// 把行尾那一截挪到下一行。行里至少要留一个字（留一个空行比标点起行更糟）。
// `whole`=true 时从单位往前把整个读数（`−45%`）一起带下来；末尾再兜一条不变量：
// **带下来那一截自己的第一个字也不许是行首禁则字**——否则「挪了一个字」只是把违规平移了一行
// （实拍就是它：带下来的是「%」，「%。」照样起行）。
function pullDown(line, whole) {
  if (line.length < 2) return { keep: line, carry: '' };
  let n = 1;
  if (whole) {
    while (n < line.length && GLUE_PREV.test(line[line.length - 1 - n])) n++;
  }
  while (n < line.length - 1 && NO_LINE_START.indexOf(line[line.length - n]) >= 0) n++;
  // 数字不许被劈开（2026-12-16 15:0x）：带下来那截以数字/小数点起头时，把前面连着的一整串数一起带走。
  // 实拍 320×480 设置「快速模式」（8.5px 两行）：断在「0.65）」的「）」上，行首禁则只挪走「5」→「0.6」／「5）」。
  if (/[0-9０-９.]/.test(line[line.length - n])) {
    while (n < line.length - 1 && /[0-9０-９.]/.test(line[line.length - n - 1])) n++;
  }
  // 对称兜底（2026-12-16 15:0x）：**留下的那一截末字也不许是行尾禁则字**，是就一并带走。
  // 实拍（320 档设置「快速模式」120px 格）：断点落在「×0.」的「.」上（行首禁则把「0」挪下来），
  // 行尾就剩一枚孤零零的「×」——「走路 ×」／「0.65）」。把「×」也带下来成「×0.65）」。
  while (n < line.length - 1 && NO_LINE_END.indexOf(line[line.length - n - 1]) >= 0) n++;
  if (n >= line.length) n = line.length - 1;      // 整行都是数字（「12345」）时至少留一个字，别折出空行
  return { keep: line.slice(0, -n), carry: line.slice(-n) };
}

function wrapText(ctx, text, maxW, maxLines) {
  const src = String(text);
  const out = [];
  let line = '';
  let cutAt = -1;                       // 被 maxLines 叫停时，剩下的那截从这里开始
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\n') { out.push(line); line = ''; continue; }
    const t = line + ch;
    if (ctx.measureText(t).width > maxW && line) {
      // 避头尾：这一行要收尾了，看它的末字与下一行的首字。
      // 2026-12-16 15:0x：数字中间断行（末字是数字/小数点、首字也是）同样要挪——把整串读数一起带下去。
      let carry = '';
      const last = line[line.length - 1];
      const numBreak = /[0-9０-９.]/.test(ch) && /[0-9０-９.]/.test(last);
      if (NO_LINE_START.indexOf(ch) >= 0 || NO_LINE_END.indexOf(last) >= 0 || numBreak) {
        const p = pullDown(line, GLUE_UNIT.indexOf(ch) >= 0 || GLUE_UNIT.indexOf(last) >= 0);
        line = p.keep;
        carry = p.carry;
      }
      out.push(line);
      line = carry + ch;
    } else line = t;
    if (maxLines && out.length >= maxLines) { cutAt = i + 1; break; }
  }
  const rest = line + (cutAt >= 0 ? src.slice(cutAt) : '');
  if (line && cutAt < 0) out.push(line);
  // 到 maxLines 上限时**不再静默吞字**（2026-12-13）：以前多出来的字直接消失，
  // 玩家读到的是半句而看不出被截过。末行补「…」——补不下就一个字一个字往回退，
  // 宁可少一个字的正文也不越出 maxW。
  if (cutAt >= 0 && out.length && /\S/.test(rest)) {
    let last = out[out.length - 1];
    while (last.length && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
    // 2026-12-14 22:0x：缩完字之后**再**摘一次收尾破折号——实拍重看提示末行印成
    // 「…也没有第二本盾谱——…」：破折号本身就是「话没说完」，后面再叠省略号＝同一句说了两次截断。
    // 顺序不能反：先摘再缩，会把「——省」里的「省」缩掉，破折号又露回行尾（第一次就踩了这个）。
    const trimmed = last.replace(/[—]+$/, '');
    if (trimmed) last = trimmed;
    out[out.length - 1] = last + '…';
  }
  return out;
}

// 末行太短就收窄可用宽度重新折（只认「没吞字」且末行更长的那版）——
// 320 宽实拍时「旧数值版本」那句折出第三行只剩「吧。」，看着像被截断。
function wrapBalanced(ctx, text, maxW, maxLines) {
  const t = String(text);
  let lines = wrapText(ctx, t, maxW, maxLines);
  if (lines.length < 2) return lines;
  for (let k = 1; k <= 4; k++) {
    const last = lines[lines.length - 1];
    if (last.length > 4) break;
    const alt = wrapText(ctx, t, Math.round(maxW * (1 - 0.07 * k)), maxLines);
    if (alt.join('').length === t.length && alt[alt.length - 1].length > last.length) lines = alt;
  }
  return lines;
}

module.exports = { NO_LINE_START, NO_LINE_END, GLUE_UNIT, GLUE_PREV, pullDown, wrapText, wrapBalanced };
