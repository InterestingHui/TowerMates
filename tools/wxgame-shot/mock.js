// 小游戏环境在浏览器里的最小替身：只够 main-entry + bundle 跑起来、把 canvas 画出来。
// 用途：tools/wxgame-shot.js 用它把「小游戏版」的标题/选塔/立誓屏渲染成图片验收。
// 注意：这不是真机环境，尺寸/DPR/字体都是桌面 Chrome 的，看的是版式不是像素级一致。
(function () {
  // 真身先存下来：main-entry 之后会把 window.Image 换成 makeImage（→ wx.createImage），
  // 这时候再 new Image() 就是自己调自己（无限递归）。
  var NativeImage = window.Image;
  // 屏幕尺寸：默认按设计稿 390×844；`?w=320&h=480` 时跟真视口走（量最窄档的折行/挤压，
  // 不跟的话 canvas 仍是 390×844，截出来只是左上角一块，看着像「整屏被放大」）。
  var DESIGN = { w: 390, h: 844, dpr: 2 };
  try {
    var q = new URLSearchParams(location.search);
    var qw = Number(q.get('w')), qh = Number(q.get('h'));
    if (qw > 0 && qh > 0) DESIGN = { w: qw, h: qh, dpr: 2 };
  } catch (e) {}
  var canvases = [];
  var handlers = { start: [], move: [], end: [], cancel: [], show: [], share: null, clip: '' };

  // 真机的 wx canvas 对「非图片」的 drawImage 参数是静默画不出来，Chrome 会直接抛错。
  // 量具按真机行为对齐，否则 shim 造出来的假 canvas 元素（余烬光点等）会把整包打挂。
  var __origDrawImage = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (img) {
    var ok = img && (img instanceof NativeImage || img instanceof HTMLCanvasElement ||
      (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) ||
      (typeof HTMLVideoElement !== 'undefined' && img instanceof HTMLVideoElement));
    if (!ok) return;
    return __origDrawImage.apply(this, arguments);
  };


  // 任何未捕获异常都留底：量具失败时先看这里，比翻控制台快
  window.onerror = function (msg, src, line, col, err) {
    window.__BOOT_ERR__ = String((err && err.stack) || msg) + ' @' + line + ':' + col;
    return false;
  };

  // 每次进量具都清空存档：否则上一张截图留下的存档会让标题变成「继续游戏」，
  // 后面的 stage（选塔/立誓）就永远点不到（吃过大亏：截出来的「选塔页」其实是封面）。
  try { localStorage.clear(); } catch (e) {}

  // 小游戏全局对象：main-entry 里 `GameGlobal || globalThis` 是裸标识符，浏览器里不存在会直接抛错。
  // 但不能直接给 window —— main-entry 会写 `g.location = shim.location`，
  // 而 window.location 有 setter，赋值在浏览器里等于「导航到 [object Object]」，
  // 整页立刻变成 ERR_FILE_NOT_FOUND（这个坑排查了很久）。所以用 Proxy 吞掉 location/document 的写。
  window.GameGlobal = new Proxy(window, {
    get: function (t, p) { return t[p]; },
    set: function (t, p, v) {
      // location / document / window 在真 window 上是不可写不可配置的：按 Proxy 不变量必须返回 false，
      // 返回 false 在非严格模式下就是「静默失败」——正是我们要的（写 location 会触发导航）。
      // location 必须无条件吞掉：它有 setter（[PutForwards=href]），真赋值就等于导航
      if (p === 'location') return true;
      var d = Object.getOwnPropertyDescriptor(t, p);
      if (d && d.configurable === false) {
        // accessor（window.window / location / document）：没有 setter 就不能算写成功
        if (!('value' in d) && typeof d.set !== 'function') return false;
        if ('value' in d && d.writable === false) return false;
      }
      try { t[p] = v; return true; } catch (e) { return false; }
    },
  });

  // 小游戏里图片路径相对「小游戏根目录」；量具页面在 tools/ 下，所以补一层 ../
  function assetPath(p) {
    var s = String(p);
    if (/^assets\//.test(s)) return '../' + s;
    // 分包里的资产（立绘 pkg/ui、CG pkg/cgN）在真实工程目录下，量具页面在 tools/
    if (/^pkg\//.test(s)) return '../wechat/wxgame/' + s;
    return s;
  }

  window.wx = {
    createCanvas: function () {
      var c = document.createElement('canvas');
      c.width = DESIGN.w * DESIGN.dpr;
      c.height = DESIGN.h * DESIGN.dpr;
      c.style.width = DESIGN.w + 'px';
      c.style.height = DESIGN.h + 'px';
      var first = canvases.length === 0;
      canvases.push(c);
      if (first) { c.style.display = 'block'; document.body.appendChild(c); }
      else { c.style.display = 'none'; document.body.appendChild(c); }
      return c;
    },
    getSystemInfoSync: function () {
      return { screenWidth: DESIGN.w, screenHeight: DESIGN.h, pixelRatio: DESIGN.dpr, platform: 'devtools', system: 'harness' };
    },
    // 原生 Image：包一层 src setter 把包内路径改成相对 tools/
    createImage: function () {
      var im = new NativeImage();
      var d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      var s = d.set.bind(im), g = d.get.bind(im);
      Object.defineProperty(im, 'src', {
        configurable: true,
        get: g,
        set: function (v) { s(assetPath(v)); },
      });
      return im;
    },
    getImageInfo: function (o) {
      var im = new NativeImage();
      im.onload = function () { o.success && o.success({ width: im.width, height: im.height, path: o.src }); };
      im.onerror = function () { o.fail && o.fail(new Error('img fail ' + o.src)); };
      im.src = assetPath(o.src);
    },
    onTouchStart: function (f) { handlers.start.push(f); },
    onTouchMove: function (f) { handlers.move.push(f); },
    onTouchEnd: function (f) { handlers.end.push(f); },
    // touchcancel（2026-12-17 06:0x）：主入口 05:2x 起挂了 wx.onTouchCancel 清按压/拖动状态；
    // 量具此前没有这个入口（api-audit 报「用了但量具没实现」）⇒ 只登记，测试要用时从 __wxHandlers.cancel 触发。
    onTouchCancel: function (f) { handlers.cancel.push(f); },
    // 前台回归 / 转发 / 剪贴板 / 启动参数（2026-12-14 02:0x）：这五个 API 入口里真的在用，
    // 量具里却一个都没有 ⇒ 量具上「什么都不发生」，真机上有行为（最典型的「本地全绿、真机坏」温床；
    // `tools/wxgame-api-audit.js` 一直为此报红，`wxgame-ship` 因此走不到一键）。这里给与
    // `wechat/ci/smoke-game.js` 的 SHIELD 同一套契约：只登记、不伪造结果（回调照真机语义调用）。
    onShow: function (f) { handlers.show.push(f); },
    onShareAppMessage: function (f) { handlers.share = f; },
    showShareMenu: function () {},
    getLaunchOptionsSync: function () { return { query: {}, scene: 1001 }; },
    setClipboardData: function (o) {
      var s = o && o.data != null ? String(o.data) : '';
      handlers.clip = s;
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s); } catch (e) {}
      if (o && typeof o.success === 'function') o.success({});
    },
    // 读剪贴板（2026-12-16 12:0x）：榜页脚「贴朋友的码」调 wx.getClipboardData。
    // 与 setClipboardData 共用 handlers.clip（先 set 再 get 就是「先复制、再来贴」的那条路）。
    getClipboardData: function (o) {
      if (o && typeof o.success === 'function') o.success({ data: String(handlers.clip || '') });
    },
    // 键盘（2026-12-15 18:0x）：榜页脚「落款」调 wx.showKeyboard / onKeyboardConfirm / onKeyboardComplete。
    // 量具只登记不真弹（原生键盘是重复不了的平台界面）；与 smoke-game.js 的 SHIELD 同一套契约。
    showKeyboard: function (o) { handlers.kb = o; if (o && typeof o.success === 'function') o.success({}); },
    onKeyboardConfirm: function (f) { handlers.kbConfirm = f; },
    onKeyboardComplete: function (f) { handlers.kbComplete = f; },
    getStorageSync: function (k) { try { return localStorage.getItem('wx:' + k) || ''; } catch (e) { return ''; } },
    setStorageSync: function (k, v) { try { localStorage.setItem('wx:' + k, v); } catch (e) {} },
    removeStorageSync: function (k) { try { localStorage.removeItem('wx:' + k); } catch (e) {} },
    clearStorageSync: function () { try { localStorage.clear(); } catch (e) {} },
    // 假的开放数据域：给一张离屏 canvas，收到 tm_rank 就在上面画几行假好友，
    // 用来验证「主域把子域画面贴到榜屏」这条路径（真好友数据只能真机看）
    // 浏览器里直接用原生 WebAudio，模拟小游戏的 wx.createWebAudioContext
    createWebAudioContext: function () {
      const AC = window.AudioContext || window.webkitAudioContext;
      return AC ? new AC() : null;
    },
    getOpenDataContext: (function () {
      var odcCv = null;
      return function () {
        if (!odcCv) {
          odcCv = document.createElement('canvas');
          odcCv.width = 600; odcCv.height = 600;
          document.body.appendChild(odcCv);
          odcCv.style.display = 'none';
        }
        return {
          canvas: odcCv,
          postMessage: function (msg) {
            if (!msg || msg.type !== 'tm_rank') return;
            var c = odcCv.getContext('2d');
            c.clearRect(0, 0, odcCv.width, odcCv.height);
            c.fillStyle = 'rgba(17,23,34,0.96)';
            c.fillRect(0, 0, odcCv.width, odcCv.height);
            c.fillStyle = '#e8c46a';
            c.font = '700 30px sans-serif';
            c.fillText('塔友榜（模拟）', 24, 52);
            var rows = [['鼓手', '第 18 层', '真结局'], ['薇洛', '第 12 层', '折戟'], ['老者', '第 9 层', '折戟']];
            rows.forEach(function (r, i) {
              c.fillStyle = 'rgba(255,255,255,0.05)';
              c.fillRect(20, 90 + i * 96, odcCv.width - 40, 78);
              c.fillStyle = '#eaedf4';
              c.font = '26px sans-serif';
              c.fillText(r[0], 40, 130 + i * 96);
              c.fillStyle = '#9fd8ff';
              c.fillText(r[1], 240, 130 + i * 96);
              c.fillStyle = '#8b93a5';
              c.fillText(r[2], 430, 130 + i * 96);
            });
          },
        };
      };
    })(),
    request: function (o) { o && o.fail && o.fail(new Error('no network in harness')); },
    createInnerAudioContext: function () {
      return { play: function () {}, stop: function () {}, pause: function () {}, destroy: function () {},
        src: '', loop: false, volume: 1, onEnded: null, onError: null, seek: function () {} };
    },
    // 下面这几个真机都有；量具里以前没有 ⇒ 走广告/开放数据/分包预载的代码在量具里「什么都不发生」，
    // 真机却会真的执行（2026-12-11 用 api-audit 扫出来的差异）。补成可控的桩，让这些分支在自测里也跑到。
    loadSubpackage: function (o) {
      setTimeout(function () {
        if (o && typeof o.success === 'function') o.success({});
      }, 10);
    },
    onMessage: function (f) { (window.__wxMessages = window.__wxMessages || []).push(f); },
    setUserCloudStorage: function (o) {
      if (o && typeof o.success === 'function') setTimeout(function () { o.success({}); }, 5);
    },
    getFriendCloudStorage: function (o) {
      if (o && typeof o.success === 'function') setTimeout(function () { o.success({ data: [] }); }, 5);
    },
  };

  // 给量具用：按坐标点一下（走的是真机同一条 onTouchEnd 路径）
  window.__wxTap = function (x, y) {
    handlers.end.forEach(function (h) { h({ changedTouches: [{ clientX: x, clientY: y, x: x, y: y }] }); });
  };
  window.__wxHandlers = handlers;
})();
