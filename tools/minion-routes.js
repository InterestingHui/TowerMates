// 三路线图标样板（2026-12-08）：用户报「每个怪物图标都很丑」，按技能铁律 8
// 不在原路线加零件，先给三条**不同**路线的同一只怪对照，选型后再铺开。
// 用法：node tools/minion-routes.js            （生成三张）
//       node tools/minion-routes.js --compare  （只拼图，用已有生成图）
// 样板怪：t 锈鼠（锈塔第 1 层就能见到，用户最容易对比）。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'art-test');
const HOST = '127.0.0.1', PORT = 8188;
const UNET = 'flux-2-klein-9b-Q4_K_M.gguf';
const TEXT_ENC = 'qwen_3_8b_fp8mixed.safetensors';
const VAE = 'flux2-vae.safetensors';
const W = 896, H = 896, STEPS = 24, SEED = 20261208;
const CH = 't';   // 锈鼠：low body, one huge round ear, long curling tail

const BODY = 'a rust rat, low body, one huge round ear, long curling tail, small claws, '
  + 'centered single creature, full body inside the frame';
const BG = 'solid flat pure magenta background (#FF00FF), the character must not contain any magenta, ';
const NEG_BASE = 'neon, fluorescent, glowing outline, cyan bloom, text, letters, watermark, signature, '
  + 'frame, border, multiple creatures, background scenery, ground, cast shadow, '
  + 'magenta on the character, pink highlights, purple body, photograph, 3d render, blurry';

// 三条真正不同的路线：底色明度 / 造型语法 / 阴影层级都不一样
const ROUTES = {
  // A 现状复刻：very dark 底 + 族色只在眼睛（用来证明病根，不是候选）
  A: {
    label: 'A 现状·暗底矢量',
    style: 'flat vector game icon, bold geometric silhouette, '
      + 'muted flat colour blocks: very dark warm brown as the base colour, one mid tone, one pale highlight, '
      + 'the single amber orange accent appears only on the eyes and a few small details, '
      + 'hard-edged shadow shapes, thick clean near-black outline, high contrast but desaturated, dark fantasy palette',
    neg: NEG_BASE + ', gradient, texture, noise, brush strokes, painting, oil paint',
  },
  // B 亮造型：中调底色 + 大色块 + 粗描边，牺牲暗调换 33px 可读性
  B: {
    label: 'B 中调·大色块',
    style: 'bold flat game icon, clean geometric silhouette, '
      + 'mid-tone warm brown body as the dominant large colour block, lighter warm tan belly and muzzle, '
      + 'amber orange accents on ear and tail, thick clean near-black outline, '
      + 'two flat shadow shapes only, high contrast, readable at 32 pixels, clear big shapes, '
      + 'dark fantasy palette but not nearly black',
    neg: NEG_BASE + ', gradient, texture, noise, brush strokes, painting, oil paint, very dark body',
  },
  // C 赛璐璐（风格圣经 v2.4）：线稿 + 两级赛璐璐阴影 + 明亮边缘光
  C: {
    label: 'C 赛璐璐·线稿阴影',
    style: 'clean crisp lineart anime cel-shaded game icon, '
      + 'a warm brown rat with two-tone cel shadow shapes, crisp ink outlines, '
      + 'bright cel highlight along the upper edge, amber orange rim light on the ear and curling tail, '
      + 'luminous but flat shading, no brush texture, simple sharp shadow edges, '
      + 'high contrast, readable silhouette at 32 pixels',
    neg: NEG_BASE + ', oil paint, impasto, thick brush strokes, painterly texture, photorealistic',
  },
};

function post(body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({ host: HOST, port: PORT, path: '/prompt', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
      let b = ''; res.on('data', (c) => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error(b.slice(0, 300))); } });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}
function getJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: HOST, port: PORT, path: p }, (res) => {
      let b = ''; res.on('data', (c) => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error(b.slice(0, 300))); } });
    }).on('error', reject);
  });
}
function download(filename, subfolder, dest) {
  return new Promise((resolve, reject) => {
    http.get({ host: HOST, port: PORT,
      path: `/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder || '')}&type=output` }, (res) => {
      const f = fs.createWriteStream(dest); res.pipe(f);
      f.on('finish', () => f.close(() => resolve(dest))); f.on('error', reject);
    }).on('error', reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function wf(prompt, neg, seed, prefix, cfg) {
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

async function gen(key, route) {
  const dest = path.join(OUT, `route_${key}_${SEED}.png`);
  if (fs.existsSync(dest)) { console.log('  复用', path.basename(dest)); return dest; }
  const prompt = route.style + ', ' + BODY + ', ' + BG;
  const r = await post({ prompt: wf(prompt, route.neg, SEED, `route_${key}`, 4.5), client_id: 'tm-minion-routes' });
  if (!r.prompt_id) throw new Error(JSON.stringify(r).slice(0, 400));
  for (let i = 0; i < 400; i++) {
    await sleep(1000);
    const h = await getJson('/history/' + r.prompt_id);
    const item = h[r.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') throw new Error('comfy: ' + JSON.stringify(item.status).slice(0, 300));
    const imgs = (item.outputs || {})['13'] && item.outputs['13'].images;
    if (imgs && imgs.length) {
      fs.mkdirSync(OUT, { recursive: true });
      await download(imgs[0].filename, imgs[0].subfolder, dest);
      return dest;
    }
  }
  throw new Error('timeout ' + key);
}

(async () => {
  const onlyCompare = process.argv.includes('--compare');
  if (!onlyCompare) {
    for (const [key, route] of Object.entries(ROUTES)) {
      const t0 = Date.now();
      const f = await gen(key, route);
      console.log('✓', key, route.label, path.basename(f), ((Date.now() - t0) / 1000).toFixed(0) + 's');
    }
  }
  // 拼对照图：三张原图各出 96px 与 33px（棋盘实景尺寸），加标签
  const py = String.raw`
import sys
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]
seed = '20261208'
keys = [('A','A 现状·暗底矢量'),('B','B 中调·大色块'),('C','C 赛璐璐·线稿阴影')]
BG = (10, 13, 21)   # 棋盘暗底 #0a0d15
W, H = 240, 330
canvas = Image.new('RGB', (W*3, H), BG)
d = ImageDraw.Draw(canvas)
try:
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 15)
    small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 11)
except Exception:
    font = small = ImageFont.load_default()
for i,(k,label) in enumerate(keys):
    im = Image.open('%s/route_%s_%s.png' % (src,k,seed)).convert('RGBA')
    # 品红键抠背景（与原管线同源）
    import numpy as np
    a = np.asarray(im).astype(float)
    bgc = np.median(np.concatenate([a[:36,:36].reshape(-1,3), a[:36,-36:].reshape(-1,3),
                                    a[-36:,:36].reshape(-1,3), a[-36:,-36:].reshape(-1,3)]), axis=0)
    dist = np.sqrt(((a[:,:,:3]-bgc)**2).sum(axis=2))
    alpha = np.clip((dist-55)/55, 0, 1)
    fg = np.clip((a[:,:,:3]-(1-alpha[...,None])*bgc)/np.maximum(alpha[...,None],.10), 0, 255)
    rgba = Image.fromarray(np.dstack([fg, alpha*255]).astype('uint8'),'RGBA')
    al = alpha>.35
    ys,xs = np.where(al)
    if len(xs):
        side=max(xs.max()-xs.min(),ys.max()-ys.min()); pad=int(side*.07)
        cx,cy=(xs.min()+xs.max())//2,(ys.min()+ys.max())//2; half=side//2+pad
        rgba=rgba.crop((max(0,cx-half),max(0,cy-half),min(rgba.width,cx+half),min(rgba.height,cy+half)))
    # 96px 放大档
    big = rgba.resize((150,150), Image.LANCZOS)
    canvas.paste(big, (i*W+(W-150)//2, 18), big)
    # 33px 棋盘实景档（旁边放同尺寸地面参照）
    sm = rgba.resize((33,33), Image.LANCZOS)
    cell = Image.new('RGB',(33,33),(28,36,50))
    cell.paste(sm,(0,0),sm)
    canvas.paste(cell,(i*W+(W-33)//2, 190))
    d.text((i*W+(W-150)//2, 4), label, font=font, fill=(232,196,106))
    d.text((i*W+(W-33)//2-18, 176), '33px 棋盘实景', font=small, fill=(154,165,184))
    d.text((i*W+(W-150)//2, 230), '96px 放大', font=small, fill=(154,165,184))
canvas.save(out)
print('对照图:', out)
`;
  const outPng = path.join(ROOT, '.workbuddy', 'minion-routes-compare.png');
  try {
    execFileSync('py', ['-c', py, OUT, outPng], { cwd: ROOT, stdio: 'inherit' });
  } catch (e) {
    console.log('拼图失败，python/numpy/Pillow 是否可用？', e.message);
  }
})();
