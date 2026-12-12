// 探针：找「0 血还完成战斗」的真实路径
// 对每一层每一只怪，把 hp 摆成 1..dmg+2，看 Engine.fight 有没有「返回 fight 但结算后 hp<=0 / over」的情况。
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
let fights = 0;

function fresh(f, x, y, hp) {
  E.newGame('none', { tower: 'main', seed: 1 });
  E.devJump(f);
  const s = E.state();
  s.x = x; s.y = y; s.hp = hp; s.over = false; s.won = false;
  s.flags.hasBlock = false;
  s.flags.rings = [];
  return s;
}

for (let f = 0; f < D.floors.length; f++) {
  const map = D.floors[f].map;
  for (let y = 1; y < map.length - 1; y++) {
    for (let x = 1; x < map[0].length - 1; x++) {
      const ch = map[y][x];
      const m = D.monAt(ch, f);
      if (!m || m.ghost) continue;
      // 找一个能站的四邻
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
      const fd = E.fightDamage(ch, false);
      if (!fd || fd.damage === null) continue;   // 打不动 = 墙
      probe.hp = 99999;
      const dmg = fd.damage;

      for (const opt of [null, { block: true }, { tangle: true }]) {
        for (let hp = 1; hp <= dmg + 2; hp++) {
          const s = fresh(f, stand.px, stand.py, hp);
          let res = null;
          try {
            res = E.fight(stand.dx, stand.dy, opt || undefined);
          } catch (e) {
            console.log(`!! 抛错 f=${f} ${ch} hp=${hp} opt=${JSON.stringify(opt)} ${e.message}`);
            bad++;
            continue;
          }
          if (!res || res.type !== 'fight') continue;
          fights++;
          const st = E.state();
          if (st.hp <= 0 || st.over) {
            bad++;
            if (bad <= 25) {
              console.log(`✗ f=${f}(${D.floors[f].name}) 怪=${ch}${m.name} 进战hp=${hp} dmg=${dmg} 打法=${JSON.stringify(opt || '白打')} 战后hp=${st.hp} over=${st.over} 返回dmg=${res.damage} heal=${res.heal} lv+${res.levelUps}`);
            }
          }
        }
      }
    }
  }
}
console.log(`\n打成的战斗 ${fights} 场；异常 ${bad} 例`);
process.exit(bad ? 1 : 0);
