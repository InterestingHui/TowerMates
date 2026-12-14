// 决策质量读数（游戏性 焦点C）：把玩家真正能选的地方逐个量化，看有没有「摆着的死按钮」。
// 只读，不改任何东西：跑 sim 取每层入口的真实攻防 → 用引擎同一套承伤公式算每个选项的账。
//
// 用法：node tools/decision-audit.js      基线（跑一遍 sim 主路线取逐层状态）
// 也可 require：`require('./decision-audit.js').dmgOf(...)`（闸门用，不会顺带跑 sim）
global.window = global;
require('../js/data.js');
const D = global.GAME_DATA;
const { execSync } = require('child_process');
const path = require('path');

// ---------- 1. 取每层开打时的攻防 ----------
// 2026-12-04 整修（11:0x 轮定的规格，五条）：
//
// ① **入口取本层自己的「拾取 N 件」行，不是上一层结尾**。拾取、秤上训练、塔门换装都在
//    **层首**发生，用上一层结尾会少算这一层开头白拿的攻防。旧版就是这么错的：
//    第 4 层读 96，真实 37（差 2.59 倍）。
// ② **按层号配对，不按下标**。旧版先 `filter` 掉解析失败的层、再 `list[i-1]`，
//    每滤掉一层就整体错位一位（第 6 层拿第 4 层的 74/47 去打灰塔，承伤读 0、真实 3500）。
// ③ **HP 要收小数**。连击 ×1.7 让承伤带小数，存档里的血也是小数（`HP 3244.2/4451`）；
//    旧正则 `HP\s*(\d+)\/` 在 15/45 层直接解析失败。`door-audit.js` 早用 `[\d.]+`——那是正解。
// ④ 没有拾取行的层（层首空手）回落到上一层的「结束」行，第 1 层用开局值。
// ⑤ **拾取之后本层秤上训练还要算进去**。第 20 层拾取时 ATK 70，开打前买了 10 攻 ⇒ 真正开打是 ATK 90；
//    用 70 算承伤会多一倍（950 vs sim 的 658）。2026-12-04 逐场核对才抓到这条。
//
// 注：这里的承伤是**裸承伤**，不含守誓之盾 / 誓约 / 锁环乘区。那些乘区对「集中挡」与
// 「摊平架盾」是同一个系数（引擎都在格挡之后乘），不改变两种打法的胜负判定，
// 只让绝对值差一成二。工具只做同层内比较，故不引入（引进来还得逐层知道几时拿到盾）。
const START = { atk: 10, def: 10, hp: 100, lv: 1 };

function floorStats() {
  const out = execSync('node ' + JSON.stringify(path.join(__dirname, 'sim.js')), {
    cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 24,
  });
  const all = parseSimRaw(out);
  // 只丢「连入口都取不到」的层，且丢之前先记账（别静默缩短表）
  const ok = all.filter((e) => e.atk > 0 && e.def > 0);
  const lost = all.length - ok.length;
  if (lost) console.log(`[warn] ${lost} 层取不到入口状态，已从表中剔除（其余层按层号配对，不会错位）`);
  return ok;
}

// 纯解析：喂 sim 的 stdout，吐每层原始记录（入口状态 + 结束状态都留着）。
// 抽成纯函数的理由是可测——闸门要能塞一段「带小数的合成输出」验它收不收小数，
// 而不是跑一遍真 sim 再看巧合。
// 2026-12-04 第 2 段：`door-audit.js` 原本自己写了一份一模一样的「结束行」解析
// （层末属性当参照），两份实现迟早漂开——它现在也读这里。
function parseSimRaw(out) {
  const floors = [];
  let cur = null;
  // 只改传进来的那几项，其余字段（maxHp 等）原样带着走
  const upd = (o, atk, def, hp, lv) => Object.assign({}, o, {
    atk: atk != null ? +atk : o.atk,
    def: def != null ? +def : o.def,
    hp: hp != null ? +hp : o.hp,
    lv: lv != null ? +lv : o.lv,
  });
  for (const ln of out.split(/\r?\n/)) {
    const h = ln.match(/——\s*第\s*(\d+)\s*层\s*(.*?)\s*——/);
    if (h) { cur = { floor: +h[1], name: h[2], entry: null, end: null, fought: false }; floors.push(cur); continue; }
    if (!cur) continue;
    // 结束行先判、判完就 continue：它的 `Lv.n` 与 `HP a/b` 若落进下面的入口更新，
    // 会把本层入口的等级/血量改写成层末的（空手层与无怪层立刻读错）。
    const en = ln.match(/结束：HP\s*([\d.]+)\/([\d.]+)\s*ATK\s*(\d+)\s*DEF\s*(\d+).*?Lv\.(\d+)/);
    if (en) {
      cur.end = { hp: +en[1], maxHp: +en[2], atk: +en[3], def: +en[4], lv: +en[5] };
      cur.fought = true;
      continue;
    }
    const pk = ln.match(/拾取\s*\d+\s*件\s*→\s*HP\s*([\d.]+)\/([\d.]+)\s*ATK\s*(\d+)\s*DEF\s*(\d+).*?Lv\.(\d+)/);
    if (pk && !cur.entry) {
      cur.entry = { hp: +pk[1], maxHp: +pk[2], atk: +pk[3], def: +pk[4], lv: +pk[5] };
      continue;
    }
    // 层首的秤上训练 / 补药：只认第一场战斗之前的行（开打之后再变，就与「入口」无关了）
    if (cur.entry && !cur.fought) {
      const tr = ln.match(/训练了\s*\d+\s*(?:攻|防).*?→\s*ATK\s*(\d+)\s*DEF\s*(\d+)/);
      if (tr) cur.entry = upd(cur.entry, tr[1], tr[2]);
      const hp = ln.match(/→\s*HP\s*([\d.]+)\/[\d.]+/);
      if (hp) cur.entry = upd(cur.entry, null, null, hp[1]);
      const lv = ln.match(/Lv\.(\d+)/);
      if (lv) cur.entry = upd(cur.entry, null, null, null, lv[1]);
    }
    if (/击败\s*\S+\s*损失/.test(ln)) cur.fought = true;
  }
  return floors.map((f, i) => {
    const src = f.entry || (i > 0 ? floors[i - 1].end : null) || START;
    const from = f.entry ? '层首拾取' : (i > 0 && floors[i - 1].end ? '上层结尾' : '开局值');
    return {
      floor: f.floor, name: f.name, atk: src.atk, def: src.def, hp: src.hp, lv: src.lv,
      from, maxHp: src.maxHp, entry: f.entry, end: f.end,
    };
  });
}

// 只要入口状态的薄壳（本文件自用）
function parseSim(out) {
  return parseSimRaw(out).filter((e) => e.atk > 0 && e.def > 0);
}

// ---------- 2. 承伤公式（与 engine.js predictBase 同口径） ----------
// hits = 回合数 − 1（先攻另算），per = (怪攻 − 我防) × 连击系数，魔攻视我防为 0。
// 坚固（solid）：引擎 `traitEdge` 把敌人防御视为「我攻 − 1」⇒ 回合数恒等于血量，
// 承伤 = (血 − 1) × (怪攻 − 我防)。2026-12-04 补：旧版漏了这条，石像被读成 0–2 血，
// 26/45 层的承伤是假的（第 16 层 0→624、第 28 层 0→1225、第 44 层 17→1088）。
const DOUBLE_MULT = 1.7;   // 连击：与 engine.js `TRAIT_DOUBLE_MULT` 同值，code-test 有钉

function dmgOf(m, atk, def) {
  const tr = m.trait || '';
  const eDef = tr === 'solid' ? atk - 1 : m.def;
  const out = atk - eDef;
  if (out <= 0) return null;   // 破不了防：null = 「这一场打不动」，不是 0 血
  const rounds = Math.ceil(m.hp / out);
  const myDef = tr === 'magic' ? 0 : def;
  const per = Math.max(0, m.atk - myDef) * (tr === 'double' ? DOUBLE_MULT : 1);
  const hits = tr === 'first' ? rounds : Math.max(0, rounds - 1);
  return { rounds, per, dmg: hits * per, out };
}

// 这一层「这只怪到底是几点攻」——**只许走 D.monAt(ch, 层索引)**，不许直接读 `D.monsters[ch]`。
// 2026-12-14 10:0x 修口径（本轮主活）：12-12 起引擎（`engine.js` 6 处）/ 图鉴 / `sim` 全部走 `monAt`，
// 它会按 `FLOOR_DEF_REF[层索引] + 1` 把「比玩家当层防御还软」的怪抬起来；本文件此前直读表值 ⇒
// 量的是 12-12 之前的世界。后果不是小数差：第 44 层铁蜂表值 64、真值 150，`per` 从 86 读成 0，
// 09:0x 那条「零伤怪格 75% / 全层零伤 14 层」正是这份偏差读出来的（见 `zero-dmg-audit.js` 头注释）。
// 传的是**进度号**（1 基），monAt 要 0 基层索引，故 `- 1`。
function monOf(ch, fl) {
  const m = D.monsters[ch];
  if (!m) return m;
  return (D.monAt ? D.monAt(ch, fl - 1) : m);
}

// 这一层真有几只怪（按出现次数，不是种类数——同一种怪站在三格上就是三场仗）
function roster(fl) {
  const f = D.floors[fl - 1];
  const list = [];
  for (const row of f.map) for (const ch of row) if (D.monsters[ch] && !D.monsters[ch].ghost) list.push(ch);
  return list;
}

// ---------- 3. 打法四选的边界 ----------
// 集中挡：这一场 ×BLOCK，其余照常 → 全层承伤 = BLOCK·Di + (S − Di)
// 摊平架盾：每一场都 ×SPREAD          → 全层承伤 = SPREAD·S
// 架盾更优 ⇔ SPREAD·S < BLOCK·Di + S − Di ⇔ (1−SPREAD)·S > (1−BLOCK)·Di ⇔ S > (1−BLOCK)/(1−SPREAD)·Di
const BLOCK = 0.55, BLOCK2 = 0.42, SPREAD = 0.85;

function playStyleRows(stats) {
  const rows = [];
  for (const st of stats) {
    const chars = roster(st.floor);
    // `{...null}` 会静默展开成 `{}`（dmg: undefined），而旧判据写 `x.dmg !== null`——
    // `undefined !== null` 是真 ⇒ 打不动的怪混进求和，整层变成 NaN，还被印成「架盾更优」。
    // 打不动的怪用 `if (!d)` 显式挡掉，别指望 `!== null`。
    const ds = chars.map((ch) => {
      const d = dmgOf(monOf(ch, st.floor), st.atk, st.def);
      return d ? { ch, name: monOf(ch, st.floor).name, ...d } : null;
    }).filter(Boolean);
    if (!ds.length) { rows.push({ floor: st.floor, name: st.name, chars, ds, note: '无可战怪' }); continue; }
    const S = ds.reduce((a, b) => a + b.dmg, 0);
    // 每只怪轮到它当「当前这一场」时，架盾比集中挡省下多少血（正 = 架盾更优）
    // 集中挡全层 = BLOCK·Di + (S − Di)；摊平架盾全层 = SPREAD·S ⇒ 差值 = S·(1−SPREAD) − Di·(1−BLOCK)
    const gains = ds.map((d) => ({ ...d, gain: Math.round((S * (1 - SPREAD)) - (d.dmg * (1 - BLOCK))) }));
    const best = gains.reduce((a, b) => (b.gain > a.gain ? b : a));
    // 换盾谱（0.42）后同一层的最优解会不会翻
    const bestWithBook = gains.map((b) => ({ ...b, gain: Math.round((S * (1 - SPREAD)) - (b.dmg * (1 - BLOCK2))) }))
      .reduce((a, b) => (b.gain > a.gain ? b : a));
    rows.push({ floor: st.floor, name: st.name, ds: gains, S, best, bestWithBook });
  }
  return rows;
}

// ---------- 4. 商店：每一档训练的每金币边际减伤 ----------
// 同一层里 +2 攻 / +2 防 分别让这层承伤掉多少，再折算成「每 60 金」
function shopRows(stats) {
  const rows = [];
  for (const st of stats) {
    const chars = roster(st.floor);
    const base = chars.reduce((a, ch) => a + (dmgOf(monOf(ch, st.floor), st.atk, st.def)?.dmg || 0), 0);
    const up = chars.reduce((a, ch) => a + (dmgOf(monOf(ch, st.floor), st.atk + 2, st.def)?.dmg || 0), 0);
    const df = chars.reduce((a, ch) => a + (dmgOf(monOf(ch, st.floor), st.atk, st.def + 2)?.dmg || 0), 0);
    rows.push({ floor: st.floor, name: st.name, base: Math.round(base),
      atkCut: Math.round(base - up), defCut: Math.round(base - df) });
  }
  return rows;
}

// ---------- 4b. 缠斗：多挨一轮换这一战经验翻倍 ----------
// 兑换率 = 怪的经验 ÷ 多挨的那一轮承伤（per）。封顶后这条链断了（tangleInfo 已在引擎里滤掉）
function tangleRows(stats) {
  const rows = [];
  for (const st of stats) {
    const chars = roster(st.floor);
    const list = chars.map((ch) => ({ ch, m: monOf(ch, st.floor) }))
      .filter((x) => x.m.exp > 0)
      .map((x) => {
        const d = dmgOf(x.m, st.atk, st.def);
        return d ? { name: x.m.name, per: Math.round(d.per), exp: x.m.exp, rate: d.per > 0 ? x.m.exp / d.per : Infinity } : null;
      })
      .filter(Boolean);
    if (!list.length) continue;
    const best = list.reduce((a, b) => (b.rate > a.rate ? b : a));
    const worst = list.reduce((a, b) => (b.rate < a.rate ? b : a));
    const need = st.lv && st.lv - 1 < D.levelExp.length ? D.levelExp[st.lv - 1] : null;
    rows.push({ floor: st.floor, name: st.name, lv: st.lv, best, worst, need });
  }
  return rows;
}

// ---------- 5. 立誓 ----------
// reward 是结算倍率档（data.js 按实测难度升序给），不是分数本身。
// 2026-11-30 05:xx：助力五条（慈悲起）的 reward 是 0，✦ 只在「首通回本一半」领一次，
// 而 ember 是**解锁价**（花 ✦ 买）。只打 reward 会让读数看着像「这五条白玩」，
// 所以解锁价一起打出来——两栏各说各的事。
function vowRows() {
  return Object.values(D.vows || {}).map((v) => ({ name: v.name, reward: v.reward, ember: v.ember, desc: v.desc || '' }));
}

// 架盾的实际上架闸门有两道：①引擎 canGuard 要本层至少 2 只怪；②战前面板 `prepOptions` 里
// `o.floor >= 3`（map 下标）⇒ 进度号第 4 层起才摆这张卡。两道都要算。
// 2026-11-30 05:xx 加练·游戏性焦点C：此前只算第①道，于是「第 1 层（2 只）」被报成
// 「按钮摆着只有教学意义」——那一屏根本没有这张卡，量具自己在说谎。
const GUARD_FROM_FLOOR = 4;
const GUARD_MIN_TARGETS = 2;

// ---------- 输出 ----------
function main() {
  const stats = floorStats();
  if (!stats.length) { console.log('未取到 sim 逐层状态（可用 --no-sim 走快照）'); process.exit(2); }
  // 入口来源并入读数：全走「层首拾取」才是对的；若大量层回落「上层结尾」，说明 sim 输出格式变了，
  // 下面所有数都得打折看。这一行是量具自己的体检。
  const pick = stats.filter((s) => s.from === '层首拾取').length;
  console.log(`入口状态：${stats.length} 层，层首拾取 ${pick} 层 / 上层结尾 ${stats.filter((s) => s.from === '上层结尾').length} 层 / 开局值 ${stats.filter((s) => s.from === '开局值').length} 层`);

  console.log('=== 打法：架盾 vs 集中挡（正数 = 架盾更省血；承伤为裸值，不含盾/誓约乘区）===');
  console.log('层  名称        本层怪  全层承伤   架盾最优场景（当前这场）        省血   判读');
  const style = playStyleRows(stats);
  const guardDead = [];
  for (const r of style) {
    if (r.note) { console.log(String(r.floor).padEnd(3) + r.name.padEnd(13) + '—'); continue; }
    const b = r.best;
    const offered = r.ds.length >= GUARD_MIN_TARGETS && r.floor >= GUARD_FROM_FLOOR;
    if (b.gain < 0 && offered) guardDead.push(r);
    const verdict = b.gain < 0 ? (offered ? '架盾恒劣' : '架盾恒劣（这一层不摆这张卡）')
      : b.gain === 0 ? '打平' : '架盾更优（当前这场：' + b.name + '）';
    console.log(
      String(r.floor).padEnd(3) + r.name.padEnd(14) +
      String(r.ds.length).padEnd(7) + String(Math.round(r.S)).padEnd(10) +
      (b.name + `(${b.ch})`).padEnd(30) +
      String(b.gain).padStart(5) + '  ' + verdict +
      (r.bestWithBook && r.bestWithBook.gain < 0 ? ' / 学了盾谱恒劣' : '')
    );
  }

  console.log('\n=== 商店：60 金买 2 攻 vs 2 防（本层承伤降幅）===');
  const shopTbl = shopRows(stats);
  for (const r of shopTbl) {
    const win = r.atkCut > r.defCut ? '攻' : r.atkCut < r.defCut ? '防' : '平';
    console.log(`第 ${String(r.floor).padStart(2)} 层 ${r.name.padEnd(12)} 本层承伤 ${String(r.base).padStart(6)}  +2攻 −${String(r.atkCut).padStart(5)}  +2防 −${String(r.defCut).padStart(5)}  → ${win}`);
  }
  console.log(`→ 同价 60 金：攻胜 ${shopTbl.filter((r) => r.atkCut > r.defCut).length}/${shopTbl.length} 层，防胜 ${shopTbl.filter((r) => r.defCut > r.atkCut).length} 层`);

  console.log('\n=== 缠斗：多挨一轮换经验 ×2（兑换率 = 经验 ÷ 多挨的血）===');
  for (const r of tangleRows(stats)) {
    // 兑换率为 Infinity = 这只怪打不动你，多挨一轮不掉血 ⇒ 白拿经验，别说成「1 血换无穷经验」
    const fmt = (x) => (x.rate === Infinity ? `${x.name}（不掉你的血，白拿经验）` : `${x.name} 1血=${x.rate.toFixed(2)}经验`);
    console.log(`第 ${String(r.floor).padStart(2)} 层 ${r.name.padEnd(12)} Lv.${String(r.lv).padStart(2)}  最划算 ${fmt(r.best)}` +
      `  最差 ${fmt(r.worst)}` + (r.need ? `  本级缺口 ${r.need}` : '  已封顶'));
  }

  if (vowRows().length) {
    console.log('\n=== 立誓（结算余烬档 reward，按实测难度升序；解锁价 ember 另计）===');
    for (const v of vowRows()) {
      console.log(`${v.name}  reward ${v.reward}${v.ember ? `  解锁价 ${v.ember} ✦（首通回本 ${Math.round(v.ember / 2)}）` : '  免费'}  ${v.desc.slice(0, 28)}`);
    }
  }

  console.log('\n=== 结论 ===');
  // 2026-12-04 修口径后重算：架盾更优 42 层 / 打平 3 层（第 23、37、40 层）/ **集中挡最优 0 层**。
  // 所以正确的一句话是「没有亏的层」，而不是旧版那句「每一个会摆按钮的层都有正收益」——
  // 打平的层上两种打法等价，说「正收益」是把 0 说成了正数。
  if (guardDead.length) {
    console.log('死按钮：' + guardDead.map((r) => `第${r.floor}层(${r.ds.length}只)`).join('、') +
      ' —— 这一层的架盾在任何一场都比集中挡差，按钮摆着只有教学意义。');
  } else {
    const ties = style.filter((r) => !r.note && r.best.gain === 0);
    console.log('架盾没有亏的层：' + (style.filter((r) => !r.note).length - ties.length) + ' 层更优' +
      (ties.length ? `、${ties.length} 层打平（第 ${ties.map((r) => r.floor).join('、')} 层，两种打法等价）` : '') +
      '、集中挡最优 0 层 —— 打法四选里的「集中挡」是假选择，只在打平层与架盾同价。');
  }
}

if (require.main === module) main();

module.exports = {
  parseSim, parseSimRaw, floorStats, dmgOf, monOf, roster, playStyleRows, shopRows, tangleRows, vowRows,
  BLOCK, BLOCK2, SPREAD, DOUBLE_MULT, GUARD_FROM_FLOOR, GUARD_MIN_TARGETS, START,
};
