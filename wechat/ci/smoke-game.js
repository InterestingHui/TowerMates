// TowerMates · 小游戏本地冒烟（上传前必跑，30 秒）
// 在 Node 里伪造 wx 环境，require 小游戏入口，走真机触控路径点到开局。
// 用法：node wechat/ci/smoke-game.js
// 期望：选塔页: OK | 立誓页: OK | 开局: OK floor=0
'use strict';
const path = require('path');

const SHIELD = {
  createCanvas() {
    return {
      width: 100, height: 100, style: {},
      getContext: () => chain,
    };
  },
  getSystemInfoSync: () => ({ screenWidth: 390, screenHeight: 844, pixelRatio: 2 }),
  onTouchStart() {}, onTouchMove() {}, onTouchEnd() {},
  getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {}, clearStorageSync() {},
  getImageInfo: (o) => o.fail && o.fail(new Error('no image in smoke')),
  getOpenDataContext: () => null,
};

// 万能 canvas 上下文：任何属性/方法都返回自身，setter 吞掉
const chain = new Proxy(function () {}, {
  get: (t, p) => (typeof p === 'symbol' ? undefined : chain),
  set: () => true,
  apply: () => chain,
});

const touchEndHandlers = [];
SHIELD.onTouchEnd = (h) => touchEndHandlers.push(h);
globalThis.wx = SHIELD;
globalThis.GameGlobal = globalThis;

const entry = path.resolve(__dirname, '../wxgame/game.js');
try {
  require(entry);
} catch (e) {
  console.error('SMOKE_FAIL 入口抛错:', e && e.message);
  console.error((e && e.stack || '').split('\n').slice(0, 6).join('\n'));
  process.exit(1);
}

// 必须走 onTouchEnd 处理器（直接调 dispatchPointer 会绕过浮层热区路由）
const tap = (x, y) => touchEndHandlers.forEach((h) => h({ changedTouches: [{ clientX: x, clientY: y }] }));
const doc = () => globalThis.document;

const show = (id) => doc().getElementById(id).classList.contains('show');

setTimeout(() => {
  tap(195, 844 * 0.72 + 26);   // 标题页「进入塔门」
  setTimeout(() => {
    const towerOk = show('towerOverlay');
    tap(195, 844 * 0.20 + 48); // 选塔页第一张塔卡
    setTimeout(() => {
      const vowOk = show('vowOverlay');
      tap(195, 844 * 0.24 + 55); // 立誓页第一条誓约
      setTimeout(() => {
        const s = globalThis.window.Engine && globalThis.window.Engine.state && globalThis.window.Engine.state();
        console.log('选塔页:', towerOk ? 'OK' : 'FAIL',
          '| 立誓页:', vowOk ? 'OK' : 'FAIL',
          '| 开局:', s ? 'OK floor=' + s.floor : 'FAIL');
        process.exit(towerOk && vowOk && s ? 0 : 1);
      }, 600);
    }, 500);
  }, 600);
}, 900);
