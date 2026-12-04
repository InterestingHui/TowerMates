// 小游戏版式量具：把 wxgame 的 canvas 版封面/选塔/立誓真正渲染出来，落成 png 看版式。
//
// 为什么需要：小游戏里 DOM+CSS 全不生效，这些屏是 main-entry 手绘的。改完肉眼没法验
// （真机要上传 + 扫码），所以用浏览器 + wx 替身把同一份代码跑起来截图。
//
// 关键坑（第一次做就踩了）：浏览器里 `window.document` 是只读的，main-entry 那句
// `g.document = shim.document` 会被静默丢掉，游戏代码里的裸 `document` 仍然指向真 DOM
// → `$('tabMain')` 拿到 null，整包在加载期就抛错。解法：把打好的包放进一个函数作用域，
// 用形参 `document` / `window` 把它们遮住（只遮这两个：rAF / navigator / location 必须
// 留真身，遮了 rAF 会撞上 shim 自引用那个 RangeError 老坑）。
//
// 用法：
//   node tools/wxgame-shot.js                  # 出 title / tower / vow 三张
//   node tools/wxgame-shot.js --stage=title    # 只出一张
// 产物：.workbuddy/wxgame-<stage>.png
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, '.workbuddy');
const SHOTDIR = path.join(ROOT, 'tools/wxgame-shot');
const esbuild = require(path.join(ROOT, 'wechat/ci/node_modules/esbuild'));

const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('! 没找到 Chrome/Edge，跳过版式截图'); process.exit(0); }

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(SHOTDIR, { recursive: true });

const COMMON = { bundle: true, format: 'iife', target: 'es2019', platform: 'browser', logLevel: 'error' };

(async () => {
// 1) shim 单独打一份，挂到 window.__DOMSHIM__（下面 main 包的形参从它取）
await esbuild.build({
  ...COMMON,
  stdin: {
    contents: "window.__DOMSHIM__ = require('./src/dom-shim.js');",
    resolveDir: path.join(ROOT, 'wechat/wxgame'),
    loader: 'js',
  },
  outfile: path.join(SHOTDIR, 'shim.bundle.js'),
});

// 2) main 打包：dom-shim 换成「取 window.__DOMSHIM__」，保证两份是同一个实例
const mainFile = path.join(SHOTDIR, 'wxgame.bundle.js');
const built = await esbuild.build({
  ...COMMON,
  entryPoints: [path.join(ROOT, 'wechat/wxgame/src/main-entry.js')],
  write: false,
  plugins: [{
    name: 'reuse-shim',
    setup(b) {
      b.onResolve({ filter: /dom-shim\.js$/ }, () => ({ path: 'dom-shim', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        // 注意用 globalThis：包在 wrapper 里时裸 window 已经被遮成 shim.window 了
        contents: 'module.exports = globalThis.__DOMSHIM__;', loader: 'js',
      }));
    },
  }],
});
const code = built.outputFiles[0].text;
fs.writeFileSync(mainFile,
  '(function(document, window){\n' + code +
  '\n})(window.__DOMSHIM__.document, window.__DOMSHIM__.window);\n');
console.log('[shot] bundle:', (code.length / 1024).toFixed(0) + 'KB');

// 3) 逐屏截
const stages = arg('stage', 'title,tower,vow').split(',').map((s) => s.trim()).filter(Boolean);
const url = 'file:///' + path.join(ROOT, 'tools/wxgame-shot.html').replace(/\\/g, '/');
let bad = 0;
for (const stage of stages) {
  const out = path.join(OUT_DIR, 'wxgame-' + stage + '.png');
  try { fs.unlinkSync(out); } catch (e) {}
  const r = spawnSync(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--allow-file-access-from-files', '--force-device-scale-factor=2',
    '--window-size=390,844', '--virtual-time-budget=6000',
    '--screenshot=' + out,
    url + '?stage=' + stage,
  ], { cwd: ROOT, encoding: 'utf8' });
  if (fs.existsSync(out)) {
    console.log('[shot]', stage, '->', path.relative(ROOT, out), (fs.statSync(out).size / 1024).toFixed(0) + 'KB');
  } else {
    bad++;
    console.log('[shot]', stage, 'FAIL', (r.stderr || '').split('\n').slice(-3).join(' '));
  }
}
process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('[shot] FAIL', e && e.message || e); process.exit(1); });
