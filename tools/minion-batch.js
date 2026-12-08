// 赛璐璐小怪批量生成（2026-12-08）：字符写在代码里，不经 shell（含 * [ ] ` 等 glob/引号字符）。
// 文件名统一用 charCodeAt(0)，Windows 不允许 * 等字符做文件名。
// 用法：node tools/minion-batch.js <seed> [chars 码点逗号串]
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'art-test');
const HOST = '127.0.0.1', PORT = 8188;
const UNET = 'flux-2-klein-9b-Q4_K_M.gguf';
const TEXT_ENC = 'qwen_3_8b_fp8mixed.safetensors';
const VAE = 'flux2-vae.safetensors';
const W = 896, H = 896, STEPS = 24;

// 13 只新怪 + 7 只已有位图重画 + 主角/姊保持同风格（2026-12-08 增 ELDER：第 1 层教学 NPC 换成老者）
const CHARS = ['%', '*', '+', ',', '-', ':', ';', '[', ']', '^', '_', '`', '}',
  'e', 'g', 'i', 'q', 't', 'w', 'z', 'HERO', 'SISTER', 'ELDER'];
const SEED = Number(process.argv[2] || 20261210);
const ONLY = process.argv[3] ? process.argv[3].split(',').map(Number) : null;

// 从 minion-vector.js 抽 M / FAMILY / styleFor / NEG / FIX，避免提示词抄两份
const src = fs.readFileSync(path.join(__dirname, 'minion-vector.js'), 'utf8');
const sandbox = { module: { exports: {} }, exports: {}, require, console, __dirname, process };
// 截断到 IIFE 之前（不要执行生成）
const head = src.slice(0, src.indexOf('(async () => {'));
const vm = require('vm');
vm.createContext(sandbox);
vm.runInContext(head + '\nglobalThis.__MV = { M, FAMILY, styleFor, NEG, FIX };', sandbox);
const { M, FAMILY, styleFor, NEG, FIX } = sandbox.__MV;
// 2026-12-08 用户点名换坏蛋造型：在场 20 只读覆盖表，其余仍走原 M。
const VILLAIN = require('./minion-villain-prompts');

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

async function genOne(ch) {
  const code = ch === 'HERO' ? 'HERO' : ch === 'SISTER' ? 'SISTER' : ch === 'ELDER' ? 'ELDER' : String(ch.charCodeAt(0));
  const dest = path.join(OUT, `minion_vector_${code}_${SEED}.png`);
  if (fs.existsSync(dest)) { console.log('  复用', ch, path.basename(dest)); return true; }
  const row = VILLAIN[ch] || M[ch];
  if (!row) { console.log('! 无提示词', ch); return false; }
  const [fam, body0] = row;
  const body = body0;
  const prompt = styleFor(FAMILY[fam], 'magenta') + ', ' + body
    + ', solid flat pure magenta background (#FF00FF), the character must not contain any magenta, '
    + 'centered single creature, full body inside the frame, no text, no frame, no border, no environment, no ground shadow';
  const t0 = Date.now();
  const r = await post({ prompt: wf(prompt, NEG, SEED, 'mv_' + code, 4.5), client_id: 'tm-minion-batch' });
  if (!r.prompt_id) { console.log('! prompt 拒绝', ch, JSON.stringify(r).slice(0, 160)); return false; }
  for (let i = 0; i < 400; i++) {
    await sleep(1000);
    const h = await getJson('/history/' + r.prompt_id);
    const item = h[r.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') {
      console.log('! comfy 错', ch, JSON.stringify(item.status.messages).slice(-300)); return false;
    }
    const imgs = (item.outputs || {})['13'] && item.outputs['13'].images;
    if (imgs && imgs.length) {
      fs.mkdirSync(OUT, { recursive: true });
      await download(imgs[0].filename, imgs[0].subfolder, dest);
      console.log('✓', ch, code, ((Date.now() - t0) / 1000).toFixed(0) + 's');
      return true;
    }
  }
  console.log('! 超时', ch); return false;
}

(async () => {
  // 参数传字符码点（37='%' 等）；HERO/SISTER 传 -1/-2
  const list = ONLY ? CHARS.filter((ch) => {
    const cp = ch === 'HERO' ? -1 : ch === 'SISTER' ? -2 : ch === 'ELDER' ? -3 : ch.charCodeAt(0);
    return ONLY.includes(cp);
  }) : CHARS;
  let ok = 0, fail = 0;
  for (const ch of list) { (await genOne(ch)) ? ok++ : fail++; }
  console.log(`\n完成：${ok} 成功 / ${fail} 失败`);
})();
