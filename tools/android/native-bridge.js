/* tools/android/native-bridge.js
 * 只在 Capacitor 壳（APK）里生效的一座小桥。普通浏览器打开时整份文件空转——
 * build-apk-web.js 只把它塞进 build/www，线上 publish/ 里没有这份文件。
 *
 * 它负责三件 H5 不需要、APK 必须的事：
 *   ① 物理返回键：先交给游戏自己的 Escape 语义（关浮层），关不掉再交给原生弹退出确认
 *   ② 屏幕常亮：设置面板里多一行开关（复用 .cfg-row，看起来就是原生的）
 *   ③ 壳里该关掉的东西：长按菜单、文本选中、双击缩放、拖拽、检查更新
 * 原则：不猜游戏内部状态，只读 DOM 与派发原生事件——游戏改版时这里不会静默失效。
 */
(function () {
  'use strict';

  var C = window.Capacitor;
  var native = !!(C && (C.isNativePlatform ? C.isNativePlatform() : C.platform && C.platform !== 'web'));
  if (!native) return;

  var TmNative = (C.Plugins && C.Plugins.TmNative) || null;
  var LS_KEY = 'tm_keep_awake';

  // ---------- ③ 壳里该关掉的东西 ----------
  function injectShellCss() {
    var css = [
      'html,body{-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;}',
      'input,textarea{-webkit-user-select:text;}',   // 过滤框/贴码框还得能选，否则没法改
      '*{-webkit-user-drag:none;}'
    ].join('\n');
    var s = document.createElement('style');
    s.id = 'tm-shell-css';
    s.textContent = css;
    document.head.appendChild(s);
  }
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); }, true);
  // 双击缩放：viewport 已经写了 user-scalable=no，这里再兜一层（部分机型会忽略）
  var lastTap = 0;
  document.addEventListener('touchend', function (e) {
    var now = Date.now();
    if (now - lastTap < 300) e.preventDefault();
    lastTap = now;
  }, { passive: false });

  // ---------- ② 设置面板里的「屏幕常亮」 ----------
  function keepAwakeOn() {
    var v = null;
    try { v = localStorage.getItem(LS_KEY); } catch (e) {}
    return v === null ? true : v === '1';      // 默认开：这是给手机玩的游戏
  }
  function applyKeepAwake(on) {
    try { localStorage.setItem(LS_KEY, on ? '1' : '0'); } catch (e) {}
    if (TmNative && TmNative.setKeepAwake) {
      TmNative.setKeepAwake({ on: !!on }).catch(function () {});
    }
  }

  function injectCfgRow() {
    var list = document.querySelector('#cfgOverlay .cfg-list');
    if (!list || document.getElementById('cfgKeepAwake')) return;
    var btn = document.createElement('button');
    btn.className = 'cfg-row';
    btn.id = 'cfgKeepAwake';
    btn.innerHTML = '<span>屏幕常亮</span><b id="cfgKeepAwakeVal">开</b>';
    // 塞在「检查更新」前面：那行在壳里没有意义，正好一起消失
    var upd = document.getElementById('cfgUpdate');
    if (upd && upd.parentNode === list) list.insertBefore(btn, upd);
    else list.appendChild(btn);
    var val = btn.querySelector('b');
    var sync = function () { val.textContent = keepAwakeOn() ? '开' : '关'; };
    sync();
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      applyKeepAwake(!keepAwakeOn());
      sync();
    });
    // 壳里没有「检查更新」这条路径——版本由 TapTap 发包，藏起来比点出「查不到（离线？）」诚实
    if (upd) upd.style.display = 'none';
  }

  // ---------- ① 物理返回键 ----------
  // 这些浮层的 Escape 是「关掉」，与玩家按 Esc 完全同一条路。
  // 战前面板 / 塔心 / 结局选择 / 立誓 / 回响这几屏的 Esc 是**故意不响应**的
  // （「必须选一个」的屏），所以不列进来——那种时候返回键走退出确认。
  var ESC_CLOSABLE = [
    'bossIntroOverlay', 'portraitOverlay', 'dialogOverlay', 'shopOverlay',
    'devOverlay', 'cfgOverlay', 'boardOverlay', 'codexOverlay',
    'collectionOverlay', 'hintBookOverlay', 'resetConfirmOverlay'
  ];

  window.__tmBack = function () {
    // 标题页：整体交回原生（退出确认）
    var title = document.getElementById('startOverlay');
    if (title && title.classList.contains('show')) return false;

    for (var i = 0; i < ESC_CLOSABLE.length; i++) {
      var ov = document.getElementById(ESC_CLOSABLE[i]);
      if (ov && ov.classList.contains('show')) {
        window.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Escape', code: 'Escape', bubbles: true, cancelable: true
        }));
        return true;
      }
    }
    // 对白打字中（dialogOverlay 已在上面的表里）：Escape = skipDialog，整段跳过，
    // 比直接弹退出确认更贴近玩家预期——所以这里不再单独判断 typing 变量。
    return false;
  };

  // ---------- 启动 ----------
  function boot() {
    injectShellCss();
    injectCfgRow();
    applyKeepAwake(keepAwakeOn());     // 冷启动也把 flag 打上（原生侧默认已开，这里只做对齐）
    // 设置面板是动态可见的，DOM 在但行可能被别的东西清掉——每次开设置补一次
    var opens = { btnCfg: 1, btnTitleCfg: 1 };
    document.addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== document) {
        if (t.id && opens[t.id]) { setTimeout(injectCfgRow, 0); return; }
        t = t.parentNode;
      }
    }, true);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) applyKeepAwake(keepAwakeOn());
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
