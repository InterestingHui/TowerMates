// 地图校验：尺寸 / 必要元素 / 连通性
global.window = global;
require('../js/data.js');
const D = global.GAME_DATA;
// 尺寸（2026-12-08 照搬经典魔塔）：全塔各层必须统一尺寸，但不再钉死 11×15——
// 经典 24 层导入的层是 13×13（含外墙）。引擎 useMap() 与渲染 setBoardSize() 本就按图自适应，
// 尺寸的约束只有一条：同一局里每层一样大（存档 maps 数组按层切换，尺寸乱了视野会跳）。
const dims = D.floors.map((f) => f.map.length + 'x' + (f.map[0] ? f.map[0].length : 0));
const uniqueDims = [...new Set(dims)];
const COLS = D.floors[0].map[0].length;
const ROWS = D.floors[0].map.length;
let bad = 0;

function err(msg) {
  bad++;
  console.log('✗ ' + msg);
}

if (uniqueDims.length > 1) err('全塔尺寸不统一: ' + uniqueDims.join(' / '));

D.floors.forEach((f, fi) => {
  console.log(`\n== 第 ${fi + 1} 层 ${f.name} ==`);
  if (f.map.length !== ROWS) err(`行数 ${f.map.length} != ${ROWS}`);
  f.map.forEach((row, y) => {
    if (row.length !== COLS) err(`第 ${y} 行长度 ${row.length} != ${COLS}: "${row}"`);
  });
  const flat = f.map.join('');
  const counts = {};
  for (const ch of flat) counts[ch] = (counts[ch] || 0) + 1;
  console.log('  元素:', Object.keys(counts).sort().map((k) => `${k}:${counts[k]}`).join(' '));
  // 塔结构（2026-11-28）：层不再按数组首尾判，而是按它所属的塔判——
  // 主塔第一层有 @、没有 n；齿塔第一层有 n（回塔群）；只有主塔最后一层（锁芯）没有 u，
  // 齿塔最后一层的 u 是「塔门」，必须有且只有一个。
  const tw = D.towerOf(fi);
  const isFirst = fi === tw.floors[0];
  const isLast = fi === tw.floors[tw.floors.length - 1];
  const isMainEntry = !!tw.main && fi === tw.floors[0];
  if (isMainEntry && counts['@'] !== 1) err('主塔第一层应有且仅有 1 个 @');
  if (!isMainEntry && counts['@']) err('只有主塔第一层能有 @');
  if (isLast) {
    const wantUp = tw.main ? 0 : 1;
    if ((counts['u'] || 0) !== wantUp) err(`${tw.name} 最后一层应有 ${wantUp} 个塔门 u（实际 ${counts['u'] || 0}）`);
  } else if (!f.hiddenGate && counts['u'] !== 1) {
    err(`应有且仅有 1 个上楼 u（实际 ${counts['u'] || 0}）`);
  }
  if (f.hiddenGate && counts['u']) err('隐藏门层的上楼应由脚本生成，不应写在地图里');
  if (isFirst) {
    const wantDown = tw.main ? 0 : 1;
    if ((counts['n'] || 0) !== wantDown) err(`${tw.name} 第一层应有 ${wantDown} 个 n（实际 ${counts['n'] || 0}）`);
  } else if (counts['n'] !== 1) {
    err(`应有且仅有 1 个下楼 n（实际 ${counts['n'] || 0}）`);
  }

  // 齿塔的门必须「站得下去、走得开」（2026-11-29 加练游戏性）：进塔时人就落在门砖上
  // （与「上楼落在 n 砖上」同一惯例），所以门砖四邻至少得有一格能走——
  // 否则玩家一落地就动不了，除了踩门出去没有第二步。
  if (isFirst && !tw.main) {
    let nx = -1, ny = -1;
    f.map.forEach((row, y) => { const x = row.indexOf('n'); if (x >= 0 && ny < 0) { nx = x; ny = y; } });
    const spots = [[0, -1], [-1, 0], [1, 0], [0, 1]].filter(([dx, dy]) => {
      const x = nx + dx, y = ny + dy;
      return y >= 0 && y < ROWS && x >= 0 && x < COLS && f.map[y][x] !== '#';
    });
    if (ny >= 0 && !spots.length) err(`${tw.name} 第一层的塔门四周全是墙（人一落地就动不了）`);
  }

  // 连通性：把门/怪物都视为可通过，找物理隔离区
  const entryCh = isFirst ? (tw.main ? '@' : 'n') : 'n';
  const start = f.map.findIndex((r) => r.includes(entryCh));
  const sx = f.map[start].indexOf(entryCh);
  const seen = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
  const q = [[sx, start]];
  seen[start][sx] = true;
  while (q.length) {
    const [x, y] = q.shift();
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) return;
      if (seen[ny][nx]) return;
      if (f.map[ny][nx] === '#') return;
      seen[ny][nx] = true;
      q.push([nx, ny]);
    });
  }
  let isolated = 0;
  f.map.forEach((row, y) => {
    for (let x = 0; x < COLS; x++) {
      const ch = row[x];
      if (ch === '#') continue;
      if (!seen[y][x]) {
        isolated++;
        console.log(`  ⚠ 隔离物 "${ch}" at (${x},${y})`);
      }
    }
  });
  if (isolated) err(`${isolated} 个格子不可达`);
});

// ---------- 关键通道：入口 → 上楼 ----------
// 商店 M / 祭坛 X / 路遇 ? / 剧情 J 踩上去会弹全屏遮罩并中断自动寻路。
// 一旦它成为上下层之间唯一的通道格，玩家每次点远处都被拦下，等于把这一层锁死。
// Boss 与门是设计上允许堵路的（打掉 / 开门即可），不在此列。
const OVERLAY_TILES = new Set(['M', 'X', '?', 'J', 'K', 'T']);
function bfsReach(f, from, to, ban) {
  if (!from || !to) return false;
  const seen = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
  const q = [from];
  seen[from[1]][from[0]] = true;
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      if (seen[ny][nx] || f.map[ny][nx] === '#') continue;
      if (ban && nx === ban[0] && ny === ban[1]) continue;
      if (nx === to[0] && ny === to[1]) return true;
      seen[ny][nx] = true;
      q.push([nx, ny]);
    }
  }
  return false;
}
D.floors.forEach((f, fi) => {
  const entryCh = D.towerOf(fi).main && fi === D.towerOf(fi).floors[0] ? '@' : 'n';
  let from = null, to = null;
  f.map.forEach((row, y) => {
    const a = row.indexOf(entryCh), b = row.indexOf('u');
    if (a >= 0) from = [a, y];
    if (b >= 0) to = [b, y];
  });
  if (!to) return; // 顶层 / 隐藏层没有上楼
  if (!bfsReach(f, from, to)) { err(`第 ${fi + 1} 层：入口到上楼不连通`); return; }
  const choke = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const ch = f.map[y][x];
      if (ch === '#' || ch === 'u' || ch === entryCh) continue;
      if (OVERLAY_TILES.has(ch) && !bfsReach(f, from, to, [x, y])) choke.push(`${ch}(${x},${y})`);
    }
  }
  if (choke.length) err(`第 ${fi + 1} 层：会弹遮罩的格子焊死在唯一通路上 ${choke.join(' ')}`);
});

// ---------- 直达禁令（2026-12-19 用户：「后续的塔可以直达下一层，关卡设计不合理」）----------
// 判据：把墙、怪、黄/红门都当场不可通行——若入口仍能走到上楼，说明这层可以一只怪不打、
// 一把钥匙不花直接上楼。经典布局的「怪守宝、门挡路」允许绕怪，不允许整层白送。
// （空堂 15 仍零怪：外圈路被一扇黄门挡着，算「开了门才过」，不是直达。）
{
  const MON = D.monsters;
  D.floors.forEach((f, fi) => {
    const tw = D.towerOf(fi);
    const entryCh = tw.main && fi === tw.floors[0] ? '@' : 'n';
    let from = null, to = null;
    f.map.forEach((row, y) => {
      const a = row.indexOf(entryCh), b = row.indexOf('u');
      if (a >= 0) from = [a, y];
      if (b >= 0) to = [b, y];
    });
    if (!to && f.hiddenGate && Array.isArray(f.gate)) to = f.gate;
    if (!from || !to) return;
    const seen = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
    const q = [from];
    seen[from[1]][from[0]] = true;
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || seen[ny][nx]) continue;
        const ch = f.map[ny][nx];
        if (ch === '#' || ch === 'y' || ch === 'r' || MON[ch]) continue;
        seen[ny][nx] = true;
        q.push([nx, ny]);
      }
    }
    if (seen[to[1]][to[0]]) err(`第 ${fi + 1} 层「${f.name}」：入口到上楼存在不遇怪、不开门的直通路径（可直达下一层）`);
  });
}

// ---------- 必经下限（2026-12-21 用户：「很多层几乎都可以只打很少的怪，或者只花几个钥匙就能上下一层」） ----------
// 判据：门当免费（钥匙再多也绕不开），只数挡路怪——非 Boss、非空堂的层，入口→上楼最少要打 2 只；
// Boss 层至少要碰上 Boss 本人（1 只）。空堂（15 层）是唯一零怪层，按层名承诺豁免。
// （全量翻修后普通层实际已是 ≥3 只，这条线守住不再退化。）
{
  const MON = D.monsters;
  D.floors.forEach((f, fi) => {
    const tw = D.towerOf(fi);
    const entryCh = tw.main && fi === tw.floors[0] ? '@' : 'n';
    let from = null, to = null;
    f.map.forEach((row, y) => {
      const a = row.indexOf(entryCh), b = row.indexOf('u');
      if (a >= 0) from = [a, y];
      if (b >= 0) to = [b, y];
    });
    if (!to && f.hiddenGate && Array.isArray(f.gate)) to = f.gate;
    if (!from || !to) return;
    // 隐藏门层（45 暗厅）：上楼是打完 Boss 才由 revealCore 生成的，不是一条可走的路 -> 交回 Boss 闸
    if (f.hiddenGate) return;
    const isBoss = !!f.boss;
    const isEmptyHall = /空堂/.test(f.name);
    if (isEmptyHall) return;
    const INF = 1e9;
    const dst = Array.from({ length: ROWS }, () => new Array(COLS).fill(INF));
    dst[from[1]][from[0]] = 0;
    const dq = [[from[0], from[1]]];
    while (dq.length) {
      const [x, y] = dq.shift();
      const cur = dst[y][x];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        const ch = f.map[ny][nx];
        if (ch === '#') continue;
        const w = MON[ch] ? 1 : 0;
        if (dst[ny][nx] > cur + w) {
          dst[ny][nx] = cur + w;
          if (w) dq.push([nx, ny]); else dq.unshift([nx, ny]);
        }
      }
    }
    const need = isBoss ? 1 : 2;
    const got = dst[to[1]][to[0]];
    if (got < need) err(`第 ${fi + 1} 层「${f.name}」：入口到上楼最少只需打 ${got} 只怪（要求 ≥${need}${isBoss ? '（Boss 层）' : ''}）——太容易直达`);
  });
}

// ---------- 剧情 NPC：必须是「必经」，不能是「可绕」 ----------
// 用户 2026-11-30 口径：第一层做成单行道，公主的姐姐挡在唯一通路上。
// 判据：把她的格子当成墙——入口仍能上楼 = 她可以被绕过，单行道不成立。
// 让路后的凹龛也不许压在通路上：她侧身让开之后，那条道必须真的通。
(D.npcs || []).forEach((npc) => {
  const f = D.floors[npc.floor];
  if (!f) return;
  const tw = D.towerOf(npc.floor);
  const isFirst = npc.floor === tw.floors[0];
  const entryCh = (isFirst && tw.main) ? '@' : 'n';
  let from = null; let to = null;
  f.map.forEach((row, y) => {
    const a = row.indexOf(entryCh); const b = row.indexOf('u');
    if (a >= 0) from = [a, y];
    if (b >= 0) to = [b, y];
  });
  if (!from || !to) return;
  if (bfsReach(f, from, to, npc.at)) {
    err(`第 ${npc.floor + 1} 层：剧情 NPC ${npc.name}(${npc.at}) 可被绕过——单行道不成立`);
  }
  if (!bfsReach(f, from, to, npc.aside)) {
    err(`第 ${npc.floor + 1} 层：${npc.name} 让路后的凹龛 ${npc.aside} 堵住了单行道`);
  }
});

// ---------- 门禁有效性：每一扇门都得真的挡在「主路」或「值得拿的东西」前面 ----------
// 2026-11-24 用户报障「第 2 层黄钥匙门可以绕过去」：黄门开在中央死胡同口上，
// 绕左侧走廊照样上楼梯，门后的金/盾从另一头也进得去——一把钥匙换了个空气。
// 判据（与 tools/gate-audit.js 同源）：把这扇门当成墙，
//   ① 入口仍能走到上楼 → 它不在主路上；② 这时门后必须还有「非门自身」的收益格，
// 否则这扇门后面什么都没有。两条件都不满足 = 无效门禁。
const DOOR_DEF = { y: '黄门', r: '红门' };
const REWARD_TILES = new Set(['p', 'P', 's', 'd', 'm', 'a', 'b', 'c', 'h', 'k', 'L', '$', 'O', 'S', 'X', 'K', 'Q', 'j', 'v', 'o', '!', '?', 'M', 'T', 'J']);
const doorCount = { y: 0, r: 0 };
const keyCount = { y: 0, r: 0 };
D.floors.forEach((f, fi) => {
  const entryCh = D.towerOf(fi).main && fi === D.towerOf(fi).floors[0] ? '@' : 'n';
  let entry = null; let up = null;
  f.map.forEach((row, y) => {
    const a = row.indexOf(entryCh); const b = row.indexOf('u');
    if (a >= 0) entry = [a, y];
    if (b >= 0) up = [b, y];
  });
  // 隐藏门层（第 45 层）：上楼砖由脚本在 Boss 倒下后生成，地图里没有 u。
  // 判据必须盯 plan 声明的落点 f.gate，否则 up 恒为 null ⇒ 这层的门永远判成「可绕过」。
  if (f.hiddenGate && Array.isArray(f.gate)) up = f.gate;
  f.map.forEach((row) => { for (const ch of row) { if (ch === 'k') keyCount.y++; if (ch === 'L') keyCount.r++; } });
  if (!entry) return;
  f.map.forEach((row, y) => {
    for (let x = 0; x < COLS; x++) {
      if (!DOOR_DEF[row[x]]) continue;
      // 判据不许「找不到上楼目标就放行」：这层既然有门，就必须有可判的落点
      // （隐藏门层已由上面的 f.gate 补上；其余层由「应有且仅有 1 个 u」保证）。
      if (!up) { err(`第 ${fi + 1} 层有门却找不到上楼/窄梯口可判——门禁会静默放行`); return; }
      doorCount[row[x]]++;
      const seen = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
      const q = [entry];
      seen[entry[1]][entry[0]] = true;
      while (q.length) {
        const [cx, cy] = q.shift();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx; const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          if (seen[ny][nx]) continue;
          if (f.map[ny][nx] === '#') continue;
          // 门全部当墙（2026-12-08 照搬经典魔塔后改的判据）：
          // 经典魔塔的「并联门」是正当设计——三扇门关着时内室不可达，开任何一扇都可进，
          // 玩家至少花一把钥匙。旧判据只把「正在判的这扇」当墙，其余门可穿，
          // 于是并联门除了第一扇全部被误判成「可绕过且无收益」。
          // 全当墙后，「门后」的语义变成「这一扇关着时拿不到的东西」——正是玩家手里那把钥匙买的收益。
          if (DOOR_DEF[f.map[ny][nx]]) continue;
          if (nx === x && ny === y) continue;
          seen[ny][nx] = true;
          q.push([nx, ny]);
        }
      }
      const upOk = up ? !!seen[up[1]][up[0]] : true;
      let loot = 0; let behind = 0;
      f.map.forEach((row2, yy) => {
        for (let xx = 0; xx < COLS; xx++) {
          if (xx === x && yy === y) continue;
          if (seen[yy][xx]) continue;
          if (row2[xx] === '#') continue;
          behind++;
          if (REWARD_TILES.has(row2[xx])) loot++;
        }
      });
      if (f.hiddenGate && upOk) {
        err(`第 ${fi + 1} 层隐藏门层的窄梯口(${up}) 可绕过门——通往锁芯的那道门必须是唯一通路`);
      }
      if (upOk && loot === 0) {
        err(`第 ${fi + 1} 层 ${DOOR_DEF[row[x]]}(${x},${y}) 可绕过，且门后 ${behind} 格没有任何收益——这把钥匙白花`);
      }
    }
  });
});
// 钥匙账：累计到第 N 层时，该色钥匙数不得少于门数（否则整条线是死锁）
// 2026-12-08 钥匙精简后放宽到 ×0.5（理由见下方「钥匙账」段：门含大量可绕支路门，
// 必开门由跨层携带 + 商店兜底；死锁的硬保护在 map-smoke 逐层可达）。
['y', 'r'].forEach((c) => {
  if (doorCount[c] > keyCount[c] * 2) err(`${DOOR_DEF[c]} ${doorCount[c]} 扇，地图上却只有 ${keyCount[c]} 把对应钥匙——门超过钥匙两倍，必开的门开不了`);
});

// 章节结构：四章 = 四座塔，章末一位 Boss，Boss 必须站在该章最后一层。
// 2026-11-29 四塔重排：章不再等于「三层的固定切片」，而是等于一座塔的整段——
// 章的长度必须与那一座塔的层数一致（5 / 8 / 13 / 20），否则进度号与章界会错开。
if (D.chapters.length !== 4) err(`章节数应为 4，实际 ${D.chapters.length}`);
D.chapters.forEach((ch) => {
  console.log(`\n== ${ch.title}｜第 ${ch.from}–${ch.to} 层｜Boss ${ch.boss} ==`);
  const tw = D.towers[ch.id - 1];
  if (tw && ch.to - ch.from + 1 !== tw.floors.length) err(`${ch.title} 应覆盖 ${tw.name} 的 ${tw.floors.length} 层（实际 ${ch.to - ch.from + 1}）`);
  if (tw && D.progressNo(tw.floors[0]) !== ch.from) err(`${ch.title} 的起层与 ${tw.name} 首层进度号不符`);
  const bossFloor = D.floors[ch.bossFloor - 1];
  if (!bossFloor) err(`${ch.title} 的 Boss 层 ${ch.bossFloor} 不存在`);
  else if (bossFloor.boss !== ch.boss) err(`${ch.title} 的 Boss 层没有 ${ch.boss}`);
  const boss = D.monsters[ch.boss];
  if (!boss || !boss.boss) err(`${ch.title} 的 Boss ${ch.boss} 没有 boss 标记`);
  if (boss && (!boss.story || !boss.after)) err(`Boss ${ch.boss} 缺剧情键`);
  for (let i = ch.from; i <= ch.to; i++) {
    if (D.floors[i - 1].chapter !== ch.id) err(`第 ${i} 层章节标记不是 ${ch.id}`);
  }
});

// 图鉴「获取途径」的层号必须与地图同源（2026-11-29 四塔重排后补；2026-12-01 14:5x 换尺子）：
// 46 层重做把四件遗物与三座祭坛全挪了位，而 `relics[].from` 是手写字符串——
// 玩家照着图鉴去「第 4 层密道」找守誓之盾，第 4 层现在是锈塔的走廊。
// **这条闸门曾经自己用错尺子**：它拿 `i + 1`（进度号）去对 `from` 里的数，而四塔之后
// 图鉴该写的是**塔内层号**。于是写着「钟塔 · 回声（第 21 层）」的谎话（钟塔只有 13 层）
// 一路绿到 12-01——闸门量的是「两个进度号对不对得上」，不是「玩家照着走能不能走到」。
// 现在判据只认一件事：那颗字在不在图鉴说的那座塔那一层。
const RELIC_TILE = { ward: 'O', edge: 'S', heart: 'K', gate: 'Q' };
const tileSites = (ch) => D.floors
  .map((f, i) => (f.map.join('').includes(ch) ? { tower: D.towerOf(i).name, n: D.floorNo(i) } : null))
  .filter(Boolean);
const siteKey = (s) => `${s.tower}${s.n}`;
const altarSites = tileSites('X');
// 遗物叠层的入口（2026-12-12）：12-11 定了「遗物可叠加」，可全图只补到 1 处 X 时玩家一局
// 根本拿不到第二层——规则写进代码 ≠ 玩家能碰到。这里钉死「每塔至少 1 处、全图至少 5 处」，
// 防再被「照搬经典图」时整批丢掉（经典图里没有 X，转换器不产这个砖）。
{
  const byTower = {};
  altarSites.forEach((s) => { byTower[s.tower] = (byTower[s.tower] || 0) + 1; });
  const towers = D.towers.map((t) => t.name);
  const missing = towers.filter((t) => !byTower[t]);
  if (missing.length) {
    err(`行李堆分布不足：${missing.join('/')} 一处 X 都没有（每塔至少 1 处——遗物叠层要有入口）`);
  }
  if (altarSites.length < 5) {
    err(`行李堆全部只有 ${altarSites.length} 处（至少要 5 处：三选一 ×5 次才可能撞上同一件，叠层规则才不是空话）`);
  }
}
// 「砖根本不在图上」闸门（2026-12-12 21:xx）：故事类 / 盾谱后半只要有一块从未上过任何一层 map，
// 它承载的那条支线就整条死掉。而 lore-audit 看不见——它只查「有没有人 playStory」，
// 而 `J` 走的是泛化派发（`it.type === 'story'` 直接 emit），于是「0 orphan」一路绿着，
// 底下的真结局却永远进不去。所以判据按**地图本身**判，与派发路径无关。
// 注：`c`（魂晶）同样是孤儿砖，但它只给 both +2，属可选强化，先记待办不在这儿拦。
['J', 'v'].forEach((ch) => {
  const sites = tileSites(ch);
  if (!sites.length) {
    err(`道具 ${ch}（${(D.items[ch] || {}).name || '?'}）从未出现在任何一层地图上——它承载的剧情/能力永远拿不到`);
  } else {
    console.log(`  ✓ ${ch}（${D.items[ch].name}）落点：${sites.map(siteKey).join(' / ')}`);
  }
});

Object.keys(D.relics).forEach((id) => {
  const from = D.relics[id].from || '';
  const pile = from.match(/行李堆三选一（(.+?)，随机）/);
  if (pile) {
    const listed = (pile[1].match(/(?:锈塔|灰塔|钟塔|无名塔) [\d/]+/g) || [])
      .reduce((a, g) => a.concat(g.split(' ')[1].split('/').map((n) => `${g.split(' ')[0]}${n}`)), [])
      .sort();
    const real = altarSites.map(siteKey).sort();
    if (listed.join(',') !== real.join(',')) {
      err(`图鉴来源说谎：行李堆写 ${listed.join('/') || '（空）'}，祭坛实际在 ${real.join('/')} 层`);
    }
    return;
  }
  const ch = RELIC_TILE[id];
  if (!ch) {
    // 摊货（2026-12-03 04:5x）：来路现在写到了层（「掌柜的货摊 · 锈塔 第 4 层 · 100 金」），
    // 但它不是地图上的某颗砖，没有 RELIC_TILE。判据换成**地理成立**：那一层真有摊，
    // 而且它的塔内层号过了这件货的 `minFloor`（货架分级只按塔内层号判，见 data.js 的 stallFloors）。
    const sold = D.shop.find((x) => x.relic === id);
    if (sold) {
      const i = (D.relics[id].no || 0) - 1;
      const f = i >= 0 ? D.floors[i] : null;
      if (!f || !f.map.join('').includes('M')) {
        err(`图鉴来源说谎：${D.relics[id].name} 说在「${from}」，那一层没有摊`);
      } else if (D.floorNo(i) < (sold.minFloor || 1)) {
        err(`图鉴来源说谎：${D.relics[id].name} 的摊在 ${D.floorLabel(i + 1)}，而它要到第 ${sold.minFloor} 层才上架`);
      } else if (String((from.match(/第 (\d+) 层/) || [])[1]) !== String(D.floorNo(i))) {
        err(`图鉴来源写的层号与 no 不是同一个数：${D.relics[id].name}`);
      }
      return;
    }
    if (/第 \d+ 层/.test(from)) err(`图鉴来源带层号的 ${D.relics[id].name} 没有登记对应的地图字符（RELIC_TILE）`);
    return;
  }
  const where = tileSites(ch);
  if (!where.length) { err(`图鉴来源说谎：${D.relics[id].name} 在地图上根本不存在`); return; }
  const said = from.match(/^(?:锈塔|灰塔|钟塔|无名塔) · 第 (\d+) 层/);
  const key = where.map(siteKey).join(',');
  if (!said) { err(`图鉴来源没写「塔名 · 第 N 层」：${D.relics[id].name} 实际在 ${key}`); return; }
  if (where.length !== 1 || siteKey(where[0]) !== `${said[0].split(' · ')[0]}${said[1]}`) {
    err(`图鉴来源说谎：${D.relics[id].name} 实际在 ${where.map((s) => `${s.tower} 第 ${s.n} 层`).join('/')}，图鉴写 ${said[0].split(' · ')[0]} 第 ${said[1]} 层`);
  }
});
// ---------- 塔群结构（2026-11-28） ----------
// 四条硬口径：层不重不漏、order 连续、四塔 5/8/13/20、Boss 必须在塔的最后一层。
// 任何一条破了，解锁顺序或塔门结算都会出现「进得去出不来」的死角。
{
  const seen = new Set();
  D.towers.forEach((t, i) => {
    if (!Array.isArray(t.floors) || !t.floors.length) err(`塔 ${t.id} 没有楼层`);
    if (t.order !== i + 1) err(`塔 ${t.id} 的 order=${t.order}，应为 ${i + 1}`);
    const want = [5, 8, 13, 20][i];
    if (t.floors.length !== want) err(`${t.name} 应有 ${want} 层（实际 ${t.floors.length}）`);
    t.floors.forEach((fi) => {
      if (seen.has(fi)) err(`第 ${fi + 1} 层同时属于两座塔（${t.name}）`);
      seen.add(fi);
    });
    // 塔内层必须连续（13,14,15 而不是 13,15,16）
    for (let k = 1; k < t.floors.length; k++) {
      if (t.floors[k] !== t.floors[k - 1] + 1) err(`${t.name} 的楼层不连续：${t.floors.join(',')}`);
    }
    // 主塔的最后一层是隐藏锁芯（没有 Boss），守门 Boss 在倒数第二层（第 45 层·碑魔）；
    // 齿塔没有隐藏层，Boss 就在最后一层。
    const bossFi = t.main ? t.floors[t.floors.length - 2] : t.floors[t.floors.length - 1];
    const bossFloor = D.floors[bossFi];
    if (!bossFloor || bossFloor.boss !== t.boss) err(`${t.name} 的守门层（第 ${bossFi + 1} 层）没有它的 Boss ${t.boss}`);
  });
  if (seen.size !== D.floors.length) err(`塔群只覆盖 ${seen.size}/${D.floors.length} 层`);
  // 非主塔必须能顺序解锁：第 N 座的下一座存在，且主塔排最后
  if (!D.towers[D.towers.length - 1].main) err('主塔必须是塔群里的最后一座');

  // 每座齿塔一套自己的「皮肤」且彼此不同（2026-11-28 主题轮）：
  // 三座塔只有布局不同、材质同一套石灰时，玩家在截图上分不出自己在哪座塔里。
  const nonMain = D.towers.filter((t) => !t.main);
  nonMain.forEach((t) => {
    const p = t.paint;
    if (!p) { err(`${t.name} 缺 paint（墙 / 地 / 火光 / 地纹）`); return; }
    if (!p.wall) err(`${t.name} 的 paint 缺墙材质`);
    if (!Array.isArray(p.floor) || p.floor.length !== 2) err(`${t.name} 的地砖要两种颜色`);
    if (!Array.isArray(p.lamp) || p.lamp.length !== 3) err(`${t.name} 的火光色要是 [r,g,b]`);
    if (!p.motif) err(`${t.name} 缺地纹 motif（不要就写 'none'，明确表示这层不刻）`);
    // 'none' 是显式弃用（锈塔 2026-12-13：地板散点被读成污渍），但别把 motifColor 留在配置里
    // ——留一份没人读的颜色，下次改地纹的人会以为「有颜色就说明画了东西」。
    if (p.motif === 'none' && p.motifColor) err(`${t.name} 的 motif 是 none，却还留着 motifColor`);
    if (!p.overlay) err(`${t.name} 缺常驻氛围色`);
  });
  const sig = nonMain.map((t) => JSON.stringify(t.paint || null));
  if (new Set(sig).size !== sig.length) err('两座齿塔的皮肤完全相同（主题必须各不同）');
  // Boss 名字里要有这座塔的齿铭：塔卡与亮相卡读的都是 m.epithet / m.title
  nonMain.forEach((t) => {
    const m = D.monsters[t.boss];
    if (!m.epithet) err(`${t.name} 的 Boss ${t.boss} 缺齿铭 epithet`);
    else if (String(m.title || '').indexOf(m.epithet) < 0) err(`${t.name} 的 Boss 称号里没写齿铭「${m.epithet}」`);
  });
}

// 塔规系统已移除（2026-11-12）：章末回响改为击败 Boss 必得锁环三选一

// 图例覆盖：地图里不允许出现没登记的字符
D.floors.forEach((f, fi) => {
  new Set(f.map.join('')).forEach((ch) => {
    if (!D.LEGEND[ch] && !D.monsters[ch]) err(`第 ${fi + 1} 层出现图例外的字符 "${ch}"`);
  });
});

// v2.1：章节主色、Boss 台词池、锁环构筑的数据完整性
global.STORY = global.STORY || null;
try { require('../js/story.js'); } catch (e) {}
D.chapters.forEach((ch) => {
  if (!ch.color || !ch.accent) err(`章节 ${ch.title} 缺主色 / 柔光色`);
});
Object.keys(D.monsters).forEach((ch) => {
  const m = D.monsters[ch];
  if (!m.boss) return;
  // 战中一句（2026-11-28）：一场最多说一次，池子至少三句才有换局的意义
  if (!Array.isArray(m.midLines) || m.midLines.length < 3) err(`Boss ${ch} 缺战中台词池（midLines ≥3 句）`);
  else m.midLines.forEach((p) => {
    if (!p.title || !p.text) err(`Boss ${ch} 的战中台词字段不全`);
    if (p.title.length > 14) err(`Boss ${ch} 的台词标题过长（横幅一行放不下）：${p.title}`);
  });
});
Object.keys(D.rings).forEach((id) => {
  const r = D.rings[id];
  if (!r.name || !r.desc || !r.short || !r.emoji || !r.chapter) err(`锁环 ${id} 字段不全`);
  if (!D.ringPools[r.chapter] || D.ringPools[r.chapter].indexOf(id) < 0) err(`锁环 ${id} 不在第 ${r.chapter} 章的池子里`);
});
D.chapters.forEach((ch) => {
  const pool = D.ringPools[ch.id] || [];
  if (pool.length < 3) err(`${ch.title} 的锁环池不足 3 枚`);
  pool.forEach((id) => { if (D.rings[id] && D.rings[id].chapter !== ch.id) err(`锁环 ${id} 的章节标记错`); });
});
if (global.STORY && global.STORY.echoLines && global.STORY.echoLines.length !== D.chapters.length) {
  err('章末回响的旁白句数与章节数不符');
}

// 遗物与商店的数据完整性
Object.keys(D.items).forEach((ch) => {
  const it = D.items[ch];
  if (it.type === 'relic' && !D.relics[it.relic]) err(`道具 ${ch} 指向未定义的遗物 ${it.relic}`);
});
Object.keys(D.relics).forEach((id) => {
  const r = D.relics[id];
  if (!r.name || !r.desc) err(`遗物 ${id} 缺少名称或说明`);
});
D.shop.forEach((it) => {
  if (!it.id || !it.name || typeof it.price !== 'number') err(`商店商品异常：${JSON.stringify(it)}`);
  if (it.relic && !D.relics[it.relic]) err(`商店商品 ${it.id} 指向未定义的遗物 ${it.relic}`);
});

// ---------- 钥匙账：门得稀缺，秤上那把才不是死货 ----------
// 2026-12-01 16:xx：主塔货架**第一行**是「黄钥匙 20 金」，而全图 34 把黄钥匙对黄门 17 道
// （2 倍富余，外加「刻痕之环」每 8 杀再送一把）⇒ 那一行永远点不动，却占着最显眼的位子。
// 这把尺子只量两件可数的事，不猜「好不好玩」：
// ①某种钥匙比它的门还少 ⇒ 必开的那几道门里可能有一道永远开不了（卡死，红）；
// ②某种钥匙富余到 1.5 倍以上，就不许在秤上卖——卖的是「玩家已经有一堆的东西」（死货，红）。
// 两种毛病都只能从「地图上有几把、几道门」推出来，所以它查的是数据，不是文案。
const keyTally = {};
[['y', 'k', '黄'], ['r', 'L', '红']].forEach(([doorCh, keyCh, label]) => {
  let keys = 0, doors = 0;
  D.floors.forEach((f) => f.map.forEach((row) => {
    for (const c of row) { if (c === keyCh) keys++; else if (c === doorCh) doors++; }
  }));
  keyTally[doorCh] = { label, keys, doors };
  // 2026-12-08 钥匙精简后改判据：keys >= doors × 0.5。
  // 为什么不再是 keys >= doors：经典图重复导入把钥匙放大到与门 1:1（235:235），玩家袋子
  // 永远鼓着（用户报「钥匙太多」）。裁掉富余后钥匙约 0.5–0.8×——门里大量是「可绕支路门」
  // （本来就不必开），必开门由跨层携带 + 商店兜底（红钥匙秤上有货）。真正守死锁的是
  // map-smoke 的逐层可达与 40/41/45 必开门的局部校验，这里只拦「钥匙远低于门的一半」。
  if (doors && keys < doors * 0.5) err(`${label}钥匙只有 ${keys} 把，${label}门却有 ${doors} 道——低于一半，至少有一道必开的门开不了`);
});
Object.keys(keyTally).forEach((k) => {
  const t = keyTally[k];
  const ratio = t.doors ? t.keys / t.doors : 0;
  const row = D.shop.find((it) => it.key === k);
  if (row && ratio >= 1.5) {
    err(`秤上卖「${row.name}」${row.price} 金，可全图 ${t.keys} 把对 ${t.doors} 道门（富余 ${ratio.toFixed(1)} 倍）——这件货永远不用买，占的是货架上最显眼的一格`);
  }
});
console.log('✓ 钥匙账：' + Object.keys(keyTally).map((k) => {
  const t = keyTally[k];
  const ratio = t.doors ? (t.keys / t.doors).toFixed(1) : '—';
  return `${t.label} ${t.keys} 把 / ${t.doors} 门（${ratio}×，${D.shop.some((it) => it.key === k) ? '秤上有货' : '不卖'}）`;
}).join(' / '));

// 每件遗物都必须有一条真实获取途径。图鉴分母是 Object.keys(D.relics)，
// 有一件拿不到 = 收集系统没有终点，而玩家不会知道是游戏错了，只会以为自己漏了。
// 2026-11-18 抓到 scout（无名之镜）孤儿：分母 11、可达 10，from 还写着「行李堆三选一」。
function relicSource(id) {
  if (D.altarPool.indexOf(id) >= 0) return '祭坛三选一';
  if (D.shop.some((it) => it.relic === id)) return '商店';
  if (Object.keys(D.items).some((ch) => D.items[ch].type === 'relic' && D.items[ch].relic === id)) return '地图道具';
  if (id === 'heart') return '第 13 层塔心石（coreTake）';
  return '';
}
Object.keys(D.relics).forEach((id) => {
  if (!relicSource(id)) err(`遗物 ${id}（${D.relics[id].name}）没有任何获取途径——图鉴会把它算进分母，玩家永远凑不齐`);
});
// 商店里带 relic 的商品，必须真的在购买时落 flags（buy() 里读 item.relic）；
// 反过来，指着 codex 的商品若忘了挂 relic，就是「花钱买了却不算收集」——这条是上面那条的兜底。
// 说明书写「会标在地图上」这类位置承诺时，必须有对应的绘制代码，否则就是卖了个不存在的东西。
// 2026-11-18 抓到：无名之镜的 desc 与秤的对白都写「预计伤害标在地图上」，而 render.js 里
// 一个伤害数字都不画——真实能力是解锁怪物图鉴面板。买了 100 金的东西，说明书在骗人。
// 口径：带「地图」二字的说明书，必须能在渲染层找到画它的证据（这里只守已知的这一件，
// 将来真做了地图标注，把这条连同「镜子点开图鉴」一起重写）。
if (D.relics.scout) {
  const d = D.relics.scout.desc || '';
  if (d.indexOf('图鉴') < 0) err(`无名之镜的说明里没提图鉴——它真实的能力就是解锁图鉴（desc: ${d}）`);
  if (d.indexOf('地图') >= 0) err(`无名之镜的说明又写「地图」了——地图上不画伤害（render.js 无绘制），这是假话`);
}
if (global.STORY && global.STORY.keyHints && global.STORY.keyHints.codex) {
  const line = global.STORY.keyHints.codex.map((l) => (Array.isArray(l) ? l[1] : l)).join('');
  if (line.indexOf('地图') >= 0) err('秤的窥探之镜对白仍写着「地图」——玩家会去图上找，什么也找不到');
  if (line.indexOf('图鉴') < 0 && line.indexOf('镜子') < 0) err('秤的对白没说清图鉴在哪，玩家买了不会用');
}
if (global.STORY && global.STORY.relicLore) {
  D.altarPool.forEach((id) => {
    if (!global.STORY.relicLore[id]) err(`祭坛池遗物 ${id} 没有小传——三选一里会有一格拿到手是哑的`);
  });
  // 遗物名里带人名的，小传必须写出那个人名（三条影子勇者互证链）
  // 2026-11-18 之前 thrift（川的账本）只写「账本」，玩家读不出川是谁。
  const NAMED = { steel: '鸦', vigor: '岩', thrift: '川' };
  Object.keys(NAMED).forEach((id) => {
    if (!D.relics[id]) return;
    const lore = global.STORY.relicLore[id] || [];
    const text = lore.map((l) => (Array.isArray(l) ? l[1] : l)).join('');
    if (D.relics[id].name.indexOf(NAMED[id]) >= 0 && text.indexOf(NAMED[id]) < 0) {
      err(`遗物「${D.relics[id].name}」的小传里没出现「${NAMED[id]}」——名字锚点断了，玩家读不出主人是谁`);
    }
  });
}

// ---------- 剧情碎片的可达性与自洽（叙事面的两条硬口径） ----------
// ① 每条 story 引用都必须指向真存在的一段：键名拼错时 playStory 静默什么都不播，
//    玩家拿到的是「一件没有来路的东西」，而闸门全绿——这类哑火只能用数据契约守。
// ② 地图遗物 = 玩家一定会拿到的那几件剧情物，不能只有一行数值 toast。
//    2026-11-18 抓到 ward（守誓之盾）是八件剧情遗物里唯一一件拿到手一句话都没有的；
//    它的名字里有「誓」，与开局立誓、锁环「旧誓之环」同一个词根，却恰好是全塔唯一不提「誓」的一件。
//    口径：名字带「誓」的遗物，它的叙事里必须出现「誓」（和 NAMED 的人名锚点同一手法）。
const storyText = (id) => {
  const sc = (global.STORY && global.STORY[id]) || [];
  return sc.map((l) => (Array.isArray(l) ? l[1] : l)).join('');
};
if (global.STORY) {
  Object.keys(D.items).forEach((ch) => {
    const it = D.items[ch];
    if (it.story && !global.STORY[it.story]) {
      err(`道具 ${ch}（${it.name}）指向不存在的剧情 ${it.story}——playStory 会静默什么都不播`);
    }
  });
  Object.keys(D.items).forEach((ch) => {
    const it = D.items[ch];
    if (it.type !== 'relic') return;
    const lore = (global.STORY.relicLore || {})[it.relic] || [];
    const text = storyText(it.story) + lore.map((l) => (Array.isArray(l) ? l[1] : l)).join('');
    const name = (D.relics[it.relic] || {}).name || it.name;
    if (!text) err(`地图遗物「${name}」（${ch}）拿到手没有任何叙事——只有一行数值 toast`);
    if (name.indexOf('誓') >= 0 && text.indexOf('誓') < 0) {
      err(`遗物「${name}」的名字里有「誓」，叙事里却一次都没提到它——词根断了`);
    }
  });
}

// ---------- 道具落点：能捡的东西，图上得真有一块砖 ----------
// 2026-12-13 06:0x：`J`（工匠手记）与 `v`（盾谱·后半）在 12-12 之前**不在任何楼层的 map 里**，
// 而「它们存不存在」一路绿灯——因为判据量的是「`flags.journal` 有没有人写」，
// 唯一写口又是 `pickup()` 的泛化派发（`type:'story'` 分支）⇒ 砖不存在照样算「有主」。
// 直接后果：真结局二选一面板与「第六个名字」一次也没出现过，挂了两周。
// 这里的判据换成分母：**对 `D.items` 的每一个键，数它在全部楼层 map 里出现几次**。
// 例外只留白名单，且必须写清「为什么留着」——别用「这个类型不重要」把一整类放过。
const ITEM_SPARE = new Map([
  ['c', '魂晶（both +2）：设计成备用砖（tools/forge.js 的 secretItem 默认取它），刻意不上图'],
]);
const tileUse = {};
D.floors.forEach((f) => (f.map || []).forEach((row) => {
  for (const ch of String(row)) tileUse[ch] = (tileUse[ch] || 0) + 1;
}));
{
  let live = 0;
  const spare = [];
  Object.keys(D.items).forEach((ch) => {
    if (tileUse[ch]) { live += 1; return; }
    if (ITEM_SPARE.has(ch)) { spare.push(ch); return; }
    err(`道具 ${ch}（${D.items[ch].name}）在任何楼层的 map 里都不存在——玩家永远捡不到（砖不在图上＝这件东西是死的）`);
  });
  console.log(`✓ 道具落点：${live} 件上图${spare.length ? `，备用砖 ${spare.length} 件（${spare.join('、')}）` : ''}`);
  // 反向那条（图例里列着、items 里没定义）不在这儿做：`D.LEGEND` 是**全字符图例**，
  // 怪物、门、楼梯都在里面，跟「能不能捡」不是一个面。要查得先有一份真正的瓦片字典。
}

// ---------- 叙事可达性：写好的每一段都得有人播 ----------
// 2026-11-24：此前只有「引用的键必须存在」这半边（拼错键名 → playStory 静默跳过），
// 反过来的那半边没人管——`floorTips` 的 13 段环境叙事在 story.js 里躺了很久，
// 代码里零引用、data.js 也不用它（楼层卡读的是 floors[].tip），玩家永远读不到，
// 而 check / regress / 所有截图全绿。逻辑复用 tools/lore-audit.js（单一实现），
// 那边出报告，这边当闸门。
{
  const lore = require('./lore-audit.js').audit();
  lore.orphan.forEach((k) => {
    err(`剧情 ${k} 没有任何触发点——写了却播不到（要么接上引用，要么删掉）`);
  });
  [...lore.missingDeclared, ...lore.missingCalled, ...lore.missingHints].forEach((k) => {
    err(`代码/数据引用了剧情 ${k}，story.js 里没有这段稿——玩家会看到空对白`);
  });
  console.log(`✓ 叙事可达性：${lore.keys} 段有主（弱引用 ${lore.weak.length} 段走 data 字段代播）`);
}

// ---------- 誓约经济：三条路「难度↑ = 回报↑」，五条助力「价目↑」 ----------
// 2026-11-26 定稿：开局三路免费（不立誓 / 利刃 +10% / 重压 +20%），难度与通关额外 ✦ 同向递增；
// 另外五条是用 ✦ 买的助力，价目必须递增，且不再额外给 ✦（否则「又强又赚」会盖过挑战路）。
const RUN_EMBER = 16;
const vowIds = Object.keys(D.vows);
const pathVows = vowIds.filter((id) => id === 'none' || D.vows[id].path);
const buffVows = vowIds.filter((id) => id !== 'none' && !D.vows[id].path);
if (pathVows.length !== 3) err(`开局路必须正好 3 条（实测 ${pathVows.length}）`);
pathVows.forEach((id, i) => {
  const v = D.vows[id];
  if (v.ember) err(`「${v.name}」是开局路，不该有解锁价`);
  if (typeof v.reward !== 'number' || v.reward <= 0) err(`「${v.name}」缺通关额外余烬`);
  const mul = id === 'none' ? 1 : (v.dmgMul || 1);
  if (i === 0) {
    if (id !== 'none' || mul !== 1) err('第一条路必须是不立誓、不加任何难度');
    return;
  }
  const prev = D.vows[pathVows[i - 1]];
  const prevMul = pathVows[i - 1] === 'none' ? 1 : (prev.dmgMul || 1);
  if (!(mul > prevMul)) err(`「${v.name}」难度 ×${mul} 没有高于前一条「${prev.name}」（×${prevMul}）`);
  if (!(v.reward > prev.reward)) err(`「${v.name}」通关余烬 ${v.reward} 没有高于前一条「${prev.name}」（${prev.reward}）`);
  const pct = Math.round((mul - 1) * 100);
  if (v.desc.indexOf('+' + pct + '%') < 0) err(`「${v.name}」desc 没写出 +${pct}%——文案必须与 dmgMul 同源`);
});
buffVows.forEach((id) => {
  const v = D.vows[id];
  if (!v.ember) err(`「${v.name}」没有解锁价`);
  if (v.reward) err(`「${v.name}」是助力，不该再给通关余烬（会把三条路的取舍压平）`);
  if (v.ember > RUN_EMBER * 3) err(`「${v.name}」解锁成本 ${v.ember} 超过 3 局常规通关（${RUN_EMBER}×3）`);
});
for (let i = 1; i < buffVows.length; i++) {
  const prev = D.vows[buffVows[i - 1]], cur = D.vows[buffVows[i]];
  if (!(cur.ember > prev.ember)) err(`「${cur.name}」解锁价 ${cur.ember} 没有高于前一条「${prev.name}」（${prev.ember}）`);
}

console.log(bad === 0 ? '\n✓ 地图校验通过' : `\n✗ 共 ${bad} 个问题`);

// ---------- 仓库布局：Web 发布不许被误判成小程序 ----------
// 2026-11-12 踩过：小程序工程曾经放在仓库根（app.json + pages/），
// 发布工具把整个工作区判成小程序，Web 发布直接失败（SITES_APP_CREATE_FAILED）。
// 微信工程必须留在 wechat/ 一层，根目录不许出现小程序清单。
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
['app.json', 'app.js', 'project.config.json', 'game.json'].forEach((f) => {
  if (fs.existsSync(path.join(ROOT, f))) {
    err(`仓库根出现小程序清单 ${f}——Web 发布会被误判成小程序，请移到 wechat/`);
  }
});
['pages', 'miniprogram', 'wxgame'].forEach((d) => {
  const p = path.join(ROOT, d);
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
    err(`仓库根出现小程序目录 ${d}/——Web 发布会被误判成小程序，请移到 wechat/`);
  }
});
if (fs.existsSync(path.join(ROOT, 'wechat'))) {
  console.log('✓ 微信工程收在 wechat/，根目录保持纯 Web 结构');
}

// ---------- 塔的「看」：每座塔都得有光暗区间 ----------
// 2026-11-29 踩过：光暗 / 墙材 / 地砖底色原是三张**按层号排**的字面量（22 条，旧世界）。
// 46 层重排后整体错位——灰塔（第 6–13 层）分到 0.28–0.44 成了全程最深的一段，
// 无名塔 20 层全走 `|| 0.24` 兜底（同亮、同墙、同地色）。改成按塔派生后，这条闸门守三件事：
// ①每座塔在 render.js 有配方，②区间向深走，③相邻两座首尾相接（走进去不会「反亮」）。
const renderSrc = fs.readFileSync(path.join(ROOT, 'js/render.js'), 'utf8');
const lookBlock = (renderSrc.match(/const TOWER_LOOK = \{([\s\S]*?)\n  \};/) || [])[1] || '';
const lookDefs = {};
for (const m of lookBlock.matchAll(/^\s{4}(\w+):\s*\{\s*mood:\s*\[\s*([\d.]+),\s*([\d.]+)\s*\]/gm)) {
  lookDefs[m[1]] = [+m[2], +m[3]];
}
if (!Object.keys(lookDefs).length) err('render.js 里找不到 TOWER_LOOK（光暗配方表），闸门失效');
D.towers.forEach((t) => {
  const d = lookDefs[t.id];
  if (!d) { err(`塔「${t.name}」(${t.id}) 在 TOWER_LOOK 里没有配方——这一层会回落到兜底亮度`); return; }
  if (!(d[0] >= 0 && d[1] <= 1)) err(`塔「${t.name}」的光暗区间 ${d[0]}–${d[1]} 越出 0–1`);
  if (!(d[1] > d[0])) err(`塔「${t.name}」的光暗区间 ${d[0]}–${d[1]} 没有向深走（末层不比首层暗）`);
});
Object.keys(lookDefs).forEach((id) => {
  if (!D.towers.some((t) => t.id === id)) err(`TOWER_LOOK 里有「${id}」但数据里没有这座塔（改名后忘同步）`);
});
for (let i = 1; i < D.towers.length; i++) {
  const a = lookDefs[D.towers[i - 1].id], b = lookDefs[D.towers[i].id];
  if (a && b && b[0] < a[1] - 1e-9) {
    err(`「${D.towers[i].name}」首层 ${b[0]} 比「${D.towers[i - 1].name}」末层 ${a[1]} 更亮——走进去会看到光反着走`);
  }
}
if (Object.keys(lookDefs).length === D.towers.length) {
  console.log('✓ 四座塔的光暗配方齐备：' + D.towers.map((t) => `${t.name} ${lookDefs[t.id][0]}→${lookDefs[t.id][1]}`).join(' / '));
}

// ---------- 货架：每台秤摆什么（2026-12-11 重写）----------
// 旧判据（「秤走一步、货跟一步」）只量**件数**：每台秤的货不许比上一台少、且主塔的件数不能全一样。
// 它一条都没量到「四台秤摆的是同一批货」——矮塔白名单四样在塔内第 2 层就全上齐，
// 锈塔 2/3/4/5 层的件数一模一样，其实是同一批货（用户报障的正是这个）。
// 现在货单在 data 的 `stallGoods` 里显式给出（键「塔 id:塔内层号」），这条闸门改量五件事：
//   ①每台秤都有货单、货单非空（新加摊忘写表 ⇒ 回退成全量货架，一模一样的秤会复活）；
//   ②同一座塔里不许两台秤的货单完全相同（用户要的「不同商店不同内容」就是这条）；
//   ③货单里写错的 id / 被 minFloor 与矮塔白名单筛掉的货要报红（静默失货比缺货更坏）；
//   ④商店里的每一件货至少在某一台秤上架（否则图鉴把它算进分母、玩家永远买不到）；
//   ⑤盾谱与罗盘必须同摊（面板提示「这台秤上就有半部盾谱 / 战备罗盘」是照着同摊写的）。
const GEAR_IDS = ['potion', 'atk', 'def', 'codex', 'blockbook', 'tactic', 'ember', 'bigpotion', 'holywater'];
const stallSig = (fi) => {
  const t = D.towerOf(fi);
  const list = D.shop.filter((x) => !x.artifact && (!x.minFloor || D.floorNo(fi) >= x.minFloor));
  return list.filter((x) => !t || t.main || GEAR_IDS.indexOf(x.id) >= 0);
};
const stockAt = (fi) => {
  const ids = D.stallGoods[D.stallKeyOf(fi)];
  const ok = stallSig(fi);
  if (!ids) return ok;
  return ids.map((id) => D.shop.find((x) => x.id === id)).filter((x) => x && ok.indexOf(x) >= 0);
};
const stallFloors = (t) => t.floors.filter((fi) => D.floors[fi].map.join('').indexOf('M') >= 0);
const stallList = [];
D.towers.forEach((t) => {
  const stalls = stallFloors(t);
  if (!stalls.length) { err(`塔「${t.name}」一台秤都没有（玩家在这座塔里没有花钱的口）`); return; }
  stalls.forEach((fi) => {
    const key = D.stallKeyOf(fi);
    const ids = D.stallGoods[key];
    if (!ids) { err(`「${t.name}」塔内第 ${D.floorNo(fi)} 层的摊没有写进货单表（stallGoods.${key}）——它会退回全量货架`); return; }
    if (!ids.length) err(`货单 stallGoods.${key} 是空的`);
    ids.forEach((id) => {
      stallList.push(id);
      const item = D.shop.find((x) => x.id === id);
      if (!item) { err(`货单 stallGoods.${key} 写了不存在的货 id：${id}`); return; }
      if (item.minFloor && D.floorNo(fi) < item.minFloor) {
        err(`「${item.name}」minFloor=${item.minFloor}，却被摆到「${t.name}」塔内第 ${D.floorNo(fi)} 层的货单上——上不了架`);
      }
      if (!t.main && GEAR_IDS.indexOf(id) < 0) {
        err(`矮塔货架不许出现「${item.name}」（${t.name} 第 ${D.floorNo(fi)} 层）——白名单 ${GEAR_IDS.join('/')}`);
      }
    });
  });
  const sigs = stalls.map((fi) => stockAt(fi).map((x) => x.id).join(','));
  sigs.forEach((s, i) => {
    const j = sigs.indexOf(s);
    if (j < i) err(`「${t.name}」塔内第 ${D.floorNo(stalls[i])} 层的货架与第 ${D.floorNo(stalls[j])} 层完全相同（${s || '空'}）——不同摊要有不同内容`);
  });
  console.log(`✓ 「${t.name}」货架 ${stalls.map((fi, i) => `${D.floorNo(fi)}层:${sigs[i] ? sigs[i].split(',').length : 0}`).join(' / ')}`);
});
// 每件普通货至少上过一次架：图鉴的「来路」按摊现算，没上过架的货就是永远买不到的死货。
// 2026-12-21：神器（artifact: true）不走秤，另走器阁；它们单独一组校验（见下）。
D.shop.forEach((x) => {
  if (x.artifact) return;
  if (stallList.indexOf(x.id) < 0) err(`「${x.name}」不在任何一台秤的货单上——买不到的死货`);
});
// ---------- 器阁 / 神器 / 行商秤（2026-12-21）----------
// 用户：「很多层都有商店，太多了；我希望某一层有一个特殊图标的商店，里面买各种各样的神器，
// 其中就包括能移动购买商店」。判据钉五条：
//   ①普通摊总数压到 ≤10（现 9），每座塔留 2–3 台——多了就是回到「每层都有商店」；
//   ②地图上有且只有一块 `<`（器阁），且它就在无名塔第 7 层（本设计指定的那一层）；
//   ③神器不进任何 stallGoods（否则普通秤也卖，器阁就不是唯一入口了）；
//   ④每件神器都在 artifactGoods 里、都是 once/artifact 且带 art 键；反之亦然；
//   ⑤行商秤货单（mobileGoods）只收非神器、允许上架的基础货；神器名里必须有一件 moveshop（移动商店）。
{
  const stallsAll = D.stallFloors || [];
  if (stallsAll.length > 10) err(`普通摊还有 ${stallsAll.length} 台（要求 ≤10：用户嫌「很多层都有商店」）`);
  D.towers.forEach((t) => {
    const n = stallsAll.filter((f) => D.towerOf(f) === t).length;
    if (n < 1) err(`塔「${t.name}」没有普通摊`);
    if (n > 3) err(`塔「${t.name}」还有 ${n} 台普通摊（要求每塔 ≤3）`);
  });
  const artSites = [];
  D.floors.forEach((f, i) => {
    const n = f.map.join('').split('').filter((c) => c === '<').length;
    for (let k = 0; k < n; k++) artSites.push(i);
    if (f.map.join('').includes('>')) err(`第 ${i + 1} 层地图里出现行商秤砖 '>'（它只能由引擎在行商秤神器生效后现放）`);
  });
  const mainT = D.towers.find((t) => t.main);
  const artFloor = mainT ? mainT.floors[6] : -1;   // 无名塔第 7 层（0 基下标 6）
  if (artSites.length !== 1) err(`器阁（'<'）全图应只有 1 处，实测 ${artSites.length} 处`);
  else if (artSites[0] !== artFloor) err(`器阁应在无名塔第 7 层（进度 ${artFloor + 1}），实测在进度 ${artSites[0] + 1}`);
  const artIds = D.artifactGoods || [];
  if (!artIds.length) err('artifactGoods 是空的——器阁没有货');
  artIds.forEach((id) => {
    const it = D.shop.find((x) => x.id === id);
    if (!it) { err(`artifactGoods 写了不存在的货 id：${id}`); return; }
    if (!it.artifact || !it.art) err(`器阁货 ${id} 少了 artifact/art 字段`);
    if (!it.once) err(`神器 ${it.name} 必须 once:true（器阁只卖一次）`);
    if (!it.desc) err(`神器 ${it.name} 缺 desc（面板副标题与购买回执都读它）`);
  });
  D.shop.filter((x) => x.artifact).forEach((x) => {
    if (artIds.indexOf(x.id) < 0) err(`神器 ${x.name} 不在 artifactGoods 里——器阁买不到它`);
    if (stallList.indexOf(x.id) >= 0) err(`神器 ${x.name} 混进了普通摊货单——器阁就不是唯一入口了`);
    Object.keys(D.stallGoods || {}).forEach((k) => {
      if ((D.stallGoods[k] || []).indexOf(x.id) >= 0) err(`普通摊 ${k} 摆了神器 ${x.name}`);
    });
  });
  if (D.shop.some((x) => x.artifact && x.art === 'moveshop' && artIds.indexOf(x.id) >= 0) === false) {
    err('器阁里没有「行商秤」（moveshop）——用户点名要的「能移动购买商店」神器缺货');
  }
  (D.mobileGoods || []).forEach((id) => {
    const it = D.shop.find((x) => x.id === id);
    if (!it) err(`mobileGoods 写了不存在的货 id：${id}`);
    else if (it.artifact) err(`mobileGoods 不许摆神器 ${it.name}`);
  });
  console.log(`✓ 器阁：${artIds.length} 件神器（含行商秤）；普通摊 ${stallsAll.length} 台（每塔 ${D.towers.map((t) => stallsAll.filter((f) => D.towerOf(f) === t).length).join('/')}）`);
}
// 盾谱与罗盘同摊：面板买完的提示是「这台秤上就有半部盾谱 / 战备罗盘」，
// 两者分摊时那句话当场变成假话（本项目的老坑：闸门读错对象比没有更坏）。
Object.keys(D.stallGoods).forEach((k) => {
  if (D.stallGoods[k].indexOf('tactic') >= 0 && D.stallGoods[k].indexOf('blockbook') < 0) {
    err(`货单 ${k} 摆了战备罗盘却没摆半部盾谱——「这台秤上就有盾谱」的提示会变成假话`);
  }
});
// stallGoods 的键必须真的对应一台摊（写错层号会静默不生效，玩家以为那里有摊）。
Object.keys(D.stallGoods).forEach((k) => {
  const hit = D.floors.some((f, i) => D.stallKeyOf(i) === k && f.map.join('').indexOf('M') >= 0);
  if (!hit) err(`货单 stallGoods.${k} 对应的层上没有摊（键写错了）`);
});
// 招牌句：每台秤一句，或者不写（不写就只显示让价行）——写了却对不上摊同样是静默失效。
Object.keys(D.stallSign || {}).forEach((k) => {
  if (!D.stallGoods[k]) err(`招牌 stallSign.${k} 没有对应的货单`);
});
// 层名承诺字＝本层地图必须兑现的东西（2026-12-16 09:0x 加练·叙事立「秤」，18:0x 把 09:2x 留的整张单子核完）：
// 名字点名的可拾取物 / 门色 / 空层，本层地图必须拿得到或真有——
//   · 秤       → 摊（M；货单另由上面 stallGoods 段查）。无名塔 13 层原叫「秤房·再」而本层无摊（已改「钥房·再」）
//   · 剑房     → 剑砖（s 铁剑 / a 精钢剑 / S 断裂佩剑）。两间剑房 8/25 层都有精钢剑，**40 层原名「剑房·再」却只有一只铁蜂**（已改「一线廊」）
//   · 钥房     → 钥匙砖（k 黄 / L 红）。无名塔 13 层「钥房·再」8 黄 + 1 红 ✓
//   · <色>门    → 本作真有这种门砖（LEGEND 只有 y 黄门 / r 红门，**没有蓝门**）且本层至少 1 扇。
//                 19 / 35 层原名「蓝门阵」而是 24 扇黄门、层卡自己也写「二十四扇黄门」（已改「黄门阵」）
//   · 空堂     → 零怪（monsters 表里的符号一个不许有）。15 层 ✓（43 层 12-19 改「残厅」）
//   · 锁芯     → 塔心石（K）。46 层 ✓
// 不要求（建筑/地点名，不点名可拾取物）：钟牢/钟廊（本作没有可拾取的「钟」，32 层「钟牢」无钟怪合法——同「王座」20/35 层无王）、
// 粮仓/围房/卫房/卫城/西堡/南镇/岔梯/回廊/回环/冥厅/暗厅/广厅/窄廊/门厅/双厅/王座/王座前/锁前/锈王厅——交给各层「层卡写实」闸门。
const tileOf = (f, chars) => f.map.reduce((n, row) => n + [...row].filter((c) => chars.indexOf(c) >= 0).length, 0);
const DOOR_OF_COLOR = { 黄: 'y', 红: 'r' };
D.floors.forEach((f, fi) => {
  const tag = `「${D.towerOf(fi).name} 第 ${D.floorNo(fi)} 层 · ${f.name}」`;
  if (/秤/.test(f.name) && tileOf(f, 'M') === 0) {
    err(`${tag}层名里有「秤」，可本层地图上没有摊（M）——玩家会按名字找秤`);
  }
  if (/剑房/.test(f.name) && tileOf(f, 'saS') === 0) {
    err(`${tag}层名是剑房，可本层地图上没有剑砖（s 铁剑 / a 精钢剑 / S 断裂佩剑）——玩家会按名字找剑`);
  }
  if (/钥房/.test(f.name) && tileOf(f, 'kL') === 0) {
    err(`${tag}层名是钥房，可本层地图上没有钥匙砖（k 黄 / L 红）`);
  }
  if (/空堂/.test(f.name) && f.map.some((row) => [...row].some((c) => D.monsters[c]))) {
    err(`${tag}层名是空堂，可本层地图上有怪`);
  }
  if (/锁芯/.test(f.name) && tileOf(f, 'K') === 0) {
    err(`${tag}层名是锁芯，可本层地图上没有塔心石（K）`);
  }
  const colorDoors = f.name.match(/([黄红蓝绿白黑紫金])门/g) || [];
  colorDoors.forEach((w) => {
    const col = w[0];
    if (!DOOR_OF_COLOR[col]) {
      err(`${tag}层名写「${w}」，可本作没有${col}门门砖（只有黄门 y / 红门 r）——名字承诺了不存在的门`);
    } else if (tileOf(f, DOOR_OF_COLOR[col]) === 0) {
      err(`${tag}层名写「${w}」，可本层地图上没有${col}门（${DOOR_OF_COLOR[col]}）`);
    }
  });
});

console.log(bad === 0 ? '✓ 闸门自检通过' : `✗ 共 ${bad} 个问题`);
process.exit(bad === 0 ? 0 : 1);
