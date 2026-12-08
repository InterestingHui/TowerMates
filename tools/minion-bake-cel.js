// 赛璐璐小怪烘焙（2026-12-08）：复用 minion-bake.js 的品红键抠图，按码点命名输出。
// 用法：py -c ... 由 node 调起；或 node tools/minion-bake-cel.js [seed]
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(__dirname, 'art-test');
const DST = path.join(ROOT, 'assets', 'minions');
const SEED = process.argv[2] || '20261208';
const CODES = ['37','42','43','44','45','58','59','91','93','94','95','96','125',
  '101','103','105','113','116','119','122','HERO','SISTER','ELDER'];

const py = String.raw`
import sys, os
import numpy as np
from PIL import Image

src_dir, dst, seed = sys.argv[1], sys.argv[2], sys.argv[3]
codes = sys.argv[4].split(',')
T0, T1 = 55.0, 110.0
report = []
for code in codes:
    p = os.path.join(src_dir, 'minion_vector_%s_%s.png' % (code, seed))
    if not os.path.exists(p):
        report.append('%s MISSING' % code); continue
    im = Image.open(p).convert('RGB')
    a = np.asarray(im).astype(np.float32)
    h, w = a.shape[:2]
    k = 36
    corners = np.concatenate([a[:k,:k].reshape(-1,3), a[:k,-k:].reshape(-1,3),
                              a[-k:,:k].reshape(-1,3), a[-k:,-k:].reshape(-1,3)])
    bg = np.median(corners, axis=0)
    d = np.sqrt(((a-bg)**2).sum(axis=2))
    alpha = np.clip((d-T0)/(T1-T0), 0, 1)
    a3 = alpha[...,None]
    fg = np.clip((a-(1-a3)*bg)/np.maximum(a3,0.10), 0, 255)
    rgb = np.where(a3>0.03, fg, 0.0)
    rgba = np.dstack([rgb, alpha*255.0]).astype(np.uint8)
    out = Image.fromarray(rgba, 'RGBA')
    al = alpha>.35
    ys,xs = np.where(al)
    if len(xs)==0:
        report.append('%s EMPTY' % code); continue
    x0,x1,y0,y1 = xs.min(),xs.max(),ys.min(),ys.max()
    side = max(x1-x0,y1-y0); pad = int(side*0.07)
    cx,cy = (x0+x1)//2,(y0+y1)//2; half = side//2+pad
    box = (max(0,cx-half),max(0,cy-half),min(out.width,cx+half),min(out.height,cy+half))
    out = out.crop(box)
    s = max(out.size)
    sq = Image.new('RGBA',(s,s),(0,0,0,0))
    sq.paste(out,((s-out.width)//2,(s-out.height)//2))
    # 三档尺寸 + deep 变体（与原管线一致）
    from PIL import ImageEnhance
    for size in (32,64,128):
        sm = sq.resize((size,size), Image.LANCZOS)
        sm.save(os.path.join(dst, '%s_%d.webp' % (code,size)), 'WEBP', quality=88, method=6)
        deep = sm.copy()
        deep = ImageEnhance.Brightness(deep).enhance(0.82)
        deep = ImageEnhance.Color(deep).enhance(1.18)
        deep.save(os.path.join(dst, '%s_deep_%d.webp' % (code,size)), 'WEBP', quality=88, method=6)
    report.append('%s OK alpha=%d' % (code, int(al.sum())))
print('\n'.join(report))
`;
fs.mkdirSync(DST, { recursive: true });
const out = execFileSync('py', ['-c', py, SRC, DST, SEED, CODES.join(',')], { cwd: ROOT, encoding: 'utf8' });
console.log(out);
