# TowerMates 长期记忆

> 动手前必读；逐轮细节看 `.workbuddy/memory/YYYY-MM-DD.md`（权威账本）+ `PROGRESS.md`。2026-12-14 17:0x 瘦身（曾三次涨到 19–20KB 被注入截断）。

## 〇 设计公理（用户定）
- 快乐＝**自己能算出来**：打之前算出会怎样、然后真的那样。赢＝算对了，不是运气好。
- 数值可心算：小整数加减；禁百分比减伤／隐藏系数／随层膨胀小数。
- 信息要付代价：镜子（主塔的秤上，10 金）给血攻防；战备面板给预估；`solid` 防过攻即零伤。
- 只能试错／查攻略＝错。新功能先问：会不会替玩家算掉他该算的那步？会→去掉或做成「他算完能验证」。
- **禁劝告式空话**（12-13 用户：「掂量不清就绕」这种别说）：只喊小心、不给数字／手段＝占掉他算账那几秒。删前问「删了玩家少什么」。同一句常有副本（`S.hints.X` 与 `S.coach.tips.X`），改一必改二；code-test 有「劝告句墓碑」钉。

## 一 地图与数值（12-08 起＝经典 MT 46 层）
- 塔：锈 5 / 灰 8 / 钟 13 / 无名 20；章 1–5 / 6–13 / 14–26 / 27–46；Boss 5/13/26/45；`progressNo` 前缀和。
- **`floorLabel(p)` 吃进度号（1–46）**，`floorNo(i)` 才是塔内层号。HUD 写塔内层号。
- **地图真源＝`js/data.js`**。`tools/classic-import.js` 是 12-08 一次性导入器，**不产 `O/S/Q/X/K`** ⇒ 跑 `--write` 会冲掉遗物砖与钥匙裁剪，永不再走。
- 经典语义：门挡路、怪守宝，绕怪是正解。`gauntlet.js` 判据＝平均必打≥2 + 门阵层豁免（2.82 / 零必经 0/45）。
- **直达禁令（12-19）+ 必经下限（12-21）**：`check.js` 把墙/怪/黄红门全封后入口仍能到 `u` 即红；另 0-1 BFS（门免费）要求非 Boss/非空堂层最少 2 只挡路怪、Boss 层至少碰 Boss（hiddenGate 豁免）。12-21 翻修 22 层（便宜路上补怪/堵旁路；移走当墙的怪会开新旁路，每轮须复算）：平均必打 2.82→4.00，除锈塔 2 层(2)/Boss 层 13(门+ Boss)/15 空堂外，普通层最少必打 ≥3。15 空堂（红门改开 + 外圈黄门 + 2 钥匙）与 43 层**残厅**（9 怪/必打 3/两扇黄门锁力量宝石）维持。`FLOOR_DEF_REF` 12-19 重标（灰塔前段 +2）。
- 怪血铁律：`hp`＝回合数 ×（`atk − def`）；怪防 `min(atk−10, 0.55×atk)`，防过玩家攻＝死局。
- 升级 +1 攻／每 2 级 +1 防／每级 +3 生命；宝石 +2、剑盾 +1、药水随时能喝能买。
- **血无上限（12-11 拍板）**：`maxHp` 只是血条参考值，不封顶不跟随 hp；换塔血随身；「生命上限 ±N」→「生命 ±N」（`effect.hp`）。副作用：终局血 ~4300（原 178），药水总量与难度基准失效，收口待定。动数先跑 `sim` + `route-audit`。
- **进塔血量只做下限（12-21 用户「每次切换层数血越切越多」）**：`enterTower`/`devJump` 的印记生命加成**不加在当前血上**（旧写法 `Math.max(hp,start.hp)+b.maxHp` 让退出重进同一座塔每次白拿 +16；现为 `Math.max(1,hp,start.hp+b.maxHp)`）。
- 数值单源 `js/data.js`：誓约 `D.vows.<id>`、盾 `D.relics.ward.takeMul`（0.88，引擎/预估/sim 同读）；货架分级 `D.floorNo(f)`。
- **每台秤一张货单**：`D.stallGoods['塔id:塔内层号']` + `D.stallSign` + `D.stallKeyOf(fi)`；engine/sim `shopStock` 同读，过 minFloor + 矮塔白名单（9 样，无 rkey/heartshard）。「按最近摊指路」一律传 need（`stallInTower(fi,'atk'|'def'|'tactic'|'blockbook')`）。check 量五件事（每摊有单／同塔不重复／id 错或超 minFloor 报红／每件货至少上过一架／罗盘与盾谱同摊）。
- **商店精简 + 器阁（12-21）**：普通摊 21→9 台（锈2/5 · 灰6/8 · 钟2/11 · 无名3/11/20）；无名塔第 7 层 回环(6,5) `<` 器阁卖 6 件 once 神器（`D.artifactGoods/artifactSign`，flags `art_*`，换塔清；普通秤/行商秤一律排除 artifact）。含 `art_moveshop` 行商秤：买下/进层时 `deployPortableShop` 在楼梯旁选非割点 `.` 放 `>`（`portableShop` 记位置、离开回收，底图永不出现 `>`）；`<`/`>` 与 `M` 同走 `isShopTile`，踩砖返回 `shopMode` art/mobile/stall；老档迁移在 `stampRelicTiles`（补 `<`、抹无货单层的旧 `M`）。无摊层 `shopStock` 兜底沿本塔最近摊（别回全量 `D.shop`，pace 商店预算 ≤7 会爆）。
- 升级反馈 `Renderer.levelUpFx(tx,ty,{lv,rows})`（两端同一套，3.8 秒）；`addFloat(...,life)` 第 6 参延长。卡底 0.96 近实底 + 金边。
- **遗物叠层封顶由效果推**：`D.relicLayerMax(id)`（`1−步长×层 ≤ 下限`，1e-9 哨兵）＝盾 5 / 账本 3 / 其余 0，**不另立 cap**；叠满不进 `altarChoices`、点名也拒；卡面 `View.altarModel().tag` 单点出 `已 2/3 层`。
- **行李堆 X 全 5 处**：锈 4 层(7,1) / 灰 5 层(7,11) / 钟 8 层(9,2) / 无名 11 层(原)+13 层(11,4)；全在壁龛、不在 n→u 主路。**祭坛恒三选一**。check 钉「每塔≥1、全图≥5」（经典图无 X，照搬时整批丢过）。
- `sim --vow=` 不能当难度对比（路线不同）⇒ 锁路线。钥匙：黄 186/红 13 对黄 235/红 25；**换塔＝钥匙重置**；check 判 keys≥doors×0.5。裁剪 `tools/trim-keys.js`。
- 隐藏门层（无名 19）：无 `u` 砖，打完 U 后 `engine.revealCore` 在 `gate` 落点生成窄梯，sim 也认。
- 称呼：**精灵**（原老者）/掌柜/守炉的·抄名的·打铁的·看钟的·刻碑的；名墙＝五道刻完的活计。精灵＝可见+跟随+指点+**无战力**（讲怪血攻防的设定依据）；键名 `sister*`/`weiluo`/`ELDER_*` 不改。对白框：立绘槽 145 / 框 149（320 档 95×119 / 131）——**不许 stretch**。开局书 j@(11,10)。

## 一·五 立绘 / 场景 / 标题
- **画风＝赛璐璐扁平矢量 + 厚涂 Boss**（12-11 15:47 用户「像素风不如之前」⇒ 12-08 像素化整轮撤销）。
  - 小怪/主角/长公主/精灵：`minion-vector.js`（族色+FLUX 扁平矢量，品红底）→ `minion-bake.js`（128/64/32 + deep）。**名字用字符给源图、码点出 webp**。薇拉图标 12-19 二版 chibi（20261291）→ **12-21 三版 chibi 含泪不笑（20261292，`VERA_STYLE`/`VERA_NEG` 单独一套童话色+禁微笑）**：大金冠、亮金长发、象牙裙、深红大蝴蝶结、委屈脸；`VERA_deep_*` 不加载已删，`wxgame-img-convert` 的改名表是并集、删源后要手清 stale 条目。
  - Boss：`boss-cg.js` → `boss-bake.py` 厚涂 webp（链式容差 BFS 抠底，**alpha 域 0..255**）。
  - 地形/道具：`render.js` 渐变砖面 + 描边墙 + emoji。`pxBegin/pxFill/pxBlit/ITEM_SPRITES` 已删别加回。
  - **地板不许撒点（12-13）**：散点一律被读成脏东西 ⇒ 锈塔 `motif:'none'`，磨损点已删；地纹只许成「结构」（灰塔铁栅、钟面、主塔刻痕）。查「这粒小点是什么」先量色相尺寸再回代码。
  - 撤画风标准做法：回退到引入提交前一版（地形 `46b2b46^`、位图 `157df21^`），排除期间换过人的文件。
  - 换图必查 `wxgame-img-convert.js` 的 `JOBS` + CG 重装箱后的 cg1/cg2 孤儿；核具 `tools/wxgame-assets-sync.js` 必须 0 漏转。
- 对白槽 84–108px ⇒ 薇洛用 `PORTRAIT_BUST` 胸像；**薇拉不能改**（点名 3/4 身过膝白丝）。「小图看不清脸」先怀疑取景。「吓人」三件套：灯自下巴上打／睁大眼盯镜头／灰蓝尸色。
- `cg-post` 会连带覆盖别人立绘 ⇒ 跑完必 `git status assets/portraits/`，非本意 webp 一律 checkout。系统 python 无 PIL ⇒ `CG_PYTHON=<管线venv python>`。**deploy-prep 清暂存区前必核工作区文件已归位**（12-08 误删 231 张出图）。
- **小局部修复（手/脸 <64px）禁全图重绘** ⇒ 换构图让问题部位不露；闭源模型带原图必整图重画 + 水印（右下三段镜像 patch），提示词写死 no wings。
- **锁景判据必须 `!== undefined`**（12-04 全站 CG 黑屏真凶）。19 场景只有 CG 无矢量底图 ⇒ 垫 `backdrops.js` 的 `UNDER`，`bd-wait` 期间 opacity .42。
- Boss 图标 `boss-cg.js`→`boss-bake.js`（抠黑底→提亮 1.42→192²）；`covered()` inmap 放行。
- 标题底图竖 `one-ember.jpg` + 宽 `one-ember-wide.jpg`，`object-fit:cover; object-position:100% 50%`（`<380px` 108%）；**不要 `height:100%;width:auto`**。首屏「再生魔塔」／「塔里的事，没有一件是它看起来的样子。」／「开始游戏」。主视觉带 `?v=`；Logo 实色 `#f2d79a` + `::after`；设置行高 39px；屏幕方向键已移除（点格+滑动+WASD）。

## 二 wxgame（微信小游戏）
- 不是 H5 套壳：DOM shim 跑 21 个 H5 源文件，**CSS 全不生效** ⇒ 改 H5 界面必须同步改 `main-entry.js` 的 paint（三屏 + 16 屏浮层靠 `screens.js`）。
- **画布版「有元素」≠「画出来了」**：`$()` 惰性补元素、`remove()` 不摘注册表 ⇒「判在不在」的断言全失真，按内容判。
- 验收 `node wechat/ci/smoke-game.js` + `node tools/wxgame-shot.js`；发版 build.js → 冒烟 → upload-game.js → preview.js。版本号单源 `wechat/wxgame/version.json`。
- **换资产必须全链**：`src/build.js` 只重打 bundle，**CG/立绘靠 `wxgame-img-convert.js` 落盘**——bundle 重了不等于图换了（踩过 3 次）。核具 `wxgame-assets-sync.js`（同名 basename × 全副本比 mtime，差 >60s 红，退出码 1）。
- 包内只认相对路径、`Image` 用 `wx.createImage()`、剥 `?v=`；主包 4MB（分包 `pkg/*` 不计）。**只许一个绘制循环**。`bundle.js` 只装 `js/*.js`，`main-entry.js` 由 `game.js` 直接 require ⇒ 画布逻辑必须真上传才生效。
- **给某屏加/改元素必须重烘那屏**（`wxgame-bake.js --only=<屏 id>`）：rects 只画 `textIds` 登记过且量到矩形的 id，没登记静默不画。默认 `hidden` 的元素量不到 ⇒ 该屏 `open` 里先填内容 + `add('show')`；`live:true` 的屏加 `forceReshoot:true`。底图 `pkg/ui2/`（gitignore），坐标表 `screen-bake.js` 入库。
- 画布折行单源 `src/text-wrap.js`（含两张禁则表，行尾禁则含破折号/省略号两码位）；H5 用 CSS 折行，画布侧曾五份各写一遍。

## 三 薇洛首屏（4 句 140 字＝上限）
定位：守在第一层的引路人——进来找过妹妹、上不去，于是等一个能走到顶的。
> 1 站住。我是薇洛，薇拉的姐姐。我进来找过她，上不去——就守在这儿，等一个能走到顶的。
> 2 碰之前先掂量，掂量不清就绕——**主塔的秤上有面镜子**，第十三个留下的。照一眼，怪的血、攻、防，全写着。
> 3 前面九十八个，上去了就没下来。你是第九十九个。
> 4 去吧。薇拉在上面。把她带出去——我只想她回来。

禁忌：①UI 术语 ②无指代概念 ③别解释机制 ④别自报「八十年」⑤不提灯 ⑥镜子只说「主塔的秤上」不报层号（现 10 金）⑦说清是「怪的」血攻防 ⑧别写金句 ⑨动词有依据 ⑩别编「为什么上不去」。加内容先删同量字。改这段同步 `tools/sister-check.html`。方法论：功能型 NPC 先定功能再定人物。

## 四 发布（交付＝APK + 微信小游戏；**网页版不再维护**）
- 12-11 15:3x 用户「不用维护网页版了」：不跑 `deploy-prep`/`sites_deploy`，回复不放网页链接。线上停在 `ec459f93ac`。
- **但 `publish/` 不能停同步**：`build-apk-web.js` 的取料口就是它 ⇒ **每次打 APK 前跑 `node tools/sync-publish.js`**。漏跑＝APK 跑旧代码。
- **APK 四步**：①`build/www`、`android/app/src/main/assets/public`、`android/capacitor-cordova-android-plugins` 先 Move-Item 去 `D:\lhui\_tm_apk_hold_backup\`（否则 cap sync 改名备份，包虚胖 50M）②`node tools/build-apk-web.js` ③`npx.cmd cap sync android` ④`$env:JAVA_HOME='D://lhui//_android-toolchain//jdk21'; & android\gradlew.bat -p android assembleRelease --no-daemon '-Dorg.gradle.workers.max=1'`（**参数整串引号**）→ 拷 `dist/towermates-x.y.z-<build8>.apk` → `node tools/apk-sync-check.js`。
- **玩家可感知改动（js/css/资产/文案/数值/地图）两端同时落地**：APK 重打 + 小游戏 build/冒烟/上传。只做一端＝没做完。
- **git 铁律**：多会话共用 index ⇒ 一律 `git commit -m msg -- <paths>`（`-m` 必须在 `--` 前，否则被当路径）；禁裸 commit／禁 `-a`；`git add publish/` 会卷走他人未跟踪资产。push 常被 `198.18.0.64:443` 掐断，重试；不成就记 ahead 留待下轮。
- 飞书发 APK：`cd dist && lark-cli im +messages-send --user-id ou_010a…b364 --file ./<apk> --as bot`（`--file` 只收 cwd 相对路径）。**12-21 起每次版本推进（新 APK/小游戏版）出包并推远端后自动飞书发用户自己（版本说明 markdown + APK 文件，不等开口；小游戏上传失败也照发并在说明里写清未上线）；全量口径见用户级 MEMORY.md「版本推进必发飞书」**。

## 五 代码坑（动手前扫一眼）
- **动数值基准表后必须跑全量 `regress`（12-14）**：`code-test` 绿 ≠ 探针活——`ui-check.html` 的 Boss 夹具写死「60/10/600」，`FLOOR_DEF_REF` 重标后那一战打不完，`ui-test` 三项假红连着三轮没人发现。**夹具里「与塔无关的绝对数」＝定时炸弹**，一律从 `monAt` 现推（攻=本层防+⌈血/8⌉ / 防=本层攻−1 / 血池=本层血）。
- **给某屏加闸门前先查「它被拍过没有」（12-14 20:0x）**：`grep "scene=" tools/shot.html` + `regress` 的 SCENES/EXPECT。零截图的屏＝零证据，里面的错能活很久——提示重看簿从建屏起没人拍过，`{compass}` 占位符原样印在玩家眼前直到第一次出图。加闸门只需一个 scene + 一条 EXPECT。
- **高频界面刷新三禁（12-13）**：①禁每次 `innerHTML=''` 整表重建（节点换掉＝按压反馈/滚动位/字形缓存全废，读成「闪一下」）——按行 id 序列判结构，变了才重建（`buildShopRow`/`patchShopRow`）；②禁在点击回调里 `void offsetWidth` 强制回流（重播动画用 rAF 隔一帧）；③面板开着时别播顶栏「存档回执」小点。量具 `tools/_shop-buy-probe.js`。
- 他人未提交 ≠ 一律谨慎：**零交集的长期静止改动按全力做**（静止即归属线索，真在改的会持续落盘）。
- **判据先问「量的是不是渲染分支」**：图鉴剪影近黑假红六轮 ⇒ 判据须与管线无关（alpha≥200 覆盖率，判带 8–70）。
- 「某地点在第几层」只许一处源。**层号／进度号／层索引三种刻度别混**。
- **指路落点先过「现在走不走得到」（12-12）**：`Engine.walkReach()`＝挡路怪打得过算通路、打不过当墙、只许往下换层；够不着走 `stuck*TowerFar` 那版**不报层号**的台词。挑秤 `D.stallsInTower`→`stallSpotInTower`；找掌柜 `D.nearestStall`+`shopWhere`（塔内层号，不跨塔）。
- 自动放置会静默盖掉作者声明 ⇒ 生成后逐格复核；闸门读错对象比没有更坏（按标签取值带 `\b`）。
- 换模块级 `ctx` 必须 try/finally；主循环只调 `Renderer.drawSafe`；降级链 `hardenCtx`→`safeCell`→安全帧→`rescue`。删代码块会带走邻居（删方向键卷走战备罗盘 click）⇒ 静态钉只守「绑定那行在」，行为探针才抓「点了会不会变」。
- **换图后量具通用坑**：写死层号/坐标的锚点失效 ⇒ 从地图现算；新图怪弱让承伤过不了门槛 ⇒ 血池压到白打 10 倍；`classList` 轮询漏「弹了又被收起」⇒ 钩子抓 show 瞬间；正式流程不弹战前面板 ⇒ 探针开 `__prepPanel`；断言钉死实现形式会假红 ⇒ 检查语义。
- headless 直截根页右裁 70px ⇒ 套 430 宽 iframe + 注入 `animation:none`；`git checkout`/`stash` 重写 CRLF ⇒ 按 `\n` 的正则假红。
- **变异测试复原用 `cp` 备份，禁 `git checkout -- <file>`**（会把未提交改动一起回退）；静态钉写在源码注释里也会被 grep 命中。
- 改 md 行内代码用 Edit（`node -e`/双引号里反引号会被 bash 替换）；`{...null}` 展开成 `{}`（判 `!== null` 会漏）；跨模块数据契约不能只用字符串存在性断言。
- 主角识别：怪＝族色环，Boss＝红环，玩家＝脚下虚线金环 + 残影（`trail-check.js` 45px）。
- **承伤与血一律整数**：`applyTakeMuls` 末尾 `Math.max(0,Math.round(v))`；`sanitizeSave` 里 `hp<=0 ⇒ over=true`；`fight()` 入口 refuse。显示侧 12 处裸插真值已改 `hpInt`。
- **地图是存档的一部分**：`data.js` 后加的砖老档看不见 ⇒ 末尾 `stampRelicTiles()` 按「那格还是空地 + 这件没拿过」补 `J/v/j/O/S/Q/K`（快照一起补）；不留痕的（药水/宝石/钥匙/金币袋/`X`）**一律不补**。加新砖先问：老档要不要也拿到？
- **`pickup()` 拒绝分支必须带 `keep`**：`tryMove` 只认 `if (!res.keep) setTile('.')` ⇒ 不带 `keep` 的返回会把那格砖当场抹平（`v` 盾谱犯过，42% 格挡永久不可得）。判据＝check「道具落点」+ engine-test §12b「走上去」+ code-test「拒绝≠拿走」契约（`D.items` 每种 type 都要有分支；`heart` 走 `ch==='K'`，两处都接＝两份实现）。
- **找格子的量具不许写死范围**：`findTile` 曾写 1..9，13×13/9×15 新图里边带砖静默返回 null。窗口一律＝当层 `map.length/row.length`。
- **盾「感觉没生效」先查怪是不是白打 0 伤**：`FLOOR_DEF_REF` 的 atk 下限只在锈塔生效，后半段过半层「零伤怪 ≥ 一半」。
- **sim 祭坛已照 data 走（12-12 收口，别写替身）**：池＝`D.altarPool` + 引擎同款过滤，唯一写口 `takeRelic`，选法固定 `ALTAR_ORDER`，金币补 `relicCount('coin')`。**sim 只答「这版能不能过」，不许拿差值外推**。
- **注释承诺的事要用闸门钉住**（12-14：注释写「没买镜子写 ??」，实现压根没判）。凡「注释里写的行为」都要一条 ok()。

## 五·五 真机性能：取证先于动手（2026-12-14 定）
- 首杀卡顿修了四轮才承认：**桌面量具（headless + dpr3 + CPU×6）量不到真机那几秒**，用它做的排除（glow/hitFlash/升级卡/快照/音频/dpr）全是「在错的测量面上得出的正确但无关的答案」。
- 三条纪律：①**不许拿闸门绿当缺陷收敛**（只证明没弄坏别的）；②性能改动必须有「同一证据」前后对比（设备侧 LoAF / `noteSlowFrame` 曝屏），没证据只说「改了什么、还缺什么验证」，**禁说「修好了」**；③一次只改一处，改完立刻同证据复测。
- 措辞纪律：发布一致性（`apk-sync-check` / build 串同源）≠ 缺陷已修，不许用「最新包」暗示「已解决」。

## 六 遗留 / 待办
- 攻/防数值重立、社交两刻度、回血百分比底数、层卡 tip 免费报数值（镜子的第四出口）——均**待拍板**。
- `shot.html` 四个战前面板场景探针仍红（tangle/threat/stuck/vm）｜图鉴 10 只零出场怪无标记（低）｜`#colHint` 11px（低）｜小游戏零分享出口（中）｜APK 分享链接假域名（中）｜道具数（瓶/颗/枚）进闸门（低，「各」是歧义语法要先定口径）。
