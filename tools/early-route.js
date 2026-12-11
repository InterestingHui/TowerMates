// 早段路线账（2026-12-11 用户「第三层过不去，且要算好通关路线是存在且多条」）
// 只算锈塔（教学塔）1–5 层：**从入口到上楼，最少要打几只、那一趟要掉多少血**，
// 以及「删掉主线路上任意一只怪，是否还有一条不超过 N 场的路」——用来证明不是单点必死。
// 用法：node tools/early-route.js [--json]
global.window = global;
const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
require('../js/data.js');
const D = global.GAME_DATA;

// 进入本层时的玩家数值（取自 sim 的逐层出口读数，2026-12-11 20:5x 实测）：
// 第 3 层是从第 2 层出口进来的（80 血 / 12 攻 / 8 防），所以路线账按「进门那一刻」算。
const ENTRY = [
  { atk: 2, def: 1, hp: 22 },    // 1 门厅
  { atk: 7, def: 4, hp: 49 },    // 2 双厅
  { atk: 12, def: 8, hp: 80 },   // 3 岔梯
  { atk: 17, def: 11, hp: 42 },  // 4 围房
  { atk: 24, def: 15, hp: 40 },  // 5 锈王厅
];

function grid(fi, drop) {
  const rows = D.floors[fi].map.map((r) => r.split(''));
  if (drop) rows[drop.y][drop.x] = '.';
  return rows;
}
function ends(rows) {
  const H = rows.length, W = rows[0].length;
  let start = null, goal = null;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (rows[y][x] === 'n') start = { x, y };
    if (rows[y][x] === 'u') goal = { x, y };
  }
  return { start, goal, H, W };
}
// 0-1 BFS：怪=1、其它可走=0。返回 { fights, path }
function route(rows, start, goal, H, W) {
  const INF = 1e9;
  const cost = Array.from({ length: H }, () => Array(W).fill(INF));
  const prev = Array.from({ length: H }, () => Array(W).fill(null));
  cost[start.y][start.x] = 0;
  const dq = [[start.x, start.y]];
  while (dq.length) {
    const [x, y] = dq.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ch = rows[ny][nx];
      if (ch === '#') continue;
      const w = D.monsters[ch] && !D.monsters[ch].ghost ? 1 : 0;
      if (cost[y][x] + w < cost[ny][nx]) {
        cost[ny][nx] = cost[y][x] + w;
        prev[ny][nx] = [x, y];
        if (w === 0) dq.unshift([nx, ny]); else dq.push([nx, ny]);
      }
    }
  }
  const fights = cost[goal.y][goal.x];
  if (!(fights < INF)) return { fights: null, path: [] };
  let px = goal.x, py = goal.y;
  const path = [];
  while (px != null && py != null) {
    path.push({ x: px, y: py, ch: rows[py][px] });
    const q = prev[py][px];
    px = q ? q[0] : null; py = q ? q[1] : null;
  }
  return { fights, path: path.reverse() };
}
// 一战掉多少血：与引擎同口径（solid/magic/double/first 四支 + 盾）
function costOf(ch, fi, st) {
  const m = D.monAt(ch, fi);
  if (!m) return { dmg: 0, rounds: 0, m: null };
  const tr = m.trait || '';
  const eDef = tr === 'solid' ? st.atk - 1 : m.def;
  const myDef = tr === 'magic' ? 0 : st.def;
  const effAtk = st.atk;
  const out = effAtk - eDef;
  if (out <= 0) return { dmg: Infinity, rounds: null, m };
  const rounds = Math.ceil(m.hp / out);
  const per = Math.max(0, m.atk - myDef) * (tr === 'double' ? 1.7 : 1);
  const hits = tr === 'first' ? rounds : Math.max(0, rounds - 1);
  let dmg = hits * per;
  if (st.ward) dmg = Math.max(1, Math.floor(dmg * 0.88));
  return { dmg, rounds, m };
}

const FLOORS = [0, 1, 2, 3, 4];
const out = [];
for (const fi of FLOORS) {
  const rows = grid(fi);
  const { start, goal, H, W } = ends(rows);
  const r = route(rows, start, goal, H, W);
  const st = Object.assign({ ward: fi >= 2 }, ENTRY[fi]);   // 第 3 层起带守誓之盾
  const fights = r.path.filter((c) => D.monsters[c.ch] && !D.monsters[c.ch].ghost);
  let dmg = 0;
  const detail = fights.map((c) => {
    const k = costOf(c.ch, fi, st);
    if (Number.isFinite(k.dmg)) dmg += k.dmg;
    return `${c.ch}(${c.x},${c.y}) ${k.m ? k.m.name : '?'} ${k.rounds}回 ${Number.isFinite(k.dmg) ? k.dmg : '打不过'}`;
  });
  // 单点必死检验：把主路线上的每只怪拿掉一只，看还能不能 ≤ 原场数 + 2 上楼
  const holes = fights.map((c) => {
    const r2 = route(grid(fi, c), start, goal, H, W);
    return { at: `${c.x},${c.y}`, ch: c.ch, fights: r2.fights };
  });
  out.push({ floor: fi + 1, name: D.floors[fi].name, minFights: r.fights, dmg, entryHp: st.hp, detail, holes });
}

if (process.argv.includes('--json')) { console.log(JSON.stringify(out, null, 2)); }
else {
  for (const r of out) {
    const left = r.entryHp - r.dmg;
    console.log(`\n第 ${r.floor} 层 ${r.name}：必打 ${r.minFights} 只 · 这一趟掉 ${r.dmg} 血 · 进门 ${r.entryHp} → 上楼 ${Math.round(left)}`);
    console.log('  ' + r.detail.join('\n  '));
    console.log('  抽掉某只后仍可上楼（场数）：' + r.holes.map((h) => `${h.at}${h.ch}→${h.fights}`).join(' '));
  }
}
