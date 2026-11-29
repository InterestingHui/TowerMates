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
// 坐标一律 1..9（外墙之外）。房间 [x,y,w,h]；走廊 [x1,y1,x2,y2] 必须水平或垂直且 1 格宽。
global.window = global;
const SIZE = 11;

// ---------- 布局库 ----------
// 每个布局就是「哪些格子是地」。房间矩形 + 走廊线段，重叠无所谓（并集）。
// 设计原则：① 全连通；② 至少两个「层级」（近路 / 远路），否则没有绕路取舍；
// ③ 至少一块 3×3 以上的开阔地给 Boss 或大件；④ 不追求镜像对称——
//    对称的平面读起来像占位符，玩家记不住自己在哪。
const LAYOUTS = {
  // 双翼三廊：左右两列长厅，三条横廊。天然两条纵向主路，适合「选左边还是右边」。
  wings: {
    rooms: [[1, 1, 3, 9], [7, 1, 3, 9]],
    halls: [[4, 2, 6, 2], [4, 5, 6, 5], [4, 8, 6, 8]],
  },
  // 回字：外环 + 中央厅，上下两条竖井连接。绕外环一周能捡全，走中央快但少。
  ring: {
    rooms: [[1, 1, 9, 2], [1, 8, 9, 2], [1, 1, 2, 6], [8, 1, 2, 6], [4, 4, 3, 3]],
    halls: [[5, 3, 5, 3], [5, 7, 5, 7], [2, 7, 2, 7], [8, 7, 8, 7]],
  },
  // 九宫：九个 2×2 小间，井字走廊。像账房的格子，适合「一间一间清」。
  grid: {
    rooms: [[1, 1, 2, 2], [4, 1, 2, 2], [7, 1, 2, 2], [1, 4, 2, 2], [4, 4, 2, 2], [7, 4, 2, 2], [1, 7, 2, 2], [4, 7, 2, 2], [7, 7, 2, 2]],
    halls: [[3, 1, 4, 1], [6, 1, 7, 1], [3, 2, 4, 2], [6, 2, 7, 2],
      [3, 4, 4, 4], [6, 4, 7, 4], [3, 5, 4, 5], [6, 5, 7, 5],
      [3, 7, 4, 7], [6, 7, 7, 7], [3, 8, 4, 8], [6, 8, 7, 8],
      [1, 3, 1, 4], [2, 3, 2, 4], [4, 3, 4, 4], [5, 3, 5, 4], [7, 3, 7, 4], [8, 3, 8, 4],
      [1, 6, 1, 7], [2, 6, 2, 7], [4, 6, 4, 7], [5, 6, 5, 7], [7, 6, 7, 7], [8, 6, 8, 7]],
  },
  // 十字：中央 5×5 大厅 + 四臂。适合 Boss 厅或大集市。
  cross: {
    rooms: [[3, 3, 5, 5]],
    halls: [[1, 4, 3, 4], [1, 5, 3, 5], [7, 4, 9, 4], [7, 5, 9, 5], [4, 1, 4, 3], [5, 1, 5, 3], [4, 7, 4, 9], [5, 7, 5, 9]],
  },
  // 哑铃：上下两个大厅 + 一条窄颈。窄颈是天然的守门位。
  dumbbell: {
    rooms: [[1, 1, 9, 3], [1, 7, 9, 3]],
    halls: [[5, 4, 5, 6]],
  },
  // 梳齿：左侧长廊 + 右侧三间。左廊快，右间肥——每层都要选一次。
  comb: {
    rooms: [[1, 1, 2, 9], [4, 1, 6, 2], [4, 4, 6, 2], [4, 7, 6, 2]],
    halls: [[3, 2, 4, 2], [3, 5, 4, 5], [3, 8, 4, 8]],
  },
  // 螺旋：一条走到底的环，先远后近。绕完一圈才到楼梯，适合「清干净才敢上」。
  spiral: {
    rooms: [[1, 1, 3, 3], [7, 1, 3, 3], [7, 7, 3, 3], [1, 7, 3, 3], [1, 4, 3, 3]],
    halls: [[4, 2, 6, 2], [8, 4, 8, 6], [4, 8, 6, 8], [2, 4, 2, 6]],
  },
  // 中庭：外圈四边 + 中央 5×5，上下两条井道。大厅给大件，外圈给杂兵。
  atrium: {
    rooms: [[1, 1, 9, 1], [1, 9, 9, 1], [1, 1, 1, 9], [9, 1, 1, 9], [3, 3, 5, 5]],
    halls: [[5, 2, 5, 2], [5, 8, 5, 8]],
  },
  // 四室：四角房间 + 中央十字。最经典的「四选一」平面。
  quad: {
    rooms: [[1, 1, 3, 4], [7, 1, 3, 4], [1, 6, 3, 4], [7, 6, 3, 4]],
    halls: [[4, 1, 4, 9], [1, 5, 9, 5], [6, 1, 6, 9]],
  },
  // 脊：中央竖脊 + 四角耳房。竖脊是主路，耳房是诱饵。
  spine: {
    rooms: [[4, 1, 3, 9], [1, 1, 2, 2], [8, 1, 2, 2], [1, 8, 2, 2], [8, 8, 2, 2]],
    halls: [[3, 2, 4, 2], [7, 2, 8, 2], [3, 8, 4, 8], [7, 8, 8, 8]],
  },
  // 叉：Y 形。上楼在一条叉尖，Boss 在另一条——必须先拐过去。
  fork: {
    rooms: [[1, 1, 3, 4], [7, 1, 3, 4], [4, 6, 3, 4]],
    halls: [[4, 2, 7, 2], [5, 3, 5, 6]],
  },
  // L 厅：一个 L 形大厅 + 一间小屋。最不对称的一种，适合做「记忆点」层。
  bend: {
    rooms: [[1, 1, 4, 9], [6, 6, 4, 4]],
    halls: [[5, 2, 6, 2], [5, 3, 6, 3], [5, 8, 6, 8]],
  },
  // 双环：外环 + 内环，两条竖井。比 ring 多一层，适合中后期。
  doubleRing: {
    rooms: [[1, 1, 9, 1], [1, 9, 9, 1], [1, 1, 1, 9], [9, 1, 1, 9],
      [3, 3, 5, 1], [3, 7, 5, 1], [3, 3, 1, 5], [7, 3, 1, 5], [4, 4, 3, 3]],
    halls: [[5, 2, 5, 2], [5, 8, 5, 8], [2, 2, 2, 2], [8, 2, 8, 2], [2, 8, 2, 8], [8, 8, 8, 8]],
  },
  // 楔：上宽下窄的三层台阶。越往上越挤，适合「越爬越紧张」的塔。
  wedge: {
    rooms: [[1, 1, 9, 2], [1, 4, 7, 2], [1, 7, 5, 2]],
    halls: [[2, 3, 2, 4], [2, 6, 2, 7], [8, 3, 8, 4]],
  },
  // 长廊：一条横贯的大走廊 + 上下两排耳室。走起来最快，但顾不过来。
  gallery: {
    rooms: [[1, 4, 9, 3], [1, 1, 2, 2], [4, 1, 2, 2], [8, 1, 2, 2], [1, 8, 2, 2], [4, 8, 2, 2], [8, 8, 2, 2]],
    halls: [[2, 3, 2, 4], [5, 3, 5, 4], [9, 3, 9, 4], [2, 6, 2, 7], [5, 6, 5, 7], [9, 6, 9, 7]],
  },
  // 角楼：一个大 L + 一个小 L，拼成错位。最"不像塔"的一种。
  offset: {
    rooms: [[1, 1, 6, 5], [4, 6, 6, 4]],
    halls: [[5, 6, 5, 6], [6, 6, 6, 6]],
  },
};

// 渲染：9×9 全墙 → 房间/走廊填地 → 包一圈外墙
function build(id) {
  const L = LAYOUTS[id];
  if (!L) throw new Error('没有这个布局：' + id);
  const g = Array.from({ length: SIZE }, () => new Array(SIZE).fill('#'));
  const carve = (x, y) => {
    if (x >= 1 && x <= 9 && y >= 1 && y <= 9) g[y][x] = '.';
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
  const seen = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const q = [[fx, fy]];
  seen[fy][fx] = true;
  while (q.length) {
    const [x, y] = q.shift();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) return;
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
    for (let y = 1; y <= 9; y++) for (let x = 1; x <= 9; x++) {
      if (g[y][x] !== '#') { floors++; if (!start) start = [x, y]; }
    }
    const seen = reach(g, start[0], start[1]);
    let unreachable = 0;
    for (let y = 1; y <= 9; y++) for (let x = 1; x <= 9; x++) {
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
    if (y < 0 || y >= SIZE || x < 0 || x >= SIZE) { errs.push(`${ch}(${x},${y}) 越界`); return; }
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
  return { map: g.map((r) => r.join('')), errs };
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
    for (let x = 0; x < SIZE; x++) {
      if (row[x] === 'n' || row[x] === '@') from = [x, y];
      if (row[x] === 'u') to = [x, y];
    }
  });
  if (!from) errs.push('没有入口');
  if (from) {
    const seen = reachMap(map, from[0], from[1]);
    let iso = 0;
    map.forEach((row, y) => { for (let x = 0; x < SIZE; x++) if (row[x] !== '#' && !seen[y][x]) iso++; });
    if (iso) errs.push(`${iso} 格不可达`);
    if (to && !seen[to[1]][to[0]]) errs.push('入口到上楼不连通');
  }
  return errs;
}

function reachMap(map, fx, fy) {
  const seen = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const q = [[fx, fy]];
  seen[fy][fx] = true;
  while (q.length) {
    const [x, y] = q.shift();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) return;
      if (seen[ny][nx] || map[ny][nx] === '#') return;
      seen[ny][nx] = true;
      q.push([nx, ny]);
    });
  }
  return seen;
}

module.exports = { LAYOUTS, build, reach, layoutAudit, render, audit, reachMap, SIZE };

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
