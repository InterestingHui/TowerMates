# TowerMates 长期记忆

> 2026-12-22 瘦身。逐轮细节看 `.workbuddy/memory/YYYY-MM-DD.md` 与 `PROGRESS.md`。

## 〇 公理
- 快乐＝自己能算出来；数值用小整数可心算，禁百分比减伤/隐藏系数。只能试错/查攻略＝错。禁劝告式空话（`S.hints`/`S.coach.tips` 两份副本，改一改二）。

## 一 地图与数值
- 四塔：锈5/灰8/钟13/无名20；进度1–46，章1–5/6–13/14–26/27–46，Boss5/13/26/45。`floorLabel` 吃进度号，`floorNo(i)` 是塔内层号，HUD 写塔内层号。地图真源 `js/data.js`；`classic-import --write` 会冲掉遗物砖，永不跑。
- 门挡路、怪守宝。`check.js` 有「直达禁令」+「必经下限」（封死墙/怪/门仍到 u 即红；平均必打 4.00）。12-21 已翻修 22 层补必经怪。
- 怪血 `hp=回合×(atk−def)`，怪防 `min(atk−10,0.55atk)`。升级 +1攻/每2级+1防/每级+3血；红/蓝宝石攻防分开。血无上限：`maxHp` 仅血条参考；换塔血随身；印记生命只做起始下限（`Math.max(1,hp,start.hp+b.maxHp)`）。
- 遗物可叠，封顶由 `relicLayerMax` 从步长/下限推（盾5/账本3/其余0，1e-9 哨兵）；祭坛恒三选一；行李堆 X 全图5处。换塔清遗物/神器/钥匙。
- **商店**：`stallGoods['塔id:塔内层号']`+`stallSign`+`stallKeyOf`；engine/sim 同读 minFloor+矮塔白名单（9样）。12-21 精简：普通摊 21→9（锈2/5、灰6/8、钟2/11、无名3/11/20）。无名塔7层回环(6,5) `<` 器阁卖6件 once 神器（行商秤/攻+3/防+3/命+120/金币×1.5/钥匙黄+3红+1）。行商秤买后每层楼梯旁 `>` 移动摊（`portableShop` 记位回收，底图无 `>`）；`<`/`>`/`M` 同走 `isShopTile`，踩砖返回 `shopMode`；老档在 `stampRelicTiles` 迁移。无摊兜底沿最近摊（勿回全量 D.shop）。
- 隐藏门层（无名19暗厅）：无 `u` 砖，`gate=[3,1]`；未打碑魔时渲染层在 gate 画封梯，打完 `revealCore` 换 u。两处黄门阵＝四库+出口 5 黄门/2 钥匙，旧档迁新图。称呼：精灵（魏洛，无战力）/掌柜/守炉的·抄名的·打铁的·看钟的·刻碑的。

## 二 美术与叙事
- 画风＝赛璐璐扁平矢量 + 厚涂 Boss。小怪/主角/公主/精灵 `minion-vector.js`→`minion-bake.js`；Boss `boss-cg.js`→`boss-bake.py`；地形/道具 `render.js`。地板不许撒点。
- 薇拉图标 chibi 含泪不笑，`VERA_deep_*` 已删。立绘槽145/框149，不许 stretch；薇洛用 `PORTRAIT_BUST`，薇拉不可改。锁景判据 `!== undefined`；`cg-post` 会覆盖立绘，跑完 `git status assets/portraits` 恢复。薇洛首屏4句140字，改同步 `tools/sister-check.html`。

## 三 微信小游戏
- DOM shim 跑 H5 源文件，**CSS 不生效**；改 H5 界面必须同步 `main-entry.js` paint，改画布元素要重烘对应屏。验收 `wxgame-build`→`smoke-game.js`→`wxgame-ship.js`；换图必须 `wxgame-img-convert`，核 `wxgame-assets-sync.js`。主包4MB（`pkg/*`不计）；`assets-ext.js` 紧凑写（余量≥8KB）。

## 四 发布与协作
- 交付＝**APK + 微信小游戏**（网页版停维护，不给网页链接）。玩家可感知改动两端同时落地。
- 打 APK 前先 `node tools/sync-publish.js`（`publish/` 是取料口）；APK四步：移走 `build/www`、`android/app/src/main/assets/public`、`android/capacitor-cordova-android-plugins` 去 `D:\lhui\_tm_apk_hold_backup\` → `build-apk-web` → `npx cap sync android` → gradle assembleRelease（`JAVA_HOME=D://lhui//_android-toolchain//jdk21`，参数整串引号）→ 拷 `dist/towermates-<ver>-<build8>.apk` → `apk-sync-check`。版本：`wechat/wxgame/version.json` / `android/app/build.gradle`。
- git 一律 `git commit -m msg -- <paths>`（`-m` 在前，禁 `-a`/裸 commit）；改了要 push。每出新版出包推远后自动飞书私聊 `ou_010a7215b452a6df3cd9dae45064b364`：版本说明 markdown + `dist/*.apk`（`cd dist`，`--file ./xxx`）；小游戏上传失败也照发并写清未上线。
- 修复先查一手代码/实测；没证据不说「修好了」。进程收尾必 kill 复查。交付文件不自动弹窗（HTML 除外）；文案改动回复贴完整片段。

## 五 代码坑
- 动数值基准必跑全量 `regress`（含截图）；夹具绝对数从 `monAt` 现推。加闸门前看该屏是否被拍过（`shot.html`+`regress` EXPECT）。高频刷新禁整表 `innerHTML=''`、禁强制回流，按行 id patch。
- 存档是地图的一部分：后加砖要 `stampRelicTiles` 补（快照同补）；`pickup` 拒绝分支必须带 `keep`。
- `walkReach` 只往下换层，够不着走 `*TowerFar` 不报层号。承伤/血整数（`applyTakeMuls` 末尾 round；hp≤0⇒over）。主角识别：怪族色环/Boss红环/玩家虚线金环+残影。
- 量具窗口用当层尺寸；变异复原用 cp 备份；静态钉只守绑定在，行为靠探针。真机性能：桌面量具量不到真机；禁拿闸门绿当修复。

## 六 遗留
- 攻防/回血百分比底数、层卡免费报数值待拍板。`shot.html` 四个战前面板探针仍红；图鉴零出场怪无标记；小游戏零分享出口；APK 分享链接假域名。
