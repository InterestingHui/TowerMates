// 落脚残影的像素量具：走四步，量「英雄身后那三格里有多少暖色像素」。
//
// 为什么要量：残影是给「找不到主人公」兜底的第二层线索，它的强度全靠目检会在缩略档上悄悄失效
// （2026-12-01 第一版 0.22α 在 1 倍屏上几乎看不见）。这里用差分法避开环境暖光：
//   ① 把勇者挪到一条全是 '.' 的长走廊起点，站定 → 量目标窗口（他右边 1–3 格）的暖色像素 = 基线
//   ② 连走四步，窗口落到他身后 → 再量一次
//   ③ 只看「增量」：环境里的火把/道具两次都在，不会贡献差值
// 阈值按实测留余量，写死在下面的 NEED 里；参数被调小（间距变大 / 寿命变短 / 透明度变低）会红。
//
// 用法：node tools/trail-check.js [--floor=40] [--width=390] [--verbose] [--shot=<png>]
//   --width 换屏幕宽度：320 是能玩的最小档（TILE 约 28），可读性最差的一档。
//   --shot 会把「走完那一刻」的棋盘局部存下来，失败时不用猜「是太淡还是根本没画」。
// 退出码 0 = 通过；1 = 不达标。需要本机 Chrome/Edge（没有则跳过，按通过处理）。
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const arg = (name, dflt) => {
  const hit = process.argv.find((a) => a.indexOf('--' + name + '=') === 0);
  return hit ? hit.split('=')[1] : dflt;
};
const FLOOR = Number(arg('floor', 40));
const WIDTH = Number(arg('width', 390));
const VERBOSE = process.argv.indexOf('--verbose') >= 0;
const SHOT = arg('shot', '');
const NEED = 45;          // 走完四步后，身后 2.7 格里至少多出这么多「比站着时更暖」的像素

if (!CHROME) {
  console.log('! 没找到 Chrome/Edge，跳过残影量具');
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
function getJSON(u) {
  return new Promise((res, rej) => {
    http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
  });
}

(async () => {
  const WEB = await freePort();
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tm-trailchk-'));
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.js'), String(WEB), ROOT], { cwd: ROOT, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--disable-extensions',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile,
    '--window-size=' + WIDTH + ',844', 'about:blank'], { stdio: 'ignore' });
  const cleanup = () => {
    try { chrome.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  };
  let ws;
  try {
    let list = null;
    for (let i = 0; i < 80 && !list; i++) {
      try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {}
      if (!list) await sleep(250);
    }
    if (!list) throw new Error('CDP 没起来');
    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0; const pending = new Map();
    ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    const E = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) throw new Error('页面内异常：' + JSON.stringify(r.result.exceptionDetails.text));
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: 'http://127.0.0.1:' + WEB + '/index.html?dev=1#demo=' + FLOOR + ',1,1' });
    await sleep(3200);

    // 找一条**全是 '.'** 的长走廊（避开楼梯/商店/怪：那些会截断行走或带来别的暖色）
    const run = JSON.parse(await E(`(()=>{
      const s=Engine.state(); const m=s.maps[s.floor];
      let best={len:0,y:0,a:0};
      for(let y=0;y<m.length;y++){
        let a=-1;
        for(let x=0;x<=m[y].length;x++){
          const ok = x<m[y].length && m[y][x]==='.';
          if(ok&&a<0)a=x;
          if((!ok||x===m[y].length)&&a>=0){ if(x-a>best.len) best={len:x-a,y:y,a:a}; a=-1; }
        }
      }
      return JSON.stringify(best);
    })()`));
    if (!run || run.len < 7) throw new Error('这层没有够长的空地走廊（找到 ' + JSON.stringify(run) + '）');

    // 站到起点，等显示位置收敛（残影 500ms 自动过期）
    await E(`(()=>{const s=Engine.state();s.x=${run.a};s.y=${run.y};return 1})()`);
    await sleep(800);

    const RECT = `(()=>{
      const r=document.getElementById('game').getBoundingClientRect();
      const cols=Renderer.getCols(), rows=Renderer.getRows();
      const t=Math.min(r.width/cols,r.height/rows);
      return JSON.stringify({tile:t,x:r.left,y:r.top,w:r.width,h:r.height});
    })()`;
    const box = JSON.parse(await E(RECT));

    // 目标窗口＝终点（起点 +4）身后 0.8–3.5 格：不取紧贴勇者的那半格，他自己有暖光。
    // 量法＝**同位置两拍差分**：走完立刻拍一张，原地站 0.9 秒（残影过期）再拍一张。
    // 两张里勇者站在同一格、身上的光一模一样，差值就只剩残影——地板花纹、火把、主角光
    // 全在减法里抵消，不用去猜「这块暖色是灯还是脚印」。
    const x0 = run.a + 0.8, x1 = run.a + 3.5;
    const BAND = () => `(()=>{
      const cv=document.getElementById('game'); const g=cv.getContext('2d');
      const t=${box.tile}, cols=Renderer.getCols();
      const sc=cv.width/(t*cols);
      const px0=Math.round(${x0}*t*sc), px1=Math.round(${x1}*t*sc);
      const py0=Math.round(${run.y}*t*sc), py1=Math.round((${run.y}+1)*t*sc);
      const d=g.getImageData(Math.max(0,px0),Math.max(0,py0),Math.max(1,px1-px0),Math.max(1,py1-py0)).data;
      const v=[]; for(let i=0;i<d.length;i+=4) v.push(d[i]-d[i+2]);   // 暖度＝红−蓝
      return v;
    })()`;

    // 连走四步。步间隔 120ms（≈触屏连走的节奏）：4×120=480ms < 残影寿命 500ms——
    // 拍照那一刻四个落脚点全都活着。旧间隔 170ms 时第四步拍前已 680ms，前两点过期，
    // 窗口里只剩 1 个点（差分 20 < 45，2026-12-11 假红）。
    for (let i = 0; i < 4; i++) {
      await E('__tm.act(1,0)');
      await sleep(120);
    }
    await sleep(60);
    await E('window.__bandTrail = ' + BAND());
    if (SHOT) {
      // 取景把「残影 + 主角」一起框进来：只框残影会看不出他相对环境有多亮
      const cx = box.x + (x0 + 0.9 + (x1 - x0) / 2) * box.tile;
      const cy = box.y + (run.y + 0.5) * box.tile;
      const cap = await send('Page.captureScreenshot', { format: 'png', clip: { x: cx - box.tile * 3, y: cy - box.tile * 1.5, width: box.tile * 6, height: box.tile * 3, scale: 4.2 } });
      fs.writeFileSync(SHOT, Buffer.from(cap.result.data, 'base64'));
      console.log('已存图 ' + SHOT);
    }
    const pos = JSON.parse(await E('(()=>{const s=Engine.state();return JSON.stringify({x:s.x,y:s.y})})()'));

    await sleep(900);   // 站着不动，让残影自然过期
    const diff = await E(`(()=>{
      const now=(${BAND()}); const tr=window.__bandTrail;
      let n=0;
      for(let i=0;i<now.length;i++){ if(tr[i]-now[i]>=18) n++; }
      return n;
    })()`);
    if (VERBOSE) {
      console.log('窗口 ' + WIDTH + '×844；终点 ' + pos.x + ',' + pos.y + '；量具窗口 x ' + x0 + '–' + x1 + ' 行 ' + run.y);
      console.log('生效参数 ' + await E('JSON.stringify((window.GAME_DATA&&GAME_DATA.trail)||null)'));
      console.log('残影队列 ' + await E('JSON.stringify(Renderer.__trail ? Renderer.__trail() : "无此接口")'));
      console.log('差分暖色像素 ' + diff + '（总像素 ' + await E('window.__bandTrail.length') + '）');
    }

    // 前提：人真的走够了（否则窗口还在他前面）
    const walked = pos.y === run.y && pos.x >= run.a + 3;
    const ok = walked && diff >= NEED;
    if (!ok && !walked) {
      console.log('! 勇者没走到预期位置（起点 ' + run.a + '，现在 ' + pos.x + ',' + pos.y + '），这层走廊可能被挡住了');
      process.exitCode = 1;
    } else if (!ok) {
      console.log('✗ 落脚残影太弱：身后 2.7 格里只多出 ' + diff + ' 个暖色像素（要求 ≥' + NEED + '）');
      console.log('  调参位置：js/render.js 的 HERO_TRAIL_GAP / HERO_TRAIL_MS / 填充透明度');
      process.exitCode = 1;
    } else {
      console.log('✓ 落脚残影在身后 2.7 格留下 ' + diff + ' 个暖色像素（要求 ≥' + NEED + '）');
    }
  } catch (err) {
    console.log('! 残影量具没跑完：' + (err && err.message || err));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    cleanup();
  }
  process.exit(process.exitCode || 0);
})();
