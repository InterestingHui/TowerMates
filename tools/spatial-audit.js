// 空间审计：给「这一层好不好玩」一把可量化的尺子。
//
// 为什么需要它：46 层地图靠肉眼比不出来。玩家说「简单」，但简单不是一个可以改的动词——
// 必须拆成可以数的东西：地板密度、独立环路、死路、最短路占比、房间数、宽厅面积。
// 这个脚本把每层拆成 6 个数，并给出一条总判据。
//
// 用法：
//   node tools/spatial-audit.js           审计 data.js 里的 46 层
//   node tools/spatial-audit.js --json    输出 JSON（给别的脚本吃）
//   node tools/spatial-audit.js --plan RUST   审计 plans.js 的某一塔（生成前预检）
//
// 指标的来历（都对「迷宫性」有直接因果）：
//   密度   地板格 / 内部格。太高=一片空地，太低=走廊细长没有房间。目标 0.42~0.62。
//   环数   图论独立回路 E-V+1。0 = 一棵树，任何一条路封死就断；≥2 才有绕路取舍。
//   死路   度为 1 且非出入口的格。死路是「诱惑」的载体：尽头必须有东西，否则是惩罚。
//   占比   最短路 / 地板格数。越低=主路越直（一眼看穿）；0.55~0.8 说明要绕。
//   房间   去掉 1 格宽咽喉后剩下的连通块数。多房间=有「一间一间隔开」的空间感。
//   宽厅   3×3 以上全空矩形的数量。魔塔不该有大片旷地，Boss 厅除外。
global.window = global;
const fs = require('fs');
const path = require('path');

function loadFloors() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'data.js'), 'utf8');
  const fn = new Function('window', code + '\nreturn window.GAME_DATA;');
  return fn({}).floors;
}

function grid(map) {
  const H = map.length, W = map[0].length;
  const open = (x, y) => y >= 0 && y < H && x >= 0 && x < W && map[y][x] !== '#';
  return { H, W, open };
}

function stat(map) {
  const { H, W, open } = grid(map);
  let V = 0, E = 0;
  const deg = Array.from({ length: H }, () => new Array(W).fill(0));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!open(x, y)) continue;
    V++;
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      if (open(x + dx, y + dy)) { E++; deg[y][x]++; }
    });
  }
  E /= 2;
  const loops = E - V + 1;
  const terminals = 'n@u';
  let dead = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (open(x, y) && deg[y][x] === 1 && terminals.indexOf(map[y][x]) < 0) dead++;
  }
  // 房间：把 1 格宽的咽喉（某个地板格，删掉后其邻居不再互通）当成「门」，
  // 用「删格后连通块增加」来近似。简化做法：找出所有割点，删掉再数连通块。
  const arts = articulation(map, open, H, W);
  let rooms = 1;
  if (arts.size) {
    const tmp = map.map((r) => r.split(''));
    arts.forEach((k) => { const [x, y] = k.split(',').map(Number); tmp[y][x] = '#'; });
    rooms = countComponents(tmp.map((r) => r.join('')), open0(H, W), H, W);
  }
  // 宽厅：3×3 全空窗口，再按连通合并成「空旷区」，取最大那块（格数）。
  // 原来数窗口个数，5×8 的 Boss 厅会被数成 24 处，等于惩罚「故意留空」。
  const win = Array.from({ length: H }, () => new Array(W).fill(false));
  for (let y = 1; y <= H - 4; y++) for (let x = 1; x <= W - 4; x++) {
    let all = true;
    for (let j = 0; j < 3 && all; j++) for (let i = 0; i < 3; i++) if (!open(x + i, y + j)) { all = false; break; }
    if (all) for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) win[y + j][x + i] = true;
  }
  const seenW = Array.from({ length: H }, () => new Array(W).fill(false));
  let empty = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!win[y][x] || seenW[y][x]) continue;
    let n = 0; const q = [[x, y]]; seenW[y][x] = true;
    while (q.length) {
      const [cx, cy] = q.shift(); n++;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const nx = cx + dx; const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || seenW[ny][nx] || !win[ny][nx]) return;
        seenW[ny][nx] = true; q.push([nx, ny]);
      });
    }
    empty = Math.max(empty, n);
  }
  // 最短路
  let from = null, to = null;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (map[y][x] === 'n' || map[y][x] === '@') from = [x, y];
    if (map[y][x] === 'u') to = [x, y];
  }
  let dist = 0;
  if (from && to) {
    const d = Array.from({ length: H }, () => new Array(W).fill(-1));
    d[from[1]][from[0]] = 0;
    const q = [from];
    while (q.length) {
      const [x, y] = q.shift();
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        if (open(nx, ny) && d[ny][nx] < 0) { d[ny][nx] = d[y][x] + 1; q.push([nx, ny]); }
      });
    }
    dist = d[to[1]][to[0]] < 0 ? 0 : d[to[1]][to[0]];
  }
  const manhattan = from && to ? Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]) : 0;
  const inner = (H - 2) * (W - 2);
  return {
    V, density: +(V / inner).toFixed(3), loops, dead, rooms, halls: empty,
    dist, ratio: V ? +(dist / V).toFixed(3) : 0,
    manhattan,
    detour: manhattan && dist ? +(dist / manhattan).toFixed(2) : 0,
    branch: V && dist ? +((V - dist) / V).toFixed(2) : 0,
  };
}

function open0(H, W) { return (x, y) => x >= 0 && y >= 0 && x < W && y < H; }

function articulation(map, open, H, W) {
  // Tarjan 割点（只对地板子图）
  const idx = new Map(); const low = new Map(); const arts = new Set();
  let counter = 0;
  const id = (x, y) => x + ',' + y;
  function dfs(x, y, px, py, root) {
    idx.set(id(x, y), counter); low.set(id(x, y), counter); counter++;
    let children = 0;
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      if (!open(nx, ny)) return;
      if (nx === px && ny === py) return;
      if (idx.has(id(nx, ny))) {
        low.set(id(x, y), Math.min(low.get(id(x, y)), idx.get(id(nx, ny))));
      } else {
        children++;
        dfs(nx, ny, x, y, false);
        low.set(id(x, y), Math.min(low.get(id(x, y)), low.get(id(nx, ny))));
        if (!root && low.get(id(nx, ny)) >= idx.get(id(x, y))) arts.add(id(x, y));
      }
    });
    if (root && children > 1) arts.add(id(x, y));
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (open(x, y) && !idx.has(id(x, y))) dfs(x, y, -1, -1, true);
  }
  // 不算出入口：它们是必经点，不是「房间门」
  ['n', '@', 'u'].forEach((c) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (map[y][x] === c) arts.delete(id(x, y));
  });
  return arts;
}

function countComponents(map, open, H, W) {
  const seen = Array.from({ length: H }, () => new Array(W).fill(false));
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (map[y][x] === '#' || seen[y][x]) continue;
    n++;
    const q = [[x, y]]; seen[y][x] = true;
    while (q.length) {
      const [cx, cy] = q.shift();
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
        if (seen[ny][nx] || map[ny][nx] === '#') return;
        seen[ny][nx] = true; q.push([nx, ny]);
      });
    }
  }
  return n;
}

// 总判据：一层的「迷宫分」。0~100，60 分是及格。
//
// 五个数各自对应一件玩家能感觉到的事：
//   detour  主路绕不绕。直通 = 一眼看穿（1.0 分低）；1.4~2.2 是「要拐两三个弯才到」。
//   branch  有多少地板不在主路上。这个数就是「可选支路」的体量，0.5 意味着一半的图是岔路。
//   empty   最大一块 3×3 以上的空地。魔塔不该有大片旷地，Boss 厅除外（boss 层传 true）。
//   dead    死路条数。死路是「诱惑」的载体，但超过 6 条就是绕人。
//   rooms   割点分割后的房间块。≥5 才有「一间一间隔开」的感觉。
function score(s, boss) {
  let p = 0;
  // detour 30 分：1.4~2.2 满分，1.0 得 6 分，>3 递减
  if (s.detour >= 1.4 && s.detour <= 2.2) p += 30;
  else if (s.detour < 1.4) p += 6 + (s.detour - 1.0) * 60;
  else p += Math.max(6, 30 - (s.detour - 2.2) * 18);
  // branch 25 分：0.55 满分
  p += Math.min(25, Math.max(0, (s.branch - 0.25) * 90));
  // empty 20 分：≤6 满分，每多一格扣 1.2；boss 层只扣一半
  const over = Math.max(0, s.halls - 12);
  p += Math.max(0, 20 - over * (boss ? 0.5 : 1.1));
  // dead 15 分：1~5 条满分
  p += s.dead === 0 ? 4 : s.dead <= 5 ? 15 : Math.max(4, 15 - (s.dead - 5) * 3);
  // rooms 10 分：5~10 间满分
  p += s.rooms >= 5 ? Math.min(10, 6 + (s.rooms - 5)) : s.rooms * 1.6;
  return Math.max(0, Math.round(Math.min(100, p)));
}

module.exports = { stat, score, loadFloors };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--layouts')) {
    // 生成前预检：布局库一层的形状好不好，跟元素放什么都无关，只看墙。
    const { LAYOUTS, build } = require('./forge.js');
    const ids = Object.keys(LAYOUTS);
    const rows = ids.map((id) => {
      const g = build(id);
      // 布局层还没有出入口（那是 plans 的事），临时把最下/最上的地板格当作出入口，
      // 只为了量「从底走到顶要绕多远」——这个数只看墙，跟元素放哪无关。
      const rowsG = g.map((r) => r.slice());
      let bot = null; let top = null;
      for (let y = g.length - 1; y >= 0 && !bot; y--) for (let x = 1; x < g[0].length - 1; x++) if (g[y][x] !== '#') { bot = [x, y]; break; }
      for (let y = 0; y < g.length && !top; y++) for (let x = 1; x < g[0].length - 1; x++) if (g[y][x] !== '#') { top = [x, y]; break; }
      if (bot) rowsG[bot[1]][bot[0]] = 'n';
      if (top) rowsG[top[1]][top[0]] = 'u';
      const s = stat(rowsG.map((r) => r.join('')));
      const boss = /tooth|belfry|chime|core|crown/.test(id);
      return { i: 0, name: id, ch: 0, ...s, score: score(s, boss) };
    });
    console.log('布局            地板  密度  环  死路  房间  空地  绕行  支路   分');
    rows.forEach((r) => {
      const bar = r.score >= 70 ? '★' : r.score >= 55 ? '·' : '✗';
      console.log(`${r.name.padEnd(14)} ${String(r.V).padStart(3)}  ${String(r.density).padStart(5)}`
        + `  ${String(r.loops).padStart(2)}  ${String(r.dead).padStart(2)}   ${String(r.rooms).padStart(2)}`
        + `   ${String(r.halls).padStart(3)}  ${String(r.detour).padStart(4)}  ${String(r.branch).padStart(4)}  ${String(r.score).padStart(3)} ${bar}`);
    });
    const avg = (k) => (rows.reduce((a, b) => a + b[k], 0) / rows.length).toFixed(2);
    console.log(`\n均值：密度 ${avg('density')} · 死路 ${avg('dead')} · 房间 ${avg('rooms')} · 空地 ${avg('halls')} · 绕行 ${avg('detour')} · 支路 ${avg('branch')} · 分 ${avg('score')}`);
    const bad = rows.filter((r) => r.score < 55);
    console.log(`不及格（<55）：${bad.length} 层 ${bad.map((r) => r.name).join(' ')}`);
    process.exit(0);
  }
  const floors = loadFloors();
  const rows = floors.map((f, i) => {
    const s = stat(f.map);
    return { i: i + 1, name: f.name, ch: f.chapter, ...s, score: score(s, !!f.boss) };
  });
  if (argv.includes('--json')) { console.log(JSON.stringify(rows, null, 1)); process.exit(0); }
  console.log(' #  名称                  地板  密度  环  死路  房间  空地  最短路  绕行  支路   分');
  rows.forEach((r) => {
    const bar = r.score >= 70 ? '★' : r.score >= 55 ? '·' : '✗';
    console.log(
      `${String(r.i).padStart(2)}  ${r.name.padEnd(18, '　')} ${String(r.V).padStart(3)}  ${String(r.density).padStart(5)}`
      + `  ${String(r.loops).padStart(2)}  ${String(r.dead).padStart(2)}   ${String(r.rooms).padStart(2)}`
      + `   ${String(r.halls).padStart(3)}   ${String(r.dist).padStart(3)}  ${String(r.detour).padStart(4)}  ${String(r.branch).padStart(4)}  ${String(r.score).padStart(3)} ${bar}`,
    );
  });
  const avg = (k) => (rows.reduce((a, b) => a + b[k], 0) / rows.length).toFixed(2);
  const pass = rows.filter((r) => r.score >= 60).length;
  console.log(`\n均值：密度 ${avg('density')} · 环 ${avg('loops')} · 死路 ${avg('dead')} · 房间 ${avg('rooms')} · 宽厅 ${avg('halls')} · 分 ${avg('score')}`);
  console.log(`及格（≥60）：${pass} / ${rows.length}`);
  process.exit(0);
}
