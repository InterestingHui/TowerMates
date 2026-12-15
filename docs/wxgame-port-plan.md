# wxgame 完整转换清单（把「再生魔塔」做成和 APK 同等的微信小游戏）

> **目标**：小游戏版 = APK 版的完整体验（同一份 `js/` 源码），不再是「能开局但缺一半界面」的骨架。
> **口径**（2026-12-04 用户定）：只维护 **APK + 微信小游戏** 两个交付物；`index.html` / `css/` / `js/` 仍是唯一真源
> （APK 就是打包它，小游戏就是 bundle 它），但**网页版不再作为单独的交付渠道**。
> **规则**：以后任何玩家能感知的改动（js / css / 资源 / 文案 / 数值 / 地图）都要 **两端同时落地**；
> 界面类改动在小游戏侧必须同步补 canvas 版（见下文「对照表」）。

---

## 0. 为什么界面要「再画一遍」

小游戏没有 web-view，容器里只有 canvas + wx API：DOM 可以用 `dom-shim` 伪造，**CSS 一行都不生效**。
所以每个「靠 CSS 摆放」的界面在小游戏里都必须由 `wechat/wxgame/src/main-entry.js` 用 canvas 重画。

---

## 1. 现状矩阵（2026-12-08 11:xx，v0.2.0）

| 模块 | 状态 | 说明 |
|---|---|---|
| 引擎/数值/地图/存档 | ✅ 原生可用 | 21 个 H5 文件零改动跑在 shim 上 |
| 标题屏 | ✅ canvas 复原 | 真底图 + 熔金标题 + 开始/继续 + 塔友榜·玩法 + 齿轮 |
| 选塔页 | ✅ canvas 复原 | 四塔卡（塔色/状态/锁态）+ 说明 + 提示 |
| 立誓页 | ✅ canvas 复原 | 路径 3 条 + 助力 5 条（✦ 价目/锁态） |
| 开局后棋盘 | ✅ 离屏 + 合成 | `Renderer` 画到离屏 `boardCanvas`，主画布每帧贴图（v0.1.9） |
| 顶栏 HUD | ✅ canvas 版 | 楼层名 / 攻防金等级 / 黄红钥匙 |
| 底部日志 | ⚠️ 只画最后一行 | 需要等日志真被写入才有内容 |
| 触摸走路 | ✅ 通了 | 把真实 clientX/Y 直接喂给棋盘元素 + 给它真实 `getBoundingClientRect`（点格子走路＝H5 的同一套 click 逻辑）。量具验证 steps 0→1 |
| 图片资产 | ⚠️ 卡在上传器 | 工程目录里已拷全（2.6MB + CG 分包 6.2MB），但 **miniprogram-ci 的「未引用文件分析」把它们裁掉了**：`__APP__` 只有 1.47MB。试过 `setting.ignoreUploadUnusedFiles:false`、`packOptions.include`、把路径写成字面量清单，`compileType:game` 下都不生效 |
| 对白/战斗/商店等 24 屏 | ✅ 通用渲染 | `screens.js`（构建时从 index.html 抽标题/正文/按钮）+ 一套竖排版式；对白已验证（含点任意处推进、上一句/跳过） |
| 音频 | ✅ 音效通了 | 预渲染 6 个音色（`tools/wxgame-audio.js`）+ `InnerAudioContext` 用 playbackRate 补频差；BGM 的长音暂不出声（避免变成噪声） |
| 好友榜（开放数据域） | ⚠️ 主域接线完成 | `postMessage` 推分数 + 把 sharedCanvas 贴到榜屏；**要两个微信号真机互看**，本地量具验证不了 |
| 存档迁移 | ✅ | `tm_` 前缀键映射到 wx storage |

---

## 2. 分阶段（每阶段都能独立验收）

### S1 可玩骨架 ✅（v0.1.9 完成）
- 离屏棋盘 + 主画布合成 + 顶栏 HUD + 底部日志
- 验收：`node tools/wxgame-shot.js --stage=game` 出图，棋盘居中、HUD 四行数都在

### S2 触摸走路 ✅（v0.2.0 完成）
- `touch.js` 的手势（点格子 / 快滑 / 按住选路）要喂进 canvas：在 `main-entry` 的 `wx.onTouchStart/Move/End`
  里把坐标换算成「棋盘局部坐标」，再合成 `mousedown/mousemove/mouseup` 派发给 `boardElem`
- 手机上手指会挡住格子：H5 的滑动方向判定阈值要复核（`TILE` 变大了，阈值可能是按 px 写死的）
- 验收：冒烟里加「开局 → 点相邻格 → 坐标变化」断言；真机走一层

### S3 资产分包 ⚠️（工程侧完成，卡在上传器裁剪）
- 主包上限 4MB（现在 1.13MB），CG 6.5MB 必须分包；`game.json` 加 `subpackages`，`wx.loadSubpackage` 按塔懒加载
- 小人位图 836KB / 立绘 992KB 可直接进主包（主包到 3MB 仍有余量）
- build.js 加「按清单拷资产 + 生成 manifest」，路径剥掉 H5 的 `?v=`（已由 shim 处理）
- 验收：真机看到怪是位图不是剪影；`render.js` 的 `assets/cg` 加载不再 404

### S4 浮层 24 屏（通用版式已覆盖，精细版式待逐屏打磨）
1. 进层卡（`showFloorCard`）—— 每层都看
2. 对白（`#dialogOverlay`，含立绘）
3. 战斗/战备（`resolveBattle` 后的结算条）
4. 商店（`#shopOverlay`）
5. 事件/路遇（`#eventOverlay`）
6. 结算/死亡（`#endOverlay` / `#deathOverlay`）
7. 图鉴（`#codexOverlay`）、设置（`#cfgOverlay`）、排行榜（`#boardOverlay`）
8. 塔门/心/结局/成就/齿轮 等剩余屏
- 每屏套路一致：读 shim DOM 的 `textContent` / `innerHTML` 抠数据 → canvas 照 CSS 画 → 记热区 → 检查后重绘
- 验收：`--stage=<屏名>` 各出一张图，肉眼看版式；真机各点一次

### S5 音频 ✅（音效；BGM 待定）
- 音效是运行时合成的 beep（WebAudio）：小游戏没有 WebAudio。两条路——
  ① 预渲染成 `assets/audio/*.mp3`（推荐，体积可控）② 用 `wx.createInnerAudioContext` 播
- 验收：真机开局有音、静音开关有效

### S6 好友榜 / 开放数据域 ⚠️（主域接线完成，待真机互看）
- `openDataContext` 子域用 `wx.getOpenDataContext().postMessage` 拉好友分，主域画排行榜
- 验收：两个微信号互看得到

### S7 提审（用户主动要求时才做）
- 小游戏类目材料、隐私协议、iPhone 安全区适配

---

## 3. 每次发版的固定动作

```bash
node tools/wxgame-build.js               # 构建（含资产拷贝；12-15 起从 wechat/wxgame/src/ 移出包）
node wechat/ci/smoke-game.js             # Node 冒烟：标题→选塔→立誓→开局
node tools/wxgame-shot.js                # 四屏出图，肉眼看版式（改了界面必跑）
node wechat/ci/upload-game.js            # 上传（版本号记得递增）
node wechat/ci/preview.js                # 生成预览码给用户扫
```

---

## 4. 坑清单（都在代码注释里，别删）

| 坑 | 症状 | 根因 |
|---|---|---|
| `Renderer.layout()` 会改画布尺寸 | 棋盘缩在左上角，标题被擦掉 | 它 `canvas.width = TILE*COLS*dpr`；小游戏只有一块全屏画布 ⇒ 必须离屏（§1.6） |
| `Elem.width` 只是存数字 | 离屏画布永远 300×150，棋盘被裁 | `#game` 的 width/height 要转发到离屏画布 |
| 无限 rAF / 定时器 | 量具挂死，`--virtual-time-budget` 时更明显 | 改用 CDP + 真实 sleep |
| `window.document` 只读 | 量具里整包加载期抛错 | 用函数形参遮 `document`/`window` |
| `window.location` 有 setter | 整页变 `ERR_FILE_NOT_FOUND` | Proxy 吞掉赋值 |
| `<meta viewport>` 缺失 | 截图内容只占中间一小块（页面按 980 布局后缩放 0.4） | 量具页必须写 `width=device-width` |
| `?v=build` 缓存在包内路径上 | 图片 404 | shim 的 `makeImage` 统一剥 query |
| 只抠 `vp-*` 模板 | 立誓页助力卡全空 | 路径卡 / 助力卡是两套模板（`vp-*` / `vc-*`） |

## 5. 资产进包（2026-12-08 定论：上传器不收 .webp）

| 事实 | 证据 |
|---|---|
| `.webp` 会被 miniprogram-ci 裁掉，`.jpg/.png` 会保留 | 往 portraits 放一个 94KB 的 `.jpg` 探针，包体立刻 +94KB；162 个小人 + 34 张 CG 的 `.webp` 一个都没进包（主包只有 1.47MB） |
| `ignoreUploadUnusedFiles` / `packOptions.include` / 字面量清单都无效 | 三种都试过，`compileType: game` 下不变 |

所以流程变成：`node tools/wxgame-img-convert.js`（headless Chrome 解码 webp → png/jpg，
立绘进 `pkg/ui`、CG 进 `pkg/cg1|cg2`、小人在主包）→ `build.js` → 上传。
改名表 `assets-ext.js` 由转换器生成，shim 的 `stripVersion()` 按表把
`assets/portraits/x.webp` 换成 `pkg/ui/x.png`。

体积（v0.2.2）：主包 2.40MB（代码 1.13 + 标题 0.48 + 音效 0.07 + 小人 0.72），
分包 cg1 1.89 / cg2 1.84 / ui 1.84，总计 7.97MB（主包 4MB 上限、单分包 4MB、总 20MB 均满足）。

## 6. 架构更正（2026-12-08 用户质疑「为什么要重画」）

**结论：不该逐屏手写 canvas。** 小游戏里没有 DOM/CSS，所以「直接跑 APK 的界面」做不到；
但正确做法不是重画，而是 **让 H5 自己渲染一遍 → 截成底图 → canvas 只叠动态文字/数值**。
手写版和美术必然走偏，这就是「一坨大便」的根源。

管线：

| 工具 | 作用 | 产物 |
|---|---|---|
| `tools/wxgame-bake.js` | 打开 H5，用 `__tm.openXxx()` 真的把面板打开（必要时先跑一局），截图 + 抓控件矩形 | `pkg/ui2/screen-<id>.png`、`screen-bake.js` |
| `tools/wxgame-scenes.js` | 把矢量场景的 SVG 塞进 `<img data:svg>` 再画到 canvas 导出 | `pkg/ui/scene-*.jpg`、`scene-map.js` |

运行时（main-entry）：

- `drawBaked()`：按 CSS 尺寸贴底图（**别再乘 dpr**，主画布已经 setTransform(DPR)，乘了就放大两倍被裁）
- `drawLiveText()`：只补「每次打开都变」的字段（设置页的开关值、收藏数）
- `routeBaked()`：热区直接用 bake 时抓到的真实矩形 → 点哪儿就是哪儿
- 商店是混合：面板/边框/关闭按钮贴底图，货架自己画（每次货不同），买按钮按 `data-id` 找回真实元素派发

分包体积（v0.2.9）：主包 2.42MB / cg1 1.89 / cg2 1.84 / ui 2.05 / ui2 2.00 = 10.2MB。
**ui 一度到 3.87MB 逼近 4MB 上限**，所以烘焙图单独拆了 `pkg/ui2`。

## 7. 对照方法（2026-12-08 补：不再靠猜）

以前是「看着量具图猜 APK 长什么样」，这就是改了半天还是不像的原因。现在两端都拍：

```bash
node tools/wxgame-h5shot.js --scene=board,dialog,cfg,shop   # H5（＝APK 跑的那份代码）
node tools/wxgame-shot.js --stage=game --taps=8              # 小游戏
```

产物都在 `.workbuddy/`，同尺寸（390×844@2x）并排看。**顶栏就是这样发现差一整块的**：
小游戏原本只有一行文字，H5 是「头像 + 血条 + 攻/防/金/星四格 + 黄红钥匙」的卡片。

已按此修正：顶栏整张烘成底图（`pkg/ui2/screen-hudStrip.png`，高 159），运行时只叠数值；
棋盘加 8px 边距 + 圆角暗板，位置从顶栏下沿开始。
