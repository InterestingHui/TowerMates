// 零伤审计（游戏性 焦点C · 决策质量的底数）：把「这只怪到底能不能伤到我」逐格算出来。
// 只读，不改任何东西；全部读数复用 `decision-audit.js` 的入口状态与承伤公式（不许第二份实现）。
//
// 用法：node tools/zero-dmg-audit.js
//
// 2026-12-14 09:0x 首次跑出来的读数（**已被证伪，见下**）：
//   零伤怪格 437/583 = 75%｜全层白打 0 血的层 14/44｜零伤怪过半 38/44｜商店 +2 攻零收益 41 层、两档都零 33 层。
//
// **2026-12-14 10:0x 对账：那组数有一半是量具自己造的。**
// 这个文件自己不算承伤，读的是 `decision-audit.js`；而那份文件当时**直读 `D.monsters[ch]` 表值**，
// 绕开了 12-12 起引擎/图鉴/sim 全走的 `D.monAt(ch, 层索引)`（它按 `FLOOR_DEF_REF + 1` 抬 atk）。
// 修口径后同一份地图：零伤 46% / 全层零伤 6 层。**再把过期基准重标**（`FLOOR_DEF_REF` 落后 24/46 层、
// 后半塔整段 −4）后：零伤 **18%** / 全层零伤 **0 层** / 零伤过半 **0 层** / 商店两档都零 **2 层**。
// 教训与 12-12「层号/进度号/层索引」同族：**量具绕开引擎入口时，它报的是另一个世界**；
// 判据要先问「我量的是不是玩家真走的那条分支」，再问「数字可不可怕」。
//
// 为什么这仍是结构问题（不是难度偏好）：防御成长 + 训练 + 塔级系数把 DEF 拉到 1–159，
// 若怪攻不跟着涨 ⇒ `per = max(0, 怪攻 − 我防)` 恒 0 ⇒ 格挡（×0.55）、架盾（×0.85）、药水、
// 防御训练在这个区间里全部作用在 0 上。玩家算得没错（他确实没掉血），是世界的账本空了。
// 这一轮修的是「账本没有跟上玩家」，不是「难度不够」：承伤只从 2675 涨到 2976（+11%），终局仍 3529。
//
// 判据（长期口径，重立基线时按这三条判）：
//   ① 每层「能伤到我的怪」占该层怪格 ≥ 一半；② 全层 0 伤的层 0 个；
//   ③ 商店 +2 攻 / +2 防 在每一层至少有一档不是零收益。
// ②的例外只有 solid 单格层（石像的代价是回合不是血，经典语义；`monAt` 有意排除它们抬 atk）。
global.window = global;
require('../js/data.js');
const D = global.GAME_DATA;
const A = require('./decision-audit.js');

const stats = A.floorStats();
const style = A.playStyleRows(stats);
const shop = A.shopRows(stats);

const zeroFloors = [];
const rows = [];
let zeroPairs = 0, allPairs = 0;
for (const r of style) {
  if (r.note) continue;
  if (r.S === 0) zeroFloors.push(r.floor);
  const z = r.ds.filter((d) => d.per === 0).length;
  zeroPairs += z; allPairs += r.ds.length;
  rows.push({ f: r.floor, z, n: r.ds.length, S: r.S });
}
const half = rows.filter((x) => x.n && x.z / x.n >= 0.5);
const atkDead = shop.filter((s) => s.atkCut === 0);
const defDead = shop.filter((s) => s.defCut === 0);
const bothDead = shop.filter((s) => s.atkCut === 0 && s.defCut === 0);

console.log('=== 零伤审计（逐格 per = 怪攻 − 我防，magic 视我防为 0）===');
console.log(`有怪层 ${rows.length}｜零伤怪格 ${zeroPairs}/${allPairs} = ${Math.round((zeroPairs / allPairs) * 100)}%`);
console.log(`全层白打 0 血的层 ${zeroFloors.length}：${zeroFloors.join(',')}`);
console.log(`零伤怪过半的层 ${half.length}：${half.map((x) => `${x.f}(${x.z}/${x.n})`).join(' ')}`);
console.log(`商店 +2 攻零收益 ${atkDead.length} 层｜+2 防零收益 ${defDead.length} 层｜两档都零收益 ${bothDead.length} 层`);
console.log('');
console.log('层  名字        零伤/怪格   全层承伤   该层还伤得到我的');
for (const r of rows) {
  const st = stats.find((s) => s.floor === r.f) || {};
  const alive = (style.find((s) => s.floor === r.f) || { ds: [] }).ds.filter((d) => d.per > 0).map((d) => d.name);
  console.log(
    String(r.f).padStart(3) + ' ' + String(st.name || '').padEnd(9, '　') + ' ' +
    String(r.z + '/' + r.n).padStart(9) + ' ' + String(r.S).padStart(9) + '   ' +
    (alive.length ? alive.join('、') : '（一个都没有）')
  );
}

// ---- 基准漂移（2026-12-14 10:0x 补）----
// `monAt` 的 atk 下限读 `FLOOR_DEF_REF[层索引] + FLOOR_ATK_GAP`，那张表是 12-12 按当时 sim 标定的。
// 之后玩家侧又长过（遗物叠层 / 血无上限 / 宝石），若「表值 < 实测当层出口防御」，
// 这一层所有非 magic / 非 solid 的怪就静默退回零伤——**表过期不会有任何报错**，只有这一列看得见。
// 判据：`ref - 出口DEF ≥ 0` 才算跟上；负数 = 该层下限已经排在玩家防御后面。
const refTab = (D.FLOOR_DEF_REF || [])[0] != null ? D.FLOOR_DEF_REF : null;
if (refTab) {
  const drift = [];
  for (const st of stats) {
    const i = st.floor - 1;
    const ref = refTab[i];
    const endDef = (st.end && st.end.def) || null;
    if (ref == null || endDef == null) continue;
    drift.push({ f: st.floor, ref, endDef, d: ref - endDef });
  }
  const late = drift.filter((x) => x.d < 0);
  console.log('');
  console.log(`=== 基准漂移（FLOOR_DEF_REF − 实测当层出口 DEF）｜落后 ${late.length}/${drift.length} 层 ===`);
  console.log('落后最多的 12 层：' + late.sort((a, b) => a.d - b.d).slice(0, 12)
    .map((x) => `${x.f}层(${x.ref}−${x.endDef}=${x.d})`).join(' '));
}
console.log('');
console.log('验收口径（长期判据；②的唯一例外是 solid 单格层——石像的代价是回合不是血）：');
console.log('  ① 每层能伤到我的怪 ≥ 该层怪格一半｜② 全层 0 伤的层 0 个｜③ 商店两档每层至少一档非零收益');
