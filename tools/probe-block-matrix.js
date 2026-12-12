// 探针 3：格挡/架盾/缠斗 × 环/遗物/誓约/次数用尽 的组合扫描
// 判据三条（任一成立即红）：
//   ① 演出末血 ≤ 0，但引擎结算成「打赢」（用户报的那个画面）
//   ② 演出承伤 ≠ 引擎真实承伤（两套口径）
//   ③ 引擎返回 type=fight 却出现 hp<=0 / over（死人还算赢）
// 采样：每种构筑 × 每层「白打最疼的那一只」× hp 落在 (格挡后承伤, 白打承伤] 区间
//      ——那正是「白打会死、格挡能活」的窗口，也是用户遇到的那个画面。
// 用法：node tools/probe-block-matrix.js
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
const E = window.Engine;
const D = window.GAME_DATA;

const SETUPS = [
  { id: '裸盾谱', vow: 'none', block: true },
  { id: '后半盾谱0.42', vow: 'none', block: true, block2: true },
  { id: '断刃之环0.45', vow: 'none', block: true, rings: ['parry'] },
  { id: '双挡之环', vow: 'none', block: true, rings: ['twice'] },
  { id: '铁壁之誓', vow: 'guard', block: true },
  { id: '守誓之盾×2', vow: 'none', block: true, relics: { ward: 2 } },
  { id: '灯芯×3', vow: 'none', block: true, relics: { ember: 3 } },
  { id: '本层已架盾', vow: 'none', block: true, spread: true },
  { id: '架盾+断刃+双层', vow: 'none', block: true, block2: true, rings: ['parry'], spread: true },
  { id: '格挡次数用尽', vow: 'none', block: true, usedUp: true },
];

function setupState(s, cfg, floor) {
  s.flags.hasBlock = !!cfg.block;
  s.flags.hasBlock2 = !!cfg.block2;
  s.flags.rings = (cfg.rings || []).slice();
  Object.keys(cfg.relics || {}).forEach((k) => { s.flags['relic_' + k] = cfg.relics[k]; });
  if (cfg.spread) s.flags['guard_f' + floor] = true;
  if (cfg.usedUp) { s.flags['block_n' + floor] = 1; s.flags['block_f' + floor] = true; }
}

function fresh(f, x, y, hp, cfg) {
  E.newGame(cfg.vow || 'none', { tower: 'main', seed: 1 });
  E.devJump(f);
  const s = E.state();
  s.x = x; s.y = y; s.hp = hp; s.over = false; s.won = false;
  setupState(s, cfg, f);
  return s;
}

// 每层选「白打最疼」的那只怪，并给出一个能站的邻格
function pickWorst(f, cfg) {
  const map = D.floors[f].map;
  let best = null;
  for (let y = 1; y < map.length - 1; y++) {
    for (let x = 1; x < map[0].length - 1; x++) {
      const ch = map[y][x];
      const m = D.monAt(ch, f);
      if (!m || m.ghost) continue;
      let stand = null;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const px = x + dx; const py = y + dy;
        if (py < 1 || py >= map.length - 1 || px < 1 || px >= map[0].length - 1) continue;
        if (map[py][px] === '#') continue;
        // 偏移必须是「站 → 怪」，不是循环变量（探针自己的坑：写反会打到隔壁那只）
        stand = { px, py, dx: x - px, dy: y - py };
        break;
      }
      if (!stand) continue;
      const probe = fresh(f, stand.px, stand.py, 999999, cfg);
      probe.hp = 999999;
      const fd = E.fightDamage(ch, false);
      if (!fd || fd.damage === null) continue;
      if (!best || fd.damage > best.base) best = { ch, m, stand, base: fd.damage };
    }
  }
  return best;
}

let bad = 0;
let fights = 0;
let targets = 0;

for (const cfg of SETUPS) {
  for (let f = 0; f < D.floors.length; f++) {
    const tgt = pickWorst(f, cfg);
    if (!tgt) continue;
    targets++;
    const { ch, m, stand } = tgt;

    const probe = fresh(f, stand.px, stand.py, 999999, cfg);
    probe.hp = 999999;
    const base = E.fightDamage(ch, false).damage;
    const blk = E.canBlock() ? E.fightDamage(ch, true) : null;
    const gd = E.canGuard() ? E.fightDamage(ch, 'all') : null;
    const blockedDmg = blk ? blk.damage : base;
    const lo = Math.max(1, Math.min(blockedDmg, gd ? gd.damage : base) - 1);
    const hi = Math.min(base + 1, lo + 12);   // 窗口只在「挡得住 / 挡不住」交界附近

    for (let hp = lo; hp <= hi; hp++) {
      for (const t of [{}, { block: true }, { block: 'all' }, { tangle: true }]) {
        // 每一轮都从同一个干净状态开始：pred / plan / fight 三次读数必须读同一份 s。
        // （探针自己的坑：plan 若接着上一轮打完的残局算，会得出另一套承伤，假报「两套口径」。）
        fresh(f, stand.px, stand.py, hp, cfg);
        const pred = E.predictOpt(ch, true);
        if (!pred || !pred.win) continue;
        const wantBlock = t.block || (pred.blockSave ? true : false);
        const plan = E.fightPlan(ch, { block: wantBlock, tangle: !!t.tangle });
        if (!plan) continue;
        const shownDmg = plan.damage;
        const shownHp = Math.max(0, hp - Math.round(shownDmg));

        fresh(f, stand.px, stand.py, hp, cfg);
        let res = null;
        try { res = E.fight(stand.dx, stand.dy, { block: plan.block, tangle: plan.tangle, auto: !t.block && !!pred.blockSave }); } catch (e) { continue; }
        if (!res || res.type !== 'fight') continue;
        fights++;
        const after = E.state();
        let why = '';
        if (shownHp <= 0 && after.hp > 0 && !res.dead) why = `①演出0血却打赢 演出承伤${Math.round(shownDmg)} 实际${res.damage}`;
        else if (!res.dead && Math.round(shownDmg) !== res.damage) why = `②承伤两套 演出${Math.round(shownDmg)} 实际${res.damage}`;
        else if (!res.dead && (after.hp <= 0 || after.over)) why = `③死人算赢 hp=${after.hp} over=${after.over}`;
        if (why) {
          bad++;
          if (bad <= 30) {
            console.log(`✗ [${cfg.id}] f=${f}(${D.floors[f].name}) ${ch}${m.name} hp=${hp} 打法=${JSON.stringify(t)} blockSave=${!!pred.blockSave} → ${why}`);
          }
        }
      }
    }
  }
  console.log(`  · ${cfg.id} 扫完（累计 ${fights} 场，异常 ${bad}）`);
}
console.log(`\n目标 ${targets} 只（每层最疼的一只 × ${SETUPS.length} 种构筑）；战斗 ${fights} 场；异常 ${bad} 例`);
process.exit(bad ? 1 : 0);
