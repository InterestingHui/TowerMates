// 钥匙经济精简 v2（2026-12-08 用户：「一开始给的红钥匙太多了」「整个地图的钥匙还是太多了，适当精简」）
//
// 病灶（照搬经典后的放大效应）：
//   经典源钥匙 95 把，LAYOUT_PLAN 重复使用源层 → 钥匙复制成 226 把；门被不可达清理删掉 50 扇。
//   富余高度集中：17/33 层各囤 16+4（0 门纯密室）、1 层 13 黄 + 5 红（经典全 24 层才 9 把红钥匙）。
//
// 手术（块级替换 data.js 的 map 数组行；不重跑 classic-import，保住另一会话的手工调参）：
//   红钥匙 25 → 12：1层 5→0、17/33层 4→1、11/26/29层 3→2
//   黄钥匙 235 → 186：17/33层 16→4、1层 13→8、3/10/24/28/36层 cap=黄门+2
//   门一律不动；裁掉的钥匙换地面 '.'。
//
// 用法：node tools/trim-keys.js          # 预演
//       node tools/trim-keys.js --write  # 写盘
const fs = require('fs');
const path = require('path');

const DATA = path.resolve(__dirname, '..', 'js', 'data.js');
const WRITE = process.argv.includes('--write');

// floorIndex(0 起) → { y: 保留前 N 把黄钥, r: 保留前 N 把红钥 }；字段缺省 = 该色不裁
const CAPS = {
  0:  { y: 8, r: 0 },   // 1 层：13+5 → 8+0
  2:  { y: 5 },         // 3 层：9 → 5
  9:  { y: 7 },         // 10 层：11 → 7
  10: { r: 2 },         // 11 层：红 3 → 2
  16: { y: 4, r: 2 },   // 17 层仓库：16+4 → 4+2
  23: { y: 5 },         // 24 层：9 → 5
  25: { r: 2 },         // 26 层：红 3 → 2
  27: { y: 7 },         // 28 层：11 → 7
  28: { r: 2 },         // 29 层：红 3 → 2
  32: { y: 4, r: 2 },   // 33 层仓库：16+4 → 4+2
  35: { y: 5 },         // 36 层：9 → 5
};

const src = fs.readFileSync(DATA, 'utf8');
const lines = src.split('\n');

// 逐层定位 map 块：'map: [' 之后到 '],' 之间的字符串行
// 状态机只认结构行，不碰内容；裁剪只在层号命中 CAPS 时做。
let floorIdx = -1;
let inMap = false;
let totalTrimmed = 0;
const report = [];

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (/^\s*map: \[\s*$/.test(line)) { floorIdx++; inMap = true; continue; }
  if (inMap && /^\s*\],\s*$/.test(line)) { inMap = false; continue; }
  if (!inMap) continue;
  const cap = CAPS[floorIdx];
  if (!cap) continue;
  const m = line.match(/^(\s*')(.*)(',?)\s*$/);
  if (!m) continue;
  // 该层动态维护剩余配额（跨行累计）——存到 cap 对象上，首次用时初始化
  if (cap._y === undefined) cap._y = (cap.y !== undefined ? cap.y : Infinity);
  if (cap._r === undefined) cap._r = (cap.r !== undefined ? cap.r : Infinity);
  let touched = false;
  const body = m[2].split('').map((ch) => {
    if (ch === 'k') {
      if (cap._y > 0) { cap._y--; return 'k'; }
      touched = true; totalTrimmed++;
      return '.';
    }
    if (ch === 'L') {
      if (cap._r > 0) { cap._r--; return 'L'; }
      touched = true; totalTrimmed++;
      return '.';
    }
    return ch;
  }).join('');
  if (touched) {
    lines[i] = m[1] + body + m[3];
    report.push(`floor ${floorIdx + 1} line ${i + 1} 裁剪`);
  }
}

// 结果总账
const tally = { y: 0, r: 0, yd: 0, rd: 0 };
floorIdx = -1; inMap = false;
for (const line of lines) {
  if (/^\s*map: \[\s*$/.test(line)) { floorIdx++; inMap = true; continue; }
  if (inMap && /^\s*\],\s*$/.test(line)) inMap = false;
  if (!inMap) continue;
  const body = (line.match(/^(\s*')(.*)(',?)\s*$/) || [])[2] || '';
  for (const ch of body) {
    if (ch === 'k') tally.y++;
    else if (ch === 'L') tally.r++;
    else if (ch === 'y') tally.yd++;
    else if (ch === 'r') tally.rd++;
  }
}
console.log('手术后全图: 黄钥', tally.y, '红钥', tally.r, '· 黄门', tally.yd, '红门', tally.rd);
console.log('共裁', totalTrimmed, '把', WRITE ? '（已写盘）' : '（预演，未写盘）');
if (!WRITE && report.length) console.log(report.join('\n'));

if (WRITE) {
  fs.writeFileSync(DATA, lines.join('\n'));
  console.log('已写盘', path.relative(process.cwd(), DATA));
}
