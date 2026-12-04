// 章节 Boss 的棋盘图标 · 生成器（2026-12-04）
// 用法：node tools/boss-cg.js rustfang [seed]
//       node tools/boss-cg.js all
// 产出：tools/art-test/boss_<id>_<seed>.png（896×896，纯黑底）
// 之后由 tools/boss-bake.js 缩成 assets/bosses/<id>.webp。
//
// 为什么要单独一套：小怪 2026-12-01 全量换成扁平矢量位图之后，七个 Boss 还是 canvas 手绘剪影，
// 于是棋盘上「最大的东西」反而是最不像实体的那个（用户 2026-12-04：「没有 boss 感，
// 这种黑影图标太多了」）。这一套只管「站在格子里一眼是个大家伙」，不管立绘。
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

// 通用：单只居中、整只入画、纯黑背景（棋盘是暗的，黑底不会露方牌）
const STYLE = 'dark fantasy game boss icon, hand-painted thick impasto, strong chiaroscuro, '
  + 'one hard rim light from the upper right, deep crushed shadows, weathered chipped metal, '
  + 'subtle film grain, single creature centered, full body inside the frame, '
  + 'three-quarter view facing the viewer, pure black background, no environment, '
  + 'no text, no letters, no frame, no border, no ground';
const NEG = 'cute, kawaii, chibi, cartoon, flat, simple, minimal, low detail, blurry, soft focus, '
  + 'text, letters, watermark, signature, frame, border, multiple creatures, cropped, cut off, '
  + 'bright daylight, evenly lit, colorful, saturated, background scenery, ground, floor, '
  + 'human, humanoid, person, face, wings, hands';

const BOSSES = {
  // 锈塔 · 第一枚齿：一扇会咬人的锈铁门，门缝里两点火
  rustfang: 'a colossal rusted iron gate-beast, its body a thick rectangular slab of corroded iron '
    + 'shaped like a standing door, a deep vertical seam down the middle where two halves meet, '
    + 'a row of blunt iron teeth along the bottom edge biting into the dark, '
    + 'four heavy gear teeth jutting from its shoulders and flanks, huge rivets and hammer marks, '
    + 'flaking orange-brown rust over black iron, '
    + 'two small burning amber lights deep inside the seam serving as eyes, '
    + 'dripping rust dust, faint cold rim light along the upper edges',
  // 灰塔 · 第二座：一个烧空了的炉膛，肚子里还有余火
  ashfang: 'a colossal hollow furnace-beast, its body a squat iron furnace caked in grey ash, '
    + 'a wide cracked mouth-furnace at the front with embers glowing deep inside, '
    + 'broken chimney stubs on its back venting thin smoke, '
    + 'ash-grey and charred black plating, peeling soot, heat-cracked seams, '
    + 'two dull red coals for eyes deep in the mouth, '
    + 'faint cold rim light on the upper edges',
  // 钟塔 · 第三座：一口倒挂的破钟，钟舌就是它的牙
  bellfang: 'a colossal cracked bronze bell-beast, its body a hanging bell split down one side, '
    + 'a heavy clapper hanging out of the bell mouth like a tongue between iron teeth, '
    + 'verdigris green patina over dark bronze, deep dents and a long fracture, '
    + 'two small pale gold lights in the shadow under the bell rim serving as eyes, '
    + 'faint cold rim light on the upper edges',
  // 四位锁匠：四座塔的工匠，各自守一道锁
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
    9: { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg } },
    10: { class_type: 'RandomNoise', inputs: { noise_seed: seed, control_after_generate: 'fixed' } },
    11: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['10', 0], guider: ['9', 0], sampler: ['8', 0], sigmas: ['7', 0], latent_image: ['6', 0] } },
    12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    13: { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: prefix } },
  };
}

async function run(wf, key, seed) {
  const r = await post({ prompt: wf, client_id: 'towermates-boss' });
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
      const dest = path.join(OUT, `boss_${key}_${seed}.png`);
      await download(imgs[0].filename, imgs[0].subfolder, dest);
      return dest;
    }
  }
  throw new Error('timeout ' + key);
}

(async () => {
  const arg = process.argv[2] || 'rustfang';
  const seed = Number(process.argv[3] || 20261204);
  const keys = arg === 'all' ? Object.keys(BOSSES) : arg.split(',');
  for (const k of keys) {
    const body = BOSSES[k];
    if (!body) { console.log('! unknown boss', k); continue; }
    const t0 = Date.now();
    const f = await run(workflow(STYLE + ', ' + body, NEG, seed, 'boss_' + k, 4.2), k, seed);
    console.log(`✓ ${k} ${((Date.now() - t0) / 1000).toFixed(1)}s → ${f}`);
  }
})();
