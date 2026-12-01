# TowerMates 长期记忆

> 只留仍然管用的东西。每轮细节看 `.workbuddy/memory/YYYY-MM-DD.md`，这里只放「下次动手前必须先知道」的。

## 一、结构与地图（四塔 5/8/13/20 = 46 层）

- **塔**：锈 5 / 灰 8 / 钟 13 / 无名 20。四座塔**就是四章**（1–5 / 6–13 / 14–26 / 27–46），Boss 在 5 / 13 / 26 / 45，第四章 `rounds:4`（一章四响，四道锁各一次三选一）。`progressNo` 走前缀和。
- **地图语法 = 房间 + 声明式连接**：`tools/layouts.js` 每层 `rooms`（矩形，人设计）+ `links`（房间索引对，机器在最近点挖 1 格 L 形走廊）+ `pillars`。**房间是设计，走廊是琐事**——别再手写走廊坐标。`tools/plans.js` 用 `at:{k:[房间号]}` 放元素，只有「门卡在颈上」才 `put` 死坐标。`node tools/forge.js --emit --write` 直接改 `js/data.js`。
- **空间尺子**：`node tools/spatial-audit.js`（密度/绕行/支路/空地/死路/房间 + 空间分，60 及格；六版后均值 69.5，38/46 及格）。设计时用 `draft.js`（ASCII + 死路/割点）、`rooms-view.js`、`door-audit.js`（门是否真卡咽喉）。
- **两个必守坑**：① `links` 索引必须与 `rooms` 顺序对齐，写反会挖长走廊（forge 有 >5 格 throw）；② `autoPlace` 不许把怪放「袋的唯一出口」——玩家进支路出不来。
- **测试分家（别动摇）**：`engine-test` 跑 `tools/fixtures-legacy-world.js`（22 层旧世界快照）守引擎行为，里面 86 处坐标是旧地图复印件 ⇒ 按层号写的断言必假红，**统一按比例取样**；地图由 `check` / `gate-audit` / `map-smoke`（46 层真引擎冒烟）守。
- **隐藏门层坑**：`hiddenGate` 层（第 45 层）没有 `u` 砖，上楼砖由 `engine.js` 生成 ⇒ 凡「按砖找判据对象」的量具都要先问「这层有没有那种砖」，否则 null 被 `? … : true` 兜成通过。
- **立绘口径（2026-12-01）**：对白槽只有 84–108px，「全身/3-4 身」在小图里就是一件衣服。薇洛走 `PORTRAIT_BUST`
  （胸像，脸占上半幅），**薇拉不能一起改**——她的 3/4 身是用户点名要的过膝白丝。凡是「小图看不清脸」先怀疑取景，
  而不是反复压曝光（压了四版无效）。CSS 里的取景裁切（270% / 259%）是旧全身图的补丁，资产换成胸像后必须同时撤。
- **`covered()` 的 inmap 放行**：画面内小对话不打暗幕，棋盘还在玩家眼前 ⇒ 它必须继续绘帧。把对白层当全屏遮罩写进
  `FULL_OVERLAYS` 判据里，表现就是「整座塔静止、怪都不见」（用户报障的原文）。量法是 `tools/inmap-alive.html`。
- **刻度**：22 → 46，`map22to46` 按塔折算（1-3→1-3，4-6→6-8，7-9→14-16，10-22→27-39）。`view.js` 与 `challenge.js` 必须同表。

## 二、数值基准（改数值必须重跑并写明差多少）

- 基线（2026-12-01 19:0x 复核）：sim 全清 **47,883.8 承伤 / 真实终局 48.1% / Lv.19**（锈塔抬难度后 +4.4%，
  终局占比与击杀 429 一字未漂；上一代 45,859.8 是锈塔白送那版）；无遗物 59.4%、极限锁环 56.2%。50% 上下是能打的区间。
- 八誓约终局：mercy 44.2%（`healPct` 已 0.12→**0.06**，单源 `D.vows.mercy.healPct`；`sim.js` 曾自己抄一份 12%，改引擎不改它等于没改）/ nameless 47.8% / guard 44.2% / 无誓约 40.4%。
- **`sim --vow=` 不能当誓约难度对比**：路线按承伤贪心，各誓约走不同路线（击杀 173–194 不等）⇒ 会出现「更狠反而更好过」的假象。要对比必须锁路线。
- 塔一专属怪 t/i/z + 经验 ×4.5；塔四前段只放 D/E，狼人第 6 层起，4/5/6 号怪只作「可绕硬怪」。
- 红钥匙 6 对红门 6（**零余量**），必开 3 道（40/41/45），兜底＝回 38 层买；`TOWER_SHOP_IDS` 只有 potion/atk/def ⇒ **齿塔不卖红钥匙**（灰塔 10 / 钟塔 18 必须沉默）。
- 货架分级判据是 `D.floorNo(f)`（塔内层号），**不是 `f+1`**；`sim.js` 有同一判据的第二份实现要同步。

## 三、口径：全作用称呼，纸面不出现任何真名（2026-12-01 定）

- 老者（向导）/ 掌柜（商人）/ 守炉的 · 抄名的 · 打铁的 · 看钟的 · 刻碑的（五位工匠）。「守灯人」用户嫌怪，已弃用。
- 名墙＝「五道刻完的活计」；真结局角落那行是**一个没写完的名字**（念不出声）。
- 改口径要同步：`story.js` 说话人与台词、`view.js` 的 TRAIT_WHY/PREP_WHY/CODEX_CHARS/CODEX_BOSSES、`data.js` G 格与章节卡 title、`engine.js` 通关文案、`achievements.js`、`portraits.js` 两张映射表。
- 旧档兼容：`CHAR_ALIAS` 与立绘映射保留旧名（长明/秦权/裴炬/沈砚/顾铎/宋铭/守灯人）→ 新称呼。
- 薇拉/薇洛仍用名字（是主角不是路人）。

## 四、薇洛首屏（4 句 157 字，上限 5 句 200 字；4 句是当前上限）

她的定位：**自己选择留下的引路人**（2026-12-01 用户拍板）。进来找过妹妹 → 打到第二层被打回来 → 守在门口等一个打得过的人。动机、功能、局限一句说完。

四句分工：她是谁＋为什么在这 / **怎么打＋镜子在哪** / 第九十九个 / 托付。

第 2 句现行版：「碰之前先掂量，掂量不清就绕——**第四层摊上有面镜子**，第十三个留下的。照一眼，血、攻、防全写着。」

七条禁忌：①UI 术语（点格子/面板/方向键）②无指代概念（走对门）③**别解释塔的机制**——血/锁/续锁是第 20 层密档的事，第 1 层说就是替设定做旁白 ④别让她自己报「八十年」——会引出「你怎么不老」的硬伤 ⑤**不许提灯**——2026-12-01 用户否掉（「不要老是提灯了，感觉没什么意思」），收尾用「别让我再送走一个」回收「送走九十八个」。⑥**教学句必须报镜子的层数**——「先看清它一口多少血」默认玩家有这个能力，其实那是「无名之镜」（掌柜货摊 100 金），锈塔的摊在第 4 层秤房左上角屋、不是必经路，不报层数玩家前十几层全在盲撞。⑦**镜子那句要写清「能看什么」并加粗**——「先看清它一口多少血」等于没说，得写「照一眼，血、攻、防全写着」，关键指引用 `**…**`（对白走 `renderRich`，会渲染成 strong）。话要少：加内容先删同量的字。改这段同步 `tools/sister-check.html` I 项判据（它从 `STORY.sisterTalk` 按内容匹配，不再靠点对话框翻页——新对白 UI 有「上一句/跳过」）。

**方法论（比这段文案更值钱）**：功能型 NPC 先定功能、再定人物。前六版一直在为「她为什么不能上去救妹妹」编超自然理由（血被锁扣住/备用的柴），越编越怪；「她打不过」本身就是最好的理由，还顺手把她的功能说清了。

**sister-check 两坑**：①清 localStorage 后必须再 `load` 一次（脏 profile 会把「她已让开」留在内存）；②B 项别写死地图形状，用「把她那格当墙后还到不到得了上楼」。

## 五、发布

- 对用户只给 `https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ`，**不带 `?v=`**。`index.html` 顶部内联脚本 `no-store` 拉 `version.json` 比 build → 不一致带 v 重载一次 → `replaceState` 摘参数。`tools/sync-publish.js` 生成 version.json（根 / publish / 镜像三份）。
- 流程：改 → 测 → `cp js/*.js publish/js/` 等 → sync-publish → 部署 → **线上核 build + 关键字符串**。
- **部署工具上传的是工作区，不是 HEAD**：发布前必须 `git status` 看有没有别人未提交的 js，必要时 `git stash push -- <文件>` 后再发、发完 `stash pop`。
- `sites_deploy` 报 `SITES_START_FAILED` / `SITES_UPLOAD_FAILED` 时先复查线上 build 与内容，别盲目重试。
- `git add publish/` 会卷走他人未跟踪资产 ⇒ 发布提交逐路径 add（`version.json` 根 + publish 两份要单独补）。

## 六、代码坑

- **换模块级 `ctx` 必须 try/finally**（2026-12-01 用户报障「画面卡死 / 突然看不到主人公」）：`buildStatic` 的 `ctx = bgCanvas.getContext()` 曾漏在 try 外，静态层抛一次错就永久画在离屏层 ⇒ 可见画布停在上一帧、主角那一笔永远轮不到。修法：`ctx = prev` 进 finally + 素底兜底 + `drawSafe`（整帧崩了也画素底/主角/金环）。**主循环只许调 `Renderer.drawSafe`**，code-test 有 6 条契约钉着。
- 主角识别：怪是整圈族色环、Boss 是红环，玩家是**脚下虚线金环**（`drawHeroMark`，画在人物之后）。

- Windows python `io.open(...,'w')` 会写 CRLF，code-test 有按 `\n` 的正则 ⇒ 一律 `newline=''`。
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

## 七、仍阻塞

微信切边界 / 包体重压 / 立绘三键 404 —— 都不是本项目内能解的。
