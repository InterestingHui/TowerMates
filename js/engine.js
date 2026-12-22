// TowerMates · 魔塔 —— 核心逻辑（不依赖 DOM，可在 Node 里跑平衡性模拟）
// v0.4：遗物 / 动态价格 / 本层快照 / 存档节流 / 剧情道具通用化
(function () {
  const D = window.GAME_DATA;
  const SAVE_KEY = 'towermates_save_v3';
  const LEGACY_KEY = 'towermates_save_v2';

  // 地图尺寸（2026-11-30 竖屏长方形化）：不再假定 11×11。
  // 每张图自带宽高，访问它之前先 useMap()，之后 MW（列）/ MH（行）就是这张图的边界。
  let MW = 11;
  let MH = 11;
  function useMap(m) {
    if (m && m.length) {
      MH = m.length;
      MW = (m[0] && m[0].length) || 11;
    }
    return m;
  }
  // 三种「踩上去开店」的砖：普通摊 M、器阁 `<`、行商秤 `>`（后两者 2026-12-21）
  const isShopTile = (ch) => ch === 'M' || ch === '<' || ch === '>';
  const mapW = (m) => (m && m[0] ? m[0].length : 11);
  const mapH = (m) => (m ? m.length : 11);

  let s = null;
  let hooks = {};
  let saveTimer = null;

  // ---------- 同一浏览器开两页：谁在写这一档 ----------
  // 2026-11-15 实测（tools/tab-check.html）：两页各自把整份状态揣在内存里、各自每 350ms 自动存档，
  // 于是「谁后写谁说话」——A 页停在半小时前，B 页在另一页玩到第 5 层，A 走一步就把 B 的半小时
  // 静默抹掉，两边都没有一句提示（连漏斗里都查不出）。存档里记一个写者页 id（s.w），
  // 只有自己还是写者时才允许落盘；被别人顶掉就停写 + 交给 UI 说清（引擎不依赖 DOM）。
  const TAB_ID = 't' + Math.random().toString(36).slice(2, 8);
  const tabId = () => TAB_ID;
  let saveConflict = false;   // 本页是否已被别的页面顶掉（停写中）
  let conflictCb = null;      // main 注册：负责弹面板 / 记漏斗
  let forceNextWrite = false; // 「开局 / 继续 / 夺回」是玩家的明确选择，那一次写必须放行
  let foreignSaveAt = 0;      // 最近一次「收到另一页写档」的时刻（storage 事件）
  let foreignSaveWriter = '';

  function setHooks(h) { hooks = h || {}; }
  function emit(type, payload) { if (hooks.onEvent) hooks.onEvent(type, payload); }

  const floorMaps = () => D.floors.map((f) => f.map.map((row) => row.split('')));

  // ---------- 开局微变（P-A / 打 S-D1「前 3 层每局逐格相同」）----------
  // 只挪「散落的拾取物」（红药水 / 金币），地图骨架、怪物、门、商店、祭坛、楼梯、总道具量全部不动：
  // 改的是「先走哪边、先捡什么」，第二局开局不再是逐格照抄已知解，且不碰任何数值。
  // 种子 0 = 保持原版布局（需要可复现读数的工具场景用它要回原图）。
  const FREE_PICKUPS = ['p', '$'];
  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 「今日一塔」要的是「同一天谁抽到的东西一样」，所以这类抽取必须能按种子复现；
  // 普通局没有 rngSeed，原样走 Math.random（行为一字不改）。
  // 计数 rngN 跟着存档走：中途刷新/续玩，后续抽取仍接在同一条序列上，不会整段重摇。
  function nextRand() {
    if (!s || !s.flags || typeof s.flags.rngSeed !== 'number') return Math.random();
    s.flags.rngN = (s.flags.rngN || 0) + 1;
    const r = mulberry32((s.flags.rngSeed ^ Math.imul(s.flags.rngN, 0x9E3779B1)) | 0);
    return r();
  }

  function shufflePickups(map, seed) {
    useMap(map);
    if (!seed || !map) return false;
    // 有起点的那层（第 1 层）起点周围 3×3 保持原样：开局 60 秒的教学节奏（教练卡→首战）不跟着变。
    // 2026-12-08 真 bug：旧版只认 '@'，但照搬经典图后矮塔起点是 'n'（锈塔/灰塔/钟塔第 1 层），
    // 排除中心落到图外 (-9,-9) ⇒ 起点周围没被保护，道具随机洗到脸上（玩家满血被迫白吃血药）。
    // 现在 '@' 与 'n' 都认。没有起点的层仍把排除中心放图外，不白扣候选格。
    let sx = -9, sy = -9;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (map[y][x] === '@' || map[y][x] === 'n') { sx = x; sy = y; }
    }
    const cells = [];
    for (let y = 1; y < MH - 1; y++) {
      for (let x = 1; x < MW - 1; x++) {
        if (map[y][x] !== '.') continue;
        if (Math.abs(x - sx) <= 1 && Math.abs(y - sy) <= 1) continue;
        cells.push([x, y]);
      }
    }
    const from = [];
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        if (FREE_PICKUPS.indexOf(map[y][x]) >= 0) from.push({ x: x, y: y, ch: map[y][x] });
      }
    }
    if (!from.length || from.length > cells.length) return false;
    const rnd = mulberry32(seed);
    for (let i = cells.length - 1; i > 0; i--) {
      const j = (rnd() * (i + 1)) | 0;
      const t = cells[i]; cells[i] = cells[j]; cells[j] = t;
    }
    // 先清空原位再摆：两件物件不会落到同一格（候选位已洗牌，逐个取头部）
    from.forEach((o) => { map[o.y][o.x] = '.'; });
    from.forEach((o, i) => { map[cells[i][1]][cells[i][0]] = o.ch; });
    return true;
  }
  // 旧名保留：工具/单测里还叫它 shuffleFloor1
  function shuffleFloor1(map, seed) { return shufflePickups(map, seed); }

  // 第 2–3 层：各派生一颗子种子，三层布局互不牵连（又不是同一个洗牌结果）
  const SUBSEED_F2 = 0x5BF03635, SUBSEED_F3 = 0x1B56C4E9;
  function subSeed(base, x) { const v = (base ^ x) | 0; return v === 0 ? 1 : v; }

  function newGame(vow, opts) {
    const v = D.vows[vow] ? vow : 'none';
    const mapSeed = opts && typeof opts.seed === 'number' ? opts.seed : (Math.random() * 1e9) | 0;
    // 今日一塔：带着日期键进来，本局的地图换位 / 路遇 / 锁环与祭坛候选 / Boss 台词全部按同一颗种子复现
    const daily = opts && typeof opts.daily === 'string' && opts.daily ? opts.daily : null;
    // 2026-11-28 多塔：新局从第一座矮塔（锈塔）开始，属性取该塔的起始值。
    // 主塔的 12 层索引没有动，矮塔接在末尾（13–21），所以这里只是把起点从 0 换成 13。
    // opts.tower：工具/单测可以直接从主塔开局（默认仍是玩家路径：第一座矮塔）。
    // opts.carry：玩家从「打过的小塔」直接开局时，把它前面的塔视为已走通——印记一并带上。
    //   这样从灰塔开局是 16/14/1350（14/12/1200 + 锈印），和文档里的成长曲线同一条线；
    //   工具不传 carry，从主塔开局仍是 10/10/1000 的裸基线（单测与 sim --main 要的是原始数值）。
    const first = (opts && opts.tower && D.towers.find((t) => t.id === opts.tower)) || D.towers[0];
    const pre = (opts && opts.carry)
      ? D.towers.slice(0, Math.max(0, D.towers.indexOf(first)))
      : [];
    s = {
      floor: first.floors[0], x: 1, y: 1,
      hp: first.start.hp, maxHp: first.start.maxHp, atk: first.start.atk, def: first.start.def,
      gold: 0, exp: 0, level: 1,
      // 2026-12-08 用户报障「第一层吃完钥匙、重选塔进来钥匙归零」：钥匙是跨塔的随身物，
      // 重进塔（立誓页带 carry）时必须继承上一局剩下的那几把；首次开局 / 每日一塔不传，
      // 仍是 1 黄 0 红。血攻防按新塔 start 重置是多塔成长的既定曲线，不动。
      keys: (opts && opts.keepKeys)
        ? { y: Math.max(0, opts.keepKeys.y | 0), r: Math.max(0, opts.keepKeys.r | 0) }
        : { y: 1, r: 0 },
      maps: floorMaps(),
      over: false, won: false, ending: null,
      flags: {
        vow: v, rings: [], phaseSeed: daily ? mapSeed : (Math.random() * 1e9) | 0,
        hasBlock: false, mapSeed: mapSeed,
        rngSeed: daily ? mapSeed : null, rngN: daily ? 0 : null,
        daily: daily,
        // 塔群进度：当前塔 / 已通关的矮塔 / 已带走的印记
        tower: first.id,
        towersCleared: first.main ? ['rust', 'ash', 'bell'] : pre.map((t) => t.id),
        marks: pre.map((t) => t.mark.id),
        // 血线：逐层「进门时还剩多少」，死亡页用它说「血从哪一层起不够」（见 changeFloor）。
        // 新局必须是空表——它是这一局的账，不是账号的账。
        hpT: [],
      },
      ver: 5,
      steps: 0,
      startedAt: Date.now(),
      activeMs: 0,
      snap: null,
      floorEnter: null,
      // 借一臂（广告位 aid）：这一层临时借来的攻/防，离开这层就还回去。
      // 存顶层、不存 flags —— restoreFloor 会用本层快照整份覆盖 flags，
      // 记在那儿等于死一次就把借的力洗成永久（见 borrowStat 上方的账）。
      adBuf: null,
      wd: WD,           // 数值世界（见旧档守卫 oldWorldSave）：换尺度必须换它，否则旧档能混进来
      w: TAB_ID,        // 这一档由本页写（另一页拿到它会停写并提示）
      savedAt: 0,
    };
    // 开新局是玩家的明确选择：这一页从此拥有这一档，哪怕另一页刚写过（那次写会把它顶掉）
    saveConflict = false;
    forceNextWrite = true;
    // 主塔前 3 层「先走哪边、先捡什么」每局都不同（今日一塔=同一天同一座塔）：
    // 第 1 层用主种子（工具场景传 seed 0 即原版布局），第 2/3 层各派生一颗子种子。
    // 矮塔不洗牌：三座小塔是教学，每局同一张图才教得会。
    shufflePickups(s.maps[0], mapSeed);
    shufflePickups(s.maps[1], subSeed(mapSeed, SUBSEED_F2));
    shufflePickups(s.maps[2], subSeed(mapSeed, SUBSEED_F3));
    const p = standAtEntry(s.maps[s.floor], first.main ? '@' : 'n', !first.main);
    s.x = p.x; s.y = p.y;
    save();
    emit('newgame');
    return s;
  }

  // ---------- 入口落点（两条路径共用）----------
  // 主塔第 1 层的 `@` 只是「起点标记」，清掉就行。
  // 矮塔第 1 层的 `n` 不一样：它既是进来的门，也是**出塔的门**（踩上去 ⇒ changeFloor(-1)
  // ⇒ towerExit）。原先两条路径都把它清成 `.`，等于「进塔那一刻出口就没了」——
  // 打到一半打不动守门的轮时，唯一的出路只剩送死（2026-11-29 加练游戏性修）。
  // 现在：门留着，人就站在门上——和「上楼落在目标层的 n 砖上」是同一条惯例，
  // 不引入第二种落点规则（试过「站到门旁边那一格」，锈塔/灰塔的门厅是齿轮的一条窄槽，
  // 左右都是墙、头上就是怪，等于把第一次移动变成强制战斗）。
  // `walkAlong` 的寻路本来就不许踩楼梯（engine 1896 行），所以只有玩家自己往回走才会踩到门。
  function standAtEntry(map, entryCh, keepDoor) {
    useMap(map);
    let ex = -1, ey = -1;
    for (let y = 0; y < MH && ey < 0; y++) {
      for (let x = 0; x < MW; x++) if (map[y][x] === entryCh) { ex = x; ey = y; break; }
    }
    if (ey < 0) return { x: 1, y: 1, door: false };
    if (keepDoor) return { x: ex, y: ey, door: true };
    map[ey][ex] = '.';
    return { x: ex, y: ey, door: false };
  }

  // ---------- 塔群 ----------
  // 矮塔独立成长：进塔时属性回到该塔的 start，只带走已获得的印记。
  // 这样新手不会在塔一攒的属性把塔三打穿，也不会因为「换塔」觉得自己忽然变弱——
  // 每座塔的起始值本身在递增，印记是额外的、明写在结算页上的那一份。
  const towerById = (id) => D.towers.find((t) => t.id === id) || null;
  function markBonus() {
    const ids = (s && s.flags && s.flags.marks) || [];
    let atk = 0, def = 0, maxHp = 0;
    D.towers.forEach((t) => {
      if (t.mark && ids.indexOf(t.mark.id) >= 0) {
        atk += t.mark.atk; def += t.mark.def; maxHp += t.mark.maxHp;
      }
    });
    return { atk, def, maxHp };
  }
  function canEnterTower(id) {
    const t = towerById(id);
    if (!t) return { ok: false, msg: '没有这座塔' };
    const cleared = (s && s.flags && s.flags.towersCleared) || [];
    if (t.main) {
      const need = D.towers.filter((x) => !x.main).map((x) => x.id);
      if (!need.every((x) => cleared.indexOf(x) >= 0)) {
        return { ok: false, msg: '三座矮塔还没走通，主塔的门不认你' };
      }
      return { ok: true };
    }
    const idx = D.towers.indexOf(t);
    if (idx <= 0) return { ok: true };
    const prev = D.towers[idx - 1];
    if (cleared.indexOf(prev.id) >= 0) return { ok: true };
    return { ok: false, msg: `先走通「${prev.name}」` };
  }
  function enterTower(id) {
    const r = canEnterTower(id);
    if (!r.ok) return r;
    const t = towerById(id);
    const b = markBonus();
    s.floor = t.floors[0];
    // 2026-12-11 用户：「取消血量上限的设定，血可以无限叠加」。
    // 换塔不再满血重来——血随身带走（塔起始血只作下限）。
    // maxHp 仍是「血条参考值」，**不随 hp 抬高**：百分比回血（上楼/锁环/锁匠）以它为底，
    // 若让它跟着血涨就成了正反馈（实测能把终局血推到 4000+，难度基准全废）。
    // 2026-12-21 用户报「每次切换层数，血就直接加了，越切越多」：旧写法 `… + b.maxHp`
    // 把印记的生命加成加在**当前血**上 ⇒ 退出再进同一座塔、每进一次白拿一遍三枚印记的合计 +16。
    // 印记是「这座塔的起始基准」（与攻防同一口径：重设，不是累加），起始血只作下限。
    s.hp = Math.max(1, s.hp || 0, t.start.hp + b.maxHp);
    s.maxHp = Math.max(1, t.start.maxHp + b.maxHp);
    s.atk = t.start.atk + b.atk;
    s.def = t.start.def + b.def;
    // 换塔＝属性按新塔起点重设：上一层借的那 1 点已经不在这两个数里，再扣一次就是倒扣
    s.adBuf = null;
    s.gold = 0; s.exp = 0; s.level = 1;
    s.keys = { y: t.main ? 1 : 0, r: 0 };
    s.flags.tower = id;
    s.flags.towerMax = s.flags.towerMax || {};
    s.flags.towerMax[id] = t.floors[0];
    s.flags.hasBlock = false;
    s.flags.rings = [];
    // 血线记账（2026-12-11 起血可跨塔带走）：上一座塔的读数仍作废——死亡页说的是「这一座塔从哪层开始血不够」
    // 留着上一座塔的读数会让死亡页说「血从锈塔第 4 层起就不够用了」——而那一刻血是满的。清空。
    s.flags.hpT = [];
    // 每座塔自己的一份账：遗物、商店涨价记录、格挡/祭坛/路遇的按层标记都不跨塔。
    // 只清这两类前缀 + 本塔的按层标记，别把成就/塔群进度清掉。
    Object.keys(s.flags).forEach((k) => {
      if (k.indexOf('relic_') === 0 || k.indexOf('buy_') === 0 || k.indexOf('art_') === 0) delete s.flags[k];
    });
    delete s.flags.portableShop;
    t.floors.forEach((fi) => {
      Object.keys(s.flags).forEach((k) => {
        // 按层的三种键都要清：`guard_fN`（架盾）/ `block_fN`（老的布尔）/ `block_nN`（新的计数）。
        // 2026-12-12 10:1x 自检抓到：`block_n` 不以 `_f` 结尾，第二趟进同一座塔时上一趟的次数还在，
        // 而 `blockUsedAt` 优先读它 ⇒ 该层的格挡额度凭空是空的、整层不摆格挡卡（玩家只会觉得「这层不能挡」）。
        if (k.endsWith('_f' + fi) || k === 'block_n' + fi) delete s.flags[k];
      });
      s.maps[fi] = D.floors[fi].map.map((row) => row.split(''));
    });
    // 与 newGame 完全同一步（抽成 standAtEntry，两份实现不许一份留门一份清门）：
    // 矮塔的门留着，人站在门旁边——否则「进塔即锁死」，打不动守门的轮就只能送死。
    const p = standAtEntry(s.maps[s.floor], t.main ? '@' : 'n', !t.main);
    s.x = p.x; s.y = p.y;
    s.over = false; s.won = false; s.ending = null;
    s.snap = null;
    s.floorEnter = null;
    save();
    emit('newgame');
    return { ok: true, tower: t, marks: b };
  }
  // 踩上塔门：记通关、发印记。重复进已通关的塔不会再发一次。
  function towerClear() {
    const t = s ? D.towerOf(s.floor) : null;
    if (!t || t.main) return null;
    const cleared = s.flags.towersCleared || (s.flags.towersCleared = []);
    const first = cleared.indexOf(t.id) < 0;
    if (first) {
      cleared.push(t.id);
      const marks = s.flags.marks || (s.flags.marks = []);
      if (marks.indexOf(t.mark.id) < 0) marks.push(t.mark.id);
    }
    save();
    return { tower: t, first, mark: t.mark, cleared: cleared.slice() };
  }
  function towerExit() {
    const t = s ? D.towerOf(s.floor) : null;
    if (!t || t.main) return null;
    save();
    return { tower: t };
  }
  function marks() {
    return ((s && s.flags && s.flags.marks) || []).map((id) => {
      const t = D.towers.find((x) => x.mark && x.mark.id === id);
      return t ? t.mark : null;
    }).filter(Boolean);
  }

  // ---------- 存档校验：坏档一律挡在「进游戏」之前 ----------
  // 玩家本地的 v5 存档会被三件事弄坏：跨版本字段增删、写入中途被关掉（JSON 半截）、
  // 以及手改 localStorage（改血/改余烬是常见玩法）。旧实现只核 ver 与层数，坏字段直接进游戏——
  // 实测 floor=99 会让 tile() 抛错（渲染白屏）、hp 变 null 会让角色一进层就死、snap 残缺会让
  // 「从这一层重来」一点就崩。所以校验分两级：
  //   **档本身不可信**（结构/关键数值坏了）→ 拒绝读取并隔离，让玩家开新局；
  //   **只是缺字段或越界**（老版本没这些字段、手改出负数）→ 就地归一，不轻易让人丢进度。
  const isFiniteNum = (v) => typeof v === 'number' && isFinite(v);
  // 这四项缺失/非数 = 这档不可信（血量与攻防决定一切，楼层绑死地图）；
  // 其余数值（金币/经验/等级/步数/生命上限）缺失按默认补齐即可，不因此丢档。
  const NEED_NUM = ['hp', 'atk', 'def', 'floor'];

  // maps 是三层结构：[楼层][y][x]，每格一个字符。
  // 宽高按**这一层的标准图**核（旧世界 11×11、新世界 9×15 并存，不能拿一个常数套所有层）——
  // 尺寸不对的老档/手改档仍然整份拒收，行为与从前一致。
  function okMaps(maps) {
    if (!Array.isArray(maps) || maps.length !== D.floors.length) return false;
    for (let i = 0; i < maps.length; i++) {
      const grid = maps[i];
      const ref = D.floors[i].map;
      if (!Array.isArray(grid) || grid.length !== ref.length) return false;
      for (let y = 0; y < grid.length; y++) {
        const row = grid[y];
        if (!Array.isArray(row) || row.length !== ref[0].length) return false;
        for (let x = 0; x < row.length; x++) {
          if (typeof row[x] !== 'string' || row[x].length !== 1) return false;
        }
      }
    }
    return true;
  }

  // 这一层的地图尺寸是否与本版同号层一致（只看结构，不看格子内容——内容由 okMaps 管）
  function layerFits(grid, ref) {
    if (!Array.isArray(grid) || grid.length !== ref.length) return false;
    for (let y = 0; y < ref.length; y++) {
      if (!Array.isArray(grid[y]) || grid[y].length !== ref[y].length) return false;
    }
    return true;
  }

  // ---------- 数值世界戳（2026-12-11）----------
  // 12-03 22:00 把千级数值重做成小数值（开局 hp 10、首层怪血 4–12），**但存档版本号一直是 5**：
  // 换尺度之前写下的档（hp 3244 / atk 159）照样过 `ver !== 5` 这道唯一的版本闸，读进来就是
  // 「3244 血去打 4 血怪」——一路无伤通关、界面数字全离谱。榜那条路早就按世界戳分档了
  // （`challenge.WORLD = 2`），存档这条同源的路一直没人管。
  // 判据不能「缺戳一律拒收」：戳是今天才有的，今天之前写的**正常**档也没有它（会把它们一起枪毙）。
  // 所以分两问：①明确盖了别的世界戳 → 旧档；②没有戳 → 看**数值尺度**（本世界 46 层实测上限
  // Lv.19 / 上限 102+18×3 ≈ 160，旧世界第 1 层就 1000 起，400 是 2.4 倍余量）。
  const WD = 2;
  const OLD_WORLD_HP = 400;
  function oldWorldSave(p) {
    if (!p || typeof p !== 'object') return false;
    if (isFiniteNum(p.wd)) return p.wd !== WD;
    return isFiniteNum(p.maxHp) && p.maxHp >= OLD_WORLD_HP;
  }

  function sanitizeSave(p) {
    if (!p || typeof p !== 'object') return null;
    if (p.ver !== 5) return null;
    if (oldWorldSave(p)) return null;
    p.wd = WD;
    // 地图版次（2026-12-01）：11×11 → 11×15、13/22 层 → 46 层两次重画之后，老档逐层尺寸都对不上，
    // 从前是**整份拒收**——老玩家回来发现进度没了，首页还写「存档损坏」（档没坏，是这张图换了）。
    // 现在按层数分两路：层数不同＝版次不同，救回来；层数相同却尺寸不符＝真坏档，仍拒收。
    //   ① 层数少、且已有的每层都与本版同号层同尺寸 ⇒ 只补后面的新层（已走的路一字不动）
    //   ② 其余层数不同 ⇒ 数值与层号留下，地图整份换成本版初始图、本层快照作废
    //      （＝被放回本层入口，本层的怪与物复原），并留一个 mapReset 信号给界面说清
    if (!okMaps(p.maps)) {
      const numsOk = NEED_NUM.every((k) => isFiniteNum(p[k]))
        && p.atk >= 0 && p.def >= 0 && p.hp >= 0;
      if (!numsOk) return null;
      const arr = Array.isArray(p.maps) ? p.maps : [];
      if (arr.length === D.floors.length) return null;
      let fit = 0;
      const lim = Math.min(arr.length, D.floors.length);
      while (fit < lim && layerFits(arr[fit], D.floors[fit].map)) fit++;
      const fresh = (from) => D.floors.slice(from).map((f) => f.map.map((row) => row.split('')));
      if (arr.length < D.floors.length && fit === arr.length) {
        p.maps = arr.concat(fresh(arr.length));
      } else {
        p.maps = fresh(0);
        p.snap = null;
        p.mapReset = true;
      }
    }
    for (let i = 0; i < NEED_NUM.length; i++) if (!isFiniteNum(p[NEED_NUM[i]])) return null;
    if (p.atk < 0 || p.def < 0 || p.hp < 0) return null;
    // ---- 以下都是「可归一」，不是「不可信」 ----
    if (!isFiniteNum(p.gold) || p.gold < 0) p.gold = 0;
    if (!isFiniteNum(p.exp) || p.exp < 0) p.exp = 0;
    if (!isFiniteNum(p.level)) p.level = 1;
    if (!isFiniteNum(p.steps)) p.steps = 0;
    p.floor = Math.min(D.floors.length - 1, Math.max(0, Math.floor(p.floor)));
    p.steps = Math.max(0, Math.floor(p.steps));
    p.level = Math.max(1, Math.floor(p.level));
    p.hp = Math.round(p.hp);
    // 0 血＝死（2026-12-11 用户：「0 血还能战斗，这个逻辑和设计是不对的」）。
    // 小数血（连击 ×1.7 的年代留下的 0.4）在这一行被 Math.round 抹成 0，而 over 还是 false ——
    // 读档后人物站得住、走得动、能捡东西，只有撞「有伤害的怪」才被拒绝，等于半具尸体在塔里走。
    // 血是最硬的一条生死线：hp 见底就补上 over，主循环会把折戟页补回来（main.js continueGame 那条）。
    if (p.hp <= 0) { p.hp = 0; p.over = true; }
    // 2026-12-11 取消血量上限（血可无限叠加）之后的**血条参考值**口径：
    // maxHp 只是「这局最厚到过哪儿」的参考读数，百分比回血/锁环/血条宽度都以它为底。
    // 读档时**绝不能**把 maxHp 抬到当前 hp（旧写法 Math.max(p.hp, ...)）：那等于让血自己
    // 抬高回血的底 → 存档往返一次放大一轮 → 指数滚雪球（fuzz 20276954 把这些滚到 52 亿，
    // 实测 12000 步内 hp/maxHp 双双破 2e9，难度基准全废）。这里只做「保底 + 取整」。
    if (!isFiniteNum(p.maxHp) || p.maxHp <= 0) p.maxHp = 1000;
    p.maxHp = Math.max(1, Math.round(p.maxHp));
    if (!p.flags || typeof p.flags !== 'object') p.flags = {};
    const f = p.flags;
    // 本局峰值 hpPeak（2026-12-12 17:0x 起是血条 / 残血信号 / 基石之环共用的分母）：
    // 只在「不是有限正数」时按当前血重算。**不抬到 hp 之上**（那正是上面那条被禁的自激），
    // 也不设上限——它只是一把量血的尺，写坏了大不了尺子不准，不该让这一局读不进来。
    if (!isFiniteNum(f.hpPeak) || f.hpPeak <= 0) f.hpPeak = Math.max(1, p.hp || 0, p.maxHp || 0);
    if (!Array.isArray(f.rings)) f.rings = [];
    else f.rings = f.rings.filter((x) => typeof x === 'string');
    // 塔群进度：老档没有这三个字段 = 已经在主塔里的人（按已通关三座矮塔补），
    // 这样老玩家读档不会被扔回锈塔第 1 层。
    const towerIds = D.towers.map((t) => t.id);
    if (typeof f.tower !== 'string' || towerIds.indexOf(f.tower) < 0) f.tower = 'main';
    if (!Array.isArray(f.towersCleared)) f.towersCleared = ['rust', 'ash', 'bell'];
    else f.towersCleared = f.towersCleared.filter((x) => towerIds.indexOf(x) >= 0 && x !== 'main');
    if (!Array.isArray(f.marks)) f.marks = ['rust', 'ash', 'bell'];
    else f.marks = f.marks.filter((x) => towerIds.indexOf(x) >= 0 && x !== 'main');
    if (!Array.isArray(f.fr)) f.fr = [];
    // 借一臂（广告位 aid）：只认 {atk,def} 两个 0..3 的整数。残记录整份丢掉——
    // 丢掉只会让「这一层借的 1 点」被当成本层自带（最坏多 1 攻），不会让存档读不进来。
    if (p.adBuf && (typeof p.adBuf !== 'object'
        || !isFiniteNum(p.adBuf.atk) || !isFiniteNum(p.adBuf.def)
        || p.adBuf.atk < 0 || p.adBuf.def < 0 || p.adBuf.atk > 3 || p.adBuf.def > 3)) {
      p.adBuf = null;
    } else if (p.adBuf) {
      p.adBuf = { atk: Math.floor(p.adBuf.atk), def: Math.floor(p.adBuf.def) };
    }
    if (typeof f.hasBlock !== 'boolean') f.hasBlock = false;   // 格挡要学：老档缺字段＝未学会
    if (!isFiniteNum(f.eventEmber)) f.eventEmber = 0;
    if (!isFiniteNum(f.phaseSeed)) f.phaseSeed = (Math.random() * 1e9) | 0;
    if (!isFiniteNum(f.mapSeed)) f.mapSeed = (Math.random() * 1e9) | 0;
    if (!isFiniteNum(f.clean_kills)) f.clean_kills = 0;
    // 血线（死亡页用）：老档没有这一位＝没有读数，给空表（不是坏档）。坏行直接丢，
    // 别让一行脏数据把整份档判成损坏——它是**报表**，不参与任何结算。
    if (!Array.isArray(f.hpT)) f.hpT = [];
    else f.hpT = f.hpT.filter((r) => r && isFiniteNum(r.f) && isFiniteNum(r.hp)
      && isFiniteNum(r.m) && r.m > 0 && r.hp >= 0 && r.f >= 1 && r.f <= D.floors.length)
      .map((r) => ({ f: Math.floor(r.f), hp: Math.round(r.hp), m: Math.round(r.m) }));
    if (!isFiniteNum(f.rngSeed)) f.rngSeed = null;
    if (!isFiniteNum(f.rngN)) f.rngN = 0;
    // 窥探之镜 2026-11-18 起同时是遗物「无名之镜」。老档里已经买过镜子的（f.codex 为真）
    // 却没记 relic_scout——图鉴那一格不该因为存档的早晚而空着。纯粹补齐，镜子本来就不加数值。
    if (f.codex && !f.relic_scout) f.relic_scout = true;
    // 钥匙：老档的 b（蓝）并进 r；负数/非数夹回 0（手改出负钥匙＝免费开门）
    if (p.keys && typeof p.keys === 'object' && p.keys.b !== undefined) {
      p.keys.r = (p.keys.r || 0) + (p.keys.b || 0);
      delete p.keys.b;
    }
    if (!p.keys || typeof p.keys !== 'object') p.keys = { y: 0, r: 0 };
    p.keys.y = Math.max(0, Math.floor(isFiniteNum(p.keys.y) ? p.keys.y : 0));
    p.keys.r = Math.max(0, Math.floor(isFiniteNum(p.keys.r) ? p.keys.r : 0));
    // 站位：越界或落在墙里就挪到本层第一块空地（否则渲染与寻路都从坏坐标出发）。
    // 判据是「人能站在上面」，不是「这块地是空的」——玩家合法站位不只有 '.'：
    // 上下楼后脚在楼梯格（u/n）、逛完商店在摊位上（M）、选完祭坛（X）、路遇（?）、
    // 石座（K）、公主格（T）。早先只认 '.'，于是**在这些格子上存档、下次进来人物被挪到
    // 本层左上角**（上楼后关掉页面＝几乎必然发生）。实测：站 (8,9) 楼梯存档，读档落到 (1,1)。
    const map = useMap(p.maps[p.floor]);
    const STANDABLE = '.unMX?TK@';
    // 2026-12-04：满血踩到药水会留在原地，人会站在道具格上——存档/读档也必须认这个站位，
    // 否则读档时会被「挪到第一块空地」，玩家看到的就是「存的 A 点、回来的 B 点」。
    const stand = (x, y) => Number.isInteger(x) && Number.isInteger(y)
      && x >= 0 && y >= 0 && x < MW && y < MH
      && (STANDABLE.indexOf(map[y][x]) >= 0 || !!D.items[map[y][x]]);
    if (!stand(p.x, p.y)) {
      let found = false;
      for (let y = 0; y < MH && !found; y++) {
        for (let x = 0; x < MW && !found; x++) {
          if (map[y][x] === '.') { p.x = x; p.y = y; found = true; }
        }
      }
      if (!found) return null;   // 整层没有一块空地：这档已经废了
    }
    if (p.ending !== 'true' && p.ending !== 'plain') p.ending = null;
    p.over = !!p.over;
    p.won = !!p.won;
    // 写者标记：哪一页写的这一档（同一浏览器开两页时用它判「这份档还是我手上这份吗」）。
    // 老档没有这个字段 → 空串＝无主，谁先写谁领（行为与从前一致，不做数据迁移）。
    p.w = typeof p.w === 'string' && p.w.length <= 16 ? p.w : '';
    if (!isFiniteNum(p.savedAt) || p.savedAt < 0) p.savedAt = 0;
    if (!p.floorEnter || typeof p.floorEnter !== 'object') p.floorEnter = null;
    if (!isFiniteNum(p.startedAt)) p.startedAt = Date.now();
    // 活跃用时（真在玩的毫秒数）：老档没有这个字段，或被人手改成负数/非数 → 0（读档后 summary 退回墙钟差）
    p.activeMs = isFiniteNum(p.activeMs) && p.activeMs > 0 ? Math.round(p.activeMs) : 0;
    // 本层快照：「从这一层重来」直接读它，字段缺一个就会抛错 → 残缺就整份丢掉
    if (!p.snap || typeof p.snap !== 'object') p.snap = null;
    else {
      const k = p.snap;
      const okSnap = isFiniteNum(k.floor) && k.floor >= 0 && k.floor < D.floors.length
        && isFiniteNum(k.hp) && isFiniteNum(k.maxHp) && isFiniteNum(k.atk) && isFiniteNum(k.def)
        && isFiniteNum(k.gold) && isFiniteNum(k.exp) && isFiniteNum(k.level) && isFiniteNum(k.steps)
        && k.keys && isFiniteNum(k.keys.y) && isFiniteNum(k.keys.r)
        && k.flags && typeof k.flags === 'object' && okMaps(k.maps);
      if (!okSnap) p.snap = null;
    }
    // 最后一步：给老档补「后来才加的地图砖」（见下面 STAMP_* 那张表）
    stampRelicTiles(p);
    // 2026-12-22：黄门阵重排（钟塔6层 idx18 / 无名塔9层 idx34）——老档的这两层地图存在存档里，
    // 仍是「24 扇黄门配 1 把钥匙」的旧图（用户截图正是这层）；只要旧图还留着 >10 扇黄门就重置为新图，
    // 顺手把本层快照同换、人落在墙里就挪回 n。已换过的（5 扇门）不动。
    migrateDoorMaps(p);
    return p;
  }
  function migrateDoorMaps(p) {
    if (!p || !Array.isArray(p.maps)) return;
    const reset = (fi) => {
      const ref = D.floors[fi] && D.floors[fi].map;
      const grid = p.maps[fi];
      if (!ref || !Array.isArray(grid)) return false;
      let y = 0;
      for (let i = 0; i < grid.length; i++) for (const ch of (grid[i] || '')) if (ch === 'y') y++;
      if (y <= 10) return false;
      const fresh = ref.map((row) => row.split(''));
      p.maps[fi] = fresh;
      if (p.snap && Array.isArray(p.snap.maps)) p.snap.maps[fi] = ref.map((row) => row.split(''));
      if (p.floor === fi) {
        const at = fresh[p.y] && fresh[p.y][p.x];
        if (!at || at === '#') {
          let pos = null;
          for (let yy = 0; yy < fresh.length && !pos; yy++) {
            const x = fresh[yy].indexOf('n');
            if (x >= 0) pos = { x, y: yy };
          }
          if (!pos) {
            for (let yy = 0; yy < fresh.length && !pos; yy++) {
              const x = fresh[yy].indexOf('.');
              if (x >= 0) pos = { x, y: yy };
            }
          }
          if (pos) {
            p.x = pos.x; p.y = pos.y;
            if (p.snap && p.snap.floor === fi) { p.snap.x = pos.x; p.snap.y = pos.y; }
          }
        }
      }
      return true;
    };
    reset(18); reset(34);
  }

  // ---------- 遗物砖补砖（2026-12-12 23:0x）：老档看不见后来才加的地图砖 ----------
  // 地图是**存档的一部分**：老档里那些格子早就写成 '.' 了，之后在 `data.js` 那层新加一块遗物砖，
  // 老档永远看不见——12-12 22:0x 补的 `J`（工匠手记）/ `v`（盾谱·后半）正是这样：
  // 新局能走到真结局，12-12 之前开的档走到底也只有「未竟」。这不是"老档坏了"，而是砖只发给了新档。
  // 补砖三条件**全成立**才补，任一条不成立就放过（宁可少补，不许白送）：
  //   ① 这一格在本版标准图里是「一次性遗留物」；② 老档这一格是空地 `.`（被怪/门/道具/楼梯占着就不抢）；
  //   ③ 这件东西**确实没被拿过**（拿过的判据逐件写死在下表）。
  // 故意不补的：药水/宝石/钥匙/金币袋/干粮（拿过不留痕，补了就白送一份）、`X` 行李堆（祭坛用过那格也变 `.`）、
  // `T`/`M`/`!`（不消耗，原来在哪现在还在哪；缺了是别的问题，不该由补砖盖住）。
  //
  // 2026-12-14 07:0x：`?`（路遇砖）也从这份「不补」名单里移出来了 —— 原注释把它并进「不消耗」是**写错了**：
  // `resolveEvent()` 结尾就是 `setTile(s.x, s.y, '.')`，**路遇结算后砖会消失**，`?` 和遗物砖一样是消耗品。
  // 而 12-13 20:0x（4 块）+ 12-14 06:0x（3 块）两次投放一共新加了 7 块 `?`：在那儿之前开的档**一块也见不到**，
  // 更糟的是 `D.pinnedEvents` 那条三段链正好钉在其中的三层 ⇒ 老玩家走到底一段也读不到，还以为链不存在。
  // 「拿过没有」按层判（一层一块 `?`，由 check 钉住）：`ev_f<层索引>` 是 `resolveEvent()` 结算时写的，
  // 它 true ⇔ 这层的路遇已经用掉、砖早变 `.` 了 ⇒ 不能再补一次（否则等于白送第二份收益）。
  const STAMP_FLAG = { J: 'journal', j: 'hasBlock', v: 'hasBlock2' };   // 布尔旗标判「拿过没有」
  const STAMP_RELIC = { O: 'ward', S: 'edge', Q: 'gate' };             // 遗物砖：按层数判（老档 true 当 1 层）
  function stampTaken(f, ch, i) {
    if (ch === '?') return !!f['ev_f' + i];           // 路遇：这层用过就没有第二次
    if (ch === 'K') return !!f.heart;                 // 塔心石：做过「带还是留」的决定就不再立一块
    if (ch in STAMP_FLAG) return !!f[STAMP_FLAG[ch]];
    const v = f['relic_' + STAMP_RELIC[ch]];
    return v === true || (isFiniteNum(v) && v > 0);
  }
  function stampRelicTiles(p) {
    let n = 0;
    const walk = (maps) => {
      if (!Array.isArray(maps)) return;
      const lim = Math.min(maps.length, D.floors.length);
      for (let i = 0; i < lim; i++) {
        const grid = maps[i]; const ref = D.floors[i] && D.floors[i].map;
        if (!Array.isArray(grid) || !Array.isArray(ref)) continue;
        const noStall = !(D.stallGoods && D.stallGoods[D.stallKeyOf(i)]);
        for (let y = 0; y < ref.length && y < grid.length; y++) {
          const row = grid[y]; const line = ref[y];     // 标准图的行是字符串，存档里的行是字符数组
          if (!Array.isArray(row) || typeof line !== 'string') continue;
          for (let x = 0; x < line.length && x < row.length; x++) {
            const ch = line[x];
            // 2026-12-21 商店精简迁移：①老档里已撤摊的层（没有 stallGoods 货单）还留着的旧 `M` 砖
            // 抹成地面，否则老玩家继续看见「很多层都有商店」；②新加的器阁 `<` 砖（本版标准图有、
            // 老档那格还是空地）补上；`>` 行商秤不补（那是神器生效后引擎现放的）。
            if (row[x] === 'M' && noStall) { row[x] = '.'; continue; }
            if (ch === '<' && row[x] === '.') { row[x] = '<'; n++; continue; }
            if (ch !== '?' && !(ch in STAMP_FLAG) && !(ch in STAMP_RELIC) && ch !== 'K') continue;
            if (row[x] !== '.') continue;               // 已经在 / 被别的东西占着
            if (stampTaken(p.flags, ch, i)) continue;   // 这件早拿过了
            row[x] = ch; n++;
          }
        }
      }
    };
    walk(p.maps);
    if (p.snap && p.snap.maps) walk(p.snap.maps);      // 本层快照也是地图，不补的话「从这层重来」又把砖抹掉
    return n;
  }

  function hasSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      return !!sanitizeSave(JSON.parse(raw));
    } catch (e) { return false; }
  }

  // 首页要问一句「手里这档，就是今天这局今日一塔吗」——只回答这一个问题（`{ key, floor }` 或 null）。
  // 为什么不复用 load()：它会把整档读进模块态 `s`、还会吞掉「换版」信号，而这里只是问一句话。
  // 为什么不过 sanitizeSave：乱填/坏档的日签不可能正好等于 `Daily.keyOf(今天)`，
  // 判据本身就是最好的筛子（调用方拿 key 去比）；真坏档照样会在 load() 那边被隔离。
  // `floor` 是**地图下标**（0 起），要写给人看得由调用方过 `D.floorNo`。
  function savedDaily() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.flags || typeof p.flags.daily !== 'string' || !p.flags.daily) return null;
      return { key: p.flags.daily, floor: isFiniteNum(p.floor) ? p.floor : -1 };
    } catch (e) { return null; }
  }

  // 上次 load 是不是「有档但读不出来」——UI 用它区分「没有存档」与「存档坏了」
  let lastBroken = false;
  const brokenSave = () => lastBroken;
  // 上次 load 是不是「旧数值世界那一档」：档没坏，是这一版接不下去（换尺度没换存档版本，
  // 2026-12-11 补的守卫）。首页要说的是另一句话，不能跟「存档损坏」共用一句。
  let lastOldWorld = false;
  const oldWorldSaveFlag = () => lastOldWorld;
  // 上次 load 是不是「地图换版、档被救回来」——UI 用它说明「你被放回本层入口」，
  // 否则玩家看见杀过的怪又活了会当成死档。**只是读档信号，不落盘**（load 里 delete 掉）。
  let lastMapReset = false;
  const mapReset = () => lastMapReset;
  // 磁盘上有个档，但校验不过：首页要说一句，别让玩家以为进度凭空消失
  function brokenSaveOnDisk() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const p = JSON.parse(raw);
      if (oldWorldSave(p)) return false;   // 旧世界那份走 oldWorldOnDisk 的另一句话
      return !sanitizeSave(p);
    } catch (e) { return true; }
  }
  // 磁盘上那份档是旧数值世界写的（没被隔离过也算）：首页据此说「这一版接不下去」
  function oldWorldOnDisk() {
    try {
      const k = SAVE_KEY;
      const raw = localStorage.getItem(k) || localStorage.getItem(k + '_oldworld');
      if (!raw) return false;
      return oldWorldSave(JSON.parse(raw));
    } catch (e) { return false; }
  }

  // ---------- 存档：save() 立即落盘；移动用 saveSoon() 节流 ----------
  // 2026-11-15：写入失败原先被 `catch (e) {}` 整条吞掉——存储被占满 / 设备禁用存储 /
  // 无痕模式下，玩家看到的一切都正常，刷新后进度却凭空退回上一次成功保存的地方，一句提示都没有。
  // 现在三层口径：①先自救一次（`*_broken` 只是备查副本，占的地方最该让出来）；②仍失败就置
  // storageErr 并通知一次 UI（60 秒限流，别每 350ms 抖一次）；③save() 返回布尔，调用方想核就核。
  let storageErr = null;      // null = 正常；否则是异常名（QuotaExceededError / SecurityError …）
  let storageFailAt = 0;      // 上次通知 UI 的时刻（限流用；成功也不重置窗口＝一次会话只弹一次提示）
  let storageFailCb = null;   // main 注册：负责弹提示条 / 记漏斗（引擎不依赖 DOM）
  function markStorageFail(e) {
    storageErr = (e && e.name) || 'Error';
    const now = Date.now();
    if (now - storageFailAt < 60000) return;
    const first = !storageFailAt;   // 第一次失败：允许弹提示条 + 记漏斗；之后只留日志
    storageFailAt = now;
    if (typeof storageFailCb === 'function') {
      try { storageFailCb(storageErr, first); } catch (err) {}
    }
  }
  function persist(force) {
    if (!s) return true;
    // 老档（无写者标记）：谁先写谁领，不打断
    if (!s.w) s.w = TAB_ID;
    s.savedAt = Date.now();
    const raw = JSON.stringify(s);
    // 写前先看磁盘上这份档还是不是我手上这份。不是 → 停写：
    // 我内存里的进度比磁盘旧，写下去就是拿旧进度盖掉另一页刚走的路。
    // 例外只有两种：玩家明确接手（claim 传 force），或「开局那一次」还没落地（forceNextWrite）——
    // 后者一旦中途被别人顶掉（saveConflict），也要作废，否则会把开局那一下的授权一直留着。
    if (!force && !(forceNextWrite && !saveConflict)) {
      let cur = null;
      try { cur = localStorage.getItem(SAVE_KEY); } catch (e) { cur = null; }
      const w = writerOf(cur);
      if (w && w !== s.w) { markConflict(w); return false; }
    }
    forceNextWrite = false;
    try {
      localStorage.setItem(SAVE_KEY, raw);
      storageErr = null;
      notifySaved();
      return true;
    } catch (e) {
      // 一次自救：坏档备查副本是纯留档，先删它腾地方再写一次
      try {
        localStorage.removeItem(SAVE_KEY + '_broken');
        localStorage.setItem(SAVE_KEY, raw);
        storageErr = null;
        notifySaved();
        return true;
      } catch (e2) {
        markStorageFail(e2);
        return false;
      }
    }
  }

  // 落盘成功的一记回执（2026-12-11 反馈审计）：引擎不认 DOM，只喊一声，顶栏那颗小点由 UI 接。
  // Node 侧（sim / check / map-smoke）没有 window —— try 兜住，不影响存档本身。
  function notifySaved() {
    try {
      if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('tm:saved'));
      }
    } catch (e) {}
  }
  // 磁盘上那份档的写者（读不出来／没有标记 → 空串＝无主）
  function writerOf(raw) {
    if (!raw) return '';
    try {
      const p = JSON.parse(raw);
      return p && typeof p.w === 'string' ? p.w : '';
    } catch (e) { return ''; }
  }
  // 被别人顶掉：只通知一次（持续通知会把提示刷成噪音），等 UI 让玩家选
  function markConflict(writer) {
    if (saveConflict) return;
    saveConflict = true;
    forceNextWrite = false;
    if (typeof conflictCb === 'function') {
      try { conflictCb(writer || ''); } catch (e) {}
    }
  }
  // 另一页写了档（main 从 storage 事件转进来）：本页若已不是写者，立刻停写，
  // 不必等下一次自动存档——否则中间这段时间里本页还在往旧档上加东西。
  function noteStorageWrite(raw) {
    const w = writerOf(raw);
    if (w && w !== TAB_ID) { foreignSaveAt = Date.now(); foreignSaveWriter = w; }
    if (!s || !s.w) return;
    if (w && w !== s.w) markConflict(w);
  }
  // 夺回：玩家的明确选择（在这页接着玩）——改回自己写，并强制写一次把手上的进度顶上去
  function claim() {
    if (!s) return false;
    s.w = TAB_ID;
    saveConflict = false;
    forceNextWrite = true;
    const ok = persist(true);
    forceNextWrite = false;
    return ok;
  }
  // 「另一页现在还在玩吗」——判据是**收到过它的存档事件**，而不是磁盘上那份档有多新。
  // 用磁盘时间会误报：玩家按 F5 刷新（同一页、留下刚写的档）就会被问「另一页在玩」。
  // storage 事件是活的：只有在对面真的写了东西、且这一页当场收到了，才说明对面在跑。
  function foreignOwnerFresh(ms) {
    if (!foreignSaveAt) return null;
    const age = Date.now() - foreignSaveAt;
    if (age > (ms || 60000)) return null;
    return { writer: foreignSaveWriter, age: Math.max(0, Math.round(age / 1000)) };
  }
  function save() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    return persist();
  }
  function saveSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; persist(); }, 350);
  }

  function load(key) {
    lastBroken = false;
    lastOldWorld = false;
    lastMapReset = false;
    const k = key || SAVE_KEY;
    let raw = null;
    try { raw = localStorage.getItem(k); } catch (e) { return null; }
    if (!raw) return null;
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    const clean = sanitizeSave(parsed);
    if (!clean) {
      // 两种「读不进去」要说两句话：旧数值世界的档不是坏档（档好好的，是这一版接不上），
      // 只说「存档损坏」会让玩家以为是自己把档弄坏了、还以为是这游戏的锅。
      lastOldWorld = oldWorldSave(parsed);
      lastBroken = !lastOldWorld;
      // 隔离而不是删除：主键清掉（首页不再给「继续游戏」），原档留一份备查
      try {
        localStorage.setItem(k + (lastOldWorld ? '_oldworld' : '_broken'), raw);
        localStorage.removeItem(k);
      } catch (e) {}
      return null;
    }
    s = clean;
    // 换版信号只活到这一次读档：挂在 s 上会被 save() 一路写回磁盘，下次进游戏再演一遍
    if (s.mapReset) { lastMapReset = true; delete s.mapReset; }
    // 读进来的是「磁盘上那一档」，写者是别的页或已无标记：本页在明确接手前不认这个身份，
    // 否则两页都自称同一个写者，保护等于没有
    s.w = '';
    return s;
  }

  function reset() {
    try {
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem(LEGACY_KEY);
    } catch (e) {}
    s = null;
    storageErr = null;
    saveConflict = false;
    forceNextWrite = false;
  }

  const state = () => s;
  const tile = (x, y) => {
    const m = s && s.maps[s.floor];
    if (!m) return '#';
    useMap(m);
    return m[y] ? m[y][x] : '#';
  };
  const setTile = (x, y, ch) => { s.maps[s.floor][y][x] = ch; };
  // 遗物层数（2026-12-11 用户「遗物可以叠加」）：flags 里存**数字**，老档的 true 一律当 1 层。
  // 所有效果都读 relicCount，别再去读 flags 的真假——叠加之后「有没有」永远是对的，
  // 「有几层」才是要用的那个数（盾 −12%/层、烬 2% 血/层…见 data.relics 的 stack）。
  const relicCount = (id) => {
    const v = s && s.flags && s.flags['relic_' + id];
    if (!v) return 0;
    if (v === true) return 1;
    return typeof v === 'number' && v > 0 ? Math.floor(v) : 0;
  };
  const hasRelic = (id) => relicCount(id) > 0;
  // 拿一层（不是「置为有」）：叠加的唯一写入口子，地图/祭坛/商店三处都走它
  const addRelic = (id) => { if (s) s.flags['relic_' + id] = relicCount(id) + 1; };
  const ownedRelics = () => (s ? Object.keys(D.relics).filter(hasRelic) : []);

  // 神器（2026-12-21）：只在无名塔「器阁」卖，一次性、不叠、换塔随本塔账清零——
  // 与遗物同一条「每座塔自己的一份账」，但不进 `D.relics`（图鉴只收十二件遗物，不动分母）。
  const hasArtifact = (id) => !!(s && s.flags && s.flags['art_' + id]);
  const ownedArtifacts = () => (s && D.shop ? D.shop.filter((x) => x.artifact && hasArtifact(x.art)).map((x) => x.art) : []);

  // ---------- 锁环：章末回响给的构筑，改规则不改攻防 ----------
  const rings = () => (s && Array.isArray(s.flags.rings) ? s.flags.rings : []);
  const hasRing = (id) => rings().indexOf(id) >= 0;
  // 格挡比例：基础 0.55（省下将近一半）；后半部盾谱压到 0.42；断刃之环再收 0.1
  // 两个基数各留一个名字：教程 / 路遇 / 小传里写的「承伤 −45%」要跟这里同一个数
  // （engine-test 有源码契约盯着，改了这个数不更新文案就红）
  const BLOCK_BASE = 0.55;
  const BLOCK_BASE2 = 0.42;
  const ringBlockScale = () => {
    const base = s && s.flags.hasBlock2 ? BLOCK_BASE2 : BLOCK_BASE;
    return hasRing('parry') ? base - 0.1 : base;
  };
  // 架盾（格挡的第二种用法）：把这一层的盾一次性架开，本层余下每一场都吃 −15%。
  // 与「挡这一场 −45%」构成集中／摊平的取舍：单只特别贵（Boss、连击怪）就集中挡，
  // 本层还有一堆中等怪要清就摊平——两个选项谁更好取决于「我到底会不会打完这层」，
  // 只有玩家自己知道，这正是它要补的决策厚度。
  // 固定 0.85、不随盾谱/断刃加成：那两件是「单场手艺」，架开只护个大概，
  // 否则格挡一升级架盾就变成无脑更优，取舍又没了。
  const BLOCK_SPREAD = 0.85;
  const blockSpreadScale = () => BLOCK_SPREAD;
  // 按层读「这一层盾是不是已经架开了」——架盾是每层独立的，换层自动失效
  function blockSpreadAt(f) {
    return !!(s && s.flags && s.flags['guard_f' + f]);
  }
  const blockSpreadActive = () => (s ? blockSpreadAt(s.floor) : false);
  // 后半部学到手：格挡反击——挡下的那场，被卸掉的伤的三成化为经验
  const blockRiposte = () => !!(s && s.flags.hasBlock2);

  // 战意：打得越多越懂碑魔。只在最终决战生效，是「清塔路线」的独占收益——
  // 绕路省血、清塔减伤，两条路都能走到 S，但走法不同。普通怪/章节 Boss 不吃这个。
  // 过手之环把两道门槛整体前移一档（25/40 → 20/33）：最后一程「再清几只才值」变成明账
  //
  // 2026-12-15 01:0x 自检（代码结构面 · 同一阈值散落）：门槛与乘区原先只在这一段是单源，
  // 可**百分比**是各处手抄的——`zealNext` 自己就把两档减伤写成数字，HUD 两处、塔顶的账两处、
  // 结算摘要一处、图鉴「拿 S」一行、过手之环的卡面也各写一遍。改一次乘区，这些句子一起说谎，
  // 而闸门一个字都管不到。现在百分比也只从这里出：`zealCut(kills)`（code-test 有墓碑钉）。
  const ZEAL_NEED = { plain: { mid: 25, full: 40 }, merit: { mid: 20, full: 33 } };
  const ZEAL_MUL = { mid: 0.84, full: 0.64 };
  // `merit` 省略时按当前存档有没有过手之环；传 true/false 可问「另一种情况是多少」（文案要用）
  const zealNeed = (merit) => (((merit === undefined ? hasRing('merit') : !!merit) ? ZEAL_NEED.merit : ZEAL_NEED.plain));
  const zealMulAt = (kills) => {
    const n = zealNeed();
    const k = Math.max(0, Math.floor(Number(kills) || 0));
    return k >= n.full ? ZEAL_MUL.full : k >= n.mid ? ZEAL_MUL.mid : 1;
  };
  // 战意减伤的百分比读数（整数）：文案里那个「−N%」只许读这里，不许再手抄
  const zealCut = (kills) => Math.round((1 - zealMulAt(kills)) * 100);
  // 吃满那一档的百分比（HUD / 图鉴 / 结算摘要共用）
  const zealFullCut = () => zealCut(zealNeed().full);
  function zealScale(m) {
    if (!m || !m.finalBoss || !s) return 1;
    return zealMulAt(s.flags.killCount || 0);
  }
  // 下一档还差几只（HUD 用；没装过手之环时给 null，顶栏不显示这一格）
  function zealNext() {
    if (!s || !hasRing('merit')) return null;
    const k = s.flags.killCount || 0;
    const n = zealNeed();
    const cutFull = zealCut(n.full);
    const base = { kills: k, cutFull, mid: n.mid, full: n.full };
    if (k >= n.full) return { ...base, need: 0, cut: cutFull };
    if (k >= n.mid) return { ...base, need: n.full, cut: zealCut(k) };
    return { ...base, need: n.mid, cut: 0 };
  }

  // 塔顶的账（纯读，一个数值都不改）：决战前把「这一场要挨多少」先算出来。
  // 全明码是这一作的身份——手边每只怪在开打前都能读出承伤，楼上的碑魔凭什么不行？
  // 它补的是「战斗外的取舍」缺的那半边：名墙（第 10 层）那一层清到什么程度，
  // 原来只能凭感觉（战意看不见、碑魔多重也不知道），现在两头都是数。
  // white 已经是「含誓约 / 锁环 / 战意乘区」的真实白打（fightDamage 同源），
  // block 是「这一场的格挡还留着」时能压到的数（没盾谱 / 已用光 → null）。
  const FINAL_KEY = (function () {
    const k = Object.keys(D.monsters).find((kk) => D.monsters[kk].finalBoss);
    return k || 'U';
  })();
  function finalLedger() {
    if (!s) return null;
    const m = D.monsters[FINAL_KEY];
    if (!m) return null;
    const n = zealNeed();
    const kills = s.flags.killCount || 0;
    // 破不了防也是要说的账：这时谈「掉多少血」是空话，得先告诉玩家差在哪
    const base = predictBase(FINAL_KEY, false);
    if (!base) return null;
    const out = {
      key: FINAL_KEY, name: m.name, emoji: m.emoji,
      kills, mid: n.mid, full: n.full,
      toFull: Math.max(0, n.full - kills),
      hp: s.hp, maxHp: s.maxHp,
      wall: base.damage === null,
      white: base.damage, block: null, zeal: 1,
      survive: false, blockSave: false,
    };
    if (out.wall) return out;
    const w = fightDamage(FINAL_KEY, false);
    out.white = w.damage;
    out.zeal = w.zeal;
    out.survive = s.hp > w.damage;
    // 「还有别的打法能救」也是账的一部分：只报白打、不说格挡，
    // 一句「撑不过」会把本来能过关的玩家劝退。
    // 缠斗不在这份账里：它多挨一轮，只会让这一场更贵——把它排进「最省的一招」
    // 是老版本「抢攻」留下的错误口径（那个按钮当时是省血的），别再加回来。
    // 格挡只在「这一场真能用」时给数：没学、用光都不给，否则就是画饼
    if (canBlock()) {
      const b = fightDamage(FINAL_KEY, true);
      if (b && b.damage !== null) {
        out.block = b.damage;
        out.blockSave = s.hp > b.damage;
      }
    }
    return out;
  }

  // 净芯之环：锁芯层清掉的怪折成余烬（每只 2，四只封顶）。
  // 计数在战斗结算里累加（flags.clean_kills），折算只在这一个函数，
  // 结算明细与收藏页都读它——同一个数字写在两处必有一处说谎。
  const CLEAN_PER = 2;
  const CLEAN_CAP = 4;
  function cleanEmber() {
    if (!s || !hasRing('clean')) return 0;
    return Math.min(CLEAN_CAP, s.flags.clean_kills || 0) * CLEAN_PER;
  }

  // 战斗的「真实承伤」：格挡、誓约、锁环都在这里算一次，演出与结算共用同一份
  // tangle：缠斗视角（多挨一轮，这一战经验翻倍）。与格挡互斥——挡是省血，缠是拿血换成长，同一场只能选一种打法
  // blocked：false（白打）｜true（单场格挡）｜'all'（架盾的那一场）。
  // 架盾一旦在某层生效，本层此后每一场都自动吃 0.85；若这层还剩格挡次数，
  // 同一场可以再补一记单场格挡（0.85 × 0.55）——双挡之环的第二种用法。
  function fightDamage(ch, blocked, tangle, mulLog) {
    const p = predictBase(ch, tangle, undefined, mulLog);
    if (!p || p.damage === null) return null;
    const m = D.monsters[ch];
    const spread = blockSpreadActive();
    let bs = spread ? blockSpreadScale() : 1;
    if (blocked === 'all') bs = blockSpreadScale();
    else if (blocked) bs = (spread ? blockSpreadScale() : 1) * ringBlockScale();
    const zeal = zealScale(m);
    const dmg = takeMuls(p.damage, m, bs, mulLog);
    return { damage: dmg, raw: p.damage, per: p.per, rounds: p.rounds, out: p.out, blockScale: bs, zeal, tangled: !!tangle };
  }

  // 「这一场会怎么打、扣多少血」的唯一决策点（2026-12-12）。
  // 结算与战斗演出都读它：残血自动举盾、格挡用完退白打、缠斗会致死就退白打——
  // 这些降级以前只有引擎知道，演出自己按「玩家点的那张卡」猜一遍，于是血条按一套数掉、
  // 结算按另一套数扣，屏幕上就是「0 滴血，仗却打赢了」（用户 12-12 第二次报）。
  // 只读状态、不写 flags：真正消耗格挡仍由 fight 在确认出战后落笔。
  function fightPlan(ch, opt) {
    if (!s) return null;
    const canB = canBlock();
    let mode = false;
    if (opt && opt.block && canB) mode = (opt.block === 'all' && !blockSpreadActive()) ? 'all' : true;
    let tangled = false;
    if (!mode && opt && opt.tangle) {
      const td = fightDamage(ch, false, true);
      tangled = !!(td && td.damage !== null && s.hp > td.damage);
    }
    // muls：这一场到底被哪些「盾」减过、各自减了几成、从几压到几（演出照着它写账）。
    // 与 fightDamage 同一次调用顺手记下，不另算一遍——两套算法就是两套谎话的开头。
    const muls = [];
    const fd = fightDamage(ch, mode, tangled, muls);
    if (!fd || fd.damage === null) return null;
    return { block: mode, tangle: tangled, damage: fd.damage, detail: Object.assign({}, fd, { muls }) };
  }

  // 缠斗的账：多挨多少血 / 换来多少经验。
  // 只在「这笔交易成立」时给数——四种情况不给：
  // ①对方打不到你（多挨一轮也不疼，那就成了白拿经验）；②这怪没经验（白挨）；
  // ③缠完这一场会死（面板摆出来就是劝人去死）；
  // ④等级已经封顶（经验这条链到此为止，多挨的那一轮换不回任何东西）。
  const TANGLE_EXP = 2;
  function tangleInfo(ch) {
    if (!s) return null;
    const m = D.monsters[ch];
    if (!m || m.ghost) return null;
    if (!m.exp) return null;            // 没有经验可翻倍：白挨一轮
    if (s.level >= D.levelExp.length + 1) return null;   // 经验已封顶：翻倍也没处放
    const plain = fightDamage(ch, false, false);
    const deep = fightDamage(ch, false, true);
    if (!plain || !deep || plain.damage === null || deep.damage === null) return null;
    const extra = deep.damage - plain.damage;
    if (extra <= 0) return null;        // 打不动你：缠着也换不到代价，那就是白送
    if (s.hp <= deep.damage) return null;
    return {
      damage: deep.damage, plain: plain.damage, extra, rounds: plain.rounds,
      exp: m.exp, expGain: m.exp * TANGLE_EXP, mult: TANGLE_EXP,
    };
  }

  // 战中一句（2026-11-28 用户口径：一场最多说一次）。
  // 原来按血量 66% / 33% 各插一段过场——小塔的轮那种几刀就打完的仗，两段横幅几乎连着出，
  // 读起来是「刚掉一点血就开口，还没喘气又开口」。现在整场只挑一句，压在血条过半时开口；
  // 台词池四句，每局抽一句：同一局重进这一战不变，换一局听到别的。
  function bossLine(ch) {
    if (!s) return null;
    const key = 'bossLine_' + ch;
    if (s.flags[key]) return s.flags[key];
    const m = D.monsters[ch];
    if (!m || !m.midLines || !m.midLines.length) return null;
    const seed = (s.flags.phaseSeed || 1) + ch.charCodeAt(0) * 7919;
    const hit = m.midLines[Math.abs(seed) % m.midLines.length];
    s.flags[key] = { title: hit.title, text: hit.text };
    save();
    return s.flags[key];
  }

  // 章末回响：击败 Boss 必得，直接开锁环三选一（塔规已移除，不再设门槛）
  // 没学盾谱时「惜挡之环」是废卡（它奖励的是「忍住不挡」，而你根本挡不了）：直接不进候选池
  function ringChoices(ch) {
    const owned = rings();
    const noShield = !s.flags.hasBlock;
    const pool = (D.ringPools[ch] || []).filter((id) => owned.indexOf(id) < 0
      && !(id === 'spare' && noShield));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = (nextRand() * (i + 1)) | 0;
      const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    return spreadRings(pool.slice(0, 3), pool);
  }

  // 三选一防错配（扩展轮 · 候选池 #10「1+2 选择」）
  // 纯随机抽样时，一次回响约 10.6% 会给出三道同一道题（第 4 章池 7/10 是余烬环 → 29%），
  // 那不是取舍而是同一笔账算三遍。规则：抽完若三枚同一 cat，把最后一枚换成
  // 「cat 没出现过」的一枚（随机）；只要已经有两个 cat 就不动——保留「2+1」的天然手感，
  // 也不去强行凑「三类齐」（那会把稀有小类的那一枚变成必现）。
  const ringCat = (id) => (D.rings[id] && D.rings[id].cat) || '';
  function spreadRings(picked, pool) {
    if (picked.length < 3) return picked;
    const cats = picked.map(ringCat);
    if (new Set(cats).size > 1) return picked;
    const others = pool.filter((id) => cats.indexOf(ringCat(id)) < 0);
    // 整章只有一类环（或可用池已被清空）时无解，保持原样而不是给一枚废卡
    if (!others.length) return picked;
    const out = picked.slice();
    out[out.length - 1] = others[(nextRand() * others.length) | 0];
    return out;
  }

  function settleChapter(ch) {
    if (!s || !D.chapters[ch - 1]) return null;
    const meta = D.chapters[ch - 1];
    // 一章多响（2026-11-29 四塔重排）：第四章里开着四道锁，每开一道给一次三选一。
    // rounds 写在 chapters 上；没有它就是一响。旧口径「拿过就锁死」会让第二道锁之后
    // 一点构筑都不给，20 层走下来比 13 层还干。
    const rounds = meta.rounds || 1;
    const round = s.flags['ringRound_' + ch] || 0;
    let pending = round < rounds && !s.flags['ringDone_' + ch];
    if (pending) {
      if (!s.flags['ringChoices_' + ch]) s.flags['ringChoices_' + ch] = ringChoices(ch);
      const choices = s.flags['ringChoices_' + ch];
      // 候选被过滤空（没学盾谱能把某章池滤到 0 / 环表缺数据）：这一章没有可挑的环。
      // 直接记为已结算，不挂 pending——否则每次进塔都弹一张一张卡都没有、也关不掉的空面板。
      if (!choices || !choices.length) { s.flags['ringDone_' + ch] = 1; pending = false; }
    }
    if (pending) s.flags['ringPending_' + ch] = true;
    s.flags['echo_' + ch] = 1;
    save();
    return {
      chapter: ch, title: meta.title, theme: meta.theme, color: meta.color,
      pending,
    };
  }

  function hasRingChapter(ch) {
    return rings().some((id) => D.rings[id] && D.rings[id].chapter === ch);
  }
  // 这一章还能再给几次：池子被抽干时就收口，别弹一张没有卡的面板
  function ringRoundsLeft(ch) {
    const rounds = (D.chapters[ch - 1] || {}).rounds || 1;
    const got = rings().filter((id) => D.rings[id] && D.rings[id].chapter === ch).length;
    return Math.max(0, rounds - got);
  }

  // 刷新/退出后回来，未选完的锁环仍要能选
  function pendingRing() {
    if (!s) return null;
    for (let ch = 1; ch <= D.chapters.length; ch++) {
      if (!s.flags['ringPending_' + ch]) continue;
      const choices = s.flags['ringChoices_' + ch];
      // 旧档里可能留着「挂了 pending、但候选是空数组」的章（新档已在 settleChapter 收口）：
      // 这里跳过而不是弹一张空面板。不改存档——读档路径只读不写。
      if (!choices || !choices.length) continue;
      return ch;
    }
    return null;
  }

  function pickRing(id) {
    if (!s || !D.rings[id]) return { type: 'refuse', msg: '没有这枚锁环' };
    const ch = D.rings[id].chapter;
    if (!s.flags['ringPending_' + ch]) return { type: 'refuse', msg: '这一章的锁环已经选过了' };
    const choices = s.flags['ringChoices_' + ch] || [];
    if (choices.indexOf(id) < 0) return { type: 'refuse', msg: '这枚锁环不在候选里' };
    if (hasRing(id)) return { type: 'refuse', msg: '已经装上了' };
    s.flags.rings = rings().concat(id);
    if (id === 'coin') s.gold += 20;
    if (id === 'coin2') s.gold += 2;
    if (id === 'keyring') { s.keys.y += 2; s.keys.r += 1; }
    if (id === 'vitality') { s.maxHp += 3; s.hp += 3; }
    if (id === 'vitality2') { s.maxHp += 3; s.hp += 3; }
    if (id === 'scope' || id === 'scout2') s.flags.codex = true;
    delete s.flags['ringPending_' + ch];
    s.flags['ringRound_' + ch] = (s.flags['ringRound_' + ch] || 0) + 1;
    // 拿满了这一章的名额才收口；第四章有 4 个名额
    if (ringRoundsLeft(ch) <= 0) s.flags['ringDone_' + ch] = true;
    save();
    const r = D.rings[id];
    return { type: 'ring', ring: id, name: r.name, chapter: ch, msg: `装入「${r.name}」· ${r.desc}` };
  }

  const keyName = (k) => (k === 'y' ? '黄钥匙' : '红钥匙');

  function moveTo(x, y) {
    s.x = x; s.y = y; s.steps++;
    // 刻数之环：按总步数走，每满 100 步给 30 金（爬完全塔约 500 步 ≈ 150 金）
    if (hasRing('notch') && s.steps > 0 && s.steps % 100 === 0) s.gold += 2;
  }

  // 剧情 NPC 的落位：说过话的退在凹龛，没说话的站在道心。
  // 出塔再进 / 从本层重来都会按 data.js 的原始 map 重建地图，这一步保证
  // 「地图上的格子」与「flags 里的说过话」永远说的是同一件事——否则读档后会撞上一个
  // 不会说话、也不会让路的哑巴 NPC，把唯一通路焊死。
  function settleNpcs() {
    if (!s || !D.npcs) return;
    D.npcs.forEach((n) => {
      if (n.floor !== s.floor) return;
      const map = useMap(s.maps[n.floor]);
      const at = map[n.at[1]] && map[n.at[1]][n.at[0]];
      const aside = map[n.aside[1]] && map[n.aside[1]][n.aside[0]];
      // 旧世界夹具 / 别的尺寸的地图里没有这个 NPC，别拿 9×15 的坐标去改它
      if (at !== n.ch && aside !== n.ch) return;
      if (s.flags[n.flag]) {
        // 2026-12-08 用户报障「姐姐说完就潜进墙里」：旧实现把人挪到 aside（墙缝凹龛），
        // 视觉上就是钻进墙。她说完话是**走开了**——道心清成地面，人不再占任何一格。
        // aside 字段只留给 check 验「让开后通路真的通」，不再往地图上写人。
        if (at === n.ch) map[n.at[1]][n.at[0]] = '.';
        if (aside === n.ch) map[n.aside[1]][n.aside[0]] = '.';
      } else if (aside === n.ch) {
        map[n.aside[1]][n.aside[0]] = '.';
        map[n.at[1]][n.at[0]] = n.ch;
      }
    });
  }

  // 说完话让开：人直接离场（道心清成地面），不再挪到墙缝凹龛里。
  // aside 仍留在数据里只作「让开后通路是否通」的量具锚点，不写地图。
  function npcStepAside(id) {
    if (!s || !D.npcs) return null;
    const n = D.npcs.find((x) => x.id === id) || null;
    if (!n || n.floor !== s.floor) return null;
    const map = useMap(s.maps[n.floor]);
    // 只在「她真的还站在道心」时让路；重复调用 / 已经让开过都直接返回，不写坏别的格子
    if (!map[n.at[1]] || map[n.at[1]][n.at[0]] !== n.ch) return null;
    map[n.at[1]][n.at[0]] = '.';
    if (map[n.aside[1]] && map[n.aside[1]][n.aside[0]] === n.ch) map[n.aside[1]][n.aside[0]] = '.';
    s.flags[n.flag] = true;
    save();
    return { id: n.id, from: n.at.slice(), to: null };
  }

  // ---------- 借一臂（IAA 广告位 aid：打不过时的「临时属性」）----------
  // 为什么只能是**这一层**：升级本身每级 +1 攻，若广告能永久 +1 且每天领三次，
  // 一个月就是 30 点——整条成长曲线会被广告推平，玩家也不用再算「够不够」了。
  // 本层有效：玩家看到卡关条写着「还差 2 点」，借 1 点、自己再算一遍，还是在算；
  // 出了这一层就还回去，下一层重新算。这是「补一格」，不是「免死」。
  // 为什么存顶层 s.adBuf 而不存 s.flags：restoreFloor 用本层入口快照整份覆盖 atk/def 与 flags，
  // 两处一起回滚才一致；只存 flags 会让 atk 里的那点力在复活后留下来（永久 +1，死几次就叠几次）。
  const BORROW_MAX = 1;   // 一次借多少：与升级步长同一个数（玩家心算的乘数不变）
  function borrowStat(kind) {
    if (!s) return null;
    const k = kind === 'def' ? 'def' : 'atk';
    s.adBuf = s.adBuf || { atk: 0, def: 0 };
    if (k === 'atk') { s.atk += BORROW_MAX; s.adBuf.atk += BORROW_MAX; }
    else { s.def += BORROW_MAX; s.adBuf.def += BORROW_MAX; }
    // 借过哪一层的力：同层不许借第二次（闸在 main 的按钮上，这里只留读数）
    s.flags['adAid_f' + s.floor] = true;
    save();
    return { atk: s.atk, def: s.def, kind: k, value: BORROW_MAX };
  }
  // 还力：幂等，没借过就是 0。三处调用（进层 / 跳层 / 换塔）见下方各自的注释。
  function clearBorrow() {
    if (!s || !s.adBuf) return 0;
    const a = Math.max(0, s.adBuf.atk | 0), d = Math.max(0, s.adBuf.def | 0);
    if (a) s.atk = Math.max(1, (s.atk | 0) - a);
    if (d) s.def = Math.max(0, (s.def | 0) - d);
    s.adBuf = null;
    return a + d;
  }

  // ---------- 本层快照：软锁兜底 ----------
  function beginFloor() {
    if (!s) return;
    // 隐藏门层：碑魔已倒而窄梯还没补（老档/跳层/重进）时补上——视觉与存档同一态。
    if (D.floors[s.floor] && D.floors[s.floor].hiddenGate) revealCore();
    // 行商秤（2026-12-21）：买了「行商秤」神器，进新层就把 `>` 在楼梯旁落一次脚
    // （上一层那一块在这里收回）。放在快照之前，重来本层时 `restoreFloor` 回滚出来的地图仍带它。
    if (hasArtifact('moveshop')) deployPortableShop(false);
    // 借的力只在这一层：进新层第一件事就还回去，再拍快照——
    // 快照里的 atk/def 因此永远是「没借过」的那份，restoreFloor 回滚也就不会把借的力留下来。
    clearBorrow();
    settleNpcs();
    s.floorEnter = {
      floor: s.floor,
      kills: s.flags.killCount || 0,
      shop: s.flags.shopCount || 0,
      hp: s.hp,
      maxHp: s.maxHp,
    };
    s.snap = {
      floor: s.floor, x: s.x, y: s.y,
      hp: s.hp, maxHp: s.maxHp, atk: s.atk, def: s.def,
      gold: s.gold, exp: s.exp, level: s.level,
      keys: { y: s.keys.y, r: s.keys.r },
      flags: JSON.parse(JSON.stringify(s.flags)),
      maps: JSON.parse(JSON.stringify(s.maps)),
      steps: s.steps,
      floorEnter: JSON.parse(JSON.stringify(s.floorEnter)),
    };
    save();
  }

  function restoreFloor() {
    if (!s || !s.snap) return false;
    const k = s.snap;
    s.floor = k.floor; s.x = k.x; s.y = k.y;
    s.hp = k.hp; s.maxHp = k.maxHp; s.atk = k.atk; s.def = k.def;
    s.gold = k.gold; s.exp = k.exp; s.level = k.level;
    s.keys = { y: k.keys.y, r: k.keys.r };
    s.flags = JSON.parse(JSON.stringify(k.flags));
    s.maps = JSON.parse(JSON.stringify(k.maps));
    s.steps = k.steps;
    s.floorEnter = k.floorEnter || null;
    // 借的力跟着 atk/def 一起回到快照那一刻（快照里恒为「没借过」）：adBuf 必须同时清空，
    // 否则复活后 beginFloor 会按旧记录再扣一次，玩家凭空少 1 攻。
    s.adBuf = null;
    s.won = false;
    save();
    return true;
  }

  // 塔内连续、塔间断开：矮塔接在主塔之后（13–21），所以「上一层」不再等于 floor+1。
  // 塔的最后一层不出这个函数——那里是塔门，由 changeFloor 拦下走结算。
  function nextFloorOf(f) {
    const tw = D.towerOf(f);
    const i = tw.floors.indexOf(f);
    if (i >= 0 && i < tw.floors.length - 1) return tw.floors[i + 1];
    const ti = D.towers.indexOf(tw);
    if (ti >= 0 && ti < D.towers.length - 1) return D.towers[ti + 1].floors[0];
    return f + 1;
  }
  function prevFloorOf(f) {
    const tw = D.towerOf(f);
    const i = tw.floors.indexOf(f);
    if (i > 0) return tw.floors[i - 1];
    const ti = D.towers.indexOf(tw);
    if (ti > 0) return D.towers[ti - 1].floors[D.towers[ti - 1].floors.length - 1];
    return f - 1;
  }

  // 矮塔第 1 层的 `n` 是**塔门**（进塔的门厅，也是打不动守门的轮时唯一的退路），不是下楼楼梯。
  // 它与普通楼梯共用一张画（drawStairs 都画 ▼），玩家从第 2 层走回门厅时根本分不出来，
  // 而踩上去的后果是「退出这座塔」⇒ `enterTower` 重建整座塔（属性回塔起点、地图/钥匙/金币/拾取全部复原）
  // ⇒ 一步误触烧掉一整座塔的进度。2026-12-13 用户报障：玩到第 3 层、回到第 1 层点了这格，
  // 回塔群再进来就从头开始了。
  // 所以引擎不再「踩上即退」：tryMove 撞见塔门只返回 towerDoor（人不动、不存档），
  // 由 main.js 的 act 问一句「走出这座塔？」，点头后才走 throughTowerDoor 真退。
  // 塔门「走通结算」（changeFloor 的 towerClear）与别的楼梯一律不受影响。
  function isTowerDoor(x, y) {
    if (!s || tile(x, y) !== 'n') return false;
    return D.isTowerDoor(s.floor);
  }
  // 玩家在确认框里点头之后的真退塔：走到门格上，再走 changeFloor(-1) 的 towerExit 分支。
  // 单独一个入口是给 main.js 用的——tryMove 那条路已经被 isTowerDoor 拦下了。
  function throughTowerDoor(dx, dy) {
    if (!s || s.over || s.won) return { type: 'idle' };
    const nx = s.x + dx, ny = s.y + dy;
    if (!D.isTowerDoor(s.floor)) return { type: 'idle' };
    if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || tile(nx, ny) !== 'n') return { type: 'blocked' };
    moveTo(nx, ny);
    const tw = D.towerOf(s.floor);
    const r = changeFloor(-1);
    save();
    return { type: 'floor', msg: `走出「${tw.name}」`, dir: -1, at: r };
  }

  // 站在楼梯格上直接换层（探针 / 旧调用方用）。玩家路径走 tryMove，不再经过这里。
  function stairGo() {
    if (!s || s.over || s.won) return null;
    const ch = tile(s.x, s.y);
    if (ch !== 'u' && ch !== 'n') return null;
    const dir = ch === 'u' ? 1 : -1;
    const r = changeFloor(dir);
    save();
    return { type: 'floor', msg: `来到第 ${D.floorNo(s.floor)} 层 · ${D.floors[s.floor].name}`, dir, at: r };
  }

  function changeFloor(dir) {
    const from = s.floor;
    const fromTower = D.towerOf(from);
    // 矮塔的最后一层：u 是「塔门」，不是楼梯——不换层，交给 UI 结算印记并回塔群。
    if (dir > 0 && !fromTower.main && from === fromTower.floors[fromTower.floors.length - 1]) {
      return { towerClear: fromTower.id, floor: from, x: s.x, y: s.y, heal: 0, healSrc: [], gold: 0 };
    }
    // 矮塔的第一层：往下走＝退出这座塔（回塔群），进度从本塔第 1 层重来。
    if (dir < 0 && !fromTower.main && from === fromTower.floors[0]) {
      return { towerExit: fromTower.id, floor: from, x: s.x, y: s.y, heal: 0, healSrc: [], gold: 0 };
    }
    const target = dir > 0 ? nextFloorOf(from) : prevFloorOf(from);
    if (target < 0 || target >= D.floors.length) return null;
    s.floor = target;
    const map = useMap(s.maps[target]);
    const mark = dir > 0 ? 'n' : 'u';
    let nx = s.x, ny = s.y;
    let found = false;
    for (let y = 0; y < MH && !found; y++) {
      for (let x = 0; x < MW; x++) {
        if (map[y][x] === mark) { nx = x; ny = y; found = true; break; }
      }
    }
    // 目标层没有对应楼梯（隐藏层的 u 还没生成、主塔第 1 层只有 @）：不能沿用源层坐标——
    // 那边可能正好站着一只怪（fuzz 实测从锁芯下楼踩到第 12 层的「3」）。找一块能站的地。
    if (!found) {
      nx = -1; ny = -1;
      for (let y = 0; y < MH && nx < 0; y++) {
        for (let x = 0; x < MW; x++) {
          if ('.unMX?TK@'.indexOf(map[y][x]) >= 0) { nx = x; ny = y; break; }
        }
      }
      if (nx < 0) { nx = s.x; ny = s.y; }
    }
    s.x = nx; s.y = ny;
    s.flags.maxFloor = Math.max(s.flags.maxFloor || 0, target);
    // 每座塔自己的足迹：层阶之钥只认这份，不认全局 maxFloor（见 visitedMax）
    const tw = D.towerOf(target);
    s.flags.towerMax = s.flags.towerMax || {};
    s.flags.towerMax[tw.id] = Math.max(
      s.flags.towerMax[tw.id] === undefined ? tw.floors[0] : s.flags.towerMax[tw.id], target);
    // 誓约/锁环的「每上一层回复」只在**第一次踏上这一层**时结算（floor_healed_f{n} 标记）：
    // 否则残血玩家在两层楼之间来回走楼梯，每趟上楼都回一口——无限刷血。
    // 标记按楼层记录，同一层只能吃一次；跳层（jumpTo）不走这里，不受影响。
    let heal = 0;
    // 回血的**来源**也一起带出去（2026-12-14 19:0x）：此前只有总数，界面只能瞎猜一句
    // 「余烬灯芯亮了一下」——而同一笔回血常常是几枚环一起给的。每笔 `+v` 配一条
    // `{ ks, v }`（ks＝data 里的遗物/誓约 id，界面拿 `D.*.name` 现取，不另抄人名），
    // `heal` 恒等于各条 `v` 之和（engine-test 有等式守着）。
    const healSrc = [];
    const healedKey = 'floor_healed_f' + target;
    const firstVisit = !(s.flags[healedKey]);
    if (firstVisit) s.flags[healedKey] = true;
    const gain = (pct, ks) => {
      // 2026-12-11 取消上限：上楼回血也照满额给，不再有「剩余空间」这回事
      const v = Math.round((s.maxHp || s.hp) * pct);
      s.hp += v; heal += v;
      if (v > 0) healSrc.push({ ks, v });
    };
    if (dir > 0 && firstVisit && vow() === 'mercy') gain(D.vows.mercy.healPct, ['mercy']);
    // 锁环「借灯 / 回廊 / 长明」：只在往上走时生效，跳层不回血，防止来回刷
    // 三枚环按**合计百分比一次取整**（sim 也是这么算的，改成逐枚取整会差 ±1 点、两边开始漂），
    // 但来源仍逐枚列名——账是合计的，说给玩家的是「哪几枚给的」。
    if (dir > 0 && firstVisit) {
      const rings = [];
      if (hasRing('lamp')) rings.push('lamp');
      if (hasRing('stair')) rings.push('stair');
      if (hasRing('lamp2')) rings.push('lamp2');
      const pct = (rings.indexOf('lamp') >= 0 ? 0.05 : 0) + (rings.indexOf('stair') >= 0 ? 0.04 : 0)
        + (rings.indexOf('lamp2') >= 0 ? 0.04 : 0);
      if (pct > 0) gain(pct, rings);
    }
    // 基石之环：残血进新层才触发（跌破三成回 15%），是「救命」不是「续航」，与借灯类不冲突。
    // 判据与回血都按 hpRef()（本局峰值），不按 maxHp：这枚环在第 3 章（钟塔 14–26），
    // 而进钟塔时 maxHp 被重置回 82、血却随身带着几百 ⇒ 按 maxHp 判一次也成不了（12-12 17:0x 前的实况）。
    if (dir > 0 && firstVisit && hasRing('bulwark')) {
      const ref = hpRef();
      if (s.hp < ref * (D.hpLowShare || 0.3)) {
        // 分母是峰值（hpRef），不是 maxHp——不能走 gain（那两个都是 maxHp 口径）
        const v = Math.round(ref * 0.15);
        s.hp += v; heal += v;
        if (v > 0) healSrc.push({ ks: ['bulwark'], v });
      }
    }
    // 血线（2026-12-02 12:2x）：每上一层记一行「进门时还剩多少」，死亡页据此说清
    // **血是从哪一层开始不够的**（此前死亡页只说死于谁、挨了多少，玩家读完不知道自己错在哪一层）。
    // 口径：①按**进度号**存（`floorLabel` 直接吃，不用再换刻度）；②同一层只留**最薄的那次**
    // （下楼补血再上来不该把紧张抹掉）；③回血类（慈悲/锁环/基石）先结算再记，记的是真正带着进门的血。
    // ④分母也从 maxHp 换成 hpRef()（2026-12-12 17:0x）：换塔时 maxHp 缩回该塔起始值，
    //    存进去的「还剩几成」恒 >100% ⇒ 死亡页第一句永远是「血一直没紧过，你是被最后那一下打穿的」，
    //    把慢慢耗死的局说成猝死——玩家照着这句错话去改走法会越改越差。
    if (dir > 0 && s.maxHp > 0) {
      const ref = hpRef();
      const f = s.flags.hpT = Array.isArray(s.flags.hpT) ? s.flags.hpT : [];
      const p = D.progressNo(target);
      let row = null;
      for (let i = 0; i < f.length; i++) if (f[i] && f[i].f === p) { row = f[i]; break; }
      if (!row) { row = { f: p, hp: s.hp, m: ref }; f.push(row); }
      else if (s.hp < row.hp) { row.hp = s.hp; row.m = ref; }
      // 极端档（长局反复上下楼）不该把存档撑大：只留最深 60 行，浅的先掉
      if (f.length > 60) { f.sort((a, b) => a.f - b.f); f.splice(0, f.length - 60); }
    }
    // 惜挡之环：这一层一次格挡都没动，离开时补 9 金——盾成了「保命还是换钱」的一笔账。
    // 每层只结一次（spare_f<层>），上下楼来回走刷不到；没学盾谱拿不到这笔钱，
    // 否则它就成了无条件发钱的老好人环。
    let gold = 0;
    const spareKey = 'spare_f' + from;
    if (dir > 0 && hasRing('spare') && s.flags.hasBlock
        && !s.flags[spareKey] && blockUsedAt(from) === 0) {
      s.flags[spareKey] = true;
      gold = SPARE_GOLD;
      s.gold += gold;
    }
    // 行商秤：换到新层就把 `>` 从上一层收到这一层（start 处 / 中间层都不留旧砖）。
    // 放在 return 前、save 前（stairGo 会立刻 save）；main 随后调 beginFloor 时同层已落脚，不重复搬。
    if (hasArtifact('moveshop')) deployPortableShop(false);
    return { floor: target, x: nx, y: ny, heal, healSrc, gold };
  }

  // 本局血量尺度（2026-12-12 17:0x）：12-11 取消生命上限之后，maxHp 只跟「这一塔的起始值 + 等级」，
  // 而血能靠药水/宝石/遗迹涨到它的好几倍（sim 锈塔第 2 层就已 88/34）。于是所有拿 maxHp 当分母的
  // 地方一起失真：血条比例恒 >1（截成 100% ⇒ `low` 与「快撑不住了」一次都不响）、
  // 画布暗角按 0.25 判也永不触发、基石之环的「低于三成」永远不成立（换塔时 maxHp 还缩回 82）。
  // 唯一说得清「这条命有多厚」的尺是**本局见过的最厚的血**：峰值只升不降，换塔不缩。
  // 它不会自激：回血只按「跌破峰值三成」这一档给（30% + 15% = 45% 仍低于峰值），抬不高分母。
  function hpRef() {
    if (!s) return 1;
    if (!s.flags) s.flags = {};
    const peak = Math.max(s.hp || 0, s.maxHp || 0, s.flags.hpPeak || 0);
    if (peak > 0) s.flags.hpPeak = peak;   // 读一次记一次：不必在每个加血点各写一遍
    return Math.max(1, peak);
  }

  // atFloor（可选）＝按**那一层**的怪物数值算，不是按玩家脚下的层。
  // `walkReach` 要问「往下第 N 层挡着的这只怪打得过吗」，同一只字（比如 `t`）在每层被
  // `D.monAt` 补成不同的血攻（见 monAt 的层初基准），拿脚下的层去算会得到一个假答案。
  function predict(ch, atFloor) {
    return predictBase(ch, false, atFloor);
  }

  // 怪物特性对「这场仗」的三条口径：坚固改破防线 / 魔攻改挨打线 / 连击改出手倍率。
  // `predictBase`（战前预测、实战承伤、缠斗账都走它）与 `margin`（图鉴「加 1 点攻/防各少挨多少」）
  // 必须同读这一处——以前两处各写一遍，改一次系数就会分裂成「面板说一套、图鉴说另一套」，
  // 而这种分裂只在下一次调数值时才暴露（2026-12-03 自检记的待办）。
  const TRAIT_DOUBLE_MULT = 1.7;   // 连击：第二下是收招的余劲，只有七成力
  function traitEdge(tr, atk, def, foeDef) {
    return {
      eDef: tr === 'solid' ? atk - 1 : foeDef,   // 坚固：敌人防御视为我攻 −1（回合数恒等于血量）
      myDef: tr === 'magic' ? 0 : def,            // 魔攻：你的防御视作 0，堆防在这里没有意义
      mul: tr === 'double' ? TRAIT_DOUBLE_MULT : 1,
    };
  }

  // 承伤的三个乘区（守誓之盾 → 铁壁之誓 → 开局难度），顺序不能换：
  // 盾是「先挡掉一成二」（向下取整），誓约与难度是「在剩下的上面再加成」（四舍五入）。
  // 同样只写一处——`predictBase` 与 `margin` 都从这儿拿数，图鉴的「攻 +1 省 N 血」
  // 才能与战前面板上的「这一战掉 N 血」对上（2026-12-04 收单源）。
  // mulLog（可选）：把**这一档减伤叫什么、减了多少、从几压到几**记进调用方给的数组。
  // 战斗演出用它把「盾」写成一条能对账的乘法链（2026-12-13 用户「格挡没有实感」）：
  // 屏幕上有「守誓之盾×2 −24% 40→31 · 格挡 −45% 31→17」，玩家自己就能算出 31→17 是怎么来的。
  // 只记不改——不传 mulLog 时行为一字不差（图鉴 / sim / 战前卡都不记账）。
  function applyTakeMuls(dmg, mulLog) {
    if (dmg <= 0) return dmg;
    let v = dmg;
    // 守誓之盾可叠：一层 −12%，封顶 −60%（2026-12-11 用户「遗物可以叠加」）。
    // 口径是**加法**（1 − 0.12×层），不是 0.88 连乘——连乘到第 5 层是 −50.1%，
    // 玩家按「每层 −12%」算出来的数才是对的（心算口径见 data.relics 的 stack 注释）。
    const wardN = relicCount('ward');
    if (wardN) {
      const mul = Math.max(D.relics.ward.takeFloor, 1 - D.relics.ward.takeStep * wardN);
      const from = v;
      v = Math.max(1, Math.floor(v * mul));
      if (mulLog) mulLog.push({ k: 'ward', n: wardN, pct: Math.round((1 - mul) * 100), from, to: v });
    }
    // 铁壁之誓：每场承伤 −12%。写进基础承伤，预测 / 实战 / 缠斗账读的是同一个数
    if (vow() === 'guard') {
      const gm = D.vows.guard.takeMul;      // 只有这一处读它（契约钉着出现次数）
      const from = v;
      v = Math.max(1, Math.round(v * gm));
      if (mulLog) mulLog.push({ k: 'vow', n: 1, pct: Math.round((1 - gm) * 100), from, to: v });
    }
    // 开局三路的难度乘区（利刃 +10% / 重压 +20%）：只加怪物伤害，同样写进基础承伤
    const vd = D.vows[vow()];
    if (vd && vd.dmgMul && vd.dmgMul !== 1) {
      const from = v;
      v = Math.max(1, Math.round(v * vd.dmgMul));
      // 2026-12-13 13:1x 自检：这一步原来不记账 ⇒ 盾账的链尾停在难度乘区**之前**，
      // 同一屏上「这一场承伤 33 → 29」与真扣的 32（利刃）/ 35（重压）打架，
      // 而且下一段格挡的 from 是 32、上一段的 to 是 29，链里那两格箭头根本接不上。
      // 记成 k:'diff'，pct 沿用「减伤百分比」的符号 ⇒ 加伤是负数（利刃 −10）。
      if (mulLog) mulLog.push({ k: 'diff', n: 1, pct: Math.round((1 - vd.dmgMul) * 100), from, to: v });
    }
    // 承伤一律落成整数（2026-12-11 用户报「0 血还能战斗」）：
    // 连击的 ×1.7 会算出 20.4 这种小数，`hp -= 20.4` 就把血留在 0.4 —— 状态里还活着，
    // HUD 走 Math.round 显示成 0，玩家看到「0 血」却还能继续打零伤的怪；存档时
    // `Math.round(0.4)` 更把它变成真正的 0，读档后一具 0 血的尸体满塔走。
    // 设计公理本来就只许整数（血要能心算），所以在这里一次性收口：
    // 盾/誓约/难度三个乘区算完再取整，别的口径（战前卡、图鉴、缠斗账）都读它，数字只会更干净。
    return Math.max(0, Math.round(v));
  }

  // 持久的「我这边还有什么在减伤」：净芯之环 ×0.94 / 钟之环（对 Boss）×0.85 / 战意（只对碑魔）。
  // 三条都是买了就一直在的东西，必须算进「这一战实际掉多少」——否则图鉴写 792、战前卡写 404，
  // 同一只怪两屏差近一倍，玩家自己算出来的那个数是假的（2026-12-04 16:0x 量到，碑魔差 388）。
  // 顺序照实战走（ward2 → 钟 → 格挡/架盾 → 战意），因为每一步都四舍五入，换顺序会差 1 点。
  // `bs` 是格挡/架盾的乘区，1 表示白打；架盾**不**进图鉴（见 `predictReal` 的注释）。
  const RING_WARD2_MUL = 0.94;
  const RING_BELL_MUL = 0.85;
  function takeMuls(dmg, m, bs, mulLog) {
    if (dmg == null || dmg <= 0) return dmg;
    let v = dmg;
    if (hasRing('ward2')) {
      const from = v;
      v = Math.round(v * RING_WARD2_MUL);
      if (mulLog) mulLog.push({ k: 'ward2', n: 1, pct: Math.round((1 - RING_WARD2_MUL) * 100), from, to: v });
    }
    if (hasRing('bell') && m && m.boss) {
      const from = v;
      v = Math.round(v * RING_BELL_MUL);
      if (mulLog) mulLog.push({ k: 'bell', n: 1, pct: Math.round((1 - RING_BELL_MUL) * 100), from, to: v });
    }
    // 格挡 / 架盾是**这一场**的手艺，单独记一档：演出要把「盾谱那一次」说成它自己的减伤，
    // 不能让玩家以为守誓之盾多挡了一截（两件盾的账混在一起就不可心算了）。
    if (bs != null && bs !== 1) {
      const from = v;
      v = Math.round(v * bs);
      if (mulLog) mulLog.push({ k: bs === BLOCK_SPREAD ? 'spread' : 'block', n: 1, pct: Math.round((1 - bs) * 100), from, to: v });
    }
    const z = zealScale(m);
    if (z < 1) {
      const from = v;
      v = Math.round(v * z);
      if (mulLog) mulLog.push({ k: 'zeal', n: 1, pct: Math.round((1 - z) * 100), from, to: v });
    }
    return v;
  }

  // 基础预测（不含格挡视角）
  // 怪物特性：first 先攻 / magic 魔攻 / double 连击 / solid 坚固
  // 这四种属性决定「该加攻还是该加防」——魔塔数值解谜的核心
  // tangle=true 是「缠斗」视角：不急着收招，一个回合来回多磨一轮——
  // 多挨一轮（先攻怪也一样），换来这一战看得更清：经验翻倍（TANGLE_EXP）。
  function predictBase(ch, tangle, atFloor, mulLog) {
    // atFloor：按那一层的怪算（`walkReach` 问的是「下面第 N 层挡路的这只打得过吗」）。
    // 其余调用方不传，仍然是脚下的层——行为一字不差。
    const m = D.monAt(ch, atFloor == null ? s.floor : atFloor);
    if (!m || m.ghost) return null;
    const tr = m.trait || '';
    const edge = traitEdge(tr, s.atk, s.def, m.def);
    // 旧十字架：对亡灵的每一次攻击按攻击力结算；可叠，一层 ×1.5、每层再 +0.5（加法）
    const crossN = relicCount('cross');
    const effAtk = crossN && m.kind === '亡' ? Math.round(s.atk * (1 + 0.5 * crossN)) : s.atk;
    const out = effAtk - edge.eDef;
    if (out <= 0) return { win: false, reason: '攻击力不足，无法破防', damage: null, rounds: null, m, trait: tr };
    const rounds = Math.ceil(m.hp / out);
    const per = Math.max(0, m.atk - edge.myDef) * edge.mul;
    // 先攻：连最后一击之前也要先挨一下，残血时不能碰
    const hitsBase = tr === 'first' ? rounds : Math.max(0, rounds - 1);
    // 缠斗：故意拖长这一场，让对方多一次出手机会（多挨一轮）
    const hits = tangle ? hitsBase + 1 : hitsBase;
    const damage = applyTakeMuls(hits * per, mulLog);
    return {
      win: s.hp > damage,
      reason: s.hp > damage ? '' : '生命不足，这场战斗会要你的命',
      damage, rounds, per, out, m, trait: tr,
    };
  }

  // 带格挡视角的预测：残血玩家可以用"这一层还没用过的格挡"换命——
  // 以前 win 判定不含格挡，会被"这场战斗会要你的命"拦住，玩家明明算得出活路
  // 生死口径与 fight 一致：用「真实承伤」（誓约/锁环乘区在内）判定，
  // 避免出现「预判能赢、开打被拒」的演出落差（铁壁 ×1.18 下会出现）
  function predictOpt(ch, allowBlock) {
    const p = predictBase(ch);
    if (!p || p.damage === null) return p;
    const fd = fightDamage(ch, false);
    if (fd && s.hp > fd.damage) return p;
    if (allowBlock && canBlock()) {
      const b = fightDamage(ch, true);
      if (b && s.hp > b.damage) {
        return Object.assign({}, p, { win: true, reason: '', blockSave: true, blockDamage: b.damage });
      }
    }
    return Object.assign({}, p, { win: false, reason: p.reason || '生命不足，这场战斗会要你的命' });
  }

  // 图鉴用：加 1 点攻 / 1 点防，各能少挨多少血（含十字架、守誓之盾、锁环、战意等乘区）
  // 只给边际收益，不给结论——「该加什么」仍然留给玩家判断
  function margin(ch) {
    const m = D.monAt(ch, s.floor);
    if (!m || m.ghost || !s) return null;
    const tr = m.trait || '';
    const crossN = relicCount('cross');   // 十字架可叠：倍率 = 1 + 0.5×层（与 predictBase 同一条）
    const calc = (atk, def) => {
      const edge = traitEdge(tr, atk, def, m.def);
      const eff = crossN && m.kind === '亡' ? Math.round(atk * (1 + 0.5 * crossN)) : atk;
      const out = eff - edge.eDef;
      if (out <= 0) return null;
      const rounds = Math.ceil(m.hp / out);
      const per = Math.max(0, m.atk - edge.myDef) * edge.mul;
      const hits = tr === 'first' ? rounds : Math.max(0, rounds - 1);
      // 与实战同一条乘区链（守誓之盾/誓约/难度 → 锁环 → 战意）。架盾传 1：它是本层一次性的
      // 花费，图鉴是全塔参考表，跟着当层走会让「不在这一层的 32 行」全错（见 `predictReal`）。
      return takeMuls(applyTakeMuls(hits * per), m, 1);
    };
    const base = calc(s.atk, s.def);
    if (base == null) return null;
    const up = calc(s.atk + 1, s.def);
    const dp = calc(s.atk, s.def + 1);
    // 边际只给整数：连击（×1.7）会让承伤落在小数上（锈牙 -2488.8），
    // 图鉴上「攻 +1 省 103.7000000000027 血」既不可心算、也不是玩家能拿到的量
    // （血在 HUD 上是整数）。`base` 保持原值，它是「这一战掉多少」的真身，与 `predict` 逐位对齐。
    const edgeInt = (d) => (d == null ? 0 : Math.max(0, Math.round(d)));
    return {
      atk: up == null ? 0 : edgeInt(base - up),
      def: dp == null ? 0 : edgeInt(base - dp),
      base,
    };
  }

  // 秤上那句话的数字：「攻 +1 · 本层少挨 N」。
  // 2026-12-14 11:0x：图鉴给的是**逐只怪**的边际（「攻 +1 省 12 血」），可玩家在秤上要答的是
  // 「这件货在这一层值不值」——本层七八只怪里只有跨过回合阈值的那几只省得下血，逐只读一遍
  // 再把它们加起来，是这个决定里唯一那步加法。零伤层与清空的层**不给数**（返回 null）：
  // 那时「本层少挨 0」和「本层不减伤」都是废话，摊上只该写「攻 +1」。
  // 乘区与四舍五入全在 `margin()` 里（十字架/锁环/战意/连击），这里只做同一出口的累加；
  // 地板上的格子清掉就不再计入 ⇒ 读数是「这一层还剩下的仗」。
  function atkCutHere() {
    if (!s) return null;
    const map = useMap(s.maps[s.floor]);
    if (!map) return null;
    let cells = 0;
    let cut = 0;
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        const ch = map[y][x];
        if (!D.monsters[ch] || D.monsters[ch].ghost) continue;
        cells += 1;
        const m = margin(ch);
        if (m && m.atk > 0) cut += m.atk;
      }
    }
    return cells ? cut : null;
  }

  // 展示口径的「这一战白打掉多少」：基础承伤再上锁环与战意。
  // 图鉴 / 棋盘徽记（窥探之镜）/ 怪物速查卡三处都读它——它们与战前卡上那句「这一战掉 N 血」
  // 必须是同一个数，否则玩家照着图鉴算、撞上去发现不是那么回事。
  //
  // **不含架盾与格挡**：那是本层/本场一次性的花费，战前面板已经单独列出（「架盾 · 本层余下每场 −15%」
  // 与「挡这一场」）。图鉴是全塔 36 行的参考表，跟着当层架盾走会让「不在这一层的 32 行」全错；
  // 而当层那 3–4 行真去撞时，战前卡给的是含架盾的真值——两屏差的那 15% 正是玩家刚花掉的那面盾。
  function predictReal(ch) {
    const p = predictBase(ch, false);
    if (!p || p.damage === null) return p;
    const dmg = takeMuls(p.damage, D.monAt(ch, s.floor), 1);
    const alive = s ? s.hp > dmg : p.win;
    return Object.assign({}, p, {
      damage: dmg,
      win: alive,
      reason: alive ? '' : (p.reason || '生命不足，这场战斗会要你的命'),
    });
  }

  function levelUp() {
    let ups = 0;
    const g = D.growth || { atk: 1, def: 1, defEvery: 2, maxHp: 2 };
    while (s.level < D.levelExp.length + 1 && s.exp >= D.levelExp[s.level - 1]) {
      s.level++;
      s.atk += g.atk;
      // 防御每两Level +1：小数值里 +1 防就是「一只怪从掉 3 血变成掉 2 血」，
      // 每级都加会把后半塔的怪全变成零伤。
      if (!g.defEvery || s.level % g.defEvery === 0) s.def += g.def;
      // 灯油可叠：一层 +2 生命，两层 +4（每级都算）
      const gain = g.maxHp + 2 * relicCount('vigor');
      s.hp += gain;
      s.maxHp += gain;
      ups++;
    }
    return ups;
  }

  function pickup(ch) {
    if (ch === '$') {
      // 金币袋按塔缩放（与物价/药水同一 mul）：锈塔 5、灰塔 15、钟塔 40、主塔 70
      const g = Math.round(5 * ((D.towerOf(s.floor) || {}).mul || 1));
      s.gold += g;
      return { type: 'pickup', msg: `拾取金币 ×${g}`, short: `+${g}💰`, good: true };
    }
    const it = D.items[ch];
    if (!it) return null;
    if (it.type === 'story') {
      if (it.flag && !s.flags[it.flag]) s.flags[it.flag] = true;
      return { type: 'story', story: it.story, msg: '拾取了一本泛黄的手记', good: true };
    }
    if (it.type === 'gold') {
      // 一袋金币同样按塔 mul 缩放（o 砖：锈 10 / 灰 30 / 钟 80 / 主 140）
      const g = Math.round(it.value * ((D.towerOf(s.floor) || {}).mul || 1));
      s.gold += g;
      return { type: 'pickup', msg: `拾取${it.name}，金币 +${g}`, short: `+${g}💰`, good: true, story: it.story || null };
    }
    if (it.type === 'relic') {
      addRelic(it.relic);          // 叠加：同一个砖位不会出现两次，但计数口径与祭坛/商店一致
      if (it.relic === 'edge') s.atk += 2;
      const r = D.relics[it.relic];
      return {
        type: 'relic', relic: it.relic, story: it.story || null, name: it.name,
        msg: `获得遗物「${it.name}」· ${r ? r.desc : ''}`, good: true,
      };
    }
    if (it.type === 'hp') {
      // 干粮之环（ration）：药水回复量 +30%，地图上的和商店买的同口径
      const heal = potionHeal(it.value);
      // 2026-12-11 取消生命上限（用户口径）：药水随时能喝、喝了就叠上去，不再有「已满留原地」。
      s.hp += heal;
      return { type: 'pickup', msg: `拾取${it.name}，生命 +${heal}`, short: `+${heal}❤`, good: true };
    }
    if (it.type === 'atk') { s.atk += it.value; return { type: 'pickup', msg: `拾取${it.name}，攻击 +${it.value}`, short: `+${it.value}🗡️`, good: true }; }
    if (it.type === 'def') { s.def += it.value; return { type: 'pickup', msg: `拾取${it.name}，防御 +${it.value}`, short: `+${it.value}🛡`, good: true }; }
    if (it.type === 'both') { s.atk += it.value; s.def += it.value; return { type: 'pickup', msg: `拾取${it.name}，攻击 +${it.value} · 防御 +${it.value}`, short: `攻+${it.value} 防+${it.value}`, good: true }; }
    if (it.type === 'key') { s.keys[it.key]++; return { type: 'pickup', msg: `拾取${it.name}`, short: '+钥匙', good: true }; }
    if (it.type === 'block') {
      const first = grantBlock();
      // 读不懂/读过了都不是「把砖拿走」：`keep` 让这一格留着，改天还能再读一遍。
      // 2026-12-13 06:0x：与 block2 同一个病（那处更能咬人），见下面那条注释。
      if (!first) return { type: 'pickup', msg: `盾谱的残页你早就读过了`, short: '已学', good: false, keep: true };
      return { type: 'pickup', msg: `拾取${it.name}，你学会了格挡`, short: '+🛡格挡', good: true, blockLearned: true, story: it.story || null };
    }
    if (it.type === 'block2') {
      // 后半部：以学会前半部为前提——没学过时读不透，先记住位置
      // 2026-12-13 06:0x 修：这两条拒绝分支原本没有 `keep` ⇒ tryMove 照常 `setTile('.')`，
      // 于是「没学前半部就踩上后半部」＝**这块砖当场被抹平**，一局之内 42% 格挡、卸伤转经验、
      // 结算签名彩蛋全部永久不可得，而屏幕上只留一句「你连起手都还没学」。读不懂不是拿走。
      if (!s.flags.hasBlock) {
        const frontAt = D.floors.findIndex((f) => (f.map || []).some((row) => String(row).indexOf('j') >= 0));
        const where = frontAt >= 0 ? D.floorLabel(frontAt + 1) : null;
        return {
          type: 'pickup',
          msg: `后半部全是口诀，你连「起手」都还没学——${where ? `先回${where}找前半部` : '先去找前半部'}，这块留在这儿`,
          short: '读不懂',
          good: false,
          keep: true,
        };
      }
      if (s.flags.hasBlock2) return { type: 'pickup', msg: '后半部你已经背下来了', short: '已学', good: false, keep: true };
      s.flags.hasBlock2 = true;
      save();
      return { type: 'pickup', msg: `拾取${it.name}：格挡承伤降到 42%，卸掉的伤三成化为经验`, short: '+🛡后半', good: true, blockLearned2: true, story: it.story || null };
    }
    return null;
  }

  function finish(ending) {
    s.won = true;
    s.ending = ending;
    s.finishedAt = Date.now();
    save();
    emit('finish', { ending });
  }

  function tryMove(dx, dy) {
    if (!s || s.over || s.won) return { type: 'idle' };
    const nx = s.x + dx;
    const ny = s.y + dy;
    if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) return { type: 'blocked' };
    const ch = tile(nx, ny);
    if (ch === '#') return { type: 'blocked', msg: '石墙挡住了去路' };

    // 暗墙（2026-12-01）：看着是墙，撞一下就塌。经典魔塔的「密道」——玩家得主动去撞。
    // 不移动、不消耗回合，只把这一格改成地面并留一条 flag 给成就/提示用。
    // 点击寻路不会穿过它（看得见的是墙），所以要玩家自己点那面墙。
    if (ch === 'x') {
      setTile(nx, ny, '.');
      s.flags.secretFound = (s.flags.secretFound || 0) + 1;
      saveSoon();
      return { type: 'open', msg: '这面墙是空的——一推就塌了', good: true };
    }

    // 塔的碑文：立在路边的石碑，不可通行；走到旁边（撞它）读一遍
    if (ch === '!') {
      if (!s.flags.steleRead) {
        s.flags.steleRead = true;
        save();
        return { type: 'story', story: 'stele', good: true };
      }
      return { type: 'blocked', msg: '碑上的字你已经读过了' };
    }

    // 剧情 NPC（2026-11-30）：不可通行，撞上去说话；说完由 npcStepAside 把 `&` 从道心挪进凹龛。
    // 不放进 D.monsters：它不是怪，不参战、不算击杀，也不进「这一层还剩几只怪」的读数。
    if (ch === '&') {
      const npc = D.npcOn ? D.npcOn(s.floor) : null;
      if (npc && npc.ch === ch) return { type: 'npc', id: npc.id, again: !!s.flags[npc.flag] };
      return { type: 'blocked', msg: '她挡在路中间' };
    }

    if (D.monsters[ch]) {
      const m = D.monsters[ch];
      if (m.ghost) {
        setTile(nx, ny, '.');
        moveTo(nx, ny);
        saveSoon();
        return { type: 'story', story: ghostStory(), good: true };
      }
      return { type: 'battle', ch, dx, dy, prediction: predict(ch) };
    }

    if (ch === 'y' || ch === 'r') {
      if (s.keys[ch] > 0) {
        s.keys[ch]--;
        setTile(nx, ny, '.');
        moveTo(nx, ny);
        s.flags['door_f' + s.floor] = true;
        s.flags['door_' + ch] = true;
        saveSoon();
        return { type: 'open', msg: `用${keyName(ch)}打开了门`, good: true };
      }
      return { type: 'locked', msg: `需要${keyName(ch)}才能打开` };
    }

    if (ch === 'u' || ch === 'n') {
      const dir = ch === 'u' ? 1 : -1;
      // 塔门先问一句（见 isTowerDoor 的注释）：这一格长得和下楼楼梯一样，踩上即退＝整座塔重建。
      // 人不动、地图不动、不存档——取消就是「原地什么也没发生」。
      if (dir < 0 && isTowerDoor(nx, ny)) return { type: 'towerDoor', dx, dy };
      // 踩上去就换层（2026-12-04 用户：「不要每次进新一层都弹窗问，点了就直接进」）。
      // 上一版在「楼梯同时是过道」时弹一次确认，实测 89 个楼梯里 80 个都满足，
      // 等于每上一层都要多点一下——为了 9 处割点让 71 个正常楼梯陪绑，不值。
      // 那 9 处已在地图上补了旁路（见 forge.js 的 stairBypass），所以这里不必再问。
      moveTo(nx, ny);
      const r = changeFloor(dir);
      save();
      return { type: 'floor', msg: `来到第 ${D.floorNo(s.floor)} 层 · ${D.floors[s.floor].name}`, dir, at: r };
    }

    if (ch === 'T') {
      moveTo(nx, ny);
      save();
      return { type: 'princess', hasJournal: !!s.flags.journal };
    }

    if (ch === 'M' || ch === '<' || ch === '>') {
      moveTo(nx, ny);
      save();
      // 三种店共用一段 UI（openShop），只把模式带出去：M 普通秤 / < 器阁 / > 行商秤
      return { type: 'shop', shopMode: ch === '<' ? 'art' : (ch === '>' ? 'mobile' : 'stall') };
    }

    if (ch === 'X') {
      moveTo(nx, ny);
      if (s.flags['altar_f' + s.floor]) { saveSoon(); return { type: 'move' }; }
      save();
      return { type: 'altar' };
    }

    if (ch === '?') {
      moveTo(nx, ny);
      if (s.flags['ev_f' + s.floor]) {
        saveSoon();
        return { type: 'move' };
      }
      save();
      return { type: 'event', eventId: pickEvent() };
    }

    if (ch === 'K') {
      moveTo(nx, ny);
      if (s.flags.heart) { saveSoon(); return { type: 'move', msg: '石头还在跳' }; }
      save();
      return { type: 'heart' };
    }

    if (ch === '.') {
      // 隐藏门层（无名 19 暗厅）：窄梯口平时被碑魔压着——视觉上画成封着的窄梯，
      // 撞上去也只拦不改图；打倒 U 后 revealCore 把这一格换成 u。
      const hf = D.floors[s.floor];
      const hg = hf && hf.hiddenGate && hf.gate;
      if (hg && hg[0] === nx && hg[1] === ny && !s.flags.bossKilled_U) {
        return { type: 'locked', msg: '窄梯口被碑魔压着——先打倒它，路才会露出来' };
      }
      moveTo(nx, ny);
      saveSoon();
      return { type: 'move' };
    }

    moveTo(nx, ny);
    const res = pickup(ch);
    if (res) {
      // keep：药水在满血时不消耗（还留在这一格），别把格子抹成地板
      if (!res.keep) setTile(nx, ny, '.');
      save();
      if (res.type === 'story') emit('story', res.story);
      return res;
    }
    saveSoon();
    return { type: 'move' };
  }

  // ---------- 本层快照：软锁兜底 ----------

  function floorHasMonster() {
    const map = useMap(s.maps[s.floor]);
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        const m = D.monsters[map[y][x]];
        if (m && !m.ghost) return true;
      }
    }
    return false;
  }

  // ---------- 层阶之钥：在走过的楼层之间跳 ----------
  // 2026-11-28 多塔：进度按「当前这座塔」记，不按全局平铺索引。
  // 旧实现读 maxFloor（全局最高），玩家走完三座矮塔后进主塔，行囊里的 Q 会把
  // 主塔 13 层全算成「走过」——能从第 1 层直接跳到碑魔面前，也能跳进别的塔。
  // towerMax 是每座塔自己的一份足迹；旧档没有这份字段时按塔的入口层算。
  function towerMaxOf(t) {
    if (!s || !s.flags || !t) return 0;
    const m = s.flags.towerMax && s.flags.towerMax[t.id];
    return typeof m === 'number' ? m : t.floors[0];
  }
  function visitedMax() {
    if (!s) return 0;
    const t = D.towerOf(s.floor);
    return Math.max(towerMaxOf(t), s.floor);
  }

  // 往前开一层的代价：封掉目标层最值钱的两件消耗品/装备。
  // 只挑普通道具，剧情物、遗物、商人、楼梯、Boss 门闩一律不动。
  const SEAL_ORDER = ['h', 'c', 'a', 'b', 'm', 'P', 's', 'd', 'L', 'p', 'k'];
  const SEALABLE = ['hp', 'atk', 'def', 'both', 'key'];
  function sealPlan(target) {
    if (!s || !s.maps[target]) return [];
    const map = useMap(s.maps[target]);
    const found = [];
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        const ch = map[y][x];
        const it = D.items[ch];
        if (!it || SEALABLE.indexOf(it.type) < 0) continue;
        const rank = SEAL_ORDER.indexOf(ch);
        found.push({ x, y, ch, name: it.name, rank: rank < 0 ? 99 : rank });
      }
    }
    found.sort((a, b) => a.rank - b.rank || a.y - b.y || a.x - b.x);
    return found.slice(0, 2);
  }

  // 一次性「往前开一层」：明码取舍，UI 用这个对象把代价写在按钮上
  function gateForth() {
    if (!s) return { ok: false, msg: '没有进行游戏' };
    if (!hasRelic('gate')) return { ok: false, msg: '你没有层阶之钥' };
    if (s.flags.gateForth) return { ok: false, msg: '钥匙只能往前开一次' };
    const t = D.towerOf(s.floor);
    const target = visitedMax() + 1;
    if (target > t.floors[t.floors.length - 1]) return { ok: false, msg: '这座塔的顶已经在你脚下了' };
    if (s.floor !== visitedMax()) return { ok: false, msg: '先回到你走过的最高层' };
    // 锁匠守着的章末层不能绕过去，否则四个 Boss 与章节叙事会被一脚跨掉
    if (D.floors[target].boss) return { ok: false, msg: '锁匠守着那一层，钥匙绕不过去' };
    return { ok: true, target, seals: sealPlan(target), msg: '' };
  }

  function sealTiles(target, plan) {
    const sealed = [];
    plan.forEach((p) => {
      if (s.maps[target][p.y][p.x] !== p.ch) return;
      s.maps[target][p.y][p.x] = '.';
      sealed.push({ floor: target, x: p.x, y: p.y, name: p.name });
    });
    s.flags.gateSeals = (s.flags.gateSeals || []).concat(sealed);
    return sealed;
  }

  // ---------- 测试版跳层（2026-11-29）----------
  // 与 jumpTo 的区别：不看层阶之钥、不看走过没走过、可以跨塔。
  // 跨塔时按那座塔的起始属性重开（带已得印记）——否则拿塔一的 10/10 进塔四，
  // 一进层就被第一只怪带走，测出来的东西全是假的。
  function devJump(target) {
    if (!s) return { type: 'refuse', msg: '没有进行游戏' };
    const t = D.towerOf(target);
    if (!t || target < 0 || target >= D.floors.length) return { type: 'refuse', msg: '没有那一层' };
    const changing = t.id !== s.flags.tower;
    if (changing) {
      // 先定「哪些塔已经走通」，再算印记——顺序反了会让塔四按无印的 22/20 开局
      const pre = D.towers.filter((x) => !x.main && x.order < t.order).map((x) => x.id);
      s.flags.towersCleared = t.main ? D.towers.filter((x) => !x.main).map((x) => x.id) : pre;
      s.flags.marks = D.towers.filter((x) => !x.main && s.flags.towersCleared.indexOf(x.id) >= 0).map((x) => x.mark.id);
      const b = markBonus();
      s.atk = t.start.atk + b.atk;
      s.def = t.start.def + b.def;
      // 与 enterTower 同一条（2026-12-11）：血无上限、随身带走；maxHp 不跟随 hp
      // 2026-12-21：印记生命加成只做起始下限，不再累加到当前血（同 enterTower）
      s.hp = Math.max(1, s.hp || 0, t.start.hp + b.maxHp);
      s.maxHp = Math.max(1, t.start.maxHp + b.maxHp);
      s.gold = 0; s.exp = 0; s.level = 1;
      s.keys = { y: t.main ? 1 : 0, r: 0 };
      s.flags.hasBlock = false;
      s.flags.rings = [];
      Object.keys(s.flags).forEach((k) => {
        if (k.indexOf('relic_') === 0 || k.indexOf('buy_') === 0 || k.indexOf('art_') === 0) delete s.flags[k];
      });
      delete s.flags.portableShop;
      // 与 enterTower 同一条：换塔＝按塔开局重来，上一座塔的血线读数作废（见 changeFloor 顶部）
      s.flags.hpT = [];
      // 该塔的地图整份重置（上一次来打掉的怪不该留在这个世界里）
      t.floors.forEach((fi) => {
        s.maps[fi] = D.floors[fi].map.map((row) => row.split(''));
        Object.keys(s.flags).forEach((k) => { if (k.endsWith('_f' + fi)) delete s.flags[k]; });
      });
      s.flags.tower = t.id;
    }
    s.floor = target;
    s.flags.tower = t.id;
    s.flags.towerMax = s.flags.towerMax || {};
    s.flags.towerMax[t.id] = Math.max(s.flags.towerMax[t.id] || 0, target);
    s.flags.maxFloor = Math.max(s.flags.maxFloor || 0, target);
    // 落点：优先下楼砖，其次上楼砖，再其次起点，最后任意可站格
    const map = useMap(s.maps[target]);
    let pos = null;
    const scan = (ch) => {
      for (let y = 0; y < MH && !pos; y++) for (let x = 0; x < MW; x++) if (map[y][x] === ch) { pos = { x, y }; return; }
    };
    scan('n'); if (!pos) scan('@'); if (!pos) scan('u');
    if (!pos) {
      for (let y = 0; y < MH && !pos; y++) {
        for (let x = 0; x < MW; x++) if ('.unMX?TK!'.indexOf(map[y][x]) >= 0) { pos = { x, y }; break; }
      }
    }
    s.x = pos ? pos.x : 1; s.y = pos ? pos.y : 1;
    if (hasArtifact('moveshop')) deployPortableShop(false);
    s.over = false; s.won = false; s.ending = null;
    s.snap = null; s.floorEnter = null;
    save();
    emit('newgame');
    return { type: 'floor', floor: target, tower: t, msg: `跳到 ${D.depthText(target)}` };
  }

  function jumpTo(target) {
    if (!s) return { type: 'refuse', msg: '没有进行游戏' };
    if (!hasRelic('gate')) return { type: 'refuse', msg: '你没有层阶之钥' };
    if (target < 0 || target >= D.floors.length) return { type: 'refuse', msg: '没有那一层' };
    if (D.towerOf(target).id !== D.towerOf(s.floor).id) return { type: 'refuse', msg: '层阶之钥只认当前这座塔' };
    if (target === s.floor) return { type: 'refuse', msg: '你就在这一层' };
    const max = visitedMax();
    const forth = target > max ? gateForth() : null;
    if (forth) {
      if (!forth.ok) return { type: 'refuse', msg: forth.msg };
      if (target !== forth.target) return { type: 'refuse', msg: '钥匙一次只能往前开一层' };
    }
    const sealed = forth ? sealTiles(target, forth.seals) : [];
    if (forth) {
      s.flags.gateForth = true;
      s.flags.maxFloor = Math.max(s.flags.maxFloor || 0, target);
    }
    // 跳层也是「离开这一层」：借的力在这里还回去（属性不会被重设，只能显式扣）
    clearBorrow();
    s.floor = target;
    const tid = D.towerOf(target);
    s.flags.towerMax = s.flags.towerMax || {};
    s.flags.towerMax[tid.id] = Math.max(towerMaxOf(tid), target);
    const map = useMap(s.maps[target]);
    let pos = null;
    for (let y = 0; y < MH && !pos; y++) {
      for (let x = 0; x < MW; x++) if (map[y][x] === 'n') { pos = { x, y }; break; }
    }
    if (!pos) {
      for (let y = 0; y < MH && !pos; y++) {
        for (let x = 0; x < MW; x++) if (map[y][x] === 'u') { pos = { x, y }; break; }
      }
    }
    // 主塔第 1 层既没有 n 也没有 u（只有 @）：跳过去时必须另找一块能站的地，
    // 否则人物保留原坐标，可能正好落在怪物格上（fuzz 实测踩到「3」）。
    if (!pos) {
      for (let y = 0; y < MH && !pos; y++) {
        for (let x = 0; x < MW; x++) if (map[y][x] === '@') { pos = { x, y }; break; }
      }
    }
    if (!pos) {
      for (let y = 0; y < MH && !pos; y++) {
        for (let x = 0; x < MW; x++) if ('.unMX?TK'.indexOf(map[y][x]) >= 0) { pos = { x, y }; break; }
      }
    }
    if (pos) { s.x = pos.x; s.y = pos.y; }
    if (hasArtifact('moveshop')) deployPortableShop(false);
    save();
    const sealMsg = sealed.length
      ? ` · 封住了${sealed.map((x) => x.name).join('、')}`
      : '';
    return {
      type: 'floor', dir: 0, jump: true, forth: !!forth,
      sealed: sealed.map((x) => x.name),
      msg: `层阶之钥：第 ${D.floorNo(target)} 层 · ${D.floors[target].name}${sealMsg}`,
      at: { floor: target, x: s.x, y: s.y, heal: 0, healSrc: [] },
    };
  }

  // ---------- 路遇：踩到 '?' 从池子里随机抽一个 ----------
  // 浅层温和；中段换「换命」；后段换与名字/时间有关的锁梁事件。
  // 2026-12-01：分档口径从「绝对层号」改成「进度比」。旧写法 `floor >= 6 ? 'c' : floor >= 3 ? 'b' : 'a'`
  // 是 22 层时代的尺子——扩到 46 层后六个 '?' 全落在第 9 层以后（8/15/20/23/32/37），
  // 于是 a、b 两档共 16 条事件从来没被抽到过（24 条里三分之二是死内容）。
  // 现在按「走了整座塔的几成」切，以后再加层也不会失配。
  function eventTier(floor) {
    // 尺子本身在 data.js（`D.eventTierOf`）——sim / map-smoke 读的是同一份，
    // 别再在这里写字面量比例（2026-12-13：sim 留了一份绝对层号的旧尺子，两套口径差出一整档）。
    return D.eventTierOf(floor === undefined ? (s ? s.floor : 0) : floor);
  }
  function eventPool(floor) {
    const tier = eventTier(floor);
    const pool = D.events.filter((e) => (e.tier || 'a') === tier);
    return pool.length ? pool : D.events;
  }

  function pickEvent(floor) {
    const fi = floor === undefined ? (s ? s.floor : 0) : floor;
    // 定向路遇（2026-12-14 06:0x）：`D.pinnedEvents` 把某条事件钉在某一层的 '?' 上。
    // 这是「三段连着读」唯一可行的落法——按档随机抽一次，同档九条的池子会把三段打散，
    // 一局最多见一段（散在三次刷新里，谁也读不出它们是一件事）。键是 0 基层索引。
    // 钉的 id 若不在表里就退回随机（数据写错时不至于开不了面板）；闸门另有两条钉住数据本身。
    const pin = D.pinnedEvents && D.pinnedEvents[fi];
    if (pin && D.events.some((e) => e.id === pin)) return pin;
    const pool = eventPool(fi);
    return pool[(nextRand() * pool.length) | 0].id;
  }

  function applyEffect(eff) {
    if (!eff) return;
    if (eff.gold) s.gold = Math.max(0, s.gold + eff.gold);
    if (eff.atk) s.atk = Math.max(1, s.atk + eff.atk);
    if (eff.def) s.def = Math.max(0, s.def + eff.def);
    // 2026-12-11 取消生命上限：eff.maxHp 现在是「生命 ±N」的直加直减（不再是天花板），
    // 所有回血都不截断——血想叠到多少就多少。maxHp 只当血条参考值（本局最厚）。
    if (eff.maxHp) s.hp = Math.max(1, s.hp + eff.maxHp);
    if (eff.healPct) s.hp += Math.round((s.maxHp || s.hp) * eff.healPct);
    if (eff.hpPct) s.hp = Math.max(1, s.hp + Math.round(s.hp * eff.hpPct));
    if (eff.hp) s.hp = Math.max(1, s.hp + eff.hp);
    if (eff.keys) Object.keys(eff.keys).forEach((k) => { s.keys[k] = (s.keys[k] || 0) + eff.keys[k]; });
    // 路遇里「刻个名字 / 放回去」这类选择，留下的是通关时的余烬，不是结算分
    if (eff.ember) s.flags.eventEmber = (s.flags.eventEmber || 0) + eff.ember;
    // 路遇里「跟老兵讨教」：授予格挡（已学过则什么都不发生）
    if (eff.block) grantBlock();
    // 路遇里「用掉这一层的格挡」：与战斗里挡一次记同一本账
    // （惜挡之环的 spare_f、顶栏 🛡剩N、决战账的最省一招都读这同一个计数）
    if (eff.useBlock) s.flags['block_n' + s.floor] = blockUsed() + Math.abs(eff.useBlock);
  }

  // 选项的「付不起」判定：这是**唯一**判据，`eventCost`（给旧调用点的字符串）
  // 与展示层（「还差 N 金」）都从这里取，否则两处口径迟早各说各话。
  function eventShortfall(o) {
    if (!s || !o || !o.effect) return null;
    const e = o.effect;
    if (e.gold && e.gold < 0 && s.gold < -e.gold) return { kind: 'gold', need: -e.gold - s.gold, msg: '金币不够' };
    if (e.keys) {
      for (const k of Object.keys(e.keys)) {
        if (e.keys[k] < 0 && (s.keys[k] || 0) < -e.keys[k]) {
          return { kind: 'key', key: k, need: -e.keys[k] - (s.keys[k] || 0), msg: '钥匙不够' };
        }
      }
    }
    // 「用掉这一层的格挡」也是付不起的一种：两种情形各说各的话，别一律写「不能格挡」
    if (e.useBlock) {
      if (!s.flags.hasBlock) return { kind: 'block', why: 'unlearned', need: 1, msg: '还没学会格挡' };
      if (blockLeft() < e.useBlock) return { kind: 'block', why: 'used', need: 1, msg: '这一层的格挡已经用掉了' };
    }
    return null;
  }
  function eventCost(o) {
    const f = eventShortfall(o);
    return f ? f.msg : null;
  }

  function resolveEvent(id, idx) {
    if (!s) return { type: 'refuse', msg: '没有进行游戏' };
    const e = D.events.find((x) => x.id === id);
    const o = e && e.options[idx];
    if (!o) return { type: 'refuse', msg: '没有这个选项' };
    const blocked = eventCost(o);
    if (blocked) return { type: 'refuse', msg: blocked };
    applyEffect(o.effect);
    // 过路之环：路遇结算后额外 40 金币（走哪条路都给，代价照付）
    const tollGold = hasRing('toll') ? 4 : 0;
    if (tollGold) s.gold += tollGold;
    s.flags['ev_f' + s.floor] = true;
    if (tile(s.x, s.y) === '?') setTile(s.x, s.y, '.');
    save();
    return { type: 'event', msg: o.msg, label: o.label, tollGold };
  }

  // ---------- 塔心石：带走，或者放下 ----------
  function heartState() {
    return s && s.flags.heart ? s.flags.heart : null;
  }

  function heartTake() {
    if (!s) return { type: 'refuse', msg: '没有进行游戏' };
    if (s.flags.heart) return { type: 'refuse', msg: '你已经做过决定了' };
    s.flags.heart = 'taken';
    s.flags.relic_heart = true;
    s.flags.heartAt = [s.x, s.y];
    const bonus = hasRing('heart') ? 2 : 0;
    s.maxHp += 3 + bonus;
    s.hp += 3 + bonus;
    if (tile(s.x, s.y) === 'K') setTile(s.x, s.y, '.');
    save();
    return { type: 'heart', choice: 'taken', name: '塔心石', msg: `你带走了塔心石 · 生命 +${3 + bonus}` };
  }

  function heartLeave() {
    if (!s) return { type: 'refuse', msg: '没有进行游戏' };
    if (s.flags.heart) return { type: 'refuse', msg: '你已经做过决定了' };
    s.flags.heart = 'left';
    save();
    return { type: 'heart', choice: 'left', name: '塔心石', msg: '你把手收了回来 · 石头还在那儿跳' };
  }

  // 击败碑魔后塔顶露出窄梯（塔规门槛已移除：四个锁匠全倒即可进）
  function revealCore() {
    if (!s) return false;
    const f = D.floors[s.floor];
    if (!f || !f.hiddenGate) return false;
    if (!s.flags.bossKilled_U) return false;
    // 窄梯落点由数据给（gate: [x,y]）：旧地图写死 (9,2)，四塔重排后那一格已经是墙。
    const g = f.gate || [9, 2];
    if (tile(g[0], g[1]) === 'u') return true;
    setTile(g[0], g[1], 'u');
    save();
    return true;
  }

  // 幽灵按层给对白：第 1、5、7、11 层各一段
  function ghostStory() {
    // 按「塔内第几层」给，不按绝对索引：主塔从 13 层扩到 20 层后，绝对索引全变了。
    // 1 / 6 / 11 / 16 层各一段：烛在塔基、第二道锁前、第三道锁前、名墙前各出现一次。
    // 按「在塔里的相对高度」给，不按绝对层号：主塔 13 层时烛在第 1/5/7/11 层，
    // 扩到 20 层后这四个位置全变了。用百分比分四段，两边都对得上。
    const t = D.towerOf(s.floor);
    const p = (D.floorNo(s.floor) - 1) / Math.max(1, t.floors.length - 1);
    if (p < 0.1) return 'candle1';
    if (p < 0.45) return 'candle3';
    if (p < 0.7) return 'candle4';
    return 'candle5';
  }

  function vow() {
    return (s && s.flags && D.vows[s.flags.vow]) ? s.flags.vow : 'none';
  }

  // 每层一次「格挡」：这一战的承伤降到 55%（铁壁之誓放弃它）
  // 格挡不再是开局白送：要先学到「半部盾谱」（地图拾取 / 商店购买 / 老兵讨教）才会
  // 双挡之环把每层次数抬到 2；次数用「计数」而不是布尔记，老档只有布尔就按 1 次算
  // 惜挡之环：一整层没动格挡，上楼时补多少金（唯一数值出口，改价只改这里）
  const SPARE_GOLD = 9;
  const blockLimit = () => (hasRing('twice') ? 2 : 1);
  // 按层读「这一层已经挡过几次」：count 字段优先，老档只有布尔时按 1 次算。
  // 拆成按楼层参数，是因为换层后 s.floor 已经指向新层，结算上一层必须显式指定。
  function blockUsedAt(f) {
    if (!s) return 0;
    const n = s.flags['block_n' + f];
    if (typeof n === 'number') return n;
    return s.flags['block_f' + f] ? 1 : 0;
  }
  function blockUsed() {
    return s ? blockUsedAt(s.floor) : 0;
  }
  // 还剩几次：没学盾谱时恒为 0，界面与战斗入口都靠它
  function blockLeft() {
    if (!s || s.over || s.won) return 0;
    if (!s.flags.hasBlock) return 0;
    return Math.max(0, blockLimit() - blockUsed());
  }
  function canBlock() {
    return blockLeft() > 0;
  }

  // 架盾的入口条件：这一层还有格挡次数、还没架开过、本层余下至少 2 只怪。
  // 「只剩最后一只」时架盾必然不如单场格挡（0.85 > 0.55 且只剩一场），
  // 与其在面板上摆一个永远更差的按钮，不如不出现——这是取舍，不是摆设。
  function canGuard() {
    if (!canBlock() || blockSpreadActive()) return false;
    return floorMonsterCount() >= 2;
  }

  // 授予格挡（三路获取的统一出口）：已学过时安静返回，不重复发
  function grantBlock() {
    if (!s) return false;
    if (s.flags.hasBlock) return false;
    s.flags.hasBlock = true;
    save();
    return true;
  }

  // 战前面板用：上一次打这只怪的打法与承伤（没有就是 null）
  function lastTactic(ch) {
    if (!s || !ch) return null;
    const v = s.flags['tac_' + ch];
    return v && v.p ? v : null;
  }

  function fight(dx, dy, opt) {
    if (!s || s.over || s.won) return { type: 'idle' };
    // 血见底就是死人，不许再出手（2026-12-11 用户报「0 血还能战斗」）。
    // 正常局里这条走不到（致命的一战在下面 `allowed` 就被拦成「会要你的命」），它是兜底：
    // 老档 / 手改 / 以后新加的回血路径把 hp 留在 0 时，这里给出拒绝而不是再打一场。
    if (s.hp <= 0) return { type: 'refuse', msg: '生命见底，这一局已经结束' };
    const nx = s.x + dx;
    const ny = s.y + dy;
    const ch = tile(nx, ny);
    const m = D.monAt(ch, s.floor);
    if (!m || m.ghost) return { type: 'idle' };
    const p = predict(ch);
    // 生死判定与打法降级都走 fightPlan（与 main 的演出同一个源）：它给出的才是这一场真扣的数。
    // 白打能活、所选打法更省，两者等价于 `s.hp > plan.damage`——原写法分开判两次，容易与演出分叉。
    const plan = fightPlan(ch, opt);
    if (!plan) return { type: 'refuse', msg: p.reason || '无法战胜' };
    const mode = plan.block;
    const blocked = !!mode;
    const tangled = plan.tangle;
    if (!(s.hp > plan.damage)) return { type: 'refuse', msg: p.reason || '无法战胜' };

    if (m.boss && !s.flags['boss_seen_' + ch]) {
      s.flags['boss_seen_' + ch] = true;
      save();
      return { type: 'story', story: m.story || 'boss', dx, dy, prediction: p };
    }

    // 缠斗与格挡互斥，已在 fightPlan 里定案（挡下整场就不存在「多磨一轮」）。
    // 缠斗按「缠之后」的口径判生死——多挨那一轮可能就是要命的那一轮，
    // 面板不会把它摆出来（tangleInfo 已经滤过），这里再兜一层：
    // 缠不起就退成白打，绝不因为按钮按错把人打死。
    if (blocked) {
      s.flags['block_n' + s.floor] = blockUsed() + 1;
      s.flags['block_f' + s.floor] = true;   // 老字段留着：旧工具与旧档都还认它
      if (mode === 'all') s.flags['guard_f' + s.floor] = true;   // 架盾：本层余下每场都算
    }
    const dmg = plan.damage;
    s.hp -= dmg;
    s.damageTaken = (s.damageTaken || 0) + dmg;   // 跨局漏斗/结算统计用；老档缺省按 0
    // 誓约/锁环乘区可能让真实承伤超出预判（如铁壁 ×1.18）：扣到 0 以下就是死，
    // 钳住并置 over，主循环据此弹死亡结算——绝不允许负血继续走塔
    if (s.hp <= 0) {
      s.hp = 0;
      s.over = true;
      // 死了就是这一局的终点：不清格、不前进、不给金币/经验/掉落/回血，也不再升级。
      // 2026-12-12 用户第二次报「0 滴血却还完成战斗」——旧写法只置 over 就往下走，
      // 于是同一帧里怪被打掉、人走到它的格子、金币经验照发，灯芯/灰烬环再把血从 0 抬回来：
      // 屏幕上就是「血见底，仗却打赢了」。这里必须当场 return 一份「阵亡」结果。
      const deadPick = !blocked ? (tangled ? 't' : 'n')
        : (mode === 'all' ? 'g' : (opt && opt.auto ? 'f' : 'b'));
      s.flags['tac_' + ch] = { p: deadPick, d: dmg };
      save();
      emit('dead', { name: m.name, damage: dmg });
      return {
        type: 'fight', dead: true, damage: dmg, raw: p.damage, blocked, tangled, rounds: p.rounds,
        pick: deadPick,
        guard: mode === 'all', guardOn: blockSpreadActive(),
        gold: 0, exp: 0, heal: 0, levelUps: 0, riposte: 0,
        monster: m, boss: !!m.boss, chapter: 0,
        after: null, finalBoss: false, echo: null, tallyKey: false, tomeKey: false,
      };
    }
    setTile(nx, ny, '.');
    moveTo(nx, ny);
    // 幸运金币可叠：一层 ×2、两层 ×3（加法，不是连乘 ×4——连乘会让后段的金币彻底失控）
    const goldMul = (vow() === 'greed' ? D.vows.greed.goldMul : 1) * (1 + relicCount('coin')) * (hasRing('ledger2') ? 1.15 : 1)
      * (hasArtifact('corn') ? 1.5 : 1);
    // 金币掉落按塔缩放（2026-12-11）：与物价/药水同一 mul，跨塔的钱不通用（进塔清零）。
    // rust ×1 / ash ×3 / bell ×8 / main ×14。
    const towerGoldMul = (D.towerOf(s.floor) || {}).mul || 1;
    // 塔内纵深加成（+0/+1/+2）已经算进 m.gold（见 data.monAt 末尾），这儿不许再加一遍——
    // 加一遍就成了图鉴 2 金、实掉 4 金，两处说法打架。
    const goldGain = Math.round(Math.round(m.gold * towerGoldMul) * goldMul);
    s.gold += goldGain;
    // 后半部盾谱的「格挡反击」：挡下的那场，被卸掉的伤的三成化为经验
    let riposte = 0;
    if (blocked && blockRiposte()) {
      riposte = Math.max(1, Math.round((p.damage - dmg) * 0.3));
      s.exp += riposte;
    }
    // 缠斗的收益：拖长这一场、把对方的招数看全——这一战经验翻倍。
    // 苦行之誓：这一战的经验整体 +40%（与缠斗乘算，不走两套账）
    // 击杀计数与战意照常（人确实倒了），掉金/遗物/锁环也不受影响
    // 倍率读 data 单源（D.vows.ascetic.expMul）——原来引擎与 sim 各写一个 1.4，改一处测不出来
    const expMul = vow() === 'ascetic' ? (D.vows.ascetic.expMul || 1) : 1;
    // 矮塔系数：三座矮塔每层怪少、经验密度低，按 ×1.5 结算（见 data.js towers 注释）
    const towerMul = (D.towerOf(s.floor) || {}).expMul || 1;
    const expGain = Math.round((tangled ? m.exp * TANGLE_EXP : m.exp) * expMul * towerMul);
    s.exp += expGain;
    s.flags.killCount = (s.flags.killCount || 0) + 1;    s.flags['kill_' + ch] = true;
    // 净芯之环：锁芯层（第 13 层，s.floor 12）每倒一只都记着，结算按 2 余烬/只 换（上限 4）
    if (hasRing('clean') && D.towerOf(s.floor).main && s.floor === D.towerOf(s.floor).floors[D.towerOf(s.floor).floors.length - 1]) s.flags.clean_kills = (s.flags.clean_kills || 0) + 1;
    // 刻痕之环：每 8 只怪额外一把黄钥匙（按累计击杀数走 8 的倍数）
    let tallyKey = false;
    if (hasRing('tally') && s.flags.killCount % 8 === 0) { s.keys.y++; tallyKey = true; }
    let echo = null;
    let tomeKey = false;
    let heal = 0;
    // 击杀回血的来源（与上楼那条同一种账）：灯芯 / 灰烬之环 / 无名之誓常常同时给，
    // 界面此前一律念「余烬灯芯亮了一下」——没装灯芯的局也这么说（假话）。
    const healSrc = [];
    if (m.boss) {
      s.flags['bossKilled_' + ch] = true;
      if (ch === 'Z') s.flags.bossKilled = true;
      if (m.chapter) {
        s.flags['chap_' + m.chapter] = true;
        echo = settleChapter(m.chapter);
        // 名录之环：每倒一位锁匠，额外一黄一红
        if (hasRing('tome')) { s.keys.y++; tomeKey = true; }
      }
      if (m.finalBoss) {
        s.flags.finalBossKilled = true;
        // 决战结束这一刻的血量：结算页用它当「剩余生命」，与难度基准同一口径
        // （玩家之后把余钱换成药水，不该让结算页看起来像「轻松通关」）
        s.flags.finalHp = Math.round(s.hp);
        s.flags.finalMaxHp = Math.round(s.maxHp);
      }
      // 无名之誓：每倒一位锁匠，塔把你的名字刻得更深——加多少全读 D.vows.nameless.onLock
      // （2026-12-11 之后是 攻/防 +1、生命 +3、回 25%；旧注释写的 +2/+200 是 12-03 前的尺度）
      if (m.chapter && vow() === 'nameless') {
        const ol = D.vows.nameless.onLock;
        s.atk += ol.atk; s.def += ol.def;
        // 2026-12-11 取消上限：原来的「上限 +200」直接变成「生命 +200」
        s.hp += ol.maxHp;
        const h = Math.round(s.maxHp * ol.healPct);
        s.hp += h; heal += h;
        if (h > 0) healSrc.push({ ks: ['nameless'], v: h });
      }
    }

    if (!m.boss) {
      // 2026-12-14 用户：血没有上限了，「回复 2% 生命」既算不出来也没有对象（2% 的什么？）。
      // 改成**定值**：灯芯每层 4 点、灰烬之环 2 点——与 desc 一字不差，玩家能自己心算。
      const emberN = relicCount('ember');
      if (emberN) {
        const h = 4 * emberN;
        s.hp += h; heal += h;
        // n＝几层灯芯（每层 +4）：界面写「余烬灯芯×2」，玩家自己能对上卡面
        healSrc.push({ ks: ['ember'], v: h, n: emberN });
      }
      if (hasRing('cinder')) {
        const h = 2;
        s.hp += h; heal += h;
        healSrc.push({ ks: ['cinder'], v: h });
      }
    }
    {
      const twEnd = D.towerOf(s.floor);
      if (twEnd.main && s.floor === twEnd.floors[twEnd.floors.length - 1] && !floorHasMonster()) s.flags.coreClear = true;
    }
    const ups = levelUp();
    save();
    emit('kill', { name: m.name, boss: !!m.boss });
    // 打法归属（漏斗 dec 的唯一口径）：这一场算哪一种「打法」。
    // 以引擎真发生的事为准（mode / tangled），不以面板意图为准——意图可能被拒（血不够、盾用完），
    // 记账要记真的那次。opt.auto＝这一记挡是系统替他举的（玩家没选任何打法），单记 'f'，别混进格挡率。
    // 次序＝结算优先级：架盾 > 单场格挡 > 自动挡 > 缠斗 > 直接打。
    const pick = !blocked ? (tangled ? 't' : 'n')
      : (mode === 'all' ? 'g' : (opt && opt.auto ? 'f' : 'b'));
    // 战前面板的记忆：这一只上一次用了哪种打法、掉了多少血（本局内跨层保留）。
    // 只记「实际发生的」，不记意图——面板上写错了比不写更糟。
    s.flags['tac_' + ch] = { p: pick, d: dmg };

    return {
      type: 'fight', damage: dmg, raw: p.damage, blocked, tangled, rounds: p.rounds,
      pick,
      guard: mode === 'all', guardOn: blockSpreadActive(),
      gold: goldGain, exp: expGain, heal, healSrc, levelUps: ups, riposte,
      monster: m, boss: !!m.boss, chapter: m.chapter || 0,
      after: m.after || null, finalBoss: !!m.finalBoss, echo,
      tallyKey, tomeKey,
    };
  }

  // 商店行情：每层摊主挑一件「可重复货」让价（七折）。
  // 选哪件由「本局种子 + 楼层」派生（mulberry32），不消耗 nextRand——不挤占路遇/锁环/祭坛的抽取序列。
  // 结果落进 flags['deal_<层>']：反复进出商店、重来本层都不会重摇（否则能刷到攻防打折）。
  // 一次性货（盾谱/镜子/灯芯/碎片）永不让价：那是「能不能补学格挡」「拿不拿得到碎片」的硬门槛。
  const DEAL_FACTOR = 0.7;
  // 摊主开口才报价：行情在这一层的商店被打开后才落定（flags.shop_f<层>）。
  // 好处有二：①「没进过店」的地方（结算/提示/纯引擎调用）拿到的永远是原价，不会凭空冒出折扣；
  // ② 老单测里的买卖断言不受影响——它们不打开商店，价格口径与从前一字不差。
  function openShopAt(floor, mode) {
    if (!s) return false;
    const f = floor === undefined ? s.floor : floor;
    shopMode = (mode === 'art' || mode === 'mobile') ? mode : 'stall';
    s.flags['shop_f' + f] = true;
    return true;
  }
  function shopModeNow() { return shopMode; }
  function dealOf(floor) {
    if (!s || !s.flags) return null;
    const f = floor === undefined ? s.floor : floor;
    if (!s.flags['shop_f' + f]) return null;
    const key = 'deal_' + f;
    if (s.flags[key] !== undefined) return s.flags[key] || null;
    const pool = shopStock(f, shopMode).filter((x) => !x.once && !x.block && !x.heartShard);
    if (!pool.length) { s.flags[key] = ''; return null; }
    const seed = ((s.flags.mapSeed || 1) ^ Math.imul(f + 1, 0x85EBCA6B)) | 0;
    const id = pool[(mulberry32(seed)() * pool.length) | 0].id;
    s.flags[key] = id;
    return id;
  }

  // 价格：可重复商品每次购买后涨价 item.step（越买越贵）；once 商品固定价
  // opts.noDeal：算「不让价的话多少钱」，只给界面画划掉的原价用，不影响结算
  function priceOf(item, opts) {
    if (!s) return item.price;
    const skipDeal = !!(opts && opts.noDeal);
    const step = (hasRing('chain') && (item.id === 'atk' || item.id === 'def')) ? 0 : (item.step || 0);
    let price = item.price + (s.flags['buy_' + item.id] || 0) * step;
    // 区域物价（2026-12-11 难度重做）：同一件货，塔与塔之间按 mul 跳涨。
    // rust ×1 / ash ×3 / bell ×8 / main ×14 —— 与金币掉落、药水回复同一个乘区，
    // 玩家在每座塔里的「钱 → 数值」兑换率恒定，但跨塔的钱不能带走花（进塔清零）。
    // 这就是「第二座塔难度陡升」的经济面：灰塔的宝石还是 +1，可训练价已经是锈塔的 3 倍。
    // 按**塔内层号**分档的旧写法（×1.0/1.22/1.48/1.75） retired：那是单塔世界的平缓坡，
    // 四塔各带曲线后，塔间跳变比塔内缓涨更能教「重新算账」。
    const mul = (D.towerOf(s.floor) || {}).mul || 1;
    // 一次性货（遗物/盾谱/碎片）不随区域涨价：它们是「买下即永久」的固定价，
    // 涨价只会让后期玩家误以为是另一件货（engine-test 的「窥探之镜扣 100 金」就是这么挂的）。
    if (mul !== 1 && !item.once) price = Math.round(price * mul);
    // 行情：摊主随手挑的一件可重复货（按「本局种子 + 楼层」定，重进/重来都不重摇；
    // 不是「最便宜的那件」——2026-11-30 05:xx 焦点C 改正这句老注释，代码从来是种子抽一件），
    // 与遗物/锁环/誓约的折扣叠乘
    if (!skipDeal && !item.once && dealOf() === item.id) price = Math.max(1, Math.round(price * DEAL_FACTOR));
    // 账本可叠：一层 −25%、两层 −50%、三层封顶 −75%（加法；最低仍收 1 金）
    // 步长与下限读 `D.relics.thrift`（2026-12-12）：卡面要写「已 2/3 层」，两处必须是同一对数。
    const thriftN = relicCount('thrift');
    if (thriftN) {
      const tr = D.relics.thrift;
      price = Math.max(1, Math.round(price * Math.max(tr.priceFloor, 1 - tr.priceStep * thriftN)));
    }
    if (hasRing('thrift2')) price = Math.max(1, Math.round(price * 0.75));
    // 秤砣之环（bargain）：钥匙价目再 −25%（只影响钥匙，药水与训练照旧）
    if (item.key && hasRing('bargain')) price = Math.max(1, Math.round(price * 0.5));
    // 苦行之誓：秤上的训练（攻 / 防）更便宜。数在 D.vows.ascetic.trainMul，sim 读同一处。
    // 来由（2026-12-02）：经验在 Lv.19 封顶，全清路线本来就满级 ⇒ 只加经验的苦行实测比不立誓还低。
    if (vow() === 'ascetic' && (item.id === 'atk' || item.id === 'def')) {
      price = Math.max(1, Math.round(price * (D.vows.ascetic.trainMul || 1)));
    }
    return price;
  }

  // 连着买 n 次的合计价（只有「越买越贵」的货有意义）。
  // 为什么收在引擎里（2026-12-02）：卡血指引要说「防御再加 6 点 ≈ 多少金」，
  // 而一次报价由 step / 区域物价 / 让价 / 遗物 / 誓约五条规则叠出来——在界面里照抄一遍
  // 就是第二份实现，护甲涨价那天两处必然分家。这里只把 `buy_` 计数临时前推，再原样撤回。
  function trainCost(itemId, count) {
    const item = D.shop.find((x) => x.id === itemId);
    const n = Math.max(0, Math.floor(Number(count) || 0));
    if (!item || !s || !n) return 0;
    const key = 'buy_' + item.id;
    const had = s.flags[key];
    let sum = 0;
    try {
      for (let k = 0; k < n; k++) {
        s.flags[key] = (had || 0) + k;
        sum += priceOf(item);
      }
    } finally {
      // 算价不许改档：中途抛错也要把计数放回去（本项目的老坑：算账把状态算歪了）
      if (had == null) delete s.flags[key]; else s.flags[key] = had;
    }
    return sum;
  }

  // 药水回复量：干粮之环 +30%，并按所在塔的 mul 缩放（rust ×1 / ash ×3 / bell ×8 / main ×14）。
  // 同一瓶红药水在锈塔回 3、在主塔回 42——数值跟着塔的曲线走，地图砖不用重排。
  // 地图药水与商店药水共用，避免两套口径。
  function potionHeal(base) {
    const v = Number(base) || 0;
    const mul = (D.towerOf(s.floor) || {}).mul || 1;
    return Math.round(v * mul * (hasRing('ration') ? 1.3 : 1));
  }

  // 决战余裕：打完最终 Boss 那一刻还剩多少血（S/A/B/C）。
  // 与难度基准同口径——用 finalHp（不含随后买药/升级的回血），老档没有就回落到当前值。
  function battleMargin() {
    if (!s) return null;
    const hp = s.flags.finalHp != null ? s.flags.finalHp : s.hp;
    const mx = s.flags.finalMaxHp != null ? s.flags.finalMaxHp : s.maxHp;
    if (!(mx > 0)) return null;
    const pct = hp / mx;
    const grade = pct >= 0.7 ? 'S' : pct >= 0.5 ? 'A' : pct >= 0.3 ? 'B' : 'C';
    const label = { S: '毫发无伤', A: '从容', B: '险胜', C: '一线' }[grade];
    return { grade, pct: Math.round(pct * 100), label };
  }

  // ---------- 行商秤（2026-12-21）：买了「行商秤」神器之后，商店跟着人走 ----------
  // 用户要的「能移动购买商店」：每进一层，在楼梯旁最近的、不会把路堵死的空地上放一块 `>`；
  // 离开这一层时把上一层的 `>` 收回（只收自己放的那一块，位置记在 flags.portableShop）。
  // 选址三条：①只放在从玩家脚下沿着 '.' 走得到的格子；②不做割点（把那格挖掉后可达空地把
  // 原有的一整片切断就跳过——否则自动寻路会绕不过去）；③同距先挑死胡同（度小的），不占走廊。
  const PORTABLE_CH = '>';
  function portablePickCell(map, px, py) {
    useMap(map);
    const H = MH, W = MW;
    const idx = (x, y) => y * W + x;
    const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    if (!inb(px, py)) return null;
    // 「可以走过去站一下」的格子：不是墙/碑/NPC/暗墙/怪，门只在有钥匙时算通。
    // 注意不能只沿 '.' 走：玩家常站在楼梯（n/u）或刚踩上的店砖（</>）上——
    // 站在 < 上买行商秤时四邻可能全是怪和楼梯，只沿 '.' 会一格都走不出去（本轮实测踩过）。
    const pass = (x, y) => {
      if (!inb(x, y)) return false;
      const ch = map[y][x];
      if (ch === '#' || ch === '!' || ch === '&' || ch === 'x') return false;
      if (D.monsters[ch]) return false;
      // 选址不跨门：门后那一片此刻还进不去，把秤放过去等于没放。
      if (ch === 'y' || ch === 'r') return false;
      return true;
    };
    const dist = new Array(H * W).fill(-1);
    const q = [[px, py]];
    dist[idx(px, py)] = 0;
    for (let i = 0; i < q.length; i++) {
      const x = q[i][0], y = q[i][1];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (!pass(nx, ny)) continue;
        if (dist[idx(nx, ny)] >= 0) continue;
        dist[idx(nx, ny)] = dist[idx(x, y)] + 1;
        q.push([nx, ny]);
      }
    }
    const total = q.length;
    if (total <= 1) return null;
    const deg = (x, y) => {
      let n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (inb(x + dx, y + dy) && map[y + dy][x + dx] === '.') n++;
      }
      return n;
    };
    const cands = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (map[y][x] !== '.' || dist[idx(x, y)] < 0) continue;
      if (x === px && y === py) continue;
      cands.push({ x, y, d: dist[idx(x, y)], deg: deg(x, y) });
    }
    cands.sort((a, b) => (a.d - b.d) || (a.deg - b.deg) || (a.y - b.y) || (a.x - b.x));
    // 割点检查：把这格挖掉后，从玩家位置还能走到 total-1 个可走格（只少它自己）才收。
    // 少了更多＝它是这道走廊的割点，放上去自动寻路会绕不过去，跳过。
    for (const c of cands) {
      const seen = new Uint8Array(H * W);
      seen[idx(px, py)] = 1;
      const st = [[px, py]];
      let cnt = 1;
      for (let i = 0; i < st.length; i++) {
        const x = st[i][0], y = st[i][1];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (!pass(nx, ny)) continue;
          if (nx === c.x && ny === c.y) continue;
          if (seen[idx(nx, ny)]) continue;
          seen[idx(nx, ny)] = 1; cnt++; st.push([nx, ny]);
        }
      }
      if (cnt >= total - 1) return { x: c.x, y: c.y };
    }
    // 兜底：这一层从入口走得到的 '.' 全是割点（黄门阵那种单格走廊）——仍取最近的一格放，
    // 宁可占地也不让「每进一层都落脚」变成一句有例外的承诺（玩家踩上去开摊、关掉再走即可）。
    if (cands.length) return { x: cands[0].x, y: cands[0].y };
    return null;
  }
  function removePortableShop() {
    if (!s || !s.flags) return;
    const old = s.flags.portableShop;
    if (!old) return;
    const om = s.maps && s.maps[old.f];
    if (om && om[old.y] && om[old.y][old.x] === PORTABLE_CH) om[old.y][old.x] = '.';
    s.flags.portableShop = null;
  }
  function deployPortableShop(force) {
    if (!s || !hasArtifact('moveshop')) return null;
    const old = s.flags.portableShop;
    const cur = s.maps && s.maps[s.floor];
    if (!cur) return null;
    // 已经在这一层落过脚且砖还在：同一层不重复搬（加一次买药不会让秤在屋里乱跳）
    if (!force && old && old.f === s.floor && cur[old.y] && cur[old.y][old.x] === PORTABLE_CH) return old;
    removePortableShop();
    const cell = portablePickCell(cur, s.x, s.y);
    if (!cell) return null;
    cur[cell.y][cell.x] = PORTABLE_CH;
    s.flags.portableShop = { f: s.floor, x: cell.x, y: cell.y };
    return s.flags.portableShop;
  }

  // 这一层的货摊摆什么。
  // 2026-12-11：「每台秤一张货单」搬进 data（`D.stallGoods`，键是「塔 id:塔内层号」）——
  // 用户报「第 2、3 层的商店类似」，根因是这条函数只会「白名单 + minFloor 一刀切」，
  // 矮塔四样货在塔内第 2 层就全上齐，锈塔四台秤摆的完全是同一批。现在按摊查表。
  // 表里的 id 仍要过两道网：minFloor（塔内层号）与矮塔白名单——
  // 表写错（比如在矮塔写 heartshard）时宁可少一件，也不能让死货上架。
  // 兜底层（表里没有这台秤）沿用旧规则：以后加摊忘写表，摊子还在、货按老样子给。
  const TOWER_SHOP_IDS = ['potion', 'atk', 'def', 'codex', 'blockbook', 'tactic', 'ember', 'bigpotion', 'holywater'];
  // 当前打开的是哪一种店（2026-12-21）：'stall' 普通秤 / 'art' 器阁（`<`）/ 'mobile' 行商秤（`>`）。
  // 由 openShopAt 落定；面板与买货都走同一个 shopStock，模式不另存一份。
  let shopMode = 'stall';
  function shopStock(floor, mode) {
    const f = floor === undefined ? (s ? s.floor : 0) : floor;
    const md = mode || (floor === undefined ? shopMode : 'stall');
    const t = D.towerOf(f);
    const allow = (x) => (!x.minFloor || D.floorNo(f) >= x.minFloor)
      && (!t || t.main || TOWER_SHOP_IDS.indexOf(x.id) >= 0);
    if (md === 'art') {
      // 器阁只摆神器（六件一次性）；不随塔 whitelist/minFloor 过滤（它只开在主塔）。
      return (D.artifactGoods || []).map((id) => D.shop.find((x) => x.id === id)).filter(Boolean);
    }
    if (md === 'mobile') {
      // 行商秤：只卖随身的基础货；到了哪座塔就按哪座塔的物价（potion/atk/def 无 minFloor，红钥匙只有主塔收）。
      return (D.mobileGoods || []).map((id) => D.shop.find((x) => x.id === id))
        .filter((x) => x && !x.artifact && allow(x));
    }
    // 普通秤不收神器（artifact: true）——它们只走器阁那张单；其余仍按 stallGoods + minFloor + 矮塔白名单。
    const allowGear = (x) => !x.artifact && allow(x);
    const ids = D.stallGoods && D.stallGoods[D.stallKeyOf(f)];
    if (ids) {
      return ids
        .map((id) => D.shop.find((x) => x.id === id))
        .filter((x) => x && allowGear(x));
    }
    // 兜底（表里没有这台秤）：正常玩法到不了——check.js 给每块 M 砖都钉了货单，
    // 只有 pace 探针那种「在没摊的层直接调 openShop」会走到这里。
    // 沿本塔最近一台上过架的货单，没有再退回基础三样；旧写法回全量 D.shop（11 样全摊开），
    // 2026-12-21 实测把 pace-audit 的「商店 ≤7 项」预算顶爆（5 件货＋广告＋离开正好 7）。
    const near = D.stallsInTower ? D.stallsInTower(f).slice(-1)[0] : undefined;
    const nid = near != null && D.stallGoods ? D.stallGoods[D.stallKeyOf(near)] : null;
    const list = nid || ['potion', 'atk', 'def'];
    return list.map((id) => D.shop.find((x) => x.id === id)).filter((x) => x && allowGear(x));
  }

  // 这台秤的招牌句（面板「让价」那一行没有让价时显示它）——
  // 招牌也归 data 一份：摊的性格写在一处，别让面板自己编。
  function stallSign(floor) {
    const f = floor === undefined ? (s ? s.floor : 0) : floor;
    if (floor === undefined) {
      if (shopMode === 'art') return D.artifactSign || '';
      if (shopMode === 'mobile') return D.mobileSign || '';
    }
    return (D.stallSign && D.stallSign[D.stallKeyOf(f)]) || '';
  }

  // 本层还剩几只怪（商店的「还差多少金、还能刷几只」提示用；幽灵 NPC 不算）
  function floorMonsterCount(floor) {
    if (!s) return 0;
    const f = floor === undefined ? s.floor : floor;
    const map = useMap(s.maps[f]);
    if (!map) return 0;
    let n = 0;
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        const m = D.monsters[map[y][x]];
        if (m && !m.ghost) n++;
      }
    }
    return n;
  }

  // 本层还剩几只怪、其中「最硬的一只」白打要掉多少血（战斗面板那一行读数）。
  // 只给账、不给建议——「先打哪只、要不要绕过去」仍由玩家自己判断；
  // 数值走 fightDamage 的白打视角（誓约/锁环乘区在内、不含格挡），
  // 与战斗面板上的「承伤 −N」是同一个数，不会各算各的。
  // skip：战斗中传当前目标那一格——它马上就要倒，算进「还剩几只 / 最贵」只会让读数
  // 变成「我在打的这只就是最贵的」，白占一行。
  // 打不穿（攻击力不够破防）的那只单独报：它比「掉血多」更该先知道——
  // 破不了防时谈掉多少血都是空话。
  // total：本层余下这些怪**白打承伤之和**（打不穿的按 0 计——0.85 也救不了破不了防的场）。
  // 它只服务一件事：让「架盾摊平 vs 单场格挡集中」变成一道能算的题。
  // 架盾省 `(1-0.85)×(这一场+余下合计)`，单场挡省 `(1-格挡比例)×这一场`，
  // 两个数一比就知道该点哪张卡——不给这个和，玩家与自动战备都只能按「剩几只」猜。
  function floorThreat(floor, skip) {
    if (!s) return null;
    const f = floor === undefined ? s.floor : floor;
    const map = useMap(s.maps[f]);
    if (!map) return null;
    let count = 0;
    let total = 0;      // 白打承伤之和（只累加破得了防的）
    let worst = null;   // 白打承伤最高的那只
    let wall = null;    // 第一只打不穿的
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        if (skip && skip.x === x && skip.y === y) continue;
        const ch = map[y][x];
        const m = D.monsters[ch];
        if (!m || m.ghost) continue;
        count++;
        const p = predictBase(ch);
        if (!p || p.damage === null) {
          if (!wall) wall = { ch, name: m.name };
          continue;
        }
        const fd = fightDamage(ch, false);
        const dmg = fd && fd.damage !== null ? fd.damage : p.damage;
        total += dmg;
        if (!worst || dmg > worst.damage) worst = { ch, name: m.name, damage: dmg };
      }
    }
    // spread：本层盾已经架开时，这里的数是「架盾后」而不是「白打」——
    // 面板文案必须跟着变，否则读数是打过折的、标签还写白打（同一个数字两套说法）
    return { count, total, worst, wall, spread: blockSpreadAt(f) };
  }

  // 本层还剩几件「能捡的东西」（罗盘之环用）：道具与金币都算，
  // 门 / 怪 / 楼梯 / 商店 / 祭坛这些「踩上去是交互」的不算——罗盘回答的是「还有没有漏拿的收益」。
  function floorPickupCount(floor) {
    if (!s) return 0;
    const f = floor === undefined ? s.floor : floor;
    const map = useMap(s.maps[f]);
    if (!map) return 0;
    let n = 0;
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        const ch = map[y][x];
        if (ch === '$') { n++; continue; }
        const it = D.items[ch];
        if (it && it.type !== 'story') n++;
      }
    }
    return n;
  }

  function buy(id) {
    if (!s) return { type: 'refuse', msg: '没有进行游戏' };
    let healed = 0;
    const item = D.shop.find((x) => x.id === id);
    if (!item) return { type: 'refuse', msg: '商品不存在' };
    if (item.codex && s.flags.codex) return { type: 'refuse', msg: '已经拥有窥探之镜' };
    // 遗物可叠（2026-12-11）：能叠的货买第二次是「再加一层」，只有不可叠的（镜/盘）才拒
    if (item.relic && hasRelic(item.relic) && !D.relics[item.relic].stack) return { type: 'refuse', msg: '这件东西已经在你身上了' };
    if (item.block && s.flags.hasBlock) return { type: 'refuse', msg: '你已经学过格挡了' };
    if (item.heartShard && s.flags.heartShard) return { type: 'refuse', msg: '塔心碎片一枚就够——它认主' };
    // 神器（2026-12-21）：一次性、不叠（器阁柜台只卖一次）。
    if (item.artifact && hasArtifact(item.art)) return { type: 'refuse', msg: '这件神器已经在你身上了' };
    // 2026-12-11 取消生命上限：药水随时能买，买了就叠上去（不再「满血不卖」）
    const price = priceOf(item);
    if (s.gold < price) return { type: 'refuse', msg: '金币不够' };
    s.gold -= price;
    s.flags['buy_' + item.id] = (s.flags['buy_' + item.id] || 0) + 1;
    if (item.key) s.keys[item.key]++;
    if (item.keys) { s.keys.y += item.keys.y || 0; s.keys.r += item.keys.r || 0; }
    if (item.hp) {
      const heal = potionHeal(item.hp);
      // 药水只回血（无上限后满额给，不截断）
      healed = heal;
      s.hp += healed;
    }
    // 神器「不竭之泉」：固定 +120 生命，不吃药水的塔 mul 缩放（desc 写的就是这个数）
    if (item.life) { s.hp += item.life; healed = item.life; }
    if (item.atk) s.atk += item.atk;
    if (item.def) s.def += item.def;
    if (item.relic) addRelic(item.relic);
    if (item.codex) s.flags.codex = true;
    if (item.block) grantBlock();
    if (item.heartShard) s.flags.heartShard = true;
    if (item.artifact) {
      s.flags['art_' + item.art] = 1;
      // 行商秤：买下当场就在这一层落脚；之后每进一层由 beginFloor 搬一次。
      if (item.art === 'moveshop') deployPortableShop(true);
    }
    s.flags.shopCount = (s.flags.shopCount || 0) + 1;
    save();
    const msg = item.codex
      ? '获得遗物「无名之镜」：怪物情报已解锁，图鉴记下这一件'
      : item.artifact
        ? `获得神器「${item.name}」· ${item.desc}`
        : item.relic
        // 叠加的货要把「现在是第几层」说出来，否则第二次买到的回执和第一次一字不差
        ? (relicCount(item.relic) > 1
            ? `「${item.name}」再叠一层（共 ${relicCount(item.relic)} 层）· ${D.relics[item.relic].desc}`
            : `获得遗物「${item.name}」· ${D.relics[item.relic].desc}`)
        : item.block
          ? '掌柜把盾谱后半卷摊开：「学不会就再来。」——你学会了**格挡**'
          : item.heartShard
            ? '掌柜用绒布包起那枚碎片：「塔的心跳，带一点出去也无妨。」——通关时它会化为余烬'
            : `购买了${item.name}`;
    return { type: 'buy', item, price, healed, msg };
  }

  // ---------- 祭坛：前八位勇者的行李，三选一 ----------
  // 2026-12-11 用户「遗物可以叠加」：**拿过的也能再上架**——一局里堆了五处 X 才有活干，
  // 否则六件都拿过之后祭坛只会说一句「行李里已经空了」（那正是「选了就换不了」的那半句）。
  // 只有不可叠的（镜/盘那类功能件）拿了就不再出现；六件行李全都 stack。
  // 2026-12-12 00:0x：**叠满的不再上架**——账本第 4 层、盾第 6 层起，效果被下限吃光，
  // 摆上来就是让人白挑一件（而这作的身份是「每一步都算得出来」）。封顶从 `D.relicLayerMax` 现推。
  function relicFull(id) {
    const max = D.relicLayerMax(id) || 0;
    return max > 0 && relicCount(id) >= max;
  }

  function altarChoices(count) {
    if (!s) return [];
    const pool = D.altarPool.filter((id) => !(hasRelic(id) && !D.relics[id].stack) && !relicFull(id));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = (nextRand() * (i + 1)) | 0;
      const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    return pool.slice(0, Math.max(1, count || 3));
  }

  function pickRelic(id) {
    if (!s) return { type: 'refuse', msg: '没有进行游戏' };
    if (!D.relics[id]) return { type: 'refuse', msg: '没有这件东西' };
    // 一次祭坛只结算一次（2026-12-12）：这一层的 X 拿走就变 '.'，同一层不该再给第二件。
    // 判据用引擎自己的「这层祭坛已结算」标记（本函数与空祭坛都会写），不靠 UI 的 260ms 收起动画，
    // 也不靠 CSS 的 pointer-events —— 小游戏是 canvas 热区、CSS 不生效，连点会白拿一件。
    if (s.flags['altar_f' + s.floor]) return { type: 'refuse', msg: '这一堆已经拿过了' };
    const r = D.relics[id];
    if (hasRelic(id) && !r.stack) return { type: 'refuse', msg: '已经拿了' };
    // 叠满就拒绝：祭坛不会把它摆上来，但广告重抽/手写调用不该能绕过封顶白拿一件
    if (relicFull(id)) return { type: 'refuse', msg: `「${r.name}」已经叠满（${D.relicLayerMax(id)} 层）` };
    const layer = relicCount(id) + 1;
    addRelic(id);
    if (id === 'steel') { s.atk += 1; s.def += 1; }
    if (id === 'scout') s.flags.codex = true;
    s.flags.altar = true;
    s.flags['altar_f' + s.floor] = true;
    if (tile(s.x, s.y) === 'X') setTile(s.x, s.y, '.');
    save();
    // 叠上去之后要说清楚「现在是第几层」——否则拿到第二层的人只会看到同一句 desc
    const msg = layer > 1
      ? `「${r.name}」再叠一层（共 ${layer} 层）· ${r.desc}`
      : `取走「${r.name}」· ${r.desc}`;
    return { type: 'relic', relic: id, name: r.name, layer, msg };
  }

  function nextLevelExp() {
    if (!s) return null;
    if (s.level > D.levelExp.length) return null;
    return D.levelExp[s.level - 1];
  }

  // ---------- 寻路 ----------
  function passableForPath(x, y) {
    const ch = tile(x, y);
    if (ch === '#' || ch === '!') return false;
    if (D.monsters[ch]) return false;
    // 商店会弹全屏遮罩并打断自动寻路：只许玩家主动点它，路过一律绕开
    if (isShopTile(ch)) return false;
    // 剧情 NPC（`&`）是硬障碍（2026-12-08 用户报障「路中间有 NPC 不重算」）：
    // 他站的那格必须当墙，寻路才会在他跟前停步/绕行，而不是把他的格子排进最短路里。
    // NPC 撞上去说话由 tryMove 的 `&` 分支处理，寻路只负责「别穿过他」。
    if (ch === '&') return false;
    if (ch === 'y' || ch === 'r') return s.keys[ch] > 0;
    if (ch === 'u' || ch === 'n') return false;
    return true;
  }

  function pathTo(tx, ty) {
    if (!s || s.over || s.won) return null;
    if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return null;
    if (tx === s.x && ty === s.y) return [];
    const targetCh = tile(tx, ty);
    if (targetCh === '#' || targetCh === '!' || D.monsters[targetCh]) return null;
    if (targetCh === '&') return null;   // NPC 格不可作为寻路目标（撞他说话走 clickMove 的 NPC 分支）
    if ((targetCh === 'y' || targetCh === 'r') && s.keys[targetCh] <= 0) return null;

    const prev = new Map();
    prev.set(s.x + ',' + s.y, null);
    const q = [[s.x, s.y]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const key = nx + ',' + ny;
        if (prev.has(key)) continue;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
        const isTarget = nx === tx && ny === ty;
        if (!isTarget && !passableForPath(nx, ny)) continue;
        if (isTarget && tile(nx, ny) === '#') continue;
        prev.set(key, [x, y]);
        q.push([nx, ny]);
        if (isTarget) {
          const path = [];
          let cur = [nx, ny];
          while (!(cur[0] === s.x && cur[1] === s.y)) {
            const p = prev.get(cur.join(','));
            if (!p) return null;
            path.push([cur[0] - p[0], cur[1] - p[1]]);
            cur = p;
          }
          return path.reverse();
        }
      }
    }
    return null;
  }

  // 「从脚下还能走到哪」——卡关指引指路前必须过的那一关（2026-12-12）。
  // 病：锈塔第 3 层入口只剩 6 格可走，摊子在第 3 层的另一头、中间隔着挡路的那只怪，
  // 台词却写着「第 3 层旧秤上还有护甲」——玩家入口都过不去，照着走只会再撞一次同一只怪。
  // 判据不是「路上没有怪」（那样每座塔的秤几乎都算够不着：秤总在怪的后面），而是
  // **这条路上挡着的怪，现在都打得过**——正好把「卡住你的那只」当墙：它打不过，
  // 于是它后面的秤一律算够不着，这才是不说谎的那条线。
  // 换层只许**往下**：楼上是「还没过去」的那一边，把玩家往上指正是这次要治的病。
  // 返回 Map<地图下标, Set<'x,y'>>——只覆盖现在这一步真能走到的层。
  function walkReach() {
    const out = new Map();
    if (!s || s.over || s.won) return out;
    const winCache = {};           // 同一层同一只怪在一份可达图里只用预测一次
    const canWin = (ch, fi) => {
      const k = fi + ':' + ch;
      if (!(k in winCache)) {
        const p = predict(ch, fi);
        winCache[k] = !!(p && p.win);
      }
      return winCache[k];
    };
    const seen = new Set();
    const q = [[s.floor, s.x, s.y]];
    const put = (fi, x, y) => {
      const k = fi + ':' + x + ',' + y;
      if (seen.has(k)) return;
      seen.add(k);
      q.push([fi, x, y]);
    };
    seen.add(s.floor + ':' + s.x + ',' + s.y);
    while (q.length) {
      const [fi, x, y] = q.shift();
      const map = s.maps[fi];
      if (!map) continue;
      if (!out.has(fi)) out.set(fi, new Set());
      out.get(fi).add(x + ',' + y);
      const ch = map[y] && map[y][x];
      // 下楼口：踩 `n` 到下一层，落点是下一层的 `u`（与 changeFloor 的 mark 同一套）。
      // 矮塔第 1 层的 `n` 是塔门（不是楼梯），跨塔更不许——只认同一座塔的下一层。
      if (ch === 'n' && fi > 0 && s.maps[fi - 1]
        && D.towerOf(fi).id === D.towerOf(fi - 1).id) {
        const lower = s.maps[fi - 1];
        for (let yy = 0; yy < lower.length; yy++) {
          for (let xx = 0; xx < lower[yy].length; xx++) {
            if (lower[yy][xx] === 'u') put(fi - 1, xx, yy);
          }
        }
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || ny >= map.length || nx >= map[ny].length) continue;
        if (!walkableStep(map, nx, ny, canWin, fi)) continue;
        put(fi, nx, ny);
      }
    }
    return out;
  }
  // walkReach 的通行判据：与 passableForPath 同一套，外加两样——
  // ① `M` 与楼梯（摊子本身就是目标，台阶是换层唯一的路）；② 打得过的怪算通路。
  function walkableStep(map, x, y, canWin, fi) {
    const ch = map[y] && map[y][x];
    if (!ch || ch === '#' || ch === '!' || ch === '&') return false;
    if (D.monsters[ch]) return canWin(ch, fi);
    if (ch === 'y' || ch === 'r') return !!(s.keys && s.keys[ch] > 0);
    return true;
  }

  // 把怪物当成可通行，用来判断"路被哪只怪挡住"
  function pathThrough(tx, ty) {
    if (!s || s.over || s.won) return null;
    if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return null;
    if (tx === s.x && ty === s.y) return [];
    if (tile(tx, ty) === '#') return null;
    const prev = new Map();
    prev.set(s.x + ',' + s.y, null);
    const q = [[s.x, s.y]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const key = nx + ',' + ny;
        if (prev.has(key)) continue;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
        const ch = tile(nx, ny);
        if (ch === '#') continue;
        if (isShopTile(ch)) continue; // 同上：不把商店塞进自动寻路的途经格
        if (ch === '!') continue; // 石碑不可通行，寻路绕开
        if (ch === 'y' || ch === 'r') { if (s.keys[ch] <= 0) continue; }
        if ((ch === 'u' || ch === 'n') && !(nx === tx && ny === ty)) continue;
        prev.set(key, [x, y]);
        q.push([nx, ny]);
        if (nx === tx && ny === ty) {
          const path = [];
          let cur = [nx, ny];
          while (!(cur[0] === s.x && cur[1] === s.y)) {
            const p = prev.get(cur.join(','));
            if (!p) return null;
            path.push([cur[0] - p[0], cur[1] - p[1]]);
            cur = p;
          }
          return path.reverse();
        }
      }
    }
    return null;
  }

  // 连续寻路（2026-12-11）：普通怪当「可通行」——路过就开打，打完接着走。
  // 与 pathThrough 的差别是**三样东西不许穿**：
  //   ① Boss：会弹亮相卡/章末回响，链到这里必须停（谁在前面挡着，玩家自己点）；
  //   ② 剧情 NPC（`&`）：撞上去要读对白，读完才算让路，链不能替他决定；
  //   ③ 商店（`M`）/碑文（`!`）/墙：与 pathTo 同口径。
  // 目标格允许是普通怪（"点它就打它"），其余目标规则与 pathTo 一致。
  function pathChain(tx, ty) {
    if (!s || s.over || s.won) return null;
    if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return null;
    if (tx === s.x && ty === s.y) return [];
    const targetCh = tile(tx, ty);
    if (targetCh === '#' || targetCh === '!' || targetCh === '&') return null;
    if ((targetCh === 'y' || targetCh === 'r') && s.keys[targetCh] <= 0) return null;
    const canStep = (x, y, isTarget) => {
      const ch = tile(x, y);
      if (ch === '#' || ch === '!' || isShopTile(ch) || ch === '&') return false;
      if (ch === 'y' || ch === 'r') return s.keys[ch] > 0;
      if (ch === 'u' || ch === 'n') return !!isTarget;
      const m = D.monsters[ch];
      if (m && !m.ghost && m.boss) return false;   // Boss 不进链：它自带对白与章末结算
      return true;
    };
    const prev = new Map();
    prev.set(s.x + ',' + s.y, null);
    const q = [[s.x, s.y]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const key = nx + ',' + ny;
        if (prev.has(key)) continue;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
        const isTarget = nx === tx && ny === ty;
        if (!canStep(nx, ny, isTarget)) continue;
        prev.set(key, [x, y]);
        q.push([nx, ny]);
        if (isTarget) {
          const path = [];
          let cur = [nx, ny];
          while (!(cur[0] === s.x && cur[1] === s.y)) {
            const p = prev.get(cur.join(','));
            if (!p) return null;
            path.push([cur[0] - p[0], cur[1] - p[1]]);
            cur = p;
          }
          return path.reverse();
        }
      }
    }
    return null;
  }

  function pathToNear(tx, ty) {
    if (!s || s.over || s.won) return null;
    const visited = new Map();
    visited.set(s.x + ',' + s.y, { prev: null, depth: 0 });
    const q = [[s.x, s.y]];
    let best = { x: s.x, y: s.y, d: Math.abs(s.x - tx) + Math.abs(s.y - ty), depth: 0 };
    while (q.length) {
      const [x, y] = q.shift();
      const info = visited.get(x + ',' + y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        const key = nx + ',' + ny;
        if (visited.has(key)) continue;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
        if (!passableForPath(nx, ny)) continue;
        visited.set(key, { prev: [x, y], depth: info.depth + 1 });
        q.push([nx, ny]);
        const d = Math.abs(nx - tx) + Math.abs(ny - ty);
        if (d < best.d || (d === best.d && info.depth + 1 < best.depth)) {
          best = { x: nx, y: ny, d, depth: info.depth + 1 };
        }
      }
    }
    if (best.x === s.x && best.y === s.y) return null;
    const path = [];
    let cur = [best.x, best.y];
    while (!(cur[0] === s.x && cur[1] === s.y)) {
      const rec = visited.get(cur.join(','));
      if (!rec || !rec.prev) return null;
      path.push([cur[0] - rec.prev[0], cur[1] - rec.prev[1]]);
      cur = rec.prev;
    }
    return { path: path.reverse(), x: best.x, y: best.y };
  }

  // 到目标格的多条路线，按「玩家脚下第一步的方向」分组（拖动选路用）。
  //
  // 2026-12-12 重写（用户报「明明有多条路，圆盘只给一个方向」）。旧版有两个毛病：
  //  ① 距离场从**玩家**出发、沿 dist+1 贪心下降——那只保证「离开起点」，不保证「靠近目标」。
  //     带环的层上会走歪：层 1 从 (9,1) 到 (7,1)（最近的路是往左两步），默认路线却一路画到 (10,9)。
  //  ② 只收「长度恰好等于最短路」的分支——隔着一堵墙的两条同长通道、以及绕开怪的长路，
  //     全被丢掉，圆盘只剩一个扇面。而「绕怪是正解」正是这游戏的核心玩法。
  // 新版：从**目标**反向 BFS 得到「到目标的真实步数」，每一步都沿 dt 递减（一定朝目标）；
  //     方向键＝玩家脚下第一步的方向（与玩家看到的画面一致，不再指「远处分岔口」的走向）；
  //     允许最多 ROUTE_EXTRA 步的绕行，但拒绝回头路（再次踩回起点）。
  //     路线不穿怪、不穿店主/NPC —— 与 passableForPath 同一口径。
  // 返回 { junction:[x,y]|null, defaultDir, defaultCells, ext,
  //        up/down/left/right: { path, cells, fork:[x,y], extra } | null }
  //        cells 是从玩家脚下到目标的完整格子序列；fork 是与默认路线分开的那一格（用于教学切片）。
  const ROUTE_EXTRA = 3;
  function pathsTo(tx, ty) {
    if (!s || s.over || s.won) return null;
    if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) return null;
    if (tx === s.x && ty === s.y) return { junction: null, defaultDir: null, defaultCells: [[s.x, s.y]], ext: ROUTE_EXTRA, up: null, down: null, left: null, right: null };
    const targetCh = tile(tx, ty);
    if (targetCh === '#' || targetCh === '!' || D.monsters[targetCh]) return null;
    if (targetCh === '&') return null;   // NPC 格不可作为选路目标（与 pathTo 同口径）
    if ((targetCh === 'y' || targetCh === 'r') && s.keys[targetCh] <= 0) return null;

    const ORDER = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const K = (x, y) => x + ',' + y;
    const DIRS = [[1, 0, 'right'], [-1, 0, 'left'], [0, 1, 'down'], [0, -1, 'up']];

    // 反向 BFS：dt[格] = 从该格走到目标的最少步数（口径与 passableForPath 一致：
    // 楼梯只当端点、门要钥匙、怪/店主/NPC 是墙）
    const dt = new Map();
    dt.set(K(tx, ty), 0);
    const q = [[tx, ty]];
    while (q.length) {
      const [x, y] = q.shift();
      const d = dt.get(K(x, y));
      for (const [dx, dy] of ORDER) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
        if (dt.has(K(nx, ny))) continue;
        const isStart = nx === s.x && ny === s.y;   // 起点当然能站（门/楼梯不会出现在这里）
        if (!isStart && !passableForPath(nx, ny)) continue;
        dt.set(K(nx, ny), d + 1);
        q.push([nx, ny]);
      }
    }
    const dmin = dt.get(K(s.x, s.y));
    if (dmin === undefined) return null;

    // 从首步格出发，沿 dt 递减走到目标（每一步都离目标更近）
    function walkDown(fx, fy) {
      const cells = [[s.x, s.y], [fx, fy]];
      let px = fx, py = fy;
      for (let guard = MW * MH; guard-- > 0;) {
        if (px === tx && py === ty) return cells;
        const cur = dt.get(K(px, py));
        let nxt = null;
        for (const [dx, dy] of ORDER) {
          if (dt.get(K(px + dx, py + dy)) === cur - 1) { nxt = [px + dx, py + dy]; break; }
        }
        if (!nxt) return null;
        px = nxt[0]; py = nxt[1];
        cells.push([px, py]);
      }
      return null;
    }

    const cands = [];
    for (const [dx, dy, name] of DIRS) {
      const fx = s.x + dx;
      const fy = s.y + dy;
      if (fx < 0 || fy < 0 || fx >= MW || fy >= MH) continue;
      const isTarget = fx === tx && fy === ty;
      if (!isTarget && !passableForPath(fx, fy)) continue;
      const d1 = isTarget ? 0 : dt.get(K(fx, fy));
      if (d1 === undefined) continue;
      const len = 1 + d1;
      if (len > dmin + ROUTE_EXTRA) continue;
      const cells = walkDown(fx, fy);
      if (!cells) continue;
      // 回头路：先离开起点又踩回来（多绕一圈的假选项，拖动时会画出一个圈）
      let back = false;
      for (let i = 1; i < cells.length; i++) {
        if (cells[i][0] === s.x && cells[i][1] === s.y) { back = true; break; }
      }
      if (back) continue;
      cands.push({ name, dx, dy, cells, len });
    }
    if (!cands.length) return null;

    // 默认＝最短的那条；同长按 右/左/下/上 的老顺序（与 pathTo 的方向偏好一致）
    cands.sort((a, b) => a.len - b.len);
    const def = cands[0];
    const defIdx = { [K(s.x, s.y)]: 0 };
    for (let i = 1; i < def.cells.length; i++) defIdx[K(def.cells[i][0], def.cells[i][1])] = i;

    const out = {
      junction: null, defaultDir: def.name, defaultCells: def.cells.slice(), ext: ROUTE_EXTRA,
      up: null, down: null, left: null, right: null,
    };
    const pathOf = (cells) => {
      const path = [];
      for (let i = 1; i < cells.length; i++) path.push([cells[i][0] - cells[i - 1][0], cells[i][1] - cells[i - 1][1]]);
      return path;
    };
    // fork = 与默认路线的最后一个共同格（教学切片用：两条路的差别从这里才开始）
    for (const c of cands) {
      let i = 1;
      while (i < c.cells.length && i < def.cells.length
        && c.cells[i][0] === def.cells[i][0] && c.cells[i][1] === def.cells[i][1]) i++;
      const fi = Math.max(0, i - 1);
      out[c.name] = { path: pathOf(c.cells), cells: c.cells, fork: c.cells[fi], extra: c.len - dmin };
    }
    if (cands.length >= 2) {
      const other = cands[1];
      let i = 1;
      while (i < def.cells.length && i < other.cells.length
        && def.cells[i][0] === other.cells[i][0] && def.cells[i][1] === other.cells[i][1]) i++;
      out.junction = [def.cells[Math.max(0, i - 1)][0], def.cells[Math.max(0, i - 1)][1]];
    }
    return out;
  }

  // 单帧最多记 250ms：切后台回来 / 长卡顿时 rAF 的时间差会是一大段（几分钟甚至几小时），
  // 那段不是「在玩」。正常一帧 16ms，连打 15 帧才够得着这个上限，落不到正常手感上。
  const ACTIVE_CAP = 250;
  function accrueActive(ms) {
    if (!s) return 0;
    if (!isFiniteNum(s.activeMs) || s.activeMs < 0) s.activeMs = 0;
    const d = isFiniteNum(ms) ? Math.min(Math.max(0, ms), ACTIVE_CAP) : 0;
    s.activeMs += d;
    return s.activeMs;
  }

  function summary() {
    if (!s) return null;
    // 用时＝玩家真在的时间（activeMs 累计），不是墙钟差：
    // 墙钟把「切后台接个电话」那十分钟也记进这一局——而榜单同层按用时升序排，等于挂机就掉名次；
    // 系统时间被往回调整时墙钟还会算出负数（老实现钳到 0，于是显示「0 秒通关」）。
    // 老档没有 activeMs（或为 0：开局第一帧就结束）→ 退回墙钟差，读数与从前一字不差。
    let time;
    if (isFiniteNum(s.activeMs) && s.activeMs > 0) {
      time = Math.max(0, Math.round(s.activeMs / 1000));
    } else {
      time = Math.max(0, Math.round(((s.finishedAt || Date.now()) - s.startedAt) / 1000));
    }
    // 榜单/结算里的「第几层」＝总进度号（四塔 46 层：锈塔 1–5 / 灰塔 6–13 / 钟塔 14–26 / 无名塔 27–46），
    // 一律走 progressNo()（当前排布下恰等于 floor+1，但换层数/换塔序时只有它跟着走）。
    return { ending: s.ending, floor: D.progressNo(s.floor), level: s.level, steps: s.steps, time };
  }

  window.Engine = {
    setHooks, newGame, load, reset, hasSave, savedDaily, brokenSave, brokenSaveOnDisk, mapReset, oldWorldSave: oldWorldSaveFlag, oldWorldOnDisk, save, storageError: () => storageErr, setStorageFailHook: (fn) => { storageFailCb = fn || null; }, state, hpRef, tile, predict, predictOpt, shuffleFloor1, shufflePickups, nextRand,
    tabId, claim, noteStorageWrite, foreignOwnerFresh, saveConflict: () => saveConflict, setConflictHook: (fn) => { conflictCb = fn || null; }, saveKey: SAVE_KEY,
    predictAt(dx, dy) {
      if (!s) return null;
      const ch = tile(s.x + dx, s.y + dy);
      return D.monsters[ch] ? predict(ch) : null;
    },
    tryMove, fight, stairGo, lastTactic, canBlock, canGuard, blockLimit, blockLeft, blockUsedAt, grantBlock, blockSpreadAt, blockSpreadActive, blockSpreadScale, BLOCK_SPREAD, BLOCK_BASE, BLOCK_BASE2, buy, priceOf, trainCost, shopStock, stallSign, dealOf, openShopAt, shopModeNow, deployPortableShop, PORTABLE_CH, floorMonsterCount, floorPickupCount, floorThreat, battleMargin, potionHeal, finish, altarChoices, pickRelic, pathTo, pathChain, pathThrough, pathToNear, pathsTo, walkReach,
    nextLevelExp, margin, atkCutHere, predictReal, keyName, summary, accrueActive, ACTIVE_CAP, hasRelic, relicCount, ownedRelics, hasArtifact, ownedArtifacts, beginFloor, restoreFloor, npcStepAside, revealCore, heartState, heartTake, heartLeave, vow, pickEvent, eventPool, eventTier, eventCost, eventShortfall, resolveEvent, applyEffect, jumpTo, visitedMax, gateForth, sealPlan,
    borrowStat, clearBorrow,
    enterTower, canEnterTower, towerClear, towerExit, throughTowerDoor, marks, markBonus, towerById, nextFloorOf, prevFloorOf, devJump,
    rings, hasRing, ringBlockScale, zealScale, zealNext, zealNeed, zealCut, zealFullCut, ZEAL_NEED, ZEAL_MUL, finalLedger, cleanEmber, fightDamage, fightPlan, tangleInfo, bossLine, settleChapter, ringChoices, pendingRing, pickRing,
    // 存档清洗（2026-12-01）：旧世界存档（22 层 × 11×11）要能救回来、真坏档要拒收——
    // 这两条只有跑过才知道，所以把这个纯函数开给闸门用（它不改 s，只吃一个对象）。
    sanitizeSave,
  };
})();
