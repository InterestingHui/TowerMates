# TowerMates 长期记忆

> 只放「动手前必须先知道」的；逐轮细节看 `.workbuddy/memory/YYYY-MM-DD.md`。12-04 22:0x 瘦身（注入曾被截断），只压措辞不删规则。

## 〇 设计公理（12-03 用户定：这是快乐的来源）
- 快乐＝**自己能算出来**：打之前算出会怎样、然后真的那样。赢＝我算对了，不是运气好。
- 数值可心算：小整数、加减法口径；禁百分比减伤、隐藏系数、随层膨胀的小数倍率。
- 信息要能拿到且付一点代价：镜子（主塔的秤上，10 金）给血攻防、战备面板给预估、`solid` 可推导（防过攻即零伤）。随机要么没有要么可预期（不许「这次死下次活」）。
- 反面：只能试错／查攻略／凭感觉＝错（暗改数值、藏关键数、动画掩盖结算）。
- 新功能先问：会不会替玩家把他该自己算的那步算掉？会 → 去掉，或做成「他算完能验证」（预估条、结算明细）。

## 〇·五 wxgame（微信小游戏，第三端）
- **不是 H5 套壳**：无 web-view，`wechat/wxgame/` 用 DOM shim 零改动跑 21 个 H5 源文件；**CSS 全不生效** ⇒ 标题/选塔/立誓等 16 屏 canvas 照 CSS 重画 ⇒ **改 H5 界面必须同步改 `main-entry.js` 的 paint 函数**。
- 三屏：`paintTitle()`（底图 one-ember.jpg + 熔金标题 + 开始/继续 + 塔友榜·玩法 + 齿轮）、`paintTowerScreen()`（`.tw-card`）、`paintVowScreen()`（`.vp-*` 路径卡 / `.vc-*` 助力卡**两套模板**）。
- 验收两道：`node wechat/ci/smoke-game.js`（真 onTouchEnd 热区）+ `node tools/wxgame-shot.js`（出三张图肉眼看版式）。
- 包内只认相对路径、主包 4MB；现在只拷 `assets/title/one-ember.jpg`（build.js 拷，目录已 gitignore）。CG 6.5MB / 小人 836KB 需分包。
- `Image` 必须原生 `wx.createImage()`；必须剥掉 `?v=build`（包内带 query 404）。
- 发版 build.js → 冒烟 → `upload-game.js` → `preview.js`；手册 `docs/wxgame-release-pipeline.md`。开工先比 mtime 判 bundle 滞后（曾停在 18:38 而源码已 20:21）。
- **只许一个绘制循环**（12-08 教训）：曾同时有 400ms interval 与 16ms tick 抢画布，底图异步 load 晚一步就把选塔页盖成封面 ⇒ 现在全由 tick 决定画棋盘/浮层/封面。
- **触摸走路**＝棋盘元素必须有真实 `getBoundingClientRect`，触摸直接把 clientX/Y 派发给 `#game`（别走 shim 的 hitTest）。
- **shim 父节点不聚合子文本**：读动态内容要递归子树（`deepText`），否则对白永远是空串。
- **24 屏通用浮层**：`tools/wxgame-screens.js` 从 index.html 抽结构 → `screens.js`，一套竖排版式覆盖全部浮层；精细版式再逐屏补。
- **miniprogram-ci 会裁掉运行时拼路径的资产**（'assets/minions/'+id 这种）；`ignoreUploadUnusedFiles` / `packOptions.include` 在 compileType=game 下都无效 ⇒ S3 仍卡在这。

## 一 结构与地图（四塔 5/8/13/20 = 46 层）
- 塔：锈 5 / 灰 8 / 钟 13 / 无名 20；四章 1–5 / 6–13 / 14–26 / 27–46；Boss 5/13/26/45；第四章 `rounds:4`；`progressNo` 走前缀和。
- **地图＝房间 + 声明式连接**：`layouts.js` 每层 `rooms`（人设计）+ `links`（房间索引对，机器挖 1 格 L 形走廊）+ `pillars`；`plans.js` 用 `at:{k:[房间号]}`，只有门卡颈上才 `put`。**房间是设计，走廊是琐事**。`node tools/forge.js --emit --write` 直接改 `js/data.js`。
- 必守坑：①`links` 索引与 `rooms` 顺序对齐（写反挖长走廊，forge >5 格 throw）②`autoPlace` 不许把怪放「袋的唯一出口」。
- 量具：`spatial-audit.js`（60 及格，均值 73.2）；`draft.js`（ASCII + 死路/割点）/`rooms-view.js`/`door-audit.js`。
- **测试分家**：`engine-test` 跑 `fixtures-legacy-world.js`（22 层旧世界快照，86 处旧坐标）⇒ 断言按比例取样，别按层号写死；地图由 `check`/`gate-audit`/`map-smoke` 守。
- 隐藏门层：第 45 层无 `u` 砖、上楼砖由 `engine.js` 生成 ⇒ 「按砖找判据」先问这层有没有那种砖，否则 null 被 `? … : true` 兜成通过。
- 立绘：对白槽 84–108px ⇒ 薇洛用 `PORTRAIT_BUST` 胸像；**薇拉不能改**（点名 3/4 身过膝白丝）。「小图看不清脸」先怀疑取景；换胸像后撤 CSS 旧 270%/259% 裁切。
- 「吓人」三件套：灯自下巴上打／睁大眼盯镜头／灰蓝尸色。够老靠法令纹笑纹眼袋，不靠斑点与凹陷眼窝。
- `cg-post` 会连带覆盖别人的立绘（vera 两次）⇒ 跑完必 `git status assets/portraits/`，非本意 webp 一律 checkout。
- **同一 git index 多会话共用**：cached 干净也可能 commit 瞬间混入别人的 `git add`（8 文件一起上线过）⇒ **一律 `git commit <path> -m`**，禁裸 commit、禁 `-a`。错了 `reset --soft HEAD~1` + `reset` + `--force-with-lease`；别人改动先 `git diff > backup.patch`。
- **发版前必 `git status`**：sync-publish 会把别人未提交的半成品打进 publish/（12-04 17:0x 差点上线 622 行地图 WIP）⇒ 逐文件比对 `HEAD`，必要时 `stash push -- <文件>` 发完 pop。
- `deploy-prep.js in` 目标已存在时**静默跳过** ⇒ 手工 `cp -rn` 并回逐文件核。
- **对白取景的锁景判据必须是 `!== undefined`**（2026-12-04 全站 CG 黑屏的真凶）：`playStory` 里写着 `sceneBid: undefined`，`hasOwnProperty` 判的是「属性在不在」⇒ 每段第一次 sync 就 hide()，一格 CG 都不出。凡「锁住一个值」的语义，比 undefined 而不是比属性存在性。
- **19 个场景只有 CG、没有矢量底图**（stairs/reddoor/ledger/town/forge/window + 新九张 + 序章四幕）：必须垫 `backdrops.js` 的 `UNDER` 兜底，且 `bd-wait` 期间兜底层压暗可见（opacity .42），不要 opacity:0——否则图慢一秒就是纯黑。
- **Boss 棋盘图标走位图**：`boss-cg.js`→`boss-bake.js`（floodfill 抠黑底→alpha + 提亮 1.42 + 192²）→`assets/bosses/<id>.webp`，`render.js` 位图优先。**黑底必须抠**（否则方牌盖住威胁环）。sync-publish 已纳入该目录指纹。
- **楼梯与割点**：`forge.js` 的 `stairBypass` 把「删掉它这层就断」的楼梯挪进旁边墙格做凹龛，踩上即换层（不再弹确认框）。割点判据要通用（抹掉这格看四邻是否还同块），只看左右会漏「顶部走廊 + 侧竖廊」的转角。
- **`covered()` inmap 放行**：画面内小对话不打暗幕、棋盘继续绘帧；把对白层写进 `FULL_OVERLAYS` ⇒「整座塔静止、怪都不见」。量法 `inmap-alive.html`。
- 刻度：22→46 用 `map22to46`；`view.js` 与 `challenge.js` 必须同表。
- **屏幕方向键 12-03 整体移除**（用户定）：控件/`Settings.dpad`/CSS/探针/shot 场景全清；只剩点格+滑动+WASD，code-test 有钉。

## 一·五 标题页（02「一线余烬」）
- 一张无字底图：竖 `one-ember.jpg` + 宽 `one-ember-wide.jpg`，`<picture media="(min-width:700px)">`。定位只一条 `object-fit:cover; object-position:100% 50%`（右对齐保住塔），`<380px` 用 `108%`。**不要 `height:100%; width:auto`**（会留黑边）。
- 首屏 3 行：h1「再生魔塔」（12-04 18:0x 改名，旧名「余烬魔塔」只在旧物料）／「塔里的事，没有一件是它看起来的样子。」／「开始游戏」；顶栏只剩齿轮。走法交给局内 `Coach.opening`（脚下高亮 + 「怎 么 走」卡，只弹一次）。版本号不上首屏。
- 主视觉必须带 `?v=`：sync-publish 只替换已存在的、不新增（refs 23）。
- 调色只抬暗部：随高度衰减 gamma（`1.0-0.25*sky`），整体提亮冲掉塔的对比。
- z 序：`.overlay > .panel{z-index:1}` 与 `.title-screen .ts-panel` 同特异性 ⇒ 标题面板写 `.overlay.title-screen > .ts-panel`。
- 渐变 Logo：`color:transparent + background-clip:text` 会让 contrast-check 判 1:1 ⇒ h1 用实色 `#f2d79a`，渐变放 `::after`。
- 设置行高 39px 是量的（42px 时末行被裁 27px）；`openCfg` 里 `scrollTop=0`。`openCfg(fromTitle)` 必须 `=== true` 严格判。

## 二 数值与口径
- **旧基线只当历史**：50,481.8 承伤 / 48.1% / 446 杀（dc7d2f8 前）、56.3%/220（闸门前）——别再引用。
- **新基线（12-04 22:0x 闸门+数值重算后）**：开局攻 1/防 1/血 10；全清全攻终局 46%/B/Lv.18/ATK 76/DEF 28/HP 100（`sim.js` 承伤 443、击杀 373）。路线 3/3 通关：全攻 46%/均衡 58%/全防 100%；**避战走不到上楼**（只打必经＝没经验，是关卡真挡路的证明）。零伤层 27→15。
- **地图两条硬规则**：
  ① 每层主路必有闸门：`forge.anchorGates` 把一只 filler **挪**到「删它入口到上楼即断」的割点，默认 2（Boss 层 1、首层 1），总数不变；filler 仍守「不放割点」，两类怪分家。纯环层退到 2-割（两边界道各堵一只）。
  ② 上楼格只能一个入口：`narrowExit` 自动封邻居（验连通；剩的那口不能是商店/祭坛/路遇/NPC，故 30 层摊主被排除）。
  量具 `gauntlet.js`（必打/免战/上楼度），已进 regress 2c/7。读数：必打 0.67→2.09，零必经 26→0 层，免战区 85%→45%。
- **怪血铁律**：`hp` = 回合数 × 每击伤害（`P.atk − def`）。写死 4~8 而每刀 10 ⇒ 攻过 12 刀刀秒（27 层零伤真因）。防御 `min(atk−10, 0.55×atk)`：全防终局只 44 攻，怪防过 44 即无法破防＝死局。
- 小数值（12-04 用户定）：升级 +1 攻／每 2 级 +1 防／每级 +3 上限；怪由 `monster-gen.js` 反推（普通每击 1~3、Boss 10~18）；`levelExp` 5→624；宝石 +2、剑盾 +1、药水只回血不抬上限（满血踩药水留原地，`sanitizeSave` 认道具格）。动数先跑 `sim` + `route-audit`。
- 怪五角色（每塔一套，同类共剪影换配色）：猎犬(加攻)/甲虫(加防)/石像 `solid`(血=回合数，防过攻零伤)/法师 `magic`(只能加攻)/拳手 `double`(加血或绕)。**玩家曲线必须 sim 实测**。
- 节奏：`replan.js` 给 46 层标 beat（sweep/new/drill/spike/rest/boss/lock）；判据「不许连续 5 层低血」，不是单点最低。
- **Boss 必须守咽喉**：不写死坐标，设计卡只写 `boss:'7'`，`anchorBoss` 找割点（四邻≥3 路口／离上楼最近／离入口≥4 格）。六版地图后 `put:[[5,7]]` 全不是割点 ⇒ 七 Boss 曾全可绕。找不到割点＝有平行通道，加 `wall` 封（如 31 层右翼）。数值按「到达该层实测属性」反算（消耗 18%／终局 35%、10 回合）。
- 法师封顶：`replan.js` 配比按窗口分配，同 mix 换 shift 可能全给法师（34 层 5 只）；`capMages` 压到 ≤2（法师只能靠加攻速杀）。
- 数值单源：誓约 `D.vows.<id>`（expMul/goldMul/takeMul/healPct/onLock）；守誓之盾 `D.relics.ward.takeMul`（0.88，引擎/预估/sim 三处同读）。**改数只改 data.js** 并写差多少。
- **`sim --vow=` 不能当誓约难度对比**（各誓约路线不同，击杀 173–194）⇒ 对比必须锁路线。
- 货架分级用 `D.floorNo(f)`（塔内层号），**不是 `f+1`**；`sim.js` 有第二份实现要同步。
- **层号双刻度**：榜/挑战码/影子勇者存总进度号 1–46，HUD 写塔内层号，换算只 `D.floorLabel()`（`view.js` 纯模块不读 data）。整句说人话，窄列只留数；死亡页 `codeHint` 故意留进度号。
- 红钥匙 6 对红门 6（零余量），必开 3 道（40/41/45），兜底回 38 层买；`TOWER_SHOP_IDS` 只有 potion/atk/def ⇒ 齿塔不卖红钥匙（灰塔 10/钟塔 18 必须沉默）。
- 称呼全作用语：老者/掌柜/守炉的·抄名的·打铁的·看钟的·刻碑的；名墙＝五道刻完的活计；真结局角落是一个没写完的名字。改口径同步 story/view(TRAIT_WHY)/data(G 格、章节卡)/engine 通关文案/achievements/portraits；`CHAR_ALIAS` 保旧名。薇拉薇洛仍用名字。

## 三 薇洛首屏（4 句 140 字＝上限）
定位：守在第一层的引路人——进来找过妹妹、上不去，于是等一个能走到顶的。
> 1 站住。我是薇洛，薇拉的姐姐。我进来找过她，上不去——就守在这儿，等一个能走到顶的。
> 2 碰之前先掂量，掂量不清就绕——**主塔的秤上有面镜子**，第十三个留下的。照一眼，怪的血、攻、防，全写着。
> 3 前面九十八个，上去了就没下来。你是第九十九个。
> 4 去吧。薇拉在上面。把她带出去——我只想她回来。

禁忌：①UI 术语 ②无指代概念 ③别解释机制（血/锁/续锁是 20 层密档）④别自报「八十年」⑤不提灯 ⑥镜子只能说「主塔的秤上」、**不报层号**（12-03 复核：矮塔秤不卖镜子，主塔第一台秤在进度 30，对第 1 层的人太远；报价＝货架价，现 10 金）⑦说清是「怪的」血攻防 ⑧**别写金句**（每句带判词就成审判者；可硬不可冷）⑨动词要有依据（「打不了」→「上不去」）⑩别编「为什么上不去」（姐妹同血统会自我拆台）。加内容先删同量字。改这段同步 `tools/sister-check.html`。
方法论：功能型 NPC 先定功能再定人物——「她打不过」就是最好的理由。sister-check 两坑：清 localStorage 后要再 `load` 一次；B 项别写死地图形状，用「把她那格当墙后还到不到上楼」。

## 四 发布
- 对用户只给 `https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ`（不带 `?v=`）。
- 自更新三层：①入口同步 XHR 拉 `version.json`（不一致带 v 重载，sessionStorage 防重）②仍旧页 → `no-store` 抓整页 `document.open/write` ③根 `sw.js` 拦导航回源；另有设置面板「检查更新」。服务器不发 Cache-Control。
- 发版四步：`sync-publish.js` → `deploy-prep.js out`（美术大目录 rename 到 `D:/lhui/_tm_deploy_hold`）→ 部署 → `deploy-prep.js in`。302MB 报 tar EOF/gzip invalid，125MB 一次成功。
- `sites_deploy` 传 `directory: publish` + `language: static`（传仓库根报 `no-start-entry`）；报 `SITES_UPLOAD_FAILED` 不等于没发上去，先带 sharecode 逐文件核。
- `git add publish/` 会卷走他人未跟踪资产 ⇒ 逐路径 add（根 `version.json` + publish 两份单独补）。

## 五 代码坑
- **模式判定：他人未提交 ≠ 一律谨慎**（12-04 15:0x 定）。长期静止的他方改动（如 `project.config.json` 的 appid）与本轮零交集 ⇒ 按踩踏检查「有交集才降级」判全力。
- **像素判据先问「量的是不是渲染分支」**：图鉴剪影「近黑 8–92%」假红六轮，量的是走矢量(11–38%)还是位图(带 rim 5–25%) ⇒ 判据须与管线无关（alpha≥200 覆盖率），冷/热两态各测定阈值。
- 「某地点在第几层」只许一处源（`D.stallFloors`：代码四份+文案十份，改了十四条抄件里的一条）。此类事实先问「有几份抄件」。
- **自动放置会静默盖掉作者声明**（`addVaults` 把钟塔 5 层红门盖成金币袋，40 轮无人发现）⇒ `freeIn` + 生成后逐格复核 `put`/`at`/出入口。**闸门读错对象比没有闸门更坏**（`pick('B')` 撞 `[B0 选塔]` ⇒ 按标签取值带 `\b`）。
- **换模块级 `ctx` 必须 try/finally**（否则画在离屏层、永久停帧）；主循环只调 `Renderer.drawSafe`。降级链 `hardenCtx`→`safeCell`→安全帧→`rescue`；`render-smoke.js` 逐层冒烟（`--url=` 可打线上）。
- **删代码块会带走邻居**（删方向键卷走紧邻的战备罗盘 click，按钮在、点了没反应）⇒ 静态钉只守「绑定那行在」，**「点了会不会变」只有行为探针能抓**。
- 主角识别：怪＝族色环，Boss＝红环，玩家＝脚下虚线金环 + 落脚残影（`trail-check.js` 阈值 45px）。
- 启动：小怪位图按 TILE 懒加载（`bmpTier()` = `TILE × dpr`，修「手机上图标糊」）、CG 预热低带宽整轮跳过（请求 207→108）；绘制 p50 0.4ms（`perf-check.js`）。
- **headless 直截根页右裁 70px**（`--window-size=430` 实为 innerWidth 500）⇒ 验收套 430 宽 iframe；且必须注入 `animation:none; transition:none`（虚拟时间冻在淡入首帧）。
- **`git checkout`/`stash` 会把文件重写成 CRLF**（`core.autocrlf=true`）⇒ 按 `\n` 的正则假红；闸门前查行尾，非 0 整批转 LF。
- 改 md 行内代码用 Edit，别用 `node -e`/双引号（反引号会被 bash 替换）。
- 同一 try 里两条 `JSON.parse` 会互相顶掉；「初始化无条件落盘」是放大器。code-test 有 1600 字符截取窗口；`stripComments()` 防注释假绿。
- **跨模块数据契约不能只用字符串存在性断言**（`wxwire` 四条钉全绿而行为全错：好友行缺 `fs`/`w` ⇒ 9 层折成 16 层）。同族＝「字段写进盘、读回来没人接」。

## 五之二 双版本同步铁律（12-04 口径：交付物＝**APK + 微信小游戏**；网页版不再单独交付）
- `index.html`/`css/`/`js/` 仍是唯一真源（APK 打包它、小游戏 bundle 它），不能删；停的只是「网页版作为独立渠道」。
- **玩家能感知的改动（js/css/资产/文案/数值/地图）两端同时落地**：①APK 重打包 ②小游戏 `build.js`+冒烟+上传。只做一个＝没做完；纯 tools/docs/记忆不必，但回复要说清「不影响 APK/小游戏」。
- **界面类额外一步**：小游戏无 CSS ⇒ 改靠 CSS 摆放的界面必须同步改 `main-entry.js` paint 函数 + `node tools/wxgame-shot.js` 出图核对。
- APK 是 Capacitor 离线壳，打包 `publish/` **快照**，不加载线上 URL（12-04 事故：APK 停在 12-03 18:32）。
- APK 构建四步（别省）：①`build/www`、`android/app/src/main/assets/public`、`android/capacitor-cordova-android-plugins` 先 Move-Item 改名（cap sync 会批量 rm，被 safe-delete 拦）②`node tools/build-apk-web.js` ③`npx.cmd cap sync android`（`npx` 是 .ps1）④`$env:JAVA_HOME='D://lhui//_android-toolchain//jdk21'; .\gradlew.bat assembleRelease`（必须 JDK21，jre-17 报无 JAVA_COMPILER）→ 拷 `dist/towermates-<ver>.apk`。`build-android.ps1` 末尾挂住不退出（APK 已出）；`versionName` 还是 1.0.0，重建覆盖同名包。
- 小游戏侧的完整转换清单见 `docs/wxgame-port-plan.md`（S2 触摸走路 → S3 资产分包 → S4 16 屏浮层 → S5 音频 → S6 好友榜）。

## 六 仍阻塞
微信切边界／包体重压／立绘三键 404 —— 都不是本项目内能解的。
