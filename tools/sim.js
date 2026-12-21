// 贪心模拟：验证整座塔可通关、数值是否失衡
// 策略：能拿的道具全拿（含遗物）→ 打损失最小的可达怪 → 上楼
// 用法：node tools/sim.js            正常（含遗物）
//       node tools/sim.js --no-relic 关闭遗物，用于对比遗物提供了多少强度
//       node tools/sim.js --rings    上界：四章全拿回血型锁环，检查构筑不会打穿曲线
//       node tools/sim.js --skip-fights  避战流：用 0-1 最短路找「上楼必经的怪」，其余绕开
//                                      （验证决战余裕 S 档可达性；实测 76.1% / 仅 6 次击杀）
global.window = global;
// 固定随机序列（防御性）：基线必须可复现。当前 sim 不抽祭坛/路遇，
// 但引擎里的随机若将来泄漏进来，这条能防止「同一版代码跑出两种结论」
let SEED = Number((process.argv.find((a) => a.startsWith('--seed=')) || '').split('=')[1]) || 20261112;
Math.random = () => {
  SEED = (SEED * 1103515245 + 12345) % 2147483648;
  return SEED / 2147483648;
};
require('../js/data.js');
const D = global.GAME_DATA;
// 2026-11-30 竖屏长方形化：棋盘 9×15（列 × 行）
// 尺寸不再写死（2026-12-08 照搬经典魔塔）：地图自带宽高，跑层前从 data 读。
// 旧世界 11×15、经典 13×13 都能跑——引擎 useMap() 同一套口径。
let COLS = 11;
let ROWS = 15;
function syncDims() {
  const m = D.floors[s.floor].map;
  COLS = m[0].length;
  ROWS = m.length;
}
const USE_RELIC = !process.argv.includes('--no-relic');
const USE_BLOCK = !process.argv.includes('--no-block');
// 避战流：只打「为了上楼/见公主必经」的怪，其余绕开——用来验证决战余裕 S 档是否真的可达
const SKIP_FIGHTS = process.argv.includes('--skip-fights');
const VOW = (process.argv.find((a) => a.startsWith('--vow=')) || '--vow=none').slice(6);
// 极限构筑：借灯 5% + 回廊 4% 每上楼、灯油 +240 上限、停钟 Boss 承伤 −8%
const USE_RINGS = process.argv.includes('--rings');
// --quill：模拟「为落笔之环刻意留钱」的构筑——留 500 金不花（刚好换满 5 余烬）
// 用来回答一个设计问题：拿战力换 5 余烬到底亏不亏（卡关 = 陷阱选项，通关 = 合理权衡）
const QUILL = process.argv.includes('--quill');
const KEEP_GOLD = QUILL ? 500 : 0;
const RINGS = QUILL ? ['quill'] : (USE_RINGS ? ['lamp', 'vitality', 'stair', 'bell'] : []);
const hasRing = (id) => RINGS.indexOf(id) >= 0;
// --train=<atk|def|mixed>：商店训练的钱怎么花（焦点 C 待办——攻防比值有没有唯一最优解）
//   atk=默认全攻 | def=全防 | mixed=攻防 2:1 轮换（模拟「均衡流」玩家）
const TRAIN = (process.argv.find((a) => a.startsWith('--train=')) || '--train=atk').slice(8);
// 焦点 C 决策审计（2026-11-14 20:5x / 21:xx 语义反转）：把战斗面板另外两条打法做成可跑对照，
// 回答「三把打法里有没有明显最优解」——默认两个都不开，基线读数一字不漂。
//   --tangle      ：每一场都缠斗（多挨一轮，这一战经验 ×2）
//   --tangle=safe ：只在「缠完还剩四成血」时缠（模拟怕死的正常用法）
//   --spread      ：每层第一场就架盾（摊平 0.85 盖本层余下每一场），额度照样一层一次
const TANGLE = process.argv.includes('--tangle') || process.argv.includes('--tangle=safe');
const TANGLE_SAFE = process.argv.includes('--tangle=safe');
// --tangleexp=<x>：缠斗那一战的经验倍率（引擎是 2）。扫「翻几倍才算真取舍」时给
const TANGLE_EXP = (() => {
  const a = process.argv.find((x) => x.startsWith('--tangleexp='));
  return a ? Number(a.split('=')[1]) : 2;
})();
// --tanglehit=<n>：缠斗多挨几轮（引擎是 1）。扫「代价多大才算真取舍」时给
const TANGLE_HIT = (() => {
  const a = process.argv.find((x) => x.startsWith('--tanglehit='));
  return a ? Number(a.split('=')[1]) : 1;
})();
const SPREAD = process.argv.includes('--spread');
// 锁路线（2026-12-01 17:2x）：**誓约之间不能直接比难度**，因为路线是按承伤贪心走的，
// 每条誓约的血量/攻防不同 ⇒ 能打的怪不同 ⇒ 击杀数差到 20 只以上（173–194），
// 于是会出现「更狠的誓约反而更好过」——那不是平衡，那是两盘不同的棋。
// 用法：先用基准誓约跑出路线，再让所有誓约走同一条：
//   node tools/sim.js --vow=none --route-out=tools/out/route-none.json
//   node tools/sim.js --vow=mercy --route-in=tools/out/route-none.json
// 记录的是「每层的击杀顺序」（全局层索引 → 坐标序列），不含拾取/商店（那些本来就该一样）。
const ROUTE_OUT = (process.argv.find((a) => a.startsWith('--route-out=')) || '').slice('--route-out='.length) || null;
const ROUTE_IN_PATH = (process.argv.find((a) => a.startsWith('--route-in=')) || '').slice('--route-in='.length) || null;
let ROUTE_IN = null;
if (ROUTE_IN_PATH) {
  const fs = require('fs');
  if (!fs.existsSync(ROUTE_IN_PATH)) {
    console.error(`✗ --route-in 找不到路线文件：${ROUTE_IN_PATH}`);
    process.exit(2);
  }
  ROUTE_IN = JSON.parse(fs.readFileSync(ROUTE_IN_PATH, 'utf8'));
}
const ROUTE_LOG = [];
// 2026-11-28 多塔：默认跑「三座齿塔 + 主塔」的完整一局；--main 只跑主塔（旧基线，10/10/1000 无塔印）。
// 齿塔各自独立成长，塔与塔之间只带走塔印——模拟口径必须和 enterTower 一致。
const MAIN_ONLY = process.argv.includes('--main');
// 避战流是主塔的极限路线验证（齿塔的 Boss 堵在唯一路上，避不开），所以 --skip-fights 也只跑主塔。
const TOWER_SEQ = (MAIN_ONLY || SKIP_FIGHTS) ? ['main'] : ['rust', 'ash', 'bell', 'main'];

const FIRST = D.towers.find((t) => t.id === TOWER_SEQ[0]);
let s = {
  floor: FIRST.floors[0], x: 0, y: 0,
  hp: FIRST.start.hp, maxHp: FIRST.start.maxHp, atk: FIRST.start.atk, def: FIRST.start.def,
  gold: 0, exp: 0, level: 1,
  keys: { y: FIRST.main ? 1 : 0, r: 0 },
  flags: { vow: VOW, tower: FIRST.id, towersCleared: [], marks: [] },
  maps: D.floors.map((f) => f.map.map((r) => r.split(''))),
  damageTaken: 0,
};

if (hasRing('vitality')) { s.maxHp += 240; s.hp += 240; }
const NO_EVENT = false;

// 每座塔的入口：主塔是 @，齿塔是 n。切塔时重新定位（见 startTower）。
function placeEntry(t) {
  const m = s.maps[t.floors[0]];
  const ch = t.main ? '@' : 'n';
  const H = m.length, W = m[0].length;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (m[y][x] === ch) { s.x = x; s.y = y; return; }
  }
  s.x = 1; s.y = 1;
}
placeEntry(FIRST);

// 塔印加成：与 engine.markBonus 同口径
function markBonusNow() {
  let atk = 0, def = 0, maxHp = 0;
  D.towers.forEach((t) => {
    if (t.mark && s.flags.marks.indexOf(t.mark.id) >= 0) {
      atk += t.mark.atk; def += t.mark.def; maxHp += t.mark.maxHp;
    }
  });
  return { atk, def, maxHp };
}

// 进塔：属性回到该塔 start + 已得塔印；金币/钥匙/遗物/商店记录全部重置。
function startTower(t) {
  const b = markBonusNow();
  s.floor = t.floors[0];
  s.atk = t.start.atk + b.atk;
  s.def = t.start.def + b.def;
  // 与 engine.enterTower 同一条（2026-12-11 取消生命上限）：血随身带走，起始血只作下限
  s.hp = Math.max(1, s.hp || 0, t.start.hp) + b.maxHp;
  s.maxHp = Math.max(1, t.start.maxHp + b.maxHp);
  s.gold = 0; s.exp = 0; s.level = 1;
  s.keys = { y: t.main ? 1 : 0, r: 0 };
  s.flags.hasBlock = false;
  s.flags.tower = t.id;
  Object.keys(s.flags).forEach((k) => {
    if (k.indexOf('relic_') === 0 || k.indexOf('buy_') === 0) delete s.flags[k];
  });
  t.floors.forEach((fi) => {
    s.maps[fi] = D.floors[fi].map.map((row) => row.split(''));
    Object.keys(s.flags).forEach((k) => { if (k.endsWith('_f' + fi)) delete s.flags[k]; });
  });
  placeEntry(t);
}
if (TOWER_SEQ[0] !== 'rust') startTower(FIRST);

// 遗物层数（2026-12-11 可叠，与引擎 relicCount 同口径）：老档 true 当 1 层
const relicCount = (id) => { if (!USE_RELIC) return 0; const v = s.flags['relic_' + id]; if (!v) return 0; return v === true ? 1 : (typeof v === 'number' && v > 0 ? Math.floor(v) : 0); };
const hasRelic = (id) => relicCount(id) > 0;
// 誓约乘区（2026-11-26 与引擎同序）：铁壁 ×0.88 → 三路 dmgMul（利齿 ×1.1 / 重压 ×1.2）。
// 旧版那套「慈悲攻−3 / 铁壁×1.18 / 苦行回血 / 物价惩罚」已经全部作废，别再照着旧读数调平衡。
const VOWDEF = D.vows[VOW] || D.vows.none;
const DMG_MUL = VOWDEF.dmgMul || 1;
// 守誓之盾的承伤乘区：与引擎同读 D.relics.ward.takeMul 一处（2026-12-01 22:0x 收口），
// 别再在这儿抄字面量 —— 抄了就等于有两份「−12%」。
// 盾可叠：一层 −12%、封顶 −60%（加法，与引擎 applyTakeMuls 同一条）
const wardMul = () => Math.max(D.relics.ward.takeFloor, 1 - D.relics.ward.takeStep * relicCount('ward'));
function applyVow(d) {
  let x = d;
  if (x > 0 && VOW === 'guard') x = Math.max(1, Math.round(x * D.vows.guard.takeMul));
  if (x > 0 && DMG_MUL !== 1) x = Math.max(1, Math.round(x * DMG_MUL));
  return x;
}

function predict(ch) {
  const m = D.monAt(ch, s.floor);
  if (!m || m.ghost) return { win: false, damage: Infinity, rounds: Infinity };
  const tr = m.trait || '';
  const eDef = tr === 'solid' ? s.atk - 1 : m.def;
  const effAtk = relicCount('cross') && m.kind === '亡' ? Math.round(s.atk * (1 + 0.5 * relicCount('cross'))) : s.atk;
  if (effAtk <= eDef) return { win: false, damage: Infinity, rounds: Infinity };
  const rounds = Math.ceil(m.hp / (effAtk - eDef));
  const myDef = tr === 'magic' ? 0 : s.def;
  const per = Math.max(0, m.atk - myDef) * (tr === 'double' ? 1.7 : 1);
  // 先攻：连最后一击之前也要先挨一下；缠斗（--tangle）故意拖长这一场 = 多挨一轮
  let hits = tr === 'first' ? rounds : Math.max(0, rounds - 1);
  // --tangle=safe：只在「缠完还剩四成血」时缠——血是本作最硬的资源，怕死的用法才有代表性。
  // 引擎侧同口径：tangleInfo 在「缠完会死」时不给出这个按钮，这里照抄
  let tangled = false;
  if (TANGLE && per > 0 && m.exp > 0 && s.level < D.levelExp.length + 1) {
    const hitsT = hits + TANGLE_HIT;
    let dmgT = hitsT * per;
    if (relicCount('ward')) dmgT = Math.max(1, Math.floor(dmgT * wardMul()));
    dmgT = applyVow(dmgT);
    tangled = TANGLE_SAFE ? dmgT <= s.maxHp * 0.6 : s.hp > dmgT;
  }
  if (tangled) hits += TANGLE_HIT;
  let damage = hits * per;
  if (damage > 0 && relicCount('ward')) damage = Math.max(1, Math.floor(damage * wardMul()));
  if (damage > 0 && hasRing('bell') && m.boss) damage = Math.round(damage * 0.92);
  // 誓约乘区写进基础承伤（与引擎 predictBase 同源），生死判定与面板读的是同一个数
  damage = applyVow(damage);
  // 承伤一律整数：引擎 applyTakeMuls 末尾已取整（2026-12-11「0 血还能战斗」那刀），
  // sim 若留着连击 1.7 的小数，跑出来的 HP 就与引擎不是同一条数轴（旧读数里 120.8 那种）。
  damage = Math.max(0, Math.round(damage));
  const real = damage;
  // 战意：只影响「真实承伤」与生死判定，不进 predict 的 damage——
  // 否则格挡触发阈值（按原始承伤判）会被它压低，反而少挡一次，得不偿失
  const zeal = m.finalBoss ? ((s.flags.killCount || 0) >= 40 ? 0.64 : (s.flags.killCount || 0) >= 25 ? 0.84 : 1) : 1;
  const realZeal = Math.round(real * zeal);
  return { win: s.hp > realZeal, damage, real: realZeal, rounds, zeal, tangled };
}

function levelUp() {
  const g = D.growth || { atk: 1, def: 1, defEvery: 2, maxHp: 2 };
  while (s.level <= D.levelExp.length && s.exp >= D.levelExp[s.level - 1]) {
    s.level++;
    s.atk += g.atk;
    if (!g.defEvery || s.level % g.defEvery === 0) s.def += g.def;
    const gain = g.maxHp + 2 * relicCount('vigor');
    s.hp += gain; s.maxHp += gain;
  }
}

function applyEff(eff) {
  if (!eff) return;
  if (eff.gold) s.gold = Math.max(0, s.gold + eff.gold);
  if (eff.atk) s.atk = Math.max(1, s.atk + eff.atk);
  if (eff.def) s.def = Math.max(0, s.def + eff.def);
  if (eff.maxHp) s.hp = Math.max(1, s.hp + eff.maxHp);
  if (eff.healPct) s.hp += Math.round((s.maxHp || s.hp) * eff.healPct);
  if (eff.hpPct) s.hp = Math.max(1, s.hp + Math.round(s.hp * eff.hpPct));
  if (eff.hp) s.hp = Math.max(1, s.hp + eff.hp);
  if (eff.keys) Object.keys(eff.keys).forEach((k) => { s.keys[k] = (s.keys[k] || 0) + eff.keys[k]; });
}

function applyItem(ch) {
  if (ch === '$') { s.gold += Math.round(5 * ((D.towerOf(s.floor) || {}).mul || 1)); return; }
  const it = D.items[ch];
  if (!it) return;
  if (it.type === 'hp') { s.hp += healAt(ch); }
  if (it.type === 'atk') s.atk += it.value;
  if (it.type === 'def') s.def += it.value;
  if (it.type === 'both') { s.atk += it.value; s.def += it.value; }
  if (it.type === 'key') s.keys[it.key]++;
  if (it.type === 'gold') { const g = Math.round(it.value * ((D.towerOf(s.floor) || {}).mul || 1)); s.gold += g; console.log(`  ◈ ${it.name} → 金币 +${g}`); }
  if (it.type === 'block') { s.flags.hasBlock = true; console.log(`  ◈ ${it.name} → 学会格挡`); }
  if (it.type === 'relic' && USE_RELIC) {
    takeRelic(it.relic);
    if (it.relic === 'edge') s.atk += 2;
    console.log(`  ◈ 遗物 ${it.name}（${D.relics[it.relic].desc}）`);
  }
}

// 祭坛：三选一。**不许再手写替身**——2026-12-12 02:0x 发现旧版写死「攻/防 +3」「升级额外 +80 生命」，
// 与 data 的钢腕 +1/+1、灯油 +2/级 是**两套尺**，且完全不模拟叠层与封顶。后果实证：同一份 sim，
// 替身给的那 +3/+3 能把「卡在灰塔第 8 层」变成「通关」⇒ 11-24 之后所有基于 sim 的难度读数都偏乐观过一次。
// 现在：候选池与引擎 `altarChoices` 同一条（D.altarPool + 非叠层已拿 + 叠满出局），
// 效果一律走 data 字段（钢腕立刻结算，其余读侧按 relicCount 现算），选法＝固定优先级（可复现）。
const ALTAR_ORDER = ['steel', 'vigor', 'cross', 'ember', 'thrift', 'coin'];
// `--altar=<id>`：把「要拿哪件」钉死，用来量同一条路线下不同拿法的差别（默认 auto＝按上面优先级）。
// 为什么需要它：固定优先级只能回答「最稳的那条线能不能过」；玩家是真会拿灯油/账本的，
// 若只量一条线，就永远不知道另外五件是不是白给（祭坛「三选一」到底是不是真选择）。
const ALTAR_PICK = (process.argv.find((a) => a.startsWith('--altar=')) || '--altar=auto').slice(8);
function relicFull(id) {
  const max = D.relicLayerMax(id) || 0;
  return max > 0 && relicCount(id) >= max;
}
function altarPoolNow() {
  return D.altarPool.filter((id) => {
    const r = D.relics[id] || {};
    return (!hasRelic(id) || r.stack) && !relicFull(id);
  });
}
// 拿一层（与引擎 pickRelic 同一条）：唯一写口子，层数 +1；钢腕是全作唯一「拿到即结算」的（+1 攻 +1 防）
function takeRelic(id) {
  s.flags['relic_' + id] = relicCount(id) + 1;
  if (id === 'steel') { s.atk += 1; s.def += 1; }
}
// 祭坛取一件：按 ALTAR_ORDER 先拿「最能直接减承伤」的（攻防 → 续航 → 对亡灵 → 余烬 → 便宜 → 钱）。
// 池空＝六件都叠满，正是引擎那句「行李里已经空了」。
function altar(fi) {
  const key = 'altar_f' + fi;
  if (!USE_RELIC || s.flags[key]) return;
  s.flags[key] = true;
  const pool = altarPoolNow();
  if (!pool.length) { console.log('  ◈ 祭坛：行李里已经空了'); return; }
  // 口味优先（`--altar=vigor`）；池里没有（已叠满/该塔还没拿到）就退回固定优先级
  const want = ALTAR_PICK !== 'auto' ? ALTAR_PICK : '';
  const id = (want && pool.indexOf(want) >= 0 ? want : null)
    || ALTAR_ORDER.filter((x) => pool.indexOf(x) >= 0)[0] || pool[0];
  takeRelic(id);
  const n = relicCount(id);
  const r = D.relics[id];
  console.log(`  ◈ 祭坛：${r.name}${n > 1 ? `（第 ${n} 层）` : ''}（${r.desc}）`);
}
// 商店：可重复商品每次购买后涨价 item.step（与引擎 priceOf 同口径）
function priceOf(item) {
  const step = item.step || 0;
  let price = item.price + (s.flags['buy_' + item.id] || 0) * step;
  // 塔级物价乘区（2026-12-11 与引擎 priceOf 同源）：rust ×1 / ash ×3 / bell ×8 / main ×14
  const mul = (D.towerOf(s.floor) || {}).mul || 1;
  if (mul !== 1 && !item.once) price = Math.round(price * mul);
  if (relicCount('thrift')) {
    const tr = D.relics.thrift; // 步长/下限与引擎同源（2026-12-12，别再内联 0.25）
    price = Math.max(1, Math.round(price * Math.max(tr.priceFloor, 1 - tr.priceStep * relicCount('thrift'))));
  }
  // 苦行：秤上训练（攻/防）打折——读 data 单源，与引擎 priceOf 同一判据
  if (VOW === 'ascetic' && (item.id === 'atk' || item.id === 'def')) {
    price = Math.max(1, Math.round(price * D.vows.ascetic.trainMul));
  }
  return price;
}
// 这一层的货摊摆什么（与引擎 shopStock 同口径）：按「塔 id:塔内层号」查 data 的摊位货单，
// 再过 minFloor（塔内层号）与矮塔白名单。表里没有这台秤时才回退旧规则（全量 + 阶梯）。
// 2026-12-11：与引擎同形——两处都读 `D.stallGoods` / `D.stallKeyOf`，不许各写一份货单。
const TOWER_SHOP_IDS = ['potion', 'atk', 'def', 'codex', 'blockbook', 'tactic', 'ember', 'bigpotion', 'holywater'];
function shopStock(fi) {
  const t = D.towerOf(fi);
  // 2026-12-21：神器（artifact:true）只在无名塔第 7 层器阁卖，sim 不会去买；常规货架一律排除
  const allow = (x) => !x.artifact && (!x.minFloor || D.floorNo(fi) >= x.minFloor)
    && (!t || t.main || TOWER_SHOP_IDS.indexOf(x.id) >= 0);
  const ids = D.stallGoods && D.stallGoods[D.stallKeyOf(fi)];
  if (ids) return ids.map((id) => D.shop.find((x) => x.id === id)).filter((x) => x && allow(x));
  return D.shop.filter(allow);
}
// 补药：优先大瓶（单价回血更划算），阶梯价计入
function healAt(ch) {
  const it = D.items[ch];
  const mul = (D.towerOf(s.floor) || {}).mul || 1;
  return Math.round(it.value * mul * (hasRing && hasRing('ration') ? 1.3 : 1));
}
// 商店药的回复量（含塔 mul，不含干粮环——商店买的不吃干粮环，与引擎 potionHeal 口径不同处）
function healValue(item) {
  const mul = (D.towerOf(s.floor) || {}).mul || 1;
  return Math.round(item.hp * mul);
}
function healAtShop() {
  let log = [];
  for (;;) {
    if (s.hp >= s.maxHp * 0.9) break;
    const stock = shopStock(s.floor);
    const big = stock.find((x) => x.id === 'holywater' || x.id === 'bigpotion');
    const small = stock.find((x) => x.id === 'potion');
    // 大瓶每金回血更多才买大瓶，且必须买得起第一瓶
    const pick = big && s.gold >= priceOf(big) && priceOf(big) / healValue(big) < priceOf(small) / healValue(small) ? big : small;
    const price = priceOf(pick);
    if (s.gold < price) break;
    s.gold -= price;
    s.hp += healValue(pick);
    log.push(pick.name);
    if (log.length > 60) break;
  }
  if (log.length) {
    const cnt = {};
    log.forEach((n) => { cnt[n] = (cnt[n] || 0) + 1; });
    const detail = Object.keys(cnt).map((n) => `${cnt[n]} 瓶${n}`).join('、');
    console.log(`  补了 ${detail} → HP ${s.hp}/${s.maxHp}`);
  }
}

function shop() {
  let spent = 0;
  // 半部盾谱：没学过格挡时优先买（150 金，一次性）——能力优先于数值。
  if (USE_BLOCK && !s.flags.hasBlock && s.gold >= 150) {
    s.gold -= 150;
    s.flags.hasBlock = true;
    console.log('  在秤那里买了半部盾谱 → 学会格挡');
  }
  let bought = 0;
  let defBought = 0;
  let trainFlip = 0;
  for (;;) {
    const atk = D.shop.find((x) => x.id === 'atk');
    const price = priceOf(atk);
    if (s.gold < price) break;
    if (QUILL && s.gold - price < KEEP_GOLD) break;   // 为落笔之环留钱
    // --train 模式：mixed 每 3 次训练里 1 次买防（2:1 攻防比）；def 全防
    let buyDef = false;
    if (TRAIN === 'def') buyDef = true;
    else if (TRAIN === 'mixed') { trainFlip++; buyDef = trainFlip % 3 === 0; }
    const item = buyDef ? D.shop.find((x) => x.id === 'def') : atk;
    if (!item || s.gold < priceOf(item)) break;
    const p = priceOf(item);
    s.gold -= p;
    spent += p;
    s.flags['buy_' + item.id] = (s.flags['buy_' + item.id] || 0) + 1;
    if (buyDef) { s.def += item.def; defBought++; }
    else { s.atk += item.atk; bought++; }
    if (bought + defBought > 40) break;
  }
  if (bought || defBought) console.log(`  在秤那里训练了 ${bought} 攻${defBought ? ` / ${defBought} 防（--train=${TRAIN}）` : ''}（${spent} 金）→ ATK ${s.atk} DEF ${s.def}，余 ${s.gold} 金`);
}

// 0-1 最短路：穿过一只怪记代价 1，空地 0。找「穿怪最少」的上楼路径，
// 回溯出路径上的怪 = 这一层非打不可的怪。避战流只打这些，其余当墙绕开。
function unavoidableMonsters() {
  const map = s.maps[s.floor];
  const goals = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (map[y][x] === 'u' || map[y][x] === 'T') goals.push([x, y]);
    }
  }
  if (!goals.length) return new Set();
  const INF = 1e9;
  const dist = Array.from({ length: ROWS }, () => new Array(COLS).fill(INF));
  const prev = Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
  const seen = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
  dist[s.y][s.x] = 0;
  for (let iter = 0; iter < COLS * ROWS; iter++) {
    let bx = -1, by = -1, bd = INF;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (!seen[y][x] && dist[y][x] < bd) { bd = dist[y][x]; bx = x; by = y; }
      }
    }
    if (bx < 0) break;
    seen[by][bx] = true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = bx + dx, ny = by + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const ch = map[ny][nx];
      if (ch === '#') continue;
      if ((ch === 'y' || ch === 'r') && s.keys[ch] <= 0) continue;
      let cost = 0;
      const m = D.monsters[ch];
      if (m && !m.ghost) {
        const p = predict(ch);
        const bossSave = m.boss && s.flags.hasBlock && !s.flags['block_f' + s.floor]
          && Math.round(p.damage * (s.flags.hasBlock2 ? 0.42 : 0.55)) < s.hp;
        if (!p.win && !bossSave) continue;
        cost = 1;
      }
      if (dist[by][bx] + cost < dist[ny][nx]) {
        dist[ny][nx] = dist[by][bx] + cost;
        prev[ny][nx] = [bx, by];
      }
    }
  }
  let best = null;
  goals.forEach(([gx, gy]) => {
    if (!best || dist[gy][gx] < dist[best[1]][best[0]]) best = [gx, gy];
  });
  const set = new Set();
  let cur = best;
  while (cur) {
    const [x, y] = cur;
    const ch = map[y][x];
    if (D.monsters[ch] && !D.monsters[ch].ghost) set.add(y * COLS + x);
    cur = prev[y][x];
  }
  return set;
}

function bfs() {
  const must = SKIP_FIGHTS ? unavoidableMonsters() : null;
  const map = s.maps[s.floor];
  const seen = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
  const q = [[s.x, s.y]];
  seen[s.y][s.x] = true;
  const cells = [];
  while (q.length) {
    const [x, y] = q.shift();
    cells.push([x, y]);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || seen[ny][nx]) continue;
      const ch = map[ny][nx];
      if (ch === '#') continue;
      if (D.monsters[ch] && !D.monsters[ch].ghost) {
        // 避战流：不在「最少穿怪路径」上的怪一律绕开（拾取也走不到那一片）
        if (must && !must.has(ny * COLS + nx)) continue;
        if (!predict(ch).win) {
          const mb = D.monsters[ch];
          const canBlockBoss = mb.boss && s.flags.hasBlock && !s.flags['block_f' + s.floor] && Math.round(predict(ch).damage * (s.flags.hasBlock2 ? 0.42 : 0.55)) < s.hp;
          if (!canBlockBoss) continue;
        }
      }
      if ((ch === 'y' || ch === 'r') && s.keys[ch] <= 0) continue;
      seen[ny][nx] = true;
      q.push([nx, ny]);
    }
  }
  return cells;
}

function floorLoop(fi) {
  console.log(`\n—— 第 ${fi + 1} 层 ${D.floors[fi].name} ——`);
  syncDims();   // 每层同步地图宽高（13×13 / 11×15 混跑）
  // 商店层（M）：低血先补药——与玩家真实行为同口径，把补给计入承伤模型
  if (D.floors[fi].map.join('').includes('M') && s.hp < s.maxHp * 0.55) healAtShop();
  // 最终 Boss 层：真实玩家会在最后一战前把血补满（不会卡 60% 阈值）。
  // 不补这一条，血量上限更高的路线反而因为「比例没低到阈值」而带着半血打碑魔，
  // 路线审计会把「补药策略」误读成「这条加点更弱」。
  // Boss 层前补给：模拟「玩家会先回秤补一趟」。
  // 注意这句注释 2026-11-30 才校正：原先写的是「主塔每道锁的门口都有货摊（铁匠/秤）」——**不成立**。
  // 全图只有 8 层有货摊（4/7/9/12/20/30/33/38），无名塔最后一次补给在**第 38 层**，
  // 39–45 这七层一间都没有，而 41、45 两道锁就卡在里面。
  // 所以这里的 healAtShop 其实模拟的是「按 Q 回秤再爬回来」——能买到，但要跑七层；
  // 下面的 rescue 分支收 50 金路费就是给这件事定的价。真玩家会不会这么干，看提示够不够清楚（待办）。
  if (D.towerOf(fi).main && D.floors[fi].boss && s.hp < s.maxHp * 0.9) healAtShop();
  let guard = 0;
  let rescue = 0;
  while (guard++ < 300) {
    const cells = bfs();
    let picked = 0;
    for (const [x, y] of cells) {
      const ch = s.maps[s.floor][y][x];
      if (ch === 'X') { altar(fi); s.maps[s.floor][y][x] = '.'; picked++; continue; }
      if (ch === '?') {
        if (NO_EVENT) { s.maps[s.floor][y][x] = '.'; picked++; continue; }
        // 模拟固定走"选项 0"（按层分池后轮换，保证可复现）
        // 分档尺子与引擎同源（`D.eventTierOf`）：2026-12-13 前这里是 `fi >= 6 ? 'c' : ...`，
        // 把灰塔前几层的 a 档温和事件当成 c 档锁梁事件结算——读数偏悲观，却没人看得出来。
        const pool = D.events.filter((e) => (e.tier || 'a') === D.eventTierOf(fi));
        // 定向路遇（2026-12-14 06:0x）：被钉住的层出的是固定那条，sim 若照旧 `pool[fi % len]` 抽，
        // 读的就是「玩家遇不到的那条」——钉住的三段里有防御 +1 与生命 +8，量级不大但口径必须同源。
        const pinId = D.pinnedEvents && D.pinnedEvents[fi];
        const e = (pinId && D.events.find((x) => x.id === pinId)) || pool[fi % pool.length];
        const o = e.options[0];
        const cost = o.effect.gold && o.effect.gold < 0 ? -o.effect.gold : 0;
        const keyCost = o.effect.keys && o.effect.keys.y < 0 ? -o.effect.keys.y : 0;
        if ((cost > 0 && s.gold < cost) || (keyCost > 0 && s.keys.y < keyCost)) {
          s.maps[s.floor][y][x] = '.';
          picked++;
          continue;
        }
        applyEff(o.effect);
        s.maps[s.floor][y][x] = '.';
        picked++;
        console.log(`  ◇ 路遇 ${e.name} → ${o.label}`);
        continue;
      }
      if (ch === '$' || D.items[ch]) {
        applyItem(ch);
        s.maps[s.floor][y][x] = '.';
        picked++;
      }
    }
    if (picked) {
      console.log(`  拾取 ${picked} 件 → HP ${s.hp}/${s.maxHp} ATK ${s.atk} DEF ${s.def} 金 ${s.gold} 经验 ${s.exp} Lv.${s.level}`);
      if (D.floors[fi].map.join('').includes('M')) shop();
      continue;
    }
    const targets = [];
    for (const [x, y] of cells) {
      const ch = s.maps[s.floor][y][x];
      if (!D.monsters[ch] || D.monsters[ch].ghost) continue;
      const p = predict(ch);
      // 打得过，或者「Boss 靠格挡能换命」——后者必须真打一场，
      // 不能只在 bfs 里当通路（否则会出现「没碰 Boss 就判通关」的假通关）
      const bossSave = !TANGLE && !SPREAD && !!D.monsters[ch].boss && s.flags.hasBlock && !s.flags['block_f' + s.floor]
        && Math.round(p.damage * (s.flags.hasBlock2 ? 0.42 : 0.55)) < s.hp;
      if (p.win || bossSave) targets.push({ x, y, ch, damage: p.damage, zeal: p.zeal || 1, tangled: !!p.tangled });
    }
    // 锁路线：只打基准路线在这一层打过的那些，且按基准的顺序（不再「先挑最轻的」）。
    // 打不过的怪本来就在 bfs 里被绕开，因此不会进 targets —— 那种情况下这条誓约少杀一只，
    // 差额会显式体现在击杀数里（这正是要看的：同一条路上谁先撑不住）。
    // lockOrder.length：空数组是 truthy——手写/截断过的路线文件里若有 `"12": []`，
    // 不判长度就会把这一层所有怪都过滤掉，README 上读作「这层本来就没怪」（假阴性）。
    const lockOrder = (ROUTE_IN && ROUTE_IN[String(fi)] && ROUTE_IN[String(fi)].length) ? ROUTE_IN[String(fi)] : null;
    if (lockOrder) {
      const ord = new Map(lockOrder.map(([x, y], i) => [y * COLS + x, i]));
      const kept = targets.filter((t) => ord.has(t.y * COLS + t.x));
      targets.length = 0;
      for (const t of kept) { t.ord = ord.get(t.y * COLS + t.x); targets.push(t); }
    }
    if (!targets.length) {
      // 先看「这一层还有没有路可走」：怪清完了但能上楼/见公主，就是本层结束，
      // 不该再触发回城补给（否则塔二 Boss 打完会莫名其妙补满药，读数全假）。
      if (cells.some(([x, y]) => s.maps[s.floor][y][x] === 'u' || s.maps[s.floor][y][x] === 'T')) {
        // 主塔：清完怪后按旧口径回城补给一次（扣 50 路费，最多 6 次）；
        // 齿塔没有货摊，清完就走——否则会拿主塔的高级货把三座小塔打穿。
        if (!D.towerOf(fi).main) break;
        if (rescue < 6 && s.gold >= priceOf(D.shop.find((x) => x.id === 'atk')) + 50) {
          rescue++;
          s.gold -= 50;
          if (s.hp < s.maxHp * 0.6) healAtShop();
          shop();
          continue;
        }
        break;
      }
      // 卡死自救（与玩家真实行为同口径）：
      // ① 商店层：直接补药+训练
      // ② 非商店层：花 50 金路费回秤那里（层阶之钥回城），补药+训练后再战
      // 上限 6 次：钱花光还没补齐就认输（真实玩家此时也只会放弃/重开）
      if (rescue < 6 && s.gold >= priceOf(D.shop.find((x) => x.id === 'atk')) + 50) {
        rescue++;
        // 路费先扣再补药：原来先 heal 后扣 50，补药可能把钱花光，扣完变负金（nameless 线 -43）
        s.gold -= 50; // 回城路费（模拟往返与时间成本）
        if (s.hp < s.maxHp * 0.6) healAtShop();
        shop();
        continue;
      }
      break;
    }
    // 非Boss层：格挡留给本层最疼的一场（不是第一场）——与玩家「留刀」习惯同口径
    let t;
    if (lockOrder) {
      // 锁路线：顺序就是基准的顺序。「留刀给最疼那场」是路线无关的打法取舍，照旧生效（下面的格挡判定）
      targets.sort((a, b) => a.ord - b.ord);
      t = targets[0];
    } else if (!TANGLE && !SPREAD && USE_BLOCK && s.flags.hasBlock && !D.floors[fi].boss && !s.flags['block_f' + s.floor]) {
      const worst = targets.reduce((a, b) => (b.damage > a.damage ? b : a));
      if (worst.damage >= s.maxHp * 0.15) {
        t = worst;
      } else {
        targets.sort((a, b) => a.damage - b.damage);
        t = targets[0];
      }
    } else {
      targets.sort((a, b) => a.damage - b.damage);
      t = targets[0];
    }
    const m = D.monAt(t.ch, s.floor);
    const isBoss = !!m.boss;
    // 格挡：Boss 层留给 Boss；普通层已把「本层最疼的怪」排到最前，够疼就挡
    let take = t.damage;
    // --spread：一进门就架盾（摊平），额度一层一次，此后本层每场都吃 0.85。
    // 架盾吃掉那一记额度 → 不再走单场格挡（引擎里就是同一次额度）
    const spreadKey = 'spread_f' + s.floor;
    if (SPREAD && USE_BLOCK && s.flags.hasBlock && !s.flags['block_f' + s.floor]) {
      s.flags[spreadKey] = true;
      s.flags['block_f' + s.floor] = true;
      take = Math.round(take * 0.85);
      console.log(`  ▤ 架盾：${m.name} 承伤 ${t.damage} → ${take}（本层余下每场 ×0.85）`);
    } else if (SPREAD && s.flags[spreadKey]) {
      take = Math.round(take * 0.85);
    }
    // 缠斗与格挡在引擎里互斥（同一场只能选一种打法），--tangle 模式因此不再走格挡分支
    if (!TANGLE && !SPREAD && USE_BLOCK && s.flags.hasBlock && (isBoss || !D.floors[fi].boss) && !s.flags['block_f' + s.floor] && take >= s.maxHp * 0.15) {
      s.flags['block_f' + s.floor] = true;
      const scale = s.flags.hasBlock2 ? 0.42 : 0.55;
      take = Math.round(take * scale);
      if (s.flags.hasBlock2) s.exp += Math.max(1, Math.round((t.damage - take) * 0.3));
      console.log(`  ▣ 格挡：${m.name} 承伤 ${t.damage} → ${take}${s.flags.hasBlock2 ? '（反击+' + Math.max(1, Math.round((t.damage - take) * 0.3)) + ' 经验）' : ''}`);
    }
    // 战意：格挡之后再乘，和 engine.fightDamage 完全同序
    if (t.zeal && t.zeal < 1) {
      const before = take;
      take = Math.round(take * t.zeal);
      console.log(`  ⚔ 战意：击杀 ${s.flags.killCount || 0} 只，决战承伤 ${before} → ${take}`);
    }
    // 决战前血量：和「打完的血」一起报，否则读数会被误读。
    // 2026-11-30 实测：9×15 那张图收尾三层太健康（末血 92%/79%/85%），进最终 Boss 层是满血 ⇒
    // 「Boss 层进门补到 90%」那条不触发，一路清完杂兵只剩 34% 就直接磕碑魔，
    // 于是 35.9% → 20.4% 的差额全在「没补药」上，而同期总承伤反而少了 2433（43066 vs 45498）。
    // 不带这行，下一轮会把量具的补药时点当成数值崩了去改怪。
    if (m.finalBoss && !s.preBoss) s.preBoss = { hp: s.hp, maxHp: s.maxHp };
    s.hp -= take;
    s.damageTaken += take;
    // 真实终局血：最后一场战斗（碑魔）打完时的血量——玩家看到的结算血就是这个，
    // 后面「把余钱换成药水」不影响难度，别用它当难度指标
    if (m.finalBoss) s.lastBattle = { hp: s.hp, maxHp: s.maxHp };
    // 缠斗的收益：这一战经验翻倍（金币/击杀计数照常，与引擎一致）
    // 齿塔系数 ×1.5：与 engine.fight 的 towerMul 同口径，否则副塔模拟会假死
    // 取整顺序也必须同序：引擎是「先算出浮点、最后一次性 round」，这里原先多 round 了一次缠斗
    // （Math.round(m.exp * TANGLE_EXP)）⇒ 每只怪可能差 1 点经验，模拟读数与真实引擎会慢慢分叉。
    const towerMul = (D.towerOf(fi) || {}).expMul || 1;
    const expBase = t.tangled ? m.exp * TANGLE_EXP : m.exp;
    s.exp += Math.round(expBase * (VOW === 'ascetic' ? D.vows.ascetic.expMul : 1) * towerMul);
    // 金币按塔 mul 缩放（与引擎 fight 同口径），再叠贪婪之誓与幸运金币（×2、×3…，同一条乘区）
    const goldMulT = (D.towerOf(fi) || {}).mul || 1;
    const coinMul = 1 + relicCount('coin');
    // 塔内纵深加成已算进 m.gold（data.monAt 末尾，与引擎同源），这里只乘塔 mul
    const g0 = Math.round(m.gold * goldMulT);
    s.gold += Math.round(g0 * (VOW === 'greed' ? D.vows.greed.goldMul : 1) * coinMul);
    s.flags.killCount = (s.flags.killCount || 0) + 1;
    // 无名之誓：每倒一位锁匠，攻/防 +1、生命 +3、回 25%——数一律读 D.vows.nameless.onLock（旧注释 +2/+200 已作废）
    if (m.chapter && VOW === 'nameless') {
      const ol = D.vows.nameless.onLock;
      s.atk += ol.atk; s.def += ol.def;
      s.hp += ol.maxHp;
      s.hp += Math.round(s.maxHp * ol.healPct);
    }
    if (relicCount('ember') && !m.boss) {
      const heal = Math.max(4 * relicCount('ember'), Math.floor(s.maxHp * 0.02 * relicCount('ember')));
      s.hp += heal;
    }
    s.maps[s.floor][t.y][t.x] = '.';
    ROUTE_LOG.push({ f: fi, x: t.x, y: t.y, ch: t.ch });
    s.x = t.x; s.y = t.y;
    const before = s.level;
    levelUp();
    console.log(`  击败 ${m.name} 损失 ${take} → HP ${s.hp} 经验 ${s.exp}${s.level > before ? ` 升到 Lv.${s.level}(ATK ${s.atk}/DEF ${s.def})` : ''}`);
    if (s.hp <= 0) { console.log('  ☠ 死亡'); return false; }
  }
  const cells = bfs();
  // 隐藏门层（2026-12-08）：主塔倒数第二层没有 u——打完碑魔后引擎 revealCore 才在
  // gate 落点生成窄梯。sim 与引擎同口径：碑魔已倒（地图上没有 U）且本层带 gate ⇒ 补 u。
  const fl0 = D.floors[s.floor];
  if (fl0 && fl0.hiddenGate && Array.isArray(fl0.gate)
    && !s.maps[s.floor].some((row) => row.includes('U'))) {
    const [gx, gy] = fl0.gate;
    if (s.maps[s.floor][gy][gx] !== 'u') s.maps[s.floor][gy][gx] = 'u';
    const c2 = bfs();
    if (c2.length) cells.push(...c2);
  }
  const hasUp = cells.some(([x, y]) => s.maps[s.floor][y][x] === 'u');
  const hasWin = cells.some(([x, y]) => s.maps[s.floor][y][x] === 'T');
  console.log(`  结束：HP ${s.hp}/${s.maxHp} ATK ${s.atk} DEF ${s.def} 金 ${s.gold} Lv.${s.level} keys=${JSON.stringify(s.keys)}`);
  if (hasWin) {
    // 闸门：判「通关」之前必须真的打过最终 Boss。
    // 曾经踩过坑——bfs 把「Boss 靠格挡能换命」当通路，于是没碰碑魔就判通关，
    // 难度读数全成了假的。这里硬断言，假通关直接非零退出。
    const fb = Object.keys(D.monsters).find((k) => D.monsters[k].finalBoss);
    const fbAlive = fb && s.maps[s.floor].some((row) => row.includes(fb));
    if (fbAlive) {
      console.log(`  ✗ 假通关：还没打 ${D.monsters[fb].name} 就判公主可达（bfs 把 Boss 当通路了）`);
      return 'fake-win';
    }
    console.log('  ✓ 到达公主，通关');
    return 'win';
  }
  // 锁芯（最后一层）是隐藏层：没有上楼也没有公主，清到底就是终点。
  // 不补这一条，越强的构筑越会被误判「卡住」——调数值时读到的是假阴性。
  // 主塔最后一层就是锁芯：没有上楼也没有公主，清到底即通关。
  // 层号不能写死（2026-11-29 四塔重排后锁芯从索引 12 挪到 45），按塔的末层判。
  const twEnd = D.towerOf(fi);
  if (twEnd.main && fi === twEnd.floors[twEnd.floors.length - 1]) {
    console.log('  ✓ 到塔心（锁芯），清完即通关');
    return 'win';
  }
  if (!hasUp) { console.log('  ✗ 到不了上楼'); return false; }
  return true;
}

function climb() {
  for (const id of TOWER_SEQ) {
    const t = D.towers.find((x) => x.id === id);
    startTower(t);
    console.log(`\n=== ${t.name}（${t.floors.length} 层）===`);
    for (let i = 0; i < t.floors.length; i++) {
      const fi = t.floors[i];
      s.floor = fi;
      const r = floorLoop(fi);
      if (r === 'fake-win') { console.log('\n✗ 假通关（未击败最终 Boss）'); process.exitCode = 1; return; }
      if (r === false) { console.log(`\n✗ 卡住（${t.name} 第 ${i + 1} 层）`); return; }
      if (r === 'win') { console.log('\n✓ 通关成功'); report(); return; }
      if (VOW === 'mercy') s.hp += Math.round(s.maxHp * D.vows.mercy.healPct);
      const ringPct = (hasRing('lamp') ? 0.05 : 0) + (hasRing('stair') ? 0.04 : 0);
      if (ringPct > 0) s.hp += Math.round(s.maxHp * ringPct);
      if (i + 1 >= t.floors.length) break;
      const next = s.maps[t.floors[i + 1]];
      outer: for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          if (next[y][x] === 'n') { s.x = x; s.y = y; break outer; }
        }
      }
    }
    if (!t.main) {
      s.flags.towersCleared.push(t.id);
      if (s.flags.marks.indexOf(t.mark.id) < 0) s.flags.marks.push(t.mark.id);
      console.log(`✓ ${t.name} 通关 · 塔印 ${t.mark.name}（攻 +${t.mark.atk} / 防 +${t.mark.def} / 上限 +${t.mark.maxHp}）`);
    }
  }
  console.log('\n✗ 未通关');
}

function report() {
  const pct = (s.hp / s.maxHp * 100).toFixed(1);
  // 磨损率 = 总承伤 / 最大生命。和「终局血量比」互补：
  // 血量比会被「小血池 + 末店灌满」刷高（guard 90.4% / nameless 92.5% 就是这么来的），
  // 磨损率则直接量「这条誓约一路被削了多少条命」，判难度更稳。
  const wear = (s.damageTaken / s.maxHp * 100).toFixed(0);
  console.log(`\n总承伤 ${s.damageTaken}，最终 HP ${s.hp}/${s.maxHp}（${pct}%），磨损率 ${wear}%，Lv.${s.level}，ATK ${s.atk}，DEF ${s.def}，金币剩余 ${s.gold}，击杀 ${s.flags.killCount || 0}`);
  // 难度看这个：打完最终 Boss 的真实血量（之后把余钱换药水只是收尾整理，不算战斗）
  if (s.lastBattle) {
    const lp = (s.lastBattle.hp / s.lastBattle.maxHp * 100).toFixed(1);
    console.log(`真实终局（打完碑魔）：${Math.round(s.lastBattle.hp)}/${s.lastBattle.maxHp}（${lp}%）← 难度基准`);
    // 战前血量与「这一战本身吃掉多少」一起报：两者读起来是两件事——
    // 战前低 = 前一段路太紧（或没补药），这一战贵 = Boss 本身太重。混成一个数必被误读。
    if (s.preBoss) {
      const pp = (s.preBoss.hp / s.preBoss.maxHp * 100).toFixed(1);
      const cost = ((s.preBoss.hp - s.lastBattle.hp) / s.preBoss.maxHp * 100).toFixed(1);
      console.log(`　　决战前 HP ${Math.round(s.preBoss.hp)}/${s.preBoss.maxHp}（${pp}%），碑魔本身吃掉 ${cost}% 上限`);
    }
  }
  console.log(`遗物：${USE_RELIC ? Object.keys(D.relics).filter((k) => s.flags['relic_' + k]).join(' ') || '无' : '（已关闭）'}`);
  const quillEmber = hasRing('quill') ? 2 + Math.min(4, Math.floor(s.gold / 100)) : 0;
  console.log(`锁环：${RINGS.length ? RINGS.map((k) => D.rings[k].name).join(' / ') : '无'}`
    + (hasRing('quill') ? `（剩 ${s.gold} 金 → 额外 ${quillEmber} 余烬）` : ''));
  // 打法模式标注：这三行读数只在开了对应开关时出现，默认基线一个字都不多
  if (TANGLE) console.log(TANGLE_SAFE
    ? '打法：--tangle=safe 只在缠完还剩四成血时才缠斗——模拟「怕死但想吃成长」的正常用法'
    : '打法：--tangle 每场都缠斗（多挨一轮换经验 ×' + TANGLE_EXP + '）——用来量缠斗的极限收益');
  if (SPREAD) console.log('打法：--spread 每层进门就架盾（摊平 ×0.85，额度一层一次）——用来和单场格挡对照');
}

function writeRoute() {
  const fs = require('fs');
  const path = require('path');
  const by = {};
  for (const r of ROUTE_LOG) (by[String(r.f)] = by[String(r.f)] || []).push([r.x, r.y]);
  const dir = path.dirname(ROUTE_OUT);
  if (dir && dir !== '.' && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(ROUTE_OUT, JSON.stringify(by), 'utf8');
  console.log(`\n路线已写出：${ROUTE_OUT}（${ROUTE_LOG.length} 场，覆盖 ${Object.keys(by).length} 层）`);
}

try { climb(); } finally { if (ROUTE_OUT) writeRoute(); }
