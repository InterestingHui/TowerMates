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
  // 2026-12-04 小数值世界：起点 1/1/10，终点按「每级 +1 攻、每 2 级 +1 防、每级 +2 上限」+
  // 每座塔的宝石/剑盾估算。区间是**进塔第一层拾取前 / 离塔最后一层结束时**。
  // 2026-12-04 修曲线：原来 [1,26]/[10,34] 这套是按「旧世界 + 只靠升级」估的，
  // 而小数值世界实测（sim）：锈 2/1/10 → 30/11/40，灰 2/2/16 → 35/9/58，
  // 钟 4/4/22 → 55/18/67，无名 5/5/29 → 78/28/103。
  // 低 16~25% 的直接后果是后期怪防比玩家攻低一大截，全被一刀秒（27 层零伤）。
  rust: { atk: [2, 30], def: [1, 11], hp: [10, 40], floors: 5 },
  ash: { atk: [2, 35], def: [2, 9], hp: [16, 58], floors: 8 },
  bell: { atk: [4, 55], def: [4, 18], hp: [22, 67], floors: 13 },
  main: { atk: [5, 78], def: [5, 28], hp: [29, 103], floors: 20 },
};
const lerp = (a, b, t) => a + (b - a) * t;
// 成长不是线性的（2026-12-04 实测）：前 2~3 层玩家只升 2~3 级，宝石也还没捡到，
// 线性插值会把「第 3 层」当成「已经走完 15% 塔程的老手」，怪全设计强了。
// 用 t^1.45 把前段压平、后段抬起来，跟 sim 的实测曲线贴合。
const playerAt = (tw, t) => {
  // t^1.45：前段压平、后段抬起（注释早写了，代码一直是线性——2026-12-04 补上）。
  const k = Math.pow(Math.max(0, Math.min(1, t)), 1.45);
  return {
    atk: lerp(tw.atk[0], tw.atk[1], k),
    def: lerp(tw.def[0], tw.def[1], k),
    hp: lerp(tw.hp[0], tw.hp[1], k),
  };
};

// ---- 角色 → 数值（小整数口径） ----
// 每个函数都从「这一层的预期玩家」反推：怪物防御定在玩家攻击之下 2~3 点，
// 玩家不补攻就刚好破得了防；补了攻就少打一两回合。
const R = (x) => Math.max(0, Math.round(x));
// 每击伤害：**防御必须压在「任何加点口味都破得了」的线上**。
// 原来 def = P.atk - 10（P 是全攻曲线），终局 74 攻 ⇒ 怪防 64；而全防加点只有 44 攻，
// 44-64 ≤ 0 就是「攻击力不足，无法破防」——以前能绕着走所以没人发现，关卡一挡就死。
// 现在取 min(atk-10, 0.55×atk)：低攻段维持原来的「刚好破防」，高攻段收敛到 55%，
// 全防 build（约 0.6×）也留 5% 的伤害余量。
const foeDef = (P) => Math.max(0, Math.min(R(P.atk) - 10, R(P.atk * 0.55)));
const perHit = (P, def) => Math.max(2, R(P.atk) - def);
function hound(P, t) {            // 猎犬：2 回合，攻 > 玩家防
  const def = foeDef(P);
  const hp = 2 * perHit(P, def);
  const atk = R(P.def) + 2;
  return { hp, atk, def };
}
function beetle(P, t) {           // 甲虫：3~4 回合，堆防可零伤
  const rounds = t < 0.35 ? 2 : 4;
  const def = foeDef(P);
  const hp = rounds * perHit(P, def);
  const atk = R(P.def) + 2;
  return { hp, atk, def };
}
function mage(P, t) {             // 法师：magic 无视防御，2~3 回合，每回合约 5% 上限
  const rounds = t < 0.5 ? 2 : 3;
  const per = Math.max(1, Math.round(P.hp * 0.05));
  const def = foeDef(P);
  const hp = rounds * perHit(P, def);
  return { hp, atk: per, def, trait: 'magic' };
}
function golem(P, t) {            // 石像：solid 回合数 = 血量，防过攻即零伤
  const hp = 5 + Math.round(t * 5);
  const atk = Math.max(0, R(P.def) - 2 + (t > 0.8 ? 1 : 0));
  const def = Math.max(0, R(P.atk) - 5);
  return { hp, atk, def, trait: 'solid' };
}
function bruiser(P, t) {          // 拳手：double 连击，4 回合，碰不得
  const def = foeDef(P);
  const hp = 4 * perHit(P, def);
  const atk = R(P.def) + 3;
  return { hp, atk, def, trait: 'double' };
}
function ambusher(P, t) {         // 偷袭者：first 先攻，2 回合
  const b = hound(P, t);
  b.hp = b.hp + (t > 0.5 ? 1 : 0);
  // 先攻已经多挨一下，攻击再低 1 点：第一只怪不该一巴掌打掉四成血
  b.atk = Math.max(1, b.atk - 1);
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
      const gold = 1 + Math.min(5, Math.round(P.atk * 0.12));
      const exp = 1 + Math.min(4, Math.round(P.atk * 0.10));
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
