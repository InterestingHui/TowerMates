// 新地图冒烟：46 层在「真引擎」里逐层走一遍，确认每层都能进、能走、能上楼。
// 为什么单独一个文件：engine-test 跑在 22 层旧世界的夹具上（守引擎行为），
// check / gate-audit 只读 data（守地图结构）。两边都不回答「新地图在引擎里能不能玩」，
// 而这一版把地图全换了——必须有东西真的把 46 层踩过去。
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
const E = window.Engine;
const COLS = 11, ROWS = 15;

let fail = 0;
const ok = (c, m) => { if (c) console.log('✓ ' + m); else { fail++; console.log('✗ ' + m); } };

// 1) 四座塔的层数
ok(D.towers.length === 4, '四座塔');
const want = [5, 8, 13, 20];
D.towers.forEach((t, i) => ok(t.floors.length === want[i], `${t.name} ${t.floors.length} 层（期望 ${want[i]}）`));
ok(D.floors.length === 46, '合计 46 层');
ok(D.progressNo(45) === 46 && D.progressNo(0) === 1, '进度号 1..46');

// 2) 每座塔都能进、能上楼、能通关
D.towers.forEach((t) => {
  const seq = D.towers.filter((x) => x.order <= t.order && !x.main).map((x) => x.id);
  const r = E.newGame(null, { tower: t.id, carry: t.main ? ['rust', 'ash', 'bell'] : undefined });
  if (!r || r.ok === false) { fail++; console.log(`✗ ${t.name} 进不去：${r && r.msg}`); return; }
  const s = E.state();
  ok(s.floor === t.floors[0], `${t.name} 落在首层`);
  // 逐层：找 n，走一步验证能移动；找 u，验证可达
  let walked = 0;
  t.floors.forEach((fi, idx) => {
    s.floor = fi;
    const map = s.maps[fi];
    // 尺寸从图本身读（2026-12-08 照搬经典魔塔后是 13×13；旧世界夹具仍是 11×11/11×15）
    const W = map[0].length, H = map.length;
    let n = null; let u = null;
    map.forEach((row, y) => {
      for (let x = 0; x < W; x++) {
        if (row[x] === 'n' || row[x] === '@') n = n || [x, y];
        if (row[x] === 'u') u = [x, y];
      }
    });
    // 主塔首层的 '@' 在 newGame 时就被踩成地面（人已经站在那儿），不算缺入口
    if (!n && !(t.main && idx === 0)) { fail++; console.log(`✗ ${t.name} 第 ${idx + 1} 层没有入口`); return; }
    if (!n) return;
    // 从入口走一步到相邻空地（不动门/怪），验证引擎接受
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let moved = false;
    for (const [dx, dy] of dirs) {
      const nx = n[0] + dx; const ny = n[1] + dy;
      if (ny < 1 || ny > H - 2 || nx < 1 || nx > W - 2) continue;
      const c = map[ny][nx];
      if (c === '#' || c === 'u' || D.monsters[c] || c === 'y' || c === 'r') continue;
      s.x = n[0]; s.y = n[1];
      const ev = E.tryMove(dx, dy);
      if (ev && (ev.type === 'move' || ev.type === 'pickup' || ev.type === 'story' || ev.type === 'shop' || ev.type === 'event' || ev.type === 'altar' || ev.type === 'relic')) { moved = true; walked++; }
      break;
    }
    if (!moved) { fail++; console.log(`✗ ${t.name} 第 ${idx + 1} 层入口走不出去`); }
    // 上楼存在性（顶层/隐藏门层除外）
    const isLast = idx === t.floors.length - 1;
    const hidden = !!D.floors[fi].hiddenGate;
    if (!isLast && !hidden && !u) { fail++; console.log(`✗ ${t.name} 第 ${idx + 1} 层没有上楼`); }
  });
  console.log(`· ${t.name}：${t.floors.length} 层，走过 ${walked} 层`);
});

// 3) 主塔通关链路：四道锁都在地图上，且塔心石在末层
const main = D.towers.find((t) => t.main);
const locks = main.floors.filter((fi) => D.floors[fi].boss).map((fi) => D.floors[fi].boss);
ok(locks.length === 4, `主塔四道锁：${locks.join(' ')}`);
ok(locks.join('') === 'NZYU', '锁的顺序是砚 → 炬 → 铎 → 衡');
ok(D.floors[main.floors[main.floors.length - 1]].map.join('').includes('K'), '末层有塔心石 K');
ok(D.floors[main.floors[main.floors.length - 2]].hiddenGate === true, '倒数第二层是隐藏门（打完衡才开窄梯）');

// 4) 每座塔的商店可用（金币有出口）
D.towers.forEach((t) => {
  const hasShop = t.floors.some((fi) => D.floors[fi].map.join('').includes('M'));
  ok(hasShop, `${t.name} 有货摊（金币有出口）`);
});

// 5) 章节与塔一一对应
D.chapters.forEach((ch, i) => {
  const t = D.towers[i];
  ok(ch.from === D.progressNo(t.floors[0]) && ch.to === D.progressNo(t.floors[t.floors.length - 1]),
    `${ch.title} 覆盖 ${t.name}（${ch.from}–${ch.to}）`);
});

// 6) 路遇内容不许有「死档」（2026-12-01 新增）
// 旧口径按绝对层号分档（第 3/6 层起），扩到 46 层后六个 '?' 全在第 9 层以后 ⇒
// a、b 两档 16 条事件一条也抽不到。池子分得再对，没人抽得到就是死内容。
// 判据：每个 '?' 的池子非空 + 三档都有 '?' 落点 + 全部事件都至少被一个 '?' 覆盖到。
{
  const qFloors = D.floors.map((f, i) => (f.map.join('').indexOf('?') >= 0 ? i : -1)).filter((i) => i >= 0);
  ok(qFloors.length >= 3, `有路遇点（${qFloors.length} 层：第 ${qFloors.map((i) => i + 1).join('/')} 层）`);
  const hit = {};
  const covered = new Set();
  qFloors.forEach((i) => {
    const t = E.eventTier(i);
    hit[t] = (hit[t] || 0) + 1;
    const pool = E.eventPool(i);
    if (!pool.length) { fail++; console.log(`✗ 第 ${i + 1} 层的路遇池是空的`); }
    pool.forEach((e) => covered.add(e.id));
    console.log(`· 第 ${i + 1} 层 '?' → ${t} 档，${pool.length} 条可选（例：${pool[0].name}）`);
  });
  ok(hit.a > 0 && hit.b > 0 && hit.c > 0,
    `三档路遇都排得进（a=${hit.a || 0} / b=${hit.b || 0} / c=${hit.c || 0} 个 '?' 层）`);
  const dead = D.events.filter((e) => !covered.has(e.id)).map((e) => e.name);
  ok(dead.length === 0, `没有抽不到的路遇事件（抽不到的：${dead.join('、') || '无'}）`);
}

// 7) 玩法卡正文（2026-12-01 自动轮）：这张卡教的是操作口径，错一个数就是把人教错。
// 它已经过期两次（22 层时代的「主塔 12 层、每章三层」、四塔落地后的「各 3 层、每座塔第 2 层有秤、
// 罗盘替你格挡」），所以正文改由 data.howtoText() 现算。这里逐条核「现算的东西真在地图上」。
{
  const howto = D.howtoText({ block: E.BLOCK_BASE, block2: E.BLOCK_BASE2, spread: E.BLOCK_SPREAD });
  ok(howto.length > 300, `玩法卡正文非空（${howto.length} 字）`);
  D.towers.forEach((t) => ok(howto.includes(`${t.name} ${t.floors.length} 层`),
    `玩法卡写了 ${t.name} ${t.floors.length} 层（现算）`));
  const mFloors = (t) => t.floors.filter((f) => D.floors[f].map.join('').indexOf('M') >= 0).map((f) => D.floorNo(f));
  const gear = D.towers.filter((t) => !t.main);
  gear.forEach((t) => ok(mFloors(t).length > 0 && howto.includes(`${t.name}第 ${mFloors(t).join('、')} 层`),
    `玩法卡写了 ${t.name} 旧秤层（地图上：${mFloors(t).join('、') || '无'}）`));
  const mainT = D.towers.filter((t) => t.main)[0];
  ok(howto.includes(`商人在第 ${mFloors(mainT).join('、')} 层`),
    `玩法卡写了 ${mainT.name} 商人层（地图上：${mFloors(mainT).join('、')}）`);
  const bossKeys = Object.keys(D.monsters).filter((k) => D.monsters[k].boss && !D.monsters[k].ghost);
  const locks = mainT.floors.filter((f) => bossKeys.some((k) => D.floors[f].map.join('').indexOf(k) >= 0))
    .map((f) => D.floorNo(f));
  ok(locks.length === 4 && howto.includes(`四道锁在第 ${locks.join('、')} 层`),
    `四道锁层号与地图一致（地图上：${locks.join('、')}）`);
  ok(howto.includes(`承伤压到 ${Math.round(E.BLOCK_BASE * 100)}%`)
    && howto.includes(`再压到 ${Math.round(E.BLOCK_BASE2 * 100)}%`),
    '格挡比例与引擎常量同源（改 BLOCK_BASE 文案必须跟着变）');
  const deepKeys = Object.keys(D.monsters).filter((k) => D.monsters[k].deep);
  const deepAt = D.floors.findIndex((f) => deepKeys.some((k) => f.map.join('').indexOf(k) >= 0));
  ok(deepAt >= 0 && howto.includes(`第 ${D.floorNo(deepAt)} 层起的怪`),
    `深色变体起点与地图一致（地图上：塔内第 ${deepAt >= 0 ? D.floorNo(deepAt) : '—'} 层）`);
  const coreIdx = D.floors.findIndex((f) => /锁芯$/.test(String(f.name || '').trim()));
  ok(coreIdx > 0 && howto.includes(D.floors[coreIdx].name.split('·').pop().trim()),
    '隐藏层名字现算（锁芯）');
  ['主塔 12 层', '每章三层', '各 3 层', '第 3 层和第 8 层', '撞怪时就会自动替你格挡'].forEach((s) => {
    ok(!howto.includes(s), `玩法卡没有旧世界的说法「${s}」`);
  });
}

console.log(fail ? `\n✗ ${fail} 项失败` : '\n✓ 46 层冒烟通过');
process.exit(fail ? 1 : 0);
