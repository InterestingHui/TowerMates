// Boss 图标 · 像素风生成 + 真像素化烘焙（2026-12-08 用户拍板「整个地图改成像素版」）
// 用法：node tools/boss-pixel.js [seed]
// 产出：tools/art-test/bosspix_<id>_<seed>.png（黑底像素风）
//    →  直接烘成 assets/bosses/<id>.webp（品红底无益于 Boss——Boss 图标带深底光晕，沿用黑底色键）
// Boss 主体句与 boss-cg.js 同源（只换风格段），黑底 → 色键抠图 → 网格吸附 → 调色板 → NEAREST 192。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HOST = '127.0.0.1';
const PORT = 8188;
const UNET = 'flux-2-klein-9b-Q4_K_M.gguf';
const TEXT_ENC = 'qwen_3_8b_fp8mixed.safetensors';
const VAE = 'flux2-vae.safetensors';
const OUT = path.join(__dirname, 'art-test');
const W = 896;
const H = 896;
const STEPS = 24;
const SEED = process.argv[2] || '20261252';
const ROOT = path.resolve(__dirname, '..');
const BOSS_OUT = path.join(ROOT, 'assets', 'bosses');

// 像素风格段（与小怪同语法，但 Boss 要「满格大家伙」气场：占格更满、色板压暗）
const STYLE = 'pixel art game boss sprite, chunky visible square pixels on a regular 32x32 grid blown up with nearest-neighbour, '
  + 'strictly limited palette of about twenty colours, dark fantasy dungeon boss palette, muted and desaturated, '
  + 'hard one-pixel near-black outline, flat colour blocks, hard-edged shading, dithering only inside large shadows, '
  + 'colossal and imposing, filling most of the frame, single creature centered, full body inside the frame, '
  + 'three-quarter view facing the viewer, pure black background, '
  + 'no anti-aliasing, no blur, no gradients, no text, no frame, no environment, no ground';
const NEG = 'anti-aliasing, smooth gradient, soft edges, blurry, brush strokes, painting, oil paint, 3d render, photograph, '
  + 'realistic, fine detail, noise, film grain, neon, cyan bloom, saturated candy colours, '
  + 'text, letters, watermark, signature, frame, border, multiple creatures, background scenery, ground, floor, '
  + 'human, humanoid face, wings';

const BOSSES = {
  rustfang: 'a colossal rusted iron gate-beast, its body a thick rectangular slab of corroded iron '
    + 'shaped like a standing door, a deep vertical seam down the middle where two halves meet, '
    + 'a row of blunt iron teeth along the bottom edge, '
    + 'four heavy gear teeth jutting from its shoulders and flanks, huge rivets and hammer marks, '
    + 'flaking orange-brown rust over black iron, '
    + 'two small burning amber lights deep inside the seam serving as eyes',
  ashfang: 'a colossal hollow furnace-beast, its body a squat iron furnace caked in grey ash, '
    + 'a wide cracked mouth-furnace at the front with embers glowing deep inside, '
    + 'broken chimney stubs on its back venting thin smoke, '
    + 'ash-grey and charred black plating, peeling soot, heat-cracked seams, '
    + 'two dull red coals for eyes deep in the mouth',
  bellfang: 'a colossal cracked bronze bell-beast, its body a hanging bell split down one side, '
    + 'a heavy clapper hanging out of the bell mouth like a tongue between iron teeth, '
    + 'verdigris green patina over dark bronze, deep dents and a long fracture, '
    + 'two small pale gold lights in the shadow under the bell rim serving as eyes',
  yanmo: 'a massive iron forge-demon standing upright, its chest is an open furnace with molten metal glowing inside, '
    + 'a thick leather apron fused into its body, one arm ending in a pair of long iron tongs instead of a hand, '
    + 'soot-black iron plating, heat-scarred and blistered, rivers of cooled slag running down its legs, '
    + 'two white-hot eyes under a low heavy brow, embers drifting up from its shoulders',
  mowang: 'a towering demon king in black spiked plate armour, a jagged iron crown fused into a horned helm, '
    + 'a torn black cloak hanging off one shoulder, a long broken sword held point-down in both hands, '
    + 'cold violet light in the eye slits, deep black steel with a faint purple rim, '
    + 'nothing but armour and shadow, no exposed skin',
  zhongyao: 'a gaunt clockwork warden, its body a tall brass clock case split open at the chest showing rows of gears, '
    + 'one arm replaced by a long swinging pendulum, four thin brass hands hanging at its sides, '
    + 'tarnished brass and dark wood, two pale gold eyes, a blank face plate with no features',
  beimou: 'a colossal stone tablet golem, its body a single slab of dark granite covered in carved illegible names, '
    + 'a stone chisel fused into one fist, hairline cracks glowing faint cyan from inside, '
    + 'chipped edges, moss in the seams, two cold blue lights for eyes, heavy square shoulders',
};

function post(body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: HOST, port: PORT, path: '/prompt', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error(b.slice(0, 300))); } });
    });
    req.on('error', reject);
    req.write(data); req.end();
  });
}
function getJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: HOST, port: PORT, path: p }, (res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error(b.slice(0, 300))); } });
    }).on('error', reject);
  });
}
function download(filename, subfolder, dest) {
  return new Promise((resolve, reject) => {
    const q = `/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder || '')}&type=output`;
    http.get({ host: HOST, port: PORT, path: q }, (res) => {
      const f = fs.createWriteStream(dest);
      res.pipe(f);
      f.on('finish', () => f.close(() => resolve(dest)));
      f.on('error', reject);
    }).on('error', reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function workflow(prompt, neg, seed, prefix, cfg) {
  return {
    1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: UNET } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: TEXT_ENC, type: 'flux2' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: VAE } },
    4: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: prompt } },
    5: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: neg } },
    6: { class_type: 'EmptyFlux2LatentImage', inputs: { width: W, height: H, batch_size: 1 } },
    7: { class_type: 'Flux2Scheduler', inputs: { steps: STEPS, width: W, height: H } },
    8: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    9: { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg: cfg } },
    10: { class_type: 'RandomNoise', inputs: { noise_seed: seed, control_after_generate: 'fixed' } },
    11: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['10', 0], guider: ['9', 0], sampler: ['8', 0], sigmas: ['7', 0], latent_image: ['6', 0] } },
    12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    13: { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: prefix } },
  };
}

async function run(wf, key, seed) {
  const r = await post({ prompt: wf, client_id: 'towermates-bosspix' });
  if (!r.prompt_id) throw new Error(JSON.stringify(r).slice(0, 400));
  for (let i = 0; i < 400; i++) {
    await sleep(1000);
    const h = await getJson('/history/' + r.prompt_id);
    const item = h[r.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') throw new Error('comfy: ' + JSON.stringify(item.status).slice(0, 200));
    const imgs = (item.outputs || {})['13'] && item.outputs['13'].images;
    if (imgs && imgs.length) {
      const dest = path.join(OUT, `${key}_${seed}.png`);
      await download(imgs[0].filename, imgs[0].subfolder, dest);
      return dest;
    }
  }
  throw new Error('timeout ' + key);
}

// 烘焙：黑底色键 → 网格吸附+调色板 → 方形补边 → NEAREST 192 → webp
const bakePy = String.raw`
import sys, os
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
T0, T1 = 30.0, 90.0
MAX_COLORS = 26

im = Image.open(src).convert('RGB')
a = np.asarray(im).astype(np.float32)
# 黑底（四角中值）
k = 36
corners = np.concatenate([a[:k,:k].reshape(-1,3), a[:k,-k:].reshape(-1,3),
                          a[-k:,:k].reshape(-1,3), a[-k:,-k:].reshape(-1,3)])
bg = np.median(corners, axis=0)
d = np.sqrt(((a-bg)**2).sum(axis=2))
alpha = np.clip((d-T0)/(T1-T0), 0, 1)
a3 = alpha[...,None]
fg = np.clip((a-(1-a3)*bg)/np.maximum(a3,0.10), 0, 255)
rgb = np.where(a3>0.03, fg, 0.0)

# 网格吸附（同 minion-bake-pixel：6..40 搜格距，取格内方差最小）
ys, xs = np.where(alpha > 0.5)
best_g, best_score = 1, None
if len(xs) >= 500:
    sel = np.random.RandomState(7).choice(len(xs), min(4000, len(xs)), replace=False)
    sx, sy = xs[sel], ys[sel]
    pts = rgb[sy, sx]
    for g in range(6, 41):
        key = (sx // g) * 100000 + (sy // g)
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
g = best_g

# 网格对齐包围盒
al = alpha > 0.12
ys, xs = np.where(al)
x0, x1, y0, y1 = xs.min(), xs.max()+1, ys.min(), ys.max()+1
gx0, gy0 = (x0//g)*g, (y0//g)*g
gw = max(g, ((x1-gx0+g-1)//g)*g); gh = max(g, ((y1-gy0+g-1)//g)*g)
eh = min(gh, alpha.shape[0]-gy0); ew = min(gw, alpha.shape[1]-gx0)
crop_rgb = rgb[gy0:gy0+eh, gx0:gx0+ew]
crop_a = alpha[gy0:gy0+eh, gx0:gx0+ew]
# 统一 alpha 到 0..255 域（与小怪烘焙一致；alpha 本身是 0..1 float）
crop_a = crop_a * 255.0
ph, pw = gh//g, gw//g
small = np.zeros((ph, pw, 4), dtype=np.float32)
for iy in range(ph):
    for ix in range(pw):
        r0, r1 = iy*g, (iy+1)*g
        c0, c1 = ix*g, (ix+1)*g
        w = crop_a[r0:r1, c0:c1]
        ws = (w/255).sum()
        if ws < 0.5: continue
        small[iy,ix,:3] = (crop_rgb[r0:r1, c0:c1] * (w[...,None]/255)).sum((0,1)) / max(ws, 1e-6)
        small[iy,ix,3] = w.max()
# 调色板
mask = small[...,3] > 0.5
px = small[mask][:,:3]
if len(px) > MAX_COLORS:
    rng = np.random.RandomState(20261208)
    cent = px[rng.choice(len(px), MAX_COLORS, replace=False)].copy()
    for _ in range(12):
        lab = ((px[:,None,:]-cent[None,:,:])**2).sum(-1).argmin(1)
        for c in range(MAX_COLORS):
            m = lab == c
            if m.any(): cent[c] = px[m].mean(0)
    lab = ((px[:,None,:]-cent[None,:,:])**2).sum(-1).argmin(1)
    q = small.copy()
    q[mask,:3] = cent[lab]
    small = q
small[...,3] = (small[...,3] > 128) * 255.0
ph, pw = small.shape[:2]
side = max(ph, pw)
sq = np.zeros((side, side, 4), dtype=np.float32)
sq[(side-ph)//2:(side-ph)//2+ph, (side-pw)//2:(side-pw)//2+pw] = small
img = Image.fromarray(sq.astype(np.uint8), 'RGBA')
img = img.resize((192, 192), Image.NEAREST)
img.save(dst, 'WEBP', quality=90, method=6)
print('baked grid=%d' % g)
`;

(async () => {
  const ids = process.argv[3] ? process.argv[3].split(',') : Object.keys(BOSSES);
  fs.mkdirSync(BOSS_OUT, { recursive: true });
  for (const id of ids) {
    const body = BOSSES[id];
    if (!body) { console.log('! unknown boss', id); continue; }
    const t0 = Date.now();
    try {
      const f = await run(workflow(STYLE + ', ' + body, NEG, Number(SEED), `bosspix_${id}`, 4.2), `bosspix_${id}`, SEED);
      console.log('✓ gen', id, path.basename(f), ((Date.now() - t0) / 1000).toFixed(0) + 's');
      // 直接烘焙
      const dst = path.join(BOSS_OUT, id + '.webp');
      const out = execFileSync('py', ['-c', bakePy, f, dst], { cwd: ROOT, encoding: 'utf8' }).trim();
      const kb = (fs.statSync(dst).size / 1024).toFixed(0);
      console.log('  ✓ bake', id + '.webp', kb + 'KB', out);
    } catch (e) {
      console.log('✗', id, String(e.message).slice(0, 200));
    }
  }
})();
