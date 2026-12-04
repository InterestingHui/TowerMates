// tools/sync-publish.js
// 同步源码到 publish/，并把静态资源版本号替换为「内容指纹」。
// 效果：入口链接永久不变，但每次代码有改动，index.html 里的资源 URL 都会自动变化，
// 浏览器必然拉到新代码；内容没变时指纹不变，缓存照常生效。
// 用法：node tools/sync-publish.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'publish');
// 自动收齐 js/ 下所有模块：新增独立模块（手势、挑战码、平台桥接等）不用再改这张清单
const JS_FILES = fs.readdirSync(path.join(ROOT, 'js'))
  .filter((f) => f.endsWith('.js'))
  .sort();

const js = Object.fromEntries(JS_FILES.map((f) => [f, fs.readFileSync(path.join(ROOT, 'js', f))]));
const css = fs.readFileSync(path.join(ROOT, 'css', 'style.css'));
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

// CG 的指纹单走一套（2026-11-25）：下面的 build 只算 html+css+js，换一张 assets/cg/*.webp
// 指纹一字不变 ⇒ 老玩家浏览器继续用缓存里的旧图（结局那张 dawn 已经换过一次，改的人以为上线了）。
// **线上服务的是仓库根**（部署目录＝根，`/js/backdrops.js` 就是 js/ 这份），不是 publish/，
// 所以指纹必须写进源码那份；先改源码、再算 build，保证 build 与线上内容同源、重复 sync 幂等。
const CG_DIR = path.join(ROOT, 'assets', 'cg');
const cgFiles = fs.existsSync(CG_DIR)
  ? fs.readdirSync(CG_DIR).filter((f) => /\.(webp|png|jpg)$/.test(f)).sort()
  : [];
const ah = crypto.createHash('md5');
cgFiles.forEach((f) => { ah.update(f); ah.update(fs.readFileSync(path.join(CG_DIR, f))); });
const assetV = ah.digest('hex').slice(0, 8);
{
  const bdPrev = js['backdrops.js'].toString('utf8');
  if (!/const ASSET_V = '[^']*';/.test(bdPrev)) throw new Error('asset version injection failed: ASSET_V 那行不见了');
  const bdNext = bdPrev.replace(/const ASSET_V = '[^']*';/, `const ASSET_V = '${assetV}';`);
  if (bdNext !== bdPrev) {
    fs.writeFileSync(path.join(ROOT, 'js', 'backdrops.js'), bdNext);   // 源码＝线上那一份
    js['backdrops.js'] = Buffer.from(bdNext, 'utf8');                 // 让 build 算的是最终内容
  }
}

// 立绘指纹同理（2026-11-26）：换 assets/portraits/*.webp 不会改 build，
// 而立绘的 img src 原先连 ?v= 都没有 ⇒ 老玩家永远看到旧立绘。
// 和 CG 一样写进源码那份，因为线上服务的是仓库根。
const PT_DIR = path.join(ROOT, 'assets', 'portraits');
const ptFiles = fs.existsSync(PT_DIR)
  ? fs.readdirSync(PT_DIR).filter((f) => /\.(webp|png|jpg)$/.test(f)).sort()
  : [];
const ph = crypto.createHash('md5');
ptFiles.forEach((f) => { ph.update(f); ph.update(fs.readFileSync(path.join(PT_DIR, f))); });
const ptV = ph.digest('hex').slice(0, 8);
{
  const ptPrev = js['portraits.js'].toString('utf8');
  if (!/const PT_V = '[^']*';/.test(ptPrev)) throw new Error('portrait version injection failed: PT_V 那行不见了');
  const ptNext = ptPrev.replace(/const PT_V = '[^']*';/, `const PT_V = '${ptV}';`);
  if (ptNext !== ptPrev) {
    fs.writeFileSync(path.join(ROOT, 'js', 'portraits.js'), ptNext);
    js['portraits.js'] = Buffer.from(ptNext, 'utf8');
  }
}

// 小怪/主角位图同理（2026-12-01）：assets/minions/*.webp 在 render.js 里是裸路径，
// 换一张主角图标不会改 build、也不会改 img src ⇒ 老玩家永远看到缓存里的旧图标。
// 这组指纹写进 render.js 的 MIN_V，启动时拼成 ?v=（26 只 × 6 档共用一份）。
const MIN_DIR = path.join(ROOT, 'assets', 'minions');
const minFiles = fs.existsSync(MIN_DIR)
  ? fs.readdirSync(MIN_DIR).filter((f) => /\.(webp|png|jpg)$/.test(f)).sort()
  : [];
const mh = crypto.createHash('md5');
minFiles.forEach((f) => { mh.update(f); mh.update(fs.readFileSync(path.join(MIN_DIR, f))); });
const minV = mh.digest('hex').slice(0, 8);
{
  const minPrev = js['render.js'].toString('utf8');
  if (!/const MIN_V = '[^']*';/.test(minPrev)) throw new Error('minion version injection failed: MIN_V 那行不见了');
  const minNext = minPrev.replace(/const MIN_V = '[^']*';/, `const MIN_V = '${minV}';`);
  if (minNext !== minPrev) {
    fs.writeFileSync(path.join(ROOT, 'js', 'render.js'), minNext);
    js['render.js'] = Buffer.from(minNext, 'utf8');
  }
}

// Boss 棋盘图标（2026-12-04）：与 minions 同一套问题——assets/bosses/*.webp 在 render.js 里
// 是裸路径 + BOSS_V，换一张不改 build 就等于没换。七张一共 50KB，整目录算一份指纹。
const BOSS_DIR = path.join(ROOT, 'assets', 'bosses');
const bossFiles = fs.existsSync(BOSS_DIR)
  ? fs.readdirSync(BOSS_DIR).filter((f) => /\.(webp|png|jpg)$/.test(f)).sort()
  : [];
const bh = crypto.createHash('md5');
bossFiles.forEach((f) => { bh.update(f); bh.update(fs.readFileSync(path.join(BOSS_DIR, f))); });
const bossV = bh.digest('hex').slice(0, 8);
if (bossFiles.length) {
  const bPrev = js['render.js'].toString('utf8');
  if (!/const BOSS_V = '[^']*';/.test(bPrev)) throw new Error('boss version injection failed: BOSS_V 那行不见了');
  const bNext = bPrev.replace(/const BOSS_V = '[^']*';/, `const BOSS_V = '${bossV}';`);
  if (bNext !== bPrev) {
    fs.writeFileSync(path.join(ROOT, 'js', 'render.js'), bNext);
    js['render.js'] = Buffer.from(bNext, 'utf8');
  }
}

// 指纹不能自引用：直接拿含旧 build/v= 的 html 算 md5，每次 sync 都会得到新指纹，
// 于是源码 index.html 永远处于「已修改」、线上与本地也永远对不上（排查部署状态时全是假信号）。
// 先把旧指纹抹成空再哈希——hash 只由真实内容决定，同样源码重复 sync 必须同指纹。
const htmlForHash = html
  .replace(/(\?v=)[^"']+/g, '$1')
  .replace(/(<meta name="build" content=")[^"]*(")/, '$1$2');
const all = crypto.createHash('md5');
all.update(htmlForHash);
all.update(css);
JS_FILES.forEach((f) => all.update(js[f]));
const build = all.digest('hex').slice(0, 10);

const outHtml = html
  .replace(/(\?v=)[^"']+/g, '$1' + build)
  .replace(/(<meta name="build" content=")[^"]*(")/, '$1' + build + '$2');

fs.mkdirSync(path.join(OUT, 'js'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'css'), { recursive: true });
JS_FILES.forEach((f) => fs.writeFileSync(path.join(OUT, 'js', f), js[f]));
fs.writeFileSync(path.join(OUT, 'css', 'style.css'), css);
fs.writeFileSync(path.join(OUT, 'index.html'), outHtml);

// 稳定链接自更新（2026-11-30）：index.html 里那段内联脚本每次启动会 no-store 拉这个文件，
// 拿 build 和页面里写死的 build 对一次；不一致就带 ?v= 重载。根目录/ publish/ / 实验场镜像
// 三份都要写，否则镜像入口永远追不上。
const versionJson = JSON.stringify({ build }) + '\n';
fs.writeFileSync(path.join(ROOT, 'version.json'), versionJson);
fs.writeFileSync(path.join(OUT, 'version.json'), versionJson);

// 静态资产（立绘等）：整目录同步，避免 publish/ 缺图导致回落成 SVG
function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}
copyDir(path.join(ROOT, 'assets'), path.join(OUT, 'assets'));
// Service Worker 必须落在站点根（作用域＝整站），publish/ 与镜像各留一份。
// 它不进 build 指纹：内容不随版本变，只要逻辑没改就不该触发全量重下。
if (fs.existsSync(path.join(ROOT, 'sw.js'))) {
  fs.copyFileSync(path.join(ROOT, 'sw.js'), path.join(OUT, 'sw.js'));
}
// 源码 index.html 同步指纹：本地/无头工具吃的是源码，指纹不跟就会加载旧 js
// （并发写回旧指纹会互相踩，这里每次 sync 都强制刷成最新 build）
fs.writeFileSync(path.join(ROOT, 'index.html'), outHtml);

const refs = outHtml.match(/\?v=[^"']+/g) || [];
console.log('build:', build);
console.log('assetV:', assetV, `(${cgFiles.length} 张 CG)`);
console.log('versioned refs:', refs.length);
console.log('synced files:', JS_FILES.length + 2);

// 双版本提醒（2026-12-04 用户定：凡是改动 Web 与 APK 必须同时改）。
// 判据用「包内快照的 build」而不是 mtime——sync 每次都会重写 publish/index.html，
// 按时间比会永远报警；android/.../assets/public 那份是上次 cap sync 的产物，它的 build
// 就是上一次打进 APK 的版本。
try {
  const packed = path.join(ROOT, 'android/app/src/main/assets/public/index.html');
  if (fs.existsSync(packed)) {
    const m = /<meta name="build" content="([^"]*)"/.exec(fs.readFileSync(packed, 'utf8'));
    const inApk = m ? m[1] : '';
    if (inApk !== build) {
      console.log('⚠ APK 还没跟上：Web build ' + build + ' / 包内 ' + (inApk || '?') +
        ' —— 重打 APK 后跑 node tools/apk-sync-check.js 复核');
    }
  }
} catch (e) { /* 提醒失败不该阻断发版 */ }
if (refs.some((r) => !r.includes(build))) throw new Error('version injection failed');

// ---------- 实验场镜像（2026-11-30）----------
// 玩家是从「游戏实验场」（starlot-homestead.app.workbuddy.host/towermates/）进游戏的，
// 那里是 _publish 目录下的一份拷贝，**不是**这个仓库的 publish/ —— 只部署 towermates 域名时
// 实验场那份一直停在旧版（实测差了一整天：build d001ea9138 vs 本地 e905240eb4）。
// 每次 sync 完顺手覆盖一次，两个入口不再分叉；目录不存在就跳过（换机器/没这个工程时不报错）。
const MIRROR = 'C:/Users/admin/WorkBuddy/游戏调研/05_游戏开发/_publish/towermates';
if (fs.existsSync(MIRROR)) {
  for (const f of JS_FILES) fs.writeFileSync(path.join(MIRROR, 'js', f), js[f]);
  fs.writeFileSync(path.join(MIRROR, 'css', 'style.css'), css);
  fs.writeFileSync(path.join(MIRROR, 'index.html'), outHtml);
  fs.writeFileSync(path.join(MIRROR, 'version.json'), versionJson);
  copyDir(path.join(ROOT, 'assets'), path.join(MIRROR, 'assets'));
  if (fs.existsSync(path.join(ROOT, 'sw.js'))) fs.copyFileSync(path.join(ROOT, 'sw.js'), path.join(MIRROR, 'sw.js'));
  console.log('mirror:', MIRROR);
}

// ---------- 收尾提醒（2026-12-04）----------
// 教训：04:00 那轮 sync + 部署都做了，唯独忘了提交 publish/ 与 version.json，
// 下一轮开轮看到脏树，差点按「别人在改」走谨慎模式——自家的半成品被当成别人的占用。
// 根因是「同一份代码两份拷贝」（源码 / publish），而提交这一步没有量具盯着。
// 这里把该 add 的路径直接打出来，复制粘贴即可；仍不自动 commit（多会话共享 index，
// 自动 add 会把别人的改动一起卷进去）。
console.log('');
console.log('⚠ 本次 sync 改了源码与 publish 两份拷贝——必须同一个提交，别只提交源码：');
console.log('  git add index.html version.json ' + JS_FILES.map((f) => 'publish/js/' + f).join(' ')
  + ' publish/css/style.css publish/index.html publish/version.json');
console.log('  （新加/改过资源时另加 publish/assets/…；禁 git commit -a）');
