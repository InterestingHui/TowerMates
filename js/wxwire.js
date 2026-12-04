// TowerMates · 把关系链桥接挂到现有流程上（H5 下静默空转）
// 只做两件事：结算 → 上报这一局的层数/用时/塔印；打开榜单 → 请开放数据域把好友榜画进 sharedCanvas。
// 好友行**不进名录**（原因见文件尾注释）。
(function () {
  function ready(fn) {
    if (typeof document === 'undefined') return;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }
  ready(function () {
    const tm = window.__tm;
    const B = window.WXBridge;
    if (!tm || !B) return;

    // 结算上报：**胜局与败局都要报**。此前只挂了 showEnd ⇒ 绝大多数局死在第 5–8 层，
    // 好友托管数据几乎从不更新，好友榜上永远只有「很久以前通关的那几个」。
    // 塔友榜按层比，败局的层数一样算数（「我死在第 9 层」正是最想让人看见的一句）。
    function wrapReport(name) {
      const orig = tm[name];
      if (typeof orig !== 'function') return;
      tm[name] = function () {
        const r = orig.apply(this, arguments);
        try { if (tm.lastRun) B.submit(tm.lastRun); } catch (e) { /* 上报失败不影响结算 */ }
        return r;
      };
    }
    wrapReport('showEnd');
    wrapReport('showDeath');

    // 好友榜贴图：子域把榜画进 sharedCanvas，主域每帧把它当图片贴到面板里的 canvas 上。
    // H5 没有 wx/sharedCanvas → 整块保持 hidden，玩家看到的就是原来的挑战码榜。
    function sharedCanvasOf() {
      const wx = window.wx;
      if (!wx || typeof wx.getOpenDataContext !== 'function') return null;
      try {
        const odc = wx.getOpenDataContext();
        if (odc && odc.canvas) return odc.canvas;
      } catch (e) {}
      // 部分基础库只暴露全局 sharedCanvas
      return typeof window.sharedCanvas !== 'undefined' ? window.sharedCanvas : null;
    }

    function mountWxBoard() {
      const wrap = document.getElementById('wxBoardWrap');
      const cv = document.getElementById('wxBoard');
      if (!wrap || !cv) return false;
      const shared = sharedCanvasOf();
      if (!shared) { wrap.hidden = true; return false; }
      wrap.hidden = false;
      // 面板里按实际宽度贴，避免拉伸；高度固定 420 与子域绘制比例对齐
      const w = Math.max(220, Math.round(wrap.clientWidth || 340));
      const h = 420;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px';
      cv.style.height = h + 'px';
      const ctx = cv.getContext('2d');
      if (!ctx) return false;
      const paint = () => {
        try {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(shared, 0, 0, w, h);
        } catch (e) { /* 子域还没画完时 drawImage 会空/抛错，忽略即可 */ }
      };
      paint();
      // 子域是异步取数据再画：多刷几帧收敛（好友榜不需要每帧重绘）
      let n = 0;
      const timer = setInterval(() => {
        paint();
        if (++n > 14) clearInterval(timer);
      }, 180);
      return true;
    }
    window.__tmWxBoard = mountWxBoard; // 供回归/联调直接触发

    const origBoard = tm.openBoard;
    tm.openBoard = function () {
      const r = origBoard.apply(this, arguments);
      try { B.request(); } catch (e) {}
      try { mountWxBoard(); } catch (e) {}
      return r;
    };

    // 好友行**不进名录**（2026-12-04 23:0x 删）。
    // 这里曾把子域回传的好友行写进 `towermates_rivals`，造行时少了 `fs`（46 刻度戳）与 `w`（世界戳）：
    // 读侧 `migrateFloorRecs` 把缺戳当「11-28 换刻度之前 / 世界 1」⇒ 好友 9 层在榜上显示成 16 层、
    // 还被 `isStale` 打上「旧版」压到榜尾；同一批人又出现在上面那张画布上，同屏两个层数。
    // 而这条路在真机上根本走不到：主域没有接收子域消息的通道，子域也从不 postMessage 回传行
    //（`openDataContext/index.js` 只画 sharedCanvas、只发 tm_rank 请求）。
    // 所以好友榜的唯一出口是上面那张画布；主域名录只收「贴挑战码」一条线，两条线不许再合流。
  });
})();
