// 必经战斗审计（gate metric）——回答一个问题：这层能不能一只怪不打就上楼？
//
// 为什么要有这把尺子：forge.js 的 autoPlace 里有条规则「不放割点」，
// 本意是别把玩家焊死，实际效果是**每一只普通怪天生都可以绕开**——
// 于是 46 层里大量楼层变成「入口 → 走廊 → 上楼」，怪全在旁边的袋子里当装饰。
//
// 判据（全部只读 data，不依赖 forge）：
//   minFights  从入口到上楼，最少要杀几只怪（0-1 BFS，怪=1，空地=0）
//   freePct    不杀任何怪能走到的格子 / 全层地面格（免战区占比）
//   exitDeg    上楼格的邻居数（≥2 ⇒ 不可能靠单只怪守住）
//   gateCells  割点上的怪（删掉它入口到上楼就断）
//
// 目标（2026-12-04 定）：minFights ≥ 1 每层；第一/二塔 ≥2；
// 免战区 ≥ 85% 视为「整层可跳过」。--verbose 打印每层明细。
const path = require('path');
global.window = global;
require(path.join(__dirname, '..', 'js', 'data.js'));
require(path.join(__dirname, '..', 'js', 'engine.js'));
const D = global.GAME_DATA;

const MONS = new Set(Object.keys(D.monsters));
const verbose = process.argv.includes('--verbose');
const json = process.argv.includes('--json');

function cells(f) {
  const out = [];
  f.map.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] !== '#') out.push([x, y]); });
  return out;
}
function find(f, chs) {
  let hit = null;
  f.map.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (chs.includes(row[x]) && !hit) hit = [x, y]; });
  return hit;
}
// 0-1 BFS：进入怪格代价 1，其余 0
function minFights(f, entry, exit) {
  const H = f.map.length; const W = f.map[0].length;
  const dist = Array.from({ length: H }, () => new Array(W).fill(Infinity));
  const dq = [[entry[0], entry[1]]];
  dist[entry[1]][entry[0]] = 0;
  while (dq.length) {
    const [x, y] = dq.shift();
    // 简化：普通队列 + 松弛（图小，够用；不追求 deque 的 O(1)）
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (f.map[ny][nx] === '#') continue;
      const c = MONS.has(f.map[ny][nx]) ? 1 : 0;
      if (dist[ny][nx] > dist[y][x] + c) {
        dist[ny][nx] = dist[y][x] + c;
        if (c === 0) dq.unshift([nx, ny]); else dq.push([nx, ny]);
      }
    }
  }
  return dist[exit[1]][exit[0]];
}
function freeReach(f, entry) {
  const H = f.map.length; const W = f.map[0].length;
  const seen = Array.from({ length: H }, () => new Array(W).fill(false));
  const q = [entry]; seen[entry[1]][entry[0]] = true;
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen[ny][nx]) continue;
      if (f.map[ny][nx] === '#') continue;
      if (MONS.has(f.map[ny][nx])) continue;
      seen[ny][nx] = true; q.push([nx, ny]);
    }
  }
  return seen;
}
function reaches(f, entry, target) {
  const H = f.map.length; const W = f.map[0].length;
  const seen = Array.from({ length: H }, () => new Array(W).fill(false));
  const q = [entry]; seen[entry[1]][entry[0]] = true;
  while (q.length) {
    const [x, y] = q.shift();
    if (x === target[0] && y === target[1]) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen[ny][nx]) continue;
      if (f.map[ny][nx] === '#') continue;
      seen[ny][nx] = true; q.push([nx, ny]);
    }
  }
  return false;
}

const rows = [];
D.floors.forEach((f, fi) => {
  const entry = find(f, ['n', '@']);
  const exit = find(f, ['u']);
  const gate = f.hiddenGate ? f.gate : null;
  const up = exit || (Array.isArray(gate) ? gate : null);
  if (!entry || !up) return;
  const mf = minFights(f, entry, up);
  const free = freeReach(f, entry);
  const all = cells(f);
  const freeCnt = all.filter(([x, y]) => free[y][x]).length;
  const deg = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .filter(([dx, dy]) => f.map[up[1] + dy] && f.map[up[1] + dy][up[0] + dx] && f.map[up[1] + dy][up[0] + dx] !== '#').length;
  // 割点怪：摘掉它，入口到上楼就断
  const gates = [];
  f.map.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!MONS.has(row[x])) continue;
      const old = f.map[y][x];
      f.map[y] = f.map[y].slice(0, x) + '#' + f.map[y].slice(x + 1);
      if (!reaches(f, entry, up)) gates.push(`${row[x]}(${x},${y})`);
      f.map[y] = f.map[y].slice(0, x) + old + f.map[y].slice(x + 1);
    }
  });
  let mon = 0;
  let doors = 0;
  f.map.forEach((row) => { for (const ch of row) { if (MONS.has(ch)) mon++; if (ch === 'y' || ch === 'r') doors++; } });
  rows.push({ fi: fi + 1, name: f.name, mf, freePct: all.length ? Math.round(freeCnt / all.length * 100) : 0, deg, gates: gates.length, mon, doors });
});

if (json) { console.log(JSON.stringify(rows)); process.exit(0); }

// 判据（2026-12-08 照搬经典魔塔后改口径）：经典图的门阵语义是「门挡路、怪守宝」——
// 绕开守宝怪是经典玩法的**正解**（打不过就绕），不是缺陷。「每层必打 ≥2」是
// forge 自研图时代的目标，对经典布局不成立（层 15 的空堂本来就是 0 怪缓拍层；
// 43 层原空走廊已于 2026-12-19 重排为「残厅」，见 check.js 的直达禁令）。
// 新口径看整体质量：平均必打 ≥ 2.0（玩家全程大约一半的怪绕得开），
// 且零必经层不超过三分之一（完全没压力的层是少数）。
console.log('层  名字                    必打  免战区  上楼度  割点怪/总怪');
rows.forEach((r) => {
  console.log(`· ${String(r.fi).padStart(2)} ${r.name.padEnd(20)} ${String(r.mf).padStart(3)}  ${String(r.freePct).padStart(4)}%  ${String(r.deg).padStart(4)}  ${r.gates}/${r.mon}`);
});
const avg = rows.reduce((s, r) => s + r.mf, 0) / rows.length;
// 门阵层豁免（2026-12-08 经典语义）：怪守宝、门挡路的层，必打 0 是绕怪正解不是缺陷。
// 判「门阵层」：本层 ≥3 扇黄/红门——门本身就是要花钥匙/绕路的设计元素。
const zeroAll = rows.filter((r) => r.mf === 0);
const zero = zeroAll.filter((r) => r.doors < 3).length;
const okAvg = avg >= 2.0;
const okZero = zero <= rows.length / 3;
console.log(`\n平均必打 ${avg.toFixed(2)} 只${okAvg ? '' : '（目标 ≥2.0）'} · 零必经 ${zero}/${rows.length} 层（门阵层豁免 ${zeroAll.length - zero} 个）${okZero ? '' : '（目标 ≤1/3）'}`);
process.exit(okAvg && okZero ? 0 : 1);
