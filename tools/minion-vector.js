// 小怪图标 · 扁平矢量全量生成（2026-12-01 用户拍板「用扁平矢量，全部改造上线」）
// 用法：node tools/minion-cg.js vector 20261201          // 25 只全跑
//       node tools/minion-cg.js vector 20261201 C,B,F    // 只跑几只
// 产出：tools/art-test/minion_vector_<ch>_<seed>.png（品红底，供 minion-bake.js 抠图）
//
// 关键设计：
//   ① 背景写死 **纯品红 #FF00FF**（暗黑题材里不会自然出现这个色），抠图走色键 + 边缘去溢色，
//      比黑底阈值抠图稳得多 —— 黑底会把怪物自己的暗部一起抠掉。
//   ② 每只怪带自己的**族色**（兽=琥珀 / 亡=霜蓝 / 构=石灰 / 异=苔绿 / 魂=魂蓝），
//      与游戏内 MINION_KIND_COLOR 同源，不许 AI 自由发挥主色。
//   ③ 扁平矢量的语法写死：大色块 + 硬边阴影 + 粗描边 + 高对比，禁渐变/禁质感/禁噪点。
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

// ---------- 族色（与 js/render.js MINION_KIND_COLOR 同值）----------
// 五族 = 五套「暗底 + 高光」。只给一个 accent 词会让 AI 把整只压成同一种橄榄绿
// （实测 2026-12-01：亡/异/魂 三只都是橄榄绿，族色编码全丢），所以底色也要按族给。
const FAMILY = {
  '兽': { base: 'very dark warm brown', accent: 'amber orange' },
  '亡': { base: 'very dark slate blue', accent: 'frost blue' },
  '构': { base: 'very dark cool grey', accent: 'pale steel' },
  '异': { base: 'very dark moss green', accent: 'acid green' },
  '魂': { base: 'very dark deep teal', accent: 'pale spirit blue' },
  // 玩家本人：全塔唯一暖光源在他身上（烛金），底色压到炭灰让那双金瞳自己跳出来
  '勇': { base: 'very dark charcoal grey', accent: 'warm candle gold' },
  // 长公主：暖象牙主色 + 酒红第二色。她和勇者都是金发，靠「长发 + 裙 + 酒红披肩 + 长枪」分开
  '姊': { base: 'very dark muted wine red', accent: 'pale ivory' },
  // 老者（2026-12-08 换人：第 1 层道心的教学 NPC 从薇洛换成他）：
  // 魂族的深青底 + 提灯的一团暖光——他是棋盘上唯一提灯的人，轮廓三条锚：
  // ① 佝偻的兜帽长袍（与勇者的挺拔分开）；② 一盏提在手里的方灯笼（唯一的暖色块面）；
  // ③ 拄地的长杖（唯一贯穿轮廓的竖线）。
  '灯': { base: 'very dark deep teal', accent: 'warm lantern amber' },
  // 薇拉（2026-12-15 用户「公主在地图上的图标太丑陋了要更换」）：她是地图上被魔王抓走的
  // 公主（终层 `T` 格），此前一直画着 👸 emoji，是整张棋盘唯一没进小图标管线的人。
  // 与长姐薇洛（SISTER，象牙裙 + 酒红披肩 + 长枪）靠三条锚点分开：
  // ① 小王冠（全塔唯一戴冠的人）；② 玫瑰红腰带 + 象牙白长裙（没有披肩、没有长枪）；
  // ③ 双手在胸前交握（没有握任何武器）。发色同为浅麦金（姐妹同族）。
  '薇': { base: 'very dark dusty rose brown', accent: 'warm pale gold' },
};

// ---------- 25 只：字符 → [族, 主体句] ----------
const M = {
  A: ['兽', 'a cave bat with spread triangular wings, fanged mouth, pointed ears, small hooked claws'],
  B: ['异', 'a slime blob, a dome of gel with three dripping tendrils, two round eyes and a wide grin'],
  C: ['亡', 'a skeleton soldier, cracked skull, rib cage showing, notched short sword, one broken pauldron'],
  D: ['亡', 'a shambling zombie, tilted head, both arms stretched forward, one leg dragging, torn shirt'],
  E: ['构', 'a crouching gargoyle, folded angular stone wings, single horn, heavy square base'],
  W: ['亡', 'a floating wraith, hooded head, tattered robe with a wavy dissolving hem, no legs'],
  F: ['兽', 'a werewolf, hunched shoulders, long snout with bared fangs, tall pointed ears, clawed hands'],
  H: ['亡', 'a skeleton captain, skull with a three-spike crest, heavy square shoulder plates, broken blade'],
  V: ['亡', 'a vampire, an enormous bat-wing collar spreading wide behind the head, cape flaring out at the bottom, '
    + 'arms held slightly away from the body so the silhouette is wide, pale narrow face'],
  I: ['兽', 'a rust hound, low long body, head thrust forward, one tall ear, jagged iron scraps in its hide'],
  R: ['亡', 'a lantern monk, a narrow hooded robe, holding a big square iron lantern out to one side at arm length, '
    + 'the lantern is nearly as wide as the monk is tall, warm light inside it'],
  '1': ['构', 'an empty suit of armour holding a tower shield, no body inside, glowing slit in the visor'],
  '2': ['异', 'a segmented lock worm, arched body of iron rings, small pincers, one glowing tip'],
  '3': ['魂', 'a faceless veiled figure, tall narrow silhouette, hanging gauze, a single vertical seam where the face should be'],
  '4': ['亡', 'an ash priest, tall pointed hat bending to one side, wide A-shaped robe, an ember at the chest'],
  '5': ['兽', 'a rust king, squat wide body, three-spiked crown, heavy jaw, riveted iron plates'],
  '6': ['构', 'a stone warden, a massive rectangular slab body with cut corners, two wide-set glowing eyes, cracks'],
  G: ['魂', 'a candle spirit, thin candle body on a small tray, a tall flame instead of a head'],
  t: ['兽', 'a rust rat, low body, one huge round ear, long curling tail, small claws'],
  // 锈塔后段的同族强化种（2026-12-12）：和上面那两只**必须一眼分开**——玩家在棋盘上要能读出
  // 「这一层的鼠不是上一层那只」。强化种统一走「更宽 + 铁件 + 断损」三条差异，别只改尺寸。
  '0': ['兽', 'a heavy iron-fanged rat, much bulkier and wider than a normal rat, hunched shoulders, '
    + 'both ears torn and notched, a short cropped stump tail, two long iron fangs protruding past the lips, '
    + 'jagged metal plates grown into its back, four thick legs planted wide'],
  '~': ['异', 'a thick saw-worm, a heavy segmented body of stacked metal discs with serrated edges, '
    + 'blunt armoured head, two short serrated mandibles, no eyes, low to the ground, wider than it is long'],
  // 第二刀（2026-12-13）：换塔/换层时换的三只同族强化种。差异口径同第一刀——更宽、更旧、更狠，
  // 只求「一眼不是原来那只」，不做全新物种。
  ')': ['构', 'a rusted iron tick, a heavy wedge body of layered plates, two long curved mandibles '
    + 'opening wide, six short splayed legs, deep rust pitting, cracks through the shell'],
  '(': ['亡', 'a silent bell-monk, a wide heavy robe of stacked cracked bell segments, no face under the hood, '
    + 'a deep split across the chest bell, two bronze clappers hanging where hands should be'],
  '±': ['构', 'a heavy iron wheel idol, a squat blocky body with one huge cog wheel embedded in the chest, '
    + 'a second gear as one shoulder, riveted plates, no legs, cut flat at the base'],
  '§': ['构', 'a broken spring hound, lean long body, exposed coil spring instead of hind legs, '
    + 'one rusted gear socket in the shoulder, bladed tail, head low and thrust forward'],
  i: ['异', 'an iron shaving worm, four twisted metal curls in an S shape, two small pincers, three stub legs'],
  z: ['构', 'a broken gear tooth, wedge shaped, a row of biting notches along the bottom edge'],
  e: ['异', 'a grey moth, two drooping wings, thin segmented body, feathery antennae'],
  q: ['构', 'a collapsed furnace husk, box shaped shell, broken chimney on top, arched opening at the bottom'],
  w: ['构', 'a pendulum weight, chain of three links from above, a heavy teardrop shaped bob'],
  g: ['亡', 'a raven looking back over its shoulder, folded wings, tail feathers, two thin legs'],
  // ---------- 主角（玩家）：不在怪表里，走同一条管线，保证和小怪同一套画风 ----------
  // 2026-12-01 用户报障「主人公的图标是个斗篷，感觉很奇怪」——旧版是**整顶兜帽罩到底**、
  // 连脸都看不见的背影，32px 上就是一坨会走路的斗篷，和场景里的幽魂分不开。
  // 新版：**不戴兜帽**（唯一硬约束），短发露脸 + 皮甲 + 齐肩短披（挂在背后，不遮头）+ 长剑。
  // 造型锚点三条，缺一条 32px 就认不出是自己：
  //   ① 露出来的脸和额前那撮金发（全图唯一暖金块面）；
  //   ② 斜举的长剑（唯一贯穿轮廓的亮色直线）；
  //   ③ 背后短披的两片下摆（左右各一个尖角，不做整块斗篷）。
  HERO: ['勇', 'a young male knight in his early twenties, short tousled golden blond hair, '
    + 'bare head, no hood, no helmet, no cape, no cloak, clearly visible young face, sharp amber gold eyes, '
    + 'dark iron chest armour over a worn leather tunic, both arms and legs fully visible in dark trousers, '
    + 'a leather belt, one long sword held diagonally across the body with a bright steel blade, '
    + 'standing in a three-quarter action stance with one boot slightly forward, facing the viewer'],
  // 长公主（2026-12-04 用户「她的地图图标还是太丑」）：她原先只有 Canvas 手绘剪影，
  // 是棋盘上唯一没进小图标管线的人。三条锚点：① 长到腰的浅麦金长发（与勇者短发分开）；
  // ② 象牙白高领长裙 + 一条酒红披肩（唯一的暖红块面）；③ 一杆高过她头顶的长枪（唯一贯穿轮廓的竖线）。
  SISTER: ['姊', 'a noble young woman of twenty-eight, long pale wheat blonde hair falling straight over one shoulder to her waist, '
    + 'bare head, no hood, no helmet, a slim tarnished silver circlet on her brow, clearly visible calm face, grey blue eyes, '
    + 'a long pale ivory gown, the skirt a bright cream colour, high collar with old gold embroidery at the neck and cuffs, '
    + 'a deep wine red fur mantle over one shoulder, the long gown reaching the ground, both arms visible, '
    + 'one tall spear held upright beside her, the shaft a straight vertical line taller than her head, '
    + 'standing still and upright, facing the viewer'],
  // 精灵（2026-12-08 二次换人：老者 → 精灵，用户口径「老人都换成精灵」）：
  // 魂族冷光灵体——跟随玩家、给指点、没有战斗能力。轮廓三条锚：
  // ① 悬浮的水滴形光灵（无腿、不落地，与勇者实身分开）；② 亮白内核（他的「脸」就这一颗）；
  // ③ 环身冷青光晕与三粒星点（唯一的非实体角色）。文件名沿用 ELDER（换图不换名）。
  ELDER: ['魂', 'a will-o-wisp, a floating flame of pale cold blue light, the whole body IS the light itself, '
    + 'a soft rounded flame silhouette with a bright white core, semi transparent, '
    + 'thin wisps of light trailing off the bottom, three tiny light motes drifting beside it, '
    + 'hovering above the ground, not touching the ground, '
    + 'it is a ball of light, not a person, not a creature, no body, no arms, no legs, no face, no eyes, no hood'],
  // 薇拉（12-15 首版；12-19 二版 chibi；**12-21 三版：更好看 + 不能笑**——用户「被魔王抓走了」）：
  // 仍 chibi（大头约占半身高）+ 大金冠 + 深红大蝴蝶结 + 亮金长发；脸改成「漂亮但惊惶委屈」：
  // 水汪汪大眼、上扬的担忧眉、嘴角向下的小闭嘴、右眼角一颗泪光，不露牙不微笑。
  // 改用 VERA_STYLE（更饱满的童话色，不再套用暗底去饱和那套），NEG 追加 smile/happy 等。
  VERA: ['薇', 'chibi princess game icon, the prettiest princess in the tower, about two and a half heads tall with a big head and a dainty small body, '
    + 'very pretty delicate face, huge sparkling sky-blue eyes with long eyelashes and watery highlights, soft pink blush on her cheeks, tiny nose, '
    + 'sad, worried and frightened expression, worried eyebrows tilted up, small closed mouth turned down in a sad pout, NOT smiling, '
    + 'a single glistening tear at the corner of one eye, '
    + 'long thick bright golden blonde hair in two big soft waves framing her face and falling past her shoulders to her waist, warm honey highlights, '
    + 'a large ornate bright gold crown with a large ruby-red gem set on top of her head, '
    + 'a long ivory-white princess gown with a wide bell skirt, thick gold trim along the hem and neckline, a small crimson bow at the collar, '
    + 'a huge vivid crimson-red satin sash tied in a big bow at her waist, the bow and sash clearly visible, '
    + 'both hands clasped tightly together in front of her chest, shoulders slightly drawn in, looking vulnerable, '
    + 'standing upright and facing the viewer, full body with feet visible, '
    + 'big bold simple shapes, strong clean silhouette, thick dark outline, high contrast, rich jewel tones, polished flat vector illustration, '
    + 'no weapon, no spear, no shield, no armour, no hood, no cloak, no wings, no cape'],
  // 2026-12-03/04 新增的两只（加防石像 / 连击兽）：像素化那一轮才第一次有位图，
  // 2026-12-11 撤像素风时要补回非像素画法，沿用谓词最简原则——一形一母题。
  // '{' 锈壳（solid，堆防到零伤）：蹲坐的石头小像，无腿、双臂抱胸，唯一活的是两条窄眼缝。
  '{': ['构', 'a squat stone idol, a small carved boulder sitting low on the ground, wide square shoulders, '
    + 'a flat impassive carved face with two narrow glowing slits, thick blocky arms crossed over its chest, '
    + 'cracked pale grey stone with dark seams, no legs, sitting still like a shrine marker'],
  // '=' 碑犬（double 连击，deep）：铁石拼的低身猎犬，头是块碑——宽体、前爪叉开、无尾。
  '=': ['兽', 'a tomb hound, a heavy low-slung four-legged hound built from dark iron and stone, '
    + 'a long rectangular head like a gravestone, bared fangs, a wide barrel chest, an iron collar with rivets, '
    + 'standing wide and low with the front paws planted apart, no tail'],
};

// ---------- 第一轮 25 只里画偏的 8 只（2026-12-01 复盘）----------
// 病根都是「形状词被模型读成另一类生物」：gargoyle+wings → 昆虫，wraith+hem → 挂链石像，
// low body → 蛇，spirit → 鸟，gear tooth + notches → 有牙的怪物脸，moth → 蚊子，shaving → 环节虫。
// 修法不是加形容词，是把「它不是什么」写进正向句，并把母题换成不可误读的实物。
const FIX = {
  E: 'a gothic cathedral gargoyle, a crouching stone demon carved from grey granite, two folded bat wings, '
    + 'horns, clawed hands resting on its knees, a square stone plinth under it, weathered cracks in the rock',
  W: 'a classic ghost, a floating white bedsheet spirit with a hollow hood, two black eye holes, '
    + 'a ragged torn bottom edge floating above the ground, semi-transparent, no legs, no feet',
  I: 'a junkyard guard dog, a large shaggy grey mastiff standing on four legs, head lowered and growling, '
    + 'patches of rust coloured fur, one torn ear, a spiked iron collar, a short tail, hind legs and front legs visible',
  G: 'a lit candle still life, a thick white wax column standing in a shallow iron dish, '
    + 'a single large orange flame on top, melted wax running down the sides, a thin wisp of smoke, '
    + 'an inanimate object, nothing else in frame',
  i: 'a clockwork centipede built from coiled steel springs, a long segmented body with many short legs, '
    + 'two thin antennae, sharp metal burrs along its back, low to the ground',
  z: 'a single broken iron gear tooth, a thick wedge of dark metal, a row of square notches cut along its bottom edge, '
    + 'rivets on the face, no eyes, no mouth, not a creature, not an animal head',
  e: 'a grey moth with two broad flat triangular wings spread wide, a fat fuzzy segmented body, '
    + 'two feathery antennae, resting pose, not a mosquito, not a fly, no long thin body',
  w: 'a heavy iron pendulum bob, a teardrop shaped weight of dark metal hanging from three chain links, '
    + 'a small loop at the top, no face, no eyes, not a creature',
};

// ---------- 风格段 ----------
function styleFor(family, bg) {
  // 2026-12-01 第二版：第一版出成荧光青（cyan bloom），整只像霓虹贴纸，和塔里的暗石调子打架。
  // 改成「暗底 + 中调 + 一点族色高光」，族色只准出现在眼睛和小件上。
  return 'flat vector game icon, bold geometric silhouette, '
    + 'muted flat colour blocks: ' + family.base + ' as the base colour, one mid tone, one pale highlight, '
    + 'the single ' + family.accent + ' accent appears only on the eyes and a few small details, '
    + 'hard-edged shadow shapes, thick clean near-black outline, high contrast but desaturated, '
    + 'dark fantasy palette, not neon, no fluorescent glow, no cyan bloom, '
    + 'centered single creature, full body inside the frame, '
    + (bg === 'magenta'
      ? 'solid flat pure magenta background (#FF00FF), the character must not contain any magenta, '
      : 'pure black background, ')
    + 'no text, no frame, no border, no environment, no ground shadow';
}

const NEG = 'neon, fluorescent, glowing outline, cyan bloom, saturated, bright candy colours, '
  + 'gradient, texture, noise, brush strokes, painting, oil paint, 3d render, photograph, blurry, '
  + 'soft edges, anti-aliasing, excessive detail, realistic, text, letters, watermark, signature, '
  + 'frame, border, multiple creatures, background scenery, ground, cast shadow, '
  + 'magenta on the character, pink highlights, purple body';

// 薇拉三版单独一套：童话色（皇家酒红底 + 暖奶油 + 亮金），比小怪那套暗底去饱和更"漂亮"；
// 并禁止笑——被魔王抓走的人不该露出开心表情（12-21 用户点名）。
const VERA_STYLE = 'flat vector game icon, bold geometric silhouette, polished flat colour blocks: deep royal burgundy as the base colour, '
  + 'warm cream mid tone, soft pale highlight, the single warm bright gold accent on the crown, hair and dress trim, '
  + 'hard-edged cel shading shapes, thick clean dark plum outline, high contrast, rich saturated jewel tones, warm fairy-tale palette, '
  + 'not neon, no fluorescent glow, no cyan bloom, centered single character, full body inside the frame, '
  + 'solid flat pure magenta background (#FF00FF), the character must not contain any magenta, '
  + 'no text, no frame, no border, no environment, no ground shadow';
const VERA_NEG = NEG + ', smile, smiling, happy, cheerful, laughing, grin, grinning, open mouth, teeth, showing teeth';

// ---------- ComfyUI 接线 ----------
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
  const style = process.argv[2] || 'vector';
  const seed0 = Number(process.argv[3] || 20261201);
  const only = process.argv[4];
  const chars = only ? only.split(',') : Object.keys(M);
  const bg = 'magenta';
  for (const ch of chars) {
    const row = M[ch];
    if (!row) { console.log('! unknown', ch); continue; }
    const [fam, body0] = row;
    const body = (process.argv[5] === 'fix' && FIX[ch]) ? FIX[ch] : body0;
    const t0 = Date.now();
    const isVera = ch === 'VERA';
    const f = await run(
      buildWorkflow((isVera ? VERA_STYLE : styleFor(FAMILY[fam], bg)) + ', ' + body, isVera ? VERA_NEG : NEG, W, H, seed0, `mv_${ch}`, 4.5),
      `minion_vector_${ch}`, seed0,
    );
    console.log('✓', ch, fam, path.basename(f), ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
})();
