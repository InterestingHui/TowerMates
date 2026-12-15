// 小怪位图烘焙：品红底 PNG → 透明 webp（128 / 32 两档 + 深色变体）
// 用法：node tools/minion-bake.js [seed]
// 产出：assets/minions/<ch>_128.webp / <ch>_32.webp / <ch>_deep_128.webp / <ch>_deep_32.webp
//
// 为什么用品红：暗黑题材里不会自然出现 #FF00FF，色键比亮度阈值可靠（黑底会把怪物自己的暗部一起抠掉）。
// 抠图两步：① 到品红的 RGB 距离做软 alpha；② 用 alpha 反解前景色，把描边上那圈品红溢色洗掉
// （只做①的话，边缘会留下一圈紫红描边，贴在暗石板上非常明显）。
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(__dirname, 'art-test');
const DST = path.join(ROOT, 'assets', 'minions');
const SEED = process.argv[2] || '20261204';
// 分批重跑过：这几只的第一版画偏了（石像鬼→蛾、锈犬→蜈蚣、烛→鸟…），定稿在后面的批次。
// 其余全部用 20261204 那一批。
const PICK = {
  E: '20261206', W: '20261206', i: '20261206',
  I: '20261207', G: '20261208',
  V: '20261209', R: '20261209',
  z: '20261205', e: '20261205',
  HERO: '20261222',   // 2026-12-01 重画：摘掉兜帽（用户报障「主人公图标是个斗篷」）
  SISTER: '20261232', // 2026-12-04 长公主进管线：她此前只有 Canvas 手绘，是棋盘上唯一没位图的人
  VERA: '20261268',   // 2026-12-15 薇拉（终层 `T` 格公主，此前画 👸 emoji）：地图图标进同一条管线
  ELDER: '20261223', // 2026-12-08 二次换人：教学 NPC 老者 → 精灵（冷蓝鬼火，文件名沿用 ELDER_*）
  // 锈塔第 3–5 层的同族强化种（2026-12-12 路 A）：两只都是当天新出的图，别的批次里没有
  '0': '20261212', '~': '20261212',
  // 第二刀（2026-12-13）：锈螯 / 哑钟僧 / 铁轮俑 / 断簧犬
  ')': '20261213', '(': '20261213', '±': '20261213', '§': '20261213',
};

// 与 minion-vector.js 的 M 同序（这里只用来遍历字符，描述不重复维护）
// 第三个参数可只跑一只：node tools/minion-bake.js 20261222 HERO
const ONLY = (process.argv[3] || '').split(',').filter(Boolean);
const ALL_CHARS = ['A', 'B', 'C', 'D', 'E', 'W', 'F', 'H', 'V', 'I', 'R',
  '1', '2', '3', '4', '5', '6', 'G', 't', '0', '~', 'i', 'z', ')', 'e', 'q', 'w', 'g',
  '(', '±', '§',
  'HERO', 'SISTER', 'VERA', 'ELDER'];   // 主角/长公主/薇拉/教学精灵走同一条管线，只是不在怪表里
const CHARS = ONLY.length ? ONLY : ALL_CHARS;

fs.mkdirSync(DST, { recursive: true });

const py = String.raw`
import sys, os
import numpy as np
from PIL import Image, ImageEnhance

src_dir, dst, seed = sys.argv[1], sys.argv[2], sys.argv[3]
chars = sys.argv[4].split(',')
SEEDMAP = {}
if len(sys.argv) > 5 and sys.argv[5].strip():
    for pair in sys.argv[5].split(','):
        k, v = pair.split(':')
        SEEDMAP[k] = v
# 背景色不能写死：模型给的「纯品红」每张深浅不同（实测从 (237,20,210) 一路到 (177,36,113) 的玫红），
# 固定色键会让整张背景停在半透明、怪物和背景粘成一块。改成逐张取四角中位数当背景色。
T0, T1 = 55.0, 110.0   # 相对该图背景色的距离：<T0 全透明，>T1 全不透明

report = []
for ch in chars:
    p = os.path.join(src_dir, 'minion_vector_%s_%s.png' % (ch, SEEDMAP.get(ch, seed)))
    if not os.path.exists(p):
        report.append('%s MISSING' % ch); continue
    im = Image.open(p).convert('RGB')
    a = np.asarray(im).astype(np.float32)
    h, w = a.shape[:2]
    k = 36
    corners = np.concatenate([
        a[:k, :k].reshape(-1, 3), a[:k, -k:].reshape(-1, 3),
        a[-k:, :k].reshape(-1, 3), a[-k:, -k:].reshape(-1, 3),
    ])
    bg = np.median(corners, axis=0)
    d = np.sqrt(((a - bg) ** 2).sum(axis=2))
    alpha = np.clip((d - T0) / (T1 - T0), 0.0, 1.0)

    # 反解前景色：观测 = alpha*前景 + (1-alpha)*品红  ⇒  前景 = (观测 - (1-alpha)*品红)/alpha
    a3 = alpha[..., None]
    fg = (a - (1.0 - a3) * bg) / np.maximum(a3, 0.10)
    fg = np.clip(fg, 0, 255)
    rgb = np.where(a3 > 0.03, fg, 0.0)
    rgba = np.dstack([rgb, alpha * 255.0]).astype(np.uint8)

    out = Image.fromarray(rgba, 'RGBA')
    # bbox：alpha>0.35 的外接框，四周留 6% 的呼吸位
    al = (alpha > 0.35)
    ys, xs = np.where(al)
    if len(xs) == 0:
        report.append('%s EMPTY' % ch); continue
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    side = max(x1 - x0, y1 - y0)
    pad = int(side * 0.07)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    half = side // 2 + pad
    box = (max(0, cx - half), max(0, cy - half), min(out.width, cx + half), min(out.height, cy + half))
    out = out.crop(box)
    # 裁成正方形（补透明）
    s = max(out.size)
    sq = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    sq.paste(out, ((s - out.width) // 2, (s - out.height) // 2))

    # 文件名用码点：'G' 与 'g' 在 Windows 上大小写不分，直接拿字符当名字会互相覆盖
    key = str(ord(ch)) if len(ch) == 1 else ch
    # 三档：128（图鉴/战前卡背板）、64（棋盘 40px 格，缩 1.6 倍）、32（极小屏兜底）
    for px in (128, 64, 32):
        r = sq.resize((px, px), Image.LANCZOS)
        r.save(os.path.join(dst, '%s_%d.webp' % (key, px)), 'WEBP', quality=90, method=6, lossless=False)
        # 深色变体：后半塔用（同色相，压明度提饱和，与 MINION_KIND_COLOR_DEEP 的语义一致）
        b = ImageEnhance.Brightness(r).enhance(0.82)
        c = ImageEnhance.Color(b).enhance(1.18)
        c.save(os.path.join(dst, '%s_deep_%d.webp' % (key, px)), 'WEBP', quality=90, method=6, lossless=False)

    # 覆盖率：进游戏前先看这只占了多少格，太小的会在 30px 上糊成一粒
    cov = float(al.sum()) / (a.shape[0] * a.shape[1])
    report.append('%s ok cov=%.1f%% bbox=%dx%d' % (ch, cov * 100, x1 - x0, y1 - y0))

print('\n'.join(report))
`;

const seedmap = JSON.stringify(PICK).replace(/["{}]/g, '');   // 只留 k:v,k:v —— 花括号夹在首尾会把最后一个 seed 带脏
// 解释器：CG_PYTHON 环境变量优先（系统默认 python 可能没 numpy——12-08 实测），回落 'python'
const PY = process.env.CG_PYTHON || 'python';
const out = execFileSync(PY, ['-c', py, SRC_DIR, DST, SEED, CHARS.join(','), seedmap], { encoding: 'utf8' });
console.log(out.trim());
const files = fs.readdirSync(DST).filter((f) => f.endsWith('.webp'));
const bytes = files.reduce((s, f) => s + fs.statSync(path.join(DST, f)).size, 0);
console.log(`\n${files.length} 个 webp，合计 ${(bytes / 1024).toFixed(0)}KB`);
