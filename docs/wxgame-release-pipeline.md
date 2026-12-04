# TowerMates 微信小游戏发布管线手册

> **用途**：给任何新会话/新代理照着执行——把 `D:/lhui/TowerMates` 最新代码发布成「再生魔塔」微信小游戏的体验版，并持续迭代。
> **账号**：再生魔塔（AppID `wx5a8d5df3a36cdbdb`）· 个人主体 · **小游戏**类目（不是小程序！）
> **最后验证**：2026-12-04，v0.1.6 已上传并可扫（管线全通，真机验证到标题屏+选塔页）

---

## 0. 必读背景（先搞清楚再动手，别踩重复的坑）

### 0.1 这是「小游戏」账号，不是「小程序」

- 后台菜单是小游戏专属（游戏能力地图/虚拟支付/IAA 新游专区）
- 工程结构是 `game.json` + `game.js`（**不是** `app.json` + 页面）
- **小游戏没有 web-view 组件**——不能把 H5 网站套壳上线，官方明确不支持（2025 年社区确认，个人主体的小程序 web-view 也不开放）
- 个人主体能拿到「游戏」类目的唯一路径就是这个类目

### 0.2 架构方案：DOM shim + 源码打包（不是重写游戏）

```
D:/lhui/TowerMates/               ← 游戏真源码（H5 版，21 个 JS，≈23000 行）
├── js/                            ← data/engine/render/main/story... 全部游戏逻辑
├── index.html                     ← DOM 结构（329 个元素）
└── wechat/
    ├── wxgame/                    ← 小游戏工程（上传的就是这个目录）
    │   ├── game.js                ← 入口：require('./src/main-entry.js')
    │   ├── game.json              ← 小游戏配置（竖屏、开放数据域）
    │   ├── project.config.json    ← compileType: "game"（小游戏）
    │   ├── bundle.js              ← esbuild 产物（21 个源文件打成一个，1MB）
    │   ├── ids.js                 ← 从 index.html 扫出的 258 个元素 id
    │   └── src/
    │       ├── dom-shim.js        ← ★ 核心：伪装浏览器的虚拟 DOM（464 行）
    │       ├── main-entry.js      ← 安装 shim + 触控路由 + 标题/选塔/立誓 canvas 渲染
    │       └── build.js           ← 构建脚本
    └── ci/                        ← 上传工具（node_modules 已装好 miniprogram-ci + esbuild）
        ├── private.wx5a8d5df3a36cdbdb.key  ← 上传密钥（泄露=任何人可传你的号）
        ├── upload-game.js         ← 上传脚本
        └── preview.js             ← 生成预览二维码
```

**原理**：`dom-shim.js` 在小游戏环境里伪造 `document/window/localStorage/AudioContext/Image`
等浏览器 API，让 21 个 H5 源文件「以为」自己跑在浏览器里，零改动执行。
游戏棋盘本来就由 `render.js` 的 canvas 绘制，所以**进塔后的游戏画面是真游戏**。
标题屏/选塔页/立誓页原版是 DOM+CSS，shim 没有样式引擎，由 `main-entry.js` 的
`paintTitle()/paintOverlays()` 直接在 canvas 上手绘替代（这就是「封面是素版」的原因）。

### 0.3 当前已知边界（v0.1.6 状态）

| 部分 | 状态 |
|---|---|
| 标题屏（canvas 手绘版） | ✅ 可显示可点击 |
| 点「进入塔门」→ 选塔页（canvas 卡片） | ✅ Node 端到端验证通过 |
| 点塔卡 → 立誓页 → 点誓约 → 引擎开局 | ✅ Node 端到端验证通过（Engine.state() STARTED） |
| 进塔后棋盘渲染（render.js 接管） | ⏳ 待真机确认 |
| 触摸走路（touch.js 手势） | ⏳ 待适配验证（touch.js 监听的是 canvas 的 DOM 事件，shim 需路由） |
| 音效/音乐 | ❌ AudioContext 是空壳静音，待换 wx.createInnerAudioContext |
| 好友榜（开放数据域） | ⏳ 子域代码在 wechat/wxgame/openDataContext/，未联调 |
| DOM 面板类 UI（商店/图鉴/设置/结算等 16 屏） | ❌ 未画 canvas 版，需要逐屏补（参考 port-plan §七） |

---

## 1. 三条命令（日常发版就靠它们）

```bash
# ① 构建：读 TowerMates 最新源码 → 打 bundle.js + ids.js
node D:/lhui/TowerMates/wechat/wxgame/src/build.js

# ② 上传：体验版进后台（version 号在 upload-game.js 里改）
node D:/lhui/TowerMates/wechat/ci/upload-game.js

# ③ 预览码：生成实时预览二维码（体验版二维码的补充，见 §4 区别）
node D:/lhui/TowerMates/wechat/ci/preview.js
# 产物：D:/lhui/TowerMates/wechat/ci/preview-qr.png → 弹给用户扫
```

**典型发版循环**：改代码 → `build.js` → （本地冒烟，见 §3）→ `upload-game.js` → `preview.js` → 把 png 弹给用户扫。

**版本号**：`upload-game.js` 里的 `version: '0.1.0'` 字段，每次发版递增（0.1.x）。
体验版列表在后台「版本管理与发布→开发版本」，保留最新若干条。

---

## 2. 前置条件（一次性，已全部完成，坏了才需要重做）

| 事项 | 状态 | 坏了怎么办 |
|---|---|---|
| 上传密钥 | ✅ `wechat/ci/private.*.key` | 小程序后台「开发管理→开发设置→小程序代码上传密钥」重生成（需管理员扫码），新 key 放同目录 |
| IP 白名单 | ✅ `39.144.46.172`（家宽动态 IP） | 上传报 `invalid ip` 就是 IP 变了：后台「开发设置→IP 白名单→编辑」，加当前出口 IP（报错信息里会写你的 IP），需管理员扫码验证 |
| miniprogram-ci | ✅ `wechat/ci/node_modules` | `cd wechat/ci && npm install miniprogram-ci` |
| esbuild | ✅ 同上（ci 目录的 node_modules） | build.js 用 `require('../../ci/node_modules/esbuild')` 引用，别在项目根另装 |

**注意**：
- 密钥+IP 是唯一的两道门，都过了上传就全自动，**不需要**微信开发者工具 GUI（它在半盏主机上启动即退，已放弃，纯 CLI 管线绕开）
- 上传走的代理：`miniprogram-ci` 会读系统代理（127.0.0.1:xxxx），报 TLS 断连就重试一次

---

## 3. 本地冒烟测试（上传前必做，30 秒）

不依赖真机，在 Node 里模拟小游戏环境跑通整条链路：

```bash
cd D:/lhui/TowerMates/wechat/wxgame
node -e "
globalThis.wx = {
  createCanvas: () => ({ width: 100, height: 100, getContext: (t) => (t === '2d' ? mkCtx() : null), style: {} }),
  getSystemInfoSync: () => ({ screenWidth: 390, screenHeight: 844, pixelRatio: 2 }),
  onTouchStart() {}, onTouchMove() {}, onTouchEnd() {},
  getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {}, clearStorageSync() {},
  getImageInfo: (o) => o.fail && o.fail(new Error('x')), getOpenDataContext: () => null,
};
globalThis.__touchEndHandlers = [];
const chain = new Proxy(function(){}, { get: (t,p)=> typeof p==='symbol'?undefined:chain, set: ()=>true, apply: ()=>chain });
function mkCtx() { return chain; }
globalThis.GameGlobal = globalThis;
require('./src/main-entry.js');
const shim = globalThis.__TM_SHIM__;
// 模拟真机触控路径（必须走 onTouchEnd handler，直接调 dispatchPointer 会绕过路由！）
const tap = (x, y) => globalThis.__touchEndHandlers.forEach(h => h({ changedTouches: [{ clientX: x, clientY: y }] }));
tap(195, 844*0.72+26);   // 点「进入塔门」
setTimeout(() => {
  const towerOk = shim.document.getElementById('towerOverlay').classList.contains('show');
  tap(195, 844*0.20+48); // 点锈塔卡
  setTimeout(() => {
    const vowOk = shim.document.getElementById('vowOverlay').classList.contains('show');
    tap(195, 844*0.24+55); // 点第一条誓约
    setTimeout(() => {
      const s = globalThis.window.Engine.state();
      console.log('选塔页:', towerOk ? 'OK' : 'FAIL',
                  '| 立誓页:', vowOk ? 'OK' : 'FAIL',
                  '| 开局:', s ? 'OK floor=' + s.floor : 'FAIL');
      process.exit(s ? 0 : 1);
    }, 500);
  }, 500);
}, 500);
"
```

**预期输出**：`选塔页: OK | 立誓页: OK | 开局: OK floor=0` → 才允许上传。

---

## 4. 预览码 vs 体验版二维码（给用户扫码用哪个）

| | 预览码（preview.js 产物） | 体验版二维码（后台生成） |
|---|---|---|
| 内容 | **当前上传的这一版** | 后台里选定的某个开发版本 |
| 生成方式 | 本地命令，即时 | 后台「版本管理→开发版本→选中→体验版二维码」 |
| 有效期 | 较短（几小时~1天） | 长期（但版本内容固定） |
| 用途 | 日常迭代「扫完即测最新」 | 固定给外部测试者的稳定入口 |

**日常迭代用预览码**：每次 `upload-game.js` + `preview.js`，新码直接弹卡片（present_files）给用户。
**注意**：`upload-game.js`（ci.upload）与 `preview.js`（ci.preview）是两个独立请求，都要跑；
只跑 preview 时用户扫到的就是 preview 上传的同一份代码。

---

## 5. 代码改动注意事项（改哪里会影响什么）

### 5.1 改游戏本体（js/ 目录）

直接改 → 跑 `build.js` 重新打包 → 冒烟 → 上传。**源码是唯一权威**，shim 不改游戏逻辑。

但要注意 shim 缺的能力，改代码时避开：
- ❌ 不要用 `CSS.escape`、`getBoundingClientRect` 精细布局（shim 只有 LAYOUT 表近似值）
- ❌ 不要依赖 CSS 动画/transition 的视觉效果（shim 无样式引擎，只记账不渲染）
- ❌ `el.xxx.style.xxx = ...` 记账但不生效——视觉必须走 canvas（render.js 本来就是）
- ✅ `classList.add/remove/toggle`、`addEventListener`、`innerHTML`、`dataset` 都是通的
- ✅ 动态 `innerHTML` 注入的子元素：`querySelector('#id .class')` / `querySelectorAll('.class')` 走惰性建树，**同一快照的元素实例稳定**（addEventListener 和 click 落在同一对象）

### 5.2 改 shim/入口（wechat/wxgame/src/）

- `dom-shim.js`：虚拟 DOM 与 Web API。缺什么 API 真机会在 canvas 上显示红字报错（`启动失败：xxx is not defined` 格式），照着补 polyfill 或 stub
- `main-entry.js`：
  - `paintTitle()` / `paintOverlays()`：标题屏/选塔/立誓的 canvas 手绘 + 热区。**改 UI 布局要同步改 hitTest/routeOverlayTap 的坐标**
  - 触控路由：`wx.onTouchEnd` → `routeOverlayTap`（浮层卡片优先）→ `shim.dispatchPointer`（通用 DOM 点击）
  - 主 canvas 首帧 `paintTitle()` 必须保留——**微信启动页要等主 canvas 第一笔绘制才切走**，删了会永远卡在加载页

### 5.3 已修过的坑（复现过一次的都会再犯）

| 坑 | 症状 | 修法 |
|---|---|---|
| UMD 文件走 `module.exports` 分支不挂 window | `View is not defined` | build.js 的 umdPlugin 在文件尾补挂 window |
| main.js 裸用 `Engine`/`Renderer` 等 245 处 | IIFE 里 ReferenceError | build.js 的 main.js onLoad 注入顶部解构 |
| rAF 自引用 | RangeError 无限递归 | shim 的 rAF 走 `__realRAF__` 真身 |
| `URLSearchParams` 等缺件 | 真机 canvas 红字 | main-entry §1.5 polyfill 区补 |
| `style.setProperty` 缺失 | `is not a function` | Elem 构造器里已挂记账版 |
| `parentElement` 缺失 | 同上 | Elem getter 已挂 |
| innerHTML 动态卡片点不到 | 点了没反应 | queryAllIn 惰性建树 + 实例缓存（_dynChildren）+ 热区存 Elem 引用 |
| 卡在微信启动页 | logo 转圈不进 | 主 canvas 没有首笔绘制；`paintTitle()` 必须在 bundle 加载后立即执行 |

---

## 6. 上传与账号管理细节

- **上传机器人**：ci 机器人1（后台「成员管理→机器人」里能看到），每次 upload 占一条「开发版本」记录
- **提审**：后台基本资料还差小游戏类目等材料，**用户明确要求不催提审**——候选清单只给游戏本身的活
- **体验版成员**：体验版二维码只有体验成员能扫（管理员自己扫码后自己是成员）；预览码无此限制但有效期短
- **管理员扫码环节**：改 IP 白名单/重新生成密钥时要管理员微信扫码（6 分钟有效）。给用户弹二维码用 present_files 弹卡片（对话内嵌图用户看不到），动作要快

---

## 7. 路线图（给新会话的活清单，按优先级）

1. **真机验证 v6**：标题→选塔→立誓→进塔，确认 render.js 棋盘渲染正常（用户扫 preview-qr 截图反馈）
2. **触摸走路适配**：touch.js 的手势（快滑走一格/按住选路）监听的是 canvas DOM 事件；shim 的 `dispatchPointer` 已合成 mouse 事件，需要把 touch 手势的 touchstart/move/end 也路由进 canvas 元素
3. **游戏内 HUD**：楼层名/钥匙/攻击防御/金币条——canvas 顶部条手绘（读 Engine.state() + el 表的 textContent）
4. **对白/战斗/商店等浮层的 canvas 化**：逐屏补（每屏 0.7–1.2 人日，参考 docs/wechat-port-plan.md §七 的清单），渲染数据源都从 shim DOM 的 textContent/innerHTML 抠
5. **音频**：`NullAudioContext` → `wx.createInnerAudioContext`（音效是合成的 beep，考虑预渲染成音频包）
6. **存档迁移**：H5 的 localStorage 存档键已有 `tm_` 前缀映射到 wx storage，老玩家可无缝继承
7. **提审准备**（用户主动要求时才做）：补小游戏类目材料、隐私协议、适配 iPhone 安全区

**口令协议**：这个项目遵守 `游戏调研/05_游戏开发/万能推进指令-游戏项目版.md`，PROGRESS.md 顶部有口令表。「推进」= 按上面清单顺序干活。
