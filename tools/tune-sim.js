// tools/tune-sim.js —— 环境音乐的离线渲染器
// ---------------------------------------------------------------------------
// 用途：玩家报「开局 BGM 像白噪音」，无头环境听不见，但可以把它算出来。
// 本脚本 require 游戏同一份 js/score.js（乐谱唯一源），用与 main.js 等价的
// 包络/音色参数合成 24 秒 PCM，然后：
//   ① 导出 wav（人耳可直接试听，路径默认 tools/out/tune.wav）
//   ② 报客观指标：峰值/RMS（dBFS）、频谱平坦度（白噪≈1，音乐<0.2）、音头密度
//   ③ 导出频谱图 png（横轴时间、纵轴对数频率、亮度=能量）
// 跑法：node tools/tune-sim.js [--out=路径] [--tower=rust] [--floor=1] [--sec=24]
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const SCORE = require('../js/score.js');

// ---- 与 main.js 保持一致的音量口径（改一处要同步，注释已标在 main.js 同处）----
const MIX = {
  master: 1.0,
  bass: 0.176,
  arp: 0.122,
  mel: 0.096,
  pad: 0.051,
};

const argv = {};
process.argv.slice(2).forEach((a) => {
  const m = /^--([^=]+)=?(.*)$/.exec(a);
  if (m) argv[m[1]] = m[2] === '' ? true : m[2];
});
const SR = 44100;
const SEC = Number(argv.sec || 24);
const TOWER = argv.tower || 'rust';
const FLOOR = Number(argv.floor || 1);
const OUT = argv.out || path.join(__dirname, 'out', 'tune.wav');

const tune = SCORE.forFloor({ tower: TOWER, floorNo: FLOOR, floorLen: 5 });
const evs = SCORE.eventsOf(tune);
const loop = SCORE.loopLen(tune);

const N = Math.floor(SR * SEC);
const buf = new Float32Array(N);

// 简单包络：a 秒起音，decay 到 d 秒时已衰减到 1/e
function env(t, dur, a, d) {
  if (t < 0 || t > dur) return 0;
  if (t < a) return t / a;
  const x = (t - a) / Math.max(0.001, d);
  return Math.exp(-2.4 * x);
}

function addTone(start, dur, freq, amp, kind, vel) {
  const i0 = Math.max(0, Math.floor(start * SR));
  const i1 = Math.min(N, Math.floor((start + dur + 0.35) * SR));
  for (let i = i0; i < i1; i++) {
    const t = i / SR - start;
    let s = 0;
    if (kind === 'bass') {
      // triangle：谐波为 1/n²（奇数），小喇叭上比 sine 有实体感、比 saw 干净
      const ph = (t * freq) % 1;
      const tri = 4 * Math.abs(ph - 0.5) - 1;
      s = tri * env(t, dur, 0.008, dur * 0.9);
    } else if (kind === 'arp') {
      const ph = (t * freq) % 1;
      const tri = 4 * Math.abs(ph - 0.5) - 1;
      const ph2 = (t * freq * 2) % 1;
      const tri2 = 4 * Math.abs(ph2 - 0.5) - 1;
      s = tri * env(t, dur, 0.005, dur * 0.65)
        + 0.15 * tri2 * env(t, dur, 0.004, dur * 0.45);
    } else if (kind === 'mel') {
      s = Math.sin(2 * Math.PI * freq * t) * env(t, dur, 0.006, dur * 0.7)
        + 0.2 * Math.sin(2 * Math.PI * freq * 2.76 * t) * env(t, dur, 0.004, dur * 0.35);
    } else if (kind === 'pad') {
      s = Math.sin(2 * Math.PI * freq * t) * env(t, dur, 0.9, dur * 2.2)
        + 0.16 * Math.sin(2 * Math.PI * freq * 2 * t) * env(t, dur, 0.9, dur * 2.0);
    }
    buf[i] += s * amp * (vel == null ? 1 : vel);
  }
}

// 按循环把事件铺满整个时长
for (let base = 0; base < SEC; base += loop) {
  evs.forEach((e) => {
    const at = e.t + base + tune.firstDelay;
    if (at > SEC + 2) return;
    if (e.hit === 'pad') {
      e.semi.forEach((semi) => addTone(at, e.dur, SCORE.hz(tune.key, semi), MIX.pad, 'pad', e.vel));
    } else {
      addTone(at, e.dur, SCORE.hz(tune.key, e.semi), MIX[e.hit] || 0.03, e.hit, e.vel);
    }
  });
}

// master + 软限幅（避免爆音，同时保住动态）
let peak = 0;
for (let i = 0; i < N; i++) {
  const x = buf[i] * MIX.master;
  buf[i] = Math.tanh(x * 1.2) / Math.tanh(1.2);
  const a = Math.abs(buf[i]);
  if (a > peak) peak = a;
}

// ---------- 指标 ----------
let sum = 0;
for (let i = 0; i < N; i++) sum += buf[i] * buf[i];
const rms = Math.sqrt(sum / N);
const db = (x) => (x > 0 ? 20 * Math.log10(x) : -120);

// 频谱平坦度：每 2048 点一帧，几何均值/算术均值；白噪≈1，乐音远小于 1
function fftMag(frame) {
  const n = frame.length;
  const re = Float64Array.from(frame);
  const im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  const mag = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]) / (n / 2);
  return mag;
}

const FFT = 2048;
let flatSum = 0, flatN = 0;
const frames = [];
for (let start = 0; start + FFT <= N; start += FFT) {
  const fr = new Float64Array(FFT);
  for (let i = 0; i < FFT; i++) fr[i] = buf[start + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT));
  const mag = fftMag(fr);
  // 只看 80–4000Hz（人耳/小喇叭都有意义的区间）
  const lo = Math.floor(80 * FFT / SR), hi = Math.ceil(4000 * FFT / SR);
  let logS = 0, linS = 0, cnt = 0;
  for (let i = lo; i < hi; i++) {
    const p = mag[i] * mag[i] + 1e-12;
    logS += Math.log(p); linS += p; cnt++;
  }
  const flat = Math.exp(logS / cnt) / (linS / cnt);
  flatSum += flat; flatN++;
  frames.push(mag);
}
const flatness = flatSum / Math.max(1, flatN);

// 音头密度：40ms 窗、20ms 跳步，能量相对前值涨 1.5 倍以上算一次起音。
// 窗要比最低音的一个周期长（116Hz ≈ 8.6ms），否则低频的波形起伏会被误数成音头。
let onsets = 0, prevE = 0, lastOnset = -1;
const HOP = Math.floor(SR * 0.02);
const WIN = Math.floor(SR * 0.04);
for (let i = 0; i + WIN <= N; i += HOP) {
  let e = 0;
  for (let k = 0; k < WIN; k++) e += buf[i + k] * buf[i + k];
  e /= WIN;
  const tNow = i / SR;
  if (e > 1e-6 && e > prevE * 1.5 && tNow - lastOnset > 0.12) { onsets++; lastOnset = tNow; }
  prevE = Math.max(e, prevE * 0.7);
}

// ---------- 导出 wav ----------
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const wav = Buffer.alloc(44 + N * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + N * 2, 4); wav.write('WAVE', 8);
wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 2, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(N * 2, 40);
for (let i = 0; i < N; i++) {
  const v = Math.max(-1, Math.min(1, buf[i]));
  wav.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
}
fs.writeFileSync(OUT, wav);

// ---------- 频谱图 ----------
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const chunks = [];
  const crcTable = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })();
  const crc = (b) => {
    let c = -1;
    for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td), 0);
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0)),
  ]);
}
const W = 900, H = 360;
const rgb = Buffer.alloc(W * H * 3);
const freqLo = 60, freqHi = 4000;
for (let x = 0; x < W; x++) {
  const fi = Math.floor(x / W * frames.length);
  const mag = frames[Math.min(frames.length - 1, fi)] || frames[0];
  for (let y = 0; y < H; y++) {
    const f = freqHi * Math.pow(freqLo / freqHi, y / H);
    const bin = Math.round(f * FFT / SR);
    const v = Math.min(1, Math.log10(1 + (mag[bin] || 0) * 900) / 1.6);
    const p = (y * W + x) * 3;
    rgb[p] = Math.round(20 + 235 * Math.pow(v, 0.8));
    rgb[p + 1] = Math.round(24 + 200 * Math.pow(v, 1.6));
    rgb[p + 2] = Math.round(38 + 180 * Math.pow(v, 2.2));
  }
}
const specPath = OUT.replace(/\.wav$/, '.png');
fs.writeFileSync(specPath, png(W, H, rgb));

console.log('曲目：' + TOWER + ' · 第 ' + FLOOR + ' 层 · bpm ' + tune.bpm.toFixed(1)
  + ' · 根音 ' + tune.key.toFixed(2) + 'Hz · 小节 ' + tune.bars.length + ' · 循环 ' + loop.toFixed(2) + 's');
console.log('事件 ' + evs.length + ' 个/循环 · 平均 ' + (evs.length / loop).toFixed(2) + ' 音/秒');
console.log('峰值 ' + db(peak).toFixed(1) + 'dBFS · RMS ' + db(rms).toFixed(1) + 'dBFS');
console.log('频谱平坦度 ' + flatness.toFixed(4) + '（白噪≈1.0；乐音通常 <0.15）');
console.log('音头密度 ' + (onsets / SEC).toFixed(2) + ' 次/秒（白噪音≈1–2 且无规律）');
console.log('wav  ' + OUT);
console.log('频谱 ' + specPath);
