// 地图锻造台：用「房间 + 走廊」描述平面，程序渲染成 11×11，再自检连通/门禁/元素。
//
// 为什么不再手画字符串：46 层的墙位图手写必错（少一个 # 就漏一格、多一个 # 就断一条路），
// 而「哪几块地是房间、哪几条是走廊」是人能一眼判断的结构。墙是渲染出来的，不是手填的。
//
// 用法：
//   node tools/forge.js --layouts           打印全部布局（目检结构）
//   node tools/forge.js --layer <n>         打印某一层的渲染结果（n 从 0 数）
//   node tools/forge.js --audit             对 data.js 现有 floors 跑结构审计
//   node tools/forge.js --emit              输出 floors 源码（写入 js/floors-table.js）
//
// 坐标一律 1..7 × 1..13（外墙之外）。房间 [x,y,w,h]；走廊 [x1,y1,x2,y2] 必须水平或垂直且 1 格宽。
global.window = global;
// 2026-11-30 竖屏长方形化：11×11 → 9×15。
// 为什么是 11×15（2026-11-30 用户定稿）：保留 11 列的横向布局语言，只把行数从 11 加到 15——
// 竖屏 390×844 下 stage 约 370×600，每格 33px、棋盘 363×495，上下各留 ~50px（旧正方形是 120px×2）。
const COLS = 11;
const ROWS = 15;

// ---------- 布局库 ----------
// 每个布局就是「哪些格子是地」。房间矩形 + 走廊线段，重叠无所谓（并集）。
// 设计原则：① 全连通；② 至少两个「层级」（近路 / 远路），否则没有绕路取舍；
// ③ 至少一块 3×3 以上的开阔地给 Boss 或大件；④ 不追求镜像对称——
//    对称的平面读起来像占位符，玩家记不住自己在哪。
// 设计原则（2026-11-29 二版）：每层必须长得不一样，且**每层二选一**——
//   **mirror（对称）**：有一条明确的轴，左右（或上下）照镜子。玩家一眼看懂结构，适合教学层与 Boss 厅。
//   **organic（有机）**：不照镜子，靠体块大小与走廊转折造节奏，适合资源层与抉择层。
// 一版的问题是 16 种布局在 46 层里循环（中庭用了 7 次、十字 6 次），玩家走到第四座塔还在同一张图上。
// 二版扩到 40 种，并给每种打上 sym 标签；每座塔按自己的性格选（锈=对称多、灰=有机多、钟=交替、主塔=混合）。
// 布局库已拆到 tools/layouts.js（9×15 的 40 种平面，见那边的口径说明）。
const LAYOUTS = require('./layouts.js').LAYOUTS;

// 渲染：COLS×ROWS 全墙 → 房间/走廊填地 → 包一圈外墙
function build(id) {
  const L = LAYOUTS[id];
  if (!L) throw new Error('没有这个布局：' + id);
  const g = Array.from({ length: ROWS }, () => new Array(COLS).fill('#'));
  const carve = (x, y) => {
    if (x >= 1 && x <= COLS - 2 && y >= 1 && y <= ROWS - 2) g[y][x] = '.';
  };
  L.rooms.forEach(([x, y, w, h]) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) carve(x + i, y + j);
  });
  L.halls.forEach(([x1, y1, x2, y2]) => {
    if (x1 !== x2 && y1 !== y2) throw new Error(`走廊不是横平竖直：${[x1, y1, x2, y2]}`);
    const dx = Math.sign(x2 - x1); const dy = Math.sign(y2 - y1);
    let x = x1; let y = y1;
    for (;;) {
      carve(x, y);
      if (x === x2 && y === y2) break;
      x += dx; y += dy;
    }
  });
  return g;
}

// 连通性：从 (fx,fy) 出发，返回可达集合
function reach(g, fx, fy) {
  const seen = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
  const q = [[fx, fy]];
  seen[fy][fx] = true;
  while (q.length) {
    const [x, y] = q.shift();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) return;
      if (seen[ny][nx] || g[ny][nx] === '#') return;
      seen[ny][nx] = true;
      q.push([nx, ny]);
    });
  }
  return seen;
}

function layoutAudit() {
  let bad = 0;
  Object.keys(LAYOUTS).forEach((id) => {
    const g = build(id);
    let start = null; let floors = 0;
    for (let y = 1; y <= ROWS - 2; y++) for (let x = 1; x <= COLS - 2; x++) {
      if (g[y][x] !== '#') { floors++; if (!start) start = [x, y]; }
    }
    const seen = reach(g, start[0], start[1]);
    let unreachable = 0;
    for (let y = 1; y <= ROWS - 2; y++) for (let x = 1; x <= COLS - 2; x++) {
      if (g[y][x] !== '#' && !seen[y][x]) unreachable++;
    }
    const ok = unreachable === 0;
    if (!ok) bad++;
    console.log(`${ok ? '✓' : '✗'} ${id.padEnd(12)} 地面 ${String(floors).padStart(2)} 格${unreachable ? ` · 不可达 ${unreachable}` : ''}`);
  });
  return bad;
}

function show(id) {
  const g = build(id);
  console.log(`\n== ${id} ==`);
  g.forEach((row) => console.log('  ' + row.join('')));
}

// ---------- 从「层设计卡」生成地图 ----------
// plan 一条：
//   { name, layout, entry:[x,y], exit:[x,y], put:{ 字符: [[x,y], …] }, tip }
// entry 写 '@'（主塔第一层）或 'n'；exit 写 'u'（齿塔没有 exit，用塔门代替）。
// put 里的坐标必须是布局的地面格——生成时逐格核，写错立刻报出来（这就是不再手画墙的理由）。
function render(plan, opts) {
  const o = opts || {};
  const g = build(plan.layout);
  const errs = [];
  // wall：把布局自带的某几格改回墙。用于「封掉第二条入口」这类局部改造——
  // 与其为一条要封的支路另做一个布局，不如就地改一格。
  (plan.wall || []).forEach(([x, y]) => {
    if (g[y] && g[y][x] !== '#') g[y][x] = '#';
    else errs.push(`wall(${x},${y}) 本来就是墙`);
  });
  const put = (ch, x, y) => {
    if (y < 0 || y >= ROWS || x < 0 || x >= COLS) { errs.push(`${ch}(${x},${y}) 越界`); return; }
    if (g[y][x] !== '.') { errs.push(`${ch}(${x},${y}) 落在墙上（该布局这里是 '${g[y][x]}'）`); return; }
    g[y][x] = ch;
  };
  // 先放入口/出口，再放元素（元素不许覆盖出入口）
  if (plan.entry) put(o.main ? '@' : 'n', plan.entry[0], plan.entry[1]);
  if (plan.exit) put('u', plan.exit[0], plan.exit[1]);
  Object.keys(plan.put || {}).forEach((ch) => {
    (plan.put[ch] || []).forEach(([x, y]) => {
      if (g[y] && (g[y][x] === 'n' || g[y][x] === '@' || g[y][x] === 'u')) {
        errs.push(`${ch}(${x},${y}) 压住了出入口`);
        return;
      }
      put(ch, x, y);
    });
  });
  autoPlace(g, plan, errs);
  return { map: g.map((r) => r.join('')), errs };
}

// ---------- 自动放置：杂兵 / 药水 / 金币 ----------
// 46 层每层十来个元素，全写死坐标既慢、换布局时又一整片失效。
// 关键元素（门/钥匙/Boss/遗物/楼层）仍然手写——那是设计；杂兵与补给交给规则：
//   ① 贴墙优先（贴墙的怪像在守，站路中间的像在堵）；
//   ② 不放割点（删掉这格会断路的格）——保证任何一只怪都不焊死主路；
//   ③ 离入口/门/钥匙/宝箱至少 2 格；同一只怪四周 1 格不再放东西（别挤成一坨）；
//   ④ sym 层成对放（左右镜像）——对称是「看得出设计过」最便宜的办法。
function autoPlace(g, plan, errs) {
  const specs = plan.auto || {};
  const keys = Object.keys(specs);
  if (!keys.length) return;
  // & = 剧情 NPC（长公主薇洛）：自动摆杂兵时要当成「交互点」一起避开，
  // 否则凹龛里会先站一只锈鼠，薇洛说完话没地方退。
  const KEYCH = 'un@yrkLOQSXMKJTv!&';
  const anchor = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) if (KEYCH.indexOf(g[y][x]) >= 0) anchor.push([x, y]);
  }
  const near = (x, y) => anchor.some(([ax, ay]) => Math.abs(ax - x) <= 1 && Math.abs(ay - y) <= 1);
  const findCh = (ch) => {
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (g[y][x] === ch) return [x, y];
    return null;
  };
  const entry = findCh('n') || findCh('@');
  const exit = findCh('u');
  const isCut = (x, y) => {
    if (!entry || !exit) return false;
    const old = g[y][x];
    g[y][x] = '#';
    const seen = reachMap(g, entry[0], entry[1]);
    g[y][x] = old;
    return !seen[exit[1]][exit[0]];
  };
  const cand = [];
  for (let y = 1; y <= ROWS - 2; y++) {
    for (let x = 1; x <= COLS - 2; x++) {
      if (g[y][x] !== '.') continue;
      if (near(x, y)) continue;
      let walls = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (g[y + dy] && g[y + dy][x + dx] === '#') walls++;
      }
      cand.push({ x, y, walls });
    }
  }
  cand.sort((a, b) => b.walls - a.walls || a.y - b.y || a.x - b.x);
  const taken = new Set();
  const place = (x, y, ch) => {
    if (x < 1 || x > COLS - 2 || y < 1 || y > ROWS - 2) return false;
    if (g[y][x] !== '.') return false;
    if (taken.has(x + ',' + y)) return false;
    if (near(x, y)) return false;
    if (isCut(x, y)) return false;
    g[y][x] = ch;
    for (let yy = y - 1; yy <= y + 1; yy++) {
      for (let xx = x - 1; xx <= x + 1; xx++) {
        if (g[yy] && g[yy][xx] === '.') taken.add(xx + ',' + yy);
      }
    }
    return true;
  };
  keys.forEach((ch) => {
    let left = specs[ch];
    for (let i = 0; i < cand.length && left > 0; i++) {
      const c = cand[i];
      if (g[c.y][c.x] !== '.') continue;
      if (!place(c.x, c.y, ch)) continue;
      left--;
      if (plan.sym && left > 0) {
        const mx = COLS - 1 - c.x;
        if (mx !== c.x && place(mx, c.y, ch)) left--;
      }
    }
    if (left > 0) errs.push(`${ch} 还差 ${left} 个：可用空格不够（这一步要 ${specs[ch]} 个）`);
  });
}

// 结构自检：连通性 / 出入口数量 / 门的位置 / 元素数量// 结构自检：连通性 / 出入口数量 / 门的位置 / 元素数量
function audit(plan, map) {
  const errs = [];
  const ch = (c) => {
    let n = 0;
    map.forEach((r) => { for (const x of r) if (x === c) n++; });
    return n;
  };
  const want = (c, n, label) => {
    // 入口字符有两种：主塔第一层是 '@'，其余是 'n'，都算「一个入口」
    const g = c === 'entry' ? (ch('n') + ch('@')) : ch(c);
    if (g !== n) errs.push(`${label || c} 期望 ${n} 个，实际 ${g}`);
  };
  if (plan.entry) want('entry', 1, '入口');
  if (plan.exit) want('u', 1, '上楼');
  // 连通：从入口走到上楼（把门当墙时也必须可达，除非门就是唯一路——那也算连通）
  let from = null; let to = null;
  map.forEach((row, y) => {
    for (let x = 0; x < COLS; x++) {
      if (row[x] === 'n' || row[x] === '@') from = [x, y];
      if (row[x] === 'u') to = [x, y];
    }
  });
  if (!from) errs.push('没有入口');
  if (from) {
    const seen = reachMap(map, from[0], from[1]);
    let iso = 0;
    map.forEach((row, y) => { for (let x = 0; x < COLS; x++) if (row[x] !== '#' && !seen[y][x]) iso++; });
    if (iso) errs.push(`${iso} 格不可达`);
    if (to && !seen[to[1]][to[0]]) errs.push('入口到上楼不连通');
  }
  return errs;
}

function reachMap(map, fx, fy) {
  const H = map.length, W = map[0].length;   // 按图自身尺寸（旧世界 11×11 也能审）
  const seen = Array.from({ length: H }, () => new Array(W).fill(false));
  const q = [[fx, fy]];
  seen[fy][fx] = true;
  while (q.length) {
    const [x, y] = q.shift();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
      if (seen[ny][nx] || map[ny][nx] === '#') return;
      seen[ny][nx] = true;
      q.push([nx, ny]);
    });
  }
  return seen;
}

module.exports = { LAYOUTS, build, reach, layoutAudit, render, audit, reachMap, COLS, ROWS };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--layouts')) {
    const bad = layoutAudit();
    process.exit(bad ? 1 : 0);
  }
  const li = argv.indexOf('--layout');
  if (li >= 0) { show(argv[li + 1]); process.exit(0); }
  const pi = argv.indexOf('--plan');
  if (pi >= 0) {
    const P = require('./plans.js');
    const key = (argv[pi + 1] || '').toUpperCase();
    const list = P[key] || [];
    if (!list.length) { console.log(`没有 ${key} 的层设计卡`); process.exit(1); }
    let bad = 0;
    list.forEach((plan, i) => {
      const { map, errs } = render(plan, { main: plan.id.indexOf('main-') === 0 });
      const a = audit(plan, map);
      const all = errs.concat(a);
      if (all.length) bad += all.length;
      const counts = {};
      map.join('').split('').forEach((c) => { if (c !== '#' && c !== '.') counts[c] = (counts[c] || 0) + 1; });
      console.log(`\n== ${plan.id} ${plan.name} [${plan.layout}] ${all.length ? '✗' : '✓'} ==`);
      if (plan.note) console.log('  意图：' + plan.note);
      map.forEach((row) => console.log('  ' + row));
      console.log('  元素：' + Object.keys(counts).sort().map((c) => `${c}×${counts[c]}`).join(' '));
      all.forEach((e) => console.log('  ✗ ' + e));
    });
    console.log(bad ? `\n✗ ${bad} 个问题` : '\n✓ 全部通过');
    process.exit(bad ? 1 : 0);
  }
  const ei = argv.indexOf('--emit');
  if (ei >= 0) {
    const P = require('./plans.js');
    const order = ['RUST', 'ASH', 'BELL', 'MAIN'];
    const towers = { RUST: 1, ASH: 2, BELL: 3, MAIN: 4 };
    const out = [];
    let bad = 0;
    // 锈塔用自己的三只怪（锈鼠 / 铁屑虫 / 咬齿），不跟主塔共用蝙蝠史莱姆——
    // 玩家第一次进塔看见的东西，应该只属于这座塔。塔二起改回通用怪池：
    // 那里要教的是「认怪的类型」，通用怪才是对的。
    const CHAR_MAP = { RUST: { A: 't', B: 'i', C: 'z' } };
    order.forEach((key) => {
      (P[key] || []).forEach((plan, i) => {
        const isMain = key === 'MAIN';
        let { map, errs } = render(plan, { main: isMain && i === 0 });
        const cm = CHAR_MAP[key];
        if (cm) map = map.map((r) => r.replace(/[A-Za-z]/g, (c) => cm[c] || c));
        const a = audit(plan, map);
        if (errs.length || a.length) { bad++; console.error(`✗ ${plan.id}: ${errs.concat(a).join('; ')}`); }
        const fields = [];
        const BOSS_CH = new Set(['7', '8', '9', 'N', 'Z', 'Y', 'U']);
        const foundBoss = map.join('').split('').find((c) => BOSS_CH.has(c));
        if (plan.note) fields.push(`      // ${plan.note}`);
        fields.push(`      name: ${JSON.stringify(plan.name)}, chapter: ${towers[key]},`);
        if (plan.hiddenGate) fields.push(`      hiddenGate: true, gate: [${plan.gate.join(', ')}],`);
        if (foundBoss) fields.push(`      boss: ${JSON.stringify(foundBoss)}, ambient: 'boss',`);
        else if (isMain && i >= 15 && i < 19) fields.push("      ambient: 'mist',");
        else if (isMain && i === 19) fields.push("      ambient: 'core',");
        fields.push(`      tip: ${JSON.stringify(plan.tip || '')},`);
        const body = map.map((r) => `        '${r}',`).join('\n');
        out.push(`    {\n${fields.join('\n')}\n      map: [\n${body}\n      ],\n    },`);
      });
    });
    if (bad) { console.error(`✗ ${bad} 层有问题，未输出`); process.exit(1); }
    console.log(`  const floors = [\n${out.join('\n')}\n  ];`);
    process.exit(0);
  }
  if (argv.includes('--all')) Object.keys(LAYOUTS).forEach(show);
  if (!argv.length) { layoutAudit(); Object.keys(LAYOUTS).forEach(show); }
}
