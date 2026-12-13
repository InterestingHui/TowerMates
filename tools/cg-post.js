// 出图后处理：裁切 / 压暗 / 转 webp
// 用法：node tools/cg-post.js [seed]
//
// 为什么需要这一步（2026-11-26）：
//   ① 尺寸：出图 896×1792（0.5），游戏用 430×900（0.478）——按 DPR=2 出 860×1800，
//      否则在手机上永远只有一半物理像素，这就是用户说的「不高清」；
//   ② 亮度：FLUX 出的暗调图仍比暗色 UI 亮，不压暗的话对话框像贴在别人的截图上面；
//      bd-luma 闸门要求整批 meanL 落在同一带里，这里按场景给系数；
//   ③ 立绘：出图背景不是纯黑（模型会自己加墙面/雾），四周做 alpha 渐隐，
//      叠在面板上才像「站在暗处的人」而不是「一张贴纸」。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'tools', 'art-test');
const OUT_CG = path.join(ROOT, 'assets', 'cg');
const OUT_PT = path.join(ROOT, 'assets', 'portraits');
const SEED = process.argv[2] || '20261126';
// --only=candle,vera（2026-12-03 加）：只处理点名的 key。
// 为什么要有：这个脚本按 mtime 给每个 key 挑最新候选，**跑到哪个 key 就重写哪个 webp**——
// 于是「只想换老者」也会把别人刚出好、还没验收的薇拉一起落盘（2026-12-01 与 12-03 各中招一次，
// 两次都是 git checkout 回滚的）。点名之后，没点到的 key 一个字节都不动。
const ONLY = (() => {
  const a = process.argv.find((x) => x.startsWith('--only='));
  if (!a) return null;
  return new Set(a.slice('--only='.length).split(',').map((x) => x.trim()).filter(Boolean));
})();

// 只处理 cg-gen 里真的声明过的场景键。
// 2026-11-26 踩到两次：art-test 里躺着一张 11-25 的孤儿图（ComfyUI 默认前缀
// `Cinematic_dark_fantasy_game_ba_2026-11-25T02-57-57.png`，尺寸正好过筛），
// 全目录扫描把它当场景处理，assets/cg 里就凭空多出一张谁都不引用的 webp，
// 还把 assetV 指纹带偏了。这里改成白名单：不在 SCENES/PORTRAITS 里的文件名一律跳过。
const { SCENES, PORTRAITS } = require('./cg-gen.js');
// king 只是锚图（序章第二幕从这里派生），游戏里没有「国王」这个对话角色，
// 落盘成 assets/portraits/king.webp 会被闸门的「孤儿资产」咬住 ⇒ 生成但不产出。
const MASTER_ONLY = new Set(['portrait_king']);
const KNOWN = Object.keys(SCENES).map((k) => k)
  .concat(Object.keys(PORTRAITS).map((k) => 'portrait_' + k))
  .filter((k) => !MASTER_ONLY.has(k));

const W = 860;
const H = 1800;

// 每个场景的压暗系数：默认 0.92（FLUX 的暗部本身就压得住，不需要再狠砍），
// 天空/黎明类要更狠——它们自带大面积中间调，会顶到「亮部糊满屏」的红线。
// 实测（第一批 19 张，meanL 为压暗前）：roof 62.7 / dawn 57.9 / intro4 55.2 / core 48.3。
// bd-luma 的带是 20–50，上面几张必须更狠；其余 0.92 就够（FLUX 的暗部本来就压得实）。
// 2026-11-26 重标（FLUX 换掉 SDXL 后实测）：新图本身比 SDXL 暗一大截，
// 原来那套 0.58–0.92 的系数是给 SDXL 的，套到 FLUX 上会把 roof 压到 19、
// dawn 直接压成 9.6（几乎全黑，只剩一道地平线）。现在：
//   · roof 几乎不压（0.95）：塔顶夜空本来就在带的下缘；
//   · dawn 反而要**提亮**（1.30）：黑海占九成，不提就掉出 20 以下；
//   · 其余按各自 raw 值微调，目标都落在 meanL 22–38。
const DIM = {
  dawn: 1.15, roof: 0.95, town: 0.86, ridge: 0.86, window: 0.90,
  // 2026-11-28：四幕换成**写实实拍**（STYLE_FILM）后整体亮了 8–12（raw 47–51，
  // 绘画版是 30 出头）——写实皮肤的高光本来就多。系数从 0.9+ 降到 0.68–0.76，
  // 压回 34–36，与 20 张空镜（均值 31.7）同带。
  // 2026-11-28 晚（全批换动画风后重标）：新图 raw 差异极大——intro1 26.8 / intro2 49.1 /
  // intro3 53.1 / intro4 78.7（黎明那张是紫粉晚霞）。系数按「压到 28–34」倒推，
  // 不再是同一套乘数。空镜的 raw 实测 21–35，本来就在带内，系数全部给 1.0。
  // 2026-12-04 重绘三张（城门→塔 / 握手→不接触 / 两个黑球→无封印）：
  // 新图的 meanL 是 154.9 / 71.9 / 91.7，比旧版亮一个档，系数按「乘法压到 30 上下」重算。
  intro4: 0.20, intro2: 0.44, intro1: 0.34, intro3: 0.53,
  // 2026-12-04 新九张：首轮按默认 0.92 压完实测 meanL 45–79，全部顶穿 bd-luma 的 20–50 带。
  // 系数按「压到 30 上下」倒推（chapel 那张有整面彩窗，最亮）。
  tome: 0.69, library: 0.55, chapel: 0.37, gearhall: 0.66, cistern: 0.63,
  cell: 0.70, mirrorhall: 0.54, ossuary: 0.56, corridor2: 0.58,
  core: 1.00, corridor: 1.00, gate: 1.00, market: 1.00, namewall: 1.00,
  stairs: 1.00, reddoor: 1.00, ledger: 1.00, forge: 1.00,
};

// 2026-11-26 柔版：出图脚本带 --soft 时文件名是 <key>_soft_<seed>.png，落盘要覆盖同名正式资产，
// 但亮度系数得走柔版那套——柔版整体更亮，沿用暗版系数会顶穿 bd-luma 的上带（20–50）。
// 21:0x 二次校准：regress 的「序章四幕与 20 张背景亮度差 ≤ 6」咬出来了——
// 柔版序章 38.2 vs 背景 31.7（差 6.5，超 0.5）。系数整体再降 0.05，把序章压回 36 上下。
const DIM_SOFT = {
  intro1: 0.75, intro2: 0.73, intro3: 0.75, intro4: 0.77,
  dawn: 0.95, roof: 0.86, town: 0.80, ridge: 0.80, window: 0.84,
  core: 0.84, corridor: 0.82, gate: 0.84, market: 0.86, namewall: 0.84,
  stairs: 0.84, reddoor: 0.84, ledger: 0.86, forge: 0.86, bell: 0.84,
};

// 色相补偿（度）：anime 档的烛光会随机落在 19-25°（黄铜族要求 26-50°），重跑不可控。
// 这里做确定性的后期修正——只旋转「暖色段 + 高饱和」的像素，冷色月光和中性灰不动。

// anime 场景的提亮系数：二次元底图普遍压得很暗（实测 7-22），按 DIM 暗版系数再压会掉出 bd-luma 下限。
// 目标均值 24 上下（20-50 带的中下段，和序章 32-38 留出层级差）。dawn 是结局远景，本身 7.2，系数给太大会毁氛围，先 2.4。
// 2026-11-28 晚：**清空**。这套 1.5–2.5 的提亮系数是「二次元底图普遍很暗（7–22）」那批的口径，
// 而换成 ANIME_SCENE（线稿+赛璐璐+明亮光）之后，实测 raw 已经在 21–35，再乘 1.9 直接顶穿到 59。
// 留一个空对象而不是删掉分支：确认优先级 bug（DIM_ANIME 分支在 DIM 之前）不再复发。
const DIM_ANIME = {};
const HUE_FIX = {
  gate: 26, corridor: 23, market: 24, passage: 26, wolfhall: 38, empty: 21,
  stairs: 24, throne: 36, reddoor: 38, ledger: 25, ridge: 30, town: 12,
  bell: 8, namewall: 19, carve: 24, forge: 34, core: 22, roof: 27,
  // 2026-11-28：intro2 的烛光实测 58°（柠檬黄），超上限 8 度。补偿从 19 加到 30。
  // 其余四幕的补偿值留给下一批按实测微调，别凭感觉一次改一排。
  // 2026-11-28 二次校准：补偿是**正向旋转**，加过头会更大——intro2 从 19 加到 30，
  // 实测反而 58°→67°（斜率约 0.82）。按斜率倒推：intro2 要 48° ⇒ 补偿 7；
  // intro3 新图实测 57°（补偿 8）⇒ 补偿 -3。负数合法（就是往红方向转）。
  // 2026-11-28 三校准：补偿归零。按斜率倒推，intro2 原图本身就在 42°（黄铜族中段），
  // 补偿 7 反而把它推到 48（偏绿）。**写实烛光本来就比绘画版更黄**，
  // 为了让数字好看去转色相是本末倒置——42° 在 26–50 里，不动它。
  window: 18, dawn: 13, intro2: 0, intro3: 0,
  // 2026-12-13：intro4 从表里**摘掉**（原来 12）。第四幕换成「夜里的高塔 + 门内暖光」后，
  // 画面六成是深蓝夜空，而下面这段色相收敛里有一条「冷部高饱和像素饱和度减半」——
  // 深蓝降到一半饱和度时 R 通道被抬起来（R 权重 0.213、B 只有 0.072）⇒ 整片夜空**变亮**，
  // 落盘 meanL 从按 tgt 反算的 32 顶到 44（report 印的还是压暗前的 before，看着像「已压好」，
  // 所以这个坑第一次要靠肉眼在整屏上才看得出来）。intro1 当初摘出去是同一个理由（见 FOCUS 注释）。
  // 这一幕的暖光只有门里那一道，色相本来就在 26–50 里，不需要补偿。
};

// 2026-11-29：intro1 重做成「皇宫空中掳走」后，画面右下角多了一盏很亮的壁灯（40×40 窗口
// 均值 148），整张图的最亮点被拉到 fY 91%——正好落在对白框里，bd-luma 的「视觉焦点」判红。
// 同时这张图冷色面积大（夜窗/彩窗），HUE_FIX 的「冷部饱和度减半」会把大片深蓝提亮，
// 整图 meanL 从 31 顶到 42（序章四幕均值 38.2 vs 背景 31.7，同带判定差 6.5 也红）。
// 处置：① intro1 从 HUE_FIX 里摘出去（它的暖光本来就在 22°，不需要转色相）；
//       ② 加一道确定性的**焦点暗角**，把光收回到人物身上。暗角在压暗之前做，
//          这样最终 meanL 仍由 tgt 反算，不会被暗角带偏。
const FOCUS = {
  intro1: { cx: 0.52, cy: 0.42, r0: 0.30, r1: 0.95, amt: 0.35 },
  // 2026-11-30：国王页重做成「与第一幕同一座大厅」后，左下角大理石地被吊灯照到 131，
  // 最亮点落到 fY 85.6%（对白框位置）。同一把暗角，把光收回国王与手帕上。
  intro2: { cx: 0.50, cy: 0.48, r0: 0.30, r1: 0.95, amt: 0.42 },
};

// 立绘的定点调色（2026-11-30 20:5x，用户第二次报障「姐姐的脸还是很亮，小图看不清」）。
// 先说清楚为什么不是重出：这一幕试过三版近景 txt2img + 一版 Qwen-Image-Edit（以薇拉为参考），
// 近景下 FLUX 一律滑向写实厚涂（皮肤有体积高光和毛孔），与全作赛璐璐立绘断裂得更厉害。
// 病根于是拆成两条，各用对症的工具：
//   ① 「脸太小」＝构图问题 ⇒ CSS 换取景（style.css 里 `.pt[data-char="weiluo"]` 放大 270%，只这一张）；
//   ② 「脸太亮」＝像素问题 ⇒ 这里做高光压缩，把挤在 235–255 的皮肤拉回可读的层次。
// 实测这张的皮肤区 p50=192、p95=251、27.9% 的像素 >235（就是一块死白的来源）。
// 参数：hl=压缩起点，k=高光段保留比例，c=压完补一点对比。
const PT_GRADE = {
  // 2026-11-30 21:0x 实测定论：**这张图不该做高光压缩**。
  // 试过 hl=190/k=0.55（把 27.9% 的 >235 皮肤压到 0%），脸反而更平——
  // 它的问题不是过曝，是**正面平光本身没有结构**：亮部里根本没有信息，
  // 压下来只会从「白」变「灰」，提对比又立刻顶回死白（p95 251 起步）。
  // 所以这张的处置只有一条：CSS 换取景放大（让五官线条占更多像素），像素层面不动。
  // 机制留着，以后有哪张立绘真的色偏（不是「平」）再往里加。
};

// 收尾锐化（2026-12-12 用户：「魔王掳走公主的那个画面感觉很模糊」）。
// 病根不在压缩：母图 1024×1536 按 0.478 画幅裁完只剩 734px 宽，再放大到 860 上屏
//（1.17 倍），中间还有一道压暗——细节是「被放大 + 被压暗」磨掉的，不存在于像素里。
// UnsharpMask 是唯一能动这段的处理：只提边缘对比，不改构图、不改色相、不动亮度均值
//（实测 meanL 32.0→32.1，仍在 bd-luma 的 20–50 带内）。
// 表里没点名的场景一律不锐化——全批加锐会把 20 张空镜的雾感和颗粒一起顶出来。
// 两道是有分工的（12-12 对照过 4 档）：大半径（14px/45%）压掉画面里那层**绘制的雾**
// ——画面模糊的第一因就是雾把中间调全抹平了；小半径（1.2px/110%）才提边缘。
// 只上小半径 ⇒ 边缘锐了但整张还是灰的；只上大半径 ⇒ 干净但软。
const SHARPEN = {
  intro1: [[14, 45, 1], [1.2, 110, 2]],   // [radius, percent, threshold] × 由粗到细
};

const py = String.raw`
import sys, os, json
from PIL import Image, ImageFilter
ImSize = Image
import numpy as np

src, out_cg, out_pt, seed = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
W, H = int(sys.argv[5]), int(sys.argv[6])
dim_json = sys.argv[7]
DIM = json.loads(dim_json)
DIM_SOFT = json.loads(sys.argv[8]) if len(sys.argv) > 8 else {}
HUE_FIX = json.loads(sys.argv[10]) if len(sys.argv) > 10 else {}
DIM_ANIME = json.loads(sys.argv[11]) if len(sys.argv) > 11 else {}
FOCUS = json.loads(sys.argv[12]) if len(sys.argv) > 12 else {}
PT_GRADE = json.loads(sys.argv[13]) if len(sys.argv) > 13 else {}
ONLY = set(json.loads(sys.argv[14])) if len(sys.argv) > 14 else None
KNOWN = set(json.loads(sys.argv[9])) if len(sys.argv) > 9 else None
SHARPEN = json.loads(sys.argv[15]) if len(sys.argv) > 15 else {}

os.makedirs(out_cg, exist_ok=True)
os.makedirs(out_pt, exist_ok=True)
report = []

def fit_crop(im, tw, th):
    w, h = im.size
    scale = max(tw / w, th / h)
    im2 = im.resize((max(tw, int(round(w * scale))), max(th, int(round(h * scale)))), Image.LANCZOS)
    w2, h2 = im2.size
    x0 = (w2 - tw) // 2
    # 垂直方向偏上取景：下部留给对话框
    y0 = int(round((h2 - th) * 0.36))
    return im2.crop((x0, y0, x0 + tw, y0 + th))

def mean_l(im):
    a = np.asarray(im.convert('RGB')).astype(np.float32)
    # 感知亮度（Rec.709），和 bd-luma 的口径一致
    return float((a[:,:,0]*0.2126 + a[:,:,1]*0.7152 + a[:,:,2]*0.0722).mean())

# 同一场景可能有多份（换 seed / 换模型重出）。**按修改时间取最新**，不按文件名——
# 2026-11-26 踩到：dawn_20261128 是 11-25 用 SDXL 出的旧图，按名字排序会把新的 FLUX 版覆盖掉。
# 只认「这一代」的图：场景 896×1792、立绘 768×960。旧 SDXL 那批是 832×1216，
# 尺寸不同 ⇒ 直接排除。不这么筛的话，某个 key 今天没重出，就会静默沿用旧图
#（2026-11-26 实际踩到：roof/dawn/intro1-4 六张还是昨天的 SDXL 版，肉眼看不出来，
#  因为文件名一样、都被裁成 860×1800）。
cands = {}
for fn in os.listdir(src):
    if not fn.endswith('.png'):
        continue
    key = fn[:-4]
    if '_' in key:
        key = key.rsplit('_', 1)[0]     # 去掉 _<seed>
    # 柔版样张 <key>_soft 与暗版 <key> 共用同一个产物名，按 mtime 自然挑最新（谁最后跑用谁）
    soft = key.endswith('_soft')
    if soft:
        key = key[:-5]
    # 画风档位样张 <key>_<art> 同理：剥掉档位后缀当正式 key 用，
    # 否则会被下面的白名单当成「未声明的场景」直接跳过（2026-11-26 实测踩到）。
    for suf in ('_hanban', '_cg3d', '_semiM', '_semi', '_anime', '_real'):
        if key.endswith(suf):
            key = key[:-len(suf)]
            break
    if KNOWN is not None and key not in KNOWN:
        continue       # 不在 cg-gen 声明里的图（默认前缀的孤儿图）一律不进资产目录
    p = os.path.join(src, fn)
    try:
        w, h = ImSize.open(p).size
    except Exception:
        continue
    ok_size = (w >= 896 and h >= 1500) or (w == 768 and h == 960)
    if not ok_size:
        continue
    # soft 必须随候选一起存。原先它是循环变量，等真正处理时早被遍历的最后一个文件覆盖了——
    # 结果柔版一律按暗版系数压暗（2026-11-26 实测：intro1 算出来 35.8，本该是 40.3×0.75=30.2）。
    if key not in cands or os.path.getmtime(p) > os.path.getmtime(cands[key][0]):
        cands[key] = (p, soft)

# --only：只处理点名的 key（2026-12-03）。这个脚本按 mtime 给每个 key 挑最新候选，
# 跑到哪个 key 就重写哪个 webp ⇒「只想换老者」会把别人刚出好、还没验收的立绘一起落盘
# （12-01 与 12-03 各中招一次，两次都靠 git checkout 回滚）。点名之后没点到的 key 一个字节不动。
if ONLY is not None:
    drop = [k for k in cands if k not in ONLY and k[len('portrait_'):] not in ONLY]
    for k in drop:
        cands.pop(k, None)
    print('--only：只处理 ' + (', '.join(sorted(cands)) or '（没有匹配的 key）'))

for key, (p, soft) in sorted(cands.items()):
    im = Image.open(p).convert('RGB')

    if key.startswith('portrait_'):
        who = key[len('portrait_'):]
        im2 = fit_crop(im, 768, 960)
        # 定点调色（见 JS 侧 PT_GRADE 注释）：只压高光，不动中间调与色相
        g = PT_GRADE.get(who)
        if g:
            a0 = np.asarray(im2).astype(np.float32)
            L = a0[:,:,0]*0.2126 + a0[:,:,1]*0.7152 + a0[:,:,2]*0.0722
            hi = float(g['hl']); k = float(g['k'])
            m = L > hi
            scaleL = np.where(m, (hi + (L - hi) * k) / np.maximum(L, 1e-3), 1.0)
            a0 = np.where(m[:,:,None], a0 * scaleL[:,:,None], a0)
            c = float(g.get('c', 0) or 0)
            if c:
                a0 = (a0 - 128.0) * (1.0 + c) + 128.0
            im2 = Image.fromarray(np.clip(a0, 0, 255).astype(np.uint8))
        a = np.asarray(im2).astype(np.float32)
        # 边缘 alpha 渐隐：左右各 9%、上 6%、下 12%（人物基本在中间，吃不到）
        hh, ww = a.shape[:2]
        yy, xx = np.mgrid[0:hh, 0:ww]
        m = np.ones((hh, ww), dtype=np.float32)
        mx = int(ww * 0.09); my_t = int(hh * 0.06); my_b = int(hh * 0.12)
        ramp = lambda d, n: np.clip(d / max(1, n), 0, 1)
        m = np.minimum(m, ramp(xx, mx))
        m = np.minimum(m, ramp(ww - 1 - xx, mx))
        m = np.minimum(m, ramp(yy, my_t))
        m = np.minimum(m, ramp(hh - 1 - yy, my_b))
        alpha = (np.clip(m, 0, 1) ** 1.4 * 255).astype(np.uint8)
        rgba = np.dstack([np.asarray(im2).astype(np.uint8), alpha])
        dst = os.path.join(out_pt, who + '.webp')
        Image.fromarray(rgba, 'RGBA').save(dst, 'WEBP', quality=90, method=6)
        report.append((who, 'pt', 0, os.path.getsize(dst) // 1024))
        continue

    im2 = fit_crop(im, W, H)
    # 焦点暗角：把最亮点收回人物身上（intro1 用；参数见 JS 侧 FOCUS 的注释）
    fx = FOCUS.get(key)
    if fx:
        a0 = np.asarray(im2).astype(np.float32)
        hh_, ww_ = a0.shape[:2]
        yy_, xx_ = np.mgrid[0:hh_, 0:ww_]
        nx = xx_ / max(1, ww_); ny = yy_ / max(1, hh_)
        d = np.sqrt((nx - fx['cx']) ** 2 + ((ny - fx['cy']) * 1.15) ** 2)
        t = np.clip((d - fx['r0']) / max(1e-6, fx['r1'] - fx['r0']), 0, 1)
        f = 1.0 - fx['amt'] * (t * t * (3 - 2 * t))
        im2 = Image.fromarray(np.clip(a0 * f[:, :, None], 0, 255).astype(np.uint8))
    if key in HUE_FIX:
        hsv = np.asarray(im2.convert('HSV')).astype(np.int16)
        hh_, ss_, vv_ = hsv[:,:,0], hsv[:,:,1], hsv[:,:,2]
        warm = (hh_ < 45) & (ss_ > 25)   # 60 的阈值把暗部烛光全挡住（实测 gate 只剩 18% 像素被补偿）
        shift = int(round(HUE_FIX[key] * 255 / 360))
        hh_ = np.where(warm, (hh_ + shift) % 256, hh_)
        # IQR 收窄：暖段低饱和像素（烛光照到冷墙的反弹）色相散布大，把饱和度压到 40 以下推成中性灰，
        # 只留高饱和烛光本体当「这一盏灯」——画面不脏，warm IQR 收进 16（2026-11-27 anime 场景实测）
        # 对暖段全体做 hue 收敛（向中位看齐），散布（IQR）自然收紧——
        # bd-luma 在 RGB 域只统计亮暖光（r>140 且 r>b+30），压低饱和像素打不中它，
        # 必须直接收 hue 分布。retaining 亮度/饱和度，只动 hue。
        idx = np.where(warm)
        if idx[0].size > 500:
            med_h = np.median(hh_[idx])
            spread = 10 * 255 / 360   # 允许 ±10° 散布
            hh_[idx] = np.clip(hh_[idx], med_h - spread, med_h + spread).astype(np.int16)
        im2 = Image.fromarray(np.dstack([hh_, ss_, vv_]).astype(np.uint8), 'HSV').convert('RGB')
    before = mean_l(im2)
    # 2026-11-28 晚：改成**按目标反算系数**。手填的表（DIM / DIM_SOFT / DIM_ANIME 三套）
    # 在「整批换画风」时必然过期一次——实际已经过期两次（厚涂→写实→动画），
    # 每次都把一批图顶到 59 或压到 13。真正要守的只有一条：落进 20–50 且整批同带。
    # 特例只留两个：dawn（黑海占九成，允许更暗）、序章四幕（叙事要亮一点）。
    tgt = 30.0
    if key == 'dawn':
        tgt = 24.0
    elif key.startswith('intro'):
        tgt = 32.0
    if soft:
        tgt -= 2
    k = 1.0 if before <= 1e-3 else max(0.30, min(3.0, tgt / before))
    a = np.clip(np.asarray(im2).astype(np.float32) * k, 0, 255)
    a = np.where(a < 6, 0, a)      # 死黑，避免 webp 把暗部糊成灰雾
    out = Image.fromarray(a.astype(np.uint8))
    if key in HUE_FIX:
        # hue 收敛必须在提亮之后做：bd-luma 只统计亮暖像素（r>140 且 r>b+30），
        # 提亮前压不住它们（暗橙提亮后才过 r>140 的门）。对最终像素的暖段向中位收敛 ±10°。
        hsv2 = np.asarray(out.convert('HSV')).astype(np.int16)
        h2, s2, v2 = hsv2[:,:,0], hsv2[:,:,1], hsv2[:,:,2]
        warm2 = (h2 < 60) & (s2 > 25)
        # 第二光源压制：冷部高饱和像素（蓝月光/紫余晖）饱和度减半 ⇒ r>b+30 判定不再成立 ⇒ 不进 wh 数组
        cool2 = (h2 >= 150) & (h2 <= 255) & (s2 > 40)
        s2[cool2] = (s2[cool2] * 0.5).astype(np.int16)
        idx2 = np.where(warm2)
        if idx2[0].size > 500:
            med2 = np.median(h2[idx2])
            spread2 = int((2 if key == 'reddoor' else 4) * 255 / 360)
            h2[idx2] = np.clip(h2[idx2], med2 - spread2, med2 + spread2).astype(np.int16)
            out = Image.fromarray(np.dstack([h2, s2, v2]).astype(np.uint8), 'HSV').convert('RGB')
    sh = SHARPEN.get(key)
    if sh:
        for st in (sh if isinstance(sh[0], (list, tuple)) else [sh]):
            out = out.filter(ImageFilter.UnsharpMask(radius=float(st[0]), percent=int(st[1]), threshold=int(st[2])))
    dst = os.path.join(out_cg, key + '.webp')
    out.save(dst, 'WEBP', quality=88, method=6)
    report.append((key, 'cg', round(before, 1), os.path.getsize(dst) // 1024))

tot = sum(r[3] for r in report)
for r in report:
    print('%-14s %-3s meanL=%-6s %5d KB' % (r[0], r[1], r[2], r[3]))
print('---', len(report), 'files', tot, 'KB total')
`;

const tmp = path.join(ROOT, 'tools', '_cg_post.py');
fs.writeFileSync(tmp, py.replace(/^\n/, ''), 'utf8');
try {
  const out = execFileSync(process.env.CG_PYTHON || 'python', [tmp, SRC, OUT_CG, OUT_PT, SEED, String(W), String(H), JSON.stringify(DIM), JSON.stringify(DIM_SOFT), JSON.stringify(KNOWN), JSON.stringify(HUE_FIX), JSON.stringify(DIM_ANIME), JSON.stringify(FOCUS), JSON.stringify(PT_GRADE), JSON.stringify(ONLY ? Array.from(ONLY) : null), JSON.stringify(SHARPEN)], {
    encoding: 'utf8',
  });
  process.stdout.write(out);
} finally {
  try { fs.unlinkSync(tmp); } catch (e) { /* keep */ }
}
