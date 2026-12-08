// 像素小怪烘焙（2026-12-08）：minion-pixel.js 出的品红底假像素图 → 真像素 → 128/64/32 webp
// 用法：node tools/minion-bake-pixel.js [seed]
// 产出：assets/minions/<码点>_<128|64|32>.webp + _deep_ 变体（与原管线同名，render.js 无感切换）
//
// 真像素化三步（调研文档《像素角色游戏素材生成工作流》第二段）：
//   ① 品红键抠图（沿用 minion-bake-cel.js 的软 alpha + 溢色反解）
//   ② 像素网格吸附：自动识别 AI「假像素」的格距（在 8~40px 里试，选块内一致性最高的），
//      每格取众数色 → 一格一色，边缘抗锯齿全部消失
//   ③ 调色板收敛：k-means（固定种子）压到 ≤24 色，暗黑调子不飘
// 最后 nearest 放大回 128/64/32 —— 32 档恰好接近 1 像素 = 1 物理像素。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(__dirname, 'art-test');
const DST = path.join(ROOT, 'assets', 'minions');
const SEED = process.argv[2] || '20261251';
const CODES = ['37','42','43','44','45','49','50','51','52','53','54','59','61','65','66','67','68','69',
  '70','71','72','73','82','86','87','91','93','94','95','96','101','103','105','113','116','119','122','123','125',
  'HERO','SISTER','ELDER'];

const py = String.raw`
import sys, os
import numpy as np
from PIL import Image, ImageEnhance

src_dir, dst, seed = sys.argv[1], sys.argv[2], sys.argv[3]
codes = sys.argv[4].split(',')
T0, T1 = 55.0, 110.0
MAX_COLORS = 24          # 调色板上限：暗黑像素画的舒适区（16~32）
GRID_MIN, GRID_MAX = 6, 40   # 假像素格距搜索范围（896 图上，32 格 ≈ 28px）

def keyout(p):
    """品红键抠图 + 溢色反解，返回 RGBA float 数组"""
    im = Image.open(p).convert('RGB')
    a = np.asarray(im).astype(np.float32)
    k = 36
    corners = np.concatenate([a[:k,:k].reshape(-1,3), a[:k,-k:].reshape(-1,3),
                              a[-k:,:k].reshape(-1,3), a[-k:,-k:].reshape(-1,3)])
    bg = np.median(corners, axis=0)
    d = np.sqrt(((a-bg)**2).sum(axis=2))
    alpha = np.clip((d-T0)/(T1-T0), 0, 1)
    a3 = alpha[...,None]
    fg = np.clip((a-(1-a3)*bg)/np.maximum(a3,0.10), 0, 255)
    rgb = np.where(a3>0.03, fg, 0.0)
    return np.dstack([rgb, alpha*255.0])

def find_grid(rgb, alpha):
    """在前景 alpha>0.5 的区域内，试各格距 g：把坐标映射到格 idx，算格内 RGB 方差和。
    方差和最小的 g 就是真网格（AI 假像素的格内几乎不动，格间跳变）。"""
    ys, xs = np.where(alpha > 0.5)
    if len(xs) < 500:
        return 1
    best_g, best_score = 1, None
    for g in range(GRID_MIN, GRID_MAX+1):
        ix = xs // g; iy = ys // g
        # 采样前 4000 点算方差，快
        sel = np.random.RandomState(7).choice(len(xs), min(4000, len(xs)), replace=False)
        sx, sy = xs[sel], ys[sel]
        six, siy = ix[sel], iy[sel]
        pts = rgb[sy, sx]
        key = six * 100000 + siy
        order = np.argsort(key)
        key_s = key[order]; px_s = pts[order]
        bounds = np.searchsorted(key_s, np.unique(key_s), side='right')
        starts = np.concatenate([[0], bounds[:-1]])
        var = 0.0; n = 0
        for s0, s1 in zip(starts, bounds):
            if s1 - s0 >= 4:
                var += px_s[s0:s1].var(axis=0).sum(); n += 1
        if n == 0: continue
        score = var / n
        if best_score is None or score < best_score:
            best_score, best_g = score, g
    return best_g

def quantize(rgb, alpha):
    """网格吸附 + 调色板收敛，返回 (小图 ndarray HxWx4, 真像素边长 p)"""
    ys, xs = np.where(alpha > 0.12)
    if len(xs) == 0:
        return None, 0
    g = find_grid(rgb[...,:3], alpha)
    x0, x1, y0, y1 = xs.min(), xs.max()+1, ys.min(), ys.max()+1
    # 以 g 为单位对齐包围盒
    gx0, gy0 = (x0//g)*g, (y0//g)*g
    gw = max(g, ((x1 - gx0 + g - 1)//g)*g); gh = max(g, ((y1 - gy0 + g - 1)//g)*g)
    crop = np.zeros((gh, gw, 4), dtype=np.float32)
    eh = min(gh, alpha.shape[0]-gy0); ew = min(gw, alpha.shape[1]-gx0)
    crop[:eh, :ew, 3] = alpha[gy0:gy0+eh, gx0:gx0+ew]
    # 颜色也一起裁进来（格内取色要用）
    crop[:eh, :ew, :3] = rgb[gy0:gy0+eh, gx0:gx0+ew]
    # 每格取 alpha 加权众数色（近似：取格内 alpha 最大处颜色，格几乎一致）
    ph, pw = gh//g, gw//g
    small = np.zeros((ph, pw, 4), dtype=np.float32)
    for iy in range(ph):
        for ix in range(pw):
            cell = crop[iy*g:(iy+1)*g, ix*g:(ix+1)*g]
            w = cell[...,3]
            if w.sum() < 0.5:
                continue
            # 加权平均色（格内已近一致，均值即众数）
            small[iy,ix,:3] = (cell[...,:3] * (w[...,None]/255)).sum((0,1)) / max((w/255).sum(), 1e-6)
            small[iy,ix,3] = w.max()
    # k-means 调色板（固定种子，可复现）
    mask = small[...,3] > 0.5
    px = small[mask][:,:3]
    if len(px) > MAX_COLORS:
        # 简易 k-means：k-means++ 初始化 + 12 轮
        rng = np.random.RandomState(20261208)
        idx = rng.choice(len(px), MAX_COLORS, replace=False)
        cent = px[idx].copy()
        for _ in range(12):
            d = ((px[:,None,:]-cent[None,:,:])**2).sum(-1)
            lab = d.argmin(1)
            for c in range(MAX_COLORS):
                m = lab == c
                if m.any(): cent[c] = px[m].mean(0)
        d = ((px[:,None,:]-cent[None,:,:])**2).sum(-1)
        lab = d.argmin(1)
        q = small.copy()
        q[mask,:3] = cent[lab]
        small = q
    # 硬 alpha：真像素没有半透明边
    small[...,3] = (small[...,3] > 128) * 255.0
    return small, g

for code in codes:
    p = os.path.join(src_dir, 'minion_pixel_%s_%s.png' % (code, seed))
    if not os.path.exists(p):
        print('%s MISSING' % code); continue
    rgba = keyout(p)
    small, g = quantize(rgba[...,:3], rgba[...,3])
    if small is None:
        print('%s EMPTY' % code); continue
    ph, pw = small.shape[:2]
    side = max(ph, pw)
    sq = np.zeros((side, side, 4), dtype=np.float32)
    oy, ox = (side-ph)//2, (side-pw)//2
    sq[oy:oy+ph, ox:ox+pw] = small
    # 裁掉全透明行列再留 7% 呼吸位（与原管线一致）
    al = sq[...,3] > 0
    ys, xs = np.where(al)
    if len(xs) == 0:
        print('%s EMPTY2' % code); continue
    y0,y1,x0,x1 = ys.min(), ys.max()+1, xs.min(), xs.max()+1
    pad = max(1, int(max(y1-y0, x1-x0) * 0.07))
    cy, cx_ = (y0+y1)//2, (x0+x1)//2
    half = max(y1-y0, x1-x0)//2 + pad
    H_, W_ = sq.shape[:2]
    by0, by1 = max(0, cy-half), min(H_, cy+half)
    bx0, bx1 = max(0, cx_-half), min(W_, cx_+half)
    sq = sq[by0:by1, bx0:bx1]
    img = Image.fromarray(sq.astype(np.uint8), 'RGBA')
    # nearest 放大到三档（128 = 假设网格约 24~32px 放大 4~5 倍，像素感锐利）
    for size in (128, 64, 32):
        sm = img.resize((size, size), Image.NEAREST)
        sm.save(os.path.join(dst, '%s_%d.webp' % (code, size)), 'WEBP', quality=90, method=6)
        deep = sm.copy()
        deep = ImageEnhance.Brightness(deep).enhance(0.82)
        deep = ImageEnhance.Color(deep).enhance(1.18)
        deep.save(os.path.join(dst, '%s_deep_%d.webp' % (code, size)), 'WEBP', quality=90, method=6)
    print('%s OK grid=%d px=%dx%d' % (code, g, img.width, img.height))
`;
fs.mkdirSync(DST, { recursive: true });
const out = execFileSync('py', ['-c', py, SRC, DST, SEED, CODES.join(',')], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
console.log(out);
