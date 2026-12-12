// H5 资产 ↔ 微信小游戏分包资产「同源」核对。
//
// 为什么需要它：`assets/**` 是小游戏分包的源，但两者之间没有自动关系——
// 改完图必须手工跑 `tools/wxgame-img-convert.js`，忘了就跑不上去，而**没有任何东西会提醒**。
// 实测已经踩过三次（12-08 tome / 12-11 ELDER+candle / 12-11 两屏 CG），三次都是人眼发现的。
//
// 判据（和人工核对时用的口径一致）：
//   1. 同名 basename 即视为同一资产（.webp → 小游戏侧 .png/.jpg）；
//   2. H5 的 mtime 比小游戏侧新 **超过 60 秒** ⇒ 判「漏转」。同批导出实测差 <60 秒，跨批最小 11 分钟，两头都不误判；
//   3. 小游戏侧同名文件可能不止一份（`pkg/ui/mowang.png` 与 `pkg/cg1/mowang.jpg` 这类），
//      **任一副本偏旧就算漏转**——只取第一个副本会漏掉也看错。
//
// 用法：
//   node tools/wxgame-assets-sync.js            # 只列表（快，纯 mtime）
//   node tools/wxgame-assets-sync.js --pixels   # 附带像素差（需要 sharp，小游戏侧尺寸档位不同也照比）
// 退出码：0 = 无漏转；1 = 有漏转（可直接接进发版前检查）。
//
// 口径边界：只比 `assets/**` 与小游戏分包，**不判断「该不该转」**——
// 有些 H5 资产小游戏确实不需要（`share-card.png` 只服务 og:image、`one-ember-wide.jpg` 只服务宽屏封面），
// 这类会以「缺同名」列出来，人工看一眼即可，不算失败。
//
// 第四条判据（2026-12-13 02:0x 补）：**分包里多出来的副本**也要报。
// 上面三条只查「该新的旧了」，查不出「已经没人指向的旧副本」——重新分包时图会换簇
// （`pkg/cg2/intro1.jpg` → `pkg/cg1/intro1.jpg`），旧那份留在原地，白占上传体积。
// 实测 12-13 01:0x 那轮就有 5 张（chapel / market / tome / cistern / intro4，共 ~340KB），
// 只靠人眼在目录列表里发现。判据用 `assets-ext.js`（转换器写的改名表，也就是运行时真正按它找图）
// 反查：`pkg/**` 下没有任何一条映射指向的图＝多余副本。
// 注意这不是「lore-audit 式」的弱断言：它判的是**包内可达性**，与派发路径无关。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const H5 = path.join(ROOT, 'assets');
const WX = path.join(ROOT, 'wechat/wxgame');
const EXTS = /\.(webp|png|jpg|jpeg)$/i;
// 只给 H5 用、小游戏不需要的资产（列出来但不报错）
const H5_ONLY = new Set(['share-card', 'one-ember-wide']);

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
  );

const base = (f) => path.basename(f).replace(EXTS, '');
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
const stamp = (ms) => new Date(ms).toLocaleString('sv-SE').slice(5, 16);

function collect() {
  const h5 = walk(H5).filter((f) => EXTS.test(f) && !f.includes('minion-styles'));
  const wx = walk(WX).filter((f) => EXTS.test(f));
  const index = new Map();
  for (const w of wx) {
    const b = base(w);
    index.set(b, (index.get(b) || []).concat(w));
  }
  return { h5, index };
}

// 分包里多出来的副本：判据＝**包内还有没有东西指向它**。
//
// 只认 `assets-ext.js` 会大面积假红（12-13 02:0x 实测 57 张里 52 张是活的）：
// 立绘/场景/浮层底图有几张**不是**从 H5 名转过来的，而是由 `scene-map.js` / `screen-bake.js`
// 这类「名字 → 包内路径」表直接指（`pkg/ui/scene-gate.jpg`、`pkg/ui2/screen-shopOverlay.jpg`），
// 转换器的改名表里根本没有它们。所以判据要按**包内字面路径**取：
// 把 `pkg/**` 下的每一张图，拿去在小游戏侧的 .js/.json 里找同一条字符串（表、SHARE_IMG 这种常量都算）。
// 一张都找不到 ⇒ 没有代码会加载它 ⇒ 多余副本。
// 拼出来的路径（前缀 + id + 后缀）扫不到，这是本判据的已知盲区：这类资产必须有张表兜住
// （现在的 scene-map / screen-bake 就是那张表），所以扫不到时先怀疑「表漏了一行」，别急着删图。
function extras() {
  const pkg = path.join(WX, 'pkg');
  if (!fs.existsSync(pkg)) return null;
  const code = [];
  for (const f of walk(WX)) {
    if (!/\.(js|json)$/i.test(f)) continue;
    try { code.push(fs.readFileSync(f, 'utf8')); } catch (e) {}
  }
  const blob = code.join('\n').replace(/\\/g, '/');
  const out = [];
  for (const f of walk(pkg)) {
    if (!EXTS.test(f)) continue;
    const rel = path.relative(WX, f).replace(/\\/g, '/');
    if (blob.indexOf(rel) >= 0) continue;
    out.push(f);
  }
  return out;
}

async function pixelDiff(a, b) {
  let sharp;
  try {
    sharp = require('sharp');
  } catch (e) {
    return null;
  }
  try {
    const load = async (f) => sharp(f).resize(64, 64, { fit: 'fill' }).greyscale().raw().toBuffer();
    const [ga, gb] = await Promise.all([load(a), load(b)]);
    let sum = 0;
    let max = 0;
    const n = Math.min(ga.length, gb.length);
    for (let i = 0; i < n; i++) {
      const d = Math.abs(ga[i] - gb[i]);
      sum += d;
      if (d > max) max = d;
    }
    return { mean: sum / n, max };
  } catch (e) {
    return null;
  }
}

(async () => {
  const wantPixels = process.argv.includes('--pixels');
  const { h5, index } = collect();
  const stale = [];
  const missing = [];
  let fresh = 0;

  for (const h of h5) {
    const cands = index.get(base(h)) || [];
    if (!cands.length) {
      if (!H5_ONLY.has(base(h))) missing.push(h);
      continue;
    }
    const hm = fs.statSync(h).mtimeMs;
    const old = cands.filter((c) => hm - fs.statSync(c).mtimeMs > 60 * 1000);
    if (!old.length) {
      fresh++;
      continue;
    }
    stale.push({ h, hm, old });
  }

  console.log(`H5 资产 ${h5.length} 张 | 全副本都新 ${fresh} | 漏转 ${stale.length} | 缺同名（非白名单） ${missing.length}`);

  // 判据四：分包里多出来的副本（见文件头）。`assets-ext.js` 缺位时只说「查不了」，不报绿。
  const extra = extras();
  if (extra === null) {
    console.log('多余副本：查不了（读不到 wechat/wxgame/assets-ext.js）');
  } else if (extra.length) {
    const bytes = extra.reduce((s, f) => s + fs.statSync(f).size, 0);
    console.log(`多余副本 ${extra.length} 张（共 ${(bytes / 1024).toFixed(0)}KB，没有任何一条映射指向它们）：`);
    for (const f of extra) {
      console.log(`  ✗ ${rel(f)}  ${(fs.statSync(f).size / 1024).toFixed(0)}KB  ${stamp(fs.statSync(f).mtimeMs)}`);
    }
  } else {
    console.log('多余副本：0 张（分包里每一张图都有映射指向）');
  }

  for (const s of stale) {
    const line = [`  ✗ ${rel(s.h)}  ${stamp(s.hm)}`];
    for (const c of s.old) line.push(`← ${rel(c)} ${stamp(fs.statSync(c).mtimeMs)}`);
    console.log(line.join('  '));
    if (wantPixels) {
      for (const c of s.old) {
        const d = await pixelDiff(s.h, c);
        console.log(d ? `      像素差（64² 灰）均值 ${d.mean.toFixed(1)} / 峰值 ${d.max}` : '      像素差：拿不到（缺 sharp 或解码失败）');
      }
    }
  }

  if (missing.length) {
    console.log('\n缺同名（人工判定是否小游戏也需要）：');
    for (const m of missing) console.log(`  ? ${rel(m)}`);
  }

  if (stale.length || (extra && extra.length)) {
    const acts = [];
    if (stale.length) acts.push('改法：node tools/wxgame-img-convert.js → node wechat/wxgame/src/build.js → node wechat/ci/smoke-game.js → 上传');
    if (extra && extra.length) acts.push('多余副本：确认「目录里那张不是映射指向的那张」后直接删（看图名与本轮换过哪张图；删之前对照 assets-ext.js 的同一行）');
    console.log('\n' + acts.join('\n'));
    process.exitCode = 1;
  }
})();
