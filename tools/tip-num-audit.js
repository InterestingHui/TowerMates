// 层入场卡「直报数值」对账：文案里写死的怪血/攻/防 vs 玩家真正看到的那一层数值（monAt）。
// 为什么要它：tips 是手写中文数（「断簧犬一百二十二点攻」），而 monAt 会按 FLOOR_DEF_REF 抬 atk、
// 按 FLOOR_ATK_REF 抬 hp —— 12-12 全塔生效、12-14 10:0x 重标之后，同一只怪在无名塔里的 atk
// 比表值高 16 点（39 层 122 → 147）。玩家照着卡面算出来的账是错的，而这一层此前没有任何闸门会红。
// 归口：层卡直接引用 `D.cnNum(D.monAt(ch, fi).atk)` 现算，别写字面值（见 data.js 两处 断簧犬）。
// 用法：node tools/tip-num-audit.js（code-test 也 require 本文件的 scan()，漂移会直接让闸门红）
const DIG = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNIT = { 十: 10, 百: 100, 千: 1000 };
// 中文数 → 整数（够用版：零/一…十/两/百/千；也认阿拉伯数）
function cn2n(s) {
  if (/^\d+$/.test(s)) return +s;
  let total = 0, num = 0;
  for (const c of s) {
    if (c in DIG) num = DIG[c];
    else if (c in UNIT) { total += (num || 1) * UNIT[c]; num = 0; }
    else return NaN;
  }
  return total + num;
}
const NUM = '([0-9]+|[零一二两三四五六七八九十百千]+)';
const KEYNAME = { atk: '攻', def: '防', hp: '血' };

// 扫一遍全塔层卡：返回 { claims, bad }
// 归属规则：一条「N 点攻/防、N 血」归给**它前面最近的那只怪名**（同一句内），
// 「几十点血」「十来点攻」这类约数不算（前面挂着 几/多/数/来）。
function scan(D) {
  const names = Object.keys(D.monsters)
    .map((ch) => ({ ch, name: D.monsters[ch].name }))
    .sort((a, b) => b.name.length - a.name.length);
  const claims = [];
  D.floors.forEach((f, fi) => {
    const text = [f.tip || '', f.echo || ''].join('｜');
    if (!text.trim()) return;
    const present = [...new Set(f.map.join('').split(''))].filter((ch) => D.monsters[ch]);
    if (!present.length) return;
    // 名字位置表（同一只怪可能在一句里出现两次，逐次记账）
    const at = [];
    present.forEach((ch) => {
      let i = text.indexOf(D.monsters[ch].name);
      while (i >= 0) {
        at.push({ ch, i });
        i = text.indexOf(D.monsters[ch].name, i + 1);
      }
    });
    if (!at.length) return;
    at.sort((a, b) => a.i - b.i);
    // 数值前面不许再挂数字（否则「十六点防」会被前缀吞掉「十」读成 6）
    const re = new RegExp('(?<![零一二两三四五六七八九十百千0-9])' + NUM + '点?(攻|防|血)', 'g');
    let hit;
    while ((hit = re.exec(text))) {
      const full = hit[0];
      if (/[几多数来]$/.test(text.slice(Math.max(0, hit.index - 1), hit.index))) continue;   // 约数：几十点血
      const v = cn2n(hit[1]);
      if (!Number.isFinite(v)) continue;
      // 本句内、这条数值之前最近的那只怪
      const owner = at.filter((a) => a.i <= hit.index).pop();
      if (!owner) continue;
      if (/[。；]/.test(text.slice(owner.i, hit.index))) continue;   // 已经换句了，别跨句认领
      const key = hit[2] === '攻' ? 'atk' : hit[2] === '防' ? 'def' : 'hp';
      const real = D.monAt(owner.ch, fi);
      const base = D.monsters[owner.ch];
      claims.push({
        fi: fi + 1, floor: f.name, mon: base.name, ch: owner.ch, key,
        said: v, truth: real[key], base: base[key], ok: v === real[key],
      });
    }
  });
  return { claims, bad: claims.filter((c) => !c.ok) };
}

// ---------- 第二类：只数 / 钥匙 / 门（2026-12-14 14:0x） ----------
// 同一个「文案与地图脱钩」的坑还有另外两种对象：怪有几只、这层几把钥匙几扇门。
// 判据只有一条：文案里的数 == 本层地图上该类砖的个数；**不写颜色就按该类合计**
// （「六把钥匙」在本层另有红钥匙时就是少说了两把——要么改口「六把黄钥匙」，要么把红的说出来）。
// 否定句「一扇门都没有」本身是「0 个」的声明，按 0 对账，否则这一族全部假红。
const CN_NUM = '(?:[0-9]+|[零一二两三四五六七八九十百千]+)';
function scanCounts(D) {
  const names = Object.keys(D.monsters)
    .map((ch) => ({ ch, name: D.monsters[ch].name }))
    .sort((a, b) => b.name.length - a.name.length);            // 长名在前，别让「灰僧」抢先吃「灰烬僧」
  const alt = names.map((n) => n.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const claims = [];
  D.floors.forEach((f, fi) => {
    const text = [f.tip || '', f.echo || ''].join('｜');
    if (!text.trim()) return;
    const chars = f.map.join('');
    const n = (ch) => chars.split(ch).length - 1;
    const present = [...new Set(chars.split(''))].filter((ch) => D.monsters[ch]);
    const totMon = present.reduce((a, ch) => a + n(ch), 0);
    const need = { 黄钥匙: n('k'), 红钥匙: n('L'), 黄门: n('y'), 红门: n('r') };
    need['钥匙'] = need['黄钥匙'] + need['红钥匙'];
    need['门'] = need['黄门'] + need['红门'];
    const push = (kind, label, said, truth, m) => {
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 3);
      const neg = /^(都|也)?没有/.test(after);                  // 「一扇门都没有」＝声明 0 个
      const want = neg ? 0 : said;
      claims.push({ fi: fi + 1, floor: f.name, kind, label, said: want, truth, ok: want === truth });
    };
    let re = new RegExp('(?<![零一二两三四五六七八九十百千0-9])(' + CN_NUM + ')只(' + alt + ')', 'g'), m;
    while ((m = re.exec(text))) {
      const nm = names.find((x) => x.name === m[2]);
      push('只数', m[2], cn2n(m[1]), n(nm.ch), m);
    }
    re = new RegExp('(?<![零一二两三四五六七八九十百千0-9])(' + CN_NUM + ')只怪(?!名)', 'g');
    while ((m = re.exec(text))) push('怪总数', '怪', cn2n(m[1]), totMon, m);
    // 正装「九把黄钥匙」「六扇门」与倒装「钥匙十一把」「黄门九扇」两种语序都要认
    re = new RegExp('(?<![零一二两三四五六七八九十百千0-9])(' + CN_NUM + ')把(黄|红)?钥匙', 'g');
    while ((m = re.exec(text))) push('钥匙', (m[2] || '') + '钥匙', cn2n(m[1]), need[(m[2] || '') + '钥匙'], m);
    re = new RegExp('(黄|红)?钥匙(?:只有|只剩|只补)?(' + CN_NUM + ')把', 'g');
    while ((m = re.exec(text))) push('钥匙', (m[1] || '') + '钥匙', cn2n(m[2]), need[(m[1] || '') + '钥匙'], m);
    re = new RegExp('(?<![零一二两三四五六七八九十百千0-9])(' + CN_NUM + ')扇(黄|红)?门', 'g');
    while ((m = re.exec(text))) push('门', (m[2] || '') + '门', cn2n(m[1]), need[(m[2] || '') + '门'], m);
    re = new RegExp('(黄|红)?门(?:只有|只剩)?(' + CN_NUM + ')扇', 'g');
    while ((m = re.exec(text))) push('门', (m[1] || '') + '门', cn2n(m[2]), need[(m[1] || '') + '门'], m);
  });
  return { claims, bad: claims.filter((c) => !c.ok) };
}

module.exports = { scan, scanCounts, cn2n };

if (require.main === module) {
  global.window = global;
  require('../js/data.js');
  const D = global.GAME_DATA;
  const { claims, bad } = scan(D);
  console.log(`扫到 ${claims.length} 条直报数值（${new Set(claims.map((c) => c.fi)).size} 层）`);
  claims.forEach((c) => {
    const tag = c.ok ? '✓' : '✗';
    const drift = c.ok ? '' : `  ← 表值 ${c.base}，本层真值 ${c.truth}（写的是 ${c.said === c.base ? '表值' : '两边都不是'}）`;
    console.log(`${tag} 第 ${c.fi} 层 ${c.floor}｜${c.mon} ${KEYNAME[c.key]}：文案 ${c.said}，本层 ${c.truth}${drift}`);
  });
  console.log(bad.length ? `\n✗ 漂移 ${bad.length} 条` : '\n✓ 数值全部对得上');

  const C = scanCounts(D);
  console.log(`\n扫到 ${C.claims.length} 条「只数 / 钥匙 / 门」（${new Set(C.claims.map((c) => c.fi)).size} 层）`);
  C.claims.forEach((c) => {
    console.log(`${c.ok ? '✓' : '✗'} 第 ${c.fi} 层 ${c.floor}｜${c.kind}「${c.said} ${c.label}」，本层 ${c.truth}`);
  });
  console.log(C.bad.length ? `\n✗ 数量漂移 ${C.bad.length} 条` : '\n✓ 数量全部对得上');
  process.exit(bad.length || C.bad.length ? 1 : 0);
}
