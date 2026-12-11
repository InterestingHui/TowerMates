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

  if (stale.length) {
    console.log('\n改法：node tools/wxgame-img-convert.js → node wechat/ci/build.js → node wechat/ci/smoke-game.js → 上传');
    process.exitCode = 1;
  }
})();
