// 门审计：每扇门到底卡不卡咽喉？绕得过去的那扇，「绕」要付多少钱（血）。
//
// 老版本（2026-11-28）只把 '#' 当墙：怪、水、火都算「能走」⇒ 它把「可绕」读成「免费绕」。
// 而钥匙经济那笔账（33 钥 / 22 门 / 必开 7）**就是拿这个读数判的**，结论虽然没错，
// 但「绕过去要不要挨一场」它一句没说 ⇒ 别人拿它当「白送」用就会低估代价（同 `gate-audit` 那个坑）。
//
// v2 加三列：
//   ① 替代路径上的**怪物承伤**——逐格累加沿途怪的 `Engine.predict` 承伤，
//      参照值取 `sim` 全清路线走到那一层时的 ATK/DEF（与玩家真实进度同一条线，不另编一套假设）；
//      公式**调引擎**，不抄第二份（承伤公式已经有三份了，够多了）。
//   ② 替代路径上**还要过几扇别的门**——绕过去不等于不花钥匙。
//   ③ 门后是不是死路（只在门后能到的那片区域有多大）：区分「门卡在通路上」与「门只管宝库」。
//
// 用法：node tools/door-audit.js
const cp = require('child_process');

global.window = global;
const store = {};
global.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
require('../js/data.js');
require('../js/story.js');
require('../js/engine.js');
const D = global.GAME_DATA;
const E = global.Engine;

const H = 15, W = 11;
const DOOR = new Set(['y', 'r']);
const isMon = (ch) => !!(D.monsters[ch] && !D.monsters[ch].ghost);

// 参照属性：sim 全清一路的「这一层走完时」ATK/DEF/HP
function refStats() {
  const out = cp.execSync('node tools/sim.js --vow=none', { encoding: 'utf8', cwd: __dirname + '/..' });
  const table = [];
  let cur = -1;
  out.split('\n').forEach((ln) => {
    const h = /—— 第 (\d+) 层/.exec(ln);
    if (h) { cur = Number(h[1]) - 1; return; }
    const e = /结束：HP ([\d.]+)\/([\d.]+) ATK (\d+) DEF (\d+)/.exec(ln);
    if (e && cur >= 0) { // 分母用**上限**不用「这一层走完时的残血」：残血可能只剩 121（第 16 层），
    // 拿它当分母会把「30 点承伤」印成 25%，读起来像绕路要命，其实只是那一刻血薄。
    table[cur] = { atk: Number(e[3]), def: Number(e[4]), hp: Number(e[1]), maxHp: Number(e[2]) }; }
  });
  return table;
}

// 广度优先：ban 里的格子不能走；返回路径（含首尾）
function bfs(map, from, to, ban) {
  const seen = Array.from({ length: H }, () => new Array(W).fill(false));
  const q = [from]; seen[from[1]][from[0]] = true;
  const prev = new Map();
  while (q.length) {
    const [x, y] = q.shift();
    if (x === to[0] && y === to[1]) {
      const path = []; let cur = to;
      while (cur) { path.unshift(cur); cur = prev.get(cur[0] + ',' + cur[1]); }
      return path;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (seen[ny][nx] || map[ny][nx] === '#') continue;
      if (ban && ban.has(nx + ',' + ny)) continue;
      seen[ny][nx] = true; prev.set(nx + ',' + ny, [x, y]); q.push([nx, ny]);
    }
  }
  return null;
}

// 从入口能到的所有格（给「门后独占区」用）
function flood(map, from, ban) {
  const seen = new Set([from[0] + ',' + from[1]]);
  const q = [from];
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (seen.has(k) || map[ny][nx] === '#') continue;
      if (ban && ban.has(k)) continue;
      seen.add(k); q.push([nx, ny]);
    }
  }
  return seen;
}

const REF = refStats();
const ref = (fi) => REF[fi] || { atk: 60, def: 40, hp: 2000, maxHp: 2000 };
E.newGame('none', {});   // 无头起一局：predict 读的是模块级 s，得先有它
const skipped = [];
const sum = { y: 0, r: 0, must: 0, detour: 0, cheap: 0, dear: 0, multi: 0, deadEnd: 0 };

D.floors.forEach((f, fi) => {
  let from = null, to = null;
  f.map.forEach((row, y) => {
    const a = row.indexOf('n'), b = row.indexOf('@'), u = row.indexOf('u');
    if (a >= 0) from = [a, y];
    if (b >= 0) from = [b, y];
    if (u >= 0) to = [u, y];
  });
  // 有门却没有 u 的层（第 45 层「第四道锁」）：上楼砖由引擎在 Boss 倒下后生成，地图上没有 u。
  // 老版本在这里整层 return ⇒ 第 45 层那两扇门（y 5,11 / r 4,9）从来没被量过，台账的 22 扇门永远对不上 20。
  // 退而求其次：这一层的「出口」就是守门的那只怪（Boss）所在的格。
  if (!to && f.boss) {
    const bc = f.boss;
    f.map.forEach((row, y) => { if (row.indexOf(bc) >= 0) to = [row.indexOf(bc), y]; });
  }
  if (!to || !from) { skipped.push(fi + 1); return; }
  const st = ref(fi);
  const doors = [];
  f.map.forEach((row, y) => { for (let x = 0; x < W; x++) if (DOOR.has(row[x])) doors.push([x, y, row[x]]); });
  const head = `第${fi + 1}层 ${f.name || ''}`;
  doors.forEach(([x, y, ch]) => {
    sum[ch]++;
    const p = bfs(f.map, from, to, new Set([x + ',' + y]));
    if (!p) {
      sum.must++;
      console.log(`${head}  ${ch}(${x},${y}) —— 必开（堵上就上不去）`);
      return;
    }
    const walk = p.slice(1, -1);   // 首格是落脚点、尾格是楼梯，都不算「路上的代价」
    let dmg = 0, mons = 0, otherDoors = 0;
    const s = E.state();
    s.atk = st.atk; s.def = st.def; s.hp = 1e9;
    walk.forEach(([a, b]) => {
      const c = f.map[b][a];
      if (DOOR.has(c)) otherDoors++;
      if (!isMon(c)) return;
      const q = E.predict(c);
      if (q && q.damage) { dmg += q.damage; mons++; }
    });
    // 门后独占区：完全绕不开这扇门才到得了的格子数
    const all = flood(f.map, from, null);
    const noD = flood(f.map, from, new Set([x + ',' + y]));
    const excl = [...all].filter((k) => !noD.has(k)).length;
    const pct = Math.round((dmg / Math.max(1, st.maxHp)) * 100);
    sum.detour++;
    if (pct < 5) sum.cheap++; else if (pct >= 25) sum.dear++;
    if (otherDoors) sum.multi++;
    if (excl <= 6) sum.deadEnd++;
    const tail = [
      `长 ${p.length}`,
      mons ? `${mons} 怪 / 承伤 ${dmg}（该层上限 ${Math.round(st.maxHp)} 的 ${pct}%）` : '沿途无怪',
      otherDoors ? `还要过 ${otherDoors} 扇门` : '不再过门',
      excl <= 6 ? `门后 ${excl} 格（死路/宝库）` : `门后 ${excl} 格（通路）`,
    ].join(' · ');
    console.log(`${head}  ${ch}(${x},${y}) —— 可绕：${tail}`);
  });
});

console.log('');
console.log(`合计：黄门 ${sum.y} + 红门 ${sum.r} = ${sum.y + sum.r} 扇`);
if (skipped.length) console.log(`  （没有出口砖也没守门怪的层：${skipped.join(' / ')} —— 未量）`);
console.log(`  必开 ${sum.must} 扇；可绕 ${sum.detour} 扇（承伤 <5% 的 ${sum.cheap} 扇、≥25% 的 ${sum.dear} 扇、还得再过别的门的 ${sum.multi} 扇、门后是死路/宝库的 ${sum.deadEnd} 扇）`);
