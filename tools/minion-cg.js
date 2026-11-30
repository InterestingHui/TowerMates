// 小怪图标 · 画风样图生成（2026-11-30 用户「多画几种画风我选一下」）
// 用法：node tools/minion-cg.js <style> <怪字符,逗号分隔|all> [seed]
//       node tools/minion-cg.js paint C,B,F 20261130
//       node tools/minion-cg.js all all            // 4 风格 × 3 怪 = 12 张
// 产出：tools/art-test/minion_<style>_<ch>_<seed>.png
//
// 和 cg-gen.js 的关系：只复用它的 ComfyUI 接线方式（同一个 Klein 9B / qwen3-8b / flux2-vae），
// 不 import 它（那个文件加载即执行，且正被另一路会话改动）。
// 尺寸取 1024×1024：怪物是方构图，1024 上 FLUX 的材质细节自足，缩到 48/96 仍有东西可看。
const http = require('http');
const fs = require('fs');
const path = require('path');

const HOST = '127.0.0.1';
const PORT = 8188;
const UNET = 'flux-2-klein-9b-Q4_K_M.gguf';
const TEXT_ENC = 'qwen_3_8b_fp8mixed.safetensors';
const VAE = 'flux2-vae.safetensors';
const OUT = path.join(__dirname, 'art-test');
const W = 896;
const H = 896;
const STEPS = 24;

// ---------- 画风档 ----------
// 每档只写「怎么画」，不写「画什么」；主体句在 MINION_PROMPTS 里按怪替换。
// 共同硬约束：单只居中 + 纯黑背景（棋盘是暗的，深底不会露出方牌；抠图留到选定画风之后）。
const STYLES = {
  paint: {
    label: '厚涂暗黑',
    cfg: 4.5,
    style: 'dark fantasy game monster concept art, hand-painted oil painting, thick impasto brushwork, '
      + 'strong chiaroscuro, one hard rim light from the upper right, '
      + 'deep crushed shadows with visible brush strokes, weathered chipped materials, '
      + 'subtle film grain, museum-quality creature design, single creature centered, three-quarter body from head to knee, '
      + 'entire head and torso inside the frame, nothing cropped at the edges, facing the viewer, pure black background, no environment, no text, no frame, no border',
    neg: 'cute, kawaii, chibi, cartoon, flat, simple, minimal, low detail, blurry, soft focus, '
      + 'text, letters, watermark, signature, frame, border, multiple creatures, cropped, cut off, '
      + 'bright daylight, evenly lit, colorful, saturated, background scenery, ground, floor, shadow cast on wall',
  },
  pixel: {
    label: '像素',
    cfg: 5,
    style: 'pixel art sprite of a single dark fantasy creature, 32x32 pixel grid blown up with nearest-neighbour, '
      + 'chunky visible square pixels, hard one-pixel dark outline, strictly eight colours, '
      + 'flat colour blocks, dithering only inside shadows, glowing eyes as the single accent colour, '
      + 'classic 8-bit dungeon crawler sprite, centered, pure black background, '
      + 'no anti-aliasing, no blur, no gradients, no text, no frame',
    neg: 'anti-aliasing, smooth gradient, 3d render, photograph, painting, brush strokes, blurry, soft edges, '
      + 'high resolution detail, noise, text, watermark, frame, multiple creatures, background scenery, ground',
  },
  vector: {
    label: '扁平矢量',
    cfg: 4.5,
    style: 'flat vector game icon of a single dark fantasy creature, bold geometric silhouette, '
      + 'three flat colours plus one accent colour, hard-edged shadow shapes, thick clean outline, '
      + 'high contrast against a near-black background, minimal but precisely designed, '
      + 'centered, no gradients, no texture, no noise, no text, no frame',
    neg: 'gradient, texture, noise, brush, painting, 3d render, photograph, blurry, soft edges, '
      + 'excessive detail, text, watermark, frame, multiple creatures, background scenery, ground',
  },
  toon3d: {
    label: '3D 卡通',
    cfg: 4.5,
    style: 'stylized 3D game character render of a single dark fantasy creature, chunky exaggerated proportions, '
      + 'smooth cel-shaded lighting with a soft rim light, gentle ambient bounce, sculpted surface detail, '
      + 'PBR materials, subtle subsurface glow, octane render quality, three-quarter view, '
      + 'centered, dark studio background, single cinematic key light, no text, no frame',
    neg: 'flat 2d, pixel art, painting, brush strokes, sketch, lineart, photograph, blurry, low poly, '
      + 'text, watermark, frame, multiple creatures, complex background, bright background',
  },
  // 第五档：版画 / 木刻。选它的理由很实在 —— 线条式造型在 30px 上不掉细节（缩小只是线变细），
  // 而且和塔里现有的「墨色 + 黄铜」语言同源，不像厚涂那样一缩就糊成色块。
  woodcut: {
    label: '版画木刻',
    cfg: 4.5,
    style: 'dark fantasy woodcut engraving, bold black ink linework, dense cross-hatching for shadow, '
      + 'off-white highlights on the raised surfaces, two-tone palette with a single accent colour, '
      + 'rough printmaking texture, carved into the plate, high contrast, '
      + 'single creature centered, three-quarter body, pure black background, no text, no frame',
    neg: 'smooth gradient, airbrush, 3d render, photograph, oil painting, thick brush strokes, soft edges, blurry, '
      + 'colorful, oversaturated, text, watermark, signature, frame, multiple creatures, background scenery, ground',
  },
};

// ---------- 主体句（每只怪的具体特征，不是「a monster」）----------
const MONSTERS = {
  C: 'a skeleton soldier, cracked bone-white skull, empty eye sockets burning with frost-blue light, '
    + 'cold steel-blue iron pauldrons over torn ash-grey chainmail, a notched short sword held low, '
    + 'ribs showing through the broken mail, bone dust on the shoulders, '
    + 'lit by a cold blue rim light, desaturated palette, no gold, no warm brass',
  B: 'a slime blob creature, a dome of translucent moss-green gel with trapped bubbles, '
    + 'no arms, no legs, no humanoid torso, just a dripping dome of jelly, '
    + 'two small glowing pale-green eyes and a wide grin, a half-dissolved iron coin floating inside the gel, '
    + 'wet specular highlights, pooling where it touches the ground, lit by a soft green bounce, no warm colours',
  F: 'a werewolf, hunched muscular grey-furred beast seen from the chest up, long snout with bared teeth, '
    + 'pointed ears fully in frame, burning amber eyes, torn leather straps across the shoulders, '
    + 'matted fur and old scars across the chest, '
    + 'lit by a warm amber rim light from the upper right, cold shadow, no green',
};

// ---------- ComfyUI 接线（与 cg-gen.js 同一套节点）----------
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

function buildWorkflow(prompt, neg, w, h, seed, prefix, cfg) {
  return {
    1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: UNET } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: TEXT_ENC, type: 'flux2' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: VAE } },
    4: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: prompt } },
    5: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: neg } },
    6: { class_type: 'EmptyFlux2LatentImage', inputs: { width: w, height: h, batch_size: 1 } },
    7: { class_type: 'Flux2Scheduler', inputs: { steps: STEPS, width: w, height: h } },
    8: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    9: { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg: cfg } },
    10: { class_type: 'RandomNoise', inputs: { noise_seed: seed, control_after_generate: 'fixed' } },
    11: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['10', 0], guider: ['9', 0], sampler: ['8', 0], sigmas: ['7', 0], latent_image: ['6', 0] } },
    12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    13: { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: prefix } },
  };
}

async function run(wf, key, seed) {
  const r = await post({ prompt: wf, client_id: 'towermates-minion' });
  if (!r.prompt_id) throw new Error(JSON.stringify(r).slice(0, 400));
  for (let i = 0; i < 300; i++) {
    await sleep(1000);
    const h = await getJson('/history/' + r.prompt_id);
    const item = h[r.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') throw new Error('comfy: ' + JSON.stringify(item.status).slice(0, 300));
    const imgs = (item.outputs || {})['13'] && item.outputs['13'].images;
    if (imgs && imgs.length) {
      fs.mkdirSync(OUT, { recursive: true });
      const dest = path.join(OUT, `${key}_${seed}.png`);
      await download(imgs[0].filename, imgs[0].subfolder, dest);
      return dest;
    }
  }
  throw new Error('timeout ' + key);
}

(async () => {
  const argStyle = process.argv[2] || 'paint';
  const argMon = process.argv[3] || 'C';
  const seed0 = Number(process.argv[4] || 20261130);
  const styleKeys = argStyle === 'all' ? Object.keys(STYLES) : argStyle.split(',');
  const mons = argMon === 'all' ? Object.keys(MONSTERS) : argMon.split(',');
  for (const sk of styleKeys) {
    const st = STYLES[sk];
    if (!st) { console.log('! unknown style', sk); continue; }
    for (const ch of mons) {
      const body = MONSTERS[ch];
      if (!body) { console.log('! unknown monster', ch); continue; }
      const t0 = Date.now();
      const f = await run(
        buildWorkflow(`${st.style}, ${body}`, st.neg, W, H, seed0, `mn_${sk}_${ch}`, st.cfg),
        `minion_${sk}_${ch}`, seed0,
      );
      console.log('✓', sk, ch, path.basename(f), ((Date.now() - t0) / 1000).toFixed(0) + 's');
    }
  }
})();
