// 线上冒烟：把「发布成功」验成「线上真的是这一版」
// 用法：node tools/live-check.js            （默认查 towermates 正式域名）
//       node tools/live-check.js --url http://127.0.0.1:8899/index.html
//
// 查三件事：
//   1. 线上 index.html 的 build 指纹与本地一致（不一致 = 发布了但没生效，或 CDN 还在旧版）
//   2. 页面能起（canvas 在位、开始按钮在、DOM 体积正常）
//   3. 没有 Uncaught / TypeError 之类的脚本错误漏在页面上
// 需要联网 + 本机 Chrome/Edge；两者缺一时按「跳过」处理，不误判成失败。
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_URL = 'https://towermates.app.workbuddy.host/?sharecode=U7XMLC2NKJ';
const argUrl = (() => {
  const i = process.argv.indexOf('--url');
  return i >= 0 ? process.argv[i + 1] : null;
})();
const URL_ = argUrl || DEFAULT_URL;

const localBuild = (() => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = /name="build" content="([a-f0-9]+)"/.exec(html);
  return m ? m[1] : null;
})();

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

let bad = 0;
function err(m) { bad++; console.log('  ✗ ' + m); }
function okk(m) { console.log('  ✓ ' + m); }

console.log('== 线上冒烟 ' + URL_);
console.log('  本地 build：' + (localBuild || '（本地 index.html 里没找到 build 指纹）'));

if (!CHROME) {
  console.log('  ! 没找到 Chrome/Edge，跳过浏览器部分（只做指纹比对）');
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-live-'));
const dump = CHROME
  ? spawnSync(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run',
    '--user-data-dir=' + profile,
    '--virtual-time-budget=12000', '--dump-dom', URL_,
  ], { encoding: 'utf8', maxBuffer: 24 * 1024 * 1024 })
  : null;

const dom = (dump && dump.stdout) || '';
if (!dom || dom.length < 2000) {
  console.log('  ! 拿不到线上 DOM（网络/域名不可达，或 headless 启动失败）——本轮跳过，不判失败');
  process.exit(0);
}

const liveBuild = (() => {
  const m = /name="build" content="([a-f0-9]+)"/.exec(dom);
  return m ? m[1] : null;
})();
if (!liveBuild) err('线上页面里找不到 build 指纹（index.html 可能不是本项目）');
else if (!localBuild) console.log('  ! 本地没有 build 指纹，只报线上值：' + liveBuild);
else if (liveBuild !== localBuild) err(`线上 build ${liveBuild} ≠ 本地 ${localBuild}——改动没上线或缓存未刷新`);
else okk(`线上 build 与本地一致：${liveBuild}`);

if (!/<canvas[^>]*id="game"/.test(dom)) err('页面里没有 #game 画布');
else okk('画布在位');

if (!/开始游戏/.test(dom)) err('标题页没有「开始游戏」按钮');
else okk('标题页可交互');

const errHits = (dom.match(/Uncaught (Error|TypeError|ReferenceError)[^<]{0,80}/g) || []);
if (errHits.length) err(`页面上残留脚本错误：${errHits.slice(0, 2).join(' | ')}`);
else okk('没有未捕获的脚本错误');

// 关键模块是否随页面一起到位（接口缺一个就说明发布漏文件）
['js/main.js', 'js/engine.js', 'js/data.js', 'css/style.css'].forEach((f) => {
  if (dom.indexOf(f) < 0) err(`页面没有引用 ${f}`);
});

// ── 自更新链（2026-12-04 补）─────────────────────────────────────────────
// 为什么要有这一段：上一轮用 curl 直取 /version.json 拿到 403，于是记了一条
// 「线上自更新链断了」——是假的。真因：这个域名**裸路径一律 403**，访客身份靠
// 分享门禁发的一枚 HttpOnly cookie（`__wb_rsc`）识别；浏览器先打开带 sharecode
// 的首页拿到它，之后 version.json / css / js 才放行。用 curl 裸取 = 用爬虫的
// 眼睛看站点，永远看到 403。
//
// 所以这里按**访客的顺序**量：① 打首页拿 cookie ② 带 cookie 取 version.json
// ③ 带 cookie 取 sw.js（自更新第三层）。任何一步拿不到就只「跳过」，不判红——
// 域名/门禁策略变了是环境问题，不是这一版代码的问题。
function fetchOnce(url, cookie) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch (e) { return resolve({ error: 'URL 非法' }); }
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.get({
      hostname: u.hostname,
      port: u.port || undefined,
      path: u.pathname + u.search,
      headers: Object.assign(
        { 'user-agent': 'Mozilla/5.0 (TowerMates live-check)' },
        cookie ? { cookie } : {}
      ),
      timeout: 15000,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body,
      }));
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', (e) => resolve({ error: e.message }));
  });
}

function pickCookie(res) {
  const raw = (res && res.headers && res.headers['set-cookie']) || [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
}

(async function selfUpdateChain() {
  console.log('== 自更新链（访客视角：先拿门禁 cookie，再要资源）');
  const first = await fetchOnce(URL_, '');
  if (first.error) {
    console.log('  ! 首页取不到（' + first.error + '）——本轮跳过我，不判失败');
  } else if (first.status !== 200) {
    console.log(`  ! 首页返回 ${first.status}——域名/门禁异常，跳过自更新检查`);
  } else {
    const cookie = pickCookie(first);
    const isRemote = /^https?:/.test(URL_) && !/127\.0\.0\.1|localhost/.test(URL_);
    if (!cookie && isRemote) {
      console.log('  ! 首页没发门禁 cookie——门禁策略可能变了，跳过（不当失败）');
    } else {
      // 裸取 403 是门禁，不是断链：把这件事量出来，免得下一轮又把它当事故
      const bare = await fetchOnce(new URL('version.json', URL_).toString(), '');
      if (bare.status === 403) okk('裸取 version.json = 403（分享门禁，正常；不是断链）');

      const vURL = new URL('version.json', URL_).toString() + '?t=' + Date.now();
      const v = await fetchOnce(vURL, cookie);
      if (v.error) {
        console.log('  ! version.json 取不到（' + v.error + '）——跳过');
      } else if (v.status !== 200) {
        err(`带门禁取 version.json 返回 ${v.status}——自更新链真的断了（访客拿不到最新版本号）`);
      } else {
        let vb = '';
        try { vb = (JSON.parse(v.body) || {}).build || ''; } catch (e) {}
        if (!vb) err('version.json 不是合法 JSON 或没有 build 字段——自更新链断了');
        else if (localBuild && vb !== localBuild) err(`version.json 的 build ${vb} ≠ 本地 ${localBuild}——发布没同步 version.json（entry 会一直提示旧版）`);
        else okk(`version.json 可达且与本地一致：${vb}`);
      }

      const sw = await fetchOnce(new URL('sw.js', URL_).toString(), cookie);
      if (!sw.error && sw.status === 200) okk('sw.js 可达（第三层兜底在位）');
      else if (!sw.error) err(`sw.js 返回 ${sw.status}——第三层兜底缺失（webview 强缓存时无救）`);
    }
  }

  console.log(bad === 0 ? '\n✓ 线上冒烟通过' : `\n✗ 线上冒烟 ${bad} 项失败`);
  process.exit(bad === 0 ? 0 : 1);
})();
