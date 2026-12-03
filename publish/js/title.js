// TowerMates · 标题页氛围层（js/title.js，2026-12-03）
// ---------------------------------------------------------------------------
// 只做表现，不碰游戏状态：余烬粒子、点击迸溅、版本号、设置齿轮的焦点回位。
// 开局流程、存档判定、按钮显隐全部仍由 main.js 管；这里任何一步失败都必须静默降级，
// 绝不允许因为一层装饰挡住「开始游戏」。
//
// 三个约束（与全作一致）：
//   ① 只在标题页可见时跑 rAF；页面切后台、开始游戏、进设置遮罩都停——不留下空转的循环。
//   ② 降级有两条入口：系统 prefers-reduced-motion 与游戏内「画面特效·减弱」（html.fx-low）；
//      降级时只画一张静态余烬图，不跑循环。
//   ③ 不新增任何网络资源：光点用离屏 canvas 预烘三档色温，逐帧只有 drawImage。
(function () {
  'use strict';
  const overlay = document.getElementById('startOverlay');
  const canvas = document.getElementById('titleEmbers');
  if (!overlay || !canvas) return;

  let ctx = null;
  try { ctx = canvas.getContext('2d', { alpha: true, desynchronized: true }); } catch (e) {}
  if (!ctx) { canvas.style.display = 'none'; return; }

  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => (mq && mq.matches) || document.documentElement.classList.contains('fx-low');

  // ---------- 预烘光点：三档色温，逐帧不再建渐变 ----------
  const TINTS = ['#ffc37a', '#ff9a4a', '#ff6a26'];
  const sprites = TINTS.map((color) => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, color);
    grd.addColorStop(0.3, color);
    grd.addColorStop(0.62, hexA(color, 0.32));
    grd.addColorStop(1, hexA(color, 0));
    g.fillStyle = grd;
    g.beginPath();
    g.arc(16, 16, 16, 0, Math.PI * 2);
    g.fill();
    return c;
  });
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  // ---------- 状态 ----------
  let W = 0, H = 0, DPR = 1;
  let raf = 0, running = false, last = 0, frames = 0;
  const embers = [];
  const sparks = [];

  function rand(a, b) { return a + Math.random() * (b - a); }

  function makeEmber(initial) {
    // 密度偏下：余烬是从塔门/地面升上来的，不该像雪一样均匀铺满整屏
    const y = initial ? H * (0.12 + 0.88 * Math.pow(Math.random(), 0.62)) : H + rand(5, 60);
    return {
      x: Math.random() * W,
      y,
      vy: -rand(7, 22),
      drift: rand(4, 13),
      ph: Math.random() * Math.PI * 2,
      sp: rand(0.5, 1.5),
      r: rand(1.2, 3.4),
      a: rand(0.4, 0.9) * (0.4 + 0.6 * (y / Math.max(1, H))),
      life: 0,
      max: rand(7, 15),
      tint: (Math.random() * TINTS.length) | 0,
    };
  }

  function targetCount() {
    const n = Math.round((W * H) / 5200);
    return Math.max(40, Math.min(100, n));
  }

  function seed() {
    embers.length = 0;
    const n = targetCount();
    for (let i = 0; i < n; i++) embers.push(makeEmber(true));
    // 塔门附近的几粒大火星：整屏火星可以很淡，但光源旁边必须有「正在烧」的证据
    for (let i = 0; i < 5; i++) {
      const p = makeEmber(true);
      p.x = W * rand(0.52, 0.9);
      p.y = H * rand(0.46, 0.72);
      p.r = rand(1.8, 3);
      p.a = rand(0.6, 0.86);
      p.vy = -rand(3.5, 9);
      p.max = rand(12, 22);
      p.life = rand(0.5, 4);
      embers.push(p);
    }
    sparks.length = 0;
  }

  function resize() {
    const r = overlay.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    if (Math.abs(r.width - W) < 1 && Math.abs(r.height - H) < 1 && dpr === DPR) return false;
    W = r.width; H = r.height; DPR = dpr;
    canvas.width = Math.max(1, Math.round(W * DPR));
    canvas.height = Math.max(1, Math.round(H * DPR));
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    seed();
    return true;
  }

  // ---------- 绘制 ----------
  function paintEmber(p, dt, alphaScale) {
    p.life += dt;
    p.x += (p.drift * 0.35 + Math.sin(p.ph + p.life * p.sp) * 9) * dt;
    p.y += p.vy * dt;
    if (p.y < -24 || p.life > p.max) { Object.assign(p, makeEmber(false)); return; }
    const fadeIn = Math.min(1, p.life * 1.2);
    const fadeOut = Math.max(0, 1 - p.life / p.max);
    const flicker = 0.72 + 0.28 * Math.sin(p.ph + p.life * 3.1);
    const size = p.r * 8.5;
    const heightFade = 0.42 + 0.58 * Math.min(1, p.y / Math.max(1, H));
    const a = p.a * fadeIn * fadeOut * flicker * heightFade * alphaScale;
    ctx.globalAlpha = Math.min(1, a * 0.8);
    ctx.drawImage(sprites[p.tint], p.x - size / 2, p.y - size / 2, size, size);
    // 实心核：只有晕光时，手机上缩成 1px 就等于没有；这颗核让余烬读得出「一粒火」
    ctx.globalAlpha = Math.min(1, a * 1.6);
    ctx.fillStyle = '#ffe0b0';
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, p.r * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }

  function paintSpark(s, dt) {
    s.life += dt;
    s.vy += 26 * dt; // 一点点回落，像火星被风托住
    s.vx *= 0.985;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.life > s.max) return false;
    const k = 1 - s.life / s.max;
    const size = s.r * 9 * (0.5 + k * 0.7);
    ctx.globalAlpha = Math.min(1, k * 1.6) * 0.9;
    ctx.drawImage(sprites[s.tint], s.x - size / 2, s.y - size / 2, size, size);
    return true;
  }

  function frame(t) {
    if (!running) return;
    if (!last) last = t;
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    frames++;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < embers.length; i++) paintEmber(embers[i], dt, 1);
    for (let i = sparks.length - 1; i >= 0; i--) {
      if (!paintSpark(sparks[i], dt)) sparks.splice(i, 1);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    raf = requestAnimationFrame(frame);
  }

  // 降级：一张静态余烬图（同样好看，但没有一帧在动）
  function drawStill() {
    if (!W || !H) return;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < embers.length; i++) {
      const p = embers[i];
      const size = p.r * 6.6;
      ctx.globalAlpha = Math.min(1, p.a * 1.05);
      ctx.drawImage(sprites[p.tint], p.x - size / 2, p.y - size / 2, size, size);
      ctx.globalAlpha = Math.min(1, p.a * 1.45);
      ctx.fillStyle = '#ffe6b8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.1, p.r * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function start() {
    if (running || reduced()) return;
    if (!W || !H) { if (!resize()) return; }
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function burst(x, y, count) {
    if (reduced()) return;
    if (!W && !resize()) return;
    const n = count || 12;
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI * 0.92, -Math.PI * 0.08);
      const sp = rand(36, 170);
      sparks.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        max: rand(0.45, 1.15),
        r: rand(0.7, 1.8),
        tint: (Math.random() * TINTS.length) | 0,
      });
    }
    start();
  }

  // ---------- 可见性 / 设置联动 ----------
  function sync() {
    // 设置面板盖在上面时也停：那一层几乎不透明，余烬一帧也看不见，没必要继续烧。
    const cfgOpen = document.getElementById('cfgOverlay');
    const on = overlay.classList.contains('show') && !(cfgOpen && cfgOpen.classList.contains('show'));
    if (!on) { stop(); return; }
    if (reduced()) {
      stop();
      resize();
      drawStill();
      return;
    }
    resize();
    // 先落一帧静态余烬：首屏第一笔就有东西，rAF 被系统节流时也不至于是一块空画布
    drawStill();
    start();
  }

  if (window.ResizeObserver) {
    let rz = 0;
    new ResizeObserver(() => {
      if (rz) return;
      rz = requestAnimationFrame(() => {
        rz = 0;
        if (!overlay.classList.contains('show')) return;
        // 尺寸一变，canvas 的宽高赋值会把上一帧清掉。降级态或循环没跑起来时必须补一张静态图，
        // 否则表现就是「余烬突然全没了」——首屏正好在字体/地址栏落定后触发一次 resize。
        // 只要尺寸真的变了就补一张静态帧：循环在跑时它会被下一帧覆盖，循环被节流时它就是唯一的一帧。
        if (resize()) drawStill();
      });
    }).observe(overlay);
  } else {
    window.addEventListener('resize', () => { if (resize() && reduced()) drawStill(); });
  }

  new MutationObserver(sync).observe(overlay, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (overlay.classList.contains('show')) sync();
  });
  window.addEventListener('pagehide', stop);

  // ---------- 点击迸溅 ----------
  function hit(e, el) {
    const r = overlay.getBoundingClientRect();
    let x, y;
    if (e && typeof e.clientX === 'number' && (e.clientX || e.clientY)) {
      x = e.clientX - r.left;
      y = e.clientY - r.top;
    } else {
      const b = el.getBoundingClientRect();
      x = b.left + b.width / 2 - r.left;
      y = b.top + b.height / 2 - r.top;
    }
    burst(x, y, el.classList.contains('primary') ? 20 : 12);
  }
  overlay.querySelectorAll('.ts-btn, .ts-gear').forEach((el) => {
    el.addEventListener('pointerdown', (e) => hit(e, el), { passive: true });
    el.addEventListener('click', (e) => { if (e.detail === 0) hit(null, el); });
  });

  // ---------- 版本号 ----------
  const meta = document.querySelector('meta[name="build"]');
  const buildEl = document.getElementById('titleBuild');
  if (meta && buildEl) {
    const b = (meta.content || '').trim();
    buildEl.textContent = b && b !== 'dev' ? 'build ' + b.slice(0, 6) : 'local build';
  }

  // ---------- 设置面板的焦点回位（键盘用户：齿轮 → 面板 → Esc 回到齿轮） ----------
  const cfg = document.getElementById('cfgOverlay');
  const gear = document.getElementById('btnTitleCfg');
  if (cfg && gear) {
    new MutationObserver(() => {
      const open = cfg.classList.contains('show');
      const atTitle = overlay.classList.contains('show');
      if (open) {
        // 焦点落在第一行设置上（不是最底下的「关闭」）：键盘用户一进来就能改东西，
        // 也不会把可滚动面板的焦点环留在屏幕外。
        const first = document.getElementById('cfgFx') || document.getElementById('cfgClose');
        if (first) setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) {} }, 60);
      } else if (atTitle) {
        try { gear.focus({ preventScroll: true }); } catch (e) {}
      }
      sync();
    }).observe(cfg, { attributes: true, attributeFilter: ['class'] });
  }

  // 初始化：首帧之后再起，避免和首屏入场抢第一帧
  const boot = () => {
    if (!resize()) return;
    drawStill();
    // 兜底：rAF 被省电模式/无头环境按住时，静态帧仍然在
    setTimeout(() => { if (!running) drawStill(); }, 450);
    requestAnimationFrame(() => { requestAnimationFrame(sync); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // 调试/验收用：手动来一把火星，不必真的点按钮
  window.__tmTitleFx = { burst, running: () => running, still: drawStill, frames: () => frames, size: () => [W, H, embers.length] };
})();
