# Boss 棋盘图标烘焙：tools/art-test/boss_<id>_<seed>.png → assets/bosses/<id>.webp
# 由 tools/boss-bake.js 调用（别单独跑，路径由它给）：
#   python tools/boss-bake.py <src.png> <dst.webp>
#
# 三件事：抠掉黑底 → 裁空白补成方图 → 缩 192 并轻微提亮（棋盘是暗的，原图高光太亮会像贴纸）。
#
# 2026-12-05 换了抠底算法，原因记在这儿（别再改回去）：
#   旧版用「四角 floodfill 洋红」，而 PIL 的 thresh 是**相对种子像素的固定容差**。
#   这批出图每张都有一道从右上角打下来的光柱，背景被它照亮成一段亮度渐变；
#   渐变一旦偏离种子值超过 thresh，floodfill 就停在那儿 —— 于是 7/7 张图标的右上角
#   留下一块**不透明白灰楔形**（看起来像折角/脏斑），而且它撑大了包围盒、把 Boss 缩小了一圈。
#   现改**链式容差 BFS**：每一步只比较相邻像素（默认差 ≤5 就继续），渐变能一路跟进、
#   主体轮廓处的跳变则被挡住；跑在 1/4 下采样图上（快且抗噪），再放大回去。
#   最后按连通域砍掉剩下的碎片（光柱核心被主体挡在后面、与边界不连通的那几块）。
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageEnhance

SRC, DST = sys.argv[1], sys.argv[2]
STEP = float(sys.argv[3]) if len(sys.argv) > 3 else 5.0     # 相邻像素亮度差容差
SC = 4                                                      # BFS 的下采样倍数

im = Image.open(SRC).convert("RGB")
W, H = im.size

# ---- 1) 链式容差 BFS 抠底（从四条边界出发，只走「亮度缓变且不过亮」的像素）----
small = im.resize((W // SC, H // SC), Image.BOX)
a = np.asarray(small).astype(np.float32)
lum = 0.2126 * a[:, :, 0] + 0.7152 * a[:, :, 1] + 0.0722 * a[:, :, 2]
h, w = lum.shape
bg = np.zeros((h, w), bool)
dq = deque()
for x in range(w):
    for y in (0, h - 1):
        if not bg[y, x]:
            bg[y, x] = True
            dq.append((y, x))
for y in range(h):
    for x in (0, w - 1):
        if not bg[y, x]:
            bg[y, x] = True
            dq.append((y, x))
while dq:
    y, x = dq.popleft()
    v = lum[y, x]
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < h and 0 <= nx < w and not bg[ny, nx]:
            if abs(lum[ny, nx] - v) <= STEP:
                bg[ny, nx] = True
                dq.append((ny, nx))

mk = Image.fromarray((bg * 255).astype(np.uint8), "L").resize((W, H), Image.BILINEAR)
alpha = np.where(np.asarray(mk) > 115, 0, 255).astype(np.uint8)

# ---- 2) 连通域清理：只留占不透明面积 ≥1.5% 的块（本体 + 可能与本体分离的武器）----
fg = (alpha > 128).astype(np.uint8)
keep = np.zeros_like(fg)
seen = np.zeros_like(fg)
comp = []
for Y in range(0, H, 2):
    for X in range(0, W, 2):
        if fg[Y, X] and not seen[Y, X]:
            q = deque([(Y, X)])
            seen[Y, X] = 1
            cells = [(Y, X)]
            while q:
                y, x = q.popleft()
                for dy in (-2, 0, 2):
                    for dx in (-2, 0, 2):
                        ny, nx = y + dy, x + dx
                        if 0 <= ny < H and 0 <= nx < W and fg[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = 1
                            q.append((ny, nx))
                            cells.append((ny, nx))
            comp.append(cells)
tot = sum(len(c) for c in comp) or 1
for c in comp:
    if len(c) * 100.0 / tot >= 1.5:
        for (y, x) in c:
            keep[y, x] = 1
# 采样是隔 2px 一个点 ⇒ 补成 2x2 小块，否则 alpha 会被打成棋盘格
for _dy in (0, 1):
    for _dx in (0, 1):
        keep |= np.roll(np.roll(keep, -_dy, 0), -_dx, 1)
alpha = np.where(keep > 0, alpha, 0).astype(np.uint8)

# ---- 3) 边缘两遍软化（硬 alpha 在 34px 上有一圈锯齿）----
af = alpha.astype(np.float32)
for _ in range(2):
    af = (af + np.roll(af, 1, 0) + np.roll(af, -1, 0) + np.roll(af, 1, 1) + np.roll(af, -1, 1)) / 5.0
im.putalpha(Image.fromarray(af.astype(np.uint8)))

# ---- 4) 裁包围盒（6% 呼吸位）→ 补方 → 缩 192 → 提亮 ----
ys, xs = np.where(alpha > 20)
if len(xs):
    pad = int(max(xs.max() - xs.min(), ys.max() - ys.min()) * 0.06)
    im = im.crop((max(0, xs.min() - pad), max(0, ys.min() - pad),
                  min(im.width, xs.max() + pad), min(im.height, ys.max() + pad)))
side = max(im.size)
canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
canvas.paste(im, ((side - im.width) // 2, (side - im.height) // 2), im)
im = canvas.resize((192, 192), Image.LANCZOS)
im = ImageEnhance.Brightness(im).enhance(1.42)
im = ImageEnhance.Color(im).enhance(0.96)
im.save(DST, "WEBP", quality=92, method=6)
print("bg %.0f%%  crop %d" % ((alpha == 0).mean() * 100, side))
