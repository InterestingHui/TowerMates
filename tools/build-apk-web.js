// tools/build-apk-web.js
// 把 publish/ 这份「线上静态站」改造成能塞进 APK 的 build/www。
// 用法：node tools/build-apk-web.js [--force]
//
// 为什么要改造，而不是直接把 publish/ 丢进 Capacitor：
//   ① index.html 顶部有两段**只为线上服务**的启动脚本——同步 XHR 拉 version.json 比对 build、
//      注册 Service Worker 拦截导航。离线壳里前者读的是包内文件（无害但无用），后者会让 SW
//      接管 https://localhost 的本地资源，出问题时表现为「白屏」，且没有任何排查入口。
//   ② 资源 URL 带 ?v=<指纹>。那是给浏览器缓存用的，本地 asset loader 未必肯认，
//      认不出就是整页脚本全 404 —— 白屏。
//   ③ 需要注入一份只在壳里生效的 native-bridge.js（返回键 / 常亮 / 禁长按）。
// 所以：源文件一个字都不改，改造只发生在 build/www 里。H5 与 APK 各跑各的。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'publish');
const OUT = path.join(ROOT, 'build', 'www');
const BRIDGE = path.join(__dirname, 'android', 'native-bridge.js');
const FORCE = process.argv.includes('--force');

const die = (msg) => { console.error('[build-apk-web] ✗ ' + msg); process.exit(1); };
const readBuild = (file) => {
  try {
    const m = fs.readFileSync(file, 'utf8').match(/<meta name="build" content="([^"]*)"/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
};

// ---------- 0. 前置检查：publish/ 必须与源码同版本 ----------
if (!fs.existsSync(path.join(SRC, 'index.html'))) die('publish/index.html 不存在，先跑 node tools/sync-publish.js');
const srcBuild = readBuild(path.join(SRC, 'index.html'));
const rootBuild = readBuild(path.join(ROOT, 'index.html'));
if (!srcBuild) die('publish/index.html 里没有 meta[name=build]');
if (srcBuild !== rootBuild && !FORCE) {
  die(`publish/ 已过期：源码 build=${rootBuild}，publish build=${srcBuild}。\n` +
      '  先跑 node tools/sync-publish.js 再打包；确认要用旧产物就打 --force。');
}
if (srcBuild !== rootBuild) console.warn(`[build-apk-web] ! 用的是过期产物 ${srcBuild}（源码 ${rootBuild}），--force 已生效`);

// ---------- 1. 清空并复制（不复制 sw.js）----------
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}
for (const f of ['index.html', 'css', 'js', 'assets', 'version.json']) {
  const s = path.join(SRC, f);
  if (!fs.existsSync(s)) die(`publish/${f} 缺失`);
  if (fs.statSync(s).isDirectory()) copyDir(s, path.join(OUT, f));
  else fs.copyFileSync(s, path.join(OUT, f));
}
// sw.js 故意不带：见文件头 ①

// ---------- 2. index.html 改造 ----------
let html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
const before = html.length;

// 2a. 摘掉 Service Worker 注册块（整段 <script>…</script>）
const swRe = /<script>\s*\/\/\s*Service Worker：[\s\S]*?<\/script>\s*/;
if (!swRe.test(html)) die('没找到 SW 注册块——index.html 结构变了，先看这里再打包');
html = html.replace(swRe, '');

// 2b. 剥掉资源指纹（?v=xxxxxxxx）。注意 og:image 里是 &v=1201，不是这个模式，不受影响。
html = html.replace(/(\?v=)[0-9a-f]{6,12}\b/g, '');

// 2c. 注入 native-bridge.js（放在所有游戏脚本之后）
if (!/<\/body>/.test(html)) die('index.html 没有 </body>');
html = html.replace(/<\/body>/, '  <script src="js/native-bridge.js"></script>\n</body>');

fs.writeFileSync(path.join(OUT, 'index.html'), html);
if (!fs.existsSync(BRIDGE)) die('tools/android/native-bridge.js 不存在');
fs.copyFileSync(BRIDGE, path.join(OUT, 'js', 'native-bridge.js'));

// ---------- 3. 自检 ----------
const outHtml = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
const errs = [];
if (/serviceWorker/.test(outHtml)) errs.push('SW 注册还在');
if (/\?v=[0-9a-f]{6,}/.test(outHtml)) errs.push('还有 ?v= 指纹');
if (!/js\/native-bridge\.js/.test(outHtml)) errs.push('native-bridge 没注入');
if (fs.existsSync(path.join(OUT, 'sw.js'))) errs.push('sw.js 被带进来了');

// 所有本地引用必须落地；外部 URL 一律不许出现在真正会发起请求的位置
const refs = [...outHtml.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
for (const r of refs) {
  if (/^(https?:)?\/\//.test(r)) { errs.push('外部引用: ' + r); continue; }
  if (/^(#|data:|javascript:|mailto:)/.test(r)) continue;
  const clean = r.split('?')[0].split('#')[0];
  if (clean && !fs.existsSync(path.join(OUT, clean))) errs.push('引用缺失: ' + r);
}
// 脚本清单必须齐（少一个模块就是白屏）
const jsFiles = fs.readdirSync(path.join(OUT, 'js')).filter((f) => f.endsWith('.js')).sort();
const expected = fs.readdirSync(path.join(SRC, 'js')).filter((f) => f.endsWith('.js')).sort();
for (const f of expected) if (!jsFiles.includes(f)) errs.push('js 缺: ' + f);

// ---------- 4. 统计 ----------
function dirSize(d) {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    n += e.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return n;
}
const mb = (n) => (n / 1048576).toFixed(2) + ' MB';

if (errs.length) { errs.forEach((e) => console.error('  ✗ ' + e)); die(`${errs.length} 项自检不过`); }

console.log('[build-apk-web] ✓ build/www 就绪');
console.log('  build      :', srcBuild);
console.log('  index.html :', before, '→', outHtml.length, '字节（剥指纹 + 去 SW + 注入桥）');
console.log('  js 模块    :', jsFiles.length, '（含 native-bridge）');
console.log('  www 体积   :', mb(dirSize(OUT)));
console.log('  本地引用   :', refs.filter((r) => !/^(https?:)?\/\//.test(r)).length, '条，全部落地');
console.log('  外链请求   : 0');
