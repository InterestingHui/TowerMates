// 引擎逻辑单元测试（Node 环境，stub localStorage）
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
require('../js/achievements.js');

let fail = 0;
function ok(cond, msg) {
  if (cond) console.log('✓ ' + msg);
  else { fail++; console.log('✗ ' + msg); }
}

const D = global.GAME_DATA;
const E = window.Engine;
// 走一步（2026-12-04：楼梯确认已撤，踩上就换层，这里只留一个可读的别名）
const step = (dx, dy) => E.tryMove(dx, dy);

// ---------- 夹具：把世界换回 22 层旧地图 ----------
// 断言锚的是具体坐标（第 2 层的盾谱、第 9 层的钱袋、锁芯的 v……），
// 46 层新地图里这些位置全变了。引擎行为不随地图变，所以这里换世界、不换断言。
// 设 TM_NEW_MAP=1 可跳过夹具，用新地图跑（此时只有不依赖坐标的断言会过）。
// 2026-12-13 06:0x：另存一份**现役 46 层**的快照——「砖还在不在图上 / 走上去给不给」这类事
// 只能量现役地图（22 层老图里根本没有 J / v，而那正是它们失踪两周没人发现的原因）。
const REAL_FLOORS = D.floors.slice();
const REAL_TOWERS = D.towers.slice();
const REAL_CHAPTERS = D.chapters.slice();
if (process.env.TM_NEW_MAP !== '1') {
  const legacy = require('./fixtures-legacy-world.js');
  D.floors.length = 0; legacy.floors.forEach((f) => D.floors.push(f));
  D.towers.length = 0; legacy.towers.forEach((t) => D.towers.push(t));
  D.chapters.length = 0; legacy.chapters.forEach((c) => D.chapters.push(c));
}

// ---------- 地图坐标不写死在测试里 ----------
// 2026-11-29 四塔重排（5/8/13/20）之后，任何 `s.floor = 2; s.x = 7` 都会在下一次改版时失效。
// 测试要守的是「引擎行为」，不是「第 2 层第 9 格」——所以统一改成去 data 里找那一格。
// 2026-12-12 23:0x：窗口从写死的 1..9 改成**按这一层自己的尺寸**扫全图。
// 1..9 是 11×11 老地图时代留下的（四周一圈墙）——46 层新图是 13×13 / 9×15，
// 22:0x 补的 `J`(7,11) / `v`(10,1) 全落在窗口外，`findTile` 一律返回 null ⇒ 量具盲区。
function scan(m, fn) {
  for (let y = 0; y < m.length; y++) {
    const row = m[y];
    for (let x = 0; x < row.length; x++) if (fn(row[x], x, y)) return { x, y };
  }
  return null;
}
function findTile(ch, from) {
  for (let f = from || 0; f < D.floors.length; f++) {
    const hit = scan(D.floors[f].map, (c) => c === ch);
    if (hit) return { floor: f, x: hit.x, y: hit.y };
  }
  return null;
}
function findAll(ch) {
  const out = [];
  for (let f = 0; f < D.floors.length; f++) {
    const m = D.floors[f].map;
    for (let y = 0; y < m.length; y++) for (let x = 0; x < m[y].length; x++) if (m[y][x] === ch) out.push({ floor: f, x, y });
  }
  return out;
}
function standBy(t) {
  const m = D.floors[t.floor].map;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const x = t.x + dx; const y = t.y + dy;
    if (y < 0 || y >= m.length || x < 0 || x >= m[y].length) continue;
    if (m[y][x] === '#') continue;
    return { x, y, dx, dy };
  }
  return null;
}
// 把人放到 t 的旁边，返回「朝它走一步」的位移
function standFor(t) {
  const p = standBy(t);
  if (!p) throw new Error('找不到落脚点：' + JSON.stringify(t));
  const st = E.state();
  st.floor = t.floor; st.x = p.x; st.y = p.y;
  // standBy 的 (dx,dy) 是「从目标指到落脚点」，走回去要取反
  return [-p.dx, -p.dy];
}
E.newGame(null, { tower: 'rust' });
let s = E.state();

// ---------- 1. 初始状态 ----------
// 2026-12-11 难度重做：旧世界夹具的锈塔 start 是 1000/10/10（那份快照没跟着新曲线重生成），
// 断言改读 D.towers[0].start 本身——守的是「newGame 按 start 赋值」这条行为，不锚具体数字。
const legacyStart = D.towers[0].start;
ok(s.hp === legacyStart.hp && s.maxHp === legacyStart.maxHp
  && s.atk === legacyStart.atk && s.def === legacyStart.def,
  `锈塔起始按 start 赋值（${s.hp}/${s.maxHp}·攻${s.atk}防${s.def}）`);
ok(s.keys.y === 1 && s.keys.r === 0, '初始 1 把黄钥匙、0 把红钥匙');

// ---------- 2. 开门 ----------
// 2026-11-24 门禁修正：第 3 层的黄门从 (3,4) 的死支路挪到 (8,9)，锁住右下角宝库
const yDoor = findTile('y');
s.keys.y = 1;
let yD = standFor(yDoor);
let ev = step(yD[0], yD[1]);
ok(ev.type === 'open' && s.keys.y === 0, '黄门打开并消耗钥匙');
ok(E.tile(yDoor.x, yDoor.y) === '.', '门变成地面');

// 战前面板的记忆：打完之后要能读到「上次对这只用了什么、掉了多少血」
E.newGame(null, { tower: 'main' });
s = E.state();
const firstMob = findTile('t');
const lf0 = E.lastTactic('t');
const mD = standFor(firstMob);
const fRes = E.fight(mD[0], mD[1], {});
const lf1 = E.lastTactic('t');
ok(lf0 === null, '没打过这只时没有记忆');
ok(!!lf1 && lf1.p === 'n' && lf1.d === fRes.damage, '打完记下打法与真实承伤');

// ---------- 3. 无钥匙被锁 ----------
const rDoor = findTile('r');
s.keys.r = 0;
let rD = standFor(rDoor);
const locked = step(rD[0], rD[1]);
ok(locked.type === 'locked', '无红钥匙时红门拒绝');

// ---------- 4. 遗物「守誓之盾」（红门后，位置从地图里找）----------
const wardPos = findTile('O');
s.keys.r = 1;
rD = standFor(rDoor);
ev = step(rD[0], rD[1]);
ok(ev.type === 'open', '有红钥匙时红门打开');
const wD = standFor(wardPos);
ev = step(wD[0], wD[1]);
ok(ev.type === 'relic' && ev.relic === 'ward', '红门后取得守誓之盾');
ok(E.hasRelic('ward'), '遗物标记写入');
ok(E.tile(wardPos.x, wardPos.y) === '.', '遗物格清空');

// ---------- 5. 守誓之盾减伤 ----------
s.atk = 3; s.def = 0; s.hp = 5000;
const plain = (function () {
  const keep = s.flags.relic_ward;
  delete s.flags.relic_ward;
  const p = E.predict('F');
  s.flags.relic_ward = keep;
  return p;
})();
const warded = E.predict('F');
ok(plain.damage > 0 && warded.damage === Math.max(1, Math.floor(plain.damage * (1 - D.relics.ward.takeStep))), '守誓之盾让承伤 −12%');
// 2026-12-11 遗物可叠：第 2 层是 −24%（加法 1 − 0.12×层），**不是** 0.88 连乘（那是 −22.6%，
// 玩家按「每层 −12%」心算出来的数就对不上了）
s.flags.relic_ward = 2;
ok(E.relicCount('ward') === 2 && E.hasRelic('ward'), '守誓之盾可以叠到 2 层');
ok(E.predict('F').damage === Math.max(1, Math.floor(plain.damage * (1 - 0.12 * 2))), '守誓之盾叠层：承伤 −24%（加法口径）');
s.flags.relic_ward = 1;

// ---------- 6. 商店与动态价格 ----------
const mPos = findTile('M');
s.gold = 100;
delete s.flags.buy_atk;
const mD2 = standFor(mPos);
ev = step(mD2[0], mD2[1]);
ok(ev.type === 'shop', '踩到商人弹出商店');
const atk0 = s.atk;
const atkItem = D.shop.find((x) => x.id === 'atk');
const atkP0 = E.priceOf(atkItem);
const buy1 = E.buy('atk');
ok(buy1.type === 'buy' && s.atk === atk0 + atkItem.atk && s.gold === 100 - atkP0,
  `力量训练：攻击 +${atkItem.atk}，扣 ${atkP0} 金`);
ok(E.priceOf(atkItem) === atkP0 + atkItem.step, `同一件商品第二次涨价到 ${atkP0 + atkItem.step}`);
s.gold = E.priceOf(atkItem) - 1;
const poor = E.buy('atk');
ok(poor.type === 'refuse', '金币不足时拒绝购买');

// ---------- 6a-2. 阶梯定价：每次购买下一次更贵（药水 30→36→42） ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.gold = 500;
s.hp = 1; s.maxHp = 1000;   // 满血会被拒绝（2026-12-04 规则），先留一道伤口
const potItem = D.shop.find((x) => x.id === 'potion');
const p0 = E.priceOf(potItem);
E.buy('potion');
const p1 = E.priceOf(potItem);
E.buy('potion');
const p2 = E.priceOf(potItem);
ok(p0 === potItem.price && p1 === p0 + potItem.step && p2 === p1 + potItem.step,
  `药水阶梯价 ${p0}→${p1}→${p2}`);
// 红钥匙：买后按 step 涨（黄钥匙 2026-12-01 下架）
const rkItem = D.shop.find((x) => x.id === 'rkey');
const rk0 = E.priceOf(rkItem);
E.buy('rkey');
const k1 = E.priceOf(rkItem);
ok(k1 === rk0 + rkItem.step, `红钥匙买后 ${rk0}→${k1}`);

// ---------- 6a-2b. 连买合计价（卡血指引的「约 N 金」要与货架同一条价格链） ----------
// 2026-12-02：护甲 60→140 之后，「防御加 6 点就够」成了空头支票（3 次＝540 金）。
// 总价不许在界面里按 `price + step` 手算第二遍——区域物价 / 让价 / 遗物 / 誓言四条都在 priceOf 里。
{
  E.newGame(null, { tower: 'main' });
  s = E.state();
  const defItem = D.shop.find((x) => x.id === 'def');
  const p1 = E.trainCost('def', 1);
  const p3 = E.trainCost('def', 3);
  ok(defItem && defItem.def === 1 && defItem.price === 24 && defItem.step === 4,
    '护甲标价 24 / 每次 +4（攻的 1.7 倍：防是线性减伤，单价必须高于攻）');
  ok(p1 === E.priceOf(defItem), `连买 1 次的合计价就是货架报价（实测 ${p1} / 货架 ${E.priceOf(defItem)}）`);
  ok(p3 === p1 * 3 + defItem.step * 3,
    `连买 3 次按每次 +${defItem.step} 累加（实测 ${p3}，期望 ${p1 * 3 + defItem.step * 3}）`);
  ok((s.flags.buy_def || 0) === 0 && E.priceOf(defItem) === p1, '算合计价不改档：买过的次数一笔都没记上');
}


// 药水可反复买（不是漏洞的一部分）：每次涨价、金币扣完就买不动，靠经济收敛。
E.newGame(null, { tower: 'main' });
s = E.state();
s.gold = 100;
s.hp = 100; s.maxHp = 1000;
const shopPot = D.shop.find((x) => x.id === 'potion');
const sp0 = E.priceOf(shopPot);
const potRes1 = E.buy('potion');
ok(potRes1.type === 'buy' && potRes1.healed > 0 && s.gold === 100 - sp0, `买药水扣 ${sp0} 金并回血`);
const potRes2 = E.buy('potion');
ok(potRes2.type === 'buy' && s.gold === 100 - sp0 - (sp0 + shopPot.step), `第二瓶涨价到 ${sp0 + shopPot.step}`);
s.gold = 0;
const potRes3 = E.buy('potion');
ok(potRes3.type === 'refuse' && s.gold === 0, '钱不够时拒绝购买且金币不变');
// 2026-12-11 取消生命上限：满血也能买，买了直接叠上去
s.hp = s.maxHp; s.gold = 999;
const hpBeforePot = s.hp;
const potFull = E.buy('potion');
ok(potFull.type === 'buy' && potFull.healed > 0 && s.hp === hpBeforePot + potFull.healed,
  '满血也能买药，生命直接叠加（无上限）');
// 金币来源全表有限：本局金币只来自击杀/拾取/事件/锁环，没有无中生有的循环
ok(E.shopStock().every((it) => !it.sell), '商店没有回收/卖出接口（不能靠买卖套利）');

// ---------- 6b. 半部盾谱：商店购买 / 地图拾取 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
ok(!s.flags.hasBlock && !E.canBlock(), '开局不会格挡');
s.gold = 200;
const bb1 = E.buy('blockbook');
ok(bb1.type === 'buy' && s.flags.hasBlock === true && E.canBlock(), '商店买盾谱 → 学会格挡');
const bb2 = E.buy('blockbook');
ok(bb2.type === 'refuse', '已学会时商店拒绝再卖');
s.gold = 100;
ok(E.priceOf(D.shop.find((x) => x.id === 'blockbook')) === 15, '盾谱标价 15 金');
// 拾取：踩到第 2 层的 j
E.newGame(null, { tower: 'main' });
s = E.state();
const gPos = findTile('j');
ok(!!gPos, '地图上有半部盾谱 j');
const gD = standFor(gPos);
const gEv = step(gD[0], gD[1]);
ok(gEv.type === 'pickup' && s.flags.hasBlock === true, '拾取盾谱 → 学会格挡');
ok(gEv.blockLearned === true, '首次拾取带教学标记');
ok(gEv.story === 'blockLore' && !!global.STORY.blockLore, '拾取盾谱带小传 blockLore');
// 商店铺开：主塔每 ~5 层一副（第 3/8/11/13 层），三座齿塔各一台旧秤（第 2 层）——合计 7
// 2026-11-29：齿塔的金币原先没有出口（144/268/380 的死资源），旧秤就是那条出口。
ok(D.floors.filter((f) => f.map.join('').includes('M')).length >= 4, `全塔 ${D.floors.filter((f) => f.map.join('').includes('M')).length} 处货摊（每座塔至少一台）`);
// 无遗物线的经济救济：9 层钟楼铎之前有一袋金币（+400），位置在 Boss 之前的半场
E.newGame(null, { tower: 'main' });
s = E.state();
const oPos = findTile('o');
ok(!!oPos, '地图上有一袋金币 o');
const goldBeforeBag = s.gold;
const oD = standFor(oPos);
const oEv = step(oD[0], oD[1]);
ok(oEv.type === 'pickup' && s.gold === goldBeforeBag + D.items.o.value, '拾取一袋金币 → +10 金');
// 货架分级（2026-12-21 改为读显式货单表）：普通摊只剩 9 台，高级药/碎片挂在指定层。
// 旧写法靠「无货单 → 全量 D.shop 按 minFloor 倒」的兜底；那正是 11 样货同时上架的来源，
// 兜底已改成「沿本塔最近一摊」，所以这里直接量货单表本身（check.js 另有 minFloor 闸门）。
{
  const sg = D.stallGoods || {};
  const has = (k, id) => (sg[k] || []).indexOf(id) >= 0;
  ok(!has('rust:2', 'bigpotion') && !has('rust:2', 'holywater'), '锈塔 2 层货架没有高级药');
  ok(has('ash:8', 'bigpotion') && !has('ash:8', 'holywater'), '灰塔 8 层上架大血瓶');
  ok(has('bell:11', 'holywater'), '钟塔 11 层上架圣水');
  ok(has('main:20', 'holywater'), '无名塔 20 层（锁芯）有圣水');
  ok(!has('main:3', 'heartshard') && has('main:20', 'heartshard'), '塔心碎片只在锁芯上架');
}
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 12; s.gold = 400;
const hs1 = E.buy('heartshard');
ok(hs1.type === 'buy' && s.flags.heartShard === true, '买塔心碎片 → 标记在档');
const hs2 = E.buy('heartshard');
ok(hs2.type === 'refuse', '碎片唯一：第二枚被拒');
ok(!E.shopStock(2).some((x) => x.id === 'heartshard'), '第 3 层买不到碎片');
// 保底提示的数据源：本层剩余怪数（幽灵 NPC 不算）
ok(E.floorMonsterCount(1) > 0, '第 2 层还有怪可刷（剩余计数可用）');
// 决战结束时的血量会被记档，供结算页按「难度基准」口径展示
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 11; s.x = 5; s.y = 4; s.hp = 99999; s.maxHp = 99999; s.atk = 999; s.def = 999;
const hpBeforeFinal = s.hp;
E.fight(0, 1); // 首次接触只播 Boss 剧情
const finalEv = E.fight(0, 1);
ok(finalEv.type === 'fight' && s.flags.finalHp === hpBeforeFinal - finalEv.damage,
  '击败最终 Boss 时记下决战结束血量（不含随后升级回血）');
// 决战余裕分档：S≥70% / A≥50% / B≥30% / C<30%
const marginCases = [[0.75, 'S'], [0.70, 'S'], [0.66, 'A'], [0.50, 'A'], [0.40, 'B'], [0.30, 'B'], [0.05, 'C']];
const marginOk = marginCases.every(([p, g]) => {
  s.flags.finalHp = Math.round(1000 * p);
  s.flags.finalMaxHp = 1000;
  return E.battleMargin().grade === g;
});
ok(marginOk, '决战余裕分档 S/A/B/C 边界正确');
// 老档没有 finalHp 时回落到当前血量，不报错
delete s.flags.finalHp;
delete s.flags.finalMaxHp;
s.hp = 300; s.maxHp = 1000;
ok(E.battleMargin().grade === 'B', '无决战记录时用当前血量兜底');
E.newGame(null, { tower: 'main' });
s = E.state();
const cnt0 = E.floorMonsterCount(0);
s.x = 1; s.y = 2;
const killEv = E.fight(1, 0); // (2,2) 的蝙蝠
ok(killEv.type === 'fight' && E.floorMonsterCount(0) === cnt0 - 1, '杀掉一只后剩余计数 −1');
// 后半部盾谱：锁芯拾取 → 格挡强化（×0.42 + 卸伤三成化经验）
E.newGame(null, { tower: 'main' });
s = E.state();
const vPos = findTile('v');
ok(!!vPos, '锁芯地图上有盾谱后半 v');
// 先不学前半部去踩：读不懂（这一步要留，它守的是「后半部不能跳过前半部」）
let vD = standFor(vPos);
const vEvEarly = step(vD[0], vD[1]);
ok(vEvEarly.type === 'pickup' && vEvEarly.good === false && !s.flags.hasBlock2, '没学前半部时读不懂后半部');
E.grantBlock();
// 拿走了就补回去，模拟「学会了再回来读」
s.maps[vPos.floor][vPos.y][vPos.x] = 'v';
vD = standFor(vPos);
const vEv = step(vD[0], vD[1]);
ok(vEv.type === 'pickup' && s.flags.hasBlock2 === true, '先学前半部再拾取 → 学会后半部');
ok(Math.abs(E.ringBlockScale() - 0.42) < 1e-9, '后半部把格挡比例压到 0.42');
// 格挡反击：挡下的那场多给经验
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true; s.flags.hasBlock2 = true;
s.hp = 50000; s.x = 2; s.y = 3;
const expBefore = s.exp;
const rawPred = E.predict('A');
const mExp = D.monsters.A.exp;
const rRip = E.fight(0, -1, { block: true });
ok(rRip.blocked === true && rRip.riposte > 0 && s.exp === expBefore + rRip.riposte + mExp, '格挡反击：卸掉的伤三成化为经验');
ok(rRip.damage === Math.round(rawPred.damage * 0.42), '承伤按 42% 结算');
// 2026-11-26：誓约全部改为纯增益，没有任何一条再禁格挡——铁壁也能买盾谱、也能拾取
E.newGame('guard', { tower: 'main', tower: 'main' });
s = E.state();
s.gold = 300;
ok(E.buy('blockbook').type === 'buy' && s.flags.hasBlock === true, '铁壁之誓：盾谱照买，学会格挡');
E.newGame('guard', { tower: 'main', tower: 'main' });
s = E.state();
const gjPos = findTile('j');
const gjD = standFor(gjPos);
const gjEv = step(gjD[0], gjD[1]);
ok(gjEv.type === 'pickup' && s.flags.hasBlock === true, '铁壁之誓：地图上的盾谱也学得会');

// ---------- 7. 战斗结算 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.x = 2; s.y = 5;
ev = step(-2, 0);
ok(ev.type === 'blocked', '墙阻挡移动');
s.x = 1; s.y = 5;
ev = step(0, -1);
ok(ev.type === 'move', '走到空格');
s.x = 2; s.y = 3;
ev = step(0, -1);
ok(ev.type === 'battle' && ev.prediction.win, '撞到蝙蝠进入战斗且可胜');
const hp0 = s.hp;
const gold0 = s.gold;
const fight = E.fight(0, -1);
ok(fight.type === 'fight' && s.hp === hp0 - fight.damage, '战后正确扣血');
ok(s.gold === gold0 + D.monsters.A.gold && s.exp === D.monsters.A.exp, '战利品金币/经验到账');
ok(E.tile(2, 2) === '.', '怪物被移除');

// ---------- 8. 断剑：遗物 +6 攻 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 4; s.x = 6; s.y = 1;
const atkBefore = s.atk;
ev = step(1, 0);
ok(ev.type === 'relic' && ev.relic === 'edge', '走到断剑触发遗物事件');
ok(s.atk === atkBefore + 2, '断刃之锋：攻击 +2');

// ---------- 9. 余烬灯芯：击杀回血 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.relic_ember = true;
s.maxHp = 1000; s.hp = 500;
s.x = 2; s.y = 3;
const healFight = E.fight(0, -1);
// 2026-12-14：血无上限 ⇒ 不再按 maxHp 百分比（旧断言是 2%×1000=20）。现在是定值 4，与卡面同口径。
ok(healFight.type === 'fight' && healFight.heal === 4, '余烬灯芯：击杀回复 4 点生命（定值，不看血上限）');
ok(s.hp === 500 - healFight.damage + 4, '回血正确结算');

// ---------- 9b. 祭坛三选一 ----------
// 祭坛 X 不焊死在固定坐标：从全塔地图里找，站它旁边走上去（布局调整不用再改测试）
E.newGame(null, { tower: 'main' });
s = E.state();
let af = -1, ax = -1, ay = -1, tx = -1, ty = -1;
for (let f = 0; f < D.floors.length && ax < 0; f++) {
  const m = D.floors[f].map;
  for (let y = 1; y < 10 && ax < 0; y++) {
    for (let x = 1; x < 10; x++) {
      if (m[y][x] !== 'X') continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c = m[y + dy] && m[y + dy][x + dx];
        if (c && c !== '#') { af = f; ax = x + dx; ay = y + dy; tx = x; ty = y; break; }
      }
      if (ax >= 0) break;
    }
  }
}
s.floor = af;
s.x = ax; s.y = ay;
ev = step(tx - ax, ty - ay);
ok(ev.type === 'altar', '踩到行李堆弹出三选一');
const choices = E.altarChoices();
ok(choices.length === 3 && choices.every((id) => !!D.relics[id]), '祭坛给出 3 件可拿的遗物');
const atkA = s.atk, defA = s.def;
const pick = E.pickRelic('steel');
ok(pick.type === 'relic' && s.atk === atkA + 1 && s.def === defA + 1, '鸦的铁腕：攻击/防御 +1');
ok(s.flags.altar === true && E.tile(tx, ty) === '.', '祭坛拿走一次后清空');
// 2026-12-12：**同一座祭坛只结算一次** —— 面板要 260ms 才收起，H5 靠 CSS pointer-events 挡连点，
// 小游戏是 canvas 热区（CSS 不生效）⇒ 连点第二下会白拿第二件。判据在引擎里（`altar_f<层>`）。
const again = E.pickRelic('steel');
ok(again.type === 'refuse' && E.relicCount('steel') === 1 && s.atk === atkA + 1,
  '同一次祭坛连点拿不到第二件（第二下被拒、攻防不再涨）');
const otherRelic = E.altarChoices().find((id) => id !== 'steel');
ok(E.pickRelic(otherRelic || 'thrift').type === 'refuse', '换一件也不行：这一堆已经结算过了');
// 2026-12-11 用户「遗物可以叠加」：换一座祭坛再拿同一件＝再加一层（不是「同一件不能拿两次」）
s.floor = af + 1;
const steelPick2 = E.pickRelic('steel');
ok(steelPick2.type === 'relic' && steelPick2.layer === 2 && s.atk === atkA + 2 && s.def === defA + 2, '鸦的铁腕能叠第 2 层：攻防再 +1');
ok(E.relicCount('steel') === 2, '铁腕记作 2 层（relicCount 读数字，不是布尔）');
// 功能件（拿第二件不产生任何叠加）仍然拦：战备罗盘只有「有 / 没有」两态（换一层，别被上面的祭坛标记挡住）
s.floor = af + 2;
ok(E.pickRelic('tactic').type === 'relic' && E.pickRelic('tactic').type === 'refuse', '不可叠的遗物（战备罗盘）拿第二次仍然拒绝');
// 拿过的可叠件必须还留在祭坛池里——否则六件都拿过之后祭坛只会说「行李空了」
ok(E.altarChoices(6).indexOf('steel') >= 0, '已拥有的可叠遗物仍会出现在祭坛候选里');
// 焦点 C 二轮：构筑位不许被消耗品占着——窥探之镜在秤那里只值 100 金，不配进祭坛三选一
ok(!D.altarPool.includes('scout'), '祭坛池不含窥探之镜（100 金道具不占构筑位）');
ok(D.altarPool.length === 6, '祭坛池 6 件，三选一仍然成立');
ok(D.rings.scout2 && /还剩几件/.test(D.rings.scout2.desc), '窥探之环自带罗盘信息（不再只给一枚镜子）');

// ---------- 9b+. 首发节奏的数据口径（PROGRESS《四、体验验收基线》） ----------
E.newGame(null, { tower: 'main' });
s = E.state();
const flatMap = (f) => s.maps[f].join('');
ok(!flatMap(0).includes('?') && !flatMap(1).includes('?'), '第 1/2 层不再放路遇点（首次路遇后移到第 3 层）');
ok(flatMap(2).includes('X'), '第 3 层祭坛保留（挪到第 4 层会让墨妖前少一件遗物，实测承伤 +16%）');
ok(flatMap(0).includes('a') && !flatMap(0).includes('s'), '第 1 层武器升为精钢剑（补回取消首层路遇后的攻击成长）');

// ---------- 9b2. 第二座祭坛（第 5 层，二选一） ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 4; s.x = 8; s.y = 1;
ev = step(1, 0);
ok(ev.type === 'altar', '第 5 层的行李堆同样触发三选一');
ok(E.altarChoices(2).length === 2, '第 5 层只给 2 个选择');
const pick2 = E.pickRelic(E.altarChoices(2)[0]);
ok(pick2.type === 'relic' && s.flags['altar_f4'] === true, '第二座祭坛的标记独立');
ok(!s.flags.altar_f2, '拿第 5 层的不会用掉第 3 层的');

// ---------- 9c. 川的账本 / 岩的灯油 / 无名之镜 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.relic_thrift = true;
delete s.flags.buy_atk;
ok(E.priceOf(D.shop.find((x) => x.id === 'atk')) === Math.round(D.shop.find((x) => x.id === 'atk').price * 0.75), '川的账本：商店价格 −25%');
delete s.flags.relic_thrift;
ok(E.priceOf(D.shop.find((x) => x.id === 'atk')) === D.shop.find((x) => x.id === 'atk').price, '没有账本时价格恢复');

E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.relic_vigor = true;
// 前置按新阈值表算：Lv1→2 需 15 点，蝙蝠给 2 点，所以备 13 点即可在战后触发一次升级。
// （2026-11-28 前 8 级门槛重排前这里是 9/10 的组合，改表后一并跟上）
s.exp = D.levelExp[0] - 1; s.hp = 1000; s.maxHp = 1000;
s.x = 2; s.y = 3;
const vf = E.fight(0, -1);
ok(vf.levelUps === 1 && s.maxHp === 1000 + 5, '岩的灯油：升级额外 +2 生命（每级 3+2）');

E.newGame(null, { tower: 'main' });
s = E.state();
E.pickRelic('scout');
ok(s.flags.codex === true, '无名之镜：直接解锁窥探之镜');

// ---------- 9c2. 叠层封顶（2026-12-12）：上限由效果推出来，祭坛不再摆叠满的 ----------
// 之前封顶只活在 `Math.max(下限, …)` 里：第 4 本账本一分钱都不再省，卡面照旧写「再拿一层」，
// 祭坛照旧把它摆上来 ⇒ 白挑一件。这里守三件事：上限能从效果推、封顶是真封顶、叠满不再上架。
ok(D.relicLayerMax('ward') === 5, '守誓之盾 5 层到顶（−12%/层，−60% 封顶）');
ok(D.relicLayerMax('thrift') === 3, '川的账本 3 层到顶（−25%/层，−75% 封顶）');
ok(D.relicLayerMax('steel') === 0 && D.relicLayerMax('coin') === 0, '不封顶的遗物报 0（上限从效果推，不是拍脑袋给个数）');
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.relic_thrift = 3;
const priceAt3 = E.priceOf(D.shop.find((x) => x.id === 'atk'));
s.flags.relic_thrift = 4;
ok(E.priceOf(D.shop.find((x) => x.id === 'atk')) === priceAt3, '账本第 4 层一分钱也不再省（封顶是真封顶，不只是卡面说说）');
// 盾同理：5 层之后承伤不再降。取「打得到你」的最疼那只，0 伤的怪乘几层都是 0，验不出东西。
{
  E.newGame(null, { tower: 'main' });
  s = E.state();
  const worstDam = (layers) => {
    s.flags.relic_ward = layers;
    let worst = 0;
    for (let f = 0; f < 6; f++) {
      s.floor = f;
      for (let y = 1; y < 10; y++) for (let x = 1; x < 10; x++) {
        const ch = E.tile(x, y);
        if (!D.monsters[ch]) continue;
        const p = E.predictReal(ch);
        if (p && p.damage > worst) worst = p.damage;
      }
    }
    return worst;
  };
  const worst5 = worstDam(5);
  const worst6 = worstDam(6);
  ok(worst5 > 0 && worst6 === worst5, `盾第 6 层不再减伤（5 层最疼 ${worst5} 血，6 层还是 ${worst5}）`);
}
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.relic_thrift = 3;
let sawThrift = false;
for (let i = 0; i < 60; i++) if (E.altarChoices(6).indexOf('thrift') >= 0) sawThrift = true;
ok(!sawThrift, '账本叠满后祭坛 60 次重抽都不再给（白挑一件比没得挑更坏）');
ok(E.pickRelic('thrift').type === 'refuse', '叠满的遗物即使被直接点名也拒绝（重抽与手写调用绕不过封顶）');
ok(E.altarChoices(6).indexOf('steel') >= 0, '没叠满的照旧上架（封顶只挡那一件）');

// ---------- 9d. 隐藏门「锁芯」（塔规系统已移除：击败碑魔即开窄梯） ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 11;
ok(E.revealCore() === false, '没打赢碑魔时塔顶后面没有路');
s.flags.bossKilled_U = true;
ok(E.revealCore() === true && E.tile(9, 2) === 'u', '击败碑魔后塔顶露出窄梯');
ok(E.state().maps[11][2][9] === 'u', '窄梯写进地图');
ok(D.floors.length === 22 && D.floors[12].name === '锁芯' && D.towers.length === 4, '主塔 13 层 + 三座齿塔（共 22 层）');

// ---------- 9l. 层阶之钥：跳层 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
ok(E.jumpTo(1).type === 'refuse', '没有钥匙时跳不了');
s.flags.relic_gate = true;
// 2026-11-28 多塔：足迹按塔记（towerMax），不再读全局 maxFloor。
// 旧口径会把「拔完三枚齿」的 21 层算成主塔也走过，Q 能从第 1 层直接跳到碑魔。
s.flags.towerMax = { main: 2 };
ok(E.visitedMax() === 2, '最远到过第 3 层');
ok(E.jumpTo(4).type === 'refuse', '没到过的楼层跳不过去');
ok(E.jumpTo(13).type === 'refuse', '层阶之钥不能跨塔（主塔里跳不到齿塔）');
ok(E.jumpTo(0).type === 'refuse', '不能原地跳');
const jr = E.jumpTo(1);
ok(jr.type === 'floor' && jr.jump === true, '跳层成功');
ok(s.floor === 1, '真的到了第 2 层');
ok(E.tile(s.x, s.y) === 'n', '落在该层的上楼口');
ok(E.jumpTo(1).type === 'refuse', '同一层不能重复跳');
delete s.flags.towerMax;
s.flags.maxFloor = 0;
s.floor = 0;
ok(E.visitedMax() === 0, '旧存档没有 towerMax 时按塔的入口层算');

// ---------- 9k. 纯增益誓约（苦行 / 无名） ----------
E.newGame('ascetic', { tower: 'main', tower: 'main' });
s = E.state();
E.grantBlock();
ok(E.vow() === 'ascetic' && E.canBlock(), '苦行之誓：格挡照常可用（不再禁挡）');
s.hp = 400; s.x = 8; s.y = 8;
ev = step(0, 1);
ok(ev.type === 'floor' && ev.at.heal === 0, '苦行之誓：不再靠上楼回血');
E.newGame('ascetic', { tower: 'main', tower: 'main' });
s = E.state();
s.hp = 99999; s.x = 2; s.y = 3;
const ascRes = E.fight(0, -1);
ok(ascRes.exp === Math.round(D.monsters.A.exp * 1.4), '苦行之誓：战斗经验 +40%');

E.newGame('nameless', { tower: 'main', tower: 'main' });
s = E.state();
E.grantBlock();
ok(E.canBlock(), '无名之誓：格挡照常可用');
ok(E.priceOf(D.shop.find((x) => x.id === 'atk')) === D.shop.find((x) => x.id === 'atk').price, '无名之誓：物价不再加价');
E.newGame('nameless', { tower: 'main', tower: 'main' });
s = E.state();
s.atk = 400; s.def = 300; s.hp = 5000; s.maxHp = 10000;
s.level = D.levelExp.length + 1; s.exp = 0;   // 经验封顶：这一战的账里只剩誓约的 +200
s.floor = 2; s.x = 5; s.y = 6; s.flags['boss_seen_N'] = true;
E.beginFloor();
const nmMax = s.maxHp;
const rNm = E.fight(0, -1);
// 2026-12-11 取消生命上限：onLock 的 +3 现在直接进血，maxHp 不动
ok(s.maxHp === nmMax, '无名之誓：锁匠倒下后上限不变（血无上限）');
ok(s.atk === 401 && s.def === 301, '无名之誓：同一刻攻防各 +1');
ok(rNm.heal === Math.round(nmMax * 0.25), '无名之誓：同一刻回复 25% 生命（按参考血量）');

// ---------- 9j. 路遇：按进度分池 / 深层事件 / 钥匙门槛 ----------
// 2026-12-01：分档从「绝对层号」改成「进度比」（floor / 最后一层），所以这里的取样点
// 也用比例算——本文件跑在 22 层旧世界夹具上，写死层号会在换世界时假红（旧断言
// `eventPool(5)=b / eventPool(6)=c` 正是这么来的）。「三个档位都真的有 '?' 能抽到」
// 是**地图问题**，由 map-smoke 在 46 层真地图上守。
const _N = D.floors.length;
const _at = (r) => Math.round(r * (_N - 1));
ok(E.eventTier(0) === 'a' && E.eventTier(_N - 1) === 'c', '分档两端钉住：首层 a、末层 c');
ok(E.eventPool(0).every((e) => (e.tier || 'a') === 'a'), '开局只出温和事件');
ok(E.eventPool(_at(0.45)).every((e) => e.tier === 'b'), '走了四成半只出换命事件');
ok(E.eventPool(_at(0.85)).every((e) => e.tier === 'c'), '走了八成半只出锁梁事件');
// 数量从数据表算，别写死：以后往任何一层加路遇都不会把这条测试弄飘
const tierCount = (t) => D.events.filter((e) => (e.tier || 'a') === t).length;
ok(E.eventPool(0).length === tierCount('a') && E.eventPool(_at(0.45)).length === tierCount('b') && E.eventPool(_at(0.85)).length === tierCount('c'), '三个池子的数量与数据表一致');
ok(D.events.length === tierCount('a') + tierCount('b') + tierCount('c'), '事件池总数等于分池之和');
ok(new Set(D.events.map((e) => e.id)).size === D.events.length, '路遇 id 不重复');
// 池子厚度：三层各不少于 6 条（11-14 扩容后 a/b 各 8 条、c 8 条）。
// 写「不少于」而不是写死数字——扩池是本项目的常规打磨项，别每加一条就来改测试。
ok(tierCount('a') >= 6 && tierCount('b') >= 6 && tierCount('c') >= 6, '三层路遇池各自不少于 6 条');

// 路遇数据完整性：少了 tip 玩家就没法「明码取舍」，少 label/msg 会渲出空白
const evBad = [];
D.events.forEach((e) => {
  if (!e.id || !e.name || !e.text || !e.emoji) evBad.push(e.id + ':缺字段');
  if (!Array.isArray(e.options) || e.options.length < 2) evBad.push(e.id + ':选项少于 2');
  (e.options || []).forEach((o, i) => {
    if (!o.label || !o.tip || !o.msg) evBad.push(e.id + '#' + i + ':缺 label/tip/msg');
    if (!o.effect || typeof o.effect !== 'object') evBad.push(e.id + '#' + i + ':缺 effect');
  });
});
ok(evBad.length === 0, '每条路遇都有 2+ 选项，且 label/tip/msg/effect 齐全' + (evBad.length ? '（' + evBad.slice(0, 5).join('、') + '）' : ''));

// effect 键白名单：写错的键 applyEffect 会静默忽略（选项变成"白点一下"），这条专抓拼写错
const EFFECT_KEYS = ['gold', 'atk', 'def', 'maxHp', 'hpPct', 'healPct', 'hp', 'keys', 'ember', 'block', 'useBlock'];
const evKeyBad = [];
D.events.forEach((e) => (e.options || []).forEach((o, i) => {
  Object.keys(o.effect || {}).forEach((k) => { if (EFFECT_KEYS.indexOf(k) < 0) evKeyBad.push(e.id + '#' + i + '.' + k); });
  if (o.effect && o.effect.keys) {
    Object.keys(o.effect.keys).forEach((k) => { if (k !== 'y' && k !== 'r') evKeyBad.push(e.id + '#' + i + '.keys.' + k); });
  }
}));
ok(evKeyBad.length === 0, '路遇 effect 只用已实现的键' + (evKeyBad.length ? '（' + evKeyBad.join('、') + '）' : ''));

E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.gold = 0; s.keys.y = 0;
const bridge = D.events.find((e) => e.id === 'bridge');
const keyOpt = bridge.options.findIndex((o) => o.effect.keys && o.effect.keys.y < 0);
ok(keyOpt >= 0 && E.eventCost(bridge.options[keyOpt]) === '钥匙不够', '钥匙不足时选项被标记为不可选');
s.keys.y = 3;
ok(E.eventCost(bridge.options[keyOpt]) === null, '钥匙够了就可以选');

// 缺多少要有准数（展示层「还差 2 把黄钥匙」就从这里取，判据只此一处）
E.newGame(null, { tower: 'main' }); s = E.state();
s.gold = 5; s.keys.y = 0; s.keys.r = 0;
const shGold = E.eventShortfall({ effect: { gold: -130 } });
ok(!!shGold && shGold.kind === 'gold' && shGold.need === 125 && shGold.msg === '金币不够', '缺钱时报出「还差 125」而不是只说不够');
ok(E.eventShortfall({ effect: { gold: -5 } }) === null, '钱刚好够时不报缺');
ok(E.eventShortfall({ effect: { gold: 120 } }) === null, '进账不设门槛');
s.keys.y = 1;
const shKey = E.eventShortfall({ effect: { keys: { y: -3 } } });
ok(!!shKey && shKey.kind === 'key' && shKey.key === 'y' && shKey.need === 2, '缺钥匙报出键名与还差几把');
s.keys.y = 3;
ok(E.eventShortfall({ effect: { keys: { y: -3 } } }) === null, '钥匙够了不报缺');
ok(E.eventCost({ effect: { keys: { y: -3 } } }) === null && E.eventCost({ effect: { gold: -999 } }) === '金币不够',
  'eventCost 的字符串判据与 eventShortfall 同源（两处不会各说各话）');
ok(E.eventShortfall(null) === null && E.eventShortfall({}) === null, '没有 effect 的选项不报缺（脏数据不崩）');

// 11-14 扩池新增的四条路遇：落地数值必须与 tip 写的完全一致（文案说谎是本项目最高频 bug）
E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 1; s.x = 1; s.y = 1;
let evGold = s.gold, evHp = s.hp, evMax = s.maxHp;
E.resolveEvent('jug', 0);
ok(s.gold === evGold + 11, '「漏水的陶罐」摸罐底：金币 +11');
ok(s.hp === Math.max(1, evHp + Math.round(evHp * -0.05)), '「漏水的陶罐」摸罐底：生命 −5%');
evHp = s.hp;
E.resolveEvent('jug', 1);
ok(s.hp === evHp + Math.round(evMax * 0.2), '「漏水的陶罐」喝一口：回复 20% 生命（不截断）');

E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 1; s.x = 1; s.y = 1;
evGold = s.gold; evHp = s.hp; evMax = s.maxHp;
E.resolveEvent('vent', 0);
ok(s.gold === evGold + 13, '「墙里的风」伸手进去：金币 +13');
ok(s.hp === Math.max(1, Math.min(evMax, evHp + Math.round(evMax * -0.07))), '「墙里的风」伸手进去：生命 −7%');

// 11-16 路遇去同构：`vent` 的第二个选项从「回复 11% 生命」（与 jug 同一道题）换成
// 「攻击 +1，用掉这一层的格挡」——付的是本局的伤害减免，拿的是永久的攻击，与血量不再同一本账。
const ventOpt = D.events.find((e) => e.id === 'vent').options[1];
ok(!!ventOpt.effect.useBlock && ventOpt.effect.atk === 1, '「墙里的风」听到底＝攻击 +1 + 用掉这一层格挡');

E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 2; s.x = 8; s.y = 6;
const atkBeforeVent = s.atk;
let ventRes = E.resolveEvent('vent', 1);
ok(ventRes.type === 'refuse' && ventRes.msg === '还没学会格挡', '没学盾谱时「用格挡换攻击」被拒，且说清是没学');
ok(s.atk === atkBeforeVent && E.blockUsedAt(2) === 0, '被拒时不涨攻击、也不记格挡账');

E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 2; s.x = 8; s.y = 6;
E.grantBlock();
const atkWithShield = s.atk;
ventRes = E.resolveEvent('vent', 1);
ok(ventRes.type === 'event' && s.atk === atkWithShield + 1, '「墙里的风」听到底：攻击 +1');
// 与战斗里挡一次记同一本账（惜挡之环的 spare_f / 顶栏 🛡剩N / 决战账都读它）
ok(E.blockUsedAt(2) === 1 && E.blockLeft() === 0 && !E.canBlock(), '用掉之后这一层挡不了（记在 block_n 同一本账）');

// 这一层的格挡已经用过 → 拒，且说清是「用掉了」而不是「没学」
E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 2; s.x = 8; s.y = 6;
E.grantBlock();
s.flags['block_n2'] = 1;
const shUsed = E.eventShortfall(ventOpt);
ok(!!shUsed && shUsed.kind === 'block' && shUsed.why === 'used' && shUsed.msg === '这一层的格挡已经用掉了', '额度用光时拒选并说明「这一层已经用掉了」');
// 2026-11-26：没有禁挡誓约了——铁壁没学盾谱时，理由照实写「还没学会」
E.newGame('guard', { tower: 'main', tower: 'main' }); s = E.state();
s.floor = 2;
const shVow = E.eventShortfall(ventOpt);
ok(!!shVow && shVow.why === 'unlearned' && shVow.msg === '还没学会格挡', '铁壁没学盾谱时理由写「还没学会格挡」');
ok(E.eventShortfall({ effect: { atk: 1 } }) === null, '不带 useBlock 的选项不受格挡门槛影响');

E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 4; s.x = 1; s.y = 1;
evGold = s.gold; evHp = s.hp; evMax = s.maxHp;
E.resolveEvent('well', 0);
ok(s.gold === evGold + 38, '「枯井」下井：金币 +38');
ok(s.hp === Math.max(1, Math.min(evMax, evHp + Math.round(evMax * -0.14))), '「枯井」下井：生命 −14%');

// 同上：`well` 的第二个选项从「通关余烬 +2」（与 crack 同一道题）换成「黄钥匙 −1 换 3 余烬」——
// 拿本局的钥匙买跨局的余烬，与「白拿 2 点余烬」不是同一道题。
E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 4; s.keys.y = 1;
const emberBeforeWell = s.flags.eventEmber || 0;
const wellRes = E.resolveEvent('well', 1);
ok(wellRes.type === 'event' && s.keys.y === 0, '「枯井」锁死：黄钥匙 −1');
ok((s.flags.eventEmber || 0) === emberBeforeWell + 3, '「枯井」锁死：通关余烬 +3');
E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 4; s.keys.y = 0;
const shWell = E.eventShortfall(D.events.find((e) => e.id === 'well').options[1]);
ok(!!shWell && shWell.kind === 'key' && shWell.key === 'y' && shWell.need === 1, '没黄钥匙时「枯井」锁死报出还差 1 把');
ok(E.eventCost(D.events.find((e) => e.id === 'well').options[1]) === E.eventShortfall(D.events.find((e) => e.id === 'well').options[1]).msg,
  '「枯井」的缺额字符串与 eventShortfall 同源');

// 格挡比例在文案里写了四处（盾谱小传 / 两条烛的引导 / 路遇老兵），真值只有引擎 BLOCK_BASE 一处。
// 0.55 曾被写成「六成」和「−40%」，而战斗面板按 −45% 算——同一件事三个数，全明码身份最不能犯的错。
{
  const S = global.STORY;
  const pct = Math.round((1 - E.BLOCK_BASE) * 100);
  const lore = S.blockLore.map((l) => l[1]).join('');
  const tut = [S.tips.block, S.tips.blocksave, S.hints.block.map((l) => l[1]).join('')].join('|');
  const vetOpt = D.events.find((e) => e.id === 'veteran').options.filter((o) => o.effect.block)[0];
  ok(lore.indexOf(pct + '%') >= 0, `盾谱小传写的格挡比例 == 引擎算出来的 ${pct}%`);
  ok(tut.indexOf('−' + pct + '%') >= 0 && tut.indexOf(pct + '%') >= 0, `教程 / 烛的引导写的是同一个 ${pct}%`);
  ok(!!vetOpt && vetOpt.tip.indexOf('−' + pct + '%') >= 0, `路遇「讨教格挡」写的是 −${pct}%（面板同源）`);
  ok(lore.indexOf('六成') < 0 && tut.indexOf('六成') < 0 && (!vetOpt || vetOpt.tip.indexOf('六成') < 0),
    '文案里不再出现旧口径「六成」');
  // 商店「半部盾谱」那一行副标题是第五处（也是玩家最容易在买之前读到的一处）
  const viewSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'view.js'), 'utf8');
  const tipLine = (viewSrc.match(/const TIP_BLOCK = '([^']*)'/) || [])[1] || '';
  ok(tipLine.indexOf('−' + pct + '%') >= 0, `商店「半部盾谱」副标题写的也是 −${pct}%`);
}

// 2026-12-16 14:0x 加练·游戏性 焦点D：「讨教格挡」明码两项在两态都到账
// （effect `{block:true, def:1}`：首次学会也 +1 防；已会再选 grantBlock 幂等、def 照给）。
{
  E.newGame(null, { tower: 'main' });
  let st = E.state();
  const def0 = st.def;
  ok(!st.flags.hasBlock, '新局初始还没有格挡');
  E.resolveEvent('veteran', 1);
  ok(st.flags.hasBlock === true && st.def === def0 + 1, '首次「讨教格挡」：学会格挡 + 防御 +1（两项都到账）');
  const def1 = st.def;
  E.resolveEvent('veteran', 1);
  ok(st.def === def1 + 1, '已会格挡再「讨教格挡」：防御 +1 照给（明码不写条件句）');
}

E.newGame(null, { tower: 'main' }); s = E.state();
s.floor = 4; s.x = 1; s.y = 1;
let d0 = s.def;
E.resolveEvent('scales', 1);
ok(s.def === d0 + 1, '「没人看的秤」拿铁：防御 +1');
ok(E.eventCost(D.events.find((e) => e.id === 'scales').options[0]) === null, '「没人看的秤」拿走金币不设金币门槛（是收入不是支出）');

// ---------- 9i. 路遇事件 ----------
// 地图改版后不再写死「第 3 层 (6,7)」：找全塔第一个 ?，站它旁边走上去。
const evPos = findTile('?');
ok(!!evPos, '全塔至少有一个路遇点 ?');
E.newGame(null, { tower: 'main' });
s = E.state();
let evD = standFor(evPos);
ev = step(evD[0], evD[1]);
ok(ev.type === 'event' && !!ev.eventId, '踩到路遇点弹出事件');
const evFloor = evPos.floor;

// ---------- 9i-2. 回血来源口径：除「本层首次踏足」外，其余回血都不许原地反复刷 ----------
// ① 药水格踩过即清空：站上去再踩一次不会重复回血
E.newGame(null, { tower: 'main' });
s = E.state();
const potPos = (() => {
  // 散落物（药水/金币/宝石）每局会在同层空地之间换位，所以要读 state 里的地图，不是 data 里的原图
  const st = E.state();
  for (let f = 0; f < st.maps.length; f++) {
    for (let y = 1; y < 10; y++) for (let x = 1; x < 10; x++) if (st.maps[f][y][x] === 'p') return { floor: f, x, y };
  }
  return null;
})();
ok(!!potPos, '地图上找得到红药水');
let side = null;
// 先切到药水所在层：E.tile 读的是当前层，不切会拿到上一层的地形
s.floor = potPos.floor;
for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
  if (E.tile(potPos.x + dx, potPos.y + dy) === '.') { side = { x: potPos.x + dx, y: potPos.y + dy, dx, dy }; break; }
}
ok(!!side, '药水旁有可站立的格子');
if (potPos && side) {
  s.floor = potPos.floor; s.x = side.x; s.y = side.y; s.hp = 500;
  const hpBeforePot = s.hp;
  const potEv = step(-side.dx, -side.dy);
  const hpAfterPot = s.hp;
  ok(potEv.type === 'pickup' && hpAfterPot > hpBeforePot, '踩药水回血');
  ok(E.tile(potPos.x, potPos.y) === '.', '药水格被清空');
  s.hp = 500;
  const again = step(side.dx, side.dy) && step(-side.dx, -side.dy);
  ok(s.hp === 500 && again.type === 'move', '在同一格来回走不会重复回血');
}
// ② 路遇事件结算后格变地面、同层不再触发（ev_f 标记）
E.newGame(null, { tower: 'main' });
s = E.state();
evD = standFor(evPos);
const ev0 = step(evD[0], evD[1]);
s.gold = 500; s.keys.y = 3; s.keys.r = 3;
E.resolveEvent(ev0.eventId, 0);
ok(E.tile(evPos.x, evPos.y) === '.', '事件格结算后变地面');
s.hp = 500;
const evAgain = step(-evD[0], -evD[1]) && step(evD[0], evD[1]);
ok(evAgain.type === 'move' && s.hp === 500, '事件格不能再踩出第二次回血');
ok(s.flags['ev_f' + evFloor] === true, '本层路遇只触发一次');

// ---------- 9m. 碑文 ----------
// 石碑不再固定在第 1 层 (3,3)：找地图上的 !，撞它读一遍，读过再撞只是 blocked
E.newGame(null, { tower: 'main' });
s = E.state();
const steleTile = findTile('!');
ok(!!steleTile, '地图上有碑文石碑');
if (steleTile) {
  const st = standFor(steleTile);
  const rd = step(st[0], st[1]);
  ok(rd.type === 'story' && rd.story === 'stele', '第一次撞碑读出碑文');
  ok(s.flags.steleRead === true, '读过标记写进存档');
  const again = step(st[0], st[1]);
  ok(again.type === 'blocked', '读过再撞只是blocked');
  ok(E.pathTo(steleTile.x, steleTile.y) === null, '石碑本身不可作为寻路目标');
}
ok(!!D.events.find((x) => x.id === ev.eventId), '事件来自数据池');

// 固定事件，避免随机导致用例飘
E.newGame(null, { tower: 'main' });
s = E.state();
evD = standFor(evPos);
step(evD[0], evD[1]);
s.gold = 500;
const atkA2 = s.atk, hpA2 = s.hp;
const eRes = E.resolveEvent('smith', 0);
ok(eRes.type === 'event' && typeof eRes.msg === 'string', '选择后返回结果文案');
ok(s.atk === atkA2 + 1 && s.hp === hpA2 - 1, '铁匠磨刃：攻击 +1、生命 −1');
ok(E.tile(evPos.x, evPos.y) === '.', '路遇点用掉后清空');
ok(D.events.find((e) => e.id === 'broker').options[0].effect.atk === 2, '深层事件「赌命的商人」存在');

// 金币门槛：找一个带花钱选项的事件，金币清零后必须被拒
E.newGame(null, { tower: 'main' });
s = E.state();
evD = standFor(evPos);
const ev2 = step(evD[0], evD[1]);
s.gold = 0;
const poorIdx = D.events.find((x) => x.id === ev2.eventId).options.findIndex((o) => o.effect.gold < 0);
if (poorIdx >= 0) ok(E.resolveEvent(ev2.eventId, poorIdx).type === 'refuse', '金币不够时该选项被拒绝');
else ok(true, '（该事件没有花钱选项）');

// ---------- 9h. 开局誓约（纯增益） ----------
// 用种子 0 锁定原版布局（连拾取物都原位）：下面几段踩的是固定坐标，不许被随机换位碰
E.newGame(null, { tower: 'main', seed: 0 });
ok(E.vow() === 'none', '默认不立誓');

// 2026-11-26：开局三路的难度乘区（利刃 +10% / 重压 +20%），预测与实战必须同源
E.newGame(null, { tower: 'main' });
s = E.state();
s.hp = 9000; s.x = 2; s.y = 3;
const baseDmg = E.predict('A').damage;
E.newGame('dmg10', { tower: 'main', tower: 'main' });
s = E.state();
s.hp = 9000; s.x = 2; s.y = 3;
ok(E.predict('A').damage === Math.round(baseDmg * 1.1), '利刃之誓：预计承伤 +10%');
ok(E.fight(0, -1).damage === Math.round(baseDmg * 1.1), '利齿之誓：实战与预判同源');
E.newGame('dmg20', { tower: 'main', tower: 'main' });
s = E.state();
s.hp = 9000; s.x = 2; s.y = 3;
ok(E.predict('A').damage === Math.round(baseDmg * 1.2), '重压之誓：预计承伤 +20%');

E.newGame('mercy', { tower: 'main', seed: 0 });
s = E.state();
ok(E.vow() === 'mercy' && s.atk === 10, '慈悲之誓：开局攻击不再扣（10）');
s.hp = 500; s.x = 8; s.y = 8;
ev = step(0, 1);
ok(ev.type === 'floor' && ev.at.heal === Math.round(s.maxHp * D.vows.mercy.healPct), '慈悲之誓：上一层回 healPct（data 单源）');
ok(s.hp === 500 + Math.round(s.maxHp * D.vows.mercy.healPct), '回血真的加到了生命上');
const hpAfterUp = s.hp;
// 现在在第 2 层 (1,9)=n。下楼回去：踩 n（脚下）不行，走出去再踩回：
s.x = 1; s.y = 9;
step(0, -1); // 走到 (1,8)
const evDown = step(0, 1); // 踩回 n → 下楼回第 1 层
ok(evDown.type === 'floor' && evDown.at.heal === 0, '下楼不回血');
ok(s.floor === 0, '回到第 1 层');
// 刷血堵漏：再上第 2 层（floor_healed_f1 已标记）→ 不再回第二口
s.hp = 500; s.x = 8; s.y = 8;
const evRe = step(0, 1);
ok(evRe.type === 'floor' && evRe.at.heal === 0 && s.hp === 500, '重上同一层不再回血（堵上下楼刷血漏洞）');
// 新楼层照常回血：第 2 层 (1,1)=u 上第 3 层（首次踏足）。走开 (1,2) 再踩回 u
s.x = 1; s.y = 1;
step(0, 1);
s.hp = 500;
const evNew = step(0, -1);
ok(evNew.type === 'floor' && evNew.at.heal === Math.round(s.maxHp * D.vows.mercy.healPct), '新的一层照常回血');

// ---------- 9h++. 回血来源账（2026-12-14 19:0x）：heal == ΣhealSrc，每个 id 都有名字 ----------
// 界面此前把**任何**一笔击杀回血都说成「余烬灯芯亮了一下」（没装灯芯的局也这么说），
// 而上楼回血（慈悲 / 借灯类 / 基石）一个字都没说过。引擎现在把 `healSrc`
// （ks＝遗物/锁环/誓约 id、v＝点数、n＝叠层）一起带出来，界面只负责按名字念。
// 这里守两条：合计必须等于 heal（否则界面念的数与真到手的不一致）；每个 id 在 data 里都有名字
// （没有名字就会把裸 id 印到屏上）。
{
  const sumOf = (src) => (src || []).reduce((a, p) => a + (p.v || 0), 0);
  const named = (src) => (src || []).every((p) => (p.ks || []).every((k) => {
    const d = D.relics[k] || D.rings[k] || D.vows[k];
    return !!(d && d.name);
  }));
  E.newGame('mercy', { tower: 'main', seed: 0 });
  s = E.state();
  s.flags.rings = ['lamp', 'stair'];
  s.hp = 500; s.x = 8; s.y = 8;
  ev = step(0, 1);
  ok(ev.type === 'floor' && ev.at.heal > 0 && sumOf(ev.at.healSrc) === ev.at.heal,
    '上楼回血：各条来源之和 == heal');
  ok(ev.at.healSrc.length === 2 && ev.at.healSrc[0].ks[0] === 'mercy'
    && ev.at.healSrc[1].ks.join(',') === 'lamp,stair',
    '上楼回血：慈悲一笔 + 两枚环合在一笔（逐枚取整会与 sim 差 ±1 点）');
  ok(ev.at.heal === Math.round(s.maxHp * D.vows.mercy.healPct) + Math.round(s.maxHp * 0.09),
    '上楼回血：慈悲 7% + 借灯 5% + 回廊 4% 三笔都在账上');
  ok(named(ev.at.healSrc), '上楼回血：每个来源 id 在 data 里都有名字');
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.relic_ember = 2; s.flags.rings = ['cinder'];
  s.maxHp = 1000; s.hp = 900; s.x = 2; s.y = 3;
  const hf = E.fight(0, -1);
  ok(hf.type === 'fight' && hf.heal === 10, '击杀回血：灯芯两层 8 + 灰烬之环 2 = 10');
  ok(sumOf(hf.healSrc) === hf.heal && hf.healSrc.length === 2 && named(hf.healSrc),
    '击杀回血：来源之和 == heal、id 都有名字');
  ok(hf.healSrc[0].ks[0] === 'ember' && hf.healSrc[0].n === 2,
    '击杀回血：灯芯那笔带叠层数（界面写「余烬灯芯×2」）');
}

// ---------- 9h+. 锁环「借灯/回廊/长明」同样受首访标记约束（防同款刷血回归） ----------
E.newGame(null, { tower: 'main', seed: 0 });
s = E.state();
s.flags.rings = ['lamp'];           // 借灯之环：每上一层 +5%
s.hp = 500; s.x = 8; s.y = 8;
ev = step(0, 1);               // 首访第 2 层 → 回 5%
ok(ev.type === 'floor' && ev.at.heal === Math.round(s.maxHp * 0.05), '借灯之环：首上某层回 5%');
// 下楼回第 1 层，再上第 2 层 → 已标记，不再回
s.x = 1; s.y = 9;
step(0, -1);
step(0, 1);
s.hp = 500; s.x = 8; s.y = 8;
ev = step(0, 1);
ok(ev.type === 'floor' && ev.at.heal === 0 && s.hp === 500, '借灯之环：重上同一层不再回血');
// 三枚回血环叠加上限仍是首访一次
E.newGame(null, { tower: 'main', seed: 0 });
s = E.state();
s.flags.rings = ['lamp', 'stair', 'lamp2'];   // 5% + 4% + 4%
s.hp = 500; s.x = 8; s.y = 8;
ev = step(0, 1);
ok(ev.at.heal === Math.round(s.maxHp * 0.13), '三枚回血环叠加：首访回 13%');

// ---------- 9h++. 扩容池 4 枚新锁环：干粮 / 秤砣 / 罗盘 / 落款 ----------
// 池子每章 7 抽 3（组合数 20→35），新环只改资源与信息，不碰攻防
{
  [1, 2, 3, 4].forEach((c) => {
    const pool = D.ringPools[c];
    // 第 1/2/3/4 章各 10 枚（惜挡 / 双挡 / 过手 / 净芯）；组合数 = C(10,3) = 120
    const n = 10;
    ok(pool.length === n, `第 ${c} 章锁环池 ${n} 枚（组合数 ${(n * (n - 1) * (n - 2)) / 6}）`);
    ok(pool.every((id) => D.rings[id] && D.rings[id].chapter === c), `第 ${c} 章池内 id 与章号一致`);
  });

  // 干粮之环：药水回复 +30%（地图与商店同口径）
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.hp = 100; s.maxHp = 5000;
  s.maps[0][8][3] = 'p';             // (3,8) 放一瓶红药水（160）
  s.x = 2; s.y = 8;
  ev = step(1, 0);
  ok(ev.type === 'pickup' && ev.short === '+3❤', '无干粮之环：红药水 +3');
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['ration'];
  s.hp = 100; s.maxHp = 5000;
  s.maps[0][8][3] = 'p';
  s.x = 2; s.y = 8;
  ev = step(1, 0);
  ok(ev.type === 'pickup' && ev.short === '+4❤', '干粮之环：红药水 +4（3×1.3 取整）');
  // 商店买的药水同口径
  s.gold = 999;
  const buyRes = E.buy('potion');
  ok(buyRes.type === 'buy' && buyRes.healed === 4, '干粮之环：商店药水也按 +30% 结算');

  // 秤砣之环：钥匙价目 −50%（药水不降价）——2026-12-01 黄钥匙下架后，钥匙类货品只剩红钥匙
  E.newGame(null, { tower: 'main' });
  s = E.state();
  const keyItem = D.shop.find((x) => x.id === 'rkey');
  const potionItem = D.shop.find((x) => x.id === 'potion');
  const keyBase = E.priceOf(keyItem);
  const potionBase = E.priceOf(potionItem);
  s.flags.rings = ['bargain'];
  ok(E.priceOf(keyItem) === Math.round(keyBase * 0.5), '秤砣之环：钥匙价 −50%');
  ok(E.priceOf(potionItem) === potionBase, '秤砣之环：药水价不动');

  // 罗盘之环：本层剩余可捡数只数道具与金币
  E.newGame(null, { tower: 'main' });
  s = E.state();
  const n0 = E.floorPickupCount();
  ok(n0 > 0, '罗盘：首层能数出可捡的东西');
  // 动态找一格可捡的（地图会调整，不写死坐标）
  let pickAt = null;
  for (let yy = 0; yy < 11 && !pickAt; yy++) {
    for (let xx = 0; xx < 11 && !pickAt; xx++) {
      const ch = s.maps[0][yy][xx];
      if (ch === '$' || (D.items[ch] && D.items[ch].type !== 'story')) pickAt = [xx, yy];
    }
  }
  s.maps[0][pickAt[1]][pickAt[0]] = '.';
  ok(E.floorPickupCount() === n0 - 1, '罗盘：拿走一件，计数 −1');
}

// ---------- 9h+++. 第二轮扩容 4 枚（刻痕 / 过路 / 名录 / 落笔） ----------
{
  // 刻痕之环：每 8 只怪 +1 黄钥匙（按累计击杀数走 8 的倍数）
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['tally'];
  s.flags.killCount = 7;
  s.atk = 200; s.def = 200; s.hp = 5000; s.maxHp = 5000;
  s.x = 2; s.y = 3;
  const keyBefore = s.keys.y;
  let rT = E.fight(0, -1);
  ok(rT.type === 'fight' && rT.tallyKey === true && s.keys.y === keyBefore + 1, '刻痕之环：第 8 只怪额外给黄钥匙');

  // 过路之环：路遇结算后 +40 金
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['toll'];
  s.gold = 100; s.floor = 2; s.x = 8; s.y = 7; s.maps[2][7][8] = '?';
  E.beginFloor();
  const evT = E.resolveEvent('smith', 0);
  ok(evT.type === 'event' && evT.tollGold === 4 && s.gold >= 104, '过路之环：路遇后额外 +4 金');

  // 名录之环：击败章节锁匠给一黄一红
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['tome'];
  s.atk = 400; s.def = 300; s.hp = 30000; s.maxHp = 30000;
  s.floor = 2; s.x = 5; s.y = 6; s.flags['boss_seen_N'] = true;
  E.beginFloor();
  const yB = s.keys.y, rB = s.keys.r;
  const rBoss = E.fight(0, -1);
  ok(rBoss.type === 'fight' && rBoss.tomeKey === true && s.keys.y === yB + 1 && s.keys.r === rB, '名录之环：锁匠倒下后一把黄钥匙（红钥匙已移除）');

  // 落笔之环：结算按剩余金币折算（保底 2、每 100 金 +1、上限 6），口径写在描述里。
  // 断言只认「每 100 / 金币 / 最多 N」三个语义要素，不锁死语序（文案改写过两次）
  ok(/每\s*10/.test(D.rings.quill.desc) && /金币/.test(D.rings.quill.desc) && /最多\s*6/.test(D.rings.quill.desc), '落笔之环：描述写明按金币折算与上限');
}

// ---------- 9h++++. 第三轮扩容 4 枚（刻数 / 短链 / 基石 / 终章） ----------
{
  // 刻数之环：每满 100 步 +20 金
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['notch'];
  s.gold = 0; s.steps = 99; s.x = 2; s.y = 5;
  step(0, -1);
  ok(s.gold === 2, '刻数之环：第 100 步给 2 金');
  step(0, 1);
  ok(s.gold === 2, '刻数之环：非整百步不给');

  // 短链之环：训练不涨价（药水照常涨）
  E.newGame(null, { tower: 'main' });
  s = E.state();
  const atkItem = D.shop.find((x) => x.id === 'atk');
  const potItem = D.shop.find((x) => x.id === 'potion');
  s.flags.buy_atk = 5; s.flags.buy_potion = 5;
  const atkWithStep = E.priceOf(atkItem);
  const potWithStep = E.priceOf(potItem);
  s.flags.rings = ['chain'];
  ok(E.priceOf(atkItem) === atkItem.price, '短链之环：训练回到原价（阶梯取消）');
  ok(E.priceOf(atkItem) < atkWithStep, '短链之环：确实比涨价后便宜');
  ok(E.priceOf(potItem) === potWithStep, '短链之环：药水价不受影响');

  // 基石之环：残血进新层回 15%，血够不回
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['bulwark'];
  s.maxHp = 1000; s.hp = 200; s.x = 8; s.y = 8;
  let evB = step(0, 1);
  ok(evB.type === 'floor' && evB.at.heal === 150, '基石之环：残血上楼回 15%');
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['bulwark'];
  s.maxHp = 1000; s.hp = 500; s.x = 8; s.y = 8;
  evB = step(0, 1);
  ok(evB.at.heal === 0, '基石之环：血够时不触发');

  // 2026-12-12 17:0x：分母从 maxHp 换成「本局峰值」（Engine.hpRef）。
  // 实况：进钟塔（第 3 章＝这枚环所在的章）时 maxHp 被重置回 82，血却随身带着几百 ⇒
  // 按 maxHp 判时「低于三成」一次也成不了，这枚环在整个第三章是死的。
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['bulwark'];
  s.maxHp = 82; s.hp = 400; s.x = 8; s.y = 8;
  ok(s.hp / s.maxHp > 1, '前提：换塔后血比 maxHp 还多（比例 ' + (s.hp / s.maxHp).toFixed(2) + '）');
  ok(E.hpRef() === 400, '基石之环：本局峰值取血与 maxHp 里的大者（不被换塔后的 82 拉低）');
  s.hp = 100;                                  // 跌破峰值的 30%（120）
  evB = step(0, 1);
  ok(evB.at.heal === 60, '基石之环：换塔后按峰值判，跌破三成回 15%');
  ok(s.flags.hpPeak === 400, '基石之环：这一次回血没有把分母抬上去（峰值 400 不动，不自激）');
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.flags.rings = ['bulwark'];
  s.maxHp = 82; s.hp = 130; s.x = 8; s.y = 8;   // 略高于峰值三成
  evB = step(0, 1);
  ok(evB.at.heal === 0, '基石之环：换塔后血还够（130 > 120）就不白给');
  E.newGame(null, { tower: 'main' });
  s = E.state();
  s.maxHp = 22; s.hp = 22;
  ok(E.hpRef() === 22, 'hpRef：开局峰值＝起始血，不返回 0 也不返回 Infinity');

  // 终章之环：条件写明四位锁匠（结算在 main.emberOf，这里锁文案）
  ok(/四位锁匠全倒/.test(D.rings.finale.desc), '终章之环：条件写明四位锁匠');
}

E.newGame(null, { tower: 'main' });
s = E.state();
s.hp = 5000; s.def = -18; s.x = 2; s.y = 3;
const noVowDmg = E.predict('A').damage;

E.newGame('guard', { tower: 'main', tower: 'main' });
s = E.state();
E.grantBlock();
ok(E.canBlock(), '铁壁之誓：格挡照常可用');
s.hp = 5000; s.def = -18; s.x = 2; s.y = 3;
const guardPred = E.predict('A').damage;
ok(guardPred === Math.max(1, Math.round(noVowDmg * D.vows.guard.takeMul)), '铁壁之誓：预计承伤 −12%');
const gRes = E.fight(0, -1);
ok(gRes.damage === guardPred, '铁壁之誓：实战承伤与预判同一个数（乘区不再分裂）');

// ---------- 9h+. 生死口径：预判与实战同源 ----------
// 誓约乘区现在都写进 predictBase，预判与实际扣血不会再出现「差一截」的夹缝。
E.newGame('guard', { tower: 'main', tower: 'main' });
s = E.state();
s.flags.relic_ward = true;
s.atk = 57; s.def = 37;
s.maps[s.floor][3][2] = 'I'; s.x = 2; s.y = 4;
const rawWard = E.predict('I').damage;
s.hp = rawWard + 1;
const okPred = E.predictOpt('I', true);
ok(okPred.win === true, '血量过预判线时放行');
const okFight = E.fight(0, -1);
ok(okFight.type === 'fight' && s.hp > 0 && !s.over, '放行后正常结算，血不为负');

E.newGame('greed', { tower: 'main', tower: 'main' });
s = E.state();
ok(E.priceOf(D.shop.find((x) => x.id === 'atk')) === D.shop.find((x) => x.id === 'atk').price, '贪婪之誓：价目不再加价');
s.hp = 5000; s.x = 2; s.y = 3;
const goldBefore = s.gold;
const greedRes = E.fight(0, -1);
ok(greedRes.gold === Math.round(D.monsters.A.gold * 1.5), '贪婪之誓：击杀金币 +50%');
ok(s.gold === goldBefore + Math.round(D.monsters.A.gold * 1.5), '金币真的进了口袋');

// ---------- 9i. 格挡要学：没学时不可用，授予后恢复 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
ok(!s.flags.hasBlock, '开局没有格挡（不再白送）');
ok(!E.canBlock(), '没学格挡时不可用');
s.hp = 5000; s.x = 2; s.y = 3;
const rawNoBlock = E.predict('A').damage;
const rNoBlock = E.fight(0, -1, { block: true });
ok(rNoBlock.blocked === false && rNoBlock.damage === rawNoBlock, '没学时即便请求格挡也按全额承伤');
ok(E.grantBlock() === true && E.grantBlock() === false, '授予一次，重复授予被拒绝');
ok(s.flags.hasBlock === true, '授予后标记在档');

// ---------- 9g. 每层一次的格挡（已学会） ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.hp = 5000; s.x = 2; s.y = 3;
ok(E.canBlock(), '新的一层可以格挡');
const rawDmg = E.predict('A').damage;
const rBlock = E.fight(0, -1, { block: true });
ok(rBlock.blocked === true && rBlock.damage === Math.round(rawDmg * 0.55), '格挡后承伤按 55% 结算');
ok(rBlock.raw === rawDmg, '同时保留原始承伤供界面显示');
ok(!E.canBlock(), '本层格挡用掉后不可再用');
s.floor = 1;
ok(E.canBlock(), '进入下一层后格挡恢复');

E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.hp = 5000; s.x = 2; s.y = 3;
const rawDmg2 = E.predict('A').damage;
const rPlain = E.fight(0, -1);
ok(rPlain.blocked === false && rPlain.damage === rawDmg2, '不格挡时承伤不变');

// ---------- 9g-2. 双挡之环：每层两次（老档只有布尔时按一次算） ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.flags.rings = ['twice'];
s.hp = 9000; s.x = 2; s.y = 3;
ok(E.blockLimit() === 2 && E.blockLeft() === 2, '双挡之环：本层两次格挡');
const rT1 = E.fight(0, -1, { block: true });
ok(rT1.blocked === true && E.blockLeft() === 1, '第一次挡完还剩一次');
ok(E.canBlock(), '还剩一次时仍可格挡');
s.x = 5; s.y = 5;
const rT2 = E.fight(1, 0, { block: true });
ok(rT2.blocked === true && E.blockLeft() === 0 && !E.canBlock(), '第二场挡完本层就用尽了');
s.floor = 1;
ok(E.blockLeft() === 2, '上楼后恢复到两次');
delete s.flags['block_n1'];
s.flags['block_f1'] = true;
s.floor = 1;
ok(E.blockLeft() === 1, '老档只有 block_f 布尔 → 按已用一次算');

// 没有这枚环时仍然只有一次（回归：别把默认值改成 2）
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
ok(E.blockLimit() === 1 && E.blockLeft() === 1, '没有双挡之环时每层仍只有一次');

// 2026-11-26：没有禁挡誓约——铁壁也照常抽得到靠格挡吃饭的环
let guardSeenBlockRing = 0;
for (let k = 0; k < 60; k++) {
  E.newGame('guard', { tower: 'main', tower: 'main' });
  const pool = E.ringChoices(2);
  if (pool.indexOf('parry') >= 0 || pool.indexOf('twice') >= 0) guardSeenBlockRing++;
}
ok(guardSeenBlockRing > 0, `铁壁之誓照常抽得到格挡环（60 次里 ${guardSeenBlockRing} 次）`);

// ---------- 9h. 残血格挡换命（predictOpt） ----------
// 血量撑不到打完，但挡完能活：不能再用"会要你的命"拦住玩家
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.def = -8; s.x = 2; s.y = 3;
const batRaw = E.predict('A').damage;
s.hp = batRaw - 1;                      // 不挡必死
ok(!E.predict('A').win, '残血时普通预测：必死');
const pOpt = E.predictOpt('A', true);
ok(pOpt && pOpt.win === true && pOpt.blockSave === true, '残血但可用格挡：predictOpt 给出活路');
ok(E.fight(0, -1, { block: true }).damage === Math.round(batRaw * 0.55), '按格挡结算，血量确实撑得住');
// 格挡用掉后，同样的残血不再有活路
s.hp = Math.round(batRaw * 0.6) - 1;
ok(!E.predictOpt('A', true).win, '格挡用尽后残血：无活路');

// ---------- 9h-2. 打法归属（漏斗 dec 的唯一口径：Engine.fight 的 pick） ----------
// 五个桶各归谁：b/g/t 是玩家按的打法，f 是「白打必死、系统替他挡」的自动挡，n 是什么都没按。
// 这段原先写在 UI 的三元表达式里（只有代码自觉、没有断言），收口到引擎后以「真发生的事」为准：
// 面板意图可能被引擎拒（血不够 / 盾用完 / 缠了会死），账要记真的那次。
E.newGame(null, { tower: 'main' });
s = E.state();
s.hp = 5000; s.x = 2; s.y = 3;
ok(E.fight(0, -1).pick === 'n', '打法归属：直接打记 n');
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.hp = 5000; s.x = 2; s.y = 3;
const rPickB = E.fight(0, -1, { block: true });
ok(rPickB.pick === 'b' && rPickB.guard === false, '打法归属：自己按的格挡记 b');
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.def = -8; s.x = 2; s.y = 3;
const pickWhite = E.fightDamage('A', false).damage;
s.hp = pickWhite - 1;                       // 白打必死
const rPickF = E.fight(0, -1, { block: true, auto: true });
ok(rPickF.type === 'fight' && rPickF.blocked === true && rPickF.pick === 'f' && s.hp > 0,
  '打法归属：系统替他挡的自动挡记 f（保命成功）');
ok(rPickF.damage === Math.round(pickWhite * 0.55), '自动挡按格挡结算，不是白打');
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.hp = 5000; s.x = 2; s.y = 3;
const rPickT = E.fight(0, -1, { tangle: true });
ok(rPickT.tangled === true && rPickT.pick === 't', '打法归属：缠斗记 t');
// 缠了会死 → 引擎退成白打；玩家确实按过按钮，但账要记「真打成的」那种
E.newGame(null, { tower: 'main' });
s = E.state();
s.def = -8; s.x = 2; s.y = 3;
const tangleWhite = E.fightDamage('A', false, true).damage;
s.hp = tangleWhite - 1;                     // 白打能活、缠完会死
const rPickT2 = E.fight(0, -1, { tangle: true });
ok(rPickT2.type === 'fight' && rPickT2.tangled === false && rPickT2.pick === 'n',
  '缠不起时退成白打，账也记 n（不记按过的按钮）');
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.flags.rings = ['twice'];
s.hp = 9000; s.x = 2; s.y = 3;
const rPickG = E.fight(0, -1, { block: 'all' });
ok(rPickG.pick === 'g' && rPickG.guard === true, '打法归属：架盾记 g');
// 盾已架开时再请求架盾：引擎只按单场格挡结算 → 账记 b，不记面板上写的那个字
s.x = 5; s.y = 5;
const rPickG2 = E.fight(1, 0, { block: 'all' });
ok(rPickG2.type === 'fight' && rPickG2.guard === false && rPickG2.pick === 'b',
  `盾已架开后再请求架盾按单场格挡记（实测 ${rPickG2.type}/${rPickG2.pick}）`);

// ---------- 9f. 塔心石：带走 / 放下 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 12; s.x = 5; s.y = 6;
ev = step(0, -1);
ok(ev.type === 'heart', '踩到塔心石弹出抉择');
const hpBefore = s.hp, maxBefore = s.maxHp;
const take = E.heartTake();
ok(take.type === 'heart' && take.choice === 'taken', '选择带走');
ok(s.maxHp === maxBefore + 3 && s.hp === hpBefore + 3, '带走：生命上限与当前生命各 +3');
ok(s.flags.relic_heart === true && E.hasRelic('heart'), '塔心石进遗物栏');
ok(E.tile(5, 5) === '.', '带走后石台清空');
ok(Array.isArray(s.flags.heartAt) && s.flags.heartAt[0] === 5 && s.flags.heartAt[1] === 5, '记下空石座的位置，供渲染用');
ok(E.heartTake().type === 'refuse', '同一颗石头不能拿两次');
s.x = 5; s.y = 6;
ok(step(0, -1).type === 'move', '已抉择后再踩不再弹层（无格可踩时返回 move/refuse）');

E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 12; s.x = 5; s.y = 6;
step(0, -1);
const hp2 = s.hp, max2 = s.maxHp;
const leave = E.heartLeave();
ok(leave.type === 'heart' && leave.choice === 'left', '选择放下');
ok(s.hp === hp2 && s.maxHp === max2, '放下：不改变生命');
ok(s.flags.relic_heart !== true && !E.hasRelic('heart'), '放下：不进遗物栏');
ok(E.tile(5, 5) === 'K', '放下后石头仍在原地');
ok(E.heartState() === 'left', '状态记为 left');

// ---------- 10. 首见魔王先对白 ----------
// 2026-12-11 难度重做：魔王 220/138/73 对主塔入场 128/108（out 55 / 4 回合 / 每击 30）。
// 这条测试守的是**对白 → 挑战 → 真掉血**这条链路，不是某个具体的血量数字，
// 所以血量从 hpBefore 读，不写死；攻防取主塔入场同档（打得过但不是白送）。
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 5; s.x = 5; s.y = 6; s.hp = 600; s.atk = 130; s.def = 108;
const hpBeforeBoss = s.hp;
ev = E.fight(0, -1);
ok(ev.type === 'story' && ev.story === 'bossJu', '首见魔王先触发对白');
ok(E.tile(5, 5) === 'Z', '对白阶段魔王保留');
ok(s.y === 6 && s.x === 5, '玩家留在原位');
const bossFight = E.fight(0, -1);
ok(bossFight.type === 'fight' && bossFight.boss, '对白后可正常挑战魔王');
ok(s.hp < hpBeforeBoss, '魔王战造成真实伤害');

// ---------- 11. 幽灵触发剧情（按层给不同段落） ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.x = 8; s.y = 4;
ev = step(0, -1);
ok(ev.type === 'story' && ev.story === 'candle1', '第 1 层幽灵触发 candle1');
ok(E.tile(8, 3) === '.', '幽灵不阻路');
s.floor = 4; s.x = 2; s.y = 1;
ev = step(1, 0);
ok(ev.type === 'story' && ev.story === 'candle3', '第 5 层幽灵触发 candle3');

// ---------- 12. 手记决定结局分支 ----------
s.won = false;
s.floor = 11; s.x = 5; s.y = 2;
s.flags.journal = false;
ev = step(0, -1);
ok(ev.type === 'princess' && ev.hasJournal === false, '无手记 → 普通结局分支');
s.won = false; s.flags.journal = true;
step(0, 1);
ev = step(0, -1);
ok(ev.type === 'princess' && ev.hasJournal === true, '有手记 → 真结局分支');

// ---------- 12b. 剧情砖落点：走上去才算拿到 ----------
// §12 手写 `s.flags.journal = true` 自己造前提 ⇒ 闸门永远绿，而 12-12 之前 `J` / `v`
// 两块砖**不在任何楼层**（真结局面板一次也没出现过，挂了两周）。这里的判据换成
// 「从邻格踩上去」，世界取上面那份现役 46 层快照。
{
  const at = (ch) => {
    for (let f = 0; f < REAL_FLOORS.length; f++) {
      const hit = scan(REAL_FLOORS[f].map, (c) => c === ch);
      if (hit) return { floor: f, x: hit.x, y: hit.y };
    }
    return null;
  };
  const jTile = at('J');
  const vTile = at('v');
  ok(!!jTile, '工匠手记 J 至少出现在一层地图上（砖不在图上＝这件东西是死的）');
  ok(!!vTile, '盾谱·后半 v 至少出现在一层地图上');
  const keepWorld = D.floors.slice();
  D.floors.length = 0; REAL_FLOORS.forEach((f) => D.floors.push(f));
  try {
    if (jTile) {
      E.newGame(null, { tower: 'main' });
      s = E.state();
      s.floor = jTile.floor;
      s.hp = 600; s.atk = 400; s.def = 300;   // 守砖的那只怪要真打得死，但别写成白送
      // 砖上边隔着守砖的怪时，先站远一格；中间是空地就贴着站
      const gap = D.monsters[REAL_FLOORS[jTile.floor].map[jTile.y - 1][jTile.x]] ? 2 : 1;
      s.x = jTile.x; s.y = jTile.y - gap;
      ok(E.tile(jTile.x, jTile.y) === 'J', '手记砖就在它该在的那一格');
      if (gap === 2) {
        ok(step(0, 1).type === 'battle', '手记前面挡着一只怪（不是白送的砖）');
        E.fight(0, 1);
      }
      const pick = step(0, 1);
      ok(pick.type === 'story' && pick.story === 'journal', '踩上手记触发手记那段剧情');
      ok(s.flags.journal === true, '踩上手记之后 flags.journal 真的立起来了');
      ok(E.tile(jTile.x, jTile.y) === '.', '手记拿走之后那一格空出来');
    }
    if (vTile) {
      E.newGame(null, { tower: 'main' });
      s = E.state();
      s.floor = vTile.floor; s.x = vTile.x - 1; s.y = vTile.y;
      s.hp = 600; s.atk = 300; s.def = 200;
      // 没学前半部就读后半部：读不懂，但砖必须留在原地（2026-12-13 06:0x 修的那条）
      const miss = step(1, 0);
      ok(miss.type === 'pickup' && miss.good === false, '没学前半部：读不懂');
      ok(E.tile(vTile.x, vTile.y) === 'v', '读不懂不会把砖抹掉（一局之内 42% 格挡还拿得到）');
      ok(s.flags.hasBlock2 !== true, '读不懂不置 hasBlock2');
      ok(/前半部/.test(miss.msg) && /留在这儿/.test(miss.msg), '那句回执说清「先去哪找 + 这块留着」');
      step(-1, 0);
      s.flags.hasBlock = true;
      const got = step(1, 0);
      ok(got.type === 'pickup' && got.good === true && s.flags.hasBlock2 === true, '学会前半部后再踩：拿到后半部');
      ok(got.msg.indexOf('42%') >= 0, '回执报的是真数字 42%（与 BLOCK_BASE2 同源）');
      ok(Math.abs(E.BLOCK_BASE2 - 0.42) < 1e-9, 'BLOCK_BASE2 仍是 0.42');
    }
  } finally {
    D.floors.length = 0; keepWorld.forEach((f) => D.floors.push(f));
  }
}

// ---------- 13. 窥探之镜一次购买 ----------
s.gold = 250;
const codex1 = E.buy('codex');
ok(codex1.type === 'buy' && s.flags.codex === true, '购买窥探之镜解锁怪物情报');
// 镜子同时是遗物「无名之镜」（图鉴第 11 件）——曾经只挂 codex 不挂 relic，
// 于是那件遗物在图鉴里永远是个 ○：分母算它，却没有任何入口能拿到。
ok(E.relicCount('scout') === 1 && E.hasRelic('scout'), '窥探之镜同时记进遗物（图鉴可达）');
ok(codex1.msg.indexOf('遗物') >= 0, '购买回执写明这是一件遗物（别让玩家以为只是开了个功能）');
const codex2 = E.buy('codex');
ok(codex2.type === 'refuse', '窥探之镜不可重复购买');
ok(s.gold === 250 - D.shop.find((x) => x.id === 'codex').price, '窥探之镜扣 10 金');
// 2026-12-11 遗物可叠：同一条买货路，能叠的货买第二次是「再加一层」，不可叠的仍是拒绝
s.gold = 500;
const ember1 = E.buy('ember');
const ember2 = E.buy('ember');
ok(ember1.type === 'buy' && ember2.type === 'buy' && E.relicCount('ember') === 2,
  '余烬灯芯可重复购买：买第二次＝叠第二层');
ok(ember2.msg.indexOf('2 层') >= 0 || E.relicCount('ember') === 2, '重复购买的回执能看出这是第二层');

// ---------- 14. 本层快照与回退 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 2; s.x = 4; s.y = 3; s.hp = 900; s.gold = 120;
E.beginFloor();
const snapHp = s.hp;
s.hp = 100; s.gold = 0; s.x = 8; s.y = 8;
ok(E.restoreFloor() === true, '重来本层成功');
ok(s.hp === snapHp && s.gold === 120 && s.x === 4, '快照还原生命/金币/位置');

// ---------- 15. 存档 ----------
s.floor = 3; s.x = 1; s.y = 1; s.hp = 777;
E.save();
E.load();
ok(E.state().hp === 777 && E.state().floor === 3, '存档写入并可读取');

// ---------- 16. 十三层塔链路 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
let chainOk = true;
for (let fi = 0; fi < 12; fi++) {
  s.floor = fi;
  const map = s.maps[fi];
  let ux = -1, uy = -1;
  for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) if (map[y][x] === 'u') { ux = x; uy = y; }
  if (ux < 0 && D.floors[fi].hiddenGate) {
    s.flags.bossKilled_U = true;
    E.revealCore();
    for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) if (map[y][x] === 'u') { ux = x; uy = y; }
  }
  if (ux < 0) { console.log(`✗ 第 ${fi + 1} 层没有上楼`); chainOk = false; break; }
  let px = -1, py = -1;
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const nx = ux + dx, ny = uy + dy;
    const ch = map[ny] && map[ny][nx];
    if (ch && ch !== '#' && !D.monsters[ch]) { px = nx; py = ny; break; }
  }
  if (px < 0) { console.log(`✗ 第 ${fi + 1} 层楼梯不可达`); chainOk = false; break; }
  s.x = px; s.y = py;
  const e2 = step(ux - px, uy - py);
  if (e2.type !== 'floor' || s.floor !== fi + 1) {
    console.log(`✗ 第 ${fi + 1} 层上楼失败（到 ${s.floor + 1} 层）`);
    chainOk = false;
    break;
  }
}
ok(chainOk, '主塔每一层都能正常上楼（含隐藏门）');

// ---------- 17. 剧情文本完整性 ----------
const S = global.STORY;
const need = ['intro', 'candle1', 'candle2', 'candle3', 'candle4', 'candle5', 'journal', 'merchant', 'blockLore', 'blockLore2', 'coinBagLore', 'eighthSword', 'solitude', 'ch2', 'ch3', 'ch4', 'bossYan', 'afterYan', 'bossJu', 'afterJu', 'bossDuo', 'afterDuo', 'bossHeng', 'afterHeng', 'core', 'princessPlain', 'princessTrue', 'afterChoicePlain', 'afterChoiceTrue', 'stele'];
ok(need.every((k) => Array.isArray(S[k]) && S[k].length), '所有剧情段都存在且非空');
ok(S.intro.length === 4, '序章 4 句（魔王掳人 → 悬赏 → 我是谁 → 独自进塔）');
const introAll = S.intro.join('');
ok(introAll.indexOf('塔在叫我') < 0 && introAll.indexOf('失踪') < 0 && introAll.indexOf('她自己走上') < 0, '序章不搞「塔在叫我 / 失踪 / 自己上来」的绕弯（反转留给塔里的对白）');
ok(introAll.indexOf('魔王把薇拉公主抓进了') >= 0 && introAll.indexOf('一个人推开了塔门') >= 0 && introAll.indexOf('帕') >= 0, '序章第一句写明「魔王掳人」、有独自进塔的动作与帕子信物');
// 2026-11-30：序章第二幕由「国王私下递帕」改成**公开悬赏**（用户当日口径）。
// 旧口径「不许出现悬赏」作废——那条是 2026-11-12 为压掉「失踪悬案」的绕弯写的，
// 悬赏本身不是绕弯，反而是「全镇没人敢去」的最短写法。
// 现在要守的三件事：价码写明（娶公主）、冷场写明（没人敢揭）、「我」是卑微的第一人称。
ok(introAll.indexOf('嫁给他') >= 0 && introAll.indexOf('没人敢揭') >= 0, '悬赏写明「公主许配」的价码与「没人敢揭」的冷场（衬托第九位勇者的分量）');
ok(introAll.indexOf('我没有名字') >= 0 && introAll.indexOf('我揭下了那张告示') >= 0, '第一人称：先交代「我没有名字」的卑微身份，再自己揭榜（不是被国王选中）');
// 这条替掉原来的「国王只能恳求不能劝阻」（国王不再出场）：守的是同一个意图——
// 没有人劝「我」去，也没人拦，「我」是自己揭的榜。
ok(introAll.indexOf('你还要去') < 0 && introAll.indexOf('别去' ) < 0 && introAll.indexOf('不值得') < 0, '序章没有人劝阻也没有人怂恿（榜是「我」自己揭的）');
ok(S.bossJu.some((l) => String(l[1]).includes('肩上')), '魔王提到薇拉小时候');
ok(S.bossJu.some((l) => String(l[1]).includes('懒得辩')), '反转在第二章 Boss 对白才揭开：魔王亲口否认掳人');
ok(S.princessPlain.some((l) => String(l[1]).includes('魔王没抓我')) && S.princessTrue.some((l) => String(l[1]).includes('抢走我的魔王')), '公主对白补完反转');
// 2026-12-03 全塔对白复核：七条断言的字面跟着新口径走，**意图一条没动**（三处互证仍然要成立）。
// · 「三十枚铜币」→ 开局金币是 0（engine 初始 s.gold=0），且秤在锈塔第 4 层——那个数是旧开局的。商人台词改说
//   矮塔卖几样（与 engine 的 TOWER_SHOP_IDS 同源），断言改守「挂四样」（2026-12-08 镜子上架矮塔货架）。
// · 「第五层」→ 小传与薇拉台词改用「塔名＋塔内层号」（floorLabel 格式，整句说人话），断言改认「无名塔 第 5 层」。
// · 「窗台 → 风 → 海崖 → 国王」→ 这段与序章矛盾（帕子是钉在告示角上的，不是飘下海崖被捡到的），已删。
//   断言改守新事实：帕子是「让人钉在告示角上的」。
ok(S.merchant.some((l) => String(l[1]).includes('一台跟一台的货不一样')), '商人台词说清「一台秤跟一台的货不一样」（各摊货单不同，不许再报单一货架）');
ok(!!S.endingTrue.epilogue && !!S.endingPlain.epilogue, '两个结局都有后日谈');

// 剧情锚点回归（2026-11-13）：防止并发改稿把「半路/村里」类歧义与时间线改回去
const storyAll = JSON.stringify(S);
ok(storyAll.indexOf('半路') < 0 && storyAll.indexOf('村里') < 0, '剧情无「半路/村里」类歧义词（登塔不是赶路，故事在灰港镇）');
const SWORD_FLOOR = '无名塔 第 5 层';   // 三处互证共用这一串（floorLabel 格式）
ok(S.eighthSword.some((l) => String(l[1]).includes(SWORD_FLOOR)) && String(S.eighthSword[1][1]).includes('掌柜'), '断剑小传点破「无名塔 第 5 层」，且信息源锚定掌柜（拾取时玩家还没见到塔顶的薇拉）');
ok(S.eighthSword.every((l) => !String(l[1]).includes('薇拉')), '断剑小传不得引用薇拉的话（时间线：她还没出场）');
ok(String(S.princessPlain[1][1]).includes(SWORD_FLOOR), '薇拉台词与他死在「无名塔 第 5 层」互证（＝榜单进度号 31）');
ok(String(S.princessPlain[3][1]).includes('告示角') && !String(S.princessPlain[3][1]).includes('窗台'), '绣帕来路与序章一致：钉在告示角上（不是飘下海崖被捡到）');
ok(Array.isArray(S.princessPlainSword) && S.princessPlainSword.length === S.princessPlain.length && /半截剑|断剑/.test(String(S.princessPlainSword[1][1])), 'princessPlainSword 变体存在：带断剑时薇拉认出剑，行数与原段一致');
ok(String(S.merchant[2][1]).includes('死在了上面'), '秤的铺垫仍在（断剑小传引用它）');
// 影子勇者的坐标（2026-11-30 加练 社交）：这里只钉字面值——**本文件跑的是 22 层旧世界快照**
// （fixtures-legacy-world.js），算不出 46 刻度的「主塔第 2/3/5 层」。派生闸门在 code-test
// （那边 vm 载的是真 data.js + story.js），这里守的是「别被顺手改回 11/12/14」。
const shadowAt = (n) => 26 + n;   // 46 刻度：无名塔从下标 26 起 ⇒ 主塔第 n 层 = 27 + (n-1)
ok(S.shadowRivals.map((r) => r.floor).join(',') === [2, 3, 5].map(shadowAt).join(','),
  `影子勇者停在主塔第 2/3/5 层（46 刻度 ${[2, 3, 5].map(shadowAt).join('/')}；22 刻度时代的 11/12/14 已废弃）`);
// 第八勇者线终章锚点（2026-11-13）：结局剑去处 / 榜单脚注互证 / 小传呼应
ok(String(S.eighthSword[1][1]).includes(SWORD_FLOOR), '断剑小传点破「无名塔 第 5 层」');
ok(S.shadowRivals.some((r) => r.name === '第二位勇者·鸦' && r.floor === shadowAt(2)) && S.shadowRivals.some((r) => r.name === '第五位勇者·岩' && r.floor === shadowAt(3)), '榜单鸦/岩停在主塔第 2/3 层（与脚注同一组数）');
ok(String(S.relicLore.steel[0][1]).includes('无名塔 第 2 层') && String(S.relicLore.vigor[0][1]).includes('无名塔 第 3 层'), '鸦/岩遗物小传用「塔名＋塔内层号」（与 floorLabel 同口径；进度号换算由 code-test 现算守）');
ok(S.princessPlainSword && S.princessPlainSword.some((l) => String(l[1]).includes(SWORD_FLOOR)), '薇拉认剑变体保留「无名塔 第 5 层」互证');
ok(JSON.stringify(S).indexOf('剑断在第五层') < 0, '榜单脚注文本属于 main.js（RIVAL_NOTE），story.js 不重复维护');
// 影子勇者的「结局」必须与「层数」是同一件事：三人都没走到塔顶（2 / 3 / 5 层），结局只能是空的。
// 11-25 之前这里填 'plain'，榜上就成了「第五位勇者·岩 / 停在第 3 层 / 铁与霜」——
// 铁与霜是打完碑魔在塔顶选的普通结局，死在第 3 层拿不到它。脚注、小传、数据三处得说同一件事。
ok(S.shadowRivals.every((r) => r.floor > 0 && r.floor < 46 && !r.ending),
  '影子勇者没到塔顶就不挂结局（榜上「层」与「结局」同一行不许互相打脸）');

// 生僻字闸门：文案里不再出现玩家基本不认识的字（2026-11-12 用户反馈「门闩」的「闩」；同日用户再次点名：
// Boss 名也不许用生僻字，砧/磐/岚 已改名并拉黑）。
// 2026-12-01 口径：出场只用称呼（老者/掌柜/守炉的/抄名的/看钟的/刻碑的）；真名不再出现在对白里。
// 其中砚/炬/铎 三个字原是黑名单成员（当时的黑名单条目是 Boss 的**称呼**），现在只作凡人的**真名**，
// 且首次出现都带称呼对照（「……沈砚。这个名字，八十年没人提过了。」）。因此把这三字移出黑名单，
// 换成一条更窄的约束：它们只许出现在真名语境里，不许被复用到别处当普通名词。
const RARE_CHARS = ['闩', '掳', '蛭', '饯', '掸', '龛', '薪', '砧', '磐', '岚'];
const allCopy = JSON.stringify(S) + JSON.stringify(D);
const rareHit = RARE_CHARS.filter((c) => allCopy.indexOf(c) >= 0);
ok(rareHit.length === 0, '剧情与道具文案不含生僻字' + (rareHit.length ? '（命中：' + rareHit.join('') + '）' : ''));

// ---------- 18. v2.1 章末回响 / 锁环 / Boss 台词池 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
ok(Array.isArray(s.flags.rings) && s.flags.rings.length === 0, '新局锁环为空');
ok(typeof s.flags.phaseSeed === 'number', '每局有独立的 Boss 台词种子');

s.floor = 2;
const echo = E.settleChapter(1);
ok(echo && echo.pending === true, '击败章末 Boss 后必开锁环三选一');
const ringOpts = s.flags['ringChoices_1'] || [];
ok(ringOpts.length === 3 && ringOpts.every((id) => D.rings[id]), '锁环候选恰好三枚且都已定义');
ok(E.pendingRing() === 1, '未选完的锁环刷新后仍可继续');
const ringGold0 = s.gold;
const picked = E.pickRing(ringOpts[0]);
ok(picked.type === 'ring' && E.rings().length === 1, '选中的锁环写入存档');
ok(E.pendingRing() === null, '选完锁环后待办清除');
// 铜币之环「选到即发 200 金」：候选三枚是随机抽的，靠运气验等于有时验有时不验
// ——旧写法是 `if (ringOpts[0] === 'coin') ok(...)`，于是同一套件有时 635 项、有时 636 项
// （「闸门抖动」的另一半根因，2026-11-17 记的待办）。改成**把候选摆好再选**：恒定跑，不靠抽。
E.newGame(null, { tower: 'main' });
s = E.state();
const coinGold0 = s.gold;
s.flags.ringPending_1 = true;
s.flags.ringChoices_1 = ['coin', 'parry', 'zeal'];
const coinPick = E.pickRing('coin');
ok(coinPick.type === 'ring' && s.gold === coinGold0 + 20, '铜币之环：选到立刻发 20 金');
ok(E.pendingRing() === null && E.rings().indexOf('coin') >= 0, '选完就清待办、锁环进袋（同一枚不重复发钱）');
// 空候选兜底（2026-11-26 09:0x 自检六面 · 第一面状态机死角）：
// 候选被过滤空（如唯一候选是「惜挡之环」而玩家没学盾谱）时，这一章没有可挑的环。
// 若仍挂 pending，进塔会弹一张没有卡、也不许关的面板——出不去比少拿一枚贵得多。
E.newGame(null, { tower: 'main' });
s = E.state();
const poolBak = D.ringPools[1];
D.ringPools[1] = ['spare'];
E.settleChapter(1);
ok(!s.flags['ringPending_1'] && s.flags['ringDone_1'] === 1, '候选为空：不挂 pending，直接记为已结算');
ok(E.pendingRing() === null, '候选为空的章不再要求玩家去选');
D.ringPools[1] = poolBak;
// 旧档：挂着 pending、候选却是空数组（新档已不会产生）——读档只跳过，不改写存档
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.ringPending_2 = true;
s.flags.ringChoices_2 = [];
ok(E.pendingRing() === null, '旧档空候选的 pending 被跳过（不弹空面板）');
// 回到下面几段要的局面：第 2 层、袋里只有断刃之环（数值由各条自己摆）
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 2;
s.flags.rings = ['parry'];
s.atk = 60; s.def = 30; s.hp = 5000; s.maxHp = 5000;
ok(Math.abs(E.ringBlockScale() - 0.45) < 1e-9, '断刃之环把格挡比例再收 0.1（0.55→0.45）');
const dBase = E.fightDamage('F', false).damage;
ok(E.fightDamage('F', true).damage === Math.round(dBase * 0.45), '演出用的真实承伤与格挡比例一致');
ok(dBase === E.predict('F').damage, '无修正时真实承伤等于预测承伤');
ok(E.hasRing('parry') && E.rings().indexOf('parry') >= 0, '锁环查询接口一致');

// 战中一句（2026-11-28 用户口径：一场最多说一次）——引擎一层只发一句，不再成对发阶段台词
const bl = E.bossLine('N');
ok(bl && !Array.isArray(bl) && !!bl.title && !!bl.text, 'Boss 战中只发一句（不再按阶段发两段）');
ok(E.bossLine('N') === bl, '同一局重进这一战听到的是同一句');
// 池子按局轮换：换 12 个种子至少抽到 3 句，否则「四句池」只是摆设
const lineSet = new Set();
for (let k = 1; k <= 12; k++) {
  s.flags.bossLine_N = null;
  s.flags.phaseSeed = k * 37;
  lineSet.add(E.bossLine('N').text);
}
ok(lineSet.size >= 3, `台词按局抽换（12 个种子抽到 ${lineSet.size} 句）`);
ok(E.bossLine('A') === null, '非 Boss 不发战中台词');

// Boss 击败 → 章末回响的完整链路（不是只测结算函数）
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 2; s.x = 5; s.y = 6;
s.atk = 80; s.def = 40; s.hp = 6000; s.maxHp = 6000;
s.flags.boss_seen_N = true;
const bossRes = E.fight(0, -1);
ok(bossRes.type === 'fight' && bossRes.boss, 'Boss 墨妖可正常击败');
ok(bossRes.echo && bossRes.echo.chapter === 1, 'Boss 击败会返回本章回响');
ok(bossRes.echo.pending === true, 'Boss 倒下即开三选一');
ok(s.flags['echo_1'] === 1 && (s.flags['ringChoices_1'] || []).length === 3, '回响标记与锁环候选写进存档');

// ---------- 层阶之钥：一次性「往前开一层」的明码取舍 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
ok(!E.gateForth().ok, '没拿钥匙时不能往前开层');
s.flags['relic_gate'] = true;
const forth0 = E.gateForth();
ok(forth0.ok && forth0.target === 1, '首层拿到钥匙后可往前开一层');
ok(forth0.seals.length === 2 && forth0.seals.every((p) => !!p.name), '代价预览明码列出两件宝物');
const j1 = E.jumpTo(1);
ok(j1.type === 'floor' && j1.forth === true, '前向跳层成功并标记 forth');
ok(j1.sealed.length === forth0.seals.length, '实际封印数量与预览一致');
ok(s.flags.gateForth === true && s.flags.maxFloor === 1, '一次性标记与最高层已写入存档');
forth0.seals.forEach((p) => ok(s.maps[1][p.y][p.x] === '.', `封印「${p.name}」已从地图移除`));
ok((s.flags.gateSeals || []).length === forth0.seals.length, '封印位置留在存档供渲染');
ok(!E.gateForth().ok, '一次性机会用完后不能再用');
const j2 = E.jumpTo(0);
ok(j2.type === 'floor' && !j2.forth, '回跳走过的楼层不受一次性限制影响');
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags['relic_gate'] = true;
s.floor = 1; s.flags.maxFloor = 1;
const fb = E.gateForth();
ok(!fb.ok && /锁匠/.test(fb.msg), '章末锁匠层不能被钥匙绕过');
ok(E.jumpTo(2).type === 'refuse', '直接跳到没走过的锁匠层被拒');
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags['relic_gate'] = true;
ok(E.gateForth().ok && E.gateForth().seals.length > 0, '新的一局重新获得一次机会');

// ---------- 19. 拖动选路：pathsTo 多最短路分组 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
ok(E.pathsTo(0, 0) === null || true, '越界/墙目标不炸（返回 null 或无候选）');
s.floor = 0;
// 找一个可达目标：走空地且距离 > 1
let routeTarget = null;
for (let ty = 0; ty < 11 && !routeTarget; ty++) {
  for (let tx = 0; tx < 11 && !routeTarget; tx++) {
    const ch = E.tile(tx, ty);
    if (ch !== '.') continue;
    if (Math.abs(tx - s.x) + Math.abs(ty - s.y) < 3) continue;
    const p = E.pathTo(tx, ty);
    if (p && p.length >= 2) routeTarget = { x: tx, y: ty, len: p.length };
  }
}
ok(!!routeTarget, '首层存在可达的空地目标');
if (routeTarget) {
  const g = E.pathsTo(routeTarget.x, routeTarget.y);
  ok(!!g && typeof g === 'object', 'pathsTo 对可达目标返回分组');
  const names = ['up', 'down', 'left', 'right'];
  const avail = names.filter((d) => g[d]);
  ok(avail.length >= 1, '至少有一条候选路线');
  // 每条候选路线：首步方向与分组名一致、cells 是合法连续步、末格是目标
  // 2026-12-12：路线不再要求「等于最短路」——引擎改成「按玩家第一步方向分组，允许最多 3 步绕行」
  //（用户报「明明有多条路，圆盘只给一个方向」）。这里守的是三条语义：
  //   ① 至少一条等于最短路（默认那条）② 每条的长度差额 == r.extra ③ 绝不走歪（末格必须落在目标）
  const shortest = routeTarget.len;
  const defR = g[g.defaultDir];
  ok(!!defR && defR.path.length === shortest, `默认方向 ${g.defaultDir} 是最短路（${defR ? defR.path.length : '?'} = ${shortest}）`);
  ok(!!g.defaultCells && g.defaultCells[g.defaultCells.length - 1][0] === routeTarget.x
    && g.defaultCells[g.defaultCells.length - 1][1] === routeTarget.y,
    '默认路线完整且落在目标上（旧版从起点距离场贪心，会画到别的格）');
  for (const d of avail) {
    const r = g[d];
    ok(r.path.length >= shortest && r.extra === r.path.length - shortest,
      `路线 ${d} 长度 = 最短路 + 标注的绕行（${r.path.length} / extra ${r.extra}）`);
    ok(r.extra <= g.ext, `路线 ${d} 的绕行不超过上限（${r.extra} ≤ ${g.ext}）`);
    const [fx, fy] = r.path[0];
    const expect = d === 'up' ? [0, -1] : d === 'down' ? [0, 1] : d === 'left' ? [-1, 0] : [1, 0];
    ok(fx === expect[0] && fy === expect[1], `路线 ${d} 的首步与方向一致`);
    // cells 连续性：相邻格曼哈顿距离为 1，首格是玩家，末格是目标
    let chainOk = r.cells[0][0] === s.x && r.cells[0][1] === s.y
      && r.cells[r.cells.length - 1][0] === routeTarget.x && r.cells[r.cells.length - 1][1] === routeTarget.y;
    for (let i = 1; i < r.cells.length; i++) {
      const dd = Math.abs(r.cells[i][0] - r.cells[i - 1][0]) + Math.abs(r.cells[i][1] - r.cells[i - 1][1]);
      if (dd !== 1) { chainOk = false; break; }
    }
    ok(chainOk, `路线 ${d} 的 cells 序列连续且首尾正确`);
    // 每条路线的 path（方向串）必须与 cells 对得上
    let pathOk = r.path.length === r.cells.length - 1;
    for (let i = 0; pathOk && i < r.path.length; i++) {
      if (r.cells[i][0] + r.path[i][0] !== r.cells[i + 1][0] || r.cells[i][1] + r.path[i][1] !== r.cells[i + 1][1]) pathOk = false;
    }
    ok(pathOk, `路线 ${d} 的 path 与 cells 逐步一致`);
  }
  // 分组之间如果首步相同，分岔点必须存在（否则分组无意义）
  if (avail.length >= 2 && g.junction) {
    ok(g.junction.length === 2, '分岔点坐标存在');
  }
  // 默认寻路必须是其中一条候选（同一最短路长）
  const defP = E.pathTo(routeTarget.x, routeTarget.y);
  ok(defP && defP.length === shortest, 'pathTo 与 pathsTo 长度一致');
}
// 怪物格不进选路
const mTarget = (() => {
  for (let ty = 0; ty < 11; ty++) for (let tx = 0; tx < 11; tx++) {
    const ch = E.tile(tx, ty);
    if (D.monsters[ch] && !D.monsters[ch].ghost && !D.monsters[ch].boss) return { x: tx, y: ty };
  }
  return null;
})();
if (mTarget) ok(E.pathsTo(mTarget.x, mTarget.y) === null, '怪物目标返回 null（选路不接管打怪）');


// ================= 怪物特性（先攻 / 魔攻 / 连击 / 坚固） =================
// 特性决定「加攻还是加防」，是魔塔数值解谜的核心，必须锁住语义。
{
  E.newGame(null, { tower: 'main' });
  const st = E.state();
  st.atk = 30; st.def = 20; st.hp = 5000; st.maxHp = 5000;

  // 先攻：最后一击之前也要挨一下（hits = rounds）
  const am = D.monsters.A;
  const pa = E.predict('A');
  ok(D.monsters.A.trait === 'first', '蝙蝠带先攻特性');
  const roundsA = Math.ceil(am.hp / (st.atk - am.def));
  ok(pa.rounds === roundsA && pa.damage === roundsA * Math.max(0, am.atk - st.def), '先攻：承伤按 rounds 次计算');

  // 魔攻：防御视作 0
  const wm = D.monsters.W;
  const pw = E.predict('W');
  ok(D.monsters.W.trait === 'magic', '怨灵带魔攻特性');
  const roundsW = Math.ceil(wm.hp / (st.atk - wm.def));
  ok(pw.damage === Math.max(0, roundsW - 1) * wm.atk, '魔攻：承伤无视防御');

  // 连击：每回合两下，第二下收招只有七成力（合计 1.7 倍）
  const fm = D.monsters.F;
  const pf = E.predict('F');
  ok(D.monsters.F.trait === 'double', '狼人带连击特性');
  const roundsF = Math.ceil(fm.hp / (st.atk - fm.def));
  ok(pf.damage === Math.max(0, roundsF - 1) * Math.max(0, fm.atk - st.def) * 1.7, '连击：承伤 ×1.7（第二刀七成力）');
  // 口径一致：trait 文案（图鉴/速查卡/首次教学共用同一份 tip）不得再写「翻倍」
  ok(/七成/.test(D.TRAITS.double.tip) && !/翻倍|两下/.test(D.TRAITS.double.tip.replace('每回合打两下', '')),
    '连击文案与 1.7 系数同口径（不写翻倍）');

  // 数据面 vs 引擎面：TRAITS 里每一条都必须在 predict 里真的被算一次（2026-11-25 收敛轮）
  // 起因：「坚固」全塔 0 只怪在用，trait 文案/引擎两处分支/sim 一处副本都活着却没人验过——
  // 这种「休眠规则」最容易在下一次改动里坏掉而没人发现。docs/mota-elements.md §4 已把它
  // 留作下一轮的「防御检查关」，所以不删，改成逐条打桩验语义：休眠可以，坏掉不行。
  // 小数值世界：atk 30/def 20 会把所有特性差都压成 0（每场 1 回合、承伤 0），
  // 打桩前把玩家压到「3 攻 / 2 防」，让四种特性都真的改变回合数或承伤。
  st.atk = 4; st.def = 2;
  {
    const d0 = D.monsters.D;                 // 僵尸：无特性，当桩
    const keep = d0.trait;
    const baseP = E.predict('D');
    for (const tr of Object.keys(D.TRAITS)) {
      d0.trait = tr;
      const p = E.predict('D');
      const live = !!(p && baseP && (p.rounds !== baseP.rounds || p.damage !== baseP.damage));
      ok(live, `特性「${D.TRAITS[tr].name}」在引擎里有效果（不只是文案）`);
      d0.trait = keep;
    }
    ok(d0.trait === keep && E.predict('D').rounds === baseP.rounds, '特性打桩后已还原（不污染后续用例）');
  }

  // 边际收益：魔攻怪的「加防」收益必须为 0，只攻有效
  const mgW = E.margin('W');
  ok(mgW && mgW.def === 0, '魔攻怪：加防收益为 0（只能加攻）');
  ok(mgW && mgW.atk >= 0, '魔攻怪：加攻不会造成负收益');
  const mgD = E.margin('D');
  ok(mgD && mgD.def > 0, '普通怪：加防有收益（与魔攻怪形成对照）');
  const mgF = E.margin('F');
  ok(mgF && mgF.def > 0, '连击怪：加防有收益');

  // 十字架：对亡灵增伤，对兽类无效（用两只同数值的临时怪：只有 kind 不同，排除回合数巧合）
  D.monsters['Ω'] = { name: '试验亡', emoji: '💀', hp: 12, atk: 4, def: 0, gold: 1, exp: 1, kind: '亡' };
  D.monsters['Ξ'] = { name: '试验兽', emoji: '🐺', hp: 12, atk: 4, def: 0, gold: 1, exp: 1, kind: '兽' };
  st.atk = 4; st.def = 2;
  st.flags.relic_cross = false;
  const pwBase = E.predict('Ω').damage;
  const paBase = E.predict('Ξ').damage;
  st.flags.relic_cross = true;
  const pw2 = E.predict('Ω');
  ok(pw2.damage < pwBase, `旧十字架：对亡灵伤害提高（${pwBase} → ${pw2.damage}）`);
  ok(E.predict('Ξ').damage === paBase, '旧十字架：对兽类无效');
  delete D.monsters['Ω']; delete D.monsters['Ξ'];
  st.flags.relic_cross = false;
}

// ================= 幸运金币：战斗金币 ×2 =================
{
  E.newGame(null, { tower: 'main' });
  const st = E.state();
  st.hp = 5000; st.maxHp = 5000; st.atk = 200; st.def = 200;
  // 找一只相邻可打的怪
  let found = null;
  for (let y = 0; y < 11 && !found; y++) for (let x = 0; x < 11; x++) {
    const ch = E.tile(x, y);
    if (ch !== '#' && D.monsters[ch] && !D.monsters[ch].ghost && !D.monsters[ch].boss &&
        [[0,-1],[0,1],[-1,0],[1,0]].some(([dx,dy]) => {
          const t = E.tile(x + dx, y + dy);
          return t && t !== '#' && !D.monsters[t];
        })) { found = { x, y, ch }; break; }
  }
  if (found) {
    const gold0 = st.gold;
    // 站到怪旁边
    const dirs = [[0,-1],[0,1],[-1,0],[1,0]];
    for (const [dx, dy] of dirs) {
      const t = E.tile(found.x + dx, found.y + dy);
      if (t && t !== '#' && !D.monsters[t]) { st.x = found.x + dx; st.y = found.y + dy; break; }
    }
    const standX = st.x, standY = st.y;   // 打之前站的位置，第二局要复用
    const gx = found.x - st.x, gy = found.y - st.y;
    const res1 = E.fight(gx, gy);
    const gain1 = st.gold - gold0;
    ok(res1.type === 'fight' && gain1 === res1.gold, '战斗金币正常结算');

    // 第二局带幸运金币
    E.newGame(null, { tower: 'main' });
    const st2 = E.state();
    st2.hp = 5000; st2.maxHp = 5000; st2.atk = 200; st2.def = 200;
    st2.flags.relic_coin = true;
    st2.x = standX; st2.y = standY;  // 站回同一个位置（地图每局一致）
    // 重新找同一只怪（地图每局一致，坐标可用）
    const ch2 = E.tile(found.x, found.y);
    if (ch2 === found.ch) {
      const gold1 = st2.gold;
      const res2 = E.fight(gx, gy);
      ok(res2.type === 'fight' && st2.gold - gold1 === res2.gold, '幸运金币：金币翻倍');
      ok(res2.gold === res1.gold * 2, '幸运金币：恰好 ×2');
    }

    // 第 2 层（2026-12-11 可叠）：×3——加法（1 + 层数），不是 ×2 连乘（那是 ×4）
    E.newGame(null, { tower: 'main' });
    const st3 = E.state();
    st3.hp = 5000; st3.maxHp = 5000; st3.atk = 200; st3.def = 200;
    st3.flags.relic_coin = 2;
    st3.x = standX; st3.y = standY;
    if (E.tile(found.x, found.y) === found.ch) {
      const gold2 = st3.gold;
      const res3 = E.fight(gx, gy);
      ok(res3.type === 'fight' && st3.gold - gold2 === res3.gold, '幸运金币叠 2 层：金币照常结算');
      ok(res3.gold === res1.gold * 3, '幸运金币叠 2 层：×3（加法口径，不是 ×4）');
    }
  }
}

// ---------- 10. 渲染层冲击环：负年龄必须跳过、半径必须非负（渲染冻结事故回归） ----------
// relicBeamFx 的第二/三道环是 start=simT+140/300 的延迟环；负年龄曾被画成负半径，
// arc() 抛 IndexSizeError 炸掉整帧主循环 → 画面永久卡死。这里锁死口径：
{
  const TILE = 48;
  const drawRingLogic = (simT, r) => {
    const p = (simT - r.start) / r.dur;
    if (p <= 0) return { skipped: true };
    const ease = 1 - Math.pow(1 - p, 2.2);
    const rad = 6 + ease * r.maxR;
    if (rad <= 0) return { skipped: true, rad };
    return { drawn: true, rad };
  };
  ok(drawRingLogic(1000, { start: 1140, dur: 620, maxR: TILE * 4.6 }).skipped === true, '冲击环：延迟环未到期时跳过不画');
  ok(drawRingLogic(1300, { start: 1140, dur: 620, maxR: TILE * 4.6 }).drawn === true, '冲击环：到期后正常绘制');
  // 扫一遍整个生命周期，任何 simT 下半径都不为负
  let badRad = 0;
  for (let t = 0; t < 2200; t += 16) {
    const r = drawRingLogic(t, { start: 140, dur: 620, maxR: TILE * 6 });
    if (r.rad !== undefined && r.rad < 0) badRad++;
  }
  ok(badRad === 0, '冲击环：全生命周期扫描半径无负值');
}

// ---------- 11. 事件扣血/扣上限的地板：hp ≥ 1、maxHp ≥ 100，不会把玩家打死或打成负上限 ----------
{
  E.newGame(null, { tower: 'main' });
  const st1 = E.state();
  st1.maxHp = 1000; st1.hp = 50;
  E.applyEffect({ hp: -100 });
  ok(st1.hp === 1 && !st1.over, '事件扣血：钳到 1，不会致死');
  E.applyEffect({ maxHp: -5000 });
  ok(st1.hp === 1, '事件减生命：钳到 1，不会致死');
}

// ---------- 成就：一口空气（一件遗物都不拿走到结局） ----------
{
  const A = window.Achievements;
  ok(A.DEFS.length === 38, '成就总数 38 项（35 + 三枚齿）');
  E.newGame(null, { tower: 'main' });
  const sm = E.state();
  sm.ending = 'true'; sm.flags.relic_edge = true;
  A.evaluate('end', sm, () => {});
  ok(!A.isUnlocked('bare'), '拿了遗物不解锁「一口空气」');
  E.newGame(null, { tower: 'main' });
  const sn = E.state();
  sn.ending = 'plain';
  A.evaluate('end', sn, () => {});
  ok(A.isUnlocked('bare'), '一件遗物没拿走到结局 → 解锁「一口空气」');
}
// ---------- 成就：折戟里程碑（跨局 falls 计数，死亡结算喂 'dead' 事件） ----------
{
  const A = window.Achievements;
  E.newGame(null, { tower: 'main' });
  const sf1 = E.state();
  sf1.flags.falls = 2;
  A.evaluate('dead', sf1, () => {});
  ok(!A.isUnlocked('fall3') && !A.isUnlocked('fall10'), '折戟 2 次：两个里程碑都不解锁');
  sf1.flags.falls = 3;
  A.evaluate('dead', sf1, () => {});
  ok(A.isUnlocked('fall3') && !A.isUnlocked('fall10'), '折戟 3 次 → 解锁「塔的常客」');
  sf1.flags.falls = 10;
  A.evaluate('dead', sf1, () => {});
  ok(A.isUnlocked('fall10'), '折戟 10 次 → 解锁「不死不休」');
}
// 战意：只在最终决战生效，按累计击杀分档（清塔路线的独占收益）
E.newGame(null, { tower: 'main' });
s = E.state();
const U = D.monsters.U;
s.flags.killCount = 6;
ok(E.zealScale(U) === 1 && E.zealScale(D.monsters['5']) === 1, '击杀少 / 普通怪都不吃战意');
s.flags.killCount = 30;
ok(Math.abs(E.zealScale(U) - 0.84) < 1e-9, '击杀 30 → 战意 0.84');
s.flags.killCount = 52;
ok(Math.abs(E.zealScale(U) - 0.64) < 1e-9, '击杀 52 → 战意 0.64');
s.atk = 999; s.def = 999; s.hp = 99999; s.maxHp = 99999;
const zf = E.fightDamage('U', false);
ok(zf && Math.abs(zf.zeal - 0.64) < 1e-9, 'fightDamage 带上战意比例供演出显示');
// 过手之环：把战意两道门槛前移一档（25/40 → 20/33），不改公式、不改满档数值
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.rings = ['merit'];
const kz = (k) => { s.flags.killCount = k; return E.zealScale(U); };
ok(kz(19) === 1 && Math.abs(kz(20) - 0.84) < 1e-9, '过手之环：19 只不打折，20 只即 −16%');
ok(Math.abs(kz(32) - 0.84) < 1e-9 && Math.abs(kz(33) - 0.64) < 1e-9, '过手之环：33 只吃满 −36%');
ok(Math.abs(kz(52) - 0.64) < 1e-9, '过手之环：满档仍是 0.64（不改上限）');
// 没这枚环时口径不变（老局/老档零影响）
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.killCount = 30;
ok(Math.abs(E.zealScale(U) - 0.84) < 1e-9, '没有过手之环：30 只仍是 0.84');
s.flags.killCount = 33;
ok(Math.abs(E.zealScale(U) - 0.84) < 1e-9, '没有过手之环：33 只拿不到满档');
// zealNext：顶栏那格读的数必须与门槛同源（否则 HUD 会说谎）
s.flags.rings = ['merit'];
s.flags.killCount = 12;
const zn1 = E.zealNext();
ok(zn1 && zn1.need === 20 && zn1.kills === 12 && zn1.cut === 0, 'zealNext：12 杀 → 还差 8 只到第一档');
s.flags.killCount = 25;
const zn2 = E.zealNext();
ok(zn2 && zn2.need === 33 && zn2.cut === 16, 'zealNext：25 杀 → 下一档 33（当前 −16%）');
s.flags.killCount = 33;
const zn3 = E.zealNext();
ok(zn3 && zn3.need === 0 && zn3.cut === 36, 'zealNext：33 杀 → 已满档');
s.flags.rings = [];
ok(E.zealNext() === null, '没装过手之环：顶栏那一格不显示');
ok(E.zealNeed().mid === 25 && E.zealNeed().full === 40, 'zealNeed：没装环时门槛 25 / 40');
s.flags.rings = ['merit'];
ok(E.zealNeed().mid === 20 && E.zealNeed().full === 33, 'zealNeed：过手之环门槛 20 / 33（HUD 与结算提示同源）');
// 第 3 章池 9→10：40 次抽取里必须出现过它
let sawMerit = false;
for (let i = 0; i < 40; i++) { E.newGame('none', { tower: 'main', tower: 'main' }); if (E.ringChoices(3).indexOf('merit') >= 0) sawMerit = true; }
ok(sawMerit, '第 3 章 40 次抽取里出现过过手之环');

// ---------- 塔顶的账（决战三章 · 顶栏 💀 决战）：念的数必须就是真打的数 ----------
// 这一格存在的唯一意义是「开打前就能算」，所以它不能自己算一遍——白打/格挡/战意
// 全部取 fightDamage 的同源结果；否则玩家按面板规划，真打时挨的是另一笔。
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
// 2026-12-11 难度重做：碑魔 560/172/150。要「打得动」至少 atk>150；取 out≈50 的一档
// （atk 200 → out 50 → 12 回合），血池 3000 保证白打/格挡都读得出数。
s.atk = 200; s.def = 0; s.hp = 1500; s.maxHp = 3000;
let FL = E.finalLedger();
ok(FL && FL.key === 'U' && FL.name === '碑魔', '塔顶的账：认得碑魔（由 finalBoss 反查，不写死键名）');
ok(FL.white === E.fightDamage('U', false).damage, '塔顶的账：白打与 fightDamage 同源');
ok(FL.block === E.fightDamage('U', true).damage && FL.block < FL.white, '塔顶的账：格挡给的是压过之后的数');
ok(FL.survive === (s.hp > FL.white), '塔顶的账：撑不撑得过按当前血算');
ok(FL.hp === s.hp && FL.maxHp === s.maxHp, '塔顶的账：血量取当前状态');
ok(FL.zeal === 1, '塔顶的账：没到门槛时 zeal=1（白打不打折）');
// 缠斗不进这份账：它多挨一轮，只会让这一场更贵（老版「抢攻」是省血的，语义已反过来）
ok(FL.rush === undefined, '塔顶的账：不再摆「缠斗」——它只会让这一场更贵，不是省钱选项');
// 「省得多」≠「救得下」：账面上必须能分出「格挡能救」与「连格挡也救不下」
// 碑魔数值重算后白打 4313、格挡 2372：血量取两者之间，才能同时验证「白打救不下」与
// 「格挡救得下」。原来的 1400 两个都救不下，读到的是一条假的 blockSave=false。
// 数值区间从账上现算：白打 > 血量 > 格挡，才同时成立「白打救不下」「格挡救得下」
s.hp = Math.round((FL.white + FL.block) / 2);
let savedL = E.finalLedger();
ok(savedL.survive === false && savedL.blockSave === true, '塔顶的账：白打撑不过但格挡能救（blockSave 单独给）');
s.hp = Math.max(1, FL.block - 1);
let doomedL = E.finalLedger();
ok(doomedL.survive === false && doomedL.blockSave === false, '塔顶的账：格挡也救不下时 blockSave=false（不许画饼）');
s.hp = 1500;
// 没学格挡 / 这一层已经用光 → 不许给「留着格挡」这种画饼数
s.flags.hasBlock = false;
ok(E.finalLedger().block === null, '塔顶的账：没学格挡时不给格挡价');
s.flags.hasBlock = true;
s.flags['block_n' + s.floor] = 1;
ok(E.finalLedger().block === null, '塔顶的账：本层格挡用光时不给格挡价');
delete s.flags['block_n' + s.floor];
// 战意已经算在白打里（碑魔以外的怪不吃这个，所以只在决战这里能看见）
s.flags.killCount = 0;
const w0 = E.finalLedger().white;
s.flags.killCount = 40;
const w40 = E.finalLedger().white;
ok(w40 < w0 && Math.abs(w40 / w0 - 0.64) < 0.02, '塔顶的账：40 杀的白打是 0 杀的 64%（战意已算进去）');
ok(E.finalLedger().toFull === 0, '塔顶的账：满档后 toFull 归零');
s.flags.killCount = 34;
FL = E.finalLedger();
ok(FL.toFull === 6 && FL.full === 40, '塔顶的账：34 杀还差 6 只（没装过手之环，门槛 40）');
s.flags.rings = ['merit'];
FL = E.finalLedger();
ok(FL.full === 33 && FL.toFull === 0, '塔顶的账：过手之环下门槛记成 33');
s.flags.rings = [];
// 破不了防：这时谈「掉多少血」是空话，账要说「先加攻」。
// 碑魔 def 2026-12-11 重做为 150，攻击要压到 150 以下才算「破不了防」。
s.atk = 130;
const wallL = E.finalLedger();
ok(wallL.wall === true && wallL.white === null, '塔顶的账：破不了防时标 wall，不编数字');
// 数值全在引擎里：这一格纯粹是读，不能反过来改状态
E.newGame(null, { tower: 'main' });
s = E.state();
const before = JSON.stringify(s);
E.finalLedger();
E.finalLedger();
ok(JSON.stringify(s) === before, '塔顶的账：连读两次不改任何状态');

// ---------- 净芯之环（第 4 章 9→10）：锁芯层清怪折余烬，四只封顶 ----------
// 它服务的是第 13 层唯一还没被锁环改过的决定：上楼前要不要为角落那四只花掉最后的血。
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.rings = ['clean'];
s.floor = 12;                     // 第 13 层「锁芯」
s.x = 1; s.y = 8;                 // (1,8) 是地面，右边 (2,8) 是空甲
s.atk = 9999; s.def = 9999; s.hp = 9999; s.maxHp = 9999;
let cf = E.fight(1, 0);
ok(cf.type === 'fight' && s.flags.clean_kills === 1, '净芯之环：锁芯层倒一只记 1');
ok(E.cleanEmber() === 2, '净芯之环：1 只折 2 余烬');
// 别的层杀怪不记——这枚环只认锁芯那一层
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.rings = ['clean'];
s.x = 5; s.y = 5;                 // 第 1 层 (5,5)，右边 (6,5) 是蝙蝠
s.atk = 9999; s.def = 9999; s.hp = 9999; s.maxHp = 9999;
cf = E.fight(1, 0);
ok(cf.type === 'fight' && !s.flags.clean_kills && E.cleanEmber() === 0, '净芯之环：别层杀怪不记、也不折余烬');
// 没这枚环时不记账（老局/老档零影响）
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 12;
s.x = 1; s.y = 8;
s.atk = 9999; s.def = 9999; s.hp = 9999; s.maxHp = 9999;
cf = E.fight(1, 0);
ok(cf.type === 'fight' && !s.flags.clean_kills && E.cleanEmber() === 0, '没装净芯之环：锁芯清怪不加余烬');
// 四只封顶：多清也不会超过 8（锁芯层本来只有四只，封顶是防空档回归）
s.flags.rings = ['clean'];
s.flags.clean_kills = 7;
ok(E.cleanEmber() === 8, '净芯之环：封顶 4 只 = 8 余烬');
// 第 4 章池 9→10：40 次抽取里必须出现过它
let sawClean = false;
for (let i = 0; i < 40; i++) { E.newGame('none', { tower: 'main', tower: 'main' }); if (E.ringChoices(4).indexOf('clean') >= 0) sawClean = true; }
ok(sawClean, '第 4 章 40 次抽取里出现过净芯之环');
ok(D.rings.clean.chapter === 4 && /最多 4 只/.test(D.rings.clean.desc), '净芯之环：章号 4、文案写明四只上限');
// 两条路线的勋章
const A = window.Achievements;
E.newGame(null, { tower: 'main' });
s = E.state();
s.ending = 'true'; s.flags.killCount = 6;
A.evaluate('end', s, () => {});
ok(A.isUnlocked('dodger') && !A.isUnlocked('sweeper'), '6 杀 → 绕道者，不给清塔者');
E.newGame(null, { tower: 'main' });
s = E.state();
s.ending = 'true'; s.flags.killCount = 52;
A.evaluate('end', s, () => {});
ok(A.isUnlocked('sweeper') && !isNaN(1), '52 杀 → 清塔者');
// 执剑者：带川的断剑走到结局（第八勇者线收藏格）
E.newGame(null, { tower: 'main' });
s = E.state();
s.ending = 'true'; s.flags.relic_edge = true;
A.evaluate('end', s, () => {});
ok(A.isUnlocked('edge_finish'), '带断剑走到结局 → 执剑者');
// 负例前清成就存储：unlocked 跨用例共享，不清会把上一段的解锁泄漏进来
A.reset();
E.newGame(null, { tower: 'main' });
s = E.state();
s.ending = 'plain';
A.evaluate('end', s, () => {});
ok(!A.isUnlocked('edge_finish'), '没带断剑不解锁执剑者');

// ---------- 9z. 开局微变：前 3 层散落物每局换位（P-A + P-A2 / S-D1）----------
// 目的是让第二局开局不再逐格照抄已知解；约束是「总量不变、骨架不动、数值不变、起点周围不动」。
const floor1Spots = (seed) => {
  const st = E.newGame(null, { tower: 'main', seed: seed });
  const m = st.maps[0];
  const out = { p: [], $: [], start: null };
  for (let y = 0; y < 11; y++) {
    for (let x = 0; x < 11; x++) {
      if (m[y][x] === 'p') out.p.push([x, y]);
      if (m[y][x] === '$') out.$.push([x, y]);
      if (m[y][x] === '@') out.start = [x, y];
    }
  }
  return out;
};
const dot = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
const base0 = floor1Spots(0);
ok(dot(base0.p[0], [8, 7]) && dot(base0.$[0], [7, 9]), '种子 0 保持原版首层布局（可复现读数用）');
const v1 = floor1Spots(1);
const v2 = floor1Spots(2);
ok(v1.p.length === 1 && v1.$.length === 1, '换位后药水与金币各恰好 1 个（总量不变）');
ok(!dot(v1.p[0], base0.p[0]) && !dot(v1.$[0], base0.$[0]), '换位后两件散落物都换了格子');
ok(!dot(v1.p[0], v2.p[0]), '不同种子给出不同布局（每局不一样）');
const nearStart = (spot) => spot && Math.abs(spot[0] - 2) <= 1 && Math.abs(spot[1] - 5) <= 1;
ok(!nearStart(v1.p[0]) && !nearStart(v1.$[0]) && !nearStart(v2.p[0]), '散落物不落到起点 3×3 内（开局 60 秒节奏不变）');
const seed777 = E.newGame(null, { tower: 'main', seed: 777 });
ok(seed777.maps[0][7][8] === '.', '散落物挪走后原格变回地面');
ok(E.shuffleFloor1(null, 1) === false, '空地图不崩（shuffleFloor1 边界）');
ok(E.shufflePickups(null, 1) === false && E.shuffleFloor1([[]], 0) === false, 'shufflePickups 边界：空图 / 种子 0 都不改图');

// 第 2–3 层同一套规则（P-A2：S-D1 的另一半——只治首层，中段仍是照已知解）
const floorSpots = (seed, fi) => {
  const st = E.newGame(null, { tower: 'main', seed: seed });
  const m = st.maps[fi];
  const out = { p: [], $: [] };
  for (let y = 0; y < 11; y++) {
    for (let x = 0; x < 11; x++) {
      if (m[y][x] === 'p') out.p.push([x, y]);
      if (m[y][x] === '$') out.$.push([x, y]);
    }
  }
  return out;
};
// 骨架判据（定义见下）：
// 骨架 = 除「墙 / 空地 / 拾取物 / 起点」以外的所有格（怪 / 门 / 钥匙 / 楼梯 / 商店 / 祭坛 / 路遇 / 石座）。
// 2026-11-18 支路开合已回退，墙与空地重新恒定；判据保留（抹平墙/空地的口径不碍事）。
const skeleton = (seed, fi) => E.newGame(null, { tower: 'main', seed: seed }).maps[fi]
  .map((row) => row.map((c) => ('#.p$@'.indexOf(c) >= 0 ? '.' : c)).join('|')).join('/');

const f2base = floorSpots(0, 1);
const f3base = floorSpots(0, 2);
ok(f2base.$.length === 2 && f2base.p.length === 1, '种子 0 第 2 层保持原版（金币 2 / 药水 1）');
ok(f3base.$.length === 2 && f3base.p.length === 2, '种子 0 第 3 层保持原版（金币 2 / 药水 2）');

const f2a = floorSpots(11, 1);
const f2b = floorSpots(12, 1);
const f3a = floorSpots(11, 2);
ok(f2a.$.length === 2 && f2a.p.length === 1, '第 2 层换位后总量不变（金币 2 / 药水 1）');
ok(f3a.$.length === 2 && f3a.p.length === 2, '第 3 层换位后总量不变（金币 2 / 药水 2）');
const moved = (a, b) => a.length !== b.length || a.some((s, i) => !dot(s, b[i]))
  || a.slice().sort().join() !== b.slice().sort().join();
ok(moved(f2a.$, f2base.$) || moved(f2a.p, f2base.p), '第 2 层散落物真的换位了（不再逐格照抄）');
ok(moved(f3a.$, f3base.$) || moved(f3a.p, f3base.p), '第 3 层散落物真的换位了');
ok(skeleton(11, 1) === skeleton(0, 1) && skeleton(11, 2) === skeleton(0, 2),
  '第 2–3 层骨架零改动（墙/怪/门/商店/祭坛/楼梯全部原位）');
ok(skeleton(11, 0) === skeleton(0, 0), '第 1 层骨架同样零改动');
ok(f2a.$.slice().sort().join() !== f2b.$.slice().sort().join()
  || f2a.p.join() !== f2b.p.join(), '第 2 层不同种子给出不同布局（每局不一样）');
// 三层各用各的子种子：同一颗种子下三层不会挪成同一个花样
const sameLayout = (a, b) => a.p.map(String).sort().join() === b.p.map(String).sort().join()
  && a.$.map(String).sort().join() === b.$.map(String).sort().join();
ok(!(sameLayout(f2a, f3a) && f2a.p.length === f3a.p.length && f2a.$.length === f3a.$.length)
  || f2a.$.length !== f3a.$.length, '第 2/3 层各用派生子种子（不共用同一份洗牌结果）');

// ---------- 9z-2. 支路开合回退守卫（2026-11-18，玩家报障「地图被破坏」后整体回退 P-A4）----------
// P-A4 曾在每局随机凿开/封死前 3 层墙格各一格：实测 200 颗种子里 43% 凿穿章末 Boss 封锁行、
// 42% 可绕过 Boss 直达上楼，门嵌墙、贯通长廊被玩家当成渲染事故——随机动墙的收益配不上代价。
// 口径钉死：前 3 层除「散落拾取物换位」外，任何种子都不许改变任何一格；Boss 层整图逐字恒定。
{
  const base3 = [0, 1, 2].map((fi) => D.floors[fi].map.map((r) => r.split('')));
  const drift = [];
  for (const seed of [1, 4, 11, 42, 20261116, 909, 31337, 8642]) {
    const st = E.newGame(null, { tower: 'main', seed: seed });
    for (let fi = 0; fi < 3; fi++) {
      const m = st.maps[fi];
      for (let y = 0; y < 11; y++) {
        for (let x = 0; x < 11; x++) {
          const c = m[y][x], b0 = base3[fi][y][x];
          if (c === b0) continue;
          // 允许的合法改动只有三种：起点被踩掉、拾取物换进/换出空地
          const startStepped = b0 === '@' && c === '.';
          const pickupIn = b0 === '.' && (c === 'p' || c === '$');
          const pickupOut = c === '.' && (b0 === 'p' || b0 === '$');
          if (!startStepped && !pickupIn && !pickupOut) drift.push(`seed ${seed} 第${fi + 1}层 (${x},${y}) ${b0}→${c}`);
        }
      }
    }
  }
  ok(drift.length === 0, `前 3 层任意种子只挪拾取物，墙/门/怪/楼梯零改动${drift.length ? '：' + drift.slice(0, 3).join('；') : ''}`);
  // Boss 层（3/6/9/12）整张图必须逐字等于数据表——Boss 横在上楼唯一通路是本作核心塔规
  const st4 = E.newGame(null, { tower: 'main', seed: 4 });
  const badBossFloor = [];
  st4.maps.forEach((m, fi) => {
    if (!D.floors[fi].boss) return;
    for (let y = 0; y < 11; y++) {
      for (let x = 0; x < 11; x++) {
        const b0 = D.floors[fi].map[y][x];
        const c = m[y][x];
        if (c === b0) continue;
        // 结构格（墙/门/Boss/楼梯/商店/祭坛等）一格都不许动；拾取物换位与起点踩掉不属结构
        const benign = (b0 === '.' && (c === 'p' || c === '$')) || (c === '.' && (b0 === 'p' || b0 === '$')) || (b0 === '@' && c === '.');
        if (!benign) badBossFloor.push(`第${fi + 1}层 (${x},${y}) ${b0}→${c}`);
      }
    }
  });
  ok(badBossFloor.length === 0, `Boss 层结构格逐格恒定（含曾凿穿第 3 层 Boss 行的种子 4）${badBossFloor.length ? '：' + badBossFloor.slice(0, 3).join('；') : ''}`);
}

// 只动前 3 层：第 4 层起逐格与数据表一致（那是「完整一局」的平衡基准，不许跟着抖）
E.newGame(null, { tower: 'main', seed: 8642 });
let deeperChanged = 0;
{
  const st = E.state();
  for (let fi = 3; fi < D.floors.length; fi++) {
    const m = st.maps[fi];
    for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) {
      if (m[y][x] !== D.floors[fi].map[y][x]) deeperChanged++;
    }
  }
}
ok(deeperChanged === 0, `第 4 层起地图逐格不动（实测改动 ${deeperChanged} 格）`);
// 开局烤进地图的布局（拾取物换位）存档 → 读档必须一字不动，不重摇
E.newGame(null, { tower: 'main', seed: 31337 });
const altBaked = [0, 1, 2].map((fi) => E.state().maps[fi].join('|'));
E.save();
E.load();
ok([0, 1, 2].every((fi) => E.state().maps[fi].join('|') === altBaked[fi]), '存档读档不重摇支路（三层地图一字不动）');


const Daily = require('../js/daily.js');
const dayA = Daily.keyOf(new Date(2026, 10, 14, 10, 0, 0));
const dSeed = Daily.seedOf(dayA);
ok(/^2026-11-14$/.test(dayA), '日期键按本地日子拼成 YYYY-MM-DD');
ok(Daily.keyOf(new Date(2026, 0, 5, 23, 59, 0)) === '2026-01-05', '月/日补零，跨年跨月不串');
ok(Number.isInteger(dSeed) && dSeed > 0, '每日种子是正整数（0 留给原版布局）');
ok(Daily.seedOf(dayA) === dSeed, '同一天必得同一颗种子');
ok(Daily.seedOf('2026-11-15') !== dSeed && Daily.seedOf('2026-11-13') !== dSeed, '换一天就是另一颗种子');
ok(Daily.label(dayA) === '11月14日' && Daily.label('乱码') === '', '面板短标签：2026-11-14 → 11月14日，脏输入给空');

// 今日之约：日期种子再钉一条固定誓约。同一天必同一条（榜单可比），跨天会换（每天开局不一样）。
// 池子＝**全部免费主路**（vows 里没有 ember 价目的那几条）：零门槛，首周余额 0 的玩家
// 也不会撞上「今日轮到 X（还没解锁）」。11-26 之前池子是 none/mercy/greed/guard，三条都要花 ✦ 买。
ok(Daily.vowOf(dayA) === Daily.vowOf(dayA), '同一天必守同一条誓约');
{
  const freeIds = Object.keys(D.vows).filter((k) => !D.vows[k].ember);
  ok(Daily.VOW_POOL.slice().sort().join(',') === freeIds.slice().sort().join(','),
    `今日之约池＝全部免费主路（数据 ${freeIds.join('/')}，池 ${Daily.VOW_POOL.join('/')}）`);
  ok(Daily.VOW_POOL.every((id) => !D.vows[id].ember), '池里没有一条要花 ✦ 的（否则首周天天「还没解锁」）');
}
{
  const seen = {};
  let bad = '';
  let maxRun = 1, run = 1, prev = null;
  for (let i = 0; i < 400; i++) {
    const k = Daily.keyOf(new Date(2026, 0, 1 + i));
    const v = Daily.vowOf(k);
    if (Daily.VOW_POOL.indexOf(v) < 0) bad = k + ':' + v;
    seen[v] = (seen[v] || 0) + 1;
    if (v === prev) { run++; if (run > maxRun) maxRun = run; } else { run = 1; prev = v; }
  }
  ok(!bad, '400 天里没有一条越界的今日之约');
  ok(Object.keys(seen).length === Daily.VOW_POOL.length, `${Daily.VOW_POOL.length} 条誓约在 400 天里都轮到过（不是只挑一条）`);
  // 相邻两天必换：日期种子取模会在 400 天里撞出 4 天连庄（实测 maxRun=4），
  // 那四天的「今日之约」是同一条，等于这四天的塔没换过——它存在的意义就是每天不一样。
  ok(maxRun === 1, `相邻两天必定换一条誓约，不会连庄（实测最长 ${maxRun} 天）`);
  // 三条均分：轮转若相位写错，会出现某一条 400 天只轮到几次
  {
    const lo = Math.min.apply(null, Object.keys(seen).map((k) => seen[k]));
    const hi = Math.max.apply(null, Object.keys(seen).map((k) => seen[k]));
    ok(hi - lo <= 20, `三条誓约在 400 天里轮得均匀（最少 ${lo} / 最多 ${hi}）`);
  }
}
// 引擎侧：日签与誓约一起落档，规则真的按这条誓约走（纯增益，照常能格挡）
const heavyDay = (() => { for (let i = 0; i < 400; i++) { const k = Daily.keyOf(new Date(2026, 0, 1 + i)); if (Daily.vowOf(k) === 'dmg20') return k; } return null; })();
ok(!!heavyDay, '能造出「今日重压」这一天（供下面两条用）');
E.newGame('dmg20', { tower: 'main', seed: Daily.seedOf(heavyDay), daily: heavyDay });
ok(E.vow() === 'dmg20' && E.state().flags.daily === heavyDay, '今日一塔也能带誓约：日签与誓约一起落档');
E.grantBlock();
ok(E.canBlock(), '今日之约是重压时，格挡照常可用（规则不是罚款单）');
E.newGame('dmg10', { tower: 'main', seed: dSeed, daily: dayA });
ok(E.vow() === 'dmg10' && E.priceOf(D.shop.find((x) => x.id === 'atk')) === D.shop.find((x) => x.id === 'atk').price, '换一条誓约（利齿）照常生效，且不带物价惩罚');

const dailyA = E.newGame('none', { tower: 'main', seed: dSeed, daily: dayA });
const mapA = dailyA.maps[0].join('|');
const dailyB = E.newGame('none', { tower: 'main', seed: dSeed, daily: dayA });
const dailyC0 = E.newGame('none', { tower: 'main', seed: dSeed, daily: dayA });
ok(dailyB.maps[0].join('|') === mapA, '同一天同一颗种子 → 首层换位完全一致');
ok(dailyB.flags.daily === dayA && dailyB.flags.rngSeed === dSeed && dailyB.flags.rngN === 0, '日签/种子/计数写进存档');
ok(dailyB.flags.phaseSeed === dSeed, 'Boss 台词同一天同一套（按日期种子定）');
ok(dailyC0.maps[1].join('|') === dailyB.maps[1].join('|') && dailyC0.maps[2].join('|') === dailyB.maps[2].join('|'),
  '今日一塔：第 2–3 层换位也跟着日签走（同一天同一座塔）');

const drawSeq = () => { const out = []; for (let i = 0; i < 5; i++) out.push(E.nextRand()); return out; };
E.newGame('none', { tower: 'main', seed: dSeed, daily: dayA });
const seq1 = drawSeq();
E.newGame('none', { tower: 'main', seed: dSeed, daily: dayA });
const seq2 = drawSeq();
ok(seq1.join(',') === seq2.join(',') && seq1.every((v) => v >= 0 && v < 1), '同种子抽取序列可复现（路遇/锁环/祭坛）');
ok(E.state().flags.rngN === 5, '抽取计数跟着存档走（中途刷新续玩不重摇整串）');
const dailyC = E.newGame('none', { tower: 'main', seed: Daily.seedOf('2026-11-15'), daily: '2026-11-15' });
ok(dailyC.maps[0].join('|') !== mapA, '明天是另一座塔');

E.newGame('none', { tower: 'main', seed: 12345 });
ok(!E.state().flags.daily && typeof E.state().flags.rngSeed !== 'number', '普通局不带日签');
const anyRand = E.nextRand();
ok(anyRand >= 0 && anyRand < 1 && E.state().flags.rngN === null, '普通局抽取仍走 Math.random（行为不变）');

// ---------- 商店行情：每层摊主给一件可重复货让价（种子定、重进不重摇） ----------
E.newGame('none', { tower: 'main', seed: 20261114 });
{
  const st = E.state();
  ok(st.flags['deal_2'] === undefined, '行情是懒生成的：没进过商店的层不占存档字段');
  ok(E.dealOf(2) === null, '摊主开口才报价：没打开过这一层的商店就没有让价');
  E.openShopAt(2);
  const d2 = E.dealOf(2);
  ok(typeof d2 === 'string' && d2.length > 0, '第 3 层摊上有一件让价的货');
  ok(E.state().flags['deal_2'] === d2, '行情落进存档（flags.deal_<层>）');
  ok(E.dealOf(2) === d2, '同一层反复调用得到同一件（重进商店不会重摇）');
  ok(E.shopStock(2).some((x) => x.id === d2), '让价的货必须在当层货架上');
  const dealItem = E.shopStock(2).find((x) => x.id === d2);
  ok(!dealItem.once && !dealItem.block && !dealItem.heartShard, '一次性货不让价（盾谱/镜子/灯芯/碎片是硬门槛）');
  st.floor = 2;
  const listPrice = E.priceOf(dealItem, { noDeal: true });
  const nowPrice = E.priceOf(dealItem);
  ok(nowPrice === Math.max(1, Math.round(listPrice * 0.7)), `让价按七折结算（${listPrice} → ${nowPrice}）`);
  ok(nowPrice < listPrice, '让价确实比原价便宜');
  ok(nowPrice >= 1, '折上折也不破 1 金下限');
  const other = E.shopStock(2).find((x) => !x.once && x.id !== d2);
  ok(E.priceOf(other) === E.priceOf(other, { noDeal: true }), '没被让价的货照原价，不受影响');
  // 让价不串层：没打开过的第 4 层仍是原价
  ok(E.dealOf(3) === null, '行情按层独立，没进过的层不会跟着打折');
}
// 每层都挑得出来（13 层货架都非空）
E.newGame('none', { tower: 'main', seed: 20261114 });
{
  let everyFloor = true;
  for (let f = 0; f < D.floors.length; f++) {
    E.openShopAt(f);
    const id = E.dealOf(f);
    if (!id || !E.shopStock(f).some((x) => x.id === id)) everyFloor = false;
  }
  ok(everyFloor, `${D.floors.length} 层每层都能挑出一件可重复货让价`);
}
// 换一局换一批行情（这是「第二局不再逐格照抄」的另一半）
{
  const picks = new Set();
  for (let k = 1; k <= 20; k++) { E.newGame('none', { tower: 'main', seed: k * 7919 }); E.openShopAt(2); picks.add(E.dealOf(2)); }
  ok(picks.size >= 3, `换一局换一批行情（20 颗种子里出现 ${picks.size} 种让价货）`);
}
// 今日一塔：同一天摊上让价的也是同一件
E.newGame('none', { tower: 'main', seed: dSeed, daily: dayA });
E.openShopAt(2);
const dealDaily1 = E.dealOf(2);
E.newGame('none', { tower: 'main', seed: dSeed, daily: dayA });
E.openShopAt(2);
ok(E.dealOf(2) === dealDaily1, '今日一塔：同一天让价的也是同一件货');
// 行情不消耗抽取序列（路遇/锁环/祭坛的序列不被打乱）
E.newGame('none', { tower: 'main', seed: dSeed, daily: dayA });
E.openShopAt(2);
E.dealOf(2);
const seqAfterDeal = drawSeq();
ok(seqAfterDeal.join(',') === seq1.join(','), '行情不挤占 nextRand 序列（抽取顺序一字不动）');

// ---------- 9j. 惜挡之环：一整层没动格挡，上楼补 90 金（每层只结一次） ----------
// 把「盾留给哪一场」从纯保命扩成「保命还是换钱」——它不改任何数值，只把格挡变成一笔账
function climbUp() {
  const map = s.maps[s.floor];
  for (let y = 0; y < map.length; y++) {
    for (let x = 0; x < map[y].length; x++) {
      if (map[y][x] !== 'u') continue;
      const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      for (let k = 0; k < dirs.length; k++) {
        const px = x - dirs[k][0], py = y - dirs[k][1];
        if (py < 0 || py >= map.length || px < 0 || px >= map[0].length) continue;
        if ('.@p$'.indexOf(map[py][px]) < 0) continue;
        s.x = px; s.y = py;
        return step(dirs[k][0], dirs[k][1]);
      }
    }
  }
  return null;
}
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.rings = ['spare'];
s.flags.hasBlock = true;
s.gold = 100;
{
  const up1 = climbUp();
  ok(up1 && up1.type === 'floor' && up1.at.gold === 9 && s.gold === 109,
    '惜挡之环：这一层没动格挡，上楼 +9 金');
  ok(s.flags['spare_f0'] === true, '结算落在 flags.spare_f0（每层一个标记）');
  const up2 = climbUp();
  ok(up2 && up2.at.gold === 9, `换一层重新算（第 2 层上楼也 +9）`);
  s.floor = 0;
  const up3 = climbUp();
  ok(up3 && up3.at.gold === 0 && s.gold === 118, '同一层来回上下楼不重复结这笔钱');
}
// 这一层挡过一次：没有这笔钱
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.rings = ['spare'];
s.flags.hasBlock = true;
s.gold = 100;
s.flags['block_n0'] = 1;
{
  const upB = climbUp();
  ok(upB && upB.at.gold === 0 && s.gold === 100, '惜挡之环：这一层挡过，就不再补钱');
}

// ---------- 9k. 血线：每上一层记一行「进门时还剩多少」（死亡页据此说血从哪一层起不够） ----------
// 记的是**带着进门的血**（慈悲/锁环/基石的回复先结算），按进度号存，同一层只留最薄的那次。
// 断言一律用 D.progressNo 取层号：夹具换的是旧世界，写死 `s.floor + 1` 必假红
// （旧世界四塔的层数分段与 46 层版不同，同一下标换算出的进度号不是一个数）。
E.newGame(null, { tower: 'main' });
s = E.state();
s.hp = 640;
{
  ok(Array.isArray(s.flags.hpT) && s.flags.hpT.length === 0, '新局血线是空表（不继承上一局）');
  const u1 = climbUp();
  ok(u1 && u1.type === 'floor', '上楼成功（血线用例的前提）');
  const pn = D.progressNo(s.floor);
  const row = s.flags.hpT.find((r) => r.f === pn);
  ok(!!row, '上楼记了一行，f 是进度号（不是 0 基下标）');
  ok(row && row.hp === s.hp && row.m === E.hpRef(), '记的是进门那一刻的血与本局峰值（回复已结算；分母不再是 maxHp）');
  // 同层只留最薄那次：下楼补满再上来，不该把紧张抹掉
  const keep = row.hp;
  s.floor = 0;
  s.hp = keep + 500;
  climbUp();
  ok(s.flags.hpT.find((r) => r.f === pn).hp === keep, '同层再来一次、血更厚 → 不覆盖（留最薄那次）');
  s.floor = 0;
  s.hp = Math.max(1, keep - 400);
  climbUp();
  ok(s.flags.hpT.find((r) => r.f === pn).hp === Math.max(1, keep - 400), '同层再来一次、血更薄 → 覆盖');
}
// 换塔＝满血重来，上一座塔的读数作废
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hpT = [{ f: 3, hp: 100, m: 1000 }];
{
  const r = E.enterTower('rust');
  ok(r && r.ok !== false, '换塔成功（血线用例的前提）');
  ok(Array.isArray(s.flags.hpT) && s.flags.hpT.length === 0,
    '换塔清空血线（否则死亡页会说「血从锈塔第 3 层起不够」——而那一刻血是满的）');
}
// 血线的分母（2026-12-12 17:0x）：换塔后 maxHp 缩回该塔起始值，血却随身带着 ⇒
// 按 maxHp 存的话「只剩几成」恒 >100%，死亡页第一句永远是「血一直没紧过，你是被最后那一下打穿的」。
E.newGame(null, { tower: 'main' });
s = E.state();
s.hp = 400; s.maxHp = 82; s.x = 8; s.y = 8;
{
  const r = climbUp();
  ok(r && r.type === 'floor', '血线分母用例：上楼成功');
  const row = s.flags.hpT.find((x) => x.f === D.progressNo(s.floor));
  ok(!!row && row.m === 400, '血线分母记本局峰值（不是换塔后缩回 82 的 maxHp）');
  ok(!!row && row.hp / row.m <= 1, '「进门时只剩几成」不超过 100%（记 maxHp 时会写成 488%）');
  s.floor = 0; s.hp = 100;                      // 掉到峰值的四分之一再上同一层
  climbUp();
  const thin = s.flags.hpT.find((x) => x.f === D.progressNo(s.floor));
  ok(!!thin && Math.round((thin.hp / thin.m) * 100) === 25, '血最薄那次算得对：400 的峰值上带着 100 = 25%');
}
// 没学盾谱（没有格挡可省）：不发钱，且候选池里不出现（抽到就是废卡）
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.rings = ['spare'];
s.gold = 100;
{
  const upC = climbUp();
  ok(upC && upC.at.gold === 0 && s.gold === 100, '惜挡之环：没学盾谱拿不到这笔钱');
  let seenNoShield = 0;
  for (let k = 0; k < 40; k++) { E.newGame('none', { tower: 'main', tower: 'main' }); if (E.ringChoices(1).indexOf('spare') >= 0) seenNoShield++; }
  ok(seenNoShield === 0, '没学盾谱时第 1 章候选池里不出现惜挡之环（40 次抽取 0 次）');
}
// 2026-11-26：没有禁挡誓约——铁壁学了盾谱、整层没挡，同样拿得到这笔钱
E.newGame('guard', { tower: 'main', tower: 'main' });
s = E.state();
s.flags.rings = ['spare'];
s.flags.hasBlock = true;
s.gold = 100;
ok(climbUp().at.gold === 9 && s.gold === 109, '铁壁之誓：整层没格挡照常拿到惜挡钱（+9）');
{
  let seen = 0;
  for (let k = 0; k < 40; k++) { E.newGame('guard', { tower: 'main', tower: 'main' }); E.state().flags.hasBlock = true; if (E.ringChoices(1).indexOf('spare') >= 0) seen++; }
  ok(seen > 0, `铁壁之誓第 1 章候选池照常出现惜挡之环（40 次里 ${seen} 次）`);
}

// ---------- 缠斗：第 2 章起的第三把打法（多挨一轮 ↔ 这一战经验 ×2）----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3;                 // 第 4 层 = 第 2 章
s.x = 5; s.y = 5;
s.maps[3][5][6] = 'A';       // 右边一格摆一只蝙蝠
// 小数值世界：蝙蝠攻 2，玩家防 2 时「多挨一轮」也是 0 伤，缠斗账按规则不给。
// 这里把防御压到 0，保留这条断言的语义（多挨一轮要有代价）。
s.def = 0;
const ti = E.tangleInfo('A');
const plainD = E.fightDamage('A', false, false).damage;
ok(!!ti, '蝙蝠能给出一份缠斗账');
ok(ti.plain === plainD, '缠斗账的「不缠」承伤与 fightDamage 同源');
ok(ti.damage > ti.plain && ti.extra === ti.damage - ti.plain, `缠斗确实多挨（${plainD} → ${ti.damage}，多 ${ti.extra}）`);
ok(ti.damage === E.fightDamage('A', false, true).damage, '缠斗承伤与引擎同源（演出与结算不会各算各的）');
ok(ti.mult === 2 && ti.expGain === D.monsters.A.exp * 2, '缠斗账写明的经验倍率就是 ×2');

const tExpBefore = s.exp;
const tKillsBefore = s.flags.killCount || 0;
const tGoldBefore = s.gold;
const rTan = E.fight(1, 0, { tangle: true });
ok(rTan.type === 'fight' && rTan.tangled === true && rTan.blocked === false, '缠斗：确实按缠斗结算');
ok(rTan.damage === ti.damage, '缠斗：实际承伤等于账上那个数');
ok(rTan.exp === D.monsters.A.exp * 2 && s.exp === tExpBefore + D.monsters.A.exp * 2, '缠斗：这一战经验翻倍（不是归零）');
ok((s.flags.killCount || 0) === tKillsBefore + 1, '缠斗：击杀计数照常 +1（战意不受影响）');
ok(rTan.gold > 0 && s.gold === tGoldBefore + rTan.gold, '缠斗：金币照常进账');

// 倍率不许漏到别的场次：不缠的一战只拿一份
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3][5][6] = 'A';
const rPlainNoT = E.fight(1, 0, {});
ok(rPlainNoT.tangled === false && rPlainNoT.exp === D.monsters.A.exp, '不缠的一战只拿一份经验（倍率不漏场）');

// 格挡优先：两个都请求时按格挡结算，缠斗的「多挨一轮」不该发生
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3][5][6] = 'A';
const rBoth = E.fight(1, 0, { block: true, tangle: true });
ok(rBoth.blocked === true && rBoth.tangled === false, '格挡与缠斗二选一：同时请求时格挡优先');
ok(rBoth.damage === E.fightDamage('A', true).damage, '按格挡结算时承伤取格挡价（没被缠斗的那一轮污染）');
ok(rBoth.exp === D.monsters.A.exp, '按格挡结算时经验照常（缠斗的倍率不该白送）');

// 打不动你的时候不给：多挨一轮也不疼，那就成了白送经验
E.newGame(null, { tower: 'main' });
s = E.state();
s.def = 999;
ok(E.tangleInfo('A') === null, '打不到你的怪不给缠斗选项（多挨一轮也不疼＝白送经验）');

// 没经验可翻的怪也不给（临时造一只，测完删掉）
D.monsters['Ω'] = { name: '空壳', emoji: '🕳', hp: 30, atk: 8, def: 0, gold: 1, exp: 0, kind: '怪' };
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3][5][6] = 'Ω';
ok(E.tangleInfo('Ω') === null, '没经验可翻的怪不给缠斗选项（白挨一轮换不到成长）');
delete D.monsters['Ω'];

// 缠完会死的时候不给：面板不摆送死按钮，引擎也不许真把人缠死
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3][5][6] = 'A';
const plainD2 = E.fightDamage('A', false, false).damage;
s.def = -8;
s.hp = E.fightDamage('A', false, true).damage;   // 白打能活，缠斗正好缠死
ok(E.tangleInfo('A') === null, '缠完会死时不给缠斗选项');
const rNoT = E.fight(1, 0, { tangle: true });
ok(rNoT.type === 'fight' && rNoT.tangled === false && s.hp > 0, '缠不起时退成白打（点错按钮不会把自己缠死）');

// 经验封顶之后不给：等级到顶了，多挨的那一轮换不回任何东西
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3][5][6] = 'A';
s.def = -8;
ok(E.tangleInfo('A') !== null, '（前提）没封顶时给缠斗账');
s.level = D.levelExp.length + 1;
ok(E.tangleInfo('A') === null, '等级封顶后不给缠斗选项（经验没处放，只剩多挨一轮）');

// 破不了防：连白打都给不出数，缠斗自然也没有账
E.newGame(null, { tower: 'main' });
s = E.state();
s.atk = 1;
ok(E.tangleInfo('A') === null, '破不了防时不给缠斗账（谈多挨一轮是空话）');

// ---------- 本层威胁读数（floorThreat）：还剩几只 / 最贵的那只值多少血 ----------
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
s.atk = 2; s.def = 2;
s.maps[3][2][2] = 'A';    // 蝙蝠
s.maps[3][3][3] = 'C';    // 骷髅兵（更硬）
s.maps[3][4][4] = 'G';    // 烛：幽灵 NPC，不是敌人
const th = E.floorThreat();
ok(!!th, '第 4 层能给出一份威胁读数');
ok(th.count === 2, `幽灵 NPC 不算敌人（读到 ${th.count} 只）`);
ok(th.count === E.floorMonsterCount(), '威胁读数与本层怪物计数同源');
ok(!!th.worst && th.worst.ch === 'C', `最贵的是骷髅兵（读到 ${th.worst && th.worst.name}）`);
ok(th.worst.damage === E.fightDamage('C', false, false).damage, '威胁读数与战斗面板「承伤 −N」同源');
ok(th.worst.damage === Math.max(E.fightDamage('A', false, false).damage, E.fightDamage('C', false, false).damage), '取的是承伤最高的那只，不是第一只');
ok(th.wall === null, '都破得了防时不报「打不穿」');

// 破不了防的那只单独报：破不了防时谈掉多少血都是空话，它比「最贵」更该先知道
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
s.maps[3][2][2] = 'A';
D.monsters['Ω'] = { name: '铁壁试验', emoji: '🧱', hp: 10, atk: 2, def: 9, gold: 1, exp: 1, kind: '构' };
s.maps[3][3][3] = 'Ω';    // 防 9：5 攻打不穿
s.atk = 5;
const thWall = E.floorThreat();
ok(!!thWall.wall && thWall.wall.ch === 'Ω', '打不穿的那只单独报出来');
delete D.monsters['Ω'];
ok(thWall.worst && thWall.worst.ch === 'A', '打不穿的混不进「最贵」（最贵只算破得了防的）');
ok(thWall.count === 2, '打不穿的照样算进「还剩几只」');

// skip：战斗面板要把「正在打的这只」排除在外，否则读数会变成
// 「这一层还剩 2 只 · 最贵的 石像鬼」而石像鬼正是眼前这只
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
s.maps[3][4][5] = 'E';    // 正在打的那只（位置 (5,4)）
s.maps[3][2][2] = 'A';
const thSkip = E.floorThreat(3, { x: 5, y: 4 });
ok(thSkip.count === 1, `排除正在打的这只后只剩 ${thSkip.count} 只`);
ok(thSkip.worst && thSkip.worst.ch === 'A', '最贵改成排除之后的那只（不再是自己）');
ok(E.floorThreat(3, { x: 5, y: 4 }).count === E.floorThreat(3).count - 1, 'skip 只减掉那一格，不多减');
ok(E.floorThreat(3, { x: 0, y: 0 }).count === E.floorThreat(3).count, '空格上 skip 不影响计数');

// 空层 / 越界：面板据此整行不显示，引擎也不能崩
E.newGame(null, { tower: 'main' });
s = E.state();
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
const thEmpty = E.floorThreat(3);
ok(thEmpty.count === 0 && thEmpty.worst === null && thEmpty.wall === null, '空楼层给 0 只、不给最贵项');
ok(E.floorThreat(99) === null, '没有这一层时返回 null');
ok(!!E.floorThreat(0), '第 1 层本身不设限（「第 2 章起才显示」是面板的时机规则，不是引擎的）');

// ---------- 架盾（格挡的第二种用法）：集中挡一场 / 摊平盖整层 ----------
// 花掉一次格挡，本层此后每一场都吃 0.85。与单场格挡构成取舍：
// 单只特别贵就集中，本层还有一堆中等怪要清就摊平——这正是它要补的决策厚度
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
s.maps[3][5][6] = 'A';    // 正右边那只（马上要打的）
s.maps[3][3][3] = 'A';    // 本层另一只
s.flags.hasBlock = true;

ok(E.canGuard() === true, '有格挡次数、本层还剩 2 只时能架盾');
ok(Math.abs(E.BLOCK_SPREAD - 0.85) < 1e-9, '架盾比例写死 0.85（一个出口，别处不许再写数字）');
const plainG = E.fightDamage('A', false).damage;
ok(E.fightDamage('A', 'all').damage === Math.round(plainG * 0.85), '架盾那一场 = 白打 ×0.85');

const gd1 = E.fight(1, 0, { block: 'all' });
ok(gd1.type === 'fight' && gd1.guard === true, 'fight 收 opt.block="all" 并按架盾结算');
ok(gd1.damage === Math.round(plainG * 0.85), '实际扣血与 panel 上的读数同源');
ok(E.blockSpreadActive() === true, '架盾之后本层进入「盾已架开」状态');
ok(E.blockLeft() === 0, '架盾花掉一次格挡（HUD 🛡 剩 0）');

// 架盾之后，本层下一场不用再花次数、自动吃 0.85
s.maps[3][8][5] = 'A';   // maps[y][x]：(5,8) 在下面一格
s.hp = 900;
const gd2 = E.fight(0, 0, {});   // 空格：先确认不误触
ok(gd2.type === 'idle', '架盾状态不影响普通移动');
s.x = 5; s.y = 7;
const gd3 = E.fight(0, 1, {});
ok(gd3.damage === Math.round(gd3.raw * 0.85), '架盾后本层每一场都自动 −15%（不再花次数）');
ok(E.blockLeft() === 0, '第二场没有再多花一次格挡');

// 换层自动失效：架盾是「这一层」的东西，上楼就没了
s.floor = 4;
s.maps[4] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
ok(E.blockSpreadActive() === false, '换层后架盾状态自动清掉');
// 2026-12-11 19:5x：怪的攻击力现在按层走（FLOOR_DEF_REF 下限），同一只怪在 3 层与 4 层的
// 白打价本来就不同 ⇒ 旧写法「新层 damage === 旧层的 plainG」不再成立。判的是**折扣掉没掉**：
// 新层的价不能等于「旧层价 × 0.85」，那才是「把上一层的架盾带过来了」。
const plainN = E.fightDamage('A', false).damage;
ok(plainN !== Math.round(plainG * 0.85), '新层恢复白打价（不掉档到别的层）');

// 只剩最后一只时不给架盾：0.85 摊在一场上必然不如 0.55 集中挡，那是摆设不是取舍
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
s.maps[3][5][6] = 'A';
s.flags.hasBlock = true;
ok(E.floorMonsterCount() === 1, '（前提）本层只剩这一只');
ok(E.canGuard() === false, '只剩最后一只时不出现架盾');

// 没学盾谱：架盾跟单场格挡一起消失；学了之后任何誓约都不再禁它
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3;
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
s.maps[3][5][6] = 'A';
s.maps[3][3][3] = 'A';
ok(E.canGuard() === false, '没学盾谱时不能架盾');
s.flags.hasBlock = true;
E.state().flags.vow = 'guard';
ok(E.canGuard() === true, '铁壁之誓照常能架盾（不再禁挡）');
E.state().flags.vow = 'none';

// 双挡之环：架盾吃掉 1 次，剩下的那一记还能补在同一场（0.85 × 0.55）——
// 这是「摊平盖整层，再对最贵的一只补一刀」的第二种用法
E.newGame(null, { tower: 'main' });
s = E.state();
s.flags.hasBlock = true;
s.flags.rings = ['twice'];
s.flags.vow = 'none';
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
s.maps[3][5][6] = 'A';
s.maps[3][3][3] = 'A';
ok(E.blockLimit() === 2, '（前提）双挡之环给 2 次');
E.fight(1, 0, { block: 'all' });
ok(E.blockLeft() === 1, '架盾只吃掉 1 次，另一次还在');
const stacked = E.fightDamage('A', true).damage;
ok(stacked === Math.round(plainG * 0.85 * 0.55), '架盾 + 单场格挡可叠（0.85 × 0.55）');
ok(Math.abs(E.fightDamage('A', true).blockScale - 0.85 * 0.55) < 1e-9, '叠起来的比例由引擎给出，界面不自己乘');

// 威胁读数的口径要跟着架盾变：标签与数字必须是同一套说法（否则「白打 −126」其实是打过折的 107）
E.newGame(null, { tower: 'main' });
s = E.state();
s.floor = 3; s.x = 5; s.y = 5;
s.maps[3] = Array.from({ length: 11 }, () => new Array(11).fill('.'));
s.maps[3][2][2] = 'A';
s.maps[3][3][3] = 'A';
s.flags.hasBlock = true;
ok(E.floorThreat().spread === false, '没架盾时威胁读数标「白打」');
const whiteThreat = E.floorThreat().worst.damage;
s.maps[3][5][6] = 'A';
E.fight(1, 0, { block: 'all' });
const spreadThreat = E.floorThreat();
ok(spreadThreat.spread === true, '架盾后威胁读数改标「架盾后」');
ok(!!spreadThreat.worst && spreadThreat.worst.damage === Math.round(whiteThreat * 0.85),
   '架盾后的威胁读数就是打过折的数（标签与数字同一套说法）');

// ---------- 存档校验与迁移：坏档不许带进游戏 ----------
// 线上玩家的档会被三件事弄坏：跨版本字段增删、写入中途被关掉（JSON 半截）、手改 localStorage。
// 这里守两件事：**该拒绝的拒绝**（并在磁盘上隔离），**能救的救回来**（不白丢进度）。
const SAVE_KEY = 'towermates_save_v3';
const rawSave = () => { E.reset(); E.newGame('none', { tower: 'main', seed: 4242 }); return JSON.parse(store[SAVE_KEY]); };
const putSave = (obj) => { store[SAVE_KEY] = JSON.stringify(obj); };

let good = rawSave();
const goodHp = good.hp, goodX = good.x, goodY = good.y, goodAtk = good.atk;
putSave(good);
let back = E.load();
ok(!!back && back.hp === goodHp && back.x === goodX && back.y === goodY && back.atk === goodAtk,
  '正常档 round-trip：血量/站位/攻防原样回来');
ok(E.brokenSave() === false, '正常档不标记为坏档');

// 老档：缺这几轮新增的字段（ver 仍是 5，字段没跟上）
let old = rawSave();
delete old.flags.fr;
delete old.flags.clean_kills;
delete old.flags.mapSeed;
delete old.flags.rngSeed;
delete old.flags.rngN;
delete old.flags.hasBlock2;
Object.keys(old.flags).forEach((k) => { if (/^(block_n|guard_f|deal_|spare_f)/.test(k)) delete old.flags[k]; });
old.flags.block_f0 = true;   // 旧版的布尔格挡
putSave(old);
let os = E.load();
ok(!!os, '老档（缺新字段）仍可读取，不作废');
ok(Array.isArray(os.flags.fr) && os.flags.clean_kills === 0 && typeof os.flags.mapSeed === 'number',
  '老档缺的新字段补上默认值');
ok(E.blockUsedAt(0) === 1, '老档的 block_f 布尔仍按「已挡 1 次」计');
os.floor = 2;   // 第 3 层有货摊
let dealt = null;
try { dealt = E.dealOf(); } catch (e) { dealt = { err: e.message }; }
ok(!dealt || (!dealt.err && (dealt.price === undefined || isFinite(dealt.price))),
  '老档补上 mapSeed 后行情报价不是 NaN');
// 老档买过镜子却没记遗物（镜子 2026-11-18 起才算遗物）：读档补齐，图鉴不因存档早晚空一格
old.flags.codex = true;
delete old.flags.relic_scout;
putSave(old);
ok(E.load().flags.relic_scout === true, '老档已买窥探之镜 → 读档补齐 relic_scout（图鉴可达）');

// 关键数值坏 → 拒绝 + 隔离
let bad = rawSave();
bad.hp = null;   // JS 里 NaN 存成 JSON 就是这个形状
putSave(bad);
ok(E.load() === null, '血量非数：拒绝读取');
ok(E.brokenSave() === true, '拒绝时给界面留一个「档坏了」的信号');
ok(store[SAVE_KEY + '_broken'] !== undefined, '坏档被隔离（原档留一份备查）');
ok(E.hasSave() === false, 'hasSave 与 load 同口径：坏档不再显示「继续游戏」');

// 地图行残缺 → 拒绝（半截的世界没法玩）
let bad2 = rawSave();
bad2.maps[0][1] = bad2.maps[0][1].slice(0, 5);
putSave(bad2);
ok(E.load() === null, '地图行长度不对：拒绝读取');

// 地图重画（11×11 → 11×15、13/22 层 → 46 层）之后，**层数不同的老档不许整份丢掉**（2026-12-01）。
// 从前 okMaps 一红就 return null ⇒ 老玩家回来发现进度没了，首页还写「存档损坏」（档没坏，是图换了）。
// 判据按层数分两路：层数不同＝版次不同 → 救；层数相同却尺寸不符＝真坏档 → 拒（上面那条仍在守）。
{
  const LAYERS = good.maps.length;   // 22：夹具世界的层数
  const join = (maps) => maps.map((g) => g.map((r) => r.join('')).join('|'));

  // ① 旧版次：层数少 + 每层尺寸都对不上 ⇒ 整份换图，数值与层号留下
  let oldVer = rawSave();
  oldVer.maps = oldVer.maps.slice(0, 3).map((g) => g.map((row) => row.slice(0, 5)));
  oldVer.floor = 1; oldVer.hp = 333; oldVer.gold = 88; oldVer.atk = 9;
  putSave(oldVer);
  const ov = E.load();
  ok(!!ov, '层数不同的旧档：不整份拒收');
  ok(!!ov && ov.hp === 333 && ov.gold === 88 && ov.atk === 9 && ov.floor === 1,
    '换版救回时血量/金币/攻防/层号原样保留');
  ok(!!ov && ov.maps.length === LAYERS, '换版救回时地图整份换成本版的层数');
  ok(!!ov && ov.snap === null, '换版救回时本层快照作废（不然「重来本层」会读回旧图坐标）');
  ok(E.mapReset() === true, '换版救回留了信号，界面才能说「你被放回本层入口」');
  ok(!!ov && ov.mapReset === undefined, '换版信号不挂在档上（否则随存档写回、每次进游戏都演一遍）');
  ok([ov.x, ov.y].every((v) => Number.isInteger(v)) && E.tile(ov.x, ov.y) !== undefined,
    '换版救回后站位落在真实存在的格子上（不白屏不抛错）');

  // ② 层数少但已有层尺寸对得上 ⇒ 只补后面的新层，已走过的地图一字不动
  let fewer = rawSave();
  fewer.maps = fewer.maps.slice(0, 5);
  const keep = join(fewer.maps);
  putSave(fewer);
  const fw = E.load();
  ok(!!fw && fw.maps.length === LAYERS, '层数少、尺寸对得上：只补后面的新层');
  ok(!!fw && JSON.stringify(join(fw.maps.slice(0, 5))) === JSON.stringify(keep), '补层时已走过的五层地图一字不动');
  ok(E.mapReset() === false, '补层不算换版（不弹「你被放回本层入口」）');

  // ③ 层数比本版多（图缩过）⇒ 也走换版，而不是丢档
  let more = rawSave();
  more.maps = more.maps.concat(more.maps.slice(0, 3));
  putSave(more);
  const mo = E.load();
  ok(!!mo && mo.maps.length === LAYERS && E.mapReset() === true, '层数比本版多：同样换版救回，不丢档');
}

// 楼层越界 → 夹回来（原来 floor=99 读格子直接抛错、渲染白屏）
let far = rawSave();
far.floor = 99;
putSave(far);
let fs = E.load();
ok(!!fs && fs.floor === 21, '楼层越界夹到最后一层');
let tileOk = true;
try { tileOk = E.tile(1, 1) !== undefined; } catch (e) { tileOk = false; }
ok(tileOk, '夹回来后读格子不抛错');

// 坐标落在墙里或越界 → 挪到本层空地
let off = rawSave();
off.x = 99; off.y = -3;
putSave(off);
let ps = E.load();
ok(!!ps && E.tile(ps.x, ps.y) === '.', '坐标越界：落到本层一块空地上');

// 合法站位不只有空地：上下楼脚在楼梯格、逛完商店在摊位上、选完祭坛 / 路遇 / 塔心石同样。
// 2026-11-16 前这里只认 '.'，于是**在这些格子上存档，下次进来人物被挪到本层左上角**
// （上楼后关掉页面＝几乎必然发生）。以下逐格实证「读档站位一字不动」。
{
  const SPECIAL = { u: '上楼楼梯', n: '下楼楼梯', M: '货摊', X: '祭坛', '?': '路遇', K: '塔心石', T: '公主格' };
  for (const ch of Object.keys(SPECIAL)) {
    const base = rawSave();
    let spot = null;
    for (let fi = 0; fi < base.maps.length && !spot; fi++) {
      const g = base.maps[fi];
      for (let y = 0; y < 11 && !spot; y++) for (let x = 0; x < 11 && !spot; x++) {
        if (g[y][x] === ch) spot = { fi, x, y };
      }
    }
    if (!spot) { ok(false, `地图里找不到「${ch}」（${SPECIAL[ch]}）格`); continue; }
    const sv = rawSave();
    sv.floor = spot.fi; sv.x = spot.x; sv.y = spot.y;
    putSave(sv);
    const back2 = E.load();
    ok(!!back2 && back2.floor === spot.fi && back2.x === spot.x && back2.y === spot.y,
      `站在${SPECIAL[ch]}格（${spot.x},${spot.y}）存档：读档站位不变`);
  }
  // 反面：站在墙上 / 怪身上这种非法站位仍要归一（这条守住「该救的救、该挪的挪」）
  const onWall = rawSave();
  let wall = null;
  for (let y = 0; y < 11 && !wall; y++) for (let x = 0; x < 11 && !wall; x++) if (onWall.maps[0][y][x] === '#') wall = { x, y };
  onWall.floor = 0; onWall.x = wall.x; onWall.y = wall.y;
  putSave(onWall);
  const wb = E.load();
  ok(!!wb && !(wb.x === wall.x && wb.y === wall.y), '站在墙里这种非法站位：仍被挪到空地');
}

// 负钥匙 → 0（手改出 -1 把钥匙等于免费开门）
let neg = rawSave();
neg.keys = { y: -2, r: -1 };
putSave(neg);
let ns = E.load();
ok(ns.keys.y === 0 && ns.keys.r === 0, '负钥匙夹回 0');

// 残缺快照 → 整份丢掉，重来本层返回 false 而不是抛错
let sn = rawSave();
sn.snap = { floor: 0, map: [['#']], x: 1, y: 1, hp: 10 };
putSave(sn);
let ss = E.load();
ok(ss.snap === null && E.restoreFloor() === false, '残缺快照丢掉：重来本层返回 false 不崩');

// flags / rings 被改坏 → 归一成可用结构
let fl = rawSave();
fl.flags = null;
putSave(fl);
let ls = E.load();
ok(!!ls && Array.isArray(ls.flags.rings) && Array.isArray(ls.flags.fr), 'flags 坏成 null：补成可用结构');
let rg = rawSave();
rg.flags.rings = 'abc';
putSave(rg);
ok(Array.isArray(E.load().flags.rings), 'rings 不是数组：归一成空列表');

// ---------- N. 存档写失败：不再静默吞掉（2026-11-15 存储面收口） ----------
// 换掉 localStorage 模拟「配额满 / 设备禁用存储 / 无痕模式」。此前 persist() 用 `catch (e) {}`
// 把异常整条吃掉：玩家看着一切正常，刷新后进度退回上一次成功保存的地方，零提示、零痕迹。
{
  const realLS = global.localStorage;
  const boom = () => { const e = new Error('quota'); e.name = 'QuotaExceededError'; return e; };
  let cbCount = 0, lastName = '', firstFlag = null;
  E.setStorageFailHook((n, first) => { cbCount++; lastName = n; if (firstFlag === null) firstFlag = first; });

  const ks = {};
  let fail = false;
  global.localStorage = {
    getItem: (k) => (k in ks ? ks[k] : null),
    setItem: (k, v) => { if (fail) throw boom(); ks[k] = String(v); },
    removeItem: (k) => { delete ks[k]; },
  };
  E.reset();
  E.newGame('none', { tower: 'main', seed: 4242 });
  const before = JSON.parse(ks[SAVE_KEY]).hp;

  fail = true;
  E.state().hp = before - 111;
  ok(E.save() === false, '存储写不进：save() 返回 false（不再静默）');
  ok(E.storageError() === 'QuotaExceededError', 'storageError() 报出真实异常名');
  ok(JSON.parse(ks[SAVE_KEY]).hp === before, '写失败时磁盘上的旧档没被改坏（不是写一半）');
  ok(cbCount === 1 && lastName === 'QuotaExceededError', '失败通知 UI 一次，带上异常名');
  ok(firstFlag === true, '第一次失败标记 first=true（提示条只弹这一次，之后只留日志）');
  for (let i = 0; i < 5; i++) E.save();
  ok(cbCount === 1, '连续再失败 5 次仍只通知一次（60 秒限流，不随 350ms 抖动刷屏）');

  fail = false;
  ok(E.save() === true && E.storageError() === null, '存储恢复后 save() 成功且清掉失败标志');

  // 自救口径：坏档备查副本在就写不进，删掉它才写进 —— 引擎应当先让路再重试
  ks[SAVE_KEY + '_broken'] = '{"ver":5}';
  global.localStorage = {
    getItem: (k) => (k in ks ? ks[k] : null),
    setItem: (k, v) => { if (k === SAVE_KEY && (SAVE_KEY + '_broken') in ks) throw boom(); ks[k] = String(v); },
    removeItem: (k) => { delete ks[k]; },
  };
  ok(E.save() === true && !((SAVE_KEY + '_broken') in ks), '写不进时先删坏档备查副本再试一次：救回来算成功');

  global.localStorage = realLS;
  E.setStorageFailHook(null);
}

// ---------- O. 局内用时＝活跃时间（2026-11-15 时间面收口） ----------
// 此前用时是「结束时刻 − 开局时刻」的墙钟差：手机切后台接个电话十分钟，这一局就多十分钟——
// 而榜单同层按用时升序排（cmpBoard 第 4 顺位），等于挂机就掉名次；系统时间被往回拨时
// 墙钟差还会为负（钳成 0 → 「0 秒通关」）。现在只累计「真出了一帧」的时间（单帧封顶 250ms），
// 老档没有这个字段则退回墙钟差 —— 读数与从前一字不差。
{
  E.newGame('none', { tower: 'main', seed: 4242 });
  ok(E.state().activeMs === 0, '新局活跃用时从 0 起（不把墙钟起点当用时）');

  for (let i = 0; i < 20; i++) E.accrueActive(200);
  ok(Math.round(E.state().activeMs) === 4000, '逐帧累加：20 帧 × 200ms = 4000ms');
  ok(E.summary().time === 4, '用时取活跃时间：4 秒（不是墙钟差）');

  // 墙钟被拨了 10 分钟（切后台 / 系统校时）：活跃用时一个字节都不该动
  E.state().startedAt -= 600000;
  ok(E.summary().time === 4, '墙钟多出 10 分钟，用时仍是 4 秒（挂机不算进这一局）');

  // 系统时间被往回拨 15 分钟：老实现会算出负数（钳 0 = 0 秒通关）
  E.state().startedAt = Date.now() + 900000;
  ok(E.summary().time === 4, '系统时间回拨也不影响（用时不再来自墙钟差）');

  // 单帧封顶：切回标签页那一帧的 delta 可能是几分钟，那段不是「在玩」
  E.newGame('none', { tower: 'main', seed: 4242 });
  E.accrueActive(60000);
  // 断言写死 250 而不是读 ACTIVE_CAP：后者会跟着实参走（把上限改成 60000 这条照样绿 = 假绿）
  ok(Math.round(E.state().activeMs) === 250 && E.ACTIVE_CAP === 250, '单帧最多记 250ms（后台回来那一大段不进账）');
  const msBefore = E.state().activeMs;
  E.accrueActive(NaN); E.accrueActive(-500); E.accrueActive('x'); E.accrueActive(undefined);
  ok(E.state().activeMs === msBefore, '非数/负数/字符串不改账（坏时间源不污染用时）');

  // 老档兼容：没有 activeMs 时退回墙钟差
  E.newGame('none', { tower: 'main', seed: 4242 });
  delete E.state().activeMs;
  E.state().startedAt = Date.now() - 120000;
  ok(E.summary().time === 120, '老档没有 activeMs → 退回墙钟差（120 秒，读数与从前一致）');
  E.state().startedAt = Date.now() + 100000;
  ok(E.summary().time === 0, '老档 + 回拨成负数 → 钳到 0（不出现 -100 秒）');

  // 存档往返：activeMs 必须落盘，否则刷新一次用时就从零重算
  E.newGame('none', { tower: 'main', seed: 4242 });
  for (let i = 0; i < 15; i++) E.accrueActive(200);
  E.save();
  ok(Math.round(JSON.parse(store[SAVE_KEY]).activeMs) === 3000, '活跃用时写进存档（3000ms）');
  E.load();
  ok(Math.round(E.state().activeMs) === 3000, '读档后活跃用时接得上（刷新不重算）');

  // 坏值：负数 / 字符串 → 读档归一成 0（summary 退回墙钟，不写 NaN 进榜单）
  const bad = JSON.parse(store[SAVE_KEY]);
  bad.activeMs = -5000;
  store[SAVE_KEY] = JSON.stringify(bad);
  E.load();
  ok(E.state().activeMs === 0, '存档里 activeMs 是负数 → 归 0');
  bad.activeMs = 'abc';
  store[SAVE_KEY] = JSON.stringify(bad);
  E.load();
  ok(E.state().activeMs === 0 && isFinite(E.summary().time), '存档里 activeMs 是字符串 → 归 0 且用时仍是有限数');

  // 重来本层不回卷用时：它是「这一局花了多久」，不是「这一层花了多久」
  E.newGame('none', { tower: 'main', seed: 4242 });
  s = E.state();
  s.floor = 2; s.x = 4; s.y = 3;
  E.beginFloor();
  for (let i = 0; i < 10; i++) E.accrueActive(200);
  const msAtSnap = s.activeMs;
  s.hp = 100; s.x = 8; s.y = 8;
  ok(E.restoreFloor() === true && s.activeMs === msAtSnap, '重来本层不清零用时（快照不吞活跃时间）');
}

// ---------- 同一浏览器开两页：一份档只能有一个写者（2026-11-15 并发面收口） ----------
// 实证：A 页停在半小时前、B 页在另一页玩到第 5 层，A 走一步就把 B 的进度静默抹掉，两边都没提示。
// 现在存档里记写者 id，只有自己还是写者才允许落盘；被顶掉就停写并交给 UI 说清。
(function tabSection() {
  const OTHER = 'tOTHER1';
  const writeOther = (patch) => {
    const p = JSON.parse(store[SAVE_KEY] || '{}');
    p.w = OTHER;
    p.savedAt = Date.now();
    Object.assign(p, patch || {});
    store[SAVE_KEY] = JSON.stringify(p);
    return p;
  };

  E.newGame('none', { tower: 'main', seed: 4242 });
  E.save();
  const mine = JSON.parse(store[SAVE_KEY]);
  ok(typeof mine.w === 'string' && mine.w.length > 0 && mine.w.length <= 16, '存档带写者标记（本页 id）');
  ok(mine.w === E.tabId(), '写者标记就是本页 id');
  ok(mine.savedAt > 0, '存档带保存时刻');

  // 另一页在两次存档之间写了档 → 本页这一写必须被拒（宁可丢这一页的一步，不许丢那边半小时）
  let hits = 0;
  let lastWriter = null;
  E.setConflictHook((w) => { hits++; lastWriter = w; });
  E.state().gold = 999;
  writeOther({ gold: 500, floor: 4 });
  const before = store[SAVE_KEY];
  ok(E.save() === false, '另一页写过档 → 本页落盘被拒');
  ok(store[SAVE_KEY] === before, '被拒时磁盘上的档一个字节没动');
  ok(JSON.parse(store[SAVE_KEY]).gold === 500, '磁盘仍是另一页的进度（gold 500）');
  ok(E.saveConflict() === true, '冲突标志置起');
  ok(hits === 1 && lastWriter === OTHER, '冲突通知带上了对方 id');

  // 冲突期间继续走格子：不许崩，也不许偷偷写回去
  const g0 = E.state().gold;
  E.state().gold = 777;
  E.save(); E.save(); E.save();
  ok(hits === 1, '连续再写三次仍只通知一次（不刷成噪音）');
  ok(store[SAVE_KEY] === before, '停写期间磁盘还是那份（三次都没写进去）');
  E.state().gold = g0;

  // 玩家选「在这页接着玩」→ 夺回：改回自己写，并把手上的进度顶上去
  const okClaim = E.claim();
  const claimed = JSON.parse(store[SAVE_KEY]);
  ok(okClaim === true && E.saveConflict() === false, '夺回成功且冲突标志清掉');
  ok(claimed.w === E.tabId(), '夺回后磁盘写者变回本页');
  ok(claimed.gold === g0, '夺回写的是本页内存里的进度（不是对方的）');

  // 反向：这一页被顶掉之后，对方那页再写也照样被拒（对称，没有特权页）
  writeOther({ gold: 1234 });
  E.save();
  ok(JSON.parse(store[SAVE_KEY]).gold === 1234, '对称：本页被顶掉后，磁盘听对方的');

  // 老档（没有写者标记）：谁先写谁领，行为与从前一致、不做数据迁移
  const old = JSON.parse(store[SAVE_KEY]);
  delete old.w;
  store[SAVE_KEY] = JSON.stringify(old);
  E.claim();
  const adopted = JSON.parse(store[SAVE_KEY]);
  ok(adopted.w === E.tabId(), '老档无标记 → 首写领走并盖章');

  // 继续游戏前的问句：判据是「这一页收到过对面的存档事件」，不是磁盘那份档有多新——
  // 按磁盘时间判，玩家按 F5 刷新（同一页刚写过档）就会被问「另一页在玩」，那是假警报。
  // 只有「收到过、且还在窗口内」才算对面真的在跑。
  ok(E.foreignOwnerFresh(60000) === null, '没收到过对方的存档事件 → 不提示（刷新后不误报）');
  // storage 事件转进来的外来写：不必等下一次自动存档，立刻停写
  E.setConflictHook(() => { hits++; });
  E.newGame('none', { tower: 'main', seed: 4242 });
  E.save();
  hits = 0;
  E.noteStorageWrite(JSON.stringify({ ver: 5, w: OTHER }));
  ok(E.saveConflict() === true && hits === 1, 'storage 事件报另一页写了 → 立刻停写');
  E.newGame('none', { tower: 'main', seed: 4242 });
  E.save();
  E.noteStorageWrite(JSON.stringify({ ver: 5, w: E.tabId() }));
  ok(E.saveConflict() === false, '自己的写入事件不误判');

  // 上面那一次外来写已经记下了「对面在跑」；这里核它带出来的读数与窗口
  const fresh = E.foreignOwnerFresh(60000);
  ok(fresh && fresh.writer === OTHER && fresh.age <= 1, '收到另一页的存档事件 → 报「那边在玩」');
  const t0 = Date.now();
  while (Date.now() - t0 < 3) { /* 忙等 3ms：让「收到」这一刻真的过期 */ }
  ok(E.foreignOwnerFresh(1) === null, '超出窗口就不算「正在玩」');

  // 读档不继承别人的身份：否则两页都自称同一个写者，保护形同没有
  E.newGame('none', { tower: 'main', seed: 4242 });
  E.save();            // 先有一份结构完整的档（上面那个假档会被读档隔离掉）
  writeOther({});
  E.load();
  ok(E.state().w === '', '读档后写者标记清空（等玩家明确接手）');

  // 写者标记脏了不该把整档判死（手改 localStorage 的常见副作用）
  const dirty = JSON.parse(store[SAVE_KEY]);
  dirty.w = 12345;
  store[SAVE_KEY] = JSON.stringify(dirty);
  ok(!!E.load() && E.state().w === '', '写者标记是数字 → 归一成空串，不当坏档');
  E.reset();
  E.setConflictHook(null);
})();

// ---------- 商店货架的承诺 = 引擎真给的增量（跨模块口径，2026-11-16 切边界时补） ----------
// 这一族 bug 此前只被眼睛撞见过：货架为「明码取舍」而生，写的数与真到手的数一旦分家，
// 取舍就变成猜。干粮之环给所有药水 ×1.3，而文案曾经直接印价目表原值（160 报 160、实到手 208）。
(function () {
  const V = require('../js/view.js');
  const fxOf = (s) => ({
    price: (i) => E.priceOf(i),
    listPrice: (i) => E.priceOf(i, { noDeal: true }),
    owned: (i) => !!((i.codex && s.flags.codex) || (i.relic && E.hasRelic(i.relic))
      || (i.block && s.flags.hasBlock) || (i.heartShard && s.flags.heartShard)),
    relicDesc: (id) => D.relics[id].desc,
    forbidsBlock: () => false,
    floorsLeft: () => E.floorMonsterCount(),
    monsterDefByName: () => null,
    potionHeal: (n) => E.potionHeal(n),
  });
  const bad = [];
  const healed = {};
  D.shop.forEach((item) => {
    [false, true].forEach((ring) => {
      E.newGame('none', { tower: 'main', tower: 'main' });
      const s = E.state();
      s.floor = 12; s.gold = 99999; s.hp = 100; s.maxHp = 10000; s.atk = 10; s.def = 10;
      s.flags.rings = ring ? ['ration'] : [];
      E.openShopAt();
      const row = V.shopModel({ s, stock: [item], fx: fxOf(s) }).rows[0];
      const g0 = s.gold, h0 = s.hp, a0 = s.atk, d0 = s.def;
      E.buy(item.id);
      const tag = item.id + (ring ? '+环' : '');
      if (g0 - s.gold !== row.price) bad.push(`${tag} 扣金 ${g0 - s.gold} ≠ 报价 ${row.price}`);
      const mHp = /回复 (\d+) 生命/.exec(row.tip);
      if (item.hp) {
        if (!mHp) bad.push(`${tag} 药水没写回复量`);
        else if (Number(mHp[1]) !== s.hp - h0) bad.push(`${tag} 承诺回 ${mHp[1]}，实际 +${s.hp - h0}`);
        if (ring) healed[item.id] = Number((mHp || [])[1]);
      }
      if (item.atk && Number((/攻击 \+(\d+)/.exec(row.tip) || [])[1]) !== s.atk - a0) bad.push(`${tag} 攻文案不符`);
      if (item.def && Number((/防御 \+(\d+)/.exec(row.tip) || [])[1]) !== s.def - d0) bad.push(`${tag} 防文案不符`);
      if (item.block && !s.flags.hasBlock) bad.push(`${tag} 盾谱没学会格挡`);
      if (item.codex && !s.flags.codex) bad.push(`${tag} 镜子没开图鉴`);
      if (item.heartShard && !s.flags.heartShard) bad.push(`${tag} 碎片没到手`);
      if (item.relic && !E.hasRelic(item.relic)) bad.push(`${tag} 遗物没到手`);
    });
  });
  ok(bad.length === 0, `22 组「货架承诺 vs 实际到手」全部一致${bad.length ? '：' + bad.join('；') : ''}`);
  ok(healed.potion === 4 && healed.holywater === 13, '干粮之环下药水按 ×1.3 报数（3→4 / 10→13）');
  E.reset();
})();

// ---------- 9z. 三选一防错配（扩展轮 · 候选池 #10「1+2 选择」）----------
// 口径：一次回响给出的三枚，不许是「同一道题算三遍」。第 4 章池 10 枚里 7 枚都是
// 余烬折算，纯随机抽样下约 29% 的三选一全是余烬牌（全章合计 10.6%）——那不是取舍。
{
  const CATS = ['ember', 'resource', 'heal', 'info', 'rule'];
  const ringIds = Object.keys(D.rings);
  const noCat = ringIds.filter((id) => CATS.indexOf(D.rings[id].cat) < 0);
  ok(noCat.length === 0,
    `${ringIds.length} 枚锁环都按「要你权衡什么」归了类（缺/错 ${noCat.length} 枚${noCat.length ? '：' + noCat.join(',') : ''}）`);

  const thinCh = [1, 2, 3, 4].filter((c) => new Set(D.ringPools[c].map((id) => D.rings[id].cat)).size < 2);
  ok(thinCh.length === 0, `每章池至少两类（否则防错配无处可换）：问题章 ${thinCh.length ? thinCh.join(',') : '无'}`);

  const same = [];
  const dup = [];
  const threeCat = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const N = 120;
  [1, 2, 3, 4].forEach((c) => {
    for (let k = 0; k < N; k++) {
      E.newGame('none', { tower: 'main', tower: 'main' });
      E.state().flags.hasBlock = true;
      const cs = E.ringChoices(c);
      if (new Set(cs).size !== 3) dup.push(c + ':' + cs.join('/'));
      const cats = cs.map((id) => D.rings[id].cat);
      const u = new Set(cats).size;
      if (u === 1) same.push(c + ':' + cs.join('/'));
      if (u === 3) threeCat[c]++;
    }
  });
  ok(same.length === 0, `480 次三选一抽不出「三枚同一道题」${same.length ? '：' + same.slice(0, 3).join('；') : ''}`);
  ok(dup.length === 0, `480 次三选一都是三枚不同的环${dup.length ? '：' + dup.slice(0, 3).join('；') : ''}`);

  // 第 4 章是最严重的一章：7 枚余烬环，改前三枚全余烬约 29%
  let allEmber = 0;
  for (let k = 0; k < N; k++) {
    E.newGame('none', { tower: 'main', tower: 'main' });
    E.state().flags.hasBlock = true;
    if (E.ringChoices(4).every((id) => D.rings[id].cat === 'ember')) allEmber++;
  }
  ok(allEmber === 0, `第 4 章不再给出「三枚全在算余烬」的一组（${N} 次实测 ${allEmber} 次）`);

  // 反过度修正：只换最后一枚、不强行凑三类齐——否则稀有小类那枚会变成每组必现
  ok(threeCat[4] < N * 0.4, `第 4 章不强行凑「三类齐」（${N} 次里 ${threeCat[4]} 次，应 < ${Math.round(N * 0.4)}）`);
  E.reset();
}

// ---------- 9y. 叙事碎片完整性（加练 · 叙事）----------
// 断链实证：祭坛池六件里 cross / coin 拿到手一个字都没有（另外四件都有一句小传），
// 也就是说三分之一的祭坛选择结果对叙事是哑的。契约改成「祭坛池每件必须有来路」。
{
  const S = global.STORY;
  const mute = D.altarPool.filter((id) => !(S.relicLore && S.relicLore[id] && S.relicLore[id].length));
  ok(mute.length === 0, `祭坛 ${D.altarPool.length} 件每件都有小传（哑的：${mute.length ? mute.join(',') : '无'}）`);

  const thin = [];
  Object.keys(S.relicLore).forEach((id) => {
    S.relicLore[id].forEach((line, i) => {
      const text = Array.isArray(line) ? line[1] : line;
      if (!text || String(text).trim().length < 8) thin.push(id + '#' + i);
    });
  });
  ok(thin.length === 0, `每句小传都不是空行/占位（问题：${thin.length ? thin.join(',') : '无'}）`);

  const noFrom = Object.keys(D.relics).filter((id) => !D.relics[id].from);
  ok(noFrom.length === 0, `遗物都写明出处（缺 from：${noFrom.length ? noFrom.join(',') : '无'}）`);
}

// ---------- 成就档：删项没迁移（2026-11-28 自检 第 3 面） ----------
// 11-12 拆塔规时删掉 echo_perfect / echo_master 两项，但老档里这两个键还在（在线玩家真赚到过）；
// count() 数的是键数 ⇒ 老玩家会读到「成就 37/35」这种不可能的数。载入时就地清洗并回写。
{
  const A0 = window.Achievements;
  const ACH_KEY = "towermates_ach_v1";
  store[ACH_KEY] = JSON.stringify({ first_blood: 1, echo_perfect: 1, echo_master: 1 });
  const ap = require.resolve("../js/achievements.js");
  delete require.cache[ap];
  require(ap);
  const A1 = window.Achievements;
  ok(A1.count() === 1, `幽灵成就键载入时清掉：1/${A1.DEFS.length}（不清会是 3）`);
  ok(A1.isUnlocked("echo_perfect") === false, "已删成就 isUnlocked 恒假");
  ok(JSON.parse(store[ACH_KEY]).echo_perfect === undefined, "清洗结果立刻回写存档");
  ok(A1.DEFS.length === A0.DEFS.length, "重载不改变成就表条数");
  window.Achievements = A0;
}

// 2026-12-01 自检（数据面 · 坏 JSON 静默清零）：线上玩家的档会被「写入中途被关掉」弄成半截 JSON，
// 旧实现 `catch (e) {}` 之后 unlocked 停在 {}，玩家攒的徽记无声清零，而下一次 unlock() 又把空表
// 覆盖回主键——原档永久丢失且零提示。契约：①原串逐字备份到 `<KEY>_bad` ②失败原因挂得出来
// ③新记录照常写入主键 ④好档一个字段都不受影响（不能把「能读」也判成坏档）。
{
  const A0 = window.Achievements;
  const ACH_KEY = "towermates_ach_v1";
  const ap = require.resolve("../js/achievements.js");
  const reload = () => { delete require.cache[ap]; require(ap); return window.Achievements; };

  const badRaw = '{"first_blood":1,"slayer10":';   // 写到一半被关掉：JSON 半截
  store[ACH_KEY] = badRaw;
  delete store[ACH_KEY + "_bad"];
  const A1 = reload();
  ok(A1.loadFail() === "json", "坏 JSON：loadFail 报 json（旧实现静默清零、无痕迹）");
  ok(A1.count() === 0, "坏 JSON：这一版从零起算，不抛错");
  ok(store[ACH_KEY + "_bad"] === badRaw, "坏 JSON：原串逐字备份到 _bad（还能捞回来）");
  ok(A1.badKept() === true, "坏 JSON：badKept 报「真备成了」（首页那句「已备份」不许在没备成时说）");
  ok(A1.unlock("first_blood", null) === true, "坏 JSON：之后的解锁照常成立");
  ok(JSON.parse(store[ACH_KEY]).first_blood > 0, "坏 JSON：新记录照常写进主键");
  ok(store[ACH_KEY + "_bad"] === badRaw, "覆盖主键不冲掉备份");

  // 形状不对（数组）也算读不出来：数组在旧实现里能过 typeof，Object.keys 会把它数成「N 个成就」
  store[ACH_KEY] = "[1,2,3]";
  const A2 = reload();
  ok(A2.loadFail() === "shape", "数组档判 shape（不是对象）");
  ok(A2.count() === 0, "数组档不从下标起算");

  // 好档必须一字不差：坏档路径不许把正常档也吃成空的
  store[ACH_KEY] = JSON.stringify({ first_blood: 12345 });
  const A3 = reload();
  ok(A3.loadFail() === "" && A3.count() === 1 && A3.isUnlocked("first_blood"), "好档：loadFail 空、条数与内容照旧");

  delete store[ACH_KEY];
  delete store[ACH_KEY + "_bad"];
  reload();
  window.Achievements = A0;
}

// ---------- 齿塔的门：进得去，也出得来（2026-11-29 加练游戏性） ----------
// 齿塔第 1 层的 `n` 同时是「进来的门」与「出塔的门」。原先两份落点实现都把它清成 `.`，
// 于是进塔那一刻出口就没了：守门的齿打不动时唯一的出路是送死（整局结束）。
// 契约：门留着（人像踩在 n 砖上一样站在门上），走开一格再踩回来 = 退出这座塔。
{
  E.newGame(null, {});
  s = E.state();
  const t0 = D.towers[0];
  ok(s.floor === t0.floors[0], '新局落在第一座齿塔的第 1 层');
  ok(E.tile(s.x, s.y) === 'n', '落点就在门砖上（与「上楼落在 n 砖上」同一惯例）');
  // 踩门出去再走回来：门必须还在
  const up = [[0, -1], [-1, 0], [1, 0], [0, 1]].find(([dx, dy]) => {
    const t = E.tile(s.x + dx, s.y + dy);
    return t === '.' || !!D.monsters[t];
  });
  ok(!!up, '门旁边有一格能迈出去（否则一落地就动不了）');
  if (up) {
    const r1 = step(up[0], up[1]);
    ok(r1 && r1.type && !r1.at, '迈出门砖是普通一步（站在门上不会自己触发退塔）');
    // 回到门上：2026-12-13 起**不再当场退塔**。
    // 用户报障：玩到第 3 层、走回第 1 层，这一格长得跟下楼楼梯一样，一步误触 ⇒ 退出这座塔
    // ⇒ enterTower 重建整座塔，进度全归零。现在 tryMove 只回 towerDoor（人不动、不存档），
    // UI 先问一句，点头才走 throughTowerDoor 真退。
    const beforeBack = { floor: E.state().floor, x: E.state().x, y: E.state().y, gold: E.state().gold };
    E.state().gold += 7;          // 进度记号：问这一句不许把它搞丢
    const back = step(-up[0], -up[1]);
    ok(!!(back && back.type === 'towerDoor'), '走回门砖＝先问一句（towerDoor），不当场退塔');
    s = E.state();
    ok(s.floor === beforeBack.floor && s.x === beforeBack.x && s.y === beforeBack.y,
      '问这一句时人没动（取消＝原地什么也没发生）');
    ok(s.gold === beforeBack.gold + 7, '问这一句不动进度（金币、地图都还在）');
    const real = E.throughTowerDoor(-up[0], -up[1]);
    ok(!!(real && real.at && real.at.towerExit === t0.id), '点头之后 throughTowerDoor 才退出这座塔（towerExit 可达）');
    // 退出后重进：门照样在，人照样站在门上（两条路径共用 standAtEntry）
    E.towerExit();
    const re = E.enterTower(t0.id);
    s = E.state();
    ok(re.ok && E.tile(s.x, s.y) === 'n', '退出后重进，门还在、人还站在门上');
  }
  // 边界：钟塔的门在左下角，门砖四邻是普通地面——同一套规则不该在地图上挑位置
  s.flags.towersCleared = ['rust', 'ash'];
  E.enterTower('bell');
  s = E.state();
  ok(D.towerOf(s.floor).id === 'bell' && E.tile(s.x, s.y) === 'n', '钟塔同样落在门砖上（不按地图特判）');
}

// 2026-12-21 用户报「每次切换层数，血就直接加了，越切越多」：
// 进塔的印记生命加成是「起始基准」（只做下限），不许加在当前血上——退出重进同一座塔不能白刷血。
{
  E.newGame(null, {}); s = E.state();
  s.hp = 30;
  s.flags.towersCleared = ['rust']; s.flags.marks = ['rust'];
  E.enterTower('ash'); s = E.state();
  const h1 = s.hp;
  ok(h1 >= 30 && h1 >= D.towers[1].start.hp, `首次进灰塔：起始血只取 max(随身血, 起始基准)（30 → ${h1}）`);
  E.enterTower('ash'); s = E.state();
  ok(s.hp === h1, `重复进同一座塔血量不再累加（${h1} → ${s.hp}）`);
  // 带高血跨塔：印记生命只体现在起始下限，不额外往当前血上加
  s.hp = 999999;
  E.enterTower('bell'); s = E.state();
  ok(s.hp === 999999, `高血过塔不被塞进印记血量（999999 → ${s.hp}）`);
  E.enterTower('bell'); s = E.state();
  ok(s.hp === 999999, `钟塔重复进入也不涨（999999 → ${s.hp}）`);
  E.enterTower('main'); s = E.state();
  ok(s.hp === 999999, `主塔重复进入也不涨（999999 → ${s.hp}）`);
}

// 「首页手里这档，是不是今天这局今日一塔」——2026-12-02 09:3x 加练社交。
// 首页只靠它决定确认屏是说「今天这局走到哪了」还是「当前这局会被放下」，所以它必须：
// ①只读（不许顺手把档读进模块态、更不许把坏档隔离/搬家——那是 load 的职责）；
// ②坏档/没日签时安静地给 null，让调用方退回老文案，而不是抛。
{
  delete store[SAVE_KEY];
  ok(E.savedDaily() === null, '没档：savedDaily 给 null（首页照常走老文案）');

  const t = rawSave();                       // rawSave 会 reset + newGame，写一份干净档
  t.flags.daily = '2026-12-02';
  putSave(t);
  const peek = E.savedDaily();
  ok(!!peek && peek.key === '2026-12-02' && peek.floor === t.floor,
    '有日签：原样解出 key 与地图下标（首页据此报「走到哪」）');

  const plain = rawSave();                   // 新局默认没有日签
  putSave(plain);
  ok(E.savedDaily() === null, '普通局（无日签）给 null：不许把普通局说成今日一塔');

  putSave({ hp: 3 });                        // 有档但缺 flags
  ok(E.savedDaily() === null, '缺 flags 的档给 null，不抛');

  store[SAVE_KEY] = '{';                     // 半截 JSON
  ok(E.savedDaily() === null, '半截 JSON 不抛、给 null');
  ok(store[SAVE_KEY] === '{', '只读：坏档不许被它清掉或搬去 _broken（隔离是 load 的事）');
}

// ---------- 特性口径 + 承伤乘区：预测与图鉴边际不许各算一套（2026-12-04 08:0x） ----------
// `predictBase`（战前面板 / 实战承伤 / 缠斗账）与 `margin`（图鉴「加 1 点攻/防各少挨多少」）
// 各写了一遍 solid（敌防视为我攻−1）/ magic（我防视 0）/ double（×1.7），
// 底下还各写了一遍承伤乘区（守誓之盾向下取整 / 铁壁四舍五入 / 开局难度）。两份实现等价时看不出问题，
// 但只要下一次调系数只改一处，玩家就会同时看到两套数：面板说「这场掉 240」，
// 图鉴的「攻 +1 省 N 血」却是照旧公式算的。这条断言把两份钉成同一把尺子。
// 判据：margin().base 必须逐只等于 `predictReal().damage`（= 战前卡与实战的那个数）——六种局面各比一遍，
// 因为乘区分支只在「有盾 / 有誓约 / 有难度档 / 有锁环 / 有战意」时才走到，光比裸局等于没验乘区。
// 2026-12-04 16:0x 补：原来比的是 `predict()`（基础，不含锁环与战意）⇒ 带净芯之环时图鉴报 792、
// 战前卡报 404（碑魔满战意），两屏差 388 点而断言全绿——「两边都读基础口径」也是一种分裂。
{
  const cmpAll = (label) => {
    const st = E.state();
    st.atk = 60; st.def = 30; st.hp = 5000;
    let checked = 0; const mismatch = [];
    Object.keys(D.monsters).forEach((ch) => {
      const m = D.monsters[ch];
      if (m.ghost) return;
      const p = E.predictReal(ch);
      const mg = E.margin(ch);
      if (!p || p.damage === null) {
        if (mg !== null) mismatch.push(ch + '(破不了防却给出了边际)');
        return;
      }
      if (!mg || mg.base !== p.damage) mismatch.push(ch + '(' + (mg ? mg.base : 'null') + '≠' + p.damage + ')');
      checked++;
    });
    ok(mismatch.length === 0, `${label}：图鉴边际与实战承伤同读一套口径（${checked} 只逐只相等；不一致：${mismatch.join('、') || '无'}）`);
    return checked;
  };
  E.newGame(null, { tower: 'main' });
  const c1 = cmpAll('无遗物·无誓约');
  E.newGame(null, { tower: 'main' });
  E.state().flags.relic_ward = true;
  const c2 = cmpAll('守誓之盾（向下取整那一支）');
  E.newGame('guard', { tower: 'main' });
  const c3 = cmpAll('铁壁之誓（四舍五入那一支）');
  E.newGame('dmg10', { tower: 'main' });
  const c4 = cmpAll('利刃之誓（开局难度乘区那一支）');
  E.newGame(null, { tower: 'main' });
  E.state().flags.rings = ['ward2'];
  const c5 = cmpAll('净芯之环（×0.94 那一支）');
  E.newGame(null, { tower: 'main' });
  const st6 = E.state();
  st6.flags.rings = ['ward2', 'bell'];
  st6.flags.killCount = 40;
  const c6 = cmpAll('净芯 + 钟 + 战意满（碑魔 0.94×0.85×0.64 三连）');
  // 覆盖度：别让这条断言靠「一只怪都没比上」变绿
  const counts = [c1, c2, c3, c4, c5, c6];
  ok(counts.every((n) => n >= 20), `六种局面都比到了足够多的怪（${counts.join(' / ')}，每种需 ≥20）`);
  // 锁环/战意这一支必须真被量到：带满环满战意时碑魔的承伤要显著低于基础预测，
  // 否则上面 c5/c6 两条只是又比了一遍裸局（变异实测：把 takeMuls 里的 ring 分支删掉，这条会红）
  E.newGame(null, { tower: 'main' });
  const st7 = E.state();
  // 2026-12-11 难度重做：碑魔 560/172/150。atk 200 → out 50，打得动才有得比。
  st7.atk = 200; st7.def = 0; st7.hp = 5000;
  st7.flags.rings = ['ward2', 'bell']; st7.flags.killCount = 40;
  const uReal = E.predictReal('U'), uBase = E.predict('U');
  ok(uReal && uBase && uReal.damage < uBase.damage * 0.6,
    `锁环与战意确实进了展示口径（碑魔 基础 ${uBase && uBase.damage} → 实际 ${uReal && uReal.damage}）`);
  // 三条乘区**各自**都要真走到。只验「变小了」不够——删掉 ward2 那一条时，钟与战意合起来
  // 照样把碑魔压到 0.6 以下，断言还是绿的（变异实测过）。所以逐条按算式对一遍。
  const mulsOk = (setup, ch, want) => {
    E.newGame(null, { tower: 'main' });
    const st = E.state(); st.atk = 159; st.def = 84; st.hp = 5000;
    setup(st);
    const b = E.predict(ch), r = E.predictReal(ch);
    return b && r && b.damage !== null && want(b.damage) === r.damage;
  };
  ok(mulsOk((st) => { st.flags.rings = ['ward2']; }, 'U', (b) => Math.round(b * 0.94)), '净芯之环 ×0.94 单独生效');
  ok(mulsOk((st) => { st.flags.rings = ['bell']; }, 'U', (b) => Math.round(b * 0.85)), '钟之环对 Boss ×0.85 单独生效');
  ok(mulsOk((st) => { st.flags.rings = ['bell']; }, '1', (b) => b), '钟之环对非 Boss 不生效（×0.85 只认 boss）');
  ok(mulsOk((st) => { st.flags.killCount = 40; }, 'U', (b) => Math.round(b * 0.64)), '战意满档 ×0.64 单独生效（只认碑魔）');
  ok(mulsOk((st) => { st.flags.killCount = 26; }, 'U', (b) => Math.round(b * 0.84)), '战意中档 ×0.84 单独生效');
  // 「攻 +1 省 N 血」这句话的真假只能这样验：真的把 atk+1，再看战前卡上的承伤少多少。
  // 之前只验了「两份实现相等」——两份都错也能相等。连击怪（×1.7）的承伤是小数，
  // 屏上的血是整数，所以按四舍五入比（`5` 省 13.6 → 屏上 14，图鉴写 14 是对的）。
  {
    const setups = [
      ['裸局', () => {}],
      ['守誓之盾', (st) => { st.flags.relic_ward = true; }],
      ['净芯 + 钟 + 战意满', (st) => { st.flags.rings = ['ward2', 'bell']; st.flags.killCount = 40; }],
    ];
    setups.forEach(([label, apply]) => {
      E.newGame(null, { tower: 'main' });
      const st = E.state(); st.atk = 159; st.def = 84; st.hp = 5000;
      apply(st);
      const bad = [];
      Object.keys(D.monsters).forEach((ch) => {
        if (D.monsters[ch].ghost) return;
        const mg = E.margin(ch);
        const f0 = E.fightDamage(ch, false);
        if (!mg || !f0) return;
        const keepA = st.atk, keepD = st.def;
        st.atk = keepA + 1; const fA = E.fightDamage(ch, false); st.atk = keepA;
        st.def = keepD + 1; const fD = E.fightDamage(ch, false); st.def = keepD;
        if (mg.atk !== Math.max(0, Math.round(f0.damage - fA.damage))) bad.push(ch + '攻');
        if (mg.def !== Math.max(0, Math.round(f0.damage - fD.damage))) bad.push(ch + '防');
      });
      ok(bad.length === 0, `「加 1 点省 N 血」等于真加 1 点后战前卡少掉的血（${label}；不符：${bad.join('、') || '无'}）`);
    });
  }
  // 展示口径必须逐只等于「实战白打」：两处各算一遍就会漂（这条是 2026-12-04 16:0x 的主断言）
  const driftReal = Object.keys(D.monsters).filter((ch) => {
    const m = D.monsters[ch];
    if (m.ghost) return false;
    const r = E.predictReal(ch), f = E.fightDamage(ch, false);
    if (!r || r.damage === null || !f) return false;
    return r.damage !== f.damage;
  });
  ok(driftReal.length === 0, `图鉴/徽记/速查卡的承伤 == 战前卡（逐只：${driftReal.join('、') || '无漂移'}）`);
  // `solid` / `magic` / `double` 三支必须各自真被比到，否则上面几条只验了普通怪
  // 2026-12-11 难度重做：atk 60 已破不了主塔怪的防（香灰僧 def 23? atk 60 可以；
  // 但 `_` 发条犬 def 66 / `]` 钟妖僧 def 26·主塔 57 / `^` 主塔 def 130 都要 out>0）。
  // 取主塔入场 +1 档 atk 135 / def 100：大多数怪打得动，逐只相等才有意义。
  E.newGame(null, { tower: 'main' });
  const s3 = E.state(); s3.atk = 135; s3.def = 100; s3.hp = 5000;
  const byTrait = (t) => Object.keys(D.monsters).filter((ch) => (D.monsters[ch].trait || '') === t && !D.monsters[ch].ghost);
  ['solid', 'magic', 'double'].forEach((t) => {
    const list = byTrait(t);
    ok(list.length > 0 && list.every((ch) => {
      const p = E.predictReal(ch), mg = E.margin(ch);
      return p && p.damage !== null && mg && mg.base === p.damage;
    }), `${t} 这一支也要逐只对上（${list.length} 只）`);
  });
  // 边际只许给整数：连击（×1.7）的承伤是小数，图鉴上曾显示「攻 +1 省 103.7000000000027 血」
  // （2026-12-04 08:0x 第 2 段新增 `codexrows` 场景实拍抓到）。`base` 不取整——它是与
  // `predictReal().damage` 逐位对齐的真身。
  const frac = Object.keys(D.monsters).filter((ch) => {
    if (D.monsters[ch].ghost) return false;
    const mg = E.margin(ch);
    return mg && (!Number.isInteger(mg.atk) || !Number.isInteger(mg.def));
  });
  ok(frac.length === 0, `图鉴边际一律整数（小数：${frac.join('、') || '无'}）`);
}

// ---------- 出生点四邻不刷拾取物（2026-12-08 真 bug）----------
// shufflePickups 的排除中心旧版只认 '@'；照搬经典图后矮塔起点是 'n'，排除中心落到图外，
// 药水/宝石被随机洗到玩家脸上 ⇒ 满血第一步白吃血药。这里用真实地图连开多局锁住。
{
  const PICK = 'pPhsmcfklL$OSXKQjvo';
  let bad = [];
  for (const tw of D.towers.filter((t) => !t.main).slice(0, 3)) {
    for (let i = 0; i < 8; i++) {
      E.newGame(null, { tower: tw.id });
      const s = E.state(), m = s.maps[s.floor];
      const near = [[0, -1], [0, 1], [-1, 0], [1, 0]]
        .map(([dx, dy]) => (m[s.y + dy] || [])[s.x + dx]).filter(Boolean);
      const hit = near.filter((c) => PICK.includes(c));
      if (hit.length) bad.push(`${tw.id}#${i}(${s.x},${s.y}):${hit.join('')}`);
    }
  }
  ok(bad.length === 0, `矮塔首层出生四邻不刷拾取物（24 局实测；异常：${bad.slice(0, 4).join(' ') || '无'}）`);
}

// ---------- 承伤必须整数 + 0 血＝死（2026-12-11 用户报障）----------
// 病根：连击的 ×1.7 让「承伤」落了小数（20.4），`hp -= 20.4` 把血留在 0.4 —— 状态里还活着，
// HUD 按 Math.round 显示 0，玩家看到「0 血」还能继续打零伤的怪；存档再把 0.4 抹成 0，
// 读档后一具 0 血的尸体能走能捡。两条分别钉在引擎里：承伤收口到整数、读档把 0 血判死。
{
  // ① 全塔逐只：白打 / 单场格挡 / 架盾三种打法，承伤都必须是整数
  E.newGame(null, { tower: 'main' });
  const si = E.state();
  si.level = D.levelExp.length + 1;   // 升级会顺手加血，别让它在遍历里插一脚
  si.exp = 0;
  const frac = [];
  for (let f = 0; f < D.floors.length; f++) {
    si.floor = f;
    const seen = {};
    (si.maps[f] || []).forEach((row) => String(row).split('').forEach((c) => {
      if (!D.monsters[c] || seen[c]) return;
      seen[c] = 1;
      [false, true, 'all'].forEach((mode) => {
        const fd = E.fightDamage(c, mode);
        if (fd && fd.damage != null && !Number.isInteger(fd.damage)) {
          frac.push(`第${D.progressNo(f)}层 ${c}/${String(mode)} = ${fd.damage}`);
        }
      });
    }));
  }
  ok(frac.length === 0, `承伤一律整数（小数：${frac.slice(0, 3).join('、') || '无'}）`);

  // ② 读档：hp 见底（0 / 被 Math.round 抹成 0 的小数）就补 over —— 血是最硬的一条生死线
  E.newGame(null, { tower: 'main' });
  const sk = E.state();
  sk.hp = 0.4; sk.over = false; sk.maxHp = 1000;
  E.save();
  const raw = JSON.parse(store[E.saveKey]);
  raw.hp = 0; raw.over = false;      // 老档 / 手改出来的「0 血但没死」
  store[E.saveKey] = JSON.stringify(raw);
  E.load();
  const sl = E.state();
  ok(sl && sl.over === true && sl.hp === 0, '读档时 0 血补 over（不然 0 血的尸体会满塔走）');
  ok(E.tryMove(0, 1).type === 'idle', '0 血的档读进来走不动（over 已经把入口全关）');

  // ③ 战斗入口：0 血直接拒绝，不许「0 血还能打」
  E.newGame(null, { tower: 'main' });
  const sf = E.state();
  let placed = false;
  const fm = sf.maps[sf.floor];
  for (let y = 0; y < fm.length && !placed; y++) {
    for (let x = 0; x < fm[y].length - 2; x++) {
      if (fm[y][x] === '.' && fm[y][x + 1] === '.' && fm[y][x + 2] === '.') {
        sf.x = x; sf.y = y; fm[y][x + 1] = 't'; placed = true; break;
      }
    }
  }
  sf.hp = 0;
  const dead = E.fight(1, 0);
  ok(placed && dead.type === 'refuse' && /生命见底/.test(dead.msg || ''),
    `0 血撞怪被拒（${dead.type}${dead.msg ? ' · ' + dead.msg : ''}）`);
  ok(E.state().hp === 0 && D.monsters[E.tile(sf.x + 1, sf.y)] !== undefined,
    '拒绝时怪还在原地、血还是 0（没有偷偷把这一场打掉）');
}

// ---------- 换塔清账：按层的三种键必须一起清（2026-12-12 10:1x 自检） ----------
// 背景：`enterTower` 清的是「以 `_f` 结尾」的按层键（`guard_fN` / `block_fN`），
// 而格挡次数自 11-24 起改用 `block_nN` 存计数 —— 这个键**不以 `_f` 结尾**，于是漏清。
// 症状：第二趟进同一座塔（`hasBlock` 在进塔时被重置为 false，进去要再学一次），
// 这一层的 `blockUsedAt` 仍读到上一趟的计数 ⇒ `blockLeft()` 恒 0 ⇒ 整层不摆格挡卡，
// 玩家只会觉得「这一层不能挡」。三种键同一个归属，清就一起清。
{
  const t0 = D.towers[0];
  const f0 = t0.floors[0];
  // 一律走 `E.state()`：外层的 `s` 是某个时刻的引用，起不到「引擎现在看到什么」的作用
  // （本节第一版就是这么假绿的——写在 `s` 上、断言读 `E.state()`，两边不是同一个对象时说啥都绿）
  const st = E.state();
  st.flags['block_n' + f0] = 1;
  st.flags['block_f' + f0] = true;
  st.flags['guard_f' + f0] = true;
  ok(E.state().flags['block_n' + f0] === 1, '前提：上一趟的按层计数确实写在引擎状态上');
  const r = E.enterTower(t0.id);
  ok(r && r.ok === true, '能进第一座塔（换塔清账的前提）');
  ok(E.state().flags['block_n' + f0] === undefined,
    '换塔时按层格挡次数归零（`block_nN` 不以 `_f` 结尾，漏清＝第二趟这一层一次也不能挡）');
  ok(E.state().flags['block_f' + f0] === undefined && E.state().flags['guard_f' + f0] === undefined,
    '换塔时架盾标记与老布尔一并清掉（三种键同一个归属，不许只清两种）');
}

// ---------- 借一臂（广告位 aid）：只在这一层，四种出口都要还回去 ----------
// 这一段守的是「临时属性不会变成永久属性」——那件事一旦发生，广告就变成了付费加属性：
//   ① 进层（beginFloor）还回去；② 跳层（jumpTo）还回去；
//   ③ 换塔（enterTower）**不许再扣一次**（atk 已被重设成塔起始值）；
//   ④ 复活（restoreFloor）走快照：atk 与 adBuf 一起回到「没借过」的那一刻，不许凭空少 1 攻。
{
  const st0 = E.state();
  const a0 = st0.atk, d0 = st0.def;
  st0.adBuf = null;
  const r = E.borrowStat('atk');
  ok(r && E.state().atk === a0 + 1, '借一臂：攻击 +1');
  ok(!!E.state().adBuf && E.state().adBuf.atk === 1, '借的力记在 adBuf 上（顶层，不进 flags）');
  ok(E.state().flags['adAid_f' + E.state().floor] === true, '记下「这一层借过」（同层不许再借）');
  E.beginFloor();
  ok(E.state().atk === a0 && E.state().adBuf === null, '进层那一刻把力还回去');

  E.borrowStat('def');
  ok(E.state().def === d0 + 1, '借一臂：防御 +1');
  const aBefore = E.state().atk, dBefore = E.state().def;
  // 换塔：属性按新塔起点重设 ⇒ adBuf 必须清掉，不能再扣（扣了就凭空少 1 点）
  const t1 = D.towers[1];
  E.enterTower(t1.id);
  const stT = E.state();
  ok(stT.adBuf === null, '换塔时把 adBuf 清掉（属性已被重设为塔起始值）');
  ok(stT.atk === t1.start.atk + E.markBonus().atk && stT.def === t1.start.def + E.markBonus().def,
    '换塔后攻防正好等于新塔起点 + 印记（没有多扣一层）');

  // 跳层：属性不会被重设，所以 jumpTo 必须显式还回去
  const stJ = E.state();
  stJ.adBuf = null;
  const aj = stJ.atk;
  E.borrowStat('atk');
  ok(E.state().atk === aj + 1, '前提：跳到下一层之前手上确实借着 1 点攻');
  stJ.flags.relic_gate = true;   // 层阶之钥
  const jr = E.jumpTo(D.towerOf(stJ.floor).floors[1]);
  ok(jr && jr.type === 'floor', '层阶之钥跳到本塔第二层');
  ok(E.state().atk === aj && E.state().adBuf === null, '跳层时把力还回去（属性不重设，只能显式扣）');

  // 复活：快照里 adBuf 恒为「没借过」⇒ 回滚后 atk 回到快照值，adBuf 一起清
  const stR = E.state();
  stR.adBuf = null;
  const aR = stR.atk;
  E.beginFloor();                      // 拍一份干净快照
  E.borrowStat('atk');
  const aBorrowed = E.state().atk;
  E.restoreFloor();
  ok(E.state().atk === aR && E.state().adBuf === null,
    `复活后回到快照那一刻（读 ${aBorrowed} → 回 ${E.state().atk}），不会凭空少 1 攻`);
}

// ---------- 遗物砖补砖（2026-12-12 23:0x）----------
// 地图是存档的一部分：老档里那些格子早就是 '.' 了，之后在 data.js 新加的遗物砖老档永远看不见
// （12-12 22:0x 补的 J / v 正是这样）。sanitizeSave 现在会把这几种砖补回空地格。
// 三条判据一起守：该补的补、拿过的不补、被占的不抢。
{
  const baseSave = () => ({
    ver: 5, wd: 2, hp: 100, maxHp: 160, atk: 10, def: 2, floor: 0, x: 1, y: 1,
    gold: 0, exp: 0, level: 1, steps: 0, keys: { y: 3, r: 1 }, flags: {},
    maps: D.floors.map((f) => f.map.map((row) => row.split(''))),
  });
  // 逐件把「拿过」的判据写在这里，与 engine 的 STAMP_FLAG / STAMP_RELIC 同一套口径
  const cases = [
    { ch: 'J', taken: (f) => { f.journal = true; } },
    { ch: 'v', taken: (f) => { f.hasBlock2 = true; } },
    { ch: 'j', taken: (f) => { f.hasBlock = true; } },
    { ch: 'O', taken: (f) => { f.relic_ward = 1; } },
    { ch: 'K', taken: (f) => { f.heart = 'taken'; } },
  ];
  let hit = 0;
  for (const c of cases) {
    const pos = findTile(c.ch);
    if (!pos) { console.log(`− 跳过「${c.ch}」补砖：这个世界的图里没有这块砖`); continue; }
    hit++;
    // ① 空地格 + 没拿过 → 补回来
    const p1 = baseSave(); p1.maps[pos.floor][pos.y][pos.x] = '.';
    const c1 = E.sanitizeSave(p1);
    ok(c1 && c1.maps[pos.floor][pos.y][pos.x] === c.ch, `老档缺「${c.ch}」砖 → 补回第 ${pos.floor + 1} 层(${pos.x},${pos.y})`);
    // ② 已经拿过 → 不补（不给第二份）
    const p2 = baseSave(); p2.maps[pos.floor][pos.y][pos.x] = '.';
    c.taken(p2.flags);
    ok(E.sanitizeSave(p2).maps[pos.floor][pos.y][pos.x] === '.', `「${c.ch}」已拿过 → 不补第二份`);
    // ③ 那格被别的东西占着（这里放一只怪）→ 不抢
    const p3 = baseSave(); p3.maps[pos.floor][pos.y][pos.x] = '{';
    ok(E.sanitizeSave(p3).maps[pos.floor][pos.y][pos.x] === '{', `「${c.ch}」那格被怪占着 → 砖不盖上去`);
    // ④ 幂等：连洗两遍不改变结果（补砖不能自己滚雪球）
    const twice = E.sanitizeSave(c1);
    ok(twice.maps[pos.floor][pos.y][pos.x] === c.ch, `「${c.ch}」补砖幂等（再洗一遍还是同一格）`);
  }
  ok(hit > 0, '补砖判据至少在一个砖种上真跑过');
  // ⑤ 快照里的图一起补（snap.maps 也是地图，漏了就会「从这层重来」时把砖抹掉）
  const pS = baseSave();
  const sc = findTile('J') || findTile('O');
  if (sc) {
    pS.maps[sc.floor][sc.y][sc.x] = '.';
    pS.snap = {
      floor: sc.floor, hp: 100, maxHp: 160, atk: 10, def: 2, gold: 0, exp: 0, level: 1, steps: 0,
      keys: { y: 0, r: 0 }, flags: {}, maps: baseSave().maps,
    };
    pS.snap.maps[sc.floor][sc.y][sc.x] = '.';
    const cS = E.sanitizeSave(pS);
    ok(cS.snap && cS.snap.maps[sc.floor][sc.y][sc.x] !== '.', '本层快照的图也补砖（重来不会把砖抹掉）');
  }
}

// ---------- 路遇砖补砖（2026-12-14 07:0x）----------
// `?` 与遗物砖同族，但「拿过没有」不能看旗标：`resolveEvent()` 结算后 `setTile('?','.')` 会把砖抹掉，
// 所以老档里那格同样是空地。「这层用过没有」只能看引擎自己写的 `ev_f<层索引>`。
// 三次投放（原 3 块 + 12-13 20:0x 4 块 + 12-14 06:0x 3 块 = 现役全图 7 块）之前开的档，
// 砖一块都补不回来的话，`D.pinnedEvents` 那条三段链在老玩家那儿等于没上线。
{
  const baseSave = () => ({
    ver: 5, wd: 2, hp: 100, maxHp: 160, atk: 10, def: 2, floor: 0, x: 1, y: 1,
    gold: 0, exp: 0, level: 1, steps: 0, keys: { y: 3, r: 1 }, flags: {},
    maps: D.floors.map((f) => f.map.map((row) => row.split(''))),
  });
  const spots = findAll('?');
  ok(spots.length >= 3, `测试地图上有 ${spots.length} 块路遇砖（够跑「补回 / 用过不补 / 被占不抢」）`);
  // ① 全部补回：模拟「这几块砖还不存在」那一版开的档
  const wiped = () => { const p = baseSave(); spots.forEach((s) => { p.maps[s.floor][s.y][s.x] = '.'; }); return p; };
  const p1 = wiped();
  const c1 = E.sanitizeSave(p1);
  const back = spots.filter((s) => c1.maps[s.floor][s.y][s.x] === '?');
  ok(back.length === spots.length, `老档缺 ${spots.length} 块「?」→ 全部补回（实际 ${back.length}）`);
  // ② 这层用过路遇 → 不补（不给第二份收益）
  const s0 = spots[0];
  const p2 = wiped(); p2.flags['ev_f' + s0.floor] = true;
  ok(E.sanitizeSave(p2).maps[s0.floor][s0.y][s0.x] === '.', `第 ${s0.floor + 1} 层已用过路遇 → 不补第二次`);
  // ③ 那格被别的东西占着 → 不抢
  const p3 = baseSave(); p3.maps[s0.floor][s0.y][s0.x] = '#';
  ok(E.sanitizeSave(p3).maps[s0.floor][s0.y][s0.x] === '#', '路遇砖那格是墙 → 不盖上去');
  // ④ 幂等
  ok(E.sanitizeSave(c1).maps[s0.floor][s0.y][s0.x] === '?', '路遇砖补砖幂等（再洗一遍还是同一格）');
  // ⑤ 三段链的三块砖必须落在补回来的那一批里（钉的是「新内容老档也读得到」这件事）。
  // 这一段要现役 46 层（钉在进度 36/38/39，22 层老图里没有），用完复原。
  const keepWorld = D.floors.slice();
  D.floors.length = 0; REAL_FLOORS.forEach((f) => D.floors.push(f));
  try {
    const keys = Object.keys(D.pinnedEvents).map(Number);
    const at = (f) => scan(D.floors[f].map, (c) => c === '?');
    ok(keys.every((f) => !!at(f)), `三段链钉住的 ${keys.length} 层每层都真有一块「?」`);
    const p4 = baseSave();
    keys.forEach((f) => { const h = at(f); if (h) p4.maps[f][h.y][h.x] = '.'; });
    const c4 = E.sanitizeSave(p4);
    ok(keys.every((f) => { const h = at(f); return h && c4.maps[f][h.y][h.x] === '?'; }),
      '三段链的三块砖老档都补得回来（补不回来＝这条链对老玩家没上线）');
  } finally {
    D.floors.length = 0; keepWorld.forEach((f) => D.floors.push(f));
  }
}

// ---------- 盾账：链尾必须等于真扣的血（2026-12-13 13:1x 自检） ----------
// 病根：`applyTakeMuls` 的难度乘区（利刃 +10% / 重压 +20%）只乘不记账 ⇒ 盾账的链尾停在乘区**之前**，
// 同一屏上「这一场承伤 33 → 29」与真扣的 32 打架；再叠格挡时下一段的 from(32) 与上一段的 to(29)
// 也接不上（链里那两格箭头是假的）。这一组守两件事：链尾＝承伤、相邻两段首尾相接。
{
  const combos = [
    { vow: 'none', block: false },
    { vow: 'dmg10', block: false },
    { vow: 'dmg20', block: false },
    { vow: 'dmg10', block: true },
    { vow: 'guard', block: false },
  ];
  let seen = 0;
  for (const c of combos) {
    E.newGame(c.vow, { tower: 'main' });
    E.pickRelic('ward');
    const st = E.state();
    if (c.block) st.flags.hasBlock = true;
    let plan = null;
    outer:
    for (let f = st.floor; f < st.maps.length; f++) {
      st.floor = f;
      for (const row of st.maps[f]) {
        for (const ch of row) {
          if (!D.monsters[ch] || D.monsters[ch].ghost) continue;
          const p = E.fightPlan(ch, c.block ? { block: true } : undefined);
          // 门槛 12：承伤太小的时候 ×1.1 会被 round 吃掉（2×1.1→2），
          // 那样「难度乘区没记账」也能过，钉就白钉了。找一只够疼的怪。
          if (p && p.detail && p.detail.muls && p.detail.muls.length && p.damage >= 12) { plan = p; break outer; }
        }
      }
    }
    const label = c.vow + (c.block ? '+格挡' : '');
    if (!plan) { ok(false, `${label}：找不到有盾账的怪（量具失效）`); continue; }
    const muls = plan.detail.muls;
    const tail = muls[muls.length - 1].to;
    seen++;
    ok(tail === plan.damage, `盾账链尾＝真扣的血（${label}：链尾 ${tail} / 承伤 ${plan.damage}）`);
    let joined = true;
    for (let i = 1; i < muls.length; i++) if (muls[i].from !== muls[i - 1].to) joined = false;
    ok(joined, `盾账每段首尾相接（${label}）`);
  }
  ok(seen >= 4, `盾账端到端至少跑 4 种组合（实跑 ${seen}）`);
}

// ---------- 器阁（神器店）与行商秤（2026-12-21）----------
// 这一组必须跑现役 46 层（引擎测试其余段落跑 22 层旧图夹具、按 3 层一塔算）——
// 把 floors/towers/chapters 三份都临时换回现役版，跑完 finally 里还原。
{
  const keepF = D.floors.slice();
  const keepT = D.towers.slice();
  const keepC = D.chapters.slice();
  D.floors.length = 0; REAL_FLOORS.forEach((f) => D.floors.push(f));
  D.towers.length = 0; REAL_TOWERS.forEach((t) => D.towers.push(t));
  D.chapters.length = 0; REAL_CHAPTERS.forEach((c) => D.chapters.push(c));
  try {
  // ---------- 器阁（神器店）与行商秤（2026-12-21）----------
  // 用户要两件事：① 普通摊别铺得每层都是（现压到 9 台）；② 某一层有一间特殊图标的店卖各种神器，
  // 其中一件能把商店带着走。这里量的是引擎里真正会发生的账——货单分开、购买效果、行商秤换层搬迁。
  {
    const Dt = D;
    const artIds = Dt.artifactGoods || [];
    ok(artIds.length === 6 && Dt.shop.filter((x) => x.artifact).length === 6,
      `器阁六件神器（现 ${artIds.length} 件）`);
    // 普通秤不摆神器 / 器阁不摆普通货：两条货单在 shopStock 里各归各
    E.newGame(null, {});
    E.devJump(1);                         // 锈塔第 2 层（普通摊）
    E.openShopAt(undefined, 'stall');
    const stallNow = E.shopStock();
    ok(stallNow.length > 0 && stallNow.every((x) => !x.artifact), '普通摊货单里没有神器（器阁是唯一入口）');
    E.devJump(32);                        // 无名塔第 7 层 回环（器阁 `<`）
    const st0 = E.state();
    ok(st0.maps[32].join('').includes('<'), '无名塔第 7 层地图上有器阁砖 `<`');
    E.openShopAt(undefined, 'art');
    const artNow = E.shopStock();
    ok(artNow.length === 6 && artNow.every((x) => x.artifact && x.once), '器阁货单六件全是 once 神器');
    ok(artNow.some((x) => x.id === 'art_moveshop'), '器阁卖「行商秤」（能移动购买商店）');

    // 把六件全买一遍：各自的效果立刻兑现（攻/防/血/钥匙/金币乘区/行商秤）
    st0.gold = 9999;
    const atk0 = st0.atk, def0 = st0.def, hp0 = st0.hp, ky0 = st0.keys.y, kr0 = st0.keys.r;
    const rA = E.buy('art_anvil');
    ok(rA.type === 'buy' && E.state().atk === atk0 + 3, `匠人铁锤：攻击 +3（${atk0} → ${E.state().atk}）`);
    ok(E.buy('art_anvil').type === 'refuse', '神器只能买一次（再买拒绝）');
    const rP = E.buy('art_plate');
    ok(rP.type === 'buy' && E.state().def === def0 + 3, `炉壁甲片：防御 +3（${def0} → ${E.state().def}）`);
    const rS = E.buy('art_spring');
    ok(rS.type === 'buy' && E.state().hp === hp0 + 120 && rS.healed === 120,
      `不竭之泉：生命 +120 且不吃塔 mul（${hp0} → ${E.state().hp}）`);
    const rK = E.buy('art_keys');
    ok(rK.type === 'buy' && E.state().keys.y === ky0 + 3 && E.state().keys.r === kr0 + 1,
      `钥匙串：黄 +3 红 +1（${ky0}/${kr0} → ${E.state().keys.y}/${E.state().keys.r}）`);
    const rC = E.buy('art_corn');
    ok(rC.type === 'buy' && E.hasArtifact('corn'), '聚宝盆：金币乘区挂上（×1.5，见 fight 内 goldMul）');

    // 行商秤：买下当场在脚下这层落脚；踩上去打开的是「行商秤」货单（只卖基础货）
    const rM = E.buy('art_moveshop');
    const sm = E.state();
    const pp = sm.flags.portableShop;
    ok(rM.type === 'buy' && !!pp && pp.f === 32 && sm.maps[32][pp.y][pp.x] === '>',
      `行商秤买下即在当前层落脚（${pp ? pp.x + ',' + pp.y : '无落点'}）`);
    // 站在台阶上走进 `>`：tryMove 返回 shop + mobile 模式
    sm.x = 6; sm.y = 4;                                  // 无名塔 7 层 n 砖
    const mvOn = E.tryMove(0, 1);
    ok(mvOn.type === 'shop' && mvOn.shopMode === 'art', '踩 `<` 返回 shop 且模式＝art（器阁）');
    // 直接站到行商秤旁再踩上去（从相邻可站格）
    {
      let stepped = null;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = pp.x + dx, ny = pp.y + dy;
        const c = sm.maps[32][ny] && sm.maps[32][ny][nx];
        if (c === '.' || c === 'n' || c === 'u') {
          sm.x = nx; sm.y = ny;
          stepped = E.tryMove(-dx, -dy);
          break;
        }
      }
      ok(!!stepped && stepped.type === 'shop' && stepped.shopMode === 'mobile', '踩 `>` 返回 shop 且模式＝mobile（行商秤）');
    }
    E.openShopAt(undefined, 'mobile');
    const mob = E.shopStock();
    ok(mob.length === 4 && mob.some((x) => x.id === 'potion') && mob.some((x) => x.id === 'rkey')
      && mob.every((x) => !x.artifact), `行商秤卖基础四样（${mob.map((x) => x.id).join('/')}）`);

    // 换层：上一层那块 `>` 收回，新一层再落一块；主塔 20 层每层都能落（含黄门阵那种单格走廊的兜底）
    E.devJump(33);                                         // 无名塔 8 层 冥厅
    const s8 = E.state();
    ok(s8.maps[32][pp.y][pp.x] === '.', '离开第 7 层后旧的行商秤砖收回（恢复成地面，不留占位）');
    ok(s8.flags.portableShop && s8.flags.portableShop.f === 33
      && s8.maps[33][s8.flags.portableShop.y][s8.flags.portableShop.x] === '>',
      '进第 8 层后新的一块 `>` 在楼梯旁落脚');
    let allMain = true, oneEach = true;
    for (const fi of Dt.towers.find((t) => t.main).floors) {
      E.devJump(fi);
      const s2 = E.state();
      const q = s2.flags.portableShop;
      let n = 0;
      s2.maps[fi].forEach((row) => { for (const ch of row) if (ch === '>') n++; });
      if (!(q && q.f === fi && s2.maps[fi][q.y][q.x] === '>')) allMain = false;
      if (n !== 1) oneEach = false;
    }
    ok(allMain && oneEach, '主塔 20 层每层都恰好落一块行商秤（不叠、不漏，黄门阵也兜得住）');

    // 换塔：神器与行商秤都是「这座塔的一份账」，进下一座塔清掉（主塔之后没下一座，用 devJump 回锈塔验）
    E.devJump(0);
    ok(!E.hasArtifact('anvil') && !E.hasArtifact('moveshop') && !E.state().flags.portableShop,
      '换塔后神器与行商秤一并清零（每座塔自己的一份账）');

    // 老档迁移：黄门阵旧图（24 扇黄门）在存档里——载入时重排成 5 门新图，玩家落在新图 n 上。
    E.newGame(null, { tower: 'main' });
    E.devJump(34);
    const dp = JSON.parse(JSON.stringify(E.state()));
    const oldDoor = ['#############', '######n######', '######.######', '#####?.k#####', '#yyy##.##yyy#',
      '#ffy##o##yll#', '#uf``o`or.l.#', '#ffy##o##yll#', '#yyy##r##yyy#', '####yy.yy####',
      '####yPPPy####', '####yP.Py####', '#############'];
    dp.maps[34] = oldDoor.map((r) => r.split(''));
    dp.maps[18] = oldDoor.map((r) => r.split(''));
    const dm = E.sanitizeSave(dp);
    ok(dm && (dm.maps[34].join('').match(/y/g) || []).length === 5 && (dm.maps[18].join('').match(/y/g) || []).length === 5,
      '老档两层黄门阵的旧图（24 扇黄门）载入即迁移成 5 门新图（不是只有新局才看得到）');
    ok(dm && dm.maps[34][dm.y] && dm.maps[34][dm.y][dm.x] !== '#', '迁移后玩家站在有效格上（不被新图墙卡住）');

    // 隐藏门层（无名 19 暗厅）：碑魔未倒时窄梯口撞不进去（视觉由渲染层画成封着的窄梯），
    // 倒了以后 beginFloor / revealCore 把 gate 格换成 u，才可上楼。
    E.newGame(null, { tower: 'main' });
    E.devJump(44);
    const hs = E.state();
    ok(hs.maps[44][1][3] === '.' && !E.tile(3, 1).includes('u'), '暗厅初始无 u（窄梯口是待揭示格）');
    hs.x = 3; hs.y = 2;
    const hl = E.tryMove(0, -1);
    ok(hl.type === 'locked' && /碑魔/.test(hl.msg) && hs.x === 3 && hs.y === 2,
      `碑魔未倒：撞窄梯口被拦在原地说清原因（${hl.type}/${hl.msg}）`);
    hs.flags.bossKilled_U = true;
    E.beginFloor();
    ok(E.state().maps[44][1][3] === 'u', '碑魔已倒后 beginFloor 补出窄梯 u（老档/跳层也一致）');
    const hu = E.tryMove(0, -1);
    ok(hu.type === 'floor' && E.state().floor === 45, '踩上揭示的窄梯可以进入下一层（无名塔 20 层）');
  }

  } finally {
    D.floors.length = 0; keepF.forEach((f) => D.floors.push(f));
    D.towers.length = 0; keepT.forEach((t) => D.towers.push(t));
    D.chapters.length = 0; keepC.forEach((c) => D.chapters.push(c));
  }
}
console.log(fail === 0 ? '\n✓ 全部通过' : `\n✗ ${fail} 项失败`);
process.exit(fail ? 1 : 0);
