// 探针 2：演出说「0 血」但引擎结算成「打赢」——找演出承伤与引擎承伤的口径差
// 复刻 main.js resolveBattle 的取值顺序（dmgBase / dmgBlock / dmgGuard / dmgTangle + finalDamage 优先级），
// 对每一层每只怪、每个开战血量，比较「演出末血条」与「引擎实际结算」。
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

let bad = 0;
let shown = 0;

function fresh(f, x, y, hp, setup) {
  E.newGame('none', { tower: 'main', seed: 1 });
  E.devJump(f);
  const s = E.state();
  s.x = x; s.y = y; s.hp = hp; s.over = false; s.won = false;
  s.flags.hasBlock = !!process.env.PROBE_BLOCK;
  s.flags.rings = [];
  if (setup) setup(s);
  return s;
}

// main 侧：一道打法的演出承伤
function showDamage(ch, tactic, info) {
  const guardOn = tactic.block === 'all';
  const blockOn = !!tactic.block && tactic.block !== 'all';
  const tangleOn = !!tactic.tangle && !blockOn && !guardOn;
  if (guardOn && info.dmgGuard) return info.dmgGuard.damage;
  if (blockOn && info.dmgBlock) return info.dmgBlock.damage;
  if (tangleOn && info.dmgTangle) return info.dmgTangle.damage;
  return info.dmgBase ? info.dmgBase.damage : 0;
}

for (let f = 0; f < D.floors.length; f++) {
  const map = D.floors[f].map;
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
        stand = { px, py, dx: x - px, dy: y - py };
        break;
      }
      if (!stand) continue;

      const probe = fresh(f, stand.px, stand.py, 99999);
      const base = E.fightDamage(ch, false);
      if (!base || base.damage === null) continue;
      probe.hp = 99999;
      const top = Math.max(base.damage, 2);

      for (let hp = 1; hp <= top + 3; hp++) {
        // 先按开战时的状态算出 main 会用的四张卡
        const s0 = fresh(f, stand.px, stand.py, hp);
        const pred = E.predictOpt(ch, true);
        if (!pred || !pred.win) continue;
        const info = {
          dmgBase: E.fightDamage(ch, false),
          dmgBlock: E.canBlock() ? E.fightDamage(ch, true) : null,
          dmgGuard: E.canGuard() ? E.fightDamage(ch, 'all') : null,
          dmgTangle: f >= 4 ? E.tangleInfo(ch) : null,
        };
        const tactics = [{}, { block: true }, { block: 'all' }, { tangle: true }];
        for (const t of tactics) {
          // 2026-12-12 修复后的口径：演出与结算都读 Engine.fightPlan
          const plan = E.fightPlan(ch, { block: t.block || (pred.blockSave ? true : false), tangle: !!t.tangle });
          const opt = { block: plan ? plan.block : false, tangle: plan ? plan.tangle : false, auto: !t.block && !!pred.blockSave };
          const shownDmg = plan ? plan.damage : 0;
          const shownHp = Math.max(0, hp - Math.floor(Math.max(0, Math.round(shownDmg))));
          const s1 = fresh(f, stand.px, stand.py, hp);
          let res = null;
          try { res = E.fight(stand.dx, stand.dy, opt); } catch (e) { continue; }
          if (!res || res.type !== 'fight') continue;
          shown++;
          const after = E.state();
          if (shownHp <= 0 && after.hp > 0) {
            bad++;
            if (bad <= 20) {
              console.log(`✗ f=${f}(${D.floors[f].name}) ${ch}${m.name} 开战hp=${hp} 打法=${JSON.stringify(t)} 演出末血=${shownHp}(承伤${Math.round(shownDmg)}) 实际剩=${after.hp}(承伤${res.damage}) pred.blockSave=${!!pred.blockSave}`);
            }
          }
        }
      }
    }
  }
}
console.log(`\n可播演出的战斗 ${shown} 场；「演出 0 血却打赢」${bad} 例`);
process.exit(bad ? 1 : 0);
