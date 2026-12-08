// 一次性：intro1 手部局部 inpaint（2026-12-08 用户报公主被攥的手扭曲）
// 与 cg-edit.js 的区别：SetLatentNoiseMask 只在 mask 内去噪，出图后把 mask 区域
// paste 回原图 ⇒ mask 外像素与原图逐位一致，真正「只改这一块」。
// 用法：node tools/cg-inpaint-once.js
const http = require('http');
const fs = require('fs');
const path = require('path');

const HOST = '127.0.0.1';
const PORT = 8188;
const INPUT_DIR = 'D:/personal-video-pipline/pipeline/ComfyUI/input';
const OUT = path.join(__dirname, 'art-test');
const PY = 'D:/personal-video-pipline/pipeline/venv-comfy/Scripts/python.exe';

const UNET = 'qwen_image_2.1_turbo_int8_convrot.safetensors';
const CLIP = 'qwen3vl_8b_int8_convrot.safetensors';
const VAE = 'qwen_image_2.1_vae_bf16.safetensors';

const SRC = path.join(OUT, 'intro1_20261712.png');          // 红裙攥手腕原图（盘上 intro1.webp 的源）
const MASK_BOX = [225, 530, 475, 940];                       // 手部区域 (x1,y1,x2,y2)，留呼吸边
const SEED = 20261212;
const DENOISE = 0.65;

function post(body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({ host: HOST, port: PORT, path: '/prompt', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } },
      (res) => { let out = ''; res.on('data', (c) => { out += c; });
        res.on('end', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(new Error(out.slice(0, 400))); } }); });
    req.on('error', reject); req.write(data); req.end();
  });
}
function getJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: HOST, port: PORT, path: p }, (res) => { let out = '';
      res.on('data', (c) => { out += c; });
      res.on('end', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(new Error(out.slice(0, 200))); } });
    }).on('error', reject);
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

// ① 用管线 venv 的 PIL 生成羽化 mask（白=重绘区）
function makeMask() {
  const { execFileSync } = require('child_process');
  const script = `
from PIL import Image, ImageDraw, ImageFilter
im = Image.new('L', (896, 1792), 0)
d = ImageDraw.Draw(im)
d.rectangle([${MASK_BOX.join(',')}], fill=255)
im = im.filter(ImageFilter.GaussianBlur(10))
im.save(r'${path.join(INPUT_DIR, 'tm_mask_intro1_hand.png')}')
print('mask ok')
`;
  execFileSync(PY, ['-c', script], { stdio: 'inherit' });
}

function buildWorkflow() {
  const prompt = ("the black iron gauntlet of a demon occupies the upper part, its fist clenched around "
    + "the princess's raised wrist, her pale arm extends downward-outward through the region, "
    + "her captured hand at the lower end with a visible thumb and four relaxed fingers slightly curled, "
    + "clearly separated, natural proportions, correct anatomy; "
    + "behind her arm a gothic palace window with night-blue glass and a stone pillar, dark ambience, "
    + "moonlight rim light, anime style, clean sharp linework, unchanged composition, unchanged camera");
  const neg = 'deformed hand, extra fingers, missing fingers, fused fingers, twisted wrist, elongated claws, twig-like fingers, glowing edges, extra limb, changed composition, close-up, blurry';
  const imgName = 'tm_src_intro1_hand.png';
  const maskName = 'tm_mask_intro1_hand.png';
  return {
    1: { class_type: 'UNETLoader', inputs: { unet_name: UNET, weight_dtype: 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: CLIP, type: 'qwen_image' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: VAE } },
    4: { class_type: 'LoadImage', inputs: { image: imgName } },
    5: { class_type: 'LoadImageMask', inputs: { image: maskName, channel: 'red' } },
    6: { class_type: 'TextEncodeQwenImageEdit', inputs: { clip: ['2', 0], prompt, vae: ['3', 0], image: ['4', 0] } },
    7: { class_type: 'TextEncodeQwenImageEdit', inputs: { clip: ['2', 0], prompt: neg, vae: ['3', 0], image: ['4', 0] } },
    8: { class_type: 'VAEEncode', inputs: { pixels: ['4', 0], vae: ['3', 0] } },
    9: { class_type: 'SetLatentNoiseMask', inputs: { samples: ['8', 0], mask: ['5', 0] } },
    10: { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['9', 0],
      seed: SEED, steps: 8, cfg: 1.0, sampler_name: 'euler', scheduler: 'simple', denoise: DENOISE } },
    11: { class_type: 'VAEDecode', inputs: { samples: ['10', 0], vae: ['3', 0] } },
    12: { class_type: 'SaveImage', inputs: { images: ['11', 0], filename_prefix: 'tm_inpaint' } },
  };
}

// ③ 只把 mask 区域（羽化边做 alpha）paste 回原图 ⇒ 区域外逐位不变
function composite(genFile) {
  const { execFileSync } = require('child_process');
  const script = `
from PIL import Image, ImageDraw, ImageFilter
src = Image.open(r'${SRC}').convert('RGB')
gen = Image.open(r'${genFile}').convert('RGB')
if gen.size != src.size:
    gen = gen.resize(src.size, Image.LANCZOS)
m = Image.new('L', src.size, 0)
d = ImageDraw.Draw(m)
d.rectangle([${MASK_BOX.join(',')}], fill=255)
m = m.filter(ImageFilter.GaussianBlur(10))
out = src.copy()
out.paste(gen, (0, 0), m)
dest = r'${path.join(OUT, 'intro1_hand_final_20261211.png')}'
out.save(dest)
print('composite ->', dest)
`;
  execFileSync(PY, ['-c', script], { stdio: 'inherit' });
}

(async () => {
  fs.copyFileSync(SRC, path.join(INPUT_DIR, 'tm_src_intro1_hand.png'));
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
      const genFile = path.join(OUT, 'intro1_inpaint_raw.png');
      await download(imgs[0].filename, imgs[0].subfolder, genFile);
      composite(genFile);
      console.log(`✓ done ${((Date.now() - t) / 1000).toFixed(1)}s`);
      return;
    }
  }
  throw new Error('timeout');
})().catch((e) => { console.log('✗ ' + e.message); process.exit(1); });
