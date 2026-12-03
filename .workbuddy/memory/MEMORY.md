# TowerMates 长期记忆

> 只留仍然管用的东西。每轮细节看 `.workbuddy/memory/YYYY-MM-DD.md`，这里只放「下次动手前必须先知道」的。

## 一、结构与地图（四塔 5/8/13/20 = 46 层）

- **塔**：锈 5 / 灰 8 / 钟 13 / 无名 20。四座塔**就是四章**（1–5 / 6–13 / 14–26 / 27–46），Boss 在 5 / 13 / 26 / 45，第四章 `rounds:4`（一章四响，四道锁各一次三选一）。`progressNo` 走前缀和。
- **地图语法 = 房间 + 声明式连接**：`tools/layouts.js` 每层 `rooms`（矩形，人设计）+ `links`（房间索引对，机器在最近点挖 1 格 L 形走廊）+ `pillars`。**房间是设计，走廊是琐事**——别再手写走廊坐标。`tools/plans.js` 用 `at:{k:[房间号]}` 放元素，只有「门卡在颈上」才 `put` 死坐标。`node tools/forge.js --emit --write` 直接改 `js/data.js`。
- **空间尺子**：`node tools/spatial-audit.js`（密度/绕行/支路/空地/死路/房间 + 空间分，60 及格；六版后均值 69.5，38/46 及格）。设计时用 `draft.js`（ASCII + 死路/割点）、`rooms-view.js`、`door-audit.js`（门是否真卡咽喉）。
- **两个必守坑**：① `links` 索引必须与 `rooms` 顺序对齐，写反会挖长走廊（forge 有 >5 格 throw）；② `autoPlace` 不许把怪放「袋的唯一出口」——玩家进支路出不来。
- **测试分家（别动摇）**：`engine-test` 跑 `tools/fixtures-legacy-world.js`（22 层旧世界快照）守引擎行为，里面 86 处坐标是旧地图复印件 ⇒ 按层号写的断言必假红，**统一按比例取样**；地图由 `check` / `gate-audit` / `map-smoke`（46 层真引擎冒烟）守。
- **隐藏门层坑**：`hiddenGate` 层（第 45 层）没有 `u` 砖，上楼砖由 `engine.js` 生成 ⇒ 凡「按砖找判据对象」的量具都要先问「这层有没有那种砖」，否则 null 被 `? … : true` 兜成通过。
- **立绘「吓人」三件套（2026-12-03 用户报「老头有点吓人」）**：①灯从下巴往上照 ②睁大眼直勾勾看镜头
  ③灰蓝尸色 + 老年斑。老者改成左上柔光 / 目光落在手里的灯 / 暖的正常老人肤色才过。
  「够老」不等于「像尸体」——老靠法令纹笑纹眼袋，不靠斑点与凹陷眼窝。
- **cg-post 会连带覆盖别人的立绘**（两次了，vera 两次中招）：它按 mtime 给每个 key 挑最新候选。
  任何一次 `node tools/cg-post.js` 之后必须 `git status assets/portraits/`，非本意的 webp 一律 checkout 回滚。
- **发版前必须 `git status`**（2026-12-03 踩到）：本工作区**有并发会话**在改标题页（main/story/title/view/css），
  sync-publish 会把他们未提交的半成品一起打进 publish/ 并发上线。先看、必要时 stash，再发。
- `deploy-prep.js in` 在目标目录已存在时**静默跳过**（只一行 `! 目标已存在`）⇒ 移出的美术目录会停在半残状态；
  遇到就手工 `cp -rn` 并回、逐文件核对后再清暂存目录。
- **立绘口径（2026-12-01）**：对白槽只有 84–108px，「全身/3-4 身」在小图里就是一件衣服。薇洛走 `PORTRAIT_BUST`
  （胸像，脸占上半幅），**薇拉不能一起改**——她的 3/4 身是用户点名要的过膝白丝。凡是「小图看不清脸」先怀疑取景，
  而不是反复压曝光（压了四版无效）。CSS 里的取景裁切（270% / 259%）是旧全身图的补丁，资产换成胸像后必须同时撤。
- **`covered()` 的 inmap 放行**：画面内小对话不打暗幕，棋盘还在玩家眼前 ⇒ 它必须继续绘帧。把对白层当全屏遮罩写进
  `FULL_OVERLAYS` 判据里，表现就是「整座塔静止、怪都不见」（用户报障的原文）。量法是 `tools/inmap-alive.html`。
- **刻度**：22 → 46，`map22to46` 按塔折算（1-3→1-3，4-6→6-8，7-9→14-16，10-22→27-39）。`view.js` 与 `challenge.js` 必须同表。
- **屏幕方向键 2026-12-03 整体移除**（用户定）：右下角那组可收起控件、`Settings.dpad`、CSS、`tools/dpad-check.html`、shot 的 dpad 场景全清；操作只剩点格子 / 滑动 + 键盘 WASD（键盘保留）。code-test 用三条断言守「它不会回来」。


## 一·五、标题页（2026-12-03 二版，build 2e96f7eade）

- **主视觉已换成一张无字底图**（用户选定 02「一线余烬」：雾中黑塔 + 塔门一线橙火）。CSS/SVG 那套
  天空/月蚀/山脊/断剑**已删**，别再往回加。竖屏 `assets/title/one-ember.jpg`（1536×2617）、
  宽屏 `assets/title/one-ember-wide.jpg`（2440×1296），`<picture media="(min-width:700px)">` 自动切换。
- 图片定位只有一条规则：`object-fit:cover; object-position:100% 50%`（右对齐保住塔，裁掉的左缘是雾不是内容）。
  窄屏 `<380px` 用 `108%` 再右收一点。**不要用 `height:100%; width:auto`**——320×480 这类宽高比大于图的屏，
  图会窄于容器，左右各留一条黑边。
- `js/title.js` 余烬已降到 7–22 粒（02 是克制方向），塔门那 5 粒大火星删了：图上的门火就是唯一光源。
- 结构＝world → panel（Logo/菜单/履历）→ chrome（齿轮）→ canvas；chrome 在 panel 之后
  只为 Tab 第一站是「开始游戏」。
- 设置入口：`#btnTitleCfg` 常驻齿轮 → `openCfg(true)`；`from-title` 隐藏「重来本层/重置」。顶栏 `btnCfg` 的监听器
  会把事件对象当第一参传进来，所以 `openCfg` 必须 `fromTitle === true` 严格判，否则局内设置也被当成标题页。
- 首屏预算：1→2（1 个开局动词 + 1 颗设置），返回首屏 5→6；`newplayer-check` F1b 只数 `[data-primary]`，
  F1c 另点名首局工具行 `hidden`。首局仍只有「开始游戏」一颗动词。
- **z 序坑**：`.overlay > .panel { position:relative; z-index:1 }` 在文件后段、与 `.title-screen .ts-panel`
  同特异性 ⇒ 后写的赢，正文列会落到前景断剑/岩石（z5）下面。标题面板必须写
  `.overlay.title-screen > .ts-panel`（0,3,0）才压得住。
- **渐变 Logo 的对比度坑**：`color:transparent + background-clip:text` 会让 contrast-check 把元素**自己的
  渐变背景**当底色，判成 1:1。现在 h1 用实色 `#f2d79a`，渐变放在 `::after`（伪元素不进文字树），
  老浏览器 `@supports not` 直接不显示伪元素。小字（brand/latin/kicker/build）alpha 已抬到 4.5+。
- 设置行高 39px 不是随意值：42px 时末行在面板 popIn 首帧（scale .975）会被裁成 27px，触控探针报
  「设置行 ≥200×38」；39px × 14 行让出 28px，另加 `openCfg` 时 `scrollTop=0`。

## 二、数值基准（改数值必须重跑并写明差多少）

- 基线（2026-12-01 21:2x 复核）：sim 全清 **50,481.8 承伤 / 真实终局 48.1% / Lv.19 / 击杀 446**（锈塔重排+抬怪后 +5.4%，
  塔一收尾从 70% 掉到 **42%**）；上一代 47,883.8 / 429 杀。旧记录见下行。
- 旧基线（2026-12-01 19:0x）：sim 全清 **47,883.8 承伤 / 真实终局 48.1% / Lv.19**（锈塔抬难度后 +4.4%，
  终局占比与击杀 429 一字未漂；上一代 45,859.8 是锈塔白送那版）；无遗物 59.4%、极限锁环 56.2%。50% 上下是能打的区间。
- 数值单源：誓约全在 `D.vows.<id>`（expMul/goldMul/takeMul/healPct/onLock）；**守誓之盾承伤 `D.relics.ward.takeMul`（0.88，22:0x 收口，引擎实战+预估+sim 三处同读）**。改数只改 `data.js`。
- 八誓约终局：mercy 44.2%（`healPct` 已 0.12→**0.06**，单源 `D.vows.mercy.healPct`；`sim.js` 曾自己抄一份 12%，改引擎不改它等于没改）/ nameless 47.8% / guard 44.2% / 无誓约 40.4%。
- **`sim --vow=` 不能当誓约难度对比**：路线按承伤贪心，各誓约走不同路线（击杀 173–194 不等）⇒ 会出现「更狠反而更好过」的假象。要对比必须锁路线。
- 塔一专属怪 t/i/z + 经验 ×4.5；塔四前段只放 D/E，狼人第 6 层起，4/5/6 号怪只作「可绕硬怪」。
- 红钥匙 6 对红门 6（**零余量**），必开 3 道（40/41/45），兜底＝回 38 层买；`TOWER_SHOP_IDS` 只有 potion/atk/def ⇒ **齿塔不卖红钥匙**（灰塔 10 / 钟塔 18 必须沉默）。**2026-12-02 复核：这张表此前是 6 钥 / 5 门**——钟塔第 5 层那扇红门被 vault 的金币袋盖掉了（见「代码坑」）；现在真门是 6/6，钟塔唯一一把红钥匙开它的宝库（400 金 + 圣水）。
- 货架分级判据是 `D.floorNo(f)`（塔内层号），**不是 `f+1`**；`sim.js` 有同一判据的第二份实现要同步。
- **层号双刻度（2026-12-02 收口）**：榜 / 挑战码 / 影子勇者存的是**总进度号 1–46**，HUD 写**塔内层号**。
  口径＝**整句说人话（塔名 + 塔内层号），窄列只留数**；换算只有 `D.floorLabel(进度号)` 一处（`view.js` 是纯模块，不许读 data）。
  `rivalVerdict(rec, mine, label)` 第三参可不传（老口径）——单测与老调用方不被牵动。死亡页 `codeHint` **故意**留进度号（同屏标题是 `depthText`）。

## 三、口径：全作用称呼，纸面不出现任何真名（2026-12-01 定）

- 老者（向导）/ 掌柜（商人）/ 守炉的 · 抄名的 · 打铁的 · 看钟的 · 刻碑的（五位工匠）。「守灯人」用户嫌怪，已弃用。
- 名墙＝「五道刻完的活计」；真结局角落那行是**一个没写完的名字**（念不出声）。
- 改口径要同步：`story.js` 说话人与台词、`view.js` 的 TRAIT_WHY/PREP_WHY/CODEX_CHARS/CODEX_BOSSES、`data.js` G 格与章节卡 title、`engine.js` 通关文案、`achievements.js`、`portraits.js` 两张映射表。
- 旧档兼容：`CHAR_ALIAS` 与立绘映射保留旧名（长明/秦权/裴炬/沈砚/顾铎/宋铭/守灯人）→ 新称呼。
- 薇拉/薇洛仍用名字（是主角不是路人）。

## 四、薇洛首屏（4 句 140 字，上限 5 句 200 字；4 句是当前上限）

她的定位：**守在第一层的引路人**（2026-12-01 用户拍板）。进来找过妹妹、打不了，于是守在这儿等一个打得过的。动机、功能、局限一句说完——不需要超自然束缚，也不需要战绩。

四句分工：她是谁＋为什么在这 / **怎么打＋镜子在哪** / 第九十九个 / 托付。现行四句：

1. 站住。我是薇洛，薇拉的姐姐。我进来找过她，上不去——就守在这儿，等一个能走到顶的。
2. 碰之前先掂量，掂量不清就绕——**第四层摊上有面镜子**，第十三个留下的。照一眼，怪的血、攻、防，全写着。
3. 前面九十八个，上去了就没下来。你是第九十九个。
4. 去吧。薇拉在上面。把她带出去——我只想她回来。

九条禁忌：①UI 术语（点格子/面板/方向键）②无指代概念（走对门）③**别解释塔的机制**——血/锁/续锁是第 20 层密档的事，第 1 层说就是替设定做旁白 ④别让她自己报「八十年」——会引出「你怎么不老」的硬伤 ⑤**不许提灯**——2026-12-01 用户否掉（「不要老是提灯了，感觉没什么意思」）⑥**教学句必须报镜子的层数**——「先看清它一口多少血」默认玩家有这个能力，其实那是「无名之镜」（掌柜货摊 100 金），锈塔的摊在第 4 层秤房左上角屋、不是必经路，不报层数玩家前十几层全在盲撞。⑦**镜子那句要说清是「怪的」血攻防**，只写「血、攻、防全写着」会读成在照玩家自己；关键指引用 `**…**`（对白走 `renderRich`，渲染成 strong）。⑧**别写金句**——每句都带破折号判词就成了审判者，不是姐姐；「我不数死人，我数还站着的」是典型作者腔，改成「前面九十八个，我一个都没留住」，有愧疚、没姿态。**她可以硬，但不能冷。** ⑨**每个动词都要有依据**（用户连着两轮「好奇怪呀」）：「打不了」把上塔偷换成打仗（她的困境在高度不在敌人）→「上不去」；「我一个都没留住」里的「留」没有依据（她是守门的不是看守，前九十八个是上去了没下来）→「上去了就没下来」；「打到第二层」这种战绩也是多余的。她跟玩家第一次见面，不会说「你们两个都别少」，关切只给妹妹：「我只想她回来」。话要少：加内容先删同量的字。改这段同步 `tools/sister-check.html` I 项判据（它从 `STORY.sisterTalk` 按内容匹配，不再靠点对话框翻页——新对白 UI 有「上一句/跳过」）。

**方法论（比这段文案更值钱）**：功能型 NPC 先定功能、再定人物。前六版一直在为「她为什么不能上去救妹妹」编超自然理由（血被锁扣住/备用的柴），越编越怪；「她打不过」本身就是最好的理由，还顺手把她的功能说清了。

**sister-check 两坑**：①清 localStorage 后必须再 `load` 一次（脏 profile 会把「她已让开」留在内存）；②B 项别写死地图形状，用「把她那格当墙后还到不到得了上楼」。

## 五、发布

- 对用户只给 `https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ`，**不带 `?v=`**。`index.html` 顶部内联脚本 `no-store` 拉 `version.json` 比 build → 不一致带 v 重载一次 → `replaceState` 摘参数。`tools/sync-publish.js` 生成 version.json（根 / publish / 镜像三份）。
- 流程：改 → 测 → `cp js/*.js publish/js/` 等 → sync-publish → 部署 → **线上核 build + 关键字符串**。
- **部署工具上传的是工作区，不是 HEAD**：发布前必须 `git status` 看有没有别人未提交的 js，必要时 `git stash push -- <文件>` 后再发、发完 `stash pop`。
- `sites_deploy` 报 `SITES_START_FAILED` / `SITES_UPLOAD_FAILED` 时先复查线上 build 与内容，别盲目重试。
- `git add publish/` 会卷走他人未跟踪资产 ⇒ 发布提交逐路径 add（`version.json` 根 + publish 两份要单独补）。

## 六、代码坑

- **「哪层有秤」只有 `D.stallFloors` 一处**（2026-12-03）：此前代码四份（`stallFloorInTower` / `renderShop` 的
  `firstStall` / `nearestShopFloor` / 红钥匙兜底各扫一遍地图）、文案十份手抄「去第 3 层找掌柜」——锈塔重排把秤房
  挪到第 4 层，十四条抄件里只改了一条。现在代码读 `D.stallFloors`、`code-test` 用它现算层号逐句核文案。
  **同族教训**：凡「某个地点在第几层」这种事实，先问「有几份抄件」，再改；顺手写过的指路句也算抄件。
- **自动放置会静默盖掉作者声明**（2026-12-02 抓到的硬伤）：`forge.js` 的 `addVaults` 直接 `g[y][x]='o'` 落金币，
  不看那格是不是作者 `put` 的红门 ⇒ 钟塔第 5 层的红门被吃掉，楼层卡照旧写「锁着红门」、红钥匙成了死资源，
  40 余轮没人发现（闸门只数「几把钥匙对几扇门」，不数「地图还在不在作者写的那格」）。
  **现在有两条守卫**：落物前先扫袋内空地（`freeIn`）+ 生成后逐格复核 `put`/`at`/出入口（被盖就 err）。三道自动放置是**素材**，作者声明是**设计**。
  同族教训：闸门读错对象比没有闸门更坏——`regress` 的 `pick('B')` 曾用 `\[B[^\]]*\]` 先撞上 `[B0 选塔]`，「立誓屏 ≤8」量了四个月的塔群面板（真实 9）。**按标签取值得带 `\b`。**
- **换模块级 `ctx` 必须 try/finally**（2026-12-01 用户报障「画面卡死 / 突然看不到主人公」）：`buildStatic` 的 `ctx = bgCanvas.getContext()` 曾漏在 try 外，静态层抛一次错就永久画在离屏层 ⇒ 可见画布停在上一帧、主角那一笔永远轮不到。修法：`ctx = prev` 进 finally + 素底兜底 + `drawSafe`（整帧崩了也画素底/主角/金环）。**主循环只许调 `Renderer.drawSafe`**，code-test 有 6 条契约钉着。
- **删代码块会带走邻居（2026-12-03）**：11:2x 移除屏幕方向键时，紧贴其后的**战备罗盘 click 处理被整段卷走**——
  按钮还在、点了没反应，上线起无人发现，因为那颗开关从未进过探针。现在 `shot.html?scene=autoprep` 真点一次 +
  `regress` 的 `okAutoPrep` + code-test 两条静态钉（行首锚定）三重守。同族：静态闸门只能守「绑定那行在」，
  「点了会不会变」只有行为探针能抓。
- **渲染降级链（2026-12-01 用户报「棋盘变暗格子」后立）**：`hardenCtx`（夹住渐变/弧线的非数负半径）→ `safeCell`（逐格兜底）→ 安全帧（跳过装饰层）→ `rescue`（复用静态层）。任何一层坏都不许让棋盘退成素底；`tools/render-smoke.js` 逐层冒烟（进 regress 的 okSmoke，`--url=` 可打线上）。
- 主角识别：怪是整圈族色环、Boss 是红环，玩家是**脚下虚线金环**（`drawHeroMark`，画在人物之后）+ 落脚残影（`heroTrail`，0.3 格/500ms/8 点）。残影有像素量具 `tools/trail-check.js`（同位置两拍差分，进 regress 的 okTrail，阈值 45px，实测 ~110）。
- **启动成本（2026-12-01 性能轮）**：小怪位图按 TILE 档位懒加载（`loadMinionTier`，deep 变体按层补），
  CG 预热在 `saveData`/2g/3g 下整轮跳过；请求 207→108。绘制本身 p50 0.4ms（`tools/perf-check.js`），
  浸泡看异常与堆（`tools/soak-check.js`）。这两个是量具，不进 regress 的合取。

- Windows python `io.open(...,'w')` 会写 CRLF，code-test 有按 `\n` 的正则 ⇒ 一律 `newline=''`。
- **headless 直截根页会被裁掉右边 70px**（2026-12-03 实测）：`--window-size=430,900` 在 Windows
  headless 下 `innerWidth` 实为 **500**（窗口最小宽），页面按 500 排版再裁成 430 输出 ⇒「换一座塔」只剩半个字、
  右上余额整块消失。凡「直接截 index.html」的验收都必须套 **430 宽 iframe**（shot.html 一直如此，
  所以历史截图没这病）。量尺寸同理：直接量的 `#vowOverlay` 宽 500 不是 430。
- **`git checkout` / `git stash` 会把工作区文件重写成 CRLF**（`core.autocrlf=true`，仓库里存的是 LF）⇒
  code-test 里 `function stageOf\(f\) \{\n\s+…` 这类按 `\n` 的正则立刻假红（12-01 实测一次红 2 条，
  误判成「另一会话半成品」，白折腾半小时）。跑闸门前先查行尾：`python -c "print(open('js/render.js','rb').read().count(b'\r\n'))"`，
  非 0 就整批转回 LF（`b.replace(b'\r\n', b'\n')` 写回，内容等价、git 不产生 diff）。
- **改 md 里的行内代码用 Edit 工具**，别用 `node -e` / 双引号（反引号会被 bash 命令替换，写坏文件）。
- 同一 try 里两条 `JSON.parse` 会互相顶掉；「初始化无条件落盘」是放大器（读失败 + 立刻写默认 = 坏档变永久损失）。
- code-test 有 1600 字符截取窗口，加字段会假红；`stripComments()` 用于防注释假绿。
- headless 截图：注入 `animation:none` + `transition:none`（虚拟时间会冻结在淡入第一帧）。
- 并行会话：改完**立即小步提交**，`git add` 逐文件，禁用 `git commit -a`。
- **`sites_deploy` 报 `SITES_UPLOAD_FAILED` 不等于没发上去**（2026-12-01 实测）：detail 是 `gzip invalid` / `tar Unexpected EOF`（工作区 302MB，`tools/art-test`+`out`+`masters` 占 182MB），但线上 build、index、js、assets 逐文件 curl 与本地字节一致。先带 sharecode cookie 核一遍再决定重试。
- **发版固定四步**（2026-12-01 起）：`node tools/sync-publish.js` → `node tools/deploy-prep.js out`（把上面三个美术目录 rename 到 `D:/lhui/_tm_deploy_hold`，179MB）→ 部署 → `node tools/deploy-prep.js in`。实测 302MB 报 tar EOF、125MB 一次成功。
- **自更新是三层，不是一层**（2026-12-03，用户报「朋友手机还是老游戏」）：服务器**不发 Cache-Control**（只有 Last-Modified），
  webview 会把 `index.html` 整页缓存住 ⇒ 写在这页里的自更新脚本可能永远不更新。现行：① 入口同步 XHR 对 `version.json`（带 v 重载，sessionStorage 防重）
  ② 重载后仍是旧页 → `no-store` 抓整页 HTML `document.open/write` 原地替换 ③ 根目录 `sw.js` 拦导航强制回源。
  另有设置面板「检查更新」手动口。`sw.js` 必须留在站点根（作用域），sync-publish 已负责复制到 publish 与镜像。

## 七、仍阻塞

微信切边界 / 包体重压 / 立绘三键 404 —— 都不是本项目内能解的。
