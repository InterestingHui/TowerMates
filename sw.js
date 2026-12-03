// sw.js — TowerMates 更新守卫（2026-12-03）
//
// 只做一件事：接管页面导航（打开/刷新 HTML），每次都绕过 HTTP 缓存回源。
// 服务器不给 Cache-Control，手机 webview 会把 index.html 整页缓存住；
// SW 一旦装上，导航请求不再由浏览器缓存决定，而是走这里。
//
// 三条纪律，别改坏：
//  ① 只管 navigate。js/css/图都有 ?v= 指纹，交给 HTTP 缓存（快）；拦它们只会拖慢。
//  ② 永远有回落：no-store 失败 → 普通 fetch → 再失败才报错。最坏等于没装 SW。
//  ③ 不写缓存。这里不存任何东西，所以不存在"SW 自己把旧版留住了"。
const SW_TAG = 'tm-nav-guard-1';

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.mode !== 'navigate') return;
  if (req.method !== 'GET') return;

  event.respondWith(
    fetch(req, { cache: 'no-store' }).catch(function () {
      // 断网 / 网关抽风：退回普通请求，让它走 HTTP 缓存（至少还能开旧版）
      return fetch(req).catch(function () {
        return new Response(
          '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<body style="background:#07090f;color:#c8c2b4;font:15px/1.7 system-ui;padding:15vh 24px;text-align:center">' +
          '<p>信号断了。</p><p style="opacity:.6">连上网再打开一次。</p></body>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      });
    })
  );
});
