// 单场景探针：起一个临时服务器 → 跑一个 shot.html 场景 → 关服务器。
// 给 regress 之外的快速验证用，避免为了看一个场景跑全套回归。
// 用法：node tools/probe-one.js sword
//      node tools/probe-one.js shop 320     ← 第二参给宽度，窄屏读数不靠改源码
// 退出码：0 = 量到了（err 块可能有内容也可能为空）/ 1 = 没量到（没有 err 块 / 起不来 chrome / 超时）。
// **必须走异步 spawn**：本进程同时是这台服务器的宿主，spawnSync 会把事件循环钉死，
// 服务器一个字节都发不出去 ⇒ chrome 拿不到页面，dump 出空串、退出码却还是 0。
// 2026-12-02 实测：spawnSync 版在 430 宽度下等 100 秒、返回 0 字节、打印「（没有 err 块）」而 exit 0 ——
// 与 10:55 抓到的 route-audit「读数失败仍印 ✓」是同一族病，故同时补上非零退出。
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8900 + (process.pid % 90);
const scene = process.argv[2] || 'start';
// 第二参可给宽度：`node tools/probe-one.js shop 320`——窄屏读数不靠改探针源码。
// 第三参可给 iframe 高度（默认 900）：`node tools/probe-one.js end 320 480`。
// 只管宽度不管高度，等于在 900 高的窗口里假装窄屏——竖向要滚几屏永远是「不用滚」。
const W = Number(process.argv[3]) || 430;
const H = Number(process.argv[4]) || 900;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(ROOT, url === '/' ? 'index.html' : url);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

server.listen(PORT, '127.0.0.1', () => {
  const args = [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
    '--user-data-dir=' + path.join(require('os').tmpdir(), 'tm-one-' + process.pid),
    '--virtual-time-budget=30000', '--dump-dom',
    `http://127.0.0.1:${PORT}/tools/shot.html?scene=${scene}&w=${W}&h=${H}`,
  ];
  if (!CHROME) { console.error('找不到 Chrome / Edge，探针无法运行'); server.close(); process.exit(1); }
  const p = spawn(CHROME, args, { windowsHide: true });
  let out = '';
  let errtxt = '';
  p.stdout.on('data', (d) => { if (out.length < 8 * 1024 * 1024) out += d; });
  p.stderr.on('data', (d) => { if (errtxt.length < 4000) errtxt += d; });
  const killer = setTimeout(() => { try { p.kill(); } catch (e) { /* 已经退了 */ } }, 90000);
  const bye = (code) => { clearTimeout(killer); server.close(); process.exit(code); };
  p.on('error', (e) => { console.error('起 chrome 失败：' + e.message); bye(1); });
  p.on('close', (code) => {
    const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(out);
    if (!m) {
      // 没有 err 块 = 这一趟什么都没量到。以前这里只打印一行就 exit 0，
      // 「空读数」和「量具坏了」长得一模一样 —— 现在一律非零。
      console.error('（没有 err 块）status=' + code + ' bytes=' + out.length);
      if (errtxt) console.error(errtxt.slice(0, 600));
      return bye(1);
    }
    console.log(m[1] === '' ? '（err 块为空）status=' + code : m[1]);
    bye(0);
  });
});
