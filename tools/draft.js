// 地图草稿台：设计时逐层看 ASCII、指标、可用槽位。
//
// 用法：
//   node tools/draft.js --layout spine            看布局库里的一个
//   node tools/draft.js --raw '{"rooms":[[4,1,3,13]],"halls":[]}'
//   node tools/draft.js --plan RUST --at 2        看 plans.js 里某塔第 n 层（1 起）
//
// 输出三段：
//   ASCII（A=死路尽头 P=割点(咽喉) c=房间中心）
//   指标（密度/环/死路/房间/宽厅/占比）
//   槽位表：死路尽头坐标、割点坐标——放宝箱、门、怪的候选位
global.window = global;
const path = require('path');
const S = require('./spatial-audit.js');
const { build, COLS, ROWS } = require('./forge.js');

function statOf(g) {
  return S.stat(g.map((r) => r.join('')));
}

// 死路 / 割点 / 房间块
function slots(g) {
  const H = g.length, W = g[0].length;
  const open = (x, y) => y >= 0 && y < H && x >= 0 && x < W && g[y][x] !== '#';
  const dead = []; const deg = {};
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!open(x, y)) continue;
    let d = 0;
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { if (open(x + dx, y + dy)) d++; });
    deg[x + ',' + y] = d;
    if (d === 1) dead.push([x, y]);
  }
  // 割点：删掉它入口不通
  let from = null;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === 'n' || g[y][x] === '@') from = [x, y];
  const reachN = () => {
    const seen = Array.from({ length: H }, () => new Array(W).fill(false));
    if (!from) return seen;
    const q = [from]; seen[from[1]][from[0]] = true;
    while (q.length) {
      const [x, y] = q.shift();
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        if (!open(nx, ny) || seen[ny][nx]) return;
        seen[ny][nx] = true; q.push([nx, ny]);
      });
    }
    return seen;
  };
  const base = reachN();
  let total = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (open(x, y)) total++;
  const cuts = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (!open(x, y) || !base[y][x] || deg[x + ',' + y] < 2) continue;
    const old = g[y][x]; g[y][x] = '#';
    let n = 0;
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) if (open(xx, yy) && !base[yy][xx]) n++;
    // 重算：删格后从入口能到的数量
    const after = reachN();
    let lost = 0;
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) if (open(xx, yy) && !after[yy][xx]) lost++;
    g[y][x] = old;
    if (lost > 0) cuts.push([x, y]);
  }
  return { dead, cuts, deg };
}

function draw(g, sl) {
  const marks = new Map();
  sl.dead.forEach(([x, y]) => marks.set(x + ',' + y, 'A'));
  sl.cuts.forEach(([x, y]) => { if (!marks.has(x + ',' + y)) marks.set(x + ',' + y, 'P'); });
  return g.map((row, y) => row.map((c, x) => (c === '.' && marks.has(x + ',' + y) ? marks.get(x + ',' + y) : c)).join(''));
}

function report(g, label) {
  const s = S.stat(g.map((r) => r.join('')));
  const sl = slots(g);
  console.log(`\n== ${label || ''} ==`);
  draw(g, sl).forEach((r) => console.log('  ' + r));
  console.log(`  密度 ${s.density}  环 ${s.loops}  死路 ${s.dead}  房间 ${s.rooms}  宽厅 ${s.halls}  最短路 ${s.dist}  占比 ${s.ratio}  分 ${S.score(s)}`);
  console.log('  死路尽头：' + (sl.dead.length ? sl.dead.map(([x, y]) => `(${x},${y})`).join(' ') : '—'));
  console.log('  咽喉(割点)：' + (sl.cuts.length ? sl.cuts.map(([x, y]) => `(${x},${y})`).join(' ') : '—'));
  return s;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const li = argv.indexOf('--raw');
  if (li >= 0) {
    const { LAYOUTS, build: b } = require('./layouts.js');
    const spec = JSON.parse(argv[li + 1]);
    // 临时塞进布局库再 build
    LAYOUTS.__draft = spec;
    report(b('__draft'), 'draft');
    process.exit(0);
  }
  const lay = argv.indexOf('--layout');
  if (lay >= 0) { report(build(argv[lay + 1]), argv[lay + 1]); process.exit(0); }
  const pi = argv.indexOf('--plan');
  if (pi >= 0) {
    const P = require('./plans.js');
    const key = (argv[pi + 1] || '').toUpperCase();
    const at = parseInt(argv[argv.indexOf('--at') + 1] || '1', 10);
    const plan = (P[key] || [])[at - 1];
    if (!plan) { console.log('没有这一层'); process.exit(1); }
    const { render } = require('./forge.js');
    const { map } = render(plan, { main: plan.id.indexOf('main-') === 0 });
    report(map.map((r) => r.split('')), plan.id);
    process.exit(0);
  }
  console.log('用法见文件头');
}
