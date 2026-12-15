// 商店「买同一件」的卡顿/闪烁量具（2026-12-13 用户报障：买同一件货会卡顿或闪一下）。
//
// 只量、不改：把一次点击拆成三段——
//   ① 点击回调的**同步**耗时（Engine.buy 的存档写 + renderShop 的整表重建 + refreshHud）
//   ② 从点击到下一次绘制完成（rAF）的延迟
//   ③ 那一帧里货架列表被**重建了多少节点**（&=闪的物理来源：行元素被整批换掉，
//      滚动位置、:active 反馈、图片解码全部归零）
// 以及 longtask（>50ms 的同步任务）与 #shopList.scrollTop 的变化。
//
// 用法：node tools/_shop-buy-probe.js [--n=5] [--id=atk] [--json]
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};
const N = Number(arg('n', 5));
const WANT = arg('id', '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

(async () => {
  const WEB = await freePort();
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-shop-'));
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.js'), String(WEB), ROOT], { cwd: ROOT, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--disable-extensions',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  let ok = false;
  try {
    let list = null;
    for (let i = 0; i < 80 && !list; i++) { try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {} if (!list) await sleep(250); }
    if (!list) throw new Error('CDP 没起来');
    const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    let id = 0; const pending = new Map();
    ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
    await new Promise((r) => ws.addEventListener('open', r));
    const send = (m, p) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
    const E = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        throw new Error(String((d.exception && d.exception.description) || d.text).split('\n')[0]);
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: 'http://127.0.0.1:' + WEB + '/index.html?dev=1#demo=0,1,1' });
    for (let i = 0; i < 20 && !ok; i++) { await sleep(400); ok = await E('!!(window.Engine && Engine.state())').catch(() => false); }
    if (!ok) throw new Error('没进局面');

    // 挑一台有摊子的层：data.js 的 stallFloors（D 挂在 GAME_DATA 上）
    const stallFloor = await E(`(()=>{ const f = (window.GAME_DATA && GAME_DATA.stallFloors) || []; return f.length ? f[0] : -1; })()`);
    if (stallFloor < 0) throw new Error('没找到摊子层');
    await E('Engine.devJump(' + stallFloor + ')');
    await sleep(600);
    // 给足金币并开秤
    await E(`(()=>{ const s = Engine.state(); s.gold = 99999; __tm.refreshHud(); __tm.openShop(); return 1; })()`);
    await sleep(500);

    const rows = JSON.parse(await E(`(()=>{
      const out = [];
      document.querySelectorAll('#shopList .si-buy').forEach((b) => {
        const deny = b.dataset.deny || '';
        out.push({ id: b.dataset.id, deny, label: b.textContent.trim() });
      });
      const list = document.getElementById('shopList');
      return JSON.stringify({ rows: out, scrollH: list.scrollHeight, clientH: list.clientHeight });
    })()`));
    console.log('货架：' + JSON.stringify(rows));

    const target = WANT || (rows.rows.find((r) => !r.deny) || {}).id;
    if (!target) throw new Error('没有可买的行');
    console.log('目标货：' + target);

    // 装量具
    await E(`(()=>{
      // ① 同步耗时：直接给目标按钮的点击回调计时（用捕获阶段 listener 不行，handler 早已绑定），
      //    改测 dispatchEvent 前后差量——包含 handler 在内，够了。
      window.__shopProbe = { seg: [], frame: [], mut: [], long: [], scroll: [] };
      // ② longtask
      if (window.PerformanceObserver && !window.__ltObs) {
        window.__ltObs = new PerformanceObserver((l) => {
          l.getEntries().forEach((e) => window.__shopProbe.long.push(Math.round(e.duration)));
        });
        try { window.__ltObs.observe({ entryTypes: ['longtask'] }); } catch (e) {}
      }
      // ③ 重建量：范围覆盖整个 #shopOverlay 子树（行 + 广告槽 + 让价行 + 标题……）——
      //    只盯 #shopList 会漏掉「行没重建但别的块每次被换掉」的闪源（2026-12-15：广告槽
      //    每次购买 host.innerHTML='' 重建 btnAdSupply，探针却全绿）。
      const list = document.getElementById('shopList');
      const ov = document.getElementById('shopOverlay');
      if (window.__shopMo) window.__shopMo.disconnect();
      const tagOf = (n) => {
        if (!n || n.nodeType !== 1) return n && n.nodeType === 3 ? '#text' : String(n && n.nodeName);
        return (n.id ? '#' + n.id : '') + (n.className ? '.' + String(n.className).split(' ').join('.') : '');
      };
      window.__shopProbe.mut = [];
      window.__shopMo = new MutationObserver((recs) => {
        const b = { removed: 0, added: 0, where: [] };
        recs.forEach((r) => {
          b.removed += r.removedNodes.length;
          b.added += r.addedNodes.length;
          for (const n of r.removedNodes) b.where.push('-' + tagOf(n));
          for (const n of r.addedNodes) b.where.push('+' + tagOf(n));
        });
        // 只记「元素被换掉」的变更；纯文本节点改动另计，不算重建
        if (b.removed || b.added) window.__shopProbe.mut.push(b);
      });
      window.__shopMo.observe(ov || list, { childList: true, subtree: true });
      return 1;
    })()`);

    // 判红口径（2026-12-15 起）：连点同一件，货架行 / 商店里的广告按钮（#btnAdSupply）
    // 都不许被重建 —— 这两处各是「买同一件闪一下」的一手来源。任一次复用失败 = 退出码 1。
    const redo = [];
    for (let i = 0; i < N; i++) {
      const r = JSON.parse(await E(`(()=>{
        const list = document.getElementById('shopList');
        const btn = list.querySelector('.si-buy[data-id="${target}"]');
        if (!btn) return JSON.stringify({ err: '按钮没了', html: list.innerHTML.slice(0, 200) });
        const firstRow = list.querySelector('.shop-item');
        const adBtn = document.getElementById('btnAdSupply');
        window.__rowIdent = firstRow;
        window.__adIdent = adBtn;
        const top0 = list.scrollTop;
        const t0 = performance.now();
        btn.click();
        const sync = performance.now() - t0;
        // 下一次绘制
        return JSON.stringify({ sync, top0, top1: list.scrollTop,
          sameRow: list.querySelector('.shop-item') === window.__rowIdent,
          adSame: document.getElementById('btnAdSupply') === window.__adIdent,
          rows: list.querySelectorAll('.shop-item').length });
      })()`));
      await sleep(120);
      // 等 rAF 完成时间
      const fr = await E(`new Promise((res) => { const t0 = performance.now(); requestAnimationFrame(() => requestAnimationFrame(() => res(Math.round(performance.now() - t0)))); })`);
      const mut = JSON.parse(await E('JSON.stringify(window.__shopProbe.mut.splice(0))'));
      const long = JSON.parse(await E('JSON.stringify(window.__shopProbe.long.splice(0))'));
      const mutTxt = mut.map((x) => `${x.removed}/${x.added}${x.where && x.where.length ? '[' + x.where.join(',') + ']' : ''}`).join(' ');
      console.log(`#${i + 1} sync=${r.sync ? r.sync.toFixed(2) : '?'}ms frame2=${fr}ms rowReused=${r.sameRow} adBtnReused=${r.adSame} rows=${r.rows} scrollTop ${r.top0}→${r.top1} mut=${mutTxt || '[]'} long=${JSON.stringify(long)}`);
      if (r.err) redo.push(`#${i + 1} ${r.err}`);
      else {
        if (!r.sameRow) redo.push(`#${i + 1} 货架行被重建`);
        if (!r.adSame) redo.push(`#${i + 1} 广告按钮被重建`);
      }
    }
    if (redo.length) {
      console.log('FAIL 连点同一件出现重建：' + redo.join('；'));
      process.exitCode = 1;
    } else {
      console.log(`OK 连点同一件 ${N} 次：货架行与广告按钮全程复用（无元素重建）`);
    }
    // 收尾：看一眼存档体积（persist 每次都要 JSON.stringify + 写盘）
    const sz = await E(`(()=>{ try { return (localStorage.getItem('towermates_save_v3') || '').length; } catch (e) { return -1; } })()`);
    console.log('存档字节数：' + sz);
    // 内容自检：增量贴字最容易「不闪了但没更新」——把货架读数与引擎真实状态对一遍
    const chk = JSON.parse(await E(`(()=>{
      const s = Engine.state();
      const list = document.getElementById('shopList');
      const rows = [];
      list.querySelectorAll('.shop-item').forEach((el) => {
        rows.push({
          name: el.querySelector('.si-name b').textContent.trim(),
          price: el.querySelector('.si-price').textContent.trim(),
          label: el.querySelector('.si-buy').textContent.trim(),
          deny: el.querySelector('.si-buy').dataset.deny || '',
          dis: el.querySelector('.si-buy').getAttribute('aria-disabled') || '',
          cls: el.className,
        });
      });
      // 引擎侧真值：每件货的价格
      const truth = Engine.shopStock().map((it) => ({ id: it.id, price: Engine.priceOf(it) }));
      return JSON.stringify({ gold: s.gold, atk: s.atk, rows, truth });
    })()`));
    console.log('金币=' + chk.gold + ' 攻=' + chk.atk + ' 引擎价=' + JSON.stringify(chk.truth));
    chk.rows.forEach((r) => console.log(`  行 ${r.name} | ${r.price} | ${r.label}${r.deny ? ' [deny:' + r.deny + ']' : ''}${r.dis ? ' [aria-disabled]' : ''} | ${r.cls}`));
  } catch (e) {
    console.error('! ' + e.message);
    process.exitCode = 1;
  } finally {
    try { chrome.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
})();
