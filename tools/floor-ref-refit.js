// 一次性标定工具：把 FLOOR_DEF_REF 重标到「sim 实测的当层出口 DEF」。
// 只读 sim，打印可直接贴回 data.js 的那张表；不改任何文件。
global.window = global;
require('../js/data.js');
const D = global.GAME_DATA;
const A = require('./decision-audit.js');

const stats = A.floorStats();
const out = [];
for (let i = 0; i < 46; i++) {
  const st = stats.find((s) => s.floor === i + 1) || {};
  const end = st.end && st.end.def;
  const entry = st.def;
  out.push({ i, f: i + 1, name: st.name || '', entry, end, old: D.FLOOR_DEF_REF[i] });
}
console.log('i 层 名字 入口DEF 出口DEF 旧ref 差');
for (const r of out) {
  console.log(String(r.i).padStart(2) + ' ' + String(r.f).padStart(2) + ' ' + String(r.name).padEnd(8, '　') +
    String(r.entry == null ? '-' : r.entry).padStart(6) + String(r.end == null ? '-' : r.end).padStart(7) +
    String(r.old).padStart(7) + String(r.old != null && r.end != null ? r.old - r.end : '').padStart(5));
}
const missing = out.filter((r) => r.end == null).map((r) => r.f);
console.log('取不到出口 DEF 的层：' + (missing.length ? missing.join(',') : '无'));
console.log('');
console.log('建议表（出口 DEF）：');
const vals = out.map((r) => (r.end == null ? r.old : r.end));
for (let k = 0; k < vals.length; k += 8) console.log(vals.slice(k, k + 8).join(', ') + ',');
