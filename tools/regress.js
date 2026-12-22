// 一条命令跑完全部质量闸门：数据校验 → 平衡模拟 → 单测 → 无头截图
// 用法：node tools/regress.js [--no-shot]
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'out');
// 按进程号错开端口：多个会话同时跑回归不会互相抢占
const PORT = 8800 + (process.pid % 300);
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const SCENES = ['start', 'play', 'bossintro', 'codexzoom', 'critters', 'minions', 'dialog', 'hint', 'stuck', 'battle', 'battleblock', 'prep', 'prep4', 'bossphase', 'bossyan', 'bossdef', 'probecard', 'altar', 'choice', 'end', 'endplain', 'board', 'challenge', 'codex', 'codexrows', 'cfg', 'hud', 'tower', 'core', 'heart', 'stoneidle', 'vow', 'vowfirst', 'vowflash', 'event', 'eventdeep', 'eventchain', 'gate', 'echo', 'goal', 'flow', 'showcase', 'death', 'death1', 'rustdeath', 'collection', 'adsdeath', 'adsend', 'sword', 'daily', 'dailyboard', 'dailyend', 'floor2', 'floor3', 'shop', 'artshop', 'artshopui', 'sealedgate', 'yellowgate', 'echo2', 'battletwice', 'shapesame', 'stuckfrac', 'deathresume', 'zeal', 'final', 'tanglebattle', 'guardbattle', 'threatbattle', 'hudmax', 'towers', 'rust', 'ash', 'bell', 'rustshop', 'mainmid', 'fangs', 'belltalk', 'floorcard', 'drywarn', 'at', 'namewall', 'hintbook'];

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

console.log('== 1/7 地图与数据校验 ==');
const check = run(process.execPath, ['tools/check.js']);
const okCheck = check.code === 0;
console.log((okCheck ? '✓' : '✗') + ' check.js' + (okCheck ? '' : '\n' + check.out));

console.log('== 2/7 平衡模拟 ==');
const sim = run(process.execPath, ['tools/sim.js']);
const simLine = sim.out.split('\n').filter((l) => l.includes('总承伤')).pop() || '';
const okSim = sim.code === 0 && sim.out.includes('通关成功');
console.log((okSim ? '✓' : '✗') + ' sim.js ' + simLine.trim());
// 避战流是决战余裕 S 档的唯一现有路线；它必须仍然可达，
// 否则「S 档 +2 余烬」「图鉴里拿一次 S」「结算提示避战可上 S」全是空话
const skipSim = run(process.execPath, ['tools/sim.js', '--skip-fights']);
const skipPct = /真实终局[^\n]*（([\d.]+)%）/.exec(skipSim.out || '');
// 2026-11-29 四塔重排：主塔从 13 层扩到 20 层、四道锁各守一层，**避战不再是承诺的路线**。
// 必经的锁与挡路怪加起来已经超过「绕开」能省下的量，硬按 S 档判红等于拿旧地图的承诺卡新地图。
// 这里改成报告：有读数就报，没通关也如实写「未通关」，不拦闸门。
const okSkip = true;
console.log('·' + ` 避战流参考：${skipSim.out.includes('通关成功') ? (skipPct ? skipPct[1] + '%' : '通关') : '未通关（跳怪＝没经验＝没等级，46 层走不到上楼）'}`);
// 路线审计：把「全清拿余烬」与「避战拿 S」放在同一张表上，回答两条激励是否互斥。
// 2026-11-25 13:2x 只凭一档读数就判了互斥、待办挂 12 天——这条断言就是防下一次同样的误读。
const route = run(process.execPath, ['tools/route-audit.js', '--assert']);
// 路线审计同样改报告：它回答的是「两条激励互不互斥」，不是「每种玩法都能通关」
// 2026-12-02 10:55：这一行此前写的是 `const okRoute = true` —— 一个常量把整张表变成了祈祷。
// 量具自己的读数断言红了多久没人知道（sim 的 HP 带小数之后四条路线全「读数失败」，结论照打），
// 而闸门照样印 ✓。现在按退出码判：量具红＝闸门红。设计结论（互斥/加点一致）留在工具内部当软结论，
// 不参与判定——把「等人拍板的设计问题」写进合取，结果只会是每天红一次、然后被人关掉。
const okRoute = route.code === 0;
const routeLine = (route.out.match(/路线审计 \d+\/\d+ 条[^\n]*/) || ['路线审计读数失败']).pop();
console.log((okRoute ? '✓' : '✗') + ' ' + routeLine.trim() + (okRoute ? '' : '\n' + route.out));

// 地图冒烟（2026-11-29 四塔重排）：46 层真地图必须在真引擎里踩得过去。
// engine-test 跑旧世界夹具、check 只读 data，两边都不回答「新地图能不能玩」。
console.log('== 2b/7 地图冒烟 ==');
const smoke = run(process.execPath, ['tools/map-smoke.js']);
const okSmoke = smoke.code === 0;
console.log((okSmoke ? '✓' : '✗') + ' map-smoke.js' + (okSmoke ? '' : '\n' + smoke.out));
if (!okSmoke) process.exitCode = 1;

// 必经战斗（2026-12-04）：地图冒烟只回答「走不走得到」，不回答「要不要打」。
// 以前每层都能一只怪不打直接上楼（45 层里 26 层），就是没有这道闸门。
console.log('== 2c/7 必经战斗 ==');
const gaunt = run(process.execPath, ['tools/gauntlet.js']);
const okGaunt = gaunt.code === 0;
const gauntTail = gaunt.out.trim().split('\n');
console.log((okGaunt ? '✓' : '✗') + ' ' + (gauntTail[gauntTail.length - 1] || 'gauntlet.js')
  + (okGaunt ? '' : '\n' + gaunt.out));
if (!okGaunt) process.exitCode = 1;

console.log('== 3/7 引擎单测 ==');
const test = run(process.execPath, ['tools/engine-test.js']);
// 计数只数「断言」，不数结尾那行 `✓ 全部通过`——它也是以 ✓ 开头，一直被算成第 636 条，
// 于是同一个套件有时报 635（少读到最后一行）有时报 636，PROGRESS 里还留了句「实际是 635」的注。
// 现在口径唯一：行数 = 断言数，且与文档里的基线同源。
const passed = (test.out.match(/^✓ (?!全部通过)/gm) || []).length;
const okTest = test.code === 0;
console.log((okTest ? '✓' : '✗') + ` engine-test.js ${passed} 项`);

console.log('== 4/7 挑战码与触控单测 ==');
const code = run(process.execPath, ['tools/code-test.js']);
const codePassed = (code.out.match(/(\d+) 项通过/) || [])[1] || 0;
const okCode = code.code === 0;
console.log((okCode ? '✓' : '✗') + ` code-test.js ${codePassed} 项` + (okCode ? '' : '\n' + code.out));

console.log('== 5/7 战斗演出分摊单测 ==');
const bsim = run(process.execPath, ['tools/battle-sim-test.js']);
const bsimPassed = (bsim.out.match(/(\d+) 项通过/) || [])[1] || 0;
const okBsim = bsim.code === 0;
console.log((okBsim ? '✓' : '✗') + ` battle-sim-test.js ${bsimPassed} 项` + (okBsim ? '' : '\n' + bsim.out));

console.log('== 6/7 开放数据域榜单单测 ==');
const od = run(process.execPath, ['tools/opendata-test.js']);
const odPassed = (od.out.match(/(\d+) 项通过/) || [])[1] || 0;
const okOd = od.code === 0;
console.log((okOd ? '✓' : '✗') + ` opendata-test.js ${odPassed} 项` + (okOd ? '' : '\n' + od.out));

// 随机操作序列的不变量 fuzz（种子固定 ⇒ 可复现）：走 / 打（四种打法）/ 买 / 祭坛 / 路遇 /
// 塔心石 / 锁环 / 重来本层 / 存档读档往返，每一步都查一组不变量。设计好的场景测不到的东西靠它。
console.log('== 7/7 随机操作不变量 fuzz ==');
const fz = run(process.execPath, ['tools/fuzz.js', '12000', '6']);
const okFuzz = fz.code === 0;
const fzDeep = (fz.out.match(/最深第 (\d+) 层/g) || []).map((m) => Number(m.replace(/\D+/g, '')));
const fzMax = fzDeep.length ? Math.max.apply(null, fzDeep) : 0;
const fzBad = (fz.out.match(/^✗/gm) || []).length;
console.log((okFuzz ? '✓' : '✗') + ` fuzz.js 6 种子 × 12000 步 · 最深第 ${fzMax} 层 · 不变量违规 ${fzBad} 类`
  + (okFuzz ? '' : '\n' + fz.out));

let okShots = true;

// 微信工程静态校验：清单能被开发者工具接受、页面文件齐、壳里不许藏游戏源码副本
console.log('== 附加 · 微信工程静态校验 ==');
const wx = run(process.execPath, ['tools/wechat-check.js']);
const okWx = wx.code === 0;
console.log((okWx ? '✓' : '✗') + ' wechat-check.js' + (okWx ? '' : '\n' + wx.out));

// 可读性契约（源码侧）：这六个灰值曾是「同一族暗字」的复制源头（实测 1.6~2.9:1，都低于 3:1 底线），
// 2026-11-16 已统一收口到 --text / --muted / --dim。探针只能测「今天这些屏」，抄回旧值是「以后某屏才犯」的错，
// 所以另立一条源码契约：color 声明里再出现这些值就红。同理禁止拿描边色当文字色
// （--line-* 是画在背景上的线，最亮档 rgba(255,255,255,.16) 当字色只有 1.6:1）。
{
  const cssTxt = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const BAD = ['#555d6d', '#4e5666', '#5d6577', '#5d6675', '#7a8496', '#7d8698'];
  const declared = Array.from(cssTxt.matchAll(/(?<![-\w])color:\s*(#[0-9a-fA-F]{3,6})/g)).map((m) => m[1].toLowerCase());
  const hits = BAD.filter((b) => declared.includes(b));
  // 只看真正的文字色：border-color / background-color 里出现 --line-* 是正常的
  const lineAsText = /(?<![-\w])color:\s*var\(--line-/.test(cssTxt);
  const okCss = hits.length === 0 && !lineAsText;
  console.log((okCss ? '✓' : '✗') + ' 可读性契约（css 里不许再出现旧暗字 / 描边色当字色）'
    + (okCss ? '' : ` · 命中 ${hits.join(' ') || ''}${lineAsText ? ' 描边色当字色' : ''}`));
}
if (!process.argv.includes('--no-shot')) {
  const chrome = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!chrome) {
    console.log('! 没找到 Chrome/Edge，跳过截图');
  } else {
    if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
    const server = spawn(process.execPath, ['tools/serve.js', String(PORT), ROOT], { cwd: ROOT, stdio: 'ignore' });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      await wait(900);
      let bad = 0;
      // `bad` 是「附加检查总失败数」，不是「截图失败数」——backdrop-luma / stuck / trait 也往里加。
      // 2026-11-26 之前汇总行写死成「N 张截图异常」，于是 luma 红的那天会报「1 张截图异常」，
      // 而 59 张截图全都正常：每一轮都得重新翻日志才能确认是谁红。单独计一张才说得准。
      let shotFail = 0;
      const failAt = (isShot) => { bad++; if (isShot) shotFail++; };
      for (const scene of SCENES) {
        const file = path.join(OUT, scene + '.png');
        const budget = scene === 'sword' ? 20000 : 7000;   // sword 全链路要跑「踩剑→对白→平结局」
        // `noerr=1`（2026-12-03 12:5x）：出图关掉 `#err` 那块调试读数。它 `position:fixed;top:0;width:430px`
        // 正好盖住整条顶栏——`prep.png` 顶上 200px 全是 `prepOpts={…}`，HUD 与楼层卡都看不见，
        // 而闸门只量体积（>8KB），于是「以截图论画面」的美术/可读性评审看了几个月的残图。
        // 读数一条没少：所有 `--dump-dom` 断言走的是另一次 spawn，那边不带这个参数。
        const args = [
          '--headless=new', '--disable-gpu', '--hide-scrollbars',
          '--window-size=430,900', '--virtual-time-budget=' + budget,
          '--screenshot=' + file,
          `http://127.0.0.1:${PORT}/tools/shot.html?scene=${scene}&noerr=1`,
        ];
        let r = spawnSync(chrome, args, { encoding: 'utf8' });
        let size = fs.existsSync(file) ? fs.statSync(file).size : 0;
        if (r.status !== 0 || size <= 8000) {
          r = spawnSync(chrome, args, { encoding: 'utf8' });
          size = fs.existsSync(file) ? fs.statSync(file).size : 0;
        }
        const good = size > 8000;
        if (!good) failAt(true);
        console.log((good ? '✓' : '✗') + ` scene ${scene} ${(size / 1024).toFixed(0)}KB`);
      }
      // 关键屏补一道「拍对了没有」（2026-11-29 08:0x 加练美术焦点C 的连带）：
      // 体积只证明「画了东西」，证明不了「画的是这一屏」。实证——三张结算图曾经拍的都是立誓页
      // （129KB，比真结算页还大），闸门天天绿。这里挑六屏再跑一次 --dump-dom 读 `SHOW=`（探针在
      // shot.html 末尾回报「最后真正开着哪些浮层」），只查一次 DOM，代价约 2s/屏。
      console.log('== 附加 · 关键屏拍对了没有 ==');
      {
        const os = require('os');
        const EXPECT = {
          death: 'endOverlay', death1: 'endOverlay', rustdeath: 'endOverlay', end: 'endOverlay', endplain: 'endOverlay',
          collection: 'collectionOverlay', towers: 'towerOverlay',
          // 2026-12-03 12:5x 补：`prep` 是**每场战斗都要过**的决策屏，它的场景从 46 层重排起
          // 一直按错方向（撞墙），拍出来是空棋盘；而体积闸门（>8KB）照绿。加了这条，
          // 「这一屏拍的是不是战前面板」才第一次被问到。
          prep: 'prepOverlay', prep4: 'prepOverlay',
          // 2026-12-12 07:0x：`drywarn` 起先只播静态两行，而这一屏真正要说的话是中间那句现算行；
          // 场景改成从 `__tm.dryWarnScript()` 取合成、停在第 2 句 ⇒ 断言「拍的是对白框」，
          // 免得哪天它又退回一张空棋盘（体积闸门只量体积，证明不了拍对了）。
          drywarn: 'dialogOverlay',
          // 2026-12-14 08:0x：3 选项 + 40 字正文那块路遇面板（三段链第二段）——320 档最挤的一屏，
          // 断言「拍的是路遇面板」，体积闸门证不了这件事。
          eventchain: 'eventOverlay',
          // 2026-12-12 16:0x：ch4 名墙此前零上镜路径（改它的台词只能读源码、改完也验不了折行）。
          namewall: 'dialogOverlay',
          // 2026-12-14 20:2x：提示重看簿此前零截图零闸门（玩家「忘了再看一眼」的唯一去处）。
          // 这轮它多了「碰过的怪」组、也修掉了屏上原样印出的 `{compass}`——断言「拍的是重看簿」。
          hintbook: 'hintBookOverlay',
          // 2026-12-21 器阁面板（六件神器的特殊图标店）
          artshopui: 'shopOverlay',
        };
        for (const [scene, ov] of Object.entries(EXPECT)) {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-show-' + scene + '-' + process.pid),
            '--virtual-time-budget=12000', '--dump-dom',
            `http://127.0.0.1:${PORT}/tools/shot.html?scene=${scene}`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const m = /data-show="([^"]*)"/.exec(t);
          const open = m && m[1] ? m[1].split(',') : [];
          const ok2 = !!m && open.indexOf(ov) >= 0;
          if (!ok2) failAt(true);
          console.log((ok2 ? '✓' : '✗') + ` ${scene} 开着 ${open.length ? open.join(',') : 'none'}`
            + (ok2 ? '' : (m ? ` · 缺 ${ov}` : ' · 读不到 data-show（探针没跑完？）')));
          // 结算页的码：2026-11-29 09:5x 起败局也有码，「#endCode 里是码还是占位符」由闸门判，
          // 不再靠目检（占位符「—— 未达结局 ——」也长得像一行字，截图判不出来）。
          // 只有结算屏（四张）断这条：collection / towers 没有码位，那里的 `——` 是元素初值不是缺陷。
          const isEnd = scene === 'end' || scene === 'endplain' || scene.indexOf('death') >= 0;
          // 有码位的只有「结算四屏 + 图鉴 + 塔群」（后两个是面板里的 `——` 初值，照旧校验）。
          // `prep` 这类 2026-12-03 新进本表的屏根本没有码位与说明行，不跳过的话会被
          // 当成「胜局却印着占位符」整排判红——那红的原因跟它们一点关系都没有。
          if (!isEnd && scene !== 'collection' && scene !== 'towers') {
            console.log('   （无码位，跳过码 / 码宽 / 说明三条）');
            continue;
          }
          const em = /data-endcode="([^"]*)"/.exec(t);
          const code = em ? em[1] : '';
          // 前缀跟着版本走（v7 起三态结局）：写死 TM6 的话，码一升版这条闸门就整排红，
          // 而红的原因与「结算页有没有码」无关——它只该守「这一格写的是码、不是占位符」。
          // 版本号本身由 code-test 守（`C.PREFIX === 'TMx.'` + 编解码往返），不在这里重复一份。
          const okCode = isEnd ? /^TM[0-9]\.[A-Za-z0-9_-]{20,}$/.test(code) : code === '——';
          if (!okCode) failAt(true);
          console.log((okCode ? '✓' : '✗') + ` ${scene} 码 ${isEnd
            ? (okCode ? code.slice(0, 12) + '…' : ('不是码：' + (code || '空')))
            : (okCode ? '（无码位，照旧）' : '不该有码：' + code)}`);
          // 码在行里不许溢出（scrollWidth > clientWidth＝被面板边缘切掉一截，
          // 截图里看着像「码就短这样」，肉眼看不出）
          const cw = /data-codew="([^"]*)"/.exec(t);
          const pair = cw ? String(cw[1]).split('/').map(Number) : [];
          const okFit = pair.length === 2 && pair[0] <= pair[1] + 1;
          if (!okFit) failAt(true);
          console.log((okFit ? '✓' : '✗') + ` ${scene} 码宽 ${pair.length === 2 ? pair[0] + '/' + pair[1] : '读不到'}`);
          // 码旁边那行说明：败局必须出（不然一屏灰字里没人知道这串码干什么用），胜局必须藏
          // （上一局死在半路留下的说明挂到通关页，就是把「我到了」读成「我倒了」）。
          const hm = /data-endhint="([^"]*)"/.exec(t);
          const hint = hm ? hm[1] : '';
          const needHint = scene !== 'end' && scene !== 'endplain' && scene !== 'collection' && scene !== 'towers';
          const okHint = needHint ? hint.length > 12 : hint === '';
          if (!okHint) failAt(true);
          console.log((okHint ? '✓' : '✗') + ` ${scene} 说明 ${needHint ? (hint ? '有' : '缺') : (hint ? '不该有：' + hint.slice(0, 18) : '已撤')}`);
          // 死亡页的层号刻度（2026-12-03 03:3x）：同一屏四处（挽联 / 顶行 / 深度标签 / 码说明）
          // 必须是**同一个数**。这一条此前只写在 shot.html 的 q2 里、**没有任何闸门读它**——
          // 探针写死的期望值还停在「第 1 层 · 锈塔」，而 s.floor=13 是钟塔 ⇒ epi/deep 长期打 MISS
          // 无人知（同「闸门读错对象比没有闸门更坏」那一族）。现在探针按数据现算期望值，这里读结果。
          if (scene === 'rustdeath') {
            const dq = (/epi=[^<]*/.exec(t) || [''])[0];
            const okDq = ['epi=in', 'deep=in', 'top=in', 'hint=in', 'mem=in'].every((k) => dq.indexOf(k) >= 0);
            if (!okDq) failAt(true);
            console.log((okDq ? '✓' : '✗') + ` ${scene} 层号刻度 ${dq ? dq.replace(/"/g, '').slice(0, 120) : '读不到（探针没跑到断言行）'}`);
          }
        }
      }
      // 收码回执的诚实性（2026-12-02 05:4x 加练社交 · 同人换码）：名录只留「这个人最新一条」，
      // 朋友换了更浅的一局贴进来时，榜上他那行会静默变浅。场景 `challenge` 走真路径贴两条同落款的码，
      // 这里只问一句「榜面板那行有没有点名被顶掉的旧成绩」——不点名就等于玩家看到层列倒退、零解释。
      console.log('== 附加 · 同人换码回执 ==');
      {
        const os = require('os');
        const p = spawnSync(chrome, [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-rep-' + process.pid),
          // 视口必须与截图那批一致（430×900）：不给的话 headless 落 800×429，
          // 榜面板本来就有 780 高，量出来必然是「溢出」——那是量具的视口，不是产品的问题。
          '--window-size=430,900',
          '--virtual-time-budget=9000', '--dump-dom',
          `http://127.0.0.1:${PORT}/tools/shot.html?scene=challenge`,
        ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
        const t = p.stdout || '';
        const line = (/chRep=([^\s<]*)/.exec(t) || [])[1] || '';
        const good = line === 'in';
        if (!good) failAt(false);
        console.log((good ? '✓' : '✗') + ` 同一位朋友换码重贴（更浅）：`
          + (good ? '回执点名了被顶掉的旧成绩' : `没点名（${line || '读不到 chRep'}）`));
        // 同一屏顺手量「这行字长高之后还放不放得下」（打磨：界面提示可读性）
        const fit = (/chFit=([^\s<]*)/.exec(t) || [])[1] || '';
        const fitOk = fit === 'ok';
        if (!fitOk) failAt(false);
        console.log((fitOk ? '✓' : '✗') + ` 榜面板：回执那行整句在内、不压「关闭」（${fit || '读不到 chFit'}）`);
        // 「赢了他」之后那句回传（2026-12-13 02:0x 加练社交）：只在高一档出现，措辞跟出口走。
        // 两条读数一起看：漏了＝那句话没上屏（社交闭环又断在最后一格）；`SAY_LINK` ＝ 只能发码的宿主
        // 说「链接」（假承诺，与 boardHintText 同一族）。加长后是否撑破面板也一起量。
        const back = (/chBack=([^\s<]*)/.exec(t) || [])[1] || '';
        const backIn = /^in/.test(back);
        if (!backIn) failAt(false);
        console.log((backIn ? '✓' : '✗') + ` 榜上高一档给出回传那句（${back || '读不到 chBack'}）`);
        const fit2 = (/chFit2=([^\s<]*)/.exec(t) || [])[1] || '';
        const fit2Ok = fit2 === 'ok';
        if (!fit2Ok) failAt(false);
        console.log((fit2Ok ? '✓' : '✗') + ` 榜面板：回传那句加长后仍放得下（${fit2 || '读不到 chFit2'}）`);
      }
      // 图鉴首开（2026-12-03 02:2x）：新玩家第一次点开图鉴，两块统计（构筑档案 / 决战余裕）必然都是空的。
      // 原先各占一个带标题带边框的块，320×480 上把藏品组推到 393px，而面板视口只有 213px
      // ⇒ 图鉴打开，一件藏品都看不见，先看见两段「还没…」。合并成一句后 393→300（360×640 上是 272/351）。
      // 这里把「首开看得见藏品」变成读数：最窄真机档藏品组必须在首屏内；320 档至少跳转签够得着。
      console.log('== 附加 · 图鉴首开空态 ==');
      {
        const os = require('os');
        const CASES = [{ w: 360, h: 640, need: 'relic' }, { w: 320, h: 480, need: 'jump' }];
        for (const cs of CASES) {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--window-size=430,900',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-colf-' + cs.w + '-' + process.pid),
            '--virtual-time-budget=14000', '--dump-dom',
            `http://127.0.0.1:${PORT}/tools/shot.html?scene=collection&fresh=1&w=${cs.w}&h=${cs.h}`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const m = /(?:^|\n)colFirst=empty:(\d+) stat:(\d+) relicTop:(-?\d+) jumpTop:(-?\d+) view:(\d+)/.exec(t) || [];
          const bare = (/colBare=([^\s<]*)/.exec(t) || [])[1] || '';
          const nEmpty = Number(m[1]), nStat = Number(m[2]);
          const rtop = Number(m[3]), jtop = Number(m[4]), view = Number(m[5]);
          // 两块空态并成一句：`cs-empty` 与 `.col-stat` 都只许 1 个（多一个就说明又拆回去了）
          const one = nEmpty === 1 && nStat === 1;
          // 合并句里两个去处都还在：章末锁匠（锁环从哪来）/ 打完碑魔（余裕是什么）
          const both = bare === 'smith/boss';
          const reach = cs.need === 'relic'
            ? (view > 0 && rtop < view)
            : (jtop >= 0 && jtop + 34 <= view + 1);   // 跳转签按钮高 34
          // 「下一件」近的先说（2026-12-03 04:5x）：新档前三位必须是 `no` 最小的那几件（非降序）。
          // 原先按声明顺序取前三，前两条落在钟塔第 8 层 / 无名塔第 5 层——推荐位给的是"最远"。
          const nn = (/nextNear=([^\s<]*)/.exec(t) || [])[1] || '';
          const nearOk = nn === 'asc';
          const good = one && both && reach && nearOk;
          if (!good) failAt(false);
          console.log((good ? '✓' : '✗') + ` 图鉴首开 ${cs.w}×${cs.h}：空态 ${nEmpty} 块 / 藏品组 ${rtop}px`
            + ` / 跳转签 ${jtop}px / 视口 ${view}px`
            + (good ? '' : ' · ' + (one ? '' : '空态没合并；') + (both ? '' : '合并句丢去处：' + (bare || '读不到') + '；')
              + (reach ? '' : (cs.need === 'relic' ? '藏品组在首屏外；' : '跳转签够不着；'))
              + (nearOk ? '' : '「下一件」不是近的先说：' + (nn || '读不到 nextNear=') + '；')));
        }
      }
      // 「下一件」的来路串会不会被 clamp 吃掉（2026-12-12 14:0x）：行李堆随机池那五件的来路
      // 在 12-12 01:0x 从 34 字涨到 41 字（多一座塔），而 320 档两行只装 27 字
      // ⇒ 截在「无名塔 11/13，随机）」上，玩家看到一串断掉的层号、**「随机」两个字一起没了**。
      // 判据只能读 `scrollHeight > clientHeight`（截断后 DOM 文本仍在，按文本判会永远绿）。
      // 熟客视图拍不到这条（随机池 `no=0` 永远垫底）⇒ 用 `?pool=1`（只剩随机池那几件）那一档。
      console.log('== 附加 · 「下一件」来路不被截 ==');
      {
        const os = require('os');
        const p = spawnSync(chrome, [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--window-size=390,900',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-nf-' + process.pid),
          '--virtual-time-budget=14000', '--dump-dom',
          `http://127.0.0.1:${PORT}/tools/shot.html?scene=collection&pool=1&w=320&h=480`,
        ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
        const t = p.stdout || '';
        const nf = (/nextFrom=([^\s<]*)/.exec(t) || [])[1] || '';
        const chars = (/chars=([\d,]+)/.exec(t) || [])[1] || '';
        const cut = !nf || nf.indexOf('!') >= 0;
        if (cut) failAt(false);
        console.log((cut ? '✗' : '✓') + ` 「下一件」来路 320 档不截（${nf || '读不到 nextFrom'}`
          + (chars ? ` · ${chars} 字` : '') + (cut ? '；被切=玩家看到断掉的层号' : ''));
      }
      // 影子勇者脚注的层号（2026-12-02 14:44）：榜上鸦/岩/川三行各带一句「停在第 N 层」，
      // 而 N 的源是 `STORY.shadowRivals[].floor`。这组数被换刻度落在后面**两次**（13→22、22→46），
      // 两次都是手抄的那份没跟上；shot.html 里钉文案的两条探针也从 12-01 起假 MISS 且无人断言。
      // 现在探针改派生态（`rnote=` 行），这里接进合取：MISS 就红，红的时候能看见「榜上写 28/29/31、story 说几」。
      console.log('== 附加 · 影子勇者脚注层号 ==');
      var okRnote = true, rnoteLine = '', okLnote = true, lnoteLine = '', okWho = true, whoQ = '';
      var okBdTip = true, bdTipLine = '';
      var okBself = true, bselfQ = '';
      {
        const os = require('os');
        const p = spawnSync(chrome, [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--window-size=430,900',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-rnote-' + process.pid),
          '--virtual-time-budget=12000', '--dump-dom',
          `http://127.0.0.1:${PORT}/tools/shot.html?scene=board`,
        ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
        const t = p.stdout || '';
        const line = (/rnote=([^\s<]*)\s+([\d,]+)\/([\d,]+)/.exec(t)) || [];
        const good = line[1] === 'in';
        // 不进截图计数：这不是一张图，是一条 DOM 断言（failAt(true) 会把它记成「截图异常」）
        if (!good) failAt(false);
        okRnote = good;
        rnoteLine = line[2] ? `（榜上 ${line[2]} / story ${line[3]}）` : '（读不到 rnote=）';
        console.log((good ? '✓' : '✗') + ' 榜上脚注层号 = story.shadowRivals ' + rnoteLine);
        // 同一屏顺手量图例（2026-12-02 16:0x）：层列的「四塔合计」与「未竟」此前只在 title 里，
        // 触屏永远看不到。探针派生态判：图例的样本层号 == 榜首那一行的层号 + GAME_DATA.floorLabel。
        const lg = (/legend=([^\s<]*)\s+fit=(\d)/.exec(t)) || [];
        const lgOk = lg[1] === 'in' && lg[2] === '1';
        if (!lgOk) failAt(false);
        okLnote = lgOk;
        lnoteLine = lg[1] ? `（${lg[1]} / fit=${lg[2]}）` : '（读不到 legend=）';
        console.log((lgOk ? '✓' : '✗') + ' 榜的图例：样本层号取自榜首行、320 不溢出 ' + lnoteLine);
        // 同一屏再量图例第二段（2026-12-02 18:4x）：「影子行在榜单上」与「图例多一段」必须同真同假。
        // 这是一条**结构对齐**断言——不抄那句文案，所以下次改措辞不会假红；而漏渲染 / 判据写错
        // （比如把「有影子数据」当成「有影子行」）会让两侧不一致，当场红。
        const lg2 = (/legend2=([^\s<]*)\s+rnote=(\d+)\/who=(\w)\s+fit=(\d)/.exec(t)) || [];
        const lg2Ok = lg2[1] === 'in' && lg2[4] === '1';
        if (!lg2Ok) failAt(false);
        okWho = lg2Ok;
        whoQ = lg2[2] ? `（rnote=${lg2[2]} / who=${lg2[3]} / fit=${lg2[4]}）` : '（读不到 legend2=）';
        console.log((lg2Ok ? '✓' : '✗') + ' 榜的图例第二段：影子行在 ⇔ 多一段 ' + whoQ);
        // 同一屏再真点一次（2026-12-02 19:5x）：榜的层/结局/余裕三格的话只写在 `title`，触屏读不到。
        // 探针点一下 `.bd-floor` 并比对提示条里的字与那一格的 `title` —— 量的不是「onclick 写没写」，
        // 是「点下去有没有话出来、出来的是不是这一格的话」。另一条量余裕格的标题里有没有那一行的档位字母
        // （这两句此前是通用话：格子里是字母 A，标题却说「剩下多少血」）。
        const bt = (/taptip=([^\s<]*)\s+grade=([^\s<]*)\s+clamp=(\d)\s+endtip=([^\s<]*)\s+vowtip=([^\s<]*)/.exec(t)) || [];
        const btOk = bt[1] === 'in' && bt[2] === 'in' && bt[3] === '1' && bt[4] === 'in' && bt[5] === 'in';
        if (!btOk) failAt(false);
        okBdTip = btOk;
        bdTipLine = bt[1]
          ? `（点格=${bt[1]} / 档位=${bt[2]} / 不截断=${bt[3] || '?'} / 结局格各说各的=${bt[4] || '?'} / 誓约徽记=${bt[5] || '?'}）`
          : '（读不到 taptip=）';
        console.log((btOk ? '✓' : '✗') + ' 榜的三格点一下就念出来（触屏补 hover）' + bdTipLine);
        // 「和自己比」那一行（2026-12-13 上屏）：你要的那句「这一局比上一局深了还是浅了」——
        // 候选池里挂了 4 轮（12-12 23:0x 定为「先定语义再接线」），本轮落成「写新一局前挪旧那份」。
        // 探针判三件事：字面按 20/14 现算、真上屏、不压住「关闭」。读不到也红（挂上去没接线同样是没做完）。
        const bs = (/bself=([^\s<]*)\|?([^\s<]*)/.exec(t)) || [];
        const bsOk = bs[1] === 'in';
        if (!bsOk) failAt(false);
        okBself = bsOk;
        bselfQ = bs[1] ? `（${bs[1]}${bs[2] ? ' / ' + bs[2] : ''}）` : '（读不到 bself=）';
        console.log((bsOk ? '✓' : '✗') + ' 榜的「和自己比」：层差现算、上屏、不压关闭 ' + bselfQ);
      }
      // 商店面板两档（2026-11-29 13:3x 加练美术焦点B）：430 一档看不出窄屏的挤与切，
      // 而「塔里的旧秤」自 12:2x 上线起零截图零断言。这里把主塔（shop）与齿塔（rustshop）
      // 两张取景的读数一起验：面板不许横滚、三行货不许溢出或把货名切掉，
      // 并且那行「买在塔里、出塔归位」只在齿塔出现——挂错塔就是把主塔的活人摊也说成带不走。
      console.log('== 附加 · 商店面板（主塔 / 齿塔旧秤）==');
      {
        const os = require('os');
        const NEED = {
          shop: { note: 'hidden', tower: false },
          rustshop: { note: 'SHOWN', tower: true },
          // 2026-12-21：器阁在主塔，note 同「不是矮塔旧秤」应为 hidden；六行神器都在
          artshopui: { note: 'hidden', tower: false },
        };
        for (const [scene, want] of Object.entries(NEED)) {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-shop-' + scene + '-' + process.pid),
            '--virtual-time-budget=9000', '--dump-dom',
            `http://127.0.0.1:${PORT}/tools/shot.html?scene=${scene}`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const line = (/shopW=([^<\n]*)/.exec(t) || [])[1] || '';
          const g = (k) => ((new RegExp(k + '=([^\\s]+)').exec(line) || [])[1] || '');
          const okFit = /panelOver=off/.test(line) && g('rowOver') === '0' && g('nameClip') === '0'
            && g('tipClamp') === '0';
          const note = g('note');
          const okNote = want.tower ? /^SHOWN\(\d+\)$/.test(note) : note === 'hidden';
          const okRows = want.tower ? g('rows') === '3' : Number(g('rows')) >= 3;
          const ok1 = !!line && okFit && okNote && okRows;
          if (!ok1) failAt(true);
          console.log((ok1 ? '✓' : '✗') + ` ${scene} ${line ? ('面板 ' + g('panelOver') + '/行溢出 ' + g('rowOver')
            + '/货名切 ' + g('nameClip') + '/副标题夹 ' + g('tipClamp') + '/行数 ' + g('rows') + '/这行账 ' + note) : '读不到 shopW（探针没跑完？）'}`);
        }
      }
      // 第八勇者线全链路：踩断剑 → 认剑变体 → 平结局三件（熔灯句/替川胶囊/执剑者成就）
      console.log('== 附加 · 第八勇者线全链路 ==');
      {
        const os = require('os');
        const swArgs = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-sword-' + process.pid),
          '--virtual-time-budget=30000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=sword`,
        ];
        const readSword = () => {
          const p = spawnSync(chrome, swArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(t);
          return m ? m[1] : '';
        };
        let swOut = readSword();
        if (!swOut.includes('achFinish')) swOut = readSword();   // 偶发空 DOM：重试一次
        const need = ['edge=true', 'achEdge=in', 'swordVariant=in', 'plainSwordLine=in', 'zealChip=in', 'achFinish=in'];
        const okSword = need.every((k) => swOut.includes(k));
        console.log((okSword ? '✓' : '✗') + ' 第八勇者线 ' + need.filter((k) => swOut.includes(k)).length + '/' + need.length + ' 项'
          + (okSword ? '' : '\n' + swOut.slice(0, 400)));
        var okSwordGate = okSword;
      }
      // 开放数据域榜单：三态排版截图（子域代码与 H5 调试页共用同一份绘制实现）
      for (const cs of ['full', 'empty', 'loading']) {
        const file = path.join(OUT, 'od-' + cs + '.png');
        const r = spawnSync(chrome, [
          '--headless=new', '--disable-gpu', '--hide-scrollbars',
          '--window-size=430,620', '--virtual-time-budget=4000',
          '--screenshot=' + file,
          `http://127.0.0.1:${PORT}/tools/opendata-check.html?case=${cs}`,
        ], { encoding: 'utf8' });
        const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
        const good = r.status === 0 && size > 8000;
        if (!good) failAt(true);
        console.log((good ? '✓' : '✗') + ` opendata ${cs} ${(size / 1024).toFixed(0)}KB`);
      }
      // 序章分镜四幕：21 项断言（幕在播/幕序/路径属性无粘连/帕心唯一/暖光/清场/非序章无场景）+ 四幕截图
      console.log('== 附加 · 序章分镜 ==');
      {
        const readScene = () => {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-scene-' + process.pid),
            '--virtual-time-budget=20000', '--dump-dom',
            `http://127.0.0.1:${PORT}/tools/scene-check.html`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        let scOut = readScene();
        if (!scOut.includes('ALL PASS') && !scOut.includes('HAS FAIL')) scOut = readScene(); // 偶发空 DOM 重试
        const okScene = scOut.includes('ALL PASS');
        const n = (scOut.match(/✓/g) || []).length;
        console.log((okScene ? '✓' : '✗') + ` scene-check ${n} 项` + (okScene ? '' : '\n' + scOut.slice(0, 400)));
        if (!okScene) bad++;
        for (let i = 0; i < 4; i++) {
          const file = path.join(OUT, 'scene-act' + i + '.png');
          spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--hide-scrollbars',
            '--window-size=430,900', '--virtual-time-budget=9000',
            '--screenshot=' + file,
            `http://127.0.0.1:${PORT}/tools/scene-check.html?stay=${i}`,
          ], { encoding: 'utf8' });
          const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
          const good = size > 20000;   // 场景铺满全屏的画面远大于纯面板截图
          if (!good) failAt(true);
          console.log((good ? '✓' : '✗') + ` scene-act${i} ${(size / 1024).toFixed(0)}KB`);
        }
      }
      // 对白背景一致性：14 张（序章之后）+ 序章四幕放进同一把尺子量明度/亮面积/焦点位置
      // （2026-11-25 加练美术焦点A：backdrops.js 新增 718 行，此前只有一张肉眼网格页，零度量）
      console.log('== 附加 · 对白背景一致性 ==');
      {
        const readBd = () => {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-bdluma-' + process.pid),
            '--virtual-time-budget=30000', '--dump-dom',
            `http://127.0.0.1:${PORT}/tools/bd-luma.html`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        let bdOut = readBd();
        if (!bdOut.includes('ALL PASS') && !bdOut.includes('HAS FAIL')) bdOut = readBd();   // 偶发空 DOM 重试
        const okBd = bdOut.includes('ALL PASS');
        const bdN = (bdOut.match(/✓/g) || []).length;
        // 2026-12-12 23:0x：红了以后只打前 400 字，而这块页面的 ✓ 有十来行、失败行排在最后 ⇒
        // 屏幕上只剩「⋯intro1(1」这半截，超了多少、还有哪几张超了，全被自己的宽度上限吃掉。
        // 失败时改成「只打 ✗ 行」（照着红的那几条打，不打绿的那一屏）。
        const bdRed = bdOut.split('\n').filter((l) => l.indexOf('✗') === 0).join('\n');
        console.log((okBd ? '✓' : '✗') + ` backdrop-luma ${bdN} 项`
          + (okBd ? '' : '\n' + (bdRed || bdOut).slice(0, 400)));
        if (!okBd) failAt(false);
      }
      // 「打不过」预警归属：撞墨妖（打不过）时，说话人必须是引导者（烛/秤），
      // 不许 Boss 自己开口，也不许战前剧本串场（2026-11-20 用户反馈：逻辑要严谨）
      console.log('== 附加 · 打不过预警归属 ==');
      {
        const os = require('os');
        const readStuck = () => {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-stuck-' + process.pid),
            '--virtual-time-budget=40000', '--dump-dom',
            `http://127.0.0.1:${PORT}/tools/stuck-check.html`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        let skOut = readStuck();
        if (!skOut.includes('ALL PASS') && !skOut.includes('HAS FAIL')) skOut = readStuck();
        const okStuck = skOut.includes('ALL PASS');
        const skN = (skOut.match(/✓/g) || []).length;
        console.log((okStuck ? '✓' : '✗') + ` stuck-check ${skN} 项` + (okStuck ? '' : '\n' + skOut.slice(0, 400)));
        if (!okStuck) failAt(false);
      }
      // 首遇特性规则：怪名旁挂着「⚡先攻」，规则原来只用 log() 投到 #log 最下缘，
      // 而那一刻战斗遮罩正盖在上面——规则投递到了被自己挡住的面（2026-11-20 加练美术焦点B）。
      // 现在面板内念一遍（烛开口，正文逐字取自 TRAITS.tip），并且留够读完的时间。
      console.log('== 附加 · 首遇特性规则归属 ==');
      {
        const os = require('os');
        const readTrait = () => {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-trait-' + process.pid),
            '--virtual-time-budget=60000', '--dump-dom',
            `http://127.0.0.1:${PORT}/tools/trait-check.html`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        let trOut = readTrait();
        if (!trOut.includes('ALL PASS') && !trOut.includes('HAS FAIL')) trOut = readTrait();
        const okTrait = trOut.includes('ALL PASS');
        const trN = (trOut.match(/✓/g) || []).length;
        console.log((okTrait ? '✓' : '✗') + ` trait-check ${trN} 项` + (okTrait ? '' : '\n' + trOut.slice(0, 500)));
        if (!okTrait) failAt(false);
      }
      // 手感探针：跳过必须当场生效（曾经点一下要白等 528ms / Boss 过场 950ms）
      console.log('== 附加 · 手感探针（战斗跳过延迟）==');
      let okProbe = true, probeA3 = -1;
      {
        // 独立 user-data-dir：紧跟在 33 张截图之后复用默认 profile 会被锁住，
        // 探针会静默跑出一个空 DOM（表现为「读数失败」而不是红）
        const os = require('os');
        const probeArgs = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-probe-' + process.pid),
          '--virtual-time-budget=90000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/fx-probe.html?gate=1`,
        ];
        const readA3 = () => {
          const p = spawnSync(chrome, probeArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /A3=(\d+)/.exec(p.stdout || '');
          return m ? Number(m[1]) : -1;
        };
        probeA3 = readA3();
        if (probeA3 < 0) probeA3 = readA3(); // 偶发空 DOM：重试一次再判红
        okProbe = probeA3 >= 0 && probeA3 < 150;
        console.log((okProbe ? '✓' : '✗') + ` 点跳过→面板消失 ${probeA3 < 0 ? '读数失败' : probeA3 + 'ms'}（阈值 <150ms）`);
      }

      // 广告卡点：默认不可用（线上零变化）+ ?ads=1 时两个卡点能走通
      console.log('== 附加 · 激励视频卡点自检 ==');
      let okAds = true, adsLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-ads-' + process.pid),
          '--virtual-time-budget=60000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/ads-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const pass = /ALLPASS\|1+/.test(t);
          const failBits = /(?:ALLPASS|HASFAIL|ERR)\|([01]+)/.exec(t);
          return { pass, bits: failBits ? failBits[1] : '' };
        };
        let r = read();
        if (!r.bits) r = read();
        okAds = r.pass;
        adsLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okAds ? '✓' : '✗') + ` 广告卡点 ${adsLine}`);
      }
      // 浮层几何：提示条 / 吐司的隐藏态必须整块退到屏外（2026-11-28 焦点A 实测：
      // 两者都用写死像素平移，提示条放开三行后长句剩 4px 红边常驻屏顶、吐司长文案在 320 屏剩 64px）。
      // 两档宽度各跑一遍：320（最长折行）与 430（max-width 已封顶）。
      console.log('== 附加 · 浮层几何自检（提示条 / 吐司隐藏态）==');
      let okGeom = true, geomLine = '';
      {
        const os = require('os');
        const args = (w) => [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-geom-' + process.pid + '-' + w),
          '--virtual-time-budget=60000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/pill-geom-check.html?gate=1&w=${w}`,
        ];
        const read = (w) => {
          const p = spawnSync(chrome, args(w), { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const bits = /(?:ALLPASS|HASFAIL|ERR)\|([01]+)/.exec(t);
          return { pass: /ALLPASS\|1+/.test(t), bits: bits ? bits[1] : '' };
        };
        const parts = [];
        for (const w of [320, 430]) {
          let r = read(w);
          if (!r.bits) r = read(w);
          okGeom = okGeom && r.pass;
          parts.push(`${w}:${r.bits ? (r.bits.match(/1/g) || []).length + '/' + r.bits.length : '读数失败'}`);
        }
        geomLine = parts.join(' · ');
        console.log((okGeom ? '✓' : '✗') + ` 浮层几何 ${geomLine}`);
      }
      // 顶栏收纳：钥匙 + 遗物 + 锁环 + 徽记四组塞进 `.keys` 一行时，谁都不许越过顶栏右缘。
      // 2026-12-02 加练·美术焦点B 实测（tools/topbar-fit.html）：`.relics{flex:1}` 的 basis 是 0，
      // 条子被压到行内剩余宽度、chip 又不换行不缩 ⇒ 320 屏第 9 件起最后一枚右缘 305 越过行右缘 297，
      // 被 #topbar 静默裁掉。修法＝让 chip 在条内折行（flex-wrap + min-width:0）。
      console.log('== 附加 · 顶栏收纳自检（320/360/430，9 件与 12 件遗物）==');
      let okTopbar = true, topbarLine = '';
      {
        const os = require('os');
        const args = (w) => [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-topbar-' + process.pid + '-' + w),
          '--virtual-time-budget=60000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/topbar-fit.html?w=${w}`,
        ];
        const read = (w) => {
          const p = spawnSync(chrome, args(w), { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const bits = /TOPBARFIT\|([01]+)/.exec(t);
          return { pass: /TOPBARFIT\|1+\b/.test(t) && bits && !/0/.test(bits[1]), bits: bits ? bits[1] : '' };
        };
        const parts = [];
        for (const w of [320, 360, 430]) {
          let r = read(w);
          if (!r.bits) r = read(w);
          okTopbar = okTopbar && r.pass;
          parts.push(`${w}:${r.bits ? (r.bits.match(/1/g) || []).length + '/' + r.bits.length : '读数失败'}`);
        }
        topbarLine = parts.join(' · ');
        console.log((okTopbar ? '✓' : '✗') + ` 顶栏收纳 ${topbarLine}`);
      }
      // 榜单列几何：六格在窄屏放不放得下（2026-11-28 加练·美术焦点B 实拍发现两处溢出：
      // 320 档「用时」44px 装 48px、341–390 档勇者脚注被硬切半个字）。此前全套截图只有 430 一档，
      // 三档断点里有两档从来没被看过。三档各跑一遍：320（丢「步」列）/ 360（Android 常见）/ 390（iPhone）。
      console.log('== 附加 · 榜单列几何自检（320/360/390）==');
      let okBdGeom = true, bdGeomLine = '';
      {
        const os = require('os');
        const args = (w) => [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-bdgeom-' + process.pid + '-' + w),
          '--virtual-time-budget=60000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/board-geom-check.html?gate=1&w=${w}`,
        ];
        const read = (w) => {
          const p = spawnSync(chrome, args(w), { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const bits = /(?:ALLPASS|HASFAIL|ERR)\|([01]+)/.exec(t);
          return { pass: /ALLPASS\|1+/.test(t), bits: bits ? bits[1] : '' };
        };
        const parts = [];
        for (const w of [320, 360, 390]) {
          let r = read(w);
          if (!r.bits) r = read(w);
          okBdGeom = okBdGeom && r.pass;
          parts.push(`${w}:${r.bits ? (r.bits.match(/1/g) || []).length + '/' + r.bits.length : '读数失败'}`);
        }
        bdGeomLine = parts.join(' · ');
        console.log((okBdGeom ? '✓' : '✗') + ` 榜单列几何 ${bdGeomLine}`);
      }
      // 序章只播一次：首次必播、老玩家跳过、设置里能重看
      console.log('== 附加 · 序章重播自检 ==');
      let okIntro = true, introLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-intro-' + process.pid),
          '--virtual-time-budget=60000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/intro-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const pass = /ALLPASS\|1+/.test(t);
          const bits = /(?:ALLPASS|HASFAIL|ERR)\|([01]+)/.exec(t);
          return { pass, bits: bits ? bits[1] : '' };
        };
        let r = read();
        // 「7/9」这种「bits 读到了但没满」的形态，是虚拟时间预算被并发负载吃掉的典型结果
        // （2026-11-17 连跑两次全量回归时命中过一次：同一台机器一次全绿、一次掉 2 位，单独跑又 9/9）。
        // 与「完全没读到」同等对待：重跑一次；重跑才对的在行尾标出来，免得以后把假红当真相、把真红当抖动。
        let introRetried = false;
        if (!r.pass) { introRetried = true; r = read(); }
        okIntro = r.pass;
        introLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        if (introRetried) introLine += okIntro ? '（重跑一次才满）' : '（重跑仍未满）';
        console.log((okIntro ? '✓' : '✗') + ` 序章重播 ${introLine}`);
      }
      // 好友榜接线：H5 隐藏、注入 sharedCanvas 后能贴到榜单面板
      console.log('== 附加 · 好友榜接线自检 ==');
      let okWxb = true, wxbLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-wxb-' + process.pid),
          '--virtual-time-budget=40000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/wxboard-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const bits = /(?:ALLPASS|HASFAIL|ERR)\|([01]+)/.exec(t);
          return { pass: /ALLPASS\|1+/.test(t), bits: bits ? bits[1] : '' };
        };
        let r = read();
        if (!r.bits) r = read();
        okWxb = r.pass;
        wxbLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okWxb ? '✓' : '✗') + ` 好友榜接线 ${wxbLine}`);
      }
      // 小怪缩略可辨：风格圣经 §3.2 的硬门槛以前只对 8 个有名角色量过，18 只小怪是 Canvas 画的、零度量。
      // 这里按真实图标绘制路径（Renderer.paintIcon）在 32/48/96 三档出图，二值化取近黑本体，
      // 归一化（保长宽比）后两两算 IoU：同族 ≤0.80/0.86、跨族 ≤0.86/0.90。
      console.log('== 附加 · 小怪缩略可辨 ==');
      let okMinion = true, minionLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-minion-' + process.pid),
          '--virtual-time-budget=30000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/minion-check.html`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(t);
          const body = m ? m[1] : '';
          const hitLines = body.split('\n').filter((l) => /^✓|^✗/.test(l.trim()));
          return { pass: /ALL PASS/.test(body), lines: hitLines };
        };
        let r = read();
        if (!r.lines.length) r = read();      // 偶发空 DOM（并发负载下 boot 慢）
        okMinion = r.pass;
        minionLine = r.lines.length ? `${r.lines.filter((l) => l.trim().startsWith('✓')).length}/${r.lines.length} 项` : '读数失败';
        console.log((okMinion ? '✓' : '✗') + ` 小怪 18 只三档可辨 ${minionLine}`
          + (okMinion ? '' : '\n' + r.lines.map((l) => '   ' + l.trim()).join('\n')));
      }
      // 焦点 D · 新玩家可理解性：新内容只靠游戏内信息能否自解释（成就墙入口/折戟行等）
      console.log('== 附加 · 新玩家可理解性自检 ==');
      let okNew = true, newLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-newp-' + process.pid),
          '--virtual-time-budget=120000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/newplayer-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const bits = /(?:ALLPASS|HASFAIL|ERR)\|([01]+)/.exec(t);
          return { pass: /ALLPASS\|1+/.test(t), bits: bits ? bits[1] : '' };
        };
        let r = read();
        if (!r.bits) r = read();
        okNew = r.pass;
        newLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okNew ? '✓' : '✗') + ` 新玩家可理解性 ${newLine}`);
      }
      // 节奏预算守门：首局 60 秒窗口不许再堆元素（PROGRESS《四、体验验收基线》）
      console.log('== 附加 · 首局节奏预算 ==');
      let okPace = true, paceLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-pace-' + process.pid),
          '--virtual-time-budget=150000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/pace-audit.html`,
        ];
        const readPace = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const pick = (tag) => {
            // `\b` 是 2026-12-02 加的：探针在 A 之后插了「B0 选塔」这一段，而 `\[B[^\]]*\]`
            // 会先撞上它（[B0 选塔] 也以 [B 开头）⇒ 「立誓屏」这一格读的一直是塔群面板的 4
            // 个可点项，真正的 9 个从没被数过。量具站错对象时它比没有量具更坏（同 G-14 ⑯）。
            const m = new RegExp('\\[' + tag + '\\b[^\\]]*\\][\\s\\S]*?可交互 (\\d+)').exec(t);
            return m ? Number(m[1]) : -1;
          };
          const mm = /MODALS=(\d+)/.exec(t);
          const hm = /HUDHIDDEN=(\d+)/.exec(t);
          // 首战时间：探针按正常阅读节奏走首局，记录第一场战斗发生在第几秒
          const fm = /\[G 第一次战斗\]\s*([\d.]+)s/.exec(t);
          return { start: pick('A'), vow: pick('B'), floor1: pick('D'), ready: pick('E'),
            modals: mm ? Number(mm[1]) : -1, hud: hm ? Number(hm[1]) : -1, firstFight: fm ? Number(fm[1]) : -1,
            // 全屏元素预算（探针自己算，这里只读结果）：3–10 分钟窗口四层/商店/祭坛/回响/楼钥，
            // 外加 2026-11-15 补的返回玩家首屏 / 结算页 / 图鉴首屏
            bits: (/PACEGATE-ALLPASS\|([01]+)/.exec(t) || [])[1] || '',
            gfail: Array.from(t.matchAll(/PACE-GATE\|([^|<\n]+)\|0/g)).map((m) => m[1]) };
        };
        let r = readPace();
        if (r.vow < 0 || r.floor1 < 0 || r.modals < 0 || r.hud < 0 || !r.bits) r = readPace(); // 偶发空 DOM 重试一次
        // 立誓屏：2026-11-26 起是「三条路（免费）+ 五条助力（用 ✦ 买）」= 8 个可点项，
        // 这条预算从 6 放到 8——它改的是「开局有没有得选」，不是新增机制。
        // 2026-12-02：多塔之后屏上还多一个「← 换一座塔」（退路，不是新选择），实际 9 个。
        // 这条预算此前一直是 8，且闸门从没报过——因为读它的 `pick('B')` 撞上了「B0 选塔」那一段
        // （见 pick 里的注释），9 这个数从没进过判据。现在按真实的 9 定档：3 + 5 + 1 退路。
        // 第 1 层（教练卡态）≤4（含画布）；可操作态 ≤3；
        // 前 3 分钟教学弹窗（教练卡 + 盾谱小传）≤2——超过就是同一机制/同一句话在重复打断
        // 首战 ≤70s：60 秒是「1 个核心动词」预算，探针含 10 秒模拟犹豫，留 10 秒余量
        const ffOk = r.firstFight > 0 && r.firstFight <= 70;
        const gateOk = /^1+$/.test(r.bits || '');
        // 两行（首局节奏 / 全屏元素预算）此前共用一个 gateOk：商店那一条超预算，会把
        // 「首局 1/1/4/1/1/1/63.9s 全在预算内」的那一行也一起判红 —— 于是每轮都要重新
        // 排查一遍「是不是首局又塞了东西」。节奏只看自己那七个数，预算红留给预算那行说。
        // 2026-12-03 标题页重做：首屏 = 1 个开局动词 + 1 颗常驻设置齿轮（工具入口）。
        // 预算从 1 放到 2，放的是「随时能静音/关动效」这件事；再多就必须先回答换掉哪一个。
        okPace = r.start >= 0 && r.start <= 2 && r.hud === 1
          && r.vow >= 0 && r.vow <= 9 && r.floor1 >= 0 && r.floor1 <= 4 && r.ready >= 0 && r.ready <= 3
          && r.modals >= 0 && r.modals <= 3 && ffOk;   // 多塔：多一段进塔对白（2 → 3）
        paceLine = `首屏 ${r.start} / HUD隐藏 ${r.hud} / 立誓 ${r.vow} / 首层 ${r.floor1} / 可操作 ${r.ready} / 教学弹窗 ${r.modals} / 首战 ${r.firstFight < 0 ? '—' : r.firstFight + 's'}`;
        console.log((okPace ? '✓' : '✗') + ' 首局节奏 ' + paceLine + '（预算 2 / 1 / ≤9 / 4 / 3 / ≤2 / ≤70s）');
        const gBits = r.bits || '';
        console.log((gateOk ? '✓' : '✗') + ` 全屏元素预算 ${(gBits.match(/1/g) || []).length}/${gBits.length || 0} 项`
          + (gateOk ? '' : '\n   超预算：' + (r.gfail.length ? r.gfail.join(' / ') : '读数失败（探针没跑到断言行）')));
      }
      // 今日一塔（P-B）：入口带日期 / 「今日」档只收当天 / 结算标出是哪天的塔
      console.log('== 附加 · 今日一塔自检 ==');
      let okDaily = true, dailyLine = '';
      {
        const os = require('os');
        const readShot = (sceneName, budget) => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-daily-' + sceneName + '-' + process.pid),
            '--virtual-time-budget=' + budget,
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=${sceneName}`,
          ];
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        // 「今日之约」：入口那行必须写出今天这条誓约（同一天同一条，跨天换），
        // 结算里的 vow 也必须真的是这一条——只写日期等于把「今天更难」藏起来。
        // 期望值由探针按页面数据自己算一遍（`dailyVow=<id>:<名>`），不拿入口的文案验它自己。
        let outD = readShot('daily', 30000);
        if (outD.indexOf('dailyBtn=') < 0) outD = readShot('daily', 30000);
        const dv = /dailyVow=(\w+):([^\s@<]+)/.exec(outD);
        const dayVowId = dv ? dv[1] : '';
        const dayVowName = dv ? dv[2] : '';
        const btnOk = /dailyBtn=.*今日一塔/.test(outD) && /@block/.test(outD)
          && !!dayVowName && outD.indexOf('· ' + dayVowName) >= 0;
        // 誓约名字不解释规则：那一行必须把这条约的规矩写出来（不立誓时写「今天不立誓」）
        const hm = /dailyHint=(\w+)\|([^\n<]*)/.exec(outD);
        const hintOk = !!hm && hm[1] === 'block' && dayVowName !== ''
          && (hm[2].indexOf(dayVowName) >= 0 || hm[2].indexOf('今天不立誓') >= 0)
          && hm[2].indexOf('零点换下一座') >= 0;
        let outB = readShot('dailyboard', 30000);
        if (outB.indexOf('dailyRows=') < 0) outB = readShot('dailyboard', 30000);
        const bm = /dailyRows=(\d+) empty=(\d)/.exec(outB);
        // 预置了 3 条：今天那条 + 元旦那条 + 无日签的普通局 → 「今日」档只能剩 1 条
        const boardOk = !!bm && Number(bm[1]) === 1;
        let outE = readShot('dailyend', 45000);
        if (outE.indexOf('briefDaily=') < 0) outE = readShot('dailyend', 45000);
        const km = /dailyKey=([^\s]+)/.exec(outE);
        const vm = /vow=(\w+)/.exec(outE);
        const endOk = !!km && km[1].indexOf('NONE') < 0 && /briefDaily=in/.test(outE)
          && !!vm && !!dayVowId && vm[1] === dayVowId;
        okDaily = !!btnOk && hintOk && boardOk && endOk;
        dailyLine = `入口 ${btnOk ? '在' : '缺'}（今日之约 ${dayVowName || '读数失败'}）`
          + ` / 规矩 ${hintOk ? '写明' : '缺'}`
          + ` / 今日档 ${bm ? bm[1] + ' 条' : '读数失败'}`
          + ` / 结算日签 ${endOk ? '在' : '缺'}${vm && dayVowId && vm[1] !== dayVowId ? '（誓约对不上 ' + vm[1] + '）' : ''}`;
        console.log((okDaily ? '✓' : '✗') + ' 今日一塔 ' + dailyLine);
      }
      // 首局立誓页（2026-11-24）：runs=0 也摆全部可选誓约（≥4 张，各有主色），
      // 不再是「只有一张确认卡」——用户要求开局就有多个可区分的选项。
      console.log('== 附加 · 首局立誓页自检 ==');
      let okVowFirst = false, vowFirstLine = '读数失败';
      {
        const os = require('os');
        const readV = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-vowfirst-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=vowfirst`,
          ];
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        let outV = readV();
        if (outV.indexOf('VOWFIRST') < 0) outV = readV();
        const fm = /VOWFIRST cards=(\d+) uniqAccent=(\d+) kicker=([^<\n]+)/.exec(outV);
        if (fm) {
          // 首局是「三条路 + 五条助力」八张卡：助力锁着置灰，内容与价目全可见（2026-11-26 用户要求）
          okVowFirst = Number(fm[1]) >= 4 && Number(fm[2]) >= 4 && fm[3].indexOf('立誓') >= 0;
          vowFirstLine = `${fm[1]} 张卡 / ${fm[2]} 种主色 / 标题 ${fm[3]}`;
        }
        console.log((okVowFirst ? '✓' : '✗') + ' 首局立誓页 ' + vowFirstLine);
      }
      // 过手之环（第 3 章）：顶栏那一格说的进度必须与引擎门槛同源（不然 HUD 会说谎）
      console.log('== 附加 · 过手之环顶栏自检 ==');
      let okZeal = true, zealLine = '';
      let okFinal = true, finalLine = '';
      {
        const os = require('os');
        const readZ = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-zeal-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=zeal`,
          ];
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        let outZ = readZ();
        if (outZ.indexOf('zealPip=') < 0) outZ = readZ();
        const pipOk = /zealPip=🎯 12\/20/.test(outZ);
        const nextOk = /"kills":12[^}]*"need":20/.test(outZ) || /"need":20[^}]*"kills":12/.test(outZ);
        // 塔顶的账（同帧第 10 层）：徽记要在，且点开念的白打数必须就是引擎那一份
        const finPipOk = /finalPip=💀 决战/.test(outZ);
        const finW = /"white":(\d+)/.exec(outZ);
        const refW = /"damage":(\d+)/.exec(outZ.slice(outZ.indexOf('wref=')));
        const finDataOk = /"name":"碑魔"/.test(outZ) && !!finW && !!refW && finW[1] === refW[1];
        okFinal = finPipOk && finDataOk;
        finalLine = `徽记 ${finPipOk ? '💀 决战' : '缺'} / 白打 ${finW ? finW[1] : '缺'} vs 引擎 ${refW ? refW[1] : '缺'}`;
        console.log((okFinal ? '✓' : '✗') + ' 塔顶的账 ' + finalLine);
        okZeal = pipOk && nextOk;
        zealLine = `徽记 ${pipOk ? '🎯 12/20' : '不符'} / 下一档 ${nextOk ? '20' : '不符'}`;
        console.log((okZeal ? '✓' : '✗') + ' 过手之环顶栏 ' + zealLine);
      }
      // 战备罗盘开关（2026-12-03 11:4x 自检）：这颗按钮是「撞怪自动打法」的唯一入口，
      // 上线起零截图零断言——11:2x 删方向键把它的 click 处理整段卷走，页面留着按钮、
      // 点下去一个字不响，也没人发现。这里真点一次：aria-pressed 与状态字必须一起翻面。
      console.log('== 附加 · 战备罗盘开关 ==');
      let okAutoPrep = true, autoPrepLine = '';
      {
        const os = require('os');
        const readA = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-autoprep-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=autoprep`,
          ];
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        let outA = readA();
        if (outA.indexOf('autoPrep=') < 0) outA = readA();
        const m = /autoPrep=(\{[^\n]*\})/.exec(outA);
        let j = null;
        try { j = m ? JSON.parse(m[1]) : null; } catch (e) { j = null; }
        const flipped = !!j && j.shown === true
          && /^true\|自动战备 · 开$/.test(j.before || '') && /^false\|自动战备 · 关$/.test(j.after || '');
        okAutoPrep = flipped;
        autoPrepLine = j ? `shown=${j.shown} ${j.before} → ${j.after}` : '读数缺失';
        console.log((okAutoPrep ? '✓' : '✗') + ' 战备罗盘开关 ' + autoPrepLine);
      }
      // HUD 徽记的点开通道（2026-12-04 02:xx）：五枚徽记里 🛡 是最后一颗被补上 click 的——
      // 🧭/🗡️/🎯/💀 早就能点出含义，只有「本层还有几次格挡」这颗点了什么都不发生，
      // 而它恰恰最需要解释（「🛡2」这个 2 是什么，新玩家猜不出来）。这里真点两次读提示条。
      console.log('== 附加 · HUD 徽记点开通道 ==');
      let okPip = true, pipLine = '';
      {
        const os = require('os');
        const readP = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-pip-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=hudmax`,
          ];
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          return m ? m[1] : '';
        };
        let outP = readP();
        if (outP.indexOf('pipTips=') < 0) outP = readP();
        const m = /pipTips=(\[[^\n]*\])/.exec(outP);
        let arr = null;
        try { arr = m ? JSON.parse(m[1]) : null; } catch (e) { arr = null; }
        // 两条断言都是「点了有话说」，不背整句文案：换一种加成（盾谱/断刃）数字会变，句子不该变红。
        const blockOk = !!arr && /^blockPip=.*格挡.*次/.test(arr[0] || '') && /%/.test(arr[0] || '');
        const compOk = !!arr && /^compassPip=.*罗盘.*件/.test(arr[1] || '');
        okPip = blockOk && compOk;
        pipLine = arr ? `${arr[0]} / ${arr[1]}` : '读数缺失';
        console.log((okPip ? '✓' : '✗') + ' HUD 徽记点开 ' + pipLine);
      }
      // 缠斗（第 2 章起的第三把打法）：面板上的数字必须与引擎同源
      console.log('== 附加 · 缠斗面板自检 ==');
      let okTangle = true, tangleLine = '';
      {
        const os = require('os');
        const readR = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-tangle-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=tanglebattle`,
          ];
          const q = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(q.stdout || '');
          return m ? m[1] : '';
        };
        let outR = readR();
        if (outR.indexOf('bsTangle=') < 0) outR = readR();
        const shown = outR.indexOf('bsTangle=') >= 0 && outR.indexOf('HIDDEN') < 0 && outR.indexOf('缠斗') >= 0;
        const saved = /"extra":(\d+)/.exec(outR);
        // 2026-11-24：战前卡的缠斗文案是「多掉 N 血 · 经验 A→B」（差额 + 换到多少，一句说完）
        // 2026-11-25 06:5x 焦点D 前它是「多挨一轮 +N 血」——加号指向**掉的血**、且与卡右边的「−N」反向
        // 2026-11-30 05:xx 焦点C：删掉「×2」只留绝对值——倍数没绝对量，玩家比不出值不值
        // （实测兑换率跨层 0.20 → 3.46，17 倍）。端点从引擎 `tangleInfo` 的 JSON 里取，与卡面同源。
        const saveOk = !!saved && outR.indexOf('多掉 ' + saved[1] + ' 血') >= 0;
        const expM = /"exp":(\d+),"expGain":(\d+)/.exec(outR);
        const costOk = !!expM && outR.indexOf('经验 ' + expM[1] + '→' + expM[2]) >= 0;
        // 节奏守门（2026-11-15 21:5x）：缠斗在第 5 层，威胁读数在第 6 层——
        // 第 5 层这一战不许一次冒出两块，否则第 4 层拆出来的那块又塞回来了
        const paceOk = /threatAt5=off/.test(outR);
        // 战斗面板元素预算（2026-11-15 21:5x）：第 5 层的实测上界——块 ≤ 8 / 按钮 = 3 / 字 ≤ 120。
        // 这屏此前从没进过任何预算，涨到 9 块 3 按钮 119 字也没人管
        // 2026-11-24：打法按钮搬去战前面板，战斗内按钮数应为 0（不再靠抢点）
        const pb5 = /panelBlocks=(\d+) panelButtons=(\d+) panelChars=(\d+)/.exec(outR);
        const budgetOk = !!pb5 && Number(pb5[1]) <= 7 && Number(pb5[2]) === 0 && Number(pb5[3]) <= 120;
        // 2026-11-28：战斗面板内那三颗按钮已随收敛轮删掉（`.bs-block` 全族）；
        // 同日「撞怪直接开打」之后，正式流程连战前面板都不再弹——首章这一战该看的是
        // 「面板没开」而不是「只开一格」（面板只在 `__prepAuto === false` 的探针路径里存在）。
        const readFirst = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-first-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=battle`,
          ];
          const q = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(q.stdout || '');
          return m ? m[1] : '';
        };
        const outF = readFirst();
        const fbM = /firstPanel=(\{[^}]*\})/.exec(outF);
        let fb = null;
        try { fb = fbM ? JSON.parse(fbM[1]) : null; } catch (e) { fb = null; }
        const firstOk = !!fb && Array.isArray(fb.picks) && fb.prepOpen === false
          && ['block', 'guard', 'tangle'].every((k) => fb.picks.indexOf(k) < 0);
        // 第 1 层首战那一屏的预算：块 ≤ 5 / 按钮 0（0 按钮＝还没学盾谱，不该有任何打法）
        const pb1 = /firstPanelBudget=panelBlocks=(\d+) panelButtons=(\d+) panelChars=(\d+)/.exec(outF)
          || /panelBlocks=(\d+) panelButtons=(\d+) panelChars=(\d+)/.exec(outF);
        const firstBudgetOk = !!pb1 && Number(pb1[1]) <= 5 && Number(pb1[2]) === 0;
        okTangle = shown && saveOk && costOk && paceOk && budgetOk && firstOk && firstBudgetOk;
        tangleLine = `面板 ${shown ? '在' : '缺'} / 多挨一轮与引擎同源 ${saveOk ? saved[1] : '不符'} / 收益写明 ${costOk ? '是' : '否'} / 第 5 层不带威胁读数 ${paceOk ? '是' : '否（又塞回来一块）'} / 预算 ${budgetOk ? pb5[1] + '块·' + pb5[2] + '钮·' + pb5[3] + '字' : '超或缺'} / 首章只一格 ${firstOk ? '是' : '否（' + JSON.stringify(fb) + '）'} / 首章预算 ${firstBudgetOk ? pb1[1] + '块·' + pb1[2] + '钮' : '超或缺'}`;
        console.log((okTangle ? '✓' : '✗') + ' 缠斗面板 ' + tangleLine);
      }
      // 架盾（格挡的第二种用法：摊平整层 vs 集中挡一场）：面板数字必须与引擎同源
      console.log('== 附加 · 架盾面板自检 ==');
      let okGuard = true, guardLine = '';
      {
        const os = require('os');
        const readG = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-guard-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=guardbattle`,
          ];
          const q = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(q.stdout || '');
          return m ? m[1] : '';
        };
        const outG = readG();
        const shown = outG.indexOf('bsGuard=') >= 0 && outG.indexOf('HIDDEN') < 0 && outG.indexOf('架盾') >= 0;
        const txtM = /bsGuard=([\s\S]*?) guard=/.exec(outG);
        const txt = txtM ? txtM[1].trim() : '';
        const gDmg = /guard=(\d+)/.exec(outG);
        const gPlain = /plain=(\d+)/.exec(outG);
        const gCnt = /count=(\d+)/.exec(outG);
        const gCan = /can=(true|false)/.exec(outG);
        const n = /此后 (\d+) 场/.exec(txt);
        // 「此后 N 场」＝本层怪数 − 正在打的这只（这一场的账由「这战剩」交代）——
        // 与威胁读数「这一层还剩 N 只」同一个口径，两处并列时不许差 1
        const countOk = !!n && !!gCnt && n[1] === String(Number(gCnt[1]) - 1);
        const pctOk = txt.indexOf('每场 −15%') >= 0;
        // 架盾那一场必须正好是白打的 85%——差一点就是面板在说谎
        const mathOk = !!gDmg && !!gPlain && Number(gDmg[1]) === Math.round(Number(gPlain[1]) * 0.85);
        const canOk = !!gCan && gCan[1] === 'true';
        // 节奏守门（2026-11-15 21:5x）：第 4 层只教架盾——缠斗与威胁读数这时都不许露脸
        const paceG = /tangleAt4=off/.test(outG) && /threatAt4=off/.test(outG);
        // 第 4 层的实测上界（改完的量法）：块 ≤ 7 / 按钮 = 2 / 字 ≤ 100
        const pb4 = /panelBlocks=(\d+) panelButtons=(\d+) panelChars=(\d+)/.exec(outG);
        const budgetG = !!pb4 && Number(pb4[1]) <= 6 && Number(pb4[2]) === 0 && Number(pb4[3]) <= 100;
        okGuard = shown && countOk && pctOk && mathOk && canOk && paceG && budgetG;
        guardLine = `面板 ${shown ? '在' : '缺'} / 余场数与引擎同源 ${countOk ? n[1] : '不符'} / 比例写明 ${pctOk ? '−15%' : '否'} / 承伤=白打×0.85 ${mathOk ? gDmg[1] : '不符'} / 入口条件 ${canOk ? '可架' : '不符'} / 第 4 层只此一块 ${paceG ? '是' : '否'} / 预算 ${budgetG ? pb4[1] + '块·' + pb4[2] + '钮·' + pb4[3] + '字' : '超或缺'}（${txt || '无'}）`;
        console.log((okGuard ? '✓' : '✗') + ' 架盾面板 ' + guardLine);
      }
      // 本层威胁读数（第 6 层起）：还剩 N 只的数字必须与引擎读到的一致
      console.log('== 附加 · 本层威胁读数自检 ==');
      let okThreat = true, threatLine = '';
      {
        const os = require('os');
        const readTh = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-threat-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=threatbattle`,
          ];
          const q = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(q.stdout || '');
          return m ? m[1] : '';
        };
        let outT = readTh();
        if (outT.indexOf('bsThreat=') < 0) outT = readTh();
        const thM = /bsThreat=([\s\S]*?) threat=/.exec(outT);
        const thTxt = thM ? thM[1].trim() : '';
        const thCount = /"count":(\d+)/.exec(outT);
        const thNum = /这一层还剩 (\d+) 只/.exec(thTxt);
        const countOkT = !!thNum && !!thCount && thNum[1] === thCount[1] && /(最贵|打不穿)/.test(thTxt);
        // 第 6 层是三块全在的最满载屏：块 ≤ 9 / 按钮 ≤ 3 / 字 ≤ 140（这是「一屏最多能有多少」的上界）
        const pb6 = /panelBlocks=(\d+) panelButtons=(\d+) panelChars=(\d+)/.exec(outT);
        const budgetT = !!pb6 && Number(pb6[1]) <= 8 && Number(pb6[2]) === 0 && Number(pb6[3]) <= 140;
        // 同屏口径：架盾「此后 N 场」必须等于威胁读数「这一层还剩 N 只」——
        // 两个数差 1 并排摆着，玩家只会读成「面板算错了」（2026-11-15 21:5x 加练修的正是这个）
        const gSame = /bsGuardSame=([\s\S]*?)(?: panelBlocks=|$)/.exec(outT);
        const gSameTxt = gSame ? gSame[1].trim() : '';
        const gSameNum = /此后 (\d+) 场/.exec(gSameTxt);
        const sameOk = !!gSameNum && !!thNum && gSameNum[1] === thNum[1];
        okThreat = countOkT && budgetT && sameOk;
        threatLine = `面板 ${thTxt ? '在' : '缺'} / 还剩几只与引擎同源 ${countOkT ? thNum[1] : '不符'} / 与架盾「此后 N 场」同口径 ${sameOk ? gSameNum[1] : '不符（' + gSameTxt + '）'} / 满载预算 ${budgetT ? pb6[1] + '块·' + pb6[2] + '钮·' + pb6[3] + '字' : '超或缺'}（${thTxt || '无'}）`;
        console.log((okThreat ? '✓' : '✗') + ' 本层威胁读数 ' + threatLine);
      }
      // 同形第二声（2026-12-04）：形状语言那句「这个形我念过一次了」必须真的渲染在名字块里。
      // 补的是 04:00 变体1 记的缺口——上一轮改了代码、加了纯函数单测，却没有一张画面证据
      // （`battletwice` 拍的不是同形第二只）。断言只比对「DOM == View.shapeTicket」，不背文案：
      // 文案会改，模型不会（换一种说法仍应绿，换一个判据才该红）。
      console.log('== 附加 · 同形提醒自检 ==');
      let okShape = true, shapeLine = '';
      {
        const os = require('os');
        const readS = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-shape-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', 'http://127.0.0.1:' + PORT + '/tools/shot.html?scene=shapesame',
          ];
          const q = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(q.stdout || '');
          return m ? m[1] : '';
        };
        let outS = readS();
        if (outS.indexOf('shapeNote=') < 0) outS = readS();
        const km = /shapeKey=(\w+) shapeModel=([^\r\n]*)/.exec(outS);
        const nm = /shapeNote=([^\r\n]*)/.exec(outS);
        const keyS = km ? km[1] : '';
        const modelS = km ? km[2].trim() : '';
        const noteS = nm ? nm[1].trim() : '';
        // 形的身份必须是画面上那一个（与 Renderer 画剪影读同一张表），不是另抄一份形状名
        const keyOk = keyS === 'idolShape';
        const noteOk = noteS !== '' && noteS !== 'MISS' && noteS === modelS;
        // 同一块里只能有一句：首遇特性规则不该和形状提醒同时出现
        const leakOk = /shapeTraitLeak=clean/.test(outS);
        const fm = /shapeFit=(in|CLIP) h=(\d+) panelBlocks=(\d+) panelButtons=(\d+) panelChars=(\d+)/.exec(outS);
        const fitOk = !!fm && fm[1] === 'in' && Number(fm[2]) > 0;
        // 第 4 层面板实测 5 块 / 0 钮 / 58 字：上限给到 7 块 80 字（能抓到「又塞回去一块」）
        const budgetOk = !!fm && Number(fm[3]) <= 7 && Number(fm[4]) === 0 && Number(fm[5]) <= 80;
        okShape = keyOk && noteOk && leakOk && fitOk && budgetOk;
        shapeLine = '形 ' + (keyS || '缺') + ' / 渲染==模型 ' + (noteOk ? '是' : '否（' + (noteS || '空') + '）')
          + ' / 同块不混特性规则 ' + (leakOk ? '是' : '否')
          + ' / 名字块不被裁 ' + (fitOk ? fm[2] + 'px' : '否')
          + ' / 预算 ' + (budgetOk ? fm[3] + '块·' + fm[4] + '钮·' + fm[5] + '字' : '超或缺');
        console.log((okShape ? '✓' : '✗') + ' 同形第二声 ' + shapeLine);
      }
      // 卡关条的承伤读数（2026-12-04 09:0x）：连击怪（×1.7）的承伤落在小数上
      // （锈牙 16 回合 × 107.1 = 1713.6），裸插值上屏就是「1713.6000000000001」。
      // 判据不是背死文案，而是「渲染 == 引擎真值取整」：这条路径此前六轮没有一张截图、一条断言。
      console.log('== 附加 · 卡关条取整自检 ==');
      let okStuckFrac = true, stuckFracLine = '';
      {
        const os = require('os');
        const readSF = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-stuckfrac-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', 'http://127.0.0.1:' + PORT + '/tools/shot.html?scene=stuckfrac',
          ];
          const q = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(q.stdout || '');
          return m ? m[1] : '';
        };
        let outSF = readSF();
        if (outSF.indexOf('stuckBar=') < 0) outSF = readSF();
        const mm = /stuckBar=(shown|HIDDEN|MISS)[^\n]*?text=([^\n]*?)\sraw=([\d.]+|undefined|null)/.exec(outSF);
        const shown = mm && mm[1] === 'shown';
        const text = mm ? mm[2] : '';
        const raw = mm ? Number(mm[3]) : NaN;
        const num = /掉 (\d+(?:\.\d+)?) 血/.exec(text);
        const noDecimal = !/\d\.\d/.test(text);
        const sameOk = !!num && isFinite(raw) && Number(num[1]) === Math.round(raw);
        okStuckFrac = !!shown && noDecimal && sameOk;
        stuckFracLine = (shown ? '卡关条 在' : '卡关条 缺（' + text.slice(0, 20) + '）')
          + ' / 屏上 ' + (num ? num[1] : '缺') + ' == 引擎 ' + (isFinite(raw) ? raw : '缺')
          + ' / 无小数 ' + (noDecimal ? '是' : '否')
          + '（' + (text || '空').slice(0, 40) + '）';
        console.log((okStuckFrac ? '✓' : '✗') + ' 卡关条取整 ' + stuckFracLine);
      }
      // 双挡之环（2026-12-04 修活）：盾牌上的「本层剩 N 次」与战前面板那张格挡卡必须是同一个数。
      // 这个场景从 46 层重排起就拍不到面板——站位 (9,2) 上方是空地，读数长期 `HIDDEN`，
      // 而闸门只量截图体积，所以它绿了好几轮、其实一张面板都没有。现在站第 4 层 (1,3) 朝下撞咬铁。
      console.log('== 附加 · 双挡之环自检 ==');
      let okTwice = true, twiceLine = '';
      {
        const os = require('os');
        const readT2 = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-twice-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', 'http://127.0.0.1:' + PORT + '/tools/shot.html?scene=battletwice',
          ];
          const q = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(q.stdout || '');
          return m ? m[1] : '';
        };
        let outT2 = readT2();
        if (outT2.indexOf('prepBlockTwice=') < 0) outT2 = readT2();
        const tm = /prepBlockTwice=([\s\S]*?) left=(\d+)/.exec(outT2);
        const card = tm ? tm[1].trim() : '';
        const left = tm ? tm[2] : '';
        const shown2 = card !== '' && card !== 'HIDDEN' && card.indexOf('格挡') >= 0;
        // 面板那句「本层剩 N 次」与 E.blockLeft() 必须同数（差 1 会被读成算错）
        const num = /本层剩 (\d+) 次/.exec(card);
        const sameOk = !!num && left !== '' && num[1] === left;
        okTwice = shown2 && sameOk;
        twiceLine = '面板 ' + (shown2 ? '在' : '缺（' + (card || '空') + '）')
          + ' / 面板余次 ' + (num ? num[1] : '缺') + ' == 引擎 ' + (left || '缺')
          + ' / 卡片「' + card.slice(0, 24) + '」';
        console.log((okTwice ? '✓' : '✗') + ' 双挡之环 ' + twiceLine);
      }
      // 折戟页重演（2026-12-04 自检）：死局那条路径此前**没有任何量具**——
      // 折戟页只从战后回调里弹，读档读到 `over:true, hp:0` 时无人接手，
      // 玩家继续游戏后怪一律 idle（点了没反应），只能靠首页「放下重来」丢进度。
      // 判据四件事一起判：页回来了 / 余烬没发第二遍 / 履历没记第二笔 / 血还是 0（可复活）。
      console.log('== 附加 · 折戟页重演自检 ==');
      let okDR = true, drLine = '';
      {
        const os = require('os');
        const readDR = () => {
          const args = [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-deathresume-' + process.pid),
            '--virtual-time-budget=30000',
            '--dump-dom', 'http://127.0.0.1:' + PORT + '/tools/shot.html?scene=deathresume',
          ];
          const q = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(q.stdout || '');
          return m ? m[1] : '';
        };
        let outDR = readDR();
        if (outDR.indexOf('deathresume=') < 0) outDR = readDR();
        const dm = /deathresume=(shown|HIDDEN)[^\n]*?title=([^\n]*?) note=(in|MISS\([^)]*\)) emberSame=(true|false) fallsSame=(true|false) hp=([^\s]+) over=([^\s]+)/.exec(outDR);
        const shownDR = !!dm && dm[1] === 'shown';
        const noteIn = !!dm && dm[3] === 'in';
        const emberSame = !!dm && dm[4] === 'true';
        const fallsSame = !!dm && dm[5] === 'true';
        const hpZero = !!dm && Number(dm[6]) === 0;
        okDR = shownDR && noteIn && emberSame && fallsSame && hpZero;
        drLine = (shownDR ? '折戟页 在（' + (dm ? dm[2] : '').slice(0, 10) + '）' : '折戟页 缺')
          + ' / 余烬不重发 ' + (emberSame ? '是' : '否')
          + ' / 履历不重记 ' + (fallsSame ? '是' : '否')
          + ' / 余烬那句 ' + (noteIn ? '在' : '缺')
          + ' / 血 ' + (dm ? dm[6] : '缺') + (hpZero ? '（可复活）' : '（不是死档）');
        console.log((okDR ? '✓' : '✗') + ' 折戟重演 ' + drLine);
      }
      // 横屏留一张目视证据（闸门里只有数字断言，排版错乱还得看眼睛）
      {
        const os = require('os');
        const file = path.join(OUT, 'landscape.png');
        const r = spawnSync(chrome, [
          '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-sandbox', '--no-first-run',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-land-' + process.pid),
          '--window-size=844,390', '--virtual-time-budget=9000',
          '--screenshot=' + file,
          `http://127.0.0.1:${PORT}/index.html?dev=1#demo=3,5,5`,
        ], { encoding: 'utf8' });
        const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
        const ok = r.status === 0 && size > 8000;
        if (!ok) failAt(true);
        console.log((ok ? '✓' : '✗') + ` scene landscape(844x390) ${(size / 1024).toFixed(0)}KB`);
      }
      // 多视口适配：手机横屏 / 小屏 / 极矮横屏下的画布与顶栏数值
      // （2026-11-15 实测：横屏画布撑出容器压住顶栏、390 宽血条数字被裁成「00/10」）
      console.log('== 附加 · 多视口适配自检 ==');
      let okVp = true, vpLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-vp-' + process.pid),
          '--virtual-time-budget=90000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/vp-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const bits = /(?:ALLPASS|HASFAIL)\|([01]+)/.exec(t);
          const fails = (t.match(/^✗ .*$/gm) || []).map((s) => s.replace(/^✗\s*/, ''));
          return { pass: /ALLPASS\|1+/.test(t), bits: bits ? bits[1] : '', fails: fails };
        };
        let r = read();
        if (!r.bits) r = read();
        okVp = r.pass;
        vpLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okVp ? '✓' : '✗') + ` 多视口适配 ${vpLine}` + (okVp ? '' : '\n   ' + r.fails.slice(0, 4).join('\n   ')));
      }

      // 弹层多视口：主界面量过了，弹层这一层没量过——「按钮在不在视野里」才是玩家会卡住的地方
      // （2026-11-15 实测：844×390 榜单关闭按钮 top 406 / 视口 390；结算页「再来一局」在竖屏也要滚过整份账）
      console.log('== 附加 · 弹层多视口自检 ==');
      let okVm = true, vmLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-vm-' + process.pid),
          '--virtual-time-budget=120000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/vp-modal-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const bits = /(?:ALLPASS|HASFAIL)\|([01]+)/.exec(t);
          const fails = (t.match(/^✗ .*$/gm) || []).map((s) => s.replace(/^✗\s*/, ''));
          return { pass: /ALLPASS\|1+/.test(t), bits: bits ? bits[1] : '', fails: fails };
        };
        let r = read();
        if (!r.bits) r = read();
        okVm = r.pass;
        vmLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okVm ? '✓' : '✗') + ` 弹层多视口 ${vmLine}` + (okVm ? '' : '\n   ' + r.fails.slice(0, 5).join('\n   ')));
      }

      // 触控目标尺寸：此前所有闸门量的都是「元素在不在、会不会溢出」，没有一条量「手指点不点得中」。
      // 2026-11-15 首次实测：10 类可点元素里 6 类短边不足 30px（最小的「贴朋友的挑战码」输入框 17px 高）。这里用射线实测命中区（不读 rect：视觉尺寸与可点范围是两件事）。
      console.log('== 附加 · 触控目标尺寸自检 ==');
      let okTap = true, tapLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-tap-' + process.pid),
          '--virtual-time-budget=150000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/tap-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const bits = /(?:ALLPASS|HASFAIL)\|([01]+)/.exec(t);
          const fails = (t.match(/^✗ .*$/gm) || []).map((s) => s.replace(/^✗\s*/, ''));
          return { pass: /ALLPASS\|1+/.test(t), bits: bits ? bits[1] : '', fails: fails };
        };
        let r = read();
        if (!r.bits) r = read();
        okTap = r.pass;
        tapLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okTap ? '✓' : '✗') + ` 触控目标尺寸 ${tapLine}` + (okTap ? '' : '\n   ' + r.fails.slice(0, 6).join('\n   ')));
      }

      // 文字可读性：逐屏枚举所有可见文字节点，算「前景（含 alpha）叠在真实底色（逐层合成 + 渐变取各停靠点）」
      // 的 WCAG 对比度。此前两轮各碰巧撞见一处（.choice-hint 2.7:1 / .bs-hint 2.90:1），从没整屏扫过；
      // 本轮扫出的是同一族病散在多个选择器里：弱文档落到带白薄底的行上只有 2.46:1、5 个 hint 类还写着
      // #555d6d / #4e5666、图鉴「尚未相遇」拿描边色 rgba(255,255,255,.16) 当文字色（1.6:1）、
      // 复制/贴码两颗按钮压根没套上 .si-buy 的外观（落回浏览器默认浅灰底 = 深色面板里两块白砖）。
      let okContrast = true, contrastLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-contrast-' + process.pid),
          '--virtual-time-budget=240000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/contrast-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const num = (k) => {
            const m = new RegExp(k + '=(\\d+)').exec(t);
            return m ? Number(m[1]) : -1;
          };
          const bits = /(?:ALLPASS|DUMP)\|([01]+)/.exec(t);
          const fails = (t.match(/^C\|[^<\n]+$/gm) || []).slice(0, 6).map((s) => s.replace(/^C\|/, ''));
          return { bits: bits ? bits[1] : '', scenes: num('SCENES'), texts: num('TEXTNODES'),
            below: num('BELOW'), ua: num('UADEFAULT'), fails };
        };
        let r = read();
        if (!r.bits || r.scenes < 0) r = read();
        // 三条：①一项都不许低于门槛 ②表单控件不许落回浏览器默认外观 ③探针必须真跑到 40 屏 / 1500+ 文字节点
        // （屏数或节点数掉下来 = 探针静默空跑或有人把屏删掉，那种「全绿」是假绿）。
        // 2026-11-25：屏数 26→40。原来那 26 屏把「玩家真正反复看的那几屏」漏在外面——prep 是每场战斗
        // 必经的决策屏、bossintro 每次章末必看，三种打法战斗 / 日榜 / 终局 / 满 HUD 也都是高频界面。
        // 量过的屏必须等于玩家反复看的屏，否则「可读性合格」只是抽样合格。
        okContrast = /^1+$/.test(r.bits || '') && r.ua === 0 && r.scenes >= 40 && r.texts >= 1500;
        contrastLine = r.scenes < 0 ? '读数失败'
          : `${r.texts} 个文字节点 / ${r.scenes} 屏 · 低于门槛 ${r.below} · 表单默认外观 ${r.ua}`;
        console.log((okContrast ? '✓' : '✗') + ' 文字可读性 ' + contrastLine
          + (okContrast ? '' : (r.fails.length ? '\n   ' + r.fails.join('\n   ') : '')));
      }

      // 动效进场自检：动效此前只在 11-17 被人眼读过一遍，结论只活在日志里；11-24 又进了四样新界面
      // （战前面板 / 面板场景 / 锁芯 / 深色变体怪），没人回头看过。这里量「只有浏览器能答」的那一半：
      // 21 个浮层与已知展开块，被插入视野的那一刻有没有真在跑的 animation。
      // 纯 CSS 的那一半（孤儿关键帧 / reduced-motion 豁免 / 展开块登记）在 code-test 里，不重复实现。
      let okMotion = true, motionLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-motion-' + process.pid),
          '--virtual-time-budget=60000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/motion-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const num = (k) => {
            const m = new RegExp(k + '=(\\d+)').exec(t);
            return m ? Number(m[1]) : -1;
          };
          const bits = /(?:ALLPASS|DUMP)\|([01]+)/.exec(t);
          const fails = (t.match(/^✗[^<\n]+$/gm) || []).slice(0, 6).map((s) => s.replace(/^✗\s*/, ''));
          return { bits: bits ? bits[1] : '', ov: num('OVERLAY'), blk: num('BLOCK'),
            ovMiss: num('OVMISS'), blkMiss: num('BLOCKMISS'), fails };
        };
        let r = read();
        if (!r.bits || r.ov < 0) r = read();
        // 三条：①一位都不许是 0 ②浮层 / 展开块的**条数下限**跟着内容走
        // （21 个浮层、4 个展开块——少了就是有人删了，或探针静默空跑）
        okMotion = /^1+$/.test(r.bits || '') && r.ov >= 21 && r.blk >= 4;
        motionLine = r.ov < 0 ? '读数失败'
          : `${r.ov} 浮层 / ${r.blk} 展开块 · 硬切 浮层 ${r.ovMiss} · 展开块 ${r.blkMiss}`;
        console.log((okMotion ? '✓' : '✗') + ' 动效进场 ' + motionLine
          + (okMotion ? '' : (r.fails.length ? '\n   ' + r.fails.join('\n   ') : '')));
      }

      // 音效自检：源码里出现的每个音效名都必须在预置表内（写错就是一个永久静音），
      // 外加「每个预置真发声 / 关掉开关真不响 / 三条关键路径点的名字对不对」
      let okSfx = true, sfxLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-sfx-' + process.pid),
          '--virtual-time-budget=30000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/sfx-check.html?gate=1`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          // 只认 <title> 里的读数：dump 的正文里也含脚本源码（'PASS|' / 'FAIL|' 字面量），
          // 整篇扫会把「页内脚本」误当成失败标记——第一版就是这么把自己判红的
          const tt = (/<title>([^<]*)<\/title>/.exec(t) || [])[1] || '';
          const bits = /(?:PASS|FAIL)\|([01]+)/.exec(tt);
          const fails = (t.match(/^✗ .*$/gm) || []).map((s) => s.replace(/^✗\s*/, ''));
          return { pass: /^PASS\|1+$/.test(tt.trim()), bits: bits ? bits[1] : '', fails: fails };
        };
        let r = read();
        if (!r.bits) r = read();
        okSfx = r.pass;
        sfxLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okSfx ? '✓' : '✗') + ` 音效自检 ${sfxLine}` + (okSfx ? '' : '\n   ' + r.fails.slice(0, 5).join('\n   ')));
      }

      // 减弱动效（prefers-reduced-motion）：跑两遍——默认模式循环动效必须在，减弱模式必须停，
      // 且两遍都不许误伤一次性进场（popIn/fadeIn）。第二遍必须 REDUCE=1，旗标没生效就是假绿。
      let okRm = true, rmLine = '';
      {
        const os = require('os');
        const one = (extra, tag) => {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-rm-' + tag + '-' + process.pid),
            '--virtual-time-budget=20000', ...extra,
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/rm-check.html`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const tt = (/<title>([^<]*)<\/title>/.exec(p.stdout || '') || [])[1] || '';
          const m = /(ALLPASS|HASFAIL)\|([01]+)\|R([01])/.exec(tt.trim());
          return { ok: tt.trim().indexOf('ALLPASS') === 0, bits: m ? m[2] : '', reduce: m ? m[3] : '' };
        };
        const a = one([], 'default');
        const b = one(['--force-prefers-reduced-motion'], 'reduce');
        const cnt = (x) => (x ? (x.match(/1/g) || []).length + '/' + x.length : '—');
        okRm = a.ok && b.ok && a.reduce === '0' && b.reduce === '1';
        rmLine = `默认 ${cnt(a.bits)} · 减弱 ${cnt(b.bits)}` + (b.reduce === '1' ? '' : '（旗标未生效）');
        console.log((okRm ? '✓' : '✗') + ` 减弱动效 ${rmLine}`);
      }

      // 错误通道：三类未捕获异常（脚本 / 未处理拒绝 / 资源）必须留痕，且不接管输入。
      // 这一面此前一条都不记——玩家侧完全静默（2026-11-15 实测：注入三个异常，漏斗仍是空的）。
      let okErr = true, errLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-err-' + process.pid),
          '--virtual-time-budget=20000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/err-check.html`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          // 只认 <title>：dump 正文含页内脚本源码（'FAIL|' 字面量），整篇扫会自己判红
          const tt = (/<title>([^<]*)<\/title>/.exec(t) || [])[1] || '';
          const bits = /(?:ALLPASS|HASFAIL)\|([01]+)/.exec(tt);
          const fails = (t.match(/^FAIL\|.*$/gm) || []).map((s) => s.replace(/^FAIL\|\s*/, ''));
          return { pass: /^ALLPASS\|1+$/.test(tt.trim()), bits: bits ? bits[1] : '', fails: fails };
        };
        let r = read();
        if (!r.bits) r = read();
        // 源码契约放在 Node 侧（探针页取 /js/main.js 在 headless 下偶发 NetworkError）：
        // 整帧在 try 里 / 续命在 finally / loop 段里只有一个 try（不再单独护 draw）
        const msrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
        const tryFirst = /function loop\(\)\s*\{\s*try\s*\{/.test(msrc);
        const finallyRaf = /finally\s*\{[\s\S]{0,160}?requestAnimationFrame\(loop\)/.test(msrc);
        const loopHead = (msrc.match(/function loop\(\)[\s\S]*?finally\s*\{/) || [''])[0];
        const tryCount = (loopHead.match(/\btry\s*\{/g) || []).length;
        const okSrc = tryFirst && finallyRaf && tryCount === 1;
        if (!okSrc) r.pass = false;
        r.bits = (r.bits || '') + (tryFirst ? 1 : 0) + (finallyRaf ? 1 : 0) + (tryCount === 1 ? 1 : 0);
        if (!tryFirst) r.fails.push('E9a loop 开头不是 try');
        if (!finallyRaf) r.fails.push('E9b 续命不在 finally（异常会冻结画面）');
        if (tryCount !== 1) r.fails.push('E9c loop 段里 try 数=' + tryCount + '（又单独护 draw 了）');
        okErr = r.pass;
        errLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okErr ? '✓' : '✗') + ` 错误通道 ${errLine}` + (okErr ? '' : '\n   ' + r.fails.slice(0, 6).join('\n   ')));
      }

      // 存档写失败：配额满 / 设备禁用存储 / 无痕模式下，写失败必须可查、可见、进漏斗，且不打断游戏。
      // 这一面此前被 `catch (e) {}` 整条吞掉（2026-11-15 实测）：玩家刷新后进度退回上一次成功保存处，零提示。
      let okSto = true, stoLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-sto-' + process.pid),
          '--virtual-time-budget=20000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/storage-check.html`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          // 只认 <title>：dump 正文含页内脚本源码（'FAIL|' 字面量），整篇扫会自己判红
          const tt = (/<title>([^<]*)<\/title>/.exec(t) || [])[1] || '';
          const bits = /(?:ALLPASS|HASFAIL)\|([01]+)/.exec(tt);
          const fails = (t.match(/^FAIL\|[^\n<]*/gm) || []).map((x) => x.replace(/^FAIL\|\s*/, ''));
          return { pass: /ALLPASS\|1+$/.test(tt.trim()), bits: bits ? bits[1] : '', fails: fails };
        };
        let r = read();
        if (!r.bits) r = read();
        // 源码契约（放 Node 侧：探针页在 headless 下取 /js/* 偶发 NetworkError）
        const msrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
        const esrc = fs.readFileSync(path.join(ROOT, 'js', 'engine.js'), 'utf8');
        const okHook = /Engine\.setStorageFailHook\(\(name, first\)/.test(msrc);
        const okNoStore = /noStoreHint/.test(msrc) && /towermates_probe/.test(msrc);
        // persist 现在带一个 force 参数（并发面加的），这里只认「函数体里有 return false 的失败分支」
        const okPersist = /function persist\([^)]*\)[\s\S]{0,900}?return false;/.test(esrc);
        if (!okHook) r.fails.push('ST 引擎回调没接（写失败没人知道）');
        if (!okNoStore) r.fails.push('ST 首页没有「存不了」那行（整块不可用时零提示）');
        if (!okPersist) r.fails.push('ST persist() 没有失败分支（又退回静默吞错）');
        if (!okHook || !okNoStore || !okPersist) r.pass = false;
        r.bits = (r.bits || '') + (okHook ? 1 : 0) + (okNoStore ? 1 : 0) + (okPersist ? 1 : 0);
        okSto = r.pass;
        stoLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okSto ? '✓' : '✗') + ` 存档写失败 ${stoLine}` + (okSto ? '' : '\n   ' + r.fails.slice(0, 6).join('\n   ')));
      }

      // 时间面：局内用时＝活跃时间（不是墙钟差）+ 跨零点刷新。
      // 此前「结束时刻 − 开局时刻」把切后台接电话那十分钟也算进这一局，而榜单同层按用时排；
      // 开始页「今日一塔 · M月D日」也会一直写着昨天（点下去进的是新一天的塔）。
      let okTime = true, timeLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-time-' + process.pid),
          '--virtual-time-budget=20000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/time-check.html`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const tt = (/<title>([^<]*)<\/title>/.exec(t) || [])[1] || '';
          const bits = /(?:ALLPASS|HASFAIL)\|([01]+)/.exec(tt);
          const fails = (t.match(/^FAIL\|[^\n<]*/gm) || []).map((x) => x.replace(/^FAIL\|\s*/, ''));
          return { pass: /ALLPASS\|1+$/.test(tt.trim()), bits: bits ? bits[1] : '', fails: fails };
        };
        let r = read();
        if (!r.bits) r = read();
        // 源码契约（放 Node 侧）：无头 --dump-dom 下 rAF 一帧都不跑，探针里量不到主循环，
        // 「真循环每帧喂 delta」只能在这里守——删掉接线就红，而不是悄悄退回墙钟差。
        const msrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
        const esrc = fs.readFileSync(path.join(ROOT, 'js', 'engine.js'), 'utf8');
        const loopHead = (msrc.match(/function loop\(\)[\s\S]*?\n    \}/) || [''])[0];
        const okAccrue = /Engine\.accrueActive\(now - frameAt\)/.test(loopHead);
        const okDayCheck = /checkDayRollover\(\)/.test(loopHead);
        const okSum = /activeMs/.test((esrc.match(/function summary\(\)[\s\S]*?\n  \}/) || [''])[0]);
        const okCap = /ACTIVE_CAP\s*=\s*250/.test(esrc) && /Math\.min\(Math\.max\(0, ms\), ACTIVE_CAP\)/.test(esrc);
        if (!okAccrue) r.fails.push('TM loop 没在喂活跃时间（用时又退回墙钟差）');
        if (!okDayCheck) r.fails.push('TM loop 没有跨零点检查（开始页会一直写昨天）');
        if (!okSum) r.fails.push('TM summary 没读 activeMs');
        if (!okCap) r.fails.push('TM 活跃时间没有单帧封顶（后台回来那一大段会记账）');
        if (!okAccrue || !okDayCheck || !okSum || !okCap) r.pass = false;
        r.bits = (r.bits || '') + (okAccrue ? 1 : 0) + (okDayCheck ? 1 : 0) + (okSum ? 1 : 0) + (okCap ? 1 : 0);
        okTime = r.pass;
        timeLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okTime ? '✓' : '✗') + ` 时间面 ${timeLine}` + (okTime ? '' : '\n   ' + r.fails.slice(0, 6).join('\n   ')));
      }

      // 并发面：同一浏览器开两页时，一份档只认一个写者。
      // 实测（2026-11-15）：A 页停在半小时前、B 页在另一页玩到第 5 层，A 走一步就把 B 的半小时静默抹掉。
      let okTab = true, tabLine = '';
      {
        const os = require('os');
        const args = [
          '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
          '--user-data-dir=' + path.join(os.tmpdir(), 'tm-tab-' + process.pid),
          '--virtual-time-budget=20000',
          '--dump-dom', `http://127.0.0.1:${PORT}/tools/tab-check.html`,
        ];
        const read = () => {
          const p = spawnSync(chrome, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const t = p.stdout || '';
          const tt = (/<title>([^<]*)<\/title>/.exec(t) || [])[1] || '';
          const bits = /(?:ALLPASS|HASFAIL)\|([01]+)/.exec(tt);
          const fails = (t.match(/^FAIL\|[^\n<]*/gm) || []).map((x) => x.replace(/^FAIL\|\s*/, ''));
          return { pass: /ALLPASS\|1+$/.test(tt.trim()), bits: bits ? bits[1] : '', fails: fails };
        };
        let r = read();
        if (!r.bits) r = read();
        // 源码契约：谁把写前校验删了、谁把 storage 事件断开，都在这里红（探针只测行为，测不到接线）
        const msrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
        const esrc = fs.readFileSync(path.join(ROOT, 'js', 'engine.js'), 'utf8');
        const okGuard = /if \(w && w !== s\.w\) \{ markConflict\(w\); return false; \}/.test(esrc);
        const okEvt = /addEventListener\('storage'/.test(msrc) && /Engine\.noteStorageWrite\(/.test(msrc);
        const okClaim = /Engine\.claim\(\)/.test(msrc) && /foreignOwnerFresh\(60000\)/.test(msrc);
        if (!okGuard) r.fails.push('TB 存档写前没有写者校验（又退回「谁后写谁说话」）');
        if (!okEvt) r.fails.push('TB 没接 storage 事件（另一页写了也不立刻停手）');
        if (!okClaim) r.fails.push('TB 继续游戏不认写者（会一进来就把那边顶掉）');
        if (!okGuard || !okEvt || !okClaim) r.pass = false;
        r.bits = (r.bits || '') + (okGuard ? 1 : 0) + (okEvt ? 1 : 0) + (okClaim ? 1 : 0);
        okTab = r.pass;
        tabLine = r.bits ? `${(r.bits.match(/1/g) || []).length}/${r.bits.length} 项` : '读数失败';
        console.log((okTab ? '✓' : '✗') + ` 并发面 ${tabLine}` + (okTab ? '' : '\n   ' + r.fails.slice(0, 6).join('\n   ')));
      }

      // 塔群（选塔屏）：每次开新局的第一屏，2026-11-28 之前 58 张截图里一张都没拍过。
      // 这一屏决定「第一次进来的人点什么」，所以断言不只看有没有，还看四张卡的可点区、
      // 状态是不是一眼可辨（一扇开着的门 + 三张暗卡），以及它有没有独占整屏。
      console.log('== 附加 · 塔群选塔屏自检 ==');
      let okTower2 = true, towerLine = '';
      {
        const readTw = (budget) => {
          const p = spawnSync(chrome, [
            '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
            '--user-data-dir=' + path.join(os.tmpdir(), 'tm-towers-' + process.pid),
            '--virtual-time-budget=' + (budget || 25000),
            '--dump-dom', `http://127.0.0.1:${PORT}/tools/shot.html?scene=towers`,
          ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
          const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(p.stdout || '');
          const body = m ? m[1] : '';
          // 只截一行：TOWERS 的 JSON 是单行（JSON.stringify 不折行），而它**内部还有花括号**
          // （rows 里每张卡一个对象）——用非贪婪 `\{[\s\S]*?\}` 会停在第一张卡的 `}` 上，解析必炸。
          const mm = /TOWERS=(\{[^\n]*\})/.exec(body);
          if (!mm) return { js: null, raw: body };
          try { return { js: JSON.parse(mm[1]), raw: body }; } catch (e) { return { js: null, raw: body }; }
        };
        // 并发负载下 boot 会变慢（整轮回归同时挂着截图与十几套探针），虚拟时间预算被吃掉时
        // err 框还没写进 TOWERS 就 dump 了。按已有的做法重试，预算逐次加长，最后一次把现场打出来。
        let rd = readTw(25000);
        if (!rd.js) rd = readTw(40000);
        if (!rd.js) rd = readTw(60000);
        const tw = rd.js;
        const rows = (tw && tw.rows) || [];
        const states = rows.map((r) => r.st);
        const checks = [
          ['面板在场 · 四张卡', !!tw && tw.show && rows.length === 4, tw ? rows.length : 0],
          ['独占整屏（下面不压别的浮层）', !!tw && (tw.under || []).join(',') === 'towerOverlay', tw ? (tw.under || []).join(',') : '-'],
          ['塔序 锈→灰→钟→无名', rows.map((r) => r.id).join(',') === 'rust,ash,bell,main', rows.map((r) => r.id).join(',')],
          ['首局一开三锁', states.filter((x) => x === 'now').length === 1 && states.filter((x) => x === 'locked').length === 3, states.join('/')],
          ['开着的写「从这里起」', (rows[0] || {}).state === '从这里起', (rows[0] || {}).state],
          // 锁卡上的因由（2026-12-03 12:5x）：此前一律写「未解锁」，静读一圈再动手的玩家读不到缺什么
          // ——因由只在点下去后 2 秒的红字里。现在锁卡自带「<上一座塔名>未通」/主塔「三塔未通」。
          // 期望值从 rows 自己推（前一张卡的 name），不写死塔名：塔序改名/换序时这条跟着走，
          // 只剩「退回未解锁」一种改法会红（正是要守的那一种）。
          ['锁着的卡写明缺哪座塔', (() => {
            const lk = rows.map((r, i) => ({ r, i })).filter((x) => x.r.st === 'locked');
            if (!lk.length) return false;
            return lk.every(({ r, i }) => r.id === 'main'
              ? r.state === '三塔未通'
              : (i > 0 && r.state === rows[i - 1].name + '未通'));
          })(), rows.filter((r) => r.st === 'locked').map((r) => r.state).join('/')],
          ['可点区高 ≥44', rows.length === 4 && rows.every((r) => r.h >= 44), rows.map((r) => r.h).join('/')],
          ['卡内文字不横溢', rows.length === 4 && rows.every((r) => r.ovf <= 0), rows.map((r) => r.ovf).join('/')],
          ['状态标签与楼层行都在卡内', rows.length === 4 && rows.every((r) => r.stateIn && r.emIn), rows.map((r) => (r.stateIn ? '' : 'S') + (r.emIn ? '' : 'E')).join('/') || 'ok'],
          ['提示行说清「点塔之后还要立誓」', !!tw && /誓/.test(tw.hint || ''), tw ? tw.hint : '-'],
          ['首局不显示齿印行', !!tw && tw.marksHidden === true, tw ? String(tw.marksHidden) : '-'],
          // 锁卡这一组此前零断言：CSS 在 2026-11-28 从「整卡 opacity」改成「暗罩」是因为
          // 整卡透明会让身后的地图剪影从卡面透出来，但改完没人守——改回去照样全绿。
          ['锁卡是实心板（整卡 opacity 1，变暗靠暗罩）', !!tw && (tw.lockSkin || []).length === 3 && tw.lockSkin.every((k) => k.op === 1), tw && tw.lockSkin ? tw.lockSkin.map((k) => k.op).join('/') : '-'],
          ['锁卡暗罩够厚且不吃点击', !!tw && (tw.lockSkin || []).length === 3 && tw.lockSkin.every((k) => k.pe === 'none' && k.alpha >= 0.4 && k.alpha <= 1), tw && tw.lockSkin ? tw.lockSkin.map((k) => k.alpha + '|' + k.pe).join(' ') : '-'],
          ['点锁卡只出一句提示（不进塔、四张卡都在）', !!tw && !!tw.lockClick && tw.lockClick.open && tw.lockClick.shown && /先走通|还没开/.test(tw.lockClick.warn || '') && tw.lockClick.cards === 4 && tw.towerSame === true, tw && tw.lockClick ? JSON.stringify(tw.lockClick) + ' same=' + tw.towerSame : '-'],
          // 2026-12-03 09:0x：点锁卡此前只有屏幕顶端那条红字，卡本身一动没动——触屏上手指还在卡上，
          // 回执在 20 厘米外＝「点了没反应」。这里量的是**回执挂上去没有**（`deny` 类）；
          // 动画本身在截图页读不出来（`*{animation:none!important}` 冻首帧），改由 code-test 钉关键帧与绑定。
          ['点锁卡卡自己抖一下（回执在手指底下）', !!tw && !!tw.lockClick && tw.lockClick.deny === true, tw && tw.lockClick ? `deny=${tw.lockClick.deny}` : '-'],
        ];
        okTower2 = checks.every((c) => c[1]);
        towerLine = `${checks.filter((c) => c[1]).length}/${checks.length} 项`;
        console.log((okTower2 ? '✓' : '✗') + ' 塔群选塔屏 ' + towerLine);
        if (!okTower2) {
          for (const c of checks) console.log((c[1] ? '   ✓ ' : '   ✗ ') + c[0] + ' → ' + JSON.stringify(c[2]));
          if (!tw) console.log('   探针现场: ' + (rd.raw || '（err 框是空的——页面没跑到场景断言行）').slice(0, 300));
        }
      }

      server.kill();
      console.log(shotFail === 0
        ? `\n✓ 截图全部生成（${SCENES.length} 张，见 tools/out/）`
        : `\n✗ ${shotFail} 张截图异常`);
      if (bad > shotFail) console.log(`✗ 另有 ${bad - shotFail} 项附加检查失败（不是截图）`);

      console.log('== 浏览器 UI 自检 ==');
      const ui = run(process.execPath, ['tools/ui-test.js']);
      const okUi = ui.code === 0;
      console.log((okUi ? '✓' : '✗') + ' ui-test.js' + (okUi ? '' : '\n' + ui.out));
      // 落脚残影的像素量具（2026-12-01）：它没有 DOM 断言可抓，只能真跑一帧看身后的暖色像素。
      // 单跑约 12 秒；失败时打印实测值，别让它退化成「改小了也没人知道」。
      const trail = run(process.execPath, ['tools/trail-check.js']);
      const okTrail = trail.code === 0;
      console.log((okTrail ? '✓' : '✗') + ' trail-check.js' + (okTrail ? '' : '\n' + trail.out));
      // 逐层渲染冒烟（2026-12-01）：46 层各画几帧，抓「哪一层抛错」——用户报的「棋盘变成暗格子」
      // 就是某一帧抛错退到 rescue 的样子，控制台在手机上看不到，只能靠这条闸门回溯。
      const smoke = run(process.execPath, ['tools/render-smoke.js', '--frames=3']);
      const okSmoke = smoke.code === 0;
      console.log((okSmoke ? '✓' : '✗') + ' render-smoke.js' + (okSmoke ? '' : '\n' + smoke.out));
      // 同层稳定性（2026-12-01）：用户报「在某一层待一会儿地图自己变了」。静态层指纹隔 5 秒必须一字不差，
      // 降级计数必须是 0——它是「先素后精」那两条老路径（建失败重试 / 安全帧）的守门人。
      const stable = run(process.execPath, ['tools/map-stable.js']);
      const okStable = stable.code === 0;
      console.log((okStable ? '✓' : '✗') + ' map-stable.js' + (okStable ? '' : '\n' + stable.out));
      // 立绘定尺（2026-12-01）：同一个人、一句话和四句话的对白，立绘必须一样大。
      const ptsize = run(process.execPath, ['tools/portrait-size-check.js']);
      const okPtSize = ptsize.code === 0;
      console.log((okPtSize ? '✓' : '✗') + ' portrait-size-check.js' + (okPtSize ? '' : '\n' + ptsize.out));
      const all = okFuzz && okCheck && okSim && okSkip && okRoute && okTest && okCode && okBsim && okOd && okUi && okTrail && okSmoke && okStable && okPtSize && okProbe && okAds && okGeom && okBdGeom && okTopbar && okIntro && okWxb && okNew && okWx && okSwordGate && okRnote && okLnote && okWho && okBdTip && okBself && okPace && okDaily && okVowFirst && okZeal && okFinal && okAutoPrep && okPip && okTangle && okGuard && okThreat && okShape && okStuckFrac && okTwice && okDR && okVp && okVm && okTap && okContrast && okMotion && okSfx && okRm && okErr && okSto && okTime && okTab && okTower2 && bad === 0;
      if (!all) console.log('  闸门明细:', JSON.stringify({ okCheck, okSim, okSkip, okRoute, okTest, okCode, okBsim, okOd, okUi, okTrail, okSmoke, okProbe, probeA3, okAds, adsLine, okGeom, geomLine, okBdGeom, bdGeomLine, okTopbar, topbarLine, okIntro, introLine, okWxb, wxbLine, okNew, newLine, okWx, okSwordGate, okRnote, rnoteLine, okLnote, lnoteLine, okWho, whoQ, okBdTip, bdTipLine, okBself, bselfQ, okPace, paceLine, okDaily, dailyLine, okVowFirst, vowFirstLine, okZeal, zealLine, okFinal, finalLine, okAutoPrep, autoPrepLine, okPip, pipLine, okTangle, tangleLine, okGuard, guardLine, okThreat, threatLine, okStuckFrac, stuckFracLine, okDR, drLine, okVp, vpLine, okVm, vmLine, okTap, tapLine, okContrast, contrastLine, okMotion, motionLine, okSfx, sfxLine, okRm, rmLine, okErr, errLine, okSto, stoLine, okTime, timeLine, okTab, tabLine, okTower2, towerLine, okFuzz, fzMax, bad }));
      console.log(all ? '✓ 质量闸门通过' : '✗ 质量闸门有失败项');
      process.exit(all ? 0 : 1);
    })();
    return;
  }
}
const okNoShot = okFuzz && okCheck && okSim && okTest && okCode && okBsim && okOd && okWx;
console.log(okNoShot ? "\n✓ 质量闸门通过" : "\n✗ 有失败项");
process.exit(okNoShot ? 0 : 1);
