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
  // 小游戏原生 createImage：Node 里没法真解码，给一个「赋 src 即 onload、报个尺寸」的假图
  createImage: () => {
    const im = { width: 0, height: 0, onload: null, onerror: null };
    let v = '';
    Object.defineProperty(im, 'src', {
      get: () => v,
      set: (nv) => {
        v = nv;
        setTimeout(() => {
          if (typeof v === 'string' && v.indexOf('assets/title/') === 0) { im.width = 1536; im.height = 2205; if (im.onload) im.onload(); }
          else if (im.onerror) im.onerror(new Error('404 ' + v));
        }, 0);
      },
    });
    return im;
  },
  getOpenDataContext: () => null,
};

// 万能 canvas 上下文：任何属性/方法都返回自身，setter 吞掉。
// 例外：measureText 必须回数字宽度，否则 canvas 里的排版计算（字距/居中）会拿代理对象去算。
const chain = new Proxy(function () {}, {
  get: (t, p) => {
    if (typeof p === 'symbol') return undefined;
    if (p === 'measureText') return () => ({ width: 8 });
    return chain;
  },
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
// 按「当前这屏的真实热区」点，不写死坐标（布局一改就对不上）
const box = (kind, i) => {
  const all = globalThis.__TM_HITBOXES__ ? globalThis.__TM_HITBOXES__() : {};
  const list = all[kind] || [];
  return list[i || 0] || null;
};
const tapBox = (kind, i) => {
  const b = box(kind, i);
  if (!b) return null;
  tap(b.x + b.w / 2, b.y + b.h / 2);
  return b;
};

setTimeout(() => {
  if (!tapBox('title')) { console.error('SMOKE_FAIL 标题屏没有热区（paintTitle 没跑？）'); process.exit(1); }
  setTimeout(() => {
    const towerOk = show('towerOverlay');
    tapBox('tower', 0); // 选塔页第一张塔卡
    setTimeout(() => {
      const vowOk = show('vowOverlay');
      tapBox('vow', 0);   // 立誓页第一条誓约
      setTimeout(() => {
        const s = globalThis.window.Engine && globalThis.window.Engine.state && globalThis.window.Engine.state();
        console.log('选塔页:', towerOk ? 'OK' : 'FAIL',
          '| 立誓页:', vowOk ? 'OK' : 'FAIL',
          '| 开局:', s ? 'OK floor=' + s.floor : 'FAIL');
        process.exit(towerOk && vowOk && s ? 0 : 1);
      }, 600);
    }, 500);
  }, 600);
}, 1000);
