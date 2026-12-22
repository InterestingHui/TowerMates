// 挑战码 / 触屏 / 平台桥接单测（纯 Node，不依赖 DOM）
const C = require('../js/challenge.js');
let pass = 0, bad = 0;
// 源码契约要用到的两份源码：声明放最前面，避免后置 const 造成的 TDZ 假红。
// 行尾统一成 LF 再喂给正则（2026-12-01）：这台机器的 core.autocrlf=true，git 一碰文件
// 工作区就变 CRLF，而契约里的 `\{\n\s+` 这类锚点只认 LF——同一份代码会因为「谁 checkout 过」
// 时红时绿。闸门不该被签出设置左右，读进来先归一。
const readSrc = (rel) => require('fs').readFileSync(require('path').join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
const viewSrc = readSrc('js/view.js');
const mainSrc = readSrc('js/main.js');
const engineSrc = readSrc('js/engine.js');
const renderSrc = readSrc('js/render.js');
const cssSrc = readSrc('css/style.css');
const htmlSrc = readSrc('index.html');
const storySrcTop = readSrc('js/story.js');
function ok(cond, label) {
  if (cond) { pass++; } else { bad++; console.log('✗ ' + label); }
}
// JPEG 的宽高藏在 SOFn 段里（0xFFC0–0xFFCF，除掉 C4/C8/CC 那三段不是 SOF）。
// PNG 那边（分享卡那组）读 IHDR 是定长偏移，两种容器不共用一段字节解析。
function jpegSize(buf) {
  if (!buf || buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

const sum = { ending: 'true', vow: 'ascetic', floor: 13, level: 18, steps: 640, time: 512, seal: 'clear', goals: 13, margin: 'A' };
const code = C.encode(sum);
ok(code.indexOf(C.PREFIX) === 0 && C.PREFIX === 'TM9.', '新码带 v9 版本前缀');
const d = C.decode(code);
ok(!!d && d.version === 9 && !d.legacy, '新码可解');
// v9 的世界戳（2026-12-04 02:xx）：`fs` 只记层号刻度（46），不记数值世界。2026-12-03 的怪物重做
// 把同一批层号底下的数值整版换掉，两边的 46 层在榜上不可比；码里原本一个字段都不差 ⇒ 旧世界的
// 成绩贴进来照样跟新版排在一起。末段加世界号，与 `fs` 分开两个字段（刻度不等于数值版本）。
ok(d.world === C.WORLD && C.WORLD === 2, 'v9 码自带当前世界戳（数值世界第 2 版）');
ok(C.adopt(d).staleWorld === false, '本版打出来的码不算旧世界');
ok(C.adopt(C.decode(C.encode({ floor: 9 }))).staleWorld === false, '低层新码同样带当前世界戳');
{
  // v8 及更老的码都产自 12-03 之前 ⇒ 读成世界 1，并且必须被认成「旧世界」
  const v8 = 'TM8.' + Buffer.from(['8', 'p', 'none', '30', '12', '500', '400', 'w', '3', '', '', ''].join('.'))
    .toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const d8 = C.decode(v8);
  ok(!!d8 && d8.version === 8 && d8.world === 1, 'v8 老码读成世界 1（加戳之前那一版）');
  ok(C.adopt(d8).staleWorld === true, 'v8 老码被认成旧世界（不跟这一版排在一起）');
}
ok(viewSrc.indexOf('const isStale = (r) => !!(world && r.w && r.w !== world)') > 0,
  '榜单按 `w` 判旧世界（不按层号 / 不按版本号倒推）');
ok(viewSrc.indexOf('all.sort((a, b) => (isStale(a) ? 1 : 0) - (isStale(b) ? 1 : 0) || cmpBoard(a, b))') > 0,
  '旧世界的行排最后（收下但不当成同一条尺子上的高低）');
ok(viewSrc.indexOf('const NOTE_WORLD = (n) =>') > 0 && mainSrc.indexOf('is-world') > 0,
  '旧世界的行有标记（榜下的说明 + 行上的标），不是默默混排');
// v8 的刻度戳（2026-11-29 22:xx 加练 社交）：v7 码横跨两种刻度（22 / 46），adopt 一律按老刻度折算，
// 于是每张新码贴给朋友都会被再折一遍（floor 30 → 46）。v8 解出来就带 fs，adopt 必须原样放行。
ok(d.fs === C.FLOOR_SCALE, 'v8 码自带当前刻度戳');
ok(C.adopt(d).floor === d.floor, '新码过 adopt 楼层不漂（读数即真值）');
ok(C.adopt(C.decode(C.encode({ floor: 5 }))).floor === 5, '低层新码同样不被折算（5 不许变成 7）');
{
  const v7 = 'TM7.' + Buffer.from(['7', 'p', 'none', '30', '12', '500', '400', 'w', '3', '', '', ''].join('.')).toString('base64')
    .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const d7 = C.decode(v7);
  ok(!!d7 && d7.version === 7 && !d7.fs && C.adopt(d7).floor === 46, 'v7 老码（22 刻度）仍按老刻度折算');
}
ok(d.vow === 'ascetic', '誓约写入');
ok(d.seal === 'clear' && d.goals === 13, '塔印与塔规数写入');
ok(d.margin === 'A', '决战余裕写入');
ok(d.score === undefined && d.grade === undefined, '码里已无结算分与评级字段');
ok(d.ending === 'true' && d.floor === 13 && d.level === 18 && d.steps === 640 && d.time === 512, '层数/用时/步数往返一致');
ok(C.decode(' ' + code + '\n').seal === 'clear', '容忍首尾空白/换行');

// v5 日签：贴进来的朋友码要能判出「他走的是不是今天这座」
const dailyCode = C.encode(Object.assign({}, sum, { daily: '2026-11-14' }));
const dd = C.decode(dailyCode);
ok(dd.daily === '2026-11-14', '今日一塔日签写进码里并原样解回');
ok(dd.floor === 13 && dd.margin === 'A' && dd.seal === 'clear' && dd.time === 512, '日签不改其它字段');
ok(C.decode(code).daily === '', '普通局不带日签（空串，进不了今日档）');
ok(C.decode(C.encode({ daily: '乱码' })).daily === '', '脏日签被忽略，不污染名录');
ok(C.decode(C.encode({ daily: '2026-13-40' })).daily === '', '越界月日拒绝');
ok(dailyCode.length <= 80, '带日签的码仍在 80 字符内（面板与输入框放得下）');
// v6 落款：贴码那条路原先码里只有成绩，三位朋友进来是三行同名「挑战·朋友」——
// 知道谁爬得高、不知道超过的是谁（E-11 异步竞争的前提就是「知道超过了谁」）。
const namedCode = C.encode(Object.assign({}, sum, { name: '林小满' }));
const dn = C.decode(namedCode);
ok(dn.name === '林小满', '落款写进码里并原样解回（朋友贴进来就知道是谁）');
ok(dn.floor === 13 && dn.margin === 'A' && dn.seal === 'clear', '落款不改其它字段');
ok(d.name === '', '没填落款时解出空串（收下时退回匿名「挑战·朋友」）');
ok(C.decode(C.encode(Object.assign({}, sum, { name: 'a.b.c' }))).name === 'abc',
  '点号是段分隔符：落款里的点被剔掉，不污染码结构');
ok(C.decode(C.encode(Object.assign({}, sum, { name: '<b>岩</b>' }))).name === 'b岩/b', '落款里的标签字符被剔除');
ok(C.nameOf('一二三四五六七八九十') === '一二三四五六七八', '落款按 8 字截断（面板一行放得下）');
ok(C.nameOf('  林  小满 ') === '林 小满', '落款连续空白收成一个空格、首尾去空');
// 2026-12-15 03:0x：按**码点**截 8 字。旧实现 `slice(0, 8)` 按 UTF-16 单元截——
// 第 8 个单元正好落在 emoji 的前半时，解出孤立代理项，浏览器端 encodeURIComponent 抛 URIError，
// 复制码/贴码整条路中断（Node 的 Buffer 不抛，所以只有浏览器炸、单测容易假绿）。
ok(C.nameOf('一二三四五六七😀八九') === '一二三四五六七😀',
  `emoji 跨第 8 字时按整字截（实得「${C.nameOf('一二三四五六七😀八九')}」）`);
{
  const emoName = C.nameOf('一二三四五六七😀八九');
  let encOk = true;
  try { encodeURIComponent(emoName); } catch (e) { encOk = false; }
  const emoCode = C.encode(Object.assign({}, sum, { name: emoName }));
  ok(encOk && C.decode(emoCode).name === emoName,
    '落款含 emoji：encodeURIComponent 不抛（btoa 路径的同一条路），编解码往返一致');
}
const longest = C.encode(Object.assign({}, sum, { name: '一二三四五六七八', daily: '2026-11-28' }));
ok(longest.length <= 96, `最长落款 + 日签的码仍在 96 字符内（320 面板折三行放得下；实测 ${longest.length}）`);
// v7 结局三态（2026-11-29 加练 社交）：死在塔顶的人被榜写成「铁与霜」——码里结局只有两位。
// 三种来源各验一次：真结局 / 铁与霜 / 没走到结局（含死在塔顶）。
ok(C.decode(C.encode(Object.assign({}, sum, { ending: 'true' }))).ending === 'true', 'v7 真结局往返');
ok(C.decode(C.encode(Object.assign({}, sum, { ending: 'plain' }))).ending === 'plain', 'v7 铁与霜往返');
ok(C.decode(C.encode(Object.assign({}, sum, { ending: null }))).ending === '', 'v7 没走到结局有独立一态（不再被编成 plain）');
ok(C.decode(C.encode({ ending: undefined, floor: 22 })).ending === '', '死在塔顶（floor 22 + ending 空）解出「没走到结局」');
// v6 旧码只有两位，仍按 plain 解（塔顶那条由 view.js endOf 的余裕兜底处理）
const old6 = 'TM6.' + Buffer.from('6.p.mercy.22.18.640.512.n.3..20261128.林小满', 'utf8').toString('base64')
  .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const d6 = C.decode(old6);
ok(!!d6 && d6.version === 6 && d6.ending === 'plain' && d6.kills === undefined, 'v6 旧码照常能解（两态结局原样返回）');
// v5 旧码：已经在聊天记录里飞了，必须照常能解（落款为空 → 退回匿名）
const old5 = 'TM5.' + Buffer.from('5.t.mercy.9.12.500.400.w.3.A.20261114', 'utf8').toString('base64')
  .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const d5 = C.decode(old5);
ok(!!d5 && d5.version === 5 && d5.daily === '2026-11-14' && d5.name === '', 'v5 旧码照常能解，落款为空');
// v4 旧码：第 10 段就结束，照常能贴，只是按普通局处理
const old4 = 'TM4.' + Buffer.from('4.t.mercy.9.12.500.400.w.3.A', 'utf8').toString('base64')
  .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const d4 = C.decode(old4);
ok(!!d4 && d4.version === 4 && d4.floor === 9 && d4.margin === 'A' && d4.daily === '', 'v4 旧码照常能解，日签为空');

// v2 旧码：分数段废弃、S/A/B/C 折成塔印
function v2(raw) { return 'TM2.' + Buffer.from(raw, 'utf8').toString('base64').replace(/=+$/, ''); }
const old2 = C.decode(v2('2.t.mercy.9.12.500.400.3100.A'));
ok(!!old2 && old2.version === 2 && old2.legacy, 'v2 旧码可解并标记 legacy');
ok(old2.seal === 'ward' && old2.goals === 0 && old2.score === undefined, 'v2 分数被忽略、评级折成塔印');
ok(old2.vow === 'mercy' && old2.floor === 9 && old2.time === 400, 'v2 其余字段还原');

// v1 旧码
function v1(raw) { return Buffer.from('TM' + raw, 'utf8').toString('base64').replace(/=+$/, ''); }
const old1 = C.decode(v1('1.13.18.640.512'));
ok(!!old1 && old1.legacy && old1.version === 1, 'v1 旧码可解并标记 legacy');
ok(old1.ending === 'true' && old1.floor === 13 && old1.steps === 640, 'v1 字段还原');
ok(old1.vow === 'none' && old1.seal === '' && old1.goals === 0, 'v1 缺失字段给中性默认');

// 恶意 / 脏输入不能进名录
ok(C.decode('') === null, '空串拒绝');
ok(C.decode('TM3.@@@@') === null, '非法 base64 拒绝');
ok(C.decode('随便一串汉字') === null, '乱码拒绝');
ok(C.decode('TM3.' + 'A'.repeat(500)) === null, '超长拒绝');
ok(C.decode(C.PREFIX + Buffer.from('9.t.none.1.1.1.1.c.1').toString('base64')) === null, '未知版本拒绝');
ok(code.length <= 80, '新码保持短小，面板与输入框放得下');
const injected = C.encode({ vow: '<img src=x>', seal: 'clear', goals: -10, floor: 999, steps: -3 });
const di = C.decode(injected);
ok(di.vow.indexOf('<') < 0 && di.seal === 'clear', '标签字符被剔除、塔印保留');
ok(di.goals === 0 && di.floor === 99 && di.steps === 0, '数值被钳到合法区间');

// 触屏手势的方向判定（纯逻辑，不依赖 DOM）
const T = require('../js/touch.js');
ok(T.direction(0, 0, 26) === null, '未达阈值不触发移动');
ok(T.direction(30, 4, 26)[1] === 0 && T.direction(30, 4, 26)[0] === 1, '右滑走右');
ok(T.direction(-40, 12, 26)[0] === -1, '左滑走左');
ok(T.direction(5, -50, 26)[1] === -1, '上滑走上');
ok(T.direction(9, 45, 26)[1] === 1, '下滑走下');
ok(T.direction(40, -39, 26)[0] === 1, '位移相近时取较大轴');
// v2 新增：方向名 / 候选路线拼接 / 常量
ok(T.dirName([0, -1]) === 'up' && T.dirName([1, 0]) === 'right' && T.dirName([-1, 0]) === 'left' && T.dirName([0, 1]) === 'down', 'dirName 四向命名正确');
ok(T.fullCells(null, 'up') === null, '无路线时 fullCells 为空');
ok(T.fullCells({ left: { cells: [[1, 1], [1, 2]] } }, 'left').length === 2, '无分岔路线原样返回');
ok(T.fullCells({ left: { cells: null } }, 'left') === null, '缺 cells 不炸');
ok(T.HOLD_MS >= 150 && T.HOLD_MS <= 350, '按住进选路的时限在手感合理区间');

// 微信关系链桥接：H5 下必须静默降级，好友数据要洗干净才能进榜
const W = require('../js/wxbridge.js');
ok(W.available() === false, '非微信环境桥接自动降级');
const friends = W.normalize([
  { name: '<b>好友</b>', floor: 13, time: 512, steps: 100, vow: 'mercy', ending: 'true', seal: 'clear', goals: 13 },
  { name: '没爬过塔的', floor: 0 },
]);
ok(friends.length === 1 && friends[0].name.indexOf('<') < 0, '非法标签被剔除、无效行被丢弃');
ok(friends[0].floor === 13 && friends[0].time === 512 && friends[0].seal === 'clear', '好友层数/用时/塔印完整');
ok(W.normalize('不是数组').length === 0, '非数组输入不炸');
// 结局三态：托管数据没有 tm_ending 时不许替他编「普通结局」——旧实现补成 'plain'，
// 死在第 4 层的好友在榜上就成了「铁与霜」（打完碑魔才有的那个结局）。
{
  const n = W.normalize([
    { name: '死了的', floor: 4, time: 300 },
    { name: '普通结局', floor: 13, time: 300, ending: 'plain' },
    { name: '真结局', floor: 13, time: 300, ending: 'true' },
  ]);
  ok(n[0].ending === '' && n[1].ending === 'plain' && n[2].ending === 'true', '结局三态原样透传：缺结局的留空，不补 plain');
}
let stored = null;
global.localStorage = { getItem: () => null, setItem: (k, v) => { stored = v; } };
const merged = W.merge([{ name: 'A', floor: 7, time: 300 }, { name: 'A', floor: 7, time: 300 }]);
ok(merged.length === 1 && stored === null, '同一人同一趟只留一条，且不再往存储里写一份没人读的缓存');
// 只写不读的缓存（`towermates_wx_friends` + `friends()`）11-25 整块删除：要恢复它，先给出读者，
// 并把这条断言改成「谁在读」；直接加回写入会红在这里。
ok(typeof W.friends === 'undefined', '只写不读的 friends() 已删除（好友榜只走子域画布，好友行不进名录）');

// ---------- 视图模型层（js/view.js）：榜单与商店的「规则」从 DOM 里切出来之后的第一次单测 ----------
// 这一层此前不存在：排序 / 筛选 / 10 行上限 / 「还差 N 金」「再买 N 次」这些算术都埋在 main.js 的
// innerHTML 模板里，只能靠浏览器探针验「画出来的字」，验不了「这个数算得对不对」。
const V = require('../js/view.js');
const VOWS = {
  none: { name: '不立誓', tag: '无名之分' },
  mercy: { name: '慈悲之誓', tag: '轻羽' },
  ascetic: { name: '苦行之誓', tag: '苦行' },
};
const shadows = [
  { name: '第二位勇者·鸦', floor: 2, steps: 40, time: 70 },
  { name: '第五位勇者·岩', floor: 3, steps: 80, time: 120 },
];
const notes = { '第二位勇者·鸦': '停在第 2 层' };

// 层号刻度迁移（2026-11-28 三齿塔上线：1..13 → 1..22）。
// 名录与挑战码是**没有版本号也没有时间戳**的裸 JSON/裸码，换刻度后老记录会被照新刻度读：
// 老玩家通关那局（13）读成「主塔第 4 层」、结局列判成「未竟」、排序排到新人之后。
// 处置：读侧 `View.migrateFloorRecs`（名录）+ `Challenge.adopt`（码）。
{
  const legacy = { floor: 13, ending: 'true', time: 500 };        // 换刻度前的通关局
  const out = V.migrateFloorRecs([legacy]);
  ok(out[0].floor === 39 && out[0].fs === 46, '老通关局 13 层 → 39 层（13 先抬到 22，再按塔折算到 46 刻度）');
  ok(out[0].ending === 'true' && out[0].time === 500, '迁移只动层号，结局与用时原样');
  ok(legacy.floor === 13 && legacy.fs === undefined, '迁移不改入参（榜单每开一次都过这里，改原地会越读越偏）');
  ok(V.migrateFloorRecs([{ floor: 13, ending: 'plain' }])[0].floor === 39, '普通结局的老通关局同样 13 → 39');
  // 判不出来的**一律不动**：1..12 在两种刻度里都合法（老的主塔层号 / 新的齿塔层号）。
  // 硬 +9 会把「今天爬了锈塔第 2 层」读成 11 层——ui-test 的「贴自己的码」当场抓到过这一版。
  ok(V.migrateFloorRecs([{ floor: 5 }])[0].floor === 7, '无结局的 5 层按 22 刻度折算（5 = 灰塔第 2 层 → 新 7）');
  ok(V.migrateFloorRecs([{ floor: 2, ending: 'plain' }])[0].floor === 2, '锈塔第 2 层在两种刻度里都是 2（前缀不变）');
  ok(V.migrateFloorRecs([{ floor: 5, fs: 22 }])[0].floor === 7, '22 刻度的戳要再折一次到 46；46 的戳才原样');
  ok(V.migrateFloorRecs([{ floor: 0 }])[0].floor === 0, '没有层号（0）不迁，也别把 0 读成 9');
  ok(V.migrateFloorRecs([legacy]).length === 1 && V.migrateFloorRecs(null).length === 0, '空名录给空数组（不是 null）');
  // 脏行（2026-11-28 自检·错误处理面）：名录是裸 JSON，null / 字符串 / 数组都可能躺在里面。
  // 旧写法 `!r ? r : ...` 把 null 原样带回，`cmpBoard` 第一行 `b.floor` 直接 TypeError ⇒ 整张榜白屏。
  const dirty = V.migrateFloorRecs([null, 'x', 42, [1, 2], { floor: 13, ending: 'true' }]);
  ok(dirty.length === 1 && dirty[0].floor === 39, `脏行被丢掉，只剩真记录（实得 ${dirty.length} 行）`);
  ok(V.migrateFloorRecs({}).length === 0 && V.migrateFloorRecs('abc').length === 0,
    '入参不是数组（{} / 字符串）给空数组，不抛错');
  const twice = V.migrateFloorRecs(V.migrateFloorRecs([legacy]));
  ok(twice[0].floor === 39, '幂等：读两次不会变成 39 再折一次');
  // 接线：两处读名录的口子都必须过迁移，否则「老记录」只是换了个地方说谎
  ok(/function loadBoard\(\)[\s\S]{0,400}?View\.migrateFloorRecs/.test(mainSrc), 'loadBoard 读名录时过刻度迁移');
  ok(/function loadRivals\(\)[\s\S]{0,400}?View\.migrateFloorRecs/.test(mainSrc), 'loadRivals 读名录时过刻度迁移');
  ok(/function saveBoard\(entry\)[\s\S]{0,400}?fs: View\.FLOOR_SCALE/.test(mainSrc), 'saveBoard 写名录时盖刻度戳');
  // 挑战码侧：v1–v5 产自 13 层时代 ⇒ +9；v6 起在新刻度，不动；上限一律夹到 22
  const Cx = require('../js/challenge.js');
  const a5 = Cx.adopt(Cx.decode(old5));
  ok(a5 && a5.floor === 16 && a5.fs === 46, 'v5 老码的 9 层 → 16（13 刻度先抬到 22 的钟塔末，再折到 46）');
  const a1 = Cx.adopt(Cx.decode(v1('1.13.18.640.512')));
  ok(a1 && a1.floor === 39, 'v1 老码的 13 层（当年塔顶）读作 39 层');
  // 手工造一张 v6 码：v6 起已经没有「13 层＝塔顶」那一步，22 就直接按塔折算
  const old6b = 'TM6.' + Buffer.from('6.p.none.22.18.640.512.n.3.A..', 'utf8').toString('base64')
    .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const a6 = Cx.adopt(Cx.decode(old6b));
  ok(a6 && a6.floor === 39 && a6.fs === 46, 'v6 码（22 刻度）折算到 46 刻度');
  ok(Cx.adopt(null) === null, '解不出来的码给 null（调用方已有判空）');
  ok(Cx.adopt(a5).floor === 16, 'adopt 幂等：迁过的不再折第二次');
}

// 空榜：不该出现任何行，且说的是「这一档还没有人」而不是空白
const emptyAll = V.boardModel({ mine: [], rivals: [], shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS });
ok(emptyAll.rows.length === 0 && emptyAll.empty === V.EMPTY_OTHER, '空榜给「这一档还没有人」，不是空白');
ok(emptyAll.note === '' && emptyAll.total === 0, '空榜不出脚注');

// 「距第 N 名差 X 层」（2026-12-15 03:0x 加练 社交）：名次只说你在第几，不说离前一名还差几步。
// 判据四态：落后 / 同层 / 榜首 / 旧世界不比，外加「这一档里没有我」不出声。
{
  const mkRow = (name, floor, extra) => Object.assign(
    { name, floor, level: 18, steps: 500, time: 400, ending: 'plain' }, extra || {});
  const base = { filter: 'all', todayKey: '2026-12-15', vows: VOWS };
  const g1 = V.boardModel(Object.assign({}, base, {
    mine: [mkRow('你', 15, { mine: true, steps: 900, time: 700 })],
    rivals: [mkRow('甲', 30), mkRow('乙', 20)],
    shadows: [],
  }));
  ok(g1.gapLine === '距第 2 名差 5 层', `落后时报名次差（实得「${g1.gapLine}」）`);
  // 同层：cmpBoard 同层比结局/余裕/用时——乙用时 400 比我的 700 快，所以乙在前
  const g2 = V.boardModel(Object.assign({}, base, {
    mine: [mkRow('你', 20, { mine: true, steps: 900, time: 700 })],
    rivals: [mkRow('甲', 30), mkRow('乙', 20)],
    shadows: [],
  }));
  ok(g2.gapLine === '与第 2 名同在第 20 层', `同层说「同一层」不报差 0 层（实得「${g2.gapLine}」）`);
  const g3 = V.boardModel(Object.assign({}, base, {
    mine: [mkRow('你', 46, { mine: true, ending: 'true' })],
    rivals: [mkRow('甲', 30)],
    shadows: [],
  }));
  ok(g3.gapLine === '目前排第一', `榜首说「目前排第一」（实得「${g3.gapLine}」）`);
  const g4 = V.boardModel(Object.assign({}, base, {
    mine: [mkRow('你', 15, { mine: true, w: 1 })],
    rivals: [mkRow('甲', 30, { w: 2 }), mkRow('乙', 20, { w: 2 })],
    shadows: [], world: 2,
  }));
  ok(g4.gapLine === '', '旧世界的自己不比层差（两个数不在同一条尺子上）');
  const g5 = V.boardModel(Object.assign({}, base, {
    mine: [], rivals: [mkRow('甲', 30)], shadows: [], filter: 'daily',
  }));
  ok(g5.gapLine === '', '这一档里没有我时不出声（不拿别的档的名次瞎比）');
  const g6 = V.boardModel(Object.assign({}, base, {
    mine: [mkRow('你', 0, { mine: true })],
    rivals: [mkRow('甲', 30)],
    shadows: [],
  }));
  ok(g6.gapLine === '', '0 层的自己不说「差 30 层」（还没走出去，没有可比的名次）');
}

// 世界戳的排法（2026-12-04 02:xx）：旧世界的行「收下但不进同一条尺子」——排在最后、带标记、
// 榜下一句话说明。这三点必须同时成立：只排序不说明＝玩家以为那是垫底的人（他明明写着 46 层）。
{
  const wr = (floor, w) => ({ name: `勇者${floor}`, floor, level: 18, steps: 500, time: 400, ending: 'true', w });
  const mixed = V.boardModel({
    mine: [], shadows: [], filter: 'all', todayKey: '2026-12-04', vows: VOWS, world: 2,
    rivals: [wr(46, 1), wr(30, 2), wr(20, 2)],
  });
  ok(mixed.rows[0].floor === 30 && mixed.rows[2].floor === 46,
    '旧世界那行（46 层）排最后，不许靠层数把它顶到榜首');
  ok(mixed.rows[2].worldTag === V.WORLD_TAG && !mixed.rows[0].worldTag,
    '旧世界的行带标记，本版的行走空');
  ok(mixed.note.indexOf(V.NOTE_WORLD(1)) >= 0,
    '榜下的说明点名「旧世界」，条数现算（1 条旧行 ⇒ NOTE_WORLD(1)）');
  ok(V.boardModel({ mine: [], shadows: [], filter: 'all', todayKey: '2026-12-04', vows: VOWS, rivals: [wr(30, 2)] }).note.indexOf('旧世界') < 0,
    '不传 world 的老调用方（含单测）不出这句——没有世界这一层概念时不许凭空打标');
  ok(V.boardModel({ mine: [], shadows: [], filter: 'all', todayKey: '2026-12-04', vows: VOWS, world: 2,
    rivals: [{ name: '老档', floor: 40, level: 18, steps: 1, time: 1, ending: 'true' }] }).rows[0].worldTag === '',
    'boardModel 不给缺戳的裸行打标（盖章在读侧 migrateFloorRecs——只有那一处知道「缺戳＝加戳之前」）');
  // 补漏（2026-12-04 03:xx 自检）：上一版只在写侧盖章，而名录里该标旧的是**攒了几周的老局**，
  // 它们永远不会再被写一次 ⇒ 读侧必须补判。缺戳 = 世界 1，已有戳的行原样。
  ok(V.migrateFloorRecs([{ floor: 46, fs: V.FLOOR_SCALE }])[0].w === V.WORLD_UNTAGGED,
    '读侧给缺世界戳的老行盖世界 1（写侧盖章救不了已经躺着的老局）');
  ok(V.migrateFloorRecs([{ floor: 30, fs: V.FLOOR_SCALE, w: 2 }])[0].w === 2,
    '已带世界戳的行不被改写（幂等：重开榜不会把本版成绩标成旧版）');
  {
    const old = V.migrateFloorRecs([{ name: '老局', floor: 46, level: 18, steps: 500, time: 400, ending: 'true', fs: V.FLOOR_SCALE }]);
    const m = V.boardModel({ mine: old, shadows: [], rivals: [], filter: 'all', todayKey: '2026-12-04', vows: VOWS, world: 2 });
    ok(m.rows[0].worldTag === V.WORLD_TAG, '自家名录里的老局过榜时也带「旧版」标（不只朋友的码）');
  }
}

// 「今日」档空态：2026-12-01 13:4x —— 原句「12月1日 这座塔零点就换掉了」是假话，
// 今日一塔只钉誓约与种子，塔由玩家在塔群自选（`startDaily` 不传 tower）。
// 空态恰恰是新玩家读「今日一塔是什么」的唯一地方，说成每天换一座塔，第二天他会去找那座塔。
{
  const emptyDaily = V.boardModel({ mine: [], rivals: [], shadows: [], filter: 'daily', todayKey: '2026-12-01', dayLabel: '12月1日', vows: VOWS });
  ok(/12月1日/.test(emptyDaily.empty), '今日档空态要带上今天这个日期（不然「零点换掉」指的是哪一天都不知道）');
  ok(emptyDaily.empty.indexOf('这座塔') < 0, '今日档空态不许说「这座塔」——塔是玩家自选的，只有誓约与种子按天换');
}

// 空档的两种说法（2026-11-26 12:5x 自动轮 · 变体1 诊断发现）：锁着的档不能喊「去立一条誓约」——
// 那条要花 ✦ 买下，喊了就是让玩家去做一件当下做不到的事。四态：锁着 / 已买 / 老调用方不传 / 不立誓档。
{
  const VV = {
    none: { name: '不立誓', tag: '无誓' },
    nameless: { name: '无名之誓', tag: '无名', ember: 48 },
  };
  const base = { mine: [], rivals: [], shadows: [], filter: 'nameless', todayKey: '2026-11-16', vows: VV };
  const locked = V.boardModel(Object.assign({ hasVow: () => false }, base));
  ok(/还锁着/.test(locked.empty) && /✦ 48/.test(locked.empty) && locked.empty !== V.EMPTY_OTHER,
    `锁着的档说清价目（实测「${locked.empty}」）`);
  const bought = V.boardModel(Object.assign({ hasVow: (id) => id === 'nameless' }, base));
  ok(bought.empty === V.EMPTY_OTHER, '已买下、只是还没人跑 → 仍指路去立');
  const legacy = V.boardModel(base);
  ok(legacy.empty === V.EMPTY_OTHER, '不传 hasVow 的老调用方行为不变（不许凭空说锁着）');
  const freeTab = V.boardModel({ mine: [], rivals: [], shadows: [], filter: 'none', todayKey: '2026-11-16', vows: VV, hasVow: () => false });
  ok(freeTab.empty === V.EMPTY_OTHER, '「不立誓」档没有价目，hasVow 说没有也不许说锁着');
  // 榜的图例（2026-12-02 16:0x）：「层是四塔合计」「未竟」原本只活在 `title` 里，触屏永远看不到。
  // 而样本层号若写死（「28 层＝无名塔第 2 层」），下一次换刻度它就变成假话——这一族错误本月已犯两次
  // （榜脚注层号 11-28、影子死地 11-29），所以断言只钉「样本必须等于榜首那一行 + 注入的 floorLabel」。
  {
    const rowsIn = {
      mine: [{ floor: 39, steps: 500, time: 800, vow: 'none' }],
      rivals: [{ floor: 12, steps: 300, time: 400, name: '阿岩' }],
      shadows: [], filter: 'all', todayKey: '2026-12-02', vows: VV, hasVow: () => true,
      floorLabel: (p) => `甲塔 ${p}`,
    };
    const lg = V.boardModel(rowsIn);
    ok(lg.legend.indexOf('39 层＝甲塔 39') >= 0 && lg.legend.indexOf('未竟') >= 0,
      `图例拿榜首那一行现算（实测「${lg.legend}」）`);
    const lg2 = V.boardModel(Object.assign({}, rowsIn, { floorLabel: (p) => `乙塔 ${p}` }));
    ok(lg2.legend.indexOf('乙塔 39') >= 0 && lg2.legend.indexOf('甲塔') < 0,
      '图例的塔名来自注入的 floorLabel——自己再抄一份换算就会与榜单别的行说岔');
    const NoLab = V.boardModel(Object.assign({}, rowsIn, { floorLabel: undefined }));
    ok(NoLab.legend.indexOf('四塔合计') >= 0 && !/[0-9]/.test(NoLab.legend.replace('第 2 层', '')),
      '没给 floorLabel 时不编层号换算，只说「四塔合计」');
    const noLines = V.boardModel({ mine: [], rivals: [], shadows: [], filter: 'all', todayKey: '2026-12-02', vows: VV });
    ok(noLines.legend.indexOf('四塔合计') >= 0 && !/[0-9]/.test(noLines.legend),
      '空榜没有样本可引 → 只解释规则，不写「0 层」这种读数');
    // 接线：图例必须紧跟表头（它是表头的注解），且 CSS 允许折行（320 屏一行装不下）
    const mB = (mainSrc.match(/\$\('boardList'\)\.innerHTML = [\s\S]{0,700}?\.join\(''\)/) || [''])[0];
    const headAt = mB.indexOf('boardHeadHtml()');
    const legAt = mB.indexOf('bd-legend');
    ok(headAt >= 0 && legAt > headAt && mB.indexOf('m.legend'), 'main.js 把图例渲染在表头之后（先头后注解，再数据行）');
    ok(/\.bd-legend\s*\{[^}]*white-space:\s*normal/.test(cssSrc), '.bd-legend 允许折行（320 屏「层是四塔合计…」一行放不下）');
    // 榜上「第…位勇者」是谁（2026-12-02 18:4x 加练社交，结 16:0x 变体1 诊断那条待办）：
    // 影子勇者是 `story.js` 里死在主塔半路的三个人，小传散在三件遗物里；榜要是不说这一句，
    // 新玩家只会读成「三个陌生的网友」。反过来，**影子行不在的档不许说这句**——
    // 「今日」档（影子没有 daily）与按誓约筛的档（影子 vow 恒 none）里榜上根本没有那三行，
    // 对着别的人说「带第…位勇者的是比你先来的人」比不说更糊涂。
    {
      const mk = (extra) => V.boardModel(Object.assign({
        mine: [{ floor: 39, steps: 500, time: 800, vow: 'none' }],
        rivals: [],
        shadows: [{ name: '第二位勇者·鸦', floor: 28, steps: 535, time: 1375 }],
        filter: 'all', todayKey: '2026-12-02', dayLabel: '12月2日',
        vows: VV, hasVow: () => true, floorLabel: (p) => `甲塔 ${p}`,
      }, extra));
      const ws = mk({});
      const who = ws.legendWho || '';
      ok(who.indexOf('比你先来的人') >= 0 && who.indexOf('遗物') >= 0,
        `影子行在榜上时图例补一句「他们是谁 + 东西在哪」（实测「${who}」）`);
      // 不许写死层号：换一次刻度「第 28 层」就变成假话（这一族本月已犯两次，见同块上一条注释）
      ok(who.length > 0 && !/[0-9]/.test(who), '这一句不许带数字——影子死地会随刻度漂');
      // 也不许并进表头注解那一句：那是「列怎么读」，这是「人是谁」，`legend` 里混进来就没有
      // 「只在含影子行的档出现」这层意思了。
      ok(ws.legend.indexOf('比你先来的人') < 0, '第二段不许并进 legend（两者出现的条件不同）');
      ok(mk({ filter: 'daily' }).legendWho === '',
        '「今日」档没有影子行（影子记录不带 daily）⇒ 不说这句');
      ok(mk({ filter: 'nameless' }).legendWho === '',
        '按誓约筛的档没有影子行（影子 vow 恒 none）⇒ 不说这句');
      // 名字可以重，身份不能重：判据必须是「这一行来自 shadows」（构造 all 时打的标记），
      // 不是「榜上有个名字跟影子一样的人」——贴码的朋友可以自称同名。
      ok(mk({ shadows: [], rivals: [{ name: '第二位勇者·鸦', floor: 28, steps: 535, time: 1375 }] })
        .legendWho === '',
        '同名的贴码行不是影子行 ⇒ 不触发这句（判据按来源，不按名字）');
      // 接线：第二段要有自己的块（`.bd-legend2`），否则它会跟表头注解黏成五行。
      const mC = (mainSrc.match(/\$\('boardList'\)\.innerHTML = [\s\S]{0,900}?\.join\(''\)/) || [''])[0];
      ok(mC.indexOf('bd-legend2') > mC.indexOf('bd-legend"') && mC.indexOf('m.legendWho'),
        'main.js 把第二段渲染成独立的 .bd-legend2（在表头注解之后）',
      );
    }
  }
  // 接线也要咬住：`boardModel` 本身能分辨，但只有把 Meta.has 注进去才分得出锁没锁。
  // 断言必须限定在 `View.boardModel({...})` 那次调用里——`hasVow` 在 main.js 另有一处（誓约面板），
  // 全库搜一遍会「匹配到别人」而永远绿（本条第一版就是这么假绿的）。
  // 窗口给到 1600：这条调用点会随功能加字段长，700 那档在 12-01 加「今日之约三态」时当场假红
  // （不是接线坏了，是截断——量具的窗口本身也是会过期的东西）。
  const bmCall = (mainSrc.match(/View\.boardModel\(\{([\s\S]{0,1600}?)\}\)/) || [])[1] || '';
  ok(bmCall.length > 100 && /hasVow: \(id\) => Meta\.has\(id\)/.test(bmCall),
    'main.js 把 Meta.has 注进 boardModel 那次调用（不然空态永远说「去立」）');
  // 2026-12-01 加练社交：今日之约三态。旧实现把「今天不立誓」与「今天那条我没解锁」并成同一个空串，
  // 于是锁着的玩家在「今日」档看到一个没有任何难度说明的榜，也不知道自己跟别人不是同一条。
  const dailyBase = { mine: [], rivals: [], shadows: [], filter: 'daily', todayKey: '2026-12-01', vows: VV };
  const dVow = V.boardModel(Object.assign({ dayVowName: '重压之誓' }, dailyBase));
  ok(/今日之约：重压之誓——同一天走进塔的人守的都是这一条/.test(dVow.note), '今日之约：已解锁 → 说出名字与「同一条」');
  const dNone = V.boardModel(dailyBase);
  ok(dNone.note.indexOf('今日之约') < 0, '今日之约：今天本就是不立誓 → 不写（默认状态不占字）');
  const dLocked = V.boardModel(Object.assign({ dayVowLocked: true, dayVowWant: '重压之誓' }, dailyBase));
  ok(/今日之约：重压之誓——你还没解锁，这一局你按「不立誓」在走/.test(dLocked.note),
    '今日之约：那条还没解锁 → 说清「你这一局例外」（旧实现此时整段沉默）');
  ok(dLocked.note.indexOf('同一天走进塔的人守的都是这一条') < 0, '今日之约：锁着时不许再说「守的都是这一条」（假话）');
  ok(/dayVowLocked: dailyTie\(\)\.locked/.test(mainSrc), 'main.js 把「今日那条锁没锁」交给 view（别在渲染层重算日期）');
}

// 每局 8 层 > 影子最高 3 层 → 「你已经走到他们没到过的地方」那句必须出，且自己排第一
const crushed = V.boardModel({
  mine: [{ floor: 8, steps: 300, time: 600, vow: 'mercy' }], rivals: [], shadows,
  filter: 'all', todayKey: '2026-11-16', vows: VOWS, rivalNotes: notes,
});
ok(crushed.rows[0].name === '你' && crushed.rows[0].rank === 1, '自己的局按层数排到第一');
ok(crushed.note === V.NOTE_CRUSHED(3), '压过全部影子时才出「走到他们没到过的地方」（数字取影子实际最高层，不写死）');
ok(crushed.rows[1].name === '第五位勇者·岩' && crushed.rows[2].name === '第二位勇者·鸦', '影子按层数从深到浅');
ok(crushed.rows[2].note === '停在第 2 层', '影子脚注挂在对应名字上');
ok(crushed.rows[0].vowTag === '羽', '誓约徽记取 tag 末字（首字会撞：重压/重金）');
ok(crushed.rows[2].vowTag === '' || crushed.rows[2].vowTag, '不立誓行不挂徽记（影子强制 none）');
// 2026-12-16 17:0x 加练 社交：徽记只有一个字（列宽塞不下全称）⇒ 全称必须交给「点一行读出来」的那句话
// 与格子的 title，否则榜上那枚字（压/羽/色/金/行/名）没有任何一处说得出它是什么。
ok(crushed.rows[0].vowName === '慈悲之誓', '誓约行交出全称（vowName），不只交末字徽记');
ok(crushed.rows[2].vowName === '', '不立誓行没有全称（与 vowTag 空同一判据）');

// 「榜上没有我」这两种情况都要有一句话（2026-11-27 加练社交）。
// 影子勇者的行一直在，所以「一局都没通关」的玩家**永远看不到空态**：他看见三位影子 + 贴码朋友，
// 找不到自己、也没有一个字解释——第一次打开塔友榜的人多数正处在这个状态（名录只记通关那局）。
// 11-18 修的是「被前十截掉」那种（offBoard），这两种更常见的沉默一直没修。
{
  const noRun = V.boardModel({ mine: [], rivals: [], shadows, filter: 'all', todayKey: '2026-11-16', vows: VOWS });
  ok(noRun.rows.length > 0 && noRun.note === V.NOTE_NO_RUN,
    `一局都没有时说清「榜上还没有你」（实测「${noRun.note}」）`);
  ok(/通关/.test(V.NOTE_NO_RUN), '那句必须说明怎么才能上榜（通关一次），不是只报「没有」');
  const mineOtherVow = { mine: [{ floor: 8, steps: 300, time: 600, vow: 'mercy' }], rivals: [], shadows, todayKey: '2026-11-16', vows: VOWS };
  const tabbed = V.boardModel(Object.assign({ filter: 'none' }, mineOtherVow));
  ok(tabbed.rows.length > 0 && tabbed.note === V.NOTE_NO_MINE_TAB,
    '档位把我的局筛掉时说「这一档里还没有你的局」，不是留一片沉默');
  const onBoard = V.boardModel(Object.assign({ filter: 'all' }, mineOtherVow));
  ok(onBoard.note !== V.NOTE_NO_RUN && onBoard.note !== V.NOTE_NO_MINE_TAB, '我在榜上时不许说「还没有你」');
  const dailyRival = V.boardModel({
    mine: [], rivals: [{ code: 'c1', name: '阿箬', floor: 5, time: 300, rival: true, daily: '2026-11-16' }],
    shadows: [], filter: 'daily', todayKey: '2026-11-16', vows: VOWS,
  });
  ok(dailyRival.note.indexOf(V.NOTE_NO_RUN) >= 0, '「今日」档同样要解释为什么没有我');
  ok(V.NOTE_NO_RUN !== V.NOTE_NO_MINE_TAB, '两句不许写成同一句（一个是没通关，一个是这一档没有）');
}

// 排序口径：同层先看结局，再看决战余裕，最后才是用时
// 用 rivals 而不是 mine 来测：榜单上一人一行（见「同一个人只占一行」那条），
// 三条 mine 会被折叠成一行——排序口径就只能拿三位朋友来验了。
// 层必须是塔顶层（46 = 5 + 8 + 13 + 20）：结局只在塔顶成立，写 5 层的话三行全被归一成「未竟」，这条口径就没得验了。
const tie = V.boardModel({
  mine: [],
  rivals: [
    { code: 'c1', rival: true, floor: 46, ending: 'plain', margin: 'C', time: 100, steps: 10 },
    { code: 'c2', rival: true, floor: 46, ending: 'true', margin: 'C', time: 900, steps: 20 },
    { code: 'c3', rival: true, floor: 46, ending: 'plain', margin: 'A', time: 500, steps: 30 },
  ], shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS,
});
ok(tie.rows[0].ended === true, '同层时真结局排在前面（哪怕用时更久）');
ok(tie.rows[1].margin === 'A' && tie.rows[2].margin === 'C', '结局相同再比决战余裕');
ok(tie.rows[2].time === '1分40秒', '用时 100 秒渲染成 1分40秒');

// 结局列只在塔顶层成立：社交榜上「这个人是什么结局」是给别人的第一印象，
// 而死在第 N 层的码 / 缺 tm_ending 的好友行 / 影子勇者的旧数据都带着 'plain' 进来。
// 层列写着 5 层、结局列写着「铁与霜」，就是同一行里两个字段互相打脸。
// 塔顶是 46（四塔合计）：45 层是「差一层」的边界，得一起咬住。
{
  const endRows = V.boardModel({
    mine: [],
    rivals: [
      { code: 'e5', rival: true, floor: 5, ending: 'plain', time: 100, steps: 10 },
      { code: 'e22p', rival: true, floor: 46, ending: 'plain', time: 200, steps: 20 },
      { code: 'e22t', rival: true, floor: 46, ending: 'true', time: 300, steps: 30 },
      { code: 'e21', rival: true, floor: 45, ending: 'true', time: 400, steps: 40 },
    ], shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS,
  });
  // rows 不带 code（只留画出来要用的字段），按层数取
  const r5 = endRows.rows.find((r) => r.floor === 5);
  const r21 = endRows.rows.find((r) => r.floor === 45);
  const r22 = endRows.rows.filter((r) => r.floor === 46);
  ok(r5.end === '未竟' && r5.ended === false, '5 层的行不写结局（码里那位 ' + "'plain'" + ' 是线格式没有第三态导致的）');
  ok(r21.end === '未竟' && r21.ended === false, '45 层（塔顶前一层却没选结局/码里编的）也不写结局');
  ok(r22.some((r) => r.end === '铁与霜') && r22.some((r) => r.end === '第六个名字' && r.ended === true),
    '46 层的两行照写：普通结局 / 真结局分得开');
  ok(r22.every((r) => r.end !== '未竟'), '塔顶层的行不会出现「未竟」以外的降级');
}

// 影子勇者是榜单上唯一的「内置的人」：他们的层数与结局必须是同一件事。
// 11-25 之前三人 ended 全是 'plain'，于是「停在第 12 层」的岩在结局列写着「铁与霜」。
// 层号是进度号（11/12/14 = 主塔第 2/3/5 层），与 story.js 的 shadowRivals 同一组数。
{
  const top = 22;
  const sh = [
    { name: '第二位勇者·鸦', ending: '', floor: 11 },
    { name: '第五位勇者·岩', ending: '', floor: 12 },
    { name: '第八位勇者·川', ending: '', floor: 14 },
  ];
  const m = V.boardModel({ mine: [], rivals: [], shadows: sh, filter: 'all', todayKey: '2026-11-16', vows: VOWS, topFloor: top });
  ok(m.rows.every((r) => r.end === '未竟' && r.ended === false), '影子勇者都写「未竟」（他们都没走到塔顶）');
  const sloppy = V.boardModel({ mine: [], rivals: [], shadows: [{ name: 'X', ending: 'plain', floor: 3 }], filter: 'all', todayKey: '2026-11-16', vows: VOWS, topFloor: top });
  ok(sloppy.rows[0].end === '未竟', '数据就算填错（3 层 + plain），读取侧也不许把它画成通关');
  // 默认上限必须**就是当前刻度**：线上由 openBoard 注入真实塔层数，但默认值一旦落后（换刻度时忘改），
  // 所有通关行会被一律判成「未竟」——一个静默的、全榜级别的假话。
  const dflt = V.boardModel({ mine: [], rivals: [{ code: 'd', rival: true, floor: 46, ending: 'true', time: 100, steps: 10 }], shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS });
  ok(dflt.rows[0].ended === true, '不传 topFloor 时默认上限也是 46（与 FLOOR_SCALE 同源）');
  ok(V.FLOOR_SCALE === 46, 'FLOOR_SCALE 与 data.js 的进度号上限同一刻度（四塔 5+8+13+20）');
  ok(mainSrc.indexOf('topFloor: D.floors.length') >= 0, '塔友榜拿真实塔层数');
}

// 影子勇者的坐标必须是「主塔第 2/3/5 层」的现算值，不是手写进度号（2026-11-30 加练 社交）。
// 这组数两次被换刻度落在后面：11-28 三齿塔上线（13→22）补过一次，11-29 四塔重排（22→46）又漏了，
// 于是 11/12/14 在 46 层里指到灰塔·灰廊 / 灰塔·炉口 / 钟塔·钟摆——榜上三个「爬主塔的人」
// 死在灰塔和钟塔，而他们的小传、薇拉的「第五层」、断剑三处互证全在主塔。
// 这里载**真** data.js + story.js 现算（engine-test 跑的是 22 层旧世界快照，算不出 46 刻度）。
{
  const vm = require('vm'), fsx = require('fs'), pth = require('path');
  const w = {};
  vm.runInNewContext(fsx.readFileSync(pth.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: w });
  vm.runInNewContext(fsx.readFileSync(pth.join(__dirname, '..', 'js', 'story.js'), 'utf8'), { window: w });
  const RD = w.GAME_DATA || {};
  const RS = w.STORY || {};
  const mainT = (RD.towers || []).find((t) => t.id === 'main') || { floors: [] };
  const at = (n) => RD.progressNo(mainT.floors[0] + n - 1);
  const want = [2, 3, 5].map(at);
  ok((RS.shadowRivals || []).map((r) => r.floor).join(',') === want.join(','),
    `影子勇者停在主塔第 2/3/5 层（现算 ${want.join('/')}，改刻度自动跟着走）`);
  ok(want[0] === 28 && want[2] === 31, `46 层刻度自检：主塔第 2 层＝${want[0]} / 第 5 层＝${want[2]}`);
  // 2026-12-03 全塔对白复核：小传是**整句**，按项目口径写「塔名＋塔内层号」（整句说人话，窄列才留进度号）。
  // 此前 steel/vigor 抄进度号「第 28/29 层」、edge 写「第五层」，同一套小传混两种刻度。
  // 判据：小传里必须出现 floorLabel(进度号) 现算出来的那串字——换刻度、换塔名都会红。
  const lab = (n) => String(RD.floorLabel(n));
  ok(String(RS.relicLore.steel[0][1]).indexOf(lab(want[0])) >= 0
    && String(RS.relicLore.vigor[0][1]).indexOf(lab(want[1])) >= 0
    && String(RS.relicNote.edge).indexOf(lab(want[2])) >= 0,
    `鸦/岩/川小传的层号＝floorLabel 现算（${lab(want[0])} / ${lab(want[1])} / ${lab(want[2])}），整句只用塔名＋塔内层号`);
  // 榜单脚注在 main.js，也得跟同一组数走：三处（数据 / 小传 / 脚注）说同一件事。
  // 2026-12-02 14:44：脚注里的数字此前是**手抄的第二份**（'停在第 28 层'），而这座塔的刻度
  // 已经被改过两次、两次都是抄件没跟上（11-28 13→22、11-29 22→46）。改成从 shadowRivals 派生后，
  // 这条契约就该守「不许再抄回来」——钉死数字的写法会让改对的人判红（同 09:4x 那条替假话站岗的正则）。
  const noteBlock = (/const RIVAL_NOTE = \{([\s\S]*?)\n  \};/.exec(mainSrc) || [])[1] || '';
  ok(noteBlock.length > 0, '找得到 main.js 的 RIVAL_NOTE 块');
  ok(!/第\s*\d+\s*层/.test(noteBlock), '榜单脚注不再手抄层号（数字从 story.shadowRivals 派生）');
  ok(/rivalFloor\(/.test(noteBlock), '三行脚注都走 rivalFloor() 取数，措辞各留各的');
  // 三个名字必须都能在 shadowRivals 里查到：查不到时 rivalFloor 返回 0，榜上会写「停在第 0 层」——
  // 比不写更糟，所以这里宁可红。
  const noteNames = Array.from(new Set((noteBlock.match(/^\s+'([^']{2,12})':/gm) || [])
    .map((s) => s.replace(/^\s+'|':$/g, ''))));
  const orphan = noteNames.filter((n) => !RS.shadowRivals.some((r) => r.name === n));
  ok(noteNames.length === 3 && orphan.length === 0,
    `榜单脚注点名的三位都能在 shadowRivals 里查到（${noteNames.length} 个${orphan.length ? '，查不到：' + orphan.join('、') : ''}）`);
  // 2026-12-15 加练 叙事：**断剑在哪儿 vs 川倒在哪儿**。砖在灰塔 第 5 层（进度 10，地图真源），
  // 他倒在无名塔 第 5 层（进度 31）——原句「剑断在无名塔 第 5 层，人就是倒在这儿」把两个地方钉成一处：
  // 玩家站在灰塔第 5 层，HUD 写「灰塔 第 5 层」，图鉴 `from` 也写灰塔，同一屏三个地名两个说法。
  // 判据不钉字面（砖真被搬回 31 层那天，「带下来」就该消失），只问「砖是不是在他倒下的那一层」。
  const swordFrom = String((RD.relics.edge || {}).from || '').replace(/\s*·\s*/g, ' ');
  const deathLab = String(RD.floorLabel(want[2]));
  const sameSpot = swordFrom.indexOf(deathLab) === 0;
  const swLine = String(((RS.eighthSword || [])[1] || [])[1] || '');
  ok(sameSpot || /带下来/.test(swLine),
    `断剑砖与川倒下不是同一层（砖：${swordFrom || '缺'} / 他：${deathLab}）⇒ 拾取文案必须交代剑是谁带下来的`);
  ok(sameSpot || /带下来/.test(String(RS.relicNote.edge || '')),
    '图鉴里那半截剑也要交代剑怎么离开了他倒下的地方（图鉴能单独读，不靠拾取那三屏）');
}

// 图鉴「下一件」按**可达性**排（2026-12-03 04:5x）：原先按 `RELIC_ORDER` 的声明顺序取前三，
// 新档第一眼看到的是「守誓之盾 · 钟塔 第 8 层」这类二十层开外的东西（那句「断刃之锋 · 无名塔 第 5 层」
// 的层号当时就是旧世界抄件，2026-12-15 已改成灰塔 第 5 层），
// 而就在锈塔第 4 层摊上、10 金就能买的无名之镜排在第九位。推荐位给的是"最远"不是"最近"。
// 现在按 `D.relics[].no` 升序（只从地图那块砖 / 第一台够格的摊现算，不许手写层号）。
{
  const vm = require('vm'), fsx = require('fs'), pth = require('path');
  const w = {};
  vm.runInNewContext(fsx.readFileSync(pth.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: w });
  const RD = w.GAME_DATA || {};
  const ids = Object.keys(RD.relics || {});
  const pile = ids.filter((id) => (RD.relics[id].from || '').indexOf('随机') >= 0);
  const fixed = ids.filter((id) => pile.indexOf(id) < 0);
  ok(pile.length === 5, `行李堆随机池 5 件（现数 ${pile.length}）`);
  ok(fixed.length > 0 && fixed.every((id) => RD.relics[id].no >= 1 && RD.relics[id].no <= RD.floors.length),
    `每件固定来路的遗物都有 1–${RD.floors.length} 的进度号 no（缺一件「下一件」就只能靠声明顺序猜）`);
  ok(pile.every((id) => !RD.relics[id].no), '随机池那 5 件没有固定层（no 为空 ⇒ 永远垫底）');
  // no 与 from 必须同源：from 里那句「<塔> 第 N 层」得能由 no 换算出来（G-14 ⑮ 指路的那句必须现算）
  // from 里是「塔 · 第 N 层」（点号分隔），floorLabel 吐「塔 第 N 层」——去点号再比，别让排版差异当红
  const drift = fixed.filter((id) => RD.relics[id].from.replace(/\s*·\s*/g, ' ').indexOf(RD.floorLabel(RD.relics[id].no)) < 0);
  ok(drift.length === 0, `来路里的层号与 no 同一组数（不一致：${drift.join('、') || '无'}）`);
  // 房间名只许一个源（2026-12-14 23:0x）：`from` 的第三段必须是**那块砖所在层**的真层名。
  // 此前房间名手写在 `tail` 里，12-08 照搬经典 46 层把砖挪走后两处还写着旧世界的
  // 「回声」「外圈」（46 个层名里一个都没有）⇒ 图鉴把玩家支去两个不存在的房间。
  const bricks = ids.filter((id) => RD.relics[id].at && RD.relics[id].at !== 'X');
  const fromSegs = (id) => String(RD.relics[id].from || '').split(/\s*·\s*/);
  const roomBad = bricks.filter((id) => {
    const s = fromSegs(id);
    const fi = (RD.relics[id].no || 0) - 1;
    return s.length < 3 || s[2] !== ((RD.floors[fi] || {}).name || '');
  });
  ok(bricks.length >= 4 && roomBad.length === 0,
    `地图砖遗物的来路＝「塔 · 第 N 层 · <本层真层名> · 位置」（房间名对不上：${roomBad.map((id) => id + '=' + (fromSegs(id)[2] || '缺')).join('、') || '无'}）`);
  // 反向钉：`tail` 里不许再手写房间名（某个「·」段整段等于层名＝第二份地图回来了）。
  // 判据取**整段相等**，不取包含：层名里有「锁前」（进度 37），而 `edge` 的位置是「锁前的断剑」——
  // 包含判据会把一句正常的位置描述判成抄了房间名（第一版就是这么假红的）。
  const floorNameSet = RD.floors.map((f) => f.name);
  const tailRoom = bricks.filter((id) => String(RD.relics[id].tail || '').split(/\s*·\s*/)
    .some((seg) => floorNameSet.indexOf(seg.trim()) >= 0));
  ok(tailRoom.length === 0, `tail 只写位置、不写房间名（抄回来的：${tailRoom.join('、') || '无'}）`);
  ok(/第 \$\{floorNo\(i\)\} 层 · \$\{floors\[i\]\.name\}/.test(readSrc('js/data.js')),
    'siteOf 的房间段读 floors[i].name（不是字面量）');
  // 摊货三件的 no ＝「第一台够格的摊」：minFloor 判的是**塔内层号**，拿进度号比会把钟塔/无名塔的摊错判
  const stalls = RD.floors.map((f, i) => (f.map.some((row) => row.includes('M')) ? i : -1)).filter((i) => i >= 0);
  const shopBad = (RD.shop || []).filter((x) => x.relic).filter((x) => {
    const i = stalls.find((k) => (RD.stallGoods[RD.stallKeyOf(k)] || []).indexOf(x.id) >= 0);
  });
  ok(shopBad.length === 0, `摊货的 no ＝第一台货单里写着它的摊（不符：${shopBad.map((x) => x.id).join('、') || '无'}）`);
  ok(RD.relics.scout.no >= 1 && RD.relics.scout.from.indexOf('层摊 · 10 金') >= 0,
    '无名之镜的来路写到层（此前只有「掌柜的货摊 · 100 金」——攒够钱不知道往哪层走）');
  // 近的先说：全未见时按 no 升序，前三必须都在第一台摊上（不再是钟塔第 8 层那种二十层开外）
  const near = fixed.slice().sort((a, b) => RD.relics[a].no - RD.relics[b].no);
  ok(RD.relics[near[0]].no === RD.relics.scout.no && near.slice(0, 3).every((id) => RD.relics[id].no <= RD.relics.scout.no + 1),
    `新档「下一件」前三＝第一台摊（现算 ${near.slice(0, 3).map((id) => RD.relics[id].no).join('/')}）`);
  const nextSrc = (/function collectionNext\(max\)[\s\S]*?\n  \}/.exec(mainSrc) || [])[0] || '';
  ok(nextSrc.length > 0, '找得到 main.js 的 collectionNext');
  ok(/pool\.sort\(/.test(nextSrc) && nextSrc.indexOf('pool.sort(') < nextSrc.indexOf('slice(0, cap)'),
    '「下一件」先按 no 排完整池、再截前三（先截后排＝只是把远处那几件内部换了次序）');
  ok(!/out\.length >= cap \|\| mem\.seenRelics/.test(nextSrc), '不再"遍历到够 3 件就停"（那是声明顺序，不是可达性）');
}

// 层号门槛不许写死旧世界的下标（2026-11-30 自检·条件与数值面）：本轮抓到两处同族
// ①顶栏「💀 决战」徽记判 `s.floor >= 9 && s.floor <= 11`——13 层世界的「第 10–12 层」，
//   22 层扩塔时没改、46 层重排后落在灰塔：徽记在灰塔亮着说「碑魔白打」，真到名墙→刻名室→
//   第四道锁那三章一格都没有（玩家最需要算账的时候没有）。
// ②成就「塔顶之上」判 `s.floor >= 11`（同为 13 层世界的塔顶），46 层里 11＝灰塔末层 ⇒
//   在灰塔就发，文案还写着「第 12 层」。
// 两处都改成按数据表末层派生；这里钉住「不许退回字面量」。
{
  const achSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'achievements.js'), 'utf8');
  ok(mainSrc.indexOf('s.floor >= 9 && s.floor <= 11') < 0, '决战牌不再用 13 层世界的下标区间');
  ok(/finalPip[\s\S]{0,600}?const topIdx = D\.floors\.length - 2/.test(mainSrc),
    '决战牌判据从 D.floors.length 派生（塔顶及其前两章）');
  ok(achSrc.indexOf('s.floor >= 11') < 0, '「塔顶之上」不再用 13 层世界的塔顶下标');
  ok(/topIdx[\s\S]{0,200}?GAME_DATA && window\.GAME_DATA\.floors/.test(achSrc),
    '「塔顶之上」判据从数据表派生（数据缺失时不发，而不是一律发）');
}

// 2026-12-01 自检（数据面）：成就档坏 JSON 原先只有一个空的 `catch (e) {}`——unlocked 停在 {}，
// 玩家攒的徽记无声清零，下一次 unlock() 再把空表覆盖回主键，原档永久没了、零提示。
// 钉住「备份原串 / 导出原因 / 首页说一句」三件套，防止下一次重构顺手把它退回一行式。
{
  const fsx = require('fs'), pth = require('path');
  const achSrc2 = fsx.readFileSync(pth.join(__dirname, '..', 'js', 'achievements.js'), 'utf8');
  ok(/localStorage\.setItem\(KEY \+ '_bad', String\(rawAch\)\)/.test(achSrc2),
    '成就坏档：原串必须逐字备份到 <KEY>_bad');
  ok(/loadFail:\s*\(\)\s*=>\s*loadFail/.test(achSrc2), '成就坏档：失败原因必须导出（loadFail()）');
  ok(!/JSON\.parse\(localStorage\.getItem\(KEY\) \|\| '\{\}'\)/.test(achSrc2),
    '成就坏档：不许退回「parse 失败就当空档」的一行式写法');
  ok(/achBrokenHint/.test(mainSrc) && /Achievements\.loadFail\(\)/.test(mainSrc),
    '成就坏档：首页必须补一行灰字说清（不能只写进 console）');
}

// 2026-12-17 01:0x 加练·叙事 + 变体6 节奏审计：文案与代码行为对账（成就称谓 / 誓约口径 / 名册错字 / 事件文本）
// ①成就里的四把锁称谓各写各的（「守钟人钟妖」「刻名者碑魔」），名册里是「时辰之锁 / 无名之锁」，
//   全库又没有「守钟人」「刻名者」这两个叫法——玩家在成就墙看到的是第三套称呼。
// ②「三誓皆立」的判据只认慈悲/贪婪/铁壁三条，文案却写「三条誓约」——现有七条誓，不点名就是误导。
// ③名册「守炉的」role 混进一个 em dash（「第—位工匠」），cap 里分明是「第一位工匠」。
// ④路遇「钟的心脏」箱子上的字条是「余弦十年」——「余弦」没有着落（数学词），是录入残字。
{
  const achSrc3 = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'achievements.js'), 'utf8');
  const vwSrc3 = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'view.js'), 'utf8');
  const vwNoC3 = vwSrc3.split(String.fromCharCode(47) + String.fromCharCode(47)).map((x, i) => (i === 0 ? x : x.replace(/^[^\n]*/, ''))).join('');
  ok(achSrc3.indexOf('守钟人') < 0 && achSrc3.indexOf('刻名者') < 0, '成就称谓不用第三套叫法（守钟人/刻名者）');
  ok(achSrc3.indexOf('击败时辰之锁的钟妖') >= 0 && /role: '时辰之锁'/.test(vwNoC3), '钟妖成就称谓与名册同一把锁（时辰之锁）');
  ok(achSrc3.indexOf('击败无名之锁的碑魔') >= 0 && /role: '无名之锁'/.test(vwNoC3), '碑魔成就称谓与名册同一把锁（无名之锁）');
  const vowAll = (achSrc3.match(/id: 'vow_all'[^}]*}/) || [''])[0];
  ok(/慈悲/.test(vowAll) && /贪婪/.test(vowAll) && /铁壁/.test(vowAll), '三誓成就的文案点名是哪三条誓（不写含糊的「三条誓约」）');
  ok(/f.vow === 'mercy'/.test(achSrc3) && /f.vow === 'greed'/.test(achSrc3) && /f.vow === 'guard'/.test(achSrc3)
    && /isUnlocked\('vow_mercy'\) && isUnlocked\('vow_greed'\) && isUnlocked\('vow_guard'\)/.test(achSrc3),
    '三誓成就的判据仍是慈悲/贪婪/铁壁三条（文案与判据同三条）');
  ok(/role: '第一位工匠'/.test(vwNoC3) && /守炉的 · 第一位工匠/.test(vwSrc3), '名册守炉的 role 写「第一位工匠」（不是 em dash）');
  ok(vwNoC3.indexOf('第—位') < 0, '名册里不再有 em dash 冒充的「第—位」');
  const dSrc3 = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8');
  ok(dSrc3.indexOf('余弦十年') < 0 && /逾十年，勿动/.test(dSrc3), '路遇「钟的心脏」字条不再写「余弦十年」');
}

// 首页「进度读不出来」这句 P0 提示（2026-12-03 量具）：`vp-check` 的三键同坏一档走折叠支——
// 只留「进度」那句 +「（另有成就、设置记录也读不出来）」，所以**原句**从上线起没被任何闸门量过
// （`storage-check` S12–S15 只覆盖 noStore，`brokenSaveHint` 只有一条存在性断言）。
// 行为侧（单条坏时原句全文出现、不折叠、主按钮仍在首屏）交给 `vp-check` 的「只坏存档」一档；
// 这里钉四件静态事：句子只有一份、撞车时优先留「进度」、折叠前先摘旧括注、它是不可点的一行。
{
  const hits = (mainSrc.match(/上次的进度读不出来/g) || []).length;
  ok(hits === 1, `进度读不出来的那句只有一份（实得 ${hits} 处——第二份拷贝会改一处读不动另一处）`);
  const order = /const ORDER = \[([\s\S]{0,260}?)\];/.exec(mainSrc);
  ok(!!order && /^\[\s*'brokenSaveHint',\s*'进度'\]/.test(order[1].trim()),
    '几条灰字撞在一起时留下的是「进度」那条（顺序即优先级）');
  ok(mainSrc.indexOf("replace(/\\s*（另有") >= 0,
    '折叠前先摘掉旧的「（另有…）」括注（`refreshStart` 每开一次首页都跑，不摘会越刷越长）');
  ok(/hint\.className = 'start-broken'/.test(mainSrc) && /hint = document\.createElement\('p'\)/.test(mainSrc),
    '「进度读不出来」是一行不可点的灰字（不进开局可交互元素预算）');
}

// 名册（CODEX_CHARS 那四把锁）里的层号必须等于 Boss 在地图上的实际进度号（2026-11-30 自检）：
// 四个数是 13 层世界抄下来的（Boss 住 3/6/9/12），四塔重排后四把锁全搬到无名塔，
// 于是图鉴里墨妖写着「第 3 层」、碑魔写着「第 12 层」——两句话都把人指到灰塔/别处去。
{
  const vm = require('vm'), fsx = require('fs'), pth = require('path');
  const w = {};
  vm.runInNewContext(fsx.readFileSync(pth.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: w });
  const RD = w.GAME_DATA;
  // 'Z' 魔王 / 'N' 墨妖 / 'Y' 钟妖 / 'U' 碑魔（data.js 的怪字符表）
  const at = (ch) => {
    const i = RD.floors.findIndex((f) => f.map.join('').indexOf(ch) >= 0);
    return i < 0 ? 0 : RD.progressNo(i);
  };
  const want = { 魔王: at('Z'), 抄名的: at('N'), 看钟的: at('Y'), 刻碑的: at('U') };
  const noOk = Object.keys(want).every((who) => {
    const m = new RegExp(who + " · [^']*· 第 (\\d+) 层").exec(viewSrc);
    return m && Number(m[1]) === want[who];
  });
  ok(noOk, `名册四把锁的层号＝Boss 实际进度号（${Object.keys(want).map((k) => k + want[k]).join(' / ')}）`);
}

// 10 行上限：总条数要如实报出来，页面上只画前 10 行（用朋友行测，自己只会占一行）
const many = [];
for (let i = 0; i < 12; i++) many.push({ code: 'f' + i, rival: true, floor: 12 - i, steps: i, time: 60 + i });
const capped = V.boardModel({ mine: [], rivals: many, shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS });
ok(capped.rows.length === 10 && capped.total === 12, '榜单只画 10 行但总数照实报');

// 榜单是「人」的榜：自己的 12 局历史只占一行（旧实现全倒进榜，前十行全是「你」）
const mineMany = [];
for (let i = 0; i < 12; i++) mineMany.push({ ending: 'true', floor: 12, level: 18, steps: 500, time: 900 + i });
const selfOnce = V.boardModel({
  mine: mineMany,
  rivals: [{ code: 'wx:林小满:8:600', name: '林小满', rival: true, floor: 8, time: 600, steps: 200 }],
  shadows, filter: 'all', todayKey: '2026-11-16', vows: VOWS,
});
ok(selfOnce.rows.filter((r) => r.mine).length === 1, '自己的历史 12 局在榜上只占一行');
ok(selfOnce.rows.length === 4 && selfOnce.total === 4, '朋友与影子不会被自己的旧局挤掉（4 人 = 你 + 林小满 + 两位影子）');
ok(selfOnce.rows[0].time === '15分0秒', '留下的那一行是自己最好那局（用时最短的 900 秒）');
// 「今日」档要去重的是今天最好那局，不是全局那局——先筛后排，不能拿一个月前的最好成绩顶掉今天的
const selfToday = V.boardModel({
  mine: [{ floor: 12, daily: '2026-11-10', time: 100 }, { floor: 4, daily: '2026-11-16', time: 200 }],
  rivals: [], shadows, filter: 'daily', todayKey: '2026-11-16', vows: VOWS,
});
ok(selfToday.rows.length === 1 && selfToday.rows[0].floor === 4, '今日档留的是今天那局（不是全局最好那局）');

// 微信好友昵称：wxwire 明明把 name 带回来了，旧渲染一律写「挑战·朋友」——三位朋友三行同名
const named = V.boardModel({
  mine: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS, shadows: [],
  rivals: [
    { code: 'wx:林小满:8:600', name: '林小满', rival: true, floor: 8, time: 600 },
    { code: 'wx:阿杳:6:500', name: '阿杳', rival: true, floor: 6, time: 500 },
    { code: 'TM5.abc', name: '挑战·朋友', rival: true, floor: 7, time: 400 },
  ],
});
ok(named.rows.map((r) => r.name).join(',') === '林小满,挑战·朋友,阿杳', '好友昵称照原样显示，贴码行才退回「挑战·朋友」');
// 昵称来自 localStorage / 平台回传，渲染层是 innerHTML：尖括号引号必须洗掉，长度按码点截
const dirty = V.boardModel({
  mine: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS, shadows: [],
  rivals: [{ code: 'wx:x', name: '<img src=x onerror=alert(1)>', rival: true, floor: 9, time: 500 },
    { code: 'wx:y', name: '一二三四五六七八九十十一', rival: true, floor: 8, time: 500 }],
});
ok(dirty.rows.find((r) => r.floor === 9).name.indexOf('<') < 0, '昵称里的尖括号洗掉（渲染层是 innerHTML）');
ok(dirty.rows.find((r) => r.floor === 9).name === 'img src=x', '昵称里的尖括号洗掉（渲染层是拼标签）');
ok(Array.from(dirty.rows.find((r) => r.floor === 8).name).length === 10, '长昵称按码点截到 10 个字');

// 自己被前十截掉：榜上没有「你」，脚注必须说清第几名——否则读起来就是「榜上没有我」
const deep = [];
for (let i = 0; i < 10; i++) deep.push({ code: 'd' + i, rival: true, floor: 9, steps: i, time: 100 + i });
const buried = V.boardModel({
  mine: [{ floor: 1, steps: 5, time: 60 }], rivals: deep, shadows: [],
  filter: 'all', todayKey: '2026-11-16', vows: VOWS,
});
ok(buried.rows.length === 10 && !buried.rows.some((r) => r.mine), '十个人都比自己深时自己不在前十里（数据上就这样）');
ok(buried.note.indexOf('你在第 11 名') >= 0, `被截掉时脚注报出名次（实测「${buried.note}」）`);
const buriedDaily = V.boardModel({
  mine: [{ floor: 1, daily: '2026-11-16' }], rivals: deep.map((d) => Object.assign({ daily: '2026-11-16' }, d)),
  shadows: [], filter: 'daily', todayKey: '2026-11-16', dayLabel: '11月16日', vows: VOWS,
});
ok(buriedDaily.note.indexOf('你在第 11 名') >= 0 && buriedDaily.note.indexOf(V.NOTE_DAILY) === 0,
  '今日档同样报名次，且不挤掉原来的零点换塔那句');

// 誓约档：只筛该誓约的局；「不立誓」那一档必须没有徽记（自报名字就是「不立誓」）
const byVow = V.boardModel({
  mine: [{ floor: 4, vow: 'ascetic' }, { floor: 3, vow: 'none' }],
  rivals: [], shadows: [], filter: 'ascetic', todayKey: '2026-11-16', vows: VOWS,
});
ok(byVow.rows.length === 1 && byVow.rows[0].vowTag === '行', '苦行档只出苦行局');
const noVow = V.boardModel({
  mine: [{ floor: 3, vow: 'none' }], rivals: [], shadows: [],
  filter: 'none', todayKey: '2026-11-16', vows: VOWS,
});
ok(noVow.rows.length === 1 && noVow.rows[0].vowTag === '', '不立誓档不挂徽记（名字已经说了）');

// 今日档：只收今天这座塔的局；空档要报出日期，不能只说「没有人」
const today = V.boardModel({
  mine: [{ floor: 6, daily: '2026-11-16' }], rivals: [{ floor: 9, daily: '2026-11-15' }],
  shadows, filter: 'daily', todayKey: '2026-11-16', dayLabel: '11月16日', vows: VOWS,
});
ok(today.rows.length === 1 && today.rows[0].name === '你', '今日档只收同一天同一座塔的局');
ok(today.rows[0].vowTag === '', '今日档自己那局（不立誓）不挂徽记');
ok(today.note.indexOf(V.NOTE_DAILY) === 0, '今日档带「零点换塔」那句解释');
// 今日档说明句·2026-12-01 18:2x 加练社交：旧句收在「所以『今天谁走得远』仍能比」上，
// 而**选哪座塔就决定了这一局的天花板**（矮塔走到头 5 / 13 / 26 进度号，无名塔 46），
// 榜按 `r.floor` 排 ⇒ 选矮塔的人在今日档永远追不上走过 26 层的人。旧句读起来像「随便挑」，
// 玩家会把自己选错当成没打好。判据分三层：前提真的成立（尺子有牙）／说明句点明代价／不再写死层数。
{
  const vm2 = require('vm'), fsc = require('fs'), pthc = require('path');
  const wD = {};
  vm2.runInNewContext(fsc.readFileSync(pthc.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: wD });
  const RD2 = wD.GAME_DATA || {};
  const towers2 = RD2.towers || [];
  const mainT2 = towers2.filter((t) => t.main)[0] || towers2[towers2.length - 1];
  const lastOf = (t) => RD2.progressNo(t.floors[t.floors.length - 1]);
  const gearCeil = towers2.filter((t) => !t.main).reduce((m, t) => Math.max(m, lastOf(t)), 0);
  const mainCeil = mainT2 ? lastOf(mainT2) : 0;
  ok(gearCeil > 0 && mainCeil > gearCeil,
    `今日档说明句的前提成立：矮塔封顶 ${gearCeil} 层 < 主塔 ${mainCeil} 层（选哪座塔决定天花板）`);
  // 2026-12-02 09:4x：旧句「矮塔层数短，走到底也追不上走完无名塔的人」把矮塔的局说成**在榜上、只是短**。
  // 事实相反：`saveBoard` 只在 `showEnd`（主塔通关、塔顶选完结局）里调，矮塔走通塔门走的是 `towerClear`
  // （给印记 + 回塔群），**从不进名录**。所以这句话要写的是**准入规则**，不是天花板高度。
  ok(/只认走完无名塔/.test(V.NOTE_DAILY) && /不进榜|只留印记/.test(V.NOTE_DAILY),
    '今日档说明句写的是准入规则：只有走完无名塔的那一局进榜，矮塔走通塔门不进');
  ok(V.NOTE_DAILY.indexOf('层数短') < 0 && V.NOTE_DAILY.indexOf('追不上') < 0,
    '不许再说「矮塔层数短/追不上」——那是在说矮塔的局在榜上、只是短；实际它进不了榜');
  ok(V.NOTE_DAILY.indexOf('仍能比') < 0, '今日档说明句不再用「仍能比」抹掉塔选择的代价');
  ok(!/\d+\s*层/.test(V.NOTE_DAILY), '今日档说明句不写死层数（地图重排后那句话就不成立了）');
}
// 朋友昨天贴进来的「今日一塔」码会在今日档整行消失——得说清它去了哪，否则读作「收下的挑战丢了」
ok(today.note.indexOf(V.NOTE_STALE(1)) >= 0, `今日档报出别的日子的挑战行数（实测「${today.note}」）`);
const todaySame = V.boardModel({
  mine: [], rivals: [{ code: 'TM5.sameday', floor: 9, daily: '2026-11-16' }],
  shadows: [], filter: 'daily', todayKey: '2026-11-16', dayLabel: '11月16日', vows: VOWS,
});
ok(todaySame.rows.length === 1 && todaySame.note.indexOf('别的日子') < 0,
  '同一天的挑战行进今日档，且不触发「别的日子」那句（没丢就不必说）');
const todayNoTag = V.boardModel({
  mine: [], rivals: [{ code: 'TM4.old', floor: 9, daily: '' }],
  shadows: [], filter: 'all', todayKey: '2026-11-16', dayLabel: '11月16日', vows: VOWS,
});
ok(todayNoTag.note.indexOf('别的日子') < 0, '「全部」档不说这句（那一档没有筛掉任何人）');
const todayDup = V.boardModel({
  mine: [], rivals: [{ code: 'TM5.dup', floor: 5, daily: '2026-11-10' }, { code: 'TM5.dup', floor: 5, daily: '2026-11-10' }],
  shadows: [], filter: 'daily', todayKey: '2026-11-16', dayLabel: '11月16日', vows: VOWS,
});
ok(todayDup.note.indexOf(V.NOTE_STALE(1)) >= 0, '同一条挑战重复存也只报一条（按码去重）');
const todayVow = V.boardModel({
  mine: [{ floor: 6, daily: '2026-11-16' }], rivals: [],
  shadows: [], filter: 'daily', todayKey: '2026-11-16', dayLabel: '11月16日', vows: VOWS, dayVowName: '铁壁之誓',
});
ok(todayVow.note.indexOf('今日之约：铁壁之誓') >= 0, '今日档要说出今天这条约（不然「凭什么能比」少了一半）');
ok(todayVow.note.indexOf(V.NOTE_DAILY) === 0, '今日之约接在零点换塔那句后面，不替换它');
const allTabVow = V.boardModel({
  mine: [{ floor: 6, daily: '2026-11-16' }], rivals: [], shadows: [],
  filter: 'all', todayKey: '2026-11-16', dayLabel: '11月16日', vows: VOWS, dayVowName: '铁壁之誓',
});
ok(allTabVow.note.indexOf('今日之约') < 0, '「全部」档不写今日之约（那不是这一档的背景）');
const emptyDay = V.boardModel({ mine: [], rivals: [], shadows, filter: 'daily', todayKey: '2026-11-16', dayLabel: '11月16日', vows: VOWS });
ok(emptyDay.empty.indexOf('11月16日') >= 0, '今日档空档要写出是哪一天的塔');

// 档位表：全集合唯一来源。右值从**真实数据表**现算（vm 里跑一遍 data.js，取 GAME_DATA.vows）——
// 免费主路（无 ember 价目）各一档、付费助力合并进「aid」。
// 以前这里抄了 8 个 id 作字面量：誓约从 4→6 条、再从 6 条改成三路，断言都「看起来是绿的」。
const REAL_VOWS = (() => {
  const vm = require('vm');
  const w = {};
  vm.runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: w });
  return (w.GAME_DATA || {}).vows || {};
})();
{
  const tabIds = V.BOARD_TABS.map((t) => t[0]);
  const freeIds = Object.keys(REAL_VOWS).filter((k) => !REAL_VOWS[k].ember);
  const paidIds = Object.keys(REAL_VOWS).filter((k) => !!REAL_VOWS[k].ember);
  ok(freeIds.length > 0 && freeIds.every((id) => tabIds.indexOf(id) >= 0),
    `每条免费主路都有自己的档（数据 ${freeIds.join('/')} → 表 ${tabIds.join('/')}）`);
  ok(paidIds.length > 0 && paidIds.every((id) => V.isAid(id, REAL_VOWS)) && !V.isAid('none', REAL_VOWS),
    `「助力」覆盖集＝带价目的那几条（${paidIds.join('/')}）`);
  ok(tabIds.length === 2 + freeIds.length + (paidIds.length ? 1 : 0),
    `档位数由数据算出：全部/今日 2 + 主路 ${freeIds.length} + 助力 ${paidIds.length ? 1 : 0}（实测 ${tabIds.length}）`);
  // 徽记只放一个字，所以这一个字必须能把所有誓约分开。11-26 实测：「重压」与「重金」首字都是「重」，
  // 榜上「你 重 11层」读不出走的是哪条路——取末字（齿/压/羽/金/行/色/名）才互不相同。
  const marks = Object.keys(REAL_VOWS)
    .map((k) => ({ id: k, m: String(REAL_VOWS[k].tag || '').slice(-1) }))
    .filter((x) => x.m);
  ok(new Set(marks.map((x) => x.m)).size === marks.length,
    `徽记一个字就能分开所有誓约（${marks.map((x) => x.id + '=' + x.m).join('/')}）`);
}
// 「助力」档的行为要用能分出免费/付费的样本（上面那份 VOWS 是三条精简样本，既没有三路也没有价目）
{
  const paid = {
    none: { name: '不立誓', tag: '' },
    dmg10: { name: '利刃之誓', tag: '利刃' },
    ascetic: { name: '苦行之誓', tag: '苦行', ember: 24 },
  };
  const aidBoard = V.boardModel({
    mine: [{ floor: 5, vow: 'ascetic' }, { floor: 4, vow: 'dmg10' }, { floor: 3, vow: 'none' }],
    rivals: [], shadows: [], filter: 'aid', todayKey: '2026-11-16', vows: paid,
  });
  ok(aidBoard.rows.length === 1 && aidBoard.rows[0].vowTag === '行', '助力档只出买下的那几条誓约的局');
  // 一条助力都没买时不能喊「去立一条誓约」（那是做不到的动作）
  const aidLocked = V.boardModel({
    mine: [], rivals: [], shadows: [], filter: 'aid', todayKey: '2026-11-16', vows: paid,
    hasVow: () => false,
  });
  ok(/✦/.test(aidLocked.empty) && aidLocked.empty.indexOf('去立一条誓约') < 0,
    `没买过助力时空档说清要花 ✦（实测「${aidLocked.empty.slice(0, 20)}」）`);
  const aidOwned = V.boardModel({
    mine: [], rivals: [], shadows: [], filter: 'aid', todayKey: '2026-11-16', vows: paid,
    hasVow: (id) => id === 'ascetic',
  });
  ok(aidOwned.empty.indexOf('这一档还没有人') >= 0, '买过助力但还没走过：空档指路去走一局');
}
ok(V.BOARD_TABS.filter((t) => t.on).length === 0 && V.boardModel({ filter: 'dmg10', vows: VOWS, mine: [], shadows: [] }).tabs.filter((t) => t.on)[0].id === 'dmg10', '当前档位标记唯一');

// 立誓页首局的锁卡是「展柜」（2026-11-27 自动轮）：内容照旧全看得见（用户 11-26 定稿），
// 但第一局的余烬必为 0，点它只会各弹一句同义的「余烬不够」⇒ 不接点击、价目旁写清出处。
{
  const vowFn = mainSrc.slice(mainSrc.indexOf('function renderVowPanel'), mainSrc.indexOf('function openVow'));
  ok(vowFn.indexOf('const firstRun = isFirstRun();') >= 0 && vowFn.indexOf('const shelf = locked && firstRun;') >= 0,
    '首局锁卡走 shelf 分支（isFirstRun 同源，别另造一份首局判定）');
  ok(vowFn.indexOf("classList.contains('shelf')") > 0 && vowFn.indexOf("b.addEventListener('click'") > vowFn.indexOf("classList.contains('shelf')"),
    '展柜卡不接点击事件（先判 shelf 再绑 click）');
  // 2026-12-03 减负：这句从「五张卡各印一遍」上移进分节标题，只出现一次。
  // 断言跟着意图走——首局必须有人告诉玩家「为什么这五张是灰的、点了没反应」，
  // 至于是印在卡底还是分节标题，是排版选择，不是行为契约。
  ok(/首局走完即解锁/.test(vowFn), '首局写明五张助力要等这一局走完才解锁（不再每卡重复一遍）');
  // 键盘 Enter 绕开点击绑定，守卫必须落在 chooseVow 里
  const chooseFn = mainSrc.slice(mainSrc.indexOf('function chooseVow'));
  ok(chooseFn.indexOf('if (isFirstRun()) { warn(') >= 0 && chooseFn.indexOf('if (isFirstRun()) { warn(') < chooseFn.indexOf('Meta.buy('),
    'chooseVow 在花 ✦ 之前拦下首局（键盘 Enter 也走这里）');
  ok(/\.vow-card\.locked\.shelf \{ cursor: default; \}/.test(cssSrc), '展柜卡不给手型（能亮的才是能点的）');
}

// 纯函数：不该把调用方传进来的记录改写（原实现 map 时就地套了 mine:true）
const rawRec = { floor: 7, steps: 10, time: 90 };
V.boardModel({ mine: [rawRec], rivals: [], shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS });
ok(rawRec.mine === undefined, '模型不改写入参记录');

// ---------- 收码后那句话：谁走得更远只能由两边成绩算，不能写死 ----------
// 旧实现无条件接「爬得比他更高」：朋友贴来更深的码，紧跟着画出来的榜却把他排第一行。
const vNone = V.rivalVerdict({ floor: 9 }, []);
ok(vNone.id === 'none' && V.rivalVerdict({ floor: 9 }, null).id === 'none' && vNone.text === V.VERDICT_NONE,
  '自己名录里还没有通关那局：不判胜负，只说名录规则');
// 这一支的判据是 `mine` 为空，而 `mine` 只收通关局 ⇒ 死在第 5 层的玩家也在这里。
// 所以那句话不许假设「他没玩过」——它必须对「没玩过」与「走过但没过」两种人都成立。
ok(vNone.text.indexOf('你先走一局') < 0, `不许再说「你先走一局」（死过一次的人也在这一支）：${vNone.text}`);
ok(/名录/.test(vNone.text) && /塔顶|通关/.test(vNone.text),
  `那句话说清的是名录规则（哪局才记 / 记了才比得出）：${vNone.text}`);
const vHi = V.rivalVerdict({ floor: 3 }, [{ floor: 5 }, { floor: 9 }]);
ok(vHi.id === 'higher' && vHi.gap === 6 && vHi.text.indexOf('比他高 6 层') >= 0,
  '自己更深：说「比他高 N 层」并报出差值（取自己最好那局，不是最后那局）');
const vLo = V.rivalVerdict({ floor: 12 }, [{ floor: 4 }]);
ok(vLo.id === 'lower' && vLo.gap === 8 && /他比你高 8 层/.test(vLo.text) && vLo.text.indexOf('去追') >= 0,
  '朋友更深：照实说「他比你高 N 层」，不许说成自己领先');
const vTie = V.rivalVerdict({ floor: 7 }, [{ floor: 7 }]);
ok(vTie.id === 'tie' && /一样深/.test(vTie.text), '同层就说同层，不给一样深的人编胜负');
// 同层还要分「两个人都走完了」与「他只是到了这儿」（2026-12-02 23:5x，18:34 记的 P2）：
// v7 起码里带结局三态，而这一支原先只比 floor ⇒ 死在塔顶那一战的朋友（floor 相同、ending 空）与我真通关
// 拿到同一句回执。判据只读 `rec.ending`——`mine` 只收通关局，拿它反推是绕远，且老名录没有这个字段。
{
  const tieDone = V.rivalVerdict({ floor: 7, ending: 'plain' }, [{ floor: 7, ending: 'true' }]);
  const tieTrue = V.rivalVerdict({ floor: 7, ending: 'true' }, [{ floor: 7, ending: 'plain' }]);
  ok(tieDone.id === 'tie' && !/没走到结局/.test(tieDone.text) && tieDone.text === tieTrue.text,
    `两边都走到结局：只说同层，不编「他没打完」（${tieDone.text}）`);
  ok(/一样深/.test(vTie.text) && /没走到结局/.test(vTie.text),
    `他只到了同层、没走到结局（码里 ending 为空）：回执必须说出来（${vTie.text}）`);
  const tieDup = V.rivalVerdict({ floor: 7, ending: '' }, [{ floor: 7, ending: '' }]);
  ok(/没走到结局/.test(tieDup.text), '两边都没走到结局：仍是「一样深」，但也不能说成「都走完了」');
}
ok([vNone, vHi, vLo, vTie].every((v) => v.text.length <= 24), '判定句一律 ≤24 字（与战前卡副标题同一档单行上限）');
ok(!/比他高/.test(vNone.text) && !/比他高|爬得比/.test(vLo.text), '无语境（无自己成绩 / 自己落后）时不许出现「比他高」');
// 2026-12-02 01:xx 自动轮：层号双刻度。榜与挑战码存的是**总进度号**（1–46），HUD 写的是**塔内层号**——
// 玩家收下朋友的码，读到「第 30 层」，低头看自己是「第 4 层 · 无名塔」，同一局两个说法。
// 口径定死：**整句说人话（塔名 + 塔内层号），窄列只留数**；换算只许在 data.js 一处（floorLabel）。
{
  const vm = require('vm'), fsx = require('fs'), pth = require('path');
  const w = {};
  vm.runInNewContext(fsx.readFileSync(pth.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: w });
  const RD = w.GAME_DATA;
  const last = RD.floors.length - 1;
  ok(RD.floorLabel(RD.progressNo(last)) === `${RD.towerOf(last).name} 第 ${RD.floorNo(last)} 层`,
    'floorLabel：进度号 → 「塔名 第 N 层」（与 HUD 同一刻度）');
  ok(RD.floorLabel(0) === '' && RD.floorLabel() === '' && RD.floorLabel('') === '',
    'floorLabel：0 / 不传 → 空串（不编「第 0 层」）');
  ok(RD.floorLabel(RD.floors.length + 9) === RD.floorLabel(RD.floors.length),
    'floorLabel：越界夹到最后一层（老刻度的大数不抛）');
  ok(RD.floorLabel(RD.progressNo(30)) === `${RD.towerOf(30).name} 第 ${RD.floorNo(30)} 层`
    && RD.depthText(30) === RD.floorLabel(RD.progressNo(30)),
    'floorLabel 与 depthText 逐字相同（同一层只有一个说法：塔名 + 塔内层号）');
  const lab = V.rivalVerdict({ floor: 3 }, [{ floor: 30 }], RD.floorLabel);
  ok(lab.text.indexOf(RD.floorLabel(30)) >= 0 && lab.text.indexOf('第 30 层') < 0,
    `判定句跟注入的刻度走：${lab.text}`);
  ok(V.rivalVerdict({ floor: 3 }, [{ floor: 30 }]).text.indexOf('第 30 层') >= 0,
    '不传 label 时仍是老口径（老调用方与既有单测不被这次改口牵动）');
  const rc = V.boardModel({ mine: [{ floor: 40 }], shadows: [{ floor: 5 }, { floor: 7 }], rivals: [], filter: 'all', todayKey: 'x', vows: VOWS, floorLabel: RD.floorLabel });
  ok(rc.note.indexOf(RD.floorLabel(7)) >= 0, `「影子最远只走到…」那句也走同一把尺子：${rc.note}`);
}
// 源码契约（「不许写死」与「两条入口都走它」）挪到 stripComments 之后，见下方同名小节

// ---------- 商店模型：明码取舍的每一句话现在可以算给你看 ----------
const mkFx = (over) => Object.assign({
  price: (i) => i.price,
  listPrice: (i) => i.listPrice === undefined ? i.price : i.listPrice,
  owned: () => false,
  relicDesc: (id) => ({ mirror: '看见怪物的全部数值' })[id] || '',
  forbidsBlock: () => false,
  floorsLeft: () => 5,
  monsterDefByName: (name) => (name === '石像鬼' ? 6 : null),
}, over || {});
const STOCK = [
  { id: 'atk', name: '攻击强化', emoji: '🗡', atk: 2, price: 60, listPrice: 60 },
  { id: 'def', name: '护甲强化', emoji: '🛡', def: 2, price: 60, listPrice: 60 },
  { id: 'key', name: '黄铜钥匙', emoji: '🗝', key: 'y', price: 25, listPrice: 25 },
  { id: 'potion', name: '红药水', emoji: '🧪', hp: 300, price: 30, listPrice: 30 },
  // 战备罗盘 2026-11-28 进了 SHOP_CORE，而这份手写货架一直没它 ⇒ 「首屏 5 行」这条断言
  // 七轮都在测一个 8 件的假货架，真实的第 6 行（第 3 层 core 全在架上的时候）从没被量到。
  { id: 'tactic', name: '战备罗盘', emoji: '🧭', relic: 'tactic', price: 160, listPrice: 160, once: true },
  { id: 'blockbook', name: '盾谱', emoji: '📕', block: true, once: true, price: 200, listPrice: 200 },
  { id: 'mirror', name: '镜子', emoji: '🔍', codex: true, once: true, relic: 'mirror', price: 150, listPrice: 150 },
  { id: 'shard', name: '塔心碎片', emoji: '💗', heartShard: true, once: true, price: 220, listPrice: 220 },
  { id: 'lamp', name: '长明灯芯', emoji: '🕯', once: true, price: 80, listPrice: 80 },
];
const shop = V.shopModel({ s: { gold: 100, floor: 4, flags: {} }, stock: STOCK, dealId: 'key', fx: mkFx() });
ok(shop.rows.length === 9 && shop.more === null, '不折叠时整架都摆出来、没有「更多货」');
ok(shop.deal && shop.deal.name === '黄铜钥匙' && shop.deal.now === 25, '让价行报出货名与原价/现价');
const keyRow = shop.rows.find((r) => r.id === 'key');
ok(keyRow.tags.length === 1 && keyRow.tags[0].text === '让价', '让价那件挂「让价」小签');
ok(shop.rows.find((r) => r.id === 'atk').disabled === false, '钱够的货能点');

// 「还差 N 金」必须真的等于价差，且说清本层还剩几只怪可刷
const poor = V.shopModel({ s: { gold: 100, floor: 4, flags: {} }, stock: STOCK, fx: mkFx() });
const shardRow = poor.rows.find((r) => r.id === 'shard');
ok(shardRow.gap === 120, '唯一货钱不够时差额 120 进价格列（220−100）');
ok(shardRow.tip.indexOf('还差') < 0, '差额不再挤进副标题（副标题只留「这货给什么」）');
ok(shardRow.tip.indexOf('这一层还剩') < 0, '刷钱指引不再逐行重复（收到货架下方那一行）');
ok(poor.farm && poor.farm.text.indexOf('**5** 只怪可刷') >= 0 && poor.farm.count === 4, '货架下方挂一行「这一层还剩 5 只怪可刷」（四件缺钱的一次性货合计一行）');
ok(shardRow.tip.indexOf('通关余烬 +8') >= 0, '副标题仍说清这件货给什么');
const cleared = V.shopModel({ s: { gold: 100, floor: 4, flags: {} }, stock: STOCK, fx: mkFx({ floorsLeft: () => 0 }) });
ok(cleared.farm && cleared.farm.text === '这一层已经清空，回下层找钱', '本层清空时那一行改口「回下层找钱」');
const richShop = V.shopModel({ s: { gold: 9999, floor: 4, flags: {} }, stock: STOCK, fx: mkFx() });
ok(richShop.farm === null, '钱够时不挂刷钱指引（不制造噪音）');

// 禁挡誓约：盾谱置灰 + 文案说清原因（此前只在 DOM 里验过「灰了」）
const forb = V.shopModel({
  s: { gold: 999, floor: 4, flags: {} }, stock: STOCK,
  fx: mkFx({ forbidsBlock: () => true }),
});
const bookRow = forb.rows.find((r) => r.id === 'blockbook');
ok(bookRow.disabled === true && bookRow.label === '不适用', '禁挡誓约下盾谱不可买');
ok(bookRow.tip.indexOf('这条誓约不能格挡') >= 0, '并说清为什么不能买');

// 已拥有：按钮改「已拥有」，价格照旧显示
const ownedShop = V.shopModel({
  s: { gold: 999, floor: 4, flags: {} }, stock: STOCK,
  fx: mkFx({ owned: (i) => i.id === 'key' }),
});
ok(ownedShop.rows.find((r) => r.id === 'key').label === '已拥有', '买过的货按钮改口「已拥有」');

// 卡关指引的算术：gap = 怪物防御 + 1 − 当前攻击，次数 = ceil(gap / 每次攻击加成)，总价 = 次数 × 单价
const stuckShop = V.shopModel({
  s: { gold: 999, atk: 3, floor: 6, flags: {} }, stock: STOCK, stuck: { key: 'stuckDef', monster: '石像鬼' },
  atkItem: { id: 'atk', price: 60 }, fx: mkFx(),
});
const atkRow = stuckShop.rows.find((r) => r.id === 'atk');
ok(atkRow.tip.indexOf('再买 2 次（120 金）能打过石像鬼') >= 0, '卡关时算出「再买 2 次（120 金）能打过石像鬼」');
const hpStuck = V.shopModel({ s: { gold: 999, floor: 6, flags: {} }, stock: STOCK, stuck: { key: 'stuckHp', monster: '石像鬼' }, fx: mkFx() });
ok(hpStuck.rows.find((r) => r.id === 'def').tip.indexOf('买几个能少掉不少血') >= 0, '卡血时防御行改口「买几个能少掉不少血」');

// 折叠：首屏只摆 4 件常用货；没学格挡时盾谱必须留在首屏（第 3 层是唯一补学机会）
const folded = V.shopModel({ s: { gold: 100, floor: 2, flags: {} }, stock: STOCK, foldFirst: true, fx: mkFx() });
ok(folded.rows.length === 5 && !!folded.rows.find((r) => r.id === 'blockbook'), '首进商店摆 4 件常用货 + 未学格挡时补上盾谱');
// 这条同时是「首屏预算」的守门：core 若再长一件、且货架里真有那件货，rows 会变 6 并当场红
ok(!folded.rows.find((r) => r.id === 'key') && folded.more.names.indexOf('黄铜钥匙') >= 0,
  '黄钥匙折进「更多货」，且摘要念得出它的名字');
ok(folded.more && folded.more.count === 4, '「更多货」如实报折进去 4 件');
ok(folded.more.names.split(' / ').length === 3, '摘要最多念 3 件货名');
const foldedLearned = V.shopModel({ s: { gold: 100, floor: 2, flags: { hasBlock: true } }, stock: STOCK, foldFirst: true, fx: mkFx() });
ok(foldedLearned.rows.length === 4 && foldedLearned.more.count === 5, '已学格挡后首屏只摆 4 件、盾谱折进「更多货」');
const foldedForbid = V.shopModel({ s: { gold: 100, floor: 2, flags: {} }, stock: STOCK, foldFirst: true, fx: mkFx({ forbidsBlock: () => true }) });
ok(!foldedForbid.rows.find((r) => r.id === 'blockbook'), '禁挡誓约下盾谱不占首屏（买了也用不上）');
ok(STOCK.length === 9, '模型不删减调用方的货架数组');

// 药水回复量：干粮之环 ×1.3，货架上的数字必须走引擎同一个出口（potionHeal），不许写价目表原值
const withRing = V.shopModel({
  s: { gold: 999, floor: 4, flags: {} }, stock: STOCK,
  fx: mkFx({ potionHeal: (n) => Math.round(n * 1.3) }),
});
ok(withRing.rows.find((r) => r.id === 'potion').tip === '回复 390 生命', '干粮之环下药水报 390（300×1.3）而不是 300');
const plainPotion = V.shopModel({ s: { gold: 999, floor: 4, flags: {} }, stock: STOCK, fx: mkFx({ potionHeal: (n) => n }) });
ok(plainPotion.rows.find((r) => r.id === 'potion').tip === '回复 300 生命', '没有环时照旧报原值');
// 攻/防的增量取货品自身数值，不写死 +2（价目表改了这里不会悄悄说谎）
const bigAtk = V.shopModel({
  s: { gold: 999, floor: 4, flags: {} },
  stock: [{ id: 'atk', name: '力量训练', atk: 5, price: 10 }, { id: 'def', name: '护甲强化', def: 3, price: 10 }], fx: mkFx(),
});
ok(bigAtk.rows[0].tip === '攻击 +5' && bigAtk.rows[1].tip === '防御 +3 · 每回合少挨 3', '攻/防文案取货品自身数值（防要报「每回合少挨 N」，N 同样取货品自身）');
ok(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'main.js'), 'utf8').indexOf('potionHeal') >= 0, 'main.js 必须把 potionHeal 注入模型（否则环加成又回到写死的老路）');
ok(/atkCut: \(\) => Engine\.atkCutHere\(\)/.test(mainSrc), 'main.js 把 atkCutHere 注入模型（秤上那个数的唯一来源）');

// 力量训练那行现在给数（2026-12-14 11:0x）：同一张货架上「攻」与「防」必须同一种量。
// 防那行是恒真的规则（每回合少挨 1）；攻那行只能是**本层合计**——加攻只在跨过回合阈值时省血，
// 一层里常常为零，写「每回合少挨 N」是假话。三档都要钉：有数 / 本层不减伤 / 无活怪（一字不加）。
{
  const ONE = [{ id: 'atk', name: '力量训练', atk: 1, price: 14 }];
  const tipOf = (cut) => V.shopModel({ s: { gold: 999, floor: 4, flags: {} }, stock: ONE, fx: mkFx({ atkCut: () => cut }) })
    .rows.find((r) => r.id === 'atk').tip;
  ok(tipOf(12) === '攻击 +1 · 本层少挨 12', '有得省时写「本层少挨 N」（N 来自 fx.atkCut，不手抄）');
  ok(tipOf(0) === '攻击 +1 · 本层不减伤', '零省血写「本层不减伤」，与图鉴同一句');
  ok(tipOf(0).indexOf('少挨 0') < 0, '零不许写成「少挨 0」（那一行会被读成数值坏了）');
  ok(tipOf(null) === '攻击 +1', '这一层没有活怪时一个字不加（不推销一件用不上的货）');
  // fx 没给 atkCut 的老调用方（工具/旧测试）不许炸：尾巴退化成空串
  ok(V.shopModel({ s: { gold: 999, floor: 4, flags: {} }, stock: ONE, fx: mkFx() }).rows[0].tip === '攻击 +1',
    '调用方没注入 atkCut 时退化成「攻击 +1」（不抛错、不打印 undefined）');
}

// 秤上那个数必须**真的**等于本层逐只 margin 之和（跨模块契约，不是字符串存在性）：
// 一层七八只怪里只有跨过回合阈值的那几只省得下血，这个合计是玩家在摊前要做的唯一那步加法。
{
  const _v3 = require('vm');
  const _st3 = {};
  const _sb3 = {
    window: null, console, Math, Date, JSON, isFinite, parseInt, parseFloat, Object, Array, Number, String, RegExp,
    localStorage: { getItem: (k) => (k in _st3 ? _st3[k] : null), setItem: (k, v) => { _st3[k] = String(v); }, removeItem: (k) => { delete _st3[k]; } },
  };
  _sb3.window = _sb3;
  _v3.createContext(_sb3);
  ['data.js', 'story.js', 'engine.js'].forEach((f) => {
    _v3.runInContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', f), 'utf8'), _sb3, { filename: f });
  });
  const _E3 = _sb3.window.Engine;
  const _D3 = _sb3.window.GAME_DATA;
  _E3.newGame(null, { tower: 'rust' });
  const s3 = _E3.state();
  const sumAt = (fi) => {
    const m = s3.maps[fi] || [];
    let cells = 0, cut = 0;
    for (let y = 0; y < m.length; y++) {
      for (let x = 0; x < m[y].length; x++) {
        const ch = m[y][x];
        if (!_D3.monsters[ch] || _D3.monsters[ch].ghost) continue;
        cells += 1;
        const mg = _E3.margin(ch);
        if (mg && mg.atk > 0) cut += mg.atk;
      }
    }
    return { cells, cut };
  };
  const first = sumAt(0);
  ok(first.cells === _E3.floorMonsterCount() && first.cells > 0, `第 1 层怪格 ${first.cells} = floorMonsterCount（幽灵 NPC 不计）`);
  ok(_E3.atkCutHere() === first.cut && first.cut > 0,
    `第 1 层的 atkCutHere = 逐只 margin 之和 ${first.cut}（第一台秤必须给得出一个数——「钱 → 数值」的第一课）`);
  // 清场后必须回到 null：这时「本层少挨 0」是废话，摊上只该写「攻 +1」
  const live = [];
  for (let y = 0; y < s3.maps[0].length; y++) {
    for (let x = 0; x < s3.maps[0][y].length; x++) if (_D3.monsters[s3.maps[0][y][x]]) live.push([x, y]);
  }
  live.forEach(([x, y]) => { s3.maps[0][y][x] = '.'; });
  ok(_E3.atkCutHere() === null && _E3.floorMonsterCount() === 0, '把第 1 层清空后 atkCutHere 返回 null（不是 0）');
  // 逐层形状：任何一层都不许返回负数（margin 的 .atk 已是「少挨」，累加只会更大）
  let neg = 0;
  for (let fi = 0; fi < s3.maps.length; fi++) {
    s3.floor = fi;
    const v = _E3.atkCutHere();
    if (v != null && v < 0) neg += 1;
  }
  ok(neg === 0, '46 层逐层扫，atkCutHere 没有负数');
  s3.floor = 0;
}
// 2026-12-02：卡血台词报总价，但总价不许在界面里手算——story 只留占位、main 走 Engine.trainCost
ok(/\{defCost\}/.test(readSrc('js/story.js')) && /Engine\.trainCost\('def'/.test(mainSrc),
  '「防御加 N 点≈多少金」必须现算（story 用 {defCost}、main 走 Engine.trainCost，别手抄 price+step）');
// 差额行常驻：按「买不买得起」出现/消失会让行高在玩家按下购买的那一瞬改变（目标从手指下挪走）
// 2026-12-13：货架改成「建行时就摆一个空的 si-gap 节点，patchShopRow 无条件把 '还差 N'/空串写进去」
// （原来是模板里 `${r.gap ? …}` 条件渲染）——常驻的保证从「插值表达式」挪到了「节点的有无」，
// 所以断言跟着读数：DOM 里恒有这个节点 + 每行都写 + css 有 min-height。
ok(/<small class="si-gap"><\/small>/.test(mainSrc) && /sig\.gap !== gapTxt/.test(mainSrc)
  && /\.si-price \.si-gap \{[^}]*min-height/.test(cssSrc),
  '「还差 N」必须常驻占位（DOM 恒有 si-gap 节点 + 无条件写入 + css 给 min-height），不许按需出现在价格列里');

// 源码契约：这一层的存在意义就是「纯」——出现 DOM / 引擎 / 时钟 / 随机就把边界又揉回去了
const banned = ['document', 'localStorage', 'innerHTML', 'addEventListener', 'Math.random', 'Date.now', 'Renderer', 'Engine'];
const hit = banned.filter((w) => viewSrc.indexOf(w) >= 0);
ok(hit.length === 0, `view.js 必须与 DOM/引擎/时钟无关（命中：${hit.join(',') || '无'}）`);
ok(mainSrc.indexOf("const SHOP_CORE = [") < 0 && mainSrc.indexOf('const VOW_TABS = [[') < 0, '货架折叠常量与档位表只在 view.js 定义一处');

// ---------- 朋友名录：上限 12 与「挤掉谁」（2026-11-18 社交轮） ----------
// 旧实现是 `list.push(...)` 之后 `slice(0, 12)`：新收下的那条永远排在末尾 ⇒ 满 12 条时被切掉的
// 正是**刚收下的这一条**，而提示条已经说过「收下了挑战·朋友」。玩家看到的症状是「说收下了，榜上没有」；
// 而 PROGRESS 里写的口径是「挤掉最老那条」。上限与挤法现在只在 view.js 一处。
const rivalN = (n) => Array.from({ length: n }, (_, i) => ({ code: `c${i + 1}` }));
ok(V.RIVAL_CAP === 12, `名录上限只有一处定义（实测 ${V.RIVAL_CAP}）`);
const fullCap = V.capRivals(rivalN(13));
ok(fullCap.length === 12 && fullCap[0].code === 'c2' && fullCap[11].code === 'c13',
  `满员后再收一位：挤掉最早那条、新收下的留下（实测首 ${fullCap[0].code} / 末 ${fullCap[11].code}）`);
ok(V.capRivals(rivalN(3)).length === 3 && V.capRivals([]).length === 0 && V.capRivals(null).length === 0,
  '不满上限原样保留；空值与空名单不炸');
ok(V.capRivals(rivalN(4), 2).map((x) => x.code).join(',') === 'c3,c4', '上限可注入（同一份逻辑给测试与将来的名单复用）');
const capInput = rivalN(13);
V.capRivals(capInput);
ok(capInput.length === 13, '不修改入参（调用方还要拿它跟结果比长度，判「有没有挤掉人」）');

// ---------- 一位好友换一次成绩，就在榜上多占一行（2026-11-24 加练·社交） ----------
// 微信好友榜每次回的是「这位好友的最新成绩」，同一个人换一次成绩就换一个 code（`wx:名字:层:时`），
// 而名录与榜单原先只按 code 去重。于是：一位好友连爬三天 = 榜上三行同名，十行榜只装得下三个人。
// 11-18 那轮把「同一个人只占一行」写进了榜单，但只对自己（mine）成立，好友那半截漏了——注释在说谎。
const repeatRuns = [
  { code: 'wx:阿岩:9:600', name: '阿岩', rival: true, floor: 9, time: 600, steps: 300 },
  { code: 'wx:阿岩:7:700', name: '阿岩', rival: true, floor: 7, time: 700, steps: 320 },
  { code: 'wx:阿岩:5:800', name: '阿岩', rival: true, floor: 5, time: 800, steps: 340 },
];
const onePerson = V.boardModel({ mine: [], rivals: repeatRuns, shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS });
ok(onePerson.rows.length === 1 && onePerson.rows[0].floor === 9 && onePerson.total === 1,
  '同一位好友的三次成绩在榜上只占一行，且留的是最好那局');
const pastedTwo = V.boardModel({
  mine: [], shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS,
  rivals: [
    { code: 'TM5.aa', name: '挑战·朋友', rival: true, floor: 8, time: 400 },
    { code: 'TM5.bb', name: '挑战·朋友', rival: true, floor: 6, time: 500 },
  ],
});
ok(pastedTwo.rows.length === 2, '两个不同的贴码朋友（都退回「挑战·朋友」）不被折成一行');
// v6 落款之后：同一位朋友换一局换了 code，但名字还在 ⇒ 榜上一行、名录一个位
const sameFriendNamed = V.boardModel({
  mine: [], shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS,
  rivals: [
    { code: 'TM6.aa', name: '林小满', rival: true, floor: 8, time: 400 },
    { code: 'TM6.bb', name: '林小满', rival: true, floor: 11, time: 500 },
    { code: 'TM6.cc', name: '阿杳', rival: true, floor: 6, time: 300 },
  ],
});
ok(sameFriendNamed.rows.length === 2 && sameFriendNamed.rows[0].floor === 11,
  '带落款的朋友换一局仍是一行，且留最好那局（旧口径是每人每局占一行）');
const noId = V.boardModel({
  mine: [], shadows: [], filter: 'all', todayKey: '2026-11-16', vows: VOWS,
  rivals: [{ floor: 4, time: 100 }, { floor: 3, time: 100 }],
});
ok(noId.rows.length === 2, '既没名字也没码的行不折叠（判断不了是不是同一个人）');
const cappedRepeat = V.capRivals(repeatRuns.concat([{ code: 'TM5.仅此一码', rival: true, floor: 6 }]));
ok(cappedRepeat.length === 2 && cappedRepeat[0].floor === 5,
  `名录里同一位好友只占一个位（12 个位置留给 12 个人），且留最新那条（实测 ${cappedRepeat.map((x) => x.floor).join(',')}）`);
ok(V.personKey({ mine: true }) === '#me' && V.personKey(null) === '', '身份键：自己是固定键，空记录不参与折叠');
ok(V.personKey({ name: '阿岩', code: 'wx:阿岩:5:1' }) === V.personKey({ name: '阿岩', code: 'wx:阿岩:9:2' }),
  '身份键认名字不认码（好友换成绩，人还是那个人）');
ok(V.personKey({ name: '挑战·朋友', code: 'TM5.x' }) !== V.personKey({ name: '挑战·朋友', code: 'TM5.y' }),
  '贴码行没有名字，按码区分（两个朋友不许被折成一个）');
// 2026-12-02 05:4x 加练社交：同一位朋友换一码重贴 —— 名录只留「他最新一条」，更深的旧成绩被顶掉。
// 顶掉可以（与微信好友榜同口径），但不许静默：`replacedBy` 翻出被顶掉的那条，回执据此说一句。
const oldFriend = { code: 'TM6.aa', name: '林小满', rival: true, floor: 9, time: 400 };
ok(V.replacedBy([oldFriend], { code: 'TM6.bb', name: '林小满', floor: 5 }) === oldFriend,
  '同一位朋友换了码：认得出「他上次留下的那一条」（回执靠它说真话）');
ok(V.replacedBy([{ code: 'TM6.cc', name: '阿杳', floor: 6 }], { code: 'TM6.bb', name: '林小满', floor: 5 }) === null,
  '换了人就不算替换（不许把别人的成绩说成他的旧成绩）');
ok(V.replacedBy([], { code: 'TM6.bb', name: '林小满', floor: 5 }) === null
  && V.replacedBy(null, { floor: 3 }) === null,
  '空名录 / 没有身份键的行：判不出替换关系就不说（宁可不提）');
const twiceSame = [{ code: 'TM6.aa', name: '林小满', floor: 7 }, { code: 'TM6.bb', name: '林小满', floor: 9 }];
ok(V.replacedBy(twiceSame, { code: 'TM6.zz', name: '林小满', floor: 5 }) === twiceSame[1],
  '同一个人有多条残留时取**最深**那条（榜上他那行画的是最好那局，会变浅的正是那个数）');
const stubLabel = (n) => `第 ${n} 层`;
const noteShallow = V.replacedNote(oldFriend, { floor: 5 }, stubLabel);
ok(/第 9 层/.test(noteShallow) && /按最新/.test(noteShallow),
  `更浅的新成绩要点名被顶掉的那条（实测「${noteShallow}」）`);
ok(V.replacedNote(oldFriend, { floor: 9 }, stubLabel) === ''
  && V.replacedNote({ floor: 3 }, { floor: 7 }, stubLabel) === ''
  && V.replacedNote(null, { floor: 5 }, stubLabel) === '',
  '一样深 / 他自己反而更深 / 头一回收下：都不解释（没变浅就没有要解释的事）');
// 契约要查「代码里还有没有这个写法」，而解释这段历史的注释本身会提到旧写法——先把注释剥掉再 grep，
// 否则注释写得越清楚，闸门越红（[^:] 那个守卫是为了别把 https:// 当行注释）。
const stripComments = (s) => String(s)
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
ok(stripComments(mainSrc).indexOf('slice(0, 12)') < 0 && mainSrc.indexOf('View.capRivals') >= 0,
  '名录写盘必须过 View.capRivals（旧的 slice(0, 12) 切掉的是刚收下的那条，注释里提到不算）');
const wxSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'wxwire.js'), 'utf8');
const wxClean = stripComments(wxSrc);
ok(wxClean.indexOf('B.submit') >= 0 && wxClean.indexOf('B.request') >= 0 && wxClean.indexOf('localStorage') < 0,
  'wxwire 只有「上报 + 请子域画榜」两个出口，不写本地存储（好友行进名录会缺 fs/w ⇒ 层号被改写 + 打「旧版」）');
ok(wxClean.indexOf('towermates_rivals') < 0 && wxClean.indexOf('capRivals') < 0,
  '好友行不进名录：真机子域不回传行，好友榜唯一出口是 sharedCanvas（理由见 wxwire 尾注）');
ok(mainSrc.indexOf('if (!saved.ok)') >= 0 && mainSrc.indexOf('if (!kept.ok)') >= 0,
  '两条入口（贴码 / 落地收下）在存储失败时改口，不许说「进榜了」');
// 收码那句「谁更远」只有一处定义（view.js 的 rivalVerdict），一条渲染出口（main.js 的 rivalHint），
// 而它必须**每次开榜重算**：判定比的是「你此刻的成绩」，收码时算一次就冻住，玩家爬得更高后那行会当场说错
//（2026-11-26 01:2x 加练·社交修的就是这个——旧写法两条入口各写一次 textContent）。
const mainCode = stripComments(mainSrc);
// 触屏补 hover：榜的层/结局/余裕三格的话只写在 `title` 上，桌面悬停才读得到（2026-12-02 19:5x）。
// 做法是**一处委托**`tapTip(root)`，不是给每个格子各挂一个 listener：逐格挂法会在每次
// `openBoard` 重写 `innerHTML` 时叠一层监听（点一下念两遍、三遍），而且同一份逻辑抄五遍改一处漂四处。
{
  // 一律在 `stripComments` 之后判：注释里写着同一句（本轮我就把 `tapTip(...)` 写进了注释解释改法），
  // 拿裸源码判会在「把调用注释掉」时照样绿——那是量具替假话站岗的第三种形态。
  // 注：这里用上面剥好注释的 `mainCode`
  ok((mainCode.match(/function tapTip\(/g) || []).length === 1,
    'tapTip 只定义一处（逐格挂 listener 会让重开榜时监听器叠层）');
  ok(/root\.dataset\.tapTip === '1'/.test(mainCode),
    'tapTip 幂等：同一个容器重复调用只绑一次（buildFloorDots 每换一座塔都会重写一次）');
  ok(mainCode.indexOf("tapTip($('boardList'))") >= 0,
    '榜列表挂上 tapTip（三格只有 title，没有它触屏永远读不到）');
  // 顶栏那排层点**刻意不接**：一个 8px 的点当按钮，违反本项目自己的「触控目标尺寸」口径
  // （`tap-check` 量的是射线命中区），而它要说的那点信息（塔名 + 塔内层号）HUD 里已经写着。
  // 宁可不做，也别在 HUD 上加一个隐形按钮。
  ok(mainCode.indexOf('tapTip(el.floorDots)') < 0,
    '顶栏层点不接 tapTip（8px 当可点区，且 HUD 已写着同一个信息）');
  // 结局格与余裕格的解释必须**按行生成**：这两句此前是一句通用话挂给所有行，
  // 于是写着「铁与霜」的行解释的却是「未竟」；余裕格显示字母 A、标题却说「剩下多少血」。
  ok(mainCode.indexOf('title="「未竟」＝这局没打完') < 0,
    '结局格不许再挂那句通用文案（写「铁与霜」的行会被解释成「未竟」）');
  ok(/boardEndTip = \(r\) => \(r\.endCode/.test(mainCode) && mainCode.indexOf('boardEndTip(r)') >= 0,
    '结局格的解释按 `r.endCode` 分叉，且模板真的用了它');
  // 分叉判据必须用**代号**：`ended` 只在真结局时为真（它是金色那一行的样式判据），
  // 拿它判「有没有走到结局」会把「铁与霜」读成「这局没打完」——正是这一格的历史错误。
  ok(!/boardEndTip = \(r\) => \(r\.ended/.test(mainCode),
    '结局格不许拿 `r.ended` 判有没有走到结局（铁与霜那一行的 ended 是假）');
  {
    const mkRow = (extra) => V.boardModel(Object.assign({
      mine: [{ floor: 46, steps: 1, time: 60, vow: 'none' }], rivals: [], shadows: [],
      filter: 'all', todayKey: '2026-12-02', vows: {}, topFloor: 46,
    }, extra)).rows[0];
    const plain = mkRow({ mine: [{ floor: 46, ending: 'plain', margin: 'A', steps: 1, time: 60, vow: 'none' }] });
    const tru = mkRow({ mine: [{ floor: 46, ending: 'true', margin: 'S', steps: 1, time: 60, vow: 'none' }] });
    const dead = mkRow({ mine: [{ floor: 30, steps: 1, time: 60, vow: 'none' }] });
    ok(plain.endCode === 'plain' && tru.endCode === 'true' && dead.endCode === '',
      '榜单行交出结局三态代号（plain / true / 空），展示层不必比中文名');
    ok(plain.ended === false && tru.ended === true,
      '`ended` 仍只标真结局（金色那一行）⇒ 它不能当作「有没有走到结局」');
  }
  ok(mainCode.indexOf('boardMarginTip(r.margin)') >= 0
    && /boardMarginTip = \(g\) => `决战余裕 \$\{g\}/.test(mainCode),
    '余裕格的解释带上这一行的档位字母（格子里是 A，就别只说「剩下多少血」）');
  // 提示条最多三行（`-webkit-line-clamp:3`），而这句话是玩家自己点出来的——被截在三行等于让他猜后半句。
  // 上限 44 字：320 屏 262px 内宽下一行约 18 字 ⇒ 三行封顶，正好压在 clamp 上，不再是「读半句」。
  {
    const mtpl = (mainCode.match(/boardMarginTip = \(g\) => `([^`]*)`/) || [])[1] || '';
    const flat = mtpl.replace(/\$\{g\}/g, 'A');
    ok(flat.length > 0 && flat.length <= 44, `余裕那句压在三行内（实测 ${flat.length} 字 / 上限 44）`);
  }
  // 可点的单位必须是**整行**，不是格子：`.bd-end/.bd-floor` 只有 16px 高，短边 30 与长边 88 两条都不占
  // （`tap-check.html` 量的正是这个——第一版把 cursor 加在格子上，闸门当场 98/100 判红）。
  ok(/closest\('\[data-tip\]'\)/.test(mainCode) && /getAttribute\(.data-tip.\)/.test(mainCode),
    'tapTip 优先取整行的 `data-tip`（格子只有 16px 高，点不准）');
  ok(mainCode.indexOf('data-tip="${boardRowTip(r)}"') >= 0
    && /boardRowTip = \(r\) =>/.test(mainCode) && /boardRowTip[\s\S]{0,400}D\.floorLabel\(r\.floor\)/.test(mainCode),
    '榜单行带着自己那句读法（层号换算 + 余裕是什么），数字按行现算');
  ok(/vowName \? ` · 誓约「\$\{r\.vowName\}」` : ''/.test(mainCode)
    && /bd-vowtag" title="\$\{r\.vowName \? `誓约「\$\{r\.vowName\}」` : ''\}"/.test(mainCode),
    '誓约徽记的全称进两句：整行 data-tip（触屏点开读）+ 徽记 title（桌面悬停）');
  ok(/\.bd-row \{ cursor: pointer; \}/.test(cssSrc) && !/\.bd-end, \.bd-floor, \.bd-margin \{ cursor/.test(cssSrc),
    'cursor 挂在整行上，不许挂在三格里（挂格上等于宣称 16px 高的东西可以点）');
  // 榜行模板里不许出现监听器：它每次重写都会跑一遍，挂在这里的 listener 必然叠层。
  const rowTpl = (mainSrc.match(/const boardRowHtml = \(r\) => `[\s\S]{0,1200}?`;\r?\n/) || [''])[0];
  ok(rowTpl.length > 100 && rowTpl.indexOf('addEventListener') < 0,
    '榜单行的模板里没有 addEventListener（模板每次重写都执行一次）');
}
ok(!/爬得比他更高|爬得比他深/.test(mainCode), 'main.js 不许再写死「爬得比他更高」（注释里提到不算）');
// 2026-12-02 05:4x 加练社交：收码回执对「同一位朋友换码重贴」说实话。
// 三件必须同时成立，少一件就回到「榜上那行静默变浅、回执一个字不提」：
// ①查重认人（personKey）不只认码；②更浅的新成绩要点名被顶掉的那条；③「挤掉最早那条」只许说自己以外的人。
ok(mainSrc.indexOf('View.replacedBy(') >= 0 && !/loadRivals\(\)\.some\(/.test(mainCode),
  '收码查重必须认「人」（View.replacedBy），不许只比 code —— 换一局就换一个码，只比码永远说「进榜」');
ok(mainSrc.indexOf('View.replacedNote(o.prev, rec, D.floorLabel)') >= 0,
  '榜面板那行必须真的挂上「上次那条更深」这句话（view.js 造好句子，渲染层只用它）');
ok(mainSrc.indexOf('const dup = !!saved.prev;') >= 0,
  '贴码那句「已更新 / 进榜」要按「这个人之前有没有成绩」分，不许只比 code');
ok(/const evicted = list\.some\(\(x\) => !kept\.has\(x\)/.test(mainCode),
  '「挤掉最早那条」只许说自己以外的人（同一个人换码被折叠不算挤人，那是假回执）');

// 2026-12-01 自检（错误处理面 · 设置档）：v1（`towermates_cfg`，只用于迁移）与 v2（现行）原先挤在
// 同一个 try 且 v1 先解析——v1 是坏 JSON 就会抛在 v2 之前，现行设置完好也被无视，data 停在默认，
// 紧接着初始化那句 `save(true)` 把**默认值写回 v2**：音效/音乐/速度一次全回出厂，零提示。
// 与 05:5x 修的成就档是同一族（「读失败静默 + 下一笔写回覆盖面」），一并钉住。
{
  const iV2 = mainCode.indexOf("JSON.parse(localStorage.getItem('towermates_cfg_v2')");
  const iV1 = mainCode.indexOf("JSON.parse(localStorage.getItem('towermates_cfg')");
  ok(iV2 > 0 && (iV1 < 0 || iV2 < iV1),
    '设置档：v2 必须先于 v1 解析（v1 是只读来迁移的历史键，坏了不许连累现行设置）');
  ok(/towermates_cfg_v2_bad/.test(mainCode), '设置档坏 JSON：原串必须先备份到 <KEY>_bad');
  ok(/if \(!cfgBad\) save\(true\)/.test(mainCode),
    '设置档坏 JSON：初始化那一次不许自动落盘（否则默认值当场覆盖掉读不出来的原档）');
  ok(/else if \(!cur\)/.test(mainCode), 'v1 只在「没有 v2」时才读（有 v2 就不该碰历史键）');
  ok(/loadFail\(\) \{ return cfgBad; \}/.test(mainCode) && /cfgBrokenHint/.test(mainCode),
    '设置档坏 JSON：失败原因必须导出，首页补一行灰字（不能只写进 console）');
}
ok(/function rivalHint\(/.test(mainCode) && (mainCode.match(/View\.rivalVerdict\(/g) || []).length === 1,
  '判定句只在 rivalHint 里取一次，别处不许自造一份「谁更远」');
// 同层那一支必须读结局（2026-12-02 23:5x）：只比 floor 会把「死在塔顶那一战」与「真通关」说成同一句
// 「和你一样深」。契约钉在**函数体内部**——把判据换回裸 floor 时这里立刻红。
{
  const viewCode = stripComments(viewSrc);
  const iFn = viewCode.indexOf('function rivalVerdict(');
  const fnBody = iFn >= 0 ? viewCode.slice(iFn, iFn + 1400) : '';
  ok(fnBody.indexOf('rec.ending') >= 0 && /没走到结局/.test(fnBody),
    'rivalVerdict 的同层支必须读 `rec.ending`（v7 起码带三态结局），否则塔顶死被说成通关');
}
// 层号说法收口（2026-12-02 01:xx）：榜/挑战一侧的数字是总进度号，**不许裸着上屏**——
// 整句一律走 D.floorLabel（塔名 + 塔内层号），榜单窄列只留数、靠 title 交代。
ok(/D\.floorLabel\(rec\.floor\)/.test(mainCode) && !/第 \$\{rec\.floor\} 层/.test(mainCode),
  '收码那句「进榜：第 N 层」必须换成人话（否则与 HUD「第 4 层 · 无名塔」像两局）');
ok(!/第 \$\{rrec\.floor\} 层/.test(mainCode) && (mainCode.match(/D\.floorLabel\(rrec\.floor\)/g) || []).length === 4,
  '落地提示条四支（首局/非首局 × 挤人/不挤人）全部走 floorLabel');
ok(/class="bd-floor"[^>]*title="\$\{r\.floor > 0 \? `四塔合计第 \$\{r\.floor\} 层（\$\{D\.floorLabel\(r\.floor\)\}）/.test(mainCode),
  '榜单「层」列窄到放不下塔名，必须靠 title 交代「这是四塔合计、塔内第几层」');
ok(/function refreshBoardHint\(/.test(mainCode) && (mainCode.match(/rivalHint\(/g) || []).length === 2,
  '判定句只在 refreshBoardHint 一处生成（两条入口只记「收到了哪一局」）');
ok(/function openBoard\([\s\S]{0,6000}?refreshBoardHint\(\)/.test(mainCode),
  '每次开榜都按当前最好成绩重算那行（否则玩家超过他之后还是旧读数）');
ok((mainCode.match(/\$\('boardHint'\)/g) || []).length === 1 && (mainCode.match(/lastRival = \{/g) || []).length === 2,
  '两条入口（贴码 / 落地）都不许把判定句钉在收码那一刻（只有 refreshBoardHint 碰那行）');
ok(/function refreshBoardHint\([\s\S]{0,600}?mine: loadBoard\(\)/.test(mainCode),
  '重算用的必须是当前成绩（loadBoard），不是收码时的快照');
// 顶部提示条 #warnPill 是 nowrap + 92vw + ellipsis：实测 45 字 = 431px，430 屏可用 364px、320 屏只有 262px。
// 所以判定句与「名录满」这类尾巴只能落在榜面板那行（会换行），提示条只报「层 + 用时」。
// v6 起落款是变量（「收下了 + 一个插值」），认形态不认死字面量——写死字面量就等于禁止带上人名
const landWarn = mainCode.match(/`收下了\$\{[^`]*`/g) || [];
ok(landWarn.length === 2 && landWarn.every((s) => !/今天这座|比他高|去追|rivalVerdict|sameDay/.test(s)),
  '落地提示条只报层/用时/挤人（判定与今日标归面板那行，提示条放不下会被省略号吃掉）');
ok(landWarn.some((s) => /挤掉最早那条/.test(s)), '挤掉名录里别人时提示条当面说清');
// 字数上限：00:5x 之前 #warnPill 是 nowrap + ellipsis（26 字 = 227px 是那时的实测上限）；
// 之后放开成 max-content + 三行 clamp，人均落款 ≤8 字，最坏一句 28 字仍在三行内 ⇒ 上限放到 34。
ok(landWarn.length === 2 && landWarn.every((s) => s.replace(/\$\{[^}]*\}/g, '12').length <= 34),
  `落地提示条 ≤34 字（三行 clamp；实得 ${landWarn.map((s) => s.replace(/\$\{[^}]*\}/g, '12').length).join('/')} 字）`);
// 首局落地是「别人把链接发给你」这条漏斗的唯一落点（2026-11-27 19:xx 加练 社交）：
// 塔友榜第 2 局起才露脸，所以这一刻除了这条提示，玩家拿不到任何关于「挑战」的信息。
// 旧句一律说「收下了挑战·朋友：第 N 层 · 用时 X」——一个此刻还不存在的名词（榜上那个名字）
// 加一组没有比较对象的数字（层 / 用时，他连塔都没进过），而他的眼睛正在开场三行上。
// 契约：① 首局那支必须自己给落点（打完这局就能比）；② 不许用它此刻读不懂的榜上术语；
// ③ 停留要比默认长（默认 readMs 对 20 字是 3200ms，2026-11-28 06:5x 前的两档口径同样如此）；④ 首局不许顺手把榜打开（首屏 ≤1 个可点项）。
{
  const fb = /if \(firstRunLanding\) \{([\s\S]*?)\} else warn\(/.exec(mainCode);
  const body = fb ? fb[1] : '';
  const lits = (body.match(/`[^`]*`/g) || []).map((s) => s.slice(1, -1));
  ok(!!body && lits.length === 2, `首局落地有自己的一句（现 ${lits.length} 条，应为 2：挤人 / 不挤人）`);
  const plain = lits.filter((s) => !/挤掉最早那条/.test(s));
  ok(plain.length === 1 && /打完这局/.test(plain[0] || ''),
    `首局那句必须给出落点（现：${plain[0] || '缺'}）`);
  ok(lits.every((s) => !/挑战·朋友/.test(s)),
    '首局那两句都不许用「挑战·朋友」（榜还没露脸，这个词对他是凭空的名词）');
  ok(/挤掉最早那条/.test(body), '首局也不许把「挤掉别人」吞掉（名录满与首局无关）');
  // 停留时长后面允许跟语气参数（`warn(msg, 3600, 'info')`）——语气是 2026-11-28 加的一参，
  // 这里认的是「第三位那个数」，不是「最后一个实参」。
  ok(/,\s*3[0-9]{3}(?:\s*,\s*'info')?\s*\)/.test(body),
    '首局那句的停留 ≥3000ms（默认 readMs 对 20 字是 3200ms，要留出「比默认更长」的余量）');
  const longLit = lits.map((s) => s.replace(/\$\{[^}]*\}/g, '12')).sort((a, b) => b.length - a.length)[0] || '';
  ok(!!longLit && longLit.length <= 26, `首局那两句同样 ≤26 字（320 屏 262px 上限；最长 ${longLit.length} 字：${longLit}）`);
  ok(/if \(!firstRunLanding\) openBoard\(\)/.test(mainCode),
    '首局不替玩家开榜（首屏只留 1 个可点项）');
}

const pasteWarn = mainCode.match(/warn\(dup \?[^\n]*?\);/g) || [];
ok(pasteWarn.length === 1 && !/名录满|evictTag/.test(pasteWarn[0]), '贴码提示条同样不带长尾（名录满那句在面板里说）');

// ---------- 漏斗缓冲：只许写「关键节点」（2026-11-24 自检） ----------
// 缓冲 200 条、write 时 slice(-200)，而漏斗页的跨局读数（加载→开局 / 首局→二局 / 逐层到达）
// 全靠 run_start·first_fight·floor_reach·run_end 这几行串起来。11-24 给战前面板顺手加了
// 一条逐场事件，全清一局 52 场里约 40 场会触发 ⇒ 四五局就把历史从头挤空，而它没有任何读者。
// 这条闸门把「高频事件混进漏斗」钉死：名单之外的 push 一出现就红。
// 2026-12-01 加 `render_degrade`：渲染降级（安全帧/兜底/单格坏）在手机上是隐形的，
// 只有漏斗能事后看出「这一版到底在哪儿降过级」。它不是逐场事件——main 里同一 kind+stage
// 10 秒最多一条，且只在真出事时触发，正常一局是 0 条。
// 2026-12-13 加 `ev_pick` / `altar_pick`：新事件与新遗物上线后，唯一能回答「有人遇到吗、选了哪边」
// 的读数。频次与 `floor_reach` 同量级（一局 3–6 次路遇 + 0–2 次祭坛），不是逐场事件（全清一局 50+ 场）。
const FUNNEL_EVENTS = ['run_start', 'run_end', 'first_fight', 'floor_reach', 'page_hide', 'vow_open', 'tab_split', 'err', 'render_degrade', 'ev_pick', 'altar_pick'];
const funnelPushes = (stripComments(mainSrc).match(/Funnel\.push\('([a-z_]+)'/g) || [])
  .map((x) => x.replace(/.*'([a-z_]+)'/, '$1'));
ok(funnelPushes.length >= 6, '漏斗写点解析得到（源码写法变了要回来改这条闸门）');
ok(funnelPushes.every((n) => FUNNEL_EVENTS.indexOf(n) >= 0),
  '漏斗只写关键节点（逐场事件会把 200 条缓冲从头挤空）：' + funnelPushes.filter((n) => FUNNEL_EVENTS.indexOf(n) < 0).join(','));
ok(funnelPushes.indexOf('prep_open') < 0, '战前面板不逐场写漏斗（打法次数已由 run_end.dec 汇总）');

// ---------- 内容点埋点：路遇 / 祭坛「有人遇到吗、选了哪边」（2026-12-13 工程健康轮·可观测性） ----------
// 12-13 起连续上了新事件与新怪物，而漏斗只有宏观节点 ⇒ 上线后没人能回答「这条内容被碰到过吗」。
// 三条判据：①写点在结算分支之后（写在前面的「付不起被拒」也会被算成一次选择，读数偏乐观）；
// ②id 要在 curEvent 清空前取（清空后记的就是 undefined）；③面板分母取全池（取「出现过的 id」永远 100%）。
{
  const evFn = /function chooseEvent\(idx\)[\s\S]*?\n  \}/.exec(stripComments(mainSrc));
  const evSeg = evFn ? evFn[0] : '';
  ok(evSeg.length > 200 && /res\.type !== 'event'/.test(evSeg), '找得到 chooseEvent 的结算分支');
  ok(evSeg.indexOf("Funnel.push('ev_pick'") > evSeg.indexOf("res.type !== 'event'"),
    'ev_pick 只记结算成功的路遇（记在拒绝分支前＝「付不起」也算选过）');
  ok(/Funnel\.push\('ev_pick',\s*\{[^}]*id:\s*evId/.test(evSeg) && /i:\s*idx/.test(evSeg),
    'ev_pick 带事件 id 与选项序号（id 必须在 curEvent 清空前取）');
  const altFn = /function chooseAltar\(id\)[\s\S]*?\n  \}/.exec(stripComments(mainSrc));
  const altSeg = altFn ? altFn[0] : '';
  ok(altSeg.length > 200 && /res\.type !== 'relic'/.test(altSeg), '找得到 chooseAltar 的结算分支');
  ok(altSeg.indexOf("Funnel.push('altar_pick'") > altSeg.indexOf("res.type !== 'relic'"),
    'altar_pick 只记真拿到的那一件（叠满/点名的拒绝分支不许记）');
  const fvFn = /function showFunnelView[\s\S]*?\n  \}/.exec(stripComments(mainSrc));
  const fvSeg = fvFn ? fvFn[0] : '';
  ok(fvSeg.length > 800 && /ev === 'ev_pick'/.test(fvSeg) && /ev === 'altar_pick'/.test(fvSeg),
    '漏斗页真的读了这两类记录（只写不读＝白记）');
  ok(/D\.events\.length/.test(fvSeg) && /D\.altarPool\.length/.test(fvSeg),
    '覆盖率分母取全池（取「出现过的 id」会永远 100%）');
}

// ---------- 战前面板装配必须有兜底（2026-11-24 自检：battleBusy 死角） ----------
// battleBusy 在开面板前置真、在选完之后才放开；中间这段（画怪、拼卡、挂监听）此前没有 catch。
// 抛错就会冒到 clickMove 外面而锁永远是 true ⇒ 整局走不动点不动，只能刷新。
const prepTry = /try\s*\{\s*openPrep\(/.test(stripComments(mainSrc));
const prepCatch = /catch\s*\(e\)\s*\{[^}]*battleBusy = false/.test(stripComments(mainSrc));
ok(prepTry && prepCatch, 'openPrep 装配段有 catch，且 catch 里一定先把 battleBusy 解开');

// 战前面板 → 战斗层的交接（2026-11-24 加练美术焦点C）：两块都是暗场，中间不许闪一帧亮棋盘。
// 面板收起是瞬时的，战斗层若还走通用 0.18s 淡入，会先露一帧棋盘再压暗（实测交接后 30ms 遮幕 opacity 0）。
// 这条契约盯的是「两边都写了」：JS 打了 nofade、CSS 没人接（或规则被删）时，闪帧会静默回来。
{
  const cssPrep = require('fs').readFileSync(require('path').join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const jsHandoff = /classList\.toggle\('nofade', fromPrep\)/.test(stripComments(mainSrc))
    && /prepHandoff = true/.test(stripComments(mainSrc));
  const cssHandoff = /\.overlay\.battle-scene\.nofade\.show\s*\{[^}]*animation:\s*none/.test(cssPrep);
  ok(jsHandoff, '战前面板收起时打了交接标记（战斗层据此跳过淡入）');
  ok(cssHandoff, 'CSS 接了那边的标记：nofade 时遮幕同帧就位（否则又要闪一帧棋盘）');
}

// ---------- 渲染帧兜底（2026-12-01 用户报「画面卡死 / 突然找不到主人公」） ----------
// 旧 buildStatic 把「切到离屏画布」的 `ctx = bgCtx` 写在 try 外面：静态层只要抛一次错，
// 全局 ctx 就永远换不回主画布 —— 之后每一帧都画在离屏画布上，玩家看到的是停在上一帧的画面，
// 而主角那一笔排在实体之后、根本没轮到 ⇒「卡死 + 找不到人」，只能刷新。
// 实测复现：注掉 createLinearGradient 的离屏分支 → 画布 1.2 秒内全黑，撤掉注入也不恢复。
// 四条契约把这条退路钉住，改回旧写法会红。
{
  const fsR = require('fs'), pR = require('path');
  const renderSrc = fsR.readFileSync(pR.join(__dirname, '..', 'js', 'render.js'), 'utf8').replace(/\r\n/g, '\n');
  const noCmtR = String(renderSrc).replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/finally\s*\{\s*ctx = prev;/.test(noCmtR),
    '静态层的 ctx 换回必须在 finally 里（抛错也不许把主画布换走）');
  ok(/Renderer\.drawSafe\(s\)/.test(stripComments(mainSrc)) && !/Renderer\.draw\(/.test(stripComments(mainSrc)),
    '主循环只走 drawSafe（单帧画崩仍留画面），不再直连 draw');
  ok(/function drawSafe\(/.test(noCmtR) && /function rescue\(/.test(noCmtR),
    'drawSafe / rescue 都在（兜底画面：素底棋盘 + 主角 + 脚下金环）');
  ok(noCmtR.indexOf('drawHeroMark(disp.x * TILE') > noCmtR.indexOf('drawPlayer(disp.x * TILE')
    && noCmtR.indexOf('drawHeroMark(disp.x * TILE') > 0,
    '「你在这里」标记画在主角之后（不会被人物自己盖掉）');
  ok(/noteRenderFail\('hero'/.test(noCmtR),
    '主角绘制有 catch 兜底（位图坏了也要留坐标）');
  const glowAt = noCmtR.indexOf('drawHeroGlow(disp.x * TILE');
  ok(glowAt > 0 && glowAt < noCmtR.indexOf('drawPlayer(disp.x * TILE'),
    '主角自发光画在人物之前（光是背景，不罩在脸上）');
  // 32px 缩略档的可读性下限（2026-12-01）：金环线宽不许细过 1.3px、峰值透明度不许低于 0.7，
  // 否则「找不到主人公」会在最需要它的那块屏上悄悄回来。改小这两个数这条就红。
  const markSrc = (noCmtR.match(/function drawHeroMark\([\s\S]*?\n  \}/) || [''])[0];
  const markLw = /ctx\.lineWidth = Math\.max\(([\d.]+), TILE \* ([\d.]+)\);/.exec(markSrc);
  const markA = /'rgba\(255, 216, 132, ' \+ \(([\d.]+) \+ breathe \* ([\d.]+)\)/.exec(markSrc);
  ok(!!markLw && !!markA && Number(markLw[1]) >= 1.3 && Number(markA[1]) + Number(markA[2]) >= 0.7,
    `主角金环在 32px 档仍可见（线宽下限 ${markLw ? markLw[1] : '?'}px、峰值 α ${markA ? (Number(markA[1]) + Number(markA[2])).toFixed(2) : '?'}）`);
  // 落脚残影：切层必须清空（否则上一层的光斑会拖到新地图上），且画在人物与光晕之前
  const trailAt = noCmtR.indexOf('drawHeroTrail(simT)');
  ok(/heroTrail\.length = 0/.test(noCmtR) && trailAt > 0 && trailAt < glowAt,
    '落脚残影画在人物/光晕之前，换层清空');
  // 残影的密度/寿命（2026-12-01 19:4x）：0.42 格 / 360ms / 5 点在长走廊上会断成几截，
  // 调到 0.3 / 500 / 8。数值只许在 data.js 一份（间距是步速的函数），渲染层读 GAME_DATA.trail。
  const dataFx = readSrc('js/data.js');
  const tdef = (dataFx.match(/const trail = \{([^}]*)\}/) || [])[1] || '';
  const tgap = Number((tdef.match(/gap:\s*([\d.]+)/) || [])[1]);
  const tlife = Number((tdef.match(/lifeMs:\s*(\d+)/) || [])[1]);
  const tmax = Number((tdef.match(/max:\s*(\d+)/) || [])[1]);
  ok(tgap > 0 && tgap <= 0.32 && tlife >= 450 && tmax >= 8,
    `残影参数够密（间距 ${tgap || '?'} 格 ≤0.32 / 寿命 ${tlife || '?'}ms ≥450 / 上限 ${tmax || '?'} 点 ≥8）`);
  ok(/GAME_DATA\.trail/.test(noCmtR) && !/HERO_TRAIL_(MS|GAP|MAX)/.test(noCmtR),
    '残影参数只有 data.js 一份（渲染层读 GAME_DATA.trail，不再抄第二份常数）');
  // 渲染降级链（2026-12-01 用户报「遇到道心教学人之后棋盘变成一片暗格子」）：
  // 那一格不是特效坏了，是**某一帧抛错**把整帧带走，只剩 rescue 的素底。四条契约：
  //   ①单格兜底 safeCell（怪/道具/门/梯/商人/教学老者都过它）②安全帧（跳装饰层）③rescue 复用静态层 ④缺行缺格按墙读
  ok(/function safeCell\(/.test(noCmtR)
    && /safeCell\(ch, \(\) => drawMonster\(/.test(noCmtR)
    && /safeCell\(ch, \(\) => drawElder\(/.test(noCmtR),
    '单格绘制有 safeCell 兜底（一只怪画崩不许带走整帧）');
  // 2026-12-15 用户「公主在地图上的图标太丑陋了要更换」：终层 T 格原来是 drawEmoji('👸')。
  // 钉三件事：①T 格改走 drawPrincess 并包 safeCell；②位图优先（VERA_128/64/32）+ 手绘矢量兜底 + init 预热；
  // ③三档 webp 都在（少一张会静默退回兜底，正是「换了等于没换」那种假绿）。
  ok(!/drawEmoji\('👸'\)/.test(noCmtR) && /safeCell\('T', \(\) => drawPrincess\(/.test(noCmtR),
    '公主格 T 不再画 👸 emoji（改走 drawPrincess + safeCell 兜底）');
  ok(/function drawPrincess\(/.test(noCmtR) && /pickMinionBmp\(VERA_BMP, false\)/.test(noCmtR)
    && /loadVeraBitmap\(\);/.test(noCmtR)
    && /VERA_BMP\.big = mk\('assets\/minions\/VERA_128\.webp'\)/.test(noCmtR)
    && /VERA_BMP\.mid = mk\('assets\/minions\/VERA_64\.webp'\)/.test(noCmtR)
    && /VERA_BMP\.sm = mk\('assets\/minions\/VERA_32\.webp'\)/.test(noCmtR),
    '公主位图走同一条小图标管线（VERA_128/64/32，init 预热，位图优先 + 手绘矢量兜底）');
  ok(['VERA_128.webp', 'VERA_64.webp', 'VERA_32.webp'].every((f) => require('fs').existsSync(require('path').join(__dirname, '..', 'assets', 'minions', f))),
    '薇拉三档位图文件在位（assets/minions/VERA_128/64/32.webp）');
  ok(/draw\(state, true\)/.test(noCmtR) && /const deco = !safe/.test(noCmtR),
    '整帧抛错时先重画「安全帧」（跳过装饰层），不是直接掉到素底');
  ok(/if \(bgCanvas && bgCanvas\.width > 0[\s\S]{0,80}drawImage\(bgCanvas/.test(noCmtR)
    && /painted = true/.test(noCmtR),
    'rescue 优先复用静态层（真砖墙），只有静态层也没了才铺素底');
  ok(/const ch = \(row && row\[x\]\) \|\| '#'/.test(noCmtR),
    '实体层缺行缺格按墙读（旧档/坏图不再 TypeError 整帧白给）');
  // 启动成本（2026-12-01）：小怪位图按档位懒加载，preload 在慢网/省流量下不跑整轮
  ok(/function loadMinionTier\(tier, withDeep, only\)/.test(noCmtR) && !/function loadMinionBitmaps/.test(noCmtR),
    '小怪位图按档位懒加载（不再一次性 new Image 150 张占满连接）');
  ok(/saveData/.test(readSrc('js/backdrops.js')),
    '慢网/省流量模式不预热整轮 CG（按需 ensure 仍然会取）');
  ok(!/ctx\.drawImage\(bgCanvas/.test(noCmtR) || /if \(bgCanvas && bgCanvas\.width > 0/.test(noCmtR),
    '空/零尺寸的静态层不许直接 drawImage（会抛 InvalidStateError 打断整帧）');
}

// ---------- 打法的入口只有「战前」一处（2026-11-24 加练·游戏性焦点D） ----------
// 11-24 把格挡 / 架盾 / 缠斗从战斗面板搬到「战前」面板之后，战斗面板那三块按钮一律 hidden。
// 可全作还有 7 处在教「战斗中点盾」——新玩家照做会去战斗面板找那个盾，而它按设计不在了。
// 契约两半：①战斗面板确实不再摆按钮；②没有任何一处文案还把打法指到战斗中（注释不算）。
{
  const fs2 = require('fs'), p2 = require('path');
  const read2 = (rel) => fs2.readFileSync(p2.join(__dirname, '..', rel), 'utf8');
  const noCmt2 = (s) => String(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const staleWords = ['战斗中点盾', '战斗中可把', '战斗中点一下'];
  const sources = ['js/story.js', 'js/main.js', 'js/data.js', 'js/view.js', 'index.html']
    .map((rel) => [rel, noCmt2(read2(rel))]);
  const stale = sources
    .filter(([, s]) => staleWords.some((w) => s.indexOf(w) >= 0))
    .map(([rel]) => rel);
  ok(stale.length === 0, `没有一处把打法指到「战斗中」（命中：${stale.join(',') || '无'}）`);
  const count = (rel, w) => noCmt2(read2(rel)).split(w).length - 1;
  // 2026-11-28：撞怪不再每场弹「选打法」面板（用户要求），格挡改由商店的「战备罗盘」开关自动使用。
  // 所有教「怎么用格挡」的地方都改口到罗盘 / 右侧开关——再教一个不会出现的面板就是教错操作。
  ok(count('js/story.js', '战备罗盘') >= 1, '盾谱小传仍把用法指到战备罗盘（不是一块已经不会出现的面板）');
  ok(count('js/main.js', '战备罗盘') >= 2, '格挡 pip 与「格挡已学会」提示条都改口到战备罗盘');
  ok(count('js/data.js', '战备罗盘') >= 1 && count('index.html', '战备罗盘') >= 1,
    '老兵明码与玩法说明同口径（都指向战备罗盘）');
  const mainNoCmt2 = noCmt2(read2('js/main.js'));
  // 2026-11-28（变体 3 收敛 · 做减法）：三块按钮随「决策移到战前面板」删干净了
  // （DOM / el 引用 / 42 行 CSS / 这条契约本身）。留着它们只多一段「看着还能改」的误导，
  // 而且不会自己报错——所以这条改成守「不许长回来」。
  ok(!/bsBlock|bsGuard|bsTangle/.test(mainNoCmt2) && count('index.html', 'bs-block') === 0,
    '战斗层不再有打法按钮（打法只在战前面板挑）');
}

// ---------- 线稿是同一支笔：黄铜亮档只有一个值（2026-11-24 加练·美术焦点D） ----------
// 全作有两套线稿：誓约徽记（`vow-icons.js`，线色**硬编码** #e8c46a，因为要支持运行时的 hi 替换）
// 与战前卡四枚图标（`view.js` PREP_ICON，走 `stroke="currentColor"` + CSS `var(--gold)`）。
// 两套并排读作同一支笔，靠的是「数值相同」——而这是个两处存值的隐患：改 `--gold` 忘了改 vow-icons，
// 或者反过来，界面就分成两支笔，且没有任何闸门会红（截图看不出 8 位色差）。
{
  const fs3 = require('fs'), p3 = require('path');
  const cssSrc = fs3.readFileSync(p3.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const vowSrc = fs3.readFileSync(p3.join(__dirname, '..', 'js', 'vow-icons.js'), 'utf8');
  const goldVar = (/--gold:\s*(#[0-9a-fA-F]{3,6})/.exec(cssSrc) || [])[1];
  const vowGold = (/stroke="(#[0-9a-fA-F]{3,6})"/.exec(vowSrc) || [])[1];
  ok(!!goldVar && !!vowGold && goldVar.toLowerCase() === vowGold.toLowerCase(),
    `誓约徽记的线色与 --gold 同值（css ${goldVar} / vow-icons ${vowGold}）`);
  const prepBlock = (/const PREP_ICON = \{([\s\S]*?)\n  \};/.exec(viewSrc) || [])[1] || '';
  const prepIcos = (prepBlock.match(/<svg /g) || []).length;
  ok(prepIcos === 4, `战前卡四枚线刻图标都在（实得 ${prepIcos}）`);
  ok(prepBlock.indexOf('stroke="currentColor"') >= 0 && prepBlock.indexOf('#') < 0,
    '战前图标不写死颜色，一律 currentColor 交给 CSS（换色只改一处）');
  ok((prepBlock.match(/viewBox="0 0 24 24"/g) || []).length === prepIcos
    && (prepBlock.match(/stroke-width="1\.6"/g) || []).length === prepIcos,
    '四枚图标的画布与粗细同一档（24×24 / 1.6，与誓约徽记的大形同笔）');
}

// ---------- 结算：塔印与余烬（切边界第二刀） ----------
// 这一屏的每句话都是算术：塔印档位、「下一枚还差什么」、「本局余烬 +N」。
// 原先是 main.js 里的手写文案 + 手写判据，两边各写一遍就会漂——所以除了逐个档位验，
// 还加了一条**闭环断言**：把「下一枚」的目标状态喂回判定，必须真的升到那一档。
const S = (ending, echoDone, retries) => ({ ending, echoDone, retries });

// 判定矩阵：真结局 / 普通结局 × 0–4 枚锁环 × 有没有回头
ok(V.sealOf(S('true', 4, 0)) === 'clear', '真结局 + 四章全拿 + 一次没回头 = 无痕');
ok(V.sealOf(S('true', 4, 1)) === 'ward', '回头过一次就拿不到无痕（降到守灯）');
ok(V.sealOf(S('true', 3, 0)) === 'ward', '真结局 + 3 枚 = 守灯');
ok(V.sealOf(S('true', 2, 0)) === 'name', '真结局 + 2 枚 = 留名');
ok(V.sealOf(S('true', 0, 0)) === 'rough', '真结局 + 0 枚 = 未竟');
ok(V.sealOf(S('plain', 4, 0)) === 'name', '普通结局哪怕四章全拿也上不了守灯（先看结局）');
ok(V.sealOf(S('plain', 2, 0)) === 'name', '普通结局 + 2 枚 = 留名');
ok(V.sealOf(S('plain', 1, 0)) === 'rough', '普通结局 + 1 枚仍是未竟');
ok(V.sealOf({}) === 'rough' && V.sealOf(null) === 'rough', '空状态/空输入不炸，落在最低档');
ok(V.SEALS.fall && V.SEALS.fall.name === '折戟' && !V.SEALS.fall.desc.match(/null/), '折戟那一档仍留着名分（死亡页用）');

// 提示文案：普通结局停在留名时，2 枚与 3 枚的说法必须不同——2 枚时只说「念出第六个名字」是谎
ok(V.nextSealHint('clear', S('true', 4, 0)) === null, '已经无痕就没什么可说的（不给 null 之外的废话）');
ok(V.nextSealHint('rough', S('true', 0, 0)) === '再拿到 2 枚锁环，可换「留名」', '未竟 → 报还差 2 枚');
ok(V.nextSealHint('rough', S('true', 1, 0)) === '再拿到 1 枚锁环，可换「留名」', '已有一枚时只报还差 1 枚');
ok(V.nextSealHint('name', S('true', 2, 0)) === '锁环攒到 3 枚可换「守灯」', '真结局留名 → 只差锁环');
ok(V.nextSealHint('name', S('plain', 2, 0)) === '先念出第六个名字、再把锁环攒到 3 枚，可换「守灯」', '普通结局 2 枚：两件事都得说');
ok(V.nextSealHint('name', S('plain', 4, 0)) === '念出第六个名字，可换「无痕」', '普通结局 4 枚且没回头：念出名字直接跳无痕（不谎报「守灯」）');
ok(V.nextSealHint('name', S('plain', 4, 2)) === '念出第六个名字，可换「守灯」', '普通结局 4 枚但回头过：只到守灯');
ok(V.nextSealHint('ward', S('true', 3, 2)).indexOf('回头 2 次') >= 0, '守灯档报出回头次数');

// 闭环断言：每个状态都按提示的目标去做，判档必须真的往上走一档。
// 这条是防「文案说谎」的机械证明——手写提示时它抓不到，现在提示与判据同源。
const SEAL_CHAIN = ['rough', 'name', 'ward', 'clear'];
let closureBad = 0;
['true', 'plain', ''].forEach((ending) => {
  for (let echoDone = 0; echoDone <= 4; echoDone++) {
    for (const retries of [0, 1, 3]) {
      const now = V.sealOf(S(ending, echoDone, retries));
      const t = V.sealTarget(now, S(ending, echoDone, retries));
      if (!t) continue;                              // 已封顶
      const reached = V.sealOf(S(t.ending, t.echoDone, t.retries));
      if (reached !== t.seal) closureBad++;
      // 目标必须真的比现在高（否则提示就是叫人白跑）
      if (SEAL_CHAIN.indexOf(t.seal) <= SEAL_CHAIN.indexOf(now)) closureBad++;
    }
  }
});
ok(closureBad === 0, `照着「下一枚塔印」的提示做，真的能升到那一档（失败 ${closureBad} 组）`);
ok(V.sealTarget('clear', S('true', 4, 0)) === null && V.sealTarget('fall', S('', 0, 0)) === null, '封顶与折戟没有目标状态');

// 余烬明细：每一项的算术单独验，合计必须等于明细相加（余额对不上是玩家最不能忍的那种谎）
const emberFx = (over) => Object.assign({
  hasRing: () => false,
  timeSec: () => 600,
  bareUnlocked: () => true,   // 默认当作已经领过，免得每条读数都多 5
  firstWin: () => true,
  cleanEmber: () => 0,
}, over || {});
const eBase = { ending: 'true', gold: 0, flags: { killCount: 0 } };
const ePlain = V.emberModel({ s: { ending: 'plain', flags: {} }, echoDone: 0, vowDef: {}, vowId: 'none', fx: emberFx() });
ok(ePlain.total === 5 && ePlain.parts.length === 1, '普通结局零战果 = 走到结局 5');
ok(ePlain.parts.reduce((a, p) => a + p.n, 0) === ePlain.total, '合计 = 明细相加');
const eTrue = V.emberModel({ s: eBase, echoDone: 4, vowDef: {}, vowId: 'none', fx: emberFx() });
ok(eTrue.total === 9, '真结局 = 5 + 4（念出第六个名字）');
// 折戟走同一份模型（2026-11-27 自检轮）：main.js 原先另算 `floor(击杀/5)`，三处跟着偏。
// 四条契约：击杀单价与胜局同源 / 通关专属锁环不给 / 局内做过的事照算 / 零战果不给保底。
const dBase = (flags) => V.emberModel({
  s: { ending: null, gold: 0, flags: flags || {} },
  echoDone: 0, mode: 'death', vowDef: { name: '不立誓', reward: 3 }, vowId: 'none', fx: emberFx(),
});
const dKill40 = dBase({ killCount: 40 });
ok(dKill40.total === 4 && dKill40.parts.some((p) => p.label === '击杀 40 只' && p.n === 4),
  `折戟击杀与胜局同价（40 只 → +4，实测 ${dKill40.total}）`);
ok(dBase({ killCount: 0 }).total === 0, '折戟零战果 = 0（不给保底，否则「一进塔就倒」成了刷余烬的最快路径）');
ok(dBase({ killCount: 0 }).parts.length === 0, '折戟零战果时明细为空（不许留一行「走到结局 +0」）');
ok(!dBase({ killCount: 40 }).parts.some((p) => p.label === '走到结局'), '折戟不给「走到结局」那 5 点');
const dShard = V.emberModel({
  s: { ending: null, gold: 0, flags: { killCount: 10, heartShard: true } },
  echoDone: 0, mode: 'death', vowDef: { name: '不立誓' }, vowId: 'none', fx: emberFx(),
});
ok(dShard.total === 9 && dShard.parts.some((p) => p.n === 8), '塔心碎片「结算时 +8」在折戟也兑现（实测合计 ' + dShard.total + '）');
const dRing = (id) => V.emberModel({
  s: { ending: null, gold: 300, flags: { killCount: 30, retries: 0 } },
  echoDone: 0, mode: 'death', vowDef: { name: '不立誓' }, vowId: 'none',
  fx: emberFx({ hasRing: (k) => k === id }),
});
ok(dRing('ledger').total === 6, '名册之环（击杀翻倍）在折戟照算（30 只 → 3 + 3）');
['quill', 'seventh', 'hour', 'oath', 'pace', 'chisel', 'finale', 'clean'].forEach((id) => {
  ok(dRing(id).total === 3, `通关型锁环 ${id} 在折戟不给（只留击杀那 3 点）`);
});
// 源码契约：败局出口不许再长出第二份「击杀 ÷ N」的实现（这次漂移就是这么来的）
{
  const i = mainSrc.indexOf('function showDeath(');
  const body = i < 0 ? '' : mainSrc.slice(i, i + 2200);
  ok(i > 0 && /emberOf\(s, 0, vowDef, 'death'\)/.test(body), '败局余烬走 emberOf(..., death)');
  ok(!/killCount \|\| 0\) \/ 5/.test(body), '败局不许再手算 floor(击杀/5)');
}
const eKill = V.emberModel({ s: { ending: 'true', flags: { killCount: 37 } }, echoDone: 4, vowDef: {}, vowId: 'none', fx: emberFx() });
ok(eKill.total === 12 && eKill.parts.some((p) => p.label === '击杀 37 只' && p.n === 3), '击杀每 10 只 +1（37 只 → +3）');
const eLedger = V.emberModel({
  s: { ending: 'true', flags: { killCount: 40 } }, echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ hasRing: (id) => id === 'ledger' }),
});
ok(eLedger.parts.some((p) => p.label === '锁环·击杀余烬翻倍' && p.n === 4), '击杀翻倍环把击杀这一项再加一遍（不是重算总数）');
// 拾柴之环（第 2 章）是「名册 + 每位锁匠 1」两笔，不是只给锁匠那一笔。
// 2026-11-27 自检第 4 面发现：代码一直在给两笔，desc 只写了锁匠那半句 ⇒ 玩家读卡算不出实际收益，
// 而平衡文档把它记成「每位锁匠 +1 的偏强环」，说明连读文档的人也被 desc 带偏过。
// 这条断言守两件事：明细里两笔都在；desc 必须同时提到「10 只」与「锁匠」。
const eAsh = V.emberModel({
  s: { ending: 'true', flags: { killCount: 40, bossKilled_N: true, bossKilled_Z: true } },
  echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ hasRing: (id) => id === 'ash' }),
});
ok(eAsh.parts.some((p) => p.label === '锁环·击杀余烬翻倍' && p.n === 4)
  && eAsh.parts.some((p) => p.label === '锁环·拾柴（2 位锁匠）' && p.n === 2),
  '拾柴之环给两笔：击杀翻倍 + 每位锁匠 1（实测 ' + eAsh.parts.map((p) => p.label + '=' + p.n).join(' / ') + '）');
const eQuill = V.emberModel({
  s: { ending: 'true', gold: 750, flags: {} }, echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ hasRing: (id) => id === 'quill' }),
});
ok(eQuill.parts.some((p) => p.n === 6 && p.label.indexOf('剩 750 金') > 0), '落笔之环：750 金封顶 +6（2 + min(4, 7)）');
const eSeventh = V.emberModel({
  s: { ending: 'true', flags: { retries: 1 } }, echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ hasRing: (id) => id === 'seventh' }),
});
ok(eSeventh.parts.some((p) => p.label === '锁环·第七格' && p.n === 3), '第七格：回头过只给保底 3');
const eHour = V.emberModel({
  s: { ending: 'true', flags: {} }, echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ hasRing: (id) => id === 'hour', timeSec: () => 12 * 60 }),
});
ok(eHour.parts.some((p) => p.n === 4 && p.label.indexOf('12 分钟内') > 0), '时辰环：12 分钟通关给 4');
const eHourSlow = V.emberModel({
  s: { ending: 'true', flags: {} }, echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ hasRing: (id) => id === 'hour', timeSec: () => 30 * 60 }),
});
ok(eHourSlow.parts.some((p) => p.n === 2 && p.label === '锁环·时辰'), '时辰环：超过 20 分钟只给 2');
const eVow = V.emberModel({
  s: { ending: 'true', flags: { vow: 'none' } }, echoDone: 4,
  vowDef: { name: '不立誓', reward: 1, ember: 0 }, vowId: 'none', fx: emberFx(),
});
ok(eVow.parts.some((p) => p.label === '无誓通关' && p.n === 1), '不立誓写成「无誓通关」，不写成「「不立誓」+1」');
const eDeathVow = V.emberModel({
  s: { over: true, hp: 0, ending: null, flags: { killCount: 3 } }, echoDone: 0,
  vowDef: { name: '重压之誓', reward: 12, ember: 0 }, vowId: 'dmg20', fx: emberFx(),
});
ok(!eDeathVow.parts.some((p) => p.label === '「重压之誓」' && p.n === 12), '折戟不结算誓约奖励（否则高难誓约送死就能刷 ✦）');
const eDeathFirst = V.emberModel({
  s: { over: true, hp: 0, ending: null, flags: {} }, echoDone: 0,
  vowDef: { name: '无名之誓', reward: 0, ember: 48 }, vowId: 'nameless',
  fx: emberFx({ firstWin: () => false }),
});
ok(!eDeathFirst.parts.some((p) => p.label.indexOf('首通') === 0), '折戟也不领「首通」回本（解锁成本只退给真的走完一局的人）');
const eFirst = V.emberModel({
  s: { ending: 'true', flags: { vow: 'ascetic' } }, echoDone: 4,
  vowDef: { name: '苦行之誓', reward: 2, ember: 40 }, vowId: 'ascetic',
  fx: emberFx({ firstWin: () => false }),
});
ok(eFirst.parts.some((p) => p.label === '首通「苦行之誓」' && p.n === 20), '解锁誓约首通给解锁成本的一半（40 → +20）');
const eFirstDone = V.emberModel({
  s: { ending: 'true', flags: { vow: 'ascetic' } }, echoDone: 4,
  vowDef: { name: '苦行之誓', reward: 2, ember: 40 }, vowId: 'ascetic', fx: emberFx(),
});
ok(!eFirstDone.parts.some((p) => p.label.indexOf('首通') === 0), '首通过就不再给（不能重复领）');
const eBare = V.emberModel({
  s: { ending: 'true', flags: { killCount: 0 } }, echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ bareUnlocked: () => false }),
});
ok(eBare.parts.some((p) => p.label === '一口空气（首次）' && p.n === 5), '一件遗物没拿走到结局：首次额外 +5');
const eRelic = V.emberModel({
  s: { ending: 'true', flags: { relic_edge: 1 } }, echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ bareUnlocked: () => false }),
});
ok(!eRelic.parts.some((p) => p.label.indexOf('一口空气') === 0), '拿过遗物就不算「一口空气」');
const eZero = V.emberModel({ s: { ending: '', flags: {} }, echoDone: 0, vowDef: {}, vowId: 'none', fx: emberFx() });
ok(eZero.total >= 1, '明细全空时也保底 1（「+0」看着像没算）');
const eClean = V.emberModel({
  s: { ending: 'true', flags: { clean_kills: 3 } }, echoDone: 4, vowDef: {}, vowId: 'none',
  fx: emberFx({ hasRing: (id) => id === 'clean', cleanEmber: () => 6 }),
});
ok(eClean.parts.some((p) => p.n === 6 && p.label.indexOf('清了 3 只') > 0), '净芯环：引擎折算 6 点、文案报锁芯层清了 3 只');

// 46 层入场卡「留下它，余烬加三」（2026-12-15 04:0x）：原句只写「余烬加成」——前半句报了数
// （生命加三）、后半句没报，玩家算不出留塔心换几个余烬。判据：卡上那个中文数必须等于
// emberModel 真给的那笔（留住塔心 n），别让文案再跟算式脱钩。
{
  const vmT = require('vm'), fsT = require('fs'), pthT = require('path');
  const wT = {};
  vmT.runInNewContext(fsT.readFileSync(pthT.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: wT });
  const DT = wT.GAME_DATA || {};
  const eLeft = V.emberModel({
    s: { ending: 'true', flags: { heart: 'left' } }, echoDone: 4, vowDef: {}, vowId: 'none', fx: emberFx(),
  });
  const leftPart = eLeft.parts.find((p) => p.label === '塔心留在原处');
  const tip46 = ((DT.floors || [])[(DT.floors || []).length - 1] || {}).tip || '';
  const cnOf3 = ['零', '一', '二', '三', '四', '五'][leftPart ? leftPart.n : 0] || '?';
  ok(!!leftPart && leftPart.n === 3, '塔心留在原处 = 3 余烬（emberModel 现算）');
  ok(tip46.indexOf('留下它，余烬加' + cnOf3) > 0 && tip46.indexOf('带走它，生命加三') > 0,
    '46 层入场卡直接报数（带走＋3 生命 / 留下＋3 余烬），与 emberModel 同一个数');
}

// 首遇特性规则「再念」的记账（2026-12-15 04:0x 加练 游戏性 焦点A）：
// `traitSeen_*`＝碰过（开打那刻写，重看簿「碰过的怪」按它列）；`traitWon_*`＝打赢过（结算赢了才写）。
// 旧写法开打即写 seen 就算讲完 ⇒ 首遇那一战打到一半刷新/被真机杀后台重进，重开这一局精灵不再开口。
// 判据：只碰过没打赢仍算首遇；打赢过才闭嘴；写 traitWon_ 的那段必须在 res.dead 的提前 return 之后。
ok(V.traitFirstMeet({}, 'first') === true && V.traitFirstMeet(null, 'first') === true, '没碰过的特性算首遇');
ok(V.traitFirstMeet({ traitSeen_first: 1 }, 'first') === true, '碰过但还没打赢过 ⇒ 下一场仍然念规则');
ok(V.traitFirstMeet({ traitSeen_first: 1, traitWon_first: 1 }, 'first') === false, '打赢过就不再念');
ok(V.traitFirstMeet({ traitSeen_first: 1 }, '') === false && V.traitFirstMeet({}, '') === false, '无特性不出声');
ok(mainSrc.indexOf('View.traitFirstMeet(s.flags, m.trait)') >= 0, 'firstMeet 必须走 View.traitFirstMeet（不自己拼两条旗）');
{
  const afrIdx = mainSrc.indexOf('function applyFightResult');
  const deadIdx = mainSrc.indexOf('if (res.dead)', afrIdx);
  const wonIdx = mainSrc.indexOf("s2.flags['traitWon_' + wm.trait] = true", afrIdx);
  ok(afrIdx >= 0 && deadIdx > afrIdx && wonIdx > deadIdx,
    'traitWon_ 只在赢的那条路写（在 res.dead 提前 return 之后）');
  const wonW = "flags['traitWon_' + wm.trait] = true";
  ok(mainSrc.slice(0, afrIdx).indexOf("flags['traitWon_") < 0
    && mainSrc.slice(afrIdx).split(wonW).length - 1 === 1,
    'traitWon_ 只有一处写点，且在 applyFightResult 里（开打那一侧不写）');
}

// 源码契约：判定与文案只在 view.js 一处定义——main.js 里再出现一份手写门槛就会各说各话
ok(mainSrc.indexOf('function sealOf') < 0 && mainSrc.indexOf('const SEALS = {') < 0
  && mainSrc.indexOf('function emberModel') < 0,
  '塔印判定/余烬明细只在 view.js 定义（main.js 只注入事实）');
ok(mainSrc.indexOf('View.emberModel') >= 0 && mainSrc.indexOf('firstWin:') >= 0,
  'main.js 必须把首通/持环等外部事实注入余烬模型');

// ---------- 战斗面板：三把打法的读数（切边界第三刀） ----------
// 这一屏的每句话都是算术：「承伤 −45%」是 1−倍率、「挡后剩 N」是血减承伤、
// 「此后 N 场」是本层怪数减掉正在打的这只、「多挨一轮 +N」是三种打法的差额。
// 原先全是 playBattleScene 里的模板串，截图只能验「画出来的字」，验不了「算得对不对」。

// 敌名：Boss / 章怪 / 特性徽记三种尾巴
ok(V.foeName({ name: '砚' , boss: true, title: '第一道锁' }, null) === '砚 · 第一道锁', 'Boss 名带称号');
ok(V.foeName({ name: '砚', boss: true }, null) === '砚 · 塔的主人', 'Boss 没写称号时兜底「塔的主人」');
ok(V.foeName({ name: '骸犬', chapter: 3 }, null) === '骸犬 · 第 3 章', '章怪带章节');
ok(V.foeName({ name: '骸犬' }, null) === '骸犬', '普通怪只有名字（不乱加尾巴）');
ok(V.foeName({ name: '骸犬', trait: 'thick' }, { icon: '🛡', name: '厚甲' }) === '骸犬 <i class="bs-trait">🛡厚甲</i>', '特性徽记挂在名字后面');

// 首遇特性的规则行（2026-11-20 加练美术焦点B）：说话人固定烛，正文逐字复用 TRAITS[*].tip。
// 原来这行只用 log() 投到 #log 最下缘，而战斗遮罩正盖在上面——规则投递到了被自己挡住的面。
const TRAIT_FIRST = { icon: '⚡', name: '先攻', tip: '开打前它先打你一下，残血时不能碰' };
ok(V.traitNote(TRAIT_FIRST) === '精灵：开打前它先打你一下，残血时不能碰', '首遇规则由精灵开口（不新造系统旁白）');
ok(V.traitNote(TRAIT_FIRST).indexOf(TRAIT_FIRST.tip) > 0, '正文逐字取自特性表（两份文案必然漂）');
ok(V.traitNote(null) === '' && V.traitNote({}) === '' && V.traitNote({ name: '先攻' }) === '', '没有特性 / 没有 tip 时不留空行');
ok(mainSrc.indexOf('开打前它先打你') < 0, '规则正文不许在 main.js 里再写一份');
ok(mainSrc.indexOf('View.traitNote') >= 0, '面板必须走 View.traitNote（不许自己拼「老者：」）');
ok(V.foeName({ name: '蝙蝠' }, { icon: '⚡', name: '先攻' }, '老者：先手') === '蝙蝠 <i class="bs-trait">⚡先攻</i><em class="bs-why">老者：先手</em>', '规则行折在名字块里（不另开一块，面板块数已到顶）');
ok(V.foeName({ name: '蝙蝠' }, { icon: '⚡', name: '先攻' }, '') === '蝙蝠 <i class="bs-trait">⚡先攻</i>', '没有规则时不渲染空 em（第二次遇见不留残影）');
// 2026-12-04：名字块那个槽现在装两种话——首遇念规则（老者念 tip），同形第二只念「这次不念了」。
// 断言改成「两种都只走 View 出品」，不再背死某一种写法（背死文案一改就假红，00:06 那轮的教训）。
ok(/firstMeet \? View\.traitNote\(bTrait\) : shapeWhy/.test(mainSrc), '名字块只在首遇念规则、其余走 shapeWhy（同一槽两种话）');
ok(!/bsTnote/.test(mainSrc) && !/bsTnote/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8')), '不许另开一块放规则（首章面板预算 5 块）');

// 重看簿「打过的怪」组（2026-12-14 20:2x）：17:0x 删掉「0 血后按住面板补阅读时间」之后，
// 首遇规则在屏上只剩那一场战斗面板一次 + 被面板压着的日志一行。当时注释写的「设置里还能重看」
// 是假话（重看簿只收 S.hints/S.keyHints），这里把它补成真的：`flags.traitSeen_*` 记过的特性列一条。
// 判据走纯函数：正文必须与战场上精灵念的那份逐字同源，且不许泄露没遇到过的特性。
const TB_TRAITS = { first: TRAIT_FIRST, magic: { icon: '🔮', name: '魔攻', tip: '无视你的防御——加防没用' } };
const tbOne = V.traitBook(TB_TRAITS, { traitSeen_first: 1 });
ok(tbOne.length === 1 && tbOne[0].who === '精灵' && tbOne[0].line === '【先攻】' + TRAIT_FIRST.tip,
  '重看簿列打过的特性，正文与面板同一份 tip（行首带名字，与日志那行同形）');
ok(V.traitBook(TB_TRAITS, {}).length === 0 && V.traitBook(null, null).length === 0 && V.traitBook(TB_TRAITS, null).length === 0,
  '没遇过就不列（不留空组、不置灰，也不许没表就崩）');
ok(V.traitBook(TB_TRAITS, { traitSeen_first: 1, traitSeen_magic: true, traitSeen_nope: true }).map((t) => t.id).join(',') === 'first,magic',
  '只列特性表里有的那几条，按表序（没遇到的不剧透）');
ok(V.traitBook({ first: { name: '先攻' } }, { traitSeen_first: 1 }).length === 0, '没有 tip 的条目不给空行');
ok(mainSrc.indexOf('View.traitBook') >= 0, '重看簿必须走 View.traitBook（不自己扫 flags、不抄第二份文案）');
ok(/replay\[b\.dataset\.key\]/.test(mainSrc), '重看簿点特性那条要能回放（它的 key 不在 S.hints 里）');

// 设置页「重看提示」右签（2026-12-15 17:0x，收 16:0x 加练 游戏性 焦点D 低待办）：
// 重看簿有第三组「碰过的怪 · 它们的规矩」，右签却只写「全部 N 条 ›」——首遇规则只挂约 1 秒，
// 想回看的新玩家不会想到「全部台词」里藏着怪规矩。判据走纯函数 View.hintBookTag：
// 碰过怪才报「怪规矩 N」（没碰过时屏上没有这一组，写 0 是骗点开），数字由调用方现数不手写。
ok(V.hintBookTag(21, 0) === '全部 21 条 ›', `没碰过怪时右签保持原样（实得「${V.hintBookTag(21, 0)}」）`);
ok(V.hintBookTag(21, 2) === '台词 21 · 怪规矩 2 ›', `碰过怪后右签报出怪规矩数（实得「${V.hintBookTag(21, 2)}」）`);
ok(V.hintBookTag(0, 0) === '全部 0 条 ›' && V.hintBookTag(-3, -1) === '全部 0 条 ›' && V.hintBookTag(null, null) === '全部 0 条 ›',
  '负数 / 空值不印出 −3 这种数（空档回落到 0 条）');
ok(/View\.hintBookTag\(hintN,\s*traitN\)/.test(mainSrc)
  && /const traitN = View\.traitBook\(D\.TRAITS, \(s && s\.flags\) \|\| \{\}\)\.length;/.test(mainSrc),
  'main.js 的右签走 View.hintBookTag，怪规矩数走 View.traitBook 现数（不另写一份数法）');
ok(!/全部台词/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8')),
  'index.html 的静态兜底不再写「全部台词」（重看簿早已不止台词）');
{
  // 两个量具也要给到这一支的证据口：H5 设置页夹具垫两条已遇特性并回报右签文案；
  // 画布量具新增 stage=cfg（等 cfgHintBook 热区真画出来才拍）。不然「碰过怪」这一支永远没图。
  const shotH = readSrc('tools/shot.html');
  ok(/scene === 'cfg'/.test(shotH) && /scC\.flags\.traitSeen_first = true/.test(shotH) && /cfgHintTag=/.test(shotH),
    'H5 设置页夹具（scene=cfg）垫两条已遇特性并回报右签文案与行溢出');
  const wsJs = readSrc('tools/wxgame-shot.js'), wsH = readSrc('tools/wxgame-shot.html');
  ok(/cfg: 'cfg'/.test(wsJs) && /h\.id==='cfgHintBook'/.test(wsJs)
    && /stage === 'cfg'/.test(wsH) && /traitSeen_first = true/.test(wsH),
    '画布量具新增 stage=cfg：垫两条已遇特性、等 cfgHintBook 热区出现再拍');
}

// 重看簿的占位符（2026-12-14 20:3x，截图抓到的真缺陷）：`block` 那条台词在屏上是原样的
// `{compass}` —— 它在提示库里是唯一一个没有样例值的占位符，而这段是**玩家读得最仔细的一屏**
// （他是回来「再看一眼」的）。判据按 story 的提示库现扫，不手抄清单：提示库里的每个 `{token}`
// 都必须在 `BOOK_VARS` 里有值，否则屏上就印出占位符。
{
  // 用 `new Function` 起一个隔离窗口读提示库：`require('../js/story.js')` 会留下模块缓存，
  // 后面那些「换个窗口重读」的断言就会读到空（本轮第一版正是这么把 4367 行弄崩的）。
  const win2 = {};
  try { new Function('window', require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'story.js'), 'utf8'))(win2); } catch (e) {}
  const S2 = win2.STORY || {};
  const toks = new Set();
  const walk = (x) => {
    if (typeof x === 'string') (x.match(/\{[a-zA-Z]+\}/g) || []).forEach((t) => toks.add(t.slice(1, -1)));
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') Object.values(x).forEach(walk);
  };
  [S2.hints, S2.keyHints, S2.tips].forEach(walk);
  const bv = /const BOOK_VARS = \{([\s\S]*?)\};/.exec(mainSrc);
  const bvKeys = new Set();
  if (bv) { try { Object.keys(new Function('return {' + bv[1] + '};')()).forEach((k) => bvKeys.add(k)); } catch (e) {} }
  const missing = [...toks].filter((k) => !bvKeys.has(k)).sort();
  ok(!!bv && toks.size > 0 && missing.length === 0,
    `重看簿占位符都有值（story 提示库里 ${toks.size} 个占位符${missing.length ? '，缺 ' + missing.join('/') : ''}）`);
  ok(mainSrc.indexOf('compass: blockCompassText(s.floor)') >= 0,
    '罗盘那句按当前层现算（与战场上 block 台词同一个值，不抄一份）');
}

// 威胁读数：一只不剩 / 破不了防 / 最贵 / 已架盾
ok(V.threatModel(null).show === false, '没有读数就不出现');
ok(V.threatModel({ count: 0, worst: { name: '骸犬', damage: 20 } }).show === false, '一只不剩＝这层清完了，整行不出现');
ok(V.threatModel({ count: 2 }).show === false, '既没最贵也没打不穿 → 不出现（不摆空行）');
const thWall = V.threatModel({ count: 3, wall: { name: '石像鬼' }, worst: { name: '骸犬', damage: 99 } });
ok(thWall.show && thWall.html.indexOf('这一层还剩 3 只 · <b>打不穿</b> 石像鬼') >= 0, '打不穿优先于「最贵」');
const thBare = V.threatModel({ count: 4, worst: { name: '怨灵', damage: 126 } });
ok(thBare.html === '这一层还剩 4 只 · 最贵 怨灵 白打 <b>−126</b>', '没架盾时报「白打 −N」');
ok(thBare.title.indexOf('不格挡、不缠斗') > 0, '白打的口径写在 title 里');
const thSpread = V.threatModel({ count: 2, spread: true, worst: { name: '怨灵', damage: 107 } });
ok(thSpread.html.indexOf('架盾后') > 0 && thSpread.html.indexOf('白打') < 0, '盾架开后改口「架盾后」，不许同一个数两种说法');
ok(thSpread.title.indexOf('85%') > 0, '架盾后的 title 说明按 85% 结算');

// 格挡：额度 / 比例 / 挡后剩多少血
const bmOnce = V.blockModel({ limit: 1, left: 1, scale: 0.6, hp: 900, damage: 400 });
ok(bmOnce.html.indexOf('本层一次') > 0 && bmOnce.html.indexOf('承伤 −40%') > 0, '单次额度写「本层一次」，比例由倍率反算');
ok(bmOnce.html.indexOf('挡后剩 500') > 0, '挡完还剩多少血直接写出来（不让玩家自己乘百分比）');
const bmTwice = V.blockModel({ limit: 2, left: 1, scale: 0.5, hp: 900, damage: 580 });
ok(bmTwice.html.indexOf('本层剩 1 次') > 0 && bmTwice.html.indexOf('承伤 −50%') > 0, '双挡之环写剩余次数、断刃之环的 50% 跟着倍率走');
ok(V.blockModel({ limit: 1, left: 1, scale: 0.6, hp: 400, damage: 400 }).html.indexOf('挡后仍会倒下') > 0,
  '挡了照样倒下时必须说出来（原来只在 >0 时说话，等于静默吞掉）');
ok(V.blockModel({ limit: 1, left: 1, scale: 0.6, hp: 900, damage: null }).html.indexOf('挡后') < 0, '没有挡后读数时不留半句');
ok(V.blockModel({ limit: 1, left: 1, scale: 0.6, hp: 400, damage: 399.6 }).html.indexOf('挡后剩 1') > 0, '差 0.4 血也活着：显示钳到 1，不许写「倒下」（连击 1.7 倍会算出小数）');

// 架盾：「此后 N 场」= 本层怪数 − 正在打的这只；三种形态
const gmOffer = V.guardModel({ offer: true, count: 6, heroHp: 300, guardDamage: 60, blockScale: 0.55 });
ok(gmOffer.mode === 'offer' && gmOffer.html.indexOf('此后 5 场') > 0 && gmOffer.html.indexOf('这战剩 240') > 0,
  '架盾报「此后 N 场」（排除正在打的这只）与这一场打完剩多少血');
ok(gmOffer.html.indexOf('每场 −15%') > 0, '架盾每场省下的比例由 0.85 反算（−15%）');
ok(gmOffer.title.indexOf('单场格挡则是只挡这一场，少挨 45%') > 0, 'title 里并排说明另一种用法省多少（集中 vs 摊平）');
ok(V.guardModel({ spreadActive: true, count: 5 }).mode === 'active', '盾已架开时是状态条，不是按钮');
ok(V.guardModel({ spreadActive: true }).html.indexOf('盾已架开') > 0, '状态条文案写明「已架开」');
ok(V.guardModel({ offer: false }).mode === 'hidden', '不满足条件时整块不出现');
ok(V.guardModel({ offer: true, count: 0, heroHp: 100, guardDamage: 10 }).html.indexOf('此后 0 场') > 0,
  '只剩这一只时架盾也说实话（0 场），不粉饰');

// 缠斗：符号与「省下来的 −N%」相反，用「+N 血」；缠完剩多少血在 title
const tm = V.tangleModel({ extra: 40, mult: 2, exp: 12, expGain: 24, damage: 130, heroHp: 400 });
// 2026-11-25 06:5x：这条守的是**战斗面板那块**（`tangleModel.html`，11-24 起开战即收起、玩家看不到），
// 战前卡不再抄这句话了——卡上写「多掉 N 血 · 经验 A→B」（见下方 prep 卡四条）。
// 两块屏的句子各自归各自，别再合流：合流正是这张卡原先带 emoji、重复卡名的原因。
ok(tm.html.indexOf('多挨一轮 +40 血 · 经验 ×2') > 0, '战斗面板那块仍写「+N 血」（不与格挡的「省下 N%」共用一个符号）');
ok(tm.title.indexOf('缠完还剩 270 血') >= 0 && tm.title.indexOf('12 → 24') > 0, '缠完剩多少血与经验收益都写出来');
ok(V.tangleModel({ extra: 5, mult: 2, exp: 1, expGain: 2, damage: 999, heroHp: 10 }).title.indexOf('缠完还剩 0 血') >= 0,
  '缠完会倒下时钳到 0，不写出负数');

// 提示行：有得选时不许说「自动战斗中」（那等于叫人别管这一屏）
ok(V.HINT_PICK === '可点下面的打法 · 或点这里直接打', '有可选打法时的提示行');
ok(V.HINT_AUTO === '自动战斗中 · 点击跳过', '无可选打法时的提示行');
ok(V.hintPicked('架盾') === '这一战按「架盾」打 · 点这里直接看结果', '选完必须说清选的是哪一把');
// 2026-12-01 13:3x：怪 KO 之后那 370ms–2.6s 还在写「自动战斗中」＝谎话（数已经结了）。
// 这一行只有一个职责：说清「现在点会怎样」——所以打赢的那一刻必须换口。
ok(V.HINT_WIN === '打完了 · 点击继续', '收层那一窗的提示行');
ok(!/自动战斗中/.test(V.HINT_WIN) && /点击/.test(V.HINT_WIN), '打赢后的提示行不许再说「自动战斗中」，且必须留出口');
{
  // 位置契约：换口必须发生在 hero-win 那一段里（挪到别处＝这一窗又没人管）
  const iWin = mainSrc.indexOf("classList.add('hero-win')");
  const winSeg = iWin >= 0 ? mainSrc.slice(iWin, iWin + 400) : '';
  const hinted = winSeg.indexOf('View.HINT_WIN') >= 0 || winSeg.indexOf('V.HINT_WIN') >= 0;
  ok(iWin > 0 && hinted, 'hero-win 那一刻就要把提示行换成 HINT_WIN（不许等收层之后补）');
}
{
  // 三选一卡面是「点得准」的问题：整段动画超过 1 秒，scale 还在走，靶子在动。
  const cssChoice = require('fs').readFileSync(require('path').join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const mChoice = cssChoice.match(/\.choice-stage\s*\{[^}]*animation:\s*choicePush\s+([\d.]+)s/);
  ok(!!mChoice && Number(mChoice[1]) <= 1, `三选一卡面必须 1 秒内缩到位（当前：${mChoice ? mChoice[1] + 's' : '找不到 animation'}）`);
}

// 源码契约：这些模板串与减法只许在 view.js 一处——main.js 里再手写一遍就会各说各话
const battleStr = ['此后 ${', '挡后剩 ${', '多挨一轮 +${', '这一层还剩 ${', '盾已架开</b>', '<b>🛡 格挡</b>'];
const battleHit = battleStr.filter((w) => mainSrc.indexOf(w) >= 0);
ok(battleHit.length === 0, `战斗面板文案只在 view.js 定义（main.js 命中：${battleHit.join(',') || '无'}）`);
// 2026-11-24：打法选择从战斗面板挪到「战前」面板（战斗里只剩回显），
// 卡面文案随之有一个新出口 View.prepOptions；它内部仍然复用 blockModel/guardModel/tangleModel，
// 所以「同一笔账只有一处算术」这条没有被绕开。
const battleCalls = ['View.foeName', 'View.threatModel', 'View.prepOptions', 'View.hintPicked'];
ok(battleCalls.every((w) => mainSrc.indexOf(w) >= 0), 'main.js 必须走这几个视图模型与提示行函数（不许绕过）');
const prepBuiltOn = ['blockModel(', 'guardModel(', 'tangleModel('].every((w) => {
  const i = viewSrc.indexOf('function prepOptions');
  return i >= 0 && viewSrc.indexOf(w, i) > 0;
});
ok(prepBuiltOn, '战前卡复用了格挡/架盾/缠斗三块模型（不是另写一套算术）');
// 战前卡：三把打法各自的账
const prepF = {
  base: 320, hp: 800, floor: 3, hasBlock: true, nonTrivial: true,
  block: { left: 1, limit: 1, scale: 0.55, damage: 176 },
  guard: { count: 5, damage: 272, scale: 0.85 },
  tangle: { extra: 40, mult: 2, exp: 12, expGain: 24, damage: 360 },
};
const prep = V.prepOptions(prepF);
ok(prep.length === 4 && prep[0].id === 'none', '战前卡：默认一张直接开打 + 三把打法');
ok(prep[1].sub.indexOf('本层一次') >= 0 && prep[1].sub.indexOf('55%') >= 0, '格挡卡写明额度与压到 55%');
ok(prep[2].sub.indexOf('此后 4 场') >= 0 && prep[2].sub.indexOf('−15%') >= 0, '架盾卡写清「此后 N 场」与比例');
ok(prep[3].sub.indexOf('多掉 40 血 · 经验 12→24') >= 0,
  `缠斗卡写清多掉多少、换到多少经验（实测「${prep[3].sub}」）`);
// 2026-12-12 10:1x（加练·游戏性焦点C）：两张格挡卡各自带 `save` ＝「这张卡一共省多少血」，
// 自动战备只比这个数。架盾的账里含本层余下场次（引擎 floorThreat 的 total，已排除正在打的这只），
// 单场挡的账里只有这一场——两张卡同一口径，玩家与系统读的是同一笔。
ok(prep[1].save === 144 && prep[2].save === 48,
  `格挡卡省白打−格挡(320−176=144)、架盾卡没给余下合计时只报这一场(320−272=48)（实测 ${prep[1].save} / ${prep[2].save}）`);
const prepRest = V.prepOptions(Object.assign({}, prepF, { restTotal: 900 }));
ok(Math.round(prepRest[2].save) === 183,
  `架盾卡把余下 4 只（合计 900 白打）的账也算进来：48 + 0.15×900 = 183（实测 ${Math.round(prepRest[2].save)}）`);
ok(prepRest[2].sub === prep[2].sub,
  '把余下合计喂进来也不改卡面字数（账进 save，卡面仍只写「此后 N 场 · 每场 −15%」）');
ok(/guardModel\(\{[^}]*spreadScale:\s*o\.guard\.scale/.test(stripComments(viewSrc))
  && /每场 −\$\{gm\.pct\}%/.test(stripComments(viewSrc)),
  '卡面上的架盾比例只有一个来源（guardModel 的 pct，喂的是引擎 blockSpreadScale）——不许在卡面再算一遍');
// 2026-11-30 05:xx 加练·游戏性焦点C：只给「×2」不够——倍数没有绝对量，玩家比不出这一场值不值
// （实测兑换率跨层 0.20 → 3.46 经验/血，17 倍）。卡面必须同时给两端绝对值，纯倍数写法判红。
ok(prep[3].sub.indexOf('×') < 0, '缠斗卡不再只给倍数（要 A→B 的绝对经验）');
const prepWide = V.prepOptions(Object.assign({}, prepF, {
  tangle: { extra: 1234, mult: 2, exp: 260, expGain: 520, damage: 3600 },
}));
ok(prepWide[3].sub.length <= 24,
  `三位数经验 + 四位数血也单行放得下（实测 ${prepWide[3].sub.length} 字 / 上限 24：「${prepWide[3].sub}」）`);
// 卡片副标题的统一口径（2026-11-25 06:5x 加练·游戏性焦点D）：四张卡里只有缠斗那张此前是
// 「把战斗面板那一块剥掉标签当副标题」，于是它同时踩了三件事——emoji 与左侧线刻图标并存、
// 卡名在副标题里又念一遍（剥标签还把 `<b>缠斗</b><span>多挨一轮` 粘成「缠斗多挨一轮」）、
// 「+40 血」用加号指向**掉的血**（同一张卡右边写着「−360」）。三条各钉一条，谁再抄整句就红。
const prepSubs = prep.map((x) => x.sub);
ok(!prepSubs.some((s) => /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(s)),
  '战前卡副标题里不出现 emoji（图标只走左边那枚线刻，彩色卡通会抢焦点）');
ok(!prepSubs.some((s, i) => s.indexOf(prep[i].name.split(' · ')[0]) >= 0),
  '副标题不重复卡名（卡名已经说了「缠斗 / 格挡 / 架盾」，副标题只补账）');
ok(!prepSubs.some((s) => /[+＋]\s*\d+\s*血/.test(s)),
  '掉血的数不许用加号（同一张卡右边是「−N」，加号读起来像回血）');
ok(prep[3].sub.indexOf('多挨一轮') < 0, '副标题不重复卡名的后半句（卡名已经是「缠斗 · 多挨一轮」）');
// 副标题一行放得下：430 宽下 `.po-main i` 是单行（架盾卡 24 字是实测上限），
// 多一个词就折成两行、四张卡高度不齐——长度也算契约，不然「写清楚」会一路写到折行为止。
ok(prepSubs.every((s) => s.length <= 24),
  `四张卡的副标题都单行放得下（最长 ${Math.max.apply(null, prepSubs.map((s) => s.length))} 字 / 上限 24）`);
ok(V.prepOptions(Object.assign({}, prepF, { hasBlock: false })).length === 3, '不会格挡时不摆格挡卡');
// 战前面板的「上次打这一种」：只说发生过的事（打法 + 实际掉血），没有就不出现
ok(V.lastTacticLine(null) === '', '没有上次记录时不写记忆行');
const lastB = V.lastTacticLine({ p: 'b', d: 176 });
ok(lastB.indexOf('格挡') >= 0 && lastB.indexOf('176') >= 0, '记忆行写出上次的打法与掉血');
ok(V.lastTacticLine({ p: 'n' }).indexOf('直接打') >= 0, '没有掉血数时只写打法');
// 记忆行的身份口径（2026-11-25 16:2x 加练·叙事）：引擎按**怪种**存 `flags['tac_' + ch]`，
// 而同一只怪被打死就从图上消失、永远不会再遇见 ⇒「上次对这只」每次出现时指的都是**另一只**，
// 最刺眼的是后半塔（无面者第 8–13 层各一只，玩家在第 12 层读到的却是第 8 层那只的成绩）。
// 这行是「塔记着你是怎么打的」这条主题唯一的出口，说错身份比不说更糟。
ok(lastB.indexOf('这一种') >= 0 && !/这一?只/.test(lastB),
  `记忆行说的是「这一种」而不是「这只」（实测「${lastB}」）`);
ok(stripComments(viewSrc).indexOf('上次对这只') < 0,
  'view.js 里不再出现「上次对这只」（说错身份的那份文案）');
ok(V.prepOptions(Object.assign({}, prepF, { nonTrivial: false, floor: 0 })).length === 1, '杂兵小架只留「直接开打」');
// 锁芯开场那一句读数（2026-11-26 加练·叙事）：地图上四段章色弧是锁环系统唯一的现场读数，
// 而这一屏是锁环篇的收口。三件事各钉一条：数要说对、旧档不许说谎、文案只许有一份。
const CHN = ['零', '一', '两', '三', '四'];
ok([0, 1, 2, 3, 4].every((n) => typeof V.coreRingLine(n) === 'string' && V.coreRingLine(n).length > 10),
  '锁环 0~4 五档都有话（不出现空白旁白）');
ok(new Set([0, 1, 2, 3, 4].map((n) => V.coreRingLine(n))).size === 5, '五档文案互不相同（数不同就念不同的话）');
ok([1, 2, 3, 4].every((n) => V.coreRingLine(n).indexOf(CHN[n] + '道') >= 0),
  '每一档都念出真实数目（一道/两道/三道/四道）');
ok(V.coreRingLine(4).indexOf('都亮着') >= 0 && V.coreRingLine(0).indexOf('全是暗的') >= 0,
  '满环说「都亮着」、零环说「全是暗的」');
ok(V.coreRingLine(0).indexOf('都亮着') < 0,
  '旧档零锁环时不写「四道都亮着」（v2.0 存档迁上来 rings=[] 会当场成假话）');
// 2026-11-26 03:4x 追认（第二节「新零件追认」）：上一轮那句旁白让人「低头看脚下」，
// 而这一屏是 `KEY_SCENE.core → core.webp` 的不透明 CG（`.bd-shot` z-index:1）——那一刻画面上
// 只有石阶与神龛，脚下什么也没有。两条钉住：①不许再指地面；②必须指向画面上真有的东西（石头）。
{
  const RING = [0, 1, 2, 3, 4].map((n) => V.coreRingLine(n));
  ok(RING.every((t) => !/脚下|低头|地面|脚边/.test(t)),
    '锁环五档都不许让人低头看地面（锁芯那一屏是不透明 CG，地面被盖住——说了玩家也看不到）');
  ok(RING.every((t) => t.indexOf('石头') >= 0),
    '锁环五档都从石头说起（CG 与地图上都在的东西；指向画面里没有的位置就是假话）');
}
ok(V.coreRingLine(9) === V.coreRingLine(4) && V.coreRingLine(-3) === V.coreRingLine(0)
  && V.coreRingLine(undefined) === V.coreRingLine(0) && V.coreRingLine('2') === V.coreRingLine(2),
  '越界/负数/未定义/字符串都收到 0~4 之间（数组末位与首档不越界）');
ok(/View\.coreRingLine\(Engine\.rings\(\)\.length\)/.test(mainSrc),
  '锁芯开场按 Engine.rings() 的真实枚数取句（不许写死一句）');
ok(stripComments(mainSrc).indexOf("playStory('core')") < 0,
  '锁芯不再直接 playStory(\'core\')（那样就绕开了读数那一句）');
ok(storySrcTop.indexOf('四道弧') < 0,
  'story.js 的静态稿里不出现「四道弧」（读数只许有一份实现）');
// 「只有格挡能活」的那一场（blockSave）：这一档里引擎会强制替玩家挡（main 的 autoBlock），
// 所以「直接开打」写着「撑不住」却没有对应后果、「缠斗」的多挨一轮与经验也拿不到（格挡优先）。
// 两张撤掉，只留真能走的两条路——焦点A：卡上承诺的后果必须是真的发生的那一个。
const prepSave = V.prepOptions(Object.assign({}, prepF, { blockSave: true, hp: 200 }));
ok(prepSave.length === 2 && prepSave[0].id === 'block' && prepSave[1].id === 'guard',
  `残血那一场只摆格挡/架盾（实得 ${prepSave.map((x) => x.id).join(',')}）——不摆点了也不会照做的「直接开打」「缠斗」`);
ok(prepSave[0].dmg === 176 && prepSave[0].dmg < 200, '残血那一场格挡卡写的承伤是真实会发生的那个数（不是撑不住的白打数）');
ok(V.prepOptions(Object.assign({}, prepF, { blockSave: true, guard: null })).length === 1,
  '残血且还没到架盾的层：只剩格挡一张卡（自动战备就选它，不再有「一张卡也要确认」的屏）');
ok(/blockSave:\s*!!pred\.blockSave/.test(stripComments(mainSrc)),
  'main.js 把 pred.blockSave 传进 View.prepOptions（不传则上面两条分支永远走不到＝死代码）');
// 2026-11-26 04:0x 自检轮：战前面板是「必须选一个」的屏（路遇 / 祭坛 / 锁芯门同类），Esc 故意不响应；
// 而全站其它浮层的 Esc 一律是「关掉」。原先这里把 Esc 绑成第一张卡（直接开打 = 承伤最大），
// 等于在「取消」的肌肉记忆上挂了最贵的动作，且面板上从不写这个键。两条钉住。
ok(stripComments(mainSrc).indexOf('pickPrepByKey(1)') < 0,
  '战前面板不再把 Esc 等同第一张卡（取消键不许绑定「直接开打」这个最贵的打法）');
{
  const branch = (stripComments(mainSrc).match(/prepOverlay\.classList\.contains\('show'\)\)\s*\{[\s\S]{0,200}?\n      \}/) || [''])[0];
  ok(branch.length > 0 && branch.indexOf('Escape') < 0,
    '战前面板的键盘分支里没有 Escape（必须选择的屏与路遇 / 祭坛 / 锁芯门同一条口径）');
}
// 节奏预算的执行点（2026-11-25 变体 6 节奏审计 + 2026-11-28 用户改口径）：
// 11-24 那版面板是**每场战斗**都要过的一屏，所以只用 `opts.length > 1` 挡；11-28 起正式流程
// 完全不弹（撞怪直接开打，打法交给右侧「战备罗盘」开关），面板只剩截图/探针一条路——
// 因此两个条件必须同时在场：`opts.length > 1`（否则会摆一屏只有一个按钮的确认页）
// 与 `__prepAuto === false`（否则又把每场选择装回玩家面前）。
ok(/opts\.length\s*>\s*1\s*&&\s*window\.__prepPanel\s*===\s*true/.test(stripComments(mainSrc)),
  '战前面板只在 opts.length > 1 且探针显式要求（__prepPanel === true）时才装配——正式流程一场都不弹');
ok(/Settings\.autoPrep\s*&&\s*s\.flags\s*&&\s*s\.flags\.relic_tactic/.test(stripComments(mainSrc))
  && /View\.autoPickTactic\(opts/.test(stripComments(mainSrc)),
  '买了战备罗盘且开关开着时，撞怪自动挑打法（自动战斗的唯一入口）');
// 前提（2026-11-24 焦点A 第 2 段）：战前卡里不会出现「点了必死」的一张——这是 openPrep 里
// 把「撑不住 / disabled」那一档删掉的前提。三条各由一处保证：①「直接开打」只在白打能活时出现
// （blockSave 时 View 撤卡，上面两条守着）②格挡/架盾永远比白打便宜 ③缠斗在引擎 tangleInfo 里
// 就把「缠完会死」滤掉（engine-test「缠完会死时不给缠斗选项」）。任一处破了这条先红，
// 那时必须把红字与 disabled 补回来——不许摆一张点了必死、又没有二次确认的卡。
ok(prep[1].dmg < prep[0].dmg && prep[2].dmg < prep[0].dmg,
  '格挡/架盾永远比白打便宜（比例 <1 破了，面板就会摆出一张会致死的卡）');

// ---------- 自动战备（2026-11-28，用户口径：撞怪直接打，买了罗盘才自动挑） ----------
// 这组测的是「系统替你按哪一张卡」：额度（每层 1–2 次）比血量更稀缺，见怪就挡等于浪费；
// 缠斗明确要多掉血，自动策略不碰它。所有入参 dmg 都是 View.prepOptions 已算好的数（同源）。
//
// 2026-12-12 10:1x 加练·游戏性焦点C：**「架盾 vs 单场挡」改成比账，不再比场次**。
// 旧断言背的是「本层余下 ≥ 4 场就架盾」，那个 4 是照 0.55 档凑的硬编码，错两处：
//   ①盾谱把单场挡压到 0.42（临界变余 3 场）、断刃之环压到 0.32（临界变余 4 场）⇒ 同一常数在三个档里错两档；
//   ②它只数场次、不看每场多贵 ⇒ **Boss 层也架盾**：碑魔白打 792 时架盾省 0.15×(792+160)=143，
//     而集中挡省 0.45×792=356，自动战备把整层唯一那次额度花在了最不该摊平的一层。
// 现在两张卡各自带 `save`（这张卡一共省多少血，View.prepOptions 现算），这里只比两个数。
{
  const mk = (arr) => arr.map(([id, dmg, save, rest]) => ({ id, dmg, save, rest: rest || 0 }));
  const pick = (arr, f) => V.autoPickTactic(mk(arr), f || { maxHp: 1000 });
  ok(pick([['none', 40], ['block', 22, 18]]) === 'none',
    '承伤不到生命上限 8% 的杂兵战不花格挡额度（额度留给硬仗）');
  ok(pick([['none', 300], ['block', 165, 135]]) === 'block',
    '没有架盾可用时用单场挡（0.55 比白打省）');
  ok(pick([['none', 300], ['block', 165, 135], ['guard', 255, 180, 5]]) === 'guard',
    '本层余下一屋子杂兵（合计 900 白打）时架盾更省：省 180 > 单场 135');
  ok(pick([['none', 300], ['block', 165, 135], ['guard', 255, 67, 2]]) === 'block',
    '余下只有 2 只便宜货时仍用单场挡：架盾只省 67，比 135 少——按账比就不必再背「几场」');
  // 这条是本轮修的 bug 本身：Boss 白打 792、本层余 4 只杂兵（合计 160）——
  // 旧规则（rest=4 ≥ 4）在这里选架盾，正确的账是集中挡多省 213。
  ok(pick([['none', 792], ['block', 435, 356], ['guard', 673, 143, 4]], { boss: true, maxHp: 1000 }) === 'block',
    '★Boss 层不许自动架盾：最贵那一场集中挡省 356，摊平整层只省 143');
  ok(pick([['none', 300], ['block', 165, 135], ['guard', 255, 135, 3]]) === 'block',
    '两张卡省得一样多时选单场挡（架盾会把额度烧在没算到的场次上，打平就选窄的那张）');
  ok(pick([['block', 165, 135], ['guard', 255, 180, 5]], { blockSave: true, maxHp: 1000 }) === 'block',
    '「只有格挡能活」的那一场必须挡——架盾 0.85 可能撑不住，不许拿命省额度');
  ok(pick([['none', 300]]) === 'none', '没有格挡/架盾可用时直接开打（不摆空决定）');
  ok(pick([['none', 300], ['block', 165, 135], ['tangle', 380]]) === 'block',
    '缠斗不进自动策略（多掉血换经验是「赌」，替玩家赌、输了算谁的）');
  // 卡片上没有 save（探针只摆卡）时退回「有架盾就架盾」——不再有一枚写死的场次阈值
  ok(V.autoPickTactic([{ id: 'none', dmg: 300 }, { id: 'block', dmg: 165 }, { id: 'guard', dmg: 255 }],
    { maxHp: 1000 }) === 'guard',
  '卡上没带账时仍能挑（退回「有架盾就架盾」，架盾本身就要求本层余 ≥ 2 只）');
  const vs = stripComments(viewSrc);
  ok(vs.indexOf('AUTO_GUARD_REST') < 0 && !/rest\s*\|\|\s*0\)\s*>=\s*\d/.test(vs),
    '自动战备里不再有「余下 ≥ N 场」的硬编码阈值（阈值随盾谱/断刃变，写死必错一档）');
  ok(/guard\.save\s*>\s*block\.save/.test(vs),
    '架盾与单场挡按各自省的血压比较（不按场次）');
  const ms = stripComments(mainSrc);
  ok(/autoPrep:\s*true/.test(ms) && /get autoPrep\(\)\s*\{\s*return data\.autoPrep !== false/.test(ms),
    '开关默认开、存在设置里（买了罗盘的人要的就是「别再问我」）');
  ok(/el\.autoPrep\.hidden\s*=\s*!owned/.test(ms) && /relic_tactic/.test(ms),
    '开关只在持有战备罗盘时出现（没买神器的人不该看见一个按了没用的控件）');
}

// 战前面板的提示行：首遇必须有归属（2026-11-24 22:4x 加练·叙事）
// 11-20 定的口径是「无主语的系统文案会被读成怪自己开口，引导必须有归属（烛 / 秤 / 塔灵）」，
// 而战前面板原先只有一句系统口吻。这里守两件事：首遇那版由烛开口、键位上限两版都随卡片数走。
const prepFirst4 = V.PREP_FIRST(4);
ok(prepFirst4.indexOf('精灵：') === 0, `首遇那一次由精灵开口（实测「${prepFirst4}」）`);
ok(prepFirst4.indexOf('1–4') >= 0 && V.PREP_FIRST(2).indexOf('1–2') >= 0,
  '首遇那版也带键盘入口，且上限随卡片数走（写死 1–4 会在两张卡时教出按不动的键）');
ok(prepFirst4.indexOf('不再改') >= 0, '首遇那版仍说清「定下就不能改」（规则不许只在第二版里）');
ok(V.PREP_HINT(4).indexOf('烛：') < 0 && V.PREP_HINT(4).indexOf('1–4') >= 0,
  '之后那版退回通用提示行（不再请人复述同一句），键盘入口仍在');
ok(stripComments(mainSrc).indexOf('选一种打法再开打') < 0
  && mainSrc.indexOf('View.PREP_FIRST') >= 0 && mainSrc.indexOf('View.PREP_HINT') >= 0
  && mainSrc.indexOf("Tips.mark('prepfirst')") >= 0,
  '提示行两版只在 view.js 定义（装配段不许再抄一份文案），首遇标记走 Tips.mark 一次性');
// 触屏那一版（2026-12-04 自动轮）：键位只在有键盘的设备上写，触屏读到的是做不出反应的死句。
// 三件都要守：①没有「按」字 ②该说的规则一个字不少 ③装配侧真的按输入能力分流了。
ok(V.PREP_FIRST(4, false).indexOf('按') < 0 && V.PREP_HINT(4, false).indexOf('按') < 0,
  `触屏不写键位（实测「${V.PREP_FIRST(4, false)}」/「${V.PREP_HINT(4, false)}」）`);
ok(V.PREP_FIRST(4, false).indexOf('不再改') >= 0 && V.PREP_HINT(4, false).indexOf('决定之后这一场不再改') >= 0
  && V.PREP_FIRST(4, false).indexOf('精灵：') === 0,
  '触屏版只是少了键位一句，归属与「定下不改」的规则仍在');
// 触屏版必须留一个动词：删掉「或按 1–N」后若只剩规则，第一次撞怪的人读完不知道要动手指
// （2026-12-04 换视角诊断抓到的就是这条）。桌面版靠「或按 1–N」暗示可选，触屏没有这句。
ok(V.PREP_FIRST(4, false).indexOf('点一张卡') >= 0 && V.PREP_FIRST(4, false).indexOf('按') < 0,
  '触屏版把省下的字换成一个动词（点一张卡），不是只留一句规则');
ok(V.PREP_FIRST(4, true).indexOf('1–4') >= 0 && V.PREP_FIRST(4).indexOf('1–4') >= 0,
  '有键盘时照旧写键位（默认值＝有键盘，桌面与 Node 单测不受影响）');
ok(/const canKeyHint = \(\) => \{[\s\S]{0,400}?pointer:fine/.test(stripComments(mainSrc))
  && /View\.PREP_(FIRST|HINT)\(opts\.length, canKeyHint\(\)\)/.test(stripComments(mainSrc))
  && /canKey: canKeyHint\(\)/.test(stripComments(mainSrc)),
  '装配侧按输入能力分流（战前两版 + 回响三选一同时给）');

// ---------- 结算两页（败局 / 胜局）的标签与履历 ----------
// 这一屏曾经同一个数有两个口径：层数（引擎 0 基 / 文案 1 基）、章回响分母（手写 4）、
// 塔印名（两页各取一次）。搬进 view.js 之后这些口径只剩一处，下面的断言直接盯它们。
const vows = {
  none: { name: '不立誓', emoji: '○' },
  mercy: { name: '慈悲之誓', emoji: '🕊' },
  greed: { name: '贪婪之誓', emoji: '💰' },
  ascetic: { name: '苦行之誓', emoji: '🥀', ember: 90 },
  nameless: { name: '无名之誓', emoji: '▨', ember: 120 },
};
const blankMem = () => ({ runs: 3, endings: { plain: 1 }, vowWins: { mercy: 1 }, fullChapters: 2, heartTaken: 1, heartLeft: 0, deepest: 7, fastest: 300, bestSeal: 'name', falls: 2, lastFallFloor: 4, marginCounts: { A: 1 }, marginBest: 'A', floorBase: 1 });
const memOf = (over) => Object.assign(blankMem(), over || {});

// 层数口径（2026-11-29 04:0x 收口）：本层**不再自带**换算——齿塔接在 13..21，`f0 + 1` 在主塔上
// 碰巧等于塔内层号、在齿塔上给出 14..22 这第三种数。depth 一律由调用方用 D.depthText() 算好再进来。
ok(typeof V.floorNo === 'undefined', 'view.js 不再自带层号换算（只有 data.js 一处）');
ok(V.CHAPTERS === 4, '章数常量只此一处（回响分母不再手写 4）');

// 败局标签：6 行，深度照调用方给的 depth 原样写
const ds = V.deathStatsModel({ foe: '墨妖', depth: '锈塔 第 1 层', sealName: '折戟', kills: 3, vowName: '慈悲之誓', time: 125 });
ok(ds.length === 6, '败局标签六行（倒在/深度/塔印/击杀/誓约/用时）');
ok(ds.map((r) => r.label).join(',') === '倒在,深度,塔印,击杀,誓约,用时', '败局标签顺序与文案不变');
ok(ds[1].value === '锈塔 第 1 层', '深度原样写 depth（塔名 + 塔内层号）');
ok(V.deathStatsModel({ depth: '无名塔 第 4 层', floor0: 4 }).map((r) => r.value)[1] === '无名塔 第 4 层',
  '给了 depth 就以 depth 为准，floor0 不再参与换算（防回退到 s.floor+1）');
ok(V.deathStatsModel({}).map((r) => r.value)[1] === '塔里', '没给 depth 时写「塔里」（不拿索引 +1 编一个数）');
ok(V.deathStatsModel({}).map((r) => r.value)[0] === '塔里', '没有怪物名时写「塔里」（不写 undefined）');
ok(ds[5].value === '2分5秒', '用时口径与榜单同源');
ok(V.deathStatsModel({}).map((r) => r.value)[4] === '不立誓', '誓约缺省是「不立誓」');

// 深度文案的唯一出口：D.depthText = 「塔名 第 N 层」（塔内层号，与 HUD 同一个数）
// 03:3x 收口：此前吐「第 30 层 · 无名塔」＝四塔合计进度号 + 塔名。玩家刚在 HUD 看到「第 4 层」，
// 结算页告诉他「第 30 层」，同一层两个说法；这一组把「塔名 + 塔内层号」钉死。
const DM = (() => {
  const vm = require('vm');
  const w = {};
  vm.runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: w });
  return w.GAME_DATA || {};
})();
ok(typeof DM.depthText === 'function', 'data.js 提供 depthText（战绩类层号唯一出口）');
ok(DM.depthText(0) === '锈塔 第 1 层' && DM.depthText(5) === '灰塔 第 1 层' && DM.depthText(13) === '钟塔 第 1 层',
  '三座齿塔各自的第 1 层：塔名各自不同，层号都是 1（不是进度号 1/6/14）');
ok(DM.depthText(26) === '无名塔 第 1 层' && DM.depthText(45) === '无名塔 第 20 层', '主塔起于进度 27、塔顶是塔内第 20 层');
ok(DM.depthText(29) === '无名塔 第 4 层' && DM.depthText(29).indexOf('第 30 层') < 0,
  '主塔第 4 层读「无名塔 第 4 层」，不再吐「第 30 层」（与 HUD 同一个数）');
ok(DM.depthText(13) === DM.floorLabel(DM.progressNo(13)) && DM.depthText(30) === DM.floorLabel(DM.progressNo(30)),
  'depthText 只是 floorLabel 的转接，换算不另算一份');
// 边界（2026-12-03 03:5x）：非整数不许换塔。`towerOf` 靠 `indexOf` 找塔，3.7 一座都找不到 ⇒ 兜底成最后一座，
// 于是 floorLabel(3.7) 曾经吐「无名塔 第 -22.3 层」（塔名错 + 负层号 + 小数三层错）。
ok(DM.floorLabel(3.7) === '锈塔 第 3 层' && DM.floorLabel(13.9) === '灰塔 第 8 层',
  'floorLabel 先取整再换算（3.7＝进度第 3 层锈塔，不许滑到最后一座塔）');
ok(DM.depthText(3.7) === '锈塔 第 4 层' && DM.depthText(13.9) === '钟塔 第 1 层',
  'depthText 先取整再转（0 基 3.7 → 第 4 层）');
ok(DM.depthText(NaN) === '' && DM.depthText(-1) === '' && DM.depthText(undefined) === '',
  '非数字/负数给空串（`NaN || 0` 会编出「锈塔 第 1 层」，宁可少一个数）');

// 胜局标签：13 行，集齐盾谱 +1
const ws = V.winStatsModel({
  ending: 'true', sealName: '无痕', level: 18, atk: 120, def: 96,
  finalHp: 400, finalMaxHp: 500, curHp: 400, kills: 40, relics: '灯 尺', rings: '刻刀 时辰',
  echoDone: 4, heart: 'left', vowName: '慈悲之誓', steps: 612, time: 512,
});
ok(ws.length === 13, '胜局标签十三行（不含盾谱）');
ok(V.winStatsModel({ signed: true, curHp: 1, finalHp: 1, finalMaxHp: 1 }).length === 14, '集齐盾谱多一行签名');
const row = (rows, label) => rows.find((r) => r.label === label).value;
ok(row(ws, '结局') === '第六个名字' && row(ws, '章回响') === '4/4 章', '结局与章回响按同一套常量拼');
ok(row(ws, '剩余生命') === '400 / 500' && ws.find((r) => r.label === '剩余生命').sub === '决战结束时',
  '血量相同只标「决战结束时」');
const ws2 = V.winStatsModel({ finalHp: 400, finalMaxHp: 500, curHp: 460 });
ok(ws2.find((r) => r.label === '剩余生命').sub === '决战结束时（现 460）', '之后买药回血要标「现」以免与难度基准对不上');
ok(row(V.winStatsModel({ curHp: 333 }), '剩余生命') === '333', '没有决战读数时只写当前血');
ok(row(V.winStatsModel({ heart: 'taken' }), '塔心') === '带走' && row(V.winStatsModel({ heart: 'left' }), '塔心') === '留下'
  && row(V.winStatsModel({}), '塔心') === '未至', '塔心三种状态');
ok(row(V.winStatsModel({}), '攻击 / 防御') === '0 / 0', '攻防缺值不写 NaN');
ok(row(V.winStatsModel({}), '遗物') === '无' && row(V.winStatsModel({}), '锁环') === '无', '没拿东西时写「无」');

// 「塔的记忆」：两页共用一套，败局 5 行 / 胜局 6 行（多一行决战余裕）
const memIn = (mode, over) => Object.assign({ mode, floorNow: 5, mem: memOf(over), vows, ember: 10, hasVow: () => false }, {});
const md = V.memModel(memIn('death'));
const mw = V.memModel(memIn('win'));
ok(md.items.length === 5 && mw.items.length === 6, '败局履历 5 行、胜局 6 行');
ok(md.items[0].includes('最远第 7 层') && md.items[0].includes('进塔 3 次'), '最远层与进塔次数');
ok(V.memModel(memIn('death', { deepest: 2 })).items[0].includes('最远第 5 层'), '本局比纪录更深时取本局');
ok(md.items[4] === '💀 折戟 ×2 · 上次倒在第 4 层', '「上次倒在第 N 层」不再偏 1（账本已是 1 基）');
// 层号说人话（2026-12-02 21:2x）：`deepest` / `lastFallFloor` 存总进度号 1–46，而玩家只在 HUD 上
// 见过「塔名 + 塔内层号」。履历此前直接报进度号 —— 同一局在榜上写「无名塔 第 4 层」、在履历里写
// 「最远第 30 层」。换算只许在 data.js 一处，View 只负责造句（注入式，不注入退回旧刻度）。
const labOf = (p) => `测塔 第 ${p} 层`;
const mlab = V.memModel(Object.assign({}, memIn('death'), { floorLabel: labOf }));
ok(mlab.items[0].includes('最远 测塔 第 7 层') && mlab.items[0].indexOf('最远第') < 0,
  '履历「最远」走注入的 floorLabel，不再把进度号当层号报');
ok(mlab.items[4] === '💀 折戟 ×2 · 上次倒在 测塔 第 4 层', '「上次倒在」同一口径（塔名 + 塔内层号）');
// 同一块面板不许两个刻度（2026-12-02 22:4x 自检）：items 那两句 21:2x 已改人话，
// 但 goals 第一句「这次倒在了第 N 层」漏改 —— 破纪录那一局恰好同一层写两个数（第 30 层 / 无名塔 第 4 层）。
ok(mlab.goals[0] === '这次倒在了测塔 第 5 层——下一局从这里再往上',
  '败局目标第一句与履历同刻度（注入 floorLabel 后不再冒进度号）');
ok(md.goals[0] === '这次倒在了第 5 层——下一局从这里再往上' && md.goals[0].indexOf('undefined') < 0,
  '没注入换算时退回旧刻度，不许吐出空塔名');
ok(V.memModel(Object.assign({}, memIn('death'), { floorLabel: () => '' })).items[0].includes('最远第 7 层'),
  '换算拿不到值时退回旧刻度，不许把句子吐成「最远 」');
// 只钉 `memInput` 那一块：`floorLabel: D.floorLabel` 在榜那边也有一处（boardModel），
// 拿全库 indexOf 判会被那一处兜成绿——变异验过（撤掉 memInput 的注入，全库判仍绿）。
const memInputSrc = (stripComments(mainSrc).match(/const memInput = [\s\S]{0,200}?\}\)/) || [''])[0];
ok(memInputSrc.indexOf('floorLabel: D.floorLabel') > 0, '履历的换算由 memInput 注入（View 不许自己抄一份换刻度）');
ok(stripComments(mainSrc).indexOf('最远第 ') < 0 && stripComments(mainSrc).indexOf('上次第 ') < 0,
  '首页与破纪录不再手拼「第 N 层」——进度号必须过 D.floorLabel');
ok(V.memModel(memIn('win', { falls: 0 })).items.length === 5, '没折过戟的胜局不念折戟行');
ok(mw.items[5] === '决战余裕最好 A · A×1', '决战余裕最好一档 + 分档计数');
ok(V.memModel(memIn('win', { marginBest: '', marginCounts: {} })).items[5] === '决战余裕最好 尚未记录', '从没通关过的档位写「尚未记录」');
ok(md.items[2] === '结局：铁与霜 ×1 · 第六个名字 ×0', '双结局分列');
ok(md.items[3].includes('2/4 章') && md.items[3].includes('带走×1 留下×0'), '回响与塔心取舍');
ok(md.items[1].includes('留名'), '最好的塔印翻成人话（不留 raw id）');

// 下一局目标：败局第一句必须是「从哪再开始」
ok(md.goals[0] === '这次倒在了第 5 层——下一局从这里再往上', '败局第一条是本次倒下的层');
ok(md.goals.length <= 3, '目标最多三条（面板放不下更多）');
ok(V.memModel({ mode: 'death', floorNow: 4, mem: memOf(), vows, ember: 10, hasVow: () => true }).goals.some((g) => g.includes('再攒')) === false,
  '誓约都已解锁时不再催「再攒」（hasVow 恒真）');
const lockedGoal = V.memModel({ mode: 'death', floorNow: 3, mem: memOf({ fullChapters: 4 }), vows, ember: 10, hasVow: () => false });
ok(lockedGoal.goals[1] === '再攒 80 ✦ 解锁「苦行之誓」', '未解锁誓约按「差多少余烬」报数（90-10）');
ok(lockedGoal.lockedVow === 'ascetic', '锁着的誓约 id 一并交给 UI（层灯那行要不要出现靠它）');
ok(V.memModel({ mode: 'death', floorNow: 3, mem: memOf(), vows, ember: 95, hasVow: () => false }).goals[1]
  .indexOf('已可解锁') > 0, '够余烬时改口「已可解锁」而不是「再攒 0」');
ok(md.goals.some((g) => g.includes('回响拿满')), '回响没满时给一条推进目标');
const fullCh = V.memModel({ mode: 'death', floorNow: 6, mem: memOf({ fullChapters: 4, endings: { true: 1, plain: 1 } }), vows, ember: 300, hasVow: () => true });
ok(fullCh.goals.length === 1, '全收集后只剩「本次倒在哪」一条（不许硬凑三条）');
// 胜局：目标里要有誓约、决战余裕 S、塔心另一条路
const wg = mw.goals;
ok(wg.some((g) => g.includes('拿一次决战余裕 S')), '没拿过 S 时把避战流钉进目标');
const heartOnly = V.memModel({ mode: 'win', floorNow: 13, vows, ember: 300, hasVow: () => true,
  mem: memOf({ marginCounts: { S: 1 }, marginBest: 'S', heartTaken: 1, heartLeft: 0, fullChapters: 4, endings: { true: 1, plain: 1 }, vowWins: { mercy: 1, greed: 1, ascetic: 1, nameless: 1 } }) });
ok(heartOnly.goals.length === 1 && heartOnly.goals[0] === '把塔心石留下一次', '塔心只做过一种选择时催另一种（且不挤掉别人的条目）');
// 全收集的胜局：四个条件都不成立时目标真的清空（不硬凑三条凑数）
const allDone = V.memModel({
  mode: 'win', floorNow: 13, vows, ember: 300, hasVow: () => true,
  mem: memOf({ marginCounts: { S: 2 }, marginBest: 'S', heartTaken: 1, heartLeft: 1, fullChapters: 4, endings: { true: 1, plain: 1 }, vowWins: { mercy: 1, greed: 1, ascetic: 1, nameless: 1 } }),
});
ok(allDone.goals.length === 0, '全收集的胜局目标清空（空面板比硬凑一条更诚实）');
ok(allDone.lockedVow === null, '誓约都解锁后不再有锁定项（层灯那行才该出现）');
ok(md.note === '塔收起了你的名字，但位置还留着。' && mw.note === '塔在等你回来——为了上面这些。', '两页结尾那句话随 mode 走');

// 老档层数口径迁移：从没赢过 = 全部来自败局 → 整份账少 1，补上；赢过则不动（可能已是 1 基）
const oldA = V.migrateFloors({ runs: 3, endings: {}, deepest: 2, falls: 1, lastFallFloor: 2 });
ok(oldA.deepest === 3 && oldA.lastFallFloor === 3 && oldA.floorBase === 1, '从没赢过的老档：两个层数各 +1');
const oldB = V.migrateFloors({ runs: 9, endings: { true: 1 }, deepest: 12, falls: 2, lastFallFloor: 4 });
ok(oldB.deepest === 12 && oldB.lastFallFloor === 5, '赢过的老档：deepest 不动（已是 1 基），折戟层仍 +1');
const fresh = V.migrateFloors({ runs: 0, endings: {}, deepest: 0, falls: 0, lastFallFloor: 0, floorBase: 1 });
ok(fresh.deepest === 0 && fresh.lastFallFloor === 0, '新档不迁移（blank 已带 floorBase）');
ok(V.migrateFloors(oldA).deepest === 3 && V.migrateFloors(oldA).lastFallFloor === 3, '迁移幂等（读两次不会越加越多）');
// 第二跳：主塔层号 1..13 → 总进度号 1..22（三齿塔上线）。榜与挑战码早已迁，履历漏了这一半。
// 判据与榜同一条：**能证明是老的**才迁。「赢过 + 13 层」只可能是老刻度的塔顶（新刻度赢一局就是 22）。
const pre22 = V.migrateFloors({ runs: 1, endings: { plain: 1 }, deepest: 13, falls: 0, lastFallFloor: 0, floorBase: 1 });
ok(pre22.deepest === 39 && pre22.scaleBase === 46, '老刻度的通关局（赢过 + 13 层）迁到 39（13→22→46 两次折算）');
ok(V.migrateFloors(pre22).deepest === 39, '46 刻度迁移幂等（带 scaleBase 后再读不动）');
ok(V.migrateFloors({ runs: 1, endings: {}, deepest: 7, falls: 1, lastFallFloor: 7, floorBase: 1 }).deepest === 7,
  '今天爬钟塔第 1 层（进度 7）原样不动');
ok(V.migrateFloors({ runs: 2, endings: {}, deepest: 13, falls: 0, lastFallFloor: 0, floorBase: 1 }).deepest === 13,
  '没赢过的 13 层判不出刻度 ⇒ 不动（宁可少迁，不许把新数据迁坏）');
ok(V.migrateFloors(null) === null && V.migrateFloors({}) !== null, '空入参不炸（{} 也能补默认字段）');

// ---------- 结算摘要（第五刀）：顶行 / 余烬明细 / 摘要条目与折叠 ----------
// 顶行胜局：五件事同源（结局 · 塔心 · 回响 N/4 · 遗物 · 锁环）
const wScore = V.endScoreModel({
  mode: 'win', seal: 'ward', sealName: '守灯', sealDesc: '灯还亮着。',
  ending: 'true', heart: 'taken', echoDone: 3, relicCount: 2, ringCount: 3, ember: 21,
});
ok(wScore.cls === 'ward' && wScore.name === '守灯', '胜局顶行读塔印 id 与名字');
ok(wScore.meta === '真结局 · 塔心带走 · 回响 3/4 · 遗物 2 · 锁环 3', '胜局顶行五件事一行写完');
ok(wScore.num === '✦ 21<small>余烬</small>' && wScore.title.indexOf('守灯') === 0 || wScore.title.includes('守灯'), '顶行带余烬数与悬停说明');
ok(V.endScoreModel({ mode: 'win', seal: 'rough', sealName: '未竟', ending: 'plain', echoDone: 0, relicCount: 0, ringCount: 0 }).meta
  === '普通结局 · 回响 0/4 · 遗物 0 · 锁环 0', '普通结局 + 没拿塔心石时不挂塔心那半句');
ok(V.endScoreModel({ mode: 'win', ending: 'true', heart: 'left', echoDone: 4 }).meta.indexOf('塔心留下') > 0, '塔心留下的写法');
ok(V.endScoreModel({ mode: 'win', echoDone: 4 }).meta.includes('回响 4/4'), '回响分母取 View.CHAPTERS，不写死 4 的第二份');
// 顶行败局：4 段预算（塔名留给标签行），层号是**塔内层号**——与同一屏的 endEpi / 深度标签同一个数
const dScore = V.endScoreModel({ mode: 'death', sealName: '折戟', sealDesc: '塔替你记下。', depth: '锈塔 第 1 层', depthTop: '第 1 层', kills: 7, time: 95, ember: 1 });
ok(dScore.cls === 'fall' && dScore.meta === '败局 · 第 1 层 · 击杀 7 · 用时 1分35秒', '败局顶行：塔内层号 + 用时分钟数（塔名不进顶行）');
ok(V.endScoreModel({ mode: 'death', depth: '无名塔 第 2 层', depthTop: '第 2 层', time: 40 }).meta.includes('第 2 层'),
  '败局主塔第 2 层照写塔内层号（不写四塔合计的 28）');
ok(V.endScoreModel({ mode: 'death', depth: '无名塔 第 2 层', depthTop: '第 2 层' }).meta.indexOf('无名塔') < 0,
  '顶行不带塔名（4 段预算），塔名只在标签行的「深度」里');
// 静态契约：死亡结算两处（顶行 + 标签）必须传 depth，且不许再传 floor0——
// 传 floor0 等于让 View 拿 0 基索引自己 +1，那正是「齿塔读出第 14 层」的入口。
ok(/endScoreModel\(\{\s*\n\s*mode: 'death'[^)]*depth: D\.depthText\(s\.floor\)/.test(mainSrc.replace(/\r/g, '')),
  '败局顶行传 depth: D.depthText(s.floor)');
ok(/mode: 'death'[\s\S]{0,260}depthTop: `第 \$\{D\.floorNo\(s\.floor\)\} 层`/.test(mainSrc.replace(/\r/g, '')),
  '败局顶行 depthTop 用 D.floorNo（塔内层号）——不许换回 progressNo，那会让同屏出现 30 与 4 两个数');
ok(/deathStatsModel\(\{\s*\n\s*foe:[^)]*depth: D\.depthText\(s\.floor\)/.test(mainSrc.replace(/\r/g, '')),
  '败局标签传 depth: D.depthText(s.floor)');
ok(!/mode: 'death'[\s\S]{0,200}floor0:/.test(mainSrc), '死亡结算不再传 floor0（层号换算只有 depthText 一处）');
// 码说明那一行（endCodeHint）此前**故意**留进度号，理由是与同屏标题一致；标题已改人话 ⇒ 这句也得跟。
// 判据取「码说明里不许出现 progressNo 拼出来的数」，防止回退。
ok(/codeHint\.textContent = `这串码记的是你倒在\$\{D\.depthText\(s\.floor\)\}/.test(mainSrc.replace(/\r/g, '')),
  '败局码说明与同屏同刻度（depthText），不再手拼进度号');
// 顶行排版契约：定性句必须独占整行。三件事挤一行（塔印 + 定性 + 余烬）时定性只剩 ~160px，
// 胜局折成「…遗物 2 ·／锁环 0」的孤儿行、败局把「用时 0秒」从数字中间劈开（tools/out/adsdeath.png 为证）。
// 这两条盯的是「结构」而不是像素：像素靠 6 张结算截图目检，结构在这里锁死，免得下次又被顺手改回一行。
ok((mainSrc.match(/class="es-top"><span class="es-grade/g) || []).length === 2, '两页（胜/败）都把塔印名与余烬收进 .es-top，定性另起一行');
ok(mainSrc.indexOf('<span class="es-meta">${score.meta}</span>\n      <span class="es-num">') < 0, '定性句不再夹在塔印名与余烬之间');
const endScoreCss = (cssSrc.match(/\.end-score \{[\s\S]*?\n\}/) || [''])[0];
ok(/flex-direction: column/.test(endScoreCss), '.end-score 竖排（上行塔印名+余烬，下行定性）');
ok(/\.es-top \{[^}]*justify-content: space-between/.test(cssSrc), '.es-top 把塔印名与余烬分到两头');
ok(/\.es-meta \{[^}]*word-break: keep-all/.test(cssSrc) && !/\.es-meta \{[^}]*flex: 1/.test(cssSrc),
  '.es-meta 独占整行且只在「 · 」处断行（数字不许跟单位分家）');
// 节奏守门（2026-11-26 06:5x 变体 6）：结算页是「≤4 个可交互元素」的顶格屏，
// 顶行这条定性句是**唯一还在长的**地方——从「结局 · 回响」一路加塔心、遗物、锁环长到 5 段，
// 才把 430 屏挤到折行。段数封顶后，下一件想上这行东西必须先挤掉一段，不能再靠换行解决。
ok(wScore.meta.split(' · ').length <= 5, '胜局顶行 ≤5 段（4/4 顶格屏，加东西只能换，不能靠折行）');
ok(dScore.meta.split(' · ').length <= 4, '败局顶行 ≤4 段');

// 余烬明细：合计与余额都由 before 算出来，渲染层不许再加一遍
const edm = V.emberDetailModel({ parts: [{ label: '走到结局', n: 5 }, { label: '念出第六个名字', n: 4 }], total: 9, before: 30 });
ok(edm.parts.length === 2 && edm.parts[1].html === '念出第六个名字 <b>+4</b>', '明细逐项带增量');
ok(edm.totalHtml === '合计 <b>+9</b>' && edm.balance === '✦ 30 → 39', '余额 = 落袋前 + 本局（不是随手拼两个数）');

// 空态（2026-11-27 加练·美术焦点B）：一件都没算上时，原来整行只剩「合计 +0」与「✦ 0 → 0」——
// 三个没名没姓的 0，玩家读不出「为什么是 0、差多少」。改成一句说清差几只，阈值与 emberModel 同源。
const edEmpty = V.emberDetailModel({ parts: [], total: 0, before: 12, killCount: 7, killStep: 10 });
ok(edEmpty.empty === true && edEmpty.note.indexOf('还差 3 只') > 0, '空态说清「还差几只才有一点」');
ok(edEmpty.balanceNow === '余额 ✦ 12' && edEmpty.balance.indexOf('✦ 12 → 12') === 0, '空态余额只报现值（0 → 0 那个箭头没有信息量）');
const edEmpty0 = V.emberDetailModel({ parts: [], total: 0, before: 0, killCount: 0, killStep: 10 });
ok(edEmpty0.note.indexOf('还没打够') > 0 && edEmpty0.note.indexOf('还差') < 0, '一只没打时不说「还差」（那会读成差一步就到手）');
const edHtmlEmpty = V.emberDetailHtml({ parts: [], total: 0, before: 12, killCount: 7, killStep: 10 });
ok(edHtmlEmpty.indexOf('eed-note') > 0 && edHtmlEmpty.indexOf('合计') < 0, '空态不出现「合计 +0」（那是把空态画成读数）');
ok(V.emberDetailHtml({ parts: edm.parts, total: 9, before: 30 }).indexOf('eed-sum') > 0, '非空态仍给合计与「之前 → 现在」');
// 单价只许一个来源：emberModel 算它、空态句子拼它也用它；view.js 里出现第二个 `/ 10` 即红
const vSrc = viewSrc;
ok(/EMBER_KILL_STEP\s*=\s*10/.test(vSrc), '击杀单价有唯一常量 EMBER_KILL_STEP');
ok(!/killCount \|\| 0\) \/ 10/.test(vSrc), '算式里不许再写死 10（改单价漏一处就漂）');
const edmBody = vSrc.slice(vSrc.indexOf('function emberDetailModel'), vSrc.indexOf('function emberDetailHtml'));
ok(edmBody.indexOf('10') < 0, '空态句子不许自带一个 10（单价走参数）');

// 胜局摘要：顺序、条件项、门槛
const briefOf = (o) => V.winBrief(Object.assign({ fx: { zealFull: () => 40, zealCut: () => 36 } }, o));const b1 = briefOf({ relicCount: 1, kills: 33, retries: 0, emberGain: 12 });
ok(b1[0] === '带走 1 件遗物 · 击杀 33 只', '没有今日一塔时第一句是「带走 N 件遗物」');
ok(b1[1] === '一次没回头' && b1[b1.length - 1] === '✦ +12', '没回头写陈述句，余烬收尾');
ok(briefOf({ relicCount: 0, kills: 0, retries: 3 })[1] === '重来本层 3 次', '重来过几次就报几次');
// 提示排队过期（2026-11-26 06:2x 收口自检待办）：面板开着时攒下的提示到关面板早就不成立了。
// 规则只有一处（View.hintSweep），泵每跳先扫；队列扫空就停泵 —— canSay() 长期为假不再空转。
const TTL = V.HINT_TTL;
ok(V.hintSweep([{ at: 1000 }, { at: 200000 }], TTL + 1001).dropped === 1, '排队超 TTL 的那条被丢掉');
ok(V.hintSweep([{ at: 0 }], TTL).keep.length === 1, '正好 TTL 还播（边界是「超过」才算过期）');
ok(V.hintSweep([{ at: 0 }], TTL + 1).dropped === 1, '过 1 毫秒就丢');
ok(V.hintSweep([{ at: 10 }, { at: 0 }, { at: 8 }], 12, 5).keep.map((x) => x.at).join(',') === '10,8',
  '留下那几条的相对顺序不变（不许把队列倒序）');
ok(V.hintSweep([{}, { at: 'x' }, { at: NaN }], 0).dropped === 3, '没入队时间的按过期处理（宁可不播，不许很久以后突然插一句）');
ok(V.hintSweep(null, 0).keep.length === 0 && V.hintSweep([]).dropped === 0, '空队列 / 脏入参不炸');
// now 漏传时不许整队放行：退回 0 会把所有提示都算成「刚入队」，过期机制静默失效
ok(V.hintSweep([{ at: Date.now() }], undefined).dropped === 1, '没给 now 按全部过期（与「宁可不播」同向）');
ok(V.hintSweep([{ at: 1 }], 'x').dropped === 1, 'now 是脏值同样按过期处理');
ok(TTL >= 60000 && TTL <= 600000, 'TTL 在 1~10 分钟之间（太短会吞掉正常排队，太长等于没有）');
ok(mainSrc.includes('View.hintSweep(hintQueue'), '泵每跳先扫过期（不是只判空）');
ok(/hintQueue\.push\(\{[^}]*at: Date\.now\(\)/.test(mainSrc), '入队时间由 say() 一处盖戳，队列里不许各写各的');
// 角色提示的悬挂时长按字数算（2026-11-28 07:0x 变体 1 诊断 → 本段收口）。
// 病根：写死 7000ms 与字数无关，而 `STORY.keyHints` 长短差三倍——`stuckDef` 95 字＝13.6 字/秒、
// `stuckHp` 80 字＝11.4 字/秒，读到一半就被收掉，而它们是卡关时唯一的信息来源。
// 契约：地板仍是 7000（短句不比以前收得早）/ 按字数递增 / 读速不超过 9 字/秒 / 显式 autoMs 优先。
{
  const auto = (mainSrc.match(/const HINT_AUTO_BASE\s*=\s*(\d+),\s*HINT_AUTO_PER_CHAR\s*=\s*(\d+);/) || []);
  ok(!!auto, '对白悬挂时长的基数与每字增量写在一处');
  if (auto) {
    const base = Number(auto[1]), per = Number(auto[2]);
    const floorMs = Number((mainSrc.match(/const HINT_AUTO_MS\s*=\s*(\d+);/) || [])[1] || 0);
    const at = (n) => Math.max(floorMs, base + n * per);
    ok(floorMs >= 7000, `地板不低于 7000ms（现 ${floorMs}；低了这个改动会先把短句收早）`);
    ok(at(32) === floorMs, `短句落在地板上（coreReveal 32 字 → ${at(32)}ms，与改动前一致）`);
    ok(at(95) > at(80) && at(80) > at(48), `长句逐级变长（48 → ${at(48)} / 80 → ${at(80)} / 95 → ${at(95)}ms）`);
    ok(95 / (at(95) / 1000) <= 9, `最长的卡关提示读速不超过 9 字/秒（95 字 → ${Math.round(95 / (at(95) / 1000) * 10) / 10} 字/秒）`);
  }
  ok(/opts\.autoMs\s*!=\s*null\s*\?\s*opts\.autoMs\s*:\s*hintMs\(hintAutoMs\(chars\)\)/.test(mainSrc.replace(/\s+/g, ' '))
    || /autoMs\s*:\s*hintMs\(hintAutoMs\(chars\)\)/.test(mainSrc.replace(/\s+/g, ' ')),
  'say() 的默认分支走字数算（显式传 autoMs 的调用方照旧优先）');
}
ok(briefOf({ dailyLabel: '11月16日', relicCount: 0, kills: 0 })[0] === '今日一塔 · 11月16日', '今日一塔排第一（藏着等于没写）');
// 跨零点：摘要要把「这局算普通局」说清楚，否则玩家只会读成「今日榜没记上我」
const crossed = briefOf({ dailyCrossed: true, relicCount: 0, kills: 0 });
ok(crossed[0] === '跨了零点：今日榜只收当天走完的，这局按普通局记账', '跨零点的那一局在摘要里明说按普通局记账');
ok(!crossed.some((t) => t.indexOf('今日一塔') === 0), '跨零点的局不再挂「今日一塔」标签（标签与记账口径同源）');
ok(!briefOf({ relicCount: 0, kills: 0 }).some((t) => t.indexOf('跨了零点') === 0), '没跨零点就不提这一条');
ok(briefOf({ worstHit: 126, worstName: '怨灵', relicCount: 0, kills: 1 }).some((t) => t === '最狠的一场：怨灵 −126'), '最狠的一场');
ok(!briefOf({ relicCount: 0, kills: 1 }).some((t) => t.indexOf('最狠') === 0), '没挨过大打就不提这一条');
ok(briefOf({ hint: '锁环攒到 3 枚可换「守灯」', relicCount: 0, kills: 1 }).some((t) => t.indexOf('下一枚塔印：') === 0), '下一枚塔印的提示原样进摘要');
ok(!briefOf({ relicCount: 0, kills: 1 }).some((t) => t.indexOf('下一枚塔印') === 0), '已经刻满（hint 为 null）时不挂这一条');
// 折叠线是前 4 条，而「今日一塔 · 日期」「跨了零点…」是**上下文**行、会把塔印提示挤到第 5 条。
// 那一局正好是唯一有对手可比的局——玩家读到「未竟」却看不到差什么，所以塔印必须钉进最后一个展开位。
const pinOne = briefOf({ dailyLabel: '11月26日', hint: '再拿到 2 枚锁环，可换「留名」', relicCount: 0, kills: 5, worstHit: 30, worstName: '锁虫' });
const pinOneM = V.briefModel(pinOne);
ok(pinOneM.items.slice(0, V.BRIEF_SHOW).some((x) => x.html.indexOf('下一枚塔印：') === 0),
  '今日一塔那一局：塔印提示留在展开区（不是折进「＋N 项」）');
const pinTwo = briefOf({ dailyLabel: '11月26日', dailyCrossed: true, hint: 'h', relicCount: 1, kills: 5, worstHit: 30, worstName: '锁虫' });
const pinTwoBase = briefOf({ dailyLabel: '11月26日', dailyCrossed: true, relicCount: 1, kills: 5, worstHit: 30, worstName: '锁虫' });
ok(V.briefModel(pinTwo).items.slice(0, V.BRIEF_SHOW).some((x) => x.html.indexOf('下一枚塔印：') === 0)
  && pinTwo.length === pinTwoBase.length + 1,
  '两条上下文行也把塔印留在展开区，且条目一条不丢（只换位不删条）');
ok(pinTwo[0] === '今日一塔 · 11月26日' && pinTwo[1].indexOf('跨了零点') === 0 && pinTwo[2].indexOf('带走 1 件遗物') === 0,
  '钉位只动塔印与最狠一场：上下文行与「这一局的账」首句的顺序一概不变');
ok(briefOf({ hint: 'h2', relicCount: 1, kills: 2, worstHit: 9, worstName: '锁虫' })[3] === '下一枚塔印：h2', '没有上下文行时它原本就在第 4 条（不因这条规则被提前）');
// 图鉴新收录：前 4 件 + 「等 N 件」，并报还差几件
const newly4 = briefOf({ collectNew: ['红药水', '铜钥匙', '灯芯', '盾谱'], collectionRemain: 7, relicCount: 0, kills: 0 });
ok(newly4.some((t) => t === '图鉴新收录：红药水、铜钥匙、灯芯、盾谱（还差 7 件集齐）'), '四件全念，不写「等」');
const newly6 = briefOf({ collectNew: ['a', 'b', 'c', 'd', 'e', 'f'], collectionRemain: 0, relicCount: 0, kills: 0 });
ok(newly6.some((t) => t === '图鉴新收录：a、b、c、d 等 6 件（还差 0 件集齐）'), '超过四件收成「等 N 件」');
ok(!briefOf({ collectNew: [], relicCount: 0, kills: 0 }).some((t) => t.indexOf('图鉴新收录') === 0), '没有新收录就不提');
// 决战余裕：S 档不挂提示，其余档那句门槛取引擎（不写死 40）
const mS = briefOf({ margin: { grade: 'S', label: '从容', pct: 78 }, relicCount: 0, kills: 0 }).find((t) => t.indexOf('决战余裕') === 0);
ok(mS.indexOf('brief-tip') < 0 && mS.indexOf('剩 78%') > 0, 'S 档只报数，不再挂「上 S 有两条路」');
const mA = briefOf({ margin: { grade: 'A', label: '吃力', pct: 41 }, relicCount: 0, kills: 0 }).find((t) => t.indexOf('决战余裕') === 0);
ok(mA.indexOf('上 S 有两条路') > 0, '非 S 档挂提示');
const mB = V.winBrief({ margin: { grade: 'B', label: '险', pct: 20 }, relicCount: 0, kills: 0, fx: { zealFull: () => 20, zealCut: () => 36 } })
  .find((t) => t.indexOf('决战余裕') === 0);
ok(mB.indexOf('打到 20 只以上') > 0, '提示里的战意门槛来自引擎 zealFull（装过手之环时是 20，不是 40）');
// 2026-12-15 01:0x 自检：那句「决战减伤 36%」原先也是手抄的——现在必须跟 zealCut 一起给。
// 缺一个读数就不挂这句（宁可不说，也不印一个过期数字）。
const mNoCut = V.winBrief({ margin: { grade: 'B', label: '险', pct: 20 }, relicCount: 0, kills: 0, fx: { zealFull: () => 20 } })
  .find((t) => t.indexOf('决战余裕') === 0);
ok(mNoCut.indexOf('上 S 有两条路') < 0, '只有门槛没有减伤百分比时，那句提示不出现（不拿默认值糊）');
const mCut = V.winBrief({ margin: { grade: 'B', label: '险', pct: 20 }, relicCount: 0, kills: 0, fx: { zealFull: () => 33, zealCut: () => 40 } })
  .find((t) => t.indexOf('决战余裕') === 0);
ok(mCut.indexOf('打到 33 只以上') > 0 && mCut.indexOf('决战减伤 40%') > 0, '门槛与百分比都照传进来的读数念（两个数都不是写死的）');
ok(!briefOf({ relicCount: 0, kills: 0 }).some((t) => t.indexOf('决战余裕') === 0), '没有余裕读数时整条不出现');
ok(briefOf({ relicEdge: true, relicCount: 1, kills: 1 }).some((t) => t.indexOf('替川走到了塔顶') > 0), '带断剑上塔顶的彩蛋条目');
// 折叠：≤4 全铺开、不给按钮；>4 前 4 显、余下进「＋N 项」
const fold4 = V.briefModel(['a', 'b', 'c', 'd']);
ok(fold4.items.length === 4 && fold4.items.every((x) => !x.extra) && fold4.toggle === '' && fold4.hidden === 0, '四项以内不折叠');
const fold7 = V.briefModel(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
ok(fold7.items.filter((x) => x.extra).length === 3 && fold7.hidden === 3, '七项时后三项收起');
ok(fold7.toggle === '＋3 项 ▾' && fold7.openToggle === '收起 ▴', '按钮文案随折叠数走，展开后改口');
ok(V.BRIEF_SHOW === 4, '默认展示条数写死 4（面板高度预算，别随手放大）');

// 败局摘要：第一句是陈述，抽到里程碑时才挂预告
const db0 = V.deathBrief({ kills: 3 });
ok(db0[0] === '败局也算履历：击杀折成余烬带回。' && db0.length === 1, '败局摘要第一句固定，没有别的就不硬凑');
ok(V.deathBrief({ collectNew: ['a', 'b', 'c', 'd', 'e'], worstHit: 88, worstName: '锁虫' })
  .some((t) => t === '图鉴新收录：a、b、c、d 等 5 件（带走的东西不会因为倒下而丢失）'), '败局图鉴条目同一套「等 N 件」口径');
ok(V.deathBrief({ falls: 2 }).some((t) => t.indexOf('塔的常客') > 0), '第 2 次折戟预告「塔的常客」');
ok(V.deathBrief({ falls: 9 }).some((t) => t.indexOf('不死不休') > 0), '第 9 次折戟预告「不死不休」');
ok(!V.deathBrief({ falls: 3 }).some((t) => t.indexOf('再折戟') >= 0), '别的次数不挂预告（不然每局都在喊）');

// 血线（死亡页「血是从哪一层开始不够的」）：三种局面各一句，且不许混着说
{
  const lab = (p) => `无名塔 第 ${p} 层`;
  const thick = [{ f: 1, hp: 900, m: 1000 }, { f: 2, hp: 820, m: 1000 }];
  ok(V.hpLine(thick, lab) === '血一直没紧过——你是被最后那一下打穿的，不是慢慢耗死的。',
    '一路不薄 ⇒ 说「不是耗死的」（别让玩家去改走法）');
  const thin = [{ f: 1, hp: 900, m: 1000 }, { f: 3, hp: 280, m: 1000 }, { f: 4, hp: 300, m: 1000 }];
  ok(V.hpLine(thin, lab) === '血从无名塔 第 3 层起就不够用了——上到那一层时只剩 28%。',
    '薄下来就再没回到五成 ⇒ 说「从这一层起」（层号走传进来的翻译函数，不自己拼）');
  const rec = [{ f: 3, hp: 280, m: 1000 }, { f: 5, hp: 900, m: 1000 }, { f: 6, hp: 400, m: 1000 }];
  ok(V.hpLine(rec, lab) === '血最薄的一刻是无名塔 第 3 层（上到那一层时只剩 28%），后来缓过一口气，但没缓透。',
    '中间缓过来过 ⇒ 不许说「从这层起」（拿一句错的结论去改走法比不说更坏）');
  ok(V.hpLine([], lab) === '' && V.hpLine(null, lab) === '', '没有读数就不硬凑一句（老档/刚开局）');
  ok(V.hpLine([{ f: 2, hp: 100, m: 0 }], lab) === '', '放大为 0 的坏行丢掉，不除出 Infinity');
  const withLine = V.deathBrief({ hpLine: V.hpLine(thin, lab), falls: 2 });
  ok(withLine[0].indexOf('血从') === 0 && withLine.some((t) => t.indexOf('塔的常客') > 0),
    '血线进摘要且排第一（诊断压过安慰，里程碑预告不被挤掉）');
}

// 源码契约：这些模板串只许留在 view.js（main.js 再手写一遍就会各说各话）
const endStr = ['<div>深度 <b>', '进塔 ${', '决战余裕最好 ${', '名册有你的签名',
  '回响 ${', '塔心带走', '上 S 有两条路', '一次没回头', '决战余裕 <b>'];
const endHit = endStr.filter((w) => mainSrc.indexOf(w) >= 0);
ok(endHit.length === 0, `结算标签与摘要只在 view.js 拼（main.js 命中：${endHit.join(',') || '无'}）`);
const sumCalls = ['View.endScoreModel', 'View.emberDetailHtml', 'View.briefModel', 'View.winBrief', 'View.deathBrief'];
ok(sumCalls.every((w) => mainSrc.indexOf(w) >= 0), 'main.js 必须走这五个入口（不许绕过）');
// 余烬明细那一行的 span 也只许在 view.js 拼：胜局 / 折戟两处此前各拼一遍，空态文案一改就得改两处
ok(mainSrc.indexOf('eed-') < 0, 'main.js 不许自己拼余烬明细的 span（走 View.emberDetailHtml）');
ok(mainSrc.split('View.emberDetailHtml').length - 1 === 2, '结算两处（胜 / 折戟）都走同一个拼装函数');
ok(mainSrc.indexOf('data-seal="fall"') < 0, '败局顶行的 data-seal 也由模型给（不再手写第二份）');
ok(mainSrc.indexOf('再折戟 1 次') < 0, '折戟预告的那两句只在 view.js（原先 += 拼在渲染层）');
ok(mainSrc.indexOf('lastFallFloor || 0) + 1') < 0, '折戟层不再在展示端 +1（账本已是 1 基，+1 就成了谎）');
const endCalls = ['View.deathStatsModel', 'View.winStatsModel', 'View.memModel', 'View.migrateFloors'];
ok(endCalls.every((w) => mainSrc.indexOf(w) >= 0), 'main.js 必须走这四个入口（不许绕过）');
ok(mainSrc.indexOf('floor: D.progressNo(s.floor), time: sum.time') > 0, '败局入账写总进度号（与胜局的 summary().floor 同基准）');
ok(mainSrc.indexOf("ending: null, vow: s.flags.vow || 'none', floor: D.progressNo(s.floor)") > 0, '败局上报给平台桥的层数也是进度号（与胜局同一份字段）');
ok(mainSrc.indexOf('memInput(\'death\', D.progressNo(s.floor))') > 0, '败局履历的「这次倒在第 N 层」取进度号（与榜同刻度）');
ok(mainSrc.indexOf('View.memModel(memInput(\'win\', sum.floor))') > 0, '胜局履历同一口径（summary().floor 就是进度号）');
// 棋盘标注（2026-12-02 22:4x 自检）：一条还没收就摆下一条时，`onResize` 会被新闭包覆盖，
// 旧监听再也拿不到句柄 ⇒ 卸不掉，而且旧闭包捏着上一份 `def`，改窗口就按旧 def 再摆一遍线。
// 只切 `show(key, def)` 那段判：全库 indexOf 'if (active) close();' 是另一种假绿来源。
const coachShow = (stripComments(mainSrc).match(/show\(key, def\) \{[\s\S]{0,400}?onResize = \(\) =>/) || [''])[0];
ok(coachShow.indexOf('if (active) close();') > 0 && coachShow.indexOf('if (active) close();') < coachShow.indexOf('active = true'),
  '换一条棋盘标注前先关掉上一条（否则 resize 监听叠加、旧 def 残留重摆）');

// ---------- 祭坛 / 回响 / 路遇：三块弹层的模型 + 「全明码」数据契约 ----------
// 数据侧用 vm 单独载一份 data.js（不污染 challenge / view 的全局）
const _vm = require('vm');
const _fs = require('fs');
const _sandbox = { window: {} };
_vm.createContext(_sandbox);
_vm.runInContext(_fs.readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8'), _sandbox);
const GD = _sandbox.window.GAME_DATA;

// 「这一种」不是保险说法（同上：战前记忆行的身份口径）——同种怪跨层重复才是常态，
// 无面者第 8–13 层各一只、锁虫 8/9/10/13、灰烬祭司 8/10/11/13。哪天地图真的改成
// 「每种只出现一次」，那句话才该改回「这只」；在那之前这条数据锚必须绿。
const _speciesFloors = {};
GD.floors.forEach((f) => {
  const seen = new Set();
  f.map.join('').split('').forEach((ch) => {
    const m = GD.monsters[ch];
    if (m && !m.boss && !m.ghost) seen.add(ch);
  });
  seen.forEach((ch) => { _speciesFloors[ch] = (_speciesFloors[ch] || 0) + 1; });
});
const _spread = Object.keys(_speciesFloors).filter((ch) => _speciesFloors[ch] >= 2);
ok(_spread.length >= 6,
  `同种怪跨层重复是常态（实测 ${_spread.length} 种出现在 ≥2 层）——「这一种」有数据支撑`);

// 祭坛：文案按层分界（第 5 层起换另一堆），空堆走「只剩灰」
const a0 = V.altarModel({ floor: 0, choices: ['steel', 'thrift', 'vigor'], relics: GD.relics });
ok(a0.desc === V.ALTAR_DESC_EARLY && !a0.empty && a0.cards.length === 3, '祭坛前四层用「八个人的行李」文案');
ok(V.altarModel({ floor: 4, choices: ['steel'], relics: GD.relics }).desc === V.ALTAR_DESC_LATE, '第 5 层起换另一堆文案（与引擎同一条 floor>=4 分界）');
// 选项数恒三选一（2026-12-12）：祭坛从 1 处补到 5 处后，四处落在索引 ≥4，
// 原先 `floor >= 4 ? 2 : 3` 会让四处只摆两张卡，而图鉴 / 堆说明 / check 全写「三选一」。
ok(!/floor\s*>=\s*4\s*\?\s*2\s*:\s*3/.test(mainSrc), '祭坛选项数不按层索引缩水（三选一处处成立）');
ok(/function openAltar\(\)[\s\S]{0,600}?const count = 3;/.test(mainSrc), 'openAltar 摆三张卡（与「三选一」那句同源）');
ok(V.altarModel({ floor: 2, choices: [], relics: GD.relics }).empty === true, '没有可拿的就标成空堆');
ok(V.altarModel({ floor: 2, choices: ['steel', '不存在'], relics: GD.relics }).cards.length === 1, '不认识的遗物不摆卡片（数据脏了不该画出空卡）');
ok(a0.cards[0].id === 'steel' && a0.cards[0].emoji === GD.relics.steel.emoji, '卡片字段取自遗物本身（图标换掉就跟着换）');

// 叠层封顶的卡面口径（2026-12-12）：有封顶的必须写成分数「已 2/3 层」，
// 只写「已 N 层」会让玩家以为第 4 本账本还是 −25%（实际被下限吃光）。
const capCaps = { thrift: GD.relicLayerMax('thrift'), steel: GD.relicLayerMax('steel') };
const capMid = V.altarModel({ floor: 2, choices: ['thrift', 'steel'], relics: GD.relics, counts: { thrift: 2, steel: 2 }, caps: capCaps });
ok(capMid.cards[0].max === 3 && capMid.cards[0].tag === '已 2/3 层', '有封顶的卡面写成分数（账本 2/3 层）');
ok(capMid.cards[1].max === 0 && capMid.cards[1].tag === '已 2 层', '不封顶的照旧只报层数（铁腕没有上限就别编一个）');
// 这行只有 11px、卡片内容区 360 宽下约 84px：10 个字就要折行 ⇒ 卡面只留层数，规则交给堆的说明
ok(capMid.cards.every((c) => c.tag.length <= 12), '层数行不超过 12 字（11px × 12 字仍在一行内，别把它挤成两行）');
const capFull = V.altarModel({ floor: 2, choices: ['thrift'], relics: GD.relics, counts: { thrift: 3 }, caps: capCaps });
ok(capFull.cards[0].full === true && /叠满/.test(capFull.cards[0].tag), '叠到顶的卡面写「叠满」（不写「再拿一层」）');
ok(/叠到顶为止/.test(V.ALTAR_DESC_EARLY), '堆的说明交代了「叠到顶为止」这条规则');
// 上限只能从效果推，不许另立一个 cap 常量；两个数分家 = 卡面开始说谎
const dataSrcNoCmt = readSrc('js/data.js').replace(/\/\/[^\n]*/g, '');
ok(typeof GD.relicLayerMax === 'function' && !/\bcap\s*:/.test(dataSrcNoCmt),
  '上限由 `D.relicLayerMax` 从 takeStep/takeFloor、priceStep/priceFloor 现推（relics 里没有第二个 cap 字段）');
ok(/const fromCap = \(step, floor\) => \(step > 0 \? Math\.ceil\(\(1 - floor\) \/ step - 1e-9\)/.test(readSrc('js/data.js')),
  '上限的推导带浮点哨兵（0.6/0.12 在浮点里是 5.000000000000001，ceil 会错判成 6 层）');
// 价目表读 data，不许再内联 0.25
ok(/const tr = D\.relics\.thrift;/.test(engineSrc) && !/Math\.max\(0\.25, 1 - 0\.25 \* thriftN\)/.test(engineSrc),
  '商店价的账本乘区读 `D.relics.thrift`（步长/下限只有一份）');
ok(/relicFull\(id\)\) return \{ type: 'refuse'/.test(engineSrc), '叠满的遗物在 `pickRelic` 里被拒绝（绕不过封顶）');
ok(/!relicFull\(id\)/.test(engineSrc), '叠满的遗物不再进祭坛候选池');

// 回响：拿过没有决定「能不能关」与提示行
const echoPend = V.echoModel({ title: '墨妖', pending: true, choices: ['spare', 'twice'], owned: ['twice'], rings: GD.rings });
ok(echoPend.kicker === '墨妖 · 回响' && echoPend.reward === V.ECHO_REWARD_PENDING && !echoPend.muted, '待选时写「塔从墙上取下一枚」');
ok(echoPend.cards.length === 2 && echoPend.cards[0].name === GD.rings.spare.name, '三选一卡片来自候选，且不是环表里的裸 id');
// 锁环 desc 与 emberModel 的实际算法同字（2026-11-27 自检第 4 面）：
// 拾柴同时给「击杀翻倍」与「每位锁匠 +1」，desc 少写一半 ⇒ 卡面读不出真实收益。
ok(/10 只/.test(GD.rings.ash.desc) && /锁匠/.test(GD.rings.ash.desc),
  '拾柴之环 desc 同时写明击杀翻倍与锁匠奖励（实际：' + GD.rings.ash.desc + '）');
ok(/10 只/.test(GD.rings.ledger.desc) && !/锁匠/.test(GD.rings.ledger.desc),
  '名册之环 desc 只写击杀（第 1 章那档不该冒出锁匠）');
ok(echoPend.ownedHead === '已装 1 枚' && echoPend.owned.length === 1, '已装枚数按真实持有算');
ok(echoPend.hint === V.ECHO_HINT_PICK && echoPend.closable === false, '待选时不能关面板（否则等于放弃这一章的空环）');
// 触屏版：没有数字键，「也可按 1 / 2 / 3」也是死句；但「选了不能换」这条规则不能跟着掉。
const echoTouch = V.echoModel({ title: '墨妖', pending: true, choices: ['spare'], owned: [], rings: GD.rings, canKey: false });
ok(echoTouch.hint === V.ECHO_HINT_PICK_TOUCH && echoTouch.hint.indexOf('按') < 0
  && echoTouch.hint.indexOf('选了不能换') >= 0 && echoTouch.closable === false,
  `触屏那版不写键位、仍说清不能换（实测「${echoTouch.hint}」）`);
const echoDone = V.echoModel({ title: '墨妖', pending: false, choices: ['spare'], owned: [], rings: GD.rings });
ok(echoDone.reward === V.ECHO_REWARD_TAKEN && echoDone.muted && echoDone.cards.length === 0, '拿过的章节不摆候选，只说一句');
ok(echoDone.hint === '' && echoDone.closable === true, '拿过的章节可以关');
ok(V.echoModel({ title: '墨妖', pending: true, choices: ['脏 id'], owned: [], rings: GD.rings }).cards.length === 0, '脏候选 id 不画成空卡');
// 状态机死角（09:0x 自检六面 · 第一面）：待选 + 一张卡都画不出来时，面板必须能关。
// 「必须选一个」的前提是至少有一个可选；否则玩家被锁在无按钮的屏上（Esc 也不响应）。
const echoEmpty = V.echoModel({ title: '墨妖', pending: true, choices: ['脏 id'], owned: [], rings: GD.rings });
ok(echoEmpty.closable === true, '没有可挑的卡时面板必须能关（否则卡死）');
ok(echoEmpty.hint === V.ECHO_HINT_EMPTY, '空卡时提示行改说「没有可挑的锁环」，不许还教玩家点卡');
ok(echoEmpty.reward === V.ECHO_REWARD_EMPTY && echoEmpty.reward !== V.ECHO_REWARD_PENDING,
  '空卡时顶行不许再说「让你挑」（一行说挑、屏上零张卡）');
ok(V.echoModel({ title: '墨妖', pending: true, choices: ['spare', 'twice'], owned: [], rings: GD.rings }).closable === false,
  '有卡时仍不许关（这条不许被上面的兜底放宽）');

// 路遇：付不起时「还差多少」与「它给什么」必须同时看得见
const ev = GD.events.find((e) => e.id === 'herbalist');
const evModel = V.eventModel({ event: ev, shorts: [{ kind: 'gold', need: 125, msg: '金币不够' }, null] });
ok(evModel.opts[0].disabled === true && evModel.opts[0].why === '还差 125 金', '付不起：给出差额');
ok(evModel.opts[0].note.indexOf('还差 125 金 · ') === 0 && evModel.opts[0].note.indexOf(ev.options[0].tip) > 0,
  '付不起时仍写着这个选项给什么（旧版把 tip 整句换成「还差 N 金」，等于把账藏了）');
ok(evModel.opts[1].disabled === false && evModel.opts[1].note === ev.options[1].tip, '付得起时原样显示 tip');
ok(V.shortfallText({ kind: 'key', key: 'y', need: 2 }) === '还差 2 把黄钥匙', '缺钥匙给准数，不再只说「钥匙不够」');
ok(V.shortfallText({ kind: 'key', key: 'r', need: 1 }) === '还差 1 把红钥匙', '红钥匙也按名说');
ok(V.shortfallText(null) === '', '不缺就什么都不写');
ok(V.eventModel({ event: { name: 'x', text: 'y', options: [{ label: 'a' }] }, shorts: [] }).opts[0].note === '', '没有 tip 的选项不会写出 undefined');

// 路遇「回复 N% 生命」当场换成绝对数（2026-12-11 23:0x）
// 底数 maxHp 在 HUD 上不显示 ⇒ 百分比对玩家是算不出来的数；兑换发生在同一刻（maxHp 不再变），
// 所以这里给绝对数不违反「不许替玩家算掉他要算的那一步」——那句话本来就没给他算的料。
ok(V.healPctNote('回复 20% 生命', 1000) === '回复 200 生命（20%）', '回血 % 换成绝对数（1000 血上 20% = 200）');
ok(V.healPctNote('金币 −1，随他哼的歌回 8% 生命', 250) === '金币 −1，随他哼的歌回 20 生命（8%）',
  '换个动词也说对（「回 8%」不许写成「回 0 生命」或漏掉金币那句）');
ok(V.healPctNote('回复 40% 生命', 159) === '回复 64 生命（40%）', '绝对数按引擎口径四舍五入（159×0.4=63.6→64）');
ok(V.healPctNote('回复 20% 生命', undefined) === '回复 20% 生命'
  && V.healPctNote('回复 20% 生命', 0) === '回复 20% 生命',
  '没有 maxHp 时原样返回（写 0 比写 % 更像谎）');
ok(V.healPctNote('生命 −10%，通关余烬 +2', 1000) === '生命 −10%，通关余烬 +2',
  '「生命 −N%」不换算（engine 的 hpPct 乘的是当前血，而当前血就在 HUD 上）');
ok(V.healPctNote('每上一层回复 5% 生命', 1000) === '每上一层回复 5% 生命',
  '规则类「每上一层 / 每击杀」不换算（底数随成长涨，钉死会撒谎）');
{
  // 14 个带回血的选项逐个走一遍：文案里印的数必须等于引擎会加的数（1000 血下现算）
  // 2026-12-14 06:0x：定向路遇三段各带一条 % 回血（站着看一会儿 / 空手离开 / 替人读信之外的），12 → 14。
  const healOpts = [];
  GD.events.forEach((e) => e.options.forEach((o, i) => {
    if (o.effect && o.effect.healPct) healOpts.push({ id: e.id, i, o });
  }));
  const wrong = healOpts.filter(({ o }) => {
    const note = V.healPctNote(o.tip, 1000);
    return note.indexOf(String(Math.round(1000 * o.effect.healPct))) < 0 || note.indexOf('%') < 0;
  });
  ok(healOpts.length === 14 && wrong.length === 0,
    `14 个回血选项的报价都能现算（实得 ${healOpts.length} 个，不符：${wrong.map((w) => w.id).join(',') || '无'}）`);
  // 再过一遍真面板：模型层拿到的必须是同一句（不许只在函数里换、模型还吐原句）
  const hp1000 = GD.events.find((e) => e.id === 'herbalist');
  const nm = V.eventModel({ event: hp1000, shorts: [null, null, null], maxHp: 1000 });
  ok(nm.opts[0].note === '回复 300 生命（30%）', `面板层也换了绝对数（实得「${nm.opts[0].note}」）`);
}
ok(/eventModel\(\{ event: e, shorts: e\.options\.map\(\(o\) => Engine\.eventShortfall\(o\)\), maxHp: st\.maxHp \}\)/
  .test(mainSrc) && /const st = Engine\.state\(\) \|\| \{\}/.test(mainSrc),
  'main.js 打开路遇时把 maxHp 一起传（不传就退回 %，玩家又算不出来）');

// 2026-12-12 15:0x：`healPctNote` 是**渲染侧单点**。谁绕过 `eventModel` 直接读 `opt.tip`（新入口、新浮层、
// 调试面板都算），那句「回复 N% 生命」就退回玩家算不出的旧口径，而闸门全绿——12-11 立的规矩一直没人守。
// 允许读 tip 的只有三处：`data.js`（定义）、`view.js`（换算）、`main.js`（选事件时把 maxHp 传下去）。
{
  const fs2 = require('fs');
  const pth2 = require('path');
  const jsDir = pth2.join(__dirname, '..', 'js');
  const jsFiles = fs2.readdirSync(jsDir)
    .filter((n) => n.endsWith('.js') && ['data.js', 'view.js', 'main.js'].indexOf(n) < 0);
  const leak = jsFiles.filter((n) => /\.tip\b/.test(fs2.readFileSync(pth2.join(jsDir, n), 'utf8')));
  ok(leak.length === 0,
    `只有 view/main 能读 opt.tip（绕过 healPctNote 的入口：${leak.join(',') || '无'}）`);
}

// 「全明码」数据契约：路遇 24 个事件 / 52 个选项，tip 承诺的每个数都得在 effect 里找到同一个数
{
  const KW = { atk: '攻击', def: '防御', maxHp: '生命上限', hp: '生命', gold: '金币', exp: '经验', ember: '余烬', block: '格挡' };
  const KN = { y: '黄钥匙', r: '红钥匙' };
  const lies = [];
  GD.events.forEach((e) => e.options.forEach((o, i) => {
    const ef = o.effect || {};
    Object.keys(ef).forEach((k) => {
      const n = Math.abs(ef[k]);
      if (k === 'healPct' || k === 'hpPct') {
        const p = Math.round(n * 100);
        if (!(o.tip.indexOf('生命') >= 0 && o.tip.indexOf(String(p)) >= 0 && o.tip.indexOf('%') >= 0)) lies.push(`${e.id}[${i}] ${k}`);
      } else if (k === 'keys') {
        Object.keys(ef.keys).forEach((kk) => {
          if (!(o.tip.indexOf(KN[kk]) >= 0 && o.tip.indexOf(String(Math.abs(ef.keys[kk]))) >= 0)) lies.push(`${e.id}[${i}] keys.${kk}`);
        });
      } else if (k === 'block') {
        if (o.tip.indexOf('格挡') < 0) lies.push(`${e.id}[${i}] block`);
      } else if (k === 'useBlock') {
        // 「学会格挡」与「用掉这一层的格挡」是相反的事，明码里必须能分开
        if (!(o.tip.indexOf('格挡') >= 0 && (o.tip.indexOf('用掉') >= 0 || o.tip.indexOf('消耗') >= 0))) lies.push(`${e.id}[${i}] useBlock`);
      } else if (k === 'gold' && ef[k] === 0) {
        // 0 金不必写进明码
      } else if (!KW[k]) {
        lies.push(`${e.id}[${i}] 未知键 ${k}（检查器要同步）`);
      } else if (!(o.tip.indexOf(KW[k]) >= 0 && o.tip.indexOf(String(n)) >= 0)) {
        lies.push(`${e.id}[${i}] ${k}=${ef[k]}`);
      }
    });
  }));
  ok(lies.length === 0, `路遇每个选项都写明码（effect 的每个数都在 tip 里；不符：${lies.join(',') || '无'}）`);
}
// 2026-12-16 14:0x 加练·游戏性 焦点D：明码「写全」还不等于「说准」——
// 「独臂老兵·讨教格挡」的 effect 是 `{block:true, def:1}`（applyEffect 无条件 +1 防、grantBlock 幂等），
// 旧 tip 却写「若已会，防御 +1」：首次学也白得 1 防（报价只写了一半收益），而回执「你学会了格挡」
// 在已会时也不成立。判据两条：①任何路遇 tip 不许用「若已…」条件句（引擎 effect 没有条件分支，
// 条件句只会让报价与到账对不上）②授予格挡的选项：回执不许断言「学会了」（grantBlock 可能 no-op），
// tip 必须无条件写出同一选项里的无条件数值收益。
{
  const cond = [];
  GD.events.forEach((e) => e.options.forEach((o, i) => {
    if (/若已|如果已|若你已/.test(o.tip || '')) cond.push(`${e.id}[${i}]`);
  }));
  ok(cond.length === 0, `路遇明码不写「若已会」这类条件句（引擎 effect 无条件执行；命中：${cond.join(',') || '无'}）`);
  const blk = [];
  GD.events.forEach((e) => e.options.forEach((o, i) => {
    const ef = o.effect || {};
    if (!ef.block) return;
    if (/学会了/.test(o.msg || '')) blk.push(`${e.id}[${i}] 回执说「学会了」（已会时 grantBlock 是 no-op）`);
    const KW2 = { atk: '攻击', def: '防御', gold: '金币', ember: '余烬' };
    Object.keys(ef).forEach((k) => {
      if (k === 'block' || KW2[k] === undefined) return;
      if (!(o.tip.indexOf(KW2[k]) >= 0 && o.tip.indexOf(String(Math.abs(ef[k]))) >= 0)) blk.push(`${e.id}[${i}] ${k} 没写进 tip`);
    });
  }));
  ok(blk.length === 0, `授予格挡的路遇选项：回执不假称「学会了」、同选项数值收益无条件写进 tip（命中：${blk.join(',') || '无'}）`);
  const vOpt = GD.events.find((e) => e.id === 'veteran');
  const vBlk = vOpt && vOpt.options.filter((o) => o.effect && o.effect.block)[0];
  ok(!!vBlk && /防御 \+1/.test(vBlk.tip) && !/若已会/.test(vBlk.tip),
    '「独臂老兵·讨教格挡」明码两态都真：学会格挡；防御 +1（首次也加，不再写「若已会」）');
}

// 2026-12-16 10:0x 加练·游戏性 焦点C（决策质量）：**不许有「纯亏死选项」**。
// 判据：某选项算完净账「有代价、没有任何所得」（所得＝攻/防/金币/余烬/经验/钥匙/格挡/回血/生命净增），
// 而同屏还有不付代价的选项（纯回血、白拿、走开）⇒ 这一条只会被读出「别选」，是假选择。
// 「两害相权」合法：每条都要付代价时（如断桥：跳过去掉血 / 绕远路掉两把黄钥匙）允许纯代价项。
// 净血按引擎 applyEffect 的同一顺序、两个血量基点现算（100 / 500）——旧「提灯僧的灯·接过来」
// （生命 +2、生命 −10%，12-04 小数值世界 ÷100 的残留：原为「生命上限 +200，生命 −10%」）
// 就是这样被抓出来的：100 血净亏 8、500 血净亏 48，而同一屏另一条是回 40% 生命。
{
  const hpDelta = (ef, hp, maxHp) => {
    let h = hp;
    if (ef.maxHp) h = Math.max(1, h + ef.maxHp);
    if (ef.healPct) h += Math.round((maxHp || h) * ef.healPct);
    if (ef.hpPct) h = Math.max(1, h + Math.round(h * ef.hpPct));
    if (ef.hp) h = Math.max(1, h + ef.hp);
    return Math.round(h - hp);
  };
  const judge = (ef) => {
    ef = ef || {};
    let keyPos = false, keyNeg = false;
    if (ef.keys) Object.keys(ef.keys).forEach((k) => {
      if (ef.keys[k] > 0) keyPos = true;
      if (ef.keys[k] < 0) keyNeg = true;
    });
    const d1 = hpDelta(ef, 100, 100), d2 = hpDelta(ef, 500, 100);
    const gain = (ef.atk || 0) > 0 || (ef.def || 0) > 0 || (ef.gold || 0) > 0 || (ef.ember || 0) > 0
      || (ef.exp || 0) > 0 || (ef.score || 0) > 0 || !!ef.block || (ef.healPct || 0) > 0
      || (ef.maxHp || 0) > 0 || keyPos || d1 > 0 || d2 > 0;
    const cost = (ef.atk || 0) < 0 || (ef.def || 0) < 0 || (ef.gold || 0) < 0 || (ef.ember || 0) < 0
      || (ef.exp || 0) < 0 || (ef.score || 0) < 0 || keyNeg || !!ef.useBlock || (ef.healPct || 0) < 0
      || (ef.hpPct || 0) < 0 || (ef.hp || 0) < 0 || (ef.maxHp || 0) < 0 || d1 < 0 || d2 < 0;
    return { pureCost: cost && !gain, cost };
  };
  const dead = [];
  GD.events.forEach((e) => {
    const js = e.options.map((o) => judge(o.effect));
    js.forEach((j, i) => {
      if (j.pureCost && js.some((x, k) => k !== i && !x.cost)) dead.push(`${e.id}[${i}]`);
    });
  });
  ok(dead.length === 0, `路遇不许有「纯亏且同屏有白拿选项」的死选项（命中：${dead.join(',') || '无'}）`);
  const lt = GD.events.find((e) => e.id === 'lantern');
  const o0 = lt && lt.options[0];
  ok(!!o0 && o0.effect.atk === 1 && o0.effect.def === 1 && o0.effect.hpPct === -0.1
    && !o0.effect.hp && /攻击 \+1/.test(o0.tip) && !/生命 \+2/.test(o0.tip),
    '提灯僧的灯「接过来」是真取舍（攻 +1 防 +1 换 −10% 生命，同档 clockwork 价），不再是 +2 换 −10% 的纯亏');
}

// 2026-12-17 07:0x 加练·游戏性 焦点C（决策质量）：**同一条路遇里不许有「被严格支配」的选项**。
// 死选项闸门（上）只抓「有代价、零所得」；这里抓更隐蔽的一种：所得的每一项都不比同屏另一项多、
// 还白白多付一项代价——玩家只要看懂了就永远不选它，摆在那儿是假选择。
// 判据：把 effect 摊成同一组分量（攻/防/金/余烬/两档血点的净血/各色钥匙/格挡/用掉格挡），
// 两个血量基点（100 / 500，maxHp=hp）都逐项 ≥ 另一项且至少一项 > ⇒ 被支配。
// 现成命中：veteran[0]「跟他学举盾」原为 `{def:1, atk:-1}`，被 [1]「讨教格挡」`{block:true, def:1}`
// 严格支配（已会格挡时 grantBlock 幂等、防御同样 +1；首次更不用说还白得格挡）——设计笔记
// （docs/polish-notes.md §二十一）记的本就是「防御 +2、攻击 −1」，是经典导入时漂成了 +1。
{
  const vDelta = (ef, hp) => {
    let h = hp;
    if (ef.maxHp) h = Math.max(1, h + ef.maxHp);
    if (ef.healPct) h += Math.round((hp || h) * ef.healPct);
    if (ef.hpPct) h = Math.max(1, h + Math.round(h * ef.hpPct));
    if (ef.hp) h = Math.max(1, h + ef.hp);
    return Math.round(h - hp);
  };
  const vecOf = (ef, hp) => {
    ef = ef || {};
    const v = {
      atk: ef.atk || 0, def: ef.def || 0, gold: ef.gold || 0, ember: ef.ember || 0,
      hp: vDelta(ef, hp), block: ef.block ? 1 : 0, useBlock: -(ef.useBlock || 0),
    };
    Object.keys(ef.keys || {}).forEach((k) => { v['key_' + k] = ef.keys[k]; });
    return v;
  };
  const dom = [];
  GD.events.forEach((e) => {
    for (let i = 0; i < e.options.length; i++) {
      for (let j = 0; j < e.options.length; j++) {
        if (i === j) continue;
        let geAll = true, anyStrict = false;
        for (const hp of [100, 500]) {
          const a = vecOf(e.options[i].effect, hp), b = vecOf(e.options[j].effect, hp);
          for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
            const av = a[k] || 0, bv = b[k] || 0;
            if (av < bv) { geAll = false; break; }
            if (av > bv) anyStrict = true;
          }
          if (!geAll) break;
        }
        if (geAll && anyStrict) dom.push(`${e.id}[${j}]「${e.options[j].label}」被[${i}]「${e.options[i].label}」支配`);
      }
    }
  });
  ok(dom.length === 0, `路遇同屏不许有「每一项都 ≤ 另一项且至少一项更差」的被支配选项（命中：${dom.join('；') || '无'}）`);
  const vet = GD.events.find((e) => e.id === 'veteran');
  const v0 = vet && vet.options[0], v1 = vet && vet.options[1];
  ok(!!v0 && v0.effect.def === 2 && v0.effect.atk === -1
    && /防御 \+2/.test(v0.tip) && !/防御 \+1/.test(v0.tip)
    && !!v1 && v1.effect.def === 1 && !!v1.effect.block,
    '独臂老兵「跟他学举盾」是真取舍：防御 +2 换攻击 −1（设计笔记 §二十一 原值），不再被「讨教格挡（格挡 + 防御 +1）」白白支配');
}

// 后段「锁梁」档的新事件（2026-12-13 18:0x 定向扩展）：壁龛里那五处行李堆让玩家一路看见
// 「八个人的行李」，却从没遇上一个真属于某个人的包——这条补那一格。钉三件：还在册、
// 两个选项都写全（动作名/明码/回执）、价码不越出同档区间（不然它就成了后段唯一值得抽的事件）。
{
  const e = GD.events.find((x) => x.id === 'packs');
  ok(!!e && e.tier === 'c', 'c 档（锁梁之后才抽得到）确有「空了的包」这条路遇');
  ok(!!e && e.options.length === 2 && e.options.every((o) => o.label && o.tip && o.msg),
    '两个选项都有动作名 / 明码 / 回执（缺一样玩家就只看见半个选择）');
  const cBand = GD.events.filter((x) => x.tier === 'c');
  ok(cBand.length >= 8, `c 档仍有 ≥8 条（实得 ${cBand.length}；少了＝后段反复抽到同一条）`);
  const over = [];
  cBand.forEach((ev) => ev.options.forEach((o) => {
    const ef = o.effect || {};
    if (ef.gold > 40) over.push(ev.id + ' gold=' + ef.gold);
    if (ef.hpPct && ef.hpPct < -0.14) over.push(ev.id + ' hpPct=' + ef.hpPct);
    if (ef.ember > 4) over.push(ev.id + ' ember=' + ef.ember);
  }));
  ok(over.length === 0, 'c 档价码都在既有区间内（gold ≤40 / hpPct ≥ −14% / ember ≤4）：' + (over.join(',') || 'ok'));
}

// 源码契约：这三块不许在 main.js 里再手写一份
const evCalls = ['View.altarModel', 'View.echoModel', 'View.eventModel'];
ok(evCalls.every((w) => mainSrc.indexOf(w) >= 0), 'main.js 必须走这三个入口（不许绕过）');
const evGone = ['行李里已经空了', '锁匠倒下了 · 塔从墙上取下一枚锁环', '金币不够\' ? `还差', '学会格挡（战斗中点盾，承伤 −40%）；若已会'];
ok(evGone.every((w) => mainSrc.indexOf(w) < 0), '三块面板的文案与「缺多少」判断已不在 main.js（各说各话的源头）');
ok(mainSrc.indexOf('Engine.eventShortfall') >= 0, '缺多少由引擎判（唯一判据），不是展示层自己乘减');
ok(viewSrc.indexOf('Engine.') < 0 && viewSrc.indexOf('eventCost') < 0, 'view.js 仍不碰引擎（判据在引擎，文案在视图）');

// 图鉴详情条会按 flex 压矮列表（2026-12-01 22:0x 打磨）：被点的那张卡会被新的下沿切掉半行
// （15:0x 实拍）。修法是把卡就地拉到可见，两条入口（藏品卡 / 成就卡）都得调它——只修一条，
// 另一条就还留着同一处。这里钉住「两条都调」+「补滚是手算 scrollTop 而不是 scrollIntoView」。
{
  const mainSrc2 = stripComments(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'main.js'), 'utf8'));
  ok(/function keepCardVisible\(area, card\)[\s\S]{0,400}?area\.scrollTop \+=/.test(mainSrc2),
    '图鉴列表的「把被点的卡拉回视口」是手算 scrollTop（面板短，要一按到位）');
  ok((mainSrc2.match(/keepCardVisible\(el\.colBody, b\)/g) || []).length === 2,
    '藏品卡与成就卡两条入口都调 keepCardVisible（只修一条等于没修）');
}

// 图鉴首开空态（2026-12-03 02:2x）：新玩家的「构筑档案」「决战余裕」必然是空的，两块各带标题各占一框，
// 320×480 上把藏品组推到 393px，而面板视口只有 213px——图鉴打开，一件藏品都看不见，先看见两段「还没…」。
// 改法是把空态并成一句；这里守三件：只有一处判据、两个去处不许并掉、跳转签排在统计块之前（首开够得着）。
{
  const m3 = stripComments(mainSrc);
  ok(m3.indexOf('html += statBoards();') >= 0, '图鉴统计块走 statBoards() 一处（合并与否只有这一个判据）');
  ok(m3.indexOf('html += ringStatBoard();') < 0 && m3.indexOf('html += marginStatBoard();') < 0,
    'openCollection 不许再各自拼两块统计（拆开就回到「两段还没」）');
  ok(/function statBoards\(\)[\s\S]{0,600}?RING_SRC_LINE[\s\S]{0,120}?碑魔/.test(m3),
    '空态合并句同时交代锁环与余裕两个去处（锁环那句引 RING_SRC_LINE，碑魔那句就在本句）');
  ok(m3.indexOf('class="col-jump"') >= 0 && m3.indexOf('class="col-jump"') < m3.indexOf('html += statBoards();'),
    '分区跳转签排在统计块之前（320×480 上它在 178px、视口 213px，排后面就等于首开没有导航）');
  // 同一句话两处要说（单块空态 / 合并句）时只许有一个来源：字面只出现在 `RING_SRC_LINE`，其余引常量
  ok((m3.match(/三枚让你挑/g) || []).length === 1 && m3.indexOf('const RING_SRC_LINE') >= 0
    && (m3.match(/RING_SRC_LINE/g) || []).length >= 3,
    '「锁环从哪来」只有一句（RING_SRC_LINE），单块空态与合并句都引它');
}

// ---------- 图鉴：顺序 / 承伤档位 / 边际收益（第七刀，此前只能靠截图看「画出来的字」） ----------
const CX_MON = {
  a: { name: '甲', emoji: '🅰', kind: '活', hp: 10, atk: 5, def: 1, gold: 3, exp: 2, trait: 'first' },
  b: { name: '乙', emoji: '🅱', kind: '亡', hp: 20, atk: 8, def: 2, gold: 5, exp: 4 },
  g: { name: '幽灵', emoji: '👻', kind: '亡', hp: 1, atk: 0, def: 0, gold: 0, exp: 0, ghost: true },
  c: { name: '丙', emoji: '🅲', kind: '活', hp: 30, atk: 9, def: 3, gold: 7, exp: 6, boss: true, chapter: 3 },
  d: { name: '丁', emoji: '🅳', kind: '活', hp: 40, atk: 2, def: 0, gold: 9, exp: 8 },
};
const CX_FLOORS = [
  { map: ['..b....'] },                                    // 乙：第 1 层先出现
  { map: ['.......'] },
  { map: ['..a.c..'] },                                    // 甲 / 丙：第 3 层
];
const cxBase = { monsters: CX_MON, floors: CX_FLOORS, traits: { first: { icon: '◈', name: '先攻' } }, maxHp: 400 };
const cxEmpty = V.codexModel(cxBase);
// 2026-12-04 改口径：没出场的怪**不列**（此前是「排末尾」）。
// 理由：图鉴是「按当前属性测算」的量具，末尾那排永不出现的怪读起来是假钩子——
// 全塔 46 层里 10 只旧世界的怪（蝙蝠/史莱姆/骷髅兵…）都排在碑魔之后，玩家会以为还漏了 10 只。
ok(cxEmpty.rows.map((r) => r.ch).join(',') === 'b,a,c',
  `怪物按首次出现楼层排序、没出场的整行不列、ghost 不列（实得 ${cxEmpty.rows.map((r) => r.ch).join(',')}）`);
ok(cxEmpty.rows.every((r) => r.ch !== 'd'), '零出场怪不进图鉴（这一行原来排在末尾，是悬念链尽头的假钩子）');
ok(cxEmpty.rows.every((r) => r.ch !== 'g'), '幽灵不占图鉴格子（它是地图上的陷阱，不是可打的怪）');

// 承伤档位：破不了防 / 无伤 / ≥1/4 最大生命 / 其它
const lossOf = (damage) => V.codexModel(Object.assign({}, cxBase, {
  predict: (ch) => (ch === 'a' ? { damage } : null),
})).rows.find((r) => r.ch === 'a');
ok(lossOf(null).loss === '无法破防' && lossOf(null).lossCls === 'danger', '打不动写「无法破防」并标红（不许写成 −0）');
ok(lossOf(0).loss === '无伤' && lossOf(0).lossCls === 'safe', '零承伤写「无伤」走绿档');
ok(lossOf(100).lossCls === 'danger', '承伤正好 1/4 最大生命就标红（>= 判据，不留边界洞）');
ok(lossOf(99).loss === '-99' && lossOf(99).lossCls === 'warn', '99 < 1/4 走提醒档');

// 承伤判据只有一处：图鉴与「怪物速查卡」共用 lossModel（此前两处各写一份，连破防的写法都不一样）
ok(V.lossModel({ pred: null, maxHp: 400 }).kind === 'unknown', '没有预测（还没照过面）给 ??');
// 「差 N 攻」不是「攻 +N」（2026-12-11）：`攻+N` 在本作里是拾取/齿印的收益写法，
// 长在破防提示上会被玩家读成「打它我能涨攻」。
ok(V.lossModel({ pred: { damage: null }, maxHp: 400, needAtk: 3 }).text === '差 3 攻才能破防', '速查卡给得出缺几点攻');
ok(V.lossModel({ pred: { damage: null }, maxHp: 400 }).text === '无法破防', '图鉴给不出数字时只说「无法破防」');
ok(V.lossModel({ pred: { damage: 120 }, maxHp: 400 }).text === '-120', '有承伤写成 -N，档位由同一个阈值判');

// 边际收益那一行：有数字 / 有特性但打不过 / 两者都没有
const cxMg = V.codexModel(Object.assign({}, cxBase, {
  margin: (ch) => (ch === 'a' ? { atk: 3, def: 1, base: 0 } : ch === 'c' ? { atk: 2, def: 2, base: 30 } : null),
}));
const r1 = cxMg.rows.find((r) => r.ch === 'a');
const r3 = cxMg.rows.find((r) => r.ch === 'c');
const r4 = cxMg.rows.find((r) => r.ch === 'b');   // 2026-12-04：丁零出场、已不进图鉴，改拿乙（有出场、无特性）验同一判据
ok(r1.margin && r1.margin.atk === 3 && r1.margin.noDamage === true, '已无伤：base 0 传给展示层写「（已无伤）」');
ok(r3.margin.noDamage === false && r3.hasTrait === false, '没有特性的怪照样能报边际收益');
ok(r4.margin === null && r4.marginEmpty === true, '既无特性又算不出边际：整行不摆（不许画出空行）');
const cxStuck = V.codexModel(Object.assign({}, cxBase, { margin: () => null }));
const r1s = cxStuck.rows.find((r) => r.ch === 'a');
ok(r1s.hasTrait === true && r1s.margin === null && r1s.marginEmpty === false,
  '有特性但打不过：那一行仍要出现（写「暂时打不过」），不能因为没数字就整行消失');
// 数值行写「血」不写「HP」（2026-12-04 加练·游戏性焦点D）：战前卡说的是「你 900 血 · 它 1200 血」，
// 图鉴是同一件事的另一屏——一句话里两个词，玩家得在脑里换算一次。
ok(r1s.trait.icon === '◈' && r1s.trait.cls === 't-first' && r1s.stat === '血 10 · 攻 5 · 防 1',
  '特性图标与数值行的字段取自怪物表（换数值就跟着换；血量与战前卡同词「血」）');
ok(r1s.reward === '3💰 2✨' && r4.reward === '5💰 4✨', '掉落行按金/经验拼，币种不写错');

// 人物：分母跟着人物表走（原来写死 8），没相遇只写「尚未相遇」不剧透身份
const cxChars = V.codexModel(Object.assign({}, cxBase, {
  characters: [
    { who: '老者', role: '塔里的向导', cap: 'c1' },
    { who: '抄名的', role: '名册之锁', cap: 'c2' },
    { who: '无名氏', role: '谁', cap: 'c3' },
  ],
  met: (who) => who !== '无名氏',
}));
ok(cxChars.metLine === '已相遇 2 / 3 · 点开看大图', `已相遇分母取人物表长度（实得「${cxChars.metLine}」）`);
ok(cxChars.chars[2].roleText === '尚未相遇' && cxChars.chars[0].roleText === '塔里的向导', '没相遇不报身份');
ok(cxChars.chars[1].boss === true && cxChars.chars[0].boss === false, 'Boss 标记来自 view.js 的名单（不在渲染层各写一份）');

// 真数据：会出现的怪一个不漏、一个不重，Boss 出现在它自己的楼层之前
// 2026-12-04 改口径：分母从「怪物表全部」改成「地图上真出现过的」——
// 图鉴是测算量具，列一只本塔一格都没有的怪（旧世界 10 只）等于给玩家一个假钩子。
{
  const real = V.codexModel({ monsters: GD.monsters, floors: GD.floors, traits: GD.TRAITS, maxHp: 1000 });
  const onMap = new Set();
  GD.floors.forEach((f) => (f.map || []).forEach((row) => { for (const c of row) onMap.add(c); }));
  const live = Object.keys(GD.monsters).filter((ch) => GD.monsters[ch] && !GD.monsters[ch].ghost);
  const want = live.filter((ch) => onMap.has(ch));
  const seq = real.rows.map((r) => r.ch);
  const stray = seq.filter((ch) => !onMap.has(ch));
  ok(seq.length === want.length && new Set(seq).size === seq.length && stray.length === 0,
    `真数据图鉴：出现的怪一个不漏一个不重、不出现的整行不列（${seq.length} / ${want.length}，多出 ${stray.join(',') || '无'}）`);
  const names = real.rows.map((r) => r.name);
  ok(names.indexOf('墨妖') >= 0 && names.indexOf('墨妖') < names.indexOf('碑魔'), '第 3 层的锁匠排在第 12 层之前（顺序＝认识它们的顺序）');
  // 2026-11-28：四位章节 Boss + 三枚齿塔守门兽，共 7 位
  ok(real.rows.filter((r) => r.boss).length === 7, '七位 Boss（四章 + 三齿）都带 Boss 标');
}

// ---------- 图鉴：行上那个「第几层」到底是谁的层 ----------
// 2026-12-04 17:0x：这里原来是 `m.chapter` 拼「N章」，两处都错——
//   ①锈齿/灰齿/钟齿没有 chapter 字段 ⇒ 屏上写「0章」（实拍 `codexrows.png` 抓到的）；
//   ②墨妖/魔王/钟妖/碑魔的 chapter 是「倒下给第几章的环」，它们全在无名塔 ⇒ 屏上写「1章」，
//     而玩家读到的是位置，直接错三章。
// 现在唯一来源＝地图（首次出现的层 → 该层的塔），所以断言也要按地图独立算一遍再比。
{
  const fx = V.codexModel(Object.assign({}, cxBase, {
    floorNo: (fi) => fi + 1,
    towerOf: (fi) => ({ name: fi < 1 ? '甲塔' : '乙塔', floors: [0, 1, 2] }),
  }));
  ok(fx.rows.map((r) => r.floorNo).join(',') === '1,3,3',
    `图鉴行报的是「第一次撞见它的那一层」（实得 ${fx.rows.map((r) => r.floorNo).join(',')}）`);
  ok(fx.rows[0].newTower === true && fx.rows[1].newTower === true && fx.rows[2].newTower === false,
    '换塔时那一行打「分塔小标题」标记，同塔内不打（否则每行都顶一条标题）');
  ok(fx.rows[0].towerCount === 1 && fx.rows[1].towerCount === 2, '小标题里的「N 只」按塔数，不按行数');

  const real2 = V.codexModel({ monsters: GD.monsters, floors: GD.floors, traits: GD.TRAITS, maxHp: 1000, floorNo: GD.floorNo, towerOf: GD.towerOf });
  // 独立算一遍「每只怪第一次出现在哪一层、属于哪座塔」，再和图鉴行比
  const firstAt = {};
  GD.floors.forEach((f, fi) => (f.map || []).forEach((row) => {
    for (const ch of row) if (GD.monsters[ch] && !GD.monsters[ch].ghost && firstAt[ch] === undefined) firstAt[ch] = fi;
  }));
  const badFloor = real2.rows.filter((r) => r.floorNo !== GD.floorNo(firstAt[r.ch]));
  ok(badFloor.length === 0,
    `每一行的层号 == 它在地图上第一次出现的层（错：${badFloor.map((r) => r.name + '/' + r.floorNo).join(',') || '无'}）`);
  const badTower = real2.rows.filter((r) => r.tower !== GD.towerOf(firstAt[r.ch]).name);
  ok(badTower.length === 0, `每一行的塔名 == 它第一次出现那座塔（错：${badTower.map((r) => r.name).join(',') || '无'}）`);
  const floorsSeq = real2.rows.map((r) => r.floor);
  ok(floorsSeq.every((f, i) => i === 0 || f >= floorsSeq[i - 1]),
    '层号随行号不减（升序排了就得在行上看得见，否则「下一只什么时候遇到」还是要靠猜）');
  ok(real2.rows.filter((r) => r.newTower).length === new Set(real2.rows.map((r) => r.tower)).size
    && real2.rows.filter((r) => r.newTower).reduce((n, r) => n + r.towerCount, 0) === real2.rows.length,
    '分塔标题条数 == 出现的塔数，且每条「N 只」加起来等于总行数');
  // 三位塔门 Boss 曾经写「0章」——现在它们必须报自己那座塔的层号（锈齿在锈塔第 5 层）
  const gateBoss = real2.rows.filter((r) => ['锈齿', '灰齿', '钟齿'].includes(r.name));
  ok(gateBoss.length === 3 && gateBoss.every((r) => r.floorNo >= 1 && r.chapter >= 1),
    `三座塔门 Boss 报得出层号与章（实得 ${gateBoss.map((r) => r.name + ':' + r.floorNo + '层/' + r.chapter + '章').join(' ')}）`);
  // 四位锁匠全在无名塔：行上写「1章」会把位置说错三章
  const locks = real2.rows.filter((r) => ['墨妖', '魔王', '钟妖', '碑魔'].includes(r.name));
  ok(locks.length === 4 && locks.every((r) => r.tower === GD.towers[GD.towers.length - 1].name),
    `四位锁匠都报无名塔（实得 ${locks.map((r) => r.name + '@' + r.tower).join(' ')}）`);
}

// 源码契约：那个签里不许再出现怪物表的 `chapter`（它有两个意思，屏上只能有一个）
ok(!/\$\{r\.chapter\}章/.test(mainSrc), '图鉴行不再拿怪物表的 chapter 拼「N章」（3 位塔门 Boss 没这个字段 ⇒ 屏上写「0章」）');
ok(mainSrc.indexOf('${r.floorNo}层') >= 0, '图鉴行写层号（36 行都挂，不只是 Boss）');
// 名字后面挂两枚签（层号 + 族）时，四字名（灰烬祭司）在 384 宽下会把第二枚挤到下一行——
// 实拍 `codexrows.png` 抓到的。族那一枚撤掉了：剪影的族色环就在同一行，字是同一份编码的第二遍。
ok(mainSrc.indexOf('${r.kind}') < 0, '图鉴行不再挂族字签（族由剪影的族色环表达；两枚签会把长名挤成两行）');
ok(/cx-sec cx-tower/.test(mainSrc) && /r\.newTower/.test(mainSrc) && /r\.towerCount/.test(mainSrc),
  '图鉴按塔分段：小标题读模型给的 newTower / towerSpan / towerCount，渲染层不再自己数一遍分组');

// 源码契约：这三条规则不许在 main.js 里再手写一份
ok(mainSrc.indexOf('View.codexModel') >= 0 && mainSrc.indexOf('View.lossModel') >= 0, '图鉴与速查卡必须走模型入口（不许绕过）');

// 「怪的血攻防 / 这一战掉多少」是窥探之镜（10 金）卖的东西（2026-12-14 用户报障：
// 没有镜子，点一下怪就已经写着会掉多少血 ⇒ 镜子白买）。此前速查卡的注释写着「没买镜子写 ??？」，
// 代码里却没判——注释与实现打架。这三处（速查卡 / 战前面板 / 卡关条）必须共用同一道门。
{
  const gate = (mainSrc.match(/foeInfoKnown\(/g) || []).length;
  ok(/function foeInfoKnown\(/.test(mainSrc), '怪情门禁只许有一个函数（foeInfoKnown）');
  ok(gate >= 4, '速查卡 / 战前面板 / 卡关条 三处都要过 foeInfoKnown（现 ' + gate + ' 处）');
  ok(!/HP <b>\$\{m\.hp\}<\/b>/.test(mainSrc), '速查卡不许把怪血量裸写上屏（要先过门禁）');
  ok(!/· 它 \$\{m\.hp\} 血`/.test(mainSrc), '战前面板不许把怪血量裸写上屏');
  ok(mainSrc.indexOf('−??</b>') >= 0, '没有镜子时战前卡的代价那一格写 −??');
}
ok(mainSrc.indexOf('点开看大图') < 0 && mainSrc.indexOf('尚未相遇') < 0, '「已相遇 N / M」与「尚未相遇」只在 view.js 生成');
ok(mainSrc.indexOf('maxHp * 0.25') < 0, '承伤标红的 1/4 阈值只在 view.js（两处各写一份就会各说各话）');
ok(mainSrc.indexOf('老者 · 提灯的人 · 塔里唯一还肯说话的人') < 0, '人物表只在 view.js 定义（main.js 不再有第二份）');

// ---------- 「这是不是我自己那局」：贴码时挡自己的成绩（2026-11-16 社交面收口）----------
// 旧实现是「把名录排第一的那一局重编成码，跟贴进来的字符串比」：只比一局，于是贴自己**别的**那一局
// （刚打完那局常常不是最好的那局）的码会被当成朋友进榜——自己刷自己的榜，还多一条同名的「挑战·朋友」。
{
  const mine = [
    { ending: 'plain', vow: 'mercy', floor: 5, level: 6, steps: 460, time: 1220, seal: 'ward', goals: 1, margin: 'B', daily: '' },
    { ending: 'true', vow: 'none', floor: 12, level: 18, steps: 900, time: 2600, seal: 'clear', goals: 4, margin: 'S', daily: '2026-11-16' },
  ];
  const sameAsMine = Object.assign({}, mine[0]);
  ok(V.sameRun(mine[0], sameAsMine), '同一局（逐字段一致）判为同一局');
  ok(V.isMine(sameAsMine, mine), '贴自己的码 → 认得出是自己');
  ok(V.isMine(Object.assign({}, mine[1]), mine), '不是「排第一那一局」的自己的另一局，同样认得出来');
  ok(!V.sameRun(mine[0], Object.assign({}, mine[0], { time: 1221 })), '用时差 1 秒就不是同一局');
  ok(!V.sameRun(mine[0], Object.assign({}, mine[0], { vow: 'greed' })), '誓约不同不是同一局');
  ok(!V.sameRun(mine[0], Object.assign({}, mine[0], { daily: '2026-11-15' })), '日签不同不是同一局');
  ok(!V.sameRun(mine[0], Object.assign({}, mine[0], { goals: 2 })), '回响章数不同不是同一局');
  ok(!V.isMine({ ending: 'plain', vow: 'mercy', floor: 5, level: 6, steps: 461, time: 1220, seal: 'ward', goals: 1, margin: 'B', daily: '' }, mine),
    '朋友那局只差一步 → 不是自己');
  ok(!V.isMine(sameAsMine, []) && !V.isMine(sameAsMine, null), '还没打过任何一局时不会误判（空名录 / 无名录）');
  ok(V.sameRun({ floor: 3 }, { floor: 3, margin: undefined, daily: undefined }), '老名录缺 margin / daily 字段时不误判成别人');
  ok(!V.sameRun(null, mine[0]) && !V.sameRun(mine[0], undefined), '空入参不崩');
}
// 源码契约：主代码不许再自己拼一份「我的码」
ok(mainSrc.indexOf("Object.assign({ vow: 'none' }, loadBoard()[0])") < 0, '「这是不是我的码」不许重编码比字符串（誓约会漏）');
ok(mainSrc.indexOf('View.isMine') >= 0, '贴码时的自我识别走 view.js');

// ---------- 挑战链接（社交面）：发送的是链接，码只是链接里的一段 ----------
// 社交链路唯一的摩擦是「50 多个字符」：复制码 → 粘到聊天 → 对方再找到榜面板 → 贴进来。
// 下面这几条守的就是「发出去的那串东西」：既有参数不能丢（丢了线上打不开）、旧参数不能叠、
// 码不能二次转义（base64url 本来就安全，转了只会变长变丑）、落地后参数要能干净冲掉。
{
  const code5 = C.encode(sum); // 与上面同一个 v5 码
  const page = 'https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ';
  const link = V.rivalLink(page, code5);
  ok(link.indexOf('sharecode=U7XMLC2NKJ') > 0, '链接必须保留 sharecode（丢了线上直接 403）');
  ok(link.indexOf('rival=' + code5) > 0, '链接里带的码就是面板上那串（不做二次转义）');
  ok(link.indexOf('%2E') < 0 && link.indexOf('%2D') < 0 && link.indexOf('%5F') < 0,
    '码里的 . - _ 都是 URL 安全字符，不该被转义（转完又长又不可读）');
  const twice = V.rivalLink(link, code5);
  ok((twice.match(/rival=/g) || []).length === 1, '连点两次不该叠出两个 rival 参数');
  const swapped = V.rivalLink(link, 'TM5.NEWCODE-x_y');
  ok(swapped.indexOf('NEWCODE-x_y') > 0 && swapped.indexOf(code5) < 0, '换一局再复制 → 旧码被替换掉');
  ok(V.rivalLink(page, '') === '' && V.rivalLink(page, null) === '' && V.rivalLink('', code5) === '',
    '还没通关（空码）或拿不到地址时返回空串，不生成半截链接');

  // 「这个宿主能不能真的发出点开就收下的链接」——APK 里 location.href 是 https://localhost/
  // （capacitor 的 androidScheme: https），拼出来的链接只有自己手机能开、还缺 sharecode（网关 403）。
  // 判据收在 View.shareBaseOk 一处，main.js 据此改发码。
  ok(V.shareBaseOk(page) === true, '线上域名可以发链接');
  ok(V.shareBaseOk('https://localhost/?x=1') === false && V.shareBaseOk('http://127.0.0.1:8080/') === false,
    'APK / 本机 serve 的宿主不算能发（链接发出去对方打不开）');
  ok(V.shareBaseOk('file:///D:/lhui/TowerMates/index.html') === false, '双击打开的 file: 也不算');
  ok(V.shareBaseOk('') === false && V.shareBaseOk(null) === false, '拿不到地址时保守判否（宁可发码）');
  // 2026-12-16 03:0x：判据收进 `shareMode` 局部量（= View.boardShareMode(location.href)，
  // 内部就是 shareBaseOk）——旧文案钉的是 main.js 里直呼 `View.shareBaseOk(location.href)` 的字面，
  // 改走同一判据的出口函数后字面变了、行为没变；钉改成咬行为那句分叉。
  ok(/const shareMode = View\.boardShareMode\(location\.href\)/.test(mainSrc)
    && /if \(shareMode !== 'link'\) \{/.test(mainSrc),
    '复制链接前先问宿主能不能发（不问就会把 https://localhost/?rival=… 复制给玩家；判据＝boardShareMode＝shareBaseOk）');

  ok(V.withoutRival('https://x.test/?sharecode=A&rival=TM5.x#demo=1,2,3') === '/?sharecode=A#demo=1,2,3',
    '落地冲参数：只去掉 rival，其余参数与 hash 一个不动');
  ok(V.withoutRival('https://x.test/?rival=TM5.x') === '/', '只有 rival 时冲成干净的根路径');
  ok(V.withoutRival(page) === '/?sharecode=U7XMLC2NKJ', '本来没有 rival 也不会改坏地址');

  ok(V.rivalFromSearch('?sharecode=A&rival=' + code5) === code5, '从地址读回码');
  ok(V.rivalFromSearch('?rival=%20' + code5 + '%20') === code5, '前后空白要吃掉（聊天软件常在链接尾部带空格）');
  ok(V.rivalFromSearch('?sharecode=A') === '' && V.rivalFromSearch('') === '' && V.rivalFromSearch(null) === '',
    '没有 rival 参数时返回空串');

  // 2026-12-16 12:0x：贴码先摘码（朋友转来的是整段聊天/整条链接，不一定是干净的裸码）
  ok(V.extractRivalCode('  ' + code5 + '\n ') === code5, '裸码前后空白/换行要吃掉');
  ok(V.extractRivalCode('帮我看看 https://x.test/?sharecode=A&rival=' + code5 + ' 这局') === code5,
    '整条链接带前后话：从 ?rival= 里摘码');
  ok(V.extractRivalCode('https://x.test/?rival=' + encodeURIComponent(code5) + '&x=1') === code5,
    '链接里的码被转义过也要解回来（& / # 后面的参数不带进来）');
  ok(V.extractRivalCode('朋友说：TM5.ABC-def_123 你试试') === 'TM5.ABC-def_123',
    '没有链接时从聊天里认 TM<n>. 码');
  ok(V.extractRivalCode('') === '' && V.extractRivalCode(null) === '' && V.extractRivalCode('   ') === '',
    '空输入返回空串（调用方据此提示，不把空串送去 decode）');
}
// 源码契约：这一串只许在 view.js 里拼（main.js 再手写一份就会漏 sharecode / 叠参数）
ok(mainSrc.indexOf('View.rivalLink') >= 0 && mainSrc.indexOf('View.rivalFromSearch') >= 0
  && mainSrc.indexOf('View.withoutRival') >= 0, '复制链接 / 落地收下 / 冲参数三处都走 view.js');
ok(mainSrc.indexOf("searchParams.set('rival'") < 0, 'main.js 不许自己拼链接（参数口径只留一处）');
{
  const htmlSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  const cssSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'css', 'style.css'), 'utf8');
  ok(htmlSrc.indexOf('id="btnCopyLink"') > 0 && htmlSrc.indexOf('id="btnCopyCode"') > 0,
    '面板上「复制码」与「复制挑战链接」两颗按钮都在');
  ok(cssSrc.indexOf('.code-acts') >= 0 && cssSrc.indexOf('#btnCopyLink') >= 0,
    '两颗按钮并排一行且有外观（si-buy 的金框规则在 .shop-item 作用域里，不补就落回 UA 默认白砖）');
  // 反馈通道契约：榜单是整屏浮层（z-index 20），日志区被压住 —— 复制这条路不许只写日志
  ok(mainSrc.indexOf('function flashBtn(') > 0 && mainSrc.indexOf("flashBtn(btn, '已复制 ✓')") > 0,
    '复制成功时按钮就地换文案（不靠被浮层盖住的日志）');
  ok(mainSrc.indexOf("log('先打完一局才有挑战码'") < 0 && mainSrc.indexOf("log('先打完一局才有挑战链接'") < 0,
    '占位符 / 没码这条路不许写进日志（浮层下看不见），必须走提示条 + 按钮');
  // ↑ 上面那条是「两条字面量」的黑名单：只要换个说法（或漏掉某条出口）就静默失效。
  // 2026-11-17 变体 4 实证：把「没有可选中对象」那条出口改成 `log(...); return;`（按钮不动、无提示条）
  // 时它照样绿——所以真正的规矩要按**函数体**守：copyText 里每条出口都得动按钮或弹提示条。
  const copyAt = mainSrc.indexOf('function copyText(');
  const copyBody = copyAt < 0 ? '' : mainSrc.slice(copyAt, mainSrc.indexOf('\n    function ', copyAt + 10));
  ok(copyAt >= 0 && copyBody.length > 400, '能切出 copyText 函数体（切不出来下面那条就是假绿）');
  {
    const silent = [];
    const lines = copyBody.split('\n');
    lines.forEach((line, i) => {
      if (line.indexOf('log(') < 0) return;
      const win = lines.slice(i, i + 3).join('\n');
      if (win.indexOf('warn(') < 0 && win.indexOf('flashBtn(') < 0) silent.push(line.trim().slice(0, 46));
    });
    ok(silent.length === 0,
      `复制这条路的每条出口都有可见反馈（只写日志＝在浮层下面看不见；违规：${silent.join(' / ') || '无'}）`);
    ok((copyBody.match(/flashBtn\(/g) || []).length >= 4,
      '复制这条路至少四条出口都动了按钮（没码 / 占位符 / 已复制 / 已选中 / 失败）');
  }
  ok(cssSrc.indexOf('#btnCopyLink.done') >= 0, '「已复制」这个状态有自己的样式（金框亮一档）');
  // 结算页的分享出口（2026-11-17 社交加练）：刚通关是全游戏最想告诉别人的一刻，
  // 码就摆在屏幕上却没有搬走的办法——要复制得先进榜单，而那两颗复制的是「历史最好一局」。
  // 四条一起守：元素在 / 走同一条出口 / 有外观（si-buy 的规则在别处作用域）/ 死亡局藏起来。
  ok(htmlSrc.indexOf('id="btnEndShare"') > 0, '结算页有「把这一局发给朋友」一颗出口');
  ok(mainSrc.indexOf("copyLinkOf($('endCode')") > 0,
    '结算页那颗走的是与榜单同一条拼链接出口（不是又手写一份读码 + 拼链接）');
  ok(cssSrc.indexOf('#btnEndShare') > 0 && cssSrc.indexOf('#btnEndShare.done') >= 0,
    '结算页按钮有自己的外观与「已复制」态（不许落回 UA 默认白砖）');
  // 2026-11-29 09:5x 改口：死亡页此前整块藏起来是对的（那一格写死「—— 未达结局 ——」，
  // 露出来就是一颗只会说「先打完一局」的死按钮）；现在败局真的给码，藏起来反而把唯一出口藏了。
  // 三条一起守：不许再按 death-mode 藏 / 死亡页真写出码 / 自己贴回来能认出来。
  ok(!/#endOverlay\.death-mode \.code-acts\s*\{[^}]*display:\s*none/.test(cssSrc),
    '死亡页的分享出口不许再按 death-mode 藏起来（败局也有码）');
  ok(mainSrc.indexOf('writeEndCode(sum);') > 0
    && mainSrc.indexOf('function writeEndCode(sum)') > 0,
    '败局的码与胜局同一条编码出口（走 writeEndCode，不是又写一份拼码）');
  ok(cssSrc.indexOf('.death-mode .code-acts .si-buy') > 0,
    '死亡页那颗按钮跟着铁灰调去金（灰屏上亮一块金＝把败局读成胜局）');
  ok(htmlSrc.indexOf('id="endCodeHint"') > 0 && mainSrc.indexOf("codeHint.hidden = false") > 0
    && mainSrc.indexOf('winHint.hidden = true') > 0,
    '败局码旁边有一句说明，且胜局会把这句撤掉（上一局死在半路，这一局通关时不能还挂着）');
  // 自己贴回来的守卫：名录只收通关局，败局码光靠 isMine(rec, loadBoard()) 认不出自己 ⇒ 多一行「挑战·自己」
  ok(mainSrc.indexOf('function saveLastRun(') > 0 && mainSrc.indexOf('const isMyRun =') > 0,
    '「这是不是我自己那一局」收在一处（名录 + 最近一局）');
  // 判据放在两条收码口上，不钉写法：2026-12-12 落地抽成 landRival() 时 `else if (isMyRun(rrec))`
  // 变成 `if (isMyRun(rrec)) { …; return false; }`，比写法会假红——语义是「两支都走同一个判据」。
  ok((mainSrc.match(/isMyRun\(/g) || []).length >= 2
    && mainSrc.indexOf("if (isMyRun(rec)) { warn('这是你自己打的成绩')") > 0
    && mainSrc.indexOf('if (isMyRun(rrec))') > 0,
    '两处收码口（贴码 / 链接落地）走的都是这个判据，不是各自再写一份');
  // v7 起结局是三态：`saveLastRun` 若还把 null 写成 'plain'，那「贴自己的码」这一守会在败局上
  // 差一位（解码记录 ending=''、最近一局 ending='plain'）⇒ 榜上多一行「挑战·自己」。
  // 断言盯的是「同源」而不是「写过」：三分支只许在 challenge.js 里有一份，main.js 借出口。
  ok(mainSrc.indexOf('ending: window.Challenge.recordEnd(sum.ending)') > 0,
    '「最近一局」的 ending 走码的同一个出口（三态；败局不许补成 plain，也不许再写第二份三分支）');
  ok(C.recordEnd(null) === '' && C.recordEnd('plain') === 'plain' && C.recordEnd('true') === 'true',
    'recordEnd 三态映射就是名录/最近一局要的形状（空 / plain / true）');
  // 码里的第三态（2026-11-29 加练 社交）：死在塔顶的人此前被榜写成「铁与霜」。
  ok(require('../js/challenge.js').decode(require('../js/challenge.js').encode({ ending: null, floor: 5 })).ending === '',
    '码里「没走到结局」是独立一态（不是 plain 的别名）');
  ok(viewSrc.indexOf("if (e === 'plain' && !r.margin && (r.ver || 0) >= 4) return ''") > 0,
    'v4–v6 老码的塔顶死局有兜底：胜局必带决战余裕，败局那位永远是空');
  ok(mainSrc.indexOf('ver: d.version') > 0, '码来源的记录带着版本（兜底只对它们生效，不误伤微信三态数据）');
  ok(mainSrc.indexOf("if (raw.indexOf('——') === 0)") > 0,
    '占位符（—— 开头那句）不许被拼成链接发出去');
  // 2026-12-13 10:1x（加练 叙事）：占位句原写「—— 通关后生成 ——」，而码是**任何一局**打完
  // （含死局，`saveLastRun` 在胜败两条结算里都调）就有的 ⇒ 那句话把一个死了一局的人挡在分享外面，
  // 与复制键那句「先打完一局才有码」也自相矛盾。判据钉语义不钉措辞：占位句里得有「一局」。
  ok(/:\s*'——[^']*一局[^']*——'/.test(mainSrc), '无码占位句说「打完一局就有」（不许说成通关才有）');
}

// 工匠位次一致性（2026-11-17 叙事加练）：
// 名墙从左到右＝第 1~5 位（炎魔/墨妖/锤魔/钟妖/碑魔），第六位是烛空着的那个签名位
// （＝真结局「第六个名字」）。此前三处各说各的：图鉴把墨妖写成「第一位」（与炎魔撞号）、
// 钟妖/碑魔的章节卡各比名墙晚一位、注释说烛是第四位——玩家读到「第六个名字」时
// 会把它读成碑魔（第六位工匠）。判据只有一个：同一个锁匠在章节卡 / 图鉴 / 名墙顺序里是同一位。
{
  const fs = require('fs'), p = require('path');
  const storySrc = fs.readFileSync(p.join(__dirname, '..', 'js', 'story.js'), 'utf8');
  const dataSrc = fs.readFileSync(p.join(__dirname, '..', 'js', 'data.js'), 'utf8');
  const CN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const wm = /'(守炉的[^']*?)。五道刻完的活计。'/.exec(storySrc);
  ok(!!wm, '名墙上「五道刻完的活计」那句还在（位次以它为准，别改成别的说法）');
  const wall = wm ? wm[1].split('。').filter(Boolean) : [];
  ok(wall.length === 5, `名墙正好列 5 个活计（实得 ${wall.length}：${wall.join('/')}）`);
  const cardRank = {};
  // 用 [^}] 而不是 [\s\S] 圈住同一个对象——否则「炎魔·守炉者」那条（cap 没有位次）
  // 会一路吃到下一条墨妖的 cap，把墨妖整条吞掉（本轮第一版就是这么假绿的）
  for (const m of dataSrc.matchAll(/name:\s*'([^']+)'[^}]{0,160}?title:\s*'[^']{0,12}第([一二三四五六])位工匠/g)) {
    cardRank[m[1]] = CN[m[2]];
  }
  const codexRank = {};
  for (const m of viewSrc.matchAll(/who:\s*'([^']+)'[^}]{0,80}?cap:\s*'[^']*?第([一二三四五六])位工匠/g)) {
    codexRank[m[1]] = CN[m[2]];
  }
  // 2026-11-28 真名制：名墙刻真名，章节卡的 name 仍是塔给的活计名（魔王/墨妖/钟妖/碑魔）
  const alias = { 守炉的: '魔王', 抄名的: '墨妖', 看钟的: '钟妖', 刻碑的: '碑魔' };
  for (const n of ['守炉的', '抄名的', '看钟的', '刻碑的']) {
    const rank = wall.indexOf(n) + 1;
    const key = alias[n] || n;
    ok(rank > 0, `${n} 在名墙上有活计（空位只有一个，留给老者）`);
    ok(cardRank[key] === rank, `${n} 的章节卡位次 = 名墙位置 ${rank}（实得 ${cardRank[key]}）`);
    ok(codexRank[n] === rank, `${n} 的图鉴位次 = 名墙位置 ${rank}（实得 ${codexRank[n]}）`);
  }
  ok(new Set(['守炉的', '抄名的', '看钟的', '刻碑的'].map((n) => cardRank[alias[n] || n])).size === 4,
    '四位锁匠的位次互不重复（同一个数写两处就是对不上）');
  ok(cardRank['碑魔'] !== 6, '无名之锁不是第六位——第六个签名位是老者空着的，否则「第六个名字」会读成碑魔');
  ok(storySrc.indexOf('精灵（第六位工匠') > 0, '注释里精灵是第六位工匠（与「第六个名字」同一个位置）');
  // 锈的先后（2026-12-01 19:5x 加练·叙事）：手记「第一道芯是守炉的——他第一个签名，也第一个被锈吃掉」
  // 与老者「右边那扇红门后面…管账的是我师兄——他第一个签名」两处钉死同一个事实，
  // 而名墙那句原来写「锈吃他（打铁的）比我师兄还早一步」——把打铁的排在师兄前面，两句不可能同时为真。
  // 判据只留一条：没有任何一句能声称某人被锈吃得比师兄更早。
  ok(storySrc.indexOf('比我师兄还早') < 0, '锈的先后只有一条：师兄（守炉的）第一个被锈吃掉，别人不许排在他前面');
}

// 「说明书让人做手机上做不到的动作」（2026-11-17 加练 · 游戏性 焦点 B）：
// 触屏没有 hover。tips / hints 里原来有「悬停能看到效果」——手指按住不放只会弹浏览器菜单；
// 而锁环 / 遗物 chip 早在 11-16 就补了「点一下把效果念出来」的出口，剩下说明书没跟上。
// 另：「顶部三个格子会亮起来」是旧口径——遗物栏按实际持有件数排（一局最多能拿到 7 件），
// 固定说「三个」会让拿到第 4 件的人以为界面出 bug。两条都按源码守，别靠写的人记性。
{
  const fs = require('fs'), p = require('path');
  const storySrc = fs.readFileSync(p.join(__dirname, '..', 'js', 'story.js'), 'utf8');
  ok(storySrc.indexOf('悬停') < 0, '文案里不再出现「悬停」（触屏没有 hover，「够不着的手势」＝假说明书）');
  ok(storySrc.indexOf('三个格子') < 0, '文案里不再写死「三个格子」（遗物栏按实际件数排，最多 7 件）');
  ok(storySrc.indexOf('点一下能看到效果') > 0, '锁环提示改口径为「点一下能看到效果」');
  ok(storySrc.indexOf('点一下能看到它做什么') > 0, '遗物提示改口径为「点一下能看到它做什么」');
}

// 结算摘要里两处 ⓘ 的整句只存在于 title：桌面上悬停可读，触屏上永远打不开。
// 其中「上 S 有两条路」正是决定「再来一局怎么打」的那句话，等于把最有用的一条建议锁进了手机看不见的地方。
// 契约分两头：view.js 得把整句带在 title 上（有内容可念），main.js 得有一次点击出口（点得到）。
{
  const tips = viewSrc.match(/class="brief-tip" title="\$\{[^}]+\}"/g) || [];
  ok(tips.length === 2, `两处 ⓘ 都带着 title 整句（实得 ${tips.length} 处）`);
  ok(mainSrc.indexOf("closest('.brief-tip')") > 0, 'main.js 有 ⓘ 的点击出口（委托到摘要容器）');
  ok(/\$\('endBrief'\)\.addEventListener\('click'/.test(mainSrc), '点击出口挂在 #endBrief 上（摘要重渲不必重绑）');
}

// 图鉴/速查卡/战斗头像的「灯位」背光：径向渐变必须整个落在画布内。
// 半径或圆心一旦超出画布半宽，渐变在四边就不是 0 → 背光被裁成一块硬边亮方块
// （48px 战斗头像上肉眼可见，像给图标垫了块灰牌；11-17 收敛轮就是靠像素采样抓到 x428→429 跳 21 级）。
// 像素判据在 UI 层不好使：剪影本体常常顶到画布边，会把「半透明渗到边上」和「描边抗锯齿」混在一起，
// 所以这条用几何契约守——把三个参数按 ss=100 求值，验证外圆不出界。
{
  const renderSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'render.js'), 'utf8');
  const fn = renderSrc.match(/function iconBackdrop\(ss, light\)\s*\{([\s\S]*?)\n  \}/);
  ok(!!fn, 'render.js 里找得到 iconBackdrop');
  const call = fn ? fn[1].match(/createRadialGradient\(([^)]*)\)/) : null;
  ok(!!call, 'iconBackdrop 用 createRadialGradient 铺背光');
  if (call) {
    const args = call[1].split(',').map((s) => s.trim());
    ok(args.length === 6, `createRadialGradient 六个参数齐全（实得 ${args.length}：${call[1]}）`);
    let v = [];
    try { v = args.map((a) => new Function('ss', 'return (' + a + ');')(100)); } catch (e) { v = []; }
    ok(v.length === 6 && v.every((n) => typeof n === 'number' && isFinite(n)),
      `三个渐变参数都是纯 ss 表达式（${call[1]}）`);
    if (v.length === 6) {
      const [x0, y0, r0, x1, y1, r1] = v;
      ok(x1 - r1 >= -0.01 && y1 - r1 >= -0.01 && x1 + r1 <= 100.01 && y1 + r1 <= 100.01,
        `背光外圆不出画布（圆心 ${x1},${y1} 半径 ${r1}，画布 100×100——出界即硬边方块）`);
      ok(x0 === x1 && y0 === y1, `内外圆同心（${x0},${y0} vs ${x1},${y1}）`);
      ok(r1 > 0 && r1 >= r0, `外半径大于内半径（${r0} → ${r1}）`);
    }
  }
  // 收边：画布四周用 destination-in 淡出。玩家与怪自己的暖光晕（全塔唯一光源）会一路顶到画布边，
  // 没有这层收边就会被硬切一刀，图标底下多出一块有直边的方牌。实测：有收边时 20 只小怪边缘 alpha=0。
  const into = renderSrc.match(/function paintInto\(cv, size, drawer(?:, show)?\)\s*\{([\s\S]*?)\n  \}/);
  ok(!!into && /globalCompositeOperation = 'destination-in'/.test(into[1]), 'paintInto 用 destination-in 给图标收边');
  ok(!!into && /rim\.addColorStop\(1, 'rgba\(0,0,0,0\)'\)/.test(into[1]), '收边是渐变到全透明（不是硬裁）');
}

// ---------- 塔主题必须真的被画出来（2026-11-28 主题轮） ----------
// 数据里写了 paint、渲染层却没用，是这套工程最熟的一种病（「写了名字、效果没到」）。
// 四处都得读 paintOf：地砖底色 / 墙材质 / 火光 / 地纹；地纹还得在静态层里被调用一次。
{
  const rs = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'render.js'), 'utf8');
  const grab = (name) => {
    const m = rs.match(new RegExp('function ' + name + '\\((?:[^)]*)\\) \\{([\\s\\S]*?)\\n  \\}'));
    return m ? m[1] : '';
  };
  ['drawFloorTile', 'drawWall', 'drawTorches', 'drawTowerMotif'].forEach((n) => {
    const body = grab(n);
    ok(!!body && body.indexOf('paintOf(') >= 0, `${n} 读塔的 paint（否则主题只是数据里的空话）`);
  });
  ok(grab('buildStatic').indexOf('drawTowerMotif(map)') >= 0, '静态层真的把地纹画了进去');
  // 主塔不能被打上齿塔的皮肤：paintOf 必须是「按层查塔」，不是按下标硬编码
  ok(/D\.towerOf\(floor\)/.test(grab('paintOf')), 'paintOf 按楼层查塔，主塔回落原来的按层表');
}

// ---------- 每层都得有曲子（2026-12-04 换成 js/score.js 之后） ----------
// 13–21 层曾经整段没有 MOTIFS 条目 ⇒ 进齿塔之后音乐直接静音，而「有没有声音」没人量过。
// 现在乐谱由 SCORE.forFloor 按「塔 + 层号」派生，手写条目已经没有了——那就逐层真算一遍：
// 四塔每一层都要拿到非空的小节表与事件表，且实际最低音不低于 80Hz（掉进次低频就等于静音）。
{
  const vm = require('vm');
  const ctx = { window: {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8'), ctx);
  const G = ctx.GAME_DATA;
  const SCORE = require(require('path').join(__dirname, '..', 'js', 'score.js'));
  const towers = G.towers || [];
  const bad = [];
  let checked = 0;
  towers.forEach((t) => {
    const len = (t.floors && t.floors.length) || 0;
    for (let n = 1; n <= len; n++) {
      checked++;
      const p = SCORE.forFloor({ tower: t.id, floorNo: n, floorLen: len });
      const evs = SCORE.eventsOf(p);
      if (!p || !p.bars || !p.bars.length || !evs.length) { bad.push(t.id + ':' + n + ' 空谱'); continue; }
      let lo = Infinity;
      evs.forEach((e) => {
        (Array.isArray(e.semi) ? e.semi : [e.semi]).forEach((s) => { lo = Math.min(lo, SCORE.hz(p.key, s)); });
      });
      if (!(lo >= 80)) bad.push(t.id + ':' + n + ' 最低 ' + lo.toFixed(1) + 'Hz');
    }
  });
  ok(checked > 0 && !bad.length,
    `每层都有曲子（四塔逐层展开 ${checked} 层，最低音不低于 80Hz）：${bad.length ? bad.slice(0, 6).join(' / ') : '全通'}`);
}

// 图鉴详情条的进场动效（2026-11-17 焦点C）：点卡片换内容是「插入一块可读的东西」，
// 零过渡就是硬切——而全站其它面板都有 popIn/fadeIn。且同一帧里对已有 .show 的元素再 add
// 不会重启 CSS 动画，连点两张卡时第二张会退化成硬切，故必须有「remove → 回流 → add」的重播。
{
  const cssSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const rule = cssSrc.match(/\.col-detail\.show\s*\{([^}]*)\}/);
  ok(!!rule, 'css 里找得到 .col-detail.show 规则');
  ok(!!rule && /animation:\s*popIn\s+0\.16s/.test(rule[1]),
    `详情条有进场动画（此前是裸 display:flex，零过渡）：${rule ? rule[1].trim() : '—'}`);
  const rp = mainSrc.match(/function replayColDetail\(box\)\s*\{([\s\S]*?)\n  \}/);
  ok(!!rp, 'main.js 有 replayColDetail');
  ok(!!rp && /classList\.remove\('show'\)/.test(rp[1]) && /void box\.offsetWidth/.test(rp[1])
    && /classList\.add\('show'\)/.test(rp[1]), '重播是 remove → 强制回流 → add（同帧直接 add 不会重启动画）');
  const calls = (mainSrc.match(/replayColDetail\(box\)/g) || []).length;
  ok(calls >= 2, `藏品卡与成就卡两条路径都走重播（实得 ${calls} 处）`);
}

// 文案契约：格挡比例只许有一个来源（engine 的 BLOCK_BASE / BLOCK_BASE2）。
// 2026-11-20 焦点B：设置面板「玩法」那段写的是「承伤降到 60%」，而真值早就是 55%（11-14 架盾轮改的
// 0.55 / 0.42），玩家读到的说明书与战斗结算差 5 个百分点，零新增元素、纯说谎。
// 这里按「写死的数字必须等于真值」守，别让下一次调比例又只改代码不改字。
{
  const engSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  const htmlSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  const base = Number((/const BLOCK_BASE = ([\d.]+)/.exec(engSrc) || [])[1]);
  const base2 = Number((/const BLOCK_BASE2 = ([\d.]+)/.exec(engSrc) || [])[1]);
  ok(base > 0 && base > 0.1 && base < 1, '读得到 BLOCK_BASE（读不到下面两条就是假绿）');
  ok(base2 > 0 && base2 < base, '读得到 BLOCK_BASE2，且比基础格挡更省（后半部盾谱是强化不是削弱）');
  const want = [Math.round(base * 100), Math.round(base2 * 100)];
  const lits = (src) => Array.from(src.matchAll(/承伤降到\s*\**\s*(\d+)%/g)).map((m) => Number(m[1]));
  const badHtml = lits(htmlSrc).filter((n) => want.indexOf(n) < 0);
  // 2026-12-01：玩法卡正文搬进 data.howtoText()（层数/旧秤层/商人层随塔图变），比例改成运行时由
  // main.js 把引擎常量传进去 ⇒ 不再要求「index.html 里有一句写死的数」，改守「data 里不许写死」。
  // 下面 badHtml / badMain 两条继续守：真有人把数字写回这两份文件，仍须等于真值。
  const dataSrcH = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8');
  ok(!/承伤压到\s*\**\s*\d+%/.test(dataSrcH),
    '玩法卡正文的格挡比例不写死在 data.js（运行时取引擎 BLOCK_BASE / BLOCK_BASE2）');
  ok(/D\.howtoText\(\{[\s\S]{0,200}?block:\s*Engine\.BLOCK_BASE[,}]/.test(stripComments(mainSrc)),
    'main 填玩法卡时确实把引擎的格挡比例传进去（比例只有引擎那一份）');
  ok(badHtml.length === 0, `index.html 写死的格挡比例必须是真值 ${want.join(' / ')}%（违规：${badHtml.join(' / ') || '无'}）`);
  const badMain = lits(mainSrc).filter((n) => want.indexOf(n) < 0);
  ok(badMain.length === 0, `main.js 写死的格挡比例必须是真值 ${want.join(' / ')}%（违规：${badMain.join(' / ') || '无'}）`);
  // 同一件事还有另一种写法：「承伤 −N%」（N = 100−倍率）。战斗面板那颗按钮的静态标记里
  // 一直写着 −40%（初版 0.6 时代的数），运行时被 blockModel 重写，所以没人看见——但只要哪次
  // 重写没跑到（面板没开 / 脚本抛错），玩家读到的就是这句话。静态标记一起守。
  const minus = (src) => Array.from(src.matchAll(/承伤\s*−\s*(\d+)%/g))
    .filter((m) => src.slice(Math.max(0, m.index - 200), m.index).indexOf('格挡') >= 0)
    .map((m) => Number(m[1]));
  const wantMinus = [100 - Math.round(base * 100), 100 - Math.round(base2 * 100)];
  const badMinus = minus(htmlSrc).concat(minus(mainSrc)).filter((n) => wantMinus.indexOf(n) < 0);
  // 2026-11-28：原来这条要求「战斗面板那颗按钮的静态标记里必须有承伤 −N%」。
  // 那颗按钮（连同它的写死 −45%）已在变体 3 收敛轮删掉，标记不复存在 ⇒ 存在性这一半作废；
  // 盖真值的那一半留着——将来谁再往 index.html / main.js 写死一个百分点，仍然当场红。
  // 现在上屏的承伤比例只有一个来源：`view.js` 的战前卡按 blockModel 现算（`承伤 −${pct}%`）。
  ok(badMinus.length === 0,
    `「承伤 −N%」也必须是真值 ${wantMinus.join(' / ')}%（违规：${badMinus.join(' / ') || '无'}）`);
}

// 决策审计工具（tools/decision-audit.js）把「集中挡 / 摊平架盾」的账重算了一遍。
// 它算的是「哪个按钮更划算」，一旦这几个常数跟引擎漂开，读数会静默反过来（正负号一错，
// 结论就从「架盾更优」变成「架盾恒劣」），而工具本身不会报错。所以钉在引擎源码上。
{
  const engSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  const auditSrc = require('fs').readFileSync(require('path').join(__dirname, 'decision-audit.js'), 'utf8');
  const base = Number((/const BLOCK_BASE = ([\d.]+)/.exec(engSrc) || [])[1]);
  const base2 = Number((/const BLOCK_BASE2 = ([\d.]+)/.exec(engSrc) || [])[1]);
  const spread = Number((/const BLOCK_SPREAD = ([\d.]+)/.exec(engSrc) || [])[1]);
  const m = /const BLOCK = ([\d.]+), BLOCK2 = ([\d.]+), SPREAD = ([\d.]+)/.exec(auditSrc);
  ok(!!m, '读得到 decision-audit 的三个常数（读不到下面两条就是假绿）');
  ok(!!m && Number(m[1]) === base && Number(m[2]) === base2,
    `decision-audit 的格挡比例必须与引擎同源（${m ? m[1] + '/' + m[2] : '-'} vs ${base}/${base2}）`);
  ok(!!m && Number(m[3]) === spread,
    `decision-audit 的架盾摊平比例必须与引擎同源（${m ? m[3] : '-'} vs ${spread}）`);
}

// 决策审计的**解析器与承伤公式**（2026-12-04 整修后补钉）。
// 这些读数工具每轮都在报数，报错了没人看得见——只能拿真函数跑合成输入。
// 这一组的由来：11:0x 轮抓出旧版 26/45 层承伤失真，四条错因里三条在解析层。
{
  const A = require('./decision-audit.js');

  // ① 小数要收（连击 ×1.7 让血带小数，旧正则 `HP (\d+)/` 在 15/45 层解析失败）
  // ② 层首训练要算进去（第 20 层拾取 ATK 70 → 开打前买 10 攻 = 90，漏了承伤翻倍）
  // ③ 没有拾取行的层回落上一层结尾，且**层号不许错位**（旧版 filter 后按下标取，每滤一层错一位）
  const synth = [
    '—— 第 1 层 甲 ——',
    '  拾取 3 件 → HP 3244.2/4451 ATK 70 DEF 46 金 0 经验 0 Lv.11',
    '  在秤那里训练了 10 攻（1500 金）→ ATK 80 DEF 46，余 0 金',
    '  击败 怪甲 损失 12 → HP 3232 经验 1',
    '  结束：HP 3232.5/4451 ATK 80 DEF 46 金 0 Lv.11',
    '—— 第 2 层 乙 ——',
    '  击败 怪乙 损失 5 → HP 3227 经验 2',
    '  结束：HP 3227/4451 ATK 80 DEF 46 金 0 Lv.11',
  ].join('\n');
  const p = A.parseSim(synth);
  ok(p.length === 2 && p[0].floor === 1 && p[1].floor === 2,
    `decision-audit 解析器：两层都要读到且层号不许错位（读到 ${p.map((e) => e.floor).join(',') || '无'}）`);
  ok(p[0] && p[0].hp === 3244.2, `decision-audit 解析器：HP 要收小数（读到 ${p[0] && p[0].hp}，期望 3244.2）`);
  ok(p[0] && p[0].atk === 80, `decision-audit 解析器：层首秤上训练要计入入口攻（读到 ${p[0] && p[0].atk}，期望 80）`);
  ok(p[1] && p[1].from === '上层结尾' && p[1].atk === 80 && p[1].hp === 3232.5,
    `decision-audit 解析器：无拾取行要回落上一层结尾（读到 ${p[1] && p[1].from} ${p[1] && p[1].atk}/${p[1] && p[1].hp}）`);

  // ④ 坚固（solid）：引擎把敌防视为「我攻 − 1」⇒ 承伤 = (血 − 1) × (怪攻 − 我防)。
  //    这只要点：**同一只怪去掉 solid 就完全打不动**，加上 solid 反而能打——
  //    「防过攻即零伤」是石像的规则，不是「血多」。
  const solid = { hp: 100, atk: 50, def: 999, trait: 'solid' };
  const ds = A.dmgOf(solid, 200, 10);
  const dn = A.dmgOf({ ...solid, trait: '' }, 200, 10);
  ok(!!ds && ds.rounds === 100 && ds.dmg === 99 * 40,
    `decision-audit 承伤：solid 必须按 (血−1)×(怪攻−我防) 算（读到 ${ds ? ds.rounds + '回合/' + ds.dmg : 'null'}，期望 100回合/3960）`);
  ok(dn === null, `decision-audit 承伤：非 solid 的同款怪破不了防必须是 null 而不是 0（读到 ${dn === null ? 'null' : JSON.stringify(dn)}）`);

  // ⑤ 打不动的怪不许混进求和变成 NaN（旧版 `{...null}` 展开成 `{}`、判据写 `!== null` 漏过）
  const D2 = global.GAME_DATA || (global.window && global.window.GAME_DATA);
  const all = D2.floors.map((f, i) => ({ floor: i + 1, name: f.name, atk: 1, def: 1, hp: 1, lv: 1 }));
  const bad = A.playStyleRows(all).filter((r) => !r.note && !Number.isFinite(r.S));
  ok(bad.length === 0,
    `decision-audit 求和：打不动的怪必须显式挡掉，不许出现 NaN（${bad.map((r) => '第' + r.floor + '层').join('、') || '无'}）`);

  // ⑥ 连击系数与引擎同源（换成 1.6 之类会让每一层 double 怪的账都对不上）
  const engSrc2 = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  const dbl = Number((/const TRAIT_DOUBLE_MULT = ([\d.]+)/.exec(engSrc2) || [])[1]);
  ok(A.DOUBLE_MULT === dbl, `decision-audit 的连击系数必须与引擎同源（${A.DOUBLE_MULT} vs ${dbl}）`);
}

// 量具口径（2026-12-14 10:0x）：**承伤要按玩家真正遇到的那只怪算**。
// 12-12 起引擎（6 处）/ 图鉴 / sim 全走 `D.monAt(ch, 层索引)`，它按 `FLOOR_DEF_REF + 1` 把
// 「比玩家当层防御还软」的怪抬起来；`decision-audit.js` 当时直读 `D.monsters[ch]` ⇒ 量的是
// 12-12 之前的世界。后果不是小数：第 44 层铁蜂表值 64 / 真值 150，`per` 从 86 读成 0，
// 于是 09:0x 得到「零伤怪格 75%、全层零伤 14 层」——**一个被量具造出来的危机**（真值 46%/6 层，
// 重标基准后 18%/0 层）。这类错与 12-12「层号/进度号/层索引」同族：判据量错了分支。
{
  const fs = require('fs'), p = require('path');
  const src = stripComments(fs.readFileSync(p.join(__dirname, 'decision-audit.js'), 'utf8'));
  ok(!/dmgOf\(\s*D\.monsters\[/.test(src),
    'decision-audit 的承伤输入不许直读 D.monsters[ch]（12-12 起引擎走 monAt；直读量的是旧世界）');
  ok(/function monOf\(/.test(src) && /D\.monAt/.test(src),
    'decision-audit 必须有 monOf(ch, 层号) 且经 D.monAt 取当层数值');

  const D3 = global.GAME_DATA || (global.window && global.window.GAME_DATA);
  ok(Array.isArray(D3.FLOOR_DEF_REF) && D3.FLOOR_DEF_REF.length === D3.floors.length,
    `FLOOR_DEF_REF 必须导出且与层数同长（${D3.FLOOR_DEF_REF && D3.FLOOR_DEF_REF.length} vs ${D3.floors.length}）`);
  ok(D3.FLOOR_DEF_REF.every((v, i) => i === 0 || v >= D3.FLOOR_DEF_REF[i - 1]),
    'FLOOR_DEF_REF 必须单调不减（防御只涨不跌；掉一格就是那一层下限排在玩家后面）');

  // 逐格扫全图：普通怪（非 magic / 非 solid / 非 boss）的当层 atk 必须 ≥ 基准 + 1。
  // 第 1 层是教学豁免（`floor < FLOOR_TEACHING` 时 atk 固定 4），不参与。
  const bad = [];
  for (let i = 0; i < D3.floors.length; i++) {
    const ref = D3.FLOOR_DEF_REF[i];
    const seen = new Set();
    for (const row of D3.floors[i].map) for (const ch of row) {
      const m = D3.monsters[ch];
      if (!m || seen.has(ch)) continue;
      seen.add(ch);
      const tr = m.trait || '';
      if (m.boss || tr === 'magic' || tr === 'solid') continue;
      if (i < 1) continue;
      const atk = D3.monAt(ch, i).atk;
      if (atk < ref + D3.FLOOR_ATK_GAP) bad.push(`第${i + 1}层${m.name}(${atk}<${ref + D3.FLOOR_ATK_GAP})`);
    }
  }
  ok(bad.length === 0,
    `每层普通怪的 atk 必须跟得上该层基准 + ${D3.FLOOR_ATK_GAP}（违规：${bad.slice(0, 6).join('、') || '无'}）`);

  // 复刻 Boss 的例外：只抬「一口都咬不到」的两只（墨妖 / 钟妖），抬到 基准 + 10；
  // 原本够狠的（魔王 138 / 碑魔 172 / 各塔本章 Boss）一个都不许被这条改到。
  const at = (c, i) => D3.monAt(c, i).atk;
  ok(at('N', 30) === D3.FLOOR_DEF_REF[30] + 10,
    `31 层墨妖是复刻锁匠，必须抬到 基准+10（读到 ${at('N', 30)}，基准 ${D3.FLOOR_DEF_REF[30]}）`);
  ok(at('Y', 40) === D3.FLOOR_DEF_REF[40] + 10,
    `41 层钟妖是复刻锁匠，必须抬到 基准+10（读到 ${at('Y', 40)}，基准 ${D3.FLOOR_DEF_REF[40]}）`);
  ok(at('Z', 35) === 138, `36 层魔王本来就够狠，不许被复刻 Boss 口径动到（读到 ${at('Z', 35)}，期望 138）`);
}

// 战斗演出的「最后一记」必须有主（2026-12-14 10:0x 打磨 · 玩法反馈）：
// 演出循环会提前 break（一刀秒 / 点跳过），而 `first`（先攻）怪 hits = 回合数 = 1 ⇒ 引擎真扣了这一下。
// 只在循环里画浮字，这一下就**没有任何数字**：血条按引擎真值直接落，玩家看到「莫名掉血」。
// 钉语义（补记分支在清零之前、且真的画了浮字），不钉写法。
{
  const fs = require('fs'), p = require('path');
  const src = fs.readFileSync(p.join(__dirname, '..', 'js', 'main.js'), 'utf8');
  const iSettle = src.indexOf('if (heroDamageLeft > 0)');
  const iZero = src.indexOf('heroDamageLeft = 0;');
  ok(iSettle > 0 && iZero > 0 && iSettle < iZero,
    `战斗演出必须在「剩余承伤清零」之前补最后一记浮字（${iSettle > 0 ? iSettle : '没找到'} < ${iZero > 0 ? iZero : '没找到'}）`);
  const seg = iSettle > 0 ? src.slice(iSettle, iSettle + 1200) : '';
  ok(/dmgNum\(el\.bsHero/.test(seg),
    '补记那一记必须真的画在主角身上（dmgNum(el.bsHero, …)）——只改 heroHp 等于没让人看见');
  ok(/Math\.round\(heroDamageLeft\)/.test(seg),
    '补记的数必须取 heroDamageLeft 的整数（与血条落点同口径，别另算一份）');
}

// 名墙上的每个名字都必须有戏份（2026-11-24 19:3x 加练 · 叙事）：
// 名墙那句原本是全塔唯一提到锤魔的地方（另有两条源码注释写着他的名字）。玩家读到五个名字、
// 塔里只遇到四个锁匠，收到的是一个永远不回收的问号——本作唯一一处「埋了钩子没收」（对照：第八位勇者川
// 有断剑小传 / 执剑者成就 / 结算两版 / 影子脚注四方互证）。判据不看「有没有写」，看「除了名墙那句
// 还能不能在别处见到他」；注释不算戏份，否则注释写得越全越容易骗过闸门。
{
  const fs = require('fs'), p = require('path');
  const src = stripComments(fs.readFileSync(p.join(__dirname, '..', 'js', 'story.js'), 'utf8'));
  const wm = /'(守炉的[^']*?)。五道刻完的活计。'/.exec(src);
  ok(!!wm, '名墙那句还在（下面两条以它列的名字为准，读不到就是假绿）');
  const wall = wm ? wm[1].split('。').filter(Boolean) : [];
  const mute = wall.filter((n) => (src.match(new RegExp(n, 'g')) || []).length < 2);
  ok(wall.length === 5 && mute.length === 0,
    `名墙上的每个名字都另有戏份（只刻在墙上＝埋了钩子不回收；没下文的：${mute.join(' / ') || '无'}）`);
  ok(/第三道[^']{0,8}打铁的|打铁的[^']{0,20}第三道/.test(src),
    '打铁的第三道锁有人交代（五个活计四个锁匠，缺的那位得在塔里说清去哪了）');
  // 战前面板的键盘入口（2026-11-24 19:5x 加练·美术焦点B）：`pickPrepByKey` 一直收 1–9，
  // 面板却一个字没写——同一作里立誓页写「或 ← → 切换、Enter 确认」、回响写「也可按 1 / 2 / 3」，
  // 只有这屏把键盘当暗能力。键位上限必须随卡片数走：写死 1–4 时只摆两张卡会教出按不动的键。
  const mainNoCmt = stripComments(mainSrc);
  // 2026-11-24 22:4x：文案两版搬进 view.js（PREP_FIRST / PREP_HINT），装配段只剩选择；
  // 所以这条改盯 view.js 的模板串——写死数字仍会让它红，顺手也守住了「不许在装配段抄第二份文案」。
  ok(stripComments(viewSrc).indexOf('或按 1–${n}') > 0 && mainNoCmt.indexOf('View.PREP_HINT') > 0,
    '战前面板提示行写明键盘入口，且键位上限与卡片数同源（写死数字会教出一个按不出反应的键）');
}

// 首屏对白墙（2026-11-30 自动轮 · 变体 6 节奏审计的收口闸门）。
// 薇洛那段是玩家前 90 秒里最长的一堵墙：改前 9 句 293 字 ≈ 35 秒「只听不说」，
// 而其中三句各有更该在的地方（方向键 / 黄钥匙 / 三枚齿）。判据钉在「量」与「去处」上，不抄句子：
// ①说话行 ≤5、总字 ≤200（16–24 秒）；②不再教「方向键一步」（屏幕方向键 2026-12-03 已移除）；
// ③旧刻度的「第四层有秦权的秤」零命中；④挪走的那句必须真的挂在开门那个分支上（有稿没人放＝孤儿）。
{
  const fs = require('fs'), p = require('path');
  const src = stripComments(fs.readFileSync(p.join(__dirname, '..', 'js', 'story.js'), 'utf8'));
  const seg = /sisterTalk: \[([\s\S]*?)\n  \],/.exec(src);
  ok(!!seg, '读得到薇洛首屏那一段（读不到＝假绿，下面三条跟着失效）');
  const body = seg ? seg[1] : '';
  const rows = body.match(/\['[^']+', '([^']*)'/g) || [];
  const chars = rows.reduce((n, r) => n + (r.match(/'([^']*)'$/)[1] || '').length, 0);
  ok(rows.length <= 5 && chars <= 200,
    `薇洛首屏 ≤5 句 ≤200 字（实得 ${rows.length} 句 ${chars} 字；超了就是首分钟又变回「只听不动」）`);
  ok(!/方向键一步/.test(src), '首屏不再教「方向键一步」——屏幕方向键已移除，教的是屏幕上不存在的控件');
  ok(src.indexOf('第四层有秦权的秤') < 0, '「第四层有秦权的秤」不再出现（46 层之后这句话指哪一层都是错的）');
  const mainForDoor = stripComments(fs.readFileSync(p.join(__dirname, '..', 'js', 'main.js'), 'utf8'));
  ok(/firstDoor: \[/.test(src) && /playStory\(S\.firstDoor/.test(mainForDoor),
    '挪走的「钥匙只有几把」真挂在第一次开门的那个分支上（有稿没人放＝孤儿）');
  // 2026-12-01：这句原写「**黄**钥匙只有几把」，与地图相反——黄钥匙满地（22 把）对 5 道黄门，
  // 真正零余量的是红钥匙（6 对 6，一把不多）。教 scarcity 教错了对象比不教更坏：玩家会去攒黄钥匙。
  const cntCh = (ch) => GD.floors.reduce((n, f) => n + (f.map.join('').split(ch).length - 1), 0);
  // 2026-12-08 经典布局：不再硬补 10 把余量（玩家报「一路上都是钥匙」）。
  // 经典图的钥匙循环是「开门后门变地面、钥匙回袋」⇒ 判据改为「钥匙够开门、不过分富余」，
  // 与 check.js 的钥匙账同口径（keys>=doors×0.5 且 <1.5×）——经典图含大量可绕支路门，
  // 门数天然多于钥匙，商店还有兜底（2026-12-08 精简后的口径，见工作区记忆「钥匙账」）。
  ok(cntCh('k') >= cntCh('y') * 0.5 && cntCh('k') < cntCh('y') * 1.5,
    `黄钥匙与门数同量级且不过分富余（k=${cntCh('k')} / y=${cntCh('y')}，经典布局门含可绕支路）`);
  ok(src.indexOf('黄钥匙只有几把') < 0, '第一次开门不再说「黄钥匙只有几把」（与地图相反）');
  // 2026-12-11 19:3x 用户实测：「精灵的对话为什么说又是你，明明之前没有出现过」。
  // 病根是时序错位：进塔对白（towerRust，精灵自报家门「站住。……活的」）是 `!isFirstRun()` 才播，
  // 首局压根不出；而 sisterTalk 的开场假设「towerRust 里已经打过照面」，于是首局第一次见
  // 就听他说「又是你」。处置是首句改成两情形都成立的「你来了」，不拆两版（拆了整段重复，
  // 会被「台词不跨段复读」判据抓红，两份文案还必然漂）。这里钉两条，一前一后夹住这个病：
  ok(body.indexOf('又是') < 0 && body.indexOf('你来了') >= 0,
    '首屏开场不假设前情（不许「又是」，用两情形都成立的「你来了」）');
  // 2026-12-12 05:2x：门禁放宽成「首局只挡锈塔」（灰塔/钟塔的设定对白此前在首局被永久删掉）。
  // 锈塔前提不变——首局仍不播，所以「你来了」那句不必改回去。这条钉改成守「锈塔那一支没变」。
  ok(/const introOk = !isFirstRun\(\) \|\| twHere\.id !== 'rust'/.test(mainForDoor) && /if \(introOk && twHere\.enter/.test(mainForDoor),
    '守前提：锈塔的进塔对白仍只在二周目播（「你来了」靠的就是这个前提）——放宽的只有灰塔/钟塔');
}

// 塔心石「放下」那一屏的灯不许无因变化（2026-11-27 加练·叙事）。
// 原句「三盏灯重新亮起来的时候」——可这三盏灯从 `core` 第一句起就一直亮着，全篇没有一处写它们灭过；
// 「重新」需要一个「灭」当前提，玩家读到的是一个没发生过的动作（自审第⑦项「文案与代码/画面一致」）。
// 判据不抄整句（抄句子＝把闸门变成快照），只问两件事：①这半段还交代灯的状态吗（画面元素不许凭空消失）
// ②有没有「重新亮」这类要求前置动作的词。注释先剥掉，否则注释里解释这件事的句子本身会把闸门骗过去。
{
  const src = stripComments(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'story.js'), 'utf8'));
  const seg = /heartLeave: \[([\s\S]*?)\n  \],/.exec(src);
  ok(!!seg, '读得到塔心石「放下」那一段（读不到就是假绿，下面两条跟着失效）');
  const body = seg ? seg[1] : '';
  ok(/灯/.test(body), '「放下」段仍交代灯的状态（石头的光落回去时，房间不是黑的、也不是没人提）');
  ok(!/重新亮/.test(body), '「重新亮」要以「灭」为前提，而这一屏的灯从没灭过');
}

// 真结局那一支认的是「那页手记」，不是「见过烛」（2026-11-27 加练·叙事 · A-14 机制与叙事是否拆台）。
// 这一支的判据是 `flags.journal`（第 4 层捡到工匠手记），而烛在第 1 层就自报家门、一路跟着说话——
// 台词写「你见过烛了」时，玩家读到的是「我早就见过他，为什么非要那张纸」。
// 手记给的从来不是「认识烛」，是**知道第六个名字该写谁**（「本来该是我。我没敢签，把它藏在这页的角落」）。
// 判据不抄整句：①这一支要认得出那页纸；②不许把「捡到手记」说成「见过烛」。
{
  const src = stripComments(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'story.js'), 'utf8'));
  const seg = /princessTrue: \[([\s\S]*?)\n  \],/.exec(src);
  ok(!!seg, '读得到真结局那一支（princessTrue，读不到就是假绿）');
  const body = seg ? seg[1] : '';
  ok(/手记|纸/.test(body), '真结局那一支认得出玩家带来的是那页手记（不是「他来过」这类空话）');
  ok(!/见过老者/.test(body), '「见过老者」不是这一支的前提——玩家第 1 层就见过他，前提是手记里那行小字');
}

// 「密档」是薇拉为什么上塔的支点，却不是玩家能摸到的任何东西（2026-12-02 05:5x 记的待办：
// 手记 / 魔王 / 薇拉三处都把她的选择压在这一卷上，全库却没有一件可读的密档，设定靠转述三遍）。
// 2026-12-12 16:0x 的收法不开新屏、不加资产：给它一个**玩家真的走过**的地点——刻名室
//（精灵那句本来就说「他刻了续锁的规矩」，规矩落成一卷是最省的一句）。
// 判据不看措辞看三件事：①三处引用仍在（少一处就是设定散了）②至少一句同句给地点
// ③薇拉自己那句带地点（她是从下往上走过那间屋子的人，地点不许只由别人转述）。
{
  const fs3 = require('fs'), p3 = require('path');
  const src = stripComments(fs3.readFileSync(p3.join(__dirname, '..', 'js', 'story.js'), 'utf8'));
  const cnt = (t) => src.split(t).length - 1;
  ok(cnt('密档') >= 3, `「密档」仍被三处引用（实得 ${cnt('密档')}；它是薇拉上塔的理由，不是可删的修饰）`);
  const PLACE = '(刻名室|那间屋子|屋里|刻碑的那间屋子)';
  // 地点必须落在**第四章名墙那屏**（玩家到塔顶之前就经过），不是等最后一句才补——
  // 判据绑 ch4 这一段而不是全文件：全文件里薇拉那句也带着地点，只查全文件等于放过「前半段没有」。
  const ch4seg = /ch4: \[([\s\S]*?)\n  \],/.exec(src);
  ok(!!ch4seg && /密档/.test(ch4seg[1]) && new RegExp(PLACE).test(ch4seg[1]),
    'ch4 名墙那屏就把密档落在刻名室（地点要在他走到塔顶之前出现，不能只在最后一句补）');
  const vera = /'薇拉', '他们六个人的事[^']*'/.exec(src);
  ok(!!vera && new RegExp(PLACE).test(vera[0]),
    '薇拉自己那句带着密档的地点（不许只在别人的句子里交代，她自己就是读过的人）');
}

// 世界观术语不许只抛一次（2026-11-25 加练 · 叙事）：
// 「六道锚」此前在全库叙事里只出现一次——手记把它和「六道锁环」并列抛出来，之后再没有任何一处
// 提到它，玩家读到的是一个永远不回收的问号（与 11-24 名墙锤魔同型：埋了钩子不收）。
// 判据比「有没有写」硬一档：术语要么别用，要么在叙事里被用到第二次——第二次就是回收
// （另一处提到它，或当场把它解释清楚）。注释不算，`stripComments` 之后数，否则注释越全越容易骗过闸门。
{
  const fs = require('fs'), p = require('path');
  const src = stripComments(fs.readFileSync(p.join(__dirname, '..', 'js', 'story.js'), 'utf8'));
  const count = (t) => src.split(t).length - 1;
  const TERMS = ['锁环', '锁梁', '锁身', '锁芯', '锚', '名册', '续锁', '第六个名字', '刻名'];
  const once = TERMS.filter((t) => count(t) < 2);
  ok(once.length === 0,
    `世界观术语在叙事里都至少出现两次（只抛一次＝问号没人收：${once.join(' / ') || '无'}）`);
  // 而且「第二次」必须是把话说完：锚要么别出现，要么当场说清它和锁环的差别（谁靠名字守着）
  // 2026-12-03：窗口从 14 字放宽到 40 字——锚的解释句现在是「锚在脚下，就是塔基那三座矮塔——锁环有
  // 名字守着，锚没有」，落点是一个真实的地点（三座矮塔），不再是「六层」这种数不出来的楼层数。
  ok(/锚[^']{0,40}名字/.test(src),
    '「锚」被当场解释（锚不比锁环——它不靠名字守着），不是换个地方再提一次');
  // 手记那句仍是一屏读完的句子：补解释只许在同一句里，不许把它拆成两屏朗读会。
  // 上限 68 字＝同一段手记里最长、且已经上线读了几周的那句（薇拉/密档那条）——不是拍脑袋的整数，
  // 而是这屏已证明读得完的上限；新补的这半句 59 字，留了 9 字余量。
  const jm = /'塔不是魔王[^']*'/.exec(src);
  ok(!!jm && jm[0].length - 2 <= 68,
    `手记那句不超过同屏最长句（≤68 字，实得 ${jm ? jm[0].length - 2 : 'N/A'}）`);
  // 2026-12-04 00:3x：「锁环」一词两指——世界侧说「六道锁环」（6），玩家手里那 40 枚构筑环也叫锁环，
  // 两者十分钟内同屏（锈塔首枚 → 无名塔 2 层手记）。世界侧统一成「锁」：老者「六道锁，六个人」与
  // 碑魔「六个名字，六道锁」本来就是这个词，手记与章二回响跟着对齐。玩家侧那 40 枚一个字不动。
  ok(count('六道锁环') === 0, '世界侧不再说「六道锁环」（与玩家那 40 枚同名，6 与 40 会同屏打架）');
  ok(count('六道锁') >= 3, `「六道锁」是这个词的唯一说法（实得 ${count('六道锁')} 处）`);
  ok(/王座空了。六道锁里，有两道开始松动/.test(src), '章二回响那句仍说清松动的数（两道），只换了词');
  ok(/从三枚锁环里挑一枚/.test(src) && count('锁环') >= 4,
    '玩家侧的「锁环」仍是「锁环」（三选一 / 改规则与资源），没有被这次改词误伤');
}

// 微信好友行进不了「今日」档（2026-11-25 01:5x 加练 · 社交）：好友榜回的是微信托管数据，
// 原先上报的七位里没有日签 ⇒ 好友行只有楼层/用时，`boardModel` 的「今日」档按 `r.daily === todayKey`
// 筛，好友永远筛不进来——「今日一塔」与「微信好友榜」这两条社交线从上线起就没相交过。
// 判据不看注释，看每一环是否真的带着这一位：上报 tm_daily → 子域解析 → 画布上那枚「今日」标
//（「桥接 normalize → 名录行」那一环 2026-12-04 23:0x 整块删了，主域收不到子域消息）。
{
  const fs = require('fs'), p = require('path');
  const stub = { sent: null };
  global.window = { wx: { setUserCloudStorage(o) { stub.sent = o; } } };
  // 文件顶部已经 require 过一次（那时没有 window，wx 被捕获成 null）——这里清缓存重载，
  // 否则测的是一份「永远不会上报」的实例，三条断言全假红。
  delete require.cache[require.resolve('../js/wxbridge.js')];
  const WB = require('../js/wxbridge.js');
  ok(WB.submit({ floor: 9, time: 640, daily: '2026-11-25' }) === true, '上报走通（桩宿主收得到）');
  const kvOf = (o) => ((o && o.KVDataList) || []);
  ok(kvOf(stub.sent).some((k) => k.key === 'tm_daily' && k.value === '2026-11-25'),
    '上报带着日签 tm_daily（缺这一位好友永远进不了今日档）');
  WB.submit({ floor: 9, time: 640 });
  ok(kvOf(stub.sent).some((k) => k.key === 'tm_daily' && k.value === ''),
    '普通局上报空日签（不能凭空把自己塞进今日档）');
  const rows = WB.normalize([
    { name: '阿岩', floor: 9, time: 640, daily: '2026-11-25' },
    { name: '乱码', floor: 9, time: 640, daily: '今天' },
  ]);
  ok(rows.length === 2 && rows[0].daily === '2026-11-25', '桥接把日签递给主域');
  ok(rows.length === 2 && rows[1].daily === '', '乱码日签被清空（不把人挤进不存在的日子）');
  delete global.window;
  const ODsrc = fs.readFileSync(p.join(__dirname, '..', 'wechat', 'wxgame', 'openDataContext', 'index.js'), 'utf8');
  const WXsrc = fs.readFileSync(p.join(__dirname, '..', 'js', 'wxwire.js'), 'utf8');
  ok(/keyList:\s*\[[^\]]*'tm_daily'/.test(stripComments(ODsrc)),
    '子域请求的字段里带日签（不请求这一位，回传里也不会有）');
  ok(/daily: DAY_RE\.test/.test(stripComments(ODsrc)), '子域解析出日签');
  // 好友行不进名录（2026-12-04 23:0x）⇒ 日签这条链收成三环：上报 tm_daily → 子域请求并解析 → 画布上那枚「今日」标。
  // 原来的第四环「名录行」整块删了：主域收不到子域消息，那一环在真机上从来没跑过（只在支持回传的宿主里动）。
  ok(stripComments(WXsrc).indexOf('daily: x.daily') < 0 && stripComments(WXsrc).indexOf('towermates_rivals') < 0,
    '好友行不进名录：日签只到画布，不再往榜里塞第二份');
  // 微信真机上好友数据只以画布形式出现（子域不能回传行），所以「今日」标必须画在子域榜上；
  // 子域的日期键是**抄**的一份，抄的东西必须有闸门钉住，否则跨天一处改了另一处没改。
  const OD = require('../wechat/wxgame/openDataContext/index.js');
  const Daily = require('../js/daily.js');
  // 取单数字月/日（3 月 5 日）：用 11-25 量不出补零缺失——两位数月份本来就对
  const now = new Date(2026, 2, 5, 12, 0, 0).getTime();
  ok(OD.todayKey(now) === Daily.keyOf(now) && OD.todayKey(now) === '2026-03-05',
    '子域的日期键与主域 Daily.keyOf 同口径（补零也要一模一样）');
  ok(stripComments(ODsrc).indexOf('rowTags(r)') > 0, '子域榜把「今日」标画进第二行（真机上唯一能说清的地方）');
  // 只挂 showEnd 时，绝大多数局（死在第 5–8 层）从不上报，好友榜永远停在「上次通关」
  ok(/wrapReport\('showEnd'\)/.test(stripComments(WXsrc)) && /wrapReport\('showDeath'\)/.test(stripComments(WXsrc)),
    '胜局与败局都上报（漏了败局，好友榜就只剩通关记录）');
  // 胜局与败局各有一份 lastRun（败局那条最容易被漏——它走的是另一个函数）
  ok((stripComments(mainSrc).match(/lastRun = \{[\s\S]{0,260}?daily:/g) || []).length === 2,
    '胜局与败局两份 lastRun 都带日签');
  // 日签是**开局**落档的：23:59 开今日一塔、00:05 结算时它已经是昨天的键。
  // 榜单「今日」档按今天的键筛 ⇒ 那局既进不了今天也回不到昨天，玩家读成「榜上没记上我」。
  // 判据收在 Daily.tagAtSettle 一处，胜局落榜与败局上报都走它（下面那条源码断言守着「别绕过去」）。
  ok(Daily.tagAtSettle('2026-03-05', now) === '2026-03-05', '当天的日签结算时保留');
  ok(Daily.tagAtSettle('2026-03-04', now) === '', '跨了零点：昨天的日签结算时清掉');
  ok(Daily.tagAtSettle('', now) === '' && Daily.tagAtSettle(null, now) === '', '普通局（空/缺日签）不受影响');
  const lateOpen = new Date(2026, 2, 5, 23, 59, 0).getTime();
  const afterMid = new Date(2026, 2, 6, 0, 5, 0).getTime();
  ok(Daily.tagAtSettle(Daily.keyOf(lateOpen), afterMid) === '',
    '23:59 开的今日局在 00:05 结算时按普通局记账');
  // 三条路：胜局落榜 / 败局上报 / 败局出码（2026-11-29 起败局也发码，日签必须同一道判定，
  // 否则「今日一塔」死在半路的码贴到朋友那边进不了今日档）
  ok((stripComments(mainSrc).match(/Daily\.tagAtSettle\(/g) || []).length === 3,
    '结算三条路（胜局落榜 / 败局上报 / 败局出码）都过 tagAtSettle，没有哪条直写 flags.daily');
  // `sum` 整份塞进榜单存档（`saveBoard(sum)` 直接 push）：任何只为摘要服务的标记都不许挂上去，
  // 否则每次落榜都往 localStorage 多存一个没人读的字段——与同轮删掉的好友缓存同一个毛病。
  ok(stripComments(mainSrc).indexOf('sum.dailyCrossed') < 0,
    '跨零点标记是局部变量，没挂进 sum（榜单存档里不许混入摘要专用字段）');
}

// 小游戏首屏灰字 + 版本号单源（2026-12-11 22:0x）
// 一、首页那几条「读不出来」的灰字在 H5 是 DOM+CSS 排的，小游戏 CSS 全不生效、只能手绘
//     ⇒ 两边各有一份 id 清单，漏一条就是「那条提示在小游戏里永远不出现」（押了两轮的 P1）。
// 二、折行的并存判据必须按「有字」而不是「元素在」：小游戏 shim 里 `$()` 惰性补元素、
//     `remove()` 又不摘注册表，只判存在会把三条已删的空块算成「另有存档、成就、设置也读不出来」。
// 三、版本号原先三处各写一遍（main-entry 字面量 / upload-game 字面量 / version.json），
//     2026-12-11 22:0x 实测已分叉两版 ⇒ 收成 version.json 一处。
{
  const p = require('path');
  const rfs = require('fs');
  const mainSrc = rfs.readFileSync(p.join(__dirname, '..', 'js', 'main.js'), 'utf8');
  const ME = rfs.readFileSync(p.join(__dirname, '..', 'wechat', 'wxgame', 'src', 'main-entry.js'), 'utf8');
  const MEc = stripComments(ME);
  const h5c = stripComments(mainSrc);
  const orderIds = ((h5c.match(/const ORDER = \[([\s\S]{0,400}?)\];/) || [])[1] || '');
  const h5Ids = [...orderIds.matchAll(/\['([a-zA-Z]+)',/g)].map((m) => m[1]);
  ok(h5Ids.length >= 4, `首页灰字 ORDER 解析出 4 条 id（实际 ${h5Ids.length}）——解析失败先修这条，别让空集冒充通过`);
  const hintIds = ((MEc.match(/const HINT_IDS = \[([^\]]*)\]/) || [])[1] || '');
  const meIds = [...hintIds.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1]);
  ok(h5Ids.length > 0 && h5Ids.every((id) => meIds.includes(id)),
    `小游戏首屏读的灰字 id 覆盖 H5 那四条（缺：${h5Ids.filter((id) => !meIds.includes(id)).join('、') || '无'}）`);
  ok(/brokenHintText\(\)/.test(MEc) && /wrapBalanced\(/.test(MEc),
    '小游戏首屏真的调了灰字取数 + 折行（只写函数不调＝画不出来）');
  ok(/filter\(\(x\) => x\.el && String\(x\.el\.textContent \|\| ''\)\.trim\(\)\)/.test(h5c),
    '灰字折行按「有字」判并存（只判元素在，小游戏会凭空多一句「另有…记录也读不出来」）');
  const UGS = rfs.readFileSync(p.join(__dirname, '..', 'wechat', 'ci', 'upload-game.js'), 'utf8');
  const VJ_RAW = rfs.readFileSync(p.join(__dirname, '..', 'wechat', 'wxgame', 'version.json'), 'utf8');
  // BOM 不许回来（2026-12-12）：上一版带着 U+FEFF 提交进来 ⇒ 本文件在 JSON.parse 就整条崩掉，
  // 后面 1500+ 条断言一条都没跑（闸门红在「加载」而不是「断言」，最容易看成环境问题）。
  ok(VJ_RAW.charCodeAt(0) !== 0xfeff, 'version.json 不带 BOM（带 BOM 会让 JSON.parse 直接抛，整条闸门停摆）');
  const VJ = JSON.parse(VJ_RAW.charCodeAt(0) === 0xfeff ? VJ_RAW.slice(1) : VJ_RAW);
  ok(/^0\.\d+\.\d+$/.test(VJ.v || ''), `version.json 是 x.y.z（实际 ${JSON.stringify(VJ.v)}）`);
  // 判据写语义不写写法（2026-12-12）：10:5x 把 note 也收进来后，取值从「require(...).v 直接取」
  // 变成「const VER = require(...); VERSION = VER.v」，旧钉背死了括号紧接 `.v` 这个写法 ⇒ 假红。
  ok(/require\('\.\.\/wxgame\/version\.json'\)/.test(UGS)
    && /\bVERSION\s*=\s*(?:VER|require\('\.\.\/wxgame\/version\.json'\))\.v\b/.test(UGS)
    && !/version:\s*'0\./.test(UGS),
    '上传脚本的 version 读 version.json（写字面量＝第三份抄件，已经分叉过两版）');
  ok(/\bDESC\s*=\s*\w+\.note\b/.test(UGS) && !/desc:\s*'/.test(UGS),
    '版本说明读 version.json 的 note（字面量连着五次上传没改＝后台上每个版本写着同一句话）');
  ok(/require\('\.\/_gen-ver\.js'\)\.v/.test(MEc) && !/WX_VER = '0\./.test(MEc),
    '小游戏屏上那颗版本号读 _gen-ver.js（字面量已分叉：屏上 0.5.21 / 上传 0.5.23）');
  const GEN = rfs.readFileSync(p.join(__dirname, '..', 'wechat', 'wxgame', 'src', '_gen-ver.js'), 'utf8');
  ok(GEN.indexOf('"' + VJ.v + '"') > 0,
    `_gen-ver.js 与 version.json 同值（bump 了 json 没重建 build，屏上那颗号就会落后）`);
}

// assets-ref.js 护栏清单（2026-12-13 03:0x）
// 病：那份清单头部从 12-08 起就写着「auto-generated by build.js」，而 build.js 早已不生成它。
// 于是双向脱节都没人发现：`assets-ext` 318 条里 130 条活资产没被点名、点名的路径里 178 条文件
// 已不存在（旧分包残留）。护栏与真实分布脱节时不会报错，只会「看着像好的」。
// 判据钉三件：①build 每次真的重生成 ②清单＝生成器现算的结果（不是手改/旧产物）
//             ③生成器的真源是「包内实存文件」而不是改名表——`pkg/ui2/*` 那批由
//              `screen-bake.js` 直接指、压根不在改名表里，只读表就会把 17 张活图判成孤儿。
{
  const p = require('path');
  const rfs = require('fs');
  const ROOT = p.join(__dirname, '..');
  const refGen = require('./wxgame-ref-gen.js');
  const BK = rfs.readFileSync(p.join(ROOT, 'tools', 'wxgame-build.js'), 'utf8');
  ok(/require\('[^']*wxgame-ref-gen\.js'\)/.test(BK) && /refGen\.generate\(\)/.test(BK),
    'tools/wxgame-build.js 每次构建都重生成 assets-ref.js（头部写着 auto-generated 却没人生成＝护栏会静静过期）');
  const RV = refGen.verify();
  ok(RV.ok, `assets-ref.js 与包内实存文件逐字节一致（应重生成 ${RV.count} 条，实测不一致）`);
  const built = refGen.build().files;
  ok(built.indexOf('pkg/ui2/screen-altarOverlay.jpg') >= 0,
    '清单覆盖不经改名表的包内图（pkg/ui2 那批由 screen-bake.js 直接指，只读 assets-ext 会漏 17 张）');
  ok(built.every((f) => rfs.existsSync(p.join(ROOT, 'wechat', 'wxgame', f))),
    '清单里每一条都真的在包里（守一张不存在的图＝幽灵，旧清单有 178 条）');
  const RC = rfs.readFileSync(p.join(ROOT, 'tools', 'wxgame-ref-cover.js'), 'utf8');
  ok(/wxgame-ref-gen\.js/.test(RC) && /refGen\.verify\(\)/.test(RC),
    '覆盖核对带「出处」判据（只量覆盖得对不对，不量它还是不是自动产物）');
}

// 37–41 层的入场卡（2026-12-13 03:0x · 加练叙事）
// 病：同一段 99 字的「盾谱后半」战术说明在 4 层里各抄一份（第 5 层是空走廊也跟着念）。
// 三重代价：改一处要改五处（当时抽成常量 `TIP_BLADE2`）／连读五层像卡住了／
// 40 层其实是一条空走廊（地图上除楼梯外全是空地），却在该层念「第一道锁后面有…」。
// 2026-12-14 05:0x：37–39 三层按本层实况重写后，`TIP_BLADE2` 引用归零 ⇒ 常量连同那段话一起删；
// 那两句「五成半／四成二」仍在 `story.js` 的 `blockLore`（捡到书那一刻讲），不靠层文案重复四遍。
// 另记一笔：那段话末句「碑魔比前面四把锁加起来还硬」是假话——碑魔 560 血，
// 其余三把锁（守炉 220 ＋ 抄名 130 ＋ 看钟 330 ＝ 680）加起来比它硬；连同这句一起下架。
{
  const p = require('path');
  const rfs = require('fs');
  const src = rfs.readFileSync(p.join(__dirname, '..', 'js', 'data.js'), 'utf8');
  ok(!/TIP_BLADE2/.test(src.replace(/^\s*\/\/.*$/gm, '')),
    '`TIP_BLADE2` 常量与引用一并删除（留一个没人引用的死常量＝后来的人改它屏上什么都不会变）');
  ok(src.split('第一道锁后面有一本盾谱的后半').length - 1 === 0,
    '那段 99 字盾谱说明不再出现在层文案里（盾谱的落点句只在 story.js 的 blockLore2）');
  ok(!/碑魔比前面四把锁加起来还硬/.test(src), '「碑魔比四把锁加起来还硬」这句假话已下架（实测 560 < 680）');
  delete require.cache[require.resolve('../js/data.js')];
  const w = {}; global.window = w; require('../js/data.js');
  const F = (w.GAME_DATA || global.window.GAME_DATA).floors;
  const tips = F.slice(36, 41).map((f) => f.tip);
  ok(new Set(tips).size === 5, `37–41 五层的入场卡两两不同（实际 ${new Set(tips).size} 种）`);
  const corridor = F[39];
  const chars = [...new Set(corridor.map.join('').replace(/[.#]/g, '').split(''))].sort().join('');
  ok(chars === '`nu' && corridor.tip !== tips[0],
    `第 40 层是一条只有一只怪的直走廊（除楼梯外只有 \` 一种砖：实测「${chars}」），入场卡必须与 37 层那句不同`);
}

// 剩余 18 层共用文案（2026-12-14 05:0x）
// 旧状：全图 46 层只有 34 条不同文案，**18 层与邻居共用一句**，重复全落在同一座塔的连续楼层
// （灰塔 1–2／3–4／5–6 层两两同句；无名塔 1／3／4／5 层同念 17 字、6–10 层同念 73 字、
// 11–13 层同念那段 103 字盾谱）。连读同句＝玩家以为卡住；更糟的是其中两处是**假话**：
//   ①「他们的行李、断剑、旧十字架……散在这一塔的各层」——断剑（断裂佩剑）在灰塔 5 层、
//     旧十字架（守誓之盾）在锈塔 3 层，无名塔一层都没有；
//   ②「碑魔比前面四把锁加起来还硬」——560 < 220＋130＋330。
// 判据：①全图 46 层两两不同 ②文案里报的数 == 这一层地图上的数 ③那两处假话不许再出现。
{
  const w = {};
  delete require.cache[require.resolve('../js/data.js')];
  global.window = w;
  require('../js/data.js');
  const D4 = w.GAME_DATA || global.window.GAME_DATA;
  const all = D4.floors.map((f) => f.tip);
  ok(new Set(all).size === D4.floors.length,
    `全图 ${D4.floors.length} 层的入场卡两两不同（实际 ${new Set(all).size} 种——一句话只服务一层）`);
  ok(all.every((t2) => typeof t2 === 'string' && t2.length > 0), '没有空入场卡');
  const g4 = (f) => { const m = {}; f.map.forEach((row, y) => [...row].forEach((c, x) => { (m[c] = m[c] || []).push([x, y]); })); return m; };
  const nT = (p, set) => { const g = g4(D4.floors[p - 1]); return Object.keys(g).filter((c) => set.indexOf(c) >= 0).reduce((a, c) => a + g[c].length, 0); };
  const nM = (p) => { const g = g4(D4.floors[p - 1]); return Object.keys(g).filter((c) => D4.monsters[c]).reduce((a, c) => a + g[c].length, 0); };
  const byName = (p, name) => { const g = g4(D4.floors[p - 1]); return Object.keys(g).filter((c) => D4.monsters[c] && D4.monsters[c].name === name).reduce((a, c) => a + g[c].length, 0); };
  const TT = (p) => D4.floors[p - 1].tip;

  // 灰塔 1–6 层：每个数都是这一层的实况
  ok(byName(6, '炉壳') === 7 && /七只炉壳/.test(TT(6)) && nT(6, 'k') === 9 && nT(6, 'y') === 6 && /六扇黄门/.test(TT(6)) && !/六扇门/.test(TT(6)),
    `6 层「七只炉壳／九把黄钥匙六扇黄门」与地图一致（实测 ${byName(6, '炉壳')}/${nT(6, 'k')}/${nT(6, 'y')}；本层另有红门，不许把黄门写成笼统的「六扇门」）`);
  ok(nT(7, 'y') === 9 && nT(7, 'k') === 6 && /九扇黄门只配六把钥匙/.test(TT(7)) && nT(7, 'p') === 4 && /四瓶红药/.test(TT(7)),
    '7 层「九扇黄门只配六把钥匙／四瓶红药」与地图一致');
  ok(nT(8, 'yr') === 0 && /一扇门都没有/.test(TT(8)), '8 层地图上确实没有门才许写「一扇门都没有」');
  ok(nM(8) === 18 && /十八只怪/.test(TT(8)) && byName(8, '灰壳') === 5 && /灰壳十二点防/.test(TT(8)),
    `8 层「十八只怪／灰壳十二点防」与地图一致（实测 ${nM(8)} 只 / 灰壳 ${byName(8, '灰壳')} 只）`);
  ok(nT(9, 'k') === 11 && nT(9, 'y') === 9 && /十一把黄钥匙对九扇黄门/.test(TT(9)) && nT(9, 'a') === 1 && /精钢剑/.test(TT(9)),
    '9 层「十一把钥匙对九扇黄门／精钢剑」与地图一致');
  ok(nT(10, 'p') === 4 && nT(10, 'f') === 4 && nT(10, 'l') === 4 && /四瓶红药、四颗红宝石、四颗蓝宝石/.test(TT(10)) && nT(10, 'X') === 1 && /八个人的行李/.test(TT(10)),
    '10 层「四瓶红药／红蓝宝石各四颗／行李堆」与地图一致');
  ok(nT(11, 'M') === 1 && /掌柜/.test(TT(11)) && byName(11, '锈牙') === 1 && /五十二点攻/.test(TT(11)) && nT(11, 'L') === 2 && nT(11, 'r') === 2 && /两把红钥匙对两扇红门/.test(TT(11)),
    '11 层「掌柜／锈牙五十二点攻／两把红钥匙对两扇红门」与地图一致');

  // 无名塔 1–13 层
  ok(byName(27, '铁轮俑') === 4 && /铁轮俑一百三十点防/.test(TT(27)) && byName(27, '石俑') === 4 && /石俑七点血十六点防/.test(TT(27)),
    '27 层「铁轮俑一百三十点防／石俑七点血十六点防」与怪物表一致');
  ok(nT(29, 'y') === 9 && nT(29, 'k') === 6 && /九扇黄门、六把黄钥匙/.test(TT(29)) && nT(29, 'L') === 2 && !/六把钥匙/.test(TT(29)) && nT(29, 'M') === 1 && /掌柜/.test(TT(29)) && byName(29, '锁鼠') === 5 && /三点防/.test(TT(29)),
    '29 层「九扇黄门六把黄钥匙／掌柜／锁鼠三点防」与地图一致（本层另有 2 把红钥匙，不许把黄钥匙写成笼统的「六把钥匙」）');
  // 「攻」这一类随层变的数不在这里钉字面值（2026-12-14 13:0x）：`monAt` 会按 FLOOR_DEF_REF 抬 atk，
  // 这一层真值 124、上一轮之前卡面还写 122。判断交给文件末尾的 `tip-num-audit` 对账闸门（语义：等于本层真值），
  // 这里只钉不随层变的部分（只数/固定防血）。
  ok(byName(30, '断簧犬') === 2 && /六十六点防、六百三十血/.test(TT(30)) && byName(30, '锁鼠') === 8 && /八只锁鼠/.test(TT(30)),
    '30 层「两头断簧犬 66 防／630 血／八只锁鼠」与怪物表一致');
  ok(byName(31, '墨妖') === 1 && /一道锁/.test(TT(31)) && nT(31, 'P') === 2 && /两瓶大药/.test(TT(31)) && nT(31, 'p') === 2 && /两瓶红药/.test(TT(31)),
    '31 层「一道锁／两瓶大药两瓶红药」与地图一致');
  ok(nT(32, 'pPhM') === 0 && /一瓶药都没有/.test(TT(31)) && /一瓶药都没有/.test(TT(32)),
    '31 层说「锁后那段钟牢一瓶药都没有」——32 层确实零药零秤');
  ok(byName(32, '铁蜂') === 13 && /十三只铁蜂/.test(TT(32)) && nT(32, 'v') === 1 && /盾谱后半/.test(TT(32)),
    '32 层「十三只铁蜂／盾谱后半」与地图一致');
  ok(nT(33, 'p') === 8 && nT(33, 'P') === 4 && nT(33, 'f') === 4 && nT(33, 'l') === 4 && /八瓶红药、四瓶大药、红蓝宝石各四颗/.test(TT(33)),
    '33 层「八瓶红药四瓶大药红蓝各四」与地图一致');
  ok(byName(33, '香灰僧') === 8 && /三点攻/.test(TT(33)) && byName(33, '铁轮俑') === 8 && /一百三十点防/.test(TT(33)),
    '33 层「香灰僧三点攻／铁轮俑一百三十点防」与怪物表一致');
  ok(nM(34) === 3 && /两只铁蜂、一只刻痕兽/.test(TT(34)) && nT(34, 'k') === 2 && /两把黄钥匙/.test(TT(34)),
    `34 层「两只铁蜂一只刻痕兽／两把黄钥匙」与地图一致（实测 ${nM(34)} 只）`);
  ok(nT(35, 'y') === 5 && /五扇黄门/.test(TT(35)) && nT(35, 'k') === 2 && /两把黄钥匙/.test(TT(35)) && nT(35, 'o') === 4 && /四袋金币/.test(TT(35)) && nT(35, 'P') === 6 && /六瓶大药/.test(TT(35)) && nT(35, 'f') === 5 && nT(35, 'l') === 5,
    '35 层黄门阵重排：5 扇黄门／2 把钥匙／红蓝宝石各 5／大药 6／金币 4（与地图一致）');
  ok(byName(36, '魔王') === 1 && /一百三十八点攻、七十三点防/.test(TT(36)) && byName(36, '铁轮俑') === 7 && /七只铁轮俑/.test(TT(36)),
    '36 层「守炉的 138/73／七只铁轮俑」与怪物表一致');
  ok(nT(37, 'X') === 1 && /八个人的行李/.test(TT(37)) && nT(37, 'M') === 1 && /掌柜/.test(TT(37)) && nT(37, 'd') === 1 && /铁盾/.test(TT(37)),
    '37 层「行李堆／掌柜／铁盾」与地图一致');
  ok(nT(38, 'k') === 11 && nT(38, 'y') === 9 && /十一把钥匙对九扇黄门/.test(TT(38)) && byName(38, '哑钟僧') === 3 && /五十七点防、三百九十血/.test(TT(38)),
    '38 层「十一把钥匙对九扇黄门／哑钟僧 57 防 390 血」与地图一致');
  ok(nT(39, 'k') === 8 && nT(39, 'y') === 6 && /八把黄钥匙对六扇黄门/.test(TT(39)) && nT(39, 'L') === 1 && /一把红钥匙/.test(TT(39)) && byName(39, '断簧犬') === 2 && /两只断簧犬/.test(TT(39)),
    '39 层「八把钥匙对六扇门／一把红钥匙／两只断簧犬」与地图一致（12-21：中间那扇黄门改铁蜂后 6 扇）');
  // 层名与环境一致（2026-12-16 09:0x）：39 层原叫「秤房·再」但本层没有摊（无 M、无货单），
  // 层卡却以「秤房：」开头——层名承诺的秤玩家找不到。改成「钥房·再」后，名字去掉「·再」
  // 就是层卡首词，且层名不再带「秤」；判据从数据现算，不写死新名以外的东西。
  ok(nT(39, 'M') === 0 && !/秤/.test(D4.floors[38].name) && TT(39).indexOf(D4.floors[38].name.replace(/·再$/, '') + '：') === 0,
    `39 层名与层卡同称、不带「秤」且本层确实无摊（层名 ${D4.floors[38].name}）`);

  // 两处假话的下架判据：断剑与旧十字架根本不在无名塔（灰塔 5 层的 a、锈塔 3 层的 O）
  const inn = [32, 33, 34, 35, 36].map(TT).join('');
  ok(!/断剑/.test(inn) && !/旧十字架/.test(inn),
    '无名塔中段的文案不再写「断剑／旧十字架」（断剑在灰塔 5 层、旧十字架在锈塔 3 层，这塔一层都没有）');
}

// 深塔终段五层（41–45）的入场卡：文案里报的数必须等于这一层地图上的数（2026-12-13 21:0x）
// 旧状：42–45 四层共念同一段 99 字雾话、41 层借 TIP_BLADE2 ⇒ 五层连读像卡住；
// 而且那段话在 43 层「怪越密」当场是假话（空堂零怪，全图唯一的空层）。
// 新文案把每层实况写进去（几只怪 / 几瓶药 / 有没有秤 / 岔口在哪），所以判据不是背文案，
// 而是「文案里的数 == 地图上的数」——改地图不改文案会当场红。
{
  const p = require('path');
  const rfs = require('fs');
  const w2 = {};
  delete require.cache[require.resolve('../js/data.js')];
  global.window = w2;
  require('../js/data.js');
  const D2 = w2.GAME_DATA || global.window.GAME_DATA;
  const seg = D2.floors.slice(40, 45);                 // 进度 41–45
  const tips2 = seg.map((f) => f.tip);
  ok(new Set(tips2).size === 5, `41–45 五层的入场卡两两不同（实际 ${new Set(tips2).size} 种）`);
  // 不钉「以层名开头」：进层日志上一行已经写着「来到第 N 层 · 层名」，tip 再念一遍名字就是同一句说两次。
  const ds2 = rfs.readFileSync(p.join(__dirname, '..', 'js', 'data.js'), 'utf8');
  ok(!/越往上雾越浓/.test(ds2), '旧雾话「越往上雾越浓」已从 data.js 清掉（连读四层同一句＝玩家以为卡住）');

  const grid = (f) => {
    const m = {};
    f.map.forEach((row, y) => [...row].forEach((c, x) => { (m[c] = m[c] || []).push([x, y]); }));
    return m;
  };
  const monBy = (f, name) => {
    const g = grid(f);
    return Object.keys(g).filter((c) => D2.monsters[c] && D2.monsters[c].name === name)
      .reduce((a, c) => a + g[c].length, 0);
  };
  const nMons = (f) => {
    const g = grid(f);
    return Object.keys(g).filter((c) => D2.monsters[c]).reduce((a, c) => a + g[c].length, 0);
  };
  const nTile = (f, set) => {
    const g = grid(f);
    return Object.keys(g).filter((c) => set.indexOf(c) >= 0).reduce((a, c) => a + g[c].length, 0);
  };

  // 41 灰廊·再：钟妖 + 红蓝宝石各两枚 + 一台秤
  ok(monBy(seg[0], '钟妖') === 1 && /钟妖/.test(tips2[0]), '41 层入场卡点名钟妖，地图上正好一只');
  ok(nTile(seg[0], 'f') === 2 && nTile(seg[0], 'l') === 2 && /各两枚/.test(tips2[0]),
    `41 层「红蓝宝石各两枚」与地图一致（红 ${nTile(seg[0], 'f')} / 蓝 ${nTile(seg[0], 'l')}）`);
  ok(nTile(seg[0], 'M') === 0 && !/秤/.test(tips2[0]), '41 层已撤摊（2026-12-21 商店精简）：地图无 `M`，文案也不再提秤');

  // 42 窄廊：两只铁蜂 / 两枚力量宝石 / 没秤没药
  ok(monBy(seg[1], '铁蜂') === 2 && /两只铁蜂/.test(tips2[1]), '42 层「两只铁蜂」与地图一致');
  ok(nTile(seg[1], 'm') === 2 && /两枚力量宝石/.test(tips2[1]), '42 层「两枚力量宝石」与地图一致');
  ok(nTile(seg[1], 'M') === 0 && /没有秤/.test(tips2[1]), '42 层地图上没有秤（`M`）才许写「没有秤」');
  ok(nTile(seg[1], 'pPh') === 0 && /没有药/.test(tips2[1]), '42 层地图上没有药水才许写「没有药」');

  // 43 残厅（2026-12-19 由原经典 MT18 空走廊重排）：三只挡在正中主路 + 两翼力量宝石锁在黄门后
  {
    const f = seg[2];
    const H = f.map.length, W = f.map[0].length;
    const INF = 1e9;
    const dd = Array.from({ length: H }, () => new Array(W).fill(INF));
    let s = null, t = null;
    f.map.forEach((row, y) => [...row].forEach((c, x) => { if (c === 'n') s = [x, y]; if (c === 'u') t = [x, y]; }));
    dd[s[1]][s[0]] = 0;
    const dq = [s];
    while (dq.length) {
      const [x, y] = dq.shift(); const cur = dd[y][x];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || f.map[ny][nx] === '#') continue;
        const w = D2.monsters[f.map[ny][nx]] ? 1 : 0;
        if (dd[ny][nx] > cur + w) { dd[ny][nx] = cur + w; if (w) dq.push([nx, ny]); else dq.unshift([nx, ny]); }
      }
    }
    const mf = dd[t[1]][t[0]];
    ok(f.name === '残厅' && nMons(f) === 9 && mf === 3 && /三只挡在正中/.test(tips2[2]),
      `43 层「残厅」九只怪、主路必打 3 只与地图一致（实测怪 ${nMons(f)} / 必打 ${mf}）`);
    ok(nTile(f, 'y') === 2 && nTile(f, 'm') === 2 && /两翼的力量宝石锁在黄门后/.test(tips2[2]),
      '43 层两扇黄门后各锁一枚力量宝石（与层卡一致）');
  }

  // 44 广厅：十五只怪 + 左下角墙洞里的岔口与大血瓶
  {
    const g = grid(seg[3]);
    const nq = g['?'] || [];
    const H = seg[3].map.length, W = seg[3].map[0].length;
    const q = nq[0] || [-1, -1];
    const nearP = !!(g.P || []).find(([x, y]) => Math.abs(x - q[0]) + Math.abs(y - q[1]) <= 2);
    ok(nMons(seg[3]) === 15 && /十五只怪/.test(tips2[3]), `44 层「十五只怪」与地图一致（实测 ${nMons(seg[3])}）`);
    ok(nq.length === 1 && q[0] < W / 2 && q[1] > H / 2 && /左下角/.test(tips2[3]),
      `44 层的岔口（问号砖）确实在左下角（实测 ${q[0]},${q[1]}，图 ${W}×${H}）`);
    ok(nearP && /那两个墙洞/.test(tips2[3]), '岔口与大血瓶确实在同一处墙洞（两格之内）');
  }

  // 45 暗厅：药水三排并着 + 半路一瓶 + 秤上五件货 + 碑魔
  {
    const g = grid(seg[4]);
    const H = seg[4].map.length;
    const pot = [...(g.p || []), ...(g.P || [])];
    const byRow = {};
    pot.forEach(([, y]) => { byRow[y] = (byRow[y] || 0) + 1; });
    const rows2 = Object.values(byRow).filter((n) => n >= 2).length;
    const upper = pot.filter(([, y]) => y < H / 2).length;
    ok(rows2 === 3 && /并排三排/.test(tips2[4]), `45 层药水确实并着三排（实测 ${rows2} 排有两只以上）`);
    ok(upper >= 1 && /半路上/.test(tips2[4]), `45 层半路上另有一瓶（上半段实测 ${upper} 瓶）`);
    ok(nTile(seg[4], 'M') === 0 && !/秤|五件货/.test(tips2[4]), '45 层已撤摊（2026-12-21 商店精简）：本层无 `M`，文案也不再提秤/五件货');
    ok(monBy(seg[4], '碑魔') === 1 && /碑魔/.test(tips2[4]), '45 层碑魔在场（`U`）时文案才许点名');
  }
}

// 层名承诺字全表（2026-12-16 18:0x 加练·叙事；收 09:2x 待办「只核了秤一条」）
// 病：09:0x 只钉了「秤」一条（39 层秤房无摊已改钥房），同族还在：「蓝门阵」两层是 24 扇黄门、本作根本没有蓝门砖；
// 「剑房·再」三层里 26 / 40 层没有剑（全塔只有 9 层剑房真有精钢剑）；45 层卡「药水…最痛快」实测 39 < 回环 48。
// 判据：层名点名的可拾取物 / 门色 / 空层必须在本层地图兑现（tile 从 maps 现数、物品值从 D.items 现取），
// 不背新名以外的文案；不要求建筑名（钟牢/王座/粮仓…）。
{
  const w = {}; delete require.cache[require.resolve('../js/data.js')]; global.window = w;
  require('../js/data.js');
  const D5 = w.GAME_DATA || global.window.GAME_DATA;
  const tileCount = (f, chars) => f.map.reduce((a, row) => a + [...row].filter((c) => chars.indexOf(c) >= 0).length, 0);
  const names = D5.floors.map((f) => f.name);
  const tipsAll = D5.floors.map((f) => f.tip).join('');

  // 蓝门：本作门砖只有 y 黄门 / r 红门，LEGEND 无「蓝门」；12-22 重排后 19 / 35 层各 5 扇黄门（四库+出口）
  ok(!D5.LEGEND['蓝'] && !/蓝门/.test(names.join('')) && !/蓝门/.test(tipsAll),
    '层名/层卡不再出现「蓝门」（本作门砖只有 y 黄门 / r 红门，LEGEND 没有蓝门砖）');
  ok(D5.floors[18].name === '黄门阵' && D5.floors[34].name === '黄门阵'
    && tileCount(D5.floors[18], 'y') === 5 && tileCount(D5.floors[34], 'y') === 5
    && tileCount(D5.floors[18], 'k') === 2 && tileCount(D5.floors[34], 'k') === 2,
    `19 / 35 层名「黄门阵」与地图 5 扇黄门 + 2 钥匙（实测 ${tileCount(D5.floors[18], 'y')} / ${tileCount(D5.floors[34], 'y')}）`);
  ok(D5.floors[34].tip.indexOf('黄门阵：') === 0, '35 层卡以本层名「黄门阵：」开头（层名与层卡同称）');

  // 剑房：全塔带「剑房」的层必须有剑砖（s 铁剑 / a 精钢剑 / S 断裂佩剑），且剑房只剩真有剑的那一间
  const jf = D5.floors.map((f, i) => ({ f, i })).filter((x) => /剑房/.test(x.f.name));
  ok(jf.length === 1 && jf[0].i === 8 && tileCount(jf[0].f, 'saS') > 0,
    `带「剑房」的层都有剑砖（现 ${jf.length} 层：${jf.map((x) => (x.i + 1) + '·' + x.f.name).join(' / ')}）`);
  // 26（钟塔 13 层 Boss 钟齿）/ 40（无名塔 14 层一只铁蜂）原名「剑房·再」但地图零剑砖
  ok(D5.floors[25].name === '停钟厅' && tileCount(D5.floors[25], 'saS') === 0
    && /钟齿/.test(D5.floors[25].tip) && tileCount(D5.floors[25], '9') === 1,
    `26 层无剑砖已按本层实况改名（${D5.floors[25].name}：钟齿 1 只 / 剑砖 0）`);
  ok(D5.floors[39].name === '一线廊' && tileCount(D5.floors[39], 'saS') === 0
    && tileCount(D5.floors[39], '`') === 3 && /三只铁蜂/.test(D5.floors[39].tip),
    `40 层无剑砖已改名（${D5.floors[39].name}：铁蜂 3 只 / 剑砖 0；12-21 三只堵直路）`);

  // 钥房 / 空堂 / 锁芯：地图兑现
  const kf = D5.floors.filter((f) => /钥房/.test(f.name));
  ok(kf.length === 1 && kf.every((f) => tileCount(f, 'kL') > 0), '带「钥房」的层有钥匙砖（k/L）');
  const kt = D5.floors.filter((f) => /空堂/.test(f.name));
  ok(kt.length === 1 && kt.every((f) => !f.map.some((row) => [...row].some((c) => D5.monsters[c]))),
    `带「空堂」的层零怪（${kt.length} 层，实测 0 怪；43 层 12-19 改名「残厅」后只剩钟塔 15 层）`);
  ok(/锁芯/.test(D5.floors[45].name) && tileCount(D5.floors[45], 'K') === 1, '锁芯层有塔心石（K）');

  // 45 暗厅「药水…最痛快」是假最高级：本层回血值 3×3+6×5=39，回环 17/33 层 3×8+6×4=48
  // 只算药水类（D.items[c].type === 'hp'：红药水 3 / 大血瓶 6 / 圣水 10），剑甲宝石不是「药水」
  const isPot = (c) => D5.items[c] && D5.items[c].type === 'hp';
  const potVal = (f) => f.map.reduce((a, row) => a + [...row].reduce((b, c) => b + (isPot(c) ? D5.items[c].value : 0), 0), 0);
  const vals = D5.floors.map(potVal);
  const maxPot = Math.max(...vals);
  const maxAt = vals.map((v, i) => (v === maxPot ? D5.floors[i].name : '')).filter(Boolean);
  ok(potVal(D5.floors[44]) < maxPot && maxAt.every((n) => n === '回环'),
    `45 层回血值 ${potVal(D5.floors[44])} < 全塔最大 ${maxPot}（只在 ${maxAt.join('/')}）`);
  ok(!/药水[^。]*最/.test(D5.floors[44].tip) && /摆得齐整/.test(D5.floors[44].tip),
    '45 层卡不再说「药水…最」（改说摆得齐整，与「并排三排」同指排布）');
  // 通用：哪层卡写「药水…最」就须真是全塔最大层（现在一条都不许有，出现即按数据判）
  const claim = D5.floors.filter((f) => /药水[^。]*最/.test(f.tip));
  ok(claim.every((f) => potVal(f) === maxPot), `层卡「药水…最」只能出现在回血值最大层（现 ${claim.length} 条）`);

  // check.js 落地同一条闸门（不是只在测试里判）：源码里要有五类承诺字
  const chk = require('fs').readFileSync(require('path').join(__dirname, 'check.js'), 'utf8');
  ok(/剑房/.test(chk) && /钥房/.test(chk) && /空堂/.test(chk) && /锁芯/.test(chk) && /DOOR_OF_COLOR/.test(chk)
    && /没有\$\{col\}门门砖/.test(chk),
    'check.js 的层名承诺字闸门覆盖 秤/剑房/钥房/空堂/锁芯/门色（五类都落成数据判据）');
  ok(/直达禁令/.test(chk) && /不遇怪、不开门的直通路径/.test(chk),
    'check.js 落成「入口→上楼不遇怪不开门的直达禁令」（2026-12-19 用户「后续的塔可以直达下一层」的常驻闸门）');
  ok(/必经下限/.test(chk) && /太容易直达/.test(chk),
    'check.js 落成「必经下限」：非 Boss/非空堂层最少 2 只挡路怪、Boss 层至少碰上 Boss（12-21 常驻闸门）');
}

// 钟塔 13 层的入场卡（2026-12-14 04:0x）
// 旧状：整座塔只用 4 条文案——1–3 层同一句 11 字短诗念三遍，4–6 层同一段「打环」、
// 7–9 层同一段 96 字、10–12 层同一段「层阶之钥」；而且 7–9 那段点名「石俑」，
// 钟塔一层都没有石俑，那里防高到砍不动的是齿轮人（`^`）⇒ 重复之外还有一条是假的。
// 判据仍不是背文案：每句里报的数必须等于这一层地图上的数（改地图不改文案会当场红）。
{
  const w3 = {};
  delete require.cache[require.resolve('../js/data.js')];
  global.window = w3;
  require('../js/data.js');
  const D3 = w3.GAME_DATA || global.window.GAME_DATA;
  const seg3 = D3.floors.slice(13, 25);            // 进度 14–25（钟塔前 12 层）
  const tips3 = seg3.map((f) => f.tip);
  ok(new Set(tips3).size === 12, `钟塔前 12 层的入场卡两两不同（实际 ${new Set(tips3).size} 种）`);
  ok(!/石俑/.test(tips3.join('')), '钟塔的入场卡不点名石俑（本塔没有这只怪，「防高到砍不动」的是齿轮人）');
  ok(!/停摆的钟，停着的秒针/.test(tips3.join('')), '旧的 11 字短诗已撤（连念三层＝玩家以为卡住）');

  const grid3 = (f) => {
    const m = {};
    f.map.forEach((row, y) => [...row].forEach((c, x) => { (m[c] = m[c] || []).push([x, y]); }));
    return m;
  };
  const nTile3 = (f, set) => {
    const g = grid3(f);
    return Object.keys(g).filter((c) => set.indexOf(c) >= 0).reduce((a, c) => a + g[c].length, 0);
  };
  const nMons3 = (f) => {
    const g = grid3(f);
    return Object.keys(g).filter((c) => D3.monsters[c]).reduce((a, c) => a + g[c].length, 0);
  };
  const monBy3 = (f, name) => {
    const g = grid3(f);
    return Object.keys(g).filter((c) => D3.monsters[c] && D3.monsters[c].name === name)
      .reduce((a, c) => a + g[c].length, 0);
  };
  const T = (i) => tips3[i];

  // 14 钟廊：一把钥匙、一扇黄门（开局层，两个数都是这一层的实况）
  ok(nTile3(seg3[0], 'k') === 1 && /一把钥匙/.test(T(0)) && nTile3(seg3[0], 'y') === 1 && /一扇黄门/.test(T(0)),
    '14 层「一把钥匙、一扇黄门」与地图一致');

  // 15 空堂：零怪，一台秤、三扇黄门（外圈路过门 + 两翼货门）、四枚宝石、两把黄钥匙
  ok(nMons3(seg3[1]) === 0 && /一只怪也没有/.test(T(1)), '15 层「一只怪也没有」与地图一致');
  ok(nTile3(seg3[1], 'M') === 1 && /一台秤/.test(T(1)) && nTile3(seg3[1], 'y') === 3 && /三扇黄门/.test(T(1)),
    '15 层有秤、三扇黄门才许这么写');
  ok(nTile3(seg3[1], 'k') === 2 && /两把黄钥匙/.test(T(1)) && /只够开一边/.test(T(1)),
    '15 层「两把黄钥匙」与「另一把只够开一边」与地图一致（外圈 1 + 门后 1）');
  ok(nTile3(seg3[1], 'f') + nTile3(seg3[1], 'l') === 4 && /四枚宝石/.test(T(1)),
    `15 层「四枚宝石」与地图一致（红 ${nTile3(seg3[1], 'f')} + 蓝 ${nTile3(seg3[1], 'l')}）`);

  // 16 钟牢：十九只怪、十三只摆锤、无药无秤无岔路
  ok(nMons3(seg3[2]) === 19 && /十九只怪/.test(T(2)) && monBy3(seg3[2], '摆锤') === 13 && /十三只是摆锤/.test(T(2)),
    `16 层「十九只怪 / 十三只摆锤」与地图一致（实测 ${nMons3(seg3[2])} / ${monBy3(seg3[2], '摆锤')}）`);
  ok(nTile3(seg3[2], 'pPhM') === 0 && /没有药/.test(T(2)) && /没有秤/.test(T(2)),
    '16 层地图上没有药水与秤才许写「没有药，没有秤」');

  // 17 回环：红蓝宝石各四枚、红钥匙两把
  ok(nTile3(seg3[3], 'f') === 4 && nTile3(seg3[3], 'l') === 4 && /红蓝宝石各四枚/.test(T(3)),
    '17 层「红蓝宝石各四枚」与地图一致');
  ok(nTile3(seg3[3], 'L') === 2 && /红钥匙两把/.test(T(3)), '17 层「红钥匙两把」与地图一致');

  // 18 冥厅：三只怪、两把黄钥匙、别无他物
  ok(nMons3(seg3[4]) === 3 && nTile3(seg3[4], 'k') === 2 && /三只怪、两把黄钥匙/.test(T(4)),
    '18 层「三只怪、两把黄钥匙」与地图一致');

  // 19 黄门阵（原「蓝门阵」；12-22 重排为四库一出口）：5 扇黄门、2 把黄钥匙、红蓝各五枚
  ok(nTile3(seg3[5], 'y') === 5 && /五扇黄门/.test(T(5)) && nTile3(seg3[5], 'k') === 2 && /两把黄钥匙/.test(T(5)),
    '19 层「五扇黄门 / 两把黄钥匙」与地图一致');
  ok(nTile3(seg3[5], 'f') === 5 && nTile3(seg3[5], 'l') === 5 && /各五枚/.test(T(5)), '19 层「红蓝宝石各五枚」与地图一致');

  // 20 王座：钟妖僧（无视防御）2 只 + 齿轮人（solid）4 只 + 层阶之钥
  ok(monBy3(seg3[6], '钟妖僧') === 2 && monBy3(seg3[6], '齿轮人') === 4
    && /钟妖僧/.test(T(6)) && /齿轮人/.test(T(6)), '20 层点名的两种怪与地图一致（钟妖僧 2 / 齿轮人 4）');
  ok(nTile3(seg3[6], '%') === 0, '20 层地图上确实没有石俑（旧文案那句在这一层是假的）');
  ok(nTile3(seg3[6], 'Q') === 1 && /层阶之钥/.test(T(6)), '20 层有层阶之钥（`Q`）才许提它');

  // 21 回廊·再：四只钟妖僧、九扇黄门、六把钥匙、一堆行李
  ok(monBy3(seg3[7], '钟妖僧') === 4 && /四只钟妖僧/.test(T(7)), '21 层「四只钟妖僧」与地图一致');
  ok(nTile3(seg3[7], 'y') === 9 && /九扇黄门/.test(T(7)) && nTile3(seg3[7], 'k') === 6 && /六把钥匙/.test(T(7)),
    '21 层「九扇黄门 / 六把钥匙」与地图一致');
  ok(nTile3(seg3[7], 'X') === 1 && /行李/.test(T(7)), '21 层有行李堆（`X`）才许提「别人没带走的行李」');

  // 22 齿厅·再：八只停摆鸦（2026-12-21 商店精简后本层不再有摊，文案同步摘掉商人那句）
  ok(monBy3(seg3[8], '停摆鸦') === 8 && /八只停摆鸦/.test(T(8)), '22 层「八只停摆鸦」与地图一致');
  ok(nTile3(seg3[8], 'M') === 0 && !/商人|落脚/.test(T(8)), '22 层已撤摊（无 `M`），文案不再提商人落脚');

  // 23 卫城·再：二十一只怪、头一次见发条犬、墙角铁盾
  ok(nMons3(seg3[9]) === 21 && /二十一只怪/.test(T(9)), `23 层「二十一只怪」与地图一致（实测 ${nMons3(seg3[9])}）`);
  ok(monBy3(seg3[9], '发条犬') === 1 && D3.floors.slice(13, 22).every((f) => f.map.join('').indexOf('_') < 0),
    '23 层「头一次见到发条犬」成立（前 9 层地图上没有 `_`）');
  ok(nTile3(seg3[9], 'd') === 1 && /铁盾/.test(T(9)), '23 层的铁盾（`d`）在地图上');

  // 24 秤房·再：六只齿轮人挡在秤前
  ok(monBy3(seg3[10], '齿轮人') === 6 && /六只齿轮人/.test(T(10)), '24 层「六只齿轮人」与地图一致');
  ok(nTile3(seg3[10], 'M') === 1 && /有秤/.test(T(10)), '24 层有商人（`M`）才许写「名副其实有秤」');

  // 25 岔梯·再：精钢剑、钥匙十一把、黄门九扇
  ok(nTile3(seg3[11], 'a') === 1 && /精钢剑/.test(T(11)), '25 层有精钢剑（`a`）才许提它');
  ok(nTile3(seg3[11], 'k') === 11 && /十一把/.test(T(11)) && nTile3(seg3[11], 'y') === 9 && /九扇/.test(T(11)),
    '25 层「钥匙十一把、黄门九扇」与地图一致');

  // 微信日志每条最多折 2 行（`paintLogLines` 的 `wrapText(...,2)`，320 档 ≈44 字），
  // 尾巴会被「…」截掉、且看不出丢的是什么 ⇒ 这三句的动作点必须落在开头，别排到最后。
  ok(T(6).indexOf('层阶之钥') < 12, '20 层把「王座底下那把钥匙」放在开头（排到最后会被日志的 2 行截断吞掉）');
  ok(T(7).indexOf('行李') < 14 && T(3).indexOf('红蓝宝石各四枚') < 12,
    '21 / 17 层的动作点（行李在哪、环上有多少件）同样前置，不靠日志第二行以后');
}


// 旧写法 `note.slice(0, 26)` 定长截断、无省略号 ⇒ 「回复 20% 生命」改绝对数后最长那句
// 「还差 1 金 · 金币 −1，随他哼的歌回 20 生命（8%）」31 字必被砍，玩家读到半句报价。
{
  const { pickNote, SIZES } = require('../wechat/wxgame/src/textfit.js');
  const rfs3 = require('fs');
  const p3 = require('path');
  // 字宽表：CJK/全角 1em，其余 0.55em（与 canvas 的 12px 中文近似，够判这几条）
  const measure = (t, size) => [...t].reduce((a, ch) => a + (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? size : size * 0.55), 0);
  const long = '还差 1 金 · 金币 −1，随他哼的歌回 20 生命（8%）';
  // 390 宽可用 ≈318px：这句本来就放得下 ⇒ 不许缩字号（缩了只是变小，不是修）
  const wide = pickNote(long, 326, measure);   // 390 宽：326
  ok(wide.text === long && wide.size === SIZES[0], `放得下的长句不改字号（实得 ${wide.size}px）`);
  // 320 宽可用 ≈248px：放不下 ⇒ 缩字号，而且「回多少」那截必须还在
  const narrow = pickNote(long, 256, measure);   // 320 宽：256（pad 18）
  ok(narrow.text === long && narrow.size < SIZES[0],
    `窄屏长报价缩字号而不是砍字（实得 ${narrow.size}px /「${narrow.text}」）`);
  ok(narrow.text.indexOf('（8%）') > 0, '缩字号后「回多少」那截必须在（砍数字＝把报价变空话）');
  const short = '回复 300 生命（30%）';
  ok(pickNote(short, 240, measure).size === SIZES[0] && pickNote(short, 240, measure).text === short,
    '短句不改字号、不改字');
  const tiny = pickNote(long, 220, measure);
  ok(tiny.text.slice(-1) === '…' && tiny.size === SIZES[SIZES.length - 1],
    `最小字号仍放不下才收字并补省略号（实得「${tiny.text}」）`);
  ok(pickNote('', 300, measure).text === '' && pickNote(null, 300, measure).text === '',
    '空 note 返回空串（不许画出 undefined）');
  const ME2 = rfs3.readFileSync(p3.join(__dirname, '..', 'wechat', 'wxgame', 'src', 'main-entry.js'), 'utf8')
    .replace(/\/\/[^\n]*/g, '');
  ok(ME2.indexOf('.slice(0, 26)') < 0 && /pickNote\(note, availW/.test(ME2),
    '小游戏画的那行小字走 pickNote，不再用定长截断');
}

// 小游戏折行到 maxLines 不许静默吞字（2026-12-13）：`wrapText` 是画布上所有长文案的折行器，
// 以前第 maxLines+1 行起的字直接消失、玩家读到半句而看不出被截（同一族里 `pickNote` 早已补「…」）。
// 2026-12-14 15:0x：折行器从 main-entry 抽成 `wechat/wxgame/src/text-wrap.js` 纯模块
// （此前 main-entry + 路遇面板 + 路遇选项 + 徽记提示 + 结算屏共**五份**逐字折行，五份都缺避头尾：
// 序章实拍出过「第九十八个去救她的勇者／，昨天也死在了塔里」——逗号被甩到行首）。
// 判据直接 require 那份纯函数，喂字宽桩跑行为，不再从源码里抠函数体。
{
  const TW = require('../wechat/wxgame/src/text-wrap.js');
  // 字宽桩：每个字符 10px（与 12px 中文字宽同量级，够判这几条）
  const ctxStub = { measureText: (t) => ({ width: [...String(t)].length * 10 }) };
  const { wrapText } = TW;
  const one = wrapText(ctxStub, '短短一句', 1000, 3);
  ok(one.length === 1 && one[0] === '短短一句',
    `放得下的短句不添油加醋（实得「${one.join('|')}」）`);
  const cut = wrapText(ctxStub, '一二三四五六七八九十一二三四五六七八九十', 50, 2);
  ok(cut.length === 2 && cut[1].slice(-1) === '…',
    `撞到 maxLines 上限时末行补省略号（实得「${cut.join('|')}」）`);
  ok(cut.every((ln) => ctxStub.measureText(ln).width <= 50),
    '补了省略号也不许越出可用宽度（宁可少一个字）');
  const exact = wrapText(ctxStub, '一二三四五', 50, 2);
  ok(exact.length === 1 && exact[0].slice(-1) !== '…',
    '正好放得下（没被叫停）时不许出现省略号');
  const blank = wrapText(ctxStub, '一二三四五\n\n', 50, 2);
  ok(blank.join('').indexOf('…') < 0,
    '被叫停后剩下的是空白时不算吞字（不补省略号）');
  // 2026-12-14 22:0x：缩字之后不许把收尾破折号和「…」叠在一起——实拍重看提示末行印成
  // 「…也没有第二本盾谱——…」（同一句被截了两次）。判据按宽度扫真台词（maxLines=2＝重看簿那条路的原值），
  // 因为「破折号正好落在截断点」只有某些宽度才撞得上（单点断言第一次写的就是假绿）。
  {
    const vm3 = require('vm'), fsx3 = require('fs'), pth3 = require('path');
    const w3 = {};
    vm3.runInNewContext(fsx3.readFileSync(pth3.join(__dirname, '..', 'js', 'story.js'), 'utf8'), { window: w3 });
    const hs = (w3.STORY || {}).hints || {};
    const txts = Object.keys(hs).map((k) => ((hs[k] || [])[0] || [])[1]).filter((t) => typeof t === 'string' && t);
    const dbl = [];
    for (const t of txts) for (let mw = 40; mw <= 420; mw++) {
      const lines = wrapText(ctxStub, t, mw, 2);
      if (/—…$/.test(lines[lines.length - 1])) dbl.push(`${mw}px「${lines[lines.length - 1].slice(-6)}」`);
    }
    ok(dbl.length === 0, `截断末行不叠「—…」（实得 ${dbl.length} 处：${dbl.slice(0, 3).join('、') || '无'}）`);
  }
  ok(readSrc('wechat/wxgame/src/main-entry.js').indexOf("if (maxLines && out.length >= maxLines) return out;") < 0,
    '旧的「撞上限直接 return」静默路径已撤（撤了它省略号才有机会补上）');

  // ── 避头尾（2026-12-14 15:0x）────────────────────────────────────
  // 唯一一条玩家能一眼看见的排版谎：折行把「，」甩到行首。H5 那边是 CSS（浏览器默认做避头尾），
  // 只有画布这版手折行 ⇒ 只有小游戏会犯。判据三条：字数守恒 / 不超宽 / 行首禁则与行尾禁则都不犯。
  const lineErrs = (lines, maxW) => {
    const errs = [];
    lines.forEach((ln, i) => {
      if (!ln.length) return;
      if (ctxStub.measureText(ln).width > maxW + 0.01) errs.push(`第${i + 1}行超宽`);
      if (i > 0 && TW.NO_LINE_START.indexOf(ln[0]) >= 0) errs.push(`第${i + 1}行以「${ln[0]}」起行`);
      if (i < lines.length - 1 && TW.NO_LINE_END.indexOf(ln[ln.length - 1]) >= 0) errs.push(`第${i + 1}行以「${ln[ln.length - 1]}」收尾`);
    });
    return errs;
  };
  // 真句（序章那句的原文）：110px 宽＝十一个字一行，「…的勇者」刚好填满、逗号被推到行首
  // ——这正是 0.5.112 实拍那一行（老实现折出「／，昨天也死在了塔里」）。
  const prose = '第九十八个去救她的勇者，昨天也死在了塔里——他的东西还挂在告示旁边，没人敢收。';
  const p1 = wrapText(ctxStub, prose, 110, 0);
  ok(p1.join('') === prose, `避头尾挪字不吞字（序章那句逐字守恒，实得 ${p1.join('').length}/${prose.length} 字）`);
  ok(lineErrs(p1, 110).length === 0,
    `序章那句折完没有标点起行（${lineErrs(p1, 110).join('、') || '无'}；实得「${p1.join('／')}」）`);
  // 合成句：刚好第十个字是「（」⇒ 老实现会把它压成行尾，新实现带下一个字下去
  const brk = wrapText(ctxStub, '甲乙丙丁戊己庚辛壬（子丑寅卯辰）巳午未申酉戌亥', 100, 0);
  ok(brk.join('') === '甲乙丙丁戊己庚辛壬（子丑寅卯辰）巳午未申酉戌亥',
    '开括号那句同样逐字守恒');
  ok(lineErrs(brk, 100).length === 0,
    `开括号不压在行尾（${lineErrs(brk, 100).join('、') || '无'}；实得「${brk.join('／')}」）`);
  // 一整串标点轮着来：逐种收尾标点都不许起行
  const punct = '一路走，一路数：钥匙、门、怪；还有别的？——他问。';
  const p2 = wrapText(ctxStub, punct, 60, 0);
  ok(p2.join('') === punct && lineErrs(p2, 60).length === 0,
    `六字宽下逐种标点都不起行（${lineErrs(p2, 60).join('、') || '无'}；实得「${p2.join('／')}」）`);
  // 末行孤字再平衡（wrapBalanced）走的是同一份 wrapText，挪字后不许丢字
  const bal = TW.wrapBalanced(ctxStub, '旧数值版本还在，读档会照它算吧。', 100, 3);
  ok(bal.join('') === '旧数值版本还在，读档会照它算吧。',
    `末行再平衡不吞字（实得「${bal.join('｜')}」）`);
  ok(lineErrs(bal, 100).length === 0, `末行再平衡后同样不犯禁则（${lineErrs(bal, 100).join('、') || '无'}）`);
  // 2026-12-14 22:0x：**挪字只挪一个字**会把违规整行平移——0.5.123 重看提示实拍：第一行收在
  // 「…承伤 −45」，第二行以「%。这座塔里…」起行（数是 37 的 `%`，禁则表里也有它，可挪下来的是它自己）。
  // 上面那三条合成句各只在一个宽度上判，永远撞不到「阈值刚好落在 % 后面」那个位置 ⇒
  // 改判据：**按宽度扫描**真台词（40–420 每 1px × 提示库全部），一条也不许把禁则字甩到行首、
  // 也不许把「45」「%」拆到两行。修前实测 50 处（60–64px 起），修后 0 —— 这条判据是行为，不是字符串。
  {
    const vm2 = require('vm'), fsx2 = require('fs'), pth2 = require('path');
    const w2 = {};
    vm2.runInNewContext(fsx2.readFileSync(pth2.join(__dirname, '..', 'js', 'story.js'), 'utf8'), { window: w2 });
    const hints = (w2.STORY || {}).hints || {};
    const texts = Object.keys(hints).map((k) => ((hints[k] || [])[0] || [])[1]).filter((t) => typeof t === 'string' && t);
    ok(texts.length >= 10, `提示库台词读出来了（${texts.length} 条，判据按库现扫不手抄）`);
    // 连着的收尾标点（「。」「」」「%）。」在引号台词结尾很常见）：只挪一个字会连环违规——
    // 挪下来的那个自己也是禁则字，于是违规被平移一行而不是被治掉。真台词里这类串少，
    // 所以另配 36 个两两组合一起扫（合成句只补「连着的收尾标点」这一种形状，不是第二份实现）。
    const closers = ['。', '，', '」', '）', '…', '%'];
    const pairs = [];
    for (const a of closers) for (const b of closers) pairs.push('一二三四五六七八九十' + a + b + '甲乙丙丁戊己庚辛壬');
    const all = texts.concat(pairs, ['123456789012345%，甲乙丙丁', '−123456789012345%，丁']);
    const badStart = [], numSplit = [];
    for (const t of all) {
      for (let mw = 40; mw <= 420; mw++) {
        const lines = TW.wrapText(ctxStub, t, mw, 0);
        for (let i = 1; i < lines.length; i++) {
          const at = `${mw}px「${lines[i - 1].slice(-3)}／${lines[i].slice(0, 3)}」`;
          if (!lines[i].length) badStart.push(`${mw}px 空行`);       // 整行都是数字/单位时至少留一个字
          if (TW.NO_LINE_START.indexOf(lines[i][0]) >= 0) badStart.push(at);
          if (/[0-9]$/.test(lines[i - 1]) && /^[%％]/.test(lines[i])) numSplit.push(at);
        }
      }
    }
    ok(badStart.length === 0,
      `381 个宽度 × ${all.length} 条（台词＋标点串），禁则字一次也不起行（实得 ${badStart.length} 处：${badStart.slice(0, 3).join('、') || '无'}）`);
    ok(numSplit.length === 0,
      `数字与百分号不被拆到两行（实得 ${numSplit.length} 处：${numSplit.slice(0, 3).join('、') || '无'}）`);
    // 单位类必须也在行首禁则表里：`GLUE_UNIT` 只在「已判要挪」之后才起作用，
    // 漏登记就等于「%」压根可以起行（挪字规则再聪明也不会被叫到）。
    ok([...TW.GLUE_UNIT].every((c) => TW.NO_LINE_START.indexOf(c) >= 0),
      '单位符号都登记在行首禁则表里（否则 GLUE_UNIT 永远轮不到）');
    // 定点（意图而非只数违规）：60px 宽＝六字一行时，「−45%。」整块落到下一行开头，读数不被拆散。
    const unitLine = TW.wrapText(ctxStub, '「格挡」每层一次，挡的是那一整场：承伤 −45%。到了这一层再说。', 60, 0);
    ok(unitLine.some((ln) => ln.indexOf('−45%') === 0),
      `窄宽下「−45%」整块在行首（实得「${unitLine.join('／')}」）`);
    // 2026-12-16 15:0x：数字串与乘号不许被劈开——320 档设置「快速模式」的值
    // 「开（演出 ×0.42 · 走路 ×0.65）」改折两行后，断点把「×0.65）」拆成「走路 ×」／「0.65）」
    // （行首禁则只挪走「0」），8.5px 档还拆成「0.6」／「5）」。判据按真字宽扫 40–260px。
    const ctxW = { measureText: (t) => ({ width: [...String(t)].reduce((a, c) => a + (/[\x20-\x7e·×]/.test(c) ? 5.3 : 9.5), 0) }) };
    const fastVal = '开（演出 ×0.42 · 走路 ×0.65）';
    const fast2 = TW.wrapText(ctxW, fastVal, 120, 2);
    ok(fast2.length === 2 && fast2.join('') === fastVal && fast2[1].indexOf('×0.65') === 0,
      `「快速模式」值 120px 折两行且乘号跟读数走（实得「${fast2.join('／')}」）`);
    ok(TW.NO_LINE_END.indexOf('×') >= 0, '乘号登记在行尾禁则表里（不许孤零零收尾）');
    const fastBad = [];
    for (let mw = 40; mw <= 260; mw++) {
      const L = TW.wrapText(ctxW, fastVal, mw, 2);
      for (let i = 0; i < L.length; i++) {
        if (i > 0 && TW.NO_LINE_START.indexOf(L[i][0]) >= 0) fastBad.push(mw + '起行');
        if (i < L.length - 1 && TW.NO_LINE_END.indexOf(L[i][L[i].length - 1]) >= 0) fastBad.push(mw + '收尾');
        if (i > 0 && /[0-9.]$/.test(L[i - 1]) && /^[0-9.]/.test(L[i])) fastBad.push(mw + '数字劈开');
        if (ctxW.measureText(L[i]).width > mw + 0.01) fastBad.push(mw + '超宽');
      }
    }
    ok(fastBad.length === 0,
      `「快速模式」值扫 221 个宽度：数字不劈开、禁则字不落边（实得 ${fastBad.length} 处：${fastBad.slice(0, 3).join('、') || '无'}）`);
  }
  // 单份实现：main-entry 里不许再长出「逐字折行」那种写法（折行特有：measureText(行 + 字)）
  ok(!/measureText\((cur|line) \+ ch/.test(readSrc('wechat/wxgame/src/main-entry.js')),
    'main-entry 里没有第二份逐字折行（折行只许在 text-wrap.js 这一处）');
  ok(/require\('\.\/text-wrap\.js'\)/.test(readSrc('wechat/wxgame/src/main-entry.js')),
    'main-entry 真的 require 了 text-wrap（抽出去却没人用＝画布还在走旧折行）');
}

// 2026-12-14 21:0x：重看提示（设置 → 重看提示）在小游戏里是一面**七行大字墙**——
// `paintBakedGeneric` 把 `elemText(hbList)` 当一段话画：21 条台词连着三个组标题拍平成 5768 字，
// 塞进 316×439 的列表矩形折 6 行、行距按 r.h/6≈73px 摊开，行还点不动（热区只有 hbClose）。
// 列表解析抽成 `src/hint-rows.js` 纯函数后，判据才守得住：组标题与条目分得开、data-text 优先、
// H5 的 `**强调**` 不许留在正文里（画布没有富文本层，第一版就是把星号画给玩家看的）、行键与 dynButtons 同口径。
{
  const HR = require('../wechat/wxgame/src/hint-rows.js');
  const html = '<div class="hb-group">常规提示</div>'
    + '<button class="hb-item unseen" data-key="opening" data-group="常规提示" data-text="往上走，怪一层比一层硬。">'
    + '<span class="hb-who">精灵</span><span>往上走，怪一层比一层<b>硬</b>。</span></button>'
    + '<div class="hb-group">碰过的怪 · 它们的规矩</div>'
    + '<button class="hb-item" data-key="trait_f" data-group="碰过的怪" data-text="这东西**咬铁**不疼。">'
    + '<span class="hb-who">精灵</span><span>这东西<strong>咬铁</strong>不疼。</span></button>';
  const rows = HR.parseHintRows(html);
  ok(rows.length === 4, `组标题与条目按 DOM 顺序拆开（4 段，实得 ${rows.length}）`);
  ok(rows[0].g === '常规提示' && rows[2].g === '碰过的怪 · 它们的规矩',
    `两个组标题都认出来了（实得「${rows[0].g}」/「${rows[2].g}」）`);
  ok(rows[1].who === '精灵' && rows[1].t.indexOf('往上走') === 0,
    `条目带「谁」与台词（实得 who=「${rows[1].who}」t=「${rows[1].t}」）`);
  ok(rows[1].t.indexOf('<') < 0 && rows[1].t.indexOf('硬') > 0,
    '台词里不留 HTML 标签（画布 fillText 会把标签当字画出来）');
  ok(rows[1].unseen === true && rows[3].unseen === false, '未读标记按 class 读出来');
  ok(rows[3].t.indexOf('**') < 0 && rows[3].t.indexOf('咬铁') > 0,
    `H5 的 **强调** 不留标记在正文里（实得「${rows[3].t}」）`);
  ok(rows[1].key === '.hb-item#0' && rows[3].key === '.hb-item#1',
    `行键与 dynButtons 同口径（按 .hb-item 序号，实得 ${rows[1].key} / ${rows[3].key}）`);
  ok(HR.parseHintRows('').length === 0, '空容器不抛错（刚开局一条都没碰过时这一屏是空的）');
  // 这一屏必须走自绘：通用烘焙版式只会把整棵子树画成一段话
  const me = readSrc('wechat/wxgame/src/main-entry.js');
  ok(/else if \(cur === 'hintBookOverlay'\)/.test(me) && /paintHintBookSelf\(ctx, w, h, b\)/.test(me),
    '重看提示在 paintOverlays 里走自绘（不再落进 paintBakedGeneric 的整块文本）');
  ok(/cur === 'hintBookOverlay' && routeHintBook\(x, y\)/.test(me),
    '重看提示的行点击有自己的路由（烘焙分支的 _ovHitboxes 每帧被清空，读它永远点不中）');
  ok(/require\('\.\/hint-rows\.js'\)/.test(me),
    'main-entry 真用了这份解析（抽出去没人用＝屏上还是大字墙）');
  // 2026-12-14 22:1x：每条台词的行数上限从字面 2 收成 `HB_MAX_LINES`＝3——2 行时「格挡」「硬拼这一战」
  // 两条的**结尾动作**（「省着用」「用它」）被截掉，而那正是玩家回到这一屏要拿的东西。
  // 实测（390 宽 3→4 页、320 宽仍 6 页、格挡那条还在第 1 页）是这条的**真证据**，截图在日志里；
  // 这里只钉住「代码里还是 3 行、且不再写回字面 2」这两件事（静态钉守不住版式，只能守回退）。
  const hm = me.match(/const HB_MAX_LINES = (\d+);/);
  ok(!!hm && Number(hm[1]) >= 3, `重看簿行数上限 ≥3（实得 ${hm ? hm[1] : '没有这个常量'}）`);
  ok(/innerW - 20, HB_MAX_LINES\)/.test(me) && !/innerW - 20, 2\)/.test(me),
    '自绘折行用的是那个常量（写回字面 2 ＝两条规则的结尾又被截掉）');
  // 2026-12-15 05:0x（加练 美术 焦点C）：翻页原来是整块正文一帧硬切（只剩页码变）。
  // 补 160ms 淡入 + 顺方向滑入：路由翻页时记时刻与方向、自绘那一页按时刻算缓动、换一批台词时归零。
  ok(/const HB_PAGE_MS = (\d+);/.test(me) && Number((me.match(/const HB_PAGE_MS = (\d+);/) || [0, 999])[1]) <= 300,
    '重看簿翻页过渡时长有一处常量且 ≤300ms（过场不许拖沓）');
  ok(/const was = _hbPage;\s*\n\s*_hbPage \+= r\.d;\s*\n\s*if \(_hbPage !== was\) \{ _hbPageAt = Date\.now\(\); _hbPageBy = r\.d; \}/.test(me),
    '翻页路由记下翻页时刻与方向（只翻得动时记，翻到头不空放过渡）');
  ok(/_hbPageAt \? Math\.max\(0, Math\.min\(1, \(Date\.now\(\) - _hbPageAt\) \/ HB_PAGE_MS\)\) : 1/.test(me)
    && /ctx\.globalAlpha = 0\.25 \+ 0\.75 \* hbPe/.test(me) && /ctx\.translate\(hbPdx, 0\)/.test(me),
    '自绘把翻页过渡用在该页正文上（淡入从 0.25 起，第一帧就有字）');
  ok(/_hbPage = 0; _hbPageAt = 0; _hbPageBy = 0;/.test(me),
    '换了一批台词（sig 变）时把翻页状态一起归零（否则停在半透明的旧过渡上）');
  ok(!/每条按 12px 折行，两行封顶/.test(me),
    '注释与常量一致：每条是「三行封顶」（HB_MAX_LINES＝3，写「两行」是上一版的抄件）');
  // 2026-12-15 21:0x（加练 美术 焦点B）：画布重看簿行右缘的金点（`unseen`，H5 是 `.hb-item.unseen`）
  // 此前没有任何交代（玩家只看到没读过的条目右边多一颗金点）。有未读的组标题行右端补 6 字说明，
  // 不另立图例；全读过时一行不画（不然出现「金点在哪儿」的悬空图例）。
  const hintM = me.match(/const HB_UNSEEN_HINT = '([^']+)';/);
  ok(!!hintM && hintM[1] === '金点＝没读过',
    `重看簿未读说明是单源常量 6 字（实得「${hintM ? hintM[1] : '没有这个常量'}」）`);
  ok(/if \(r\.unseen\) unseenGroups\[curGroup\] = true;/.test(me),
    '未读条目按所在组归集（说明只跟有未读的组走）');
  ok(/if \(unseenGroups\[it\.g\]\) \{/.test(me)
    && /if \(titleW \+ 10 \+ legW <= innerW\)/.test(me),
    '只有该组有未读、且组标题+说明放得下时才画（全读过不出悬空图例，长标题不叠字）');
  ok(/ctx\.textAlign = 'right';\s*\n\s*ctx\.fillStyle = 'rgba\(154,165,184,0\.85\)';\s*\n\s*ctx\.fillText\(HB_UNSEEN_HINT, innerX \+ innerW, y \+ 13\);/.test(me),
    '说明右对齐画在有未读的组标题同一行（右缘对齐金点所在卡片右缘）');
  ok(/_hbLegend = null;/.test(me)
    && /globalThis\.__TM_HB_LEGEND__ = \(\) => \(_hbLegend \? Object\.assign\(\{\}, _hbLegend\) : null\);/.test(me),
    '每帧重置并导出 __TM_HB_LEGEND__ 探针（截图/实拍可读这一帧画没画）');
  // 2026-12-16 02:0x（H5 重看簿对齐画布 + 过滤修复）：
  // ① `.hb-item.unseen` 原来是 `opacity: 0.62`（没读过反而更淡），与画布「行右缘金点」相反 ⇒
  //    改成同亮 + 右缘金点（::after 圆点），有未读的组标题右端出「金点＝没读过」（::after 文案，
  //    与画布 HB_UNSEEN_HINT 同一句，闸门比对两处字面相等）；② `.hb-item` 是 flex，没写
  //    `.hb-item[hidden]` 时 UA 的 display:none 被盖掉 ⇒ 关键字过滤只藏组标题、条目全亮（ui-test 行为钉）。
  const cssHb = readSrc('css/style.css');
  const mjHb = readSrc('js/main.js');
  const hbDot = (cssHb.match(/\.hb-item\.unseen::after\s*\{([^}]*)\}/) || ['', ''])[1];
  ok(/\.hb-item\.unseen\s*\{\s*opacity:\s*1;\s*\}/.test(cssHb) && !/\.hb-item\.unseen\s*\{[^}]*opacity:\s*0\.\d/.test(cssHb)
    && /width:\s*5px/.test(hbDot) && /border-radius:\s*50%/.test(hbDot)
    && /margin-left:\s*auto/.test(hbDot) && /background:\s*var\(--gold\)/.test(hbDot),
    'H5 未读条目不再变暗（opacity 1），改为右缘金点（::after 5px 圆点、推最右、--gold）');
  const hbLegTxt = (cssHb.match(/\.hb-group\.has-unseen::after\s*\{[^}]*content:\s*'([^']+)'/) || [])[1] || '';
  ok(hintM && hbLegTxt === hintM[1] && /margin-left:\s*auto/.test(cssHb.match(/\.hb-group\.has-unseen::after\s*\{([^}]*)\}/)[1]),
    `H5 组标题说明与画布同一句、同推到右端（CSS「${hbLegTxt}」== 画布 HB_UNSEEN_HINT）`);
  ok(/\.hb-item\[hidden\]\s*\{\s*display:\s*none;\s*\}/.test(cssHb)
    && /\.hb-group\[hidden\]\s*\{\s*display:\s*none;\s*\}/.test(cssHb),
    'flex 的 .hb-item 与改成 flex 的 .hb-group 各补 [hidden]→display:none（否则过滤只藏得住文字）');
  ok(/const groupUnseen = !!g\.seenFlag && Object\.keys\(g\.src \|\| \{\}\)\.some\(\(key\) => !Tips\.seen\(key\)\);/.test(mjHb)
    && /class="hb-group\$\{groupUnseen \? ' has-unseen' : ''\}"/.test(mjHb),
    'main.js 按与每条 unseen 同一判据给组标题挂 has-unseen（全读过不挂，不出悬空说明）');
  // 2026-12-16 05:0x（加练 游戏性 焦点A）：关键字过滤一条不中时，整块空掉、面板骤缩、屏上一句交代都没有
  // （像坏了）。补空态一句（报总条数 + 给下一步动作），与榜面板 `.bd-empty` 同一条规矩。
  const cssE = readSrc('css/style.css');
  ok(mjHb.indexOf('<div class="hb-empty" hidden>没有匹配的台词（共 ${hbTotal} 条）· 换个词，或清空过滤框</div>') >= 0
    && (mjHb.match(/hbTotal\+\+;/g) || []).length === 2,
    '重看簿空态一句：报出总条数 + 下一步动作（换个词 / 清空过滤框），总数由两处条目循环现数（不另写第二份数法）');
  ok(/const emp = list\.querySelector\('\.hb-empty'\);\s*\n\s*if \(emp\) emp\.hidden = !\(kw && hits === 0\);/.test(mjHb)
    && /if \(hit\) \{ hits\+\+; if \(lastGroup\) lastGroup\.hidden = false; \}/.test(mjHb),
    '过滤 0 命中才放空态（有关键字且一条没中；清空关键字立即收起、有命中不挂）');
  ok(/\.hb-empty\s*\{[^}]*text-align:\s*center/.test(cssE)
    && /\.hb-empty\[hidden\]\s*\{\s*display:\s*none;\s*\}/.test(cssE),
    '空态样式居中 + 明写 [hidden]→display:none（防将来被 flex 盖掉）');
}

// 2026-12-16 00:0x（加练 美术 焦点C）：章末回响屏三张锁环卡的进场。
// H5 的 `.echo-ring` 是 `ringIn 0.42s ease-out backwards`，三张错峰 0.09s / 0.18s、自下 14px 上浮；
// 画布 20:2x 自绘时整屏一帧硬切 ⇒ 补同样的错峰淡入 + 上浮（几何/热区仍是最终落点）。
{
  const me = readSrc('wechat/wxgame/src/main-entry.js');
  const css = readSrc('css/style.css');
  // 两端同一组数（H5 那份是设计源，画布常量照着它：改一头闸门先红）
  ok(/\.echo-ring \{[\s\S]{0,400}animation: ringIn 0\.42s ease-out backwards;/.test(css)
    && /\.echo-ring:nth-child\(2\) \{ animation-delay: 0\.09s; \}/.test(css)
    && /\.echo-ring:nth-child\(3\) \{ animation-delay: 0\.18s; \}/.test(css)
    && /@keyframes ringIn \{ from \{ opacity: 0; transform: translateY\(14px\) scale\(0\.96\); \}/.test(css),
    'H5 回响屏锁环卡动画仍是设计源（0.42s / 0.09s / 14px）——改了它画布常量要跟着改');
  ok(/const ECHO_RING_IN_MS = 420, ECHO_RING_STAG = 90, ECHO_RING_DY = 14;/.test(me),
    '画布端三个入场常量与 H5 同一档（420ms / 错峰 90ms / 上浮 14px）');
  ok(/const echoSig = cards\.map\(\(r\) => r\.id\)\.join\(','\) \+ '\|' \+ \(closable \? 1 : 0\) \+ '\|' \+ kicker;/.test(me)
    && /if \(echoSig !== _echoIn\.sig\) \{ _echoIn\.sig = echoSig; _echoIn\.at = nowE; \}/.test(me)
    && /const cur = currentOverlay\(\);\n\s*\/\/ 不在回响屏上就把进场计时清掉[^\n]*\n\s*if \(cur !== 'echoOverlay'\) _echoIn\.sig = '';/.test(me),
    '进场计时：同批重绘沿用 / 换一批卡按 sig 重置 / 离屏清掉（再开同一批也重新错峰）');
  const pe = (me.match(/function paintEchoSelf\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(/const kRing = Math\.max\(0, Math\.min\(1, \(nowE - _echoIn\.at - i \* ECHO_RING_STAG\) \/ ECHO_RING_IN_MS\)\);/.test(pe)
    && /const eRing = 1 - Math\.pow\(1 - kRing, 3\);/.test(pe)
    && /ringAnim\.push\(Number\(eRing\.toFixed\(4\)\)\);/.test(pe),
    '逐卡按「错峰 i×90ms → 420ms ease-out 三次方」算进度并记进 ringAnim');
  ok(/ctx\.save\(\);\n\s*ctx\.globalAlpha = eRing;\n\s*ctx\.translate\(0, \(1 - eRing\) \* ECHO_RING_DY\);/.test(pe)
    && /for \(const ln of r\.descLines\) \{ ctx\.fillText\(ln, mx, cy \+ 11\); cy \+= 15; \}\n\s*ctx\.restore\(\);/.test(pe),
    '位移/透明度只包在绘制里（save→alpha+translate→restore；文字循环结束就 restore）');
  ok(/_ovHitboxes\.push\(\{ id: ECHO_RING_ID, ringId: r\.id, x, y: top, w: colW, h: cardH, label: r\.name \}\);/.test(pe)
    && /x, y: top, w: colW, h: cardH,/.test(pe)
    && /cardsN: n, ringAnim,/.test(pe)
    && /globalThis\.__TM_ECHO__ = \(\) => \(_echoFrame \? JSON\.parse\(JSON\.stringify\(_echoFrame\)\) : null\);/.test(me),
    '热区/探针的 x/y 仍是落点（不带 dy），本帧进度 ringAnim 随 __TM_ECHO__ 导出');
}

// 商店让价那一簇（「名 旧 → 新」）不许被折行拆开（2026-12-13 04:1x 焦点B 实拍）：
// 430 宽时「红钥匙 79 → 49」在「→」后断行，末行只剩「49」——这行唯一要看清的数字成了孤字。
// 两条：①那一簇在 main.js 里被一个 nowrap 的 span 包住；②style.css 真有这条规则（只写一侧＝没修）。
{
  const rfs4 = require('fs');
  const pth4 = require('path');
  const mainSrc = rfs4.readFileSync(pth4.join(__dirname, '..', 'js', 'main.js'), 'utf8');
  const cssSrc4 = rfs4.readFileSync(pth4.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const wrapM = mainSrc.match(/'<span class="nb"><b>'|`<span class="nb"><b>/);
  ok(!!wrapM && /class="nb"><b>\$\{m\.deal\.name\}<\/b> <s>\$\{m\.deal\.was\}<\/s> → <b>\$\{m\.deal\.now\}/.test(mainSrc),
    '让价那一簇被「不可断行」的 span 包住（名 / 旧价 / 箭头 / 新价 一个整体）');
  ok(/\.shop-deal\s+\.nb\s*\{[^}]*white-space:\s*nowrap/.test(cssSrc4),
    'css 里真有 .shop-deal .nb 的 nowrap（只改 JS 一侧等于没修）');
}

// 动效契约（2026-11-25 加练 美术 焦点C）：21 个浮层与图鉴详情条都有进场，只有结算页两块是硬切。
// 浏览器侧的 motion-check 逐元素量；这里补一条**不依赖 Chrome** 的源码契约，
// 顺带把「循环动效必须被 prefers-reduced-motion 豁免」也静态钉住（那条探针要开浏览器，静态这条永远跑）。
{
  const cssSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const nc = stripComments(cssSrc);
  const r1 = nc.match(/\.end-brief\.open \.brief-extra\s*\{([^}]*)\}/);
  ok(!!r1, 'css 里找得到 .end-brief.open .brief-extra 规则');
  ok(!!r1 && /animation:\s*fadeIn/.test(r1[1]),
    `结算摘要展开有进场（此前是一帧蹦出来的胶囊）：${r1 ? r1[1].trim() : '—'}`);
  const r2 = nc.match(/#endOverlay\.death-mode #endMemory\.open\s*\{([^}]*)\}/);
  ok(!!r2, 'css 里找得到死亡页 #endMemory.open 规则');
  ok(!!r2 && /animation:\s*fadeIn/.test(r2[1]),
    `塔的记忆展开有进场（一整块要读的履历硬切）：${r2 ? r2[1].trim() : '—'}`);
  // 两块都只做透明度、不做位移：它们紧贴上一行文字，translateY 会让两行字短暂叠在一起
  const noShift = (s) => !/animation:\s*popIn/.test(s || '');
  ok(noShift(r1 && r1[1]) && noShift(r2 && r2[1]), '两块只用 fadeIn（位移会压到上一行字）');

  // 静态版 reduced-motion 覆盖：所有带 infinite 的 animation 选择器，都必须出现在某条
  // `@media (prefers-reduced-motion: reduce)` 的 `animation: none` 里。
  const mediaBlocks = [];
  {
    const re = /@media[^{]*prefers-reduced-motion[^{]*\{/g;
    let m;
    while ((m = re.exec(nc))) {
      let i = m.index + m[0].length, depth = 1, start = i;
      while (i < nc.length && depth > 0) {
        if (nc[i] === '{') depth++;
        else if (nc[i] === '}') depth--;
        i++;
      }
      mediaBlocks.push(nc.slice(start, i - 1));
    }
  }
  const silenced = new Set();
  for (const b of mediaBlocks) {
    for (const mm of b.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/animation[^;]*none/.test(mm[2])) {
        mm[1].split(',').forEach((s) => silenced.add(s.trim().replace(/\s+/g, ' ')));
      }
    }
  }
  ok(mediaBlocks.length >= 3 && silenced.size >= 15,
    `读到 ${mediaBlocks.length} 条 reduced-motion 块 / ${silenced.size} 个选择器（读不到下面那条就是假绿）`);
  const uncovered = [];
  let infCount = 0;
  for (const mm of nc.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = mm[2];
    if (!/^[^@]*$/.test(mm[1]) || !/animation[^;]*infinite/.test(body)) continue;
    infCount++;
    for (const s of mm[1].split(',')) {
      const k = s.trim().replace(/\s+/g, ' ');
      if (!k || k[0] === '0' || k[0] === '1') continue;   // 跳过 @keyframes 里的 0%/100% 分帧
      if (!silenced.has(k)) uncovered.push(k);
    }
  }
  ok(infCount >= 18, `静态扫到 ${infCount} 条循环动效（少于 18 条说明扫漏了）`);
  ok(uncovered.length === 0,
    `每条循环动效都被 reduced-motion 关掉（漏：${uncovered.join(', ') || '无'}）`);

  // 关键帧孤儿：@keyframes 定义了一堆没人用 = 死代码，也可能是「本来想做动效、忘了挂」。
  const kfNames = Array.from(nc.matchAll(/@keyframes\s+([\w-]+)/g)).map((m) => m[1]);
  const used = new Set();
  for (const mm of nc.matchAll(/animation(?:-name)?\s*:\s*([^;}]+)/g)) {
    for (const tok of mm[1].split(/[,\s]+/)) {
      if (/^[A-Za-z_][\w-]*$/.test(tok)) used.add(tok);
    }
  }
  const orphan = kfNames.filter((n) => !used.has(n));
  ok(kfNames.length >= 39, `读到 ${kfNames.length} 个 @keyframes（读不到下面那条就是假绿）`);
  ok(orphan.length === 0, `没有孤儿关键帧（未引用：${orphan.join(', ') || '无'}）`);

  // 展开块登记：CSS 里每出现一条新的「.show/.on/.open + display」规则，必须在名单里登记，
  // 否则就是一条绕过上面进场面体检的新硬切（浏览器探针 motion-check 只认名单里的那几块）。
  // 对白背景层在名单里但不在探针登记表里：它容器只管显隐，内容动效挂在子 svg 上（下一条守着）。
  const ALLOW = [
    '.overlay.show',
    '.dlg-scene.on',
    '#endOverlay.death-mode #endMemory.open',
    '.end-brief.open .brief-extra',
    '.col-detail.show',
    // 2026-12-11「中断行径」按钮（连续寻路的唯一出口）：display 切换 + walkStopIn 进场，
    // 与 .overlay.show 同型（不是硬切），登记在此而不是让名单替它开例外。
    '#walkStop.show',
  ];
  const toggle = [];
  for (const mm of nc.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/^[^@]*$/.test(mm[1]) && /(^|;)\s*display\s*:/.test(';' + mm[2]) && /\.(show|on|open)\b/.test(mm[1])) {
      toggle.push(mm[1].trim().replace(/\s+/g, ' '));
    }
  }
  const unreg = toggle.filter((s) => ALLOW.indexOf(s) < 0);
  ok(toggle.length >= 5, `读到 ${toggle.length} 条展开/显示的切换规则（少于 5 条说明扫漏了）`);
  ok(unreg.length === 0, `展开块都已登记（未登记：${unreg.join(' | ') || '无'}）`);
  // 对白背景层的进场在子 svg 上，容器本身只切 display —— 这条别让谁顺手删了
  ok(/\.dlg-scene[^{}]*\{[^{}]*animation:\s*sceneIn/.test(nc),
    '对白背景层的内容动效（.dlg-scene svg → sceneIn）还在');

  // 对白换景的「暗量 + 时长」契约（2026-12-01 11:59 加练美术焦点C）。
  // 病根：句级取景表 37 块里 20 块有换景（15 块是 A→B→A 乒乓，bossHeng 7 句换 4 次），
  // 而 paint() 换景是「旧层瞬删 + 新层重挂 on」⇒ 新层从 sceneIn 的 from 淡回。from .35 /
  // 0.9s 时，玩家每点一句整屏先暗到三成再亮，和刚修好的「立绘每句闪一下」同型，只是发生在
  // 背景层。收法：from .35→.55、CG 层 0.9s→--scene-in(.62s)。这条钉三件事：
  //   ① 暗量不许压回 .5 以下（.5 以下读作闪屏，这是判据不是审美）
  //   ② 时长只认变量——手写秒数会在下一次调参时和变量各走各的（本项目「抄一份就漂」的老账）
  //   ③ 手写秒只许剩序章那一条 1.1s（四幕一屏，慢是对的）
  {
    const cssFull = require('fs').readFileSync(require('path').join(__dirname, '..', 'css', 'style.css'), 'utf8');
    const kf = /@keyframes\s+sceneIn\s*\{\s*from\s*\{\s*opacity:\s*([\d.]+)/.exec(cssFull);
    ok(!!kf, 'sceneIn 关键帧仍写着 from 的起手透明度（读不到 = 被改写或删了）');
    const fromO = kf ? Number(kf[1]) : 0;
    ok(fromO >= 0.5, `换景起手透明度 ≥ 0.5（实测 ${fromO}；再压下去换景会读成闪屏）`);
    const v = /--scene-in:\s*([\d.]+)s/.exec(cssFull);
    ok(!!v && Number(v[1]) <= 0.7, `换景时长变量 --scene-in ≤ 0.7s（实测 ${v ? v[1] + 's' : '缺'}；0.9s 在一屏一句的节奏里读作卡顿）`);
    const hard = [...cssFull.matchAll(/animation:\s*sceneIn\s+([\d.]+)s/g)].map((m) => m[1]);
    ok(hard.length === 1 && hard[0] === '1.1', `手写秒数的 sceneIn 只许剩序章那条 1.1s（实测：${hard.join(' / ') || '无'}）`);
    ok((cssFull.match(/sceneIn\s+var\(--scene-in\)/g) || []).length === 3,
      `CG 层三处（默认 / 减弱动效 / fx-low）都走 --scene-in（实测 ${(cssFull.match(/sceneIn\s+var\(--scene-in\)/g) || []).length} 处）`);
  }

  // 探针登记表的「场景 + 选择器」必须是真的一对（2026-11-29 08:2x 加练美术焦点C）。
  // 病根：`.col-detail` 登记在 scene:'codex' 上，而 codex 场景开的是 `#codexOverlay`（怪物图鉴），
  // 收藏图鉴那条详情条属于 `#collectionOverlay`（scene:'collection'）——探针量的是一个躺在
  // **没开的浮层里的空容器**，靠 `.col-detail.show` 自己的 popIn 侥幸判绿。
  // 「量错屏」的绿比红更坏：它让「这块有进场」这句话失去意义。故把这一对钉成静态契约。
  {
    const fs2 = require('fs');
    const path2 = require('path');
    const mcSrc = fs2.readFileSync(path2.join(__dirname, 'motion-check.html'), 'utf8');
    const shotSrc = fs2.readFileSync(path2.join(__dirname, 'shot.html'), 'utf8');
    const htmlSrc = fs2.readFileSync(path2.join(__dirname, '..', 'index.html'), 'utf8');
    const rows = [...mcSrc.matchAll(/\{\s*scene:\s*'([^']+)',\s*sel:\s*'([^']+)'/g)]
      .map((m) => ({ scene: m[1], sel: m[2] }));
    ok(rows.length >= 4, `读到 ${rows.length} 条展开块登记（少于 4 条说明扫漏了）`);
    const badScene = rows.filter((r) => shotSrc.indexOf(`scene === '${r.scene}'`) < 0).map((r) => r.scene);
    ok(badScene.length === 0, `登记表的场景在 shot.html 里都存在（不存在：${badScene.join(', ') || '无'}）`);
    const badSel = rows.filter((r) => htmlSrc.indexOf(r.sel.slice(1)) < 0).map((r) => `${r.sel}@${r.scene}`);
    ok(badSel.length === 0, `登记表的选择器在 index.html 里都存在（不存在：${badSel.join(', ') || '无'}）`);
  }
}

// ---------- 立誓屏档位色阶：每条誓约各有各的颜色，不许静默降级成基础灰 ----------
// 病根（2026-11-25 11:0x 发现）：main.js 里是 4 条 tag→类名映射，苦行 / 无名的 tag 不在表里，
// `|| ''` 把它们落到 .vc-tier 的基础灰 #9aa4b5 —— 而这两条恰好是唯一要余烬解锁、实测最难的两档。
{
  const cssVow = require('fs').readFileSync(require('path').join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const ids = Object.keys(GD.vows);
  ok(ids.length === 8, `誓约表读到 ${ids.length} 条（少于 8 条说明扫漏了）`);
  const noTier = ids.filter((k) => !GD.vows[k].tier);
  ok(noTier.length === 0, `每条誓约都自带档位类名（缺：${noTier.join(' / ') || '无'}）`);
  const tiers = ids.map((k) => GD.vows[k].tier);
  const noRule = [...new Set(tiers)].filter((t) => cssVow.indexOf('.vc-tier.' + t) < 0);
  ok(noRule.length === 0, `档位类名在 style.css 里真有规则（缺：${noRule.join(' / ') || '无'}）`);
  ok(new Set(tiers).size === tiers.length, '八条誓约的档位色互不重复（两条同色等于把难度说成一样）');
  ok(mainSrc.replace(/\/\/[^\n]*/g, '').indexOf("'轻羽': 't-easy'") < 0,
    'main.js 里不许再有写死的 tag→类名映射（改回去就红）');
}

// ---------- 立誓屏：三路的难度百分比与 dmgMul 同源 + 灰卡/全解锁两句交代 ----------
// 2026-11-26 三路定稿：难度只由一个数控制（vows[].dmgMul＝怪物伤害乘区），描述里那个百分比
// 是玩家唯一能读到的「这条路难多少」——两处各写一遍，改一边就会静默说谎。
{
  const paths = Object.keys(GD.vows).filter((k) => k === 'none' || GD.vows[k].path);
  ok(paths.length === 3, `开局三路读到 ${paths.length} 条（不是 3 条说明表被改了）`);
  const badPct = paths.filter((k) => {
    const v = GD.vows[k];
    if (!v.dmgMul) return false;   // 不立誓没有乘区
    return v.desc.indexOf(`+${Math.round((v.dmgMul - 1) * 100)}%`) < 0;
  });
  ok(badPct.length === 0,
    `三路描述的百分比与 dmgMul 同源（对不上：${badPct.map((k) => k + ' dmgMul=' + GD.vows[k].dmgMul + ' desc=' + GD.vows[k].desc).join(' / ') || '无'}）`);
  // 首局就摆 5 张灰卡：提示行若只说「点一张开始」，点在灰卡上得到的是「余烬不够」——
  // 说法与行为对不上（自审第⑦条）。灰卡必须在提示里被交代一次，且不另开教学弹窗。
  // 2026-12-03 减负：灰卡只在首局出现，这半句也只在首局出现（第二局起灰的只剩买不起的，
  // 由价目颜色自己说）。所以断言改成「首局那句分支里点了灰」。
  // 断言必须限定在 openVow 函数体内：全库还有别的 hint.textContent（图鉴集齐那句），
  // 只搜文案会读到别人的提示——第一版就这么假绿了一轮。
  const vowHint = (/function openVow\([\s\S]{0,700}?hint\.textContent\s*=\s*([^;]*);/.exec(mainSrc) || [])[1] || '';
  ok(vowHint.indexOf('灰色的') >= 0, `立誓页首局的提示行交代灰卡（现文：${vowHint || '读不到'}）`);
  // 五条助力全买下后，「用 ✦ 解锁」就是过期说法（空态要交代）：标题必须随解锁进度换词，
  // 且「全解锁」的判据是 pool.length，不是写死的 5（加第六条助力时这条不许变成快照）。
  ok(mainSrc.indexOf("'已全解锁'") > 0 && /owned === pool\.length/.test(mainSrc),
    '分节标题随解锁进度换词（全解锁后不再写「用 ✦ 解锁」）');
}

// ---------- 立誓屏：买下与开局不许落在同一次连击里 ----------
// 2026-11-26 22:0x 自检（逻辑六问 · 连点重复结算）：买下那一下 renderVowPanel 换掉整块 innerHTML，
// 于是连击的第二下点中的是**新**节点——它已经解锁，chooseVow 直接 startGame。一次双击花掉 ✦ 并立刻
// 开局，正是「点一下买下、再点一下立誓」想防的误触。headless 复现：修前 runAfter=true（开局了），
// 修后 runAfter=false（只买下）；隔 800ms 故意再点一下仍能开局（VOW_BUY_HOLD 只盖同一手势）。
// 这条按源码顺序钉：守卫必须**在 startGame 之前**、时间戳必须在买下成功那一支里落。
{
  const body = (/function chooseVow\(id\) \{([\s\S]*?)\n  \}/.exec(mainSrc) || [])[1] || '';
  const holdDef = /const VOW_BUY_HOLD = (\d+);/.exec(mainSrc);
  const holdMs = holdDef ? Number(holdDef[1]) : 0;
  ok(holdMs > 0 && holdMs <= 600, `立誓连击守卫有一个 ≤600ms 的窗口（读到 ${holdMs || '无'}）`);
  ok(/vowBoughtAt = Date\.now\(\);/.test(body), '买下成功那一支落时间戳（不是每一下都落）');
  const guardAt = body.indexOf('Date.now() - vowBoughtAt < VOW_BUY_HOLD');
  const startAt = body.indexOf('startGame(');
  ok(guardAt > 0 && startAt > guardAt, '连击守卫排在 startGame 之前（否则吞晚了等于没吞）');
  ok(/Meta\.buy\(id, v\.ember\)/.test(body), '买下仍走 Meta.buy（守卫不是把买下这条路一起关掉）');
}


// 漏同步到 publish/ 的后果是线上静默回落到矢量图，没有任何报错——所以按文件系统量，不按注释量。
{
  const fs2 = require('fs');
  const path2 = require('path');
  const bdSrc = fs2.readFileSync(path2.join(__dirname, '..', 'js', 'backdrops.js'), 'utf8');
  const cg = [...new Set((bdSrc.match(/assets\/cg\/[a-z0-9-]+\.webp/g) || []))];
  ok(cg.length >= 18, `backdrops.js 里读到 ${cg.length} 张 CG（少于 18 张说明表被拆了）`);
  const missSrc = cg.filter((p) => !fs2.existsSync(path2.join(__dirname, '..', p)));
  ok(missSrc.length === 0, `CG 源文件都在 assets/（缺：${missSrc.join(' / ') || '无'}）`);
  const missPub = cg.filter((p) => !fs2.existsSync(path2.join(__dirname, '..', 'publish', p)));
  ok(missPub.length === 0, `CG 都已同步到 publish/（缺：${missPub.join(' / ') || '无'}——漏同步线上会静默回落矢量）`);
  // 窗口 400（原 200）：2026-12-01 预热前加了「慢网/省流量不预热」的闸，函数头到 Object.keys 拉开了；
  // 这条要钉的是「遍历 IMG 本身」，不是字符距离，所以放宽窗口而不是把闸挪走。
  ok(/function preload\(\)[\s\S]{0,400}Object\.keys\(IMG\)/.test(bdSrc), '预热遍历的是 IMG 表本身（不是另抄一份名单）');
  ok(/addEventListener\('load', kick, \{ once: true \}\)/.test(bdSrc) && /preload,/.test(bdSrc),
    '预热挂在 load 后且只挂一次（不预热＝每幕第一次出现先露矢量再啪地换图）');
}

// ---------- publish 镜像的孤儿（2026-11-26 22:5x 自动轮）----------
// 上面那组只量「表 → 源目录 → 镜像」这条**正向**链：表里有的，三处都得有。反过来不成立——
// 镜像里比仓库多出来的文件不落在任何集合里，谁也看不见。实测 publish/assets 多 5 个死文件
// （297KB：2 张 FLUX 调试残留 + 3 张立绘换 id 之后的孤儿），全都在 git 里，跟着包体一起发上线。
// 部署目录是仓库根，所以「镜像干净」不是洁癖，是包体预算的一部分。这里改成双向闭合。
{
  const fs5 = require('fs');
  const path5 = require('path');
  const root = path5.join(__dirname, '..');
  const walk = (dir, base) => fs5.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path5.join(dir, e.name);
    return e.isDirectory() ? walk(p, base) : [path5.relative(base, p).split(path5.sep).join('/')];
  });
  const pubFiles = walk(path5.join(root, 'publish', 'assets'), path5.join(root, 'publish', 'assets'));
  const srcFiles = new Set(walk(path5.join(root, 'assets'), path5.join(root, 'assets')));
  const orphans = pubFiles.filter((p) => !srcFiles.has(p));
  ok(orphans.length === 0,
    `publish/assets 无孤儿（仓库里不存在却会发上线的：${orphans.join(' / ') || '无'}）`);
}

// ---------- 句级取景表（2026-11-26）----------
// 用户报障「对话和背景板不相称」：段级映射让「帕子飘下海崖」配着塔顶的图。
// 修法是 LINE_SCENE（每段逐句配景）。这张表最大的风险是**改剧本后错位**——
// 少写一行，第 3 句就会拿到第 4 句的画，而且不会报错。所以这里按行数硬对。
{
  const fs4 = require('fs');
  const path4 = require('path');
  const win = global.window || (global.window = {});
  require(path4.join(__dirname, '..', 'js', 'story.js'));
  require(path4.join(__dirname, '..', 'js', 'backdrops.js'));
  const S4 = win.STORY;
  const B4 = win.Backdrops;
  const L4 = B4.LINE_SCENE || {};
  const keys4 = Object.keys(L4);
  ok(keys4.length >= 30, `句级取景表覆盖 ${keys4.length} 段（少于 30 段说明表被拆了）`);
  // 2026-12-03：`core` 播的时候 main.js 会在末尾 concat 一句现算的 coreRingLine（View），
  // 实际播出行数 = S.core.length + 1。断言按**实际播出行数**对——原来 S.core 是 3 句、播出 4 句，
  // 而表只有 3 行，最后一句一直错位（都是 core 景所以肉眼看不出）。
  const PLAY_EXTRA = { core: 1 };
  const wrong = keys4.filter((k) => !Array.isArray(S4[k]) || S4[k].length + (PLAY_EXTRA[k] || 0) !== L4[k].length);
  ok(wrong.length === 0, `句级表长度与剧本逐段一致（错位：${wrong.map((k) => k + ' ' + ((S4[k] || []).length + (PLAY_EXTRA[k] || 0)) + '/' + L4[k].length).join(', ') || '无'}）`);
  const badScene = [];
  keys4.forEach((k) => {
    L4[k].forEach((sc, i) => { if (sc && !B4.has(sc)) badScene.push(k + '#' + i + '→' + sc); });
  });
  ok(badScene.length === 0, `句级表引用的场景都有图（缺：${badScene.join(', ') || '无'}）`);
  // 逐句配景必须真的生效：同段不同句要能取到不同场景（回退到段级就说明 pick 没读 idx）
  const p1 = B4.pick({ key: 'princessPlain', floor: 11, idx: 3 });
  const p2 = B4.pick({ key: 'princessPlain', floor: 11, idx: 0 });
  ok(p1 === 'window' && p2 === 'roof', `pick 按行号取景（实测 ${p2} / ${p1}）`);
}

// ---------- 塔心石抉择卡：代价要写在卡上（2026-11-27 07:4x 加练·叙事）----------
// 这一屏是情感高点，也是全作唯一「纯叙事」的二选一（锁芯之后已无战可打）。
// 三处会被文案改坏的坑：①「带走」只写 `+300 生命上限`、不交代拿走了什么；
// ②「放下」写「什么都不带走」，下一行又说「+3 余烬」——同一张卡自己打自己；
// ③把 `+3 余烬` 写成「通关余烬」——`emberModel` 里 heart==='left' 在胜/败两条出口都算，
//   没有「通关」这个条件，写了就是给玩家一个不存在的门槛（04:0x 折戟余烬统一后的口径）。
{
  const iTake = htmlSrc.indexOf('id="heartTake"');
  const iLeave = htmlSrc.indexOf('id="heartLeave"');
  const iChoice = htmlSrc.indexOf('id="heartOverlay"');
  ok(iChoice > 0 && iTake > iChoice && iLeave > iTake, '塔心石两张抉择卡都在页面上（顺序 心跳石→带走/放下）');
  const takeCard = iTake < 0 ? '' : htmlSrc.slice(iTake, iLeave);
  const leaveCard = iLeave < 0 ? '' : htmlSrc.slice(iLeave, htmlSrc.indexOf('</div>', iLeave));
  ok(/心跳/.test(takeCard) && /没有/.test(takeCard), '「带走」卡交代拿走了什么（塔里从此没有心跳）');
  ok(leaveCard.indexOf('什么都不带走') < 0, '「放下」卡不再写「什么都不带走」（与下一行 +3 余烬自相矛盾）');
  ok(takeCard.indexOf('通关余烬') < 0 && leaveCard.indexOf('通关余烬') < 0, '两张卡都不写「通关余烬」（余烬不看胜负）');
  // 立誓页那句说明（2026-11-29 加练·叙事）：原先写的是系统口吻的规则（「选一条路进塔：越难走…」），
  // 而「誓」是全作母题——守誓之盾「立过的誓，我守到了」、七道誓文环「只有你立过的那一道是清楚的」、
  // 八条誓约的结算回声，三处都在回收，**根**（谁在问你要这条誓）却一直没人说。
  // 改成门楣上的刻字：说话人＝塔门（与第 1 层「碑文」同一个声音），零新增元素、句子长度不变。
  const descHtml = (htmlSrc.match(/class="vow-desc">([^<]*)</) || [])[1] || '';
  ok(/门楣/.test(descHtml) && /誓/.test(descHtml) && /认得你/.test(descHtml),
    `立誓页说明是门楣刻字（现有「${descHtml}」）`);
  // 单一来源：这句只许 index.html 写一份。main.js 也写一份时，改一处就会出现「开屏一句、开面板另一句」，
  // 而且两处都「有字」，任何按「非空」判绿的闸门都看不出来。
  ok(mainSrc.indexOf('.vow-desc') < 0, '立誓页说明只有 index.html 一份（main.js 不再覆盖那句）');
  // 机制不许跟着文案一起丢：誓约的 ✦ 只在走完（结算）时给，难度越高给得越多。
  // 2026-12-03 减负后「走完」从门楣挪进余烬注释（一句话同时说清「什么时候给 / 给多少」），
  // 判据跟着这句话搬到 note 上——它守的是机制在不在脸上，不是哪一行写。
  const noteHtml = (htmlSrc.match(/id="vowEmberNote"[^>]*>([^<]*)</) || [])[1] || '';
  ok(/越难/.test(noteHtml) && /越远/.test(noteHtml) && /走完/.test(noteHtml),
    `三条路的回报仍写在脸上（余烬注释「${noteHtml}」）`);
}

// ---------- CG 换图必须能击穿缓存（2026-11-25 叙事轮）----------
// 病根：build 指纹只算 html+css+js，换一张 assets/cg/*.webp 指纹一字不变 ⇒ 老玩家浏览器继续用旧图
// （结局那张 dawn 已经换过一次，改的人以为上线了，回来的人看到的还是旧海崖）。
// 修法：所有出图口子过 cgSrc（带 ?v=<ASSET_V>），publish 那份由 sync-publish 换成 assets/cg 的内容指纹。
{
  const fs3 = require('fs');
  const path3 = require('path');
  const crypto3 = require('crypto');
  const bd = fs3.readFileSync(path3.join(__dirname, '..', 'js', 'backdrops.js'), 'utf8');
  const noComment = bd.replace(/\/\/[^\n]*/g, '');
  ok(/const ASSET_V = '[^']*';/.test(bd) && /const cgSrc = \(k\) => \{[^}]*'\?v=' \+ ASSET_V/.test(noComment),
    'CG 的 URL 带资产指纹（cgSrc 拼 ?v=ASSET_V）');
  // 出图口子：序章 imgTag / 上屏 layer / 对外 cgUrl（量图工具读它）/ 唯一的加载点 ensure。
  // 2026-11-29 起 preload / prefetch / 「压暗等图」三处共用 ensure——它是全库唯一把
  // cgSrc 的结果塞进 Image.src 的地方，这一条改成守它，别再让每个调用方各拼一次 URL。
  const sites = [
    // 2026-12-04：imgTag 现在先垫一层通用兜底（return UNDER + ...），断言只看这张图怎么拼，
    // 不绑 return 的写法——否则给兜底层加个前缀就假红。
    [/<div class="bd-shot" style="background-image:url\(\$\{src\}\)"><\/div>/, 'imgTag'],
    [/const src = cgSrc\(key\);/, 'layer'],
    [/function ensure\(key\) \{\s*const src = cgSrc\(key\);/, 'ensure'],
    [/im\.src = src;/, 'ensure 发请求'],
    [/cgUrl: cgSrc,/, 'cgUrl 导出'],
  ];
  const missed = sites.filter(([re]) => !re.test(noComment)).map(([, n]) => n);
  ok(missed.length === 0, `出图口子都过 cgSrc（漏：${missed.join(' / ') || '无'}）`);
  // 反例护栏：不许再出现「直接把 IMG[...] 拼进 URL / 塞进 Image.src」的裸用法
  ok(!/url\(\$\{IMG\[/.test(noComment) && !/\.src = IMG\[/.test(noComment),
    '没有裸拼 IMG[...] 的 URL（那样换图不会换地址，缓存永远不击穿）');
  // 真实效果：**线上服务的是仓库根那份**（部署目录＝根），所以源码的 ASSET_V 必须等于此刻
  // assets/cg 的内容指纹；publish 那份同步跟。改了图却忘了 sync，这两条会红，比任何注释都可靠
  const cgDir = path3.join(__dirname, '..', 'assets', 'cg');
  const cgFiles = fs3.readdirSync(cgDir).filter((f) => /\.(webp|png|jpg)$/.test(f)).sort();
  const ah = crypto3.createHash('md5');
  cgFiles.forEach((f) => { ah.update(f); ah.update(fs3.readFileSync(path3.join(cgDir, f))); });
  const want = ah.digest('hex').slice(0, 8);
  const gotSrc = (bd.match(/const ASSET_V = '([^']*)';/) || [])[1];
  ok(gotSrc === want, `源码的资产指纹与 assets/cg 现内容一致（${gotSrc} / 应为 ${want}——换图后没跑 sync-publish）`);
  const pubBd = fs3.readFileSync(path3.join(__dirname, '..', 'publish', 'js', 'backdrops.js'), 'utf8');
  const got = (pubBd.match(/const ASSET_V = '([^']*)';/) || [])[1];
  ok(got === want, `publish 的资产指纹与 assets/cg 现内容一致（${got} / 应为 ${want}）`);
  const pubAt = fs3.readFileSync(path3.join(__dirname, '..', 'tools', 'sync-publish.js'), 'utf8');
  ok(/asset version injection failed/.test(pubAt) && /assets', 'cg'/.test(pubAt),
    'sync-publish 负责把资产指纹写进 publish（注入失败要抛错，不许静默发旧图）');
}

// ---------- 素材接线闭合（2026-11-26 12:5x 自动轮·加练叙事收尾的「一笔活」）----------
// 病根：换图 / 换立绘永远是「改一张表 + 拷一个文件」两件事，任一半漏做都**静默降级**，
// 而静默降级的现场看起来「没什么不对」——这正是它能在树上活很久的原因：
//   · 表里有键、盘上没文件 → 每屏吃一次 404 再回落矢量（`onerror` 吞掉，只有换图的人以为换好了）；
//   · 盘上有文件、表里没键 → 新图永远不上场（11-26 那批 moyao/zhongyao/beimo 就是这么成孤儿的）；
//   · 场景键既不在 SCENES 又不在 IMG → `layer()` 垫一块 #070a10，整屏纯黑（10:3x 在 town/forge/window 上实测）。
// 三条都是「改的人不会看画面」才漏的，所以必须由闸门咬住，不靠记性。
{
  const fs5 = require('fs');
  const path5 = require('path');
  const root = path5.join(__dirname, '..');
  const bd = fs5.readFileSync(path5.join(root, 'js', 'backdrops.js'), 'utf8');
  const pt = fs5.readFileSync(path5.join(root, 'js', 'portraits.js'), 'utf8');

  // ① CG 表 ↔ assets/cg 双向闭合
  const imgBlock = (bd.match(/const IMG = \{([\s\S]*?)\n  \};/) || [])[1] || '';
  const imgPairs = [...imgBlock.matchAll(/(\w+):\s*'assets\/cg\/([\w-]+\.webp)'/g)];
  const cgOnDisk = fs5.readdirSync(path5.join(root, 'assets', 'cg')).filter((f) => /\.webp$/.test(f));
  const imgFiles = imgPairs.map((m) => m[2]);
  const missCg = imgFiles.filter((f) => !cgOnDisk.includes(f));
  ok(imgPairs.length >= 20 && missCg.length === 0,
    `IMG 表里每张 CG 都在盘上（${imgPairs.length} 键，缺：${missCg.join('/') || '无'}）`);
  const orphanCg = cgOnDisk.filter((f) => !imgFiles.includes(f));
  ok(orphanCg.length === 0, `assets/cg 里没有上不了场的孤儿图（${orphanCg.join('/') || '无'}）`);

  // ② 立绘表 ↔ assets/portraits 双向闭合（按中文名取 id，两表同键不同名，别按 KEY 反查）
  const ptBlock = (pt.match(/const IMG = \{([\s\S]*?)\};/) || [])[1] || '';
  const ptIds = [...ptBlock.matchAll(/([\u4e00-\u9fa5]+):\s*'([\w-]+)'/g)].map((m) => m[2]);
  const ptOnDisk = fs5.readdirSync(path5.join(root, 'assets', 'portraits')).filter((f) => /\.webp$/.test(f));
  const missPt = ptIds.filter((id) => !ptOnDisk.includes(id + '.webp'));
  ok(ptIds.length >= 9 && missPt.length === 0,
    `立绘表里每个人物都有图（${ptIds.length} 键，缺：${missPt.join('/') || '无'}——缺了会静默回落剪影）`);
  const orphanPt = ptOnDisk.map((f) => f.replace(/\.webp$/, '')).filter((id) => !ptIds.includes(id));
  ok(orphanPt.length === 0, `assets/portraits 里没有成孤儿的图（${orphanPt.join('/') || '无'}）`);

  // ③ 每个上屏的场景键都必须至少有一个底（矢量 SCENES 或 CG IMG），否则整屏纯黑
  const vecBlock = (bd.match(/const SCENES = \{([\s\S]*?)\};/) || [])[1] || '';
  const vecKeys = vecBlock.split(',').map((s) => s.trim()).filter(Boolean);
  // 取景表的整段（FLOOR_SCENE 起到 IMG 声明前）：这区间里的引号串只有场景键
  const i0 = bd.indexOf('const FLOOR_SCENE');
  const i1 = bd.indexOf('const IMG = {');
  const sceneRegion = i0 >= 0 && i1 > i0 ? bd.slice(i0, i1) : '';
  ok(sceneRegion.length > 800, '取景表可解析（FLOOR_SCENE→IMG 区间）');
  const usedKeys = [...new Set([...sceneRegion.matchAll(/['"]([a-zA-Z][\w-]{0,14})['"]/g)].map((m) => m[1]))].sort();
  const noBed = usedKeys.filter((k) => !vecKeys.includes(k) && !imgPairs.some((m) => m[1] === k));
  ok(usedKeys.length >= 18 && noBed.length === 0,
    `每个场景键都有底（用了 ${usedKeys.length} 个，无底：${noBed.join('/') || '无'}——无底=整屏纯黑）`);
}

// ---------- 「上场的角色都有脸」契约（2026-11-30 加练美术焦点D）----------
// 病根同 CG 那一族，但更隐蔽：三枚齿（锈齿/灰齿/钟齿）有台词、有 midLines、有战前大立绘位，
// 而 `portraits.js KEY` 里没有它们的键 ⇒ `Portraits.render()` 返回 '' ⇒
// `.dlg-portrait:empty{display:none}` 让那一行对白**悄悄少一张脸**（前一行烛还有脸），
// 棋盘上 `BOSS_LIGHT[ch] || BOSS_LIGHT.Z` 又把三座塔的守门人都画成同一只红炎魔。
// 两条都不报错、不红任何闸门——只有逐行读数据表才发现，所以改成现算两边再比。
{
  const fs7 = require('fs');
  const path7 = require('path');
  const vm7 = require('vm');
  const root7 = path7.join(__dirname, '..');
  const pt7 = fs7.readFileSync(path7.join(root7, 'js', 'portraits.js'), 'utf8');
  const rd7 = fs7.readFileSync(path7.join(root7, 'js', 'render.js'), 'utf8');
  const st7 = fs7.readFileSync(path7.join(root7, 'js', 'story.js'), 'utf8');

  const keyBlock = (pt7.match(/const KEY = \{([\s\S]*?)\n  \};/) || [])[1] || '';
  const keyNames = [...keyBlock.matchAll(/([\u4e00-\u9fa5]+):/g)].map((m) => m[1]);

  // ① 剧情里说过的每一句话，说话人都要取得到一张脸。
  //    「手记」「碑文」是纸与石头（文本载体）本来就没有人，显式豁免；其余一律必须有键。
  const speakers = [...new Set([...st7
    .replace(/\/\*[\s\S]*?\*\//g, '')            // 文档注释里写了「行格式：['角色', '台词']」，那不是一句台词
    .replace(/^\s*\/\/.*$/gm, '')
    .matchAll(/\['([\u4e00-\u9fa5]{1,6})',\s*'/g)].map((m) => m[1]))];
  const NO_FACE = new Set(['手记', '碑文']);
  const faceless = speakers.filter((s) => !keyNames.includes(s) && !NO_FACE.has(s));
  ok(speakers.length >= 8 && faceless.length === 0,
    `剧情说话人都有立绘（${speakers.length} 位，没脸：${faceless.join('/') || '无'}）`);

  // ② 每只 Boss 在棋盘上都要有自己的一束光（否则全落到 `|| BOSS_LIGHT.Z` 的炎魔红）
  const ctx7 = { window: {} };
  vm7.createContext(ctx7);
  vm7.runInContext(fs7.readFileSync(path7.join(root7, 'js', 'data.js'), 'utf8'), ctx7);
  const D7 = ctx7.window.GAME_DATA;
  const lightBlock = (rd7.match(/const BOSS_LIGHT = \{([\s\S]*?)\n  \};/) || [])[1] || '';
  const litKeys = [...lightBlock.matchAll(/(?:^|\n)\s*'?(\w)'?:\s*\['/g)].map((m) => m[1]);
  const bossKeys = Object.keys(D7.monsters).filter((k) => D7.monsters[k].boss);
  const unlit = bossKeys.filter((k) => !litKeys.includes(k));
  ok(bossKeys.length >= 6 && unlit.length === 0,
    `每只 Boss 都有地图光色（${bossKeys.length} 只，落回炎魔红：${unlit.join('/') || '无'}）`);

  // ③ 光色两两不同——撞色等于没有 identity（三枚齿曾与炎魔同色）
  const colors7 = [...lightBlock.matchAll(/\['(#[0-9a-fA-F]{6})'/g)].map((m) => m[1].toLowerCase());
  ok(colors7.length === bossKeys.length && new Set(colors7).size === colors7.length,
    `BOSS_LIGHT 的 ${colors7.length} 个光色互不相同且与 Boss 数一致（${bossKeys.length}）`);

  // ④ 立绘几何不许越出 viewBox（2026-11-30 加练美术焦点A）
  //    病根是「新画的那只没在真机上被量过」：钟齿的摆锤 `<circle cy="1" r="3.4">` 顶到 y=-2.4，
  //    SVG 默认把越界部分裁掉 ⇒ 84px 对白槽里那颗球只剩一条横线，而它正是钟齿「唯一斜出顶部的直线」
  //    这个身份记号（三枚齿 32px 认人全靠它）。三只齿是新画的，四位锁匠都留了 6px 以上余量。
  //    只量 <circle>：它是立绘里唯一「顶端可解析」的形状（path 的 d 要真排版才知道边界，
  //    在 Node 里算不了；圆能直接 cy-r 判，且摆锤/齿轮/瞳点全是圆）。
  const bodyBlock = (pt7.match(/const BODY = \{([\s\S]*?)\n  \};/) || [])[1] || '';
  const circles7 = [...bodyBlock.matchAll(/<circle[^>]*>/g)].map((m) => m[0]);
  const num = (c, k) => { const m = new RegExp(k + '="(-?[0-9.]+)"').exec(c); return m ? +m[1] : null; };
  const out7 = circles7.filter((c) => {
    const cx = num(c, 'cx'), cy = num(c, 'cy'), r = num(c, 'r');
    if (cx == null || cy == null || r == null) return false;
    return cy - r < 1.5 || cy + r > 148.5 || cx - r < 1.5 || cx + r > 118.5;
  }).map((c) => `(${num(c, 'cx')},${num(c, 'cy')} r${num(c, 'r')})`);
  ok(circles7.length >= 30 && out7.length === 0,
    `立绘的圆都在 120×150 画布内（${circles7.length} 个，越界：${out7.join('/') || '无'}）`);

  // ⑤ 「读一行规则要多久」只许有一个数（2026-11-30：闸门自己漂了）
  //    main.js 用 TEACH_MS_PER_CHAR 补停留，trait-check 用 READ_MS_PER_CHAR 判够不够——
  //    两处各写一个数，改了一边另一边就成了假话（这次是闸门比实现严 100ms，代码没变、红绿翻面）。
  const mj7 = fs7.readFileSync(path7.join(root7, 'js', 'main.js'), 'utf8');
  const tr7 = fs7.readFileSync(path7.join(root7, 'tools', 'trait-check.html'), 'utf8');
  const teach7 = +(/(?:TEACH_MS_PER_CHAR|READ_MS_PER_CHAR)\s*=\s*(\d+)/.exec(mj7) || [])[1];
  const read7 = +(/(?:TEACH_MS_PER_CHAR|READ_MS_PER_CHAR)\s*=\s*(\d+)/.exec(tr7) || [])[1];
  // 2026-12-14 契约变更：**规则行不再靠按住收层来「补阅读时间」**（真机慢速档 4 秒，输入还锁着）。
  // 现在两侧都不许再出现「按字数计时」的常量；规则可读性由「战斗中面板显示 + 日志一行 + 设置重看」承担。
  ok(!/TEACH_MS_PER_CHAR/.test(mj7) && !/READ_MS_PER_CHAR/.test(tr7),
    `首遇规则不再按字数按住收层（main.js/trait-check 都不许留读速常量：${teach7 || '无'} / ${read7 || '无'}）`);

  // ⑥ 「说过话的人都要进得了名册」（2026-11-30 10:3x 收口 06:18 的半成品）
  //    06:18 给三枚齿补了脸，`Meta.metChar` 从此开始把 锈齿/灰齿/钟齿 写进 `metChars`，
  //    而 `CODEX_CHARS` 只有 8 位 ⇒ 三只塔里话最多的守门人在「人物」区查不到，
  //    metChars 里那三条是没有 UI 认领的死数据。闸门①（说话人都有立绘）管的是「有没有脸」，
  //    这条管的是「这张脸进不进得了名册」——两件事，漏一件都不报错。
  //    「同一个人」不写别名表，用 `IMG` 现算：共用同一张立绘 id 的名字是同一张脸
  //    （烛＝长明、墨妖＝沈砚、钟妖＝顾铎、碑魔＝宋铭、炎魔＝裴炬都是这么对上的），
  //    这么写的好处是别名不用维护第二份——新增别称只要指向同一张图就自动归组。
  //    唯一豁免：勇者＝玩家自己，不是名册里的 NPC。
  const vw7 = fs7.readFileSync(path7.join(root7, 'js', 'view.js'), 'utf8');
  const codexBlock = (vw7.match(/const CODEX_CHARS = \[([\s\S]*?)\n  \];/) || [])[1] || '';
  const codexWho = [...codexBlock.matchAll(/who:\s*'([^']+)'/g)].map((m) => m[1]);
  const imgBlock = (pt7.match(/const IMG = \{([\s\S]*?)\n  \};/) || [])[1] || '';
  const faceOf = {};
  for (const m of imgBlock.matchAll(/([\u4e00-\u9fa5]+):\s*'([a-z]+)'/g)) faceOf[m[1]] = m[2];
  const groups = {};
  for (const s of speakers) {
    if (!keyNames.includes(s) || s === '勇者') continue;
    const id = faceOf[s] || ('?' + s);     // 没有位图的（三枚齿）按各自一个组算
    (groups[id] = groups[id] || []).push(s);
  }
  const missingCodex = Object.keys(groups).filter((id) => !groups[id].some((n) => codexWho.includes(n)));
  ok(codexWho.length >= 8 && missingCodex.length === 0,
    `说过话的人都在名册里占一格（名册 ${codexWho.length} 位，${Object.keys(groups).length} 张脸，缺：${missingCodex.map((id) => groups[id].join('=')).join('/') || '无'}）`);
}

// ---------- 风格复现基线 & 闸门遍历表（2026-11-27 加练美术焦点D）----------
// 病根两条，同一种形状——「表」和「真源」不是同一份，于是没人发现它们分叉了：
//   ① `assets/cg/manifest.json` 是手写的，停在 SDXL 那一版（18 条 / `model: sd_xl_base_1.0` /
//      generatedAt 2026-11-25），而盘上 24 张全是 FLUX 860×1800。风格圣经 §10.2 写着「参数留痕见 manifest」，
//      于是唯一的复现基线指向一个已经不用了的模型，新加的 6 个场景连条目都没有。
//      处置：改成派生文件（`node tools/cg-manifest.js`，从 cg-gen.js 的 SCENES/PORTRAITS + 盘上文件生成）。
//   ② `tools/bd-luma.html` 的 `KEYS` 是硬编码的 20 个 + 序章 4 个。今天刚好等于 IMG 的 24 个，
//      但没有任何断言锁住这件事——下次加一个场景（IMG 加了、KEYS 忘了）那张图**不进亮度闸门**，
//      而闸门照样全绿。§9.5 已经吃过一次同款（序章四幕带着「焦点被对话框压住」上线一整天）。
{
  const fs6 = require('fs');
  const path6 = require('path');
  const root6 = path6.join(__dirname, '..');
  const bd6 = fs6.readFileSync(path6.join(root6, 'js', 'backdrops.js'), 'utf8');
  const imgBlock6 = (bd6.match(/const IMG = \{([\s\S]*?)\n  \};/) || [])[1] || '';
  const imgKeys6 = [...imgBlock6.matchAll(/(\w+):\s*'assets\/cg\/([\w-]+\.webp)'/g)].map((m) => m[1]);

  // ① 亮度闸门的遍历表 = 上场的图（现算两边集合，任一侧加键都红）
  const bl = fs6.readFileSync(path6.join(root6, 'tools', 'bd-luma.html'), 'utf8');
  const keysBlock = (bl.match(/const KEYS = \[([\s\S]*?)\];/) || [])[1] || '';
  const gateKeys = [...keysBlock.matchAll(/'([\w-]+)'/g)].map((m) => m[1]);
  const introBlock = (bl.match(/KEYS\.concat\(\[([\s\S]*?)\]\)/) || [])[1] || '';
  const gateAll = gateKeys.concat([...introBlock.matchAll(/'([\w-]+)'/g)].map((m) => m[1]));
  ok(gateKeys.length >= 20, `bd-luma 的 KEYS 可解析（${gateKeys.length} 项 + 序章 ${gateAll.length - gateKeys.length} 项）`);
  const notGated = imgKeys6.filter((k) => !gateAll.includes(k));
  const gone = gateAll.filter((k) => !imgKeys6.includes(k));
  ok(notGated.length === 0 && gone.length === 0,
    `亮度闸门遍历的正是上场的那批图（上场 ${imgKeys6.length} / 闸门 ${gateAll.length}`
    + `${notGated.length ? '，漏测 ' + notGated.join('/') : ''}${gone.length ? '，多测 ' + gone.join('/') : ''}）`);

  // ② manifest 是派生文件：场景集合 == 盘上集合，且管线声明是现在这条（不是 SDXL 时代的残留）
  const mf = JSON.parse(fs6.readFileSync(path6.join(root6, 'assets', 'cg', 'manifest.json'), 'utf8'));
  const cgDisk = fs6.readdirSync(path6.join(root6, 'assets', 'cg')).filter((f) => /\.webp$/.test(f)).map((f) => f.replace(/\.webp$/, '')).sort();
  const ptDisk = fs6.readdirSync(path6.join(root6, 'assets', 'portraits')).filter((f) => /\.webp$/.test(f)).map((f) => f.replace(/\.webp$/, '')).sort();
  const mfScenes = (mf.images || []).map((i) => i.scene).sort();
  const mfPts = (mf.portraits || []).map((i) => i.id).sort();
  ok(mfScenes.join() === cgDisk.join(), `manifest 的 CG 条目与盘上一致（${mfScenes.length}/${cgDisk.length}${mfScenes.join() === cgDisk.join() ? '' : '——改了图没跑 node tools/cg-manifest.js'}）`);
  ok(mfPts.join() === ptDisk.join(), `manifest 的立绘条目与盘上一致（${mfPts.length}/${ptDisk.length}）`);
  ok(/flux/i.test(mf.model || '') && !/sd_xl/i.test(JSON.stringify(mf)),
    `manifest 的管线声明是现在这条（model=${mf.model}）`);
  const noPrompt = (mf.images || []).filter((i) => !i.prompt || i.prompt.length < 20);
  ok(noPrompt.length === 0, `manifest 每张图都带主体提示词（缺：${noPrompt.map((i) => i.scene).join('/') || '无'}）`);

  // ③ 留痕的「配方」必须与出图脚本同源（2026-11-27 22:5x 加练美术焦点D）
  //    --art / --lora 只活在 argv，派生文件读不到 ⇒ 之前 manifest 里既没有 LoRA，立绘那栏
  //    还指着 PORTRAIT_STYLE（油画半身），而盘上 9 张立绘是 ART_STYLES.anime + LoRA 出的。
  //    四条都「现算两边再比」：手改 manifest 会红，改了 BATCH 却没重跑 manifest 也会红。
  const g6 = require('./cg-gen.js');
  const batch = mf.batch || {};
  ok(JSON.stringify(batch) === JSON.stringify(g6.BATCH),
    `manifest 的配方与 cg-gen.js 的 BATCH 一致（art=${batch.art} lora=${batch.lora || '缺'}`
    + `${JSON.stringify(batch) === JSON.stringify(g6.BATCH) ? '' : '——改了 BATCH 没跑 node tools/cg-manifest.js'}）`);
  const artB = g6.ART_STYLES[batch.art] || { style: '', neg: '', cfg: -1 };
  ok(mf.portraitStyle === artB.style && mf.portraitCfg === artB.cfg,
    `立绘留痕取自 ART_STYLES["${batch.art}"]（cfg=${mf.portraitCfg}${mf.portraitStyle === artB.style ? '' : '——portraitStyle 不是该档的，manifest 没重跑？'}）`);
  ok(mf.style === g6.STYLE && mf.negative === g6.NEG,
    '场景留痕取自 STYLE/NEG（场景与立绘是两套提示词，不许合并成一条）');
  // 场景吃不到 --art 这件事必须留在源码注释里：照 art-pipeline.md 敲 --art=anime 出场景
  // 观感不变，只有 LoRA 在起作用——这是最容易被误判成「模型不听话」的一处。
  const sceneFn = (fs6.readFileSync(path6.join(root6, 'tools', 'cg-gen.js'), 'utf8').match(/async function genScene[\s\S]*?async function genPortrait/) || [''])[0]
    // 先剥注释再咬行为：注释里为了解释这件事必然要写出 ART_STYLES，那不是代码在用它
    .replace(/\/\/[^\n]*/g, '');
  ok(sceneFn && !/ART_STYLES/.test(sceneFn) && /吃不到 --art|不吃 --art|只作用于立绘/.test(sceneFn),
    '场景路径不吃 --art，且在源码里写明了（否则「加了 --art 没变化」会被当成模型问题）');
  // ⑤ BATCH 是**手写常量**，唯一的失效模式是「重出了一批忘了改 date」——那时 manifest 会
  //    自称这批是旧配方，闸门却全绿（手写留痕漂移的老病）。盘上最新 mtime 是可现算的，
  //    拿它把 BATCH.date 顶住：资产比 BATCH 新 ⇒ 红，逼着更新 BATCH 再重跑 manifest。
  ok(mf.generatedAt === (batch.date || ''),
    `BATCH.date 跟得上盘上资产（资产最新 ${mf.generatedAt} / BATCH ${batch.date || '缺'}`
    + `${mf.generatedAt === batch.date ? '' : '——重出了一批没改 BATCH，或改漏了 date'}）`);
}

// ---------- 分享卡（og:image）此前没有任何闸门（2026-11-26 加练·社交）----------
// 病根：`assets/share-card.png` 是「分享出去的第一眼」，但它不在 build 指纹里、不在任何探针里，
// 换掉整批美术后卡片仍是 11-17 那张纯黑底纯文字（11-26 重出时才被发现）。三条都要能咬住：
// 图丢了 / 尺寸不是 1:1 / URL 没版本串（微信与浏览器会一直用缓存里的旧卡，改的人以为上线了）。
{
  const fs4 = require('fs');
  const path4 = require('path');
  const idxSrc = fs4.readFileSync(path4.join(__dirname, '..', 'index.html'), 'utf8');
  const m = idxSrc.match(/<meta property="og:image" content="([^"]+)"/);
  ok(!!m, 'index.html 有 og:image（分享落地卡）');
  const url = m ? m[1] : '';
  ok(/sharecode=/.test(url), 'og:image 带 sharecode（裸域 403，卡片会裂成空图）');
  ok(/[?&]v=/.test(url), 'og:image 带版本串（换卡不换地址＝微信继续用旧卡）');
  const card = path4.join(__dirname, '..', 'assets', 'share-card.png');
  ok(fs4.existsSync(card), '分享卡文件在（assets/share-card.png）');
  if (fs4.existsSync(card)) {
    const head = fs4.readFileSync(card).subarray(0, 24);
    const w = head.readUInt32BE(16);   // PNG IHDR：宽高固定在第 16–23 字节
    const h = head.readUInt32BE(20);
    ok(w === 1200 && h === 1200, `分享卡是 1200×1200 正方（实测 ${w}×${h}——1:1 居中裁切不丢字的唯一尺寸）`);
    const kb = Math.round(fs4.statSync(card).size / 1024);
    ok(kb > 200, `分享卡不是空图/旧纯字卡（${kb}KB）`);
  }
  // 2026-11-26 22:5x 补洞：上面五条都咬不住「换了 CG 却没重出卡」——那张卡是**手动**截的
  // （chrome --headless --screenshot），不在 build 指纹里、也不在任何同步流程里。
  // 所以让卡自己记着底图指纹：换图不重出 ⇒ 指纹对不上，这里先红，别等分享出去才发现。
  const shSrc = fs4.readFileSync(path4.join(__dirname, '..', 'tools', 'sharecard.html'), 'utf8');
  const bgTag = (shSrc.match(/<img class="bg"[\s\S]{0,400}?>/) || [''])[0];
  const bgSrc = (bgTag.match(/src="([^"]+)"/) || [])[1] || '';
  const bgSha = (bgTag.match(/data-bg-sha="([0-9a-f]{64})"/) || [])[1] || '';
  ok(bgSrc === '../assets/cg/gate.webp', `分享卡底图仍是塔门 CG（现为 ${bgSrc || '无'}）`);
  ok(bgSha.length === 64, '分享卡在 sharecard.html 里记着自己的底图指纹（data-bg-sha）');
  if (bgSrc && bgSha) {
    const realSha = require('crypto').createHash('sha256')
      .update(fs4.readFileSync(path4.join(__dirname, '..', 'assets', 'cg', 'gate.webp'))).digest('hex');
    ok(realSha === bgSha,
      '分享卡底图指纹与 gate.webp 现内容一致（换图后要重出卡并更新 data-bg-sha）');
  }
  // 卡是 og:image 直读的那张；漏同步 = 分享出去全是旧脸，而源文件改动在本地看不出来
  const pubCard = path4.join(__dirname, '..', 'publish', 'assets', 'share-card.png');
  ok(fs4.existsSync(pubCard) && fs4.existsSync(card)
    && Buffer.compare(fs4.readFileSync(pubCard), fs4.readFileSync(card)) === 0,
    'publish 的分享卡与源逐字节一致（og:image 读的是线上这一份）');
}

// 榜单表头（2026-11-26 加练·美术 焦点B）：六列里有三列玩家读不出来——「未竟」是什么、第三到第六列// 哪一列是耗时。补表头之后最容易坏的不是表头本身，而是「表头与数据行各写一份列宽/列序」：
// 改宽只改一处就错位，改序只改一处就串列。分四件事量：列序同源 / 列宽同源 / 空榜不挂 / 表头不在滚动容器里。
{
  const CELLS = ['bd-rank', 'bd-name', 'bd-end', 'bd-floor', 'bd-steps', 'bd-time'];
  const headSrc2 = (mainSrc.match(/const BOARD_HEAD = \[([\s\S]*?)\];/) || [])[1] || '';
  const headCols = (headSrc2.match(/\['(bd-[a-z]+)'/g) || []).map((s) => s.slice(2, -1));
  const rowSrc2 = (mainSrc.match(/const boardRowHtml[\s\S]*?\n  function openBoard/) || [''])[0];
  const rowCols = [];
  for (const m of rowSrc2.matchAll(/class="(bd-[a-z]+)/g)) {
    if (CELLS.includes(m[1]) && !rowCols.includes(m[1])) rowCols.push(m[1]);
  }
  ok(headCols.length === CELLS.length && headCols.join(',') === rowCols.join(','),
    `表头列序与数据行一致（头 ${headCols.join('/') || '缺'} ｜ 行 ${rowCols.join('/') || '缺'}）`);
  // 列宽只有一处来源：head 与 row 都得读 --bd-cols，标题与数字才会竖着对齐
  const headBlock = (cssSrc.match(/\.bd-head \{([\s\S]*?)\}/) || [])[1] || '';
  const rowBlock = (cssSrc.match(/\n\.bd-row \{([\s\S]*?)\}/) || [])[1] || '';
  ok(/grid-template-columns: var\(--bd-cols\)/.test(headBlock) && /grid-template-columns: var\(--bd-cols\)/.test(rowBlock),
    '表头与数据行共用一份列宽（--bd-cols）');
  ok(/--bd-cols:[^;}]+;/.test((cssSrc.match(/\.board-panel \{[^}]*\}/) || [''])[0])
    && !/grid-template-columns: \d/.test(headBlock) && !/grid-template-columns: \d/.test(rowBlock),
    '列宽只在一处定义（表头或数据行里再写死一份 = 缩屏时两排错位）');
  // 同框：表头与行必须是同一个内容盒（同 1px 透明边 + 同左右内边距），否则右对齐的层/步/用时整体偏
  const rowPad = (rowBlock.match(/padding:\s*([^;]+);/) || [])[1] || '';
  ok(/border:\s*1px solid transparent/.test(headBlock) && /border:\s*1px solid transparent/.test(rowBlock)
    && /padding:\s*0 8px/.test(headBlock) && / 8px/.test(rowPad),
    `表头与行同内容盒（head padding 0 8px / row padding ${rowPad.trim() || '缺'}）`);
  // 表头必须挂在 #boardList 的 innerHTML 里、且排在行之前：放外面会被列表的滚动条挤偏 23px（实测四档视口）
  // 2026-12-02 16:0x：中间多了一行图例（表头的注解），所以判据从「紧挨着」放宽成「同一个 innerHTML 表达式里、
  // 表头在行之前」——放宽的是**相邻**，不是**同容器**（这才是那 23px 的成因）。
  ok(!/\$\('boardHead'\)/.test(mainSrc)
    && /\$\('boardList'\)\.innerHTML = [\s\S]{0,600}?boardHeadHtml\(\)[\s\S]{0,400}?m\.rows\.map\(boardRowHtml\)/.test(mainSrc),
    '表头与数据行同容器（放列表外面时滚动条会把右四列挤偏）');
  // 只有一处渲染：多出来的调用点 = 空榜也挂表头 / 两份表头各写一遍
  const headCalls = (mainSrc.match(/boardHeadHtml\(\)/g) || []).length;
  ok(headCalls === 1 && htmlSrc.indexOf('id="boardHead"') < 0,
    `表头只在一处渲染（调用 ${headCalls} 处；index.html 里没有独立表头容器）`);
}

// 窄屏列宽（2026-11-28 加练·美术 焦点B 实拍 320/360/390/430 四档）：
// 320 屏「用时」列只有 44px 而「20分20秒」量到 48px —— 右对齐的溢出正好吃掉那 4px 列间距，
// 「5层」与「20分20秒」贴成一片，读成一串数字。根子是列间距在 .bd-head / .bd-row 各写了一份
// 4px 字面量：改窄屏只改得到一处，另一处永远回不去。现在两处都读 --bd-gap，窄屏收 3px 补给用时。
{
  const colsDefs = Array.from(cssSrc.matchAll(/--bd-cols:\s*([^;]+);/g)).map((m) => m[1].trim());
  const gapDefs = Array.from(cssSrc.matchAll(/--bd-gap:\s*([^;]+);/g)).map((m) => m[1].trim());
  const hb = (cssSrc.match(/\.bd-head \{([\s\S]*?)\}/) || [])[1] || '';
  const rb = (cssSrc.match(/\n\.bd-row \{([\s\S]*?)\}/) || [])[1] || '';
  ok(colsDefs.length === 3 && gapDefs.length === 2,
    `榜单列宽三档齐、间距两档齐（列宽 ${colsDefs.length} / 间距 ${gapDefs.length}）`);
  const narrow = colsDefs.find((v) => v.split(/\s+/).length === 5) || '';
  const narrowTime = narrow ? parseFloat(String(narrow.split(/\s+/).pop()).replace('px', '')) : 0;
  ok(narrowTime >= 48, `320 档「用时」列 ≥48px（实测 20分20秒 需 48px，当前 ${narrowTime || '缺'}px）`);
  ok(/gap:\s*var\(--bd-gap\)/.test(hb) && /gap:\s*var\(--bd-gap\)/.test(rb)
    && !/gap:\s*\d/.test(hb) && !/gap:\s*\d/.test(rb),
    '列间距只有一处来源（--bd-gap）：表头或行里再写死 px = 缩屏时两排错位');
}

// 语义色只走 token（style.css 顶部铁律②，2026-11-26 加练·美术 焦点D 首次上尺）。
// 病根：--warn / --info / --success / 亮金 这些色在 CSS 里被抄了十几处裸值，
// 改 token 改不到它们 —— 于是「同一级颜色」在两张卡上是两个值，且从此再也不会一起变。
// 量法：色值在 style.css 里出现的次数必须正好等于它的定义处（:root 那一条），注释里也不许写。
{
  const count = (re) => (cssSrc.match(re) || []).length;
  const tokens = [
    ['--warn', '#ffd27d'],
    ['--info', '#9fd8ff'],
    ['--success', '#6fe3a0'],
    ['--gold-bright', '#ffe6a8'],
  ];
  const drift = tokens.filter(([, hex]) => count(new RegExp(hex, 'gi')) > 1).map(([name, hex]) => `${hex}(${name})×${count(new RegExp(hex, 'gi'))}`);
  ok(drift.length === 0, `语义色裸值只留在 :root 定义处（越界的：${drift.join(' / ') || '无'}）`);
  ok(tokens.every(([name, hex]) => new RegExp(`${name}:\\s*${hex}`, 'i').test(cssSrc)),
    '四个 token 都真在 :root 里定义（别只改了引用、定义写错一个字符）');
  // 次要文字灰收口到三阶（2026-12-03 加练·美术 焦点D）。此前 11 个近似灰散在 24 处：2026-11-17
  // 那次拍板「Δ≤14 在暗底不可辨、收益近零」不动它；12-02 21:16 复量改判为**系统性漂移**（同一语义
  // 明度跨 2.2 倍，非「调过」而是「每次顺手挑一个」），本轮收成 --muted2 / --muted / --dim 三个 token，
  // 并同轮重跑 41 屏对比度（1852 节点 / 低于门槛 0）与全量截图。这条闸门守的是「旧值不许回来」——
  // 再加一个近似灰，等于又悄悄开一档。
  const retired = ['#9aa4b5', '#9aa4b6', '#9aa8bb', '#a2abbd', '#9fb0c8', '#7f8a9c', '#6f7f96', '#a9b2c3', '#aeb8c6', '#6f7787'];
  const back = retired.filter((h) => count(new RegExp(h, 'gi')) > 0);
  ok(back.length === 0, `旧近似灰不许回到 style.css（越界的：${back.join(' / ') || '无'}）`);
  ok(count(/#a9b3c7/gi) === 1 && /--muted2:\s*#a9b3c7/i.test(cssSrc),
    `--muted2 只在 :root 定义一次（现 ${count(/#a9b3c7/gi)} 处）`);
  // 可点的字要亮过说明文字：这两颗是「按钮」不是「注脚」，掉到 --muted 会读成禁用
  ok(/\.icon-btn\s*\{[^}]*color:\s*var\(--muted2\)/.test(cssSrc)
    && /\.ad-fake-close\s*\{[^}]*color:\s*var\(--muted2\)/.test(cssSrc),
    '可点控件的字走 --muted2（按钮字不许比说明文字还暗）');
  // 誓约卡名色：六卡按 --vy 染，唯一例外是 .hero（推荐那条固定亮金）—— 那句只许出现一次，
  // 两份同值声明会让人以为漏改了一处（2026-11-26 去重）
  const heroName = (cssSrc.match(/\.vow-card\.hero \.vc-name\s*\{[^}]*\}/g) || []);
  ok(heroName.length === 1 && /var\(--gold-bright\)/.test(heroName[0] || ''),
    `誓约卡名色例外只有一句（实测 ${heroName.length} 句，且走 --gold-bright）`);
  ok(/\.vow-card \.vc-name\s*\{\s*color:\s*var\(--vy/.test(cssSrc),
    '誓约卡名色默认跟 --vy（身份色），不是写死金色');
}

// 立誓页减负（2026-12-03 16:5x 那版，22:56 轮补提交时才发现它**零闸门**：把「打完这局攒」加回
// 五张卡各一遍、把档位短签改回 vc-head，code-test 1319 与 regress 的 VOWFIRST 三项都照样绿）。
// 补三条静态钉，让减负不会在下一次编辑里静默回滚。
{
  ok(mainCode.indexOf('打完这局攒') < 0,
    '首局卡面不再写「打完这局攒」五遍（已收成段标一句）');
  ok(mainCode.indexOf('vc-tier') < 0,
    '档位短签（轻羽/重金…）不再上卡（三个与卡名同义、两个读不出意思）');
  // 段标是这屏唯一解释「为什么灰、点了没反应」的地方，所以它**不许承诺时点**：
  // 解锁要钱不要时间——败局余烬＝⌊击杀/10⌋ + 路遇 + 碎片，sim 实测前三层 24 杀 ⇒ 2✦，
  // 最便宜那条 6✦ ⇒ 「首局走完即解锁」在早死（新手最常见的死法）下是假话。
  ok(mainCode.indexOf('攒够 ✦ 才解锁') >= 0 && !/即解锁/.test(mainCode),
    '首局段标说「攒够 ✦ 才解锁」，不许承诺「走完这局就解锁」');
}

// 屏幕方向键已于 2026-12-03 整体移除（用户定）：只留「点格子 / 滑动」两套触屏操作与键盘。
// 闸门改成守「它不会回来」——页面无控件、main.js 无开关与实现、首屏也不再教它。
{
  // 2026-12-03：另一会话把首屏预算收到 4 行，`<p class="hint">` 整行被删了，
  // 旧断言读到「缺」就红。这条要守的从来是「方向键不会回来」，不是「那行必须存在」——
  // 改成扫整页文案：只要 index.html 里一个「方向键」都不出现，就算守住。
  const arrowMentions = (htmlSrc.match(/方向键/g) || []).length;
  ok(arrowMentions === 0, `首屏与页面文案都不再提方向键（实测出现 ${arrowMentions} 次）`);
  ok(!/id="dpad/.test(htmlSrc), '页面里没有方向键控件（#dpadWrap / #dpadToggle / #dpad）');
  ok(!/Settings\.(dpad|toggleDpad)|dpadEnds/.test(mainSrc), 'main.js 里没有方向键的开关与实现');
}

// 2026-12-03 11:4x 自检：11:2x 删方向键时，紧贴在它后面的「战备罗盘」点击处理被整段卷走——
// 按钮还在页面上（买到 relic_tactic 就露出来），手指点下去一个字都不响，只有测试钩子
// `__tmSetAutoPrep` 还能改。删代码块会带走邻居，这是代价：闸门守「控件与绑定同时在」。
{
  // 正则锚到行首与整条语句：`if (false && el.autoPrepBtn) …` 这种「还在但被短路」的变异也要红
  ok(/(^|\n)\s{4}if \(el\.autoPrepBtn\) el\.autoPrepBtn\.addEventListener\('click', \(e\) => \{/.test(mainSrc),
    '#autoPrepBtn 挂着点击处理（没绑＝战斗中那颗开关点了没反应）');
  ok(/id="autoPrepBtn"/.test(htmlSrc), '战备罗盘按钮仍在页面上（隐显由 syncAutoPrep 管）');
}

// 誓约的回声（2026-11-27 加练·叙事）：玩家开局十一秒立的那条誓，必须在叙事上有回音。
// 此前全塔只有 NPC 有——守誓之盾那句「立过的誓，我守到了」是别人的誓，玩家自己那条
// 走到结算连一句都没被认下（「誓」这条母题有回音，回音却没落在玩家身上）。
// 六条一起守：八条都有 / 单句 ≤30 字 / 互不相同 / 不写数值 / 胜败两个出口都念且只念一处。
{
  const ids = Object.keys(GD.vows);
  const text = (id) => String((GD.vows[id] || {}).echo || '').trim();
  const missing = ids.filter((id) => !text(id));
  ok(ids.length === 8 && missing.length === 0, `八条誓约都有结算回声（缺：${missing.join('/') || '无'}）`);
  const chars = (t) => Array.from(t).length;
  const long = ids.filter((id) => chars(text(id)) > 30);
  ok(long.length === 0, `回声单句 ≤30 字，后日谈末尾挂得住（超的：${long.join('/') || '无'}）`);
  ok(new Set(ids.map(text)).size === ids.length, '八条回声互不相同（复制粘贴同一句＝只有一条誓约被认下）');
  // 数值只许写在 desc 一处：echo 里再写一遍必然与 dmgMul / 回血比例漂（11-19 起的老账）
  const numbered = ids.filter((id) => /[0-9０-９%％]/.test(text(id)));
  ok(numbered.length === 0, `回声不写具体数值（越界：${numbered.join('/') || '无'}）`);
  const fnBody = (name) => {
    const i = mainSrc.indexOf(`function ${name}(`);
    if (i < 0) return '';
    const rest = mainSrc.slice(i + 10);
    const j = rest.indexOf('\n  function ');
    return rest.slice(0, j < 0 ? rest.length : j);
  };
  const winBody = fnBody('showEnd');
  const deathBody = fnBody('showDeath');
  // 数「行」不数「次」：同一行里写 `cond ? ' '+x : ''` 会命中两次，那是拼接不是两次念
  const echoLines = (src) => src.split('\n').filter((l) => /vowDef( && vowDef)?\.echo/.test(l)).length;
  ok(echoLines(winBody) === 1 && winBody.includes('vowLine'),
    `胜局出口：回声只在 showEnd 定义一次并接进后日谈（实测 ${echoLines(winBody)} 行）`);
  ok(echoLines(deathBody) === 1,
    `败局出口：同一句照念且只念一处（实测 ${echoLines(deathBody)} 行）`);
}

// 层灯满 13 盏＝收集到底，那一格不许再画一个永远 disabled 的按钮（2026-11-27 变体1 诊断）。
// 老玩家的最后一屏留着一个点不动的控件，属「点了没反应」的弱形态；同族的 warn('十三盏灯都亮了')
// 因按钮 disabled 而不可达——写了没人听。两条契约：满灯时不渲染 lamp-btn / 必须有一句终态交代。
{
  const i = mainSrc.indexOf('const lampRow = !memView.lockedVow');
  const seg = i < 0 ? '' : mainSrc.slice(i, i + 900);
  ok(i > 0 && /lampFull/.test(seg), '层灯那一格得有满灯判据（lampFull）');
  ok(seg.indexOf('Meta.lamps >= LAMP_MAX') < 0 || seg.indexOf("'disabled'") < 0,
    '满灯不许再用 disabled 按钮糊过去（disabled 只留给「余烬不够」）');
  ok(/十三盏都亮了/.test(seg), '满灯后必须有一句终态交代（不是留个点不动的控件）');
}

// 浮层 ⇄ 「盖住整屏就别走人」名单（2026-11-27 自检第 1 面）。
// 这一类 bug 在本项目反复出现（速查卡 / 重置确认 / 祭坛都漏过）：整屏浮层开着，方向键照旧把人带走，
// 而那一页可能已经停止保存（「另一页在玩」）⇒ 走了的路全丢。名单在 main.js，浮层在 index.html，
// 两边各写一份就一定会漂。这里**从源码现算两边**，只留两条有真分支的例外（它们自己接管键盘）。
{
  const htmlIds = (htmlSrc.match(/id="([A-Za-z]+Overlay)"/g) || [])
    .map((t) => t.slice(4, -1));
  const uniq = htmlIds.filter((v, i) => htmlIds.indexOf(v) === i);
  const i0 = mainSrc.indexOf('const FULL_OVERLAYS = [');
  const i1 = i0 < 0 ? -1 : mainSrc.indexOf('];', i0);
  const listSrc = i0 < 0 || i1 < 0 ? '' : mainSrc.slice(i0, i1);
  const listed = (listSrc.match(/'([A-Za-z]+Overlay)'/g) || []).map((t) => t.slice(1, -1));
  // 例外：Boss 登场字幕与立绘放大——它们叠在对白之上，键盘在 keydown 开头就整段 return
  const EXEMPT = ['bossIntroOverlay', 'portraitOverlay'];
  ok(uniq.length >= 18 && listed.length >= 18, `浮层名单与页面都能读出来（页面 ${uniq.length} / 名单 ${listed.length}）`);
  const missing = uniq.filter((id) => listed.indexOf(id) < 0 && EXEMPT.indexOf(id) < 0);
  ok(missing.length === 0, `每个整屏浮层都在「别走人」名单里（漏登记：${missing.join(' / ') || '无'}）`);
  const ghost = listed.filter((id) => uniq.indexOf(id) < 0);
  ok(ghost.length === 0, `名单里没有页面已删的浮层（多余：${ghost.join(' / ') || '无'}）`);
  const noGuard = EXEMPT.filter((id) => mainSrc.indexOf(`if (el.${id}.classList.contains('show'))`) < 0);
  ok(noGuard.length === 0, `免登记的两条必须自己接管键盘（缺分支：${noGuard.join(' / ') || '无'}）`);
  // 免登记的**第二根支柱**：这两张卡不靠 modalBlocksMove 挡人，就得靠「自己是整屏的、把指针全吃掉」。
  // 判据要现算——.overlay 基础规则必须 fixed + inset:0，且两条自己的规则块不许开 pointer-events:none
  // （一开＝点得到底下的画布与方向键，而 keydown 那两段只拦键盘 ⇒ 又能隔着卡走人）。
  const ruleOf = (sel) => {
    const p = cssSrc.indexOf(sel + ' {');
    if (p < 0) return null;
    const e = cssSrc.indexOf('}', p);
    return e < 0 ? null : cssSrc.slice(p, e);
  };
  const base = ruleOf('.overlay');
  ok(!!base && /position:\s*fixed/.test(base) && /inset:\s*0/.test(base),
    '`.overlay` 基础规则是 position:fixed + inset:0（免登记项靠它吃指针）');
  const clsOf = (id) => {
    const mt = htmlSrc.match(new RegExp(`class="overlay\\s+([\\w-]+)[^"]*"\\s+id="${id}"`));
    return mt ? mt[1] : null;
  };
  const leaky = [];
  const lost = [];
  EXEMPT.forEach((id) => {
    const cls = clsOf(id);
    const r = cls ? ruleOf('.overlay.' + cls) : null;
    if (!r) lost.push(id + (cls ? `(.overlay.${cls})` : '(页面 class 读不出)'));
    else if (/pointer-events:\s*none/.test(r)) leaky.push(id + `(.overlay.${cls})`);
  });
  ok(lost.length === 0, `免登记的两条读得出自己的 CSS 规则块（读不到＝下面那条在空转：${lost.join(' / ') || '无'}）`);
  ok(leaky.length === 0, `免登记的两条不许开指针穿透（开了＝能隔着卡走人：${leaky.join(' / ') || '无'}）`);
}

// 画布点击的「浮层开着就别接」只许有一份判据（2026-11-30 22:2x 自检第 1 面）。
// 这里原本手抄了五个浮层 id，与 act() 的 covered()/modalBlocksMove() 是同一件事的两份实现：
// 加新浮层漏登记时，act() 挡住键盘、这份名单却放鼠标过去（或反过来）——11-27 速查卡就是这么漏的。
// 契约：这段里只许调 covered()，不许再出现 el.<某个>Overlay.classList 的枚举。
{
  const i = mainSrc.indexOf("el.canvas.addEventListener('click'");
  const j = i < 0 ? -1 : mainSrc.indexOf('clickMove(x, y)', i);
  const seg = i < 0 || j < 0 ? '' : mainSrc.slice(i, j);
  ok(seg.length > 0, '读得出画布点击处理器（找不到＝断言在空转）');
  ok(seg.indexOf('covered()') >= 0, '画布点击用 covered() 统一判浮层');
  const dup = (seg.match(/el\.\w+Overlay\.classList/g) || []);
  ok(dup.length === 0, `画布点击不再手抄浮层名单（还写着的：${dup.join(' / ') || '无'}）`);
}

// CG 在手时，垫在下面的矢量层循环动效必须停（2026-11-27 10:4x 加练美术焦点C）。
// 起因：`.bd-shot` 不透明、z-index:1 整块盖住 `.dlg-scene` 的矢量层，火光呼吸 / 双雾对漂 / 星点闪 /
// 锁芯转环 / 镜头缓推这 13 个动效类玩家一帧也看不见，却常驻同等数量的合成层空转（移动端发热 / 耗电）。
// 这条此前量不到：`rm-check` 只问「减弱模式停没停」，不问「该不该跑」。契约三条——
// ①CSS 那一族规则必须把**每一处**挂了 animation 的 bd-/sc- 类都收住（现算两边，将来加动效忘了登记会红）
// ②切类判据必须看渲染完的 DOM 里有没有 .bd-shot（而不是拼串时的入参：序章与其余场景两条路径）
// ③图挂掉要能摘类，否则兜底矢量图亮出来时是静止画面。
{
  const scenesSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'scenes.js'), 'utf8');
  const i0 = cssSrc.indexOf('.dlg-scene.has-cg ');
  const i1 = i0 < 0 ? -1 : cssSrc.indexOf('}', i0);
  const rule = i0 < 0 || i1 < 0 ? '' : cssSrc.slice(i0, i1);
  ok(i0 > 0 && /animation:\s*none/.test(rule), 'CSS 有「CG 在手停矢量动效」这一族规则');
  const animated = [];
  (cssSrc.match(/^\.(?:bd|sc)-[a-z0-9]+ \{[^}]*\}/gm) || []).forEach((blk) => {
    const cls = blk.slice(1, blk.indexOf(' '));
    // `.bd-shot` 是**看得见的**那一层（缓推 + 进场淡入挂在它自己身上），必须照跑——
    // 它由 rm-check 第 6 组守，不在这一族的排除对象里。
    if (cls === 'bd-shot') return;
    const anim = /animation:\s*([^;]+)/.exec(blk);
    if (anim && anim[1].trim() !== 'none') animated.push(cls);
  });
  const miss = animated.filter((c) => rule.indexOf('.' + c) < 0);
  ok(animated.length >= 12, `CSS 里读得出矢量层动效类（实测 ${animated.length} 个，应 ≥12）`);
  ok(miss.length === 0, `每一处循环动效都被 has-cg 规则收住（漏的：${miss.join('/') || '无'}）`);
  ok(/box\.querySelector\('\.bd-shot'\)/.test(scenesSrc)
    && /classList\.toggle\('has-cg', !!shot\)/.test(scenesSrc),
    'paint() 按渲染完的 DOM 里有没有 .bd-shot 切 has-cg（不看拼串入参）');
  ok((scenesSrc.split("classList.toggle('has-cg'").length - 1) === 1,
    '切类只有一处（序章与其余场景共用 paint，不许各判一次）');
  ok(/probe\.onerror = \(\) => box\.classList\.remove\('has-cg'\)/.test(scenesSrc),
    'CG 图挂掉要摘掉 has-cg（否则兜底矢量图亮出来是静止的）');
}

// 输入框字号 ≥16px（2026-11-27 加练·社交）。
// 病根：iOS Safari / 微信 WKWebView 聚焦 font-size <16px 的控件会**自动放大整页**，而本页
// `viewport` 写了 `user-scalable=no` —— 那条从 iOS 10 起只挡双指缩放，挡不住聚焦缩放。
// 于是玩家点「贴朋友的挑战码」→ 面板被放大到出屏、pinch 又禁着，只能收起键盘才退回来；
// 而这条链正是本作社交的主干（拿朋友的码 → 进榜 → 比谁走得远）。
// 此前 `.code-input` 是 11px、`.hb-search input` 是 12px，两者都踩线；`tap-check` 只量命中区、
// 从不问字号，`contrast-check` 只管对比度 —— 这个阈值从来没被任何闸门看过。
// 契约：凡选择器里带 input 的规则，font-size 必须是 ≥16 的**字面 px**（写 var(--fs-tag) 这类
// 令牌同样算红：令牌哪天被调小，这里不会有人记得回来改）。
{
  const blocks = cssSrc.match(/^[^\n{}]*input[^\n{}]*\{[^}]*\}/gm) || [];
  const selOf = (b) => b.slice(0, b.indexOf('{')).trim();
  const has = (s) => blocks.some((b) => selOf(b).indexOf(s) >= 0);
  ok(has('.code-input') && has('.hb-search input'),
    `两个输入框的规则都读得到（${blocks.map(selOf).join(' / ') || '一个都没有'}）`);
  const badFs = blocks.map((b) => {
    const m = /font-size:\s*([^;]+)/.exec(b);
    if (!m) return ''; // 没声明字号（`::placeholder`、只调色）不归这条管
    const v = m[1].trim();
    const px = /^([0-9.]+)px$/.exec(v);
    if (!px) return selOf(b) + ' → ' + v;
    return parseFloat(px[1]) >= 16 ? '' : selOf(b) + ' → ' + v;
  }).filter(Boolean);
  ok(badFs.length === 0,
    `凡输入框字号 ≥16px 字面 px（iOS 聚焦不缩放；不合格：${badFs.join(' / ') || '无'}）`);
}

// 撞墙这一步必须「说出口」（2026-11-27 13:2x 加练·游戏性 焦点B）。
// 病根：`act()` 的 'blocked' 分支只 `Sound.play('lock')` 就 return，而 `Engine.tryMove()` 在这条路上
// 一直带着 msg（墙＝「石墙挡住了去路」／读过的碑＝「碑上的字你已经读过了」）——话在引擎里生成了，
// 到渲染层被整条丢掉。手机拨到静音时，按方向键撞墙＝屏幕上没有任何变化；而这恰好是新玩家第一分钟
// 最可能做的事（先按一下方向键试试）。全作唯一零反馈的操作，长期没人发现是因为没有闸门问过它。
// 契约：① 该分支必须读 `ev.msg`；② 必须过节流（键盘连发最短 ~95ms，裸 log 会 7 行日志刷满）；
// ③ 引擎那两条 blocked 必须继续带 msg——引擎哪天把话删了，这里就成了一个永远为假的 if。
{
  const blockedCase = /case 'blocked':([\s\S]*?)case 'battle':/.exec(mainSrc);
  const body = blockedCase ? blockedCase[1] : '';
  ok(!!body, 'act() 里读得到 blocked 分支');
  ok(/log\(ev\.msg/.test(body), `撞墙要把引擎那句话说出来（现读：${body ? body.replace(/\s+/g, ' ').trim().slice(0, 46) : '空'}）`);
  ok(/BUMP_SAY_GAP/.test(body), '撞墙提示过节流常量（长按连发不许把日志刷满）');
  const gapDecl = /const BUMP_SAY_GAP = (\d+)/.exec(mainSrc);
  ok(!!gapDecl && Number(gapDecl[1]) >= 400, `节流间隔 ≥400ms（现 ${gapDecl ? gapDecl[1] + 'ms' : '无'}）`);
  const engSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  ok(/return \{ type: 'blocked', msg: '石墙挡住了去路' \}/.test(engSrc)
    && /return \{ type: 'blocked', msg: '碑上的字你已经读过了' \}/.test(engSrc),
    '引擎的墙 / 读过的碑两条 blocked 仍带 msg（这里的话源不能断）');
}

// 日志行的 class 必须真有样式（2026-11-27 13:2x 变体 3 收敛轮）。
// 病根：`log(msg, cls)` 的 cls 从没有人校验过——CSS 里只有 `.line.good/.warn/.gold`，
// 而调用点写过 `'dim'`（序章「读过了」那句），这个类不存在 ⇒ 参数等于没传，改的人以为
// 「这行会弱化」。同型的旧账已有好几件（战斗面板三颗死按钮、`pb-emoji` 死字号），
// 都是「写了一个看起来生效、实际什么都不做的东西」。
// 契约：凡 `log(..., 'x')` 的字面类名，CSS 里必须有 `#log .line.x`；新增类要去写规则，
// 不写就别传（不传就是普通行，最新一行本来就全额不透明）。
{
  const used = new Set();
  const re = /\blog\((?:[^()]|\([^()]*\))*,\s*'([a-z]+)'\s*\)/g;
  let m;
  while ((m = re.exec(mainSrc))) used.add(m[1]);
  const missing = [...used].filter((c) => !new RegExp('\\.line\\.' + c + '\\b').test(cssSrc));
  ok(used.size > 0, `读得到日志行用到的类（${[...used].join('/') || '无'}）`);
  ok(missing.length === 0, `每个日志类都有样式（没样式的：${missing.join('/') || '无'}）`);
}

// 好消息不许走红条（2026-11-28 00:5x 加练·社交）。
// 病根：`#warnPill` 是暗血红底红字的**错误**提示，而它是全作唯一的浮层反馈通道——
// 「格挡已学会」「挑战链接已复制」「朋友的最新成绩已更新」这些好事全走它。首局玩家
// 透过朋友分享的链接进来，读到的第一句话就是一条红警告。改法：`warn(msg, ms, tone)`
// 加第三参，`'info'` 换一套金边冷底（同成就吐司的好消息词汇），默认仍是红条。
// 契约四条：语气值只认 'info'（未知值不许静默变成第三种样式）／每次都要重设语气
// （toggle 而不是只 add——否则上一条 info 会漏到下一条红条上）／错误行反向不许被刷成金／
// 好消息那几类必须真的带上。
{
  const fnAt = mainSrc.indexOf('function warn(msg, ms, tone)');
  ok(fnAt > 0, '顶部提示条读得出语气参数（少这一参 = 全库只剩一种语气）');
  const fn = fnAt < 0 ? '' : mainSrc.slice(fnAt, fnAt + 500);
  ok(/tone === 'info'/.test(fn) && /classList\.toggle\('info',/.test(fn),
    '语气只认 info、且每次都重设（add/remove 只做一半 = 上一条的语气会漏到下一条）');
  // CSS：类必须真有样式，且三色都与默认红条不同——「加了类没写规则」是 11-27 那次 `log(…,'dim')` 的同型
  const infoBlock = (cssSrc.match(/#warnPill\.info\s*\{[^}]*\}/) || [''])[0];
  const baseBlock = (cssSrc.match(/#warnPill\s*\{[^}]*\}/) || [''])[0];
  ok(!!infoBlock, 'CSS 里有 #warnPill.info 这一族（没有规则 = 传了参数等于没传）');
  const pick = (blk, key) => ((blk.match(new RegExp('(?:^|[;{\\s])' + key + '\\s*:\\s*([^;]+);')) || [])[1] || '').trim();
  const keys = ['background', 'border-color', 'color'];
  const diff = keys.filter((k) => pick(infoBlock, k) && pick(infoBlock, k) !== pick(baseBlock, k));
  ok(diff.length === keys.length,
    `info 的三色都与红条不同（不同项：${diff.join('/') || '无'}——同色就只是换了个名字）`);
  // 反向：错误 / 拒绝类的话必须还留在红条上（把错误刷成金比红条配好事更坏：该警觉的读成好消息）
  const errs = ['走不过去', '余烬不够', '这个码读不出来', '复制失败', '这是你自己那一局的链接',
    '这一战没打起来', '没有能靠近它的路', '先打完一局才有挑战码'];
  const leaked = errs.filter((e) => {
    const line = mainSrc.split('\n').find((l) => l.includes(e)) || '';
    return line.includes("'info'");
  });
  ok(leaked.length === 0, `错误与拒绝照旧走红条（被刷成好消息的：${leaked.join('、') || '无'}）`);
  // 正面：社交回执四类 + 首分钟的成功反馈，必须真的带上
  // 复制成功那句话是 `copyText(…, okMsg, …)` 传进来的（字面量在调用点、warn 在函数里），
  // 所以它按调用形态单独认，别按「字面量旁边必须有个 warn」去查。
  ok(/warn\(okMsg, null, 'info'\)/.test(mainSrc),
    '复制成功走好消息（copyText 的 ok 支路）');
  const must = [
    ['朋友的最新成绩已更新', '社交·贴码回执'],
    ['收下了${rivalName', '社交·点链接落地'],
    ['格挡已学会', '首分钟·学会格挡'],
    ['塔心碎片', '拾取·塔心碎片'],
    ['塔记住了你', '跨局·解锁誓约'],
  ];
  // 中文句子会在注释里也出现（本段自己的说明就引了那几句），所以要遍历**每一处**出现，
  // 只要有一处落在带 'info' 的 warn 里就算过——indexOf 只取第一处会读到自己写的注释。
  const hit = (needle) => {
    let at = mainSrc.indexOf(needle);
    while (at >= 0) {
      const row = mainSrc.slice(Math.max(0, at - 500), at + 500);
      if (/warn\((?:[^()]|\([^()]*\))*'info'/.test(row)) return true;
      at = mainSrc.indexOf(needle, at + 1);
    }
    return false;
  };
  const lost = must.filter(([s]) => !hit(s)).map(([, why]) => why);
  ok(lost.length === 0, `好消息确实带上了 info 语气（漏：${lost.join('、') || '无'}）`);
}

// 提示条不许把长句吃掉（2026-11-28 00:5x 变体 1 诊断 → 同轮第 2 段收口）。
// 病根：`#warnPill` 是 nowrap + ellipsis，320 屏可用 262px / 430 屏 364px，而实测 9 条告警
// 超 320 预算、4 条连 430 都装不下（「存档读不出来」643px、「塔顶的账」506px）——
// 被切掉的多半是交代下一步的那半句（「只能从新的一局开始」「零点换下一座」）。
// 修法：放开换行 + `width: max-content` + 行数上限。**max-content 是必需的**：
// `left:50%` + 固定定位的收缩宽度只有半屏（320 屏 = 160px），少了它换行会先在 160px 处折。
// 契约三条：能换行 / 宽度交给 max-width 而不是半屏 / 吐司让位量 ≥ 提示条最大高度（否则压住末行）。
{
  const blk = (cssSrc.match(/#warnPill\s*\{[^}]*\}/) || [''])[0];
  ok(/white-space:\s*normal/.test(blk), '提示条允许换行（nowrap + ellipsis 会把长句切在半句上）');
  ok(/width:\s*(?:-webkit-)?max-content/.test(blk) && /max-width:\s*min\(/.test(blk),
    '宽度写 max-content 再交给 max-width（少了 max-content 只按半屏折行）');
  const clamp = Number((blk.match(/-webkit-line-clamp:\s*(\d+)/) || [])[1] || 0);
  // line-height 是 1.5 这种无单位倍数，必须先乘字号才是像素——上一版直接当 px 用，
  // 算出的最大高度只有 32px，于是「吐司让位 52px 也够」这条断言静默放行（变异验不出来）。
  const lhRaw = Number((blk.match(/line-height:\s*([\d.]+)/) || [])[1] || 0);
  const fs = Number((cssSrc.match(/--fs-aux:\s*(\d+)px/) || [])[1] || 0);
  const lh = lhRaw <= 3 ? lhRaw * fs : lhRaw;
  const top = Number((blk.match(/top:\s*(\d+)px/) || [])[1] || 0);
  const pad = (blk.match(/padding:\s*([\d.]+)px\s+([\d.]+)px/) || []);
  const padV = pad.length ? Number(pad[1]) * 2 + 2 : 0;   // 上下 padding + 1px 上下边框
  const maxH = top + clamp * lh + padV;
  const toastY = Number((cssSrc.match(/#warnPill\.show\s*~\s*#toast\.show\s*\{[^}]*translate\(-50%,\s*(\d+)px\)/) || [])[1] || 0);
  ok(clamp >= 2 && clamp <= 3, `提示条行数上限在 2–3 行（现 ${clamp || '缺'}——再多就盖住顶栏）`);
  ok(toastY >= maxH + 8,
    `成就吐司的让位量 ≥ 提示条最大高度 + 8（现 ${toastY}px，算得 ${Math.round(maxH)} + 8；不足就压住末行）`);

  // 时长档位必须跟得上行数（2026-11-28 06:5x 加练·游戏性焦点B）。
  // 病根：`readMs` 是两档 3200/4800，分界 26 字——那是**单行**时代量的（430 屏一行约 26 字）。
  // 00:5x 把提示条放开到三行之后，瓶颈屏变成 320（262px / 12px 字号 = 一行 21 字、两行 42、三行 63），
  // 而最长那句「存档读不出来…只能从新的一局开始」49 字要占满三行，仍只拿 4.8 秒＝10 字/秒。
  // 契约：三档单调 / 分界单调 / 第三档线 = 瓶颈屏两行、且不超过三行容量（超了＝给了时间也读不到）。
  const tier = mainSrc.match(/const READ_SHORT\s*=\s*(\d+),\s*READ_MID\s*=\s*(\d+),\s*READ_LONG\s*=\s*(\d+);/);
  const bounds = mainSrc.match(/READ_MID_CHARS\s*=\s*(\d+),\s*READ_LONG_CHARS\s*=\s*(\d+);/);
  ok(!!tier, '时长的三档常数写在一处（READ_SHORT / READ_MID / READ_LONG）');
  if (tier) {
    const [s, mid, l] = [Number(tier[1]), Number(tier[2]), Number(tier[3])];
    ok(s < mid && mid < l, `三档时长单调递增（现 ${s} / ${mid} / ${l}）`);
    // 只看「第三档常量在函数体里被引用」，不再钉死三元表达式的写法：
    // 2026-12-08 起长句按 120ms/字线性放宽（封顶 6600 只够读 55 字），实现换成 if-return，
    // 语义没变（长句仍拿第三档或更久），旧正则会因为写法变了而假红。
    const readMsBody = (mainSrc.match(/const readMs = \(text\) => \{([\s\S]*?)\n  \};/) || [])[1] || '';
    ok(/READ_LONG_CHARS/.test(readMsBody) && /READ_LONG\b/.test(readMsBody),
      '第三档真的被 readMs 用上（只定义不引用＝长句仍是 4.8 秒）');
  }
  ok(!!bounds, '两处分界写在一处（READ_MID_CHARS / READ_LONG_CHARS）');
  if (bounds) {
    const midC = Number(bounds[1]), longC = Number(bounds[2]);
    ok(midC > 0 && longC > midC, `分界单调（现 ${midC} / ${longC}）`);
    // 320 屏是瓶颈：max-width 92vw = 294px，减左右 padding 32px → 262px，按 12px 字号一行 21 字。
    const perLine = Math.floor((294 - 32) / fs);
    ok(clamp * perLine >= longC,
      `第三档线 ≤ 三行装得下的字数（三行 ${clamp * perLine} 字 / 分界 ${longC} 字；超了就是给了时间也读不到）`);
    ok(longC >= perLine * 2 - 2,
      `第三档线贴着瓶颈屏的两行（两行 ${perLine * 2} 字 / 分界 ${longC} 字；再低就把两条就够的句子也拖成 6.6 秒）`);
    // 楼层卡的 tip 走同一个 readMs。2026-12-08 经典导入后 tip 重写为分层长句（跨三档，
    // ui-test 要量「时长随字数分档」），旧断言「必须全在一二档」的前提已作废。
    // 守的是更重要的一条：字数不能长到一屏装不下（320 屏三行 63 字，留余量到 120）。
    const dataSrc2 = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8');
    const tipLens = Array.from(dataSrc2.matchAll(/tip:\s*'([^']*)'/g)).map((m) => [...m[1]].length);
    ok(tipLens.length > 0 && Math.max.apply(null, tipLens) <= 120 && Math.min.apply(null, tipLens) > 0,
      `楼层卡 tip 字数有上界且都非空（${tipLens.length} 条 / 最长 ${tipLens.length ? Math.max.apply(null, tipLens) : '缺'} 字 / 上限 120 字——再长一屏装不下）`);
  }
}

// 顶部两个浮层的隐藏态必须与「自身高度」挂钩（2026-11-28 加练·游戏性焦点A）。
// 病根：`#warnPill` 写死 translateY(-60px)、`#toast` 写死 -96px，而盒高跟着文案走——
// 提示条放开三行后 2 行长句（52px 高）隐藏态还剩 4px 红边常驻屏顶；吐司遇上三行长文案
// 在 320 屏要留 64px 卡片（文案不清空就一直挂着）。实测三档屏都是这个数，此前没人量过。
// 契约：隐藏态用 calc(-100% - Npx)、N ≥ top（否则下边缘落在 0 以下不了），显示态仍是 0。
// 动态读数由 `tools/pill-geom-check.html`（regress 里 320/430 两档）守着，这里守源码形态。
{
  const blocks = {
    提示条: (cssSrc.match(/#warnPill\s*\{[^}]*\}/) || [''])[0],
    吐司: (cssSrc.match(/#toast\s*\{[^}]*\}/) || [''])[0],
  };
  for (const [name, blk] of Object.entries(blocks)) {
    const m = blk.match(/transform:\s*translate\(-50%,\s*calc\(-100%\s*-\s*([\d.]+)px\)\)/);
    const top = Number((blk.match(/top:\s*([\d.]+)px/) || [])[1] || 0);
    ok(!!m, `${name}的隐藏态按自身高度退场（写死像素平移会随文案变长而露出半截）`);
    ok(!!m && Number(m[1]) >= top,
      `${name}隐藏态的退让量 ≥ top（现 ${m ? m[1] : '缺'}px / top ${top}px——小于 top 就关不干净）`);
    ok(!/transform:\s*translate\(-50%,\s*-\d+px\)/.test(blk),
      `${name}的隐藏态不许退回固定像素（-60px / -96px 都是「刚好够当时那版文案」）`);
  }
  const showPill = (cssSrc.match(/#warnPill\.show\s*\{[^}]*\}/) || [''])[0];
  const showToast = (cssSrc.match(/#toast\.show\s*\{[^}]*\}/) || [''])[0];
  ok(/translate\(-50%,\s*0\)/.test(showPill), '提示条的显示态仍是原位（换写法会把回执推歪）');
  ok(/translate\(-50%,\s*0\)/.test(showToast), '吐司的显示态仍是原位');
}

// 剪贴板出口只有一份、且防住「挂起」（2026-11-27 加练 社交）。
// 病根：挑战码/挑战链接/结算分享走 `copyText`（异步写 + 拒绝兜底，**没有超时**），
// 导出 JSON 自己另写了一份（异步写 + 350ms 超时 + execCommand）——两份实现，只有后者防住
// 「writeText 既不 resolve 也不 reject」：iOS WKWebView 在非用户手势 / 权限被拒又没弹窗时
// promise 会一直挂着，按钮文案永远不变、日志和提示条都不动 = 手机上「点了没反应」，
// 而这是把成绩发出去的唯一入口。真机探针实测：摘掉超时后按钮停在「复制」、提示条为空。
{
  const writeSites = (mainSrc.match(/\.writeText\(/g) || []).length;
  ok(writeSites === 1, `异步剪贴板只有一处调用点（现 ${writeSites} 处——多出来的那份就是漏了兜底的那份）`);
  const m = mainSrc.match(/const CLIP_TIMEOUT = (\d+);/);
  ok(!!m && Number(m[1]) > 0 && Number(m[1]) <= 1000,
    `剪贴板超时有明确上限（CLIP_TIMEOUT = ${m ? m[1] : '缺'}ms，取值域 (0,1000]）`);
  const fnAt = mainSrc.indexOf('function writeClipboard(');
  const fn = fnAt < 0 ? '' : mainSrc.slice(fnAt, fnAt + 1200);
  ok(/setTimeout\(\(\) => done\(\(\) => tryFallback\(ok\)\), CLIP_TIMEOUT\)/.test(fn),
    '超时到点必须落到 execCommand 兜底（只 reject 不超时 = WKWebView 上照样没反应）');
  ok(/writeClipboard\(t, ok, fail\)/.test(mainSrc) && /writeClipboard\(JSON\.stringify\(rows\)/.test(mainSrc),
    '挑战码与导出两条出口都走这一处（不许再长出第二份实现）');
  ok(/function fallbackCopy\(text\)/.test(mainSrc) && /return ok;/.test(mainSrc),
    '兜底层返回布尔、不自己 warn（否则同一次失败出两条提示）');
}

// ---------- 2026-11-27 21:2x 自检（第 5 / 6 面各一条，都是「同一事实写了两份、改一份就漂」这一类）----------
// 第 6 面 · 死数据：`chapters[].blurb` 四段章首短文零引用（全库没有一处读 `.blurb`），章首真正上屏的是
// story.js 的 ch2/ch3/ch4 对白；其中第一章那段还把公主写成「名册上第九道刻痕」，与墨妖的「第九个」打架。
// 判据现算：章节数据的每个字段都必须在 js/ 里被读到——白写的叙事文本比没写更坏，下一个人会照它写台词。
{
  const fs = require('fs');
  const path = require('path');
  const jsDir = path.join(__dirname, '..', 'js');
  const srcAll = fs.readdirSync(jsDir)
    .filter((f) => f.endsWith('.js') && f !== 'data.js')
    .map((f) => fs.readFileSync(path.join(jsDir, f), 'utf8'))
    // 校验器也算「有人读」：`bossFloor` 只被 check.js 用来验「Boss 站在该章最后一层」，那是正当用途。
    .concat([fs.readFileSync(path.join(__dirname, 'check.js'), 'utf8')]).join('\n');
  const dead = Object.keys(GD.chapters[0]).filter((k) => srcAll.indexOf('.' + k) < 0);
  ok(dead.length === 0, `章节字段都有人读（白写的：${dead.join('、') || '无'}）`);
}

// ---------- 2026-11-30 加练·叙事：剧情屏必须「有挂载点」，锚点必须按塔派生 ----------
// 背景：46 层重排后 `s.floor === 12` 这类绝对索引指向了别的塔（第 12 层＝灰塔末层），
// 长明在第二枚齿的门口念「你带下来几道锁」；而长明的五个幽灵屏只认地图上的 `G` 格，
// 46 张新图一枚 `G` 都没有 ⇒ 五屏全成了「写了没播」。两条闸门各守一边。
{
  const fs = require('fs');
  const path = require('path');
  const mainSrc2 = fs.readFileSync(path.join(__dirname, '..', 'js', 'main.js'), 'utf8');
  // ① 地图上没有 `G` 时，幽灵五屏必须由楼层锚点接住（写了没播 = 白写）
  const ghostOnMap = GD.floors.some((f) => (f.map || []).join('').indexOf('G') >= 0);
  const orphan = ['candle1', 'candle3', 'candle4', 'candle5'].filter((k) => mainSrc2.indexOf(`'${k}'`) < 0);
  ok(ghostOnMap || orphan.length === 0,
    `长明的幽灵屏都有挂载点（46 张图无 G 时须由楼层锚点接住；没人接的：${orphan.join('、') || '无'}）`);
  // ② 锚点块里不许再出现绝对层号（s.floor === 3 / === 12 …）——一律 at('<塔id>', <塔内层号>)
  const at = mainSrc2.indexOf('章节入口 + 关键剧情');
  // 2026-12-12 05:2x：原来是写死的 3200 字窗口，锚点块里加两段注释就把 `main:20:core` 挤出了窗口
  // ⇒ 判据报「锚点缺失」，可锚点明明在（同族：任何写死的跨度都会随注释增长失效）。放宽到 8000。
  const block = at < 0 ? '' : mainSrc2.slice(at, at + 8000);
  ok(block.length > 0 && !/s\.floor === \d/.test(block), '剧情锚点按「塔 + 塔内层号」派生，不写绝对层号');
  // ③ 锚点表本身：每一屏都要落在真实存在的塔内层，且这一层在那一座塔里（不是别的塔的第 18 层）
  const ANCHORS = [
    ['rust', 4, 'ch2'], ['ash', 2, 'ch3'], ['ash', 5, 'candle2'],
    ['bell', 4, 'bellCount'],
    ['main', 1, 'candle1'], ['main', 11, 'candle4'], ['main', 15, 'candle3'],
    ['main', 17, 'candle5'], ['main', 18, 'ch4'], ['main', 20, 'core'],
  ];
  const bad = ANCHORS.filter(([id, p, key]) => {
    const tw = GD.towers.filter((t) => t.id === id)[0];
    const keySeen = block.indexOf(`'${key}'`) >= 0 || block.indexOf(`S.${key}`) >= 0;
    return !tw || p > tw.floors.length || block.indexOf(`at('${id}', ${p})`) < 0 || !keySeen;
  });
  ok(bad.length === 0, `剧情锚点表齐备且落在真实层号（缺/错：${bad.map((x) => x.join(':')).join('、') || '无'}）`);
  const dupFloor = ANCHORS.length - new Set(ANCHORS.map(([id, p]) => id + p)).size;
  ok(dupFloor === 0, '一屏一处，没有两块剧情挤在同一层（挤了就会串成一长串朗读）');
  // ④ 每座塔至少一屏剧情。钟塔 13 层（全塔 28%）此前只有进塔那一屏，中段十二层零叙事——
  // 「少写一屏」不是错误，只是没有人写，所以没有任何闸门会红。按塔点名，缺哪座报哪座。
  const noScreen = GD.towers.map((t) => t.id).filter((id) => !ANCHORS.some(([tid]) => tid === id));
  ok(noScreen.length === 0, `每座塔至少一屏剧情（不含进塔/Boss 屏；缺：${noScreen.join('、') || '无'}）`);
}
// 第 5 面 · 同一阈值的第二份：余烬单价有唯一常量 EMBER_KILL_STEP，但三条余烬环的 desc 是手写字符串。
// 常量 10→8 时真值会变、三张卡上的数字纹丝不动，玩家按卡面算账就永远算不平。两边现算再比。
{
  const step = Number((viewSrc.match(/EMBER_KILL_STEP\s*=\s*(\d+)/) || [])[1]);
  const emberIds = Object.keys(GD.rings).filter((id) => GD.rings[id].cat === 'ember');
  const wrong = emberIds.filter((id) => {
    const m = (GD.rings[id].desc || '').match(/每击败 (\d+) 只/);
    return m && Number(m[1]) !== step;
  });
  ok(step > 0 && emberIds.length >= 3, `余烬环 ${emberIds.length} 条、击杀单价 ${step} 只一点（两边都从源码现算）`);
  ok(wrong.length === 0, `余烬环说明里的单价与常量一致（不一致：${wrong.join('、') || '无'}）`);
}

// ---------- 2026-11-27 22:5x 加练·游戏性焦点D：「画面特效：减弱」只做了半件 ----------
// 设置里那一行承诺的是**整屏**特效，而 `REDUCED()` 此前只关得住棋盘粒子（Renderer.burst/freeze）；
// CSS 的循环动效（火光呼吸 / 双雾对漂 / 星点闪 / 立绘光圈 / 灯闪）只有 OS 媒体查询一条入口，
// 于是玩家点了「减弱」，屏上照样全在动。现在两条入口给同一份效果：媒体查询那段 + `html.fx-low` 那段。
// 名单抄成了两份（CSS 没法把媒体查询和类选择器写成一个表），所以必须有闸门现算比对。
{
  // 注释里也会出现类名（「给 <html> 挂 .fx-low」「.bd-* 那串」），先剥注释再量，否则量的是说明文字
  const css = cssSrc.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [];
  {
    const tag = '@media (prefers-reduced-motion: reduce)';
    let i = 0;
    for (;;) {
      const at = css.indexOf(tag, i);
      if (at < 0) break;
      let k = css.indexOf('{', at), depth = 0, end = -1;
      for (; k < css.length; k++) {
        if (css[k] === '{') depth++;
        else if (css[k] === '}' && --depth === 0) { end = k; break; }
      }
      blocks.push(css.slice(at, end + 1));
      i = end + 1;
    }
  }
  ok(blocks.length >= 3, `减弱动效的媒体查询块 ${blocks.length} 段（<3 说明有人把整块删了）`);
  const clsOf = (txt) => {
    const set = new Set();
    (txt.match(/\.[A-Za-z][A-Za-z0-9_-]*/g) || []).forEach((c) => {
      const n = c.slice(1);
      if (n !== 'fx-low') set.add(n); // 开关类自己不算「被关掉的动效」
    });
    return set;
  };
  const mediaSet = clsOf(blocks.join('\n'));
  const fxSet = clsOf((css.match(/[^{}]*html\.fx-low[^{}]*\{/g) || []).join('\n'));
  const missingInFx = [...mediaSet].filter((c) => !fxSet.has(c));
  const extraInFx = [...fxSet].filter((c) => !mediaSet.has(c));
  ok(missingInFx.length === 0, `游戏内开关停得下媒体查询停的全部动效（漏：${missingInFx.join('、') || '无'}）`);
  ok(extraInFx.length === 0, `游戏内开关不多停（多：${extraInFx.join('、') || '无'}）`);
  // 开关本身：一处实现、两个时机（页面装载 + 每次改设置）
  ok((mainSrc.match(/classList\.toggle\('fx-low'/g) || []).length === 1,
    '挂类只有一处实现（不许第二份各写一遍）');
  ok(/const applyFxClass = \(\) =>[^\n]*\n\s*applyFxClass\(\);/.test(mainSrc),
    '页面一装载就按存档里的 fx 挂类（否则要打开一次设置才生效）');
  ok(/function refreshCfg\(\) \{\n\s*applyFxClass\(\);/.test(mainSrc),
    '改「画面特效」当场生效（开关只在 refreshCfg 里同步）');
}

// ---------- 图鉴小传：叙事碎片必须能重读（2026-11-28 加练·叙事） ----------
{
  const vm = require('vm');
  const ctx = { console };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(storySrcTop, ctx);
  vm.runInContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8'), ctx);
  const ST = ctx.window.STORY;
  const DD = ctx.window.GAME_DATA;
  const relicIds = Object.keys(DD.relics);
  const noteOf = (id) => (ST.relicNote && ST.relicNote[id]) || '';
  const loreOf = (id) => {
    const l = ST.relicLore && ST.relicLore[id];
    return (l && l[0] && l[0][1]) || '';
  };
  const silent = relicIds.filter((id) => !noteOf(id) && !loreOf(id));
  ok(silent.length === 0, `每件遗物在图鉴里都有一句可读的来历（哑的：${silent.join('、') || '无'}）`);
  // `relicLore` 是「捡到就播」，`relicNote` 是图鉴专用。两张表要是重叠，同一段会在拾取时念两遍。
  const dup = Object.keys(ST.relicNote || {}).filter((id) => ST.relicLore && ST.relicLore[id]);
  ok(dup.length === 0, `图鉴专用小传不许与拾取演出重叠（重叠：${dup.join('、') || '无'}）`);
  const orphan = Object.keys(ST.relicNote || {}).filter((id) => relicIds.indexOf(id) < 0);
  ok(orphan.length === 0, `图鉴小传的键必须都是真遗物（野键：${orphan.join('、') || '无'}）`);
  // 图鉴详情确实把小传挂上去了，且只在「已获得」时（没拿到的卡片不许剧透碎片）
  ok(/function relicNoteOf\(id\)/.test(mainSrc), '遗物小传读取只有一处实现（relicNoteOf）');
  ok(/function ringNoteOf\(id\)/.test(mainSrc), '锁环小传读取只有一处实现（ringNoteOf）');
  ok(/const lore = on \? \(kind === 'relic' \? relicNoteOf\(id\) : ringNoteOf\(id\)\) : ''/.test(mainSrc),
    '图鉴详情两种藏品都带小传，且只在已获得时（未获得不剧透）');
  ok(/if \(lore\) renderRich\(box\.querySelector\('\.cd-lore'\), lore\)/.test(mainSrc),
    '小传写进 .cd-lore（走富文本，不把星号原样漏出来）');
  // 数据层：小传的长度要装得进详情条的窄列（360 宽下 cd-main 约 200px，按 fs-tag 每行 ~13 字）
  const long = relicIds.filter((id) => noteOf(id) && noteOf(id).length > 64);
  ok(long.length === 0, `图鉴小传不超过 64 字（超长：${long.join('、') || '无'}）`);

  // ---- 锁环小传（2026-11-28 加练·叙事）：与遗物同一把尺子 ----
  const ringIds = Object.keys(DD.rings);
  const rnote = (id) => (ST.ringNote && ST.ringNote[id]) || '';
  const ringSilent = ringIds.filter((id) => !rnote(id));
  ok(ringSilent.length === 0,
    `${ringIds.length} 枚锁环在图鉴里都有一句可读的来历（哑的：${ringSilent.join('、') || '无'}）`);
  const ringOrphan = Object.keys(ST.ringNote || {}).filter((id) => ringIds.indexOf(id) < 0);
  ok(ringOrphan.length === 0, `锁环小传的键必须都是真锁环（野键：${ringOrphan.join('、') || '无'}）`);
  const ringLong = ringIds.filter((id) => rnote(id).length > 64);
  ok(ringLong.length === 0, `锁环小传不超过 64 字（超长：${ringLong.join('、') || '无'}）`);
  // 40 句全用「环上」开头就是同一句换了数值 ⇒ 开头四字必须各自唯一（模板句检测）
  const heads = {};
  ringIds.forEach((id) => { const h = rnote(id).slice(0, 4); (heads[h] = heads[h] || []).push(id); });
  const dupHead = Object.keys(heads).filter((h) => heads[h].length > 1);
  ok(dupHead.length === 0,
    `锁环小传开头不许撞车（撞：${dupHead.map((h) => `${h}→${heads[h].join('/')}`).join('、') || '无'}）`);
  // 小传不许就是 desc（那样等于把数值抄一遍，还占一行）
  const echoDesc = ringIds.filter((id) => rnote(id) === (DD.rings[id].desc || ''));
  ok(echoDesc.length === 0, `锁环小传不许照抄 desc（照抄：${echoDesc.join('、') || '无'}）`);
  // 颜色不许降到 --dim：这一行的全部意义就是被读到
  const loreRule = (cssSrc.match(/\.col-detail \.cd-lore \{[^}]*\}/) || [''])[0];
  ok(loreRule.length > 0, '小传有独立样式（.cd-lore）');
  ok(/color: var\(--muted\)/.test(loreRule) && !/color: var\(--dim\)/.test(loreRule),
    '小传颜色留在正文档（--muted），不降到 --dim');
  // 整幅一行：挤进 cd-main 的窄列会折成六行、一行七字（360 宽实测 133px）
  ok(/flex-basis: 100%/.test(loreRule), '小传整幅占一行，不与规则列并排');
  ok(/\.col-detail \{[^}]*flex-wrap: wrap/.test(cssSrc), '详情条允许换行（否则 flex-basis 不生效）');
}

// ---------- 台词不许跨段复读（2026-11-28 自检·叙事） ----------
// 第 6 层 afterJu 与锁芯 afterChoiceTrue 里炎魔那句「八十年了。谢谢你，第九个。」曾一字不差，
// 真结局线上玩家 10 分钟内听同一句两遍，而第二次恰是情感最高的一拍。
// 允许的重复只有「互斥变体」：princessPlain / princessPlainSword 两条按 flags 二选一，永远只播一条。
{
  const DUP_OK = ['princessPlain', 'princessPlainSword'];
  const seen = new Map();
  let sec = '?';
  storySrcTop.split(/\r?\n/).forEach((ln) => {
    const h = ln.match(/^  ([A-Za-z0-9_]+):/);
    if (h) sec = h[1];
    const r = /'([^'\\]{6,})'/g;
    let g;
    while ((g = r.exec(ln))) {
      if (!/[\u4e00-\u9fa5]/.test(g[1])) continue;
      if (!seen.has(g[1])) seen.set(g[1], []);
      seen.get(g[1]).push(sec);
    }
  });
  const badDup = [...seen].filter(([, ss]) => ss.length > 1 && !ss.every((x) => DUP_OK.indexOf(x) >= 0));
  ok(badDup.length === 0, `台词不跨段复读（复读：${badDup.map(([t]) => t.slice(0, 10)).join(' / ') || '无'}）`);
}

// ---------- 锁匠的称呼：战前用塔里的活计名，打完才用真名（2026-12-03 全塔对白复核）----------
// 口径来自 data.js 的命名注释：「name 是塔给的活计名（锁上的称呼），打完他才会用自己的名字说话」。
// 这条规则此前**没有任何闸门**，全塔对白复核时我就把它改反了（把 bossDuo 的说话人写成「看钟的」，
// 而战后 afterDuo 才是「看钟的」）。四位锁匠各钉一对：战前段只用活计名，战后段只用真名。
{
  const vmS = require('vm'), fsS = require('fs'), pthS = require('path');
  const wS = {};
  vmS.runInNewContext(fsS.readFileSync(pthS.join(__dirname, '..', 'js', 'story.js'), 'utf8'), { window: wS });
  const ST = wS.STORY || {};
  const PAIRS = [['bossYan', '墨妖', 'afterYan', '抄名的'],
    ['bossJu', '魔王', 'afterJu', '守炉的'],
    ['bossDuo', '钟妖', 'afterDuo', '看钟的'],
    ['bossHeng', '碑魔', 'afterHeng', '刻碑的']];
  const bad = [];
  PAIRS.forEach(([pre, preName, post, postName]) => {
    const spoken = (k) => (ST[k] || []).filter((r) => Array.isArray(r) && r[0]).map((r) => r[0]);
    if (spoken(pre).some((w) => w !== preName)) bad.push(pre + ' 战前用了真名');
    if (spoken(post).some((w) => w !== postName)) bad.push(post + ' 战后用了活计名');
    if (!spoken(pre).length || !spoken(post).length) bad.push(pre + '/' + post + ' 没有说话人');
  });
  ok(bad.length === 0, `锁匠称呼：战前活计名 / 战后真名（错：${bad.join(', ') || '无'}）`);
}

// ---------- 长明的自我介绍必须跟着「玩家第一次听见他」的位置（2026-11-29 加练·叙事）----------
// 多塔改造换了玩家路径：新局从锈塔起，主塔要三枚齿全拔才开 ⇒ 玩家第一次听见长明是在
// 锈塔门口（towerRust），不是主塔门厅（candle1，全塔第 10 层）。此前「站住。……活的」与
// 「我叫长明」还留在门厅：他在三座齿塔里说了九层的话，玩家从没被告知他是谁，等到门厅那句
// 自我介绍时两人已经同行九层。契约三条：①先开口那一段必须自报家门（且只有一份）；
// ②门厅那一段不许再报一次（那是重逢，得明说「又见面」）；③旁白开场保留在锈塔第一句
// （玩家先看见的是塔群，不是人）。
{
  const vm2 = require('vm');
  const ctx2 = { console };
  ctx2.window = ctx2;
  vm2.createContext(ctx2);
  vm2.runInContext(storySrcTop, ctx2);
  const S2 = ctx2.window.STORY;
  const flat2 = (arr) => (arr || []).map((x) => (Array.isArray(x) ? x[1] : x)).join('');
  const rustTxt = flat2(S2.towerRust), hallTxt = flat2(S2.candle1);
  ok(/就管叫我精灵/.test(rustTxt), '精灵第一次开口（锈塔门口）就交代称呼');
  ok((storySrcTop.match(/就管叫我精灵/g) || []).length === 1, '「就管叫我精灵」全库只有一份（第二份就是两处介绍）');
  ok(/又见面/.test(hallTxt) && !/就管叫我精灵/.test(hallTxt), '主塔门厅是重逢，不再自报称呼');
  const firstRust = (S2.towerRust || [])[0];
  ok(Array.isArray(firstRust) && !firstRust[0], '锈塔那一段从旁白起手（玩家先看见塔群，不是人）');
  // 人数守恒的另一面：这一屏是玩家第一次还动不了的时候读的，每多一句就多约 4 秒首动词时间。
  // 上限 5 句＝开局最长的单人段落，再多就该并句或挪到塔门厅（那里已经在走了）。
  ok((S2.towerRust || []).length <= 5, `开局第一段 ≤5 句（实测 ${(S2.towerRust || []).length} 句）`);
}

// ---------- 「塔印」这个词只留给结算：塔门给的印直接报名字（2026-11-28 叙事加练 / 2026-12-01 改口）----------
// 矮塔走通发的那枚成长印（锈印/灰印/钟印，加攻/防/上限）与 sealOf 的四档评价
// （粗印/留名/守灯/无痕，只看这一局做到了什么）在 2026-11-28 之前**都叫「塔印」**：
// 塔群面板的印记行、塔门结算横幅、结算页的 label 同字不同义，玩家没法从字面分出哪个是哪个，
// 「下一枚塔印还差什么」还会被读成「下一座矮塔」。
// 2026-12-01 起连「齿印」这个总称也不要了（用户：「不要选齿这种说法了」）——横幅直接报印的名字，
// 面板那一行标题写去处（带进下一座塔），结算那一套独占「塔印」。
ok(mainSrc.indexOf('获得「') >= 0 && mainSrc.indexOf('获得塔印') < 0, '塔门结算直接报印的名字，不再叫「塔印」');
ok(mainSrc.indexOf('还带着') >= 0 && mainSrc.indexOf('塔印还在') < 0, '重走一座塔的回执也报名字（「锈印」还带着）');
ok(/towerMarks[\s\S]{0,140}<span>带进下一座塔<\/span>/.test(mainSrc), '塔群面板的印记行标题＝带进下一座塔');
// 塔门横幅一句话里原先套着两个冒号：「获得齿印「⚙ 锈印」：下一座塔起始：攻 +2 / 防 +2 / 上限 +150」。
// 数值改成直读 mark 的字段——desc 是文档口径（含「下一座塔起始：」这个前缀），拼进句子就会双冒号，
// 而且「下一座塔起始」在塔群面板上说本身就是废话。
ok(/获得「\$\{r\.mark\.emoji\} \$\{r\.mark\.name\}」 · 攻 \+\$\{r\.mark\.atk\}/.test(mainSrc),
  '塔门横幅的数值直读 mark 字段（攻/防/上限），不再拼 desc');
{
  const dataSrcT = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8');
  ok(dataSrcT.indexOf('通关只带走一枚「印记」') >= 0 && dataSrcT.indexOf('通关只带走一枚「塔印」') < 0,
    'data.js 的塔群结构约定也不用「塔印」（下一轮改塔的人先读到它）');
}

// ---------- 同一条事实只许一种说法（跨章比对出来的三处，2026-11-28）----------
// ① 钟的停摆次数：钟齿（第 9 层守门）说「主塔的钟停过一次。停的那一格，就是现在」，
//    而钟妖（第 9 章锁匠）原写「钟停过三次」——两个说话人各报一套数，且钟妖上一句
//    刚说「八十年，一次也没漏过」。现在钟妖只说「三个人想砸钟」，停摆次数由当事人独占。
ok(storySrcTop.indexOf('停过三次') < 0, '钟妖不再说「钟停过三次」（与钟齿的「停过一次」冲突）');
ok(storySrcTop.split('停过一次').length - 1 === 1, '「钟停过一次」只有钟齿这一处（唯一信源）');
// ② 齿塔战报与旁白复读：旧版 data.js 的锈齿战报写「塔门松了半寸」，afterRust 旁白也写「松了半寸」，
//    同一句同一屏说两遍；战报现在只报本层事实（齿槽空了），「松」交给墙里那一声。
{
  const dataSrcT2 = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8');
  ok(dataSrcT2.indexOf('塔门松了半寸') < 0, '战斗战报不再复读旁白的「松了半寸」');
}
ok(storySrcTop.indexOf('又松了一寸') < 0, '松的刻度一条线（半寸 → 又半寸 → 锁开），不许半寸之后跳一寸');

// ---------- 叙事文本与机制/数据的对账（2026-11-29 加练·叙事）----------
// 这一族此前完全没有闸门：code-test 对 story.js 的断言全是「唯一性 / 存在性」（自我介绍只有一份、
// 「停过三次」零命中、台词不跨段复读），**没有一条断「文本说的和机制做的是同一件事」**。
// 本轮两处缺陷都是这一类，且都只能靠人读出来：①拔完齿长明说「不是力气，是塔记住你的那一点」，
// 而紧跟这一屏的塔门横幅写着「攻 +2 / 防 +2 / 上限 +150」——同一屏两句话互斥；②三座齿塔是
// 玩家的前九层（占全流程四成），两个结局此前一个字都没回过它们，灰塔「烧掉的名字」这条母题
// 反面更是零回收。断言读的是**执行后的 STORY 对象**（注释不算台词），故注释里可以放心写原句。
{
  const vm3 = require('vm');
  const ctx3 = { console };
  ctx3.window = ctx3;
  vm3.createContext(ctx3);
  vm3.runInContext(storySrcTop, ctx3);
  const S3 = ctx3.window.STORY;
  const flat3 = (arr) => (arr || []).map((x) => (Array.isArray(x) ? x[1] : x)).join('');
  ok(!/不是力气/.test(flat3(S3.afterRust)),
    '走通后的台词不说「不是力气」（齿印＝攻 +2 / 防 +2 / 上限 +150，横幅同一屏就写着）');
  ok(/矮塔/.test(S3.endingPlain.body), '冷结局回过三座齿塔（此前两个结局一个字没提它们）');
  ok(/灰/.test(S3.endingTrue.body), '真结局回过灰塔「烧掉的名字」（本作母题的反面）');

  // ---------- 六道锁 / 三座锚：矮塔不是「三道锁」（2026-12-15 07:0x 加练·叙事）----------
  // 手记写明「锁身在上，六道锁；锚在脚下，就是塔基那三座矮塔——锁有名字守着，锚没有」，
  // 而三座矮塔的进塔/走通台词停在 3 锁旧世界（砚/炬/铎），把矮塔说成「三道锁」还报
  // 「三道锁都开了」：首局先听见「三道锁」（towerRust 首局不播，钟塔那句是首局第一次讲塔群），
  // 到了碑魔/手记又听见「六道锁」，两套数在同一个玩家耳朵里打架，塔群的门也被错认成锁。
  // ① 全部玩家可见台词（STORY 的执行结果，注释不算）不许出现「三道锁」
  //    （「第三道锁」是打铁的那一把，合法——判据看前面有没有「第」）
  const allText = (v) => {
    if (typeof v === 'string') return [v];
    if (Array.isArray(v)) return v.reduce((a, x) => a.concat(allText(x)), []);
    if (v && typeof v === 'object') return Object.keys(v).reduce((a, k) => a.concat(allText(v[k])), []);
    return [];
  };
  const hits = Object.keys(S3).filter((k) => allText(S3[k]).some((s) => /(^|[^第])三道锁/.test(s)));
  ok(hits.length === 0, `STORY 全体台词不再把三座矮塔说成「三道锁」（命中：${hits.join('、') || '无'}）`);
  // ② 钟塔两屏说的是矮塔与主塔的门（与 engine 的「三座矮塔还没走通，主塔的门不认你」同一口径）
  ok(/三座矮塔/.test(flat3(S3.towerBell)) && /主塔的门/.test(flat3(S3.towerBell)),
    '钟塔进塔句说的是三座矮塔 / 主塔的门（不再报三道锁）');
  ok(/三座矮塔都走通了/.test(flat3(S3.afterBell)), '钟塔走通句说的是三座矮塔都走通了（不是三道锁都开）');
  // ③ 同一个数两处一致：塔群开场的锁数必须等于手记里的锁数（手记改数，开场那句跟着红）
  const jr = flat3(S3.journal);
  const numAfter = (t) => {
    const m = t.match(/([一二三四五六七八九十]+)道锁/);
    return m ? m[1] : '';
  };
  const jn = numAfter(jr), rn = numAfter(flat3(S3.towerRust));
  ok(!!jn && jn === rn, `塔群开场的锁数＝手记的锁数（手记「${jn || '?'}道锁」/ towerRust「${rn || '?'}道锁」）`);
  ok(/锚在脚下/.test(jr) && /三座矮塔/.test(jr) && /锚没有/.test(jr),
    '手记仍写明三座矮塔是锚、锚没有名字（改了这句，上面两条跟着重写）');
  // ④ data.js 的怪战中台词同一把尺（钟齿那句「三道锁都开了」是同一处的第二个副本）
  {
    const vmD = require('vm'), wdm = {};
    vmD.runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: wdm });
    const mon = (wdm.GAME_DATA || {}).monsters || {};
    const badM = Object.keys(mon).filter((ch) => (mon[ch].midLines || [])
      .some((ln) => /(^|[^第])三道锁/.test((ln.title || '') + (ln.text || ''))));
    ok(badM.length === 0, `数据的怪战中台词不再说「三道锁」（命中：${badM.join('、') || '无'}）`);
    ok(!!(mon['9'] && (mon['9'].midLines || []).some((ln) => /三座门都推开了/.test(ln.text || ''))),
      '钟齿那句改成三座门（矮塔的守门兽自己只说门）');

    // ---------- 主塔四锁战中一句的横幅标题：阶段代号，不报锁号（2026-12-15 15:0x 加练·叙事）----------
    // 「第 N 道锁」在全作是**锁号**（主塔四道锁在 31/36/41/45 层：第一道锁＝名册、第二道锁＝守炉的王座、
    // 第三道锁＝钟妖那层、第四道锁＝碑魔），四只主塔锁（名册 / 炉心 / 时辰 / 无名）的 midLines 标题却是
    // **阶段代号**：「第二{本活计的东西} · 一两字」——墨妖用「页」（名册）、钟妖用「声」（钟）、碑魔用「刀」
    // （刻刀）、守炉的用「炉」（他守的那口炉）。魔王 2026-12-15 07:0x 记的那条：原写
    // 「第二道锁 · 裂 / 第三道锁 · 塔心」——同一场仗的四句拿锁号当阶段用（从第二句跳到第三句），
    // 与 07:0x「三道锁 / 六道锁」同族：一个词只许一个意思（战时台词不报锁号）。
    // 2026-12-15 16:0x：同一条规矩扩到三只齿（锈齿/灰齿/钟齿，齿轮）——它们原写「第二座 / 第三座」，
    // 而「座」是全作的塔号（第一座锈塔 / 第二座灰塔 / 第三座钟塔）⇒ 改「转」（齿轮一转＝一段节奏）。
    const mainLocks = ['N', 'Z', 'Y', 'U'];
    const toothLocks = ['7', '8', '9'];
    const allStageLocks = mainLocks.concat(toothLocks);
    const lockWord = {};
    const badShape = [];
    allStageLocks.forEach((ch) => {
      const lines = (mon[ch] && mon[ch].midLines) || [];
      const words = new Set();
      lines.forEach((ln) => {
        const m = /^第([二三])(\S)\s*·\s*\S/.exec(ln.title || '');
        if (!m) badShape.push(ch + ':' + (ln.title || ''));
        else { words.add(m[2]); lockWord[ch] = m[2]; }
      });
      if (words.size > 1) badShape.push(ch + ':量词不统一(' + [...words].join('/') + ')');
    });
    ok(badShape.length === 0, `七只 Boss（四锁＋三齿）的 midLines 标题都是「第二/第三{同一字} · 字」形（违规：${badShape.join('、') || '无'}）`);
    const lw = mainLocks.map((ch) => lockWord[ch] || '?');
    ok(lw.every((x) => x !== '?' && !/[道锁座]/.test(x)),
      `战中标题的量词不报锁号/塔号（道·锁·座 不用；现为 ${mainLocks.map((ch, i) => ch + '＝' + lw[i]).join(' ')}）`);
    ok(new Set(lw).size === mainLocks.length, `四只主塔锁的阶段量词两两不同（现为 ${lw.join(' / ')}）`);
    const tw = toothLocks.map((ch) => lockWord[ch] || '?');
    ok(tw.every((x) => x !== '?' && !/[道锁座]/.test(x)),
      `三只齿的战中标题量词不报塔号（道·锁·座 不用；现为 ${toothLocks.map((ch, i) => ch + '＝' + tw[i]).join(' ')}）`);
    ok(tw.every((x) => x === tw[0]), `三只齿（都是齿轮）共用一个阶段量词（现为 ${tw.join(' / ')}）`);
    // 塔号「第N座」只许出现在塔的字段里：三只齿的标题（title）保留「锈塔 · 第一座 · 啮合」，
    // 但 midLines 里不许再出现「第[二三]座」这类会把阶段读成下一座塔的旧写法。
    const badTooth = toothLocks.filter((ch) => ((mon[ch] && mon[ch].midLines) || [])
      .some((ln) => /第[一二三]座/.test(ln.title || '')));
    ok(badTooth.length === 0, `三只齿的 midLines 标题不再用塔号「座」（命中：${badTooth.join('、') || '无'}）`);

    // ---------- 章末回响的「锁环来路」一行（2026-12-15 19:0x 加练·叙事）----------
    // 回响面板只有「锁匠倒下了」这句总称，三张卡像凭空掉出来的（每章环池本来就按那位锁匠的
    // 活计起名）。STORY.echoFrom 四章各一句「锁匠名 + 一个动作」；名字从 D.monsters 里
    // chapter 等于该章的那只现取，不写死称呼；有卡才露脸（空卡/拿过的屏上写「三枚环」是空报数）。
    const fromLines = Array.isArray(S3.echoFrom) ? S3.echoFrom : [];
    ok(fromLines.length === 4 && fromLines.every((s) => typeof s === 'string' && s.length > 0),
      `STORY.echoFrom 四章各一句锁环来路（实测 ${fromLines.length} 句）`);
    const lockBoss = (ch) => Object.keys(mon).find((k) => mon[k] && mon[k].chapter === ch) || '';
    const badFrom = [];
    for (let c = 1; c <= 4; c++) {
      const line = fromLines[c - 1] || '';
      const boss = mon[lockBoss(c)] || {};
      if (!boss.name || line.indexOf(boss.name) < 0) badFrom.push(`ch${c} 缺锁匠名「${boss.name || '?'}」`);
      if (line.length > 14) badFrom.push(`ch${c} ${line.length} 字 > 14`);
      if (/[道锁座]/.test(line)) badFrom.push(`ch${c} 借了道/锁/座`);
    }
    ok(badFrom.length === 0, `四句锁环来路都带本章锁匠的 name、≤14 字、不借道/锁/座（违规：${badFrom.join('、') || '无'}）`);
    ok(new Set(fromLines).size === fromLines.length, '四句锁环来路互不相同（不许一句抄四章）');
    ok(V.echoModel({ title: '墨妖', pending: true, choices: ['spare', 'twice'], owned: [], rings: GD.rings, from: fromLines[0] }).from === fromLines[0],
      '有卡时 echoModel.from 原样带出 STORY 那句');
    ok(V.echoModel({ title: '墨妖', pending: true, choices: ['脏 id'], owned: [], rings: GD.rings, from: fromLines[0] }).from === '',
      '空卡时 echoModel.from 为空（没有卡就不报「三枚环」）');
    ok(V.echoModel({ title: '墨妖', pending: false, choices: ['spare'], owned: [], rings: GD.rings, from: fromLines[0] }).from === '',
      '已拿过（无卡）时 echoModel.from 为空');
    ok(/from: \(S\.echoFrom && S\.echoFrom\[echo\.chapter - 1\]\) \|\| ''/.test(mainSrc),
      'openEcho 从 STORY.echoFrom 取本章那句（索引＝chapter-1，与 echoLines 同一口径）');
    ok(/if \(el\.echoFrom\) el\.echoFrom\.textContent = m\.from;/.test(mainSrc),
      'openEcho 把 m.from 写进 #echoFrom（走 textContent，不拼 HTML）');
    {
      const iR = htmlSrc.indexOf('id="echoRings"'), iF = htmlSrc.indexOf('id="echoFrom"'), iH = htmlSrc.indexOf('id="echoHint"');
      ok(iR > 0 && iF > iR && iH > iF, 'echoFrom 排在 echoRings 之后、echoHint 之前（三张卡之后那一行小字）');
      ok(/\.echo-from\s*\{[^}]*font-size/.test(cssSrc) && /\.echo-from:empty\s*\{\s*display:\s*none/.test(cssSrc),
        'echo-from 有独立小字样式且空态不占位（无卡时不画空行）');
    }
  }
}

// ---------- 移动闸门只看「对白框在不在屏幕上」（2026-11-28 18:xx 探查闸门红时挖出来的）----------
// 旧写法是 `if (typing || dialogOverlay.show) { advanceDialog(); return; }`：`typing` 是**对白会话对象**
// （playStory 建的，closeDialog 才置空），它对「玩家眼前有没有一堵对白墙」这件事没有任何保证。
// 实测：一段对白被别的路径收掉浮层后，typing 还挂着 ⇒ 每一次点击都被当「翻页」吃掉，
// 人一步都不动、屏幕上什么也没发生（无头探针里连红 3 条）。walkAlong 的停止条件同样写着 `typing ||`，
// 于是点商店格只走一格就停。两处都改成只看 overlay 的 show 状态。
ok(!/battleBusy \|\| typing \|\|/.test(mainSrc) && !/if \(typing \|\|/.test(mainSrc),
  '移动闸门（act / walkAlong）不看 typing 会话对象，只看对白框在不在屏幕上');
ok(/busyState: \(\) => \(\{ battle: battleBusy/.test(mainSrc),
  '探针能读到四个移动旗子（点不动人时先看是谁挡的，不用猜）');

// ---------- 进塔/退塔这条路：门必须留着（2026-11-29 加练游戏性改口径）----------
// 原口径是「入口砖必须清」（否则重进＝站在退出机关上）。清砖的副作用是**出口消失**：
// 齿塔第 1 层的 `n` 就是出塔的门，清掉它 ⇒ 守门的齿打不动时只能送死。
// 新口径：门留着，人就站在门上（与「上楼落在 n 砖上」同一惯例；走开再踩回才退塔）；
// standAtEntry 一处实现，newGame / enterTower 共用。两条断言都翻面，仍盯同一个病：两份实现不许走样。
{
  const eng = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  const ent = eng.slice(eng.indexOf('function enterTower'), eng.indexOf('function towerExit'));
  ok(/standAtEntry\(s\.maps\[s\.floor\], t\.main \? '@' : 'n', !t\.main\)/.test(ent),
    'enterTower 走共享的 standAtEntry（不再自己找砖）');
  ok(!/s\.maps\[s\.floor\]\[y\]\[x\] = '\.'/.test(ent),
    'enterTower 不再无条件清门（清掉＝出口消失，玩家被关死在塔里）');
  const ng = eng.slice(eng.indexOf('function newGame'), eng.indexOf('function enterTower'));
  ok(/standAtEntry\(s\.maps\[s\.floor\], first\.main \? '@' : 'n', !first\.main\)/.test(ng),
    'newGame 与 enterTower 同一步（同一份 standAtEntry、同一对手参数）');
  ok(/if \(keepDoor\) return \{ x: ex, y: ey, door: true \};/.test(ng) && /map\[ey\]\[ex\] = '\.'/.test(ng),
    'standAtEntry 只在主塔 @ 那条路上清砖（齿塔的门留着）');
  const sc = require('fs').readFileSync(require('path').join(__dirname, '..', 'tools', 'check.js'), 'utf8');
  ok(/塔门四周全是墙/.test(sc),
    'check.js 验「门砖四邻有路」（人落在门上，四邻全墙就一落地动不了）');
  // 2026-11-30：门禁的两把尺子（check.js 与 gate-audit.js）都必须认得「隐藏门层」。
  // 第 45 层的上楼砖由脚本在 Boss 倒下后生成，地图里根本没有 u——两处 up 只找 u 就恒为 null，
  // 「这道门是不是卡在主路上」这一问永远答成「可绕过」，凭空长出一条假待办（连挂两轮）。
  {
    const ga = require('fs').readFileSync(require('path').join(__dirname, '..', 'tools', 'gate-audit.js'), 'utf8');
    const need = /if \(f\.hiddenGate && Array\.isArray\(f\.gate\)\) up = f\.gate;/;
    ok(need.test(ga) && need.test(sc),
      '两把门禁尺子都把隐藏门层的窄梯口当判据目标（旧的只找 u ⇒ 第 45 层的门永远判成「可绕过」）');
    ok(/f\.hiddenGate \? onPath : \(onPath \|\| loot\.length > 0\)/.test(ga),
      '隐藏门层只认「门是唯一通路」，不许靠「门后有收益」放行（第四道锁不许退化成可选支路）');
    ok(/f\.hiddenGate && upOk/.test(sc),
      'check.js 对隐藏门层有硬断言：窄梯口可绕过 = 红');
  }
  const mn = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'main.js'), 'utf8');
  // 2026-12-13 用户报障：玩到第 3 层、走回第 1 层，这一步踩进塔门 ⇒ 退出这座塔 ⇒ enterTower
  // 重建整座塔，进度全丢。病根是「塔门与下楼楼梯同一张画」，处置是「踩上不再当场生效，先问一句」。
  // 钉三件事，任何一条被改回去都会让误触重新烧掉一座塔：
  //   ①引擎 tryMove 在换层之前就返回 towerDoor（不移动、不 save）；
  //   ②UI 只有确认回调里才调 throughTowerDoor（先问、后走，顺序不能反）；
  //   ③「哪一层是塔门」只许一处源（D.isTowerDoor），引擎与渲染同读。
  {
    const tm = eng.slice(eng.indexOf('function tryMove('), eng.indexOf('function fight('));
    const guardAt = tm.indexOf("if (dir < 0 && isTowerDoor(nx, ny)) return { type: 'towerDoor', dx, dy };");
    const changeAt = tm.indexOf('changeFloor(dir)');
    ok(guardAt > -1, 'tryMove 撞见塔门先返回 towerDoor（不再踩上即退塔）');
    ok(guardAt > -1 && changeAt > guardAt, '拦截排在 changeFloor 之前（否则已经换了层，问也晚了）');
    const dcase = mn.slice(mn.indexOf("case 'towerDoor'"), mn.indexOf("case 'locked'"));
    ok(/askConfirm\(/.test(dcase) && /Engine\.throughTowerDoor/.test(dcase),
      "act 有 towerDoor 分支：先问一句，点头才走 throughTowerDoor");
    ok(dcase.indexOf('askConfirm') > -1 && dcase.indexOf('Engine.throughTowerDoor') > dcase.indexOf('askConfirm'),
      '顺序是「先问、后走」——confirmCb 里才真退塔');
    const dataSrc = readSrc('js/data.js');
    ok(/const isTowerDoor = \(floor\) =>/.test(dataSrc) && /towerOf, isTowerDoor,/.test(dataSrc),
      'D.isTowerDoor 一处判据且导出');
    ok(/D\.isTowerDoor\(s\.floor\)/.test(eng) && /D\.isTowerDoor\(state\.floor\)/.test(renderSrc),
      '引擎与渲染同读 D.isTowerDoor（各写一遍判据 = 一边认门一边不认）');
    // 小游戏的确认卡读 `.rc-emoji` 决定画门还是画重置箭头：askConfirm 不许只写 title/text
    ok(/querySelector\('\.rc-emoji'\)\.textContent = opt\.emoji/.test(mn),
      'askConfirm 把 emoji 也交给面板（小游戏按它选图标）');
  }
  ok(/塔门就在你脚下/.test(mn) && /你退出了「/.test(mn),
    '进出这道门各有一句话（进塔 log + 出塔 banner），不作静默处理');
  // 2026-11-29 焦点A：这两个分支原先「静默」与「全给」都反了——
  // ①退塔（唯一退路）零声音零震动，整屏换面板时静音设备上等于「点了没反应」；
  // ②重玩走通过的塔踩门仍播全套演出（遗物音+两段震动+白脉冲+日志「走通了」），
  //   而同一屏正文写的是「这枚齿你已经拔过」——反馈与事实相反。
  {
    const exBr = mn.slice(mn.indexOf("ev.at.towerExit"), mn.indexOf('惜挡之环：这一层一次格挡都没动'));
    ok(/Sound\.play\('door'\)/.test(exBr) && /vibrate\(\[/.test(exBr),
      '退塔有门声 + 一次震动（与进塔/上楼同一族反馈）');
    const clr = mn.slice(mn.indexOf('ev.at.towerClear'), mn.indexOf('ev.at.towerExit'));
    // 2026-12-11 誓约循环：塔门分支多出「赏金 fresh」一条路——领到赏金的重玩也值得全套演出，
    // 所以演出条件从 `if (r.first)` 变成 `if (r.first || bountyFresh)`。
    const guard = clr.indexOf('if (r.first || bountyFresh)');
    const elseAt = clr.indexOf('} else {', guard);
    const inner = guard > -1 && elseAt > guard ? clr.slice(guard, elseAt) : '';
    ok(guard > -1 && inner.length > 0 && /Sound\.play\('relic'\)/.test(inner) && /Renderer\.pulse\(\)/.test(inner),
      '塔门演出（遗物音/震动/脉冲）在 first 或赏金 fresh 时才给，普通重玩不给');
    ok(/Sound\.play\('door'\)/.test(clr.slice(guard)),
      '重玩走通过的塔踩门仍有一下门声（不是无声换屏）');
    // 赏金已领明细行（2026-12-11）：塔群面板要有一条「哪座塔哪条誓领过多少」的账。
    // 三处契约：Meta 有 towerVowBountyList 出口；openTower 往 #towerBounty 填 chips；
    // CSS 的 .tower-bounty[hidden] 兜底（空清单不占位）。
    ok(/towerVowBountyList\(\)/.test(mn),
      'Meta.towerVowBountyList 出口在（面板明细行的数据源）');
    ok(/towerBounty\.hidden = !bountyRows\.length/.test(mn) && /tb-head/.test(mn) && /tb-row/.test(mn),
      'openTower 往 #towerBounty 填明细（空清单整块隐藏，不占位）');
    ok(/id="towerBounty"/.test(htmlSrc) && /\.tower-bounty\[hidden\]/.test(cssSrc),
      '#towerBounty 标记在 index.html，CSS 有 hidden 兜底');
    // 退塔横幅 / 踩塔门确认框 / 塔门预告知——三处说的都是同一件事（这一座塔整个重建），
    // 必须是同一份清单。2026-12-13 抓到确认框只写「怪、钥匙、塔里捡到的一概归位」，
    // 最疼的三项（金币、练出来的攻防、等级）一个字没提 ⇒ 收成 `TOWER_RESET_LOST` 一个常量。
    const resetConst = (mn.match(/const TOWER_RESET_LOST = '([^']+)'/) || [])[1] || '';
    ok(resetConst.length > 0, '出塔损失清单收成一个常量 TOWER_RESET_LOST（一句话三个副本，改一处必漏两处）');
    ok(['怪', '钥匙', '金币', '攻防', '等级'].every((w) => resetConst.includes(w)),
      `清单列全了玩家真会丢的东西（怪/钥匙/金币/攻防/等级），现值「${resetConst}」`);
    ok((mn.match(/\$\{TOWER_RESET_LOST\}/g) || []).length >= 3,
      '三处文案都插这份清单（踩塔门预告知 / 退塔横幅 / 确认框），不许各写一份');
    const doorAsk = (mn.match(/title: `走出「\$\{nm\}」？`,([\s\S]{0,400}?)\n\s*ok: '走出这座塔'/) || [])[1] || '';
    ok(/\$\{TOWER_RESET_LOST\}/.test(doorAsk) && !/钥匙|金币/.test(doorAsk),
      '确认框用清单插值、不另抄一遍（抄一遍就会与清单漂开）');
    ok(/塔外的进度（印记、赏金、别的塔）不受影响/.test(doorAsk),
      '确认框仍说明「塔外的进度不受影响」（这句话才是玩家敢点下去的理由）');
    // 两端行数预算：H5 那句是 DOM，换行随便折；画布确认卡只有 `wrapText(..., maxLines)`，
    // 到上限就补「…」——多出来的字**静默消失**，玩家读到半句还以为本来就短。
    // 320 档 cw = min(340, 320−56) = 264、可用宽 224、12.5px 中文 ≈ 16~17 字/行——按 16 估（保守），按这个近似估行数，
    // 再跟画布的预算比。以前两端各算各的（画布 4 行、H5 无上限），改一句长文案就会两边分叉。
    const doorText = (doorAsk.match(/text: `([\s\S]*?)`/) || [])[1] || '';
    const doorPlain = doorText.replace(/\$\{TOWER_RESET_LOST\}/g, resetConst)
      .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
    const doorLines = doorPlain.split('\n').reduce((n, seg) => n + Math.max(1, Math.ceil(seg.length / 16)), 0);
    const canvasMax = Number((readSrc('wechat/wxgame/src/main-entry.js')
      .match(/wrapText\(ctx, text, cw - 40, (\d+)\)/) || [])[1] || 0);
    ok(canvasMax >= doorLines,
      `画布确认卡的行数预算装得下塔门这句（估 ${doorLines} 行 / maxLines=${canvasMax}）——装不下就是微信里读到半句`);
  }

  const lockRule = (cssSrc.match(/\.tw-card\.locked \{[^}]*\}/) || [''])[0];
  ok(lockRule.length > 0 && !/opacity/.test(lockRule),
    '锁定塔卡不再用整卡 opacity（会把不透明卡底一起降掉）');
  ok(/\.tw-card\.locked::after\s*\{[^}]*background: rgba\(6, 7, 10, 0\.5/.test(cssSrc),
    '锁定塔卡改用 ::after 暗罩（底保持不透明）');
  // 行为侧（regress 的 towers 场景已实测点击），这里再静态钉住**顺序**：锁卡分支必须先 warn 再 return。
  // 顺序颠倒＝点锁着的塔也会掉进 openVow / enterTower——截图上四张卡的暗色一模一样，看不出来。
  const lockGuard = (mainSrc.match(/if \(b\.dataset\.st === 'locked'\) \{([\s\S]{0,200}?)\n\s*\}/) || [])[1] || '';
  ok(/warn\(/.test(lockGuard) && lockGuard.indexOf('return') >= 0,
    '塔群锁卡点击先出一句提示再 return');
  ok(lockGuard.length > 0 && lockGuard.indexOf('openVow') < 0 && lockGuard.indexOf('enterTower') < 0,
    '锁卡分支里不许出现 openVow / enterTower（进塔只在 unlocked 那条路上）');

  const rnd = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'render.js'), 'utf8');
  ok(/let fadeUntil = 0, fadeDur = 260;/.test(rnd) && /function fade\(ms\) \{ fadeDur = ms \|\| 260;/.test(rnd),
    'fade(ms) 把时长存进 fadeDur');
  ok(/const p = \(fadeUntil - now\) \/ fadeDur;/.test(rnd),
    '淡入斜坡用 fadeDur，不写死 280（同一数值不许两处定义）');
  // 2026-12-15 05:0x（加练 美术 焦点C）：换层幕布原来在整帧最后落笔（fx 之后），
  // 而楼梯那一支是「先 addFloat 再 enterFloor → fade(320)」⇒ 上楼回血 / 惜挡之环这两个新飘字
  // 的 pop 与头 320ms 全被黑幕压掉。幕布必须画在 fx 层之前；且全文件只许有这一处幕布。
  ok((rnd.match(/if \(now < fadeUntil\)/g) || []).length === 1,
    '换层淡入的幕布只有一处（两处＝有第二份绘制顺序）');
  ok(rnd.indexOf('if (now < fadeUntil)') > 0 && rnd.indexOf('if (now < fadeUntil)') < rnd.indexOf("layer('fx', drawFx)"),
    '幕布画在 fx 层（飘字 / 升级卡）之前——否则「刚才发生了什么」被黑幕吃掉');
  ok(rnd.indexOf("layer('fx', drawFx)") < rnd.indexOf('if (relicBeam)'),
    'fx 层仍在高光星芒之前（遗物 / Boss 星芒盖在飘字上，别把两处顺序改串）');

  ok(/\{ newMark: r\.first \}/.test(mainSrc),
    '塔门结算把「这枚齿第一次拔」传给塔群面板');
  ok(/if \(freshMark\) el\.towerMarks\.lastElementChild\.classList\.add\('new'\)/.test(mainSrc),
    '拿到新印记的那一枚挂上 .new');
  ok(/\.tower-marks \.new \{ animation: markIn/.test(cssSrc) && /@keyframes markIn/.test(cssSrc),
    '新齿印有独立入场动画（markIn）');
}

// ---------- 卡关提示的说话人跟着塔走（2026-11-29 加练游戏性 → 打磨）----------
// 齿塔里没有秦权的摊子、也没有金币出口，原台词「我这摊上买训练 / 先清怪攒钱」在那儿两句都不成立；
// 顺带把写死的怪名「墨妖」换成 {monster}（主塔里卡在别的怪前时同样成立）。
{
  const lineOf = (k) => {
    const m = new RegExp("\\b" + k + ": \\[\\['([^']+)', '([^']*)'").exec(storySrcTop);
    return m ? { who: m[1], text: m[2] } : null;
  };
  const def = lineOf('stuckDef');
  const defT = lineOf('stuckDefTower');
  const hpT = lineOf('stuckHpTower');
  ok(!!def && def.text.indexOf('{monster}') >= 0, '主塔卡关台词用 {monster} 占位（不再写死某只怪）');
  ok(!!def && def.text.indexOf('墨妖') < 0, '卡关台词里没有写死的怪名');
  ok(!!defT && defT.who === '精灵', '齿塔有专用卡关台词，说话人是精灵（塔里没人摆摊）');
  ok(!!defT && defT.text.indexOf('塔门') >= 0 && defT.text.indexOf('{monster}') >= 0,
    '齿塔台词给的是塔里做得到的路（踩塔门出去 · 按 {monster} 说话）');
  ok(!!hpT && hpT.who === '精灵', '齿塔血量型卡关也有专用台词');
  ok(/const inTower = inGearTower\(\);/.test(mainSrc) && /function inGearTower\(\)/.test(mainSrc),
    '卡关条按当前所在塔选说话人（判据只有一个出口 inGearTower）');
  // 2026-12-12：齿塔两句再分「够得着 / 够不着」两版（`stuck*TowerFar`）。
  // 钉语义，不钉三元写法的字面：lineKey 必须由本塔判定 + 可达判定共同决定，且两版 key 都在。
  const lineKeyExpr = (stripComments(mainSrc).match(/const lineKey = ([^;]+);/) || ['', ''])[1];
  ok(lineKeyExpr.indexOf("'Tower'") >= 0 && lineKeyExpr.indexOf("'Far'") >= 0 && /reach/.test(lineKeyExpr),
    '齿塔卡关按「本塔 + 这台秤现在走不走得到」选台词（stuckDefTower / stuckDefTowerFar）');
  ok(/sayHint\(stuckInfo\.lineKey \|\| stuckInfo\.key/.test(mainSrc),
    '点开条子重播的是同一个说话人（不能条上说守灯人、点开是秦权）');
  // 挂的时长按字数算（hintAutoMs），但长到读不完就等于没写：齿塔这条压在一屏内
  const len = defT ? defT.text.replace(/\*\*/g, '').length : 999;
  ok(len <= 150, `齿塔卡关台词压在一屏内（${len} 字 ≤ 150）`);
}

// ---------- 「回哪台秤上补」不许写死层号（2026-12-01 收敛轮）----------
// 病：四处文案都说「旧秤在第 2 层」——那是「每座齿塔的秤都在第 2 层」这个假设。
// 实测地图上 `M` 逐塔不同（锈塔第 4 / 灰塔第 2·4·7 / 钟塔第 7 / 主塔第 4·7·12·14），
// 于是卡关条把站在钟塔中段的玩家指向一层空屋。改法：塔内层号由 stallFloorInTower 现算，台词走 {stall}。
{
  // 2026-12-03 07:2x：选择规则整条搬进 data（`D.stallInTower`），main.js 只留「下标→塔内层号」转接。
  // 判据跟着改：转接必须在，且不许再自己 filter 一遍 stallFloors（那就是第二份实现）。
  ok(/function stallFloorInTower\(floor, need\)[\s\S]{0,600}?D\.stallInTower\(floor, need\)[\s\S]{0,160}?D\.floorNo\(f\)/.test(mainSrc)
    && !/D\.stallFloors\.filter/.test(stripComments(mainSrc)),
    '齿塔「回哪儿补」的秤按塔内层号现算（转接 D.stallInTower → D.floorNo，main.js 不再自己挑秤）');
  ok(!/旧秤在第 2 层/.test(mainSrc) && !/第 2 层那台旧秤/.test(mainSrc),
    'main.js 不再写死「旧秤在第 2 层」');
  ok(!/第 2 层旧秤|第 2 层那台/.test(storySrcTop), 'story.js 的卡关台词不再写死层号');
  // 2026-12-12：卡关条的落点改走「可达优先」的 stallSpotInTower，不再直接问 stallFloorInTower
  // （那个只答「结构上最近」，不问现在走不走得到）。{stall} 仍由 showStuck 现算，够不着时给 0。
  ok(/\{stall\}/.test(storySrcTop) && /const spot = stallSpotInTower\(s\.floor, defBreak \? 'atk' : 'def'\)/.test(mainSrc)
    && /stall: spot\.reach \? D\.floorNo\(spot\.fi\) : 0/.test(mainSrc),
    '卡关台词用 {stall} 占位，落点由 stallSpotInTower 现算（够不着给 0，不报够不到的层号）');
  // 尺子自身要有牙：现点一遍地图，四座塔的秤首落点不能是同一个层号（否则这条风险不成立）
  const stalls = GD.towers.map((t) => {
    const inT = t.floors.filter((f) => GD.floors[f].map.join('').indexOf('M') >= 0);
    return inT.length ? inT.map((f) => f - t.floors[0] + 1) : [];
  });
  const firsts = stalls.map((a) => a[0] || 0);
  ok(new Set(firsts).size >= 2,
    `四座塔的秤首落点不是同一个层号（实测 ${firsts.join(' / ')}；写死一个数必错）`);
  ok(stalls.every((a) => a.length > 0), '四座塔都有秤（stallFloorInTower 的 0 兜底不可达）');
}

// ---------- 指路的秤必须**现在走得到**（2026-12-12 用户报障）----------
// 原话：「我第三层的第一只怪就打不过，为什么精灵还提示我说第三层哪里可以拿到什么东西，
// 我入口都过不去呀」。实测：锈塔第 3 层入口（n 砖）不打架只剩 6 格可走（含一瓶圣水），
// 秤 `M` 在 (6,1) 的另一头、中间就是挡路的那只怪——台词却写着「第 3 层旧秤上还有护甲强化」。
// 病根：挑秤只按「层号最近」，不问「现在能不能走到」。改法两层：
//   data  → `stallsInTower` / `nearestStall`（结构上的候选，且不再跨塔）
//   engine→ `walkReach`（走得通的格：挡路的怪打得过就算通路，打不过当墙；只许往下换层）
//   main  → `stallSpotInTower`（在候选里挑一台走得到的；一台都没有就走 `stuck*TowerFar`）
{
  const lineAt = (k) => {
    const m = new RegExp("\\b" + k + ": \\[\\['([^']+)', '([^']*)'").exec(storySrcTop);
    return m ? { who: m[1], text: m[2] } : null;
  };
  const farD = lineAt('stuckDefTowerFar');
  const farH = lineAt('stuckHpTowerFar');
  ok(!!farD && farD.who === '精灵' && !!farH && farH.who === '精灵',
    '「秤够不着」有专用台词（说话人仍是精灵）');
  ok(!!farD && farD.text.indexOf('{stall}') < 0 && farD.text.indexOf('第 ') < 0,
    '够不着那版不报层号（报一个走不到的层比不说更坏）');
  ok(!!farH && farH.text.indexOf('{stall}') < 0 && farH.text.indexOf('第 ') < 0,
    '血量型够不着那版同样不报层号');
  ok(!!farD && farD.text.indexOf('{growAtk}') >= 0 && !!farH && farH.text.indexOf('{growHp}') >= 0,
    '够不着时给的替代路是「升级」（步长走 {growAtk}/{growHp}，不写死数字）');
  ok([farD, farH].every((l) => l && l.text.replace(/\*\*/g, '').length <= 150),
    `两条「够不着」台词都压在一屏内（${[farD, farH].map((l) => (l ? l.text.replace(/\*\*/g, '').length : 999)).join(' / ')} 字 ≤ 150）`);
  ok(/G\.growth|D\.growth\.atk|growth\.atk/.test(mainSrc) && /growAtk: D\.growth\.atk/.test(mainSrc),
    '台词里的升级步长从 D.growth 取（不另写一份常数）');

  // 主塔那边同一个病：两个切口都念同一句地名（`shopWhere`），且只在本塔里找秤。
  ok(/function nearestShopFloor\(floor\)[\s\S]{0,200}?D\.nearestStall\(floor\)/.test(mainSrc),
    '「找掌柜」的楼层只在本塔里挑（D.nearestStall；原来的实现会跨塔指到钟塔第 13 层）');
  ok(/function shopWhere\(fi\)[\s\S]{0,200}?D\.floorLabel\(D\.progressNo\(fi\)\)/.test(mainSrc),
    '「找掌柜」说人话：塔名 + 塔内层号（无名塔里进度号 29 不是第 29 层）');
  ok(!/第 \{n\} 层/.test(storySrcTop),
    'story 的 tooStrong 台词不再在 {n} 前写「第 N 层」（{n} 现在是一整句地名）');
  ok(/const shop = shopWhere\(nearestShopFloor\(s\.floor\)\)/.test(mainSrc),
    '打不过那两条系统提示与日志共用同一个地名换算');

  // 行为：把引擎单独载进 vm，复现用户那一刻——
  //   ① 残血（这只挡路的怪打不过）⇒ 第 3 层的秤算「够不着」
  //   ② 血够（打得过）⇒ 同一台秤算「够得着」
  // 两条都要过：只有 ① 会退化成「永远够不着」，只有 ② 说明判据没生效。
  const _v2 = require('vm');
  const _st2 = {};
  const _sb2 = {
    window: null, console, Math, Date, JSON, isFinite, parseInt, parseFloat, Object, Array, Number, String, RegExp,
    localStorage: { getItem: (k) => (k in _st2 ? _st2[k] : null), setItem: (k, v) => { _st2[k] = String(v); }, removeItem: (k) => { delete _st2[k]; } },
  };
  _sb2.window = _sb2;
  _v2.createContext(_sb2);
  ['data.js', 'story.js', 'engine.js'].forEach((f) => {
    _v2.runInContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', f), 'utf8'), _sb2, { filename: f });
  });
  const _E2 = _sb2.window.Engine;
  ok(!!_E2 && typeof _E2.walkReach === 'function', 'engine 有 walkReach（指路可达判据的唯一出口）');
  const reachHas = (fi, ch) => {
    const s2 = _E2.state();
    const m = s2.maps[fi] || [];
    const set = _E2.walkReach().get(fi) || new Set();
    for (let y = 0; y < m.length; y++) {
      for (let x = 0; x < m[y].length; x++) if (m[y][x] === ch && set.has(x + ',' + y)) return true;
    }
    return false;
  };
  // 2026-12-21：锈塔第 3 层撤摊后，这组「摊前被怪挡住 → 够不着 / 打得过 → 够得着」改钉无名塔第 3 层十字牢
  // （掌柜在中间、铁轮俑/锁鼠挡在外间，和「秤在怪后面」是同一道题）。
  const MAIN3 = 28;
  const standMain3 = (hp) => {
    _E2.newGame(null, { tower: 'main' });
    const s2 = _E2.state();
    s2.floor = MAIN3;
    const m = s2.maps[MAIN3];
    for (let y = 0; y < m.length; y++) {
      for (let x = 0; x < m[y].length; x++) if (m[y][x] === 'n') { s2.x = x; s2.y = y; }
    }
    s2.hp = hp;
    s2.keys = { y: 99, r: 99 };
    s2.atk = hp < 10 ? 2 : 9999;
    s2.def = hp < 10 ? 1 : 9999;
    return s2;
  };
  standMain3(2);
  ok(!reachHas(MAIN3, 'M'), '无名塔第 3 层入口残血时，本层那台秤算「够不着」（挡住去路的怪打不过）');
  ok(!!_E2.state().maps[MAIN3].join('').match(/M/), '…而那台秤确实还在地图上（不是地图被改没了）');
  standMain3(300);
  ok(reachHas(MAIN3, 'M'), '同一层血够、打得过挡路的怪时，那台秤算「够得着」（判据不是一律说不够）');
  // 只许往下换层：站在无名塔第 3 层，绝不会把玩家往楼上（第 4/5 层）指
  standMain3(300);
  const _reach = _E2.walkReach();
  ok(!_reach.has(MAIN3 + 1) && !_reach.has(MAIN3 + 2), 'walkReach 只往下走（楼上那几层不进可达图，指不上去）');
}

// 灰塔前五层没有秤（2026-12-12 05:2x）：连续五层零补给、此前零交代。台账里那条改法写「打不动就下楼」——
// 出塔＝这座塔从门厅重来、塔里攒的金币和属性一并归位，照抄会把人坑一次。下面几钉守：事实成立 + 不教回头 + 首局听得到。
{
  const ashT = GD.towers.find((t) => t.id === 'ash');
  const ashNos = GD.stallFloors.filter((f) => GD.towerOf(f).id === 'ash').map((f) => GD.floorNo(f));
  const firstAsh = ashNos.length ? Math.min.apply(null, ashNos) : 0;
  ok(firstAsh === 6, `灰塔第一台秤在塔内第 ${firstAsh} 层（dryAsh 那句「第六层才摆第一台」必须与地图一致）`);
  const ashFirst5 = ashT.floors.slice(0, 5).filter((f) => GD.floors[f].map.join('').indexOf('M') >= 0);
  ok(ashFirst5.length === 0, `灰塔塔内 1–5 层确实没有货摊（实测 ${ashFirst5.length} 处；补了摊就要回来改那句）`);
  ok(/at\('ash', 3\) && !s\.flags\.dryAsh/.test(mainSrc) && /seq\.push\('dryAsh'\)/.test(mainSrc),
    'dryAsh 那一屏接在灰塔塔内第 3 层（粮仓）且每局只播一次');
  ok(/dryAsh:\s*\[/.test(storySrcTop), 'story.js 里有 dryAsh 全文（文案不在 main.js 里凑）');
  const dryAshBlock = (storySrcTop.match(/dryAsh:\s*\[[\s\S]*?\]/) || [''])[0];
  ok(!/下楼|回去补|回头补/.test(dryAshBlock),
    'dryAsh 不教「下楼回去补」——出塔会让这座塔从门厅重来，那是条坑人的建议');
  // 进塔对白：原来一律 `!isFirstRun()` ⇒ 灰塔/钟塔的设定对白在首局被永久删掉。
  // 前 3 分钟窗口只覆盖锈塔（`pace-audit` 只量到第 2 层），灰塔在 6 进度、钟塔在 14 进度。
  ok(/!isFirstRun\(\) \|\| twHere\.id !== 'rust'/.test(mainSrc),
    '进塔对白只在首局挡锈塔（灰塔/钟塔首局也该听到设定，否则那两屏等于永久删掉）');
}


// 断供预告（2026-12-01 13:4x · 变体1 诊断）：这一屏播在主塔第 14 层＝进度第 40 层，
// 而**那一层自己也有一台秤**——原句写死「最近的秤在下面两层」，老者站在秤边上把人往楼下指。
{
  ok(/这一层就有秤/.test(V.drySupplyStallLine(0, { count: 2, last: 20 })), '层差 0 ＝ 脚下就是一台秤');
  ok(/下面第 2 层/.test(V.drySupplyStallLine(2, { count: 3, last: 19 })), '层差 2 时报「下面第 2 层」');
  ok(!/\d/.test(V.drySupplyStallLine(null)), '算不出落点时不许编层号（写死的数正是这次的病根）');
  ok(!/下面两层|在下面两层/.test(stripComments(storySrcTop)), 'story.js 的断供预告不再写死「下面两层」');
  // 2026-12-12 05:2x：后半句「再往上一直到塔的尽头，一间也没有了」在 12-11「每台秤一张货单」之后是假话
  // （主塔 8 台秤铺到塔内 3/4/10/11/15/18/19/20，塔内 14 层往上还有 4 台）⇒ 说话权交回地图。
  const mT = GD.towers.find((t) => t.id === 'main');
  const mIdx14 = mT.floors[13];
  const mUp = GD.stallFloors.filter((f) => f > mIdx14 && GD.towerOf(f).id === 'main').map((f) => GD.floorNo(f));
  ok(mUp.length > 0 && mUp[mUp.length - 1] === mT.floors.length,
    `主塔塔内第 14 层往上确实还有 ${mUp.length} 台秤（末台塔内第 ${mUp[mUp.length - 1]} 层 / 共 ${mT.floors.length} 层）`);
  const dsLine = V.drySupplyStallLine(3, { count: mUp.length, last: mUp[mUp.length - 1] });
  ok(dsLine.indexOf(`还剩 ${mUp.length} 台`) >= 0 && dsLine.indexOf(`第 ${mUp[mUp.length - 1]} 层`) >= 0,
    '断供预告按地图报「上面还剩几台、最后一台在第几层」（不再断言「一间也没有」）');
  ok(!/一间也没有/.test(dsLine), '上面还有摊时不许说「一间也没有了」');
  // 2026-12-12 06:0x 自检：`gap` 来自 `stallFloorInTower`（**当前层及以下**最近那台），它答的是
  // 「回哪台秤补」，不是「最近的一台秤在哪」——主塔塔内 14 往上 1 层（15）就有一台，说「最近在下面 3 层」
  // 与同一句里的「往上还剩 4 台」互相打脸。措辞必须限定成回补方向。
  const dsGap3 = V.drySupplyStallLine(3, { count: 4, last: 20 });
  ok(/回头补/.test(dsGap3) && !/最近/.test(dsGap3),
    '「下面第 N 层」只能以「要回头补」的口径说，不许冒充「最近的一台」（上面那几台也是最近的候选）');
  // 同一屏自相矛盾（05:0x 只修了现算那句、漏了开场那句）：story 表的断供开场不许自己断言「没有秤」，
  // 断供的数目只许由 View.drySupplyStallLine（读地图）说。
  const dsStory = ((storySrcTop.match(/drySupply:\s*\[[\s\S]*?\]\s*,/) || [''])[0]);
  ok(dsStory.length > 0 && !/没有秤|一间也没有|再没有/.test(dsStory),
    'story.js 的断供开场只说方向/后果，不许写死「就没有秤了」（主塔 14 往上还有 4 台）');
  ok(/View\.dryWarnLines\(/.test(mainSrc) && /stallFloorInTower\(s2\.floor\)[\s\S]{0,600}View\.dryWarnLines/.test(mainSrc),
    '断供预告的落点由 stallFloorInTower 现算后交给视图层（参数必须现算，不许另给常数）');
  // 尺子自身要有牙：站在一台秤的同一层复算，落点必须就是本层（层差 0）。
  // 层号从地图现算（主塔第一台摊的进度号），不再锚死某层的布局。
  const stallIdx = GD.stallFloors.filter((f) => GD.towerOf(f).main)[0];
  const T0 = stallIdx;
  const t0 = GD.towerOf(T0);
  const inT0 = t0.floors.filter((f) => GD.floors[f].map.join('').indexOf('M') >= 0);
  const below0 = inT0.filter((f) => f <= T0);
  const tgt0 = below0.length ? below0[below0.length - 1] : inT0[0];
  ok(GD.floorNo(T0) - GD.floorNo(tgt0) === 0,
    '站在有秤的那层复算，落点必须就是本层（层差 0 ⇒ 预告说「这一层」）');
  // 三句合成收口（2026-12-12 07:0x · 06:0x 那条待办）：这一屏的顺序原先只长在 main.js 的锚点里，
  // `shot.html?scene=drywarn` 播的是静态两行 ⇒ **中间那句现算行从未上镜**。合成搬进 `View.dryWarnLines`，
  // 真路径与探针共用一份；下面这几条把「三句、顺序、谁说话、零台秤才说没有」钉在纯函数上。
  const dL = V.dryWarnLines('OPEN', 'CLOSE', 3, { count: 4, last: 20 });
  ok(dL.length === 3, '断供预告合成正好三句（开场 / 现算 / 收尾）');
  ok(dL[0] === 'OPEN' && dL[2] === 'CLOSE', '开场与收尾原样透传（不在这里重写文案）');
  ok(dL[1][0] === '精灵' && dL[1][2] === 'tired', '中间那句归精灵、情绪 tired（说话人不许飘）');
  ok(dL[1][1].indexOf('要回头补，下面第 3 层就有秤。') === 0
    && dL[1][1].indexOf('往上还剩 4 台，最后一台在第 20 层') > 0,
    '中间那句＝回补落点 + 上面还剩几台/末台层号（两截都在，顺序不许反）');
  ok(V.dryWarnLines('O', 'C', null, { count: 0, last: 0 })[1][1].indexOf('一台秤也没有') > 0,
    '只有真的零台秤时才说「一台也没有」（上面还有摊时说了就是假话）');
  ok(!/seq\.push\(\[S\.drySupply\[0\]/.test(mainSrc) && /seq\.push\(\.\.\.dryWarnScript\(s\)\)/.test(mainSrc),
    'main.js 的锚点只许走 dryWarnScript（手写三行字面量＝第二份实现）');
  ok(/window\.__tm = \{[\s\S]{0,900}dryWarnScript/.test(mainSrc),
    '合成函数暴露给截图探针（__tm.dryWarnScript）——探针取同一份，不许照抄三行');
  ok(/T\.dryWarnScript/.test(readSrc('tools/shot.html')),
    'drywarn 场景确实从 __tm 取合成（否则这一屏的现算行又只剩静态两行）');
}

// openShop 在空局（Engine.state() === null）不许抛（2026-12-01 待办收口）：
// 玩家路径够不着（面板只由踩 M 唤出），但任何「先开面板再开局」的探针都会崩在 s.gold 上。
ok(/function renderShop\(\) \{[\s\S]{0,400}?if \(!s\) return;/.test(mainSrc),
  'renderShop 空局直接返回（先开面板再开局不会崩在 s.gold）');

// 2026-12-15（用户再报「商店购买同一东西会卡顿或者闪一下」的残留那半）：
// 12-13 的提交说明写着「广告槽按签名判」，但 renderShopAd 源码一直是无条件 `host.innerHTML = ''`
// 再重建那颗「看一段视频 · 秤上赊 N 金」按钮——模拟广告改默认开启后它常态可见，购买后必走
// refreshHud → renderShop → renderShopAd ⇒ 每买一次按钮就被拆掉重插一次（`_shop-buy-probe` 实测
// adBtnReused=false）。钉住「先比签名并 return，再清空」以及签名三要素（层/金额/剩余次数）。
{
  const adFn = (mainSrc.match(/function renderShopAd\(\) \{[\s\S]*?\n  \}/) || [''])[0];
  const clearM = /\n\s*host\.innerHTML = '';/.exec(adFn);
  const clearAt = clearM ? clearM.index : -1;
  const sigAt = adFn.indexOf('if (host.dataset.sig === sig) return;');
  ok(adFn.length > 0 && clearAt > 0 && sigAt > 0 && sigAt < clearAt,
    'renderShopAd 先比签名再清空（签名没变一个节点都不碰）——购买触发的 renderShop 不再重建广告按钮');
  ok(/`btn\|/.test(adFn) && /\$\{f\}/.test(adFn) && /\$\{gold\}/.test(adFn) && /\$\{left\}/.test(adFn),
    '广告槽签名含层/金额/剩余次数（换层或额度被别处用掉后按钮仍会刷新）');
}

// 红钥匙零余量的兜底提示（2026-12-01 03:2x 收敛轮第 2 轮）：
// 地图上 6 把红钥匙对 **5** 道红门（2026-12-01 16:xx 现数；这条注释原先写「6 对 6」，多数了一道）——
// 富余只有一把，40/41/45 三道必开，走岔一步就会真缺。而全作没有一处告诉玩家「秤上还能再买一把」，
// 那句兜底必须同时守住四件事，缺一条就是骗人。注意它是**网**不是主路径：现在账面富余 1 把，
// 玩家正常走不会耗尽红钥匙；它守的是「以后谁改地图又收走一把红钥匙」那种改动（见 check.js 钥匙账）。
{
  const lockBlk = mainSrc.slice(mainSrc.indexOf("case 'locked':"), mainSrc.indexOf("case 'open':"));
  ok(/红钥匙用完了/.test(lockBlk), '红钥匙耗尽时给一句兜底（原来只有「需要红钥匙才能打开」）');
  ok(/tw\.main \?/.test(lockBlk), '只在主塔提示（齿塔货架只上 potion/atk/def，红钥匙在那儿买不到）');
  ok(/D\.depthText\(/.test(lockBlk) && !/第 \d+ 层/.test(lockBlk), '落点层号现算（depthText），不写死');
  ok(/flags\[\s*'rkeyTip_'\s*\+/.test(lockBlk), '同一座塔只提示一次（flags 带塔 id）');
  ok(!!GD.shop.find((x) => x.id === 'rkey'), '货价表里有红钥匙（rkey）——上面那句「秤上有」才有落点');
  const engSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  // 2026-12-08：矮塔货架加 codex（用户要求镜子第 2 层就买得到）——红钥匙仍不在矮塔卖，「只在主塔提示」不变。
  ok(/TOWER_SHOP_IDS = \['potion', 'atk', 'def', 'codex', 'blockbook', 'tactic', 'ember', 'bigpotion', 'holywater'\]/.test(engSrc),
    '矮塔白名单含药水/训练/盾谱/罗盘/灯芯/镜/大血瓶/圣水（红钥匙与塔心碎片仍不在 ⇒「只在主塔提示」这条判断仍有依据）');
}

// 死货下架（2026-12-01 16:xx 加练 游戏性焦点C）：黄钥匙 34 把对 17 道门（2 倍富余，外加「刻痕之环」
// 每 8 杀再送一把），那一行永远点不动，却占着货架**第一格**——最显眼的位子教玩家「钥匙要买」。
// 下架后首行是红钥匙：主塔里真会缺的那一件（6 把对 5 门，三道必开）。
ok(!GD.shop.some((x) => x.key === 'y'), '秤上不卖黄钥匙（全图 34 把对 17 门，那一行是死货）');
ok(GD.shop[0].id === 'rkey', '货架第一行让给红钥匙（6 把对 5 门，真会缺）');
{
  const chkSrc = require('fs').readFileSync(require('path').join(__dirname, 'check.js'), 'utf8');
  ok(/keys < doors/.test(chkSrc) && /ratio >= 1\.5/.test(chkSrc),
    'check.js 有「钥匙账」闸门（门比钥匙多就红、富余 ≥1.5 倍还上架也红）——死货回不来');
}

// 三座齿塔的皮肤（2026-11-28 主题轮）必须是三种材质，不是同一套石灰换名字。
// 此前没有任何闸门管这件事：`shot.html` 里 `tower` 拍的是烛的塔层 + 楼层卡、`towers` 拍的是选塔面板，
// 两张都不画棋盘 ⇒ 三套 paint 从上线起没见过一张图（2026-11-29 补了 rust/ash/bell 三个取景）。
// 这条只封「三个键两两不同」，不封具体色值——改配色照旧自由，改回一套才红。
{
  const paints = GD.towers.filter((t) => !t.main && t.paint).map((t) => ({ id: t.id, p: t.paint }));
  ok(paints.length === 3, `三座齿塔各有一份 paint（实测 ${paints.length}）`);
  const uniq = (f) => new Set(paints.map(f)).size;
  ok(uniq((x) => x.p.wall) === 3, `三座塔的墙体材质互不相同（${paints.map((x) => x.p.wall).join('/')}）`);
  ok(uniq((x) => x.p.motif) === 3, `三座塔的地纹互不相同（${paints.map((x) => x.p.motif).join('/')}）`);
  ok(uniq((x) => String(x.p.lamp)) === 3, `三座塔的壁火光色互不相同（${paints.map((x) => x.p.lamp.join(',')).join(' / ')}）`);
  ok(uniq((x) => String(x.p.floor)) === 3, '三座塔的地砖两档色互不相同');
  ok(paints.every((x) => /^#[0-9a-f]{6}$/.test(x.p.floor[0]) && /^#[0-9a-f]{6}$/.test(x.p.floor[1])),
    '地砖色是完整的 #rrggbb（少一位会在 canvas 里被当透明）');
}

// 齿塔里那台「旧秤」（2026-11-29 12:xx）：金币在这三座塔里是唯一的死资源
// （清完锈/灰/钟各 144/268/380 金，全塔零个 `$`、零个摊子），而重进一座塔攻防血金币全归零
// ⇒ 卡在第 3 层打不过时没有任何数值积累可依。每座塔第 2 层给一台 `M` 砖：
// 卖的东西进 engine.shopStock 收紧成三样（当场兑现的血/攻/防），不摆「买下即永久」的货。
{
  // 2026-11-29：旧秤不再固定在第 2 层（5/8/13 层的塔，摊子摆在「第一次缺钱」的那一层）。
  // 断言改成「每座塔的前段至少有一台」——塔的长度变了，摊子的位置跟着层数走。
  const gearShops = GD.towers.filter((t) => !t.main).map((t) => {
    let n = 0; let first = -1;
    t.floors.forEach((fi) => {
      let hit = 0;
      GD.floors[fi].map.forEach((row) => { for (const ch of row) if (ch === 'M') hit++; });
      if (hit && first < 0) first = fi;
      n += hit;
    });
    return { id: t.id, floor: first, n, floorNo: first >= 0 ? GD.floorNo(first) : 0 };
  });
  ok(gearShops.every((g) => g.n >= 1), `三座齿塔各有至少一台旧秤（${gearShops.map((g) => g.id + ':' + g.n).join(' ')}）`);
  ok(gearShops.every((g) => g.floorNo >= 2), '旧秤不在门厅（新局前 3 分钟的预算不动）');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  // 2026-12-08：货架名单改四样（镜子矮塔上架，用户要求）。
  ok(/TOWER_SHOP_IDS = \['potion', 'atk', 'def', 'codex', 'blockbook', 'tactic', 'ember', 'bigpotion', 'holywater'\]/.test(src),
    '矮塔白名单：药水/训练/盾谱/罗盘/灯芯/镜/大血瓶/圣水（红钥匙、塔心碎片不上矮塔）');
  ok(/const ids = D\.stallGoods && D\.stallGoods\[D\.stallKeyOf\(f\)\]/.test(src)
    && /t\.main \|\| TOWER_SHOP_IDS\.indexOf\(x\.id\) >= 0/.test(src),
    'shopStock 先查每台秤的货单（stallGoods），再用矮塔白名单过滤');
  ok(/!x\.minFloor \|\| D\.floorNo\(f\) >= x\.minFloor/.test(src),
    '引擎货架分级按塔内层号判（不是地图下标 f+1）');
  const simSrc0 = require('fs').readFileSync(require('path').join(__dirname, 'sim.js'), 'utf8');
  ok(/!x\.minFloor \|\| D\.floorNo\(fi\) >= x\.minFloor/.test(simSrc0),
    'sim 的货架分级与引擎同形（同一个判据两处写、必须一起改）');
  ok(src.indexOf('f + 1 >= x.minFloor') < 0, '旧的 `f + 1` 判据一处都不剩');
  // 2026-12-02（焦点 C 决策质量）：攻/防曾是同一价。可承伤公式是 per = max(0, 敌攻 − 我防) × 回合数
  // ⇒ **防是线性减伤、攻只是少打几回合**，同价时「全买防」是唯一解。
  // 2026-12-11 难度重做：训练价改为 atk 14 / def 24（1.71 倍）——防溢价 1.7 倍仍成立，
  // 但绝对值对接新经济（塔级 mul）。防再抬回 2 倍以上会让灰塔「训练防」这条正解贵到不可用。
  const atkGoods = GD.shop.find((x) => x.id === 'atk');
  const defGoods = GD.shop.find((x) => x.id === 'def');
  ok(defGoods.price >= atkGoods.price * 1.5 && defGoods.price > atkGoods.price,
    `护甲单价必须 ≥ 攻的 1.5 倍（现 ${defGoods.price} vs ${atkGoods.price}）：同价时全买防把终局抬到 94.8%`);
  // 2026-12-01 17:2x：誓约之间不能直接比难度——路线按承伤贪心走，每条誓约血量/攻防不同 ⇒
  // 能打的怪不同 ⇒ 击杀数差到 15 只以上，读出来是「更狠的誓约反而更好过」。
  // 所以 sim 必须能**锁路线**：先跑一遍 `--route-out` 记下每层的击杀顺序，再让其余誓约 `--route-in` 照着走。
  // 这三条钉的是「锁得住」：参数认得、过滤真的按坐标做、文件缺失不许静默退回贪心（会给出假对比）。
  ok(/--route-out=/.test(simSrc0) && /--route-in=/.test(simSrc0),
    'sim 认 `--route-out` / `--route-in`（八誓约对比必须能锁同一条路线）');
  ok(/ROUTE_IN\[String\(fi\)\]/.test(simSrc0) && /a\.ord - b\.ord/.test(simSrc0),
    '锁路线时按基准顺序挑目标（不再「先打最轻的」，否则又是两盘棋）');
  ok(/--route-in 找不到路线文件/.test(simSrc0),
    '`--route-in` 文件缺失时直接非零退出（不许静默跑成贪心，否则对比读数是假的）');
  // 2026-12-12 02:0x（量具收口）：sim 的祭坛曾经是**手写替身**——`fi < 4` 给「攻/防 +3」、其余给
  // 「升级额外 +80 生命」，与 data 的钢腕 +1/+1、灯油 +2/级 是两套尺，且完全不模拟叠层与封顶。
  // 实证：同一份地图换一份替身，读数从「卡在灰塔第 8 层」翻成「通关」⇒ 11-24 之后所有基于 sim 的
  // 难度读数都被这份替身偏乐观过一次（补 4 处行李堆那轮尤其明显）。四条钉把「替身」钉死。
  ok(/const ALTAR_ORDER = \['steel', 'vigor', 'cross', 'ember', 'thrift', 'coin'\]/.test(simSrc0)
    && /D\.altarPool\.filter/.test(simSrc0),
    'sim 祭坛候选池读 D.altarPool（与引擎 altarChoices 同一条，不再手写「先铁腕再灯油」）');
  ok(/function relicFull\(id\)[\s\S]{0,200}?D\.relicLayerMax\(id\)/.test(simSrc0),
    'sim 祭坛按 D.relicLayerMax 排除叠满的（账本第 4 层不该再摆上来）');
  ok(/s\.flags\['relic_' \+ id\] = relicCount\(id\) \+ 1/.test(simSrc0)
    && /if \(id === 'steel'\) \{ s\.atk \+= 1; s\.def \+= 1; \}/.test(simSrc0)
    && !/atk \+= 3/.test(simSrc0),
    'sim 的遗物只走 takeRelic 一个写口子，钢腕 +1/+1（旧替身的 +3/+3 一处都不许留）');
  ok(/1 \+ relicCount\('coin'\)/.test(simSrc0),
    'sim 击杀金币吃幸运金币乘区（与 engine 的 `goldMul` 同一条；漏了就等于金币那件进祭坛是白拿）');
  // 2026-12-12 02:0x（同一轮第 2 段）：固定优先级只量得到一条线，量不出「三选一是不是真选择」。
  // 加 `--altar=<id>` 后六种拿法都能单独跑（实测全清策略下 ember 3019% > cross 2770% > steel 2526%）。
  ok(/--altar=/.test(simSrc0) && /ALTAR_PICK !== 'auto'/.test(simSrc0),
    'sim 认 `--altar=<id>`（不钉死拿法，就只能量「最稳那条线」，另五件是白给还是有用永远不知道）');
  ok(/pool\.indexOf\(want\) >= 0 \? want : null/.test(simSrc0),
    '`--altar=` 指定的那件不在池里（叠满/该塔还没到手）时退回固定优先级，不许静默取空');
  // 2026-11-30：三处文案说「今天走进来的人都是同一座塔」，而 `startDaily` 传的第一参是**誓约 id**
  // （`startGame(vow, opts)`），`opts.tower` 为空 ⇒ 走塔群面板、塔由玩家自己选。
  // 同一天的同一套是「拾取换位 + 路遇 + 锁环 + Boss 台词 + 誓约」，不是同一座塔。
  ok(mainSrc.indexOf('都是同一座塔') < 0 && mainSrc.indexOf('遇到的都是同一座') < 0,
    '今日一塔不再说「同一座塔」（塔各选各的，同一套的是内容不是塔）');
  ok(/塔各选各的/.test(viewSrc) && /塔各选各的/.test(mainSrc),
    '今日档说明与开局提示都说清「塔各选各的」');
  // 2026-12-02 10:55（加练社交）：准入规则原先只写在榜脚注里（`NOTE_DAILY`）——玩家得先打完一局、
  // 点开榜，才第一次读到「矮塔那局不进榜」。而「挑哪座塔」是开局这一屏的事：不说，就是让他在不知情
  // 的情况下选，而选错不是「排后面」，是「这局白打」。钉在 `startGame` 的塔群分支里，不是随便哪个字符串。
  {
    const iS = mainSrc.indexOf('function startGame');
    const sgBody = iS < 0 ? '' : stripComments(mainSrc.slice(iS, mainSrc.indexOf('// ---------- 今日一塔', iS)));
    ok(sgBody.length > 400, '取到了 startGame 的函数体（闸门不许退化成永远为真的空串）');
    ok(sgBody.indexOf('榜只收走完无名塔') >= 0 && sgBody.indexOf('不进榜') >= 0,
      '今日一塔的选塔屏说清准入：榜只收走完无名塔那局，矮塔走通不进榜');
  }
  // 2026-12-02 09:3x（加练社交）：确认屏那句「每天零点换一座塔、也换一条约」同样是假话
  // （`startDaily` 不传 tower，塔由玩家在塔群自选），而上面那两条只钉住「同一座塔」这一个说法——
  // 换个主语说「换一座塔」就整个漏过去了。所以这条按**函数体**钉：这一屏出现「换一座塔」即红，
  // 注释里提到不算（过 stripComments；这行注释自己就引用了旧句）。
  {
    const iD = mainSrc.indexOf('function enterDaily');
    const dailyBody = iD < 0 ? '' : stripComments(mainSrc.slice(iD, mainSrc.indexOf('function continueGame', iD)));
    ok(dailyBody.length > 200, '取到了 enterDaily 的函数体（闸门不许退化成永远为真的空串）');
    ok(dailyBody.indexOf('换一座塔') < 0,
      '今日一塔确认屏不许说「换一座塔」——零点换的是那一套（路遇/拾取/誓约）');
    ok(dailyBody.indexOf('塔你自己挑') >= 0, '同一屏要正面说清「塔你自己挑」（只说「不是什么」不够）');
    // 手里这档就是今天那局时必须点名：旧文案一律说「当前这局的进度会被放下」，
    // 玩家想接着打却只能在这句里猜「放下的是哪一局」。
    ok(/Engine\.savedDaily\(\)/.test(dailyBody) && dailyBody.indexOf('继续游戏') >= 0
      && dailyBody.indexOf('今天这局今日一塔') >= 0,
      '档就是今天那局时点名：走到哪 + 「取消回首页点继续游戏」');
    ok(/D\.floorLabel\(D\.progressNo\(/.test(dailyBody),
      '点名的层号走人话刻度（存档给的是 0 基下标，floorLabel 接的是进度号）');
  }
  ok(/旧秤/.test(mainSrc), '商店面板在塔里换主语（秦权没进塔，旧秤不「松口」）');
  // 2026-12-01：这句随玩法卡正文一起搬进 data.howtoText()（齿塔数也现算，字面是「N座矮塔里没有商人」）
  const dataSrcS = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8');
  ok(/座矮塔里没有商人/.test(dataSrcS) && dataSrcS.indexOf('没有摊子') < 0,
    '玩法页跟着改口：塔里没有商人、只有旧秤（旧文案「没有摊子」已不存在）');
  ok(htmlSrc.indexOf('三座矮塔里没有商人') < 0,
    'index.html 不再留这份静态正文（层数会随塔图变，静态段落必过期）');
  // 这行账（2026-11-29 13:3x）：塔内买来的攻防进 enterTower 就被 t.start 重算掉，
  // 而退塔 banner 只列了「怪、钥匙、捡的和金币」——不写这句，玩家会以为钱换的力气能带走。
  ok(/id="shopNote"[^>]*>[^<]*(出塔|带走|归位)[^<]*</.test(htmlSrc),
    '旧秤面板写着这笔账带不走（一句话说清「买在塔里、出塔归位」）');
  ok(/noteEl\.hidden = !inGearTower\(\)/.test(mainSrc),
    '这行只在齿塔挂出来（主塔的秦权是活人摊，买下就是你的，没有这笔账）');
}

// 22 层口径（2026-11-28）之后，`s.floor + 1` 只在主塔上等于「第几层」——齿塔的 s.floor 是 13..21，
// 读出来是「第 14 层」这种既不是塔内层号、也不是进度号的第三个数。G-14 ⑪ 只许两种刻度，
// 展示端唯一换算口是 D.floorNo()。三塔取景第一张图上就撞见了（底栏日志「第 14 层」与顶栏「第 1 层」同屏）。
ok(!/\$\{(?:s\.floor|floor0) \+ 1\} 层/.test(mainSrc),
  '层号文案一律走 D.floorNo（齿塔里 s.floor+1 会读出「第 14 层」）');
// 齿塔里撞 Boss 打不过，提示条不许指「回第 N 层找秦权」——秦权没进塔，那条路在塔内没有落点。
// 2026-11-29 12:xx：塔里有了旧秤（`M` 砖），所以提示条改成指那台秤；
// 2026-12-01：层号不许再写死（M 逐塔不同），改由 stallFloorInTower 现算塔内层号。
// 2026-12-12：两处都要先问「这台秤现在走不走得到」——原先是直接报 stallFloorInTower 的层号，
// 于是锈塔第 3 层入口的玩家被指去「第 3 层那台旧秤」（就在挡路那只怪的后面，入口都过不去）。
ok(/const st = stallSpotInTower\(s\.floor, 'atk'\)/.test(mainSrc) && /st\.reach\s*\n?\s*\? `打不过/.test(mainSrc),
  '齿塔里撞 Boss 打不过，提示条指塔里**走得到**的旧秤；够不着就改口，不报够不到的层号');
ok(/const st = inTower \? stallSpotInTower\(s\.floor, 'atk'\) : null/.test(mainSrc)
  && /st\.reach[\s\S]{0,400}?旧秤能换/.test(mainSrc),
  '破不了防时塔内给的也是走得到的落点（旧秤换攻），够不着时说清隔着怪');

// 主塔的「场地层」与地纹（2026-11-30 加练美术）：红毯 / 天光 / 地纹三处都按 13 层旧世界的
// 下标写死过（5 = 旧第 6 层王座、11 = 旧第 12 层塔顶）。四塔重排后 5 与 11 落在灰塔第 1 / 7 层，
// 指示：主塔第 20 层（锁芯）一束光都没有。
const rndSrc = readSrc('js/render.js');
ok(/function stageOf\(f\) \{\n\s+const tw = D\.towerOf \? D\.towerOf\(f\) : null;\n\s+if \(!tw \|\| !tw\.main\) return null;/.test(rndSrc),  '场地层（红毯 / 天光）按「主塔 + 塔内位置」现算，不再按扁平下标');
ok(!/const isMid = lastFloor === 5;/.test(rndSrc) && !/const isTop = lastFloor === 11;/.test(rndSrc),
  'render 里不再留 5 / 11 这两个旧世界下标（重排一次就全错位）');
ok(/const MAIN_MOTIF = \{ motif: 'tally'/.test(rndSrc) && /paintOf\(lastFloor\) \|\| mainMotifOf\(lastFloor\)/.test(rndSrc),
  '主塔有地纹（三座齿塔各有铆钉 / 铁栅 / 钟面，主塔 20 层此前一块都没有）');

// 刻度折算表：22 → 46 这张分段表在 view.js（榜单读名录）与 challenge.js（贴码）各有一份，
// 两处注释都写着「必须同表，否则贴码与榜单会读出差一层的两个数」——但此前没有任何闸门。
// 2026-11-30 自检：抄一份比对（源码正则取函数体，压掉空白再比），改一边忘另一边就红。
{
  const tbl = (src) => {
    const m = /const map22to46 = \(f\) => \{([\s\S]*?)\n  \};/.exec(src);
    return m ? m[1].replace(/\s+/g, '') : null;
  };
  const viewSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'view.js'), 'utf8');
  const chalSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'challenge.js'), 'utf8');
  const a = tbl(viewSrc);
  const b = tbl(chalSrc);
  ok(!!a && a === b, 'view.js 与 challenge.js 的 22→46 刻度表逐字相同（改一处必须改两处）');
}

// 舞台浮层的层级契约（2026-11-30 用户报障「进入第二章时章节标题有遮挡」）。
// 病根：`#game` 为了让 `#stage::before` 的雾垫在底下拿了 z-index:1，而 `.floor-card` / `.guide`
// 是绝对定位却**没有** z-index —— 同为舞台子元素，画布把它们整块压住。实测（去掉 z-index 复现）：
//   375×667 / 360×640 / 横屏 900×430 → 楼层卡 116px 高整张藏进棋盘，一个像素都看不见；
//   390×844 / 430×900 → 只露出顶部 36px 的「第二章 · 灰 · 第 N 层」，楼层名与 tip 全在棋盘背后。
// 这条报障之所以长期没人抓到：截图套件 67 张场景里**没有一张**拍过楼层卡（`tower` 拍的是塔层，
// `RefreshFloorDirect` 不走 showFloorCard），`vp-check` 只量画布与顶栏、不问「谁压在谁上面」。
// 契约（举一反三）：`#stage` 里凡绝对定位的浮层，必须在 CSS 里声明一个**比画布大**的数值 z-index。
// 新增浮层忘了写 → 这里直接红，不用等玩家在小屏上撞见。
{
  const i0 = htmlSrc.indexOf('<main id="stage">');
  const i1 = i0 < 0 ? -1 : htmlSrc.indexOf('</main>', i0);
  const stageHtml = i0 < 0 || i1 < 0 ? '' : htmlSrc.slice(i0, i1);
  ok(stageHtml.length > 0, '读得到 #stage 的子元素（层级契约的取样范围）');
  // 同名选择器可能有多条规则（基样式 + 章节主色覆盖），全部拼起来再读声明
  const declOf = (sel) => {
    const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(^|[}\\s,])' + esc + '\\s*\\{([^}]*)\\}', 'g');
    const out = [];
    let m;
    while ((m = re.exec(cssSrc))) out.push(m[2]);
    return out.join(';');
  };
  const zIn = (decl) => {
    const m = /z-index:\s*(-?\d+)\s*;/.exec(decl);
    return m ? Number(m[1]) : null;
  };
  const zGame = zIn(declOf('#game'));
  ok(zGame !== null, `画布的层读数得到（#game z-index=${zGame}）`);
  const layers = [];
  const tags = stageHtml.match(/<(canvas|div|svg)\b[^>]*>/g) || [];
  tags.forEach((tag) => {
    const idM = /id="([A-Za-z0-9_-]+)"/.exec(tag);
    if (!idM) return;
    const clsM = /class="([^"]*)"/.exec(tag);
    const sels = ['#' + idM[1]].concat(clsM ? clsM[1].trim().split(/\s+/).map((c) => '.' + c) : []);
    const decl = sels.map(declOf).join(';');
    if (!/position:\s*absolute/.test(decl)) return;   // 参与普通文档流的（画布）不归这条管
    const z = zIn(decl);
    layers.push({ id: idM[1], z });
  });
  ok(layers.length >= 4, `舞台里读得出浮层清单（实测 ${layers.length} 个：${layers.map((l) => l.id).join('/')}）`);
  const naked = layers.filter((l) => l.z === null).map((l) => l.id);
  ok(naked.length === 0, `舞台浮层都声明了 z-index（漏写＝会被画布整块盖住：${naked.join(' / ') || '无'}）`);
  const sunk = layers.filter((l) => l.z !== null && zGame !== null && l.z <= zGame).map((l) => l.id + '=' + l.z);
  ok(sunk.length === 0, `舞台浮层都压在画布之上（≤${zGame} 的：${sunk.join(' / ') || '无'}）`);
}

// forge --emit --write 的段尾锚（2026-11-30 18:5x 踩的坑）。
// data.js 在 Windows 上是 CRLF，而旧锚写死 '\n  ];\n' ⇒ indexOf 返回 -1 ⇒ end=4 ⇒
// src.slice(end) 把整份旧段又抄了一遍（1761 → 3212 行、两份 `const floors`，页面直接 SyntaxError）。
// 契约三条：①data.js 只许有一份 floors 段 ②锚不许带尾随 \n ③找不到结尾必须报错退出、不许拿 -1 往下走。
{
  const dataSrc2 = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8');
  const forgeSrc = require('fs').readFileSync(require('path').join(__dirname, 'forge.js'), 'utf8');
  const cnt = (dataSrc2.match(/const floors = \[/g) || []).length;
  ok(cnt === 1, `data.js 只有一份 floors 段（实际 ${cnt} 份——多份＝写入时锚点没命中，整段被抄了两遍）`);
  ok(forgeSrc.indexOf("src.indexOf('\\n  ];\\n', start)") < 0,
    "forge 的段尾锚不带尾随 \\n（CRLF 文件下会 miss 成 -1）");
  ok(/endIdx\s*<\s*0[\s\S]{0,80}process\.exit\(1\)/.test(forgeSrc),
    'forge 找不到段尾时报错退出，不拿 -1 去 slice');
}

// 地图换版后的读档（2026-12-01）。病根：`okMaps` 一红就 `return null` ⇒ 11×11 → 11×15 重画之后，
// 老玩家的档被整份丢掉，首页还写「存档损坏」（档没坏，是这张图换了）。行为由 engine-test 守，
// 这里守三件源码契约：救回来的信号真被界面用上 / 信号不许随存档写回 / 那只裸 return 不许回来。
{
  const engineSrc2 = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  ok(engineSrc2.indexOf('if (!okMaps(p.maps)) return null;') < 0 && engineSrc2.indexOf('p.mapReset = true') > 0,
    '地图尺寸对不上时不整份拒收（换版档要救回来）');
  ok(/mapReset,/.test(engineSrc2) && engineSrc2.indexOf('delete s.mapReset') > 0,
    '换版信号有导出且读档后立刻摘掉（不摘会随存档写回，每次进游戏都弹一遍）');
  ok(/Engine\.mapReset\(\)/.test(mainSrc) && mainSrc.indexOf('重画了楼层') > 0,
    '界面把「换版救回」说清楚（否则杀过的怪又活了会被当成死档）');
}

// 慈悲之誓的覆盖面（2026-12-01 07:47 自动轮）：✦6 最便宜的一条却是最宽裕的一局（真实终局 64.6%，
// 而铁壁 ✦36 只有 44.2%），付费梯度是反的。根因有两层：①`gain(0.12)` 每层回 12% ≈ 5.4 条血，
// 与「每场承伤 −12%」不是一个量级 ②`tools/sim.js` 自己抄了一份 12%——只改引擎，sim 读数一分不动
// （实测 0.08 / 0.04 / 0.12 全是 64.6%，假绿了一整轮）。行为由 engine-test 守（按 data 取值），
// 这里守四件源码契约：这一个数只能有一个来源。
{
  const fs = require('fs'), p = require('path');
  const dataSrc = fs.readFileSync(p.join(__dirname, '..', 'js', 'data.js'), 'utf8');
  const engineSrcM = fs.readFileSync(p.join(__dirname, '..', 'js', 'engine.js'), 'utf8');
  const simSrcM = fs.readFileSync(p.join(__dirname, 'sim.js'), 'utf8');
  const mercy = (dataSrc.match(/mercy:\s*\{[\s\S]{0,400}?echo:/) || [''])[0];
  const pct = Number((mercy.match(/healPct:\s*([0-9.]+)/) || [])[1]);
  ok(pct > 0 && pct <= 0.08,
    `慈悲的 healPct 落在 (0, 0.08]（实际 ${pct || '缺'}——✦6 最便宜一条不许再是最强续航；改完须重跑八个 --vow）`);
  const dm = mercy.match(/desc:\s*'每上一层回复 (\d+)% 生命'/);
  ok(!!dm && Number(dm[1]) === Math.round(pct * 100),
    `誓约卡说明的百分比与 healPct 同源（说明写 ${dm ? dm[1] : '?'}%，healPct 是 ${pct}）`);
  ok(/vow\(\) === 'mercy'\)\s*gain\(D\.vows\.mercy\.healPct,\s*\['mercy'\]\)/.test(stripComments(engineSrcM)),
    '引擎的回血量读 data、来源记成 mercy（不写字面量，也不许只记数不记账）');
  ok(/VOW === 'mercy'\)[\s\S]{0,90}?D\.vows\.mercy\.healPct/.test(stripComments(simSrcM)),
    'sim 的回血量同样读 data（不许在量具里再抄一份——抄了就改引擎也测不出来）');
}

// 誓约数值单源（2026-12-01 19:4x 自动轮）：慈悲之后又查出三条同样「各抄两份」——
// 苦行经验 1.4、贪婪金币 1.5、铁壁承伤 0.88（引擎实战 + 引擎预估各一处）、无名 2/+200/25%。
// 这类坑的代价是「改一处，读数量不动」，会让人把整轮调参当成无效实验——所以除了宿主要价，
// 还要三个数对着誓约卡说明一起验，防止改了数忘了改字（反过来也一样）。
{
  const fs = require('fs'), p = require('path');
  const dataSrc2 = fs.readFileSync(p.join(__dirname, '..', 'js', 'data.js'), 'utf8');
  const eng2 = stripComments(fs.readFileSync(p.join(__dirname, '..', 'js', 'engine.js'), 'utf8'));
  const sim2 = stripComments(fs.readFileSync(p.join(__dirname, '..', 'tools', 'sim.js'), 'utf8'));
  const blk = (id) => (dataSrc2.match(new RegExp(id + ':\\s*\\{[\\s\\S]{0,700}?echo:')) || [''])[0];
  const asc = blk('ascetic'), gre = blk('greed'), grd = blk('guard'), nam = blk('nameless');
  const expMul = Number((asc.match(/expMul:\s*([0-9.]+)/) || [])[1]);
  const goldMul = Number((gre.match(/goldMul:\s*([0-9.]+)/) || [])[1]);
  const takeMul = Number((grd.match(/takeMul:\s*([0-9.]+)/) || [])[1]);
  ok(expMul > 1 && expMul <= 2, `苦行的 expMul 落在 (1, 2]（实际 ${expMul || '缺'}）`);
  ok(goldMul > 1 && goldMul <= 2, `贪婪的 goldMul 落在 (1, 2]（实际 ${goldMul || '缺'}）`);
  ok(takeMul > 0.7 && takeMul < 1, `铁壁的 takeMul 落在 (0.7, 1)（实际 ${takeMul || '缺'}）`);
  const ol = nam.match(/onLock:\s*\{[^}]*\}/) || [''];
  const olAtk = Number((ol[0].match(/atk:\s*(\d+)/) || [])[1]);
  const olHp = Number((ol[0].match(/maxHp:\s*(\d+)/) || [])[1]);
  const olHeal = Number((ol[0].match(/healPct:\s*([0-9.]+)/) || [])[1]);
  ok(olAtk > 0 && olHp > 0 && olHeal > 0, `无名的 onLock 三个数都在（${olAtk}/${olHp}/${olHeal}）`);
  // 字与数同源：说明里写的百分比/加值必须是 data 里那两个数算出来的
  ok(nam.includes(`+${olAtk}、生命 +${olHp}，并回复 ${Math.round(olHeal * 100)}%`),
    `无名誓约卡说明与 onLock 同源（说明「${(nam.match(/desc:\s*'([^']*)'/) || [])[1] || '?'}」）`);
  ok(gre.includes(`击杀金币 +${Math.round((goldMul - 1) * 100)}%`), '贪婪誓约卡说明与 goldMul 同源');
  ok(grd.includes(`承伤 −${Math.round((1 - takeMul) * 100)}%`), '铁壁誓约卡说明与 takeMul 同源');
  ok(asc.includes(`战斗经验 +${Math.round((expMul - 1) * 100)}%`), '苦行誓约卡说明与 expMul 同源');
  // 苦行的第二条效果（2026-12-02 00:2x）：经验在 Lv.19 封顶 ⇒ 只加经验等于花 24 余烬买更难的局
  // （实测 46.7% vs 不立誓 48.1%）。补一条不封顶的效果：秤上训练打折。四件要一起验。
  const trainMul = Number((asc.match(/trainMul:\s*([0-9.]+)/) || [])[1]);
  ok(trainMul > 0.5 && trainMul < 1, `苦行的 trainMul 落在 (0.5, 1)（实际 ${trainMul || '缺'}）`);
  ok(asc.includes(`秤上训练 −${Math.round((1 - trainMul) * 100)}%`), '苦行誓约卡说明与 trainMul 同源');
  ok(eng2.includes('D.vows.ascetic.trainMul') && sim2.includes('D.vows.ascetic.trainMul'),
    '苦行的训练折扣两端都读 data（引擎 + sim），不许各写一个字面量');
  // 折扣只给训练（攻/防）：药水/钥匙/遗物一并打折会改掉整条经济曲线
  const trainGuard = (src) => /item\.id === 'atk' \|\| item\.id === 'def'/.test(src);
  ok(trainGuard(eng2) && trainGuard(sim2), '训练折扣的判据窄到攻/防两件（药水与钥匙不打折）');
  // 价目与强度必须同向（2026-12-02 00:3x）：锁路线实测 慈悲 48.6 < 苦行 52.8 < 铁壁 55.2
  // < 贪婪 60.0 < 无名 63.3。贪婪曾经是「最便宜的第二强」（14 余烬），玩家学到的规律是「别买贵的」。
  const emberOf = (blkSrc) => Number((blkSrc.match(/ember:\s*(\d+)/) || [])[1]);
  const [embMercy, embAsc, embGrd, embGre, embNam] = [
    emberOf(blk('mercy')), emberOf(asc), emberOf(grd), emberOf(gre), emberOf(nam),
  ];
  ok(embMercy < embAsc && embAsc < embGrd && embGrd < embGre && embGre < embNam,
    `五条助力誓约的价目随实测强度递增（${embMercy}/${embAsc}/${embGrd}/${embGre}/${embNam}）`);
  // 旧写法必须绝迹：留着它就是第二份实现（改 data 读数量不动，读作「这版没生效」）
  const stale = [
    [eng2, /Math\.round\(damage \* 0\.88\)/, '引擎实战承伤写死 0.88'],
    [eng2, /Math\.round\(dmg \* 0\.88\)/, '引擎预估承伤写死 0.88'],
    [eng2, /vow\(\) === 'greed' \? 1\.5 : 1/, '引擎金币写死 1.5'],
    [eng2, /vow\(\) === 'ascetic' \? 1\.4 : 1/, '引擎经验写死 1.4'],
    [eng2, /s\.atk \+= 2; s\.def \+= 2/, '引擎无名之誓写死 +2/+2'],
    [sim2, /Math\.round\(x \* 0\.88\)/, 'sim 承伤写死 0.88'],
    [sim2, /VOW === 'greed' \? Math\.round\(m\.gold \* 1\.5\)/, 'sim 金币写死 1.5'],
    [sim2, /VOW === 'ascetic' \? 1\.4 : 1/, 'sim 经验写死 1.4'],
    [sim2, /s\.atk \+= 2; s\.def \+= 2/, 'sim 无名之誓写死 +2/+2'],
  ];
  for (const [src, re, why] of stale) ok(!re.test(src), `誓约数值只有 data 一个来源：${why}`);

  // 守誓之盾（2026-12-01 22:0x 自动轮）：与誓约同型的坑——0.88 曾在引擎实战 / 引擎预估 / sim 里
  // 各抄一份（三处），改一处另两处不动。现在收进 D.relics.ward.takeMul，这里同时验「数在」
  // 「字跟着数」「旧字面量绝迹」三件。
  // 守誓之盾（2026-12-11 可叠之后）：不再是一个定值 takeMul，而是「每层步长 + 封顶」两个数。
  // 三件仍然要验：数在（步长/封顶都在合法区间）、字跟着数（说明里的 −12% 就是步长）、旧字面量绝迹。
  const wardBlk = (dataSrc2.match(/ward:\s*\{[\s\S]{0,300}?tail:/) || [''])[0];
  const wardStep = Number((wardBlk.match(/takeStep:\s*([0-9.]+)/) || [])[1]);
  const wardFloor = Number((wardBlk.match(/takeFloor:\s*([0-9.]+)/) || [])[1]);
  ok(wardStep > 0 && wardStep < 0.25, `守誓之盾的每层步长落在 (0, 0.25)（实际 ${wardStep || '缺'}）`);
  ok(wardFloor > 0.3 && wardFloor < 1, `守誓之盾的封顶落在 (0.3, 1)（实际 ${wardFloor || '缺'}）`);
  ok(!/takeMul:\s*[0-9.]+/.test(wardBlk), 'ward 里不再留 takeMul（一层才成立的定值，叠层会算错）');
  ok(wardBlk.includes(`承伤 −${Math.round(wardStep * 100)}%`), '守誓之盾的说明与每层步长同源');
  const wardStale = [
    [eng2, /Math\.floor\(damage \* 0\.88\)/, '引擎实战承伤写死 0.88'],
    [eng2, /Math\.floor\(dmg \* 0\.88\)/, '引擎预估承伤写死 0.88'],
    [sim2, /Math\.floor\((?:damage|dmgT) \* 0\.88\)/, 'sim 承伤写死 0.88'],
  ];
  for (const [src, re, why] of wardStale) ok(!re.test(src), `守誓之盾的承伤乘区只有一个来源：${why}`);
}

// 玩法卡（2026-12-01 自动轮）：这张卡的正文从 index.html 搬进了 data.howtoText()。
// 搬的理由是它已经因同一类错过期两次——把地图事实（层数/秤层/商人层）抄进静态文案，
// 每次重画塔图都要人工追一遍，漏一次就是在教错操作（上一版还把「战备罗盘」说成会替你格挡）。
// 这里守三条源码契约：宿主在、HTML 里不许再有正文、main 填卡时格挡比例取引擎常量。
{
  const m = htmlSrc.match(/<p[^>]*id="howtoText"[^>]*>([\s\S]*?)<\/p>/);
  ok(!!m, '玩法卡宿主 #howtoText 存在');
  ok(!!m && m[1].trim() === '', '玩法卡正文不写死在 HTML（层数/旧秤层/商人层一律由 data.howtoText 现算）');
  ok(!/主塔的商人在第 3 层和第 8 层|每章三层|各 3 层/.test(m[1] || ''), '玩法卡里没有旧世界的层数说法');
  ok(/D\.howtoText\(\{[\s\S]{0,200}?Engine\.BLOCK_BASE2/.test(stripComments(mainSrc)),
    'main 用 data.howtoText 填卡，格挡比例取引擎的 BLOCK_BASE/BLOCK_BASE2（不许再抄一份 55/42）');
}

// 结算页的「破纪录」句（2026-12-01 自动轮 · 加练社交）：折戟页唯一的个人纪录瞬间。
// 这类「和历史比」的句子只有一个坑——取值顺序：mem.deepest 由 recordRun 更新，
// 取在它之后就永远是「自己跟自己比」，条件恒假、测试看着全绿、玩家永远看不到这句话。
{
  const mainClean = stripComments(mainSrc);
  const caps = mainClean.match(/const prevDeepest(?:Win)? = Meta\.memory\.deepest \|\| 0;/g) || [];
  ok(caps.length === 2, `败局与通关各取一次「上一局的最远」（实得 ${caps.length} 处）`);
  const ordered = mainClean.match(/const prevDeepest(?:Win)? = Meta\.memory\.deepest[\s\S]{0,700}?Meta\.recordRun\(/g) || [];
  ok(ordered.length === 2, '两处都在 Meta.recordRun 之前取值（晚一步就永远不成立）');
  ok(/破纪录：走得最远的一次/.test(mainClean), '结算页把这句真的写进了 endTag');
  ok(/prevDeepest > 0 &&/.test(mainClean) && /prevDeepestWin > 0 &&/.test(mainClean),
    '首局（deepest=0）不喊破纪录——人人都「最远」的一句没有分量');
  ok(!/endTag'\)\.textContent = score\.tag \+ \(adUsed/.test(mainClean),
    '两条结算路径的 endTag 都把破纪录句拼进去了（别只改一条）');
}

// 图鉴「来路」必须现算（2026-12-01 14:5x 自动轮 · G-14 ⑮ 的第二个反例）。
// 病根不是措辞，是刻度：这九条写死的是**进度号**（跨塔可比 1..46），却和塔名排在同一行——
// 「钟塔 · 回声（第 21 层）」读起来像钟塔有 21 层（实际 13），「无名塔 · 锁芯（第 46 层）」
// 把玩家指到一座 20 层的塔的第 46 层。下面的断言是**通用**的（不点名单条），所以下一张地图
// 重排后老写法会自己红，不需要有人想起来改这一条。
{
  const dataSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'data.js'), 'utf8');
  const clean = stripComments(dataSrc);
  const towers = GD.towers || [];
  const maxOf = (name) => {
    const t = towers.find((x) => x.name === name);
    return t && Array.isArray(t.floors) ? t.floors.length : 0;
  };
  // ① 同一条来路里「塔名 + 第 N 层」的 N 不许超出该塔层数
  const over = [];
  Object.keys(GD.relics).forEach((id) => {
    const from = GD.relics[id].from || '';
    const t = towers.find((x) => from.indexOf(x.name) === 0);
    const m = from.match(/第 (\d+) 层/);
    if (t && m && Number(m[1]) > maxOf(t.name)) over.push(`${id}:${from}`);
  });
  ok(over.length === 0, `遗物来路不出现超出该塔层数的层号（越界：${over.join(' / ') || '无'}）`);
  // ② 来路里的层号必须与「那块砖真正在第几层」一致（现算，不是抄）
  const realSite = (ch) => {
    const i = GD.floors.findIndex((f) => f.map.some((row) => row.includes(ch)));
    return i < 0 ? null : { tower: GD.towerOf(i).name, n: GD.floorNo(i) };
  };
  const site = (() => {
    const i = GD.floors.findIndex((f) => f.map.some((row) => row.includes('O')));
    return i < 0 ? null : { tower: GD.towerOf(i).name, n: GD.floorNo(i), room: GD.floors[i].name };
  })();
  // 期望值整体从地图现算（塔名 + 塔内层号 + **本层层名** + 位置），不抄房间词：
  // 2026-12-14 23:0x 之前这里钉的是字面量「· 回声 · 柱后的盾」，等于替一句旧世界的谎话站岗，
  // 砖早挪到岔梯了它还是绿的。
  ok(!!site && GD.relics.ward.from === `${site.tower} · 第 ${site.n} 层 · ${site.room}${GD.relics.ward.tail || ''}`,
    `守誓之盾的来路跟着地图走（应得「${site ? `${site.tower} · 第 ${site.n} 层 · ${site.room}` : '?'}…」，实得「${GD.relics.ward.from}」）`);
  // ③ 四条单点遗物的砖都还在（砖没了就不许编一个落点出来）
  ok(['O', 'S', 'K', 'Q'].every((ch) => realSite(ch)), '四块单点遗物砖（O/S/K/Q）都还在地图上');
  // ④ 行李堆那句覆盖全部 X 层，一层不许漏、一层不许编
  const xFloors = GD.floors.filter((f) => f.map.some((row) => row.includes('X'))).length;
  const pile = GD.relics.steel.from || '';
  // 数字只从「塔名 + 层号串」这一段里取，别去扫整句（扫整句会被「三选一」的「一」和收尾标点带偏）
  const groups = pile.match(/(?:锈塔|灰塔|钟塔|无名塔) [\d/]+/g) || [];
  const nums = groups.reduce((a, g) => a.concat(g.split(' ')[1].split('/').map(Number)), []);
  ok(nums.length === xFloors, `行李堆来路列全了 ${xFloors} 处 X 层（实列 ${nums.length} 处：${pile}）`);
  // 按塔归组的每一段也要在自己的层数之内（「无名塔 6/8/11/13」里 13 ≤ 20）
  const overPile = groups.filter((g) => {
    const nm = g.match(/^(锈塔|灰塔|钟塔|无名塔)/)[1];
    return g.split(' ')[1].split('/').some((n) => Number(n) > maxOf(nm));
  });
  ok(groups.length > 0 && overPile.length === 0, `行李堆来路按塔分组且层号不越界（越界：${overPile.join(' / ') || '无'}）`);
  // ⑤ 「随机」两字别删：main.js 的 RANDOM_POOL 靠这个子串认「行李堆五件」
  ok(['steel', 'thrift', 'vigor', 'cross', 'coin'].every((id) => (GD.relics[id].from || '').indexOf('随机') >= 0),
    '行李堆五件的来路都还带「随机」——删了它 RANDOM_POOL 会静默变空');
  // ⑦ 源码里不许再出现写死的来路（改回去也没人拦 = 这条闸门没牙）
  ok(!/from: '[^']*第 \d+ 层/.test(clean), 'data.js 里不再有写死层号的遗物来路');
  // ⑧ 来路是这一屏唯一「去哪儿找」的信息，不许再挤回 42% 的右对齐窄列
  // （最长一条 34 字，窄列里折四行、右对齐左缘参差 ⇒ 读起来像被裁掉一半）
  const cdFrom = (cssSrc.match(/\.col-detail \.cd-from \{([\s\S]*?)\}/) || [])[1] || '';
  ok(/flex-basis:\s*100%/.test(cdFrom) && !/max-width:\s*42%/.test(cdFrom),
    '图鉴来源行占整幅、左对齐（不进 42% 窄列）');
  // ⑨ 「下一件」那条线索同理：单行省略号会把最长那条的楼层名单吃掉（实测截在「无名塔…」）
  // 2026-12-12 14:0x：两行也不够了——行李堆补到 5 处后来路 41 字，320 档两行只装 27 字
  // （实拍 `nextFrom=31/46!`），截点落在「无名塔 11/13，随机）」上。钉改判「**至少**两行，
  // 且必须够装 41 字」：只钉「有 clamp」会放过写成 2 的旧值，只钉「=3」又会把将来改宽判死。
  const cnFrom = (cssSrc.match(/\.col-next-chip \.cn-from \{([\s\S]*?)\}/) || [])[1] || '';
  const clampN = Number((/-webkit-line-clamp:\s*(\d+)/.exec(cnFrom) || [])[1]) || 0;
  ok(clampN >= 3 && !/white-space:\s*nowrap/.test(cnFrom),
    `「下一件」的去处线索至少三行（现 ${clampN} 行），不许省略号吃掉楼层名单和「随机」`);
}

// ── 顶栏遗物条：宁可折行，不许静默裁切（2026-12-02 加练·美术焦点B 实拍发现）──
// 病根：`.relics{flex:1}` 的 flex-basis 是 0 ⇒ 条子被压到行内剩余宽度，而 chip 写死 20px、
// 既不换行也不收缩，多出来的直接顶出顶栏右缘被 #topbar 裁掉（320 屏拿到第 9 件时最后一枚
// 右缘 305 越过行右缘 297，半格没了）。像素量具是 tools/topbar-fit.html（进 regress 的 okTopbar），
// 这里钉住 CSS 的三条前提：能折行、能收缩、不许退回 basis 0 的写法。
{
  const relicRule = (cssSrc.match(/(?:^|\n)\.relics \{([\s\S]*?)\}/) || [])[1] || '';
  ok(/flex-wrap:\s*wrap/.test(relicRule), '顶栏遗物条允许条内折行（放不下就顶出右缘 = 裁掉玩家拿到的遗物）');
  ok(/min-width:\s*0/.test(relicRule), '顶栏遗物条带 min-width:0——flex 子项不加它压根缩不下去');
  ok(!/flex:\s*1\s*;/.test(relicRule) && /flex:\s*1 1 auto/.test(relicRule),
    '顶栏遗物条是 `flex: 1 1 auto`，不许退回 `flex: 1`（basis 0 + 不换行 = 静默裁切）');
}

// 旧档迁移（2026-12-01）：46 层重画之后，老玩家回来时 maps 还是「22 层 × 11×11」。
// 从前是整份拒收（进度没了、首页还写「存档损坏」）。现在两条路：旧尺寸救回、真坏档拒收。
// 这里用**真 data.js** 钉三条，避免下次再改地图时这段悄悄失效。
{
  const vm = require('vm'), fsv = require('fs'), pv = require('path');
  const store = {};
  const sandbox = {
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    console: { log() {}, warn() {}, error() {} },
  };
  sandbox.window = sandbox;
  const loadSrc = (rel) => vm.runInNewContext(fsv.readFileSync(pv.join(__dirname, '..', rel), 'utf8'), sandbox);
  loadSrc('js/data.js'); loadSrc('js/story.js'); loadSrc('js/engine.js');
  const GD = sandbox.GAME_DATA, EV = sandbox.Engine;
  EV.newGame({});
  const base = JSON.parse(JSON.stringify(EV.state()));
  const layers = GD.floors.length, rows = GD.floors[0].map.length, cols = GD.floors[0].map[0].length;

  // ① 旧世界：22 层、每层 11×11
  const oldMaps = Array.from({ length: 22 }, () => Array.from({ length: 11 }, () => Array(11).fill('.')));
  const oldSave = Object.assign({}, JSON.parse(JSON.stringify(base)), { maps: oldMaps });
  const fixed = EV.sanitizeSave(oldSave);
  ok(!!fixed && fixed.maps.length === layers && fixed.maps[0].length === rows && fixed.maps[0][0].length === cols,
    `旧世界存档救回成 ${layers} 层 × ${cols}×${rows}（不整份拒收）`);
  ok(!!fixed && fixed.mapReset === true, '救回时标记 mapReset（界面要说清「本层被放回入口」）');

  // ② 本版层数、某一层少一格 ⇒ 真坏档，仍拒收
  const cracked = JSON.parse(JSON.stringify(base));
  cracked.maps[3][2] = cracked.maps[3][2].slice(1);
  ok(EV.sanitizeSave(cracked) === null, '本版层数却某一层少一格 ⇒ 仍按坏档拒收');

  // ③ 本版存档原样通过，且不打回退标记
  const same = EV.sanitizeSave(JSON.parse(JSON.stringify(base)));
  ok(!!same && !same.mapReset && same.maps.length === layers, '本版存档原样通过，不打 mapReset');

  // ④ 数值世界戳（2026-12-11 自检）：12-03 22:00 把千级数值换成小数值，**存档版本号没动**（还是 5）⇒
  //    换尺度之前写的档（血 3244 / 攻 159）照样过校验，读进 4 血怪的世界＝一路无伤通关。
  //    判据不能「缺戳一律拒收」（戳是今天才有的，今天之前的正常档也没有它），要按数值尺度分档。
  const oldScale = JSON.parse(JSON.stringify(base));
  delete oldScale.wd;
  oldScale.maxHp = 3244; oldScale.hp = 3244; oldScale.atk = 159;
  ok(EV.sanitizeSave(JSON.parse(JSON.stringify(oldScale))) === null,
    '旧数值世界的档（缺戳 + 上限 3244）不许读进小数值世界');
  store['towermates_save_v3'] = JSON.stringify(oldScale);
  ok(EV.load() === null && EV.oldWorldSave() === true && EV.brokenSave() === false,
    '旧档读不进去要说「旧版本」——不许复用「存档损坏」那句（档没坏，是接不上）');
  ok(!store['towermates_save_v3'] && !!store['towermates_save_v3_oldworld'],
    '旧档隔离到 `_oldworld` 副本、主键让位（首页据此不再给「继续游戏」）');
  ok(EV.oldWorldOnDisk() === true, '隔离之后首页仍问得出来「磁盘上那份是旧版本」');
  // ⑤ 明确盖了别的世界戳：无论数值大小都算旧档
  ok(EV.sanitizeSave(Object.assign(JSON.parse(JSON.stringify(base)), { wd: 1 })) === null,
    '盖了旧世界戳（wd:1）⇒ 拒收，不看数值多大');
  // ⑥ 写侧要盖戳：今天之前写的**正常**档（小数值、没戳）照样能读，读完补上 wd:2
  const noWd = JSON.parse(JSON.stringify(base));
  delete noWd.wd;
  const stamped = EV.sanitizeSave(noWd);
  ok(!!stamped && stamped.wd === 2, '小数值老档救回来并补盖 wd:2（下一代换刻度才认得出）');
  ok(EV.state() && EV.state().wd === 2, '新局的档自带 wd:2（写侧盖戳，不靠读侧补）');
  // ⑦ 首页那句话按状态分岔：旧版本 → 老实话；坏档 → 「存档损坏」
  ok(readSrc('js/main.js').indexOf('Engine.oldWorldOnDisk()') >= 0
    && readSrc('js/main.js').indexOf('旧数值版本存的') >= 0,
    '首页灰字认 `Engine.oldWorldOnDisk()`，且旧版本那句是实话（不是「存档损坏」）');
}

// 2026-12-02 01:xx 变体 6（节奏审计）：**闸门自己站错了对象**。
// `pace-audit.html` 在 A 之后插了「B0 选塔」，而 regress 的 `pick('B')` 用 `\[B[^\]]*\]` 取值，
// 先撞上 [B0 选塔] ⇒ 「立誓屏 ≤8」这一格一直读的是塔群面板的 4，真正的 9（3 路 + 5 助力 + 换塔）
// 从没进过判据。量具读错对象比没有量具更坏（G-14 ⑯ 家族）。\b 与预算数一起钉住。
{
  const regSrc = readSrc('tools/regress.js');
  ok(regSrc.indexOf("+ tag + '\\\\b") >= 0,
    '节奏探针按标签取值必须带词边界（否则 [B 会先撞上 [B0 选塔]）');
  ok(/r\.vow >= 0 && r\.vow <= 9/.test(regSrc) && /预算 2 \/ 1 \/ ≤9 \//.test(regSrc),
    '立誓屏预算与读数同档：≤9（三条路 + 五条助力 + 换一座塔），印刷文案不许留旧的 8（首屏 2 = 开局动词 1 + 设置 1）');
  // 2026-12-02 10:55：同一族的第二个形状，而且更彻底——`const okRoute = true` 把整张路线审计表
  // 变成了祈祷：量具内部的读数断言红了（sim 的 HP 带小数 ⇒ 四条路线全「读数失败」，结论照打），
  // 闸门仍然印 ✓。闸门必须按退出码判，软结论（等人拍板的设计问题）留在工具内部，不进合取。
  ok(regSrc.indexOf('const okRoute = route.code === 0') >= 0,
    'regress 按退出码判路线审计（不许再写死 okRoute = true）');
  {
    const routeSrc = readSrc('tools/route-audit.js');
    ok(/真实终局（打完碑魔）：\[\\d\.\]\+\\\/\[\\d\.\]\+/.test(routeSrc),
      '路线审计的终局读数要认小数 HP（maxHp 由倍率算出，写死 \\d+ 会把四条路线全判成读数失败）');
    ok(routeSrc.indexOf('const hard = [') >= 0 && routeSrc.indexOf('const soft = [') >= 0,
      '路线审计把「读数断言（硬）」与「设计结论（软）」分开：设计问题不参与闸门判定');
  }
}

// 2026-12-02 01:xx：「作者声明必须活到最后」。钟塔第 5 层的 `put:{r:[[3,4]]}` 被 vault 的金币袋
// 盖掉且不报错，于是楼层卡说「锁着红门」而那里是黄门、右下那把红钥匙一扇红门都没有。
// 两道守卫缺一不可：袋内落物必须先找空地；生成结束后要逐格复核 authored 的每一格。
{
  const forgeSrc = readSrc('tools/forge.js');
  ok(forgeSrc.indexOf('被自动放置覆盖成了') >= 0,
    'forge：自动放置之后必须逐格复核作者声明的 put/at/出入口（盖掉就报错）');
  ok(/const freeIn = \(c\)/.test(forgeSrc) && forgeSrc.indexOf('里没有空地放金币') >= 0,
    'forge：vault 袋内落金币必须先找空地，不许直接写「o」盖掉设计稿');
}

// ── 「血薄了」三档信号共用一个阈值（2026-12-02 换视角诊断）──
// 曾分别写 25 / 30 / 30：26% 时血条常态色而状态句已经写「快撑不住了」，信号互相打脸。
{
  const m = mainSrc;
  // 钉「由 D.hpLowShare 派生」，不钉字面值 30——钉字面值会在下次调宽时假红（14:0x 的教训）
  ok(/const HP_LOW = Math\.round\(\(D\.hpLowShare \|\| 0\.3\) \* 100\)/.test(m),
    '「血薄了」的阈值由 D.hpLowShare 派生（不许再写死一个数）');
  const uses = (m.match(/pct <= HP_LOW/g) || []).length;
  ok(uses >= 3, `血条脉动 / 立绘 sad / 状态句三处都读 HP_LOW（实 ${uses} 处）`);
  ok(!/pct <= 25/.test(m) && !/pct <= 30/.test(m), '三处不再各写各的数（25 / 30 一个都不许留）');
  // 2026-12-12 17:0x：分母也是假的——12-11 取消生命上限后 hp 能到 maxHp 的几倍（sim 锈塔第 2 层
  // 就 88/34）⇒ 比例恒被截到 100%，上面三档信号一起变成哑的。分母统一走 Engine.hpRef()。
  const refUses = (m.match(/Engine\.hpRef/g) || []).length;
  ok(refUses >= 2, `血条比例的分母走本局峰值（refreshHud + 战斗预览两处，实 ${refUses} 处）`);
  ok(!/const maxHp = s\.maxHp \|\|/.test(m), '血条分母不许再退回 s.maxHp（换塔会缩回该塔起始值）');
  const dataSrc = readSrc('js/data.js');
  ok(/const hpLowShare = 0\.3;/.test(dataSrc) && /npcs, npcOn, hpLowShare,/.test(dataSrc),
    '残血阈值在 data.js 单源并导出（引擎 / HUD / 画布暗角 / 小游戏都读它）');
  const engH = stripComments(readSrc('js/engine.js'));
  ok(/function hpRef\(\)/.test(engH) && /s\.flags\.hpPeak = peak/.test(engH),
    '引擎提供 hpRef()：峰值读一次记一次，跟着存档走');
  ok(/if \(s\.hp < ref \* \(D\.hpLowShare \|\| 0\.3\)\)/.test(engH)
    && !/hasRing\('bulwark'\) && s\.maxHp > 0 && s\.hp \/ s\.maxHp < 0\.3/.test(engH),
    '基石之环按峰值判（旧的「按 maxHp 判」必须消失：第 3 章换塔后 maxHp 缩回 82，判据永远不成立）');
  const renH = stripComments(readSrc('js/render.js'));
  ok(/const low = D\.hpLowShare \|\| 0\.3;/.test(renH) && /state\.flags && state\.flags\.hpPeak/.test(renH),
    '画布低血暗角与 HUD 同源（阈值 D.hpLowShare + 分母 hpPeak）');
  const entrySrc = readSrc('wechat/wxgame/src/main-entry.js');
  ok(/g\.Engine\.hpRef/.test(entrySrc),
    '小游戏 HUD 的低血变色也读 hpRef（canvas 不继承 H5 的血条 class，分母得自己取对）');
}

// ── 转发「我这串码」的取码口（2026-12-12 18:0x，结 16:0x 社交审计留的中待办）──
// `#myCode` 只在**开过榜面板**（或死亡页/结算页）时才写，而「战斗中随手点右上角转发」是社交面
// 最常见的一次 ⇒ 本该最常发的那条路恰好没有码：卡片退回标语、query 为空。
// 钉两件事，缺一不可：main.js 有这条出口；小游戏真的**调**它。
// 只查「字符串在文件里」等于没查——删掉调用点、留下注释也全绿，所以第二钉锚在 shareCode 段内。
{
  const m = stripComments(mainSrc);
  ok(/myCode:\s*\(\)\s*=>/.test(m),
    'window.__tm.myCode 出口在（清理「未使用的导出」时别把它当死代码删了：小游戏转发靠它取码）');
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const sc = (e.match(/function shareCode\(\)[\s\S]*?\n\}/) || [''])[0];
  ok(sc.length > 0 && /W\.__tm\s*&&\s*W\.__tm\.myCode/.test(sc),
    'shareCode() 在两个码元素都读不到时回退到 __tm.myCode（判据锁在这一段内，不是全文件）');
  ok(!/Challenge\.encode\s*\(/.test(sc),
    'shareCode() 自己不拼码（两套编码器分叉那天，「这链接是谁的那一局」就说不清了）');

  // 刻度戳（2026-12-12 18:0x 自检·数据与存档面）：名录那一份一直盖 `fs`，最近一局这一份从来没盖。
  // 转发出口是第一个拿最近一局去编层号的地方 ⇒ 22 刻度的 13 层会被当成 46 刻度的 13 层。
  const lr = (m.match(/function saveLastRun\(sum\)[\s\S]*?\n  \}/) || [''])[0];
  ok(/fs:\s*View\.FLOOR_SCALE/.test(lr),
    'saveLastRun 盖刻度戳（与 saveBoard 同一条规矩：没戳的记录换刻度时无从识别）');
  const mc = (m.match(/function myCodeRun\(\)[\s\S]*?\n  \}/) || [''])[0];
  // 2026-12-13：那条判断收进 `migrateRun(rec)` 一处（`myCodeRun` 与榜面板的「和自己比」共用），
  // 所以这条钉从「某一行怎么写」改成「走那道哨兵 + 哨兵里的判据没被写反」——
  // 钉实现形式的话，把两处并成一处反而假红（这一轮真踩了一次）。
  const mr = (m.match(/function migrateRun\(rec\)[\s\S]*?\n  \}/) || [''])[0];
  ok(/migrateRun\(last\)/.test(mc),
    'myCodeRun 走 migrateRun（刻度迁移只许一处：第二个出口不许重写「有戳且不是这一版」）');
  ok(/rec\.fs\s*&&\s*rec\.fs\s*!==\s*View\.FLOOR_SCALE/.test(mr)
    && /View\.migrateFloorRecs\(\[rec\]\)/.test(mr),
    'migrateRun 只迁「有戳且不是这一版」（无戳的存量不许一律 +17）');
}

// ── 榜面板页脚的「我的码」（2026-12-13 09:1x 加练 社交）──
// H5 榜面板底部有 `#myCode` + 「复制码」，画布版两样都没有 ⇒ 微信里玩家看不到自己那串码，
// 只能靠转发带走（想手抄/贴群时无路）。钉四件事：读的是 main.js 写好的那份、标签不写死、
// 复制走平台 API 且自己不编第三份判据、页脚位置真的从行数预算里让出来（满榜不许压到关闭键）。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const pb = (e.match(/function paintBoardScreen\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(pb.length > 0 && /textOf\('myCode'\)/.test(pb) && /indexOf\('——'\)/.test(pb),
    '榜页脚读 `#myCode` 并按占位符前缀过滤（码不在这里编，只转述 main.js 写好的那份）');
  ok(/textOf\('myCodeLabel'\)/.test(pb),
    '页脚标签转述 `#myCodeLabel`（写死一句会在「最近一局是败局」时说谎——那句判据在 main.js）');
  const cp = (e.match(/function copyBoardCode\(\)[\s\S]*?\n\}/) || [''])[0];
  ok(cp.length > 0 && /wx\.setClipboardData/.test(cp) && /_ov\('btnCopyCode'\)/.test(cp),
    'copyBoardCode 先走 wx 剪贴板、拿不到 API 才退回 `#btnCopyCode`（小游戏没有 DOM 选择，H5 那条退路在真机上是空的）');
  ok(!/encodeChallenge|Challenge\.encode/.test(cp),
    'copyBoardCode 不自己拼码（复制必须是「屏上那串」，不是另编一串）');
  // 2026-12-13 10:1x（待办 9149 · 无码空态）：原来钉的是字面量 `hasCode ? 100 : 60`——那正是
  // 「两处各写一个三元」的病根（行数预算一个、好友榜带高一个，改一处漏一处）。现在的判据是
  // **单源 + 两处都读它**，外加「无码那支也得画一行」，所以钉的从「某个数」改成「这个数的用法」。
  ok((pb.match(/hasCode \? 100 :/g) || []).length === 1 && /const baseFoot = hasCode \? 100 : \d+;/.test(pb)
    && /const footH = baseFoot \+ hintH;/.test(pb),
    '页脚预算单源：baseFoot 一个三元 + footH=baseFoot+hintH（行数预算与好友榜带高读同一份）');
  ok((pb.match(/bottom - footH/g) || []).length >= 2,
    '行数与好友榜带高都从 footH 让位（无码时也让：不让的话空态那行会把好友榜带压成半行）');
  ok(/\} else \{[\s\S]{0,600}?fillText\(ht, bx \+ 14, bottom - \d+\)/.test(pb)
    && /const hint = codeTxt \|\|/.test(pb),
    '无码时页脚仍画一行、字取 `#myCode` 的占位（空态不空；措辞不在画布里写第二份）');
}

// ── 榜画布端的「读法」与交互（2026-12-15 06:0x 加练 社交）──
// H5 榜面板有 note（今日之约／旧世界／被冲掉…）、表头图例、图例2（影子勇者是谁）、按档空态、
// 页签切换、整行点 `data-tip` 念解读；画布端此前只正则抓 `.bd-row` 六列 + 写死一句空态。
// 原则仍是「转述同一份 #boardList / #boardTabs DOM」，所以钉的是读源与路由，不是画布再写一份措辞。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const pb = (e.match(/function paintBoardScreen\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(/blockText\('bd-note'\)/.test(pb) && /blockText\('bd-legend'\)/.test(pb)
    && /blockText\('bd-legend bd-legend2'\)/.test(pb) && /blockText\('bd-empty'\)/.test(pb),
    '画布榜读 `.bd-note` / `.bd-legend` / `.bd-legend2` / `.bd-empty` 四块（从 #boardList 同一份 DOM 转述，不在画布另写文案）');
  ok(/data-tip="([^"]*)"/.test(pb) && /tip:\s*r\.tip/.test(pb),
    '榜行带出 data-tip 并登记整行热区（可点的单位是整行，同 H5 tapTip）');
  ok(pb.indexOf('榜上还没有你——通关一次') < 0,
    '画布不再有写死的空态句（按档空态由 View.boardModel 的 empty 决定，画布只转述）');
  const tabsRe = (e.match(/const tre = \/[^\n]*btab[^\n]*data-f[^\n]*/) || [''])[0];
  ok(tabsRe.length > 0 && /boardTab: t\.id/.test(e),
    '页签解析带 data-f 并登记 boardTab 热区（此前只画不点）');
  const rt = (e.match(/function routeGenericOverlay\([\s\S]*?\n\}/) || [''])[0];
  ok(/hb\.boardTab/.test(rt) && /typeof tmT2\.boardTab === 'function'/.test(rt) && /hb\.tip/.test(rt) && /__tm|tmW\.warn/.test(rt),
    'routeGenericOverlay 接住 boardTab（切筛选重开榜）与 tip（走 warn 提示条通道）');
  const m = stripComments(mainSrc);
  ok(/boardTab:\s*\(f\)\s*=>\s*\{\s*boardFilter\s*=\s*String\(f \|\| 'all'\);\s*openBoard\(\);/.test(m),
    'window.__tm.boardTab 出口在且走 openBoard 唯一一段「设 filter→重开榜」（画布不另存筛选状态）');
}

// ── 榜「勇者」/「结局」两列拆段 + 截断必带「…」（2026-12-15 12:0x）──
// 画布旧版把 `.bd-name` / `.bd-end` 整格剥标签拍平成一句：名字+脚注被塞进 40–104px 再硬砍
// （390「第八位勇者·川 剑断在」、320「第八位」无省略号），结局读成「未竟 S」。
// 截断单源收进 textfit.fitEllipsis（纯函数），画布榜只从同一份 DOM 分段取、不再写第二份。
{
  const { fitEllipsis } = require('../wechat/wxgame/src/textfit.js');
  const mtx = (s) => String(s).length * 10;
  ok(typeof fitEllipsis === 'function', 'textfit 导出 fitEllipsis（单行截断补「…」的单一实现）');
  ok(fitEllipsis('第八位勇者·川', 120, mtx) === '第八位勇者·川',
    'fitEllipsis：放得下原样返回（不白白截断）');
  const cut = fitEllipsis('第八位勇者·川', 40, mtx);
  ok(cut.slice(-1) === '…' && mtx(cut) <= 40 && cut.length > 1,
    'fitEllipsis：超宽截断必带「…」且不超宽（' + cut + '）');
  ok(fitEllipsis('', 40, mtx) === '' && fitEllipsis('abc', 0, mtx) === 'abc',
    'fitEllipsis：空串/0 宽边界不改字');
  ok(fitEllipsis('abcdef', 5, mtx) === '',
    'fitEllipsis：连一个字 +「…」都放不下时返回空串（不硬塞超宽串）');

  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const pb = (e.match(/function paintBoardScreen\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(pb.indexOf("pickField(inner, 'bd-name')") < 0
    && pb.indexOf("pickField(inner, 'bd-end')") < 0
    && /bd-rnote/.test(pb) && /bd-vowtag/.test(pb) && /bd-margin/.test(pb),
    '画布榜「勇者/结局」从 .bd-rnote / .bd-vowtag / .bd-margin 分段取（不再整格剥标签拍平）');
  ok(/fitEllipsis\(/.test(pb) && !/name\.slice\(/.test(pb) && !/let name = r\.name/.test(pb),
    '名字截断走 textfit.fitEllipsis（截断必带「…」），不再 while slice 硬砍');
  ok(/const rowH = 26, rowH2 = 33;/.test(pb) && /const rowHeightOf = \(r\) =>/.test(pb) && /const hasSub = \(r\) =>/.test(pb)
    && /accH \+ hh \+/.test(pb),
    '带脚注/世界戳的行高 33、单行 26，行数预算逐行累加（不再拿单一 rowH 估）');
  ok(/_boardRows\.push\(/.test(pb) && /__TM_BOARD_ROWS__ = \(\) => _boardRows/.test(e),
    '探针 __TM_BOARD_ROWS__ 从真画出去的那份记（冒烟据它判名字/脚注/余裕）');
  ok(!/t\.length > 8 && ctx\.measureText/.test(pb) && !/ht\.length > 4 && ctx\.measureText/.test(pb),
    '榜页脚两处手写截断并进 fitEllipsis（同一段里不再各写一套 while slice）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function boardRowsCheck\(/.test(sm) && /剑断在\|停在/.test(sm) && /!\/…\$\/\.test\(longRow\.nameShown\)/.test(sm)
    && /boardRowsCheck\(\)/.test(sm),
    'smoke 新增 boardRowsCheck：脚注与名字拆开 / 截断必带… / 结局与余裕分家，且进了总判定');
}

// ── 画布榜窄屏列宽照 H5 断点（2026-12-15 14:0x · 加练 社交）──
// H5 css ≤340 藏「步」列（`.bd-steps{display:none}`，列序 18 1fr 58 24 48）、≤380 收窄结局/层列；
// 画布端此前不分断点写死六列 ⇒ 320 档名字列只剩 58px，「第八位勇者·川」被截成「第八位勇…」，
// 区分三位影子勇者的字（川/岩/鸦）读不到。判据：断点值从 css 现读并钉住画布与它同值。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const css = cssSrc;
  const pb = (e.match(/function paintBoardScreen\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  const m340 = (css.match(/@media \(max-width: 340px\) \{(?:(?!@media)[\s\S])*?\.board-panel \{ --bd-cols: ([^;]+);/) || [])[1] || '';
  const m380 = (css.match(/@media \(max-width: 380px\) \{(?:(?!@media)[\s\S])*?\.board-panel \{ --bd-cols: ([^;]+);/) || [])[1] || '';
  const hide340 = /@media \(max-width: 340px\) \{(?:(?!@media)[\s\S])*?\.bd-steps \{ display: none; \}/.test(css);
  ok(hide340 && m340.trim().split(/\s+/).length === 5 && m380.trim().split(/\s+/).length === 6,
    'H5 断点仍在（≤340 藏「步」五列 / ≤380 六列收窄：' + m380.trim() + ' / ' + m340.trim() + '）');
  ok(/const narrow = w <= 340, mid = w <= 380;/.test(pb) && /const showSteps = !narrow;/.test(pb)
    && /const endW = mid \? 58 : 70/.test(pb),
    '画布榜断点与 H5 同值（≤340 藏步 / ≤380 结局列 58），不再写死六列');
  ok(/if \(i === 5\) return innerR - timeW;/.test(pb)
    && /\(showSteps \? stepsW \+ colGap : 0\)/.test(pb)
    && /return colX\(3\) - colGap - endW;/.test(pb),
    '列位从右往左现算（藏「步」时不让空槽，结局/层紧贴用时）');
  ok(/\['位', '勇者', '结局', '层', '步', '用时'\]\.forEach\(\(t, i\) => \{[\s\S]{0,90}if \(i === 4 && !showSteps\) return;/.test(pb),
    '表头与数据行同一判据藏「步」（不出现表头有字、格子空的错位）');
  ok(/stepsShown/.test(pb) && /_boardRows\.push\(\{[\s\S]{0,300}stepsShown/.test(pb),
    '探针记 stepsShown（冒烟据此判 320 档「步」没画 / 宽屏照画）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/r\.stepsShown/.test(sm) && /sw <= 340/.test(sm) && /320 档/.test(sm)
    && /sw <= 340 && longRow\.nameShown !== longRow\.name/.test(sm),
    'smoke boardRowsCheck 按 320/宽屏两支断言（步列藏 + 10 字名/勇者名读全）');
}

// ── 死亡页的「血线」（2026-12-02 12:2x，结 07:01 变体 1 诊断留的缺口）──
// 死因只说最后一击，玩家据此只会去堆攻；「血从第 N 层起就不够」才指向这一层之前的走法。
// 三处缺一不可：引擎记账（f 用进度号、同层留最薄）、View 造句（不许自己换刻度）、main 接上。
{
  const eng = stripComments(readSrc('js/engine.js'));
  ok(eng.indexOf('s.flags.hpT = []') >= 0 && (eng.match(/s\.flags\.hpT = \[\]/g) || []).length >= 2,
    '血线按塔作废：enterTower 与 devJump 两条换塔路径都清空（换塔＝满血重来）');
  ok(eng.indexOf('D.progressNo(target)') >= 0,
    '血线记的是进度号（`floorLabel` 直接吃；存 0 基下标会同时错层号与塔名）');
  ok(/else if \(s\.hp < row\.hp\)/.test(eng),
    '同一层只留最薄的那次（下楼补满再上来不许把紧张抹掉）');
  ok(/if \(!Array\.isArray\(f\.hpT\)\) f\.hpT = \[\]/.test(eng),
    'sanitizeSave 归一 hpT：老档缺这一位给空表（它是报表，不参与结算，不许因此拒收整份档）');
  ok(/if \(!isFiniteNum\(f\.hpPeak\) \|\| f\.hpPeak <= 0\) f\.hpPeak = Math\.max\(1, p\.hp \|\| 0, p\.maxHp \|\| 0\)/.test(eng),
    'sanitizeSave 归一 hpPeak（血条分母）：坏值按当前血重算，且不抬到 hp 之上（那是自激）');
  ok(/const ref = hpRef\(\);\s*\n\s*const f = s\.flags\.hpT/.test(eng),
    '血线记账的分母与 HUD 同源（hpRef，不是 maxHp）');

  const v = stripComments(viewSrc);
  ok(v.indexOf('function hpLine(trace, label)') >= 0 && /hpLine, HP_TIGHT,/.test(v),
    'View.hpLine 存在且导出（第三个参数是层号翻译函数，与 rivalVerdict 同形）');
  ok(v.indexOf("if (o.hpLine) out.push(o.hpLine)") >= 0
    && v.indexOf("if (o.hpLine) out.push(o.hpLine)") < v.indexOf("out.push('败局也算履历"),
    '血线排在摘要第一条（诊断压过安慰）');

  const m = stripComments(mainSrc);
  ok(m.indexOf('hpLine: View.hpLine(s.flags.hpT, D.floorLabel)') >= 0,
    '死亡页把血线接进 deathBrief（刻度换算只在 D.floorLabel 一处）');
}

// 2026-12-02 17:5x：虚拟时间预算被吃完时，`ui-check` 的 dump 拿到的是**跑到一半的 out**——
// 尾部字段压根没赋值，闸门就报「再走一格真的动了」红，与「锁没放」长得一模一样（整轮 regress 里
// 红过两次、单跑全绿）。兜底＝缺尾部哨兵就翻倍预算重跑一次。这条兜底本身也得有人守。
{
  const uit = readSrc('tools/ui-test.js');
  ok(/const complete = \(o\) => !!\(o && o\.battleAbort && o\.battleAbort\.doneMoved !== undefined\)/.test(uit)
    && /dump\(240000\)/.test(uit),
    'ui-test 有「读数不完整 → 翻倍预算重跑」的兜底（缺了它，截断的读数会被当成真红/真绿）');
}

// 图鉴剪影判据的接线（2026-12-04）：判据从「近黑占比」换成「不透明本体覆盖率」——
// 前者量的是**这一格是哪套管线画的**（矢量平涂 11–38% / 位图带 rim 5–25%），
// 同一只怪冷/热两态能差 20 个点，`W` 怨灵热态 5–6% 假红、冷态 16–21% 假绿（记了六轮的「偶发假红」就是它）。
// 静态钉守三件事：①探针量 alpha≥200 ②断言读 codexOpaque 且上界 70（回到 92 等于怎么画都绿）
// ③位图到达后图标自己重画一次（否则图鉴里的怪永久停矢量造型，与棋盘两种长相）。行为证据在 ui-test 与截图。
{
  const uiCheckSrc = readSrc('tools/ui-check.html');
  const uitSrc2 = readSrc('tools/ui-test.js');
  const rSrc2 = readSrc('js/render.js');
  ok(/a >= 200/.test(uiCheckSrc) && /out\.codexOpaque = /.test(uiCheckSrc),
    '剪影探针量的是不透明本体（alpha≥200），不是近黑占比');
  ok(/out\.codexOpaque\.every\(\(p\) => p >= 8 && p <= 70\)/.test(uitSrc2)
    && uitSrc2.indexOf('out.codexDark.every') < 0,
    'ui-test 按覆盖率 8–70 判（不再按近黑占比判；上界回到 92 就退化成「怎么画都绿」）');
  const iPI = rSrc2.indexOf('function paintIcon');
  const piBody = iPI < 0 ? '' : rSrc2.slice(iPI, iPI + 2400);
  ok(/cv\.__bmpHooked = true;/.test(piBody) && /cv\.__bmpHooked\)/.test(piBody)
    && /addEventListener\('load', fire\)/.test(piBody),
    'paintIcon 在位图到达后重画一次（位图没解码完时图标不许永久停在矢量造型）');
}

// ── 「去第 N 层找掌柜」里的 N（2026-12-03 06:1x 自动轮）──
// 锈塔重排把秤房从第 3 层挪到第 4 层，而**指路这一整条线**没跟着搬：碑文、盾谱小传、两条格挡提示、
// 卡关条、买完盾谱的回执、结局那张告别纸条，九处仍写「第 3 层」。第 3 层（锁孔）没有摊子——
// 新玩家照着找过去是一层空屋，而「没学格挡」正是最需要被指对的那一次。
// 判据只从地图出（锈塔第一块 `M` 砖的塔内层号），文案里的数字必须等于它；下次搬摊子会红。
{
  // 「哪几层有秤」只从 data 一份出：`D.stallFloors`（地图 M 砖现算）。量具也跟着读它——
  // 否则量具自己扫一遍地图，就是第四份实现（文案九处 + 代码三处就是这么漂开的）。
  const stallAt = (GD.stallFloors || [])[0];
  const no = stallAt == null ? -1 : GD.floorNo(stallAt);
  ok(Array.isArray(GD.stallFloors) && GD.stallFloors.length >= 4,
    `D.stallFloors 导出（${(GD.stallFloors || []).length} 层有秤，跨四座塔）`);
  ok(stallAt >= 0 && no >= 1, `掌柜的摊在锈塔第 ${no} 层（与地图 M 砖一致，不是文案常数）`);
  ok(stripComments(mainSrc).indexOf("indexOf('M')") < 0,
    'main.js 不再自己扫地图找秤（stallFloorInTower / renderShop / nearestShopFloor / 红钥匙兜底四处后三处已收）');
  const tut = [stripComments(storySrcTop), stripComments(mainSrc)].join('\n');
  // 「第 <数字> 层」后面十个字内出现「掌柜 / 摊」= 一句指路。动态句（`${shop}` / `{stall}`）不会被 matchAll 抓到。
  // 2026-12-03 07:2x 起判据从「层号全是第 4 层」升级成「**一处静态指路都不许有**」：
  // 格挡那六句整条改写（`{where}` / `{compass}` 现算），静态写法在哪儿都是把地图当常数。
  const hits = [...tut.matchAll(/第 (\d+) 层[^。；\n"'`]{0,10}(?:掌柜|摊)/g)].map((x) => Number(x[1]));
  ok(hits.length === 0, `文案里没有静态层号的指路句（${hits.length} 处；有＝把地图当常数，摊子一搬就指空屋）`);
  // 碑文那句「金币在第 N 层有处花」后面不带「掌柜/摊」，靠上面那个正则抓不住（第一版就漏了它）。
  // 2026-12-12：那句话的数当时是对的，但它仍是**抄来的常数**——这一枚碑文哪天挪去灰塔，
  // 「第 2 层」立刻变假话。改成不依赖层号（「金币只在一台秤上有用」），这条钉反过来守「别写回去」。
  ok(tut.indexOf('有处花') < 0, '碑文不再写死「金币在第 N 层有处花」（层号只许一处源）');
  // 2026-12-13 用户：「直接说商店里可以购买镜子不就好了吗，搞这么复杂干嘛」——统一说「商店」。
  ok(tut.indexOf('金币在商店里才有用') >= 0, '碑文说金币唯一的出口是商店（不依赖层号）');
  // 同一轮：玩家视角的指路不许再出现「下一层的秤」「第 N 层的秤」这类要绕三步的说法
  // （下一层在哪 → 那层有秤 → 秤就是商店）。层号与相对位置一律不写。
  ok(!/下一层的秤|上一层的秤|层的秤上|秤上有面镜子/.test(stripComments(storySrcTop)),
    '台词里不再用「N 层的秤」绕弯指商店');
  // ---------- 劝告句墓碑（2026-12-12 用户：「'碰之前先掂量掂量，掂量不清就绕'，不要说这样的废话」）----------
  // 判据：一句话如果只是**命令玩家小心**，却既不给手段、也不给数字、也不指向任何可做的事，
  // 它占的是玩家本来用来算账的那几秒。这一族句子已逐条删/改写（sisterTalk / candle1 / stele×2 /
  // firstDoor / hints.opening·fight·low / dryAsh / ch4），清单在这里当墓碑——写回来就红。
  // 注意这是「关键词命中即人工复核」，不是「一律不许」：命中后先问「删掉它玩家少了什么」，
  // 答「什么也没少」才删（例如「别急着拔剑——看看你腰上」不算：后半句给了动作）。
  const preach = ['掂量', '别硬闯', '先想清楚', '才有资格谈', '塔不同情', '什么都好办', '别拿命去试', '别急着回答'];
  const back = preach.filter((w) => stripComments(storySrcTop).indexOf(w) >= 0);
  ok(back.length === 0, `劝告式空话没有再写回剧本（命中：${back.join(' / ') || '无'}）`);
  ok(tut.indexOf('第三层') < 0, '文案里不再出现中文数字「第三层」（这一处漏过一整轮）');
  // 结局那张告别纸条：位置与落款各一条（它是全作唯一一张「纸上签名」）
  ok(stripComments(mainSrc).indexOf('第二层的货摊') >= 0, '告别纸条写的是第二层（与地图 M 砖同锚）');
}

// ── 「本塔的盾谱在哪」三态（2026-12-03 07:2x 自动轮）──
// 格挡那六句一直写「第 2 层有半部盾谱，或去第 4 层找掌柜买」，实测三条全不成立：
// ①`j` 砖全作只有锈塔第 2 层一处；②矮塔的旧秤只挂药/攻/防（engine 的 TOWER_SHOP_IDS），盾谱不上架；
// ③灰塔钟塔连砖都没有 ⇒ 玩家在灰塔缺血时被指去两台只卖前两样东西的秤。
// 判据全部从地图现算：三态各挑一层验证，层号必须等于地图上的 `j` / `M` 砖。
{
  const book = (GD.bookFloors || [])[0];
  ok(Array.isArray(GD.bookFloors) && GD.bookFloors.length === 1 && !GD.towerOf(book).main
    && !GD.towerOf(book).main, `半部盾谱只有一处，在锈塔第 ${book == null ? '?' : GD.floorNo(book)} 层（地图 j 砖）`);
  const rust = GD.blockSourceInTower(GD.towers[0].floors[0]);
  ok(rust.kind === 'brick' && rust.floor === GD.floorNo(book), '锈塔：说「地上有一本」，层号与 j 砖一致');
  const ash = GD.towers.filter((t) => t.name === '灰塔')[0];
  const bell = GD.towers.filter((t) => t.name === '钟塔')[0];
  ok(GD.blockSourceInTower(ash.floors[0]).kind === 'shop' && GD.blockSourceInTower(bell.floors[0]).kind === 'shop',
    '灰塔 / 钟塔：盾谱在旧秤上（2026-12-11 起按货单判，不再拿「塔里没有 j 砖」当没有盾谱）');
  const main = GD.towers.filter((t) => t.main)[0];
  const shopSrc = GD.blockSourceInTower(main.floors[0]);
  ok(shopSrc.kind === 'shop' && shopSrc.floor === GD.floorNo(GD.stallFloors.filter((f) => GD.towerOf(f) === main)[0]),
    '无名塔：说「摊上有」，层号就是本塔第一台秤（主塔货架含盾谱，矮塔不含）');
  // 文案侧：两句都不许再写死层号（`{compass}` 由调用处现算；「盾谱在哪」走 blockWhereText）
  ok(/block:\s*'[^']*\{compass\}/.test(storySrcTop) && /block:\s*\[\['精灵',[^\]]*\{compass\}/.test(storySrcTop),
    '格挡两句都留了 {compass} 占位，层号交给调用处现算');
  ok(/function blockWhereText\(floor\)[\s\S]{0,400}D\.blockSourceInTower\(floor\)/.test(mainSrc)
    && /blockWhereText\(s\.floor\)/.test(mainSrc),
    '「盾谱在哪」由 blockWhereText 现算并接进卡关条（没有第二处手写层号）');
  ok(stripComments(mainSrc).indexOf('第 2 层有半部盾谱') < 0
    && stripComments(mainSrc).indexOf('去第 2 层拿盾谱') < 0,
    'main.js 不再写死「第 2 层有半部盾谱 / 去第 2 层拿盾谱」');
  // 「还没学格挡」那条卡关条：以前只在进度 1–4 层（＝锈塔）发，而跳过锈塔直上无名塔的人
  // 从没被告诉过摊上有盾谱 ⇒ 判据改成「本塔有确定来路」，无名塔现在也会说。
  ok(/const blockTip = !s\.flags\.hasBlock && s\.floor >= 1 && D\.blockSourceInTower\(s\.floor\)\.kind !== 'none'/.test(mainSrc),
    '「还没学格挡」按本塔有没有来路判，不再写死 1–4 层');
}

// ── 纸面不出现真名（2026-12-01 定；main.js 这一层当时整层漏扫）──
// story/view/data 三处 12-01 已收口，但 warn/log/结算纸条这些**运行时拼接**的句子不在那三份里：
// 「守灯人：打不过」「秦权今天松了口」「——秦权」一直在玩家眼前。判据＝剥掉注释后，
// 除了别名表（老存档 metChars 里还是旧串）与立绘配色映射，正文不许再出现这两个词。
{
  const lines = stripComments(mainSrc).split('\n')
    // 例外只给两处结构表：别名表（老存档 metChars 里还是旧串）＋立绘配色那条 `line.who === '…'` 链
    .filter((l) => l.indexOf('CHAR_ALIAS') < 0 && l.indexOf('dlg-who') < 0 && l.indexOf("line.who === '") < 0);
  const body = lines.join('\n');
  ok(body.indexOf('守灯人') < 0, 'main.js 玩家可见文案里不再有「守灯人」（12-01 起只叫老者）');
  ok(body.indexOf('秦权') < 0, 'main.js 玩家可见文案里不再有真名「秦权」（纸面只叫掌柜）');
  ok(/字迹是掌柜的/.test(mainSrc) && /——掌柜」/.test(mainSrc),
    '告别纸条的落款是称呼「掌柜」，与别名表的方向一致');
}

// ── 2026-12-03 09:0x：「点了没反应」在触屏上的两处（锁卡回执 / 榜行可点）──
// 这一族不是崩，是手感：点下去屏幕上什么都没变，玩家只会再点一次、然后放弃。
// 判据都在「说得出话」的一侧——CSS 里那段抖动真存在、JS 真去挂它、图例真在说「点一行」。
// 不抄文案的地方：行那句现算（`boardRowTip`）由 regress 的 board 场景读渲染结果，这里只钉「有入口」。
{
  const cssCode = stripComments(cssSrc);
  ok(/@keyframes twDeny \{[\s\S]*?translateX\(-3px\)[\s\S]*?translateX\(3px\)/.test(cssCode),
    '锁卡抖动的关键帧存在，且是真的位移（不是只改个边框色就算「反馈」）');
  ok(/\.tw-card\.deny \{ animation: twDeny 0\.28s/.test(cssCode),
    '.tw-card.deny 绑上 twDeny（类挂上了却没有动画＝屏幕上什么都没发生）');
  // 减动效那两条：媒体查询与 fx-low 都要给一个「不动但有回执」的替代（否则减动效玩家又回到点了没反应）。
  // 选择器必须带 `html` 那一段：这两条写在 `.tw-card.deny` 基础规则之前，同特异性下后写的赢，
  // 少一级就等于「减弱动效时照样抖」（不是风格问题，是眩晕）。
  ok((cssCode.match(/html(?:\.fx-low)? \.tw-card\.deny \{ animation: none; border-color:/g) || []).length === 2,
    '减动效与 fx-low 各有一条「不抖但红边」的替代，且都靠 `html` 那级压过基础规则');
  ok(mainCode.indexOf('function denyCard(') >= 0 && /denyCard\(b\);\s*\n\s*warn\(/.test(mainCode),
    '点锁卡先抖卡再补话（只抖不解释＝耍脾气；只解释不抖＝说了但不在眼前）');
  ok(/void b\.offsetWidth;/.test(mainCode),
    '连点同一张卡会重播（先摘类 + 强制回流再加回去，否则第二次点动画不会重启）');
  ok((mainCode.match(/denyTimer = setTimeout\(/g) || []).length === 1,
    '抖动的计时器只有一处：连点不叠定时器（逻辑六问·定时器与监听叠加）');
  ok(viewSrc.indexOf('点一行看解读') >= 0,
    '榜的图例说明「整行能点」（六列在 320 屏只剩 26–40px，角标塞不进行里；图例是唯一不加元素的去处）');
  ok(/\.bd-row \{ cursor: pointer; \}/.test(cssSrc),
    '桌面侧仍靠手形说「能点」，触屏侧靠图例那一句——两条入口都在');
  // HUD 五枚徽记的「点一下念出含义」通道（2026-12-04 02:xx）：🛡 此前是唯一没绑的一颗，
  // 而它又最需要解释（「🛡2」那个 2 是什么）。行为侧由 regress 的 hudmax 真点一次守，
  // 这里只加一条「绑定还在」的静态钉——两种一起才是完整的（静态守存在、探针守生效）。
  ok(/el\.blockPip\.addEventListener\('click'/.test(mainSrc),
    '🛡 格挡徽记有点开通道（不是只有 title：触屏没有 hover）');
  ok((mainSrc.match(/_tipBound = true;/g) || []).length >= 5,
    '五枚徽记都走同一条「点一下念出来」通道（少一枚就是点了没反应）');
}

// ── 小怪缩略可辨量具的清单来源（2026-12-04 04:xx 自动轮）──
// `minion-check` 的 CHARS 与 FAM 一直手抄：清单停在 11-28 的 24 只，而 12-03 重做新增的 16 个砖
// 整整一天**从没被量过**（同 21:47 那轮「量具自己抄旧判据」同型）。现在两者都从
// `Renderer.__minionArt()` 派生；这条钉守「派生」这件事本身——有人把它抄回手写清单就红。
{
  const ren = readSrc('js/render.js');
  const mc = readSrc('tools/minion-check.html');
  ok(/__minionArt:\s*\(\)\s*=>\s*MINION_ART/.test(ren),
    'Renderer 导出 __minionArt（量具清单的唯一来源）');
  ok(mc.indexOf('var CHARS = [], FAM = {}, SHAPE = {}') >= 0
    && /CHARS\s*=\s*Object\.keys\(art\)/.test(mc),
    'minion-check 从 __minionArt 派生清单（不许再手写字符数组）');
  ok(!/var CHARS = \['/.test(mc) && !/var FAM = \{ A:/.test(mc),
    'minion-check 里没有手抄的 CHARS / FAM 字面量（抄一份就是第二份实现）');
  // 形状分组是设计决定：甲虫（钟壳）走拱背，石像（solid 四只）走蹲坐的石头。
  // 它们在 9 层同屏，同族同色，形状再合并回去就是「图上完全分不开而决策相反」。
  ok(ren.indexOf("'[': { c: '构', f: shellShape") >= 0
    && ['{', ':', '^', '%'].every((ch) => ren.indexOf(`'${ch}': { c: '构', f: idolShape`) >= 0),
    '石像四只走 idolShape、甲虫钟壳走 shellShape（形状分开＝决策分开）');
  ok(mc.indexOf('从不共屏') >= 0 && mc.indexOf('coFloor') >= 0,
    'minion-check 判「同屏」而不是判全局（不同层的两只再像也不会混）');
}

// ── 小怪画法的两条覆盖率（2026-12-04 07:0x 自动轮）──
// 起因：`+` 刻痕兽数据上是甲虫（血 584 / 防 30，堆防到 81 就零伤），却画成拳手那一副低伏兽形
// （`} ; _ =` 四只都是 double）——形状说「血厚连击、加血或绕」，数据说「加防白送」。
// 这是「形状承诺与数据相反」那一族（12-03 20:40 焦点D 记的）最后一只。
{
  const ren = readSrc('js/render.js');
  const artBlock = ren.slice(ren.indexOf('const MINION_ART = {'), ren.indexOf('function batShape'));
  // ① 数据表里能打的全都要有画法：漏一只就静默退 emoji（12-03 一次加 16 只，没有一条闸门会红）。
  //    白名单＝四道锁门守（走 drawBossFigure / BOSS_LIGHT）＋会反击的门（7/8/9，画的是门不是怪）。
  global.window = global;
  require('../js/data.js');
  const DD = global.GAME_DATA;
  const artKeys = new Set([...artBlock.matchAll(/(?:'([^']{1,3})'|([A-Za-z0-9_]))\s*:\s*\{\s*c:\s*'/g)]
    .map((m) => m[1] || m[2]));
  const BOSS = new Set(['N', 'Z', 'Y', 'U', '7', '8', '9']);
  const need = Object.keys(DD.monsters).filter((ch) => !BOSS.has(ch) && (DD.monsters[ch].hp | 0) > 0);
  const missing = need.filter((ch) => !artKeys.has(ch));
  ok(missing.length === 0, `每个能打的怪都有剪影（缺画法的：${missing.join(' ') || '无'}）`);
  // ② 12-03 五种角色的形状分组（本版口径）：石像＝蹲坐的石头 / 甲虫＝拱背壳 / 法师＝兜帽 / 拳手＝低伏兽。
  //    旧世界 A–V 与齿塔 8 只有各自的母题形，不在这条表里（角色系统 12-03 才有）——
  //    所以钉的是「新砖这一张表」，不是一条能自动推导的通则（按数值推攻防会把旧世界也卷进来）。
  const ROLE = {
    idolShape: ['{', ':', '^', '%'],
    shellShape: ['[', '+'],
    monkShape: [',', ']', '-'],
    beastShape: ['}', ';', '_', '='],
  };
  const wrong = [];
  Object.keys(ROLE).forEach((fn) => {
    ROLE[fn].forEach((ch) => {
      const re = new RegExp(`'?\\${ch}'?:\\s*\\{\\s*c:\\s*'[^']+',\\s*f:\\s*(\\w+)`);
      const got = (artBlock.match(re) || [])[1];
      if (got !== fn) wrong.push(`${ch}→${got || '缺'}（应 ${fn}）`);
    });
  });
  ok(wrong.length === 0, `五种角色的形状分组不串（${wrong.join(' / ') || '全对'}）`);
  // ③ 形状＝角色的承诺（2026-12-04 07:2x）：同一个形的怪，`trait` 必须一致——因为形状是玩家
  //    「不点也读得出该怎么打」的唯一通道。这条不靠手写表推：直接从数据算。
  //    `+` 刻痕兽 借拳手兽形那次，它正是唯一违反者（beastShape 里 double×4 + 无特性×1），
  //    而 `View.shapeTicket` 的「同一个形，同一个打法」在灰塔就念过了 ⇒ 那句话在无名塔变成假话。
  const shapeByChar = new Map();
  for (const m of artBlock.matchAll(/(?:'([^']{1,3})'|([A-Za-z0-9_]))\s*:\s*\{\s*c:\s*'([^']+)',\s*f:\s*(\w+)/g)) {
    shapeByChar.set(m[1] || m[2], m[4]);
  }
  const byShape = new Map();
  shapeByChar.forEach((fn, ch) => {
    if (!byShape.has(fn)) byShape.set(fn, []);
    byShape.get(fn).push(ch);
  });
  const drift = [];
  byShape.forEach((chars, fn) => {
    const tr = chars.map((ch) => (DD.monsters[ch] || {}).trait || '-');
    if (new Set(tr).size > 1) drift.push(`${fn}: ${chars.map((c, i) => c + '=' + tr[i]).join(' ')}`);
  });
  ok(drift.length === 0, `同形即同角色（串了的：${drift.join('｜') || '无'}）`);
}

// `live-check` 的自更新链（2026-12-04）：上一轮用 curl 裸取 /version.json 拿 403，记成
// 「线上自更新链断了」——假的。这个域名裸路径一律 403，访客靠分享门禁发的 HttpOnly
// cookie（__wb_rsc）识别。量法必须按**访客的顺序**：先打首页拿 cookie，再要 version.json。
// 这两条钉守两件事：① 链检查还在（别删）；② 它不许退回「裸取即判红」那种爬虫视角。
{
  const lc = readSrc('tools/live-check.js');
  ok(/__wb_rsc|set-cookie/i.test(lc) && lc.indexOf('version.json') >= 0,
    'live-check 量自更新链（按访客顺序取 version.json，不是裸取）');
  ok(/if \(bare\.status === 403\) okk/.test(lc),
    'live-check 把「裸取 403」判成门禁正常，而不是断链（爬虫视角≠访客视角）');
  const sp = readSrc('tools/sync-publish.js');
  ok(sp.indexOf('必须同一个提交') >= 0,
    'sync-publish 收尾必须提醒「publish 与源码同一提交」（04:00 那轮只部署提交了源码）');
}

// 形状语言的教学（2026-12-04）：全作原本没有一句话说「同一个形＝同一个打法」——
// 首遇特性只讲单只规则，第二只同形的怪来了老者一声不吭，玩家不知道这条线索存在。
// 现在「同一个形第二次出现」时老者补一句。这组钉守三件事：句子还在、说话人是老者、
// 而且只教一次（`shapeSeen_` 之后必须还有 `shapeTaught_` 那道闸，否则每次同形都念一遍）。
{
  const vw = readSrc('js/view.js');
  const mn = readSrc('js/main.js');
  ok(/function shapeNote\(\)/.test(vw) && /SHAPE_WHY = '精灵：/.test(vw),
    'View.shapeNote 存在且说话人是精灵（引导四问：谁来说）');
  const line = /SHAPE_WHY = '([^']+)'/.exec(vw);
  const shapeLine = line ? line[1] : '';
  ok(shapeLine.indexOf('同一个形') >= 0 && !/[0-9]|血|攻|防|伤害|承伤/.test(shapeLine),
    '形状语言的句子只教线索、不报数值（句子本身不许出现数字或血攻防）');
  ok(/shapeSeen_' \+ key/.test(mn) && /shapeTaught_' \+ key/.test(mn),
    'main 用「见过形」与「教过形」双旗（单旗会把同一句话念一整局）');
  // 行为：念几次才是「教这条线索」，静态钉守不住——直接跑记账函数。
  const T1 = V.shapeTicket({}, 'shellShape', false);
  const T2 = V.shapeTicket({ shapeSeen_shellShape: true }, 'shellShape', false);
  const T3 = V.shapeTicket({ shapeSeen_shellShape: true, shapeTaught_shellShape: true }, 'shellShape', false);
  const T4 = V.shapeTicket({}, 'monkShape', true);
  ok(T1.note === '' && T1.seen === true, '第一次见某个形：只记下，不开口');
  ok(T2.note === V.shapeNote() && T2.taught === true && T2.seen === false,
    '第二个同形：念一次「形已经说了」，并记下教过');
  ok(T3.note === '' && T3.seen === false && T3.taught === false, '第三个同形起彻底安静');
  ok(T4.note === '' && T4.seen === false, '首遇那一战让位给特性规则（同一槽不许两句话打架）');
  ok(!/[0-9]|血|攻|防|伤害|承伤/.test(V.shapeNote()), '形状语言的句子不报数值（只教线索）');
}

// ── 战斗公式的特性口径只许有一份（2026-12-04 08:0x）──
// `predictBase`（战前面板 / 实战承伤 / 缠斗账）与 `margin`（图鉴边际收益）原先各写了一遍
// solid（敌防视为我攻−1）/ magic（我防视 0）/ double（×1.7）。行为断言在 `engine-test`（逐只相等），
// 这里守的是「不许再长出第二份」：同一口径出现两次，改一处就分裂，而分裂只在下一次调数值时才暴露。
{
  const eng = stripComments(readSrc('js/engine.js'));
  const body = (name) => {
    const m = eng.match(new RegExp('function ' + name + '\\([^)]*\\) \\{([\\s\\S]*?)\\n  \\}'));
    return m ? m[1] : '';
  };
  const pb = body('predictBase');
  const mg = body('margin');
  ok(!!pb && !!mg, '找得到 predictBase 与 margin 的函数体（找不到就等于这条断言没在守任何东西）');
  const solid = (eng.match(/=== 'solid' \?/g) || []).length;
  const magic = (eng.match(/=== 'magic' \?/g) || []).length;
  ok(solid === 1, `「坚固＝敌防视为我攻−1」全库只写一次（实 ${solid} 处）`);
  ok(magic === 1, `「魔攻＝我防视 0」全库只写一次（实 ${magic} 处）`);
  ok(/const TRAIT_DOUBLE_MULT = 1\.7;/.test(eng), '连击倍率是具名常量（1.7 不许散落在算式里）');
  ok(pb.indexOf('traitEdge(') >= 0 && mg.indexOf('traitEdge(') >= 0,
    '两处都读 traitEdge()：预测与图鉴不许各算一套');
  // 这三支（solid / magic / double）在函数体里一个都不许出现——不管写的是 1.7 还是别的数，
  // 只要就地分叉，就等于又把同一口径抄了第二份（`first` 不在 traitEdge 里，不在管辖范围）。
  const inlined = [['predictBase', pb], ['margin', mg]]
    .filter(([, b]) => /tr === '(solid|magic|double)' \?/.test(b)).map(([n]) => n);
  ok(inlined.length === 0, `两个函数体里都不许再内联特性分支（回潮：${inlined.join('、') || '无'}）`);
  // 同一类病的下半截：承伤乘区（盾向下取整 / 铁壁四舍五入 / 难度乘区）也各写过一遍。
  // 这两条守的是「乘区只算一次」——顺序与取整方式变了，图鉴与面板会各说一套（差 1 点血也算分裂）。
  // 2026-12-11 盾可叠之后：乘区从「一个 takeMul」变成「步长 + 封顶」两个数，仍然只许读一处。
  const wardStep = (eng.match(/D\.relics\.ward\.takeStep/g) || []).length;
  const wardFloor = (eng.match(/D\.relics\.ward\.takeFloor/g) || []).length;
  const guardMul = (eng.match(/D\.vows\.guard\.takeMul/g) || []).length;
  ok(wardStep === 1 && wardFloor === 1, `守誓之盾的每层步长/封顶只算一处（步长 ${wardStep} / 封顶 ${wardFloor}）`);
  ok(!/D\.relics\.ward\.takeMul/.test(eng),
    '引擎不再直接乘 takeMul（一层才成立的定值，叠层时会算成 −22.6%）');
  ok(guardMul === 1, `铁壁之誓的乘区只算一处（实 ${guardMul} 处）`);
  ok(pb.indexOf('applyTakeMuls(') >= 0 && mg.indexOf('applyTakeMuls(') >= 0,
    '两处的承伤都走 applyTakeMuls()（乘区与取整方式单源）');
}

// ── 图鉴那行边际：0 值不许写成「省 0 血」（2026-12-04 08:0x 第 2 段）──
// 石像（solid）的回合数恒等于血量、魔攻（magic）无视防御 ⇒ 这两族「加攻 / 加防」的边际**本来就是 0**，
// 而屏幕上只冒一个 0，读着像数值坏了——它恰恰是这一族最该被看懂的一条规则。
{
  const V = require('../js/view.js');
  const say = (m) => V.marginLine(m);
  ok(say(null) === '', '没有边际时给空串（调用方自己决定写「暂时打不过」）');
  const both = say({ atk: 3, def: 5 });
  ok(both.indexOf('攻 +1 省 <b>3</b> 血') >= 0 && both.indexOf('防 +1 省 <b>5</b> 血') >= 0,
    `两项都有时照旧报数（${both}）`);
  const solid = say({ atk: 0, def: 53 });
  ok(solid.indexOf('攻 +1 不减伤') >= 0 && solid.indexOf('省 <b>0</b>') < 0,
    `坚固（加攻不减回合）不写成「省 0 血」（${solid}）`);
  const magic = say({ atk: 179, def: 0 });
  ok(magic.indexOf('防 +1 不减伤') >= 0 && magic.indexOf('省 <b>0</b>') < 0,
    `魔攻（加防挡不住）不写成「省 0 血」（${magic}）`);
  const safe = say({ atk: 0, def: 0, noDamage: true });
  ok(safe.indexOf('打不伤') >= 0 && safe.indexOf('+1') < 0,
    `已经零伤时只说结果，不摆两个 0（${safe}）`);
  // 渲染必须走模型（背死文案的断言换一种数据就骗人）
  ok(mainSrc.indexOf('View.marginLine(r.margin)') >= 0 && mainSrc.indexOf('省 <b>${r.margin.atk}</b>') < 0,
    '图鉴行由 View.marginLine 产字（main 侧不许再手拼那一句）');
  // 连击（×1.7）的承伤是小数（锈牙 2488.8）：图鉴那一列必须取整显示——
  // 2026-12-04 08:0x 第 2 段补 `codexrows` 场景时实拍抓到，此前一直在屏幕上。
  const L1 = V.lossModel({ pred: { damage: 2488.8 }, maxHp: 7569 });
  ok(L1.text === '-2489' && L1.amount === 2488.8,
    `承伤列取整显示、判定仍用真值（text=${L1.text} / amount=${L1.amount}）`);
  const L0 = V.lossModel({ pred: { damage: 0 }, maxHp: 7569 });
  ok(L0.text === '无伤' && L0.kind === 'zero', '零伤仍写「无伤」，不写成 -0');
}

// ── 屏上一把尺子：血量 / 承伤 / 剩余血一律整数（2026-12-04 09:0x）──
// 连击（×1.7）把承伤推到小数上：`2488.8000000000002` 这种数会直接印屏。08:0x 只修了图鉴那一列，
// 而威胁读数 / 缠斗卡 / 战前卡 / 速查卡 / 塔顶账 / 飘字 / 上次打法仍是裸插真值（同屏两种写法）。
// 这里守三件事：①`hpInt` 本身；②模型吐出来的**字**是整数；③装配侧不许绕开尺子自己插真值。
{
  const V = require('../js/view.js');
  const FR = 2488.8000000000002;
  ok(V.hpInt(FR) === 2489, `承伤取整到整数（实 ${V.hpInt(FR)}）`);
  ok(V.hpInt(-3) === 0 && V.hpInt(NaN) === 0 && V.hpInt(undefined) === 0,
    '负数 / NaN / 空值都落到 0（屏上的血不许出负数、更不许出 NaN）');
  ok(V.hpInt(0) === 0 && String(V.hpInt(0)) === '0', '0 仍是 0（不写 -0）');

  const th = V.threatModel({ count: 3, worst: { name: '锈牙', damage: FR } });
  ok(th.html.indexOf('−2489') >= 0 && th.html.indexOf('2488.8') < 0, `威胁读数取整（${th.html}）`);

  const tm = V.tangleModel({ extra: 121.80000000000018, mult: 2, exp: 10, expGain: 20, damage: 1121.8, heroHp: 5000 });
  ok(tm.html.indexOf('+122 血') >= 0 && tm.html.indexOf('121.8') < 0, `缠斗面板取整（${tm.html}）`);
  ok(tm.title.indexOf('缠完还剩 3878 血') >= 0, `缠斗提示行同尺（${tm.title}）`);

  const po = V.prepOptions({ base: 1000, hp: 5000, floor: 5, hasBlock: true, nonTrivial: true,
    tangle: { extra: 121.8, mult: 2, exp: 10, expGain: 20, damage: 1121.8 } });
  const tc = po.find((x) => x.id === 'tangle');
  ok(tc && tc.sub.indexOf('多掉 122 血') >= 0 && tc.sub.indexOf('121.8') < 0,
    `战前缠斗卡取整（${tc && tc.sub}）`);

  const lastLine = V.lastTacticLine({ p: 'b', d: FR });
  ok(lastLine.indexOf('掉了 2489 血') >= 0 && lastLine.indexOf('2488.8') < 0,
    `上次打法那行取整（${lastLine}）`);

  // 血量本身也会带小数：引擎 `s.hp -= dmg` 用的是真值，打过一只连击怪之后存档里的血就不是整数了
  const wsRows = V.winStatsModel({ finalHp: 1234.8000000000002, finalMaxHp: 5000, curHp: 1234.8000000000002 });
  const hpRow = wsRows.find((r) => r.label === '剩余生命');
  ok(hpRow && hpRow.value === '1235 / 5000', `胜局「剩余生命」取整（${hpRow && hpRow.value}）`);

  // 剩血：判死用真值、活着至少写 1（0.4 血写成 0 会被读成「已经死了」）
  ok(V.hpLeft(100.4, 100) === 1, `活着剩 0.4 血写成 1（实 ${V.hpLeft(100.4, 100)}）`);
  ok(V.hpLeft(100.4, 100.4) === 0, '正好打光写 0（不写成 1）');
  ok(V.hpLeft(300, 100.4) === 200, '正常剩血取整');
  ok(V.blockModel({ hp: 100.4, damage: 100, scale: .55, limit: 2, left: 1 }).html.indexOf('挡后剩 1') >= 0,
    '格挡「挡后剩」同尺（0.4 血不写成倒下）');
  ok(V.blockModel({ hp: 300, damage: 400, scale: .55, limit: 2, left: 1 }).html.indexOf('挡后仍会倒下') >= 0,
    '挡了照样死仍说「倒下」（不许静默）');

  // 装配侧（DOM 模板，单测够不着，只能钉住「那行在不在」）：这四处曾经直接插真值
  ok(mainSrc.indexOf('-${loss.amount}') < 0, '速查卡走 loss.text，不许再插 amount（真值）');
  ok(mainSrc.indexOf('−${o.dmg}') < 0, '战前卡 −N 必须过 View.hpInt');
  ok(mainSrc.indexOf('-${res.damage}') < 0, '承伤飘字必须过 View.hpInt');
  ok(mainSrc.indexOf('白打 −${L.white}') < 0, '塔顶的账必须过 View.hpInt');

  // 折戟页重演契约（2026-12-04 自检）：`over:true, hp:0` 那一档必须能接回折戟页，
  // 而入账只许一次。这两件事缺一件，要么是「0 血死局」（怪点了没反应、页再也进不来），
  // 要么是「同一局发两遍余烬」（折戟是跨局收集，多发那份直接改了下一次立誓的可用范围）。
  // 静态钉只能守「这几行在」——行为证据在 `regress` 的「折戟重演」段（真跑一次读档）。
  const iDeath = mainSrc.indexOf('function showDeath');
  const drBody = iDeath < 0 ? '' : mainSrc.slice(iDeath, iDeath + 9000);
  ok(/const settled = !!s\.flags\.died/.test(drBody) && /s\.flags\.died = true/.test(drBody),
    'showDeath 必须读一次、写一次 flags.died（入账凭据）');
  const iSettled = drBody.indexOf('if (!settled) {');
  ok(iSettled > 0 && drBody.indexOf('Meta.add(emberGain)') > iSettled,
    '余烬入账必须在 !settled 分支里（重演只许看，不许再发）');
  // 读档那一支必须**自己是活的**：只钉「showDeath 这行在」守不住——把条件换成 `else if (false)`
  // 行还在、闸门照样绿（变异实测过）。所以钉「条件 + 清重入标志 + 调用」这一段连着在。
  const iCG = mainSrc.indexOf('function continueGame');
  const cgBody = iCG < 0 ? '' : mainSrc.slice(iCG, iCG + 6000);
  ok(/else if \(s\.over && s\.hp <= 0\) \{\s*deathShown = false;\s*showDeath\(/.test(cgBody),
    '读档必须能把 over+0 血的一档接回折戟页（continueGame 的 over 分支）');
  const iRV = mainSrc.indexOf('function reviveFromAd');
  const rvBody = iRV < 0 ? '' : mainSrc.slice(iRV, iRV + 3000);
  ok(/s\.flags\.died = false/.test(rvBody), '复活必须清 flags.died（否则第二次倒下不再入账）');
}

// ---------- 承伤展示口径：图鉴 / 徽记 / 速查卡 == 战前卡（2026-12-04 16:0x） ----------
// 带净芯之环时，图鉴写 792、战前卡写 404（碑魔满战意差 388 点）：两处都「读一个预测函数」，
// 但读的是**基础**那一支（不含锁环与战意）⇒ 玩家照着图鉴算，撞上去发现不是这个数。
// 单源 = `Engine.takeMuls`（锁环/钟/架盾/战意）+ `predictReal`（展示口径）。
{
  // 2026-12-13：takeMuls 多了个**只记不改**的第 4 参 mulLog（战斗演出要写「盾账」：
  // 每一档减伤叫什么、从几压到几）。`mulLog` 为 undefined 时这条链一字不差，
  // 「只有一条实现」仍然成立——所以断言放宽到允许它，但不许再出现第二种乘区写法。
  ok(/const dmg = takeMuls\(p\.damage, m, bs(?:, mulLog)?\);/.test(engineSrc),
    '实战承伤走 takeMuls（锁环/钟/战意只有这一条实现）');
  ok(/return takeMuls\(applyTakeMuls\(hits \* per\), m, 1\);/.test(engineSrc),
    '图鉴边际走同一条 takeMuls（不再自己乘一遍）');
  ok(/function predictReal\(ch\) \{/.test(engineSrc) && /damage: dmg,/.test(engineSrc.slice(engineSrc.indexOf('function predictReal'))),
    'predictReal 是展示口径的唯一入口（基础承伤 + 锁环 + 战意）');
  // 三处展示点：少一处就有两屏不同数。用 `Engine.predict(` 判读（带左括号，不会误伤 predictReal）。
  ok(renderSrc.indexOf('Engine.predict(') < 0 && renderSrc.indexOf('Engine.predictReal(ch)') > 0,
    '棋盘徽记（窥探之镜）读 predictReal，不读基础预测');
  ok(mainSrc.indexOf('predict: Engine.predictReal') > 0, '图鉴承伤列读 predictReal');
  ok(mainSrc.indexOf('const pred = Engine.predictReal(ch);') > 0, '怪物速查卡读 predictReal');
}

// ---------- 盾账：战斗里「谁在挡、减几成、从几压到几」（2026-12-13 用户「格挡没有实感」） ----------
// 病根不是缺一块 UI，是**盾在演出里没有痕迹**：格挡只把挨打的数字染蓝，守誓之盾连颜色都没有。
// 修法是把引擎已经算过的那条乘法链原样摆出来（applyTakeMuls/takeMuls 顺手记的 from/to），
// 玩家自己按 40 ×0.76 ×0.55 算得出 17 ⇒ 「我算对了」，这才是实感的来源。
// 所以这三条守的是「端到端的同一份数」，不是「有一块好看的卡片」：
//   ① 只列盾（守誓之盾/格挡/架盾），誓约锁环战意不挤进来；
//   ② 链与挡下的数由引擎给的 from/to 拼出，view 不许自己再乘一遍；
//   ③ H5 节点 / 小游戏屏幕清单 / main 渲染入口三处同时存在（漏一处＝有一端看不到）。
{
  const { shieldLedger } = require('../js/view.js');
  const two = shieldLedger({ muls: [
    { k: 'ward', n: 2, pct: 24, from: 40, to: 31 },
    { k: 'block', n: 1, pct: 45, from: 31, to: 17 },
  ] });
  ok(!!two && two.html.indexOf('守誓之盾×2') >= 0 && two.html.indexOf('格挡') >= 0,
    '盾账把两件盾都写出来（叠了几层进名字）');
  ok(two.html.indexOf('40 → 31 → 17') >= 0,
    '链按引擎给的 from/to 逐段拼（view 不重算乘区）');
  ok(two.saved === 23, `挡下 = 链首 − 链尾（实得 ${two && two.saved}）`);
  ok(!!two.title && two.title.indexOf('40 → 31') >= 0 && two.title.indexOf('31 → 17') >= 0,
    '悬停里能读到每一步（哪件盾、几成、从几到几）');
  ok(shieldLedger({ muls: [{ k: 'zeal', n: 1, pct: 36, from: 10, to: 6 }] }) === null,
    '只有战意/誓约时不出现（这一块只给盾）');
  ok(shieldLedger(null) === null && shieldLedger({}) === null, '没有账就不出现');
  // 难度乘区（利刃 +10% / 重压 +20%）也要进链：引擎那边若不记 k:'diff'，链尾就停在乘区之前，
  // 同一屏上「这一场承伤 33 → 29」与真扣的 32 打架（2026-12-13 13:1x 自检，engine-test 有端到端那条）。
  ok(/k: 'diff'/.test(engineSrc), 'applyTakeMuls 把难度乘区也记进减伤链（链尾才能等于真扣的血）');
  const withDiff = shieldLedger({ muls: [
    { k: 'ward', n: 1, pct: 12, from: 33, to: 29 },
    { k: 'diff', n: 1, pct: -10, from: 29, to: 32 },
    { k: 'block', n: 1, pct: 45, from: 32, to: 18 },
  ] });
  ok(!!withDiff && withDiff.html.indexOf('33 → 29 → 32 → 18') >= 0,
    '链把难度那一档也摆出来（上跳的一段不藏着）');
  ok(!!withDiff && withDiff.title.indexOf('塔的难度 +10%') >= 0,
    '难度那一步印成「+10%」而不是「−−10%」（符号只由 pct 正负决定）');
  ok(!!withDiff && withDiff.saved === 15 && withDiff.html.indexOf('守誓之盾 −12%') >= 0,
    `挡下仍＝链首 − 链尾（33−18＝15，实得 ${withDiff && withDiff.saved}）`);
  // 两端同源（小游戏 CSS 不生效，靠 screens.js 的清单把字画出来）
  const wxScreens = readSrc('wechat/wxgame/screens.js');
  ok(/id="bsShield"/.test(htmlSrc) && /"id": "bsShield"/.test(wxScreens) && /el\.bsShield/.test(mainSrc),
    '盾账两端落地（H5 节点 / 小游戏屏幕清单 / main 渲染入口）');
  ok(/const muls = \[\];[\s\S]{0,200}detail: Object\.assign\(\{\}, fd, \{ muls \}\)/.test(engineSrc),
    '引擎 fightPlan 把 muls 挂在 detail 上（演出不自己算一遍）');
}

// ---------- 位图档位按「设备像素」选（2026-12-04 18:1x 用户报「手机上图标很糊」） ----------
// 40 CSS px 的格子在 2.5× 屏上是 100 物理像素：按 CSS 像素选档只拿到 64 档，等于放大 1.6 倍。
// 修好之后**没有任何闸门守着**——谁把公式改回 `TILE > 72`，糊会原地复发而全套闸门仍然全绿
// （这正是这个项目反复栽的那一类：修好一次、没人守、第三次又被改回去）。
// 判据只认两件事：档位表达式**只此一处**、且乘了 `dpr`。阈值同款散到第二处就是这条的老病。
// 2026-12-12 09:1x 补第二刀：图标侧。棋盘按 TILE 载一档，速查卡 48 / 战前卡 112 却要把同一只怪
// 画得比格子大 —— 若图标不按**自身**像素补档，就会拿 32 档去填 112px 背板（放三四倍，糊）。
// 原来那半个「空闲再补一档」的预热调的正是 `bmpTier()`（＝棋盘档），棋盘首帧已载过 ⇒ 空转，故删。
{
  const r = String(renderSrc).replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/function tierForPx\(px\)\s*\{\s*return px > 72 \? 'big' : \(px > 34 \? 'mid' : 'sm'\);/.test(r),
    '档位阈值只在 tierForPx 一处（72 / 34 两条线；散到第二处就会一处改一处不改）');
  ok(/function bmpTier\(\)\s*\{\s*return tierForPx\(TILE \* \(dpr \|\| 1\)\);\s*\}/.test(r) && !/TILE > 72/.test(r),
    '棋盘档按设备像素算（TILE × dpr），且不再自己重算一遍阈值');
  ok(/const want = bmpTier\(\);/.test(r),
    'pickMinionBmp 读 bmpTier（不许自己再算一遍）');
  // 2026-12-13 收窄：原来连 `requestIdleCallback` 一起禁，把**别的**空闲任务也连坐了——
  // 现在 `warmText`（飘字字体预热）就合法地用 requestIdleCallback 排队，它量的对象是字体不是棋盘档。
  // 钉要守的是「棋盘档不再被空闲补一档」这一件事，所以只认那个函数名（`warmMid`）。
  ok(!/warmMid/.test(r),
    '不再有「空闲再补一档」的空转预热（它调的就是棋盘档，棋盘首帧已载过）');
  ok(/const TIER_PX = \{ sm: 32, mid: 64, big: 128 \}/.test(r) && !/tier === 'big' \? '128'/.test(r),
    '三档原生像素只在 TIER_PX 一处（loadMinionTier 以前又写了一遍三元）');
  ok(/for \(const ch of \(only \? \[only\] : Object\.keys\(MINION_ART\)\)\)/.test(r),
    'loadMinionTier 支持只载一只（图标只要自己那一档，不为一张卡下 50 张）');
  ok(/const need = tierForPx\(iconSs\(size\) \* iconDpr\(\)\);/.test(r) && /if \(short\) loadMinionTier\(need, !!m\.deep, ch\);/.test(r),
    'paintIcon 按**图标自身**设备像素补档（棋盘不知道图标多大）');
  ok(/readyTierPx\(MINION_BMP\[ch\], m\.deep\) < TIER_PX\[need\]/.test(r),
    '「够不够清」按手上最清那一档的原生像素判，不是「有没有位图」');
  // 阈值本身要真跑一遍：只守「那行在」的话，把 72 改成 720 也照样绿。
  const fsrc = (r.match(/function tierForPx\(px\) \{[\s\S]*?\n  \}/) || [''])[0];
  let tierForPx = null;
  try { tierForPx = new Function(fsrc + '\nreturn tierForPx;')(); } catch (e) { tierForPx = null; }
  ok(typeof tierForPx === 'function', 'tierForPx 能独立求值（纯函数，不碰画布）');
  if (typeof tierForPx === 'function') {
    const cases = [[30, 'sm'], [48, 'mid'], [112, 'big'], [34, 'sm'], [35, 'mid'], [72, 'mid'], [73, 'big']];
    const bad = cases.filter(([px, t]) => tierForPx(px) !== t);
    ok(bad.length === 0, `tierForPx 阈值实测（${bad.map(([px, t]) => `${px}≠${t}`).join(' ') || cases.map(([px, t]) => `${px}→${t}`).join(' ')}）`);
    // 「图标不许模糊」：三个图标尺寸 × 两种 dpr，选中档的原生像素必须够（128 是顶档，再多也没有）
    const TIER = { sm: 32, mid: 64, big: 128 };
    const blur = [];
    for (const s of [30, 48, 112]) {
      for (const d of [1, 2]) {
        const need = s * d;
        const got = TIER[tierForPx(need)];
        if (got < Math.min(need, 128)) blur.push(`${s}px@${d}×要${need}得${got}`);
      }
    }
    ok(blur.length === 0, `图标选档不模糊（${blur.join(' ') || '30/48/112 × dpr1-2 全部够' }）`);
  }
}

// ---------- 叙事报价 = 货架价（2026-12-04 22:0x） ----------
// 12-04 小数值重做把镜子从 100 金改成 10 金（data.js shop.codex），而老者在主塔门厅那句仍报
// 「一百枚金币」——玩家第一次听教学就被报了 10 倍的价，还和无名塔摊上小条「十金」当场对不上。
// 这一类（改价只改价目表、叙事抄件没跟）与「某地点在第几层」同族，靠人眼必漏。
// 判据：story.js 正文（剥注释）里凡「N 金 / N 枚金币」必须能对上 data.js 的某个 price。
{
  const fsx = require('fs'), pth2 = require('path');
  const dataSrc2 = fsx.readFileSync(pth2.join(__dirname, '..', 'js', 'data.js'), 'utf8').replace(/\r\n/g, '\n');
  const storySrc2 = fsx.readFileSync(pth2.join(__dirname, '..', 'js', 'story.js'), 'utf8').replace(/\r\n/g, '\n');
  const prices = new Set((dataSrc2.match(/price:\s*\d+/g) || []).map((s) => Number(s.replace(/\D/g, ''))));
  const body2 = storySrc2.replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
  const cn2 = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const cnNum = (s) => {
    if (/^[0-9]+$/.test(s)) return Number(s);
    let total = 0, cur = 0;
    for (const ch of s) {
      if (ch === '百') { total += (cur || 1) * 100; cur = 0; }
      else if (ch === '十') { total += (cur || 1) * 10; cur = 0; }
      else if (cn2[ch]) cur = cn2[ch];
    }
    return total + cur;
  };
  const hits = [];
  const re = /([0-9]+|[一二三四五六七八九十百]+)\s*(?:枚)?金币?/g;
  let m2;
  while ((m2 = re.exec(body2))) hits.push({ raw: m2[0].trim(), n: cnNum(m2[1]) });
  const badQuote = hits.filter((h) => !prices.has(h.n));
  ok(hits.length >= 3, `story.js 里读得到报价（${hits.length} 处）`);
  ok(badQuote.length === 0,
    `叙事报价都等于货架价（价目 ${[...prices].sort((a, b) => a - b).join('/')}）`
    + (badQuote.length ? `；对不上：${badQuote.map((h) => h.raw).join('、')}` : ''));
}

// 连续寻路的「续走」次序（2026-12-11 自检修）：链式走路时 `walkGoal` 与 `pendingChain` **同时**存在
// （前者起点就记，后者撞到怪/NPC 才记）。旧的两个坑：
//   ① 对白收尾先问 `walkGoal` ⇒ 走 `clickMove` → `stopWalk`，把链清掉；
//   ② 战斗还没打完就 `stopWalk`（「只有格挡能活」那场是先读一句、cb 才开打）⇒ 战后 `applyFightResult`
//      回来找不到 `pendingChain`，这一只打完链就静默断。
// 钉的是**次序**（谁先被问 / 清标记之前有没有先看战斗），不是写法。
{
  const src = readSrc('js/main.js');
  const at = src.indexOf('function closeDialog()');
  const cd = src.slice(at, at + 1200);
  const iChain = cd.indexOf('if (pendingChain)');
  const iWalk = cd.indexOf('else if (walkGoal)');
  ok(iChain > 0 && iWalk > iChain, '对白收尾先问连续寻路（链没走完时别按普通寻路重算，那会清链）');
  const ra = src.indexOf('function resumeChainIfAny()');
  const body = src.slice(ra, src.indexOf('\n  }', ra));
  const iClear = body.indexOf('pendingChain = null;');
  const iBusy = body.indexOf('if (battleBusy) return;');
  ok(iBusy > 0 && iClear > iBusy, '战斗还没打完时不许清链（清标记要排在战斗闸之后）');
  ok(body.indexOf('covered()') > iClear, '有遮罩（章末回响/抉择）仍不硬续——只放过「战斗进行中」这一种');
  ok(/战斗中断/.test(src) && /if \(pendingChain\) \{ pendingChain = null; syncWalkHud\(\); \}/.test(src),
    '「这一场没打成」那条分支要收链（否则「中断行径」永远挂着）');
  // 12:4x 把「接着走」改成不过期（玩家要的是「它记得我要去哪儿」），文案与注释一起跟：
  // 屏幕上还写「8 秒内」就是假的（自审第 ⑦ 条：文案与代码行为一致）。
  ok(!/8\s*秒内按「接着走」/.test(src) && /直到你点了别处/.test(src),
    '「接着走」不设时限——屏幕上不许再说「8 秒内」');
  ok(!/resumeHideT/.test(src), '续走目标没有定时器清场（不过期，只能由玩家自己动掉）');
}

// ── 2026-12-11 棋盘「体量档」：值表等长、分位能切开、每层真有两档以上 ─────────────
// 15:55 用户「怪物图标应该能看得出来强弱」→ 16:32 落了四档（绝对阈值 8/40/120）。
// **19:5x 改版**：用户「一个瘦哥布林，一个胖哥布林不就好了……后面很难看得出来相对强弱差距」
// —— 绝对阈值让第 1 层（2~8 血）整层挤在最低档、后期大半怪挤在中间档，两头都没对比。
// 现在改成「按当层怪血的唯一值做三分位」+ 非等比体型（瘦档窄高、壮档宽矮）。
// 闸门跟着模型走，仍然守三件最容易静默坏掉的事：
// ①某张值表项数与档数不等 ⇒ `TIER_X[3]` undefined，`TILE * undefined` 得 NaN，
//   canvas 静默不画（影子/灯/背光整层消失，截图也看不出是哪一版坏的）；
// ②分位的边界语义写反（`<=` 写成 `<`）⇒ 同一 hp 的怪被切到两档，一胖一瘦两只一样的怪；
// ③数据一侧退化（某层只有一种血）时死代码造档 ⇒ 现在必须显式退回中档，不假装分得出。
{
  const numsOf = (s) => (String(s).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  const tables = {};
  const reT = /const (TIER_[A-Z_]+) = \[([^\]]*)\]/g;
  let mt;
  while ((mt = reT.exec(renderSrc))) tables[mt[1]] = numsOf(mt[2]);
  const tnames = Object.keys(tables);
  ok(tnames.length >= 6, `体量档的值表都找得到（${tnames.length} 张：${tnames.join(' ')}）`);
  const lens = Array.from(new Set(tnames.map((n) => tables[n].length)));
  ok(lens.length === 1 && lens[0] === 3,
    `每张体量值表的项数都等于档数 3（实测 ${lens.join('/')}；不等长的会被画成 NaN，整层静默消失）`);

  // 分位与取档：源码里必须真的存在这两个函数，且退化分支在
  ok(/function tierCuts\(/.test(renderSrc) && /function tierOfHp\(/.test(renderSrc),
    'render.js 有 tierCuts / tierOfHp（分位切档的唯一出口）');
  ok(/uniq\.length < 2\) return null/.test(renderSrc),
    'tierCuts 在「本层只有一种血」时返回 null（不硬造档位，退回中档）');
  ok(/if \(!cuts\) return 1;/.test(renderSrc),
    'tierOfHp 在无分位表时退回中档 1（不是 0：瘦档是「弱」，不是「基准」）');

  // 语义镜像：与源码同一条公式，用真实数据验「每层能切出几档」
  // 2026-12-12：切法从「不同血值的个数三分位」改成「血量区间对数三等分」——
  // 旧切法让 10/40/60 血挤在同一档（最弱两只差 6 倍却同身板），24/44 层同档极差 ≥1.4×。
  const tierCuts = (hps) => {
    const uniq = Array.from(new Set(hps)).sort((a, b) => a - b);
    if (uniq.length < 2) return null;
    const lo = uniq[0], hi = uniq[uniq.length - 1];
    if (!(hi > lo)) return null;
    const r = Math.pow(hi / lo, 1 / 3);
    return [lo * r, lo * r * r];
  };
  const tierOfHp = (hp, cuts) => (cuts ? (hp <= cuts[0] ? 0 : hp <= cuts[1] ? 1 : 2) : 1);

  // 只看 tierCuts 这**一段**源码：`Math.floor` 是旧「个数三分位」的指纹，出现就是退回去了
  const cutsSrc = (renderSrc.match(/function tierCuts\([\s\S]*?\n  \}/) || [''])[0];
  ok(/Math\.pow\(hi \/ lo, 1 \/ 3\)/.test(cutsSrc) && !/Math\.floor/.test(cutsSrc),
    'tierCuts 按「血区间对数三等分」切，且没有 `Math.floor`（那是个数三分位的指纹 —— 会让 10 血与 60 血同档）');
  const c0 = tierCuts([2, 4, 6, 8]);
  ok(Math.abs(c0[0] - 3.175) < 0.01 && Math.abs(c0[1] - 5.04) < 0.01,
    `tierCuts 对 2/4/6/8 切在 3.17/5.04（实测 ${c0.map((v) => v.toFixed(2)).join('/')}；第 1 层就这么切出三档）`);
  const c1 = tierCuts([2, 4, 6, 8]);
  ok(tierOfHp(2, c1) === 0 && tierOfHp(4, c1) === 1 && tierOfHp(6, c1) === 2 && tierOfHp(8, c1) === 2,
    '同一 hp 值必然同档（两刀都写 `hp <= 刀`；写反会让两只一样的怪一胖一瘦）');
  ok(tierOfHp(9999, null) === 1, '没有分位表时任何血都落在中档（不越界、不取 undefined）');

  // 分布侧：载真 data.js，按层算「这层能切出几档」——切不出两档的层等于没分强弱
  const vmT = require('vm'), fsT = require('fs'), pthT = require('path');
  const wT = {};
  vmT.runInNewContext(fsT.readFileSync(pthT.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: wT });
  const RDT = wT.GAME_DATA || {};
  let floorsWithMon = 0, floorsWithTwo = 0;
  const tierTotal = [0, 0, 0];
  (RDT.floors || []).forEach((f, fi) => {
    const hps = [];
    const seen = new Set();
    (f.map || []).forEach((row) => String(row).split('').forEach((ch) => {
      const m = (RDT.monsters || {})[ch];
      if (!m || m.ghost || seen.has(ch)) return;
      seen.add(ch);
      hps.push((RDT.monAt ? RDT.monAt(ch, fi) : m).hp);
    }));
    if (!hps.length) return;
    floorsWithMon++;
    const cuts = tierCuts(hps);
    const used = new Set(hps.map((h) => tierOfHp(h, cuts)));
    used.forEach((t) => tierTotal[t]++);
    if (used.size >= 2) floorsWithTwo++;
  });
  ok(floorsWithMon >= 40, `按层遍历拿得到怪（${floorsWithMon} 层有怪；读不到就说明地图结构变了，这条闸门已经量空）`);
  ok(tierTotal.every((n) => n > 0),
    `三档在塔里都出现过（层×档计数 ${tierTotal.join('/')}；某档为 0＝分位与数值尺度脱节）`);
  ok(floorsWithTwo >= floorsWithMon * 0.9,
    `≥90% 的有怪层能切出两档以上（${floorsWithTwo}/${floorsWithMon}）——「同层看不出谁强谁弱」正是这一条在守`);

  // 分布侧②（2026-12-12 新钉）：**同档内的血量极差**。
  // 「能切出两档」只保证有对比，不保证对比是真的——10 血与 60 血同画一副瘦身板，
  // 玩家照镜子会发现两只差 6 倍却长得一样（公理②：信息要信得过）。
  // 旧切法实测：均值 2.05×、最差 6.00×（进度 23 / 44 层）。现切法：1.59× / 4.29×，这里卡 4.5。
  let worstSpread = 0, worstAt = 0, spreadSum = 0, spreadN = 0;
  (RDT.floors || []).forEach((f, fi) => {
    const hps = [];
    const seen = new Set();
    (f.map || []).forEach((row) => String(row).split('').forEach((ch) => {
      const m = (RDT.monsters || {})[ch];
      if (!m || m.ghost || seen.has(ch)) return;
      seen.add(ch);
      hps.push((RDT.monAt ? RDT.monAt(ch, fi) : m).hp);
    }));
    if (!hps.length) return;
    const cuts = tierCuts(hps);
    const buckets = [[], [], []];
    hps.forEach((h) => buckets[tierOfHp(h, cuts)].push(h));
    let w = 0;
    buckets.forEach((b) => {
      if (b.length < 2) return;
      w = Math.max(w, Math.max(...b) / Math.min(...b));
    });
    spreadN++;
    spreadSum += w;
    if (w > worstSpread) { worstSpread = w; worstAt = fi + 1; }
  });
  ok(worstSpread <= 4.5,
    `同档血量极差最差 ≤4.5×（实测 ${worstSpread.toFixed(2)}× @进度 ${worstAt}，均值 ${(spreadSum / Math.max(1, spreadN)).toFixed(2)}×；`
    + '旧「个数三分位」是 6.00× —— 这一条就是不让它偷偷退回去）');
}

// ── 2026-12-12 榜面板「把这一局发出去」：文案必须跟宿主能力走 ──────────────────
// 病：`shareBaseOk` 早在 12-11 就判出「APK 的 localhost / 小游戏的假宿主发不了链接」，
// 复制分支也改成了发码，但**按钮字和说明行没跟着改** —— APK 上写着「复制挑战链接」，
// 点下去得到的是一串码，下面的说明还在教「把链接发给朋友，他点开就收下」。
// 「文案与代码行为一致」是收尾自审第⑦项；这一次的形态是「承诺比实现多活了一层」。
{
  ok(V.boardShareMode('https://towermates.app.workbuddy.host/') === 'link',
    '正式域名 ⇒ 能发链接');
  ok(V.boardShareMode('https://localhost/') === 'code'
    && V.boardShareMode('https://towermates.wxgame/') === 'code',
    'APK 的 localhost 与小游戏的假宿主 ⇒ 只能发码（这两个宿主恰恰是玩家最多的地方）');
  ok(V.copyLabel('link') === '复制挑战链接' && V.copyLabel('code') === '复制挑战码',
    `两种宿主的按钮字（实测「${V.copyLabel('link')}」/「${V.copyLabel('code')}」）`);
  const bhLink = V.boardHintText('link'), bhCode = V.boardHintText('code');
  ok(bhCode.indexOf('点开就收下') < 0 && bhCode.indexOf('贴进名录') >= 0,
    '只能发码的宿主不许说「他点开就收下」（发过去的是一串码，点不开）');
  ok(bhLink.indexOf('点开就收下') >= 0 && bhLink.indexOf('贴进来即可') >= 0,
    '能发链接的宿主仍教「点开就收下」，并留「收到码也一样」的兜底');
  // 12-13 02:0x 加练社交：收码这条链的最后一格——榜上说完「你比他高 N 层」就断了，
  // 没人告诉玩家下一步该把这一局发回去。四条钉：只在高一档给 / 措辞跟出口走 / 落后与同层闭嘴。
  {
    const nsCode = V.rivalNextStep('higher', 'code'), nsLink = V.rivalNextStep('higher', 'link');
    ok(nsCode.indexOf('码') >= 0 && nsCode.indexOf('链接') < 0,
      `只能发码的宿主，回传那句只能说「码」（实测「${nsCode}」）`);
    ok(nsLink.indexOf('链接') >= 0 && nsLink.indexOf('点开') < 0,
      `能发链接的宿主，回传那句说「链接」（实测「${nsLink}」）`);
    ok(V.rivalNextStep('lower', 'code') === '' && V.rivalNextStep('tie', 'code') === ''
      && V.rivalNextStep('none', 'link') === '',
      '落后/同层/还没通关都不给「发回去」——落后那一格该做的是去追，不是把更差的牌送出去');
    const nsUse = (stripComments(mainSrc).match(/View\.rivalNextStep\(/g) || []).length;
    ok(nsUse === 1, `「下一步」只有一处出口（rivalHint；实测 ${nsUse} 处——第二份实现迟早说岔）`);
  }
  const shareUses = (mainSrc.match(/View\.(?:boardShareMode|copyLabel)\(/g) || []).length;
  ok(shareUses >= 2,
    `main.js 的按钮与说明行都走 View.boardShareMode / copyLabel（实测 ${shareUses} 处；各判一次迟早说岔）`);
  // 12-12 23:0x 加练社交：「和自己比」是榜面板三件套里最便宜的一件（不引后端、不加存货字段）。
  // 三种措辞各钉一条，重点是第一局不许被说成「退步」——没有上一局时它必须闭嘴。
  ok(V.selfCompare({ floor: 20 }, { floor: 14 }) === '比上一局深 6 层',
    `深了报层差（实测「${V.selfCompare({ floor: 20 }, { floor: 14 })}」）`);
  const cmpDown = V.selfCompare({ floor: 17 }, { floor: 22 });
  ok(cmpDown.indexOf('浅 5 层') >= 0 && cmpDown.indexOf('第 22 层') >= 0,
    `浅了既报差也报上局到哪儿（实测「${cmpDown}」——只说退步，玩家不知道该追到哪）`);
  ok(V.selfCompare({ floor: 9 }, { floor: 9 }) === '和上一局停在同一层', '同层要说「同一层」，不是「深 0 层」');
  ok(V.selfCompare({ floor: 9 }, null) === '' && V.selfCompare({ floor: 9 }, { floor: 0 }) === ''
    && V.selfCompare(null, { floor: 3 }) === '',
    '第一局/没有读数一律闭嘴（把「第一次玩」说成退步最刺人）');
  // 12-13 00:0x：「上一局」的存货判据（`View.prevRunToStore`）。12-12 23:0x 记的前置决策
  // 「'上一局'没有存货」在这一轮落成「写新一局之前把旧那份挪过去」，边界只有一条：
  // 同一次结算写两遍时两份逐字段相等，挪过去就把「上一局」写成「这一局」。
  const pr1 = { fs: 46, floor: 20, steps: 300, time: 900 };
  ok(V.prevRunToStore(pr1, { floor: 26, steps: 210, time: 800 }) === pr1,
    '真换了一局：旧那份原样交出去（不复制、不改写，刻度戳跟着走）');
  ok(V.prevRunToStore(pr1, { floor: 20, steps: 300, time: 900 }) === null,
    '同一份结算写两遍：不许挪（挪了「上一局」＝「这一局」，榜上永远同一层）');
  ok(V.prevRunToStore(null, { floor: 3 }) === null && V.prevRunToStore(pr1, null) === null,
    '没有前一份 / 没有新记录一律不挪（第一局的 prevrun 保持空着）');
  ok(/View\.prevRunToStore\(/.test(mainSrc),
    'main.js 的写侧走 View.prevRunToStore（判据只许一处，别在存档里另写一份「相等就不挪」）');
  ok(/PREV_RUN_KEY/.test(mainSrc) && /loadPrevRun\(\)/.test(mainSrc),
    '上一局单独一格（towermates_prevrun），读侧有 loadPrevRun');
  ok(/boardSelf/.test(mainSrc) && /boardSelf/.test(require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8')),
    '「和自己比」那行在 H5 有落点（index.html 的 #boardSelf 与 main.js 的写口成对）');
}

// 12-13 05:0x 自检·错误处理面：小游戏 build 的「护栏清单 / 分包声明 / 标题图」三步此前都是
// `console.error('... FAIL')` 然后照常往下走 —— build 成功、包里那份 assets-ref 清单却是旧的。
// 而那份清单的职责正是挡住上传器把「没被点名的图」当孤儿裁掉：旧清单＝护栏半开，
// 白屏要等发版之后玩家才看得见（12-13 02:0x 清孤儿、03:0x 重生成清单时都没管这条路）。
// 判据钉语义：这三条 catch 必须调 fatal()，而 fatal() 必须真退出——不钉具体写法
// （上一轮的教训：钉三元写法会假红）。
{
  const bsrc = readSrc('tools/wxgame-build.js');
  const fatalBody = (/function fatal\(label, e\) \{([\s\S]*?)\n\}/.exec(bsrc) || [])[1] || '';
  ok(/process\.exit\(1\)/.test(fatalBody), 'fatal() 必须真退出进程（只打日志＝构建继续，护栏半开）');
  ['标题图', '分包', 'assets-ref'].forEach((lab) => {
    ok(new RegExp("catch \\(e\\) \\{\\s*fatal\\('" + lab + "'").test(bsrc),
      `build 的「${lab}」失败要走 fatal()，不许 console.error 之后照常 build`);
  });
}
// 12-11 19:0x：叙事里「一次 +N 攻」是玩家换算「还差几点＝买几次＝多少金」的**乘数** ⇒ 必须从货架现算。
// 16:0x 抓到三处写死「+2 攻」（story.js 卡关条掌柜/精灵两句 + main.js 破防那条系统日志），
// 而 D.shop 的 `atk` 自 v0.1 起就是 +1：差 6 点时玩家按「3 次」记、实际要买 6 次（主塔 196 金/次）。
// 判据写成「真填一遍再比」，不是「占位符在不在」——占位符写对但 main.js 传错值（传成 def 步长）时，
// 字符串钉照样全绿（这是 16:0x 那条「两份实现相等 ≠ 对」的同族）。
{
  const vm = require('vm'), fsx = require('fs'), pth = require('path');
  const w = {};
  vm.runInNewContext(fsx.readFileSync(pth.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: w });
  vm.runInNewContext(fsx.readFileSync(pth.join(__dirname, '..', 'js', 'story.js'), 'utf8'), { window: w });
  const RD = w.GAME_DATA || {}, RS = w.STORY || {};
  const atkRow = (RD.shop || []).find((x) => x.id === 'atk') || {};
  const step = atkRow.atk;
  ok(typeof step === 'number' && step > 0, `货架力量训练有攻步长（现读 ${step}；没有步长这条闸门就量空了）`);
  // 与 main.js sayHint 里的 fill 同一条正则，变量取货架真值
  const fill = (t, vars) => String(t).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? vars[k] : m));
  const vars = { monster: '刻痕兽', need: 31, atk: 25, gap: 6, stall: 3, atkStep: step };
  const lines = ['stuckDef', 'stuckDefTower'].map((k) => fill(((RS.keyHints || {})[k] || [[0, '']])[0][1] || '', vars));
  ok(lines.every((t) => t.indexOf(`+${step} 攻`) >= 0),
    `卡关条两句填完都说「+${step} 攻」（填出来：${lines.map((t) => (/\+\d+\s*攻/.exec(t) || ['(无)'])[0]).join(' / ')}）`);
  ok(lines.every((t) => t.indexOf('{atkStep}') < 0), '两句填完不留未替换的 {atkStep}（main.js 漏传会当场现形）');
  // 全量兜底：任何一段 keyHint 都不许再写死「+N 攻」
  const allHints = [];
  Object.keys(RS.keyHints || {}).forEach((k) => (RS.keyHints[k] || []).forEach((row) => allHints.push(String(row[1] || ''))));
  ok(!allHints.some((t) => /[+＋]\s*\d+\s*攻/.test(t)), '没有任何 keyHint 写死「+N 攻」（步长只有货架一个来源）');
  ok(/\+\$\{shopStep\('atk'/.test(mainSrc) && !/旧秤能换 \+2 攻/.test(mainSrc),
    'main.js 破防日志的攻步长走 shopStep(\'atk\')，不是字面 +2');
  // 接线也得守：模板有 `{atkStep}`、fill 也能填，但 showStuck 的 vars 里少一项 ⇒ 屏上出现字面 `{atkStep}`
  // （占位符原样漏给玩家）。出现次数 2＝定义 + vars 各一处，少一处这条就红。
  ok((mainSrc.match(/atkStep/g) || []).length >= 2,
    `main.js 里 atkStep 有定义也有接线（现 ${(mainSrc.match(/atkStep/g) || []).length} 处，少一处＝卡关条漏字面占位符）`);
}

// 微信端转发出口（2026-12-12 03:0x 加练·社交 / 主活）
// 病根：`wx.onShareAppMessage` 全目录 0 处，微信端玩家只能把「朋友也在玩」的榜当社交。
// 补出口最容易犯的两种错都不是「没写」，而是**写了却不生效**：
//   ① imageUrl 路径写错 ⇒ 微信静默回落到游戏截图，没有任何报错（分享图从此没人管）
//   ② 码的消费端缺一行 ⇒ 朋友点开转发消息进游戏，什么都不发生（有出口没人接）
// 所以这里量四件事：注册在、图在盘上、冷启动 query 拼在 bundle 之前、热启动复用 main.js 那一份落地。
{
  const p = require('path');
  const rfs = require('fs');
  const ME = rfs.readFileSync(p.join(__dirname, '..', 'wechat', 'wxgame', 'src', 'main-entry.js'), 'utf8');
  const MEc = stripComments(ME);
  const mainSrc = rfs.readFileSync(p.join(__dirname, '..', 'js', 'main.js'), 'utf8');
  const h5c = stripComments(mainSrc);
  ok(/wx\.onShareAppMessage\(\(\) => sharePayload\(\)\)/.test(MEc),
    '小游戏注册了转发监听，且内容来自 sharePayload（不写死一份文案）');
  // 图：从源码里取那个源名，经改名表落到包内的真实文件——写错文件名只有真机上才看得出来。
  // 2026-12-14 改口径：原来是 `const SHARE_IMG = 'pkg/cg2/gate.jpg'` 的一句字面量，两处都错——
  //   ①构图：CG 全是 860×1800（1:2.09），微信转发卡按 5:4 裁中间 38%，塔门那张裁完只剩栏杆纹理（无主体）；
  //   ②路径：`pkg/cg1`/`pkg/cg2` 是转码时按体积均分**装箱算出来的**，写死一个 bin，
  //     下次哪张 CG 变大变小都可能把它挪走 ⇒ 静默指到不存在的文件（微信回落截图，真机看不出来）。
  // 现在：源名 → assets-ext.js（每次转码重写）→ 包内文件，并量 5:4。
  const shareSrc = (MEc.match(/const SHARE_SRC = '([^']+)'/) || [])[1] || '';
  ok(!!shareSrc && shareSrc.indexOf('share-card') < 0,
    `转发图取自专用卡（现 ${shareSrc || '缺'}；share-card.png 印着二维码，扫码去的是已停维护的网页版）`);
  ok(/const hit = map && map\[SHARE_SRC\]/.test(MEc) && /require\('\.\.\/assets-ext\.js'\)/.test(MEc),
    '转发图的路径从改名表查（不写死 pkg/cgN，装箱一变就静默失配）');
  ok(!/pkg\/cg[12]\//.test(MEc), '转发段里没有写死的 cg 分包路径');
  let shareMap = {};
  try { shareMap = require(p.join(__dirname, '..', 'wechat', 'wxgame', 'assets-ext.js')); } catch (e) { shareMap = {}; }
  const shareUrl = shareMap[shareSrc] || '';
  const shareAbs = shareUrl ? p.join(__dirname, '..', 'wechat', 'wxgame', shareUrl) : '';
  const shareOnDisk = !!shareAbs && rfs.existsSync(shareAbs);
  ok(!!shareUrl && shareOnDisk && rfs.statSync(shareAbs).size > 20000,
    `转发图在包内真实存在（${shareUrl || '缺'} → ${shareOnDisk ? Math.round(rfs.statSync(shareAbs).size / 1024) + 'KB' : '找不到'}——路径错＝微信静默用截图，无报错）`);
  // 5:4 是这个坑的本体：不是 5:4 就等于把构图交给微信去裁（裁完还剩什么，没人知道）
  const shareDim = shareOnDisk ? jpegSize(rfs.readFileSync(shareAbs)) : null;
  ok(!!shareDim && Math.abs(shareDim.w / shareDim.h - 5 / 4) < 0.02,
    `转发卡是 5:4（实测 ${shareDim ? shareDim.w + '×' + shareDim.h : '读不出'}——微信按 5:4 裁中间那块）`);
  ok(rfs.existsSync(p.join(__dirname, '..', 'assets', 'share', 'wxcard.webp')),
    '转发卡的源图在 assets/share/wxcard.webp（转码产物不入库，源丢了换机器就重出不来）');
  // 占位符不许被当成码发出去（H5 复制按钮按同一个前缀判）
  ok(/t\.indexOf\('——'\) !== 0/.test(MEc) && /——/.test(MEc),
    '分享码取数挡掉了「—— 未达结局 ——」这类占位符');
  ok(/query = code \? 'rival=' \+ code : ''/.test(MEc) || /rival=' \+ code/.test(MEc),
    '有码才拼 rival=（没码时发空 query，不许发一条 rival=—— 的消息）');
  // 冷启动：query 必须在 bundle 之前拼回 location.search —— main.js boot() 只读那一次
  const iBundle = MEc.indexOf("require('../bundle.js')");
  const iQuery = MEc.indexOf("location.search = '?rival='");
  ok(iBundle > 0 && iQuery > 0 && iQuery < iBundle,
    `冷启动的码在加载 bundle 之前就拼进 location.search（bundle@${iBundle} / query@${iQuery}）`);
  // 热启动：只许复用 main.js 的落地函数，不许在小游戏里再写一份「收下挑战」
  ok(/__tmLandRival/.test(MEc) && !/saveRival|decodeChallenge/.test(MEc),
    '热启动调 main.js 的落地函数（__tmLandRival），小游戏里没有第二份收码实现');
  ok(/wx\.onShow\(\(res\) =>/.test(MEc) && /code === _appliedRival/.test(MEc),
    '热启动接了 wx.onShow 且按「同一条码只收一次」去重（连点两次不该弹两遍提示）');
  ok(/window\.__tmLandRival = landRival/.test(h5c) && /landRival\(rivalCode\)/.test(h5c),
    'main.js 把 landRival 抽成函数并挂到 window（boot 的 URL 那条路调的是同一个函数）');
  // 假出口：小游戏宿主 href 是 https://towermates.wxgame/，shareBaseOk 原来判它「能发」⇒ 复制出假域名链接
  ok(/host !== 'towermates\.wxgame'/.test(require('fs').readFileSync(p.join(__dirname, '..', 'js', 'view.js'), 'utf8')),
    'shareBaseOk 不再把 towermates.wxgame 当可发主机的（否则小游戏里「复制挑战链接」发出一条打不开的地址）');
}

// ---------- 战前卡副标题的归属（2026-12-12 09:1x 变体 1 诊断） ----------
// 原句「你 20 血 · 它 12 血 · 攻 17 / 防 13」——攻防接在「它…血」后面，没有主语。
// 第一次玩的人在**唯一的决策面**上把它读成「怪的攻防」（17 攻打我 20 血），于是白白绕开能打的怪。
// 判据：玩家自己的三项必须挨在一起（血→攻→防），怪的血放最后；不许把攻/防夹在「它 …血」之后。
{
  const m = String(mainSrc).replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/prepInfo'\)\.textContent = `你 \$\{[^}]*\} 血 · 攻 \$\{[^}]*\} · 防 \$\{[^}]*\} · 它 \$\{[^}]*\} 血`/.test(m),
    '战前卡副标题把「你」的血/攻/防放在一起、怪的血放最后（归属一眼可见）');
  ok(!/prepInfo'\)\.textContent = `你 [\s\S]{0,80}?它 [^`]*血 · 攻 /.test(m),
    '不许再写成「你 N 血 · 它 N 血 · 攻 N / 防 N」（那正是被读成怪物属性的那一版）');
}

// ---------- 战前卡右侧「剩 N」的单位（2026-12-12 12:0x 变体 1 诊断） ----------
// 同一张卡上有两个「剩」：右侧小字是血（`hpLeft`），副行是格挡次数（「本层一次 / 本层剩 N 次」）。
// 架盾那张的「剩 2」被读成「还剩 2 次格挡」——而它其实是「打完只剩 2 血」，差的是命。
// 判据：那个小字必须带「血」；空单位写法不许回来。
{
  const m = String(mainSrc).replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/<small>剩 \$\{after\} 血<\/small>/.test(m), '战前卡右侧「剩 N」写明单位（剩 N 血）');
  ok(!/<small>剩 \$\{after\}<\/small>/.test(m), '不许退回无单位的「剩 N」（同卡还有「剩 N 次格挡」，会读串）');
}

// ---------- 「我的挑战码」取哪一局：一处判据（2026-12-12 12:0x 加练 社交） ----------
// 败局码（11-29 死亡页）原来只活一屏：榜上那一格只读名录（名录只收走到塔顶的局），
// 于是死在半路、又没当场复制的人，回到榜上看到的还是那句占位（手里明明有过一串码）。
// 取哪一局收进 `myCodeRun()` 一处（名录最好的 → 最近一局），开面板与改落款都读它。
{
  const m = String(mainSrc).replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/function myCodeRun\(\)/.test(m), '「我的挑战码」取哪一局有单独一处判据（myCodeRun）');
  ok((m.match(/myCodeRun\(\)/g) || []).length >= 3, '开面板/落款两处都读同一个判据（不是各写一份）');
  ok(m.indexOf('codeRun ? encodeChallenge(codeRun)') > 0, '榜上那串码由 myCodeRun 的结果现编');
  ok(!/mine\.length \? encodeChallenge\(mine\[0\]\)/.test(m), '不许再让「有码」只看名录条数（那正是败局码消失的原因）');
  ok(!/if \(best\) \$\('myCode'\)\.textContent/.test(m), '落款改完重编的那支也不许只认名录');
}

// ---------- 遗物教学句必须跟得上「可叠层」（2026-12-12 13:0x 加练 叙事） ----------
// 12-11 遗物改成可叠（`stack:true`，每拿一次算一层），12-12 01:0x 又把行李堆从 1 处补到 5 处
// ⇒ 一局里同一件必然被请到第二次（`engine-test` 509 已证明可叠件永不上封顶那就一直在架上）。
// 引擎侧 12-11 就改完了：`pickRelic` 写「再叠一层（共 N 层）」，卡面写「已 N/M 层」。
// 唯独教学句没跟——它一直说「遗物一局只拿一次」，读到这句的人会以为第二次祭坛是陷阱、直接走开。
// 判据从数据推（不背文案）：祭坛池里只要还有可叠件，「只拿一次」就是假话，且「叠」必须说到。
{
  global.window = global;
  require('../js/data.js');
  // story.js 在本文件前面已被 `require` 过一次（那时 `global.window` 是微信桥的桩，
  // 见 3644 行）⇒ 缓存命中再 require 拿不到 STORY，这里按 495 行的老办法用 vm 单独求值。
  const vmS = require('vm');
  const wS = {};
  vmS.runInNewContext(storySrcTop, { window: wS });
  const DD = global.GAME_DATA;
  const ST = wS.STORY;
  const stackable = (DD.altarPool || []).filter((id) => DD.relics[id] && DD.relics[id].stack);
  ok(stackable.length > 0,
    `祭坛池里读得到可叠层遗物（读不到下面两条就是假绿，实得 ${stackable.join('/') || '无'}）`);
  const hint = (ST.hints && ST.hints.relic ? ST.hints.relic.map((l) => l[1]).join('') : '');
  ok(hint.length > 0, '读得到「遗物」那条教学（STORY.hints.relic）');
  if (stackable.length && hint) {
    ok(hint.indexOf('只拿一次') < 0,
      '祭坛池有可叠件 ⇒ 教学句不许再说「遗物一局只拿一次」（同一件会被再摆一次并叠层）');
    // 规则只许一处：叠层这件事由玩家拿走那一刻正看着的祭坛说明说（`View.ALTAR_DESC_*`），
    // 精灵那句只管「顶栏在哪 / 选了换不了 / 点了看什么」。两处各说一遍就是第二份抄件，
    // 改规则时必有一处留在旧话上——本轮抓到的正是这一族。
    ok(hint.indexOf('叠') < 0, '叠层规则只由祭坛面板说（教学句重复一遍＝第二份抄件）');
    ok(/同一件再拿一次，效果叠一层/.test(viewSrc),
      '祭坛两句说明仍写着「同一件再拿一次，效果叠一层」（教学句让位的前提）');
  }
  // 同一句话只许一份：`Tips.show` 先读 `hints`，`tips` 那一份永远读不到 ⇒ 它是死副本，
  // 两份同文的分叉点（这次就是「十二处文案」里最难发现的一种：读者永远看不到的那份先过期）。
  ok(!(ST.tips && ST.tips.relic), '「遗物」教学只留 hints 一份（tips.relic 是无读者的死副本）');
}

// ── pickup()「拒绝 ≠ 拿走」契约（2026-12-13 07:0x 自动轮）────────────────────
// 病根（12-13 06:0x 查实）：`tryMove` 拿到 `pickup()` 的返回值后一律
// `if (!res.keep) setTile(nx, ny, '.')` ⇒ **任何拒绝分支漏写 `keep`，那一格砖就被当场抹平**。
// 同一族一次咬掉两处（`v` 后半部：一局内 42% 格挡 / 卸伤转经验 / 结算签名彩蛋永久不可得）。
// 06:0x 是手修（三条分支），这里补**类别闸门**：扫 `pickup()` 的全体分支，凡「不收下」必带 `keep`，
// 将来加第四个拒绝分支漏写即红。判据只认语义（那对键在不在同一段里），不认写法与顺序。
{
  const eh = stripComments(engineSrc);
  const start = eh.indexOf('function pickup(ch) {');
  ok(start >= 0, '引擎里读得到 pickup(ch)（读不到下面几条就是假绿，不是引擎坏了）');
  let body = '';
  if (start >= 0) {
    let i = eh.indexOf('{', start), depth = 0, end = -1;
    for (; i < eh.length; i++) {
      const ch = eh[i];
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    body = end > start ? eh.slice(start, end + 1) : '';
    ok(end > start, 'pickup() 的函数体能花括号配对取到（取不到＝这一段解析坏了，别读成引擎缺函数）');
  }
  // 按 `return` 切段：一段＝一个 return 直到下一个 return。拒绝分支都是对象字面量，键落在同一段里。
  // 先给字符串字面量打码（等长替换成空格）：回执文案里出现 `return` 这类词时，
  // 直接按源码切段会切在句子中间，把一条分支劈成两半——一半 `good:false` 没 `keep`，
  // 一半 `keep` 没 `good:false`，两个方向一起假红。等长打码保住下标，切段结果与原文一一对应。
  const masked = body.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g,
    (m) => ' '.repeat(m.length));
  const idx = [];
  for (let m, re = /\breturn\b/g; (m = re.exec(masked));) idx.push(m.index);
  const segs = idx.map((p, k) => body.slice(p, k + 1 < idx.length ? idx[k + 1] : body.length));
  const refuses = segs.filter((s) => /good:\s*false/.test(s));
  const keeps = segs.filter((s) => /keep:\s*true/.test(s));
  ok(refuses.length >= 3, 'pickup() 里数得到 ≥3 条拒绝分支（实得 ' + refuses.length
    + '——数不到就是切段坏了；12-13 06:0x 修的正是其中三条）');
  const noKeep = refuses.filter((s) => !/keep:\s*true/.test(s));
  ok(noKeep.length === 0, '每条拒绝分支都带 keep:true（漏 1 条＝踩上去那块砖被 tryMove 抹平：'
    + '读不懂不是拿走；漏了 ' + noKeep.length + ' 条）');
  const noToast = refuses.filter((s) => !/type:\s*'pickup'/.test(s));
  ok(noToast.length === 0, '拒绝必须走拾取回执这一条通道（type: pickup），别让玩家踩了一下却什么都没有');
  const keepOnOk = keeps.filter((s) => !/good:\s*false/.test(s));
  ok(keepOnOk.length === 0, 'keep 只许用在拒绝分支（成功却不吃砖＝同一件道具可无限重复拿）');
  ok(body.indexOf('setTile(') < 0, 'pickup() 自己不许抹格：抹格只许在 tryMove 一处，且受 keep 管');
  ok(/if \(!res\.keep\) setTile\(nx, ny, '\.'\)/.test(eh),
    '消费端语义仍是「没有 keep 才抹格」（写成 res.keep 就整族反转：拒绝抹格、收下留砖）');
  // D.items 的每种 type 都得有人接：新加一种类型却忘了在 pickup() 里加分支 ⇒
  // 踩上去 pickup 返回 null，tryMove 当普通走路——砖不消失、也没有一句回执（静默空砖）。
  // 唯一例外 heart（塔心石）：它在 tryMove 的 `ch === 'K'` 分支里先被接走（要弹「带走/留下」决策屏），
  // 那条分支自己管抹格（`heartTake` 里 `if (tile === 'K') setTile('.')`）⇒ 它**不许**再出现在 pickup 里。
  const DD = global.GAME_DATA;
  const types = Array.from(new Set(Object.keys(DD.items).map((k) => DD.items[k].type))).sort();
  ok(types.length >= 8, 'D.items 读得到 ≥8 种类型（实得 ' + types.length + '）');
  const miss = types.filter((t) => t !== 'heart' && body.indexOf("it.type === '" + t + "'") < 0);
  ok(miss.length === 0, 'D.items 的每种 type 在 pickup() 里都有分支（缺：' + (miss.join('/') || '无') + '）');
  ok(body.indexOf("it.type === 'heart'") < 0,
    'heart（塔心石）只走 tryMove 的 ch === K 分支（两处都接＝两份实现）');
  ok(eh.indexOf("if (ch === 'K')") >= 0, '塔心石在 tryMove 里仍有入口（ch === K）');
}

// 升级卡时长（2026-12-13 08:0x 焦点C）：这张卡是「升了这一级我变强了什么」的唯一一处，
// 而它的时长此前在四处各说一套（3.2 / 2.3 / 3 秒），真值 3800ms。判据按语义给，不钉注释文字：
//   ①时长只许有一个数字来源（常量），别再有 `dur: 3800` 这种第二份；
//   ②「全亮停留」要够读完三行（≈0.85 秒/行 ⇒ ≥2600ms），又不许过第二个给人跳过的线（≤3400ms）；
//   ③淡出 ≤0.9 秒、整卡 ≤5 秒（焦点C：拖沓的演出）——两条都从常量现算，改数即被这条秤量一遍。
{
  const msM = /const LEVEL_CARD_MS = (\d+);/.exec(renderSrc);
  const fadeM = /const LEVEL_CARD_FADE_AT = ([0-9.]+);/.exec(renderSrc);
  ok(!!msM && !!fadeM, '升级卡时长与淡出点各有一个命名常量（读不到＝又散回字面量了）');
  if (msM && fadeM) {
    const ms = Number(msM[1]);
    const fadeAt = Number(fadeM[1]);
    ok(/levelCards\.push\(\{[^}]*dur: LEVEL_CARD_MS/.test(renderSrc),
      '`levelUpFx` 的 dur 引用 LEVEL_CARD_MS（不引用＝两处时长会各走各的）');
    ok(!/dur:\s*3800/.test(renderSrc), '升级卡不再有 `dur: 3800` 字面量（同一阈值只许一处）');
    const stay = Math.round(ms * fadeAt);
    ok(stay >= 2600 && stay <= 3400,
      '升级卡全亮停留落在 2600–3400ms（实得 ' + stay + 'ms＝三行文本读完的窗口）');
    ok(ms - stay <= 900, '淡出 ≤0.9 秒（实得 ' + (ms - stay) + 'ms——淡出太久像卡住）');
    ok(ms <= 5000, '整卡 ≤5 秒（实得 ' + ms + 'ms——超过就该给跳过）');
  }
  ok(renderSrc.indexOf('drawLevelCards();') > 0,
    '卡片在特效层真的被画出来（drawFx 末尾那一次；删了＝只剩 ring，卡永远不出现）');
}

// ── 小游戏货架的效果说明（2026-12-13 11:0x 焦点C 决策质量）──
// H5/APK 的 `.si-tip` 一直写着「攻击 +1」「防御 +1 · 每回合少挨 1」「回复 N 生命」「格挡：… 承伤 −45%」，
// 而画布货架只解析 emoji/name/price 三样 ⇒ 微信里买货**看不到买的是什么**（只能看名字猜）。
// 这不是文案问题，是取数口漏了一类标签：`si-tip` 在 H5 里是 `<small>`，旧 grab 只认 `<span>`。
// 钉五条：读到了 / 读得通（标签不写死）/ 画出来了 / 按实宽截断 / 不经截断不许直接画。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const h5 = stripComments(readSrc('js/main.js'));
  ok(/<small class="si-tip"/.test(h5) || /class="si-tip"/.test(readSrc('js/view.js')),
    'H5 的货架行确实带 `.si-tip`（判据的来处；没了就该重问「画布还缺什么」）');
  // 判据只在「货架那一段」里看：全文件别处确实还有只认 span 的 grab 副本（别的屏各用各的）
  const i0 = e.indexOf('function paintShopBaked');
  // 终点原本写的是 `function paintGenericOverlay`——可它定义在 paintShopBaked **前面**，
  // `indexOf(…, i0)` 永远返回 -1 ⇒ 这一段其实是「从货架函数一直到文件末尾」，
  // 于是后面任何一屏只要读一次 innerHTML 都会被判成「货架又读了 innerHTML」（2026-12-14 21:0x 撞上）。
  // 改成真正的下一个函数：paintBakedGeneric（货架之后紧邻的那一个）。
  const i1 = e.indexOf('function paintBakedGeneric', i0 >= 0 ? i0 : 0);
  const shopSeg = i0 >= 0 ? e.slice(i0, i1 > i0 ? i1 : e.length) : '';
  ok(shopSeg.length > 400, '找得到 paintShopBaked 那一段（找不到＝这条判据本身失效，别当绿）');
  ok(i1 > i0, '货架段的终点找得到（找不到就会退化成「一直扫到文件末尾」，后面的屏会被误伤）');
  // 2026-12-13 14:0x（P0 收口）：行数据改由 H5 `patchShopRow` 写在行上的 `data-row`（JSON）承载，
  // 画布端只认这一份。原因：04:1x 把行从 innerHTML 字符串改成了真节点，而 shim 的
  // `querySelector('.si-buy')` 给的是空壳、pached 后的值只在 H5 缓存节点上 ⇒ 按 html / 按节点
  // 读都只能读到空串（微信里整排货架是「一行空白 + 一颗灰按钮」）。
  ok(/JSON\.parse\(String\(\(row\.dataset \|\| \{\}\)\.row/.test(e),
    '画布货架行从 `data-row` 取数（不从 innerHTML / 空壳节点里捞文字）');
  ok(/dataset\.row = rowData/.test(h5) && /t: String\(r\.tip/.test(h5),
    'H5 把 `tip` 一并写进 `data-row`（缺它就是「微信里买货看不到效果」，焦点C 的那一刀又白切）');
  ok(!/listEl\.innerHTML|innerHTML \|\| ''/.test(shopSeg),
    '货架段不许再读 `innerHTML`：那一份永远只剩最后一次赋的字符串（重建时是空串）');
  ok(/shopBuy: shopBuyFromCanvas/.test(h5) && /function shopBuyFromCanvas/.test(h5),
    '画布热区走 H5 那一个买货入口（`__tm.shopBuy`）——派发 DOM click 到空壳按钮上是石沉大海');
  ok(/fillText\(fit\(r\.tip/.test(e), '效果说明真的画到屏上（读到却不用＝信息还是没到玩家眼前）');
  ok(/const fit = \(t, maxW\) =>[\s\S]{0,240}measureText/.test(e),
    '那句说明按 measureText 实宽截断（按字数截会在中英混排的 320 档截错：要么压到买按钮，要么白白丢字）');
  ok(!/fillText\(r\.tip/.test(e), '不许不经截断直接画（长句会盖住右侧的买按钮）');
}

// ── 画布货架「件数 == 画出来的行数」（2026-12-13 17:0x 加练 美术 焦点B 实拍抓到）──
// 锈塔第 4 层那台秤货单 6 件，H5 六行都在、微信端只画 5 行：旧行高 `Math.max(42, …)` 之后
// 循环里「放不下就 break」⇒ 第 6 件既不画、也不登记买热区（「窥探之镜」微信里永远买不到），
// 而 glue 的 `__TM_SHOP_ROWS__` 读的是 H5 货单，照样返回 6 ⇒ 老的断言全绿。
// 三条钉：行高按件数现算 / 件数与买热区数分开探 / 旧公式不许回来。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const i0 = e.indexOf('function paintShopBaked');
  const i1 = e.indexOf('function paintBakedGeneric', i0 >= 0 ? i0 : 0);
  const seg = i0 >= 0 ? e.slice(i0, i1 > i0 ? i1 : e.length) : '';
  ok(seg.length > 400, '找得到 paintShopBaked 那一段（找不到＝这条判据本身失效，别当绿）');
  ok(/SHOP_LAYOUT\.rowH\(areaH, rows\.length, moreH\)/.test(seg),
    '货架行高走 shop-layout 的纯函数（件数参与，且能在 Node 里单测）');
  ok(!/Math\.max\(42, Math\.floor\(\(areaH - 8 - moreH\)/.test(seg),
    '行高不再写死 42 下限（那一版会让第 6 件被 break 掉，静默不上屏）');
  ok(/__TM_SHOP_HITS__/.test(e) && /__TM_SHOP_HITS__/.test(readSrc('wechat/ci/smoke-game.js')),
    '「货单件数 vs 画出来的买热区数」有独立探针，且冒烟真的在比（缺一条＝这条闸门又空转）');
}
// 纯函数判据：与渲染管线无关，任何环境都成立。实测过的那台秤＝锈塔第 4 层（内容区 ~330 高、6 件），
// 旧公式在这组数上给出 rowH=42 ⇒ 6×42+24=276 看似放得下，但它还漏算了顶部留白与折叠行后才 break
// 真实行（第 6 行 y=14+5×42=224，224+42=266 ≤ 330 本不该断，是 padding 之外的 areaH 口径差）——
// 所以判据不写「旧公式必红」，只钉「任意典型面积 × 任意件数都必须放得下」。
{
  const L = require('../wechat/wxgame/src/shop-layout.js');
  const bad = [];
  for (let areaH = 240; areaH <= 560; areaH += 10) {
    for (let n = 1; n <= 10; n++) {
      for (const moreH of [0, 26]) {
        // 真货单最多 6 件、内容区 ≥300 高：这一带里「装不下」就是 bug（第 N 件被丢）
        if (areaH >= 300 && n <= 6 && !L.fits(areaH, n, moreH)) bad.push(`${areaH}h/${n}件/more${moreH}`);
        // 超出这一带（十几件的极端货单）只要求「已经压到最小行高」，不许出现 0/负数
        else if (!L.fits(areaH, n, moreH) && L.rowH(areaH, n, moreH) !== L.ROW_MIN) {
          bad.push(`未压到下限 ${areaH}h/${n}件`);
        }
      }
    }
  }
  ok(bad.length === 0, '货架布局：300–560 高 × 1–6 件（含折叠行）全部放得下；极端货单至少压到最小行高' + (bad.length ? '（违例：' + bad.slice(0, 4).join(' ') + '）' : ''));
  ok(L.rowH(330, 6, 0) * 6 + L.PAD_TOP + L.PAD_BOTTOM <= 330 + 1, '锈塔第 4 层那台秤（6 件）六行都在区内');
  ok(L.rowH(330, 3, 0) === L.ROW_MAX, '货少时行高封顶 58（不做成一张巨大的空行）');
  ok(L.rowH(120, 10, 0) === L.ROW_MIN, '极端货单压到最小行高 24 而不是负数/0');
  // 压扁档（2026-12-13 18:0x）：底图从 390×844 拉到 320×568 ⇒ shopList 内容区只剩 168px，
  // 30 的行高要 204px ⇒ 第 6 件又会被 break 掉。24 + 只排两行（compact）才装得下。
  ok(L.fits(168, 6, 0), '320×568 被压扁后的内容区（168px）6 件全放得下（否则第 6 件静默丢失又回来了）');
  ok(L.rowH(168, 6, 0) === L.ROW_MIN && L.compact(L.rowH(168, 6, 0)), '压扁档触发 compact（让掉第三行，换六件都在）');
  ok(!L.compact(L.rowH(250, 6, 0)), '390 正常档不压缩（三行字与效果说明照旧）');
  // 画布端真的照它排：少一行说明靠 `compact`，不是靠「行高恰好」的巧合（判据钉在语义上）
  {
    const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
    ok(/SHOP_LAYOUT\.compact\(rowH\)/.test(e), '画布货架的行距按 shop-layout.compact 分档（别处再算一遍＝两份实现）');
    ok(/\bcompact\s*&&\s*!r\.tip|!r\.tip[^;]*compact|if \(r\.tip && !compact\)/.test(e), '压扁档真的让掉第三行说明（否则 24 高的行里三行字叠在一起）');
  }
}

// ── 烘焙底图 rect 必须换算到当前屏（2026-12-13 18:0x 自动轮）──
// 底图拍的是 390×844 设计坐标、drawBaked 又把它拉伸到当前画布 ⇒ rect 若照设计坐标原样用，
// 只有 390 宽的机器是对的：320×568 上货架整块从面板底缘往下画（压住「离开商店」、尾行出屏，
// 17:0x 实拍），360/430 上字与热区相对画出来的边框偏 8%–10%（按钮点不准）。
// 判据全落在纯函数上（与渲染分支无关）：390 恰好 1:1 / 320 全部落在屏内 / 幂等不叠乘。
{
  const S = require('../wechat/wxgame/src/bake-scale.js');
  const mk = () => ({
    shopOverlay: { img: 'x', w: 390, h: 844, rects: [
      { id: 'shopTitle', x: 34, y: 200, w: 322, h: 24 },
      { id: 'shopList', x: 34, y: 250, w: 322, h: 330 },
      { id: 'shopClose', x: 120, y: 700, w: 150, h: 44 },
    ] },
    hudStrip: { img: 'y', w: 390, h: 147, rects: [{ id: 'floorName', x: 23, y: 39, w: 80, h: 16 }] },
  });
  // ①390×844：系数恰好 1，rect 一个像素都不该动（现状基线，改坏了所有实拍/回归一起假红）
  const a = mk(); S.applyAll(a, 390, 844, 147);
  ok(S.factors(390, 844, 390, 844).kx === 1, '390 宽时横向系数必须是 1（否则 390 机上也被缩放＝全体错位）');
  ok(a.shopOverlay.rects[1].y === 250 && a.shopOverlay.rects[1].h === 330, '390 机上 shopList 的 rect 保持设计值');
  ok(a.hudStrip.ky === 1, '顶栏纵向系数用 HUD_H 而不是整屏高（底图按 w × HUD_H 画）');
  // ②320×568：所有 rect 必须落在屏内（这就是 17:0x 那条 bug 的判据：尾行 y+h 超出 h）
  const b = mk(); S.applyAll(b, 320, 568, 147);
  const out = [];
  for (const id of Object.keys(b)) {
    for (const r of b[id].rects) {
      const bottom = id === 'hudStrip' ? 147 : 568;
      if (r.x + r.w > 320 + 0.5 || r.y + r.h > bottom + 0.5) out.push(`${id}.${r.id}(${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)})`);
    }
  }
  ok(out.length === 0, '320×568：整份 bake 表的 rect 全落在屏内（跑出去＝货架压住离开键/尾行出屏）' + (out.length ? '（越界：' + out.slice(0, 4).join(' ') + '）' : ''));
  ok(Math.abs(b.shopOverlay.kx - 320 / 390) < 1e-9 && Math.abs(b.shopOverlay.ky - 568 / 844) < 1e-9, '320 宽：横纵系数分别是 320/390、568/844（两轴不同，因为底图是被拉伸的）');
  // ③幂等：换屏宽再算一遍不许叠乘（applyAll 从 s.design 重算，不是就地乘）
  S.applyAll(b, 320, 568, 147);
  ok(b.shopOverlay.rects[1].y === a.shopOverlay.rects[1].y * (568 / 844), '重复调用不叠乘（第二遍仍等于设计值 × 系数）');
  // ④接得上：main-entry 真的调了它，且不许在别处再手乘一遍（两份实现＝迟早各说各话）
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/BAKE_SCALE\.applyAll\(SCREEN_BAKE,/.test(e), 'main-entry 开屏就把 bake 表换算到当前屏');
  ok(!/r\.x \* kx|rect\.x \* kx/.test(e), 'main-entry 里不再手乘系数（换算只在 bake-scale 一处）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/__TM_BAKE_K__/.test(sm), '冒烟读一次系数探针（390 上必须 1:1，防止整表被误缩）');
}

// ── 小游戏顶栏五枚徽记（2026-12-13 16:0x 加练 游戏性）──
// H5 的 `#pipRow` 是 DOM：🛡 格挡剩几次 / 🧭 本层还剩几件 / 🗡️ 本层还剩几只 / 🎯 战意 / 💀 决战。
// 小游戏顶栏是烘焙图 + 手画数字 ⇒ 这五颗**从来没画过**，其中三颗是罗盘/窥探/明镜三件环的
// 唯一报酬（微信里买了这三件＝白买）。钉六条：五颗都在册 / 文本不另写一份 / 显隐按 H5 /
// 解释句只读 `title` / 浮层时让位 / 真的进了每帧合成。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const idx = stripComments(readSrc('index.html'));
  for (const id of ['blockPip', 'compassPip', 'scopePip', 'zealPip', 'finalPip']) {
    ok(new RegExp(`id="${id}"`).test(idx), `H5 顶栏确有 #${id}（判据的来处）`);
  }
  const i0 = e.indexOf('const PIP_IDS');
  const i1 = e.indexOf('function pipTap', i0 >= 0 ? i0 : 0);
  const seg = i0 >= 0 ? e.slice(i0, i1 > i0 ? i1 : e.length) : '';
  ok(seg.length > 800, '找得到徽记那一段（找不到＝这条判据本身失效，别当绿）');
  ok(/const PIP_IDS = \['blockPip', 'compassPip', 'scopePip', 'zealPip', 'finalPip'\]/.test(seg),
    '五颗徽记逐一在册（漏一颗＝那一件遗物在微信里继续白买）');
  // 文本只能来自 H5 的 textContent：这里再拼一遍「🛡」「🧭」就等于第二份措辞
  ok(!/🛡|🧭|🗡|🎯|💀/.test(seg),
    '徽记文字不许在画布端另拼（表情/数字都读 H5 的 textContent，两套措辞迟早分叉）');
  ok(/el\.textContent/.test(seg) && /el\.classList/.test(seg),
    '文本、压暗（`.used`）都从 H5 那颗上读');
  ok(/el\.hidden === true/.test(seg) && /style\.display === 'none'/.test(seg),
    '显隐两种写法都要认（🛡 用 style.display，其余四颗用 hidden——只认一种就会多画一颗不存在的）');
  const tip0 = e.indexOf('function paintPipTip');
  const tipSeg = tip0 >= 0 ? e.slice(tip0, tip0 + 1400) : '';
  ok(tipSeg.length > 300, '找得到徽记的解释句那一段');
  ok(/it\.title/.test(e.slice(i0, e.indexOf('// 棋盘在主画布上的真实矩形'))) && /_pipTip\.text/.test(tipSeg),
    '点开那句解释只抄 H5 的 `title`（不在这里另写「🛡2 是什么意思」）');
  const fr = e.indexOf('function paintGameFrame');
  const frameSeg = fr >= 0 ? e.slice(fr, fr + 1600) : '';
  ok(/paintHud\(realCtx, w, h\)[\s\S]{0,120}paintPips\(realCtx, w\)/.test(frameSeg),
    '每帧合成里真的调了 paintPips（画了不合成＝还是看不见）');
  ok(/anyOverlayShown\(\) \|\| _battleOpen\(\)/.test(seg),
    '浮层/战斗面板开着时让位（否则会画在商店面板上方）');
  // 位置：底栏那颗「我认输，重来！」左边。顶栏两行（统计 85–101 / 钥匙 114–129）占满，
  // 五颗挤进缝里会贴着「红 0」——320 档实拍三轮才认。这条钉住「别再往顶栏搬」。
  ok(/bb\.w - 8 - btnW - 10/.test(seg) && /FOOT_H \+ Math\.round\(FOOT_H \/ 2\)/.test(seg),
    '徽记行排在底栏（让出右侧那颗按钮），不挤顶栏');
  ok(/_aidBtn\.on/.test(seg) && /HUD_H - 29/.test(seg),
    '卡关有「借力」按钮时退回顶栏那条缝（不许盖住那颗）');
}

// 氛围层：受惊涟漪只在玩家**移动中**才出（2026-12-13 用户报「站着不动，某处突然冒黄圈又消失」）
// 旧条件 `dd < TILE*1.7 || (moving && dd < TILE*2.2)` 不看 moving：萤火虫自己飘到玩家近旁
// 就把自己吓飞、画一圈淡金描边圆——玩家没动，这圈没有可读因果，还和打击/遗物的金色冲击环撞色。
// 量具：tools/_critter-scare-probe.html（静止 0 圈 / 走一步 1 圈，旧逻辑实测会红）。
{
  const i0 = renderSrc.indexOf('function updateAmbient');
  const i1 = renderSrc.indexOf('function drawAmbientOverlay', i0 >= 0 ? i0 : 0);
  const seg = i0 >= 0 ? renderSrc.slice(i0, i1 > i0 ? i1 : renderSrc.length) : '';
  ok(seg.length > 600, '找得到 updateAmbient 那一段（找不到＝这条判据本身失效，别当绿）');
  ok(seg.indexOf('dd < TILE * 1.7') < 0,
    '小生物受惊不许不看 moving（旧近距条件会让玩家站着不动也冒黄圈）');
  ok(/moving && dd < TILE \* 2\.2/.test(seg), '受惊的前置条件必须是「玩家正在移动」');
  ok(/ringPx\(c\.x, c\.y, scareColor\(c\.kind\)\)/.test(seg), '受惊仍留一圈同色涟漪（移动时这条反馈不许被整个关掉）');
}

// ---------- 路遇投放：一档一块 '?' 等于三分之二的池子永远抽不到（2026-12-13 20:0x）----------
// 25 条事件（a9 / b7 / c9）先前只靠 3 块 '?' 投放（进度 4 / 19 / 35，每档恰好一处）——
// 池子写着 25 条，玩家一局只看得到 3 条，而且还是三次刷新里同样那三条的位置。
// 四条钉：①分档尺子只有一处（引擎/sim 都读 data）；②同层最多一块（`ev_f<层>` 是按层记账）；
// ③三档各 ≥2 块；④灰塔第 1 层是 a 档（sim 旧写法把它算成 b/c，整套读数偏）
{
  ok(typeof GD.eventTierOf === 'function', '分档尺子在 data.js（D.eventTierOf）');
  ok(GD.eventTierOf(0) === 'a' && GD.eventTierOf(GD.floors.length - 1) === 'c', '分档两端：首层 a / 末层 c');
  // 这一条钉的正是 sim 旧口径的错处：灰塔第 1 层（索引 5）在引擎里是温和档
  ok(GD.eventTierOf(5) === 'a', '灰塔第 1 层是 a 档（sim 旧写法按绝对层号把它算成 b）');
  ok(GD.eventTierOf(6) === 'a' && GD.eventTierOf(9) === 'a', '灰塔前几层同为 a 档（整座灰塔都不该落到 c）');
  const simSrc = stripComments(readSrc('tools/sim.js'));
  ok(simSrc.indexOf('D.eventTierOf(fi)') >= 0, 'sim 的路遇分档读 data 那一份');
  ok(!/fi >= 6 \? 'c'/.test(simSrc), 'sim 里不许再有绝对层号的旧尺子（fi >= 6 ? c）');
  ok(!/t < 0\.3 \? 'a'/.test(stripComments(engineSrc)), '引擎里也不许再写字面量比例（改成调用 data）');

  // ② 同层最多一块 '?'：`ev_f<层>` 是按层记的，第二块踩上去只回 move、砖还留在图上不消失
  const multi = [];
  GD.floors.forEach((f, i) => {
    const n = (f.map.join('').match(/\?/g) || []).length;
    if (n > 1) multi.push(`第 ${i + 1} 层 ×${n}`);
  });
  ok(multi.length === 0, `没有一层放两块 '?'（${multi.join('、') || '逐层都 ≤1'}）`);

  // ③ 每档至少两块落点（一块＝池子里其余几条永远抽不到）
  const byTier = { a: 0, b: 0, c: 0 };
  GD.floors.forEach((f, i) => { if (f.map.join('').indexOf('?') >= 0) byTier[GD.eventTierOf(i)]++; });
  ok(byTier.a >= 2 && byTier.b >= 2 && byTier.c >= 2,
    `三档各 ≥2 块 '?'（a=${byTier.a} / b=${byTier.b} / c=${byTier.c}）`);
}

// ---------- 定向路遇：一条三段连着读的路遇（2026-12-14 06:0x）----------
// 25 条事件各自独立，一局最多见 3 条、彼此无关。本轮加了一条**连着读**的三段（信 → 半笔名字 → 往上的风口），
// 靠 `D.pinnedEvents` 钉在固定的三层——否则按档随机抽，同档十二条的池子会把三段打散，
// 玩家一局最多见一段，谁也读不出它们说的是同一件事。
// 钉六条：①表存在且恰好三条 ②每个 key 的层上真的有一块 '?'（写错刻度＝静默退回随机）③id 在 events 里
// ④档位与该层一致 ⑤三层升序（顺序是这条链唯一的信息）⑥每段 effect 的键都在引擎 `applyEffect` 认得的那几个里
// （多写一个键不报错，只会「选了没反应」——比乱码更坏）。
{
  const P = GD.pinnedEvents || {};
  const keys = Object.keys(P);
  ok(keys.length === 3, `定向路遇恰好三段（实得 ${keys.length}）`);
  const allowed = ['gold', 'atk', 'def', 'maxHp', 'healPct', 'hpPct', 'hp', 'keys', 'ember', 'block', 'useBlock'];
  const bad = [];
  keys.forEach((k) => {
    const fi = Number(k);
    const f = GD.floors[fi];
    if (!f) { bad.push(`索引 ${k} 没有这一层`); return; }
    const nq = (f.map.join('').match(/\?/g) || []).length;
    if (nq !== 1) bad.push(`第 ${fi + 1} 层 '?' 有 ${nq} 块（须恰好一块）`);
    const ev = GD.events.find((e) => e.id === P[k]);
    if (!ev) { bad.push(`${k} → ${P[k]} 不在 events 里`); return; }
    if ((ev.tier || 'a') !== GD.eventTierOf(fi)) bad.push(`${P[k]} 档位 ${ev.tier} ≠ 该层 ${GD.eventTierOf(fi)}`);
    ev.options.forEach((o, i) => {
      Object.keys(o.effect || {}).forEach((key) => {
        if (allowed.indexOf(key) < 0) bad.push(`${P[k]} 选项 ${i} 的 effect.${key} 引擎不认`);
      });
    });
  });
  ok(bad.length === 0, `定向路遇落点/档位/效果键全部成立（${bad.join('；') || `第 ${keys.map((k) => Number(k) + 1).join('→')} 层`}）`);
  const order = keys.map(Number).slice().sort((a, b) => a - b);
  ok(order.join(',') === keys.map(Number).join(','), '三段按楼层升序登记（链的顺序只由楼层保证）');
  // 三段真的在池子里（被钉住的那三层之外，仍有同档事件可抽）
  ok(GD.events.length >= 28 && GD.events.filter((e) => e.tier === 'c').length >= 12,
    `事件池扩容后仍按档分布（全 ${GD.events.length} 条 / c 档 ${GD.events.filter((e) => e.tier === 'c').length} 条）`);
  const evSrc = stripComments(engineSrc);
  ok(/D\.pinnedEvents && D\.pinnedEvents\[fi\]/.test(evSrc), '引擎 pickEvent 真的读这张表（登记了不读＝三段仍被打散）');
  const simSrc = stripComments(readSrc('tools/sim.js'));
  ok(/D\.pinnedEvents && D\.pinnedEvents\[fi\]/.test(simSrc),
    'sim 也读同一张表（否则模拟走的路遇是「玩家遇不到的那条」，读数与实战不同源）');
}

// ---------- 名墙闭合集：只有六个签名位（2026-12-14 08:0x 叙事体检）----------
// 名墙从左到右＝第 1~5 位（守炉的/抄名的/打铁的/看钟的/刻碑的）+ 精灵空着的第六位
// ＝真结局「第六个名字」；「第七位勇者」属于**勇士编号**那一套（1–99），`story.js` 顶部写着「两套别混」。
// 本轮抓到的正是这两套被混成一句：c 档路遇面板原标题叫「第七个名字」——一个名墙上不存在的签名位。
// 钉两条：①玩家可见文案里任何「第 N 个名字」的 N ≤ 6 ②路遇面板标题两两不同（同标题/同画面＝玩家读成同一件事）
{
  const files = ['js/story.js', 'js/data.js', 'js/view.js', 'js/main.js'];
  const CN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  const bad = [];
  files.forEach((f) => {
    const src = stripComments(readSrc(f));
    const re = /第\s*([0-9]+|[一二三四五六七八九十])\s*个名字/g;
    let m;
    while ((m = re.exec(src))) {
      const n = /^[0-9]+$/.test(m[1]) ? Number(m[1]) : CN[m[1]];
      if (!(n >= 1 && n <= 6)) bad.push(`${f}: ${m[0]}`);
    }
  });
  ok(bad.length === 0, `「第 N 个名字」只许落在名墙的六个签名位里（${bad.join('、') || '全部 ≤ 6'}）`);
  const titles = GD.events.map((e) => e.name);
  const dup = titles.filter((t, i) => titles.indexOf(t) !== i);
  ok(dup.length === 0, `路遇面板标题两两不同（${dup.join('、') || `${titles.length} 条唯一`}）`);
}

// ---------- 提示条：微信里所有 warn 静默（2026-12-13 22:0x 自检 · 六面之「错误处理」）----------
// H5 的 `#warnPill` 是 DOM + CSS（fixed 顶端、暗红圆角条、最多三行）。画布端此前**一份字都没读它**
// （`textOf` 名单里没有 warnPill；探针实测画一帧的 fillText 里一条都没有）⇒ 「金币不够」
// 「这一堆已经拿过了」这类回执在微信里完全不出现＝点了没反应。钉五条：
// ①内容是 H5 那份（读 #warnPill 子树，画布端不写任何文案）②收起时跟着消失 ③真的进每帧合成
// ④不压在 HUD 上（那一刻玩家最想看的就是金币）⑤shim 的 textContent 读不到子树，必须递归取字
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const i0 = e.indexOf('function plainTextOf');
  const i1 = e.indexOf('function paintWarnPill', i0 >= 0 ? i0 : 0);
  const i2 = e.indexOf('globalThis.__TM_PAINT__', i1 >= 0 ? i1 : 0);
  const seg = i0 >= 0 ? e.slice(i0, i2 > i1 ? i2 : e.length) : '';
  ok(i0 >= 0 && i1 > i0 && i2 > i1, '找得到提示条那一段（找不到＝这条判据本身失效，别当绿）');
  ok(/children/.test(seg) && /_text/.test(seg),
    '取字要递归子树（shim 的 textContent 只回 _text，renderRich 写的是子节点——只读 textContent 会永远读空）');
  ok(/_ov\('warnPill'\)/.test(seg), '内容与显隐都从 H5 的 #warnPill 读（不另立一份判据）');
  ok(/classList\.contains\('show'\)/.test(seg), '显隐按 H5 的 .show 判（不自己记一个计时器）');
  ok(!/金币不够|打不过|已经拿过|存档读不出来/.test(seg),
    '画布端不许写死告警文案（文案只有 main.js 那份，这里再抄一遍＝第二份措辞）');
  const fr = e.indexOf('function paintGameFrame');
  const frameSeg = fr >= 0 ? e.slice(fr, fr + 2000) : '';
  ok(/paintPipTip\(realCtx, w, h\)[\s\S]{0,200}paintWarnPill\(realCtx, w\)/.test(frameSeg),
    '每帧合成里真的调了 paintWarnPill（画了不合成＝微信里照样静默）');
  ok(/let y = bb\.y \+ 2/.test(seg) && !/top: 12/.test(seg) && /fitsAboveBoard\(bb\.y \+ 2, bh\)/.test(seg),
    '落点先选棋盘上沿、并按 fitsAboveBoard 判「装得下」（H5 的 fixed top:12px 会盖住烘焙顶栏的血/攻/金）');
  ok(/br\.top - bh - 2/.test(seg) && />= bb\.y - 4/.test(seg),
    '差几像素装不下时先往上挪进顶栏下沿（320 档棋盘上沿 30px 挡不住一条 29px 的提示条，但也不许因此去遮金币）');
  ok(/'belowtop'[\s\S]{0,600}'bottom'[\s\S]{0,300}'board'/.test(seg) && !/slot = 'hud'/.test(seg),
    '落点四档：上沿 → 紧贴卡关条下面 → 棋盘下沿 → 压棋盘首行墙（2026-12-15 09:0x：旧的第五档 y=4 落回顶栏，320×568 实拍盖住标题与页签；首行墙 46 层全图实测全 #）');
  ok(/slot = 'board'/.test(seg) && /bb\.y \+ 2/.test(seg.slice(seg.indexOf("slot = 'bottom'"))),
    '最后兜底压在棋盘首行（bb.y+2，卡关条在上沿时接它下面），不是 y=4 的顶栏');
}
// 46 层首行全是墙：提示条最后的兜底「压棋盘首行」靠的就是这条地图不变量（改了哪层首行这块兜底就得换）
{
  ok(GD.floors.every((f) => /^#+$/.test(f.map[0])),
    '46 层地图首行全是墙（提示条兜底「压棋盘首行」的前提）');
}

// ---------- 日志：微信里层文案/拾取/战斗行一份字都没读（2026-12-13 23:0x）----------
// H5 的 `#log` 在底栏（92px、最多 7 行）。画布端此前**一份字都没读它** ⇒ 21:0x 专为 41–45 层写的
// 五句层文案在微信里等于没上线，拾取回执与战斗行也全不可见。钉七条：
// ①读 H5 的 #log ②取字复用递归版 ③颜色档按 className（与 H5 同一份）④画布端不写文案
// ⑤位置由棋盘矩形算（写死「屏底 −N」在 320 上会压格子）⑥真的进每帧合成 ⑦浮层/战斗时不画
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const i1 = e.indexOf('function paintLogLines');
  const i2 = i1 >= 0 ? e.indexOf('globalThis.__TM_PAINT__', i1) : -1;
  const seg = i1 >= 0 ? e.slice(i1, i2 > i1 ? i2 : e.length) : '';
  ok(i1 >= 0 && i2 > i1, '找得到日志那一段（找不到＝这条判据本身失效，别当绿）');
  ok(/_ov\('log'\)/.test(seg), '日志内容从 H5 的 #log 读（不另立一份判据）');
  ok(/plainTextOf/.test(seg), '取字复用提示条那份递归取字（shim 的 textContent 读不到子树）');
  ok(/className/.test(seg), '颜色档按行上的 className 判（good/warn/gold 与 H5 同一份，不另配色表）');
  ok(!/来到第|拾起|墙上那行字/.test(seg), '画布端不许写死日志文案（文案只有 main.js 那份）');
  ok(/const br = _boardRect/.test(seg) && /let top = br\.top \+ br\.h \+ \d+/.test(seg)
    && /let bottomLimit = [\s\S]{0,80}bb\.y \+ bb\.h - 6/.test(seg) && /top \+ blockH > bottomLimit/.test(seg),
    '位置由棋盘矩形算并夹在「棋盘下沿」与「下沿上限」之间（默认 bb 底边；教学横幅在时让到它上边——写死「屏底 −N」在 320 上会压住最下一行格子）');
  ok(/anyOverlayShown\(\) \|\| _battleOpen\(\)/.test(seg), '浮层/战斗面板开着时不画（H5 的 #log 在 .overlay 之下，那几屏本来就看不见）');
  const fr = e.indexOf('function paintGameFrame');
  const frameSeg = fr >= 0 ? e.slice(fr, fr + 2000) : '';
  ok(/paintWarnPill\(realCtx, w\)[\s\S]{0,120}paintLogLines\(realCtx, w\)/.test(frameSeg),
    '每帧合成里真的调了 paintLogLines（画了不合成＝微信里照样看不见）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/function logCheck/.test(sm) && /__TM_LOG__/.test(sm),
    '冒烟里有日志这一段（空态不画 / 有内容读到那句 / 清空后消失 / 不压棋盘）');
  ok(/TM_SMOKE_W/.test(sm), '冒烟屏尺寸可换（窄屏 320 这条路径要能真跑，不是只在 390 上绿）');
}

// ---------- 画布日志可读性：留白预算定行数 + 画序（2026-12-15 08:0x）----------
// 320×568 实拍：棋盘下面只剩 18px＝1 行日志，层文案 47–61 字刚写 24 字就被切；而旧实现每条约 2 行
// 折好再用 n 从尾巴切——带「…」的第 2 行被整个切掉（读半句还看不出被截）；390 上同一条的两行
// 还上下画反（「头，回头的人都没上来」排在「这一层的风里…」上面）。修法：①先算留白能站几行
// （slots）再折行，最新那条先吃预算、最多 3 行、封顶交给 wrapText 补「…」②画序自上而下
// ③短屏棋盘往上借 12px 给日志凑满两行（借了也不够 1 行就不借）。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const i1 = e.indexOf('function paintLogLines');
  const i2 = i1 >= 0 ? e.indexOf('globalThis.__TM_PAINT__', i1) : -1;
  const seg = i1 >= 0 ? e.slice(i1, i2 > i1 ? i2 : e.length) : '';
  const iSlots = seg.indexOf('const slots = Math.floor(room / lh)');
  const iWrapNew = seg.indexOf('wrapText(ctx, newestEntry.t');
  ok(iSlots >= 0 && iWrapNew > iSlots, '先按留白算 slots 再折行（旧写法先折后切，切掉的那行可能正带「…」）');
  ok(/const LOG_MAX_LINES = 3/.test(seg) && /Math\.min\(LOG_MAX_LINES, slots\)/.test(seg),
    '最新那条先吃预算、封顶 3 行（封顶时由 wrapText 在末行补「…」）');
  ok(/wrapText\(ctx, items\[i\]\.t, maxW, Math\.min\(LOG_MAX_LINES, budget\)\)/.test(seg),
    '旧条拿剩下的预算（越新越先，别抢最新那条的行）');
  ok(/const it = stack\[j\]/.test(seg) && !/stack\[n - 1 - j\]/.test(seg),
    '画序自上而下（栈顶是最旧一条的第一行，最下面那行＝最新——旧实现把一条的两行上下画反）');
  ok(/lines: drawn\.map\(\(r\) => r\.t\), rows: drawn/.test(seg) && /drawn\.push\(\{ t: it\.t, y: yRow, newest \}\)/.test(seg),
    '探针 rows 由**真画出去的那几行**逐个记 y 与 newest（不是另按 stack 排一遍——画序反了探针看不出来）');
  const fr = e.indexOf('function paintGameFrame');
  const fSeg = fr >= 0 ? e.slice(fr, fr + 2200) : '';
  ok(/const wantRoom = UI_LINE_H \* 2/.test(fSeg) && /roomNow \+ shift >= UI_LINE_H/.test(fSeg),
    '短屏棋盘往上借给日志凑两行；借了也不够 1 行的超矮屏（320×480）不借');
  ok(fSeg.indexOf('roomNow + shift >= UI_LINE_H') >= 0
    && fSeg.indexOf('roomNow + shift >= UI_LINE_H') < fSeg.indexOf('_boardRect = { left: ox, top: oy'),
    '借位在写 _boardRect 之前（热区/走位/探针读的都是这一份）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/被截了却没补「…」/.test(sm) && /rows\[0\]\.t\.indexOf\('长句测试起头'\)/.test(sm),
    '冒烟量到「截断必带…」与「第一行在自己后续行上面」两件事');
  ok(/r\.place === 'bottom'/.test(sm), '冒烟卡关条几何按落点分两支（上沿/下沿都不压棋盘）');
}

// ---------- 卡关条：微信里「打不过」只有弹回，没有一个数字（2026-12-14 00:0x）----------
// H5 的 `#stuckBar` 是顶栏里那条常驻指引（`#stuckText` 由 renderRich 写：「这一战预计掉 148 血，
// 你只有 96 · 防御再加 4 就能扛住」），点条子听掌柜把办法说完。画布端此前一次没读过它
// ⇒ 22:0x 补了提示条（一闪而过的回执）、23:0x 补了日志（流水），这条是第三种形态：
// **常驻 + 带数字 + 可点**，正是「打不过却不知道差多少」的直接来源。钉七条：
// ①读 H5 的 #stuckBar/#stuckText ②取字复用递归版 ③显隐按 bar.hidden（不自己记计时器）
// ④画布端不写文案也不另写台词 ⑤行数按棋盘上沿剩余空间减（H5 是文档流会推移棋盘，画布没有重排）
// ⑥真的进每帧合成（且在提示条之后、日志之前）⑦点击派发 H5 那颗条子（不重写一份 sayHint）
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const i1 = e.indexOf('function paintStuckBar');
  // 切到 paintToast 为止（它就在卡关条后面）：卡关条与日志之间还夹着成就卡，它引用 _warnPill 是对的
  const i2 = i1 >= 0 ? e.indexOf('function paintToast', i1) : -1;
  const seg = i1 >= 0 ? e.slice(i1, i2 > i1 ? i2 : e.length) : '';
  ok(i1 >= 0 && i2 > i1, '找得到卡关条那一段（找不到＝这条判据本身失效，别当绿）');
  ok(/_ov\('stuckBar'\)/.test(seg) && /_ov\('stuckText'\)/.test(seg),
    '内容与显隐都从 H5 的 #stuckBar / #stuckText 读（只读条子整棵子树会把按钮上的字也抄进正文）');
  ok(/plainTextOf/.test(seg), '取字复用提示条那份递归取字（shim 的 textContent 读不到子树）');
  ok(/bar\.hidden/.test(seg), '显隐按 main.js 写的 .hidden 判（别这边自己记一个计时器）');
  ok(!/这一战预计掉|攻击还差|防御再加|格挡|sayHint/.test(seg),
    '画布端不许写死文案、也不许自己念一遍台词（文案与台词只有 main.js 那一份）');
  ok(/br0\.top - y/.test(seg) && /maxLines/.test(seg),
    '行数按棋盘上沿剩余空间减（H5 是文档流会把棋盘推移，画布没有重排 ⇒ 减行，宁可少一行也不压格子）');
  ok(/br0\.top - y/.test(seg) && /maxLines/.test(seg) && !/_warnPill/.test(seg),
    '落点由卡关条自己先占、不读提示条的位置（打不过那一刻两条必然同屏：让位会让到一行都放不下 ⇒ 整条不画）');
  ok(/place = 'bottom'/.test(seg) && /place, compact \};/.test(seg),
    '上沿一行都放不下时退到棋盘下沿，并且把落点记进 place（提示条与日志都按它让位）；探针同时带 compact');
  const fr = e.indexOf('function paintGameFrame');
  const frameSeg = fr >= 0 ? e.slice(fr, fr + 2000) : '';
  ok(/paintStuckBar\(realCtx, w\)[\s\S]{0,80}paintWarnPill\(realCtx, w\)[\s\S]{0,160}paintLogLines\(realCtx, w\)/.test(frameSeg),
    '每帧合成顺序＝让位优先级：卡关条（常驻·带数字）→ 提示条（1.6 秒）→ 日志（最后拿剩下的行）');
  ok(/getElementById\('stuckBar'\)[\s\S]{0,80}\.click\(\)/.test(e),
    '点卡关条派发 H5 那颗 #stuckBar 的 click（不另写一份 sayHint 调用——两份台词迟早只修一份）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/function stuckCheck/.test(sm) && /__TM_STUCKBAR__/.test(sm),
    '冒烟里有卡关条这一段（空态不画 / 有内容读到那句 / 点一下要有反应 / 收起后消失）');
  // 2026-12-16 19:0x（加练 游戏性 焦点A · 320×568 实拍）：「防御再加 N 就能扛住」原来排在掉血/现有血之后，
  // 画布窄屏只排得下 1 行时先被「…」切掉的就是它；尾句「学了格挡能省下三成血」也长 2 字装不进两行。
  // 三钉：①行动数先说 ②尾句压短到两行内收住 ③下沿两行按「棋盘下沿 +1 起、到底栏上沿前」排。
  const mj0 = readSrc('js/main.js');
  const hpLine = (mj0.split(/\r?\n/).find((l) => l.indexOf('这一战预计掉 **${vars.dmg}** 血') >= 0) || '');
  ok(hpLine.indexOf('防御再加') >= 0 && hpLine.indexOf('防御再加') < hpLine.indexOf('这一战预计掉'),
    '卡关条（血量型）先念「防御再加 N 就能扛住」再念掉血/现有血（窄屏截断时留下的是能做的那一步）');
  ok(hpLine.indexOf('学会**格挡**省三成血') >= 0 && hpLine.indexOf('能省下三成血') < 0,
    '卡关条尾句是「学会**格挡**省三成血」（320×568 两行收得住；旧句长 2 字会把「三成血」截成「…」）');
  ok(/const botTop = br0\.top \+ br0\.h \+ 1;/.test(seg) && /bb\.y \+ bb\.h - 1/.test(seg) && /- FOOT_H - 2/.test(seg),
    '卡关条退下沿时贴棋盘下沿 +1 起、最多落到底栏上沿之前（bb 底与 FOOT_H 之间那几像素是空的，够两行 40px）');
  ok(/\$\{defNeed \? `防御再加 \*\*\$\{defGap\}\*\* 就能扛住 · ` : ''\}这一战预计掉/.test(hpLine),
    '无防差（defNeed 空）时不塞这个前缀：与旧句逐字相同（不能对不需要防御的层凭空说「防御再加」）');
}

// ---------- 卡关条紧凑款：320×480 上下沿都排不下一行 → 整条不画（2026-12-17 05:0x 加练 游戏性 焦点B）----------
// 320×480 实测：上沿 2px、下沿 12.5px（< 一行 25px）⇒ maxLines=0 直接 return，最矮屏打不过那一刻屏幕上一个数都没有。
// 46 层首行全是墙（上一块的 map 不变量）：1 行紧凑款压棋盘首行（19px ≤ 一格 20px），「防御再加 N 就能扛住」先说。
// 三钉：①无房间时改走 board 紧凑 1 行（不是 return）②padY/圆角按 compact 收紧、探针带 compact
// ③提示条遇到 place=board 接在卡关条下面竖排（不许把「防御再加 N」盖掉，同屏挤压段量这条）。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const i1 = e.indexOf('function paintStuckBar');
  const i2 = i1 >= 0 ? e.indexOf('function paintToast', i1) : -1;
  const seg = i1 >= 0 ? e.slice(i1, i2 > i1 ? i2 : e.length) : '';
  ok(/if \(!maxLines && br0 && br0\.h > 0\) \{ compact = true; place = 'board'; y = br0\.top; maxLines = 1; \}/.test(seg),
    '上下沿都排不下时改为紧凑 1 行压棋盘首行（place=board，y=棋盘顶，maxLines=1），不再直接 return 整条不画');
  ok(/const padY = compact \? 2 : 5;/.test(seg) && /const bh = lines\.length \* lh \+ padY \* 2;/.test(seg)
    && /const rr = compact \? 4 : 9;/.test(seg),
    '紧凑款按 padY=2 / 圆角 4 收紧（15+4=19px ≤ 一格 20px 才能压在首行不越进第二行）');
  ok(/compact: !!_stuckBar\.compact/.test(e) && /_stuckBar = \{ on: true, lines, x, y, w: bw, h: bh, place, compact \};/.test(seg),
    '探针与状态都带 compact（几何判据要能分辨紧凑款，别只按 y/h 猜）');
  const ip = e.indexOf('function paintWarnPill');
  const wSeg = ip >= 0 && i1 > ip ? e.slice(ip, i1) : '';
  ok(/_stuckBar\.place === 'board'\)[\s\S]{0,200}_stuckBar\.y \+ _stuckBar\.h \+ 3/.test(wSeg),
    '提示条遇 place=board 时接在卡关条正下方 3px（常驻带数字的块先占；不许把「防御再加 N」盖掉）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/r\.place === 'board'/.test(sm) && /r\.compact/.test(sm) && /紧凑卡关条高过一格/.test(sm),
    '冒烟卡关条段有紧凑款分支（贴棋盘首行、≤ 一格、探针 compact 为真）');
}

// ---------- 同屏挤压：单块全绿，同屏全没（2026-12-14 02:0x）----------
// ⑪–⑮ 各自造一块、各自都绿；而真实路径里「打不过」那一刻 warn 与 stuckBar **必然一起出现**
// （`resolveBattle`：先 `warn(...)` 再 `showStuck(...)`）。旧版画布按「提示条在就让到它下面」排，
// 360/320 上棋盘上沿只有 30px、让开 29px 之后一行都放不下 ⇒ 卡关条整条不画；390 上则与成就卡同位叠。
// 这一段守的是三条规则，不是三块画法：①常驻 · 带数字的那块先占上沿 ②其余按 place 往下排
// ③日志最后拿剩下的行（拿不到就不画，别硬塞进棋盘最下一行）。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const ip = e.indexOf('function paintWarnPill');
  const is2 = e.indexOf('function paintStuckBar');
  const it = e.indexOf('function paintToast');
  ok(ip >= 0 && is2 > ip && it > is2, '三段顺序可切（找不到＝判据本身失效，别当绿）');
  const wSeg = ip >= 0 ? e.slice(ip, is2 > ip ? is2 : e.length) : '';
  ok(/place: _warnPill\.place/.test(e) && /place: _stuckBar\.place/.test(e),
    '提示条探针带 place（落点下移后「它去了哪」必须能被量具看见，不然只能靠人眼）');
  const tSeg = it >= 0 ? e.slice(it, it + 3200) : '';
  ok(/fitsAboveBoard\(low, bh0\)/.test(tSeg) && /'top' \|\| [\s\S]{0,40}'belowtop'/.test(tSeg),
    '成就卡按「棋盘上方那两块」里最低的一条往下排（旧注释写着「三条竖排」，代码只让开了提示条 ⇒ 与卡关条同位）');
  ok(!/place === 'hud'/.test(tSeg) && /let y0 = 4/.test(tSeg),
    '提示条不再有「退顶栏」档（2026-12-15 09:0x）⇒ 成就卡的 hud 避让分支随之删掉；成就卡自己仍可 y0=4 盖顶栏（≤63px，与提示条 y≥bb.y+2 不可能叠）');
  const lg = e.indexOf('function paintLogLines');
  const lgSeg = lg >= 0 ? e.slice(lg, lg + 3000) : '';
  ok(/_warnPill\.place === 'bottom'/.test(lgSeg) && /_stuckBar\.place === 'bottom'/.test(lgSeg),
    '日志按「被挤到下沿的那两块」收行（谁在下沿谁先占，日志是流水，最后拿剩下的）');
  ok(/const slots = Math\.floor\(room \/ lh\)/.test(lgSeg) && /if \(slots <= 0\)/.test(lgSeg),
    '一行都放不下就不画（以前的 max(1) 会硬塞一行，越界时把棋盘最下一行盖掉）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/function stackCheck/.test(sm) && /同屏挤压/.test(sm),
    '冒烟里有同屏这一段（探针实测：改动前 360/320 上卡关条整条不画、390 上成就卡与卡关条 y 都是 187）');
}

// ---------- 成就解锁卡：微信里成就静默（2026-12-14 00:0x 第 2 段）----------
// H5 的 `#toast` 是 DOM+CSS（`position:fixed; top:12px`，三行：成就解锁 · N/M / 名字 / 描述）。
// 画布端此前一份字都没读（同族第五处）⇒ 成就在微信里存在、解锁那一刻屏幕什么都不发生。钉七条：
// ①读 #toast 的 .show ②三块文本各自由 main.js 写、画布只读 ③画布端不写文案
// ④整句标题由 main.js 写进 #toastTitle（shim 是空壳、没有 HTML 里那段前缀，前缀留在 HTML 就只有画布端能抄）
// ⑤真的进每帧合成（在卡关条之后、日志之前）⑥「有意盖顶栏」是决定，不是漏了让位 ⑦冒烟有这一段
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const i1 = e.indexOf('function toastRows');
  const i2 = i1 >= 0 ? e.indexOf('function paintLogLines', i1) : -1;
  const seg = i1 >= 0 ? e.slice(i1, i2 > i1 ? i2 : e.length) : '';
  ok(i1 >= 0 && i2 > i1, '找得到成就卡那一段（找不到＝这条判据本身失效，别当绿）');
  ok(/_ov\('toast'\)/.test(seg) && /classList\.contains\('show'\)/.test(seg),
    '显隐按 H5 的 #toast.show 判（不自己记一个计时器）');
  ok(/'toastTitle'/.test(seg) && /'toastName'/.test(seg) && /'toastDesc'/.test(seg) && /plainTextOf/.test(seg),
    '三块文本都从 H5 的 id 读（shim 的 textContent 读不到子树，必须递归取字）');
  ok(!/成就解锁|初鸣|击败第一只/.test(seg), '画布端不许写死文案（文案只有 main.js 那一份）');
  ok(/let y0 = 4/.test(seg), '落点在屏幕顶端（H5 那张卡就是 fixed top:12px 盖住顶栏——有意为之，别按「让开血攻金」改）');
  const fr = e.indexOf('function paintGameFrame');
  const frameSeg = fr >= 0 ? e.slice(fr, fr + 2200) : '';
  ok(/paintStuckBar\(realCtx, w\)[\s\S]{0,120}paintToast\(realCtx, w\)[\s\S]{0,120}paintLogLines\(realCtx, w\)/.test(frameSeg),
    '每帧合成里真的调了 paintToast（画了不合成＝微信里成就还是静默）');
  // 标题整句的写者：main.js。前缀「成就解锁 · 」若只留在 index.html，shim 的空壳读不到，
  // 画布端就只能再抄一份（两边各自一份措辞）——所以整句必须由 pumpToast 写进 #toastTitle。
  const mj = readSrc('js/main.js');
  ok(/\$\('toastTitle'\)\.textContent = `成就解锁 · \$\{Achievements\.count\(\)\}\/\$\{Achievements\.DEFS\.length\}`/.test(mj),
    '整句标题由 main.js 写进 #toastTitle（含计数与前缀，一处造句）');
  ok(readSrc('index.html').indexOf('toastCount') < 0 && readSrc('wechat/wxgame/ids.js').indexOf('toastCount') < 0,
    '旧的 #toastCount 已经没人写、也不该还留在 HTML/ids 里（留着就是「元素在、字永不来」的坑）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/function toastCheck/.test(sm) && /__TM_TOAST__/.test(sm),
    '冒烟里有成就卡这一段（空态不画 / 三块都读到 / 不压棋盘 / 收起后消失）');
}

// H5 的 `#guide` 是贴底那颗胶囊（`bottom:12px` + ✦ + 一行字，6.5 秒淡出），全游戏只有三条一次性
// 教学走它：walk / pad1 / chain——**首分钟的核心操作说明**。画布端此前一份字都没读（同族第六处、
// 也是最后一处）。钉六条：①读 #guide 的 .show ②字只从 #guideText 取（递归，shim 的 textContent
// 读不到子树）③画布端不写文案 ④真的进每帧合成（在成就卡之后、日志之前——日志要让位）
// ⑤胶囊底下是底栏（徽记/认输的热区），代码里不许往 FOOT 里放 ⑥冒烟有这一段。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const i1 = e.indexOf('function paintGuide');
  const i2 = i1 >= 0 ? e.indexOf('function paintLogLines', i1) : -1;
  const seg = i1 >= 0 ? e.slice(i1, i2 > i1 ? i2 : e.length) : '';
  ok(i1 >= 0 && i2 > i1, '找得到教学横幅那一段（找不到＝这条判据本身失效，别当绿）');
  ok(/_ov\('guide'\)/.test(seg) && /classList\.contains\('show'\)/.test(seg),
    '显隐按 H5 的 #guide.show 判（不自己记一个计时器）');
  ok(/_ov\('guideText'\)/.test(seg) && /plainTextOf/.test(seg),
    '正文从 H5 的 #guideText 读（shim 的 textContent 读不到子树，必须递归取字）');
  ok(!/绕路走过去|圆盘只亮一边|一只一只打/.test(seg), '画布端不许写死文案（文案只有 main.js 那一份）');
  ok(!/g2\.h - FOOT_H|\[inFoot\]/.test(seg) && /bb\.y \+ bb\.h - bh - 2/.test(seg),
    '贴 bb 底边、绝不越过它进底栏（那儿是徽记与「认输」的热区）');
  const fr = e.indexOf('function paintGameFrame');
  const frameSeg = fr >= 0 ? e.slice(fr, fr + 2200) : '';
  ok(/paintToast\(realCtx, w\)[\s\S]{0,120}paintGuide\(realCtx, w\)[\s\S]{0,120}paintLogLines\(realCtx, w\)/.test(frameSeg),
    '每帧合成里真的调了 paintGuide（画了不合成＝微信里教学还是静默的）');
  // 日志要让位：横幅画在棋盘下沿同一块留白里，日志块必须按它上边收行
  const lg = e.indexOf('function paintLogLines');
  const lgSeg = lg >= 0 ? e.slice(lg, lg + 2600) : '';
  ok(/_guideState\.on[\s\S]{0,80}_guideState\.y - 4/.test(lgSeg),
    '日志按横幅上沿收行（不让位＝6.5 秒里最新那行被教学句盖住）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/function guideCheck/.test(sm) && /__TM_GUIDE__/.test(sm),
    '冒烟里有教学横幅这一段（空态不画 / 画出的是那句 / 不越底栏 / 收起后消失）');
}

// 「棋盘上沿装不装得下」这条判据只许有一份实现（2026-12-14 09:0x）。
// 病根不是写法难，而是**同一句话写两遍**：paintWarnPill 与 paintToast 各一个 `const fitsTop`
// （一个量 bh、一个量 bh0），02:0x 修让位顺序只改了提示条那一份 ⇒ 390 档两块卡 y 都是 187，
// 成就卡把卡关条整个盖住 2.4 秒。两处都通过的闸门（各自读、各自比）当时是绿的。
// 另删一条从没画出过东西的空 setTimeout——注释说「保证屏幕不是纯黑」，函数体只有注释。
{
  const rawEntry = readSrc('wechat/wxgame/src/main-entry.js');
  const e = stripComments(rawEntry);
  ok(!/const\s+fitsTop\s*=/.test(e), '不许再留 `const fitsTop`（两屏各写一份＝改一处漏一处）');
  const defs = e.match(/function\s+fitsAboveBoard\s*\(/g) || [];
  ok(defs.length === 1, `fitsAboveBoard 恰好定义 1 处（现 ${defs.length}）`);
  const calls = e.match(/fitsAboveBoard\s*\(/g) || [];
  // 2026-12-15 09:0x：提示条去掉 y=4 兜底后，成就卡那段「从提示条下面起排」的避让分支也删了
  // ⇒ 含定义共 4 处（提示条 2 + 成就卡 low 1 + 定义 1）；两屏都还在调它才是这条钉要的。
  ok(calls.length >= 4 && /fitsAboveBoard\(low, bh0\)/.test(e) && /fitsAboveBoard\(bb\.y \+ 2, bh\)/.test(e),
    `提示条与成就卡两个屏都真的调它（含定义共 ${calls.length} 处，应 ≥4 且两屏各有一处调用）`);
  // 结构判据写在不剥注释的原文上：留一句「这里再画一次也无副作用」而函数体是空的，就是这条钉要抓的形态
  ok(!/setTimeout\(\(\)\s*=>\s*\{\s*(?:\/\/[^\n]*\s*)*\},\s*\d+\)/.test(rawEntry),
    '不许留下「函数体只有注释」的空 setTimeout（它许诺的首帧兜底从来没发生过）');
}

// ---------- 层卡直报数值对账（2026-12-14 13:0x） ----------
// 层入场卡会免费报数（「锈牙五十二点攻」「铁轮俑一百三十点防」）——这是给玩家算账的料，
// 可它一直是**手写字面值**，而 `monAt` 会按 `FLOOR_DEF_REF` 抬 atk：12-12 全塔生效、12-14 10:0x 重标后，
// 无名塔 39 层那两只断簧犬实际 147 攻、卡面写 122（差 25，足够把「绕不绕」算反），全塔 18 条里 2 条在撒谎。
// 现在随层变的数走 `{{攻:_}}` 占位符现算；这里把「文案里的数 == 本层真值」变成闸门，
// 否则下一次动基准表，同一类谎会再从没人看的地方长出来。
{
  const vm = require('vm'), fsx = require('fs'), pth = require('path');
  const w = {};
  vm.runInNewContext(fsx.readFileSync(pth.join(__dirname, '..', 'js', 'data.js'), 'utf8'), { window: w });
  const RD = w.GAME_DATA || {};
  const { claims, bad: drift } = require('./tip-num-audit.js').scan(RD);
  ok(claims.length >= 15, `层卡里报数的句子还能扫到（现 ${claims.length} 条，扫不到＝量具与文案格式脱钩）`);
  ok(drift.length === 0, `层卡直报的每个数都等于本层的真值（漂移 ${drift.length} 条：${drift.map((c) => `第${c.fi}层${c.mon}${c.key}写${c.said}实${c.truth}`).join(' / ') || '无'}）`);
  ok((RD.floors || []).every((f) => !(f.tip || '').includes('{{')), '占位符已全部替换（漏一个＝玩家直接读到 `{{攻:_}}`）');
  // 同族第二类对象：怪有几只、这层几把钥匙几扇门（2026-12-14 14:0x）。
  // 这三样此前只有零星几层被钉，其余 40 多层「文案数与地图脱钩」没有任何闸门会红——
  // 实测抓到 4 条：3 层「钥匙只有一把／两扇门」（真值 5 把 / 3 扇，经典小图抄件）、
  // 6 层「六扇门」（另有 1 扇红门）、29 层「六把钥匙」（另有 2 把红钥匙）。
  const { claims: cnt, bad: cntDrift } = require('./tip-num-audit.js').scanCounts(RD);
  ok(cnt.length >= 45, `层卡里「只数 / 钥匙 / 门」的句子还能扫到（现 ${cnt.length} 条，扫不到＝判据与文案语序脱钩）`);
  ok(cntDrift.length === 0, `层卡报的只数/钥匙/门都等于本层地图上的砖块数（漂移 ${cntDrift.length} 条：${cntDrift.map((c) => `第${c.fi}层${c.kind}「${c.said}${c.label}」实${c.truth}`).join(' / ') || '无'}）`);
  // 否定句不是假话：「一扇门都没有」「一只怪也没有」在 8/15 层是实话，量具按「0 个」对账。
  ok(cnt.some((c) => c.fi === 8 && c.kind === '门' && c.said === 0 && c.truth === 0)
    && cnt.some((c) => c.fi === 15 && c.kind === '怪总数' && c.said === 0 && c.truth === 0),
    '「一扇门都没有 / 一只怪也没有」按 0 个对账（把否定句读成「1 个」会让这两层永久假红）');
}

// ---------- 回血来源：界面不许再自己猜「谁给的血」（2026-12-14 19:0x） ----------
// 病根是「一笔结算多个来源、界面只认一个」（`maxHp` 两职 → heal 三源，第三次成族）：
// 击杀回血是 灯芯 4×层 / 灰烬之环 2 / 无名之誓 25% 之和，界面却把**任何**一笔都念成
// 「余烬灯芯亮了一下」；上楼回血（慈悲 / 借灯·回廊·长明 / 基石）界面一个字都没说过。
// 现在引擎把 `healSrc`（ks＝data 里的 id、v＝点数、n＝叠层）一起带出来，界面按名字念。
{
  const e = stripComments(engineSrc);
  const m = stripComments(mainSrc);
  const healAdds = e.match(/heal \+= \w+;/g) || [];
  ok(healAdds.length >= 4, `引擎里回血仍逐笔记账（现 ${healAdds.length} 处）`);
  // 每一处 `heal += x` 附近都要有一条来源记账：漏一处＝那笔血没人认领，界面只能漏报或报错源
  const orphan = [];
  const re = /heal \+= \w+;/g;
  let mm;
  while ((mm = re.exec(e))) {
    const seg = e.slice(mm.index, mm.index + 260);
    if (!/healSrc\.push/.test(seg)) orphan.push(e.slice(Math.max(0, mm.index - 50), mm.index + 30).replace(/\s+/g, ' '));
  }
  ok(orphan.length === 0, `每笔 heal += 旁边都记了来源（漏 ${orphan.length} 处：${orphan.join(' / ') || '无'}）`);
  ok(/return \{ floor: target, x: nx, y: ny, heal, healSrc, gold \}/.test(e)
    && /heal, healSrc, levelUps: ups/.test(e),
    '换层与击杀两个出口都把 healSrc 一起返回（少一个＝那条路界面又回到瞎猜）');
  ok(/function healSrcText\(src\)/.test(m) && /D\.relics && D\.relics\[k\]/.test(m)
    && /D\.rings && D\.rings\[k\]/.test(m) && !/HEAL_SRC_NAME|healNames\s*=/.test(m),
    '来源名字从 data 现取（遗物/锁环/誓约三处），main 里不另抄一张人名单');
  ok(/healSrcText\(res\.healSrc\)/.test(m) && /healSrcText\(ev\.at\.healSrc\)/.test(m),
    '击杀与上楼两处念的是同一份来源账');
  ok(!/余烬灯芯亮了一下/.test(m), '「余烬灯芯亮了一下」这句死句已删（没装灯芯的局也在说谎）');
  // 同一族的第三条：复活那句「生命回到四成」的底数（maxHp）玩家端零显示，换塔还会缩回该塔起始值。
  // 现在直接报写完的那个数（顶栏上就是它）。同时把「有/没本层快照」两支一字不差的 if/else 收成一句
  // ——复制粘贴的第二份实现，改 0.4 只改一支就成了两种复活强度。
  ok(!/生命回到四成/.test(m), '复活那句不再报看不见的百分比（改为报顶上那个真数）');
  ok(/生命回到 \$\{s\.hp\} 点/.test(m), '复活报的是真写到存档里的那个血量');
  ok((m.match(/Math\.max\(1, Math\.round\(\(s\.maxHp \|\| 1000\) \* 0\.4\)\)/g) || []).length === 1,
    '复活回血只有一份实现（两支 if/else 同式＝改一支漏一支）');
}

// ---------- 战意：门槛与减伤百分比只有一个来源（2026-12-15 01:0x 自检 · 代码结构面） ----------
// 发现时的实况：乘区（0.64/0.84）在引擎是单源，可**百分比**散在七句玩家可见的话里
// （HUD 两条 tooltip、塔顶的账两处、结算摘要提示、图鉴「拿 S」一行、过手之环卡面）。
// 改一次乘区这些句子一起说谎，而当时闸门一个字都管不到。这里把「谁能写这个数」钉死。
{
  const zMul = (engineSrc.match(/const ZEAL_MUL = \{ mid: ([\d.]+), full: ([\d.]+) \}/) || []);
  const zNeed = (engineSrc.match(/const ZEAL_NEED = \{ plain: \{ mid: (\d+), full: (\d+) \}, merit: \{ mid: (\d+), full: (\d+) \} \}/) || []);
  ok(zMul[1] && zNeed[1], '引擎把战意的两道门槛与两档乘区各写成一张表（ZEAL_NEED / ZEAL_MUL）');
  const cutMid = Math.round((1 - Number(zMul[1])) * 100);
  const cutFull = Math.round((1 - Number(zMul[2])) * 100);
  ok(/const zealCut = \(kills\) => Math\.round\(\(1 - zealMulAt\(kills\)\) \* 100\)/.test(engineSrc)
    && /const zealFullCut = \(\) => zealCut\(zealNeed\(\)\.full\)/.test(engineSrc),
    '百分比只在 zealCut / zealFullCut 里算（两档乘区→两个数）');
  const nextSeg = (engineSrc.match(/function zealNext\(\)[\s\S]{0,700}?\n  \}/) || [''])[0];
  ok(nextSeg && /zealCut\(/.test(nextSeg) && !/cut: [1-9]/.test(nextSeg),
    'zealNext 不再手抄百分比（cut 一律取 zealCut，否则 HUD 与引擎各说一个数）');
  // 玩家可见的那些句子：含「战意」的行里出现的百分比，只许是引擎算出的两档（或 0）
  const zealLines = [mainSrc, viewSrc].join('\n').split('\n')
    .filter((l) => /战意/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l));
  const stray = zealLines.filter((l) => (l.match(/(\d+)%/g) || [])
    .some((t) => { const v = parseInt(t, 10); return v !== 0 && v !== cutMid && v !== cutFull; }));
  ok(stray.length === 0, `玩家可见的「战意 −N%」只许是引擎算出的两档（现 ${cutMid}/${cutFull}）：${stray.join(' | ')}`);
  ok(/Engine\.zealFullCut\(\)/.test(mainSrc) && /fx\.zealCut/.test(viewSrc),
    '图鉴/塔顶的账读 zealFullCut，结算摘要读 fx.zealCut（不许各自再算一遍或给默认值）');
  // 过手之环的卡面是 data 里的静态串（引擎读不到自己），所以它只能是「抄件」——
  // 那就让闸门替人守：卡面上的四个数必须与引擎现算值一一对上，调参没跟着改就红。
  const meritDesc = (readSrc('js/data.js').match(/merit:\s*\{[^}]*desc: '([^']*)'/) || [])[1] || '';
  const nums = (meritDesc.match(/\d+/g) || []).join(',');
  const want = [zNeed[3], cutMid, zNeed[4], cutFull, zNeed[1], zNeed[2]].join(',');
  ok(nums === want, `过手之环卡面的数（${nums}）等于引擎现算值（${want}）：${meritDesc}`);
  ok(!/吃到 36|减伤 36/.test(mainSrc + viewSrc), '「减伤 36%」这类写死句已在界面层消失（墓碑钉）');
  // 2026-12-15 04:0x 补：战斗面板的 bsZeal 那句是第 8 处——写的是 `Math.round((1 - z) * 100)`，
  // 不匹配「数字%」所以上面的扫描抓不到。这里 z 正是 zealMulAt，现在也改读 Engine.zealCut。
  ok(!/Math\.round\(\(1 - z\) \* 100\)/.test(mainSrc) && /Engine\.zealCut\(zk\)/.test(mainSrc),
    '战斗面板的战意百分比读 Engine.zealCut（不再有第二份算式）');
}

// ---------- 画布瞬态浮层的进场过渡（2026-12-15 10:1x · 加练 美术 焦点C） ----------
// H5 的 #warnPill / #toast 有 CSS 过渡（0.26s / 0.4s），画布端此前是一帧硬切：提示条与成就卡
// 整块突然出现、到期整块消失。现在两边共用一个 `_appearFrom`（ease-out cubic），时长不得长过
// H5 同档（克制原则：过场不拖沓），探针带 anim（0..1）让冒烟能断言「不是硬切、且会落定」；
// 探针 x/y/w/h 仍须是最终落点（几何判据不许受位移动画影响）。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const css = readSrc('css/style.css');
  const defs = e.match(/function\s+_appearFrom\s*\(/g) || [];
  ok(defs.length === 1, `进场过渡只有一份实现 _appearFrom（现 ${defs.length} 处）`);
  const wIdx = e.indexOf('function paintWarnPill');
  const tIdx = e.indexOf('function paintToast');
  const wSeg = wIdx >= 0 && tIdx > wIdx ? e.slice(wIdx, tIdx) : '';
  const gIdx = e.indexOf('function paintGuide', tIdx);
  const tSeg = tIdx >= 0 ? e.slice(tIdx, gIdx > tIdx ? gIdx : e.length) : '';
  ok(/_appearFrom\(_warnAnim,\s*lines\.join\('\|'\)\s*\+\s*'\|'\s*\+\s*slot,\s*WARN_IN_MS\)/.test(wSeg)
    && /_drawWarnPill\(ctx, w, _warnPill, 0\.25 \+ 0\.75 \* ek, ek < 1 \? -\(1 - ek\) \* WARN_IN_DY : 0\)/.test(wSeg),
    '提示条用 _appearFrom 做进场（同一句不重播、新一句才从头来，alpha 随进度起）');
  ok(/_appearFrom\(_toastAnim,[\s\S]{0,60}TOAST_IN_MS\)/.test(tSeg)
    && /_drawToast\(ctx, _toast, 0\.25 \+ 0\.75 \* ek, ek < 1 \? -\(1 - ek\) \* TOAST_IN_DY : 0\)/.test(tSeg),
    '成就卡用同一份 _appearFrom 做进场');
  const wms = Number((e.match(/const\s+WARN_IN_MS\s*=\s*(\d+)/) || [])[1] || 0);
  const tms = Number((e.match(/const\s+TOAST_IN_MS\s*=\s*(\d+)/) || [])[1] || 0);
  const h5Warn = Number((css.match(/#warnPill\s*\{[\s\S]*?transition:\s*transform\s+([\d.]+)s/) || [])[1] || 0) * 1000;
  const h5Toast = Number((css.match(/#toast\s*\{[\s\S]*?transition:\s*transform\s+([\d.]+)s/) || [])[1] || 0) * 1000;
  ok(h5Warn > 0 && h5Toast > 0, `读得到 H5 过渡时长（warn ${h5Warn}ms / toast ${h5Toast}ms；读不到＝判据与 CSS 脱钩）`);
  ok(wms > 0 && wms <= h5Warn && tms > 0 && tms <= h5Toast,
    `画布进场时长不拖沓：提示条 ${wms}ms ≤ H5 ${h5Warn}ms、成就卡 ${tms}ms ≤ H5 ${h5Toast}ms`);
  ok(/globalThis\.__TM_WARN__\s*=\s*\(\)\s*=>\s*\(\{[^}]*anim:\s*_warnPill\.anim/.test(e)
    && /globalThis\.__TM_TOAST__\s*=\s*\(\)\s*=>\s*\(\{[^}]*anim:\s*_toast\.anim/.test(e),
    '两个探针都带 anim（冒烟靠它判「不是硬切」与「会落定」）');
  ok(/globalThis\.__TM_TOAST__\s*=\s*\(\)\s*=>\s*\(\{[^}]*place:\s*_toast\.place/.test(e),
    '成就卡探针带 place（否则冒烟「是不是浮层分支画的」永远读到 undefined——本轮真踩过）');
  ok(/_warnPill\s*=\s*\{\s*on:\s*true,\s*lines,\s*x,\s*y,\s*w:\s*bw,\s*h:\s*bh,\s*place:\s*slot,\s*anim:\s*ek\s*\}/.test(e)
    && /_toast\s*=\s*\{\s*on:\s*true,\s*lines:[^,]+,\s*x,\s*y:\s*y0,\s*w:\s*bw,\s*h:\s*bh,\s*anim:\s*ek\s*\}/.test(e),
    '探针的 x/y/w/h 仍是最终落点（位移只进 ctx.translate，不改几何字段）');
  const sm2 = readSrc('wechat/ci/smoke-game.js');
  ok(/提示条一帧硬切/.test(sm2) && /成就卡一帧硬切/.test(sm2)
    && /Date\.now = \(\) => realNowW\(\) \+ 600/.test(sm2) && /Date\.now = \(\) => realNowT\(\) \+ 600/.test(sm2),
    '冒烟对提示条与成就卡各断言「刚弹出那帧 anim<1 + 600ms 后落定到 1」');
  // 2026-12-15 13:0x：收起也补了 120ms 淡出（10:1x 只做进场）。钉：单一 _fadeOutDraw、两处都调、
  // 时长 120ms（短于进场 180/240，退场不抢戏）、探针带 out、冒烟断言「收起第一帧 out>0 且 +600ms 归 0」。
  ok((e.match(/function\s+_fadeOutDraw\s*\(/g) || []).length === 1,
    '收起淡出只有一份实现 _fadeOutDraw');
  ok(/const WARN_OUT_MS = 120, TOAST_OUT_MS = 120;/.test(e)
    && /_fadeOutDraw\(_warnOut, WARN_OUT_MS,/.test(wSeg) && /_fadeOutDraw\(_toastOut, TOAST_OUT_MS,/.test(tSeg),
    '提示条与成就卡收起都走 _fadeOutDraw，120ms 同档');
  ok(/ctx\.globalAlpha = alpha;/.test(e) && /if \(dy\) ctx\.translate\(0, dy\);/.test(e),
    '进场与淡出共用同一份画法（只由调用方给 alpha / dy，不复制第二份绘制）');
  ok(/out: _warnPill\.out/.test(e) && /out: _toast\.out/.test(e)
    && /提示条收起一帧硬切/.test(sm2) && /成就卡收起一帧硬切/.test(sm2)
    && /提示条淡出没有尽头/.test(sm2) && /成就卡淡出没有尽头/.test(sm2),
    '探针带 out，冒烟对两卡各断言「收起第一帧 out>0（on=false）+ 600ms 后归 0」');
}

// ── 榜页脚「落款」画布入口（2026-12-15 18:0x 加练 社交）──
// H5 榜面板在码上方有 `#myName` 输入框（v6 码的 name 段）；画布端此前没有入口 ⇒ 微信玩家的码
// 一律不带落款、朋友贴进来全叫「挑战·朋友」。钉：写口单源（main.js applyMyName，H5 输入框与
// `__tm.setMyName` 同读）、画布只弹键盘并转调、胶囊读 myName 且只在有码时画、冒烟真走一遍。
{
  const m = stripComments(readSrc('js/main.js'));
  const fn = (m.match(/function applyMyName\(raw\)[\s\S]*?\n  \}/) || [''])[0];
  ok(fn.length > 0 && /window\.Challenge\.nameOf\(raw\)/.test(fn) && /Meta\.setName\(clean\)/.test(fn)
    && /const run = myCodeRun\(\)/.test(fn) && /codeEl\.textContent = encodeChallenge\(run\)/.test(fn),
    '落款写口 applyMyName 一份：Challenge.nameOf 收字 / Meta.setName 入库 / myCodeRun 现取那局并重编屏上码');
  ok(/\$\('myName'\)\.addEventListener\('input',\s*\(e\)\s*=>\s*\{\s*applyMyName\(e\.target\.value\);/.test(m)
    && /setMyName:\s*\(v\)\s*=>\s*applyMyName\(v\)/.test(m) && /myName:\s*\(\)\s*=>\s*Meta\.name/.test(m),
    'H5 输入框与 __tm.setMyName 走同一个 applyMyName；__tm.myName 读 Meta.name');
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const pb = (e.match(/function paintBoardScreen\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  const hasAt = pb.indexOf('if (hasCode) {');
  const hasSeg = hasAt >= 0 ? pb.slice(hasAt, pb.indexOf('} else {', hasAt)) : '';
  ok(hasSeg.length > 0 && /id: 'boardName'/.test(hasSeg) && /nameEdit: 1/.test(hasSeg)
    && /tmN\.myName\(\)/.test(hasSeg) && /'落款：'/.test(hasSeg) && /'未填'/.test(hasSeg)
    && /fitEllipsis\(nameTxt, nMaxW/.test(hasSeg),
    '画布页脚：有码时画「落款：<名/未填>」胶囊（读 __tm.myName、超宽走 fitEllipsis）并登记 boardName 热区');
  ok(hasSeg.length > 0 && !/id: 'boardName'/.test(pb.slice(pb.indexOf('} else {', hasAt))),
    '无码时不画落款胶囊（与 H5 #myNameRow 只在 codeRun 时摆同一判据）');
  const kb = (e.match(/function openBoardName\(\)[\s\S]*?\n\}/) || [''])[0];
  ok(kb.length > 0 && /wx\.showKeyboard\(/.test(kb) && /maxLength: 8/.test(kb) && /defaultValue: cur/.test(kb)
    && /tm\.setMyName\(/.test(kb) && /if \(!_kbHooked\)/.test(kb) && /wx\.onKeyboardConfirm\(onDone\)/.test(kb),
    'openBoardName 弹 wx.showKeyboard（maxLength 8 + 带当前落款），回调只注册一次（连点不叠监听），字交 tm.setMyName');
  const flow = e.slice(e.indexOf('function paintBoardScreen'), e.indexOf('function routeGenericOverlay'));
  ok(kb.length > 0 && !/Challenge\.nameOf|Challenge\.encode|encodeChallenge/.test(kb)
    && !/Challenge\.nameOf|encodeChallenge/.test(flow),
    '画布端不另洗字/不另编一遍码（写口只在 main.js applyMyName）');
  ok(/if \(hb\.nameEdit\) \{ return openBoardName\(\); \}/.test(e),
    'routeGenericOverlay 接住 hb.nameEdit（点胶囊走 openBoardName）');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/function boardNameCheck\(\)/.test(sm) && /SHIELD\.__kbConfirm\(\{ value:/.test(sm)
    && /showKeyboard:\s*\(o\)\s*=>/.test(sm) && /const nameBad = boardNameCheck\(\);/.test(sm)
    && /!nameBad\.length/.test(sm),
    '冒烟新增 boardNameCheck（点胶囊→弹键盘→确认→码重编解回名字→胶囊改口）并进总判定');
  const shotMock = readSrc('tools/wxgame-shot/mock.js');
  ok(/showKeyboard:\s*function/.test(shotMock) && /onKeyboardConfirm:\s*function/.test(shotMock)
    && /onKeyboardComplete:\s*function/.test(shotMock),
    '量具 wx 替身补了键盘三个 API（API 差异审计不报「真机有、量具没有」）');
  ok(/id="myName"[^>]*maxlength="8"/.test(readSrc('index.html')),
    'H5 #myName 输入框仍在（同一份落款的另一条入口）');
}

// ── 榜页脚「贴朋友的码」画布入口（2026-12-16 12:0x 加练 社交）──
// H5 榜面板底部有 #pasteCode / #btnPasteCode；微信画布端此前没有入口 ⇒ 朋友在 APK/网页端
// 复制来的一串码在微信里无处可贴（社交闭环在微信端是单行道）。画布读系统剪贴板
// （wx.getClipboardData）交 `__tm.pasteCode`，与 H5 贴码同一入口；摘码走 View.extractRivalCode 同一份。
{
  const v = stripComments(readSrc('js/view.js'));
  const ex = (v.match(/function extractRivalCode\(raw\)[\s\S]*?\n  \}/) || [''])[0];
  ok(ex.length > 0 && /\[\?&\]rival=/.test(ex) && /decodeURIComponent/.test(ex) && /TM\\d\+\\\./.test(ex),
    'View.extractRivalCode：链接里取 ?rival=（解转义）/ 聊天里认 TM<n>. 码 / 裸码兜底');
  ok(/rivalFromSearch,\s*extractRivalCode,/.test(v), 'extractRivalCode 从 View 导出');
  const m2 = stripComments(readSrc('js/main.js'));
  const pc2 = (m2.match(/function pasteChallenge\(\)[\s\S]*?\n  \}/) || [''])[0];
  ok(/View\.extractRivalCode\(input\.value\)/.test(pc2), 'H5 贴码框先过 extractRivalCode（整条链接/聊天也能贴）');
  const e2 = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const pill2 = (e2.match(/function _drawBoardPill\(ctx, txt, x, y, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(pill2.length > 0 && /_roundRect\(ctx, x, y, w, h, 8\); ctx\.fill\(\)/.test(pill2)
    && /_roundRect\(ctx, x \+ 0\.5, y \+ 0\.5, w - 1, h - 1, 8\); ctx\.stroke\(\)/.test(pill2)
    && /ctx\.fillText\(txt, x \+ w \/ 2/.test(pill2),
    '_drawBoardPill 画金边圆角小按钮（底 + 描边 + 居中字）');
  const pb2 = (e2.match(/function paintBoardScreen\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok((pb2.match(/id: 'boardPaste', pasteCode: 1/g) || []).length === 2 && /_drawBoardPill\(ctx, '贴朋友的码'/.test(pb2),
    '有码态与无码态都摆「贴朋友的码」热区（pasteCode: 1，画与点同处一份）');
  const hasAt2 = pb2.indexOf('if (hasCode) {');
  const hasSeg2 = hasAt2 >= 0 ? pb2.slice(hasAt2, pb2.indexOf('} else {', hasAt2)) : '';
  const noSeg2 = hasAt2 >= 0 ? pb2.slice(pb2.indexOf('} else {', hasAt2)) : '';
  ok(hasSeg2.indexOf("id: 'boardPaste'") >= 0 && noSeg2.indexOf("id: 'boardPaste'") >= 0,
    '贴码不只在有码态出现（H5 贴码框不跟「我的码」绑在一起：第一局没打完也能贴朋友的码）');
  const fn2 = (e2.match(/function pasteBoardCode\(\)[\s\S]*?\n\}/) || [''])[0];
  ok(fn2.length > 0 && /wx\.getClipboardData\(/.test(fn2) && /tm\.pasteCode\(code\)/.test(fn2)
    && /extractRivalCode\(t\)/.test(fn2) && /剪贴板/.test(fn2) && /fail:\s*\(\)\s*=>\s*say/.test(fn2),
    'pasteBoardCode：读 wx.getClipboardData → 摘码 → 交 __tm.pasteCode；空/读不到/无 API 都说清下一步');
  ok(!/Challenge\.decode|Challenge\.adopt|decodeChallenge|Challenge\.encode/.test(fn2),
    '画布端不另解码/另进名录（判定句与进榜回执只在 main.js pasteChallenge 一份）');
  ok(/if \(hb\.pasteCode\) \{ return pasteBoardCode\(\); \}/.test(e2),
    'routeGenericOverlay 接住 hb.pasteCode（点热区走 pasteBoardCode）');
  const mock2 = readSrc('tools/wxgame-shot/mock.js');
  ok(/getClipboardData:\s*function/.test(mock2) && /handlers\.clip/.test(mock2),
    '量具 wx 替身补了 getClipboardData（与 setClipboardData 共 handlers.clip）');
  const sm3 = readSrc('wechat/ci/smoke-game.js');
  ok(/function boardPasteCheck\(\)/.test(sm3) && /getClipboardData:\s*\(o\)\s*=>/.test(sm3)
    && /const pasteBad = boardPasteCheck\(\);/.test(sm3) && /!pasteBad\.length/.test(sm3),
    '冒烟新增 boardPasteCheck（热区/读剪贴板/进榜/链接摘码/空剪贴板提示/无码态）并进总判定');
  const bpSeg = sm3.slice(sm3.indexOf('function boardPasteCheck'), sm3.indexOf('function boardPasteCheck') + 6000);
  ok(/__TM_WARN__\(\)/.test(bpSeg) && /tap\(4, 4\);/.test(bpSeg) && !/__TM_PAINT__\(\)/.test(bpSeg),
    '空剪贴板那条提示按画布提示条探针读，且走浮层真重画路径（不靠强制重画游戏帧）');
  // 浮层整屏不透明、提示条只在 paintGameFrame 里画 ⇒ 浮层里触发的 warn（榜行解读/贴码回执）以前在真机看不见
  const ow = (e2.match(/function paintWarnOverOverlay\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(ow.length > 0 && /_ov\('warnPill'\)/.test(ow) && /_drawWarnPill\(/.test(ow) && /place: 'overlay'/.test(ow),
    'paintWarnOverOverlay 读同一份 #warnPill、用同一份 _drawWarnPill 画在浮层上');
  const poIdx = e2.indexOf('function paintOverlays()');
  const poSeg = poIdx >= 0 ? e2.slice(poIdx, e2.indexOf('function paintAdMock', poIdx)) : '';
  ok(/paintWarnOverOverlay\(ctx, cw, chh\);/.test(poSeg)
    && poSeg.indexOf('_ovEnterBlend(ctx);') >= 0
    && poSeg.indexOf('paintWarnOverOverlay(ctx, cw, chh);') > poSeg.indexOf('_ovEnterBlend(ctx);'),
    'paintOverlays 末尾（进场叠化之后）补画浮层提示条，压在浮层之上');
}

// ---------- 画布浮层上的成就卡（2026-12-16 13:0x）----------
// 成就卡只在 paintGameFrame 里画，浮层整屏不透明 ⇒ 浮层里触发的 toast 在真机被盖住
// （与 12:0x 的 #warnPill 同族）。钉：行规格单源（toastRows，paintToast/paintToastOverOverlay 同读）。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/function toastRows\(\) \{[\s\S]*?\n\}/.test(e), 'toastRows() 单源：成就卡三行抽成一份（两个绘制口共用）');
  const pt0 = e.indexOf('function paintToast(ctx, w)');
  const pt1 = pt0 >= 0 ? e.indexOf('let _guideState', pt0) : -1;
  const ptSeg = pt0 >= 0 && pt1 > pt0 ? e.slice(pt0, pt1) : '';
  ok(pt0 >= 0 && pt1 > pt0, '找得到 paintToast 那一段（找不到＝判据本身失效，别当绿）');
  ok(/const rows = toastRows\(\);/.test(ptSeg) && !/rows\.push\(\{ t: title/.test(ptSeg),
    'paintToast 改读 toastRows()（不在 paintToast 里内联第二份行规格）');
  const to = (e.match(/function paintToastOverOverlay\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(to.length > 0 && /toastRows\(\)/.test(to) && /_drawToast\(/.test(to) && /place: 'overlay'/.test(to),
    'paintToastOverOverlay 读同一份 toast DOM、用同一份 _drawToast 画在浮层上');
  ok(/function toastCardBox\(ctx, rows, maxW\) \{[\s\S]*?\n\}/.test(e)
    && (e.match(/Math\.max\(150, Math\.ceil\(tw\) \+ TOAST_PADX \* 2 \+ TOAST_STARW\)/g) || []).length === 1
    && (e.match(/toastCardBox\(ctx, rows, maxW\);/g) || []).length === 2,
    '成就卡外框宽高单源（toastCardBox）：paintToast / paintToastOverOverlay 都读它，算式只剩一份');
  ok(/function paintToastOverOverlay\(ctx, w, h\) \{\s*_toast = \{ on: false,[^\n]*place: 'overlay' \};/.test(e)
    && /function paintWarnOverOverlay\(ctx, w, h\) \{\s*_warnPill = \{ on: false,[^\n]*\};/.test(e),
    '浮层两个绘制口入口先复位探针态（缺元素/装不下提前 return 不留上一帧 on:true）');
  ok(/_warnPill\.on && _warnPill\.place === 'overlay'/.test(to) && /_warnPill\.y \+ _warnPill\.h/.test(to),
    '浮层提示条在时成就卡排在它下面不竖叠（对齐 H5 #warnPill.show ~ #toast.show）');
  const poIdx = e.indexOf('function paintOverlays()');
  const poSeg = poIdx >= 0 ? e.slice(poIdx, e.indexOf('function paintAdMock', poIdx)) : '';
  ok(poSeg.indexOf('paintWarnOverOverlay(ctx, cw, chh);') >= 0
    && poSeg.indexOf('paintToastOverOverlay(ctx, cw, chh);') > poSeg.indexOf('paintWarnOverOverlay(ctx, cw, chh);'),
    'paintOverlays 末尾在浮层提示条之后补画浮层成就卡（压在浮层之上）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function toastOverlayCheck\(\)/.test(sm) && /const toastOvBad = toastOverlayCheck\(\);/.test(sm) && /!toastOvBad\.length/.test(sm),
    'smoke 新增 toastOverlayCheck（浮层成就卡 place=overlay / 三行 / 不出屏 / 不叠提示条 / 收起消失）并进汇总');
}

// 12-15 13:0x：主包 4MB 闸只剩 2.7KB 余量（12:0x 撞过一次红）——根因是只在仓库里跑的构建期
// 脚本 src/build.js（9.3KB）与 esbuild 临时入口 _entry-generated.js（0.7KB）被算进了上传根。
// 钉语义：构建期脚本不落在 wechat/wxgame/ 里 + 入口写在 tools/out/ + 主包余量真留出 ≥8KB。
{
  const fx = require('fs'), px = require('path');
  const ROOTx = px.join(__dirname, '..');
  const GAME = px.join(ROOTx, 'wechat', 'wxgame');
  ok(fx.existsSync(px.join(ROOTx, 'tools', 'wxgame-build.js')) && !fx.existsSync(px.join(GAME, 'src', 'build.js')),
    '小游戏构建脚本在 tools/wxgame-build.js，不在上传根 wechat/wxgame/ 里（构建期脚本不占主包 4MB 配额）');
  ok(!fx.existsSync(px.join(GAME, 'src', '_entry-generated.js')),
    'esbuild 入口不落在包内（写在 tools/out/，构建完不需要上传）');
  const shipSrc = readSrc('tools/wxgame-ship.js');
  ok(/tools\/wxgame-build\.js/.test(shipSrc) && !/wechat\/wxgame\/src\/build\.js/.test(shipSrc),
    'ship 的「打小游戏包」步骤指向新路径');
  ok(/if \(!up\.ok\) up = run\('上传（重试）'/.test(shipSrc) && /if \(!up\.ok\) \{\s*console\.error\('\\n\[ship\] 上传失败/.test(shipSrc)
    && /上传失败（两次都没成功）[\s\S]{0,120}process\.exit\(1\)/.test(shipSrc),
    'ship 上传两次都失败 ⇒ 立刻 exit 1（不跑预览码、不打印「完成」）');
  ok(!/由 src\/build\.js/.test(readSrc('tools/wxgame-ref-gen.js')),
    'assets-ref 清单头不再写旧路径（否则每次 build 都判「已更新」来回漂）');
  const bSrc = readSrc('tools/wxgame-build.js');
  ok(/tools',\s*'out',\s*'wxgame-entry\.tmp\.js'/.test(bSrc) && /_gen-ver\.js'\)/.test(bSrc),
    'build 的入口写 tools/out/、版本模块写回包内 src/_gen-ver.js（两处路径各 1 份）');
  let size = 0;
  (function walk(d) {
    for (const e of fx.readdirSync(d, { withFileTypes: true })) {
      const a = px.join(d, e.name);
      if (e.isDirectory()) { if (d === GAME && e.name === 'pkg') continue; walk(a); }
      else size += fx.statSync(a).size;
    }
  })(GAME);
  const margin = 4 * 1024 * 1024 - size;
  ok(margin >= 8 * 1024, `小游戏主包余量 ≥8KB（包 ${(size / 1024).toFixed(1)}KB，余量 ${(margin / 1024).toFixed(1)}KB）`);
  ok(/charset:\s*'utf8'/.test(bSrc),
    'esbuild 以 UTF-8 输出中文（默认 ascii 把汉字转 \\uXXXX，814KB 的包多出 188KB、余量顶红）');
  // 2026-12-15 20:2x：本轮画布回响自绘把主包又顶到 -4.5KB，余量靠两处紧凑化拿回来（合计 ~17KB）：
  // ① assets-ref.js 每行不再重复 `var __a = __mk();`（406 行省 8.9KB）② screen-bake.js 紧凑单行
  // （17 屏缩进省 8.0KB），两个写口都写同格式，否则下次 bake/build 又胖回去。
  const refOut = fx.readFileSync(px.join(GAME, 'assets-ref.js'), 'utf8');
  ok(/\n  var __a = __mk\(\);\n/.test(refOut) && !/var __a = __mk\(\); __a\.src/.test(refOut),
    'assets-ref.js 的 __mk() 提成函数内一行（每行重复一次白占 8.9KB 主包配额）');
  const bakeWriters = [readSrc('tools/wxgame-bake.js'), readSrc('tools/wxgame-autoplay.js')];
  ok(bakeWriters.every((s) => /JSON\.stringify\(bake\)/.test(s) && !/JSON\.stringify\(bake, null, 1\)/.test(s)),
    'screen-bake.js 两个写口（wxgame-bake / wxgame-autoplay）都写紧凑单行（缩进占 8.0KB 主包配额）');
  const bakeOut = fx.readFileSync(px.join(GAME, 'screen-bake.js'), 'utf8');
  ok(/\nmodule\.exports = \{[^\n]+\};\n?$/.test(bakeOut),
    'screen-bake.js 是单行紧凑 JSON（与写口同格式；运行时 require 只认 JSON 不看缩进）');
}

// 12-15 20:0x：章末回响（锁环三选一）——画布旧版落进 paintGenericOverlay：把 #echoRings 整格
// 拍平成一列文字（三张 <button> 卡连成 4 行）、又把容器里的三颗动态按钮画成三条整宽按钮压在
// 「继续上楼」上（320×568 实拍：候选环出现两次、第一条按钮盖住「继续上楼」）。现在照 H5 自绘：
// 三列并排候选卡 + 已装列表 + 来路 + 提示（`**强调**` 保住）+ 可关时才一颗「继续上楼」。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const pe = (e.match(/function paintEchoSelf\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(pe.length > 0 && /else if \(cur === 'echoOverlay'\) \{[\s\S]{0,200}paintEchoSelf\(ctx, w, h\)/.test(e),
    'paintOverlays 的 echoOverlay 分支走自绘 paintEchoSelf（不再落进通用浮层：拍平文字＋三条整宽按钮）');
  // 候选卡：从 #echoRings 的 innerHTML 拆（shim 的动态节点只带 class/dataset，没有文字）
  const pr = (e.match(/function parseEchoRings\(host\)[\s\S]*?\n\}/) || [''])[0];
  ok(pr.length > 0 && /split\(\/<button\/i\)/.test(pr) && /data-id="\(\[\^"\]\*\)"/.test(pr)
    && /er-emoji/.test(pr) && /er-name/.test(pr) && /er-desc/.test(pr),
    'parseEchoRings 从容器 innerHTML 拆 data-id / emoji / name / desc（不另拟一套文案）');
  // 三列横排：列宽按屏宽现算、x 依次右移、热区挂 ringId（不是 dyn 派发）
  ok(/const colW = n \? \(innerW - gap \* \(n - 1\)\) \/ n : 0/.test(pe) && /const x = innerX \+ i \* \(colW \+ gap\)/.test(pe)
    && /id: ECHO_RING_ID, ringId: r\.id/.test(pe) && /_echoFrame\.cards\.push/.test(pe),
    '候选环三列并排（列宽随屏宽现算、x 依次右移），每张卡登记 ringId 热区并进本帧探针');
  ok(!/dynRows|pickField|elemText\(_ov\('echoRings'\)/.test(pe),
    '回响屏不再把 echoRings 当一段文字拍平、也不走动态按钮横排（那是叠字来源）');
  // 可关才画「继续上楼」：可关读 H5 那同一份 hidden（main.js openEcho 写）
  ok(/const closable = !!\(closeEl && !closeEl\.hidden\)/.test(pe) && /if \(closable\) \{/.test(pe)
    && /id: 'echoClose'/.test(pe) && /'继续上楼'/.test(pe),
    '只有 closable（读 echoClose.hidden）时才画「继续上楼」并登记 echoClose 热区；待选屏没有假出口');
  // 奖励灰/金读 H5 写的 .muted 类；来路读 #echoFrom；已装读 #echoOwned（hidden 时不画）
  ok(/classList\.contains\('muted'\)/.test(pe) && /_ov\('echoFrom'\)/.test(pe)
    && /function parseEchoOwned\(host\)[\s\S]{0,200}host\.hidden/.test(e) && /eo-row/.test(e) && /eo-kicker/.test(e),
    '奖励金/灰读 .muted、来路读 #echoFrom、已装读 #echoOwned（hidden 时不画空框）——全读 main.js 写进 DOM 的那份');
  // 提示里的 `**强调**`（选了不能换）：renderRich 建成 <strong>，画布按字符偏移切回富文本段
  const rs = (e.match(/function echoRichSegs\(el\)[\s\S]*?\n\}/) || [''])[0];
  ok(rs.length > 0 && /'STRONG'/.test(rs) && /drawEchoRichLine\(ctx, hintSegs/.test(pe) && /!hintTrunc/.test(pe),
    '提示的 **强调**（「选了不能换」）按 <strong> 子节点分段画粗体（折行仍走唯一那份 wrapText，不另写折行）');
  // 点击路由：ringId → __tm.chooseRing（与 H5 点 .echo-ring 同一入口）
  ok(/if \(hb\.ringId\) \{\s*const tmR = [\s\S]{0,160}chooseRing\(hb\.ringId\)/.test(e),
    'routeGenericOverlay 接住 hb.ringId → __tm.chooseRing（同 H5 点 .echo-ring 那条路）');
  // 探针 + 冒烟进总判定（按本帧真画出去的版式判，不是按数据再排一遍）
  ok(/globalThis\.__TM_ECHO__ = \(\) =>/.test(e) && /_echoFrame\.close = \{/.test(pe)
    && /contentBottom: y, contentTop: panelTop \+ inTop/.test(pe),
    '__TM_ECHO__ 探针导出本帧版式（卡/关闭钮/面板/内容下沿），冒烟据此判');
  const sm = readSrc('wechat/ci/smoke-game.js');
  ok(/function echoCheck\(\)/.test(sm) && /三张候选环不在同一行/.test(sm) && /hbs\.length !== 3/.test(sm)
    && /待选时屏上出现了「继续上楼」/.test(sm) && /点了候选环没装上/.test(sm) && /点「继续上楼」回响屏没关/.test(sm)
    && /const echoBad = echoCheck\(\);/.test(sm) && /!echoBad\.length/.test(sm),
    '冒烟新增 echoCheck（三卡同行不重叠/无假出口/点卡装上关屏/已拿过只剩继续上楼）并进总判定');
  // 回响屏禁走烘焙通用版式：bake 记 forced:true 是空面板底图的由来，别改成假底图
  const css = readSrc('css/style.css');
  ok(/\.echo-rings \{ display: flex; gap: 9px; align-items: stretch; \}/.test(css)
    && /\.echo-ring:nth-child\(3\)/.test(css),
    'H5 结构仍是三列并排卡（.echo-rings flex 横排）——画布自绘照的这份结构');
}

// 12-15 20:0x：dom-shim 的 ClassList.toggle 少了第二个参数（DOM 规范：toggle(c, force) 按条件置位）。
// main.js 近 20 处 `toggle(cls, cond)`（提示条 .info / 🛡 .used / 回响奖励 .muted …）在旧实现里
// 每调一次翻一次面 ⇒ 画布读到的类状态是随调用次数翻的。
{
  const shimSrc = readSrc('wechat/wxgame/src/dom-shim.js');
  const tg = (shimSrc.match(/toggle\(c, force\) \{[\s\S]*?\n    \}/) || [''])[0];
  ok(tg.length > 0 && /force === undefined \? !this\.set\.has\(c\) : !!force/.test(tg) && /return on;/.test(tg),
    'dom-shim ClassList.toggle(c, force) 按第二个参数置位（无参才翻转），与 DOM 规范同口径');
  const m = stripComments(readSrc('js/main.js'));
  ok(/p\.classList\.toggle\('info', tone === 'info'\)/.test(m) && /classList\.toggle\('used', used\)/.test(m)
    && /classList\.toggle\('muted', m\.muted\)/.test(m),
    'main.js 确实用二参 toggle 置位（.info / .used / .muted 三处即画布会读的）——旧实现全是翻面');
  // 12-15 22:2x：模拟广告默认开后，结算屏 showEnd() 在 adOfferDouble 的 host.insertAdjacentElement 抛
  // TypeError（shim 没这条方法）⇒ endOverlay 拿不到 .show，微信端整块结算面板打不开（自测「结算屏可打开」FAIL）。
  // main.js 另有 3 处 insertAdjacentElement + 1 处 replaceWith（广告看完换「已入账」）——shim 必须补齐。
  const ElemSrc = (shimSrc.match(/class Elem \{[\s\S]*?\n  \}/) || [''])[0] || shimSrc;
  ok(/insertAdjacentElement\(pos, el\) \{/.test(ElemSrc) && /beforebegin/.test(ElemSrc)
    && /afterend/.test(ElemSrc) && /afterbegin/.test(ElemSrc),
    'dom-shim 的 Elem 实现 insertAdjacentElement（四个方位）——否则 adOfferDouble 抛错带崩结算屏');
  ok(/replaceWith\(\) \{/.test(ElemSrc) && /p\.children\.splice\.apply\(p\.children, \[i, 1\]\.concat\(nodes\)\)/.test(ElemSrc),
    'dom-shim 的 Elem 实现 replaceWith（广告看完把按钮换成「已入账」）');
}

// ── 改落款后结算屏那串码也跟着重编（2026-12-15 23:0x · 收 22:0x 低待办）──
// 结算屏「把这一局发给朋友」直读 `#endCode`，而落款是编码那一刻取的 `Meta.name`。
// 此前 `#endCode` 只在两个结算入口各编一次，`applyMyName` 只重编 `#myCode` ⇒
// 「结算 → 🏆 榜单改落款 → 关榜 → 发给朋友」发出去的还是旧名那一串。
// 钉语义：结算码唯一写口（快照副本 + encodeChallenge）/ 两个结算入口都走它 / 改落款照快照重编 /
// 占位符「——」不写成真码。
{
  const m = stripComments(readSrc('js/main.js'));
  const wf = (m.match(/function writeEndCode\(sum\)[\s\S]*?\n  \}/) || [''])[0];
  ok(wf.length > 0 && /lastEndSum = Object\.assign\(\{\}, sum\)/.test(wf)
    && /const codeEl = \$\('endCode'\)/.test(wf)
    && /codeEl\.textContent = encodeChallenge\(sum\)/.test(wf),
    '结算码唯一写口 writeEndCode：留成绩快照 lastEndSum（副本，不共享引用）+ 走 encodeChallenge');
  const direct = (m.match(/\$\('endCode'\)\.textContent\s*=/g) || []).length;
  ok(direct === 0 && (m.match(/writeEndCode\(sum\);/g) || []).length === 2,
    `胜局与败局两个结算入口都调 writeEndCode，不再有直接写 #endCode.textContent 的第二处（实为 ${direct} 处）`);
  const fn = (m.match(/function applyMyName\(raw\)[\s\S]*?\n  \}/) || [''])[0];
  ok(/const endEl = \$\('endCode'\)/.test(fn)
    && /if \(lastEndSum && endEl && \(endEl\.textContent \|\| ''\)\.indexOf\('——'\) !== 0\)/.test(fn)
    && /endEl\.textContent = encodeChallenge\(lastEndSum\)/.test(fn),
    'applyMyName 也重编 #endCode：要有快照（lastEndSum）且当前不是占位符「——」才写');
}

// ── 画布对白选项（低血急救，2026-12-16 01:0x 阻断级）──
// 12-15 22:12 起低血急救由精灵在对白里摆两颗选项（js/main.js renderLine 建 #dlgOpts 子按钮）。
// main.js 用 createElement + appendChild 建的是真子节点（shim 的 innerHTML 仍空串），
// 旧 paintGenericOverlay 只认 innerHTML 动态按钮 ⇒ 画布端两颗标签被拼成一句正文
// 「…回到 20 血不看了，接着走」、没有可点热区，点任意处反而走 advanceDialog 的默认 decline
// （还把 firstAidNo 置 1，这一局不再问）。钉四件事：容器不当正文 / 真子节点排按钮+热区 /
// 路由把 click 派发回那颗按钮 / visibility:hidden 的键不画。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/if \(it\.id === 'dlgOpts'\) continue;/.test(e),
    '#dlgOpts 不充当正文（旧版把两颗选项标签拼成一句「…血不看了，接着走」）');
  const po = (e.match(/const optBox = _ov\('dlgOpts'\)[\s\S]{0,300}/) || [''])[0];
  ok(/optBox\.children/.test(po) && /optBox\.hidden/.test(po) && /const optList = /.test(po),
    'paintGenericOverlay 排的是 #dlgOpts 的**真子节点**（optBox.children，不是 innerHTML 派生的 _dynChildren）');
  ok(/const optStackH = optList\.length/.test(e) && /optList\.length \? optTop - 14/.test(e),
    '面板高度与正文下界把 optList 算进去（组合多一颗按钮不会顶出面板/压正文）');
  ok(/id: 'dlgOpt:' \+ \(\(k\.dataset && k\.dataset\.choice\) \|\| ki\), dlgChild: k/.test(e)
    && /placeButtons\(optList, optTop, true\)/.test(e) && /b\.plain \? 'rgba\(232,196,106,0\.22\)'/.test(e),
    '每颗选项登记热区（id=dlgOpt:<dataset.choice>）并带着真按钮 dlgChild；plain 走灰边（复用 placeButtons 竖排）');
  ok(/if \(hb\.dlgChild\) \{[\s\S]{0,220}\.dispatch\('click'/.test(e),
    'routeGenericOverlay 接住 hb.dlgChild → 派发 click 回那颗真按钮（走它自己的 onPick，不是默认 decline）');
  ok(/if \(isAny && !optList\.length\) \{[\s\S]{0,160}点任意处继续/.test(e),
    '有选项时底部不写「点任意处继续」（点外面＝选 decline；H5 此时把 cue/跳过都清掉）');
  const btnFilter = (e.match(/if \(it\.k === 'btn'\) \{[\s\S]{0,260}/) || [''])[0];
  ok(/el\.style\.visibility === 'hidden'/.test(btnFilter),
    'visibility:hidden 的键不画（出选项时 dlgSkip 藏起、第一句 dlgPrev 藏起——与 H5 renderLine 同一份状态）');
  const shimSrc2 = readSrc('wechat/wxgame/src/dom-shim.js');
  ok(/this\._textSet = true;/.test(shimSrc2) && /tEl\._textSet \? '' : \(it\.t \|\| ''\)/.test(e),
    'H5 明确清空（如选项出现时 dlgCue 的 ▼）不再退回烘焙时的旧字（dom-shim 记 _textSet）');
  const sm2 = readSrc('wechat/ci/smoke-game.js');
  ok(/function dialogChoiceCheck\(done\)/.test(sm2) && /对白选项没有可点热区/.test(sm2)
    && /两个选项标签被拼成一段正文/.test(sm2) && /点了第一颗选项却没走它的回调/.test(sm2)
    && /出选项时还画着「跳过」按钮/.test(sm2) && /dialogChoiceCheck\(\(choiceBad\) =>/.test(sm2)
    && /!choiceBad\.length/.test(sm2),
    '冒烟新增 dialogChoiceCheck（真子节点摆屏 → 热区/不画隐藏键/标签不拼接/点第一颗走 onPick）并进总判定');
}

// ── 2026-12-16 03:0x 加练 社交：只能发码的宿主（APK / 本地 / 小游戏假宿主）上，
//    「复制码」与「复制挑战码」并排两颗做同一件事（都复制 #myCode）───────────────
// 病：H5 榜面板 `.code-acts` 一直摆着两颗按钮——能发链接时各做一件事（复制码 / 复制挑战链接），
// 只能发码时 `#btnCopyLink` 自己也变「复制挑战码」、点下去复制的还是 `#myCode` ⇒ 同一动作两颗按钮。
// 另外还没码时的提示硬编码「先打完一局才有挑战链接」，APK 上按钮已叫「复制挑战码」⇒ 同一屏两个名。
{
  ok(V.shareNoun('link') === '挑战链接' && V.shareNoun('code') === '挑战码',
    `发出去的东西叫什么跟宿主走（实测「${V.shareNoun('link')}」/「${V.shareNoun('code')}」）`);
  ok(V.copyLabel('link') === '复制' + V.shareNoun('link')
    && V.copyLabel('code') === '复制' + V.shareNoun('code'),
    '按钮字由 View.shareNoun 一处派生（按钮与占位提示共用同一个名词，不各写一份）');
  const baLink = V.boardActs('link'), baCode = V.boardActs('code');
  ok(baLink.code === true && baLink.link === true,
    '能发链接：两颗按钮各做一件事，都露脸');
  ok(baCode.code === false && baCode.link === true,
    '只能发码：藏掉「复制码」只留「复制挑战码」一颗（同一动作并排两颗只会让人犹豫点哪颗）');
  const ms = stripComments(mainSrc);
  ok(/copyCodeBtn\.hidden = !View\.boardActs\(shareMode\)\.code/.test(ms)
    && /const shareMode = View\.boardShareMode\(location\.href\)/.test(ms),
    'openBoard 一处判 shareMode、按 View.boardActs 置 #btnCopyCode.hidden（判据不在 main 另写一遍）');
  ok(/const noCodeMsg = `先打完一局才有\$\{View\.shareNoun\(shareMode\)\}`/.test(ms)
    && ms.indexOf("先打完一局才有挑战链接'") < 0 && ms.indexOf('先打完一局才有挑战链接"') < 0,
    '还没码的提示跟着宿主喊「挑战码 / 挑战链接」（APK 上按钮叫复制挑战码、提示不能还写链接）');
  ok(/if \(shareMode !== 'link'\) \{/.test(ms) && /const link = View\.rivalLink\(location\.href, raw\)/.test(ms),
    'copyLinkOf 收码/发链分叉也读同一个 shareMode（不再另调一次 shareBaseOk）');
  ok(cssSrc.indexOf('#btnCopyCode[hidden] { display: none; }') > 0,
    'CSS 显式写 #btnCopyCode[hidden]{display:none}（flex 列里 UA [hidden] 被盖掉过两次前科）');
  const uic = readSrc('tools/ui-check.html');
  ok(/out\.boardActs = visActs\.map/.test(uic) && /out\.boardActSpanW = /.test(uic)
    && /out\.boardCodeBtnHidden = /.test(uic),
    'ui-check 导出榜面板可见按钮清单/按钮宽/隐藏态（computedStyle 实测，不靠源码字面）');
}

// 战备罗盘的说法（2026-12-16 04:0x 加练·叙事 + 文案与代码行为一致）：
// 12-11 货单改造后锈塔 3 层、钟塔 7 层的秤也卖它，而三处台词还停在那之前：
// ① `blockLore`「主塔的商店里有件战备罗盘」把玩家指去三座矮塔之后（下一层就摆着）；
// ② `blockCompassText` 矮塔一律「这座塔里没有罗盘」；`blockSay` 的 HUD 提示也限定主塔；
// ③ `howtoText`「买下后撞怪前会先摆出三种打法」——战前面板 11-28 起正式流程不再弹（罗盘＝自动战备开关）。
{
  // ① 先把「矮塔里没有罗盘」钉死为假：至少一座矮塔的秤在卖 tactic（数据从地图与货单现算）
  const lowTactic = [];
  GD.towers.forEach((t) => {
    if (t.main) return;
    const hit = GD.stallFloors.some((fi) => GD.towerOf(fi) === t
      && (GD.stallGoods[GD.stallKeyOf(fi)] || []).indexOf('tactic') >= 0);
    if (hit) lowTactic.push(t.name);
  });
  ok(lowTactic.length >= 1,
    `矮塔的秤也卖战备罗盘（现售：${lowTactic.join('/') || '无'}）——不能按「是不是主塔」说有没有`);
  // ② blockCompassText 照货单现算（无 .main 分叉）
  const bct = /function blockCompassText\(floor\) \{([\s\S]*?)\n  \}/.exec(stripComments(mainSrc));
  ok(!!bct && !/\.main\b/.test(bct[1]) && /stallFloorInTower\(floor, 'tactic'\)/.test(bct[1]),
    'blockCompassText 照货单现算罗盘在哪（不再以「主塔才有罗盘」分叉）');
  // ③ HUD 格挡那句同一个判据：有卖罗盘的秤就提，不再限定主塔
  ok(/const stall = !brief && tb\s*\n\s*\?/.test(stripComments(mainSrc)),
    'HUD「还剩几次格挡」也按 tb（本塔有没有卖罗盘的秤）提罗盘，不再限定主塔');
  // ④ blockLore（精灵捡书那句，读执行结果不是注释）：不指主塔、说清是「自动挑最省血」
  const sbS = { window: {} };
  require('vm').runInNewContext(readSrc('js/story.js'), sbS);
  const ST = sbS.window.STORY || {};
  const bl = JSON.stringify(ST.blockLore || '');
  ok(bl.indexOf('战备罗盘') >= 0 && bl.indexOf('主塔') < 0 && bl.indexOf('自动替你格挡') < 0
    && bl.indexOf('自动替你挑最省血的打法') >= 0,
    '盾谱小传里的罗盘：不指主塔、说清「自动替你挑最省血的打法」（与开关提示同口径）');
  // ⑤ 价目跟着 D.shop 走（同一个数别抄两份）
  const pm = /（(\d+) 金）/.exec(bl);
  const tacticItem = GD.shop.filter((x) => x.id === 'tactic')[0];
  ok(!!pm && !!tacticItem && Number(pm[1]) === tacticItem.price,
    `盾谱小传里的罗盘价目跟着 D.shop 走（文案 ${pm ? pm[1] : '?'} / 标价 ${tacticItem ? tacticItem.price : '?'}）`);
  // ⑥ 玩法卡正文（执行结果）：罗盘＝自动战备开关＋自动挑最省血＋关掉就白打，不许再描述不弹的面板
  const howto = GD.howtoText({ block: 0.55, block2: 0.42, spread: 0.85 });
  ok(howto.indexOf('摆出三种打法') < 0 && howto.indexOf('自动战备') >= 0 && howto.indexOf('关掉就白打') >= 0,
    '玩法卡里的罗盘说清「自动战备开关＋自动挑最省血＋关掉就白打」（不再描述一个不弹的战前面板）');
  // ⑦ 重看簿的兜底样例（`s` 取不到时的死路径）：不许写死层号/价目（会随货单与地图过期）
  const bvR = /const BOOK_VARS = \{([\s\S]*?)\};/.exec(mainSrc);
  let bvObj = null;
  if (bvR) { try { bvObj = new Function('return {' + bvR[1] + '};')(); } catch (e) {} }
  ok(!!bvObj && typeof bvObj.compass === 'string' && !/第\s*\d+\s*层/.test(bvObj.compass)
    && bvObj.compass.indexOf('战备罗盘') >= 0 && bvObj.compass.indexOf('自动挑最省血') >= 0,
    'BOOK_VARS.compass 兜底样例不写死层号/价目，且与现算句同口径（战备罗盘＋自动挑最省血）');
}

// ---------- 战斗面板「首遇规则行」被裁 + hidden 块残字（2026-12-16 06:0x 加练 美术 焦点B）----------
// 首遇那一战 View.foeName 把规则塞进 bsName 同一个块（`<em class="bs-why">精灵：…</em>`），
// 烘焙 rect 只按单行量（308×16），paintBakedGeneric 按矩形裁 ⇒ 第二行只剩半截或整行消失
// （390 实拍「依然很高」不见、320 连第一行都断在「每一点」）。改法：battleNamePlan 重排
// 名字行 → 规则折行 → 盾账/提示按溢出让位，让不下先收最底提示行，再压行高。
// 顺带抓到同族真 bug：paintBakedGeneric 画 textIds 时没看 el.hidden ⇒ 上一场的盾账字残留会画进下一场。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/const BS_PANEL_BOTTOM = 535;/.test(e), '面板下沿常量 BS_PANEL_BOTTOM=535（烘焙底图量得，不是拍的）');
  const i0 = e.indexOf('function battleNamePlan');
  const i1 = i0 >= 0 ? e.indexOf('globalThis.__TM_BS_NAME__', i0) : -1;
  const seg = i0 >= 0 && i1 > i0 ? e.slice(i0, i1) : '';
  ok(i0 >= 0 && i1 > i0, '找得到 battleNamePlan 那一段（找不到＝判据本身失效，别当绿）');
  ok(seg.indexOf('class="bs-why"') >= 0 && /wrapText\(ctx, why, nm\.w/.test(seg),
    '只认 View 写的那枚 .bs-why，规则段交给单源 wrapText 折行（不自己数宽度）');
  ok(/if \(!mW\) return null;/.test(seg), '没有规则行的普通战斗返回 null（不走重排）');
  ok(/if \(!e \|\| e\.hidden\) continue;/.test(seg) && /elemText\(e, ''\)/.test(seg),
    'hidden 或空字的块不进「让位名单」（上一场残留的 hidden 盾账不算这一场有盾）');
  ok(/BS_PANEL_BOTTOM \* \(b\.ky \|\| 1\)/.test(seg), '面板下沿按当前屏系数换算（320×568 不能用 390 的 535）');
  ok(/dropHint/.test(seg) && /tryPlan\(/.test(seg),
    '让位按整档试（先全让，让不下再收最底提示行，最后压行高）');
  // paintBakedGeneric 那三处接线
  const pg = e.indexOf('function paintBakedGeneric');
  const pgSeg = pg >= 0 ? e.slice(pg, pg + 4200) : '';
  ok(/id === 'battleScene' \? battleNamePlan\(ctx, b\) : null/.test(pgSeg)
    && /_bsNameInfo = bsPlan/.test(pgSeg),
    'paintBakedGeneric 只为 battleScene 产计划并记进 __TM_BS_NAME__');
  ok(/if \(elR && elR\.hidden\) continue;/.test(pgSeg),
    'paintBakedGeneric 跳过 hidden 的块（H5 的 [hidden] 由 UA 隐藏；画布先前照画上一场残字）');
  ok(/bsPlan && bsPlan\.dropHint && r\.id === 'bsHint'\) continue/.test(pgSeg),
    '让不下时真的不画提示行（与 plan.dropHint 同判据）');
  ok(/r\.id === 'bsName'[\s\S]{0,700}bsPlan\.nameFs[\s\S]{0,300}bsPlan\.whyFs[\s\S]{0,300}bsPlan\.lines/.test(pgSeg),
    'bsName 自绘：名字行 → 规则行（逐行按 plan.lines）');
  ok(/const ry = r\.y \+ dy;/.test(pgSeg) && /ctx\.rect\(r\.x - 2, ry - 2 - sy/.test(pgSeg),
    '后续块的让位同时作用于可见性判定/裁剪/绘制三处（只挪画不改裁＝字被裁掉一半）');
  ok(/globalThis\.__TM_BS_PLAN__ = \(\) => \{ const b = bakeOf\('battleScene'\)/.test(e),
    '探针 __TM_BS_PLAN__ 读 bakeOf(battleScene)（rects 在 screen-bake，不在 screens.js）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function bsNameLayoutCheck/.test(sm) && /bsNameCheck\(/.test(sm) && /__TM_BS_PLAN__/.test(sm),
    'smoke 有首遇规则段（两档屏都跑）；读的是同一份计划，不靠源码字面');
  ok(/screen-bake\.js/.test(sm) && /plan\.shift/.test(sm),
    'smoke 从 screen-bake 读同一份 baked rects 核对几何（不是另抄一份坐标）');
  ok(/tryPlan\(9, 1, 8, true, 8\)/.test(seg) && /const py = wf \? linesFor\(whyFs\) : lines;/.test(seg)
    && /const linesFor = \(wf\)/.test(seg) && /nameFs: NF, whyFs \}/.test(seg),
    '最矮屏（320×480）第 6 档：名 9 / 规则 8px（按新字号重折行，不沿用 9px 的行）/ 行高 8 + 收提示行——只在前面五档让不开时才走');
}

// ---------- 画布战备罗盘开关（2026-12-16 07:0x 加练 游戏性 · 收中待办「画布无战备罗盘开关」）----------
// H5 的 #autoPrep 是舞台右上那颗开关（买了 relic_tactic 才出现；开着＝撞怪自动挑打法，关掉＝白打）。
// 画布端此前 autoPrep 零命中 ⇒ 微信里花 16 金买了罗盘零可见变化、也关不掉（买完那句
// 「右侧开关已开着」在画布上是假话）。这里钉：读 H5 DOM 一家 / 点它走 H5 同一个 click /
// 进每帧合成 / 位置在顶栏右下空区 / 探针与 smoke 段在册。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const idx = stripComments(readSrc('index.html'));
  const nmH5 = /id="autoPrepName">([^<]+)</.exec(idx);
  ok(!!nmH5 && /id="autoPrepState">[^<]+</.test(idx),
    'H5 顶栏确有 #autoPrep 那套文案（判据的来处）');
  const i0 = e.indexOf('const AN_PW = 112');
  const i1 = i0 >= 0 ? e.indexOf('let _boardRect', i0) : -1;
  const seg = i0 >= 0 && i1 > i0 ? e.slice(i0, i1) : '';
  ok(i0 >= 0 && i1 > i0, '找得到 paintAutoPrep / apTap 那一段（找不到＝判据本身失效，别当绿）');
  ok(/const AN_PW = 112, AN_PH = 27, AN_Y = 108, AN_RIGHT = 12/.test(seg),
    '胶囊落在顶栏右下空区（钥匙行右边；固定 390 设计纵坐标，与 HUD 高 147 同基准）');
  ok(/box\.hidden !== false/.test(seg) && /contains\('on'\)/.test(seg),
    '显隐与开关态只读 H5 #autoPrep（syncAutoPrep 唯一写口），不在这边再判一次 relic_tactic');
  ok(/textOf\('autoPrepState'\)/.test(seg) && /textOf\('autoPrepName'\)/.test(seg),
    '状态字/名字读 H5 的 #autoPrepState / #autoPrepName（不在画布另写一份措辞）');
  const fb = /textOf\('autoPrepName'\)[\s\S]{0,80}\|\|\s*'([^']+)'/.exec(seg);
  ok(!!fb && !!nmH5 && fb[1] === nmH5[1],
    '名字兜底字与 H5 #autoPrepName 静态文案一致（shim 不解析 HTML 初始字，才留这一处兜底）');
  ok(/btn = _ov\('autoPrepBtn'\)[\s\S]{0,60}btn\.click\(\)/.test(seg),
    '点一下派发 H5 #autoPrepBtn 的 click（toggle/音效/震动/顶栏提示条全走 main.js 那一条）');
  ok(/globalThis\.__TM_AUTOPREP__ = /.test(e) && /globalThis\.__TM_APPTAP__ = /.test(e),
    '探针 __TM_AUTOPREP__ / __TM_APPTAP__ 在册（量具与 smoke 读同一份）');
  const fr = e.indexOf('function paintGameFrame');
  const frameSeg = fr >= 0 ? e.slice(fr, fr + 1800) : '';
  ok(/paintHud\(realCtx, w, h\)[\s\S]{0,120}paintAutoPrep\(realCtx, w\)/.test(frameSeg),
    '每帧合成里真的调了 paintAutoPrep（画了不合成＝还是看不见）');
  const te0 = e.indexOf('wx.onTouchEnd');
  const te = te0 >= 0 ? e.slice(te0, te0 + 5200) : '';
  ok(te.indexOf('apTap(x, y)') >= 0 && te.indexOf('apTap(x, y)') < te.indexOf('pipTap(x, y)'),
    'touchEnd 路由在 pipTap 之前认开关（同一处 !anyOverlayShown 守卫）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function autoPrepCheck/.test(sm) && /autoPrepCheck\(\)/.test(sm) && /__TM_AUTOPREP__/.test(sm),
    'smoke 有战备罗盘段（390/320 两档都跑）：状态字上屏 / 点一下真翻转 / 回执上屏 / 连点归位');
}

// ---------- 画布顶栏「试」「⚙」可点 + 测试版跳层自绘 + 矮屏设置两列（2026-12-16 08:0x）----------
// 背景：07:0x 变体 1 诊断实测——烘焙进 hudStrip 的两颗图标没有热区（点了没反应，局内打不开设置）；
// 「测试版 · 跳层」此前走通用浮层：devBody 拍平成数字墙、46 层被 dynButtons 截到 24 个。
// 修法：hudStrip 补 btnDev/btnCfg rect（也进烘焙 rectIds）→ 触摸路由按热区派发 H5 同名按钮 click；
// devOverlay 改成自绘（parseDevGroups 只读 H5 写下的 innerHTML，点一层调 __tm.devJump → main.js devJumpTo 单一份）。
// 顺带抓到并修：paintCfgSelf 在矮屏（320×568）上 16 行按最低 30 行高排不下，行盖过「关闭」热区 ⇒
// 点「关闭」实际命中「重看序章」；改成一列放不下就两列（标签/值上下两行），行高按可用高度现推。
{
  const m0 = stripComments(readSrc('js/main.js'));
  ok(/function devJumpTo\(fi\) \{/.test(m0), 'main.js 抽出 devJumpTo（跳层的唯一实现）');
  ok(/devJump: \(fi\) => devJumpTo\(Number\(fi\)\)/.test(m0), '__tm.devJump 委托 devJumpTo（画布不另写跳层逻辑）');
  const devL = /el\.devBody\.addEventListener\('click',[\s\S]{0,220}devJumpTo\(Number\(b\.getAttribute\('data-f'\)\)\)/.exec(m0);
  ok(!!devL && !/Engine\.devJump\(/.test(devL[0]),
    'H5 的 .dev-floor 监听也走 devJumpTo（同一份实现，不再内联 Engine.devJump）');

  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/devOverlay/.test(/const OVERLAY_IDS = \[([\s\S]*?)\];/.exec(e)?.[1] || ''),
    '画布 OVERLAY_IDS 含 devOverlay（currentOverlay/anyOverlayShown 才认得它）');
  ok(/else if \(cur === 'devOverlay'\) paintDevSelf\(ctx, w, h\);/.test(e), 'paintOverlays 的 devOverlay 走自绘 paintDevSelf（不进通用浮层）');
  ok(/function hudTopHits\(\)/.test(e) && /for \(const id of \['btnCfg', 'btnDev'\]\)/.test(e)
    && /x: r\.x - 3, y: r\.y - 12, w: r\.w \+ 6, h: r\.h \+ 24/.test(e),
    '顶栏两颗图标热区来自 hudStrip 的 btnCfg/btnDev 且向外扩（照 H5 .icon-btn::after 撑法）');
  ok(/function hudTopTap\(x, y\) \{[\s\S]{0,260}const btn = _ov\(hb\.id\);[\s\S]{0,80}btn\.click\(\)/.test(e),
    '点顶栏派发 H5 同名按钮 click（openCfg/openDev 仍只有 main.js 那一条）');
  ok(/globalThis\.__TM_HUDTOP__ = /.test(e) && /globalThis\.__TM_HUDTAP__ = /.test(e),
    '探针 __TM_HUDTOP__ / __TM_HUDTAP__ 在册');
  const te0 = e.indexOf('wx.onTouchEnd');
  const te = te0 >= 0 ? e.slice(te0, te0 + 6800) : '';
  ok(/if \(!anyOverlayShown\(\) && hudTopTap\(x, y\)\)/.test(te)
    && te.indexOf('hudTopTap(x, y)') >= 0 && te.indexOf('hudTopTap(x, y)') < te.indexOf('apTap(x, y)'),
    'touchEnd 路由：浮层全关时先认顶栏（在战备罗盘 apTap 之前），浮层开着时不抢点击');
  ok(/function parseDevGroups\(\)/.test(e) && /dev-tower-name/.test(e) && /dev-floor/.test(e),
    '跳层屏数据只读 H5 写下的 devBody innerHTML（parseDevGroups 不另排一份地图）');
  ok(/if \(hb\.devFi != null\) \{[\s\S]{0,300}tmD\.devJump\(hb\.devFi\)/.test(e),
    '自绘楼层热区（hb.devFi）转调 __tm.devJump（与 H5 点 .dev-floor 同一份实现）');
  ok(/globalThis\.__TM_DEV__ = /.test(e), '探针 __TM_DEV__ 在册');
  // 设置屏（paintCfgSelf）：矮屏两列自适应 + 关闭固定在底部
  const pc0 = e.indexOf('function paintCfgSelf');
  const pc1 = pc0 >= 0 ? e.indexOf('function _elClickable', pc0) : -1;
  const pc = pc0 >= 0 && pc1 > pc0 ? e.slice(pc0, pc1) : '';
  ok(pc0 >= 0 && pc1 > pc0, '找得到 paintCfgSelf 那一段（找不到＝判据本身失效，别当绿）');
  ok(!/Math\.max\(30, Math\.min\(46, Math\.floor\(avail/.test(pc),
    '设置行高不再写死下限 30（矮屏排不下的根因）');
  ok(/let cols = 1, perCol = n, rowH = Math\.min\(46, Math\.floor\(avail \/ n\) - 6\);/.test(pc)
    && /if \(rowH < 24\) \{[\s\S]{0,120}cols = 2;[\s\S]{0,80}perCol = Math\.ceil\(n \/ cols\);/.test(pc)
    && /rowH = Math\.max\(24, rowH\);/.test(pc),
    'paintCfgSelf 一列排不下（行高 < 24）就改两列，行高从可用高度现推且不低于 24');
  ok(/_ovHitboxes\.push\(\{ id: r\.id, x, y, w: colW, h: rowH \}\);/.test(pc),
    '行热区按实际列位置/列宽登记（两列时不能还用整行宽 pad/bw）');
  ok(/const cy = h - 62;/.test(pc) && pc.indexOf('const cy = h - 62;') > pc.indexOf('list.forEach'),
    '「关闭」固定在底部、且在所有行之后画（行高由可用高度扣掉 bottom ⇒ 不会盖到关闭）');
  ok(/const vlines = wrapText\(ctx, val, maxW, 2\);/.test(pc) && !/fillText\(fit\(val, colW - 18\)/.test(pc),
    '两列设置长值单行放不下就折两行（wrapText 两行封顶），不再 fit 截断吃掉后半句');
  ok(/globalThis\.__TM_CFG__ = /.test(e) && /const CFG = globalThis\.__TM_CFG__;/.test(stripComments(readSrc('wechat/ci/smoke-game.js')))
    && /两列设置长值被截断/.test(stripComments(readSrc('wechat/ci/smoke-game.js'))),
    '探针 __TM_CFG__ 在册，smoke 真点「快速模式」行断言长值两行不截断');
  // 烘焙表：hudStrip 两颗图标 rect 与 H5 同源；烘焙脚本 rectIds 也带上（重烘不丢）
  const sb = readSrc('wechat/wxgame/screen-bake.js');
  ok(/"id":"btnDev","x":309,"y":14,"w":26,"h":24/.test(sb) && /"id":"btnCfg","x":339,"y":14,"w":28,"h":24/.test(sb),
    'screen-bake.hudStrip 已登记 btnDev / btnCfg 的 rect');
  const idx = readSrc('index.html');
  ok(/id="btnDev"/.test(idx) && /id="btnCfg"/.test(idx), 'H5 顶栏确有 #btnDev / #btnCfg（判据的来处）');
  ok(/rectIds: \[[^\]]*'btnDev', 'btnCfg'[^\]]*\]/.test(readSrc('tools/wxgame-bake.js')),
    'wxgame-bake 的 hudStrip rectIds 含 btnDev/btnCfg（重烘时不丢两颗图标；后面追加 floorDots 不算丢）');
  // smoke：段在册 + 布局断言在册
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function hudTopCheck\(\)/.test(sm) && /const hudBad = hudTopCheck\(\);/.test(sm) && /__TM_HUDTOP__/.test(sm),
    'smoke 有顶栏图标段（390×844 与 320×568 两档都跑）并已接进汇总');
  ok(/设置行盖到「关闭」上/.test(sm) && /「关闭」中心落在/.test(sm) && /两行设置热区重叠/.test(sm),
    'smoke 钉住「设置行在屏内 / 不重叠 / 不盖关闭 / 关闭中心不被别的热区挡住」');
}

// ---------- 画布顶栏 🏆 塔友榜（2026-12-17 00:0x 加练 社交）----------
// 背景：H5 顶栏 #btnBoard（🏆）第 2 局起常驻（refreshStartBadges 按 !isFirstRun 显隐，局中可随时开榜
// 收码/复制码）；画布 hudStrip 底图是**首局状态**拍的（#btnBoard 被藏），且 hudTopHits 只认 btnDev/btnCfg
// ⇒ 微信端第 2 局起顶栏既没有 🏆 也没有热区，局中开不了榜。修法：按同一份 Meta.memory.runs 判据
// 现画 🏆（样式照 H5 .icon-btn）+ 同一份 hudBoardRect 出热区（外扩同 .icon-btn::after），命中派发
// #btnBoard click（openBoard 仍只有 main.js 那一条）。这里钉：判据同源 / 几何单源不压「试」/
// 底图不重烘（hide 防叠）/ smoke 两态 + 真点开榜。
{
  const m0 = stripComments(readSrc('js/main.js'));
  ok(/const metaOn = !isFirstRun\(\);/.test(m0) && /\['btnBoard', 'btnBoard2', 'btnHelp'\]/.test(m0),
    'H5 顶栏 #btnBoard 确实按 !isFirstRun 显隐（画布判据的参照）');
  const idx = readSrc('index.html');
  ok(/<button class="icon-btn" id="btnBoard" title="塔友榜">🏆<\/button>/.test(idx),
    'H5 顶栏 #btnBoard 原位在（判据来处）');
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/function hudMetaOn\(\) \{[\s\S]{0,260}memory[\s\S]{0,80}runs[\s\S]{0,80}\|\| 0/.test(e),
    'hudMetaOn 读同一份 Meta.memory.runs（同 main.js isFirstRun，不另判一局）');
  const hbr0 = e.indexOf('function hudBoardRect()');
  const hbr = hbr0 >= 0 ? e.slice(hbr0, hbr0 + 700) : '';
  ok(hbr0 >= 0 && /if \(!hudMetaOn\(\)\) return null;/.test(hbr)
    && /const dev = rects\.find\(\(it\) => it && it\.id === 'btnDev'\)/.test(hbr)
    && /const w = Math\.round\(32 \* u\);/.test(hbr)
    && /x: Math\.round\(\(dev\.x - 4 \* u - w\) \* 10\) \/ 10/.test(hbr),
    'hudBoardRect 几何单源：第 2 局起才给、尺寸 32×24 设计px、排在「试」左 gap 4 且随 kx 缩');
  ok(/const br = hudBoardRect\(\);[\s\S]{0,700}ctx\.fillText\('🏆', br\.x \+ br\.w \/ 2, br\.y \+ br\.h \/ 2 \+ 0\.5\)/.test(e),
    'paintHud 用同一份 hudBoardRect 现画 🏆（底图没有它）');
  ok(/const brd = hudBoardRect\(\);[\s\S]{0,300}const hx = brd\.x - 3;[\s\S]{0,160}out\.push\(\{ id: 'btnBoard', x: hx, y: brd\.y - 12, w: hw, h: brd\.h \+ 24 \}\)/.test(e),
    'hudTopHits 给 🏆 发同一份几何的热区（外扩照 .icon-btn::after ±3/±12，右缘收到「试」左缘不叠）');
  ok(/hide: \[[^\]]*'btnBoard'[^\]]*\]/.test(stripComments(readSrc('tools/wxgame-bake.js'))),
    'wxgame-bake 的 hudStrip hide 含 btnBoard（重烘不会把 🏆 烤进底图叠两颗）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/首局（未结算过）就给了顶栏 🏆 热区/.test(sm) && /第 2 局起顶栏没有 🏆 塔友榜热区/.test(sm)
    && /点顶栏 🏆 打不开塔友榜/.test(sm) && /从顶栏开的榜点「关闭」关不掉/.test(sm)
    && /顶栏 🏆 压到「试」的热区/.test(sm),
    'smoke hudTopCheck 两态钉住：首局无热区 / 第 2 局起不压「试」不越沿 / 点开榜 / 关得掉');
}

// ---------- 画布浮层进场叠化（2026-12-16 11:0x 加练 美术 焦点C · 动效与转场）----------
// H5 每个 `.overlay.show` 都是 `animation: fadeIn 0.18s ease-out`（css 738 行），画布此前各浮层一帧硬切。
// 画布没有 CSS 透明度动画：切屏第一帧把主画布整幅存离屏快照（旧屏），180ms 内每帧把新屏画完再把快照
// 按 (1-k)² 叠回去（ease-out 淡入同档）。这里钉：时长/方向/快照早于新屏/叠化在整屏末尾/失败退回硬切/
// 同一屏不重播/收起即清态/探针与 smoke 段在册。
{
  const css = stripComments(readSrc('css/style.css'));
  ok(/\.overlay\.show \{ display: flex; animation: fadeIn 0\.18s ease-out; \}/.test(css),
    'H5 浮层进场是 0.18s ease-out fadeIn（画布对齐的参照）');
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/const OV_ENTER_MS = 180;/.test(e), '画布叠化时长 OV_ENTER_MS = 180ms（与 H5 0.18s 同档）');
  const po0 = e.indexOf('function paintOverlays()');
  const po1 = po0 >= 0 ? e.indexOf('function paintVowFallback', po0) : -1;
  const po = po0 >= 0 && po1 > po0 ? e.slice(po0, po1) : '';
  ok(po0 >= 0 && po1 > po0, '找得到 paintOverlays 那一段（找不到＝判据本身失效，别当绿）');
  const iEarly = po.indexOf("if (!cur || cur === 'startOverlay') { _ovEnterSkip(cur); paintTitle(); return; }");
  const iBeg = po.indexOf('_ovEnterBegin(cur);');
  const iTower = po.indexOf("if (cur === 'towerOverlay')");
  const iAd = po.indexOf('paintAdMock(ctx, cw, chh);');
  const iBlend = po.indexOf('_ovEnterBlend(ctx);');
  ok(iEarly >= 0 && iEarly < iBeg, '回标题/首屏分支清掉进场态（不然再次进同一屏不淡入）');
  ok(iBeg > 0 && iTower > iBeg, '切屏快照在画新屏之前（_ovEnterBegin 先于任何浮层分支）');
  ok(iAd > 0 && iBlend > iAd, '旧屏叠化在整屏画完之后（含广告演示层之上）');
  ok(/_ovSnapCtx\.drawImage\(canvas, 0, 0\);/.test(e), '快照来源是主画布整幅（不是另画一份旧屏）');
  ok(/if \(!_ovSnapCv\) _ovSnapCv = wx\.createCanvas\(\);/.test(e), '快照画布是离屏 wx.createCanvas（懒建、复用）');
  ok(/ctx\.globalAlpha = \(1 - k\) \* \(1 - k\);/.test(e), '旧屏权重 (1-k)²（新屏 ease-out 淡入方向，与 H5 fadeIn 同向）');
  ok(/catch \(e\) \{ _ovEnter\.at = 0; \}/.test(e) && /if \(!_ovSnapCtx\) return;/.test(e),
    '快照/叠化失败或上下文拿不到退回硬切（不能因为过渡把浮层画不出来）');
  ok(/finally \{ ctx\.restore\(\); \}/.test(e), '叠化用 save/restore 收尾（不把单位矩阵/globalAlpha 留给下一帧）');
  ok(/if \(!_ovEnter\.at \|\| !_ovSnapCv\) return;/.test(e) && /if \(k >= 1\) \{ _ovEnter\.at = 0; return; \}/.test(e),
    '落定（k>=1）即停叠，不长期压旧屏');
  ok(/if \(_ovEnter\.cur === cur\) return;/.test(e), '同一屏重画不重播进场（只在切屏时起表）');
  ok(/if \(!cur \|\| cur === 'startOverlay'\) _ovEnterSkip\(cur\);/.test(e),
    '渲染循环里浮层收起/回标题即清进场态（关掉重开同一屏也重新淡入）');
  ok(/globalThis\.__TM_OVENTER__ = /.test(e), '探针 __TM_OVENTER__ 在册（smoke 读同一份）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function ovEnterCheck\(\)/.test(sm) && /const ovBad = ovEnterCheck\(\);/.test(sm) && /!ovBad\.length/.test(sm) && /__TM_OVENTER__/.test(sm),
    'smoke 有浮层进场段（390/320 两档都跑）并已接进汇总/退出码');
  ok(/浮层切屏第一帧就是硬切/.test(sm) && /进场 600ms 后还在叠旧屏/.test(sm) && /同一屏重画又触发进场/.test(sm),
    'smoke 钉住：首帧 old≈1（非硬切）/ 半程 0<old<0.5 / 600ms 落定 / 同屏不重播 / 换屏重淡入');
}

// ---------- 画布顶栏「层名 vs 进度轨」（2026-12-16 20:0x 加练 美术 焦点B · 界面可读性）----------
// 现象：烘焙底图把进度轨按「第 1 层 · 门厅」80px 预留宽拍成静态图 ⇒ 4 字层名（钥房·再）或 320 档时
// 12px 层名压到第一颗点上（实拍重叠 4–6px）；H5 是 flex：层名 12px 整串不缩、轨道 flex:1 挤短。
// 改法：floorDots 不烘进底图（bake hide + rectIds）；hudFloorPlan 单源排版；paintHud 照 H5 规则现画。
{
  const css = stripComments(readSrc('css/style.css'));
  ok(/\.floor-row \{[^}]*gap: var\(--sp-2\)/.test(css) && /--sp-2: 8px/.test(css),
    'H5 .floor-row gap 8px（轨起点 = 层名右缘 + 8 的参照）');
  ok(/\.floor-dots \{[^}]*gap: 3px/.test(css) && /\.floor-dots i \{[^}]*height: 3px/.test(css)
    && /\.floor-dots i:nth-child\(3n\) \{ height: 5px/.test(css),
    'H5 进度轨 gap 3px / 段高 3px / 每第 3 段 5px');
  ok(/\.floor-dots i\.done \{ background: var\(--gold2\); opacity: 0\.72; \}/.test(css)
    && /--gold2: #b98f35/.test(css) && /\.floor-dots i\.now \{[^}]*background: var\(--gold\);/.test(css)
    && /--gold: #e8c46a/.test(css) && /--line-regular: rgba\(255, 255, 255, 0\.11\)/.test(css),
    'H5 进度轨三态色值（done gold2 .72 / now gold / 未到 line-regular .11）是画布常量的来处');

  const bk = stripComments(readSrc('tools/wxgame-bake.js'));
  ok(/hide: \[[^\]]*'floorDots'\]/.test(bk) && /rectIds: \[[^\]]*'floorDots'\]/.test(bk),
    'wxgame-bake 的 hudStrip 把 floorDots 隐掉（不烘进底图）且按 rect 记坐标');
  const sb = readSrc('wechat/wxgame/screen-bake.js');
  ok(/"id":"floorDots","x":111,"y":45,"w":256,"h":5/.test(sb),
    'screen-bake.hudStrip 已登记 floorDots rect（烘焙产物实测）');
  ok(/"id":"floorName","x":23,"y":39/.test(sb), 'floorName rect 仍在（层名仍锚在左侧）');

  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const p0 = e.indexOf('function hudFloorPlan');
  const p1 = p0 >= 0 ? e.indexOf('function paintHud(', p0) : -1;
  const plan = p0 >= 0 && p1 > p0 ? e.slice(p0, p1) : '';
  ok(p0 >= 0 && p1 > p0, '找得到 hudFloorPlan 那一段（找不到＝判据自身失效，别当绿）');
  ok(/out\.gap = 8 \* \(kx \|\| 1\);/.test(plan) && /out\.right = fn\.x \+ lw;/.test(plan)
    && /out\.dotsX = out\.right \+ out\.gap;/.test(plan)
    && /out\.dotsRight = fd \? fd\.x \+ fd\.w : out\.dotsX;/.test(plan),
    '轨起点=层名实测右缘+gap、终点=floorDots rect 右缘（对齐 H5 flex 的余量语义）');
  ok(/const tw = \(D2 && D2\.towerOf\) \? D2\.towerOf\(st\.floor\) : null;/.test(plan)
    && /const n = \(tw && tw\.floors\) \? tw\.floors\.length : 0;/.test(plan)
    && /const now = \(tw && tw\.floors\) \? st\.floor - tw\.floors\[0\] : -1;/.test(plan),
    '段数/当前段从 Engine 状态 + D.towerOf 现算（与 main.js buildFloorDots/渲染同式）');
  ok(/const gapD = 3;/.test(plan) && /const segW = \(out\.dotsRight - out\.dotsX - gapD \* \(n - 1\)\) \/ n;/.test(plan),
    '段宽 = 可用宽扣 gap 后均分（H5 flex:1）');

  const h0 = e.indexOf('function paintHud(');
  const h1 = h0 >= 0 ? e.indexOf('function paintPips', h0) : -1;
  const hud = h0 >= 0 && h1 > h0 ? e.slice(h0, h1) : '';
  ok(h0 >= 0 && h1 > h0, '找得到 paintHud 那一段');
  ok(!/pickNote|fitEllipsis/.test(hud) && !/fillText\([^)]*\.slice\(/.test(hud),
    'paintHud 的层名不缩字号不截字（H5 层名也 12px 整串；让位的是轨道）');
  ok(/ctx\.fillText\(pl\.text, fn\.x, mid\(fn\)\);/.test(hud), '层名按 plan 原样整串 fillText');
  ok(/const hh = \(i === pl\.now \|\| \(i \+ 1\) % 3 === 0\) \? 5 : 3;/.test(hud)
    && /_roundRect\(ctx, x, cy - hh \/ 2, pl\.segW, hh, 2\);/.test(hud)
    && /ctx\.fillStyle = '#e8c46a';[\s\S]{0,140}ctx\.shadowColor = 'rgba\(232,196,106,0\.8\)';/.test(hud)
    && /ctx\.fillStyle = 'rgba\(185,143,53,0\.72\)';/.test(hud)
    && /ctx\.fillStyle = 'rgba\(255,255,255,0\.11\)';/.test(hud),
    '现画轨道三态色/段高（now 金+光晕、已走 gold2 .72、未到白 .11、每第 3 段 5px）与 H5 一致');
  ok(/_hudName = hudFloorPlan\(/.test(hud) && /globalThis\.__TM_HUDNAME__ = /.test(e),
    '画与探针共用同一份 hudFloorPlan（探针 __TM_HUDNAME__ 在册）');
  const iPlan = hud.indexOf('_hudName = hudFloorPlan(');
  const iEarly = hud.indexOf('if (!im || !im.width)');
  ok(iPlan >= 0 && iEarly > iPlan, 'plan 在缺图早退之前算（无烘焙图也有探针读数）');

  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function hudNameCheck\(\)/.test(sm) && /const hudNBad = hudNameCheck\(\);/.test(sm) && /!hudNBad\.length/.test(sm),
    'smoke 有顶栏层名/进度轨段（390/320 两档都跑）并接进汇总/退出码');
  ok(/层名压到进度轨/.test(sm) && /进度轨段数不对/.test(sm) && /进度轨当前段不对/.test(sm)
    && /顶栏层名不是全串/.test(sm) && /进度轨越出屏/.test(sm),
    'smoke 钉住：层名全串 / 右缘不压轨起点 / 段数 / 当前段 / 轨不出屏');
}

// ── 画布塔友榜页脚提示句（2026-12-16 21:0x 加练 社交）──
// H5 #boardHint 一直在贴码框下（默认「把这串码发给朋友…」，收码后 main.js refreshBoardHint 写判定句
// 「他比你高 N 层…去追」/「把这串码发给他，让他追。」/「已更新…」/ 名录满让位）。画布
// paintBoardScreen 此前从没读过它（grep boardHint 零命中）⇒ 微信端收码后只看得到顶部提示条
// 一句「XX 进榜了」，判定句与下一步永不显示。钉：读 DOM 同一份 / 只吃余量（不挤掉行、不压带）
// / 画出来的是读来的原句 / 探针在册 / smoke 真画到画布上。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const pb = (e.match(/function paintBoardScreen\(ctx, w, h\)[\s\S]*?\n\}/) || [''])[0];
  ok(/const hintTxt = String\(textOf\('boardHint'\) \|\| ''\)\.trim\(\);/.test(pb),
    '画布榜页脚读 H5 同一份 #boardHint（措辞不在画布写第二份）');
  ok(/const hintLines = \(hintTxt && maxHintLines > 0\) \? wrapText\(ctx, hintTxt, bw - 28, maxHintLines\) : \[\];/.test(pb),
    '提示句走共用 wrapText 折行（maxHintLines 由余量算）');
  ok(/const hintBudget = Math\.max\(0, Math\.min\(bandSpaceBase - bandKeep, baseAvail - accBase\)\);/.test(pb)
    && /const bandKeep = bandSpaceBase >= 80 \? 80 : 0;/.test(pb)
    && /const footH = baseFoot \+ hintH;/.test(pb)
    && /const availH = bottom - footH - y - selfH;/.test(pb),
    '提示句只吃余量：不挤出任何一行（hintBudget ≤ baseAvail - accBase）、不把好友榜带压到 80 以下');
  ok(/ctx\.fillStyle = '#9aa5b8';/.test(pb) && /ctx\.fillText\(ln, bx \+ 14, hy\); hy \+= 16;/.test(pb)
    && /_boardHint = \{ lines: hintLines\.slice\(\), y: bottom - footH, h: hintH \};/.test(pb),
    '提示句以 --muted #9aa5b8 11px 画出（与 H5 .code-hint 同档），记进探针同份行');
  ok(/__TM_BOARD_HINT__ = \(\) => \(\{ lines: _boardHint\.lines\.slice\(\), y: _boardHint\.y, h: _boardHint\.h \}\)/.test(e),
    '探针 __TM_BOARD_HINT__ 在册（行/落点）');
  const sm2 = stripComments(readSrc('wechat/ci/smoke-game.js'));
  const seg = sm2.slice(sm2.indexOf('function boardPasteCheck'), sm2.indexOf('function boardPasteCheck') + 6500);
  ok(/__TM_BOARD_HINT__/.test(seg) && /榜页脚提示句压到码区/.test(seg) && /收码后画布榜页脚没画出判定句/.test(seg)
    && /收码后的判定句没画上画布榜/.test(seg),
    'smoke 钉住：默认提示句画上画布且不压码区 + 收码后判定句必须真画出来（行里名字不能冒充）');
}

// ── 画布立誓页滚动 + 余额/说明（2026-12-16 22:0x 加练 游戏性 焦点B）──
// H5 `.vow-stage` 有 92dvh 上限 + 内滚；画布版立誓页此前没有滚动 ⇒ 320×568 上内容 ~757px，
// 后两张助力（贪婪 40✦/无名 48✦）与「换一座塔」整块在屏外（热区 y=630/708 超过 h=568）：
// 既选不到那两条、也换不了塔。余额 #vowEmber 与说明 #vowEmberNote 同样没读（只看得到卡的价，
// 看不到手里还有几枚；「✦ 是塔的记忆」整句缺席）。钉：H5 的滚动口径 / 画布滚动上下界与拖动 /
// 拖过松手不算点 / 静态字从 screens.js 取 / 余额与说明上屏 / 探针在册 / smoke 两档真滚。
{
  const css = stripComments(readSrc('css/style.css'));
  ok(/\.vow-stage, \.altar-panel, \.gate-panel, \.echo-panel \{[^}]*max-height:\s*92dvh;[^}]*overflow-y:\s*auto/.test(css),
    'H5 立誓页内容区可滚（max-height:92dvh; overflow-y:auto）——画布不滚＝两端行为分叉');

  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const v0 = e.indexOf('function paintVowScreen(');
  const v1 = v0 >= 0 ? e.indexOf('let _ovHitboxes = [];', v0) : -1;
  const vow = v0 >= 0 && v1 > v0 ? e.slice(v0, v1) : '';
  ok(v0 >= 0 && v1 > v0, '找得到 paintVowScreen 那一段（找不到＝判据自身失效）');
  ok(/const maxSy = Math\.max\(0, _vowContentH - h \+ 24\);/.test(vow)
    && /if \(_vowScrollY > maxSy\) _vowScrollY = maxSy;/.test(vow)
    && /const sy = _vowScrollY;/.test(vow)
    && /let y = Math\.max\(52, h \* 0\.075\) - sy;/.test(vow)
    && /_vowContentH = cy \+ 30 \+ sy;/.test(vow),
    '滚动有上下界且随内容高现算（上限 contentH-h+24、内容高=末项底+30+当前滚动量、首项按 sy 偏移）');
  ok(/const emberTxt = String\(textOf\('vowEmber'\) \|\| ''\)\.trim\(\);/.test(vow)
    && /ctx\.fillText\(emberTxt, x0 \+ cardW - 2, y\);/.test(vow)
    && /ctx\.fillStyle = '#e8c46a';/.test(vow),
    '余额 ✦ 读 H5 #vowEmber（不另写一份数）并以金色画在右上');
  ok(/const noteEl = _ov\('vowEmberNote'\);/.test(vow)
    && /noteEl && noteEl\.hidden !== true/.test(vow)
    && /screenEntryText\('vowOverlay', 'vowEmberNote'\)/.test(vow),
    '说明句受 #vowEmberNote.hidden 管（全解锁自动收掉）；静态字从 screens.js 取（shim DOM 无静态字）');
  ok(/function screenEntryText\(overlayId, id\) \{[\s\S]{0,180}SCREENS\[overlayId\]/.test(e),
    'screenEntryText 从生成的 screens.js 取静态字（同一份 index.html 抽取）');
  ok(/globalThis\.__TM_VOW_SCROLL__ = \(\) => \(\{ sy: _vowScrollY, contentH: _vowContentH, h: shim\.gameScreen\(\)\.h, drag: !!_vowDrag \}\)/.test(e),
    '探针 __TM_VOW_SCROLL__ 在册（smoke 读同一份）');

  const m0 = e.indexOf('wx.onTouchMove(');
  const m1 = e.indexOf('wx.onTouchEnd(', m0);
  const tm = m0 >= 0 && m1 > m0 ? e.slice(m0, m1) : '';
  ok(m0 >= 0 && m1 > m0, '找得到 wx.onTouchMove 那一段');
  ok(/currentOverlay\(\) === 'vowOverlay' && _vowContentH > shim\.gameScreen\(\)\.h \+ 8/.test(tm)
    && /_vowScrollY = Math\.max\(0, Math\.min\(_vowContentH - shim\.gameScreen\(\)\.h \+ 24, _vowScrollY \+ dy\)\);/.test(tm),
    '立誓页纵向拖动只在内容超屏时接（放得下不拦手势），范围夹在 [0, contentH-h+24]');
  ok(/_vowDrag = \{ y, moved: false \}/.test(tm) && /Math\.abs\(dy\) > 2/.test(tm)
    && /_vowDrag\.moved = true;/.test(tm) && /paintOverlays\(\);/.test(tm),
    '拖动位移 >2px 才记 moved 并重画（触控抖动仍算点）');
  const te0 = e.indexOf('wx.onTouchEnd(');
  const te = te0 >= 0 ? e.slice(te0, te0 + 5200) : '';
  const gI = te.indexOf('if (vowDragMoved) return;');
  const rI = te.indexOf('if (routeOverlayTap(x, y)) return;');
  ok(/const vowDragMoved = !!\(_vowDrag && _vowDrag\.moved\);/.test(te) && /_vowDrag = null;/.test(te)
    && gI >= 0 && rI > gI,
    '拖过的手势松手不算点：vowDragMoved 在 routeOverlayTap 之前拦掉（不误点卡片开局）');
  ok(/_vowScrollY = 0; _vowDrag = null;/.test(e), '每次进立誓页滚动归零（从塔卡点进来不会停在上一轮回滚位置）');

  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function vowScrollCheck\(\)/.test(sm) && /const vowScrollBad = vowScrollCheck\(\);/.test(sm)
    && /!vowScrollBad\.length/.test(sm) && /__TM_VOW_SCROLL__/.test(sm),
    'smoke 有立誓页滚动段（390/320 两档都跑）并接进汇总/退出码');
  ok(/上推没滚起来/.test(sm) && /滚到底「换一座塔」仍在屏外/.test(sm) && /拖完松手被当成点/.test(sm)
    && /拖完松手把局开起来了/.test(sm) && /下拖拉不回顶部/.test(sm) && /说明句没画上屏/.test(sm)
    && /余额 ✦ 数量没画上屏/.test(sm) && /一屏放得下却滚了/.test(sm),
    'smoke 钉住：超屏上推能滚到底且末项进屏 / 拖过松手不算点（界面与 Engine 状态双判）/ 下拉回顶 / 一屏放得下不滚 / 余额与说明上屏');
  ok(/反复上推仍滚不到底/.test(sm) && /let S1 = globalThis\.__TM_VOW_SCROLL__\(\);/.test(sm)
    && /let S2 = globalThis\.__TM_VOW_SCROLL__\(\);/.test(sm) && /\{ S1 = nx; break; \}/.test(sm)
    && /\{ S2 = nx; break; \}/.test(sm),
    '最矮屏（320×480）一屏手势行程走不满：上推/下拖各反复滑到顶底（最多 5 次）并断言真到了（滚不动时不允许假绿）');
}

// ---------- 画布标题屏入场错峰（2026-12-16 23:0x · 加练 美术 焦点C · 动效与转场）----------
{
  const css = stripComments(readSrc('css/style.css'));
  ok(/\.ts-photo img \{[^}]*animation: tsPhotoIn 1\.4s ease-out both;/.test(css)
    && /@keyframes tsPhotoIn \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/.test(css),
    'H5 标题底图 1.4s 只淡入（不缩放）；画布底图 alpha 同档的参照');
  ok(/@keyframes tsRise \{ from \{ opacity: 0; transform: translate3d\(0, 13px, 0\); \} to \{ opacity: 1; transform: none; \} \}/.test(css)
    && /\.ts-anim \{ animation: tsRise 0\.62s cubic-bezier\(0\.2, 0\.7, 0\.2, 1\) both; \}/.test(css),
    'H5 各件上浮 13px / 0.62s / cubic-bezier(.2,.7,.2,1)');
  ok(/\.ts-sigil \{ animation-delay: 0\.1s; \}/.test(css) && /\.ts-logo \{ animation-delay: 0\.18s; \}/.test(css)
    && /\.ts-rule \{ animation-delay: 0\.3s; \}/.test(css) && /\.ts-panel \.desc \{ animation-delay: 0\.38s; \}/.test(css)
    && /#btnNew, #btnContinue \{ animation-delay: 0\.46s; \}/.test(css)
    && /#newRunRow \{ animation: tsRise 0\.62s 0\.52s cubic-bezier\(0\.2, 0\.7, 0\.2, 1\) both; \}/.test(css)
    && /\.ts-utils \{ animation: tsFade 0\.7s 0\.74s ease-out both; \}/.test(css)
    && /\.ts-meta \{ animation: tsFade 0\.8s 0\.8s ease-out both; \}/.test(css)
    && /\.ts-chrome \{[^}]*animation: tsFade 0\.8s 0\.1s ease-out both;/.test(css),
    'H5 错峰表（徽 0.1 / 标 0.18 / 线 0.3 / 副标 0.38 / 主按钮 0.46 / 新局 0.52 / 工具 0.74 / 履历 0.8 / 齿轮 0.1）是画布常量的来处');

  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/const TITLE_PHOTO_MS = 1400;/.test(e) && /const TITLE_IN_MS = 620, TITLE_RISE = 13, TITLE_TOTAL_MS = 1600;/.test(e),
    '画布常量对齐 H5：底图 1400ms / 上浮 620ms·13px / 全程 1600ms');
  ok(/const TITLE_DELAY = \{ gear: 100, sigil: 100, logo: 180, rule: 300, desc: 380, main: 460, newRun: 520, utils: 740, meta: 800 \};/.test(e)
    && /const TITLE_FADE_MS = \{ gear: 800, utils: 700, meta: 800 \};/.test(e),
    '画布延迟表与 H5 逐项一致（齿轮/工具行/履历只淡入，其余上浮）');
  const p0 = e.indexOf('function titlePlan(');
  const p1 = p0 >= 0 ? e.indexOf('function paintTitle()', p0) : -1;
  const plan = p0 >= 0 && p1 > p0 ? e.slice(p0, p1) : '';
  ok(p0 >= 0 && p1 > p0, '找得到 titlePlan 那一段（找不到＝判据本身失效，别当绿）');
  ok(/dy: Math\.round\(\(1 - p\) \* TITLE_RISE \* 10\) \/ 10/.test(plan) && /const p = _cbz\(k, 0\.2, 0\.7, 0\.2, 1\);/.test(plan),
    '上浮位移按 (1-p)*13 现算、ease 用同一 cubic-bezier(.2,.7,.2,1)');
  ok(/photo: _cbz\(Math\.max\(0, Math\.min\(1, t \/ TITLE_PHOTO_MS\)\), 0, 0, 0\.58, 1\)/.test(plan)
    && /const fade = \(d, dur\) => \(\{ a: _cbz\(Math\.max\(0, Math\.min\(1, \(t - d\) \/ dur\)\), 0, 0, 0\.58, 1\), dy: 0 \}\)/.test(plan),
    '底图与只淡入件用 ease-out(0,0,.58,1)，dy=0（位移只给 tsRise 件）');
  ok(/done: t >= TITLE_TOTAL_MS/.test(plan), '落定判据按全程 1600ms');
  ok(/function _cbz\(k, x1, y1, x2, y2\)/.test(e) && /if \(kk <= 0\) return 0;/.test(e) && /if \(kk >= 1\) return 1;/.test(e),
    'cubic-bezier 求解器夹在 [0,1] 端点（k=0/1 精确）');
  const t0 = e.indexOf('function paintTitle() {');
  const t1 = t0 >= 0 ? e.indexOf('globalThis.__TM_TITLE__', t0) : -1;
  const pt = t0 >= 0 && t1 > t0 ? e.slice(t0, t1) : '';
  ok(t0 >= 0 && t1 > t0, '找得到 paintTitle 整段');
  ok(/const tPlan = titlePlan\(fxLow \? TITLE_TOTAL_MS : Date\.now\(\) - _titleIn\.at\);/.test(pt) && /if \(tPlan\.done\) _titleIn\.active = false;/.test(pt),
    '绘制读同一份 titlePlan（不另写一套时序），落定即停逐帧重画');
  ok(/const TE = tPlan\.els;/.test(pt)
    && /ctx\.globalAlpha = TE\.sigil\.a; ctx\.translate\(0, TE\.sigil\.dy\);/.test(pt)
    && /ctx\.globalAlpha = TE\.logo\.a; ctx\.translate\(0, TE\.logo\.dy\);/.test(pt)
    && /ctx\.globalAlpha = TE\.rule\.a; ctx\.translate\(0, TE\.rule\.dy\);/.test(pt)
    && /ctx\.globalAlpha = TE\.desc\.a; ctx\.translate\(0, TE\.desc\.dy\);/.test(pt)
    && /ctx\.globalAlpha = TE\.main\.a; ctx\.translate\(0, TE\.main\.dy\);/.test(pt)
    && /ctx\.globalAlpha = TE\.newRun\.a; ctx\.translate\(0, TE\.newRun\.dy\);/.test(pt)
    && /ctx\.globalAlpha = TE\.utils\.a;/.test(pt) && /ctx\.globalAlpha = TE\.gear\.a;/.test(pt) && /ctx\.globalAlpha = TE\.meta\.a;/.test(pt),
    '八个错峰件各自 save/alpha/translate（齿轮/工具行/履历只 alpha，无位移）');
  ok(/ctx\.globalAlpha = TE\.desc\.a; ctx\.translate\(0, TE\.desc\.dy\);\n  ctx\.fillStyle = 'rgba\(214,219,230,0\.7\)';\n  ctx\.font = '12px sans-serif';\n  ctx\.textAlign = 'center';/.test(pt),
    '副标在自己的 save 块里显式设 textAlign=center（外层 restore 不再兜着它；实拍首跑就被画成左对齐溢出右缘）');
  ok(/ctx\.fillStyle = '#04060a';\n  ctx\.fillRect\(0, 0, w, h\);/.test(pt), '底图淡入期间垫 H5 封面底色 #04060a（不是主画布清屏的 #07090f）');
  ok(/html\.fx-low \.overlay\.title-screen\.show,[\s\S]{0,220}html\.fx-low \.ts-photo img \{ animation: none !important; \}/.test(css)
    && /function _titleFxLow\(\)/.test(e) && /!!\(st && st\.fx === 'low'\)/.test(e)
    && /if \(!fxLow\) _titleEnterStart\(\);/.test(pt) && /const tPlan = titlePlan\(fxLow \? TITLE_TOTAL_MS : Date\.now\(\) - _titleIn\.at\);/.test(pt),
    'H5 减弱特效档（html.fx-low）整页 animation:none ⇒ 画布同口径直接落定、不起表');
  ok(/ctx\.globalAlpha = tPlan\.photo;/.test(pt), '底图按 tPlan.photo 淡入（figure 未到前仍是夜色兜底）');
  ok(/ctx\.globalAlpha = TE\.utils\.a;[\s\S]{0,600}_titleHitboxes\.push\(\{ id: 'btnBoard2'/.test(pt)
    && /ctx\.restore\(\);\n  _titleHitboxes\.push\(\{ id: primaryId/.test(pt),
    '热区在 restore 之后按最终落点登记（动画中也能点，不受 alpha/translate 影响）');
  ok(/globalThis\.__TM_TITLE__ = \(\) => \{/.test(e) && /return \{ on: _titleIn\.active, t, photo: p\.photo, els: p\.els, done: p\.done \};/.test(e)
    && /globalThis\.__TM_TITLE_PLAN__ = \(ms\) => titlePlan\(ms\);/.test(e)
    && /globalThis\.__TM_TITLE_RESTART__ = \(\) => \{ _titleEnterEnd\(\); paintTitle\(\); \};/.test(e),
    '探针 __TM_TITLE__ / __TM_TITLE_PLAN__ / __TM_TITLE_RESTART__ 在册（smoke 读同一份；on 只在落定重画后转 false）');
  ok(/n % 30 === 0 \|\| _titleIn\.active/.test(e), '渲染循环在入场期间逐帧画标题（别被 30 分频压成幻灯片）');
  ok(/function paintGameFrame\(\) \{[\s\S]{0,120}_titleEnterEnd\(\);/.test(e), '开局后清标题入场态（回标题重新错峰）');
  ok(/if \(!cur \|\| cur === 'startOverlay'\) \{ _ovEnterSkip\(cur\); paintTitle\(\); return; \}\n  _titleEnterEnd\(\);/.test(e),
    '进任何浮层即清标题入场态');
  ok(/function paintVowSelfPick\(\) \{\n  _titleEnterEnd\(\);/.test(e),
    '自绘选卡兜底分支也清标题入场态（唯一不经 paintOverlays/paintGameFrame 的绘制入口）');

  const shot = stripComments(readSrc('tools/wxgame-shot.js'));
  ok(/__TM_TITLE__ && window\.__TM_TITLE__\(\)\.on/.test(shot), 'wxgame-shot 标题档等入场落定再拍（不把半透明帧当基线）');

  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function titleEnterCheck\(\)/.test(sm) && /const titleBad = titleEnterCheck\(\);/.test(sm)
    && /!titleBad\.length/.test(sm) && /__TM_TITLE_PLAN__/.test(sm),
    'smoke 有标题入场段（390/320 两档都跑）并接进汇总/退出码');
  ok(/标题入场起点不对/.test(sm) && /标题入场 1600ms 后未落定/.test(sm) && /标题件提前出现/.test(sm)
    && /底图淡入 1\.4s 不对/.test(sm) && /实画起点 photo 应透明/.test(sm) && /实画 1700ms 后仍在入场/.test(sm)
    && /动画起点热区不在/.test(sm) && /减弱特效档标题仍在播入场/.test(sm),
    'smoke 钉住：t=0 全透明 dy=13 / 半程错峰（徽已定、标浮入、后件未现）/ 1600ms 全定 / 实画 0→半程→停表 / 起点热区已在 / 减弱特效档静态落定');

  // ---------- 画布标题余烬粒子层（2026-12-17 03:0x 加练 美术 焦点D）----------
  const eh0 = e.indexOf('const TITLE_EMB_TINTS');
  const eh1 = eh0 >= 0 ? e.indexOf('function paintTitle()', eh0) : -1;
  const emb = eh0 >= 0 && eh1 > eh0 ? e.slice(eh0, eh1) : '';
  ok(eh0 >= 0 && eh1 > eh0, '找得到标题余烬那一段（找不到＝判据本身失效，别当绿）');
  ok(/const TITLE_EMB_TINTS = \['#ffc37a', '#ff9a4a', '#ff6a26'\];/.test(emb)
    && /const TITLE_EMB_MIN = 7, TITLE_EMB_MAX = 22;/.test(emb)
    && /Math\.round\(\(w \* h\) \/ 24000\)/.test(emb),
    '余烬参数对齐 H5 js/title.js：三色温 / 7–22 粒 / 每 24000px² 一粒');
  ok(/Math\.pow\(Math\.random\(\), 0\.62\)/.test(emb) && /0\.12 \+ 0\.88 \*/.test(emb)
    && /vy: -\(4 \+ Math\.random\(\) \* 9\)/.test(emb) && /7 \+ Math\.random\(\) \* 8/.test(emb),
    '余烬生成口径同 title.js（初始偏下 / 上飘 4–13px/s / 寿命 7–15s）');
  ok(/Math\.min\(1, p\.life \* 1\.2\)/.test(emb) && /1 - p\.life \/ p\.max/.test(emb)
    && /0\.72 \+ 0\.28 \* Math\.sin\(p\.ph \+ p\.life \* 3\.1\)/.test(emb)
    && /0\.42 \+ 0\.58 \* Math\.min\(1, p\.y \/ Math\.max\(1, h\)\)/.test(emb)
    && /p\.r \* 8\.5/.test(emb) && /p\.r \* 0\.6/.test(emb),
    '余烬绘制口径同 title.js（淡入淡出/闪烁/高度渐显/晕光 8.5r + 实核 0.6r）');
  ok(/globalCompositeOperation = 'lighter'/.test(emb) && /p\.y < -24 \|\| p\.life > p\.max/.test(emb)
    && /Math\.min\(0\.05, Math\.max\(0, \(now - _titleEmb\.last\) \/ 1000\)\)/.test(emb),
    '加法混合 / 到顶或到期回屏幕下沿重生 / dt 封顶 0.05s（切后台不瞬移）');
  ok(/const embOn = !fxLow;/.test(pt) && /if \(embOn\) _titleEmbAdvance\(w, h\); else _titleEmb\.drawn = 0;/.test(pt)
    && /if \(embOn\) \{\n    try \{ _titleEmbDraw\(ctx, w, h\); \} catch \(e\) \{ _titleEmb\.drawn = 0; \}\n  \}/.test(pt),
    'fx-low 不推进也不画（清读数）；绘制在 paintTitle 末尾（盖在正文/顶栏之上，同 H5 z-index 9）');
  ok(/\(n % 2 === 0 && !_titleFxLow\(\)\)/.test(e), '渲染循环给余烬隔帧重画（约 30fps，慢飘足够）');
  ok(/globalThis\.__TM_TITLE_EMBERS__ = \(\) => \{/.test(e) && /on: !low && _titleEmb\.drawn > 0/.test(e)
    && /drawn: _titleEmb\.drawn/.test(e),
    '探针 __TM_TITLE_EMBERS__ 在册：drawn 如实报真画了几粒（不在 low 档替它抹零），on 只在非减弱档且真画了余烬时为真');
  ok(/function titleEmbersCheck\(\)/.test(sm) && /const titleEmbBad = titleEmbersCheck\(\);/.test(sm)
    && /!titleEmbBad\.length/.test(sm),
    'smoke 有余烬段并进汇总/退出码');
  ok(/余烬粒数不在 7\.\.22/.test(sm) && /余烬没在飘/.test(sm) && /减弱特效档仍在画余烬/.test(sm)
    && /切回高特效档余烬没回来/.test(sm),
    'smoke 钉住：高特效档画满 n 粒且在图内 / 时钟推进后真在动 / 减弱档整层不画 / 切回又画');
}

// ---------- 画布标题屏点按迸溅火星（2026-12-17 09:1x 加练 游戏性 焦点A · 手感回归）----------
// H5 js/title.js 在 .ts-btn / .ts-gear 的 pointerdown 当场迸 12 颗（主按钮 primary 20 颗）：
// 向上扇面 -π*0.92..-π*0.08 / 初速 36–170 / 重力 26 / 每帧 vx×0.985 / 寿命 0.45–1.15s / r 0.7–1.8 / 三色温。
// 画布端此前按下去要等松手换屏才有回应。这里钉：H5 参照在 / 画布参数同值 / 与余烬同一时钟推进与同一层绘制 /
// fx-low 不迸且清空 / touchStart 命中标题热区当场迸（主按钮 20、其余 12）/ 探针与 smoke 段在册。
{
  const h5 = stripComments(readSrc('js/title.js'));
  ok(/Math\.PI \* 0\.92, -Math\.PI \* 0\.08/.test(h5) && /rand\(36, 170\)/.test(h5)
    && /s\.vy \+= 26 \* dt;/.test(h5) && /s\.vx \*= 0\.985;/.test(h5)
    && /rand\(0\.45, 1\.15\)/.test(h5) && /rand\(0\.7, 1\.8\)/.test(h5)
    && /s\.r \* 9 \* \(0\.5 \+ k \* 0\.7\)/.test(h5) && /Math\.min\(1, k \* 1\.6\) \* 0\.9/.test(h5),
    'H5 迸溅参照在（js/title.js burst/paintSpark：扇面/初速/重力/衰减/寿命/r/绘制同值）');
  ok(/pointerdown', \(e\) => hit\(e, el\)/.test(h5) && /el\.classList\.contains\('primary'\) \? 20 : 12/.test(h5),
    'H5 是按下即迸（pointerdown），主按钮 20 颗 / 其余 12 颗');
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  const sp0 = e.indexOf('const TITLE_SPARK_MAX = 80;');
  const sp1 = sp0 >= 0 ? e.indexOf('function _titleEmbAdvance', sp0) : -1;
  const bst = sp0 >= 0 && sp1 > sp0 ? e.slice(sp0, sp1) : '';
  ok(sp0 >= 0 && sp1 > sp0, '找得到画布迸溅那一段（找不到＝判据本身失效，别当绿）');
  ok(/const TITLE_SPARK_MAX = 80;/.test(bst) && /if \(_titleFxLow\(\)\) return;/.test(bst)
    && /-Math\.PI \* 0\.92 \+ Math\.random\(\) \* \(Math\.PI \* 0\.84\)/.test(bst)
    && /36 \+ Math\.random\(\) \* 134/.test(bst)
    && /0\.45 \+ Math\.random\(\) \* 0\.7/.test(bst) && /0\.7 \+ Math\.random\(\) \* 1\.1/.test(bst)
    && /s\.vy \+= 26 \* dt;/.test(bst) && /s\.vx \*= 0\.985;/.test(bst),
    '画布迸溅参数与 title.js 同值（扇面 / 36–170 / 寿命 .45–1.15 / r .7–1.8 / 重力 26 / vx×.985）');
  ok(/s\.r \* 9 \* \(0\.5 \+ k \* 0\.7\)/.test(e) && /Math\.min\(1, k \* 1\.6\) \* 0\.9/.test(e),
    '迸溅绘制口径同 title.js paintSpark（大小随寿命缩 0.5+0.7k / 透明 min(1,k*1.6)*0.9）');
  ok(/Math\.random\(\) \* TITLE_EMB_TINTS\.length/.test(bst)
    && /_titleSparks\.splice\(0, _titleSparks\.length - TITLE_SPARK_MAX\)/.test(bst)
    && /_titleEmb\.last = 0;\n  _titleSparks\.length = 0;/.test(e),
    '三色温复用余烬 sprite / 连点总量封顶 80 颗 / 尺寸变了清火星');
  ok(/_titleSparkAdvance\(dt\);/.test(e)
    && /for \(let i = 0; i < _titleSparks\.length; i\+\+\) \{\n    const s = _titleSparks\[i\];\n    const k = 1 - s\.life \/ s\.max;/.test(e),
    '火星与余烬同一时钟推进、同一层绘制（余烬之后、加法混合内）');
  ok(/if \(!embOn\) _titleSparks\.length = 0;/.test(e),
    'fx-low 不推进不留火星（同静态余烬口径）');
  ok(/const tcur = currentOverlay\(\);\n    if \(!tcur \|\| tcur === 'startOverlay'\) \{/.test(e)
    && /_titleBurst\(x, y, \(hb\.id === 'btnNew' \|\| hb\.id === 'btnContinue'\) \? 20 : 12\);/.test(e)
    && /_titleBurst\(x, y, .*?\);\n          paintTitle\(\);/.test(e),
    'touchStart：只在标题屏（无浮层 / startOverlay）命中当前热区时当场迸并立刻重画（主按钮 20 / 其余 12）');
  ok(/sparks: _titleSparks\.map\(\(s\) => \(/.test(e) && /sparkBorn: _titleSparkBorn/.test(e),
    '探针 __TM_TITLE_EMBERS__ 增报 sparks / sparkBorn（冒烟据此判真生了没）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function titleBurstCheck\(\)/.test(sm) && /const titleBurstBad = titleBurstCheck\(\);/.test(sm)
    && /!titleBurstBad\.length/.test(sm) && /'\| 标题迸溅:'/.test(sm),
    'smoke 有标题迸溅段并进汇总/退出码');
  ok(/按主按钮没当场迸 20 颗/.test(sm) && /火星参数越带/.test(sm) && /火星没往上飘/.test(sm)
    && /火星没吃重力/.test(sm) && /火星寿命到了没退场/.test(sm) && /按齿轮没迸 12 颗/.test(sm)
    && /点空白处也迸了火星/.test(sm) && /减弱档按主按钮仍迸火星/.test(sm),
    'smoke 钉住：真 touchStart 主按钮当场 20 颗在触点 / 参数在带内 / 上飘+重力 / 到寿退场 / 齿轮 12 / 空点不生 / 减弱档不生');
}

// ---------- 画布顶栏图标按压反馈（2026-12-17 02:1x 加练 游戏性 焦点A · 手感回归）----------
// H5 `.icon-btn:active { transform: scale(0.94) }`：按下去当场变。画布三颗（🏆/试/⚙）此前要等 touchEnd
// 把浮层画出来才有回应。烘焙底图里的「试」「⚙」不能只缩那一块 ⇒ 三颗统一「亮底 + 提亮边线」
// （底色 .055→.16 / 线 .11→.30，同 H5 色值只提透明度）。这里钉：H5 参照在 / 状态与兜底 / 触摸开始只在
// 局内无浮层时命中理区并当场重画 / 松手即清 / paintHud 真画（探针 drawn）/ 探针与 smoke 段在册。
{
  const css = stripComments(readSrc('css/style.css'));
  ok(/\.icon-btn:active \{ transform: scale\(0\.94\); \}/.test(css),
    'H5 .icon-btn:active 按下即 scale(0.94)（画布按压反馈的参照）');
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/let _hudPress = null;[\s\S]{0,200}const HUD_PRESS_MAX = 1000;/.test(e),
    '画布有按压态状态 + 兜底上限（touchEnd 丢了也不让高亮粘住）');
  ok(/function hudIconRects\(\) \{[\s\S]{0,260}hudBoardRect\(\)[\s\S]{0,200}for \(const id of \['btnDev', 'btnCfg'\]\)/.test(e),
    'hudIconRects 三颗看得见的矩形单源（🏆 来自 hudBoardRect、试/⚙ 来自烘焙 rects，不另写坐标）');
  ok(/function hudTopHitAt\(x, y\) \{[\s\S]{0,200}for \(const hb of hudTopHits\(\)\)/.test(e),
    'hudTopHitAt 与 hudTopTap 同一份 hudTopHits 热区（按下与松手命中同一块）');
  ok(/if \(feedBoard\('pointerdown', x, y\)\) return;\s*try \{\n    if \(!anyOverlayShown\(\) && gameState\(\)\) \{\n      const hid = hudTopHitAt\(x, y\);\n      if \(hid\) \{ _hudPress = \{ id: hid, at: Date\.now\(\) \}; paintGameFrame\(\); \}/.test(e),
    'touchStart：局内且无浮层时命中原地点亮（记 _hudPress 并立刻 paintGameFrame，不等下一帧）');
  const te0 = e.indexOf('wx.onTouchEnd((ev) => {');
  ok(te0 >= 0 && /wx\.onTouchEnd\(\(ev\) => \{\n  _scrollDrag = null;\n  _hudPress = null;/.test(e),
    'touchEnd 一进来就清按压态（松手即灭，同 H5 :active）');
  const pp0 = e.indexOf('function paintHudPress(ctx, b) {');
  const pp1 = pp0 >= 0 ? e.indexOf('function paintHud(ctx, w, h) {', pp0) : -1;
  const pp = pp0 >= 0 && pp1 > pp0 ? e.slice(pp0, pp1) : '';
  ok(pp0 >= 0 && pp1 > pp0, '找得到 paintHudPress 那一段（找不到＝判据本身失效，别当绿）');
  ok(/_hudPressDrawn = null;\n  if \(!_hudPress\) return;\n  if \(Date\.now\(\) - _hudPress\.at > HUD_PRESS_MAX\) \{ _hudPress = null; return; \}/.test(pp),
    'paintHudPress 每帧先清 drawn、超兜底上限自清（不粘住）');
  ok(/const pr = hudIconRects\(\)\.find\(\(r\) => r\.id === _hudPress\.id\);/.test(pp)
    && /ctx\.fillStyle = 'rgba\(255,255,255,0\.16\)';/.test(pp)
    && /_roundRect\(ctx, pr\.x, pr\.y, pr\.w, pr\.h, 8 \* pu\); ctx\.fill\(\);/.test(pp)
    && /ctx\.strokeStyle = 'rgba\(255,255,255,0\.3\)'; ctx\.lineWidth = 1;/.test(pp)
    && /_hudPressDrawn = pr\.id;/.test(pp),
    'paintHudPress 用同一份 hudIconRects 画亮底（.16/.30 与 H5 .icon-btn 色值同源），并记下真画了哪颗');
  const ph0 = e.indexOf('function paintHud(ctx, w, h) {');
  const ph = ph0 >= 0 ? e.slice(ph0, ph0 + 5200) : '';
  const phCalls = (ph.match(/paintHudPress\(ctx, b\);/g) || []).length;
  ok(phCalls === 2 && /paintHudPress\(ctx, b\);\s*return;/.test(ph),
    'paintHud 两处都调同一份 paintHudPress（底图未就绪的兜底帧 + 正常帧 🏆 之后）');
  ok(/globalThis\.__TM_HUDPRESS__ = \(\) => \(\{ id: _hudPress \? _hudPress\.id : null, drawn: _hudPressDrawn, max: HUD_PRESS_MAX \}\);/.test(e),
    '探针 __TM_HUDPRESS__ 在册（id / drawn / max）');
  // 变体4 自检·时序面（2026-12-17 05:2x）：系统打断手势只发 cancel 不发 end ⇒ 亮底/拖动状态会原地粘住
  const tc0 = e.indexOf("if (typeof wx.onTouchCancel === 'function') {");
  const tcSeg = tc0 >= 0 ? e.slice(tc0, tc0 + 420) : '';
  ok(tc0 >= 0 && /_scrollDrag = null;\s*_vowDrag = null;\s*if \(_hudPress\) \{ _hudPress = null; try \{ paintGameFrame\(\); \} catch \(e\) \{\} \}/.test(tcSeg),
    'touchcancel：清 _scrollDrag/_vowDrag/_hudPress 并重画（无按压态时不白画）');
  ok(tcSeg && !/dispatchPointer|feedBoard/.test(tcSeg),
    'touchcancel 不派发 click/pointerup（打断不是点击，否则松手会误触棋盘/按钮）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/按顶栏 ⚙ 没有按压反馈/.test(sm) && /松手后按压态没清/.test(sm) && /空白处按下也亮了按压态/.test(sm)
    && /按下 ⚙ 在空白处松手却开了浮层/.test(sm),
    'smoke hudTopCheck 钉住：按图标当场亮（state 与 drawn 同颗）/ 松手即清 / 空白不误亮 / 按下拖到空白松手不算点');
}

// ---------- 画布剪贴板桥：结算页「把这一局发给朋友」（2026-12-17 04:0x 加练 社交）----------
// H5 结算面板底部那颗出口走 main.js 唯一那份 `writeClipboard → navigator.clipboard.writeText`；
// 小游戏 shim 的 navigator.clipboard 是 null、execCommand 恒 false、也没有 createRange ⇒ 点下去必弹
// 「复制失败，请手动复制」（画布上没有可手动选中的文字）。这里钉：桥只补平台能力 / 无 wx 明确 reject /
// 冒烟宿主也能接到同一份 navigator / smoke 结算转发段在册并钉住真复制成功。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/shim\.window\.navigator\.clipboard = \{[\s\S]{0,140}writeText\(text\) \{[\s\S]{0,280}wx\.setClipboardData\(\{[\s\S]{0,200}success: \(\) => res\(\)/.test(e),
    '小游戏补 navigator.clipboard.writeText 桥（wx.setClipboardData；只补能力，文案/占位符判别仍只有 main.js 一份）');
  ok(/typeof wx === 'undefined' \|\| typeof wx\.setClipboardData !== 'function'\) \{ rej\(new Error\('no clipboard'\)\); return; \}/.test(e),
    '没有 wx.setClipboardData 时明确 reject（走 H5 原兜底，不假装已复制）');
  ok(/try \{ Object\.defineProperty\(g, 'navigator', \{ value: shim\.window\.navigator, configurable: true, writable: true \}\); \} catch \(e\) \{\}/.test(e),
    '冒烟宿主（Node 22 的 navigator 只读 getter）也接到同一份 shim navigator——否则桥补了 H5 也读不到');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function endShareCheck\(done\) \{[\s\S]{0,1600}btnEndShare/.test(sm) && /endShareCheck\(\(endShareBad\) => \{/.test(sm) && /!endShareBad\.length/.test(sm),
    'smoke 有结算转发段并进汇总/退出码（390/320 两档都跑）');
  ok(/剪贴板没收到屏上那串码/.test(sm) && /没有复制成功回执/.test(sm) && /wt\.indexOf\('复制失败'\) >= 0/.test(sm),
    'smoke 钉住：点热区 → 剪贴板收到屏上那串码 / 不弹复制失败 / 有已复制回执');
}

// ---------- 画布滚动浮层：裁剪带下的按钮现画 + 吸底行命中不随滚动偏移（2026-12-17 06:0x 加练 美术 焦点B 可读性）----------
// 烘焙底图是「首屏截图」：结算页 #btnEndShare（设计稿 y=1333、屏高 844）既没烘进图、又不在 textIds；
// 旧 _ovMaxScroll 按整屏高算 ⇒ 滚到最底还差 80px 落在裁剪带下面（结算转发按钮/图鉴成就末段都看不见），
// 底图里的吸底主操作行（sticky）又不随内容滚，命中却统一减滚动量 ⇒ 拖过之后点「再来一局/关闭」没反应。
{
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/const OV_CLIP_BOTTOM = 104;[\s\S]{0,160}function _ovMaxScroll\(b\) \{[\s\S]{0,140}shim\.gameScreen\(\)\.h - OV_CLIP_BOTTOM[\s\S]{0,80}_ovContentH\(b\) - view \+ 12/.test(e),
    '滚动上限按内容区裁剪带（屏高 − OV_CLIP_BOTTOM）算，不再按整屏高（旧式滚到底差 80px 在裁剪带下面）');
  ok(/ctx\.rect\(6, clipTop, w - 12, Math\.max\(40, h - clipTop - \(scrollable \? OV_CLIP_BOTTOM : 130\)\)\)/.test(e),
    '裁剪矩形与滚动上限读同一个 OV_CLIP_BOTTOM（两处各写一个数就会「滚到底还差一截」）');
  ok(/function foldBtnPlan\(h, id, b, sy\) \{[\s\S]{0,220}if \(!r\.id \|\| r\.tag !== 'BUTTON' \|\| r\.y < h\) continue;/.test(e),
    'foldBtnPlan 只取折叠线以下（r.y ≥ 屏高）的 BUTTON（已烘进底图的不重画）');
  ok(/const text = String\(elemText\(el, ''\)\)\.trim\(\) \|\| String\(r\.text \|\| ''\)\.trim\(\);/.test(e)
    && /const done = !!\(el\.classList && el\.classList\.contains\('done'\)\);/.test(e)
    && /ovEnd\.classList\.contains\('death-mode'\)/.test(e),
    '按钮文字/亮态/死亡页都读元素本体（textContent＝main.js flashBtn 写的字，.done＝flashBtn 加的类）');
  ok(/if \(death\) st = \{ bg: 'rgba\(174,184,198,0\.06\)', bd: 'rgba\(174,184,198,0\.4\)', fg: '#a9b3c7' \};/.test(e)
    && /else if \(done\) st = \{ bg: 'rgba\(232,196,106,0\.26\)', bd: 'rgba\(232,196,106,0\.62\)', fg: '#fff3d0' \};/.test(e)
    && /else st = \{ bg: 'rgba\(232,196,106,0\.1\)', bd: 'rgba\(232,196,106,0\.38\)', fg: '#e8c46a' \};/.test(e),
    '三态配色与 css #btnEndShare / .done / death-mode 同值（画布手绘只能对齐这一份）');
  const css = stripComments(readSrc('css/style.css'));
  ok(/#btnEndShare\.done \{[\s\S]{0,140}background: rgba\(232, 196, 106, 0\.26\);[\s\S]{0,80}border-color: rgba\(232, 196, 106, 0\.62\);[\s\S]{0,40}color: #fff3d0;/.test(css),
    '参照规则仍在 css（#btnEndShare.done 一改色，上面那条同值钉就该跟着红）');
  const pb0 = e.indexOf('function paintBakedGeneric(ctx, w, h, id, b) {');
  const pb = pb0 >= 0 ? e.slice(pb0, pb0 + 5200) : '';
  ok(pb0 >= 0 && /_foldBtns = paintBakedFoldButtons\(ctx, h, id, b, b\.__scroll \|\| 0\);/.test(pb),
    'paintBakedGeneric 画完文字后调 paintBakedFoldButtons 并把本帧真画的按钮记进 _foldBtns');
  ok(/function paintOverlays\(\) \{\n  _foldBtns = \[\];/.test(e),
    'paintOverlays 每帧先清 _foldBtns（这一帧没画烘焙浮层就没有折叠线按钮，探针不撒谎）');
  ok(/globalThis\.__TM_FLOWBTN__ = \(\) => _foldBtns\.map\(\(b\) => \(\{ \.\.\.b \}\)\);/.test(e)
    && /globalThis\.__TM_FLOWBTN_OF__ = \(id, sy\) => \{[\s\S]{0,220}foldBtnPlan\(shim\.gameScreen\(\)\.h, id, b, s\)/.test(e),
    '探针 __TM_FLOWBTN__ / __TM_FLOWBTN_OF__ 在册且走同一份 foldBtnPlan（冒烟无底图也能对账）');
  ok(/const OV_STICKY_IDS = \{ endOverlay: \['btnAgain', 'btnBoard3'\], collectionOverlay: \['colClose'\] \};/.test(e),
    '吸底主操作行列了名单（结算页再来一局/榜单 + 图鉴关闭）');
  ok(/const dy = \(r\.id && stickyIds\.indexOf\(r\.id\) >= 0\) \? 0 : sy;/.test(e)
    && /y < r\.y - dy \|\| y > r\.y - dy \+ r\.h/.test(e),
    'routeBaked 吸底行命中不减滚动量（底图里它钉在面板底边不随内容滚）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/__TM_FLOWBTN_OF__\('endOverlay'\)/.test(sm) && /还没滚动就画了「把这一局发给朋友」/.test(sm)
    && /折叠线下的烘焙按钮没补画/.test(sm) && /按钮画进了底部裁剪带/.test(sm) && /按钮滚到标题条上了/.test(sm),
    'smoke endShareCheck 按玩家路径量：滚前不画 / 拖到底真画出来 / 在裁剪带之上且不压标题条');
  ok(/点完按钮没换字\/没亮/.test(sm) && /1\.4 秒后按钮没换回原文案/.test(sm) && /touchStart\(SW \/ 2, SH - 30\)/.test(sm),
    'smoke 钉住：点击后按钮换字且亮 .done，1.4 秒后换回原文案；滚动用真实拖动手势');
  const mk = stripComments(readSrc('tools/wxgame-shot/mock.js'));
  ok(/onTouchCancel: function \(f\) \{ handlers\.cancel\.push\(f\); \}/.test(mk) && /cancel: \[\]/.test(mk),
    '量具 mock 补 wx.onTouchCancel（05:2x 主入口挂了这个监听；api-audit --strict 要求「用了就得模拟」）');
}

// ---------- 全屏高光闪与顶栏呼吸光：H5 类名真加上 + 画布端三样补画（2026-12-17 08:0x 加练 美术 焦点C 动效与转场）----------
// 起因：#relicFlash 的可见态是 CSS `#relicFlash.on{opacity:1}`，而 main.js relicShowcase 一直只写
// `f.className='relicFlash'/'relicFlash red'`——从没加过 `on` ⇒ 拾遗物/Boss 倒下的整屏晕光在 H5/APK 里从未显示；
// 小游戏画布（shim 无样式引擎）对 #relicFlash / #hitFlash / #topbar.relic-hit|boss-hit 三样更是一行都没有。
// 这里钉：①main.js 走 classList 加 on、160/220ms 后撤 on 加 fade、650ms 复位；②画布端读同一组类名、
// 时长/关键帧/配色与 css 同值；③两处绘制入口都挂 paintFxOverlays；④smoke flashCheck 在册并进汇总/退出码。
{
  const m = stripComments(readSrc('js/main.js'));
  ok(/f\.classList\.remove\('fade', 'red'\);[\s\S]{0,90}if \(red\) f\.classList\.add\('red'\);[\s\S]{0,40}f\.classList\.add\('on'\);/.test(m),
    'main.js relicShowcase 走 classList 加 on（不再整体改写 className：classList 的 on/fade 会被一起抹掉，red 态可与 on 同帧共存）');
  ok(/relicGlowTimer = setTimeout\(\(\) => \{[\s\S]{0,80}f\.classList\.remove\('on'\);[\s\S]{0,40}f\.classList\.add\('fade'\);[\s\S]{0,90}relicFadeTimer = setTimeout\(\(\) => \{ f\.classList\.remove\('fade', 'red'\); \}, 650\);[\s\S]{0,30}\}, red \? 220 : 160\);/.test(m),
    '全景闪时序：亮 160/220ms → 撤 on 加 fade（0.6s 淡出）→ 650ms 复位 fade/red');
  ok(!/className = flash/.test(m) && !/className\s*=[^;\n]*relicFlash/.test(m),
    '旧写法 f.className=... 已删（那是「样式类写了但可见态从没挂上」的根因）');
  const e = stripComments(readSrc('wechat/wxgame/src/main-entry.js'));
  ok(/const FLASH_RELIC_ON_MS = 100, FLASH_RELIC_FADE_MS = 600;/.test(e)
    && /const FLASH_HIT_ON_MS = 180, FLASH_HIT_OFF_MS = 180;/.test(e)
    && /const FLASH_TOP_RELIC_MS = 1100, FLASH_TOP_BOSS_MS = 1200, FLASH_TOP_PEAK = 0\.22;/.test(e),
    '画布端时长/峰值常量：relic 0.1/0.6s、hit 0.18s、top 1.1/1.2s、峰值 22%（与 css 同值）');
  ok(/const rOn = !!\(rf && rf\.contains\('on'\)\);[\s\S]{0,80}const rFade = !!\(rf && rf\.contains\('fade'\)\);[\s\S]{0,60}R\.red = !!\(rf && rf\.contains\('red'\)\);/.test(e)
    && /const tKind = tb && tb\.contains\('boss-hit'\) \? 'boss' : \(tb && tb\.contains\('relic-hit'\) \? 'relic' : ''\);/.test(e)
    && /const hOn = !!\(hf && hf\.contains\('on'\)\);/.test(e),
    '画布端只读 DOM 类名（on/fade/red、hitCount on、topbar relic-hit/boss-hit），main.js 是唯一写口');
  const css = stripComments(readSrc('css/style.css'));
  ok(/#relicFlash\.on \{ opacity: 1; transition: opacity 0\.1s ease-out; \}/.test(css)
    && /#relicFlash\.fade \{ opacity: 0; transition: opacity 0\.6s ease-in; \}/.test(css)
    && /transition: opacity 0\.18s ease-out;/.test(css),
    'css 参照规则仍在（.on 0.1s / .fade 0.6s / #hitFlash 0.18s）——改一边上面那条同值钉就该红');
  ok(/22% \{ box-shadow: 0 0 26px 3px rgba\(255,224,150,0\.55\); \}/.test(css)
    && /22% \{ box-shadow: 0 0 30px 4px rgba\(255,140,120,0\.62\); \}/.test(css)
    && /#topbar\.relic-hit \{ animation: relicTopGlow 1\.1s ease-out; \}/.test(css)
    && /#topbar\.boss-hit \{ animation: bossTopGlow 1\.2s ease-out; \}/.test(css),
    'css 顶栏呼吸关键帧：22% 峰值、金 26px/3px .55 + 1.1s、红 30px/4px .62 + 1.2s');
  ok(/T\.a = p < FLASH_TOP_PEAK \? p \/ FLASH_TOP_PEAK : Math\.max\(0, 1 - \(p - FLASH_TOP_PEAK\) \/ \(1 - FLASH_TOP_PEAK\)\);/.test(e),
    '顶栏呼吸曲线＝0%→22% 线性起峰→100% 线性回落（与 keyframes 三段同形）');
  ok(/_paintHitFlash[\s\S]{0,700}g\.addColorStop\(0\.42, 'rgba\(255,40,40,0\)'\);[\s\S]{0,80}g\.addColorStop\(1, 'rgba\(196,18,24,0\.6\)'\);/.test(e),
    '重击闪渐变与 css 同值（42% 起 rgba(255,40,40,0) → 100% rgba(196,18,24,0.6)）');
  ok(/_paintRelicFlash[\s\S]{0,1200}if \(R\.red\) \{[\s\S]{0,200}rg\.addColorStop\(0, 'rgba\(255,150,125,0\.5\)'\);[\s\S]{0,700}\} else \{[\s\S]{0,140}rg\.addColorStop\(0, 'rgba\(255,236,180,0\.42\)'\);/.test(e),
    '全景闪金/红两套径向渐变与 css #relicFlash / .red 同值（含 0.38 / 0.68 两个色标）');
  ok(/_paintTopGlow[\s\S]{0,500}const boss = T\.kind === 'boss';[\s\S]{0,80}const rgb = boss \? '255,140,120' : '255,224,150';/.test(e)
    && /ctx\.shadowBlur = boss \? 30 : 26;/.test(e),
    '顶栏金/红晕配色与 blur 同值（255,224,150 / 26；255,140,120 / 30）');
  ok(/function paintFxOverlays\(ctx, w, h\) \{[\s\S]{0,160}_flashTick\(Date\.now\(\)\);[\s\S]{0,180}\}[\s\S]{0,40}globalThis\.__TM_FLASH__ = \(\) => \{/.test(e),
    'paintFxOverlays 一帧先取时钟再画三层；探针 __TM_FLASH__ 返回 {relic,hit,top}');
  ok(/paintStuckAid\(realCtx, _walkBtn\.on\);\s*paintFxOverlays\(realCtx, w, h\);/.test(e)
    && /paintToastOverOverlay\(ctx, cw, chh\);\s*paintFxOverlays\(ctx, cw, chh\);/.test(e),
    '两处入口都挂（游戏帧末尾 + 浮层末尾：H5 里 z-index 30/31 盖在浮层 20 之上，浮层开着也看得见）');
  const sm = stripComments(readSrc('wechat/ci/smoke-game.js'));
  ok(/function flashCheck\(\) \{[\s\S]{0,900}__TM_FLASH__[\s\S]{0,900}relic\.alpha/.test(sm)
    && /const flashBad = flashCheck\(\);/.test(sm)
    && /'\| 高光闪:', flashBad\.length \? 'FAIL ' \+ flashBad\.join\('；'\) : 'OK'/.test(sm)
    && /!stackBad\.length && !flashBad\.length \? 0 : 1\)/.test(sm),
    'smoke flashCheck 在册（拨假时钟量三层时序）并进汇总/退出码');
  ok(/'金闪 50ms 应 0\.75/.test(sm) && /'金闪淡出半程应 0\.75/.test(sm) && /顶栏红晕 22% 应到峰值/.test(sm)
    && /'重击闪 90ms 应 0\.75/.test(sm) && /'红闪没读 red 类/.test(sm),
    'smoke 钉住：金 0.75/半程 0.75、红闪读 red 类、重击 0.75、顶栏红晕 22% 峰值（不是只判「有画」）');
  ok(/H\.alpha = H\.offFrom \* \(1 - k\) \* \(1 - k\);/.test(e) && /R\.alpha = R\.fadeFrom \* \(1 - k \* k\);/.test(e)
    && /'重击闪淡出半程应 0\.25/.test(sm),
    '退场曲线同 css：hit `transition .18s ease-out` 双向 ⇒ (1-k)²（smoke 半程钉 0.25）；relic .fade ease-in ⇒ 1-k²');
  ok(/setTimeout\(\(\) => el\.topbar\.classList\.remove\('relic-hit', 'boss-hit'\), red \? 1220 : 1120\);/.test(m),
    '顶栏呼吸光摘类按动画时长分支（金 1.1s→1120ms / 红 1.2s→1220ms，各留 20ms 余量；不再写死 1150 把红晕末 50ms 截掉）');
}


// ---------- 商店精简 · 器阁（神器店）· 行商秤（2026-12-21）----------
// 用户：「很多层都有商店，有点太多了；我希望在某一层有一个特殊图标的商店，
// 里面能购买各种各样的神器，其中就包括能移动购买商店」。
// 数据判据由 tools/check.js 的「器阁」段守；这里钉跨模块接线（引擎/面板/绘制/校验都在一条线上）。
{
  const studio = GD.stallFloors || [];
  ok(studio.length === 9 && studio.length <= 10,
    `普通摊从 21 台砍到 9 台（现 ${studio.length} 台；要求 ≤10）`);
  const perTower = GD.towers.map((t) => studio.filter((f) => GD.towerOf(f) === t).length);
  ok(perTower.every((n) => n >= 1 && n <= 3), `每座塔 1–3 台普通摊（现 ${perTower.join('/')}）`);
  const artSites = [];
  GD.floors.forEach((f, i) => { if (f.map.join('').includes('<')) artSites.push(i); });
  ok(artSites.length === 1 && artSites[0] === GD.towers.find((t) => t.main).floors[6],
    `器阁 '<' 全图唯一且在无名塔第 7 层（实测进度 ${artSites.map((i) => i + 1).join('/') || '无'}）`);
  ok(GD.floors.every((f) => !f.map.join('').includes('>')), '行商秤砖 `>` 不进基础地图（只由引擎在神器生效后现放）');
  const arts = GD.shop.filter((x) => x.artifact);
  ok(arts.length === 6 && (GD.artifactGoods || []).length === 6
    && arts.every((x) => x.once && x.art && x.desc && (GD.artifactGoods || []).indexOf(x.id) >= 0),
    '六件神器都 once + 有 art/desc 且都在 artifactGoods 上架');
  ok(arts.some((x) => x.art === 'moveshop' && /商店/.test(x.desc)), '器阁里有「行商秤」（移动商店）神器');
  const allGoodsIds = Object.keys(GD.stallGoods || {}).reduce((a, k) => a.concat(GD.stallGoods[k]), []);
  ok(arts.every((x) => allGoodsIds.indexOf(x.id) < 0), '神器不进任何普通摊货单（器阁是唯一入口）');
  ok((GD.mobileGoods || []).length === 4 && GD.mobileGoods.every((id) => {
    const it = GD.shop.find((x) => x.id === id);
    return it && !it.artifact;
  }), '行商秤货单四样基础货（药/攻/防/红钥匙），不含神器');
  const eSrc = readSrc('js/engine.js');
  ok(/const isShopTile = \(ch\) => ch === 'M' \|\| ch === '<' \|\| ch === '>'/.test(eSrc)
    && /return \{ type: 'shop', shopMode: ch === '<' \? 'art' : \(ch === '>' \? 'mobile' : 'stall'\) \}/.test(eSrc),
    '引擎把 `<` 器阁 / `>` 行商秤 与 M 走同一条踩砖开店路（带 shopMode）');
  ok(/function shopStock\(floor, mode\)/.test(eSrc) && /if \(md === 'art'\)/.test(eSrc) && /if \(md === 'mobile'\)/.test(eSrc)
    && /!x\.artifact && allow\(x\)/.test(eSrc),
    'shopStock 按模式分账：器阁＝神器单 / 行商秤＝基础货 / 普通秤排除 artifact');
  ok(/function deployPortableShop\(force\)/.test(eSrc) && /portablePickCell/.test(eSrc)
    && /if \(hasArtifact\('moveshop'\)\) deployPortableShop\(false\);/.test(eSrc),
    '行商秤换层搬迁（deployPortableShop/portablePickCell）接在层切换与 beginFloor 上');
  ok(/hasArtifact\('corn'\) \? 1\.5 : 1/.test(eSrc) && /if \(item\.life\) \{ s\.hp \+= item\.life; healed = item\.life; \}/.test(eSrc)
    && /if \(item\.keys\) \{ s\.keys\.y \+= item\.keys\.y \|\| 0; s\.keys\.r \+= item\.keys\.r \|\| 0; \}/.test(eSrc),
    '聚宝盆金币 ×1.5 / 不竭之泉 +120 / 钥匙串 +3+1 三处效果都在引擎落地');
  ok(/art_/.test(eSrc) && /delete s\.flags\.portableShop/.test(eSrc)
    && (eSrc.match(/k\.indexOf\('art_'\) === 0/g) || []).length >= 2,
    '神器与行商秤随塔清理（enterTower 与 devJump 两处同口径）');
  const rSrc = readSrc('js/render.js');
  ok(/function drawArtShop\(px, py, t\)/.test(rSrc) && /function drawMobileShop\(px, py, t\)/.test(rSrc)
    && /ch === '<'\) safeCell\('<', \(\) => drawArtShop\(px, py, simT\)\)/.test(rSrc)
    && /ch === '>'\) safeCell\('>', \(\) => drawMobileShop\(px, py, simT\)\)/.test(rSrc),
    '器阁与行商秤各有独立图形（drawArtShop / drawMobileShop），不是复用普通摊的棚子');
  const vSrc = readSrc('js/view.js');
  ok(/const baseTip = \(item, fx\) => \(item\.artifact \? \(item\.tip \|\| item\.desc \|\| ''\)/.test(vSrc),
    '神器面板副标题读 item.desc（不落到普通货的「攻击/防御/怪物情报」兜底）');
  const mSrc2 = readSrc('js/main.js');
  ok(/const md = \(mode === 'art' \|\| mode === 'mobile'\) \? mode : 'stall';/.test(mSrc2)
    && /md === 'art' \? '✨ 器阁 · 神器'/.test(mSrc2) && /md === 'mobile' \? '⚖️ 行商秤'/.test(mSrc2)
    && /const sm = \(ev && ev\.shopMode\) \|\| 'stall';/.test(mSrc2),
    '主流程按 shopMode 开三种店（器阁/行商秤/普通秤 各有标题），故事 nudge 也带模式续开');
  ok(/item\.artifact && Engine\.hasArtifact\(item\.art\)/.test(mSrc2), '面板「已拥有」认神器（买过即置灰）');
  const cSrc = readSrc('tools/check.js');
  ok(/器阁 \/ 神器 \/ 行商秤/.test(cSrc) && /普通摊还有 \$\{stallsAll\.length\} 台/.test(cSrc),
    'check.js 有常驻闸门守「普通摊 ≤10、每塔 ≤3、`<` 唯一在无名塔 7 层、神器只在器阁、含行商秤」');
}


// ---------- 黄门阵重排 + 暗厅封梯可见（2026-12-22 用户截图）----------
// ① 黄门阵（钟塔6层 idx18 / 无名塔9层 idx34）：24 扇黄门配 1 把钥匙、图能绕过去 ⇒ 全部没用。
//    重排为四库+出口共 5 扇黄门、层内 2 钥匙，出口 u 正上方必须是黄门，门后是真收益。
// ② 暗厅（无名塔19层 idx44）：打碑魔前无 u 砖、原先整格空地 ⇒ 用户以为没有上楼点。
//    改为渲染层在 gate 落点画「封着的窄梯」+ 撞口被拦说清原因；打完 revealCore 换成 u；
//    揭梯特效坐标从写死的 (9,2) 改为本层 gate。
{
  [18, 34].forEach((fi) => {
    const f = GD.floors[fi];
    const cnt = (ch) => f.map.join('').split('').filter((c) => c === ch).length;
    let u = null;
    f.map.forEach((row, y) => { const x = row.indexOf('u'); if (x >= 0) u = [x, y]; });
    const above = u ? f.map[u[1] - 1][u[0]] : '';
    const below = u ? f.map[u[1] + 1] && f.map[u[1] + 1][u[0]] : '';
    ok(!!u && above === 'y' && below === '#',
      `黄门阵（进度 ${fi + 1}）：上楼点 ${u ? u.join(',') : '缺'} 正上方必是黄门（现上=${above} 下=${below}）`);
    ok(cnt('y') === 5 && cnt('k') === 2,
      `黄门阵（进度 ${fi + 1}）：5 扇黄门对层内 2 把黄钥匙（实测 y${cnt('y')} / k${cnt('k')}）`);
    ok(cnt('f') === 5 && cnt('l') === 5 && cnt('P') === 6 && cnt('o') === 4,
      `黄门阵（进度 ${fi + 1}）：收益分四库（红5/蓝5/大药6/金币4），不是空门`);
    // 每扇黄门去掉后必须真的能开出新区域（没有摆设门/重合门）
    const Hh = f.map.length, Ww = f.map[0].length;
    const passable = (x, y) => x >= 0 && y >= 0 && x < Ww && y < Hh && f.map[y][x] !== '#';
    const reach = (skip) => {
      let s0 = null;
      f.map.forEach((row, y) => { const x = row.indexOf('n'); if (x >= 0) s0 = [x, y]; });
      const seen = new Set([s0.join(',')]); const q = [s0];
      for (let i = 0; i < q.length; i++) {
        const [x, y] = q[i];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (!passable(nx, ny) || seen.has(nx + ',' + ny)) continue;
          const isChosen = !!(skip && nx === skip[0] && ny === skip[1]);
          if (!isChosen && (f.map[ny][nx] === 'y' || f.map[ny][nx] === 'r')) continue;
          seen.add(nx + ',' + ny); q.push([nx, ny]);
        }
      }
      return seen;
    };
    const base = reach(null);
    const useful = [];
    f.map.forEach((row, y) => [...row].forEach((c, x) => {
      if (c !== 'y') return;
      const withDoor = reach([x, y]);
      // 只开这一扇门：看有没有新格子/新收益可达
      const gained = [...withDoor].filter((k) => !base.has(k));
      if (gained.some((k) => { const [gx, gy] = k.split(',').map(Number); const ch = f.map[gy][gx]; return 'uflPo?k'.includes(ch); })) useful.push(x + ',' + y);
    }));
    ok(useful.length === 5, `黄门阵（进度 ${fi + 1}）：5 扇门单独打开都有实打实的新收益/出口（有效 ${useful.length}/5）`);
  });
  const eng2 = readSrc('js/engine.js'), ren2 = readSrc('js/render.js'), main2 = readSrc('js/main.js');
  ok(/窄梯口被碑魔压着/.test(eng2) && /if \(D\.floors\[s\.floor\] && D\.floors\[s\.floor\]\.hiddenGate\) revealCore\(\);/.test(eng2),
    '引擎对暗厅封梯口：碑魔未倒撞上去被拦并说清原因；已倒则 beginFloor 补 revealCore');
  ok(/function gateSealedAt\(st, x, y\)/.test(ren2) && /function drawSealedGate\(px, py, t\)/.test(ren2)
    && /gateSealedAt\(state, x, y\)\) safeCell\('u', \(\) => drawSealedGate\(px, py, simT\)\)/.test(ren2),
    '渲染层在暗厅 gate 落点画「封着的窄梯」（纯视觉，不改地图/寻路）');
  ok(/const gg = \(D\.floors\[s2\.floor\] && D\.floors\[s2\.floor\]\.gate\) \|\| \[9, 2\];/.test(main2)
    && /Renderer\.ring\(gg\[0\], gg\[1\]/.test(main2) && !/Renderer\.ring\(9, 2/.test(main2),
    '揭梯特效环/爆点坐标读本层 gate，不再写死旧地图 (9,2)');
}

console.log(`挑战码 / 触控 / 桥接 / 视图模型单测：${pass} 项通过${bad ? `，${bad} 项失败` : ''}`);
process.exit(bad ? 1 : 0);

