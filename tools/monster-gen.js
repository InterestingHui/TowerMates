// 怪物数值生成器（2026-12-03）
//
// 为什么需要它：46 层 × 5 种角色 = 230 个数，手填必然对不上玩家的成长曲线。
// 2026-12-03 实测过一次翻车：无名塔的怪按「塔结束时 ATK 150」设计，而玩家进塔时 ATK 只有 32，
// 每只怪都要打 12~15 回合——sim 在第 29 层直接卡死。
//
// 思路：反推。给定「玩家到达这一层时的 ATK/DEF」，和「这只怪该让玩家掉多少血」，解出怪的 hp/atk/def。
//
// 四档承伤（相对玩家当前血量）：
//   轻  猎犬   3%   两三回合解决，用来刷经验
//   中  甲虫   8%   五八回合，堆防到它的攻以下就零伤
//   重  法师  16%   无视防御，只能加攻速杀
//   碰不得 拳手 30%+  连击，硬打亏，绕开或等变强
//
// 攻防和原则：猎犬/拳手 攻高防低（攻防和 > 玩家 ⇒ 加攻收益大）；
//             甲虫 攻低防高（攻防和 < 玩家 ⇒ 加防收益大）；法师居中。
//
// 用法：node tools/monster-gen.js           打印生成结果
//       node tools/monster-gen.js --write   写入 js/data.js 的新怪条目
const fs = require('fs');
const path = require('path');

// 每座塔：玩家进入时的攻防、离开时的攻防、进入时血量上限
// 2026-12-03 实测（sim 跑一遍，取进塔第一层拾取后 / 离塔最后一层结束时）：
//   锈 12/10 → 80/50 ｜ 灰 16/14 → 91/53 ｜ 钟 25/20 → 147/78 ｜ 无名 32/27 → 207/108
// 每层 2~3 颗宝石（+3 攻或 +3 防）让成长比「只靠升级」快一倍——这是宝石经济的直接后果，不是 bug。
const TOWERS = {
  rust: { atk: [12, 80], def: [10, 50], hp: 1300, floors: 5 },
  ash: { atk: [16, 91], def: [14, 53], hp: 1800, floors: 8 },
  // 钟塔 13 层实测：25/20 起，第 7 层 90/46，第 13 层 124/58。中段（第 4–9 层）玩家只有 58~67 攻，
  // 这里曾是全塔最紧的一段（连续 9 层血量 4~17%）。终点按实测收，别按理论推。
  bell: { atk: [25, 124], def: [20, 58], hp: 2500, floors: 13 },
  // 无名塔的成长不是线性的：前 10 层靠宝石，后 10 层怪硬、宝石少，玩家实际停在 150/85 附近。
  // 用「实际停留值」而不是「理论终值」，后半段的怪才不会变白送。
  // 无名塔终点按「20 层 × 每层 +8/+4」推：32+160=192 / 27+80=107，但实测后段会放缓，取 180/100。
  main: { atk: [32, 180], def: [27, 100], hp: 3000, floors: 20 },
};

// 塔内进度 t∈[0,1]（0=进塔，1=塔末），线性插值玩家属性。
// 2026-12-03 实测无名塔前 4 层：29/27 → 41/35 → 52/41 → 58/45，每层约 +8 攻 +4 防，是线性的。
// 曾试过 easeOut（假设宝石密集在前段）——结果锁层按 ATK 85 设计、玩家到时只有 60，直接卡死。
// 经验：**玩家曲线必须用 sim 实测，不要靠推**。
const lerp = (a, b, t) => a + (b - a) * t;
const playerAt = (tw, t) => ({ atk: lerp(tw.atk[0], tw.atk[1], t), def: lerp(tw.def[0], tw.def[1], t), hp: tw.hp * (1 + t * 1.6) });

// ---- 角色 → 数值 ----
// 返回 { hp, atk, def, trait }
function hound(P, t) {            // 猎犬：3 回合，攻 > 玩家防
  const rounds = 3;
  const atk = Math.round(P.def + lerp(20, 36, t));
  const def = Math.max(1, Math.round(P.atk * 0.12));
  const hp = Math.round((P.atk - def) * rounds);
  return { hp, atk, def };
}
function beetle(P, t) {           // 甲虫：7 回合，血厚；攻 = 玩家防 + 12~16
  // 它的攻故意比玩家当前防高「两颗蓝宝石」：刚到时要挨 7×14≈100，吃两颗蓝宝石（+6 防）后
  // 降到 7×8，再两颗就零伤。这正是「加防」这件事的价值所在——不是白送，是投资。
  const rounds = 7;
  const atk = Math.round(P.def + lerp(12, 16, t));
  const def = Math.round(P.atk * lerp(0.22, 0.3, t));
  const hp = Math.round((P.atk - def) * rounds);
  return { hp, atk, def };
}
function mage(P, t) {             // 法师：magic 无视防御，5 回合，攻 = 玩家血的 2.6%/回合（共 13%）
  const rounds = 5;
  const per = Math.round(P.hp * 0.03);
  const def = Math.round(P.atk * 0.2);
  const hp = Math.round((P.atk - def) * rounds);
  return { hp, atk: per, def, trait: 'magic' };
}
function golem(P, t) {            // 石像：solid 回合数 = 血量，攻 = 玩家防 + 6~9（一颗半蓝宝石就白送）
  // 血量 = 回合数，所以血极少（40~68）。每回合承伤不大，但回合多——加防是唯一能让它归零的路。
  const hp = Math.round(lerp(40, 68, t));
  const atk = Math.round(P.def + lerp(6, 9, t));
  const def = Math.round(P.atk * 0.6);
  return { hp, atk, def, trait: 'solid' };
}
function bruiser(P, t) {          // 拳手：double 连击，9 回合，碰不得
  const rounds = 9;
  const atk = Math.round(P.def + lerp(28, 48, t));
  const def = Math.round(P.atk * 0.18);
  const hp = Math.round((P.atk - def) * rounds);
  return { hp, atk, def, trait: 'double' };
}
function ambusher(P, t) {         // 偷袭者：first 先攻，3 回合
  const b = hound(P, t);
  b.hp = Math.round(b.hp * 1.1);
  b.trait = 'first';
  return b;
}

// 每座塔的阵容：[键, 名字, emoji, 族, 角色, 塔内进度]
const ROSTER = {
  rust: [
    ['t', '锈鼠', '🐀', '兽', ambusher, 0.05],
    ['i', '铁屑虫', '🐛', '异', hound, 0.35],
    ['z', '咬铁', '⚙️', '构', beetle, 0.45],
    ["'{'", '锈壳', '🦀', '构', golem, 0.5],
    ["'}'", '锈牙', '🦷', '兽', bruiser, 0.75],
  ],
  ash: [
    ['e', '灰蛾', '🪰', '异', ambusher, 0.08],
    ['q', '炉壳', '🪨', '构', beetle, 0.3],
    ["':'", '灰壳', '🪹', '构', golem, 0.4],
    ["','", '灰烬僧', '🧙', '亡', mage, 0.45],
    ["';'", '炉爪', '🔥', '异', bruiser, 0.65],
  ],
  bell: [
    ['w', '摆锤', '⚖️', '构', hound, 0.08],
    ['g', '停摆鸦', '🐦', '亡', ambusher, 0.2],
    ["'['", '钟壳', '🔔', '构', beetle, 0.3],
    ["'^'", '齿轮人', '🔩', '构', golem, 0.45],
    ["']'", '钟妖僧', '🕰️', '亡', mage, 0.55],
    ["'_'", '发条犬', '🐕‍🦺', '构', bruiser, 0.7],
  ],
  main: [
    ["'`'", '铁蜂', '🐝', '异', hound, 0.08],
    ['I', '锈犬', '🐕', '兽', ambusher, 0.15],
    ['2', '锁虫', '🪱', '异', beetle, 0.25],
    ["'%'", '石俑', '🗿', '构', golem, 0.35],
    ['3', '无面者', '👤', '魂', mage, 0.45],
    ["'+'", '刻痕兽', '🪵', '兽', beetle, 0.55],
    ["'-'", '香灰僧', '📿', '亡', mage, 0.62],
    ['1', '空甲', '🛡️', '构', hound, 0.7],
    ['4', '灰烬祭司', '🧙', '亡', ambusher, 0.78],
    ['5', '锈王', '👑', '兽', bruiser, 0.85],
    ['6', '守名人', '🗿', '构', golem, 0.9],
    ["'='", '碑犬', '🐺', '兽', bruiser, 0.95],
  ],
};

function gen() {
  const out = {};
  Object.keys(ROSTER).forEach((tw) => {
    out[tw] = ROSTER[tw].map(([key, name, emoji, kind, role, t]) => {
      const P = playerAt(TOWERS[tw], t);
      const v = role(P, t);
      const gold = Math.round(P.hp * 0.006) + 2;
      const exp = Math.round(P.hp * 0.004) + 2;
      return { key, name, emoji, kind, ...v, gold, exp, deep: tw === 'main' || undefined };
    });
  });
  return out;
}

function line(m) {
  const parts = [`name: '${m.name}'`, `emoji: '${m.emoji}'`, `hp: ${m.hp}`, `atk: ${m.atk}`, `def: ${m.def}`, `gold: ${m.gold}`, `exp: ${m.exp}`, `kind: '${m.kind}'`];
  if (m.trait) parts.push(`trait: '${m.trait}'`);
  if (m.deep) parts.push('deep: true');
  return `    ${m.key}: { ${parts.join(', ')} },`;
}

if (require.main === module) {
  const write = process.argv.includes('--write');
  const data = gen();
  Object.keys(data).forEach((tw) => {
    console.log(`\n== ${tw} ==`);
    data[tw].forEach((m) => {
      const P = playerAt(TOWERS[tw], ROSTER[tw].find((r) => r[0] === m.key)[5]);
      const eDef = m.trait === 'solid' ? P.atk - 1 : m.def;
      const out = P.atk - eDef;
      const rounds = out > 0 ? Math.ceil(m.hp / out) : -1;
      const myDef = m.trait === 'magic' ? 0 : P.def;
      const per = Math.max(0, m.atk - myDef) * (m.trait === 'double' ? 1.7 : 1);
      const hits = m.trait === 'first' ? rounds : Math.max(0, rounds - 1);
      const dmg = hits * per;
      console.log(`${m.key.padEnd(4)} ${m.name.padEnd(5,'　')} ${String(m.hp).padStart(4)}/${String(m.atk).padStart(4)}/${String(m.def).padStart(3)} ${(m.trait||'-').padEnd(6)} 玩家${Math.round(P.atk)}/${Math.round(P.def)} 回合${String(rounds).padStart(3)} 承伤${String(Math.round(dmg)).padStart(5)} = ${(dmg/P.hp*100).toFixed(0).padStart(3)}%`);
    });
  });
  if (process.argv.includes('--insert')) { insertBlock(); return; }
  if (write) {
    const p = path.join(__dirname, '..', 'js', 'data.js');
    let src = fs.readFileSync(p, 'utf8');
    let n = 0;
    Object.keys(data).forEach((tw) => {
      data[tw].forEach((m) => {
        const re = new RegExp('^    ' + m.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ': \\{[^\\n]*\\},$', 'm');
        if (!re.test(src)) { console.error('找不到 ' + m.key); return; }
        src = src.replace(re, line(m));
        n++;
      });
    });
    fs.writeFileSync(p, src, 'utf8');
    console.log(`\n✓ 写入 ${n} 只`);
  }
}
// --insert：把 ROSTER 里「data.js 还没有」的怪整段插到「// ---- 章节 Boss」注释之前。
// 用来从零重建新怪段（2026-12-03：15 只新怪曾被 git checkout 冲掉，逐只 --write 找不到就静默跳过）。
function insertBlock() {
  const p = path.join(__dirname, '..', 'js', 'data.js');
  let src = fs.readFileSync(p, 'utf8');
  const data = gen();
  const lines = [];
  const towerNames = { rust: '锈塔（1–5 层）', ash: '灰塔（6–13 层）', bell: '钟塔（14–26 层）', main: '无名塔（27–46 层）' };
  Object.keys(data).forEach((tw) => {
    lines.push(`    // ---- ${towerNames[tw]} · 五种角色：猎犬 / 甲虫 / 石像 / 法师 / 拳手（数值由 tools/monster-gen.js 生成）----`);
    data[tw].forEach((m) => {
      if (m.key === 't' || m.key === 'i' || m.key === 'z' || m.key === 'e' || m.key === 'q' || m.key === 'w' || m.key === 'g'
        || m.key === 'I' || m.key === 'R' || m.key === '1' || m.key === '2' || m.key === '3' || m.key === '4' || m.key === '5' || m.key === '6') {
        // 旧键：原地替换
        const re = new RegExp('^    ' + m.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ': \\{[^\\n]*\\},$', 'm');
        if (re.test(src)) src = src.replace(re, line(m));
        else lines.push(line(m));
      } else {
        lines.push(line(m));
      }
    });
    lines.push('');
  });
  const anchor = '    // ---- 章节 Boss：每位守一道锁，也守着上楼的唯一一条路 ----';
  if (src.indexOf(anchor) < 0) { console.error('找不到插入锚点'); process.exit(1); }
  src = src.replace(anchor, lines.join('\n') + '\n' + anchor);
  fs.writeFileSync(p, src, 'utf8');
  console.log('✓ 新怪段已插入（' + lines.filter((l) => l.trim().startsWith("'") || /:\s*\{/.test(l)).length + ' 行）');
}

module.exports = { gen, playerAt, TOWERS };
