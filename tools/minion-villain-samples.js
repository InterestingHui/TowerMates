// 坏蛋造型样板（2026-12-08）：用户嫌当前小怪「虫子老鼠、不帅、不像坏蛋」，
// 要用经典魔塔那种骷髅/恶魔/石像鬼。画风沿用已定版赛璐璐（minion-vector.js 的 styleFor），
// 只换主体句。三只样板：骷髅兵 / 恶魔 / 黑甲骑士。
// 用法：node tools/minion-villain-samples.js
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
const W = 896, H = 896, STEPS = 24, SEED = 20261210;

// 从已定版管线取 styleFor/NEG，保证画风一字不差
const src = fs.readFileSync(path.join(__dirname, 'minion-vector.js'), 'utf8');
const sandbox = { module: { exports: {} }, exports: {}, require, console, __dirname, process };
const vm = require('vm');
vm.createContext(sandbox);
vm.runInContext(src.slice(0, src.indexOf('(async () => {'))
  + '\nglobalThis.__MV = { FAMILY, styleFor, NEG };', sandbox);
const { FAMILY, styleFor, NEG } = sandbox.__MV;

const VILLAINS = {
  skeleton: ['亡', 'a menacing skeleton warrior, cracked bone skull with glowing red eye sockets, '
    + 'a jagged iron sword raised in one bony hand, a chipped round shield in the other, '
    + 'a torn dark cape, aggressive forward stance, evil grin with sharp teeth, '
    + 'clearly a villain, not a friendly creature'],
  demon: ['异', 'a horned red demon, two curved black horns, leathery bat wings spread wide, '
    + 'sharp clawed hands, a spiked tail curling up, a sinister fanged grin, '
    + 'dark ember eyes, menacing stance, clearly a villain'],
  knight: ['构', 'a sinister black armoured knight, full plate armour with a closed visor, '
    + 'a glowing red slit for eyes, one heavy spiked mace held high, a tattered black plume, '
    + 'broad shoulders, threatening stance, clearly a villain'],
};

function post(body) { return new Promise((res, rej) => {
  const d = JSON.stringify(body);
  const q = http.request({ host: HOST, port: PORT, path: '/prompt', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) } }, (r) => {
    let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(new Error(b.slice(0, 300))); } });
  });
  q.on('error', rej); q.write(d); q.end();
}); }
function get(p) { return new Promise((res, rej) => { http.get({ host: HOST, port: PORT, path: p }, (r) => {
  let b = ''; r.on('data', (c) => b += c); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(new Error(b.slice(0, 300))); } });
}).on('error', rej); }); }
function dl(fn, sub, dest) { return new Promise((res, rej) => { http.get({ host: HOST, port: PORT,
  path: `/view?filename=${encodeURIComponent(fn)}&subfolder=${encodeURIComponent(sub || '')}&type=output` }, (r) => {
  const f = fs.createWriteStream(dest); r.pipe(f); f.on('finish', () => f.close(() => res(dest))); f.on('error', rej);
}).on('error', rej); }); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function wf(prompt, neg) { return {
  1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: UNET } },
  2: { class_type: 'CLIPLoader', inputs: { clip_name: TEXT_ENC, type: 'flux2' } },
  3: { class_type: 'VAELoader', inputs: { vae_name: VAE } },
  4: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: prompt } },
  5: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: neg } },
  6: { class_type: 'EmptyFlux2LatentImage', inputs: { width: W, height: H, batch_size: 1 } },
  7: { class_type: 'Flux2Scheduler', inputs: { steps: STEPS, width: W, height: H } },
  8: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
  9: { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg: 4.5 } },
  10: { class_type: 'RandomNoise', inputs: { noise_seed: SEED, control_after_generate: 'fixed' } },
  11: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['10', 0], guider: ['9', 0], sampler: ['8', 0], sigmas: ['7', 0], latent_image: ['6', 0] } },
  12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
  13: { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: 'villain' } },
}; }

async function gen(key, row) {
  const dest = path.join(OUT, `villain_${key}_${SEED}.png`);
  if (fs.existsSync(dest)) { console.log('复用', key); return; }
  const [fam, body] = row;
  const prompt = styleFor(FAMILY[fam], 'magenta') + ', ' + body
    + ', solid flat pure magenta background (#FF00FF), the character must not contain any magenta, '
    + 'centered single creature, full body inside the frame, no text, no frame, no border, no environment, no ground shadow';
  const t0 = Date.now();
  const r = await post({ prompt: wf(prompt, NEG), client_id: 'tm-villain-samples' });
  if (!r.prompt_id) throw new Error(JSON.stringify(r).slice(0, 300));
  for (let i = 0; i < 400; i++) {
    await sleep(1000);
    const h = await get('/history/' + r.prompt_id); const item = h[r.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') throw new Error('comfy: ' + JSON.stringify(item.status.messages).slice(-300));
    const ims = (item.outputs || {})['13'] && item.outputs['13'].images;
    if (ims && ims.length) { await dl(ims[0].filename, ims[0].subfolder, dest); console.log('✓', key, ((Date.now() - t0) / 1000).toFixed(0) + 's'); return; }
  }
  throw new Error('timeout ' + key);
}

(async () => {
  for (const [k, v] of Object.entries(VILLAINS)) await gen(k, v);
  const py = String.raw`
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
src, out, seed = sys.argv[1], sys.argv[2], sys.argv[3]
keys=[('skeleton','骷髅战士'),('demon','红角恶魔'),('knight','黑甲骑士')]
W,H=260,340
c=Image.new('RGB',(W*3,H),(10,13,21)); d=ImageDraw.Draw(c)
try: font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',15); small=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',11)
except: font=small=ImageFont.load_default()
for i,(k,label) in enumerate(keys):
    im=Image.open(os.path.join(src,'villain_%s_%s.png'%(k,seed))).convert('RGB')
    a=np.asarray(im).astype(float)
    bg=np.median(np.concatenate([a[:36,:36].reshape(-1,3),a[:36,-36:].reshape(-1,3),a[-36:,:36].reshape(-1,3),a[-36:,-36:].reshape(-1,3)]),axis=0)
    dist=np.sqrt(((a-bg)**2).sum(axis=2)); alpha=np.clip((dist-55)/55,0,1)
    fg=np.clip((a-(1-alpha[...,None])*bg)/np.maximum(alpha[...,None],.1),0,255)
    rgba=Image.fromarray(np.dstack([fg,alpha*255]).astype('uint8'),'RGBA')
    al=alpha>.35; ys,xs=np.where(al); side=max(xs.max()-xs.min(),ys.max()-ys.min()); pad=int(side*.07)
    cx,cy=(xs.min()+xs.max())//2,(ys.min()+ys.max())//2; half=side//2+pad
    rgba=rgba.crop((max(0,cx-half),max(0,cy-half),min(rgba.width,cx+half),min(rgba.height,cy+half)))
    big=rgba.resize((150,150),Image.LANCZOS); c.paste(big,(i*W+(W-150)//2,30),big)
    for bx in range(3):
        for by in range(3): d.rectangle([i*W+(W-99)//2+bx*33,196+by*33,i*W+(W-99)//2+bx*33+32,196+by*33+32],fill=(28,36,50))
    sm=rgba.resize((33,33),Image.LANCZOS); c.paste(sm,(i*W+(W-99)//2+33,196+33),sm)
    d.text((i*W+8,6),label,font=font,fill=(232,196,106))
    d.text((i*W+(W-150)//2,28+155),'96px 放大',font=small,fill=(154,165,184))
    d.text((i*W+(W-99)//2-30,182),'33px 棋盘实景',font=small,fill=(154,165,184))
c.save(out); print('对照图:',out)
`;
  const outPng = path.join(ROOT, '.workbuddy', 'villain-samples.png');
  execFileSync('py', ['-c', py, OUT, outPng, String(SEED)], { cwd: ROOT, stdio: 'inherit' });
})();
