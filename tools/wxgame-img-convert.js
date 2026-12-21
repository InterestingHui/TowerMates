// 把 webp 资产转成 .png / .jpg —— 不是为了压缩，是因为**微信上传器会裁掉 .webp 文件**。
//
// 背景（2026-12-08 实测）：miniprogram-ci 的「未引用文件分析」只保留它认识的扩展名；
// 同样目录下 .webp 全被丢掉、.jpg 照留。测法：往 assets/portraits 放一个 94KB 的 .jpg 探针，
// 包体立刻 +94KB；放 .webp 的（162 个小人 + 34 张 CG）一个都没进包。
//
// 机器上没有 ffmpeg / ImageMagick，所以用 headless Chrome 的 canvas 解码 webp 再编码：
// — 有 alpha 的（小人、立绘）→ png；照片类（CG）→ jpg（体积小一半以上）
//
// 用法：
//   node tools/wxgame-img-convert.js                 # 小人+立绘 → png，CG → jpg
//   node tools/wxgame-img-convert.js --only=minions
// 产物：wechat/wxgame/assets/**（替换 webp 同名的 png/jpg）+ wechat/wxgame/assets-ext.js（改名表）
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PKG = path.join(ROOT, 'wechat/wxgame');
const CACHE = path.join(PKG, 'assets');
const SRC = path.join(ROOT, 'assets');

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('! 没找到 Chrome'); process.exit(1); }

const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};
const ONLY = arg('only', 'minions,portraits,share,cg');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

// 每类：源目录 / 目标目录 / 输出格式 / 最大宽度
const JOBS = {
  minions: { dir: 'minions', out: 'assets/minions', mime: 'image/png', maxW: 96 },
  // Boss 棋盘图标（2026-12-11 补进 JOBS）：此前这 7 张 png 是手工转的，
  // 换图时没人记得重转，小游戏一直拿旧图——assets-ext.js 有映射但 JOBS 没有任务。
  bosses: { dir: 'bosses', out: 'assets/bosses', mime: 'image/png', maxW: 192 },
  // 立绘体积大（10 张 ~1.8MB），放主包会把 4MB 撑破 ⇒ 单独一个「界面」分包，开对白时才用
  portraits: { dir: 'portraits', out: 'pkg/ui', mime: 'image/png', maxW: 280, subpkg: 'ui' },
  // 转发卡（2026-12-14）：CG 全是 860×1800（1:2.09），微信转发卡按 **5:4 裁中间 38%**——
  // 整批 CG 里没有一张是按 5:4 构图的（竖屏给 CG 播放器用的），于是另裁一张 5:4 的卡。
  // 这张卡是「分享出去的第一眼」，所以跟着 CG 一起走转码，别让它成为下一个手工漏转。
  share: { dir: 'share', out: 'assets/share', mime: 'image/jpeg', maxW: 800, quality: 0.9 },
  cg: { dir: 'cg', out: 'pkg', mime: 'image/jpeg', maxW: 800, quality: 0.58, split: true },
};

(async () => {
  // 1) 先算清单：每类要转哪些文件
  const plan = [];
  for (const key of ONLY.split(',').map((s) => s.trim())) {
    const job = JOBS[key];
    if (!job) continue;
    const srcDir = path.join(SRC, job.dir);
    if (!fs.existsSync(srcDir)) continue;
    for (const name of fs.readdirSync(srcDir)) {
      if (!/\.webp$/i.test(name)) continue;
      plan.push({ key, name, job, srcPath: path.join(srcDir, name) });
    }
  }
  if (!plan.length) { console.log('没有要转的 webp'); return; }

  // CG 分成两个分包（按体积均分）
  const cgFiles = plan.filter((p) => p.key === 'cg').sort((a, b) => fs.statSync(b.srcPath).size - fs.statSync(a.srcPath).size);
  const binsTwo = [{ idx: 0, bytes: 0, files: [] }, { idx: 1, bytes: 0, files: [] }];
  for (const p of cgFiles) {
    binsTwo.sort((a, b) => a.bytes - b.bytes);
    binsTwo[0].bytes += fs.statSync(p.srcPath).size;
    binsTwo[0].files.push(p);
  }
  binsTwo.forEach((b) => b.files.forEach((p) => { p.binIndex = b.idx; }));

  // 2) 起 Chrome 开一个 file:// 页面（同源才能读本地图）
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-img-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--allow-file-access-from-files',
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
    await send('Page.navigate', { url: 'file:///' + path.join(ROOT, 'tools/wxgame-img-convert.html').replace(/\\/g, '/') });
    await sleep(600);

    // 3) 逐批转（一次 8 张，避免一次返回几十 MB 的 base64）
    // 注意：改名表要**并进**已有的，不能整体覆盖——只跑 --only=portraits 时会把小人/CG 的条目冲掉
    let map = {};
    try {
      const prev = require(path.join(PKG, 'assets-ext.js'));
      if (prev && typeof prev === 'object') map = { ...prev };
    } catch (e) {}
    const conv = async (batch) => E(`window.__conv(${JSON.stringify(batch)})`);
    for (let i = 0; i < plan.length; i += 8) {
      const batch = plan.slice(i, i + 8).map((p) => ({
        file: '../assets/' + p.job.dir + '/' + p.name,
        mime: p.job.mime, maxW: p.job.maxW || 0, q: p.job.quality || 0.8,
      }));
      const res = await conv(batch);
      for (let k = 0; k < res.length; k++) {
        const p = plan[i + k];
        if (!res[k] || !res[k].ok) { console.warn('  ! 转换失败', p.name, res[k] && res[k].err); continue; }
        const base = p.name.replace(/\.webp$/i, '');
        const ext = p.job.mime === 'image/png' ? '.png' : '.jpg';
        let dir;
        if (p.job.split) dir = path.join(PKG, 'pkg/cg' + (p.binIndex + 1));
        else dir = path.join(PKG, p.job.out);
        fs.mkdirSync(dir, { recursive: true });
        const target = path.join(dir, base + ext);
        fs.writeFileSync(target, Buffer.from(res[k].data, 'base64'));
        map[p.name] = (p.job.split
          ? 'pkg/cg' + (p.binIndex + 1) + '/'
          : (p.job.subpkg ? 'pkg/' + p.job.subpkg + '/' : 'assets/' + p.job.dir + '/')) + base + ext;
      }
      process.stdout.write('.');
    }
    console.log('');

    fs.writeFileSync(path.join(PKG, 'assets-ext.js'),
      '// auto-generated by tools/wxgame-img-convert.js：webp 改名表（上传器不收 .webp）\n' +
      // 2026-12-21：行李表从每行缩进 1 格改为紧凑 JSON（省 ~1KB 主包配额；4MB 余量只剩 7.7KB 时顶红）
      'module.exports = ' + JSON.stringify(map) + ';\n');
    console.log('[img] 转换完成', Object.keys(map).length, '张，改名表已写入 assets-ext.js');
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    kill();
  }
})().catch((e) => { console.error('[img] FAIL', e && e.message); process.exit(1); });
