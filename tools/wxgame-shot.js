// 小游戏版式量具：把 wxgame 的 canvas 版界面真正渲染出来，落成 png 看版式。
//
// 为什么需要：小游戏里 DOM+CSS 全不生效，这些屏是 main-entry 手绘的。改完肉眼没法验
// （真机要上传 + 扫码），所以用浏览器 + wx 替身把同一份代码跑起来截图。
//
// 为什么用 CDP 而不是 --screenshot --virtual-time-budget：
// 游戏里有两处「永不结束」的循环（Renderer 的 rAF、main-entry 的合成定时器），
// 虚拟时间模式下 Chrome 永远等不到 idle，进程直接挂死（实测 budget=3000 就卡住）。
// 所以：CDP 导航 → 真实 sleep → Page.captureScreenshot。
//
// 关键坑（第一次做就踩了）：浏览器里 `window.document` 是只读的，main-entry 那句
// `g.document = shim.document` 会被静默丢掉，游戏代码里的裸 `document` 仍然指向真 DOM
// → `$('tabMain')` 拿到 null，整包在加载期就抛错。解法：把打好的包放进一个函数作用域，
// 用形参 `document` / `window` 把它们遮住（只遮这两个：rAF / navigator / location 必须
// 留真身，遮了 rAF 会撞上 shim 自引用那个 RangeError 老坑）。
//
// 用法：
//   node tools/wxgame-shot.js                  # 出 title / tower / vow / game 四张
//   node tools/wxgame-shot.js --stage=game     # 只出一张
// 产物：.workbuddy/wxgame-<stage>.png
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, '.workbuddy');
const SHOTDIR = path.join(ROOT, 'tools/wxgame-shot');
const esbuild = require(path.join(ROOT, 'wechat/ci/node_modules/esbuild'));

const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('! 没找到 Chrome/Edge，跳过版式截图'); process.exit(0); }

const COMMON = { bundle: true, format: 'iife', target: 'es2019', platform: 'browser', logLevel: 'error' };

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(SHOTDIR, { recursive: true });

  // 1) shim 单独打一份，挂到 window.__DOMSHIM__（main 包的形参从它取，保证同一个实例）
  await esbuild.build({
    ...COMMON,
    stdin: {
      contents: "window.__DOMSHIM__ = require('./src/dom-shim.js');",
      resolveDir: path.join(ROOT, 'wechat/wxgame'),
      loader: 'js',
    },
    outfile: path.join(SHOTDIR, 'shim.bundle.js'),
  });

  // 2) main 打包：dom-shim 换成「取 globalThis.__DOMSHIM__」，再用形参遮住 document / window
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
  fs.writeFileSync(path.join(SHOTDIR, 'wxgame.bundle.js'),
    '(function(document, window){\n' + code +
    '\n})(window.__DOMSHIM__.document, window.__DOMSHIM__.window);\n');
  console.log('[shot] bundle:', (code.length / 1024).toFixed(0) + 'KB');
  // 2026-12-13 14:3x：只重打、不截图。自测/冒烟这类量具跑的是这份副本，
  // 副本 11:54 之后就没再重打过 ⇒ 新导出的 `__tm.shopBuy` 在自测里读不到，
  // 报成「买货没扣钱」的假红。任何量具开跑前先用它把副本对齐源码。
  if (process.argv.includes('--build-only')) { console.log('[shot] build-only：只重打，不进 Chrome'); process.exit(0); }

  // 3) 起 Chrome（CDP）
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-wxshot-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--allow-file-access-from-files', '--mute-audio',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });

  const kill = () => { try { chrome.kill(); } catch (e) {} };
  process.on('exit', kill);

  let ws = null;
  try {
    let list = null;
    for (let i = 0; i < 80 && !list; i++) {
      try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {}
      if (!list) await sleep(200);
    }
    if (!list) throw new Error('CDP 没起来');

    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (method, params) => new Promise((res) => {
      const i = ++id;
      pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    const E = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        throw new Error('页面内异常：' + String((d.exception && d.exception.description) || d.text).split('\n')[0]);
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };

    await send('Page.enable');
    await send('Runtime.enable');
    // 设备参数显式钉死：--window-size 在 headless 里不保证等于 innerWidth（老坑）
    // --w= / --h= 可换屏宽（320×480 是最窄档，灰字折行只在那一档才露馅）
    await send('Emulation.setDeviceMetricsOverride', {
      width: Number(arg('w', '390')), height: Number(arg('h', '844')), deviceScaleFactor: 2, mobile: true,
    });

      const stages = arg('stage', 'title,tower,vow,game').split(',').map((s) => s.trim()).filter(Boolean);
      const url = 'file:///' + path.join(ROOT, 'tools/wxgame-shot.html').replace(/\\/g, '/')
        + '?w=' + arg('w', '390') + '&h=' + arg('h', '844');

    for (const stage of stages) {
      await send('Page.navigate', { url: url + '&stage=' + stage });
      // 等「这一屏自己的热区」出来，别一律等标题——tower/vow 阶段标题热区已经清空了
      const want = { title: 'title', tower: 'tower', vow: 'vow', game: 'game', dialog: 'game', board: 'title', broken: 'title', oldworld: 'title', hintbook: 'book', cfg: 'cfg' }[stage] || 'title';
      let ready = false;
      for (let i = 0; i < 60 && !ready; i++) {
        await sleep(150);
        if (want === 'game') {
          // 光看 Engine.state() 不够：开局那一刻可能是「塔门→立誓」的中间态，
            // 拿到的是还没进塔的 state。以「棋盘矩形被算出来」为准（只有真的画了棋盘才会写）。
            ready = await E('!!(window.__TM_BOARD__ && window.__TM_BOARD__().w > 0)').catch(() => false);
        } else if (want === 'cfg') {
          // 设置页自绘行：热区表 ov 里出现 cfgHintBook 才算那一屏真的画出来了
          ready = await E("(function(){try{var a=(window.__TM_HITBOXES__&&window.__TM_HITBOXES__())||{};return (a.ov||[]).some(function(h){return h.id==='cfgHintBook'})}catch(e){return false}})()").catch(() => false);
        } else if (want === 'book') {
          // 重看簿：判据不能是「热区里有按钮」（这份 shim 的 $() 会惰性补节点，判在不在全是失真），
          // 按 `hintBookOverlay.classList.contains('show')` 算——与 main-entry 的 `overlayShown()` 同一把尺。
          // 别读 `className`：shim 那边 classList.add 不会回写 className 属性（第一版就是这么假红的）。
          ready = await E("(function(){try{var o=window.__DOMSHIM__.document.getElementById('hintBookOverlay');"
            + "return !!(o && o.classList && o.classList.contains('show'))}catch(e){return false}})()").catch(() => false);
        } else {
          ready = await E('!!(window.__TM_HITBOXES__ && window.__TM_HITBOXES__().' + want + '.length)').catch(() => false);
        }
      }
      if (!ready) {
        // 「没画出来」这句话本身零信息：补一句现场读数（在哪个浮层、热区里有什么、棋盘算出来没有）。
        // 2026-12-14 21:0x 加——第一次跑 hintbook 就卡在这，光看「热区没出现」查不出是哪一步断的。
        const diag = await E('JSON.stringify({board:(window.__TM_BOARD__&&window.__TM_BOARD__().w)||0,'
          + 'ov:(window.__TM_HITBOXES__&&window.__TM_HITBOXES__().ov||[]).map(function(h){return h.id}).join(","),'
          + 'shown:["cfgOverlay","hintBookOverlay"].filter(function(k){var o=window.__DOMSHIM__.document.getElementById(k);'
          + 'return o&&o.classList&&o.classList.contains("show")}).join(",")})').catch((e) => 'diag ERR ' + e.message);
        console.log('[shot] diag', stage, diag);
        throw new Error(stage + '：目标屏没画出来（热区/开局状态没出现）');
      }
      // 标题屏入场是 1.6s 错峰（底图 1.4s 淡入 + 各件上浮）：等落定再拍，别把半透明帧当基线
      if (stage === 'title' || stage === 'broken' || stage === 'oldworld') {
        for (let i = 0; i < 30; i++) {
          const on = await E('!!(window.__TM_TITLE__ && window.__TM_TITLE__().on)').catch(() => false);
          if (!on) break;
          await sleep(100);
        }
      }
      // --taps=N：到屏后再点多几下（对白要往后翻才有人物立绘）
      const taps = Number(arg('taps', '0')) || 0;
      for (let k = 0; k < taps; k++) { await E('window.__wxTap(195, 720)'); await sleep(320); }
      await sleep(600);   // 让渲染循环多跑几帧

      // --eval="<expr>"：把页面里的一个表达式求值打出来（看「这一屏到底画了什么」用，
      // 比截图猜字快）。返回 undefined 也照打，方便区分「没这个变量」与「值是空」。
      const ev = arg('eval', '');
      if (ev) console.log('[eval]', stage, JSON.stringify(await E(ev).catch((e) => 'ERR ' + e.message)));

      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const data = shot.result && shot.result.data;
      if (!data) throw new Error(stage + '：截图失败');
      const out = path.join(OUT_DIR, 'wxgame-' + stage + (Number(arg('w', '390')) === 390 ? '' : '@' + arg('w', '390')) + '.png');
      fs.writeFileSync(out, Buffer.from(data, 'base64'));
      console.log('[shot]', stage, '->', path.relative(ROOT, out), (fs.statSync(out).size / 1024).toFixed(0) + 'KB');
    }
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
  }
})().catch((e) => { console.error('[shot] FAIL', e && e.message || e); process.exit(1); });
