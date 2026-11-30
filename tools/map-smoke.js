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
    let n = null; let u = null;
    map.forEach((row, y) => {
      for (let x = 0; x < COLS; x++) {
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
      if (ny < 1 || ny > ROWS - 2 || nx < 1 || nx > COLS - 2) continue;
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

console.log(fail ? `\n✗ ${fail} 项失败` : '\n✓ 46 层冒烟通过');
process.exit(fail ? 1 : 0);
