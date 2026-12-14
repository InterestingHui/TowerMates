// TowerMates · 挑战码：编解码纯函数（浏览器 / Node 共用，不依赖 DOM）
// v3 码带层数、用时、塔印与回响章数，朋友贴进自己的名录就能比「爬到多深、走得多快」。
// v5 再加一段今日一塔日签：贴进来的朋友码能判出「他走的是不是今天这座」，才进得了「今日」档。
// 结算分已取消：v2 码里的分数字段会被忽略，v1 老码照常能贴。
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Challenge = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const PREFIX9 = 'TM9.';
  const PREFIX8 = 'TM8.';
  const PREFIX7 = 'TM7.';
  const PREFIX6 = 'TM6.';
  const PREFIX5 = 'TM5.';
  const PREFIX = PREFIX9;
  const PREFIX4 = 'TM4.';
  const PREFIX3 = 'TM3.';
  const isNode = typeof window === 'undefined' && typeof Buffer !== 'undefined';
  const SEAL_CODE = { clear: 'c', ward: 'w', name: 'n', rough: 'r' };
  const CODE_SEAL = { c: 'clear', w: 'ward', n: 'name', r: 'rough', S: 'clear', A: 'ward', B: 'name', C: 'rough' };
  const MARGIN_CODE = { S: 'S', A: 'A', B: 'B', C: 'C' };

  function b64encode(str) {
    if (isNode) return Buffer.from(str, 'utf8').toString('base64');
    return btoa(unescape(encodeURIComponent(str)));
  }
  function b64decode(str) {
    if (isNode) return Buffer.from(str, 'base64').toString('utf8');
    return decodeURIComponent(escape(atob(str)));
  }
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));
  const text = (v, n) => String(v == null ? '' : v).replace(/[<>&"']/g, '').slice(0, n);
  const base = (code, prefix) => {
    let b = code.slice(prefix.length).replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    return b64decode(b).split('.');
  };

  // 日签在码里只占 8 位数字（20261114），比带横线短 2 个字符、也不用转义分隔符
  const dayCode = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v == null ? '' : v));
    return m ? m[1] + m[2] + m[3] : '';
  };
  const dayKey = (v) => {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(text(v, 8));
    if (!m) return '';
    const mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return `${m[1]}-${m[2]}-${m[3]}`;
  };

  // 紧凑点分格式，码长约 50 字符：面板放得下、输入框也不会截断
  // v4 = v3 + 末段决战余裕（S/A/B/C，空表示那局没记录）
  // v5 = v4 + 再末段今日一塔日签（YYYYMMDD，普通局留空）
  // v6 = v5 + 再末段落款（玩家自己起的名字，≤8 字，可不填）——「知道超过的是谁」的缺口：
  //      贴码那条路原先码里只有成绩，三位朋友贴进来是三行同名「挑战·朋友」。
  // v7 = v6 + **结局三态**（2026-11-29 加练 社交）：第 2 段从 t/p 两位变成 t/p/d。
  //      病根是 v6 那行的原话「结局只有 t / p 两位，没有「没走到结局」这一态——死在第 5 层的局
  //      解出来也是 'plain'」，处置是「展示侧用 endOf 按层号拦」。那条拦法对 1..21 层成立，
  //      **对塔顶层不成立**：死在塔顶（第 22 层）的码 floor=22 过了 endOf 的门，读成「铁与霜」——
  //      一个没打完的人被榜写成通关。而「死在第 22 层」恰恰是最常见的死法（衡就在塔顶）。
  //      微信那条路本来送的就是三态（见 wxbridge.normalize 的 ending），只有码这一份实现是两态：
  //      同一个事实两份实现，取正确的那一份。
  // 拔齿数不进码（2026-11-29 核过）：贴码只发生在死亡与通关两屏，而「拔了几枚齿」完全由层号
  //      推得（齿塔三层一座、必须按序通关，progressNo 1..9 每三层一座 ⇒ 齿数 = ⌊(进度号−1)/3⌋，
  //      10 层以上恒为 3）。原先那条「v7 加拔齿」的待办按此结案，省一次码长 +1。
  // 结局三字的取值：'t' 真结局 / 'p' 铁与霜（留下王冠）/ 'd' 没走到结局（死在任何一层，含塔顶）。
  // 落款只做「够不够用来区分人」的事：去空白、去点号（点号是段分隔符）、去标签字符、截 8 字。
  function nameOf(v) {
    const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim()
      .replace(/[<>&"'`]/g, '').replace(/\./g, '');
    // 2026-12-15 03:0x：按**码点**截 8 字，不按 UTF-16 单元——`slice(0, 8)` 会把 emoji 的代理对
    // 劈成半个孤立代理项。浏览器端 `btoa(unescape(encodeURIComponent(str)))` 对它抛 URIError
    // ⇒ 整条复制/贴码路中断（Node 的 Buffer 不抛、只留 U+FFFD，所以两边表现不同）。
    return Array.from(s).slice(0, 8).join('');
  }
  // 三态结局只认引擎吐出来的两种确定值：'true' / 'plain'。其余（null / undefined / 空串）
  // 一律是「这一局没走到结局」——死亡链路 `sum.ending` 就是 null。
  const END_CODE = (v) => (v === 'true' ? 't' : (v === 'plain' ? 'p' : 'd'));
  const CODE_END = (c) => (c === 't' ? 'true' : (c === 'p' ? 'plain' : ''));
  // 记录形态（名录 / 「最近一局」用的三态）：与码里那一个字一一对应，取值是 'true' / 'plain' / ''。
  // 三处都要同形（encode 写、decode 读、saveLastRun 存），所以出口只有这一处。
  const recordEnd = (v) => CODE_END(END_CODE(v));
  // v8 = v7 + **刻度戳**（2026-11-29 22:xx 加练 社交）：
  //      46 层重排（5/8/13/20）之后，码里的 floor 是总进度号 1..46；而 `adopt` 的活儿是
  //      「把老刻度的码折到当前刻度」，它认不出 v7 码是哪一边的（v7 出在 14:58，刻度换在 18:58，
  //      同一版本号横跨两种刻度）。结果每一张新码贴给朋友都会被再折算一遍——floor 30 → 46、
  //      floor 5 → 7，朋友的深度直接读错；更糟的是「贴自己的码」守卫（`View.sameRun` 逐字段比 floor）
  //      从此永远比不上，自己刷自己的榜又通了。v8 把刻度写进码：解出来带 `fs: FLOOR_SCALE`，
      //      `adopt` 一见就原样放行。v7 及更老的码仍按 22 刻度折算（那段窗口的码确实都是老刻度）。
  // v9 = v8 + **世界戳**（2026-12-04 02:xx 加练 社交那条「世界戳到期」）：
  //      `fs` 只记**几何刻度**（46 层这个数字），不记**数值世界**（怪物/宝石/攻防曲线）。
  //      2026-12-03 16:55 的 46 层怪物重做把同一批层号换了一整套数值，两边的 46 层
  //      在榜上完全不可比（一局的 63% 终局承伤换到另一边是另一个难度）。码里原本一个字段都不差
  //      ⇒ 旧世界的成绩贴进来照样跟新世界排在一起，玩家看到的是「我算过的那个数被别人的尺子量了」。
  //      所以末段加一个世界号：`WORLD` 是**当前**世界，码里带出码那一刻的世界号；
  //      与 `fs` 分开两个字段（`fs` 答「层号是哪种刻度」，`w` 答「数值是哪一版」），别复用。
  //      加世界的时机点：**数值世界一改就 +1**（怪物数值 / 宝石投放 / 攻防曲线三者任一）。
  //      未加戳的 v8 及更老：一律读成世界 1（与 `fs` 的老码折算同一口径）。
  //      **已知误标（2026-12-04 19:xx 审计）**：原注释写「都产自 2026-12-03 之前」，不成立——
  //      世界重做（dc7d2f8）落在 12-03 16:57，世界戳到 12-04 02:24 才加上，中间这 **9.5 小时**
  //      铸的 v8 码/本地成绩都是**新世界**的数，却因为没有 `w` 段被读成世界 1 ⇒ 榜上打「旧版」排最后。
  //      码里没有任何字段能反推那一刻的世界（v8 段里根本没有 fs，解出来的 46 是解码器补的），
  //      所以这段窗口只能按旧世界收；代价是「昨晚打的一局今早被标旧版」，属于不可逆的标签误报。
  const WORLD = 2;
  function encode(sum) {
    const s = sum || {};
    const raw = [
      9,
      END_CODE(s.ending),
      text(s.vow || 'none', 16).replace(/\./g, ''),
      clamp(s.floor, 0, 99),
      clamp(s.level, 0, 99),
      clamp(s.steps, 0, 999999),
      clamp(s.time, 0, 999999),
      SEAL_CODE[s.seal] || '',
      clamp(s.goals, 0, 99),
      MARGIN_CODE[s.margin] || '',
      dayCode(s.daily),
      nameOf(s.name),
      WORLD,
    ].join('.');
    return PREFIX + b64encode(raw)
      .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  }

  function decode(code) {
    const raw = String(code == null ? '' : code).trim().replace(/\s+/g, '');
    if (!raw || raw.length > 400) return null;
    try {
      // v9：v8 + 末段世界戳（数值世界的版本号；`fs` 记的是层号刻度，两者分开）
      if (raw.indexOf(PREFIX9) === 0) {
        const p = base(raw, PREFIX9);
        if (p.length !== 13 || Number(p[0]) !== 9) return null;
        return {
          version: 9, legacy: false, fs: FLOOR_SCALE, world: clamp(p[12], 1, 99),
          ending: CODE_END(p[1]),
          vow: text(p[2], 16) || 'none',
          floor: clamp(p[3], 0, 99), level: clamp(p[4], 0, 99),
          steps: clamp(p[5], 0, 999999), time: clamp(p[6], 0, 999999),
          seal: CODE_SEAL[text(p[7], 1)] || '', goals: clamp(p[8], 0, 99),
          margin: MARGIN_CODE[text(p[9], 1)] || '', daily: dayKey(p[10]),
          name: nameOf(p[11]),
        };
      }
      // v8：v7 + 刻度戳（解出来就带 fs，adopt 不再折算）
      if (raw.indexOf(PREFIX8) === 0) {
        const p = base(raw, PREFIX8);
        if (p.length !== 12 || Number(p[0]) !== 8) return null;
        return {
          version: 8, legacy: false, fs: FLOOR_SCALE, world: 1,
          ending: CODE_END(p[1]),
          vow: text(p[2], 16) || 'none',
          floor: clamp(p[3], 0, 99), level: clamp(p[4], 0, 99),
          steps: clamp(p[5], 0, 999999), time: clamp(p[6], 0, 999999),
          seal: CODE_SEAL[text(p[7], 1)] || '', goals: clamp(p[8], 0, 99),
          margin: MARGIN_CODE[text(p[9], 1)] || '', daily: dayKey(p[10]),
          name: nameOf(p[11]),
        };
      }
      // v7：v6 + 结局三态（t 真结局 / p 铁与霜 / d 没走到结局）
      if (raw.indexOf(PREFIX7) === 0) {
        const p = base(raw, PREFIX7);
        if (p.length !== 12 || Number(p[0]) !== 7) return null;
        return {
          version: 7, legacy: false,
          ending: CODE_END(p[1]),
          vow: text(p[2], 16) || 'none',
          floor: clamp(p[3], 0, 99), level: clamp(p[4], 0, 99),
          steps: clamp(p[5], 0, 999999), time: clamp(p[6], 0, 999999),
          seal: CODE_SEAL[text(p[7], 1)] || '', goals: clamp(p[8], 0, 99),
          margin: MARGIN_CODE[text(p[9], 1)] || '', daily: dayKey(p[10]),
          name: nameOf(p[11]),
        };
      }
      // v6：v5 + 第 12 段落款
      if (raw.indexOf(PREFIX6) === 0) {
        const p = base(raw, PREFIX6);
        if (p.length !== 12 || Number(p[0]) !== 6) return null;
        return {
          version: 6, legacy: false,
          ending: p[1] === 't' ? 'true' : 'plain',
          vow: text(p[2], 16) || 'none',
          floor: clamp(p[3], 0, 99), level: clamp(p[4], 0, 99),
          steps: clamp(p[5], 0, 999999), time: clamp(p[6], 0, 999999),
          seal: CODE_SEAL[text(p[7], 1)] || '', goals: clamp(p[8], 0, 99),
          margin: MARGIN_CODE[text(p[9], 1)] || '', daily: dayKey(p[10]),
          name: nameOf(p[11]),
        };
      }
      // v5：v4 + 第 11 段今日一塔日签（没有落款，收下时退回「挑战·朋友」）
      if (raw.indexOf(PREFIX5) === 0) {
        const p = base(raw, PREFIX5);
        if (p.length !== 11 || Number(p[0]) !== 5) return null;
        return {
          version: 5, legacy: false,
          ending: p[1] === 't' ? 'true' : 'plain',
          vow: text(p[2], 16) || 'none',
          floor: clamp(p[3], 0, 99), level: clamp(p[4], 0, 99),
          steps: clamp(p[5], 0, 999999), time: clamp(p[6], 0, 999999),
          seal: CODE_SEAL[text(p[7], 1)] || '', goals: clamp(p[8], 0, 99),
          margin: MARGIN_CODE[text(p[9], 1)] || '', daily: dayKey(p[10]),
          name: '',
        };
      }
      // v4：v3 + 第 10 段决战余裕（S/A/B/C）；没有日签，按普通局处理
      if (raw.indexOf(PREFIX4) === 0) {
        const p = base(raw, PREFIX4);
        if (p.length !== 10 || Number(p[0]) !== 4) return null;
        return {
          version: 4, legacy: false,
          ending: p[1] === 't' ? 'true' : 'plain',
          vow: text(p[2], 16) || 'none',
          floor: clamp(p[3], 0, 99), level: clamp(p[4], 0, 99),
          steps: clamp(p[5], 0, 999999), time: clamp(p[6], 0, 999999),
          seal: CODE_SEAL[text(p[7], 1)] || '', goals: clamp(p[8], 0, 99),
          margin: MARGIN_CODE[text(p[9], 1)] || '', daily: '',
        };
      }
      // v3：塔印 + 回响章数（旧码里的塔规数按 0 处理，不影响展示）
      if (raw.indexOf(PREFIX3) === 0) {
        const p = base(raw, PREFIX3);
        if (p.length !== 9 || Number(p[0]) !== 3) return null;
        return {
          version: 3, legacy: false,
          ending: p[1] === 't' ? 'true' : 'plain',
          vow: text(p[2], 16) || 'none',
          floor: clamp(p[3], 0, 99), level: clamp(p[4], 0, 99),
          steps: clamp(p[5], 0, 999999), time: clamp(p[6], 0, 999999),
          seal: CODE_SEAL[text(p[7], 1)] || '', goals: clamp(p[8], 0, 99),
          margin: '', daily: '',
        };
      }
      // v2 旧码：第 8 段是已废弃的结算分，直接忽略；第 9 段是 S/A/B/C，折算成塔印
      if (raw.indexOf('TM2.') === 0) {
        const p = base(raw, 'TM2.');
        if (p.length !== 9 || Number(p[0]) !== 2) return null;
        return {
          version: 2, legacy: true,
          ending: p[1] === 't' ? 'true' : 'plain',
          vow: text(p[2], 16) || 'none',
          floor: clamp(p[3], 0, 99), level: clamp(p[4], 0, 99),
          steps: clamp(p[5], 0, 999999), time: clamp(p[6], 0, 999999),
          seal: CODE_SEAL[text(p[8], 1)] || '', goals: 0, daily: '',
        };
      }
      // v1 旧码：base64("TM" + "0.floor.level.steps.time")
      let b = raw;
      while (b.length % 4) b += '=';
      const txt = b64decode(b);
      if (txt.indexOf('TM') !== 0) return null;
      const p = txt.slice(2).split('.').map(Number);
      if (p.length < 5 || p.some((n) => !isFinite(n))) return null;
      return {
        version: 1, legacy: true,
        ending: p[0] === 1 ? 'true' : 'plain',
        vow: 'none', floor: clamp(p[1], 0, 99), level: clamp(p[2], 0, 99),
        steps: clamp(p[3], 0, 999999), time: clamp(p[4], 0, 999999),
        seal: '', goals: 0, daily: '',
      };
    } catch (e) { return null; }
  }

  // ---------- 层号刻度：把解出来的码迁到当前刻度 ----------
  // 2026-11-28 11:35 三齿塔上线，`summary().floor` 从「主塔层号 1..13」换成「总进度号 1..22」
  // （齿塔 1–9 + 主塔 10–22）。v1–v5 的码全部产自 13 层时代 ⇒ 层号 +9；
  // v6 起于 11-28 05:49、刻度换于 11-28 11:35，中间约 5 小时 45 分的 v6 码仍是老刻度——
  // 码里没有时间戳，判不出来（按新刻度读；开测期没有真实玩家，行为记在 PROGRESS 待办）。
  // 为什么不改 `decode`：编解码必须对称（`decode(encode(x)).floor === x.floor` 是单测的锚），
  // 刻度是「读这份码的人当下怎么理解它」，属于读取侧，所以单独一个 `adopt`。
  // 2026-11-29：刻度 22 → 46（四塔 5/8/13/20）。旧码折算按「它当年在哪座塔的第几层」，
  // 见 view.js 的 map22to46（两处必须同表，否则贴码与榜单会读出差一层的两个数）。
  const FLOOR_SCALE = 46;
  const map22to46 = (f) => {
    const n = Math.max(0, Math.round(f || 0));
    if (n === 0) return 0;
    if (n <= 3) return n;
    if (n <= 6) return n + 2;
    if (n <= 9) return n + 7;
    return Math.min(FLOOR_SCALE, n + 17);
  };
  // 世界戳是读取侧的事（同 `fs`）：`decode` 只解出码里写了什么，`adopt` 才判「这份成绩与
  // 现在这版数值是不是同一条尺子」。`staleWorld` 为真 ⇒ 收下但不进同一档排序（榜单那边打标）。
  function adopt(d) {
    if (!d) return null;
    const world = d.world || 1;
    const staleWorld = world !== WORLD;
    if (d.fs === FLOOR_SCALE) return Object.assign({}, d, { world, staleWorld });   // 已经迁过：不再折算第二次
    let f = Math.round(d.floor || 0);
    if (d.version <= 5 && f === 13) f = 22;   // 13 层时代的塔顶
    return Object.assign({}, d, { floor: map22to46(f), fs: FLOOR_SCALE, world, staleWorld });
  }

  return { encode, decode, adopt, nameOf, PREFIX, SEAL_CODE, CODE_SEAL, FLOOR_SCALE, WORLD, END_CODE, CODE_END, recordEnd };
});
