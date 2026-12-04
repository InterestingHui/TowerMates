// 重写 plans.js 的 auto 段（2026-12-03 节奏重做）。
//
// 为什么用脚本：46 层 × 每层 4~5 种怪的比例，手写 200 多个数字必然对不齐。
// 这里按「节奏表」给每层定 beat（sweep/new/spike/rest/boss/lock），
// 再按塔的怪物生态自动展开成 { 字符: 数量 }，并把 beat 标进设计卡。
//
// 用法：node tools/replan.js            只打印将要写入的 46 行
//       node tools/replan.js --write    写入 tools/plans.js
const fs = require('fs');
const path = require('path');

// ---- 每座塔的怪物生态（按角色）----
// 数组顺序 = 强度序（弱→强）。配比 4:3:2:1 取前 4 种；不足 4 种时重复使用。
const ECO = {
  rust: ['t', 'i', 'z', '{', '}'],                   // 锈鼠 猎犬+先攻 / 铁屑虫 猎犬 / 咬铁 甲虫 / 锈壳 石像 / 锈牙 拳手
  ash: ['e', 'q', ':', ',', ';'],                    // 灰蛾 / 炉壳 / 灰壳 石像 / 灰烬僧 法师 / 炉爪 拳手
  bell: ['w', 'g', '[', '^', ']', '_'],              // 摆锤 / 停摆鸦 / 钟壳 / 齿轮人 / 钟妖僧 / 发条犬
  // 2026-12-04：`3`（无面者）和 `-`（香灰僧）原来只隔一格，而角色窗口宽 5 格——
  // 于是每一层的窗口都同时罩住两个「无视防御」的法师，一层能出 5 只（34 层实测）。
  // 法师只能硬吃，一层超过 2 只玩家就没有应对手段。把香灰僧挪到阵容末尾，隔开。
  main: ['`', 'I', '2', '%', '3', '+', '1', '4', '5', '6', '=', '-', '*'],
};

// ---- 46 层节奏表 ----
// beat:
//   sweep  横扫层：Boss 之后第一层，全是上一塔的弱怪，一刀一个（感受变强）
//   new    新怪层：引入本塔一种新角色，数量中等
//   drill  练习层：四种角色齐上，标准配比 4:3:2:1
//   spike  尖峰层：硬怪多 + 总数多，本塔最难的非 Boss 层
//   rest   喘息层：怪少（4~5 只）、全是旧怪、补给多（2 药水 + 宝石）
//   boss   Boss 层：少量杂兵 + Boss
//   lock   锁层：主塔四道锁，杂兵硬 + Boss
// total = 杂兵总数；mix = 角色配比（相对份数，按 ECO 顺序取）
const BEATS = {
  // 锈塔：必成 → 一个概念 → 组合 → 放松 → 考试
  'rust-1': { beat: 'sweep', total: 6,  mix: [6],                 pot: 2, gem: 0, gold: 1 },
  'rust-2': { beat: 'new',   total: 9,  mix: [4, 5],              pot: 3, gem: 0, gold: 0 },
  'rust-3': { beat: 'drill', total: 9,  mix: [3, 3, 3],           pot: 2, gem: 0, gold: 1 },
  'rust-4': { beat: 'rest',  total: 7,  mix: [2, 3, 2],           pot: 2, gem: 1, gold: 2 },
  'rust-5': { beat: 'boss',  total: 7,  mix: [1, 2, 2, 2],        pot: 1, gem: 0, gold: 0 },
  // 灰塔：新(甲虫) → 新(法师) → 练 → 喘息 → 新(拳手) → 练 → 喘息 → Boss
  'ash-1':  { beat: 'sweep', total: 8,  mix: [5, 3],              pot: 2, gem: 0, gold: 1 },
  'ash-2':  { beat: 'new',   total: 9,  mix: [4, 3, 2],           pot: 2, gem: 0, gold: 0 },
  'ash-3':  { beat: 'drill', total: 10, mix: [4, 3, 2, 1],        pot: 2, gem: 1, gold: 0 },
  'ash-4':  { beat: 'rest',  total: 6,  mix: [3, 2, 1],           pot: 3, gem: 1, gold: 2 },
  'ash-5':  { beat: 'new',   total: 10, mix: [3, 3, 2, 2],        pot: 2, gem: 0, gold: 0 },
  'ash-6':  { beat: 'drill', total: 10, mix: [4, 3, 2, 1],        pot: 2, gem: 1, gold: 1 },
  'ash-7':  { beat: 'rest',  total: 6,  mix: [2, 2, 2],           pot: 3, gem: 1, gold: 0 },
  'ash-8':  { beat: 'boss',  total: 7,  mix: [2, 2, 2, 1],        pot: 1, gem: 0, gold: 0 },
  // 钟塔：横扫 → 新(石像) → 练 → 尖峰 → 喘息 → 练 → 新(拳手) → 练 → 尖峰 → 喘息 → 练 → 练 → Boss
  'bell-1':  { beat: 'sweep', total: 8, mix: [6, 2],              pot: 2, gem: 0, gold: 1 },
  'bell-2':  { beat: 'new',   total: 9, mix: [4, 3, 2],           pot: 2, gem: 0, gold: 0 },
  'bell-3':  { beat: 'drill', total: 10, mix: [4, 3, 2, 1],       pot: 2, gem: 1, gold: 1 },
  'bell-4':  { beat: 'spike', total: 10, mix: [3, 3, 2, 2],       pot: 2, gem: 0, gold: 0 },
  'bell-5':  { beat: 'rest',  total: 5,  mix: [2, 2, 1],          pot: 3, gem: 2, gold: 0 },
  'bell-6':  { beat: 'drill', total: 10, mix: [5, 3, 1, 1],       pot: 2, gem: 1, gold: 0 },
  'bell-7':  { beat: 'new',   total: 10, mix: [4, 4, 1, 1],       pot: 2, gem: 1, gold: 2 },
  'bell-8':  { beat: 'drill', total: 10, mix: [4, 3, 2, 1],       pot: 2, gem: 1, gold: 0 },
  'bell-9':  { beat: 'spike', total: 10, mix: [4, 3, 1, 2],       pot: 2, gem: 0, gold: 1 },
  'bell-10': { beat: 'rest',  total: 5,  mix: [2, 2, 1],          pot: 3, gem: 2, gold: 1 },
  'bell-11': { beat: 'drill', total: 10, mix: [5, 3, 1, 1],       pot: 2, gem: 1, gold: 0 },
  'bell-12': { beat: 'drill', total: 10, mix: [5, 3, 1, 2],       pot: 2, gem: 1, gold: 1 },
  'bell-13': { beat: 'boss',  total: 7,  mix: [3, 3, 1, 1],       pot: 2, gem: 0, gold: 0 },
  // 无名塔：横扫 → 练(三进) → 锁1 → 喘息 → 练 → 尖峰 → 锁2 → 喘息 → 练 → 喘息 → 锁3 → 练 → 锁4 → 终局
  'main-1':  { beat: 'sweep', total: 8,  mix: [6, 2],              pot: 2, gem: 0, gold: 1 },
  'main-2':  { beat: 'new',   total: 10, mix: [4, 3, 2, 1],        pot: 2, gem: 1, gold: 0 },
  'main-3':  { beat: 'drill', total: 10, mix: [4, 3, 2, 1],        pot: 2, gem: 1, gold: 0 },
  'main-4':  { beat: 'drill', total: 10, mix: [4, 3, 2, 1],        pot: 2, gem: 1, gold: 1 },
  'main-5':  { beat: 'lock',  total: 8,  mix: [3, 4, 1, 1],        pot: 2, gem: 0, gold: 0 },
  'main-6':  { beat: 'rest',  total: 5,  mix: [2, 2, 1],           pot: 3, gem: 2, gold: 0 },
  'main-7':  { beat: 'drill', total: 10, mix: [5, 3, 1, 1],        pot: 2, gem: 1, gold: 1 },
  'main-8':  { beat: 'spike', total: 10, mix: [4, 4, 1, 1],        pot: 2, gem: 0, gold: 0 },
  'main-9':  { beat: 'drill', total: 10, mix: [5, 3, 1, 1],        pot: 2, gem: 1, gold: 1 },
  'main-10': { beat: 'lock',  total: 8,  mix: [2, 3, 2, 1],        pot: 2, gem: 0, gold: 0 },
  'main-11': { beat: 'rest',  total: 5,  mix: [2, 2, 1],           pot: 3, gem: 2, gold: 1 },
  'main-12': { beat: 'drill', total: 10, mix: [4, 3, 2, 1],        pot: 2, gem: 1, gold: 0 },
  'main-13': { beat: 'drill', total: 10, mix: [4, 3, 2, 1],        pot: 2, gem: 1, gold: 1 },
  'main-14': { beat: 'rest',  total: 5,  mix: [2, 2, 1],           pot: 3, gem: 2, gold: 2 },
  'main-15': { beat: 'lock',  total: 8,  mix: [2, 3, 2, 1],        pot: 2, gem: 0, gold: 0 },
  'main-16': { beat: 'drill', total: 10, mix: [4, 3, 2, 1],        pot: 2, gem: 0, gold: 1 },
  'main-17': { beat: 'drill', total: 9,  mix: [4, 3, 1, 1],        pot: 2, gem: 1, gold: 1 },
  'main-18': { beat: 'rest',  total: 5,  mix: [2, 2, 1],           pot: 3, gem: 2, gold: 1 },
  'main-19': { beat: 'lock',  total: 8,  mix: [2, 3, 2, 1],        pot: 2, gem: 0, gold: 0 },
  'main-20': { beat: 'boss',  total: 8,  mix: [2, 3, 2, 1],        pot: 2, gem: 0, gold: 0 },
};

// 越往后，同一角色用越硬的那只（ECO 里更靠后的）。
// 第 i 层（塔内 0 起）用 ECO 的偏移 = floor(i * eco.length / n)，保证整座塔把所有角色走一遍。
function shiftFor(tower, idx, n) {
  const len = ECO[tower].length;
  return Math.min(len - 1, Math.floor((idx * (len - 1)) / Math.max(1, n - 1)));
}

// 法师（magic，无视防御）的硬上限：任何一层最多 2 只。
// 为什么：法师是**唯一不能靠加防解决**的怪，只能加攻速杀。一层放 3 只以上，
// 玩家除了硬吃没有别的打法——那不是难度，是没有选择。
// 2026-12-04 实测：无名塔 34 层一度出了 5 只法师（无面者 ×4 + 香灰僧 ×1），
// 一层吃掉 2600 血，出层只剩 13%。根因是配比按「窗口位置」分配——窗口一旦滑到
// 两个法师角色身上，mix 的大份数就全落到法师头上。这里按**角色**兜住，与位置无关。
const MAGE_CH = ',]-3';   // 灰烬僧 / 钟妖僧 / 香灰僧 / 无面者
const MAGE_CAP = 2;
function capMages(out) {
  const isMage = (k) => MAGE_CH.indexOf(k) >= 0;
  let total = 0;
  Object.keys(out).forEach((k) => { if (isMage(k)) total += out[k]; });
  if (total <= MAGE_CAP) return;
  const mages = Object.keys(out).filter(isMage).sort((a, b) => out[b] - out[a]);
  let excess = total - MAGE_CAP;
  for (const k of mages) {
    if (excess <= 0) break;
    const cut = Math.min(excess, out[k]);
    out[k] -= cut;
    excess -= cut;
    if (out[k] <= 0) delete out[k];
  }
  // 削掉的份数转给本层已有的非法师（补给 f/l/p/$ 不算怪）
  const others = Object.keys(out).filter((k) => !isMage(k) && 'pP$fl'.indexOf(k) < 0);
  if (!others.length) return;
  const host = others.sort((a, b) => out[b] - out[a])[0];
  out[host] += total - MAGE_CAP;
}

function expand(tower, id, shift) {
  const b = BEATS[id];
  const list = ECO[tower];
  const out = {};
  let sum = b.mix.reduce((a, c) => a + c, 0);
  // 按 mix 份数展开成数量，总数对齐 total（最大余数法）
  const raw = b.mix.map((w) => (w * b.total) / sum);
  const cnt = raw.map((r) => Math.floor(r));
  let diff = b.total - cnt.reduce((a, c) => a + c, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, c) => c[0] - a[0]);
  let k = 0;
  while (diff > 0) { cnt[order[k % order.length][1]]++; diff--; k++; }
  // 角色索引：mix[i] 对应 list[i]，但如果该塔角色少、mix 项多，就取模循环
  // 角色窗口随塔内进度滑动：第 i 份取 list[(shift + i) % len]。
  // 不滑动的话每层永远只用前 4 种，拳手/法师整座塔一次都出不来（无名塔 13 种只用 4 种）。
  cnt.forEach((c, i) => {
    const ch = list[(shift + i) % list.length];
    out[ch] = (out[ch] || 0) + c;
  });
  capMages(out);
  // 补给
  if (b.pot) out.p = b.pot;
  if (b.gold) out.$ = b.gold;
  // 宝石：红蓝交替（f=红 +3 攻 / l=蓝 +3 防），奇数颗多一颗红的。
  // 每层 2~3 颗，玩家每层都有「先吃哪颗」的决定。
  if (b.gem) {
    out.f = Math.ceil(b.gem / 2);
    out.l = Math.floor(b.gem / 2);
  }
  return out;
}

function fmt(o) {
  return 'auto: { ' + Object.keys(o).map((k) => (/[A-Za-z]/.test(k) ? k : "'" + k + "'") + ': ' + o[k]).join(', ') + ' },';
}

if (require.main === module) {
  const write = process.argv.includes('--write');
  const P = path.join(__dirname, 'plans.js');
  let src = fs.readFileSync(P, 'utf8');
  let bad = 0;
  Object.keys(BEATS).forEach((id) => {
    const tower = id.split('-')[0];
    const all = Object.keys(BEATS).filter((x) => x.startsWith(tower + '-'));
    const idx = all.indexOf(id);
    // sweep/rest/boss/lock 层：窗口靠前（弱怪）；new/drill/spike 层：按进度滑到后面（把硬怪带进来）
    const beat = BEATS[id].beat;
    const full = shiftFor(tower, idx, all.length);
    // 窗口位置：sweep/rest 用最弱的；new/drill 只滑到一半（四种角色里最硬的不超过「法师」）；
    // spike 才滑到底，把拳手放进来。这样「拳手」只在尖峰层和 Boss 层守着，不会堵楼梯口。
    let shift;
    if (beat === 'sweep' || beat === 'rest') shift = 0;
    else if (beat === 'new' || beat === 'drill' || beat === 'lock') shift = Math.min(Math.floor(full / 2) + (full > 0 ? 1 : 0), Math.max(0, ECO[tower].length - 4));
    else shift = Math.min(full, ECO[tower].length - 4);
    const o = expand(tower, id, shift);
    // 定位这条设计卡的 auto: 行并替换。
    // 不能用一个跨行的非贪婪正则：注释里的 "// new // rest" 会让它匹到下一条设计卡去
    // （2026-12-03 实测：ash-5 的 auto 被写进了 ash-6，灰塔里长出了锈塔的怪）。
    // 改成按行扫描：找到 id 行，再向下找**第一条** auto: 行，且不越过下一个 id: 行。
    const lines = src.split('\n');
    const idAt = lines.findIndex((l) => l.includes("id: '" + id + "'"));
    if (idAt < 0) { console.error('找不到 ' + id); bad++; return; }
    let autoAt = -1;
    for (let i = idAt + 1; i < lines.length; i++) {
      if (lines[i].includes("id: '")) break;
      if (/^    auto: \{/.test(lines[i])) { autoAt = i; break; }
    }
    if (autoAt < 0) { console.error('找不到 ' + id + ' 的 auto 行'); bad++; return; }
    lines[autoAt] = '    ' + fmt(o) + '    // ' + BEATS[id].beat;
    src = lines.join('\n');
    if (!write) console.log(id.padEnd(8) + ' ' + BEATS[id].beat.padEnd(6) + ' ' + fmt(o));
  });
  if (bad) process.exit(1);
  if (write) { fs.writeFileSync(P, src, 'utf8'); console.log('✓ 已写入 ' + Object.keys(BEATS).length + ' 层'); }
}
module.exports = { ECO, BEATS, expand };
