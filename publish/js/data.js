// TowerMates · 魔塔 —— 游戏数据（v0.4）
// 所有数值都在这里改，改完刷新页面生效。
// 地图 9×15（竖屏长方形，2026-11-30），图例见下方 LEGEND。剧情文本在 story.js，立绘在 portraits.js。

window.GAME_DATA = (function () {
  const LEGEND = {
    '#': '墙', '.': '地面', '@': '起点',
    u: '上楼', n: '下楼',
    y: '黄门', r: '红门',
    p: '红药水', P: '大血瓶', s: '铁剑', d: '铁盾', m: '力量宝石',
    a: '精钢剑', b: '秘银甲', c: '魂晶', h: '圣水',
    k: '黄钥匙', L: '红钥匙', $: '金币', M: '商人', T: '公主', J: '工匠手记',
    O: '守誓之盾', S: '断裂佩剑', X: '八个人的行李', K: '塔心石', '?': '路遇', Q: '层阶之钥', j: '半部盾谱', v: '盾谱·后半', o: '一袋金币',
    '!': '塔的碑文', '&': '精灵', x: '暗墙', f: '红宝石', l: '蓝宝石',
    '{': '锈壳', '}': '锈牙', ',': '灰烬僧', ':': '灰壳', ';': '炉爪',
    '[': '钟壳', ']': '钟妖僧', '^': '齿轮人', '_': '发条犬',
    '`': '铁蜂', '%': '石俑', '+': '刻痕兽', '-': '香灰僧', '=': '碑犬', '*': '锁鼠',
  };

  // 剧情 NPC（2026-11-30）：地图上的 `&` 只是占位，她在哪一格、说完话退到哪一格，
  // 以这张表为准——引擎 / 渲染 / 探针都读同一份，别在别处再抄一遍坐标。
  // at 是道心（挡住唯一通路）；说完话她**离场**（引擎清掉这一格），不再挪进 aside 墙缝——
  // 2026-12-08 用户报障「说完就潜进墙里」。aside 只留作 check 验「让开后通路真通」的锚点。
  const npcs = [
    {
      // 2026-12-08 用户：「把老人都换成精灵」——教学人就是精灵本人（第六位工匠的一点冷光）：
      // 可见、跟着主人公走、给指点，**没有战斗能力**——八十年上不去，只能陪一个能走到顶的人。
      // 这也是「精灵能讲怪的血攻防」的设定依据：他跟在身边看得到，但他打不了，动手的永远是玩家。
      // 键名保留 sister* / id weiluo 不改：老档 flags / 量具锚点全认这套名字，换名会让老档的「已让路」作废。
      id: 'weiluo', floor: 0, ch: '&', name: '精灵',
      // 2026-12-08 照搬经典魔塔后重锚：第 1 层的单行道是「底行 → 右列 → 顶行」的 U 形，
      // (9,8) 是右列走廊的割点（把该格当墙后 n 到不了 u）；(9,7) 是他身后的墙缝凹龛。
      at: [9, 8], aside: [9, 7], flag: 'sisterTalk',
      story: 'sisterTalk', again: 'sisterAgain',
    },
  ];
  const npcOn = (fi) => npcs.find((n) => n.floor === fi) || null;

  // 「残血」只有一个阈值（2026-12-12 17:0x）：血条脉动 / 立绘转 sad / 状态句「快撑不住了」
  // 都读它，画布暗角与基石之环的判据也读它。此前是 HUD 30%、暗角 25%、基石按 maxHp 各写各的——
  // 12-11 取消生命上限后分母缩了（血能到 maxHp 的好几倍），五处一起变成哑的：
  // 血条永远满格、暗角永远不亮、基石之环一次都不触发。
  const hpLowShare = 0.3;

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
    // ================================================================
    // 四塔数值（2026-12-11 难度重做）
    //
    // 旧表的问题（sim 实测：全程总承伤 46、终局 100% 满血、碑魔打人 0 点）：
    // 全图宝石/经验/物价一套数，玩家攻防指数跑赢怪线性 → 三层之后零伤无敌。
    // 新口径：**每座塔自带一条完整曲线**——玩家入场强度、宝石与训练预算、
    // 怪的攻防与血都按「该塔入口 → 出口」配，塔与塔之间靠印记（+1~+3）衔接。
    // 设计律不变：hp = 回合数 × 每击伤害；防过玩家攻 = 零伤；小整数、可心算。
    //
    // 各塔预算（全拾取口径，sim 复核）：
    //   锈塔  入场 1/1/10   → 出场 ≈35/24/25（宝石 +20/+20、训练 +9、Lv5）
    //   灰塔  入场 32/22/30 → 出场 ≈79/62/55（宝石 +34/+34、训练 +6、Lv6-7）
    //   钟塔  入场 75/58/58 → 出场 ≈130/112/95（宝石 +50/+50、训练 +5、Lv9）
    //   主塔  入场 128/108/100 → 出场 ≈200/178/200（宝石 +70/+70、训练 +4、Lv11）
    // 跨塔复用的同族怪（` ^ ] _）按塔缩放，见文件末尾 TOWER_TUNING / applyTowerStats。
    // ================================================================

    // ---- 锈塔（1–5 层）｜教学：每一场都能心算 ----
    // 锈鼠 = 猎犬兼偷袭者（first）：第 1 层教「先攻」。hp4 = 2 回合 × 每击 2。
    t: { name: '锈鼠', emoji: '🐀', hp: 4, atk: 2, def: 0, gold: 1, exp: 1, kind: '兽', trait: 'first' },
    // 铁屑虫 = 猎犬：攻高防低，加攻到 4 一回合解决。
    i: { name: '铁屑虫', emoji: '🐛', hp: 8, atk: 3, def: 0, gold: 2, exp: 1, kind: '异' },
    // ---- 锈塔第 3–5 层的「同族强化种」（2026-12-12 路 A · 每层换新怪）----
    // 病根：同一种怪跨层被按下限抬到 10 倍血（锈鼠 4→43），玩家在棋盘上看到的是**同一个图标**，
    // 撞上去却「打不过」——图标和数值对不上。不是数值错，是**图标管了太多层**。
    // 处置：锈塔后段换两只同族新面孔（名字 / 图标 / 数值三样一起换），跨度被切成两段：
    //   第 1–2 层：锈鼠 4→15 血、铁屑虫 8→16 血（教学期，认脸用）
    //   第 3–5 层：噬铁鼠 27→43 血、锯屑虫 28→44 血（另一个名字，另一个造型）
    // 数值仍由 `monAt` 的按层下限补齐——这里写的是「没被补齐时」的底子，也是图鉴里那一行。
    '0': { name: '噬铁鼠', emoji: '🐀', hp: 12, atk: 6, def: 0, gold: 2, exp: 2, kind: '兽', trait: 'first' },
    '~': { name: '锯屑虫', emoji: '🐛', hp: 16, atk: 7, def: 0, gold: 3, exp: 2, kind: '异' },
    // 咬铁 = 甲虫：防 5 是第一堵墙——攻不到 6 打不动；防到 4 就零伤。
    // 赏钱给它多 1（2026-12-12）：它是这一层唯一「先吃你的攻」的怪，同样的层深下，
    // 打它比打铁屑虫多花一两个回合——钱得跟着代价走，不能两种怪一个价。
    z: { name: '咬铁', emoji: '⚙️', hp: 12, atk: 4, def: 5, gold: 3, exp: 2, kind: '构' },
    // 锈壳 = 石像（solid）：回合数就是代价，血 6 = 磨 6 回合。
    '{': { name: '锈壳', emoji: '🦀', hp: 6, atk: 3, def: 6, gold: 2, exp: 2, kind: '构', trait: 'solid' },
    // 锈牙 = 拳手（double）：只在灰塔后段出现（11–13 层，玩家 ≈55/45）。
    // 血 70 = 2 回合 × 35；连击每击 ≈12，硬打亏半管血，能绕就绕。
    '}': { name: '锈牙', emoji: '🦷', hp: 70, atk: 52, def: 10, gold: 4, exp: 3, kind: '兽', trait: 'double' },

    // ---- 灰塔（6–13 层）｜第一座「要算账」的塔：def 墙与法师首次出现 ----
    // 灰蛾 = 猎犬兼偷袭者：入场期每只 ≈4 伤。
    e: { name: '灰蛾', emoji: '🪰', hp: 10, atk: 26, def: 2, gold: 2, exp: 2, kind: '异', trait: 'first' },
    // 炉壳 = 甲虫：防 14，攻 30 以下打它就是磨；防堆过 26 零伤。
    q: { name: '炉壳', emoji: '🪨', hp: 30, atk: 26, def: 14, gold: 2, exp: 2, kind: '构' },
    // 灰烬僧 = 法师（magic）：无视防御，每击固定 12——只能速杀。
    ',': { name: '灰烬僧', emoji: '🧙', hp: 55, atk: 12, def: 8, gold: 3, exp: 3, kind: '亡', trait: 'magic' },
    // 灰壳 = 石像（solid）：时间成本，血 12 = 12 回合。
    ':': { name: '灰壳', emoji: '🪹', hp: 12, atk: 12, def: 12, gold: 2, exp: 2, kind: '构', trait: 'solid' },
    // 炉爪 = 拳手（double）：末段两层的重怪，每场 ≈28 伤，绕是正解。
    ';': { name: '炉爪', emoji: '🔥', hp: 110, atk: 60, def: 16, gold: 5, exp: 3, kind: '异', trait: 'double' },

    // ---- 钟塔（14–26 层）｜玩家 ≈75/58 → 130/112：规划塔 ----
    // 摆锤 = 猎犬：血 70 = 2 回合，每击 ≈12。
    w: { name: '摆锤', emoji: '⚖️', hp: 70, atk: 70, def: 12, gold: 3, exp: 4, kind: '构' },
    // 停摆鸦 = 偷袭者（first）：一回合定输赢，残血别碰。
    g: { name: '停摆鸦', emoji: '🐦', hp: 60, atk: 66, def: 4, gold: 3, exp: 4, kind: '亡', trait: 'first' },
    // 钟壳 = 甲虫：防 30，零伤线在防 50。
    '[': { name: '钟壳', emoji: '🔔', hp: 90, atk: 50, def: 30, gold: 4, exp: 4, kind: '构' },
    // 钟妖僧 = 法师（bell 基准值；主塔另有缩放，见 applyTowerStats）。
    ']': { name: '钟妖僧', emoji: '🕰️', hp: 130, atk: 20, def: 26, gold: 5, exp: 5, kind: '亡', trait: 'magic' },
    // 齿轮人 = 石像（solid）：血 10 = 磨 10 回合，防 60 高到没意义——它考的是「值不值这点经验」。
    '^': { name: '齿轮人', emoji: '🔩', hp: 10, atk: 48, def: 60, gold: 4, exp: 4, kind: '构', trait: 'solid' },
    // 发条犬 = 拳手（double）：血 250 = 4 回合 × 62，连击每击 ≈20——硬打亏两成血，末段两层才出现。
    '_': { name: '发条犬', emoji: '🐕‍🦺', hp: 250, atk: 80, def: 36, gold: 6, exp: 5, kind: '构', trait: 'double' },
    // 铁蜂 = 猎犬（bell 基准值；主塔另有缩放）。
    '`': { name: '铁蜂', emoji: '🐝', hp: 40, atk: 64, def: 0, gold: 3, exp: 3, kind: '异', trait: 'first' },

    // ---- 无名塔（27–46 层）｜玩家 ≈128/108 → 200/178：终局塔 ----
    // 同族四只在主塔的缩放值收在 applyTowerStats（钟塔/主塔一份表两套数）；
    // 这里写的是钟塔基准，图鉴在主塔打开时看到的就是缩放后的数。
    // 石俑 = 石像（solid）：血 12、防 110——纯时间成本。
    '%': { name: '石俑', emoji: '🗿', hp: 7, atk: 8, def: 16, gold: 4, exp: 3, kind: '构', trait: 'solid', deep: true },
    // 刻痕兽 = 甲虫（血极厚）：5 回合 × 52，每击 ≈10。
    '+': { name: '刻痕兽', emoji: '🪵', hp: 260, atk: 118, def: 70, gold: 6, exp: 6, kind: '兽', deep: true },
    // 香灰僧 = 法师：每击固定 16、4 击 ≈64，血 220 要磨 5 回合——速杀或绕开。
    '-': { name: '香灰僧', emoji: '📿', hp: 220, atk: 3, def: 23, gold: 6, exp: 5, kind: '亡', trait: 'magic', deep: true },
    // 碑犬 = 拳手（double）：当前地图未落砖，数值留档（roster 兜底用）。
    // 碑犬 = 拳手（double）：2026-12-11 落砖（41 窄廊 (1,4) / 45 暗厅 (8,9)，均支路非割点）。
    // 数值对齐主塔后段曲线（玩家 ≈190/170）：hp 420 = 5 回合 × 每击 84（out = atk−108 = 82~130，
    // 取 200 攻 → 92/击，4 刀 368 < 420 ≤ 5 刀 ✓ 心算口径）；连击 per = 96×1.7 ≈ 164，
    // 一场挨 4 击 ≈ 653 —— 血池 200 扛不住，**打不过就绕**（拳手线的终局款）。
    '=': { name: '碑犬', emoji: '🐺', hp: 420, atk: 96, def: 108, gold: 6, exp: 5, kind: '兽', trait: 'double', deep: true },
    // 锁鼠 = 偷袭者（first）：一回合 ≈19 伤，残血清场前先看它。
    '*': { name: '锁鼠', emoji: '🐀', hp: 20, atk: 11, def: 3, gold: 3, exp: 3, kind: '兽', trait: 'first', deep: true },
    A: { name: '蝙蝠', emoji: '🦇', hp: 2, atk: 2, def: 0, gold: 1, exp: 1, kind: '兽', trait: 'first' },
    B: { name: '史莱姆', emoji: '🦠', hp: 4, atk: 2, def: 0, gold: 1, exp: 1, kind: '异' },
    C: { name: '骷髅兵', emoji: '💀', hp: 6, atk: 4, def: 1, gold: 1, exp: 1, kind: '亡' },
    D: { name: '僵尸', emoji: '🧟', hp: 7, atk: 5, def: 1, gold: 1, exp: 1, kind: '亡' },
    E: { name: '石像鬼', emoji: '🗿', hp: 10, atk: 6, def: 2, gold: 2, exp: 2, kind: '构' },
    W: { name: '怨灵', emoji: '👻', hp: 6, atk: 4, def: 1, gold: 2, exp: 2, kind: '亡', trait: 'magic' },
    F: { name: '狼人', emoji: '🐺', hp: 13, atk: 5, def: 2, gold: 3, exp: 2, kind: '兽', trait: 'double' },
    H: { name: '骷髅队长', emoji: '🪖', hp: 17, atk: 8, def: 2, gold: 4, exp: 3, kind: '亡' },
    V: { name: '吸血鬼', emoji: '🧛', hp: 18, atk: 8, def: 2, gold: 4, exp: 3, kind: '亡' },
    I: { name: '锈犬', emoji: '🐕', hp: 20, atk: 7, def: 0, gold: 2, exp: 2, kind: '兽', trait: 'first', deep: true },
    R: { name: '提灯僧', emoji: '🏮', hp: 24, atk: 10, def: 3, gold: 6, exp: 6, kind: '亡', deep: true },
    1: { name: '空甲', emoji: '🛡️', hp: 44, atk: 21, def: 27, gold: 6, exp: 5, kind: '构', deep: true },
    2: { name: '锁虫', emoji: '🪱', hp: 20, atk: 10, def: 5, gold: 3, exp: 2, kind: '异', deep: true },
    3: { name: '无面者', emoji: '👤', hp: 26, atk: 3, def: 15, gold: 4, exp: 4, kind: '魂', trait: 'magic', deep: true },
    4: { name: '灰烬祭司', emoji: '🧙', hp: 51, atk: 22, def: 31, gold: 6, exp: 5, kind: '亡', trait: 'first', deep: true },
    5: { name: '锈王', emoji: '👑', hp: 116, atk: 26, def: 34, gold: 6, exp: 5, kind: '兽', trait: 'double', deep: true },
    6: { name: '守名人', emoji: '🗿', hp: 10, atk: 24, def: 63, gold: 6, exp: 5, kind: '构', trait: 'solid', deep: true },

    // ---- 章节 Boss：每位守一道锁，也守着上楼的唯一一条路 ----
    // 命名（2026-11-28）：name 是塔给的「活计名」（锁上的称呼，战斗面板/图鉴尾部用它），
    // title 开头补真名——玩家在开打前就知道锁里是谁，打完他才会用自己的名字说话。
    N: {
      name: '墨妖', emoji: '📖', hp: 130, atk: 62, def: 46, gold: 18, exp: 14, boss: true, kind: '锁',
      title: '抄名的 · 第二位工匠 · 名册之锁', story: 'bossYan', after: 'afterYan', chapter: 1,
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
      name: '魔王', emoji: '🐉', hp: 220, atk: 138, def: 73, gold: 24, exp: 18, boss: true, kind: '锁',
      title: '守炉的 · 第一位工匠 · 炉心之锁', story: 'bossJu', after: 'afterJu', chapter: 2,
      defeat: '魔王散成六盏灯，一层一层落了下去。',
      midLines: [
        { title: '第二道锁 · 裂', text: '魔王：别把我想成一道门。门后面还有东西。' },
        { title: '第二道锁 · 锈', text: '魔王：锈是从名字开始的。先是笔迹，然后是人。' },
        { title: '第三道锁 · 塔心', text: '魔王：再近一点，你就看得见她的名字了。' },
        { title: '第三道锁 · 放手', text: '魔王：别替我难过。我只是先一步被用完了。' },
      ],
    },
    Y: {
      name: '钟妖', emoji: '🔔', hp: 330, atk: 122, def: 96, gold: 30, exp: 22, boss: true, kind: '锁',
      title: '看钟的 · 第四位工匠 · 时辰之锁', story: 'bossDuo', after: 'afterDuo', chapter: 3,
      defeat: '钟声停了。整座塔安静得能听见灰尘落下。',
      midLines: [
        { title: '第二声 · 钟', text: '钟妖：钟响第二声，镇上就该点灯了。' },
        { title: '第二声 · 数', text: '钟妖：我数过。每一次，都比上一次短一点。' },
        { title: '第三声 · 停', text: '钟妖：你听——停了。八十年第一次停。' },
        { title: '第三声 · 债', text: '钟妖：钟可以停。欠下的那些年，不会自己回来。' },
      ],
    },
    U: {
      name: '碑魔', emoji: '🪶', hp: 560, atk: 172, def: 150, gold: 40, exp: 28, boss: true, kind: '锁',
      title: '刻碑的 · 第五位工匠 · 无名之锁', story: 'bossHeng', after: 'afterHeng', chapter: 4, finalBoss: true,
      defeat: '刻刀落在桌上。刀刃还是朝着门。',
      midLines: [
        { title: '第二刀 · 深', text: '碑魔：刻深一点。八十年就磨平了。' },
        { title: '第二刀 · 空', text: '碑魔：那一笔停了八十年。我每天替它擦一次灰。' },
        { title: '第三刀 · 名', text: '碑魔：最后一行，你打算写谁？' },
        { title: '第三刀 · 交', text: '碑魔：刀快，石头软。难的从来不是刻，是选。' },
      ],
    },
    // ---- 三道门：主塔外围三座矮塔的守门兽（2026-11-28 多塔结构） ----
    // 它们不是工匠，是那三座矮塔的门。打倒一个，主塔的锁就松一分。
    // 数值只服务各自那座矮塔（塔内独立成长，不带进下一座塔）。
    // 2026-12-11：守门兽 = 出塔前的最后一道账。锈齿考「血换钥匙的取舍」，
    // 灰齿防 48 是全塔第一堵硬墙（裸誓 ≈0 伤过关不可能，逼训练取舍），
    // 钟齿 280/112/88 考「钟塔末段攻防和有没有凑到 200」。
    7: {
      // **2026-12-11 19:5x**：60/26/16 → 45/22/14。玩家打完第 5 层小怪约剩 23 血（血池 52），
      // 原值要 7 回合 × 8 伤 = 56 ⇒ 必死；现值 5 回合 × 4 伤 = 20，剩 3 血出门——
      // 章末仍是最紧的一笔账，但「血换钥匙的取舍」有了可算的答案。
      name: '锈齿', emoji: '⚙️', hp: 40, atk: 21, def: 14, gold: 20, exp: 14, boss: true, kind: '构',
      tower: 'rust', title: '锈塔 · 第一座 · 啮合', epithet: '啮合', story: 'bossRust', after: 'afterRust',
      defeat: '锈齿散成一地铁锈。门框空着，风穿过去。',
      midLines: [
        { title: '第二座 · 合上', text: '锈齿：你听——上面的锁，一直在磨。' },
        { title: '第二座 · 铁腥', text: '锈齿：这层楼的铁，都是从我身上掉下去的。' },
        { title: '第三座 · 松', text: '锈齿：磨穿了，我就散了。别停。' },
        { title: '第三座 · 空开', text: '锈齿：我开了八十年，一次也没放谁过去。' },
      ],
    },
    8: {
      name: '灰齿', emoji: '🕳️', hp: 64, atk: 45, def: 37, gold: 24, exp: 18, boss: true, kind: '亡',
      tower: 'ash', title: '灰塔 · 第二座 · 余温', epithet: '余温', story: 'bossAsh', after: 'afterAsh',
      defeat: '灰齿塌成一捧冷灰。灰里有一枚没烧完的钥匙。',
      midLines: [
        { title: '第二座 · 余温', text: '灰齿：这里烧过一场。没人记得烧的是什么。' },
        { title: '第二座 · 炉底', text: '灰齿：炉底压着七个人的字。字都化了。' },
        { title: '第三座 · 冷', text: '灰齿：灰是烧完的名字。你也有一个。' },
        { title: '第三座 · 吹散', text: '灰齿：别替我收。风会替我收。' },
      ],
    },
    9: {
      name: '钟齿', emoji: '⏱️', hp: 280, atk: 112, def: 88, gold: 28, exp: 22, boss: true, kind: '异',
      tower: 'bell', title: '钟塔 · 第三座 · 停摆', epithet: '停摆', story: 'bossBell', after: 'afterBell',
      defeat: '钟齿裂开，里面是一圈停住的秒针。',
      midLines: [
        { title: '第二座 · 慢', text: '钟齿：你的心跳比进来时快了一格。' },
        { title: '第二座 · 数', text: '钟齿：一、二、三。你走到第三座了。' },
        { title: '第三座 · 停', text: '钟齿：三道锁都开了。上面在等你。' },
        { title: '第三座 · 让', text: '钟齿：我不拦你。我只是想看看，你上不上得去。' },
      ],
    },
    G: { name: '精灵', emoji: '🕯️', hp: 3, atk: 0, def: 1, gold: 0, exp: 0, ghost: true, kind: '魂' },
  };

  // 怪物特性：决定「该加攻还是该加防」——图鉴、战斗面板、地图角标共用这一份
  const TRAITS = {
    first: { icon: '⚡', name: '先攻', tip: '开打前它先打你一下，残血时不能碰' },
    magic: { icon: '🔮', name: '魔攻', tip: '无视你的防御——加防没用，只能加攻速杀' },
    double: { icon: '🗡️', name: '连击', tip: '每回合打两下，第二下只有七成力——每一点防御的收益依然很高' },
    solid: { icon: '🛡️', name: '坚固', tip: '它的防御视为你的攻击 −1，只能靠加防硬扛' },
  };

  const items = {
    // 三档血瓶（2026-12-12 用户：「加生命值的瓶子一个蓝一个绿，应该都是红的才对」）：
    // 棋盘上三档都走 render.js 的 drawPotion（同一只红瓶，靠大小/液面/金饰带分档）；
    // 这里的 emoji 只服务货架、拾取提示这类**文字位**——一律血红滴 🩸，
    // 「加血＝红」这句直觉不再被 🧪 的蓝绿试管和 🍾 的绿香槟瓶打散。
    p: { name: '红药水', emoji: '🩸', type: 'hp', value: 3 },
    P: { name: '大血瓶', emoji: '🩸', type: 'hp', value: 6 },
    h: { name: '圣水', emoji: '🩸', type: 'hp', value: 10 },
    s: { name: '铁剑', emoji: '🗡️', type: 'atk', value: 1 },
    d: { name: '铁盾', emoji: '🛡️', type: 'def', value: 1 },
    a: { name: '精钢剑', emoji: '🗡️', type: 'atk', value: 2 },
    b: { name: '秘银甲', emoji: '🛡️', type: 'def', value: 2 },
    m: { name: '力量宝石', emoji: '💎', type: 'both', value: 1 },
    c: { name: '魂晶', emoji: '💠', type: 'both', value: 2 },
    // 红宝石 / 蓝宝石（2026-12-03 宝石经济）：经典魔塔的「加攻 / 加防」分家。
    // 没有这两颗，「先加攻还是先加防」从来不是一个问题——力量宝石两头都加，等于没得选。
    // 红宝石只在「踩到某只怪的临界」时值得拿；蓝宝石只在「堆过某只怪的攻」时值得拿。
    // 这是每层都能做的决定：先吃哪颗、留哪颗。
    // 2026-12-11 难度重做：宝石固定 +1（原 +2）。全图宝石总量没变，
    // 收缩的是**玩家成长的斜率**——旧表玩家比怪跑得快，三层后无敌；
    // 新表怪按各塔曲线配，+1/+2 的取舍恢复「踩临界」的意义（+2 档留给 m/c 两块双加砖）。
    f: { name: '红宝石', emoji: '🔴', type: 'atk', value: 1 },
    l: { name: '蓝宝石', emoji: '🔵', type: 'def', value: 1 },
    k: { name: '黄钥匙', emoji: '🔑', type: 'key', key: 'y' },
    L: { name: '红钥匙', emoji: '🔑', type: 'key', key: 'r' },  // 2026-12-08 用户「🗝️ 是黑色的」：emoji 无红钥匙，改 🔑 靠 UI 红色区分（地图像素 sprite 已重画大红）
    J: { name: '工匠手记', emoji: '📜', type: 'story', flag: 'journal', story: 'journal' },
    // 遗物：一次性、永久生效，构成每局的取舍
    O: { name: '守誓之盾', emoji: '🛡️', type: 'relic', relic: 'ward', story: 'wardLore' },
    S: { name: '断裂佩剑', emoji: '🗡️', type: 'relic', relic: 'edge', story: 'eighthSword' },
    K: { name: '塔心石', emoji: '💗', type: 'heart' },
    Q: { name: '层阶之钥', emoji: '🗝️', type: 'relic', relic: 'gate', story: 'gateLore' },
    j: { name: '半部盾谱', emoji: '📖', type: 'block', story: 'blockLore' },
    v: { name: '盾谱·后半', emoji: '📕', type: 'block2', story: 'blockLore2' },
    o: { name: '一袋金币', emoji: '💰', type: 'gold', value: 10, story: 'coinBagLore' },
  };

  // 遗物说明（HUD / 设置页 / 结算都用它）
  const relics = {
    // from = 图鉴里的获取途径（追收集用；不参与任何数值）
    // `at` = 那块砖的字符，`from` 由它在**哪一层**现算（见文件末尾「图鉴来路现算」）。
    // 2026-12-01 14:5x 之前这里写死的是**进度号**（跨塔可比 1..46），却和塔名排在同一行——
    // 「钟塔 · 回声（第 21 层）」读起来像钟塔有 21 层（实际 13 层），「无名塔 · 锁芯（第 46 层）」
    // 更把玩家指到一座只有 20 层的塔的第 46 层。G-14 ⑪：两种刻度不许同行。
    // 2026-12-11 用户「遗物可以叠加」：`stack: true` 的遗物可以**重复拿**，每拿一次算一层，
    // 效果按层数现算（引擎 `relicCount`）。口径一律**加法**、不用连乘——玩家要能心算：
    //   盾 −12%/层（封顶 −60%）· 刃 +2 攻/层 · 烬 2% 血/层 · 铁腕 +1 攻防/层
    //   · 账本 −25%/层（封顶 −75%）· 灯油 +2 血/级/层 · 十字架 +50%/层 · 金币 +100%/层
    // desc 写的都是**一层**的量（卡面另写「已有 N 层」）。两种写法并存，各有各的理由：
    //   ①只写一层做什么（`攻击 +1、防御 +1` / `商店价格 −25%`）——层数是同类相加，玩家加得出来；
    //   ②写明「每层再 +N」（`旧十字架` / `幸运金币`）——这两件是**倍率**（×1.5、×2），
    //     只写一层会让第 3 层的人按 ×1.5 算伤害，差的那半层正是它值钱的地方。
    // （2026-12-12 13:0x 更正：原注释写「desc 里不出现『每层』两个字」是一句假的全称判断——
    //   十字架与金币两条当时就写着「每层再…」。）
    // 没有 stack 的四件（镜 / 心 / 钥 / 盘）只有「有 / 没有」两态，拿第二次仍然拒绝。
    //
    // 承伤乘区（2026-12-11 改可叠之后）＝ `max(takeFloor, 1 − takeStep × 层数)`，
    // 引擎实战 / 引擎预估 / sim 三处都从这两个数现算——**别再加回 takeMul**：
    // 那是个只有一层时才成立的定值，留着就会有人拿它去乘第 2 层（−22.6% ≠ 玩家算的 −24%）。
    ward: { name: '守誓之盾', emoji: '🛡️', short: '盾', desc: '每场战斗承伤 −12%', takeStep: 0.12, takeFloor: 0.4, stack: true, at: 'O', tail: ' · 回声 · 柱后的盾' },
    edge: { name: '断刃之锋', emoji: '🗡️', short: '刃', desc: '攻击 +2（拾取时结算）', stack: true, at: 'S', tail: ' · 第一道锁 · 锁前的断剑' },
    ember: { name: '余烬灯芯', emoji: '🔥', short: '烬', desc: '每次击杀回复 2% 生命（至少 4）', stack: true },
    // 前八位勇者留下的行李：地图上每一处 `X` 都是一个三选一堆
    steel: { name: '鸦的铁腕', emoji: '🦾', short: '腕', desc: '攻击 +1、防御 +1', stack: true, at: 'X' },
    // 账本的步长与下限（2026-12-12 00:0x 从 `priceOf` 的内联字面量搬上来）：
    // 卡面要写「已 2/3 层」就得知道封顶在第几层，而封顶必须由这两个数推——
    // 一份写引擎、一份写卡面，改一处另一处就开始说谎。
    thrift: { name: '川的账本', emoji: '📒', short: '账', desc: '商店价格 −25%', priceStep: 0.25, priceFloor: 0.25, stack: true, at: 'X' },
    vigor: { name: '岩的灯油', emoji: '🏺', short: '油', desc: '每次升级额外 +2 生命', stack: true, at: 'X' },
    // desc 说的必须是「拿到之后你多了什么」——旧的「直接获得窥探之镜」在玩家手里已经是镜子时
    // 读起来是个循环（它就是那面镜子）。
    // 2026-11-18 03:5x 更正：上一条改口写成「地图上标出预计伤害」，也是假话——地图上什么都不画
    // （`render.js` 里没有任何伤害数字），真实效果是**解锁怪物图鉴面板**（顶栏 🔮，逐只列 HP/攻/防/
    // 特性/预计掉血/边际），而且点顶栏那面镜子也会直接翻开它。这一次写的是能力本身。
    // 长度守商店货架副标题的单行预算（98px @360）：这行字直接进 .si-tip，
    // 写长一点就会被省略号吃掉——「每只怪的」四个字 2026-11-18 实测把这条断言顶红。
    scout: { name: '无名之镜', emoji: '🔍', short: '镜', desc: '解锁怪物图鉴' },
    heart: { name: '塔心石', emoji: '💗', short: '心', desc: '生命 +3（带走时结算）', at: 'K', tail: ' · 锁芯 · 三盏灯中央' },
    gate: { name: '层阶之钥', emoji: '🗝️', short: '钥', desc: '在走过的楼层间跳；头一次还能往前开一层，代价是那层两件最好的东西被封住', at: 'Q', tail: ' · 外圈 · 长柄旧钥匙' },
    cross: { name: '旧十字架', emoji: '✝️', short: '架', desc: '对亡灵类（骷髅、僵尸、怨灵、吸血鬼…）伤害 ×1.5；每层再 +0.5', stack: true, at: 'X' },
    coin: { name: '幸运金币', emoji: '🪙', short: '币', desc: '战斗获得的金币 ×2；每层再 +1 倍', stack: true, at: 'X' },
    // 2026-11-28：撞怪不再每场弹「选打法」的面板（用户要求），战前决策收成右侧一个开关。
    // 这件神器就是那个开关的钥匙：没买＝白打，买了＝撞怪时自动挑最省血的打法（见 View.autoPickTactic）。
    // desc 要说明「要学过格挡才有得挡」——不然没拿盾谱的人会以为买了没效果。
    tactic: { name: '战备罗盘', emoji: '🧭', short: '盘', desc: '撞怪自动挡：用格挡省血' },
  };

  // 叠层封顶：这件东西最多叠到第几层还**有用**（0 = 不封顶）。
  // 2026-12-12 00:0x：封顶此前只活在 `Math.max(下限, …)` 里，卡面照旧写「已 3 层 · 再拿一层」，
  // 祭坛也照旧把第 4 本账本摆上来——玩家白拿一件，还以为商店更便宜了（错值/体验，中）。
  // 封顶**由效果本身推**（1 − 步长×层 触到下限的那一层），不另立一个 cap 常量：
  // 两个数一旦分家，改步长的人会不知不觉让卡面说谎（「价格也是刻度」同族，这次是「上限也是刻度」）。
  // 哨兵 1e-9：0.6/0.12 在浮点里是 5.000000000000001，ceil 会翻成 6，把第 6 层错判成「还能叠」。
  const relicLayerMax = (id) => {
    const r = relics[id] || {};
    const fromCap = (step, floor) => (step > 0 ? Math.ceil((1 - floor) / step - 1e-9) : 0);
    if (r.takeStep) return fromCap(r.takeStep, r.takeFloor);      // 守誓之盾 −12%/层 · 封顶 −60% ⇒ 5 层
    if (r.priceStep) return fromCap(r.priceStep, r.priceFloor);   // 川的账本 −25%/层 · 封顶 −75% ⇒ 3 层
    return 0;                                                     // 刃/烬/腕/油/架/币：叠多少给多少
  };

  // 祭坛的可选池（不含剧情固定的守誓之盾/断刃之锋）
  // 祭坛三选一：每个位置都得能改变这一局。窥探之镜（商店 10 金）不配占这个位——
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
    coin:     { cat: 'resource', name: '铜币之环', emoji: '🪙', short: '币', chapter: 1, desc: '立刻获得 20 金币' },
    keyring:  { cat: 'resource', name: '钥匙之环', emoji: '🔑', short: '钥', chapter: 1, desc: '立刻获得 2 黄钥匙、1 红钥匙' },

    parry:    { cat: 'rule', name: '断刃之环', emoji: '🗡️', short: '断', chapter: 2, desc: '格挡时承伤 ×0.45（原 ×0.55）' },
    cinder:   { cat: 'heal', name: '灰烬之环', emoji: '🔥', short: '灰', chapter: 2, desc: '每次击杀回复 0.7% 生命（至少 2）' },
    thrift2:  { cat: 'rule', name: '账期之环', emoji: '📉', short: '账', chapter: 2, desc: '商店价格再 −25%' },
    vitality: { cat: 'heal', name: '灯油之环', emoji: '🏺', short: '油', chapter: 2, desc: '生命 +3' },

    bell:     { cat: 'rule', name: '停钟之环', emoji: '🔔', short: '钟', chapter: 3, desc: 'Boss 战承伤 −15%' },
    stair:    { cat: 'heal', name: '回廊之环', emoji: '🪜', short: '廊', chapter: 3, desc: '每上一层额外回复 4% 生命' },
    scope:    { cat: 'info', name: '明镜之环', emoji: '🔮', short: '明', chapter: 3, desc: '顶栏显示本层还剩几只怪' },
    hour:     { cat: 'ember', name: '时辰之环', emoji: '⏳', short: '辰', chapter: 3, desc: '通关额外 +2 余烬；20 分钟内通关再 +2' },

    seventh:  { cat: 'ember', name: '第七格之环', emoji: '✍️', short: '格', chapter: 4, desc: '名字刻得更深：通关额外 +3 余烬；本局一次没回头（没重来本层）再 +3' },
    chisel:   { cat: 'ember', name: '刻刀之环', emoji: '🪶', short: '刀', chapter: 4, desc: '通关额外 +4 余烬' },
    heart:    { cat: 'rule', name: '塔心之环', emoji: '💗', short: '心', chapter: 4, desc: '带走塔心石多 +2 生命；放下再多 +3 余烬' },
    oath:     { cat: 'ember', name: '守誓之环', emoji: '📿', short: '誓', chapter: 4, desc: '通关额外 +3 余烬；带着誓约通关再 +2' },

    // ---- 扩容池（P-3）：每章 4→6 枚，每局抽 3，同一条锁配出不同的构筑 ----
    pace:     { cat: 'ember', name: '更漏之环', emoji: '⏱️', short: '漏', chapter: 1, desc: '通关额外 +2 余烬' },
    ward2:    { cat: 'rule', name: '旧誓之环', emoji: '💫', short: '誓', chapter: 1, desc: '每场战斗承伤 −6%' },

    ash:      { cat: 'ember', name: '拾柴之环', emoji: '🪵', short: '柴', chapter: 2, desc: '每击败 10 只怪额外 +1 余烬，每击败一位锁匠再 +1' },
    scout2:   { cat: 'info', name: '窥探之环', emoji: '👁️', short: '窥', chapter: 2, desc: '立刻获得窥探之镜；顶栏常驻显示本层还剩几件东西没捡' },

    ledger2:  { cat: 'ember', name: '墨账之环', emoji: '📓', short: '墨', chapter: 3, desc: '每击败 10 只怪额外 +1 余烬，且击杀金币 +15%' },
    vitality2:{ cat: 'heal', name: '深井之环', emoji: '💧', short: '井', chapter: 3, desc: '生命 +3' },

    coin2:    { cat: 'resource', name: '夜市之环', emoji: '🪙', short: '市', chapter: 4, desc: '立刻获得 30 金币' },
    lamp2:    { cat: 'heal', name: '长明之环', emoji: '🕯️', short: '明', chapter: 4, desc: '每上一层回复 4% 生命' },

    // ---- 扩容池（每章 6→7，组合数 20→35）：只改资源与信息，不碰攻防 ----
    ration:   { cat: 'rule', name: '干粮之环', emoji: '🍞', short: '粮', chapter: 1, desc: '所有药水回复量 +30%' },
    bargain:  { cat: 'rule', name: '秤砣之环', emoji: '⚖️', short: '秤', chapter: 2, desc: '钥匙价目 −50%' },
    compass:  { cat: 'info', name: '罗盘之环', emoji: '🧭', short: '盘', chapter: 3, desc: '顶栏显示本层还剩几件东西没捡' },
    signature:{ cat: 'ember', name: '落款之环', emoji: '🖊️', short: '款', chapter: 4, desc: '图鉴每新收录 1 件，通关额外 +1 余烬（最多 5）' },

    // ---- 第二轮扩容（每章 7→8，组合数 35→56）：同样只改资源与规则，不碰攻防 ----
    tally:    { cat: 'resource', name: '刻痕之环', emoji: '🪢', short: '痕', chapter: 1, desc: '每击败 8 只怪，额外交给你一把黄钥匙' },
    toll:     { cat: 'resource', name: '过路之环', emoji: '🎫', short: '路', chapter: 2, desc: '每次路遇结算后，额外获得 4 金币' },
    tome:     { cat: 'resource', name: '名录之环', emoji: '📜', short: '录', chapter: 3, desc: '每击败一位章节锁匠，额外得到一把黄钥匙' },
    quill:    { cat: 'ember', name: '落笔之环', emoji: '🪶', short: '笔', chapter: 4, desc: '通关额外 +2 余烬；剩的金币每 10 再 +1（最多 6）' },

    // ---- 第三轮扩容（每章 8→9，组合数 56→84）：避开已有 24 种效果，只补新维度 ----
    notch:    { cat: 'resource', name: '刻数之环', emoji: '🗓', short: '数', chapter: 1, desc: '每走 100 步，额外获得 2 金币' },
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
    spare:    { cat: 'rule', name: '惜挡之环', emoji: '✋', short: '惜', chapter: 1, desc: '一整层没动用格挡，上楼时 +9 金币' },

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

  // ---------- 塔群：一座主塔 + 三座矮塔（2026-11-28 多塔结构） ----------
  // 镇上人只看得见最高的那座。走到塔基才看见，主塔脚下还立着三座矮塔——
  // 它们就是三座矮塔的门。新手按 order 一座一座走，四座全通才算走完这一趟。
  //
  // 结构约定（改这里之前先读三条）：
  //   ① floors 数组仍是扁平索引：0–12 是主塔（原 12+1 层不动），13–21 是三座矮塔。
  //      矮塔接在数组末尾是为了保住主塔的全部硬编码索引（candle、章节、锁芯）。
  //   ② 每座矮塔 3 层、独立成长：进塔时属性回到 start，通关只带走一枚「印记」。
  //      印记 = 攻/防/上限的固定小加成，累加进下一座塔（包括主塔）的起始值。
  //      名字别跟结算的「塔印」混：塔印是 sealOf 的四档评价（粗印/留名/守灯/无痕），
  //      印记是三座矮塔各一的成长印（锈印/灰印/钟印）。2026-11-28 前两者都叫「塔印」，
  //      结果同一屏里两个刻度的东西共用一个词。
  //   ③ 塔内层号从 1 数；总进度号 progressNo = (order-1)*3 + 塔内层号。
  const towers = [
    {
      id: 'rust', order: 1, name: '锈塔', kicker: '第一座 · 铁锈',
      theme: '第一课：走、打、捡、算', color: '#c8a978', accent: 'rgba(200,169,120,0.20)',
      // 塔的皮肤（2026-11-28 主题轮）：棋盘上的墙 / 地 / 火光 / 地纹全按这一份走。
      paint: {
        wall: 'iron', floor: ['#2c1e14', '#241a12'], lamp: [255, 156, 78],
        // 地纹 'rivet'（2026-12-12 20:2x，原 'gear'）：齿轮是「同心圆 + 齿」，圆心钉在棋盘正中，
        // 一层一拓扑 ⇒ 半个圆压在墙后，剩几段孤弧横穿中庭，用户原话「像法阵，很奇怪」。
        // 换成散在格子里的铆钉：没有圆心，读起来只是铁板接缝，不是地上画了个圈。
        motif: 'rivet', motifColor: 'rgba(255, 170, 100, 0.18)', overlay: 'rgba(255, 140, 70, 0.05)',
      },
      // 5 层。2026-11-29 四塔重排：锈塔从 3 层扩到 5 层，教学从「三拍」拉成「五拍」——
      // 1 层先捡再打、2 层看血、3 层钥匙开主路、4 层花钱、5 层见门。
      // 层数按 5 / 8 / 13 / 20 递增，越往上越深：这是玩家能感觉到的「塔在长」。
      // mul = 本塔经济乘区（2026-12-11）：物价、药水回复、金币袋全按它缩放——
      // 引擎 priceOf / potionHeal / pickup 三处读它，sim 同读。
      floors: [0, 1, 2, 3, 4], boss: '7', scene: 'gate', mul: 1,
      // 2026-12-08 用户：「一登场就满血，出门却必经血包、又肯定喝不了——很奇怪」。
      // 开局带 2 点微伤：血包不再是摆设，第一瓶红药（+4）真的喝得掉一半；
      // 塔内换塔仍是整血重来（那是「新的一座塔」的仪式感，不是出门第一步）。
      // **2026-12-11 19:5x 血池 10→22、攻 1→2**（用户「难度加大」）：10 血 × 1 攻是
      // 「必挨 4 次、只能掉 10 伤」的死约束 ⇒ 怪的 atk 被锁在 2 ⇒ 玩家一升防就永久无敌。
      // 血厚 + 攻 2（每只小怪 2–3 回合）才让「怪的 atk 高于你的 def」成立，伤害才有意义。
      start: { hp: 22, maxHp: 22, atk: 2, def: 1 },
      // 新手塔的经验按 ×2.5 结算：让「每 2~3 只怪升一级」的节奏在 5 层里走完
      // （塔内独立成长，这个乘区不出这座塔）。
      expMul: 2.5,
      enter: 'towerRust', clear: 'clearRust',
      mark: { id: 'rust', name: '锈印', emoji: '⚙️', atk: 1, def: 1, maxHp: 2, desc: '下一座塔起始：攻 +1 / 防 +1 / 生命 +2' },
    },
    {
      id: 'ash', order: 2, name: '灰塔', kicker: '第二座 · 冷灰',
      theme: '烧掉的名字', color: '#b9a4a0', accent: 'rgba(185,164,160,0.20)',
      paint: {
        wall: 'soot', floor: ['#1d1a1f', '#181519'], lamp: [255, 118, 92],
        motif: 'grate', motifColor: 'rgba(214, 196, 200, 0.13)', overlay: 'rgba(196, 140, 120, 0.045)',
      },
      // 8 层。第一座「要算账」的塔：商店变成必需品，红门第一次出现，
      // 两条路只能选一条的题从这一塔开始每层都有。
      floors: [5, 6, 7, 8, 9, 10, 11, 12], boss: '8', scene: 'namewall', mul: 3,
      // 2026-12-11 难度重做：灰塔是第一座「要算账」的塔。入场 32/22/30（锈塔出口 30/20/28
      // + 锈印 2/2/2），怪带 def 墙与法师，裸誓到这里会真实卡住——卡住就回锈塔立更重的誓。
      start: { hp: 70, maxHp: 72, atk: 32, def: 22 },
      expMul: 1.5,
      enter: 'towerAsh', clear: 'clearAsh',
      mark: { id: 'ash', name: '灰印', emoji: '🕳️', atk: 2, def: 2, maxHp: 4, desc: '下一座塔起始：攻 +2 / 防 +2 / 生命 +4' },
    },
    {
      id: 'bell', order: 3, name: '钟塔', kicker: '第三座 · 停摆',
      theme: '停住的秒针', color: '#9fd8ff', accent: 'rgba(159,216,255,0.20)',
      paint: {
        wall: 'cut', floor: ['#111a24', '#0d151d'], lamp: [148, 214, 236],
        motif: 'clock', motifColor: 'rgba(150, 205, 235, 0.3)', overlay: 'rgba(120, 190, 235, 0.05)',
      },
      // 13 层。全塔最长的一座矮塔，用来教「规划」：双环、红门、螺旋、
      // 封死一条入口的小屋——每层一道「怎么走才不亏」的题。
      floors: [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25], boss: '9', scene: 'bell', mul: 8,
      // 2026-12-11 难度重做：钟塔入场 75/58/58（灰塔出口 ≈73/56/54 + 灰印），出塔要 ≈130。
      start: { hp: 80, maxHp: 82, atk: 75, def: 58 },
      expMul: 1,
      enter: 'towerBell', clear: 'clearBell',
      mark: { id: 'bell', name: '钟印', emoji: '⏱️', atk: 3, def: 3, maxHp: 10, desc: '下一座塔起始：攻 +3 / 防 +3 / 生命 +10' },
    },
    {
      id: 'main', order: 4, name: '无名塔', kicker: '主塔 · 锁芯', main: true,
      theme: '名字的重量', color: '#e8c46a', accent: 'rgba(232,196,106,0.20)',
      // 20 层 = 19 层塔身 + 第 20 层锁芯。四道锁开在 5 / 10 / 15 / 19，
      // 每段 5 层；最后一段 4 层，短一格是故意的——决战前不该再有一整层的缓冲。
      floors: [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45],
      boss: 'U', scene: 'gate', mul: 14,
      // 2026-12-11 难度重做：主塔入场 128/108/100（钟塔出口 ≈126/106/98 + 钟印 2/2/2），
      // 接经典 MT8-23 的硬段；` ^ ] _ 四只钟塔同族怪在本塔走 TOWER_TUNING 缩放值。
      start: { hp: 100, maxHp: 102, atk: 128, def: 108 },
    },
  ];
  const towerOf = (floor) => towers.find((t) => t.floors.indexOf(floor) >= 0) || towers[towers.length - 1];

  // ---------- 跨塔同族怪的塔级缩放（2026-12-11 难度重做） ----------
  // ` ^ ] _（铁蜂/齿轮人/钟妖僧/发条犬）在钟塔与主塔都落砖，但数值必须两套：
  // 钟塔值对接钟塔曲线，主塔值对接主塔曲线（≈血×3 / 攻×1.9 / 防×2.2，取整到 5）。
  // **不能把缩放值写回 monsters 表**——同一只怪两座塔共用一份对象，后落位的塔会覆盖
  // 先落位的塔（实测 ^ 被写成主塔的 30/90/130，钟塔第 11 层直接卡死）。
  // 所以表里存钟塔基准，读取走 monAt(ch, floor)：引擎 predict / 图鉴 / sim 都走这一个入口。
  const TOWER_TUNING = {
    '`': { main: { hp: 120, atk: 120, def: 0 } },
    '^': { main: { hp: 30, atk: 90, def: 130 } },
    ']': { main: { hp: 390, atk: 38, def: 57 } },
    '_': { main: { hp: 630, atk: 122, def: 66 } },
  };
  // ---------- 塔内层段（2026-12-11 19:5x 用户报「拿完第二层道具，后面好几层连带第一层都无伤」） ----------
  // 病根：玩家 def 每层涨 3–4（宝石 + 升级），而同一只怪的 atk 是**一辈子一个值**——
  // 锈鼠 atk 2，玩家 def 到 2 就永远免疫。全图实测 84% 的战斗零伤（42 层里 39 层超标）。
  //
  // 处置：**按层给一个「玩家 def 基准」，怪 atk 设下限 = 基准 + FLOOR_ATK_GAP**。
  // 为什么是下限而不是逐怪定值：
  //   · 一只怪一辈子一个 atk，但它会在 5–20 层里反复出现；逐层给每只怪定值要写 200 多个数，
  //     且每次动玩家成长就得全表重标（实测自动生成会把跨塔复用怪写成 atk 235 这种荒谬值）。
  //   · 下限只做一件事——「不许比玩家当层的防御还软」。原本就够狠的怪（锈牙 52、钟齿 112）不动，
  //     该软的怪（锈鼠 2、灰蛾 26）自动抬到「每击至少 2 伤」。玩家看到的永远是那一层的真值。
  // 基准由 sim 实测标定（该层结束时玩家的 def），改玩家成长/道具后重跑 sim 重标这张表。
  // **2026-12-12 起全塔生效**（原先只在锈塔开，见 monAt 里那段）：后半塔 24 层「零伤怪过半」
  // 就是只开锈塔的代价——钟塔怪 atk 停在 12–80、玩家 def 76–96，守誓之盾的 −12% 永远是 0×0.88。
  // 排除两类：magic（僧——玩家 def 视作 0，抬它只会变酷刑）、boss（章末单独调，见各自注释）。
  const FLOOR_DEF_REF = [
    4, 8, 11, 14, 19,          // 锈塔 1–5
    23, 25, 28, 30, 31, 31, 34, 35,   // 灰塔 6–13
    63, 63, 65, 70, 70, 76, 79, 82, 84, 88, 89, 91, 96,   // 钟塔 14–26
    118, 120, 120, 123, 123, 124, 129, 129, 134, 136,    // 无名塔 27–36
    140, 141, 142, 142, 144, 146, 146, 149, 153, 155,    // 无名塔 37–46
  ];
  const FLOOR_ATK_GAP = 1;   // 每击至少 1 伤：够读出「这一场有代价」，不至于把每层变成血税
  // 前两层是教学期：玩家 atk 在这两层里从 2 涨到 12，任何「按层末 atk 定的血量」都会
  // 让起手第一只怪变成 10 回合的墙（实测锈鼠 21 血 / 攻 2 → 逐层卡死）。
  // 所以第 1 层整层豁免（atk 固定小下限 4、不设血量下限，让 1 回合秒杀照旧）。
  // 2026-12-12 更正：这段原先写「前两层」，常量却只有 1 —— 第 2 层于是被按层末 atk 补成 25 血 /
  // 9 攻的必死局（用户报「同图标的那只怪，上一层打得过、这层打不过」）。**注释与实现打架比没有注释更坏**：
  // 现在第 2 层起都有伤，但只用「进本层时」的 atk 标血量下限（见 monAt），不再制造墙。
  const FLOOR_TEACHING = 1;   // 只有第 1 层豁免
  // 第二条「零伤」的来源是**一刀秒**：普通怪「最后一击之前不挨打」⇒ 回合数 1 ⇒ hits 0 ⇒ 零伤。
  // 玩家 atk 涨到远超怪血时整层都是秒杀。所以血量也给一条下限：保证 2 回合（挨 1 下）。
  // 表是 sim 实测标定的「该层结束时玩家 atk」；**血量下限不读本层这一格，读上一格**
  // （= 进本层时的 atk，见 monAt 里 `FLOOR_ATK_REF[floor - 1]` 的理由）。
  const FLOOR_ATK_REF = [
    7, 12, 17, 21, 26,          // 锈塔 1–5
    33, 36, 41, 45, 49, 52, 56, 59,   // 灰塔 6–13
    82, 82, 85, 92, 92, 100, 112, 115, 120, 125, 129, 133, 139,   // 钟塔 14–26
    142, 147, 147, 153, 156, 158, 168, 168, 176, 182,    // 无名塔 27–36
    186, 191, 193, 193, 196, 198, 198, 202, 207, 210,    // 无名塔 37–46
  ];
  const FLOOR_MIN_ROUNDS = 2;   // 血量下限：至少 2 回合（挨 1 下）——再多会变成磨
  // 「这一层看到的这只怪」的数值：floor 传 0 基层索引；不确定时传当前层。
  // 没有 tuning 的怪（绝大多数）直接返回表值——返回的是 monsters[ch] 本体，调用方零改动。
  function monAt(ch, floor) {
    const m = monsters[ch];
    if (!m) return m;
    let v = m;
    const t = TOWER_TUNING[ch];
    if (t && floor != null) {
      const id = towerOf(floor).id;
      const patch = t[id] || t.bell;
      if (patch) v = Object.assign({}, m, patch);
    }
    // 排除三类（都不是「比防御」的怪）：
    //   · magic（僧）：玩家 def 视作 0，抬高 atk 只会变酷刑；
    //   · solid（石像/灰壳）：回合数恒等于它的 hp、每回合只掉 1 点——它考的是**你的攻**
    //     （打不动就白搭），不是你的防；给它抬 atk 会变成「12 回合 ×3 血」的处刑（实测灰塔 7 层一场 44 伤，直接卡死）；
    //   · boss：章末单独调（见各 Boss 的注释）。
    if (floor != null && !m.boss && (m.trait || '') !== 'magic' && (m.trait || '') !== 'solid') {
      // 基准取「**进本层时**」的玩家读数（= 上一层末），不是本层末。
      // 层末基准的代价 2026-12-12 实测到了（用户：「第二层右上角那个怪物跟第一层的怪物图标不是一样的吗，
      // 为什么数值还会不一样，他提示我打不过」）：锈鼠原表 4 血 / 4 攻，第 2 层被按「层末 atk 12」
      // 补成 25 血 / 9 攻；而玩家进第 2 层只有 atk 3、血 22 —— 9 回合、每回合掉 7，一场必死。
      // 玩家看到的是「同一只老鼠，上一层打得过、这一层打不过」。
      // 层末基准保证的是「这一层打到最后仍有伤」，代价是**刚进门那一刻撞墙**；教学塔里这个代价最贵。
      // 改成层初基准：进门那一刻你能算出这笔账，层内吃完宝石后这层变轻松（那是你挣来的）。
      // 两条下限刻意用**不同的基准**（2026-12-12 第二刀，实测标定）：
      //   · atk 下限读**层末 def**：你的防御在层内还会涨 2–20（宝石/升级），按层末标才保证
      //     「这一层打到最后一层仍有伤」；按层初标的后半层又会变回零伤（实测 34 层过半）。
      //     抬高 atk 不会让任何一场变成「打不过」——那只取决于你的攻 vs 怪的血/防。
      //   · 血量下限读**层初 atk**：这颗反着来。按层末 atk 标就是「刚进门被按层末的你标价」，
      //     第 2 层锈鼠 25 血 / 9 攻的必死局就是这么来的（见下面那段）。按层初标，进门那一刻
      //     的账能算清，层内吃完宝石后这层变轻松——那是你挣来的。
      const ref = FLOOR_DEF_REF[floor];
      // **全塔生效（2026-12-12 第二刀，用户「要做的」）**：此前只在锈塔开（`inRust = floor < 5`），
      // 理由是「抬 atk 会把打不过的怪变成墙、灰塔末层被封死」——那是个真账，但它换来的是
      // 后半塔整段**零伤**：钟塔后段怪 atk 12–80，玩家 def 76–96；无名塔 atk ≤122、def 118–155
      // ⇒ 46 层里 24 层「零伤怪占一半以上」，守誓之盾的 −12% 在那里永远是 0。
      // 现在全塔都按「进本层时的 def + 1」抬 atk：下限只抬「比你当层防御还软」的怪，
      // 原本够狠的不动。路线连通性由 `sim` / `gauntlet` 守（打不过的怪被当墙这件事会在这里现形）。
      const floorAtk = floor < FLOOR_TEACHING ? 4 : (ref != null ? ref + FLOOR_ATK_GAP : null);
      if (floorAtk != null && v.atk < floorAtk) v = Object.assign({}, v, { atk: floorAtk });
      // 血也一起补：光抬 atk 没用——玩家一刀秒的怪「最后一击前不挨打」，回合数 1 ⇒ hits 0 ⇒ 仍零伤。
      // 只补到 2 回合（挨 1 下），再多就把整层变成血税（实测 3 回合会让灰塔血池撑不住）。
      if (floor >= FLOOR_TEACHING) {
        const refA = FLOOR_ATK_REF[Math.max(0, floor - 1)];
        const out = refA != null ? refA - v.def : 0;
        if (out > 0) {
          // 下限之外再叠一点「原本的血厚」：同层两只怪若被同一个下限拉到同值，
          // 玩家就看不出谁强谁弱（code-test 的「每层能切出两档」正是守这个）。
          const minHp = out * FLOOR_MIN_ROUNDS + Math.min(4, Math.floor(m.hp / 4));
          if (v.hp < minHp) v = Object.assign({}, v, { hp: minHp });
        }
      }
    }
    // 赏钱跟着塔内纵深走（2026-12-12 用户「不同难度的怪物掉落的金币应该不同」）：
    // 加成写在这里，图鉴、战前卡、实战、sim 读的都是**同一个数**，不至于图鉴写 2 金、实掉 3 金。
    const gb = floor == null ? 0 : goldBonus(floor);
    if (gb) v = Object.assign({}, v, { gold: (v.gold || 0) + gb });
    return v;
  }

  const floorNo = (floor) => {
    const t = towerOf(floor);
    return floor - t.floors[0] + 1;
  };
  // 总进度号 = 前面所有塔的层数之和 + 塔内层号。四塔合计 46 层（5/8/13/20）。
  // 2026-11-29：此前写死 (order-1)*3，是三座 3 层矮塔时代的算法；层数一变就必须按累计算，
  // 否则榜、挑战码、影子勇者读到的是同一个错数。
  const progressNo = (floor) => {
    const t = towerOf(floor);
    let base = 0;
    for (const x of towers) { if (x === t) break; base += x.floors.length; }
    return base + floorNo(floor);
  };
  // 人话刻度（唯一一种）：「无名塔 第 4 层」。接**进度号**（1–46，榜/挑战码/影子勇者存的都是这套），
  // 吐的是玩家自己能在 HUD 上对上的那个数。HUD 写「第 4 层 · <楼层名>」，这里是「无名塔 第 4 层」——
  // 层号同一个（塔内）、名字只补一个塔名，玩家不需要做减法。
  const floorLabel = (p) => {
    // 取整是**必须**的（2026-12-03 03:5x）：`towerOf` 用 `floors.indexOf(floor)` 找塔，非整数一个都找不到
    // ⇒ 兜底成「最后一座塔」，于是 `floorLabel(3.7)` 吐出「无名塔 第 -22.3 层」（13.9 更离谱：换塔 + 负层）。
    // 手改挑战码能到这个入口（`decode` 自己已取整，但调用方不一定经过它）。
    const n = Math.floor(Number(p) || 0);
    if (n < 1) return '';
    const i = Math.min(n, progressNo(floors.length - 1)) - 1;
    return `${towerOf(i).name} 第 ${floorNo(i)} 层`;
  };
  // 0 基楼层下标 → 同一句人话。**2026-12-03 03:3x 收口**：此前吐「第 30 层 · 无名塔」（进度号 + 塔名），
  // 与 HUD 的「第 4 层」在同一屏并排出现——玩家刚在塔顶看到 4，结算页告诉他 30，读起来是两局。
  // 现在只走 floorLabel 这一份换算，depthText 只是一层「下标→进度号」的转接。
  // 非数字/负数一律空串：`NaN || 0` 会落成 0 →「锈塔 第 1 层」，那是**编**出来的数（同 G-14 ⑯
  // 「宁可少一个数，不编一个错的」）。调用方拿到空串会自己退回「塔里」之类的兜底词。
  const depthText = (floor) => {
    const i = Number(floor);
    if (!Number.isFinite(i) || i < 0) return '';
    return floorLabel(progressNo(Math.floor(i)));
  };

  // 「玩法」速查卡的正文。**所有会随塔图变动的数字都在这里现算**，不许再写回 index.html。
  // 理由：这张卡已经因同一类错过期两次——22 层改 46 层那次还写着「主塔 12 层、分四章、每章三层」；
  // 四塔落地那次还写着「三座矮塔各 3 层」「每座塔第 2 层有旧秤」「主塔商人在第 3、8 层」，
  // 而且把「战备罗盘」说成会替你格挡（罗盘只开战前面板，格挡要另学盾谱）。
  // 静态段落每改一次地图就要人工追一遍，漏一次就是教错操作——所以搬成派生函数。
  // 格挡比例不在这里写死：引擎的 BLOCK_BASE/BLOCK_BASE2/BLOCK_SPREAD 是唯一来源，
  // 由调用方（main.js / map-smoke.js）把数传进来，避免出现第二份 55/42。
  function howtoText(opt) {
    const o = opt || {};
    const pct = (x) => (typeof x === 'number' ? Math.round(x * 100) : null);
    const titles = (n) => (n === 2 ? '两' : n === 3 ? '三' : n === 4 ? '四' : n === 5 ? '五' : String(n));
    const has = (f, ch) => floors[f].map.join('').indexOf(ch) >= 0;
    const stallOf = (t) => t.floors.filter((f) => has(f, 'M')).map((f) => floorNo(f));
    const main = towers.filter((t) => t.main)[0] || towers[towers.length - 1];
    const gear = towers.filter((t) => !t.main);
    const bossKeys = Object.keys(monsters).filter((k) => monsters[k].boss && !monsters[k].ghost);
    const locks = main.floors.filter((f) => bossKeys.some((k) => has(f, k))).map((f) => floorNo(f));
    const deepKeys = Object.keys(monsters).filter((k) => monsters[k].deep);
    const deepAt = floors.findIndex((f) => deepKeys.some((k) => f.map.join('').indexOf(k) >= 0));
    // 锁芯是隐藏门那一层的**下一层**（hiddenGate 挂在第四道锁上，门后才是窄梯），
    // 别再按 hiddenGate 那一层取名——那一层叫「第四道锁」，会写成「通向隐藏层『第四道锁』」。
    const coreAt = (() => {
      const byName = floors.findIndex((f) => /锁芯$/.test(String(f.name || '').trim()));
      if (byName >= 0) return byName;
      const hg = floors.findIndex((f) => f.hiddenGate);
      return hg >= 0 ? hg + 1 : -1;
    })();
    const coreName = coreAt >= 0 ? String(floors[coreAt].name || '').split('·').pop().trim() : '';
    const b1 = pct(o.block), b2 = pct(o.block2), sp = pct(o.spread);

    const P = [];
    P.push('点远处自动寻路，触屏上在地图上滑一下走一格、连续滑动连走（电脑上也能用 WASD）。'
      + '撞上怪物即战斗，打不过会被拦住。钥匙开对应的门。');
    P.push(`山脊上并排${titles(towers.length)}座塔：${towers.map((t) => `${t.name} ${t.floors.length} 层`).join(' → ')}。`
      + '走通前一座塔，下一座的门才认你。'
      + `${gear.length ? `${titles(gear.length)}座矮塔里没有商人，只有他留下的一台旧秤（${gear.filter((t) => stallOf(t).length).map((t) => `${t.name}第 ${stallOf(t).join('、')} 层`).join('；')}），一台跟一台的货不一样，走到哪台看哪台的价目；药水与训练哪台都有。` : ''}`
      + '进下一座塔时攻防血与金币从头算，只有塔门留下的印记带得过去。');
    P.push(`${main.name} ${main.floors.length} 层，${titles(locks.length)}道锁在第 ${locks.join('、')} 层；`
      + `全开后，最后那道锁后面的窄梯通向隐藏层「${coreName || '锁芯'}」。`
      + (deepAt >= 0 ? `第 ${floorNo(deepAt)} 层起的怪是同族的深色变体——威胁类型不变，只是更硬。` : '')
      + `商人在第 ${stallOf(main).join('、')} 层。`);
    P.push(`每层有一次格挡（戴某枚锁环可以两次）：挡这一场，承伤压到 ${b1 != null ? b1 + '%' : '一半多一点'}`
      + `${b2 != null ? `；读到后半部盾谱再压到 ${b2}%` : ''}。`
      + `${sp != null ? `也可以把盾架开，护住这一层剩下的每一场（各 −${100 - sp}%），本层只剩一只怪时它不划算。` : ''}`
      + '格挡要在秤上买「半部盾谱」（矮塔的旧秤上也有——哪台摆着得自己看价目），或者跟路上的独臂老兵讨教。'
      + '秤上还有「战备罗盘」：买下后撞怪前会先摆出三种打法与各自的承伤，画面上那颗开关能随时关掉它。');
    P.push('开局立一条誓约改变整局规则——越难走的誓约，通关留下的余烬越多。'
      + '矮塔走通时，立的那条誓当场发一笔塔赏（越重的誓、越高的塔，赏得越多；每塔每誓只赏一次）。'
      + '打不动下一座塔时，回矮塔立条更重的誓，赏金够把账补上。'
      + '每道锁倒下都能从三枚锁环里挑一枚，锁环改写的是整局规则。'
      + '走到锁芯，塔心石周围会亮起你带下来的锁环。');
    return P.join('\n\n');
  }

  // 升到下一级所需经验（索引 = 当前等级-1）
  // 2026-11-28 重排前 8 级：原表 [10,24,42,64,92,125,165,205] 是 6 层短塔遗留值，
  // 而怪物经验按 12 层塔给（骷髅 6 / 僵尸 10 / 怨灵 16 / 狼人 24），导致前期每 1.3~1.7 只怪
  // 就跳一级（第 2 层 3 只骷髅连升 2 级、第 3 层墨妖一战跳 3 级），免费升级压过了金币取舍。
  // 新前段按「每级约 3~4 只当层怪」重排，增量 15/25/30/38/44/50/56/82 平滑递增；
  // Lv.10 起的 450/740/…/3060 一字未动 —— 后段是平衡验证过的锚点，且总封顶不变，
  // 所以终局等级不受影响，只是前期的等级「发放时点」后移、断崖（40→245）摊平。
  // 小数值世界（2026-12-04）：怪物经验 1–6，升级需求同步压到 3–245。
  // 曲线形状不变（前期 3~4 只一级，后期 6~8 只一级），只是把 4 位数的门槛收掉。
  const levelExp = [5, 12, 22, 35, 52, 72, 96, 124, 156, 192, 232, 276, 324, 376, 432, 492, 556, 624];
  // 每级成长（引擎与 sim 同读一份，别再各写一个 +3/+2/130）
  const growth = { atk: 1, def: 1, defEvery: 2, maxHp: 3 };

  // 盾谱后半的入场卡（2026-12-13 03:0x）：同一段话原先在 37–41 层各抄一份（5 份字面量），
  // 改一处就要改五处；抽成常量后「说法」只有一个源。40 层另给一句——那一层地图上
  // 除楼梯外只有一只守直路的怪、既无岔口也无秤，照念盾谱那段等于让它说一件这层没有的事。
  // 2026-12-13 06:0x：数字对齐面板——引擎 BLOCK_BASE 0.55 / BLOCK_BASE2 0.42，格挡卡与
  // 图鉴写的是 55% / 42%，而这句原写「从一半压到四成」（两个数都偏低，玩家会以为面板写错）。
  // 五成半 / 四成二 是同一句话的土说法，读得顺、数对得上。
  const TIP_BLADE2 = '第一道锁后面有一本盾谱的后半：格挡挨的打会从五成半减到四成二，卸掉的那部分还能化成经验。学会格挡的层数越多，这本后半越值钱——路上省下的每一滴血，都是决战前的底气。决战在最顶上，碑魔比前面四把锁加起来还硬。';
  const floors = [
    {
      // 经典 MT1 布局（照搬成型魔塔，数值重配；怪映射 greenSlime→t redSlime→t bat→t skeleton→t skeletonSoilder→i bluePriest→i blackSlime→i zombie→i）
      // 2026-12-08 用户报「开局就有一本书在旁边，点过去是老人」：出生 (6,11) 两步就是 j(7,10)，
      // 道心精灵却要 6 步——玩家先捡书听到讲解、后才见到说话的人。j 重锚到 (11,10)
      // （右上支路深处，路过 i 怪才拿得到，出生→书 10 步 > 出生→精灵 6 步），先见人、再捡书。
      name: '门厅', chapter: 1,
      tip: '这里的每一瓶血都有怪守着。',
      // 精灵 & 补种（单行道割点，npcs.at=[9,8] 同格）
      map: [
        '#############',
        '#u.kttt.....#',
        '###########.#',
        '#p.ty.#pkp#.#',
        '#ktf#.#pkp#.#',
        '##y##.###i#.#',
        '#ki.#.yitt#.#',
        '#l.k#.#####.#',
        '##y##....&..#',
        '#.i.##.###y##',
        '#p.k#...#kij#',
        '#pP.#.n.#...#',
        '#############',
      ],
    },
    {
      // 经典 MT2 布局（照搬成型魔塔，数值重配；怪映射 yellowKnight→t redKnight→i）
      name: '双厅', chapter: 1,
      tip: '两只耳朵都通，先走哪边、后走哪边，是把步数换成血还是把血换成宝石的第一道题。走错了就原路回去，门不会再长出来。',
      // 重复商人 1 处改金币袋（经典两商人卖不同货，本作单一货架）
      map: [
        '#############',
        '#n#.i.#flkL##',
        '#.#l#P#flkk##',
        '#.#k#k#flkt##',
        '#.#k#k####y##',
        '#.#.#...y..##',
        '#.#y##y##y###',
        '#......#.t.##',
        '#.#y##y#y#y##',
        '#.#k#Pp#.#.##',
        '#.#k#Pp#.#.##',
        '#u#f#Pp#M#P##',
        '#############',
      ],
    },
    {
      // 经典 MT3 布局（照搬成型魔塔，数值重配；怪映射 greenSlime→t redSlime→i bat→i skeleton→z）
      name: '岔梯', chapter: 1,
      tip: '钥匙只有一把，两扇门里只有一扇后面有真东西——另一扇是空的。撞之前先数：这层还有几只怪没打，它们的金币加起来够不够买下一层的血。',
      // O 补种（本项目叙事物件）
      map: [
        '#############',
        '#s~k#OM.#####',
        '#~k.#...#.~.#',
        '#kz.##y##.#.#',
        '##y##kz.#k#~#',
        '#...###.#h#~#',
        '#0#.~~~.#..~#',
        '#0#####...#.#',
        '#.....##y##.#',
        '#####~#~.~#.#',
        '##h...#f~.#.#',
        '#n.####lP.#u#',
        '#############',
      ],
    },
    {
      // 经典 MT4 布局（照搬成型魔塔，数值重配；怪映射 redSlime→t bat→t skeleton→i blackSlime→i bigBat→i zombie→i yellowGuard→z redBat→z）
      name: '围房', chapter: 1,
      tip: '从这层起怪开始成对出现：同形的两只站在一起，打法却不同——先看右上角的族色，再看血量，最后才决定是硬打还是绕。绕不丢人，塔记的是你走到哪，不是你杀了谁。',
      // 路遇 ? 补种（a 档，非割点位）
      // 行李堆 X 补种（2026-12-12）：锈塔第 4 层，(7,1) 商人格后的壁龛——不在 n→u 主路上（离主路 36 步）。
      map: [
        '#############',
        '#.~.#?MX#.~.#',
        '#.#.#...#.#.#',
        '#.#.##y##.#.#',
        '#.#~#~z~#~#.#',
        '#0#p#l~l#p#0#',
        '#0#p##r##p#0#',
        '#0#.#~z~#.#0#',
        '#.#.#f~f#.#.#',
        '#.#.##y##.#.#',
        '#.#.#k.k#.#.#',
        '#u#.~...~.#n#',
        '#############',
      ],
    },
    {
      // 经典 MT5 布局（照搬成型魔塔，数值重配；怪映射 bat→t skeleton→t skeletonSoilder→i bluePriest→i blackSlime→i bigBat→i zombie→z yellowGuard→z）
      name: '锈王厅', chapter: 1,
      tip: '锈王就守在楼梯前。它比前面任何一只都硬，硬打之前把血买满；打不过就回下层刷钱，塔不关门。',
      // 章末守门 7 落在楼梯前
      boss: '7', ambient: 'boss',
      // 重复商人 1 处改金币袋（经典两商人卖不同货，本作单一货架）
      map: [
        '#############',
        '#k#p#P~P.~kk#',
        '#.#f#~....~k#',
        '#~#.#~.##y###',
        '#.y~#d~#.z~M#',
        '#~#.####...~#',
        '#f#...00....#',
        '#l##~####...#',
        '#.P#~#...zz.#',
        '####0#y#y#y##',
        '#..#.#0#ly7##',
        '#n.0...#k#u##',
        '#############',
      ],
    },
    {
      // 经典 MT6 布局（照搬成型魔塔，数值重配；怪映射 bigBat→e skeletonCaptain→e redPriest→q rock→q yellowGuard→q redBat→q slimelord→, redWizard→,）
      name: '灰廊', chapter: 2,
      tip: '布局是老塔的样子，账是新的。',
      map: [
        '#############',
        '#$e#l#k,o#PP#',
        '#ek#f#.k,#qP#',
        '#kqy.yq.k#.q#',
        '#..#q#...#,.#',
        '####r#####y##',
        '#..q.kkk.q.k#',
        '#.###########',
        '#.#eye.....##',
        '#.#y#y####.##',
        '#.#e#..##..##',
        '#...#u....n##',
        '#############',
      ],
    },
    {
      // 经典 MT7 布局（照搬成型魔塔，数值重配；怪映射 skeletonCaptain→e redBat→q whiteKing→,）
      name: '卫房', chapter: 2,
      tip: '布局是老塔的样子，账是新的。',
      map: [
        '#############',
        '#u.......####',
        '###.q#y#e.###',
        '##.ql#,#fe.##',
        '#..###y###..#',
        '#..y,y.y,y..#',
        '#.####y####.#',
        '#.#pf#,#lp#.#',
        '#.#kp#y#pk#.#',
        '#.##kkPkk##.#',
        '#..###r###..#',
        '##..yn.....##',
        '#############',
      ],
    },
    {
      // 经典 MT8 布局（照搬成型魔塔，数值重配；怪映射 blackSlime→e bigBat→e brownWizard→: skeletonCaptain→: yellowGuard→q redBat→q slimelord→, whiteKing→,）
      name: '粮仓', chapter: 2,
      tip: '红门从这一塔开始出现。红钥匙比黄钥匙金贵得多——开错了门，后面必经的那道就真的开不了。',
      map: [
        '#############',
        '#n#....#.k:.#',
        '#.#.##.#.##.#',
        '#.#.#.....#f#',
        '#.#.#:###e#e#',
        '#e#.#p#u..#e#',
        '#q#l#p#####.#',
        '#e#e#...#.q.#',
        '#.#e###q#.###',
        '#.#.:.#:#...#',
        '#.###.#.###.#',
        '#..:..#.,,,.#',
        '#############',
      ],
    },
    {
      // 经典 MT9 布局（照搬成型魔塔，数值重配；怪映射 brownWizard→e skeletonCaptain→: rock→q redWizard→q zombieKnight→,）
      name: '剑房', chapter: 2,
      tip: '红门从这一塔开始出现。红钥匙比黄钥匙金贵得多——开错了门，后面必经的那道就真的开不了。',
      map: [
        '#############',
        '#$k.###...#k#',
        '#k.,y...#.y:#',
        '##y##.###.#k#',
        '#...#.#...#k#',
        '#...r.#n#.#p#',
        '##y##.###.###',
        '#lqf#e#u#.#p#',
        '##y##...y.#k#',
        '#:p:##y##.#k#',
        '#k:p#qeq#.y:#',
        '#ak:yPqP#k#k#',
        '#############',
      ],
    },
    {
      // 经典 MT10 布局（照搬成型魔塔，数值重配；怪映射 bigBat→e brownWizard→: redBat→q redWizard→q zombieKnight→,）
      name: '南厅', chapter: 2,
      tip: '同一种形出现两次时，先算清楚再动手。图鉴里那面镜子照得出每只怪的白打伤害；镜子上没写的，用战斗面板自己算。这一层的路绕得远，绕路时顺手把路上能捡的都捡了再回头开打，血和金币就都够了。',
      // S 补种（本项目叙事物件）
      // 行李堆 X 补种（2026-12-12）：灰塔第 5 层，(7,11) 底行死口袋（只有右侧一个出口）——不在 n→u 主路上。
      map: [
        '#############',
        '#k##l,#,f##k#',
        '#S.##y#y##.q#',
        '#.....#...qP#',
        '#.#.#####.###',
        '#e#..kkk..#k#',
        '#q#.####y##k#',
        '#e#...n#.yq.#',
        '#.######y##.#',
        '#.#plf#.q.#.#',
        '#.#plfr:#:#.#',
        '#u#plf#X#.#p#',
        '#############',
      ],
    },
    {
      // 经典 MT11 布局（照搬成型魔塔，数值重配；怪映射 zombieKnight→e blueGuard→q swordsman→, redGuard→}）
      name: '十字牢', chapter: 2,
      tip: '同一种形出现两次时，先算清楚再动手。图鉴里那面镜子照得出每只怪的白打伤害；镜子上没写的，用战斗面板自己算。这一层的路绕得远，绕路时顺手把路上能捡的都捡了再回头开打，血和金币就都够了。',
      map: [
        '#############',
        '#p#k#k#L#PbP#',
        '#p#k#k#L#q}q#',
        '#p#k#k#.#.q.#',
        '#y#y#y#y##y##',
        '#.....#.....#',
        '#y##y###y##y#',
        '#l#.qP,Pq.#f#',
        '#l#e#####e#f#',
        '#l#e#.M.#e#f#',
        '###r#p.p#r###',
        '#n.........u#',
        '#############',
      ],
    },
    {
      // 经典 MT12 布局（照搬成型魔塔，数值重配；怪映射 yellowKnight→e blueGuard→: swordsman→: redGuard→q redKnight→, soldier→; blackMagician→; darkKnight→}）
      name: '西厅', chapter: 2,
      tip: '烧掉的名字写在墙上。每进一层先看一眼墙上刻的是谁——他们的行李散在各层，捡到一件就是一件永久的加成，比宝石值钱得多，只是加的方向不同。',
      map: [
        '#############',
        '#Ml#.e,e.#P$#',
        '#f.#.#y#.#.P#',
        '#..#.#,#.#..#',
        '#.:#.#k#.#}.#',
        '#:;#.#k#.#;}#',
        '##y#.#p#.#y##',
        '#k...#p#...k#',
        '####.###.####',
        '#l:y::q::y:f#',
        '######y######',
        '#u.........n#',
        '#############',
      ],
    },
    {
      // 经典 MT13 布局（照搬成型魔塔，数值重配；怪映射 yellowKnight→e blueGuard→: swordsman→q redGuard→, redKnight→, soldier→; ghostSkeleton→}）
      // 2026-12-11 难度重做补缺：MT13 底行与楼梯之间靠 y 门连接，照搬后 8 的左边缺一扇门——
      // 原版这里靠「事件自动门」开启（本项目没有），补一扇 y 让 Boss 真正堵在唯一上楼路上。
      name: '王座前', chapter: 2,
      tip: '灰齿守着这一塔的出口。它的防比锈王更高，靠攻砍不动时试试加防——防御对某些怪的收益是对攻的两倍，账要两层两层地算。',
      // 章末守门 8 落在楼梯前
      boss: '8', ambient: 'boss',
      map: [
        '#############',
        '#.q.....#.;.#',
        '#.#####.#.#.#',
        '#.#..:..#.#.#',
        '#P#r###.#.#.#',
        '#e#.P;#:#f#.#',
        '#,#.}y#,#f#.#',
        '#e#;yM#:#f#l#',
        '#.#####.#.#l#',
        '#.e.#.P.;.#l#',
        '###.#P#####.#',
        '#n.yy8u#$}y.#',
        '#############',
      ],
    },
    {
      // 经典 MT14 布局（照搬成型魔塔，数值重配；怪映射 blueGuard→w redGuard→g soldier→` darkKnight→` ghostSkeleton→[）
      name: '钟廊', chapter: 3,
      tip: '停摆的钟，停着的秒针。',
      map: [
        '#############',
        '##.`k.u....##',
        '##.P#####P.##',
        '##.#######.##',
        '##.###h###.##',
        '##.###y###.##',
        '##.p##`##p.##',
        '##.###[###.##',
        '##.###`###.##',
        '##.###.###.##',
        '##wgw...wgw##',
        '######n######',
        '#############',
      ],
    },
    {
      // 经典 MT15 布局（照搬成型魔塔，数值重配；怪映射 ）
      name: '空堂', chapter: 3,
      tip: '停摆的钟，停着的秒针。',
      // 重复商人 1 处改金币袋（经典两商人卖不同货，本作单一货架）
      map: [
        '#############',
        '#....n#u....#',
        '#.#########.#',
        '#.#########.#',
        '#.###M#P###.#',
        '#.###l#l###.#',
        '#.###f#f###.#',
        '#.###.#.###.#',
        '#.###y#y###.#',
        '#.###...###.#',
        '#.####r####.#',
        '#...........#',
        '#############',
      ],
    },
    {
      // 经典 MT17 布局（照搬成型魔塔，数值重配；怪映射 darkKnight→w ghostSkeleton→` slimeMan→[）
      // 2026-12-11 连通性修复：原 n 在 (6,8)，四邻三墙一地（(7,8)），而 (7,9) 是墙——
      // 入口与蛇形走廊 / u 完全不连通（经典原图靠第二组楼梯进出，折楼梯后断路）。
      // n 挪到 (8,8)：向下经摆锤 w 进蛇形走廊。
      name: '钟牢', chapter: 3,
      tip: '停摆的钟，停着的秒针。',
      map: [
        '#############',
        '##w`.......w#',
        '##`########.#',
        '##.#w......w#',
        '##.#.########',
        '##.#.#w...w##',
        '##.#w..###.##',
        '##.#####w.w##',
        '##`###..n####',
        '##w`.[.#w..w#',
        '###########.#',
        '#u.[.......w#',
        '#############',
      ],
    },
    {
      // 经典 MT20 布局（照搬成型魔塔，数值重配；怪映射 whiteKing→w darkKnight→g ghostSkeleton→` slimeMan→[）
      name: '回环', chapter: 3,
      tip: '这一塔的路开始打环：外圈走得快，内圈东西多——绕外圈还是钻内圈，是每层都要重新算的题。',
      map: [
        '#############',
        '#[fwp`L`pwf[#',
        '#P#k#k#k#k#P#',
        '##lw.g.g.wl##',
        '#p#.#.n.#.#p#',
        '#`.g.....g.`#',
        '#L#.#.#.#.#.#',
        '#`.g.....g.`#',
        '#p#.#.u.#.#p#',
        '##lw.g.g.wl##',
        '#P#.#.#.#.#P#',
        '#[fwp`.`pwf[#',
        '#############',
      ],
    },
    {
      // 经典 MT21 布局（照搬成型魔塔，数值重配；怪映射 blackMagician→w vampire2→[）
      name: '冥厅', chapter: 3,
      tip: '这一塔的路开始打环：外圈走得快，内圈东西多——绕外圈还是钻内圈，是每层都要重新算的题。',
      map: [
        '#############',
        '######u######',
        '###.k#[#k..##',
        '##..##w##..##',
        '##...#w#...##',
        '###.......###',
        '###.......###',
        '####..#..####',
        '#####.n.#####',
        '#############',
        '#############',
        '#############',
        '#############',
      ],
    },
    {
      // 经典 MT22 布局（照搬成型魔塔，数值重配；怪映射 darkKnight→w）
      name: '蓝门阵', chapter: 3,
      tip: '这一塔的路开始打环：外圈走得快，内圈东西多——绕外圈还是钻内圈，是每层都要重新算的题。',
      map: [
        '#############',
        '######n######',
        '######.######',
        '#####?.k#####',
        '#yyy##.##yyy#',
        '#ffy##o##yll#',
        '#ufw.o.orwl.#',
        '#ffy##o##yll#',
        '#yyy##r##yyy#',
        '####yywyy####',
        '####yPPPy####',
        '####yP.Py####',
        '#############',
      ],
    },
    {
      // 经典 MT13 布局（照搬成型魔塔，数值重配；怪映射 yellowKnight→w blueGuard→g swordsman→` redGuard→[ redKnight→[ soldier→^ ghostSkeleton→]）
      name: '王座', chapter: 3,
      tip: '钟妖僧无视防御，加防对它毫无意义，只能靠加攻速杀；反过来，石俑的防御高到攻砍不动，只能堆防硬扛。两种怪站在同一层时，先打哪个、后打哪个，顺序不同血差一截。图鉴里都有白打数字，进门前照一眼再撞。',
      // Q 补种（本项目叙事物件）
      map: [
        '#############',
        '#Q`.....#.^.#',
        '#.#####.#.#.#',
        '#.#..g..#.#.#',
        '#P#r###.#.#.#',
        '#w#..^#g#f#.#',
        '#[#.]y#[#f#.#',
        '#w#^yM#g#f#l#',
        '#.#####.#.#l#',
        '#.w.#...^.#l#',
        '###.#P#####.#',
        '#n..y.u#$]y.#',
        '#############',
      ],
    },
    {
      // 经典 MT7 布局（照搬成型魔塔，数值重配；怪映射 skeletonCaptain→w redBat→[ whiteKing→]）
      name: '回廊·再', chapter: 3,
      tip: '钟妖僧无视防御，加防对它毫无意义，只能靠加攻速杀；反过来，石俑的防御高到攻砍不动，只能堆防硬扛。两种怪站在同一层时，先打哪个、后打哪个，顺序不同血差一截。图鉴里都有白打数字，进门前照一眼再撞。',
      // 行李堆 X 补种（2026-12-12）：钟塔第 8 层，(9,2) 右上角壁龛（上下都是墙/怪，只走左右）——不在 n→u 主路上。
      map: [
        '#############',
        '#u.......####',
        '###.[#y#wX###',
        '##.[l#]#fw.##',
        '#..###y###..#',
        '#..y]y.y]y..#',
        '#.####y####.#',
        '#.#pf#]#lp#.#',
        '#.#kp#y#pk#.#',
        '#.##kkPkk##.#',
        '#..###r###..#',
        '##..yn.....##',
        '#############',
      ],
    },
    {
      // 经典 MT12 布局（照搬成型魔塔，数值重配；怪映射 yellowKnight→w blueGuard→g swordsman→g redGuard→` redKnight→[ soldier→^ blackMagician→^ darkKnight→]）
      name: '齿厅·再', chapter: 3,
      tip: '钟妖僧无视防御，加防对它毫无意义，只能靠加攻速杀；反过来，石俑的防御高到攻砍不动，只能堆防硬扛。两种怪站在同一层时，先打哪个、后打哪个，顺序不同血差一截。图鉴里都有白打数字，进门前照一眼再撞。',
      map: [
        '#############',
        '#Ml#.w[w.#P$#',
        '#f.#.#y#.#.P#',
        '#..#.#[#.#..#',
        '#.g#.#k#.#].#',
        '#g^#.#k#.#^]#',
        '##y#.#p#.#y##',
        '#k...#p#...k#',
        '####.###.####',
        '#lgygg`ggygf#',
        '######y######',
        '#u.........n#',
        '#############',
      ],
    },
    {
      // 经典 MT5 布局（照搬成型魔塔，数值重配；怪映射 bat→w skeleton→g skeletonSoilder→` bluePriest→[ blackSlime→[ bigBat→^ zombie→] yellowGuard→_）
      name: '卫城·再', chapter: 3,
      tip: '层阶之钥能让你在走过的楼层之间跳。头一次用它还能往前多开一层——代价是那一层最好的两件东西被封住。跳不跳，取决于你缺血还是缺攻击。缺什么都别缺钥匙，红门后面还有更长的路。',
      // 重复商人 1 处改金币袋（经典两商人卖不同货，本作单一货架）
      map: [
        '#############',
        '#k#p#P[..[kk#',
        '#.#f#[....[k#',
        '#^#.#`.##y###',
        '#.y[#d`#.]`M#',
        '#^#.####...`#',
        '#f#...wg....#',
        '#l##[####...#',
        '#.P#[#...]_.#',
        '####w#y#y#y##',
        '#..#.#w#ly.##',
        '#n.w...#k#u##',
        '#############',
      ],
    },
    {
      // 经典 MT3 布局（照搬成型魔塔，数值重配；怪映射 greenSlime→w redSlime→` bat→^ skeleton→_）
      name: '秤房·再', chapter: 3,
      tip: '层阶之钥能让你在走过的楼层之间跳。头一次用它还能往前多开一层——代价是那一层最好的两件东西被封住。跳不跳，取决于你缺血还是缺攻击。缺什么都别缺钥匙，红门后面还有更长的路。',
      map: [
        '#############',
        '#s`k#.M.#####',
        '#`k.#...#.^.#',
        '#k_.##y##.#.#',
        '##y##k_.#k#`#',
        '#...###.#.#^#',
        '#w#.^`^.#.#`#',
        '#w#####...#.#',
        '#.....##y##.#',
        '#####^#`.`#.#',
        '##....#f^.#.#',
        '#n.####lP.#u#',
        '#############',
      ],
    },
    {
      // 经典 MT9 布局（照搬成型魔塔，数值重配；怪映射 brownWizard→w skeletonCaptain→` rock→[ redWizard→] zombieKnight→_）
      name: '岔梯·再', chapter: 3,
      tip: '层阶之钥能让你在走过的楼层之间跳。头一次用它还能往前多开一层——代价是那一层最好的两件东西被封住。跳不跳，取决于你缺血还是缺攻击。缺什么都别缺钥匙，红门后面还有更长的路。',
      map: [
        '#############',
        '#$k.###...#k#',
        '#k._y...#.y`#',
        '##y##.###.#k#',
        '#...#.#...#k#',
        '#...r.#n#.#p#',
        '##y##.###.###',
        '#l]f#w#u#.#p#',
        '##y##...y.#k#',
        '#`p`##y##.#k#',
        '#k`p#[w[#.y`#',
        '#ak`yP[P#k#k#',
        '#############',
      ],
    },
    {
      // 经典 MT11 布局（照搬成型魔塔，数值重配；怪映射 zombieKnight→w blueGuard→` swordsman→^ redGuard→_）
      name: '剑房·再', chapter: 3,
      tip: '钟齿守着停摆的钟。它比灰齿又高了一截，带满血来——打完它，这一塔的印记归你，下一座塔的门槛也更高。',
      // 章末守门 9 落在楼梯前
      boss: '9', ambient: 'boss',
      map: [
        '#############',
        '#p#k#k#L#PbP#',
        '#p#k#k#L#`_`#',
        '#p#k#k#.#.`.#',
        '#y#y#y#y##y##',
        '#.....#.....#',
        '#y##y###y##y#',
        '#l#.`P^P`.#f#',
        '#l#w#####w#f#',
        '#l#w#.M.#w#f#',
        '###r#p.p#r###',
        '#n........9u#',
        '#############',
      ],
    },
    {
      // 经典 MT8 布局（照搬成型魔塔，数值重配；怪映射 blackSlime→` bigBat→* brownWizard→* skeletonCaptain→^ yellowGuard→^ redBat→% slimelord→% whiteKing→]）
      name: '西堡', chapter: 4,
      tip: '锁芯之前，塔把最老的题都摆出来了。',
      map: [
        '#############',
        '#@#....#.k^.#',
        '#.#.##.#.##.#',
        '#.#.#.....#f#',
        '#.#.#*###*#`#',
        '#*#.#p#u..#`#',
        '#%#l#p#####.#',
        '#*#`#...#.%.#',
        '#.#`###^#.###',
        '#.#.^.#^#...#',
        '#.###.#.###.#',
        '#..*..#.%]%.#',
        '#############',
      ],
    },
    {
      // 经典 MT10 布局（照搬成型魔塔，数值重配；怪映射 bigBat→` brownWizard→* redBat→^ redWizard→% zombieKnight→]）
      name: '南镇', chapter: 4,
      // 手记这块砖 2026-12-12 才补上落点 ⇒ 光有砖不够：玩家不知道有这么间屋子就等于没有。
      // 这条 tip 是本层专属的（原来是 27–31 层共用的同一句），只点「屋里有东西」，不报坐标——
      // 找不找、什么时候回头找，仍是玩家自己的决定。
      tip: '锁芯之前，塔把最老的题都摆出来了。右下角那间屋子没窗，门口的褐袍人手里还攥着东西——没人替他松开。',
      map: [
        '#############',
        '#k##l]#]f##k#',
        '#..##y#y##.%#',
        '#.....#...%P#',
        '#.#.#####.###',
        '#`#..kkk..#k#',
        '#^#.####y##k#',
        '#`#...n#.y^.#',
        '#.######y##.#',
        '#.#plf#.^.#.#',
        '#.#plfr*#*#.#',
        '#u#plf#J#.#p#',
        '#############',
      ],
    },
    {
      // 经典 MT11 布局（照搬成型魔塔，数值重配；怪映射 zombieKnight→` blueGuard→* swordsman→% redGuard→]）
      name: '十字牢', chapter: 4,
      tip: '锁芯之前，塔把最老的题都摆出来了。',
      map: [
        '#############',
        '#p#k#k#L#PbP#',
        '#p#k#k#L#*]*#',
        '#p#k#k#.#.*.#',
        '#y#y#y#y##y##',
        '#.....#.....#',
        '#y##y###y##y#',
        '#l#.*P%P*.#f#',
        '#l#`#####`#f#',
        '#l#`#.M.#`#f#',
        '###r#p.p#r###',
        '#n.........u#',
        '#############',
      ],
    },
    {
      // 经典 MT12 布局（照搬成型魔塔，数值重配；怪映射 yellowKnight→` blueGuard→* swordsman→* redGuard→^ redKnight→% soldier→] blackMagician→] darkKnight→_）
      name: '王座前', chapter: 4,
      tip: '锁芯之前，塔把最老的题都摆出来了。',
      map: [
        '#############',
        '#Ml#.`%`.#P$#',
        '#f.#.#y#.#.P#',
        '#..#.#%#.#..#',
        '#.*#.#k#.#_.#',
        '#*]#.#k#.#]_#',
        '##y#.#p#.#y##',
        '#k...#p#...k#',
        '####.###.####',
        '#l*y**^**y*f#',
        '######y######',
        '#u.........n#',
        '#############',
      ],
    },
    {
      // 经典 MT14 布局（照搬成型魔塔，数值重配；怪映射 blueGuard→` redGuard→^ soldier→% darkKnight→_ ghostSkeleton→+）
      name: '回廊', chapter: 4,
      tip: '锁芯之前，塔把最老的题都摆出来了。',
      // 名册之锁 N 补种
      boss: 'N', ambient: 'boss',
      map: [
        '#############',
        '##N_k.u....##',
        '##.P#####P.##',
        '##.#######.##',
        '##.###h###.##',
        '##.###y###.##',
        '##.p##%##p.##',
        '##.###+###.##',
        '##.###%###.##',
        '##.###y###.##',
        '##`^`y..`^`##',
        '######n######',
        '#############',
      ],
    },
    {
      // 经典 MT17 布局（照搬成型魔塔，数值重配；怪映射 darkKnight→` ghostSkeleton→% slimeMan→+）
      name: '钟牢', chapter: 4,
      // 盾谱·后半 v 补种（2026-12-12 21:xx）：同上，`v` 从未上过图 ⇒ 格挡 42% / `blockRiposte` /
      // 名册签名彩蛋全不可达。落 (10,1)：上侧走廊尽头，入口 (11,1) 是 `` ` `` 铁蜂（守着，不挡主路）。
      // 为什么是这一层而不是锁芯：锁芯在碑魔之后，42% 格挡在那儿一场仗也用不上。
      tip: '四把锁守在四段楼层的中腰。每把锁后面站着一位工匠的名字——他们的行李、断剑、旧十字架和幸运金币散在这一塔的各层，捡齐了再上锁前，比空手硬闯稳得多。',
      map: [
        '#############',
        '##`%......v`#',
        '##%########.#',
        '##.#`......`#',
        '##.#.########',
        '##.#.#`...`##',
        '##.#`..###.##',
        '##.#####`.`##',
        '##%###n#.####',
        '##`%.+.#`..`#',
        '###########.#',
        '#u.+.......`#',
        '#############',
      ],
    },
    {
      // 经典 MT20 布局（照搬成型魔塔，数值重配；怪映射 whiteKing→` darkKnight→^ ghostSkeleton→- slimeMan→+）
      name: '回环', chapter: 4,
      tip: '四把锁守在四段楼层的中腰。每把锁后面站着一位工匠的名字——他们的行李、断剑、旧十字架和幸运金币散在这一塔的各层，捡齐了再上锁前，比空手硬闯稳得多。',
      map: [
        '#############',
        '#+f`p-L-p`f+#',
        '#P#k#k#k#k#P#',
        '##l`.^.^.`l##',
        '#p#.#.n.#.#p#',
        '#-.^.....^.-#',
        '#L#.#.#.#.#.#',
        '#-.^.....^.-#',
        '#p#.#.u.#.#p#',
        '##l`.^.^.`l##',
        '#P#.#.#.#.#P#',
        '#+f`p-.-p`f+#',
        '#############',
      ],
    },
    {
      // 经典 MT21 布局（照搬成型魔塔，数值重配；怪映射 blackMagician→` vampire2→+）
      name: '冥厅', chapter: 4,
      tip: '四把锁守在四段楼层的中腰。每把锁后面站着一位工匠的名字——他们的行李、断剑、旧十字架和幸运金币散在这一塔的各层，捡齐了再上锁前，比空手硬闯稳得多。',
      map: [
        '#############',
        '######u######',
        '###.k#+#k..##',
        '##..##`##..##',
        '##...#`#...##',
        '###.......###',
        '###.......###',
        '####..#..####',
        '#####.n.#####',
        '#############',
        '#############',
        '#############',
        '#############',
      ],
    },
    {
      // 经典 MT22 布局（照搬成型魔塔，数值重配；怪映射 darkKnight→`）
      name: '蓝门阵', chapter: 4,
      tip: '四把锁守在四段楼层的中腰。每把锁后面站着一位工匠的名字——他们的行李、断剑、旧十字架和幸运金币散在这一塔的各层，捡齐了再上锁前，比空手硬闯稳得多。',
      map: [
        '#############',
        '######n######',
        '######.######',
        '#####?.k#####',
        '#yyy##.##yyy#',
        '#ffy##o##yll#',
        '#uf`.o.or`l.#',
        '#ffy##o##yll#',
        '#yyy##r##yyy#',
        '####yy`yy####',
        '####yPPPy####',
        '####yP.Py####',
        '#############',
      ],
    },
    {
      // 经典 MT3 布局（照搬成型魔塔，数值重配；怪映射 greenSlime→` redSlime→^ bat→- skeleton→+）
      name: '王座', chapter: 4,
      tip: '四把锁守在四段楼层的中腰。每把锁后面站着一位工匠的名字——他们的行李、断剑、旧十字架和幸运金币散在这一塔的各层，捡齐了再上锁前，比空手硬闯稳得多。',
      // 名册之锁 Z 补种
      boss: 'Z', ambient: 'boss',
      map: [
        '#############',
        '#s^k#ZM.#####',
        '#^k.#...#.-.#',
        '#k+.##y##.#.#',
        '##y##k+.#k#^#',
        '#...###.#.#-#',
        '#`#.-^-.#.#^#',
        '#`#####...#.#',
        '#.....##y##.#',
        '#####-#^.^#.#',
        '##....#f-.#.#',
        '#n.####lP.#u#',
        '#############',
      ],
    },
    {
      // 经典 MT5 布局（照搬成型魔塔，数值重配；怪映射 bat→` skeleton→* skeletonSoilder→^ bluePriest→% blackSlime→] bigBat→- zombie→_ yellowGuard→+）
      name: '锁前', chapter: 4,
      tip: TIP_BLADE2,
      // X 补种（本项目叙事物件）
      // 重复商人 1 处改金币袋（经典两商人卖不同货，本作单一货架）
      map: [
        '#############',
        '#k#p#P%X.%kk#',
        '#.#f#%....%k#',
        '#-#.#^.##y###',
        '#.y%#d^#._^M#',
        '#-#.####...^#',
        '#f#...`*....#',
        '#l##]####...#',
        '#.P#]#..._+.#',
        '####`#y#y#y##',
        '#..#.#`#ly.##',
        '#n.`...#k#u##',
        '#############',
      ],
    },
    {
      // 经典 MT9 布局（照搬成型魔塔，数值重配；怪映射 brownWizard→` skeletonCaptain→^ rock→] redWizard→- zombieKnight→+）
      name: '岔梯·再', chapter: 4,
      tip: TIP_BLADE2,
      map: [
        '#############',
        '#$k.###...#k#',
        '#k.+y...#.y^#',
        '##y##.###.#k#',
        '#...#.#...#k#',
        '#...r.#n#.#p#',
        '##y##.###.###',
        '#l-f#`#u#.#p#',
        '##y##...y.#k#',
        '#^p^##y##.#k#',
        '#k^p#]`]#.y^#',
        '#ak^yP]P#k#k#',
        '#############',
      ],
    },
    {
      // 经典 MT6 布局（照搬成型魔塔，数值重配；怪映射 bigBat→` skeletonCaptain→* redPriest→^ rock→% yellowGuard→] redBat→- slimelord→_ redWizard→+）
      name: '秤房·再', chapter: 4,
      tip: TIP_BLADE2,
      // 行李堆 X 补种（2026-12-12）：无名塔第 13 层，(11,4) 右列壁龛（上是石俑、下是黄门，只走左）——不在 n→u 主路上。
      map: [
        '#############',
        '#$*#l#k_o#PP#',
        '#*k#f#.k_#%P#',
        '#k-y.y-.k#.%#',
        '#..#]#...#+X#',
        '####r#####y##',
        '#..^.kkk.^.L#',
        '#.###########',
        '#.#`y`.....##',
        '#.#y#.####.##',
        '#.#`#..##..##',
        '#...#u.yy.n##',
        '#############',
      ],
    },
    {
      // 经典 MT16 布局（照搬成型魔塔，数值重配；怪映射 redKing→`）
      name: '剑房·再', chapter: 4,
      tip: '这一层没有岔口，也没有秤：一只怪就站在那条直路上。绕不开，先把这一场算清楚。',
      map: [
        '#############',
        '######.n#####',
        '######.######',
        '######.######',
        '######.######',
        '######.######',
        '######`######',
        '######.######',
        '######u######',
        '#############',
        '#############',
        '#############',
        '#############',
      ],
    },
    {
      // 经典 MT15 布局（照搬成型魔塔，数值重配；怪映射 ）
      name: '灰廊·再', chapter: 4,
      tip: TIP_BLADE2,
      // 名册之锁 Y 补种
      boss: 'Y', ambient: 'boss',
      // 重复商人 1 处改金币袋（经典两商人卖不同货，本作单一货架）
      map: [
        '#############',
        '#Y...n#u....#',
        '#.#########.#',
        '#.#########.#',
        '#.###M#P###.#',
        '#.###l#l###.#',
        '#.###f#f###.#',
        '#.###.#.###.#',
        '#.###y#y###.#',
        '#.###...###.#',
        '#.####r####.#',
        '#...........#',
        '#############',
      ],
    },
    {
      // 经典 MT19 布局（照搬成型魔塔，数值重配；怪映射 redKing2→` vampire→+）
      name: '窄廊', chapter: 4,
      tip: '越往上雾越浓，路越直，怪越密。绕路的收益在变少，硬碰的代价在变大——每一层进门先开图鉴照一遍，把「打不过的」从路线上划掉，剩下的每一场都值得打：这一塔的经验比三座矮塔加起来还多，升一级就是一线生机。',
      map: [
        '#############',
        '#...........#',
        '#.#.#####.#.#',
        '#=#.#####.#.#',
        '#.#.##u##.#.#',
        '#.#.##.##.#.#',
        '#.#`##.##`#.#',
        '#.#y##+##y#.#',
        '#.#m##.##m#.#',
        '#.####.####.#',
        '#.####.####.#',
        '#..........n#',
        '#############',
      ],
    },
    {
      // 经典 MT18 布局（照搬成型魔塔，数值重配；怪映射 ）
      name: '空堂', chapter: 4,
      tip: '越往上雾越浓，路越直，怪越密。绕路的收益在变少，硬碰的代价在变大——每一层进门先开图鉴照一遍，把「打不过的」从路线上划掉，剩下的每一场都值得打：这一塔的经验比三座矮塔加起来还多，升一级就是一线生机。',
      map: [
        '#############',
        '#############',
        '#############',
        '#############',
        '#############',
        '#############',
        '#############',
        '#############',
        '#############',
        '#############',
        '#############',
        '#n.........u#',
        '#############',
      ],
    },
    {
      // 经典 MT13 布局（照搬成型魔塔，数值重配；怪映射 yellowKnight→` blueGuard→* swordsman→^ redGuard→] redKnight→- soldier→_ ghostSkeleton→+）
      name: '广厅', chapter: 4,
      tip: '越往上雾越浓，路越直，怪越密。绕路的收益在变少，硬碰的代价在变大——每一层进门先开图鉴照一遍，把「打不过的」从路线上划掉，剩下的每一场都值得打：这一塔的经验比三座矮塔加起来还多，升一级就是一线生机。',
      map: [
        '#############',
        '#.^.....#._.#',
        '#.#####.#.#.#',
        '#.#..*..#.#.#',
        '#P#r###.#.#.#',
        '#`#.._#*#f#.#',
        '#-#.+y#]#f#.#',
        '#`#_yM#*#f#l#',
        '#.#####.#.#l#',
        '#.`.#..._.#l#',
        '###.#P#####.#',
        '#n..y.u#$+y.#',
        '#############',
      ],
    },
    {
      // 经典 MT2 布局（照搬成型魔塔，数值重配；怪映射 yellowKnight→` redKnight→+）
      name: '暗厅', chapter: 4,
      tip: '越往上雾越浓，路越直，怪越密。绕路的收益在变少，硬碰的代价在变大——每一层进门先开图鉴照一遍，把「打不过的」从路线上划掉，剩下的每一场都值得打：这一塔的经验比三座矮塔加起来还多，升一级就是一线生机。',
      // 章末守门 U 落在楼梯前
      boss: 'U', ambient: 'boss',
      hiddenGate: true, gate: [3, 1],
      // 重复商人 1 处改金币袋（经典两商人卖不同货，本作单一货架）
      map: [
        '#############',
        '#n#.+.#flkL##',
        '#.#l#P#flkk##',
        '#.#k#k#flk`##',
        '#.#k#k####y##',
        '#.#.#...y..##',
        '#.#y##y##y###',
        '#......#.`.##',
        '#.#y##y#y#y##',
        '#.#k#Pp#=#.##',
        '#U#k#Pp#.#.##',
        '#.#f#Pp#M#P##',
        '#############',
      ],
    },
    {
      // 经典 MT4 布局（照搬成型魔塔，数值重配；怪映射 redSlime→` bat→* skeleton→^ blackSlime→% bigBat→] zombie→- yellowGuard→_ redBat→+）
      name: '锁芯', chapter: 4,
      tip: '锁芯。塔心石在正中跳。带走它，生命加三；留下它，余烬加成。这就是最后一道账——算清楚，再踩上去。',
      // 塔心石 K 补种（锁芯中央）
      map: [
        '#############',
        '#T%.#.M.#.%.#',
        '#.#.#...#.#.#',
        '#.#.##.##.#.#',
        '#.#^#]+]#^#.#',
        '#*#p#l]l#p#*#',
        '#*#p##K##p#*#',
        '#`#.#-_-#.#`#',
        '#.#.#f-f#.#.#',
        '#.#.##.##.#.#',
        '#.#.#k.k#.#.#',
        '#.#.%...%.#n#',
        '#############',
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
      id: 1, title: '第一章 · 锈', theme: '第一课', from: 1, to: 5, boss: '7', bossFloor: 5,
      color: '#c8a978', accent: 'rgba(200,169,120,0.20)',
    },
    {
      id: 2, title: '第二章 · 灰', theme: '烧掉的名字', from: 6, to: 13, boss: '8', bossFloor: 13,
      color: '#b9a4a0', accent: 'rgba(185,164,160,0.20)',
    },
    {
      id: 3, title: '第三章 · 钟', theme: '停住的秒针', from: 14, to: 26, boss: '9', bossFloor: 26,
      color: '#9fd8ff', accent: 'rgba(159,216,255,0.20)',
    },
    {
      // 第四章是唯一「一章四响」的：四道锁分段开在这 20 层里，每开一道给一次三选一。
      // rounds 是 engine 的凭据——没有它，第二道锁之后就不会再弹锁环面板。
      id: 4, title: '第四章 · 名', theme: '名字的重量', from: 27, to: 46, boss: 'U', bossFloor: 45,
      rounds: 4,
      color: '#b9a4ff', accent: 'rgba(185,164,255,0.20)',
    },
  ];

  // 誓约赏金表（2026-12-11 誓约循环）：矮塔走通时按「当前誓约 × 塔位」发一次 ✦。
  // 每塔倍率 mul（锈 1 / 灰 2 / 钟 4），基础额 = 誓约难度（none 2 / 利刃 6 / 重压 12）。
  // 锈塔重压 = 12 ✦ ≈ 半条助力誓的价——「回锈塔立更重的誓」第一次有真实的钱味。
  // 数值写在这里（data 单源），引擎 towerClear 结算、立誓页展示都读它。
  const VOW_BOUNTY = {
    base: { none: 2, dmg10: 6, dmg20: 12 },
    towerMul: { rust: 1, ash: 2, bell: 4 },
  };
  const vowBountyOf = (towerId, vowId) => {
    const base = (VOW_BOUNTY.base[vowId] || 0);
    const mul = VOW_BOUNTY.towerMul[towerId] || 1;
    return base * mul;
  };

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
      name: '利刃之誓', emoji: '🦷', tag: '利刃', tier: 't-fang', accent: '#d9925c', path: true, diff: 2, dmgMul: 1.1,
      desc: '塔里每只怪的伤害 +10%', reward: 6,
      echo: '你立过利刃：塔里的东西都更利，你照样往里走。',
    },
    dmg20: {
      name: '重压之誓', emoji: '🪨', tag: '重压', tier: 't-crush', accent: '#e0745e', path: true, diff: 3, dmgMul: 1.2,
      desc: '塔里每只怪的伤害 +20%', reward: 12,
      echo: '你立过重压：每一击都压实了，塔数着你挨过的。',
    },
    mercy: {
      name: '慈悲之誓', emoji: '🕊️', tag: '轻羽', tier: 't-easy', accent: '#7ec9a2',
      // healPct 是这一条誓约唯一的数：引擎与 sim 都读它（sim 曾自己抄一份 12%，改 8% 时才炸出来）
      healPct: 0.07, desc: '每上一层回复 7% 生命', reward: 0, ember: 6,
      echo: '你立过慈悲：每次上楼，伤口先替你收一寸。',
    },
    ascetic: {
      name: '苦行之誓', emoji: '🪵', tag: '苦行', tier: 't-ascetic', accent: '#c8a978',
      // expMul / trainMul：引擎与 sim 都读（expMul 曾经两处各写一个 1.4，与慈悲那次同型的坑）
      // trainMul 的来由（2026-12-02 00:2x）：经验在 Lv.19 封顶，全清路线本来就是满级——
      // 实测「只加经验」的苦行 46.7%，比不立誓（48.1%）还低，等于花 24 余烬买了个更难的局。
      // 补一条不封顶的效果：秤上训练更便宜（"别人捡钱的时候你在练"，练到自己身上）。
      expMul: 1.4, trainMul: 0.75, desc: '战斗经验 +40%，秤上训练 −25%', reward: 0, ember: 24,
      echo: '你立过苦行：别人捡钱的时候你在练，它看见了。',
    },
    guard: {
      name: '铁壁之誓', emoji: '🛡️', tag: '铁色', tier: 't-nightmare', accent: '#e07a6a',
      // takeMul：承伤系数（引擎实战 + 预估两处、sim 一处，全读它）
      takeMul: 0.88, desc: '每场战斗承伤 −12%', reward: 0, ember: 36,
      echo: '你立过铁壁：每一场都少挨一点，攒成你站的地方。',
    },
    greed: {
      name: '贪婪之誓', emoji: '🪙', tag: '重金', tier: 't-hard', accent: '#e0b56a',
      // goldMul 是这一条唯一的数：引擎与 sim 都读它
      // 价目 14 → 40（2026-12-02 00:3x）：锁路线实测它是五条助力里第二强（60.0%），
      // 却是最便宜的一条（14 余烬）——价目与强度倒挂，玩家学到的规律是「别买贵的」。
      // 涨价而不是削 goldMul：+50% 是这张卡的脸，削成 +20% 就成了一条没性格的货。
      goldMul: 1.5, desc: '击杀金币 +50%', reward: 0, ember: 40,
      echo: '你立过贪婪：塔的金子给得爽快，账记得也清楚。',
    },
    // 最贵的一条：四处刻痕各长一寸——四位锁匠倒下时，塔把你的名字刻得更深
    nameless: {
      name: '无名之誓', emoji: '🕳️', tag: '无名', tier: 't-abyss', accent: '#a99cf0',
      // onLock：四位锁匠倒下时各加一次（引擎与 sim 都读它）
      onLock: { atk: 1, def: 1, maxHp: 3, healPct: 0.25 },
      desc: '每击败一位锁匠：攻击/防御 +1、生命 +3，并回复 25% 生命', reward: 0, ember: 48,
      echo: '你立过无名：你把名字押上去，塔记着这笔押。',
    },
  };

  // 路遇：每局从池子里随机抽，踩到 '?' 才出现——这是「每局不一样」的主要来源
  const events = [
    {
      id: 'smith', tier: 'a', name: '流浪铁匠', emoji: '🔨',
      text: '铁匠把锤子架在石头上：「磨刃伤身。」他说完就不再开口。',
      options: [
        { label: '磨刃', tip: '攻击 +1，生命 −1', effect: { atk: 1, hp: -1 }, msg: '刃口亮了一线。你的手腕到现在还在抖。' },
        { label: '把旧铁卖他', tip: '金币 +12', effect: { gold: 12 }, msg: '他把你的旧铁收进袋里，没还价。' },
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
        { label: '把干果吃了', tip: '生命 +2', effect: { hp: 2 }, msg: '甜得发苦，你却吃完了。' },
        { label: '连供盘一起拿走', tip: '金币 +9，防御 −1', effect: { gold: 9, def: -1 }, msg: '你没敢回头。' },
      ],
    },
    {
      id: 'veteran', tier: 'a', name: '独臂老兵', emoji: '🪖',
      text: '老兵靠在楼梯口。他只剩一条手臂，却还在磨盾。',
      options: [
        { label: '跟他学举盾', tip: '防御 +1，攻击 −1', effect: { def: 1, atk: -1 }, msg: '他没说名字，只教了你姿势。' },
        { label: '讨教格挡', tip: '学会格挡（撞怪时有战备罗盘就自动挡，承伤 −45%）；若已会，防御 +1', effect: { block: true, def: 1 }, msg: '「盾不是拿来硬扛的。」他抬了一下手臂——你学会了**格挡**。' },
        { label: '听他说完', tip: '回复 10% 生命', effect: { healPct: 0.1 }, msg: '你听了很久。他说的其实是另一座塔。' },
      ],
    },
    {
      id: 'herbalist', tier: 'a', name: '卖药的', emoji: '🌿',
      text: '她摊开一包草：「能救命的，也能卖钱的。」',
      options: [
        { label: '当场喝掉', tip: '回复 30% 生命', effect: { healPct: 0.3 }, msg: '苦得能看见星星。' },
        { label: '买一把红钥匙', tip: '金币 −13，红钥匙 +1', effect: { gold: -13, keys: { r: 1 } }, msg: '她把钥匙系在布条上递给你。' },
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
        { label: '倒掉水，摸罐底', tip: '金币 +11，生命 −5%', effect: { gold: 11, hpPct: -0.05 }, msg: '水凉得刺骨。金币黏着泥，你数了很久。' },
        { label: '就着裂缝喝一口', tip: '回复 20% 生命', effect: { healPct: 0.2 }, msg: '水有陶土味。喝完你才发现，裂缝那边也在渗。' },
      ],
    },
    {
      id: 'vent', tier: 'a', name: '墙里的风', emoji: '🌬️',
      text: '有一格砖是空的。凑近听，风从很深的地方上来，带着铁锈味。',
      options: [
        { label: '把手伸进去', tip: '金币 +13，生命 −7%', effect: { gold: 13, hpPct: -0.07 }, msg: '你摸到一把潮的金币，也摸到一层薄锈。' },
        { label: '按着砖缝听到底', tip: '攻击 +1，用掉这一层的格挡', effect: { atk: 1, useBlock: 1 }, msg: '风从很深的地方上来，一直在数着什么。你跟着数了一遍，出手的节奏忽然清楚了——可这一路你都贴着墙，两只手都没空去举盾。' },
      ],
    },
    // 2026-12-01：这条从 b 档挪到 a 档。第 9 层（灰塔·秤台）的层文案就是「摊主把秤架在折角」，
    // 而唯一讲秤的事件原本在 b 档——那一层永远抽不到它，层名和内容各说各话。
    // 权衡本身也是温和的（金币 / 铁 / 不动），放前段不违和。
    {
      id: 'scales', tier: 'a', name: '没人看的秤', emoji: '⚖️',
      text: '货摊空了，秤还立着。两个托盘一左一右：一边压着金币，一边压着块铁。秤杆是平的。',
      options: [
        { label: '拿走金币', tip: '金币 +26，防御 −1', effect: { gold: 26, def: -1 }, msg: '金币离盘那一瞬，秤砸了下来。你护甲上多了一道口子。' },
        { label: '拿走那块铁', tip: '防御 +1', effect: { def: 1 }, msg: '铁很凉。你把它塞进护甲夹层，正好卡住。' },
        { label: '两边都不动', tip: '回复 12% 生命', effect: { healPct: 0.12 }, msg: '你把手收回来。走的时候，秤还是平的。' },
      ],
    },
    // ---- 中段（整座塔走了三成以后）才有的事件：更狠，多是"换"而不是"给" ----
    {
      id: 'broker', tier: 'b', name: '赌命的商人', emoji: '🎩',
      text: '他掀开大衣，里面挂满别人的东西：「挑一件。价钱我们慢慢谈。」',
      options: [
        { label: '用一只手换', tip: '攻击 +2，防御 −1', effect: { atk: 2, def: -1 }, msg: '他把你的护腕收进内袋。' },
        { label: '花钱买平安', tip: '金币 −30，防御 +1', effect: { gold: -30, def: 1 }, msg: '他数钱的样子很认真。' },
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
        { label: '拿走他的东西', tip: '金币 +26，防御 −1', effect: { gold: 26, def: -1 }, msg: '他一直到你走远都没有出声。' },
      ],
    },
    {
      id: 'mirror', tier: 'b', name: '镜中的自己', emoji: '🪞',
      text: '镜子里的你比你先一步抬手。它看起来比你更熟悉这座塔。',
      options: [
        { label: '伸手碰它', tip: '攻击 +1、防御 +1，生命 −2', effect: { atk: 1, def: 1, hp: -2 }, msg: '镜子碎了。碎的那一半，比你轻。' },
        { label: '绕开', tip: '回复 8% 生命', effect: { healPct: 0.08 }, msg: '你从镜框边上挤过去。' },
      ],
    },
    {
      id: 'watch', tier: 'b', name: '守夜人', emoji: '🕯️',
      text: '他坐在台阶上守着一盏灯：「替我看一会儿。就一会儿。」',
      options: [
        { label: '替他守夜', tip: '回复 35% 生命', effect: { healPct: 0.35 }, msg: '你坐了很久。灯没灭，你也没睡。' },
        { label: '摇头上楼', tip: '生命 −6，通关余烬 +2', effect: { hp: -6, ember: 2 }, msg: '走出十几步，你听见灯灭了。' },
      ],
    },
    {
      id: 'crack', tier: 'b', name: '塔基的裂缝', emoji: '🕳️',
      text: '砖缝下面有东西在反光。伸手进去，能摸到不止一件。',
      options: [
        { label: '伸手进去', tip: '金币 +32，生命 −12%', effect: { gold: 32, hpPct: -0.12 }, msg: '你摸到一枚戒指，也摸到了别的东西。' },
        { label: '记下位置就走', tip: '通关余烬 +2', effect: { ember: 2 }, msg: '你在墙上刻了个记号。' },
      ],
    },
    {
      id: 'well', tier: 'b', name: '枯井', emoji: '🪣',
      text: '井口拿木板盖了一半，绳子还在，桶不见了。往下看，水面亮得像另一层楼。',
      options: [
        { label: '顺着绳子下去', tip: '金币 +38，生命 −14%', effect: { gold: 38, hpPct: -0.14 }, msg: '井底有别人掉下的东西。爬上来时你的手在抖。' },
        { label: '用黄钥匙把木板锁死', tip: '黄钥匙 −1，通关余烬 +3', effect: { keys: { y: -1 }, ember: 3 }, msg: '你把一把黄钥匙拧在盖板的铁环上。盖板落到底的声音在井里回了两遍——这一次，下面是封着的。' },
      ],
    },
    // ---- 锁梁（整座塔走了六成半以后）才有的事件：这里的东西都跟「名字」和「时间」有关 ----
    {
      id: 'bell', tier: 'c', name: '断钟', emoji: '🔔',
      text: '钟舌掉在你脚边，断口是新的。钟还挂着，像一个张着嘴的人。',
      options: [
        { label: '敲一下', tip: '生命 −8%，通关余烬 +3', effect: { hpPct: -0.08, ember: 3 }, msg: '钟声没有传出去。它在你胸腔里响。' },
        { label: '把钟舌带走', tip: '金币 +28，防御 −1', effect: { gold: 28, def: -1 }, msg: '铜很沉。你走了两步，听见钟自己响了一下。' },
      ],
    },
    {
      id: 'names', tier: 'c', name: '第七个名字', emoji: '✍️',
      text: '墙上空着一格，石灰还是新的。旁边放着半截粉笔。',
      options: [
        { label: '刻一个假名', tip: '防御 +1，生命 −1', effect: { def: 1, hp: -1 }, msg: '你刻了一个谁也不是的名字。墙没有反应。' },
        { label: '什么也不刻', tip: '回复 12% 生命', effect: { healPct: 0.12 }, msg: '你把粉笔放回原处，指尖白了一层。' },
      ],
    },
    {
      id: 'debt', tier: 'c', name: '掌柜的欠条', emoji: '📜',
      text: '一张欠条压在砖下，落款是「川」。金额那一栏空着，像故意留给后来的人。',
      options: [
        { label: '替他还上', tip: '金币 −40，攻击 +2', effect: { gold: -40, atk: 2 }, msg: '你把金币压在欠条上。风把它们一起吹走了。' },
        { label: '把欠条烧掉', tip: '通关余烬 +3', effect: { ember: 3 }, msg: '纸烧得很快。你听见楼上有人叹了口气。' },
      ],
    },
    {
      id: 'lantern', tier: 'c', name: '提灯僧的灯', emoji: '🏮',
      text: '提灯僧坐在台阶上，灯里的火比他人还高。他把灯递过来，没说话。',
      options: [
        { label: '接过来', tip: '生命 +2，生命 −10%', effect: { hp: 2, hpPct: -0.1 }, msg: '灯很烫。你的影子在墙上多留了一会儿。' },
        { label: '替他吹灭', tip: '回复 40% 生命', effect: { healPct: 0.4 }, msg: '灯灭的一瞬，他的肩膀塌了下去，像终于睡着了。' },
      ],
    },
    {
      id: 'chisel', tier: 'c', name: '桌上的刻刀', emoji: '🪶',
      text: '刻刀摆在桌上，刀刃朝着门。刀柄上缠着六圈旧布，每一圈都写着一个名字。',
      options: [
        { label: '拿起来', tip: '攻击 +2，防御 −1', effect: { atk: 2, def: -1 }, msg: '刀比看上去重。你握住它时，六圈布同时松了一点。' },
        { label: '放回原处', tip: '通关余烬 +3', effect: { ember: 3 }, msg: '你把刀摆正，刀刃仍然朝着门。' },
      ],
    },
    {
      id: 'ledger2', tier: 'c', name: '名册的残页', emoji: '📄',
      // 2026-12-01：原句「上面列着九个名字…读到第八个…第九个你没敢念」是 8 位倒下 + 你的旧编号，
      // 与「第九十九个」整条线打架（勇者口径已改 99）。这里改成不给数——一页残页本来也不必写满整册。
      text: '一页名册卡在锁梁的砖缝里，纸很白。上面列着几行名字，最后一个被墨涂掉了。',
      options: [
        { label: '读出声', tip: '通关余烬 +4，生命 −6', effect: { ember: 4, hp: -6 }, msg: '你把那一页从头读到尾。翻到最后一个名字时，风停了一拍。' },
        { label: '把残页叠好收起', tip: '金币 +30', effect: { gold: 30 }, msg: '纸很轻，比三百枚金币还轻。' },
      ],
    },
    {
      id: 'clockwork', tier: 'c', name: '钟的心脏', emoji: '⚙️',
      text: '一整箱旧机件堆在墙角，每件都停在同一刻。箱子上写着：余弦十年，勿动。',
      options: [
        { label: '拨快一格', tip: '攻击 +1，防御 +1，生命 −10%', effect: { atk: 1, def: 1, hpPct: -0.1 }, msg: '机件咬合的声音从脚底传上来。塔比刚才年轻了一点。' },
        { label: '依着字条放下', tip: '回复 25% 生命', effect: { healPct: 0.25 }, msg: '你松开手。箱盖合上时，有一只自己转了半圈。' },
      ],
    },
    {
      id: 'mirror2', tier: 'c', name: '第六面镜子', emoji: '🪞',
      text: '六面镜子靠墙立着，前五面都蒙着布。第六面干净得能照出你身后的楼梯。',
      options: [
        { label: '掀开第一面', tip: '攻击 +2，生命 −2', effect: { atk: 2, hp: -2 }, msg: '镜子里的你不肯跟你一起抬手。你们对视了一会儿。' },
        { label: '把布重新盖好', tip: '防御 +2', effect: { def: 2 }, msg: '布落下的声音很轻。玻璃后面有人松了口气。' },
      ],
    },
  ];

  // 价格：repeat 商「每次买完下一次更贵」（step = 涨价幅度），_once 商（盾谱/镜/灯芯）固定价
  // atk/def 20、药 6、红钥匙 8——买得越多单份越贵，逼中后期把钱花在刀刃上
  // 货架按层分级（minFloor）：秤走一步，货跟一步——低层不摆你用不起的高级货
  //
  // 黄钥匙 2026-12-01 下架（20 金那一行）。数过全 46 层：**黄钥匙 34 把对黄门 17 道**
  // （富余 2 倍），再加「刻痕之环」每 8 杀再送一把 ⇒ 后半程只增不减，那一行永远是死货。
  // 它曾经占着货架**第一行**：最显眼的位子摆一件「你已经有一堆的东西」，等于教玩家
  // 「钥匙要买」——而黄门在这座塔里从来不是稀缺资源。红钥匙不同：地图 6 把对 5 道门，
  // 而且 40/41/45 三道必开，走岔一条就真的会缺一把——秤上那一把是兜底（见 main.js 4891）。
  // 判据交给闸门（check.js「钥匙账」）：富余 ≥1.5 倍的钥匙类货品不许上架，缺钥匙（门比钥匙多）直接红。
  const shop = [
    { id: 'rkey', name: '红钥匙', emoji: '🔑', price: 5, step: 1, key: 'r' },  // 🗝️ 黑钥匙→🔑（UI 红色区分）
    { id: 'potion', name: '红药水', emoji: '🩸', price: 3, step: 1, hp: 3 },
    // 2026-12-11 难度重做：训练价 = 每座塔的第一道经济题。
    // 旧价 8/16 走完全塔还能剩几十金——训练白送，攻防只靠宝石。
    // 新价按塔入场强度定：锈塔第 1 只就能买到（教「钱 → 数值」这条兑换），
    // 灰塔起价格跳到宝石的 4 倍上下——「打这层的怪攒钱，还是绕开省血」从灰塔开始是道真选择题。
    // 区域物价 areaMul（×1.0/1.22/1.48/1.75）照旧叠乘，主塔训练自然落到 170/340 上下。
    { id: 'atk', name: '力量训练', emoji: '🗡️', price: 14, step: 3, atk: 1 },
    { id: 'def', name: '护甲强化', emoji: '🛡️', price: 24, step: 4, def: 1 },
    { id: 'blockbook', name: '半部盾谱', emoji: '📖', price: 15, block: true, once: true },
    // 战备罗盘（2026-11-28）：撞怪不再每场弹面板，战前决策收成「右侧一个开关」。
    // 这件货就是开关的钥匙——16 金，第 3 层起上架（第一个货摊就摆出来，让玩家看见这条路）。
    // 它不授予格挡：没学盾谱的人买了也只会白打，买后的提示条会当场说明（见 main.js 的 buy 分支）。
    { id: 'tactic', name: '战备罗盘', emoji: '🧭', price: 16, relic: 'tactic', once: true, minFloor: 3 },
    { id: 'ember', name: '余烬灯芯', emoji: '🔥', price: 12, relic: 'ember', once: true },
    // 窥探之镜：既是道具也是遗物（relic: 'scout'）——2026-11-17 把它从祭坛池里摘掉时留了话
    // 「仍可在秤那里买到」，但只挂了 codex 没挂 relic，于是图鉴第 11 格永远是 ○（分母算它、途径不存在）。
    // 现在买它就是「拿到无名之镜」这一件遗物：图鉴可达、顶栏有 chip，数值仍只有情报一项。
    { id: 'codex', name: '窥探之镜', emoji: '🔮', price: 10, codex: true, relic: 'scout', once: true },
    { id: 'bigpotion', name: '大血瓶', emoji: '🩸', price: 7, step: 1, hp: 6, minFloor: 7 },
    { id: 'holywater', name: '圣水', emoji: '🩸', price: 15, step: 2, hp: 10, minFloor: 11 },
    { id: 'heartshard', name: '塔心碎片', emoji: '🩷', price: 26, heartShard: true, once: true, minFloor: 12 },
  ];

  // ---------- 每台秤摆什么（2026-12-11）----------
  // 用户报：「第二层和第三层的商店功能类似，这样设定就很无聊，不同商店该有不同的内容。」
  // 旧实现只有「矮塔白名单 + minFloor 一刀切」：四样货在塔内第 2 层就全上齐，
  // 于是锈塔 2/3/4/5 四台秤一模一样（闸门只量件数，量不出「四台摆的是同一批货」）。
  // 现在按「塔 id:塔内层号」给每台秤一张显式货单——摊是有性格的，玩家踩上去才知道今天有什么。
  // 三条硬规矩（tools/check.js 逐条量，不靠自觉）：
  //   ①同塔内每台秤的货单不许完全相同（内容要变，不是件数要变）；
  //   ②货单里的货必须够得着（过 minFloor、矮塔过 TOWER_SHOP_IDS 白名单）——写错就是静默失货；
  //   ③一次性 / 能力类货（盾谱·罗盘·灯芯·镜·碎片）至少在一台秤上架，否则是「买不到的死货」。
  // 药水与训练（potion/atk/def）仍摊摊都有：它们是「钱 → 数值」的地基，玩家不该为了补一口血跑图。
  // 顺序＝面板上的行序：药水永远第一行（最先要找的那一件）。
  const stallGoods = {
    // 锈塔（教学塔，5 层）：2 层换攻与情报 → 3 层学守 → 4 层打 → 5 层 Boss 前最后一次整备
    'rust:2': ['potion', 'atk', 'codex'],
    'rust:3': ['potion', 'def', 'blockbook', 'tactic'],
    'rust:4': ['potion', 'atk', 'ember'],
    'rust:5': ['potion', 'atk', 'def'],
    // 灰塔（8 层）：进门先给血与攻，7 层是「带药」的摊，8 层 Boss 前补防与盾谱
    'ash:6': ['potion', 'atk', 'def'],
    'ash:7': ['potion', 'bigpotion', 'ember'],
    'ash:8': ['potion', 'atk', 'def', 'blockbook'],
    // 钟塔（13 层）：2 层基础、7 层成套（盾谱 + 罗盘）、9 层情报、10 层灯、11 层圣水、13 层 Boss 前碎片
    'bell:2': ['potion', 'atk', 'def'],
    'bell:7': ['potion', 'bigpotion', 'blockbook', 'tactic'],
    'bell:9': ['potion', 'atk', 'codex'],
    'bell:10': ['potion', 'def', 'ember'],
    'bell:11': ['potion', 'holywater', 'atk'],
    'bell:13': ['potion', 'def', 'holywater'],
    // 无名塔（20 层，主塔）：红钥匙摊摊都有（红门兜底，缺一把就是死路），其余按层给性格
    'main:3': ['potion', 'atk', 'def', 'blockbook', 'tactic', 'rkey'],
    'main:4': ['potion', 'atk', 'codex', 'rkey'],
    'main:10': ['potion', 'bigpotion', 'atk', 'rkey'],
    'main:11': ['potion', 'holywater', 'def', 'rkey'],
    'main:15': ['potion', 'atk', 'heartshard', 'rkey'],
    'main:18': ['potion', 'def', 'holywater', 'ember', 'rkey'],
    'main:19': ['potion', 'atk', 'def', 'holywater', 'rkey'],
    'main:20': ['potion', 'atk', 'def', 'holywater', 'heartshard', 'rkey'],
  };

  // 每台秤的招牌句（2026-12-11）：货不一样，话也得不一样——
  // 玩家进第二台秤时，第一眼要认出「这台不是刚走的那台」。没有让价时显示在让价那一行。
  const stallSign = {
    'rust:2': '旧秤擦得发亮，三张价目都是新墨。',
    'rust:3': '秤底下压着一块盾牌拓片。',
    'rust:4': '秤边搁着半盏没点完的灯。',
    'rust:5': '守炉的把最后一锅汤温在秤边。',
    'ash:6': '灰渣里翻出来的一台秤，还认得金币。',
    'ash:7': '秤上盖着一块湿布，底下是药瓶。',
    'ash:8': '秤被灰糊了半边，价钱却清楚。',
    'bell:2': '一台跟着钟摆晃的秤。',
    'bell:7': '秤盘里垫着半卷盾谱。',
    'bell:9': '镜面朝下扣在秤上。',
    'bell:10': '秤钩上挂着一只旧灯芯。',
    'bell:11': '秤边摆着三个空圣水瓶。',
    'bell:13': '钟停了，秤还在走。',
    'main:3': '秤是冷的，价目是新的。',
    'main:4': '镜子和红钥匙摆在同一边。',
    'main:10': '秤盘里积着大血瓶的印子。',
    'main:11': '圣水的潮气从秤缝里冒出来。',
    'main:15': '秤上压着一小块会跳的石头。',
    'main:18': '秤边堆着烧剩的灯芯。',
    'main:19': '锁芯后面搬出来的一台秤。',
    'main:20': '塔顶的秤，最后一次称你的钱。',
  };

  // 摊的键：「塔 id:塔内层号」。引擎 / 面板 / 闸门都用这一处拼法，别各自拼字符串。
  const stallKeyOf = (fi) => {
    const t = towerOf(fi);
    return t ? t.id + ':' + floorNo(fi) : '';
  };

  // ---------- 图鉴「来路」现算（2026-12-01 14:5x）----------
  // 铁律 G-14 ⑮：指路的那一句必须现算。九条遗物来路原先写死的是**进度号**，而那一行同时写着
  // 塔名，两种刻度同行还顶掉塔内层号 ⇒ 玩家照字面在钟塔找「第 21 层」（钟塔只有 13 层）。
  // 落点只从地图出：找那块砖在第几层，层号只从 floorNo 出。
  const floorWith = (ch) => floors.findIndex((f) => f.map.some((row) => row.includes(ch)));
  const siteOf = (ch, tail) => {
    const i = floorWith(ch);
    if (i < 0) return ''; // 砖被删了就不编造来路（code-test 有「每块遗物砖都还在」的断言兜着）
    return `${towerOf(i).name} · 第 ${floorNo(i)} 层${tail || ''}`;
  };
  // 行李堆：同一句要覆盖全部 `X` 层，按塔归组（实况：锈塔 4 · 灰塔 5 · 钟塔 8 · 无名塔 11/13）
  // 2026-12-12 前全图只有 1 处 X ⇒ 12-11 的「遗物可叠加」玩家一局拿不到第二层；补到 5 处后
  // 三选一 × 5 次才有撞上同一件的可能。check.js 钉「每塔至少 1 处、全图 ≥5 处」防再丢。
  const pileSiteText = () => {
    const groups = [];
    floors.forEach((f, i) => {
      if (!f.map.some((row) => row.includes('X'))) return;
      const t = towerOf(i).name;
      let g = groups.find((x) => x.t === t);
      if (!g) { g = { t, ns: [] }; groups.push(g); }
      g.ns.push(floorNo(i));
    });
    return groups.map((g) => `${g.t} ${g.ns.join('/')}`).join(' · ');
  };
  // 货摊分层：`minFloor` 判的是**塔内层号**（与 engine 的货架分级同一判据），所以这里也按 floorNo 比，
  // 不能拿进度号比——否则钟塔/无名塔的 minFloor 会把锈塔的摊错判成不够格。
  const stallFloors = floors.map((f, i) => (f.map.some((row) => row.includes('M')) ? i : -1)).filter((i) => i >= 0);
  // 「地上摊着一本盾谱」的层（`j` 砖，进度号）——与 stallFloors 同一条规矩：只许从地图现算。
  // 2026-12-03 07:2x：格挡那六句提示一直写「第 2 层有半部盾谱，或去第 4 层找掌柜买」，实测三条全错：
  // `j` 砖只有锈塔第 2 层一处、齿塔货架根本不卖盾谱（engine 的 TOWER_SHOP_IDS 只有药/攻/防）、
  // 灰塔钟塔连砖都没有 ⇒ 玩家在灰塔缺血时被指去两台只卖前两样东西的旧秤。
  const bookFloors = floors.map((f, i) => (f.map.some((row) => row.includes('j')) ? i : -1)).filter((i) => i >= 0);
  // 「本塔、当前层及以下、货单里有这件货的摊」（0 基地图下标，由近到远）。
  // 2026-12-12：指路方（卡关条）只许在这个集合里挑，且挑完还得过「玩家现在走不走得到」那一关——
  // 那一关要活的玩家状态（哪只怪还没死、站在哪），只能在 main.js 做，这里只给「结构上有哪些候选」。
  const stallsInTower = (floor, need) => {
    const fi = Math.floor(Number(floor));
    if (!isFinite(fi) || fi < 0 || fi >= floors.length) return [];
    const t = towerOf(fi);
    return stallFloors.filter((f) => towerOf(f) === t && f <= fi
      && (!need || (stallGoods[stallKeyOf(f)] || []).indexOf(need) >= 0));
  };
  // 「本塔最近的那台秤」：当前层及以下最近的；下面一台都没有就用本塔第一台（往上走得给落点）。
  // 主塔也要这一份：main.js 的 nearestShopFloor 原先拿**全图** stallFloors 比，
  // 站在无名塔第 1 层会被指去钟塔第 13 层（跨塔的层号，玩家根本走不过去）。
  const nearestStall = (floor) => {
    const list = stallsInTower(floor);
    if (list.length) return list[list.length - 1];
    const fi = Math.floor(Number(floor));
    if (!isFinite(fi) || fi < 0 || fi >= floors.length) return -1;
    const t = towerOf(fi);
    const up = stallFloors.filter((f) => towerOf(f) === t);
    return up.length ? up[0] : -1;
  };
  // need（可选）：只认**货单里有这件货**的摊——2026-12-11 起各摊货不同，
  // 「本塔最近的秤在第 3 层」这句话在「那台秤不卖护甲」时就是假话（卡关指引用它）。
  // 「最近」仍是「当前层及以下最近的；下面没有就往上找第一台」。
  const stallInTower = (floor, need) => {
    const list = stallsInTower(floor, need);
    if (list.length) return list[list.length - 1];
    // 入口取整：`towerOf` 用 indexOf，非整数找不到塔会兜底成最后一座（主塔）——
    // 与 03:27 `floorLabel` 那条同族，别让一个 3.7 变成「无名塔第 4 层」。
    const fi = Math.floor(Number(floor));
    if (!isFinite(fi) || fi < 0 || fi >= floors.length) return -1;
    const t = towerOf(fi);
    const up = stallFloors.filter((f) => towerOf(f) === t && f > fi
      && (!need || (stallGoods[stallKeyOf(f)] || []).indexOf(need) >= 0));
    return up.length ? up[0] : -1;
  };
  // 「本塔的盾谱在哪」：地面砖（`j`）→ 摊货（只有主塔的货架有它）→ 没有。
  // 三态一处判，文案只许引用这里的结论（层号一个都不许抄）。
  const blockSourceInTower = (floor) => {
    const fi = Math.floor(Number(floor));
    if (!isFinite(fi) || fi < 0 || fi >= floors.length) return { kind: 'none', floor: 0 };
    const t = towerOf(fi);
    const brick = bookFloors.filter((f) => towerOf(f) === t);
    if (brick.length) return { kind: 'brick', floor: floorNo(brick[0]) };
    // 2026-12-11：盾谱 2026-12-08 起就上了矮塔货架，且各摊货单不同 ⇒ 判据改成
    // 「本塔有没有一台秤的货单里写着 blockbook」，不再读 main 标记（那个标记已经答不对了）。
    const s = stallInTower(fi, 'blockbook');
    if (s >= 0) return { kind: 'shop', floor: floorNo(s) };
    return { kind: 'none', floor: 0 };
  };
  Object.keys(relics).forEach((id) => {
    const r = relics[id];
    if (r.at) {
      // 「随机」两字别删：main.js 的 RANDOM_POOL 是按这个子串认出「行李堆五件」的
      r.from = r.at === 'X'
        ? `行李堆三选一（${pileSiteText()}，随机）`
        : siteOf(r.at, r.tail);
      // 「最早能在第几层拿到」＝**进度号**（1–46，跨塔可比）：图鉴「下一件」按它排近的先说。
      // 行李堆是随机池（五个 `X` 位）：没有固定层 ⇒ 0，永远垫底并标「随缘」。
      r.no = r.at === 'X' ? 0 : floorWith(r.at) + 1;
      return;
    }
    // 货摊卖的：`no` 与 `from` 同源——都是「第一台够格的摊」，别再手写那句「掌柜的货摊 · N 金」。
    // 2026-12-03 04:5x：那句只写了摊名与价钱，**没写在哪一层**——玩家照「下一件」去攒钱，
    // 攒够了却不知道往哪层走（地图上的遗物都写着「钟塔 · 第 8 层」，只有这三件没有）。
    const item = shop.find((x) => x.relic === id);
    if (!item) return;
    const i = stallFloors.find((f) => (stallGoods[stallKeyOf(f)] || []).indexOf(item.id) >= 0);
    r.no = i == null ? 0 : i + 1;
    // 措辞压到 11 字（与旧句「掌柜的货摊 · 100 金」同长）：图鉴首屏在 320×480 上只剩 4px 余量，
    // 多一个字就让「跳转签」掉出视口（实测 +8px 直接红）。「<塔> 第 N 层摊」也正是薇洛那句话的说法
    // （「第四层摊上有面镜子」），玩家不用再认一个方位词。
    r.from = r.no ? `${floorLabel(r.no)}摊 · ${item.price} 金` : '掌柜的摊';
  });

  // 落脚残影（2026-12-01）：数值从渲染层搬到这里。
  // 为什么数值属于 data 而不属于 render：间距与寿命本质是**步速的函数**——将来加「加速靴 / 传送」
  // 这类机制时，残影要跟着变密变短，改的是这一处；tools/trail-check.js 也从这里读，
  // 量具量的永远是线上真正生效的那组数，不会出现「改了 data 量具还在量旧常数」。
  const trail = { gap: 0.3, lifeMs: 500, max: 8, alpha: 0.9, falloff: 0.7 };

  // 击杀金币的「塔内纵深加成」（2026-12-12 用户：「不同难度的怪物掉落的金币应该不同才对，
  // 现在怎么是一样的」）。
  // 实情是两条叠在一起：
  //   ① 12-11 的逐层基准把**同层所有怪抬到差不多一样贵**（每层每击至少 1 伤、至少 2 回合），
  //      所以同一层里铁屑虫与咬铁的真实代价接近，钱也就一样；
  //   ② `m.gold` 是一只怪**一辈子一个值**，从第 1 层涨到第 5 层厚度翻了五倍，赏钱一分没动。
  // 只改②（这条），不动①（那条是防零伤的地基）：塔内第 1–2 层 +0、第 3–4 层 +1、第 5 层起 +2。
  // 加的是**平金币**，不进塔 mul 那个乘区（那是跨塔物价，rust ×1 / 主塔 ×14），
  // 否则主塔一只怪能多掉 14 金；现在深塔只 +2，相对影响越来越小，正是想要的形状。
  const GOLD_DEPTH_STEP = 2;   // 每几层 +1
  const GOLD_DEPTH_MAX = 2;    // 封顶
  function goldBonus(floor) {
    const f = floor == null ? 0 : floor;
    const t = towerOf(f);
    if (!t || !t.floors) return 0;
    const i = t.floors.indexOf(f);
    if (i < 0) return 0;
    return Math.min(GOLD_DEPTH_MAX, Math.floor(i / GOLD_DEPTH_STEP));
  }

  return { LEGEND, PALETTE, kindColor, TRAITS, monsters, monAt, items, relics, relicLayerMax, altarPool, rings, ringPools, levelExp, growth, floors, chapters, towers, towerOf, floorNo, progressNo, depthText, floorLabel, howtoText, vows, vowBountyOf, events, shop, stallGoods, stallSign, stallKeyOf, npcs, npcOn, hpLowShare, trail, stallFloors, bookFloors, stallInTower, stallsInTower, nearestStall, blockSourceInTower, goldBonus };
})();
