// TowerMates · Canvas 渲染（v0.4）
// 结构：静态层（地板/墙/AO/红毯，离屏预渲染）→ 实体层 → 光照/火把/天光 → 徽章 → 特效 → 暗角
// 时间体系：simT 只在非冻结时前进，所有年龄型特效用它（hit-stop 不打断缓动）
(function () {
  const D = window.GAME_DATA;
  const C = D.PALETTE;
  let COLS = 11;
  let ROWS = 11;
  let canvas, ctx, TILE = 48, dpr = 1;

  let simT = 0;
  let freezeUntil = 0;
  let scareCb = null;   // 小生物受惊时通知表现层（播一声轻啾）

  const floats = [];
  const particles = [];
  const flashes = [];
  const rings = [];
  // 升级卡（2026-12-11）：「LEVEL UP」飘字 1.25 秒就没了，长了什么只在顶部日志里滚一行——
  // 玩家看见「升级」却不知道自己长了什么，爽感和信息全漏在动画尾端。
  // 改成一张停得住的卡：等级 + 三项增量，走 canvas 画，
  // HTML 与微信小游戏同一套代码，不必两边各写一份弹窗。
  // 时长**只在这里写一次**（12-13 08:0x 焦点C）：此前这个数在四处各说一套（3.2 / 2.3 / 3 秒），
  // 而真值是 3800ms（全亮到 82% ≈3.1 秒 + 0.68 秒淡出）。要改就改这一行，别在注释里再抄一遍秒数。
  const LEVEL_CARD_MS = 3800;
  const LEVEL_CARD_FADE_AT = 0.82;   // 从这一刻开始淡出；停留 = LEVEL_CARD_MS × 这个比例
  const levelCards = [];
  let shakeUntil = 0, shakeMag = 6, shakeDur = 200;
  let fadeUntil = 0, fadeDur = 260;
  let pulseStart = -9999;
  // 遗物拾取高光：一道从拾取点冲天的十字星芒（竖轴冲出画面顶、横轴扫过全屏）
  let relicBeam = null;

  const disp = { x: 1, y: 1 };
  let lastFloor = -1;
  let face = 1;
  // 图标模式（图鉴 / 速查卡 / 战斗头像）：画布就是整格，Boss 的「左上角名字小签」在这里
  // 只有 8px 且与卡片上的名字重复 ⇒ 一团糊，索性不画。
  let iconMode = false;

  let ambient = { mode: 'torch', critters: [], spawnAcc: 0 };
  let torchList = [];
  let bgCanvas = null, bgKey = '';
  let dirty = true; // 画布尺寸/楼层变化后需要补一帧
  let beamCanvas = null, beamKey = '';

  const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji","Microsoft YaHei",sans-serif';

  // 画布参数护栏（2026-12-01）：`createRadialGradient` / `arc` / `ellipse` 收到 NaN 或负半径会抛
  // IndexSizeError，而全作的半径都是「TILE × 各种动画系数」拼出来的——只要有一处算出负数，
  // 整帧就断在那里（用户看到的是「棋盘变成一片暗格子」，其实是 rescue 素底）。
  // 这里在**自己的上下文实例**上把参数夹住：非数归零、半径不小于 0。护栏不影响正常数值，
  // 也不改原型（别处拿到的 ctx 不受影响）。真正算错的半径会被夹成一个看不见的点，不会再炸帧。
  function hardenCtx(c) {
    const num = (v, d) => (Number.isFinite(v) ? v : d);
    const rg = c.createRadialGradient.bind(c);
    c.createRadialGradient = function (x0, y0, r0, x1, y1, r1) {
      return rg(num(x0, 0), num(y0, 0), Math.max(0.01, num(r0, 0.01)), num(x1, 0), num(y1, 0), Math.max(0.01, num(r1, 0.01)));
    };
    const lg = c.createLinearGradient.bind(c);
    c.createLinearGradient = function (x0, y0, x1, y1) {
      return lg(num(x0, 0), num(y0, 0), num(x1, 0), num(y1, 0));
    };
    const arc = c.arc.bind(c);
    c.arc = function (x, y, r, s, e, ccw) {
      return arc(num(x, 0), num(y, 0), Math.max(0, num(r, 0)), num(s, 0), num(e, 0), !!ccw);
    };
    const ell = c.ellipse.bind(c);
    c.ellipse = function (x, y, rx, ry, rot, s, e, ccw) {
      return ell(num(x, 0), num(y, 0), Math.max(0, num(rx, 0)), Math.max(0, num(ry, 0)), num(rot, 0), num(s, 0), num(e, 0), !!ccw);
    };
  }

  function init(el) {
    canvas = el;
    ctx = canvas.getContext('2d');
    if (ctx) hardenCtx(ctx);
    // 位图按「当前档位」在首帧懒加载（见 loadMinionTier）：这里不再一次性下 150 张。
    // 删掉的是「空闲时再补一份 64 档」那半个预热（2026-12-12 09:1x）：它调的是 `bmpTier()`，
    // 也就是**棋盘那一档**，而棋盘首帧已经按同一档载过了 ⇒ 空转，一个字节没多下。
    // 真正的「图标比棋盘大」由 paintIcon 自己补它那一档（图标知道自己的像素，棋盘不知道）。
    loadHeroBitmap();         // 主角同管线，未就绪时同样回退路径剪影
    loadElderBitmap();        // 教学精灵同管线（2026-12-08 换人，文件名沿用 ELDER_*）
    loadVeraBitmap();         // 公主薇拉同管线（2026-12-15：终层 T 格原来画的是 👸 emoji）
    // 七张 Boss 图标一共 60KB 上下，一次拉完：它们出现在「玩家已经走到这一层」的时刻，
    // 那时候再发请求就是「Boss 先是个黑影、半秒后才变成铁门」（2026-12-04 换了位图之后的坑）。
    try { Object.keys(BOSS_ART).forEach((ch) => bossBmp(ch)); } catch (e) {}
  }

  let lastBox = { w: 0, h: 0 };
  let lastBoardKey = '';
  let lastContainer = null;
  // 棋盘尺寸（2026-11-30 竖屏长方形化）：格子仍是正方形（剪影/光效不变形），
  // 棋盘整体按 列×行 长出来。主流竖屏 390×844 下 stage 约 370×600 ⇒ 9×15 的
  // 每格 40px，棋盘 360×600，上下不再留出两百多像素的空。
  function setBoardSize(map) {
    const w = map && map[0] ? map[0].length : 11;
    const h = map ? map.length : 11;
    if (w === COLS && h === ROWS) return false;
    COLS = w; ROWS = h;
    bgKey = ''; beamKey = ''; dirty = true;
    // 尺寸变了当场重排：否则这一帧会拿旧 TILE 画新棋盘（越界或缩在一角）
    if (lastContainer) layout(lastContainer);
    return true;
  }
  function layout(container) {
    if (!canvas || !container) return;
    lastContainer = container;
    const w = container.clientWidth;
    const h = container.clientHeight;
    // 尺寸只由容器决定。原先是 Math.max(240, min(w,h))——那个 240 下限在矮容器里会把画布
    // 撑出容器（手机横屏实测 stage 只有 110 高，画布仍做 231，直接压住顶栏和日志区）。
    // 下限本来是为了防「容器还没定型时算出 0 尺寸」，改成提前返回更准：保留上一次的尺寸。
    if (w < 60 || h < 60) return;
    lastBox = { w: w, h: h };
    lastBoardKey = COLS + 'x' + ROWS;
    // 格子始终正方形：取「横向塞得下」与「纵向塞得下」里更小的那个。
    // 长方形地图因此只在棋盘外留一条窄边（旧实现按 min(w,h) 取，竖屏必然上下空一大截）。
    const px = Math.max(1, Math.floor(Math.min(w / COLS, h / ROWS)));
    TILE = px;
    dpr = Math.min(2.5, window.devicePixelRatio || 1);
    canvas.width = Math.floor(px * COLS * dpr);
    canvas.height = Math.floor(px * ROWS * dpr);
    canvas.style.width = px * COLS + 'px';
    canvas.style.height = px * ROWS + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bgKey = '';
    beamKey = '';
    dirty = true;
  }

  // 布局自愈：容器尺寸变了但没收到 resize / ResizeObserver 时（实测 320×568 下首帧按
  // 未定型的容器算出 242，之后 stage 长到 300 却一直不重排，棋盘白白小一圈），
  // 由主循环隔几帧喊一次。尺寸没变时只读两个数、不做任何绘制，代价可以忽略。
  // 换层换了棋盘尺寸（旧世界 11×11 → 新世界 9×15）也算「变了」，必须重排。
  function ensureLayout(container) {
    if (!canvas || !container) return false;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === lastBox.w && h === lastBox.h && COLS + 'x' + ROWS === lastBoardKey) return false;
    layout(container);
    return true;
  }

  // ---------- 对外特效接口 ----------
  function freeze(ms) {
    if (ms <= 0) return;
    freezeUntil = Math.max(freezeUntil, performance.now() + ms);
  }
  function shake(ms, mag) {
    shakeUntil = performance.now() + (ms || 200);
    shakeDur = ms || 200;
    shakeMag = mag || 6;
  }
  function fade(ms) { fadeDur = ms || 260; fadeUntil = performance.now() + fadeDur; }
  function pulse() { pulseStart = performance.now(); }

  function addFloat(text, x, y, color, big, life) {
    // life 缺省沿用老节奏（大 1.25s / 普通 0.9s）；属性类飘字传更长的寿命，
    // 理由与升级卡同一条：玩家得有时间把「长了什么」读完，而不是眨眼就错过。
    const dur = Number(life) > 0 ? Number(life) : (big ? 1250 : 900);
    floats.push({ text, x: x + (Math.random() * 10 - 5), y, color, start: simT, dur, big: !!big });
    if (floats.length > 14) floats.shift();
  }

  // 升级卡：info = { lv, rows: [{ label, value, color }] }
  // 一次连升多级时 rows 给的是累计增量（由调用方算好，卡不自己算账）。
  function levelUpFx(tx, ty, info) {
    if (!info) return;
    levelCards.push({ tx, ty, info, start: simT, dur: LEVEL_CARD_MS });
    if (levelCards.length > 3) levelCards.shift();
  }
  function flashTile(tx, ty, color, dur) {
    flashes.push({ tx, ty, start: simT, dur: dur || 130, color: color || '#ffffff' });
  }
  function ring(tx, ty, color, maxR, dur) {
    rings.push({ tx, ty, start: simT, dur: dur || 420, color, maxR: maxR || TILE * 2.2 });
  }
  // 像素坐标版（小生物受惊用）：不落在格心，直接给屏幕坐标
  function ringPx(px, py, color, maxR, dur) {
    rings.push({ px, py, start: simT, dur: dur || 380, color, maxR: maxR || TILE * 0.6 });
  }
  // 遗物高光：十字星芒 + 三重冲击环。竖光柱从拾取点冲出画面顶，横光带扫过全屏
  function relicBeamFx(tx, ty, mood) {
    const red = mood === 'boss';
    relicBeam = { tx, ty, start: performance.now(), red };
    rings.push({ tx, ty, start: simT, dur: 520, color: red ? 'rgba(255,160,140,0.95)' : 'rgba(255,236,180,0.95)', maxR: TILE * 3.2 });
    rings.push({ tx, ty, start: simT + 140, dur: 620, color: red ? 'rgba(255,140,120,0.7)' : 'rgba(255,215,130,0.7)', maxR: TILE * 4.6 });
    rings.push({ tx, ty, start: simT + 300, dur: 720, color: red ? 'rgba(201,74,82,0.55)' : 'rgba(232,196,106,0.5)', maxR: TILE * 6 });
  }
  function burst(px, py, opts) {
    const o = Object.assign({ count: 10, colors: ['#ffd27d', '#ff9f6b'], speed: 90, life: [400, 750], grav: 220, size: [2, 4], spread: Math.PI * 2, angle: -Math.PI / 2 }, opts);
    for (let i = 0; i < o.count; i++) {
      if (particles.length > 160) particles.shift();
      const a = o.angle + (Math.random() - 0.5) * o.spread;
      const sp = o.speed * (0.4 + Math.random() * 0.8);
      particles.push({
        x: px, y: py,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        grav: o.grav,
        size: o.size[0] + Math.random() * (o.size[1] - o.size[0]),
        color: o.colors[(Math.random() * o.colors.length) | 0],
        start: simT,
        life: o.life[0] + Math.random() * (o.life[1] - o.life[0]),
      });
    }
  }

  // 战斗演出的背景：把当前画面缩成一张小图给 CSS 用。
  // 2026-12-13（用户报「打死第一只怪卡了几秒」）：这一笔在**每一战**开场都会跑。
  // 原来是整张画布 toDataURL('image/jpeg')：900² 起步的 GPU 回读 ＋ JPEG 编码 ＋
  // 十几万字符的 base64 塞进 CSS 变量，再被 CSS 那头 blur(5px) / opacity .2 盖住。
  // 手机上回读是同步的、按像素算钱，这就是那几秒的来源。
  // 现在先把画布缩到 1/4 再编码——1/16 的像素、1/16 的字符串、1/16 的贴图上传。
  // 外观代价为零：它本来就被模糊 5px、只留 20% 不透明度，缩下去肉眼看不出。
  // 小游戏端（shim 的假元素）没人读这个 CSS 变量，没有 toDataURL 就直接返回空，
  // 省掉一次纯浪费的全屏编码。
  let snapCanvas = null;
  function snapshot(scale) {
    try {
      if (!canvas || typeof canvas.toDataURL !== 'function') return '';
      const k = scale > 0 ? Math.min(1, scale) : 0.28;
      const w = Math.max(32, Math.round(canvas.width * k));
      const h = Math.max(32, Math.round(canvas.height * k));
      if (!snapCanvas) snapCanvas = document.createElement('canvas');
      if (!snapCanvas || typeof snapCanvas.getContext !== 'function') return '';
      if (snapCanvas.width !== w || snapCanvas.height !== h) { snapCanvas.width = w; snapCanvas.height = h; }
      const g = snapCanvas.getContext('2d');
      if (!g || typeof snapCanvas.toDataURL !== 'function') return '';
      // JPEG 没有透明通道：先铺一层与遮幕同色的底，缩图边缘不会出黑框
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#05070c';
      g.fillRect(0, 0, w, h);
      g.drawImage(canvas, 0, 0, w, h);
      return snapCanvas.toDataURL('image/jpeg', 0.5);
    } catch (e) {
      return '';
    }
  }

  // 文字暖机（2026-12-13）：画布上每个「字串 × 字号」第一次画都要现建字模，emoji 尤其贵
  // （实测 bold 12px 的 `+1💰` 单次 55.8ms，相邻字号各 11ms；手机上按 CPU 倍率再放大）。
  // 而它第一次出现的位置恰好是「第一只怪倒下」那一帧——飘字 +金币/经验/回血。
  // 这里在空闲时把这些字模提前画一遍：一次只 Warm 一个字号，摊进几个空闲片，
  // 玩家读开场卡/走路的空档就暖完了，战斗那一帧不再现建。
  // 字号表必须和飘字那行的取整规则同源（那里是偶数 px + pop 区间），改那边要一起改。
  let warmCtx = null, warmQueue = null, warmDone = false;
  function warmSizes() {
    const b = Math.max(8, Math.round(TILE * 0.36 * 2) / 2), g = Math.max(8, Math.round(TILE * 0.5 * 2) / 2);
    const set = [];
    for (let s = Math.round(b) - 4; s <= Math.round(b) + 6; s += 2) if (s >= 8) set.push(s);
    for (let s = Math.round(g) - 2; s <= Math.round(g) + 8; s += 2) if (s >= 8) set.push(s);
    return [...new Set(set)].sort((x, y) => x - y);
  }
  function warmText(opts) {
    if (warmDone) return 0;
    if (!warmQueue) {
      warmQueue = warmSizes();
      try {
        const c = document.createElement('canvas');
        c.width = 8; c.height = 8;
        warmCtx = (c.getContext && c.getContext('2d')) || null;
      } catch (e) { warmCtx = null; }
      if (!warmCtx) { warmDone = true; warmQueue = []; return 0; }
    }
    // 飘字真正会用到的字串：金币/经验/回血/钥匙 + 升级飘字 + 属性短标
    const strs = ['+1💰', '+1✨', '+1❤', '-1', '+🔑', 'LEVEL UP', '攻+', '防+'];
    const one = () => {
      const s = warmQueue.shift();
      if (s == null) { warmDone = true; return; }
      try {
        warmCtx.font = `700 ${s}px "Microsoft YaHei",sans-serif`;
        for (const t of strs) warmCtx.fillText(t, 2, 6);
      } catch (e) {}
    };
    if (opts && opts.sync) { while (warmQueue.length) one(); return 0; }
    const tick = () => { one(); if (warmQueue.length && !warmDone) warmText(); };
    if (warmQueue.length) {
      try {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(tick, { timeout: 900 });
        else setTimeout(tick, 16);
      } catch (e) { setTimeout(tick, 16); }
    }
    return warmQueue.length;
  }

  // ---------- 楼层配置 ----------  // 每层的「看」＝光暗 / 墙材 / 地砖底色。
  // 这三样原本是三张按层号排的字面量（22 条，对应 13 主塔 + 9 齿塔的旧世界）。
  // 2026-11-29 重排成 46 层后整体错位：灰塔（第 6–13 层）分到 0.28–0.44，成了全程最深的一段；
  // 无名塔 20 层全落在 `|| 0.24` 兜底上——同亮、同墙材、同地色，最后 43% 的「越爬越深」断线。
  // 改成「按塔给区间、按塔内进度插值」：以后扩容只改这里的一行数字，层号怎么排都不会再错位。
  // 四段区间首尾相接（锈 0.13–0.17 → 灰 0.17–0.22 → 钟 0.22–0.27 → 无名 0.27–0.42），
  // 全程一条单调线：玩家从齿塔走到锁芯，光是匀速沉下去的，中途不会反亮。
  const TOWER_LOOK = {
    rust: { mood: [0.13, 0.17], wall: ['brick', 'wet'], tint: ['#1b1510', '#17130f'] },
    ash: { mood: [0.17, 0.22], wall: ['charred', 'stone'], tint: ['#181518', '#141216'] },
    bell: { mood: [0.22, 0.27], wall: ['stone', 'wet', 'stone'], tint: ['#101a23', '#0c151d'] },
    main: { mood: [0.27, 0.42], wall: ['stone', 'brick', 'wet', 'stone', 'charred'], tint: ['#1a1a20', '#0e1016'] },
  };
  const LOOK_FALLBACK = { mood: 0.24, wall: 'stone', tint: null };

  function mixHex(a, b, t) {
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16));
    const A = rgb(a), B = rgb(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }

  const _lookCache = {};
  function lookOf(i) {
    if (_lookCache[i]) return _lookCache[i];
    const tw = D.towerOf ? D.towerOf(i) : null;
    const spec = (tw && TOWER_LOOK[tw.id]) || null;
    if (!spec) return LOOK_FALLBACK;
    const pos = i - tw.floors[0];
    const span = Math.max(1, tw.floors.length - 1);
    const t = Math.min(1, Math.max(0, pos / span));
    const look = {
      mood: +(spec.mood[0] + (spec.mood[1] - spec.mood[0]) * t).toFixed(3),
      wall: spec.wall[pos % spec.wall.length],
      tint: mixHex(spec.tint[0], spec.tint[1], t),
    };
    _lookCache[i] = look;
    return look;
  }

  // 塔皮肤（2026-11-28 主题轮）：塔对象上的 paint 决定这一层的墙 / 地 / 火光 / 地纹。
  // 主塔没有 paint，走上面 lookOf 的按塔派生（光 / 墙材 / 地色各有区间）；
  // 齿塔三座此前只有布局不同、材质是同一套石灰，远远看仍是同一座塔。
  function paintOf(floor) {
    const tw = D.towerOf ? D.towerOf(floor) : null;
    return (tw && tw.paint) || null;
  }

  function setAmbient(floorIndex, map) {
    const fdef = window.GAME_DATA && window.GAME_DATA.floors[floorIndex];
    const mode = (fdef && fdef.ambient) || 'torch';
    ambient = { mode, critters: [], spawnAcc: 0 };
    lastFloor = floorIndex;
    torchList = [];
    if (!map && window.Engine && window.Engine.state()) {
      const st = window.Engine.state();
      map = st.maps[floorIndex];
    }
    if (!map) return;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (map[y][x] !== '#') continue;
        const nearFloor = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
          const ch = map[y + dy] && map[y + dy][x + dx];
          return ch && ch !== '#';
        });
        if (!nearFloor) continue;
        if ((x * 5 + y * 7) % 8 === 0) {
          let sx = 0, sy = 0;
          for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
            const ch = map[y + dy] && map[y + dy][x + dx];
            if (ch && ch !== '#') { sx = dx; sy = dy; break; }
          }
          torchList.push({ x, y, sx, sy, seed: (x * 31 + y * 17) % 100 });
        }
      }
    }
    bgKey = '';
    // 换层 → 本层要用的位图档位/emoji 先取回来（draw 之后隔一拍做，别挤在换层那一帧）
    setTimeout(() => { try { prewarmFloor(floorIndex); } catch (e) {} }, 0);
  }

  // ---------- 基元 ----------
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function hash(x, y) {
    let h = x * 374761393 + y * 668265263;
    h = (h ^ (h >> 13)) * 1274126177;
    return Math.abs(h ^ (h >> 16)) % 1000;
  }

  // ---------- 地板 ----------
  function drawFloorTile(px, py, x, y) {
    const h = hash(x, y);
    const paint = paintOf(lastFloor);
    const tint = (paint && paint.floor) || lookOf(lastFloor).tint;
    let base = (x + y) % 2 === 0 ? (tint ? tint[0] : '#101622') : (tint ? tint[1] : '#0d121c');
    ctx.fillStyle = base;
    ctx.fillRect(px, py, TILE, TILE);

    // 砖缝：2x2 分块，错缝
    ctx.strokeStyle = 'rgba(255,255,255,0.028)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, py + TILE * 0.5);
    ctx.lineTo(px + TILE, py + TILE * 0.5);
    ctx.moveTo(px + (h % 2 ? TILE * 0.5 : TILE * 0.25), py);
    ctx.lineTo(px + (h % 2 ? TILE * 0.5 : TILE * 0.25), py + TILE * 0.5);
    ctx.moveTo(px + (h % 2 ? TILE * 0.25 : TILE * 0.5), py + TILE * 0.5);
    ctx.lineTo(px + (h % 2 ? TILE * 0.25 : TILE * 0.5), py + TILE);
    ctx.stroke();

    // 2026-12-13 11:1x 用户：「这个小点是干嘛的，类似的去除掉，否则地图感觉有脏东西一点」。
    // 原来这里按 hash 撒两种「磨损点」（h%7 一颗 2×2 亮点、h%11 一片 0.22 暗椭圆）。
    // 它们每格都随机、又不指任何东西 ⇒ 玩家读成地板上的污渍/脏点，而不是「这层被走过」。
    // 地板现在只剩砖缝（上一条），质地靠砖缝与 4.2 的 AO 撑，不再撒点。
  }

  // ---------- 墙 ----------
  // 2026-12-08 用户：「当前地图里的墙有点像门，要换图标，换成更像墙的格点」——
  // 旧画法整格渐变 + 细缝，在深色调下读成一扇扇立着的门板。
  // 2026-12-11 用户从六张样张里选中 **2 号「横砌石」**（tools/wall-picker.html）：
  // 横向层缝是「砌墙」最强的符号，且整面没有一条竖向通长线 ⇒ 不会被读成门。
  // 画法三层：整格铺石面（相邻墙连成一片，不画格缝）→ 顶沿受光 → 两条横向层缝，
  // 每条在随机位置断一截、断口处立一小段竖缝（错缝），缝下沿压一线受光当砖厚。
  function drawWall(px, py, x, y) {
    const paint = paintOf(lastFloor);
    const mat = (paint && paint.wall) || lookOf(lastFloor).wall;
    const h = hash(x, y);
    let face = C.stone, edge = '#1b2130', deep = C.stone2;
    if (mat === 'brick') { face = '#33405a'; edge = '#141b26'; deep = '#3d4c68'; }
    else if (mat === 'wet') { face = '#28304a'; edge = '#10141e'; deep = '#333d5c'; }
    else if (mat === 'charred') { face = '#2e2527'; edge = '#0e0a0b'; deep = '#3a2e30'; }
    // 齿塔三套材质：锈=铆铁板、灰=焦砖、钟=磨光石
    else if (mat === 'iron') { face = '#463b31'; edge = '#131009'; deep = '#52453a'; }
    else if (mat === 'soot') { face = '#332e3f'; edge = '#100e14'; deep = '#3f3949'; }
    else if (mat === 'cut') { face = '#465364'; edge = '#161b23'; deep = '#526277'; }

    // 1) 整格铺石面
    ctx.fillStyle = deep;
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = face;
    ctx.fillRect(px, py, TILE, TILE);
    // 石面色差：同一面墙不至于死板一整块（按 hash 三档浮动，幅度只有 2%）
    if (h % 3 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.022)';
      ctx.fillRect(px, py, TILE, TILE);
    } else if (h % 3 === 1) {
      ctx.fillStyle = 'rgba(0,0,0,0.055)';
      ctx.fillRect(px, py, TILE, TILE);
    }

    // 1.5) 格边界（2026-12-11 二次改：用户「不能整面连片，这样不行」）。
    // 一格仍是一块砖：顶/左 1px 受光、底/右 1px 沉暗，四边都**极细**——
    // 读得出「这是一格」，但缝不是黑的、也不在格中央，所以不会回到「两扇并排门」的老毛病。
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    ctx.fillRect(px, py, TILE, 1);
    ctx.fillRect(px, py, 1, TILE);
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.fillRect(px, py + TILE - 1, TILE, 1);
    ctx.fillRect(px + TILE - 1, py, 1, TILE);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(px + 1, py + TILE - 2, TILE - 2, 1);
    ctx.fillRect(px + TILE - 2, py + 1, 1, TILE - 2);

    // 2) 顶沿受光：光从上方来，每一层砖的上沿比下沿亮
    ctx.fillStyle = 'rgba(255,255,255,0.095)';
    ctx.fillRect(px, py, TILE, Math.max(1.5, TILE * 0.05));

    // 3) 横向层缝。铁板/磨光石是整块大料，只一道缝；其余两道。
    // 每条缝在随机位置断一截，断口里立一小段竖缝 —— 错缝，所以竖向上永远没有通长线。
    const seams = (mat === 'iron' || mat === 'cut') ? [0.40] : [0.34, 0.67];
    const seamH = Math.max(1.2, TILE * 0.038);
    for (let i = 0; i < seams.length; i++) {
      const sy = py + TILE * seams[i];
      const gapAt = 0.12 + ((h >> (i * 3)) % 7) * 0.105;   // 断口起点（0.12 ~ 0.75）
      const gapW = 0.17;
      ctx.fillStyle = 'rgba(0,0,0,0.46)';
      ctx.fillRect(px, sy, TILE * gapAt, seamH);
      ctx.fillRect(px + TILE * (gapAt + gapW), sy, TILE * (1 - gapAt - gapW), seamH);
      // 缝下沿一线受光：石头有厚度，缝不是画上去的黑线
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fillRect(px, sy + seamH, TILE, 1);
      // 断口里的竖缝：把这一层分成左右两块石头
      const rowTop = i === 0 ? py + Math.max(1.5, TILE * 0.05) : py + TILE * seams[i - 1] + seamH;
      ctx.fillStyle = 'rgba(0,0,0,0.40)';
      ctx.fillRect(px + TILE * gapAt, rowTop, Math.max(1, TILE * 0.032), sy - rowTop);
    }

    // 4) 底部沉暗：整面墙压地的一线，让墙"坐"在地上（用本材质的暗色，不是一律死黑）
    ctx.save();
    ctx.globalAlpha = 0.38;
    ctx.fillStyle = edge;
    ctx.fillRect(px, py + TILE * 0.94, TILE, TILE * 0.06);
    ctx.restore();

    // 5) 材质细节（齿塔三套）：一面墙就能读出「这是哪座塔」
    if (mat === 'iron') {
      // 铆铁板：层缝两端各钉一枚铆钉（横向层叠是这套材质本来的语言，与层缝天然合）
      const sy = py + TILE * 0.40;
      ctx.fillStyle = 'rgba(16, 12, 9, 0.8)';
      [0.16, 0.84].forEach((rx) => {
        ctx.beginPath();
        ctx.arc(px + TILE * rx, sy + seamH, Math.max(1, TILE * 0.035), 0, Math.PI * 2);
        ctx.fill();
      });
      if (h % 3 === 0) {
        const rg = ctx.createLinearGradient(px, py, px + TILE * 0.6, py + TILE);
        rg.addColorStop(0, 'rgba(196, 112, 52, 0.2)');
        rg.addColorStop(1, 'rgba(196, 112, 52, 0)');
        ctx.fillStyle = rg;
        ctx.fillRect(px, py, TILE, TILE);
      }
    } else if (mat === 'soot') {
      // 焦砖：墙面上压一层冷灰，缝里留一点没熄的火
      ctx.fillStyle = 'rgba(150, 140, 190, 0.06)';
      ctx.fillRect(px, py, TILE, TILE * 0.4);
      if (h % 5 === 0) {
        ctx.fillStyle = 'rgba(255, 96, 48, 0.15)';
        ctx.fillRect(px + TILE * 0.2, py + TILE * 0.68, TILE * 0.4, 1.5);
      }
    } else if (mat === 'cut') {
      // 磨光石：一道冷色亮边压在层缝上
      ctx.fillStyle = 'rgba(190, 225, 255, 0.1)';
      ctx.fillRect(px, py + TILE * 0.40 + seamH, TILE, 1.5);
    }

    // 6) 裂纹：焦砖/焦墙更多（画在砖面上，起止都缩进缝里）
    const crackChance = mat === 'charred' || mat === 'soot' ? 0.55
      : mat === 'wet' ? 0.18 : mat === 'iron' ? 0.1 : mat === 'cut' ? 0.06 : 0.13;
    if ((h % 100) / 100 < crackChance) {
      ctx.strokeStyle = mat === 'charred' || mat === 'soot' ? 'rgba(255,120,60,0.18)' : 'rgba(0,0,0,0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const sx = px + TILE * (0.22 + (h % 5) * 0.09);
      ctx.moveTo(sx, py + TILE * 0.08);
      ctx.lineTo(sx + TILE * 0.13, py + TILE * 0.4);
      ctx.lineTo(sx - TILE * 0.04, py + TILE * 0.58);
      ctx.lineTo(sx + TILE * 0.1, py + TILE * 0.92);
      ctx.stroke();
    }

    // 7) 湿墙：水光与滴痕（压在石面上）
    if (mat === 'wet') {
      const wg = ctx.createLinearGradient(px, py, px + TILE, py + TILE);
      wg.addColorStop(0, 'rgba(120,170,220,0.09)');
      wg.addColorStop(0.42, 'rgba(120,170,220,0.02)');
      wg.addColorStop(1, 'rgba(0,0,0,0.24)');
      ctx.fillStyle = wg;
      ctx.fillRect(px, py, TILE, TILE);
      if (h % 9 === 0) {
        ctx.strokeStyle = 'rgba(150,200,255,0.18)';
        ctx.beginPath();
        ctx.moveTo(px + TILE * (0.3 + (h % 4) * 0.1), py + TILE * 0.12);
        ctx.lineTo(px + TILE * (0.34 + (h % 4) * 0.1), py + TILE * 0.5);
        ctx.stroke();
      }
    }
    // 8) 焦砖 / 焦墙：余烬
    if ((mat === 'charred' || mat === 'soot') && h % 13 === 0) {
      ctx.fillStyle = 'rgba(255,110,50,0.16)';
      ctx.beginPath();
      ctx.arc(px + TILE * 0.5, py + TILE * 0.58, TILE * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------- 环境光遮蔽：地面贴墙处压暗 ----------

  // 暗墙的「细缝」（2026-12-04 用户：蓝宝石四面是墙，咋进去）：
  // 以前 x 和普通墙画得一模一样，密室就成了「看得见、猜不到」。
  // 只加一条发丝宽的冷光裂缝 + 一点墙灰——远看仍是墙，近看才知道这面能推。
  function drawSecretSeam(px, py) {
    const w = TILE;
    const seam = (ox, oy) => {
      ctx.beginPath();
      ctx.moveTo(px + w * 0.54 + ox, py + w * 0.1 + oy);
      ctx.lineTo(px + w * 0.47 + ox, py + w * 0.3 + oy);
      ctx.lineTo(px + w * 0.56 + ox, py + w * 0.46 + oy);
      ctx.lineTo(px + w * 0.45 + ox, py + w * 0.66 + oy);
      ctx.lineTo(px + w * 0.5 + ox, py + w * 0.9 + oy);
      ctx.stroke();
    };
    ctx.save();
    ctx.lineCap = 'round';
    // 缝里的暗：先压一道黑，光才有「里面是空的」的深度
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = Math.max(1, w * 0.035);
    seam(0.6, 0.6);
    // 冷光：低到只在近处读得出，不把墙变成霓虹
    ctx.strokeStyle = 'rgba(159,216,255,0.26)';
    ctx.lineWidth = Math.max(0.8, w * 0.018);
    seam(0, 0);
    // 缝口一点灰
    ctx.fillStyle = 'rgba(214,219,230,0.18)';
    ctx.beginPath();
    ctx.arc(px + w * 0.5, py + w * 0.9, Math.max(1, w * 0.035), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawAO(px, py, map, x, y) {
    const dirs = [[0, -1, 't'], [0, 1, 'b'], [-1, 0, 'l'], [1, 0, 'r']];
    for (const [dx, dy, side] of dirs) {
      const ch = map[y + dy] && map[y + dy][x + dx];
      if (ch !== '#') continue;
      const d = TILE * 0.42;
      let g;
      if (side === 't') g = ctx.createLinearGradient(px, py, px, py + d);
      else if (side === 'b') g = ctx.createLinearGradient(px, py + TILE, px, py + TILE - d);
      else if (side === 'l') g = ctx.createLinearGradient(px, py, px + d, py);
      else g = ctx.createLinearGradient(px + TILE, py, px + TILE - d, py);
      g.addColorStop(0, 'rgba(0,0,0,0.55)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      if (side === 't') ctx.fillRect(px, py, TILE, d);
      else if (side === 'b') ctx.fillRect(px, py + TILE - d, TILE, d);
      else if (side === 'l') ctx.fillRect(px, py, d, TILE);
      else ctx.fillRect(px + TILE - d, py, d, TILE);
    }
  }

  // ---------- 塔的地纹 ----------
  // 三座齿塔各刻一种「机器」的痕迹，只落在可走的地面上（墙后不画，免得从墙缝里透出来）：
  // 锈=铆钉、灰=炉栅、钟=钟面刻度与停住的指针。透明度压得很低（0.05~0.08），
  // 它只负责让三座塔在截图上就能被认出来，不抢怪、道具与数字。
  // **地纹不许有「圆心」**（2026-12-12 20:2x 用户：「每一层地图中央的圆圈，像法阵，很奇怪」）：
  // 锈塔原来是两圈同心圆 + 16 颗齿钉在棋盘正中，一层一拓扑 ⇒ 半个圆落在墙后，剩下几段孤弧
  // 横穿中庭，既不像这层的东西、又像一圈法阵。凡是要「从中心量半径」的图形，这里一律不许。 
  // 主塔的地纹（2026-11-30 加练美术）：三座齿塔各有 paint.motif（铆钉 / 铁栅 / 钟面），
  // 主塔 20 层占全场四成却一块地纹都没有——棋盘上认不出这是「无名塔」。
  // 主塔的形状是「刻痕」：满地的短竖划，像被反复刻下的名字（刻名室 / 「塔现在记得住名字了」）。
  // 不画大中心图形是故意的：主塔 20 层一层一拓扑，居中图形十有八九压在墙上；
  // 齿塔是「一圈走廊」的固定骨架，齿轮/钟面才立得住。
  const MAIN_MOTIF = { motif: 'tally', motifColor: 'rgba(232, 196, 106, 0.15)' };
  function mainMotifOf(floor) {
    const tw = D.towerOf ? D.towerOf(floor) : null;
    return tw && tw.main ? MAIN_MOTIF : null;
  }

  // 「场地层」：主塔中点那间王座厅（第 10 层，魔王坐在正中）与塔顶（第 20 层，锁芯）。
  // 2026-11-30：这两处此前按 13 层旧世界的下标写死成 5 / 11——四塔重排后它们
  // 落在灰塔第 1 层与第 7 层，红毯和天光铺到了灰塔走廊上，而真正的塔顶一束光都没有。
  function stageOf(f) {
    const tw = D.towerOf ? D.towerOf(f) : null;
    if (!tw || !tw.main) return null;
    const pos = f - tw.floors[0];
    const span = tw.floors.length - 1;
    if (pos === span) return 'top';
    if (pos === (span >> 1)) return 'mid';
    return null;
  }

  function drawTowerMotif(map) {
    const paint = paintOf(lastFloor) || mainMotifOf(lastFloor);
    if (!paint || !paint.motif) return;
    const cx = TILE * COLS / 2, cy = TILE * ROWS / 2;
    const col = paint.motifColor || 'rgba(255,255,255,0.06)';
    ctx.save();
    ctx.beginPath();
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (map[y][x] !== '#') ctx.rect(x * TILE, y * TILE, TILE, TILE);
      }
    }
    ctx.clip();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = Math.max(1, TILE * 0.05);

    // 锈塔的地纹 'rivet'（散在格子里的铆钉）2026-12-13 11:1x 撤掉：用户圈出地板上一颗
    // 「浅橙色短横点」问「这个小点是干嘛的，类似的去除掉，否则地图感觉有脏东西一点」。
    // 铆钉占 1/3 的格子、每颗又都是钉头 + 一字槽的一道短横 ⇒ 满图散点，读成污渍。
    // 塔的身份靠铁板墙（`mat === 'iron'` 的层缝铆钉还在墙上）+ 炉火橙，不靠地板撒点。
    // 想恢复：`data.js` 里把锈塔 `motif` 改回 'rivet' 并从这里恢复那段 for 循环。
    if (paint.motif === 'none') {
      // 明确「这层不刻地纹」：什么都不画，也不进下面的分支。
    } else if (paint.motif === 'grate') {
      for (let i = 0; i < 9; i++) {
        ctx.fillRect(TILE, TILE * (1 + i), TILE * 9, Math.max(1, TILE * 0.05));
      }
      for (let i = 0; i < 5; i++) {
        ctx.fillRect(TILE * (1 + i * 2), TILE, Math.max(1, TILE * 0.04), TILE * (ROWS - 2));
      }
    } else if (paint.motif === 'clock') {
      // 钟面顺着外圈走廊画成一个方盘（这张图的外圈本来就是方的）：
      // 方框压在走道中线上，十二个刻度朝里指——圆盘在方走廊里会被墙吃掉大半，
      // 只剩下四段孤弧，读不出「钟」。
      const r = TILE * ((COLS - 3) / 2);        // 走道中线：中心到外墙内侧
      const half = r;
      ctx.strokeRect(cx - half, cy - half, half * 2, half * 2);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
        const dx = Math.cos(a), dy = Math.sin(a);
        const k = half / Math.max(Math.abs(dx), Math.abs(dy));   // 投到方框上
        const px2 = cx + dx * k, py2 = cy + dy * k;
        const long = i % 3 === 0;
        const len = long ? TILE * 0.42 : TILE * 0.22;
        ctx.lineWidth = long ? TILE * 0.085 : TILE * 0.045;
        ctx.beginPath();
        ctx.moveTo(px2, py2);
        ctx.lineTo(cx + dx * (k - len), cy + dy * (k - len));
        ctx.stroke();
      }
      ctx.lineWidth = Math.max(1, TILE * 0.05);
    } else if (paint.motif === 'tally') {
      // 刻痕：按格子取确定性的伪随机（同一层每次画得一模一样，静态层才缓存得住）。
      // 一小簇＝四竖一斜，就是墙上数数的那道记法；只落在大约四分之一的格子上，
      // 零散分布读得出「这层石头被人一遍遍刻过」，密了就成了噪点。
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          if (map[y][x] === '#' || map[y][x] === 'x') continue;
          const h = (x * 73 + y * 41 + ((x * y) % 11) * 17) % 100;
          if (h % 4 !== 0) continue;
          const bx = x * TILE + TILE * 0.16 + (h % 3) * TILE * 0.08;
          const by = y * TILE + TILE * 0.78;
          const hh = TILE * (0.34 + (h % 5) * 0.022);
          for (let i = 0; i < 4; i++) {
            ctx.fillRect(bx + i * TILE * 0.11, by - hh, Math.max(1, TILE * 0.032), hh);
          }
          // 第五道斜划：起于第一竖的肩上、落到第四竖的脚边
          ctx.save();
          ctx.lineWidth = Math.max(1, TILE * 0.032);
          ctx.strokeStyle = ctx.fillStyle;
          ctx.beginPath();
          ctx.moveTo(bx - TILE * 0.02, by - hh * 0.82);
          ctx.lineTo(bx + TILE * 0.36, by - hh * 0.12);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
    ctx.restore();
  }

  function drawCarpet(map) {
    const stage = stageOf(lastFloor);
    if (!stage) return;
    const isMid = stage === 'mid';
    const isTop = stage === 'top';
    const c0 = (COLS >> 1) - 1;   // 中央三列：11 列→4..6，9 列→3..5
    for (let y = 1; y < ROWS; y++) {
      for (let x = c0; x <= c0 + 2; x++) {
        if (map[y][x] === '#' || map[y][x] === 'x') continue;
        const edge = x === c0 || x === c0 + 2;
        const g = ctx.createLinearGradient(x * TILE, 0, (x + 1) * TILE, 0);
        if (isTop) {
          // 第四章塔顶：冷灰石道 + 紫色细线，呼应本章主色，不与中点王座的红毯撞语义
          g.addColorStop(0, edge ? 'rgba(86,76,124,0.34)' : 'rgba(46,42,64,0.30)');
          g.addColorStop(0.5, edge ? 'rgba(120,104,168,0.30)' : 'rgba(70,62,96,0.26)');
          g.addColorStop(1, edge ? 'rgba(86,76,124,0.34)' : 'rgba(46,42,64,0.30)');
        } else {
          g.addColorStop(0, edge ? 'rgba(108,22,28,0.62)' : 'rgba(84,17,23,0.46)');
          g.addColorStop(0.5, edge ? 'rgba(152,34,40,0.55)' : 'rgba(112,24,30,0.4)');
          g.addColorStop(1, edge ? 'rgba(108,22,28,0.62)' : 'rgba(84,17,23,0.46)');
        }
        ctx.fillStyle = g;
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        if (edge) {
          ctx.fillStyle = isTop ? 'rgba(185,164,255,0.24)' : 'rgba(200,160,80,0.26)';
          ctx.fillRect(x * TILE + (x === c0 ? 0 : TILE - 1), y * TILE, 1, TILE);
        }
      }
    }
  }

  // ---------- 静态层 ----------
  // 素底：只铺「地／墙」两种色块。它不是美术方案，是**兜底**——
  // 离屏画布拿不到上下文（低端机显存吃紧时 getContext('2d') 会返回 null），或某一层的
  // 地纹/红毯画出了非有限值，主画布不能跟着一起黑。
  function paintFlatBoard(map) {
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(0, 0, TILE * COLS, TILE * ROWS);
    for (let y = 0; y < ROWS; y++) {
      const row = map && map[y];
      for (let x = 0; x < COLS; x++) {
        const ch = row ? row[x] : '#';
        if (ch === '#' || ch === 'x') {
          ctx.fillStyle = '#222a38';
          ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        } else if ((x + y) % 2 === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.022)';
          ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        }
      }
    }
  }

  // 渲染层报错（同一 key 只报一次，否则 60 次/秒）。记录进 __tmRenderErrors —— 与主循环同一个通道，
  // 现场排查时一条命令就能看到「哪一层、哪一格」出的问题。
  const errSeen = Object.create(null);
  function noteRenderFail(key, err) {
    if (errSeen[key]) return;
    errSeen[key] = 1;
    const msg = String((err && err.message) || err || 'unknown');
    try {
      const arr = window.__tmRenderErrors = window.__tmRenderErrors || [];
      arr.push({ at: Date.now(), msg: key + ': ' + msg, stack: String((err && err.stack) || '').split('\n')[1] || '' });
      if (arr.length > 10) arr.shift();
    } catch (e) {}
    try { if (typeof console !== 'undefined' && console.warn) console.warn('[' + key + ']', msg); } catch (e2) {}
  }

  // 静态层构建失败的记录：同一层只报一次。
  let bgFailKey = '';
  function noteStaticFail(key, err) {
    if (bgFailKey === key) return;
    bgFailKey = key;
    noteRenderFail('static', err);
  }

  // 静态层的建法（2026-12-01 重写，治「同一层待一会儿地图自己变了」）：
  //   旧写法有两条会让**同一层先素后精**的路径，玩家看到的就是「地图从没点缀变成有点缀」：
  //   ① 任一格抛错 ⇒ 整层退成素底（只有地/墙两块色，没有砖缝、磨损点、刻痕、地毯），
  //      然后 4 秒后再试一次 ⇒ 试成功了，地图就在眼前“长”出了细节；
  //   ② 离屏画布拿不到 2d 上下文时同理会晚一步补上。
  //   现在改成：**逐格兜底**（一格坏只坏一格，整层永远画得完），失败也只在**同一次调用里**
  //   立刻重试一次——不再有「几秒后悄悄换一张图」的路径；实在建不出来就这一层保持素底，
  //   换层（setAmbient 清 bgKey）或改尺寸时才重来。
  function buildStatic(state) {
    const map = state.maps[state.floor];
    const key = state.floor + '|' + TILE + '|' + dpr;
    if (key === bgKey && bgCanvas) return;
    if (!bgCanvas) bgCanvas = document.createElement('canvas');

    const cellGuard = (fn) => { try { fn(); } catch (err) { noteRenderFail('static-cell', err); } };
    let built = false;
    // 同一次调用里最多试两次：第一次多半是显存刚被别的东西占住
    for (let attempt = 0; attempt < 2 && !built; attempt++) {
      const prev = ctx;
      try {
        bgCanvas.width = Math.floor(TILE * COLS * dpr);
        bgCanvas.height = Math.floor(TILE * ROWS * dpr);
        ctx = bgCanvas.getContext('2d');
        if (!ctx) throw new Error('offscreen 2d context unavailable');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, TILE * COLS, TILE * ROWS);

        for (let y = 0; y < ROWS; y++) {
          for (let x = 0; x < COLS; x++) cellGuard(() => drawFloorTile(x * TILE, y * TILE, x, y));
        }
        for (let y = 0; y < ROWS; y++) {
          const row = map && map[y];
          for (let x = 0; x < COLS; x++) {
            const ch = row ? row[x] : '#';
            if (ch === '#') cellGuard(() => drawWall(x * TILE, y * TILE, x, y));
            else if (ch === 'x') { cellGuard(() => drawWall(x * TILE, y * TILE, x, y)); cellGuard(() => drawSecretSeam(x * TILE, y * TILE)); }
            else cellGuard(() => drawAO(x * TILE, y * TILE, map, x, y));
          }
        }
        cellGuard(() => drawTowerMotif(map));
        cellGuard(() => drawCarpet(map));
        built = true;
      } catch (err) {
        // 关键：**全局 ctx 必须换回主画布**，否则之后每一帧都画在离屏画布上，
        // 可见画布永远停在上一帧 ⇒ 玩家看到的就是「画面卡死 + 找不到主角」，只能刷新。
        // 2026-12-01 用户报障；旧实现里 `ctx = prev` 写在 try 外，一句抛错就永久换不回来。
        noteStaticFail(key, err);
      } finally {
        ctx = prev;
      }
    }
    if (!built) {
      // 兜底只画一次、照样画进离屏层：主循环仍走同一条 drawImage 路径，不给玩家换一套画法
      const prev = ctx;
      try {
        ctx = bgCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, TILE * COLS, TILE * ROWS);
          paintFlatBoard(map);
        }
      } catch (e2) { /* 连素底都画不了就让它空着，主画布还活着 */ } finally {
        ctx = prev;
      }
    }
    // 失败也钉住 key：同一层不再重试（重试由换层/改尺寸触发）
    bgKey = key;
  }

  // ---------- 战前预热（2026-12-14 用户：「战斗中有没有也要加载很久的，都先预处理不行吗」）----------
  // 实测懒加载点：棋盘只用 32/64 档，而战前面板头像 112px、升级卡/速查卡要 `big`(128) 档 ⇒
  // **第一次放大那一刻**才 new Image + decode；怪/道具的 emoji 也是首次用到才在 Skia 里建字形。
  // 这两笔都落在「开打 → 敌人 0 血」这一段里。入场后按本层地图现取，取过的档位由 MINION_BMP 记住。
  const seenEmoji = new Set();
  const EMOJI_WARM_PX = [22, 28, 34, 44, 56];
  function prewarmFloor(fi) {
    try {
      const st = window.Engine && window.Engine.state && window.Engine.state();
      const map = (st && st.maps && st.maps[fi]) || null;
      if (!map) return 0;
      const seen = new Set();
      let n = 0;
      for (const row of map) {
        for (const ch of String(row)) {
          if (ch === '#' || seen.has(ch)) continue;
          seen.add(ch);
          const m = window.GAME_DATA && window.GAME_DATA.monsters[ch];
          if (m && !m.ghost && MINION_ART[ch]) {
            loadMinionTier('big', !!m.deep, ch);
            loadMinionTier('mid', !!m.deep, ch);
            n++;
            continue;
          }
          const it = window.GAME_DATA && window.GAME_DATA.items && window.GAME_DATA.items[ch];
          if (it && it.emoji) seenEmoji.add(it.emoji);
          if (m && m.emoji) seenEmoji.add(m.emoji);
        }
      }
      // emoji 字形：一次性在离屏画布上按常用字号画一遍（同一字号第二次就命中缓存）
      if (seenEmoji.size) {
        const c = document.createElement('canvas');
        c.width = c.height = 72;
        const g = c.getContext('2d');
        if (g) {
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          for (const px of EMOJI_WARM_PX) {
            g.font = px + 'px ' + EMOJI_FONT;
            let i = 0;
            for (const em of seenEmoji) g.fillText(em, 36, 36 + (i++ % 2));
          }
        }
      }
      return n;
    } catch (e) { return 0; }
  }

  // 天光光柱（左右羽化 + 纵向衰减）：预渲染一次，之后只调透明度
  function buildBeam() {
    const key = TILE + '|' + dpr;
    if (key === beamKey && beamCanvas) return;
    const w = TILE * 4, h = TILE * 5;
    beamCanvas = beamCanvas || document.createElement('canvas');
    beamCanvas.width = Math.floor(w * dpr);
    beamCanvas.height = Math.floor(h * dpr);
    const bctx = beamCanvas.getContext('2d');
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bctx.clearRect(0, 0, w, h);
    const hg = bctx.createLinearGradient(0, 0, w, 0);
    hg.addColorStop(0, 'rgba(255,240,200,0)');
    hg.addColorStop(0.2, 'rgba(255,240,200,0.5)');
    hg.addColorStop(0.5, 'rgba(255,243,214,1)');
    hg.addColorStop(0.8, 'rgba(255,240,200,0.5)');
    hg.addColorStop(1, 'rgba(255,240,200,0)');
    bctx.fillStyle = hg;
    bctx.fillRect(0, 0, w, h);
    // 纵向衰减
    bctx.globalCompositeOperation = 'destination-in';
    const vg = bctx.createLinearGradient(0, 0, 0, h);
    vg.addColorStop(0, 'rgba(0,0,0,0.95)');
    vg.addColorStop(0.45, 'rgba(0,0,0,0.5)');
    vg.addColorStop(1, 'rgba(0,0,0,0)');
    bctx.fillStyle = vg;
    bctx.fillRect(0, 0, w, h);
    bctx.globalCompositeOperation = 'source-over';
    beamKey = key;
  }

  // ---------- 实体 ----------
  function drawEmoji(ch, px, py, scale) {
    ctx.font = `${Math.floor(TILE * (scale || 0.62))}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, px + TILE / 2, py + TILE / 2 + TILE * 0.04);
  }

  function glow(color, blur) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
  }
  function noGlow() {
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  }

  // 接地阴影：让所有实体"站"在地上。
  // 半径夹住（2026-12-01）：`createRadialGradient` 收到 ≤0 或非数会抛 IndexSizeError，
  // 而这里只是块阴影——传进来的 w 由各种动画算式拼出来，宁可夹紧也不许它把整帧带崩。
  function groundShadow(px, py, w, alpha) {
    const cx = px + TILE / 2;
    const cy = py + TILE * 0.78;
    const rw = Number.isFinite(w) ? Math.max(1.5, w) : TILE * 0.26;
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, rw);
    g.addColorStop(0, `rgba(0,0,0,${alpha == null ? 0.42 : alpha})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rw, rw * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 单格兜底（2026-12-01）：一格画崩只丢这一格，不许它把整帧（连带主角与光照）带走。
  // 键里带字符，下一次现场报错就能直接说是哪只怪/哪件道具。
  function safeCell(ch, fn) {
    try { fn(); } catch (err) { noteRenderFail('cell:' + ch, err); noteDegrade('cell'); }
  }

  function drawDoor(ch, px, py) {
    const color = ch === 'y' ? ['#8a6a18', '#d8b04a'] : ['#7a1f24', '#d2535b'];
    // 门框
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    roundRect(px + TILE * 0.1, py + TILE * 0.06, TILE * 0.8, TILE * 0.88, TILE * 0.08);
    ctx.fill();
    const g = ctx.createLinearGradient(px, py, px, py + TILE);
    g.addColorStop(0, color[1]);
    g.addColorStop(0.55, color[0]);
    g.addColorStop(1, '#241408');
    ctx.fillStyle = g;
    roundRect(px + TILE * 0.15, py + TILE * 0.11, TILE * 0.7, TILE * 0.78, TILE * 0.07);
    ctx.fill();
    // 铁条
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px + TILE * 0.22, py + TILE * 0.32);
    ctx.lineTo(px + TILE * 0.78, py + TILE * 0.32);
    ctx.moveTo(px + TILE * 0.22, py + TILE * 0.66);
    ctx.lineTo(px + TILE * 0.78, py + TILE * 0.66);
    ctx.stroke();
    // 锁孔
    ctx.fillStyle = 'rgba(255,235,190,0.75)';
    ctx.beginPath();
    ctx.arc(px + TILE * 0.5, py + TILE * 0.5, TILE * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color[1];
    ctx.font = `${Math.floor(TILE * 0.2)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.85;
    // 门角那把小钥匙是**门**的纹样，不是地上的钥匙：红门仍用 🗝️（换 🔑 会读成黄门）。
    // 地上的红钥匙走 drawKey（见 drawItem），两处不相干，别一起改。
    ctx.fillText(ch === 'y' ? '🔑' : '🗝️', px + TILE * 0.5, py + TILE * 0.78);
    ctx.globalAlpha = 1;
  }

  // 矮塔第 1 层的 `n` 是**塔门**，不是下楼楼梯（引擎 isTowerDoor 同一条判据）。
  // 以前两者共用一张 ▼：玩家走回门厅时看不出来，一步踩上去就退出整座塔（进度归零）——
  // 2026-12-13 用户就是在这里误触丢了一座塔。渲染层把它画成门（拱洞 + 一条门缝的光），
  // 与楼梯分开说两种话；退出前还会先问一句（main.js 的 towerDoor 分支）。
  function isTowerDoorCell(ch, state) {
    if (ch !== 'n' || !state || !D.isTowerDoor) return false;
    return D.isTowerDoor(state.floor);
  }

  function drawStairs(ch, px, py, towerDoor) {
    const up = ch === 'u';
    ctx.fillStyle = up ? 'rgba(120,200,255,0.09)' : 'rgba(255,190,90,0.08)';
    ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
    if (towerDoor) {
      // 拱门：门洞压暗、门框勾暖边、中间留一条门缝的光——
      // 30px 的格子上「门」只能靠这三件事读出来，别再往里面塞箭头（会和楼梯的 ▲▼ 打架）。
      const dw = TILE * 0.44, dh = TILE * 0.56;
      const x = px + (TILE - dw) / 2, y = py + TILE * 0.32;
      ctx.fillStyle = 'rgba(10,8,6,0.72)';
      ctx.beginPath();
      ctx.moveTo(x, y + dh);
      ctx.lineTo(x, y + dh * 0.32);
      ctx.quadraticCurveTo(x + dw / 2, y - dh * 0.2, x + dw, y + dh * 0.32);
      ctx.lineTo(x + dw, y + dh);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,200,126,0.55)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,214,150,0.5)';
      ctx.fillRect(px + TILE * 0.485, y + dh * 0.3, Math.max(1, TILE * 0.035), dh * 0.64);
      // 门框两柱：比门缝暗一档，让「门开着一条缝」这件事有实体
      ctx.fillStyle = 'rgba(255,196,110,0.22)';
      ctx.fillRect(x - 1.2, y + dh * 0.32, 1.2, dh * 0.68);
      ctx.fillRect(x + dw, y + dh * 0.32, 1.2, dh * 0.68);
      return;
    }
    // 三级台阶
    ctx.fillStyle = up ? 'rgba(140,210,255,0.2)' : 'rgba(255,196,107,0.18)';
    for (let i = 0; i < 3; i++) {
      const w = TILE * (0.62 - i * 0.14);
      ctx.fillRect(px + (TILE - w) / 2, py + TILE * (0.34 + i * 0.16), w, TILE * 0.08);
    }
    ctx.fillStyle = up ? 'rgba(160,220,255,0.95)' : 'rgba(255,200,120,0.95)';
    ctx.font = `${Math.floor(TILE * 0.3)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(up ? '▲' : '▼', px + TILE * 0.5, py + TILE * 0.2);
  }

  // 钥匙（2026-12-11 用户「红钥匙在地图上的图标还是没变」）。
  // 病根：渲染层对 'L' 硬编码了 `🗝️`，而 data.js 在 12-08 早把 emoji 改成了 🔑
  // —— **数据改了、渲染没跟上**，地图上那把一直是黑铜色旧钥匙；emoji 本身也染不成红。
  // 现在两把钥匙都画矢量（与宝石 / 盾谱同一套思路：颜色和形状自己会说话）：
  // 同一个造型、只差配色，玩家一眼读出「同一种东西的两个颜色」。
  function drawKey(px, py, bob, red) {
    const hi = red ? '#ffc2c2' : '#ffe9b8';
    const mid = red ? '#e04b4b' : '#e8c46a';
    const lo = red ? '#5e1010' : '#6a4a08';
    const L = TILE * 0.33;
    ctx.save();
    ctx.translate(px + TILE * 0.5, py + TILE * 0.5 + bob);
    // -38°：环落左上、齿朝右下，读起来像真钥匙；-45° 会让齿竖成一根旗杆
    ctx.rotate(-Math.PI * 0.21);
    ctx.lineCap = 'round';
    // 杆：暗底压一圈，再压一道亮面，30px 格上仍有实体感
    ctx.strokeStyle = lo;
    ctx.lineWidth = TILE * 0.085;
    ctx.beginPath(); ctx.moveTo(-L * 0.28, 0); ctx.lineTo(L * 0.62, 0); ctx.stroke();
    ctx.strokeStyle = mid;
    ctx.lineWidth = TILE * 0.052;
    ctx.beginPath(); ctx.moveTo(-L * 0.26, -TILE * 0.009); ctx.lineTo(L * 0.59, -TILE * 0.009); ctx.stroke();
    // 钥匙环（比杆粗一档：一眼先看到"环"，确认这是钥匙而不是钉子）
    ctx.strokeStyle = lo;
    ctx.lineWidth = TILE * 0.078;
    ctx.beginPath(); ctx.arc(-L * 0.44, 0, TILE * 0.118, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = mid;
    ctx.lineWidth = TILE * 0.05;
    ctx.beginPath(); ctx.arc(-L * 0.44, 0, TILE * 0.118, 0, Math.PI * 2); ctx.stroke();
    // 左上受光：只勾一段弧，不整圈发亮（整圈会读成「一个环」，不是钥匙）
    ctx.strokeStyle = hi;
    ctx.lineWidth = TILE * 0.022;
    ctx.beginPath(); ctx.arc(-L * 0.44, 0, TILE * 0.118, Math.PI * 1.10, Math.PI * 1.92); ctx.stroke();
    // 齿：两条，长短错开；都从杆心往外长，旋转后不会压到邻格
    ctx.strokeStyle = lo;
    ctx.lineWidth = TILE * 0.052;
    ctx.beginPath();
    ctx.moveTo(L * 0.36, 0); ctx.lineTo(L * 0.36, TILE * 0.13);
    ctx.moveTo(L * 0.58, 0); ctx.lineTo(L * 0.58, TILE * 0.16);
    ctx.stroke();
    ctx.restore();
  }

  function drawItem(ch, px, py, t) {
    const it = D.items[ch];
    const bob = Math.sin(t / 520 + px * 0.07 + py * 0.05) * TILE * 0.035;
    groundShadow(px, py, TILE * 0.24, 0.32);
    // 2026-11-20：去掉道具格的底色圆盘（用户反馈「很多 buff 道具外有一圈，很丑」）——
    // 圆盘不画，但**一层没有边界的颜色雾**要留：暗棋盘上 emoji 只有 0.56 格，
    // 先被看见、再被认出。雾没有轮廓，不会读成「圈」。
    // 2026-12-04：红/蓝宝石与盾谱不再用 emoji——🔴/🔵 是「一个红圈」，📖 在 46px 下糊成一页纸；
    // 改画有切面的宝石与带盾徽的书，颜色和形状自己会说话。
    if (ch === 'f') { drawGem(px, py, bob, t, '#ffb3b3', '#d83a3a', '#6e1010', 'rgba(255,70,70,0.20)'); return; }
    if (ch === 'l') { drawGem(px, py, bob, t, '#cfe6ff', '#3a6fd8', '#102a6e', 'rgba(80,140,255,0.20)'); return; }
    if (ch === 'j') { drawBook(px, py, bob, false); return; }
    if (ch === 'v') { drawBook(px, py, bob, true); return; }
    // 两把钥匙：同一个造型，金黄 / 玫红。雾也跟着换色，暗地板上先被看见再被认出。
    if (ch === 'k' || ch === 'L') {
      itemHaze(px, py, ch === 'L' ? 'rgba(255,70,70,0.22)' : 'rgba(255,214,120,0.15)');
      drawKey(px, py, bob, ch === 'L');
      return;
    }
    const isRelic = it && it.type === 'relic';
    if (it && it.type === 'hp') itemHaze(px, py, 'rgba(255,96,84,0.16)');   // 回血＝红雾（原来是绿雾，与红瓶打架）
    else if (it && (it.type === 'atk' || it.type === 'both')) itemHaze(px, py, 'rgba(255,120,110,0.14)');
    else if (it && it.type === 'def') itemHaze(px, py, 'rgba(120,180,255,0.14)');
    else if (ch === 'k' || ch === 'L' || (it && it.type === 'key')) itemHaze(px, py, 'rgba(255,214,120,0.15)');
    else if (ch === '$' || (it && it.type === 'gold')) itemHaze(px, py, 'rgba(255,200,90,0.14)');
    else if (isRelic) itemHaze(px, py, 'rgba(255,210,120,0.16)');
    else if (it && it.type === 'story') itemHaze(px, py, 'rgba(220,210,180,0.12)');
    // 钥匙在上面已经走矢量分支（drawKey），这里不再兜 emoji —— 那段 '🗝️' 正是
    // 「红钥匙一直是黑钥匙」的病根，别再写回来。
    // 三档血瓶都走同一只矢量瓶（2026-12-12）：p 以前是 🧪（渲染成蓝绿试管）、h 是 🍶 白瓶，
    // 三只不同色的瓶子把「加血＝红」这句直觉打散了。形状一致、颜色一致，只靠大小与饰带分档。
    if (ch === 'p' || ch === 'P' || ch === 'h') { drawPotion(px, py, bob, ch); return; }
    drawEmoji(ch === '$' ? '💰' : it ? it.emoji : '❓', px, py + bob, isRelic ? 0.62 : 0.58);
    if (isRelic) {
      // 遗物：外圈金环，一眼可辨
      ctx.strokeStyle = 'rgba(255,225,150,0.5)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(px + TILE / 2, py + TILE / 2 + bob, TILE * 0.34, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // 数值徽记（2026-12-11 修：用户「买了窥视之镜之后很多怪物看不到图标了，直接消失不见，
  // 尤其是那些无伤的怪物」）。
  // 旧版给每个数字垫一块不透明黑牌，牌面按 48px 格写的（w=文字+6、h=9+5=14）——
  // 棋盘 2026-11-30 改成 13×13 / 9×15 之后格子只有 30px 上下，那块牌变成**近半格**，
  // 怪物的头身正好在牌后面 ⇒ 视觉上「怪没了，只剩一个标签」，「无伤」两字绿牌最扎眼。
  // 现在不铺底牌，字收到格子**右下角**、随格宽缩到 0.24 格，先用暗色描边压一圈再填色：
  // 数字读得清，怪物的轮廓、亮边和眼睛都还在（远看仍是「一只怪 + 一个数」）。
  function drawBadge(px, py, text, color) {
    const fs = Math.max(8, Math.min(13, Math.round(TILE * 0.3)));
    ctx.font = `700 ${fs}px "Microsoft YaHei",sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    const tx = px + TILE - 1.5;
    const ty = py + TILE - 1.5;
    // 描边：暗地板与近黑剪影上都靠这一圈把字托出来（不靠底色遮住怪物）
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, Math.round(fs * 0.26));
    ctx.strokeStyle = 'rgba(4,6,10,0.92)';
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = color;
    ctx.fillText(text, tx, ty);
  }

  // ---------- 小怪剪影库 v2（美术管线介入，2026-11-17）----------
  // 旧版整格 emoji（🦇🦠💀…）与全局 Noir Silhouette 画风严重打架——彩色系统贴纸
  // 贴在暗色剪影世界里，观感廉价。新版按风格圣经 §3（三层结构 + 单焦点）逐只手工造型：
  //   ① 剪影层：近黑形状，远看一整块；② 亮边：kind 族色（兽=琥珀/亡=霜蓝/构=石灰/异=苔绿）
  //   右上 45° 勾边；③ 焦点层：1–2 粒亮瞳或单点发光部件。
  // 形状语言对齐 portraits.js 八角色（圆=亲和/方=稳固/三角=危险），48px 下必须两两可辨。
  // ghost 烛（G）同属此库。未被收录的怪字符走 emoji 兜底（测试注入的怪不炸渲染）。
  const MINION_INK = '#0a0d14';
  // 本体明暗三停（2026-11-30 美术加练「图标不够精美」）：
  // 之前整只平涂成一色近黑，30px 格上就是一块没有厚度的死黑——形状对，但不"立"。
  // 改成竖直三停：顶部受光 → 中段 → 底部沉暗，亮度差 3.6 倍，缩略时读得出体积。
  // 三档全部满足 minion-check 的近黑掩膜口径（r+g+b < 130），IoU 判据不受影响。
  const MINION_BODY_BOARD = ['#1a2030', '#0d1220', '#06090e'];
  const MINION_BODY_ICON  = ['#1e2636', '#161d2b', '#0b0f18'];
  // 剪影分层状态：
  //   minionRim   —— 正在画「亮边底版」那一遍。这一遍只贡献轮廓，不许画眼睛/灯芯/余烬，
  //                  否则那些亮件会被偏移复制一份，在本体之外留下重影（旧版眼睛柔光就有这毛病）。
  //   minionBlink —— 0..1 眨眼强度，eyes()/eyeSocket() 读它把瞳孔压成一条缝。
  let minionRim = false, minionBlink = 0;
  const MINION_KIND_COLOR = {
    '兽': ['#ffb06e', 'rgba(255,176,110,'],   // 琥珀
    '亡': ['#8cc8ff', 'rgba(140,200,255,'],   // 霜蓝
    '构': ['#b0b8c8', 'rgba(176,184,200,'],   // 石灰
    '异': ['#96dc96', 'rgba(150,220,150,'],   // 苔绿
    '魂': ['#9fd8ff', 'rgba(159,216,255,'],   // 魂蓝（烛）
  };
  // 后半塔（第 7 层起）的「深色变体」：**同色相、压明度、提饱和**，不是第六族色。
  // 为什么这么做（2026-11-24）：族色是威胁类型编码（兽/亡/构/异/魂），加新色相会把编码搅乱；
  // 但后半塔的怪和前半塔同族同色时，玩家在棋盘上分不出「这只是第 3 层的骷髅，还是第 10 层的」。
  // 只压明度（不提色相），就多出一档「这一只更靠后」的读数，族色仍然是那一个色相。
  // 2026-12-04：脚环已删——玩家把它读成「护盾/选中」，不是「更硬」。
  const MINION_KIND_COLOR_DEEP = {
    '兽': ['#e08a45', 'rgba(224,138,69,'],
    '亡': ['#6fa6d8', 'rgba(111,166,216,'],
    '构': ['#8e97a8', 'rgba(142,151,168,'],
    '异': ['#6fbd78', 'rgba(111,189,120,'],
    '魂': ['#7fb6d8', 'rgba(127,182,216,'],
  };
  // 造型约定：f(ctx, s, light) 以格中心为原点、s=TILE/48 缩放；y 向下为正，
  // 身体大致落在 y∈[-14,12]。每只一个「一眼特征」，禁堆零件。
  // noRim: true 的造型以描边为主（rim 底版会重影），由 drawMinion 跳过亮边层。
  const MINION_ART = {
    A: { c: '兽', f: batShape, idle: ['flutter', 'hop'] },   // 蝙蝠：双翼三角
    B: { c: '异', f: slimeShape },        // 史莱姆：半圆水滴
    C: { c: '亡', f: skullShape },        // 骷髅兵：圆颅
    D: { c: '亡', f: zombieShape },       // 僵尸：方肩歪头
    E: { c: '构', f: gargoyleShape },     // 石像鬼：蹲兽方翼
    W: { c: '亡', f: wraithShape, idle: ['drift', 'flicker'] },   // 怨灵：波浪下摆
    F: { c: '兽', f: wolfShape },         // 狼人：立耳尖吻
    H: { c: '亡', f: captainShape },      // 骷髅队长：颅+盔缨
    V: { c: '亡', f: vampireShape },      // 吸血鬼：立领披风
    I: { c: '兽', f: houndShape },        // 锈犬：低身猎犬
    R: { c: '亡', f: lanternMonkShape },  // 提灯僧：灯钩僧身
    '1': { c: '构', f: shieldShape, idle: ['shudder', 'sink'] },   // 空甲：立盾
    '2': { c: '异', f: wormShape, noRim: true, idle: ['crawl', 'squash'] },   // 锁虫：环节弓身
    '3': { c: '魂', f: facelessShape, idle: ['drift'] },   // 无面者：垂纱直影
    '4': { c: '亡', f: priestShape },     // 灰烬祭司：尖帽长袍
    '5': { c: '兽', f: rustKingShape },   // 锈王：宽体 + 王冠
    '6': { c: '构', f: wardenShape, idle: ['shudder', 'sink'] },   // 守名人：巨碑方身
    // 三座齿塔的住户（2026-11-28 主题轮）：每只一个母题零件，别堆细节
    t: { c: '兽', f: ratShape },          // 锈鼠：低身大耳长尾
    // 锈塔后段的同族强化种（2026-12-12 路 A）：位图各有一张，这里只决定「没位图时的回退轮廓」
    '0': { c: '兽', f: ratShape },        // 噬铁鼠：同族，靠体量档 + 铁牙位图分开
    '~': { c: '异', f: swarfShape, idle: ['crawl', 'squash'] },   // 锯屑虫：粗一环的刨花虫
    i: { c: '异', f: swarfShape, idle: ['crawl', 'squash'] },   // 铁屑虫：三段刨花串成的 S
    z: { c: '构', f: gearToothShape, idle: ['shudder', 'hop'] },   // 咬齿：崩下来的齿，下缘一排咬口
    e: { c: '异', f: mothShape, idle: ['flutter'] },   // 灰蛾：两片垂翅
    q: { c: '构', f: huskShape, idle: ['shudder', 'sink'] },   // 炉壳：塌炉膛带烟囱口
    w: { c: '构', f: pendulumShape, idle: ['swing'] },   // 摆锤：吊杆 + 偏一侧的锤
    g: { c: '亡', f: ravenShape, idle: ['tilt', 'hop'] },   // 停摆鸦：回头看的鸟
    G: { c: '魂', f: candleShape, idle: ['flicker'] },   // 精灵：悬浮冷光灵（ghost 不画瞳）
    // 2026-12-03 五种角色的新怪：同类共享轮廓、用族色区分。
    // 加防系（堆过它的攻就少挨）：分两形——**甲虫**是拱背的壳，**石像**（solid）是蹲坐的石头。
    // 2026-12-04 分开：钟壳（甲虫）与齿轮人（石像）在 9 层同屏，同形同族色而决策相反。
    // 甲虫（加防）：钟壳 / 刻痕兽共用一副拱背壳；齿塔那两只各有母题形（炉壳 huskShape / 咬铁 gearToothShape）
    '[': { c: '构', f: shellShape, idle: ['shudder', 'sink'] },
    '+': { c: '兽', f: shellShape },   // 刻痕兽：数据是甲虫（血 584 / 防 30，堆防到 81 就零伤），原先借了拳手的兽形
    // 石像：锈壳 / 灰壳 / 齿轮人 / 石俑
    '{': { c: '构', f: idolShape, idle: ['shudder', 'sink'] },
    ':': { c: '构', f: idolShape, idle: ['shudder', 'sink'] },
    '^': { c: '构', f: idolShape, idle: ['shudder', 'sink'] },
    '%': { c: '构', f: idolShape, idle: ['shudder', 'sink'] },
    // 僧系（无视防御，只能加攻速杀）：灰烬僧 / 钟妖僧 / 香灰僧
    ',': { c: '亡', f: monkShape, idle: ['drift'] },
    ']': { c: '亡', f: monkShape, idle: ['drift'] },
    '-': { c: '亡', f: monkShape, idle: ['drift'] },
    // 兽系（血厚，连击，硬打亏）：锈牙 / 炉爪 / 发条犬 / 碑犬
    '}': { c: '兽', f: beastShape },
    ';': { c: '异', f: beastShape },
    _: { c: '构', f: beastShape },
    '=': { c: '兽', f: beastShape },
    // 蜂（一回合解决）：铁蜂
    '`': { c: '异', f: waspShape, idle: ['flutter'] },
    // 锁鼠沿用锈鼠的轮廓——它本来就是同一族
    '*': { c: '兽', f: ratShape },
    // 2026-12-13 第二刀的同族强化种（换塔/换层时换脸）：位图各一张，这里只定没图时的回退轮廓
    ')': { c: '构', f: gearToothShape, idle: ['shudder', 'hop'] },   // 锈螯：咬铁的强化种
    '(': { c: '亡', f: monkShape, idle: ['drift'] },                  // 哑钟僧：钟妖僧的无名塔版
    '±': { c: '构', f: idolShape, idle: ['shudder', 'sink'] },        // 铁轮俑：齿轮人的无名塔版
    '§': { c: '构', f: beastShape },                                  // 断簧犬：发条犬的无名塔版
  };
  function batShape(c, s, L) {
    c.beginPath();
    c.moveTo(0, 2);                       // 身体中缝
    c.quadraticCurveTo(-2 * s, -2 * s, -4 * s, -6 * s);
    c.quadraticCurveTo(-11 * s, -9 * s, -15 * s, -4 * s);   // 左翼上缘
    c.quadraticCurveTo(-12 * s, -1 * s, -13 * s, 3 * s);
    c.quadraticCurveTo(-10 * s, 5 * s, -7.5 * s, 2.5 * s);  // 左翼破口
    c.quadraticCurveTo(-5 * s, 6 * s, -2.5 * s, 5 * s);
    c.quadraticCurveTo(0, 7 * s, 2.5 * s, 5 * s);           // 下缘波浪
    c.quadraticCurveTo(5 * s, 6 * s, 7.5 * s, 2.5 * s);
    c.quadraticCurveTo(10 * s, 5 * s, 13 * s, 3 * s);
    c.quadraticCurveTo(12 * s, -1 * s, 15 * s, -4 * s);     // 右翼上缘
    c.quadraticCurveTo(11 * s, -9 * s, 4 * s, -6 * s);
    c.quadraticCurveTo(2 * s, -2 * s, 0, 2);
    c.closePath(); c.fill();
    eyes(c, -2.6, 2.6, -3.4, 1.35, L);
    // 左耳尖（非对称锚点）
    c.strokeStyle = L[1] + '0.7)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(-1.5 * s, -6.5 * s); c.lineTo(-3 * s, -10 * s); c.stroke();
  }
  function slimeShape(c, s, L) {
    // 软体：半圆顶 + 两侧滴落 + 底缘三滴（"在流"是它的形状语言，不是装饰）
    blob(c, s, L, 11, 8.5);
    c.beginPath();
    c.moveTo(-9.5 * s, 7.5 * s); c.quadraticCurveTo(-12 * s, 10 * s, -10.5 * s, 12.5 * s);
    c.quadraticCurveTo(-8.6 * s, 11 * s, -8 * s, 8.5 * s); c.closePath(); c.fill();
    c.beginPath();
    c.moveTo(6.5 * s, 8 * s); c.quadraticCurveTo(5.6 * s, 12 * s, 7.6 * s, 12.6 * s);
    c.quadraticCurveTo(9 * s, 10.5 * s, 8.6 * s, 8 * s); c.closePath(); c.fill();
    // 两粒眼 + 一条嘴缝：软体也要有脸，不然只是块石头
    eyes(c, -3.4, 3.4, -1.2, 1.5, L);
    c.strokeStyle = 'rgba(0,0,0,0.7)';
    c.lineWidth = 1.4 * s;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-3 * s, 4.2 * s); c.quadraticCurveTo(0, 6.2 * s, 3 * s, 4.2 * s);
    c.stroke();
  }
  function skullShape(c, s, L) {
    c.beginPath();
    c.arc(0, -2.5 * s, 8 * s, Math.PI * 0.95, Math.PI * 0.05, false);  // 颅顶
    c.quadraticCurveTo(8.6 * s, 2.5 * s, 5 * s, 4 * s);                // 右颊
    c.lineTo(4.2 * s, 8 * s); c.lineTo(1.8 * s, 8 * s); c.lineTo(1.8 * s, 5.5 * s);
    c.lineTo(-1.8 * s, 5.5 * s); c.lineTo(-1.8 * s, 8 * s); c.lineTo(-4.2 * s, 8 * s); // 齿列
    c.lineTo(-5 * s, 4 * s);
    c.quadraticCurveTo(-8.6 * s, 2.5 * s, -8 * s, -2.5 * s);
    c.closePath(); c.fill();
    eyeSocket(c, s, -3.6, -2.5, 2.5, 2.9, L);
    eyeSocket(c, s, 3.6, -2.5, 2.5, 2.9, L);
    noseDot(c, s, L);
  }
  function zombieShape(c, s, L) {
    // 歪头 + 两只前伸的手 + 拖在后面的一条腿（非对称锚点都在左边）
    c.save(); c.rotate(-0.13);
    c.fillRect(-8.5 * s, -3 * s, 17 * s, 13 * s);   // 方肩躯干
    c.restore();
    roundBlob(c, s, -3.4 * s, -9.5 * s, 5.4 * s, 5 * s, -0.13);
    // 双臂前伸（一高一低）：僵尸的招牌姿势，比任何细节都先被读到
    c.save(); c.rotate(0.16);
    // 双臂贴近成一块（2026-11-30）：原先是两条相距 1.4 单位的横条，rim 会把每条的上缘+下缘
    // 都勾亮，128px 图标上读成"抱着一块发光板"。缝隙压到 0.2，rim 只勾外廓，手还是两只。
    c.fillRect(4 * s, -4.2 * s, 11.5 * s, 3.4 * s);
    c.fillRect(4.6 * s, -0.6 * s, 10.5 * s, 3.4 * s);
    c.restore();
    // 前腿直立、后腿拖成一截破布
    c.fillRect(-3.5 * s, 9 * s, 4 * s, 5.5 * s);
    c.beginPath();
    c.moveTo(-7.5 * s, 9.5 * s); c.lineTo(-11 * s, 13.5 * s);
    c.lineTo(-8.5 * s, 14.2 * s); c.lineTo(-4.5 * s, 10.5 * s); c.closePath(); c.fill();
    // 眼窝：长在歪头（头心 -3.4,-9.5）上，挖洞再点光
    eyeSocket(c, s, -5.2, -10, 1.4, 1.6, L);
    eyeSocket(c, s, -1.4, -9.2, 1.4, 1.6, L);
  }
  function gargoyleShape(c, s, L) {
    // 蹲姿：宽方底座 + 小头 + 折角翼
    c.fillRect(-11 * s, 2 * s, 22 * s, 9 * s);
    c.beginPath();
    c.moveTo(-11 * s, 3 * s);
    c.lineTo(-15 * s, -7 * s); c.lineTo(-7 * s, -2 * s);   // 左折翼
    c.lineTo(0, -6 * s);
    c.lineTo(7 * s, -2 * s);
    c.lineTo(15 * s, -7 * s); c.lineTo(11 * s, 3 * s);     // 右折翼
    c.closePath(); c.fill();
    roundBlob(c, s, 0, -8.5 * s, 4.6 * s, 3.6 * s, 0);
    // 单角
    c.beginPath(); c.moveTo(0, -12 * s); c.lineTo(2.2 * s, -16 * s); c.lineTo(3.4 * s, -11.5 * s); c.closePath(); c.fill();
    eyes(c, -1.7, 1.7, -9, 1.1, L);
  }
  function wraithShape(c, s, L) {
    c.beginPath();
    c.moveTo(-8 * s, 10 * s);
    c.quadraticCurveTo(-9.5 * s, -2 * s, -6 * s, -9 * s);
    c.arc(0, -9 * s, 6 * s, Math.PI, 0, false);
    c.quadraticCurveTo(9.5 * s, -2 * s, 8 * s, 10 * s);
    c.quadraticCurveTo(5.5 * s, 7 * s, 3.5 * s, 10.5 * s);   // 波浪下摆
    c.quadraticCurveTo(1.5 * s, 7 * s, 0, 10.5 * s);
    c.quadraticCurveTo(-1.5 * s, 7 * s, -3.5 * s, 10.5 * s);
    c.quadraticCurveTo(-5.5 * s, 7 * s, -8 * s, 10 * s);
    c.closePath(); c.fill();
    eyes(c, -2.1, 2.1, -9.5, 1.2, L);
  }
  function wolfShape(c, s, L) {
    // 正面立耳狼头
    c.beginPath();
    c.moveTo(-7 * s, 8 * s);
    c.lineTo(-8.5 * s, -2 * s);
    c.lineTo(-9.5 * s, -13 * s); c.lineTo(-4 * s, -7.5 * s);   // 左立耳
    c.quadraticCurveTo(0, -9.5 * s, 4 * s, -7.5 * s);
    c.lineTo(9.5 * s, -13 * s); c.lineTo(8.5 * s, -2 * s);     // 右立耳
    c.lineTo(7 * s, 8 * s);
    c.closePath(); c.fill();
    eyes(c, -3.2, 3.2, -4.5, 1.3, L);
    noseDot(c, s, L);
  }
  function captainShape(c, s, L) {
    skullCap(c, s, L);
    // 盔冠 + 肩甲（v3）：原来是"族色小撮毛"，画在剪影之外、又不是墨色 ——
    // 32px 下骷髅兵与队长近黑剪影 IoU **0.95**、48px 0.99：两者数值完全不同（队长是精英），
    // 玩家在图鉴格与棋盘上却分不出。圣经 §1「任何角色先过纯黑形状测试」、
    // §3.5「每处细节必须改变轮廓才算数」——族色毛不算数。改成两处**轮廓级**差异：
    // 墨色三尖羽冠（头顶变高变破）+ 方肩甲（体宽出一圈），32px 也读得出"这只更壮"。
    c.fillStyle = bodyPaint();                   // 羽冠 + 肩甲跟身体同一档明暗（纯墨色会在渐变身上留两块补丁）
    c.beginPath();
    c.moveTo(-4.6 * s, -8.4 * s);
    c.lineTo(-5.6 * s, -14.2 * s);               // 左羽尖
    c.lineTo(-2.2 * s, -12.4 * s);
    c.lineTo(0, -17.8 * s);                      // 中羽尖（最高，仍在格里）
    c.lineTo(2.2 * s, -12.4 * s);
    c.lineTo(5.6 * s, -14.2 * s);                // 右羽尖
    c.lineTo(4.6 * s, -8.4 * s);
    c.closePath(); c.fill();
    c.beginPath();                                // 左肩甲
    c.moveTo(-11.2 * s, 3.2 * s); c.lineTo(-11.2 * s, 7.4 * s);
    c.lineTo(-4.6 * s, 7.4 * s); c.lineTo(-4.6 * s, 3.2 * s);
    c.closePath(); c.fill();
    c.beginPath();                                // 右肩甲
    c.moveTo(11.2 * s, 3.2 * s); c.lineTo(11.2 * s, 7.4 * s);
    c.lineTo(4.6 * s, 7.4 * s); c.lineTo(4.6 * s, 3.2 * s);
    c.closePath(); c.fill();
    eyeSocket(c, s, -3.4, -2.5, 2.2, 2.6, L);
    eyeSocket(c, s, 3.4, -2.5, 2.2, 2.6, L);
  }
  function vampireShape(c, s, L) {
    // 高立领披风剪影：领尖高过头，人脸凹在领口中
    c.beginPath();
    c.moveTo(-13.5 * s, 11 * s);
    c.quadraticCurveTo(-13 * s, -4 * s, -10.5 * s, -12 * s);
    c.lineTo(-7 * s, -14.5 * s);                                // 左领尖
    c.quadraticCurveTo(-5 * s, -10 * s, -3.5 * s, -8.5 * s);
    c.quadraticCurveTo(0, -11.5 * s, 3.5 * s, -8.5 * s);
    c.lineTo(7 * s, -14.5 * s);                                 // 右领尖
    c.quadraticCurveTo(10.5 * s, -12 * s, 13.5 * s, -4 * s);
    c.lineTo(13.5 * s, 11 * s);
    c.closePath(); c.fill();
    eyes(c, -2.4, 2.4, -6.5, 1.2, L);
  }
  function houndShape(c, s, L) {
    // 低身猎犬：横长体 + 立耳 + 前探吻
    c.save(); c.rotate(-0.06);
    c.beginPath();
    c.ellipse(0, 1.5 * s, 12 * s, 6.5 * s, 0, 0, Math.PI * 2); c.fill();
    c.restore();
    roundBlob(c, s, -6.5 * s, -5.5 * s, 5 * s, 4.2 * s, 0);     // 头
    c.beginPath(); c.moveTo(-10.5 * s, -6 * s); c.lineTo(-14.5 * s, -9 * s); c.lineTo(-10.5 * s, -10.5 * s); c.closePath(); c.fill(); // 吻
    c.beginPath(); c.moveTo(-4.5 * s, -8 * s); c.lineTo(-3 * s, -12.5 * s); c.lineTo(-0.5 * s, -8.5 * s); c.closePath(); c.fill();   // 耳
    eyes(c, -8.4, -4.6, -6.4, 1.05, L);
  }
  function lanternMonkShape(c, s, L) {
    // 僧袍 + 提灯。2026-11-24：32px 下与「灰烬祭司」（同族、同为宽摆长袍）撞到 IoU 0.83，
    // 两只都靠「宽底 + 圆头」读形。这里把区分点做成**轮廓级**：
    //   ① 袍摆收窄成直筒（祭司是 A 字铺开）；
    //   ② 灯放大成一整块挂在身侧、伸出轮廓外（祭司的尖帽在上方，侧向没有凸出）。
    c.beginPath();
    c.moveTo(-6 * s, 12 * s);
    c.quadraticCurveTo(-6.6 * s, -3 * s, -5 * s, -11 * s);
    c.arc(0, -11 * s, 5 * s, Math.PI, 0, false);
    c.quadraticCurveTo(6.6 * s, -3 * s, 6 * s, 12 * s);
    c.closePath(); c.fill();
    // 灯：钩线 + 大灯体（唯一横向凸出物）
    c.strokeStyle = L[1] + '0.8)';
    c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(5.5 * s, -8 * s); c.quadraticCurveTo(10 * s, -7 * s, 11.5 * s, -4 * s); c.stroke();
    c.fillStyle = L[1] + '0.95)';
    roundRectPath(c, 9.4 * s, -4.2 * s, 7 * s, 8 * s, 1.8 * s); c.fill();
    if (!minionRim) {                       // 灯芯是焦点层，底版层不复制（否则本体会套一圈偏移的亮框）
      c.fillStyle = 'rgba(255,240,200,0.95)';
      c.fillRect(10.8 * s, -2.6 * s, 4.2 * s, 4.6 * s);
    }
    eyes(c, -1.8, 1.8, -12, 1.05, L);
  }
  function shieldShape(c, s, L) {
    // 立起的塔盾：盾面一道竖亮缝（眼睛位），盾缘亮边
    c.beginPath();
    c.moveTo(-9 * s, -12 * s);
    c.lineTo(9 * s, -12 * s);
    c.quadraticCurveTo(11.5 * s, 2 * s, 0, 13 * s);
    c.quadraticCurveTo(-11.5 * s, 2 * s, -9 * s, -12 * s);
    c.closePath(); c.fill();
    // 横箍两道（结构，不算装饰零件——这是盾的语言）
    c.strokeStyle = L[1] + '0.5)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-8.2 * s, -4 * s); c.lineTo(8.2 * s, -4 * s);
    c.moveTo(-6.5 * s, 3 * s); c.lineTo(6.5 * s, 3 * s);
    c.stroke();
    // 竖缝亮瞳
    if (!minionRim) {
      c.fillStyle = L[1] + '1)';
      roundRectPath(c, -1.1 * s, -8 * s, 2.2 * s, 7 * s, 1.1 * s); c.fill();
    }
  }
  function wormShape(c, s, L) {
    // 弓身环节虫：三段弧体，头端一点绿光
    c.lineCap = 'round';
    c.strokeStyle = bodyPaint();           // 主体是描边不是填充——渐变也要盖到它，否则这只永远是平的黑管子
    c.lineWidth = 7.5 * s;
    c.beginPath();
    c.moveTo(-11 * s, 7 * s);
    c.quadraticCurveTo(-4 * s, -9 * s, 3 * s, -3 * s);
    c.quadraticCurveTo(8 * s, 1 * s, 12 * s, -4 * s);
    c.stroke();
    if (minionRim) return;                 // 环节/头点都是焦点层
    // 环节亮边：沿背脊三条短弧
    c.strokeStyle = L[1] + '0.65)';
    c.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.arc((-5 + i * 5.5) * s, (1.5 - i * 3.2) * s, 4.5 * s, Math.PI * 1.15, Math.PI * 1.75);
      c.stroke();
    }
    // 头部亮点
    c.fillStyle = L[1] + '1)';
    c.beginPath(); c.arc(12 * s, -4 * s, 2 * s, 0, Math.PI * 2); c.fill();
  }
  function facelessShape(c, s, L) {
    // 无面者：细长直影 + 垂纱白纹（脸的位置一道竖缝，不画瞳）
    c.beginPath();
    c.moveTo(-7 * s, 12 * s);
    c.quadraticCurveTo(-7.5 * s, -6 * s, -4 * s, -12 * s);
    c.arc(0, -12 * s, 4 * s, Math.PI, 0, false);
    c.quadraticCurveTo(7.5 * s, -6 * s, 7 * s, 12 * s);
    c.closePath(); c.fill();
    if (minionRim) return;                 // 竖缝/纱纹是焦点层
    c.strokeStyle = L[1] + '0.85)';
    c.lineWidth = 1.3;
    c.beginPath(); c.moveTo(0, -9 * s); c.lineTo(0, -2 * s); c.stroke();
    // 垂纱两道浅纹
    c.strokeStyle = L[1] + '0.3)';
    c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(-3.2 * s, -7 * s); c.lineTo(-3.2 * s, 4 * s);
    c.moveTo(3.2 * s, -7 * s); c.lineTo(3.2 * s, 4 * s);
    c.stroke();
  }
  function priestShape(c, s, L) {
    // 尖帽长袍祭司：A 字铺开的袍摆 + 高尖帽（与提灯僧的直筒袍/侧挂灯正相反）
    c.beginPath();
    c.moveTo(-10 * s, 12 * s);
    c.quadraticCurveTo(-10.5 * s, -2 * s, -5.5 * s, -8.5 * s);
    c.lineTo(-5.5 * s, -11.5 * s);
    c.quadraticCurveTo(-2 * s, -14 * s, 1.5 * s, -17.5 * s);   // 帽尖右弯
    c.lineTo(2.5 * s, -13.5 * s);
    c.lineTo(5.5 * s, -11.5 * s);
    c.lineTo(5.5 * s, -8.5 * s);
    c.quadraticCurveTo(10.5 * s, -2 * s, 10 * s, 12 * s);
    c.closePath(); c.fill();
    // 帽檐亮边
    c.strokeStyle = L[1] + '0.6)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(-6.2 * s, -11.2 * s); c.lineTo(6.2 * s, -11.2 * s); c.stroke();
    // 胸前余烬（单焦点）
    if (!minionRim) {
      c.fillStyle = L[1] + '0.95)';
      c.beginPath(); c.arc(0, -1 * s, 1.7 * s, 0, Math.PI * 2); c.fill();
    }
  }
  function rustKingShape(c, s, L) {
    // 宽体王：矮胖身形 + 三尖锈冠（光色实心，冠是唯一亮部 + 眼）
    c.beginPath();
    c.moveTo(-11 * s, 11 * s);
    c.quadraticCurveTo(-12.5 * s, -6 * s, -7 * s, -11 * s);
    c.quadraticCurveTo(0, -14 * s, 7 * s, -11 * s);
    c.quadraticCurveTo(12.5 * s, -6 * s, 11 * s, 11 * s);
    c.closePath(); c.fill();
    crown(c, s, L, 5.5, -12, -15.5);
    eyes(c, -3, 3, -7.5, 1.3, L);
  }
  function wardenShape(c, s, L) {
    // 巨碑守卫：整块方碑 + 顶部两粒横距很宽的亮瞳 + 碑面裂纹
    c.fillRect(-10 * s, -13 * s, 20 * s, 24 * s);
    // 顶部削角
    c.beginPath();
    c.moveTo(-10 * s, -13 * s); c.lineTo(-6.5 * s, -16.5 * s); c.lineTo(6.5 * s, -16.5 * s); c.lineTo(10 * s, -13 * s);
    c.closePath(); c.fill();
    // 碑面裂纹（暗缝，让石头有岁数）
    if (minionRim) return;                 // 裂纹是内部细节，底版层不复制
    c.strokeStyle = 'rgba(0,0,0,0.55)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(-4 * s, -8 * s); c.lineTo(-1.5 * s, -3 * s); c.lineTo(-3.5 * s, 2 * s);
    c.stroke();
    eyes(c, -3.8, 3.8, -10.5, 1.3, L);
  }
  // ---------- 齿塔的住户（2026-11-28 主题轮） ----------
  // 每只只留一个读点：锈鼠的尾巴、铁屑虫的节、咬齿的咬口、灰蛾的垂翅、
  // 炉壳的烟囱口、摆锤的偏锤、鸦的回头。造型坐标仍守 [x∈-14,14, y∈-14,12]。
  function ratShape(c, s, L) {
    c.beginPath();
    c.moveTo(-12 * s, 7 * s);
    c.quadraticCurveTo(-13 * s, -2 * s, -7 * s, -4 * s);   // 背
    c.quadraticCurveTo(-1 * s, -6 * s, 5 * s, -3 * s);
    c.lineTo(11 * s, -2 * s);                              // 吻
    c.quadraticCurveTo(13 * s, 0.4 * s, 10 * s, 2.6 * s);
    c.lineTo(4 * s, 5 * s);
    c.quadraticCurveTo(-2 * s, 9 * s, -8 * s, 8 * s);
    c.closePath(); c.fill();
    // 尾巴：填成一条扫起来的弯钩（用描边画会在暗地板上直接消失——剪影只有近黑）
    c.beginPath();
    c.moveTo(-11 * s, 4 * s);
    c.quadraticCurveTo(-17.5 * s, 0, -14 * s, -8 * s);
    c.quadraticCurveTo(-12.6 * s, -9.6 * s, -11.2 * s, -7.8 * s);
    c.quadraticCurveTo(-13 * s, -2 * s, -8.4 * s, 2.6 * s);
    c.closePath(); c.fill();
    // 大圆耳
    c.beginPath();
    c.arc(1.5 * s, -7 * s, 4.4 * s, 0, Math.PI * 2);
    c.fill();
    eyes(c, 5, 9.6, -0.6, 1.1, L);
  }
  function swarfShape(c, s, L) {
    // 铁屑虫（2026-12-04 用户：「完全看不出来是啥」）。
    // 上一版是四段椭圆串成的 S——每段半径 3px，四段叠在 34px 的格子里就是一团没边的黑。
    // 换成「一截刨花」：一个 C 形厚卷 + 前端大头 + 两根断口毛刺。
    // C 形是这套剪影库里没有的形状，两两可辨靠的就是它。
    const R = 9.2;      // 卷的外半径
    const r = 4.4;      // 卷的肉厚内缘
    c.beginPath();
    c.arc(0, 0, R * s, Math.PI * 0.62, Math.PI * 1.86, false);   // 外弧
    c.arc(0, 0, r * s, Math.PI * 1.86, Math.PI * 0.62, true);    // 内弧（反向，挖空）
    c.closePath();
    c.fill();
    // 卷心不用再挖：外弧 + 内弧反向围出来的本来就是一条弯月带，中间天然是空的
    //（上一版想用 destination-out 打洞，那会把这格的地板一起擦掉——画布是同一张）
    // 前端：卷口上接一个大头（虫的读点都在头上）
    c.beginPath();
    c.ellipse(1.2 * s, -9.4 * s, 4.6 * s, 3.9 * s, -0.35, 0, Math.PI * 2);
    c.fill();
    // 两根断口毛刺（刨花的断面）
    c.beginPath();
    c.moveTo(-2.4 * s, -12.6 * s); c.lineTo(-6.4 * s, -16.4 * s); c.lineTo(-0.6 * s, -13.8 * s);
    c.closePath(); c.fill();
    c.beginPath();
    c.moveTo(4.4 * s, -11.6 * s); c.lineTo(8.2 * s, -15.2 * s); c.lineTo(6.4 * s, -9.8 * s);
    c.closePath(); c.fill();
    eyes(c, -0.4, 2.6, -10.2, 1.25, L);
  }
  function gearToothShape(c, s, L) {
    // 从锁上崩下来的一枚齿：上窄下宽，下缘一排咬口
    c.beginPath();
    c.moveTo(-8.5 * s, -3 * s);
    c.lineTo(-5.5 * s, -12 * s);
    c.lineTo(5.5 * s, -12 * s);
    c.lineTo(8.5 * s, -3 * s);
    c.lineTo(7 * s, 5 * s);
    c.lineTo(3 * s, 5 * s);
    c.lineTo(2.4 * s, 10 * s);
    c.lineTo(-2.4 * s, 10 * s);
    c.lineTo(-3 * s, 5 * s);
    c.lineTo(-7 * s, 5 * s);
    c.closePath(); c.fill();
    eyes(c, -3.2, 3.2, -3.2, 1.35, L);
  }
  function mothShape(c, s, L) {
    // 灰蛾：两片下垂的翅 + 一根细身（烧完还剩的形状）
    c.beginPath();
    c.moveTo(0, -6 * s);
    c.quadraticCurveTo(-14 * s, -10 * s, -13 * s, 1 * s);
    c.quadraticCurveTo(-12 * s, 9 * s, -2 * s, 4.5 * s);
    c.lineTo(0, 3.5 * s);
    c.lineTo(2 * s, 4.5 * s);
    c.quadraticCurveTo(12 * s, 9 * s, 13 * s, 1 * s);
    c.quadraticCurveTo(14 * s, -10 * s, 0, -6 * s);
    c.closePath(); c.fill();
    c.beginPath();
    c.ellipse(0, -0.5 * s, 2.3 * s, 6.5 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.85)';
    c.lineWidth = 1.2 * s;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-1.1 * s, -6.5 * s); c.quadraticCurveTo(-5 * s, -12 * s, -8.5 * s, -12.5 * s);
    c.moveTo(1.1 * s, -6.5 * s); c.quadraticCurveTo(5 * s, -12 * s, 8.5 * s, -12.5 * s);
    c.stroke();
    eyes(c, -2.2, 2.2, -5, 0.95, L);
  }
  function huskShape(c, s, L) {
    // 塌下来的炉膛：方形壳 + 顶上烟囱口 + 底下拱形缺口
    c.beginPath();
    c.moveTo(-10 * s, 9 * s);
    c.lineTo(-10 * s, -3 * s);
    c.lineTo(-6 * s, -7 * s);
    c.lineTo(-2 * s, -5 * s);
    c.lineTo(-2 * s, -12 * s);
    c.lineTo(3 * s, -12 * s);
    c.lineTo(3 * s, -5 * s);
    c.lineTo(7 * s, -7 * s);
    c.lineTo(10 * s, -3 * s);
    c.lineTo(10 * s, 9 * s);
    c.lineTo(3.5 * s, 9 * s);
    c.quadraticCurveTo(0, 3 * s, -3.5 * s, 9 * s);
    c.closePath(); c.fill();
    eyes(c, -4.4, 4.4, -0.5, 1.25, L);
  }
  // ---- 2026-12-03 新增的四个「角色」造型 ----
  // 设计意图：**同一角色在不同塔里共享轮廓、只换配色**。玩家学会「这个拱背的是甲虫，堆防就能白送」
  // 之后，在灰塔、钟塔、无名塔看到同形状的东西会立刻知道该加什么点——这是可学习的视觉语言，
  // 比 15 只各画一张更好认。四张分别对应：甲壳（加防）/ 僧（加攻）/ 兽（加血或绕）/ 蜂（速杀）。
  //
  // 2026-12-04：这 16 只**还没有位图资产**（`assets/minions/` 只到 12-01 的老 24 只），
  // 所以玩家看到的就是这里的路径剪影——形状分组就是画面事实，不是"兜底"。
  // 原先石像（solid）跟着甲虫一起用 shellShape，于是钟壳（甲虫，血 292）与齿轮人（石像，
  // 血 53 防 42）在 9 层同屏：形状同、族色同（都是构），而决策相反（一个要打几回合、
  // 一个堆过防就白送）。石像因此另立 idolShape。
  function shellShape(c, s, L) {
    // 甲壳：一道拱背压到地上，中间一道缝，两侧各一条短腿。
    c.beginPath();
    c.moveTo(-12 * s, 8 * s);
    c.quadraticCurveTo(-13 * s, -4 * s, -5 * s, -8 * s);
    c.quadraticCurveTo(0, -10 * s, 5 * s, -8 * s);
    c.quadraticCurveTo(13 * s, -4 * s, 12 * s, 8 * s);
    c.lineTo(6 * s, 8 * s);
    c.quadraticCurveTo(0, 4 * s, -6 * s, 8 * s);
    c.closePath(); c.fill();
    // 背缝：一条细线，缩到 32px 也不糊
    c.beginPath();
    c.moveTo(0, -9 * s);
    c.lineTo(0, 2 * s);
    c.lineWidth = Math.max(1, 1.6 * s);
    c.strokeStyle = 'rgba(0,0,0,0.35)';
    c.stroke();
    eyes(c, -4.6, 4.6, 3.2, 1.1, L);
  }
  function idolShape(c, s, L) {
    // 石像（solid）：蹲坐的一块石头——方头 + 平肩 + 收腰 + 更宽的石座。
    // 宽度四段变化（头 8 / 肩 18 / 腰 15 / 座 22）对上 shellShape（一道连贯的拱背）：
    // 竖势 vs 横势，缩到 32px 也不会混。
    c.beginPath();
    c.moveTo(-4 * s, -13.5 * s);
    c.lineTo(4 * s, -13.5 * s);
    c.lineTo(4.6 * s, -8.6 * s);            // 颈：收一下，头才立得住
    c.lineTo(9 * s, -7.4 * s);              // 肩
    c.lineTo(7.4 * s, 6 * s);               // 腰：往回收
    c.lineTo(11 * s, 7 * s);                // 膝外张
    c.lineTo(11 * s, 11 * s);
    c.lineTo(-11 * s, 11 * s);
    c.lineTo(-11 * s, 7 * s);
    c.lineTo(-7.4 * s, 6 * s);
    c.lineTo(-9 * s, -7.4 * s);
    c.lineTo(-4.6 * s, -8.6 * s);
    c.closePath(); c.fill();
    // 石座上一道横凿缝（母题零件：它不是活物，是一块凿出来的石头）
    if (!minionRim) {
      c.strokeStyle = 'rgba(0,0,0,0.4)';
      c.lineWidth = Math.max(1, 1.2 * s);
      c.beginPath();
      c.moveTo(-9.5 * s, 8.6 * s);
      c.lineTo(9.5 * s, 8.6 * s);
      c.stroke();
    }
    eyes(c, -3.2, 3.2, -11, 1.05, L);   // 瞳位在方头中线，比壳那对更靠上
  }
  function monkShape(c, s, L) {
    // 僧：兜帽罩住上半身，垂袍到地，胸口一点光（魔法类的识别点）。
    c.beginPath();
    c.moveTo(-10 * s, 10 * s);
    c.lineTo(-8 * s, -2 * s);
    c.quadraticCurveTo(-8 * s, -11 * s, 0, -11 * s);
    c.quadraticCurveTo(8 * s, -11 * s, 8 * s, -2 * s);
    c.lineTo(10 * s, 10 * s);
    c.lineTo(4 * s, 10 * s);
    c.lineTo(2.5 * s, 1 * s);
    c.lineTo(-2.5 * s, 1 * s);
    c.lineTo(-4 * s, 10 * s);
    c.closePath(); c.fill();
    // 帽檐下的一线亮光当「脸」，不画五官——僧不是人
    c.beginPath();
    c.ellipse(0, -3.2 * s, 4.2 * s, 1.6 * s, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fill();
    c.fillStyle = L || '#cfd6e6';
  }
  function beastShape(c, s, L) {
    // 兽：低伏的四足体 + 一只立耳 + 一条向后甩的尾，剪影比狼人更矮更宽。
    c.beginPath();
    c.moveTo(-14 * s, 8 * s);
    c.quadraticCurveTo(-15 * s, -1 * s, -8 * s, -4 * s);
    c.lineTo(-6 * s, -11 * s);
    c.lineTo(-1 * s, -4.5 * s);
    c.quadraticCurveTo(6 * s, -6 * s, 11 * s, -1 * s);
    c.lineTo(14 * s, 1.5 * s);
    c.quadraticCurveTo(15 * s, 4 * s, 12 * s, 4.5 * s);
    c.lineTo(8 * s, 6 * s);
    c.lineTo(9 * s, 10 * s);
    c.lineTo(5 * s, 10 * s);
    c.lineTo(4 * s, 6.5 * s);
    c.lineTo(-6 * s, 6.5 * s);
    c.lineTo(-7 * s, 10 * s);
    c.lineTo(-11 * s, 10 * s);
    c.lineTo(-10 * s, 6 * s);
    c.closePath(); c.fill();
    eyes(c, -2.2, 2.2, 0.6, 1.0, L);
  }
  function waspShape(c, s, L) {
    // 蜂：细腰 + 两片斜翅 + 尾部一根针。它是「一回合就能解决」的那类，剪影要显得轻。
    c.beginPath();
    c.ellipse(0, 2 * s, 4.6 * s, 7 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(0, -6.5 * s, 3.4 * s, 0, Math.PI * 2);
    c.fill();
    // 翅
    c.beginPath();
    c.ellipse(-6.5 * s, -5 * s, 6 * s, 2.6 * s, -0.5, 0, Math.PI * 2);
    c.ellipse(6.5 * s, -5 * s, 6 * s, 2.6 * s, 0.5, 0, Math.PI * 2);
    c.fill('evenodd');
    // 尾针
    c.beginPath();
    c.moveTo(0, 8.4 * s);
    c.lineTo(-1.6 * s, 11.6 * s);
    c.lineTo(1.6 * s, 11.6 * s);
    c.closePath(); c.fill();
    eyes(c, -1.6, 1.6, -6.8, 0.8, L);
  }
  function pendulumShape(c, s, L) {
    // 钟锤：从顶上垂下来的链子 + 一颗泪滴形配重。
    // 原本画的是「细杆 + 小圆锤」，48px 缩到 34px 后杆只剩一条 1px 的暗线，读成一个球；
    // 换成「链 + 大配重」，剪影本身就够重，缩略时也认得出是钟里的东西。
    [-13.5, -11, -8.5].forEach((y) => {
      c.beginPath();
      c.arc(0, y * s, 1.9 * s, 0, Math.PI * 2);
      c.fill();
    });
    c.beginPath();
    c.moveTo(0, -7 * s);
    c.quadraticCurveTo(-7.6 * s, -1 * s, -7.6 * s, 4 * s);
    c.quadraticCurveTo(-7.6 * s, 10 * s, 0, 10 * s);
    c.quadraticCurveTo(7.6 * s, 10 * s, 7.6 * s, 4 * s);
    c.quadraticCurveTo(7.6 * s, -1 * s, 0, -7 * s);
    c.closePath(); c.fill();
    eyes(c, -3.2, 3.2, 1.2, 1.3, L);
  }
  function ravenShape(c, s, L) {
    // 背对镜头、头回过来的鸦
    c.beginPath();
    c.moveTo(-6 * s, 9 * s);
    c.quadraticCurveTo(-9.5 * s, 0, -5.5 * s, -6 * s);
    c.quadraticCurveTo(-2 * s, -10 * s, 2.5 * s, -7.5 * s);
    c.lineTo(5.5 * s, -9.5 * s);
    c.lineTo(10.5 * s, -7.6 * s);      // 喙
    c.lineTo(5.5 * s, -5 * s);
    c.quadraticCurveTo(8 * s, 2 * s, 6 * s, 9 * s);
    c.closePath(); c.fill();
    c.beginPath();                      // 尾羽
    c.moveTo(-5 * s, 4 * s); c.lineTo(-13 * s, 9 * s); c.lineTo(-4 * s, 8.5 * s); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.85)';
    c.lineWidth = 1.2 * s;
    c.beginPath();
    c.moveTo(1 * s, 9 * s); c.lineTo(1 * s, 12 * s);
    c.moveTo(3.6 * s, 9 * s); c.lineTo(3.6 * s, 12 * s);
    c.stroke();
    eyes(c, 4, 6.4, -7.4, 0.85, L);
  }

  function candleShape(c, s, L) {    // 精灵（ghost，NPC）：悬浮水滴光灵。不画瞳，光就是它的脸
    // 2026-12-08 换精灵：不再是烛台——跟随玩家的冷光灵体，水滴轮廓 + 摇曳内核
    if (minionRim) {
      // 焦点层只画轮廓（底版复制会双层）
      c.beginPath();
      c.moveTo(0, -13 * s);
      c.quadraticCurveTo(7 * s, -4 * s, 7.6 * s, 4 * s);
      c.quadraticCurveTo(7.6 * s, 11 * s, 0, 11.6 * s);
      c.quadraticCurveTo(-7.6 * s, 11 * s, -7.6 * s, 4 * s);
      c.quadraticCurveTo(-7 * s, -4 * s, 0, -13 * s);
      c.closePath(); c.fill();
      return;
    }
    // 外晕：灵体的「身体」就是光
    c.fillStyle = L[1] + '0.28)';
    c.beginPath(); c.arc(0, 0, 11 * s, 0, Math.PI * 2); c.fill();
    // 水滴形轮廓：半透明魂青
    c.fillStyle = L[1] + '0.4)';
    c.beginPath();
    c.moveTo(0, -13 * s);
    c.quadraticCurveTo(7 * s, -4 * s, 7.6 * s, 4 * s);
    c.quadraticCurveTo(7.6 * s, 11 * s, 0, 11.6 * s);
    c.quadraticCurveTo(-7.6 * s, 11 * s, -7.6 * s, 4 * s);
    c.quadraticCurveTo(-7 * s, -4 * s, 0, -13 * s);
    c.closePath(); c.fill();
    // 内核：亮白，随时间轻摆（与焰同一套摇曳语言，但更静、更冷）
    const sway = Math.sin(simT / 300) * 1.1 * s;
    c.fillStyle = 'rgba(240,252,255,0.95)';
    c.beginPath();
    c.moveTo(sway, -5 * s);
    c.quadraticCurveTo(-3.2 * s + sway, 0, sway, 5 * s);
    c.quadraticCurveTo(3.2 * s + sway, 0, sway, -5 * s);
    c.closePath(); c.fill();
  }

  // ---- 剪影基元 ----
  // 圆亮瞳两粒（x1/x2 各自定位，支持不对称布局），满亮 + 白芯
  function eyes(c, x1, x2, y, r, L) {
    if (minionRim) return;                       // 亮边底版层只画轮廓，不复制瞳
    if (minionBlink > 0.18) {                    // 眨眼：亮瞳收成一条族色细缝（直接消失会读成掉帧）
      c.fillStyle = L[1] + '0.62)';
      c.beginPath();
      c.ellipse(x1, y, r * 0.95, r * 0.2, 0, 0, Math.PI * 2);
      c.ellipse(x2, y, r * 0.95, r * 0.2, 0, 0, Math.PI * 2);
      c.fill();
      return;
    }
    // 瞳外两圈柔光（2026-11-24 起一层、2026-11-30 补中环）：缩到 30px 时，
    // 两粒亮点的「有生物感」比形状本身更早被读到。两圈才有「从瞳心往外衰减」的梯度，
    // 一层大圆斑在缩略档读起来像贴了两枚亮片。
    // 只加在瞳上、不加在身体上——身体一亮就从剪影变成贴图了。
    c.fillStyle = L[1] + '0.13)';
    c.beginPath();
    c.arc(x1, y, r * 2.7, 0, Math.PI * 2);
    c.arc(x2, y, r * 2.7, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = L[1] + '0.24)';
    c.beginPath();
    c.arc(x1, y, r * 1.6, 0, Math.PI * 2);
    c.arc(x2, y, r * 1.6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = L[1] + '1)';
    c.beginPath();
    c.arc(x1, y, r, 0, Math.PI * 2);
    c.arc(x2, y, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.72)';
    c.beginPath();
    c.arc(x1, y - r * 0.3, r * 0.36, 0, Math.PI * 2);
    c.arc(x2, y - r * 0.3, r * 0.36, 0, Math.PI * 2);
    c.fill();
  }
  // 眼窝：先挖深洞再点光——骷髅族专用的「洞里有光」
  function eyeSocket(c, s, x, y, rx, ry, L) {
    if (minionRim) return;
    c.fillStyle = '#04060b';
    c.beginPath();
    c.ellipse(x * s, y * s, rx * s, ry * s, 0, 0, Math.PI * 2);
    c.fill();
    const bs = 1 - Math.min(1, minionBlink) * 0.72;   // 眨眼时瞳光缩成一点
    c.fillStyle = L[1] + '0.95)';
    c.beginPath();
    c.arc(x * s, y * s, Math.min(rx, ry) * s * 0.52 * bs, 0, Math.PI * 2);
    c.fill();
  }
  function noseDot(c, s, L) {
    c.fillStyle = '#04060b';
    c.beginPath();
    c.moveTo(0, 0.5 * s); c.lineTo(1.1 * s, 3 * s); c.lineTo(-1.1 * s, 3 * s);
    c.closePath(); c.fill();
    c.fillStyle = L[1] + '0.5)';
    c.beginPath();
    c.moveTo(0, 1.2 * s); c.lineTo(0.6 * s, 2.6 * s); c.lineTo(-0.6 * s, 2.6 * s);
    c.closePath(); c.fill();
  }
  // 圆润软体（史莱姆用）：扁半圆 + 亮边
  function blob(c, s, L, rx, ry) {
    c.beginPath();
    c.moveTo(-rx * s, 8 * s);
    c.quadraticCurveTo(-rx * 1.06 * s, -ry * 1.6 * s, 0, -ry * 1.7 * s);
    c.quadraticCurveTo(rx * 1.06 * s, -ry * 1.6 * s, rx * s, 8 * s);
    c.quadraticCurveTo(0, 10 * s, -rx * s, 8 * s);
    c.closePath(); c.fill();
  }
  // 圆角方（歪头/圆颅部件）
  function roundBlob(c, s, x, y, rx, ry, rot) {
    c.save();
    c.translate(x * s, y * s);
    if (rot) c.rotate(rot);
    c.beginPath();
    c.ellipse(0, 0, rx * s, ry * s, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  function roundRectPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function crown(c, s, L, w, yTop, yTip) {
    c.fillStyle = L[1] + '0.9)';
    c.beginPath();
    c.moveTo(-w * 0.8 * s, yTop * s);
    c.lineTo(-w * 0.55 * s, yTip * 0.82 * s);
    c.lineTo(-w * 0.28 * s, (yTop - 1) * s);
    c.lineTo(0, yTip * s);
    c.lineTo(w * 0.28 * s, (yTop - 1) * s);
    c.lineTo(w * 0.55 * s, yTip * 0.82 * s);
    c.lineTo(w * 0.8 * s, yTop * s);
    c.closePath(); c.fill();
  }
  // 骷髅头基元（兵/队长共用造型，队长另加盔缨）
  function skullCap(c, s, L) {
    c.beginPath();
    c.arc(0, -2.5 * s, 8 * s, Math.PI * 0.95, Math.PI * 0.05, false);
    c.quadraticCurveTo(8.6 * s, 2.5 * s, 5 * s, 4 * s);
    c.lineTo(4.2 * s, 8 * s); c.lineTo(1.8 * s, 8 * s); c.lineTo(1.8 * s, 5.5 * s);
    c.lineTo(-1.8 * s, 5.5 * s); c.lineTo(-1.8 * s, 8 * s); c.lineTo(-4.2 * s, 8 * s);
    c.lineTo(-5 * s, 4 * s);
    c.quadraticCurveTo(-8.6 * s, 2.5 * s, -8 * s, -2.5 * s);
    c.closePath(); c.fill();
  }

  // ---- 偶发 idle 动作（2026-11-30 美术加练「怪兽要偶尔能动一动」）----
  // 旧实现每只怪跑同一条正弦（bob/breathe）⇒ 整屏一起上下，读起来等于都没动。
  // 这里改成「按 epoch 抽签」：每只怪用 字符+坐标 哈希出自己的周期（3.2~7s）与相位，
  // 每个 epoch 的头 0.3~0.65s 抽一个小动作，其余时间静着。动作由确定性哈希决定 ——
  // 同一帧同一只怪永远算出同一个动作（截图/回归可复现），同屏十几只却永远错峰。
  function mhash(a, b) {
    let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b);
    h ^= Math.imul(((b | 0) + 0x27d4eb2d) | 0, 0xc2b2ae35);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2545f491);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  }
  // 族默认动作池；只有一套招牌动作的（摆锤/蛾/蝙蝠/烛）在 MINION_ART 上用 idle 覆盖
  const MINION_IDLE_POOL = {
    '兽': ['hop', 'lunge', 'flutter'],
    '亡': ['drift', 'blink', 'tilt'],
    '构': ['shudder', 'sink', 'blink'],
    '异': ['squash', 'crawl', 'blink'],
    '魂': ['drift', 'flicker'],
  };
  function minionAct(ch, px, py, t) {
    if (iconMode) return null;              // 图标档定格：卡面不该在打开的一瞬歪着头
    const art = MINION_ART[ch];
    const pool = art.idle || MINION_IDLE_POOL[art.c] || MINION_IDLE_POOL['构'];
    const seed = ch.charCodeAt(0) * 131 + px * 7 + py * 13;
    const period = 3200 + mhash(seed, 1) * 3800;
    const tt = t + mhash(seed, 2) * period;
    const ep = Math.floor(tt / period);
    const local = tt - ep * period;
    const dur = 300 + mhash(seed, (ep & 4095) + 3) * 350;
    if (local >= dur) return null;          // 这个 epoch 大部分时间是静止的
    const pick = pool[Math.min(pool.length - 1, Math.floor(mhash(seed, (ep & 4095) + 11) * pool.length))];
    const p = local / dur;
    return { kind: pick, p, env: Math.sin(p * Math.PI) };
  }
  // 动作 → 变换量（路径版与位图版共用一份，别让两套画法的动作曲线漂开）。
  // 位移/旋转走世界像素与弧度，形变走 scale；blink 只有路径版吃得到（位图没有眼睛图层）。
  function minionPose(ch, px, py, t) {
    const act = minionAct(ch, px, py, t);
    minionBlink = 0;
    let dx = 0, dy = 0, rot = 0, kx = 1, ky = 1, dim = 1;
    if (act) {
      const e = act.env, p = act.p;
      switch (act.kind) {
        case 'hop':     dy = -e * TILE * 0.13; ky = 1 + e * 0.05; kx = 1 - e * 0.03; break;
        case 'lunge':   dx = e * TILE * 0.045; rot = e * 0.07; break;
        case 'flutter': kx = 1 - e * 0.12; ky = 1 + e * 0.05; break;
        case 'drift':   dx = Math.sin(p * Math.PI * 2) * TILE * 0.042; rot = Math.sin(p * Math.PI * 2) * 0.06; break;
        case 'blink':   minionBlink = e; break;
        case 'tilt':    rot = e * 0.1; break;
        case 'shudder': dx = Math.sin(p * Math.PI * 12) * TILE * 0.012 * e; break;
        case 'sink':    dy = e * TILE * 0.035; ky = 1 - e * 0.045; break;
        case 'squash':  kx = 1 + e * 0.13; ky = 1 - e * 0.11; break;
        case 'crawl':   dx = Math.sin(p * Math.PI * 2) * TILE * 0.035; ky = 1 + Math.sin(p * Math.PI * 4) * 0.03 * e; break;
        case 'swing':   rot = Math.sin(p * Math.PI * 2) * 0.15 * e; break;
        case 'flicker': dim = 1 - e * 0.2; break;
      }
    }
    return { dx: dx, dy: dy, rot: rot, kx: kx, ky: ky, dim: dim };
  }

  // ---------- 位图小怪（2026-12-01 用户拍板：扁平矢量，全部改造）----------
  // assets/minions/<码点>_<128|64|32>.webp，另有 _deep_ 变体（同色相压明度，后半塔用）。
  // 文件名走 charCodeAt 而不是字符本身：'G'（烛）与 'g'（鸦）在 Windows 上大小写不分，会互相覆盖。
  // 位图加载失败 / 还没加载完 → drawMinion 的路径剪影自动兜底，不会出现空白格。
  // 位图指纹（2026-12-01）：换成 bitmap 之后，`assets/minions/*.webp` 是**裸路径**——
  // 换一张主角图标，老玩家浏览器照用缓存里的旧图，等于没换。这个值由 tools/sync-publish.js
  // 按目录内容指纹重写，源码里是 'dev'（与 PT_V / ASSET_V 同一套路）。
  const MIN_V = '8fc9be5d';  // 2026-12-11 撤像素风、全量换回赛璐璐位图（含精灵），换指纹强刷缓存
  const MINION_BMP = {};
  // 只加载「这一档」的位图（2026-12-01 性能）：原来一次 new Image() 150 张（25 只 × 3 档 × 深浅），
  // 而 `pickMinionBmp` 只按当前档位取图；档位由 `bmpTier()` 按**设备像素**（TILE×dpr）算——
  // 2026-12-04 之前按 CSS 像素算，2.5× 屏的 40px 格只拿到 64 档，放大 1.6 倍，手机上就是糊的。
  // 150 个请求把 6 个并发连接占满，序章要用的 CG 只能排队——启动慢的不是字节，是队头。
  // 现在按当前档位懒加载（50 张），deep 变体随档一起取；换档（横竖屏/窗口缩放）再补一档。
  let minionTier = '';
  let minionDeepFloor = -1;
  const mkBmp = (src) => { const im = new Image(); im.src = src + '?v=' + MIN_V; return im; };
  // 档位＝原生像素。三档表只此一处：`loadMinionTier` 取文件名、`paintIcon` 判「够不够清」、
  // `pickMinionBmp` 的兜底顺序全都读它（以前 32/64/128 在 loadMinionTier 里又写了一遍三元）。
  const TIER_PX = { sm: 32, mid: 64, big: 128 };
  function tierForPx(px) { return px > 72 ? 'big' : (px > 34 ? 'mid' : 'sm'); }
  function loadMinionTier(tier, withDeep, only) {
    const size = String(TIER_PX[tier] || 32);
    for (const ch of (only ? [only] : Object.keys(MINION_ART))) {
      const k = ch.charCodeAt(0);
      const rec = MINION_BMP[ch] || (MINION_BMP[ch] = {});
      if (!rec[tier]) rec[tier] = mkBmp('assets/minions/' + k + '_' + size + '.webp');
      // 深色变体只在真的遇到 deep 怪时才取（后半塔），前几层不需要它
      if (withDeep && !rec[tier + 'D']) rec[tier + 'D'] = mkBmp('assets/minions/' + k + '_deep_' + size + '.webp');
    }
  }
  // 「手上最清的那一档原生多少像素」——图标据此判够不够，别拿 32 档去填 112px 的背板。
  function readyTierPx(rec, deep) {
    if (!rec) return 0;
    let best = 0;
    for (const t of ['sm', 'mid', 'big']) {
      if (bmpReady(rec[t])) best = Math.max(best, TIER_PX[t]);
      if (deep && bmpReady(rec[t + 'D'])) best = Math.max(best, TIER_PX[t]);
    }
    return best;
  }
  function bmpReady(im) { return im && im.complete && im.naturalWidth > 0; }
  function bmpReady(im) { return im && im.complete && im.naturalWidth > 0; }
  // 档位必须按**设备像素**算，不能按 CSS 像素（2026-12-04 用户报「手机上图标很糊」）：
  // 画布是 dpr 放大后再画（canvas.width = TILE*COLS*dpr，ctx 也 setTransform(dpr)），
  // 所以 40 CSS px 的格子在 2.5× 屏上实际是 100 物理像素——拿 64 档去填 100 像素，
  // 等于放大 1.6 倍，手机上就是糊的。按 TILE*dpr 选档，2.5× 屏会落到 128 档。
  function bmpTier() {
    return tierForPx(TILE * (dpr || 1));
  }
  function pickMinionBmp(rec, deep) {
    if (!rec) return null;
    const want = bmpTier();
    // 档位只在首帧按 TILE 加载一档，所以别的档可能根本没被请求过（例如图鉴要把怪画到 96px）。
    // 这里按「想要的档 → 已有档」依次找，任何一档在手就用它，不要再退回矢量（那是两套造型）。
    const order = [want, want === 'big' ? 'mid' : 'sm', want === 'sm' ? 'mid' : 'big', 'mid'];
    if (deep) {
      for (const t of order) if (bmpReady(rec[t + 'D'])) return rec[t + 'D'];
    }
    for (const t of order) if (bmpReady(rec[t])) return rec[t];
    return null;
  }

  // 身体填充：本体层是竖直渐变；亮边底版层没有渐变 ⇒ 回落到纯墨（与旧版那张底版一致）
  let minionBody = null;
  function bodyPaint() { return minionBody || MINION_INK; }

  // ---------- 危险度读数（2026-12-11）----------
  // 用户原话：「怪物的图标需要再好好设计，应该能看得出来强弱，而不是点过去了之后才知道强弱」。
  // 之前棋盘上只有「窥探之镜」的 `-N` 徽记——那是花 10 金买来的精确数字，而且要先有镜子。
  // 图标本身一个强度信号都没有：同层二十来只大小相同、明度相同，扫过去分不出杂鱼与硬茬。
  //
  // 两条互相独立的读法，都不引入新符号、不动族色色相：
  //   ① **体量**：按怪自己的血分档（对数，翻倍一跳）。血是镜子里明写着的数，玩家看见
  //      「这个个子大」再照镜子确认「果然血厚」——读数是他自己算得出来的，不是藏起来的系数。
  //      固定不变（同一种怪永远是同一档），所以「记住这只怪」仍然成立，属性涨了也不会忽大忽小。
  //   ② **石肤**：只有「你的攻破不了它的防」这一条相对判据——out ≤ 0 时描边换冷灰白、
  //      底光熄灭。这是唯一「撞上去必亏」的绝对死路，值得单独一个信号；其余档位一律不标，
  //      免得上层一升级满屏变红，那等于没标。
  // 体量档（2026-12-11 二次改，用户：「一个瘦哥布林，一个胖哥布林不就好了……后面很难看得出来相对强弱差距」）。
  // 两条都是上一版做错的：
  //   ① 分档用**绝对血量阈值**（8/40/120）——第 1 层全是 2~8 血，整层挤在最低档；
  //      后期大半怪都在 40~120 里，又挤在中间档。两头都没有对比，等于没分。
  //   ② 档位只做**等比缩放**——同一只怪放大 5%，形状没变，读不出「这只更能打」。
  //
  // 现在：**按当层血量区间切三档**（对数三等分：约 1× / 1.7× / 2.9× 本层最弱那只），
  // 尺寸改成**非等比**——瘦档窄而高、壮档宽而矮（字面意义上的「瘦哥布林 / 胖哥布林」）。
  // 分位表取 `D.floors[floor].map`（初始地图）而不是 `state.maps`：否则打死一只、剩下的
  // 名次前移，玩家会看见怪当场变胖变瘦。
  //
  // 为什么这不是隐藏系数：档位 = 「照镜子看血，血是这只的几倍」，玩家把每只的血一比就能验证。
  // 原则仍是**只强化强的、不弱化弱的**（弱怪不压暗、不半透明——试过，读成幽灵，撤了）。
  const TIER_KX = [0.74, 1.00, 1.30];     // 宽：瘦 → 标准 → 壮
  const TIER_KY = [1.18, 1.00, 0.86];     // 高：瘦高个 ↔ 矮壮个
  const TIER_GROW = [0.93, 1.00, 1.11];   // 总体：瘦档略小、壮档略大，和胖瘦同向叠加
  const TIER_GLOW = [0.12, 0.18, 0.30];   // 脚下那盏灯
  const TIER_RIM = [0.85, 1.30, 2.10];    // 亮边粗细：黑得发亮也是「重」的读法
  const TIER_RIM_A = [0.80, 0.95, 1.00];  // 亮边亮度
  const TIER_BACK = [0, 0.10, 0.34];      // 背后那团光：扫视最先抓到的东西
  const TIER_SHADOW = [0.26, 0.31, 0.38]; // 接地影的半径：越重压得越开
  const TIER_SHADOW_A = [0.34, 0.43, 0.55]; // 接地影的浓度
  // 切档（2026-12-12 三次改）：按**本层血量区间的对数三等分**，不再按「不同血值的个数」三分位。
  // 个数三分位的病：它保证每档「种数」差不多，却不保证每档「血量」差不多 —— 一层 7 种怪
  // （10/40/60/70/90/130/250 血）会切成 {10,40,60}{70,90}{130,250}，最弱的两只差 6 倍却被画成
  // 同一副瘦身板（实测 24/44 层同档极差 ≥1.4×、最差 6×）。玩家照镜子核对血时，读到的就是错的。
  // 现在：从本层最低血到最高血在对数上三等分（等比区间），档位读作「约 1× / 1.7× / 2.9× 最弱那只」——
  // 和「翻倍一跳」同一把尺，同档极差从均值 2.05× 降到 1.59×（最差 4.29×，见 tools/code-test 的分布钉）。
  // 同一种怪在同一层 hp 相同 ⇒ 必然同档（不会一只胖一只瘦）。唯一值只有一种时没法排，退回中档。
  function tierCuts(hps) {
    const uniq = Array.from(new Set(hps)).sort((a, b) => a - b);
    if (uniq.length < 2) return null;
    const lo = uniq[0], hi = uniq[uniq.length - 1];
    if (!(hi > lo)) return null;   // 全层同血（或脏数据 0/负）⇒ 不假装分得出
    const r = Math.pow(hi / lo, 1 / 3);
    return [lo * r, lo * r * r];
  }
  function tierOfHp(hp, cuts) {
    if (!cuts) return 1;
    return hp <= cuts[0] ? 0 : hp <= cuts[1] ? 1 : 2;
  }
  // 打不动的冷灰：铁灰不是「另一种族色」，是「这里没有活物在呼吸」的读法
  const THREAT_WALL_L = ['#c8d2e0', 'rgba(200,210,224,'];
  // 当前正在画的这只怪的危险度（默认 = 图鉴/预览档，按中档画）。
  // 由实体层逐格设置，drawMinion / drawMinionBmp 读取；别在别处依赖它。
  let curWall = false;      // 这一只现在破不了防
  let curTier = 1;          // 它的体量档（0 瘦 / 1 标准 / 2 壮；缺表时按标准画）
  let threatNow = null;     // 当前层的表（键 = y*COLS+x → {t,w}），与窥探徽记共用一次遍历

  // 当前层的表。体量档按**初始地图**的本层血量三分位（见上方注释）；「打不动」只判
  // out ≤ 0（与 predictBase 同一条判据），不算承伤——承伤是玩家的账，图标不该替他算。
  let threatKey = '';
  function computeThreats(state) {
    const out = new Map();
    try {
      if (!window.Engine || !state || !state.maps) return out;
      // 缓存：只有「层 / 攻 / 防 / 十字架」会改变这张表（承伤那一侧不参与判定，
      // 判定用的是 out ≤ 0，只跟 atk 与怪的 def 有关）。其余属性变了不必重算，
      // 免得 135 格 × predictReal 每帧跑一遍。
      const key = state.floor + '|' + state.atk + '|' + state.def + '|'
        + ((state.relics && state.relics.length) || 0);
      if (key === threatKey && threatNow) return threatNow;
      const map = state.maps[state.floor];
      if (!map) return out;
      // 分位表取初始地图：state.maps 会随击杀变空，拿它算会让剩下的怪当场改档
      const orig = (D.floors[state.floor] && D.floors[state.floor].map) || map;
      const hps = [];
      for (let y = 0; y < ROWS; y++) {
        const row = orig[y];
        if (!row) continue;
        for (let x = 0; x < COLS; x++) {
          const ch = row[x];
          const mo = D.monsters[ch];
          if (!mo || mo.ghost) continue;
          const om = (D.monAt && D.monAt(ch, state.floor)) || mo;
          hps.push(om.hp);
        }
      }
      const cuts = tierCuts(hps);
      for (let y = 0; y < ROWS; y++) {
        const row = map[y];
        if (!row) continue;
        for (let x = 0; x < COLS; x++) {
          const ch = row[x];
          const m = D.monsters[ch];
          if (!m || m.ghost) continue;
          const mm = (D.monAt && D.monAt(ch, state.floor)) || m;
          const pred = window.Engine.predictReal(ch);
          out.set(y * COLS + x, { t: tierOfHp(mm.hp, cuts), w: !!(pred && pred.damage == null) });
        }
      }
      threatKey = key;
    } catch (err) {
      // 读数算不出来最多退回「没有标记」，绝不能把棋盘带崩
      noteRenderFail('threat', err);
    }
    return out;
  }

  // 小怪统一画法：族色底光（保留旧版「一眼分辨威胁类型」）→ 双层亮边 → 明暗渐变本体 → 焦点层
  function drawMinion(ch, m, px, py, t) {
    const art = MINION_ART[ch];
    const pal = m.deep ? MINION_KIND_COLOR_DEEP : MINION_KIND_COLOR;
    const L = pal[art.c] || pal['构'];
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const s = TILE / 48;
    const bob = Math.sin(t / 420 + px * 0.11) * TILE * 0.035;
    const breathe = 1 + Math.sin(t / 560 + py * 0.09) * 0.02;

    // 动作量：位移走世界像素、形变走 scale、转动走 rotate（变换序 translate → rotate → scale）
    const P = minionPose(ch, px, py, t);
    const dx = P.dx, dy = P.dy, rot = P.rot, kx = P.kx, ky = P.ky, dim = P.dim;

    // 起跳/下沉时影子跟着收放，不然「跳起来的怪脚下还压着一团不动的大黑影」
    const tier = curTier;
    groundShadow(px, py, TILE * TIER_SHADOW[tier] * (1 - Math.abs(dy) / TILE * 1.4), curWall ? 0.5 : TIER_SHADOW_A[tier]);
    // 族色底光（沿用旧 kindColor 语义：同族同色，威胁类型一眼分）
    // 2026-11-30 压到 0.16：0.24 时每只脚下都是一盏灯，缩略档的剪影被光晕吃掉。
    // 2026-12-11 分成体量档：小的几乎不亮（杂鱼退进地板），血厚的烧成一团——档位差就是亮度差。
    const GL = curWall ? THREAT_WALL_L : L;
    const ga = curWall ? 0.10 : TIER_GLOW[tier];
    const gr = 0.34 + tier * 0.08;
    const kg = ctx.createRadialGradient(cx, py + TILE * 0.6, 1, cx, py + TILE * 0.6, TILE * gr * 1.09);
    kg.addColorStop(0, GL[1] + ga + ')');
    kg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = kg;
    ctx.beginPath();
    ctx.arc(cx, py + TILE * 0.6, TILE * gr, 0, Math.PI * 2);
    ctx.fill();
    // 背后那团光（2026-12-11）：档位越高、这团越大越亮。扫视棋盘时先抓住的就是它——
    // 「亮着的那个不大好惹」，不需要任何说明。打不动的怪不点灯（它不该显得「有戏」）。
    const backA = curWall ? 0 : TIER_BACK[tier];
    if (backA > 0) {
      const br = TILE * (0.40 + tier * 0.05);
      const bg = ctx.createRadialGradient(cx, cy, 1, cx, cy, br);
      bg.addColorStop(0, L[1] + backA + ')');
      bg.addColorStop(0.62, L[1] + (backA * 0.45).toFixed(2) + ')');
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(cx, cy, br, 0, Math.PI * 2);
      ctx.fill();
    }
    // 2026-12-04 用户第二次报「怪物外面有一圈」：删掉深色变体的脚环。
    // 它原本是「这只更靠后」的读数，但玩家读到的是「这只被选中了/有护盾」。
    // 深色变体仍有自己的压暗族色，靠颜色分就够了，不再在脚下画圈。

    ctx.save();
    ctx.translate(cx + dx, cy + bob + dy);
    if (rot) ctx.rotate(rot);
    // 2026-11-24 用户报障「看不出是怪物」：18 只的造型本身没错，问题是**太小**——
    // 原来造型只占格子高度的 55%（48 单位里 y∈[-14,12]），棋盘上一格 30px，
    // 落到屏幕上每只只有 16px 高，眼睛和角全糊成暗点。
    // 这里统一放大 1.24 倍（占格 ~68%），造型坐标一个没动——放大不改变任何两只之间的
    // 形状关系（minion-check 的 IoU 口径不变）。
    // 2026-12-11：再叠一层体量档（0.86 / 1.00 / 1.10 / 1.20）——「大个子＝血厚」是不要教学的读法。
    const GROW = 1.24 * TIER_GROW[tier];
    // 体型：瘦档窄而高、壮档宽而矮（面积基本守恒，读的是「胖瘦」不是「大小」）
    ctx.scale(s * breathe * GROW * kx * TIER_KX[tier], s * breathe * GROW * ky * TIER_KY[tier]);
    ctx.globalAlpha = (m.ghost ? 0.92 : 1) * dim * (curWall ? 0.82 : 1);
    // ① 亮边底版（2026-11-30 由单层改双层）：外圈宽而淡、内圈亮。
    //    单层硬边 rim 在缩略档读起来像塑料描边；两层才有「光从右上打过来、越往外越散」的衰减。
    //    两层渐变都是上头满亮、脚下只剩一线 —— 下缘不该和头顶一样亮，那是探照灯不是光。
    if (!art.noRim) {
      // 2026-12-11：打不动的怪整条边换成冷灰白，读作「这不是活物」；其余按体量档给亮度，
      // 杂鱼的边几乎不发光（退进地板），血厚的满亮——「黑得发亮」就是「重」。
      const RL = curWall ? THREAT_WALL_L : L;
      const rimA = curWall ? 0.55 : TIER_RIM_A[tier];
      const rimSoft = ctx.createLinearGradient(0, -17, 0, 12);
      rimSoft.addColorStop(0, RL[1] + (0.14 * rimA).toFixed(2) + ')');
      rimSoft.addColorStop(1, RL[1] + (0.03 * rimA).toFixed(2) + ')');
      const rimHard = ctx.createLinearGradient(0, -17, 0, 12);
      rimHard.addColorStop(0, RL[1] + (0.92 * rimA).toFixed(2) + ')');
      rimHard.addColorStop(0.55, RL[1] + (0.4 * rimA).toFixed(2) + ')');
      rimHard.addColorStop(1, RL[1] + (0.1 * rimA).toFixed(2) + ')');
      // 亮边宽度按**屏幕像素**给（2026-11-30）：原来给的是造型单位常量，于是 400px 的图标上
      // 2.1 单位 = 17px，比僵尸前伸的手臂（3.4 单位厚）还宽 —— rim 直接铺满整条手臂，
      // 读成"抱着一块发光的板"。改成 1.1~3.4 屏幕像素后，任何尺寸下光晕都薄于最细的部件。
      const kk = s * breathe * GROW;
      const rimPx = Math.min(5.6, Math.max(0.8, TILE * 0.035 * TIER_RIM[tier]));
      const oH = rimPx / kk, oS = oH * 1.9;
      minionBody = null;
      minionRim = true;                    // 这一遍只画轮廓：不复制瞳 / 灯芯 / 火焰 / 裂纹
      ctx.save();
      ctx.translate(oS, -oS);
      ctx.fillStyle = rimSoft; art.f(ctx, 1, L);
      ctx.restore();
      ctx.save();
      ctx.translate(oH, -oH);
      ctx.fillStyle = rimHard; art.f(ctx, 1, L);
      ctx.restore();
      minionRim = false;
    }
    // ② 本体：竖直三停渐变（顶光 → 中段 → 沉底）。
    //    图标档（图鉴 / 战前卡）背后是纯黑面板，整档提亮一级，否则渐变下半段会糊进背景。
    const ink = iconMode ? MINION_BODY_ICON : MINION_BODY_BOARD;
    const body = ctx.createLinearGradient(0, -18, 0, 13);
    body.addColorStop(0, ink[0]);
    body.addColorStop(0.42, ink[1]);
    body.addColorStop(1, ink[2]);
    ctx.fillStyle = body;
    minionBody = body;
    art.f(ctx, 1, L);
    minionBody = null;
    ctx.restore();
    ctx.globalAlpha = 1;

    // ghost 烛保留旧版呼吸光环（灵体语言）
    if (m.ghost) {
      const p = 0.5 + Math.sin(t / 300) * 0.5;
      ctx.strokeStyle = 'rgba(159,216,255,' + (0.14 + p * 0.2).toFixed(2) + ')';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, TILE * (0.34 + p * 0.05), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // 位图版小怪：叠法与路径版完全一致（接地阴影 → 族色底光 → 深色变体环 → 本体），
  // 只是本体从「逐条路径画」换成 drawImage —— 造型、材质、描边都在烘焙好的资产里。
  // 返回 false 表示这张图还没就绪，交给调用方回退到路径剪影。
  function drawMinionBmp(ch, m, px, py, t) {
    const art = MINION_ART[ch];
    const rec = MINION_BMP[ch];
    const img = pickMinionBmp(rec, m.deep);
    if (!img) return false;
    const pal = m.deep ? MINION_KIND_COLOR_DEEP : MINION_KIND_COLOR;
    const L = pal[art.c] || pal['构'];
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const bob = Math.sin(t / 420 + px * 0.11) * TILE * 0.035;
    const P = minionPose(ch, px, py, t);

    const tier = curTier;
    groundShadow(px, py, TILE * TIER_SHADOW[tier] * (1 - Math.abs(P.dy) / TILE * 1.4), curWall ? 0.5 : TIER_SHADOW_A[tier]);
    const GL = curWall ? THREAT_WALL_L : L;
    const ga = curWall ? 0.10 : TIER_GLOW[tier];
    const gr = 0.34 + tier * 0.08;
    const kg = ctx.createRadialGradient(cx, py + TILE * 0.6, 1, cx, py + TILE * 0.6, TILE * gr * 1.09);
    kg.addColorStop(0, GL[1] + ga + ')');
    kg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = kg;
    ctx.beginPath();
    ctx.arc(cx, py + TILE * 0.6, TILE * gr, 0, Math.PI * 2);
    ctx.fill();
    // 背后那团光（2026-12-11）：档位越高、这团越大越亮。扫视棋盘时先抓住的就是它——
    // 「亮着的那个不大好惹」，不需要任何说明。打不动的怪不点灯（它不该显得「有戏」）。
    const backA = curWall ? 0 : TIER_BACK[tier];
    if (backA > 0) {
      const br = TILE * (0.40 + tier * 0.05);
      const bg = ctx.createRadialGradient(cx, cy, 1, cx, cy, br);
      bg.addColorStop(0, L[1] + backA + ')');
      bg.addColorStop(0.62, L[1] + (backA * 0.45).toFixed(2) + ')');
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(cx, cy, br, 0, Math.PI * 2);
      ctx.fill();
    }
    // 深色变体不再画脚环（见 drawMinion 同一段注释）

    // 烘焙时四周留了 7% 呼吸位，所以画满 0.92 格时怪物本体约占 0.79 格 ——
    // 和路径版的 GROW 1.24（占格 ~0.68）相比略大，但位图带描边，视觉重量接近。
    // 2026-12-11：体量档与路径版同一条曲线（0.86 / 1.00 / 1.10 / 1.20）。
    const size = TILE * 0.92 * TIER_GROW[tier];
    ctx.save();
    ctx.translate(cx + P.dx, cy + bob + P.dy);
    if (P.rot) ctx.rotate(P.rot);
    ctx.scale(P.kx * TIER_KX[tier], P.ky * TIER_KY[tier]);
    ctx.globalAlpha = (m.ghost ? 0.92 : 1) * P.dim * (curWall ? 0.82 : 1);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
    ctx.restore();
    ctx.globalAlpha = 1;
    return true;
  }

  // 章节 Boss 地图标 identity：四位锁匠共用「炎魔」的剪影，只换光色（与 portraits.js 同源）
  // 三枚齿（2026-11-30 美术焦点D）此前落到 `|| BOSS_LIGHT.Z` ⇒ 锈/灰/钟三座塔的守门人
  // 全是同一只红炎魔，与「四锁匠各一色」的立论相反。光色取塔的材料，与立绘三键同值。
  const BOSS_LIGHT = {
    N: ['#b9a6ff', 'rgba(185,166,255,'], // 墨妖：紫
    Z: ['#ff7d7d', 'rgba(255,125,125,'], // 炎魔/魔王：红
    Y: ['#e8c46a', 'rgba(232,196,106,'], // 钟妖：金
    U: ['#9fd8ff', 'rgba(159,216,255,'], // 碑魔：蓝
    7: ['#b07a4a', 'rgba(176,122,74,'],  // 锈齿：铁锈
    8: ['#9aa3ad', 'rgba(154,163,173,'], // 灰齿：灰烬
    9: ['#8fd8c8', 'rgba(143,216,200,'], // 钟齿：铜绿
  };

  // 章节 Boss 画法 v2：**站姿**持物锁匠。v1 的坐姿剪影+膝上书被用户评「丑、还是像书」——
  // 小 emoji 摆在格中反而成了视觉主体。v2 把人占满整格、道具缩到角色手里/脚边，
  // 加王冠/帽冠让「这是个人物」一眼可读；威胁度用脚下红环表达。
  // Boss 棋盘图标改用位图（2026-12-04 用户：「第一关 boss 的图标感觉没有 boss 感，
  // 这种黑影图标太多了，重新绘制」）。小怪 2026-12-01 已经全量换成扁平矢量位图，
  // 但七个 Boss 一直是 canvas 手绘的黑剪影——同一张棋盘上，Boss 反而是最不像「一个大东西」的那个。
  //
  // 资产：assets/bosses/<id>.webp（1:1，四周留 6% 呼吸位，深底不加边）。
  // 位图没就绪 / 404 一律回退到下面这段手绘站姿剪影，绝不出现空格。
  // 换图要改 BOSS_V（裸路径会被浏览器缓存住）
  const BOSS_V = 'c81c4729';  // 2026-12-11 撤像素风、Boss 图标换回厚涂版
  const BOSS_ART = { 7: 'rustfang', 8: 'ashfang', 9: 'bellfang', N: 'yanmo', Z: 'mowang', Y: 'zhongyao', U: 'beimou' };
  const BOSS_BMP = {};
  function bossBmp(ch) {
    const id = BOSS_ART[ch];
    if (!id) return null;
    let im = BOSS_BMP[ch];
    if (!im) {
      im = BOSS_BMP[ch] = new Image();
      im.src = 'assets/bosses/' + id + '.webp?v=' + BOSS_V;
    }
    return bmpReady(im) ? im : null;
  }

  function drawBossFigure(m, ch, px, py, t) {
    const cx = px + TILE / 2;
    const light = BOSS_LIGHT[ch] || BOSS_LIGHT.Z;
    const s = TILE / 48;
    const breathe = Math.sin(t / 620 + px * 0.07);
    const sway = Math.sin(t / 900 + px * 0.05) * 1.2; // 身体轻微摇曳

    groundShadow(px, py, TILE * 0.4, 0.42);

    // 脚下红色威胁环：双层脉动椭圆，沿用全塔「红 = 危险」的语言
    const ringP = 0.86 + Math.sin(t / 430) * 0.14;
    ctx.strokeStyle = 'rgba(255,80,70,' + (0.42 + Math.sin(t / 430) * 0.16).toFixed(2) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, py + TILE * 0.82, TILE * 0.4 * ringP, TILE * 0.15 * ringP, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,120,90,' + (0.18 + Math.sin(t / 430 + 1) * 0.1).toFixed(2) + ')';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(cx, py + TILE * 0.82, TILE * 0.48 * ringP, TILE * 0.19 * ringP, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 身后光晕：该锁匠的立绘光色，两层渐变把角色从暗墙上衬出来
    const haloY = py + TILE * 0.4;
    let halo = ctx.createRadialGradient(cx, haloY, 1, cx, haloY, TILE * 0.62);
    halo.addColorStop(0, light[1] + '0.38)');
    halo.addColorStop(0.55, light[1] + '0.13)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(px - TILE * 0.18, py - TILE * 0.25, TILE * 1.36, TILE * 1.45);

    // 位图优先：有图就直接画，红环与光晕已经在上面铺好（那是「这是个 Boss」的语言，
    // 与图无关，所以两种画法共用同一套）
    const bimg = bossBmp(ch);
    if (bimg) {
      const bobB = Math.sin(t / 620 + px * 0.07) * TILE * 0.012;
      const size = TILE * 1.2;
      ctx.save();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bimg, cx - size / 2, py + TILE * 0.86 - size + bobB, size, size);
      ctx.restore();
      return;
    }

    // ===== 站姿人物（坐标：脚底 = 0，头顶 ≈ -40；整格高 TILE≈48*s）=====
    ctx.save();
    ctx.translate(cx + sway * s * 0.4, py + TILE * 0.8);
    ctx.scale(s, s);
    const ink = '#0b0e16';

    // 躯干：宽肩→腰收→袍摆（斗篷感），先画光色轮廓底版再盖黑
    const body = (grow, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-8.5 - grow, 0);                       // 袍摆左
      ctx.bezierCurveTo(-10 - grow, -8, -9.5 - grow, -16, -7.5 - grow, -21);
      ctx.bezierCurveTo(-6 - grow, -25, -4 - grow, -27, 0, -27);
      ctx.bezierCurveTo(4 + grow, -27, 6 + grow, -25, 7.5 + grow, -21);
      ctx.bezierCurveTo(9.5 + grow, -16, 10 + grow, -8, 8.5 + grow, 0); // 袍摆右
      ctx.closePath();
      ctx.fill();
    };
    body(1.2, light[1] + '0.8)');   // 亮边底版
    body(0, ink);                   // 黑色本体

    // 肩甲亮线：左右肩各一道高光，勾出「肩膀」的结构
    ctx.strokeStyle = light[1] + '0.9)';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-7.5, -20.5);
    ctx.quadraticCurveTo(-5, -24.5, -1.5, -25.5);
    ctx.moveTo(7.5, -20.5);
    ctx.quadraticCurveTo(5, -24.5, 1.5, -25.5);
    ctx.stroke();

    // 头（兜帽轮廓：上圆下宽，兜帽比脸大一圈才有包着的感觉）
    const hood = (grow, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(0, -32.5, 6.2 + grow, 7 + grow, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    hood(1.2, light[1] + '0.8)');
    hood(0, ink);
    // 兜帽开口：脸部一块更深的洞，眼睛在里面发亮
    ctx.fillStyle = '#04060b';
    ctx.beginPath();
    ctx.ellipse(0, -31.5, 5.2, 5.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // 冠饰：三尖冠（锁匠身份感），光色实心，随呼吸微亮
    // 三枚齿走**锯齿轮冠**（五尖等高）：它们是锁上的齿、不是戴冠的工匠，
    // 与锁匠的三尖冠在 48px 下一眼分开，不只靠光色认人。
    ctx.fillStyle = light[1] + (0.78 + breathe * 0.18).toFixed(2) + ')';
    ctx.beginPath();
    if (ch === '7' || ch === '8' || ch === '9') {
      ctx.moveTo(-5.8, -37.4);
      ctx.lineTo(-4.3, -43.6); ctx.lineTo(-2.7, -38.6);
      ctx.lineTo(-1.2, -44.4); ctx.lineTo(0.3, -38.8);
      ctx.lineTo(1.8, -44.4); ctx.lineTo(3.2, -38.6);
      ctx.lineTo(4.6, -43.6); ctx.lineTo(5.8, -37.4);
    } else {
      ctx.moveTo(-4.6, -38.2);
      ctx.lineTo(-3.1, -42.5);
      ctx.lineTo(-1.6, -38.8);
      ctx.lineTo(0, -43.6);
      ctx.lineTo(1.6, -38.8);
      ctx.lineTo(3.1, -42.5);
      ctx.lineTo(4.6, -38.2);
    }
    ctx.closePath();
    ctx.fill();

    // 亮瞳：两粒大而亮的眼睛——「有人在看路过的你」（画大，缩小后也要可读）
    ctx.fillStyle = light[1] + '1)';
    ctx.beginPath();
    ctx.ellipse(-2.3, -31.4, 2.5, 3, 0, 0, Math.PI * 2);
    ctx.ellipse(2.3, -31.4, 2.5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // 瞳孔辉光
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.arc(-2.3, -32.2, 0.8, 0, Math.PI * 2);
    ctx.arc(2.3, -32.2, 0.8, 0, Math.PI * 2);
    ctx.fill();

    // 手臂：一只手在身前托着锁物
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-7, -18);
    ctx.quadraticCurveTo(-6.5, -11, -2.5, -7.5);
    ctx.moveTo(7, -18);
    ctx.quadraticCurveTo(6.5, -11, 2.5, -7.5);
    ctx.stroke();
    ctx.restore();

    // ===== 锁物：捧在胸前（手臂托着的位置），发光但只是配角 =====
    const itemY = py + TILE * 0.46;
    ctx.save();
    glow(light[1] + '0.55)', TILE * 0.3);
    ctx.globalAlpha = 0.96;
    drawEmoji(m.emoji, px, itemY - py, 0.3);
    ctx.globalAlpha = 1;
    noGlow();
    ctx.restore();

    // 名字小签：挂在格子**左上角**，绝不遮住脸；彻底杜绝「这是道具」的误读
    // （图标模式下不画：画布只有 30–48px，签会缩到 8px 并和卡片上的名字重复）
    const tag = iconMode ? '' : (m.name || '');
    if (tag) {
      ctx.font = `700 ${Math.max(8, Math.floor(TILE * 0.16))}px "Microsoft YaHei",sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(tag).width;
      const th = TILE * 0.2;
      const tx = px + TILE * 0.06;            // 左上角内侧
      const ty = py + TILE * 0.03;
      ctx.fillStyle = 'rgba(5,7,12,0.78)';
      roundRect(tx - TILE * 0.04, ty, tw + TILE * 0.08, th, th * 0.4);
      ctx.fill();
      ctx.strokeStyle = light[1] + '0.5)';
      ctx.lineWidth = 1;
      roundRect(tx - TILE * 0.04, ty, tw + TILE * 0.08, th, th * 0.4);
      ctx.stroke();
      ctx.fillStyle = light[0];
      ctx.fillText(tag, tx, ty + th / 2 + 0.5);
    }
  }

  function drawMonster(ch, px, py, t) {
    const m = D.monsters[ch];
    if (m.boss) { drawBossFigure(m, ch, px, py, t); return; }
    // v2 小怪剪影：库里有造型的走剪影（与 Boss 同一画风语言），
    // 没收录的（测试注入的临时怪）保留 emoji 兜底，不让渲染炸裂。
    if (MINION_ART[ch]) {
      // 优先位图（扁平矢量资产）；没加载完或加载失败就回落到路径剪影，绝不出现空格
      if (!drawMinionBmp(ch, m, px, py, t)) drawMinion(ch, m, px, py, t);
      return;
    }
    const bob = Math.sin(t / 420 + px * 0.11) * TILE * 0.035;
    groundShadow(px, py, TILE * 0.3, 0.4);
    // 同族底光：兽=琥珀 / 亡=霜蓝 / 构=石灰 / 异=苔绿
    const tint = !m.ghost && D.kindColor && D.kindColor[m.kind];
    if (tint) {
      const kg = ctx.createRadialGradient(px + TILE / 2, py + TILE * 0.6, 1, px + TILE / 2, py + TILE * 0.6, TILE * 0.52);
      kg.addColorStop(0, tint);
      kg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = kg;
      ctx.beginPath();
      ctx.arc(px + TILE / 2, py + TILE * 0.6, TILE * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    if (m.ghost) {
      const p = 0.5 + Math.sin(t / 300) * 0.5;
      ctx.save();
      ctx.strokeStyle = 'rgba(159,216,255,' + (0.16 + p * 0.24).toFixed(2) + ')';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(px + TILE / 2, py + TILE / 2, TILE * (0.3 + p * 0.06), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      glow('rgba(159,216,255,' + (0.2 + p * 0.28).toFixed(2) + ')', TILE * 0.5);
      ctx.globalAlpha = 0.92;
      drawEmoji(m.emoji, px, py + bob * 1.8, 0.58);
      ctx.globalAlpha = 1;
      noGlow();
      return;
    }
    drawEmoji(m.emoji, px, py + bob, 0.6);
  }

  // 锁芯的四道环：已得的环实心点亮、未得的只剩极淡的虚线底。
  // 圆心取塔心石（带走后仍画在空石座上），不与任何格子重叠，只做氛围读数。
  function drawCoreRings(state, map) {
    let kx = 5;
    let ky = 5;
    let found = false;
    for (let y = 0; y < ROWS && !found; y++) {
      for (let x = 0; x < COLS; x++) {
        if (map[y][x] === 'K') { kx = x; ky = y; found = true; break; }
      }
    }
    const hp = state.flags && state.flags.heartAt;
    if (!found && hp) { kx = hp[0]; ky = hp[1]; }
    const cx = kx * TILE + TILE / 2;
    const cy = ky * TILE + TILE / 2;
    const owned = (state.flags && state.flags.rings) || [];
    const CH = ['#b9a6ff', '#ff7d7d', '#e8c46a', '#9fd8ff'];
    for (let i = 0; i < 4; i++) {
      const r = TILE * (0.74 + i * 0.17);
      const a0 = -Math.PI / 2 + i * (Math.PI / 2) + 0.18;
      const lit = i < owned.length;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a0 + 0.92, false);
      ctx.lineWidth = lit ? 2 : 1;
      ctx.strokeStyle = lit
        ? CH[i]
        : 'rgba(159,216,255,0.12)';
      if (lit) {
        ctx.shadowColor = CH[i];
        ctx.shadowBlur = 6;
        ctx.globalAlpha = 0.75 + Math.sin(simT / 700 + i) * 0.18;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      if (!lit) {
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(cx, cy, r, a0, a0 + 0.92, false);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  // 玩家 v2 剪影（2026-11-17 美术管线介入）：旧的 🧙 emoji 与剪影世界打架。
  // 勇者 = 全塔唯一暖光源：烛金 rim + 兜帽尖角 + 侧挎短剑。形状与 Boss/小怪同一语言。
  const PLAYER_LIGHT = ['#ffd778', 'rgba(255,215,120,'];
  // 主角位图（2026-12-01 用户：「主角和公主姐姐的图标也得精心绘制」）：
  // 25 只小怪换成扁平矢量后，棋盘上玩家自己还是 Canvas 画的墨色剪影，两边彻底不像一套东西。
  // 走同一条管线，造型锚点不变 —— 兜帽 + 破下摆斗篷 + 兜帽深处两点金瞳（玩家靠这个认出自己）。
  const HERO_BMP = {};
  let heroBmpBooted = false;
  function loadHeroBitmap() {
    if (heroBmpBooted) return;
    heroBmpBooted = true;
    const mk = (src) => { const im = new Image(); im.src = src + '?v=' + MIN_V; return im; };
    HERO_BMP.big = mk('assets/minions/HERO_128.webp');
    HERO_BMP.mid = mk('assets/minions/HERO_64.webp');
    HERO_BMP.sm = mk('assets/minions/HERO_32.webp');
  }

  // 第 1 层教学 NPC 位图（2026-12-08 二次换人：老者 → 精灵，用户口径「老人都换成精灵」）。
  // 精灵＝第六位工匠散成的一点冷光：跟着玩家走、给指点、没有战斗能力。
  // 造型锚点：悬浮的冷光灵体——芯（亮白核）+ 两层青晕 + 三粒环身星点，**没有提灯、没有长袍**；
  // 与勇者（暖金实身）和 Boss 红环形成三角区分。精灵位图沿用 ELDER_*.webp 文件名（换图不换名，
  // 老玩家缓存友好），内容已由 minion 管线重烘。
  const ELDER_BMP = {};
  let elderBmpBooted = false;
  function loadElderBitmap() {
    if (elderBmpBooted) return;
    elderBmpBooted = true;
    const mk = (src) => { const im = new Image(); im.src = src + '?v=' + MIN_V; return im; };
    ELDER_BMP.big = mk('assets/minions/ELDER_128.webp');
    ELDER_BMP.mid = mk('assets/minions/ELDER_64.webp');
    ELDER_BMP.sm = mk('assets/minions/ELDER_32.webp');
  }

  // 公主薇拉位图（2026-12-15 用户：「公主在地图上的图标太丑陋了要更换」）。
  // 终层 `T` 格（被魔王抓走的公主）此前一直画 👸 emoji——暗色扁平矢量棋盘上的一枚彩色贴纸，
  // 也是棋盘上最后一个没进小图标管线的角色。走同一条管线：tools/minion-vector.js 出图（品红底）
  // → minion-bake.js 烘 128/64/32（+deep）。造型锚点：小王冠 + 垂腰金发 + 象牙长裙 + 玫瑰腰带 +
  // 双手交握，与长姐薇洛（SISTER：酒红披肩 + 长枪）一眼分开。
  // 只加载 big/mid/sm：她和主角一样永远按亮色画（pickMinionBmp 传 deep=false），没有深色档用途。
  const VERA_BMP = {};
  let veraBmpBooted = false;
  function loadVeraBitmap() {
    if (veraBmpBooted) return;
    veraBmpBooted = true;
    const mk = (src) => { const im = new Image(); im.src = src + '?v=' + MIN_V; return im; };
    VERA_BMP.big = mk('assets/minions/VERA_128.webp');
    VERA_BMP.mid = mk('assets/minions/VERA_64.webp');
    VERA_BMP.sm = mk('assets/minions/VERA_32.webp');
  }

  function drawPlayerBmp(img, px, py, t) {
    const bob = Math.sin(t / 380) * 1.6;
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    // 金辉 + 接地影与路径版同参数：他是全塔唯一的暖光源，这两层不能丢
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, TILE * 0.7);
    g.addColorStop(0, 'rgba(255,215,120,0.26)');
    g.addColorStop(1, 'rgba(255,215,120,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - TILE * 0.2, py - TILE * 0.2, TILE * 1.4, TILE * 1.4);
    groundShadow(px, py, TILE * 0.28, 0.45);
    // 走路挤压：横移压扁、纵移拉长（与路径版同一判据）
    let kx = 1, ky = 1;
    const mdx = Math.abs(disp.x - (disp._tx || disp.x));
    const mdy = Math.abs(disp.y - (disp._ty || disp.y));
    if (mdx > 0.05) { kx = 1.08; ky = 0.94; }
    else if (mdy > 0.05) { kx = 0.94; ky = 1.08; }
    const size = TILE * 0.94;
    ctx.save();
    ctx.translate(cx, cy + bob);
    ctx.scale(kx, ky);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
    ctx.restore();
  }

  // 「你在这里」（2026-12-01 用户报「突然看不到主人公在哪」）：
  // 棋盘上每只怪都有一圈族色底光，勇者只有一层很淡的烛金——屋里同时站着四五只怪时，
  // 人眼先看到狗、再回头找自己。这里在他脚下钉一圈**断续的金环**：整圈＝怪的族色环，
  // 纯红＝Boss 的威胁环，只有「虚线 + 极慢转动」是只属于玩家的读法（像地上画的一圈记号）。
  function drawHeroMark(px, py, t) {
    const cx = px + TILE / 2;
    const cy = py + TILE * 0.8;
    const r = Math.max(TILE * 0.34, 5);
    const dash = Math.max(2, TILE * 0.11);
    const breathe = 0.72 + 0.28 * Math.sin(t / 1300);
    ctx.save();
    ctx.lineWidth = Math.max(1.3, TILE * 0.045);
    // 08:2x 加一档（用户「全做」）：0.38+0.22 在 32px 缩略档上只剩一条若有若无的线，
    // 实测截到手机尺寸要盯着看才找得到。抬到 0.5+0.28，峰值 0.78——仍然压在地板亮度之下。
    ctx.strokeStyle = 'rgba(255, 216, 132, ' + (0.5 + breathe * 0.28).toFixed(3) + ')';
    ctx.setLineDash([dash, dash * 0.92]);
    ctx.lineDashOffset = -((t / 90) % (dash * 1.92));
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, r * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 落脚残影（2026-12-01 用户「全做」第三项）：走路时身后留一串极淡的暖光。
  // 它不是特效，是「他刚从哪儿过来」的读数——房间再挤，顺着这串光点也能追到人。
  // 只在他真的在走时留（disp 与目标格没重合），站着不动不留，切层清空。
  // 2026-12-01 19:4x 调参：间距 0.42→0.30 格、寿命 360→500ms、上限 5→8 点——
  // 原来走两步才落一个点、半秒前就没了，长走廊会断成几截；现在连续直行是一整条尾巴。
  // 20:0x 把四个数搬进 data.js：它们是步速的函数（加速/传送要跟着改），量具也读同一份。
  const heroTrail = [];
  const TRAIL = (window.GAME_DATA && window.GAME_DATA.trail) || { gap: 0.3, lifeMs: 500, max: 8, alpha: 0.9, falloff: 0.7 };
  function pushHeroTrail(x, y, t) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const last = heroTrail[heroTrail.length - 1];
    if (last && Math.abs(last.x - x) + Math.abs(last.y - y) < TRAIL.gap) return;
    heroTrail.push({ x: x, y: y, t: t });
    if (heroTrail.length > TRAIL.max) heroTrail.shift();
  }
  function drawHeroTrail(t) {
    while (heroTrail.length && t - heroTrail[0].t > TRAIL.lifeMs) heroTrail.shift();
    if (!heroTrail.length) return;
    ctx.save();
    for (const p of heroTrail) {
      const k = 1 - (t - p.t) / TRAIL.lifeMs;   // 1 → 0
      if (k <= 0) continue;
      // 落脚点画成一小片横椭圆（脚印的读法），不是圆点——圆点太像掉在地上的金币/药水。
      // 强度曲线：k^0.7 而不是 k 或 k²。线性衰减到 300ms 时只剩 0.28（像素量具在身后两格量到 2 个点），
      // k² 更早熄；k^0.7 让尾巴前半段保持 0.4 以上、末梢仍然平滑归零。
      const rx = TILE * (0.1 + 0.12 * k);
      ctx.fillStyle = 'rgba(255, 214, 130, ' + (TRAIL.alpha * Math.pow(k, TRAIL.falloff)).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(p.x * TILE + TILE / 2, p.y * TILE + TILE * 0.8, rx, rx * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 主角的「自发光」，按层的明暗给量：锈塔 0.13 几乎看不见，无名塔后段 0.42 才到 0.11。
  // 只靠脚下那圈环，人在最深的几层仍是一块影子；这层暖光把「他站的那一格」从地板上微微托起来。
  // 上限压得很死（0.11）：它是背景光，不许把勇者变成一盏灯——灯是塔里 NPC 与火把的语义。
  function drawHeroGlow(px, py) {
    const mood = lookOf(lastFloor).mood;                       // 0.13 → 0.42
    const k = Math.max(0, Math.min(1, (mood - 0.13) / 0.29));
    const a = 0.035 + k * 0.075;
    const cx = px + TILE / 2;
    const cy = py + TILE * 0.56;
    const g = ctx.createRadialGradient(cx, cy, TILE * 0.16, cx, cy, TILE * 1.05);
    g.addColorStop(0, 'rgba(255, 226, 160, ' + a.toFixed(3) + ')');
    g.addColorStop(0.55, 'rgba(255, 214, 130, ' + (a * 0.42).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(255, 214, 130, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - TILE * 0.55, py - TILE * 0.55, TILE * 2.1, TILE * 2.1);
  }

  // 主角位图/剪影都画不出来时的最后一道：亮描边的小人，只求「看得见、认得出」。
  // 两条约束：①底色不能是近黑（兜底棋盘的地面也是近黑，人会整个消失）；
  // ②不许用渐变 / 位图 / emoji——走到这里往往正是因为渐变参数坏了，兜底必须比它兜的错更结实。
  function drawHeroFallback(px, py) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const s = TILE * 0.3;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, py + TILE * 0.82, TILE * 0.34, TILE * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,216,132,0.95)';
    ctx.fillStyle = 'rgba(58,68,88,0.95)';
    ctx.lineWidth = Math.max(1.2, TILE * 0.035);
    ctx.beginPath();
    ctx.ellipse(cx, cy + s * 0.55, s * 0.66, s * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,216,132,0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy - s * 0.78, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPlayer(px, py, t) {
    const heroImg = pickMinionBmp(HERO_BMP, false);
    if (heroImg) { drawPlayerBmp(heroImg, px, py, t); return; }
    const bob = Math.sin(t / 380) * 1.6;
    const g = ctx.createRadialGradient(px + TILE / 2, py + TILE / 2, 1, px + TILE / 2, py + TILE / 2, TILE * 0.7);
    g.addColorStop(0, 'rgba(255,215,120,0.26)');
    g.addColorStop(1, 'rgba(255,215,120,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - TILE * 0.2, py - TILE * 0.2, TILE * 1.4, TILE * 1.4);
    groundShadow(px, py, TILE * 0.28, 0.45);

    let sx = 1, sy = 1;
    const dx = Math.abs(disp.x - (disp._tx || disp.x));
    const dy = Math.abs(disp.y - (disp._ty || disp.y));
    if (dx > 0.05) { sx = 1.08; sy = 0.94; }
    else if (dy > 0.05) { sx = 0.94; sy = 1.08; }
    const s = TILE / 48;
    const PL = PLAYER_LIGHT;
    const ink = '#0b0e16';
    ctx.save();
    ctx.translate(px + TILE / 2, py + TILE / 2 + bob);
    ctx.scale(sx * face * s, sy * s);

    // 斗篷： hem 有开衩（负空间，打破呆板对称）
    const body = (gr) => {
      ctx.beginPath();
      ctx.moveTo(-9 - gr, 12);
      ctx.quadraticCurveTo(-10.5 - gr, 0, -7 - gr, -7);
      ctx.quadraticCurveTo(-5 - gr, -10.5, 0, -10.5);
      ctx.quadraticCurveTo(5 + gr, -10.5, 7 + gr, -7);
      ctx.quadraticCurveTo(10.5 + gr, 0, 9 + gr, 12);
      ctx.lineTo(4 + gr, 12);
      ctx.lineTo(2.5 + gr, 8.5);
      ctx.lineTo(1 + gr, 12);
      ctx.closePath();
      ctx.fill();
    };
    // 头 + 金发（2026-12-01 去兜帽）。原来是「圆颅 + 歪向左的尖角」兜帽——那正是用户说的
    // 「主人公的图标是个斗篷」。位图加载失败时这层是唯一可见的主角，所以它也不能再是兜帽：
    // 现在露脸，顶上一块暖金短发，金发是 32px 下的识别色（和小怪全冷色剪影分开）。
    const head = (gr) => {
      ctx.beginPath();
      ctx.ellipse(0, -13.4, 4.9 + gr, 5.1 + gr, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    const hair = (gr) => {
      // 上半颅 + 两片鬓角：不做尖顶、不做长披，只看得出是「短发」
      ctx.beginPath();
      ctx.ellipse(0, -14.6 - gr, 5.3 + gr, 4.4 + gr, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-5.2 - gr, -14.8);
      ctx.lineTo(-4.5 - gr, -10.6);
      ctx.lineTo(-2.8 - gr, -10.8);
      ctx.lineTo(-3.1 - gr, -14.4);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(5.2 + gr, -14.8);
      ctx.lineTo(4.5 + gr, -10.6);
      ctx.lineTo(2.8 + gr, -10.8);
      ctx.lineTo(3.1 + gr, -14.4);
      ctx.closePath();
      ctx.fill();
    };
    // ① 金 rim 底版（右上偏移 1.2px）② 近黑本体 ③ 肤色头 ④ 金发
    ctx.fillStyle = PL[1] + '0.8)';
    ctx.save(); ctx.translate(1.2, -1.2); body(0); hair(0); head(0); ctx.restore();
    ctx.fillStyle = ink;
    body(0);
    ctx.fillStyle = '#2b201a';
    head(0);
    ctx.fillStyle = '#e0b160';
    hair(0);

    // 金瞳（全塔唯一暖光源——脸不再是黑洞，两点金自己就跳出来）
    ctx.fillStyle = '#04060b';
    ctx.beginPath();
    ctx.ellipse(0, -13.2, 3.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PL[1] + '1)';
    ctx.beginPath();
    ctx.arc(-1.7, -13.7, 1.15, 0, Math.PI * 2);
    ctx.arc(1.7, -13.7, 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.arc(-1.7, -14.0, 0.4, 0, Math.PI * 2);
    ctx.arc(1.7, -14.0, 0.4, 0, Math.PI * 2);
    ctx.fill();

    // 侧挎短剑：金描一圈再盖墨（勾勒独立于斗篷的轮廓）
    ctx.strokeStyle = PL[1] + '0.75)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(6, 4); ctx.lineTo(12.5, -7);
    ctx.moveTo(4.8, 1.2); ctx.lineTo(8.2, 3.2);
    ctx.stroke();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(6, 4); ctx.lineTo(12.5, -7);
    ctx.moveTo(4.8, 1.2); ctx.lineTo(8.2, 3.2);
    ctx.stroke();
    ctx.restore();
  }

  // 凹龛（2026-12-04 用户报障「对话完之后站在墙的背景上」）：
  // 教学人说完话退进墙里挖出来的一格（data.js 的 npcs.aside）。那格三面是墙，
  // drawAO 对每面墙压掉 0.42 格 × 0.55 黑 ⇒ 整格几乎全黑，玩家读成「她被塞进墙里」。
  // 判据用「四邻至少 3 面墙」，不认坐标——换布局时不用跟着改。
  function nicheAt(map, x, y) {
    if (!map || !map[y]) return false;
    let walls = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c = map[y + dy] && map[y + dy][x + dx];
      if (c === '#' || c === 'x' || c === undefined) walls++;
    }
    return walls >= 3;
  }
  // 石板：比地板亮一档的暖灰，四边压深（嵌在墙里，不能浮起来），中间一道横缝。
  // 目的不是「好看」，是让凹龛的地面和墙在**一眼**里分成两套纹理。
  function drawNicheSlab(px, py) {
    const pad = Math.max(1, TILE * 0.05);
    const g = ctx.createLinearGradient(px, py, px, py + TILE);
    g.addColorStop(0, 'rgba(214,201,178,0.34)');
    g.addColorStop(0.55, 'rgba(166,155,136,0.26)');
    g.addColorStop(1, 'rgba(126,117,102,0.20)');
    ctx.fillStyle = g;
    ctx.fillRect(px + pad, py + pad, TILE - pad * 2, TILE - pad * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = Math.max(1, TILE * 0.035);
    ctx.strokeRect(px + pad, py + pad, TILE - pad * 2, TILE - pad * 2);
    ctx.strokeStyle = 'rgba(255,246,226,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + pad, py + TILE * 0.5);
    ctx.lineTo(px + TILE - pad, py + TILE * 0.5);
    ctx.stroke();
  }

  // 第 1 层教学 NPC（2026-12-08 二次换人：精灵，原老者/薇洛）：棋盘上的剧情 NPC，不是怪。
  // 精灵＝第六位工匠散成的一点冷光：跟着玩家、给指点、打不了怪（用户口径）。
  // 与勇者必须 30px 下两两可分——勇者是暖金实身（露脸短发 + 短剑 + 金瞳、贴地走路）；
  // 精灵是**悬浮的冷光灵体**：不贴地（接地影极淡）、没有提灯与长袍，
  // 芯是亮白核、晕是魂青——全作唯一的「冷光非实体」，一眼读出「这不是活人也不会打」。
  const ELDER_LIGHT = ['#bfe4ff', 'rgba(159,216,255,'];
  function drawElder(px, py, t) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const s = TILE / 48;
    const EL = ELDER_LIGHT;
    const bob = Math.sin(t / 620 + px * 0.05) * 1.4;   // 悬浮：上下浮动比走路小人更明显

    // 接地影：灵体不踩地，只留一小团很淡的冷雾示意位置（不像勇者那种实影）
    groundShadow(px, py, TILE * 0.2, 0.18);
    // 友军环：整圈、魂青、慢呼吸——与 Boss 的红色威胁环是两套语言
    const p = 0.86 + Math.sin(t / 700) * 0.14;
    ctx.strokeStyle = 'rgba(159,216,255,' + (0.18 + p * 0.18).toFixed(2) + ')';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx, py + TILE * 0.84, TILE * 0.32 * p, TILE * 0.12 * p, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 身后一层很淡的冷光，把他从暗墙上剥出来
    const hg = ctx.createRadialGradient(cx, cy + bob, 1, cx, cy + bob, TILE * 0.62);
    hg.addColorStop(0, 'rgba(159,216,255,0.3)');
    hg.addColorStop(0.55, 'rgba(159,216,255,0.1)');
    hg.addColorStop(1, 'rgba(159,216,255,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(px - TILE * 0.12, py - TILE * 0.12, TILE * 1.24, TILE * 1.24);

    // 位图优先（同小怪/主角管线，ELDER_*.webp 文件名不变、内容已是精灵）；未就绪退回手绘
    const eImg = pickMinionBmp(ELDER_BMP, false);
    if (eImg) {
      const eSize = TILE * 1.02;
      ctx.save();
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(cx, cy + bob);
      ctx.drawImage(eImg, -eSize / 2, -eSize / 2, eSize, eSize);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(cx, cy + bob);
    ctx.scale(s, s);

    // 外晕：两层同心冷光（呼吸明暗），灵体的「身体」就是光本身
    const glowR = 13 + Math.sin(t / 460) * 1.2;
    let g2 = ctx.createRadialGradient(0, 0, 1, 0, 0, glowR);
    g2.addColorStop(0, EL[1] + '0.5)');
    g2.addColorStop(0.55, EL[1] + '0.16)');
    g2.addColorStop(1, EL[1] + '0)');
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.arc(0, 0, glowR, 0, Math.PI * 2); ctx.fill();
    // 灵体轮廓：水滴形（上尖下圆），半透明魂青——不是长袍（无直边、无下摆开衩）
    ctx.fillStyle = EL[1] + '0.34)';
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.quadraticCurveTo(8, -4, 8.6, 4);
    ctx.quadraticCurveTo(8.6, 12, 0, 12.6);
    ctx.quadraticCurveTo(-8.6, 12, -8.6, 4);
    ctx.quadraticCurveTo(-8, -4, 0, -14);
    ctx.closePath();
    ctx.fill();
    // 内芯：亮白核（他的「脸」就这一颗——不画五官，精灵没有脸）
    const core = 0.72 + Math.sin(t / 300) * 0.14;
    g2 = ctx.createRadialGradient(0, 2, 0.4, 0, 2, 5.4);
    g2.addColorStop(0, 'rgba(240,252,255,' + core.toFixed(2) + ')');
    g2.addColorStop(0.6, 'rgba(191,228,255,' + (core * 0.72).toFixed(2) + ')');
    g2.addColorStop(1, EL[1] + '0)');
    ctx.fillStyle = g2;
    ctx.beginPath(); ctx.arc(0, 2, 5.4, 0, Math.PI * 2); ctx.fill();
    // 环身三粒星点：绕体慢转，读出「这是活的、飘着的」
    for (let i = 0; i < 3; i++) {
      const a = t / 900 + (i * Math.PI * 2) / 3;
      const rx = Math.cos(a) * 11.5;
      const ry = Math.sin(a) * 4.5 + 1;
      ctx.fillStyle = 'rgba(191,228,255,' + (0.5 + 0.3 * Math.sin(a * 2)).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(rx, ry, 1.05, 0, Math.PI * 2); ctx.fill();
    }

    ctx.restore();

    // 还没说过话时，头顶挂一颗「可以聊」的气泡（2026-12-01 用户报障「一开始没看到她的对话」）。
    // 他在暗色的锈塔门厅里只是一点冷光，40px 格子上「这里有人、而且能说话」读不出来；
    // 这颗气泡替他把「这里有事」说掉。说过话之后气泡消失，只剩冷光——他已经跟着你了。
    let talked = false;
    try {
      const st = window.Engine && window.Engine.state && window.Engine.state();
      talked = !!(st && st.flags && st.flags.sisterTalk);
    } catch (e) { /* 引擎还没起来（标题页/选塔屏）时按「没说过」画，不影响 */ }
    if (!talked) {
      // 气泡 0.30×0.20 格、挂在头顶上方一小颗，不抢轮廓。
      const bw = TILE * 0.30;
      const bh = TILE * 0.20;
      const bx = cx - bw / 2;
      const by = py + TILE * 0.02 - bh - TILE * 0.06 + Math.sin(t / 520) * 1.1;
      const rad = bh * 0.26;
      ctx.save();
      ctx.fillStyle = 'rgba(9,11,17,0.86)';
      ctx.strokeStyle = 'rgba(255,224,176,0.9)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(bx + rad, by);
      ctx.lineTo(bx + bw - rad, by);
      ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + rad);
      ctx.lineTo(bx + bw, by + bh - rad);
      ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - rad, by + bh);
      ctx.lineTo(bx + bw * 0.62, by + bh);
      ctx.lineTo(bx + bw * 0.5, by + bh + TILE * 0.10);
      ctx.lineTo(bx + bw * 0.38, by + bh);
      ctx.lineTo(bx + rad, by + bh);
      ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - rad);
      ctx.lineTo(bx, by + rad);
      ctx.quadraticCurveTo(bx, by, bx + rad, by);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,232,196,0.95)';
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(cx + i * bw * 0.24, by + bh * 0.46, Math.max(0.6, TILE * 0.022), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 公主薇拉（2026-12-15 用户：「公主在地图上的图标太丑陋了要更换」）：终层 `T` 格的剧情角色。
  // 此前这里直接 `drawEmoji('👸')`——暗色扁平矢量棋盘上唯一一枚彩色 emoji 贴纸。
  // 现在走和主角/精灵同一条位图管线（VERA_128/64/32.webp，见 loadVeraBitmap），
  // 并保留一份 Canvas 矢量兜底：位图没加载完时也能立刻认出是公主（金冠 + 垂腰长发 +
  // 象牙长裙 + 玫瑰腰带 + 双手交握），不会闪回 emoji。
  // 与长姐薇洛（已退役的 SISTER：酒红披肩 + 长枪）分开：她没有武器，戴小王冠，玫瑰色光。
  const VERA_LIGHT = ['#ffd9e6', 'rgba(255,196,224,'];
  function drawPrincess(px, py, t) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const s = TILE / 48;
    const bob = Math.sin(t / 520) * 0.9;
    groundShadow(px, py, TILE * 0.3, 0.4);
    // 友军环：整圈、玫瑰粉、慢呼吸——与精灵的冷青环、勇者的虚线金环区分开
    const p = 0.86 + Math.sin(t / 700 + 1.3) * 0.14;
    ctx.strokeStyle = 'rgba(255,196,224,' + (0.18 + p * 0.2).toFixed(2) + ')';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx, py + TILE * 0.84, TILE * 0.32 * p, TILE * 0.12 * p, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 身后柔光：全塔唯一的玫瑰色，把她从暗石墙里剥出来
    const hg = ctx.createRadialGradient(cx, cy + bob, 1, cx, cy + bob, TILE * 0.64);
    hg.addColorStop(0, 'rgba(255,214,228,0.34)');
    hg.addColorStop(0.55, 'rgba(255,196,224,0.12)');
    hg.addColorStop(1, 'rgba(255,196,224,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(px - TILE * 0.14, py - TILE * 0.14, TILE * 1.28, TILE * 1.28);

    // 位图优先（与主角、精灵同管线）：按 bbox 落地，裙摆压到格底留出影子
    const vImg = pickMinionBmp(VERA_BMP, false);
    if (vImg) {
      const vSize = TILE * 1.04;
      ctx.save();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(vImg, cx - vSize / 2, py + TILE * 0.95 - vSize + bob, vSize, vSize);
      ctx.restore();
      return;
    }

    // ----- 兜底：手绘矢量（位图未就绪/加载失败时也像一位公主）-----
    ctx.save();
    ctx.translate(cx, cy + bob);
    ctx.scale(s, s);
    const ink = '#17131f';
    const ivory = '#fff4e2';
    const ivoryDim = '#e7d6bd';
    const hair = '#eec883';
    const hairHi = '#ffe6ae';
    const gold = '#f2c95e';
    const goldHi = '#ffe9a0';
    const rose = '#b0243c';
    const skin = '#ffe2cf';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.3;

    // 1) 垂在身后的长发（波浪外轮廓，宽过肩，与勇者的短金发一眼分开）
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.moveTo(-5.6, -16.6);
    ctx.quadraticCurveTo(-9.6, -11.5, -9.8, -3.5);
    ctx.quadraticCurveTo(-10.4, 2.6, -8.6, 8.8);
    ctx.quadraticCurveTo(-6.6, 7.2, -5.2, 9.4);
    ctx.quadraticCurveTo(-3.6, 6.6, -2.4, 8.2);
    ctx.lineTo(-1.6, 2.4);
    ctx.lineTo(-1.6, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(5.6, -16.6);
    ctx.quadraticCurveTo(9.6, -11.5, 9.8, -3.5);
    ctx.quadraticCurveTo(10.4, 2.6, 8.6, 8.8);
    ctx.quadraticCurveTo(6.6, 7.2, 5.2, 9.4);
    ctx.quadraticCurveTo(3.6, 6.6, 2.4, 8.2);
    ctx.lineTo(1.6, 2.4);
    ctx.lineTo(1.6, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 发丝高光（左缘一缕）
    ctx.fillStyle = hairHi;
    ctx.beginPath();
    ctx.moveTo(-7.4, -10.5);
    ctx.quadraticCurveTo(-8.6, -2.5, -7.4, 6.2);
    ctx.quadraticCurveTo(-6.4, -1.5, -6.2, -10.2);
    ctx.closePath();
    ctx.fill();

    // 2) 长裙（A 字，裙摆落到格底；右半压一层阴影，左侧留高光）
    ctx.fillStyle = ivory;
    ctx.beginPath();
    ctx.moveTo(-3.4, 2.6);
    ctx.quadraticCurveTo(-7.6, 9.4, -10.2, 15.4);
    ctx.quadraticCurveTo(-6.4, 17.0, -3.2, 15.9);
    ctx.quadraticCurveTo(0, 17.2, 3.2, 15.9);
    ctx.quadraticCurveTo(6.4, 17.0, 10.2, 15.4);
    ctx.quadraticCurveTo(7.6, 9.4, 3.4, 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = ivoryDim;
    ctx.beginPath();
    ctx.moveTo(1.4, 1.2);
    ctx.lineTo(12, 16.8);
    ctx.lineTo(1.6, 17.6);
    ctx.lineTo(-1.2, 9.5);
    ctx.closePath();
    ctx.fill();
    // 裙摆金边（两道，顺着下摆弧线）
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-10.6, 13.2);
    ctx.quadraticCurveTo(-5, 15.4, 0, 14.6);
    ctx.quadraticCurveTo(5, 15.4, 10.6, 13.2);
    ctx.stroke();
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(-10.2, 14.5);
    ctx.quadraticCurveTo(-5, 16.6, 0, 15.8);
    ctx.quadraticCurveTo(5, 16.6, 10.2, 14.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-3.4, 2.6);
    ctx.quadraticCurveTo(-7.6, 9.4, -10.2, 15.4);
    ctx.quadraticCurveTo(-6.4, 17.0, -3.2, 15.9);
    ctx.quadraticCurveTo(0, 17.2, 3.2, 15.9);
    ctx.quadraticCurveTo(6.4, 17.0, 10.2, 15.4);
    ctx.quadraticCurveTo(7.6, 9.4, 3.4, 2.6);
    ctx.stroke();

    // 3) 上身（束腰象牙裙）+ 玫瑰腰带与蝴蝶结
    ctx.fillStyle = ivory;
    ctx.beginPath();
    ctx.moveTo(-4.2, -4.6);
    ctx.quadraticCurveTo(-4.4, -1.2, -3.5, 2.8);
    ctx.lineTo(3.5, 2.8);
    ctx.quadraticCurveTo(4.4, -1.2, 4.2, -4.6);
    ctx.quadraticCurveTo(2.2, -5.6, 0, -5.4);
    ctx.quadraticCurveTo(-2.2, -5.6, -4.2, -4.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = rose;
    ctx.beginPath();
    ctx.rect(-3.7, 1.8, 7.4, 2.5);
    ctx.fill();
    ctx.stroke();
    // 腰带结（左侧）与垂下的两条飘带
    ctx.beginPath();
    ctx.moveTo(-2.9, 3.0);
    ctx.quadraticCurveTo(-5.6, 1.0, -6.2, 3.0);
    ctx.quadraticCurveTo(-5.6, 5.0, -2.9, 3.9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-3.0, 3.3);
    ctx.lineTo(-4.8, 8.2);
    ctx.lineTo(-3.5, 8.0);
    ctx.lineTo(-2.6, 4.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 4) 双手在胸前交握（没有握任何武器）
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(0, -1.0, 2.5, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-0.4, -2.6);
    ctx.lineTo(-0.4, 0.4);
    ctx.stroke();

    // 5) 脖子与头（浅肤色、垂眼的表情——她被关在这里）
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.rect(-1.5, -6.8, 3, 2.8);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, -11.2, 4.5, 5.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 刘海与鬓发（盖在额头上，露出脸）
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.moveTo(-4.9, -12.2);
    ctx.quadraticCurveTo(-5.2, -17.3, 0, -17.7);
    ctx.quadraticCurveTo(5.2, -17.3, 4.9, -12.2);
    ctx.quadraticCurveTo(3.4, -15.4, 1.6, -14.2);
    ctx.quadraticCurveTo(0.4, -15.9, -1.4, -14.4);
    ctx.quadraticCurveTo(-3.4, -15.2, -4.9, -12.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 两缕垂在脸侧的鬓发
    ctx.beginPath();
    ctx.moveTo(-4.8, -11.4);
    ctx.quadraticCurveTo(-5.8, -7.6, -4.6, -4.8);
    ctx.quadraticCurveTo(-3.8, -8.0, -3.8, -11.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(4.8, -11.4);
    ctx.quadraticCurveTo(5.8, -7.6, 4.6, -4.8);
    ctx.quadraticCurveTo(3.8, -8.0, 3.8, -11.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 眼睛（两点深色 + 高光）与小嘴
    ctx.fillStyle = '#2a2438';
    ctx.beginPath();
    ctx.ellipse(-1.75, -10.7, 0.72, 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(1.75, -10.7, 0.72, 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(-1.55, -11.0, 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(1.95, -11.0, 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#a84a63';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-0.9, -8.3);
    ctx.quadraticCurveTo(0, -7.8, 0.9, -8.3);
    ctx.stroke();

    // 6) 小王冠（三尖 + 中央玫瑰宝石）——全塔唯一戴冠的人
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.2;
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.moveTo(-4.6, -16.4);
    ctx.lineTo(-4.2, -20.4);
    ctx.lineTo(-2.2, -18.6);
    ctx.lineTo(0, -22.2);
    ctx.lineTo(2.2, -18.6);
    ctx.lineTo(4.2, -20.4);
    ctx.lineTo(4.6, -16.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = goldHi;
    ctx.beginPath();
    ctx.rect(-4.0, -17.4, 8.0, 0.9);
    ctx.fill();
    ctx.fillStyle = rose;
    ctx.beginPath();
    ctx.arc(0, -18.6, 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  // ---------- 氛围：低频小生物（萤火虫/飞蛾/蝙蝠/锁芯尘埃） ----------
  // 取代旧「余烬粒子」：那是每 0.5s 一颗的静止黄点，看着像屏幕脏了。
  // 现在：同屏最多 2~3 只、十几秒才来一只；进场 → 悬停漫游 → 离场；
  // 玩家走近 1.7 格内、或正在移动，就近的会受惊加速飞走（蝙蝠是快速掠过的剪影，不停留、不受惊）。
  // Settings.critters = false 时不再出生（已有的自然飞完）。
  let crittersEnabled = () => !(window.__tmCfg && window.__tmCfg.critters === false);
  function pickEdgeTarget(x, y) {
    // 选一个屏幕外的离场点，返回归一化方向
    const edge = (Math.random() * 4) | 0;
    const tx = edge === 0 ? -TILE : edge === 1 ? TILE * COLS + TILE : x;
    const ty = edge === 2 ? -TILE : edge === 3 ? TILE * ROWS + TILE : y;
    const d = Math.max(1, Math.hypot(tx - x, ty - y));
    return [(tx - x) / d, (ty - y) / d];
  }

  function spawnCritter(kindForce) {
    const SW = TILE * COLS, SH = TILE * ROWS;
    const mode = ambient.mode;
    let kind = 'firefly';
    if (mode === 'core') kind = 'wisp'; // 锁芯：逆时针慢转的尘埃幽灵
    else if (mode === 'mist') kind = 'moth';
    else if (mode === 'boss') kind = Math.random() < 0.6 ? 'bat' : 'ember';
    else if (Math.random() < 0.2) kind = 'ember'; // 火把层偶尔一颗真火星，压低频
    if (kindForce) kind = kindForce;
    const edge = (Math.random() * 4) | 0;
    const m = TILE * 0.4;
    const c = {
      kind,
      x: edge === 0 ? -m : edge === 1 ? SW + m : Math.random() * SW,
      y: edge === 0 || edge === 1 ? Math.random() * SH : (edge === 2 ? -m : SH + m),
      vx: 0, vy: 0,
      born: simT,
      seed: Math.random() * 100,
      state: 'fly', // fly（进场）→ hover（悬停漫游）→ leave（离场）/ scare（受惊离场）
      hoverT: 0,
      hoverDur: kind === 'bat' || kind === 'ember' ? 0 : 6 + Math.random() * 7,
      wing: Math.random() * Math.PI * 2,
      glowT: Math.random() * 3, // 萤火虫的呼吸明灭
      spin: 0, // wisp 的逆时针相位
      speed: kind === 'bat' ? 150 : kind === 'moth' ? 40 : kind === 'wisp' ? 14 : 24,
    };
    // 朝屏幕内一个随机点飞
    const tx = SW * (0.2 + Math.random() * 0.6), ty = SH * (0.2 + Math.random() * 0.6);
    const d = Math.max(1, Math.hypot(tx - c.x, ty - c.y));
    c.vx = (tx - c.x) / d; c.vy = (ty - c.y) / d;
    ambient.critters.push(c);
  }

  // 受惊涟漪的配色：按生物种类取同色系
  function scareColor(kind) {
    return kind === 'moth' ? 'rgba(198,176,255,0.75)' : kind === 'wisp' ? 'rgba(160,232,220,0.75)' : 'rgba(255,232,150,0.8)';
  }

  function updateAmbient(dt) {
    // 2026-12-13 自检：7e0d852 把棋盘从 11×11 改成竖屏长方形时，其余函数里的
    // `const S = TILE * SIZE` 都换成了 SW/SH，唯独这里漏了 —— `S` 成了未定义变量，
    // 每帧抛 ReferenceError 被 layer('ambient') 兜住，等于**整套氛围小生物从来没能跑起来**。
    const SW = TILE * COLS, SH = TILE * ROWS;
    // 出生节奏：比旧余烬慢一个量级——约 11~15s 一只，同屏上限 2~3
    if (crittersEnabled()) {
      const rate = ambient.mode === 'boss' ? 15000 : ambient.mode === 'mist' ? 13000 : ambient.mode === 'core' ? 16000 : 11000;
      ambient.spawnAcc += dt;
      const cap = ambient.mode === 'boss' ? 2 : 3;
      if (ambient.spawnAcc > rate && ambient.critters.length < cap) {
        ambient.spawnAcc = 0;
        spawnCritter();
      }
    }
        const px = (disp._tx != null ? disp._tx : disp.x) * TILE + TILE / 2;
    const py = (disp._ty != null ? disp._ty : disp.y) * TILE + TILE / 2;
    const moving = disp._moving === true; // 玩家正在走路 → 附近生物立刻惊飞
    const s = dt / 1000;
    for (let i = ambient.critters.length - 1; i >= 0; i--) {
      const c = ambient.critters[i];
      // 翅膀频率：蝙蝠约 12Hz、飞蛾约 5Hz（firefly/wisp 不用翅膀，靠 glowT 呼吸）
      c.wing += dt * (c.kind === 'bat' ? 0.012 : c.kind === 'moth' ? 0.01 : 0.004);
      if (c.kind === 'wisp') c.spin += dt / 1400;

      // 受惊＝「你动了它才跑」：只有玩家**移动中**才惊飞、才留一圈涟漪（2026-12-13 用户报障改）
      // 旧条件是 dd<1.7 格不看 moving ⇒ 玩家站着不动、生物自己飘过来就把自己吓飞了：
      // 屏幕上凭空冒一个黄圈又消失，没有可读的因果，还容易和打击/遗物的金色冲击环混淆。
      // 现在静止时只做极轻的避让：贴到脸上（<0.9 格）就缓缓飘开 —— 不出圈、不加速、不响。
      // 蝙蝠/火星不停留（hoverDur=0），永远不受惊。
      if (c.state === 'fly' || c.state === 'hover') {
        const dd = Math.hypot(px - c.x, py - c.y);
        if (moving && dd < TILE * 2.2 && (c.state === 'hover' || c.hoverDur > 0)) {
          const d = Math.max(1, dd);
          c.vx = (c.x - px) / d; c.vy = (c.y - py) / d;
          c.state = 'scare';
          // 受惊瞬间一圈同色涟漪：让「飞走」有可见的起跳点
          ringPx(c.x, c.y, scareColor(c.kind));
          if (scareCb) scareCb();
        } else if (!moving && c.state === 'hover' && dd < TILE * 0.9) {
          // 贴脸避让：只把朝向改成远离玩家，速度仍是 hover 的慢速 —— 读作「它没注意到你」
          const d = Math.max(1, dd);
          c.vx = (c.x - px) / d; c.vy = (c.y - py) / d;
        }
      }

      if (c.state === 'fly') {
        // 进场：朝目标点飞，速度略快；进入屏幕腹地后转悬停（蝙蝠/火星直接转离场）
        const sp = c.speed * 1.6;
        c.x += c.vx * sp * s;
        c.y += c.vy * sp * s;
        const inner = c.x > TILE && c.x < SW - TILE && c.y > TILE && c.y < SH - TILE;
        if (inner) {
          if (c.hoverDur > 0) { c.state = 'hover'; c.hoverT = 0; }
          else { const [dx2, dy2] = pickEdgeTarget(c.x, c.y); c.vx = dx2; c.vy = dy2; c.state = 'leave'; }
        }
        if (c.x < -TILE * 1.5 || c.x > SW + TILE * 1.5 || c.y < -TILE * 1.5 || c.y > SH + TILE * 1.5) {
          ambient.critters.splice(i, 1); continue;
        }
      } else if (c.state === 'hover') {
        // 悬停漫游：缓慢蛇形转向，像生物在原地打转
        c.hoverT += dt;
        const baseA = Math.atan2(c.vy, c.vx);
        const wa = baseA + Math.sin(simT / 800 + c.seed) * 0.02 * (dt / 16.7);
        const sp = c.speed * (0.6 + 0.4 * Math.sin(simT / 1300 + c.seed * 2));
        c.vx = Math.cos(wa); c.vy = Math.sin(wa);
        c.x += c.vx * sp * s;
        c.y += c.vy * sp * s;
        // 停留时间到或漂到屏幕边缘 → 离场
        if (c.hoverT > c.hoverDur * 1000 || c.x < TILE * 0.4 || c.x > SW - TILE * 0.4 || c.y < TILE * 0.4 || c.y > SH - TILE * 0.4) {
          const [dx2, dy2] = pickEdgeTarget(c.x, c.y);
          c.vx = dx2; c.vy = dy2; c.state = 'leave';
        }
      } else { // leave / scare：径直飞出屏幕，scare 会加速，像被惊到
        const boost = c.state === 'scare' ? Math.min(2.6, 1 + (simT - (c.scareAt || simT)) / 600) : 1;
        if (c.state === 'scare' && !c.scareAt) c.scareAt = simT;
        const sp = c.speed * (c.kind === 'bat' ? 1.4 : 2.2) * boost;
        c.x += c.vx * sp * s;
        c.y += c.vy * sp * s;
        if (c.x < -TILE * 1.5 || c.x > SW + TILE * 1.5 || c.y < -TILE * 1.5 || c.y > SH + TILE * 1.5) {
          ambient.critters.splice(i, 1); continue;
        }
      }

      // ---- 绘制 ----
      ctx.save();
      if (c.kind === 'firefly') {
        // 呼吸明灭的光点 + 一小段尾迹
        c.glowT += dt / 1000;
        const pulse = 0.5 + 0.5 * Math.sin(c.glowT * 2.1 + c.seed);
        const a = 0.35 + pulse * 0.65;
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, TILE * 0.34);
        g.addColorStop(0, 'rgba(255,238,150,' + (a * 0.5).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,238,150,0)');
        ctx.fillStyle = g;
        ctx.fillRect(c.x - TILE * 0.34, c.y - TILE * 0.34, TILE * 0.68, TILE * 0.68);
        const tr = 0.55 + 0.45 * Math.sin(c.glowT * 2.1 + c.seed);
        ctx.fillStyle = 'rgba(255,246,190,' + (a * tr).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(c.x, c.y, Math.max(1, TILE * 0.035), 0, Math.PI * 2);
        ctx.fill();
        const bx = c.x - c.vx * TILE * 0.22, by = c.y - c.vy * TILE * 0.22;
        ctx.fillStyle = 'rgba(255,240,160,' + (a * 0.35).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(bx, by, Math.max(0.5, TILE * 0.02), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      } else if (c.kind === 'moth') {
        // 雾层飞蛾：两只扑动的小翅膀，淡紫，头朝移动方向
        const fl = Math.sin(c.wing * Math.PI);
        const wingA = 0.55 + fl * 0.45;
        ctx.translate(c.x, c.y);
        ctx.rotate(Math.atan2(c.vy, c.vx) + Math.PI / 2);
        ctx.fillStyle = 'rgba(196,176,255,' + (0.62 + fl * 0.2).toFixed(2) + ')';
        for (const sgn of [-1, 1]) {
          ctx.save();
          ctx.scale(sgn, 1);
          ctx.rotate(wingA * 0.9);
          ctx.beginPath();
          ctx.ellipse(TILE * 0.13, -TILE * 0.02, TILE * 0.14, TILE * 0.068, 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = 'rgba(222,210,255,0.9)';
        ctx.beginPath();
        ctx.ellipse(0, 0, TILE * 0.038, TILE * 0.062, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (c.kind === 'bat') {
        // Boss 层蝙蝠：灰紫剪影快速掠过，红眼两点（比地板亮半档才看得见）
        const fl = Math.sin(c.wing * Math.PI * 2);
        const ws = TILE * 0.19;
        ctx.translate(c.x, c.y);
        ctx.rotate(Math.atan2(c.vy, c.vx) + Math.PI / 2);
        ctx.fillStyle = 'rgba(74,62,98,0.95)';
        ctx.beginPath();
        ctx.moveTo(0, TILE * 0.06);
        ctx.quadraticCurveTo(-ws * 0.5, -TILE * 0.02 - fl * ws * 0.8, -ws, fl * ws * 0.55);
        ctx.quadraticCurveTo(-ws * 0.4, TILE * 0.02, 0, TILE * 0.02);
        ctx.quadraticCurveTo(ws * 0.4, TILE * 0.02, ws, fl * ws * 0.55);
        ctx.quadraticCurveTo(ws * 0.5, -TILE * 0.02 - fl * ws * 0.8, 0, TILE * 0.06);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,110,80,0.6)';
        ctx.beginPath();
        ctx.arc(-TILE * 0.026, -TILE * 0.006, TILE * 0.016, 0, Math.PI * 2);
        ctx.arc(TILE * 0.026, -TILE * 0.006, TILE * 0.016, 0, Math.PI * 2);
        ctx.fill();
      } else if (c.kind === 'wisp') {
        // 锁芯尘埃幽灵：一粒淡青光晕裹着微尘，绕着自己的中心逆时针慢转
        c.glowT += dt / 1000;
        const pulse = 0.5 + 0.5 * Math.sin(c.glowT * 1.4 + c.seed);
        const ox = Math.cos(c.spin * Math.PI * 2) * TILE * 0.1;
        const oy = Math.sin(c.spin * Math.PI * 2) * TILE * 0.1;
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(c.x + ox, c.y + oy, 0, c.x + ox, c.y + oy, TILE * 0.4);
        g.addColorStop(0, 'rgba(178,232,255,' + (0.3 + pulse * 0.3).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(178,232,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(c.x - TILE * 0.4, c.y - TILE * 0.4, TILE * 0.8, TILE * 0.8);
        // 两粒绕转的微尘，一明一暗
        for (let k = 0; k < 2; k++) {
          const ph = c.spin * Math.PI * 2 + k * Math.PI;
          const dx = Math.cos(ph) * TILE * 0.12, dy = Math.sin(ph) * TILE * 0.12;
          ctx.fillStyle = 'rgba(214,244,255,' + (0.4 + pulse * 0.4).toFixed(3) + ')';
          ctx.beginPath();
          ctx.arc(c.x + dx, c.y + dy, Math.max(0.8, TILE * 0.02), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      } else { // ember：压低频的真火星，偶尔一颗，微升微灭
        const age = simT - c.born;
        const p = Math.min(1, age / 5000);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,180,90,' + (0.42 * (1 - p)).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(c.x, c.y, 1.6 + TILE * 0.012, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();
    }
  }

  function drawAmbientOverlay() {
    // 塔的常驻色（2026-11-28 主题轮）：整屏压一层极淡的塔色，跟着呼吸缓慢起伏。
    // 它只在暗部起作用——亮处的道具与数字不受影响，但三座塔的「空气」是三种温度。
    const paint = paintOf(lastFloor);
    if (paint && paint.overlay) {
      const m = /rgba?\(([^)]+)\)/.exec(paint.overlay);
      if (m) {
        const p = m[1].split(',').map(Number);
        const a = (p[3] || 0.05) * (0.82 + Math.sin(performance.now() / 2600) * 0.18);
        ctx.fillStyle = `rgba(${p[0]},${p[1]},${p[2]},${a.toFixed(3)})`;
        ctx.fillRect(0, 0, TILE * COLS, TILE * ROWS);
      }
    }
    if (ambient.mode === 'boss') {
      const a = 0.05 + Math.sin(performance.now() / 900) * 0.03;
      const g = ctx.createRadialGradient(TILE * COLS / 2, TILE * ROWS / 2, TILE * 2, TILE * COLS / 2, TILE * ROWS / 2, TILE * Math.max(COLS, ROWS) * 0.75);
      g.addColorStop(0, 'rgba(255,40,40,0)');
      g.addColorStop(1, `rgba(255,30,30,${a.toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, TILE * COLS, TILE * ROWS);
    } else if (ambient.mode === 'mist') {
      const g = ctx.createRadialGradient(TILE * COLS / 2, TILE * ROWS / 2, TILE * 2, TILE * COLS / 2, TILE * ROWS / 2, TILE * Math.max(COLS, ROWS) * 0.72);
      g.addColorStop(0, 'rgba(120,90,255,0)');
      g.addColorStop(1, 'rgba(120,90,255,0.07)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, TILE * COLS, TILE * ROWS);
    }
  }

  // ---------- 特效 ----------
  let lastDt = 16;
  let lastNow = 0;

  function updateFx() {
    for (let i = flashes.length - 1; i >= 0; i--) if (simT - flashes[i].start > flashes[i].dur) flashes.splice(i, 1);
    for (let i = rings.length - 1; i >= 0; i--) if (simT - rings[i].start > rings[i].dur) rings.splice(i, 1);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (simT - p.start > p.life) { particles.splice(i, 1); continue; }
      p.vy += p.grav * lastDt / 1000;
      p.x += p.vx * lastDt / 1000;
      p.y += p.vy * lastDt / 1000;
    }
    for (let i = floats.length - 1; i >= 0; i--) if (simT - floats[i].start > floats[i].dur) floats.splice(i, 1);
    for (let i = levelCards.length - 1; i >= 0; i--) if (simT - levelCards[i].start > levelCards[i].dur) levelCards.splice(i, 1);
  }

  // 升级卡绘制：不随格缩放的固定字号（手机上 TILE≈33，按格缩放会掉到 7px 看不清）。
  // 位置优先角色上方，上方不够就落到脚下；左右 clamp 在画布内。
  function drawLevelCards() {
    for (const c of levelCards) {
      const p = (simT - c.start) / c.dur;
      if (p < 0 || p >= 1) continue;
      const rows = (c.info && c.info.rows) || [];
      const W = Math.min(COLS * TILE - 16, 186);
      const padY = 9;
      const titleH = 20;
      const lineH = 16;
      const H = padY * 2 + titleH + rows.length * lineH;
      const cx = Math.min(Math.max(W / 2 + 6, c.tx * TILE + TILE / 2), COLS * TILE - W / 2 - 6);
      let top = c.ty * TILE - H - 6;
      if (top < 4) top = c.ty * TILE + TILE + 6;
      if (top + H > ROWS * TILE - 2) top = Math.max(4, ROWS * TILE - H - 2);
      const x = cx - W / 2;
      // 入场 4% 轻微放大，末 18% 淡出（秒数见 LEVEL_CARD_MS / LEVEL_CARD_FADE_AT，别在这儿再写一遍）
      const a = p < 0.04 ? p / 0.04 : p > LEVEL_CARD_FADE_AT ? 1 - (p - LEVEL_CARD_FADE_AT) / (1 - LEVEL_CARD_FADE_AT) : 1;
      const pop = p < 0.04 ? 0.92 + 0.08 * (p / 0.04) : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, a));
      ctx.translate(cx, top + H / 2);
      ctx.scale(pop, pop);
      ctx.translate(-cx, -(top + H / 2));
      // 底要够实、边要够亮：这张卡是「升了这一级我变强了什么」的唯一一处，
      // 0.9 级的深棕底在暗塔里读不出层次，改成近实底 + 金色发光边。
      ctx.fillStyle = 'rgba(16,12,8,0.96)';
      roundRect(x, top, W, H, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,224,138,0.95)';
      ctx.lineWidth = 2;
      glow('rgba(255,214,110,0.55)', 10);
      roundRect(x + 1, top + 1, W - 2, H - 2, 8);
      ctx.stroke();
      noGlow();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe08a';
      ctx.font = '700 14px "Microsoft YaHei",sans-serif';
      const lv = c.info && c.info.lv != null ? c.info.lv : '';
      ctx.fillText(`升级 · Lv.${lv}`, cx, top + padY + titleH / 2);
      // 标题下的细金线：把「升级」和三行增量分开，扫一眼就知道下面三行是这次涨的数
      ctx.strokeStyle = 'rgba(255,224,138,0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 16, top + padY + titleH - 1);
      ctx.lineTo(x + W - 16, top + padY + titleH - 1);
      ctx.stroke();
      ctx.font = '700 13px "Microsoft YaHei",sans-serif';
      rows.forEach((r, i) => {
        ctx.fillStyle = r.color || '#f0e6d2';
        ctx.fillText(`${r.label} +${r.value}`, cx, top + padY + titleH + i * lineH + lineH / 2);
      });
      ctx.restore();
    }
  }

  function drawFx() {
    for (const r of rings) {
      // 延迟环（relicBeamFx 的 start=simT+N）年龄为负时跳过；
      // 负 age 会算出负半径，arc() 直接抛 IndexSizeError——主循环每帧死在同一环上，画面永久冻结
      const p = (simT - r.start) / r.dur;
      if (p <= 0) continue;
      const ease = 1 - Math.pow(1 - p, 2.2);
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3 * (1 - p) + 1;
      ctx.beginPath();
      const cx = r.px != null ? r.px : r.tx * TILE + TILE / 2;
      const cy = r.py != null ? r.py : r.ty * TILE + TILE / 2;
      // 半径硬保证非负：特效参数异常时最多不画，绝不让 arc() 抛异常炸掉整帧
      const rad = (r.px != null ? 2 : 6) + ease * r.maxR;
      if (rad > 0) {
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    for (const f of flashes) {
      const p = (simT - f.start) / f.dur;
      ctx.globalAlpha = 0.85 * (1 - p);
      ctx.fillStyle = f.color;
      ctx.fillRect(f.tx * TILE, f.ty * TILE, TILE, TILE);
    }
    for (const p of particles) {
      const age = simT - p.start;
      const k = 1 - age / p.life;
      ctx.globalAlpha = Math.max(0, k);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size * (1 + Math.min(1.2, Math.abs(p.vy) / 220)));
    }
    for (const e of floats) {
      const p = (simT - e.start) / e.dur;
      const rise = (1 - Math.pow(1 - Math.min(1, p * 1.15), 2.4)) * TILE * 1.1;
      const pop = e.big ? 1 + 0.5 * Math.pow(1 - Math.min(1, p * 3.4), 2) * Math.exp(-p * 4) : 1 + 0.22 * Math.pow(1 - Math.min(1, p * 4), 2);
      ctx.globalAlpha = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;
      ctx.fillStyle = e.color;
      // 字号只取偶数（2026-12-13）：pop 是连续动画 ⇒ 原来每一帧都换一个字号，
      // 而画布上「每个字号」都要单独建一份字模；emoji 建一次是几十毫秒的量级，
      // 实测 `+1💰` 第一次画用了 55.8ms、相邻字号各 11ms——首杀的卡顿有一半在这儿。
      // 半个像素的字号差肉眼看不出来，字模表却能少一半以上（暖机也只暖这几个字号）。
      const fs = Math.max(8, Math.round(TILE * (e.big ? 0.5 : 0.36) * pop / 2) * 2);
      ctx.font = `700 ${fs}px "Microsoft YaHei",sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.text, e.x, e.y - rise);
    }
    ctx.globalAlpha = 1;
    noGlow();
    // 升级卡画在飘字之上：飘字会飘走，卡要停住（见 levelUpFx 的来由）
    drawLevelCards();
  }

  // 自动寻路目标标记
  let targetMarker = null;
  function setTarget(tx, ty) {
    targetMarker = tx == null ? null : { tx, ty, start: performance.now() };
  }
  function drawTargetMarker() {
    if (!targetMarker) return;
    const p = ((performance.now() - targetMarker.start) % 900) / 900;
    const a = 0.32 + 0.32 * (1 - p);
    ctx.save();
    ctx.strokeStyle = `rgba(232,196,106,${a.toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = -p * 18;
    const inset = 3 + p * 2;
    roundRect(targetMarker.tx * TILE + inset, targetMarker.ty * TILE + inset, TILE - inset * 2, TILE - inset * 2, 5);
    ctx.stroke();
    ctx.restore();
  }

  // ---------- 拖动选路：路线预览 + 方向圆盘 ----------
  // 路线预览：touch.js 在拖动时把「候选路线集合 + 当前高亮」推进来，逐帧画
  let routePreview = null;
  function setRoutePreview(preview) {
    routePreview = preview; // null = 收起；{ pad, cx, cy, dirs, hot, cells, hotIdx, radius }
    dirty = true;
  }
  function drawRoutePreview() {
    if (!routePreview) return;
    const now = performance.now();
    // 1) 候选路线点串：高亮那条最亮，其余候选暗铺
    const cells = routePreview.cells || [];
    const hotIdx = routePreview.hotIdx;
    for (let gi = 0; gi < cells.length; gi++) {
      const grp = cells[gi];
      const isHot = gi === hotIdx;
      const pts = grp.pts || [];
      const t0 = grp.start || 0;
      const phase = ((now - t0) % 1000) / 1000;
      for (let i = 0; i < pts.length; i++) {
        const k = phase + i * 0.14;
        const tw = k - Math.floor(k);
        const a = isHot ? 0.32 + 0.55 * (1 - tw) : 0.16;
        const r = isHot ? TILE * (0.07 + 0.055 * (1 - tw)) : TILE * 0.05;
        ctx.fillStyle = isHot ? `rgba(159,216,255,${a.toFixed(2)})` : 'rgba(159,216,255,0.16)';
        ctx.beginPath();
        ctx.arc(pts[i][0] * TILE + TILE / 2, pts[i][1] * TILE + TILE / 2, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 2) 目标格旁的一行账（2026-12-11）：「3 场 · 约 −12 血」/「第 2 场打不过」。
    //    位置钉在目标格上方，贴到棋盘顶就翻到格子下方；左右夹在棋盘内。
    //    这条只在连续寻路（点远处一路打过去）时出现，走完随预览一起灭。
    if (routePreview.tag && routePreview.tagAt) {
      const tx = routePreview.tagAt[0];
      const ty = routePreview.tagAt[1];
      const txt = String(routePreview.tag);
      const bad = /打不过/.test(txt);
      ctx.save();
      ctx.font = `600 ${Math.max(10, Math.floor(TILE * 0.34))}px "Microsoft YaHei",sans-serif`;
      const tw = ctx.measureText(txt).width;
      const padX = TILE * 0.18;
      const w = tw + padX * 2;
      const h = Math.max(18, TILE * 0.5);
      const cols = COLS || 13;
      let x = tx * TILE + TILE / 2 - w / 2;
      let y = ty * TILE - h - TILE * 0.14;
      if (y < 2) y = (ty + 1) * TILE + TILE * 0.14;
      x = Math.max(2, Math.min(TILE * cols - w - 2, x));
      ctx.fillStyle = 'rgba(8,11,18,0.88)';
      roundRect(x, y, w, h, h / 2);
      ctx.fill();
      ctx.strokeStyle = bad ? 'rgba(226,106,106,0.75)' : 'rgba(232,196,106,0.6)';
      ctx.lineWidth = 1;
      roundRect(x + 0.5, y + 0.5, w - 1, h - 1, h / 2);
      ctx.stroke();
      ctx.fillStyle = bad ? '#f0b0b0' : '#f2d79a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, x + w / 2, y + h / 2 + 0.5);
      ctx.restore();
    }
    // 3) 方向圆盘：以手指落点为圆心，四个可用方向画扇面 + 箭头
    if (!routePreview.pad) return;
    const cx = routePreview.cx;
    const cy = routePreview.cy;
    const R = routePreview.radius || TILE * 1.5;
    const ANG = { up: -Math.PI / 2, down: Math.PI / 2, left: Math.PI, right: 0 };
    ctx.save();
    // 底盘
    ctx.fillStyle = 'rgba(8,11,18,0.62)';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(159,216,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    // 中心：当前锁定的目标格
    ctx.fillStyle = 'rgba(232,196,106,0.22)';
    ctx.beginPath();
    ctx.arc(cx, cy, TILE * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.55)';
    ctx.beginPath();
    ctx.arc(cx, cy, TILE * 0.2, 0, Math.PI * 2);
    ctx.stroke();
    // 四个方向的可用扇面 + 箭头；选中的方向整块提亮
    for (const name of ['up', 'down', 'left', 'right']) {
      if (!routePreview.dirs || !routePreview.dirs[name]) continue;
      const active = routePreview.hot === name;
      const a0 = ANG[name] - Math.PI / 4;
      const a1 = ANG[name] + Math.PI / 4;
      const r0 = TILE * 0.3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0);
      ctx.arc(cx, cy, R * 0.92, a0, a1);
      ctx.lineTo(cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0);
      ctx.arc(cx, cy, r0, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = active ? 'rgba(159,216,255,0.35)' : 'rgba(159,216,255,0.1)';
      ctx.fill();
      if (active) {
        ctx.strokeStyle = 'rgba(200,232,255,0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const ang = ANG[name];
      const tipR = R * 0.72;
      const bx = cx + Math.cos(ang) * tipR;
      const by = cy + Math.sin(ang) * tipR;
      const s = TILE * (active ? 0.2 : 0.14);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(ang);
      ctx.fillStyle = active ? 'rgba(214,238,255,0.95)' : 'rgba(159,216,255,0.42)';
      ctx.beginPath();
      ctx.moveTo(s, 0);
      ctx.lineTo(-s * 0.6, s * 0.7);
      ctx.lineTo(-s * 0.6, -s * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // ---------- 光照 ----------
  function drawLighting() {
    const mood = lookOf(lastFloor).mood;
    const cx = disp.x * TILE + TILE / 2;
    const cy = disp.y * TILE + TILE / 2;
    const r0 = TILE * 0.75;
    const r1 = Math.max(r0 + TILE, TILE * (3.9 - mood * 3.1));
    const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
    g.addColorStop(0, 'rgba(4,6,10,0)');
    g.addColorStop(0.55, `rgba(4,6,10,${(mood * 0.55).toFixed(3)})`);
    g.addColorStop(1, `rgba(3,5,9,${mood})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, TILE * COLS, TILE * ROWS);
  }

  function drawTorches() {
    if (!torchList.length) return;
    // 火光按塔换色（2026-11-28 主题轮）：锈塔炉火橙 / 灰塔余火红 / 钟塔冷青灯，主塔仍是烛金
    const L = (paintOf(lastFloor) || {}).lamp || [255, 196, 120];
    const ca = (a) => `rgba(${L[0]},${L[1]},${L[2]},${a})`;
    // 8 秒一次的呼吸
    const breath = 0.86 + 0.14 * Math.sin((simT / 8000) * Math.PI * 2 - Math.PI / 2);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const tr of torchList) {
      const fl = (0.82 + Math.sin(simT / 150 + tr.seed) * 0.12 + Math.sin(simT / 47 + tr.seed) * 0.06) * breath;
      const fx = tr.x * TILE + TILE / 2 + (tr.sx || 0) * TILE * 0.34;
      const fy = tr.y * TILE + TILE / 2 + (tr.sy || 0) * TILE * 0.34;
      const R = TILE * 1.75 * fl;
      const g = ctx.createRadialGradient(fx, fy, 1, fx, fy, R);
      g.addColorStop(0, ca(0.34));
      g.addColorStop(0.4, ca(0.115));
      g.addColorStop(1, ca(0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fx, fy, R, 0, Math.PI * 2);
      ctx.fill();
      // 灯托
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(38,30,24,0.9)';
      ctx.fillRect(fx - TILE * 0.03, fy + TILE * 0.02, TILE * 0.06, TILE * 0.15);
      ctx.globalCompositeOperation = 'lighter';
      // 火焰：芯偏白，外焰取塔色
      const fg = ctx.createRadialGradient(fx, fy, 1, fx, fy, TILE * 0.17);
      fg.addColorStop(0, 'rgba(255,246,222,0.95)');
      fg.addColorStop(0.5, ca((0.5 + fl * 0.22).toFixed(2)));
      fg.addColorStop(1, ca(0));
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(fx, fy - TILE * 0.02, TILE * 0.17, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBeam() {
    // 主塔中点是王座厅（第 10 层，魔王坐的那间），塔顶（第 20 层）才是锁芯：两处都有天光，
    // 塔顶那束收短一点，只落在塔心石与石板上，不越过守名人所在的门闩行。
    const stage = stageOf(lastFloor);
    if (!stage) return;
    const isMid = stage === 'mid';
    const isTop = stage === 'top';
    if (!beamCanvas) buildBeam();
    if (!beamCanvas) return;
    const w = TILE * 4;
    const x = TILE * COLS / 2 - w / 2;
    const h = isTop ? TILE * 3.6 : TILE * 5;
    const pulse = 0.82 + Math.sin(simT / 5200) * 0.18;
    ctx.globalAlpha = (isTop ? 0.78 : 1) * pulse;
    ctx.drawImage(beamCanvas, x, -TILE * 0.2, w, h);
    ctx.globalAlpha = 1;
  }

  // 暗角 + 低血脉冲
  // 暗角 + 低血脉冲（按棋盘实际宽高，不再拿宽度当高度）
  function drawVignette(state) {
    const W = TILE * COLS, H = TILE * ROWS;
    const g = ctx.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.34, W / 2, H * 0.5, Math.max(W, H) * 0.78);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.52)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    if (!state) return;
    // 2026-12-12 17:0x：低血暗角的分母与阈值跟 HUD 同源——`hpRef`（本局峰值）+ `D.hpLowShare`。
    // 此前按 maxHp 与写死的 0.25 判：换塔后 maxHp 缩回起始值、比例恒 >1 ⇒ 这道暗角一次都没亮过。
    const low = D.hpLowShare || 0.3;
    const ref = Math.max(state.hp || 0, state.maxHp || 0, (state.flags && state.flags.hpPeak) || 0, 1);
    const ratio = (state.hp || 0) / ref;
    if (ratio > low) return;
    const beat = 0.5 + 0.5 * Math.sin(performance.now() / 320);
    const a = (0.1 + beat * 0.16) * (1 - ratio / low);
    const rg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.22, W / 2, H / 2, Math.max(W, H) * 0.72);
    rg.addColorStop(0, 'rgba(140,10,16,0)');
    rg.addColorStop(1, `rgba(150,12,18,${a.toFixed(3)})`);
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }

  function drawBadges(state) {
    if (!state.flags || !state.flags.codex || !window.Engine) return;
    // 2026-12-11 血无上限：徽记的红/黄按「这一击占当前血多少」判，不按血条参考值
    const heroHp = Math.max(1, state.hp);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const ch = state.maps[state.floor][y][x];
        const m = D.monsters[ch];
        if (!m || m.ghost) continue;
        // 徽记上的数是「撞上去实际掉多少」：含锁环与战意（与图鉴、战前卡同源），
        // 基础承伤（不含这些乘区）会把这格写高，玩家照着它算就会算错。
        const pred = window.Engine.predictReal(ch);
        if (!pred) continue;
        if (pred.damage == null) {
          // 破不了防：窥探之镜也必须说话——显示「还差几点攻击」，别让格子空着。
          // 写法必须是「差 N 攻」而不是「攻 +N」（2026-12-11 用户指着锈齿问「攻+6 是什么意思，
          // 不是该显示掉多少血吗」）：同一块棋盘上捡宝石的飘字就是「攻+1 防+1」，同一个
          // `攻+N` 长在怪物身上会被读成「打它我能涨 6 攻」。破不了防时也没有「掉多少血」
          // 可报——每一击都是 0，回合数无穷，它是死局（速查卡里那句话才说全：差 N 攻才能破防）。
          const gap = m.def + 1 - state.atk;
          drawBadge(x * TILE, y * TILE, '差' + gap + '攻', '#ff6b6b');
          continue;
        }
        const color = pred.damage === 0 ? '#6fe3a0' : pred.damage >= heroHp * 0.25 ? '#ff6b6b' : '#ffd27d';
        drawBadge(x * TILE, y * TILE, pred.damage === 0 ? '无伤' : '-' + pred.damage, color);
      }
    }
  }

  // 商店图标（2026-12-04 用户两次报「看不出来是商店」）：
  // 上一版画了顶棚 + 柜台 + 吊秤，但顶棚是 #5b2f2a 的暗红，在暗褐棋盘上等于没有，
  // 剩下的金色秤与柜台轮廓合起来像一个「金托盘」。34px 下能读成「摊子」的只有两件事：
  // **条纹顶棚**（斜纹是市集的符号）和**柜台上的货**。这一版把这两件做大，秤缩成柜台上的小件。
  function drawMerchant(px, py, t) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const u = TILE / 48;
    const pulse = 0.9 + Math.sin((t || 0) / 700) * 0.1;
    groundShadow(px, py, TILE * 0.36, 0.42);
    // 暖光：整格最亮的一团，远看就知道这儿能花钱
    const g = ctx.createRadialGradient(cx, cy + 2 * u, 1, cx, cy + 2 * u, TILE * 0.66);
    g.addColorStop(0, 'rgba(255,198,112,' + (0.34 * pulse).toFixed(2) + ')');
    g.addColorStop(0.5, 'rgba(255,150,70,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - TILE * 0.14, py - TILE * 0.14, TILE * 1.28, TILE * 1.28);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(u, u);

    // ① 顶棚：梯形 + 米色斜条。条纹比颜色更能说明「这是搭出来的棚」
    const cTop = -23, cBot = -7, hTop = 20, hBot = 25;
    const canopy = () => {
      ctx.beginPath();
      ctx.moveTo(-hTop, cTop);
      ctx.lineTo(hTop, cTop);
      ctx.lineTo(hBot, cBot);
      ctx.quadraticCurveTo(13, cBot + 4.5, 8.5, cBot);
      ctx.quadraticCurveTo(0, cBot + 4.5, -8.5, cBot);
      ctx.quadraticCurveTo(-13, cBot + 4.5, -hBot, cBot);
      ctx.closePath();
    };
    canopy();
    ctx.fillStyle = '#7a332b';
    ctx.fill();
    // 条纹（跟着梯形往里收）
    ctx.save();
    canopy();
    ctx.clip();
    ctx.fillStyle = 'rgba(228,206,166,0.62)';
    for (let i = -3; i <= 3; i++) {
      const x = i * 7;
      const k = (cBot - cTop) / 16;   // 上下宽度差的近似斜率
      ctx.beginPath();
      ctx.moveTo(x - 2.1, cTop);
      ctx.lineTo(x + 2.1, cTop);
      ctx.lineTo(x + 2.1 + k * 0.9, cBot + 5);
      ctx.lineTo(x - 2.1 + k * 0.9, cBot + 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    canopy();
    ctx.strokeStyle = 'rgba(24,14,10,0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // ② 两根柱子：要粗，细线在 34px 上会消失
    ctx.fillStyle = '#2b1d14';
    ctx.fillRect(-hBot + 1.5, cBot, 3, 22);
    ctx.fillRect(hBot - 4.5, cBot, 3, 22);

    // ③ 柜台：实心木块 + 受光顶面（这是「摊」的下半身）
    ctx.fillStyle = '#3a2718';
    ctx.fillRect(-19, 9, 38, 9);
    ctx.fillStyle = '#5c3f27';
    ctx.fillRect(-19, 9, 38, 2.6);
    ctx.strokeStyle = 'rgba(18,10,6,0.8)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-19, 9, 38, 9);

    // ④ 柜台上的货：一袋金币 + 一杆小秤（秤只占右半边，不再撑满整格）
    ctx.fillStyle = '#d8a83c';
    ctx.beginPath();
    ctx.ellipse(-8.5, 6.6, 4.6, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f0c65c';
    ctx.beginPath();
    ctx.ellipse(-9.6, 5.2, 1.8, 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8c46a';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(6.5, 9); ctx.lineTo(6.5, 3.2);
    ctx.moveTo(2.6, 3.2); ctx.lineTo(10.4, 3.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(2.6, 5.2, 2.4, 0, Math.PI, false);
    ctx.arc(10.4, 5.2, 2.4, 0, Math.PI, false);
    ctx.stroke();

    // ⑤ 挂在棚下的灯：暖核亮点，整格唯一的高光
    const lx = -hTop + 3; const ly = cBot - 3;
    const lg = ctx.createRadialGradient(lx, ly, 0.5, lx, ly, 11);
    lg.addColorStop(0, 'rgba(255,238,180,0.95)');
    lg.addColorStop(0.35, 'rgba(255,190,100,0.38)');
    lg.addColorStop(1, 'rgba(255,150,70,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(lx - 11, ly - 11, 22, 22);
    ctx.fillStyle = '#ffe9b0';
    ctx.beginPath();
    ctx.arc(lx, ly, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 器阁（`<`，2026-12-21）：无名塔第 7 层独此一家的神器店。与普通摊（红白棚子+木台）
  // 要从三个方向一眼分开：**轮廓**（翘檐神龛 vs 梯形雨棚）、**色调**（紫金冷光 vs 橙暖光）、
  // **中心物**（一颗悬着的菱形神器 vs 金币与秤）。44px 的格子里只保这三样，别的都让路。
  function drawArtShop(px, py, t) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const u = TILE / 48;
    const pulse = 0.88 + Math.sin((t || 0) / 620) * 0.12;
    groundShadow(px, py, TILE * 0.36, 0.42);
    // 紫金雾：与摊子的橙光分开，暗底上先见一团冷金
    const g = ctx.createRadialGradient(cx, cy - 2 * u, 1, cx, cy - 2 * u, TILE * 0.72);
    g.addColorStop(0, 'rgba(214,176,255,' + (0.34 * pulse).toFixed(2) + ')');
    g.addColorStop(0.45, 'rgba(255,206,120,0.14)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - TILE * 0.18, py - TILE * 0.18, TILE * 1.36, TILE * 1.36);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(u, u);

    // ① 台基：两级深紫石阶 + 金色阶沿
    ctx.fillStyle = '#231b33';
    ctx.fillRect(-20, 12, 40, 9);
    ctx.fillStyle = '#3b2d58';
    ctx.fillRect(-20, 12, 40, 2.4);
    ctx.strokeStyle = 'rgba(12,8,20,0.9)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-20, 12, 40, 9);
    ctx.fillStyle = 'rgba(232,196,106,0.55)';
    ctx.fillRect(-17, 19.4, 34, 1.4);

    // ② 两根柱子（紫黑）+ 内侧金线
    ctx.fillStyle = '#35274f';
    ctx.fillRect(-16, -8, 5, 20);
    ctx.fillRect(11, -8, 5, 20);
    ctx.fillStyle = 'rgba(232,196,106,0.6)';
    ctx.fillRect(-11.6, -6, 1.2, 17);
    ctx.fillRect(10.4, -6, 1.2, 17);

    // ③ 翘檐顶：中脊高、两角向上挑——剪影一眼不是摊子的平梯形
    ctx.beginPath();
    ctx.moveTo(-25, -9);
    ctx.quadraticCurveTo(-18, -9, -14, -13);
    ctx.lineTo(-6, -21);
    ctx.lineTo(6, -21);
    ctx.lineTo(14, -13);
    ctx.quadraticCurveTo(18, -9, 25, -9);
    ctx.quadraticCurveTo(20, -3, 16, -3);
    ctx.lineTo(-16, -3);
    ctx.quadraticCurveTo(-20, -3, -25, -9);
    ctx.closePath();
    const rg = ctx.createLinearGradient(0, -21, 0, -3);
    rg.addColorStop(0, '#5c3f86');
    rg.addColorStop(1, '#33224f');
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(12,8,20,0.9)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // 金脊 + 翘角金点
    ctx.strokeStyle = '#e8c46a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-13, -13.5); ctx.lineTo(-5.5, -20.2); ctx.lineTo(5.5, -20.2); ctx.lineTo(13, -13.5);
    ctx.stroke();
    ctx.fillStyle = '#ffd98a';
    for (const [sx, sy] of [[-23, -10], [23, -10], [0, -22.5]]) {
      ctx.beginPath(); ctx.arc(sx, sy, 1.6, 0, Math.PI * 2); ctx.fill();
    }

    // ④ 龛中悬着一颗菱形神器（金边+青心），随呼吸微微上下
    const bobY = Math.sin((t || 0) / 520) * 1.1;
    ctx.save();
    ctx.translate(0, 2 + bobY);
    const core = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 15);
    core.addColorStop(0, 'rgba(190,246,255,' + (0.6 * pulse).toFixed(2) + ')');
    core.addColorStop(0.5, 'rgba(150,205,255,0.16)');
    core.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = core;
    ctx.fillRect(-16, -16, 32, 32);
    ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(8.5, 0); ctx.lineTo(0, 10); ctx.lineTo(-8.5, 0);
    ctx.closePath();
    ctx.fillStyle = '#f4ce74';
    ctx.fill();
    ctx.strokeStyle = '#4a2f14';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -5.2); ctx.lineTo(4.4, 0); ctx.lineTo(0, 5.2); ctx.lineTo(-4.4, 0);
    ctx.closePath();
    ctx.fillStyle = '#9fe9ff';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -5.2); ctx.lineTo(2.4, -1.6); ctx.lineTo(0, -1.2); ctx.lineTo(-2.4, -1.6);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fill();
    ctx.restore();

    // ⑤ 阶上两只小灯 + 星点
    ctx.fillStyle = '#ffd98a';
    for (const [sx, sy] of [[-15, 8], [15, 8]]) {
      ctx.beginPath(); ctx.arc(sx, sy, 2.1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,240,200,' + (0.35 + 0.35 * pulse).toFixed(2) + ')';
    for (const [sx, sy] of [[-13, -4], [14, -6], [10, 6]]) {
      ctx.beginPath(); ctx.arc(sx, sy, 1.1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // 行商秤（`>`，2026-12-21）：行商秤神器跟着人走时，每层在楼梯旁落脚的那台小秤。
  // 比普通摊小一圈：一只木箱架 + 杆秤 + 青布条，冷青光（青=跟着你的，不跟塔里的红棚商人抢）。
  function drawMobileShop(px, py, t) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const u = TILE / 48;
    const pulse = 0.88 + Math.sin((t || 0) / 700) * 0.12;
    groundShadow(px, py, TILE * 0.34, 0.4);
    const g = ctx.createRadialGradient(cx, cy + 2 * u, 1, cx, cy + 2 * u, TILE * 0.62);
    g.addColorStop(0, 'rgba(150,232,214,' + (0.3 * pulse).toFixed(2) + ')');
    g.addColorStop(0.55, 'rgba(120,200,190,0.1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - TILE * 0.14, py - TILE * 0.14, TILE * 1.28, TILE * 1.28);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(u, u);

    // ① 木箱：背着走的行脚柜，比摊子的柜台窄高
    ctx.fillStyle = '#3a2a1c';
    ctx.fillRect(-13, 5, 26, 13);
    ctx.fillStyle = '#5c4229';
    ctx.fillRect(-13, 5, 26, 2.6);
    ctx.strokeStyle = 'rgba(16,10,6,0.88)';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(-13, 5, 26, 13);
    // 箱上的青色布带 + 铜扣
    ctx.fillStyle = '#2f7f78';
    ctx.fillRect(-2.4, 5, 4.8, 13);
    ctx.fillStyle = '#8fe6d8';
    ctx.fillRect(-2.4, 5, 4.8, 1.6);
    ctx.fillStyle = '#e8c46a';
    ctx.fillRect(-1.7, 10.4, 3.4, 2.4);

    // ② 秤杆：立柱 + 横梁 + 两只秤盘（一眼是「秤」）
    ctx.strokeStyle = '#e8c46a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, 5); ctx.lineTo(0, -12);
    ctx.moveTo(-13, -9.5); ctx.lineTo(13, -9.5);
    ctx.stroke();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath(); ctx.arc(0, -13.4, 2.0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(232,196,106,0.9)';
    ctx.lineWidth = 0.95;
    for (const sx of [-11, 11]) {
      ctx.beginPath();
      ctx.moveTo(sx, -9.5); ctx.lineTo(sx, -5.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, -4.4, 3.4, 0, Math.PI, false);
      ctx.stroke();
    }
    // ③ 搭在箱上的包袱一角（青布）
    ctx.fillStyle = '#2f7f78';
    ctx.beginPath();
    ctx.moveTo(9, 5); ctx.quadraticCurveTo(16, 0, 19, 6); ctx.quadraticCurveTo(15, 9, 9, 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(12,40,38,0.8)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // ④ 暖芯亮点（秤砣上的小光）
    ctx.fillStyle = 'rgba(255,244,200,' + (0.55 + 0.35 * pulse).toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(0, -9.5, 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // 隐藏门层「封着的窄梯」（2026-12-22 用户截图「暗厅怎么看不到进入下一层的格点」）：
  // 无名 19 层打碑魔前地图上没有 u 砖，原先整格是空地 ⇒ 玩家以为这一层没出口。
  // 现在在 gate 落点画一架**封着的窄梯**（冷蓝台阶 + 铁栅 + 铜锁），位置一眼可见；
  // 打倒碑魔后 revealCore 把该格换成 u，按普通上楼楼梯绘制。纯视觉，不改地图/寻路。
  function gateSealedAt(st, x, y) {
    if (!st) return false;
    const f = D.floors[st.floor];
    if (!f || !f.hiddenGate || (st.flags && st.flags.bossKilled_U)) return false;
    const g = f.gate;
    return !!(g && g[0] === x && g[1] === y);
  }
  function drawSealedGate(px, py, t) {
    const u = TILE / 48;
    const pulse = 0.8 + Math.sin((t || 0) / 700) * 0.2;
    ctx.fillStyle = 'rgba(120,200,255,0.07)';
    ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
    ctx.save();
    ctx.translate(px + TILE / 2, py + TILE / 2);
    ctx.scale(u, u);
    // 台阶三级（比普通 u 暗一档，仍读成楼梯）
    ctx.fillStyle = 'rgba(140,200,240,0.26)';
    for (let i = 0; i < 3; i++) {
      const w = 30 - i * 7;
      ctx.fillRect(-w / 2, -18 + i * 7.5, w, 4.2);
    }
    // 向上的小箭头
    ctx.fillStyle = 'rgba(170,220,250,0.75)';
    ctx.beginPath();
    ctx.moveTo(0, -23); ctx.lineTo(5.4, -15.5); ctx.lineTo(-5.4, -15.5);
    ctx.closePath(); ctx.fill();
    // 铁栅（横一根、竖两根）压在台阶前
    ctx.strokeStyle = 'rgba(26,30,40,0.92)';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(-14, 1.5); ctx.lineTo(14, 1.5);
    ctx.moveTo(-10, 2); ctx.lineTo(-10, 15);
    ctx.moveTo(10, 2); ctx.lineTo(10, 15);
    ctx.stroke();
    // 铜锁：锁环 + 锁体（金边）+ 暗红锁孔，挂在地面正前
    const glow = ctx.createRadialGradient(0, 10, 1, 0, 10, 19);
    glow.addColorStop(0, 'rgba(255,214,130,' + (0.3 * pulse).toFixed(2) + ')');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-19, -9, 38, 38);
    ctx.strokeStyle = '#e8c46a';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(0, 7, 5.2, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#c9a24f';
    ctx.strokeStyle = '#3b2b12';
    ctx.lineWidth = 1.2;
    roundRect(-8, 7.5, 16, 12, 2.6);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,190,0.7)';
    ctx.fillRect(-6, 9, 12, 1.5);
    ctx.fillStyle = '#2a1d0e';
    ctx.beginPath(); ctx.arc(0, 13, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-0.8, 13, 1.6, 3.4);
    ctx.restore();
  }

  // 红 / 蓝宝石（2026-12-04 用户两次报「还是完全看不出来是啥」）：
  // 上一版是六边形，34px 的格子里只有一个硬币大，上半部还被高光吃掉，读成「一个红杯子」。
  // 换成经典钻石切面：上缘平、腰部最宽、底部收成尖；台面单独提亮，四刀切面线立在中间，
  // 外加一圈**没有边界**的色雾——暗底上先看见「亮」，再看见「红」，最后才是「宝石」。
  function drawGem(px, py, bob, t, top, body, deep, glow) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2 + bob;
    const w = TILE * 0.33;      // 半宽：占格 66%，比上一版大 43%
    const h = TILE * 0.42;
    ctx.save();
    const g = ctx.createRadialGradient(cx, cy - h * 0.1, 1, cx, cy - h * 0.1, TILE * 0.56);
    g.addColorStop(0, glow);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - TILE * 0.06, py - TILE * 0.06, TILE * 1.12, TILE * 1.12);

    const outline = () => {
      ctx.beginPath();
      ctx.moveTo(cx - w, cy - h * 0.42);
      ctx.lineTo(cx - w * 0.46, cy - h * 0.86);
      ctx.lineTo(cx + w * 0.46, cy - h * 0.86);
      ctx.lineTo(cx + w, cy - h * 0.42);
      ctx.lineTo(cx, cy + h);
      ctx.closePath();
    };
    outline();
    const bg = ctx.createLinearGradient(cx - w, cy - h, cx + w * 0.4, cy + h);
    bg.addColorStop(0, top);
    bg.addColorStop(0.45, body);
    bg.addColorStop(1, deep);
    ctx.fillStyle = bg;
    ctx.fill();

    // 台面（顶上一块）单独提亮：受光面与侧面要差一个档，宝石才「立」起来
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.46, cy - h * 0.86);
    ctx.lineTo(cx + w * 0.46, cy - h * 0.86);
    ctx.lineTo(cx + w * 0.26, cy - h * 0.5);
    ctx.lineTo(cx - w * 0.26, cy - h * 0.5);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.fill();

    // 四刀切面线：台面两侧 + 腰线 + 底尖
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.46, cy - h * 0.86); ctx.lineTo(cx - w * 0.5, cy - h * 0.42);
    ctx.moveTo(cx + w * 0.46, cy - h * 0.86); ctx.lineTo(cx + w * 0.5, cy - h * 0.42);
    ctx.moveTo(cx - w, cy - h * 0.42); ctx.lineTo(cx + w, cy - h * 0.42);
    ctx.moveTo(cx - w * 0.5, cy - h * 0.42); ctx.lineTo(cx, cy + h);
    ctx.moveTo(cx + w * 0.5, cy - h * 0.42); ctx.lineTo(cx, cy + h);
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = Math.max(0.6, TILE * 0.012);
    ctx.stroke();

    // 高光：一条斜短线。星芒在 16px 上会糊成一团白，不再用
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.42, cy - h * 0.28);
    ctx.lineTo(cx - w * 0.1, cy - h * 0.62);
    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = Math.max(1, TILE * 0.034);
    ctx.lineCap = 'round';
    ctx.stroke();

    // 外轮廓压一道暗线：暗底上才立得住，也不至于糊进地板
    outline();
    ctx.strokeStyle = 'rgba(10,8,14,0.6)';
    ctx.lineWidth = Math.max(1, TILE * 0.026);
    ctx.stroke();
    ctx.restore();
  }

  // 盾谱（2026-12-04 用户：图标太丑、跟文字对不上）：一本有盾徽的旧书。
  // j = 前半部（封面缺一角），v = 后半部（完整封面 + 两道金线）。
  // 2026-12-15 02:3x 实测量过：暗底上这本书靠**金边**才认得出（别把金边调淡）。
  // 进度 32＝无名塔 6 层那本盾谱（全作唯一一本在暗塔里）在 28px 格上的像素读数：
  // 封面均值 luma 0.108 / 地板 0.0073 ⇒ 1.8:1（封面本身在暗底上几乎是同色），
  // 金边 p99 0.44 ⇒ 8.6:1——认出「那是本书」全靠这一圈 0.78 alpha 的边。
  // 另：图鉴/地板若再压暗，先跑 tools/_item-luma-probe.html 复量，别凭截图感觉。
  function drawBook(px, py, bob, second) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2 + bob;
    const w = TILE * 0.52;
    const h = TILE * 0.4;
    ctx.save();
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, TILE * 0.5);
    g.addColorStop(0, 'rgba(255,210,130,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px, py, TILE, TILE);
    // 书页（右缘露白）
    ctx.fillStyle = '#cbbfa2';
    ctx.fillRect(cx - w / 2 + 2, cy - h / 2 + 1.5, w, h);
    // 封面
    ctx.fillStyle = second ? '#4a2430' : '#3f2a1c';
    ctx.fillRect(cx - w / 2, cy - h / 2, w - 2, h);
    // 书脊
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(cx - w / 2, cy - h / 2, Math.max(1.5, TILE * 0.045), h);
    // 金边
    ctx.strokeStyle = 'rgba(232,196,106,0.78)';
    ctx.lineWidth = Math.max(0.8, TILE * 0.016);
    ctx.strokeRect(cx - w / 2 + 1, cy - h / 2 + 1, w - 4, h - 2);
    // 盾徽
    const sx = cx + 2;
    const sy = cy + 1;
    const sw = TILE * 0.13;
    ctx.beginPath();
    ctx.moveTo(sx, sy - sw);
    ctx.lineTo(sx + sw * 0.9, sy - sw * 0.6);
    ctx.lineTo(sx + sw * 0.7, sy + sw * 0.5);
    ctx.lineTo(sx, sy + sw);
    ctx.lineTo(sx - sw * 0.7, sy + sw * 0.5);
    ctx.lineTo(sx - sw * 0.9, sy - sw * 0.6);
    ctx.closePath();
    ctx.fillStyle = 'rgba(232,196,106,0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,20,10,0.8)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    if (second) {
      ctx.strokeStyle = 'rgba(255,230,168,0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.26, cy - h * 0.28); ctx.lineTo(cx + w * 0.2, cy - h * 0.28);
      ctx.moveTo(cx - w * 0.26, cy - h * 0.16); ctx.lineTo(cx + w * 0.14, cy - h * 0.16);
      ctx.stroke();
    } else {
      // 前半部：右上角是撕口
      ctx.fillStyle = '#07090f';
      ctx.beginPath();
      ctx.moveTo(cx + w / 2 - 2, cy - h / 2);
      ctx.lineTo(cx + w * 0.18, cy - h / 2 + 1);
      ctx.lineTo(cx + w * 0.08, cy - h * 0.18);
      ctx.lineTo(cx + w / 2 - 2, cy - h * 0.08);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 三档血瓶：同一只圆肚玻璃瓶，只改**大小 / 液面高度 / 金色饰带**。
  // 2026-12-12 用户：「加生命值的瓶子图标为什么一个是蓝色的，一个是绿色的，应该都是红色的才对吧」——
  // 旧版三档各走各的：红药水是 🧪（Windows 上渲染成蓝绿试管）、大血瓶是自绘的**蓝**瓶、圣水是 🍶 白瓶。
  // 「加血＝红」是玩家的第一直觉，三只不同色的瓶子把这句直觉打散了。
  // 现在：小血瓶（+3）最小、液面半满；大血瓶（+6）大一圈、液面近满；圣水（+10）最高、满到瓶口 + 金塞金十字。
  // 区分靠体量与饰带，不靠换颜色——颜色全部是血的红。
  const POTION_SKIN = {
    p: { w: 0.175, top: -0.200, bot: 0.235, fill: 0.55, band: 0, liquid: ['#ff8f7c', '#b0241b'], glassTop: 'rgba(255,198,188,0.50)', cap: '#9c6a26' },
    P: { w: 0.235, top: -0.255, bot: 0.300, fill: 0.85, band: 1, liquid: ['#ff6a55', '#8f130c'], glassTop: 'rgba(255,176,164,0.52)', cap: '#d9b45c' },
    h: { w: 0.195, top: -0.360, bot: 0.330, fill: 1.00, band: 2, liquid: ['#ffc089', '#9c160e'], glassTop: 'rgba(255,222,182,0.58)', cap: '#ffe08a' },
  };
  function drawPotion(px, py, bob, ch) {
    const sk = POTION_SKIN[ch] || POTION_SKIN.p;
    const cx = px + TILE * 0.5;
    const cy = py + TILE * 0.5 + bob;
    const W = TILE * sk.w;            // 瓶肚半宽
    const nw = TILE * 0.058;          // 瓶颈半宽（细颈才像瓶，粗颈会读成杯子）
    const top = cy + TILE * sk.top;   // 瓶颈顶（塞子从这儿往上）
    const shoulder = cy - TILE * 0.09;
    const bot = cy + TILE * sk.bot;
    // 玻璃轮廓：瓶颈两直线 + 四段二次曲线捏出的圆肚
    const glass = () => {
      ctx.beginPath();
      ctx.moveTo(cx - nw, top);
      ctx.lineTo(cx - nw, shoulder);
      ctx.quadraticCurveTo(cx - W, shoulder + TILE * 0.03, cx - W * 0.93, cy + TILE * 0.06);
      ctx.quadraticCurveTo(cx - W * 0.84, bot, cx, bot);
      ctx.quadraticCurveTo(cx + W * 0.84, bot, cx + W * 0.93, cy + TILE * 0.06);
      ctx.quadraticCurveTo(cx + W, shoulder + TILE * 0.03, cx + nw, shoulder);
      ctx.lineTo(cx + nw, top);
      ctx.closePath();
    };
    ctx.save();
    // 玻璃壳：上浅下深——暗底上先浮出一只「亮瓶」，而不是一块红
    glass();
    const bg = ctx.createLinearGradient(cx - W, top, cx + W * 0.5, bot);
    bg.addColorStop(0, sk.glassTop);
    bg.addColorStop(0.52, 'rgba(150,32,26,0.55)');
    bg.addColorStop(1, 'rgba(46,8,6,0.76)');
    ctx.fillStyle = bg;
    ctx.fill();

    // 药液：clip 在瓶身里，液面按档位高低 —— 越满＝回得越多，读得出「这瓶比那瓶多」
    ctx.save();
    glass();
    ctx.clip();
    const lv = bot - (bot - top) * sk.fill;
    const lg = ctx.createLinearGradient(cx, lv, cx, bot);
    lg.addColorStop(0, sk.liquid[0]);
    lg.addColorStop(1, sk.liquid[1]);
    ctx.fillStyle = lg;
    ctx.fillRect(cx - W, lv, W * 2, bot - lv + 2);
    // 液面亮线（细一档：宽了会读成「一杯水」的水位线）
    ctx.fillStyle = 'rgba(255,226,210,0.48)';
    ctx.fillRect(cx - W, lv, W * 2, Math.max(0.8, TILE * 0.012));
    // 一道竖高光：玻璃才有厚度，不然是一块红色贴纸
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = Math.max(1, TILE * 0.03);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - W * 0.52, cy - TILE * 0.05);
    ctx.lineTo(cx - W * 0.44, cy + TILE * 0.10);
    ctx.stroke();
    // 金色饰带（大血瓶一圈、圣水两圈）：不加颜色也能把三档分开
    if (sk.band >= 1) {
      ctx.strokeStyle = 'rgba(240,207,122,0.9)';
      ctx.lineWidth = Math.max(1, TILE * 0.026);
      ctx.beginPath();
      ctx.moveTo(cx - W * 0.86, cy + TILE * 0.085);
      ctx.lineTo(cx + W * 0.86, cy + TILE * 0.085);
      ctx.stroke();
    }
    if (sk.band >= 2) {
      // 圣水：瓶身一枚金色十字（「这是圣物，不是普通血瓶」）——
      // 30px 格下细十字会糊成一道亮线，所以线宽按格算得比「好看」更粗一档。
      ctx.strokeStyle = 'rgba(255,236,180,0.97)';
      ctx.lineWidth = Math.max(1.6, TILE * 0.048);
      ctx.beginPath();
      ctx.moveTo(cx, cy - TILE * 0.045);
      ctx.lineTo(cx, cy + TILE * 0.135);
      ctx.moveTo(cx - TILE * 0.085, cy + TILE * 0.045);
      ctx.lineTo(cx + TILE * 0.085, cy + TILE * 0.045);
      ctx.stroke();
    }
    ctx.restore();

    // 瓶口圈 + 木塞（塞子就是「这是瓶子」的那句话）
    const ink = 'rgba(8,12,20,0.68)';
    const rimW = nw * 2.6, rimH = TILE * 0.045;
    roundRect(cx - rimW / 2, top - TILE * 0.02, rimW, rimH, TILE * 0.014);
    ctx.fillStyle = 'rgba(255,214,198,0.70)';
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.8, TILE * 0.018);
    ctx.stroke();
    // 塞子：比瓶颈宽一圈（塞子是「这是瓶子」那句话里最响的一笔）
    const ckW = nw * 3.1, ckH = TILE * 0.082;
    roundRect(cx - ckW / 2, top - TILE * 0.102, ckW, ckH, TILE * 0.016);
    ctx.fillStyle = sk.cap;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,248,220,0.42)';
    roundRect(cx - ckW * 0.32, top - TILE * 0.094, ckW * 0.5, TILE * 0.026, TILE * 0.01);
    ctx.fill();

    // 外轮廓压一道暗线：暗底上才立得住，也不糊进地板
    glass();
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1, TILE * 0.026);
    ctx.stroke();
    ctx.restore();
  }

  // 道具类型的小底光：不画圆盘（2026-11-20 用户嫌「一圈」），只给 emoji 背后一层很淡的
  // 颜色雾，让红药水 / 钥匙 / 卷轴在暗地板上先被看见，再被认出。
  function itemHaze(px, py, color) {
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, TILE * 0.42);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px, py, TILE, TILE);
  }

  // ---------- 主绘制 ----------
  // 画到哪一层了（2026-12-01：给「画崩了」留证据）。异常时把它拼进 __tmRenderErrors，
  // 现场只要贴一行就知道是静态层/实体/主角/光照哪一段出的问题，不用猜。
  let drawStage = '';
  // 装饰层兜底（2026-12-01）：**哪一层抛错就只废掉它自己**。
  // 旧写法是「任一装饰层抛错 ⇒ 整帧重画为安全帧（跳过全部装饰）5 秒」——光、火把、暗角一起消失，
  // 5 秒后再一起回来，玩家看到的就是「棋盘先是素的、过一会儿忽然有了点缀」。用户报的
  // 「同一层地图自己变了」在渲染侧只剩这一条路径（静态层那条已在 buildStatic 里堵掉）。
  function layer(name, fn) {
    try { fn(); } catch (err) { noteRenderFail('deco:' + name, err); }
  }

  function draw(state, safe) {
    if (!state) return;
    dirty = false;
    const now = performance.now();
    lastDt = Math.min(50, now - (lastNow || now));
    lastNow = now;
    // 安全帧：跳过所有装饰层（环境/光照/火把/光柱/徽记/粒子/暗角），只留棋盘 + 实体 + 主角。
    // 装饰层是「好看」的部分，任何一层抛错都不该让玩家看不见自己在哪。
    const deco = !safe;

    if (now >= freezeUntil) simT += lastDt;

    // 画布状态复位（2026-12-01）：上一帧若在某个装饰层里抛错，save/restore 会失衡，
    // 残留的 translate / globalAlpha / composite 会把之后每一帧都画歪（甚至整块看不见）。
    // 每帧从「干净底座」开始，单帧的错就只坏一帧。
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // 棋盘尺寸跟着这一层走：旧世界 11×11、新世界 9×15（换层时可能变，必须重排）
    setBoardSize(state.maps[state.floor]);
    // 位图档位跟着格子的**设备像素**走（见 bmpTier：2.5× 屏的 40 CSS px 要 128 档才不糊）
    const tier = bmpTier();
    if (tier !== minionTier) { minionTier = tier; minionDeepFloor = -1; loadMinionTier(tier, false); }
    // deep 变体只在「这一层真有 deep 怪」时才补（每层算一次，135 格，可忽略）
    if (minionDeepFloor !== state.floor) {
      minionDeepFloor = state.floor;
      const rows = state.maps[state.floor] || [];
      let hasDeep = false;
      for (let i = 0; i < rows.length && !hasDeep; i++) {
        const row = rows[i];
        if (!row) continue;
        for (let j = 0; j < row.length; j++) {
          const rec = D.monsters[row[j]];
          if (rec && rec.deep) { hasDeep = true; break; }
        }
      }
      if (hasDeep) loadMinionTier(tier, true);
    }

    if (state.floor !== lastFloor) {
      setAmbient(state.floor, state.maps[state.floor]);
      disp.x = state.x;
      disp.y = state.y;
      heroTrail.length = 0;   // 换层不带着上一层的落脚点
    }

    // 显示位置自愈：坐标一旦变成非数（坏档 / 换层瞬间的半状态），disp 会被永久污染，
    // 之后 translate(NaN) 让主角再也不出现，光照渐变还会抛错把整帧打断。
    if (!Number.isFinite(disp.x) || !Number.isFinite(disp.y)) {
      disp.x = Number.isFinite(state.x) ? state.x : 1;
      disp.y = Number.isFinite(state.y) ? state.y : 1;
    }

    updateFx();

    ctx.clearRect(0, 0, TILE * COLS, TILE * ROWS);
    ctx.save();

    if (performance.now() < shakeUntil) {
      const remain = (shakeUntil - now) / shakeDur;
      const k = TILE * 0.05 * shakeMag / 6 * remain * remain;
      ctx.translate((Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k);
    }

    // 静态层
    drawStage = 'static';
    buildStatic(state);
    if (bgCanvas && bgCanvas.width > 0 && bgCanvas.height > 0) {
      ctx.drawImage(bgCanvas, 0, 0, TILE * COLS, TILE * ROWS);
    }

    // 实体层
    drawStage = 'entities';
    // 「打不动」表：与下面逐格画怪、以及 badges 层的窥探徽记共用一份（同一帧只算一遍）
    threatNow = computeThreats(state);
    curWall = false;
    const map = state.maps[state.floor];
    // 锁芯：塔心石四周的锁环按「已得几枚」点亮（2026-11-24）。
    // 这是本层唯一的进度可视化——四个锁匠各一枚环，走到这里的人一眼能看出自己带了几道锁。
    if (state.floor === D.floors.length - 1) safeCell('core', () => drawCoreRings(state, map));
    for (let y = 0; y < ROWS; y++) {
      // 行/格都按「短了就当成墙」读（2026-12-01）：旧档或半途写坏的图会少行少格，
      // 旧写法 `map[y][x]` 直接 TypeError，一帧都画不完 ⇒ 整块棋盘退成素底。
      // 少一行的地图画出来确实会多一道墙，但那是**看得见**的小错，不是满屏空白。
      const row = map && map[y];
      for (let x = 0; x < COLS; x++) {
        const ch = (row && row[x]) || '#';
        if (ch === '#' || ch === 'x') continue;
        const px = x * TILE;
        const py = y * TILE;
        // 石头被带走后，原地只剩一座空石座（不改地图也能表现状态）
        const hp = state.flags && state.flags.heartAt;
        if (ch === '.' && state.flags && state.flags.heart === 'taken' && hp && x === hp[0] && y === hp[1]) {
          groundShadow(px, py, TILE * 0.3, 0.35);
          ctx.fillStyle = 'rgba(48,42,52,0.95)';
          roundRect(px + TILE * 0.2, py + TILE * 0.52, TILE * 0.6, TILE * 0.3, TILE * 0.05);
          ctx.fill();
          ctx.strokeStyle = 'rgba(186,166,190,0.3)';
          ctx.lineWidth = 1;
          roundRect(px + TILE * 0.2, py + TILE * 0.52, TILE * 0.6, TILE * 0.3, TILE * 0.05);
          ctx.stroke();
          ctx.fillStyle = 'rgba(206,186,210,0.22)';
          ctx.fillRect(px + TILE * 0.22, py + TILE * 0.53, TILE * 0.56, 1.4);
          // 中间的空槽
          ctx.fillStyle = 'rgba(9,7,11,0.96)';
          ctx.beginPath();
          ctx.ellipse(px + TILE / 2, py + TILE * 0.65, TILE * 0.15, TILE * 0.065, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,140,165,0.16)';
          ctx.beginPath();
          ctx.ellipse(px + TILE / 2, py + TILE * 0.65, TILE * 0.15, TILE * 0.065, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        // 2026-12-22：隐藏门层的窄梯口（碑魔未倒时）画成「封着的窄梯」——让玩家看得见下一层在哪。
        if (ch === '.' && gateSealedAt(state, x, y)) safeCell('u', () => drawSealedGate(px, py, simT));
        else if (ch === 'y' || ch === 'r') safeCell(ch, () => drawDoor(ch, px, py));
        else if (ch === 'u' || ch === 'n') safeCell(ch, () => drawStairs(ch, px, py, isTowerDoorCell(ch, state)));
        else if (ch === 'M') safeCell(ch, () => drawMerchant(px, py, simT));
        // 2026-12-21：器阁（`<`，神器店）与行商秤（`>`，跟着人走的移动商店）各有一套图形，
        // 与普通摊分开画——玩家隔着半屏也要认得出这不是同一家店。
        else if (ch === '<') safeCell('<', () => drawArtShop(px, py, simT));
        else if (ch === '>') safeCell('>', () => drawMobileShop(px, py, simT));
        else if (ch === '&') {
          // 2026-12-04 用户：「公主姐姐进去后为什么背景是亮的格子，跟其他空地格不一样」。
          // 那块暖灰石板是上一版为了「让凹龛的地面和墙分开」加的，实测读成了「她踩着一块亮砖」。
          // 凹龛本来就有三面墙的 AO 压暗，地面不需要再提亮——这一格现在就是普通地板。
          // 2026-12-08 换人：格子上的教学 NPC 是精灵（drawElder，冷光灵体）。
          safeCell(ch, () => drawElder(px, py, simT));
        }
        else if (ch === 'T') {
          // 2026-12-15 用户「公主在地图上的图标太丑陋了要更换」：原来这里是 groundShadow + 黄光 +
          // drawEmoji('👸')。改走位图管线 + 手绘兜底（见 drawPrincess）。
          safeCell('T', () => drawPrincess(px, py, simT));
        } else if (ch === 'X') {
          // 祭坛：石台 + 三盏未燃尽的灯
          // 2026-12-12 15:0x：320 档实测「物件比装饰更暗」——墙上的火把（`drawTorches`，半径 1.75 格、
          // lighter 叠加）比这一格醒目得多，而无名塔暗底上那块近黑石台几乎贴进地板。
          // 玩家要拿的遗物砖输给了布景灯 ⇒ 提「三灯亮度 + 黄铜台沿」，不提光半径（那会跟火把抢注意力，
          // 也会让「一格亮一片」读成事件格）。三盏灯 320 档仍是一排小点，靠台沿轮廓先认出来。
          groundShadow(px, py, TILE * 0.3, 0.4);
          ctx.fillStyle = 'rgba(20,16,12,0.9)';
          roundRect(px + TILE * 0.2, py + TILE * 0.46, TILE * 0.6, TILE * 0.4, TILE * 0.06);
          ctx.fill();
          // 黄铜台沿：暗底（无名塔 / 钟塔）上先靠这一圈读出「这是一张台子」
          ctx.strokeStyle = 'rgba(214,178,104,0.42)';
          ctx.lineWidth = 1;
          roundRect(px + TILE * 0.2, py + TILE * 0.46, TILE * 0.6, TILE * 0.4, TILE * 0.06);
          ctx.stroke();
          ctx.fillStyle = 'rgba(236,200,112,0.3)';
          ctx.fillRect(px + TILE * 0.22, py + TILE * 0.46, TILE * 0.56, 2);
          const gl = 0.55 + Math.sin(simT / 620) * 0.45;
          glow('rgba(255,210,130,' + (0.28 + gl * 0.28).toFixed(2) + ')', TILE * 0.4);
          for (let k = 0; k < 3; k++) {
            const cx = px + TILE * (0.34 + k * 0.16);
            const cy = py + TILE * 0.36 + Math.sin(simT / 380 + k) * TILE * 0.02;
            ctx.fillStyle = 'rgba(255,228,164,' + (0.62 + gl * 0.34).toFixed(2) + ')';
            ctx.beginPath();
            ctx.arc(cx, cy, TILE * 0.055, 0, Math.PI * 2);
            ctx.fill();
          }
          noGlow();
        } else if (ch === '?') {
          // 路遇：一盏挂在钉子上的灯，下面站着一个看不清的人
          groundShadow(px, py, TILE * 0.26, 0.35);
          const pg = 0.5 + Math.sin(simT / 900) * 0.5;
          glow('rgba(255,214,150,' + (0.16 + pg * 0.14).toFixed(2) + ')', TILE * 0.5);
          // 灯
          ctx.fillStyle = 'rgba(255,226,168,' + (0.55 + pg * 0.4).toFixed(2) + ')';
          ctx.beginPath();
          ctx.arc(px + TILE * 0.62, py + TILE * 0.3, TILE * 0.055, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,226,168,0.22)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px + TILE * 0.62, py + TILE * 0.3);
          ctx.lineTo(px + TILE * 0.62, py + TILE * 0.14);
          ctx.stroke();
          // 人影
          ctx.fillStyle = 'rgba(16,14,20,0.82)';
          ctx.beginPath();
          ctx.moveTo(px + TILE * 0.34, py + TILE * 0.8);
          ctx.quadraticCurveTo(px + TILE * 0.34, py + TILE * 0.42, px + TILE * 0.48, py + TILE * 0.42);
          ctx.quadraticCurveTo(px + TILE * 0.62, py + TILE * 0.42, px + TILE * 0.62, py + TILE * 0.8);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(255,226,168,' + (0.35 + pg * 0.35).toFixed(2) + ')';
          ctx.font = Math.round(TILE * 0.34) + 'px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('?', px + TILE * 0.48, py + TILE * 0.3);
          noGlow();
        } else if (ch === 'K') {
          // 塔心石：石台 + 三盏灯 + 一颗会跳的心
          const beat = Math.pow(Math.max(0, Math.sin(simT / 700)), 3);
          const g2 = ctx.createRadialGradient(px + TILE / 2, py + TILE * 0.5, 1, px + TILE / 2, py + TILE * 0.5, TILE * 0.62);
          g2.addColorStop(0, 'rgba(255,110,140,' + (0.26 + beat * 0.4).toFixed(3) + ')');
          g2.addColorStop(1, 'rgba(255,110,140,0)');
          ctx.fillStyle = g2;
          ctx.beginPath();
          ctx.arc(px + TILE / 2, py + TILE * 0.5, TILE * 0.62, 0, Math.PI * 2);
          ctx.fill();
          // 石台
          ctx.fillStyle = 'rgba(26,22,26,0.94)';
          roundRect(px + TILE * 0.18, py + TILE * 0.58, TILE * 0.64, TILE * 0.26, TILE * 0.05);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,150,175,0.22)';
          ctx.lineWidth = 1;
          roundRect(px + TILE * 0.18, py + TILE * 0.58, TILE * 0.64, TILE * 0.26, TILE * 0.05);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255,150,175,0.3)';
          ctx.fillRect(px + TILE * 0.2, py + TILE * 0.58, TILE * 0.6, 1.5);
          // 三盏灯
          for (let k = 0; k < 3; k++) {
            const a = -Math.PI / 2 + (k - 1) * 0.85;
            const lx = px + TILE / 2 + Math.cos(a) * TILE * 0.3;
            const ly = py + TILE * 0.52 + Math.sin(a) * TILE * 0.22;
            const fl = 0.4 + Math.abs(Math.sin(simT / 300 + k * 1.7)) * 0.5;
            ctx.fillStyle = 'rgba(255,228,170,' + fl.toFixed(2) + ')';
            ctx.beginPath();
            ctx.arc(lx, ly, TILE * 0.045, 0, Math.PI * 2);
            ctx.fill();
          }
          // 心：一颗嵌在暗石里的红核，随节拍胀缩
          ctx.fillStyle = 'rgba(10,7,11,0.92)';
          ctx.beginPath();
          ctx.arc(px + TILE / 2, py + TILE * 0.54, TILE * 0.29, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,140,165,' + (0.18 + beat * 0.3).toFixed(2) + ')';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(px + TILE / 2, py + TILE * 0.54, TILE * 0.29, 0, Math.PI * 2);
          ctx.stroke();
          const hs = TILE * (0.225 + beat * 0.055);
          ctx.save();
          ctx.translate(px + TILE / 2, py + TILE * 0.56);
          ctx.fillStyle = 'rgba(255,120,150,' + (0.72 + beat * 0.28).toFixed(2) + ')';
          ctx.beginPath();
          ctx.moveTo(0, hs * 0.9);
          ctx.bezierCurveTo(-hs * 1.5, -hs * 0.2, -hs * 0.6, -hs * 1.2, 0, -hs * 0.42);
          ctx.bezierCurveTo(hs * 0.6, -hs * 1.2, hs * 1.5, -hs * 0.2, 0, hs * 0.9);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,225,235,' + (0.35 + beat * 0.4).toFixed(2) + ')';
          ctx.beginPath();
          ctx.arc(-hs * 0.42, -hs * 0.42, hs * 0.24, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (ch === 'J') {
          groundShadow(px, py, TILE * 0.22, 0.3);
          glow('rgba(200,160,255,0.42)', TILE * 0.42);
          drawEmoji('📜', px, py + Math.sin(simT / 500) * TILE * 0.03, 0.56);
          noGlow();
        } else if (ch === '!') {
          // 塔的碑文（2026-12-04 用户：「完全没变呀，也看不出来是碑文」）。
          // 上一版是一个圆角矩形 + 三行短横，34px 下读成「一张纸」或「一个箱子」。
          // 碑的可读性全在三件事上：**拱顶**（上圆下方）、**比人宽的基座**、**竖排刻痕**。
          // 这一版三件都做满格，读过之后光熄（刻痕变暗、地上冷光消失）。
          const read = state.flags && state.flags.steleRead;
          const bx = px + TILE * 0.5;
          const byBase = py + TILE * 0.87;
          const hw = TILE * 0.31;              // 碑身半宽
          const yTop = py + TILE * 0.19;       // 拱顶最高点
          groundShadow(px, py, TILE * 0.36, 0.46);
          if (!read) glow('rgba(159, 216, 255, 0.18)', TILE * 0.56);
          // 基座：两块台阶，比碑身宽一圈
          ctx.fillStyle = 'rgba(52, 58, 72, 0.98)';
          ctx.beginPath();
          ctx.moveTo(bx - hw * 1.42, byBase);
          ctx.lineTo(bx + hw * 1.42, byBase);
          ctx.lineTo(bx + hw * 1.26, byBase - TILE * 0.09);
          ctx.lineTo(bx - hw * 1.26, byBase - TILE * 0.09);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(12, 16, 22, 0.7)';
          ctx.lineWidth = 1;
          ctx.stroke();
          // 碑身：上圆下方
          const body = () => {
            ctx.beginPath();
            ctx.moveTo(bx - hw, byBase - TILE * 0.09);
            ctx.lineTo(bx - hw, yTop + hw);
            ctx.quadraticCurveTo(bx - hw, yTop, bx, yTop);
            ctx.quadraticCurveTo(bx + hw, yTop, bx + hw, yTop + hw);
            ctx.lineTo(bx + hw, byBase - TILE * 0.09);
            ctx.closePath();
          };
          body();
          const stg = ctx.createLinearGradient(bx - hw, yTop, bx + hw, byBase);
          stg.addColorStop(0, 'rgba(74, 84, 102, 0.99)');
          stg.addColorStop(0.55, 'rgba(48, 55, 70, 0.99)');
          stg.addColorStop(1, 'rgba(34, 40, 52, 0.99)');
          ctx.fillStyle = stg;
          ctx.fill();
          body();
          ctx.strokeStyle = 'rgba(159, 216, 255, ' + (read ? 0.16 : 0.44) + ')';
          ctx.lineWidth = 1.1;
          ctx.stroke();
          // 拱顶内的一圈浮雕线：让「圆头」不只靠剪影
          ctx.beginPath();
          ctx.arc(bx, yTop + hw * 0.92, hw * 0.62, Math.PI * 1.08, Math.PI * 1.92);
          ctx.strokeStyle = 'rgba(159, 216, 255, ' + (read ? 0.1 : 0.26) + ')';
          ctx.lineWidth = 1;
          ctx.stroke();
          // 刻痕：四行（最后一行短，像没写完的落款）
          const lit = read ? 0.16 : 0.44 + Math.sin(simT / 700) * 0.12;
          ctx.fillStyle = 'rgba(178, 226, 255, ' + lit.toFixed(2) + ')';
          for (let ln = 0; ln < 4; ln++) {
            const lw = TILE * (ln === 3 ? 0.18 : (ln === 1 ? 0.3 : 0.38));
            ctx.fillRect(bx - TILE * 0.19, yTop + TILE * (0.24 + ln * 0.105), lw, Math.max(1, TILE * 0.036));
          }
        } else if (D.monsters[ch]) {
          const info = threatNow && threatNow.get(y * COLS + x);
          curWall = !!(info && info.w);
          curTier = info ? info.t : 1;
          safeCell(ch, () => drawMonster(ch, px, py, simT));
          curWall = false;
          curTier = 1;
        }
        else if (D.items[ch] || ch === '$') safeCell(ch, () => drawItem(ch, px, py, simT));
      }
    }

    // 层阶之钥往前开一层留下的封印：物件已被拿走，原地只余一道锁印
    const seals = state.flags && state.flags.gateSeals;
    if (seals && seals.length) {
      for (const q of seals) {
        if (q.floor !== state.floor) continue;
        const px = q.x * TILE;
        const py = q.y * TILE;
        groundShadow(px, py, TILE * 0.26, 0.42);
        ctx.save();
        ctx.strokeStyle = 'rgba(201,74,82,0.55)';
        ctx.lineWidth = Math.max(1, TILE * 0.035);
        ctx.setLineDash([TILE * 0.09, TILE * 0.07]);
        ctx.beginPath();
        ctx.arc(px + TILE / 2, py + TILE / 2, TILE * 0.31, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        drawEmoji('🔒', px, py, 0.42);
      }
    }

    drawStage = 'ambient';
    if (deco) {
      layer('ambient', () => updateAmbient(lastDt));
      layer('overlay', drawAmbientOverlay);
      layer('target', drawTargetMarker);
      layer('route', drawRoutePreview);
    }

    // 玩家（disp._moving 给小生物的受惊判定用：目标格与显示格没重合 = 正在走）
    drawStage = 'player';
    // 2026-12-08 用户报「移动会漂移过去、不按路径走、路径上的道具没吃到」：原系数 8e-4 太慢
    // ——105ms 一步的节奏里人还拖在上上格，视觉切角、贴点错位全是它。收到 1e-14：
    // 任意帧率下 83ms 内收敛 93%+，一步走完人已钉在目标格（残量 <3.4%≈1.4px），
    // 快走不再「漂」；插值本身保留（步与步之间的滑动观感还在）。
    const k = 1 - Math.pow(1e-14, lastDt / 1000);
    // 目标格也自愈：引擎那边万一给出非数（坏档 / 换层半状态），插值会把 NaN 抹进 disp，
    // 主角连同光照一起消失——这里宁可让他停在原地。
    const tx = Number.isFinite(state.x) ? state.x : disp.x;
    const ty = Number.isFinite(state.y) ? state.y : disp.y;
    disp._tx = tx;
    disp._ty = ty;
    const nx = tx;
    if (nx > disp.x + 0.02) face = 1;
    else if (nx < disp.x - 0.02) face = -1;
    disp.x += (tx - disp.x) * k;
    disp.y += (ty - disp.y) * k;
    if (Math.abs(tx - disp.x) < 0.02) disp.x = tx;
    if (Math.abs(ty - disp.y) < 0.02) disp.y = ty;
    if (!Number.isFinite(disp.x) || !Number.isFinite(disp.y)) { disp.x = tx; disp.y = ty; }
    disp._moving = Math.abs(tx - disp.x) > 0.04 || Math.abs(ty - disp.y) > 0.04;
    if (disp._moving) pushHeroTrail(disp.x, disp.y, simT);
    try { drawHeroTrail(simT); } catch (e) {}
    try { drawHeroGlow(disp.x * TILE, disp.y * TILE); } catch (e) {}
    try {
      drawPlayer(disp.x * TILE, disp.y * TILE, simT);
    } catch (err) {
      // 位图解码异常等：人画不出来也得留个坐标，下面那圈标记照画
      noteRenderFail('hero', err);
      drawHeroFallback(disp.x * TILE, disp.y * TILE);
    }
    drawHeroMark(disp.x * TILE, disp.y * TILE, simT);

    // 光照
    drawStage = 'light';
    if (deco) {
      layer('lighting', drawLighting);
      layer('torches', drawTorches);
      layer('beam', drawBeam);
      layer('badges', () => drawBadges(state));
    }

    // 换层淡入：斜坡必须用调用方给的时长（写死 280 会让 fade(420) 前 140ms 纯黑）
    // 2026-12-15 05:0x（加练 美术 焦点C）：幕布挪到 fx 层**之前**——它原来在整帧最后落笔，
    // 而「上楼回血 +N❤」「惜挡之环 +N💰」这两个飘字是在 `enterFloor` 调 `fade(320)` **之前**生成的
    // （main.js 楼梯那一支：先 addFloat 再 enterFloor），于是它们的整个弹跳 pop（前 25% 寿命＝225ms）
    // 连同头 320ms 透明度全被黑幕压掉，900ms 的演出只剩后 580ms 平平静静地飘完。
    // 幕布该盖的是世界（棋盘 / 实体 / 光照），「刚才发生了什么」的反馈画在幕布之上。
    if (now < fadeUntil) {
      const p = (fadeUntil - now) / fadeDur;
      ctx.fillStyle = `rgba(5,7,12,${Math.min(1, p)})`;
      ctx.fillRect(-TILE, -TILE, TILE * (COLS + 2), TILE * (ROWS + 2));
    }

    if (deco) {
      layer('fx', drawFx);
      layer('vignette', () => drawVignette(state));
    }

    // 全屏白脉冲
    const pp = (now - pulseStart) / 430;
    if (pp >= 0 && pp < 1) {
      ctx.fillStyle = `rgba(255,244,214,${(0.72 * (1 - pp)).toFixed(3)})`;
      ctx.fillRect(-TILE, -TILE, TILE * (COLS + 2), TILE * (ROWS + 2));
    }

    // 高光星芒：十字光束（竖光柱冲天 + 横光带扫屏 + 收束光斑），1.15 秒
    // 金色 = 拾取遗物；红色 = 章末 Boss 倒下
    if (relicBeam) {
      const rp = (now - relicBeam.start) / 1150;
      if (rp >= 1) {
        relicBeam = null;
      } else {
        const red = !!relicBeam.red;
        const bx = relicBeam.tx * TILE + TILE / 2;
        const by = relicBeam.ty * TILE + TILE / 2;
        const H = TILE * ROWS;
        const fadeIn = Math.min(1, rp / 0.12);
        const fadeOut = rp < 0.55 ? 1 : 1 - (rp - 0.55) / 0.45;
        const a = fadeIn * fadeOut;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        // 竖光柱：中段最亮、上下端羽化，顶部直接冲出画面
        const vw = TILE * (0.34 + 0.5 * Math.sin(Math.min(1, rp * 1.25) * Math.PI));
        const gv = ctx.createLinearGradient(0, 0, 0, by);
        if (red) {
          gv.addColorStop(0, 'rgba(255,200,180,0)');
          gv.addColorStop(0.55, `rgba(255,150,125,${(0.5 * a).toFixed(3)})`);
          gv.addColorStop(1, `rgba(255,215,195,${(0.9 * a).toFixed(3)})`);
        } else {
          gv.addColorStop(0, 'rgba(255,240,200,0)');
          gv.addColorStop(0.55, `rgba(255,236,180,${(0.5 * a).toFixed(3)})`);
          gv.addColorStop(1, `rgba(255,246,214,${(0.9 * a).toFixed(3)})`);
        }
        ctx.fillStyle = gv;
        ctx.fillRect(bx - vw / 2, -TILE, vw, by + TILE);
        // 横光带：沿拾取点高度向两侧展开
        const hw = TILE * COLS * Math.min(1, rp * 2.1);
        const hh = TILE * (0.2 + 0.32 * Math.sin(Math.min(1, rp * 1.2) * Math.PI));
        const gh = ctx.createRadialGradient(bx, by, 1, bx, by, Math.max(1, hw / 2));
        if (red) {
          gh.addColorStop(0, `rgba(255,205,185,${(0.85 * a).toFixed(3)})`);
          gh.addColorStop(0.5, `rgba(232,110,95,${(0.34 * a).toFixed(3)})`);
          gh.addColorStop(1, 'rgba(201,74,82,0)');
        } else {
          gh.addColorStop(0, `rgba(255,244,210,${(0.85 * a).toFixed(3)})`);
          gh.addColorStop(0.5, `rgba(255,220,140,${(0.34 * a).toFixed(3)})`);
          gh.addColorStop(1, 'rgba(255,210,120,0)');
        }
        ctx.fillStyle = gh;
        ctx.fillRect(bx - hw / 2, by - hh / 2, hw, hh);
        ctx.restore();
        // 收束光斑：拾取点上一颗先胀后缩的亮核
        const coreT = Math.sin(rp * Math.PI);
        const coreR = TILE * (0.28 + coreT * 0.62);
        const gc = ctx.createRadialGradient(bx, by, 1, bx, by, coreR);
        if (red) {
          gc.addColorStop(0, `rgba(255,235,220,${(0.95 * a).toFixed(3)})`);
          gc.addColorStop(0.6, `rgba(255,150,130,${(0.5 * a).toFixed(3)})`);
          gc.addColorStop(1, 'rgba(201,74,82,0)');
        } else {
          gc.addColorStop(0, `rgba(255,250,230,${(0.95 * a).toFixed(3)})`);
          gc.addColorStop(0.6, `rgba(255,224,150,${(0.5 * a).toFixed(3)})`);
          gc.addColorStop(1, 'rgba(255,210,120,0)');
        }
        ctx.fillStyle = gc;
        ctx.beginPath();
        ctx.arc(bx, by, coreR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // （换层淡入的幕布已挪到 fx 层之前，见上面 draw() 里的同名注释）

    ctx.restore();
  }

  // 兜底画面：连安全帧都画崩了才走到这里——有静态层就用静态层（真砖墙比素底好看得多），
  // 没有才退回素底；主角一律画，所以他永远不会「消失」。
  function rescue(state) {
    const map = state && state.maps ? state.maps[state.floor] : null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    let painted = false;
    try {
      if (bgCanvas && bgCanvas.width > 0 && bgCanvas.height > 0) {
        ctx.drawImage(bgCanvas, 0, 0, TILE * COLS, TILE * ROWS);
        painted = true;
      }
    } catch (e) {}
    if (!painted) {
      try { paintFlatBoard(map); } catch (e2) {}
    }
    const hx = Number.isFinite(disp.x) ? disp.x : (state && Number.isFinite(state.x) ? state.x : 1);
    const hy = Number.isFinite(disp.y) ? disp.y : (state && Number.isFinite(state.y) ? state.y : 1);
    try { drawHeroMark(hx * TILE, hy * TILE, simT); } catch (e3) {}
    try { drawHeroFallback(hx * TILE, hy * TILE); } catch (e4) {}
  }

  // 主循环只调它：单帧画崩了也要把「自己站哪」留在屏幕上，且下一帧还能继续画。
  // 旧实现让异常直接冒到主循环：整帧停在半途（主角还没画），玩家看到的就是「卡死 + 找不到人」。
  // 2026-12-01 二段降级：先重画一帧「安全帧」（跳过所有装饰层），只有安全帧也崩才进 rescue。
  // 起因：用户报「遇到公主姐姐之后棋盘变成一片暗格子」——那是 rescue 的素底，能看见路，
  // 但整座塔的质感全没了；而真正抛错的往往只是一层光效。
  let drawErrAt = 0;
  let safeUntil = 0;
  // 降级计数（2026-12-01）：兜底画面对玩家是「塔突然没了」，对我们却几乎是隐形的——
  // 手机控制台看不到。这里把每次降级报到 main 的漏斗里（同一 kind+stage 10 秒一条），
  // 下一版就能知道线上到底触发过没有、卡在哪一层、哪一段。
  const degrade = { safe: 0, rescue: 0, cell: 0 };
  let degradeSink = null;
  function noteDegrade(kind) {
    if (kind in degrade) degrade[kind]++;
    try { if (degradeSink) degradeSink({ kind: kind, stage: drawStage, floor: lastFloor }); } catch (e) {}
  }
  function drawSafe(state) {
    const safe = performance.now() < safeUntil;
    try {
      draw(state, safe);
      return;
    } catch (err) {
      dirty = true;
      const now = performance.now();
      if (now - drawErrAt > 1000) {
        drawErrAt = now;
        const msg = String((err && err.message) || err || 'unknown');
        try {
          const arr = window.__tmRenderErrors = window.__tmRenderErrors || [];
          arr.push({ at: Date.now(), msg: 'draw@' + (drawStage || '?') + ': ' + msg, stack: String((err && err.stack) || '').split('\n')[1] || '' });
          if (arr.length > 10) arr.shift();
        } catch (e2) {}
        try { if (typeof console !== 'undefined' && console.warn) console.warn('[draw@' + drawStage + ']', msg); } catch (e3) {}
      }
      // 硬复位：把上一帧残留的 save 栈、transform、裁剪一并清掉（reset 在新版浏览器都有，
      // 没有就退化成重设 transform——普通 canvas 每帧都从这里开始，本来也不需要栈里有什么）。
      try {
        if (typeof ctx.reset === 'function') ctx.reset();
        else {
          canvas.width = canvas.width;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      } catch (e4) {}
      // 二段：安全帧（跳过装饰层）——棋盘、怪、道具、主角都还在，只是没有光
      safeUntil = performance.now() + 5000;
      noteDegrade('safe');
      try {
        draw(state, true);
        return;
      } catch (e5) {
        try {
          const arr = window.__tmRenderErrors = window.__tmRenderErrors || [];
          arr.push({ at: Date.now(), msg: 'safe@' + (drawStage || '?') + ': ' + String((e5 && e5.message) || e5), stack: '' });
          if (arr.length > 10) arr.shift();
        } catch (e6) {}
      }
      noteDegrade('rescue');
      try { rescue(state); } catch (e7) {}
    }
  }

  // ---------- 图标：把棋盘上的同一套剪影画进任意 canvas ----------
  // 为什么要有这条出口：11-17 起棋盘上的怪与勇者都是手绘剪影，而图鉴 / 怪物速查卡 / 战斗演出
  // 三处仍是整格 emoji —— 同一只怪在两屏里长成两种东西，正是「格子上的 emoji 太丑」那条反馈的残留。
  // 做法：临时把模块级 ctx/TILE 指向目标画布（同步调用、单线程，画完立刻换回），
  // 复用 drawMonster / drawPlayer 本体——绝不复制第二份造型，否则下次改造型又要改两处。
  // show：CSS 显示尺寸（可小于 ss）。图标要在 48px 的槽里看清，得用 96 的背板再缩到 48——
  // 否则 48 的背板上剪影只占 30px，缩略档的角/齿全糊。
  // 图标背板尺寸与它的设备倍率——paintInto 与 paintIcon 必须读同一份（图标要按这个算自己需要哪一档）。
  function iconSs(size) { return Math.max(16, Math.round(size || 40)); }
  function iconDpr() { return Math.min(2, window.devicePixelRatio || 1); }
  function paintInto(cv, size, drawer, show) {
    if (!cv || typeof cv.getContext !== 'function') return false;
    const ss = iconSs(size);
    const disp = Math.max(16, Math.round(show || ss));
    const d = iconDpr();
    cv.width = Math.round(ss * d);
    cv.height = Math.round(ss * d);
    cv.style.width = disp + 'px';
    cv.style.height = disp + 'px';
    const c2 = cv.getContext('2d');
    c2.setTransform(d, 0, 0, d, 0, 0);
    c2.clearRect(0, 0, ss, ss);
    const oldCtx = ctx, oldTile = TILE, oldFace = face, oldIcon = iconMode;
    ctx = c2; TILE = ss; face = 1; iconMode = true; // 图标一律朝右：棋盘上的转身状态不该漏进静态卡片
    try { drawer(ss); } finally { ctx = oldCtx; TILE = oldTile; face = oldFace; iconMode = oldIcon; }
    // 收边：画布四周 8% 用 alpha 淡出，把「背光尾巴 + 剪影自身的光晕」在出画布之前收干净。
    // 不这样做的话，玩家与怪自己的暖色光晕（全塔唯一光源）会一路顶到画布边被硬切一刀，
    // 图标底下就多出一块有直边的方牌——这正是「格子上像垫了灰牌」的观感来源。
    c2.globalCompositeOperation = 'destination-in';
    const rim = c2.createRadialGradient(ss / 2, ss / 2, ss * 0.42, ss / 2, ss / 2, ss * 0.5);
    rim.addColorStop(0, 'rgba(0,0,0,1)');
    rim.addColorStop(1, 'rgba(0,0,0,0)');
    c2.fillStyle = rim;
    c2.fillRect(0, 0, ss, ss);
    c2.globalCompositeOperation = 'source-over';
    return true;
  }

  // 卡片没有地板：纯近黑剪影摆在深色面板上会糊成一团（实测 30px 只剩一个黑块），
  // 所以先铺一层族色（Boss 用锁匠光色）柔光当"灯位"——顺带保住「同族同色」这条语义。
  // 半径与圆心必须落在画布半宽（ss/2）之内——超出去渐变在四边就不是 0，
  // 背光会被裁成一块硬边亮方块（48px 上看像给图标垫了块灰牌）。
  function iconBackdrop(ss, light) {
    const g = ctx.createRadialGradient(ss / 2, ss / 2, 1, ss / 2, ss / 2, ss * 0.5);
    g.addColorStop(0, light + '0.42)');
    g.addColorStop(0.6, light + '0.14)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, ss, ss);
  }

  // 怪物图标：小怪走剪影、Boss 走站姿锁匠、未收录的字符仍由 drawMonster 自己兜 emoji
  function paintIcon(cv, ch, size, show) {
    const m = D.monsters && D.monsters[ch];
    if (!m) return false;
    const pal = m.deep ? MINION_KIND_COLOR_DEEP : MINION_KIND_COLOR;
    const light = m.boss
      ? (BOSS_LIGHT[ch] || BOSS_LIGHT.Z)[1]
      : (pal[(MINION_ART[ch] || {}).c] || pal['构'])[1];
    // 图标按**自身**设备像素选档（速查卡 48 / 战前卡 112 / 图鉴行 30），不是棋盘那一档：
    // 棋盘 40 CSS px 只载了 64 档，战前卡却要把怪画到 112 ⇒ 手上的档原生不够就当场补这一只。
    // 以前这里只判「一张位图都没有」，于是「有 32 档但背板要 128」一律静默放大（2026-12-04 记的
    // 「32 档设备上图鉴丢 64 档兜底」，根因是空闲预热调 `bmpTier()` 与棋盘同档＝空转）。
    const need = tierForPx(iconSs(size) * iconDpr());
    const short = readyTierPx(MINION_BMP[ch], m.deep) < TIER_PX[need];
    if (short) loadMinionTier(need, !!m.deep, ch);
    // 图鉴/速查卡是「识别」用途，不跟当层比强弱：一律按基准档画（curTier 0），
    // 否则棋盘上被放大成「硬茬」的那只，在图鉴里也顶着同一副大身板，反而认不出来。
    const okPaint = paintInto(cv, size, (ss) => {
      iconBackdrop(ss, light);
      const pt = curTier, pw = curWall;
      curTier = 1; curWall = false;
      drawMonster(ch, 0, 0, simT);
      curTier = pt; curWall = pw;
    }, show);
    // 位图是懒加载的：图标只画一次，位图没解码完就**永久**停在矢量造型
    // （图鉴里的怪与棋盘上的怪两种长相——2026-12-04 量出来的冷/热两态差就是这个）。
    // 这里给它挂一次「到了再画一遍」，只挂一次、画完即摘，不叠监听。
    if (okPaint && !m.boss && MINION_ART[ch]) {
      const rec = MINION_BMP[ch];
      if (rec && (!pickMinionBmp(rec, m.deep) || short) && !cv.__bmpHooked) {
        cv.__bmpHooked = true;
        const again = () => {
          if (!cv.isConnected) return;
          if (!pickMinionBmp(rec, m.deep)) return;
          paintInto(cv, size, (ss) => {
            iconBackdrop(ss, light);
            const pt = curTier, pw = curWall;
            curTier = 1; curWall = false;
            drawMonster(ch, 0, 0, simT);
            curTier = pt; curWall = pw;
          }, show);
        };
        Object.keys(rec).forEach((k) => {
          const im = rec[k];
          if (!im || bmpReady(im)) return;
          const fire = () => {
            im.removeEventListener('load', fire);
            im.removeEventListener('error', fire);
            again();
          };
          im.addEventListener('load', fire);
          im.addEventListener('error', fire);
        });
      }
    }
    return okPaint;
  }

  function paintHeroIcon(cv, size) {
    return paintInto(cv, size, (ss) => {
      iconBackdrop(ss, PLAYER_LIGHT[1]);
      drawPlayer(0, 0, simT);
    });
  }

  window.Renderer = {
    onScare(fn) { scareCb = typeof fn === 'function' ? fn : null; },
    init, layout, ensureLayout, draw, drawSafe, snapshot, warmText, prewarmFloor, paintIcon, paintHeroIcon,
    addFloat, levelUpFx, shake, fade, freeze, pulse, flashTile, ring, ringPx, burst, relicBeamFx,
    setAmbient, setTarget, setRoutePreview,
    // 量具用（2026-12-11）：换层后画面上还留着上一层路线点串那一类 bug，
    // 只有渲染层自己知道「现在有没有东西在画」——给探针一个直读入口，别去猜像素。
    getRoutePreview: () => routePreview,
    needsDraw: () => dirty,
    getTile: () => TILE,
    // 棋盘列/行（触摸取格、教练高亮都要用它换像素坐标，不能再写死 11）
    getCols: () => COLS,
    getRows: () => ROWS,
    __debugRoute: () => routePreview,
    // 调试/测试：取某只怪在时刻 t 的 idle 动作（纯函数，探针可直接量「多久动一次 / 会不会同时动」）
    __minionAct: (ch, px, py, t) => minionAct(ch, px, py, t),
    // 量具用：形状表本身（`tools/minion-check.html` 从 keys 派生清单、从 f 判「同形复用」）。
    // 手抄一份清单会漏——12-03 新增的 16 个砖在量具里躺了一天没被量过。
    __minionArt: () => MINION_ART,
    // 调试/测试：强制生成一只指定种类的小生物并放慢出生节奏
    __spawnCritter(kind) {
      if (kind === 'slow') { ambient.spawnAcc = -99999; return 'spawn slowed'; }
      return spawnCritter(kind);
    },
    __critters: () => ambient.critters.map((c) => ({ kind: c.kind, state: c.state, x: Math.round(c.x), y: Math.round(c.y) })),
    // 量具用：静态层的指纹（同层同尺寸必须一模一样）。地图「待一会儿自己变了」这类问题，
    // 只看截图分不清是「静态层重画了」还是「上面几层光效在呼吸」——这里给一个确定的哈希。
    __staticHash: () => {
      if (!bgCanvas || !bgCanvas.width) return null;
      const d = bgCanvas.getContext('2d').getImageData(0, 0, bgCanvas.width, bgCanvas.height).data;
      let h = 2166136261;
      for (let i = 0; i < d.length; i += 97) { h ^= d[i]; h = (h * 16777619) >>> 0; }
      return { key: bgKey, w: bgCanvas.width, h: bgCanvas.height, hash: h };
    },
    // 降级上报（2026-12-01）：main 挂一个 sink，渲染层每次降级就报一条；不挂也不影响画。
    setDegradeSink: (fn) => { degradeSink = typeof fn === 'function' ? fn : null; },
    __degrade: () => ({ safe: degrade.safe, rescue: degrade.rescue, cell: degrade.cell }),
    // 位图就绪度（量具用）：{档位: [就绪, 总数]}，一眼看出「懒加载是不是真的没加载」
    __bmp: () => {
      const out = {};
      for (const ch of Object.keys(MINION_BMP)) {
        for (const k of Object.keys(MINION_BMP[ch])) {
          const o = out[k] || (out[k] = [0, 0]);
          o[1]++;
          if (bmpReady(MINION_BMP[ch][k])) o[0]++;
        }
      }
      return out;
    },
    // 量具用：残影队列（位置与出生时刻）。像素量具要能分清「没画」和「画了但太淡」
    __trail: () => heroTrail.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), age: Math.round(simT - p.t) })),
    __rings: () => rings.map((r) => ({ px: r.px == null ? null : Math.round(r.px), py: r.py == null ? null : Math.round(r.py), color: r.color })),
    // 调试/测试：强制场上小生物立刻受惊（验证涟漪 + 音效钩子）
    __scareAll() {
      let n = 0;
      for (const c of ambient.critters) {
        if (c.state === 'scare') continue;
        c.state = 'scare';
        c.scareBoost = 1.8;
        ringPx(c.x, c.y, scareColor(c.kind));
        if (scareCb) scareCb();
        n++;
      }
      return n;
    },
    // 调试/截图：清场后把三只小生物固定摆在画面中部（悬停态），便于确定性验证
    __placeCritters() {
      ambient.critters.length = 0;
      ambient.spawnAcc = -99999;
      const SW = TILE * COLS, SH = TILE * ROWS;
      const mk = (kind, fx, fy) => {
        const c = {
          kind, x: SW * fx, y: SH * fy,
          vx: 0.7, vy: -0.3,
          born: simT, seed: 42, state: 'hover', hoverT: 0,
          hoverDur: 999, wing: 1.2, glowT: 0.8, speed: kind === 'bat' ? 150 : kind === 'moth' ? 40 : 24,
        };
        ambient.critters.push(c);
      };
      mk('firefly', 0.3, 0.3);
      mk('moth', 0.62, 0.42);
      mk('bat', 0.42, 0.68);
      return 'placed 3';
    },
    // 量具用（2026-12-13）：把主角显示坐标钉到引擎格上，`_moving` 一并归零。
    // 无头浏览器 + virtual-time 下每帧 dt 极小，插值系数 k≈0 ⇒ disp 追不上目标格，
    // `_moving` 会长时间为 true —— 那正是受惊判定的前置条件，量「静止该不该出圈」时会被这个
    // 环境噪声污染（实测 disp 停在 4.63 而引擎已在 5,5）。真机 83ms 就收敛，本接口只服务量具。
    __pinDisp() {
      const st = window.Engine && window.Engine.state && window.Engine.state();
      if (!st) return false;
      disp.x = st.x; disp.y = st.y;
      disp._tx = st.x; disp._ty = st.y;
      disp._moving = false;
      return true;
    },
    // 量具用（2026-12-13）：把一只悬停生物摆到指定格，专测「玩家静止/移动时会不会受惊出圈」。
    // `__placeCritters` 的位置是写死的三分点，量不到「贴脸」这一档（那正是报障的现场）。
    __critterTo(tx, ty, kind) {
      ambient.critters.length = 0;
      ambient.spawnAcc = -99999;
      const c = {
        kind: kind || 'firefly',
        x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2,
        vx: 0.7, vy: -0.3,
        born: simT, seed: 42, state: 'hover', hoverT: 0,
        hoverDur: 999, wing: 1.2, glowT: 0.8, speed: 24,
      };
      ambient.critters.push(c);
      return { x: c.x, y: c.y };
    },
  };
})();
