# TowerMates 长期记忆

> 动手前必读；逐轮细节看 `YYYY-MM-DD.md`。2026-12-08 照搬经典图后重写，已删被取代的 forge 时代规则。

## 〇 设计公理（快乐来源，用户定）
- 快乐＝**自己能算出来**：打之前算出会怎样、然后真的那样。赢＝我算对了，不是运气好。
- 数值可心算：小整数、加减法；禁百分比减伤／隐藏系数／随层膨胀小数倍率。
- 信息能拿到且付代价：镜子（主塔的秤上，10 金）给血攻防；战备面板给预估；`solid` 防过攻即零伤。随机要么没有要么可预期。
- 只能试错／查攻略／凭感觉＝错。新功能先问：会不会替玩家算掉他该算的那步？会→去掉，或做成「他算完能验证」。

## 一 地图与数值（12-08 起＝经典 MT 布局 46 层）
- 塔：锈 5 / 灰 8 / 钟 13 / 无名 20；四章 1–5 / 6–13 / 14–26 / 27–46；Boss 5/13/26/45；`progressNo` 前缀和，HUD 写塔内层号，换算只 `D.floorLabel()`。
- **地图唯一生成源 `tools/classic-import.js --write`**（从 `D:/_tmp/mota-maps.json` 照搬经典布局，直接改 `js/data.js`）。旧 `forge.js`/`layouts.js`/`plans.js`/`anchorGates`/`narrowExit`/`replan.js`/`capMages` 规则**已作废**。
- 经典语义：门挡路、怪守宝；绕怪是正解。`gauntlet.js` 判据＝平均必打≥2 + 门阵层豁免（当前 2.96 / 零必经 3/45）。
- 四塔 start 按经典入场强度重配，数值以 `sim.js` 实测为准；旧基线（50,481.8 承伤等）只当历史，别引用。
- 怪血铁律：`hp`＝回合数 × 每击伤害（`P.atk − def`）；防御 `min(atk−10, 0.55×atk)`，怪防过玩家攻＝死局。
- 小数值：升级 +1 攻／每 2 级 +1 防／**每级 +3 生命**；宝石 +2、剑盾 +1、药水随时能喝（满血也能喝、能买）。
- **血无上限（12-11 用户拍板「取消血量上限，血可无限叠加」）**：`maxHp` 只剩「血条参考值」——不封顶、不跟随 hp（跟随会让百分比回血成正反馈）；换塔血随身带走；「生命上限 ±N」一律改「生命 ±N」（`effect` 键统一 `hp`）。所有"以血为尺"的面板判据用当前 hp，不用 maxHp。副作用：药水总量按有上限设计，无上限后终局血 ~4300（原 178），难度基准失效，收口方向待定。动数先跑 `sim` + `route-audit`。
- 数值单源 `js/data.js`：誓约 `D.vows.<id>`、守誓之盾 `D.relics.ward.takeMul`（0.88，引擎/预估/sim 同读）；货架分级用 `D.floorNo(f)` 不是 `f+1`。
- **每台秤一张货单（12-11 起，旧的「只增不减 + minFloor 一刀切」作废）**：`D.stallGoods['塔id:塔内层号']` + 招牌 `D.stallSign` + 拼法 `D.stallKeyOf(fi)`；`engine.shopStock` 与 `sim.shopStock` 同读一份，过滤仍过 minFloor + 矮塔白名单（现 9 样，不含 rkey/heartshard）。**「按最近摊指路」一律传 need**（`D.stallInTower(fi, 'atk'|'def'|'tactic'|'blockbook')`）——各摊货不同，不传就会说「第 N 层摊上有护甲」而那里没护甲；`blockSourceInTower` 已改按货单判，不再读 main 标记。闸门 check.js 量五件事：每摊有货单 / 同塔不重复 / 写错 id 或超 minFloor 报红 / 每件货至少上过一架 / 罗盘与盾谱必须同摊。
- 升级反馈：`Renderer.levelUpFx(tx,ty,{lv,rows})` 画布绘卡（HTML 与小游戏同一套，3.8 秒、停留≈3 秒）；`addFloat(..., life)` 第 6 参可延长寿命（属性类飘字 2000ms）。卡底色要 0.96 近实底 + 金边发光，0.92 在暗塔里读不出层次。
- **叠层封顶由效果推（12-12）**：`D.relicLayerMax(id)`（`1 − 步长×层 ≤ 下限`，带 1e-9 哨兵）＝盾 5 / 账本 3 / 其余 0（不封顶），**不许另立 `cap` 常量**；叠满的不进 `altarChoices`、`pickRelic` 点名也拒；卡面 `View.altarModel().tag` 单点出整行（`已 2/3 层`）。⚠ 现役 46 层地图 `X` 只有 1 处（无名塔 10 层）、`O/S/K` 各 1 ⇒ 12-11「遗物可叠加」玩家一局拿不到第二层，规则等于没有入口（待办：classic-import 源 JSON 每塔补 1–2 处 X，配 sim + route-audit 重测）。
- **步长/价格类文案一律现算**：`main.js` 的 `shopStep(id, fallback)` 从 `D.shop` 取（攻 1 / 防 1），叙事里禁写死「+N 攻」——12-11 抓到三处写死 +2（货架 +1），玩家钱算错一倍；`code-test` 已钉「填完必须等于货架值」+「任何 keyHint 不许字面 +N 攻」。
- `sim --vow=` 不能当难度对比（路线不同）⇒ 锁路线。**钥匙账（12-08 精简后）**：全图黄钥 186/红 13 对黄门 235/红门 25——门含大量可绕支路门+商店兜底，钥匙不必 ≥ 门；check 判据 keys≥doors×0.5。**换塔=钥匙重置（engine 243/1592），每塔独立钥匙经济，塔内总量不必平。**裁剪工具 `tools/trim-keys.js`（预演/--write）。红钥匙零余量的旧口径作废。
- 隐藏门层（无名塔 19）：无 `u` 砖，打完 U 后 `engine.revealCore` 在 `gate` 落点生成窄梯，`sim` 也认这条。「按砖找判据」先问这层有没有那种砖。
- 称呼：**精灵**（12-11 起，原老者）/掌柜/守炉的·抄名的·打铁的·看钟的·刻碑的；名墙＝五道刻完的活计；真结局角落一个没写完的名字。**精灵设定＝可见+跟随主人公+给指点+无战斗能力**（讲怪的血攻防的设定依据）；键名 `sister*`/`weiluo`/`ELDER_*` 不改（老档/量具锚点）。改口径同步 story/view(TRAIT_WHY)/data/engine/achievements/portraits；`CHAR_ALIAS` 保旧名。对白框：立绘槽恒定 145 / 框 149（320 档 95×119/131）——**不许 stretch**（量具钉「同角色恒定尺寸」）。开局书 j@(11,10)（出生 10 步 > 精灵 6 步，先见人再捡书）。

## 一·五 立绘 / 场景 / 标题
- **当前画风＝赛璐璐/扁平矢量 + 厚涂 Boss（12-11 15:47 用户「像素风不如之前的风格，帮我换回来」⇒ 12-08 那轮像素化整轮撤销）**：
  - 小怪 / 主角 / 长公主 / 精灵：`minion-vector.js`（族色 + FLUX 扁平矢量，品红底，输出 `minion_vector_<字符>_<seed>.png`）→ `minion-bake.js`（品红抠图 → 128/64/32 + deep）。**名字用字符给源图、用码点出 webp**，别搞反（bake 找源图用字符，0 mismatch）。
  - Boss：`boss-cg.js`→`boss-bake.py` 厚涂 webp（链式容差 BFS 抠底，**alpha 域必须 0..255**，0..1 会让 ws<0.5 全格跳过→全透明）。
  - 地形 / 道具：render.js 渐变砖面 + 描边墙 + emoji 道具（`hash` / `roundRect`）。**`pxBegin/pxFill/pxBlit/ITEM_SPRITES` 已删，别再加回来**。
  - 像素管线（`minion-pixel.js` / `minion-bake-pixel.js` / `boss-pixel.js`）留作历史，不是当前风格；`pixel-shot.js` 仍可当棋盘截图工具用。
  - 撤画风的标准做法：**回退到引入提交的前一版**（地形 `46b2b46^`、位图 `157df21^`），排除期间被换过人的文件（ELDER）；没有旧版可退的（`{` 锈壳 / `=` 碑犬）用 vector 管线补图。
  - 换图必查两处：`wxgame-img-convert.js` 的 `JOBS`（**bosses 12-11 才补进去**，此前是手工转的，换 Boss 图必漏）+ CG 重新装箱后的 cg1/cg2 **孤儿**（按 `assets-ext.js` 映射删净）。核具 `tools/wxgame-assets-sync.js` 必须 0 漏转。
- 对白槽 84–108px ⇒ 薇洛用 `PORTRAIT_BUST` 胸像；**薇拉不能改**（点名 3/4 身过膝白丝）。「小图看不清脸」先怀疑取景。「吓人」三件套：灯自下巴上打／睁大眼盯镜头／灰蓝尸色。
- `cg-post` 会连带覆盖别人的立绘 ⇒ 跑完必 `git status assets/portraits/`，非本意 webp 一律 checkout。系统 python 无 PIL ⇒ `CG_PYTHON=<管线venv python>` 环境变量指定解释器。
- **小局部修复（手/脸 <64px）禁全图重绘**：cg-edit 全图低 denoise 修不出结构，inpaint-once 也只在远观成立 ⇒ **换构图让 problematic 手不露**（藏进盔甲/阴影/改姿势）才是正解；12-08 intro1 最终改横抱掳走（闭源模型 ImageGen 重绘）。闭源模型给原图+局部指令必整图重画+带「AI生成 WORKBUDDY」水印（右下角，要三段镜像纹理 patch）；提示词必须写死 no wings（设定里魔王无翅）。
- **deploy-prep 清暂存区铁律**：`rm` 暂存目录前必核工作区文件已归位（12-08 误删 art-test 231 张历史出图，仅 intro1 系从 git/generated-images 重建，其余永久丢失）。
- **锁景判据必须 `!== undefined`**（12-04 全站 CG 黑屏真凶：`hasOwnProperty` 判属性在不在）。**19 个场景只有 CG 无矢量底图** ⇒ 垫 `backdrops.js` 的 `UNDER`，`bd-wait` 期间 opacity .42 不要 0。
- Boss 图标走位图 `boss-cg.js`→`boss-bake.js`（抠黑底→提亮 1.42→192²），黑底必须抠；`covered()` inmap 放行，画面内小对话不打暗幕。
- 标题底图竖 `one-ember.jpg` + 宽 `one-ember-wide.jpg`，`object-fit:cover; object-position:100% 50%`（`<380px` 用 108%）；**不要 `height:100%; width:auto`**。首屏 h1「再生魔塔」／「塔里的事，没有一件是它看起来的样子。」／「开始游戏」。主视觉必须带 `?v=`（sync-publish 只替换已存在的）。渐变 Logo 用实色 `#f2d79a` + `::after`（否则 contrast-check 判 1:1）。设置行高 39px。**屏幕方向键已移除**：只剩点格+滑动+WASD。

## 二 wxgame（微信小游戏）
- 不是 H5 套壳：DOM shim 跑 21 个 H5 源文件，**CSS 全不生效** ⇒ 改 H5 界面必须同步改 `main-entry.js` paint 函数（三屏 `paintTitle`/`paintTowerScreen`/`paintVowScreen`，16 屏浮层靠 `screens.js`）。
- 验收：`node wechat/ci/smoke-game.js` + `node tools/wxgame-shot.js`；发版 `build.js`→冒烟→`upload-game.js`→`preview.js`（脚本在 `wechat/ci/`）。
- **换资产（图/音效）必须全链**：`src/build.js` 只重打代码 bundle，**CG/立绘分包的 jpg/png 靠 `tools/wxgame-img-convert.js` 落盘**——bundle 重了不等于图换了（12-08 tome 新图漏转被抓）。CG 按体积装箱分 cg1/cg2，重转后分布可能变 ⇒ 查 `assets-ext.js` 映射、删旧分包孤儿文件。
  **漏转有核具了**：`node tools/wxgame-assets-sync.js`（同名 basename × 小游戏侧**全部**副本比 mtime，差 >60s 即报，`--pixels` 附像素差，退出码 1＝有图没转；两张 H5 专用在 `H5_ONLY` 白名单）。
- 包内只认相对路径、`Image` 用 `wx.createImage()`、剥掉 `?v=build`；主包 4MB（分包 `pkg/*` 不计，量具已修）。
- **只许一个绘制循环**（12-08：interval + tick 抢画布，底图异步 load 盖掉选塔页）。触摸走路＝棋盘元素要有真实 `getBoundingClientRect`，clientX/Y 直接派发 `#game`；shim 父节点不聚合子文本（递归 `deepText`）。`miniprogram-ci` 裁掉运行时拼路径的资产 ⇒ S3 分包仍卡。

## 三 薇洛首屏（4 句 140 字＝上限）
定位：守在第一层的引路人——进来找过妹妹、上不去，于是等一个能走到顶的。
> 1 站住。我是薇洛，薇拉的姐姐。我进来找过她，上不去——就守在这儿，等一个能走到顶的。
> 2 碰之前先掂量，掂量不清就绕——**主塔的秤上有面镜子**，第十三个留下的。照一眼，怪的血、攻、防，全写着。
> 3 前面九十八个，上去了就没下来。你是第九十九个。
> 4 去吧。薇拉在上面。把她带出去——我只想她回来。

禁忌：①UI 术语 ②无指代概念 ③别解释机制 ④别自报「八十年」⑤不提灯 ⑥镜子只说「主塔的秤上」**不报层号**（现 10 金）⑦说清是「怪的」血攻防 ⑧别写金句 ⑨动词有依据（「打不了」→「上不去」）⑩别编「为什么上不去」。加内容先删同量字。改这段同步 `tools/sister-check.html`。方法论：功能型 NPC 先定功能再定人物——「她打不过」就是最好的理由。

## 四 发布（交付＝APK + 微信小游戏，**网页版不再维护**）
- **2026-12-11 15:3x 用户原话「不用维护网页版了」（永久规则，覆盖此前所有「改完就部署网页」的流程）**：
  网页版停更——不再跑 `sync-publish.js` / `deploy-prep` / `sites_deploy`，也不再往回复里放网页链接当作交付入口。
  线上那一版（build `ec459f93ac`）就停在原地；玩家侧的正式入口只剩 **APK 与微信小游戏**。
- **但 `publish/` 不能停同步**（2026-12-11 16:0x 踩到）：`build-apk-web.js` 的取料口就是 `publish/`
  （`SRC = publish`，还校验 publish/index.html 的 build == 根 index.html 的 build，不等就 die）。
  所以**每次打 APK 前仍要跑 `node tools/sync-publish.js`**——它只做「拷文件 + 打指纹 + 写 version.json」，
  不发网页，跟「停维护」不冲突。漏跑的症状：APK 里跑的是旧代码（第一次踩到：打完的包里没有当轮的修复）。
  `apk-sync-check` 照旧可用（publish 现打 ⇒ 与 APK 同源），它核的是「这一次打包用的 publish」而不是线上网页。
- 例外：用户明确要网页链接 / 要我起个演示时才发；不许自作主张又去部署。
- **APK 四步**：①`build/www`、`android/app/src/main/assets/public`、`android/capacitor-cordova-android-plugins` 先 Move-Item 改名（cap sync 批量 rm 被拦；备份移到 `D:\lhui\_tm_apk_hold_backup\`）②`node tools/build-apk-web.js` ③`npx.cmd cap sync android` ④`$env:JAVA_HOME='D://lhui//_android-toolchain//jdk21'; & 'D:\lhui\TowerMates\android\gradlew.bat' -p 'D:\lhui\TowerMates\android' assembleRelease --no-daemon '-Dorg.gradle.workers.max=1'`（必须 JDK21；**参数必须整串引号**，不加会被 shell 拆成任务名 `Task '.gradle.workers.max=1' not found`）→ 拷 `dist/towermates-1.0.0.apk` → `node tools/apk-sync-check.js` 复核（增量 30 秒级，全量才几分钟）。
  **打包前必清 `android/app/src/main/assets/` 下除 `public` 外的所有 `public*` 目录**（cap sync 遇已存在 public 会自动改名备份成 `public_prev*_bakN`，Gradle 全打进包 ⇒ 15M 虚胖到 50M；备份移到 `D:\lhui\_tm_apk_hold_backup`）→ 正常包 15M、只有一套 `assets/public`、逐字节核对零差异。
- **玩家可感知改动（js/css/资产/文案/数值/地图）两端同时落地**：APK 重打包 + 小游戏 build/冒烟/上传。`index.html`/`css/`/`js/` 是唯一真源，不能删。
  **2026-12-08 用户原话再强调：「一旦有改动，两个游戏版本，也就是微信小游戏和APK版都一起改，不要只改APK版」。只做一端＝没做完；收尾必须两端 build 号同源（`apk-sync-check` + bundle mtime）。**
- **git 铁律**：同一 index 多会话共用 ⇒ 一律 `git commit <path> -m`，禁裸 commit/禁 `-a`；`git add publish/` 会卷走他人未跟踪资产 ⇒ 逐路径 add。发版前必 `git status` 逐文件比对 HEAD。

## 五 代码坑（动手前扫一眼）
- 他人未提交 ≠ 一律谨慎：与本轮零交集的长期静止改动按全力做。
- **判据先问「量的是不是渲染分支」**：图鉴剪影近黑假红六轮（矢量 11–38%／位图带 rim 5–25%）⇒ 判据须与管线无关（alpha≥200 覆盖率）。
- 「某地点在第几层」只许一处源（曾四份代码+十份文案）；自动放置会静默盖掉作者声明 ⇒ 生成后逐格复核 `put`/`at`/出入口；闸门读错对象比没有更坏（按标签取值带 `\b`）。
- 换模块级 `ctx` 必须 try/finally；主循环只调 `Renderer.drawSafe`；降级链 `hardenCtx`→`safeCell`→安全帧→`rescue`。删代码块会带走邻居（删方向键卷走战备罗盘 click）⇒ 静态钉只守「绑定那行在」，行为探针才抓「点了会不会变」。
- **换图后量具的通用坑**：①写死层号/坐标的场景锚点失效 ⇒ 从地图现算；②新图怪弱（白打 1–6），探针血池 200–600 让承伤过不了 5% 门槛 ⇒ 面板按设计不弹、假红（血池压到白打 10 倍）；③`classList` 轮询漏掉「弹了又被瞬间收起」⇒ 钩子抓 show 瞬间；④正式流程 11-28 起不弹战前面板，探针要开 `__prepPanel`；⑤断言钉死实现形式（三元写法）会假红 ⇒ 检查语义。
- headless 直截根页右裁 70px ⇒ 验收套 430 宽 iframe + 注入 `animation:none; transition:none`；`git checkout`/`stash` 重写成 CRLF ⇒ 按 `\n` 的正则假红，闸门前查行尾。
- **变异测试复原用 `cp` 备份，禁 `git checkout -- <file>`**（12-11 19:0x 踩到）：变异前把文件拷到临时目录、改完从备份复原；`git checkout --` 会把**自己未提交的改动**一起回退（两文件被打回 HEAD，全绿变 4 红才发现）。它只对「已提交内容」安全。
- 改 md 行内代码用 Edit（别用 `node -e`/双引号，反引号会被 bash 替换）；同一 try 两条 `JSON.parse` 互相顶掉；跨模块数据契约不能只用字符串存在性断言（`wxwire` 四钉全绿而行为全错）。
- 主角识别：怪＝族色环，Boss＝红环，玩家＝脚下虚线金环 + 残影（`trail-check.js` 45px）。
- **承伤与血一律整数（12-11 20:5x）**：`applyTakeMuls` 末尾 `Math.max(0, Math.round(v))`——盾/誓约/难度算完统一取整；连击 ×1.7 曾算出 20.4 承伤 → 血留 0.4、HUD `Math.round` 显示 0、存档抹成 0 且 `over:false` ⇒ 0 血尸体满塔走、还能打零伤怪。配套：`sanitizeSave` 里 `hp<=0 ⇒ over=true`（折戟页由 continueGame 补），`fight()` 入口 `hp<=0` 直接 refuse。**别再让 hp 落小数**（`sim` 的承伤也同步取整，否则两套数轴）。
- **盾「感觉没生效」先查怪是不是白打 0 伤**：`FLOOR_DEF_REF` 的 atk 下限只在锈塔生效，钟塔/无名塔怪 atk 仍停在旧曲线（≤80 / ≤122）而玩家 def 已 76–155 ⇒ 后半段过半层「零伤怪 ≥ 一半」，0×0.88 还是 0。这是**未修的既有问题**，动它要连钥匙/路线一起重排。

## 六 遗留 / 待办
- `shot.html` 四个战前面板场景探针仍红（tangle/threat/stuck/vm）+ `scene-check` 两项（intro1/2 无暖光、小怪三档可辨 3/4）⇒ 见 `PROGRESS.md` 2026-12-08 段。
- APK/小游戏若落后：`node tools/apk-sync-check.js`、比 bundle mtime。
