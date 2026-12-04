// Boss 图标烘焙：tools/art-test/boss_<id>_<seed>.png → assets/bosses/<id>.webp
// 用法：node tools/boss-bake.js rustfang [seed]
//       node tools/boss-bake.js all
// 管线本身在 tools/boss-bake.py（抠黑底 → 裁空白补方 → 缩 192 → 提亮）。
// 2026-12-05 把抠底从「四角 floodfill」换成「链式容差 BFS」——理由写在那个 .py 的文件头：
// 旧算法在光柱照亮的渐变背景上会提前停手，7/7 张图标右上角留一块灰白楔形（还缩小了 Boss）。
// 这里只管喂路径与挑 python，抠图的算术只许有一份。
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ART = path.join(ROOT, 'tools/art-test');
const OUT = path.join(ROOT, 'assets/bosses');
const SCRIPT = path.join(__dirname, 'boss-bake.py');
const IDS = ['rustfang', 'ashfang', 'bellfang', 'yanmo', 'mowang', 'zhongyao', 'beimou'];

const arg = process.argv[2] || 'all';
const seed = process.argv[3] || '20261204';
const list = arg === 'all' ? IDS : arg.split(',');
const found = [];
for (const id of list) {
  const src = path.join(ART, `boss_${id}_${seed}.png`);
  if (fs.existsSync(src)) found.push([id, src]);
  else console.log(`! ${id} 没有 ${path.basename(src)}`);
}
if (!found.length) process.exit(1);
if (!fs.existsSync(SCRIPT)) { console.error('缺 tools/boss-bake.py'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

const PYBIN = ['C:/Users/admin/AppData/Local/Programs/Python/Python312/python.exe', 'python']
  .find((p) => { try { execFileSync(p, ['-c', 'import PIL, numpy'], { stdio: 'ignore' }); return true; } catch (e) { return false; } });
if (!PYBIN) { console.error('找不到带 PIL + numpy 的 python'); process.exit(1); }

for (const [id, src] of found) {
  const dst = path.join(OUT, id + '.webp');
  execFileSync(PYBIN, [SCRIPT, src, dst], { stdio: 'inherit' });
  const kb = (fs.statSync(dst).size / 1024).toFixed(0);
  console.log(`✓ ${id}.webp ${kb} KB`);
}
