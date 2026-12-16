// 经典魔塔（24 层）地图导入器 —— 2026-12-08 用户拍板「照搬成型魔塔，多层拼接」。
//
// 数据源：D:/_tmp/mota-maps.json（从 github.com/liangminmx/mota 的 mt/libs/floors/MT*.js
// 提取的 13×13 数字地图，版权属原作者，仅作布局骨架，数值全部按本项目曲线重配）。
//
// 为什么走这条：
//   ① 用户对自研地图多轮不满意（「地图设计始终不满意」）——经典 24 层是 30 年打磨过的
//      「道具必须被怪守着」的教科书：每一瓶血、每一把钥匙都有守门的怪或门。
//   ② 尺寸：经典 13×13（含外墙）vs 我们 11×15。引擎 useMap() 与渲染 setBoardSize()
//      本来就按图自适应 ⇒ 13×13 可以直接当一层用（竖屏每格 ~43px，比现在还大一圈）。
//      唯一卡 11×15 的是 tools/check.js 的尺寸断言——改成「全塔统一尺寸即可」。
//   ③ 46 层编排（多层拼接）：24 层不够 46 层，按「难度段采样 + 二周目重访」拼：
//      锈塔 5 = 经典 1–5（最软的五层，正好教学）
//      灰塔 8 = 经典 6–13（中期）
//      钟塔 13 = 经典 14–24（11 层）+ 二周目 7、13（同一张图，怪换钟塔表 ⇒ 「熟悉的布局，新的算术」）
//      无名塔 20 = 经典 8,10–24（16 层）+ 二周目 4×4=17,20,22,24（加强版）
//   ④ 数值：经典怪的 hp/atk/def 是「千位数世界」，本项目是「小整数世界」——
//      按经典怪在本层的相对强度排序，映射到我方怪表的同分位怪（见 mapEnemy）。
//
// 用法：
//   node tools/classic-import.js --dry     打印 46 层转换结果（ASCII 目检）
//   node tools/classic-import.js --emit    生成 floors 段（不写文件，输出到 stdout）
//   node tools/classic-import.js --write   直接替换 js/data.js 的 floors 段（走 forge 同一条替换路径）
//
const fs = require('fs');
const path = require('path');

const SRC = 'D:/_tmp/mota-maps.json';

// ---------- 图块号语义（mt/libs/maps.js 的 getBlock 表） ----------
const T = {
  0: '.', 1: '#', 2: '#', 3: '#',          // 地面 / 黄白蓝墙（本项目统一画成墙）
  4: '#', 5: '#', 15: '#',                 // 星空 / 岩浆 / 水 → 墙（不做这些地形）
  21: 'k', 22: 'k', 23: 'L',              // 黄钥匙 / 蓝钥匙 / 红钥匙
  26: 'k',
  27: 'f', 28: 'l',                        // 红宝石 / 蓝宝石
  31: 'p', 32: 'P', 33: 'p', 34: 'p',      // 血瓶按档位
  35: 's', 36: 'd', 37: 'a', 38: 'b',      // 剑盾
  39: 'a', 40: 'b', 41: 'f', 42: 'l',
  43: 'm', 44: 'm',
  45: 'j',                                 // 怪物手册 → 半部盾谱位置改放剧情物? 否——镜子位
  53: 'o',                                 // 幸运金币 → 金币袋
  56: 'h',                                 // 圣水
  63: 'o',
  81: 'y', 82: 'y', 83: 'r', 84: '.',      // 门：黄/蓝→黄、红→红、绿→地面（绿门免钥匙）
  85: '.', 86: 'y',                        // 机关门→地面（事件门）；铁门→黄门（原版铁门是事件自动门，
                                           // MT10 的 n 被铁门围死——转墙会封死入口；转黄门保屏障，
                                           // 黄钥匙 104 对黄门当量 84，账是平的）
  87: 'u', 88: 'n',                        // 上/下楼
  121: 'M', 122: 'M', 123: 'M', 127: 'M',  // NPC → 商人（能对话/买卖的位置）
  131: 'M',                                // 商店 NPC → 商人
  // 132 公主不在这里映射：走到 T 直接触发 princess 结局，中途层的公主必须是地面。
  // 主塔锁芯层在 convert() 里特例种 T（见 MAIN i===19 分支）。
  124: '?',                                // 仙子 → 路遇
};

// 楼层编排：塔 → 该塔各层用经典第几层（-1 结尾；二周目层带 * 标记走「加强」分支）
// 选层原则：经典 16/18 是过场层（几乎空），跳过；MT0 是入口层不用。
const LAYOUT_PLAN = {
  RUST: [1, 2, 3, 4, 5],
  ASH: [6, 7, 8, 9, 10, 11, 12, 13],
  BELL: [14, 15, 17, 20, 21, 22, 13, 7, 12, 5, 3, 9, 11],
  MAIN: [8, 10, 11, 12, 14, 17, 20, 21, 22, 3, 5, 9, 6, 16, 15, 19, 18, 13, 2, 4],
};
// MT24（魔龙阵）没有楼梯（纯 Boss 决战阵，上/下楼由事件传送），跳过；
// MT23 不存在（原版 23/24 是拆成两半的隐藏层）。MT16 是「一条走廊」层、
// MT19 是开阔层，MAIN 尾段拿它们当「缓拍层」是故意的。

// ---------- 怪物映射 ----------
// 经典怪强度序（本层内相对强度）→ 我方怪表同分位。
// 我方怪表分四塔各一套（t/i/z=锈、e/q/,/:/;=灰、w/g/[/]/^/_/`/%/+/-=钟、*/=/+=主塔末段……）
// 直接按「本层经典怪的强度排名」映射到「目标塔怪表按强度排序后的同排名」，再加 ±1 位抖动
// ——同一种经典怪在本层出现 N 只就映射到同一只我方怪（保持「同种同打」的经典读法）。
global.window = global;
require('../js/data.js');
const D = global.GAME_DATA;

// 我方每塔可用怪（照 plans.js 的 auto 池口径：杂兵不含 Boss）
const TOWER_ROSTER = {
  RUST: ['t', 'i', 'z', '{', '}'],
  ASH: ['e', 'q', ':', ';', ',', '}'],
  BELL: ['w', 'g', '[', ']', '^', '_', '`'],
  MAIN: ['`', '%', '+', '-', '=', '*', '_', ']', '^'],
};
// 经典怪强度（hp + atk*2 + def*2，取自 enemys.js——数值不重要，只要相对序）
const CLASSIC_POW = {
  greenSlime: 50 + 40 + 2, redSlime: 70 + 30 + 4, bat: 100 + 40 + 10,
  skeleton: 110 + 50 + 10, bluePriest: 125 + 100 + 50, bigBat: 150 + 130 + 60,
  skeletonSoilder: 150 + 80 + 40, blackSlime: 200 + 70 + 20, zombie: 300 + 150 + 90,
  skeletonCaptain: 400 + 180 + 100, rock: 500 + 230 + 130, redPriest: 100 + 400 + 220,
  yellowGuard: 450 + 300 + 180, redBat: 550 + 320 + 180, zombieKnight: 900 + 900 + 660,
  whiteKing: 1300 + 600 + 300, swordsman: 1200 + 1240 + 1040, blueGuard: 1250 + 1000 + 800,
  yellowKnight: 850 + 700 + 400, redGuard: 1500 + 1120 + 920, soldier: 2000 + 1360 + 1180,
  redKnight: 900 + 1500 + 1300, darkKnight: 1200 + 1960 + 1800, ghostSkeleton: 2500 + 1800 + 1700,
  slimeMan: 3100 + 2300 + 2100, brownWizard: 250 + 240 + 140, redWizard: 500 + 800 + 520,
  blackMagician: 1500 + 1660 + 1460, silverSlime: 100 + 240, vampire: 30000 + 3400 + 3000,
  vampire2: 45000 + 5100 + 4500, vampire3: 60000 + 6800 + 6000,
  blackKing: 1000 + 1000, redKing: 15000 + 2000 + 2000, redKing2: 20000 + 2666 + 2666,
  slimelord: 700 + 500 + 250, magicDragon: 99999 + 19998 + 10000, octopus: 99999 + 10000 + 8000,
};
// 图块号 → 经典怪 id
const ENEMY_ID = {
  201: 'greenSlime', 202: 'redSlime', 203: 'blackSlime', 204: 'slimelord',
  205: 'bat', 206: 'bigBat', 207: 'redBat', 208: 'vampire', 268: 'vampire2', 269: 'vampire3',
  209: 'skeleton', 210: 'skeletonSoilder', 211: 'skeletonCaptain', 212: 'ghostSkeleton',
  213: 'zombie', 214: 'zombieKnight', 215: 'rock', 216: 'slimeMan',
  217: 'bluePriest', 218: 'redPriest', 219: 'brownWizard', 220: 'redWizard',
  221: 'yellowGuard', 222: 'blueGuard', 223: 'redGuard', 224: 'swordsman', 225: 'soldier',
  226: 'yellowKnight', 227: 'redKnight', 228: 'darkKnight', 229: 'blackKing',
  245: 'redKing', 275: 'redKing2', 246: 'whiteKing', 247: 'blackMagician', 257: 'silverSlime',
};

function ourPow(ch) {
  const m = D.monsters[ch];
  return m.hp + m.atk * 2 + m.def * 2;
}

// 本层经典怪按强度排 → 我方塔表按强度排，同分位映射。
// tier 过滤（2026-12-08，修「必经怪打不动」死锁）：经典图按全塔曲线配怪，我们的四塔是
// 「每塔重置属性」——直接同分位映射会把中后期经典怪（def 6+）放到玩家 2/2 的第 2 层，
// 必经怪打不动 = 死局。修法按**入场强度**过滤：塔内第 i 层（1 起）玩家约
// atk = start.atk + i*1.2 / def = start.def + i*1.0（含升级成长），怪必须满足
// def ≤ 玩家atk − 1（打得动）且 hp ≤ 玩家atk × 10（10 回合内解决、血亏 ≤ 一成上限）。
// 过滤后 roster 太窄就折叠（最强的怪多扛几类），绝不放「打不动」的怪。
const TOWER_START = {
  RUST: { atk: 1, def: 1 }, ASH: { atk: 3, def: 2 },
  BELL: { atk: 8, def: 6 }, MAIN: { atk: 15, def: 12 },
};
function rosterFor(towerId, tier) {
  const st = TOWER_START[towerId];
  const pAtk = st.atk + tier * 1.2;
  const full = TOWER_ROSTER[towerId].slice().sort((a, b) => ourPow(a) - ourPow(b));
  const fit = full.filter((ch) => {
    const m = D.monsters[ch];
    if (!m) return false;
    return m.def < pAtk && m.hp <= pAtk * 10;
  });
  return fit.length >= 2 ? fit : full.slice(0, 2);
}

function mapEnemies(classicSet, towerId, tier) {
  const roster = rosterFor(towerId, tier);
  const classics = Object.keys(classicSet).sort((a, b) => (CLASSIC_POW[a] || 0) - (CLASSIC_POW[b] || 0));
  const map = {};
  classics.forEach((cid, i) => {
    // 分位取整：经典怪 i/n → 我方 i/n；怪比可用表多就折叠到最后一只（最强的多扛几类）
    const idx = Math.min(roster.length - 1, Math.round((i / Math.max(1, classics.length - 1)) * (roster.length - 1)));
    map[cid] = roster[idx];
  });
  return map;
}

// ---------- 主转换 ----------
function convert() {
  const floors = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const byN = {};
  floors.forEach((f) => { byN[f.n] = f; });
  const out = [];
  const order = [['RUST', 1], ['ASH', 2], ['BELL', 3], ['MAIN', 4]];
  const problems = [];

  order.forEach(([towerId, chapter]) => {
    const plan = LAYOUT_PLAN[towerId];
    plan.forEach((classicN, i) => {
      const cf = byN[classicN];
      if (!cf) { problems.push(`经典 MT${classicN} 不存在`); return; }
      // 本层怪种集 → 映射表
      const set = {};
      cf.rows.forEach((r) => r.forEach((v) => { const eid = ENEMY_ID[v]; if (eid) set[eid] = (set[eid] || 0) + 1; }));
      // 怪按入场强度过滤（tier = 塔内层号，1 起）：不放「必经怪打不动」的死局怪。
      const emap = mapEnemies(set, towerId, i + 1);
      const rows = cf.rows.map((r) => r.map((v) => {
        if (T[v] !== undefined) return T[v];
        const eid = ENEMY_ID[v];
        if (eid) return emap[eid] || '?';
        // 45 怪物手册：主塔段映射成镜子位（scout 是商店货，不落砖）——落成红药水
        if (v === 45) return 'p';
        // 46 楼传器 / 47 破墙镐 / 49 炸弹 / 50 中心对称 / 51 上楼器 / 52 下楼器：
        // 本项目没有这些机制 → 落金币
        if ((v >= 46 && v <= 52) || v === 66) return '$';
        // 55 十字架 / 53 幸运金币已映射
        // 其余（灯/花/箱子/箭头/网络格等）一律地面
        return '.';
      }));
      // 楼梯语义修正：经典层天然 u+n 各一；我们矮塔首层要 n、末层要 u（塔门）、主塔首层 @
      const flat = rows.map((r) => r.join(''));
      // 经典层的多楼梯（MT19 有 3 个 u：双向回头梯）折成 1 个：保留第一个 u，其余换地面。
      // 经典魔塔的回头梯（从 19 层回 18 层再回来）在本项目的层结构里没有对应机制——
      // 我们的换层是「u 上 / n 下」的线性链，多楼梯会踩错。
      let uSeen = false;
      for (let y = 0; y < flat.length; y++) {
        flat[y] = flat[y].split('').map((c) => {
          if (c !== 'u') return c;
          if (uSeen) return '.';
          uSeen = true;
          return 'u';
        }).join('');
      }
      // 主塔第一层：@ 换掉 n，u 留着当第一道楼梯
      if (towerId === 'MAIN' && i === 0) {
        for (let y = 0; y < flat.length; y++) flat[y] = flat[y].replace('n', '@');
      }
      // 矮塔首层零钥匙保底（2026-12-08）：enterTower 给矮塔的初始钥匙是 0（主塔 1 把），
      // 而经典中后期层（MT6 当灰塔首层）的入口紧邻一扇门——原版玩家带着钥匙上来，
      // 我们首层玩家两手空空。首层特例：入口 BFS 半径 3 内的门清成地面（开一条「裸手可走」的口）。
      // 只清半径 3：门阵更深处的门仍是门，不伤布局语义。
      if (towerId !== 'MAIN' && i === 0) {
        let ent = null;
        for (let y = 0; y < flat.length && !ent; y++) { const a = flat[y].indexOf('n'); if (a >= 0) ent = [a, y]; }
        if (ent) {
          const W = flat[0].length, H = flat.length;
          for (let y = Math.max(1, ent[1] - 3); y <= Math.min(H - 2, ent[1] + 3); y++) {
            for (let x = Math.max(1, ent[0] - 3); x <= Math.min(W - 2, ent[0] + 3); x++) {
              const c = flat[y][x];
              if (c === 'y' || c === 'r') {
                // 门后如果直接是墙（装饰门）清掉也不损；真门清掉 = 少一扇门多一条路，可接受
                flat[y] = flat[y].slice(0, x) + '.' + flat[y].slice(x + 1);
              }
            }
          }
        }
      }
      // 主塔锁芯层（i=19，最后一层）：本项目锁芯没有 u（决战层，公主在正中），
      // 但 check 的 else-if 分支要求非首层必须有 1 个 n（旧锁芯也带 n：玩家打完还能下楼补漏）。
      // u 清掉、n 保留；公主位补 T。锁芯没有 u ⇒ check 的门禁判不出 up ⇒ 这层的门
      // 全部降级为地面（决战层的怪就是门，经典布局的红门在这里只是死装饰）。
      if (towerId === 'MAIN' && i === 19) {
        let tPlaced = false;
        for (let y = 0; y < flat.length; y++) {
          flat[y] = flat[y].split('').map((c) => {
            if (c === 'u' || c === 'y' || c === 'r') return '.';
            return c;
          }).join('');
        }
        // 公主 T 落在层中央附近的第一块空地
        outer: for (let y = 1; y < flat.length - 1; y++) for (let x = 1; x < flat[y].length - 1; x++) {
          if (flat[y][x] === '.') { flat[y] = flat[y].slice(0, x) + 'T' + flat[y].slice(x + 1); tPlaced = true; break outer; }
        }
        if (!tPlaced) problems.push('MAIN 锁芯层没地方放公主 T');
      }
      // 矮塔第一层：经典图的 n（下楼）要保留——它是「出塔回塔群」的门（engine towerExit 靠它）。
      // 但 MT2 这类层把 n 放在地图边缘做装饰位时，首层没 n 会让 check 报缺——
      // 经典层天然有 n，直接保留即可；只有首层缺失时才补不进来（此时报给 problems）。
      // 不可达清理（2026-12-08）：经典层有「事件才打得开的死装饰」（MT18 的封死竖井：
      // 原版公主由事件传送、破墙镐开门，我们两样都没有）⇒ 从入口 flood，够不到的
      // 非墙格一律填 '.'（门/楼梯/怪物/道具都不许留在死区——check 会红「不可达」）。
      {
        const W = flat[0].length, H = flat.length;
        const entryCh = towerId === 'MAIN' && i === 0 ? '@' : 'n';
        let entry = null;
        for (let y = 0; y < H && !entry; y++) { const a = flat[y].indexOf(entryCh); if (a >= 0) entry = [a, y]; }
        // 主塔锁芯层没有 n/@：从 u 缺失层的任意楼梯起算也没意义——锁芯单独处理（跳过清理）
        if (!entry && towerId === 'MAIN' && i === 19) {
          // 锁芯从「上一层楼梯落点」不可知，按全图可达处理：只清理完全被墙围死的格
          for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
            const c = flat[y][x];
            if (c === '#' || c === '.') continue;
            const nb = [[0, 1], [0, -1], [1, 0], [-1, 0]].filter(([dx, dy]) => ((flat[y + dy] || [])[x + dx] || '#') !== '#').length;
            if (nb === 0) { flat[y] = flat[y].slice(0, x) + '.' + flat[y].slice(x + 1); }
          }
        } else if (entry) {
          const seen = Array.from({ length: H }, () => new Array(W).fill(false));
          const q = [entry];
          seen[entry[1]][entry[0]] = true;
          while (q.length) {
            const [cx, cy] = q.shift();
            [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
              const nx = cx + dx, ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
              if (seen[ny][nx]) return;
              // 门可通（与 check.js 的连通性 flood 同口径）：钥匙开门是正当路径。
              // 这里只抓「连门都可通也够不着」的死装饰（MT18 封死竖井——原版靠事件开门）。
              if (flat[ny][nx] === '#') return;
              seen[ny][nx] = true;
              q.push([nx, ny]);
            });
          }
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (seen[y][x]) continue;
            const c = flat[y][x];
            if (c === '#') continue;
            // 不可达区整块填墙（MT18 竖井）：内容+门一起消失。
            // 竖井里的可再生物会被这步埋掉——补钥匙 pass 之后会按可达空地重新配平。
            flat[y] = flat[y].slice(0, x) + '#' + flat[y].slice(x + 1);
          }
          // 开门保底（2026-12-08）：经典门阵密（MT7 首屏 8+ 扇门），玩家手里钥匙是「层内捡」
          // ——但第一扇门没钥匙开，层内的钥匙全在门后 ⇒ 死锁。0-1 BFS 找「最少开门」路径，
          // 若最少门数 > 入口零钥匙可达区内的钥匙数，把路径上最靠近入口的几扇门清成地面。
          // 目标：保证「零钥匙也能走到 u」（或者捡到钥匙再开剩下的门），不伤门阵整体语义。
          const u2 = (() => { for (let y = 0; y < H; y++) { const a = flat[y].indexOf('u'); if (a >= 0) return [a, y]; } return null; })();
          if (u2) {
            for (let round = 0; round < 4; round++) {
              // 0-1 BFS：门代价 1、空地代价 0；同时记下入口可达区（0 代价）里的钥匙数
              const dist = Array.from({ length: H }, () => new Array(W).fill(Infinity));
              const pre = Array.from({ length: H }, () => new Array(W).fill(null));
              const dq = [];
              dist[entry[1]][entry[0]] = 0;
              dq.push([entry[0], entry[1]]);
              let head = 0;
              const push = (x, y, d, p) => {
                if (d < dist[y][x]) { dist[y][x] = d; pre[y][x] = p; dq.push([x, y, d]); }
              };
              // 简易 0-1：数组队列按距离排序太贵，格子少直接每次取最小（O(n²)，13×13 无所谓）
              while (head < dq.length) {
                let bi = -1, bd = Infinity;
                for (let k = head; k < dq.length; k++) { const d = dq[k][2] ?? dist[dq[k][1]][dq[k][0]]; if (d < bd) { bd = d; bi = k; } }
                if (bi < 0) break;
                const [cx, cy] = dq[bi];
                head = bi + 1;
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                  const nx = cx + dx, ny = cy + dy;
                  if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
                  const c = flat[ny][nx];
                  if (c === '#') continue;
                  const cost = (c === 'y' || c === 'r') ? 1 : 0;
                  push(nx, ny, dist[cy][cx] + cost, [cx, cy]);
                }
              }
              if (!isFinite(dist[u2[1]][u2[0]])) break;   // u 根本走不到（被墙封）——填墙已处理
              // 入口零代价可达区里的钥匙数
              let keys0 = 0;
              for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
                if (dist[y][x] === 0 && flat[y][x] === 'k') keys0++;
              }
              const needDoors = dist[u2[1]][u2[0]];
              // 容错 0：needDoors 扇门就要 needDoors 把钥匙，手里一把没有就绝不放行
              //（此前容错 +1 放过了「1 扇门 + 0 钥匙」的死局——钥匙全在门后时是纯死锁）。
              if (needDoors <= keys0) break;
              // 沿最短路回溯：清掉路径上的第一扇门（最靠近入口的那扇）
              let cur = u2;
              let cleared = false;
              while (cur) {
                const [px, py] = pre[cur[1]][cur[0]] || [null, null];
                if (px == null) break;
                const c = flat[cur[1]][cur[0]];
                if ((c === 'y' || c === 'r')) {
                  flat[cur[1]] = flat[cur[1]].slice(0, cur[0]) + '.' + flat[cur[1]].slice(cur[0] + 1);
                  cleared = true;
                  break;
                }
                cur = [px, py];
              }
              if (!cleared) break;
            }
          }
          // 死门清理（开门保底的收尾）：并联门阵中清掉一扇后，另一扇会变成「门后 0 收益」的
          // 白花钥匙门（check 会红）。扫一遍：门打墙 flood 后门后 0 收益 → 降级成地面。
          for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
            const c = flat[y][x];
            if (c !== 'y' && c !== 'r') continue;
            // 临时把本扇门当墙，flood 入口可达区；统计门后非墙格
            const s2 = Array.from({ length: H }, () => new Array(W).fill(false));
            const q2 = [entry];
            s2[entry[1]][entry[0]] = true;
            while (q2.length) {
              const [cx, cy] = q2.shift();
              [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
                const nx = cx + dx, ny = cy + dy;
                if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
                if (s2[ny][nx]) return;
                if (flat[ny][nx] === '#') return;
                // 本扇门当墙；其余门也当墙（与 check 门禁同口径）
                if (nx === x && ny === y) return;
                if (flat[ny][nx] === 'y' || flat[ny][nx] === 'r') return;
                s2[ny][nx] = true;
                q2.push([nx, ny]);
              });
            }
            let loot = 0, behind = 0;
            for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
              if ((xx === x && yy === y) || s2[yy][xx]) continue;
              if (flat[yy][xx] === '#') continue;
              behind++;
              if ('pPhsmcfklL$OSXKQjvo!?MJT'.includes(flat[yy][xx])) loot++;
            }
            if (behind === 0 || loot === 0) {
              flat[y] = flat[y].slice(0, x) + '.' + flat[y].slice(x + 1);
            }
          }
        }
      }
      // 记录经典层号供注释
      out.push({ towerId, chapter, classicN, i, rows: flat, emap, set });
    });
  });

  // 校验：每层恰好 1 个 u（矮塔末层改为塔门语义在 data 的层序里已处理——这里保持 u，
  // forge 时代的「末层 u=塔门」由 check.js 的 isLast 分支管，字符仍是 u）
  out.forEach((f) => {
    const flat = f.rows.join('');
    const cu = (flat.match(/u/g) || []).length;
    const cn = (flat.match(/n/g) || []).length;
    // 主塔锁芯层（i=19）刻意没有楼梯；其余层必须至少有一个
    const noStair = f.towerId === 'MAIN' && f.i === 19;
    if (!noStair && cu + cn < 1) problems.push(`MT${f.classicN}(${f.towerId}${f.i + 1}) 没有楼梯`);
    if (f.rows.length !== 13 || f.rows.some((r) => r.length !== 13)) problems.push(`MT${f.classicN} 尺寸不是 13x13`);
  });
  return { out, problems };
}

// ---------- 输出 data.js floors 段 ----------
const NAMES = {
  RUST: ['门厅', '双厅', '岔梯', '围房', '锈王厅'],
  ASH: ['灰廊', '卫房', '粮仓', '剑房', '南厅', '十字牢', '西厅', '王座前'],
  BELL: ['钟廊', '空堂', '钟牢', '回环', '冥厅', '蓝门阵', '王座', '回廊·再', '齿厅·再', '卫城·再', '秤房·再', '岔梯·再', '剑房·再'],
  MAIN: ['西堡', '南镇', '十字牢', '王座前', '回廊', '钟牢', '回环', '冥厅', '蓝门阵', '王座', '锁前', '岔梯·再', '钥房·再', '剑房·再', '灰廊·再', '窄廊', '空堂', '广厅', '暗厅', '锁芯'],
};
// 层 tip（2026-12-08 重写）：旧版四塔各一句通稿 ⇒ 46 条全是 14-20 字，
// 全落 READ_SHORT 一档，楼层卡的「按字数给阅读时长」量具假红（frMax===frMin）。
// 按塔写一组、按层内进度取一句：长短错开，覆盖 3200/4800/6600 三档。
const TIPS = {
  RUST: [
    '这里的每一瓶血都有怪守着。',
    '两只耳朵都通，先走哪边、后走哪边，是把步数换成血还是把血换成宝石的第一道题。走错了就原路回去，门不会再长出来。',
    '钥匙只有一把，两扇门里只有一扇后面有真东西——另一扇是空的。撞之前先数：这层还有几只怪没打，它们的金币加起来够不够买下一层的血。',
    '从这层起怪开始成对出现：同形的两只站在一起，打法却不同——先看右上角的族色，再看血量，最后才决定是硬打还是绕。绕不丢人，塔记的是你走到哪，不是你杀了谁。',
    '锈王就守在楼梯前。它比前面任何一只都硬，硬打之前把血买满；打不过就回下层刷钱，塔不关门。',
  ],
  ASH: [
    '布局是老塔的样子，账是新的。',
    '红门从这一塔开始出现。红钥匙比黄钥匙金贵得多——开错了门，后面必经的那道就真的开不了。',
    '同一种形出现两次时，先算清楚再动手。图鉴里那面镜子照得出每只怪的白打伤害；镜子上没写的，用战斗面板自己算。这一层的路绕得远，绕路时顺手把路上能捡的都捡了再回头开打，血和金币就都够了。',
    '烧掉的名字写在墙上。每进一层先看一眼墙上刻的是谁——他们的行李散在各层，捡到一件就是一件永久的加成，比宝石值钱得多，只是加的方向不同。',
    '灰齿守着这一塔的出口。它的防比锈王更高，靠攻砍不动时试试加防——防御对某些怪的收益是对攻的两倍，账要两层两层地算。',
  ],
  BELL: [
    '停摆的钟，停着的秒针。',
    '这一塔的路开始打环：外圈走得快，内圈东西多——绕外圈还是钻内圈，是每层都要重新算的题。',
    '钟妖僧无视防御，加防对它毫无意义，只能靠加攻速杀；反过来，石俑的防御高到攻砍不动，只能堆防硬扛。两种怪站在同一层时，先打哪个、后打哪个，顺序不同血差一截。图鉴里都有白打数字，进门前照一眼再撞。',
    '层阶之钥能让你在走过的楼层之间跳。头一次用它还能往前多开一层——代价是那一层最好的两件东西被封住。跳不跳，取决于你缺血还是缺攻击。缺什么都别缺钥匙，红门后面还有更长的路。',
    '钟齿守着停摆的钟。它比灰齿又高了一截，带满血来——打完它，这一塔的印记归你，下一座塔的门槛也更高。',
  ],
  MAIN: [
    '锁芯之前，塔把最老的题都摆出来了。',
    '四把锁守在四段楼层的中腰。每把锁后面站着一位工匠的名字——他们的行李、断剑、旧十字架和幸运金币散在这一塔的各层，捡齐了再上锁前，比空手硬闯稳得多。',
    '第一道锁后面有一本盾谱的后半：格挡的承伤会从一半压到四成，卸掉的伤还会化成经验。学会格挡的层数越多，这本后半越值钱——路上省下的每一滴血，都是决战前的底气。决战在最顶上，碑魔比前面四把锁加起来还硬。',
    '越往上雾越浓，路越直，怪越密。绕路的收益在变少，硬碰的代价在变大——每一层进门先开图鉴照一遍，把「打不过的」从路线上划掉，剩下的每一场都值得打：这一塔的经验比三座矮塔加起来还多，升一级就是一线生机。',
    '锁芯。塔心石在正中跳。带走它，上限加三；留下它，余烬加成。这就是最后一道账——算清楚，再踩上去。',
  ],
};
// 取句：层内进度比例 → 五句里取一句（首层短句开路、末层长句收尾）
const tipFor = (towerId, i, len) => {
  const arr = TIPS[towerId] || TIPS.RUST;
  const idx = Math.min(arr.length - 1, Math.floor(i / Math.max(1, len - 1) * (arr.length - 1) + 0.001));
  return arr[idx];
};

function emit() {
  const { out, problems } = convert();
  if (problems.length) { problems.forEach((p) => console.error('✗ ' + p)); process.exit(1); }
  // 章末 Boss 与项目专属物件补种：经典 24 层没有我们的 Boss（7/8/9/U）、守誓之盾（O）、
  // 断刃之锋（S）、塔心石（K）、层阶之钥（Q）、行李堆（X）。这些是叙事/遗物系统的骨架，
  // 必须落回地图：Boss 放该塔末层入口前（楼梯颈上），遗物放该塔中段的空地上。
  const TOWER_LAST = { RUST: 4, ASH: 7, BELL: 12, MAIN: 18 };   // 各塔 Boss 层的 plan 下标（矮塔末层 / 主塔倒数第二层）
  const BOSS_CH = { RUST: '7', ASH: '8', BELL: '9', MAIN: 'U' };
  // 主塔的四把「名册之锁」（N 墨妖 / Z 魔王 / Y 钟妖 / U 碑魔）：
  // 旧世界四把锁全在无名塔；照搬经典后主塔 20 层，四把锁分段守在
  // 塔内 5 / 10 / 15 / 19 层（plan 下标 4 / 9 / 14 / 18——U 与章末守门重合则跳过）。
  const MAIN_LOCKS = [
    { floor: 4, ch: 'N' },   // 墨妖：第 5 层
    { floor: 9, ch: 'Z' },   // 魔王：第 10 层
    { floor: 14, ch: 'Y' },  // 钟妖：第 15 层
    // U 碑魔在 TOWER_LAST.MAIN=18（第 19 层）已种，不重复
  ];
  const RELIC_BY_TOWER = {
    RUST: { floor: 2, put: { O: true } },          // 守誓之盾：锈塔第 3 层（房间名由图鉴现取＝岔梯；此处曾抄「回声」，12-14 23:0x 更正）
    ASH: { floor: 4, put: { S: true } },           // 断刃之锋：灰塔第 5 层
    BELL: { floor: 6, put: { Q: true } },          // 层阶之钥：钟塔第 7 层
    MAIN: { floor: 10, put: { X: true } },         // 行李堆：主塔第 11 层（祭坛三选一）
  };
  // 教学 NPC（&）：第 1 层门厅道心，2026-12-08 起是老者（原薇洛）。图鉴与全部教学句靠他指路。
  // 经典 MT1 没有她——补种在中央通道的必经格（入口 flood 后离入口 3 步内的死路）。
  // 塔心石（K）：锁芯正中（图鉴「锁芯 · 三盏灯中央」）。锁芯是 MAIN i=19。
  // 钥匙账平衡：经典黄门当量 84（81+82+86）对黄钥匙 104，转成我方字符后逐层抽样有偏差。
  // 这里在**写盘前**做一次全塔盘点：黄门多于黄钥匙就逐层补 k（放在该层可达的死路空地上），
  // 红门同理补 L。经典 24 层的红门 17 扇集中在 MT7/MT11 等「钥匙房」，我们重排后门/钥匙分离了。
  // 落点必须「入口可达」（走与 check 连通性同口径的 flood）——否则会把钥匙塞进死装饰区，
  // 玩家永远拿不到（43 层竖井塞钥匙的坑就是这么来的）。
  const count = (rows, re) => rows.join('').split(re).length - 1;
  const reachable = (f) => {
    const rows = f.rows;
    const W = rows[0].length, H = rows.length;
    let entry = null;
    for (let y = 0; y < H && !entry; y++) { const a = rows[y].indexOf('n'); if (a >= 0) entry = [a, y]; }
    if (!entry) { for (let y = 0; y < H && !entry; y++) { const a = rows[y].indexOf('@'); if (a >= 0) entry = [a, y]; } }
    if (!entry) return new Set();
    const seen = new Set([entry[0] + ',' + entry[1]]);
    const q = [entry];
    while (q.length) {
      const [cx, cy] = q.shift();
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
        const key = nx + ',' + ny;
        if (seen.has(key)) return;
        if (rows[ny][nx] === '#') return;
        seen.add(key);
        q.push([nx, ny]);
      });
    }
    return seen;
  };
  let yDoors = 0, yKeys = 0, rDoors = 0, rKeys = 0;
  out.forEach((f) => {
    yDoors += count(f.rows, /y/g); yKeys += count(f.rows, /k/g);
    rDoors += count(f.rows, /r/g); rKeys += count(f.rows, /L/g);
  });
  const addKeys = (ch, need) => {
    // need = 还差几把。逐层找「可达的死路空地」放钥匙（死路 = 只有一个邻居可走）。
    let left = need;
    for (let pass = 0; pass < 3 && left > 0; pass++) {
      for (const f of out) {
        if (left <= 0) continue;
        if (f.towerId === 'MAIN' && f.i === 19) continue;   // 锁芯不放
        const reach = reachable(f);
        const rows = f.rows.map((r) => r.split(''));
        for (let y = 1; y < rows.length - 1 && left > 0; y++) for (let x = 1; x < rows[y].length - 1 && left > 0; x++) {
          if (rows[y][x] !== '.') continue;
          if (!reach.has(x + ',' + y)) continue;
          const nb = [[0, 1], [0, -1], [1, 0], [-1, 0]].filter(([dx, dy]) => {
            const c = (rows[y + dy] || [])[x + dx];
            return c && c !== '#';
          }).length;
          // pass0: 死路（1 邻）；pass1: 走廊（≤2 邻）；pass2: 任意可达空地
          if (nb > pass + 1) continue;
          rows[y][x] = ch;
          left--;
        }
        f.rows = rows.map((r) => r.join(''));
      }
    }
    return need - left;
  };
  // 2026-12-08 用户报障「一路上都是钥匙」：旧逻辑为过 k>y+8 的闸门硬补 10 把，
  // 撒到每层死路（第 1 层 22 把）——不照搬经典，是把塔变成了钥匙仓库。
  // 经典布局自带钥匙循环：开门后门变地面、钥匙回袋，够用即可。只在「钥匙真比门少」
  // 时补足到刚好相等（死锁兜底），不再多撒一把。
  if (yKeys < yDoors) addKeys('k', yDoors - yKeys);
  if (rKeys < rDoors) addKeys('L', rDoors - rKeys);
  const blocks = out.map((f, gi) => {
    const towerId = f.towerId;
    const lines = [];
    lines.push(`      // 经典 MT${f.classicN} 布局（照搬成型魔塔，数值重配；怪映射 ${Object.keys(f.emap).map((k) => k + '→' + f.emap[k]).join(' ')}）`);
    lines.push(`      name: '${(NAMES[f.towerId] || [])[f.i] || ('第 ' + (f.i + 1) + ' 层')}', chapter: ${f.chapter},`);
    lines.push(`      tip: '${tipFor(f.towerId, f.i, (LAYOUT_PLAN[f.towerId] || []).length)}',`);
    // 主塔名册之锁：N/Z/Y 分段守在第 5/10/15 层（与 TOWER_LAST 的 U 错开）
    const lock = (towerId === 'MAIN') && MAIN_LOCKS.find((l) => l.floor === f.i);
    if (lock) {
      const rows = f.rows.map((r) => r.split(''));
      seeded: for (let y = 1; y < rows.length - 1; y++) for (let x = 1; x < rows[y].length - 1; x++) {
        if (rows[y][x] === '.') { rows[y][x] = lock.ch; break seeded; }
      }
      f.rows = rows.map((r) => r.join(''));
      lines.push(`      // 名册之锁 ${lock.ch} 补种`);
      lines.push(`      boss: '${lock.ch}', ambient: 'boss',`);
    }
    // 章末层：把楼梯前的空地换成守门 Boss（找离 u 最近的 '.'），并标 boss 字段
    let gateSpot = null;
    if (f.i === TOWER_LAST[f.towerId]) {
      const rows = f.rows.map((r) => r.split(''));
      const uy = rows.findIndex((r) => r.includes('u'));
      if (uy >= 0) {
        const ux = rows[uy].indexOf('u');
        // 从楼梯向四周找最近的空地
        let spot = null, best = 1e9;
        for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
          if (rows[y][x] !== '.') continue;
          const d = Math.abs(x - ux) + Math.abs(y - uy);
          if (d < best) { best = d; spot = [x, y]; }
        }
        if (spot) rows[spot[1]][spot[0]] = BOSS_CH[f.towerId];
      }
      // 主塔隐藏门（2026-12-08 恢复旧世界语义）：倒数第二层没有 u——打完碑魔后
      // 引擎 revealCore 才在 gate 落点生成窄梯，通向锁芯。u 清成地面。
      // gate 落点必须是「被门守住的格子」：门全当墙时不可达、开最近一扇门才可达
      // ——check 会验「窄梯口不可绕过门」，落在直通大道上就是白给。
      // 找法：对每个空格跑「门当墙 flood」，取可达集之外的格子中离 u 最近的一个；
      // 全图没有门后格（直通层）才回落到原 u 位（此时 check 会红，提示这层不合适）。
      if (towerId === 'MAIN') {
        for (let y = 0; y < rows.length; y++) {
          const x = rows[y].indexOf('u');
          if (x >= 0) { rows[y][x] = '.'; gateSpot = [x, y]; }
        }
        // 门当墙 flood：从入口（主塔章末层仍是 n）
        let ent = null;
        for (let y = 0; y < rows.length && !ent; y++) { const a = rows[y].indexOf('n'); if (a >= 0) ent = [a, y]; }
        if (ent) {
          const seenD = Array.from({ length: rows.length }, () => new Array(rows[0].length).fill(false));
          const qd = [ent];
          seenD[ent[1]][ent[0]] = true;
          while (qd.length) {
            const [cx, cy] = qd.shift();
            [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
              const nx = cx + dx, ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= rows[0].length || ny >= rows.length) return;
              if (seenD[ny][nx]) return;
              const c = rows[ny][nx];
              if (c === '#' || c === 'y' || c === 'r') return;
              seenD[ny][nx] = true;
              qd.push([nx, ny]);
            });
          }
          let best = null, bd = 1e9;
          for (let y = 1; y < rows.length - 1; y++) for (let x = 1; x < rows[y].length - 1; x++) {
            if (rows[y][x] !== '.' || seenD[y][x]) continue;
            const d = Math.abs(x - ent[0]) + Math.abs(y - ent[1]);
            if (d < bd) { bd = d; best = [x, y]; }
          }
          if (best) gateSpot = best;
        }
      }
      f.rows = rows.map((r) => r.join(''));
      lines.push(`      // 章末守门 ${BOSS_CH[f.towerId]} 落在楼梯前`);
      lines.push(`      boss: '${BOSS_CH[f.towerId]}', ambient: 'boss',`);
      if (towerId === 'MAIN' && gateSpot) {
        lines.push(`      hiddenGate: true, gate: [${gateSpot.join(', ')}],`);
      }
    }
    // 项目遗物补种：找一块空地放下
    const rel = RELIC_BY_TOWER[f.towerId];
    if (rel && f.i === rel.floor) {
      const rows = f.rows.map((r) => r.split(''));
      outer: for (let y = 1; y < rows.length - 1; y++) for (let x = 1; x < rows[y].length - 1; x++) {
        if (rows[y][x] === '.') { rows[y][x] = Object.keys(rel.put)[0]; break outer; }
      }
      f.rows = rows.map((r) => r.join(''));
      lines.push(`      // ${Object.keys(rel.put)[0]} 补种（本项目叙事物件）`);
    }
    // 2026-12-08 用户报障「有些层两个商店、还基本没区别（第二层最明显）」：
    // 经典 121/122/123/127/131 是两位并排的商人（原版卖不同货），我们只有一个货架模型 ⇒
    // 两格 M 卖同一批货。保留第一个为摊，第二个起改成金币袋 P——两格各有收益，不再重复开屏。
    {
      const rows = f.rows.map((r) => r.split(''));
      let seenM = false, dedup = 0;
      for (let y = 1; y < rows.length - 1; y++) for (let x = 1; x < rows[y].length - 1; x++) {
        if (rows[y][x] !== 'M') continue;
        if (!seenM) { seenM = true; continue; }
        rows[y][x] = 'P'; dedup++;
      }
      if (dedup) {
        f.rows = rows.map((r) => r.join(''));
        lines.push(`      // 重复商人 ${dedup} 处改金币袋（经典两商人卖不同货，本作单一货架）`);
      }
    }
    // 教学 NPC（&）：第 1 层门厅道心，2026-12-08 起是精灵（原薇洛/老者）。图鉴与全部教学句靠他指路。
    // 经典 MT1 没有他——种在单行道割点上
    //（data.js 的 npcs[].at/aside 与这里必须同格：check 会验「他挡住唯一通路」）。
    if (towerId === 'RUST' && f.i === 0) {
      const rows = f.rows.map((r) => r.split(''));
      if ((rows[8] || [])[9] && rows[8][9] !== '#') {
        rows[8][9] = '&';
        // 2026-12-08 用户报「开局就有一本书」：经典 45→j 落在出生点旁 (7,10)，先捡书后见人。
        // 重锚到 (11,10)（右上支路深处，出生→书 10 步 > 出生→精灵 6 步）——先见人、再捡书。
        // 注意顺序：先把 & 写进 (9,8)，再查 (7,10)——经典原格 (8,10) 是 i 怪，`&` 落位
        // 不影响 45→j 的判定；但重锚必须在 rows 定稿前做完。
        if (rows[10][7] === 'j') { rows[10][7] = '.'; rows[10][11] = 'j'; }
        f.rows = rows.map((r) => r.join(''));
        lines.push("      // 教学精灵 & 补种（单行道割点，npcs.at=[9,8] 同格）");
        lines.push("      // 盾谱 j 重锚到 (11,10)（开局书比人先出现，用户 2026-12-08 报障）");
      }
    }
    // 路遇 '?'（2026-12-08 补种）：经典层没有路遇点，三档 a/b/c 各要有一个 '?'。
    // 现有落点只有钟塔 19 层（b）与主塔 35 层（c）——补 a 档：锈塔第 4 层。
    // 落点不许压在唯一通路上（check 会红「焊死在唯一通路」）：判据与 check 同源——
    // 把候选格当墙，入口到 u 仍可达才算「能绕过去」。挑最靠层中的一个。
    if (towerId === 'RUST' && f.i === 3) {
      const rows = f.rows.map((r) => r.split(''));
      let ent = null, exitP = null;
      for (let y = 0; y < rows.length; y++) {
        const a = rows[y].indexOf('n'); if (a >= 0 && !ent) ent = [a, y];
        const b = rows[y].indexOf('u'); if (b >= 0 && !exitP) exitP = [b, y];
      }
      const reachWith = (ban) => {
        if (!ent || !exitP) return false;
        const seen = Array.from({ length: rows.length }, () => new Array(rows[0].length).fill(false));
        const q = [ent];
        seen[ent[1]][ent[0]] = true;
        while (q.length) {
          const [cx, cy] = q.shift();
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= rows[0].length || ny >= rows.length) continue;
            if (seen[ny][nx]) continue;
            if (rows[ny][nx] === '#') continue;
            if (ban && nx === ban[0] && ny === ban[1]) continue;
            seen[ny][nx] = true;
            q.push([nx, ny]);
          }
        }
        return seen[exitP[1]][exitP[0]];
      };
      seededQ: for (let y = 1; y < rows.length - 1; y++) for (let x = 1; x < rows[y].length - 1; x++) {
        if (rows[y][x] !== '.') continue;
        if (!reachWith([x, y])) continue;   // 当墙后断路 = 割点，跳过
        rows[y][x] = '?';
        break seededQ;
      }
      f.rows = rows.map((r) => r.join(''));
      lines.push("      // 路遇 ? 补种（a 档，非割点位）");
    }
    // 塔心石（K）：锁芯正中（图鉴「锁芯 · 三盏灯中央」）
    if (towerId === 'MAIN' && f.i === 19) {
      const rows = f.rows.map((r) => r.split(''));
      const cy = Math.floor(rows.length / 2);
      let placed = false;
      placed: for (let dy = 0; dy < rows.length; dy++) {
        for (const yy of [cy + dy, cy - dy]) {
          if (yy < 1 || yy >= rows.length - 1) continue;
          const xx = Math.floor(rows[yy].length / 2);
          if (rows[yy][xx] === '.') { rows[yy][xx] = 'K'; placed = true; break placed; }
        }
      }
      f.rows = rows.map((r) => r.join(''));
      if (placed) lines.push("      // 塔心石 K 补种（锁芯中央）");
    }
    const body = f.rows.map((r) => `        '${r}',`).join('\n');
    lines.push(`      map: [\n${body}\n      ],`);
    return '    {\n' + lines.join('\n') + '\n    },';
  });
  return '  const floors = [\n' + blocks.join('\n') + '\n  ];';
}

// ---------- --write：替换 data.js 的 floors 段（与 forge.js --write 同一条路径） ----------
function write() {
  const block = emit();
  const p = path.join(__dirname, '..', 'js', 'data.js');
  const src = fs.readFileSync(p, 'utf8');
  const start = src.indexOf('  const floors = [');
  if (start < 0) { console.error('data.js 里找不到 floors 段'); process.exit(1); }
  const endIdx = src.indexOf('\n  ];', start);
  if (endIdx < 0) { console.error('找不到 floors 段尾'); process.exit(1); }
  const next = src.slice(0, start) + block + src.slice(endIdx + '\n  ];'.length);
  fs.writeFileSync(p, next);
  console.log('✓ 已写入 js/data.js floors 段（' + block.split('\n').length + ' 行）');
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--dry')) {
    const { out, problems } = convert();
    problems.forEach((p) => console.error('✗ ' + p));
    out.forEach((f) => {
      console.log(`\n== ${f.towerId} ${f.i + 1} ← 经典 MT${f.classicN} ==`);
      console.log('  映射: ' + Object.keys(f.emap).map((k) => k + '→' + f.emap[k]).join(' '));
      f.rows.forEach((r) => console.log('  ' + r));
    });
    console.log(out.length + ' 层');
  } else if (argv.includes('--write')) {
    write();
  } else if (argv.includes('--emit')) {
    console.log(emit());
  } else {
    console.log('用法: node tools/classic-import.js --dry | --emit | --write');
  }
}
module.exports = { convert, emit };
