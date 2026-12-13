// 局部重绘（Qwen-Image-Edit 2.1 Turbo + SetLatentNoiseMask）：**只重画 mask 框里的那一块**，
// 框外像素逐位不变。用来修「构图/塔/光都对，只有人物本身不对」这一类——
// 全图重抽会把已经验收过的构图一起换掉（12-13 第四幕就卡在这里：抽了 13 张，
// 比例对的都把人放低了、人放高了的身形又怪）。
//
// 用法：node tools/cg-inpaint.js <src.png> <x1,y1,x2,y2> "<指令>" [seed] [denoise] [out 名]
//   例：node tools/cg-inpaint.js tools/art-test/intro4_20261222.png 320,1060,580,1600 \
//         "same pose, fix proportions only ..." 20261230 0.6 intro4_body
//
// 产物：tools/art-test/<out>_<seed>.png（已把 mask 区域贴回原图，其余像素与原图逐位一致）
//
// 与 cg-inpaint-once.js 的关系：那个是一次性脚本（intro1 的手，框和指令都写死）。
// 这里是同一套工作流的参数化版本，以后修局部走这个，别再复制一份。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HOST = '127.0.0.1';
const PORT = 8188;
const INPUT_DIR = 'D:/personal-video-pipline/pipeline/ComfyUI/input';
const OUT = path.join(__dirname, 'art-test');
const PY = 'D:/personal-video-pipline/pipeline/venv-comfy/Scripts/python.exe';

const UNET = 'qwen_image_2.1_turbo_int8_convrot.safetensors';
const CLIP = 'qwen3vl_8b_int8_convrot.safetensors';
const VAE = 'qwen_image_2.1_vae_bf16.safetensors';

const SRC = path.resolve(process.argv[2] || '');
const BOX = (process.argv[3] || '').split(',').map((n) => parseInt(n, 10));
const INSTR = process.argv[4] || '';
const SEED = parseInt(process.argv[5] || '20261213', 10);
const DENOISE = parseFloat(process.argv[6] || '0.6');
const TAG = process.argv[7] || 'fix';

if (!SRC || !fs.existsSync(SRC) || BOX.length !== 4 || BOX.some((n) => !Number.isFinite(n)) || !INSTR) {
  console.error('用法: node tools/cg-inpaint.js <src.png> <x1,y1,x2,y2> "<指令>" [seed] [denoise] [out 名]');
  process.exit(2);
}

const NEG = 'changed composition, changed camera, changed framing, zoomed out, zoomed in, '
  + 'extra limbs, deformed hands, distorted face, face visible, front view, text, watermark, '
  + 'huge shoulders, bulky armor, spiked pauldrons, thin legs, thick arms, chibi, big head, '
  + 'multiple people, second person, blurry, low contrast';

function post(body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: HOST, port: PORT, path: '/prompt', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => { let out = ''; res.on('data', (c) => { out += c; });
      res.on('end', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(new Error(out.slice(0, 400))); } }); });
    req.on('error', reject); req.write(data); req.end();
  });
}
function getJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: HOST, port: PORT, path: p }, (res) => { let out = '';
      res.on('data', (c) => { out += c; });
      res.on('end', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(new Error(out.slice(0, 200))); } }); })
      .on('error', reject);
  });
}
function download(filename, subfolder, dest) {
  return new Promise((resolve, reject) => {
    const q = `/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder || '')}&type=output`;
    http.get({ host: HOST, port: PORT, path: q }, (res) => {
      if (res.statusCode !== 200) { reject(new Error('view ' + res.statusCode)); return; }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { fs.writeFileSync(dest, Buffer.concat(chunks)); resolve(dest); });
    }).on('error', reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BASE = 'tm_inp_' + TAG + '_' + SEED;
const imgName = BASE + '_src.png';
const maskName = BASE + '_mask.png';

function makeMask() {
  const script = `
from PIL import Image, ImageDraw, ImageFilter
src = Image.open(r'${SRC}')
im = Image.new('L', src.size, 0)
d = ImageDraw.Draw(im)
d.rectangle([${BOX.join(',')}], fill=255)
# 羽化边：硬边会在贴回时留下一条矩形缝
im = im.filter(ImageFilter.GaussianBlur(12))
im.save(r'${path.join(INPUT_DIR, maskName)}')
print('mask ok', src.size)
`;
  execFileSync(PY, ['-c', script], { stdio: 'inherit' });
}

// 指令里说的「只改比例」靠 denoise 与 mask 双重约束；提示词只管「画成什么」。
function buildWorkflow() {
  return {
    1: { class_type: 'UNETLoader', inputs: { unet_name: UNET, weight_dtype: 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: CLIP, type: 'qwen_image' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: VAE } },
    4: { class_type: 'LoadImage', inputs: { image: imgName } },
    5: { class_type: 'LoadImageMask', inputs: { image: maskName, channel: 'red' } },
    6: { class_type: 'TextEncodeQwenImageEdit', inputs: { clip: ['2', 0], prompt: INSTR, vae: ['3', 0], image: ['4', 0] } },
    7: { class_type: 'TextEncodeQwenImageEdit', inputs: { clip: ['2', 0], prompt: NEG, vae: ['3', 0], image: ['4', 0] } },
    8: { class_type: 'VAEEncode', inputs: { pixels: ['4', 0], vae: ['3', 0] } },
    9: { class_type: 'SetLatentNoiseMask', inputs: { samples: ['8', 0], mask: ['5', 0] } },
    10: { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['9', 0],
      seed: SEED, steps: 8, cfg: 1.0, sampler_name: 'euler', scheduler: 'simple', denoise: DENOISE } },
    11: { class_type: 'VAEDecode', inputs: { samples: ['10', 0], vae: ['3', 0] } },
    12: { class_type: 'SaveImage', inputs: { images: ['11', 0], filename_prefix: BASE } },
  };
}

function composite(genFile) {
  const dest = path.join(OUT, `${TAG}_${SEED}.png`);
  const script = `
from PIL import Image, ImageDraw, ImageFilter
src = Image.open(r'${SRC}').convert('RGB')
gen = Image.open(r'${genFile}').convert('RGB')
if gen.size != src.size:
    gen = gen.resize(src.size, Image.LANCZOS)
m = Image.new('L', src.size, 0)
ImageDraw.Draw(m).rectangle([${BOX.join(',')}], fill=255)
m = m.filter(ImageFilter.GaussianBlur(12))
out = src.copy()
out.paste(gen, (0, 0), m)
out.save(r'${dest}')
print('composite ->', r'${dest}')
`;
  execFileSync(PY, ['-c', script], { stdio: 'inherit' });
  return dest;
}

(async () => {
  fs.copyFileSync(SRC, path.join(INPUT_DIR, imgName));
  makeMask();
  const t = Date.now();
  const r = await post({ prompt: buildWorkflow(), client_id: 'towermates-inpaint' });
  if (!r.prompt_id) throw new Error(JSON.stringify(r).slice(0, 500));
  for (let i = 0; i < 300; i++) {
    await sleep(1000);
    const h = await getJson('/history/' + r.prompt_id);
    const item = h[r.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') throw new Error('comfy error: ' + JSON.stringify(item.status).slice(0, 500));
    const imgs = item.outputs && item.outputs['12'] && item.outputs['12'].images;
    if (imgs && imgs.length) {
      const raw = path.join(OUT, `${TAG}_${SEED}_raw.png`);
      await download(imgs[0].filename, imgs[0].subfolder, raw);
      const dest = composite(raw);
      console.log(`✓ ${((Date.now() - t) / 1000).toFixed(1)}s → ${dest}`);
      return;
    }
  }
  throw new Error('timeout');
})().catch((e) => { console.error('[cg-inpaint] FAIL', e && e.message); process.exit(1); });
