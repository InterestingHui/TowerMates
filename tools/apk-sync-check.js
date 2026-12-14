// Web 与 APK 双版本同步检查（2026-12-04 用户定：「凡是改动都要两个版本同时修改」）
//
// 为什么需要它：APK 是 Capacitor 离线壳，打包的是 `publish/` 的一份**快照**，
// 不加载线上 URL。所以「Web 发好了」不等于「APK 也好了」——2026-12-04 实测过一次：
// APK 停在 12-03 18:32（build 3d4ecf39fb），当天的图标/文案/平衡改动一条都不在里面。
//
// 判据只有一条：publish 的 build 必须等于 APK 里 `assets/public/index.html` 的 build。
// 不一致就红，并打印修复顺序（见输出）。
//
// 用法：node tools/apk-sync-check.js
// 退出码 0 = 两个版本同源；1 = APK 落后（或找不到）。
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const buildOf = (html) => {
  const m = /<meta name="build" content="([^"]*)"/.exec(html || '');
  return m ? m[1] : '';
};

function newestApk() {
  if (!fs.existsSync(DIST)) return null;
  const list = fs.readdirSync(DIST).filter((f) => /\.apk$/i.test(f))
    .map((f) => ({ f: path.join(DIST, f), t: fs.statSync(path.join(DIST, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return list[0] || null;
}

function apkBuild(apk) {
  try {
    const html = execFileSync('unzip', ['-p', apk, 'assets/public/index.html'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    return buildOf(html);
  } catch (e) {
    // 没有 unzip 的机器：退回读 cap sync 落下的那份（它和 APK 是同一次 sync 的产物）
    try {
      // 2026-12-15：这一步量的**不是 apk 本体**，而是 cap sync 落盘的那份（同一次 sync、同一批文件，
      // 但 apk 打包失败/没拷到 dist 时它照样绿）。所以记下来、打印出来——量具必须说清自己量的是什么。
      MEASURED = 'cap-sync 副本（没装 unzip，未解剖 apk 本体）';
      return buildOf(fs.readFileSync(path.join(ROOT, 'android/app/src/main/assets/public/index.html'), 'utf8'));
    } catch (e2) {
      return '';
    }
  }
}
let MEASURED = 'apk 本体（unzip 解出 assets/public/index.html）';

const pubPath = path.join(ROOT, 'publish/index.html');
if (!fs.existsSync(pubPath)) {
  console.log('✗ publish/index.html 不存在——先跑 node tools/sync-publish.js');
  process.exit(1);
}
const pubBuild = buildOf(fs.readFileSync(pubPath, 'utf8'));
const apk = newestApk();

console.log('== Web / APK 双版本检查');
console.log('  publish build : ' + (pubBuild || '(空)'));
if (!apk) {
  console.log('  APK           : dist/ 下没有 .apk');
  console.log('✗ 没有 APK 版本——两个版本不同步');
  process.exit(1);
}
const st = fs.statSync(apk.f);
const when = new Date(st.mtimeMs).toLocaleString('zh-CN', { hour12: false });
console.log('  APK           : ' + path.relative(ROOT, apk.f).replace(/\\/g, '/') + '（' + when + '）');
const apkB = apkBuild(apk.f);
console.log('  APK 内 build  : ' + (apkB || '(读不到)'));
console.log('  量的是        : ' + MEASURED);
if (MEASURED.indexOf('cap-sync') >= 0) {
  console.log('  ⚠ 这一行不算数：它只证明 cap sync 跑过，不证明 apk 里就是这批文件（apk 没重打/没拷进 dist 也绿）');
}

if (pubBuild && apkB && pubBuild === apkB) {
  console.log('✓ 两个版本同源');
  process.exit(0);
}

console.log('✗ APK 落后于 Web（' + (apkB || '未知') + ' ≠ ' + pubBuild + '）');
console.log('  修复顺序（2026-12-04 实测，缺一步都会失败）：');
console.log('   1) node tools/sync-publish.js                     # 先把 publish 刷到当前源码');
console.log('   2) 把 build/www、android/app/src/main/assets/public、');
console.log('      android/capacitor-cordova-android-plugins 三个目录改名（safe-delete 会拦批量删）');
console.log('   3) node tools/build-apk-web.js                    # publish → build/www（剥指纹/去 SW/注入桥）');
console.log('   4) npx.cmd cap sync android                       # 本 shell 里 npx 是 .ps1，会被执行策略挡住');
console.log('   5) $env:JAVA_HOME=<jdk21>; .\\gradlew.bat assembleRelease   # 必须 JDK21，JRE 会报没有 JAVA_COMPILER');
console.log('   6) 把 android/app/build/outputs/apk/release/app-release.apk 拷到 dist/');
console.log('   再跑一次本脚本应变绿。');
process.exit(1);
