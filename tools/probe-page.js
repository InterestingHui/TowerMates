// 通用「页面探针」驱动：起临时服务器 → 用无头 Chrome 打开任意探针页 → 把 <pre id="out">
// 里的 PASS/FAIL 行打到 stdout → 关服务器。
// 与 probe-one.js 的分工：那个只跑 tools/shot.html 的场景；这个跑任何自带断言的 html 探针。
// 用法：node tools/probe-page.js _critter-scare-probe.html [extraQuery]
// 退出码：0 = 全部 PASS；1 = 有 FAIL / 读不到结果 / 起不来。
// 必须异步 spawn：本进程同时是服务器宿主，spawnSync 会把事件循环钉死（见 probe-one.js 头注释）。
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PORT = 9000 + (process.pid % 90);
const page = process.argv[2];
if (!page) { console.error('用法：node tools/probe-page.js <探针页相对 tools/ 的文件名> [extraQuery]'); process.exit(1); }
const extra = process.argv[3] || '';
// 可选：`--shot=<文件名>` 只截图，不读 #out（目检用；结果落 tools/out/）
const shotArg = process.argv.slice(2).find((a) => a.indexOf('--shot=') === 0);
const SHOT = shotArg ? path.join(__dirname, 'out', shotArg.slice(7)) : '';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg',
};
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(ROOT, url === '/' ? 'index.html' : url);
  fs.readFile(file, (err, data) => {
    if (err) { console.error('404 ' + url + ' → ' + file); res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

server.listen(PORT, '127.0.0.1', () => {
  if (!CHROME) { console.error('找不到 Chrome / Edge，探针无法运行'); server.close(); process.exit(1); }
  const url = page.indexOf('/') === 0
    ? `http://127.0.0.1:${PORT}${page}${extra ? '?' + extra : ''}`
    : `http://127.0.0.1:${PORT}/tools/${page}${extra ? '?' + extra : ''}`;
  const args = [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
    '--hide-scrollbars', '--window-size=430,900',
    '--user-data-dir=' + path.join(require('os').tmpdir(), 'tm-page-' + process.pid),
    '--virtual-time-budget=40000',
  ];
  if (SHOT) { fs.mkdirSync(path.dirname(SHOT), { recursive: true }); args.push('--screenshot=' + SHOT); }
  else args.push('--dump-dom');
  args.push(url);
  const p = spawn(CHROME, args, { windowsHide: true });
  let out = '';
  let errtxt = '';
  p.stdout.on('data', (d) => { if (out.length < 8 * 1024 * 1024) out += d; });
  p.stderr.on('data', (d) => { if (errtxt.length < 4000) errtxt += d; });
  const killer = setTimeout(() => { try { p.kill(); } catch (e) { /* 已退 */ } }, 120000);
  const bye = (code) => { clearTimeout(killer); server.close(); process.exit(code); };
  p.on('error', (e) => { console.error('起 chrome 失败：' + e.message); bye(1); });
  p.on('close', (code) => {
    if (SHOT) {
      const size = fs.existsSync(SHOT) ? fs.statSync(SHOT).size : 0;
      console.log((size > 8000 ? '✓ ' : '✗ ') + SHOT + ' ' + (size / 1024).toFixed(0) + 'KB');
      return bye(size > 8000 ? 0 : 1);
    }
    const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(out);
    const done = /data-done="(OK|FAIL)"/.exec(out);
    if (!m) {
      console.error('（读不到 #out）status=' + code + ' bytes=' + out.length);
      if (errtxt) console.error(errtxt.slice(0, 600));
      return bye(1);
    }
    console.log(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim());
    bye(done && done[1] === 'OK' ? 0 : 1);
  });
});
