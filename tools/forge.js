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
  (L.halls || []).forEach(([x1, y1, x2, y2]) => {
    if (x1 !== x2 && y1 !== y2) throw new Error(`走廊不是横平竖直：${[x1, y1, x2, y2]}`);
    const dx = Math.sign(x2 - x1); const dy = Math.sign(y2 - y1);
    let x = x1; let y = y1;
    for (;;) {
      carve(x, y);
      if (x === x2 && y === y2) break;
      x += dx; y += dy;
    }
  });
  // pillars：房间中间的柱子。魔塔不该有 3×3 以上的空地——柱把大厅切成「绕柱子走」的小空间，
  // 比整片空地看着有设计感，也真的改变动线（绕柱 = 多两步）。柱只落在房间内部，不影响连通性。
  (L.pillars || []).forEach(([x, y]) => { g[y][x] = '#'; });
  (L.links || []).forEach(([i, j]) => {
    try { linkRooms(g, L.rooms, i, j); } catch (e) { throw new Error(`[${id}] ${e.message}`); }
  });
  if (L.autoLink) autoLink(g, L.rooms);
  return g;
}

// 声明式连接：`links: [[0,1],[1,2]]` = 房间 0 连房间 1、房间 1 连房间 2。
//
// 为什么不用手写走廊坐标：46 层、300 多条线段，写错一个 x 就整块地板不可达（第一稿断了 19 层）。
// 房间是设计（人在管），走廊是琐事（机在管）。
// 规则：在两间房的所有格子里找曼哈顿距离最近的一对，挖一条 L 形 1 格走廊；
// 先走较长的那条边（少拐一次弯）；只挖墙，不覆盖已有地板——走廊永远 1 格宽，不会把两间房并成空地。
function linkRooms(g, rooms, i, j) {
  const A = roomCells(rooms[i]); const B = roomCells(rooms[j]);
  let best = null;
  for (const [ax, ay] of A) for (const [bx, by] of B) {
    const d = Math.abs(ax - bx) + Math.abs(ay - by);
    if (d === 0) continue;
    if (!best || d < best.d) best = { d, ax, ay, bx, by };
  }
  if (!best) return;
  // 距离守卫：两个房间最短距离超过 5 格，说明 links 的索引写错了（连的不是想连的那两间）。
  // 这个坑真实发生过：r3 的 rooms 顺序是 [颈,顶厅,底厅,…]，links 却按 [顶厅,底厅,颈,…] 写，
  // 结果「连颈和顶厅」变成了「连底厅和顶厅」，在 x1 挖出一条 11 格的长走廊，
  // 黄门直接被绕过。距离守卫让这类错误在 build 时就炸，而不是等 check 半天。
  if (best.d > 5) throw new Error(`link ${i}-${j} 距离 ${best.d} 格，索引可能写反了`);
  const { ax, ay, bx, by } = best;
  const carveWall = (x, y) => {
    if (x >= 1 && x < COLS - 1 && y >= 1 && y < ROWS - 1) g[y][x] = '.';
  };
  if (Math.abs(ax - bx) >= Math.abs(ay - by)) {
    for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carveWall(x, by);
    for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carveWall(ax, y);
  } else {
    for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carveWall(bx, y);
    for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carveWall(x, ay);
  }
}

function roomCells([x, y, w, h]) {
  const out = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push([x + i, y + j]);
  return out;
}

// 自动连线：房间是我设计的，房间之间怎么接交给算法。
//
// 为什么：手写 halls 连接 46 层，300 多条线段，漏一条就整块地板不可达（五版第一稿断了 19 层）。
// 算法规则只有三条，读得懂也猜得到：
//   ① 连通块之间找最近的一对格（房间边缘到房间边缘）；
//   ② 挖一条 L 形 1 格走廊，先沿较长的那个方向走（少拐一次弯）；
//   ③ 只挖墙，不覆盖已有地板——走廊不会把两间房并成一片空地。
// 走廊天然细，正好是迷宫感要的那种「一条缝」。
function autoLink(g, rooms) {
  const H = ROWS; const W = COLS;
  const open = (x, y) => y >= 0 && y < H && x >= 0 && x < W && g[y][x] !== '#';
  const blocks = () => {
    const seen = Array.from({ length: H }, () => new Array(W).fill(false));
    const out = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (!open(x, y) || seen[y][x]) continue;
      const cells = []; const q = [[x, y]]; seen[y][x] = true;
      while (q.length) {
        const [cx, cy] = q.shift(); cells.push([cx, cy]);
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
          const nx = cx + dx; const ny = cy + dy;
          if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1 || seen[ny][nx] || g[ny][nx] === '#') return;
          seen[ny][nx] = true; q.push([nx, ny]);
        });
      }
      out.push(cells);
    }
    return out;
  };
  let guard = 0;
  for (;;) {
    if (guard++ > 40) throw new Error('autoLink 收敛失败');
    const bs = blocks();
    if (bs.length <= 1) return;
    // 主块：面积最大；同面积取更靠下的（入口在底部）
    bs.sort((a, b) => b.length - a.length || Math.max(...b.map(([, y]) => y)) - Math.max(...a.map(([, y]) => y)));
    const main = new Set(bs[0].map(([x, y]) => x + ',' + y));
    let best = null;
    for (let i = 1; i < bs.length; i++) {
      for (const [ax, ay] of bs[i]) {
        for (const [bx, by] of bs[0]) {
          const d = Math.abs(ax - bx) + Math.abs(ay - by);
          if (!best || d < best.d) best = { d, ax, ay, bx, by };
        }
      }
    }
    if (!best) return;
    // L 形：先走较长的那一段（拐弯少），只挖墙
    const { ax, ay, bx, by } = best;
    const carveWall = (x, y) => {
      if (x >= 1 && x < COLS - 1 && y >= 1 && y < ROWS - 1 && g[y][x] === '#') g[y][x] = '.';
    };
    if (Math.abs(ax - bx) >= Math.abs(ay - by)) {
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carveWall(x, by);
      for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carveWall(ax, y);
    } else {
      for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) carveWall(bx, y);
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) carveWall(x, ay);
    }
    void main;
  }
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
  // open：把布局自带的墙挖成地板。用于「凹龛」这类小改造——凹龛是要让人站进去的，
  // 它必须是**地板**。2026-12-04 用户报障：长公主说完话退到 (4,7)，那格在地图上是墙，
  // 引擎直接把 '#' 写成 '&'，于是她站在一块没有地砖的墙洞里（AO 压到全黑），
  // 看起来像「对话完就被塞进墙里」。挖开这一格，她才真的站在龛里。
  (plan.open || []).forEach(([x, y]) => {
    if (g[y] && g[y][x] === '#') g[y][x] = '.';
    else errs.push(`open(${x},${y}) 本来就是地板`);
  });
  const put = (ch, x, y) => {
    if (y < 0 || y >= ROWS || x < 0 || x >= COLS) { errs.push(`${ch}(${x},${y}) 越界`); return; }
    if (g[y][x] !== '.') { errs.push(`${ch}(${x},${y}) 落在墙上（该布局这里是 '${g[y][x]}'）`); return; }
    g[y][x] = ch;
  };
  // 先放入口/出口，再放元素（元素不许覆盖出入口）
  if (plan.entry) put(o.main ? '@' : 'n', plan.entry[0], plan.entry[1]);
  if (plan.exit) put('u', plan.exit[0], plan.exit[1]);
  // at：按房间索引放，取房间中心。46 层手算坐标必错，房间是设计单位，中心由布局算出来。
  // 想放房间的角上就用 put 写死坐标；想放「那间屋」就写 at。
  Object.keys(plan.at || {}).forEach((ch) => {
    (plan.at[ch] || []).forEach((ri) => {
      const r = LAYOUTS[plan.layout].rooms[ri];
      if (!r) { errs.push(`${ch} 指向不存在的房间 ${ri}`); return; }
      const x = r[0] + Math.floor((r[2] - 1) / 2);
      const y = r[1] + Math.floor((r[3] - 1) / 2);
      if (g[y] && (g[y][x] === 'n' || g[y][x] === '@' || g[y][x] === 'u')) {
        errs.push(`${ch} 房间 ${ri} 中心压住了出入口`);
        return;
      }
      put(ch, x, y);
    });
  });
  Object.keys(plan.put || {}).forEach((ch) => {
    (plan.put[ch] || []).forEach(([x, y]) => {
      if (g[y] && (g[y][x] === 'n' || g[y][x] === '@' || g[y][x] === 'u')) {
        errs.push(`${ch}(${x},${y}) 压住了出入口`);
        return;
      }
      put(ch, x, y);
    });
  });
  addVaults(g, plan, errs);
  autoPlace(g, plan, errs);
  // Boss 先落位（它守的是离上楼最近的那个咽喉），闸门再补其余咽喉——
  // 反过来会让普通怪占掉 Boss 位，把 Boss 挤到半路上去。
  anchorBoss(g, plan, errs);
  anchorGates(g, plan, errs);
  addSecret(g, plan, errs);
  stairBypass(g, plan, errs);
  // 作者声明必须活到最后（2026-12-02）：
  // 上面三个自动阶段都直接往 `g[][]` 里写，谁后写谁赢，而且一声不响——
  // 钟塔第 5 层就这么丢了设计稿上那扇红门（`put:{r:[[3,4]]}` 被 vault 的金币袋盖掉），
  // 连带「红钥匙在右下」成了死资源、楼层卡写着「左上那洞锁着红门」而那里其实是个黄门。
  // 三道自动放置的产出是**素材**，`put`/`at`/出入口是**设计**；素材盖掉设计必须当场报错。
  const authored = [];
  if (plan.entry) authored.push([o.main ? '@' : 'n', plan.entry[0], plan.entry[1]]);
  if (plan.exit) authored.push(['u', plan.exit[0], plan.exit[1]]);
  Object.keys(plan.at || {}).forEach((ch) => (plan.at[ch] || []).forEach((ri) => {
    const r = LAYOUTS[plan.layout].rooms[ri];
    if (!r) return;
    authored.push([ch, r[0] + Math.floor((r[2] - 1) / 2), r[1] + Math.floor((r[3] - 1) / 2)]);
  }));
  Object.keys(plan.put || {}).forEach((ch) => {
    if (ch === plan.boss) return;   // Boss 由 anchorBoss 定位，不校验原坐标
    (plan.put[ch] || []).forEach(([x, y]) => authored.push([ch, x, y]));
  });
  authored.forEach(([ch, x, y]) => {
    if (g[y] && g[y][x] !== ch) errs.push(`${ch}(${x},${y}) 被自动放置覆盖成了 '${g[y][x]}'`);
  });
  return { map: g.map((r) => r.join('')), errs };
}

// 楼梯不许把走廊劈开（2026-12-04 用户：「不要每次进新一层都弹窗问，点了就直接进」）。
// 89 个楼梯里有 9 个是**横向割点**——它站在一层唯一那条走廊正中，踩上去就换层，
// 于是这层的左右两半被它切断（上一版为此加过一次确认框，结果 80 个正常楼梯陪绑）。
// 现在改成：踩上就换层，把那 9 个楼梯挪进旁边的墙格做成凹龛，走廊那格还回地板。
// 唯一的判据是**挪完以后左右还通不通**，不认坐标、也不要求凹龛是个死胡同——
// 楼梯站在墙洞里就不再占走廊，它背后连着什么都无所谓。
function stairBypass(g, plan, errs) {
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const walk = (c) => c !== undefined && c !== '#' && c !== 'x';
  const nbs = (x, y) => {
    const out = [];
    for (const [dx, dy] of DIRS) if (walk(g[y + dy] && g[y + dy][x + dx])) out.push([x + dx, y + dy]);
    return out;
  };
  // 通用割点：把这一格抹掉，它原来的邻居们还在不在同一个连通块里。
  // 只看左右是不够的——无名塔第 16 层的楼梯站在「顶部走廊 + 右侧竖廊」的转角，
  // 左邻能走、右邻是墙，删掉它右侧 14 格全断，上一版因此漏判。
  const isCut = (x, y) => {
    const list = nbs(x, y);
    if (list.length < 2) return false;
    const keep = g[y][x];
    g[y][x] = '#';
    const seen = reach(g, list[0][0], list[0][1]);
    g[y][x] = keep;
    return list.slice(1).some(([nx, ny]) => !seen[ny][nx]);
  };
  const stillConnected = (x, y) => {
    // 原格现在是地板：邻居们必须仍然互通（否则等于把这一层劈开了）
    const list = nbs(x, y);
    if (list.length < 2) return true;
    const seen = reach(g, list[0][0], list[0][1]);
    return list.every(([nx, ny]) => seen[ny][nx]);
  };
  for (let y = 1; y < ROWS - 1; y++) {
    for (let x = 1; x < COLS - 1; x++) {
      const ch = g[y][x];
      if (ch !== 'u' && ch !== 'n') continue;
      if (!isCut(x, y)) continue;
      // 候选：水平两格（直接平移），再看斜上/斜下（转角凹龛）。
      // 斜格要求它的水平邻格是人能站的走廊，否则挖出来自己也到不了。
      const cands = [];
      for (const dx of [1, -1]) cands.push([x + dx, y, null]);
      for (const dx of [1, -1]) for (const dy of [1, -1]) cands.push([x + dx, y + dy, [x + dx, y]]);
      let done = false;
      for (const [nx, ny, via] of cands) {
        if (ny < 1 || ny > ROWS - 2 || nx < 1 || nx > COLS - 2) continue;
        if (g[ny][nx] !== '#') continue;
        if (via && !walk(g[via[1]][via[0]])) continue;
        g[ny][nx] = ch;
        g[y][x] = '.';
        const ok = stillConnected(x, y) && reach(g, x, y)[ny][nx];
        if (ok) {
          if (plan.exit && plan.exit[0] === x && plan.exit[1] === y) plan.exit = [nx, ny];
          if (plan.entry && plan.entry[0] === x && plan.entry[1] === y) plan.entry = [nx, ny];
          done = true;
          break;
        }
        g[ny][nx] = '#';
        g[y][x] = ch;
      }
      if (!done) errs.push(`楼梯 (${x},${y}) 是割点，四周没有能挪成凹龛的墙格`);
      else x++;
    }
  }
}

// Boss 必须守咽喉（2026-12-04）：Boss 原来是 `put` 死坐标，六版地图之后那格早就不是割点——
// 玩家能从旁边的平行走廊绕过去，第一座塔的 Boss 就这么成了摆设（第 5 层实测：上下分三条竖廊，
// Boss 只堵中间那条，从 x7 走右边就上去了）。
//
// 现在 Boss 的位置也交给算法：把 Boss 从地图上摘下来，找**删掉它、入口到上楼就断**的格子。
// 判据顺序：① 必须是割点（这是「必经」的定义）；② 优先「路口」（四邻里至少 3 格能走），
// 否则 Boss 会挤进 1 格宽的小走廊，看着像个杂兵；③ 取离上楼最近的——玩家走到它面前时
// 已经把这一层能拿的都拿了，是这一层的期末考试；④ 不许离入口 3 格内（一进门就撞 Boss）。
// 找不到割点就报错：那说明这层有多条完全平行的通道，Boss 卡不住，得先用 wall 封掉一条。
const BOSS_CH = '789NZYU';
function anchorBoss(g, plan, errs) {
  if (!plan.boss) return;
  const ch = plan.boss;
  let entry = null; let up = null; let old = null;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = g[y][x];
      if ((c === 'n' || c === '@') && !entry) entry = [x, y];
      if (c === 'u' && !up) up = [x, y];
      if (c === ch && BOSS_CH.indexOf(c) >= 0) old = [x, y];
    }
  }
  // 隐藏门层没有 u 砖（第 45 层），上楼点写在 plan.exit 或 plan.gate 里
  if (!up && plan.exit) up = plan.exit;
  if (!up && Array.isArray(plan.gate)) up = plan.gate;
  if (!entry || !up) { errs.push(`anchorBoss：找不到入口或上楼点`); return; }
  if (old) g[old[1]][old[0]] = '.';
  const cands = [];
  for (let y = 1; y < ROWS - 1; y++) {
    for (let x = 1; x < COLS - 1; x++) {
      if (g[y][x] !== '.') continue;
      if (x === up[0] && y === up[1]) continue;
      const dEntry = Math.abs(x - entry[0]) + Math.abs(y - entry[1]);
      if (dEntry < 4) continue;
      let deg = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (g[y + dy] && g[y + dy][x + dx] !== '#') deg++;
      }
      if (deg < 2) continue;
      g[y][x] = '#';
      const after = reach(g, entry[0], entry[1]);
      g[y][x] = '.';
      if (after[up[1]][up[0]]) continue;      // 绕得过去，不是咽喉
      cands.push({ x, y, deg, d: Math.abs(x - up[0]) + Math.abs(y - up[1]) });
    }
  }
  if (!cands.length) {
    errs.push(`anchorBoss：${ch} 找不到能卡住上楼的割点（这层有平行的双通道，先加 wall 封掉一条）`);
    if (old) g[old[1]][old[0]] = ch;
    return;
  }
  const wide = cands.filter((c) => c.deg >= 3);
  const pick = (wide.length ? wide : cands).sort((a, b) => a.d - b.d)[0];
  g[pick.y][pick.x] = ch;
  plan._bossAt = [pick.x, pick.y];
  plan._bossFrom = old || null;
}

// ---------- 闸门：主路上必须站着怪（2026-12-04）----------
//
// 为什么重写这一层：以前 autoPlace 有一条规则「不放割点——保证任何一只怪都不焊死主路」。
// 本意是别把玩家卡死，实际结果正好反过来：**每只普通怪天生都能绕开**，于是 45 层里
// 26 层可以一只怪不打直接上楼（平均必打 0.67 只）。玩家看到的是一条空走廊直通楼梯，
// 右边一屋子怪全是装饰。经典魔塔不是这样运作的：怪就是过路费，绕开是例外，不是常态。
//
// 现在分两类怪，各管一件事：
//   ① filler（auto 摆的）：仍在袋子里、走廊边，负责「绕路能拿到的资源」；
//   ② gate（这里摆的）：**必须站在割点上**，删掉它入口到上楼就断。
// 每层默认 2 个闸门（BOSS 层 1 个，第一层 1 个）。闸门不是新加的怪——是**把一只 filler
// 从袋子里挪到咽喉上**，总数和数值曲线都不变，只改站位。
//
// 为什么不用最小割：入口本身常常是一条死胡同（第 2 层入口 (1,13) 只有一个邻居），
// 最小割会选「入口上方那格」把玩家堵死在门口——数学上对，玩起来是灾难。
// 改用「枚举 1-割 / 2-割 + 按位置打分」：
//   · 1-割 = 真割点，一层有 1~12 个，优先；
//   · 没有 1-割（纯环，两条平行道）= 2-割，两条道各堵一只，玩家选哪条都要交一次税；
//   · 割完要求「入口侧还剩 ≥20% 的地面」，否则这刀切在门口，丢掉重选。
const MON_CH = 'ABCDEFGHIVRtiz{}eq,:;wg[]^_`%+-=*123456';
const isMon = (c) => MON_CH.indexOf(c) >= 0;
const INF_D = 9999;
// 强度表：越硬的怪越先放，而 cand 是按「离出入口远」排的 —— 于是强怪自然落在深处，
// 弱怪补在近处。这是经典魔塔的「越往上越难」，不是把数值都堆在最后一层。
// 强度表：越硬的怪越先放，而 cand 是按「离出入口远」排的 —— 于是强怪自然落在深处，
// 弱怪补在近处。这是经典魔塔的「越往上越难」，不是把数值都堆在最后一层。
// 2026-12-04：改成按 data 里的实际数值排序（score = hp/2 + atk + def）。
// 旧表是手写的，漏了 ` % + - = * [ ] ^ _ 这些——它们按 0 处理，闸门就专挑最硬的怪去守路
// （第 31 层把 40/17/26 的刻痕兽放到关卡上，玩家 30 攻打它要 10 回合，直接卡死）。
const POWER = {
  G: 3, A: 3, B: 4, t: 4, e: 6, C: 8, W: 8, D: 10, w: 11, ':': 12,
  E: 13, i: 13, q: 13, ',': 13, F: 14, '{': 14, g: 15, '`': 15, I: 17, H: 19,
  V: 19, '[': 21, '*': 24, '^': 25, '2': 25, R: 25, z: 27, '%': 28, '3': 31, ']': 32,
  ';': 39, '}': 41, N: 45, '7': 46, '8': 49, '-': 49, '_': 59, Z: 59, '+': 63,
  '9': 69, '1': 70, '4': 79, Y: 81, '6': 92, '5': 99, '=': 112, U: 175,
};

function bfsDist(g, src) {
  const d = Array.from({ length: ROWS }, () => new Array(COLS).fill(INF_D));
  const q = [src]; d[src[1]][src[0]] = 0;
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      if (g[ny][nx] === '#' || d[ny][nx] < INF_D) continue;
      d[ny][nx] = d[y][x] + 1; q.push([nx, ny]);
    }
  }
  return d;
}
// 0-1 BFS：踩到怪 +1，踩到空地 +0。返回值 = 这层「最少要杀几只」。
function minFights(g, entry, exit) {
  const dist = Array.from({ length: ROWS }, () => new Array(COLS).fill(INF_D));
  const dq = [entry]; dist[entry[1]][entry[0]] = 0;
  while (dq.length) {
    const [x, y] = dq.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      if (g[ny][nx] === '#') continue;
      const c = isMon(g[ny][nx]) ? 1 : 0;
      if (dist[ny][nx] > dist[y][x] + c) {
        dist[ny][nx] = dist[y][x] + c;
        if (c === 0) dq.unshift([nx, ny]); else dq.push([nx, ny]);
      }
    }
  }
  return dist[exit[1]][exit[0]];
}
const reachable = (g, from, to) => bfsDist(g, from)[to[1]][to[0]] < INF_D;

function passable(g) {
  let n = 0;
  for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) if (g[y][x] !== '#') n++;
  return n;
}

// 枚举割集：1-割 → 2-割 → 3-割（三通道大厅）。一次 BFS 同时算「通不通」和「入口侧多大」。
// 上限 3 是有理由的：割集越大，为了 +1 次必打要牺牲的怪越多，超过 3 就不值得，该改布局。
function enumCuts(g, entry, exit, forbid, areaFloor) {
  const cand = [];
  for (let y = 1; y < ROWS - 1; y++) {
    for (let x = 1; x < COLS - 1; x++) {
      if (g[y][x] !== '.' || forbid.has(x + ',' + y)) continue;
      if (x === entry[0] && y === entry[1]) continue;
      if (x === exit[0] && y === exit[1]) continue;
      cand.push([x, y]);
    }
  }
  const probe = (set) => {
    for (const [x, y] of set) g[y][x] = '#';
    const d = bfsDist(g, entry);
    for (const [x, y] of set) g[y][x] = '.';
    if (d[exit[1]][exit[0]] < INF_D) return null;      // 绕得过去，不是割
    let a = 0;
    for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) if (d[y][x] < INF_D) a++;
    return a >= areaFloor ? a : null;
  };
  for (let i = 0; i < cand.length; i++) {
    const area = probe([cand[i]]);
    if (area) return [{ cells: [cand[i]], area }];
  }
  const pairs = [];
  for (let i = 0; i < cand.length; i++) {
    for (let j = i + 1; j < cand.length; j++) {
      const area = probe([cand[i], cand[j]]);
      if (area) pairs.push({ cells: [cand[i], cand[j]], area });
    }
  }
  if (pairs.length) return pairs;
  const triples = [];
  for (let i = 0; i < cand.length; i++) {
    for (let j = i + 1; j < cand.length; j++) {
      for (let k = j + 1; k < cand.length; k++) {
        const area = probe([cand[i], cand[j], cand[k]]);
        if (area) triples.push({ cells: [cand[i], cand[j], cand[k]], area });
      }
    }
  }
  return triples;
}

// 上楼口收成单入口（2026-12-04）：楼梯如果在一条 2 格宽的道里，任何怪都守不住——
// 玩家从另一边绕进来就完事了。经典魔塔的楼梯永远是死路尽头：走到底，才能上去。
// 做法：逐个把上楼格的邻居改回墙，每改一格都验「全层仍连通」；改不动就停（不硬来）。
function narrowExit(g, entry, exit, errs) {
  for (let pass = 0; pass < 4; pass++) {
    const nb = [];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = exit[0] + dx; const ny = exit[1] + dy;
      if (!g[ny] || g[ny][nx] === '#' || g[ny][nx] === undefined) continue;
      nb.push([nx, ny]);
    }
    if (nb.length <= 1) return;
    let walled = false;
    for (const [nx, ny] of nb) {
      if (g[ny][nx] !== '.') continue;                    // 只封空地，不带道具/门/怪一起埋
      g[ny][nx] = '#';
      const d = bfsDist(g, entry);
      let ok = d[exit[1]][exit[0]] < INF_D;
      if (ok) {
        for (let y = 1; y < ROWS - 1 && ok; y++) {
          for (let x = 1; x < COLS - 1; x++) if (g[y][x] !== '#' && d[y][x] >= INF_D) { ok = false; break; }
        }
      }
      if (ok) {
        // 收窄之后剩下的那一个入口不能是「会弹遮罩的格子」（商店/祭坛/路遇/剧情 NPC）。
        // 否则玩家每次上楼都得先关一次弹窗——第 30 层就这么把摊主焊在楼梯口上了。
        const rest = [];
        for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const mx = exit[0] + ax; const my = exit[1] + ay;
          if (g[my] && g[my][mx] !== '#' && g[my][mx] !== undefined) rest.push(g[my][mx]);
        }
        if (rest.length === 1 && 'M&?!OQ'.indexOf(rest[0]) >= 0) ok = false;
      }
      if (ok) { walled = true; break; }
      g[ny][nx] = '.';
    }
    if (!walled) return;
  }
  errs.push('narrowExit：上楼口收不到 1 格宽（还留着 2 个以上入口）');
}

// 把一只 filler 挪到 (x,y)：挑**最弱**的那只（闸门要打得过），同强度里挑离目标最远的
// （别把两只闸门从同一个袋子里抽走）。返回是否成功。
function moveFillerTo(g, plan, x, y) {
  const list = plan._auto || [];
  let best = -1; let bestKey = null;
  for (let i = 0; i < list.length; i++) {
    const [ax, ay, ch] = list[i];
    if (g[ay][ax] !== ch) continue;
    const d = Math.abs(ax - x) + Math.abs(ay - y);
    if (d < 3) continue;
    const key = [(POWER[ch] || 0), -d];
    if (!bestKey || key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
      best = i; bestKey = key;
    }
  }
  if (best < 0) return false;
  const [ax, ay, ch] = list[best];
  g[ay][ax] = '.';
  g[y][x] = ch;
  list.splice(best, 1);
  return true;
}

function anchorGates(g, plan, errs) {
  const need = plan.gateN != null ? plan.gateN
    : (plan.boss ? 1 : (plan.id === 'rust-1' ? 1 : 2));
  if (need <= 0) return;
  let entry = null; let exit = null;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = g[y][x];
      if ((c === 'n' || c === '@') && !entry) entry = [x, y];
      if (c === 'u' && !exit) exit = [x, y];
    }
  }
  if (!exit && Array.isArray(plan.gate)) exit = plan.gate;
  // 终局层（第 46 层）没有上楼砖：这一层不需要守楼梯，直接跳过。
  if (!exit) return;
  if (!entry) { errs.push('anchorGates：找不到入口'); return; }
  narrowExit(g, entry, exit, errs);
  plan._gateAt = [];
  const total = passable(g);
  let guard = 0;
  while (minFights(g, entry, exit) < need && guard++ < 6) {
    const dE = bfsDist(g, entry);
    const maxD = dE[exit[1]][exit[0]];
    // 入口 4 格内不设卡；已有闸门 3 格内不重复（两只闸门贴在一起等于一只）
    const forbid = new Set();
    for (let y = 1; y < ROWS - 1; y++) {
      for (let x = 1; x < COLS - 1; x++) {
        if (Math.abs(x - entry[0]) + Math.abs(y - entry[1]) <= 3) forbid.add(x + ',' + y);
      }
    }
    (plan._gateAt || []).forEach(([gx, gy]) => {
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) forbid.add((gx + dx) + ',' + (gy + dy));
    });
    const cuts = enumCuts(g, entry, exit, forbid, Math.max(6, Math.floor(total * 0.2)));
    if (!cuts.length) { errs.push('anchorGates：这层找不到能设卡的位置（需要 wall 封一条平行通道）'); break; }
    // 均匀铺开：第 k 个闸门落在全程的 (k+1)/(need+1) 处；同深度优先「路口」（三面能走）
    const ideal = maxD * ((plan._gateAt.length + 1) / (need + 1));
    const score = ({ cells, area }) => {
      let s = 0;
      for (const [x, y] of cells) {
        let deg = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (g[y + dy] && g[y + dy][x + dx] && g[y + dy][x + dx] !== '#') deg++;
        }
        s += Math.abs(dE[y][x] - ideal) - (deg >= 3 ? 1.5 : 0);
      }
      // 割完入口侧剩太少 = 把人堵在门口；剩太多 = 等于在楼梯口收税，两种都扣分
      if (area < total * 0.2) s += 50;
      return s;
    };
    const pick = cuts.sort((a, b) => score(a) - score(b))[0];
    let moved = 0;
    for (const [x, y] of pick.cells) {
      if (!moveFillerTo(g, plan, x, y)) {
        const cnt = {};
        (plan._auto || []).forEach(([, , ch]) => { cnt[ch] = (cnt[ch] || 0) + 1; });
        const ch = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || 't';
        g[y][x] = ch;
      }
      plan._gateAt.push([x, y]);
      moved++;
    }
    if (!moved) break;
  }
}

// 46 层每层十来个元素，全写死坐标既慢、换布局时又一整片失效。
// 关键元素（门/钥匙/Boss/遗物/楼层）仍然手写——那是设计；杂兵与补给交给规则：
//   ① 贴墙优先（贴墙的怪像在守，站路中间的像在堵）；
//   ② 这里只摆 filler：**避开割点**，这些怪负责「绕路/清袋子的收益」，允许被绕开。
//      主路上的闸门由 anchorGates 另外摆——它专挑割点。两条规则分家，别再合成一条。
//   ③ 离入口/门/钥匙/宝箱至少 2 格；同一只怪四周 1 格不再放东西（别挤成一坨）；
//   ④ sym 层成对放（左右镜像）——对称是「看得出设计过」最便宜的办法。
function autoPlace(g, plan, errs) {
  const specs = plan.auto || {};
  const keys = Object.keys(specs);
  if (!keys.length) return;
  plan._auto = plan._auto || [];
  // & = 剧情 NPC（长公主薇洛）：自动摆杂兵时要当成「交互点」一起避开，
  // 否则凹龛里会先站一只锈鼠，薇洛说完话没地方退。
  const KEYCH = 'un@yrkLOQSXMKJTv!&';
  const anchor = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) if (KEYCH.indexOf(g[y][x]) >= 0) anchor.push([x, y]);
  }
  // 关键元素周围留一格：只留十字四邻，不再留满 3×3。
  // 密度重做后每层要摆 15~18 个元素，3×3 留白会把可用格吃光（bell-7 / main-19 直接放不下）。
  // 四邻已经足够挡住「怪贴脸堵门」，剩下的交给 isCut / isPocketMouth 两道硬检查。
  const near = (x, y) => anchor.some(([ax, ay]) => Math.abs(ax - x) + Math.abs(ay - y) <= 1);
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
  // 袋口检查（2026-11-30 加）：删掉这格后，只要有一个邻格回不到入口，它就是「通向某个袋的唯一出口」。
  // 怪站在这儿 = 玩家进了袋就出不来：sim 在第 15 层读到「到不了上楼」，玩家在真机上同样会困死。
  // 走廊中段的格子不算（删掉后两侧都还通），所以怪仍然可以守走廊，只是不能封袋。
  const isPocketMouth = (x, y) => {
    if (!entry) return false;
    const old = g[y][x];
    g[y][x] = '#';
    const seen = reachMap(g, entry[0], entry[1]);
    g[y][x] = old;
    let stuck = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx; const ny = y + dy;
      if (!g[ny] || g[ny][nx] === '#' || g[ny][nx] === undefined) continue;
      if (!seen[ny][nx]) stuck++;
    }
    return stuck > 0;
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
  // 排序：先贴墙（像在守），再「离出入口越远越优先」。
  // 原来第二键是 y 升序——怪全挤在顶部，把上楼门口堵死，sim 直接卡住。
  const far = (c) => Math.min(
    Math.abs(c.x - entry[0]) + Math.abs(c.y - entry[1]),
    exit ? Math.abs(c.x - exit[0]) + Math.abs(c.y - exit[1]) : 99,
  );
  cand.sort((a, b) => b.walls - a.walls || far(b) - far(a) || a.y - b.y);
  const taken = new Set();
  const place = (x, y, ch) => {
    if (x < 1 || x > COLS - 2 || y < 1 || y > ROWS - 2) return false;
    if (g[y][x] !== '.') return false;
    // 道具（药水/金币/圣水）不受「间隔」约束，可以紧挨着摆；只有怪需要留白。
    // 不这么分，bell-7 这种 48 格地板的窄层永远放不下 5 个金币。
    const isItemCh = 'pP$h'.indexOf(ch) >= 0;
    if (!isItemCh && taken.has(x + ',' + y)) return false;
    if (near(x, y)) return false;
    if (isCut(x, y)) return false;
    if (isPocketMouth(x, y)) return false;
    g[y][x] = ch;
    // 记下来：anchorGates 只会挪这些「机器摆的」怪；put/at 里的怪是设计，不许动。
    if (isMon(ch)) plan._auto.push([x, y, ch]);
    // 2026-12-01 密度重做：3×3 互斥下每层最多摆 8~9 个元素就满（70 格地板 ÷ 9），
    // 而经典魔塔每层要 15~20 个元素。缩到十字四邻后能摆 15~18 个，仍有留白不显得挤。
    if (!isItemCh) {
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) taken.add((x + dx) + ',' + (y + dy));
    }
    return true;
  };
  // 先按强度降序排一遍字符，再逐个放；同一字符内部仍按 cand 顺序（远处优先）。
  // 强度表 POWER 在文件上方（闸门也用同一张表挑「最弱的那只」去守路）。
  const order = keys.slice().sort((a, b) => (POWER[b] || 0) - (POWER[a] || 0));
  order.forEach((ch) => {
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

// 剪环造宝库（2026-12-01）：调研里「高等魔塔学」和《烬塔》都提到同一条——
// 手写出来的地图天生全是环，每格都有两条以上的路，于是**门一把都放不下去**（怎么摆都能绕过）。
// 做法是人工造割点：挑一个「袋口」（删掉它，里面那块就回不到入口），把袋口换成门，
// 袋里放东西。于是一扇门真的锁住一间屋，钥匙才有意义。
//
// 为什么自动挑：46 层的袋口位置随布局变，手写必错；而「袋口 + 门」在几何上天然成立。
// 袋里放「一袋金币 + 一把黄钥匙」：开门花 1 把钥匙、门后还 1 把，净消耗为 0，
// 玩家不会因为怕卡关而不敢开——这正是经典魔塔里「稳赚门」的做法。
function addVaults(g, plan, errs) {
  const want = plan.vault || 0;
  if (!want) return;
  const H = ROWS; const W = COLS;
  const open = (x, y) => y >= 0 && y < H && x >= 0 && x < W && g[y][x] !== '#';
  const reach = (fx, fy) => {
    const seen = Array.from({ length: H }, () => new Array(W).fill(false));
    const q = [[fx, fy]]; seen[fy][fx] = true;
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx; const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen[ny][nx] || g[ny][nx] === '#') continue;
        seen[ny][nx] = true; q.push([nx, ny]);
      }
    }
    return seen;
  };
  let from = null; let to = null;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!from && (g[y][x] === 'n' || g[y][x] === '@')) from = [x, y];
    if (g[y][x] === 'u') to = [x, y];
  }
  if (!from) return;
  const base = reach(from[0], from[1]);
  const cands = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (g[y][x] !== '.' || !base[y][x]) continue;
      const old = g[y][x]; g[y][x] = '#';
      const after = reach(from[0], from[1]);
      g[y][x] = old;
      // 硬约束：门不许卡在上楼的必经路上。
      // 不查这一条，addVaults 会把「入口正上方那格」当成袋口（删掉它上楼确实到不了 ⇒ 看似袋口），
      // 一放门就把整层变成「必须开这道门才能上楼」，钥匙不够就死档（sim 在灰塔第 1 层读到过）。
      if (to && !after[to[1]][to[0]]) continue;
      // 袋口：删掉它之后，至少有一个邻格回不到入口
      const inner = [];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx; const ny = y + dy;
        if (!open(nx, ny) || after[ny][nx]) continue;
        inner.push([nx, ny]);
      }
      if (!inner.length) continue;
      // 袋不能太小（至少 3 格），否则门后只有一格，开门的收益撑不起一把钥匙
      let size = 0;
      const seen = new Set();
      const q = inner.map(([a, b]) => [a, b]);
      while (q.length) {
        const [cx, cy] = q.shift();
        const k = cx + ',' + cy;
        if (seen.has(k) || !open(cx, cy) || after[cy][cx]) continue;
        seen.add(k); size++;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) q.push([cx + dx, cy + dy]);
      }
      if (size < 3) continue;
      // 袋里不许有关键设施：商店/祭坛/上楼/公主/路遇。
      // 不查这一条，vault 会把商人锁进门后——玩家得先花一把钥匙才能购物（ui-test 的
      // 「单击商店格一次就走到商人跟前」就是这么挂的，实际是设计错，不是探针错）。
      let hasFacility = false;
      for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
        if (after[yy][xx] || !open(xx, yy)) continue;
        if ('MXuT&?!'.indexOf(g[yy][xx]) >= 0) hasFacility = true;
      }
      if (hasFacility) continue;
      cands.push({ x, y, inner: inner[0], size });
    }
  }
  // gate（目标链，2026-12-01）：把门卡在**上楼必经路**上——这才是经典魔塔的「这一层要先找到钥匙」。
  // 和 vault 正好相反：vault 锁的是可选支路（稳赚门），gate 锁的是主路（必开）。
  // 硬约束：门只能放在「删掉它上楼就到不了」的格子上，且必须在离上楼最近的三格内，
  // 否则玩家会在半路被拦，不知道门后面就是楼梯。
  if (plan.gate === true) {
    let gx = null; let gy = null; let best = 99;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (g[y][x] !== '.' || !base[y][x]) continue;
        const d = to ? Math.abs(x - to[0]) + Math.abs(y - to[1]) : 99;
        if (d > 3 || d >= best) continue;
        const old = g[y][x]; g[y][x] = '#';
        const after = reach(from[0], from[1]);
        g[y][x] = old;
        if (to && after[to[1]][to[0]]) continue;   // 绕得过去就不是闸门
        best = d; gx = x; gy = y;
      }
    }
    if (gx == null) errs.push('gate：这一层找不到「上楼必经点」');
    else { g[gy][gx] = 'y'; plan._gateAt = [gx, gy]; }
  }
  if (!cands.length) { errs.push('vault：这一层找不到可做门的袋口'); return; }
  // 挑最大的几个袋：袋子越大，门后的收益越撑得住
  cands.sort((a, b) => b.size - a.size);
  // 袋内可落物的格子：必须还是空地。旧实现直接 `g[far]= 'o'`，把作者用 `put` 手放的东西
  // （钟塔第 5 层的红门）当场盖掉，而且不报错——这类静默覆盖是「地图与楼层卡打架」的源头。
  const freeIn = (c) => {
    const seen = new Set(); const out = [];
    const q = [[c.inner[0], c.inner[1]]];
    while (q.length) {
      const [cx, cy] = q.shift(); const k = cx + ',' + cy;
      if (seen.has(k) || !open(cx, cy) || g[cy][cx] === '#' || g[cy][cx] === 'y') continue;
      seen.add(k);
      if (g[cy][cx] === '.') out.push([cx, cy]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) q.push([cx + dx, cy + dy]);
    }
    return out;
  };
  let placed = 0;
  for (const c of cands) {
    if (placed >= want) break;
    if (g[c.y][c.x] !== '.') continue;
    const free = freeIn(c);
    if (!free.length) { errs.push(`vault 袋口(${c.x},${c.y}) 里没有空地放金币`); continue; }
    g[c.y][c.x] = 'y';
    // 袋里：一袋金币 + 一把黄钥匙（稳赚门）——挑袋内靠后的两格，互不相同
    const [gx, gy] = free[0];
    g[gy][gx] = 'o';
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const nx = gx + dx; const ny = gy + dy;
      if (g[ny] && g[ny][nx] === '.') { g[ny][nx] = 'k'; break; }
    }
    placed++;
  }
}

// 暗墙宝库（2026-12-01）：经典魔塔的「密道」。
//
// 做法：挑一条最深的死路，沿着它的方向往墙里挖两格——
//   第一格变成 'W'（看着还是墙，撞一下才塌），第二格放隐藏宝物。
// 为什么自动挑而不是手写坐标：46 层的死路位置随布局变，手写必错；
// 而「死路尽头往墙里挖」在几何上天然成立：死路只有一个出口，往里挖不会打通别的区域。
// 硬约束（不满足就跳过，不硬挖）：
//   ① 第二格必须在界内（x1..9 / y1..13）；② 第二格的其它三面必须是墙（挖出来才是一间密室，
//   不是一条通到别处的走廊）；③ 这条死路尽头不能已经站着东西（怪/道具/门）。
function addSecret(g, plan, errs) {
  if (!plan.secret) return;
  const item = plan.secretItem || 'c';
  const H = ROWS; const W = COLS;
  const open = (x, y) => y >= 0 && y < H && x >= 0 && x < W && g[y][x] !== '#';
  // 放宽版候选：不要求「死路」，只要「一格地板 + 一面墙 + 墙后还有一格界内空间」。
  // 五版地图的死路大多是袋（房间），没有 1 格宽的胡同，按死路找会一层都找不到。
  const cands = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (g[y][x] !== '.') continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const wx = x + dx; const wy = y + dy;
        const ix = x + dx * 2; const iy = y + dy * 2;
        if (ix < 1 || ix > W - 2 || iy < 1 || iy > H - 2) continue;
        if (g[wy][wx] !== '#' || g[iy][ix] !== '#') continue;
        // 密室除了开口那一面，其它三面必须都是墙——否则挖出来是走廊不是密室
        let walls = 0;
        for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (ix + ax === wx && iy + ay === wy) continue;
          if (!open(ix + ax, iy + ay)) walls++;
        }
        if (walls < 3) continue;
        // 别贴着出入口挖：上楼/入口上下两格以内跳过
        let nearEnd = false;
        for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
          if (g[yy][xx] !== 'u' && g[yy][xx] !== 'n' && g[yy][xx] !== '@') continue;
          if (Math.abs(xx - ix) + Math.abs(yy - iy) <= 2) nearEnd = true;
        }
        if (nearEnd) continue;
        cands.push({ x, y, wx, wy, ix, iy, depth: Math.abs(y - 7) * 2 + Math.abs(x - 5) });
      }
    }
  }
  if (!cands.length) { errs.push('secret：这一层找不到可挖的墙'); return; }
  cands.sort((a, b) => b.depth - a.depth);
  const c = cands[0];
  g[c.wy][c.wx] = 'x';
  g[c.iy][c.ix] = item;
  plan._secretAt = [c.wx, c.wy, c.ix, c.iy];
}

// 结构自检：连通性 / 出入口数量 / 门的位置 / 元素数量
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
    const block = `  const floors = [\n${out.join('\n')}\n  ];`;
    // --write：直接把新 floors 段替换进 js/data.js（跨平台，别再让 python 拼路径）
    if (argv.includes('--write')) {
      const fs = require('fs');
      const p = require('path').join(__dirname, '..', 'js', 'data.js');
      const src = fs.readFileSync(p, 'utf8');
      const start = src.indexOf('  const floors = [');
      if (start < 0) { console.error('data.js 里找不到 floors 段'); process.exit(1); }
      // 段尾锚不能带尾随 \n：data.js 在 Windows 上是 CRLF（2026-11-30 实测 1761 行全 CRLF），
      // 原先写死 '\n  ];\n' 找不到 ⇒ indexOf 返回 -1 ⇒ end=4，把整份旧段又抄了一遍（data.js 3212 行）。
      // 用不带尾行的锚 + 找不到就报错，绝不带着 -1 往下走。
      const endIdx = src.indexOf('\n  ];', start);
      if (endIdx < 0) { console.error('data.js 的 floors 段找不到结尾（\n  ];）'); process.exit(1); }
      const end = endIdx + '\n  ];'.length;
      // 写回时跟随原文件行尾，别制造混合行尾
      const eol = src.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
      const outBlock = eol === '\n' ? block : block.replace(/\n/g, eol);
      fs.writeFileSync(p, src.slice(0, start) + outBlock + src.slice(end), 'utf8');
      console.log(`✓ 已写入 js/data.js（${out.length} 层）`);
      process.exit(0);
    }
    console.log(block);
    process.exit(0);
  }
  if (argv.includes('--all')) Object.keys(LAYOUTS).forEach(show);
  if (!argv.length) { layoutAudit(); Object.keys(LAYOUTS).forEach(show); }
}
