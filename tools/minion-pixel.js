// 小怪图标 · 像素风全量生成（2026-12-08 用户拍板「把地图改成像素版」）
// 用法：node tools/minion-pixel.js [seed] [onlyChars]
//       node tools/minion-pixel.js 20261251          // 全部 42 只
//       node tools/minion-pixel.js 20261251 C,B,F    // 只跑几只
// 产出：tools/art-test/minion_pixel_<ch>_<seed>.png（品红底，供 minion-bake-pixel.js 真像素化）
//
// 关键设计（承接 minion-vector.js 的骨架，只换风格段）：
//   ① 品红底 #FF00FF 写死——色键抠图稳，像素调色板收敛前先把底洗掉。
//   ② 每只怪带族色（兽=琥珀/亡=霜蓝/构=石灰/异=苔绿/魂=魂蓝），与游戏内 MINION_KIND_COLOR 同源。
//   ③ 像素语法写死：粗像素格 + 硬 1px 描边 + 平涂色块 + 有限色数 + 眼睛单点高亮，
//      禁抗锯齿/禁渐变/禁光晕 —— 出来的是「假像素」，真像素化在烘焙段（网格吸附+调色板收敛）。
//   ④ 896×896 出图再降采样（踩坑清单第 1 条：直接低分辨率生成必糊）。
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

// ---------- 族色（与 js/render.js MINION_KIND_COLOR / minion-vector.js FAMILY 同值）----------
const FAMILY = {
  '兽': { base: 'very dark warm brown', accent: 'amber orange' },
  '亡': { base: 'very dark slate blue', accent: 'frost blue' },
  '构': { base: 'very dark cool grey', accent: 'pale steel' },
  '异': { base: 'very dark moss green', accent: 'acid green' },
  '魂': { base: 'very dark deep teal', accent: 'pale spirit blue' },
  '勇': { base: 'very dark charcoal grey', accent: 'warm candle gold' },
  '姊': { base: 'very dark muted wine red', accent: 'pale ivory' },
  '灯': { base: 'very dark deep teal', accent: 'warm lantern amber' },
};

// ---------- 42 只：字符 → [族, 主体句]（与 minion-vector.js M + FIX 定稿版一致）----------
const M = {
  A: ['兽', 'a cave bat with spread triangular wings, fanged mouth, pointed ears, small hooked claws'],
  B: ['异', 'a slime blob, a dome of gel with three dripping tendrils, two round eyes and a wide grin'],
  C: ['亡', 'a skeleton soldier, cracked skull, rib cage showing, notched short sword, one broken pauldron'],
  D: ['亡', 'a shambling zombie, tilted head, both arms stretched forward, one leg dragging, torn shirt'],
  E: ['构', 'a gothic cathedral gargoyle, a crouching stone demon carved from grey granite, two folded bat wings, '
    + 'horns, clawed hands resting on its knees, a square stone plinth under it, weathered cracks in the rock'],
  W: ['亡', 'a classic ghost, a floating white bedsheet spirit with a hollow hood, two black eye holes, '
    + 'a ragged torn bottom edge floating above the ground, semi-transparent, no legs, no feet'],
  F: ['兽', 'a werewolf, hunched shoulders, long snout with bared fangs, tall pointed ears, clawed hands'],
  H: ['亡', 'a skeleton captain, skull with a three-spike crest, heavy square shoulder plates, broken blade'],
  V: ['亡', 'a vampire, an enormous bat-wing collar spreading wide behind the head, cape flaring out at the bottom, '
    + 'arms held slightly away from the body so the silhouette is wide, pale narrow face'],
  I: ['兽', 'a junkyard guard dog, a large shaggy grey mastiff standing on four legs, head lowered and growling, '
    + 'patches of rust coloured fur, one torn ear, a spiked iron collar, a short tail, hind legs and front legs visible'],
  R: ['亡', 'a lantern monk, a narrow hooded robe, holding a big square iron lantern out to one side at arm length, '
    + 'the lantern is nearly as wide as the monk is tall, warm light inside it'],
  '1': ['构', 'an empty suit of armour holding a tower shield, no body inside, glowing slit in the visor'],
  '2': ['异', 'a segmented lock worm, arched body of iron rings, small pincers, one glowing tip'],
  '3': ['魂', 'a faceless veiled figure, tall narrow silhouette, hanging gauze, a single vertical seam where the face should be'],
  '4': ['亡', 'an ash priest, tall pointed hat bending to one side, wide A-shaped robe, an ember at the chest'],
  '5': ['兽', 'a rust king, squat wide body, three-spiked crown, heavy jaw, riveted iron plates'],
  '6': ['构', 'a stone warden, a massive rectangular slab body with cut corners, two wide-set glowing eyes, cracks'],
  G: ['魂', 'a lit candle still life, a thick white wax column standing in a shallow iron dish, '
    + 'a single large orange flame on top, melted wax running down the sides, a thin wisp of smoke, '
    + 'an inanimate object, nothing else in frame'],
  t: ['兽', 'a rust rat, low body, one huge round ear, long curling tail, small claws'],
  i: ['异', 'a clockwork centipede built from coiled steel springs, a long segmented body with many short legs, '
    + 'two thin antennae, sharp metal burrs along its back, low to the ground'],
  z: ['构', 'a single broken iron gear tooth, a thick wedge of dark metal, a row of square notches cut along its bottom edge, '
    + 'rivets on the face, no eyes, no mouth, not a creature, not an animal head'],
  e: ['异', 'a grey moth with two broad flat triangular wings spread wide, a fat fuzzy segmented body, '
    + 'two feathery antennae, resting pose, not a mosquito, not a fly, no long thin body'],
  q: ['构', 'a collapsed furnace husk, box shaped shell, broken chimney on top, arched opening at the bottom'],
  w: ['构', 'a heavy iron pendulum bob, a teardrop shaped weight of dark metal hanging from three chain links, '
    + 'a small loop at the top, no face, no eyes, not a creature'],
  g: ['亡', 'a raven looking back over its shoulder, folded wings, tail feathers, two thin legs'],
  // 2026-12-03 五种角色的新怪（轮廓锚：甲虫拱背壳 / 石像方碑 / 僧袍 / 兽 / 蜂）
  '[': ['构', 'a giant armoured beetle, a domed shell arched over its back, a seam line down the shell, '
    + 'six short stub legs, low to the ground'],
  '+': ['兽', 'a giant armoured beetle with scratched notches carved into its domed shell, '
    + 'a seam line down the shell, six short stub legs, low to the ground'],
  '{': ['构', 'a sitting stone idol, a square head on square shoulders, a narrow waist, a wide stone base, '
    + 'two glowing eyes in the stone face, cracks, not alive'],
  ':': ['构', 'a sitting stone idol, a square head on square shoulders, a narrow waist, a wide stone base, '
    + 'two glowing eyes in the stone face, cracks, not alive'],
  '^': ['构', 'a clockwork robot built from one large exposed gear wheel as its whole torso, square head sitting directly on the gear, four stubby metal legs, a winding key on its back, glowing slit eyes, no cloak no robe no cloth'],
  '%': ['构', 'a sitting stone idol, a square head on square shoulders, a narrow waist, a wide stone base, '
    + 'two glowing eyes in the stone face, cracks, not alive'],
  ',': ['亡', 'a thin monk figure in a floor-length hooded robe, wide sleeves joined at the front, '
    + 'a ragged hem, standing still, face hidden in the hood'],
  ']': ['亡', 'a hooded monk carrying a huge bronze temple bell on its back, bent forward under the weight, '
    + 'the bell twice as wide as the body, one hand holding the bell rope, tattered robe hem, face hidden'],
  '-': ['亡', 'a thin monk figure in a floor-length hooded robe, wide sleeves joined at the front, '
    + 'a ragged hem, standing still, face hidden in the hood'],
  '}': ['兽', 'a hulking four-legged beast, massive front shoulders, low head, thick claws, short bristled tail'],
  ';': ['异', 'a hulking four-legged beast, massive front shoulders, low head, thick claws, short bristled tail, '
    + 'moss growing on its back'],
  '_': ['构', 'a hulking four-legged beast built of riveted iron plates, massive front shoulders, low head, '
    + 'glowing slit eyes in the metal face'],
  '=': ['兽', 'a hulking four-legged beast, massive front shoulders, low head, thick claws, short bristled tail'],
  '`': ['异', 'a giant iron wasp, a narrow waist, two slanted glass wings, a single stinger at the tail tip'],
  '*': ['兽', 'a rust rat, low body, one huge round ear, long curling tail, small claws'],
  // 主角 / 长公主 / 老者 —— 与小怪同一套像素画风，保证棋盘上是一套语言
  HERO: ['勇', 'a young male knight in his early twenties, short tousled golden blond hair, '
    + 'bare head, no hood, no helmet, no cape, no cloak, clearly visible young face, sharp amber gold eyes, '
    + 'dark iron chest armour over a worn leather tunic, both arms and legs fully visible in dark trousers, '
    + 'a leather belt, one long sword held diagonally across the body with a bright steel blade, '
    + 'standing in a three-quarter action stance with one boot slightly forward, facing the viewer'],
  SISTER: ['姊', 'a noble young woman of twenty-eight, long pale wheat blonde hair falling straight over one shoulder to her waist, '
    + 'bare head, no hood, no helmet, a slim tarnished silver circlet on her brow, clearly visible calm face, grey blue eyes, '
    + 'a long pale ivory gown, the skirt a bright cream colour, high collar with old gold embroidery at the neck and cuffs, '
    + 'a deep wine red fur mantle over one shoulder, the long gown reaching the ground, both arms visible, '
    + 'one tall spear held upright beside her, the shaft a straight vertical line taller than her head, '
    + 'standing still and upright, facing the viewer'],
  ELDER: ['灯', 'a hunched old man in a long hooded robe, the hood drooping forward hiding the face except two faint pale glimmers, '
    + 'a straight wooden staff held upright beside him, the shaft a vertical line taller than his hunched back, '
    + 'a square iron lantern held out in the other hand at knee height, a warm amber glow inside the lantern, '
    + 'the robe reaching the ground with a ragged hem, no visible feet, a slight forward stoop, '
    + 'standing still, facing the viewer'],
};

// ---------- 像素风格段 ----------
function styleFor(family, bg) {
  return 'pixel art game sprite, chunky visible square pixels arranged on a regular 32x32 grid blown up with nearest-neighbour, '
    + 'strictly limited palette of about sixteen colours: ' + family.base + ' as the dark base, one mid tone, one pale highlight, '
    + 'the single ' + family.accent + ' accent reserved for the eyes and one or two small details, '
    + 'hard one-pixel near-black outline around the whole silhouette, flat colour blocks with hard-edged shading, '
    + 'dithering only inside large shadow areas, dark fantasy dungeon crawler palette, muted and desaturated, '
    + 'single creature centered, full body inside the frame, '
    + (bg === 'magenta'
      ? 'solid flat pure magenta background (#FF00FF), the character must not contain any magenta, '
      : 'pure black background, ')
    + 'no text, no frame, no border, no environment, no ground shadow';
}

const NEG = 'anti-aliasing, smooth gradients, soft edges, blurry, brush strokes, painting, oil paint, '
  + '3d render, photograph, realistic, high resolution fine detail, noise, film grain, neon, fluorescent, '
  + 'cyan bloom, saturated candy colours, glow bloom, text, letters, watermark, signature, '
  + 'frame, border, multiple creatures, background scenery, ground, cast shadow, '
  + 'magenta on the character, pink highlights, purple body';

// ---------- ComfyUI 接线（与 minion-vector.js 同一套节点）----------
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
  const r = await post({ prompt: wf, client_id: 'towermates-pixel' });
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
      const dest = path.join(OUT, `${key}_${seed}.png`);
      await download(imgs[0].filename, imgs[0].subfolder, dest);
      return dest;
    }
  }
  throw new Error('timeout ' + key);
}

(async () => {
  const seed0 = Number(process.argv[2] || 20261251);
  const MINION_KEY = (c) => c.length === 1 ? String(c.charCodeAt(0)) : c;
  const only = process.argv[3];
  const chars = only ? only.split(',') : Object.keys(M);
  for (const ch of chars) {
    const row = M[ch];
    if (!row) { console.log('! unknown', ch); continue; }
    const [fam, body] = row;
    const t0 = Date.now();
    try {
      const f = await run(
        buildWorkflow(styleFor(FAMILY[fam], 'magenta') + ', ' + body, NEG, W, H, seed0, `mp_${MINION_KEY(ch)}`, 5),
        `minion_pixel_${MINION_KEY(ch)}`, seed0,
      );
      console.log('✓', ch, ch.charCodeAt(0), fam, path.basename(f), ((Date.now() - t0) / 1000).toFixed(0) + 's');
    } catch (e) {
      console.log('✗', ch, String(e.message).slice(0, 200));
    }
  }
})();
