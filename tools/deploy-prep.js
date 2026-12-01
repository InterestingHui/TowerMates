// 发版前把「美术工作目录」移出工作区，发完再移回来。
//
// 为什么要有这个：部署工具上传的是**整个工作区**，而这三份东西线上一个字节都不用——
//   tools/art-test/  （cg 出图的原图，每张 1–3MB）
//   tools/out/       （回归截图）
//   tools/masters/   （美术母版）
// 2026-12-01 实测：工作区 302MB 里有 182MB 是它们，sites_deploy 报
// `gzip: invalid compressed data` / `tar: Unexpected EOF`（上传被体积拖垮）。
// 内容其实还是发上去了，但每次赌一次「报错但成了」不该成为流程。
//
// 用法（同一块盘上是秒级 rename，不复制）：
//   node tools/deploy-prep.js status   # 看看现在有多少、在不在位
//   node tools/deploy-prep.js out      # 发版前：移出工作区
//   node tools/deploy-prep.js in       # 发完：移回来（一定要跑）
// 目标目录固定为项目同级的 `_tm_deploy_hold/`，跑 `in` 之前别动它。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HOLD = path.resolve(ROOT, '..', '_tm_deploy_hold');
const DIRS = ['tools/art-test', 'tools/out', 'tools/masters'];

const sizeOf = (p) => {
  let n = 0;
  const walk = (q) => {
    let st;
    try { st = fs.statSync(q); } catch (e) { return; }
    if (st.isDirectory()) { for (const e of fs.readdirSync(q)) walk(path.join(q, e)); }
    else n += st.size;
  };
  walk(p);
  return n;
};
const mb = (n) => (n / 1048576).toFixed(1) + 'MB';

const cmd = (process.argv[2] || 'status').toLowerCase();

if (cmd === 'status') {
  let total = 0;
  for (const d of DIRS) {
    const src = path.join(ROOT, d);
    const held = path.join(HOLD, path.basename(d));
    const inPlace = fs.existsSync(src);
    const n = sizeOf(inPlace ? src : held);
    total += n;
    console.log(`${inPlace ? '在位' : '已移出'}  ${d.padEnd(16)} ${mb(n)}`);
  }
  console.log(`合计 ${mb(total)}；暂存目录 ${HOLD}`);
  process.exit(0);
}

if (cmd !== 'out' && cmd !== 'in') {
  console.log('用法：node tools/deploy-prep.js status|out|in');
  process.exit(1);
}

let moved = 0, bytes = 0;
for (const d of DIRS) {
  const name = path.basename(d);
  const from = cmd === 'out' ? path.join(ROOT, d) : path.join(HOLD, name);
  const to = cmd === 'out' ? path.join(HOLD, name) : path.join(ROOT, d);
  if (!fs.existsSync(from)) continue;
  if (fs.existsSync(to)) {
    console.log(`! 目标已存在，跳过 ${to}`);
    continue;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const n = sizeOf(from);
  fs.renameSync(from, to);
  moved++; bytes += n;
  console.log(`${cmd === 'out' ? '移出' : '移回'} ${d} ${mb(n)}`);
}
if (!moved) console.log('（没有要动的目录）');
else console.log(`共 ${moved} 份 / ${mb(bytes)}；${cmd === 'out' ? '发完记得 node tools/deploy-prep.js in' : '已归位'}`);
