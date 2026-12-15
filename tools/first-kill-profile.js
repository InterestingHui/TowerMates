// 首杀长任务解剖器：量「第一只怪倒下」这一段里，时间到底花在哪个函数上。
//
// 为什么要它（2026-12-13 用户报障）：「打死第一只怪物的时候页面卡顿了几秒」。
// 卡顿只有一次、只在冷路径上发生——稳定态帧耗时量具（perf-check）看不见它，
// 而单看代码只能猜（JPEG 快照？首次 AudioContext？成就 toast？升级卡首帧？）。
// 这里不再猜：CDP Profiler 采一段 CPU 剖面，按自耗时（self time）排序报出来；
// 同时记 rAF 间隔 >50ms 的空档与 longtask 条目，谁把主线程按住一眼可见。
//
// 用法：node tools/first-kill-profile.js [--dpr=3] [--throttle=4] [--ms=8000] [--json]
//   默认按手机口径跑：dpr 3、CPU 降速 4 倍（中端安卓 WebView 的粗算），
//   桌面想直读就 --dpr=1 --throttle=1。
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
if (!CHROME) { console.log('! 没找到 Chrome/Edge，跳过'); process.exit(0); }

const arg = (n, d) => {
  const pre = '--' + n + '=';
  const h = process.argv.find((a) => a.indexOf(pre) === 0);
  return h ? h.slice(pre.length) : d;
};
const DPR = Number(arg('dpr', 3));
const THROTTLE = Number(arg('throttle', 4));
const WAIT = Number(arg('ms', 12000));
const JSON_OUT = process.argv.indexOf('--json') >= 0;
const FLOOR = arg('floor', '0');
const PX = arg('x', '2');
const PY = arg('y', '3');
const DX = arg('dx', '1');
const DY = arg('dy', '0');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const getJSON = (u) => new Promise((res, rej) => { http.get(u, (r) => { let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej); });

// 自耗时聚合：CDP 的 profile 给 samples（按时间顺序的 nodeId）+ timeDeltas（微秒）
function selfTimes(profile) {
  const byId = new Map();
  for (const n of profile.nodes) byId.set(n.id, n);
  const self = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    const id = profile.samples[i];
    const dt = Math.max(0, (profile.timeDeltas[i] || 0)) / 1000;   // µs → ms
    const n = byId.get(id);
    if (!n) continue;
    const cf = n.callFrame || {};
    const key = (cf.functionName || '(anon)') + ' @ ' + String(cf.url || '').replace(/^.*\//, '').replace(/\?.*$/, '') + ':' + (cf.lineNumber + 1);
    self.set(key, (self.get(key) || 0) + dt);
  }
  return [...self.entries()].sort((a, b) => b[1] - a[1]);
}

(async () => {
  const WEB = await freePort();
  const CDP = await freePort();
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tm-fk-'));
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.js'), String(WEB), ROOT], { cwd: ROOT, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--disable-extensions',
    '--autoplay-policy=no-user-gesture-required',
    '--remote-debugging-port=' + CDP, '--user-data-dir=' + profile, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let list = null;
    for (let i = 0; i < 80 && !list; i++) { try { const l = await getJSON('http://127.0.0.1:' + CDP + '/json/list'); if (l && l.length) list = l; } catch (e) {} if (!list) await sleep(250); }
    if (!list) throw new Error('CDP 没起来');
    ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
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
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: DPR, mobile: true });
    if (THROTTLE > 1) await send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

    // 冷启动：全新 profile（无 HTTP 缓存），落点是「开局书旁边那只锈鼠」的左侧那格
    await send('Page.navigate', { url: 'http://127.0.0.1:' + WEB + '/index.html?dev=1#demo=' + FLOOR + ',' + PX + ',' + PY });
    let ok = false;
    for (let i = 0; i < 60 && !ok; i++) { await sleep(400); ok = await E('!!(window.Engine && Engine.state() && window.__tm)').catch(() => false); }
    if (!ok) throw new Error('没进局面（#demo 没生效）');

    // --bench=snap：只量「战斗背景快照」这一个动作。它是每战一次的全屏 JPEG 编码，
    // 冷路径上最可疑的一笔——单量它，改前改后同一把尺子对比。
    if (/card/.test(arg('bench', ''))) {
      // 升级卡的单帧成本：同一帧画 N 次「有卡 / 无卡」对比。
      // 这张卡要停 3.8 秒，每帧都带一次 shadowBlur 描边 + 两次圆角填充——低端机上是否值得预烘，先量。
      await E('window.__tm.redraw && window.__tm.redraw(); 1');
      await sleep(400);
      const out = await E(`(()=>{
        const st = Engine.state();
        const bench = (n) => { const t0 = performance.now(); for (let i = 0; i < n; i++) Renderer.drawSafe(st); return (performance.now() - t0) / n; };
        const base = bench(60);
        Renderer.levelUpFx(st.x, st.y, { lv: 5, rows: [{ label: '攻击', value: 1, color: '#ffcfc4' }, { label: '防御', value: 1, color: '#c9e8ff' }, { label: '生命', value: 3, color: '#a9f0c4' }] });
        const withCard = bench(60);
        return JSON.stringify({ tile: Renderer.getTile(), base: +base.toFixed(2), card: +withCard.toFixed(2) });
      })()`);
      console.log('升级卡单帧成本: ' + out);
      return;
    }
    if (arg('bench', '')) {
      await E('window.__tm.redraw && window.__tm.redraw(); 1');
      await sleep(400);
      const out = await E(`(()=>{
        const cv = document.querySelector('canvas');
        const t = [];
        for (let i = 0; i < 5; i++) { const t0 = performance.now(); Renderer.snapshot(); t.push(performance.now() - t0); }
        // 降采样版：先把画布缩到 1/4 再编码
        const small = document.createElement('canvas');
        const sw = Math.max(64, Math.round(cv.width / 4)), sh = Math.max(64, Math.round(cv.height / 4));
        small.width = sw; small.height = sh;
        const sc = small.getContext('2d');
        const t2 = [];
        let bytes = 0;
        for (let i = 0; i < 5; i++) {
          const t0 = performance.now();
          sc.drawImage(cv, 0, 0, sw, sh);
          const u = small.toDataURL('image/jpeg', 0.55);
          bytes = u.length;
          t2.push(performance.now() - t0);
        }
        return JSON.stringify({ full: { w: cv.width, h: cv.height, ms: t }, small: { w: sw, h: sh, ms: t2, chars: bytes } });
      })()`);
      console.log('战斗背景快照耗时（5 次）: ' + out);
      return;
    }

    // --pre=<js>：开战前在页面里执行一段（A/B 用一个开关关掉某个绘制分支，量前后差）
    const PRE = arg('pre', '');
    if (PRE) { const r = await E(PRE); console.log('[pre] ' + JSON.stringify(r)); }

    // 空档监视：rAF 间隔 + longtask。等页面安顿下来（连续 1 秒无 >50ms 空档）再开战，
    // 否则把「首帧建图」的账算到首杀头上。
    await E(`(()=>{
      window.__fk = { gaps: [], longs: [], last: performance.now(), on: false };
      try {
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) if (window.__fk.on) window.__fk.longs.push({ d: +e.duration.toFixed(1), at: +e.startTime.toFixed(0) });
        }).observe({ entryTypes: ['longtask'] });
      } catch (e) {}
      const tick = () => {
        const t = performance.now();
        const dt = t - window.__fk.last;
        window.__fk.last = t;
        if (window.__fk.on && dt > 50) window.__fk.gaps.push({ d: +dt.toFixed(1), at: +t.toFixed(0), tag: window.__fk.tag || '' });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return 1;
    })()`);

    // 代价账本：把「同步落盘 / 画布编码 / 强制排版 / 图片解码」这几类单独计时。
    // 它们平时散在各处，主线程一被按住就都藏在 (program) 里——只有逐个包住才知道谁贵。
    await E(`(()=>{
      window.__led = {};
      if (window.__ledWrapped) return 1;
      window.__ledWrapped = true;
      const rec = (label, t0) => {
        const dt = performance.now() - t0;
        const L = window.__led[label] || (window.__led[label] = { n: 0, ms: 0, max: 0 });
        L.n++; L.ms += dt; if (dt > L.max) L.max = dt;
      };
      const wrap = (obj, name, label) => {
        const orig = obj && obj[name];
        if (typeof orig !== 'function') return;
        obj[name] = function () {
          const t0 = performance.now();
          try { return orig.apply(this, arguments); } finally { rec(label, t0); }
        };
      };
      wrap(Storage.prototype, 'setItem', 'localStorage.setItem');
      wrap(Storage.prototype, 'getItem', 'localStorage.getItem');
      wrap(HTMLCanvasElement.prototype, 'toDataURL', 'canvas.toDataURL');
      wrap(Element.prototype, 'getBoundingClientRect', 'getBoundingClientRect');
      // 最慢的一次文字：emoji 首次成形 / 新字号首次建字模，会在一次 fillText 里吃掉几十毫秒
      const ft = CanvasRenderingContext2D.prototype.fillText;
      window.__slowText = [];
      CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
        const t0 = performance.now();
        try { return ft.apply(this, arguments); } finally {
          const dt = performance.now() - t0;
          rec('fillText', t0);
          if (dt > 8) window.__slowText.push({ ms: +dt.toFixed(1), text: String(text).slice(0, 24), font: this.font, size: this.canvas.width + 'x' + this.canvas.height });
        }
      };
      wrap(CanvasRenderingContext2D.prototype, 'drawImage', 'drawImage');
      wrap(CanvasRenderingContext2D.prototype, 'createLinearGradient', 'createLinearGradient');
      wrap(CanvasRenderingContext2D.prototype, 'createRadialGradient', 'createRadialGradient');
      wrap(window, 'fetch', 'fetch');
      // 应用层埋点（2026-12-14）：画布原生账本只能证明「谁在画」，证明不了「哪个业务动作在花」。
      // 首杀这一段里的候选全是「只跑一次」的东西——升级卡/成就/存档/首声/整帧重绘，逐个包住。
      wrap(window.Renderer, 'drawSafe', 'Renderer.drawSafe');
      wrap(window.Renderer, 'levelUpFx', 'Renderer.levelUpFx');
      wrap(window.Renderer, 'ring', 'Renderer.ring');
      wrap(window.Renderer, 'burst', 'Renderer.burst');
      wrap(window.Renderer, 'relicBeamFx', 'Renderer.relicBeamFx');
      if (window.Achievements) wrap(window.Achievements, 'evaluate', 'Achievements.evaluate');
      if (window.Engine) { wrap(window.Engine, 'save', 'Engine.save'); wrap(window.Engine, 'act', 'Engine.act'); }
      // 慢定时器：首杀里 80ms 级的 TimerFire 必须说清「是谁排的」（栈取自 setTimeout 调用处）
      window.__slowTimers = [];
      const _st = window.setTimeout;
      window.setTimeout = function (fn, ms) {
        const a = [].slice.call(arguments, 2);
        let stack = '';
        try { stack = String(new Error().stack || '').split(String.fromCharCode(10)).slice(2, 4).join(' | ').slice(0, 200); } catch (e) {}
        return _st.call(window, function () {
          const t0 = performance.now();
          try { return typeof fn === 'function' ? fn.apply(this, a) : (0, eval)(fn); }
          finally {
            const dt = performance.now() - t0;
            if (dt > 10) (window.__slowTimers || []).push({ d: +dt.toFixed(1), ms: ms, stack: stack });
          }
        }, ms);
      };
      // LoAF（长动画帧）：Direct attribution —— 哪个脚本、卡了多少 blockingDuration、样式/布局占多少
      window.__loaf = [];
      try {
        new PerformanceObserver((l) => l.getEntries().forEach((e) => {
          if (!window.__fk.on) return;
          window.__loaf.push({
            d: Math.round(e.duration), block: Math.round(e.blockingDuration || 0),
            style: Math.round((e.styleAndLayoutStart || 0) > 0 ? (e.startTime + e.duration - e.styleAndLayoutStart) : 0),
            scripts: (e.scripts || []).slice(0, 3).map((x) => (x.invoker || '?') + '@' + (x.sourceFunctionName || '?') + ':' + String(x.sourceURL || '').split('/').pop() + '#' + (x.sourceCharPosition | 0)),
          });
        })).observe({ type: 'long-animation-frame' });
      } catch (e) {}
      if (window.AudioContext) {
        wrap(AudioContext.prototype, 'createOscillator', 'AC.createOscillator');
        wrap(AudioContext.prototype, 'createGain', 'AC.createGain');
        wrap(AudioContext.prototype, 'createBufferSource', 'AC.createBufferSource');
        wrap(AudioContext.prototype, 'resume', 'AC.resume');
      }
      return 1;
    })()`);
    // 等页面安顿 + 游戏自己的字模暖机（开局 1.2s 后开始，按空闲片分几次）跑完，
    // 再把「首杀」的账记上——否则量到的是暖机的成本，不是战斗的。
    await sleep(4000);

    // 时间线：JS 剖面只说得出「哪个函数」，说不了「布局/绘制/解码/GC 各占多久」——
    // 那几类才是主线程被按住几十上百毫秒的真凶，而它们全落在 (program) 里。
    let traceEvents = [];
    let traceDone = null;
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Tracing.dataCollected' && m.params && m.params.value) traceEvents.push(...m.params.value);
      if (m.method === 'Tracing.tracingComplete' && traceDone) { const r = traceDone; traceDone = null; r(); }
    });

    async function measureAttack(dx, dy, label, deep) {
      let done = null;
      await E('window.__fk.gaps = []; window.__fk.longs = []; window.__led = {}; window.__slowText = []; window.__fk.on = true; window.__fk.tag = "' + label + '"; 1');
      if (deep) {
        await send('Profiler.enable');
        await send('Profiler.setSamplingInterval', { interval: 200 });
        await send('Profiler.start');
        traceEvents = [];
        done = new Promise((r) => { traceDone = r; });
        await send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' });
      }
      const t0 = Date.now();
      await E('__tm.act(' + dx + ',' + dy + ')');
      const SHOT = arg('shot', '');
      if (SHOT && label === 'kill1') { await sleep(420); const cap = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(SHOT, Buffer.from(cap.result.data, 'base64')); }
      // 等这一战收场（battleBusy 落下 + 飘字/卡片走完）——卡顿就在这段里
      let battleDone = false;
      for (let i = 0; i < Math.ceil(WAIT / 200) && !battleDone; i++) {
        await sleep(200);
        battleDone = await E('(()=>{ const b=__tm.busyState(); return !b.battle && !b.typing && !b.modal; })()').catch(() => false);
      }
      await sleep(1500);   // 让收场后的补帧（升级卡/飘字/toast）也落进剖面
      let profile = null;
      if (deep) {
        await send('Tracing.end');
        await Promise.race([done, sleep(4000)]);
        const pr = await send('Profiler.stop');
        if (!pr.result) throw new Error('Profiler.stop 失败：' + JSON.stringify(pr.error));
        profile = pr.result.profile;
      }
      const obs = JSON.parse(await E(`JSON.stringify({
        gaps: window.__fk.gaps, longs: window.__fk.longs, led: window.__led, slowText: window.__slowText.slice(-8),
        slowTimers: (window.__slowTimers || []).slice(-8), loaf: (window.__loaf || []).slice(-6),
        appFrames: window.__tm && window.__tm.slowFrames ? window.__tm.slowFrames() : null,
        ko2done: (window.__tmKoAt && window.__tmDoneAt) ? Math.round(window.__tmDoneAt - window.__tmKoAt) : null,
        kills: (Engine.state().flags.killCount||0), hp: Math.round(Engine.state().hp),
        hero: { atk: Engine.state().atk, def: Engine.state().def, lv: Engine.state().level } })`) || '{}');
      await E('window.__fk.on = false; 1');
      return { wall: Date.now() - t0, obs, profile, trace: traceEvents.slice() };
    }

    const KILLS = Math.max(1, Number(arg('kills', '2')));
    // 剖面/时间线挂在哪一战上：默认第 1 战（冷路径），--deep=2 可改看第 2 战，
    // 用来分辨「一次性的建层/编着色器」与「每战都要付的钱」。
    const DEEP_AT = Math.max(1, Number(arg('deep', '1')));
    const runs = [];
    runs.push(await measureAttack(DX, DY, 'kill1', DEEP_AT === 1));
    for (let i = 1; i < KILLS; i++) {
      // 第二战往哪儿打：从当前格四周找一只还活着的怪（从地图真值读，不猜方向）
      const step = JSON.parse(await E(`(()=>{
        const s = Engine.state(); const m = s.maps[s.floor]; const D = GAME_DATA;
        const dirs = [[0,1],[1,0],[0,-1],[-1,0],[1,1],[-1,-1],[1,-1],[-1,1]];
        for (const [dx,dy] of dirs) { const row = m[s.y + dy]; const ch = row && row[s.x + dx]; if (ch && D.monsters[ch]) return JSON.stringify([dx,dy]); }
        return 'null';
      })()`));
      if (!step) break;
      runs.push(await measureAttack(step[0], step[1], 'kill' + (i + 1), DEEP_AT === i + 1));
    }

    const first = runs[DEEP_AT - 1] || runs[0];
    const wall = first.wall;
    const obs = first.obs;
    const prof = first.profile;

    const p = prof;
    const self = selfTimes(p);
    const totalMs = self.reduce((a, b) => a + b[1], 0);
    const top = self.slice(0, 18);

    // 时间线事件：只看「有名字、有长度、值得说」的（>15ms）。聚合按名字看总量，
    // 单条按长度看是谁按住了主线程那一下。
    const timed = traceEvents.filter((e) => e.ph === 'X' && e.dur && e.dur > 15000);
    // 全量聚合（不设门槛）：GC / 样式重算 / 布局 / 绘制这些「碎但密」的段，
    // 单条都不长，加起来才是 (program) 那 1 秒的真相。
    const allAgg = new Map();
    for (const e of traceEvents) {
      if (e.ph !== 'X' || !e.dur) continue;
      const k = e.name;
      const a = allAgg.get(k) || { n: 0, ms: 0, max: 0 };
      a.n++; a.ms += e.dur / 1000; a.max = Math.max(a.max, e.dur / 1000);
      allAgg.set(k, a);
    }
    const allTop = [...allAgg.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 12);
    const agg = new Map();
    for (const e of timed) {
      const k = e.name;
      agg.set(k, agg.get(k) || { n: 0, ms: 0, max: 0 });
      const a = agg.get(k);
      a.n++; a.ms += e.dur / 1000; a.max = Math.max(a.max, e.dur / 1000);
    }
    const aggTop = [...agg.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 14);
    const singles = timed.slice().sort((a, b) => b.dur - a.dur).slice(0, 10)
      .map((e) => ({ name: e.name, ms: +(e.dur / 1000).toFixed(1), cat: e.cat, arg: e.args && (e.args.data || e.args), ts: e.ts }));

    if (JSON_OUT) {
      console.log(JSON.stringify({
        dpr: DPR, throttle: THROTTLE, wall, kills: obs.kills, total: +totalMs.toFixed(0),
        ko2done: obs.ko2done, appFrames: obs.appFrames,
        top: top.map(([k, v]) => [k, +v.toFixed(1)]), longs: obs.longs, gaps: obs.gaps,
        ledger: runs.map((r) => r.obs.led), timeline: singles,
        timelineAgg: aggTop.map(([k, v]) => [k, Math.round(v.ms)]),
      }));
    } else {
      console.log(`首杀剖面 · dpr ${DPR} · CPU ×${THROTTLE} · 采样 ${totalMs.toFixed(0)}ms 主线程时间 · 墙钟 ${wall}ms`);
      console.log(`这一战之后：击杀 ${obs.kills} · 血 ${obs.hp} · 攻 ${obs.hero && obs.hero.atk} 防 ${obs.hero && obs.hero.def} 级 ${obs.hero && obs.hero.lv}`);
      console.log(`\n主线程空档 >50ms：${obs.gaps.length} 处`);
      obs.gaps.slice(0, 12).forEach((g) => console.log(`  ${g.d}ms  @${g.at}  ${g.tag}`));
      console.log(`\nlongtask：${obs.longs.length} 处`);
      obs.longs.slice(0, 12).forEach((l) => console.log(`  ${l.d}ms  @${l.at}`));
      console.log('\n自耗时 Top（谁占住主线程）：');
      top.forEach(([k, v]) => console.log(`  ${v.toFixed(1).padStart(8)}ms  ${(100 * v / totalMs).toFixed(1).padStart(5)}%  ${k}`));
      console.log('\n全量聚合（不管多短，按总量）：');
      allTop.forEach(([k, v]) => console.log(`  ${v.ms.toFixed(0).padStart(7)}ms  ×${String(v.n).padStart(4)}  max ${v.max.toFixed(0).padStart(5)}ms  ${k}`));
      console.log('\n时间线聚合（>15ms 的段，按总量）：');
      aggTop.forEach(([k, v]) => console.log(`  ${v.ms.toFixed(0).padStart(7)}ms  ×${String(v.n).padStart(3)}  max ${v.max.toFixed(0).padStart(5)}ms  ${k}`));
      console.log('\n最长的单段：');
      singles.forEach((s) => console.log(`  ${String(s.ms).padStart(7)}ms  ${s.name}  ${JSON.stringify(s.arg).slice(0, 160)}`));

      // 代价账本：同一件事「第一次」与「第二次」差多少 —— 差值就是冷启动的一次性开销。
      console.log('\n代价账本（首杀 / 后一战）：');
      const keys = new Set();
      runs.forEach((r) => Object.keys(r.obs.led || {}).forEach((k) => keys.add(k)));
      for (const k of keys) {
        const a = (runs[0].obs.led || {})[k] || { n: 0, ms: 0, max: 0 };
        const b = runs[1] ? ((runs[1].obs.led || {})[k] || { n: 0, ms: 0, max: 0 }) : null;
        const fmt = (x) => `${String(x.n).padStart(2)}× ${x.ms.toFixed(1).padStart(7)}ms max ${x.max.toFixed(1).padStart(6)}`;
        console.log(`  ${k.padEnd(26)} 首 ${fmt(a)}${b ? '   | 后 ' + fmt(b) : ''}`);
      }
      if (runs[1]) {
        console.log(`\n后一战空档 >50ms：${runs[1].obs.gaps.length} 处（${runs[1].obs.gaps.map((g) => g.d + 'ms').join(' / ') || '无'}）`);
      }
      runs.forEach((r, i) => {
        if (r.obs.slowTimers && r.obs.slowTimers.length) {
          console.log(`\n第 ${i + 1} 战里 >10ms 的定时器：`);
          r.obs.slowTimers.forEach((t) => console.log(`  ${String(t.d).padStart(6)}ms  排的是 ${t.ms}ms  ${t.stack}`));
        }
        if (r.obs.loaf && r.obs.loaf.length) {
          console.log(`\n第 ${i + 1} 战的长动画帧归因：`);
          r.obs.loaf.forEach((f) => console.log(`  帧 ${String(f.d).padStart(4)}ms 阻塞 ${String(f.block).padStart(4)}ms 样式/布局 ${String(f.style).padStart(3)}ms  ${(f.scripts || []).join(' , ')}`));
        }
        if (!r.obs.slowText || !r.obs.slowText.length) return;
        console.log(`\n第 ${i + 1} 战里 >8ms 的文字（末尾 8 条）：`);
        r.obs.slowText.forEach((t) => console.log(`  ${String(t.ms).padStart(6)}ms  ${JSON.stringify(t.text)}  ${t.font}  ${t.size}`));
      });
    }
  } catch (err) {
    console.log('! 首杀剖面没跑完：' + (err && err.message || err));
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    try { chrome.kill(); } catch (e) {}
    try { server.kill(); } catch (e) {}
  }
  process.exit(process.exitCode || 0);
})();
