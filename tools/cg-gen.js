// 本地 ComfyUI 出图（TowerMates 对话 CG / 角色立绘）
// 用法：node tools/cg-gen.js <场景键|all> [seed]
//       node tools/cg-gen.js portrait:勇者,portrait:烛 [seed]
// 依赖：本机 ComfyUI 已在 8188 监听（D:\personal-video-pipline\pipeline，venv-comfy，RTX 5090 D），
//       C:\pvp-models\checkpoints 里有 moodyProMix_zitV12DPO.safetensors（写实电影感 SDXL 微调）
//       + sd_xl_base_1.0.safetensors（兜底）
// 产出：tools/art-test/<场景键>_<seed>.png
//
// 2026-11-26 提升（用户反馈「不高清」「没用上 5090 管线」）：
//   ① 底模 sd_xl_base_1.0 → **FLUX.2 Klein 9B**（本机视频管线在用的主力图像模型，GGUF Q4 + qwen3-8b 文本编码器）；
//   ② 单阶段原生 896×1792（FLUX 在这个尺度上细节自足，不需要 SDXL 那种 latent 放大补救）；
//   ③ 最终资产 860×1800（原 430×900）——DPR=2 的手机上不再糊。
//   注：moodyProMix 是 Z-Image 架构（cap_embedder/context_refiner），CheckpointLoaderSimple 取不到 CLIP，
//   要单独配 text encoder + 别的采样链；本机现成的 Klein 工作流已验证可用，先用它。
const http = require('http');
const fs = require('fs');
const path = require('path');

const HOST = '127.0.0.1';
const PORT = 8188;
const UNET = 'flux-2-klein-9b-Q4_K_M.gguf';
const TEXT_ENC = 'qwen_3_8b_fp8mixed.safetensors';
const VAE = 'flux2-vae.safetensors';
const OUT = path.join(__dirname, 'art-test');

// 场景：896×1792（≈0.5，裁到 430×900 的 0.478 只切掉两侧 18px）
const SCENE_W = 896;
const SCENE_H = 1792;
// 立绘：竖幅半身 768×960（4:5），点击放大时够看
const PORTRAIT_W = 768;
const PORTRAIT_H = 960;
const STEPS = 28;
const CFG = 5.0;

// 统一风格段。写作要点：先定「谁在看/在哪」，再定「光从哪来」，最后压暗部——
// SDXL 对「one light source + 具体材质」最敏感，对「cinematic」这类空词几乎不响应。
const STYLE = 'dark fantasy game background, painterly matte painting, hand-painted oil texture, '
  + 'extreme low key lighting, single warm light source, cold blue ambient fill, '
  + 'volumetric haze, floating dust motes, deep crushed blacks, strong chiaroscuro, '
  + 'wide angle establishing shot, vertical composition, foreground midground background layers, '
  + 'highly detailed stone and metal surfaces, film grain, no people, no characters, no text';

const NEG = 'people, person, character, human, figure, face, hands, text, letters, numbers, watermark, signature, '
  + 'logo, ui, hud, frame, border, bright daylight, evenly lit, flat lighting, colorful, saturated, '
  + 'cartoon, anime, illustration, cel shading, low contrast, washed out, blurry, jpeg artifacts, '
  + 'oversaturated, lens flare, multiple light sources, cluttered, busy';

// 有人物的场景专用：上面那份 STYLE 结尾硬写了 no people / no characters，
// 直接拿来画序章只会出空镜（2026-11-26 实测：intro2/intro3 两页一个人都没有，
// 旁白里国王在递绣帕、勇者在收剑，画面里只有石台）。FIG 版只去掉这一句。
const STYLE_FIG = STYLE.replace('no people, no characters, no text', 'no text');
const FIG_NEG = NEG.replace('people, person, character, human, figure, face, hands, ', '')
  + ', holding hands gently, walking together like a couple, child, teenager, extra limbs, deformed hands, distorted face';

// ---------- 柔和版（2026-11-26 用户：「为什么你的画风这么恐怖，换一个柔和一点的」）----------
// 问题不在「暗」——暗黑奇幻本来就要夜、要雾、要石头。恐怖感来自三样东西：
//   ① extreme low key + deep crushed blacks：整幅压到只剩一束光，暗部没有过渡，像惊悚片打光；
//   ② strong chiaroscuro + cold blue ambient：硬边明暗交界 + 冷蓝，人物看起来像从坟里出来的；
//   ③ 立绘的 deep black background + face mostly in shadow：背景纯黑、脸半埋，等于把人当幽灵画。
// 柔版保留叙事（还是夜、还是海崖、还是塔），只换光：大面积漫射、阴影有渐层、暖冷混色、暗部不压死。
// 第二版修正（17:1x）：第一版写了 luminous haze / warm amber，出来 meanL 82/75/103，
// 顶穿 bd-luma 的 20–50 带——手机上是一层白雾，夜间氛围全没了。
// 「柔和」是指阴影有过渡、明暗交界不硬，**不是画面亮**。这版明确写死 dark night / low key，
// 把亮度交给构图（一束光 + 大片暗部），只把光的边缘做软。
const STYLE_SOFT = 'dark fantasy game background, painterly matte painting, hand-painted oil texture, '
  + 'dark night interior, low key scene, mostly deep shadow, one soft diffused moonlight source, '
  + 'gentle shadow falloff, soft contrast, warm amber candle accents against cool blue shadow, '
  + 'soft atmospheric haze, floating dust motes, soft film grain, fine painterly brushwork, '
  + 'a soft rim light picking out the nearest edges, '
  + 'wide angle establishing shot, vertical composition, foreground midground background layers, '
  + 'highly detailed stone and metal surfaces, no people, no characters, no text';

// 柔版额外要堵的：恐怖/阴森/极硬光，以及「舞蹈语汇」——柔化之后模型极容易把「被拽住」画成「共舞」。
// 注意不能把 low contrast / washed out 一起堵掉——柔版本来就要降对比。
const SOFT_EXTRA_NEG = ', harsh shadows, hard edged light, extreme contrast, pitch black background, '
  + 'horror, macabre, gore, grotesque, scary, sinister, menacing, grimdark, '
  + 'pale corpse skin, sunken eyes, hollow cheeks, glowing eyes, red glowing eyes, demonic eyes, '
  + 'dancing, ballerina, ballet pose, waltz, pointed toes, flowing skirt, graceful leap, elegant graceful pose';

// ---------- 动画场景段（2026-11-28，用户：不要中世纪复古，要立绘那套）----------
// 病根：`STYLE` 是油画厚涂（painterly matte painting / hand-painted oil texture / impasto），
// 出来的空镜是深蓝暗调油画，四幕的人物也被拽成半写实——用户的原话是「中世纪复古」。
// 而立绘走的是 ART_STYLES.anime（clean crisp lineart + soft cel shading），两边不是同一个世界。
// 这一段就是把「动画电影背景」的语法写清楚：线稿 + 赛璐璐上色 + 明亮通透的光，
// 但保留暗黑奇幻的题材（夜、雾、石塔），不是把画面提亮成白天。
const ANIME_SCENE = 'Japanese anime film key visual, dark fantasy anime background art, '
  + 'clean crisp lineart with soft cel shading, two-tone shadow shapes, '
  + 'vivid but not oversaturated colours, luminous rim light on every edge, '
  + 'detailed hand-painted background in the style of a high-budget animated feature, '
  + 'dramatic single light source with visible volumetric light shafts, floating dust motes, '
  + 'clear readable silhouettes, vertical composition, foreground midground background layers, '
  + 'no text, no watermark';

// 动画场景的负向：把油画/写实两套质感全部堵死，否则 LoRA 和 STYLE 会打架出四不像
const ANIME_SCENE_NEG = 'oil paint, impasto, thick brush strokes, painterly texture, '
  + 'photorealistic, photograph, film still, real skin pores, 3d render, cgi, '
  + 'text, letters, watermark, signature, ui, frame, border, blurry, low contrast, washed out, '
  + 'oversaturated, multiple light sources, cluttered';

function styleFor(fig, soft) {
  // 2026-11-28：全批统一走动画场景段。上一版只有人物走动画、空镜仍是油画厚涂，
  // 结果序章是亮的动画、一进塔对白背景又变回深蓝油画——同一款游戏两套画风。
  // 空镜没有人物，但「中世纪复古」的观感有一半来自它们的厚涂质感，所以要一起换。
  return ANIME_SCENE;
}

function negFor(fig, soft) {
  if (fig) {
    // 人物的负向：油画质感 + 写实照片全堵死（走动画），再补上多人/畸形这几组
    return ANIME_SCENE_NEG + ', child, teenager, little girl, extra limbs, deformed hands, distorted face, extra fingers';
  }
  let n = NEG;
  if (soft) n += SOFT_EXTRA_NEG;
  return n;
}

const SCENES = {
  // ---------- 第 1 章：锁身（看得见的六层） ----------
  gate: 'a massive iron portcullis gate inside a stone gatehouse, heavy rusted chains, '
    + 'a burning torch in an iron bracket on the left wall casting a warm pool on wet flagstones, '
    + 'cold blue shadows behind the bars, thick stone blocks, a thin blade of light leaking through',
  corridor: 'interior of an ancient stone tower corridor, tall pointed gothic arches receding into darkness, '
    + 'worn flagstone floor with a dark central runner, damp grey stone walls with faint carved tally marks, '
    + 'a single oil lamp on the left wall as the only light, warm amber pool on the stones, cold fog low on the floor',
  market: 'an underground night market stall in a vast stone hall, heavy dark cloth awning, '
    + 'wooden counter with a brass balance scale and scattered coins, old wooden crates stacked behind, '
    + 'one hanging lantern as the only warm light, cold fog on the floor, deep arches behind',
  passage: 'a narrow brick passage deep inside a tower, cracked walls with old mortar, '
    + 'a fallen wooden beam overhead, one thin shaft of cold light from a crack in the ceiling, '
    + 'rubble and broken bricks on the floor, damp stains',
  wolfhall: 'a low vaulted stone hall, deep claw marks gouged into the walls, '
    + 'bones and a broken sword scattered on the floor, a rusted chain hanging from the arch, '
    + 'one small brazier burning low as the only light, smoke curling up',
  empty: 'an endless empty stone gallery with a row of dark doorways, nothing inside them, '
    + 'one burning torch on the far wall as the only light, long shadows stretching across the floor, '
    + 'cold air and dust, the doorways all equally dark',
  stairs: 'a spiral stone staircase winding up inside a tower shaft, worn steps, '
    + 'a narrow arrow slit letting in one thin cold shaft of moonlight, '
    + 'iron ring bolts in the wall, dust hanging in the beam, darkness above and below',

  // ---------- 第 2 章：王座 ----------
  throne: 'an empty throne room at the top of a tower, high-backed stone throne with three points, '
    + 'tall narrow windows letting in cold moonlight shafts, faded dark red carpet running to the dais, '
    + 'dust in the air, cracked flagstones, deep shadow in the corners',
  reddoor: 'a heavy red-painted iron door at the end of a stone corridor, '
    + 'flaking red paint over rust, iron bands and a large ring handle, '
    + 'one torch in a bracket beside it, cold darkness beyond, worn threshold',
  ledger: 'an old accounting room inside a tower, tall shelves packed with ledgers and scrolls, '
    + 'a heavy wooden desk with an open thick book and a dry quill, stacks of paper, '
    + 'one oil lamp on the desk as the only light, dust and cobwebs, deep shadows between shelves',

  // ---------- 第 3 章：塔脊 ----------
  ridge: 'the broken upper level of a tower, half-collapsed roof open to a starry night sky, '
    + 'exposed timber beams and shattered tiles, wind-blown dust, a single lantern hanging from a beam, '
    + 'a low broken parapet with the void beyond',
  town: 'a night view looking down from a great height onto a small harbour town, '
    + 'six tiny warm window lights scattered in the dark, black sea beyond, '
    + 'heavy clouds, cold moonlight, the town far below and very small',
  bell: 'a bell tower interior, an enormous bronze bell hanging in the centre from a massive timber frame, '
    + 'a broken clapper lying on the boards, thick ropes, one brazier burning at the base, '
    + 'dust and cold light from louvred openings high up',

  // ---------- 第 4 章：名墙与刻名 ----------
  // 第一版跑偏成「骷髅头拱门」（模型把 carved wall 读成某种地牢入口）——
  // 改成正面平墙特写，并用 no door/no arch/no skull 三个否定把门形堵死。
  namewall: 'close-up frontal view of one flat interior stone wall completely covered with thousands of '
    + 'small hand-cut names and tally marks, narrow chisel grooves catching raking torch light from the left, '
    + 'one single uncarved blank patch in the lower right corner, dust in the grooves, '
    + 'no door, no arch, no skull, no statue, no ornament',
  forge: 'an abandoned smithy deep inside a tower, a cold stone forge with rusted tools, '
    + 'an anvil covered in orange rust dust, broken chains, a pile of corroded armour on the floor, '
    + 'one dying ember glow inside the forge mouth, heavy soot-black walls',
  // 第一版出成「石室供桌 + 陶罐 + 吊灯」——桌子上没有石板也没有凿子，跟「刻名」无关。
  // 现在只讲三件东西：石板、凿子、油灯；相机压到工作台同高。
  carve: 'inside a dark stone workshop, a heavy scarred workbench seen from a low three-quarter angle, '
    + 'a half-finished flat stone tablet lying on it with fresh chisel marks, a steel chisel and a mallet '
    + 'beside the tablet, one small clay oil lamp at the edge of the bench as the only light, '
    + 'stone dust, chisels hanging on the wall behind, no jars, no vase',

  // ---------- 锁芯与塔顶 ----------
  // 第一版出成「户外圆形石亭」（有天空、有石阶、有雨）——完全不是锁芯。
  // 关键是把「室内」写死：enclosed room / no sky / no windows / no steps。
  core: 'interior of a circular stone chamber, looking slightly down at a huge ancient mechanism of '
    + 'concentric carved stone rings set flush into the floor around a low central pedestal, '
    + 'pale cold blue light glowing up from the narrow gaps between the rings, '
    + 'four massive square pillars at the corners, sealed room, no sky, no windows, no steps',
  roof: 'camera standing on the flat rooftop of a black tower, broken stone pillars and a cracked parapet '
    + 'close in the foreground, an empty stone pedestal in the centre, a sea of clouds far below the parapet, '
    + 'dark cold night sky with heavy cloud, no dawn glow, no distant tower',
  window: 'a tall narrow window in a stone tower room, shutters torn away, '
    + 'cold wind and a scrap of pale cloth caught on the sill, black sea and cliffs far below, '
    + 'moonlight through the opening, the room behind in deep shadow',
  dawn: 'almost entirely black sea and sky, a single thin horizontal slit of golden dawn light at the horizon, '
    + 'heavy black storm clouds filling the top two thirds, a black tower silhouette rising against the faint glow, '
    + 'calm black water with one thin reflection',

  // ---------- 序章四幕 ----------
  // 2026-11-26 重出：第一版只有魔王、公主没画出来（旁白说「抓走」，画面里没人被抓）。
  // 关键是把两个人的**关系**写具体：右手抓着她的小臂、她被提离地面、两个剪影。
  //
  // 2026-11-26 二次修正（用户：「牵着公主的手，完全没有胁迫感」）：
  // 上一版 prompt 写的是 gripping the forearm，但出了「垂手递手 + 她站得笔直」。
  // 原因不是措辞不够狠，是三点：① 两人都压成纯黑剪影后，「抓」和「牵」的外轮廓同形，
  // 模型只能走最高频先验（牵手）；② slightly off the ground 在剪影里等于没离地，
  // 站直比悬空好收敛；③ 两人同高同大、各自重心落在自己脚下 = 并肩同行的视觉语法。
  // 这一版只压三件事：**手臂绷直**（剪影里唯一可靠的「被拽」信号）、
  // **双脚明确悬空 + 掉一只鞋**、**低机位让魔王吃掉三分之二画面**。
  // 公主的白丝留一道月光勾边，是整张图唯一的高光——既保住剪影张力，也让人物立得住。
  // 二次修正的二次（2026-11-26 16:5x，改柔和画风时）：柔化把动作一起带跑了——
  // 「柔和月光 + 梦幻笔触」让模型选了唯美舞蹈构图（足尖点地、裙摆扬起、另一只手优雅张开）。
  // 这次的硬约束：**她那只自由的手必须抓他手腕**（挣扎的唯一物理证据），并直接用 not dancing 封死舞蹈语汇。
  // 同时把「她是剪影」改成「她被月光照亮、魔王才是剪影」——柔版和暗版都能用，对比还更强。
  // 四修：舞姿止住了（死重语义有效），但魔王露出獠牙脸——比原来的纯黑剪影更像 B 级片。
  // 给它扣一顶封闭铁盔：体量压迫还在，五官和獠牙全部消失。
  // 2026-11-28 重做（用户三条：公主认不出是同一个人 / 要有众目睽睽 / 别用复古写实）。
  // ① **服装必须用定妆那套**（蓝裙+白丝+毛领+左腕绣帕）——上一版写「深灰羊毛旅行装」，
  //    于是 CG 里的她和立绘判若两人；设定里「旅行装留给序章」这条注释已作废，用户要的是一眼认得出。
  // ② **人群**：原图只有两个人＝独角戏。改成王座厅里满殿朝臣与卫兵，全部转为暗部剪影
  //    （只给轮廓、不给脸——FLUX 画一群正脸必崩，而「众目睽睽」要的正是那种被围观的窒息感）。
  // ③ 表情：她不是被「扶着」，是被单手拎离地面、身体后弓、张嘴尖叫。
  //
  // 2026-11-29 重做（用户四条：背景卫兵站得笔直、没有恐惧感 / 背景不该是黑宫殿，
  // 应该是公主住的那座皇宫 / 要画「魔王从天上飞下来抓走她」的那一刻 / 公主胸部再大一点）。
  // ① 场景搬到**皇宫正殿**：白大理石柱、鎏金柱头、高拱窗、王室旗、铁吊灯的暖光——
  //    与黑塔的粗石/铁栅彻底分开；「黑」只留在画面顶部：他砸穿的那片彩窗和夜空。
  // ② 动作改成**空中掳走**：他从碎裂的彩窗俯冲下来、双脚离地、黑烟与火星在身下翻卷，
  //    手臂下探抓人；公主被提离地面、身体后弓。「脚不落地」是「抓走」而不是「站着被牵」的唯一可靠画法。
  // ③ 人群必须有反应：侍卫后仰、丢矛、抬臂挡脸，朝臣往侧门退，所有脸朝上看、张嘴——
  //    上一版写的是 frozen and watching，模型照字面画了一排站军姿的卫兵。
  // ④ 体型按用户要求改成丰满的成熟女性：只写结构词 full bust / curvy figure，不堆形容词。
  // 2026-11-29 20:0x 用户验收后又提两条（「其他都很好」⇒ 只许改这两处，构图/脸/背景都不许动）：
  //   ① 要露出过膝白丝 ② 礼服改成高贵的红色。
  // 做法不是重抽卡，是拿 20:0x 那版（intro1_20261401）走 Qwen-Image-Edit：
  //   `node tools/cg-edit.js tools/art-test/intro1_20261401.png intro1 "<只改裙子的指令>" 20261412 0.9 896 1792`
  // 指令要点：写死 keep composition/pose/background/face/bust；裙子写 crimson red velvet + 金绣 +
  // 珠宝胸片；裙摆写 blown back by the wind and lifted above the knee + 白丝要 lace tops 与
  // 袜口上方一段大腿（光写 white stockings 会画成连裤袜）。
  // 20:3x 第三轮（用户：布料太多 / 要腰细腿长 / 魔王得真抓着手腕）：从 20261420 再编辑一次
  // （denoise 0.88，只改握持），得 20261426——无袖高开衩、细腰长腿、他整只拳头包住她的手腕。
  // **盘上的 intro1.webp 现在出自 20261426，不是下面这段 txt2img 提示词**——那段只作底稿，
  // 蓝裙/旅行感的描述已经过时；照它重跑会退回蓝裙版本。
  intro1: 'interior of a grand royal palace hall at night, high vaulted ceiling, low camera angle looking up, '
    + 'rows of white marble columns with gilded capitals, tall arched windows open to a dark blue night sky, '
    + 'a long crimson carpet down the centre, warm golden light from iron chandeliers, '
    + 'royal banners with a golden crest hanging between the columns, '
    + 'the great stained glass ceiling above the hall shattered, shards of coloured glass falling, '
    + 'a huge horned demon in black armour diving down through the broken ceiling, airborne, '
    + 'his feet off the ground, black smoke and embers swirling beneath him, a torn black cape streaming upward, '
    // 2026-12-04：negative 里的 wings 没管住，FLUX 给他长了一对巨大的蝠翼。
    // 设定里他没有翅膀（是锁里的工匠，不是有翼恶魔），正文必须正面写死。
    + 'a closed iron helm with no face opening, no visible face, no mouth, no teeth, '
    + 'his back is bare armour plating with nothing attached, absolutely no wings, no feathered wings, no bat wings, no cape spread into wings, '
    + 'horns and armour rimmed with cold light, '
    // 2026-12-04 用户报「两个人的手变得奇形怪状」：根因就是上一版把「抓手腕」写得太具体
    // （fist clamped around her wrist / 两臂连成一条直线），FLUX 画肢体接触必崩。
    // 这一版改成**不接触**：他在上方俯冲、手伸下来但不碰到人，公主在下方后退、抬臂挡脸。
    // 画面张力靠那段空与火，不靠握手。
    + 'his gauntleted arm extended downward into the empty air below him, the fist open and empty, '
    + 'a clear gap of empty air between his hand and everyone else, no contact of any kind, '
    + 'below him the princess recoils backward on the carpet, both feet on the floor, '
    + 'her body arching back, head turned up, '
    + 'one forearm raised across her face, the other arm thrown out behind her for balance, '
    + 'fingers open and relaxed, '
    + 'one small shoe slipped off onto the crimson carpet below her, '
    + 'her face contorted with terror, mouth open in a scream, eyes wide with panic, brows drawn up, '
    + 'she wears a deep midnight-blue princess gown with silver embroidery and puffed short sleeves, '
    + 'a low neckline edged with white lace, a fitted bodice laced tight over a large bust, '
    + 'a voluptuous hourglass figure, a grown woman in her late twenties, '
    + 'a short fur trimmed royal cloak thrown back over one shoulder, '
    + 'white thigh-high stockings with a band of bare thigh above them, '
    + 'a small white embroidered handkerchief knotted around her left wrist, '
    + 'long pale honey blonde hair half braided falling loose, '
    + 'around and below them the palace court recoils in terror, '
    + 'royal guards stumbling backward, one guard dropping his spear and shielding his face with his forearm, '
    + 'another thrown off balance against a column, courtiers fleeing toward the side doors, '
    + 'every face turned up in fear, hands raised, mouths open, '
    + 'warm palace light on the demon and the princess, the fleeing crowd falling into shadow, not dancing',
  // 2026-11-30 重做（用户：序章改成公开悬赏，国王私下递帕那一幕不成立了）。
  // 这一幕要读得出三件事：① 官家的告示（羊皮纸 + 王家纹章 + 火漆）；
  // ② 挂了三天没人敢接（旁边钉着被撕剩的旧告示边条、纸角被风掀起、地上湿石板）；
  // ③ 公主的信物就在上面——右下角钉着一方白绣帕，垂下来，是全屏唯一亮白。
  // 写法回到「相机 → 主体 → 光源」三段：平视木牌；纸是主体；左侧铁提灯是唯一光。
  // 上一版（国王递帕）的教训：FLUX 画「两人交接」必崩；这一幕索性一个人都不放。
  intro2: 'a royal bounty notice nailed to a heavy wooden board beside a dark stone gate at night, '
    // 2026-12-04 用户报「这里为什么会有两个这个」：图上帕子边钉着两个黑圆球。
    // 来自上一版写死的 `broken dark red wax seal` + `pinned to the corner`——FLUX 把它读成
    // 「钉了两颗黑色铆钉」。这一版把火漆整句删掉，帕子改成「用麻线系着、自然垂下」。
    + 'a single sheet of pale parchment with nothing attached to its face, '
    + 'no seal, no wax, no stud, no button, '
    + 'a small royal crest stamped above lines of faint illegible handwriting, '
    + 'a small white embroidered handkerchief tied by a thin twine at the lower right corner of the parchment, hanging straight down, plain and unadorned, '
    + 'one iron lantern hanging from a bracket above the board as the only light, '
    + 'warm amber light falling across the left half of the parchment, '
    + 'the right half of the frame sinking into cold blue darkness, '
    + 'the stone wall and the gate behind falling into cold blue darkness, no sky, '
    + 'wet cobblestones below the board, scraps of older torn notices nailed beside it, '
    + 'the lower corner of the parchment curling up in the wind, '
    + 'empty scene, no people, no hands',
  // 2026-11-30 重做（用户：第三张「勇者抱剑」看不懂；文案改成第一人称「我揭下了那张告示」）。
  // 不再画人：这一幕是**第一人称俯视自己的桌面**，镜头就是「我」的眼睛。
  // 桌上五件东西全是「卑微」的证词：揭下来的告示（火漆还在）、告示角垂下的白帕（全屏唯一亮白）、
  // 刃上两个缺口的短剑、豁口的陶碗（碗底一点冷粥）、快见底的油灯。
  // 「画人的风险」（脸不对、姿势读错、跟立绘不是同一个人）在这一幕被整个绕开。
  // 上一版是勇者单膝跪地、双手按剑柄——那是「骑士立誓」的图形语法，跟「一个剖鱼的杂工揭了榜」不搭。
  intro3: 'a view looking down at a rough wooden table in a windowless corner of a shabby hut at night, '
    + 'an old unfolded bounty notice lying on the table, its handwriting faint and illegible, '
    + 'a dark red wax seal at its lower edge, '
    + 'a small plain white handkerchief with a tiny embroidered tower motif hanging off the corner of the notice, '
    + 'a plain iron short sword with two notches in its blade and a worn leather grip lying beside the notice, '
    + 'a small chipped clay bowl, almost empty, '
    + 'one small oil lamp at the far left corner of the table as the only light, '
    + 'the oil lamp is the only light source in the whole frame, warm amber light on the parchment and the handkerchief, '
    + 'everything beyond the lamp falls into deep shadow, '
    + 'worn wooden boards with cracks, the near edge of the table in darkness, '
    + 'empty scene, no people, no hands, no arms',
  // 2026-11-30：同轮把剪影改成勇者那套装束（尖兜帽 + 背圆盾 + 腰挂短剑 + 破斗篷），
  // 与 intro3 / hero.webp 对齐；盘上资产出自 20261520。剪影不给脸，靠轮廓认人。
  // 2026-12-04 用户：「这个根本不是魔塔呀，感觉是城门呀，要重新绘制」。
  // 上一版只写了 `the gate of a black tower` —— 模型照字面画了一扇巨大的城门，塔身只在画面上缘露出一点。
  // 魔塔的读法必须是「整座塔入画、底下的门只有一个人高」。
  //
  // 2026-12-13 用户第二次报障（**同一处，12-04 没修好**）：「当前这个塔不高，感觉像城门；
  // 男主在画面里是带斗篷的，但实际进去后是没有带斗篷的，人物一致性还是要做好」。
  // 复盘 12-04 为什么白改：改的是**正文**，而「城门族」一个词都没进负向——
  // `no city wall` 这种自然语言对 FLUX 是软请求，模型照样给正面一座带雉堞的城门楼，
  // 塔只剩门后露出半截 ⇒ 读起来就是「城墙 + 一座矮塔」。这次三处一起掐：
  //   ① 塔高靠**裁切**证明：不只写「整座塔」，而是让塔从塔基一直长到**画面上缘之外**
  //      （summit never seen）——「高到看不见顶」比「整座入画」更能读出魔塔；
  //   ② 门与塔的关系写死：the doorway is cut straight into the tower itself（门是塔身上开的口，
  //      不是门楼的门洞），城门/雉堞/门楼/吊桥/护城河整族进 SCENE_NEG.intro4；
  //   ③ 人物按 `PORTRAITS.hero` 的官方描述写：**金发、裸头、敞肩、无披风**，背面视角、
  //      只有轮廓被门里的暖光勾边（不给脸 ⇒ 不会崩脸，金发+肩线+腰间短剑是识别点）。
  // 注意：正文里**不写** hood / cloak 的否定句（FLUX 见到那个词就画），只写正面特征，
  // 「不许斗篷」全部交给负向。
  intro4: 'a single colossal black tower filling the centre of the frame, the tower rises out of its own stone base '
    + 'and keeps climbing past the top edge of the picture, its summit never seen, '
    + 'the shaft is narrow and impossibly tall, tapering as it climbs, seen from a low camera close to the ground, '
    + 'rows of small arched windows, iron bands, buttresses and a few jutting balconies up the shaft, '
    + 'the only light in the scene comes from inside the tower: a small doorway at its foot, one person tall, '
    + 'cut straight into the tower itself, warm glow spilling down a long flight of broad steps, '
    // 2026-12-13 第二版构图：第一版门贴着画幅下缘 ⇒ 人只能站在最底下一级，上屏后被对白框整个吃掉
    // （实屏只剩一颗金发脑袋露在框上面）。这一幕的钱在「人有多小、塔有多高」，
    // 所以把人**抬到台阶上半段**：门在画幅六成高，台阶从门下铺到画面底，人物站门下第一二级。
    + 'the doorway stands well above the bottom edge, its steps descending toward the viewer, '
    + 'the lower third of the picture is the lit flight of steps, the man stands at the top of that flight '
    + 'directly below the doorway, the whole flight separates him from the bottom edge, '
    + 'one lone young man standing on the upper part of those steps just below the doorway, '
    + 'seen from behind, small against the height above him, his figure clear against the warm glow, '
    // 2026-12-13 第四版（用户：「这个主人公这幅图感觉身形怪怪的」）。
    // 放大 2 倍看到的真凶不是「哪只手画崩了」，是**倒三角**：胸甲被横向撑到肩宽的两倍、
    // 双臂比腿还粗，而两条腿细得像铁丝，上宽下窄到不成人；肩甲上还自己长了两根小尖刺
    //（立绘没有，`PORTRAITS.hero` 写的是 smooth / 敞肩）。这一类修不了像素，只能：
    //   ① 把比例写成可执行约束（adult male proportions / natural shoulder width / sturdy legs）；
    //   ② 把「夸张盔甲 + Q 版 + 粗臂细腿」整族塞进 SCENE_NEG.intro4。
    + 'adult male proportions, natural shoulder width, upright relaxed stance, '
    + 'arms hanging loosely at his sides, normal-sized hands, sturdy legs, '
    + 'short tousled golden blond hair, bare head, lean young build, '
    + 'plain dark iron breastplate with smooth rounded pauldrons, snug leather tunic, both shoulders clear, '
    // 2026-12-13：试过在这里写 `dark brown leather trousers, tall dark boots`，抽了 4 张
    // （20261223/24/25/26）**全无效**——门里的暖光从下往上打，腿永远是画面里第二亮的地方，
    // 写什么颜色都被光盖过去。盘上这张（20261222）出自**没有**那两句的版本，所以这里不写，
    // 免得注释说「已经约束了下装」而画面并不服从。下装偏浅是门光，不是漏写。
    + 'one short sword sheathed at his belt, nothing on his back, '
    + 'his whole outline rim-lit warm from the doorway, face turned away from the camera, '
    + 'dark blue hour before sunrise, the sky itself is dark and heavy, no sunlight, low mist on the ground',

  // ---------- 2026-12-04 场景扩容（用户：都是这个背景，看腻了） ----------
  // 目标不是「再来几张走廊」，而是给每一类**对话发生的房间**一张自己的图：
  // 读谱、查账、礼拜、机械、水、囚、镜、骨。每张仍然只开一个暖光源，底部留给对话框。
  // 2026-12-08 用户：「这里的图案有点怪，换一个」——圈的是右页那幅「两条交叉前臂」示意图。
  // FLUX 照字面把 forearms 画成了两根骨头似的胳膊（手上还带拳），像解剖图不像武技图。
  // 按方法论「problematic 的手不露」：示图内容整个换成几何元素——盾面角度 + 卸力弧线箭头，
  // 模型对「几何图形」的服从度远高于「人体部位」，且更贴合盾谱「怎么转腕、怎么卸力」的读法。
  tome: 'a heavy open leather-bound manual lying on a tilted stone lectern inside a dark tower room, '
    + 'the pages are water-stained and half the right page is torn away, faint instructional diagrams '
    + 'drawn in faded ink on the right page: a large round shield seen at a slight angle shown edge-on '
    + 'with curved arrows sweeping around its rim indicating deflection, simple geometric study lines '
    + 'and small arcs beneath it, a thin iron chain holding the book to the lectern, '
    + 'one small clay oil lamp on the left edge of the lectern as the only light, '
    + 'warm amber light raking across the parchment, dust in the air, cold stone shelves behind in deep shadow, '
    + 'no people, no hands, no arms, no body parts, no readable letters',
  library: 'a narrow archive room inside an old tower, floor-to-ceiling wooden shelves packed with '
    + 'rolled scrolls, cracked leather ledgers and bundled papers tied with twine, '
    + 'a sliding ladder leaning against the shelves, a few scrolls fallen on the floor, '
    + 'one hanging lantern at the far end of the aisle as the only light, '
    + 'warm light fading into cold blue darkness between the shelves, thick dust, cobwebs, '
    + 'no people, no readable letters',
  chapel: 'a small abandoned chapel inside a tower, three rows of broken wooden pews, '
    + 'a plain stone altar with a cracked votive slab, melted candle stubs and old wax on the stone, '
    + 'a single surviving candle burning on the altar as the only light, '
    + 'ash-grey walls, a collapsed ceiling beam, cold mist along the floor, '
    + 'no people, no statues, no readable letters',
  gearhall: 'the inside of a colossal clockwork mechanism, enormous bronze gears half-sunk into the walls, '
    + 'a vertical rack of counterweights and chains disappearing into darkness above, '
    + 'a narrow iron walkway crossing the frame, oil stains and metal filings on the plates, '
    + 'one work lamp clamped to the railing as the only warm light, '
    + 'cold blue rim light on the teeth of the gears, dust and oil mist, '
    + 'no people, no readable letters',
  cistern: 'an underground stone cistern beneath a tower, a still black water surface filling the lower half '
    + 'of the frame, a narrow stone walkway along the left wall, water dripping from the vault, '
    + 'one torch in an iron bracket on the far wall as the only light, '
    + 'its reflection stretched long across the water, cold mist over the surface, '
    + 'wet stone, green algae on the lower blocks, no people',
  cell: 'a narrow prison cell inside a tower, heavy rusted iron bars across the right side of the frame, '
    + 'a stone bench with a folded dark blanket, a chain bolted to the wall, scratch marks on the stone, '
    + 'one thin shaft of cold moonlight falling through a slit high on the left wall, '
    + 'a single warm candle stub on the floor as the only warm note, '
    + 'straw and dust on the flagstones, no people',
  mirrorhall: 'a long abandoned hall lined with tall tarnished mirrors on both walls, '
    + 'the silvering is eaten away in patches, the reflections are dim and incomplete, '
    + 'a cracked marble floor, a fallen chandelier at the far end, '
    + 'one candelabrum with three burning candles at the near left as the only light, '
    + 'warm flames repeated into the dark, cold blue haze, no people, no faces in the mirrors',
  ossuary: 'a low vaulted ossuary beneath a tower, walls built from stacked long bones and skulls, '
    + 'a stone shelf holding a few cracked urns, dust and dry moss, '
    + 'one iron brazier burning low at the centre as the only light, '
    + 'warm light on the nearest bones, the rest falling into cold darkness, '
    + 'no people, no standing figures',
  corridor2: 'a flooded lower corridor inside an old tower, shallow black water covering the flagstones, '
    + 'a row of low arches on the right, wet brick walls with white salt stains, '
    + 'a broken wooden door hanging from one hinge, '
    + 'one oil lamp on the left wall as the only light, its reflection broken by ripples, '
    + 'cold fog above the water, no people',
};

// 角色立绘：暗底半身像（面板里叠 CSS 渐隐），一律「nobody's face issues」——
// 用「3/4 侧脸、低头、兜帽压住眼睛」这类写法，避免 AI 画正脸崩。
const PORTRAIT_STYLE = 'dark fantasy character portrait, half body, painterly oil illustration, '
  + 'strong single rim light from upper right, deep black background, '
  + 'dramatic chiaroscuro, detailed fabric and metal, muted desaturated palette, '
  + 'three-quarter view, head slightly lowered, face mostly in shadow, '
  + 'centered composition, no text, no frame, no border';

// 需要「脸必须好看、必须看得清」的角色用这一版：上面的 PORTRAIT_STYLE 把脸压进阴影里
// 是为了躲 AI 正脸崩，但放到薇拉身上就是「看不见长什么样」。
// 写法参照实测有效的路子（2026-11-26 查证）：
//   ① 不要写 beautiful / perfect / stunning——这几个词反而把脸往「千篇一律 AI 脸」推；
//   ② 改成堆具体结构：脸型、眼型、眼距、鼻头、唇形、发际线；
//   ③ 留一点不完美（泪痣、轻微不对称、真实肤质）当辨识钉；
//   ④ 镜头段写 85mm 浅景深，比写 8k/masterpiece 有用。
const PORTRAIT_STYLE_CLEAR = 'dark fantasy character portrait, three-quarter body from head to below the knee, '
  + 'painterly oil illustration, 85mm portrait lens, shallow depth of field, '
  + 'strong single rim light from upper right, deep black background, '
  + 'dramatic chiaroscuro, detailed fabric and metal, '
  + 'muted desaturated palette with one clean white accent, '
  + 'three-quarter view, head lifted, face turned into the light, features clearly visible and lit, '
  + 'centered composition, no text, no frame, no border';

// 柔版立绘：deep black background + face in shadow 是「恐怖感」的主要来源（人像被当幽灵打光）。
// 换成 soft teal-grey 雾背景 + 左上大面积柔光 + 脸上有血色，还是暗调，但不再是从坟里爬出来的观感。
const PORTRAIT_STYLE_CLEAR_SOFT = 'dark fantasy character portrait, three-quarter body from head to below the knee, '
  + 'painterly oil illustration, 85mm portrait lens, shallow depth of field, '
  + 'soft diffused key light from upper left, a soft rim light tracing the cheekbone and jaw, '
  + 'warm gentle glow, deep soft teal-grey atmospheric background, '
  + 'gentle contrast, soft shadow falloff, film like highlights, detailed fabric and metal, '
  + 'muted palette of warm skin, dusty blue and one clean white accent, '
  + 'three-quarter view, head lifted, face softly and evenly lit, features clearly visible, '
  + 'centered composition, no text, no frame, no border';

const PORTRAIT_STYLE_SOFT = 'dark fantasy character portrait, half body, painterly oil illustration, '
  + 'soft diffused key light from upper left, deep soft teal-grey atmospheric background, '
  + 'gentle contrast, detailed fabric and metal, muted desaturated palette, '
  + 'three-quarter view, head slightly lowered, face softly lit, features readable, '
  + 'centered composition, no text, no frame, no border';

// ---------- 画风档位（2026-11-26 20:1x，用户：「公主还是很丑，国王也是，感觉都很不真实，能不能换个画风」）----------
// 「丑」和「不真实」是两个不同病根，得分开治：
//   ① 丑 ⇒ 厚涂的 `oil texture` / `painterly brushwork` / `hand-painted` 会把五官揉进笔触里，
//      远看是油画近看没细节。人像要好看，笔画必须先让位于结构。
//   ② 不真实 ⇒ CFG 5.0 太高。查证结论（2026-11-26）：FLUX 人像的 CFG 该压在 2.0–3.0，
//      高于 5 会往「美颜广告脸 / 蜡像」走；同时 `glowing skin` / `dewy` 这类词会诱发塑料反光，要换 `matte`。
// 用光学语言（镜头/光圈/胶片颗粒/补光）替代空形容词；正面写微瑕（fine pores / uneven pigmentation），
// 反面写塑料（plastic skin / airbrushed / waxy）。三档用 --art= 切换。
const ART_STYLES = {
  // A. 韩系半厚涂：漫剧/卡牌主流，微笔触、皮肤干净、美型柔和。最稳的一档。
  hanban: {
    cfg: 3.0,
    style: 'Korean semi-thick paint game character illustration, semi-realistic stylized face, '
      + 'clean soft rendering with subtle visible brushwork, low saturation palette, '
      + 'refined beautiful features, clear skin with a soft matte finish, '
      + 'soft window light from upper left with clean ambient fill, '
      + 'dark desaturated teal atmospheric background, '
      + 'three-quarter view, head lifted, centered composition, no text, no frame, no border',
    neg: ', 3D render, CGI, octane render, photograph, photorealistic, realistic skin pores, '
      + 'thick oil paint, heavy impasto, muddy brushwork, flat cel shading',
  },
  // B. 韩系 3D CG：游戏过场动画质感，皮肤通透、发丝分层，最容易「精致」但容易滑向娃娃。
  cg3d: {
    cfg: 3.0,
    style: 'Korean game cinematic CG still, 3D rendered character with subsurface scattering skin, '
      + 'octane render quality, soft studio three point lighting with a clean rim light, '
      + 'individual hair strands, refined beautiful features, smooth matte skin with realistic sheen, '
      + 'dark gradient background, shallow depth of field, '
      + 'three-quarter view, head lifted, centered composition, no text, no frame, no border',
    neg: ', painterly, thick oil paint, visible brush strokes, 2D illustration, flat cel shading, '
      + 'doll, ball jointed doll, plastic toy, waxy mannequin, uncanny valley',
  },
  // C. 写实电影感：真人质感，毛孔/肤色不均/胶片颗粒全开。最「真实」，但对「好看」最不保证。
  real: {
    cfg: 2.5,
    style: 'cinematic film still, shot on ARRI Alexa with an 85mm lens at f/1.8, '
      + 'natural skin with fine visible pores and subtly uneven pigmentation, matte skin tone, '
      + 'fine vellus hair catching the light, soft directional window light with clean ambient fill, '
      + 'subtle catchlight in the eyes, 35mm film grain, shallow depth of field, '
      + 'dark neutral background, three-quarter view, centered composition, no text, no frame, no border',
    neg: ', illustration, painting, oil paint, brush strokes, 3D render, CGI, cartoon, anime, '
      + 'plastic skin, waxy skin, airbrushed, poreless, doll-like, beauty filter',
  },
  // F. 日系二次元（配 klein9b_anime_v3_refined LoRA 用）：和写实几档差异最大的方向。
  //    注意这一档要主动堵掉 photographic / oil paint，否则 LoRA 和写实词会互相打架，出四不像。
  anime: {
    cfg: 3.0,
    style: 'Japanese anime game key visual, clean crisp lineart with soft cel shading, '
      + 'large expressive eyes with detailed irises, delicate hair strands, '
      + 'vivid but harmonious color palette, soft rim light, '
      + 'moody dark fantasy atmosphere, deep shadow with one warm light source, dark atmospheric background, '
      + 'three-quarter view, head lifted, centered composition, no text, no frame, no border',
    neg: ', photorealistic, photograph, 3D render, CGI, oil paint, thick impasto, muddy brushwork, '
      + 'western realistic face, skin pores, '
      // anime LoRA 的训练集以女性角色为主，male 压不住（mowang 被画成白发女性、hero 多出一把刀）
      + 'female, woman, girl, feminine face, long eyelashes, lipstick, makeup, '
      + 'two swords, dual wield, extra weapons, '
      // 背景也会漏：不堵就是蓝天白云 / 火山口，完全不是塔内
      + 'bright blue sky, sunny day, daylight outdoors, meadow, flowers, '
      // anime 档把「老人 + 暗光 + 发光眼」直接画成丧尸（candle 实测变干尸），这几组必须堵死
      + 'zombie, undead, skull face, corpse, gaunt corpse, hollow eyes, glowing red eyes, horror, gore, '
      + 'two people, multiple people, another person, crowd, second figure, '
      + 'deformed hands, distorted face, child, teenager, underage',
  },
  //    2026-11-27 实测：semi 套到男性角色上会画成女人（yanmo → 亚洲老妇）、还会在前面加一个女模特（mowang、candle）。
  // E. 男性写实档（semi 的男性版）：同一套光影逻辑，去掉所有 beauty/妆容词，换粗粝纪实语法。
  //    2026-11-27 实测：semi 套到男性角色上会画成女人（yanmo → 亚洲老妇）、还会在前面加一个女模特（mowang、candle）。
  semiM: {
    cfg: 2.8,
    style: 'semi-realistic cinematic game portrait, gritty character study, '
      + 'realistic adult male proportions and anatomy, weathered skin with visible pores and texture, '
      + 'hard directional key light from upper left with deep shadow falloff and clean ambient fill, '
      + '85mm lens, shallow depth of field, fine film grain, '
      + 'dark stone interior behind him, '
      + 'three-quarter view, chest up, centered composition, solo, only one person in frame, '
      + 'no text, no frame, no border',
    neg: ', female, woman, girl, feminine face, makeup, lipstick, long eyelashes, soft glam, '
      + 'two people, multiple people, another person, crowd, second figure, background person, '
      // weathered skin 在暗光下会失控成黑斑/疮口（candle、yan 都中招），这几组必须堵
      + 'blemishes, dark spots on face, sores, scabs, diseased skin, corpse spots, bruises, '
      + 'anime, cartoon, cel shading, doll, plastic toy, waxy mannequin, '
      + 'thick oil paint, heavy impasto, muddy brushwork, 3D render, CGI',
  },
  // D. 半写实（推荐档，女性）：真人骨相 + 精修五官 + 电影光。
  // 实测 A 太动漫（五官缩小成符号）、B 太娃娃（大眼圆脸 BJD 感）、C 太素人（真实但不好看）。
  // 第二版（20261152/53）骨相够了但仍是「影棚素颜试装照」——纯灰背景 + 自然光 + 素颜 = 证件照。
  // 补三样：① editorial beauty 的摄影语法（beauty dish + rim light，把人从背景里剥出来）；
  // ② 淡妆（soft glam，注意不能碰负面里的 heavy makeup）；③ 背景给一点环境光斑，不要纯灰。
  semi: {
    cfg: 2.8,
    style: 'semi-realistic cinematic game portrait, editorial beauty photography, Korean MMO key art, '
      + 'realistic adult human proportions with refined idealized features, soft glam makeup with defined lashes and soft contour, '
      + 'natural skin with fine pores and subtly uneven tone, matte finish, soft sheen on the cheekbones and nose bridge, '
      + 'beauty dish key light from upper left plus a cool rim light separating her shoulder and hair from the background, '
      + 'subtle catchlight in the eyes, eyes wide open and sharply focused, '
      + '85mm lens, shallow depth of field, fine film grain, '
      + 'dark stone hall behind her with a faint warm glow and soft falloff, '
      + 'three-quarter view, head lifted, direct steady gaze into the camera, '
      + 'centered composition, no text, no frame, no border',
    neg: ', anime, cartoon, cel shading, chibi, oversized eyes, doll, ball jointed doll, '
      + 'plastic toy, waxy mannequin, heavy airbrush, beauty filter, poreless, flat studio backdrop, passport photo, '
      + 'thick oil paint, heavy impasto, muddy brushwork, 3D render, CGI',
  },
};

const ART = (() => {
  const m = process.argv.find((a) => a.startsWith('--art='));
  return m ? m.slice(6) : '';
})();

// LoRA 开关（2026-11-27）：本机 loras/ 里有一个专为 FLUX.2 Klein 训的二次元 LoRA
// （klein9b_anime_v3_refined），一直没用。用法 --lora=文件名:强度，例 --lora=klein9b_anime_v3_refined.safetensors:0.9
const LORA = (() => {
  const m = process.argv.find((a) => a.startsWith('--lora='));
  return m ? m.slice(7) : '';
})();

// ── 盘上这批资产的配方（2026-11-27 18:34 重出，commit c2d3f06） ──────────────
// 为什么要有这个常量：`--art` / `--lora` 只活在 argv 里，进程一退就没了，而
// `assets/cg/manifest.json` 恰恰是「风格复现基线」（圣经 §10.2 指向它）。派生文件读不到
// argv，就只能读这里——所以重出一批资产后，**先改这个常量再跑 `node tools/cg-manifest.js`**，
// 否则 manifest 会把「上一批的参数」当成这一批的留痕，下一个人照着它复现不出盘上的图。
// 另一个坑（本轮实测）：`--art=` 对**场景**是静默 no-op——场景提示词只取 STYLE/STYLE_SOFT，
// ART_STYLES 只在 genPortrait 里用。所以 20 张场景的二次元观感是**LoRA 带来的**，不是 anime 档；
// 照 art-pipeline.md 敲 `node tools/cg-gen.js corridor --art=anime` 得到的仍是油画 STYLE，别以为没生效。
const BATCH = {
  // 2026-11-30：新增薇洛立绘；日期跟盘上资产走，否则 code-test 的「BATCH 跟得上资产」会红。
  // 2026-12-11：齿轮人 ^ / 钟妖僧 ] 位图重出（撞形修复）→ 资产日期推进到今天。
  date: '2026-12-11',
  art: 'anime',                                  // 立绘走 ART_STYLES.anime（cfg 3.0）
  lora: 'klein9b_anime_v3_refined.safetensors:0.9', // 全批都挂（场景/立绘同一条工作流）
  // 2026-11-29：上一版这里还写着「STYLE（油画厚涂）」，而 11-28 起场景实际走 ANIME_SCENE
  // （线稿 + 赛璐璐 + 明亮光）；照旧文字复现，出来的会是 11-27 那批油画，不是盘上的图。
  scenes: 'ANIME_SCENE（日系动画背景：线稿+赛璐璐）+ LoRA，CFG 5.0；场景不吃 --art',
  portraits: 'ART_STYLES.anime + LoRA，CFG 3.0',
};

const PORTRAITS = {
  // 第一版出成十二三岁的少年（young wanderer 被读成 kid）。设定是「第九位勇者」成年人，
  // 改成 early twenties + 明确的身形与胡茬，压住年龄。
  // 2026-12-01 用户报障「主人公的图标是个斗篷，看着很奇怪」：旧版是压着兜帽、脸藏一半的写法，
  // 缩到 HUD 那 44px 就只剩一坨深色斗篷。现在**不戴帽子**——短发露全脸，靠金发与金瞳当识别点，
  // 甲是敞肩的硬皮甲，不带披风，肩线干净，一眼能看出是个人而不是一团布。
  // 2026-12-14 第九版（用户：「主人公我记得身份很低，为什么会有这么完备的盔甲，这不合理」）。
  // 查一手材料，确实不合理：序章旁白「我没有名字，在鱼市替人剖鱼…**剑是捡的，盾是拼的**」，
  // 掌柜「**一把没开刃的铁剑**」，连护甲都是**在秤上买的**（`D.items.def` 护甲强化，24 金 +1 防），
  // 祭坛还写「你把它塞进护甲**夹层**」——说明那是件能塞铁片的旧皮甲，不是成套板甲。
  // 上一版写的 `dark iron breastplate` + 对称圆肩甲，画出来是佣兵/骑士，跟他这个人对不上。
  // 这一版把装备写死成「拼的」：补丁皮甲 + 单边捡来的铁片 + 没开刃的旧剑；对称的板甲整族进负向。
  hero: 'a young man in his early twenties, short tousled golden blond hair, bare head, no hood, no helmet, '
    + 'open young face with sharp amber gold eyes catching the light, a faint old scar on one cheek, '
    + 'determined quiet expression, '
    + 'cheap pieced-together gear, no matched armour: a patched brown leather jerkin worn thin over a coarse '
    + 'linen shirt, a single battered iron plate strapped over his left shoulder only, the right shoulder plain '
    + 'cloth with a visible repair stitch, a plain worn leather belt, '
    + 'no cloak, no cape, one old notched iron sword, its edge never sharpened, hanging in a cracked scabbard, '
    // 「一身腥味」只许落在袖口/衣摆上：写成 fish-market grime 时模型把**背景**也画成了鱼市
    // （木梁、摊架、挂灯，四张全中）——立绘要的是塔内暗石，脏只能脏在人身上。
    + 'nothing on his back, a rough scarf at the throat, lean weathered face, faint grime on his sleeves and hem',
  // 2026-11-27 补：所有男性角色的描述都补上 male / his。上一版只写了 craftsman / scholar / merchant，
  // 模型在 beauty 语法下默认画成女性（实测 yanmo 出成亚洲老妇、candle 前面多站一个女模特）。
  // 2026-12-01 第七版（用户：「老者的脸换一下——不够衰老，太瘦，脸上还有很奇怪的红润」）。
  // 上一版病在三处，逐条对着改：
  //   ① 不够老：只写 old / wrinkled，模型给的是「五十来岁的中年人画了几道线」。改成
  //      明确七十末 + 结构性老征（垂下的腮肉、双下巴、深法令、眼袋、老年斑、稀疏白发）；
  //   ② 太瘦：上一版有 `gaunt`（还在青壮年的句式里）⇒ 凹脸颊 + 尖下巴。改成
  //      broad heavy jaw / full fleshy cheeks / double chin——**胖是这张脸的信息**（他吃得动、还活着）；
  //   ③ 红润：那是动漫档把「暖光 + 皮肤」画成了两团腮红。正负两侧一起压：
  //      正面写 even ashen grey tone / no blush，负面堵 blush / rosy cheeks / rouge。
  // 取景同时从 3/4 身收到腰以上：灯还得在画面里（那是他这个人），但脸要占上半幅。
  // 2026-12-03 第八版（用户：「这个老头有点吓人，能不能正常一点」）。
  // 吓人不是「老」造成的，是三处叠出来的鬼片语法，逐条拆掉：
  //   ① **灯从下巴往上照**——手电筒讲鬼故事的经典布光，脸上全是倒影与阴影坑。
  //      改成「光从左上下来」，油灯抱在胸前但**光不往脸上打**；
  //   ② **睁大眼睛直勾勾看镜头**——定格在「瞪」。改成目光落在手里的灯上、眼皮放松、
  //      带一点笑（他不是来吓人的，他是守着门等你的那个人）；
  //   ③ **灰蓝尸色 + 老年斑**——上一版为了「够老」加的 ashen 与 spots，读起来是尸斑。
  //      改成暖的正常老人肤色，皱纹靠法令纹/笑纹/眼角纹讲，不靠斑点。
  // 幽灵感只留在袖口边缘那一圈淡光：他是灯里的东西，但脸是人脸。
  // 2026-12-03 第九版（用户：「这个老头注视这灯感觉有点奇怪」）。三处，逐个改：
  //   ① **灯太小，看着像个小瓶子**（玻璃圆肚 + 金属盖）——他是「守灯人」，手里那盏得是灯：
  //      旧黄铜提梁、玻璃罩、里面一团真火苗；
  //   ② **两只手一起捧着**，缩到 105px 就是一团指头。改成**单手提着提梁**，
  //      另一只手自然垂着——剪影干净，也解决了 AI 画两只手必畸形的问题；
  //   ③ **眼神没有落点**（第八版为了不瞪镜头改成「看灯」，结果看着像个发呆的人）。
  //      改成**看着你**，但用放松的眼皮与一点笑压住「瞪」——看人 ≠ 瞪人。
  // 2026-12-08 第十版（用户：「把老人都换成精灵」）：对白立绘整个换角色——
  // 精灵＝第六位工匠散成的一点冷光，跟随主人公、给指点、没有战斗能力。
  // 造型锚点：半身悬浮的冷蓝光灵——水滴形光体 + 亮白内核「脸位」+ 两粒静光瞳（保留一点表情读法）+
  // 肩侧细小星点；冷青光从体内透出，不靠外部光源。**不是人形**：无手臂无衣袍，
  // 与「守灯的老人」彻底切割。构图沿用 chest-up 档（对白槽 84–108px 读得清）。
  candle: 'no humans, no person, no face on any body, solo, '
    + 'a still life of a single floating ghost flame, an inanimate object like a wishing lantern flame, '
    + 'a teardrop shaped body made of pale cold blue translucent light filling the frame, '
    + 'a bright soft white glowing core at the centre of the flame, '
    + 'two small calm light dots inside the core reading as gentle closed eyes, '
    + 'soft cold cyan light radiating outward from within, '
    + 'three tiny star-like light motes drifting around it, '
    + 'thin wisps of light trailing upward from the tip, '
    + 'gentle serene presence, not scary, dark background sinking to black at the edges',
  // 2026-11-26 重做（用户：「公主画得充分好看一点，要有白丝」）。
  // 上一版的问题：脸瘦、眼窝深、表情苦、年龄感 30+，而且长裙盖到脚——没有腿、没有丝袜。
  // 第二版（20261131）白丝和开衩对了，但脸还是 30+：法令纹、脸颊凹、两坨腮红、灰白辫子。
  // 第三版（20261132）矫枉过正成 14 岁甜妹：soft full cheeks + honey blonde braid + faint smile
  //   + 一堆「老」的负面词把她推回了少女。这一版拿掉幼态特征（饱满脸颊/甜笑），
  //   换成 slim jaw + defined cheekbones + 闭嘴 + regal bearing，才压得住 22 岁。
  // 2026-11-26 21:0x 第六版（用户定妆：「过膝白丝，公主服，胸再大点」）：
  // ① 过膝白丝必须写成 thigh-high + 明确「袜口以上露一段大腿」，否则模型一律画成连裤袜；
  // ② 裙长必须卡在 mid-thigh，不然看不到袜口那道分界，等于白写；
  // ③ 公主服用 corseted bodice + puff sleeves + 银色刺绣，束腰本身就负责「胸的形」；
  // ④ 原来的深灰羊毛旅行装整套删掉——立绘是角色标准形象，旅行装留给序章 CG 里被抓的那一幕。
  vera: 'a young woman of twenty-two with warm brown bronze skin, princess Vera, heart-shaped face with a soft tapered jawline and high soft cheekbones, '
    + 'striking grey-blue eyes, almond shaped with slightly upturned outer corners and long dark lashes, '
    + 'straight fine brows, a high straight nose bridge with a small delicate tip, '
    + 'a complete face with clearly drawn eyes, eyebrows, nose and mouth, '
    + 'lips slightly parted, the mouth line clearly drawn as a dark seam, rose tint, defined cupid bow, '
    + 'warm brown bronze skin with fine real texture, no pale skin, no heavy blush, one small dark beauty mark under her left eye, '
    + 'long pale honey blonde hair half braided, loose strands falling over one shoulder, '
    + 'an elegant deep midnight-blue princess gown, fitted corseted bodice with silver embroidery, '
    + 'puffed short sleeves, a full skirt ending at mid-thigh, a fuller bust, a curvy feminine figure, '
    + 'white thigh-high stockings with a visible band of bare thigh above them, '
    + 'a short fur trimmed royal cloak thrown back over one shoulder, '
    + 'dark leather ankle boots with a low heel, '
    + 'a small white embroidered handkerchief knotted around her left wrist, both hands relaxed and empty, '
    + 'head lifted, regal poised bearing, calm resolute gaze',
  // 2026-11-30 新增：薇洛（薇拉的长姐 / 门厅守门人）。
  // 19:3x 用户报障：「脸太亮看不清，而且为什么穿骑士服，应该穿公主服」。
  // 上一版写的是守门人的长氅 + 肩甲 + 立地长枪 + 一句 no gown, no dress —— 全错。
  // 这一版：公主服（象牙白 + 旧金绣 + 高领 + 长袖 + 落地长裙，裙摆脏且磨破，符合她被钉在塔里的处境），
  // 只留一枚旧银冠当身份记号；武器与甲全删，手交叠在身前。
  // 曝光：写死 balanced soft key light / no blown highlights；上一版「luminous pale skin」
  // 配暖光把整张脸顶成白块，五官全糊。年龄 28 保留，眉眼与薇拉同族。
  // 盘上资产 = 20261601（第一张改对的）；1603 更冷但胸口开了个不该有的口子，弃。
  // 2026-11-30 20:5x 用户二次报障「姐姐的脸还是很亮，小图看不清」。
  // 上一版的处理是在提示词里堆「no blown highlights / no flat white face」——无效。
  // 病根不在曝光，在**构图**：3/4 全身站姿在 84px 的对话框里，脸只有 10px 高，
  // 模型自然把五官简化成一块白；裙子又是大面积米白，整张图没有「脸」这个焦点。
  // 这一版改成**腰以上**、头占上半幅，并把光写成硬侧光（右亮左暗 + 颊下/下颌/颈部三处阴影）：
  // 小图上靠明暗块读五官，不靠细节。构图变化只对这一个角色，其余立绘不动。
  weiluo: 'a 2d anime illustration, visual novel character sprite, of an adult woman of twenty-eight, the elder princess Weiluo, the older sister of princess Vera, '
    + 'waist-up, head and shoulders filling the upper half of the frame, '
    + 'heart-shaped face with a firm tapered jawline and high cheekbones, striking grey-blue eyes, '
    + 'straight fine brows with a thin old scar through her left eyebrow, '
    + 'full lips closed in a hard calm line, '
    + 'flat cel shading with thin clean lineart, no rendering gradients on the skin, '
    + 'two-tone lighting: the right side of her face lit, the left in cool shadow, '
    + 'a hard shadow edge under the cheekbone and along the jaw, '
    + 'large anime eyes with dark lashes, clear defined eyebrows, '
    + 'warm ivory skin, no blown highlights, no flat white face, '
    + 'long pale wheat-blonde hair swept back and falling straight over her left shoulder, '
    + 'a slim tarnished silver circlet on her brow, '
    + 'an ivory and old-gold princess gown with a high collar, gold embroidery at the neckline and cuffs, '
    + 'a deep wine-red fur mantle over one shoulder, '
    + 'standing at the threshold of a dark rusted tower corridor, '
    + 'warm torchlight from the upper right, cold blue shadow on the left, '
    + 'regal, unyielding, protective, not smiling, head lifted, '
    + 'no armour, no breastplate, no weapon, no spear, no sword',
  mowang: 'a tall adult male demon king with a heavy masculine build, broad shoulders and a strong jaw, massive curved horns, rusted armour, '
    + 'cracked iron plates, embers glowing in the cracks, one hand resting on a sword hilt, '
    + 'sorrowful weary posture, deep red ember light',
  yanmo: 'a middle-aged male craftsman with old pale flat scar tissue on one cheek and one forearm, fully healed, no blood, no open wounds, '
    + 'heavy leather apron, '
    + 'soot-black hands, a blacksmith hammer tucked at his belt, warm ember glow from below, '
    + 'weary human face, no horns',
  yan: 'a gaunt male scholar in layered dark robes seated behind a desk, '
    + 'a thick ledger open before him, ink-stained fingers, quill in hand, '
    + 'violet cold light, face half in shadow',
  duo: 'a male bell keeper in a heavy hooded robe, a broken bronze bell clapper in his hands, '
    + 'bronze-coloured pendant, old and quiet face, warm bronze light from one side',
  heng: 'a male stone-cutter in a rough work apron, holding a chisel, '
    + 'stone dust on his shoulders and hair, pale grey skin like carved granite, '
    + 'cold blue light, still and patient expression',
  cheng: 'a male travelling quartermaster merchant behind a wooden stall, '
    + 'leather coat with many pockets, a brass balance scale in one hand, '
    + 'warm lantern light, shrewd friendly smile, coins on the counter',
  // 2026-11-27 新增：国王原先只出现在序章 CG 里，没有锚图 ⇒ 每次重画都是一张新脸。
  // 补一张锚图后，序章第二幕（递绣帕）从这张派生，以后任何国王出镜都认这张脸。
  // 2026-11-28 定妆修订（用户：国王太苍老）：`elderly` + `sixties` + `gaunt` + `grey beard`
  // 四个词叠起来画成八十岁垂危老人。设定里他是「手在抖、只说一句求你」的君主——
  // 是强撑着的中年人。改成 mid-forties，肤色/胡须/体型都跟着改，锚图不更新等于白改。
  king: 'a king in his mid-forties, a strong broad-shouldered build, heavy dark iron crown, '
    + 'thick fur lined robes with an ermine collar over a plain dark tunic, '
    + 'a weathered strong face tight with grief, jaw clenched, tears on his cheeks, '
    + 'short dark hair with grey at the temples, a close trimmed dark beard, '
    + 'deep set tired human eyes, not glowing, '
    + 'holding a small white embroidered handkerchief in one hand, '
    + 'standing in a cold moonlit throne hall',
};

// semi 那档是照女性写的（beauty dish / 淡妆 / editorial beauty），套到男性身上会直接变性。
// 这里登记女性角色，其余一律自动落到 semiM。
const PORTRAIT_FEMALE = new Set(['vera', 'weiluo']);

// 露脸版立绘名单（其余角色继续保持低头/压阴影，别一起改）
const PORTRAIT_FACE = new Set(['vera', 'weiluo', 'hero']);   // hero 2026-12-01：摘兜帽，要走露脸版式（three-quarter body + 年龄负面）

// ---------- 胸像档（2026-12-01）----------
// 用户第三次报障「姐姐的图标还是个斗篷、没有嘴巴」。前两版都在改**画**（压曝光、换姿势），
// 病根其实在**取景**：PORTRAIT_STYLE_CLEAR 的镜头段写着 `three-quarter body from head
// to below the knee`，角色行里写的 `waist-up` 是两条互相打架的指令，模型跟了更长的那条
// ⇒ 出图是 3/4 身站姿。对白槽只有 108px，脸占不到 6%，嘴必然看不见。
// 所以这一档把镜头段整段换掉，并在正/负两侧同时夹死（只说 waist-up 会被忽略：
// `from head to below the knee` 已经成功过一次）。
// 只登记薇洛：薇拉的 3/4 身是用户点名的（过膝白丝必须看得见），不能一起改。
// 「非人物」立绘（2026-12-08 candle=精灵）：character illustration 语汇会把「一团光」
// 强行画成人（hanban/anime/real 三档各试一 seed，全在人和光之间反复）。绕开的办法不是加负面，
// 是**换风格头**——用「插画静物」的语言（同 minion 管线 candle still life 成功过的路数），
// 不给模型任何 character 词汇可攀。
const PORTRAIT_OBJECT = new Set(['candle']);
const OBJECT_STYLE = 'fantasy game asset illustration, a magical object concept art, '
  + 'clean soft rendering with subtle visible brushwork, low saturation palette, '
  + 'strong inner glow, soft ambient light, dark desaturated teal atmospheric background, '
  + 'centered composition, the object fills the frame, no text, no frame, no border';
const OBJECT_NEG = ', 3D render, CGI, octane render, photograph, photorealistic, '
  + 'thick oil paint, heavy impasto, muddy brushwork, '
  + 'text, letters, watermark, signature, logo, ui, frame, border, '
  + 'blurry, jpeg artifacts, oversaturated, cluttered, busy background, '
  + 'a person, a human, a woman, a man, a girl, a boy, a face on a body, '
  + 'human hands, human shoulders, human hair, armor, clothing, fabric, '
  + 'holding the flame, person behind the flame, silhouette of a person, '
  + 'two objects, multiple flames, crowd';
const PORTRAIT_BUST = new Set(['weiluo', 'candle']);   // candle 2026-12-08：精灵也是胸像档——它就是一团光， chest-up 把光体撑满画面，84px 槽里读得清
const BUST_SHOT = 'close-up bust portrait, head and shoulders only, framed from the top of the head '
  + 'to the base of the neck, the face fills the upper two thirds of the frame, ';
const BUST_FACE = 'every feature drawn and readable: open eyes with visible irises and whites, '
  + 'clean drawn eyebrows, a drawn nose with a clear bridge and nostril shadow, '
  + 'closed lips drawn as a clear dark seam with both lips and the shadow under the lower lip visible, ';
const BUST_NEG = ', full body, full figure, whole body, legs, feet, shoes, standing figure, '
  + 'long shot, wide shot, small head, distant figure, tiny face, costume shot, dress only, '
  + 'empty face, faceless, blurred face, cropped head';

// 腰以上档（2026-12-01，老者）：介于「胸像」与「3/4 身」之间——脸要占上半幅（小图读得出年龄），
// 手里那盏灯也得留着（灯就是这个人）。胸像会把灯切掉，3/4 身又把脸缩成 10px。
const PORTRAIT_WAIST = new Set(['candle']);
const WAIST_SHOT = 'waist-up shot, framed from the top of the head down to the hands holding the lamp, '
  + 'the head and face fill the upper half of the frame, ';

// 单个角色的追加负面（正面的年龄/体态写法压不住的时候用）。
// candle 2026-12-08 第十版重写（用户「老人都换成精灵」）：负面整组换成「不许画出人」——
// 模型看到 character portrait 会往「捧着光球的人」画（20261224/25/26 三连实测），
// 必须把 human body / armor / hands / holding 全堵死。
const PT_NEG_EXTRA = {
  // 2026-12-14：主角是鱼市剖鱼的穷小子（见 PORTRAITS.hero 第九版注释），
  // 「成套板甲 / 对称肩甲 / 骑士」这一族必须堵，否则模型一律往佣兵画。
  hero: ', matching plate armour, full plate harness, polished armour, knight armour, paladin, '
    + 'symmetrical pauldrons, ornate armour, heraldry, crest, tabard, cape, cloak, hood, helmet, '
    + 'rich clothing, fine embroidery, silk, gold trim, jewellery, '
    + 'dual wield, two swords, shield on back, '
    // 立绘放大后他最常被挑的两处：脸太白净 / 眼神凶
    + 'clean pristine face, porcelain skin, glowing eyes, angry glare, murderous look, '
    + 'bodybuilder, huge shoulders, thick neck, child, teenager, girlish, feminine face, '
    // 背景必须是塔内的暗石：写「鱼市的脏」会把场景整个搬去鱼市（20261260-63 四张全中）
    + 'fish market, market stall, shop interior, wooden beams, shelves, hanging lantern, '
    + 'busy background, detailed background, daylight, window, crowd, ',
  candle: ', a human person holding the wisp, a person in armor, knight armor, plate armor, '
    + 'human hands, cupped hands, holding anything, human body, human face above the light, '
    + 'a woman behind the light, a man behind the light, long human hair, shoulders of a person, '
    + 'clothing, fabric, cloak, hood, portrait of a person, '
    + 'old man, old woman, elderly person, lantern, brass lamp, oil lamp, '
    + 'worried expression, scary face, horror, creepy, eerie, unsettling, sinister grin, '
    + 'deformed glow, muddy colors, busy detailed background wall in focus, masonry in focus',
};

function post(body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      host: HOST, port: PORT, path: '/prompt', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let out = '';
      res.on('data', (c) => { out += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(out)); } catch (e) { reject(new Error(out)); }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function getJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: HOST, port: PORT, path: p }, (res) => {
      let out = '';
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

// FLUX.2 Klein 工作流（本机 pipeline/tests/workflow_klein_t2i_api.json 的本地版）：
// UnetLoaderGGUF + qwen3-8b 文本编码器 + Flux2Scheduler/SamplerCustomAdvanced。
// 和 SDXL 的差别是「没有内置 latent 放大这一步」——FLUX 在 896×1792 上原生就够细节，
// 再叠一层放大只会把画面往「塑料」推（实测 SDXL 那套 hires 换到 FLUX 上是负收益）。
function buildWorkflow(prompt, neg, w, h, seed, prefix, cfg) {
  const wf = {
    1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: UNET } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: TEXT_ENC, type: 'flux2' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: VAE } },
    4: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: prompt } },
    5: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: neg } },
    6: { class_type: 'EmptyFlux2LatentImage', inputs: { width: w, height: h, batch_size: 1 } },
    7: { class_type: 'Flux2Scheduler', inputs: { steps: STEPS, width: w, height: h } },
    8: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    9: { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg: cfg || CFG } },
    10: { class_type: 'RandomNoise', inputs: { noise_seed: seed, control_after_generate: 'fixed' } },
    11: {
      class_type: 'SamplerCustomAdvanced',
      inputs: { noise: ['10', 0], guider: ['9', 0], sampler: ['8', 0], sigmas: ['7', 0], latent_image: ['6', 0] },
    },
    12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    13: { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: prefix } },
  };
  // LoRA 挂在 UNET 和 CFGGuider 之间；GGUF 底模同样能接（都是 MODEL 类型）
  if (LORA) {
    const i = LORA.lastIndexOf(':');
    const loraName = i > 0 ? LORA.slice(0, i) : LORA;
    const strength = i > 0 ? (Number(LORA.slice(i + 1)) || 0.9) : 0.9;
    wf[14] = { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: loraName, strength_model: strength } };
    wf[9].inputs.model = ['14', 0];
  }
  return wf;
}

async function run(wf, key, seed) {
  const r = await post({ prompt: wf, client_id: 'towermates-cg' });
  if (!r.prompt_id) throw new Error(JSON.stringify(r).slice(0, 400));
  for (let i = 0; i < 300; i++) {
    await sleep(1000);
    const h = await getJson('/history/' + r.prompt_id);
    const item = h[r.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') {
      throw new Error('comfy error: ' + JSON.stringify(item.status).slice(0, 400));
    }
    const outs = item.outputs || {};
    const imgs = outs['13'] && outs['13'].images;
    if (imgs && imgs.length) {
      fs.mkdirSync(OUT, { recursive: true });
      const dest = path.join(OUT, `${key}_${seed}.png`);
      await download(imgs[0].filename, imgs[0].subfolder, dest);
      return dest;
    }
  }
  throw new Error('timeout ' + key);
}

// 画面里必须有人物的场景——这些走 STYLE_FIG / FIG_NEG，不然空镜 STYLE 里那句
// no people 会把人直接删掉（顺序：intro4 本来就靠正文压过了 no people，一并收进来）。
const FIG_SCENES = new Set(['intro1', 'intro2', 'intro3', 'intro4']);

// 单场景补充负向：只堵「这一张最容易画错的东西」，不动通用表（改了会波及另外几幕）。
// intro1 上一版 prompt 写 frozen and watching，模型照字面画了一排站军姿的卫兵；
// 魔王在设定里没有翅膀（他是锁里的工匠，不是有翼恶魔），「飞」靠的是黑烟与魔法。
const SCENE_NEG = {
  // 2026-12-13：intro4 的城门族。12-04 只改了正文、负向留空 ⇒ 模型照样出一座带雉堞的城门楼，
  // 塔缩在门后面。这一族必须整片堵死（含「门楼/拱券/吊桥/护城河/城墙」），
  // 再把「斗篷/兜帽/背盾」堵掉——与 `PORTRAITS.hero` 的「裸头、敞肩、无披风」对齐，
  // 否则第一幕进塔的人穿着斗篷、进去之后立绘没有，人物一致性直接断。
  // 顺带堵 close-up / portrait：这一幕的信息量在「人有多小、塔有多高」，拉近就没塔了。
  intro4: ', city wall, castle wall, fortress wall, rampart, parapet, curtain wall, '
    + 'gatehouse, gate tower, barbican, keep, castle gate, double doors, giant doors, wooden gates, '
    + 'battlements, crenellations, machicolations, archway, stone arch, arched gateway, '
    + 'portcullis, drawbridge, moat, courtyard, banner, pennant, flags, '
    + 'hood, hooded, hood up, pointed hood, cloak, cape, long cloak, flowing cape, '
    + 'shield, round shield, shield on back, large shield, backpack, helmet, face mask, '
    + 'crowd, crowd of people, multiple figures, two people, second person, extra person, soldiers, army, '
    + 'face visible, looking at camera, frontal view, three-quarter view, portrait, close-up, '
    + 'giant door, cathedral doors, entrance hall, interior, '
    // 序章第四幕的旁白是「**天没亮**，我…一个人推开了塔门」——
    // 12-13 第一版出了个粉蓝黎明 + 满天天光，比文案亮一个时辰；天空那一片还占六成面积，
    // 直接把整张顶到 meanL 41.7（cg-post 的压暗系数被 0.30 下限卡住，压不下来）。
    // 光柱也一并堵：那是「照亮主角」的语法，这一幕的光只该从门里出来。
    + 'sunlight, sunrise, bright sky, daylight, golden hour, sun, sunbeams, god rays, light shafts from sky, '
    + 'photorealistic, painted in a soft focus, '
    // 2026-12-13 第四版：身形的「怪」是比例问题，不是遮挡问题。这一族堵的是
    // 「倒三角身形」与「Q 版小人」——模型在远景小人上默认滑向这两头。
    + 'spikes, shoulder spikes, spiked pauldrons, spiked armor, oversized armor, bulky armor, '
    + 'exaggerated shoulders, huge shoulders, wide silhouette, bodybuilder, huge muscles, '
    + 'thick arms, thin legs, skinny legs, stick legs, bandy legs, elongated arms, floating arms, '
    + 'chibi, big head, tiny body, doll proportions, short legs, dwarf proportions, '
    // 2026-12-13：抽 27/29/30 三张都出了**两个小人**（门内一个发光的、台阶上一个）——
    // 「one lone young man」压不住 `doorway with warm glow`，模型把光里又补了一个人形。
    + 'figure inside the doorway, silhouette in the doorway, person in the light, glowing figure, '
    + 'two figures, second person, reflection, shadow person, ',
  // 2026-11-30：intro2 / intro3 改成静物（悬赏木牌 / 桌面），必须把「人」堵回去——
  // 这两幕挂在 FIG_SCENES 里（走 ANIME_SCENE_NEG，那份负向为了能画人物把 people 摘掉了），
  // 不补这一句，FLUX 很容易给一张空桌添一个坐着的人、或一只搭在纸上的手。
  intro2: ', people, person, figure, crowd, soldiers, hands, '
    + 'sky, clouds, stars, moon, rooftops, street scene, market street, '
    // 2026-12-04：帕子角上那两个黑圆球——把「封印 / 铆钉 / 纽扣」这一族整片堵掉
    + 'wax seal, black seal, round seal, medallion, badge, metal stud, rivet, button, knob, '
    // 2026-12-04：左侧旧告示被画上了清晰的英文「BOUNTY」——缩到 860 宽后仍可读，很出戏
    + 'readable text, large lettering, headline, printed text, english words, poster title, '
    + 'the word bounty, lettering on paper, words on parchment, title banner, ',
  intro3: ', people, person, figure, hands, arms, fingers, sitting person, '
    // 2026-11-30 第一版实测：告示被画成大字标题（BONT BONT）＋满纸可读伪文字；
    // 帕子绣成彩色花草、铺了半张桌（读成桌布）；陶钵画成一满碗粥（读成宵夜，不卑微）。
    // 三处都往负向里堵：字不许成句、帕不许带花样、碗不许是满的；窗外光也不许进来。
    + 'readable text, large lettering, headline, paragraph, floral embroidery, colourful embroidery, '
    + 'lace, tablecloth, napkin, full bowl, soup, cooked food, meat, '
    + 'window, window frame, light shaft, sunbeam, sun rays, light beam, daylight, moonlight, ',
  intro1: ', wings, feathered wings, bat wings, soldiers standing at attention, straight rigid posture, '
    // 2026-12-04 用户报「两个人的手变得奇形怪状」：接触类构图统一堵死
    + 'holding hands, gripping, grasping, interlocked fingers, merged hands, deformed hands, '
    + 'extra fingers, missing fingers, fused arms, two hands touching, '
    + 'calm onlookers, smiling, applauding, standing still, queue, parade formation, '
    // 2026-11-29 实测：三人以上的画面里 FLUX 会把公主复制成两个（1300 号就是双胞胎公主）。
    // 「one young woman」压不住，必须把复制体写进负向。
    + 'two women, two princesses, duplicated person, twin, clone, mirror image, '
    + 'flat chest, childlike body, petite, slim girlish figure, '
    + 'visible face on the armoured demon, mouth, teeth, glowing grin, skull face, open maw, '
    // 2026-11-29 实测：写「抓手腕」但模型把两只手画在半空各举各的（1307/1309 都有 30–60px 空隙）。
    // 「抓」这件事要靠接触面积证明，所以把「有缝隙/各伸各的」直接写进负向。
    + 'hands apart, disconnected hands, no contact, reaching toward each other, floating separate',
};

// 画风开关：默认沿用原暗调；命令行带 --soft 走柔和版（先出样张验收，别一次重跑 33 张）
const SOFT = process.argv.includes('--soft');
let warnedArt = false; // --art 对场景无效这件事只提示一次，别在 all 里刷 20 行

async function genScene(key, seed) {
  const text = SCENES[key];
  if (!text) throw new Error('unknown scene ' + key);
  const fig = FIG_SCENES.has(key);
  // --art 只挑立绘的风格表（ART_STYLES 只在 genPortrait 里被读）。场景带了这个参数时
  // 必须出声，否则「我加了 --art=anime 怎么没变」会被误判成模型不听话。
  if (ART && !warnedArt) {
    warnedArt = true;
    console.log('! --art=' + ART + ' 只作用于立绘：场景仍用 STYLE/STYLE_SOFT（本批画风来自 LoRA '
      + (LORA || '（未挂）') + '）');
  }
  return run(
    buildWorkflow(`${styleFor(fig, SOFT)}, ${text}`, negFor(fig, SOFT) + (SCENE_NEG[key] || ''), SCENE_W, SCENE_H, seed, 'tm_' + key),
    key + (SOFT ? '_soft' : ''), seed,
  );
}

async function genPortrait(key, seed) {
  const text = PORTRAITS[key];
  if (!text) throw new Error('unknown portrait ' + key);
  const clear = PORTRAIT_FACE.has(key);
  // 露脸版额外堵「老/苦/脏」这几组——实测 22 岁的写法压不住写实油画底模往 30+ 走；
  // 但堵太狠会滑到少女（20261132 就是），所以同时要堵「幼」。
  const ageNeg = clear
    ? ', gaunt, sunken cheeks, nasolabial folds, deep wrinkles, aged, middle-aged, old woman, '
      + 'grey hair, white hair, heavy blush, red cheeks, stern frown, tired eyes, '
      + 'childish, girlish, baby face, adolescent, smiling broadly, grinning'
    : '';
  let neg = NEG.replace('people, person, character, human, figure, face, hands, ', '')
    + ', full body, wide shot, busy background, extra limbs, deformed hands, distorted face, '
    // 年龄兜底：hero 曾经被画成十二三岁，这里直接把人脸相关的词堵死
    + 'child, teenager, underage, loli, '
    // 「漂亮」的反面不是丑，是塑料：这两组词是把 AI 脸拉回真人质感的关键
    + 'missing mouth, no lips, mouthless, blank lower face, '
      + 'plastic skin, airbrushed, doll-like, over-smoothed, waxy, heavy makeup'
    + ageNeg;
  if (SOFT) neg += SOFT_EXTRA_NEG;

  // 画风档位（--art=）：单独一套基座负面。
  // 注意不能沿用 NEG——NEG 里写着 illustration / painting / cartoon，对「插画/CG」档是自相矛盾的，
  // 会一边要求画风一边把它堵掉，最后只能出成不伦不类的照片。
  if (PORTRAIT_OBJECT.has(key)) {
    // 非人物立绘：专用风格头（见 PORTRAIT_OBJECT 注释），不吃 --art 的人物语汇
    return run(
      buildWorkflow(`${OBJECT_STYLE}, ${text}`, OBJECT_NEG + (PT_NEG_EXTRA[key] || ''), PORTRAIT_W, PORTRAIT_H, seed, 'tm_pt_' + key, 3.0),
      'portrait_' + key, seed,
    );
  }
  if (ART && ART_STYLES[ART]) {
    // --art=semi 是女性档；男性角色自动落到 semiM，否则会被 beauty 语法画成女人
    const artKey = (ART === 'semi' && !PORTRAIT_FEMALE.has(key)) ? 'semiM' : ART;
    const a = ART_STYLES[artKey];
    // 胸像档优先于「露脸版的 3/4 身」：这一档就是来取代那个构图的（见 PORTRAIT_BUST 注释）
    const bust = PORTRAIT_BUST.has(key);
    const waist = PORTRAIT_WAIST.has(key);
    const shot = bust ? BUST_SHOT : waist ? WAIST_SHOT : (clear ? 'three-quarter body, from head to mid-thigh' : 'half body');
    // anime 档的负面里有一组「female, woman, girl...」是给男性角色防变性的；
    // 画女性角色时必须摘掉，否则提示词和负面互相打架（2026-11-30 薇洛实测）。
    const styleNeg = (ART === 'anime' && PORTRAIT_FEMALE.has(key))
      ? a.neg.replace('female, woman, girl, feminine face, long eyelashes, lipstick, makeup, ', '')
      : a.neg;
    const artNeg = 'text, letters, numbers, watermark, signature, logo, ui, hud, frame, border, '
      + 'blurry, jpeg artifacts, oversaturated, cluttered, busy background, '
      + 'two people, multiple people, another person, crowd, second figure, '
      + 'extra limbs, deformed hands, distorted face, child, teenager, underage, '
      + 'missing mouth, no lips, mouthless, blank lower face, '
      + 'plastic skin, airbrushed, doll-like, over-smoothed, waxy, heavy makeup'
      + (clear ? ageNeg : '')
      + (PT_NEG_EXTRA[key] || '')
      + (bust ? BUST_NEG : '')
      + styleNeg;
    return run(
      buildWorkflow(`${a.style}, ${shot}, ${bust ? BUST_FACE : ''}${text}`, artNeg, PORTRAIT_W, PORTRAIT_H, seed, 'tm_pt_' + key, a.cfg),
      'portrait_' + key + '_' + artKey, seed,
    );
  }
  const style = SOFT
    ? (clear ? PORTRAIT_STYLE_CLEAR_SOFT : PORTRAIT_STYLE_SOFT)
    : (clear ? PORTRAIT_STYLE_CLEAR : PORTRAIT_STYLE);
  // 非 --art 路径：镜头段在 PORTRAIT_STYLE_CLEAR 里，胸像档要把它整段换掉（不能只加一句）
  const bust2 = PORTRAIT_BUST.has(key);
  const waist2 = PORTRAIT_WAIST.has(key);
  const style2 = bust2
    ? style.replace('three-quarter body from head to below the knee', 'bust portrait, head and shoulders')
    : waist2
      ? style.replace('three-quarter body from head to below the knee', 'waist-up, hands and lamp in frame')
      : style;
  return run(
    buildWorkflow(`${style2}, ${bust2 ? BUST_FACE : ''}${waist2 ? WAIST_SHOT : ''}${text}`,
      neg + (PT_NEG_EXTRA[key] || '') + (bust2 ? BUST_NEG : ''), PORTRAIT_W, PORTRAIT_H, seed, 'tm_pt_' + key),
    'portrait_' + key + (SOFT ? '_soft' : ''), seed,
  );
}

if (require.main !== module) {
  module.exports = { SCENES, PORTRAITS, STYLE, NEG, PORTRAIT_STYLE, UNET, TEXT_ENC, VAE, STEPS, CFG, SCENE_W, SCENE_H, ART_STYLES, BATCH };
} else (async () => {
  const arg = process.argv[2];
  if (!arg) {
    console.log('usage: node tools/cg-gen.js <scene|all|portrait:name,...|portrait:all> [seed] [--soft]');
    console.log('       --soft = 柔和版画风（默认仍走原来的暗调）');
    console.log('       --art=<' + Object.keys(ART_STYLES).join('|') + '> = 立绘风格表（**不含场景**）');
    console.log('       --lora=<文件名>[:强度] = 全批挂 LoRA（场景与立绘同一条工作流）');
    console.log('scenes:', Object.keys(SCENES).join(' '));
    console.log('portraits:', Object.keys(PORTRAITS).join(' '));
    return;
  }
  const seed = Number(process.argv[3]) || 20261126;
  const jobs = [];
  for (const tok of arg.split(',')) {
    if (tok === 'all') Object.keys(SCENES).forEach((k) => jobs.push(['scene', k]));
    else if (tok === 'portrait:all') Object.keys(PORTRAITS).forEach((k) => jobs.push(['pt', k]));
    else if (tok.startsWith('portrait:')) jobs.push(['pt', tok.slice(9)]);
    else jobs.push(['scene', tok]);
  }
  for (const [kind, k] of jobs) {
    const t = Date.now();
    try {
      const p = kind === 'pt' ? await genPortrait(k, seed) : await genScene(k, seed);
      console.log(`✓ ${kind === 'pt' ? 'portrait:' : ''}${k} ${((Date.now() - t) / 1000).toFixed(1)}s → ${p}`);
    } catch (e) {
      console.log(`✗ ${k} ${e.message}`);
    }
  }
})();
