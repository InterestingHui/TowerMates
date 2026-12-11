// 真机 API ↔ 量具 API 差异审计。
// 目的：凡是代码里用到的 wx.* ，如果量具（tools/wxgame-shot/mock.js）没实现，
// 量具里就会「什么都不发生」，而真机上有行为 ⇒ 落到「本地全绿、真机出问题」。
//
//   node tools/wxgame-api-audit.js            # 只报告
//   node tools/wxgame-api-audit.js --strict   # 有「用了但没模拟」的 API 时非零退出（可进 CI）
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STRICT = process.argv.includes('--strict');

function listFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (n === 'node_modules' || n === 'pkg' || n === 'assets' || n.startsWith('.')) continue;
      listFiles(p, exts, out);
    } else if (exts.some((e) => n.endsWith(e))) out.push(p);
  }
  return out;
}

// 1. 代码里用到的 wx API
const used = new Map();   // name -> Set(files)
const srcFiles = [
  ...listFiles(path.join(ROOT, 'js'), ['.js']),
  ...listFiles(path.join(ROOT, 'wechat/wxgame/src'), ['.js']),
  ...listFiles(path.join(ROOT, 'wechat/wxgame'), ['.js']).filter((f) => !f.includes('/src/') && !f.includes('/pkg/')),
];
const re = /\bwx\.([A-Za-z_$][\w$]*)/g;
for (const f of srcFiles) {
  const s = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = re.exec(s))) {
    if (!used.has(m[1])) used.set(m[1], new Set());
    used.get(m[1]).add(path.relative(ROOT, f));
  }
}

// 2. 量具模拟了什么
const mockPath = path.join(ROOT, 'tools/wxgame-shot/mock.js');
const mockSrc = fs.existsSync(mockPath) ? fs.readFileSync(mockPath, 'utf8') : '';
const mocked = new Set();
{
  const r2 = /\bwx\.([A-Za-z_$][\w$]*)\s*=/g;
  let m;
  while ((m = r2.exec(mockSrc))) mocked.add(m[1]);
  // 也支持 `const api = { foo() {} }` 里的键名（保守：把 mock 里出现过的名字都算上）
  const r3 = /^\s{0,6}([A-Za-z_$][\w$]*)\s*[:(]/gm;
  while ((m = r3.exec(mockSrc))) mocked.add(m[1]);
}

// 3. 真机一定有、量具里没有的（危险）
const missing = [...used.keys()].filter((k) => !mocked.has(k)).sort();
// 量具里有、代码没用的（仅供参考）
const unused = [...mocked].filter((k) => !used.has(k)).sort();

// 4. 已知「量具有替代实现但名字不同」的映射（避免误报）
const ALIAS = {
  createCanvas: 'h5 canvas + shim.bundle',
  createImage: 'h5 Image',
  createInnerAudioContext: 'h5 Audio',
  createWebAudioContext: 'h5 AudioContext',
  getSystemInfoSync: 'window size',
  onTouchStart: 'pointer events',
  onTouchMove: 'pointer events',
  onTouchEnd: 'pointer events',
  getStorageSync: 'localStorage',
  setStorageSync: 'localStorage',
  showToast: 'shim toast',
  vibrateShort: 'no-op',
  vibrateLong: 'no-op',
  // 广告是平台专属，量具里「故意不可用」（定义它会让 Ads.available() 变 true，把商店/结算的
  // 广告槽渲染出来，而真机广告 SDK 行为无法在无头环境模拟）。这里放行，但记在案。
  createRewardedVideoAd: 'platform-only (harness 故意不提供)',
};

console.log('— 代码里用到的 wx API：' + used.size + ' 个');
console.log('— 量具里出现过的名字：' + mocked.size + ' 个');
const realMissing = missing.filter((k) => !ALIAS[k]);
if (realMissing.length) {
  console.log('\n⚠ 用了但量具没实现（真机有行为、量具会静默跳过）：');
  for (const k of realMissing) console.log('   wx.' + k + '   ← ' + [...used.get(k)].slice(0, 3).join(', '));
} else {
  console.log('\n没有「用了但没模拟」的 API（有替代实现的已通过别名表放行）。');
}
if (missing.length && realMissing.length !== missing.length) {
  console.log('\n（按别名表放行的：' + missing.filter((k) => ALIAS[k]).map((k) => 'wx.' + k).join(', ') + '）');
}
if (unused.length) console.log('\n量具里存在、代码未用（仅供参考）：' + unused.slice(0, 12).join(', '));

if (STRICT && realMissing.length) process.exit(1);
