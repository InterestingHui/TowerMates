// TowerMates · 激励视频广告位（IAA 通道）
//
// 设计口径（改之前先读完，这四条是这套东西的地基）：
//   ① 广告只买「第二次机会」，不买「更强的自己」——复活、重抽、赊一笔小额金币、余烬翻倍。
//      2026-12-12 用户要求补「打不过时看广告加属性 or 加钱」⇒ 新增 aid（借一把力）：
//      它仍然是「第二次机会」的一种——只在**卡关条**（真的打不过那一刻）长出来，
//      借来的力**只在这一层有效**（出层由 engine.clearBorrow 还回去），且只借 1 点。
//      不碰全局成长曲线，玩家借之前照样要自己算「够不够」。
//      商店赊金另有「每层一次 + 每局两次 + 每日封顶」三重闸。
//   ② 永不打扰：没有插屏、没有 Banner、没有倒计时、没有红点，绝不在战斗/对白/走路时弹。
//      按钮只长在玩家**自己打开的**面板里（死亡页、结算页、商店、祭坛），旁边永远有正常出口。
//   ③ 诚实：没接 SDK 时按钮根本不出现——线上摆一个「看视频」却点不出视频，比没有广告更伤。
//      本地只有 127.0.0.1 / file: 能用 ?ads=1 看桩（门在 js/devgate.js），线上参数无效。
//   ④ 不罚不看：关掉、没看完、没有广告库存都只回到原流程，不扣次数、不扣资源、不弹第二遍。
//
// 接真广告只改本文件的 configure()（填 4 个广告位 ID），页面侧一行都不用动：
//   H5/小程序 web-view：宿主在加载页面前注入 window.TM_AD_UNITS = { revive:'adunit-xx', ... }
//   微信小游戏：本文件直接认 wx.createRewardedVideoAd，注入同名字段即可
// 四种卡点的挂载点在 main.js：adOfferRevive / adOfferDouble / adOfferSupply / adOfferReroll。
(function () {
  const w = typeof window !== 'undefined' ? window : null;

  // ---------- 一、卡点表：位置、换什么、上限 ----------
  // daily = 每天最多几次（跨局重置）；note = 按钮旁那行小字，必须让玩家一眼看清代价与次数。
  const SLOTS = {
    revive: { label: '从这一层重来', daily: 3, note: '本局仅一次' },
    ember: { label: '这一局余烬翻倍', daily: 2, note: '每局仅一次' },
    supply: { label: '秤上赊一笔金币', daily: 3, note: '每层一次 · 每局两次' },
    reroll: { label: '把行李再翻一遍', daily: 3, note: '每座祭坛一次' },
    // 打不过时的那一格：卡关条下方长出两个按钮（借 1 点攻/防、赊一笔金），两种共用一个额度。
    // 每层一次由 flags['adAid_f'+floor] 把（与 supply 同一个做法），每局两次在 main 里判。
    aid: { label: '借一把力', daily: 3, note: '每层一次 · 借来的力只在这一层' },
    // 2026-12-15 用户：把「看广告」放到**血量见底**那一刻——血 < 10 允许看一次，< 5 再看一次，
    // 一天不超过 2 次。触发点是血量（不是死亡），所以它是「还没倒就拉一把」，不是复活。
    firstaid: { label: '看段视频 · 撑住', daily: 2, note: '血见底时 · 每日两次' },
  };
  // 每日总量闸：单类上限之外再加一道总闸，防止「每个卡点都刷一遍」把一天变成打工。
  // 8 次的量级参考：IAA 单用户日均激励视频 2–5 次，留一点余裕给真卡关的那天。
  const DAILY_TOTAL = 8;

  // ---------- 二、每日配额（独立存储，不进存档） ----------
  // 为什么不写进存档：存档会被「从这一层重来」的快照整体回滚（engine.restoreFloor 用
  // snap.flags 覆盖 flags），次数记在那儿等于复活一次就把复活次数清零 → 无限复活。
  // 独立 key 的好处还有：重开一局不该清掉今天的额度，换设备也不该把额度带过去。
  const QKEY = 'towermates_ads_v1';
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  let q = null;
  function quota() {
    const t = today();
    if (!q) {
      try { q = JSON.parse((w && w.localStorage.getItem(QKEY)) || 'null'); } catch (e) { q = null; }
    }
    if (!q || typeof q !== 'object' || q.day !== t) q = { day: t, used: {} };
    if (!q.used || typeof q.used !== 'object') q.used = {};
    return q;
  }
  const usedOf = (slot) => Math.max(0, quota().used[slot] | 0);
  function totalUsed() {
    const u = quota().used;
    return Object.keys(u).reduce((a, k) => a + Math.max(0, u[k] | 0), 0);
  }
  function spend(slot) {
    if (!SLOTS[slot]) return false;
    const qu = quota();
    qu.used[slot] = (qu.used[slot] | 0) + 1;
    try { w.localStorage.setItem(QKEY, JSON.stringify(qu)); } catch (e) { /* 内存里的 q 仍然有效 */ }
    return true;
  }

  // ---------- 三、演示播放器（?adsdemo=1 专用） ----------
  // 为什么需要它：200ms 的桩点下去屏幕上什么都不发生，验收不了「按钮位置 / 播放态 /
  // 看完回调 → 发奖」这条链路。这里放一个明确写着「演示」的假播放器，2 秒倒计时后发奖，
  // 中途关掉则按「没看完」走（与真实广告的回调口径一致）。
  // 接真 SDK 之后，整个 mock 分支连同这段一起删掉即可。
  // 演示播放器是否正在播：小游戏里假播放器是 DOM 节点（CSS 不生效，画不出来），
  // 由 main-entry 用这条读数自己在 canvas 上画一行「演示播放中」。真 SDK 下恒 false。
  let mockPlaying = false;
  function mockPlay(slot, cb) {
    if (!w || !w.document) { cb(true, 'ok'); return; }
    const doc = w.document;
    const stale = doc.getElementById('adFake');
    if (stale) stale.remove();
    const box = doc.createElement('div');
    box.id = 'adFake';
    box.className = 'ad-fake';
    box.innerHTML = `<div class="ad-fake-card">
      <div class="ad-fake-kicker">演 示 广 告</div>
      <div class="ad-fake-name">${SLOTS[slot] ? SLOTS[slot].label : slot}</div>
      <p class="ad-fake-note">真实广告接入后，这里是一段激励视频。<br>演示只验证「点按钮 → 播放 → 看完发奖」。</p>
      <div class="ad-fake-count">2</div>
      <button class="ad-fake-close" type="button">关闭（不发奖）</button>
    </div>`;
    doc.body.appendChild(box);
    let left = 2;
    let done = false;
    let timer = null;
    mockPlaying = true;
    const finish = (ok) => {
      if (done) return;
      done = true;
      mockPlaying = false;
      if (timer) clearInterval(timer);
      box.remove();
      cb(ok, ok ? 'ok' : 'closed');
    };
    box.querySelector('.ad-fake-close').addEventListener('click', () => finish(false));
    const num = box.querySelector('.ad-fake-count');
    timer = setInterval(() => {
      left -= 1;
      if (left <= 0) { finish(true); return; }
      num.textContent = String(left);
    }, 1000);
  }

  // ---------- 四、provider：none / wx ----------
  let provider = 'none';
  let units = {};
  let mock = false;
  let demoMode = false; // ?adsdemo=1：假播放器 + 演示条（线上也生效，供验收）
  const insts = {};    // 每个卡点一个 wx 实例（官方要求复用，别每次 show 新建）
  const pending = {};  // 当前在等回调的那个 done()

  const wxApi = () => (w && w.wx) || null;
  const canWx = () => {
    const x = wxApi();
    return !!(x && typeof x.createRewardedVideoAd === 'function');
  };

  function bindOnce(slot, inst) {
    if (inst.__tmBound) return;
    inst.__tmBound = true;
    // 微信口径：res.isEnded === true 才算看完；部分基础库回调不带 res —— 那种按看完算，
    // 否则老版本用户永远领不到奖，会读成「这游戏骗我看广告」。
    inst.onClose((res) => {
      const cb = pending[slot]; pending[slot] = null;
      const ok = !res || res.isEnded !== false;
      if (cb) cb(ok, ok ? 'ok' : 'closed');
    });
    inst.onError(() => {
      const cb = pending[slot]; pending[slot] = null;
      if (cb) cb(false, 'unfilled');
    });
  }

  function preload(slot) {
    const x = wxApi();
    if (!x || !units[slot] || insts[slot]) return;
    try {
      const inst = x.createRewardedVideoAd({ adUnitId: units[slot] });
      insts[slot] = inst;
      bindOnce(slot, inst);
      if (inst.load) inst.load().catch(() => {});
    } catch (e) { /* 广告位 ID 不合法等：就当这一格没有 */ }
  }

  // 唯一需要动的地方：把 4 个广告位 ID 交给它。返回最终 provider，便于自检打印。
  function configure(opts) {
    const o = opts || {};
    if (o.units && typeof o.units === 'object') {
      Object.keys(o.units).forEach((k) => {
        if (SLOTS[k] && o.units[k]) units[k] = String(o.units[k]);
      });
    }
    const want = o.provider || (canWx() ? 'wx' : 'none');
    const anyUnit = Object.keys(units).some((k) => !!units[k]);
    provider = (want === 'wx' && canWx() && anyUnit) ? 'wx' : 'none';
    if (provider === 'wx') Object.keys(units).forEach(preload);
    return provider;
  }

  // ---------- 演示开关（设置页那一行，2026-12-13）----------
  // 为什么要它：没接 SDK 时五个卡点的按钮**一个都不出现**，而 APK 没有地址栏、小游戏也没有
  // ⇒ 「?adsdemo=1」这条验收路在交付出去的那两个包里都走不通，验收只能看到「什么都没有」。
  // 这一行就是那条路的替代：**只在没有真广告时出现**，接上 adUnitId 之后自己消失
  // （真广告在跑的时候不该再留一个「看假视频领奖」的后门）。
  // 与 ?adsdemo=1 同一套实现（mock + demoMode），只是入口从 URL 挪到设置页。
  // 2026-12-15 用户：「广告现在是模拟广告就行」⇒ 没接真广告位时**默认就是模拟/演示模式**（不用再去设置里点开）。
  // 三态：'1'＝明确开 / '0'＝明确关 / 没存过＝默认（没真广告就开）。接上真广告位后 provider !== 'none'，整段让路。
  const DKEY = 'towermates_ads_demo_v1';
  function demoStored() {
    try {
      const v = w && w.localStorage.getItem(DKEY);
      return v === '1' ? true : v === '0' ? false : null;
    } catch (e) { return null; }
  }
  function demoFlag() { return demoStored() === true; }
  function applyDemo(on) {
    demoMode = !!on;
    mock = !!on;
  }

  // ---------- 五、对外门面 ----------
  const api = {
    SLOTS,
    DAILY_TOTAL,
    available() { return mock || provider !== 'none'; },
    // 某一个卡点此刻有没有货：按钮显形的唯一判据（只接了 revive 的 ID 时，别的按钮不该冒出来）
    ready(slot) {
      if (!SLOTS[slot]) return false;
      if (mock) return true;
      return provider === 'wx' && !!units[slot];
    },
    provider() { return mock ? 'mock' : provider; },
    demo() { return demoMode; },
    // 演示播放中（小游戏用它自绘「演示播放中」，因为假播放器是 DOM，canvas 里看不见）
    mockBusy() { return mockPlaying; },
    // 真广告有没有：与 available() 分开——available() 在演示模式下也是 true，
    // 而设置页那一行要判的是「有没有真 SDK」（有真广告就不该再给演示口）
    realAvailable() { return provider !== 'none'; },
    demoOn() { return demoMode; },
    // 打开/关闭演示：真广告已经配上的话直接拒（返回 false），别让后门留在线上
    setDemo(on) {
      if (on && provider !== 'none') return false;
      applyDemo(!!on);
      try { w.localStorage.setItem(DKEY, on ? '1' : '0'); } catch (e) {}
      return demoMode;
    },
    left(slot) {
      const S = SLOTS[slot];
      if (!S || !api.available()) return 0;
      return Math.max(0, Math.min(S.daily - usedOf(slot), DAILY_TOTAL - totalUsed()));
    },
    used(slot) { return usedOf(slot); },
    spend,
    show(slot, done) {
      const cb = typeof done === 'function' ? done : function () {};
      if (!SLOTS[slot]) { cb(false, 'bad'); return; }
      if (pending[slot]) { cb(false, 'busy'); return; } // 连点：别把上一个回调丢在半空
      if (mock) {
        // 演示模式走假播放器（看得见「播放中」与倒计时）；自检用的 ?ads=1 仍是 200ms 快回调。
        if (demoMode) mockPlay(slot, cb);
        else setTimeout(() => cb(true, 'ok'), 200);
        return;
      }
      if (provider !== 'wx' || !units[slot]) { cb(false, 'unfilled'); return; }
      if (!insts[slot]) preload(slot);
      const inst = insts[slot];
      if (!inst) { cb(false, 'unfilled'); return; }
      pending[slot] = cb;
      const fail = () => {
        const c = pending[slot]; pending[slot] = null;
        if (c) c(false, 'unfilled');
      };
      try {
        Promise.resolve(inst.show()).catch(() => {
          // 常见于冷启动没预加载完：load 一次再 show，仍失败就当今天这格没货
          Promise.resolve(inst.load()).then(() => inst.show()).catch(fail);
        });
      } catch (e) { fail(); }
    },
    // 仅供开发/回归：显式打桩（同样只限本地，门在 devgate）
    debug() {
      if (w && w.DevGate && !w.DevGate.local()) return false;
      mock = true;
      return true;
    },
    // 自检用：清掉今天的计数（线上不会有人调它，调了也只是把自己的额度补满）
    resetQuota() { q = { day: today(), used: {} }; try { w.localStorage.removeItem(QKEY); } catch (e) {} },
    quota() { const x = quota(); return { day: x.day, used: Object.assign({}, x.used), total: totalUsed() }; },
    slots() { return Object.keys(SLOTS); },
  };
  if (w) w.Ads = api;

  // 宿主注入优先：页面加载前设好 window.TM_AD_UNITS 即可上线，不必改这个文件
  try {
    if (w && w.TM_AD_UNITS) api.configure({ units: w.TM_AD_UNITS });
  } catch (e) {}
  // ?ads=1 桩：只在本地预览（js/devgate.js）生效，上线域名上参数无效——
  // 否则任何人都能免费复活 / 余烬翻倍。广告自检与截图都从本地 serve 跑，能力不受影响。
  let fastStub = false;
  try {
    if (w && w.DevGate ? w.DevGate.allow('ads') : false) { mock = true; fastStub = true; }
  } catch (e) {}

  // ?adsdemo=1：验收口，**线上也生效**（用户要在真实链接上确认按钮位置与领奖链路）。
  // 与 ?ads=1 刻意分开取名：一个是本地调试桩，一个是演示模式。演示模式会挂「演示广告」
  // 假播放器与页面顶部的演示条，正常玩家拿不到这个参数，也不会有奖励被真发出去。
  try {
    if (w && /[?&]adsdemo=1(?:&|$)/.test(String(w.location.search))) {
      mock = true;
      demoMode = true;
    }
  } catch (e) {}

  // 默认走模拟广告（2026-12-15 用户）：没配真广告位（provider==='none'）、不是 ?ads=1 快速桩、
  // 也没被玩家明确关掉（存 '0'）⇒ 直接进演示模式（挂「演示广告」带子、假播放器 2 秒倒计时、领奖走真代码）。
  // 玩家在设置里点一下「广告位演示」就关（存 '0'），再点一下开。
  try {
    if (provider === 'none' && !fastStub && demoStored() !== false) applyDemo(true);
  } catch (e) {}

  if (typeof module === 'object' && module.exports) module.exports = api;
})();
