// 无头浏览器 UI 自检：跳层神器的明码取舍、新模块加载、挑战码贴码进榜闭环
// 用法：node tools/ui-test.js（需要 Chrome/Edge；没有时跳过，不算失败）
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const chrome = CANDIDATES.find((p) => fs.existsSync(p));
if (!chrome) {
  console.log('! 没找到 Chrome/Edge，跳过 UI 检查');
  process.exit(0);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-ui-'));

(async function () {
  // 让系统分配空闲端口：多个会话同时跑回归时不会互相抢占
  const probe = net.createServer();
  const PORT = await new Promise((resolve) => {
    probe.listen(0, '127.0.0.1', () => {
      const p = probe.address().port;
      probe.close(() => resolve(p));
    });
  });
  const server = spawn(process.execPath, ['tools/serve.js', String(PORT), ROOT], { cwd: ROOT, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  const mkArgs = (budget) => [
    '--headless=new', '--disable-gpu', '--no-first-run',
    '--user-data-dir=' + profile,
    '--virtual-time-budget=' + budget, '--dump-dom',
    `http://127.0.0.1:${PORT}/tools/ui-check.html`,
  ];
  const dump = (budget) => spawnSync(chrome, mkArgs(budget || 120000), { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  const preOf = (txt) => /<pre[^>]*id="out"[^>]*>([\s\S]*?)<\/pre>/.exec(txt || '');
  const decode = (mm) => {
    const t = mm[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    try { return JSON.parse(t); } catch (e) { return null; }
  };
  let r = dump();
  let m = preOf(r.stdout);
  // 无头 Chrome 偶发拿到空 DOM、或 iframe 的 run 还没跑完（多会话并发时更常见），重试一次
  if (r.status !== 0 || !m || m[1] === 'pending') {
    r = dump();
    m = preOf(r.stdout);
  }
  let out = m ? decode(m) : null;
  // 虚拟时间预算被吃完时，dump 到的是**跑到一半的 out**：尾部字段压根没赋值，于是闸门报
  // 「再走一格真的动了」红——跟「锁没放」长得一模一样，看不出是漏测还是真坏（2026-12-02
  // 整轮 regress 里这条红过两次、单跑全绿）。判据＝尾部哨兵有没有值；缺了就翻倍预算重跑一次，
  // 仍缺则明说「读数不完整」，**不当作通过**（宁可红在「没量到」上，不许绿在「没量到」上）。
  const complete = (o) => !!(o && o.battleAbort && o.battleAbort.doneMoved !== undefined);
  if (!complete(out)) {
    const r2 = dump(240000);
    const m2 = preOf(r2.stdout);
    const o2 = m2 ? decode(m2) : null;
    if (o2) { out = o2; m = m2; }
    if (!complete(out)) console.log('! 读数不完整：虚拟时间预算两次都不够，尾部字段缺失（按未测处理，不是通过）');
  }
  server.kill();
  if (!out) {
    console.log(m ? '✗ UI 输出不是 JSON：' + m[1].slice(0, 200) : '✗ 没拿到 UI 检查输出');
    process.exit(1);
  }
  if (out.error) console.log('  iframe 报错：' + out.error.slice(0, 300));

  let bad = 0;
  function ok(cond, label) {
    if (cond) console.log('✓ ' + label);
    else { bad++; console.log('✗ ' + label); }
  }
  ok(out.booted === true, '?play=1 后引擎就绪');
  ok(out.modules && out.modules.touch && out.modules.challenge && out.modules.wx, '触控 / 挑战码 / 平台桥接模块已加载');
  ok(out.gateEnabled === true, '首层拿到钥匙时「往前开一层」可用');
  ok(typeof out.gateBtn === 'string' && out.gateBtn.indexOf('往前开一层') >= 0, '按钮写明目标层与一次性');
  ok(typeof out.gateTip === 'string' && out.gateTip.indexOf('封印') >= 0, '代价在按钮下方明码列出');
  // afterFloor 现记**总进度号**（1..46）：主塔从 26 号起，记地图下标会恒差 26
  ok(out.afterFloor === 2 && out.gateForthUsed === true, '点两次确认后真的跳到第 2 层');
  ok(out.sealCount === 2, '两件宝物被封印并写进存档');
  ok(out.codeLen > 0 && out.codeLen <= 80, '挑战码短到能直接贴进输入框');
  ok(out.codeFloor === 9 && out.codeSeal === 'ward' && out.codeGoals === 3 && out.noScore === true, '挑战码还原层数/塔印/塔规，且不含结算分');
  ok(out.pasteMax >= 45, '贴码输入框容得下新码');
  ok(out.rivalFloor === true, '贴码后名录出现朋友的层数');
  ok(out.rivalFloorCell === '9层' && out.rivalNameNoFloor === true,
    `朋友行同一个数只说一遍：楼层交给「N层」列（${out.rivalFloorCell}），名字列不再重复（${out.rivalNameCell}）`);
  // 榜上有行却没有我：影子一直在，所以「一局都没通关」的玩家看不到空态，
  // 得有一行字解释「为什么榜上没有我」——否则第一屏读起来是「这个榜跟我没关系」。
  ok(/榜上还没有你/.test(out.boardNoMineNote || '') && /通关/.test(out.boardNoMineNote || ''),
    `榜上没有我时脚注说清原因与出路（实测「${out.boardNoMineNote}」）`);
  // 败局码只活一屏的缺口（2026-12-12 12:0x 加练 社交）：名录只收走到塔顶的局，
  // 而「我的挑战码」原来只读名录 ⇒ 死在半路那串码随死亡页一起消失。
  // 四条：真给码 / 给的是最近那一局 / 标签改口 / 一有通关局就退回来（不是单向切换）。
  ok(out.lastRunCodeShown === true && out.lastRunCodeSameRun === true,
    `只有败局时榜上给的是最近那一局（${out.lastRunLabel}）`);
  ok(out.lastRunLabelSaysRecent === true && out.lastRunNameRow === true,
    '码的来源是最近一局时标签改口，落款行也摆出来（落款就在那串码里）');
  ok(out.bestLabelBack === true && out.bestCodeIsBoard === true,
    '名录里有通关局时标签退回「我的挑战码」且取最好那一局（不是只切一次档）');
  // 判定句按「开榜那一刻」的成绩算（2026-11-26 01:2x）：收码时算一次就冻住的话，
  // 玩家爬过朋友之后那行仍是旧读数——它还是面板里唯一一句比较结论。
  ok(out.hintAtPasteNone === true, `收码后那行先说实话（名录里还没通关那局）：${out.hintAtPaste}`);
  ok(out.hintRecomputed === true && out.hintNoChase === true,
    `爬过朋友后再开榜，同一行当场改口（${out.hintAfterClimb}）`);
  ok(out.hintThreeFloors === true, '再爬一层句子跟着动（不是只切一次档）');
  ok(out.hintStillChases === true, '成绩落在朋友下面时仍念「去追」（改口不是单向的）');
  // 档位表不再是「抄一遍当时的真值」：右值从 GAME_DATA.vows 现算——
  // 免费主路（没有 ember 价目）各要一档，付费助力（有 ember）合并进「助力」档。
  // 11-26 之前这里硬编码了 8 个 id，誓约从 4 条加到 6 条、再从 6 条改成三路时闸门一声不响。
  const tabSet = String(out.tabIds || '').split(',');
  const freeIds = out.vowFree || [];
  const paidIds = out.vowPaid || [];
  ok(freeIds.length > 0 && freeIds.every((id) => tabSet.indexOf(id) >= 0),
    `每条免费主路都有自己的档（数据 ${freeIds.join('/')} → 实测 ${out.tabIds}）`);
  ok(paidIds.length > 0 && tabSet.indexOf('aid') >= 0,
    `买下的助力合并进「助力」一格（数据 ${paidIds.length} 条 → 实测 ${out.tabIds}）`);
  ok(out.tabCount === 2 + freeIds.length + (paidIds.length ? 1 : 0),
    `档位数由数据算出：全部/今日 2 + 主路 ${freeIds.length} + 助力 ${paidIds.length ? 1 : 0}（实测 ${out.tabCount}：${out.tabIds}）`);
  // 空档的说法：没走过的档要给一句解释（不是空白），免费主路喊「去立一条誓约」
  ok(out.hasHeavyTab === true && out.heavyEmptyRows === 0 && /还没有人/.test(out.heavyEmptyText || ''),
    `没走过的免费主路档给出解释而不是空白（重压档实测 ${out.heavyEmptyRows} 行 /「${(out.heavyEmptyText || '').slice(0, 20)}」）`);
  // 助力档不该把免费主路的局混进来（榜上此刻有慈悲/苦行两条助力局，没有利刃局）
  ok(out.hasAidTab === true && out.aidEmptyRows >= 1 && out.aidNoFree === true,
    `「助力」档只收带价目的誓约（实测 ${out.aidEmptyRows} 行 / 不含免费主路 ${out.aidNoFree}）`);
  ok(out.aidOnly === true,
    `贴进来的苦行码进「助力」档（实测 ${out.aidRows} 行：「${(out.aidTextAfter || '').slice(0, 40)}」）`);
  ok(out.hasFangTab === true && out.fangRows === 1 && out.fangOnly === true,
    `免费主路档只筛出同一条路的局（利刃档实测 ${out.fangRows} 行 / 末字「${out.fangMark}」/ ${out.fangOnly}）`);
  ok(out.allRowsAfterVowTabs >= 4, `「全部」档仍列全部行（实测 ${out.allRowsAfterVowTabs} 行）`);
  // 自己贴自己的码：这条判据原先按「重编码比字符串」写（誓约写死成 none），誓约不是 none 时会漏
  ok(out.selfWarn.indexOf('自己') >= 0, `贴自己的码 → 明说这是自己的成绩（实测「${out.selfWarn}」）`);
  // 存档里两局自己（12 层 + 11 层），榜上只该有一个「你」：旧实现把自己的历史全倒进榜，
  // 打到十几局后前十行全是「你」，朋友与影子一个都看不见（社交榜退化成成绩单）
  // 存档里两局自己按 46 刻度写（39 层 / 30 层），榜上只该出现一个「你」（取好那局）
  ok(out.mineRows === 1 && String(out.mineRowFloor).indexOf('39') >= 0,
    `榜单上自己只占一行、且是最好那局（实测 ${out.mineRows} 行 / ${out.mineRowFloor}）`);
  ok(out.selfBoardRows === 0 && out.selfRivalRows === 0,
    `贴自己的码既不新增行也不生成「挑战·朋友」行（命中 ${out.selfBoardRows} 行 / 幽灵 ${out.selfRivalRows}）`);
  ok(out.dailyCodeDay === true && out.dailyCodeLen <= 80, '今日一塔的码带日签（v5）且仍在输入框上限内');
  ok(out.dailyRows === 1 && out.dailyRival === true, '朋友贴的今日码进「今日」档（同塔才可比）');
  ok(out.plainDay === true && out.dailyRowsAfterPlain === 1, '没有日签的普通码进不了「今日」档');
  // 挑战链接（社交面）：发出去的是链接而不是 50 多个字符——复制的内容必须带码、且还落在同一个页面
  ok(out.rivalBtn === true, '榜面板有「复制挑战链接」按钮且真的占位');
  // 2026-12-12 05:0x 改口径：出口按**宿主能力**分流——本地 / 裸域拼出的链接对方打不开
  // （无 sharecode，线上网关直接 403），这种宿主上按设计改发「码」。旧断言背死「一定发链接」，
  // 在 127.0.0.1 的量具里必然假红（shareBaseOk 是 12-12 02:0x 落的，那一轮没跑 regress）。
  // 现在判「发出去的东西能被对方打开」：链接 ⇒ 带 rival= 且落在同页面；码 ⇒ 就是屏幕上那串。
  const copiedIsLink = out.rivalCopiedHasCode === true && out.rivalCopiedSamePage === true;
  const copiedIsCode = out.rivalCopiedHasCode === false && out.rivalCopiedLen >= 20 && out.rivalCopiedLen <= 80;
  ok(copiedIsLink || copiedIsCode,
    `发出去的那一串要么是能打开的链接、要么是屏幕这串码（链接=${out.rivalCopiedHasCode} / 同页=${out.rivalCopiedSamePage} / ${out.rivalCopiedLen} 字符）`);
  ok(copiedIsLink ? out.rivalLog.indexOf('挑战链接已复制') >= 0 : out.rivalLog.indexOf('挑战码已复制') >= 0,
    `点完说清复制了什么（实测「${out.rivalLog}」，这一支走${copiedIsLink ? '链接' : '码'}）`);
  // 复制的反馈必须落在按钮自己身上：榜单是整屏浮层，日志被压在下面看不见（2026-11-17 焦点A）
  ok(out.rivalBtnDone === true && out.rivalBtnDoneClass === true && out.rivalBtnDoneSame >= 34,
    `点完按钮就地换成「已复制」（高 ${out.rivalBtnDoneSame}px，不挪版）`);
  ok(copiedIsLink ? out.rivalPill.indexOf('挑战链接已复制') >= 0 : out.rivalPill.indexOf('挑战码已复制') >= 0,
    `顶部提示同时说清复制了什么（实测「${out.rivalPill}」）`);
  // 2026-12-12 08:5x：按钮字现在按宿主能力分两种（能发链接 / 只能发码），
  // 背死「回到『复制挑战链接』」会在只能发码的宿主里假红。判据改成「回到本宿主该有的那个字」——
  // 与它刚刚真的复制出去的东西同一支（copiedIsLink），不是另抄一份为准。
  const expectedLabel = copiedIsLink ? '复制挑战链接' : '复制挑战码';
  ok(out.rivalBtnRestored === expectedLabel && out.rivalBtnRestoredClass === false,
    `1.4 秒后按钮文案自己回到原样（实测「${out.rivalBtnRestored}」，这一支该是「${expectedLabel}」）`);
  // 2026-12-16 03:0x 加练 社交：只能发码的宿主上「复制码」与「复制挑战码」做的是同一件事
  // （都复制 #myCode），并排两颗只会让人犹豫点哪颗 ⇒ 只许露一颗，且留下的那颗撑满整行。
  const wantActs = copiedIsLink ? 'btnCopyCode,btnCopyLink' : 'btnCopyLink';
  ok(out.boardActs === wantActs && out.boardCodeBtnHidden === !copiedIsLink,
    `榜面板发码出口只露该露脸的按钮（这一支=${copiedIsLink ? '链接' : '码'}，实测可见 [${out.boardActs}] / 隐藏=${out.boardCodeBtnHidden}）`);
  if (!copiedIsLink) {
    ok(out.boardActsW - out.boardActSpanW <= 2,
      `只剩一颗时它撑满整行（行宽 ${out.boardActsW}px / 按钮 ${out.boardActSpanW}px）`);
  }
  ok(out.rivalCodeCopied === true && out.rivalCodeBtnDone === true,
    '「复制码」那颗仍绑着同一个出口（只能发码时被藏，可发链接时才露脸）');
  ok(out.rivalLandTaken === true && out.rivalLandFloor === 7,
    `带 ?rival= 的链接开门即收下（名录里第 ${out.rivalLandFloor} 层那条）`);
  ok(String(out.rivalLandParam).indexOf('rival=') < 0, `收下后地址栏里的 rival 参数被冲掉（实测「${out.rivalLandParam}」）`);
  ok(out.rivalStrip === '/?sharecode=AAA#demo=1,2,3',
    `冲参数只去 rival，sharecode 与 hash 一个不动（实测「${out.rivalStrip}」）`);
  // 名录满 12 条时再收一位：挤掉的是最早那条，不是刚收下的这条（旧实现的切片方向是反的）
  ok(out.rivalCapLen === 12 && out.rivalCapKept === true,
    `满员时收下第 13 位，名录仍是 12 条且新那条在（实测 ${out.rivalCapLen} 条 / 新条在=${out.rivalCapKept}）`);
  ok(out.rivalCapEvictedOldest === true,
    `被挤掉的是最早那条（seed11 在 / seed0 不在 = ${out.rivalCapEvictedOldest}）`);
  // 2026-11-25：提示条只剩 ~262px 预算，挤人那句改成「（挤掉最早那条）」，全句（含「名录满」）落在榜面板那行
  ok(String(out.rivalCapWarn).indexOf('挤掉最早那条') >= 0,
    `挤掉别人的时候当面说清（实测「${out.rivalCapWarn}」）`);
  ok(out.rivalNoCodeCopied === null && String(out.rivalNoCodePill).indexOf('先打完一局') >= 0 && out.rivalNoCodeBtn === true,
    `还没通关时不拼垃圾链接，提示条 + 按钮都说清原因（复制到「${out.rivalNoCodeCopied}」/ 提示「${out.rivalNoCodePill}」）`);
  ok(String(out.rivalNoCodePill).indexOf(copiedIsLink ? '挑战链接' : '挑战码') >= 0,
    `还没码时的提示与宿主用同一个名词（实测「${out.rivalNoCodePill}」，这一支=${copiedIsLink ? '链接' : '码'}）`);
  // 结算页的分享出口：刚通关那一刻码就在屏幕上，搬不走等于没有
  ok(out.endActsInDom === true, '结算页有「把这一局发给朋友」一颗出口');
  ok(out.endActsShown === true && /^\d+x\d+$/.test(out.endBtnSize || ''),
    `胜利局面板里它真的看得见、有尺寸（实测 ${out.endBtnSize}）`);
  // 结算页两条与榜面板同一个出口 ⇒ 同一支（本地走码、真域名走链接）。判「与榜那条同支」而不是各自背文案：
  // 两处若分叉（一处发码一处发链接），玩家会在同一晚收到两条不同形状的东西。
  ok(out.endLinkHasCode === copiedIsLink && out.endBtnDone === true,
    `结算页的出口与榜面板同一支（这一支=${copiedIsLink ? '链接' : '码'}），按钮就地换字`);
  ok(out.endActsDeadShown === true && out.endDeadLinkHasCode === copiedIsLink,
    '败局也有码：灰调面板里这颗出口仍然看得见、仍然发得出去（2026-11-29 起不再藏）');
  // 摘要里的 ⓘ：整句不能只活在 title 里（触屏没有 hover，等于把那两句话锁了）
  ok(out.briefTipCount === 2 && out.briefTipHasTitle === true,
    `摘要里两处 ⓘ 都带着整句（实得 ${out.briefTipCount} 处）`);
  ok(out.briefTipSaid === true && out.briefTipFull === true,
    `点 ⓘ 弹提示条并念出整句（实测「${out.briefTipText}」）`);
  ok(out.briefTipHit >= 30, `ⓘ 的命中区高度 ≥30（实测 ${out.briefTipHit}px——行内竖直内边距不改行高，只撑命中区）`);
  ok(out.clickTarget !== null && out.clickDist >= 2, '找到一只不相邻的怪物作点击目标');
  ok(out.clickKills === 1, '只点一次怪物就自动走到跟前并完成战斗');
  ok(out.clickCleared === true && out.clickOnTile === true, '战斗后怪物消失、人物站上它的格子');
  // 打法归属（漏斗 dec）：归属由引擎给（Engine.fight 的 pick），UI 只负责计数
  ok(out.clickDecN === 1, '打法归属接线：点怪打完那一场记 n');
  const da = out.decAuto || {};
  ok(da.predBlockSave === true && da.panelUp === true, '造出「白打必死」的一场：战斗面板确实开了出来');
  ok(da.f === 1 && da.b === 0 && da.n === 0, `自动挡单记 f、不混进玩家格挡率（实测 f=${da.f} b=${da.b} n=${da.n}）`);
  ok(typeof da.hpLeft === 'number' && da.hpLeft > 0 && da.hpLeft < da.white,
    `自动挡真的救下这一场（剩 ${da.hpLeft} 血 < 白打 ${da.white}）`);
  // 残血那一场的战前面板（2026-11-24 加练游戏性焦点A）：卡上承诺的后果必须是真的发生的那一个
  const ps = out.prepSave || {};
  ok(ps.predBlockSave === true && ps.prepShown === true,
    '造出「只有格挡能活」且到了架盾层的一场，战前面板确实开了出来');
  ok((ps.picks || []).length >= 1 && (ps.picks || []).indexOf('none') < 0 && (ps.picks || []).indexOf('tangle') < 0,
    `残血那一场不摆「直接开打」「缠斗」（点下去也不会照做：引擎强制挡、格挡优先于缠斗；实测 ${(ps.picks || []).join(',')}）`);
  ok((ps.picks || [])[0] === 'block' || ps.guardOk !== true,
    `残血那一场首张就是格挡（Esc 走第一张＝最稳的那条，不是最亏的；实测 ${(ps.picks || []).join(',')}）`);
  ok((ps.deadCards || []).length === 0, `面板上不再有「撑不住」的红卡（实测 ${(ps.deadCards || []).join(',') || '无'}）`);
  ok(ps.battle === true && ps.decB === 1 && ps.decF === 0,
    `点「格挡」走真实入口 → 记玩家的格挡（实测 b=${ps.decB} f=${ps.decF}），不是被系统代挡`);
  ok(typeof ps.hpLeft === 'number' && ps.hpLeft > 0 && ps.hpLeft < ps.white,
    `这一场按格挡结算（剩 ${ps.hpLeft} 血 < 白打 ${ps.white}）`);
  // 战前卡不会出现「撑不住」的一张（2026-11-24 加练游戏性焦点A 第 2 段）：
  // 唯一会致死的那张（「直接开打」）已由 View 在 blockSave 时撤掉，缠斗由引擎 tangleInfo 滤掉。
  // 这里用真实局面（血 = 白打 + 1 撞第 5 层）验一遍：这张卡不该出现，也不该有人写着「撑不住」。
  const pl = out.prepLethal || {};
  ok(pl.prepShown === true && (pl.picks || []).indexOf('tangle') < 0,
    `血只够白打一场时，面板上不出现缠斗那张卡（引擎自己滤掉会死的交易；实测 ${(pl.picks || []).join(',') || '面板没开'}）`);
  ok((pl.dmg || []).length >= 1 && (pl.dmg || []).every((n) => typeof n === 'number' && n < pl.hp),
    `每张卡写的承伤都 < 当前血（实测 ${(pl.dmg || []).join('/')} vs ${pl.hp}）——没有一张点了必死又没有二次确认的卡`);
  ok(pl.deadText === false, '面板上不再有「撑不住」这个已无对象的死分支（前提变了要先把红字与 disabled 补回来，见 openPrep 注释）');
  ok(pl.blockBattle === true && pl.decB === 1,
    `换点「格挡」照常开战并记玩家格挡（实测 b=${pl.decB}）——限制的是卡，不是把整屏按死`);
  // 演出抛错兜底（2026-11-17 自检）：抛错不许把「战斗忙」留在 true 上，也不许把战斗层留在屏幕上
  const ab = out.battleAbort || {};
  ok(ab.syncStuck === false, '装配段抛错：战斗层没留在屏幕上（否则没有关闭按钮 = 只能刷新）');
  ok(ab.syncAborts === 1 && ab.asyncAborts === 1, `两条抛错路径都走到兜底出口（装配段 ${ab.syncAborts} / 演出中段 ${ab.asyncAborts} 次）`);
  ok(ab.asyncClosed === true, '演出中段抛错后战斗层面板自己收掉');
  ok(ab.syncKills === 0 && ab.asyncKills === 0, `抛错的那两场都没算打赢（实测 ${ab.syncKills}/${ab.asyncKills} 只）`);
  ok(ab.retryKills === 1 && ab.retryCleared === true && ab.retryAborts === 0, '抛错之后输入立刻解锁：同一次运行里再点那只怪能正常打完');
  // 结算本体抛错（Engine.fight 自己炸）：演出已收场，锁必须跟着放，否则是空屏点不动
  ok(ab.doneClosed === true, '结算本体抛错：战斗层收掉后锁没有再留着（否则空屏点不动）');
  ok(ab.doneKills === 0 && ab.doneMonster === true, `结算失败的怪留在原地、没算打赢（实测击杀 +${ab.doneKills}）`);
  ok(ab.doneMoved === true, '结算抛错后输入立刻解锁：再走一格真的动了'
    + (ab.doneMoved === true ? '' : '（现场 ' + JSON.stringify(ab) + '）'));
  // 战斗面板右上「共 N 回合」（2026-11-20 加练游戏性焦点A）：那是强度预告，不是进度条。
  // 旧写法「回合 i / N」的分子是演出刀数（压到 5），分母是真实回合数 ⇒ 13 回合的怪停在「5 / 13」。
  const br = out.bsRounds || {};
  ok(br.panelUp === true, '造出「真实回合 > 演出刀数」的一场（史莱姆 13 回合 > 5 刀），面板确实开了出来');
  ok(br.fmt === true, `右上角写法是「共 N 回合」（实测「${br.text}」）`);
  ok(br.same === true, `N 与引擎 pred.rounds 同源（实测 ${br.rounds}）`);
  ok(br.stable === true, `演出走到中途这个数不变（中途实测「${br.mid}」——变了就是又退回进度条写法）`);
  // 战中一句（2026-11-28 用户口径：一场最多说一次）：墨妖那一战全程只许横幅亮一次。
  // 原来 66% / 33% 各插一段，小塔之齿那种几刀就完的仗两段几乎连着出。
  const bol = out.bossLine || {};
  ok(bol.found === true && bol.killed === true, '造出一场真实的 Boss 战（第 3 层墨妖）并打完');
  ok(bol.says === 1, `整场 Boss 战只在中途说一句（实测横幅亮起 ${bol.says} 次）`);
  ok(!!bol.title && bol.title.length <= 14, `那一次说的是真台词（实测「${bol.title}」）`);
  const badReach = (out.shopReach || []).filter((r) => !r.ok).map((r) => r.floor + (r.stair ? '(穿楼梯)' : '(无路)'));
  ok(Array.isArray(out.shopReach) && out.shopReach.length >= 4 && badReach.length === 0,
    `八副货摊旁边都有一格「不穿楼梯」站得到人（实测 ${(out.shopReach || []).length} 副${badReach.length ? '，坏的：' + badReach.join(' / ') : ''}）`);
  ok(Array.isArray(out.shopChain) && out.shopChain.length === 4, '四座塔各取一副摊子，都跑过单击流程');
  ok(out.shopChain.every((r) => r.hasM && r.hasStart), '每层商人与可走到的起点都找得到');
  if (!out.shopChain.every((r) => r.reached && r.dialog && r.shop)) console.log('   商店链诊断：' + JSON.stringify(out.shopChain));
  ok(out.shopChain.every((r) => r.reached), '单击商店格一次就走到商人跟前（不再被教学对白打断寻路）');
  // 齿塔的旧秤只卖三样（药水/力量训练/护甲强化，12:2x 收窄），主塔那副才是满列
  // 2026-11-30：这座塔的**第一台秤**会折叠长货单（foldFirst，教「更多货」）——折叠态是首屏预算，
  // 展开态才是「货给够了」。两档一起断，否则修好折叠反而把探针顶红（本轮就是这么红的）。
  // 2026-12-02 04:2x：上界从写死的 9/3 改成 `rowsAll === stockN`（引擎这一层的货单长度）。
  // 写死数的病根 12-01 16:xx 已经犯过一次：黄钥匙下架后主塔摊只剩 8 件，这条假红了两天。
  // 齿塔那条仍单断 3 件（旧秤只卖三样是设计，不是「今天货单恰好这么长」）。
  // 2026-12-11 难度重做：矮塔货架加窥探之镜（第 2 层就买得到镜子）⇒ 齿塔 4 件。
  // 2026-12-12 04:0x：12-11「每台秤一张货单」落地后，矮塔第一摊回到 3 件（rust:2 / ash:6 / bell:2，
  // 见 D.stallGoods）——写死的 4 是 12-09 前那版货架，成了第二个真相。改成下界判：
  // data 里最短的一摊就是 3 件，少于 3 才叫货单被裁（「每摊都有货单」由 check.js 管）。
  ok(out.shopChain.every((r) => r.dialog && r.shop && r.stockN > 0 && r.rowsAll === r.stockN
    && (!r.main || r.stockN >= 5) && (r.main || r.stockN >= 3)),
    '每座塔的第一副摊子都有首会对白，之后面板打开且货架按塔给够（' +
    (out.shopChain || []).map((r) => r.tower + ':' + r.rows + '→' + r.rowsAll + '/' + r.stockN).join(' / ') + '）');
  ok(out.shopChain.filter((r) => r.main).every((r) => r.folded === true && r.rows < r.rowsAll),
    '主塔第一台秤会折叠长货单（「更多货」入口在，展开后货变多）');
  ok(out.shard && out.shard.poorGap === true, '锁芯碎片：钱不够时报「还差多少金」');
  ok(out.shard && out.shard.poorFarm === true, '锁芯碎片：告诉玩家本层还剩几只怪可刷（清空时指路下层）');
  ok(out.shard && out.shard.poorNoRawMark === true && out.shard.poorDisabled === true, '商店小字加粗真渲染（无裸星号）且买不起时按钮置灰');
  ok(out.shard && out.shard.anyRawMark === false, '整张货架的小字都不漏裸星号（重点走富文本渲染）');
  ok(out.shard && out.shard.richEnabled === true && out.shard.bought === true && out.shard.goldAfter === 274, '钱够可以买下碎片并按价扣款（300 − 26 价目；价目重做时这里与 shop 表一起改）');
  ok(out.shard && out.shard.ownedDisabled === true && out.shard.emptyHint === true, '买完变「已拥有」置灰；清空层提示回下层找钱');
  ok(out.f3UpPath === true, '带红钥匙时能走到上楼点（红门那层）');
  ok(out.f3NoKeyBlocked === true, '没有红钥匙时红门真的挡住上楼（门禁不再是摆设）');
  ok(out.firstWinBonus > 0 && out.firstWinBonus === Math.round(out.asceticEmber / 2), '解锁誓约首通额外 = 解锁成本一半（第二次不再给）');
  ok(out.avgEmber === 20 && out.avgFallback === 18, '余烬估算走近 3 局平均，无记录回退 18');
  ok(out.emberDetail === true, '结局页逐项展示本局余烬来源');
  ok(out.cleanEmber === true, '净芯之环：锁芯清 3 只 → 结算明细 +6 余烬（折算与引擎同源）');
  ok(out.lampBtn === true && out.lampLit === true, '全解锁后余烬可点亮层灯（扣 20、灯 +1）');
  ok(out.richBold === true && out.richNoHtml === true, '提示加粗生效且文案不会被当 HTML 执行');
  ok(out.hintScripts === true, '九条角色提示台词就位（含加粗重点）');
  ok(out.warnBold === true, '操作反馈里的重点也加粗');
  ok(out.hintDialog === true, '关键提示改走角色对白，点击可提前收起');
  ok(out.hintAutoClose === true, '角色提示悬挂到时自己收起，不会一直占着画面');
  ok(out.stuckBar === true, '打不过时顶栏钉住「还差多少攻击」的指引且重点加粗');
  ok(out.stuckBlind === true, '没有窥探之镜时卡关条只报「打不动」，不报差几点攻（怪的数要付 10 金）');
  ok(out.hintSpeed === true && out.hintMsScaled === true, '提示停留档位可切换且时长跟着变');
  ok(out.hintBook === true, '设置里可重看全部角色提示台词');
  ok(out.colMemory === true, '收藏图鉴：拿过的遗物/锁环写进跨局记忆');
  const totR = out.colTotalRelics, totG = out.colTotalRings;
  const totAll = totR + totG;
  ok(typeof out.colText === 'string' && new RegExp(`遗物 \\d+/${totR} · 锁环 \\d+/${totG}`).test(out.colText), '收藏收集度按全表计数');
  ok(out.colShown === true && out.colClosed === true, '收藏图鉴能打开也能关掉');
  ok(out.colCards === totAll && out.colGroups === 6, `收藏面板渲染全部藏品（${totR} 遗物 + ${totG} 锁环，4 章分组 + 成就墙 1 组）`);
  ok(out.colRelicTop >= 0 && out.colAchTop >= 0 && out.colRelicTop < out.colAchTop,
    `藏品在前、成就墙垫底（遗物组 ${out.colRelicTop}px < 成就组 ${out.colAchTop}px）`);
  ok(out.colJumpBtns === 2 && out.colJumped === true, '分区跳转签：点「成就」直达成就墙（滚动容器实滚）');
  ok(out.colGot >= 2 && out.colGot <= 4, '已获得的卡片高亮，其余置灰');
  ok(out.colHudChips === 2, 'HUD 遗物栏显示全部已获遗物（含旧十字架/幸运金币）');
  ok(Array.isArray(out.colNew) && out.colNew.length >= 2, '本局首次拿到的东西记进 collectNew（结算页「图鉴新收录」）');
  ok(out.colRemain === totAll - 4, '收藏剩余件数按全表算（全表 − 已收录 4）');
  ok(out.colDetail === true && out.colDetailHasFrom === true, '点卡片弹详情，带获取途径');
  ok(out.colDetailOff === true, '没拿到的卡片给「未获得」与去处线索');
  ok(typeof out.ringLore === 'string' && out.ringLore.length >= 12,
    `点已获得的锁环卡，详情条给出那句来历（实得「${String(out.ringLore).slice(0, 14)}…」）`);
  ok(out.colDetailAnim === 'popIn 0.16s', `详情条有进场动效（实得 ${out.colDetailAnim}——零过渡就是硬切）`);
  ok(out.colNextCount === 3, '收藏面板顶部给「下一件」三件待补');
  ok(out.colNextHasFrom === true, '「下一件」带去处线索');
  ok(out.colNextDetail === true, '点「下一件」也能看详情');
  ok(out.ringStat === true, '锁环使用统计：选中与通关各记一笔');
  ok(out.ringStatCard === true, '图鉴卡片上显示「选过几次」');
  ok(out.statBoard === true, '构筑档案：共选次数 / 最常用 / 胜率最高都在');
  // 图鉴剪影（11-17 收敛轮抓到的闸门盲点：paintIcon 失败会把 canvas remove，整列留白却全绿）
  ok(out.codexRows > 20 && out.codexIcons === out.codexRows,
    `图鉴每一行都有剪影图标（行 ${out.codexRows} / 图标 ${out.codexIcons}——少一块就是 paintIcon 没画出来）`);
  // 判据换「不透明本体覆盖率（alpha≥200）」（2026-12-04）：旧的「近黑占比 8–92%」量的其实是
  // **这一格是哪套管线画的**——矢量平涂 11–38%、位图带 rim 与渐变 5–25%，同一只怪冷/热两态
  // 能差 20 个点（`W` 怨灵热态 5–6% 假红、冷态 16–21% 假绿）。覆盖率实测冷 13–39 / 热 14–32，
  // 带 8–70 两态都留余量，空白（0）与糊成整块墨（>70）照样红。近黑占比仍打印，只作诊断。
  ok(Array.isArray(out.codexOpaque) && out.codexOpaque.length === out.codexRows
    && out.codexOpaque.every((p) => p >= 8 && p <= 70),
  `每格剪影本体真的画在画布上（不透明覆盖率 ${(out.codexOpaque || []).slice(0, 6).join('% / ')}%…，`
    + `全 ${(out.codexOpaque || []).length} 格都在 8–70%；近黑占比仅诊断：${(out.codexDark || []).slice(0, 3).join('% / ')}%）`);
  // 无名之镜点开图鉴（2026-11-18 焦点D）：它自带面板，chip 点下去要翻开图鉴而不是念说明书
  ok(out.scoutChip === true && out.scoutOpensCodex === true, '点顶栏的无名之镜会直接翻开怪物图鉴');
  ok(out.scoutChipGone === true, '（探针自检）撤掉 relic_scout 后 chip 真的消失，说明上一条测的是它');
  // 守誓之盾（2026-11-18 叙事体检）：密道最里侧那面盾是八件剧情遗物里唯一一件哑的——
  // 名字里有「誓」，与开局立誓同词根，拿到手却只有一行数值 toast。这里守的是「玩家真走上去会对白」。
  ok(out.wardGot === true && out.wardStepped === true, '走到密道那面盾上真的拿到守誓之盾');
  ok(out.wardDialog === true, '拿盾的同时对白自己开（不是只弹一行数值 toast）');
  const wardText = (out.wardSnaps || []).join(' ');
  ok(wardText.indexOf('誓') >= 0, `对白里写出了这个名字的词根「誓」（快照 ${(out.wardSnaps || []).length} 张）`);
  ok((out.wardSnaps || []).filter((t, i, a) => t && t !== a[i - 1]).length >= 2,
    `至少两句不同的话（只有一句就成了标语，不是碎片）——实得「${(out.wardSnaps || []).filter(Boolean).slice(-1)[0] || ''}」`);
  ok(out.wardClosed === true, '跳过之后对白真的收起（别把玩家按在这一屏）');
  // 激励视频（IAA 红线）：默认关闭是硬要求——线上不允许出现任何广告按钮
  ok(out.adDefaultOff === true, '未接真广告位时默认走模拟广告（2026-12-15 用户：广告现在是模拟广告就行）');
  ok(out.adOffAfterToggle === true, '设置里明确关掉模拟广告后不可用（关了才藏）');
  // 槽位表＝设计本身：卡点全在玩家自己打开的面板里（死亡页/结算/商店/祭坛），
  // 一条插屏、一个横幅都不许有。这条断言随 2026-11-30 的广告体系一起扩到四格，
  // 12-12 20:0x「第五格 aid（打不过时借一层力/赊一笔）」进了实现（commit 46e0cc0）
  // 却没进这张表 ⇒ 闸门从那天起恒红，后面每一轮都会以为是自己的锅。
  // 扩的时候仍然只许往这张表里加、加的东西必须挂在玩家自己打开的面上，
  // 别把「进楼层弹一个」这类东西塞进来。
  const AD_SLOTS = ['revive', 'ember', 'supply', 'reroll', 'aid', 'firstaid'];   // 2026-12-15 加低血急救位
  ok(Array.isArray(out.adSlots) && out.adSlots.length === AD_SLOTS.length
    && AD_SLOTS.every((k) => out.adSlots.indexOf(k) >= 0),
  `卡点槽位齐全（复活/余烬/赊金/换一批/借力/低血急救），不做插屏横幅——实得 ${JSON.stringify(out.adSlots || [])}`);
  ok(out.adImmediateFalse === true && out.adBadSlot === true, '不可用或非法槽位时立刻回调 false，不挂起调用方');
  ok(out.deathEmberDetail === true, '败局结算逐项展示本局余烬来源（不再只给一个总数）');
  ok(out.deathEmberNum === '✦4余烬', `败局余烬总数 = 明细合计（40 只 → +4，实测 ${out.deathEmberNum}）`);
  ok(out.adNoBtn === true, '默认状态下死亡页不出现广告按钮');
  ok(out.adBtnShown === true && out.adBtnPending === true, '桩模式下按钮显形且点击后进入等待态');
  ok(out.adRevived === true && out.adRevivedHp > 0 && out.adReviveFlag === true, '看完视频原地复活：血回四成、over 复位、次数入档');
  // 调试入口总门（js/devgate.js）：上线域名下一律失效，否则一个 ?ads=1 就能白拿复活
  ok(out.devGateLoaded === true, '调试总门已加载（js/devgate.js）');
  ok(out.devGateLocal === true, '本地预览（localhost / 127.0.0.1 / file://）判为可调试');
  ok(out.devGateProd === true, '上线域名 / 相似域名 / 反代域名一律判为不可调试');
  ok(out.devGateHere === true, '本机探针自身跑在本地（门没把自家闸门关掉）');
  ok(out.renderErrors === 0, `整轮 UI 自检零渲染异常（rAF 兜底探针）——实得 ${out.renderErrors}${out.renderErrorSample && out.renderErrorSample.length ? '：' + JSON.stringify(out.renderErrorSample) : ''}`);
  // 顶栏徽记预算（规格卡「顶栏徽记预算」行）：一组读数格最多 3 格同场，且不许把钥匙挤变形
  const hb = out.hudBudget || {};
  const hbKeys = Object.keys(hb);
  ok(hbKeys.length === 6, '顶栏徽记预算：六组满载组合都量到了');
  ok(hbKeys.every((k) => hb[k].pips <= 3), `可见徽记 ≤ 3 格（实测 ${hbKeys.map((k) => k + '=' + hb[k].pips).join(' ')}）`);
  ok(hbKeys.every((k) => hb[k].clipped.length === 0), '徽记一格都没被裁到内边距外');
  ok(hbKeys.every((k) => hb[k].over <= 0), `徽记区不横向溢出（实测 over ${hbKeys.map((k) => hb[k].over).join('/')}）`);
  ok((hb.base && hb.base.rowH <= 24) && (hb.rings3 && hb.rings3.rowH <= 24),
    `三枚锁环 + 三件遗物仍是一行（${hb.base && hb.base.rowH}px / ${hb.rings3 && hb.rings3.rowH}px）`);
  ok(hb.full && hb.full.rowH <= 46, `决战线满载最多两行（${hb.full && hb.full.rowH}px，上限 46）`);
  ok(hb.full && hb.full.kids.every((s) => !/^keytag/.test(s) || /x21$/.test(s)),
    '钥匙不被挤扁（仍是 39×21，文字不折行）');
  // 遗物全表（11 件，比一局真实上限 9 件更狠）+ 三锁环 + 三徽记：顶栏宽度预算此前只按三件遗物量过
  ok(hb.relicmax && hb.relicmax.over <= 0,
    `遗物全表满载不横向溢出（over ${hb.relicmax && hb.relicmax.over} / 行高 ${hb.relicmax && hb.relicmax.rowH}px / kids ${hb.relicmax && hb.relicmax.kids.join(' ')}）`);
  // 战斗面板提示行（三把打法互斥）：按下任一把之后，面板上不许再有任何能点的打法，
  // 提示行也不许再说「可点下面的打法」——那是叫人点一块已经点不动的东西
  const bh = out.bsHint || {};
  ok(bh.prepUp === true, '战前面板探针：第 5 层那一战先弹战前面板');
  ok(Array.isArray(bh.picks) && ['block', 'guard', 'tangle'].every((k) => bh.picks.indexOf(k) >= 0),
    `三把打法同屏可挑（实测 ${JSON.stringify(bh.picks)}）`);
  ok(bh.panelUp === true, '选完打法后战斗面板真的开了');
  // 战前面板的键盘入口（2026-11-24 19:5x 加练·美术焦点B）：`pickPrepByKey` 收 1–9，面板却一个字没写——
  // 同一作里立誓页写「或 ← → 切换、Enter 确认」、回响写「也可按 1 / 2 / 3」，只有最新这屏把键盘当暗能力。
  // 上限还必须随卡片数走：三张卡却写「1–4」，那个键按下去没有任何反应（属教错，不是少写）。
  // 2026-12-04：这句改成按输入能力分流（触屏没有数字键）。闸门跟着改成「渲染 == 模型」——
  // 拿本机实测能力去算模型该吐的那两句，而不是背一句写死的文案（背文案的闸门在触屏上会假红或假绿）。
  ok(bh.canKey === true || bh.canKey === false, `探针读到了本机输入能力（key=${bh.canKey}）`);
  ok(bh.prepHint === bh.wantFirst || bh.prepHint === bh.wantHint,
    `提示行＝按本机输入能力算出来的那句（key=${bh.canKey} / 实测「${bh.prepHint}」/ 期望「${bh.wantHint}」）`);
  ok(((bh.prepHint || '').indexOf('按') >= 0) === (bh.canKey === true),
    `键位提示只在有键盘时出现（key=${bh.canKey} / 实测「${bh.prepHint}」）`);
  ok(bh.prepHintOver === 0,
    `提示行不被横向裁掉（实测溢出 ${bh.prepHintOver}px / 行高 ${bh.prepHintH}px）`);
  // 战前面板 → 战斗层是同一种暗，中间不许闪一帧棋盘（2026-11-24 加练美术焦点C）。
  // 判据是「30ms 后遮幕的实测不透明度」：走通用 0.18s 淡入时只有 ~0.2，同帧就位是 1。
  ok(typeof bh.veilAlpha === 'number' && bh.veilAlpha >= 0.9,
    `选完打法 30ms 时遮幕已就位，不闪棋盘（实测 opacity ${bh.veilAlpha}）`);
  ok(bh.liveAfter === 0, `战斗里不再留能点的打法按钮（实测 ${bh.liveAfter}）`);
  // 自动战备（2026-11-28，用户口径「撞怪直接打，买了神器才自动挑」）：
  // 三场真实链路——没买罗盘 / 买了且开 / 买了但关；判据是「面板弹没弹」与「提示行按哪种打法」。
  const ap = out.autoPrep || {};
  const apRuns = ap.runs || [];
  const apOf = (label) => apRuns.filter((r) => r.label === label)[0] || {};
  ok(apRuns.length === 3 && apRuns.every((r) => r.killed),
    `自动战备探针：三场都真的打完了（${apRuns.map((r) => r.label + ':' + (r.killed ? 'ok' : 'fail')).join(' ')}）`);
  ok(apOf('no-relic').prep === false && apOf('no-relic').panel === true,
    '没买战备罗盘：撞怪不弹面板，直接进战斗');
  ok(apOf('no-relic').switch === false, '没买战备罗盘：右侧不出现开关（不摆按了没用的控件）');
  ok(apOf('relic-on').prep === false && apOf('relic-on').switch === true
    && /格挡|架盾/.test(apOf('relic-on').hint || ''),
    `买了罗盘且开着：不弹面板，但这一场自动用了打法（实测「${apOf('relic-on').hint}」）`);
  ok(!/格挡|架盾/.test(apOf('relic-off').hint || ''),
    `开关关掉：同一场回到白打（实测「${apOf('relic-off').hint}」）`);
  ok(/按「格挡」打/.test(bh.after || ''), `战斗提示行回显已选打法（实测：${bh.after}）`);
  ok(!/可点下面的打法/.test(bh.after || ''), '战斗中不再说「可点下面的打法」');
  // 战前面板装配抛错（2026-11-24 自检）：battleBusy 在面板这段是置真的，没有 catch 就会永久锁住输入。
  // 判据四条：异常不外泄 / 面板不留半开 / 这一战按「直接开打」落空但怪没被吃掉 / 修好之后还能打完。
  const pf = out.prepFallback || {};
  ok(pf.threwOut === false, '面板装配抛错不许冒到点击调用外面（冒出去说明锁没人放）');
  ok(pf.aborts >= 1, `兜底把这一战交给演出逃生口（实测 ${pf.aborts} 次）`);
  ok(pf.open === false && pf.stuckScene === false,
    `抛错后面板与战斗层都不许留在屏幕上（面板 ${pf.open} / 战斗层 ${pf.stuckScene}）`);
  ok(pf.noKill === true && pf.monsterKept === true, '这一战没算数，怪留在原地可重打');
  ok(pf.retryKills === 1 && pf.retryCleared === true,
    `修好后再点同一只怪能正常结算（击杀 +${pf.retryKills} / 格子已清 ${pf.retryCleared}）`);
  // 设置写盘失败（2026-11-24 自检，消化 11-18 面 5 待办）：空 catch 会让「改完设置关掉再进就回落」
  // 这件事全程无声。判据：提示条挂出来、日志留一行、只报一次、恢复后真的写进去了。
  const cf = out.cfgFail || {};
  ok(cf.shown === true && /设置存不下/.test(cf.pill || ''),
    `设置写不上时要挂提示条（实测「${cf.pill}」）`);
  ok(cf.logged === true, '设置写不上时日志留一行（提示条会自己消失，履历要留在账上）');
  ok(cf.again === false, '同一句只报一次（恢复后再改设置不许重复弹）');
  ok(cf.saved === true, '恢复写盘后设置真的落盘了（没有因为一次失败就再也不写）');
  // 楼层卡的层名氛围句要读得完（2026-11-24 加练·叙事）：19~36 字的环境叙事此前一律挂 2.1 秒，
  // 按 6 字/秒只读得下十二三个字。判据是「读得完」而不是「等于某个常数」——
  // 实现换成别的算法也该过，只有又写死一个短时长才会红。
  const fr = out.floorRead || {};
  const frDelays = fr.delays || [];
  const frChars = fr.chars || [];
  const frMin = frDelays.length ? Math.min.apply(null, frDelays) : 0;
  const frMax = frDelays.length ? Math.max.apply(null, frDelays) : 0;
  const frMaxChars = frChars.length ? Math.max.apply(null, frChars) : 0;
  ok(frDelays.length >= 13 && frMin >= 3000,
    `最短的楼层氛围句也要挂够 3 秒（实测 ${frDelays.length} 层 / 最短 ${frMin}ms）`);
  ok(frMax >= frMaxChars * 120,
    `最长那句（${frMaxChars} 字）按 8 字/秒给够阅读时间（实测 ${frMax}ms ≥ ${frMaxChars * 120}ms）`);
  ok(frMax > frMin, `时长随字数分档，不是又一个写死的常数（${frMin}ms ↔ ${frMax}ms）`);
  ok(fr.realLong >= 3600,
    `最长那层真挂到 4 秒以上再收（实测等 ${fr.realLong}ms；读数骗人会在这里露馅）`);

  // 键盘面（2026-11-16 21:xx）：立誓页可键盘 / 浮层挡走人 / Esc 覆盖 / 输入框隔离
  const kb = out.kbd || {};
  ok(kb.cards >= 4, `立誓页出全量卡（实测 ${kb.cards} 张）`);
  ok(kb.focus0 === 0 && kb.focus1 === 1 && kb.focusNoDup === 1,
    `立誓页 ← → 移动高亮且只亮一格（实测 ${kb.focus0} / ${kb.focus1} / 亮 ${kb.focusNoDup} 格）`);
  ok(kb.wrap === kb.cards - 1, `高亮在首尾循环（← 两次落到第 ${(kb.wrap || 0) + 1} 张）`);
  ok(kb.enterVow === kb.enterWant && kb.enterClosed === true,
    `Enter 真的选了高亮那张（${kb.enterVow} / 页已关：${kb.enterClosed}）`);
  ok(kb.digitVow === kb.digitWant, `数字键直选（按 2 → ${kb.digitVow}）`);
  // 2026-12-03：另一会话把首屏预算收到 4 行字，键盘提示行换成「点一张开始」。
  // 键盘本身仍然好用（上面三条 ← → / Enter / 数字键都实测通过），这条只量「有没有一行指路」，
  // 不再钉死具体措辞——否则每次改文案都要跟着改断言，最后变成「断言追着文案跑」。
  ok(!!kb.hint && /点一张|← → 切换|键盘/.test(kb.hint),
    `立誓页有一行指路（键盘已由上面三条实测；实测「${kb.hint}」）`);
  ok(kb.stayHintBook === true && kb.stayReset === true && kb.stayCollection === true,
    `整屏浮层开着时方向键走不动人（速查卡 ${kb.stayHintBook} / 重置确认 ${kb.stayReset} / 图鉴 ${kb.stayCollection}）`);
  ok(kb.escHintBook === true && kb.escReset === true && kb.escBoard === true && kb.escCollection === true,
    `Esc 覆盖所有可取消浮层（速查卡 ${kb.escHintBook} / 重置确认 ${kb.escReset} / 榜单 ${kb.escBoard} / 图鉴 ${kb.escCollection}）`);
  ok(kb.fieldDPrevented === false && kb.fieldArrowPrevented === false,
    '过滤框里打字不被移动分支吃掉（d / ← 都不 preventDefault）');
  // 2026-12-16 02:0x（H5 重看簿）：未读不再变暗（opacity 1）+ 右缘金点，有未读的组标题右端出
  // 「金点＝没读过」；关键字过滤真的藏条目（原先 .hb-item 是 flex 盖掉 [hidden]，只藏了组标题）。
  ok((kb.hbUnseenN || 0) >= 1 && kb.hbUnseenOpacity === '1' && kb.hbUnseenDot !== 'none'
    && kb.hbUnseenDotContent === '""',
    `未读条目不靠变暗（opacity ${kb.hbUnseenOpacity}，${kb.hbUnseenN}/${kb.hbItems} 条）+ 右缘金点（宽 ${kb.hbUnseenDot}）`);
  ok((kb.hbLegendN || 0) >= 1 && /金点＝没读过/.test(String(kb.hbLegend || ''))
    && (kb.hbLegendN || 0) <= (kb.hbGroupN || 0),
    `有未读的组标题右端出说明「金点＝没读过」（${kb.hbLegendN}/${kb.hbGroupN} 组，实得 ${kb.hbLegend}）`);
  ok(kb.hbShownAll >= 10 && kb.hbShownKw === kb.hbHitKw && kb.hbShownKw < kb.hbShownAll
    && kb.hbShownReset === kb.hbShownAll,
    `关键字过滤真藏条目（全量 ${kb.hbShownAll} → 「格挡」${kb.hbShownKw}＝命中 ${kb.hbHitKw} → 清空 ${kb.hbShownReset}）`);
  // 2026-12-16 05:0x（加练 游戏性 焦点A）：过滤 0 命中时出空态一句（总数 + 下一步动作），
  // 打开时不显、有命中不显、清空即收起（原来是整块空白、面板骤缩，一句交代都没有）。
  ok(kb.hbEmptyInit === false && kb.hbEmptyZero === true && kb.hbShownZero === 0
    && kb.hbEmptyHit === false && kb.hbEmptyReset === false
    && /没有匹配的台词（共 \d+ 条）· 换个词，或清空过滤框/.test(String(kb.hbEmptyText || '')),
    `过滤 0 命中出空态（初始 ${kb.hbEmptyInit} / 0 命中 ${kb.hbEmptyZero}·可见 ${kb.hbShownZero} 条 / 有命中 ${kb.hbEmptyHit} / 清空 ${kb.hbEmptyReset}，原文「${kb.hbEmptyText}」）`);

  // 2026-12-16 04:0x 加练·叙事：格挡台词里的 {compass} 现算（真值经 __tm.compassText 取，不抄源码）
  const cp = out.compass || {};
  ok(typeof cp.rust1 === 'string' && cp.rust1.indexOf('战备罗盘') >= 0 && cp.rust1.indexOf('第 5 层') >= 0
    && cp.rust1.indexOf('没有罗盘') < 0,
    `锈塔 1 层（捡盾谱那层）指到本塔第 5 层的秤（实测「${cp.rust1}」）`);
  ok(typeof cp.rust5 === 'string' && cp.rust5.indexOf('这一层') >= 0 && cp.rust5.indexOf('战备罗盘') >= 0,
    '站在卖罗盘那层上说「这一层」（不叫玩家再跑一趟）');
  ok(typeof cp.ash1 === 'string' && cp.ash1.indexOf('没有罗盘') >= 0,
    '灰塔（全塔没有卖罗盘的秤）才说「这座塔里没有罗盘」');
  ok(typeof cp.main3 === 'string' && cp.main3.indexOf('战备罗盘') >= 0 && /这一层|第 3 层/.test(cp.main3),
    '无名塔照常指到卖罗盘的秤');

  if (bad) console.log('  诊断：' + JSON.stringify(out).slice(0, 700));
  console.log(bad === 0 ? '✓ UI 自检通过' : `✗ UI 自检 ${bad} 项失败`);
  process.exit(bad ? 1 : 0);
})();
