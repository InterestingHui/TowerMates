// TowerMates · 交互与 UI（v0.4）
// 职责：输入 / 对白（立绘·跳过·回看）/ 战斗演出 / 商店 / 图鉴 / 榜单 / 设置 / 引导 / HUD
// 规则一律走 Engine，表现一律走 Renderer；本文件只做编排。
(function () {
  const D = window.GAME_DATA;
  const S = window.STORY;
  // 视图模型层（js/view.js）：榜单 / 商店的「规则与文案」都在那边，本文件只管把模型画成 DOM
  const View = window.View;
  const $ = (id) => document.getElementById(id);

  // 键盘提示的可见性（2026-12-04 自动轮）：`或按 1–4` / `也可按 1 / 2 / 3` 是给键盘用户补的暗能力，
  // 但手机没有数字键——这两句占着面板底部唯一一行，触屏读到的是做不出反应的指令。
  // 判据用输入能力而不是 UA：`(hover:hover) and (pointer:fine)` 在真触屏（手机/平板/开发者工具的手机仿真）
  // 是 false，在带鼠标的桌面是 true。取不到 matchMedia（老浏览器 / Node）时按「有键盘」写，保持旧行为。
  // 为什么不做成「按下键盘后再显示」：那行是开打前最后一次决策的说明，等玩家先按错一次才给提示没意义。
  const canKeyHint = () => {
    try {
      if (!window.matchMedia) return true;
      return window.matchMedia('(hover:hover) and (pointer:fine)').matches;
    } catch (e) { return true; }
  };

  let shopOpen = false;
  let endShown = false;
  let typing = null;
  let warnTimer = null;
  // 顶部条是单槽：连杀三只时「+12 金」「升级」「塔记住了你」会互相顶掉，玩家只看到最后一句
  // （2026-12-11 反馈审计）。320ms 内到达的第二条并进第一条，用 ` · ` 连接——不新增元素，
  // 也不抢屏。（全屏元素预算 14/14 已满，见 denyCard 那段。）
  let warnAt = 0, warnText = '';
  let battleBusy = false;
  let guideTimer = null;
  let quickStart = false; // ?play=1 直达：跳过开局教学卡，落地即可操作
  let hintPump = null;
  let hintAuto = null;
  let hintSeq = 0;
  // 角色提示悬挂时长：够读完，也像成就吐司一样自己收起。
  // 2026-11-28 07:0x：此前是写死的 7000ms，与字数无关——而 `STORY.keyHints` 各条长短差三倍，
  // `stuckDef` 95 字（13.6 字/秒）、`stuckHp` 80 字（11.4 字/秒）读到一半就被收掉，而这两条正是
  // 卡关时唯一的信息来源（「差多少攻 / 去哪儿补」「这一战掉多少血」）。改成按字数算：
  // 2400 是抬头看见它出现在屏上的反应时间，100ms/字 ≈ 8 字/秒（对白框字号大、还能点上一句回看，
  // 比提示条宽松一点）。7000 仍是地板：短句（coreReveal 32 字）不该比以前收得更早。
  const HINT_AUTO_MS = 7000;
  const HINT_AUTO_BASE = 2400, HINT_AUTO_PER_CHAR = 100;
  const hintAutoMs = (chars) => Math.max(HINT_AUTO_MS, HINT_AUTO_BASE + Math.max(0, chars | 0) * HINT_AUTO_PER_CHAR);
  let stuckInfo = null;   // 当前卡关指引 { key, vars, floor, monster }
  let stuckSayAt = 0;     // 同一卡点重复弹对白的节流
  const hintQueue = [];
  let choiceFocus = null;
  let heartFocus = null;
  let vowFocus = -1;      // 立誓页键盘高亮的下标（-1 = 还没按方向键）

  // ---------- 设置 ----------
  // 提示停留：快 / 标准 / 慢，统一乘到对白、顶栏、药丸、成就吐司的时长上
  const HINT_SCALE = { fast: 0.6, normal: 1, slow: 1.7 };
  const HINT_SPEED_NAME = { fast: '快', normal: '标准', slow: '慢' };
  // 战斗演出速度档：0.55 慢（看得清每一刀）/ 1 标准 / 1.9 快（刷层党）
  const BATTLE_SPEED = { slow: 1.55, normal: 1, fast: 0.55 };
  // 首遇规则行的阅读时间**不再用「按住面板」实现**（2026-12-14 用户：第一只怪 0 血后等好几秒）：
  // 旧做法按 120ms/字 从面板亮起算，没读够就把 0 血这一屏按着（370ms~2.6s，慢速档 ×1.55 真机≈4s），
  // 而那时输入锁着——玩家读到的不是规则，是卡住。规则行在战斗进行中就在面板上，收层后日志留一行，
  // 设置「重看提示」可回查 ⇒ 收层只留一个常规拍子，字数不再参与计时。
  const BATTLE_SPEED_NAME = { slow: '慢', normal: '标准', fast: '快' };
  // 设置写盘失败要说的话（与存档那条同一个口径：提示条 nowrap，92vw ≈ 27 汉字，《设置存不下…》够短）
  const CFG_TIPS = '设置存不下：这台设备不让写存储，刷新会回到上次的样子。';
  const Settings = (() => {
    let data = { fx: 'full', sfx: true, music: true, vib: true, fast: false, critters: true, hintSpeed: 'normal', battleSpeed: 'normal', fullRounds: false, autoPrep: true, chain: true };
    // 2026-12-01 自检（错误处理面 · 旧键坏了会把现行设置打回出厂）：原先两条键挤在同一个 try 里、
    // 且 v1（`towermates_cfg`，只用来迁移）排在 v2 前面解析——v1 一旦是坏 JSON 就抛在 `cur` 那行之前，
    // 现行 v2 明明完好也被无视，data 停在默认，紧接着下面那句初始化 `save(true)` 把**默认值写回 v2**
    // ⇒ 音效/音乐/战斗速度一次全回出厂，全程零提示（与 05:5x 修的成就档是同一族病）。
    // 现在：v2 单独解析并 priority 独占；v1 只在「没有 v2」时才惰性读；v2 坏了先备份原串、不自动落盘，
    // 等玩家下次真改设置时才覆盖（读不出来的那份仍在 `_bad` 里躺着）。
    let cfgBad = '';
    let cur = null;
    try { cur = JSON.parse(localStorage.getItem('towermates_cfg_v2') || 'null'); }
    catch (e) { cfgBad = 'json'; }
    if (!cfgBad && cur && typeof cur === 'object' && !Array.isArray(cur)) {
      data = Object.assign(data, cur);
    } else if (!cfgBad && cur) {
      cfgBad = 'shape';           // 数组 / 数字 / 字符串：能 parse 但不是对象
    }
    if (cfgBad) {
      try { localStorage.setItem('towermates_cfg_v2_bad', String(localStorage.getItem('towermates_cfg_v2'))); } catch (e) {}
    } else if (!cur) {
      // 只有从没写过 v2 的老设备才需要 v1；v1 坏了＝这台设备本来就没设置过，静默跳过即可
      let old = null;
      try { old = JSON.parse(localStorage.getItem('towermates_cfg') || 'null'); } catch (e) { old = null; }
      if (old && typeof old === 'object') data = { fx: old.reduceFx ? 'low' : 'full', sfx: !old.mute, music: !old.mute, vib: true };
    }
    let cfgFailTold = false;
    const save = (quiet) => {
      try { localStorage.setItem('towermates_cfg_v2', JSON.stringify(data)); }
      catch (e) {
        // 2026-11-24 自检（消化 11-18 面 5 的待办）：这条 catch 原来是空的——存储满了 / 无痕模式下
        // 改完设置当场生效、关掉再进就回落，全程零提示。与存档同一条口径：写不进必须留痕。
        // 只提示一次（持续弹会盖住别的反馈），日志每次留一行当履历。
        // quiet＝初始化那一次：那一刻提示层还没就绪，且首页「存不了」那行已经说过同一件事，
        // 所以不弹条、只往下走；用户真去改设置时还有下一次，一定会报。
        if (!quiet && !cfgFailTold) {
          cfgFailTold = true;
          setTimeout(() => { try { warn(CFG_TIPS, 6000); } catch (e2) {} }, 0);
        }
        if (!quiet) { try { log('⚠ ' + CFG_TIPS, 'warn'); } catch (e2) {} }
      }
      window.__tmCfg = data; // 渲染层读开关用（critters）
    };
    if (!cfgBad) save(true);   // 初始化这一次静默（提示层还没就绪，首页「存不了」那行已经说过）；坏档时不写，留着原串
    else { window.__tmCfg = data; }
    return {
      get fx() { return data.fx; },
      get sfx() { return data.sfx; },
      get music() { return data.music; },
      get vib() { return data.vib; },
      get fast() { return !!data.fast; },
      get critters() { return data.critters !== false; },
      get hintSpeed() { return HINT_SCALE[data.hintSpeed] ? data.hintSpeed : 'normal'; },
      get battleSpeed() { return BATTLE_SPEED[data.battleSpeed] ? data.battleSpeed : 'normal'; },
      get fullRounds() { return data.fullRounds === true; },
      // 战备罗盘（2026-11-28）：撞怪是否自动挑打法。默认开——买了神器的人要的就是「别再问我」；
      // 关掉＝白打。未持有神器时这个值不起作用（开关本身也不出现，见 syncAutoPrep）。
      get autoPrep() { return data.autoPrep !== false; },
      toggleAutoPrep() { data.autoPrep = data.autoPrep === false; save(); return data.autoPrep !== false; },
      // 连续寻路（2026-12-11 用户要）：点一个远处的格子，路上挡着的怪一只一只打过去。
      // 默认开——不开的时候，寻路只绕怪（pathTo），玩家想知道「这条路要打几场」得自己数。
      // 关掉＝回到旧行为（绕不过去就只打到第一只前面停），开关在设置里，随时能改。
      get chain() { return data.chain !== false; },
      toggleChain() { data.chain = data.chain === false; save(); return data.chain !== false; },
      toggleFullRounds() { data.fullRounds = !(data.fullRounds === true); save(); return data.fullRounds === true; },
      cycleBattleSpeed() {
        const order = ['slow', 'normal', 'fast'];
        data.battleSpeed = order[(order.indexOf(this.battleSpeed) + 1) % order.length];
        save();
        return data.battleSpeed;
      },
      cycleHintSpeed() {
        const order = ['normal', 'fast', 'slow'];
        data.hintSpeed = order[(order.indexOf(this.hintSpeed) + 1) % order.length];
        save();
        return data.hintSpeed;
      },
      cycleFx() { data.fx = data.fx === 'full' ? 'low' : 'full'; save(); return data.fx; },
      toggleFast() { data.fast = !data.fast; save(); return data.fast; },
      toggleSfx() { data.sfx = !data.sfx; save(); return data.sfx; },
      toggleMusic() { data.music = !data.music; save(); return data.music; },
      toggleVib() { data.vib = !data.vib; save(); return data.vib; },
      toggleCritters() { data.critters = data.critters === false; save(); return data.critters !== false; },
      // 设置档读不出来（坏 JSON / 形状不对）：首页补一行灰字用。读不出来时**不自动落盘**，
      // 原串另存 `towermates_cfg_v2_bad`，玩家下次真改设置才会覆盖（见上面的初始化段）。
      loadFail() { return cfgBad; },
    };
  })();
  const REDUCED = () => Settings.fx === 'low';
  // 「画面特效：减弱」承诺的是**整屏**特效，而 REDUCED 此前只关得住棋盘粒子（Renderer.burst/freeze）：
  // 火光呼吸 / 双雾对漂 / 星点闪 / 立绘光圈 / 灯闪 这些 CSS 循环一条都没停——设置里写了、做了半件。
  // 两条入口同一份效果：OS 的 prefers-reduced-motion（媒体查询）与游戏内开关（html.fx-low）。
  // CSS 里这两段名单由 code-test 现算比对（集合相等），改一处漏一处会红。
  const applyFxClass = () => document.documentElement.classList.toggle('fx-low', REDUCED());
  applyFxClass();
  const hintMs = (base) => Math.round(base * (HINT_SCALE[Settings.hintSpeed] || 1));
  // 一句话该挂多久：按「要读几行」分三档，不按「上次量到的字数」。
  // 2026-11-24 之前只有顶部提示条守这条，楼层卡的层名氛围句写死 2100ms——
  // 那是 19~36 字的一句话，2.1 秒只读得下十一二个，三分之二的句子没人读完就淡掉了。
  // 2026-11-28 06:5x：档位原本只有两档，分界 26 字——那是**单行**时代量的（430 屏一行约 26 字）。
  // 00:5x 把提示条放开到三行之后，瓶颈屏变成 320（92vw − padding = 262px，12px 字号一行 21 字）：
  // 一行 21 / 两行 42 / 三行 63。而最长那句「存档读不出来…只能从新的一局开始」是 49 字，
  // 在 320 屏要占满三行，却仍只拿 4.8 秒＝10 字/秒——读不完的恰恰是「下一步怎么办」那半句。
  // 所以第三档线取 **42（320 屏两行）**：超两行的句子必然要读第三行，必须多给时间。
  // 26 这个线留着不动（≤26 的短句占多数，改了会把一批短回执也拖长）。
  // 楼层卡的 tip 是 19–36 字，全在一二档里，读数与改动前逐条相同（别拿它当回归差异看）。
  const READ_SHORT = 3200, READ_MID = 4800, READ_LONG = 6600;
  const READ_MID_CHARS = 26, READ_LONG_CHARS = 42;
  const readMs = (text) => {
    const n = [...(text || '')].length;
    // 2026-12-08：经典导入后最长 tip 到 99 字——LONG 档封顶 6600 只够读 55 字，
    // 超长的按 120ms/字线性放宽（8 字/秒的阅读基准，量具按这个数验收）。
    if (n > READ_LONG_CHARS) return hintMs(Math.max(READ_LONG, n * 120));
    return hintMs(n > READ_MID_CHARS ? READ_MID : READ_SHORT);
  };
  // 走路节奏：两套基准按入口的操作方式定（点击连走 105 / 键盘连按 95），
  // 开「快速模式」时一起收——不然打架压到 1.1s、走路还是老速度，刷层的手感全断在移动上。
  // 走路不肯跟演出一样砍到 ×0.42（44ms/格会糊成一片），收到 ×0.65 为止。
  const WALK_FAST = 0.65;
  const walkMs = (base) => Math.round(base * (Settings.fast ? WALK_FAST : 1));

  // ---------- 引导：关键提示改由角色对白播放 ----------
  const Tips = (() => {
    // v2：提示换成角色台词后重新发一遍，老玩家也能读到加粗过的重点
    const KEY = 'towermates_tips_v2';
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(seen)); } catch (e) {} };
    return {
      show(key, vars) {
        if (seen[key]) return;
        // 「重点教学」走棋盘标注（高亮格子 + 虚线 + 说明卡，点击才收）；
        // 其余仍是角色台词。标注内容在 S.coach[key]，缺稿时回退台词。
        if (S.coach && S.coach[key] && typeof S.coach[key].spot === 'function') {
          seen[key] = 1;
          save();
          Coach.show(key, S.coach[key]);
          return;
        }
        const raw = (S.hints && S.hints[key]) ||
          (S.tips && S.tips[key] ? [['精灵', S.tips[key], 'calm']] : null);
        if (!raw) return;
        // 占位替换与 banner 同一条规则（`{where}` / `{compass}` / `{stall}`）：一句话只说一份，
        // 层号与来路由调用处现算，别在文案里抄第二份（2026-12-03 07:2x）。
        const fill = (t) => (vars ? t.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m)) : t);
        const lines = raw.map((ln) => (Array.isArray(ln) ? ln.map((c, i) => (i === 1 ? fill(c) : c)) : fill(ln)));
        seen[key] = 1;
        save();
        say(lines);
      },
      // 战斗中不能弹全屏对白：改用底部常驻提示条，读完 6.5s 或下一条顶替
      // 支持自定义文案（opts.text）与变量替换（vars）：Boss 名号横幅不走提示库
      banner(key, vars, opts) {
        let text = null;
        if (opts && opts.text) {
          text = String(opts.text);
        } else {
          const lines = (S.hints && S.hints[key]) ||
            (S.tips && S.tips[key] ? [['精灵', S.tips[key], 'calm']] : null);
          if (!lines) return;
          text = Array.isArray(lines[0]) ? lines[0][1] : lines[0];
        }
        if (vars) text = text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
        const g = $('guide');
        renderRich($('guideText'), text);
        g.classList.add('show');
        clearTimeout(guideTimer);
        guideTimer = setTimeout(() => g.classList.remove('show'), hintMs(6500));
      },
      mark(key) { if (seen[key]) return false; seen[key] = 1; save(); return true; },
      seen(key) { return !!seen[key]; },
      // walk 教学走 banner 不走对白，但同样只出一次（与 seen 库同源）
      showWalkBanner() { if (seen.walk) return false; seen.walk = 1; save(); this.banner('walk'); return true; },
      reset() { seen = {}; try { localStorage.removeItem(KEY); } catch (e) {} },
    };
  })();

  // ---------- 音效 ----------
  // 塔的记忆：跨局保存的「余烬」，用来解锁誓约 / 点亮层灯，都只影响外观与收藏，不卖战力
  // memory 记跨局履历（结局数/誓约通关/回响满章/塔心取舍/近几局余烬/首通/层灯）
  const LAMP_COST = 20;   // 点亮一盏灯要花的余烬
  const LAMP_MAX = 13;    // 一层一盏，纯收藏，全解锁后的余烬出口
  const Meta = (() => {
    const KEY = 'towermates_meta';
    const blank = () => ({ runs: 0, endings: {}, vowWins: {}, fullChapters: 0, heartTaken: 0, heartLeft: 0, deepest: 0, fastest: 0, bestSeal: '', emberRuns: [], firstVowWin: {}, lamps: 0, seenRelics: [], seenRings: [], marginCounts: {}, marginBest: '', metChars: [], floorBase: 1, scaleBase: View.FLOOR_SCALE });
    let data = { ember: 0, unlocked: [], resets: 0, memory: blank() };
    try { data = Object.assign(data, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
    if (!data.memory) data.memory = blank();
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {} };
    const mem = data.memory;
    // 老档补默认值，不作废
    mem.emberRuns = Array.isArray(mem.emberRuns) ? mem.emberRuns : [];
    mem.firstVowWin = mem.firstVowWin || {};
    mem.endings = mem.endings || {};
    mem.vowWins = mem.vowWins || {};
    mem.lamps = mem.lamps || 0;
    // 折戟账：死亡次数与上一次倒下的层（老档补 0，不作废）
    mem.falls = mem.falls || 0;
    mem.lastFallFloor = mem.lastFallFloor || 0;
    // 层数口径迁移（2026-11-16）：deepest / lastFallFloor 统一成 1 基（玩家嘴里那个数）。
    // 旧档里败局写 0 基、胜局写 1 基，规则与幂等在 View.migrateFloors（Node 可测）。
    // 2026-11-29 04:0x 同一个入口再补「22 总进度号」那一跳（榜与挑战码早已迁，履历漏了）。
    View.migrateFloors(mem);
    // 收藏图鉴：见过的遗物/锁环跨局累计（老档补空数组，不作废）
    mem.seenRelics = Array.isArray(mem.seenRelics) ? mem.seenRelics : [];
    mem.seenRings = Array.isArray(mem.seenRings) ? mem.seenRings : [];
    // 锁环使用统计：{ id: { picks, wins } }——图鉴卡片上显示「选过 N 次 · 通关 M 次」
    mem.ringStats = (mem.ringStats && typeof mem.ringStats === 'object') ? mem.ringStats : {};
    // 决战余裕跨局统计（老档补空，不作废）
    mem.marginCounts = (mem.marginCounts && typeof mem.marginCounts === 'object') ? mem.marginCounts : {};
    mem.marginBest = mem.marginBest || '';
    // 人物图鉴：遇见过谁（跨局累计；老档至少算认识长明——他是叙述者）
    mem.metChars = Array.isArray(mem.metChars) ? mem.metChars : [];
    // 2026-11-28 改名：老档的 metChars 存的是旧名（烛 / 秤 / 炎魔 / 墨妖 / 钟妖 / 碑魔），
    // 直接比真名会让图鉴进度凭空清零——读档时就地迁移，并去重。
    // 2026-12-01：三只守门的轮原名「锈齿/灰齿/钟齿」（锁上的齿那套说法退役），老档同样要迁。
    const CHAR_ALIAS = { 烛: '精灵', 长明: '精灵', 守灯人: '精灵', 老者: '精灵', 秤: '掌柜', 秦权: '掌柜', 炎魔: '守炉的', 裴炬: '守炉的', 墨妖: '抄名的', 沈砚: '抄名的', 钟妖: '看钟的', 顾铎: '看钟的', 碑魔: '刻碑的', 宋铭: '刻碑的', 锈门: '锈齿', 灰门: '灰齿', 钟门: '钟齿', 锈轮: '锈齿', 灰轮: '灰齿', 钟轮: '钟齿' };
    mem.metChars = mem.metChars.map((n) => CHAR_ALIAS[n] || n).filter((n, i, a) => a.indexOf(n) === i);
    if (!mem.metChars.length) mem.metChars.push('精灵');
    // 塔群：曾经踩过塔门的塔（跨局）。新局先选塔时按它判「哪些塔的门认你」——
    // 平时只增不减，清档才整份归零；**重置游戏会把它收回到「本局真正走通的塔」**（见 retainTowersEver）。
    // 老档补空数组，首次开新局仍是从锈塔走起。
    mem.towersEver = Array.isArray(mem.towersEver) ? mem.towersEver : [];
    return {
      get ember() { return data.ember || 0; },
      get resets() { return data.resets || 0; },
      get memory() { return mem; },
      get lamps() { return mem.lamps || 0; },
      get emberRuns() { return mem.emberRuns; },
      // 记一笔收藏：拿到过就永久留档（跨局，不与本局输赢绑定）
      seenRelic(id) {
        if (!id || mem.seenRelics.indexOf(id) >= 0) return false;
        mem.seenRelics.push(id); save(); return true;
      },
      seenRing(id) {
        if (!id || mem.seenRings.indexOf(id) >= 0) return false;
        mem.seenRings.push(id); save(); return true;
      },
      // 人物相遇：只增不减，图鉴里点亮条目
      metChar(who) {
        if (!who || mem.metChars.indexOf(who) >= 0) return false;
        mem.metChars.push(who); save(); return true;
      },
      hasMet(who) { return mem.metChars.indexOf(who) >= 0; },
      get metChars() { return mem.metChars; },
      // 塔群：某座塔被走通过（跨局只记一次）。重开一局时它决定塔群里哪几座亮着。
      get towersEver() { return mem.towersEver; },
      markTowerEver(id) {
        if (!id || mem.towersEver.indexOf(id) >= 0) return false;
        mem.towersEver.push(id); save(); return true;
      },
      // 重置＝从头开始（2026-12-01 用户报障）：这份跨局记录留整份，重置后的选塔页就会把
      // 上一局去过的后几座塔照样点亮、还写着「已通关」——玩家看到的是「重置了却没重置」。
      // 所以重置时按「本局真正走通的塔」整份重写：比本局进度更靠后的塔回到未解锁（置灰）。
      retainTowersEver(ids) {
        const next = [];
        (ids || []).forEach((id) => { if (id && next.indexOf(id) < 0) next.push(id); });
        const same = next.length === mem.towersEver.length
          && next.every((id) => mem.towersEver.indexOf(id) >= 0);
        if (same) return false;
        mem.towersEver = next;
        save();
        return true;
      },
      // 锁环被选中 / 带它通关各记一笔（统计只增不减，清档时才归零）
      ringPicked(id) {
        if (!id) return;
        const st = mem.ringStats[id] || (mem.ringStats[id] = { picks: 0, wins: 0 });
        st.picks += 1; save();
      },
      ringWin(ids) {
        if (!Array.isArray(ids) || !ids.length) return;
        ids.forEach((id) => {
          const st = mem.ringStats[id] || (mem.ringStats[id] = { picks: 0, wins: 0 });
          st.wins += 1;
        });
        save();
      },
      ringStat(id) { return mem.ringStats[id] || null; },
      saveMemory() { save(); },
      // 近 3 局平均，没记录时用常规通关的保守值 18
      avgEmber() {
        if (!mem.emberRuns.length) return 18;
        return Math.max(1, Math.round(mem.emberRuns.reduce((a, b) => a + b, 0) / mem.emberRuns.length));
      },
      hasFirstWin(id) { return !!mem.firstVowWin[id]; },
      claimFirstWin(id) {
        if (mem.firstVowWin[id]) return false;
        mem.firstVowWin[id] = true;
        save();
        return true;
      },
      // 誓约赏金（2026-12-11 誓约循环）：「每座塔 × 每条誓」首次走通各发一次。
      // 目的：灰塔卡住时，玩家有第二条正解——回锈塔立更重的誓（利刃/重压），
      // 拿那笔更高的赏金，回来把防/攻补上。难度不再只靠「死了再来」一条腿。
      // 键形如 'rust:dmg10'；全通关约（主塔结局）仍走 firstVowWin / reward 那条老账。
      towerVowBounty(towerId, vowId) {
        const key = towerId + ':' + vowId;
        const tab = mem.towerVowWin = mem.towerVowWin || {};
        if (tab[key]) return false;
        tab[key] = true;
        save();
        return true;
      },
      hasTowerVowBounty(towerId, vowId) {
        const tab = mem.towerVowWin || {};
        return !!tab[towerId + ':' + vowId];
      },
      // 已领明细（塔群面板那行「赏金已领 N ✦」）：键就是 'towerId:vowId'，拆开回给界面。
      // 与 towerVowBounty / hasTowerVowBounty 同读一个 mem.towerVowWin，不另存一份。
      towerVowBountyList() {
        const tab = mem.towerVowWin || {};
        const out = [];
        Object.keys(tab).forEach((k) => {
          if (!tab[k]) return;
          const i = k.indexOf(':');
          if (i <= 0) return;
          out.push({ tower: k.slice(0, i), vow: k.slice(i + 1) });
        });
        return out;
      },
      lightLamp(cost) {
        if (mem.lamps >= LAMP_MAX) return 'full';
        if ((data.ember || 0) < cost) return 'poor';
        data.ember -= cost;
        mem.lamps += 1;
        save();
        return 'ok';
      },
      has(id) { return (data.unlocked || []).indexOf(id) >= 0; },
      // 落款：挑战码（v6）里带的那 8 个字，朋友贴进来才知道「超过的是谁」。
      // 存跨局（不清档就一直在），换名即刻生效——码是开榜/结算时现编的，不缓存。
      get name() { return typeof data.name === 'string' ? data.name : ''; },
      setName(n) { data.name = String(n == null ? '' : n); save(); },
      add(n) { data.ember = Math.max(0, (data.ember || 0) + n); save(); },
      incReset() { data.resets = (data.resets || 0) + 1; save(); return data.resets; },
      // 结算一次跨局履历：记走了多远、用了多久、刻下哪枚塔印、这局拿了多少余烬
      recordRun(rec) {
        mem.runs = (mem.runs || 0) + 1;
        mem.endings[rec.ending] = (mem.endings[rec.ending] || 0) + 1;
        if (rec.won) mem.vowWins[rec.vow] = (mem.vowWins[rec.vow] || 0) + 1;
        // 上局誓约：立誓卡标「上局」角标——重开的人一眼认出自己那条，不用每局重新认卡
        if (rec.vow) mem.lastVow = rec.vow;
        // 折戟账：死亡局计一次数 + 记下倒在哪层（收藏感——「折戟 ×N」是履历的一部分）
        // floor 一律收**总进度号**（1..22，调用方已换算）：败局曾传塔内层号、胜局传进度号，
        // 同一份账里混两种刻度 ⇒ 「最远第 N 层」比不出来（锈塔第 2 层与主塔第 2 层都是 2）。
        // 与榜单/挑战码同刻度，是因为「最远走到哪」只有一种答案。
        if (rec.seal === 'fall') {
          mem.falls = (mem.falls || 0) + 1;
          mem.lastFallFloor = rec.floor != null ? rec.floor : mem.lastFallFloor || 0;
        }
        mem.fullChapters = Math.max(mem.fullChapters || 0, Math.min(4, rec.fullChapters || 0));
        if (rec.heart === 'taken') mem.heartTaken = (mem.heartTaken || 0) + 1;
        if (rec.heart === 'left') mem.heartLeft = (mem.heartLeft || 0) + 1;
        mem.deepest = Math.max(mem.deepest || 0, rec.floor || 0);
        if (rec.time > 0) mem.fastest = mem.fastest ? Math.min(mem.fastest, rec.time) : rec.time;
        const rank = ['', 'fall', 'rough', 'name', 'ward', 'clear'];
        if (rank.indexOf(rec.seal) > rank.indexOf(mem.bestSeal || '')) mem.bestSeal = rec.seal;
        if (typeof rec.ember === 'number') {
          mem.emberRuns.push(rec.ember);
          if (mem.emberRuns.length > 3) mem.emberRuns.shift();
        }
        // 决战余裕：只在通关局记（败局没有 finalHp），按 S/A/B/C 累计，跨局看「打得最干净的一档」
        if (rec.won && /^[SABC]$/.test(rec.margin || '')) {
          const g = rec.margin;
          mem.marginCounts[g] = (mem.marginCounts[g] || 0) + 1;
          const rank = ['', 'C', 'B', 'A', 'S'];
          if (rank.indexOf(g) > rank.indexOf(mem.marginBest || '')) mem.marginBest = g;
        }
        save();
      },
      buy(id, cost) {
        if (this.has(id)) return 'owned';
        if ((data.ember || 0) < cost) return 'poor';
        data.ember -= cost;
        data.unlocked = (data.unlocked || []).concat(id);
        save();
        return 'ok';
      },
    };
  })();

  // ---------- 本地漏斗缓冲 ----------
  // 没有后端：先把关键节点写进 localStorage（上限 200 条），接微信分析/SDK 时整批转发。
  // 只记事件名与局数/结局/层数这类粗粒度字段，不记任何可识别信息。
  const LOAD_AT = Date.now();   // 页面打开时刻：用来算「加载→开局」这段新手摩擦
  const Funnel = (() => {
    const KEY = 'towermates_funnel';
    let list = [];
    try { list = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) {}
    if (!Array.isArray(list)) list = [];
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {} };
    return {
      push(ev, extra) {
        list.push(Object.assign({ at: Date.now(), ev }, extra || {}));
        if (list.length > 200) list = list.slice(-200);
        save();
      },
      all() { return list.slice(); },
      clear() { list = []; save(); },
    };
  })();

  // ---------- 未捕获异常兜底 ----------
  // 2026-11-15 实测：定时器 / 事件回调 / Promise 三处抛错，漏斗里一条都不留（玩家侧完全静默），
  // 玩家看到的是「点了没反应」，接 SDK 后也查不出真机崩在哪。这里补一条最薄的沉底通道。
  // 口径：只记 message + 文件名:行 + 当时层数，不记玩家输入、不记完整堆栈（隐私 + 体积）；
  // 每会话 ≤20 条、同一处 10 秒内只记一次；只提示一次，且走提示条不走全屏对白（不接管输入）。
  // 文案按「430 宽下不被省略号吃掉」写：提示条是 nowrap 单行，92vw ≈ 27 个汉字就到头。
  // 初版那句「…刷新一下就能接着走（每层都存着）」实测被截成「…接着走…」，自救方法正好落在省略号后。
  const ERR_TIPS = '出了点岔子，已记下。卡住就刷新，进度还在。';
  const ErrorSink = (() => {
    const MAX_SESSION = 20;
    const DEDUP_MS = 10000;
    const seen = Object.create(null);
    let count = 0;
    let toldUser = false;
    function where(src, line, col) {
      const f = String(src || '').split('/').pop() || '';
      if (!f) return '';
      return f + ':' + (line || 0) + (col ? ':' + col : '');
    }
    function note(kind, msg, src, line, col) {
      try {
        const text = String(msg == null ? 'unknown' : msg).slice(0, 160);
        const at = where(src, line, col);
        const key = kind + '|' + text + '|' + at;
        const now = Date.now();
        if (seen[key] && now - seen[key] < DEDUP_MS) return;
        seen[key] = now;
        if (count >= MAX_SESSION) return;
        count++;
        const rec = { kind, msg: text, src: at };
        try {
          const st = Engine.state();
          rec.floor = st ? D.progressNo(st.floor) : 0;
          rec.run = (Meta.memory.runs || 0) + (st ? 1 : 0);
        } catch (e) { rec.floor = 0; rec.run = 0; }
        Funnel.push('err', rec);
        if (!toldUser) {
          toldUser = true;
          // 推到下一拍：异常可能正发生在点击回调里，立刻弹提示会把这一次交互吃掉
          setTimeout(() => { try { warn(ERR_TIPS, 6000); } catch (e) {} }, 0);
        }
      } catch (e) {}
    }
    if (typeof window !== 'undefined') {
      // 第三个参数必须是 true：资源加载失败（img/script）**不冒泡**，只有捕获阶段接得到。
      // 少了它会静默失效——实测 E3 直接 0 条。
      window.addEventListener('error', (e) => {
        const t = e && e.target;
        // 资源加载失败（img / script）没有 message：单独一种，别混成「脚本崩了」
        if (t && t !== window && t.tagName && /^(IMG|SCRIPT)$/.test(t.tagName)) {
          note('res', t.tagName.toLowerCase() + ' ' + (t.src || t.currentSrc || ''), '', 0, 0);
          return;
        }
        note('error', e && e.message, e && e.filename, e && e.lineno, e && e.colno);
      }, true);
      window.addEventListener('unhandledrejection', (e) => {
        const r = e && e.reason;
        note('reject', r && (r.message || r), '', 0, 0);
      });
    }
    return { note, count: () => count };
  })();

  // ---------- 存储：写失败 / 整块不可用，都要在玩家察觉之前说出来 ----------
  // 2026-11-15 实测：存储被占满、设备禁用存储、无痕模式下，引擎原先 `catch (e) {}` 整条吞掉写失败——
  // 玩家照常玩，刷新后进度凭空退回上一次成功保存的地方，全程零提示（连错误通道都进不去，
  // 因为根本没抛到 window）。引擎现在只负责置标志并回调一次，玩家看得见的部分在这里。
  // 文案口径：提示条是 nowrap 单行（92vw ≈ 27 汉字到头），必须把「刷新会退回」这半句留在前面。
  const STORAGE_TIPS = '进度存不下：浏览器不让写存储，刷新会退回上次保存处。';
  Engine.setStorageFailHook((name, first) => {
    // 提示条一次会话只弹一次（持续弹会盖住操作反馈）；日志每 60 秒最多留一行、会随游玩滚走，
    // 既不刷屏也不至于让「这局没存下」彻底看不见。
    if (first) {
      try { Funnel.push('err', { kind: 'storage', msg: String(name || 'save failed') }); } catch (e) {}
      try { warn(STORAGE_TIPS, 8000); } catch (e) {}
    }
    try { log('⚠ ' + STORAGE_TIPS, 'warn'); } catch (e) {}
  });
  // 整块不可用（连读都读不到）时首页先说一句：别让人打半小时才发现这局根本没存下。
  // 只写一个 1 字节的探针键、写完立刻删，不留痕也不占配额。
  let STORAGE_OK = true;
  try {
    localStorage.setItem('towermates_probe', '1');
    localStorage.removeItem('towermates_probe');
  } catch (e) { STORAGE_OK = false; }
  // ?nostore=1（只认本地预览，见 js/devgate.js）强制走「整块不可用」分支：
  // 线上设备真禁用存储时才会出现这一行，没有这个入口就永远没法目视核对 / 断言它长什么样。
  if (window.DevGate && DevGate.allow('nostore')) STORAGE_OK = false;

  // 退出节点：区分「玩过但走了」与「没开始就关」。页面隐藏/卸载各记一次，30 秒内去重。
  let lastHideAt = 0;
  function logPageHide() {
    const now = Date.now();
    if (now - lastHideAt < 30000) return;
    lastHideAt = now;
    const st = Engine.state();
    Funnel.push('page_hide', {
      floor: st ? D.progressNo(st.floor) : 0,
      run: (Meta.memory.runs || 0) + (st ? 1 : 0),
      playing: st && !st.over && !st.won ? 1 : 0,
    });
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.hidden) logPageHide(); });
  }
  window.addEventListener('pagehide', logPageHide);

  // 逐层到达：每局每层只记一次（层阶之钥来回跳、重来本层都不刷数）。
  // 单看 run_end 只知道「死在第几层」，看不出中间在哪一层开始掉队——漏斗的形状要靠这个才画得出。
  // 写在 Engine.beginFloor() 之前：那一步会把 flags 快照给「重来本层」，先落盘才能让重来不重复计数。
  function logFloorReach(s) {
    if (!s) return;
    const reached = (s.flags.fr = s.flags.fr || []);
    // 进度号（1..22）不是塔内层号：三座矮塔各只有 3 层，用 `s.floor + 1` 时
    // 「锈塔第 2 层」与「主塔第 2 层」都会算成 2 —— 同一局里上楼两次只记一次到达。
    const f = D.progressNo(s.floor);
    if (reached.indexOf(f) >= 0) return;
    reached.push(f);
    Funnel.push('floor_reach', { n: (Meta.memory.runs || 0) + 1, f, vow: Engine.vow() });
  }

  // 打法使用：b 格挡 / g 架盾 / t 缠斗 / n 直接打 / f 只有格挡才能活时的自动挡。
  // 战斗厚度的三个按钮到底有没有人按——这是接分析 SDK 前唯一能先攒下来的证据。
  function logBattlePick(s, pick) {
    if (!s) return;
    const d = (s.flags.dec = s.flags.dec || {});
    d[pick] = (d[pick] || 0) + 1;
  }
  function decSummary(s) {
    const d = (s && s.flags && s.flags.dec) || {};
    return 'b' + (d.b || 0) + ' g' + (d.g || 0) + ' t' + (d.t || 0) + ' n' + (d.n || 0) + ' f' + (d.f || 0);
  }

  const Sound = (() => {
    let actx = null;
    let music = null;
    let bus = null;
    let ducked = false;
    function ctxOnly() {
      if (!actx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        actx = new AC();
      }
      if (actx.state === 'suspended') { try { actx.resume(); } catch (e) {} }
      return actx;
    }
    // 音效与音乐各有开关，任何一边开着都需要一个 AudioContext
    function ensure() {
      if (!Settings.sfx && !Settings.music) return null;
      return ctxOnly();
    }
    // 首次手势预热音频（见导出处的来由）：建上下文 + 播一个 1 帧的静音 buffer。
    // 只做一次；开关全关时不做（不该为不用的东西建上下文）。
    let primed = false;
    function prime() {
      if (primed) return false;
      if (!Settings.sfx && !Settings.music) return false;
      primed = true;
      try {
        const c = ctxOnly();
        if (!c) return false;
        const buf = c.createBuffer(1, 1, c.sampleRate || 44100);
        const src = c.createBufferSource();
        src.buffer = buf;
        src.connect(c.destination);
        src.start(0);
        return true;
      } catch (e) { return false; }
    }
    // tanh 软限幅曲线：±1 之内近似线性，超过就压平。音乐与音效两条总线共用同一套，
    // 免得两边「削波」的判定各不相同。
    function softCurve(k) {
      const n = 1024;
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * k) / Math.tanh(k);
      }
      return curve;
    }
    // 音效总线：一个增益 + tanh 软限幅。
    // 2026-12-04 加：曲子从 −34dBFS 抬到 −13dBFS 峰值之后，音效也得跟着抬（见 FX_GAIN），
    // 而抬上来之后「win 的四个音同时响」这类组合会超过 1.0 —— 直接进 destination 就是爆音。
    // tanh 在 ±1 内近似线性，超过就被压平，听感上是「响了一下」而不是「破了」。
    let fx = null;
    function fxOf(c) {
      if (fx && fx.c === c) return fx.node;
      const g = c.createGain();
      g.gain.value = 1;
      const ws = typeof c.createWaveShaper === 'function' ? c.createWaveShaper() : null;
      if (ws) {
        ws.curve = softCurve(1.6);
        ws.oversample = '2x';
        g.connect(ws).connect(c.destination);
      } else {
        g.connect(c.destination);
      }
      fx = { c, node: g };
      return g;
    }
    // 音效电平（2026-12-04）：曲子从 −34dBFS 抬到 −13dBFS 峰值之后，原来那套
    // 0.014–0.055 的音效会整个沉进背景里——打击、拾取、升级的瞬态全被淹没。
    // 这里统一乘一个系数，而不是逐个改 19 条预置：口径只有一处，好调也好回。
    // 3.5 的取法：单条瞬时峰值比曲子的 RMS 高 12dB 左右，足够穿透；
    // 最响的组合（win 的四连音）靠上面的 tanh 总线兜住，不会削波。
    const FX_GAIN = 3.5;
    function beep(freq, dur, type, gain, slide, delay) {
      if (!Settings.sfx) return;
      const c = ensure();
      if (!c) return;
      const t0 = c.currentTime + (delay || 0);
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime((gain || 0.035) * FX_GAIN, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(fxOf(c));
      o.start(t0);
      o.stop(t0 + dur + 0.03);
    }
    // ---------- 环境音乐：一首四声部小曲 ----------
    // 2026-12-04 重写（玩家连报两轮「刚开局的 BGM 是白噪音，这体验很差」）。
    // 11-29 那版把和声从次低频搬到了 130–660Hz，频段确实对了，但病根不在频段：
    //   ①电平只有 0.0072×0.6 ≈ −34dBFS，对白时再 duck 到 0.3 就是 −46dBFS。
    //     手机小喇叭在这个电平下，玩家听到的主要是它自己的本底嘶声——信号被底噪盖住，
    //     换什么频率都是「沙」。这是「白噪」的第一半。
    //   ②整段只有持续四秒以上的和弦长音，一个音头都没有。没有音头就没有节奏，
    //     耳朵分不出「音乐」和「噪声」。这是第二半。
    // 这一版换成四声部：低音拨弦（给心跳）＋ 琶音（给律动）＋ 和声垫（给底色）
    // ＋ 稀疏旋律（给记忆点）。曲子在 js/score.js 里，播放只在这里，Node 端的
    // tools/tune-sim.js 用同一份乐谱离线渲染成 wav 试听与量测（RMS −24.6dBFS、
    // 频谱平坦度 0.04），不必在两处各写一遍曲子。
    // 对白时的音乐电平。旧版压到 0.3（≈ −10dB）——配上当年 −34dBFS 的垫音就是 −44dBFS，
    // 玩家听到的只剩小喇叭的本底嘶声。现在曲子本身够响，压到 0.45 就够让位了，
    // 也不至于让对白期间又退回「一片沙」。
    const DUCK = 0.45;
    function busOf(c) {
      if (!c) return null;
      if (bus && bus.c === c) return bus;
      const master = c.createGain();
      master.gain.value = ducked ? DUCK : 1;
      const ws = typeof c.createWaveShaper === 'function' ? c.createWaveShaper() : null;
      let tail = master;
      if (ws) {
        // 音乐也过一道软限幅：一层里同时响着 12 根以上的振荡器，峰值叠加偶尔会顶到 0.9 以上。
        // 曲线和音效总线同一条（k=1.2 比音效的 1.6 更线性，曲子动态不该被压扁）。
        ws.curve = softCurve(1.2);
        ws.oversample = '2x';
        master.connect(ws);
        tail = ws;
      }
      const lp = typeof c.createBiquadFilter === 'function' ? c.createBiquadFilter() : null;
      if (lp) {
        lp.type = 'lowpass';
        lp.frequency.value = 2400;
        lp.Q.value = 0.3;
        tail.connect(lp).connect(c.destination);
      } else {
        tail.connect(c.destination);
      }
      bus = { c, master };
      return bus;
    }
    // 对白时把整条音乐压下去：人说话的段落不需要音乐抢注意力，
    // 也让「对话时背景很吵」不用靠玩家手动关音乐来躲。
    function duck(on) {
      ducked = !!on;
      if (!bus) return;
      try {
        const t = bus.c.currentTime;
        bus.master.gain.cancelScheduledValues(t);
        bus.master.gain.setTargetAtTime(ducked ? DUCK : 1, t, 0.6);
      } catch (e) {}
    }

    const TOWER_ROOT = { rust: 146.83, ash: 196.0, bell: 220.0, main: 174.61 };
    // 每座塔一个根音（都在 130–220Hz），越深越沉；最多降两个全音——再降就掉进次低频，
    // 那正是这一版要摆脱的东西。返回 0 表示「这一层不放和声」（开场/结算等非楼层状态）。
    function keyFor(floor) {
      if (typeof floor !== 'number' || floor < 0) return 0;
      const t = D.towerOf(floor);
      if (!t) return 0;
      const n = D.floorNo(floor);
      const base = TOWER_ROOT[t.id] || 174.61;
      const len = (t.floors && t.floors.length) || 5;
      const drop = Math.min(2, Math.floor((n - 1) * 3 / len));
      return base * Math.pow(2, -drop * 2 / 12);
    }
    // Boss 层：一根低音柱 + 两声一组的心跳，而不是一根持续的嗡。
    // 威胁感来自「有节奏地逼近」，不是来自「音量很大」。和曲子叠着放，更紧。
    function startMusic() {
      stopMusic();
      if (!Settings.music) return;
      const c = ensure();
      const b = busOf(c);
      if (!c || !b) return;
      let key = 146.83;
      try { const st = Engine.state(); if (st) key = keyFor(st.floor) || key; } catch (e) {}
      const root = Math.max(82, key * 0.5);
      const t0 = c.currentTime;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.022, t0 + 3);
      g.connect(b.master);
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(root, t0);
      o.connect(g);
      o.start(t0);
      music = { root, g, oscs: [o], timer: null };
      const beat = () => {
        if (!music) return;
        const cc = actx;
        const bb = busOf(cc);
        if (!cc || !bb) return;
        [0, 0.24].forEach((d, i) => {
          const tt = cc.currentTime + d;
          const bo = cc.createOscillator();
          const bg = cc.createGain();
          bo.type = 'sine';
          bo.frequency.setValueAtTime(root * 2.2, tt);
          bo.frequency.exponentialRampToValueAtTime(root * 0.9, tt + 0.16);
          bg.gain.setValueAtTime(0.0001, tt);
          bg.gain.exponentialRampToValueAtTime(i ? 0.028 : 0.05, tt + 0.012);
          bg.gain.exponentialRampToValueAtTime(0.0001, tt + 0.34);
          bo.connect(bg).connect(bb.master);
          bo.start(tt);
          bo.stop(tt + 0.38);
        });
        music.timer = setTimeout(beat, 2600);
      };
      music.timer = setTimeout(beat, 1400);
    }
    function stopMusic() {
      if (!music) return;
      clearTimeout(music.timer);
      const cur = music;
      music = null;
      try {
        const t = actx ? actx.currentTime : 0;
        cur.g.gain.cancelScheduledValues(t);
        cur.g.gain.setTargetAtTime(0.0001, t, 0.7);
      } catch (e) {}
      setTimeout(() => cur.oscs.forEach((o) => { try { o.stop(); } catch (e) {} }), 2600);
    }

    // ---------- 曲子的声部 ----------
    // 每个音色都是「绝对时间 + 一次性建节点」，不共享状态，停止时只淡出整条总线
    // （cur.out），不必追踪每一个振荡器。
    // 音色与电平的口径和 tools/tune-sim.js 的 MIX 一致，改一边要同步另一边。
    const VOL = { bass: 0.176, arp: 0.122, mel: 0.096, pad: 0.051 };

    // 低音：三角波，8ms 起音、按音符时值指数收尾。比正弦有实体感，比锯齿干净。
    function bassAt(c, out, freq, at, dur, vel) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(VOL.bass * vel, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.08, dur));
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + dur + 0.06);
    }
    // 琶音：三角波 + 一个八度泛音（0.15）。泛音是整数倍 ⇒ 不产生拍频，
    // 只是让单薄的三音厚一点、能透过小喇叭。
    function pluckAt(c, out, freq, at, dur, vel) {
      [[1, 1], [2, 0.15]].forEach(([mul, amp]) => {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq * mul, at);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(VOL.arp * vel * amp, at + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.06, dur * 0.65 / mul));
        o.connect(g).connect(out);
        o.start(at);
        o.stop(at + dur + 0.06);
      });
    }
    // 旋律：基音 + 2.76 倍的非整数泛音（钟的第二分音），快起音、长衰减。
    // 旧版扩的是 f*2——正好八度，听起来像电子琴按了一下；2.76 才有「敲在金属上」的实体感。
    function bellAt(c, out, freq, at, dur, vel) {
      [[1, 1, 0.006, 1], [2.76, 0.2, 0.004, 0.5]].forEach(([mul, amp, atk, tail]) => {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq * mul, at);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(VOL.mel * vel * amp, at + atk);
        g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(atk + 0.05, dur * tail));
        o.connect(g).connect(out);
        o.start(at);
        o.stop(at + dur + 0.06);
      });
    }
    // 和声垫：三个音的 sine + 八度泛音（0.16），0.9 秒慢起音，整小节铺底。
    // 它现在只做底色——旋律的活交给琶音和 mel，所以音量压得比它们低一档。
    function padAt(c, out, key, semis, at, dur) {
      semis.forEach((semi) => {
        [[1, 1], [2, 0.16]].forEach(([mul, amp]) => {
          const o = c.createOscillator();
          const g = c.createGain();
          o.type = 'sine';
          o.frequency.setValueAtTime(SCORE.hz(key, semi) * mul, at);
          g.gain.setValueAtTime(0.0001, at);
          g.gain.exponentialRampToValueAtTime(VOL.pad * amp, at + 0.9);
          g.gain.setTargetAtTime(0.0001, at + dur, 0.5);
          o.connect(g).connect(out);
          o.start(at);
          o.stop(at + dur + 3);
        });
      });
    }

    // ---------- 曲子的调度 ----------
    // 乐谱来自 js/score.js（唯一源）。这里只负责把事件表铺到墙上时间。
    let tune = null;
    function tunePlan(floor) {
      if (!window.SCORE) return null;
      let tower = 'rust', n = 1, len = 5;
      try {
        const t = (typeof floor === 'number' && floor >= 0) ? D.towerOf(floor) : null;
        if (t) { tower = t.id; n = D.floorNo(floor); len = (t.floors && t.floors.length) || 5; }
      } catch (e) {}
      return SCORE.forFloor({ tower, floorNo: n, floorLen: len });
    }
    function stopTune() {
      if (!tune) return;
      const cur = tune;
      tune = null;
      clearTimeout(cur.timer);
      try {
        const t = cur.c.currentTime;
        cur.out.gain.cancelScheduledValues(t);
        cur.out.gain.setTargetAtTime(0.0001, t, 0.35);
        setTimeout(() => { try { cur.out.disconnect(); } catch (e) {} }, 2400);
      } catch (e) {}
    }
    // 起一层一首曲子。同一个 floor 重复调用是空操作 —— setPad 与 setMotif 一直成对调用，
    // 菜单里开关音乐也会连着调两次，这里必须幂等，否则每一对调用都会重建一遍曲子。
    function startTune(floor) {
      if (floor === -1 || !Settings.music) { stopTune(); return; }
      const plan = tunePlan(floor);
      if (!plan) { stopTune(); return; }
      if (tune && tune.floor === floor) return;
      stopTune();
      const c = ensure();
      const b = busOf(c);
      if (!c || !b) return;
      const out = c.createGain();
      out.gain.value = 1;
      out.connect(b.master);
      const evs = SCORE.eventsOf(plan);
      const loopLen = SCORE.loopLen(plan);
      const cur = {
        floor, c, out, plan, evs, loopLen,
        t0: c.currentTime + plan.firstDelay, cycle: 0, timer: null,
      };
      tune = cur;
      const play = (ev, at) => {
        if (ev.hit === 'pad') padAt(c, out, plan.key, ev.semi, at, ev.dur);
        else if (ev.hit === 'bass') bassAt(c, out, SCORE.hz(plan.key, ev.semi), at, ev.dur, ev.vel);
        else if (ev.hit === 'arp') pluckAt(c, out, SCORE.hz(plan.key, ev.semi), at, ev.dur, ev.vel);
        else bellAt(c, out, SCORE.hz(plan.key, ev.semi), at, ev.dur, ev.vel);
      };
      const cycle = () => {
        if (tune !== cur) return;
        const base = cur.t0 + cur.cycle * loopLen;
        cur.cycle++;
        evs.forEach((ev) => play(ev, base + ev.t));
        // 提前 0.45 秒排下一轮；即使定时器被系统拖慢，音符的绝对时间也不会漂
        // （base 是按 cycle 数算出来的，不是「从现在起再加一个循环」）。
        cur.timer = setTimeout(cycle, Math.max(200, (base + loopLen - c.currentTime - 0.45) * 1000));
      };
      cycle();
    }

    function setPad(floor) { startTune(typeof floor === 'number' ? floor : 0); }
    function setMotif(floor) { startTune(typeof floor === 'number' ? floor : 0); }
    function stopMotif() { stopTune(); }

    // 旧名保留：tools/sfx-check.html 与 tools/audio-probe.html 直接调这两个入口。
    // （bellTone 是 11-29 那版动机的音色，旋律层现在走 bellAt，名字留着免得老探针报错。）
    function bellTone(freq, dur, gain, delay) {
      const c = ensure();
      const b = busOf(c);
      if (!c || !b) return;
      bellAt(c, b.master, freq, c.currentTime + (delay || 0), dur, Math.min(1, (gain || 0.01) / VOL.mel));
    }

    const map = {
      step: () => beep(200 + Math.random() * 30, 0.04, 'sine', 0.014),
      hit: () => { beep(180, 0.09, 'sawtooth', 0.045, 80); beep(90, 0.12, 'square', 0.035, 60); },
      hitBig: () => { beep(140, 0.17, 'sawtooth', 0.055, 50); beep(70, 0.22, 'square', 0.045, 40); beep(460, 0.09, 'triangle', 0.035, 180); },
      pick: () => { beep(660, 0.06, 'triangle', 0.04); beep(990, 0.1, 'triangle', 0.032, null, 0.05); },
      relic: () => {
        // 三层上行动机：C5 → G5 → C6，尾音带一点亮泽（triangle），像塔在应答
        beep(523, 0.14, 'sine', 0.05);
        beep(784, 0.16, 'sine', 0.045, null, 0.09);
        beep(1047, 0.26, 'triangle', 0.04, null, 0.2);
        beep(1568, 0.3, 'sine', 0.02, null, 0.34); // 高泛音闪光
      },
      door: () => beep(320, 0.16, 'sine', 0.045, 520),
      level: () => { beep(523, 0.1, 'triangle', 0.045); beep(659, 0.1, 'triangle', 0.045, null, 0.1); beep(784, 0.2, 'triangle', 0.045, null, 0.2); },
      buy: () => beep(880, 0.06, 'triangle', 0.035),
      talk: () => beep(400, 0.04, 'sine', 0.022),
      ach: () => { beep(784, 0.09, 'triangle', 0.045); beep(1047, 0.15, 'triangle', 0.045, null, 0.09); },
      win: () => { [523, 659, 784, 1047].forEach((f, i) => beep(f, i === 3 ? 0.34 : 0.12, 'triangle', 0.045, null, i * 0.13)); },
      lock: () => beep(130, 0.12, 'square', 0.035),
      skip: () => beep(500, 0.08, 'sine', 0.03, 240),
      heal: () => { beep(440, 0.1, 'sine', 0.035); beep(660, 0.16, 'sine', 0.03, null, 0.08); },
      // 小生物受惊：一声很轻的上滑啾鸣，像虫子惊飞的动静
      flit: () => { beep(720, 0.1, 'sine', 0.02, 1500); beep(1080, 0.07, 'sine', 0.012, 1900, 0.03); },
      // 石座被放回原处（塔心石「让它留在这儿」）：一声低沉的落座，尾巴拖长。
      // 故意跟「拿走」的 relic 亮三连一暗一亮——同一个二选一的两面，听感上先分开
      open: () => { beep(174.61, 0.5, 'sine', 0.05, 130); beep(261.63, 0.9, 'sine', 0.02, null, 0.05); },
      // Boss 拦路：三连下行 + 一声金属泛音。这是「宣告」不是「挨打」，所以不复用 hitBig
      boss: () => { beep(110, 0.5, 'sawtooth', 0.05, 55); beep(82.41, 0.7, 'square', 0.04, 41.2, 0.12); beep(440, 0.3, 'triangle', 0.022, 220, 0.06); },
      // 战斗打法的确认音（格挡/架盾/缠斗三选一）：短促中性，
      // 不占用 level 那个和弦——那是全游戏唯一的「成长」反馈，按个按钮不该听起来像升级
      choose: () => { beep(620, 0.05, 'square', 0.03); beep(930, 0.06, 'triangle', 0.018, null, 0.03); },
      // 纯导航点击（立誓页「换一座塔」这类）：只确认「这一下收到了」，没有音高走向。
      // 2026-11-28 补：这名字一直在源码里用、表里却没有 ⇒ 永久静音（同 11-15 的 'open'）。
      click: () => beep(520, 0.03, 'square', 0.022),
      // 2026-12-08 即时反馈分级三连：
      // coin：金币落袋——两个短高音叮叮（880→1320），像硬币碰在一起
      coin: () => { beep(880, 0.05, 'triangle', 0.04); beep(1318, 0.09, 'triangle', 0.03, null, 0.05); },
      // gem：宝石入怀——一声上滑的亮音（660→1180），比金币更「值钱」的听感
      gem: () => beep(660, 0.12, 'sine', 0.045, 1180),
      // clear：这一层清干净了——三音上行收尾（523/659/784），比 level 短、比 pick 长，
      // 语义是「账结清了」而不是「变强了」（level 的和弦仍是全游戏唯一的成长音）
      clear: () => { beep(523, 0.09, 'triangle', 0.038); beep(659, 0.09, 'triangle', 0.036, null, 0.09); beep(784, 0.16, 'triangle', 0.034, null, 0.18); },
    };
    return {
      play(n) { if (map[n]) map[n](); },
      // 预置名清单：给 tools/sfx-check.html 做「源码里出现的名字必须在表内」的扫描，
      // 否则写错一个名字就是一处永久静音（2026-11-15 实测 'open' 就是这么静了两处）
      names: () => Object.keys(map),
      // 自检专用：停掉一切声音并丢掉 AudioContext，好让探针换上假 AC 从零计数。
      // 玩家路径不会调用它（无 UI 入口）。
      reset() { stopTune(); stopMusic(); bus = null; actx = null; },
      startMusic, stopMusic, setPad, setMotif, stopMotif, duck,
      // 首次手势里把 AudioContext 建起来（2026-12-13）：
      // 它原来是在**第一次 play** 时建的，而第一次 play 正好是「第一只怪倒下」那一拍
      // （startMusic 只在 Boss 层跑）。手机上建上下文 + 起动第一个音源是 100ms 量级，
      // 落在战斗帧上就是可感知的停顿。这里借玩家第一次点屏幕把它先建好，播一个静音 buffer。
      prime,
    };
  })();

  let flashTimer = null;
  function flashEdge() {
    if (REDUCED()) return;
    const f = el.hitFlash;
    if (!f) return;
    f.classList.add('on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => f.classList.remove('on'), 190);
  }

  // 高光时刻编排：拾取遗物（金）与 Boss 倒下（红）共用一套舞台，
  // 只换色调——星芒光柱 → 全景闪 → 顶栏金晕 → 冲击环+尘粒+freeze。
  let relicGlowTimer = null;
  let relicFadeTimer = null;
  function relicShowcase(x, y, mood) {
    const T = TN();
    const red = mood === 'boss';
    const beam = red ? ['#ff9f8f', '#ffd2c2', '#ffb09f'] : ['#fff4d6', '#ffe6a8', '#ffd27d'];
    Renderer.freeze(90);
    Renderer.relicBeamFx(x, y, red ? 'boss' : 'relic');
    if (!REDUCED()) {
      Renderer.shake(red ? 220 : 160, red ? 4 : 3);
      Renderer.pulse();
      const f = el.relicFlash;
      if (f) {
        clearTimeout(relicGlowTimer);
        clearTimeout(relicFadeTimer);
        // 2026-12-17 08:0x（加练 美术 焦点C · 动效与转场）：全景闪的可见态是 CSS `#relicFlash.on{opacity:1}`，
        // 此前一直只整体改写 className 为 relicFlash × 2（红态追加 red），从不带 on 类 ⇒ 这段
        // 「拾取遗物(金) / Boss 倒下(红) 整屏晕光」在 H5/APK 里一直是隐形的（只有棋盘上的光柱/粒子）。
        // 统一走 classList（不再整体改写 className：shim 的 className 是普通属性、不同步 classList，
        // 画布端也要读同一组类名）。时序照旧：亮 0.1s → 停 160/220ms → fade 0.6s → 复位。
        f.classList.remove('fade', 'red');
        if (red) f.classList.add('red');
        f.classList.add('on');
        relicGlowTimer = setTimeout(() => {
          f.classList.remove('on');
          f.classList.add('fade');
          relicFadeTimer = setTimeout(() => { f.classList.remove('fade', 'red'); }, 650);
        }, red ? 220 : 160);
      }
      if (el.topbar) {
        el.topbar.classList.remove('relic-hit');
        void el.topbar.offsetWidth; // 重置动画
        el.topbar.classList.add(red ? 'boss-hit' : 'relic-hit');
        // 摘类按动画时长分支（2026-12-17 17:0x）：金晕 1.1s / 红晕 1.2s（css @keyframes），
        // 原先写死 1150ms 会把红晕最后 50ms 提前截掉；各留 20ms 余量。
        setTimeout(() => el.topbar.classList.remove('relic-hit', 'boss-hit'), red ? 1220 : 1120);
      }
    }
    Renderer.ring(x, y, red ? 'rgba(255,150,130,0.95)' : 'rgba(255,236,180,0.95)', T * (red ? 3.6 : 3.1), red ? 700 : 620);
    Renderer.burst(x * T + T / 2, y * T + T / 2, {
      count: REDUCED() ? 14 : red ? 42 : 34,
      colors: red ? ['#ffd8cc', '#ff9f8f', '#e87060', '#c94a52'] : beam.concat('#e8c46a'),
      speed: red ? 200 : 170, life: [600, red ? 1400 : 1250], size: [2, 5.5], grav: 130,
    });
    vibrate(red ? [18, 40, 18] : [14, 30, 14]);
  }

  function vibrate(ms) {
    if (!Settings.vib) return;
    if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) {} }
  }

  const el = {
    stage: $('stage'), canvas: $('game'),
    floorName: $('floorName'), floorDots: $('floorDots'),
    statAtk: $('statAtk'), statDef: $('statDef'), statGold: $('statGold'),
    statLv: $('statLv'),
    keyY: $('keyY'), keyR: $('keyR'), relicRow: $('relicRow'),
    log: $('log'),
    startOverlay: $('startOverlay'), shopOverlay: $('shopOverlay'),
    endOverlay: $('endOverlay'), dialogOverlay: $('dialogOverlay'),
    portraitOverlay: $('portraitOverlay'), ptZoom: $('ptZoom'),
    bossIntroOverlay: $('bossIntroOverlay'),
    boardOverlay: $('boardOverlay'), codexOverlay: $('codexOverlay'),
    cfgOverlay: $('cfgOverlay'), choiceOverlay: $('choiceOverlay'),
    devOverlay: $('devOverlay'), devBody: $('devBody'),
    heartOverlay: $('heartOverlay'), heartTake: $('heartTake'), heartLeave: $('heartLeave'),
    vowOverlay: $('vowOverlay'), vowCards: $('vowCards'), vowTag: $('vowTag'), vowFlash: $('vowFlash'),
    vowTower: $('vowTower'), vowBack: $('vowBack'),
    towerOverlay: $('towerOverlay'), towerList: $('towerList'), towerBanner: $('towerBanner'), towerMarks: $('towerMarks'), towerBounty: $('towerBounty'),
    towerKicker: $('towerKicker'), towerDesc: $('towerDesc'), towerHint: $('towerHint'),
    eventOverlay: $('eventOverlay'), evEmoji: $('evEmoji'), evName: $('evName'), evText: $('evText'), evOpts: $('evOpts'),
    gateOverlay: $('gateOverlay'), gateList: $('gateList'),
    tabOverlay: $('tabOverlay'), tabKicker: $('tabKicker'), tabBody: $('tabBody'), tabMain: $('tabMain'), tabAlt: $('tabAlt'),
    altarOverlay: $('altarOverlay'), altarCards: $('altarCards'),
    hitFlash: $('hitFlash'), relicFlash: $('relicFlash'), topbar: $('topbar'), hpGhost: $('hpGhost'), endScore: $('endScore'),
    toast: $('toast'), warnPill: $('warnPill'),
    battleScene: $('battleScene'),
    prepOverlay: $('prepOverlay'), prepOpts: $('prepOpts'), prepFoe: $('prepFoe'),
    autoPrep: $('autoPrep'), autoPrepBtn: $('autoPrepBtn'), autoPrepState: $('autoPrepState'),
    shopScene: $('shopScene'), altarScene: $('altarScene'), echoScene: $('echoScene'),
    bsHero: $('bsHero'), bsFoe: $('bsFoe'),
    bsHeroBar: $('bsHeroBar'), bsFoeBar: $('bsFoeBar'),
    bsHeroHp: $('bsHeroHp'), bsFoeHp: $('bsFoeHp'),
    bsName: $('bsName'), bsRounds: $('bsRounds'), bsNumbers: $('bsNumbers'),
    bsPhase: $('bsPhase'), bsPhaseTitle: $('bsPhaseTitle'), bsPhaseText: $('bsPhaseText'),
    bsThreat: $('bsThreat'), bsShield: $('bsShield'), bsHint: $('bsHint'), blockPip: $('blockPip'), compassPip: $('compassPip'), scopePip: $('scopePip'), zealPip: $('zealPip'), finalPip: $('finalPip'),
    bsPanel: document.querySelector('.bs-panel'),
    guide: $('guide'),
    stuckBar: $('stuckBar'), stuckText: $('stuckText'), sbAdBtn: $('sbAdBtn'),
    adAidOverlay: $('adAidOverlay'), adAidLede: $('adAidLede'), adAidOpts: $('adAidOpts'), adAidClose: $('adAidClose'),
    hintBookOverlay: $('hintBookOverlay'),
    ringRow: $('ringRow'),
    echoOverlay: $('echoOverlay'), echoKicker: $('echoKicker'), echoLine: $('echoLine'),
    echoReward: $('echoReward'), echoOwned: $('echoOwned'), echoRings: $('echoRings'),
    echoFrom: $('echoFrom'), echoHint: $('echoHint'), echoClose: $('echoClose'),
    resetConfirmOverlay: $('resetConfirmOverlay'),
    collectionOverlay: $('collectionOverlay'), colBody: $('colBody'), colCount: $('colCount'),
  };

  // ---------- 同一局开在两页：停下来问一句，不许悄悄互相覆盖 ----------
  // 2026-11-15 实测（tools/tab-check.html）：同一浏览器开两页时，两页各揣一份整状态、各自每 350ms 自动存档，
  // 谁后写谁说话——A 页停在半小时前，B 页在另一页玩到第 5 层，A 走一步就把 B 的半小时静默抹掉，
  // 两边都没有一句提示（漏斗里也查不出）。引擎现在会停写并回调，玩家看得见的话在这里：
  // ①被顶掉：说清「本页已停写」，默认推荐用那边的进度（磁盘上那份必然更近，这是停写的前提）；
  // ②准备接手：先说「那边可能还在玩」，别一进「继续游戏」就把对方顶掉。
  const TAB_COPY = {
    conflict: {
      kicker: '这 一 局 停 在 这 里',
      main: '用那边的进度（刷新）',
      alt: '还是在这页玩',
    },
    takeover: {
      kicker: '另 一 页 在 玩',
      main: '在这页接着玩',
      alt: '算了，先不进去',
    },
  };
  let tabMode = null;
  let tabAfter = null;
  function tabBodyText(mode, info) {
    if (mode === 'conflict') {
      // 断行交给文案自己（.tab-body 是 pre-line）：中文在 28 字处硬折，实测会把「本页已停止保 / 存」
      // 劈成两行——一句一行才不会把词拆开
      return '另一个标签页正在玩这一局，比这页更近。\n本页已停止保存，免得盖掉那边刚走的路。';
    }
    const age = info && info.age != null ? Math.max(1, info.age) : 0;
    return `另一个标签页${age ? ` ${age} 秒前刚存过档` : '刚存过档'}，那边可能还在玩。\n在这页接着来，那边会立刻停下——两边只留一个在走。`;
  }
  function openTabPanel(mode, info, after) {
    if (!TAB_COPY[mode]) return;
    tabMode = mode;
    tabAfter = after || null;
    el.tabKicker.textContent = TAB_COPY[mode].kicker;
    el.tabBody.textContent = tabBodyText(mode, info);
    el.tabMain.textContent = TAB_COPY[mode].main;
    el.tabAlt.textContent = TAB_COPY[mode].alt;
    el.tabOverlay.classList.add('show');
    try { Funnel.push('tab_split', { mode: mode, age: info && info.age != null ? info.age : -1 }); } catch (e) {}
  }
  function closeTabPanel() {
    el.tabOverlay.classList.remove('show');
    tabMode = null;
    tabAfter = null;
  }
  el.tabMain.addEventListener('click', () => {
    if (tabMode === 'conflict') { location.reload(); return; }  // 用那边（磁盘上）的进度
    const after = tabAfter;
    Engine.claim();
    closeTabPanel();
    if (typeof after === 'function') after();
  });
  el.tabAlt.addEventListener('click', () => {
    const mode = tabMode;
    closeTabPanel();
    if (mode === 'conflict') Engine.claim();   // 玩家的明确选择：这页继续写，那边会停
  });
  // 引擎发现「磁盘上那份不是自己的」→ 停写 + 回调这里
  Engine.setConflictHook(() => {
    if (tabMode) return;   // 面板已经开着，别叠第二个
    try { log('⚠ 另一页接手了这局，本页已停止保存', 'warn'); } catch (e) {}
    openTabPanel('conflict', null, null);
  });
  // 另一页写档的即时通知：不等下一次自动存档（那中间本页还在往旧档上加东西）
  window.addEventListener('storage', (e) => {
    if (e && e.key === Engine.saveKey) Engine.noteStorageWrite(e.newValue);
  });

  // ---------- 富文本：把 **重点** 渲染成加粗 ----------
  // 只建文本节点，不走 innerHTML：提示里带尖括号也不会被当成 HTML 执行
  function renderRich(node, str, append) {
    if (!append) node.textContent = '';
    const parts = String(str == null ? '' : str).split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.length > 4 && part.slice(0, 2) === '**' && part.slice(-2) === '**') {
        const b = document.createElement('strong');
        b.textContent = part.slice(2, -2);
        node.appendChild(b);
      } else {
        node.appendChild(document.createTextNode(part));
      }
    }
  }

  // ---------- 新手标注：高亮一块真格子，虚线拉到说明卡，点击「知道了」才收 ----------
  // 不用对白、不自动消失——玩家得先看见游戏画面，才谈得上学会操作。
  const Coach = (() => {
    let active = false;
    let onResize = null;
    function layout(def) {
      const s = Engine.state();
      if (!s) return;
      const stage = el.stage;
      const rect = stage.getBoundingClientRect();
      const svg = $('coachSvg');
      const card = $('coachCard');
      svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
      svg.innerHTML = '';
      const spot = def.spot(s);
      let cx, cy, T;
      T = Renderer.getTile();
      const boardW = T * Renderer.getCols();   // 棋盘不一定是正方形（竖屏 9×15）
      const boardH = T * Renderer.getRows();
      const ox = (rect.width - boardW) / 2;    // 棋盘在 stage 里的横向起点
      const oy = (rect.height - boardH) / 2;
      cx = ox + spot.x * T + T / 2;
      cy = oy + spot.y * T + T / 2;
      // 卡片摆位：目标在左半→卡片放右侧；在上半→卡片放下方；反之亦然
      svg.innerHTML = `<circle class="coach-spot" cx="${cx}" cy="${cy}" r="${T * 0.62}"></circle>`;
      card.hidden = false;
      card.style.left = 'auto';
      card.style.top = 'auto';
      card.style.right = 'auto';
      card.style.bottom = 'auto';
      const cw = card.offsetWidth, chh = card.offsetHeight;
      const margin = 10;
      const onLeft = cx > rect.width / 2;
      const onTop = cy > rect.height / 2;
      const cardX = onLeft ? Math.max(margin, cx - T - cw - margin) : Math.min(rect.width - cw - margin, cx + T + margin);
      const cardY = onTop ? Math.max(margin, cy - T - chh - margin) : Math.min(rect.height - chh - margin, cy + T + margin);
      card.style.left = `${Math.round(cardX)}px`;
      card.style.top = `${Math.round(cardY)}px`;
      // 虚线：从高亮圈边缘连到卡片最近的角
      const nearX = Math.max(cardX, Math.min(cx, cardX + cw));
      const nearY = Math.max(cardY, Math.min(cy, cardY + chh));
      const ang = Math.atan2(nearY - cy, nearX - cx);
      const sx = cx + Math.cos(ang) * T * 0.66;
      const sy = cy + Math.sin(ang) * T * 0.66;
      svg.innerHTML += `<line class="coach-line" x1="${sx}" y1="${sy}" x2="${nearX}" y2="${nearY}"></line>`;
      // 两条候选路线（选路教学用）：虚线画出「一样长的两条路」，颜色与说明卡上的「红 / 青」对得上。
      // 只在 def.routes 存在时画——其它教练卡不受影响。
      if (typeof def.routes === 'function') {
        const routes = def.routes(s) || [];
        for (const r of routes) {
          if (!r || !r.cells || r.cells.length < 2) continue;
          const pts = r.cells.map(([x, y]) => `${ox + x * T + T / 2},${oy + y * T + T / 2}`).join(' ');
          svg.innerHTML += `<polyline class="coach-route" points="${pts}" style="stroke:${r.color || '#9fd8ff'}"></polyline>`;
        }
      }
    }
    function close() {
      active = false;
      window.removeEventListener('resize', onResize);
      $('coachSvg').hidden = true;
      $('coachSvg').innerHTML = '';
      $('coachCard').hidden = true;
    }
    return {
      supported(key) { return !!(S.coach && S.coach[key] && typeof S.coach[key].spot === 'function'); },
      show(key, def) {
        const s = Engine.state();
        if (!s) return;
        // 一次只摆一条（2026-12-02 22:4x 自检·时序面）：上一条还开着就换下一条时，`onResize`
        // 会被新闭包覆盖，旧那条再没人拿得到句柄 ⇒ 卸不掉，而且它闭包里还捏着**上一份** `def`，
        // 每次改窗口都会按旧 def 再摆一遍线。先 close() 再摆，既卸监听也清掉旧标注。
        if (active) close();
        active = true;
        $('coachTitle').textContent = def.title || '指引';
        renderRich($('coachText'), def.text || '');
        $('coachOk').textContent = def.okText || '知道了';
        layout(def);
        onResize = () => { if (active) layout(def); };
        window.addEventListener('resize', onResize);
        $('coachOk').onclick = () => {
          if (!active) return;
          Sound.play('buy');
          const after = def.after;
          close();
          if (after) after();
        };
      },
      closeNow: close,
      get active() { return active; },
    };
  })();

  // ---------- 选路教学（2026-12-11 用户要：「轮盘要有，还要在开场引导里讲清两条路的区别」）----------
  // 为什么按「局面」触发而不是按层号：第一层是**单线走廊**——三只锈鼠堵在唯一通道上，四个方向里
  // 只有一个能走，轮盘在那儿只会亮一个扇面，教不会「选哪条」。第一次真的出现「同一格、两条一样长的路」
  // 是第 2 层「双厅」（那层的层名注就是「两只耳朵都通，先走哪边」）。所以判据是脚下这一格有没有分岔，
  // 而不是玩家走到第几层——地图换了、种子换了，这条教学仍然落在真有得选的地方。
  const PAD_FIGHT_COLOR = '#ff9d9d';   // 红：撞怪那条
  const PAD_SAFE_COLOR = '#9fd8ff';    // 青：另一条
  const PAD_DIRS = ['up', 'down', 'left', 'right'];

  // 一条路线上「第一只怪 / 第一件东西」——选路时要比较的就是这两样。
  // 2026-12-12：从 fork（与默认路线分开的那一格）之后开始扫——之前是公共段，两条都经过。
  function routeScan(cells, fromIdx) {
    let mon = null;
    let pick = null;
    for (let i = Math.max(1, fromIdx || 1); i < (cells || []).length; i++) {
      const ch = Engine.tile(cells[i][0], cells[i][1]);
      const m = D.monsters[ch];
      if (m && !m.ghost) { if (!mon) mon = { ch, m }; continue; }
      if (!pick && D.items[ch]) pick = D.items[ch];
    }
    return { mon, pick };
  }
  function routeScanFrom(r) {
    let fi = 1;
    if (r.fork && r.cells) {
      for (let i = 0; i < r.cells.length; i++) {
        if (r.cells[i][0] === r.fork[0] && r.cells[i][1] === r.fork[1]) { fi = i + 1; break; }
      }
    }
    return routeScan(r.cells, fi);
  }

  // 找一处值得讲的分岔：两条路差别看得见（一条顺手捡东西、另一条空手；或长短差一步以上）。
  // 只在脚边 2–7 步内找——太远读不出「这两条是去同一个地方」。
  function padDemo(s) {
    const rows = s.maps[s.floor] || [];
    const cands = [];
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < (rows[y] || []).length; x++) {
        const d = Math.abs(x - s.x) + Math.abs(y - s.y);
        if (d < 2 || d > 7) continue;
        const ch = Engine.tile(x, y);
        if (ch === '#' || ch === '!' || ch === '&' || D.monsters[ch]) continue;
        cands.push([d, x, y]);
      }
    }
    cands.sort((a, b) => a[0] - b[0]);
    for (const [, x, y] of cands.slice(0, 30)) {
      const routes = Engine.pathsTo(x, y);
      if (!routes || !routes.defaultDir) continue;
      const list = [];
      for (const d of PAD_DIRS) {
        const r = routes[d];
        if (!r || !r.cells || r.cells.length < 3) continue;
        const sc = routeScanFrom(r);
        // 空手又更长的那条不值得单独画一个扇面（它只是「还有一条路」，教不会「选」）
        if (!sc.mon && !sc.pick && r.extra >= 1) continue;
        list.push({ dir: d, cells: r.cells, extra: r.extra || 0, mon: sc.mon, pick: sc.pick });
      }
      if (list.length < 2) continue;
      let best = null;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          let score = 0;
          if (!!a.pick !== !!b.pick) score += 4;                // 一条顺手捡、一条空手：最好讲的题
          else if (a.pick && b.pick && a.pick.name !== b.pick.name) score += 2;
          if (!!a.mon !== !!b.mon) score += 3;                  // 一条打、一条不打
          else if (a.mon && b.mon && a.mon.m.name !== b.mon.m.name) score += 2;
          if (Math.abs(a.extra - b.extra) >= 1) score += 1;     // 长短差也是「有得选」
          if (score && (!best || score > best.score)) best = { score, a, b };
        }
      }
      if (best) return { tx: x, ty: y, a: best.a, b: best.b };
    }
    return null;
  }

  // 把一处分岔翻成一张卡：两条路各会遇上什么、代价是什么，全部现算（与预估同一把尺子）
  function padCoachDef(demo) {
    // 红＝更费的那条（要打 / 捡不到 / 绕更远），青＝更省的那条
    const cost = (r) => (r.mon ? 100 : 0) + (r.pick ? 0 : 10) + (r.extra || 0);
    const fight = cost(demo.a) >= cost(demo.b) ? demo.a : demo.b;
    const safe = fight === demo.a ? demo.b : demo.a;
    const pickWord = (r) => (r.pick ? `顺路捡【${r.pick.name}】` : '空手过去');
    const extraWord = (r) => (r.extra > 0 ? `（多绕 ${r.extra} 步）` : '');
    let first;
    if (fight.mon) {
      const pred = Engine.predictReal(fight.mon.ch);
      const dmg = pred && pred.damage != null ? View.hpInt(pred.damage) : '?';
      first = `**红**那条先撞【${fight.mon.m.name}】——打一场，掉 **${dmg}** 血，得 ${fight.mon.m.gold} 金`;
    } else {
      first = `**红**那条${pickWord(fight)}${extraWord(fight)}`;
    }
    const second = safe.mon
      ? `**青**那条先撞【${safe.mon.m.name}】${extraWord(safe)}`
      : `**青**那条${pickWord(safe)}${extraWord(safe)}`;
    const sameLen = fight.extra === safe.extra;
    return {
      title: '同 一 格 · 两 条 路',
      okText: '按住试试',
      text: `到圈起来那格，${sameLen ? '两条路一样长' : '两条路不一样长'}：${first}；${second}。`
        + '**按住那格不放**，等圆盘亮起来往一边拖——松手就走那条。',
      spot: () => ({ x: demo.tx, y: demo.ty }),
      routes: () => [{ cells: fight.cells, color: PAD_FIGHT_COLOR }, { cells: safe.cells, color: PAD_SAFE_COLOR }],
    };
  }

  // 每走一步问一次「脚下这一格够不够格当第一课」。一次只教一遍（Tips 的 seen 库），
  // 800ms 节流：refreshHud 在开面板、换层时也会被叫，别每次都去铺 BFS。
  let padProbeAt = 0;
  function maybeArmPadCoach() {
    if (Tips.seen('pad') || Coach.active) return;
    // 判据只看「屏幕上有没有东西挡着」（covered 的名单），不看 typing 会话对象——
    // 与 act / walkAlong 同一条：浮层收了但 typing 还挂着时，别让教学永远排不上。
    if (battleBusy || shopOpen || covered()) return;
    const s = Engine.state();
    if (!s || s.over || s.won) return;
    const now = performance.now();
    if (now - padProbeAt < 800) return;
    padProbeAt = now;
    const demo = padDemo(s);
    if (!demo) return;
    Tips.mark('pad');
    Coach.show('pad', padCoachDef(demo));
  }

  // ---------- 顶部提示（纯操作反馈；长句给足阅读时间） ----------
  // 两种语气共用一块浮层：`'warn'`（默认，红条＝出错 / 不许做）与 `'info'`（金边冷底＝
  // 好消息 / 你要的那条读数）。此前全库只有红条，「格挡已学会」「挑战链接已复制」这些
  // 好事也走它——玩家透过分享链接进来的第一眼，读到的是「朋友的最新成绩已更新」配一条红警告。
  // 只认 'info'；其余（含 undefined / 未知值）一律红条——写错的语气值不许静默变成第三种样式。
  function warn(msg, ms, tone) {
    const p = el.warnPill;
    if (!p) return;
    const now = performance.now();
    // 同一条消息连点/双触发时 150ms 内不重播（不重置停留、不重放动画）。
    // 不合并不同消息：提示条是 nowrap，并长了会被省略号截掉后半句，比顶掉更糟。
    if (warnText === msg && now - warnAt < 150) return;
    renderRich(p, msg);
    p.classList.toggle('info', tone === 'info');
    p.classList.add('show');
    warnAt = now;
    warnText = msg;
    clearTimeout(warnTimer);
    const dur = ms ? hintMs(ms) : readMs(p.textContent);
    warnTimer = setTimeout(() => {
      p.classList.remove('show');
      warnText = '';
    }, dur);
  }

  // ---------- 锁卡点下去的那一下（2026-12-03 09:0x） ----------
  // 现象：点一张锁着的塔，只有屏幕顶端那条红字——卡在屏幕中部，手指还挡着它本身。
  // 触屏上「回执离手指 20 厘米远」和「点了没反应」是同一种手感（12-02 17:2x 打磨记的）。
  // 抖一下是唯一不加元素、不加弹层的说法（全屏元素预算 14/14 已满，见 PROGRESS 元素登记）。
  // 连点同一张卡：先摘类 + 强制回流再加回去，否则第二次点类还在、动画不会重播。
  // 只留一个计时器、只记一张卡：`openTower` 每次重写 innerHTML，旧节点被摘掉后 remove 是无害的空操作。
  let denyEl = null, denyTimer = null;
  function denyCard(b) {
    if (!b) return;
    if (denyEl && denyEl !== b) denyEl.classList.remove('deny');
    denyEl = b;
    b.classList.remove('deny');
    void b.offsetWidth;
    b.classList.add('deny');
    clearTimeout(denyTimer);
    denyTimer = setTimeout(() => {
      if (denyEl) denyEl.classList.remove('deny');
      denyEl = null;
    }, 320);
  }

  // ---------- 禁用控件的统一回执（2026-12-11 反馈审计） ----------
  // 以前这些按钮挂的是 `disabled`，而 `disabled` 不派发 click —— 玩家点一张灰卡，全场静默，
  // 连「点了没反应」都算不上（`warn` 里备好的理由成了死代码）。现在模板只写
  // `aria-disabled="true" data-deny="为什么 + 怎么办"`，回执由这一处统一给：
  // 抖动（离手指最近）+ 顶部条（说得清）+ 日志（能回看），与选塔卡的 denyCard 同一套。
  // 命中后**必须 return**，不许再落到购买/选择那条路上——灰卡点了仍然什么都不发生，只是不再沉默。
  function denyHit(b) {
    const why = (b && b.dataset && b.dataset.deny) || '';
    denyCard(b);
    Sound.play('lock');
    if (why) { warn(why, 2600, 'info'); log(why, 'warn'); }
  }

  // ---------- 存档回执：右上角那颗点（2026-12-11 反馈审计） ----------
  // 落盘成功此前全静默，只有失败才说话；玩家在关页面/切后台前没有任何确认——
  // 「关了会不会丢」是那一刻最贵的不确定。点只亮 0.7s、节流 1.2s，不打断任何操作；
  // 不加元素（`.brand::after` 早就画在标题旁），也不进任何面板。
  let savedAt = 0, savedTold = false;
  function saveDot() {
    try {
      // 商店面板开着时这颗点本来就看不见（遮罩 0.88 盖住顶栏），而购买是能**反复点**的
      // （药水 / 训练 / 能叠的遗物）：每 1.2 秒亮一次，玩家只会读成「屏幕闪了一下」。
      // 买的什么由 log 与提示条说，不靠这颗点。同理也不再为它强制回流（见下）。
      if (shopOpen) return;
      const now = performance.now();
      if (now - savedAt < 1200) return;
      savedAt = now;
      const b = document.body;
      if (!b) return;
      b.classList.remove('saved');
      // 原先这里是 `void b.offsetWidth` 强制同步回流一次，只为让上面那句 remove 真正落盘成样式，
      // 好让下面 add 时重播动画。代价是整页（画布 + 面板）在点击回调里同步重排一遍——
      // 低端机上就是几十毫秒的白帧，而每次购买/每一步移动都会走到这里。
      // 中间隔一帧（rAF）同样能把动画重播开，且不逼浏览器在回调里做布局。
      requestAnimationFrame(() => { try { b.classList.add('saved'); } catch (e) {} });
      setTimeout(() => b.classList.remove('saved'), 760);
      if (!savedTold) {
        savedTold = true;
        log('进度会自动记下——右上角那颗点就是它。', 'good');
      }
    } catch (e) {}
  }

  // ---------- 触屏补 hover：只把话写在 `title` 上的格子，点一下念进提示条 ----------
  // 2026-12-02 19:5x：全库还有几处「信息只挂在 `title` 上」（榜的结局/余裕/层三格、顶栏层点）。
  // 桌面悬停能读，触屏永远读不到——而这几格本身**没有任何点击行为**，所以补一层委托不会与谁抢手势。
  // 刻意做成**一处委托**而不是给每个格子各挂一个 listener：同一份逻辑抄五遍，改一处就漂四处
  // （收尾自审「代码质量」里那条「复制粘贴的第二份实现」）；而且榜每次开都重写 innerHTML，
  // 逐格挂法会在每次重开时把监听器叠加一层。
  // 幂等：`root.dataset.tapTip` 打过就不重复绑（`buildFloorDots` 每换一座塔都会重写一次）。
  // 空 `title` 不念（`.bd-floor` 在第 0 层时 title 是空串）——点一下弹出个空条比不弹更糟。
  function tapTip(root) {
    if (!root || root.dataset.tapTip === '1') return;
    root.dataset.tapTip = '1';
    root.addEventListener('click', (e) => {
      if (!e.target || !e.target.closest) return;
      // 先找整行那句（`data-tip`）：行里的格子才 16px 高，手指点不准——
      // 而本项目自己的「触控目标尺寸」闸门要求可点元素短边 ≥30 或长边 ≥88，格子两条都不占。
      // 所以**可点的单位是整行**（262×28，长边过线），格子上那些 `title` 只留给桌面悬停。
      const t = e.target.closest('[data-tip]') || e.target.closest('[title]');
      if (!t || !root.contains(t)) return;
      const txt = t.getAttribute('data-tip') || t.getAttribute('title');
      if (txt) warn(txt, null, 'info');
    });
  }

  // ---------- 角色提示：关键消息走对白，悬挂数秒后自己收起 ----------
  // 排队 + 等空闲：剧情对白、战斗、商店/抉择面板开着时不硬插，避免盖住正在做的事
  // 自动收起是兜底：玩家没点也不会一直挂着；想提前关，点一下或按「跳过」即可
  function canSay() {
    return !!(Engine.state && Engine.state()) && !typing && !battleBusy && !shopOpen && !covered();
  }

  function scheduleHint() {
    if (!hintQueue.length || hintPump) return;
    hintPump = setInterval(() => {
      // 先扫过期：面板开着的那几分钟里攒下的「此刻该按 Q」到了关面板时早已不成立，
      // 一并放出去等于一次插进一串错话（而且队列永远不空，泵就一直空转）。丢掉过期的那几条，
      // 队列彻底空了就顺手停泵——`canSay()` 长期为假时不再 5.5 次/秒地空转。
      const sw = View.hintSweep(hintQueue, Date.now());
      if (sw.dropped) hintQueue.splice(0, hintQueue.length, ...sw.keep);
      if (!hintQueue.length) { clearInterval(hintPump); hintPump = null; return; }
      if (!canSay()) return;
      const h = hintQueue.shift();
      clearInterval(hintPump);
      hintPump = null;
      const id = ++hintSeq;
      playStory(h.script, () => {
        el.dialogOverlay.classList.remove('hint-mode');
        if (hintQueue.length) scheduleHint();
      }, h.cue);
      if (h.choices && typing) { typing.choices = h.choices; renderLine(); }
      el.dialogOverlay.classList.add('hint-mode');
      if (typing) typing.hintId = id;
      // 到点只关这一条：hintId 对不上说明已经换了对白，绝不误关剧情台词
      if (h.autoMs > 0) {
        clearTimeout(hintAuto);
        hintAuto = setTimeout(() => {
          if (typing && typing.hintId === id && el.dialogOverlay.classList.contains('hint-mode')) closeDialog();
        }, h.autoMs);
      }
    }, 180);
  }

  function say(lines, opts) {
    const script = (Array.isArray(lines) ? lines : [lines]).map((row) =>
      Array.isArray(row) ? row : ['', String(row), '']);
    // 悬挂时长按「这一条要读多少字」算（`hintAutoMs`），不是按条数或写死的 7000。
    // 显式传 autoMs 的调用方（含 0 = 不自动收）照旧优先——那是它们自己的口径。
    const chars = script.reduce((n, row) => n + [...String(row[1] == null ? '' : row[1])].length, 0);
    const autoMs = opts && opts.autoMs != null ? opts.autoMs : hintMs(hintAutoMs(chars));
    const ch = (opts && opts.choices) || null;
    hintQueue.push({
      script, choices: ch,
      autoMs: ch ? 0 : autoMs,
      cue: (opts && opts.cue) || (ch ? '' : '点击收起 · 稍后自动关闭'),
      at: Date.now(),
    });
    scheduleHint();
  }

  // 货架步长单源（12-11 19:0x）：叙事里教玩家算钱的「一次 +N 攻 / +N 防」必须从 `D.shop` 现算。
  // 16:0x 抓到三处写死「+2 攻」而货架自 v0.1 起就是 +1 —— 差 6 点时玩家按「3 次」记、实际 6 次，
  // 正踩第一条公理（自己能算出来）。做成函数而不是常量：`D` 首次载入后才就位，常量会读到空。
  function shopStep(id, fallback) {
    const row = ((D && D.shop) || []).find((x) => x.id === id);
    const v = row && row[id];
    return typeof v === 'number' && v > 0 ? v : fallback;
  }

  function sayHint(key, vars) {
    const script = S.keyHints && S.keyHints[key];
    if (!script) return;
    const fill = (t) => String(t).replace(/\{(\w+)\}/g,
      (m, k) => (vars && vars[k] != null ? vars[k] : m));
    say(script.map((row) => Array.isArray(row)
      ? [row[0], fill(row[1]), row[2] || '']
      : fill(row)));
  }

  // ---------- 成就吐司 ----------
  const toastQueue = [];
  let toastBusy = false;
  function notifyAchievement(def) {
    toastQueue.push(def);
    pumpToast();
  }
  function pumpToast() {
    if (toastBusy || !toastQueue.length) return;
    toastBusy = true;
    const def = toastQueue.shift();
    $('toastEmoji').textContent = def.emoji;
    $('toastName').textContent = def.name;
    $('toastDesc').textContent = def.desc;
    // 标题（含章节计数）整句由这里写进 #toastTitle：小游戏的画布要读这一句，
    // 而 shim 的元素是空壳、没有 index.html 的「成就解锁 · 」那段前缀 ⇒
    // 前缀若只写在 HTML 里，微信端就只能靠画布端再抄一份措辞（两边各自的第二份）。
    $('toastTitle').textContent = `成就解锁 · ${Achievements.count()}/${Achievements.DEFS.length}`;
    el.toast.classList.add('show');
    Sound.play('ach');
    setTimeout(() => {
      el.toast.classList.remove('show');
      setTimeout(() => { toastBusy = false; pumpToast(); }, 340);
    }, hintMs((def.desc || '').length > 18 ? 3200 : 2400));
  }

  // ---------- 打击感分级 ----------
  const TN = () => Renderer.getTile();
  function impactFX(level, tx, ty) {
    const R = REDUCED() ? 0.45 : 1;
    const T = TN();
    const cx = tx * T + T / 2;
    const cy = ty * T + T / 2;
    if (level >= 3) {
      Renderer.freeze(REDUCED() ? 120 : 280);
      Renderer.shake(480, 11 * R);
      Renderer.pulse();
      Renderer.ring(tx, ty, 'rgba(255,190,90,0.9)', T * 3.4, 620);
      Renderer.burst(cx, cy, { count: REDUCED() ? 10 : 26, colors: ['#ffd27d', '#ff9f6b', '#ffe9b0', '#ff7d5c'], speed: 150, life: [500, 1000], size: [2.5, 5] });
      vibrate([30, 40, 60]);
    } else if (level === 2) {
      Renderer.freeze(REDUCED() ? 70 : 150);
      Renderer.shake(320, 8 * R);
      flashEdge();
      Renderer.ring(tx, ty, 'rgba(255,120,90,0.8)', T * 2.4, 500);
      Renderer.burst(cx, cy, { count: REDUCED() ? 6 : 16, colors: ['#ff8f6b', '#ffc98f'], speed: 120, life: [420, 850] });
      vibrate(24);
    } else if (level === 1) {
      Renderer.freeze(REDUCED() ? 40 : 90);
      Renderer.shake(220, 6 * R);
      Renderer.burst(cx, cy, { count: REDUCED() ? 4 : 10, colors: ['#ffd27d', '#ffb07d'], speed: 100, life: [380, 700] });
      vibrate(16);
    } else {
      Renderer.freeze(REDUCED() ? 20 : 55);
      Renderer.shake(160, 4 * R);
      Renderer.burst(cx, cy, { count: REDUCED() ? 3 : 6, colors: ['#e8e8e8', '#ffd27d'], speed: 80, life: [300, 560], size: [1.5, 3] });
    }
  }

  // ---------- 日志 ----------
  function log(msg, cls) {
    if (!msg) return;
    const div = document.createElement('div');
    div.className = 'line' + (cls ? ' ' + cls : '');
    renderRich(div, msg);
    el.log.appendChild(div);
    while (el.log.children.length > 7) el.log.removeChild(el.log.firstChild);
  }

  // ---------- HUD ----------
  // 卡片里那张小剪影的边长：怪物探针卡与图鉴格子共用（此前两处各写一个 30，改一处另一处就错位）。
  // 24 太小认不出族色，36 会把图鉴两列挤成一行——30 是 360 宽下两列都能塞下的上限。
  const ICON_CARD = 30;
  // 遗物全表顺序 = 顶栏 chip / 设置页列表 / 收藏图鉴共用一份。
  // cross 与 coin 曾漏在这张表外——玩家拿了旧十字架/幸运金币，顶栏根本不显示 chip（已修）。
  // tactic（战备罗盘）2026-11-28 随「撞怪自动打法」一起加，紧挨商店的另一件 scout。
  const RELIC_ORDER = ['ward', 'edge', 'ember', 'tactic', 'steel', 'thrift', 'vigor', 'scout', 'gate', 'heart', 'cross', 'coin'];
  let relicSig = null;
  function renderRelicRow(s) {
    const owned = RELIC_ORDER.filter((id) => s && s.flags['relic_' + id]);
    // 2026-12-11 遗物可叠：签名要带层数，否则叠到第 2 层时 chip 不重画（还停在 ×1）
    const sig = owned.map((id) => { const n = Engine.relicCount(id); return n > 1 ? id + '×' + n : id; }).join(',');
    if (sig === relicSig) return;
    relicSig = sig;
    if (!owned.length) {
      // 节奏纠偏：没拿到第一件遗物前不摆三个「＋」空框——开局顶栏少三个没人解释的空位，
      // 拿到第一件时整行自然出现（渐进披露，见 PROGRESS《四、体验验收基线》）。
      el.relicRow.innerHTML = '';
      return;
    }
    el.relicRow.innerHTML = owned.map((id) => {
      const r = D.relics[id];
      const n = Engine.relicCount(id);
      // 层数写在图标右边（2026-12-11）：压在图标右下角会把那颗 emoji 挡掉一角，
      // 一行九件遗物时读起来像缺了一块——加宽半格反而更省地方也更清楚。
      // 层数写成右下角小圆牌里的「×N」（2026-12-11）：chip 宽度不许涨，
      // 涨一格就会在 320 宽、九件遗物那一档把顶栏挤出一行（实测 2 行 → 3 行）。
      const badge = n > 1 ? `<i class="relic-n">×${n}</i>` : '';
      const tip = r.desc + (n > 1 ? `（已 ${n} 层）` : '');
      return `<span class="relic on${n > 1 ? ' stack' : ''}" data-relic="${id}" title="${r.name}：${tip}">${r.emoji}${badge}</span>`;
    }).join('');
    const gateChip = el.relicRow.querySelector('.relic[data-relic="gate"]');
    if (gateChip) gateChip.addEventListener('click', openGate);
    // 无名之镜跟 gate 一样自带面板：它「就是」怪物图鉴，点它应当把图鉴翻开，
    // 而不是念一句「解锁怪物图鉴」（念了等于让玩家自己去找顶栏那颗 🔮）。
    const scoutChip = el.relicRow.querySelector('.relic[data-relic="scout"]');
    if (scoutChip) {
      scoutChip.title = '无名之镜：点开怪物图鉴';
      scoutChip.addEventListener('click', openCodex);
    }
    // 触屏没有 hover：点一下就念出这件遗物的说明（有自己面板的两件不参与）
    el.relicRow.querySelectorAll('.relic[data-relic]').forEach((chip) => {
      const id = chip.dataset.relic;
      if (id === 'gate' || id === 'scout') return;
      chip.addEventListener('click', () => {
        const r = D.relics[id];
        if (!r) return;
        const n = Engine.relicCount(id);
        warn(`${r.emoji} **${r.name}**：${r.desc}${n > 1 ? `（已 ${n} 层）` : ''}`, null, 'info');
      });
    });
  }

  // 锁环：圆形 chip，与方形遗物一眼分开
  let ringSig = null;
  function renderRingRow(s) {
    const owned = Engine.rings();
    const sig = owned.join(',');
    if (sig === ringSig) return;
    ringSig = sig;
    el.ringRow.innerHTML = owned.map((id) => {
      const r = D.rings[id];
      return `<span class="ring-chip" data-ring="${id}" title="${r.name}：${r.desc}">${r.emoji}</span>`;
    }).join('');
    // 触屏没有 hover：点一下念出这枚锁环改了什么规则
    el.ringRow.querySelectorAll('.ring-chip[data-ring]').forEach((chip) => {
      const id = chip.dataset.ring;
      chip.addEventListener('click', () => {
        const r = D.rings[id];
        if (r) warn(`${r.emoji} **${r.name}**：${r.desc}`, null, 'info');
      });
    });
  }

  // ---------- 收藏图鉴：见过的遗物/锁环跨局累计 ----------
  // 记档时机放在 refreshHud：不管是祭坛、商店、跳层、事件还是回响拿到的，
  // 只要进了本局背包就自动留档——不用每个获取入口各写一遍。
  let collectSig = null;
  function rememberCollection(s) {
    if (!s) return;
    const owned = RELIC_ORDER.filter((id) => s.flags['relic_' + id]).join(',');
    const rings = Engine.rings().join(',');
    const sig = owned + '|' + rings;
    if (sig === collectSig) return; // 没变化就不写盘
    collectSig = sig;
    // 本局首次收录的，记一笔到 s.flags.collectNew —— 结算页写「本局新收录 X 件」，
    // 把「再玩一局」的动机从「通关」扩到「集齐图鉴」。
    const fresh = [];
    RELIC_ORDER.forEach((id) => {
      if (!s.flags['relic_' + id]) return;
      if (Meta.seenRelic(id)) fresh.push(D.relics[id].name);
    });
    Engine.rings().forEach((id) => { if (Meta.seenRing(id)) fresh.push(D.rings[id].name); });
    if (fresh.length) {
      s.flags.collectNew = (s.flags.collectNew || []).concat(fresh);
      // 图鉴首见：延后一点再弹，别和「获得遗物」「选锁环」的即时提示抢同一秒
      const names = fresh.slice(0, 3).join('、') + (fresh.length > 3 ? ` 等 ${fresh.length} 件` : '');
      setTimeout(() => warn(`🗂 **图鉴新收录**：${names}`, null, 'info'), 900);
    }
  }

  function collectionText() {
    const mem = Meta.memory;
    const r = RELIC_ORDER.filter((id) => mem.seenRelics.indexOf(id) >= 0).length;
    const g = Object.keys(D.rings).filter((id) => mem.seenRings.indexOf(id) >= 0).length;
    return `遗物 ${r}/${RELIC_ORDER.length} · 锁环 ${g}/${Object.keys(D.rings).length}`;
  }
  // 行李堆随机池：from 带「随机」的遗物，一局只能见到三件里的三件，集齐靠多局碰
  const RANDOM_POOL = Object.keys(D.relics).filter((id) => (D.relics[id].from || '').indexOf('随机') >= 0);

  // 图鉴还差几件（遗物按全表算，锁环按数据表算）
  function collectionRemain() {
    const mem = Meta.memory;
    const r = RELIC_ORDER.filter((id) => mem.seenRelics.indexOf(id) >= 0).length;
    const g = Object.keys(D.rings).filter((id) => mem.seenRings.indexOf(id) >= 0).length;
    return (RELIC_ORDER.length - r) + (Object.keys(D.rings).length - g);
  }

  // 构筑档案：从 ringStats 里算「最常用的三枚」与「胜率最高的一枚」——
  // 玩家能看出自己偏爱什么、什么真的带得动，也给后续调平衡留真实样本。
  // 判据（选过至少一枚）只写这一处：下面「两块都是空」的合并与单块空态都读它，
  // 分开写两份，迟早一块判空、另一块判非空。
  function ringPickStats() {
    const mem = Meta.memory;
    return Object.keys(D.rings)
      .map((id) => {
        const st = mem.ringStats[id] || { picks: 0, wins: 0 };
        return { id, name: D.rings[id].name, emoji: D.rings[id].emoji, picks: st.picks, wins: st.wins };
      })
      .filter((r) => r.picks > 0);
  }
  function marginTotal() {
    const mc = Meta.memory.marginCounts || {};
    return ['S', 'A', 'B', 'C'].reduce((n, g) => n + (mc[g] || 0), 0);
  }
  // 「锁环从哪来」这件事在图鉴里有两处要说（单块空态 / 两块都空时的合并句），
  // 所以话只写这一句、两处都引它——拆成两份措辞，改一处忘另一处，玩家读到的是两种规矩。
  const RING_SRC_LINE = '打完章末的锁匠，会有三枚让你挑。';
  function ringStatBoard() {
    const all = ringPickStats();
    if (!all.length) {
      return '<div class="col-stat"><p class="col-group-title">构 筑 档 案</p>'
        + '<p class="cs-empty">还没选过锁环。' + RING_SRC_LINE + '</p></div>';
    }
    const totalPicks = all.reduce((a, r) => a + r.picks, 0);
    const totalWins = all.reduce((a, r) => a + r.wins, 0);
    const top = all.slice().sort((a, b) => b.picks - a.picks || b.wins - a.wins).slice(0, 3);
    // 胜率榜要求至少选过 2 次，避免「选 1 通 1 = 100%」的噪声
    const best = all.filter((r) => r.picks >= 2)
      .sort((a, b) => (b.wins / b.picks) - (a.wins / a.picks) || b.picks - a.picks)[0];
    return '<div class="col-stat"><p class="col-group-title">构 筑 档 案 · 共选 ' + totalPicks + ' 次</p>'
      + '<div class="col-stat-row"><span class="cs-label">最常用</span>'
      + top.map((t) => `<em>${t.emoji} ${t.name} <b>${t.picks}</b> 次</em>`).join('')
      + '</div>'
      + (best
        ? `<div class="col-stat-row"><span class="cs-label">胜率最高</span><em>${best.emoji} ${best.name} <b>${Math.round(best.wins / best.picks * 100)}%</b>（${best.wins}/${best.picks} 场通关）</em></div>`
        : '<div class="col-stat-row"><span class="cs-label">胜率最高</span><em class="cs-dim">同一枚至少选过两次才计入</em></div>')
      + (totalWins ? `<div class="col-stat-row"><span class="cs-label">带环通关</span><em>${totalWins} 次</em></div>` : '')
      + '</div>';
  }

  // 决战余裕档案：跨局累计 S/A/B/C，让「打得干净」成为可追的收藏项
  function marginStatBoard() {
    const mem = Meta.memory;
    const mc = mem.marginCounts || {};
    const total = marginTotal();
    if (!total) {
      return '<div class="col-stat col-margin"><p class="col-group-title">决 战 余 裕</p>'
        + '<p class="cs-empty">还没走到结局。打完碑魔剩多少血，塔会替你记着。</p></div>';
    }
    const tally = ['S', 'A', 'B', 'C'].filter((g) => mc[g])
      .map((g) => `<em class="mg-${g}">${g} <b>${mc[g]}</b> 次</em>`).join('');
    return '<div class="col-stat col-margin"><p class="col-group-title">决 战 余 裕 · 共 ' + total + ' 次结局</p>'
      + '<div class="col-stat-row"><span class="cs-label">最好</span>'
      + `<em class="mg-${mem.marginBest || 'C'}">${mem.marginBest || '—'}</em>${tally}</div>`
      + '<div class="col-stat-row"><span class="cs-label">两条路</span><em class="cs-dim">清塔攒战意（决战减伤）· 绕道省血——塔不规定你怎么走</em></div>'
      + (mc.S ? '' : `<div class="col-stat-row"><span class="cs-label">拿 S</span><em class="cs-dim">击杀攒满战意（决战减伤 ${Engine.zealFullCut()}%），或把能绕的怪全绕开</em></div>`)
      + '</div>';
  }

  // 两块统计在新玩家首开时**必然都是空的**（没选过锁环 / 没走到结局）。各占一个带边框的块时，
  // 320×480 上图鉴一打开，藏品组被推到 393px、而面板视口只有 213px ⇒ 一件藏品都看不见，
  // 先看见的是两段「还没…」。空态合并成一行：两个去处（章末锁匠给三枚 / 打完碑魔剩多少血）都留着，
  // 只去掉一份边框、一个标题、一句重复的「还没」。有任一块有数据时照旧两块分开摆。
  function statBoards() {
    if (!ringPickStats().length && !marginTotal()) {
      return '<div class="col-stat col-stat-bare"><p class="cs-empty">还没选过锁环，也还没走到结局——'
        + RING_SRC_LINE + '打完碑魔剩多少血，塔都记在这儿。</p></div>';
    }
    return ringStatBoard() + marginStatBoard();
  }

  // 成就墙：四区分组（战斗·收藏·誓约·折戟），亮卡与灰卡同网格——成就第一次有可浏览的家
  function achievementBoard() {
    const defs = Achievements.DEFS;
    const groups = [
      { title: '战 斗', test: (d) => ['first_blood', 'slayer10', 'slayer25', 'lv5', 'lv8', 'rich', 'shopper', 'keys3', 'boss', 'boss_yan', 'boss_duo', 'boss_heng', 'all_boss', 'floor12', 'dodger', 'sweeper'].indexOf(d.id) >= 0 },
      { title: '收 藏', test: (d) => ['secret1', 'secret2', 'journal', 'edge', 'edge_finish', 'heart_take', 'heart_leave', 'core', 'ring_first', 'ring_four', 'bare'].indexOf(d.id) >= 0 },
      { title: '誓 约', test: (d) => ['vow_mercy', 'vow_greed', 'vow_guard', 'vow_all', 'end_true', 'end_plain'].indexOf(d.id) >= 0 },
      { title: '折 戟', test: (d) => ['fall3', 'fall10'].indexOf(d.id) >= 0 },
    ];
    const got = (id) => Achievements.isUnlocked(id);
    let html = `<div class="col-group" id="colAch"><p class="col-group-title">成 就 · ${Achievements.count()}/${defs.length}</p>`;
    groups.forEach((g) => {
      const items = defs.filter(g.test);
      const n = items.filter((d) => got(d.id)).length;
      html += `<p class="ach-sub">${g.title} · ${n}/${items.length}</p><div class="col-grid">`;
      html += items.map((d) => `<button type="button" class="ach-card ${got(d.id) ? 'got' : 'off'}" data-ach="${d.id}" title="${d.desc}">
        <span class="cc-emoji">${got(d.id) ? d.emoji : '🔒'}</span>
        <span class="cc-name">${d.name}</span>
        <span class="cc-desc">${got(d.id) ? d.desc : '未解锁'}</span>
      </button>`).join('');
      html += '</div>';
    });
    return html + '</div>';
  }

  // 「下一件」：还没收录的东西里挑几件给玩家看（遗物优先——来源固定、可以计划）
  // 2026-12-03 04:5x：原先按 `RELIC_ORDER` 的**声明顺序**取前三，于是新档第一眼看到的是
  // 「守誓之盾（钟塔 第 8 层）」这类二十层开外的东西（当时断刃之锋那句层号还是旧世界抄件，
  // 真砖在灰塔 第 5 层，2026-12-15 已核），而就在锈塔第 4 层摊上、100 金就能买的无名之镜排在第九。
  // 推荐位给的是"最远"不是"最近"。
  // 现在按 `D.relics[].no`（最早能拿到它的进度号，只从地图/货摊现算）升序，随机池垫底。
  function collectionNext(max) {
    const mem = Meta.memory;
    const cap = max || 3;
    const pool = [];
    RELIC_ORDER.forEach((id) => {
      if (mem.seenRelics.indexOf(id) >= 0) return;
      const r = D.relics[id];
      // 2026-12-12 14:0x：`+ ' · 随缘'` 撤掉——那是第三遍说同一件事。`r.from` 自己带「随机」，
      // 卡面顶部 `#colHint` 写着「N 件在行李堆随机池，三选一随缘，多爬几局总能碰上」，
      // 而这四个字正把来路串顶到 46 字（两行装 34）⇒ 被 clamp 吃掉时先吃掉的是它。
      // 顺带删死字段 `rand`（全仓零读取：排序只看 `no` 与 `cost`）。
      pool.push({ kind: 'relic', id, name: r.name, emoji: r.emoji,
        from: r.from,
        // 0 = 没有固定来路（行李堆随机池）⇒ 垫底；同一层能拿到的几件按价钱便宜的先说
        no: r.no || 0, cost: (D.shop.find((x) => x.relic === id) || {}).price || 0 });
    });
    pool.sort((a, b) => ((a.no || 9999) - (b.no || 9999)) || (a.cost - b.cost));
    const out = pool.slice(0, cap);
    // 锁环是章末必得的（不用规划也要来），只在遗物快收齐、推荐位还空着时补上来
    for (const ch of D.chapters) {
      if (out.length >= cap) break;
      Object.keys(D.rings).filter((id) => D.rings[id].chapter === ch.id).forEach((id) => {
        if (out.length >= cap || mem.seenRings.indexOf(id) >= 0) return;
        out.push({ kind: 'ring', id, name: D.rings[id].name, emoji: D.rings[id].emoji, from: `第 ${ch.id} 章 · 锁匠倒下后的三选一` });
      });
    }
    return out;
  }

  // 详情条的进场每次换内容都要重播：同一帧里对已有 .show 的元素再 add 不会重启 CSS 动画，
  // 连点两张卡时第二张就变成硬切（中间读一次 offsetWidth 强制回流才会重新起播）。
  function replayColDetail(box) {
    box.classList.remove('show');
    void box.offsetWidth;
    box.classList.add('show');
  }

  // 遗物小传：图鉴要能重读拾取时那一段（`relicNote` 是图鉴专用的一句，`relicLore` 是拾取演出，
  // 后者有一条就取首句——七件拾取小传本来就是一句话，直接复用，不再抄第二份）
  function relicNoteOf(id) {
    if (S.relicNote && S.relicNote[id]) return S.relicNote[id];
    const l = S.relicLore && S.relicLore[id];
    if (!l || !l.length || !l[0]) return '';
    return l[0][1] || '';
  }

  // 锁环小传：与遗物同型（`ringNote` 一族一处尺子）。锁环没有「拾取演出」这张表可退，
  // 缺句就是缺句——不写兜底句，缺的那枚在图鉴里少一行，好过显示一句模板。
  function ringNoteOf(id) {
    if (S.ringNote && S.ringNote[id]) return S.ringNote[id];
    return '';
  }

  // 点卡片看详情：拿到过的给完整规则 + 来源；没拿到的给「去哪儿找」的线索
  function showColDetail(kind, id) {
    const box = $('colDetail');
    if (!box) return;
    const on = kind === 'relic'
      ? Meta.memory.seenRelics.indexOf(id) >= 0
      : Meta.memory.seenRings.indexOf(id) >= 0;
    const r = kind === 'relic' ? D.relics[id] : D.rings[id];
    if (!r) return;
    const from = kind === 'relic'
      ? (r.from || '')
      : `第 ${r.chapter} 章 · 锁匠倒下后的三选一`;
    // 小传只在「已经拿到过」的藏品上出现：没拿到的卡片不能先把叙事碎片剧透掉
    const lore = on ? (kind === 'relic' ? relicNoteOf(id) : ringNoteOf(id)) : '';
    box.innerHTML = `<span class="cd-emoji">${on ? r.emoji : '❔'}</span>
      <div class="cd-main"><b>${r.name}${on ? '' : ' · 未获得'}</b><span class="cd-desc"></span></div>
      <span class="cd-from">${from}</span>
      ${lore ? '<span class="cd-lore"></span>' : ''}`;
    // 描述走富文本：以后有人在 desc 里写 **重点** 也不会把星号原样漏出来
    renderRich(box.querySelector('.cd-desc'), on ? r.desc : '还没拿到过——先照着下面的线索去试试。');
    // 小传：拾取时那一刻播过的叙事碎片，在图鉴里要能重读（`relicNote` 优先，没有就退回 `relicLore` 首句）
    if (lore) renderRich(box.querySelector('.cd-lore'), lore);
    replayColDetail(box);
    // 同一张卡再点一次收起；点别处也收起
    box._id = kind + ':' + id;
  }

  // 2026-12-01 22:0x：详情条一进流，`#colBody` 就被 flex 压矮，被点的那张卡常正好落到新的
  // 视口下沿之外（15:0x 实拍：卡名还在、描述被切半行；能自己滑，所以不是卡死）。
  // 这里把卡「就地拉到可见」。手算 scrollTop 而不调 scrollIntoView：面板本身短，要一按到位
  // （同上面 `colJump` 的写法），也免得 scrollIntoView 连带把整页/弹层滚一下。
  function keepCardVisible(area, card) {
    if (!area || !card || !area.contains(card)) return;
    const box = area.getBoundingClientRect();
    const t = card.getBoundingClientRect();
    if (t.bottom > box.bottom - 4) area.scrollTop += t.bottom - box.bottom + 4;
    else if (t.top < box.top + 4) area.scrollTop += t.top - box.top - 4;
  }

  function openCollection() {
    const mem = Meta.memory;
    const card = (kind, id, r, on, extraCls) => `<button type="button" class="col-card ${on ? 'got' : 'off'}${extraCls ? ' ' + extraCls : ''}" data-kind="${kind}" data-id="${id}">
      <span class="cc-emoji">${on ? r.emoji : '❔'}</span>
      <span class="cc-name">${r.name}</span>
      <span class="cc-desc">${on ? r.desc : '未获得'}</span>
    </button>`;
    const next = collectionNext(3);
    let html = next.length
      ? '<div class="col-next"><p class="col-group-title">下 一 件</p><div class="col-next-row">'
        + next.map((n) => `<button type="button" class="col-next-chip" data-kind="${n.kind}" data-id="${n.id}">
            <span class="cn-emoji">${n.emoji}</span><span class="cn-name">${n.name}</span>
            <em class="cn-from">${n.from}</em></button>`).join('')
        + '</div></div>'
      : '';
    // 分区跳转签：图鉴变长后（成就墙垫底）给两个锚点，一键到藏品或成就——
    // 没有它，想看成就要从头滑到底（焦点 B 二轮实测 1973px）。
    // 2026-12-03 02:2x 挪到统计块**之上**：跳转签原先是「已经站在藏品组门口」，
    // 按下去等于没动；而首开时它排在两段空态之后，320×480 上面板视口只有 213px，
    // 连这两个锚点都在屏幕外——图鉴的导航反过来藏在图鉴的尾巴里。
    html += `<div class="col-jump">
      <button type="button" class="col-jump-btn" data-jump="relics">藏品</button>
      <button type="button" class="col-jump-btn" data-jump="ach">成就</button>
    </div>`;
    html += statBoards();
    html += '<div class="col-group" id="colRelics"><p class="col-group-title">遗 物 · '
      + RELIC_ORDER.filter((id) => mem.seenRelics.indexOf(id) >= 0).length + '/' + RELIC_ORDER.length
      + '</p><div class="col-grid">';
    html += RELIC_ORDER.map((id) => card('relic', id, D.relics[id], mem.seenRelics.indexOf(id) >= 0)).join('');
    html += '</div></div>';
    D.chapters.forEach((ch) => {
      const ids = Object.keys(D.rings).filter((id) => D.rings[id].chapter === ch.id);
      const got = ids.filter((id) => mem.seenRings.indexOf(id) >= 0).length;
      html += `<div class="col-group"><p class="col-group-title">${ch.title} · ${got}/${ids.length}</p><div class="col-grid">`;
      html += ids.map((id) => {
        const st = Meta.ringStat(id);
        const use = st && st.picks ? `<em class="cc-use">选 ${st.picks}${st.wins ? ` · 通 ${st.wins}` : ''}</em>` : '';
        return card('ring', id, D.rings[id], mem.seenRings.indexOf(id) >= 0, 'ring').replace('</button>', use + '</button>');
      }).join('');
      html += '</div></div>';
    });
    // 成就墙垫底：藏品是图鉴主体（查进度第一眼要看遗物/锁环），成就属收藏附页——
    // 插在遗物前会把遗物组推到 1600px 外，每次查藏品都要滑过整面成就卡（焦点 B 实测 374→1671px）
    html += achievementBoard();
    el.colBody.innerHTML = html;
    // 跳转签：平滑滚到对应分区（body 是滚动容器）
    el.colBody.querySelectorAll('.col-jump-btn').forEach((b) => {
      b.addEventListener('click', () => {
        const target = b.dataset.jump === 'relics'
          ? el.colBody.querySelector('#colRelics')
          : el.colBody.querySelector('#colAch');
        if (!target) return;
        const box = el.colBody.getBoundingClientRect();
        const t = target.getBoundingClientRect();
        // 瞬时跳（不用 smooth）：面板本身短，一按到位更跟手，也免掉无头回归里异步滚动的时序依赖
        el.colBody.scrollTop = el.colBody.scrollTop + (t.top - box.top) - 4;
        Sound.play('talk');
      });
    });
    el.colBody.querySelectorAll('.col-card, .col-next-chip').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.kind + ':' + b.dataset.id;
        const box = $('colDetail');
        if (box && box.classList.contains('show') && box._id === key) { box.classList.remove('show'); return; }
        showColDetail(b.dataset.kind, b.dataset.id);
        keepCardVisible(el.colBody, b);
        Sound.play('talk');
      });
    });
    // 成就卡点击 → 详情条复用：亮卡给完整描述，灰卡给解锁条件（desc 即条件）
    el.colBody.querySelectorAll('.ach-card').forEach((b) => {
      b.addEventListener('click', () => {
        const def = Achievements.DEFS.find((d) => d.id === b.dataset.ach);
        if (!def) return;
        const on = Achievements.isUnlocked(def.id);
        const box = $('colDetail');
        if (!box) return;
        const key = 'ach:' + def.id;
        if (box.classList.contains('show') && box._id === key) { box.classList.remove('show'); return; }
        box.innerHTML = `<span class="cd-emoji">${on ? def.emoji : '🔒'}</span>
          <div class="cd-main"><b>${def.name}${on ? '' : ' · 未解锁'}</b><span class="cd-desc"></span></div>
          <span class="cd-from">成就</span>`;
        renderRich(box.querySelector('.cd-desc'), on ? def.desc : '还没解锁——' + def.desc);
        replayColDetail(box);
        box._id = key;
        keepCardVisible(el.colBody, b);
        Sound.play('talk');
      });
    });
    const detail = $('colDetail');
    if (detail) { detail.classList.remove('show'); detail._id = null; }
    el.colCount.textContent = collectionText();
    const remain = collectionRemain();
    const hint = $('colHint');
    if (hint) {
      if (remain <= 0) { hint.textContent = '全部集齐了。这座塔里再没有你没见过的东西。'; }
      else {
        // 剩余构成拆开说：固定来源的（可规划，下一局照着拿）与随机池的（行李堆三选一，随缘）
        const mem2 = Meta.memory;
        const randLeft = RANDOM_POOL.filter((id) => mem2.seenRelics.indexOf(id) < 0).length;
        const fixedLeft = remain - randLeft;
        hint.textContent = `还差 ${remain} 件`
          + (fixedLeft > 0 ? ` · ${fixedLeft} 件来源固定，点「下一件」照着拿` : '')
          + (randLeft > 0 ? ` · ${randLeft} 件在行李堆随机池，三选一随缘，多爬几局总能碰上` : '')
          + '。拿过一次就记进图鉴，跨局保留。';
      }
    }
    el.collectionOverlay.classList.add('show');
    Sound.play('buy');
  }
  function closeCollection() { el.collectionOverlay.classList.remove('show'); }

  // 章节主色只在这里注入一次，四章共用同一套组件
  function setChapterColor(floor) {
    const f = D.floors[floor];
    const ch = f && f.chapter ? D.chapters[f.chapter - 1] : null;
    // 矮塔没有章节，用塔自己的主色（三座塔三套温度），别让它们都落回同一个金色
    const tw = D.towerOf(floor);
    const root = document.documentElement.style;
    root.setProperty('--chapter', ch ? ch.color : (tw.main ? D.PALETTE.gold : tw.color));
    root.setProperty('--chapter-soft', ch ? ch.accent : (tw.main ? 'rgba(232,196,106,0.20)' : tw.accent));
  }

  // 顶栏的层点只画「当前这座塔」：22 个点在 320 屏上是一条挤不下的虚线。
  // 主塔 13 个点仍按原样画（含锁芯），矮塔只画 3 个。
  let dotsTower = '';
  function buildFloorDots(floor) {
    const tw = D.towerOf(floor === undefined ? (Engine.state() ? Engine.state().floor : 0) : floor);
    if (dotsTower === tw.id) return;
    dotsTower = tw.id;
    el.floorDots.innerHTML = tw.floors.map((fi) => `<i data-ch="${D.floors[fi].chapter || 0}" title="${tw.name} · 第 ${D.floorNo(fi)} 层"></i>`).join('');
  }

  // ---------- 卡关指引：打不过时不让提示一闪而过 ----------
  // 条子一直挂到「攻击达标 / 离开本层 / 打赢」为止，随时点开听秦权把办法说完
  function showStuck(m, pred, s) {
    if (!el.stuckBar || !m) return;
    const defBreak = pred.reason === '攻击力不足，无法破防';
    const need = (m.def || 0) + 1;
    const gap = Math.max(1, need - s.atk);
    // 防御解：把「承伤降到血量线以下要多少防」也算出来，别只说一句「先变强」
    let defNeed = null;
    if (!defBreak && pred.rounds && pred.per != null && pred.per > 0) {
      // 每回合被打 pred.per，血量 s.hp：需要 (rounds-1)*per ≤ hp → per ≤ hp/(rounds-1)
      const allowPer = Math.floor(s.hp / Math.max(1, pred.rounds - 1));
      if (pred.per > allowPer) defNeed = { from: s.def, to: s.def + (pred.per - allowPer), per: pred.per, allowPer };
    }
    // 「防御加 N 点就够」得说得出要花多少钱——**别在注释里报一个固定价**：
    // 12-02 那句「护甲 140／差 6 点＝3 次＝540 金」现在已经是假话（价随层数 / 誓约 / 让价浮动，
    // 兜里 300 金够不够要看在哪一层），照它算会得出旧结论。活价只有一个来源：下一行的 `shopStep('def')`。
    // 点数向上取整到「买得成的整数次」：差 5 点也只能 +2/+2/+2，报 5 会让玩家以为买到 5 就够。
    const defStep = shopStep('def', 2);
    // 攻击步长同理：卡关条那句「一次 +N 攻」是玩家换算「还差几点＝买几次＝多少钱」的乘数，
    // 写死一个数就是第二份抄件（见 shopStep 上方的账）。
    const atkStep = shopStep('atk', 1);
    const defGapRaw = defNeed ? defNeed.to - defNeed.from : 0;
    const defGap = defGapRaw ? Math.ceil(defGapRaw / defStep) * defStep : 0;
    const defCost = defGap ? Engine.trainCost('def', defGap / defStep) : 0;
    // 指路落点必须**现在走得到**（2026-12-12 用户报障「第三层第一只怪就打不过，精灵还让我去第三层拿东西」）：
    // 最近的那台秤往往就在那只打不过的怪后面——锈塔第 3 层入口不打架只剩 6 格可走，秤在对面，
    // 台词却写着「第 3 层旧秤上有护甲」。指过去等于让玩家再撞一次同一只怪。
    const spot = stallSpotInTower(s.floor, defBreak ? 'atk' : 'def');
    const vars = { need, atk: s.atk, gap, atkStep, dmg: View.hpInt(pred.damage || 0), hp: View.hpInt(s.hp),
      monster: m.name,
      // 矮塔台词里的「回第几层的旧秤」——写死「第 2 层」会把玩家指到一层空屋（见 stallFloorInTower）；
      // 够不着时给 0：Far 那版台词不报层号，宁可不说，也不许报一个玩家过不去的数。
      stall: spot.reach ? D.floorNo(spot.fi) : 0,
      // 够不着那一版（stuck*TowerFar）说的是「升级本身能补什么」：步长只许从 D.growth 取，
      // 文案里写死 +1/+3 就是第二份抄件（同 shopStep 那条账）。
      growAtk: D.growth.atk, growHp: D.growth.maxHp,
      defNow: s.def, defGap, defGapRaw, defCost, per: pred.per || 0, rounds: pred.rounds || 0 };
    const key = defBreak ? 'stuckDef' : 'stuckHp';
    // 矮塔里没有秦权的摊子：照原话说「我这摊上买训练」「先清怪攒钱」——
    // 前半句在那儿没人接，后半句也走不通（矮塔零商店、金币无出口）。
    // 换成长明，说三件在塔里真做得到的事：往下走清没打的怪、退到门厅踩塔门出去、看清战前记忆。
    const inTower = !D.towerOf(s.floor).main;
    const speaker = inTower ? '精灵' : '掌柜';
    // 够不着就走「Far」那一版台词：不许把玩家指去他现在过不去的那台秤（见 stallSpotInTower）
    const lineKey = inTower ? key + 'Tower' + (spot.reach ? '' : 'Far') : key;
    // 还没学格挡时，把「学格挡」作为第三个解法一起给出——尤其血量型卡关。
    // 2026-11-24：第一层不再提格挡（用户要求）——那时玩家连盾谱都没见过，
    // 说「学了能省三成血」只是让他去记一个当层用不上的词。从第 2 层起才提。
    const blockTip = !s.flags.hasBlock && s.floor >= 1 && D.blockSourceInTower(s.floor).kind !== 'none';
    // 卡关条也要有说话人：无主语的「卡在沈砚这儿？」会被读成怪自己开口（2026-11-20 用户反馈）。
    // 主塔里诊断数字归秦权（他是管账的），矮塔里没人管账 ⇒ 换长明，与点开后的对白同一个说话人。
    // 卡关条也走同一道门（2026-12-14）：没有镜子就只说「打不过 / 打不动」，
    // 不替玩家报「掉多少、差几点攻、再加多少防」——那三笔正是镜子卖的东西。
    const known = foeInfoKnown(s);
    renderRich(el.stuckText, !known
      ? (defBreak
        ? `${speaker} · 卡在${m.name}这儿：现在打不动它（你的攻不够）`
        : `${speaker} · 这一战现在撑不住（你只有 **${vars.hp}** 血）`)
      : defBreak
        ? `${speaker} · 卡在${m.name}这儿？攻击还差 **${gap}** 点（要 ≥ **${need}**）`
        // 2026-12-16 19:0x（加练 游戏性 焦点A · 320×568 实拍）：「防御再加 N 就能扛住」原来排在
        // 掉血/现有血之后，画布窄屏折不下时先被「…」切掉的正是它（玩家最需要的那一步）。
        // 改成**能做的那一步先说**，威胁与现状随后；无防差时与旧句逐字相同。
        // 尾句同时压短两字（「学了…能省下」→「学会…省」）：320×568 两行正好从「省下…」变成整句收住。
        : `${speaker} · ${defNeed ? `防御再加 **${defGap}** 就能扛住 · ` : ''}这一战预计掉 **${vars.dmg}** 血，你只有 **${vars.hp}**${blockTip ? ' · 学会**格挡**省三成血' : ''}`);
    el.stuckBar.hidden = false;
    // key 仍然是 stuckDef/stuckHp（商店面板按它判「买几次攻能过」），换说话人只动 lineKey
    stuckInfo = { key, lineKey, vars, floor: s.floor, monster: m.name, blockTip };
    renderStuckAd();
    const now = Date.now();
    if (now - stuckSayAt > 12000) {
      stuckSayAt = now;
      if (blockTip && Tips.mark('stuckblock')) {
        // 落点现算（`blockWhereText`）：这句原来写死「第 2 层有半部盾谱，或去第 4 层找掌柜买」，
        // 而锈塔那台旧秤并不卖盾谱——玩家照字面走到第 4 层会发现白跑一趟。
        say([['精灵', `这一战有点疼。你**还没学格挡**——${blockWhereText(s.floor)}。学会后每层能挡一次。`, 'calm']]);
      } else sayHint(lineKey, vars);
    }
  }
  function clearStuck() {
    if (el.stuckBar) el.stuckBar.hidden = true;
    // 卡关条收起来，「借一把力」跟着收：它是卡关条的一部分，不是常驻按钮。
    if (el.sbAdBtn) el.sbAdBtn.hidden = true;
    closeAidSheet();
    stuckInfo = null;
  }

  // ---------- 低血急救广告位（firstaid，2026-12-15 用户定；同日改为「精灵开口 + 对话里选」） ----------
  // 规则：血 < 10 有机会看一次；血 < 5 再看一次；**一天不超过 2 次**（每日量在 ads.js 的 SLOTS.firstaid）。
  // 形态：**由精灵在对白里开口**，把那句「看广告还是接着走」交给玩家选（用户 12-15 明确要求：
  //      「有相应的提示，是由精灵跳出来对话，然后可以选择看广告的」）——不再用顶栏那根条。
  // 触发点是血量不是死亡 ⇒ 它是「还没倒先拉一把」：看完把血补到 20（定值，不写百分比——
  // 12-14 刚定过口径：血无上限后百分比没有对象；且开局 maxHp 只有 22，四成＝9 等于没回血）。
  // **不重置本层**（复活那条才走 restoreFloor）。两次的闸记在 flags.firstAid，跨层不清、换塔清。
  // 同一门槛只问一次（flags.firstAidOffer 记已问过的档）；玩家说「不看了」本局不再问（flags.firstAidNo）。
  // 没接 SDK 时（Ads.available() 为假）精灵根本不开口——线上零变化。
  const FIRST_AID_HP = 20;   // 看完回到多少血（定值：不写百分比）
  function playFirstAidAd() {
    Ads.show('firstaid', (ok, why) => {
      if (!ok) {
        warn(why === 'unfilled' ? '这会儿没有视频可放——先往下走。' : '视频没看完，这次不算。');
        return;
      }
      const s2 = Engine.state();
      if (!s2 || s2.over) return;
      if (s2.hp < FIRST_AID_HP) s2.hp = FIRST_AID_HP;
      s2.flags.firstAid = (s2.flags.firstAid | 0) + 1;
      Ads.spend('firstaid');
      Engine.save();
      refreshHud();
      log(`视频看完了——血回到 ${Math.round(s2.hp)}，接着走。`, 'good');
    });
  }
  function refreshFirstAid() {
    const s = Engine.state();
    if (!s || s.over || !window.Ads || !Ads.available()) return;
    if (!Ads.ready || !Ads.ready('firstaid') || Ads.left('firstaid') <= 0) return;
    if (s.flags.firstAidNo) return;
    const used = s.flags.firstAid | 0;
    const stage = (used === 0 && s.hp < 10) ? '10' : (used === 1 && s.hp < 5) ? '5' : '';
    if (!stage) return;
    const offered = String(s.flags.firstAidOffer || '');
    if (offered.indexOf(stage + ',') >= 0) return;
    s.flags.firstAidOffer = offered + stage + ',';
    const hp = Math.round(s.hp);
    const line = stage === '10'
      ? `血只剩 ${hp} 了。我这儿还能求来一段视频的护持——看完回到 ${FIRST_AID_HP} 血。要不要？`
      : `又只剩 ${hp} 了……还能求一次护持，看完回到 ${FIRST_AID_HP} 血。还要吗？`;
    say([['精灵', line, 'calm']], {
      autoMs: 0, cue: '',
      choices: [
        { id: 'ad', label: `📺 看一段 · 回到 ${FIRST_AID_HP} 血`, onPick: () => playFirstAidAd() },
        { id: 'no', label: '不看了，接着走', plain: true, decline: true,
          onPick: () => { const st = Engine.state(); if (st) st.flags.firstAidNo = 1; } },
      ],
    });
  }

  // ---------- 卡关条上的广告位（aid）：打不过的那一刻，借一把力 / 赊一笔 ----------
  // 这是全部广告位里唯一碰属性的，所以三道闸都写在这儿：
  //   ① 只在卡关条挂着的时候（＝撞怪打不过那一刻）出现，别处一概没有；
  //   ② 「借一臂」只在**差这 1 点**时给（gap===1 / defGapRaw===1）：借完刚好够，玩家一眼看得懂这笔账。
  //      差 3 点还摆一个 +1 的按钮，等于收一段视频换一句「还是打不过」——那不叫广告位，那叫骗；
  //   ③ 借来的力**只在这一层**（engine.clearBorrow 在进层/跳层/换塔/复活时还回去），
  //      每层一次、每日三次（每日量在 ads.js）。永久 +1 若每天领三次，一个月 30 点，成长曲线会被广告推平。
  // 金币那一路与商店的 supply 是同一个思路：够补一件小货，不够堆出一套攻防。
  function aidGold(floor) { return Math.min(60, 25 + 2 * D.progressNo(floor)); }

  // 此刻有哪几样可借（空数组 ⇒ 按钮根本不出现，H5 与小游戏的判据都读这一个函数）
  function aidOffers() {
    const out = [];
    if (!window.Ads || !Ads.available() || !stuckInfo) return out;
    if (!Ads.ready('aid')) return out;
    const s = Engine.state();
    if (!s) return out;
    // 这一层借过（借力与赊金共用一个「每层一次」）：换一层才重新有货。
    // 标记落在 flags 里，复活（restoreFloor）时 ad* 前缀被 reviveFromAd 原样保留 ⇒ 同层刷不出第二次。
    if (s.flags['adAid_f' + s.floor]) return out;
    const left = Ads.left('aid');
    if (left <= 0) return out;
    const v = stuckInfo.vars || {};
    if (stuckInfo.key === 'stuckDef' && (v.gap | 0) === 1) {
      out.push({ id: 'atk', kind: 'atk', title: '借一臂', amount: '攻击 +1',
        note: `借完刚好破得了防 · 只在这一层 · 今日还剩 ${left} 次` });
    }
    if (stuckInfo.key !== 'stuckDef' && (v.defGapRaw | 0) === 1) {
      out.push({ id: 'def', kind: 'def', title: '借一臂', amount: '防御 +1',
        note: `借完刚好扛得住 · 只在这一层 · 今日还剩 ${left} 次` });
    }
    out.push({ id: 'gold', kind: 'gold', title: '赊一笔', amount: `${aidGold(s.floor)} 金`,
      note: `到手就能去秤上买 · 只在这一层 · 今日还剩 ${left} 次` });
    return out;
  }

  function renderStuckAd() {
    if (!el.sbAdBtn) return;
    const offers = aidOffers();
    el.sbAdBtn.hidden = offers.length === 0;
  }

  function closeAidSheet() {
    if (el.adAidOverlay) el.adAidOverlay.classList.remove('show');
  }

  function openAidSheet() {
    const offers = aidOffers();
    if (!offers.length || !el.adAidOverlay || !el.adAidOpts) return;
    el.adAidOpts.innerHTML = '';
    offers.forEach((o) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ad-aid-opt';
      b.dataset.aid = o.id;
      b.innerHTML = `📺 ${o.title} · <b>${o.amount}</b><small>${o.note}</small>`;
      // 用 addEventListener 而不是 onclick：小游戏的 DOM shim 只派发 addEventListener 注册的回调，
      // onclick 在那里是死字段（点了没反应，画面上什么都看不出）。
      b.addEventListener('click', () => takeAid(b, o));
      el.adAidOpts.appendChild(b);
    });
    el.adAidOverlay.classList.add('show');
  }

  function takeAid(btn, offer) {
    if (btn.disabled) return;
    const opts = el.adAidOpts ? el.adAidOpts.querySelectorAll('.ad-aid-opt') : [];
    for (let i = 0; i < opts.length; i++) opts[i].disabled = true;
    btn.innerHTML = '视频播放中…';
    Ads.show('aid', (ok, why) => {
      const s = Engine.state();
      if (!ok || !s) {
        // 没看完 / 这会儿没货：一律回到原样，不扣次数、不扣资源（见 ads.js 第④条地基）。
        closeAidSheet();
        openAidSheet();
        warn(why === 'unfilled'
          ? '这会儿没有视频可放——这一下还是得自己想办法。'
          : '视频没看完，这次不算。', null, 'info');
        return;
      }
      Ads.spend('aid');
      s.flags['adAid_f' + s.floor] = true;
      s.flags.adsUsed = (s.flags.adsUsed || 0) + 1;
      closeAidSheet();
      if (offer.kind === 'gold') {
        const g = aidGold(s.floor);
        s.gold += g;
        Engine.save();
        Sound.play('buy');
        log(`赊到 **${g} 金**——记在这一层，出层前还。`, 'gold');
        refreshHud();
        // 这一层已经借过 ⇒ 入口要当场收掉（不重算的话按钮会一直挂在那儿，点了没反应）
        renderStuckAd();
        return;
      }
      const r = Engine.borrowStat(offer.kind);
      if (!r) return;
      Engine.save();
      Sound.play('level');
      log(`借来的力就在这一层：**${offer.kind === 'atk' ? '攻击' : '防御'} +1**（走出这层就还回去）。`, 'gold');
      refreshHud();
      renderStuckAd();
    });
  }

  let heroMood = '';
  // 「血薄了」这条事实只有一个阈值：血条脉动、立绘转 sad、状态句「快撑不住了」全读它。
  // 此前是三处各写各的（血条 25 / 立绘 30 / 状态句 30）⇒ 26% 时血条还是常态色、文字已经喊救命，
  // 玩家学到的是「这条文案不准」（2026-12-02 换视角诊断，视角＝第 17 层那一刻：sim 全清最深处 5/2590）。
  // 取 30 而不是 25：脉动是最响的那档信号，宁可早一格响，也不能让它比文字晚。
  const HP_LOW = Math.round((D.hpLowShare || 0.3) * 100);
  // 战斗演出最后一帧的「预览血」：把 HUD 当场拉到这一战结束后的值。
  // 为什么不直接等 Engine.fight：结算在面板收起之后才发生，那 370ms 里
  // 顶栏还挂着开战前的满血、面板已经写着残血——用户看到的就是「1 血还在打，跟无敌一样」。
  function previewHudHp(v) {
    const s = Engine.state();
    if (!s) return;
    // 2026-12-12 17:0x：分母改「本局峰值」（Engine.hpRef）——maxHp 换塔会缩回该塔起始值，
    // 而血随身带着，按它算比例恒 >100%（血条永远满格、低血永不报警）。
    const maxHp = Engine.hpRef ? Engine.hpRef() : (s.maxHp || Math.max(s.hp, 1));
    // 2026-12-11 取消生命上限：血没有天花板，HUD 只报当前血量（血条按本局峰值算比例）
    const hp = Math.max(0, Math.round(v));    const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    $('hpBar').style.width = pct + '%';
    el.hpGhost.style.transition = 'none';
    el.hpGhost.style.width = pct + '%';
    $('hpText').textContent = `${hp}`;
    $('hpBar').parentElement.classList.toggle('low', pct <= HP_LOW);
    const hs = $('heroState');
    if (hs) hs.textContent = hp <= 0 ? '倒下了' : pct <= HP_LOW ? '快撑不住了' : pct <= 60 ? '带着伤' : '还有余力';
  }
  function refreshHud() {
    const s = Engine.state();
    if (!s) return;
    try { refreshFirstAid(); } catch (e) {}
    if (stuckInfo && (stuckInfo.floor !== s.floor ||
        (stuckInfo.key === 'stuckDef' && s.atk >= stuckInfo.vars.need))) clearStuck();
    const next = Engine.nextLevelExp();
    const maxHp = Engine.hpRef ? Engine.hpRef() : (s.maxHp || Math.max(s.hp, 1000));
    const pct = Math.max(0, Math.min(100, (s.hp / maxHp) * 100));
    const wrap = $('hpBar').parentElement;
    $('hpBar').style.width = pct + '%';
    if (pct > lastPct) {
      // 回血：残影直接跟上，不拖影
      el.hpGhost.style.transition = 'none';
      el.hpGhost.style.width = pct + '%';
      requestAnimationFrame(() => { el.hpGhost.style.transition = ''; });
    } else {
      el.hpGhost.style.width = pct + '%';
    }
    lastPct = pct;
    $('hpText').textContent = `${Math.max(0, Math.round(s.hp))}`;
    wrap.classList.toggle('low', pct <= HP_LOW);
    // 矮塔的层名本身已经带塔名（「锈塔 · 门厅」），这里不再前置一次塔名——否则读成「锈塔 · 第 1 层 · 锈塔 · 门厅」
    el.floorName.textContent = `第 ${D.floorNo(s.floor)} 层 · ${D.floors[s.floor].name}`;
    // 主角卡：立绘只换情绪，切层/掉血才重算 SVG；情绪同时给一句人话状态。
    // 2026-11-24 用户报障：这里原来画的是「长明」——玩家一进塔就变成了守塔人。
    // 玩家是勇者（第九十九位），顶栏立绘必须是他自己：勇者专属剪影，金瞳 + 斜挎剑。
    const heroMoodNow = pct <= HP_LOW ? 'sad' : pct <= 60 ? 'tired' : floorBossAlive(s) ? 'firm' : 'calm';
    if (heroMoodNow !== heroMood) {
      heroMood = heroMoodNow;
      const hp = $('heroPortrait');
      if (hp && window.Portraits) hp.innerHTML = Portraits.render('勇者', heroMoodNow);
    }
    const hs = $('heroState');
    if (hs) {
      hs.textContent = pct <= HP_LOW ? '快撑不住了'
        : pct <= 60 ? '带着伤'
          : pct >= 99 ? '状态完好'
            : '还有余力';
    }
    el.statAtk.textContent = s.atk;
    el.statDef.textContent = s.def;
    el.statGold.textContent = s.gold;
    el.statLv.textContent = 'Lv.' + s.level;
    // 经验进度收进 hover 提示：顶栏少一个常驻数字，想知道差多少时悬停等级即可
    el.statLv.title = next ? `经验 ${s.exp}/${next}` : `经验 ${s.exp} · 已满级`;
    el.statLv.parentElement.title = el.statLv.title;
    el.keyY.textContent = s.keys.y;
    el.keyR.textContent = s.keys.r;
    $('btnCodex').style.display = s.flags.codex ? '' : 'none';
    // 战备罗盘：持有才出现的右侧开关（撞怪自动打法的唯一入口）
    syncAutoPrep(s);

    buildFloorDots(s.floor);
    const twDots = D.towerOf(s.floor);
    const local = s.floor - twDots.floors[0];
    Array.from(el.floorDots.children).forEach((d, i) => {
      d.className = i === local ? 'now' : i < local ? 'done' : '';
    });
    renderRelicRow(s);
    renderRingRow(s);
    rememberCollection(s);
    setChapterColor(s.floor);

    if (el.vowTag) {
      const v = D.vows[s.flags.vow] || D.vows.none;
      el.vowTag.hidden = v.name === '不立誓';
      el.vowTag.textContent = v.tag;
      el.vowTag.title = `${v.name}：${v.desc}`;
    }
    if (el.blockPip) {
      const owned = !!(s.flags.hasBlock);
      el.blockPip.style.display = owned ? '' : 'none';
      if (owned) {
        const left = Engine.blockLeft();
        const used = left <= 0;
        const limit = Engine.blockLimit();
        el.blockPip.classList.toggle('used', used);
        // 双挡之环把每层两次写在盾牌上：不然玩家会以为「一次已经用掉了」
        el.blockPip.classList.toggle('twice', limit > 1);
        el.blockPip.textContent = limit > 1 ? `🛡${left}` : '🛡';
        el.blockPip.title = blockSay(s);
      }
    }
    // 🛡 是 HUD 五枚徽记里最后一颗没有点开通道的（2026-12-04 02:xx 收口）：🧭/🗡️/🎯/💀 四颗
    // 点一下都会把含义念进提示条，只有它「点了什么都不发生」——而它恰恰是最需要解释的一颗
    // （「🛡1」这个 1 是什么意思，新玩家猜不出来）。句子与 title 同一个来源（`blockSay`），
    // 只是 `brief` 版去掉「摊位在第几层」那半句：提示条只有一行，塞不下整句。
    if (el.blockPip && !el.blockPip._tipBound) {
      el.blockPip._tipBound = true;
      el.blockPip.addEventListener('click', () => {
        // 状态从 `Engine.state()` 现取（`E` 是 shot.html 探针里的别名，页面里没有这个对象——
        // 第一版写成 `E.state()` 直接 ReferenceError，探针读到的是一条空提示条）
        warn('🛡 **格挡**：' + blockSay(Engine.state(), true), null, 'info');
      });
    }

    // 罗盘之环：本层还剩几件东西没捡（不进战利品统计的剧情物不算）
    if (el.compassPip) {
      // 罗盘之环与窥探之环都给这份信息（后者是它相对「只给镜子」的补偿）
      const hasCompass = Engine.hasRing('compass') || Engine.hasRing('scout2');
      el.compassPip.hidden = !hasCompass;
      if (hasCompass) {
        const left = Engine.floorPickupCount();
        el.compassPip.textContent = `🧭 ${left}`;
        el.compassPip.title = left > 0 ? `本层还有 ${left} 件东西没捡` : '这一层能捡的都捡完了';
      }
    }

    // 明镜之环：本层还剩几只怪（幽灵 NPC 不算）
    if (el.scopePip) {
      const hasScope = Engine.hasRing('scope');
      el.scopePip.hidden = !hasScope;
      if (hasScope) {
        const left = Engine.floorMonsterCount();
        el.scopePip.textContent = `🗡️ ${left}`;
        el.scopePip.title = left > 0 ? `本层还有 ${left} 只怪` : '这一层清干净了';
      }
    }
    // 触屏没有 hover：🧭/🗡️ 两个小徽记点一下念出含义（新玩家看到「🧭 3」不会知道是什么）
    if (el.compassPip && !el.compassPip._tipBound) {
      el.compassPip._tipBound = true;
      el.compassPip.addEventListener('click', () => {
        const left = Engine.floorPickupCount();
        warn(`🧭 **罗盘**：本层还有 ${left} 件东西没捡（罗盘之环 / 窥探之环给的信息）`, null, 'info');
      });
    }
    if (el.scopePip && !el.scopePip._tipBound) {
      el.scopePip._tipBound = true;
      el.scopePip.addEventListener('click', () => {
        const left = Engine.floorMonsterCount();
        warn(`🗡️ **明镜**：本层还有 ${left} 只怪没打（明镜之环给的信息）`, null, 'info');
      });
    }

    // 过手之环：战意还差几只（门槛前移到 20 / 33，最后一程的取舍靠这一格）
    if (el.zealPip) {
      const z = Engine.zealNext();
      el.zealPip.hidden = !z;
      if (z) {
        const full = z.need === 0;
        el.zealPip.classList.toggle('full', full);
        el.zealPip.textContent = full ? '🎯 满' : `🎯 ${z.kills}/${z.need}`;
        el.zealPip.title = full
          ? `战意已满：决战承伤 −${z.cut}%（${z.kills} 杀）`
          : (z.cut
            ? `再击败 ${z.need - z.kills} 只：决战承伤从 −${z.cut}% 变成 −${z.cutFull}%`
            : `再击败 ${z.need - z.kills} 只：决战承伤开始打折（−${Engine.zealCut(z.need)}%）`);
      }
    }
    if (el.zealPip && !el.zealPip._tipBound) {
      el.zealPip._tipBound = true;
      el.zealPip.addEventListener('click', () => {
        const z = Engine.zealNext();
        if (!z) return;
        // 门槛与百分比全从引擎来：过手之环的前移量（25/40 → 20/33）也只是两个 ZEAL_NEED
        const plainFull = Engine.zealNeed(false).full;
        warn(z.need === 0
          ? `🎯 **战意**：已击败 ${z.kills} 只，吃满 −${z.cut}%（过手之环把门槛从 ${plainFull} 降到 ${z.full}）`
          : `🎯 **战意**：已击败 ${z.kills} 只，再打 ${z.need - z.kills} 只到下一档（过手之环门槛 ${z.mid} / ${z.full}）`, null, 'info');
      });
    }

    // 塔顶的账（决战三章）：碑魔这一场要挨多少，开打前就能算。
    // 名墙那一层「清到什么程度」原来是凭感觉——战意看不见、碑魔多重也不知道，
    // 于是那份账只有走到最后一章才结出来，来不及回头。现在两头都是数：
    // 战意（清塔的收益）与碑魔的白打（省血的代价）摆在一起，战斗外的取舍才立得住。
    // 纯读：不参与任何计算，也不给非战斗三章添信息（开局预算不受影响）。
    // 2026-11-30 自检·条件与数值面：这一段原写下标区间 9..11——13 层世界的
    // 「第 10–12 层」。22 层扩塔时就没跟着改（那时 9..11 已是主塔第 1–3 层），46 层重排后
    // 落在灰塔·灰廊/炉口/第二只轮 ⇒ 徽记在灰塔亮着、说「碑魔白打」；真到名墙→刻名室→第四道锁
    // 那三章反而一格都没有。判据改成按数据表派生：决战三章＝塔顶（末层前一层）及其前两章。
    if (el.finalPip) {
      const topIdx = D.floors.length - 2;
      // 碑魔倒下的那一局不再出现；锁芯层（塔顶之上）是另一个战场，也不摆
      const on = s.floor >= topIdx - 2 && s.floor <= topIdx && !s.flags.finalBossKilled && !s.over && !s.won;
      const L = on ? Engine.finalLedger() : null;
      el.finalPip.hidden = !L;
      if (L) {
        const deadly = !L.wall && !L.survive;
        el.finalPip.classList.toggle('danger', deadly);
        el.finalPip.textContent = '💀 决战';
        el.finalPip.title = L.wall
          ? '攻击破不了碑魔的防——先加攻'
          : `碑魔白打 −${View.hpInt(L.white)} · 你 ${View.hpInt(L.hp)} 血${deadly ? '（撑不过）' : `（打完剩 ${View.hpInt(L.hp - L.white)}）`}`;
        // 第一次见到这一格：等楼层卡收掉后，用提示条点一句（不走对白——
        // 第 10 层入口弹全屏对白会打断玩家正在点的寻路/商店，ui-test 会直接红）
        if (Tips.mark('finalLedger')) setTimeout(() => warn(S.tips.finalLedger, 5600, 'info'), hintMs(2400));
      }
    }
    if (el.finalPip && !el.finalPip._tipBound) {
      el.finalPip._tipBound = true;
      el.finalPip.addEventListener('click', () => {
        const L = Engine.finalLedger();
        if (!L) return;
        if (L.wall) {
          warn(`💀 **塔顶的账**：以现在 ${Engine.state().atk} 点攻击，破不了碑魔的防——先把攻加上去，谈掉多少血都是空话。`);
          return;
        }
        // 「最省的一招」：只报白打会把本来能过关的人劝退——格挡能压下来，得报。
        // 缠斗不在这份账里：它多挨一轮，只会让这一场更贵（老版本「抢攻」是省血的，
        // 语义反过来之后就不该再出现在这张账单上）。
        const saves = [];
        if (L.block !== null) saves.push({ dmg: L.block, txt: '格挡' });
        saves.sort((a, b) => a.dmg - b.dmg);
        let saveTxt = '';
        if (saves.length && saves[0].dmg < L.white) {
          if (L.survive) {
            saveTxt = ` · 最省的一招：${saves[0].txt}可压到 −${View.hpInt(saves[0].dmg)}`;
          } else if (L.blockSave) {
            saveTxt = ` · **格挡能撑住**（−${View.hpInt(L.block)}）`;
          } else if (L.block !== null) {
            saveTxt = ` · 格挡也只能压到 −${View.hpInt(L.block)}，还是撑不过——先回去加攻防/补血`;
          } else {
            saveTxt = ' · 没格挡可用，这一场撑不过——先回去加攻防/补血';
          }
        }
        const fullTxt = L.toFull > 0
          ? ` · 再打 ${L.toFull} 只满战意（${L.full} 只 −${Engine.zealFullCut()}%）`
          : ` · 战意已满 −${Engine.zealFullCut()}%`;
        warn(`💀 **塔顶的账**：碑魔白打 −${View.hpInt(L.white)} · 你 ${View.hpInt(L.hp)} 血${L.survive ? `，打完剩 ${View.hpInt(L.hp - L.white)}` : '，白打撑不过'}${saveTxt}${fullTxt}`);
      });
    }

    ['statAtk', 'statDef', 'statGold'].forEach((id) => {
      const node = $(id);
      const v = node.textContent;
      if (node._last !== undefined && node._last !== v) {
        node.classList.remove('bump');
        void node.offsetWidth;
        node.classList.add('bump');
      }
      node._last = v;
    });

    if (pct <= 25 && s.hp > 0) Tips.show('low');
    // 走了一步就问一次「脚下这一格有没有两条路可选」（选路教学，只教一次，见 maybeArmPadCoach）
    maybeArmPadCoach();
    // 「中断行径」的显隐跟着走位状态走：开新局 / 换层 / 被拦下都要收掉
    syncWalkHud();
  }

  let lastPct = 100;

  function shakeHp() {
    const wrap = $('hpBar').parentElement;
    wrap.classList.remove('shake');
    void wrap.offsetWidth;
    wrap.classList.add('shake');
  }

  // ---------- 对白 ----------
  // 2026-12-03 全塔对白复核：Boss 台词里凡是「你走了多少步」这类数，一律现算。
  // 钟门（钟塔 Boss）的人物就是「数步子的人」——写死的数跟玩家真实的步数对不上，他的人物就塌了。
  // 只替换 `{steps}` 一个占位符；其他台词原样返回。
  function bossScript(key, st) {
    const script = S[key];
    if (!script || !st) return script || 'boss';
    const steps = String(st.steps || 0);
    return script.map((row) => {
      if (!Array.isArray(row)) return typeof row === 'string' ? row.replace(/\{steps\}/g, steps) : row;
      return row.map((cell, i) => (i === 1 && typeof cell === 'string'
        ? cell.replace(/\{steps\}/g, steps)
        : cell));
    });
  }

  function playStory(key, cb, cue, variant, opts) {
    // 对白期间画面暂停重绘，这里先补一帧，避免遮罩后面是空画布
    if (Engine.state() && !covered()) Renderer.drawSafe(Engine.state());
    const script = Array.isArray(key) ? key : S[key];
    if (!script) { if (cb) cb(); return; }
    const stStory = Engine.state();
    // 序章那四幕发生在 enterFloor 之前，此刻还没有楼层和声——旧版在这里是彻底静音，
    // 玩家听到的「开局对白」实际是下一层才起来的动机。这里补一层极淡的和声垫：
    // 只有剧情脚本（不是数组形式的提示对白）才起，免得每次提示条都带一段音乐进来。
    if (!Array.isArray(key) && stStory) Sound.setPad(stStory.floor);
    Sound.duck(true);
    const lines = script.map((row) => {
      if (Array.isArray(row)) return { who: row[0] || '', text: row[1] || '', mood: row[2] || '' };
      return { who: '', text: String(row), mood: '' };
    });
    // 新对白打断旧对白时，旧回调不能丢——不然「商店对白 → openShop」这类链
    // 被后来的提示对白覆盖后，商店永远不弹（玩家看到的就是'点完对话卡住'）。
    // 旧 cb 挂到新对白的 finally 链上，关闭时依次执行。
    const prevCb = typing && typing.cb;
    const chainedCb = cb || prevCb
      ? () => {
          if (cb) cb();
          if (prevCb) prevCb();
        }
      : null;
    // floor 一并带进 typing：对白背景由它挑（js/backdrops.js）。数组脚本（提示对白）没有 key，
    // 但仍然要有「这一层的背景」——所以 floor 不跟着 key 一起置空。
    const stNow = window.Engine && Engine.state ? Engine.state() : null;
    typing = {
      lines, idx: 0, cb: chainedCb, cue: cue || '', variant: variant || null,
      key: Array.isArray(key) ? null : key,
      floor: stNow ? stNow.floor : null,
      // inmap：画面内小对话（2026-11-30 长公主）。不铺全屏背景、不打 0.78 暗幕，
      // 只把对话框压在底部——玩家仍然看得见站在道心的那个人，像魔塔 24 层的精灵。
      inmap: !!(opts && opts.inmap),
      // 背景锁（2026-12-04 用户口径：一段对话固定一张图，只有说话的人变了才换）：
      // 旧实现按句级取景表逐句换图，A→B→A 的乒乓每句都重播一次淡入，
      // 读起来就是「点一下图闪一下」。说话人不变时沿用这一段第一句的景。
      sceneWho: lines[0] ? lines[0].who : '',
      sceneBid: undefined,
    };
    el.dialogOverlay.classList.toggle('inmap', typing.inmap);
    el.dialogOverlay.classList.add('show');
    if (window.Scenes) Scenes.sync(typing);
    renderLine();
  }

  // 连续播几段对白：一段读完自动接下一段
  function playSequence(keys) {
    const next = () => {
      const k = keys.shift();
      if (!k) return;
      playStory(k, next);
    };
    next();
  }

  // 对白立绘的「同一张就不重建」键（2026-12-01）：
  // render() 每次返回新 <img>，元素一新建就重播 ptIn 的 0.3s 入场（opacity 0 → 1），
  // 读起来就是「每说一句话图都闪一下」。同角色同情绪时干脆不碰 DOM。
  let lastPortraitKey = '';
  function renderLine() {
    if (!typing) return;
    const line = typing.lines[typing.idx];
    // 换说话人才允许换景；同一段里点「下一句」不再重挂背景
    if (typing.sceneWho !== line.who) {
      typing.sceneWho = line.who;
      typing.sceneBid = undefined;
    }
    if (window.Scenes) Scenes.sync(typing);
    const isThink = line.mood === 'think';
    // 旧名（长明/秦权/裴炬/沈砚/顾铎/宋铭，以及 2026-12-04 撤掉的「锈门/灰门/钟门」）
    // 一律留作别名——老存档的 metChars 里还是旧字符串。
    const wcls = (line.who === '精灵' || line.who === '老者' || line.who === '守灯人' || line.who === '长明') ? 'ghost'
      : line.who === '薇拉' ? 'vera'
        : line.who === '魔王' || line.who === '守炉的' || line.who === '裴炬' ? 'boss'
          : line.who === '墨妖' || line.who === '抄名的' || line.who === '沈砚' ? 'yan'
            : line.who === '钟妖' || line.who === '看钟的' || line.who === '顾铎' ? 'duo'
              : line.who === '碑魔' || line.who === '刻碑的' || line.who === '宋铭' ? 'heng'
                : line.who === '薇洛' ? 'sister'
                  : line.who === '掌柜' || line.who === '秦权' ? 'merchant' : '';
    // 名字不再单独占一行（2026-12-04 用户两次报障「两个字单独一行」）：
    // 改成正文开头的「精灵：」，读起来是「谁在说」，而不是一行悬空的标签。
    // #dlgWho 保留给屏幕阅读器/旧探针，视觉上用 CSS 隐掉。
    $('dlgWho').textContent = line.who;
    $('dlgWho').className = 'dlg-who ' + wcls;
    $('dlgWho').style.display = 'none';
    const text = $('dlgText');
    text.textContent = '';
    if (line.who) {
      const say = document.createElement('span');
      say.className = 'dlg-say ' + wcls;
      say.textContent = line.who + '：';
      text.appendChild(say);
    }
    renderRich(text, line.text, true);
    text.className = 'dlg-text' + (isThink ? ' think' : '');
    $('dlgBox').classList.toggle('narration', !line.who);
    // 立绘只在「换人 / 换变体」时重建（2026-12-04 用户：「每点一次左下角头像就重刷一次」）。
    // 病根是 key 里带了 mood——同一个人的情绪换一下（calm→sad）就重写 innerHTML，
    // 那一遍等于新建 <img>，ptIn 的 0.3s 入场动画再播一次，看着就是「每句闪一下」。
    // 位图只按 who 出图，情绪是 CSS 滤镜（`.pt[data-mood]`），所以换情绪只需要改属性。
    const pKey = (line.who || '') + '|' + (typing.variant || '');
    const pBox = $('dlgPortrait');
    if (pKey !== lastPortraitKey) {
      lastPortraitKey = pKey;
      pBox.innerHTML = window.Portraits
        ? window.Portraits.render(line.who, line.mood || 'calm', typing.variant || null)
        : '';
    } else {
      const pt = pBox.querySelector('.pt');
      if (pt) {
        pt.dataset.mood = line.mood || 'calm';
        // color 只喂给 SVG 兜底（位图挂了才会露出来），换情绪时一起更新
        if (window.Portraits && Portraits.colorOf && Portraits.KEY[line.who]) pt.style.color = Portraits.colorOf(Portraits.KEY[line.who], line.mood || 'calm');
      }
    }
    // 说过话就算相遇：图鉴里点亮这个人
    if (line.who && window.Portraits && Portraits.has(line.who)) Meta.metChar(line.who);
    // 选项（低血急救）：只在最后一句出现；点外面 = 选那条「接着走」的那一项（decline）
    const optsEl = $('dlgOpts');
    if (optsEl) {
      const atLast = typing.idx >= typing.lines.length - 1;
      const showOpts = !!(typing.choices && typing.choices.length && atLast);
      optsEl.hidden = !showOpts;
      optsEl.innerHTML = '';
      if (showOpts) {
        typing.choices.forEach((c, ci) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'dlg-opt' + (c.plain ? ' plain' : '');
          b.dataset.choice = c.id || String(ci);
          b.textContent = c.label;
          b.addEventListener('click', (e) => { e.stopPropagation(); pickDialogChoice(c); });
          optsEl.appendChild(b);
        });
      }
      const skipEl = $('dlgSkip');
      if (skipEl) skipEl.style.visibility = showOpts ? 'hidden' : '';
    }
    $('dlgCue').textContent = typing.cue || (typing.idx >= typing.lines.length - 1 ? '点击结束' : '▼');
    if (typing.choices && typing.choices.length && typing.idx >= typing.lines.length - 1) $('dlgCue').textContent = '';
    const prev = $('dlgPrev');
    prev.disabled = typing.idx === 0;
    prev.style.visibility = typing.idx === 0 ? 'hidden' : 'visible';
    Sound.play('talk');
  }

  function pickDialogChoice(c) {
    if (!typing || !c) return;
    typing.choices = null;
    const cb = c.onPick;
    closeDialog();
    if (cb) cb();
  }
  function advanceDialog() {
    if (typing && typing.choices && typing.choices.length && typing.idx >= typing.lines.length - 1) {
      const dflt = typing.choices.find((c) => c.decline) || typing.choices[typing.choices.length - 1];
      pickDialogChoice(dflt);
      return;
    }
    // 自愈（2026-12-01）：浮层亮着、但没有对白对象时，旧写法是直接 return——
    // 之后每一次方向键都落进 act() 的「对白分支」翻一页空气，玩家一步也走不了，
    // 看到的正是「地图动不了」。这里把「只剩壳」的浮层当场收掉，最坏也只是少读一句。
    if (!typing) { closeDialog(); return; }
    if (typing.idx < typing.lines.length - 1) {
      typing.idx++;
      renderLine();
      return;
    }
    closeDialog();
  }

  function prevDialog() {
    if (!typing || typing.idx === 0) return;
    typing.idx--;
    renderLine();
  }

  function skipDialog() {
    if (!typing) return;
    Sound.play('skip');
    closeDialog();
  }

  function closeDialog() {
    el.dialogOverlay.classList.remove('show', 'hint-mode', 'inmap');
    Sound.duck(false);
    clearTimeout(hintAuto);
    hintAuto = null;
    if (window.Scenes) Scenes.hide();
    const cb = typing && typing.cb;
    typing = null;
    const oEl = $('dlgOpts');
    if (oEl) { oEl.hidden = true; oEl.innerHTML = ''; }
    const sk = $('dlgSkip');
    if (sk) sk.style.visibility = '';
    $('dlgPortrait').innerHTML = '';
    lastPortraitKey = '';
    if (cb) cb();
    // 对白挡下来的行程：读完了接着走（点击寻路 / 连续寻路都算——玩家点的是「去那儿」，
    // 中途被一段话拦住不代表改主意；真不想走，点右下「中断行径」或按方向键）。
    // **连续寻路优先**（2026-12-11 自检）：链式走路时两个标记同时存在（`walkGoal` 是起点就记下的，
    // `pendingChain` 是撞到怪 / NPC 时记的「还没走完」）。旧写法先看 `walkGoal` ⇒ 一律走
    // `resumeWalkIfAny` → `clickMove` → `stopWalk` 把链清掉：撞怪那一场（尤其「只有格挡能活」
    // 那种要读一句再开打的）读完对白链就没了，玩家看到的正是「说好一路打过去，打完停下」。
    if (pendingChain) setTimeout(resumeChainIfAny, 80);
    else if (walkGoal) setTimeout(resumeWalkIfAny, 80);
  }

  // ---------- 挑战码 / 塔友名录 ----------
  // 编解码在 challenge.js 里：纯函数、可单测；v1/v2 旧码也能贴进来，旧码里的分数直接忽略
  // 落款（v6）从存档注入：所有出码口（开榜 / 结算 / 分享）共用这一处，谁也别各自拼名字
  function encodeChallenge(sum) {
    return window.Challenge.encode(Object.assign({}, sum, { name: Meta.name }));
  }
  // 结算屏上那串码的唯一写口（2026-12-15 23:0x 收口，加练 社交）：
  // 「把这一局发给朋友」直读 `#endCode`，而码里的落款（v6 name 段）是编的那一刻取的 `Meta.name`。
  // 此前 `#endCode` 只在两个结算入口各编一次，`applyMyName` 改完落款只重编 `#myCode` ⇒
  // 「结算 → 🏆 榜单改落款 → 关榜 → 发给朋友」发出去的还是旧名那一串（22:0x 只读审计）。
  // 现在两个结算入口都走这里：留一份成绩快照（副本，不与传进来的 sum 共享引用）+ 编一次码；
  // 改落款时 `applyMyName` 照同一份快照重编（名字不存快照里，`encodeChallenge` 每次现取 `Meta.name`）。
  let lastEndSum = null;
  function writeEndCode(sum) {
    lastEndSum = Object.assign({}, sum);
    const codeEl = $('endCode');
    if (codeEl) codeEl.textContent = encodeChallenge(sum);
  }
  // 落款（v6 码的 name 段）的唯一写口（2026-12-15 18:0x 加练 社交）：
  // H5 榜面板的 `#myName` 输入框与微信画布上那颗「落款」胶囊（wx.showKeyboard）共用这一处——
  // 改一次即刻入库，并把屏上那串码重编一遍（码是现编的，改完立刻能复制，不用关榜重开；
  // 旧码里写的是旧名字，复制出去朋友那边就还是「挑战·朋友」）。收字走同一份 `Challenge.nameOf`
  // （超 8 字 / 含点号当场收掉）。画布那边只调 `__tm.setMyName`，不另洗一遍字、不另编一遍码。
  function applyMyName(raw) {
    const clean = window.Challenge.nameOf(raw);
    Meta.setName(clean);
    const nameEl = $('myName');
    if (nameEl && nameEl.value !== clean) nameEl.value = clean;
    const run = myCodeRun();
    if (run) { const codeEl = $('myCode'); if (codeEl) codeEl.textContent = encodeChallenge(run); }
    // 结算屏上那串也是「这一局」的码，落款同样编在里面 ⇒ 照 `lastEndSum` 重编一遍。
    // 占位符（「—— …」/ 还没结算过）不碰——不能把一句占位说明写成一串真码。
    const endEl = $('endCode');
    if (lastEndSum && endEl && (endEl.textContent || '').indexOf('——') !== 0) {
      endEl.textContent = encodeChallenge(lastEndSum);
    }
    return clean;
  }
  // 收下的人叫什么：码里有落款就用落款（v6），v5 及更老的码没有这一字段 → 退回匿名
  const rivalName = (rec) => (rec && rec.name) || View.NAME_FALLBACK;
  function decodeChallenge(code) {
    // 刻度迁移在 `challenge.js` 的 adopt：v1–v5 的码产自 13 层时代，层号要 +9 才与现在的 1..22 同刻度
    const d = window.Challenge.adopt(window.Challenge.decode(code));
    if (!d) return null;
    const rec = {
      name: d.name || '',
      ending: d.ending,
      floor: d.floor,
      // 层号刻度戳（见 View.migrateFloorRecs）：带着它进名录，下次读名录时不会被再迁一遍
      fs: d.fs,
      // 世界戳（v9）：这一局是拿哪一版数值打出来的。只存 `w` 这一个事实——
      // 「旧不旧」是榜单按当前世界现算的（`View.boardModel` 的 isStale），
      // 不另存一份 `staleWorld` 布尔（同一件事两份，换世界号就会分裂）。
      w: d.world,
      // 码版本（v7 起）：v4–v6 的码只有两态结局，塔顶的死局需要靠「胜局必带决战余裕」倒推，
      // 这条兜底只对码来源的行生效——微信好友数据不带 ver（它本来就送三态，见 wxbridge.normalize）
      ver: d.version,
      level: d.level,
      steps: d.steps,
      time: d.time,
      seal: d.seal || '',
      goals: d.goals || 0,
      margin: d.margin || '',
      // v5 码带日签：只有今天这座的成绩才进「今日」档；v4 及更老的码按普通局处理
      daily: d.daily || '',
      vow: D.vows[d.vow] ? d.vow : 'none',
    };
    if (!rec.floor || rec.floor > D.floors.length) return null;
    return rec;
  }
  // 贴进来的码去重：同一个码只留一条幽灵行
  function loadRivals() {
    try {
      // 名录可能是 11-28 11:35 换刻度之前写的：读侧统一迁到 1..22（纯函数、幂等，见 View.migrateFloorRecs）
      return View.migrateFloorRecs(JSON.parse(localStorage.getItem('towermates_rivals') || '[]'));
    } catch (e) { return []; }
  }
  function saveRival(code, rec) {
    const all = loadRivals();
    // 落款为空（v5 老码 / 玩家没填）才退回匿名；有落款就按落款显示——
    // 同一位朋友换一局虽然换了 code，但 `View.personKey` 会按名字折成一行，不再占名额。
    const merged = Object.assign({ code, rival: true }, rec, { name: rivalName(rec) });
    // 这条记录会顶掉的那个人上一次的成绩：写盘只留最新一条，所以他更深的旧成绩会消失。
    // 消失的事实交给回执（`rivalHint`）说出去，这里只负责把它翻出来。
    const prev = View.replacedBy(all, merged);
    const list = all.filter((x) => x.code !== code);
    list.push(merged);
    // 上限只有一处定义（View.RIVAL_CAP / capRivals）。旧的 `list.slice(0, 12)` 是「先 push 再从**头**切」——
    // 新来的永远在末尾，满 12 条时被切掉的正是刚收下的那一条：提示条说「进榜了」，榜上一条也没有。
    // 返回 { ok, evicted, prev }：两条入口（贴码 / 落地收下）都要能对玩家说实话。
    const capped = View.capRivals(list);
    // 「挤掉最早那条」必须是**别人**：自己换码被折叠、以及被折叠掉的那条本来就是他，都不算挤人。
    // 旧写法比 `capped.length < list.length`，同一位朋友换一局时也会喊「挤掉最早那条」——那是假回执。
    const kept = new Set(capped);
    const myKey = View.personKey(merged);
    const evicted = list.some((x) => !kept.has(x) && View.personKey(x) !== myKey);
    try {
      localStorage.setItem('towermates_rivals', JSON.stringify(capped));
      return { ok: true, evicted, prev };
    } catch (e) { return { ok: false, evicted: false, prev: null }; }
  }
  function loadBoard() {
    try {
      return View.migrateFloorRecs(JSON.parse(localStorage.getItem('towermates_board') || '[]'));
    } catch (e) { return []; }
  }
  // 名录按「爬到多深 → 有没有走到真结局 → 谁更快」排，不再比一个算出来的分数
  // 排序与展示口径现在只有一处定义：js/view.js（此前这里与榜单渲染各写一份）
  const cmpBoard = View.cmpBoard;
  function saveBoard(entry) {
    const list = loadBoard();
    // 盖刻度戳：这份名录将来再换刻度时，靠它分辨「这条是新刻度写的」还是「老记录要迁」
    // 同时盖世界戳（v9）：数值世界一换，旧行就只能列、不能跟新版排在一起
    list.push(Object.assign({ fs: View.FLOOR_SCALE, w: window.Challenge.WORLD }, entry));
    list.sort(cmpBoard);
    try { localStorage.setItem('towermates_board', JSON.stringify(list.slice(0, 30))); } catch (e) {}
  }
  // 最近一局（胜或败）——只回答一个问题：「贴回来的这张码是不是我自己刚发出去的」。
  // 名录 `towermates_board` 只收通关局（`saveBoard` 只在胜局调），所以败局码光靠 `isMine(rec, loadBoard())`
  // 认不出来：玩家自己在两台设备上试一遍，榜上就多一行「挑战·自己」（同 11-24「自己刷自己的榜」那一族）。
  // 存的形状与 `decodeChallenge` 解出来的记录逐字段对齐（含 ending 的 'true'/'plain' 与塔印的空串），
  // 否则 `View.sameRun` 逐字段比会永远差一位——比不上的守卫等于没写。
  const LAST_RUN_KEY = 'towermates_lastrun';
  // 上一局（2026-12-13）：榜面板那句「比上一局深 N 层」要的**第二份**记录就是这一格。
  // 12-12 23:0x 记账时留着一条前置决策「手上只有最近一局与名录最好局，'上一局'没有存货，先定语义」——
  // 语义定了：**不新增「上一局」这个概念，只是在覆盖最近一局之前把旧那份挪过来**。
  // 也就是说「上一局」永远等于「你上一次打完的那局」，与「最近一局」同形（同一份字段、同一个刻度戳）。
  const PREV_RUN_KEY = 'towermates_prevrun';
  function saveLastRun(sum) {
    try {
      const record = {
        // 刻度戳（2026-12-12 18:0x）：与 `saveBoard` 同一条规矩——没戳的记录换刻度时无从识别。
        // 这份此前漏了，直到转发出口开始拿它编层号才暴露（见 `myCodeRun` 那段注释）。
        fs: View.FLOOR_SCALE,
        vow: sum.vow || 'none',
        floor: sum.floor || 0,
        level: sum.level || 0,
        steps: sum.steps || 0,
        time: sum.time || 0,
        // 与 encode 同一道换算：SEAL_CODE 里没有的塔印（败局的 'fall'）在码里是空串
        seal: (window.Challenge.SEAL_CODE || {})[sum.seal] ? sum.seal : '',
        goals: sum.goals || 0,
        margin: sum.margin || '',
        daily: sum.daily || '',
        // 与 encode 同一道换算（v7 起是三态，直接借它的出口，不许在这里再写第二份三分支）：
        // 码里 `END_CODE` 把 null 编成 'd'、解回来是空串；这里必须同形，否则「自己那一局」在
        // `sameRun` 里差一位，贴自己的码会被当成朋友（榜上多一行）。
        ending: window.Challenge.recordEnd(sum.ending),
      };
      // 顺序不能反：先挪上一局，再覆盖最近一局（反了就把这一局自己写成上一局）。
      // 挪不挪由 `View.prevRunToStore` 判（同一次结算写两遍不许挪）。
      const before = loadLastRun()[0];
      const prev = View.prevRunToStore(before, record);
      if (prev) localStorage.setItem(PREV_RUN_KEY, JSON.stringify(prev));
      localStorage.setItem(LAST_RUN_KEY, JSON.stringify(record));
    } catch (e) {}
  }
  function loadPrevRun() {
    try {
      const r = JSON.parse(localStorage.getItem(PREV_RUN_KEY) || 'null');
      return r && typeof r === 'object' ? [r] : [];
    } catch (e) { return []; }
  }
  // 「最近一局」的刻度迁移只有这一处（编进码的 `myCodeRun` 与榜面板的「和自己比」都走它，
  // 别在第二个出口重写一遍「有戳且不是这一版」——那条判断写反一次就是全体 +17 层）。
  function migrateRun(rec) {
    return (rec && rec.fs && rec.fs !== View.FLOOR_SCALE) ? View.migrateFloorRecs([rec])[0] : rec;
  }
  function loadLastRun() {
    try {
      const r = JSON.parse(localStorage.getItem(LAST_RUN_KEY) || 'null');
      return r && typeof r === 'object' ? [r] : [];
    } catch (e) { return []; }
  }
  // 两处收码口共用的「这是不是我自己那一局」判据：名录 + 最近一局
  const isMyRun = (rec) => View.isMine(rec, loadBoard().concat(loadLastRun()));
  // 「我这串码取哪一局」的唯一判据（2026-12-12 12:0x 加练 社交）：
  // 名录里最好的那局优先（名录只收走到塔顶的局，榜按它排），没有就退到**最近一局**。
  // 病根：11-29 给死亡页开了码（「我死在第 N 层」是最想发出去的一句），但那一屏的码是**一次性的**——
  // 玩家没当场复制、点「重来」回到榜上，`我的挑战码` 还是那句占位（「—— …」），复制按钮还会说
  // 「先打完一局才有码」。他手里明明有过一串码，只是被屏幕带走了。`towermates_lastrun` 本来就存着
  // 最近一局（胜败都存、逐字段与 decodeChallenge 同形），把它接上来即可，不新增任何存货字段。
  function myCodeRun() {
    const best = loadBoard()[0];
    if (best) return best;
    const last = loadLastRun()[0];
    if (!last || !(last.floor > 0)) return null;
    // 刻度（2026-12-12 18:0x 自检·数据与存档面；2026-12-17 校正注释）：名录与名录里的码都过 `migrateFloorRecs`，
    // 「最近一局」这份的写侧（`saveLastRun`）自 12-12 18:0x 起也带 fs 戳——
    // 本轮新开的转发出口正是第一个拿它去编码的地方（22 刻度的 13 层会被当成 46 刻度的 13 层）。
    // 读侧只在「有戳且不是这一版」时迁——无戳的存量按这一版当：
    // 12-08 换 46 层至今写下的都是这一版，一律迁反而会让它们全体 +17。
    return migrateRun(last);
  }
  const fmtTime = View.fmtTime;
  const endName = View.endName;

  let boardFilter = 'all';

  // 影子勇者的脚注：名字后面带一句他们的终点——川那句与断剑小传、薇拉台词三方互证。
  // 层号用**进度号**（与榜首的「层」列同一刻度：锈 1–5 / 灰 6–13 / 钟 14–26 / 无名 27–46）。
  // 2026-11-30 加练 社交：这一组数被换刻度落在后面两次（13→22 补过，22→46 又漏），11/12/14 在
  // 46 层里指到灰塔/钟塔去了；现在与 story.js 的 shadowRivals 同步改到主塔第 2/3/5 层＝28/29/31。
  // 剧情文本里的「第五层」指主塔楼层（地名，不改），不进这一行。
  // 2026-12-02 14:44：**数字不再手抄**。这三个数此前在 main.js 里写死第二份，而源是
  // `STORY.shadowRivals[].floor`——上面那段注释自己记着「被换刻度落在后面两次」，两次都是
  // 抄件没跟上源（手抄的东西改一次就会漂，而漂了以后榜上写的地名与小传互相打脸）。
  // 措辞留在这里（川那句是「剑断在」，不是「停在」），只有数字从源取：换刻度只改 story.js。
  const rivalFloor = (name) => {
    const r = ((S && S.shadowRivals) || []).find((x) => x.name === name);
    return r ? r.floor : 0;
  };
  const RIVAL_NOTE = {
    '第二位勇者·鸦': `停在第 ${rivalFloor('第二位勇者·鸦')} 层`,
    '第五位勇者·岩': `停在第 ${rivalFloor('第五位勇者·岩')} 层`,
    '第八位勇者·川': `剑断在第 ${rivalFloor('第八位勇者·川')} 层`,
  };
  // 表头：六格的顺序就是 boardRowHtml 的格子顺序，改一个必须改另一个（code-test 按类名序列比对）。
  // 为什么要有：第三列写「未竟」「铁与霜」，第六列是「15分5秒」——没有表头时第三到第六列连成一串数字 + 词，
  // 玩家读得出「5层/460步」，读不出哪列是结局、哪列是耗时（430 屏实测截图）。
  // 标签取最短：面板内宽在 320 屏只剩 262px，两字以上就会被挤成换行。
  const BOARD_HEAD = [
    ['bd-rank', '位'], ['bd-name', '勇者'], ['bd-end', '结局'],
    ['bd-floor', '层'], ['bd-steps', '步'], ['bd-time', '用时'],
  ];
  const boardHeadHtml = () => `<div class="bd-head">${BOARD_HEAD
    .map(([cls, t]) => `<span class="${cls}">${t}</span>`).join('')}</div>`;
  // 结局格与余裕格的那句解释（2026-12-02 19:5x）此前是**一句通用话挂给所有行**：结局格上写着
  // 「铁与霜」的行，悬停/点开读到的仍是「未竟＝这局没打完」——解释了格子里根本没有的词；
  // 余裕格显示的是一个**档位字母**（S/A/B/C），标题却说「剩下多少血」，读者会去找一个数字。
  // 现在两句都按这一行的实际内容生成，档位分界与引擎同一口径（`Engine` 里 pct≥0.7/0.5/0.3）。
  // 分叉看**代号**（`endCode`），不看 `ended`：`ended` 只在真结局时为真（它是「金色那一行」的样式判据），
  // 而「有没有走到结局」是三态——铁与霜的行 `ended` 是假，照它写会得到「这局没打完」，
  // 正好把这一格解释反（这一族本月已经踩过一次：一句通用话挂给所有行）。
  const boardEndTip = (r) => (r.endCode
    ? `结局「${r.end}」：走完了无名塔，在塔顶选了这条`
    : '「未竟」＝这局没打完：死在半路，或死在塔顶那一战');
  // 长句会被提示条截在三行（`-webkit-line-clamp:3`），而提示条是**自己点出来的**——
  // 点一下只读到半句，比没这条更气人。所以这句压到 30 字以内：分界用括号挂，不铺成四个分句。
  const boardMarginTip = (g) => `决战余裕 ${g}：打完碑魔剩的血（S≥七成 / A≥五成 / B≥三成 / C 更低）`;
  // 一行榜单的 DOM：只做「模型 → 标签」的翻译，不带任何判断
  // 整行一句话（点一下念出来，触屏没有 hover）：层要换算 + 余裕那个字母是什么。
  // 两个数都是**这一行自己的**，所以按行生成；余裕的分档（S≥七成…）只留在桌面悬停的那句里——
  // 触屏上没人愿意读四个分句，而「打完碑魔剩的血」这一层意思正是它缺的。
  const boardRowTip = (r) => {
    if (!(r.floor > 0)) return '';
    const head = `四塔合计第 ${r.floor} 层（${D.floorLabel(r.floor)}）`;
    // 徽记只有一个字（`bd-vowtag`：重压之誓→「压」），点开这一行要能听到全称——
    // 名字列与表头都放不下全称（列宽 26–30px），这句是唯一出口（2026-12-16 17:0x 加练 社交）。
    const vow = r.vowName ? ` · 誓约「${r.vowName}」` : '';
    // 旧版的行必须先说清「这个数不是这条尺子上的」——不然玩家会拿它跟下面几行比高低。
    // 只说「没有世界戳、分不清」，不替它断言是哪一版数值：v8 码横跨换数值那道线（见 view.js NOTE_WORLD）。
    return (r.worldTag ? `${r.worldTag}＝${View.WORLD_WHY}，分不清是这一版数值还是上一版打的——不跟这一版比。` : '')
      + head + vow + (r.margin ? ` · 决战余裕 ${r.margin}（打完碑魔剩的血）` : '');
  };
  const boardRowHtml = (r) => `<div class="bd-row ${r.mine ? 'mine' : ''} ${r.rival ? 'rival' : ''}" data-tip="${boardRowTip(r)}">
        <span class="bd-rank">${r.rank}</span>
        <span class="bd-name">${r.name}${r.note ? `<br><i class="bd-rnote">${r.note}</i>` : ''}${r.vowTag ? `<i class="bd-vowtag" title="${r.vowName ? `誓约「${r.vowName}」` : ''}">${r.vowTag}</i>` : ''}${r.worldTag ? `<br><i class="bd-vowtag is-world">${r.worldTag}</i>` : ''}</span>
        <span class="bd-end ${r.ended ? 't' : ''}" title="${boardEndTip(r)}">${r.end}${r.margin
      ? `<i class="bd-margin" title="${boardMarginTip(r.margin)}">${r.margin}</i>`
      : ''}</span>
        <span class="bd-floor" title="${r.floor > 0 ? `四塔合计第 ${r.floor} 层（${D.floorLabel(r.floor)}）。榜按合计层数排。` : ''}">${r.floor}层</span>
        <span class="bd-steps">${r.steps}步</span>
        <span class="bd-time">${r.time}</span>
      </div>`;

  // 收码之后那句「谁更远」不能冻在收码那一刻。
  // 它比的是**你此刻的成绩**，而旧实现只在收码那一瞬算一次、此后永不重算：玩家爬到第 12 层再开榜，
  // 那行还在写「他比你高 9 层（你在第 0 层）——去追」。榜面板只有这一句比较结论，
  // 说错方向比不说更糟（同 15:0x 榜单结局列 / 16:2x「这只」：派生句比底层数据多活一层）。
  // 现在只记「收到了哪一局」，句子每次开面板按当前最好成绩重算；
  // 「名录满，最早那条让位」是一次性事件，只在收下那一面说一次。
  let lastRival = null;
  function refreshBoardHint() {
    const bh = $('boardHint');
    if (!bh) return;
    if (!lastRival) {
      // 没收到过别人的码：这行就是「怎么把这一局发出去」的说明书，必须跟本宿主的实际出口一致
      // （APK / 小游戏只能发码，却写着「把链接发给朋友，他点开就收下」——2026-12-12 修）
      bh.textContent = View.boardHintText(View.boardShareMode(location.href));
      return;
    }
    const rec = lastRival.rec;
    const sameDay = !!rec.daily && rec.daily === Daily.keyOf(Date.now());
    bh.textContent = rivalHint(rec, {
      dup: lastRival.dup, prev: lastRival.prev, sameDay,
      evicted: lastRival.fresh ? lastRival.evicted : false, mine: loadBoard(),
    });
    lastRival.fresh = false;
  }
  function openBoard() {
    const mine = loadBoard();
    const todayKey = Daily.keyOf(Date.now());
    // 排序 / 筛选 / 10 行上限 / 那句脚注该不该出，全在 View.boardModel 里（纯函数，Node 可测）
    const m = View.boardModel({
      mine,
      rivals: loadRivals(),
      shadows: S.shadowRivals,
      filter: boardFilter,
      todayKey,
      dayLabel: Daily.label(todayKey),
      // 结局列只在塔顶层成立（view.js 里做判定）：塔共有几层只有 data.js 知道，所以由这里注进去
      topFloor: D.floors.length,
      // 「今日之约」当天是不立誓时不写——那本来是默认状态，写出来只是噪音。
      dayVowName: dailyVowDef().name === '不立誓' ? '' : dailyVowDef().name,
      vows: D.vows,
      // 空档的说法要看这条誓约买没买下（`EMPTY_OTHER` 喊「去立一条誓约」，锁着时那是做不到的动作）
      hasVow: (id) => Meta.has(id),
      // 但「今天轮到我还没解锁的那条」不等于「今天不立誓」：我的这一局按不立誓走，
      // 别人守的是那一条，榜必须说出来（三态措辞在 View.boardModel 里，这里只交事实）。
      dayVowLocked: dailyTie().locked,
      dayVowWant: dailyTie().locked ? (D.vows[dailyTie().want] || {}).name || '' : '',
      rivalNotes: RIVAL_NOTE,
      // 「影子最远只走到第 N 层」也要说人话（N 是总进度号）；四塔层数只有 data.js 知道
      floorLabel: D.floorLabel,
      // 世界戳（v9）：当前这一版数值的世界号——旧世界的行只列不排（见 View.boardModel）
      world: window.Challenge.WORLD,
    });
    boardFilter = m.filter;
    $('boardTabs').innerHTML = m.tabs.map((t) =>
      `<button class="btab ${t.on ? 'on' : ''}" data-f="${t.id}">${t.label}</button>`).join('');
    $('boardTabs').querySelectorAll('.btab').forEach((b) => {
      b.addEventListener('click', () => { boardFilter = b.dataset.f; openBoard(); });
    });
    // 表头只在有行时出（空榜挂一排「位 勇者 结局 层 步 用时」像坏掉的表格），
    // 而且必须和行待在同一个滚动容器里：放在 `.board-list` 外面时，列表带出滚动条 + 行的 1px 透明边框，
    // 表头就比行宽一截，右四列整体偏 23px（430/390/360/320 实测一致）。塞进来以后两者共享同一个内容宽。
    $('boardList').innerHTML = m.rows.length
      ? (m.note ? `<div class="bd-note">${m.note}</div>` : '') + boardHeadHtml()
        // 图例紧贴表头（在数据行之前）：它是「表头那两列怎么读」的注解，不是提示语
        + (m.legend ? `<div class="bd-legend">${m.legend}</div>` : '')
        // 第二段单独一块（2026-12-02 18:4x）：「榜上那几个『第…位勇者』是谁」。
        // 与表头注解不同话题，所以不并进同一段——并进去就是五行的注脚挂在表头上，
        // 而它在「今日」档与按誓约筛的档里本就不该出现（那两档榜上没有影子行）。
        + (m.legendWho ? `<div class="bd-legend bd-legend2">${m.legendWho}</div>` : '')
        + m.rows.map(boardRowHtml).join('')
      : `<div class="bd-empty">${m.empty}</div>`;
    // 触屏：这三格的话只写在 `title` 上（桌面悬停才读得到）。榜本身没有任何点击行为，
    // 所以在这块容器上做一次委托是安全的——点哪一格就念哪一格的话。
    tapTip($('boardList'));
    // 落款：输入框只在没聚焦时回填（否则玩家正在打字，value 被回写会把光标甩到末尾）；
    // 没有码的人不摆这一行——落款只对「发出去的码」有意义，没码时它是个改不动的空设置。
    const nameEl = $('myName');
    const nameRow = $('myNameRow');
    // 有没有码看 `myCodeRun()`（含最近一局），不是看名录——败局也有码，落款同样进得去那串码
    const codeRun = myCodeRun();
    if (nameRow) nameRow.hidden = !codeRun;
    if (nameEl && document.activeElement !== nameEl) nameEl.value = Meta.name;
    // 「和自己比」（2026-12-13 上屏）：这一局＝最近一局，上一局＝写新一局时挪过去的那份；
    // 两份都可能是老刻度，都过 `migrateRun`。第一局/上一局没走出去时整行不出（`hidden`），
    // 空着比「比上一局深 0 层」体面——同一个判据在 `View.selfCompare`，这里不另写一句。
    const selfEl = $('boardSelf');
    if (selfEl) {
      const selfLine = View.selfCompare(migrateRun(loadLastRun()[0]), migrateRun(loadPrevRun()[0]));
      // 2026-12-15 03:0x：这行现在装两件事——「和自己比」（上一局）与「距第 N 名差 X 层」
      // （下一局的靶子，判据在 View.boardModel 的 gapLine）。两段都可能空，空就不出这一行。
      const line = [selfLine, m.gapLine].filter(Boolean).join(' · ');
      selfEl.textContent = line;
      selfEl.hidden = !line;
    }
    const codeEl = $('myCode');
    codeEl.textContent = codeRun ? encodeChallenge(codeRun) : '—— 打完一局就有 ——';
    // 标签跟着码的来源改口：写「我的挑战码」而底下是倒在半路那一局，玩家会以为这串码代表最好成绩
    const codeLabel = $('myCodeLabel');
    if (codeLabel) {
      const best = loadBoard()[0];
      codeLabel.textContent = best ? '我的挑战码' : (codeRun ? '最近一局' : '我的挑战码');
    }
    $('achCount').textContent = `成就 ${Achievements.count()}/${Achievements.DEFS.length}`;
    // 计数即入口：点一下直跳图鉴成就墙（此前只是死数字，没人知道成就列表在图鉴里）
    const achEl = $('achCount');
    achEl.style.cursor = 'pointer';
    achEl.title = '点开图鉴看成就墙';
    if (!achEl._achJump) {
      achEl._achJump = true;
      achEl.addEventListener('click', () => {
        el.boardOverlay.classList.remove('show');
        openCollection();
      });
    }
    el.boardOverlay.classList.add('show');
    // 按钮字也得跟着宿主走：能发链接的说「复制挑战链接」，只能发码的说「复制挑战码」。
    // 两条分支共用 View.boardShareMode（= shareBaseOk），文案与行为不许各判一次。
    const shareMode = View.boardShareMode(location.href);
    const copyBtn = $('btnCopyLink');
    if (copyBtn) {
      const label = View.copyLabel(shareMode);
      if (copyBtn.textContent !== label && !copyBtn._flashT) {
        copyBtn.textContent = label;
        copyBtn.dataset.label = label;   // flashBtn 复原时用这一份，别复原成另一种宿主的字
      }
    }
    // 只能发码的宿主（APK / 本地 / 小游戏假宿主）上 `#btnCopyLink` 自己就叫「复制挑战码」，
    // 与旁边的「复制码」复制的是同一串 ⇒ 同一动作两颗按钮并排摆（2026-12-16 03:0x 加练 社交）。
    // 哪几颗露脸由 View.boardActs 一处判据给，不在这里再写一遍 mode === 'code'。
    const copyCodeBtn = $('btnCopyCode');
    if (copyCodeBtn) copyCodeBtn.hidden = !View.boardActs(shareMode).code;
    refreshBoardHint(); // 每次开榜都按「当前最好成绩」重算那行判定句
  }
  // 收码之后那句完整的话（榜面板里的提示，会换行、读得完整句）：贴码与落地两条入口共用一处，
  // 否则同一个「谁更远」会被两条路各说一遍、迟早说岔。
  function rivalHint(rec, opt) {
    const o = opt || {};
    const who = `「${rivalName(rec)}」`;
    // 层号说人话：榜/挑战这一侧存的是**总进度号**（1–46），而玩家在 HUD 里看到的是塔内层号。
    // 旧句「第 30 层」与 HUD「第 4 层 · 无名塔」指的是同一局，读起来却像两局。
    const head = (o.dup ? `已更新${who}：` : `${who}进榜：`)
      + `${D.floorLabel(rec.floor)} · 用时 ${fmtTime(rec.time)}${o.sameDay ? ' · 今天这座' : ''}。`;
    // 名录只留「这个人最新一条」⇒ 朋友换了更浅的一局贴进来时，榜上他那行会**静默变浅**。
    // 这件事必须说出来，否则玩家看到层列倒退，只会以为榜算错了（或者以为两条都在）。
    // 放在榜面板这一行，不放提示条：262px 的胶囊装不下，而这一行会换行、读得完整句。
    const replaced = View.replacedNote(o.prev, rec, D.floorLabel);
    // 判定句与「下一步」都从这一处取：`View.rivalVerdict` 判谁更远，`View.rivalNextStep` 给动作
    // （只在高一档给，措辞按出口分叉——理由在 view.js 那段注释）。这里只负责拼一行，不自造句子。
    const verdict = View.rivalVerdict(rec, o.mine || [], D.floorLabel);
    return head + replaced + verdict.text
      + View.rivalNextStep(verdict.id, View.boardShareMode(location.href))
      + (o.evicted ? '（名录满，最早那条让位）' : '');
  }
  // 贴码：解码 → 查重 → 以幽灵行进榜
  function pasteChallenge() {
    const input = $('pasteCode');
    // 贴进来的可能是一整条消息或挑战链接（见 View.extractRivalCode）：先从里面把码摘出来
    const code = View.extractRivalCode(input.value);
    if (!code) { warn('先贴进一个挑战码'); return; }
    const rec = decodeChallenge(code);
    if (!rec) { warn('这个码读不出来——让朋友复制完整的挑战码'); return; }
    // 「是不是我自己那一局」按码里的字段比，不重新编码比字符串——旧写法只跟「名录排第一的那一局」比，
    // 贴自己另一局（刚打完那局通常不是最好的那局）的码会被当成朋友进榜。规则在 view.js，单测在 code-test。
    if (isMyRun(rec)) { warn('这是你自己打的成绩'); return; }
    const saved = saveRival(code, rec);
    input.value = '';
    // 存不进去（隐私模式 / 配额满）时不许说「进榜了」——榜上根本没有这一行
    if (!saved.ok) { warn('收到了，但存不进本地（浏览器存储被禁用）'); return; }
    // 「已更新」不等于「同码重贴」：同一位朋友换了码也是**更新他那一行**（名录按人折叠），
    // 说「进榜」会让人以为榜上多了一条，而他原来那条已经被顶掉了。
    const dup = !!saved.prev;
    // 判定句交给 refreshBoardHint（openBoard 里调）：这里只记「收到了哪一局」，句子按开榜那一刻的成绩算
    lastRival = { rec, dup, prev: saved.prev, evicted: saved.evicted, fresh: true };
    // 顶部提示条一句话只有 ~262px 预算（320 屏 92vw−32px），放不下判定句——判定只走面板里那行
    warn(dup ? '朋友的最新成绩已更新' : `${rivalName(rec)} ${D.floorLabel(rec.floor)}，进榜了`, null, 'info');
    Sound.play('ach');
    boardFilter = 'all';
    openBoard();
  }
  function closeBoard() { el.boardOverlay.classList.remove('show'); }

  // 「这只怪的账，我看得见吗」（2026-12-14 用户：没有能看怪血量的遗物，点一下怪却已经写着会掉多少血，
  // 那镜子还有什么买的必要）——窥探之镜（10 金，锈塔第 2 层起在摊上）是**唯一**来源。
  // 进塔第一层豁免：那时还没有摊子，否则开局十几场全是 ??，教学先崩。
  // 之前速查卡的注释写着「没买镜子时损失一栏写 ??？」，代码里压根没判——注释与实现打架，
  // 而玩家看到的是「镜子白买」。这条 gate 就是把它落实（速查卡 / 战前卡 / 卡关条 三处同源）。
  function foeInfoKnown(s) {
    return !!(s && ((s.flags && s.flags.codex) || s.floor === 0));
  }

  // ---------- 怪物速查卡：长按/右键怪物格子弹出 ----------
  // 回答玩家最常问的三件事：这是谁 / 打得过吗 / 打赢给什么。
  // 没买镜子时损失一栏写「??？」——镜子仍是付费情报，速查卡只给免费的基本盘。
  function openMonsterProbe(m, tx, ty) {
    const s = Engine.state();
    if (!s) return;
    // 2026-12-11 血无上限：面板的「危险度」以当前血为尺（maxHp 已退化成血条参考值）
    const heroHp = Math.max(1, s.hp);
    const ch = Engine.tile(tx, ty);
    // 承伤走 `predictReal`（含锁环/战意），与图鉴、战前卡同一个数；
    // `predict`（基础）只留给工具与模拟，不上屏。
    const pred = Engine.predictReal(ch);
    // 承伤这一格的判据与图鉴同源（快照卡此前自己写了一份 1/4 阈值，破防的写法还与图鉴不一致）
    const loss = View.lossModel({ pred, maxHp: heroHp, needAtk: m.def + 1 - s.atk });
    const lossCls = loss.cls;
    // 三种状态同一视觉权重：数字 / 破防 / 未照面都要显眼，别让「打不动」比「−50」看着轻
    // 显示走 `loss.text`（已过 `hpInt`）；`loss.amount` 是真身，只给阈值用——
    // 直接用 amount 插值会让「-2488.8000000000002」重新上屏（2026-12-04 收口）。
    const known = foeInfoKnown(s);
    const lossHtml = !known ? `<b>??</b> 还看不出来`
      : loss.kind === 'dmg' ? `<b>${loss.text}</b> 生命`
      : loss.kind === 'nopen' ? `<b>${loss.text}</b>` : loss.text;
    const bossTag = m.boss && m.title ? `<i class="cx-tag boss">${m.title}</i>` : '';
    const TR = D.TRAITS && m.trait ? D.TRAITS[m.trait] : null;
    const traitTag = TR ? `<i class="cx-tag trait">${TR.icon}${TR.name}</i>` : '';
    const card = document.createElement('div');
    card.className = 'probe-card';
    card.innerHTML = `
      <div class="pb-head"><span class="pb-emoji"><canvas class="pb-icon" data-ch="${ch}"></canvas></span>
        <b>${m.name}</b>${bossTag}<i class="cx-tag">${m.kind}</i>${traitTag}</div>
      <div class="pb-stats">HP <b>${known ? m.hp : '??'}</b> · 攻 <b>${known ? m.atk : '??'}</b> · 防 <b>${known ? m.def : '??'}</b></div>
      ${TR ? `<div class="pb-trait">${TR.icon} ${TR.tip}</div>` : ''}
      <div class="pb-loss ${lossCls}">${lossHtml}</div>
      <div class="pb-reward">打赢可得 ${m.gold}💰 ${m.exp}✨</div>
      ${known ? '' : '<div class="pb-hint">它的血、攻、防写着在镜子上（10 金）</div>'}
      <div class="pb-hint">点其他地方关闭</div>`;
    card.addEventListener('click', (e) => e.stopPropagation());
    const dismiss = () => { card.remove(); document.removeEventListener('click', dismiss, true); };
    setTimeout(() => document.addEventListener('click', dismiss, true), 0);
    el.stage.appendChild(card);
    // 卡头那只怪用棋盘同款剪影（emoji 在这里既丑又与地图上的造型对不上）
    const probeIcon = card.querySelector('canvas.pb-icon');
    if (probeIcon && !Renderer.paintIcon(probeIcon, ch, ICON_CARD)) probeIcon.remove();
    // 定位：贴着怪物格下方（棋盘在 stage 里居中，需要算出棋盘起点），屏幕边缘时往回缩
    const T = Renderer.getTile ? Renderer.getTile() : 48;
    const boardW = T * (Renderer.getCols ? Renderer.getCols() : 11);
    const boardH = T * (Renderer.getRows ? Renderer.getRows() : 11);
    const ox = (el.stage.clientWidth - boardW) / 2;
    const oy = (el.stage.clientHeight - boardH) / 2;
    let cx = ox + (tx + 0.5) * T;
    let cy = oy + (ty + 1.35) * T;
    requestAnimationFrame(() => {
      const cw = card.offsetWidth, chh = card.offsetHeight;
      if (cx + cw / 2 > el.stage.clientWidth - 8) cx = el.stage.clientWidth - cw / 2 - 8;
      if (cx - cw / 2 < 8) cx = cw / 2 + 8;
      if (cy + chh > el.stage.clientHeight - 8) cy = Math.max(8, oy + (ty + 0.5) * T - chh - 6);
      card.style.left = Math.round(cx) + 'px';
      card.style.top = Math.round(cy) + 'px';
      card.classList.add('show');
    });
    Sound.play('talk');
  }

  // ---------- 图鉴 ----------
  // 自动遍历全部怪物（v0.4 的手抄名单在扩层后丢了 8 只锁梁怪和 4 位 Boss），
  // 按「首次出现的楼层」排序——那是玩家认识它们的顺序。顺序 / 承伤档位 / 边际收益那三行
  // 的规则在 js/view.js，这里只把事实塞进去再翻成标签。
  // 人物条目：图鉴上半区（大图走 320px 位图放大层）
  const CHARACTERS = View.CODEX_CHARS;

  function openPortraitZoom(who, cap, mood) {
    if (!window.Portraits) return;
    el.ptZoom.innerHTML = Portraits.render(who, mood || 'calm', null, 'lg');
    const c = $('ptZoomCap');
    if (c) c.textContent = cap || '';
    el.portraitOverlay.classList.add('show');
    Sound.play('talk');
  }

  function openCodex() {
    const s = Engine.state();
    if (!s || !s.flags.codex) return;
    const heroHp = Math.max(1, s.hp);
    const model = View.codexModel({
      monsters: D.monsters, floors: D.floors, traits: D.TRAITS,
      met: Meta.hasMet, predict: Engine.predictReal, margin: Engine.margin,
      maxHp: heroHp, characters: CHARACTERS, floorNo: D.floorNo, towerOf: D.towerOf,
    });
    const charHtml = `<div class="cx-sec"><span>人 物</span><small>${model.metLine}</small></div>
      <div class="cx-chars">${model.chars.map((c) => `<button class="cx-char${c.met ? '' : ' off'}" data-who="${c.who}" data-cap="${c.cap}"${c.met ? '' : ` aria-disabled="true" data-deny="还没遇见${c.who}——往上走，会碰到的"`}>
          ${window.Portraits ? Portraits.render(c.who, 'calm') : ''}
          <b>${c.who}</b><i>${c.roleText}</i>${c.boss ? '<span class="cx-mark">Boss</span>' : ''}
        </button>`).join('')}</div>`;
    $('codexList').innerHTML = charHtml + model.rows.map((r) => {
      // 特性与边际收益放在同一行副信息里：第一行留给「这是谁」，
      // 只给数字不给结论——该加攻还是加防仍由玩家判断
      const mgRow = (r.trait || r.margin)
        ? `<span class="cx-margin">${r.trait ? `<i class="cx-tag trait ${r.trait.cls}">${r.trait.icon}${r.trait.name}</i>` : ''}${r.margin
          ? View.marginLine(r.margin)
          : '暂时打不过，先攒属性'}</span>`
        : '';
      // 分塔小标题：36 行按首次出现升序排，没有它就看不出「排序」这回事，
      // 也分不清两座塔里的「第 5 层」是两个地方。
      const sec = r.newTower
        ? `<div class="cx-sec cx-tower"><span>${r.tower}</span><small>${r.towerSpan} · ${r.towerCount} 只</small></div>`
        : '';
      return `${sec}<div class="cx-row${r.hasTrait ? ' has-trait' : ''}">
        <span class="cx-emoji"><canvas class="cx-icon" data-ch="${r.ch}"></canvas></span>
        <span class="cx-name">${r.name}<i class="cx-tag${r.boss ? ' boss' : ' floor'}">${r.floorNo}层</i></span>
        <span class="cx-stat">${r.stat}</span>
        <span class="cx-loss ${r.lossCls}">${r.loss}</span>
        <span class="cx-reward">${r.reward}</span>
        ${mgRow}
      </div>`;
    }).join('');
    // 图鉴里的怪改用棋盘同款剪影（原来贴的是整格 emoji：同一只怪在两屏里两种长相）
    $('codexList').querySelectorAll('canvas.cx-icon').forEach((cv) => {
      if (!Renderer.paintIcon(cv, cv.dataset.ch, ICON_CARD)) cv.remove();
    });
    $('codexList').querySelectorAll('.cx-char:not(.off)').forEach((b) => {
      b.addEventListener('click', () => {
        openPortraitZoom(b.dataset.who, b.dataset.cap);
      });
    });
    // 未遇见的人（灰卡）也要有回执：点一下抖 + 一句「还没遇见 X——往上走，会碰到的」
    $('codexList').querySelectorAll('.cx-char.off').forEach((b) => {
      b.addEventListener('click', () => denyHit(b));
    });
    el.codexOverlay.classList.add('show');
  }

  // ---------- 战斗演出 ----------
  function playBattleScene(info, done) {
    const s = Engine.state();
    const m = info.monster;
    const pred = info.pred;
    const heroMax = Math.max(1, s.hp);   // 演出血条的分母＝开战时的血（2026-12-11 取消上限）
    const foeMax = m.hp;
    let heroHp = s.hp;
    let foeHp = foeMax;
    let skipped = false;
    // 盾弹起只演一次（第一记挨打）：见 dmgNum 的 shieldPop 参数
    let shieldPopped = false;
    // 演出链是否已把控制权交回结算。兜底靠它区分「还没打」与「已经打完」——
    // 已打完还抛错只该记一笔，不能把这一战重新算成「没打」。
    let sceneDone = false;
    // 「快速战斗」把整段演出压到 42%，重复刷层时不再被迫看完
    // 三档速度（设置里调）× 快速战斗总开关 × 测试钩子：重复刷层不必看完演出
    const speed = (window.__battleSpeed || 1) * BATTLE_SPEED[Settings.battleSpeed] * (Settings.fast ? 0.42 : 1);
    // 跳过必须当场生效：每个 wait 注册一个唤醒器，点一下战斗面板就结束「当前这一等」，
    // 而不是等这段动画/过场演完才发现点了——Boss 阶段过场原来最长白等 950ms（780+170）。
    let skipWaiter = null;
    const skipNow = () => {
      if (!skipWaiter) return;
      const w = skipWaiter;
      skipWaiter = null;
      w();
    };
    const wait = (ms) => new Promise((resolve) => {
      // 已经点过跳过：后面每一步等待都不再真的等，一口气把演出收掉
      if (skipped) { resolve(); return; }
      const finish = () => {
        clearTimeout(timer);
        if (skipWaiter === finish) skipWaiter = null;
        resolve();
      };
      const timer = setTimeout(finish, ms * speed);
      skipWaiter = finish;
    });

    // 战斗遮幕背后的那张「缩小的棋盘」走 CSS `background-image: var(--bg)`。
    // 小游戏（DOM shim）没有样式引擎，`style` 只是个记账对象 ⇒ 在那儿做全屏快照纯属白花时间，
    // 而画布 toDataURL 是**同步回读 + 编码**，全屏尺寸在真机上能到几百毫秒（2026-12-13 用户报
    // 「打死第一只怪卡几秒」）。判据只用「这个元素有没有真的 CSS」——真 DOM 的
    // `style.backgroundImage` 是空串（已定义），shim 的那份是 undefined。
    const hasCssBg = !!(el.battleScene && el.battleScene.style
      && typeof el.battleScene.style.backgroundImage !== 'undefined');
    if (hasCssBg) {
      const bg = Renderer.snapshot();
      if (bg) el.battleScene.style.setProperty('--bg', `url(${bg})`);
    }

    // 双方形象与棋盘同源：emoji 头像（🧙 / 🦇）在剪影化的塔里像另一个游戏
    Renderer.paintHeroIcon(el.bsHero, 48);
    Renderer.paintIcon(el.bsFoe, info.ch, 48);
    // 章末 Boss 带「第 N 章」标记，玩家能看出自己在塔里的位置
    const bTrait = D.TRAITS && m.trait ? D.TRAITS[m.trait] : null;
    // 第一次碰到某种特性，把规则讲一次，之后不再打扰。
    // 2026-11-20 加练美术焦点B：原来只 log() 一行——而战斗遮罩正盖在 #log 上，
    // 规则等于投递到「被自己挡住的那块面」，玩家要等面板关掉再低头去底缘找。
    // 现在同一个名字块里先念一遍（玩家正看着的地方），日志那行仍留作本局可回查的履历。
    // 不另开一块：战斗面板块数已到顶（首章 5 块、第 5 层 8 块，regress 两条预算断言盯着）。
    // 2026-12-15 04:0x（加练 游戏性 焦点A）：`firstMeet` 现在读 View.traitFirstMeet ——
    // 「碰过但没打赢过」也照样算首遇（输了再战，精灵把规则再念一遍；打赢那一刻才记 traitWon_）。
    // `traitSeen_` 仍在这里写（＝碰过：重看簿的「碰过的怪」按它列，输了也能回去重看）。
    const firstMeet = !!(bTrait && View.traitFirstMeet(s.flags, m.trait));
    if (firstMeet) {
      if (!s.flags['traitSeen_' + m.trait]) { s.flags['traitSeen_' + m.trait] = true; Engine.save(); }
      log(`【${bTrait.name}】${bTrait.tip}`, 'warn');
    }
    // 形状语言：一只都没念过时，精灵只念这一只的规则；等**同一个形**第二次出现，他来一句
    // 「这次不念了，形已经说了」。形状取 `Renderer.__minionArt()[ch].f` 的函数名——那正是
    // 画面上画出来的那个形状（新砖无位图，玩家看到的就是它；有位图的老砖也照这张表判，
    // 「形」在全塔只有一个口径）。只教一次，之后彻底安静。
    let shapeWhy = '';
    try {
      const art = (Renderer.__minionArt && Renderer.__minionArt()) || {};
      const f = art[info.ch] && art[info.ch].f;
      const key = f && f.name ? f.name : '';
      const t = View.shapeTicket(s.flags, key, firstMeet);
      if (t.seen) { s.flags['shapeSeen_' + key] = true; Engine.save(); }
      if (t.taught) { s.flags['shapeTaught_' + key] = true; Engine.save(); }
      shapeWhy = t.note;
    } catch (e) {}
    el.bsName.innerHTML = View.foeName(m, bTrait, firstMeet ? View.traitNote(bTrait) : shapeWhy);
    // 强度预告，全文只有一个读者需求：「这一战要打几回合」。
    // 旧写法 `回合 1 / ${rounds}` 把预告写成了进度条的形状，而演出的刀数 K 是另一个人数
    // （普通压 5 刀 / Boss 压 8 刀，见下方 K = min(rounds, ...)），于是计数会停在第 5 刀、
    // 而分母还写着 13 —— 面板关掉那一刻读作「回合 5 / 13，打着打着就结束了」。
    // 现在这个位置只放预告、整场不动，进度交给血条与刀光（2026-11-20 加练游戏性焦点A）。
    el.bsRounds.textContent = `共 ${pred.rounds} 回合`;
    el.bsHeroHp.textContent = Math.round(heroHp);
    el.bsFoeHp.textContent = Math.round(foeHp);
    el.bsHeroBar.style.width = '100%';
    el.bsFoeBar.style.width = '100%';
    el.bsNumbers.innerHTML = '';
    // 战前面板刚收起（同一帧交接）：遮幕不许淡入，否则玩家会看到「暗面板 → 亮棋盘 → 暗战斗」。
    // 标记一次性消费——下一场从棋盘直接开的战斗仍走常规淡入。
    const fromPrep = prepHandoff;
    prepHandoff = false;
    el.battleScene.classList.toggle('nofade', fromPrep);
    el.battleScene.classList.add('show');
    // 原来这里还有一个 `const panelT0 = Date.now()`（旧「按住面板补阅读」的起算点）——
    // 2026-12-14 删掉按住之后它全仓零读者（探针也没有取过它），2026-12-15 04:0x 一并删，
    // 别再留一个自称「探针用」却没有探针读的变量。
    el.battleScene.classList.remove('hero-win');
    el.bsPhase.classList.remove('show');
    el.bsPanel.classList.remove('said');
    // 战意：只有最终决战会亮，把「打怪有收益」当场说给玩家看
    const zealEl = $('bsZeal');
    if (zealEl) {
      const z = info.dmgBase && info.dmgBase.zeal ? info.dmgBase.zeal : 1;
      zealEl.hidden = z >= 1;
      // 这里的百分比也读引擎的 zealCut（2026-12-15 04:0x）：01:0x 把七句读数收成单源时漏了
      // 这一句——它自己拿倍率 z 乘回百分比（第二份算式，z 就是 zealMulAt），同源后没有第二处了。
      if (z < 1) {
        const zk = Engine.state().flags.killCount || 0;
        zealEl.textContent = `🗡️ 战意 −${Engine.zealCut(zk)}% · 已击败 ${zk} 只`;
      }
    }

    // 盾账（2026-12-13 用户「格挡没有实感」）：这一场有谁在替你挡、各减几成、从几压到几。
    // 数字取引擎 `fightPlan().detail.muls`——扣血那一趟顺手记的 from/to，main 不重算，
    // 所以这行链尾与结算真扣的血必然同一个数（「我算得出、它真按这个数扣」就是实感的全部）。
    // 没有盾就 hidden：大多数战斗这一块根本不出现，不占屏。
    const shield = View.shieldLedger(info.dmgUsed && info.dmgUsed.detail);
    if (el.bsShield) {
      el.bsShield.hidden = !shield;
      if (shield) {
        el.bsShield.innerHTML = shield.html;
        el.bsShield.title = shield.title || '';
      }
    }

    // 本层威胁读数（第 6 层起）：还剩几只、最贵的那只白打要掉多少血。
    // 「先打谁、要不要绕过去」是在战斗外决定的——这一行把它从心里的估数变成屏幕上的数。
    // 只有一行字、不加按钮，数字取引擎同源（与面板上的「承伤 −N」同一个口径）。
    // 2026-11-15 21:5x：时机从「第 4 层」后移到「第 6 层」——第 4 层那一战原本一口气多出
    // 威胁读数 + 架盾 + 缠斗三块（3 个机制同屏），撞「前期每 3 分钟 1 个新机制」的门。
    // 现在每层只加一块：第 4 层架盾 → 第 5 层缠斗 → 第 6 层读数。信息类后移无代价。
    if (el.bsThreat) {
      // skip 掉正在打的这只：它马上倒下，算进「还剩几只 / 最贵」只会让读数变成
      // 「我在打的就是最贵的」——白占一行
      const th = s.floor >= 5 ? Engine.floorThreat(undefined, info.skip) : null;
      // 口径全在 View.threatModel：一只不剩不出现、盾架开改口「架盾后」、破不了防优先
      const tm = View.threatModel(th);
      el.bsThreat.hidden = !tm.show;
      if (tm.show) {
        el.bsThreat.innerHTML = tm.html;
        el.bsThreat.title = tm.title;
      }
    }

    // 打法（2026-11-24 用户报障）：原来格挡/架盾/缠斗是在战斗面板里点的，
    // 而一场战斗只演 5 刀、快速模式下不到两秒——玩家看见按钮时仗已经打完了。
    // 现在这三把打法的选择挪到开战前的「战前」面板（openPrep），
    // 这里只负责把玩家已经选好的打法变成演出与结算口径：
    //   tactic.block = false | true（挡这一场）| 'all'（架盾盖整层）；tactic.tangle = 缠斗。
    const tactic = info.tactic || {};
    const blockOn = !!tactic.block && tactic.block !== 'all';
    const guardOn = tactic.block === 'all';
    const tangleOn = !!tactic.tangle && !blockOn && !guardOn;
    const spreadActive = Engine.blockSpreadActive();
    // 提示行回显这一场按哪种打法结算（玩家在战前点的那一张）；文案走 View.hintPicked，
    // 与「选完必须说清选的是哪一把」这条契约同源。
    // 系统替他举盾的那一场（autoBlock）单独一句话：说「格挡」却不说谁举的，
    // 玩家会以为是自己点错了卡（2026-12-12）。
    const pickedLabel = guardOn ? '架盾' : blockOn ? '格挡' : tangleOn ? '缠斗' : '';
    const autoBlockOn = !!info.autoBlock && blockOn;
    if (el.bsHint) {
      el.bsHint.textContent = autoBlockOn ? View.HINT_AUTO_BLOCK
        : (pickedLabel ? View.hintPicked(pickedLabel) : View.HINT_AUTO);
    }

    // 这一战最终掉多少血：**直接取引擎口径**（main 在 launch 时用同一个 fightDamage 现算，
    // 参数与 Engine.fight 内部完全一致）。旧写法按「玩家点了哪张卡」四选一，
    // 一旦引擎走降级路径（系统自动举盾 / 架盾降成单场挡）就与真实扣血分叉——血条归零、结果打赢。
    const dmgUsed = info.dmgUsed || null;
    const finalDamage = () => (dmgUsed && dmgUsed.damage != null ? dmgUsed.damage : (pred.damage || 0));

    function bars() {
      el.bsHeroBar.style.width = Math.max(0, Math.min(100, (heroHp / heroMax) * 100)) + '%';
      el.bsFoeBar.style.width = Math.max(0, Math.min(100, (foeHp / foeMax) * 100)) + '%';
      el.bsHeroHp.textContent = Math.max(0, Math.round(heroHp));
      el.bsFoeHp.textContent = Math.max(0, Math.round(foeHp));
    }
    function dmgNum(anchor, text, color, shieldPop) {
      const r = anchor.getBoundingClientRect();
      // 盾弹起：只在这一场的第一记挨打时出现（每一刀都弹会把「盾」演成噪声，
      // 而第一记才是「盾先替你接了这一下」的那一拍）。
      if (shieldPop) {
        const p = document.createElement('div');
        p.className = 'bs-shieldpop';
        p.textContent = '🛡';
        p.style.left = r.left + r.width / 2 + 'px';
        p.style.top = r.top + r.height * 0.42 + 'px';
        el.bsNumbers.appendChild(p);
        setTimeout(() => p.remove(), 560 * speed);
      }
      const d = document.createElement('div');
      d.className = 'bs-dmg';
      d.textContent = text;
      d.style.color = color;
      d.style.left = r.left + r.width / 2 + (Math.random() * 26 - 13) + 'px';
      d.style.top = r.top + r.height * 0.35 + 'px';
      el.bsNumbers.appendChild(d);
      setTimeout(() => d.remove(), 820 * speed);
    }

    el.battleScene.onclick = () => { skipped = true; skipNow(); };

    (async () => {
      // 演出刀数：默认压上限（普通 5 / Boss 8）保证节奏；设置「全量回合」时
      // 按真实回合数播放，每一刀都是真实伤害，长战斗不再被均摊
      const K = Settings.fullRounds ? pred.rounds : Math.min(pred.rounds, m.boss ? 8 : 5);
      // Boss 战中一句（2026-11-28 用户口径：一场最多说一次）。
      // 原来血量跨 66% / 33% 各插一段过场，小塔的轮那种几刀就完的仗两段横幅几乎连着出；
      // 现在只留一句，压在血条过半时开口（开口那一拍仍会暂停演出，说完接着打）。
      const LINE = info.line || null;
      let lineSaid = false;
      // 演出里玩家会挨的总承伤：取引擎「真实承伤」（誓约/锁环/格挡/缠斗都算在内）
      let heroDamageLeft = Math.max(0, Math.round(finalDamage()));
      const showPhase = async (ph) => {
        el.bsPhaseTitle.textContent = ph.title;
        el.bsPhaseText.textContent = ph.text;
        el.bsPhase.classList.add('show');
        el.battleScene.classList.add('phasing');
        el.bsPanel.classList.add('said');
        Sound.play('hitBig');
        vibrate([24, 36, 24]);
        await wait(780);
        el.bsPhase.classList.remove('show');
        el.battleScene.classList.remove('phasing');
        await wait(170);
      };

      for (let i = 0; i < K && !skipped; i++) {
        // 这里原来每刀刷一次 `回合 i / pred.rounds`：演出只有 K 刀，K < pred.rounds 时
        // 计数永远停在 K，与分母一起读就是「5 / 13 打完了」。预告已在开面板时一次写定，
        // 这行不再动它——进度由血条与刀光承担（2026-11-20 加练游戏性焦点A）。
        el.bsHero.classList.add('lunge-r');
        await wait(130);
        el.bsHero.classList.remove('lunge-r');
        // 演出回合数与真实回合数不一致时的切血策略——目标是血条「匀速落到底」：
        // 每刀切 foeMax/K（均摊），最后一刀收零头。
        // 旧逻辑两个坑：① 真实刀数 > 演出上限时前期按真实伤害打、最后一刀吃掉剩余全部，
        // 血厚的怪会「前几刀慢慢磨、最后一瞬间清空」；② 真实刀数 < 演出上限时
        // strikesReal < strikesLeft 一成立就整条清空，速杀怪也是「一闪血全没」。
        // 均摊后每刀数字与真实单刀不同（纯演出），但掉血节奏与回合推进一致。
        const per = Math.ceil(foeMax / K);
        const strikesLeft = K - i;                       // 这一刀之后还剩几刀（含本次）
        const strikesReal = Math.ceil(foeHp / Math.max(1, pred.out)); // 现在的血量还差几刀打完
        let cut;
        if (strikesLeft === 1 || strikesReal <= 1) cut = foeHp;
        else cut = Math.min(foeHp, per);
        foeHp = Math.max(0, foeHp - cut);
        bars();
        dmgNum(el.bsFoe, '-' + cut, '#ffd27d');
        el.bsFoe.classList.add('hit');
        Sound.play(cut > heroMax * 0.06 ? 'hitBig' : 'hit');
        await wait(95);
        el.bsFoe.classList.remove('hit');
        if (foeHp <= 0) break;
        if (m.boss && LINE && !lineSaid && !skipped && foeHp / foeMax <= 0.5) {
          lineSaid = true;
          await showPhase(LINE);
        }
        if (i < K - 1 && !skipped) {
          el.bsFoe.classList.add('lunge-l');
          await wait(130);
          el.bsFoe.classList.remove('lunge-l');
          // 演出里玩家挨打次数可能比真实战斗少：按剩余次数均摊，打完正好落在引擎结算值
          const take = Math.max(0, Math.round(heroDamageLeft / (K - 1 - i)));
          heroDamageLeft -= take;
          heroHp = Math.max(0, heroHp - take);
          bars();
          // 有盾的那一场：第一记挨打先让盾弹一下，数字也换成盾的冷蓝——
          // 「这一下是盾接的」得先在眼睛上立住，数字小一点才读得出意义（2026-12-13）。
          const shielded = blockOn || guardOn || spreadActive;
          if (take > 0) dmgNum(el.bsHero, '-' + take, shielded ? '#9fd8ff' : '#ff8f8f', shielded && !shieldPopped);
          if (shielded) shieldPopped = true;
          el.bsHero.classList.add('hit');
          vibrate(12);
          await wait(95);
          el.bsHero.classList.remove('hit');
        }
      }
      // **补最后一记「没演到的」承伤**（2026-12-14 10:0x 打磨，P1）。
      // 循环会提前 break：一刀秒（`strikesLeft === 1`）与点跳过都在 `take` 之前收尾，而 `first`（先攻）
      // 那类的 hits = 回合数 = 1 ⇒ 引擎**确实扣了**这一下。原先只在循环里画浮字，于是这一下没有任何数字：
      // 血条在下面按引擎真值直接落到底，玩家看到的是「莫名其妙掉了 3 点血，谁打的」。
      // 12-14 之前这几乎不可见（后半塔普通怪零伤），重标怪攻基准后 `first` 怪恢复有伤，这条就成了常客。
      // 这里只补浮字（血条落点本来就取引擎真值）；护盾在身时仍按冷蓝 + 盾弹一拍。
      if (heroDamageLeft > 0) {
        const left = Math.max(0, Math.round(heroDamageLeft));
        if (left > 0) {
          const shielded = blockOn || guardOn || spreadActive;
          dmgNum(el.bsHero, '-' + left, shielded ? '#9fd8ff' : '#ff8f8f', shielded && !shieldPopped);
          if (shielded) shieldPopped = true;
          el.bsHero.classList.add('hit');
          vibrate(12);
          await wait(95);
          el.bsHero.classList.remove('hit');
        }
      }
      foeHp = 0;
      heroDamageLeft = 0;
      // 血条落点直接取引擎的「真实承伤」，誓约减伤/锁环减伤/格挡/缠斗都算在内
      heroHp = Math.max(0, s.hp - finalDamage());
      bars();
      // 顶栏同步到「这一战打完」的值：面板与 HUD 不许同时说两个血量
      previewHudHp(heroHp);
      el.bsFoe.classList.add('ko');
      window.__tmKoAt = performance.now();   // 取证：0 血那一刻 → 交还控制权
      el.battleScene.classList.add('hero-win');
      // 怪已 KO、数已结：这一屏从此在等一次点击。提示行还写「自动战斗中」就是谎话，
      // 而它有 370ms–2.6s 那么长（首遇特性那一战要等规则行读完）——正好是最容易被读到的一段。
      if (el.bsHint) el.bsHint.textContent = View.HINT_WIN;
      Sound.play(m.boss ? 'hitBig' : 'hit');
      // 首遇的规则行**不再在收层前扣阅读时间**（2026-12-14 用户：第一只怪 0 血后要等好几秒）。
      // 旧写法按 120ms/字 从面板亮起算，没读够就把 0 血这一屏按住（370ms ~ 2.6s，慢速档 ×1.55
      // 在真机上就是 4 秒）——而这时候输入是锁着的，玩家读到的是「卡住了」，不是「在读规则」。
      // 规则行在**战斗进行中**本来就在面板上写着（`hintEl`），收层后日志也留一行，
      // 设置 → 提示重看（`openHintBook` 的「碰过的怪」组，2026-12-14 20:2x 补）里还能逐条重看，
      // 所以这里只留一个常规拍子：0 血 → 交还控制权，一拍内完成。
      // `firstMeet` 仍用于「讲一次」的记账（traitSeen_*），只是不再拿它按住画面。
      await wait(370);
      el.battleScene.classList.remove('show');
      el.battleScene.classList.remove('hero-win', 'phasing');
      el.bsFoe.classList.remove('ko', 'hit');
      el.bsHero.classList.remove('hit', 'lunge-r', 'lunge-l');
      el.battleScene.onclick = null;
      skipWaiter = null; // 战斗结束必须清掉唤醒器，别让下一次点击去唤醒上一场的等待
      sceneDone = true;
      window.__tmDoneAt = performance.now();
      done({ block: guardOn ? 'all' : blockOn, tangle: tangleOn });
    })().catch((e) => {
      // 演出链上没有第二个人接这个异常：不接的话 done 永不调用，battleBusy 就一直是 true。
      // 已经交出控制权的那类不回滚数值（可能已落盘），但**锁一定要放**——
      // done 就是结算本体（Engine.fight / applyFightResult），它自己抛错时战斗层早在上面收掉了，
      // 场景收掉却不放锁是比「层还开着」更糟的形态：玩家看着空屏点不动，只能刷新。
      if (sceneDone) {
        try { ErrorSink.note('error', 'battle cb: ' + (e && (e.message || e)), (e && e.filename) || 'js/main.js', (e && e.lineno) || 0, 0); } catch (e2) {}
        battleBusy = false;
        refreshHud();
        return;
      }
      abandonBattle(e);
    });
  }

  // ---------- 战斗演出的唯一逃生口 ----------
  // 演出是一段 90 多行、几十个 DOM 引用的 async 链；任何一处抛错（画布尺寸为 0、节点缺失、
  // 音效上下文异常…）都会让 done 永远不调用，而 battleBusy 是全局输入闸门：它卡住，
  // 走格 / 点面板 / 再点怪全部静默失效，战斗层还赖在屏幕上没有关闭按钮——玩家只能刷新，
  // 进度退回上一次存档。所以「这一战没打成」必须有一条明确的出口：解锁、收层、怪留在原地。
  function abandonBattle(e) {
    battleBusy = false;
    prepHandoff = false;   // 交接标记只对「下一次开战」有效：这一战没打起来就得清掉，别漏给后面
    el.battleScene.classList.remove('show', 'hero-win', 'phasing');
    el.battleScene.onclick = null;
    // 探针钩子：演出「开了又收」在无头里可能整个发生在一次轮询之间，只能数次数
    window.__battleAbortCount = (window.__battleAbortCount || 0) + 1;
    if (e) {
      try {
        ErrorSink.note('error', 'battle: ' + (e.message || e), e.filename || 'js/main.js', e.lineno || 0, 0);
      } catch (e2) {}
    }
    warn('这一战没打起来 · 再点一次那只怪');
    refreshHud();
  }

  function applyFightResult(res, tx, ty) {
    const s2 = Engine.state();
    const isBoss = !!res.boss;
    const heavy = res.damage >= Math.max(1, s2.hp) * 0.15;
    impactFX(isBoss ? 3 : heavy ? 2 : res.damage > 0 ? 1 : 0, tx, ty);
    Sound.play(isBoss || heavy ? 'hitBig' : 'hit');
    shakeHp();

    // 阵亡（2026-12-12）：引擎在扣血那一行就 return 了，怪没死、格子没清、金币经验不回血也
    // 不升级。这一屏只剩一件事——把「你倒在哪只手上、挨了多少」说清楚，再进折戟页。
    // 旧写法让结算继续往下走，于是人死了却拿到了这一场的战利品。
    if (res.dead) {
      const dmgShown = View.hpInt(res.damage);
      Renderer.addFloat(`-${dmgShown}`, tx * TN() + TN() / 2, ty * TN() + 6, '#ff8f8f', true);
      log(`死于${res.monster.name}，损失 ${dmgShown} 生命`, 'warn');
      refreshHud();
      if (pendingChain) { pendingChain = null; syncWalkHud(); }
      showDeath(res.monster, res.damage);
      return;
    }
    // 打赢了这只：它的特性算「打赢过」（首遇规则下一局不再重复念）。输掉走上面 res.dead
    // 那条提前 return，所以这里只覆盖赢的那一局——「输了再战精灵还会再开口」的记账点。
    {
      const wm = res.monster;
      if (wm && wm.trait && D.TRAITS && D.TRAITS[wm.trait] && !s2.flags['traitWon_' + wm.trait]) {
        s2.flags['traitWon_' + wm.trait] = true;
        Engine.save();
      }
    }
    const T = TN();
    // 承伤飘字与日志也过同一把尺子：`heavy` 判据仍按真值（阈值不该受显示取整影响），只有字取整
    const dmgShown = View.hpInt(res.damage);
    Renderer.addFloat(`-${dmgShown}`, tx * T + T / 2, ty * T + 6, '#ff8f8f', heavy || isBoss);
    Renderer.addFloat(`+${res.gold}💰`, tx * T + T / 2 - 14, ty * T + 16, '#e8c46a');
    if (res.exp > 0) Renderer.addFloat(`+${res.exp}✨`, tx * T + T / 2 + 14, ty * T + 16, '#9fd8ff');
    if (res.heal > 0) Renderer.addFloat(`+${res.heal}❤`, tx * T + T / 2, ty * T + 26, '#6fe3a0');
    log(`击败${res.monster.name}，损失 ${dmgShown} 生命，获得 ${res.gold} 金币 / ${res.exp} 经验`, 'good');
    // 击杀回血那句必须按**真的给了血的来源**念：灯芯 4×层 / 灰烬之环 2 / 无名之誓 25%
    // 常常一起结算，而旧的死句无论谁给的都说「余烬灯芯亮了一下」——没装灯芯的局也在说谎。
    if (res.heal > 0) log(`${healSrcText(res.healSrc)}：回复 ${res.heal} 生命`, 'good');

    if (res.levelUps > 0) {
      Sound.play('level');
      Renderer.ring(s2.x, s2.y, 'rgba(255,224,138,0.9)', TN() * 2.6, 560);
      // 2026-12-11 用户：「升级之后的 +属性 提示停留得再久一点，太快消失没爽感、也不知道加了什么」。
      // 旧做法只有一枚「LEVEL UP」飘字（1.25 秒）＋顶部日志一行（马上被下一条顶掉）。
      // 现在换成一张停得住的升级卡（时长单源在 render.js 的 `LEVEL_CARD_MS`，别在这儿写秒数）：
      // 「LEVEL UP」飘字保留但缩短为同卡的重音（同屏出现，卡负责读，字负责爽）。
      Renderer.addFloat('LEVEL UP', s2.x * TN() + TN() / 2, s2.y * TN() - 8, '#ffe08a', true, 1900);
      const g = D.growth || { atk: 1, def: 1, defEvery: 2, maxHp: 2 };
      let dg = 0;
      for (let lv = s2.level - res.levelUps + 1; lv <= s2.level; lv++) {
        if (!g.defEvery || lv % g.defEvery === 0) dg++;
      }
      // 灯油可叠：与 engine.levelUp 同一条（+2/层），日志里的数不许各写一份
      const gain = g.maxHp + 2 * Engine.relicCount('vigor');
      // 卡片与日志同源：三项增量都从 g / dg 现算，卡上写的必须等于真到手的
      const rows = [];
      if (g.atk * res.levelUps > 0) rows.push({ label: '攻击', value: g.atk * res.levelUps, color: '#ffcfc4' });
      if (g.def * dg > 0) rows.push({ label: '防御', value: g.def * dg, color: '#c9e8ff' });
      if (gain * res.levelUps > 0) rows.push({ label: '生命', value: gain * res.levelUps, color: '#a9f0c4' });
      Renderer.levelUpFx(s2.x, s2.y, { lv: s2.level, rows });
      log(`升级！Lv.${s2.level}　攻击+${g.atk * res.levelUps}　防御+${g.def * dg}　生命+${gain * res.levelUps}`, 'gold');
    }
    if (res.boss) {
      const m = res.monster;
      // 章末锁匠倒下：与拾取遗物同级别的舞台，红色调
      relicShowcase(s2.x, s2.y, 'boss');
      log(m.defeat || `${m.name}倒下了。`, 'gold');
      Engine.save();
      Sound.stopMusic();
      if (res.chapter) {
        const ch = D.chapters[res.chapter - 1];
        if (ch) {
          log(`${ch.title} 完成 · ${ch.theme}`, 'gold');
          warn(`**${ch.title} · 完**`, null, 'info');
        }
      }
      if (res.finalBoss) {
        if (Engine.revealCore()) {
          log('塔顶后面露出一段窄梯，往上还有一层。', 'gold');
          sayHint('coreReveal');
          // 2026-12-22：环/爆点原来写死旧地图的 (9,2)，46 层重排后 gate 在 [3,1]——
          // 特效放错格、玩家看不见楼梯；改从本层 gate 现取。
          const gg = (D.floors[s2.floor] && D.floors[s2.floor].gate) || [9, 2];
          Renderer.ring(gg[0], gg[1], 'rgba(255,225,150,0.9)', TN() * 2.4, 720);
          Renderer.burst(gg[0] * TN() + TN() / 2, gg[1] * TN() + TN() / 2, {
            count: 16, colors: ['#ffe6a8', '#ffd27d'], speed: 110, life: [500, 900],
          });
          Sound.play('relic');
        } else {
          log('塔顶后面像是有一道缝，但你看不出门道。', 'warn');
        }
      }
      // 战后对白读完，再结算这一章：三条规矩 + 锁环三选一
      if (res.after) playStory(bossScript(res.after, s2), () => { if (res.echo) openEcho(res.echo); });
      else if (res.echo) setTimeout(() => openEcho(res.echo), 240);
    }
    if (res.damage > 0 && (!s2.flags.worstHit || res.damage > s2.flags.worstHit)) {
      s2.flags.worstHit = res.damage;
      s2.flags.worstName = res.monster.name;
      Engine.save();
    }
    if (s2.flags.coreClear && !s2.flags.heart) {
      log('锁芯空了。那颗石头还在跳——你可以带走它，也可以让它留在这儿。', 'gold');
    }
    Achievements.evaluate('kill', s2, notifyAchievement);
    refreshHud();
    // 战后死亡结算：`over` 是唯一的生死旗（2026-12-12）。
    // 旧判据写成 `s2.over && s2.hp <= 0`——只要有任何回血（灯芯/灰烬环/升级）把血从 0 抬回来，
    // 折戟页就不弹了，屏幕上留下一具 0 血却站着的活人。引擎现在致死当场返回 res.dead，
    // 这里再兜一层：over 一置位就结算，不看 hp 还剩几滴。
    if (s2.over) showDeath(res.monster, res.damage);
    // 连续寻路（2026-12-11）：这一只打完了，从人现在站的格接着走剩下的路。
    // 打 Boss 不接——章末回响 / 锁环三选一是玩家的决定，链不许替他按过去。
    if (pendingChain) {
      if (isBoss) { pendingChain = null; syncWalkHud(); }
      else setTimeout(resumeChainIfAny, 140);
    }
  }

  // ---------- 死亡：塔收下了这一局 ----------
  // 败局不借用胜局的金色面板：endOverlay 挂 death-mode，整块转铁灰冷调；
  // 「折戟」塔印只在此处出现，不参与 bestSeal 竞争。履历/目标照常给出——败局也有下一局。
  let deathShown = false;
  // 首局结算：把「下一局可以立誓」做成一张小卡。只写名字与解锁方式，
  // 具体规则在立誓页每张卡上写全——这里不重复六段文案。
  function renderNextVow(first) {
    const box = $('nextVow');
    if (!box) return;
    box.hidden = !first;
    if (!first) { box.innerHTML = ''; return; }
    const ids = ['mercy', 'ascetic', 'guard', 'greed', 'nameless'];   // 与 D.vows 声明顺序 / 价目同序（2026-12-02）
    box.innerHTML = `<div class="nv-title">下一局开局可以立誓</div>`
      + `<div class="nv-chips">${ids.map((id) => `<span class="nv-chip">${VowIcons.icon(id, 14)} ${D.vows[id].name.replace('之誓', '')}</span>`).join('')}</div>`
      + `<p class="nv-note">开局三条路越难走、留下的 ✦ 越多；这些助力用 ✦ 解锁，永久可选。</p>`;
  }

  // 结算标签：View 出数据（哪几行、各是什么数），这里只翻译成标签——
  // 「同一件事两页各写一遍」是这一屏过去两种口径的来源，翻译层不许再塞判断
  function renderEndStats(rows) {
    $('endStats').innerHTML = rows.map((r) => `<div>${r.label} <b>${r.value}</b>${r.sub ? ` <small>${r.sub}</small>` : ''}</div>`).join('');
  }
  function renderMemory(m, extra) {
    const wrap = $('endMemory');
    if (!wrap) return null;
    wrap.innerHTML = `<div class="mem-grid">${m.items.map((t) => `<div>${t}</div>`).join('')}</div>`
      + (extra || '')
      + (m.goals.length ? `<div class="mem-goals">${m.goals.map((g) => `<span>▸ ${g}</span>`).join('')}</div><p class="mem-note">${m.note}</p>` : '');
    return wrap;
  }
  const memInput = (mode, floorNow) => ({
    mode, floorNow, floorLabel: D.floorLabel,
    mem: Meta.memory, vows: D.vows, ember: Meta.ember, hasVow: (id) => Meta.has(id),
  });

  function showDeath(monster, damage) {
    if (deathShown) return;
    deathShown = true;
    stopWalk();
    clearResume();
    Sound.stopMusic();
    Sound.stopMotif();
    Sound.play('hitBig');
    const s = Engine.state();
    // 折戟页会重演（2026-12-04 自检）：这一页是对局的终局，可「终局之后还在读这一页」是常态——
    // 玩家看完就切走 / 自更新重载 / webview 被系统回收。再进来点「继续游戏」，读到的是
    // `over:true, hp:0` 那一档：怪一律 idle（点了没反应）、这一页也再进不来——一条 0 血的死局。
    // 所以读档时把这一页重弹一次，但**入账只许一次**：`flags.died` 就是「这一局已经结过账」的凭据。
    const settled = !!s.flags.died;
    s.flags.died = true;
    if (!REDUCED()) {
      Renderer.shake(500, 8);
      Renderer.burst(s.x * TN() + TN() / 2, s.y * TN() + TN() / 2, {
        count: 26, colors: ['#ff8f8f', '#c9524a', '#5a2020'], speed: 120, life: [500, 1100], grav: 70, size: [2, 4],
      });
    }
    const vowDef = D.vows[s.flags.vow] || D.vows.none;
    const sum = Engine.summary();
    const seal = 'fall';
    const sealDef = SEALS[seal];
    // 败局余烬也走 view.emberModel（mode:'death'）：此前这里是 `floor(击杀/5)` 的第二份实现，
    // 与胜局口径各算各的（单价 2 倍、锁环不算、塔心碎片 +8 落空）。见 view.js emberModel 顶部。
    const ember = emberOf(s, 0, vowDef, 'death');
    const emberGain = ember.total;
    $('endEmoji').textContent = '💀';
    $('endTitle').textContent = '塔收下了你';
    $('endDesc').textContent = `你倒在了${monster ? monster.name : '塔里'}的手里。塔把这一局的余烬收进墙上，等下一个人。`;
    $('endBody').textContent = '';
    // 立过誓的局，死法也带一句誓的回声（文案仍只有 data.js 那一份，与胜局同源）
    // 层号一处换算：深度走 D.depthText（＝「无名塔 第 4 层」，与 HUD 的塔内层号同一个数）。
    // 曾把 `s.floor`（0 基索引）交给 View 自己 +1：主塔上碰巧对，矮塔（13..21）读出「第 14 层」。
    $('endEpi').textContent = `${D.depthText(s.floor)} · 挨了 ${damage} 点。塔不怪你——它只是照章办事。`
      + (vowDef.echo ? ' ' + vowDef.echo : '');
    const score = View.endScoreModel({
      mode: 'death', sealName: sealDef.name, sealDesc: sealDef.desc,
      // 顶行只放塔内层号（HUD 那个数），塔名留给上一行的 endEpi 与下面的「深度」标签——
      // 4 段预算放不下「败局 · 无名塔 第 4 层 · 击杀 · 用时」，而**数**必须与同屏其它三处一致。
      ending: s.ending, depth: D.depthText(s.floor), depthTop: `第 ${D.floorNo(s.floor)} 层`,
      kills: s.flags.killCount || 0,
      time: sum.time, ember: emberGain,
    });
    $('endScore').innerHTML = `<span class="es-top"><span class="es-grade ${score.cls}" data-seal="${score.cls}">${score.name}</span>
      <span class="es-num">${score.num}</span></span>
      <span class="es-meta">${score.meta}</span>`;
    $('endScore').title = score.title;
    // 明细与胜局同一块：只给一个总数，玩家读不出「这 7 点是哪来的」——而败局恰恰最需要
    // （「死在半路也有收获」这件事，此前只能靠立誓页那句反着说「通关留下的」去猜）
    const ed = $('endEmberDetail');
    if (ed) {
      if (settled) {
        // 重演时不能摆「之前 → 现在」那张明细：余烬总额里已经含了这一局，再按 before/after 算一遍
        // 会写成「之前 X、现在 X+N」，而实际总额就是 X——明知对不上还要给两个数，比不给更坏。
        ed.innerHTML = `<span class="ed-note">这一局的余烬已经记在墙上了${emberGain > 0 ? `（+${emberGain} ✦）` : ''}——从这里站起来，这一次倒下不会再算一次。</span>`;
      } else {
        // 明细与胜局同一块、同一个拼装函数：空态（死在半路、击杀不足一档）由 View 交代「差几只」
        ed.innerHTML = View.emberDetailHtml({
          parts: ember.parts, total: emberGain, before: Meta.ember,
          killCount: ember.killCount, killStep: ember.killStep,
        });
      }
    }
    const adUsedDeath = s.flags.adsUsed || 0;
    // 「这一局比以往走得都远」——折戟页唯一的个人纪录瞬间，也是玩家最想告诉别人的那一下。
    // **必须在 recordRun 之前取**：它会把本局写进 mem.deepest，之后再比就是自己跟自己比，
    // 永远不成立（一圈绿、永远不触发）。首局 prevDeepest 是 0，人人「最远」，那句话没有分量。
    // 不加奖励、不动榜单排序，只说一句真话——分享红线是「情绪高点触发、分享与否奖励一致」。
    const prevDeepest = Meta.memory.deepest || 0;
    const newDeepest = prevDeepest > 0 && D.progressNo(s.floor) > prevDeepest;
    $('endTag').textContent = score.tag
      + (newDeepest ? ` · 破纪录：走得最远的一次（上次 ${D.floorLabel(prevDeepest)}）` : '')
      + (adUsedDeath ? ` · 视频助力 ${adUsedDeath} 次` : '');
    // 首局没立过誓（面板只给确认卡）：结算页给一张「下一局预告」卡
    renderNextVow((Meta.memory.runs || 0) === 0);
    // 余烬 / 履历 / 漏斗只在第一次进这一页时入账：重演时再入一次＝同一局发两遍余烬
    // （折戟是跨局收集，多发的那份直接改了下一次立誓的可用范围）
    if (!settled) {
      Meta.recordRun({ ending: null, won: false, vow: s.flags.vow || 'none', fullChapters: 0, heart: null, floor: D.progressNo(s.floor), time: sum.time, seal, ember: emberGain });
      Funnel.push('run_end', { n: Meta.memory.runs, won: 0, floor: D.progressNo(s.floor), seal, time: sum.time, dmg: s.damageTaken || 0, dec: decSummary(s), sinceLoad: Math.max(0, Math.round((Date.now() - LOAD_AT) / 1000)) });
      Meta.add(emberGain);
    }
    // 折戟里程碑：recordRun 之后喂事件，falls 已含本次（3 次「塔的常客」/ 10 次「不死不休」）
    const deathState = Object.assign({}, s, { flags: Object.assign({}, s.flags, { falls: Meta.memory.falls }) });
    Achievements.evaluate('dead', deathState, notifyAchievement);
    // 摘要：内容与那条「差一次折戟解锁成就」的预告都在 View 里定，一次性写完（原先写两遍再 +=）
    // 血线（2026-12-02 12:2x）：`s.flags.hpT` 是引擎逐层记的「进门时还剩多少」，这里只把进度号
    // 翻译成人话（`D.floorLabel`）——刻度换算只有这一处，View 那边只负责造句。
    $('endBrief').innerHTML = View.deathBrief({
      worstHit: s.flags.worstHit, worstName: s.flags.worstName,
      collectNew: s.flags.collectNew, falls: Meta.memory.falls || 0,
      hpLine: View.hpLine(s.flags.hpT, D.floorLabel),
    }).map((t) => `<span>${t}</span>`).join('');
    // 败局也给「塔的记忆」：同一套履历 + 下一局目标——死不是终点，是排队重来的理由
    const memWrap = renderMemory(View.memModel(memInput('death', D.progressNo(s.floor))));
    if (memWrap) {
      memWrap.classList.remove('open');
      // 死亡页默认收起履历与目标（焦点 B：刚死的人只想立刻重开，履历是回头才看的）。
      // 胜局不折：那是值得读的时刻。按钮每次重建，避免上一局残留。
      const oldTg = el.endOverlay.querySelector('.mem-toggle');
      if (oldTg) oldTg.remove();
      const tg = document.createElement('button');
      tg.type = 'button';
      tg.className = 'mem-toggle';
      tg.textContent = '塔的记忆 ▾';
      tg.onclick = () => {
        const open = memWrap.classList.toggle('open');
        tg.textContent = open ? '收起 ▴' : '塔的记忆 ▾';
      };
      memWrap.insertAdjacentElement('beforebegin', tg);
    }
    renderEndStats(View.deathStatsModel({
      foe: monster ? monster.name : '塔里',
      depth: D.depthText(s.floor), sealName: sealDef.name,
      kills: s.flags.killCount || 0, vowName: vowDef.name, time: sum.time,
    }));
    // 败局也给码（2026-11-29 09:5x 加练 社交）：这一格此前写死「—— 未达结局 ——」，
    // 而全塔绝大多数局都死在半路——「我死在第 9 层」正是最想发出去的一句，社交口却只开在通关那一屏。
    // 码里 `floor` 就是倒下的那一层；`ending` 这一局是 null ⇒ 编成 'd'（v7 的三态，见 challenge.js 顶部）。
    // 这条渠道 09:5x 那版写的是「落 'p'，靠 endOf 按层号拦」——那条拦法漏了塔顶：死在衡手里 floor 也是 22，
    // 读出来是「铁与霜」（没打完的人被榜写成通关）。所以 2026-11-29 加练 社交 把第三态写进码里。
    // 誓约/塔印/回响按败局实际值填：败局没有决战余裕、没有回响章；塔印 `fall` 不在 SEAL_CODE 里 → 编成空。
    sum.vow = s.flags.vow || 'none';
    sum.seal = seal;
    sum.goals = 0;
    sum.margin = null;
    sum.daily = Daily.tagAtSettle((s.flags && s.flags.daily) || '') || null;
    writeEndCode(sum);
    const codeHint = $('endCodeHint');
    if (codeHint) {
      codeHint.hidden = false;
      // 这里与同屏其余四处同一个刻度（塔名 + 塔内层号）。此前**故意**留进度号，理由是「标题也是进度号」——
      // 那条理由在 03:3x 收口时一起撤了：全屏统一成人话，码里存什么玩家读不到也不必知道。
      codeHint.textContent = `这串码记的是你倒在${D.depthText(s.floor)}——发给朋友，他贴进名录就看得见你走到哪儿。`;
    }
    // 自己贴自己的败局码：名录里只有通关局（`saveBoard` 只在胜局调），
    // 光靠 `isMine(rec, loadBoard())` 认不出这一局 ⇒ 会被当成一位朋友进榜，
    // 榜上多一行「挑战·自己」。最近一局单独存一份，两处收码口都按它再判一次。
    saveLastRun(sum);
    if (window.__tm) window.__tm.lastRun = {
      ending: null, vow: s.flags.vow || 'none', floor: D.progressNo(s.floor), time: sum.time,
      steps: sum.steps, seal, goals: 0,
      // 败局也要带日签：微信好友榜回的是托管数据，不带这一位就只能进「全部」档，
      // 而「今日一塔」正是最想跟人比的那一档（好友榜与今日榜此前是两条不相交的线）。
      // 与胜局同一道判定：跨零点的局日签已过期，按普通局上报，不把别人挤进一个不存在的日子。
      daily: Daily.tagAtSettle((s.flags && s.flags.daily) || ''),
    };
    el.endOverlay.classList.add('show', 'death-mode');
    refreshStartBadges();
    adOfferRevive();
  }

  // ---------- 激励视频卡点（IAA）：接口在 js/ads.js，默认恒不可用 ----------
  // 提审前 Ads.available() 恒 false → 按钮不出现，玩家看到的流程一个字都没变。
  // 接 SDK 只改 ads.js；这里的领奖动作在 mock 模式下也可完整走通（回归可测）。
  function adOfferRevive() {
    // 先摘旧按钮，再判要不要生成新的（2026-12-15：摘按钮原先写在 Ads.available() 之后，
    // 玩家在设置里关掉模拟广告后，死亡页上那只旧按钮还留着——点了才报「没广告」）。
    const stale = el.endOverlay.querySelector('#btnAdRevive');
    if (stale) stale.remove();
    if (!window.Ads || !Ads.available()) return;
    // 顺序反过来的那次事故：复活后只关了面板、按钮还挂在 DOM 里，第二次死亡时
    // 「每局一次」提前 return，旧按钮却还在——玩家点它还能再复活一次（无限续命）。
    const s0 = Engine.state();
    if (!s0) return;
    // 每局一次，不是抠门：无限续命会让「死」不再是一条信息，后面的层也不必再算了。
    // 平衡基准（sim 全清 3.4 万承伤 / 终局 62.6%）跑的就是「死一次就结束」这条线。
    if ((s0.flags.adRevived || 0) >= 1) return;
    const left = Ads.left('revive');
    if (!Ads.ready('revive') || left <= 0) return;
    const actions = el.endOverlay.querySelector('.actions');
    if (!actions) return;
    const btn = document.createElement('button');
    btn.className = 'btn ad-cta';
    btn.id = 'btnAdRevive';
    const label = '📺 看一段视频 · 从这一层重来';
    const note = `<small class="ad-note">${Ads.SLOTS.revive.note} · 今日还剩 ${left} 次 · 塔里的怪也会回来</small>`;
    btn.innerHTML = label + note;
    btn.onclick = () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '视频播放中…';
      Ads.show('revive', (ok, why) => {
        if (!ok) {
          btn.disabled = false;
          btn.innerHTML = label + note;
          // 「没看完」与「这会儿没广告」是两件事，说法必须分开：
          // 前者是玩家的选择（不罚），后者是系统没货（更不该让玩家以为自己看漏了）。
          warn(why === 'unfilled'
            ? '这会儿没有视频可放——塔还在等，走原路吧。'
            : '视频没看完，这次不算——塔还在等。');
          return;
        }
        reviveFromAd();
      });
    };
    actions.insertAdjacentElement('beforebegin', btn);
  }

  // 广告复活：回到本层入口快照（这一层的怪与进度重来，是复活的代价），血量抬到四成
  function reviveFromAd() {
    const s0 = Engine.state();
    if (!s0 || !s0.over) return;
    const floor0 = s0.floor;
    // 广告相关计数必须跨过快照回滚：restoreFloor 会用本层入口的 flags 整份覆盖，
    // 记在 flags 里的「本局已复活」会被抹回 0 —— 那就成了无限复活（每次死都从快照重来）。
    // 这里先把所有 ad* 字段捞出来，恢复后原样写回，再各自 +1。
    const keep = {};
    Object.keys(s0.flags || {}).forEach((k) => { if (k.indexOf('ad') === 0) keep[k] = s0.flags[k]; });
    // 两条路（有本层快照 / 极早期没快照）在这一步是同一件事：进度不动，血按 maxHp 的四成拉回来。
    // 此前写成 if/else 两支、两支的算式一字不差——复制粘贴的第二份实现（把 0.4 调到 0.5 只改一支，
    // 「有没有快照」就成了两种复活强度，而快照缺失只发生在极早期死亡，谁也不测那条路）。
    Engine.restoreFloor();
    const s = Engine.state();
    s.over = false;
    s.won = false;
    s.hp = Math.max(1, Math.round((s.maxHp || 1000) * 0.4));
    Object.keys(keep).forEach((k) => { s.flags[k] = keep[k]; });
    s.flags.adRevived = (keep.adRevived || 0) + 1;
    s.flags.adsUsed = (keep.adsUsed || 0) + 1;
    // 站起来了就不再是「结过账的死局」：下一次倒下要重新走一遍余烬与履历
    s.flags.died = false;
    Ads.spend('revive');
    Engine.save();
    deathShown = false;
    endShown = false;
    el.endOverlay.classList.remove('show', 'death-mode');
    Renderer.setAmbient(s.floor);
    refreshHud();
    Sound.play('level');
    // 「回到四成」的底数（maxHp）玩家端零显示，且换塔会缩回该塔起始值 ⇒ 这句报的是一个他看不见的
    // 百分比（与 12-11 20:0x / 12-14 18:0x 的「回血百分比没底数」同族）。复活刚写完血，直接报那个数：
    // 他抬头看顶栏就是同一个数，能对上，也不用知道 maxHp 是什么。
    warn(`**从第 ${D.floorNo(floor0)} 层重新站起来**：生命回到 ${s.hp} 点，这一层的怪也回来了。`, null, 'info');
  }

  // 结算页「余烬翻倍」：只在通关结算用。
  // 为什么是余烬而不是金币/属性：余烬只解锁誓约，是跨局收集，不碰本局数值——
  // 让它成为广告的主要去处，榜单的「这一局打得怎么样」才是干净的。
  function adOfferDouble(emberGain, host) {
    if (!window.Ads || !Ads.available() || !emberGain || !host) return;
    const s0 = Engine.state();
    if (!s0 || (s0.flags.adEmber || 0) >= 1) return;
    const left = Ads.left('ember');
    if (!Ads.ready('ember') || left <= 0) return;
    const btn = document.createElement('button');
    btn.className = 'ad-cta ad-cta-inline';
    const label = `📺 看一段视频 · 这一局余烬翻倍 <b>+${emberGain} ✦</b>`;
    btn.innerHTML = `${label}<small class="ad-note">${Ads.SLOTS.ember.note} · 今日还剩 ${left} 次</small>`;
    btn.onclick = () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '视频播放中…';
      Ads.show('ember', (ok, why) => {
        const s = Engine.state();
        if (!ok || !s) {
          btn.disabled = false;
          btn.innerHTML = `${label}<small class="ad-note">视频没放完就不发奖</small>`;
          if (why === 'unfilled') warn('这会儿没有视频可放——这一局的余烬就按原样收了。', null, 'info');
          return;
        }
        Ads.spend('ember');
        s.flags.adEmber = 1;
        s.flags.adsUsed = (s.flags.adsUsed || 0) + 1;
        Engine.save();
        Meta.add(emberGain);
        const done = document.createElement('span');
        done.className = 'ad-done';
        done.textContent = `✦ 余烬翻倍 +${emberGain}（已入账）`;
        btn.replaceWith(done);
        refreshStartBadges();
      });
    };
    host.insertAdjacentElement('afterend', btn);
  }

  // ---------- 商店「秤上赊一笔」 ----------
  // 唯一直接给资源的卡点，所以闸最紧：每层一次 / 每局两次 / 每日三次（每日量在 ads.js）。
  // 金额随层数微涨但封顶 80 金——够补一件小货或两把钥匙，不够堆出一套攻防。
  function supplyGold(floor) { return Math.min(80, 30 + 3 * Math.max(0, floor | 0)); }

  function renderShopAd() {
    const host = $('shopAdSlot');
    if (!host) return;
    // 2026-12-15（同 12-13 用户报障「商店购买同一东西会卡顿或者闪一下」的残留那半）：
    // 原先这里无条件 `host.innerHTML = ''` 再把「看一段视频 · 秤上赊 N 金」那颗按钮重建一遍，
    // 而购买后必走 refreshHud → renderShop → 这里 ⇒ 每买一次，那颗按钮节点就被拆掉重插一次。
    // 模拟广告改成默认开启后它常态可见（12-13 那会儿默认关着，才没人再看见），
    // 玩家连买同一件时读到的就是「下面那颗按钮闪了一下」。
    // 现在先算签名（空 / 已赊过那行灰字 / 按钮上的金额·剩余次数·层），相同就一个节点都不碰。
    const s = Engine.state();
    let sig = 'off', kind = '', gold = 0, left = 0, f = 0;
    if (window.Ads && Ads.available() && s) {
      f = s.floor;
      if (s.flags['adSupply_f' + f]) {
        sig = 'done|' + f;
        kind = 'done';
      } else if ((s.flags.adSupply || 0) < 2) {
        left = Ads.left('supply');
        if (Ads.ready('supply') && left > 0) {
          gold = supplyGold(f);
          sig = `btn|${f}|${gold}|${left}|${Ads.SLOTS.supply.note}`;
          kind = 'btn';
        }
      }
    }
    if (host.dataset.sig === sig) return;
    host.dataset.sig = sig;
    host.innerHTML = '';
    // 已赊过：留一行灰字而不是凭空消失——玩家刚点完就没了会以为没成功。
    if (kind === 'done') {
      const p = document.createElement('p');
      p.className = 'ad-note-line';
      p.textContent = '这一层的账已经赊过一次了，出层再来。';
      host.appendChild(p);
      return;
    }
    if (kind !== 'btn') return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ad-cta';
    btn.id = 'btnAdSupply';
    const label = `📺 看一段视频 · 秤上赊 <b>${gold} 金</b>`;
    btn.innerHTML = `${label}<small class="ad-note">${Ads.SLOTS.supply.note} · 今日还剩 ${left} 次</small>`;
    btn.onclick = () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '视频播放中…';
      Ads.show('supply', (ok, why) => {
        const st = Engine.state();
        if (!ok || !st) {
          btn.disabled = false;
          btn.innerHTML = `${label}<small class="ad-note">视频没放完就不记账</small>`;
          if (why === 'unfilled') warn('这会儿没有视频可放——货还是那些货。', null, 'info');
          return;
        }
        Ads.spend('supply');
        st.gold += gold;
        st.flags['adSupply_f' + f] = true;
        st.flags.adSupply = (st.flags.adSupply || 0) + 1;
        st.flags.adsUsed = (st.flags.adsUsed || 0) + 1;
        Engine.save();
        Sound.play('buy');
        log(`秤上赊了 **${gold} 金**——记在账上，出塔前还。`, 'gold');
        refreshHud();
        renderShop();
      });
    };
    host.appendChild(btn);
  }

  // ---------- 祭坛「把行李再翻一遍」 ----------
  // 三选一抽到全不合用是真实的挫败（这一层的行李本来就只有一次），换一批是补救，不是变强。
  // 每座祭坛一次，且换出来的那批至少有一件是新的——「换了个寂寞」比不给换更伤。
  let curAltar = null; // { floor, count, ids }：当前这批，重抽时用来避开

  function renderAltarAd() {
    const host = $('altarAdSlot');
    if (!host) return;
    host.innerHTML = '';
    if (!window.Ads || !Ads.available()) return;
    const s = Engine.state();
    if (!s) return;
    const f = s.floor;
    if (s.flags['adReroll_f' + f]) return;
    const left = Ads.left('reroll');
    if (!Ads.ready('reroll') || left <= 0) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ad-cta ad-cta-inline';
    btn.id = 'btnAdReroll';
    const label = '📺 看一段视频 · 把行李再翻一遍';
    btn.innerHTML = `${label}<small class="ad-note">${Ads.SLOTS.reroll.note} · 今日还剩 ${left} 次</small>`;
    btn.onclick = () => {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '视频播放中…';
      Ads.show('reroll', (ok, why) => {
        const st = Engine.state();
        if (!ok || !st) {
          btn.disabled = false;
          btn.innerHTML = `${label}<small class="ad-note">视频没放完就不翻</small>`;
          if (why === 'unfilled') warn('这会儿没有视频可放——这批就这批吧。', null, 'info');
          return;
        }
        Ads.spend('reroll');
        st.flags['adReroll_f' + f] = true;
        st.flags.adsUsed = (st.flags.adsUsed || 0) + 1;
        Engine.save();
        rerollAltar();
      });
    };
    host.appendChild(btn);
  }

  // 重抽一次：最多试 3 次，取「至少有一件与上一批不同」的那批；池子太小（快拿光了）时接受重复。
  function rerollAltar() {
    if (!curAltar) return;
    const s = Engine.state();
    // 同一次祭坛已经结算过了：重抽按钮还在屏上（260ms 收起动画里），别让它再摆一批新卡。
    if (s.flags['altar_f' + s.floor]) return;
    const old = new Set(curAltar.ids);
    let choices = Engine.altarChoices(curAltar.count);
    for (let i = 0; i < 2; i++) {
      if (choices.some((id) => !old.has(id))) break;
      choices = Engine.altarChoices(curAltar.count);
    }
    const m = View.altarModel({ floor: s.floor, choices, relics: D.relics, counts: altarCounts(), caps: altarCaps() });
    if (m.empty) return;
    curAltar.ids = choices.slice();
    paintAltarCards(m.cards);
    Sound.play('door');
    warn('行李底下的东西翻了个面——**还是只能带走一件**。', null, 'info');
    renderAltarAd();
  }

  function altarCaps() {
    const out = {};
    Object.keys(D.relics).forEach((id) => { out[id] = D.relicLayerMax(id); });
    return out;
  }
  function paintAltarCards(cards) {
    el.altarCards.innerHTML = cards.map((r) => {
      // 叠层行已是成品（`View.altarModel` 的 `tag`）：有封顶的写「已 2/3 层」，
      // 这里只负责贴，不再自己拼——拼第二遍就是第二份口径（2026-12-12）。
      const tag = r.tag ? `<span class="ac-have">${r.tag}</span>` : '';
      return `<button class="altar-card" data-id="${r.id}">
        <span class="ac-emoji">${r.emoji}</span>
        <span class="ac-name">${r.name}</span>
        <span class="ac-desc">${r.desc}</span>
        ${tag}
      </button>`;
    }).join('');
    el.altarCards.querySelectorAll('.altar-card').forEach((b) => {
      b.addEventListener('click', () => chooseAltar(b.dataset.id));
    });
  }

  // ---------- 广告演示条（?adsdemo=1 / 设置页「广告位演示」） ----------
  // 验收用的「这是假的」标记：放一条细带在屏幕底部，五个卡点在演示模式下还会多一个「演示」角标。
  // 验收最容易卡住的是「今日次数用完了 → 按钮不见了、以为坏了」，所以带一个当场重置额度的出口。
  // force=true：从设置页刚打开演示模式，此时 Ads.demo() 已是 true，但这条带子还没挂。
  function mountAdDemo(force) {
    if (!window.Ads || typeof Ads.demo !== 'function') return;
    // 2026-12-15 用户「广告现在是模拟广告就行」：模拟广告默认就开，但**这条常驻开发条默认不挂**——
    // 它连同「重置额度」按钮会挤占结算页可点元素预算（≤4），还会留一个 60×19 的小触控目标。
    // 只有明确打开演示时才露（?adsdemo=1，或设置里手动点开的 '1'——默认开关不写盘）。
    let explicitBar = /[?&]adsdemo=1(?:&|$)/.test(String(location.search));
    try { if (localStorage.getItem('towermates_ads_demo_v1') === '1') explicitBar = true; } catch (e) {}
    if (!force && !(Ads.demo() && explicitBar)) return;
    // 已挂过就不重复挂：设置页反复点开关会叠出好几条演示带
    if (document.querySelector('.ad-demo-bar')) return;
    document.body.classList.add('ad-demo');
    const bar = document.createElement('div');
    bar.className = 'ad-demo-bar';
    bar.innerHTML = '<span>演示广告 · 视频是假的，只验位置与流程</span>'
      + '<button type="button" id="adDemoReset">重置额度</button>';
    document.body.appendChild(bar);
    const reset = bar.querySelector('#adDemoReset');
    if (reset) reset.addEventListener('click', () => {
      Ads.resetQuota();
      warn('演示：今日额度已重置，五个卡点都回来了。', null, 'info');
    });
  }

  // 关掉演示：带子、角标、还没关的假播放器一起收（否则关了开关，屏幕上还挂着「演示广告」）
  function unmountAdDemo() {
    document.body.classList.remove('ad-demo');
    const bar = document.querySelector('.ad-demo-bar');
    if (bar) bar.remove();
    const fake = document.getElementById('adFake');
    if (fake) fake.remove();
  }

  // ---------- 章末回响：击败章末锁匠 → 锁环三选一 ----------
  let curEcho = null;
  function openEcho(echo) {
    if (!echo) return;
    curEcho = echo;
    const s = Engine.state();
    setChapterColor(echo.chapter * 3 - 1); // 该章章末层的索引（2 / 5 / 8 / 11）
    // 这一屏的规则（拿过没有 / 已装几枚 / 候选与已有的摆法）全在 View 里，main 只翻译
    const m = View.echoModel({
      title: echo.title,
      pending: !!echo.pending,
      choices: echo.pending ? (s.flags['ringChoices_' + echo.chapter] || []) : [],
      owned: Engine.rings(),
      rings: D.rings,
      canKey: canKeyHint(),
      // 锁环来路：句子在 STORY.echoFrom（章号 1–4），何时露脸由 View.echoModel 判（有卡才露）
      from: (S.echoFrom && S.echoFrom[echo.chapter - 1]) || '',
    });
    paintPanelScene(el.echoScene, ECHO_SCENE[Math.max(0, Math.min(3, echo.chapter - 1))] || 'namewall');
    el.echoKicker.textContent = m.kicker;
    el.echoLine.textContent = (S.echoLines && S.echoLines[echo.chapter - 1]) || '';
    if (el.echoFrom) el.echoFrom.textContent = m.from;
    el.echoReward.textContent = m.reward;
    el.echoReward.classList.toggle('muted', m.muted);
    // 手里已经有的环要摆出来：第 2 章起是「3 选 1 + 已有 1~3 枚」的加法题，
    // 遮住已有的等于让玩家凭记忆选（章 1 第一次挑时 0 枚，整块不出现）
    if (el.echoOwned) {
      if (m.owned.length) {
        el.echoOwned.innerHTML = `<span class="eo-kicker">${m.ownedHead}</span>`
          + m.owned.map((r) => `<span class="eo-row"><b>${r.emoji} ${r.name}</b> <i>· ${r.desc}</i></span>`).join('');
        el.echoOwned.hidden = false;
      } else {
        el.echoOwned.innerHTML = '';
        el.echoOwned.hidden = true;
      }
    }
    el.echoRings.innerHTML = m.cards.map((r) => `<button class="echo-ring" data-id="${r.id}">
        <span class="er-emoji">${r.emoji}</span>
        <span class="er-name">${r.name}</span>
        <span class="er-desc">${r.desc}</span>
      </button>`).join('');
    el.echoRings.querySelectorAll('.echo-ring').forEach((b) => {
      b.addEventListener('click', () => chooseRing(b.dataset.id));
    });
    renderRich(el.echoHint, m.hint);
    el.echoClose.hidden = !m.closable;
    el.echoOverlay.classList.add('show');
    Sound.play('relic');
    vibrate([10, 20, 10]);
    if (!REDUCED()) {
      Renderer.pulse();
      Renderer.ring(s.x, s.y, 'rgba(255,225,150,0.8)', TN() * 3, 700);
    }
    refreshHud();
  }

  function chooseRing(id) {
    if (!curEcho) return;
    const res = Engine.pickRing(id);
    if (res.type !== 'ring') { warn(res.msg || '装不上'); return; }
    Meta.ringPicked(id);
    const s = Engine.state();
    el.echoOverlay.classList.remove('show');
    curEcho = null;
    Sound.play('relic');
    vibrate([12, 26, 12]);
    if (!REDUCED()) {
      Renderer.ring(s.x, s.y, 'rgba(255,225,150,0.9)', TN() * 2.8, 640);
      Renderer.burst(s.x * TN() + TN() / 2, s.y * TN() + TN() / 2, {
        count: 20, colors: ['#ffe6a8', '#ffd27d', '#fff4d6'], speed: 120, life: [450, 900],
      });
    }
    log(res.msg, 'gold');
    warn(res.msg, null, 'info');
    Tips.show('ring');
    Achievements.evaluate('ring', s, notifyAchievement);
    refreshHud();
  }

  function closeEcho() {
    el.echoOverlay.classList.remove('show');
    curEcho = null;
    refreshHud();
  }

  // 刷新/退出回来时，没选完的锁环仍要能选
  function resumePendingRing() {
    const ch = Engine.pendingRing();
    if (!ch) return;
    const meta = D.chapters[ch - 1];
    openEcho({ chapter: ch, title: meta.title, pending: true });
  }

  // ---------- 战前：打法选择 ----------
  // 三把打法都是「花一份额度，换这一场（或这一层）少掉血」。账要在开打前算清楚：
  // 每张卡写「这一场掉多少血 / 打完还剩多少 / 花掉什么额度」，不写结论。
  // 数值一律取引擎同源（fightDamage / tangleInfo），面板与结算不会各算各的。
  function prepOptions(ctx) {
    const { m, pred, dmgBase, dmgBlock, dmgGuard, dmgTangle, s, heroMax, restTotal } = ctx;
    const base = dmgBase && typeof dmgBase.damage === 'number' ? dmgBase.damage : (pred.damage || 0);
    // 卡面文案与算术全在 View.prepOptions（与战斗面板同一组模型：blockModel / guardModel / tangleModel）。
    // 这里只负责把引擎读数翻译成模型的入参——面板怎么摆、结算怎么算，两处不会各说各话。
    return View.prepOptions({
      base,
      hp: s.hp,
      floor: s.floor,
      hasBlock: !!s.flags.hasBlock,
      // 小架不给选项：伤害不到 5% 上限的杂兵战弹一整屏只会变成噪音（沿用旧口径）
      nonTrivial: m.boss || base >= heroMax * 0.05,
      // 「只有格挡能活」的那一场：引擎开打时会强制挡（见 launch 的 autoBlock），
      // 所以「直接开打 / 缠斗」两张卡没有对应的后果——由 View 撤掉（2026-11-24 加练游戏性焦点A）
      blockSave: !!pred.blockSave,
      block: dmgBlock ? {
        left: Engine.blockLeft(), limit: Engine.blockLimit(),
        scale: Math.max(0.05, dmgBlock.damage / Math.max(1, base)), damage: dmgBlock.damage,
      } : null,
      guard: dmgGuard ? {
        count: Engine.floorMonsterCount(), damage: dmgGuard.damage, scale: Engine.blockSpreadScale(),
      } : null,
      tangle: dmgTangle ? {
        extra: dmgTangle.extra, mult: dmgTangle.mult, exp: dmgTangle.exp, expGain: dmgTangle.expGain, damage: dmgTangle.damage,
      } : null,
      // 架盾卡要算「这张卡一共省多少血」，就得知道余下那些怪合计要打掉多少
      // （见 View.prepOptions 的 `save` 与 View.autoPickTactic 的比较）
      restTotal,
    });
  }

  let prepKeyPick = null;   // 战前面板开着时的选择函数（键盘 1–4 也走它，关掉即置空）
  // 交接标记（2026-11-24 加练美术焦点C）：战前面板与战斗层是同一片暗场，中间不许插一帧棋盘。
  // 面板收起是瞬时的，战斗层却走通用 .overlay.show 的 0.18s 淡入 ⇒ 「暗 → 亮 → 暗」闪一下，
  // 而这道闪在 11-24 之前不存在（那时战斗直接从棋盘上开，淡入的起点本来就是亮的）。
  // 置真后战斗层跳过淡入（遮幕同帧就位），面板本身仍 popIn，动感不少。
  let prepHandoff = false;
  function openPrep(ctx, cb) {
    const s = Engine.state();
    const { m, pred, opts, ch } = ctx;
    const known = foeInfoKnown(s);
    $('prepRounds').textContent = known ? `共 ${pred.rounds} 回合` : '回合数还看不出来';
    $('prepName').textContent = m.name + (m.boss ? ' · 锁匠' : '');
    // 归属必须写清（2026-12-12 09:1x 变体 1 诊断）：原来这句是
    // 「你 20 血 · 它 12 血 · 攻 17 / 防 13」——攻防接在「它…血」后面，第一次玩的人
    // 十有八九读成**怪的**攻防（17 攻打我 20 血 ⇒ 白挨一刀），其实那是自己的数。
    // 现在把「你」的三项挨在一起、怪的血放最后，字数不变，归属一眼可见。
    $('prepInfo').textContent = `你 ${Math.round(s.hp)} 血 · 攻 ${s.atk} · 防 ${s.def} · 它 ${known ? m.hp : '??'} 血`;
    // 打法记忆（本局内）：上一次打这一种用了什么、掉了多少血。没有就退回通用提示行。
    // （引擎按怪种存 `tac_<ch>`，个体杀掉就不再出现——所以文案说「这一种」，见 View.lastTacticLine）
    const lastLine = View.lastTacticLine(Engine.lastTactic(ch));
    const hintEl = $('prepHint');
    if (hintEl) {
      if (lastLine) {
        renderRich(hintEl, lastLine);
        hintEl.classList.add('has-last');
      } else {
        // 2026-11-24 19:5x 加练·美术焦点B：键盘 1–N 此前是暗能力（`pickPrepByKey` 收 1–9，面板一个字没写），
        // 而立誓页写「或 ← → 切换、Enter 确认」、回响面板写「也可按 1 / 2 / 3」。键位上限随卡片数走——
        // 写死「1–4」时只摆两张卡会教出一个按不出反应的键。
        // 2026-11-24 22:4x 加练·叙事：首遇那一次由长明开口（11-20 定的「引导必须有归属」口径），
        // 之后退回通用提示行——两次都走 View.PREP_FIRST / PREP_HINT，文案不许在装配段里再抄一份。
        const first = Tips.mark('prepfirst');
        hintEl.textContent = first ? View.PREP_FIRST(opts.length, canKeyHint()) : View.PREP_HINT(opts.length, canKeyHint());
        hintEl.classList.remove('has-last');
      }
    }
    if (window.Renderer) Renderer.paintIcon($('prepFoe'), ch, 112, 56);   // 2x 背板缩到 56：剪影才够清楚
    const choose = (id) => {
      if (!prepKeyPick) return;
      prepKeyPick = null;
      el.prepOverlay.classList.remove('show');
      prepHandoff = true;   // 这一次开战是从战前面板接过去的（见下方战斗层的 nofade）
      Sound.play('choose');
      vibrate([8, 12, 6]);
      cb(id === 'block' ? { block: true } : id === 'guard' ? { block: 'all' } : id === 'tangle' ? { tangle: true } : null);
    };
    prepKeyPick = choose;
    el.prepOpts.innerHTML = opts.map((o) => {
      // 卡面右侧两个数同尺：−N 与「剩 N」都过 `hpInt` / `hpLeft`（连击承伤会带小数，见 view.js）
      // 2026-12-12 12:0x 变体 1 诊断：原先右侧小字只有「剩 8」，而格挡/架盾卡自己的副行写着
      // 「本层一次 / 本层剩 N 次」——同一张卡上两个「剩」，架盾那张的「剩 2」被读成「还剩 2 次格挡」。
      // 补一个「血」字把单位写明（320 档实测仍单行，不折行、不裁）。
      const after = View.hpLeft(s.hp, o.dmg);
      // 没有镜子：不许把「这一战掉多少」替玩家算出来（见 foeInfoKnown）。卡照旧可选，
      // 只是代价那格变成「−?? · 剩 ?? 血」——打法仍是玩家的选择，情报要先付 10 金。
      const dmgCell = known
        ? `<b>−${View.hpInt(o.dmg)}</b><small>剩 ${after} 血</small>`
        : '<b>−??</b><small>还看不清</small>';
      // 这里没有「撑不住 / disabled」这一档了（2026-11-24 加练游戏性焦点A 收口）：
      // 全作唯一会撑不住的一张是「直接开打」，而它在「只有格挡能活」那一场由 View 撤掉了；
      // 格挡 / 架盾永远比白打便宜（比例 <1），缠斗在引擎 `tangleInfo` 里就把「缠完会死」滤掉了
      // （engine-test 有断言）。三处前提由 code-test 的不变量守着：哪天有卡能致死，那条先红，
      // 那时再把 disabled / 红字补回来——不摆一张点了必死、又没有任何二次确认的卡。
      return `<button class="prep-opt ${o.id === 'none' ? '' : 'safe'}" data-pick="${o.id}">
        <span class="po-ico">${o.ico}</span>
        <span class="po-main"><b>${o.name}</b><i>${o.sub}</i></span>
        <span class="po-dmg">${dmgCell}</span>
      </button>`;
    }).join('');
    el.prepOpts.querySelectorAll('.prep-opt').forEach((b) => {
      b.addEventListener('click', (e) => { e.stopPropagation(); choose(b.dataset.pick); });
    });
    el.prepOverlay.classList.add('show');
    // 2026-11-24 22:3x 自检：这里原本还逐场写一条 Funnel.push('prep_open')——已删。
    // 漏斗缓冲只有 200 条（Funnel.push 里 slice(-200)），而战前面板在「有格挡 + 承伤≥5% 上限」
    // 时每场都弹：全清一局 52 场里约 40 场满足条件 ⇒ 四五局就把 run_start / first_fight /
    // floor_reach / run_end 这些跨局关键行从头挤掉，而「打法用了几次」本来就由 run_end.dec
    // 一条汇总，不需要逐场流水。闸门见 code-test「漏斗只写关键节点」。
    // 自动化钩子（与 __battleSpeed 同族）：无头探针只关心战斗面板时，
    // 把「选打法」按给定值一步跳过；真实玩家不会走到这里（没人会去设这个变量）。
    if (window.__prepAuto) {
      const want = window.__prepAuto === true ? 'none' : String(window.__prepAuto);
      setTimeout(() => { if (prepKeyPick) choose(want); }, 0);
    }
  }
  // 键盘 1–4：与点卡同一出口；面板没开时返回 false，让上层继续处理按键
  function pickPrepByKey(n) {
    if (!prepKeyPick) return false;
    const btns = el.prepOpts.querySelectorAll('.prep-opt');
    if (!btns[n - 1]) return true;
    prepKeyPick(btns[n - 1].dataset.pick);
    return true;
  }

  // ---------- 战备罗盘：撞怪自动打法的开关（2026-11-28） ----------
  // 用户要求：一开始撞怪直接战斗，不要每场选；买到商店里那件神器后，右侧才出现开关。
  // 这里只做「显不显示 / 现在是什么状态」——挑哪张卡在 View.autoPickTactic，开打在 resolveBattle。
  function syncAutoPrep(s) {
    if (!el.autoPrep) return;
    const owned = !!(s && s.flags && s.flags.relic_tactic);
    el.autoPrep.hidden = !owned;
    if (!owned) return;
    const on = Settings.autoPrep;
    el.autoPrep.classList.toggle('on', on);
    if (el.autoPrepBtn) {
      el.autoPrepBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      el.autoPrepBtn.title = `${View.AUTO_PREP_NAME}：${View.AUTO_PREP_TIP}`;
    }
    if (el.autoPrepState) el.autoPrepState.textContent = on ? View.AUTO_PREP_ON : View.AUTO_PREP_OFF;
  }

  // ---------- 战斗入口 ----------
  function resolveBattle(dx, dy) {
    if (battleBusy) return;
    const s = Engine.state();
    if (!s) return;
    const tx = s.x + dx;
    const ty = s.y + dy;
    const ch = Engine.tile(tx, ty);
    const m = D.monsters[ch];
    if (!m) return;
    // 首战埋点（只记一次/局）：漏斗「加载→开局→首战」的第三环。
    // 与格挡教学解耦后的真实战斗入口才算——教学对白里的预演不算。
    if (!s.flags.firstFightAt) {
      s.flags.firstFightAt = Date.now();
      Funnel.push('first_fight', {
        floor: D.progressNo(s.floor),
        sinceLoad: Math.max(0, Math.round((Date.now() - LOAD_AT) / 1000)),
      });
    }
    // 用"带格挡视角"的预测：残血玩家可以用本层的格挡换命，而不是被拦在外面
    const pred = Engine.predictOpt(ch, true) || Engine.predict(ch);
    if (!pred) return;

    if (!pred.win) {
      Sound.play('lock');
      vibrate(20);
      Renderer.flashTile(tx, ty, 'rgba(255,80,80,0.35)', 260);
      Renderer.shake(130, 2.5);
      // 矮塔里没有秦权（他没进塔），只有他留下的一台旧秤（**本塔**某一层，见 stallFloorInTower）。
      // 「去哪儿补」这件事由卡关条那一句（长明 · stuckDefTower）负责主建议，这里只说一句
      // 「塔里也能补」的落点，不再给主塔那套「回第 N 层找秦权」——那在塔内没有落点。
      const inTower = inGearTower();
      // 主塔里「找掌柜」的落点三处都念同一句（`shopWhere`）：塔名 + **塔内层号**。
      // 原来写的是进度号（全图第 29 层），而无名塔只有 20 层、顶栏写的也是塔内层号，
      // 站在无名塔第 3 层的玩家会被指去一个不存在的「第 29 层」；nearestShopFloor 还会跨塔，
      // 站在无名塔第 1 层曾被指去钟塔第 13 层（2026-12-12 一并收口）。
      const shop = shopWhere(nearestShopFloor(s.floor));
      if (m.boss) {
        if (inTower) {
          const st = stallSpotInTower(s.floor, 'atk');
          log(st.reach
            ? `打不过${m.name}——塔里的旧秤在第 ${D.floorNo(st.fi)} 层，这一层也还有没清完的怪。`
            : `打不过${m.name}——卖攻的旧秤这一路还隔着怪，先清这一层没打的怪、捡全药水。`, 'warn');
        } else {
          if (Tips.mark('toostrong')) sayHint('tooStrongBoss', { n: shop });
          else warn(`精灵：打不过，**回${shop}找掌柜**`);
          log(`打不过${m.name}——塔里还有没清完的怪，或者回${shop}找掌柜。`, 'warn');
        }
      } else {
        if (Tips.mark('toostrong')) sayHint('tooStrong', { n: shop });
        // 系统提示也带上引导者归属：无主语的「打不过」会被读成怪自己开口（2026-11-20 用户反馈）
        else warn(pred.reason === '攻击力不足，无法破防' ? '精灵：**攻击力不足，无法破防**' : '精灵：这一战会要你的命，**先变强吧**');
        log(`打不过${m.name}：${pred.reason}`, 'warn');
      }
      // 破不了防时给出可操作的数字：还差几点攻击、去哪儿补
      if (pred.reason === '攻击力不足，无法破防') {
        // 矮塔这一行同卡关条一个判据（stallSpotInTower）：够不着就不报层号，
        // 否则日志里那句「第 3 层那台旧秤能换 +1 攻」和玩家脚下的处境正好相反。
        const st = inTower ? stallSpotInTower(s.floor, 'atk') : null;
        log(inTower
          ? (st.reach
            ? `破防要攻击 ≥ ${m.def + 1}（当前 ${s.atk}，还差 ${m.def + 1 - s.atk}）：第 ${D.floorNo(st.fi)} 层那台旧秤能换 +${shopStep('atk', 1)} 攻；钱不够就先清没打的怪、捡全药水。`
            : `破防要攻击 ≥ ${m.def + 1}（当前 ${s.atk}，还差 ${m.def + 1 - s.atk}）：卖攻的旧秤这一路还隔着怪——先清这一层没打的怪（升级也加攻）、把药水捡全。`)
          : `破防要攻击 ≥ ${m.def + 1}（当前 ${s.atk}，还差 ${m.def + 1 - s.atk}）：去这一层或${shop}的货摊买力量训练，或先拿遗物。`, 'warn');
      }
      // 关键：把「差多少 + 去哪儿补」钉在顶栏，别让提示一闪而过、看着像卡死
      showStuck(m, pred, s);
      return;
    }

    // 用格挡才打得过的战斗：开战前直接由长明把话说明白，玩家读完再打
    // 不走提示队列——这条必须赶在开战前，排队会等到战斗结束，就失去意义了
    if (pred.blockSave && Tips.mark('blocksave')) {
      playStory(S.hints.blocksave, () => resolveBattle(dx, dy), '知道了 · 点击开打');
      el.dialogOverlay.classList.add('hint-mode');
      return;
    }

    if (m.boss && !s.flags['boss_seen_' + ch]) {
      s.flags['boss_seen_' + ch] = true;
      Engine.save();
      // 2026-12-03 全塔对白复核：钟门的「四千三百二十一步」是写死的数，玩家走到钟塔顶的真实步数
      // 每局都不同（sim 均值差好几百）。换成现算——钟门「数步子」这个人物才立得住。
      playStory(bossScript(m.story, s), () => resolveBattle(dx, dy));
      return;
    }

    // Boss 亮相卡：点击它这一刻才出（每场战斗先亮相，读完确认才开打）。
    // 战前对白先行——先听它说话，再看全屏立绘，顺序才顺；首次见面对离线补登记。
    // 旗标防「确认 → 重入 resolveBattle → 再亮卡」的死循环；键名不能用旧的
    // boss_intro_（老存档在进层时就把它置了位，会误跳首场亮相）。
    if (m.boss && !s.flags['boss_meet_' + ch]) {
      s.flags['boss_meet_' + ch] = true;
      Engine.save();
      if (window.Portraits && Portraits.has(m.name)) Meta.metChar(m.name);
      showBossIntro(m, s.floor, () => resolveBattle(dx, dy));
      return;
    }

    clearStuck();
    const dmgBase = Engine.fightDamage(ch, false);
    const dmgBlock = Engine.canBlock() ? Engine.fightDamage(ch, true) : null;
    // 架盾：本层余下每场都吃 0.85（不叠盾谱/断刃，那是单场手艺）。与格挡二选一，同样花掉一次格挡
    const dmgGuard = Engine.canGuard() ? Engine.fightDamage(ch, 'all') : null;
    // 「架盾摊平 vs 单场挡集中」那一笔账要的两个数（2026-12-12 10:1x）：
    //   restTotal = 本层余下这些怪的白打承伤之和（引擎 floorThreat 现算，排除正在打的这只）；
    //   架盾卡省 (1-0.85)×(这一场+restTotal)，格挡卡省 (1-格挡比例)×这一场 —— 两张卡各自算好带在身上，
    //   自动战备只比这两个数，不再按「剩几只怪」猜（那套规则在 Boss 层是错的，见 View.autoPickTactic）。
    const restTotal = dmgGuard ? ((Engine.floorThreat(undefined, { x: tx, y: ty }) || {}).total || 0) : 0;
    // 缠斗：第 5 层起才出现（与架盾分开一层，每屏只多一个决定）
    const dmgTangle = s.floor >= 4 ? Engine.tangleInfo(ch) : null;
    // 演出装配段（同步抛错）在这里接；演出链上的抛错在 playBattleScene 内部接。
    // 两处都走同一个出口，否则「战斗忙」这把锁会连人带局一起锁住。
    const launch = (tactic) => {
      battleBusy = true;
      // 这一场真正会怎么打、扣多少血，全部由引擎的 fightPlan 定死（2026-12-12）。
      // 它把三件事一起判：玩家选的卡、残血自动举盾、以及「格挡用完 / 架盾已在别层架过 /
      // 缠斗会致死」这些降级。旧写法让演出自己按「玩家点了哪张卡」再猜一遍，
      // 一旦引擎走降级路径，血条就按另一套数掉——屏幕上就是「0 滴血，仗却打赢了」。
      const autoBlock = !(tactic && tactic.block) && !!pred.blockSave;
      const wantBlock = (tactic && tactic.block) || (pred.blockSave ? true : false);
      const plan = Engine.fightPlan(ch, { block: wantBlock, tangle: !!(tactic && tactic.tangle) })
        || { block: false, tangle: false, damage: pred.damage };
      const eff = { block: plan.block, tangle: plan.tangle };
      try {
        playBattleScene({
          ch, monster: m, pred, dmgBase, dmgBlock, dmgGuard, dmgTangle,
          tactic: eff, autoBlock, dmgUsed: plan,
          line: m.boss ? Engine.bossLine(ch) : null,
          skip: { x: tx, y: ty },     // 本层威胁读数要排除的格子（正在打的这只）
        }, () => {
          // 打法已由 plan 定死。auto：残血玩家没选任何打法、但只有格挡能活时，
          // 系统替他挡下这一记——只给引擎区分记账口径（dec 的 'f' 与 'b'），不参与任何数值。
          const res = Engine.fight(dx, dy, { block: eff.block, tangle: eff.tangle, auto: autoBlock });
          battleBusy = false;
          if (res.type === 'fight') {
            // 打法计数只记打成了的（战斗中断不算一次选择）；归属由引擎给（Engine.fight 的 pick 字段），
            // 单一口径——面板怎么摆、引擎怎么结算、账本怎么记，三处不许各算各的
            logBattlePick(s, res.pick);
            applyFightResult(res, tx, ty);
          } else {
            // 这一场没打成（被打断/被拒绝）：`applyFightResult` 不会来，链就得在这里收掉，
            // 否则「中断行径」那颗按钮会一直挂在屏幕上（2026-12-11：battleBusy 那条早退
            // 把续走交回战后回调，这一条是它唯一漏掉的出口）。
            warn('精灵：' + (res.msg || '战斗中断'));
            if (pendingChain) { pendingChain = null; syncWalkHud(); }
            refreshHud();
          }
        });
      } catch (e) {
        abandonBattle(e);
      }
    };

    // ---------- 撞怪怎么打（2026-11-28 改） ----------
    // 用户要求：一开始撞怪就是直接战斗，不要每场让玩家选；买到商店的「战备罗盘」后，
    // 右侧出现开关，开着由系统挑最省血的打法，关掉就白打。
    // 于是这里只剩三条路：
    //   ① 没买神器 / 开关关着 → 直接开打（pred.blockSave 那一场仍由 launch 的 autoBlock 兜底救命）；
    //   ② 买了神器且开关开着 → View.autoPickTactic 在已算好的卡里挑一张（数值全同源）；
    //   ③ `window.__prepPanel === true` → 保留旧战前面板，只给截图/探针（正文案见 PROGRESS）。
    // 面板在正式流程里一场都不弹，所以「每场做一次决定」的负担没有了。
    // 注意与旧的 `__prepAuto`（面板内自动点哪张卡）分开：一个是「要不要这屏」，一个是「这屏选哪个」——
    // 合用一个变量会让「弹面板并自动选直接打」这种探针组合做不到（prepFallback 就靠它）。
    const opts = prepOptions({ m, pred, dmgBase, dmgBlock, dmgGuard, dmgTangle, s, heroMax: Math.max(1, s.hp), restTotal });
    if (opts.length > 1 && window.__prepPanel === true) {
      battleBusy = true;   // 面板开着时不许再触发另一场战斗
      // 2026-11-24 22:3x 自检补的兜底：装配面板是纯 DOM 活，却夹在「battleBusy 已置真」
      // 与「playBattleScene 之前」这一小段里，此前没有任何 catch。paintIcon / innerHTML /
      // 节点缺失任一处抛错，异常直接冒到 clickMove 外面，而 battleBusy 永远是 true ⇒
      // 整局走不动、点不动（11-17 在演出链上修过同一个死角，这里是新开的一段）。
      // 兜底：解锁 + 收面板 + 这一次按「直接开打」放行。最坏是少选一次打法，不许卡死。
      try {
        openPrep({ m, pred, opts, ch }, (tactic) => {
          battleBusy = false;
          launch(tactic);
        });
      } catch (e) {
        battleBusy = false;
        prepKeyPick = null;
        // 收面板这一步本身也可能抛（节点缺失就是抛错的常见来源之一）：包住它，
        // 否则 catch 里再抛一次，锁又回到 true——兜底必须比它兜的错更结实。
        try { if (el.prepOverlay) el.prepOverlay.classList.remove('show'); } catch (e3) {}
        try { ErrorSink.note('error', 'prep: ' + (e && (e.message || e)), (e && e.filename) || 'js/main.js', (e && e.lineno) || 0, 0); } catch (e2) {}
        launch(null);
      }
      return;
    }
    if (Settings.autoPrep && s.flags && s.flags.relic_tactic) {
      const pick = View.autoPickTactic(opts, { blockSave: !!pred.blockSave, boss: !!m.boss, maxHp: Math.max(1, s.hp) });
      if (pick === 'block') { launch({ block: true }); return; }
      if (pick === 'guard') { launch({ block: 'all' }); return; }
    }
    launch(null);
  }

  // ---------- 面板场景：祭坛 / 商店 / 回响 ----------
  // 复用 js/backdrops.js 的同层背景（不新增资产），换场景才重画，同场景二次打开零成本。
  function paintPanelScene(box, key) {
    if (!box || !window.Backdrops) return;
    if ((box.dataset.scene || '') === key && box.firstChild) return;
    box.dataset.scene = key;
    box.innerHTML = key ? Backdrops.layer(key) : '';
  }
  // 章末回响落在该章最后一层的场景里（1 集市 / 2 王座 / 3 钟楼 / 4 名墙）
  const ECHO_SCENE = ['market', 'throne', 'bell', 'namewall'];

  // ---------- 商店 ----------
  // 「此刻是不是在一座矮塔里」——商店标题、让价主语、卡关条都要问这一句。
  // 三处各写一遍 `!D.towerOf(...).main` 就是同一事实的三份实现（本项目的常见病灶），收成一个出口。
  function inGearTower() {
    const st = Engine.state();
    return !!st && !D.towerOf(st.floor).main;
  }
  // 「回哪台秤上补」在本塔里的落点（按**塔内层号**说，与塔内其它日志同一个刻度）。
  // 2026-12-01：四处文案写死「第 2 层」——那是「每座矮塔的秤都在第 2 层」这个假设，
  // 而地图上的 `M` 逐塔不同（锈塔第 4 / 灰塔第 2·4·7 / 钟塔第 7），玩家被指去的是一层空屋。
  // 判据：本塔内、当前层及以下最近的那台秤；下面一台都没有就用本塔第一台（往上走也得给落点）。
  function stallFloorInTower(floor, need) {
    // 「本塔哪台秤最近」的选择规则与「哪层有秤」同样只在 `D` 里一份（`stallInTower` / `stallFloors`），
    // 这里只做「楼层下标 → 塔内层号」的转接。
    // need：要买的那件货（2026-12-11「各摊货不同」之后必需）——不传就是「最近的那台，不管卖什么」，
    // 传给卡关条时传的是玩家真要去买的那件（攻 / 防 / 罗盘），否则会把「第 4 层摊上有护甲」指成假话。
    const f = D.stallInTower(floor, need);
    return f == null || f < 0 ? 0 : D.floorNo(f);
  }
  // 「这台秤现在走得到吗」——卡关指引指路前必须过的那一关（2026-12-12 用户报障）。
  // 病：卡关条挑秤只看「层号最近」，不问「现在能不能走到」，而卡片弹出来的情境恰恰是
  // 「前面有只打不过的怪」——最近的那台秤往往就在这只怪后面。锈塔第 3 层：入口不打架只剩
  // 6 格可走（1,11 / 2,11 / 2,10 / 3,10 / 4,10 / 5,10），秤在 (6,1) 的另一头，
  // 台词却写着「第 3 层旧秤上还有护甲强化」——玩家入口都过不去，照着走只会再撞同一只怪。
  // 判据只有一条、且不在本文件里重写：Engine.walkReach()（不打架、不花钥匙、只往下换层）。
  // 返回 { fi, reach }：fi＝挑中的秤（-1＝本塔没有卖这件货的秤），reach＝现在走不走得到。
  // 挑法：先本层，再一路往下（近的优先）——下层是走过的，下楼口在入口那边，一定回得去。
  function stallSpotInTower(floor, need) {
    const near = D.stallInTower(floor, need);
    if (near == null || near < 0) return { fi: -1, reach: false };
    const reach = Engine.walkReach();
    const cand = D.stallsInTower(floor, need);
    for (let i = cand.length - 1; i >= 0; i--) if (stallReachableAt(cand[i], reach)) return { fi: cand[i], reach: true };
    // 一台都走不到：把「最近的那台」交回去，由文案改口说清为什么过不去（stuck*TowerFar）
    return { fi: near, reach: false };
  }
  // 那一层那个摊（`M` 砖）现在走不走得到。`reach` 可传入复用一份 walkReach 结果（逐层扫很便宜，但不白算）。
  function stallReachableAt(fi, reach) {
    const st = Engine.state();
    const map = (st && st.maps[fi]) || [];
    const set = (reach || Engine.walkReach()).get(fi);
    if (!set) return false;
    for (let y = 0; y < map.length; y++) {
      for (let x = 0; x < map[y].length; x++) if (map[y][x] === 'M' && set.has(x + ',' + y)) return true;
    }
    return false;
  }
  // 断供预告那一屏的三句合成（2026-12-12 07:0x）：真路径（`at('main', 14)` 锚点）与截图探针
  // （`__tm.dryWarnScript`）共用这一份——06:0x 那条待办就是「三句合成从未上镜」，而 shot.html
  // 当时只 `playStory('drySupply')`（静态两行），中间那句现算行的折行与字数只能靠数汉字估。
  // 三段数据全在 `D` 里现算：回补落点（`stallFloorInTower`，答的是「回哪台秤补」不是「最近的那台」）、
  // 往上还剩几台与末台层号（`stallFloors` 过滤 + `floorNo`）。视图层只负责措辞（`View.dryWarnLines`）。
  function dryWarnScript(st) {
    const s2 = st || Engine.state();
    if (!s2) return [];
    const pos = D.floorNo(s2.floor);
    const back = stallFloorInTower(s2.floor);   // 这一句只说「回哪台秤补」，不挑货
    const tw = D.towerOf(s2.floor);
    const up = D.stallFloors
      .filter((f) => f > s2.floor && D.towerOf(f).id === tw.id)
      .map((f) => D.floorNo(f));
    return View.dryWarnLines(S.drySupply[0], S.drySupply[1],
      back ? pos - back : null,
      { count: up.length, last: up.length ? up[up.length - 1] : 0 });
  }
  // HUD 🛡 那一格该说什么（2026-12-04 02:xx）：title 与「点一下念出来」共用这一处，
  // 免得两处各算一遍「还剩几次 / 承伤几成」（同 2026-12-03 战备罗盘丢处理的教训：
  // 同一句话写两份，改一处就分裂）。`brief` 是提示条那版——那一行放不下「摊位在第几层」。
  function blockSay(s, brief) {
    const left = Engine.blockLeft();
    if (left <= 0) return '本层格挡已用完（进下一层恢复）';
    const pct = Math.round(Engine.ringBlockScale() * 100);
    // 层号兜 0：`stallFloorInTower` 在「本塔没有卖这件货的秤」时给 0，别让 HUD 说出「第 0 层」。
    // 2026-12-16：不再限定主塔（12-11 货单改造后锈塔 3 层、钟塔 7 层的秤也卖罗盘）——tb>0 就是有。
    const tb = stallFloorInTower(s.floor, 'tactic');
    const stall = !brief && tb
      ? `：有战备罗盘（第 ${tb} 层商店卖）时撞怪会自动用` : '';
    return `本层还剩 ${left} 次格挡${stall}，承伤降到 ${pct}%${s.flags.hasBlock2 ? ' · 卸伤三成化为经验' : ''}`;
  }
  // 货价只从 `D.shop` 一处取（涨价阶梯在 engine，这里只说标价，别抄第二个数字）
  const shopPriceOf = (id) => { const it = D.shop.filter((x) => x.id === id)[0]; return it ? it.price : 0; };
  // 「本塔的盾谱在哪」三态（砖 / 摊货 / 没有）判在 `D.blockSourceInTower`——它要读 stallFloors 与
  // bookFloors 两张表，两张都在 data 里；在这儿再判一次就是第二份实现。这里只把它说成人话。
  function blockWhereText(floor) {
    const b = D.blockSourceInTower(floor);
    // 站在那一层上就说「这一层」：卡关条弹出来时玩家正卡在盾谱所在的那层很常见（锈塔第 2 层）。
    const here = b.floor === D.floorNo(floor);
    if (b.kind === 'brick') return `${here ? '这一层' : `第 ${b.floor} 层`}地上摊着一本半部盾谱——走过去就读`;
    if (b.kind === 'shop') {
      const it = D.shop.filter((x) => x.id === 'blockbook')[0];
      const price = it ? `（${it.price} 金）` : '';
      // 灰塔/钟塔/无名塔的盾谱在摊上，那台摊可能在楼上、或就在挡路的这只怪后面
      // （2026-12-12 同族病）：这时说「第 N 层的摊上有」等于叫他去一个现在到不了的地方。
      const fi = (D.towerOf(floor).floors || [])[b.floor - 1];
      if (fi == null || !stallReachableAt(fi)) {
        return `卖半部盾谱的商店在第 ${b.floor} 层${price}——现在还隔着路，走不过去`;
      }
      return `${here ? '这一层' : `第 ${b.floor} 层`}的商店里有半部盾谱${price}`;
    }
    return '';
  }
  // 「后半部盾谱在哪」：**不许手写层名**（2026-12-12 修）。原先这句写「在锁芯那层」，
  // 而锁芯砖表里从来没有 `v`，它还在碑魔之后——照它走等于把玩家指去一个既没有、拿到也没用的地方。
  // 现在从地图现算，砖挪了文案自己跟上；真没有砖时宁可不说，也不给假承诺。
  function blockbook2Where() {
    for (let i = 0; i < D.floors.length; i++) {
      const f = D.floors[i];
      if (f && f.map && f.map.join('').includes('v')) return `${D.towerOf(i).name} · ${f.name}`;
    }
    return '';
  }
  // 「罗盘在哪」：照货单现算（2026-12-16）。12-11 货单改造后锈塔 3 层、钟塔 7 层、无名塔 3 层的秤上都卖它，
  // 「罗盘是主塔摊货、矮塔里没有」是那之前的口径——照它说会把下一层就摆着的货说成不存在（G-14 ⑮）。
  // `stallFloorInTower(…, 'tactic')` 给塔内层号、0＝本塔没有卖它的秤（灰塔）——那才是真该说「省着用」的塔。
  function blockCompassText(floor) {
    const tb = stallFloorInTower(floor, 'tactic');
    if (!tb) return '这座塔里没有罗盘，也没有第二本盾谱——省着用';
    const b2 = blockbook2Where();
    const at = tb === D.floorNo(floor) ? '这一层' : `第 ${tb} 层`;
    return `想让它自动开，${at}那台秤上有**战备罗盘**（${shopPriceOf('tactic')} 金）${b2 ? `；后半部盾谱在${b2}` : ''}`;
  }
  function openShop(mode) {
    // 2026-12-21：三种店共用这一套面板——普通秤 M / 器阁 <（卖神器）/ 行商秤 >（跟着人走的基础补给）。
    // 模式由踩到的砖带进来（Engine.tryMove 返回的 shopMode），面板标题与货单都照它走。
    const md = (mode === 'art' || mode === 'mobile') ? mode : 'stall';
    shopOpen = true;
    Engine.openShopAt(undefined, md); // 摊主开口才报价：这一层的行情到此刻才落定（见 engine.dealOf）
    // 矮塔里没有商人：那台秤是秦权留在塔里的（`M` 砖，位置逐塔不同，见 data.js 的 towers[].floors）。
    // 标题跟着塔走，别让玩家在锈塔里读「流浪商人 · 秤」——他人不在，也不该「今天松口」。
    const titleEl = $('shopTitle');
    if (titleEl) {
      titleEl.textContent = md === 'art' ? '✨ 器阁 · 神器'
        : md === 'mobile' ? '⚖️ 行商秤'
          : (inGearTower() ? '⚖️ 塔里的旧秤' : '🏪 流浪商人 · 秤');
    }
    // 「买在塔里、出塔归位」这行只在矮塔挂出来（文案写在 index.html，这里只开关）。
    // 为什么必须有：矮塔的强化进 `enterTower` 就被 t.start 重算掉，而塔内那句「一次 +N 攻」
    // 读起来像能带走——玩家会以为这笔投入能带走。退塔三处的完整清单见 TOWER_RESET_LOST。
    const noteEl = $('shopNote');
    if (noteEl) noteEl.hidden = !inGearTower();
    // 摊子摆在集市/空廊里：背景跟着这一层走（第 3 层是集市，后面几层各有自己的场景）
    const sf = Engine.state();
    paintPanelScene(el.shopScene, (window.Backdrops && sf) ? Backdrops.pick({ key: null, floor: sf.floor }) : 'market');
    renderShop();
    el.shopOverlay.classList.add('show');
  }
  function closeShop() {
    shopOpen = false;
    el.shopOverlay.classList.remove('show');
  }
  // ---------- 商店货架：增量贴字（2026-12-13 用户报障「买同一件会卡顿或闪一下」） ----------
  // 病因：原先每次购买都 `list.innerHTML = ''` 再逐行 append。一次点击要拆掉 3–6 个行节点、
  // 再建一模一样的 3–6 个——按钮上的按压反馈、滚动位置、emoji 字形的栅格化缓存全部作废，
  // 真机上就是「闪一下、卡半拍」。能反复点的货（药水 / 训练 / 能叠的遗物）才点得出这个毛病，
  // 与用户说的「买同一件」正好对上。
  // 现在按「行 id 序列」判结构：序列变了才重建（换摊、展开更多货），否则只把变了的字块贴上去。
  // 行内结构与原来的内联 HTML 等价——小游戏端 `paintShopBaked` 是拿正则从 shopList.innerHTML 取行的。
  let shopListKey = '';
  let shopRowCache = [];
  function buildShopRow(r) {
    const el = document.createElement('div');
    el.innerHTML = '<span class="si-emoji"></span>'
      + '<span class="si-name"><b></b><small class="si-tip"></small></span>'
      + '<span class="si-price"><small class="si-gap"></small></span>'
      + '<button class="si-buy"></button>';
    const c = {
      id: r.id,
      el,
      emoji: el.querySelector('.si-emoji'),
      nameB: el.querySelector('.si-name b'),
      tip: el.querySelector('.si-tip'),
      price: el.querySelector('.si-price'),
      gap: el.querySelector('.si-gap'),
      btn: el.querySelector('.si-buy'),
      sig: {},
    };
    c.btn.dataset.id = r.id;
    patchShopRow(c, r);
    return c;
  }
  // 只改变了的那一块：名字/标签、价、差额、按钮态各有一份签名，签不出来就一个字都不碰。
  function patchShopRow(c, r) {
    const sig = c.sig;
    const tagsHtml = (r.tags || []).map((t) => `<small class="si-tag${t.cls ? ' ' + t.cls : ''}">${t.text}</small>`).join('');
    if (sig.name !== r.name || sig.tags !== tagsHtml) {
      sig.name = r.name;
      sig.tags = tagsHtml;
      c.nameB.innerHTML = `${r.name}${tagsHtml}`;
    }
    if (sig.emoji !== r.emoji) { sig.emoji = r.emoji; c.emoji.textContent = r.emoji || ''; }
    // 提示里的 **重点** 走 rich 渲染：直接拼 innerHTML 会把星号原样显示出来
    if (sig.tip !== r.tip) { sig.tip = r.tip; renderRich(c.tip, r.tip); }
    const priceTxt = String(r.price);
    if (sig.price !== priceTxt) {
      sig.price = priceTxt;
      // 价格是 `.si-price` 里的裸文本节点（与旧内联结构一致）：改值不换节点
      const first = c.price.firstChild;
      if (first && first.nodeType === 3) first.nodeValue = priceTxt;
      else c.price.insertBefore(document.createTextNode(priceTxt), first || null);
    }
    const gapTxt = r.gap ? `还差 ${r.gap}` : '';
    if (sig.gap !== gapTxt) { sig.gap = gapTxt; c.gap.textContent = gapTxt; }
    const denyTxt = r.disabled ? (r.deny || '这件现在买不了') : '';
    const stateSig = `${r.owned}|${r.disabled}|${r.label}|${denyTxt}`;
    // 画布端（小游戏）读货架的唯一通道（2026-12-13 14:0x）：shim 的 `innerHTML` 只回放
    // 最后一次赋的字符串，而这里的行是**真节点**、pached 后的值只挂在活节点上 ⇒ 画布端
    // 起正则 / 走子节点都读不稳（拿到的是一颗 querySelector 造的空壳）。所以由这一处
    // 把「画布要画的那几个字段」写成一个 JSON 挂在行上——H5 照样按 DOM 渲染，两边同源。
    const rowData = JSON.stringify({
      e: r.emoji || '',
      n: `${r.name}${(r.tags || []).length ? ' ' + r.tags.map((t) => t.text).join(' ') : ''}`,
      t: String(r.tip || '').replace(/\*\*/g, ''),
      p: String(r.price),
      id: r.id,
      l: r.label,
      off: r.disabled ? 1 : 0,
      deny: denyTxt,
    });
    if (c.el.dataset.row !== rowData) c.el.dataset.row = rowData;
    if (sig.state !== stateSig) {
      sig.state = stateSig;
      c.el.className = 'shop-item' + (r.owned ? ' owned' : '');
      c.btn.className = 'si-buy' + (r.disabled ? ' off' : '');
      // 标签只在地址变化时写回：反复写同一个 textContent 也会让那格重排
      if (c.btn.textContent !== r.label) c.btn.textContent = r.label;
      if (r.disabled) {
        c.btn.setAttribute('aria-disabled', 'true');
        c.btn.dataset.deny = denyTxt;
      } else {
        c.btn.removeAttribute('aria-disabled');
        delete c.btn.dataset.deny;
      }
    }
  }

  function renderShop() {
    const s = Engine.state();
    // 新局之前把面板开出来（探针路径 `__tm.openShop()`）会崩在 s.gold 上——面板只由踩 M 唤出时够不着，
    // 但任何「先开面板再开局」的新探针都会炸在这里。空局直接不画，别让一条探针路径把整个开局面板带下水。
    if (!s) return;
    $('shopGold').textContent = s.gold;
    // 货架 / 让价 / 折叠 / 每一句「明码取舍」的文案都归 View.shopModel（纯函数，Node 可测）；
    // 本函数只剩「把模型画成 DOM」与「点了买之后放什么特效」
    // 首次开秤折叠长货单（教会「更多货」这个交互）：判据原是写死的第 2 层（下标），
    // 那是 13 层世界里「主塔第 3 层」——46 层重排后第 2 层是锈塔第 3 层、那儿没有摊子，
    // 所以这条自上线起一次都没触发过。改成**这座塔的第一台秤**（按地图里的 M 砖现算，四座塔通用）。
    const stallTower = D.towerOf(s.floor);
    const firstStall = D.stallFloors.find((f) => D.towerOf(f) === stallTower);
    const stock = Engine.shopStock();
    // 折叠是为「长货单」准备的（首屏 ≤5 行）——2026-12-11 起每台秤只摆 3–6 件，
    // 第一台秤上再折一次会把镜子这类关键货藏进「更多货」，等于把教学入口关上。
    // 判据改成「件数超过首屏预算才折」，而不是「是不是第一台秤」。
    const foldFirst = s.floor === firstStall && !s.flags.shopExpanded && stock.length > 5;
    const m = View.shopModel({
      s,
      stock,
      dealId: Engine.dealOf(),
      stuck: stuckInfo,
      atkItem: D.shop.find((x) => x.id === 'atk'),
      foldFirst,
      fx: {
        price: (item) => Engine.priceOf(item),
        listPrice: (item) => Engine.priceOf(item, { noDeal: true }),
        owned: (item) => !!((item.codex && s.flags.codex)
          // 能叠的遗物买过也照样上架（再买＝再叠一层），只有不可叠的才算「已拥有」
          || (item.relic && Engine.hasRelic(item.relic) && !D.relics[item.relic].stack)
          || (item.artifact && Engine.hasArtifact(item.art))
          || (item.block && s.flags.hasBlock) || (item.heartShard && s.flags.heartShard)),
        isStack: (item) => !!(item.relic && D.relics[item.relic] && D.relics[item.relic].stack),
        relicCount: (id) => Engine.relicCount(id),
        relicDesc: (id) => {
          const n = Engine.relicCount(id);
          const d = D.relics[id].desc;
          return n > 1 ? `${d}（已 ${n} 层）` : d;
        },
        // 药水回复量有干粮之环 ×1.3：货架上的数字必须走引擎同一个出口
        potionHeal: (n) => Engine.potionHeal(n),
        forbidsBlock: () => false,   // 2026-11-26 起没有禁挡誓约；商店的置灰分支保留给后续规则扩
        floorsLeft: () => Engine.floorMonsterCount(),
        // 「攻 +1 · 本层少挨 N」的数字：与本层还剩下的怪逐只 `margin` 同源（见 engine.atkCutHere）
        atkCut: () => Engine.atkCutHere(),
        monsterDefByName: (name) => {
          const bk = Object.keys(D.monsters).find((k) => D.monsters[k].name === name);
          return bk ? D.monsters[bk].def : null;
        },
      },
    });
    const dealEl = $('shopDeal');
    if (dealEl) {
      // 让价这句在矮塔里要换主语：旧秤不会「松口」，它只是压着一张旧价目
      // 招牌（2026-12-11）：各摊货单不同，玩家走进第二台秤得能一眼认出「这台不是刚走的那台」。
      // 招牌句与让价并排（让价几乎每台都有，只在没有让价时才露招牌＝招牌形同不存在）——
      // 招牌在前、斜体暗色，让价接在后面。两者都没有时这一行整个收起（:empty 规则）。
      const sign = Engine.stallSign();
      const signHtml = sign ? `<span class="shop-sign">${sign}</span> ` : '';
      // 价目那一簇不许被折行拆开（2026-12-13 04:1x 焦点B 实拍）：430 宽实拍里
      // 「…红钥匙 79 → 49」在「→」后断行，末行只剩「49」两字——一个孤零零的数字
      // 读起来像排版坏了，而它恰恰是这一行唯一要看清的东西。整簇套一个 nowrap。
      const priceHtml = m.deal
        ? `<span class="nb"><b>${m.deal.name}</b> <s>${m.deal.was}</s> → <b>${m.deal.now}</b></span>`
        : '';
      const dealHtml = m.deal
        ? (inGearTower()
          ? `旧秤上压着半张价目：${priceHtml}`
          : `掌柜今天松了口：${priceHtml}`)
        : '';
      // 招牌/让价这一行同理：内容没变就不重设 innerHTML（重设会让那行文字整块重新排版一次）
      const dealSig = signHtml + '|' + dealHtml;
      if (dealEl.dataset.sig !== dealSig) {
        dealEl.dataset.sig = dealSig;
        dealEl.innerHTML = signHtml + dealHtml;
      }
    }
    const list = $('shopList');
    // 结构判据＝行 id 序列（+ 有没有「更多货」）。序列不变就只贴字，节点一个都不换——
    // 这就是「买同一件不再闪」的那一条：按钮还是玩家手指按住的那颗。
    const listKey = m.rows.map((r) => r.id).join('|') + (m.more ? '|more' : '');
    const rebuilt = listKey !== shopListKey;
    if (rebuilt) {
      shopListKey = listKey;
      list.innerHTML = '';
      shopRowCache = m.rows.map((r) => {
        const c = buildShopRow(r);
        list.appendChild(c.el);
        return c;
      });
    } else {
      m.rows.forEach((r, i) => {
        const c = shopRowCache[i];
        if (c && c.id === r.id) patchShopRow(c, r);
      });
    }
    // 缺钱时的刷钱指引：一行，放在货架上方（列表会滚，放在列表末尾等于让人滚到底才看得见）。
    // 此前是每件货的副标题里各念一遍，把副标题撑成三四行、关键数字被省略号吃掉
    const farmEl = $('shopFarm');
    if (farmEl) {
      const farmSig = m.farm ? m.farm.text : '';
      if (farmEl.dataset.sig !== farmSig) {
        farmEl.dataset.sig = farmSig;
        farmEl.hidden = !m.farm;
        if (m.farm) renderRich(farmEl, m.farm.text);
      }
    }
    if (rebuilt && m.more) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'shop-more';
      more.id = 'shopMore';
      more.innerHTML = `更多货 · ${m.more.count} 件 <small>含${m.more.names}</small> ▾`;
      more.addEventListener('click', () => expandShop());
      list.appendChild(more);
    }
    // 监听器只挂在新建出来的按钮上：节点复用后仍指向同一颗 node，`data-deny` 读的是实时属性，
    // 所以买完一次再点同一颗按钮走的还是这段回调（原先每次购买都要重绑一遍全部按钮）。
    if (rebuilt) {
      list.querySelectorAll('.si-buy').forEach((b) => b.addEventListener('click', () => buyFromShop(b)));
    }
    renderShopAd(); // 广告槽跟着货架一起重画：买完一件后次数/状态必须是新的
  }

  // 买货的**唯一入口**（2026-12-13 14:0x）：H5 的行按钮、小游戏画布的货架热区（`__tm.shopBuy`）
  // 都走这一份——画布端不能下发 DOM click：shim 里 `querySelector('.si-buy')` 给的是一颗空壳，
  // 真正挂监听的 node 只存在 H5 的 `shopRowCache` 里，点了也到不了这段逻辑。
  function buyFromShop(b) {
    // 灰卡（买不起 / 已拥有 / 誓约禁挡）：走统一回执就结束，不许落到 Engine.buy 那条路
    if (b.dataset.deny) {
      // 画布端传的是 `{ dataset }` 影子对象（没有真 DOM 可以抖）——照同样的话说清即可
      if (b.classList) denyHit(b);
      else { Sound.play('lock'); warn(b.dataset.deny, 2600, 'info'); log(b.dataset.deny, 'warn'); }
      return;
    }
    const before = Engine.state();
    const res = Engine.buy(b.dataset.id);
    if (res.type === 'buy') {
      Sound.play((res.item.relic || res.item.artifact) ? 'relic' : 'buy');
      if (res.item.hp) Sound.play('heal');
      log(res.msg, 'good');
      if (res.item.codex) {
        Renderer.ring(before.x, before.y, 'rgba(180,160,255,0.9)', TN() * 2.4, 600);
        sayHint('codex');
      }
      if (res.item.block) {
        Renderer.ring(before.x, before.y, 'rgba(159,216,255,0.9)', TN() * 2.4, 600);
        Tips.show('block', { compass: blockCompassText(before.floor) });
        // 2026-12-11 起各摊货不同：罗盘与盾谱不一定同摊（灰塔 8 层只卖盾谱），
        // 原来那句「这台秤上就有罗盘」在那里会变成假话 ⇒ 改成现算本摊有没有罗盘。
        const hasTacticHere = Engine.shopStock().some((x) => x.id === 'tactic');
        warn(hasTacticHere
          ? `**格挡已学会**：每层一次。这台秤上就有**战备罗盘**（${shopPriceOf('tactic')} 金）——买了撞怪就自动挡。`
          : `**格挡已学会**：每层一次。别的商店里有**战备罗盘**（${shopPriceOf('tactic')} 金）——买了撞怪就自动挡。`, null, 'info');
      }
      if (res.item.heartShard) {
        Renderer.ring(before.x, before.y, 'rgba(255,180,200,0.9)', TN() * 2.6, 620);
        warn('**塔心碎片**已收好——结算时化为 **余烬 +8**。', null, 'info');
      }
      if (res.item.artifact) {
        Renderer.ring(before.x, before.y, 'rgba(255,225,150,0.9)', TN() * 2.6, 620);
        Renderer.burst(before.x * TN() + TN() / 2, before.y * TN() + TN() / 2, { count: 16, colors: ['#ffe6a8', '#ffd27d', '#ffb46a'], speed: 120, life: [420, 820] });
        warn(res.msg, null, 'info');
        if (res.item.art === 'moveshop') {
          warn('**行商秤**已收好：之后每进一层，秤都在楼梯旁落脚——踩上去就能补货。', null, 'info');
        }
        Tips.show('relic');
      } else if (res.item.relic) {
        Renderer.ring(before.x, before.y, 'rgba(255,225,150,0.9)', TN() * 2.6, 620);
        Renderer.burst(before.x * TN() + TN() / 2, before.y * TN() + TN() / 2, { count: 14, colors: ['#ffe6a8', '#ffd27d'], speed: 110, life: [400, 800] });
        // 战备罗盘：买完必须当场说清两件事——开关在右边、以及「还没学格挡就挡不了」。
        // 否则玩家会以为这件 160 金的货坏了（它的效果要等盾谱到手才看得见）。
        if (res.item.relic === 'tactic') {
          warn(before.flags.hasBlock
            ? '**战备罗盘**已收好：右侧开关开着，撞怪会自动用格挡/架盾。'
            : `**战备罗盘**已收好：右侧开关已出现——但你还不会格挡，这台秤上就有半部盾谱（${shopPriceOf('blockbook')} 金），先买它。`, null, 'info');
        } else {
          warn(res.msg, null, 'info');
        }
        Tips.show('relic');
      }
      refreshHud();
      renderShop();
      Achievements.evaluate('buy', Engine.state(), notifyAchievement);
    } else {
      Sound.play('lock');
      log(res.msg, 'warn');
    }
  }

  // 画布热区调这一个口（不是 DOM click）：`b.classList` 为空 ⇒ buyFromShop 走「说清但别抖」那支
  function shopBuyFromCanvas(id, deny) {
    return buyFromShop({ dataset: { id: id || '', deny: deny || '' } });
  }

  // 「更多货」展开：H5 那颗按钮与画布折叠行（`__tm.shopExpand`）共用这一个入口，
  // 免得「展开」这条路上出现两份 `shopExpanded = true`。
  function expandShop() {
    const st = Engine.state();
    if (!st || st.flags.shopExpanded) return;
    st.flags.shopExpanded = true;
    Sound.play('door');
    renderShop();
    const first = $('shopList').querySelector('.shop-item');
    if (first && first.scrollIntoView) first.scrollIntoView({ block: 'nearest' });
  }

  // ---------- 祭坛：三选一 ----------
  // 卡面要告诉玩家「这件我已经有几层了」（2026-12-11 遗物可叠）：只报 desc 的话，
  // 第 3 次看到「川的账本」的人分不清这是新货还是又一层。
  function altarCounts() {
    const out = {};
    Object.keys(D.relics).forEach((id) => { const n = Engine.relicCount(id); if (n) out[id] = n; });
    return out;
  }
  function openAltar() {
    const s = Engine.state();
    // 三选一，处处三选一（2026-12-12）：原先按**层索引**给晚期堆只摆两张卡，
    // 而图鉴 / 行李堆说明 / check.js 全写着「三选一」。祭坛从 1 处补到 5 处后，四处都只摆两张卡，
    // 那句「三选一」对多数堆是假话；且两选一等于把「遗物能不能叠」交给硬币。
    const count = 3;
    const choices = Engine.altarChoices(count);
    const m = View.altarModel({ floor: s.floor, choices, relics: D.relics, counts: altarCounts(), caps: altarCaps() });
    if (m.empty) {
      s.flags.altar = true;
      s.flags['altar_f' + s.floor] = true;
      if (Engine.tile(s.x, s.y) === 'X') Engine.state().maps[s.floor][s.y][s.x] = '.';
      Engine.save();
      log(View.ALTAR_EMPTY);
      refreshHud();
      return;
    }
    // 行李堆在墙角：背景用这一层的场景，跟玩家此刻站的地方对齐
    paintPanelScene(el.altarScene, window.Backdrops ? Backdrops.pick({ key: null, floor: s.floor }) : '');
    document.querySelector('#altarOverlay .altar-desc').innerHTML = m.desc;
    curAltar = { floor: s.floor, count, ids: choices.slice() };
    paintAltarCards(m.cards);
    el.altarOverlay.classList.add('show');
    renderAltarAd();
  }

  function chooseAltar(id) {
    const s = Engine.state();
    if (!s) return;
    // 连点的第二次不许再结算（2026-12-12）：面板要 260ms 才收，这段时间里卡片在 H5 靠 CSS
    // pointer-events 挡住，而小游戏是 canvas 热区、CSS 不生效 ⇒ 同一次祭坛能拿两件。
    // 判据与引擎同源（`altar_f<层>`），这里只负责「别弹一条红字」。
    if (s.flags['altar_f' + s.floor]) return;
    const res = Engine.pickRelic(id);
    if (res.type !== 'relic') { warn(res.msg || '拿不了'); return; }
    // 祭坛三选一也记（同上）：图鉴 12 件遗物里哪几件真被拿过，是「祭坛权重」唯一的实测来源
    try { Funnel.push('altar_pick', { id: id, f: D.progressNo(s.floor) }); } catch (e) {}
    // 拿起过渡：选中的卡上提发光，其余两张沉暗退后，260ms 后再收面板放高光
    const cards = el.altarCards.querySelectorAll('.altar-card');
    cards.forEach((c) => {
      c.classList.add(c.dataset.id === id ? 'picking' : 'sinking');
    });
    Sound.play('pick');
    setTimeout(() => {
      el.altarOverlay.classList.remove('show');
      relicShowcase(s.x, s.y);
      Sound.play('relic');
      log(res.msg, 'gold');
      warn(res.msg, null, 'info');
      Tips.show('relic');
      Achievements.evaluate('relic', s, notifyAchievement);
      refreshHud();
      const lore = S.relicLore && S.relicLore[id];
      if (lore) setTimeout(() => { if (!typing) playStory(lore); }, 700);
    }, 260);
  }

  // ---------- 层阶之钥：跳层 ----------
  function openGate() {
    const s = Engine.state();
    if (!s || !Engine.hasRelic('gate')) return;
    const tw = D.towerOf(s.floor);
    const max = Engine.visitedMax();
    // 只列「当前这座塔里走过的层」，没到过的收成一行。
    // 2026-11-28：不报总层数——塔的高度是探索的一部分；也避免把 22 层平铺成 22 个按钮。
    const rows = [];
    tw.floors.forEach((fi) => {
      if (fi > max) return;
      const here = fi === s.floor;
      rows.push(`<button class="gate-row ${here ? 'here' : ''}" data-f="${fi}"${here ? ' aria-disabled="true" data-deny="你就站在这层——别处才用得上跳过去"' : ''}>
        <b>${D.floorNo(fi)}</b><span>${D.floors[fi].name}</span><small>${here ? '你在这里' : '跳过去'}</small>
      </button>`);
    });
    if (tw.floors.some((fi) => fi > max)) {
      rows.push(`<div class="gate-fold"><b>未到过</b><small>往上走才会亮</small></div>`);
    }
    el.gateList.innerHTML = rows.join('');
    el.gateList.querySelectorAll('.gate-row').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.dataset.deny) { denyHit(b); return; }
        doJump(Number(b.dataset.f));
      });
    });
    el.gateOverlay.classList.add('show');
  }

  function doJump(target) {
    const res = Engine.jumpTo(target);
    if (res.type !== 'floor') { warn(res.msg || '跳不了'); return; }
    el.gateOverlay.classList.remove('show');
    stopWalk();
    Sound.play('door');
    vibrate([8, 18, 8]);
    enterFloor(false);
  }

  // ---------- 路遇 ----------
  let curEvent = null;

  function openEvent(id) {
    const e = D.events.find((x) => x.id === id);
    if (!e) return;
    curEvent = e;
    // 缺多少由引擎判（`eventShortfall` 唯一判据），写成什么话由 View 定：
    // 付不起时旧版把整句 tip 换成「还差 N 金」，等于在最该看清取舍的一刻把账藏了
    // maxHp 必须一起传（2026-12-11）：选项里「回复 N% 生命」的底数就是它，而它不在 HUD 上
    const st = Engine.state() || {};
    const m = View.eventModel({ event: e, shorts: e.options.map((o) => Engine.eventShortfall(o)), maxHp: st.maxHp });
    el.evEmoji.textContent = m.emoji;
    el.evName.textContent = m.name;
    el.evText.textContent = m.text;
    el.evOpts.innerHTML = m.opts.map((o) => `<button class="ev-opt${o.disabled ? ' off' : ''}" data-i="${o.i}"${o.disabled ? ` aria-disabled="true" data-deny="${o.deny || '这个选项现在选不了'}"` : ''}>
        <b>${o.label}</b><small>${o.note}</small>
      </button>`).join('');
    el.evOpts.querySelectorAll('.ev-opt').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.dataset.deny) { denyHit(b); return; }
        chooseEvent(Number(b.dataset.i));
      });
    });
    el.eventOverlay.classList.add('show');
  }

  function chooseEvent(idx) {
    if (!curEvent) return;
    const evId = curEvent.id;   // 收面板时 curEvent 会被清空，记账要赶在结算前拿 id
    const res = Engine.resolveEvent(curEvent.id, idx);
    if (res.type !== 'event') { warn(res.msg || '做不了'); return; }
    // 内容点埋点（2026-12-13 工程健康轮·可观测性）：新内容上线后要能回答「有人遇到吗 / 选了哪边」。
    // 只在**结算成功之后**记（拒绝分支玩家没真的做选择）；一次路遇一条；全图 10 块 `?`（2026-12-14 实测），
    // 一局顶格十条出头的量级，200 条上限够用。
    try { Funnel.push('ev_pick', { id: evId, i: idx, f: D.progressNo(Engine.state().floor) }); } catch (e) {}
    el.eventOverlay.classList.remove('show');
    curEvent = null;
    Sound.play('relic');
    vibrate(14);
    log(`${res.label} · ${res.msg}`, 'gold');
    warn(res.msg, null, 'info');
    // 这次选择教会了格挡：让长明把用法说完（老玩家读过的不再复读）
    if (Engine.state().flags.hasBlock && !Engine.state().flags.evBlockTaught) {
      Engine.state().flags.evBlockTaught = true;
      Engine.save();
      Tips.show('block', { compass: blockCompassText(Engine.state().floor) });
    }
    refreshHud();
  }

  // ---------- 塔心石：带走 / 放下 ----------
  function openHeart() {
    heartFocus = null;
    document.querySelectorAll('#heartOverlay .choice-card').forEach((c) => c.classList.remove('focus'));
    el.heartOverlay.classList.add('show');
    warn('石头在跳。**带走它**，或者**让它留在这儿**——这一下会写进结局。');
  }

  function setHeartFocus(which) {
    heartFocus = which;
    document.querySelectorAll('#heartOverlay .choice-card').forEach((c) => c.classList.remove('focus'));
    (which === 'take' ? el.heartTake : el.heartLeave).classList.add('focus');
  }

  function chooseHeart(which) {
    if (!heartFocus) return;
    const s = Engine.state();
    const res = which === 'take' ? Engine.heartTake() : Engine.heartLeave();
    if (res.type !== 'heart') { warn(res.msg || '拿不了'); return; }
    el.heartOverlay.classList.remove('show');
    heartFocus = null;
    const T = TN();
    if (which === 'take') {
      Sound.play('relic');
      vibrate([18, 40, 18]);
      Renderer.ring(s.x, s.y, 'rgba(255,140,170,0.9)', T * 2.8, 720);
      Renderer.burst(s.x * T + T / 2, s.y * T + T / 2, {
        count: 22, colors: ['#ffb6c8', '#ffd9e2', '#fff0f4'], speed: 130, life: [480, 1000],
      });
    } else {
      Sound.play('open');
      vibrate(12);
      Renderer.ring(s.x, s.y, 'rgba(150,215,225,0.85)', T * 2.4, 640);
    }
    log(res.msg, 'gold');
    warn(res.msg, null, 'info');
    refreshHud();
    Achievements.evaluate('heart', s, notifyAchievement);
    setTimeout(() => { if (!typing) playStory(which === 'take' ? 'heartTake' : 'heartLeave'); }, 240);
  }

  // ---------- 结局抉择 ----------
  function showEndingChoice() {
    choiceFocus = null;
    document.querySelectorAll('.choice-card').forEach((c) => c.classList.remove('focus'));
    el.choiceOverlay.classList.add('show');
  }
  function setChoiceFocus(which) {
    choiceFocus = which;
    document.querySelectorAll('.choice-card').forEach((c) => c.classList.remove('focus'));
    $(which === 'true' ? 'choiceTrue' : 'choicePlain').classList.add('focus');
  }
  function chooseEnding(id) {
    el.choiceOverlay.classList.remove('show');
    if (id === 'true') playStory('afterChoiceTrue', () => completeEnding('true', true));
    else playStory('afterChoicePlain', () => completeEnding('plain', false));
  }
  function completeEnding(id, announce) {
    Engine.finish(id);
    refreshHud();
    showEnd();
    if (announce) Sound.play('win');
  }

  // ---------- 塔印：不看分数，只看这一局真的做到了什么 ----------
  // 判定与「还差什么」都在 js/view.js（纯函数）——那两句话必须同源：
  // 提示说「再拿到 2 枚锁环可换留名」，就得真能换到；写在模板里时只能靠截图对，验不了。
  // 这里只剩把这一局的事实喂进去。
  const SEALS = View.SEALS;
  const runShape = (s, echoDone) => ({
    ending: s.ending,
    echoDone: echoDone || 0,
    retries: (s.flags && s.flags.retries) || 0,
  });
  const sealOf = (s, echoDone) => View.sealOf(runShape(s, echoDone));
  const nextSealHint = (seal, s, echoDone) => View.nextSealHint(seal, runShape(s, echoDone));
  // 余烬：按这一局留下的东西逐项累加，返回明细供结局页展示（不再绕分数换算）
  // 「带着哪枚环」「某誓约首通了没」这些只有引擎/Meta 知道，一律注入
  function emberOf(s, echoDone, vowDef, mode) {
    return View.emberModel({
      s,
      echoDone,
      vowDef,
      // mode: 'death' 时只算「局内真做过的事」（击杀 / 锁环 / 塔心碎片 / 路遇），
      // 关掉「走到结局 / 誓约奖励 / 首通 / 通关型锁环」那几类——详见 view.js emberModel 顶部注释
      mode: mode || 'win',
      // 按 vowDef 反查 id，不用 s.flags.vow，避免结算与自动化取到不同口径
      vowId: Object.keys(D.vows).find((k) => D.vows[k] === vowDef) || (s.flags && s.flags.vow) || 'none',
      fx: {
        hasRing: (id) => Engine.hasRing(id),
        timeSec: () => Engine.summary().time || 0,
        bareUnlocked: () => Achievements.isUnlocked('bare'),
        firstWin: (id) => Meta.hasFirstWin(id),
        cleanEmber: () => Engine.cleanEmber(),
      },
    });
  }

  // ---------- 结局 ----------
  function showEnd() {
    if (endShown) return;
    endShown = true;
    stopWalk();
    el.endOverlay.classList.remove('death-mode'); // 胜局面板不吃死亡灰调（上局死过也不串）
    const s = Engine.state();
    const E = s.ending === 'true' ? S.endingTrue : S.endingPlain;
    const sum = Engine.summary();
    // 誓约定义取一次：后日谈的誓约回声（下方 vowLine）与余烬明细、vowId 反查都用这一份。
    // 2026-11-27：原先它在函数后半段声明，回声那句排在前面就直接踩 TDZ（ReferenceError），
    // 整块结算面板跟着抛错——regress 的 ui-check 一口气红了 61 项才暴露（headless 探针在同一页里串跑）。
    const vowDef = D.vows[s.flags.vow] || D.vows.none;
    // 今日一塔的日签跟着结算走：榜单「🗓 今日」按这个字段归堆，普通局是 null。
    // 零点前开、零点后结算的局带的是昨天的键 —— 过期就按普通局记账（判定在 Daily 里，与败局上报同源），
    // 否则榜单「今日」档筛不到它，玩家只看见「我打了今日一塔、榜上却没有我」。
    const dayTag = Daily.tagAtSettle((s.flags && s.flags.daily) || '');
    sum.daily = dayTag || null;
    // 只给摘要用，不挂进 sum：sum 整份塞进榜单存档，多一个字段就多一行没人读的存储
    // （与 05:4x 删掉的好友缓存同一个毛病）
    const dailyCrossed = !dayTag && !!(s.flags && s.flags.daily);

    Sound.play('win');
    Sound.stopMotif();
    Sound.setPad(-1);
    Sound.stopMusic();
    if (!REDUCED()) {
      Renderer.pulse();
      Renderer.shake(600, 10);
      Renderer.burst(s.x * TN() + TN() / 2, s.y * TN() + TN() / 2, {
        count: 40, colors: ['#ffe08a', '#9fd8ff', '#ffc4e0', '#fff4d6'], speed: 170, life: [600, 1400], grav: 90, size: [2, 4.5],
      });
    }
    $('endEmoji').textContent = E.emoji;
    $('endTitle').textContent = E.title;
    $('endDesc').textContent = E.desc;
    $('endBody').textContent = E.body;
    const heartLine = s.flags.heart === 'taken' ? E.coreTake : s.flags.heart === 'left' ? E.coreLeave : (s.flags.coreClear ? E.core : '');
    // 盾谱集齐（前半 + 后半）的签名彩蛋：名册上那一行空格，终于有人签了
    const signed = !!(s.flags.hasBlock && s.flags.hasBlock2);
    const signLine = signed && s.ending === 'true'
      ? '名册的最后一页，你把自己的名字签在了持谱人的空位上。字迹与那半册盾谱上的转腕一样，稳。'
      : signed
        ? '你把签好的盾谱留在了塔里。名字还没有传出去，但招式会。'
        : '';
    // 誓约的回声（2026-11-27 加练·叙事）：玩家开局十一秒立的那条誓，此前全塔只有 NPC 有回音
    // （守誓之盾「立过的誓，我守到了」是别人的誓）。这一句按走了哪条路取，**压在后日谈最后**——
    // 接在正文中段会被两段长句吞掉（首版实测：它夹在结局正文与断剑之间，读起来像插叙）；
    // 文案在 data.js `vows[*].echo` 一处定义，败局同一句照念，不许在这儿再抄一份。
    const vowLine = (vowDef && vowDef.echo) || '';
    $('endEpi').textContent = (E.epilogue || '') + (heartLine ? ' ' + heartLine : '');
    // 先清掉上一局可能插入的动态行（秦权的纸条 / 断剑去处）——textContent 重写不会移除兄弟节点
    el.endOverlay.querySelectorAll('.end-epi-scale, .end-epi-sword').forEach((n) => n.remove());
    // 断剑的去处（带剑通关才有）：结局正文追加一句，剑跟着后日谈走
    // 平结局=熔剑入灯，刻上他的名字；真结局=王冠成了灯座，剑立在海崖，剑尖指着塔顶
    const swordLine = s.flags.relic_edge
      ? (s.ending === 'true'
        ? '断剑没有跟你下山。它立在海崖上，剑尖朝着塔顶——川没能走完的路，从今往后有人替他看着。'
        : '那半截断剑，你熔灯的那天一起投进了火里。灯座上多刻了一个「川」字——剑沉，灯座要厚一点才稳。')
      : '';
    if (swordLine) $('endEpi').textContent += ' ' + swordLine;
    // 誓约回声收在这段最后：前面是「塔后来怎样了」，这一句把话头拉回玩家自己立的那条誓
    if (vowLine) $('endEpi').textContent += ' ' + vowLine;
    // 掌柜的告别：第八位勇者的军需官跟了你一路，结局这一刻他的账清了。
    // 真结局才亮（普通结局没人替川收尾）；带过断剑时，纸条直接写给他等了八十年的人。
    // 2026-12-03 06:1x：两处口径——①摊子在**第四层**秤房（锈塔重排后从第 3 层挪上来的；
    // 玩家照着「第三层」找过去是一层空屋）②落款用称呼不用真名（12-01 定的「纸面不出现真名」，
    // 这张纸条是全作唯一一处「纸上签名」，漏改就等于给真名开了后门；main.js 这一层当时整层没扫到）。
    const scaleNote = s.ending === 'true' && s.flags.relic_edge
      ? '下塔的时候，第二层的货摊已经空了。铜盘里压着最后一张纸条，字迹是掌柜的：「他说过要带我去塔顶看看。我没等到他，等到了你。——掌柜」'
      : s.ending === 'true'
        ? '下塔的时候，第二层的货摊已经空了。铜盘里压着最后一张纸条，字迹是掌柜的：「账清了。后头的路，自己走稳。——掌柜」'
        : '';
    if (scaleNote) {
      const epi = $('endEpi');
      const p = document.createElement('p');
      p.className = 'end-epi end-epi-scale';
      p.textContent = scaleNote;
      epi.parentNode.insertBefore(p, epi.nextSibling);
    }
    // 签名独立一行：等结算面板入场后，用「一笔写下来」的揭示动画出现（只有集齐盾谱才有）
    const signEl = $('endSign');
    if (signEl) {
      signEl.hidden = !signLine;
      signEl.classList.remove('write');
      if (signLine) {
        signEl.firstElementChild.textContent = signLine;
        // 两个 rAF 后再加类，保证动画从 0 开始（同一帧内加类浏览器会跳过过渡）
        requestAnimationFrame(() => requestAnimationFrame(() => signEl.classList.add('write')));
      }
    }
    const relicIds = Engine.ownedRelics();
    const relics = relicIds.map((id) => D.relics[id].short).join(' ') || '无';
    sum.vow = s.flags.vow || 'none';
    const ringList = Engine.rings();
    // 回响数 = 拿到的锁环覆盖的章数（击败 Boss 即得，四章全拿 = 满回响）
    const echoDone = [1, 2, 3, 4].filter((i) => s.flags['echo_' + i]).length;
    const seal = sealOf(s, echoDone);
    const sealDef = SEALS[seal];
    const ember = emberOf(s, echoDone, vowDef);
    const emberGain = ember.total;
    sum.seal = seal;
    sum.goals = echoDone;
    // 跨局履历：这局结束了，塔替你记一笔（P-4），余烬进近 3 局滑动平均
    // 通关局的「最远」与折戟页同一个口径（recordRun 前取，见失败分支的注释）
    const prevDeepestWin = Meta.memory.deepest || 0;
    const newDeepestWin = prevDeepestWin > 0 && sum.floor > prevDeepestWin;
    Meta.recordRun({
      ending: s.ending, won: true, vow: sum.vow,
      fullChapters: echoDone, heart: s.flags.heart || null,
      floor: sum.floor, time: sum.time, seal, ember: emberGain,
      // 这里比结算摘要里算余裕更早，直接问引擎，别依赖变量声明顺序
      margin: (Engine.battleMargin() || {}).grade || '',
    });
    Funnel.push('run_end', { n: Meta.memory.runs, won: 1, floor: sum.floor, ending: s.ending || 'plain', seal, time: sum.time, dmg: s.damageTaken || 0, dec: decSummary(s), sinceLoad: Math.max(0, Math.round((Date.now() - LOAD_AT) / 1000)) });
    Meta.ringWin(Engine.rings());   // 图鉴里记「带它通关过几次」
    const score = View.endScoreModel({
      mode: 'win', seal, sealName: sealDef.name, sealDesc: sealDef.desc,
      ending: s.ending, heart: s.flags.heart, echoDone,
      relicCount: relicIds.length, ringCount: ringList.length, ember: emberGain,
    });
    $('endScore').innerHTML = `<span class="es-top"><span class="es-grade ${score.cls}" data-seal="${score.cls}">${score.name}</span>
      <span class="es-num">${score.num}</span></span>
      <span class="es-meta">${score.meta}</span>`;
    $('endScore').title = score.title;
    const ed = $('endEmberDetail');
    if (ed) {
      // 明细的整行 HTML 由 View 一处拼（与折戟共用）：改文案/空态只动 view.js
      ed.innerHTML = View.emberDetailHtml({
        parts: ember.parts, total: emberGain, before: Meta.ember,
        killCount: ember.killCount, killStep: ember.killStep,
      });
    }
    // 诚实标注：这一局用过视频助力就写出来。榜单排序不动（广告不该脏了「这一局打得多好」），
    // 但玩家自己得看得见——否则「同样打到这儿，他怎么比我高」的错觉会先于任何解释产生。
    const adUsedWin = s.flags.adsUsed || 0;
    $('endTag').textContent = score.tag
      + (newDeepestWin ? ` · 破纪录：走得最远的一次（上次 ${D.floorLabel(prevDeepestWin)}）` : '')
      + (adUsedWin ? ` · 视频助力 ${adUsedWin} 次` : '');
    renderNextVow((Meta.memory.runs || 0) === 1);
    const margin = Engine.battleMargin();
    // 摘要条目与折叠全在 View 里定：顺序、几件算超、提示挂在哪一档，都不许在渲染层再判断一次
    const bm = View.briefModel(View.winBrief({
      dailyLabel: sum.daily ? Daily.label(sum.daily) : '',
      dailyCrossed,
      relicCount: relicIds.length, kills: s.flags.killCount || 0,
      worstHit: s.flags.worstHit, worstName: s.flags.worstName,
      retries: s.flags.retries,
      hint: nextSealHint(seal, s, echoDone),
      collectNew: s.flags.collectNew, collectionRemain: collectionRemain(),
      relicEdge: s.flags.relic_edge,
      margin, emberGain,
      fx: { zealFull: () => Engine.zealNeed().full, zealCut: () => Engine.zealFullCut() },
    }));
    Meta.add(emberGain);
    // IAA 卡点：余烬翻倍（Ads 未接入时按钮不出现，见 adOfferDouble）
    adOfferDouble(emberGain, ed);
    // 首通奖励只发一次：结算落袋后才标记，刷新页面也不会重发
    if (vowDef.ember) Meta.claimFirstWin(sum.vow);
    // 榜单排序用：同层同结局时，余裕高的排前面
    sum.margin = margin ? margin.grade : null;
    // 摘要区默认收起后半段（现在常有 6–8 枚胶囊，全铺开会把结算面板顶得很长）
    const briefEl = $('endBrief');
    briefEl.classList.remove('open');
    briefEl.innerHTML = bm.items.map((t) => `<span${t.extra ? ' class="brief-extra"' : ''}>${t.html}</span>`).join('')
      + (bm.toggle ? `<button class="brief-toggle" type="button">${bm.toggle}</button>` : '');
    const briefToggle = briefEl.querySelector('.brief-toggle');
    if (briefToggle) {
      briefToggle.addEventListener('click', () => {
        const open = briefEl.classList.toggle('open');
        briefToggle.textContent = open ? bm.openToggle : bm.toggle;
      });
    }
    const ringShorts = ringList.map((id) => D.rings[id].short).join(' ') || '无';
    // 「剩余生命」用决战结束那一刻（与难度基准同口径），之后买药回的血另标「现」——这层判断在 View.winStatsModel
    renderEndStats(View.winStatsModel({
      ending: sum.ending, sealName: sealDef.name, level: sum.level,
      atk: s.atk, def: s.def,
      finalHp: s.flags.finalHp, finalMaxHp: s.flags.finalMaxHp, curHp: s.hp,
      kills: s.flags.killCount || 0, relics, rings: ringShorts,
      echoDone, heart: s.flags.heart, vowName: (D.vows[s.flags.vow] || D.vows.none).name,
      signed, steps: sum.steps, time: sum.time,
    }));
    // 「塔的记忆」：跨局履历 + 下一局目标（P-4）——把"再来一局"变成"再来一局是为了 X"
    // 履历与目标的行数、口径全在 View.memModel（两页共用一套，胜局多两行）
    const memView = View.memModel(memInput('win', sum.floor));
    const memWrap = $('endMemory');
    if (memWrap) {
      // 胜局不折履历：清掉死亡页留下的折叠按钮与 open 态，免得按钮挂在一整块展开内容上
      const oldTg = el.endOverlay.querySelector('.mem-toggle');
      if (oldTg) oldTg.remove();
      memWrap.classList.remove('open');
      const paint = () => {
        // 誓约全解锁后，余烬改去点亮层灯：一层一盏，纯收藏，不加战力
        // 十三盏全亮＝收集到底（2026-11-27 变体1 诊断补终态）：此前这一格仍是
        // 一颗 `disabled` 的「点亮一盏（20 ✦）」，点不动也不说为什么——老玩家最后一屏
        // 留着一个死控件。满灯后改成一句交代，按钮不再渲染（下面那个 'full' 分支就成了兜底）。
        const lampFull = Meta.lamps >= LAMP_MAX;
        const lampRow = !memView.lockedVow
          ? `<div class="mem-lamps"><span>✦ ${Meta.ember} · 层灯 ${Meta.lamps}/${LAMP_MAX}</span>`
            + (lampFull
              ? '<span>十三盏都亮了——余烬留着，塔记得。</span>'
              : `<button class="lamp-btn" data-lamp="1"${Meta.ember < LAMP_COST ? ` aria-disabled="true" data-deny="余烬不够：还差 ${LAMP_COST - Meta.ember} ✦——通关一次能带回来"` : ''}>点亮一盏（${LAMP_COST} ✦）</button>`)
            + '</div>'
          : '';
        renderMemory(memView, lampRow);
      };
      paint();
      memWrap.onclick = (e) => {
        if (!e.target || !e.target.dataset || !e.target.dataset.lamp) return;
        // 余烬不够：现在按钮不再是 `disabled`（那不派发 click，底下那句 warn 根本到不了），
        // 走统一回执——抖一下 + 说清还差多少（2026-12-11 反馈审计）
        const lb = e.target.closest('[data-lamp]');
        if (lb && lb.dataset.deny) { denyHit(lb); return; }
        const r = Meta.lightLamp(LAMP_COST);
        if (r !== 'ok') { warn(r === 'full' ? '十三盏灯都亮了' : `余烬不够，还差 ${LAMP_COST - Meta.ember} ✦`); return; }
        Sound.play('relic');
        vibrate(12);
        paint();
        refreshStartBadges();
      };
    }
    saveBoard(sum);
    writeEndCode(sum);
    // 胜局也记「最近一局」：胜局的码本来就被名录认得出，这一步只是让这一格的口径保持「永远是最后打完的那局」
    saveLastRun(sum);
    // 胜局的码不用解释（一眼就是成绩）：上局死在半路留下的那行说明必须撤掉
    const winHint = $('endCodeHint');
    if (winHint) { winHint.hidden = true; winHint.textContent = ''; }
    // 平台桥接读这份摘要上报，不用再从 DOM 里抠数字
    if (window.__tm) window.__tm.lastRun = {
      ending: sum.ending, vow: sum.vow, floor: sum.floor, time: sum.time,
      steps: sum.steps, seal, goals: echoDone, daily: sum.daily || '',
    };
    Achievements.evaluate('finish', s, notifyAchievement);
    el.endOverlay.classList.add('show');
    refreshStartBadges();
  }

  // 有存档时首屏只推「继续游戏」：开新局是破坏性操作（覆盖进度），折成一行小字，
  // 点了还要过现有二次确认。没有存档时恢复「开始游戏」单按钮。
  function refreshStartActions() {
    const has = Engine.hasSave();
    const bn = $('btnNew'), bc = $('btnContinue'), nr = $('newRunRow');
    // 空串＝交回样式表决定 display（标题页按钮是 flex，写死 block 会把图标与文字挤成方块）。
    // 判据只看「是不是 none」，所以空串与 block 对这些闸门等价。
    if (bn) bn.style.display = has ? 'none' : '';
    if (bc) {
      bc.style.display = has ? '' : 'none';
      bc.classList.toggle('primary', has);
    }
    if (nr) nr.style.display = has ? 'flex' : 'none';
    // 档坏了（结构/关键数值校验不过）：首页明说一句，别让玩家以为进度凭空消失。
    // 做成一行不可点的灰字，不进开局可交互元素预算。
    // 两种「接不下去」分开说（2026-12-11）：旧数值版本那一档不是坏档——档好好的，
    // 是血以千计的年代跟现在的小数值世界接不上，说成「存档损坏」等于替玩家背错锅。
    // 两句都只在这里出现一次（`code-test` 钉着「进度那句只有一份」），别在别处再抄。
    const TXT_BROKEN = '上次的进度读不出来（存档损坏）；成就、余烬与榜单不受影响，只能从新的一局开始。';
    const TXT_OLDW = '上次那一局是旧数值版本存的（那时候的血以千计），这一版接不下去；成就、余烬与榜单不受影响，从新的一局开始吧。';
    const oldw = !has && Engine.oldWorldOnDisk();
    const broken = !has && !oldw && Engine.brokenSaveOnDisk();
    let hint = $('brokenSaveHint');
    if ((broken || oldw) && !hint) {
      const anchor = $('startEmber');
      if (anchor && anchor.parentNode) {
        hint = document.createElement('p');
        hint.id = 'brokenSaveHint';
        hint.className = 'start-broken';
        hint.textContent = oldw ? TXT_OLDW : TXT_BROKEN;
        anchor.parentNode.insertBefore(hint, anchor.nextSibling);
      }
    } else if (hint && (oldw || broken)) {
      // 同一块灰字按状态换句子：老档被隔离后「损坏 → 旧版本」这类切换不该留着旧文案
      hint.textContent = oldw ? TXT_OLDW : TXT_BROKEN;
    } else if (!broken && !oldw && hint) {
      hint.remove();
    }
    // 整块存储不可用：这句必须出现在开局之前，而不是打完一局之后
    let noStore = $('noStoreHint');
    if (!STORAGE_OK && !noStore) {
      const anchor2 = $('startEmber');
      if (anchor2 && anchor2.parentNode) {
        noStore = document.createElement('p');
        noStore.id = 'noStoreHint';
        noStore.className = 'start-broken';
        noStore.textContent = '设备不让存进度：能玩，关掉页面进度就没了。';
        anchor2.parentNode.insertBefore(noStore, anchor2.nextSibling);
      }
    } else if (STORAGE_OK && noStore) {
      noStore.remove();
    }
    // 成就档读不出来（坏 JSON）：原串已被 achievements.js 备份，但玩家攒的徽记这一次是空的——
    // 必须说一句，否则「成就怎么全没了」只能被归因成随手一个 bug（同 11-27「存档坏了」那条口径）。
    // 一行不可点的灰字，与上面两条共用一个宿主，不进开局可交互元素预算。
    let achHint = $('achBrokenHint');
    const achFail = (window.Achievements && Achievements.loadFail) ? Achievements.loadFail() : '';
    if (achFail && !achHint) {
      const anchor3 = $('startEmber');
      if (anchor3 && anchor3.parentNode) {
        achHint = document.createElement('p');
        achHint.id = 'achBrokenHint';
        achHint.className = 'start-broken';
        achHint.textContent = (Achievements.badKept && Achievements.badKept())
          ? '成就记录读不出来（原串已备份在浏览器里）——徽记得从头再攒，其余不受影响。'
          : '成就记录读不出来——徽记得从头再攒，其余不受影响。';
        anchor3.parentNode.insertBefore(achHint, anchor3.nextSibling);
        try { Funnel.push('err', { kind: 'ach_load', mode: achFail }); } catch (e) {}
      }
    } else if (!achFail && achHint) {
      achHint.remove();
    }
    // 设置档读不出来（2026-12-01 自检 · 与上一条同族）：回到出厂设置本身玩家一眼能看出来，
    // 但「为什么」看不出来——补一行灰字，和前两条共用宿主、不进开局可交互元素预算。
    let cfgHint = $('cfgBrokenHint');
    const cfgFail = Settings.loadFail ? Settings.loadFail() : '';
    if (cfgFail && !cfgHint) {
      const anchor4 = $('startEmber');
      if (anchor4 && anchor4.parentNode) {
        cfgHint = document.createElement('p');
        cfgHint.id = 'cfgBrokenHint';
        cfgHint.className = 'start-broken';
        cfgHint.textContent = '设置记录读不出来——声音与速度已回到默认（原串已备份在浏览器里）。';
        anchor4.parentNode.insertBefore(cfgHint, anchor4.nextSibling);
        try { Funnel.push('err', { kind: 'cfg_load', mode: cfgFail }); } catch (e) {}
      }
    } else if (!cfgFail && cfgHint) {
      cfgHint.remove();
    }
    // 灰字并排会把主按钮推出首屏（2026-12-01 08:xx 加练美术焦点B 实测）：真实最坏是**三条**
    // （存档坏 + 成就档坏 + 设置档坏；`noStore` 与这三条互斥——存储整块不可用时 ach/cfg 的
    // `getItem` 直接抛，压根没有 loadFail）。320×480 下三条并排量到 `panel.scrollHeight` 比可视区
    // 多 133px，「开始游戏」整颗落在首屏之外——玩家第一眼看到一块面板，就是这么一回事。
    // 折法：按「进度 > 存不了 > 成就 > 设置」留一条，其余收进一句括注（坏的东西说全，但只占一段）。
    // 单条坏时一个字都不动——四条各自的文案与探针（`storage-check` S12–S15 / `code-test`）都按单条写的。
    {
      const ORDER = [['brokenSaveHint', '进度'], ['noStoreHint', '存档'], ['achBrokenHint', '成就'], ['cfgBrokenHint', '设置']];
      // 判据必须是「**有字**」而不是「元素在」：小游戏的 shim 里 `$()` 是惰性补元素、
      // `remove()` 又不摘注册表，于是上面删掉的空块在 `$()` 里照样拿得到 ⇒ 只判存在会把
      // 三条**已经删掉、一个字都没有**的空块算成「另有存档、成就、设置记录也读不出来」，
      // 玩家明明只是存档坏了，却被告知成就和设置也坏了（2026-12-11 小游戏首屏实拍抓到）。
      const live = ORDER.map(([id, label]) => ({ el: $(id), label }))
        .filter((x) => x.el && String(x.el.textContent || '').trim());
      live.forEach((x) => { x.el.hidden = false; });
      if (live.length > 1) {
        const keep = live[0];
        const others = live.slice(1).map((x) => x.label);
        keep.el.textContent = keep.el.textContent.replace(/\s*（另有[^）]*）$/, '')
          + `（另有${others.join('、')}记录也读不出来）`;
        live.slice(1).forEach((x) => { x.el.hidden = true; });
      }
    }
  }

  // 通用二次确认（不放参数＝原来的「重置这一局」文案）：今日一塔要覆盖进度时也走这里
  let confirmCb = null;
  const CONFIRM_DEFAULT = {
    emoji: '🗘',
    title: '重置这一局？',
    text: '放弃当前进度，从立誓重新开始。<br>成就、余烬与誓约解锁都会保留。',
    ok: '确认重置',
  };
  function askConfirm(o) {
    const opt = o || {};
    const box = el.resetConfirmOverlay;
    if (!box) return;
    box.querySelector('.rc-emoji').textContent = opt.emoji || CONFIRM_DEFAULT.emoji;
    box.querySelector('.rc-title').textContent = opt.title || CONFIRM_DEFAULT.title;
    const html = opt.text || CONFIRM_DEFAULT.text;
    const txtEl = box.querySelector('.rc-text');
    // 两份写法都是有主的，顺序不能换（2026-12-13）：
    // 小游戏没有 CSS，它的确认卡是 paintConfirmScreen 按 `textContent` 排版的（main-entry.js），
    // 而 H5 这边要 `<br>` 换行——只写 innerHTML 时 shim 的 textContent 恒为空 ⇒ 小程序读到的是
    // 默认的那句「放弃当前进度，从立誓重新开始」。于是先给纯文本（清子树），再用 innerHTML 覆盖成
    // 带换行的版本：H5 显示后者，shim 留前者。
    txtEl.textContent = String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
    txtEl.innerHTML = html;
    $('resetConfirm').textContent = opt.ok || CONFIRM_DEFAULT.ok;
    confirmCb = opt.cb || null;
    box.classList.add('show');
  }

  // 重置游戏：放弃当前这一局并从头开始（保留成就、余烬与解锁）。统一走二次确认弹层。
  // 必须留在模块层：cfgReset（bindInput 内）与 btnNewRun（boot 内）两个绑定都引用它——
  // 2026-11-17 实测它误留在 bindInput 里时，boot 里的按钮一点就抛
  // ReferenceError: doResetRun is not defined（有存档的老玩家「开新局」必踩）。
  // 一局走完（通关 / 折戟后点「再来一局」）时把「本局走通的塔」记进 Meta：新局选塔时它们才亮着。
  // 只记到塔门（towerClear）也有一份，这里兜住「没踩塔门就走人」的那部分进度。
  // **重置不走这条**：重置要的是「只留本局」，用加法会把上一局的旧记录复活（见下）。
  function retireRun() {
    const st = Engine.state();
    if (!st || !st.flags) return;
    (st.flags.towersCleared || []).forEach((id) => Meta.markTowerEver(id));
  }

  function doResetRun() {
    Sound.stopMotif();
    Sound.setPad(-1);
    Sound.stopMusic();
    const n = Meta.incReset();
    // 重置前把塔门记录收回到本局的齿（2026-12-01 用户报障：重置后选塔页把「后面已经去过」的
    // 塔照样亮着）：earned 是本局真正踩过塔门的塔，towersEver 里多出来的那一截是上一局留下的，
    // 收回后它们回到未解锁（置灰）。顺序必须在 Engine.reset() 之前——reset 一过就读不到本局 flags。
    const st0 = Engine.state();
    Meta.retainTowersEver((st0 && st0.flags && st0.flags.towersCleared) || []);
    Engine.reset();
    refreshStartActions();
    closeCfg();
    openTower(null, { fresh: true });
    log('已重置本局 · 从头开始', 'gold');
    warn(`本局已重置（成就、余烬与誓约解锁保留）· 第 ${n} 次重来`, null, 'info');
  }

  // ---------- 标题页 ----------
  // 跨零点：开始页「今日一塔 · M月D日」与榜单「今日」档都按「渲染那一刻」的日期算——
  // 页面挂着过零点会一直写着昨天，点下去进的却是新一天的塔（文案与内容不一致＝谎话）。
  // 主循环约每秒对一次日期键；变了就重刷开始页，榜单开着就按新日期重筛。
  let startDayKey = Daily.keyOf(Date.now());
  function checkDayRollover() {
    const k = Daily.keyOf(Date.now());
    if (k === startDayKey) return false;
    startDayKey = k;
    refreshStartBadges();
    if (el.boardOverlay && el.boardOverlay.classList.contains('show')) openBoard();
    return true;
  }

  function refreshStartBadges() {
    const plain = Achievements.isUnlocked('end_plain');
    const tru = Achievements.isUnlocked('end_true');
    // 节奏纠偏：塔友榜（社交/排行）首次结算后才露脸——首局没有可比数据，
    // 开屏就摆一个榜单入口只会挤占「1 个核心动词」的预算。
    const metaOn = !isFirstRun();
    // 首局只留「开始游戏」一个开局动词：榜单与玩法说明都收起来（玩法仍在设置 ⚙ 里可看），
    // 第 2 局起恢复。工具行整行一起藏：只藏两颗按钮会剩下一颗孤零零的分隔点。
    ['btnBoard', 'btnBoard2', 'btnHelp'].forEach((id) => {
      const b = $(id);
      if (b) b.style.display = metaOn ? '' : 'none';
    });
    const tu = $('titleUtils');
    if (tu) tu.hidden = !metaOn;
    // 今日一塔同样是「第 2 局起」的东西：首局没有比较对象，多一个入口只会挤占开屏
    const bd = $('btnDaily');
    if (bd) {
      bd.style.display = metaOn ? '' : 'none';
      // 文案里写明今天守哪条誓约：这一模式跳过开局立誓，不说清楚会让老玩家以为少了第一步；
      // 而「今日之约」每天都换，只写日期等于把「今天更难」这件事藏起来。
      const dvDef = dailyVowDef();
      bd.textContent = `今日一塔 · ${Daily.label(Daily.keyOf(Date.now()))} · ${dvDef.name}`;
      // 誓约改的是这一局的走法（回血 / 金币 / 经验 …），名字本身不解释规则——
      // 所以按钮下面那一行把这条约的加成一字不改写出来，进塔前就能看清今天多了什么。
      const dt = dailyTie();
      const dh = $('dailyHint');
      if (dh) {
        dh.style.display = metaOn ? 'block' : 'none';
        dh.innerHTML = dt.locked
          ? `今日轮到 <b>${D.vows[dt.want].name}</b>（还没解锁）——今天不立誓 · 零点换下一座`
          : dvDef.name === '不立誓'
            ? '今天不立誓：塔是什么样就什么样 · 零点换下一座'
            : `今日之约 <b>${dvDef.name}</b>：${dvDef.desc} · 零点换下一座`;
      }
    }
    // 2026-12-04 用户：「不要有这个说明，没什么意义」——首屏那三个小圆片撤掉。
    // 「铁与霜 / 第六个名字 / 成就 N」是结局与收藏的计数器，但它们既不能点、也不解释自己是什么，
    // 摆在标题下面只是三粒要读的噪音；真要查进度有「图鉴」和结局页，那里有上下文。
    // 容器留着（后面的探针按 id 取，且清空后不占高度），内容一律不写。
    $('endingBadges').innerHTML = '';
    const art = $('startArt');
    art.classList.toggle('lit', plain || tru);
    art.classList.toggle('true', tru);
    const em = $('startEmber');
    if (em) {
      // 标题页只讲履历与余额；「还差多少解锁」放到立誓面板和结局页才有意义
      const mem = Meta.memory;
      const parts = [];
      // 首页这两格也是层号（2026-12-02 21:2x）：`deepest` / `lastFallFloor` 是总进度号，
      // 玩家脑里只有「锈塔 第 3 层」。`floorLabel` 是唯一换算处，这里只造句。
      const at = (n) => ((Number(n) || 0) > 0 ? D.floorLabel(n) : '尚未记下');
      if ((mem.runs || 0) > 0) parts.push(`第 ${mem.runs + 1} 次进塔 · 最远 ${at(mem.deepest)}`);
      if (Meta.ember > 0) parts.push(`✦ ${Meta.ember}`);
      if (Meta.lamps > 0) parts.push(`层灯 ${Meta.lamps}/${LAMP_MAX}`);
      if ((mem.falls || 0) > 0) parts.push(`💀 折戟 ×${mem.falls} · 上次倒在 ${at(mem.lastFallFloor)}`);
      em.textContent = parts.length ? parts.join(' · ') : '';
    }
  }

  // ---------- 楼层卡片 ----------
  // ---------- Boss 出场卡（点击 Boss 这一刻亮相：位图 + 名字条，读完点击确认才开打） ----------
  let bossIntroCb = null;
  const CN_NUM = ['一', '二', '三', '四', '五', '六'];
  function showBossIntro(m, floor, cb, hold) {
    if (!m || !m.boss) { if (cb) cb(); return; }
    const biTw = D.towerOf(floor);
    $('biKicker').textContent = biTw.main
      ? `第 ${CN_NUM[(m.chapter || 1) - 1]} 章 · 第 ${D.floorNo(floor)} 层`
      : `${biTw.name} · 第 ${D.floorNo(floor)} 层`;
    $('biName').textContent = m.name;
    $('biTitle').textContent = m.title || '';
    $('biPortrait').innerHTML = window.Portraits ? Portraits.render(m.name, 'hard', null, 'lg') : '';
    bossIntroCb = cb || null;
    el.bossIntroOverlay.classList.add('show');
    Sound.play('boss');
    vibrate([16, 40, 16]);
    // 亮相即接管流程，不再自动过：玩家点击（或按任意键）确认才关——
    // 以前 1.2 秒自动收，第一眼还没读完名字就没了；真想快，点一下就是快。
  }
  function closeBossIntro() {
    if (!el.bossIntroOverlay.classList.contains('show')) return;
    el.bossIntroOverlay.classList.remove('show');
    $('biPortrait').innerHTML = '';
    const cb = bossIntroCb;
    bossIntroCb = null;
    if (cb) cb();
  }

  let floorCardTimer = null;
  function showFloorCard(floor) {
    const f = D.floors[floor];
    setChapterColor(floor);
    const ch = f.chapter ? D.chapters[f.chapter - 1] : null;
    const tw = D.towerOf(floor);
    // 层数不露底：只报「现在是第几层」，不报「一共几层」。
    // 2026-11-28 用户口径：塔的高度是探索的一部分，写在卡片上等于把「还有多长」提前说完。
    $('fcNum').textContent = ch
      ? `${ch.title} · 第 ${D.floorNo(floor)} 层`
      : (tw.main ? `第 ${D.floorNo(floor)} 层` : `${tw.name} · 第 ${D.floorNo(floor)} 层`);
    $('fcName').textContent = f.name;
    $('fcTip').textContent = f.tip;
    const card = $('floorCard');
    card.classList.remove('show');
    void card.offsetWidth;
    card.classList.add('show');
    clearTimeout(floorCardTimer);
    // 卡上不带 tip（它进日志了），但停留仍按整段环境描写的阅读时长给：
    // 玩家在读日志里那一行，卡在这几秒里充当「这是哪一层」的书签。
    floorCardTimer = setTimeout(() => card.classList.remove('show'), readMs(f.tip));
  }

  // ---------- 点击寻路 ----------
  let walkTimer = null;
  // 正在自动行走时的目标（点击寻路/点怪/选路三种入口共用）：教学 NPC 把人拦下时，
  // 对白读完、路让开了，从当前格重新寻路续走这个目标——玩家不必再点一次（2026-12-08 用户报障
  // 「路中间有 NPC 就断路」）。任何手动输入（按键/再点击/拖动）都会 stopWalk 清掉它。
  let walkGoal = null;
  // 连续寻路（2026-12-11）：路上一只怪打完，从当前格重算到同一目标的剩余路，接着走。
  // 记的是**目标**不是剩余的步子——怪死了格子变空、钥匙被花了门就开了，原路径会过期。
  let pendingChain = null;
  // 中断之后还能接着走（2026-12-11 用户要；12:4x 改口径）：按下「中断行径」不是把这条路忘掉——
  // 目标一直记着，同一颗按钮变成「接着走」，按一下就按当前局面重新寻路过去。
  // **不过期**（原来 8 秒）：玩家要的是「它记得我要去哪儿」，而不是「跟我抢时间」。
  // 清掉的时机只有「你自己动了手」：键盘/点格另指一处（walkAlong 开头）、换层、死亡。
  let resumeGoal = null;
  function clearResume() { resumeGoal = null; }
  function offerResume(g) {
    if (!g) return;
    resumeGoal = { x: g.x, y: g.y };
  }
  // 屏幕右下的「中断行径 / 接着走」：只在自动行走（点击寻路 / 连续寻路）期间出现，
  // 停下来之后同一颗按钮变成「接着走」（**不过期**，见上面 resumeGoal 那段）。位置不变。
  function syncWalkHud() {
    const b = $('walkStop');
    if (!b) return;
    const walking = !!(walkGoal || pendingChain);
    const canResume = !walking && !!resumeGoal;
    b.classList.toggle('show', walking || canResume);
    b.classList.toggle('resume', !walking && canResume);
    b.setAttribute('aria-hidden', walking || canResume ? 'false' : 'true');
    const x = b.querySelector('.ws-x');
    const t = b.querySelector('.ws-t');
    if (x) x.textContent = walking ? '✕' : '▶';
    if (t) t.textContent = walking ? '中断行径' : '接着走';
    b.setAttribute('aria-label', walking ? '中断行径' : '接着走');
    // 连续寻路的「还剩几场」：路线账（chainTag）只在按下去那一现，之后打完一场回到棋盘，
    // 链自己在续走，玩家却看不到还剩多少——会以为「它怎么自己在动」，或者干脆手动打断
    // （2026-12-11 反馈审计）。挂在同一颗按钮的尾巴上，不新增浮层；逐场递减 3→2→1→收起。
    const note = b.querySelector('.ws-note');
    if (note) {
      const goal = pendingChain || (walking ? walkGoal : null);
      let txt = '';
      if (goal && typeof Engine.pathChain === 'function') {
        // pathChain 返回的是**步子数组**（`[[dx,dy],…]`），不是 {path} 对象——
        // 与 `chainTagOf` 同一个口径（`const p = Engine.pathChain(x,y)`）。
        const p = Engine.pathChain(goal.x, goal.y);
        if (p && p.length) txt = chainTag(p, true) || '';
      }
      note.textContent = txt;
      note.hidden = !txt;
    }
  }
  function stopWalk() {
    if (walkTimer) { clearTimeout(walkTimer); walkTimer = null; }
    walkGoal = null;
    pendingChain = null;
    Renderer.setTarget(null);
    // 路线预览一并收起（touch.js 的 clearPreview 同口径）
    if (typeof Renderer.setRoutePreview === 'function') Renderer.setRoutePreview(null);
    syncWalkHud();
  }
  // 战斗结算后回到这里：还活着、目标没变，就按当前局面重算剩下的路（见 applyFightResult 尾部）。
  function resumeChainIfAny() {
    const g = pendingChain;
    if (!g) return;
    const s = Engine.state();
    // 这一场还没打完（「只有格挡能活」那种：先读一句，读完 cb 又把它开打）：**链留着，先别动**。
    // 旧写法在这一步就 `stopWalk()` 把 `pendingChain` 清了，战后 `applyFightResult` 再找它已经晚了
    // ⇒ 打完这一只链就断（2026-12-11 自检抓到）。战斗结束那一头会再调回这里。
    if (battleBusy) return;
    pendingChain = null;
    // 打完这一只之后可能还有东西要读（升级演出不算，章末回响/抉择/死亡都算）：有遮罩就不硬续，
    // 玩家自己点一下更清楚——链只在「一路平推」时存在。
    if (!s || s.over || s.won || covered()) { stopWalk(); return; }
    if (s.x === g.x && s.y === g.y) { stopWalk(); return; }
    clickMove(g.x, g.y);
  }
  // NPC 对白收尾回调：路已让开，从人现在站的格子重算到原目标的最短路接着走。
  function resumeWalkIfAny() {
    const g = walkGoal;
    if (!g) return;
    walkGoal = null;
    const s = Engine.state();
    if (!s || s.over || s.won) return;
    if (s.x === g.x && s.y === g.y) return; // 已经到了
    clickMove(g.x, g.y);
  }
  // 这一路的账（2026-12-11 用户要「打不打过去得能先算」；12:4x 补收益）：沿路线数怪，
  // 按「现在的攻防」估每一场要掉多少血（含守誓之盾/誓约/锁环，与战前卡同一个 `predictReal`），
  // 同时把这一路的金币与经验加起来——「为了钥匙先打三只值不值」要有两头才谈得上取舍。
  // 打不过哪只就停在哪只——不编「打穿全程」的假账。数值是**约**：打完成长会变，实际只会更省。
  function chainTag(path, brief) {
    const s = Engine.state();
    if (!s || !path) return null;
    let px = s.x, py = s.y;
    let fights = 0, dmg = 0, gold = 0, exp = 0;
    for (const [dx, dy] of path) {
      px += dx; py += dy;
      const ch = Engine.tile(px, py);
      const m = D.monsters[ch];
      if (!m || m.ghost) continue;
      fights++;
      gold += m.gold || 0;
      exp += m.exp || 0;
      const p = Engine.predictReal(ch);
      if (!p || p.damage == null || !p.win) {
        // 打不过就只报「打到第几场」：后面的金币经验拿不到，写上去是空头
        return `第 ${fights} 场打不过`;
      }
      dmg += p.damage;
    }
    if (!fights) return null;
    // 短版（行走徽章用）：只有「还剩几场 / 掉多少血」——金币经验那是按下去时的决策账，
    // 一直挂在屏幕上的小字里放不下，也会把「还剩几场」这个当下最要紧的数挤没。
    if (brief) return dmg <= 0 ? `剩 ${fights} 场 · 不掉血` : `剩 ${fights} 场 · −${Math.round(dmg)} 血`;
    const take = `+${gold}💰 +${exp}✨`;
    // 一刀一个（承伤 0）就别写「−0 血」：读起来像坏了
    if (dmg <= 0) return `${fights} 场 · 不掉血 · ${take}`;
    return `${fights} 场 · 约 −${Math.round(dmg)} 血 · ${take}`;
  }
  function walkAlong(path, tx, ty, through, cells, opts) {
    if (!path || !path.length) return;
    const chain = !!(opts && opts.chain);
    clearResume();          // 又要走了：上一条指令留下的「接着走」作废
    Renderer.setTarget(tx, ty);
    walkGoal = { x: tx, y: ty };
    if (!chain) pendingChain = null;
    // 点击寻路的路线预览（2026-12-08 用户报「移动漂移不按路径走」）：把完整格子序列交给
    // 渲染层逐帧画点串——玩家点下去立刻看得见「会经过哪些格」，走到即灭。选路圆盘（touch.js）
    // 用的同一通道，pad:false＝只画点串不画圆盘。cells 缺省（键盘/拖动入口）不画。
    if (cells && cells.length && typeof Renderer.setRoutePreview === 'function') {
      const preview = { pad: false, cells: [{ pts: cells.slice(), start: performance.now() }], hotIdx: 0 };
      // 连续寻路：目标格上挂一行账（几场 / 约掉多少血 / 第几场打不过）
      if (chain) {
        const tag = chainTag(path);
        if (tag) { preview.tag = tag; preview.tagAt = cells[cells.length - 1]; }
      }
      Renderer.setRoutePreview(preview);
    }
    syncWalkHud();
    let i = 0;
    const step = () => {
      walkTimer = null;
      if (i >= path.length) { stopWalk(); return; }
      const [dx, dy] = path[i++];
      // 走到跟前 / 沿路撞上怪物：交战斗入口。
      // 连续寻路（chain）时**不取消目标**：记下目标就停，打完这一只由 resumeChainIfAny 续走。
      const sPre = Engine.state();
      const chPre = sPre ? Engine.tile(sPre.x + dx, sPre.y + dy) : null;
      const mPre = D.monsters[chPre];
      if (mPre && !mPre.ghost && (through || chain)) {
        if (walkTimer) { clearTimeout(walkTimer); walkTimer = null; }
        if (!chain) {
          stopWalk();
          resolveBattle(dx, dy);
          return;
        }
        pendingChain = { x: tx, y: ty };
        syncWalkHud();
        resolveBattle(dx, dy);
        // 没开打（打不过停在卡关条 / 弹了「格挡救命」对白）：对白会自己接回战斗，留着待续；
        // 其余情况这一段行程就算断了——目标清掉，别让「中断行径」挂在屏幕上。
        if (!battleBusy && !el.dialogOverlay.classList.contains('show') && !el.bossIntroOverlay.classList.contains('show')) {
          stopWalk();
        }
        return;
      }
      const s0 = Engine.state();
      const floor0 = s0 ? s0.floor : -1;
      const px0 = s0 ? s0.x : -1;
      const py0 = s0 ? s0.y : -1;
      act(dx, dy);
      const s1 = Engine.state();
      // 撞上教学 NPC：act 返回后对白已弹（dialogOverlay.show）。walkGoal 保留——
      // 对白读完让路后 resumeWalkIfAny 会从当前格重算剩余路程；这里只是停住脚步等对白。
      if (!s1 || s1.over || s1.won || battleBusy ||
          el.dialogOverlay.classList.contains('show') || shopOpen ||
          el.codexOverlay.classList.contains('show') || s1.floor !== floor0 ||
          (s1.x === px0 && s1.y === py0)) {
        // 人没动 + 没弹对白 + 没进战斗 = 真被挡死（如 NPC 已让路又被别的挡住）：放弃目标
        const npcBlock = s1 && el.dialogOverlay.classList.contains('show') && !battleBusy;
        // 对白把人拦下时，连续寻路要记住「还要去那儿」：读完 closeDialog 会接着走（见那边的 resume）。
        if (npcBlock && chain) pendingChain = { x: tx, y: ty };
        // 走不通了（墙 / 换层 / 撞东西 / 手滑点到了人身上）：整条行程收干净——
        // 以前这里只清 walkGoal 与目标框，**路线点串留在画面上**，换层后就变成上一层残留的轨迹。
        if (!npcBlock) stopWalk();
        else if (walkTimer) { clearTimeout(walkTimer); walkTimer = null; }
        return;
      }
      walkTimer = setTimeout(step, walkMs(105));
    };
    step();
  }

  // ---------- 拖动选路（touch v2）：按住格子拖向一边，方向圆盘挑路线 ----------
  // 2026-12-12：方向键的语义改成「玩家脚下第一步的方向」（引擎 pathsTo 同步重写）。
  // 旧版给的是「远处分岔口的走向」——玩家在 (3,1)、圆盘亮「左」，可第一步得先往下六格，
  // 扇面跟画面完全对不上；而且只收等长最短路，两条同长通道也只亮一个。
  function routeOpen(cx, cy) {
    const s = Engine.state();
    if (!s) return null;
    if (cx === s.x && cy === s.y) return null;
    const ch = Engine.tile(cx, cy);
    if (D.monsters[ch]) return null; // 点怪走 clickMonster 那套，不进选路
    const groups = Engine.pathsTo(cx, cy);
    if (!groups) return null;
    const names = ['up', 'down', 'left', 'right'];
    const avail = names.filter((d) => groups[d]);
    if (!avail.length) return null;
    const defaultDir = (groups.defaultDir && groups[groups.defaultDir]) ? groups.defaultDir : avail[0];
    const out = { tx: cx, ty: cy, junction: groups.junction, defaultDir };
    for (const d of names) {
      if (!groups[d]) continue;
      // cells 已是从玩家脚下到目标的完整序列（含起点），不再在 main 里拼公共段
      out[d] = { path: groups[d].path.slice(), cells: groups[d].cells.slice(), extra: groups[d].extra };
    }
    return out;
  }

  function routePick(cx, cy, routes, dir) {
    const s = Engine.state();
    if (!s || !routes || !routes[dir]) return;
    // 拖动途中局面变了（比如路线被挡）：路线走不下去时 walkAlong 会自己停下，这里只挡明显失效的
    const r = routes[dir];
    if (!r || !r.path || !r.path.length) return;
    Tips.show('walk');
    stopWalk();
    walkAlong(r.path, cx, cy);
  }

  window.__tmRouteHooks = {
    open: routeOpen,
    pick: routePick,
    // 圆盘只亮了一个方向（＝这一格只有一条最短路）：第三课只说一遍，走底部提示条不打断手势
    only: () => { if (Tips.mark('pad1')) Tips.banner('pad1'); },
  };

  // 点怪物：一次点击走到它跟前并直接开打，不用再点第二下
  function clickMonster(cx, cy) {
    const m = D.monsters[Engine.tile(cx, cy)];
    let best = null;
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([ox, oy]) => {
      const p = Engine.pathTo(cx + ox, cy + oy);
      if (p && p.length && (!best || p.length < best.path.length)) {
        best = { path: p, x: cx + ox, y: cy + oy };
      }
    });
    if (!best) {
      const near = Engine.pathToNear(cx, cy);
      if (near) best = { path: near.path, x: near.x, y: near.y };
    }
    if (!best) { warn('没有能靠近它的路'); return; }
    const dx = cx - best.x;
    const dy = cy - best.y;
    const adjacent = Math.abs(dx) + Math.abs(dy) === 1;
    // 补上「从相邻格撞向怪物」的最后一步，交给 walkAlong 的 through 分支开打
    const path = adjacent ? best.path.concat([[dx, dy]]) : best.path;
    stopWalk();
    walkAlong(path, adjacent ? cx : best.x, adjacent ? cy : best.y, adjacent);
    if (!adjacent) warn(`走到${m.name}附近，但被挡住了，先清开别的路`);
  }

  function clickMove(cx, cy) {
    const s = Engine.state();
    if (!s) return;
    // 「怎么走」教学改为底部横幅（Tips.banner）：它以前是全屏对白，
    // 会在寻路启动的同一瞬间打断 walkAlong（step 见 typing 即停）——
    // 玩家第一次点商店就'点完对白人物不动'，看起来像卡死。
    Tips.showWalkBanner();
    if (cx === s.x && cy === s.y) { stopWalk(); return; }
    const dx = cx - s.x;
    const dy = cy - s.y;
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      stopWalk();
      act(dx, dy);
      return;
    }
    const ch = Engine.tile(cx, cy);
    if (D.monsters[ch]) { clickMonster(cx, cy); return; }
    // 剧情 NPC（`&`）站在路上：直接寻路到它跟前停步、保留目标——对白读完让路后
    // resumeWalkIfAny 自动续走剩下的路（2026-12-08 用户报障「路中间有 NPC 不重算」）。
    // 引擎寻路已把 `&` 当墙（passableForPath），这里只需「走到他近旁 + 撞上去说话」：
    // 四邻里挑一个能站且离玩家最近的格走过去；最后一格是 NPC 时通过 through 分支开对话。
    if (ch === '&') {
      let best = null;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([ox, oy]) => {
        const p = Engine.pathTo(cx + ox, cy + oy);
        if (p && p.length && (!best || p.length < best.path.length)) {
          best = { path: p, x: cx + ox, y: cy + oy };
        }
      });
      if (best) {
        stopWalk();
        Renderer.setTarget(cx, cy);       // 目标标记仍指向他：走近了能认出「是他挡着」
        // 末步从近旁格撞向 NPC：walkAlong 的 act 会触发 npc 分支（弹对白），walkGoal 保留
        walkAlong(best.path.concat([[cx - best.x, cy - best.y]]), cx, cy);
        return;
      }
      warn('走不过去');
      return;
    }
    // 连续寻路（2026-12-11 用户要）：「可前往的点，路径途中如果有怪物，就一路挨个打过去」。
    // 开着＝几何最短路（把普通怪当可通行，遇怪就开打）优先于「绕开怪」；关掉＝老行为。
    // 两条路取最短路的那条，所以开着时永远不会比绕路更远。
    if (Settings.chain) {
      const chainPath = Engine.pathChain(cx, cy);
      if (chainPath && chainPath.length) {
        const cells = [[s.x, s.y]];
        let px = s.x, py = s.y;
        let fights = 0;
        for (const [dx, dy] of chainPath) {
          px += dx; py += dy; cells.push([px, py]);
          const mc = D.monsters[Engine.tile(px, py)];
          if (mc && !mc.ghost) fights++;
        }
        stopWalk();
        walkAlong(chainPath, cx, cy, false, cells, { chain: true });
        // 教学走底部提示条（与 walk 同一条）：全屏对白会在寻路启动的同一瞬间把脚步停住。
        if (fights && Tips.mark('chain')) Tips.banner('chain');
        return;
      }
    }
    const path = Engine.pathTo(cx, cy);
    if (path) {
      stopWalk();
      // 完整格子序列给路线预览：起点是当前格，逐步叠 path 的方向
      const cells = [[s.x, s.y]];
      let px = s.x, py = s.y;
      for (const [dx, dy] of path) { px += dx; py += dy; cells.push([px, py]); }
      walkAlong(path, cx, cy, false, cells);
      return;
    }
    // 被怪物截断的路线：沿"怪物可通行"的路径走到它跟前，撞上去开打
    const through = Engine.pathThrough(cx, cy);
    if (through && through.length) {
      let sx = s.x, sy = s.y;
      let cut = through.length;
      for (let i = 0; i < through.length; i++) {
        const nx = sx + through[i][0];
        const ny = sy + through[i][1];
        const ch2 = Engine.tile(nx, ny);
        if (D.monsters[ch2] && !D.monsters[ch2].ghost) { cut = i + 1; break; }
        sx = nx; sy = ny;
      }
      if (cut > 1) {
        stopWalk();
        walkAlong(through.slice(0, cut), cx, cy, true);
        return;
      }
    }
    const near = Engine.pathToNear(cx, cy);
    if (near) { stopWalk(); walkAlong(near.path, near.x, near.y); return; }
    warn('走不过去');
  }

  // ---------- 行动 ----------
  const dirs = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

  // 这一层还有活着的 Boss 吗（Boss 层才播 BGM）
  function floorBossAlive(s) {
    const f = D.floors[s.floor];
    if (!f || !f.boss) return null;
    return s.flags['bossKilled_' + f.boss] ? null : D.monsters[f.boss];
  }

  // 最近的有商人的楼层（打不过时的提示）——返回**0 基地图下标**，只在本塔里找。
  // 2026-12-12 两处收口：
  // ① 跨塔：原实现拿全图 stallFloors 比，站在无名塔第 1 层会被指去**钟塔第 13 层**
  //    （两座塔之间没有路，玩家只会来回找）。塔内挑法收进 `D.nearestStall`。
  // ② 刻度：原来返回进度号、文案却写「第 N 层」，而无名塔只有 20 层、顶栏写的是塔内层号
  //    （无名塔第 3 层被说成第 29 层）。层号换算只许走 `shopWhere`。
  function nearestShopFloor(floor) {
    return D.nearestStall(floor);
  }
  // 「找掌柜」的落点怎么说：塔名 + 塔内层号（`floorLabel` 吃进度号，这里补一次换算）。
  function shopWhere(fi) {
    return fi == null || fi < 0 ? '塔门' : D.floorLabel(D.progressNo(fi));
  }

  function enterFloor(first) {
    const s = Engine.state();
    // 换层＝上一层的「接着走」没意义了（目标在别的楼层）
    clearResume();
    // 换层必须把上一条行程彻底收干净（2026-12-11 用户报「刚进下一层，地图上还留着上一次行径的轨迹」）：
    // 只在 walkAlong 里清 walkGoal 是不够的——**路线点串（Renderer.setRoutePreview）和虚线目标框
    // 是渲染层的状态**，没人通知就一直画在新楼层上。stopWalk 是这条链唯一的清场出口
    // （计时器 / 目标 / 点串 / 中断按钮 一起收），换层一律从这里走。
    stopWalk();
    const f = D.floors[s.floor];
    // Boss 出场卡不再进层自动弹（2026-11-17）：一上楼就闪 1.2 秒，等于抢在遭遇前剧透、
    // 又什么都没看清。挪到 resolveBattle——点击 Boss 这一刻才亮相，读完才开打。
    clearStuck();
    Renderer.fade(first ? 420 : 320);
    Renderer.setAmbient(s.floor);
    if (floorBossAlive(s)) Sound.startMusic();
    else Sound.stopMusic();
    Sound.setPad(s.floor);
    Sound.setMotif(s.floor);

    if (!first) log(`来到第 ${D.floorNo(s.floor)} 层 · ${f.name}`, 'gold');
    log(f.tip);
    // 暗墙第一次出现：告诉他「墙上有缝」——密室本来就该藏，但藏到玩家不知道有这回事就是设计坏了。
    // 只教一次（落在存档 flags 里），以后靠那道细缝自己认。
    if (!s.flags.secretHint && f.map.some((row) => row.includes('x'))) {
      s.flags.secretHint = 1;
      Engine.save();
      log('墙上有一道细缝，风从那边过来——拿不准就朝它撞一下。', 'warn');
    }
    // 塔的身份一律由层号派生（`D.towerOf`）：46 层重做后 `D.floors[i]` 只剩
    // {name, chapter, tip, map} 四个字段，楼层对象上**没有** `tower` 这一项。
    const twHere = D.towerOf(s.floor);
    // 塔门就在脚下：矮塔第 1 层那块 `n` 既是进来的门，也是唯一的出路。
    // 不写这一句，玩家不会知道「打不动守门的轮」时还能回头——他只会以为这局到头了。
    // （判据原写 `f.tower` ⇒ 恒 undefined，这句提示从来没说过一次；2026-12-01 12:1x 改派生。）
    if (!twHere.main && s.floor === twHere.floors[0]) {
      // 「出塔＝这一趟白走」这句话只在踩到塔门时说得出口（离开弹层是**事后**才弹的）：
      // 只说「从门厅重来」会被读成「进度归位」，而实际连塔里攒的金币和临时属性一起归位——
      // 玩家攒了 144 金想带出去，出塔才发现清零，是本作最容易白挨的一次损失。
      log(`塔门就在你脚下：走开再踩回来就出塔——这座塔从门厅重来，${TOWER_RESET_LOST}都归位（血随身带走）。`);
    }
    showFloorCard(s.floor);

    logFloorReach(s);
    Engine.beginFloor();

    // 矮塔第一次进来：播一段进塔对白（每座塔一次）。放在章节剧情之前——
    // 矮塔没有章节，这两套触发条件互斥。
    // 2026-12-01 12:1x：判据原来写 `f.tower`，46 层重做后该字段不存在 ⇒ 恒 undefined，
    // **三座矮塔的进塔对白全成了死代码**（towerRust / towerAsh / towerBell 写了没人播），
    // 序章探针 B1 从 11:20 起一直是红的、被当成「序章重播的老红」放了两轮。改按 twHere.id 派生。
    if (!s.flags['towerEntered_' + twHere.id]) {
      s.flags['towerEntered_' + twHere.id] = true;
      Engine.save();
      // 首局只挡**锈塔**（标记照置，免得下一层才突然弹出来）：前 3 分钟已有「序章 4 屏 +
      // 道心教学对白」两处挡屏对白，第三处就顶破「教学弹窗 ≤2」的硬上限（`pace-audit` 实测 1–3 转红）。
      // 2026-12-12 05:0x 改：原来一律 `!isFirstRun()`，等于把灰塔/钟塔的进塔对白从首局里**永久删掉**——
      // 灰塔在第 6 进度（约第 10 分钟）、钟塔在第 14 进度，早越过那三分钟窗口，`pace-audit` 只量到第 2 层。
      // 而这两段是设定（「这里烧过，烧的不是塔，是名字」/「钟塔是主塔的表」），第一次走的人最该听。
      const introOk = !isFirstRun() || twHere.id !== 'rust';
      if (introOk && twHere.enter && S[twHere.enter]) { playStory(twHere.enter); return; }
    }

    // 章节入口 + 关键剧情（2026-11-30 加练·叙事：全部改成「塔 + 塔内层号」派生）。
    // 旧写法拿 s.floor 直接比层号（3 / 6 / 9 / 12），那是 13 层世界的绝对索引；四塔重排（5/8/13/20）后
    // 它们指向完全不相干的地方——最刺眼的是第 12 层：那是灰塔末层、第二只轮的门口，
    // 长明却在那儿念「你带下来几道锁」的锁芯台词（锁芯在第 46 层）。
    // 长明的五个幽灵屏（candle1/3/4/5）只有踩到地图上的 `G` 格才会播，而 46 张新图里一枚 `G` 都没有
    // ⇒ 五屏全成了「写了没播」。这里改由楼层锚点接住（地图不动、sim 不受影响）。
    const twNow = D.towerOf(s.floor);
    const pos = D.floorNo(s.floor);
    const at = (id, p) => twNow.id === id && pos === p;
    const seq = [];
    if (at('rust', 4) && !s.flags.ch2) { s.flags.ch2 = true; seq.push('ch2'); }
    if (at('ash', 2) && !s.flags.ch3) { s.flags.ch3 = true; seq.push('ch3'); }
    // candle2 讲的是「右边那扇红门后面是账房」——红门在灰塔才有（锈塔只有黄门），
    // 旧锚点把它和 ch2 一起塞在锈塔秤房，画面里根本没有那扇门。挪到灰塔第 5 层「余温」（屋门是红的）。
    if (at('ash', 5) && !s.flags.candle2) { s.flags.candle2 = true; s.flags.secret1 = true; seq.push('candle2'); }
    // 钟塔中段：十三层里此前只有进塔那一屏，中段十二层零叙事。这一屏埋「有人在数步子」，
    // 钟轮（塔内第 13 层）那句「四千三百二十一步」是它的回收点——一埋一收，隔九层。
    // 锚点取钟塔第 4 层：那层的楼层取景本来就是钟楼（`bell`），说「满墙是钟」时背景对得上；
    // 第 7 层是钟塔唯一的货摊层（`M` 砖），挪过去就成了「台词说钟、画面是秤」。
    if (at('bell', 4) && !s.flags.bellCount) { s.flags.bellCount = true; seq.push('bellCount'); }
    // 灰塔前五层没有秤（2026-12-12 05:0x）：数据实测灰塔塔内 1–5 层无 `M`，第一台秤在塔内 6——
    // 连续五层零补给、零交代，第一次进塔的人会以为「这塔就这样」。而 12-11 台账里那条改法写的是
    // 「打不动就下楼」，照抄会把人坑一次：出塔＝这座塔从门厅重来，塔里攒的金币和属性一并归位（见 5747 行那句）。
    // 所以这句只说**往前**的事（第六层有秤），不建议回头。锚点取塔内 3 层「粮仓」：空仓充当画面，
    // 也早于塔里第一场硬仗，不会等玩家把药喝光了才说。
    if (at('ash', 3) && !s.flags.dryAsh) { s.flags.dryAsh = true; seq.push('dryAsh'); }
    // 断供预告（2026-11-30 打磨·文案与行为一致）：那一版全图只有 8 层有秤（进度 4/7/9/12/20/30/33/38），
    // 主塔最后一次补给在进度 38 层，39–45 七层一间都没有，而 41（第三道锁）、45（第四道锁）正卡在里面。
    // 前三十层一直是「缺什么就回头补」，到这里突然断供，没人说过——第四条锁前带三成血就是这么来的。
    // 2026-12-12 06:0x 更正：12-11「每台秤一张货单」之后主塔是 8 台秤铺在塔内 3/4/10/11/15/18/19/20，
    // 这一屏（塔内 14）往上还有 4 台 —— 上面那句旧的实测数字只能当来历看，**断供的数目一律现算**。
    // 锚点取主塔第 14 层（层名就叫「长明」，说话人在场），在第三道锁的前一层；15 层已有 candle3，不挤一起。
    if (at('main', 14) && !s.flags.drySupply) {
      s.flags.drySupply = true;
      seq.push(...dryWarnScript(s));
    }
    // 主塔门厅：长明的「又见面了。这回你站在主塔里头，脚底下就是那把锁」本来就是为这一屏写的。
    if (at('main', 1) && !s.flags.candle1) { s.flags.candle1 = true; seq.push('candle1'); }
    // 锁身中段（第二道锁后）/ 刻名室前 / 宋铭的房间在下一层
    if (at('main', 11) && !s.flags.candle4) { s.flags.candle4 = true; seq.push('candle4'); }
    if (at('main', 15) && !s.flags.candle3) { s.flags.candle3 = true; seq.push('candle3'); }
    if (at('main', 17) && !s.flags.candle5) { s.flags.candle5 = true; seq.push('candle5'); }
    if (at('main', 18)) {
      if (!s.flags.ch4) { s.flags.ch4 = true; seq.push('ch4'); }
      // 塔顶：一件遗物都没拿的人——告诉这条路真的走得通（4.6% 极限通关），但只有一次机会。
      // 碑魔在下一层（主塔第 19 层），这句话必须在那之前说；旧锚点在第 12 层（灰塔），听众还没见过碑魔。
      if (!s.flags.noRelicTip && Engine.ownedRelics().length === 0) {
        s.flags.noRelicTip = true;
        warn('**精灵**：一件遗物都没拿，你也走到这儿了。碑魔不给第二次机会——把它当最后一战打。');
        log('精灵：这条路走得通，我只见过一次。', 'good');
      }
    }
    if (seq.length) {
      Engine.save();
      Achievements.evaluate('floor', s, notifyAchievement);
      playSequence(seq);
      return;
    }
    // 锁芯（主塔第 20 层）：收尾一句「你带下来几道锁」。
    // 脚下那四道章色弧是锁环系统唯一的现场读数，而锁环的篇目到这一屏才真正收口——
    // 所以这句必须按真实数目念，不能写死在 story.js 里。
    if (at('main', 20) && !s.flags.core) {
      s.flags.core = true;
      Engine.save();
      playStory(S.core.concat([['', View.coreRingLine(Engine.rings().length), 'think']]));
      return;
    }
    if (at('rust', 5) && !s.flags.solo5) {
      s.flags.solo5 = true;
      Engine.save();
      playStory('solitude');
    }
  }

  // 撞墙那句提示的最小间隔：键盘连发最短 ~95ms（walkMs），触屏连走还要更密；
  // 600ms 正好是「一按一下」与「按住不放」的分界，按住时只在开头说一次，不会刷屏。
  const BUMP_SAY_GAP = 600;
  let bumpSaidAt = 0;
  // 出塔会失去什么——全作三处说这件事，必须是同一份清单。
  // 引擎真相（`engine.enterTower`）：怪重铺、钥匙回本塔起点、金币清零、经验清零（等级回 1）、
  // 攻防回塔起点、`relic_*` 清空（塔里捡的遗物/药水/宝石全部作废）；**只有血随身带走**。
  // 2026-12-13：踩塔门的确认框原先只写「怪、钥匙、塔里捡到的一概归位」，最疼的三项
  // （金币、练出来的攻防和等级）一个字没提——玩家点「走出这座塔」才知道这一趟白走。
  // 一句话三个副本改一处必漏两处 ⇒ 收成这一个常量。
  const TOWER_RESET_LOST = '怪、钥匙、金币、塔里捡的东西、练出来的攻防和等级';
  // 回血来源那一句（2026-12-14 19:0x）：引擎只给 id（环/誓约的 id）+ 点数 + 叠层数，
  // 名字一律现取 `D.relics` / `D.vows`——叙事侧改过环名时这句跟着变，不用再改第二遍界面。
  // 「价格也是刻度」那类抄件的同族：界面里写死的名字，改一次漏三处。
  function healSrcText(src) {
    if (!Array.isArray(src) || !src.length) return '回血';
    const one = (p) => (p.ks || []).map((k) => {
      const d = (D.relics && D.relics[k]) || (D.rings && D.rings[k]) || (D.vows && D.vows[k]);
      return (d ? d.name : k) + (p.n > 1 ? `×${p.n}` : '');
    }).join('＋');
    return src.map(one).filter(Boolean).join('、');
  }

  // 换层事件的唯一落点（2026-12-04 抽出）：正常踩楼梯走这里，UI 只有一条路。
  function handleFloorEvent(ev) {
    const T = TN();
    const s = Engine.state();
    Sound.play('door');
    // 矮塔的塔门：不换层，先结算印记，再回塔群选下一座。
    if (ev.at && ev.at.towerClear) {
      const r = Engine.towerClear();
      if (r) {
        // 跨局记一笔：下次开新局时，这座塔的门在这座塔群的选塔页上就亮着。
        Meta.markTowerEver(r.tower.id);
        Achievements.evaluate('tower', Engine.state(), notifyAchievement);
      // 誓约赏金（2026-12-11 誓约循环）：矮塔走通按「当前誓约 × 塔位」发一次 ✦。
      // 重玩已领过的组合不再发（塔门面板照旧，只是没有那行 ✦）。
      // 賞金表 D.vowBountyOf（data 单源）：锈 ×1 / 灰 ×2 / 钟 ×4，none 2 / 利刃 6 / 重压 12。
      const vowId = (Engine.state().flags || {}).vow || 'none';
      const bounty = D.vowBountyOf(r.tower.id, vowId);
      const bountyFresh = bounty > 0 && Meta.towerVowBounty(r.tower.id, vowId);
      if (bountyFresh) Meta.add(bounty);
        const line = (S[r.tower.clear] || []).join('');
        openTower(`<b>${r.tower.name} · 走通了</b><br>${line}<br>`
          + (r.first
            ? `获得「${r.mark.emoji} ${r.mark.name}」 · 攻 +${r.mark.atk} / 防 +${r.mark.def} / 生命 +${r.mark.maxHp}，带进下一座塔`
            : `这座塔你已经走通过——「${r.mark.emoji} ${r.mark.name}」还带着。`)
          + (bountyFresh
            ? `<br><span style="color:var(--gold)">「${(D.vows[vowId] || D.vows.none).name}」的赏金 +${bounty} ✦——换一条更重的誓再走一遍，赏金翻倍。</span>`
            : ''), { newMark: r.first });
        // 走通那一套只给「第一次」：`first=false` 时面板正文写的是「这座塔你已经走通过」，
        // 而演出（遗物音 + 两段震动 + 白脉冲 + 日志「走通了」）照旧全给 —— 重玩一座走通过的塔，
        // 每次踩门都像又拿到一枚印记，与同一屏那句话说反（2026-11-29 焦点A 手感回归）。
        if (r.first || bountyFresh) {
          Sound.play('relic');
          vibrate([10, 30, 10, 30]);
          Renderer.pulse();
          log(bountyFresh
            ? `塔门开了：${r.tower.name} 走通了 ·「${(D.vows[vowId] || D.vows.none).name}」赏金 +${bounty} ✦`
            : `塔门开了：${r.tower.name} 走通了。`, 'gold');
        } else {
          Sound.play('door');
          log(`「${r.tower.name}」的塔门开着——你已经走通过这座塔。`);
        }
      }
      return;
    }
    // 矮塔第一层的下楼：退出这座塔，回塔群重选（进度从这座塔第 1 层重来）。
    // 这是「打不动守门的轮」时唯一的退路，所以出去这一下必须有一句话，
    // 不能只是面板重新铺一遍（玩家会以为自己误触了什么）。
    if (ev.at && ev.at.towerExit) {
      const ex = Engine.towerExit();
      const nm = ex && ex.tower ? ex.tower.name : '这座塔';
      // 进塔那一下有 `Sound.play('door')`（塔群卡片点击处），退塔这一下原先全静音：
      // 唯一一条退路踩下去只是整屏换成塔群，静音/戴耳机时等于「点了没反应」。
      // 全作「门」这一族动作都是 door 音（进塔 / 上楼 / 开黄门），这里对齐，别自创一种。
      Sound.play('door');
      vibrate([8, 18, 8]);
      log(`你退出了「${nm}」。`, 'gold');
      openTower(`<b>你退出了「${nm}」</b><br>塔门在身后合上：再进来，这座塔从门厅重来——${TOWER_RESET_LOST}都归位（血随身带走）。`);
      return;
    }
    // 惜挡之环：这一层一次格挡都没动，走的时候补了一笔钱——当场说明白，别让它悄悄进账
    if (ev.at && ev.at.gold > 0) {
      log(`惜挡之环：这一层没动格挡，上楼时留下 ${ev.at.gold} 金币。`, 'gold');
      Renderer.addFloat(`+${ev.at.gold}💰`, Engine.state().x * T + T / 2, Engine.state().y * T - 8, '#e8c46a');
    }
    // 上楼回血（慈悲 / 借灯·回廊·长明 / 基石）：这一笔一直在结算，界面此前一个字没有——
    // 隔壁惜挡之环那 9 金有飘字有日志，这边只有顶栏数字悄悄变大（玩家只会以为自己看错）。
    // 飘字落在新层入口格上（`changeFloor` 已把 x/y 换到对面楼梯口），血条读数同一帧就对上。
    if (ev.at && ev.at.heal > 0) {
      const sp = Engine.state();
      Sound.play('heal');
      log(`${healSrcText(ev.at.healSrc)}：上楼回复 ${ev.at.heal} 生命`, 'good');
      Renderer.addFloat(`+${ev.at.heal}❤`, sp.x * T + T / 2, sp.y * T - 6, '#6fe3a0');
    }
    enterFloor(false);
    return;
  }

  function act(dx, dy) {
    if (battleBusy) return;
    if (shopOpen || endShown) return;
    // 只认「对白框真的在屏幕上」这一件事。原来这里是 typing 会话或 overlay.show 任一为真，
    // 于是 typing 还亮着、但对白框已经被关掉时（探针强收浮层、或将来某个面板把对白顶掉），
    // 每一次点击都被当「翻页」吃掉：玩家看不见任何东西在翻页，人一步也走不动。实测复现：
    // 无头探针把上一段 afterYan 的浮层收掉后，商店链三层全部 reached=false，
    // busyState 读到 typing.idx 却在涨（看不见的翻页）。
    if (el.dialogOverlay.classList.contains('show')) { advanceDialog(); return; }
    // 盖住整屏的浮层开着时，一步都不许走：此前速查卡 / 重置确认 / 祭坛开着，
    // 方向键会把人一路走过去（能撞怪、能上楼），浮层只是贴在画面上的一层皮。
    // 对白与首屏不算（前者上面已经接管、后者没有局可走）。
    if (modalBlocksMove()) return;
    const s = Engine.state();
    if (!s || s.over || s.won) return;
    // 自己动手走了（键盘/方向键/点近格）：上一条「接着走」的承诺到此为止
    if (resumeGoal) { clearResume(); syncWalkHud(); }
    const ev = Engine.tryMove(dx, dy);
    const T = TN();
    switch (ev.type) {
      case 'idle':
        return;
      case 'blocked': {
        // 撞墙 / 撞读过的碑：引擎一直在 `msg` 里带话（「石墙挡住了去路」「碑上的字你已经读过了」），
        // 这里原先整条丢掉、只剩一声音效——手机拨到静音，按方向键就等于什么都没发生，
        // 新玩家第一分钟最容易做的一件事（往墙上按一下试试）恰好是全作唯一零反馈的操作。
        // 长按方向键会连撞（walkMs 最短 ~95ms），所以同一句压到 BUMP_SAY_GAP 才说一次，别把日志刷满。
        Sound.play('lock');
        const tBump = performance.now();
        if (ev.msg && tBump - bumpSaidAt > BUMP_SAY_GAP) {
          bumpSaidAt = tBump;
          log(ev.msg);
        }
        return;
      }
      case 'battle':
        resolveBattle(dx, dy);
        return;
      // 塔门（矮塔第 1 层的 `n`）：踩上去＝退出这座塔，而退出会让 `enterTower` 重建整座塔
      // ——属性回塔起点、地图/钥匙/金币/拾取全部复原。这一格和下楼楼梯画的是同一张 ▼，
      // 玩家从第 2 层走回门厅时分不出来，一步误触就烧掉一整座塔（2026-12-13 用户报障）。
      // 引擎（tryMove）已经不再当场退塔，这里问一句；点头才走 throughTowerDoor，取消＝原地不动。
      case 'towerDoor': {
        const tw = D.towerOf(s.floor);
        const nm = tw ? tw.name : '这座塔';
        Sound.play('choose');
        askConfirm({
          emoji: '🚪',
          title: `走出「${nm}」？`,
          text: `再进来时，这座塔从门厅重来：${TOWER_RESET_LOST}一概归位，血随身带走。<br>塔外的进度（印记、赏金、别的塔）不受影响。`,
          ok: '走出这座塔',
          cb: () => {
            const r = Engine.throughTowerDoor(dx, dy);
            if (r && r.type === 'floor') handleFloorEvent(r);
          },
        });
        return;
      }
      case 'locked': {
        Sound.play('lock');
        Renderer.flashTile(s.x + dx, s.y + dy, 'rgba(255,255,255,0.25)', 200);
        log(ev.msg, 'warn');
        // 红钥匙是**零余量**资源：地图上 6 把对 6 道门、一把不多（黄钥匙有富余，红钥匙没有）。
        // 于是「先开了可绕的那道，回头撞上必开的」就是**真的**卡住——而全作没有一处告诉玩家
        // 「秤上还能再买一把」（`rkey` 45 金、每次 +8，`D.shop` 里一直有货）。
        // 只在四个条件同时成立时说：缺的是红钥匙、手里一把都没有、**在主塔**（矮塔的货架只上
        // `potion/atk/def`，红钥匙在那儿根本买不到）、本塔下面还够得着一台秤。
        // 同一座塔只说一次（存进 flags）；没秤的塔不出声——那儿确实没有第二次机会，说「回去买」才是骗人。
        if (!(s.keys.r > 0) && /红钥匙/.test(ev.msg)) {
          const tw = D.towerOf(s.floor);
          const hasM = (f) => D.stallFloors.indexOf(f) >= 0;
          const below = tw.main ? tw.floors.filter((f) => f <= s.floor && hasM(f)) : [];
          if (below.length && !s.flags['rkeyTip_' + tw.id]) {
            s.flags['rkeyTip_' + tw.id] = 1;
            const rk = D.shop.find((x) => x.id === 'rkey');
            log(`红钥匙用完了——往回走，${D.depthText(below[below.length - 1])}的秤上还有一把（${Engine.priceOf(rk)} 金）。`, 'warn');
          }
        }
        return;
      }
      case 'open':
        Sound.play('door');
        Renderer.burst((s.x + dx) * T + T / 2, (s.y + dy) * T + T / 2, {
          count: 9, colors: ['#c9a23a', '#e8d27d', '#8a6a18'], speed: 90, life: [300, 620], size: [1.5, 3],
        });
        log(ev.msg, 'good');
        // 第一次开出门才交代「钥匙是有限的」（2026-11-30 拆句）：这句原先塞在薇洛首屏第 6 句里，
        // 她当时已经退进凹龛说不着话，而这句话真正有用的时刻正是玩家刚花掉第一把钥匙这一秒。
        // 只放一次（`flag` 落在存档里），且用 inmap 小对话——不铺全屏背景、不晾着玩家。
        if (!s.flags.doorTip) {
          s.flags.doorTip = 1;
          playStory(S.firstDoor, null, null, null, { inmap: true });
        }
        break;
      case 'floor':
        handleFloorEvent(ev);
        break;
      case 'story':
        Sound.play('pick');
        if (ev.msg) log(ev.msg, 'good');
        Renderer.ring(Engine.state().x, Engine.state().y, 'rgba(159,216,255,0.8)', T * 2, 480);
        playStory(ev.story);
        break;
      case 'relic':
        relicShowcase(Engine.state().x, Engine.state().y);
        Sound.play('relic');
        log(ev.msg, 'gold');
        warn(ev.msg, null, 'info');
        Tips.show('relic');
        Achievements.evaluate('relic', Engine.state(), notifyAchievement);
        if (ev.story) playStory(ev.story);
        break;
      case 'pickup': {
        // 2026-12-08 即时反馈分级（用户：增强及时反馈，让用户不间断地爽）：
        // 拾取不再是一个音效走天下——金币/宝石/药水/钥匙各有各的声音与粒子颜色，
        // 「捡到什么」听声就能分辨，颜色与飘字同色（视觉听觉同源）。
        const sP = Engine.state();
        const msgP = ev.msg || '';
        const atP = [sP.x * T + T / 2, sP.y * T];
        const gemBurst = (colors) => !REDUCED() && Renderer.burst(atP[0], atP[1] + T / 2, {
          count: 10, colors, speed: 95, life: [350, 700], size: [1.5, 3.5],
        });
        if (/金币/.test(msgP)) {
          Sound.play('coin');
          gemBurst(['#ffe08a', '#e8c46a', '#fff4d6']);
          Renderer.addFloat(ev.short || '+💰', atP[0], atP[1], '#e8c46a');
        } else if (/红宝石/.test(msgP)) {
          Sound.play('gem');
          gemBurst(['#ff8f8f', '#d83a3a', '#ffb3b3']);
          Renderer.addFloat(ev.short || '攻+', atP[0], atP[1], '#ff8f8f', false, 2000);
        } else if (/蓝宝石/.test(msgP)) {
          Sound.play('gem');
          gemBurst(['#9fd8ff', '#3a6fd8', '#cfe6ff']);
          Renderer.addFloat(ev.short || '防+', atP[0], atP[1], '#9fd8ff', false, 2000);
        } else if (/宝石/.test(msgP)) {
          Sound.play('gem');
          gemBurst(['#ffe08a', '#9fd8ff', '#ffb3e0']);
          Renderer.addFloat(ev.short || ev.msg, atP[0], atP[1], '#ffd27d');
        } else if (/生命 \+/.test(msgP)) {
          Sound.play('heal');
          gemBurst(['#6fe3a0', '#b8ffd9']);
          Renderer.addFloat(ev.short || '+❤', atP[0], atP[1], '#6fe3a0', false, 2000);
        } else if (/钥匙/.test(msgP)) {
          Sound.play('pick');
          gemBurst(['#ffd27d', '#c9a23a']);
          Renderer.addFloat(ev.short || '+🔑', atP[0], atP[1], '#ffd27d');
        } else {
          Sound.play('pick');
          Renderer.addFloat(ev.short || ev.msg, atP[0], atP[1], '#9fe8b0');
        }
        log(ev.msg, ev.good === false ? 'warn' : 'good');
        // 学会格挡：先播盾谱小传，接长明的用法教学（老玩家读过的不再复读）
        if (ev.blockLearned) {
          // 小传最后一句已经把用法说完：不再接第二段全屏对白（同一机制两个弹窗，
          // 是前 3 分钟最没必要的一次打断）。商店买盾谱仍走 Tips.show('block')。
          if (ev.story) playStory(ev.story, () => { Tips.mark('block'); });
          else Tips.show('block', { compass: blockCompassText(Engine.state().floor) });
        }
        // 后半部：小传播完提一句新比例
        if (ev.blockLearned2) {
          warn('**格挡强化**：承伤降到 **42%**，卸掉的伤三成化为经验。', null, 'info');
          if (ev.story) playStory(ev.story);
        }
        // 一袋金币：第六位勇者留的过路费，播一行来历
        if (ev.story === 'coinBagLore') playStory(ev.story);
        // 层清空提示（2026-12-08 即时反馈）：这一层的怪与可拾取物全部归零时，
        // 画面中心一记轻脉冲 + 「清净了」飘字——上一层的账结清了，往下走。
        // 只报一次（本层 flags 记账），不弹面板不打断。
        try {
          const stC = Engine.state();
          if (stC && !stC.flags['clearFx_f' + stC.floor]
            && Engine.floorMonsterCount() === 0 && Engine.floorPickupCount() === 0) {
            stC.flags['clearFx_f' + stC.floor] = true;
            Engine.saveSoon();
            if (!REDUCED()) Renderer.pulse();
            Renderer.addFloat('——清净了——', stC.x * TN() + TN() / 2, stC.y * TN() - TN(), '#ffe08a', true);
            Sound.play('clear');
          }
        } catch (e) {}
        break;
      }
      case 'altar':
        openAltar();
        break;
      case 'heart':
        openHeart();
        break;
      case 'event':
        openEvent(ev.eventId);
        break;
      case 'shop': {
        // 2026-12-11 用户：「当前上第 3 层会显示商店老板，这很奇怪呀，不要有这样的对话流程」。
        // 撞到秤＝要买东西，**直接开摊**：不再播四段掌柜首会（merchant / merchant2 / merchant3 / merchant4）。
        // 那四段是「承：商人」的叙事染色，读一次要挡 4 屏；玩家撞秤的意图是交易，不是听身世。
        // 文本留在 story.js 里（图鉴/叙事库可查），只是不再挡在摊子前面。
        // 精灵「秤上有面镜子」那句（2026-12-08 用户点名要的）保留：一次性的 inmap 小对话，不打断操作。
        // 2026-12-21：`ev.shopMode` 区分 M / < 器阁 / > 行商秤，三种店都走同一个 openShop。
        const sm = (ev && ev.shopMode) || 'stall';
        if (!s.flags.mirrorNudged && !s.flags.codex) {
          s.flags.mirrorNudged = true;
          Engine.save();
          playStory(S.mirrorNudge, () => { Sound.play('buy'); openShop(sm); }, null, null, { inmap: true });
          break;
        }
        Sound.play('buy');
        openShop(sm);
        break;
      }
      case 'npc': {
        // 第 1 层的教学人（2026-12-08 起是精灵；data.js npcs[0].name 是唯一真源）：
        // 第一次撞上他 = 整段教学；说完他把 `&` 从道心让开（npcStepAside 直接离场，返回 to=null）。
        // 之后在原地再撞到（该格已清空不会再触发；这分支主要防旧档边界），只留一句他自己的口气。
        const npc = D.npcOn ? D.npcOn(s.floor) : null;
        if (!npc) break;
        const first = !s.flags[npc.flag];
        playStory(first ? npc.story : npc.again, first ? () => {
          const r = Engine.npcStepAside(npc.id);
          if (!r) return;
          Sound.play('door');
          // r.to 恒为 null（2026-12-08 起人直接离场不落凹龛）：闪光落在道心那一格，
          // 老代码写 r.to[0] 会在 null 上取下标直接抛错，让路回调整条中断。
          Renderer.flashTile(r.from[0], r.from[1], 'rgba(255,224,176,0.34)', 420);
          log(npc.name + '提着灯侧过身，退进墙上的窄缝。窄道通了。', 'gold');
          // 教学对白读完、路让开了：如果这次撞人是点击寻路的一步，续完剩下的行程（见 walkAlong）
          resumeWalkIfAny();
        } : null, null, null, { inmap: true });
        break;
      }
      case 'princess':
        if (ev.hasJournal) playStory('princessTrue', () => showEndingChoice());
        // 带着第八位勇者的断剑走到塔顶：薇拉会认出它（变体段；没捡过剑走原段，不剧透）
        else if (Engine.hasRelic('edge')) playStory('princessPlainSword', () => completeEnding('plain', false), null, 'veiled');
        else playStory('princessPlain', () => completeEnding('plain', false), null, 'veiled');
        return;
      case 'move':
        Sound.play('step');
        if (Math.random() < 0.5) {
          Renderer.burst(Engine.state().x * T + T / 2, Engine.state().y * T + T * 0.8, {
            count: 2, colors: ['#5a6478', '#464f61'], speed: 30, life: [240, 420], grav: 60, size: [1, 2], spread: Math.PI,
          });
        }
        break;
    }
    refreshHud();
  }

  function closePortraitZoom() {
    el.portraitOverlay.classList.remove('show');
    const c = $('ptZoomCap');
    if (c) c.textContent = '';
    el.ptZoom.innerHTML = '';
  }

  // ---------- 输入 ----------
  let lastKeyAt = 0;
  function bindInput() {
    el.bossIntroOverlay.addEventListener('click', closeBossIntro);
    el.dialogOverlay.addEventListener('click', advanceDialog);
    // 点对白立绘 → 放大看大图（只对已有位图资产的角色生效，其余角色点击仍是对白推进）
    $('dlgPortrait').addEventListener('click', (e) => {
      if (!typing) return;
      const line = typing.lines[typing.idx];
      if (!line || !line.who) return;
      const P = window.Portraits;
      if (!P || !P.hasRaster || !P.hasRaster(line.who)) return;
      e.stopPropagation();
      openPortraitZoom(line.who, line.who, line.mood || 'calm');
    });
    el.portraitOverlay.addEventListener('click', closePortraitZoom);
    $('dlgSkip').addEventListener('click', (e) => { e.stopPropagation(); skipDialog(); });
    $('dlgPrev').addEventListener('click', (e) => { e.stopPropagation(); prevDialog(); });

    // 切回标签页时音频上下文可能被系统挂起：恢复并重排一次音乐
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { Sound.stopMotif(); return; }
      const st = Engine.state();
      if (!st || !Settings.music) return;
      Sound.setPad(st.floor);
      Sound.setMotif(st.floor);
      if (floorBossAlive(st)) Sound.startMusic();
    });

    // 战备罗盘开关（2026-11-28）：点一下切换「撞怪自动挑打法 / 白打」。
    // 显隐由 syncAutoPrep 管（只在持有 relic_tactic 时出现），这里只管交互与回执。
    // 回执走顶栏提示条而不是对白：玩家可能连续点两下，对白会排队、像卡住。
    // 2026-12-03 11:4x 自检抓回：11:2x「屏幕方向键整体移除」把它一起删了——这段当时紧贴在
    // 方向键那块代码后面，删块时整段被卷走，页面上还留着按钮、手指点下去一个字都不响。
    if (el.autoPrepBtn) el.autoPrepBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const on = Settings.toggleAutoPrep();
      Sound.play(on ? 'choose' : 'lock');
      vibrate(on ? [8, 12, 6] : 14);
      syncAutoPrep(Engine.state());
      warn(on
        ? '战备罗盘：**自动战备已开**——撞怪时自动用格挡/架盾。'
        : '战备罗盘：**自动战备已关**——撞怪直接打，不再动格挡。', null, 'info');
    });

    window.addEventListener('keydown', (e) => {
      if (el.startOverlay.classList.contains('show')) return;
      // 焦点在输入框（速查卡过滤框 / 贴码框）时：Esc 照常关浮层，但字母与方向键一律交还浏览器。
      // 此前全局 keydown 不认焦点：在过滤框里按 ← 光标移不动（被 preventDefault），按 d/a/s/w 人会走。
      const inField = !!(e.target && /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || ''));
      // 这两层叠在对白之上：先关上面那层，不能顺手把下面的对白也推进/跳过
      if (el.bossIntroOverlay.classList.contains('show')) {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closeBossIntro(); }
        return;
      }
      if (el.portraitOverlay.classList.contains('show')) {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closePortraitZoom(); }
        return;
      }
      // 战前面板：数字键直接选打法（1 = 直接开打，往后依次是格挡/架盾/缠斗）。
      // **Esc 故意不响应**（2026-11-26 04:0x 自检轮）：它与路遇 / 祭坛 / 锁芯门同类——都是「必须选一个」的屏，
      // 而全站其它浮层的 Esc 一律是「关掉」。原先这里把 Esc 绑成第一张卡（直接开打 = 承伤最大的那条），
      // 等于在「取消」这个肌肉记忆上挂了代价最贵的动作；面板提示行写的是「或按 1–N」，键位从不缺。
      // `code-test` 有「Esc 不许接到 prep 的选卡」守着，别再挂回去。
      if (el.prepOverlay.classList.contains('show')) {
        if (/^[1-9]$/.test(e.key)) { e.preventDefault(); pickPrepByKey(Number(e.key)); }
        return;
      }
      if (el.dialogOverlay.classList.contains('show') || typing) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); advanceDialog(); }
        else if (e.key === 'Escape') skipDialog();
        else if (e.key === 'Backspace' || e.key === 'ArrowLeft') { e.preventDefault(); prevDialog(); }
        return;
      }
      if (el.echoOverlay.classList.contains('show')) {
        if (e.key >= '1' && e.key <= '3') {
          e.preventDefault();
          const b = el.echoRings.children[Number(e.key) - 1];
          if (b) chooseRing(b.dataset.id);
        } else if ((e.key === 'Enter' || e.key === ' ') && el.echoClose.hidden === false) {
          e.preventDefault();
          closeEcho();
        }
        return;
      }
      if (el.heartOverlay.classList.contains('show')) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); setHeartFocus('take'); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); setHeartFocus('leave'); }
        else if (e.key === 'Enter' && heartFocus) { e.preventDefault(); chooseHeart(heartFocus); }
        return;
      }
      if (el.choiceOverlay.classList.contains('show')) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); setChoiceFocus('plain'); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); setChoiceFocus('true'); }
        else if (e.key === 'Enter' && choiceFocus) { e.preventDefault(); chooseEnding(choiceFocus); }
        return;
      }
      // 立誓页：开局第一个决策，此前只有鼠标能点（塔心石/结局同为「选卡片」却有 ←/→ + Enter）。
      // 高亮不预置——和那两屏一样，先按方向键才有焦点，避免一路 Enter 连点把约定了。
      if (el.vowOverlay.classList.contains('show')) {
        // 选错塔还能退回去：Esc 与「换一座塔」同一条路
        if (e.key === 'Escape') {
          e.preventDefault();
          el.vowOverlay.classList.remove('show');
          openTower(null, { fresh: true });
          return;
        }
        const cards = Array.prototype.slice.call(el.vowCards.querySelectorAll('.vow-card'));
        if (!cards.length) return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const back = (e.key === 'ArrowLeft' || e.key === 'ArrowUp');
          const next = vowFocus < 0
            ? (back ? cards.length - 1 : 0)
            : (vowFocus + (back ? -1 : 1) + cards.length) % cards.length;
          setVowFocus(next);
        } else if (e.key === 'Enter' && vowFocus >= 0) {
          e.preventDefault();
          const b = cards[vowFocus];
          if (b) chooseVow(b.dataset.vow);
        } else if (/^[1-9]$/.test(e.key)) {
          const b = cards[Number(e.key) - 1];
          if (b) { e.preventDefault(); chooseVow(b.dataset.vow); }
        }
        return;
      }
      if (endShown) return;
      if (shopOpen) { if (e.key === 'Escape') closeShop(); return; }
      if (el.devOverlay.classList.contains('show')) { if (e.key === 'Escape') closeDev(); return; }
      if (el.cfgOverlay.classList.contains('show')) { if (e.key === 'Escape') closeCfg(); return; }
      if (el.boardOverlay.classList.contains('show')) { if (e.key === 'Escape') closeBoard(); return; }
      if (el.codexOverlay.classList.contains('show')) { if (e.key === 'Escape') el.codexOverlay.classList.remove('show'); return; }
      if (el.collectionOverlay.classList.contains('show')) { if (e.key === 'Escape') closeCollection(); return; }
      // 这两层同样能取消，Esc 的覆盖面此前只到上面五个（速查卡 / 重置确认没有）
      if (el.hintBookOverlay.classList.contains('show')) { if (e.key === 'Escape') el.hintBookOverlay.classList.remove('show'); return; }
      if (el.resetConfirmOverlay.classList.contains('show')) {
        if (e.key === 'Escape') { el.resetConfirmOverlay.classList.remove('show'); confirmCb = null; }
        return;
      }
      if (inField) return;

      const k = e.key.toLowerCase();
      let d = null;
      if (k === 'arrowup' || k === 'w') d = dirs.up;
      else if (k === 'arrowdown' || k === 's') d = dirs.down;
      else if (k === 'arrowleft' || k === 'a') d = dirs.left;
      else if (k === 'arrowright' || k === 'd') d = dirs.right;
      if (d) {
        e.preventDefault();
        const now = performance.now();
        if (e.repeat && now - lastKeyAt < walkMs(95)) return; // 键盘重复降速，避免一步三格
        lastKeyAt = now;
        stopWalk();
        act(d[0], d[1]);
      }
    });

    el.canvas.addEventListener('click', (e) => {
      const s = Engine.state();
      if (!s || shopOpen || endShown || battleBusy) return;
      // 盖住整屏就别接点击。这里原先自己抄了一份小名单（对白/图鉴/设置/抉择/回响），
      // 和 act() 里的 modalBlocksMove() 是同一判据的第二份实现——加新浮层时只改一处，
      // 另一处照旧漏（11-27 速查卡就这么漏的）。归一成 covered()：名单只许长在 FULL_OVERLAYS。
      if (covered()) return;
      const rect = el.canvas.getBoundingClientRect();
      const cols = Renderer.getCols ? Renderer.getCols() : 11;
      const rows = Renderer.getRows ? Renderer.getRows() : 11;
      const size = rect.width / cols;
      const x = Math.floor((e.clientX - rect.left) / size);
      const y = Math.floor((e.clientY - rect.top) / size);
      if (x < 0 || y < 0 || x >= cols || y >= rows) return;
      clickMove(x, y);
    });

    // 中断行径 / 接着走（2026-12-11）：把「正在走的那条指令」停掉。已经开打的那一场不会被打断——
    // 它只是不再接着走下一只（pendingChain 清掉，applyFightResult 的续走判据就失效）。
    // 停下后目标记着（**不过期**，12:4x 改口径）：同一颗按钮变「接着走」，
    // 按一下就按当前局面重新算路走过去。
    const walkStopBtn = $('walkStop');
    if (walkStopBtn) {
      walkStopBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (walkGoal || pendingChain) {
          const g = walkGoal;
          Sound.play('lock');
          stopWalk();
          offerResume(g);
          syncWalkHud();
          warn('停下了——按「接着走」能续上，直到你点了别处。', null, 'info');
          return;
        }
        if (resumeGoal) {
          const g = resumeGoal;
          clearResume();
          Sound.play('step');
          clickMove(g.x, g.y);
        }
      });
    }

    // ---------- 怪物速查：长按（触屏）/ 右键（鼠标）怪物格子，弹一张小卡 ----------
    // 拖动选路回退后，「了解这只怪」一直没有入口；速查卡补上——只读信息，不改变玩法
    let probeTimer = 0;
    const probeDown = (e) => {
      const s = Engine.state();
      if (!s || covered()) return;
      const rect = el.canvas.getBoundingClientRect();
      const cols = Renderer.getCols ? Renderer.getCols() : 11;
      const rows = Renderer.getRows ? Renderer.getRows() : 11;
      const size = rect.width / cols;
      const x = Math.floor((e.clientX - rect.left) / size);
      const y = Math.floor((e.clientY - rect.top) / size);
      if (x < 0 || y < 0 || x >= cols || y >= rows) return;
      const ch = Engine.tile(x, y);
      const m = D.monsters[ch];
      if (!m || m.ghost) return;
      // 触屏长按 420ms；鼠标右键立即弹
      const delay = e.pointerType === 'mouse' ? 0 : 420;
      clearTimeout(probeTimer);
      probeTimer = setTimeout(() => {
        if (covered() || battleBusy) return;
        openMonsterProbe(m, x, y, e.clientX, e.clientY);
      }, delay);
    };
    const probeCancel = () => clearTimeout(probeTimer);
    el.canvas.addEventListener('pointerdown', probeDown);
    el.canvas.addEventListener('pointermove', probeCancel);
    el.canvas.addEventListener('pointerup', probeCancel);
    el.canvas.addEventListener('pointercancel', probeCancel);
    el.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      probeDown(e);
    });

    $('shopClose').addEventListener('click', closeShop);
    $('choicePlain').addEventListener('click', () => chooseEnding('plain'));
    $('choiceTrue').addEventListener('click', () => chooseEnding('true'));
    el.heartTake.addEventListener('click', () => { setHeartFocus('take'); chooseHeart('take'); });
    el.heartLeave.addEventListener('click', () => { setHeartFocus('leave'); chooseHeart('leave'); });
    $('btnBoard').addEventListener('click', openBoard);
    $('btnBoard2').addEventListener('click', openBoard);
    $('btnBoard3').addEventListener('click', openBoard);
    $('echoClose').addEventListener('click', closeEcho);
    el.echoOverlay.addEventListener('click', (e) => {
      if (e.target === el.echoOverlay && curEcho && !curEcho.pending) closeEcho();
    });
    $('boardClose').addEventListener('click', closeBoard);
    $('btnPasteCode').addEventListener('click', pasteChallenge);
    $('pasteCode').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.stopPropagation(); pasteChallenge(); }
    });
    $('btnCodex').addEventListener('click', openCodex);
    $('codexClose').addEventListener('click', () => el.codexOverlay.classList.remove('show'));
    // 「点一下就完事」的按钮，反馈必须落在按钮自己身上。
    // 榜单是整屏浮层（z-index 20），日志区被压在下面看不见——2026-11-17 加练焦点A 实测：
    // 点「复制码 / 复制挑战链接」成功后玩家屏幕上零变化，像是按钮坏了。
    // 就地换文案 1.4 秒再换回来：不挪版（flex:1 定宽）、不抢输入、也不靠玩家低头找日志。
    function flashBtn(btn, text) {
      if (!btn) return;
      if (!btn.dataset.label) btn.dataset.label = btn.textContent;
      btn.textContent = text;
      btn.classList.add('done');
      clearTimeout(btn._flashT);
      btn._flashT = setTimeout(() => {
        btn.textContent = btn.dataset.label;
        btn.classList.remove('done');
      }, 1400);
    }
    // 复制：剪贴板不可用时退化成「选中文本让你自己复制」（选中只能对有字可选的元素做）；
    // 没有可选中对象时（比如复制的是链接、屏上没有这段字）就直说复制失败，别假装成功。
    // 每条出口都是「按钮字变了 + 顶部提示 / 提示音」——三处出口不许只有一条静默的日志。
    function copyText(selEl, text, okMsg, btn) {
      const t = text || '';
      if (!t) { warn('这个码还没生成，先打完一局'); flashBtn(btn, '还没码'); return; }
      // 「—— 打完一局就有 ——」是占位符，不是码：真复制出去只会发一条读不出来的链接
      if (t.indexOf('——') === 0) { warn('先打完一局才有挑战码'); flashBtn(btn, '还没码'); return; }
      const ok = () => {
        log(okMsg, 'good');
        // 提示条在浮层之上（z-index 45 > 20），是这颗按钮唯一能「说清发生了什么」的通道
        warn(okMsg, null, 'info');
        flashBtn(btn, '已复制 ✓');
        Sound.play('choose');
      };
      const fail = () => {
        if (!selEl) { warn('复制失败，请手动复制挑战码'); flashBtn(btn, '复制失败'); return; }
        try {
          const range = document.createRange();
          range.selectNodeContents(selEl);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          log('已选中挑战码，长按/Ctrl+C 复制', 'good');
          warn('已选中挑战码，长按/Ctrl+C 复制', null, 'info');
          flashBtn(btn, '已选中');
        } catch (e) { warn('复制失败，请手动复制'); flashBtn(btn, '复制失败'); }
      };
      writeClipboard(t, ok, fail);
    }
    // 挑战链接：把码塞进地址发出去，朋友点开就收下（省掉「贴 50 多个字符」那一步）
    // 榜单面板与结算页共用这一条出口——两处的差别只是「从哪个元素读码」。
    function copyLinkOf(codeEl, btn) {
      const raw = (codeEl.textContent || '').trim();
      const shareMode = View.boardShareMode(location.href);
      // 占位提示里的名词跟着宿主喊：只能发码的宿主上说「挑战链接」会让玩家以为点的是链接
      // （按钮自己已经叫「复制挑战码」了）。名词与按钮字同源 View.shareNoun。
      const noCodeMsg = `先打完一局才有${View.shareNoun(shareMode)}`;
      // 「—— 打完一局就有 ——」/「—— 未达结局 ——」都是占位符：不拦的话会拼出一条 rival=—— 的链接发出去
      if (raw.indexOf('——') === 0) { warn(noCodeMsg); flashBtn(btn, '还没码'); return; }
      // APK（capacitor 的 androidScheme）里 `location.href` 是 `https://localhost/`：拼出来的
      // 链接只有自己手机能开、还缺 sharecode（网关 403）——发出去等于给对方一串打不开的地址。
      // 这种宿主上改发**码**：码在任何一端的当前版本里都能贴进榜单（链接省的那一步没有了，
      // 但至少对方真的能收到；要发链接得先有个能打开的地址）。
      if (shareMode !== 'link') {
        copyText(codeEl, raw, '挑战码已复制 · 发给朋友贴进榜单', btn);
        return;
      }
      const link = View.rivalLink(location.href, raw);
      if (!link) { warn(noCodeMsg); flashBtn(btn, '还没码'); return; }
      copyText(null, link, '挑战链接已复制 · 发给朋友点开就收下', btn);
    }
    $('btnCopyCode').addEventListener('click', () => {
      const myEl = $('myCode');
      copyText(myEl, myEl.textContent, '挑战码已复制', $('btnCopyCode'));
    });
    // 落款：改一次即刻入库，并把屏上的码重编一遍（写口在 `applyMyName`，画布弹键盘那条路同用）。
    $('myName').addEventListener('input', (e) => {
      applyMyName(e.target.value);
    });
    $('btnCopyLink').addEventListener('click', () => copyLinkOf($('myCode'), $('btnCopyLink')));
    // 结算页：刚通关是全游戏最想告诉别人的那一刻，码就摆在屏幕上——此前却只能靠手选，
    // 想复制还得先进榜单，而榜单那颗复制的是「历史最好一局」，未必是眼前这串。
    // 只放一颗、只做「发链接」：50 多个字符的码靠手贴没人干得下去，链接点开就收下；
    // 多摆一颗「复制码」等于把终点屏的可点元素从 3 推到 5，而终点屏预算是 4。
    $('btnEndShare').addEventListener('click', () => copyLinkOf($('endCode'), $('btnEndShare')));
    // 结算摘要里两处 ⓘ 的整句原来只放在 title 里：桌面悬停能看到，触屏**永远弹不出来**
    // （「决战余裕上 S 的两条路」正是决定「再来一局怎么打」的那句话）。与遗物/锁环 chip 同一条规矩——
    // 触屏没有 hover，就点一下把整句念出来。用委托：摘要会随局重渲，不必每次重绑。
    $('endBrief').addEventListener('click', (e) => {
      const t = e.target && e.target.closest ? e.target.closest('.brief-tip') : null;
      if (!t) return;
      const txt = t.getAttribute('title');
      if (txt) warn(txt, 6000, 'info');
    });
    $('btnCfg').addEventListener('click', openCfg);
    $('cfgClose').addEventListener('click', closeCfg);
    $('btnDev').addEventListener('click', openDev);
    $('cfgDev').addEventListener('click', () => { closeCfg(); openDev(); });
    // 广告位演示：没接 SDK 时唯一看得见卡点的地方（APK / 小游戏都没有地址栏可以加 ?adsdemo=1）。
    // 打开后：五个卡点的按钮全部出现，视频是假的 2 秒倒计时，但领奖走的是真代码。
    if ($('cfgAdsDemo')) {
      $('cfgAdsDemo').addEventListener('click', () => {
        if (!window.Ads || typeof Ads.setDemo !== 'function') return;
        if (Ads.realAvailable()) { warn('广告位已经接上了，不需要演示。', 4000, 'info'); return; }
        const on = Ads.setDemo(!Ads.demoOn());
        if (on) {
          mountAdDemo(true);
          warn('演示广告已打开：五个卡点都出现，视频是假的（2 秒倒计时），**领到的奖励会正常入账**。', 6500, 'info');
        } else {
          unmountAdDemo();
          warn('演示广告已关闭，卡点按钮恢复隐藏。', 4000, 'info');
        }
        // 卡关条那一格是常驻在屏上的：开关一变就要立刻重算（否则要在下一只怪才更新）
        renderStuckAd();
        refreshCfg();
      });
    }
    $('devClose').addEventListener('click', closeDev);
    // 跳层只有这一份实现：H5 的委托监听与小游戏画布的 `__tm.devJump` 都落在这里
    // （画布侧 shim 的 Elem 没有 closest，委托监听收不到画布派发的 click ⇒ 不能靠模拟点击）。
    el.devBody.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('.dev-floor');
      if (!b) return;
      devJumpTo(Number(b.getAttribute('data-f')));
    });
    $('btnHelp').addEventListener('click', () => { openCfg(true); });
    // 标题页右上角的齿轮（2026-12-03）：首屏唯一常驻的工具入口。设置面板本身已经能空局打开
    // （refreshCfg 对 state 为 null 安全），这里只负责把两处接到同一个 openCfg 上。
    if ($('btnTitleCfg')) $('btnTitleCfg').addEventListener('click', () => { openCfg(true); });
    $('cfgClearSave').addEventListener('click', () => {
      Engine.reset();
      refreshStartActions();
      refreshStartBadges();
      log('存档已清空');
      warn('存档已清空（成就、结局与余烬保留）', null, 'info');
    });
    // 玩法卡正文：层数 / 旧秤层 / 商人层 / 四道锁层 / 深色怪起点全是这一版塔图的事实，
    // 写死在 HTML 里已经错过两次（详见 data.js howtoText 的注释）。
    // 格挡比例从引擎取——55% / 42% / 架盾 85% 只有引擎那一份，文案不再抄第二份。
    (function () {
      const p = $('howtoText');
      if (!p) return;
      p.textContent = D.howtoText({
        block: Engine.BLOCK_BASE,
        block2: Engine.BLOCK_BASE2,
        spread: Engine.BLOCK_SPREAD,
      });
    })();
    // 版本戳：从 main.js 的 ?v= 指纹里读，和页面加载的真实资源同源
    (function () {
      const tag = $('buildTag');
      const src = (document.querySelector('script[src*="main.js"]') || {}).src || '';
      const m = src.match(/[?&]v=([a-z0-9]+)/);
      if (tag) {
        const worst = slowFrames.length ? slowFrames.slice().sort((a, b) => b.d - a.d)[0] : null;
        tag.textContent = 'build ' + (m ? m[1] : 'dev') + ' · 四塔 46 层'
          + (worst ? ' · 长帧 ' + worst.d + 'ms（阻塞 ' + worst.b + ' / 样式 ' + worst.s + '）' + (worst.w ? ' ' + worst.w : '') : '');
      }
    })();
    $('cfgWipe').addEventListener('click', () => {
      Engine.reset();
      Achievements.reset();
      Tips.reset();
      // 收藏图鉴属于跨局履历，跟成就同级——全清时一起清，并把记档签名复位
      const wmem = Meta.memory;
      wmem.seenRelics = [];
      wmem.seenRings = [];
      wmem.ringStats = {};
      Meta.saveMemory();
      collectSig = null;
      try { localStorage.removeItem('towermates_board'); } catch (e) {}
      refreshStartActions();
      refreshStartBadges();
      refreshCfg();
      warn('已清空存档、成就、收藏与榜单', null, 'info');
    });
    $('cfgReset').addEventListener('click', () => askConfirm({ cb: doResetRun }));
    // 认输重来（2026-12-11 用户点名）：底栏常驻出口。文案按「认输」的口吻走，
    // 不用默认那套「重置这一局」——玩家是在认输，不是在改设置。
    // 仍然走二次确认：这是丢进度的操作，一按就清等于把误触变成惩罚。
    $('giveUp').addEventListener('click', () => askConfirm({
      emoji: '\u2691',
      title: '我认输，重来？',
      text: '这一局从头再来：塔里的进度、金币、钥匙都清掉。<br>成就、余烬与誓约解锁会保留。',
      ok: '认输，重来',
      cb: doResetRun,
    }));
    $('resetCancel').addEventListener('click', () => { el.resetConfirmOverlay.classList.remove('show'); confirmCb = null; });
    $('resetConfirm').addEventListener('click', () => {
      const cb = confirmCb;
      el.resetConfirmOverlay.classList.remove('show');
      confirmCb = null;
      if (cb) cb();
    });
    $('gateClose').addEventListener('click', () => el.gateOverlay.classList.remove('show'));
    $('btnAgain').addEventListener('click', () => {
      el.endOverlay.classList.remove('show', 'death-mode');
      retireRun();
      Engine.reset();
      openTower(null, { fresh: true });
    });
    // 立誓页的「换一座塔」：选错了塔还能退回去，不用重开一局
    if (el.vowBack) {
      el.vowBack.addEventListener('click', () => {
        el.vowOverlay.classList.remove('show');
        Sound.play('click');
        openTower(null, { fresh: true });
      });
    }
    $('cfgRetry').addEventListener('click', () => {
      const ok = Engine.restoreFloor();
      closeCfg();
      if (!ok) { warn('没有可回到的本层起点'); return; }
      const s = Engine.state();
      Renderer.setAmbient(s.floor);
      Renderer.fade(420);
      refreshHud();
      s.flags.retries = (s.flags.retries || 0) + 1;
      Engine.save();
      log(`退回第 ${D.floorNo(s.floor)} 层入口`, 'gold');
      warn('已退回本层入口', null, 'info');
    });

    // 设置行
    $('cfgFx').addEventListener('click', () => { Settings.cycleFx(); refreshCfg(); });
    $('cfgSfx').addEventListener('click', () => {
      Settings.toggleSfx();
      refreshCfg();
    });
    $('cfgMusic').addEventListener('click', () => {
      Settings.toggleMusic();
      const st = Engine.state();
      if (!Settings.music) { Sound.stopMusic(); Sound.setPad(-1); Sound.stopMotif(); }
      else if (st) { Sound.setPad(st.floor); Sound.setMotif(st.floor); if (floorBossAlive(st)) Sound.startMusic(); }
      refreshCfg();
    });
    $('cfgVib').addEventListener('click', () => { Settings.toggleVib(); refreshCfg(); vibrate(12); });
    $('cfgCritters').addEventListener('click', () => { Settings.toggleCritters(); refreshCfg(); });
    $('cfgFast').addEventListener('click', () => { Settings.toggleFast(); refreshCfg(); });
    // 连续寻路：改完立刻生效（下一点就走新口径），当前这一段行程不打断——玩家要是正被一路打过去，
    // 先去点「中断行径」比在这里翻开关顺手。
    $('cfgChain').addEventListener('click', () => {
      const on = Settings.toggleChain();
      refreshCfg();
      warn(on
        ? '连续寻路：**一路打过去**——点到远处，路上挡着的怪会一只只打掉。'
        : '连续寻路：**绕开怪**走，只有绕不过去时才打挡路的那一只。', null, 'info');
    });
    const storyBtn = $('cfgStory');
    if (storyBtn) storyBtn.addEventListener('click', () => { closeCfg(); playStory('intro'); });
    $('cfgBattleSpeed').addEventListener('click', () => { Settings.cycleBattleSpeed(); refreshCfg(); });
    $('cfgFullRounds').addEventListener('click', () => { Settings.toggleFullRounds(); refreshCfg(); });
    $('cfgHintSpeed').addEventListener('click', () => { Settings.cycleHintSpeed(); refreshCfg(); });
    $('cfgHintBook').addEventListener('click', () => { el.cfgOverlay.classList.remove('show'); openHintBook(); });
    $('hbClose').addEventListener('click', () => el.hintBookOverlay.classList.remove('show'));
    $('cfgCollection').addEventListener('click', () => { el.cfgOverlay.classList.remove('show'); openCollection(); });
    if ($('cfgUpdate')) $('cfgUpdate').addEventListener('click', () => checkUpdate(true));
    $('colClose').addEventListener('click', closeCollection);
    if (el.stuckBar) el.stuckBar.addEventListener('click', () => {
      if (stuckInfo) sayHint(stuckInfo.lineKey || stuckInfo.key, stuckInfo.vars);
    });
    // 「借一把力」是条子里的按钮：点它要**拦住冒泡**，否则会连带触发条子的「点开看办法」对白
    // （对白框一盖，选择屏就看不见了——玩家只会觉得点了没反应）。
    if (el.sbAdBtn) el.sbAdBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openAidSheet();
    });
    if (el.adAidClose) el.adAidClose.addEventListener('click', closeAidSheet);
    if (el.adAidOverlay) el.adAidOverlay.addEventListener('click', (ev) => {
      // 点遮罩本身也关：这一屏只是「多一个选项」，任何一次点击都不该把人困在这儿
      if (ev.target === el.adAidOverlay) closeAidSheet();
    });
  }

  function openCfg(fromTitle) {
    // 标题页没有「本层」可回、也没有局可重置：这两颗留在局内设置。用严格相等，
    // 顶栏那颗 `addEventListener('click', openCfg)` 会把事件对象传进来，不能被当成 true。
    if (el.cfgOverlay) el.cfgOverlay.classList.toggle('from-title', fromTitle === true);
    refreshCfg();
    checkUpdate(false);
    el.cfgOverlay.classList.add('show');
    // 每次打开都从顶上看起：上一次滚到哪儿不该决定这一次的第一眼（也避免首行被裁成半截）。
    const cfgPanel = el.cfgOverlay.querySelector('.cfg-panel');
    if (cfgPanel) cfgPanel.scrollTop = 0;
  }

  // 版本自检（2026-12-03）：自动更新被 webview 缓存拦住时，这是玩家自己能按的第二条路。
  // 只读 version.json（no-store + 时间戳），不一致就带 v 参数重载——行为与入口脚本一致。
  function checkUpdate(manual) {
    const val = $('cfgUpdateVal');
    const cur = (document.querySelector('meta[name="build"]') || {}).content || '';
    if (!val) return;
    if (manual) val.textContent = '查询中…';
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !d.build) { if (manual) val.textContent = '查不到（离线？）'; return; }
        if (!cur || d.build === cur) { val.textContent = '已是最新 · ' + cur.slice(0, 6); return; }
        val.textContent = '发现新版，正在更新…';
        const u = new URL(location.href);
        u.searchParams.set('v', d.build);
        location.replace(u.toString());
      })
      .catch(() => { if (manual) val.textContent = '查不到（离线？）'; });
  }
  // ---------- 重看提示：设置里列出全部角色台词，点一条重播 ----------
  // 重看提示的样例数：缺一个键，面板里就会把 `{stall}` 原样印出来（玩家读到的是占位符）。
  // stall/atkStep/defGap/monster/growAtk/growHp 是 2026-12-12 补的——卡关那四条台词全都要它们。
  // compass 是 2026-12-14 20:3x 补的：`block` 那条台词（「格挡每层一次…{compass}」）当场拍到
  // 屏上是原样的 `{compass}`——它在提示库里是唯一一个漏网的（`code-test` 现在按 story 的提示库现扫，
  // 少一个键就红）。真值由 `blockCompassText(当前层)` 现算，与格挡那句在战场上说的是同一份。
  const BOOK_VARS = { n: '无名塔 第 3 层', name: '新的誓约', need: '17', atk: '11', gap: '6', dmg: '2482', hp: '1450',
    defCost: '540', stall: '3', atkStep: '1', defGap: '2', monster: '锈齿', growAtk: '1', growHp: '3',
    // compass 是兜底样例（`s` 取不到时的死路径）：12-16 04:0x 起正式路径一律由
    // `liveVars.compass = blockCompassText(s.floor)` 覆盖；样例也别写死层号/价目（会过期）。
    rounds: '4', compass: '想让它自动开，买下摊上的**战备罗盘**就行——撞怪自动挑最省血的打法' };
  const bookText = (t) => String(t).replace(/\{(\w+)\}/g,
    (m, k) => (BOOK_VARS[k] != null ? BOOK_VARS[k] : k));
  function richHtml(str) {
    return String(str)
      .replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }
  function openHintBook() {
    const list = $('hbList');
    if (!list) return;
    // 用当前真实状态填变量：卡关台词在面板里也显示「你现在的数字」
    const s = Engine.state();
    const liveVars = s ? Object.assign({}, BOOK_VARS, {
      need: stuckInfo && stuckInfo.vars.need || BOOK_VARS.need,
      atk: s.atk, hp: View.hpInt(s.hp), defNow: s.def, defGap: stuckInfo && stuckInfo.vars.defGap || 2,
      defCost: (stuckInfo && stuckInfo.vars.defCost) || 0,
      dmg: stuckInfo && stuckInfo.vars.dmg || BOOK_VARS.dmg, rounds: stuckInfo && stuckInfo.vars.rounds || 4,
      n: shopWhere(nearestShopFloor(s.floor)),
      growAtk: D.growth.atk, growHp: D.growth.maxHp,
      // 罗盘那句要按当前层现算（哪座塔的哪层、几金）：`block` 台词里的 {compass} 在战场上
      // 由 `Tips.show('block', {compass: blockCompassText(...)})` 填，重看簿也得给同一个真值。
      compass: blockCompassText(s.floor),
    }) : BOOK_VARS;
    const fill = (t) => String(t).replace(/\{(\w+)\}/g,
      (m, k) => (liveVars[k] != null ? liveVars[k] : m));
    const groups = [
      { title: '常规提示', src: S.hints, seenFlag: true },
      { title: '关键提示', src: S.keyHints, seenFlag: false },
    ];
    // 「碰过的怪」组（2026-12-14 20:2x）：首遇规则在收层之后只剩日志那一行（还被面板压着、
    // 还会滚走），这里给它一个可重看的出口。条目由 `View.traitBook` 从 `flags.traitSeen_*`
    // 与 `D.TRAITS` 现推，正文与战场上精灵念的是同一份 `tip`。
    const traitRows = View.traitBook(D.TRAITS, (s && s.flags) || {});
    const replay = {};
    let html = '';
    let hbTotal = 0;
    for (const g of groups) {
      // 2026-12-16 02:0x：本组有没有没读过的（与下面每条 `unseen` 同一判据）——有才在组标题上挂
      // `.has-unseen`（CSS 据此在右端画「金点＝没读过」，全读过不画悬空图例；画布同一口径）。
      const groupUnseen = !!g.seenFlag && Object.keys(g.src || {}).some((key) => !Tips.seen(key));
      html += `<div class="hb-group${groupUnseen ? ' has-unseen' : ''}">${g.title}</div>`;
      Object.keys(g.src || {}).forEach((key) => {
        hbTotal++;
        const row = (g.src[key] || [])[0];
        const who = Array.isArray(row) ? (row[0] || '旁白') : '旁白';
        const txt = fill(Array.isArray(row) ? row[1] : String(row || ''));
        const unseen = g.seenFlag && !Tips.seen(key);
        html += `<button class="hb-item${unseen ? ' unseen' : ''}" data-key="${key}" data-group="${g.title}" data-text="${txt.replace(/"/g, '&quot;')}"><span class="hb-who">${who}</span><span>${richHtml(txt)}</span></button>`;
      });
    }
    if (traitRows.length) {
      html += '<div class="hb-group">碰过的怪 · 它们的规矩</div>';
      traitRows.forEach((t) => {
        hbTotal++;
        const key = 'trait_' + t.id;
        replay[key] = [[t.who, t.line]];
        html += `<button class="hb-item" data-key="${key}" data-group="碰过的怪" data-text="${t.line.replace(/"/g, '&quot;')}"><span class="hb-who">${t.who}</span><span>${richHtml(t.line)}</span></button>`;
      });
    }
    // 2026-12-16 05:0x（加练 游戏性 焦点A）：关键字过滤一条不中时整块空掉——面板骤缩、屏上一句交代
    // 都没有（看着像坏了）。补一句空态并报出总条数（与榜面板 `.bd-empty` 同一条规矩：空态要说话）。
    html += `<div class="hb-empty" hidden>没有匹配的台词（共 ${hbTotal} 条）· 换个词，或清空过滤框</div>`;
    list.innerHTML = html;
    // 关键字过滤：按台词文本匹配，空组标题一并藏掉；0 命中时把空态放出来
    const filter = $('hbFilter');
    if (filter) {
      filter.value = '';
      filter.oninput = () => {
        const kw = filter.value.trim().toLowerCase();
        let lastGroup = null;
        let hits = 0;
        list.querySelectorAll('.hb-item, .hb-group').forEach((n) => {
          if (n.classList.contains('hb-group')) { n.hidden = true; lastGroup = n; return; }
          const hit = !kw || (n.dataset.text || '').toLowerCase().indexOf(kw) >= 0;
          n.hidden = !hit;
          if (hit) { hits++; if (lastGroup) lastGroup.hidden = false; }
        });
        const emp = list.querySelector('.hb-empty');
        if (emp) emp.hidden = !(kw && hits === 0);
      };
    }
    list.querySelectorAll('.hb-item').forEach((b) => {
      b.addEventListener('click', () => {
        const lines = replay[b.dataset.key] ||
          (b.dataset.group === '常规提示' ? S.hints : S.keyHints)[b.dataset.key];
        el.hintBookOverlay.classList.remove('show');
        if (!lines) return;
        say(lines.map((row) => Array.isArray(row)
          ? [row[0], fill(row[1]), row[2] || '']
          : fill(row)));
      });
    });
    el.hintBookOverlay.classList.add('show');
  }

  function closeCfg() { el.cfgOverlay.classList.remove('show'); }

  // ---------- 测试版 · 跳层（2026-11-29）----------
  // 右上角 🧪：四座塔的每一层一个按钮，点了直接过去。
  // 存在的理由是这一版地图 46 层全换，靠「从第一层开始玩」验证一层要几分钟。
  function openDev() {
    const s = Engine.state();
    el.devBody.innerHTML = D.towers.map((t) => {
      const first = D.progressNo(t.floors[0]);
      const last = D.progressNo(t.floors[t.floors.length - 1]);
      const cells = t.floors.map((fi) => {
        const now = s && s.floor === fi ? ' now' : '';
        return `<button class="dev-floor${now}" data-f="${fi}">${D.progressNo(fi)}</button>`;
      }).join('');
      return `<div class="dev-tower"><div class="dev-tower-head"><span class="dev-tower-name">${t.name}</span>`
        + `<span class="dev-tower-meta">${t.floors.length} 层 · ${first}–${last}</span></div>`
        + `<div class="dev-floors">${cells}</div></div>`;
    }).join('');
    el.devOverlay.classList.add('show');
  }
  function closeDev() { el.devOverlay.classList.remove('show'); }
  // 从测试版 · 跳层屏跳去某层（坐标/菜单点选与小游戏画布共用）：成功就收屏并落日志，失败用引擎那句 warn。
  function devJumpTo(fi) {
    const r = Engine.devJump(fi);
    if (!r || r.type !== 'floor') { warn((r && r.msg) || '跳不过去'); return false; }
    closeDev();
    const s = Engine.state();
    Renderer.setAmbient(s.floor);
    Renderer.fade(420);
    refreshHud();
    log(r.msg, 'gold');
    return true;
  }
  function refreshCfg() {
    applyFxClass(); // 画面特效开关：CSS 循环动效跟着一起停/恢复（见 applyFxClass 的注释）
    $('cfgFxVal').textContent = Settings.fx === 'low' ? '减弱' : '全开';
    $('cfgFxVal').className = Settings.fx === 'low' ? 'off' : '';
    $('cfgSfxVal').textContent = Settings.sfx ? '开' : '关';
    $('cfgSfxVal').className = Settings.sfx ? '' : 'off';
    $('cfgMusicVal').textContent = Settings.music ? '开' : '关';
    $('cfgMusicVal').className = Settings.music ? '' : 'off';
    $('cfgVibVal').textContent = Settings.vib ? '开' : '关';
    $('cfgVibVal').className = Settings.vib ? '' : 'off';
    $('cfgCrittersVal').textContent = Settings.critters ? '开' : '关';
    $('cfgCrittersVal').className = Settings.critters ? '' : 'off';
    $('cfgFastVal').textContent = Settings.fast ? '开（演出 ×0.42 · 走路 ×0.65）' : '关';
    $('cfgFastVal').className = Settings.fast ? '' : 'off';
    $('cfgChainVal').textContent = Settings.chain ? '开（一路打过去）' : '关（绕开怪）';
    $('cfgChainVal').className = Settings.chain ? '' : 'off';
    $('cfgBattleSpeedVal').textContent = BATTLE_SPEED_NAME[Settings.battleSpeed];
    $('cfgFullRoundsVal').textContent = Settings.fullRounds ? '开（每刀真实伤害）' : '关';
    $('cfgFullRoundsVal').className = Settings.fullRounds ? '' : 'off';
    $('cfgHintSpeedVal').textContent = HINT_SPEED_NAME[Settings.hintSpeed];
    // 右签由 View.hintBookTag 单点出：碰过怪之后把「怪规矩 N」也报出来（见 view.js 注释）
    const s = Engine.state();
    const hintN = Object.keys(S.hints || {}).length + Object.keys(S.keyHints || {}).length;
    const traitN = View.traitBook(D.TRAITS, (s && s.flags) || {}).length;
    $('cfgHintBookVal').textContent = View.hintBookTag(hintN, traitN);
    $('cfgCollectionVal').textContent = collectionText() + ' ›';
    // 广告位演示（2026-12-13）：只有「没接真广告」时才露这一行——配了 adUnitId 它自己消失。
    const adDemoRow = $('cfgAdsDemo');
    if (adDemoRow) {
      const show = !!(window.Ads && typeof Ads.realAvailable === 'function' && !Ads.realAvailable());
      adDemoRow.hidden = !show;
      const v = $('cfgAdsDemoVal');
      if (v) {
        const on = !!(window.Ads && Ads.demoOn && Ads.demoOn());
        // 与其余行同一个口径：只报状态（整行本来就点得到）。原先写「关 · 点一下开」，
        // 一行两段话在 320 档会把右侧挤出去，而「点一下」这件事每个玩家都懂。
        v.textContent = on ? '演示中' : '关';
        v.className = on ? '' : 'off';
      }
    }
    $('cfgRelics').innerHTML = RELIC_ORDER.map((id) => {
      const r = D.relics[id];
      const on = s && s.flags['relic_' + id];
      return `<div class="cfg-relic ${on ? 'on' : ''}"><i>${on ? r.emoji : '○'}</i>${r.name}<span>${on ? r.desc : '未获得'}</span></div>`;
    }).join('') + Engine.rings().map((id) => {
      const r = D.rings[id];
      return `<div class="cfg-relic on ring"><i>${r.emoji}</i>${r.name}<span>${r.desc}</span></div>`;
    }).join('');
  }

  // 遮罩是否完全盖住画布（盖住时暂停重绘）
  const FULL_OVERLAYS = ['startOverlay', 'dialogOverlay', 'shopOverlay', 'boardOverlay',
    'codexOverlay', 'cfgOverlay', 'hintBookOverlay', 'choiceOverlay', 'altarOverlay', 'heartOverlay', 'vowOverlay', 'eventOverlay', 'gateOverlay', 'echoOverlay', 'endOverlay', 'resetConfirmOverlay', 'collectionOverlay', 'prepOverlay',
    // 借一把力（广告位 aid 的选择屏，2026-12-12）：挡屏的，方向键绝不能替玩家走
    'adAidOverlay',
    // 「另一页在玩」：整屏遮罩 + 两个按钮，与速查卡 / 重置确认同一类。
    // 它从加进 index.html 那天就漏登记了——页面这时已经停止保存，方向键却还替玩家往前走，
    // 走了的路一条都进不了档（进度丢失）。加新浮层一律先看这份名单。
    'tabOverlay',
    // 2026-11-28 塔群：开局/塔门结算都在这一层，方向键绝不能替玩家走
    'towerOverlay',
    // 2026-11-29 测试版跳层：开了它还能用方向键走，跳完人就飘了
    'devOverlay'];
  function covered() {
    for (const id of FULL_OVERLAYS) {
      if (!el[id] || !el[id].classList.contains('show')) continue;
      // 画面内小对话（inmap，2026-12-01）：棋盘没有被打幕，玩家眼前还是那座塔——
      // 它必须继续画。旧写法把它当普通对白，于是火把不摇、怪的呼吸停、粒子不动，
      // 整座塔像一张静态贴图，玩家读到的就是「地图卡死了 / 怪物都不见了」（用户报障）。
      // 这条只放行**画**：输入仍由 act() 里的 dialogOverlay 分支接管（翻页），点画布也点不到
      // —— 浮层铺满全屏，点击先落在它身上。
      if (id === 'dialogOverlay' && el[id].classList.contains('inmap')) continue;
      return true;
    }
    return false;
  }

  // 「浮层开着就别走人」的名单：与 covered() 同源，但去掉对白（它的按键有自己的分支）
  // 与首屏（还没有局可走）。加新浮层时只改 FULL_OVERLAYS 一处，两边自动同步。
  function modalBlocksMove() {
    for (const id of FULL_OVERLAYS) {
      if (id === 'dialogOverlay' || id === 'startOverlay') continue;
      if (el[id] && el[id].classList.contains('show')) return true;
    }
    return false;
  }

  // ---------- 立誓 ----------
  // 2026-11-26 用户定稿：面板分成两块，回答两个不同的问题——
  //   ① 开局三路（不立誓 / 利刃 / 重压）：免费、永远可走、难度递增（负代价在 vows[].dmgMul，
  //      描述里的百分比必须与它同源），越难走通关留下的 ✦ 越多。首局就能选。
  //   ② 五条助力：**纯增益**、不带任何负面代价，用 ✦ 逐条买下后永久可选，且不再额外给 ✦。
  // 锁着的助力也必须把名字 / 档位 / 规则 / 价目全写在脸上（不许有看不到内容的誓约）。
  const isFirstRun = () => !((Meta.memory && Meta.memory.runs) || 0);

  // 立誓页的键盘高亮：只标一格，不改任何选中状态（选中＝Enter，见 keydown 的 vow 分支）
  function setVowFocus(i) {
    const cards = Array.prototype.slice.call(el.vowCards.querySelectorAll('.vow-card'));
    if (!cards.length) return;
    vowFocus = Math.max(0, Math.min(cards.length - 1, i));
    cards.forEach((c, idx) => c.classList.toggle('focus', idx === vowFocus));
  }

  // 只画卡（重画不改漏斗、不改提示）：买下一条后原地刷新，玩家不用重开面板。
  // 2026-11-26 用户定稿：开局三路（免费、难度递增）与五条助力（用 ✦ 解锁）分开摆——
  // 它们回答的是两个问题：上面是「这局走多难」，下面是「要买哪件让路好走的东西」。
  // 混成一张网，玩家会以为「难度」和「价格」是同一把尺子。
  function renderVowPanel() {
    const all = Object.keys(D.vows);
    const paths = all.filter((id) => id === 'none' || D.vows[id].path);
    const pool = all.filter((id) => id !== 'none' && !D.vows[id].path);
    const owned = pool.filter((id) => Meta.has(id)).length;
    // 余额行只显示数量本身（用户要求：展示余烬后不加乱七八糟的文字）
    const emberLine = $('vowEmber');
    if (emberLine) { emberLine.textContent = `✦ ${Meta.ember}`; emberLine.hidden = false; }
    // 「✦ 是什么」：只要还有锁着的助力就要解释，全解锁后自动收掉
    const emberNote = $('vowEmberNote');
    if (emberNote) emberNote.hidden = owned === pool.length;

    // 难度点：三点里亮几颗就是第几档，比写「一阶」更省字，也不受小字体 CJK 回退的牵连
    const pips = (n) => `<span class="vp-diff" title="难度 ${n}/3">${[1, 2, 3]
      .map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;

    const pathRows = paths.map((id) => {
      const v = D.vows[id];
      const acc = v.accent || '#e8c46a';
      // 誓约赏金（2026-12-11）：入的是哪座塔，就标那座塔的赏金（锈 ×1 / 灰 ×2 / 钟 ×4）。
      // 老的 +v.reward 是「全塔通关」的结算奖励，两者并存——矮塔赏金让「重誓重走」当场有钱拿。
      // 「已领」的组合标灰角标，玩家一眼看出哪条誓在这座塔还有钱拿。
      const tw = pendingTower || (Engine.state() && D.towerOf(Engine.state().floor).id) || 'rust';
      const bounty = D.vowBountyOf(tw, id);
      const got = Meta.hasTowerVowBounty(tw, id);
      const bountyTag = bounty > 0
        ? (got ? `<i class="vp-bounty got">赏金已领</i>` : `<i class="vp-bounty">塔赏 +${bounty} ✦</i>`)
        : '';
      return `<button class="vow-card vow-path" data-vow="${id}" style="--vy:${acc};--vy-soft:${acc}66;--vy-wash:${acc}1a">
        <span class="vp-glyph">${VowIcons.icon(id, 32, v.accent)}</span>
        <span class="vp-body"><span class="vp-name">${v.name}</span><span class="vp-desc">${v.desc}</span></span>
        <span class="vp-side">${pips(v.diff || 1)}${bountyTag}<b class="vp-reward">+${v.reward} ✦</b></span>
      </button>`;
    }).join('');

    // 首局的灰卡是「展柜」不是「货架」：余烬一定是 0（余烬只从这一局里赚），五张卡点了
    // 只会各弹一句同义的「余烬不够」。保留内容可见（用户 11-26 定稿：不许有看不到内容的誓约），
    // 但第一局里把「点一下」这条路封掉——第二局起恢复可买。
    // 2026-12-03 减负：「打完这局攒」原本五张卡各写一遍（同一句话的五遍回声），
    // 现在只由分节标题说一次（「攒够 ✦ 才解锁」），卡面只留价目。
    const firstRun = isFirstRun();

    const poolCards = pool.map((id) => {
      const v = D.vows[id];
      const locked = !Meta.has(id);
      const shelf = locked && firstRun;
      const affordable = locked && !shelf && Meta.ember >= (v.ember || 0);
      // 2026-12-03 减负：档位短签（轻羽/重金…）不再上卡。五个自造词里有三个与卡名同义
      // （无名之誓·无名、贪婪之誓·重金、苦行之誓·苦行），另两个玩家读不出意思；
      // 而档位本来已由「卡序 + 价目 + 顶部 3px 主色条」说清——删掉这一行，五张卡各矮 20px。
      // 「上局用的那条」标在名字右边（重开的人一眼认出自己那条）
      const lastMark = (Meta.memory.lastVow || '') === id ? '<span class="vc-last">上局</span>' : '';
      // 锁着的只报价目：余额就在上方，五张卡各写一遍「还差 N」是同一句话的五遍回声。
      // 「点一下买下」同理——可买的那几张用金色价目（.ok）区分，点下去有 toast 接着教下一步。
      const foot = locked
        ? `<span class="vc-unlock ${shelf ? 'shelf' : (affordable ? 'ok' : '')}">🔒 ${v.ember} ✦</span>`
        : `<span class="vc-unlock owned">✓ 已解锁</span>`;
      const acc = v.accent || '#e8c46a';
      // 三种状态各有一套视觉，不靠字说明：没买但买得起＝实线金边（can）、
      // 首局展柜＝灰虚线且不可点（shelf）、余烬还差＝灰虚线（locked dim）。
      const state = !locked ? '' : (shelf ? 'locked shelf' : (affordable ? 'locked can' : 'locked dim'));
      return `<button class="vow-card ${state}" data-vow="${id}" style="--vy:${acc};--vy-soft:${acc}66;--vy-wash:${acc}1a">
        <span class="vc-top">${VowIcons.icon(id, 22, v.accent)}<span class="vc-name">${v.name}</span>${lastMark}</span>
        <span class="vc-desc">${v.desc}</span>
        ${foot}
      </button>`;
    }).join('');

    // 分节标题那句「用 ✦ 解锁」在五条全买下之后就是过期说法（空态要交代，别让玩家以为还有东西没买）。
    // 首局换「攒够 ✦ 才解锁」：它同时回答「为什么这五张是灰的、点了没反应」——这句话只出现一次，
    // 不再印在五张卡上。
    // 2026-12-03 22:56：原句是「首局走完即解锁」，那是句**假承诺**——解锁要钱不要时间：
    // 败局余烬只由 ⌊击杀/10⌋ + 路遇 + 碎片 累加（View.emberModel），sim 实测前三层累计 24 杀 ⇒ 2 ✦，
    // 而最便宜那条誓约 6 ✦ ⇒ 首局死在第 3–4 层（新手最常见的死法）走完回来，一张都没解锁。
    // 改成陈述资源来源：说了「怎么才能解锁」，也不再替玩家担保一个不成立的时点。
    const sectLabel = (pool.length && owned === pool.length) ? '已全解锁'
      : (firstRun ? '攒够 ✦ 才解锁' : '用 ✦ 解锁');
    el.vowCards.innerHTML = `<div class="vow-paths">${pathRows}</div>
      <div class="vow-sect"><b>助力</b><span>${sectLabel} · ${owned}/${pool.length}</span></div>
      <div class="vow-pool">${poolCards}</div>`;
    el.vowCards.querySelectorAll('.vow-card').forEach((b) => {
      // 展柜卡（首局的锁卡）不接点击：点它只有一句「余烬不够」，连点三张就是三遍同一句话
      if (b.classList.contains('shelf')) return;
      b.addEventListener('click', () => chooseVow(b.dataset.vow));
    });
  }

  // ---------- 塔群 ----------
  // 2026-11-28 二改（用户定稿）：塔群挪到立誓之前——先看见要走哪座塔，再为它立誓。
  //   ① 新局 / 重开 / 重置（fresh）：面板是「选塔」。此时可能还没有存档，
  //      可进哪座按「曾经走通过的塔」(Meta.towersEver) 算；点一座 → 进它的立誓页。
  //   ② 塔内（踩塔门 / 从塔底退出）：状态从本局存档现算，点塔直接换塔，不立誓。
  // 每次打开都重画，不缓存上一屏点过哪座——进度只有 Meta 与存档两个真源。
  // 塔序（锈→灰→钟→无名）是塔群唯一的结构事实，三处读它：解锁判据 / 点锁卡的话 / 锁卡上的短因由。
  // 2026-12-03 12:5x 收成一处——此前 `indexOf - 1` 抄了三份，改塔序时会有一条悄悄指错门。
  const prevTower = (t) => {
    const idx = D.towers.indexOf(t);
    return idx > 0 ? D.towers[idx - 1] : null;
  };
  const towerOpenEver = (t, ever) => {
    if (t.main) {
      const need = D.towers.filter((x) => !x.main).map((x) => x.id);
      return need.every((x) => ever.indexOf(x) >= 0);
    }
    const prev = prevTower(t);
    return !prev || ever.indexOf(prev.id) >= 0;
  };
  const towerLockMsg = (t) => {
    if (t.main) return '三座矮塔还没走通，主塔的门不认你';
    const prev = prevTower(t);
    // 2026-12-11 誓约循环：指路的话带上「重誓领赏」这条正解——灰塔锁着时，
    // 玩家该听到的不是「去不了」，而是「回上一座塔立更重的誓，赏金够你补账」。
    if (prev) return `先走通「${prev.name}」——打不动就回${prev.name}立更重的誓（利刃/重压），赏金 ✦ 够把账补上`;
    return '这座塔还没开';
  };
  // 锁卡上那四个字的因由（2026-12-03 12:5x）：此前一律「未解锁」，于是「先读一圈再动手」的玩家
  // 读到的是「不知道要满足什么」——因由只存在于点下去后 2 秒就消失的那行红字里。
  // 四字是**排版约束不是文风**：状态列 `flex:none`，开着的卡「从这里起」实宽正好 44px（320 实拍），
  // 锁卡多一个字就得从正文列扣 11px（正文列只有 278px，`em` 那行已经在贴边）。
  const towerLockTag = (t) => {
    if (t.main) return '三塔未通';
    const prev = prevTower(t);
    return prev ? prev.name + '未通' : '未解锁';
  };

  // 教练卡要等进塔对白读完再弹：固定 350ms 时塔一的 4 句剧情还在播，两层遮罩会叠在一起
  // （实拍确认）。改成轮询，对白关掉才弹，只弹一次。选塔进塔与立誓进塔共用。
  function armOpeningTips() {
    const arm = () => {
      if (el.dialogOverlay.classList.contains('show')) { setTimeout(arm, 350); return; }
      const st = Engine.state();
      if (!st || quickStart || st.flags.tipsOpening) return;
      st.flags.tipsOpening = true;
      Engine.save();
      Tips.show('opening');
    };
    setTimeout(arm, 450);
  }

  // 序章四张 CG 提前拉（2026-11-29）：从点「开始游戏」到序章第一幕，中间隔着「选塔 + 立誓」
  // 两屏，够下完 570KB。Backdrops.preload 的 idle 预热不一定已经轮到（冷启动点得快时它还在
  // load 之后排队），这里是玩家一定会经过的那一拍。重复调用无成本：ensure 内部按 src 去重。
  function warmIntro() {
    if (!window.Backdrops || !Backdrops.prefetch) return;
    for (let i = 1; i <= 4; i++) Backdrops.prefetch('intro' + i);
  }

  function openTower(banner, opts) {
    const fresh = !!(opts && opts.fresh);
    if (fresh) warmIntro();
    const s = Engine.state();
    if (!s && !fresh) return;
    const cleared = fresh ? Meta.towersEver.slice() : (s.flags.towersCleared || []);
    const marks = fresh ? [] : Engine.marks();
    el.towerKicker.textContent = fresh ? '选 塔' : '塔 群';
    el.towerDesc.textContent = fresh
      ? (cleared.length
        ? '四座塔长在一条山脊上。挑一座进去——走通过的塔都还认你。'
        : '雾里立着四座塔。锈塔的门开着：先从它走起，走通一座，下一座的门才开。')
      : '主塔脚下还有三座矮塔。三座都走通，主塔的门才认你。';
    el.towerHint.textContent = fresh
      ? '点一座塔 · 进去之前还要为它立一条誓'
      : '点一座塔进去 · 每座塔从第 1 层重新开始';
    el.towerBanner.hidden = !banner;
    el.towerBanner.innerHTML = banner || '';
    el.towerMarks.hidden = !marks.length;
    // 刚刚拔下来的那枚印记要「到手一下」：塔门结算与棋盘白脉冲同帧，而暗幕 0.88 压在上面，
    // 脉冲的可见度只剩 0.086（等于看不见）⇒ 演出得挂在这一层，不能指望画布那边。
    const freshMark = !!(opts && opts.newMark) && marks.length > 0;
    el.towerMarks.innerHTML = marks.length
      ? `<span>带进下一座塔</span>` + marks.map((m) => `<span>${m.emoji} ${m.name}</span>`).join('')
      : '';
    if (freshMark) el.towerMarks.lastElementChild.classList.add('new');
    // 赏金已领明细行（2026-12-11）：「锈塔 · 利刃之誓 +6 ✦」一条一条列。
    // 挂在塔群面板上，玩家能一眼看到「哪座塔的哪条誓还有钱没拿」——
    // 这行是「回矮塔立重誓」正解的记账页：领过的组合列出来，没领的塔在卡片状态里自然可见。
    // 全空（一局没领过）时整块隐藏，不给空清单占位。
    const bountyRows = Meta.towerVowBountyList();
    el.towerBounty.hidden = !bountyRows.length;
    el.towerBounty.innerHTML = bountyRows.length
      ? `<span class="tb-head">赏金已领 ${bountyRows.reduce((s, r) => s + D.vowBountyOf(r.tower, r.vow), 0)} ✦</span>`
        + bountyRows.map((r) => {
          const t = D.towers.find((x) => x.id === r.tower);
          const v = D.vows[r.vow] || D.vows.none;
          return `<span class="tb-row">${t ? t.mark.emoji + ' ' + t.name : r.tower} · ${v.name} +${D.vowBountyOf(r.tower, r.vow)} ✦</span>`;
        }).join('')
      : '';
    el.towerList.innerHTML = D.towers.map((t) => {
      const done = cleared.indexOf(t.id) >= 0;
      const can = fresh ? towerOpenEver(t, cleared) : Engine.canEnterTower(t.id).ok;
      const st = done ? 'done' : can ? 'now' : 'locked';
      // 状态词只说「这座塔走没走通」：原来的「拔过齿」在形容锁，不像在形容一座塔，
      // 摆在选塔卡上读起来像在挑一颗牙（2026-12-01 用户「不要选齿这种说法了」）。
      const state = done
        ? '已通关'
        : can ? (t.main ? '进主塔' : (fresh ? '从这里起' : '可进')) : towerLockTag(t);
      const boss = D.monsters[t.boss];
      return `<button class="tw-card ${st}${t.main ? ' main' : ''}" data-id="${t.id}" data-st="${st}" style="--tw:${t.color};--tw-wash:${t.accent}">
        <span class="tw-ico">${t.main ? '🗼' : (t.mark ? t.mark.emoji : '🔒')}</span>
        <span class="tw-body"><b>${t.name}</b><i>${t.kicker} · ${t.theme}</i><em>${t.floors.length} 层${boss ? ' · 守门 ' + boss.name + (boss.epithet ? ' · ' + boss.epithet : '') : ''}</em></span>
        <span class="tw-state">${state}</span>
      </button>`;
    }).join('');
    el.towerList.querySelectorAll('.tw-card').forEach((b) => {
      b.addEventListener('click', () => {
        const t = D.towers.find((x) => x.id === b.dataset.id);
        if (b.dataset.st === 'locked') {
          const msg = t ? towerLockMsg(t) : '这座塔还没开';
          Sound.play('lock');
          denyCard(b);
          warn(msg);
          log(msg, 'warn');
          return;
        }
        // 新局选塔：塔群先让位，接着为这座塔立誓；真正踏进去要等誓约选定。
        if (fresh) {
          el.towerOverlay.classList.remove('show');
          Sound.play('choose');
          openVow(t.id);
          return;
        }
        const r = Engine.enterTower(b.dataset.id);
        if (!r.ok) { warn(r.msg); return; }
        el.towerOverlay.classList.remove('show');
        Sound.play('door');
        enterFloor(true);
        refreshHud();
        armOpeningTips();
      });
    });
    // 塔群一推开就等于接管整屏：开始页若还挂在它下面，0.88 的暗幕挡不住——
    // 那颗金色「开始游戏」与 TOWERMATES 标题会从卡片缝隙里透出来，读成卡面上的污渍
    // （2026-11-28 焦点B 实拍：钟塔/无名塔两条卡缝里各有一道金光）。选塔没有返回路径，藏掉不丢东西。
    el.startOverlay.classList.remove('show');
    el.towerOverlay.classList.add('show');
  }

  // 立誓页挂在「哪座塔」上：塔群选完塔才进来，页顶先交代这座塔的名字与守门人。
  // 塔的来路分三种：显式传入（塔群点的）> 当前局所在塔 > 第一座塔。
  // 单独一层是为了让 openVow 只留「填面板」三件事——别让取塔逻辑把文案挤到看不见的地方。
  let pendingTower = null;
  function resolvePendingTower(towerId) {
    const t = (typeof towerId === 'string' && D.towers.find((x) => x.id === towerId)) || null;
    if (t) return t;
    const st = Engine.state();
    return (st && D.towerOf(st.floor)) || D.towers[0];
  }
  function openVow(towerId) {
    vowFocus = -1;
    const t = resolvePendingTower(towerId);
    pendingTower = t.id;
    Funnel.push('vow_open', { first: isFirstRun() ? 1 : 0, tower: t.id });
    const kicker = document.querySelector('#vowOverlay .vow-kicker');
    const hint = document.querySelector('#vowOverlay .vow-hint');
    if (kicker) kicker.textContent = '入 塔 立 誓';
    // 说明句（门楣刻字）只在 index.html 写一份：这里曾经也写一份，两处各写一遍时
    // 「页面显示哪句、打开面板覆盖成哪句」是两条路径，改一处就会出现开屏与实际不同字。
    // 2026-12-03 减负：提示只留「怎么开始 / 灰的是什么」。
    // 灰卡只在首局出现（五张全是展柜），所以只有首局需要这半句；第二局起灰的只剩「买不起」，
    // 那几张用灰色价目自己说，提示行不必再教一遍。键盘 ← → 交给第一次按键本身。
    if (hint) hint.textContent = isFirstRun() ? '点一张开始 · 灰色的要等这局走完' : '点一张开始';
    // 塔徽行：进的是哪座塔、几层——名字先摆在最上面，誓言才像是为它立的。
    // 2026-12-03 减负：守门人名（锈门/灰门/钟门）撤掉——首局玩家一个都不认得，
    // 而这是这一屏里最贵的一行小字。塔序与副名仍由 kicker 一次说完（第一座 · 铁锈 · 5 层）。
    if (el.vowTower) {
      el.vowTower.hidden = false;
      el.vowTower.style.setProperty('--tw', t.color);
      el.vowTower.style.setProperty('--tw-wash', t.accent);
      el.vowTower.innerHTML = `<span class="vt-ico">${t.main ? '🗼' : (t.mark ? t.mark.emoji : '🗼')}</span>
        <span><b>${t.name}</b><i>${t.kicker} · ${t.floors.length} 层</i></span>`;
    }
    renderVowPanel();
    el.vowOverlay.classList.add('show');
  }

  // 誓约回执：选完不是「悄悄开始」，先在画面顶端亮一条——名字、徽记、这一局改了什么。
  // 它压在顶栏下方，3.4 秒后自己淡出；不挡操作，也不进下一局的存档。
  let vowFlashTimer = null;
  function flashVow(id) {
    const box = $('vowFlash');
    if (!box) return;
    const v = D.vows[id] || D.vows.none;
    box.innerHTML = `${VowIcons.icon(id, 26, v.accent)}<span class="vf-body"><b>誓约已立 · ${v.name}</b><i>${v.desc}</i></span>`;
    const acc = v.accent || '#e8c46a';
    box.style.setProperty('--vy', acc);
    box.style.setProperty('--vy-soft', acc + '66');
    box.classList.add('show');
    clearTimeout(vowFlashTimer);
    vowFlashTimer = setTimeout(() => box.classList.remove('show'), 3400);
  }

  // 「刚买下」到「可以立誓」之间要留一拍：买下那一下会原地重画卡片（renderVowPanel 换掉整块
  // innerHTML），于是连击的第二下点中的是**新**节点——它已经解锁，chooseVow 直接 startGame。
  // 一次双击就花掉 ✦ 并立刻开局，正是「点一下买下、再点一下立誓」想防的那种误触。
  // 400ms 只盖住同一手势的第二下；读完那句提示行再抬手（人手 ≥400ms）不受影响。
  const VOW_BUY_HOLD = 400;
  let vowBoughtAt = 0;
  function chooseVow(id) {
    const v = D.vows[id];
    if (!v) return;
    // 只有「用 ✦ 解锁的助力」有锁；开局三路（无誓 / 利刃 / 重压）永远可走。
    // 点一下买下、再点一下立誓：多这一步，避免误触把币花掉还立刻开局。
    if (v.ember && !Meta.has(id)) {
      // 首局余烬必为 0：这里兜住键盘 Enter 与任何未来入口，话术指出去处而不是报差额
      if (isFirstRun()) { warn(`「${v.name}」要打完这一局才有 ✦——先走这一趟`, 2600); return; }
      const r = Meta.buy(id, v.ember);
      if (r === 'poor') { warn(`余烬不够：还差 ${v.ember - Meta.ember} ✦`); return; }
      if (r === 'ok') {
        Sound.play('relic');
        vibrate([10, 24, 10]);
        warn(`**塔记住了你**：解锁「**${v.name}**」——再点一下就能立它`, 5200, 'info');
        vowFocus = -1;   // 卡片重画了：旧的键盘高亮不再指向任何一格
        vowBoughtAt = Date.now();
        renderVowPanel();
      }
      return;
    }
    // 连击的第二下落在刚买下的那张卡上：这一下是「同一次手势」，不是「再点一下立誓」。
    // 只吞掉这一下——既不重复扣币（币已经扣过了），也不开局。
    if (Date.now() - vowBoughtAt < VOW_BUY_HOLD) return;
    el.vowOverlay.classList.remove('show');
    Sound.play('choose');
    vibrate([8, 14, 8]);
    flashVow(id);
    // 进哪座塔：塔群选好的那座（pendingTower 在 openVow 里一定落定）。
    // carry 让「直接从灰塔/钟塔/主塔起局」的玩家带上前面那几枚齿印——跳过的小塔
    // 在叙事上就是「上次拔过」，成长曲线跟文档里的 16/14/1350、22/20/1700 对齐。
    // 重选塔进来：钥匙随身带（上一局剩下的那几把），不是每座塔重发一把。
    const prevKeys = (Engine.state() || {}).keys;
    startGame(id, pendingTower ? {
      tower: pendingTower, carry: true,
      keepKeys: prevKeys ? { y: prevKeys.y, r: prevKeys.r } : undefined,
    } : undefined);
  }

  // ---------- 启动 ----------
  function startGame(vow, opts) {
    Engine.newGame(vow, opts);
    stopWalk();
    document.body.classList.remove('at-start');
    // 距上一局结束多久：从漏斗里最后一条 run_end 反推（没有就是 -1，表示首局）
    const lastEnd = Funnel.all().reverse().find((x) => x.ev === 'run_end');
    Funnel.push('run_start', {
      n: (Meta.memory.runs || 0) + 1,
      vow: vow || 'none',
      gap: lastEnd ? Math.max(0, Math.round((Date.now() - lastEnd.at) / 1000)) : -1,
      sinceLoad: Math.max(0, Math.round((Date.now() - LOAD_AT) / 1000)),
      daily: (opts && opts.daily) || null,
    });
    endShown = false;
    deathShown = false; // 新一局要能重新弹死亡结算：上一局置的 true 必须清掉
    // 收藏去重签名也要清：新局如果恰好又拿到上一局那批遗物，签名相同会让「图鉴新收录」漏记
    collectSig = null;
    el.endOverlay.classList.remove('death-mode', 'show');
    el.log.innerHTML = '';
    el.startOverlay.classList.remove('show');
    el.shopOverlay.classList.remove('show');
    el.endOverlay.classList.remove('show');
    el.choiceOverlay.classList.remove('show');
    refreshHud();
    const vs = D.vows[Engine.vow()] || D.vows.none;
    // 序章只在第一次进塔时播：第 N 次重开还被迫读同一段，是纯粹的空等（焦点 B 无聊点）。
    // 想回看走设置里的「重看序章」，不占开局时间。
    const seenIntro = (Meta.memory.runs || 0) > 0;
    const begin = () => {
      // 2026-11-28 二改（用户定稿）：塔在立誓之前就选定了——立完誓直接踏进那座塔，
      // 不再回到塔群多按一次。只有没带塔的入口（今日一塔）还走塔群面板。
      const tw = (opts && opts.tower && D.towers.find((x) => x.id === opts.tower)) || null;
      if (tw) {
        document.body.classList.remove('at-start');
        enterFloor(true);
        refreshHud();
        armOpeningTips();
      } else {
        // 每日一塔：约已经按日期钉死，不必再立誓——塔群面板顶部把这句说明白。
        // 2026-12-02 10:55（加练社交）：这一屏就是玩家「挑哪座塔」的那一刻，而准入规则只在榜脚注里写过
        // （`NOTE_DAILY`）——玩家得先打完一局、打开榜，才第一次读到「矮塔那局不进榜」。
        // 选塔这一屏不说，等于让他在不知情的状态下选：选矮塔不是「排后面」，是「这局白打」。
        openTower((opts && opts.daily)
          ? `<b>今日一塔 · ${Daily.label(opts.daily)}</b><br>今天进来的人守的都是同一条约：${vs.name}（塔各选各的，路上遇到的是同一套）。<br><b>榜只收走完无名塔的那一局</b>——三座矮塔走通只留印记，不进榜。`
          : null);
      }
      if (Engine.vow() !== 'none') log(`你立下了${vs.name}：${vs.desc}`, 'gold');
      log(tw ? `你踏入了${tw.name}。` : '你踏入了魔塔。塔顶传来极轻的、像铃声一样的声音。', 'gold');
      if (seenIntro) log('序章在读过了——设置里可以重看。');
    };
    if (seenIntro) begin();
    else { warmIntro(); playStory('intro', begin); }
  }

  // ---------- 今日一塔 ----------
  // 同一天走进来的人拿到的是同一套：拾取换位、路遇串、锁环与祭坛候选、Boss 台词全部由日期种子
  // 决定；「今日之约」再按日期钉一条固定誓约（同一天所有人同一条，所以比得出来；跨天换，所以
  // 每天的开局不一样）。地图那层只改「看到什么」，一个数值都不动。
  // 2026-11-26 起誓约要靠 ✦ 买：今天轮到的那条还没买下时，本局回落到「不立誓」并在入口说明。
  // 「要不要买」的判据是 vows[id].ember 有没有价目，不是 `Meta.has`——开局三条主路是**免费**的，
  // 从不写进 unlocked，用 unlocked 判会把这三天全判成「还没解锁」、天天回落不立誓（白改池子）。
  function dailyTie() {
    const key = Daily.keyOf(Date.now());
    const want = Daily.vowOf(key);
    const v = D.vows[want];
    const paid = !!(v && v.ember);
    const owned = !paid || Meta.has(want);
    return { key, id: owned ? want : 'none', want, locked: !owned };
  }
  function dailyVowDef() {
    const v = D.vows[dailyTie().id];
    return v || D.vows.none;
  }
  function startDaily() {
    const t = dailyTie();
    const v = D.vows[t.id] || D.vows.none;
    startGame(t.id, { seed: Daily.seedOf(t.key), daily: t.key });
    const tie = t.locked
      ? `今日轮到「${D.vows[t.want].name}」，你还没解锁——今天不立誓`
      : (t.id === 'none' ? '今日不立誓' : `今日之约：${v.name} · ${v.desc}`);
    warn(`今日一塔 · ${Daily.label(t.key)}：${tie}。今天进来的人，遇到的都是同一套、守的同一条。零点换下一套。`, 6800, 'info');
  }
  function enterDaily() {
    if (Engine.hasSave()) {
      const v = dailyVowDef();
      const tie = v.name === '不立誓' ? '今天不立誓' : `今天的约是「${v.name}」——${v.desc}`;
      // 手里这档若**就是今天这局今日一塔**，这一屏必须点名（2026-12-02 09:3x 加练社交）：
      // 旧文案一律说「当前这局的进度会被放下」，读起来像在劝人放下随便哪一局。而玩家点「今日一塔」
      // 本来十有八九就是「接着打今天那局」——他没在别处看到「今天这局走到哪了」，只能在这儿被告知
      // 「会放下」，然后靠猜：是放下这局，还是放下上一局？层号与「取消＝接着打」都写出来才算说清。
      const d = (typeof Engine.savedDaily === 'function') ? Engine.savedDaily() : null;
      const same = !!(d && d.key === Daily.keyOf(Date.now()) && d.floor >= 0);
      const head = same
        // 层号走人话刻度（`floorLabel` 接的是进度号，存档里给的是 0 基下标 ⇒ 先过 `progressNo`）：
        // 「钟塔 第 8 层」比「第 21 层」有用，后者玩家在 HUD 上从来没见过。
        ? `今天这局今日一塔走到${D.floorLabel(D.progressNo(d.floor))}了。点「放下重来」会丢掉它；想接着打，点「取消」，回首页点「继续游戏」。`
        : '当前这局的进度会被放下（成就、余烬与誓约解锁都保留）。';
      // 「这局还没走完」时不必再报一遍价目与「会放下」——玩家已经在塔里，他要的只是「怎么接着打」。
      // 反面也一样：普通局才需要那句话交代「零点换什么、塔归谁挑」。
      const tail = same
        ? `今天的约不会换：${v.name === '不立誓' ? '今天不立誓' : `「${v.name}」`}。`
        : `${tie}。零点换的是这一套（路遇、拾取、誓约），塔你自己挑。`;
      askConfirm({
        emoji: '🗓',
        title: same ? '今天这局还没走完' : '开始今日一塔？',
        // 旧的第三句是「每天零点换一座塔、也换一条约」——假话（`startDaily` 不传 tower，塔由玩家在塔群自选），
        // 且是全作唯一还在这么说的地方（13:4x 只改了榜空态那一句，闸门也只钉那一句）。
        text: `${head}<br>${tail}`,
        ok: same ? '放下重来' : '开始今日一塔',
        cb: startDaily,
      });
      return;
    }
    startDaily();
  }

  function continueGame(force) {
    // 另一页刚存过档（一分钟内）：先问一句再接手。直接进来会把那边顶掉——
    // 玩家的本意往往是「在另一个标签页看一下」，不是「把那边正在走的路换掉」。
    // 注意别写成 `if (!arg)`：这个函数也直接当 click 回调用，事件对象是真值。
    if (force !== true) {
      const other = Engine.foreignOwnerFresh(60000);
      if (other) { openTabPanel('takeover', other, () => continueGame(true)); return; }
    }
    const s = Engine.load();
    if (!s) {
      // 走到这里只可能是「有档但校验不过」：Engine.load 已把它隔离（主键清掉、原档另存）
      if (Engine.brokenSave()) {
        warn('上一局的存档读不出来（可能没写完或被改过），已在本机另存一份。成就、余烬与榜单都还在，只能从新的一局开始。', 7000);
      } else if (Engine.oldWorldSave()) {
        // 旧数值世界那一档：档是好的，是这一版接不上（血以千计 vs 现在的 10 点血）。
        warn('上一局是旧数值版本存的（那时候的血是以千计的），这一版接不下去——已在本机另存一份。成就、余烬与榜单都还在，从新的一局开始吧。', 8000);
      }
      openTower(null, { fresh: true });
      return;
    }
    // 明确接手：这一档从这一句起由本页写，另一页（如果还开着）会停写并被提示
    Engine.claim();
    // 地图重画后救回来的老档：进度在，但脚下这张图换了（本层怪与物复原）⇒ 必须当场说清，
    // 否则玩家看见杀过的怪又活了，会当成死档或「进度被清了一部分」。
    if (Engine.mapReset()) {
      warn(`这一版重画了楼层：你被放回第 ${D.floorNo(s.floor)} 层入口，这一层的怪与物都复原了。`, 9000);
    }
    // 昨天的今日一塔接着玩＝普通局：清掉日签，免得结算与榜单还挂着「今日一塔」的标签
    if (s.flags && s.flags.daily && !Daily.isToday(s.flags.daily)) {
      s.flags.daily = null;
      s.flags.rngSeed = null;
      s.flags.rngN = null;
      Engine.save();
    }
    document.body.classList.remove('at-start');
    el.startOverlay.classList.remove('show');
    endShown = false;
    el.log.innerHTML = '';
    log(`继续冒险 · 第 ${D.floorNo(s.floor)} 层`, 'gold');
    Renderer.setAmbient(s.floor);
    Renderer.fade(400);
    refreshHud();
    if (s.won) showEnd();
    // 死在折戟页就切走 / 被重载的局（2026-12-04 自检）：这一档是 `over:true, hp:0`。
    // 静默继续就是一条「怪都打不动」的死局——`fight()` 对 over 直接 idle（点了没反应），
    // 而折戟页只能从战后回调里弹出来 ⇒ 玩家既死不了也活不了，只能靠首页「放下重来」丢进度。
    // 所以读档时把那一页补回来（`showDeath` 里的 `settled` 保证余烬不会发第二次）。
    else if (s.over && s.hp <= 0) {
      deathShown = false;
      showDeath({ name: s.flags.worstName || '塔' }, Math.round(s.flags.worstHit || 0));
    } else resumePendingRing();
    if (floorBossAlive(s)) Sound.startMusic();
  }

  // 调试页：?funnel=1 把本机漏斗渲染成一页（不上正式入口，只给排查/看数据用）
  // 支持筛选：全部 / 关键（开局+结算）/ 退出；时间可正序倒序切换。
  function showFunnelView() {
    const rows = Funnel.all();
    const starts = rows.filter((x) => x.ev === 'run_start');
    const ends = rows.filter((x) => x.ev === 'run_end');
    const hides = rows.filter((x) => x.ev === 'page_hide');
    const second = starts.find((x) => x.n === 2);
    const gap = second && second.gap >= 0 ? `${second.gap} 秒` : '—';
    const loadToStart = starts.length && starts[0].sinceLoad >= 0 ? `${starts[0].sinceLoad} 秒` : '—';
    const box = document.createElement('div');
    box.id = 'funnelView';
    box.className = 'funnel-view';
    const fmt = (t) => {
      const d = new Date(t);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    };
    // 按局汇总：run_start 到下一条 run_end 之间的事件归成一局，能一眼看出每局的深度/耗时
    const runs = [];
    let cur = null;
    rows.forEach((x) => {
      if (x.ev === 'run_start') { cur = { n: x.n, vow: x.vow, at: x.at, sinceLoad: x.sinceLoad, ends: [], gaps: 0, ff: null }; runs.push(cur); }
      else if (x.ev === 'first_fight' && cur) { cur.ff = x.sinceLoad; }
      else if (x.ev === 'run_end' && cur) { cur.ends.push(x); cur = null; }
    });
    const runCards = runs.slice(-6).reverse().map((r) => {
      const last = r.ends[r.ends.length - 1];
      if (!last) return `<div class="fv-run"><b>第 ${r.n} 局</b><span>进行中…</span></div>`;
      const tag = last.won ? '🏆' : '💀';
      return `<div class="fv-run"><b>${tag} 第 ${r.n} 局</b><span>${last.won ? '通关' : '倒在第 ' + last.floor + ' 层'} · ${r.vow === 'none' ? '不立誓' : (r.vow || '')} · 用时 ${last.time}s · 承伤 ${last.dmg} · 塔印 ${last.seal}${r.sinceLoad >= 0 ? ' · 开局@' + r.sinceLoad + 's' : ''}${r.ff != null ? ' · 首战@' + r.ff + 's' : ''}</span></div>`;
    }).join('');
    // 逐层到达：把 floor_reach 叠成漏斗表——第 N 层有多少局到过（分母＝开局数，进行中的局也算）。
    // run_end 只回答「最后倒在哪一层」，看不出中间在哪一层开始掉队；这张表补的是形状。
    const reaches = rows.filter((x) => x.ev === 'floor_reach');
    const perFloor = {};
    reaches.forEach((x) => { perFloor[x.f] = (perFloor[x.f] || 0) + 1; });
    // 只列「真有人到过」的楼层：没到过的层留一行 0 局只是噪音，最深到过哪一层看最后一行就是
    const topFloor = Math.max(1, ...Object.keys(perFloor).map(Number));
    // 分母取「到过第 1 层的局数」与开局数的较大者：demo/继续游戏进来的局没有 run_start 记录，
    // 只用 starts.length 会算出 >100% 的条长（实测 200%），漏斗就不成漏斗了。
    const base = Math.max(starts.length, perFloor[1] || 0, 1);
    const depthRows = [];
    for (let f = 1; f <= topFloor; f++) {
      const n = perFloor[f] || 0;
      const prev = perFloor[f - 1] || 0;
      const keep = f === 1 ? '' : (prev ? `相较上一层 ${Math.round((n / prev) * 100)}%` : '上一层的局没留下记录');
      const w = Math.min(100, Math.round((n / base) * 100));
      depthRows.push(`<div class="fv-frow" data-f="${f}"><b>第 ${f} 层</b>`
        + `<span class="fv-track"><i style="width:${w}%"></i></span>`
        + `<em>${n} 局${keep ? ' · ' + keep : ''}</em></div>`);
    }
    // 打法使用：只从结算局里累计（run_end 带的 dec 是整局汇总，逐场事件不进缓冲，免得撑爆 200 条上限）
    const decCnt = { b: 0, g: 0, t: 0, n: 0, f: 0 };
    rows.forEach((x) => {
      if (x.ev !== 'run_end' || !x.dec) return;
      String(x.dec).replace(/([bgtnf])(\d+)/g, (all, k, v) => { decCnt[k] += Number(v); return all; });
    });
    const picked = decCnt.b + decCnt.g + decCnt.t + decCnt.n;
    const decLine = (picked || decCnt.f)
      ? `格挡 <b>${decCnt.b}</b> · 架盾 <b>${decCnt.g}</b> · 缠斗 <b>${decCnt.t}</b> · 直接打 <b>${decCnt.n}</b>${decCnt.f ? ` · 只有格挡才能活时的自动挡 <b>${decCnt.f}</b>` : ''}`
      : '还没有打完的局，攒一局就能看。';
    // 内容点：路遇 / 祭坛真被选了几次（2026-12-13 工程健康轮·可观测性）。
    // 新事件、新遗物上线后，唯一能回答「有人遇到吗、选了哪边」的就是这一节；
    // 分母取全池（D.events / D.altarPool），不是「出现过的 id」——那会永远 100%。
    const evPicks = rows.filter((x) => x.ev === 'ev_pick');
    const altPicks = rows.filter((x) => x.ev === 'altar_pick');
    const tallyBy = (arr) => {
      const o = Object.create(null);
      arr.forEach((x) => { o[x.id] = (o[x.id] || 0) + 1; });
      return o;
    };
    const evTally = tallyBy(evPicks);
    const altTally = tallyBy(altPicks);
    const optTally = Object.create(null);
    evPicks.forEach((x) => { const k = x.id + '|' + x.i; optTally[k] = (optTally[k] || 0) + 1; });
    const evPickRows = Object.keys(evTally).sort((a, b) => evTally[b] - evTally[a]).slice(0, 6).map((id) => {
      const e = D.events.find((x) => x.id === id);
      const l = optTally[id + '|0'] || 0;
      const r = optTally[id + '|1'] || 0;
      return `<div class="fv-run"><b>${e ? e.name : id}</b><span>${evTally[id]} 次 · 左 ${l} / 右 ${r}</span></div>`;
    }).join('');
    const altPickRows = Object.keys(altTally).sort((a, b) => altTally[b] - altTally[a]).slice(0, 6).map((id) => {
      const r = D.relics[id];
      return `<div class="fv-run"><b>${r ? r.name : id}</b><span>${altTally[id]} 次</span></div>`;
    }).join('');
    const contentLine = `路遇 <b>${Object.keys(evTally).length}/${D.events.length}</b> 种 · 祭坛 <b>${Object.keys(altTally).length}/${D.altarPool.length}</b> 件`;
    // 「关键」＝漏斗主干（开局 / 首战 / 结算）。计数与实际筛出来的行必须同一份口径：
    // 之前徽标按 starts+ends 数、列表却把 first_fight 也算进去，一有首战就对不上（实测 8/7）。
    // 页面异常：这三类（脚本 / 未处理拒绝 / 资源）此前一条都不留，玩家侧等于哑巴。
    // 只报计数与最近几条 message，不报堆栈——接 SDK 后这一节直接转发就够定位「哪个环节开始崩」。
    const errs = rows.filter((x) => x.ev === 'err');
    const errCnt = { error: 0, reject: 0, render: 0, res: 0 };
    errs.forEach((x) => { if (errCnt[x.kind] != null) errCnt[x.kind]++; });
    const errLine = errs.length
      ? `脚本 <b>${errCnt.error}</b> · 未处理拒绝 <b>${errCnt.reject}</b> · 渲染帧 <b>${errCnt.render}</b> · 资源 <b>${errCnt.res}</b>`
      : '本机这一阵没有未捕获异常。';
    const KEY_EV = ['run_start', 'first_fight', 'run_end'];
    // 同一局开两页：这两种都算「这一档被两边抢过」，接 SDK 后能看出有多少人开着一个标签页挂着
    const tabRows = rows.filter((x) => x.ev === 'tab_split');
    const tabLine = tabRows.length
      ? ` · 双页冲突 <b>${tabRows.length}</b>（被顶掉 ${tabRows.filter((x) => x.mode === 'conflict').length} / 接手前问过 ${tabRows.filter((x) => x.mode === 'takeover').length}）`
      : '';
    const keyRows = rows.filter((x) => KEY_EV.indexOf(x.ev) >= 0);
    box.innerHTML = `<h2>本机漏斗 · ${rows.length} 条</h2>`
      + `<p class="fv-sum">加载→开局：<b>${loadToStart}</b> · 首局→二局：<b>${gap}</b> · 开局 ${starts.length} / 结算 ${ends.length} / 退出 ${hides.length}${tabLine}</p>`
      + `<h3>逐层到达 <small>分母＝到过第 1 层的 ${base} 局（含 demo/继续游戏）</small></h3>`
      + `<div class="fv-depth">${depthRows.length ? depthRows.join('') : '<p class="fv-empty">还没有进过塔。</p>'}</div>`
      + `<h3>打法使用 <small>按结算局累计</small></h3>`
      + `<p class="fv-sum">${decLine}</p>`
      + `<h3>内容点 <small>路遇 / 祭坛真被选了几次（分母＝全池）</small></h3>`
      + `<p class="fv-sum">${contentLine}${(evPicks.length + altPicks.length) ? '' : ' · 还没有人在这一台上做过选择'}</p>`
      + `<div class="fv-runs">${(evPickRows + altPickRows) || '<p class="fv-empty">还没有路遇或祭坛的选择记录。</p>'}</div>`
      + `<h3>页面异常 <small>接 SDK 后这一节直接转发</small></h3>`
      + `<p class="fv-sum">${errLine}</p>`
      + `<div class="fv-runs">${runCards || '<p class="fv-empty">还没有完整的一局。</p>'}</div>`
      + `<div class="fv-tools">`
      + `<button class="fv-chip on" data-f="all">全部 ${rows.length}</button>`
      + `<button class="fv-chip" data-f="key">关键 ${keyRows.length}</button>`
      + `<button class="fv-chip" data-f="hide">退出 ${hides.length}</button>`
      + `<button class="fv-chip fv-order" id="fvOrder">倒序 ↓</button>`
      + `</div>`
      + `<div class="fv-list" id="fvList"></div>`
      + `<p class="fv-note"><button class="fv-copy" id="fvCopy">复制 JSON</button> · 清空：控制台执行 __tm.funnelClear() · 关闭：刷新页面</p>`;
    let filter = 'all', desc = true;
    const paint = () => {
      const list = box.querySelector('#fvList');
      const pick = filter === 'key' ? keyRows
        : filter === 'hide' ? hides : rows;
      const view = desc ? pick.slice().reverse() : pick;
      list.innerHTML = view.length ? view.map((x) => {
        const extra = Object.keys(x).filter((k) => k !== 'at' && k !== 'ev').map((k) => `${k}=${x[k]}`).join(' ');
        return `<div class="fv-row" data-ev="${x.ev}"><time>${fmt(x.at)}</time><b>${x.ev}</b><span>${extra}</span></div>`;
      }).join('') : '<p class="fv-empty">这一类还没有记录。</p>';
    };
    box.addEventListener('click', (e) => {
      const chip = e.target.closest('.fv-chip');
      if (!chip) return;
      if (chip.id === 'fvOrder') {
        desc = !desc;
        chip.textContent = desc ? '倒序 ↓' : '正序 ↑';
      } else {
        filter = chip.dataset.f;
        box.querySelectorAll('.fv-chip[data-f]').forEach((c) => c.classList.toggle('on', c === chip));
      }
      paint();
    });
    box.querySelector('#fvOrder').textContent = '倒序 ↓';
    paint();
    const copyBtn = box.querySelector('#fvCopy');
    copyBtn.addEventListener('click', () => {
      // 与挑战码/链接同一条出口（此前这里自己写了一份带超时的兜底，是「第二份实现」）
      const relabel = (t) => { copyBtn.textContent = t; setTimeout(() => { copyBtn.textContent = '复制 JSON'; }, 1600); };
      writeClipboard(JSON.stringify(rows), () => relabel('已复制 ✓'), () => relabel('复制失败'));
    });
    document.body.appendChild(box);
  }

  // 剪贴板唯一实现（2026-11-27 加练 社交）：
  // 病根——挑战码/挑战链接/结算分享走 `copyText`，导出 JSON 自己另写了一份带 350ms 超时的兜底。
  // 两份实现，只有后者防住了「writeText 既不 resolve 也不 reject」：iOS WKWebView 在非用户手势、
  // 或权限被拒又没弹窗时会一直挂着 promise，于是按钮文案永远不变、日志与提示条都不动
  // ——手机上这就是「点了没反应」，而这是把成绩发出去的唯一入口。现在只有一份：
  //   异步写 → 350ms 超时 / 拒绝 → textarea+execCommand → 都不行才交回调用方（选中文本 / 说失败）
  const CLIP_TIMEOUT = 350;
  function writeClipboard(text, ok, fail) {
    let settled = false;
    const done = (fn) => { if (!settled) { settled = true; fn(); } };
    const tryFallback = (onOk) => { if (fallbackCopy(text)) onOk(); else if (fail) fail(); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        navigator.clipboard.writeText(text).then(() => done(ok), () => done(() => tryFallback(ok)));
        setTimeout(() => done(() => tryFallback(ok)), CLIP_TIMEOUT);
      } catch (e) { tryFallback(ok); }
    } else tryFallback(ok);
  }

  // file:// 与部分 WebView 没有异步剪贴板：textarea + execCommand 兜底。
  // 返回 true/false 由调用方决定失败怎么说——挑战码是「选中文本自己复制」，导出是「复制失败」；
  // 这一层不自己 warn，否则同一次失败会出两条提示。
  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  // 收下别人的挑战（链接 / 微信转发 / 手贴码都走这一条）。
  // 2026-12-12 从 boot() 里抽出来：微信小游戏没有地址栏，码从**转发消息的 query** 进来
  // （main-entry 的 wx.onShow），那条路要的是同一份落地逻辑——复制一份「收下挑战」，
  // 迟早只有一份被修。返回值只给调用方判「收下了没有」，文案仍在这里，一处源。
  function landRival(raw) {
    const code = String(raw == null ? '' : raw).trim();
    if (!code) return false;
    const rrec = decodeChallenge(code);
    if (!rrec) { warn('这个挑战链接读不出来，让朋友重新复制一次'); return false; }
    if (isMyRun(rrec)) { warn('这是你自己那一局的链接'); return false; }
    const kept = saveRival(code, rrec);
    // 存不进去 / 名录满了把别人挤掉，都要在收下的那句话说清——那句提示是玩家唯一的信息来源
    if (!kept.ok) { warn('这个挑战收下了，但存不进本地（浏览器存储被禁用）'); return true; }
    // 同一个句子（rivalHint）落进榜面板那行：会换行，判定句与「名录满」全句都读得完整。
    // 顶部提示条只有 ~262px 预算（320 屏 92vw−32px）：只说「层 + 用时」，
    // 挤掉名录里那条时优先说挤人（一句 241px 装得下）。
    // 旧实现把整句塞进提示条：实测 45 字 = 431px > 430 屏可用 364px，尾半句从来读不到。
    // 判定句不在这一刻生成：只记「收到了哪一局」，句子由 refreshBoardHint 按开榜那一刻的成绩算
    //（首局不弹榜，那行等到玩家第一次开榜才渲染）。
    lastRival = { rec: rrec, dup: !!kept.prev, prev: kept.prev, evicted: kept.evicted, fresh: true };
    // 首局玩家走的是**别人分享链接**的那条漏斗：此刻塔友榜还不存在（第 2 局起才露脸），
    // 这条提示是他唯一的信息来源。旧句一律说「收下了挑战·朋友：第 N 层 · 用时 X」——
    // 一个还不存在的名词（榜）＋ 一组没有比较对象的数字（层/用时），而他正低头读开场三行。
    // 所以首局这一支换成人话：谁给的（朋友的挑战）＋ 什么时候能比（打完这局）。
    // 长度实测 227px／20 字：320 屏的预算只有 260px（92vw − 32 padding − 2 border），
    // 这一条不换行（`#warnPill` 是 nowrap + ellipsis），所以不许再长。
    const firstRunLanding = isFirstRun();
    if (firstRunLanding) {
      // 挤人那一句不能因为「首局」就省掉：首局玩家若在开局前连点了十几条链接，
      // 名录照样满，最早那条照样被挤——只说「收下了」就是假回执。
      warn(kept.evicted
        ? `朋友的挑战：${D.floorLabel(rrec.floor)}（挤掉最早那条）`
        : `朋友的挑战：${D.floorLabel(rrec.floor)} —— 打完这局就能比`, 3600, 'info');
    } else warn(kept.evicted
      ? `收下了${rivalName(rrec)}：${D.floorLabel(rrec.floor)}（挤掉最早那条）`
      : `收下了${rivalName(rrec)}：${D.floorLabel(rrec.floor)} · 用时 ${fmtTime(rrec.time)}`, null, 'info');
    // 塔友榜第 2 局起才露脸（首局摆榜单会挤占开屏预算）——老玩家就顺手把榜打开
    if (!firstRunLanding) openBoard();
    return true;
  }
  // 微信小游戏（main-entry）从转发消息的 query 里收到码时调这一支；浏览器端走 location.search。
  try { window.__tmLandRival = landRival; } catch (e) {}

  // 首杀长帧取证（2026-12-14）：桌面（Chrome+dpr3+CPU×6）复现不出用户手机上的「秒级」停顿，
  // glow / hitFlash / 升级卡 / 快照 / 音频 / dpr 逐个关分支也都不动 ⇒ 不再猜。
  // LoAF（long-animation-frame）由浏览器给出「哪个脚本函数、阻塞多久、样式/布局多少」，
  // 真机才有的那几秒会落到这里。记最近 8 条，设置页 build 行末尾顺带显示，用户截图即回传。
  const slowFrames = [];
  try {
    if (typeof PerformanceObserver === 'function') {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!(e.duration >= 120)) continue;
          if (slowFrames.length >= 8) slowFrames.shift();
          const rec = {
            d: Math.round(e.duration),
            b: Math.round(e.blockingDuration || 0),
            s: Math.round(e.styleAndLayoutStart ? (e.startTime + e.duration - e.styleAndLayoutStart) : 0),
            w: (e.scripts || []).slice(0, 2).map((x) => (x.sourceFunctionName || '?') + '@' +
              String(x.sourceURL || '').split('/').pop().split('?')[0] + ':' + (x.sourceCharPosition | 0)).join(' , '),
          };
          slowFrames.push(rec);
          noteSlowFrame(rec);
        }
      }).observe({ type: 'long-animation-frame' });
    }
  } catch (e) { /* 老 WebView 没有 LoAF：那一行就不显示，不影响玩法 */ }

  function boot() {
    // 九张立绘一次性预载：不预载的话，第一次见到某个人（比如老者/烛）都要等一张 100KB 的 webp
    if (window.Portraits && Portraits.preload) Portraits.preload();
    Renderer.init(el.canvas);
    // 渲染降级上报（2026-12-01）：用户报「棋盘变成一片暗格子」时，现场只有一张截图，
    // 手机控制台看不到任何东西。这里把每次降级（安全帧 / 兜底 / 单格坏）记进漏斗，
    // 同一 kind+stage 10 秒最多一条——它只是账本，不影响一帧画面。
    if (Renderer.setDegradeSink) {
      const seenAt = Object.create(null);
      Renderer.setDegradeSink((info) => {
        const key = info.kind + ':' + (info.stage || '?');
        const now = Date.now();
        if (seenAt[key] && now - seenAt[key] < 10000) return;
        seenAt[key] = now;
        try {
          Funnel.push('render_degrade', {
            kind: info.kind, stage: info.stage || '?',
            f: typeof info.floor === 'number' ? D.progressNo(info.floor) : -1,
            v: (Renderer.__degrade ? Renderer.__degrade() : null),
          });
        } catch (e) {}
      });
    }
    Renderer.layout(el.stage);
    window.addEventListener('resize', () => Renderer.layout(el.stage));
    if (window.ResizeObserver) new ResizeObserver(() => Renderer.layout(el.stage)).observe(el.stage);
    // 小生物受惊：一声轻啾（冷却 3.5s，避免连环惊飞时吵）
    // 钩子是可选能力：渲染器没带上它时静默降级，绝不让 boot 在这里中断
    let lastFlit = 0;
    if (typeof Renderer.onScare === 'function') Renderer.onScare(() => {
      const now = performance.now();
      if (now - lastFlit < 3500) return;
      lastFlit = now;
      Sound.play('flit');
    });
    // 首屏是「开始游戏」一件事：把游戏内 HUD 藏起来，别让 5 个数值和底栏日志
    // 在玩家还没进塔时就露在遮罩后面（开局信息预算第 1 条）
    document.body.classList.add('at-start');
    // 首屏就绪（2026-12-11 反馈审计）：index.html 的 <body> 带着 booting 进来，标题页先画、
    // 监听后挂——这段窗口里按钮「看得见、点不动」。走到这里监听已挂齐，摘掉它，
    // 按钮从 pending 态（呼吸点 + 降透明）恢复成可点。（8s 兜底在 index.html 的内联脚本里。）
    document.body.classList.remove('booting');
    renderRelicRow(null);
    buildFloorDots();
    bindInput();
    // 落盘回执：引擎每次真的写进 localStorage 都会喊一声（Node 侧无 window，静默跳过）
    window.addEventListener('tm:saved', saveDot);
    refreshStartBadges();
    mountAdDemo(); // ?adsdemo=1 才有动作；正常玩家身上是空操作

    refreshStartActions();
    $('btnNew').addEventListener('click', () => openTower(null, { fresh: true }));
    $('btnNewRun').addEventListener('click', () => askConfirm({ cb: doResetRun }));
    $('btnContinue').addEventListener('click', continueGame);
    $('btnDaily').addEventListener('click', enterDaily);

    // 首次手势预热音频（2026-12-13）：每次只建一次，见 Sound.prime 的来由。
    // 三个入口都挂，任一下先到就先建；重复调用在 prime() 里直接返回。
    const primeAudioOnce = () => { try { Sound.prime(); } catch (e) {} };
    ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
      try { document.addEventListener(ev, primeAudioOnce, { once: true, passive: true }); } catch (e) {}
    });

    // 开发用：index.html#demo=楼层,x,y[,种子] 直接进游戏（不播序章）
    // 带第 4 段种子＝可复现布局（截图套件要看「第 2–3 层换位后的样子」，不能每次随机）
    // 只认本地预览（js/devgate.js）：上线域名上这个 hash 不再能把人一步送到任意楼层。
    // 写成「门必须在且判为本地」——门没加载到时宁可当线上（fail-closed），不能默认放行。
    const demo = window.DevGate && DevGate.local()
      ? /demo=(\d+),(\d+),(\d+)(?:,(\d+))?(?:,(\d+))?(?:,(\d+))?(?:,(\d+))?/.exec(location.hash || '')
      : null;
    if (demo) {
      Engine.newGame(null, demo[4] ? { seed: +demo[4] } : undefined);
      document.body.classList.remove('at-start');
      const st = Engine.state();
      st.floor = +demo[1];
      st.x = +demo[2];
      st.y = +demo[3];
      // 2026-12-04：截图/探针需要「这一层该有的强度」，否则小数值世界里
      // 高层的玩家还是锈塔的 1 攻 1 防，战前面板会直接判「打不过」而不出按钮。
      // 只给可选的三段：atk, def, hp（maxHp 跟着 hp 走）。正常玩家不会带这三段。
      if (demo[5]) st.atk = +demo[5];
      if (demo[6]) st.def = +demo[6];
      if (demo[7]) { st.hp = +demo[7]; st.maxHp = Math.max(st.maxHp, st.hp); }
      el.startOverlay.classList.remove('show');
      RefreshFloorDirect();
    }

    // 分享直达：?play=1 自动开局并跳过序章，落地即是可操作的地图
    // 不带此参数时仍走正常流程（开始界面 → 四选一誓约 → 序章）
    const qs = new URLSearchParams(location.search);
    // 本地调试：?at=<进度号> 直接落到那一层（配合右上角 🧪 与截图套件）。
    // 线上域名上无效——和 demo hash 同一道门（DevGate.local）。
    const atQ = window.DevGate && DevGate.local() ? Number(qs.get('at')) : 0;
    if (atQ > 0 && atQ <= D.floors.length && !demo) {
      const target = atQ - 1;
      Engine.newGame(null, { tower: D.towerOf(target).id });
      Engine.devJump(target);
      document.body.classList.remove('at-start');
      document.getElementById('startOverlay').classList.remove('show');
      RefreshFloorDirect();
    }
    quickStart = qs.get('play') === '1';
    if (qs.get('funnel') === '1') showFunnelView();

    // 挑战链接落地：?rival=<码> —— 朋友点开就收下，不必自己找到榜面板再贴 50 多个字符。
    // 收下后立刻把参数冲掉：刷新不该重复收一次，也不该重复弹提示。
    const rivalCode = View.rivalFromSearch(location.search);
    if (!demo && rivalCode) {
      landRival(rivalCode);
      try { history.replaceState(null, '', View.withoutRival(location.href)); } catch (e) {}
    }

    if (!demo && quickStart) {
      startGame('none');
      skipDialog();
    }

    function RefreshFloorDirect() {
      const s = Engine.state();
      Renderer.setAmbient(s.floor);
      Engine.beginFloor();
      refreshHud();
      log(`第 ${D.floorNo(s.floor)} 层 · ${D.floors[s.floor].name}`, 'gold');
    }

    window.addEventListener('beforeunload', () => Engine.save());

    // 渲染帧兜底：**整帧**（读状态 / 布局自愈 / 判脏 / 绘制）都在保护圈里，且下一帧无条件排队。
    // 2026-11-15 之前只有 Renderer.draw 在 try 里：ensureLayout / covered / needsDraw 任一抛错，
    // 末尾的 requestAnimationFrame 就轮不到执行 —— 画面从此冻结，玩家只能刷新。
    // 连续报错时压噪（同一异常每秒最多记一次），但每帧都要续命（续命在 finally）。
    let lastRenderErrAt = 0;
    let layoutTick = 0;
    let frameAt = performance.now();
    let dayTick = 0;
    window.__tmRenderErrors = [];
    // 画布字模暖机只排一次（2026-12-13，见 Renderer.warmText 的来由）：
    // 首杀的卡顿里有一半是「第一次画 emoji 现建字模」，把它挪到开局读卡的空档里。
    let warmTextScheduled = false;
    // 首杀「只发生一次」的几笔一次性初始化，先在开局空档里做掉（2026-12-14）：
    // ①emoji 第一次进 canvas 要在 Skia 里建彩色字形缓存；②首次 JPEG 编码要拉起编码器；
    // ③战斗背景快照的 GPU 回读路径。它们都不影响画面，只是把冷启动的钱提前付。
    function warmFirstKill() {
      if (window.__tmWarmKill) return;
      window.__tmWarmKill = true;
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const g = c.getContext('2d');
        if (!g) return;
        g.fillStyle = '#000';
        g.fillRect(0, 0, 64, 64);
        g.textBaseline = 'middle';
        ['🗡️', '⚔️', '💰', '✨', '❤️', '🛡️'].forEach((em, i) => {
          g.font = (18 + (i % 3) * 8) + 'px sans-serif';
          g.fillStyle = '#fff';
          g.fillText(em, 6, 12 + i * 8);
        });
        c.toDataURL('image/jpeg', 0.5);          // JPEG 编码器首启
        if (Renderer.snapshot) Renderer.snapshot();  // 战斗背景快照同一条路径
      } catch (e) {}
    }
    function scheduleWarmText() {
      if (warmTextScheduled || !Renderer.warmText) return;
      warmTextScheduled = true;
      setTimeout(() => {
        try { Renderer.warmText(); } catch (e) {}
        try { warmFirstKill(); } catch (e) {}
      }, 1200);
    }
    function loop() {
      try {
        const s = Engine.state();
        const now = performance.now();
        // 局内用时＝活跃时间：只有真出了一帧才累加（切后台 rAF 不跑，那段不算进去）。
        // 单帧上限在引擎里（ACTIVE_CAP=250ms），所以「切回来后第一帧」那一大段也进不去。
        // `over` 之后停表（2026-12-04 自检）：折戟页上读履历、犹豫复活的那些秒数不是「在打」，
        // 从前它照累不误——重演那条路径上，挑战码里的用时会长出一大截（死档可能挂了几小时）。
        if (s && !s.over) Engine.accrueActive(now - frameAt);
        frameAt = now;
        // 跨零点：开始页的「今日一塔 · M月D日」是渲染那一刻算的，页面挂着过零点会一直写昨天。
        // 约每秒对一次日期键（一次 Date 分配，可忽略），变了就刷开始页、开着的「今日」榜重筛。
        if ((dayTick = (dayTick + 1) % 60) === 0) checkDayRollover();
        // 布局自愈（约每 15 帧一次）：地址栏收放、旋转、字体换行都改 stage 尺寸，
        // 不能只指望 resize 事件与 ResizeObserver——实测 320×568 首帧算完就再没触发过。
        if ((layoutTick = (layoutTick + 1) % 15) === 0 && Renderer.ensureLayout) Renderer.ensureLayout(el.stage);
        // 遮罩完全盖住画布时不重绘：省电，也避免后台空转掉帧
        const force = Renderer.needsDraw && Renderer.needsDraw();
        if (s && !document.hidden && (!covered() || force)) Renderer.drawSafe(s);
        // 第一次真画出棋盘之后，把画布字模暖起来（见 Renderer.warmText 的来由）。
        // 延后 1.2 秒：开场卡/楼层卡先就位，空闲片用来暖字比用来掉帧划算。
        if (s) scheduleWarmText();
      } catch (err) {
        const now = performance.now();
        if (now - lastRenderErrAt > 1000) {
          lastRenderErrAt = now;
          const rec = { at: Date.now(), msg: String(err && err.message || err), stack: String(err && err.stack || '').split('\n')[1] || '' };
          window.__tmRenderErrors.push(rec);
          if (window.__tmRenderErrors.length > 10) window.__tmRenderErrors.shift();
          if (typeof console !== 'undefined' && console.warn) console.warn('[render]', rec.msg);
          ErrorSink.note('render', rec.msg, '', 0, 0);
        }
      } finally {
        requestAnimationFrame(loop);
      }
    }
    requestAnimationFrame(loop);
  }

  // 开发/自动化用：暴露少量内部入口，便于截图与回归（不影响正常玩法）
  window.__tm = {
    // 重画一帧（探针用）：无头虚拟时间下 rAF 会停，位图加载完不会自动补帧
    redraw: () => { const st = Engine.state(); if (st) Renderer.drawSafe(st); },
    // 字模暖机（量具用）：sync 立刻把所有字号画一遍，用来确认「暖过之后首杀不再现建字模」；
    // 不传则走正常的空闲分片。返回还没暖的字号数。
    warmText: (o) => (Renderer.warmText ? Renderer.warmText(o) : 0),
    typingInfo: () => (typing ? { key: typing.key, idx: typing.idx, floor: typing.floor, inmap: typing.inmap, bid: typing.sceneBid, lines: typing.lines.length } : null),
    playStory, showEnd, openShop, openCodex, openBoard, openCfg, closeCfg, openTabPanel,
    // 断供预告的三句合成（截图/探针用，2026-12-12 07:0x）：与 `at('main', 14)` 锚点同一份实现。
    // 探针只许「取这一份」再播，不许在 tools 里照抄三行——照抄的副本改文案时必然分叉。
    dryWarnScript: (st) => dryWarnScript(st),
    // 「罗盘在哪」那句（格挡提示里的 {compass}）：与战场/重看簿同一份实现，探针只读它不另算
    compassText: (fi) => blockCompassText(fi),
    // 小游戏画布的货架热区（2026-12-13 14:0x）：买 /「更多货」都走 H5 这同一个入口——
    // 画布端不下发 DOM click，因为 shim 的 `.si-buy` 是空壳，真监听的 node 在 shopRowCache 里。
    shopBuy: shopBuyFromCanvas, shopExpand: expandShop,
    slowFrames: () => slowFrames.map((f) => f.d),
    showFloorCard, showEndingChoice, completeEnding, setChoiceFocus, openHeart, chooseHeart, setHeartFocus, openVow, chooseVow, openEvent, chooseEvent, openGate, jumpTo: (i) => doJump(i), Meta,
    // 塔群（headless 探针用）：openTower 传 {fresh:true} 即新局选塔页，
    // pickTower 等同玩家点卡片（新局模式会顺手打开那座塔的立誓页）。
    openTower, pickTower: (id) => {
      const b = el.towerList.querySelector(`.tw-card[data-id="${id}"]`);
      if (b) b.click();
      return !!b;
    },
    showBossIntro, closeBossIntro, openPortraitZoom, enterFloor,
    resolveBattle, act, clickMove, emberOf, refreshHud, refreshStartBadges,
    // 连续寻路（2026-12-11）：小游戏的「中断行径」按钮是 canvas 画的，要能读走位状态、
    // 点下去要能停——两个出口都在这里，别在 main-entry 里再造一份判据。
    walking: () => !!(walkGoal || pendingChain),
    // 手势层（js/touch.js）判「有没有全屏遮罩」的唯一出口：小游戏的 DOM shim 里
    // querySelector('.overlay.show') 恒真（返回空壳），不能让它自己判。
    gestureBlocked: () => covered(),
    stopWalkNow: () => { if (walkGoal || pendingChain) { stopWalk(); warn('停下了——剩下的路没走。', null, 'info'); return true; } return false; },
    chainOn: () => Settings.chain,
    setChain: (on) => { if (Settings.chain !== !!on) Settings.toggleChain(); refreshCfg(); return Settings.chain; },
    // 选路教学（量具用）：给一个「脚下这一格有没有分岔」的直读入口，别让探针去猜
    padDemo: () => { const st = Engine.state(); return st ? padDemo(st) : null; },
    // 连续寻路的账（量具用）：「这一路几场、约掉多少血」是玩家点下去就看到的那一行
    chainTagOf: (x, y) => { const p = Engine.pathChain(x, y); return p ? chainTag(p) : null; },
    resumeOffer: () => (resumeGoal ? { x: resumeGoal.x, y: resumeGoal.y } : null),
    // 战前面板（headless 探针用）：open 判断面板在不在，pick 等同玩家点卡（none/block/guard/tangle）
    // 移动闸门的四个「按住不放」的旗子：无头探针点不动人时，先看是谁挡住了
    // （否则只能看到 reached=false，得靠猜）。act() 的第一道门就是这四个 + modalBlocksMove()。
    busyState: () => ({ battle: battleBusy, typing, shop: shopOpen, end: endShown, modal: modalBlocksMove() }),
    prepOpen: () => !!prepKeyPick,
    prepPick: (id) => { if (!prepKeyPick) return false; prepKeyPick(id); return true; },
    // 战备罗盘（2026-11-28）：探针要能读/改那个开关，以及拿到「这一场会怎么打」的判定
    autoPrepOn: () => Settings.autoPrep,
    setAutoPrep: (on) => {
      if (Settings.autoPrep !== !!on) Settings.toggleAutoPrep();
      syncAutoPrep(Engine.state());
      return Settings.autoPrep;
    },
    autoPick: (opts, ctx) => View.autoPickTactic(opts, ctx),
    // 收码那条真路径（截图探针用）：解码 → 查重 → 进名录 → 榜面板那行回执，与玩家贴码走同一段代码
    pasteCode: (code) => { const i = $('pasteCode'); if (!i) return false; i.value = String(code || ''); pasteChallenge(); return true; },
    // 「我这串挑战码」（2026-12-12 18:0x）：小游戏右上角**随时**能转发，而 `#myCode` 只在开过榜面板
    // （或死亡页/结算页）时才写 ⇒ 战斗中随手转发是最常见的一次，恰恰拿不到码，卡片退回标语、query 为空。
    // 这里只暴露出口，不新增判据：取哪一局（myCodeRun）、怎么编（encodeChallenge，含落款 Meta.name）
    // 都是「开榜写码」那段用的同一份代码；小游戏那边只许调这一处，不许自己再拼一遍码。
    myCode: () => { const run = myCodeRun(); return run ? encodeChallenge(run) : ''; },
    // 落款（2026-12-15 18:0x 加练 社交）：微信画布弹 wx.showKeyboard 拿到字后只许调这里——
    // 收字/入库/重编屏上那串码与 H5 `#myName` 输入框同一条路（`applyMyName`），不在画布另写一份；
    // `myName()` 给画布那颗胶囊念当前落款（唯一来源仍是 Meta.name）。
    setMyName: (v) => applyMyName(v),
    myName: () => Meta.name,
    // 测试版 · 跳层（2026-12-16 08:0x）：画布自绘 devOverlay 的热区点一层就转调这里，
    // 与 H5 点 `.dev-floor` 同一份实现（引擎 devJump + 收屏 + 环境切换 + 记日志）。
    devJump: (fi) => devJumpTo(Number(fi)),
    // 榜页签（2026-12-15 06:0x 加练 社交）：画布端页签是自绘热区，没有可派发的 DOM 按钮
    // （shim 的 btab 是空壳，真监听在 openBoard 里那次 innerHTML 后绑的节点上）。只转调这里——
    // `boardFilter` 与「点页签 → 重开榜」仍只有 openBoard 里那一段，不在画布再存一份筛选状态。
    boardTab: (f) => { boardFilter = String(f || 'all'); openBoard(); },
    testRelicShowcase: () => { const st = Engine.state(); if (st) relicShowcase(st.x, st.y); },
    openEcho, chooseRing, closeEcho, resumePendingRing, setChapterColor, refreshCfg,
    // 提示系统：自动化可验证「加粗渲染 + 角色提示对白」
    richInto: renderRich, say, sayHint, warn, Tips,
    // 音频：预置名清单 + reset() 供 tools/sfx-check.html 换假 AudioContext 从零计数
    sound: Sound,
    Settings, hintMs, readMs, hintAutoMs, openHintBook, showStuck, clearStuck,
    openMonsterProbe, showDeath, reviveFromAd, adOfferRevive, adOfferDouble,
    // 读档重演（2026-12-04 自检）：探针要能按玩家的顺序「重载后点继续游戏」，
    // 不只是直调 showDeath（那条路径绕过了 Engine.load，正是这个 bug 藏身的地方）
    resume: (f) => continueGame(f === true),
    // 祭坛的广告槽（换一批）要能被无头探针走到：openAltar 与玩家踩上 X 格同一条入口
    openAltar, chooseAltar, adOfferSupply: renderShopAd, adOfferReroll: renderAltarAd,
    // 借一把力（aid）：探针要能读「此刻有哪几样可借」并按玩家路径走一遍（打开 → 领 → 关）
    aidOffers: () => aidOffers(), openAidSheet, closeAidSheet, renderStuckAd,
    // 演示模式（?adsdemo=1 / 设置页那颗）：量具要能挂/摘那条演示带，别让它自己再造一份
    mountAdDemo, unmountAdDemo,
    // 小游戏画布上的选项没有 DOM 派发这条路（shim 的节点与监听器不是同一批）：
    // 按 data-aid 找到那颗按钮，点它——走的仍是玩家点按钮的同一条路。
    pickAid: (id) => {
      if (!el.adAidOpts) return false;
      // 先看 children：这两颗按钮是 createElement + appendChild 建的，真身就挂在那里。
      // 小游戏 shim 的 _dynChildren 是**从 innerHTML 文本派生**的假节点（这里 innerHTML 是空的），
      // 先走那条路会永远拿到空数组——点了就是没反应。
      let nodes = Array.prototype.slice.call(el.adAidOpts.children || []);
      if (!nodes.length && el.adAidOpts._dynChildren) nodes = Array.from(el.adAidOpts._dynChildren.values());
      if (!nodes.length && el.adAidOpts.querySelectorAll) nodes = Array.prototype.slice.call(el.adAidOpts.querySelectorAll('.ad-aid-opt'));
      const btn = nodes.find((n) => n && n.dataset && n.dataset.aid === id);
      if (!btn) return false;
      try { btn.click(); } catch (e) { return false; }
      return true;
    },
    // 自动化专用：清死亡防重入标记再重弹——shot.html 折戟成就链路要连死多次
    deathAgain: (m, dmg) => { deathShown = false; showDeath(m, dmg); },
    resetDeath: () => { deathShown = false; },
    // 测试专用：showEnd 有 endShown 单次门，自动化要重播结算页时先解开门（玩家路径不经过它）
    resetEndShown: () => { endShown = false; },
    openCollection, closeCollection, collectionText, rememberCollection, collectionRemain, collectionNext, showColDetail, ringStatBoard,
    funnel: () => Funnel.all(), funnelClear: () => Funnel.clear(),
    // 错误通道：探针要能直接读计数与手动记账（tools/err-check.html）
    errSink: ErrorSink,
    // 时间面（tools/time-check.html）：活跃用时累计 + 跨零点刷新
    accrueActive: (ms) => Engine.accrueActive(ms),
    dayKey: () => startDayKey,
    setDayKey: (k) => { startDayKey = String(k); },
    checkDayRollover,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
