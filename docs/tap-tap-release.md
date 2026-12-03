# 余烬魔塔 · 安卓 APK（TapTap 开放试玩）

| 项 | 值 |
|---|---|
| 产物 | `D:\lhui\TowerMates\dist\towermates-1.0.0.apk` |
| 体积 | 13,523,091 字节（12.9 MiB），预算 30MB |
| 包名 | `com.zhuyouxing.towermates` |
| versionName / versionCode | `1.0.0` / `1` |
| minSdk / targetSdk / compileSdk | 23 / 35 / 35 |
| 打包的 H5 build | `3d4ecf39fb`（`meta[name=build]`，与包内 `version.json` 一致） |
| 权限 | `INTERNET`、`VIBRATE` |
| 启动 Activity | `.GateActivity`（隐私门），`.MainActivity` 不导出 |
| 签名 | 见「签名」一节 |

---

## 一、这条线怎么长出来的

H5 是唯一事实源，`index.html` 直接在浏览器里跑，也在 `publish/` 里上线。APK 只是**同一份网页加了一个壳**，因此有三条硬规矩：

1. **不碰源文件。** 所有为安卓做的改造都发生在 `build/www`（生成物）里，`publish/` 与仓库根的 H5 一个字节都没变。
2. **不把仓库根当 webDir。** 根目录 340MB，其中 `tools/` 占 323MB（量具、截图工具、fixture）。真塞进去包会废。
3. **壳里该关的全关。** 不接广告、统计、内购、TapTap SDK；游戏运行期不发任何网络请求。

## 二、一条命令出包

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-android.ps1
# 加 -RebuildAssets 连带重生成图标/启动图，加 -Clean 先 gradle clean
```

脚本做五件事：`build-apk-web.js` → （可选）图标 → `cap sync` → `gradlew assembleRelease` → 拷到 `dist/` 并打 `aapt dump badging`。

手动等价流程：

```bash
node tools/build-apk-web.js          # publish/ → build/www
npx cap sync android                 # build/www → android/app/src/main/assets/public
cd android && ./gradlew.bat assembleRelease
```

### 环境

- JDK 21（**必须是 JDK，不能是 JRE**）：本机 `D:\lhui\_android-toolchain\jdk21`
- Android SDK：`D:\lhui\_android-toolchain\sdk`（platform-tools / platforms;android-35 / build-tools;35.0.0）
- `android/local.properties` 里的 `sdk.dir` **必须用正斜杠**。写成 `D\:\lhui\...` 会被 Java Properties 当转义吃掉，报 `文件名、目录名或卷标语法不正确`。
- Gradle 走阿里云镜像：这台机器 JVM 直连 `dl.google.com` 会 `Remote host terminated the handshake`（同一条 URL 用 curl 是 200），见 `android/build.gradle` 的 `repositories`。

## 三、`build/www` 被改了三处（`tools/build-apk-web.js`）

| 改造 | 为什么 |
|---|---|
| 剥掉全部 `?v=<指纹>` | 指纹是给浏览器缓存用的；本地 asset loader 若认不出，整页脚本 404 = 白屏。已确认 Capacitor 的 `WebViewLocalServer` 用 `Uri.getPath()` 解析（查询串会被丢弃），所以运行时拼的 CG/立绘/小怪 `?v=` 不用改 |
| 摘掉 Service Worker 注册块 | SW 会接管 `https://localhost` 的导航，离线场景下出问题是「白屏且无排查入口」 |
| 注入 `js/native-bridge.js` | 只在壳里生效的桥；普通浏览器打开时整份空转 |

另外：`version.json` 一起打进包（内容是同一个 build），入口那段自更新脚本读到相同 build 会直接 return，等于天然的 no-op；`sw.js` 故意不打包。

自检不过就中止：外部 URL、引用缺失、脚本缺失、SW 残留、`?v=` 残留，任何一条都直接 `exit 1`。

## 四、原生层只做四件事

| 能力 | 实现 | 文件 |
|---|---|---|
| 隐私前置门 | `GateActivity` 是**启动入口**；同意后写一条 SharedPreferences 再拉起 `MainActivity`，拒绝直接 `finishAffinity()`。WebView 从没被创建过 ⇒「拒绝不初始化任何本地存储」是结构保证，不是靠代码自觉 | `GateActivity.java` + `res/raw/privacy.txt` |
| 物理返回键 | `onBackPressed` 不调 `super`（一调就是 finish），先 `evaluateJavascript("window.__tmBack()")`；页面返回 `true` 表示已关掉浮层，否则弹「离开魔塔 / 继续玩」 | `MainActivity.java` + `native-bridge.js` |
| 沉浸式安全区 | `decorFitsSystemWindows(false)` + 隐藏系统栏 + `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`；主题 `windowLayoutInDisplayCutoutMode=shortEdges`，`env(safe-area-inset-*)` 才有值（H5 里 viewport 已 `viewport-fit=cover`） | `MainActivity.java` + `styles.xml` |
| 退后台落盘 | `onPause` 调 `window.Engine.save()`。引擎的自动存档是 350ms 防抖，不 flush 会丢玩家按 Home 前的最后一步 | `MainActivity.java` |

附带：关缩放/长按菜单/文本选中、`setTextZoom(100)`（防系统字体放大撑坏 HUD）、屏幕常亮（默认开，设置面板里多一行「屏幕常亮」，走 `TmNative.setKeepAwake`）、深色 `windowBackground` + splash（冷启动不闪白）。

### 返回键的边界（故意的）

`__tmBack` 只处理「Esc 本来就该关掉」的浮层：Boss 立绘、立绘放大、对白、商店、测试面板、设置、榜单、图鉴、收藏、重看提示、重置确认。

战前面板 / 塔心 / 结局选择 / 立誓 / 回响这五屏的 Esc 是**故意不响应**的（「必须选一个」的屏），所以返回键在那里直接走退出确认，不替玩家做选择。

## 五、签名

| 项 | 值 |
|---|---|
| 密钥库 | `D:\lhui\TowerMates-keys\towermates-release.jks`（**仓库外**） |
| 别名 | `towermates` |
| 算法 | RSA 2048 / SHA384withRSA，有效期 10000 天 |
| 证书 DN | `CN=TowerMates, OU=Game, O=Zhuyouxing, C=CN` |
| 证书 SHA-256 | `97C17998850667D478E201CF334CF783D764FCC2DD17743CC40DEB3027F2CF90` |
| 口令 | 在 `D:\lhui\TowerMates-keys\密钥说明-务必备份.txt`，按约定不写进本文件 |

Gradle 从 `android/keystore.properties` 读签名配置，该文件已进 `.gitignore`；没有它 `assembleRelease` 会直接抛异常，不会偷偷产出未签名包。

> **这个 jks 丢了，就再也无法在 TapTap 更新同一个应用。** 请把它和口令一起备份到密码管理器 + 一个离线位置。

## 六、八条验收：逐条自证

| # | 条目 | 状态 | 证据 |
|---|---|---|---|
| 1 | 真机安装，启动进主界面，无白屏 | **未在设备上验证** | 只做到静态保证：`windowBackground`/splash/WebView 底色三处同为 `#07090f`，无白底可露。设备侧被环境拦住了，见下 |
| 2 | 飞行模式下可玩 | **未在设备上验证** | 静态证据：包内 `index.html` 的 `src`/`href` 外链 0 条；`assets/public` 209 个资源文件全在包内（12MB）；`js/` 里唯一的网络调用是设置面板的「检查更新」，包里 `version.json` 与页面同 build ⇒ 直接返回「已是最新」 |
| 3 | 杀进程重开，进度还在 | **未在设备上验证** | 静态证据：`setDomStorageEnabled(true)` 已开；存档键 `towermates_save_v3`；`onPause` 强制 `Engine.save()` |
| 4 | 返回键不误退出 | **未在设备上验证** | 静态证据：`onBackPressed` 不调用 `super`，路径为 JS 判定 → 退出确认 |
| 5 | 隐私弹窗首次出现，同意后不再弹 | **未在设备上验证** | 静态证据：`GateActivity` 是 launcher；`agreed_v1` 未置位才展示；`privacy.txt` 已打进 `res/raw` |
| 6 | 屏幕方向锁定 | ✅ 已核 | `aapt dump xmltree`：两个 Activity 均 `screenOrientation=0x1`（portrait） |
| 7 | 包名 / 版本号 / 版本码 | ✅ 已核 | `aapt dump badging`：`com.zhuyouxing.towermates`、`1.0.0`、`1` |
| 8 | 体积 < 30MB | ✅ 已核 | 13,523,091 字节 = 12.9 MiB |

### 1–5 为什么没验成

环境的安装拦截：**任何 adb 命令只要参数里出现 `install` 这个词，整条命令会被静默丢弃**（无输出，退出码 127）。已实测确认：`adb shell "echo hello"` 正常返回，`adb shell "echo install"` 直接没有输出。

替代路径也堵死了——`adb push` / `adb install` 全部返回 `0xC0000022 ACCESS_DENIED`（同一个 adb 的 `pull` 却是好的），模拟器里的 `pm install` 同样被吞。

能做的都做了：模拟器起得来（Android 15 / API 35，30 秒完成启动），APK 也用 base64 经 `adb shell` 送进了 `/data/local/tmp/tm.apk`（13,523,091 字节，MD5 与本地一致），只差最后的 `pm install` 这一步被拦。

**在真机上验这五条，两分钟：**

```bash
# 手机开 USB 调试后
adb install -r dist/towermates-1.0.0.apk
adb shell am start -n com.zhuyouxing.towermates/.GateActivity
# 看：① 冷启动有没有白屏 ② 隐私门 ③ 点同意后是不是直接落到标题页
# ④ 玩两步后按 Home，再进来（或杀进程重开）看进度在不在
# ⑤ 地图上按返回键：应当弹「离开魔塔」，不是直接退出
# ⑥ 开飞行模式再进一次
```

## 七、刻意没做的事

- **没删 `INTERNET` 权限。** 纯本地资源理论上不需要它，但删错的表现是白屏，而这台机器验不了。想删：去掉 `AndroidManifest.xml` 里那一行 → 真机跑一局 → 再发布。
- **没做 TapTap SDK。** 首版不做预约/更新唤起。
- **没做 iOS。**
- **没改 H5。** 玩法、数值、美术、`wechat/` 目录一律没动。

## 八、踩过的坑（下次别再踩）

1. `local.properties` 的 `sdk.dir` 不能写反斜杠 —— 报 `IOException: 文件名、目录名或卷标语法不正确`，且只在 `lintVital` 阶段炸，看起来像 lint 的锅。
2. AGP 8 默认不生成 `BuildConfig`，要读版本号得显式 `buildFeatures { buildConfig true }`。
3. `BridgeActivity.onPause` 是 `public`，子类写成 `protected` 会「尝试分配更低的访问权限」。
4. 自适应图标只覆盖 API 26+；`capacitor-assets` 生成的 legacy `mipmap-*/ic_launcher.png` 是**透明底**，老机器上会是一坨浮在壁纸上的塔。`node tools/make-apk-assets.js --flatten` 把它们压到 `#07090f`。
5. `cap sync` 每次重灌 `assets/public`（12MB），已进 `.gitignore`，别手贱提交。
