// 生成音效音色（WAV），供小游戏用 InnerAudioContext 播。
//
// 为什么：H5 的音效是 WebAudio 现场合成的振荡器（方波/正弦 + 指数包络），小游戏里没有 WebAudio，
// NullAudioContext 是静音的。这里把「音色」预渲染成几个基频文件，播放时用 playbackRate
// 乘到目标频率上——六七个文件就能覆盖 100–1600Hz 的全部音效，比逐条烘 19 个音小得多。
//
// 用法：node tools/wxgame-audio.js   → wechat/wxgame/assets/audio/{sine,square}-{220,440,880}.wav
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'wechat/wxgame/assets/audio');
const RATE = 22050;
const DUR = 0.28;        // 复音基色；实际时长由播放端 stop 控制（这里给够尾巴）
const BITS = 16;

function pcm(kind, freq) {
  const n = Math.floor(RATE * DUR);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const ph = 2 * Math.PI * freq * t;
    let v;
    if (kind === 'square') {
      // 方波但带一点三角混合：纯方波在手机喇叭上太刺
      v = Math.sign(Math.sin(ph)) * 0.7 + Math.sin(ph) * 0.3;
    } else {
      v = Math.sin(ph);
    }
    // 指数衰减包络：8ms 起音、之后按强度衰减，避免咔哒声
    const env = Math.min(1, t / 0.008) * Math.exp(-t * 6);
    const s = Math.max(-1, Math.min(1, v * env * 0.9));
    data.writeInt16LE((s * 32767) | 0, i * 2);
  }
  return data;
}

function wav(kind, freq) {
  const data = pcm(kind, freq);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);            // PCM
  header.writeUInt16LE(1, 22);            // mono
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);     // byte rate
  header.writeUInt16LE(2, 32);            // block align
  header.writeUInt16LE(BITS, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

fs.mkdirSync(OUT, { recursive: true });
let total = 0;
for (const kind of ['sine', 'square']) {
  for (const f of [220, 440, 880]) {
    const buf = wav(kind, f);
    fs.writeFileSync(path.join(OUT, kind + '-' + f + '.wav'), buf);
    total += buf.length;
  }
}
console.log('[audio]', 6, '个音色', (total / 1024).toFixed(0) + 'KB ->', path.relative(ROOT, OUT));
