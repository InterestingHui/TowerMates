// TowerMates · 魔塔 —— 游戏数据（v0.4）
// 所有数值都在这里改，改完刷新页面生效。
// 地图 11x11，图例见下方 LEGEND。剧情文本在 story.js，立绘在 portraits.js。

window.GAME_DATA = (function () {
  const LEGEND = {
    '#': '墙', '.': '地面', '@': '起点',
    u: '上楼', n: '下楼',
    y: '黄门', r: '红门',
    p: '红药水', P: '蓝药水', s: '铁剑', d: '铁盾', m: '力量宝石',
    a: '精钢剑', b: '秘银甲', c: '魂晶', h: '圣水',
    k: '黄钥匙', L: '红钥匙', $: '金币', M: '商人', T: '公主', J: '工匠手记',
    O: '守誓之盾', S: '断裂佩剑', X: '八个人的行李', K: '塔心石', '?': '路遇', Q: '层阶之钥', j: '半部盾谱', v: '盾谱·后半', o: '一袋金币',
    '!': '塔的碑文',
  };

  // 统一色板：CSS 与 Canvas 共用同一套语义色
  const PALETTE = {
    ink: '#07090f',
    stone: '#2b3140',
    stone2: '#232837',
    gold: '#e8c46a',
    ember: '#ff9f6b',
    flame: '#ffd27d',
    cyan: '#9fd8ff',
    blood: '#c94a52',
    vera: '#ffc4e0',
    green: '#6fe3a0',
    mist: '#8f7bff',
  };

  // 怪物按「类」统一配色：同一族的怪在地图上用同一种底光，便于一眼分辨威胁类型
  const kindColor = {
    兽: 'rgba(255, 176, 110, 0.16)',
    亡: 'rgba(140, 200, 255, 0.15)',
    构: 'rgba(176, 184, 200, 0.14)',
    异: 'rgba(150, 220, 150, 0.14)',
    锁: 'rgba(255, 80, 70, 0.2)',
    魂: 'rgba(159, 216, 255, 0.2)',
  };

  const monsters = {
    A: { name: '蝙蝠', emoji: '🦇', hp: 42, atk: 20, def: 1, gold: 3, exp: 2, kind: '兽', trait: 'first' },
    B: { name: '史莱姆', emoji: '🦠', hp: 78, atk: 25, def: 4, gold: 5, exp: 4, kind: '异' },
    C: { name: '骷髅兵', emoji: '💀', hp: 110, atk: 37, def: 6, gold: 8, exp: 6, kind: '亡' },
    D: { name: '僵尸', emoji: '🧟', hp: 148, atk: 47, def: 9, gold: 12, exp: 10, kind: '亡' },
    E: { name: '石像鬼', emoji: '🗿', hp: 210, atk: 60, def: 15, gold: 20, exp: 16, kind: '构' },
    W: { name: '怨灵', emoji: '👻', hp: 126, atk: 42, def: 6, gold: 16, exp: 16, kind: '亡', trait: 'magic' },
    F: { name: '狼人', emoji: '🐺', hp: 265, atk: 52, def: 19, gold: 30, exp: 24, kind: '兽', trait: 'double' },
    H: { name: '骷髅队长', emoji: '🪖', hp: 340, atk: 77, def: 25, gold: 40, exp: 30, kind: '亡' },
    V: { name: '吸血鬼', emoji: '🧛', hp: 360, atk: 77, def: 21, gold: 45, exp: 34, kind: '亡' },
    // ---- 锁梁（第 7 层起）：被名字遗弃的东西 ----
    I: { name: '锈犬', emoji: '🐕', hp: 360, atk: 72, def: 24, gold: 50, exp: 55, kind: '兽', trait: 'double', deep: true },
    R: { name: '提灯僧', emoji: '🏮', hp: 480, atk: 100, def: 30, gold: 58, exp: 65, kind: '亡', deep: true },
    1: { name: '空甲', emoji: '🛡️', hp: 560, atk: 96, def: 34, gold: 62, exp: 72, kind: '构', deep: true },
    2: { name: '锁虫', emoji: '🪱', hp: 420, atk: 102, def: 26, gold: 55, exp: 60, kind: '异', deep: true },
    3: { name: '无面者', emoji: '👤', hp: 520, atk: 64, def: 32, gold: 66, exp: 70, kind: '魂', trait: 'magic', deep: true },
    4: { name: '灰烬祭司', emoji: '🧙', hp: 640, atk: 106, def: 36, gold: 72, exp: 80, kind: '亡', deep: true },
    5: { name: '锈王', emoji: '👑', hp: 760, atk: 126, def: 42, gold: 90, exp: 95, kind: '兽', deep: true },
    6: { name: '守名人', emoji: '🗿', hp: 820, atk: 120, def: 44, gold: 96, exp: 105, kind: '构', deep: true },
    // ---- 三座齿塔各自的住户（2026-11-28 主题轮） ----
    // 数值一律照抄同层的旧怪（锈=A/B/C，灰=C/D，钟=C/D），只换名字、族与造型：
    // 「每座塔有自己的东西」不靠改数值实现，`sim` 读数因此一字不漂。
    t: { name: '锈鼠', emoji: '🐀', hp: 42, atk: 20, def: 1, gold: 3, exp: 2, kind: '兽', trait: 'first' },
    i: { name: '铁屑虫', emoji: '🐛', hp: 78, atk: 25, def: 4, gold: 5, exp: 4, kind: '异' },
    z: { name: '咬齿', emoji: '🦷', hp: 110, atk: 37, def: 6, gold: 8, exp: 6, kind: '构' },
    e: { name: '灰蛾', emoji: '🪰', hp: 110, atk: 37, def: 6, gold: 8, exp: 6, kind: '异' },
    q: { name: '炉壳', emoji: '🪨', hp: 148, atk: 47, def: 9, gold: 12, exp: 10, kind: '构' },
    w: { name: '摆锤', emoji: '⚖️', hp: 110, atk: 37, def: 6, gold: 8, exp: 6, kind: '构' },
    g: { name: '停摆鸦', emoji: '🐦', hp: 148, atk: 47, def: 9, gold: 12, exp: 10, kind: '亡' },
    // ---- 章节 Boss：每位守一道锁，也守着上楼的唯一一条路 ----
    // 命名（2026-11-28）：name 是塔给的「活计名」（锁上的称呼，战斗面板/图鉴尾部用它），
    // title 开头补真名——玩家在开打前就知道锁里是谁，打完他才会用自己的名字说话。
    N: {
      name: '墨妖', emoji: '📖', hp: 300, atk: 42, def: 16, gold: 200, exp: 90, boss: true, kind: '锁',
      title: '沈砚 · 第二位工匠 · 名册之锁', story: 'bossYan', after: 'afterYan', chapter: 1,
      defeat: '名册合上了。纸页自己翻到最后一页，又慢慢停住。',
      // 战中一句（2026-11-28 用户口径：一场最多说一次，不要一掉血就开口）。
      // 四句为一个池，每局只抽一句、压在血条过半时说出来——同一局固定，换一局听到别的。
      midLines: [
        { title: '第二页 · 名字', text: '墨妖：这一页写的是你。别急着看结尾。' },
        { title: '第二页 · 墨', text: '墨妖：墨还没干。你来得比账期早了三天。' },
        { title: '第三页 · 空行', text: '墨妖：空着的那一行，本来该是我。' },
        { title: '第三页 · 划掉', text: '墨妖：划掉一个名字，塔就会再索一条命。' },
      ],
    },
    Z: {
      name: '魔王', emoji: '🐉', hp: 480, atk: 99, def: 22, gold: 300, exp: 180, boss: true, kind: '锁',
      title: '裴炬 · 第一位工匠 · 炉心之锁', story: 'bossJu', after: 'afterJu', chapter: 2,
      defeat: '魔王散成六盏灯，一层一层落了下去。',
      midLines: [
        { title: '第二道锁 · 裂', text: '魔王：别把我想成一道门。门后面还有东西。' },
        { title: '第二道锁 · 锈', text: '魔王：锈是从名字开始的。先是笔迹，然后是人。' },
        { title: '第三道锁 · 塔心', text: '魔王：再近一点，你就看得见她的名字了。' },
        { title: '第三道锁 · 放手', text: '魔王：别替我难过。我只是先一步被用完了。' },
      ],
    },
    Y: {
      name: '钟妖', emoji: '🔔', hp: 780, atk: 104, def: 38, gold: 420, exp: 200, boss: true, kind: '锁',
      title: '顾铎 · 第四位工匠 · 时辰之锁', story: 'bossDuo', after: 'afterDuo', chapter: 3,
      defeat: '钟声停了。整座塔安静得能听见灰尘落下。',
      midLines: [
        { title: '第二声 · 钟', text: '钟妖：钟响第二声，镇上就该点灯了。' },
        { title: '第二声 · 数', text: '钟妖：我数过。每一次，都比上一次短一点。' },
        { title: '第三声 · 停', text: '钟妖：你听——停了。八十年第一次停。' },
        { title: '第三声 · 债', text: '钟妖：钟可以停。欠下的那些年，不会自己回来。' },
      ],
    },
    U: {
      name: '碑魔', emoji: '🪶', hp: 1330, atk: 150, def: 52, gold: 600, exp: 260, boss: true, kind: '锁',
      title: '宋铭 · 第五位工匠 · 无名之锁', story: 'bossHeng', after: 'afterHeng', chapter: 4, finalBoss: true,
      defeat: '刻刀落在桌上。刀刃还是朝着门。',
      midLines: [
        { title: '第二刀 · 深', text: '碑魔：刻深一点。八十年就磨平了。' },
        { title: '第二刀 · 空', text: '碑魔：那一笔停了八十年。我每天替它擦一次灰。' },
        { title: '第三刀 · 名', text: '碑魔：最后一行，你打算写谁？' },
        { title: '第三刀 · 交', text: '碑魔：刀快，石头软。难的从来不是刻，是选。' },
      ],
    },
    // ---- 三枚齿：主塔外围三座矮塔的守门兽（2026-11-28 多塔结构） ----
    // 它们不是工匠，是锁上的齿。打倒一枚，主塔的锁就松一分。
    // 数值只服务各自那座 3 层小塔（塔内独立成长，不带进下一座塔）。
    7: {
      name: '锈齿', emoji: '⚙️', hp: 220, atk: 32, def: 10, gold: 120, exp: 80, boss: true, kind: '构',
      tower: 'rust', title: '锈塔之齿 · 第一枚 · 啮合', epithet: '啮合', story: 'bossRust', after: 'afterRust',
      defeat: '锈齿散成一地铁屑。齿槽空了。',
      midLines: [
        { title: '第二齿 · 咬合', text: '锈齿：你听——上面的锁，一直在磨。' },
        { title: '第二齿 · 铁腥', text: '锈齿：这层楼的铁，都是从我身上掉下去的。' },
        { title: '第三齿 · 松', text: '锈齿：磨断了，我就散了。别停。' },
        { title: '第三齿 · 空转', text: '锈齿：我转了八十年，一次也没咬住过谁。' },
      ],
    },
    8: {
      name: '灰齿', emoji: '🕳️', hp: 420, atk: 48, def: 16, gold: 220, exp: 150, boss: true, kind: '亡',
      tower: 'ash', title: '灰塔之齿 · 第二枚 · 余温', epithet: '余温', story: 'bossAsh', after: 'afterAsh',
      defeat: '灰齿塌成一捧冷灰。灰里有一枚没烧完的钥匙。',
      midLines: [
        { title: '第二齿 · 余温', text: '灰齿：这里烧过一场。没人记得烧的是什么。' },
        { title: '第二齿 · 炉底', text: '灰齿：炉底压着七个人的字。字都化了。' },
        { title: '第三齿 · 冷', text: '灰齿：灰是烧完的名字。你也有一个。' },
        { title: '第三齿 · 吹散', text: '灰齿：别替我收。风会替我收。' },
      ],
    },
    9: {
      name: '钟齿', emoji: '⏱️', hp: 620, atk: 62, def: 24, gold: 320, exp: 220, boss: true, kind: '异',
      tower: 'bell', title: '钟塔之齿 · 第三枚 · 摆轮', epithet: '摆轮', story: 'bossBell', after: 'afterBell',
      defeat: '钟齿裂开，里面是一圈停住的秒针。',
      midLines: [
        { title: '第二齿 · 慢', text: '钟齿：你的心跳比进来时快了一格。' },
        { title: '第二齿 · 数', text: '钟齿：一、二、三。你走到第三座了。' },
        { title: '第三齿 · 停', text: '钟齿：三枚齿都松了。上面在等你。' },
        { title: '第三齿 · 让', text: '钟齿：我不拦你。我只是想看看，你上不上得去。' },
      ],
    },
    G: { name: '长明', emoji: '🕯️', hp: 50, atk: 0, def: 5, gold: 0, exp: 0, ghost: true, kind: '魂' },
  };

  // 怪物特性：决定「该加攻还是该加防」——图鉴、战斗面板、地图角标共用这一份
  const TRAITS = {
    first: { icon: '⚡', name: '先攻', tip: '开打前它先打你一下，残血时不能碰' },
    magic: { icon: '🔮', name: '魔攻', tip: '无视你的防御——加防没用，只能加攻速杀' },
    double: { icon: '🗡️', name: '连击', tip: '每回合打两下，第二下只有七成力——每一点防御的收益依然很高' },
    solid: { icon: '🛡️', name: '坚固', tip: '它的防御视为你的攻击 −1，只能靠加防硬扛' },
  };

  const items = {
    p: { name: '红药水', emoji: '🧪', type: 'hp', value: 160 },
    P: { name: '蓝药水', emoji: '💧', type: 'hp', value: 420 },
    h: { name: '圣水', emoji: '🍶', type: 'hp', value: 900 },
    s: { name: '铁剑', emoji: '🗡️', type: 'atk', value: 2 },
    d: { name: '铁盾', emoji: '🛡️', type: 'def', value: 2 },
    a: { name: '精钢剑', emoji: '🗡️', type: 'atk', value: 4 },
    b: { name: '秘银甲', emoji: '🛡️', type: 'def', value: 4 },
    m: { name: '力量宝石', emoji: '💎', type: 'both', value: 2 },
    c: { name: '魂晶', emoji: '💠', type: 'both', value: 3 },
    k: { name: '黄钥匙', emoji: '🔑', type: 'key', key: 'y' },
    L: { name: '红钥匙', emoji: '🗝️', type: 'key', key: 'r' },
    J: { name: '工匠手记', emoji: '📜', type: 'story', flag: 'journal', story: 'journal' },
    // 遗物：一次性、永久生效，构成每局的取舍
    O: { name: '守誓之盾', emoji: '🛡️', type: 'relic', relic: 'ward', story: 'wardLore' },
    S: { name: '断裂佩剑', emoji: '🗡️', type: 'relic', relic: 'edge', story: 'eighthSword' },
    K: { name: '塔心石', emoji: '💗', type: 'heart' },
    Q: { name: '层阶之钥', emoji: '🗝️', type: 'relic', relic: 'gate', story: 'gateLore' },
    j: { name: '半部盾谱', emoji: '📖', type: 'block', story: 'blockLore' },
    v: { name: '盾谱·后半', emoji: '📕', type: 'block2', story: 'blockLore2' },
    o: { name: '一袋金币', emoji: '💰', type: 'gold', value: 400, story: 'coinBagLore' },
  };

  // 遗物说明（HUD / 设置页 / 结算都用它）
  const relics = {
    // from = 图鉴里的获取途径（追收集用；不参与任何数值）
    ward: { name: '守誓之盾', emoji: '🛡️', short: '盾', desc: '每场战斗承伤 −12%', from: '第 4 层密道 · 红门之后' },
    edge: { name: '断刃之锋', emoji: '🗡️', short: '刃', desc: '攻击 +6（拾取时结算）', from: '第 5 层狼厅 · 角落的断剑' },
    ember: { name: '余烬灯芯', emoji: '🔥', short: '烬', desc: '每次击杀回复 2% 生命（至少 4）', from: '秦权的货摊 · 120 金' },
    // 前八位勇者留下的行李：在第 3 / 5 / 8 层的祭坛里随机三选一
    steel: { name: '鸦的铁腕', emoji: '🦾', short: '腕', desc: '攻击 +3、防御 +3', from: '行李堆三选一（第 3 / 5 / 8 层随机）' },
    thrift: { name: '川的账本', emoji: '📒', short: '账', desc: '商店价格 −25%', from: '行李堆三选一（第 3 / 5 / 8 层随机）' },
    vigor: { name: '岩的灯油', emoji: '🏺', short: '油', desc: '每次升级额外 +80 生命', from: '行李堆三选一（第 3 / 5 / 8 层随机）' },
    // desc 说的必须是「拿到之后你多了什么」——旧的「直接获得窥探之镜」在玩家手里已经是镜子时
    // 读起来是个循环（它就是那面镜子）。
    // 2026-11-18 03:5x 更正：上一条改口写成「地图上标出预计伤害」，也是假话——地图上什么都不画
    // （`render.js` 里没有任何伤害数字），真实效果是**解锁怪物图鉴面板**（顶栏 🔮，逐只列 HP/攻/防/
    // 特性/预计掉血/边际），而且点顶栏那面镜子也会直接翻开它。这一次写的是能力本身。
    // 长度守商店货架副标题的单行预算（98px @360）：这行字直接进 .si-tip，
    // 写长一点就会被省略号吃掉——「每只怪的」四个字 2026-11-18 实测把这条断言顶红。
    scout: { name: '无名之镜', emoji: '🔍', short: '镜', desc: '解锁怪物图鉴', from: '秦权的货摊 · 100 金' },
    heart: { name: '塔心石', emoji: '💗', short: '心', desc: '生命上限 +300（带走时结算）', from: '第 13 层锁芯 · 三盏灯中央' },
    gate: { name: '层阶之钥', emoji: '🗝️', short: '钥', desc: '在走过的楼层间跳；头一次还能往前开一层，代价是那层两件最好的东西被封住', from: '第 4 层密道 · 长柄旧钥匙' },
    cross: { name: '旧十字架', emoji: '✝️', short: '架', desc: '对亡灵类（骷髅、僵尸、怨灵、吸血鬼…）伤害 ×1.5', from: '行李堆三选一（第 3 / 5 / 8 层随机）' },
    coin: { name: '幸运金币', emoji: '🪙', short: '币', desc: '战斗获得的金币 ×2', from: '行李堆三选一（第 3 / 5 / 8 层随机）' },
    // 2026-11-28：撞怪不再每场弹「选打法」的面板（用户要求），战前决策收成右侧一个开关。
    // 这件神器就是那个开关的钥匙：没买＝白打，买了＝撞怪时自动挑最省血的打法（见 View.autoPickTactic）。
    // desc 要说明「要学过格挡才有得挡」——不然没拿盾谱的人会以为买了没效果。
    tactic: { name: '战备罗盘', emoji: '🧭', short: '盘', desc: '撞怪自动挡：用格挡省血', from: '秦权的货摊 · 160 金' },
  };

  // 祭坛的可选池（不含剧情固定的守誓之盾/断刃之锋）
  // 祭坛三选一：每个位置都得能改变这一局。窥探之镜（商店 100 金）不配占这个位——
  // 焦点 C 二轮实测：它是最明显的「抽到就跳过」选项，已从池里移除（仍可在秤那里买到）。
  const altarPool = ['steel', 'thrift', 'vigor', 'ember', 'cross', 'coin'];

  // ---------- 锁环：章末回响的构筑奖励 ----------
  // 规则：击败章末 Boss 必得一次三选一。
  // 刻意不做「直接 +攻防」：这座塔的余量极小，加战力会打穿曲线；
  // 锁环改的是规则、资源与信息，让每一章的选择拼出不同的构筑。
  // cat = 「这枚环要你权衡什么」（不是实现方式），engine 用它防止一次三选一给出
  // 三道同一道题。五类：ember 余烬折算 / resource 立刻给资源 / heal 续航 /
  // info 情报 / rule 改规则。加新环必须给 cat，且别把整章都塞进同一类。
  const rings = {
    ledger:   { cat: 'ember', name: '名册之环', emoji: '📖', short: '册', chapter: 1, desc: '每击败 10 只怪额外 +1 余烬' },
    lamp:     { cat: 'heal', name: '借灯之环', emoji: '🕯️', short: '灯', chapter: 1, desc: '每上一层回复 5% 生命' },
    coin:     { cat: 'resource', name: '铜币之环', emoji: '🪙', short: '币', chapter: 1, desc: '立刻获得 280 金币' },
    keyring:  { cat: 'resource', name: '钥匙之环', emoji: '🔑', short: '钥', chapter: 1, desc: '立刻获得 2 黄钥匙、1 红钥匙' },

    parry:    { cat: 'rule', name: '断刃之环', emoji: '🗡️', short: '断', chapter: 2, desc: '格挡时承伤 ×0.45（原 ×0.55）' },
    cinder:   { cat: 'heal', name: '灰烬之环', emoji: '🔥', short: '灰', chapter: 2, desc: '每次击杀回复 0.7% 生命（至少 2）' },
    thrift2:  { cat: 'rule', name: '账期之环', emoji: '📉', short: '账', chapter: 2, desc: '商店价格再 −25%' },
    vitality: { cat: 'heal', name: '灯油之环', emoji: '🏺', short: '油', chapter: 2, desc: '生命上限 +240，并回复 240' },

    bell:     { cat: 'rule', name: '停钟之环', emoji: '🔔', short: '钟', chapter: 3, desc: 'Boss 战承伤 −15%' },
    stair:    { cat: 'heal', name: '回廊之环', emoji: '🪜', short: '廊', chapter: 3, desc: '每上一层额外回复 4% 生命' },
    scope:    { cat: 'info', name: '明镜之环', emoji: '🔮', short: '明', chapter: 3, desc: '顶栏显示本层还剩几只怪' },
    hour:     { cat: 'ember', name: '时辰之环', emoji: '⏳', short: '辰', chapter: 3, desc: '通关额外 +2 余烬；20 分钟内通关再 +2' },

    seventh:  { cat: 'ember', name: '第七格之环', emoji: '✍️', short: '格', chapter: 4, desc: '名字刻得更深：通关额外 +3 余烬；本局一次没回头（没重来本层）再 +3' },
    chisel:   { cat: 'ember', name: '刻刀之环', emoji: '🪶', short: '刀', chapter: 4, desc: '通关额外 +4 余烬' },
    heart:    { cat: 'rule', name: '塔心之环', emoji: '💗', short: '心', chapter: 4, desc: '带走塔心石多 +100 上限；放下再多 +3 余烬' },
    oath:     { cat: 'ember', name: '守誓之环', emoji: '📿', short: '誓', chapter: 4, desc: '通关额外 +3 余烬；带着誓约通关再 +2' },

    // ---- 扩容池（P-3）：每章 4→6 枚，每局抽 3，同一条锁配出不同的构筑 ----
    pace:     { cat: 'ember', name: '更漏之环', emoji: '⏱️', short: '漏', chapter: 1, desc: '通关额外 +2 余烬' },
    ward2:    { cat: 'rule', name: '旧誓之环', emoji: '💫', short: '誓', chapter: 1, desc: '每场战斗承伤 −6%' },

    ash:      { cat: 'ember', name: '拾柴之环', emoji: '🪵', short: '柴', chapter: 2, desc: '每击败 10 只怪额外 +1 余烬，每击败一位锁匠再 +1' },
    scout2:   { cat: 'info', name: '窥探之环', emoji: '👁️', short: '窥', chapter: 2, desc: '立刻获得窥探之镜；顶栏常驻显示本层还剩几件东西没捡' },

    ledger2:  { cat: 'ember', name: '墨账之环', emoji: '📓', short: '墨', chapter: 3, desc: '每击败 10 只怪额外 +1 余烬，且击杀金币 +15%' },
    vitality2:{ cat: 'heal', name: '深井之环', emoji: '💧', short: '井', chapter: 3, desc: '生命上限 +280，并回复 280' },

    coin2:    { cat: 'resource', name: '夜市之环', emoji: '🪙', short: '市', chapter: 4, desc: '立刻获得 380 金币' },
    lamp2:    { cat: 'heal', name: '长明之环', emoji: '🕯️', short: '明', chapter: 4, desc: '每上一层回复 4% 生命' },

    // ---- 扩容池（每章 6→7，组合数 20→35）：只改资源与信息，不碰攻防 ----
    ration:   { cat: 'rule', name: '干粮之环', emoji: '🍞', short: '粮', chapter: 1, desc: '所有药水回复量 +30%' },
    bargain:  { cat: 'rule', name: '秤砣之环', emoji: '⚖️', short: '秤', chapter: 2, desc: '钥匙价目 −50%' },
    compass:  { cat: 'info', name: '罗盘之环', emoji: '🧭', short: '盘', chapter: 3, desc: '顶栏显示本层还剩几件东西没捡' },
    signature:{ cat: 'ember', name: '落款之环', emoji: '🖊️', short: '款', chapter: 4, desc: '图鉴每新收录 1 件，通关额外 +1 余烬（最多 5）' },

    // ---- 第二轮扩容（每章 7→8，组合数 35→56）：同样只改资源与规则，不碰攻防 ----
    tally:    { cat: 'resource', name: '刻痕之环', emoji: '🪢', short: '痕', chapter: 1, desc: '每击败 8 只怪，额外交给你一把黄钥匙' },
    toll:     { cat: 'resource', name: '过路之环', emoji: '🎫', short: '路', chapter: 2, desc: '每次路遇结算后，额外获得 40 金币' },
    tome:     { cat: 'resource', name: '名录之环', emoji: '📜', short: '录', chapter: 3, desc: '每击败一位章节锁匠，额外得到一把黄钥匙' },
    quill:    { cat: 'ember', name: '落笔之环', emoji: '🪶', short: '笔', chapter: 4, desc: '通关额外 +2 余烬；剩的金币每 100 再 +1（最多 6）' },

    // ---- 第三轮扩容（每章 8→9，组合数 56→84）：避开已有 24 种效果，只补新维度 ----
    notch:    { cat: 'resource', name: '刻数之环', emoji: '🗓', short: '数', chapter: 1, desc: '每走 100 步，额外获得 30 金币' },
    chain:    { cat: 'rule', name: '短链之环', emoji: '⛓', short: '链', chapter: 2, desc: '商店训练不再越买越贵（涨价阶梯取消）' },
    bulwark:  { cat: 'heal', name: '基石之环', emoji: '🧱', short: '基', chapter: 3, desc: '每层进入时生命低于三成，自动回复 15%' },
    finale:   { cat: 'ember', name: '终章之环', emoji: '📖', short: '终', chapter: 4, desc: '四位锁匠全倒时，通关额外 +3 余烬' },

    // ---- 第四轮扩容（第 2 章 9→10）：第一个「改规则」而不改资源的环 ——
    // 双挡把「这一层留给哪一场」从一次判断变成两次判断，逼玩家回头审视还没打的怪。
    twice:    { cat: 'rule', name: '双挡之环', emoji: '🛡️', short: '双', chapter: 2, desc: '每层可以格挡两次（上楼才恢复）' },

    // ---- 第五轮扩容（第 1 章 9→10）：把格挡本身变成一笔账 ——
    // 刻痕之章的主题是「规矩与计数」，这枚环让「忍住不挡」有价：
    // 一层里一次格挡都没动，上楼时补 90 金。它不改任何数值，只把
    // 「盾留给哪一场」这道判断从「保命」扩成「保命还是换钱」。
    // 没学盾谱拿不到这笔钱，所以候选池里直接滤掉（2026-11-26 起没有禁挡誓约）。
    spare:    { cat: 'rule', name: '惜挡之环', emoji: '✋', short: '惜', chapter: 1, desc: '一整层没动用格挡，上楼时 +90 金币' },

    // ---- 第六轮扩容（第 3 章 9→10）：最后一程唯一的「打多少算够」是一道明账 ——
    // 战意（决战减伤）原本要 25 / 40 只才吃档，第 10–12 层怪密度最高，
    // 玩家在名墙与刻名室之间反复算的正是「再清几只才值」。
    // 这枚环把门槛整体前移一档：够 20 只就已是 −16%，33 只吃满 −36%，
    // 于是「剩下 7 只难缠的能不能绕」当场有了答案。不改承伤公式，只改门槛。
    merit:    { cat: 'rule', name: '过手之环', emoji: '🥊', short: '手', chapter: 3, desc: '战意门槛前移：击败 20 只即 −16%，33 只吃满 −36%（原 25 / 40）' },

    // ---- 第七轮扩容（第 4 章 9→10，四章池齐平）：锁芯层「还打不打剩下几只」总算有价 ——
    // 第 4 章只作用于锁芯一层与结算，能改的决定只剩三个：
    //   ① 塔心石拿还是放（已有 heart）；② 余烬怎么折（chisel/quill/signature/finale 已覆盖）；
    //   ③ 最后一层绕开角落那四只怪——此前正确答案永远是「绕」，因为余烬只按通关算。
    // 净芯把 ③ 揭成明账：锁芯层每倒一只 +2 余烬（四只上限 +8）。
    // 不改战力、不改承伤，只把「上楼前把最后那点血花不花」变成能算的一笔。
    clean:    { cat: 'ember', name: '净芯之环', emoji: '🧹', short: '净', chapter: 4, desc: '锁芯层每击败一只怪，额外 +2 余烬（最多 4 只）' },
  };

  // 每章抽 3 个给玩家选（每章池 10 个，C(10,3)=120 → 每局的构筑起点不同）
  const ringPools = {
    1: ['ledger', 'lamp', 'coin', 'keyring', 'pace', 'ward2', 'ration', 'tally', 'notch', 'spare'],
    2: ['parry', 'cinder', 'thrift2', 'vitality', 'ash', 'scout2', 'bargain', 'toll', 'chain', 'twice'],
    3: ['bell', 'stair', 'scope', 'hour', 'ledger2', 'vitality2', 'compass', 'tome', 'bulwark', 'merit'],
    4: ['seventh', 'chisel', 'heart', 'oath', 'coin2', 'lamp2', 'signature', 'quill', 'finale', 'clean'],
  };

  // ---------- 塔群：一座主塔 + 三座齿塔（2026-11-28 多塔结构） ----------
  // 镇上人只看得见最高的那座。走到塔基才看见，主塔脚下还立着三座矮塔——
  // 它们是锁上的三枚齿。新手按 order 一座一座拔，四座全通才算走完这一趟。
  //
  // 结构约定（改这里之前先读三条）：
  //   ① floors 数组仍是扁平索引：0–12 是主塔（原 12+1 层不动），13–21 是三座齿塔。
  //      齿塔接在数组末尾是为了保住主塔的全部硬编码索引（candle、章节、锁芯）。
  //   ② 每座齿塔 3 层、独立成长：进塔时属性回到 start，通关只带走一枚「齿印」。
  //      齿印 = 攻/防/上限的固定小加成，累加进下一座塔（包括主塔）的起始值。
  //      名字别跟结算的「塔印」混：塔印是 sealOf 的四档评价（粗印/留名/守灯/无痕），
  //      齿印是三座齿塔各一的成长印（锈印/灰印/钟印）。2026-11-28 前两者都叫「塔印」，
  //      结果同一屏里两个刻度的东西共用一个词。
  //   ③ 塔内层号从 1 数；总进度号 progressNo = (order-1)*3 + 塔内层号。
  const towers = [
    {
      id: 'rust', order: 1, name: '锈塔', kicker: '第一枚齿 · 铁锈',
      theme: '铁锈与第一课', color: '#c8a978', accent: 'rgba(200,169,120,0.20)',
      // 塔的皮肤（2026-11-28 主题轮）：棋盘上的墙 / 地 / 火光 / 地纹全按这一份走。
      // 三座齿塔此前只有布局不同、材质同一套石灰，远远看仍是同一座塔；
      // 现在锈=铁板铆钉+炉火橙，灰=焦砖+余火红，钟=磨光石+冷青灯。
      paint: {
        wall: 'iron', floor: ['#2c1e14', '#241a12'], lamp: [255, 156, 78],
        motif: 'gear', motifColor: 'rgba(255, 170, 100, 0.18)', overlay: 'rgba(255, 140, 70, 0.05)',
      },
      floors: [13, 14, 15], boss: '7', scene: 'gate',
      start: { hp: 1000, maxHp: 1000, atk: 10, def: 10 },
      // 2026-11-28 前 8 级阈值拉长后，齿塔靠 3 层的经验密度撑不起新曲线，
      // 灰塔第 3 层会打不过灰齿。齿塔是「浓缩三层」，经验按 ×1.5 结算。
      // 实测（新地图）：锈 Lv5 / 灰 Lv8 / 钟 Lv9，原表为 6/8/9，差一级以内；
      // 小怪段每层最多升一级，升级不再压在每一只怪上（Boss 仍是 2~3 级的大节点）。
      expMul: 1.5,
      enter: 'towerRust', clear: 'clearRust',
      mark: { id: 'rust', name: '锈印', emoji: '⚙️', atk: 2, def: 2, maxHp: 150, desc: '下一座塔起始：攻 +2 / 防 +2 / 上限 +150' },
    },
    {
      id: 'ash', order: 2, name: '灰塔', kicker: '第二枚齿 · 冷灰',
      theme: '烧掉的名字', color: '#b9a4a0', accent: 'rgba(185,164,160,0.20)',
      paint: {
        wall: 'soot', floor: ['#1d1a1f', '#181519'], lamp: [255, 118, 92],
        motif: 'grate', motifColor: 'rgba(214, 196, 200, 0.13)', overlay: 'rgba(196, 140, 120, 0.045)',
      },
      floors: [16, 17, 18], boss: '8', scene: 'namewall',
      start: { hp: 1200, maxHp: 1200, atk: 14, def: 12 },
      expMul: 1.5,
      enter: 'towerAsh', clear: 'clearAsh',
      mark: { id: 'ash', name: '灰印', emoji: '🕳️', atk: 2, def: 2, maxHp: 150, desc: '下一座塔起始：攻 +2 / 防 +2 / 上限 +150' },
    },
    {
      id: 'bell', order: 3, name: '钟塔', kicker: '第三枚齿 · 停摆',
      theme: '停住的秒针', color: '#9fd8ff', accent: 'rgba(159,216,255,0.20)',
      paint: {
        wall: 'cut', floor: ['#111a24', '#0d151d'], lamp: [148, 214, 236],
        motif: 'clock', motifColor: 'rgba(150, 205, 235, 0.3)', overlay: 'rgba(120, 190, 235, 0.05)',
      },
      floors: [19, 20, 21], boss: '9', scene: 'bell',
      start: { hp: 1400, maxHp: 1400, atk: 18, def: 16 },
      expMul: 1.5,
      enter: 'towerBell', clear: 'clearBell',
      mark: { id: 'bell', name: '钟印', emoji: '⏱️', atk: 3, def: 3, maxHp: 200, desc: '下一座塔起始：攻 +3 / 防 +3 / 上限 +200' },
    },
    {
      id: 'main', order: 4, name: '无名塔', kicker: '主塔 · 锁芯', main: true,
      theme: '名字的重量', color: '#e8c46a', accent: 'rgba(232,196,106,0.20)',
      floors: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], boss: 'U', scene: 'gate',
      start: { hp: 1000, maxHp: 1000, atk: 10, def: 10 },
    },
  ];
  const towerOf = (floor) => towers.find((t) => t.floors.indexOf(floor) >= 0) || towers[towers.length - 1];
  const floorNo = (floor) => {
    const t = towerOf(floor);
    return floor - t.floors[0] + 1;
  };
  const progressNo = (floor) => {
    const t = towerOf(floor);
    return (t.order - 1) * 3 + floorNo(floor);
  };
  // 战绩类文案的唯一出口（2026-11-29 04:0x）：结算页「深度」、跨局履历的「最远／上次倒在第 N 层」
  // 与榜单/挑战码/影子勇者必须说同一个数——榜用的是总进度号（1..22），所以这里也只吐进度号，
  // 再补一句塔名回答「哪座塔」。此前的教训是「同一个屏幕两个层号」：展示端各自拼 `s.floor + 1`，
  // 主塔上碰巧等于塔内层号、齿塔上读出 14..22 这第三种数（见 G-14 ⑪）。
  const depthText = (floor) => `第 ${progressNo(floor)} 层 · ${towerOf(floor).name}`;

  // 升到下一级所需经验（索引 = 当前等级-1）
  // 2026-11-28 重排前 8 级：原表 [10,24,42,64,92,125,165,205] 是 6 层短塔遗留值，
  // 而怪物经验按 12 层塔给（骷髅 6 / 僵尸 10 / 怨灵 16 / 狼人 24），导致前期每 1.3~1.7 只怪
  // 就跳一级（第 2 层 3 只骷髅连升 2 级、第 3 层墨妖一战跳 3 级），免费升级压过了金币取舍。
  // 新前段按「每级约 3~4 只当层怪」重排，增量 15/25/30/38/44/50/56/82 平滑递增；
  // Lv.10 起的 450/740/…/3060 一字未动 —— 后段是平衡验证过的锚点，且总封顶不变，
  // 所以终局等级不受影响，只是前期的等级「发放时点」后移、断崖（40→245）摊平。
  const levelExp = [15, 40, 70, 108, 152, 202, 258, 340, 450, 740, 1030, 1320, 1610, 1900, 2190, 2480, 2770, 3060];

  const floors = [
    {
      name: '塔之入口', chapter: 1,
      tip: '塔里的空气不流动。墙上的刻痕很新——有人一直在数着进来的人。',
      map: [
        '###########',
        '#....#....#',
        '#.A..#.k..#',
        '#..!.#..G.#',
        '#..###....#',
        '#.@...B...#',
        '#..###....#',
        '#....#..p.#',
        '#.a..#....#',
        '#....#.$u.#',
        '###########',
      ],
    },
    {
      name: '回廊', chapter: 1,
      tip: '楼梯被反复修过。蜡油还是温的——像有人提着灯，在你之前先去追过什么人。',
      // 2026-11-24 门禁修正：原来黄门开在中央死胡同的口子上，绕左边走廊就能上楼梯，
      // 门后的东西（金/盾/骷髅）从另一头也进得去 —— 一把钥匙换了个空气。
      // 现在黄门卡在左走廊上楼的唯一通道（1,2），门后是整条上层廊道（盾谱 j + 金币 + 上楼），
      // 钥匙留在下层大厅（8,8）；右列与上层廊道之间用 (8,1) 的墙断开，绕不过去。
      map: [
        '###########',
        '#u.....j#$#',
        '#y#######.#',
        '#.#.....#.#',
        '#.#.C.C.#.#',
        '#.#..d..#.#',
        '#.#.#$#.#.#',
        '#.#.#.#.#.#',
        '#...#.#k..#',
        '#n..p...C.#',
        '###########',
      ],
    },
    {
      name: '幽暗集市', chapter: 1, boss: 'N',
      tip: '空荡的大厅里只有一副货摊。商人说，他在等「像你一样傻的人」。',
      // 2026-11-24 门禁修正：原来 (3,4) 的黄门只是一截死支路——上层廊道从 (5,3) 那头也能进，
      // 门后 0 格收益。现在黄门挪到右下角，锁住一口真正的宝库（八个人的行李 X + 金币），
      // 红门仍是上楼的唯一正门（红钥匙在开放大厅里，不构成死锁）。
      map: [
        '###########',
        '#u.......$#',
        '#.#######r#',
        '#.#..D..#.#',
        '#.#.......#',
        '#####N#####',
        '#...M..p..#',
        '#.p..k?.###',
        '#.L.D..#X$#',
        '#....n..y##',
        '###########',
      ],
    },
    {
      name: '密道', chapter: 2, ambient: 'mist',
      tip: '这一层不在图纸上。造它的人，把答案折进一页纸，压在砖缝里。',
      // 2026-11-24 门禁修正：红门原来只是「顶层走廊 ↔ 右列」的第二条路，绕过去照样能拿守誓之盾。
      // 上层廊道在 (8,1) 断开后，守誓之盾 O 只能从红门进——红钥匙（第 3 层 L）第一次有了真用途。
      map: [
        '###########',
        '#n....Q.#O#',
        '#.#######r#',
        '#.#.....#.#',
        '#.#..E..#.#',
        '#.#.....#.#',
        '#.###.###.#',
        '#.J.....P.#',
        '#.W..?..L.#',
        '#.......u.#',
        '###########',
      ],
    },
    {
      name: '狼厅', chapter: 2,
      tip: '狼群不饿，它们在守着什么。角落里有半截剑，刃口全是往上砍的崩口。',
      map: [
        '###########',
        '#u.G...S.X#',
        '#.#######.#',
        '#.#.....#.#',
        '#.#.H.V.#.#',
        '#.#..p.W#.#',
        '#.###y###.#',
        '#..W.F.D.P#',
        '#.k..s.?d.#',
        '#....n....#',
        '###########',
      ],
    },
    {
      name: '塔顶王座', chapter: 2, boss: 'Z', ambient: 'boss',
      tip: '塔顶没有想象中的黑暗。王座空着，烛台灭着；有人替你把路让开了。',
      map: [
        '###########',
        '#.........#',
        '#.........#',
        '#....u....#',
        '#.........#',
        '#####Z#####',
        '#.........#',
        '#.........#',
        '#.P..?..$.#',
        '#....n....#',
        '###########',
      ],
    },
    {
      name: '塔脊', chapter: 3, ambient: 'mist',
      tip: '锁梁上的风是横着走的。墙缝里没有灰——这里太久没有人呼吸。',
      map: [
        '###########',
        '#u...#...$#',
        '#.##.#.##.#',
        '#.#..I..#.#',
        '#.#.###.#.#',
        '#...#R#...#',
        '#.###.###.#',
        '#.I.Gp#.k.#',
        '#.R.?.1.#.#',
        '#....n....#',
        '###########',
      ],
    },
    {
      name: '空廊', chapter: 3,
      tip: '一整层都是空房间。塔把你用不着的东西收在这里，包括别人的名字。',
      map: [
        '###########',
        '#u..M...a.#',
        '#.#######.#',
        '#.#..X.4#.#',
        '#.#.###.4.#',
        '#.#.2.#.#.#',
        '#...#.#p.3#',
        '#.###.###.#',
        '#.h..?..k.#',
        '#..3.2.n..#',
        '###########',
      ],
    },
    {
      name: '钟楼', chapter: 3, boss: 'Y', ambient: 'boss',
      tip: '钟挂着，钟舌是断的。可你上楼时，它响了一下。',
      map: [
        '###########',
        '#u..R....$#',
        '#.#######.#',
        '#.#.....#.#',
        '#.#..2....#',
        '#####Y#####',
        '#..P...P..#',
        '#.b..P..h.#',
        '#.I.?.3.k.#',
        '#o..3.n.$.#',
        '###########',
      ],
    },
    {
      name: '名墙', chapter: 4, ambient: 'mist',
      tip: '墙上五道刻完的名字，第六道只刻了一个起笔。旁边那一格还空着，石灰是新的。',
      map: [
        '###########',
        '#u..4....$#',
        '#.#######.#',
        '#.#..5..#.#',
        '#.#.6...#.#',
        '#.#..#..#.#',
        '#.#..#..#.#',
        '#.#..#.4#.#',
        '#.c..P..b.#',
        '#.2.3.n..k#',
        '###########',
      ],
    },
    {
      name: '刻名室', chapter: 4, ambient: 'mist',
      tip: '刻刀摆在桌上，刀刃朝着门。有人刚刚离开，或者一直没走。',
      map: [
        '###########',
        '#u..a.M.$.#',
        '#.#######.#',
        '#.#..G..5.#',
        '#.#.###.#.#',
        '#.#..4..3.#',
        '#...#.#...#',
        '#6###.###.#',
        '#.h.p?..c.#',
        '#.5.3..n.6#',
        '###########',
      ],
    },
    {
      name: '塔顶·无名', chapter: 4, boss: 'U', hiddenGate: true, ambient: 'boss',
      tip: '塔顶比你想的矮。云在脚下，名字在头顶。',
      map: [
        '###########',
        '#....T....#',
        '#.........#',
        '#....#....#',
        '#.P.....$.#',
        '#####U#####',
        '#.........#',
        '#....5..6.#',
        '#.h..?..c.#',
        '#.6..3.n..#',
        '###########',
      ],
    },
    {
      // 隐藏层：击败碑魔后，塔顶后露出一段窄梯
      name: '锁芯', chapter: 0, ambient: 'core',
      tip: '塔顶后面是一段窄梯。塔把最要紧的东西，放在最高的地方。',
      map: [
        '###########',
        '#.......v.#',
        '#.3..M..4.#',
        '#....#....#',
        '#.##...##.#',
        '#....K....#',
        '#.##...##.#',
        '#....#....#',
        '#.1.?#..2.#',
        '#....n....#',
        '###########',
      ],
    },
    // ---------- 三座齿塔（索引 13–21，接在主塔之后） ----------
    // 每座 3 层：入口 → 齿槽 → 齿（Boss 堵唯一上楼路）。
    // 地图校验见 tools/check.js 的「每座塔」分段：塔第一层必须有 n（回塔群），
    // 塔最后一层的 u 是塔门（通关触发），不是普通上楼。
    {
      name: '锈塔 · 门厅', chapter: 0, tower: 'rust',
      tip: '整座门厅是一枚横放的齿轮：四只齿朝外，轴心在中间，楼梯就架在轴上。',
      map: [
        '###########',
        '#####u#####',
        '#k#.#.#.#p#',
        '#.#.#t#.#.#',
        '#.#.#.#.#.#',
        '#i........#',
        '#.#.#.#.#.#',
        '#.#.#t#.#.#',
        '#s#.#.#.#d#',
        '#####n#####',
        '###########',
      ],
    },
    {
      name: '锈塔 · 齿槽', chapter: 0, tower: 'rust',
      tip: '齿轮缺了半边。剩下的齿上开着一扇黄门，门后有光，门这边是轴。',
      map: [
        '###########',
        '#####u#####',
        '#####.#.#k#',
        '#####t#.#.#',
        '#####.#.#.#',
        '#p...yMi..#',
        '#####.#.#.#',
        '#####z#.#.#',
        '#####.#.#s#',
        '#####n#####',
        '###########',
      ],
      // 2026-11-29 12:xx：齿塔里的金币再也没有出口这件事到此收口——每座塔第 2 层摆一台
      // 「旧秤」（`M` 砖，秦权没进塔，秤留下了）。本来这三座塔的金币是一路涨到 144/268/380
      // 的死资源，玩家打到第 3 层才发现打不过，而重进等于纯重来（攻防血金币全归零）——
      // 塔内能花钱，就是那条「卡住了还能救」的第二次机会。
      // 只卖三样（药水 / 力量训练 / 护甲强化，见 engine.shopStock 的塔内口径），
      // 不摆遗物与一次性货：那两类的「买下即永久」跟「每座塔从头算」是两套账。
    },
    {
      name: '锈塔 · 第一枚齿', chapter: 0, tower: 'rust', boss: '7', ambient: 'boss',
      tip: '轴心就是那枚齿。它转得很慢，整座塔都跟着它磨。',
      map: [
        '###########',
        '#####u#####',
        '#p#.#.#.#P#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#k...7....#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#####n#####',
        '###########',
      ],
    },
    {
      name: '灰塔 · 炉底', chapter: 0, tower: 'ash',
      tip: '炉栅从墙里伸出来，一根一根。灰从缝里落，落在你肩上。',
      map: [
        '###########',
        '#p#.#e#.#s#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#e.......q#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#d#.#.#.#k#',
        '#.#.#.#.#.#',
        '#n..###..u#',
        '###########',
      ],
    },
    {
      name: '灰塔 · 冷炉', chapter: 0, tower: 'ash',
      tip: '炉栅中间有一道红门。门后是冷炉，门这边是还没烧完的东西。',
      map: [
        '###########',
        '#p#M#.#.#m#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#e...r...q#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#P#.#.#.#e#',
        '#.#.#.#.#.#',
        '#nL.###..u#',
        '###########',
      ],
    },
    {
      name: '灰塔 · 第二枚齿', chapter: 0, tower: 'ash', boss: '8', ambient: 'boss',
      tip: '炉口是圆的。那枚齿就站在炉口正中，像一块没烧完的骨头。',
      map: [
        '###########',
        '#P#.#u#.#p#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#L...8....#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#.#.#.#.#.#',
        '#n..###...#',
        '###########',
      ],
    },
    {
      name: '钟塔 · 钟摆', chapter: 0, tower: 'bell',
      tip: '钟面是两圈：外圈走分，内圈走时。轴心空着，楼梯架在十二点。',
      map: [
        '###########',
        '#k.......P#',
        '#.###.###.#',
        '#.#a.u..#.#',
        '#.#.###.#.#',
        '#.#.###.#.#',
        '#.#.###.#.#',
        '#.#..b..#.#',
        '#.#######.#',
        '#w...n...g#',
        '###########',
      ],
    },
    {
      name: '钟塔 · 齿室', chapter: 0, tower: 'bell',
      tip: '红门开在两点钟。门后是钟摆，门这边是停住的秒针。',
      map: [
        '###########',
        '#..L......#',
        '#.#####r#.#',
        '#.#....u#.#',
        '#.#.###.#.#',
        '#.#.###.#.#',
        '#.#.###.#.#',
        '#.#P.w..#.#',
        '#.#######.#',
        '#w...nM..g#',
        '###########',
      ],
    },
    {
      name: '钟塔 · 第三枚齿', chapter: 0, tower: 'bell', boss: '9', ambient: 'boss',
      tip: '钟停了。齿站在轴心上，替那根不动的指针守着十二点。',
      map: [
        '###########',
        '#.###u###.#',
        '#.###.###.#',
        '#.#P.9..#.#',
        '#.#.###.#.#',
        '#.#.###.#.#',
        '#.#.###.#.#',
        '#.#..p..#.#',
        '#.###.###.#',
        '#L...n....#',
        '###########',
      ],
    },
  ];

  // 四章结构：每章三层、章末一 Boss；Boss 站在上楼唯一的路上。
  // 2026-11-27 21:2x（自检第 6 面 · 死数据）：这里原有四段 `blurb` 章首短文，**从加进 data.js 那天起零引用**
  // （全库找不到一处读 `.blurb`），而章首真正上屏的是 story.js 的 `ch2`/`ch3`/`ch4` 对白，同一件事讲得更完整。
  // 其中第一章那段还把公主写成了「名册上第九道刻痕」，与墨妖「名册上你的名字，三天前就写好了 / 第九个」直接打架
  // ——一段不上屏的错文本，比没有更糟：下一个人照它写台词就会把人数错。已删，并立闸门（code-test：章节字段都得有人读）。
  const chapters = [
    {
      id: 1, title: '第一章 · 刻痕', theme: '规矩与计数', from: 1, to: 3, boss: 'N', bossFloor: 3,
      color: '#e8c46a', accent: 'rgba(232,196,106,0.20)',
    },
    {
      id: 2, title: '第二章 · 明塔', theme: '真相与代价', from: 4, to: 6, boss: 'Z', bossFloor: 6,
      color: '#ff9f6b', accent: 'rgba(255,159,107,0.20)',
    },
    {
      id: 3, title: '第三章 · 塔脊', theme: '被删掉的六层', from: 7, to: 9, boss: 'Y', bossFloor: 9,
      color: '#9fd8ff', accent: 'rgba(159,216,255,0.20)',
    },
    {
      id: 4, title: '第四章 · 无名', theme: '名字的重量', from: 10, to: 12, boss: 'U', bossFloor: 12,
      color: '#b9a4ff', accent: 'rgba(185,164,255,0.20)',
    },
  ];

  // 开局三路 + 五条助力（2026-11-26 用户定稿）：
  // ① 开局三路免费、难度递增、通关额外 ✦ 也递增——越难走，塔记得越深。
  // ② 另外五条是「用 ✦ 买下的助力」，永久可选；它们让路好走，所以**不再额外给 ✦**
  //    （否则「又强又赚」会盖过挑战路，三路的取舍就没了）。
  // ③ 三路的难度只由一个数控制（dmgMul＝怪物伤害乘区），desc 里的百分比必须与它同源。
  // ④ `echo`＝结算页后日谈末尾那句回声，按走了哪条路取（2026-11-27 加练·叙事补）：
  //    此前「誓」这条母题全塔只有 NPC 有回音（story.js 守誓之盾那句「立过的誓，我守到了」是别人的誓），
  //    玩家开局十一秒做的那次选择在叙事上完全孤立。八条各一句、不许出现数字与百分比——
  //    数值一旦写进文案就会与 dmgMul / 回血比例漂，口径只许留在 `desc`（code-test 有断言守着）。
  const vows = {
    none: {
      name: '不立誓', emoji: '○', tag: '无誓', tier: 't-normal', accent: '#9fb6d8', path: true, diff: 1,
      desc: '塔是什么样就什么样', reward: 2,
      echo: '你没立誓。塔不催人，它只把每一层摆在那儿。',
    },
    dmg10: {
      name: '利齿之誓', emoji: '🦷', tag: '利齿', tier: 't-fang', accent: '#d9925c', path: true, diff: 2, dmgMul: 1.1,
      desc: '塔里每只怪的伤害 +10%', reward: 6,
      echo: '你立过利齿：塔里的牙都更利，你照样往里走。',
    },
    dmg20: {
      name: '重压之誓', emoji: '🪨', tag: '重压', tier: 't-crush', accent: '#e0745e', path: true, diff: 3, dmgMul: 1.2,
      desc: '塔里每只怪的伤害 +20%', reward: 12,
      echo: '你立过重压：每一击都压实了，塔数着你挨过的。',
    },
    mercy: {
      name: '慈悲之誓', emoji: '🕊️', tag: '轻羽', tier: 't-easy', accent: '#7ec9a2',
      desc: '每上一层回复 12% 生命', reward: 0, ember: 6,
      echo: '你立过慈悲：每次上楼，伤口先替你收一寸。',
    },
    greed: {
      name: '贪婪之誓', emoji: '🪙', tag: '重金', tier: 't-hard', accent: '#e0b56a',
      desc: '击杀金币 +50%', reward: 0, ember: 14,
      echo: '你立过贪婪：塔的金子给得爽快，账记得也清楚。',
    },
    ascetic: {
      name: '苦行之誓', emoji: '🪵', tag: '苦行', tier: 't-ascetic', accent: '#c8a978',
      desc: '战斗经验 +40%', reward: 0, ember: 24,
      echo: '你立过苦行：别人捡钱的时候你在练，它看见了。',
    },
    guard: {
      name: '铁壁之誓', emoji: '🛡️', tag: '铁色', tier: 't-nightmare', accent: '#e07a6a',
      desc: '每场战斗承伤 −12%', reward: 0, ember: 36,
      echo: '你立过铁壁：每一场都少挨一点，攒成你站的地方。',
    },
    // 最贵的一条：四处刻痕各长一寸——四位锁匠倒下时，塔把你的名字刻得更深
    nameless: {
      name: '无名之誓', emoji: '🕳️', tag: '无名', tier: 't-abyss', accent: '#a99cf0',
      desc: '每击败一位锁匠：攻击/防御 +2、生命上限 +200，并回复 25% 生命', reward: 0, ember: 48,
      echo: '你立过无名：你把名字押上去，塔记着这笔押。',
    },
  };

  // 路遇：每局从池子里随机抽，踩到 '?' 才出现——这是「每局不一样」的主要来源
  const events = [
    {
      id: 'smith', tier: 'a', name: '流浪铁匠', emoji: '🔨',
      text: '铁匠把锤子架在石头上：「磨刃伤身。」他说完就不再开口。',
      options: [
        { label: '磨刃', tip: '攻击 +2，生命上限 −120', effect: { atk: 2, maxHp: -120 }, msg: '刃口亮了一线。你的手腕到现在还在抖。' },
        { label: '把旧铁卖他', tip: '金币 +120', effect: { gold: 120 }, msg: '他把你的旧铁收进袋里，没还价。' },
      ],
    },
    {
      id: 'drunk', tier: 'a', name: '醉汉', emoji: '🍺',
      text: '墙根坐着一个醉汉，酒壶递到你面前。',
      options: [
        { label: '喝一口', tip: '回复 18% 生命，防御 −1', effect: { healPct: 0.18, def: -1 }, msg: '烧得喉咙发疼，力气却回来一点。' },
        { label: '给他一枚金币', tip: '金币 −1，随他哼的歌回 8% 生命', effect: { gold: -1, healPct: 0.08 }, msg: '他哼了半支曲子。你居然听懂了。' },
        { label: '走开', tip: '什么也不发生', effect: {}, msg: '你绕过他，他没抬头。' },
      ],
    },
    {
      id: 'shrine', tier: 'a', name: '旧供桌', emoji: '🕯️',
      text: '供桌上的烛早就不点了，台上还摆着没烂完的干果。',
      options: [
        { label: '把干果吃了', tip: '生命上限 +160', effect: { maxHp: 160 }, msg: '甜得发苦，你却吃完了。' },
        { label: '连供盘一起拿走', tip: '金币 +90，防御 −1', effect: { gold: 90, def: -1 }, msg: '你没敢回头。' },
      ],
    },
    {
      id: 'veteran', tier: 'a', name: '独臂老兵', emoji: '🪖',
      text: '老兵靠在楼梯口。他只剩一条手臂，却还在磨盾。',
      options: [
        { label: '跟他学举盾', tip: '防御 +2，攻击 −1', effect: { def: 2, atk: -1 }, msg: '他没说名字，只教了你姿势。' },
        { label: '讨教格挡', tip: '学会格挡（撞怪时有战备罗盘就自动挡，承伤 −45%）；若已会，防御 +1', effect: { block: true, def: 1 }, msg: '「盾不是拿来硬扛的。」他抬了一下手臂——你学会了**格挡**。' },
        { label: '听他说完', tip: '回复 10% 生命', effect: { healPct: 0.1 }, msg: '你听了很久。他说的其实是另一座塔。' },
      ],
    },
    {
      id: 'herbalist', tier: 'a', name: '卖药的', emoji: '🌿',
      text: '她摊开一包草：「能救命的，也能卖钱的。」',
      options: [
        { label: '当场喝掉', tip: '回复 30% 生命', effect: { healPct: 0.3 }, msg: '苦得能看见星星。' },
        { label: '买一把红钥匙', tip: '金币 −130，红钥匙 +1', effect: { gold: -130, keys: { r: 1 } }, msg: '她把钥匙系在布条上递给你。' },
      ],
    },
    {
      id: 'carve', tier: 'a', name: '墙上的名字', emoji: '✍️',
      text: '这面墙上刻满了名字。最后一个刻到一半就停了。',
      options: [
        { label: '刻上自己的', tip: '通关余烬 +2', effect: { ember: 2 }, msg: '刻痕很浅，像怕被人看见。' },
        { label: '摸一摸就上楼', tip: '回复 8% 生命', effect: { healPct: 0.08 }, msg: '石头上还是温的。' },
      ],
    },
    {
      id: 'jug', tier: 'a', name: '漏水的陶罐', emoji: '🏺',
      text: '陶罐斜在台阶上，水从裂缝里一线一线地漏。罐底沉着几枚金币。',
      options: [
        { label: '倒掉水，摸罐底', tip: '金币 +110，生命 −5%', effect: { gold: 110, hpPct: -0.05 }, msg: '水凉得刺骨。金币黏着泥，你数了很久。' },
        { label: '就着裂缝喝一口', tip: '回复 20% 生命', effect: { healPct: 0.2 }, msg: '水有陶土味。喝完你才发现，裂缝那边也在渗。' },
      ],
    },
    {
      id: 'vent', tier: 'a', name: '墙里的风', emoji: '🌬️',
      text: '有一格砖是空的。凑近听，风从很深的地方上来，带着铁锈味。',
      options: [
        { label: '把手伸进去', tip: '金币 +130，生命 −7%', effect: { gold: 130, hpPct: -0.07 }, msg: '你摸到一把潮的金币，也摸到一层薄锈。' },
        { label: '按着砖缝听到底', tip: '攻击 +1，用掉这一层的格挡', effect: { atk: 1, useBlock: 1 }, msg: '风从很深的地方上来，一直在数着什么。你跟着数了一遍，出手的节奏忽然清楚了——可这一路你都贴着墙，两只手都没空去举盾。' },
      ],
    },
    // ---- 深层（第 4 层起）才有的事件：更狠，多是"换"而不是"给" ----
    {
      id: 'broker', tier: 'b', name: '赌命的商人', emoji: '🎩',
      text: '他掀开大衣，里面挂满别人的东西：「挑一件。价钱我们慢慢谈。」',
      options: [
        { label: '用一只手换', tip: '攻击 +3，防御 −1', effect: { atk: 3, def: -1 }, msg: '他把你的护腕收进内袋。' },
        { label: '花钱买平安', tip: '金币 −300，防御 +2', effect: { gold: -300, def: 2 }, msg: '他数钱的样子很认真。' },
        { label: '不换', tip: '什么也不发生', effect: {}, msg: '他耸耸肩，衣襟合上了。' },
      ],
    },
    {
      id: 'bridge', tier: 'b', name: '断桥', emoji: '🌉',
      text: '石桥断了一半，对面就是下一层。栏杆上还留着别人的手印。',
      options: [
        { label: '硬跳过去', tip: '生命 −10%，通关余烬 +2', effect: { hpPct: -0.1, ember: 2 }, msg: '你落地时膝盖一软，但过去了。' },
        { label: '绕远路', tip: '黄钥匙 −2', effect: { gold: 0, keys: { y: -2 } }, msg: '你绕了很远，鞋底磨薄了一层。' },
      ],
    },
    {
      id: 'prisoner', tier: 'b', name: '锁着的囚徒', emoji: '⛓️',
      text: '栅栏后面有人。他不喊救命，只是看着你腰上的钥匙。',
      options: [
        { label: '放他出来', tip: '黄钥匙 +2', effect: { keys: { y: 2 } }, msg: '他没道谢，把两把钥匙塞进你手里就走了。' },
        { label: '拿走他的东西', tip: '金币 +260，防御 −2', effect: { gold: 260, def: -2 }, msg: '他一直到你走远都没有出声。' },
      ],
    },
    {
      id: 'mirror', tier: 'b', name: '镜中的自己', emoji: '🪞',
      text: '镜子里的你比你先一步抬手。它看起来比你更熟悉这座塔。',
      options: [
        { label: '伸手碰它', tip: '攻击 +1、防御 +1，生命上限 −150', effect: { atk: 1, def: 1, maxHp: -150 }, msg: '镜子碎了。碎的那一半，比你轻。' },
        { label: '绕开', tip: '回复 8% 生命', effect: { healPct: 0.08 }, msg: '你从镜框边上挤过去。' },
      ],
    },
    {
      id: 'watch', tier: 'b', name: '守夜人', emoji: '🕯️',
      text: '他坐在台阶上守着一盏灯：「替我看一会儿。就一会儿。」',
      options: [
        { label: '替他守夜', tip: '回复 35% 生命', effect: { healPct: 0.35 }, msg: '你坐了很久。灯没灭，你也没睡。' },
        { label: '摇头上楼', tip: '生命 −60，通关余烬 +2', effect: { hp: -60, ember: 2 }, msg: '走出十几步，你听见灯灭了。' },
      ],
    },
    {
      id: 'crack', tier: 'b', name: '塔基的裂缝', emoji: '🕳️',
      text: '砖缝下面有东西在反光。伸手进去，能摸到不止一件。',
      options: [
        { label: '伸手进去', tip: '金币 +320，生命 −12%', effect: { gold: 320, hpPct: -0.12 }, msg: '你摸到一枚戒指，也摸到了别的东西。' },
        { label: '记下位置就走', tip: '通关余烬 +2', effect: { ember: 2 }, msg: '你在墙上刻了个记号。' },
      ],
    },
    {
      id: 'well', tier: 'b', name: '枯井', emoji: '🪣',
      text: '井口拿木板盖了一半，绳子还在，桶不见了。往下看，水面亮得像另一层楼。',
      options: [
        { label: '顺着绳子下去', tip: '金币 +380，生命 −14%', effect: { gold: 380, hpPct: -0.14 }, msg: '井底有别人掉下的东西。爬上来时你的手在抖。' },
        { label: '用黄钥匙把木板锁死', tip: '黄钥匙 −1，通关余烬 +3', effect: { keys: { y: -1 }, ember: 3 }, msg: '你把一把黄钥匙拧在盖板的铁环上。盖板落到底的声音在井里回了两遍——这一次，下面是封着的。' },
      ],
    },
    {
      id: 'scales', tier: 'b', name: '没人看的秤', emoji: '⚖️',
      text: '货摊空了，秤还立着。两个托盘一左一右：一边压着金币，一边压着块铁。秤杆是平的。',
      options: [
        { label: '拿走金币', tip: '金币 +260，防御 −1', effect: { gold: 260, def: -1 }, msg: '金币离盘那一瞬，秤砸了下来。你护甲上多了一道口子。' },
        { label: '拿走那块铁', tip: '防御 +2', effect: { def: 2 }, msg: '铁很凉。你把它塞进护甲夹层，正好卡住。' },
        { label: '两边都不动', tip: '回复 12% 生命', effect: { healPct: 0.12 }, msg: '你把手收回来。走的时候，秤还是平的。' },
      ],
    },
    // ---- 锁梁（第 7 层起）才有的事件：这里的东西都跟「名字」和「时间」有关 ----
    {
      id: 'bell', tier: 'c', name: '断钟', emoji: '🔔',
      text: '钟舌掉在你脚边，断口是新的。钟还挂着，像一个张着嘴的人。',
      options: [
        { label: '敲一下', tip: '生命 −8%，通关余烬 +3', effect: { hpPct: -0.08, ember: 3 }, msg: '钟声没有传出去。它在你胸腔里响。' },
        { label: '把钟舌带走', tip: '金币 +280，防御 −2', effect: { gold: 280, def: -2 }, msg: '铜很沉。你走了两步，听见钟自己响了一下。' },
      ],
    },
    {
      id: 'names', tier: 'c', name: '第七个名字', emoji: '✍️',
      text: '墙上空着一格，石灰还是新的。旁边放着半截粉笔。',
      options: [
        { label: '刻一个假名', tip: '防御 +2，生命上限 −120', effect: { def: 2, maxHp: -120 }, msg: '你刻了一个谁也不是的名字。墙没有反应。' },
        { label: '什么也不刻', tip: '回复 12% 生命', effect: { healPct: 0.12 }, msg: '你把粉笔放回原处，指尖白了一层。' },
      ],
    },
    {
      id: 'debt', tier: 'c', name: '秦权的欠条', emoji: '📜',
      text: '一张欠条压在砖下，落款是「川」。金额那一栏空着，像故意留给后来的人。',
      options: [
        { label: '替他还上', tip: '金币 −400，攻击 +3', effect: { gold: -400, atk: 3 }, msg: '你把金币压在欠条上。风把它们一起吹走了。' },
        { label: '把欠条烧掉', tip: '通关余烬 +3', effect: { ember: 3 }, msg: '纸烧得很快。你听见楼上有人叹了口气。' },
      ],
    },
    {
      id: 'lantern', tier: 'c', name: '提灯僧的灯', emoji: '🏮',
      text: '提灯僧坐在台阶上，灯里的火比他人还高。他把灯递过来，没说话。',
      options: [
        { label: '接过来', tip: '生命上限 +200，生命 −10%', effect: { maxHp: 200, hpPct: -0.1 }, msg: '灯很烫。你的影子在墙上多留了一会儿。' },
        { label: '替他吹灭', tip: '回复 40% 生命', effect: { healPct: 0.4 }, msg: '灯灭的一瞬，他的肩膀塌了下去，像终于睡着了。' },
      ],
    },
    {
      id: 'chisel', tier: 'c', name: '桌上的刻刀', emoji: '🪶',
      text: '刻刀摆在桌上，刀刃朝着门。刀柄上缠着六圈旧布，每一圈都写着一个名字。',
      options: [
        { label: '拿起来', tip: '攻击 +4，防御 −2', effect: { atk: 4, def: -2 }, msg: '刀比看上去重。你握住它时，六圈布同时松了一点。' },
        { label: '放回原处', tip: '通关余烬 +3', effect: { ember: 3 }, msg: '你把刀摆正，刀刃仍然朝着门。' },
      ],
    },
    {
      id: 'ledger2', tier: 'c', name: '名册的残页', emoji: '📄',
      text: '一页名册卡在锁梁的砖缝里，纸很白。上面列着九个名字，最后一个被墨涂掉了。',
      options: [
        { label: '读出声', tip: '通关余烬 +4，生命 −60', effect: { ember: 4, hp: -60 }, msg: '读到第八个，风停了一拍。第九个你没敢念。' },
        { label: '把残页叠好收起', tip: '金币 +300', effect: { gold: 300 }, msg: '纸很轻，比三百枚金币还轻。' },
      ],
    },
    {
      id: 'clockwork', tier: 'c', name: '钟的心脏', emoji: '⚙️',
      text: '一整箱齿轮堆在墙角，每只都停在同一格。箱子上写着：余弦十年，勿动。',
      options: [
        { label: '拨快一格', tip: '攻击 +2，防御 +2，生命 −10%', effect: { atk: 2, def: 2, hpPct: -0.1 }, msg: '齿轮咬合的声音从脚底传上来。塔比刚才年轻了一点。' },
        { label: '依着字条放下', tip: '回复 25% 生命', effect: { healPct: 0.25 }, msg: '你松开手。箱盖合上时，有一只齿轮自己转了半圈。' },
      ],
    },
    {
      id: 'mirror2', tier: 'c', name: '第六面镜子', emoji: '🪞',
      text: '六面镜子靠墙立着，前五面都蒙着布。第六面干净得能照出你身后的楼梯。',
      options: [
        { label: '掀开第一面', tip: '攻击 +3，生命上限 −180', effect: { atk: 3, maxHp: -180 }, msg: '镜子里的你不肯跟你一起抬手。你们对视了一会儿。' },
        { label: '把布重新盖好', tip: '防御 +3', effect: { def: 3 }, msg: '布落下的声音很轻。玻璃后面有人松了口气。' },
      ],
    },
  ];

  // 价格：repeat 商「每次买完下一次更贵」（step = 涨价幅度），_once 商（盾谱/镜/灯芯）固定价
  // atk/def 20、药 6、钥匙 4/8——买得越多单份越贵，逼中后期把钱花在刀刃上
  // 货架按层分级（minFloor）：秤走一步，货跟一步——低层不摆你用不起的高级货
  const shop = [
    { id: 'key', name: '黄钥匙', emoji: '🔑', price: 20, step: 4, key: 'y' },
    { id: 'rkey', name: '红钥匙', emoji: '🗝️', price: 45, step: 8, key: 'r' },
    { id: 'potion', name: '红药水', emoji: '🧪', price: 30, step: 6, hp: 160 },
    { id: 'atk', name: '力量训练', emoji: '🗡️', price: 60, step: 20, atk: 2 },
    { id: 'def', name: '护甲强化', emoji: '🛡️', price: 60, step: 20, def: 2 },
    { id: 'blockbook', name: '半部盾谱', emoji: '📖', price: 150, block: true, once: true },
    // 战备罗盘（2026-11-28）：撞怪不再每场弹面板，战前决策收成「右侧一个开关」。
    // 这件货就是开关的钥匙——160 金，第 3 层起上架（第一个货摊就摆出来，让玩家看见这条路）。
    // 它不授予格挡：没学盾谱的人买了也只会白打，买后的提示条会当场说明（见 main.js 的 buy 分支）。
    { id: 'tactic', name: '战备罗盘', emoji: '🧭', price: 160, relic: 'tactic', once: true, minFloor: 3 },
    { id: 'ember', name: '余烬灯芯', emoji: '🔥', price: 120, relic: 'ember', once: true },
    // 窥探之镜：既是道具也是遗物（relic: 'scout'）——2026-11-17 把它从祭坛池里摘掉时留了话
    // 「仍可在秤那里买到」，但只挂了 codex 没挂 relic，于是图鉴第 11 格永远是 ○（分母算它、途径不存在）。
    // 现在买它就是「拿到无名之镜」这一件遗物：图鉴可达、顶栏有 chip，数值仍只有情报一项。
    { id: 'codex', name: '窥探之镜', emoji: '🔮', price: 100, codex: true, relic: 'scout', once: true },
    { id: 'bigpotion', name: '蓝药水', emoji: '💧', price: 70, step: 10, hp: 420, minFloor: 8 },
    { id: 'holywater', name: '圣水', emoji: '🍶', price: 150, step: 20, hp: 900, minFloor: 11 },
    { id: 'heartshard', name: '塔心碎片', emoji: '🩷', price: 260, heartShard: true, once: true, minFloor: 13 },
  ];

  return { LEGEND, PALETTE, kindColor, TRAITS, monsters, items, relics, altarPool, rings, ringPools, levelExp, floors, chapters, towers, towerOf, floorNo, progressNo, depthText, vows, events, shop };
})();
