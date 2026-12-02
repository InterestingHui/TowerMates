// 单场景探针：起一个临时服务器 → 跑一个 shot.html 场景 → 关服务器。
// 给 regress 之外的快速验证用，避免为了看一个场景跑全套回归。
// 用法：node tools/probe-one.js sword
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 8900 + (process.pid % 90);
const scene = process.argv[2] || 'start';
// 第二参可给宽度：`node tools/probe-one.js shop 320`——窄屏读数不靠改探针源码。
const W = Number(process.argv[3]) || 430;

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
    `http://127.0.0.1:${PORT}/tools/shot.html?scene=${scene}&w=${W}`,
  ];
  const p = spawnSync(CHROME, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const t = p.stdout || '';
  const m = /<pre id="err">([\s\S]*?)<\/pre>/.exec(t);
  if (!m) console.log('（没有 err 块）status=' + p.status + ' bytes=' + t.length + '\n' + t.slice(0, 400));
  else console.log(m[1] === '' ? '（err 块为空）status=' + p.status : m[1]);
  server.close();
});
