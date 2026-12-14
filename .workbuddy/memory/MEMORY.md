# TowerMates 长期记忆

> 动手前必读；逐轮细节看 `.workbuddy/memory/YYYY-MM-DD.md`（权威账本）+ `PROGRESS.md` 工作日志。2026-12-12 01:0x 瘦身重写（曾 20KB 被注入截断）。

## 〇 设计公理（快乐来源，用户定）
- 快乐＝**自己能算出来**：打之前算出会怎样、然后真的那样。赢＝我算对了，不是运气好。
- 数值可心算：小整数、加减法；禁百分比减伤／隐藏系数／随层膨胀小数倍率。
- 信息能拿到且付代价：镜子（主塔的秤上，10 金）给血攻防；战备面板给预估；`solid` 防过攻即零伤。
- 只能试错／查攻略／凭感觉＝错。新功能先问：会不会替玩家算掉他该算的那步？会→去掉或做成「他算完能验证」。
- **禁劝告式空话（12-13 用户：「掂量不清就绕」这种别说）**：只命令玩家小心、却不给手段／数字／可做的动作＝占掉他算账的那几秒。删前问「删了玩家少什么」。同一句常有两个副本（`S.hints.X` 与 `S.coach.tips.X`），改一处必改两处；code-test 有「劝告句墓碑」钉。

## 一 地图与数值（12-08 起＝经典 MT 布局 46 层）
- 塔：锈 5 / 灰 8 / 钟 13 / 无名 20；四章 1–5 / 6–13 / 14–26 / 27–46；Boss 5/13/26/45；`progressNo` 前缀和。
- **`floorLabel(p)` 吃的是进度号（1–46）不是层索引**，`floorNo(i)` 才是塔内层号（12-12 踩过：拿 `floorLabel(3)` 当索引读）。HUD 写塔内层号。
- **地图真源＝`js/data.js`**。`tools/classic-import.js` 只是 12-08 的一次性导入器：它**不产 `O/S/Q/X/K`**（`T` 表无此符号），dry 输出与现役地图逐格差 41 层 ⇒ **跑 `--write` 会冲掉五块遗物砖和 12-08 后的钥匙裁剪**。别再走「改源 JSON 再 --write」。
- 经典语义：门挡路、怪守宝；绕怪是正解。`gauntlet.js` 判据＝平均必打≥2 + 门阵层豁免（2.96 / 零必经 3/45）。
- 怪血铁律：`hp`＝回合数 × 每击伤害（`P.atk − def`）；防御 `min(atk−10, 0.55×atk)`，怪防过玩家攻＝死局。
- 小数值：升级 +1 攻／每 2 级 +1 防／**每级 +3 生命**；宝石 +2、剑盾 +1、药水随时能喝（满血也能喝、能买）。
- **血无上限（12-11 拍板）**：`maxHp` 只剩「血条参考值」——不封顶、不跟随 hp；换塔血随身带走；「生命上限 ±N」一律「生命 ±N」（`effect` 键 `hp`）。副作用：药水总量按有上限设计，终局血 ~4300（原 178），难度基准失效，收口待定。动数先跑 `sim` + `route-audit`。
- 数值单源 `js/data.js`：誓约 `D.vows.<id>`、盾 `D.relics.ward.takeMul`（0.88，引擎/预估/sim 同读）；货架分级用 `D.floorNo(f)`。
- **每台秤一张货单（12-11）**：`D.stallGoods['塔id:塔内层号']` + `D.stallSign` + `D.stallKeyOf(fi)`；`engine.shopStock`/`sim.shopStock` 同读，过滤过 minFloor + 矮塔白名单（9 样，不含 rkey/heartshard）。**「按最近摊指路」一律传 need**（`stallInTower(fi,'atk'|'def'|'tactic'|'blockbook')`）；`blockSourceInTower` 按货单判。check 量五件事（每摊有货单／同塔不重复／id 错或超 minFloor 报红／每件货至少上过一架／罗盘与盾谱同摊）。
- 升级反馈：`Renderer.levelUpFx(tx,ty,{lv,rows})` 画布绘卡（两端同一套，3.8 秒）；`addFloat(...,life)` 第 6 参延长寿命。卡底色 0.96 近实底 + 金边（0.92 在暗塔读不出层次）。
- **遗物叠层封顶由效果推（12-12）**：`D.relicLayerMax(id)`（`1 − 步长×层 ≤ 下限`，1e-9 哨兵）＝盾 5 / 账本 3 / 其余 0，**不许另立 `cap`**；叠满不进 `altarChoices`、`pickRelic` 点名也拒；卡面 `View.altarModel().tag` 单点出整行（`已 2/3 层`）。
- **行李堆 X 现有 5 处（12-12 补的）**：锈塔 4 层(7,1) / 灰塔 5 层(7,11) / 钟塔 8 层(9,2) / 无名塔 11 层(原) + 13 层(11,4)；全落壁龛、不在 n→u 主路。**祭坛恒三选一**（`openAltar()` 里 `count = 3`，原按层索引缩水成 2 已被钉死）。check 钉「每塔≥1、全图≥5」，理由：经典图没有 X，照搬时整批丢过一次。
- `sim --vow=` 不能当难度对比（路线不同）⇒ 锁路线。钥匙账：黄 186/红 13 对黄 235/红 25；**换塔＝钥匙重置**，每塔独立；check 判 keys≥doors×0.5。裁剪工具 `tools/trim-keys.js`。
- 隐藏门层（无名塔 19）：无 `u` 砖，打完 U 后 `engine.revealCore` 在 `gate` 落点生成窄梯，`sim` 也认。
- 称呼：**精灵**（12-11 起，原老者）/掌柜/守炉的·抄名的·打铁的·看钟的·刻碑的；名墙＝五道刻完的活计。精灵＝可见+跟随+指点+**无战斗能力**（讲怪血攻防的设定依据）；键名 `sister*`/`weiluo`/`ELDER_*` 不改。对白框：立绘槽 145 / 框 149（320 档 95×119/131）——**不许 stretch**。开局书 j@(11,10)。

## 一·五 立绘 / 场景 / 标题
- **当前画风＝赛璐璐/扁平矢量 + 厚涂 Boss**（12-11 15:47 用户「像素风不如之前的风格，帮我换回来」⇒ 12-08 像素化整轮撤销）。
  - 小怪/主角/长公主/精灵：`minion-vector.js`（族色+FLUX 扁平矢量，品红底）→ `minion-bake.js`（品红抠图 → 128/64/32 + deep）。**名字用字符给源图、用码点出 webp**。
  - Boss：`boss-cg.js` → `boss-bake.py` 厚涂 webp（链式容差 BFS 抠底，**alpha 域必须 0..255**）。
  - 地形/道具：`render.js` 渐变砖面 + 描边墙 + emoji 道具。`pxBegin/pxFill/pxBlit/ITEM_SPRITES` 已删，别加回来。
  - **地板上不许撒点（12-13）**：地面散点（12-12 的锈塔铆钉、更早的齿轮圆、`drawFloorTile` 的磨损点）用户一律读成「脏东西」⇒ 锈塔 `motif: 'none'`，磨损点已删；地纹只许成「结构」（灰塔铁栅、钟面、主塔刻痕）。查「某颗小点是什么」先量色相尺寸（截图取色），再回代码猜。
  - 像素管线（`minion-pixel.js` 等）只是历史；`pixel-shot.js` 仍可当截图工具。
  - 撤画风标准做法：回退到引入提交的前一版（地形 `46b2b46^`、位图 `157df21^`），排除期间换过人的文件（ELDER）。
  - 换图必查：`wxgame-img-convert.js` 的 `JOBS`（bosses 12-11 才补）+ CG 重装箱后的 cg1/cg2 孤儿；核具 `tools/wxgame-assets-sync.js` 必须 0 漏转。
- 对白槽 84–108px ⇒ 薇洛用 `PORTRAIT_BUST` 胸像；**薇拉不能改**（点名 3/4 身过膝白丝）。「小图看不清脸」先怀疑取景。「吓人」三件套：灯自下巴上打／睁大眼盯镜头／灰蓝尸色。
- `cg-post` 会连带覆盖别人立绘 ⇒ 跑完必 `git status assets/portraits/`，非本意 webp 一律 checkout。系统 python 无 PIL ⇒ `CG_PYTHON=<管线venv python>`。
- **小局部修复（手/脸 <64px）禁全图重绘** ⇒ 换构图让问题部位不露（藏进盔甲/阴影/改姿势）。闭源模型带原图必整图重画 + 水印（右下三段镜像 patch）；提示词写死 no wings。
- **deploy-prep 清暂存区铁律**：`rm` 暂存目录前必核工作区文件已归位（12-08 误删 art-test 231 张历史出图）。
- **锁景判据必须 `!== undefined`**（12-04 全站 CG 黑屏真凶）。19 个场景只有 CG 无矢量底图 ⇒ 垫 `backdrops.js` 的 `UNDER`，`bd-wait` 期间 opacity .42。
- Boss 图标 `boss-cg.js`→`boss-bake.js`（抠黑底→提亮 1.42→192²）；`covered()` inmap 放行。
- 标题底图竖 `one-ember.jpg` + 宽 `one-ember-wide.jpg`，`object-fit:cover; object-position:100% 50%`（`<380px` 用 108%）；**不要 `height:100%; width:auto`**。首屏「再生魔塔」／「塔里的事，没有一件是它看起来的样子。」／「开始游戏」。主视觉带 `?v=`。渐变 Logo 用实色 `#f2d79a` + `::after`。设置行高 39px。屏幕方向键已移除（点格+滑动+WASD）。

## 二 wxgame（微信小游戏）
- 不是 H5 套壳：DOM shim 跑 21 个 H5 源文件，**CSS 全不生效** ⇒ 改 H5 界面必须同步改 `main-entry.js` 的 paint 函数（三屏 + 16 屏浮层靠 `screens.js`）。
- **画布版「有元素」≠「画出来了」**：shim 的 `$()` 惰性补元素、`remove()` 不摘注册表 ⇒ 「判在不在」的断言在小游戏里全部失真，按内容判。
- 验收 `node wechat/ci/smoke-game.js` + `node tools/wxgame-shot.js`；发版 build.js → 冒烟 → upload-game.js → preview.js。版本号单源 `wechat/wxgame/version.json`（三处曾分叉）。
- **换资产必须全链**：`src/build.js` 只重打 bundle，**CG/立绘分包靠 `tools/wxgame-img-convert.js` 落盘**——bundle 重了不等于图换了（踩过 3 次）。核具 `tools/wxgame-assets-sync.js`（同名 basename × 全部副本比 mtime，差 >60s 报，退出码 1）。
- 包内只认相对路径、`Image` 用 `wx.createImage()`、剥 `?v=`；主包 4MB（分包 `pkg/*` 不计）。**只许一个绘制循环**。
- **给某屏加/改元素必须重烘那屏**（`node tools/wxgame-bake.js --only=<屏 id>`）：`screen-bake` 的 rects 只画 `textIds` 里登记过、且**量到矩形**的 id，没登记的静默不画（「APK 有、小游戏没有」只有人眼能发现）。元素默认 `hidden`（如 `bsShield`）时烘焙量不到 ⇒ 要在该屏配置的 `open` 里先填内容 + `classList.add('show')`；`live:true` 的屏还要加 `forceReshoot:true` 才不会被「保留真跑版」跳过。底图在 `pkg/ui2/`（gitignore，不入库），坐标表 `screen-bake.js` 入库。

## 三 薇洛首屏（4 句 140 字＝上限）
定位：守在第一层的引路人——进来找过妹妹、上不去，于是等一个能走到顶的。
> 1 站住。我是薇洛，薇拉的姐姐。我进来找过她，上不去——就守在这儿，等一个能走到顶的。
> 2 碰之前先掂量，掂量不清就绕——**主塔的秤上有面镜子**，第十三个留下的。照一眼，怪的血、攻、防，全写着。
> 3 前面九十八个，上去了就没下来。你是第九十九个。
> 4 去吧。薇拉在上面。把她带出去——我只想她回来。

禁忌：①UI 术语 ②无指代概念 ③别解释机制 ④别自报「八十年」⑤不提灯 ⑥镜子只说「主塔的秤上」不报层号（现 10 金）⑦说清是「怪的」血攻防 ⑧别写金句 ⑨动词有依据 ⑩别编「为什么上不去」。加内容先删同量字。改这段同步 `tools/sister-check.html`。方法论：功能型 NPC 先定功能再定人物。

## 四 发布（交付＝APK + 微信小游戏；**网页版不再维护**）
- **12-11 15:3x 用户「不用维护网页版了」**：不再跑 `deploy-prep`/`sites_deploy`，回复里不放网页链接。线上停在 build `ec459f93ac`。
- **但 `publish/` 不能停同步**：`build-apk-web.js` 的取料口就是 `publish/`（还校验 build 与根 index.html 相等）⇒ **每次打 APK 前跑 `node tools/sync-publish.js`**。漏跑＝APK 跑旧代码。
- **APK 四步**：①`build/www`、`android/app/src/main/assets/public`、`android/capacitor-cordova-android-plugins` 先 Move-Item 到 `D:\lhui\_tm_apk_hold_backup\`（cap sync 遇已存在 public 会改名备份 ⇒ 包虚胖到 50M）②`node tools/build-apk-web.js` ③`npx.cmd cap sync android` ④`$env:JAVA_HOME='D://lhui//_android-toolchain//jdk21'; & android\gradlew.bat -p android assembleRelease --no-daemon '-Dorg.gradle.workers.max=1'`（**参数必须整串引号**）→ 拷 `dist/towermates-1.0.0.apk` → `node tools/apk-sync-check.js`。正常包 15.35M。
- **玩家可感知改动（js/css/资产/文案/数值/地图）两端同时落地**：APK 重打 + 小游戏 build/冒烟/上传。只做一端＝没做完；收尾核两端同源（`apk-sync-check` + bundle mtime）。
- **git 铁律**：同一 index 多会话共用 ⇒ 一律 `git commit <path> -m`，禁裸 commit/禁 `-a`；`git add publish/` 会卷走他人未跟踪资产。发版前逐文件比 HEAD。push 常被 `198.18.0.64:443` 掐断（代理），重试；不成就记 ahead 数留待下轮。

## 五 代码坑（动手前扫一眼）
- **动数值基准表后必须跑全量 `regress`（12-14）**：`code-test` 绿 ≠ 探针活——`ui-check.html` 的 Boss 战夹具写死「60/10/600」（12-11 数值），
  10:0x `FLOOR_DEF_REF` 重标把墨妖本层 atk 抬到 133，这一战打不完、`ui-test` 三项假红却连着三轮（11/12/13:0x 只跑 code-test+check）没人发现。
  **探针夹具里出现「与塔无关的绝对数」＝定时炸弹**，一律从 `monAt` 现推（攻=本层防+⌈血/8⌉ / 防=本层攻−1 / 血池=本层血）。
- **高频动作的界面刷新三禁（12-13）**：①禁每次都 `innerHTML=''` 整表重建（节点换掉＝按压反馈/滚动位置/字形缓存全废，用户读成「闪一下」）——按行 id 序列判结构，变了才重建，其余只贴变了的字块（`buildShopRow`/`patchShopRow`）；②禁在点击回调里 `void el.offsetWidth` 强制回流（整页重排＝「卡一下」），要重播动画就 rAF 隔一帧；③面板开着时别播顶栏那种「存档回执」小点动画。量具 `tools/_shop-buy-probe.js`（点击 sync 耗时／两帧延迟／childList 变更／longtask／货架读数 vs 引擎真值）。
- 他人未提交 ≠ 一律谨慎：零交集的长期静止改动按全力做（静止本身就是归属线索：真在改的会持续落盘）。
- **判据先问「量的是不是渲染分支」**：图鉴剪影近黑假红六轮 ⇒ 判据须与管线无关（alpha≥200 覆盖率）。
- 「某地点在第几层」只许一处源。**层号/进度号/层索引三种刻度别混**（12-12 又踩一次：`floorLabel` 吃进度号）。
- **指路的落点必须先过「现在走不走得到」（12-12）**：`Engine.walkReach()`＝挡路的怪**打得过**算通路、打不过当墙、只许往下换层；够不着就走 `stuck*TowerFar` 那版**不报层号**的台词。挑秤 `D.stallsInTower`→main `stallSpotInTower`；找掌柜 `D.nearestStall`+`shopWhere`（塔内层号，且不跨塔）。
- 自动放置会静默盖掉作者声明 ⇒ 生成后逐格复核 `put`/`at`/出入口；闸门读错对象比没有更坏（按标签取值带 `\b`）。
- 换模块级 `ctx` 必须 try/finally；主循环只调 `Renderer.drawSafe`；降级链 `hardenCtx`→`safeCell`→安全帧→`rescue`。删代码块会带走邻居（删方向键卷走战备罗盘 click）⇒ 静态钉只守「绑定那行在」，行为探针才抓「点了会不会变」。
- **换图后量具的通用坑**：写死层号/坐标的锚点失效 ⇒ 从地图现算；新图怪弱让承伤过不了门槛 ⇒ 血池压到白打 10 倍；`classList` 轮询漏「弹了又被收起」⇒ 钩子抓 show 瞬间；正式流程不弹战前面板 ⇒ 探针开 `__prepPanel`；断言钉死实现形式（三元写法）会假红 ⇒ 检查语义。
- headless 直截根页右裁 70px ⇒ 套 430 宽 iframe + 注入 `animation:none`；`git checkout`/`stash` 重写 CRLF ⇒ 按 `\n` 的正则假红。
- **变异测试复原用 `cp` 备份，禁 `git checkout -- <file>`**（会把未提交改动一起回退）；静态钉写在源码里的注释也会被 grep 命中（12-12 一条钉被自己的注释顶红）。
- 改 md 行内代码用 Edit（别用 `node -e`/双引号，反引号会被 bash 替换）；`{...null}` 展开成 `{}`（判 `!== null` 会漏）；跨模块数据契约不能只用字符串存在性断言。
- 主角识别：怪＝族色环，Boss＝红环，玩家＝脚下虚线金环 + 残影（`trail-check.js` 45px）。
- **承伤与血一律整数（12-11）**：`applyTakeMuls` 末尾 `Math.max(0, Math.round(v))`；`sanitizeSave` 里 `hp<=0 ⇒ over=true`；`fight()` 入口 `hp<=0` refuse。别再让 hp 落小数（sim 同步取整）。
- **地图是存档的一部分**（12-12 定）：`data.js` 里后加的砖，老档**看不见**（`sanitizeSave` 只核层数+尺寸）⇒ 末尾 `stampRelicTiles()` 按「那格还是空地 `.` + 这件没拿过」补 `J/v/j/O/S/Q/K`（快照图一起补）；拿过不留痕的（药水/宝石/钥匙/金币袋/`X` 行李堆）**一律不补**，补了就是白送。加新砖时先问：老档要不要也拿到？
- **`pickup()` 的拒绝分支必须带 `keep`**（12-13）：`tryMove` 只认 `if (!res.keep) setTile('.')` ⇒ 任何「读不懂/条件不满足」的返回若不带 `keep`，那一格砖会被**当场抹平**（`v` 盾谱后半犯过：一局内 42% 格挡永久不可得）。判据＝`check.js` 的「道具落点」（`D.items` 逐键数全图 map）+ `engine-test` §12b 的「走上去」（用现役 46 层快照，22 层夹具里根本没有 J/v）+ `code-test` 的「拒绝≠拿走」契约（扫 `pickup()` 全体分支：`good:false` 必带 `keep:true`、`keep` 只许用在拒绝分支、`D.items` 每种 type 都要有分支；`heart` 走 tryMove 的 `ch==='K'`，两处都接＝两份实现）。
- **找格子的量具不许写死范围**（12-12）：`engine-test` 的 `findTile` 曾写 1..9（11×11 老图四周是墙，看不出问题），13×13/9×15 新图里 J/v 落在边带 ⇒ **静默返回 null**。窗口一律＝当层 `map.length/row.length`。
- **盾「感觉没生效」先查怪是不是白打 0 伤**：`FLOOR_DEF_REF` 的 atk 下限只在锈塔生效，后半段过半层「零伤怪 ≥ 一半」。未修的既有问题，动它要连钥匙/路线重排。
- **sim 祭坛已照 data 走（12-12 02:0x 收口，别再写替身）**：池＝`D.altarPool` + 引擎同款过滤（非叠层/叠满出局），唯一写口子 `takeRelic`，选法固定优先级 `ALTAR_ORDER`，击杀金币补了 `relicCount('coin')`。旧替身（+3/+3、+80/级）让 11-24 后所有 sim 读数偏乐观过一次。**新纪律：sim 只答「这版能不能过」，不许拿差值外推**——1 处 X 卡灰塔 8 层、5 处就过，4 点攻防翻档，余量薄到单件遗物能改写结论。

## 五·五 「只有真机才有」的性能问题：取证先于动手（2026-12-14 定，用户追问「为什么来回修」）
- 首杀卡顿被修了四轮才承认：**桌面量具（Chrome headless + dpr3 + CPU×6）量不到真机那几秒**。用它做的每个排除结论（glow/hitFlash/升级卡/快照/音频/dpr）都是「在错的测量面上得出的正确但无关的答案」。
- 三条纪律：
  1. **不许拿闸门绿当缺陷收敛**：check/regress 只证明没弄坏别的，不证明这一条好了。
  2. **性能类改动必须有「同一证据」的前后对比**：设备侧 LoAF/长帧截图（`noteSlowFrame` 已内置，≥500ms 曝屏 9 秒）或同一量具同一参数。没证据只说「改了什么、还缺什么验证」，**禁止说「修好了」**。
  3. **一次只改一处**，改完立刻用同一证据复测；猜三处的改法无法归因。
- 措辞纪律：发布一致性（`apk-sync-check` / build 串同源）≠ 缺陷已修。发新版时不许用「最新包」暗示「已解决」。

## 六 遗留 / 待办
- sim 祭坛替身收口（中，含难度基线重测）｜`shot.html` 四个战前面板场景探针仍红（tangle/threat/stuck/vm）｜图鉴 10 只零出场怪无标记（低）｜`#colHint` 11px（低）｜小游戏零分享出口（中）｜APK 分享链接假域名（中）。
