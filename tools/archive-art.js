// tools/archive-art.js
// 出图与截图的归档器（2026-12-01 加，起因见下）。
//
// 为什么要有这个：`tools/art-test/`（每张 1–3MB 的 png）和 `tools/out/`（regress 的截图）
// 都在 .gitignore 里、属于纯本地生成物，**但发布工具不排除它们**——
// 2026-12-01 项目目录攒到 815MB，连续两次 SITES_UPLOAD_FAILED
// （`gzip: invalid compressed data` / `tar: bundle 不存在`），清到 167MB 才发出去。
// 所以定一条节奏：**出完图/跑完回归就归档**，别等它撑爆发布包。
//
// 用法：
//   node tools/archive-art.js               # 预演：只说会移走多少，不动文件
//   node tools/archive-art.js --yes         # 执行：art-test 每个 key 留最新 1 张
//   node tools/archive-art.js --yes --keep=3
//   node tools/archive-art.js --yes --out=40
//
// 归档到 D:/lhui/_tm_art_archive/<日期>/，同盘 rename，瞬间完成，不做删除。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ART = path.join(ROOT, 'tools', 'art-test');
const OUT = path.join(ROOT, 'tools', 'out');
const DEST_ROOT = 'D:/lhui/_tm_art_archive';

const argv = process.argv.slice(2);
const APPLY = argv.includes('--yes');
const num = (name, dflt) => {
  const m = argv.find((a) => a.startsWith('--' + name + '='));
  return m ? Number(m.split('=')[1]) || dflt : dflt;
};
const KEEP_ART = num('keep', 1);   // 每个场景键保留最新几张
const KEEP_OUT = num('out', 40);   // tools/out 保留最近几个文件

const stamp = new Date().toISOString().slice(0, 10);
const DEST_ART = path.join(DEST_ROOT, stamp, 'art-test');
const DEST_OUT = path.join(DEST_ROOT, stamp, 'out');

// 场景键：与 cg-post.js 的候选解析同口径（去掉 _<seed> 与画风后缀）
function keyOf(fn) {
  let key = fn.slice(0, -4).replace(/_\d+$/, '');
  for (const suf of ['_hanban', '_cg3d', '_semiM', '_semi', '_anime', '_real', '_soft']) {
    if (key.endsWith(suf)) key = key.slice(0, -suf.length);
  }
  return key;
}

function plan(dir, keep) {
  if (!fs.existsSync(dir)) return [];
  const groups = {};
  for (const fn of fs.readdirSync(dir)) {
    if (!fn.endsWith('.png')) continue;
    const p = path.join(dir, fn);
    if (!fs.statSync(p).isFile()) continue;
    (groups[keyOf(fn)] = groups[keyOf(fn)] || []).push([fn, fs.statSync(p).mtimeMs, fs.statSync(p).size]);
  }
  const move = [];
  for (const list of Object.values(groups)) {
    list.sort((a, b) => b[1] - a[1]);
    for (const [fn, , size] of list.slice(keep)) move.push([dir, fn, size]);
  }
  return move;
}

function planFlat(dir, keep) {
  if (!fs.existsSync(dir)) return [];
  const all = fs.readdirSync(dir)
    .map((fn) => [fn, fs.statSync(path.join(dir, fn))])
    .filter(([, st]) => st.isFile())
    .sort((a, b) => b[1].mtimeMs - a[1].mtimeMs);
  return all.slice(keep).map(([fn, st]) => [dir, fn, st.size]);
}

const artMoves = plan(ART, KEEP_ART);
const outMoves = planFlat(OUT, KEEP_OUT);
const mb = (arr) => (arr.reduce((a, b) => a + b[2], 0) / 1048576).toFixed(0);

console.log(`art-test：${artMoves.length} 个文件待归档（${mb(artMoves)}MB），每个场景键保留最新 ${KEEP_ART} 张`);
console.log(`out：${outMoves.length} 个文件待归档（${mb(outMoves)}MB），保留最近 ${KEEP_OUT} 个`);
console.log(`目标：${path.join(DEST_ROOT, stamp)}`);

if (!APPLY) {
  console.log('\n（预演。加 --yes 才真移动）');
  process.exit(0);
}

let moved = 0;
for (const [dir, fn, size] of artMoves.concat(outMoves)) {
  const isOut = dir === OUT;
  const dest = path.join(isOut ? DEST_OUT : DEST_ART, fn);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(path.join(dir, fn), dest);
  moved += size;
}
console.log(`\n✓ 归档 ${artMoves.length + outMoves.length} 个文件，${(moved / 1048576).toFixed(0)}MB`);
