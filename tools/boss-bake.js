// Boss 图标烘焙：tools/art-test/boss_<id>_<seed>.png → assets/bosses/<id>.webp
// 用法：node tools/boss-bake.js rustfang [seed]
//       node tools/boss-bake.js all
// 做三件事：裁掉四周空白 → 缩到 192 → 轻微压暗（棋盘是暗的，原图高光太亮会像贴纸）。
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ART = path.join(ROOT, 'tools/art-test');
const OUT = path.join(ROOT, 'assets/bosses');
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
fs.mkdirSync(OUT, { recursive: true });

const py = [
  'import sys',
  'from PIL import Image, ImageDraw, ImageEnhance',
  'import numpy as np',
  'src, dst = sys.argv[1], sys.argv[2]',
  'im = Image.open(src).convert("RGB")',
  '# 纯黑底抠成透明（2026-12-04 实测：带黑底的方块会盖住 drawBossFigure 画的红色威胁环与光晕，',
  '#  棋盘上就是「一块黑方牌贴在格子上」）。',
  '# 做法：从四角 floodfill 把背景染成洋红，再按这个颜色出 alpha —— 主体内部的暗部',
  '#（铁门的阴影、钟内壁）不会被误抠，因为它们不与边缘连通。',
  'w, h = im.size',
  'KEY = (255, 0, 255)',
  'probe = im.copy()',
  'lums = np.asarray(probe.convert("L")).astype(np.float32)',
  'thr = 26',
  'for seed in [(0,0), (w-1,0), (0,h-1), (w-1,h-1)]:',
  '    if lums[seed[1], seed[0]] <= thr:',
  '        ImageDraw.floodfill(probe, seed, KEY, thresh=thr)',
  'pa = np.asarray(probe).astype(np.int16)',
  'mask = (pa[:,:,0] > 200) & (pa[:,:,1] < 60) & (pa[:,:,2] > 200)',
  'alpha = np.where(mask, 0, 255).astype(np.uint8)',
  '# 边缘 2px 软化：硬 alpha 在 34px 上会有一圈锯齿',
  'af = alpha.astype(np.float32)',
  'for _ in range(2):',
  '    af = (af + np.roll(af,1,0) + np.roll(af,-1,0) + np.roll(af,1,1) + np.roll(af,-1,1)) / 5.0',
  'im.putalpha(Image.fromarray(af.astype(np.uint8)))',
  '# 按 alpha 找包围盒，四周留 4% 呼吸位',
  'ys, xs = np.where(alpha > 20)',
  'if len(xs):',
  '    pad = int(max(xs.max()-xs.min(), ys.max()-ys.min()) * 0.06)',
  '    im = im.crop((max(0, xs.min()-pad), max(0, ys.min()-pad),',
  '                  min(im.width, xs.max()+pad), min(im.height, ys.max()+pad)))',
  '# 补成方图（居中，透明）',
  'side = max(im.size)',
  'canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))',
  'canvas.paste(im, ((side-im.width)//2, (side-im.height)//2), im)',
  'im = canvas.resize((192, 192), Image.LANCZOS)',
  '# 稍微提亮 + 降饱和：原图高光到 255，棋盘上会像贴纸；但压太狠会糊成黑块',
  'im = ImageEnhance.Brightness(im).enhance(1.42)',
  'im = ImageEnhance.Color(im).enhance(0.96)',
  'im.save(dst, "WEBP", quality=92, method=6)',
].join('\n');

const tmp = path.join(require('os').tmpdir(), 'tm_boss_bake.py');
fs.writeFileSync(tmp, py, 'utf8');
const PYBIN = ['C:/Users/admin/AppData/Local/Programs/Python/Python312/python.exe', 'python']
  .find((p) => { try { execFileSync(p, ['-c', 'import PIL'], { stdio: 'ignore' }); return true; } catch (e) { return false; } });
if (!PYBIN) { console.error('找不到带 PIL 的 python'); process.exit(1); }

for (const [id, src] of found) {
  const dst = path.join(OUT, id + '.webp');
  execFileSync(PYBIN, [tmp, src, dst], { stdio: 'inherit' });
  const kb = (fs.statSync(dst).size / 1024).toFixed(0);
  console.log(`✓ ${id}.webp ${kb} KB`);
}
fs.unlinkSync(tmp);
