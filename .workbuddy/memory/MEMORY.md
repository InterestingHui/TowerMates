# TowerMates 长期记忆

## 当前结构：四塔 5/8/13/20，共 46 层（2026-11-30 六版地图，build 246cb7523c，已上线）
- **塔**：锈 5 / 灰 8 / 钟 13 / 无名 20。`progressNo` 走前缀和（原来写死 `(order-1)*3`）；`chapters` = 四座塔（1–5 / 6–13 / 14–26 / 27–46）；第四章 `rounds:4`（一章四响，四道锁各一次三选一）。
- **地图（六版，2026-11-30）**：46 层全部重做，语法是「**房间 + 声明式连接**」——`tools/layouts.js` 每层一组 `rooms`（矩形，人设计）+ `links`（房间索引对，机器在最近点之间挖 1 格 L 形走廊）+ `pillars`（大厅里的柱）。**房间是设计，走廊是琐事**，别再手写走廊坐标。`tools/plans.js` 46 张设计卡用 `at: {k:[房间号]}` 放元素（取房间中心），只有「门卡在颈上」才用 `put` 写死坐标。`node tools/forge.js --emit --write` 直接改 js/data.js。
- **空间尺子**：`node tools/spatial-audit.js` 出 46 层的密度/绕行/支路/空地/死路/房间六个数 + 空间分（60 及格）。六版把均值 11 → 69.5（38/46 及格），密度 0.66→0.51、房间 2.8→5.1、空地 22→10。设计时用 `tools/draft.js`（看 ASCII+死路/割点）、`tools/rooms-view.js`（房间索引）、`tools/door-audit.js`（门是否真卡咽喉）。
- **两个必须守的坑**：① `links` 的数字索引必须和 `rooms` 顺序对得上，写反了会在半张图上挖长走廊（forge 有距离守卫，>5 格直接 throw）；② `autoPlace` 不许把怪放在「袋的唯一出口」上——玩家进支路会出不来（sim 会读成「到不了上楼」）。
- **测试分家**：`engine-test` 跑 `tools/fixtures-legacy-world.js`（22 层旧世界快照）守引擎行为；地图由 `check` / `gate-audit` / `map-smoke`（46 层真引擎冒烟）守。这个分法别动摇——engine-test 里 86 处坐标是旧地图的复印件。
- **薇洛首屏文案（2026-12-01 五轮打磨定稿，5 句 198 字，上限 200 ⇒ 只剩 2 字余量）**：「我进来找她，就没再出去过——塔要的是我的血，不是我。往上三步，我就跪了。」五条禁忌：① UI 术语（点格子/面板/方向键）；② 无指代概念（走对门）；③ 同段混两套意象（柴 vs 灯）；④ **她怎么进来的必须有一句**（序章只说公主被抓，玩家不知道姐姐也在塔里）；⑤ 别写「血在锁里/少一分」——活人说「血在锁里」是装罐头的画面，而「少一分」在玩家语言里＝掉 1 点 HP。改这段要同步 `tools/sister-check.html` 的 I 项判据。
- **sister-check 两个坑**：① 清 localStorage 后必须再 `load` 一次——脏 chrome profile 会把上次「她已让开」的状态留在内存（(5,7)='.'），B/C/D 一次红一次绿；② B 项别写死地图形状（原 11×11 的 y 范围），用「把她那格当墙后还到不到得了上楼」。
- **数值**：塔一专属怪 t/i/z + 经验 ×4.5；塔四前段只放 D/E，狼人第 6 层起，4/5/6 号怪只作「可绕硬怪」。六版地图后 sim 全清 39166 承伤 / **终局 40.4%** / Lv.19（无遗物 59.4%、极限锁环 56.2%）——比四版的 62.6% 紧，50% 上下是能打的区间。
- **刻度**：22 → 46，`map22to46` 按塔折算（1-3→1-3，4-6→6-8，7-9→14-16，10-22→27-39）。view.js 与 challenge.js 必须同表。
- **坑**：Windows 上 python `io.open(..., 'w')` 会把 LF 写成 CRLF，code-test 有正则按 `\n` 匹配源码 ⇒ 改 js 一律 `newline=''`。regress 的「避战流 S 档」已改成报告（20 层主塔下不是承诺路线）。

## 候选四项：面板场景/锁芯锁环/战前记忆/族色变体（2026-11-24 下午，commit 61bee88，build 0e8d3776b3）
- **面板场景**：`#shopScene/#altarScene/#echoScene` + `.panel-scene`（backdrops 复用，暗幕 0.84，面板 z-index:1），回响按章取景。商店面板不透明，效果只在留白处；祭坛/回响半透，场景能透出来。
- **锁芯**：`render.js drawCoreRings()` 画 4 段弧（章色点亮 / 虚线底），`backdrops.js coreSvg(lit)` 同步，`scenes.js` 传 `flags.rings.length`。
- **战前记忆**：`flags['tac_'+怪]={p,d}` + `Engine.lastTactic` + `View.lastTacticLine`（返回 markdown，`<b>` 会被 renderRich 转义）。
- **族色变体**：8 只后半塔怪 `deep:true`，`MINION_KIND_COLOR_DEEP` 同色相压明度 + 脚下一圈细环；族色编码没变。
- **部署坑**：`sites_deploy` 报 `SITES_START_FAILED`（port 3000 未响应）但线上 build/内容均已更新——先复查线上 build 与关键字符串再决定是否重试，别被状态码吓到重发。

## 七连修：立誓/背景/身份/小怪/提示/门禁/战前打法（2026-11-24，commit 7abc506，build 38101415f2 已上线）
- **立誓**：首局不再只有一张卡（用户报障「只有一个固定选项」）。`openVow` 去掉首局裁剪，一次摆 4 张可选 + 2 条锁定 chip；`vows[].accent` 六色 + 卡顶 3px 主色条；选完 `flashVow()` 亮 3.4s 回执。
- **对白背景**：`js/backdrops.js` 14 张 430×900 SVG（塔门/回廊/集市/密道/狼厅/王座/塔脊/空廊/钟楼/名墙/刻名室/塔顶/锁芯/黎明），`scenes.js sync()` 只有 `key==='intro'` 走四幕分镜，其余全部按 `KEY_SCENE`→楼层取景。`playStory` 把 `floor` 带进 typing。背景墙比剪影亮一档（`url(#bWall)`）才读得出空间；每屏一盏暖光 + 一圈大弱光。
- **身份**：顶栏原写「守灯人·烛」且 HUD 立绘是 `Portraits.render('烛')`——玩家一进塔变成 NPC，属 bug。改「勇者·第九位」+ 新增 `portraits.js BODY.hero`（歪尖兜帽/斜挎剑/金瞳）。
- **小怪**：`GROW=1.24` + rim 1.7px + `eyes()` 瞳外柔光 + 重画史莱姆/僵尸/提灯僧/祭司；`paintInto(cv,size,drawer,show)` 支持 2x 背板缩显。**坑**：`eyes()` 收形状单位，别再乘 s。
- **门禁**：第 2 层黄门移到 (1,2) 卡上楼唯一通道（钥匙 8,8、盾谱/金币在门后）；第 3 层无效黄门→(8,9) 真宝库；第 4 层 (8,1) 封墙让红门锁住守誓之盾、k→L 补钥匙。`tools/gate-audit.js` + `check.js` 断言：门可绕过且门后 0 收益 = 红；钥匙数 < 门数 = 红。
- **战前打法**：`#prepOverlay` + `View.prepOptions`（复用 blockModel/guardModel/tangleModel），战斗面板三按钮隐藏、提示行只回显。杂兵小架不弹。
- **测试钩子**：`window.__prepAuto` / `__tm.prepOpen()/prepPick(id)`——所有「撞怪→战斗面板」的 headless 探针都要先跳过战前面板，否则会集体红。指令契约随之改：code-test 的 battleCalls 换成 `View.prepOptions`、节奏预算立誓 1→≤6。

## 「开新局」ReferenceError 修复（2026-11-17，修复随并行会话 f748cc6 上库，探针 b8bcf17）
- 用户报障：隔了段时间再玩，点「新开一局」报错且重开失败。根因：`doResetRun` 误留在 `bindInput()` 作用域内，而 `btnNewRun` 绑定在 `boot()` 里——兄弟作用域不可见，有存档的老玩家点击必抛 ReferenceError（64fdf13 埋雷）。
- 修复：`doResetRun` 提升到模块层。回归探针 `tools/again-probe.html`（headless 复刻用户路径）留存。
- 坑①：并行会话提交时把工作区里别人的修复一并卷进自己的 commit（f748cc6 卷了本次修复）——多会话并行时改完**立即小步提交**。坑②：headless 探针 `f.src` 重载会再次触发 `f.onload`，probe 脚本要防重跑，否则出假报错。

## 小怪+勇者剪影化（2026-11-17，push 6bd651a，已上线）
- 18 只普通怪从整格 emoji 改为手工 Canvas 剪影（render.js `MINION_ART` 库 + `drawMinion`）：近黑剪影 + kind 族色亮边（兽=琥珀/亡=霜蓝/构=石灰/异=苔绿）+ 亮瞳/单焦点；ghost 烛=烛台火焰。勇者同步剪影化（烛金 rim+歪尖兜帽+侧挎短剑，全塔唯一暖光源）。与 Boss `drawBossFigure` 同一画风语言。
- 未收录怪字符保留 emoji 兜底（防测试注入炸渲染）；描边造型（锁虫）noRim 跳过 rim 层防重影。
- 验证场景 `tools/shot.html?scene=minions`（18 只分行铺列怪廊），regress SCENES 55 张。目检口径：2x/4x device-scale-factor 截图逐只核对。
- 坑：并行会话 `git add -A` 会把别人工作区的新改动卷进自己的提交（4338040 捎带了本次 render.js）——多会话并行时改完尽快小步提交。

## 序章分镜系统（2026-11-17，commit 4338040，已上线）
- 开场序章四行旁白各有全屏 SVG 剪影场景（js/scenes.js）：王座厅→授帕→立誓→塔门，每幕单一暖光、渐变雾、零位图。新序章剧本若加行，`INTRO_SCENES` 数组按 idx 取幕（超界收尾幕）；非 intro 的对白永远无场景。
- `tools/scene-check.html`：16 断言 + `?stay=N` 停幕截图；已挂 regress「序章分镜」节。headless 截图必须注入 `animation:none`（虚拟时间会把淡入冻在第一帧——真实浏览器无此问题）。

## Boss 地图标改锁匠剪影（2026-11-12，commit 315a50b）
- 用户反馈「第 3 层拦路的是一本书，很奇怪」：砚的 emoji 📖 整格画出，跟可拾取道具一模一样。
- render.js 新增 `drawBossFigure`：四位章节 Boss（砚紫/炬红/铎金/衡蓝）统一画成「坐姿剪影+双角+亮瞳+膝上锁物(小号 emoji)+脚下红色脉动威胁环」，光色与 portraits.js 同源；剪影勾 1px 光色亮边保证暗墙上可读。普通小怪仍走 emoji。
- 截图验证场景 `tools/shot.html?scene=bossyan`（第 3 层砚同框），已加入 regress SCENES（28 张）。
- 测试工具曾因另一路会话拆塔规而红：check.js/engine-test.js/ui-check.html 已对齐「回响必得三选一、锁芯门击败衡即开、emberOf 三参」新口径；main.js 清掉残留 gs.done。

## 塔规系统已移除（2026-11-12 凌晨，commit 0ee89e3）
- 用户裁定「本层规矩/塔规」没有意义，整套拆除：顶栏规矩行、楼层卡规矩、 Coach goal 教案、settleFloor/goalPreview/goalStatus、floorGoals 数据表、章印（echoMarks）、echo_perfect/echo_master 成就（31→29 项）全删。
- 连带改口径：**章末回响 = 击败 Boss 必得锁环三选一**（不再要求 ≥2 条塔规）；**锁芯门槛 = 四个锁匠全倒**；塔印 sealOf 按「真结局 + 回响章数 + 不回头」判；余烬删塔规/章印项、新增「每击败 10 只怪 +1」；ledger/ash/ledger2 锁环描述改击杀口径；seventh 改通关 +3 余烬；挑战码 goals 字段改存回响章数。
- 成就 29 项；平衡基准不变（sim 全清 21251 承伤 56.7%）。

## 移动操作最终形态（2026-11-11 晚，commit 0749130）
- **拖拽选路已回退**（用户实测「不顺畅」）：恢复方向键（长按连走）+ 点击格子寻路 + 触屏快滑走一格/连走。方向键区**默认收起**（不挡画面），点右下角小箭头 ▲/▼ 展开/收起，状态存 `towermates_cfg_v2` 的 dpad 字段。被删的实现（分岔口分组 pathsTo/方向圆盘）在 git ef7f30b 可找回，若未来重做选路可参考。

## 触控行径方式 v2（2026-11-11，commit ef7f30b）——已回退，仅存档
- ~~拖动选路~~：按住格子拖动弹方向圆盘、四向候选最短路、实时预览松手执行。2026-11-11 20:57 用户实测不顺手，全套回退（见上条）。手感常数与「按第一个分岔口分组」的设计思路仍值得留档。

## 当前版本：v2.1（2026-11-09，commit fee2b25）
- **12 层主塔 + 隐藏第 13 层「锁芯」**，4 章 × 3 层，Boss 固定在 3/6/9/12 层（砚/炬/铎/衡），都横在上楼唯一通路上。设计见 `docs/tower-12-chapters.md`。
- v2.1：**章末回响 + 16 枚锁环构筑**（章末 Boss 倒下结算 3 条塔规，≥2 条从 3 枚里选 1；只改规则/资源/信息，不加攻防）；Boss 阶段台词每局从 2×2 池抽；顶栏实时塔规 HUD；快速战斗开关；四章主色单点注入；剧情名册口径统一与去重。详见 `docs/polish-notes.md` §26。
- 12 项叙事/画面优化点（v0.4）全部闭环并在 v2.1 逐项回归核验；补回 v2.0 扩层后丢失的「塔顶天光光柱」。
- 评分阈值 S/A/B = 4200/3200/2200；成就 31 项；存档 `ver:5` 不变（新字段读档补默认值，老档不作废）。
- 平衡：基线全清 21,460 承伤、终局 32.4%、Lv.18；`--rings` 极限回血构筑上界 58.9%；`--no-relic` 仍在第 12 层被拦。
- 闸门：`node tools/regress.js`（check + sim + 148 项单测 + 24 张截图）；线上 https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ 已重新部署并验证。
- 系统：角色立绘（`js/portraits.js`）、结局徽章、对白跳过/上一句、**8 件遗物 + 两座祭坛（三选一/二选一）**、结算 S/A/B/C 评分、榜单按分排序。
- v1.1：隐藏层中央「塔心石」二选一（带走 +300 生命上限 / 放下 +320 分），结局后日谈 2×3 共 6 种组合。
- v1.2：每层一段 4–5 音旋律动机（叠在低频垫音上）+ 设置拆出「环境音乐」开关；塔心石被带走后原地留空石座。
- v1.3：**每层一次格挡**（战斗中点一下，该场承伤 ×0.6）—— 第一个真正影响胜负的主动决策；不挡也能通关但只剩 4% 血。
- v1.4：**开局四选一誓约**（不立誓/慈悲/贪婪/铁壁），改整局规则并按实测难度乘结算分（×0.96~×1.10）。
- v1.5：塔友榜按誓约分五档 + 结算明示倍率 + 誓约成就 4 个（成就总数 22）。
- v1.6：**路遇点 `?`**（第1/3/4层，6 事件随机抽 1，全明码取舍）；结算「再 N 分进 X」；再来一局回立誓。
- v1.7：路遇铺满七层，事件池 **12 个**并分浅/深两层（4 层起出「换命」事件）；钥匙代价统一判定。
- v1.8：**塔的记忆（余烬）**——跨局货币只解锁誓约；新增苦行/无名两条锁着的誓约（无格挡 + 每层回 10%）。
- v1.9：**层阶之钥**（第 1 层 `Q`）——点遗物栏 🗝️ 在走过的楼层间跳转；纯导航不加战力。
- 数值：升级攻+3/防+2/血+130（灯油再+80）；攻防训练递增定价（每次 +20）；全清+祭坛铁腕承伤 3560、终局剩 17.3%。平衡基准是「拿遗物」，无遗物会在塔顶被拦并提示回第 3 层补给。
- 工程：静态层离屏预渲染（地板/墙/AO/红毯）、存档节流 + `ver` 版本号、每层入口快照（重来本层）。
- 开发命令：`node tools/regress.js` 一条命令跑全套（校验/模拟/单测/24 张无头截图）；单项用 `check.js` / `sim.js`（含 `--rings` / `--no-relic`）/ `engine-test.js`；端到端用 `tools/shot.html?scene=flow`。
- 并发教训：同一仓库被两路会话整文件写会互相清零；正确做法是先复制到临时目录构建、跑通后一次性同步（mtime + git status + md5 三重确认）。

## 工程现状（2026-11-09）
- 线上：https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ （sharecode 是必需凭证，裸域名 403）。每次改动都要 `cp js/*.js publish/js/ && cp css/style.css publish/css/ && cp index.html publish/` 后重新部署。
- 技术形态：纯前端 HTML5（原生 JS + Canvas，零依赖），13 层（12 主 + 1 隐藏）可通关；`data.js` 数据驱动 11×11 字符串地图；发布目录 publish/ 只含 index.html + css + js。
- 远端：已建 `InterestingHui/TowerMates`（public），`master` 跟踪 `origin/master`；本机无 gh CLI，但 Windows 凭据管理器存有 `InterestingHui` 的 GitHub OAuth 令牌（可用它调 API 建仓/推送）。

## 项目定位
- 魔塔类小程序游戏（微信小游戏），2026-11-06 时仓库为空，处于立项前调研阶段。
- 项目名 TowerMates 暗示"魔塔 + 社交/伙伴"方向。

## 2026-11-06 市场调研核心结论
- 平台大盘：2025 年小程序游戏收入 535 亿（音数协）/610 亿（DataEye），2026 预计破 700 亿；MAU 6.54 亿。但 5.1 万款在投、买量日耗 1.79 亿，头部固化（2026-09 畅销 TOP50 仅 1 款新品）。
- 纯魔塔复刻无商业价值：聚合站热度 100~1000 人量级；纯 IAA 单用户 LTV≈1.5 元 vs 休闲买量 CPA≈98 元，数学不成立。开发者实测：3 个月开发 + 5 个月审核 + 备案。
- 有钱的形态是"魔塔数值内核 + 养成/对抗"：《用魔法打败魔法》（仙侠RPG+数字爬塔）最高畅销榜 14；肉鸽塔防红海但 5 人团队《遗弃之地》能立足。
- 变现结构：IAP 占 68% 主导；IAP 必须版号（审核极慢），纯 IAA 目前免版号。
- 版权：玩法机制不受版权保护，但"魔塔"中文商标名难申请（V2EX 开发者实测）、美术/关卡素材有版权；自创塔+原创美术+自有名 = 干净。原作者渡边直（日）对二创开放。
- 给用户的建议：纯复刻别做商业化；可行路径 A=IAA情怀版（零买量验证）、B=混变版（内核+养成，唯一现实盈利模型）、C=社交UGC塔（微信独有差异位，h5mota 社区验证过 UGC 需求）。

## 稳定链接与自更新（2026-11-30，commit bbe9a28）
- 对用户只给一个链接：`https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ`，**不带 `?v=`**。
- `index.html` 顶部内联脚本：启动 `no-store` 拉 `version.json` 比对 build → 不一致带 v 重载一次 →
  `history.replaceState` 把地址栏参数摘掉。`tools/sync-publish.js` 生成 `version.json`（根/publish/镜像三份）。
- 游戏实验场（starlot-homestead…/）大堂的魔塔卡片已改成外链到上面的稳定域名，
  换版只需部署魔塔，不用重发大堂（`publish_games.js` 的 registry 支持 `url` 字段）。
- 坑：`(?v=)` 正则会把注释里「问号 v 等号」后的内容吃到引号，内联脚本会被吃断——注释别写那个字面量。
