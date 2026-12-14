// 零伤审计（游戏性 焦点C · 决策质量的底数）：把「这只怪到底能不能伤到我」逐格算出来。
// 只读，不改任何东西；全部读数复用 `decision-audit.js` 的入口状态与承伤公式（不许第二份实现）。
//
// 用法：node tools/zero-dmg-audit.js
//
// 2026-12-14 09:0x 首次跑出来的事实（这是它存在的理由）：
//   零伤怪格 437/583 = **75%**｜全层白打 0 血的层 14/44（2,3,4,17,18,19,24,31,32,34,35,40,41,42）｜
//   零伤怪过半的层 38/44｜商店 +2 攻零收益 41 层、+2 防零收益 34 层、两档都零收益 33 层。
//   抽样（第 44 层，入口 ATK 207 / DEF 153）：铁轮俑 atk90、断簧犬 atk122、铁蜂 atk64、锁鼠 atk11 全 0 伤，
//   只有 magic 的香灰僧(3)/哑钟僧(38) 打得进来——**后半塔的伤害全由 magic 一只族扛着**。
//
// 为什么这不是「难度偏好」而是结构问题：防御成长 + 训练 + 塔级系数把 DEF 拉到 123–159，
// 而怪攻 8–122 没跟着涨 ⇒ `per = max(0, 怪攻 − 我防)` 恒 0 ⇒ 格挡（×0.55）、架盾（×0.85）、
// 药水、防御训练在这个区间里全部作用在 0 上。玩家算得没错（他确实没掉血），是世界的账本空了。
//
// 判据（下一轮重立基线时的目标，写在这里当验收口径）：
//   ① 每层「能伤到我的怪」占该层怪格 ≥ 一半；② 全层 0 伤的层 0 个；
//   ③ 商店 +2 攻 / +2 防 在每一层至少有一档不是零收益。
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
console.log('');
console.log('验收口径（下一轮重立基线时按这三条判）：');
console.log('  ① 每层能伤到我的怪 ≥ 该层怪格一半｜② 全层 0 伤的层 0 个｜③ 商店两档每层至少一档非零收益');
