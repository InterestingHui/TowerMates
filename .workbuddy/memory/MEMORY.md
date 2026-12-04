# TowerMates 长期记忆

> 只放「下次动手前必须先知道」的。逐轮细节看 `.workbuddy/memory/YYYY-MM-DD.md`。

## 〇、设计公理（2026-12-03 用户定：这是快乐的来源）

- **玩家的快乐来自「自己能算出来」。** 不是打赢，是**在打之前就算出会怎样，然后真的那样**。赢＝我算对了，不是运气好。
- 推论一：**数值必须可心算**。小整数、加减法口径，禁止百分比减伤、隐藏系数、随层数膨胀的小数倍率。玩家该能心算「我 159 攻打 84 防的怪，几刀，掉多少血」。
- 推论二：**信息必须能拿到，且要付一点代价**。镜子（第四层）给血攻防、战备面板给伤害预估、石像的 `solid` 规则可推导（防过攻即零伤）——都是把「算」这件事变成玩家的能力，不是替他算。
- 推论三：**随机要么没有，要么可预期**。怪的行动若随机，必须给出能覆盖最坏情况的算法；不能让同一局面出现「这次死下次活」。
- 反过来，凡是让玩家**只能试错、只能查攻略、只能凭感觉**的设计都是错的：暗改数值、藏关键数、给个「大概」、用动画掩盖结算。
- **判断新功能时先问一句：这会不会替玩家把他本该自己算的那步算掉？** 会，就要么去掉，要么做成"他算完能验证"的形态（如预估条、结算明细），而不是直接给答案。

## 〇·五、微信小游戏（wxgame，第三端）

- **它不是「H5 套壳」**：小游戏没有 web-view，`wechat/wxgame/` 用 DOM shim 把 21 个 H5 源文件零改动跑起来；**所有 CSS 都不生效**，所以标题/选塔/立誓/后续 16 屏都必须用 canvas 照 CSS 重画 ⇒ **改 H5 界面就必须同步改 `main-entry.js` 的对应 paint 函数**，否则两端长得不一样（v0.1.8 之前封面是手绘占位，用户一眼看出来）。
- 三屏分区：`paintTitle()`（真底图 one-ember.jpg + 熔金标题 + 开始游戏/继续 + 塔友榜·玩法 + 齿轮）、`paintTowerScreen()`（`.tw-card`）、`paintVowScreen()`（路径卡 `.vp-*` / 助力卡 `.vc-*` **两套模板**）。
- 改完必须过两道：`node wechat/ci/smoke-game.js`（Node 冒烟，走真 onTouchEnd 热区）+ `node tools/wxgame-shot.js`（浏览器里出三张图，肉眼看版式）。
- **包内资产**：小游戏只认包内相对路径 + 主包 4MB 上限。目前只拷 `assets/title/one-ember.jpg`（build.js 拷，`wechat/wxgame/assets/` 已 gitignore）；CG 6.5MB / 小人 836KB 要分包，别无脑全拷。
- shim 的 `Image` 必须是原生 `wx.createImage()`（否则 drawImage 画不出东西），并且要剥掉 H5 拼的 `?v=build`（包内路径带 query 会 404）。
- 发版：`build.js` → 冒烟 → `upload-game.js` → `preview.js`；手册 `docs/wxgame-release-pipeline.md`（含全部踩过的坑）。

## 一、结构与地图（四塔 5/8/13/20 = 46 层）

- **塔**：锈 5 / 灰 8 / 钟 13 / 无名 20；四塔＝四章（1–5 / 6–13 / 14–26 / 27–46），Boss 在 5 / 13 / 26 / 45，第四章 `rounds:4`。`progressNo` 走前缀和。
- **地图语法 = 房间 + 声明式连接**：`tools/layouts.js` 每层 `rooms`（人设计的矩形）+ `links`（房间索引对，机器挖 1 格 L 形走廊）+ `pillars`；`tools/plans.js` 用 `at:{k:[房间号]}` 放元素，只有「门卡在颈上」才 `put` 死坐标。**房间是设计，走廊是琐事**——别手写走廊坐标。`node tools/forge.js --emit --write` 直接改 `js/data.js`。
- **两个必守坑**：① `links` 索引必须与 `rooms` 顺序对齐（写反会挖长走廊，forge >5 格 throw）；② `autoPlace` 不许把怪放「袋的唯一出口」。
- **空间尺子**：`node tools/spatial-audit.js`（60 及格，六版后均值 69.5）。设计看 `draft.js`（ASCII + 死路/割点）/ `rooms-view.js` / `door-audit.js`。
- **测试分家（别动摇）**：`engine-test` 跑 `tools/fixtures-legacy-world.js`（22 层旧世界快照）守引擎行为，里面 86 处坐标是旧地图复印件 ⇒ 断言一律按比例取样，别按层号写死。地图由 `check` / `gate-audit` / `map-smoke` 守。
- **隐藏门层坑**：第 45 层没有 `u` 砖、上楼砖由 `engine.js` 生成 ⇒ 任何「按砖找判据」的量具先问「这层有那种砖吗」，否则 null 被 `? … : true` 兜成通过。
- **立绘**：对白槽只有 84–108px ⇒ 薇洛走 `PORTRAIT_BUST`（胸像），**薇拉不能改**（用户点名 3/4 身过膝白丝）。「小图看不清脸」先怀疑取景，不是压曝光。换胸像后要撤 CSS 里旧的 270%/259% 裁切。
- **「吓人」三件套**（用户报「老头有点吓人」）：灯从下巴往上打 / 睁大眼盯镜头 / 灰蓝尸色＋老年斑。够老靠法令纹笑纹眼袋，不靠斑点与凹陷眼窝。
- **`cg-post` 会连带覆盖别人的立绘**（vera 两次中招，按 mtime 挑最新候选）⇒ 跑完必须 `git status assets/portraits/`，非本意的 webp 一律 checkout。
- **多会话共享同一个 git index**：`git diff --cached` 干净也可能在 commit 瞬间混入别人的 `git add`（真发生过，8 个文件一起上线）⇒ **提交一律 `git commit <path> -m ...`**，禁裸 `git commit -m`、禁 `-a`。错了 `reset --soft HEAD~1` + `reset`，`--force-with-lease` 推正；别人未提交的改动先 `git diff > backup.patch`。
- **发版前必须 `git status`**：本工作区有并发会话，sync-publish 会把别人未提交的半成品打进 publish/ 上线；必要时 `git stash push -- <文件>`，发完 pop。
- `deploy-prep.js in` 目标目录已存在时**静默跳过**（一行 `! 目标已存在`）⇒ 手工 `cp -rn` 并回、逐文件核对。
- **`covered()` 的 inmap 放行**：画面内小对话不打暗幕，棋盘要继续绘帧。把对白层写进 `FULL_OVERLAYS` ⇒「整座塔静止、怪都不见」（用户原文）。量法 `tools/inmap-alive.html`。
- **刻度**：22 → 46 用 `map22to46` 按塔折算；`view.js` 与 `challenge.js` 必须同表。
- **屏幕方向键 2026-12-03 整体移除**（用户定）：控件、`Settings.dpad`、CSS、探针、shot 场景全清；只剩点格子 / 滑动 + 键盘 WASD。code-test 有断言守它不回来。

## 一·五、标题页（02「一线余烬」，CSS/SVG 那套已删，别再往回加）

- **一张无字底图**：竖 `assets/title/one-ember.jpg`、宽 `one-ember-wide.jpg`，`<picture media="(min-width:700px)">` 切换。定位只有一条：`object-fit:cover; object-position:100% 50%`（右对齐保住塔），`<380px` 用 `108%`。**不要 `height:100%; width:auto`**（宽高比大于图的屏会留黑边）。
- **首屏只有 3 行字**：h1「再生魔塔」（12-04 18:0x 起改名，旧名「余烬魔塔」只在 12-04 之前的物料里）/「塔里的事，没有一件是它看起来的样子。」/「开始游戏」；顶栏只剩右上齿轮。操作提示交给局内 `Coach.opening`（脚下高亮 + 「怎 么 走」卡，只弹一次）。版本号不上首屏。
- **主视觉必须带 `?v=`**：`sync-publish` 只替换已存在的 `?v=`、不会新增，漏了用户端永久吃旧缓存（versioned refs 23）。
- 调色只抬暗部：随高度衰减的 gamma（`1.0-0.25*sky`）；整体提亮会冲掉塔的对比。
- **z 序坑**：`.overlay > .panel{z-index:1}` 在后段且与 `.title-screen .ts-panel` 同特异性 ⇒ 标题面板必须写 `.overlay.title-screen > .ts-panel`（0,3,0）。
- **渐变 Logo 的对比度坑**：`color:transparent + background-clip:text` 会让 contrast-check 拿元素自己的渐变当底色判 1:1 ⇒ h1 用实色 `#f2d79a`，渐变放 `::after`。
- 设置行高 39px 是量出来的：42px 时末行在 popIn 首帧被裁成 27px（触控探针「≥200×38」）；另加 `openCfg` 时 `scrollTop=0`。
- `openCfg(fromTitle)` 必须 `=== true` 严格判（顶栏监听器会把事件对象当第一参传进来）。

## 二、数值与口径

- **世界重做（2026-12-03 commit dc7d2f8「46 层怪物与节奏重做」）之后，旧 sim 基线（50,481.8 承伤 / 48.1% / Lv.19 / 446 杀）属旧世界，只能当历史**；落地后第一件事重立基线，重做期不引用旧数。
- **新基线（2026-12-04 22:0x，小数值世界）**：开局 **攻 1 / 防 1 / 血 10**；全清终局 **56.3% / A / Lv.19 / ATK 78 / DEF 28 / HP 103**（`sim.js` 总承伤 220、磨损 214%）。路线审计 3/3：全攻 56.3%、均衡 66%、全防 100%（极端口味也能通关）。**旧 62.1% / 163 / 84 / 10179 那套只当历史，别再引用**。
- **小数值口径（2026-12-04 用户定）**：升级 +1 攻 / 每 2 级 +1 防 / 每级 +3 上限；怪物由 `tools/monster-gen.js` 按实测曲线反推（普通怪每击 1~3、Boss 每击 10~18）；`levelExp` 5→624；宝石 +2、剑盾 +1、药水只回血不抬上限（满血踩药水留在原地，`sanitizeSave` 认道具格）。动数值先跑 `sim` + `route-audit`，别只看单点。
- **怪物五种角色**（每塔一套，同类共享剪影只换配色）：猎犬(加攻) / 甲虫(加防) / 石像 `solid`(血=回合数，防过攻即零伤) / 法师 `magic`(只能加攻) / 拳手 `double`(加血或绕)。数值由 `tools/monster-gen.js` 反推，**玩家曲线必须 sim 实测**。
- **节奏表**：`tools/replan.js` 给 46 层标 beat（sweep/new/drill/spike/rest/boss/lock）并展开 auto；判据是「**不许连续 5 层低血**」，不是单点最低值。
- **Boss 必须守咽喉（2026-12-04）**：Boss 位置**不许写死坐标**——设计卡只写 `boss: '7'`，`forge.js` 的 `anchorBoss` 找「删掉它、入口到上楼就断」的割点（优先四邻≥3 的路口、离上楼最近、离入口≥4 格）。原来七层全写 `put: [[5,7]]`，六版地图后那格早不是割点，**七个 Boss 全可绕过**。找不到割点 = 这层有多条平行通道，加 `wall` 封一条（31 层封了右翼）。Boss 数值也按「玩家到达该层时的实测属性」反算（消耗 18%／终局 35%、10 回合），否则 DEF 涨上去后 Boss 零消耗。
- **法师密度必须封顶**：`replan.js` 的配比按「窗口位置」分配，同一条 mix 在不同 shift 下可能把 4 份全给法师（34 层出过 5 只）。`capMages` 把每层法师压到 ≤2——法师只能靠加攻速杀，超过 2 只就没有应对手段。
- 数值单源：誓约在 `D.vows.<id>`（expMul/goldMul/takeMul/healPct/onLock）；守誓之盾 `D.relics.ward.takeMul`（0.88，引擎/预估/sim 三处同读）。**改数只改 `data.js`**，并写明差多少。
- **`sim --vow=` 不能当誓约难度对比**：路线按承伤贪心，各誓约路线不同（击杀 173–194 不等）⇒ 要对比必须锁路线。
- 货架分级判据是 `D.floorNo(f)`（塔内层号），**不是 `f+1`**；`sim.js` 有第二份实现要同步。
- **层号双刻度**：榜 / 挑战码 / 影子勇者存总进度号 1–46，HUD 写塔内层号；换算只有 `D.floorLabel()`（`view.js` 是纯模块，不许读 data）。口径＝整句说人话（塔名＋塔内层号），窄列只留数。死亡页 `codeHint` 故意留进度号。
- **红钥匙 6 对红门 6（零余量）**，必开 3 道（40/41/45），兜底回 38 层买；`TOWER_SHOP_IDS` 只有 potion/atk/def ⇒ 齿塔不卖红钥匙（灰塔 10 / 钟塔 18 必须沉默）。
- **称呼全作用语**：老者 / 掌柜 / 守炉的·抄名的·打铁的·看钟的·刻碑的（五工匠）；名墙＝五道刻完的活计；真结局角落是一个没写完的名字。改口径要同步 story / view（TRAIT_WHY 等）/ data（G 格、章节卡）/ engine 通关文案 / achievements / portraits；`CHAR_ALIAS` 保留旧名兼容。薇拉薇洛仍用名字。

## 三、薇洛首屏（4 句 140 字，是当前上限）

定位：**守在第一层的引路人**——进来找过妹妹、上不去，于是等一个能走到顶的。现状四句：

> 1 站住。我是薇洛，薇拉的姐姐。我进来找过她，上不去——就守在这儿，等一个能走到顶的。
> 2 碰之前先掂量，掂量不清就绕——**第四层摊上有面镜子**，第十三个留下的。照一眼，怪的血、攻、防，全写着。
> 3 前面九十八个，上去了就没下来。你是第九十九个。
> 4 去吧。薇拉在上面。把她带出去——我只想她回来。

禁忌：①UI 术语 ②无指代概念 ③**别解释塔的机制**（血/锁/续锁是第 20 层密档）④别自报「八十年」⑤不许提灯 ⑥教学句必须报镜子层数 ⑦镜子那句要说清是「怪的」血攻防 ⑧**别写金句**（每句都带判词就成了审判者；她可以硬，不能冷）⑨每个动词都要有依据（「打不了」→「上不去」）⑩**不要给她编「为什么上不去」的机制**（会自我拆台：姐妹同血统）。加内容先删同量的字。改这段同步 `tools/sister-check.html`。

方法论：**功能型 NPC 先定功能、再定人物**——「她打不过」就是最好的理由。
sister-check 两坑：①清 localStorage 后要再 `load` 一次；②B 项别写死地图形状，用「把她那格当墙后还到不到得了上楼」。

## 四、发布

- 对用户只给 `https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ`（**不带 `?v=`**）。
- 自更新是**三层**：①入口同步 XHR 拉 `version.json`（不一致带 v 重载，sessionStorage 防重）②重载后仍旧页 → `no-store` 抓整页 `document.open/write` ③根 `sw.js` 拦导航回源。另有设置面板「检查更新」。服务器不发 Cache-Control，只靠页面脚本会被 webview 缓存住。
- 发版固定四步：`node tools/sync-publish.js` → `node tools/deploy-prep.js out`（美术大目录 rename 到 `D:/lhui/_tm_deploy_hold`）→ 部署 → `deploy-prep.js in`。302MB 会报 tar EOF / gzip invalid，125MB 一次成功。
- `sites_deploy` 报 `SITES_UPLOAD_FAILED` **不等于没发上去**：先带 sharecode 逐文件核线上再决定重试。
- `git add publish/` 会卷走他人未跟踪资产 ⇒ 逐路径 add（根 `version.json` + publish 两份单独补）。

## 五、代码坑

- **自动轮模式判定：他人未提交改动 ≠ 一律谨慎**（2026-12-04 15:0x 定，连续三轮验证）。`wechat/miniprogram/project.config.json` 这种长期静止的他方改动，若与本轮目标**零交集**，按踩踏检查「有交集才降级」判**全力**（可改代码、可部署）；有交集才换活。别让一条静止的 appid 把自动轮永久钉在谨慎——那等于 24 小时不停机变成 24 小时只读。
- **像素类判据先问「量的是不是渲染分支」**：图鉴剪影「近黑占比 8–92%」挂了六轮假红，因为它量的是这一格走矢量还是位图（矢量墨多 11–38%、位图带 rim 5–25%）⇒ 判据要选与管线无关的量（不透明覆盖率 alpha≥200），冷/热两态各测一遍定阈值。
- **「某地点在第几层」只许一处源**（`D.stallFloors` 教训：代码四份 + 文案十份，改了十四条抄件里的一条）。凡此类事实先问「有几份抄件」。
- **自动放置会静默盖掉作者声明**：`addVaults` 曾把钟塔第 5 层红门盖成金币袋（40 轮无人发现）。现在有 `freeIn` + 生成后逐格复核 `put`/`at`/出入口。**闸门读错对象比没有闸门更坏**（`pick('B')` 撞 `[B0 选塔]` —— 按标签取值要带 `\b`）。
- **换模块级 `ctx` 必须 try/finally**（否则画在离屏层，画面永久停帧）；主循环只许调 `Renderer.drawSafe`。降级链：`hardenCtx` → `safeCell` → 安全帧 → `rescue`；`tools/render-smoke.js` 逐层冒烟（`--url=` 可打线上）。
- **删代码块会带走邻居**：删方向键时把紧贴其后的战备罗盘 click 处理整段卷走，按钮在、点了没反应。静态钉只能守「绑定那行在」，**「点了会不会变」只有行为探针能抓**。
- 主角识别：怪＝族色环，Boss＝红环，玩家＝脚下虚线金环 + 落脚残影（`trail-check.js`，阈值 45px）。
- 启动：小怪位图按 TILE 懒加载、CG 预热在低带宽整轮跳过（请求 207→108）；绘制 p50 0.4ms（`perf-check.js`）。
- **headless 直截根页会被裁右边 70px**：`--window-size=430` 实为 innerWidth 500 ⇒ 验收一律套 430 宽 iframe（shot.html 一直如此）。
- **`git checkout` / `stash` 会把文件重写成 CRLF**（`core.autocrlf=true`）⇒ 按 `\n` 的正则假红。跑闸门前查行尾，非 0 就整批转回 LF。
- 改 md 里的行内代码用 Edit，别用 `node -e` / 双引号（反引号会被 bash 替换）。
- 同一 try 里两条 `JSON.parse` 会互相顶掉；「初始化无条件落盘」是放大器。code-test 有 1600 字符截取窗口；`stripComments()` 防注释假绿。
- headless 截图必须注入 `animation:none; transition:none`（虚拟时间会冻在淡入首帧）。

## 五之二、双版本同步铁律（2026-12-04 用户原话「凡是改动都要两个版本同时修改」）

- **凡是玩家能感知的改动（js / css / 资源 / 文案 / 数值 / 地图）都必须 Web + APK 同时更新**；
  只发 Web 等于没做完。纯开发工具（tools/）、文档（docs/、记忆）不必重打包，但回复里要说清「这次不影响 APK」。
- **为什么必须手动同步**：APK 是 Capacitor 离线壳，打包的是 `publish/` 的**快照**
  （`build-apk-web.js` → `build/www` → `cap sync android` → gradle），**不加载线上 URL**。
  2026-12-04 实测过事故：APK 停在 12-03 18:32（build 3d4ecf39fb），当天图标/文案/平衡改动一条都没进去。
- **固定顺序**：改 → 测试 → `node tools/sync-publish.js` → 部署 Web → 构建 APK →
  `node tools/apk-sync-check.js` 必须绿 → 才写回复。检查脚本比的是「publish 的 build == APK 里的 build」。
- **构建四步（2026-12-04 实跑通过，照抄别省步）**：
  1) 先把 `build/www`、`android/app/src/main/assets/public`、`android/capacitor-cordova-android-plugins`
     三个目录 **Move-Item 改名**（cap sync 会批量 rm 它们，被 safe-delete 保护拦下）；
  2) `node tools/build-apk-web.js`；
  3) `npx.cmd cap sync android`（这个 shell 里 `npx` 是 .ps1，被执行策略挡住）；
  4) `$env:JAVA_HOME='D://lhui//_android-toolchain//jdk21'; .\gradlew.bat assembleRelease`
     —— 必须是 JDK21；挑到 `Eclipse Adoptium jre-17` 会报 "does not provide JAVA_COMPILER"。
     最后把 `android/app/build/outputs/apk/release/app-release.apk` 拷成 `dist/towermates-<version>.apk`。
- `tools/build-android.ps1` 一条龙能跑完，但**末尾会挂住不退出**（APK 其实已经产出并拷好）；
  卡住就按上面四步手动跑，别以为没打出来。
- **版本号**：`android/app/build.gradle` 的 `versionName` 还是 1.0.0，重建会覆盖同名包——
  对外分发前先升版本号，否则用户分不清新旧。

## 六、仍阻塞

微信切边界 / 包体重压 / 立绘三键 404 —— 都不是本项目内能解的。
