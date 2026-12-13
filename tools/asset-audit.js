#!/usr/bin/env node
// 立绘 / CG 资产三方核对（2026-12-13 12:1x 自动轮 加练 美术焦点A 固化）
//
// 为什么要有这一把：图与代码的对应关系此前只靠人眼数。换过三次画风、删过一次像素管线，
// 每次都有「引用了但文件不在」或「文件在但没人引用」的残骸（cg1/cg2 孤儿就是这么来的）。
// 这里把三件事一次量完：
//   ① 引用 → 文件：代码里出现的每条头像/CG 路径，磁盘上必须有
//   ② 文件 → 引用：磁盘上的每张图，代码里必须有人用（孤儿＝白进包）
//   ③ 尺寸统一：立绘一律 768×960、CG 一律 860×1800（对白槽 149px / CG 全屏按这两套取景裁的，
//      混进第二种尺寸就会在某一屏被拉伸或切头——「小图看不清脸」先怀疑取景）
//
// 用法：
//   node tools/asset-audit.js            # 核对仓库现役资产
//   node tools/asset-audit.js --json     # 机器可读
//   node tools/asset-audit.js --self-test # 变异自检：合成一份「缺文件+孤儿+错尺寸」，三处必须全红
//
// 退出码：0 全绿 / 1 有红 / 2 自检未按预期

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORTRAIT_DIR = 'assets/portraits';
const CG_DIR = 'assets/cg';

// 立绘按中文名取（portraits.js 的 IMG 表），CG 按 `cg/<id>.webp` 取。
// 扫描面：js/*.js 全量 + index.html（其余 HTML 是量具不是运行时）。
const SCAN_FILES = [
  'index.html',
  ...fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f),
];

function readTexts(root) {
  const out = [];
  for (const rel of SCAN_FILES) {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) continue;
    out.push({ rel, text: fs.readFileSync(p, 'utf8') });
  }
  return out;
}

// 从源码里抽引用：
// - 静态路径：assets/portraits/x.webp / cg/x.webp
// - portraits.js 的 IMG 表：中文名 → <file>，这条是「位图立绘必须按中文名取」的唯一映射
// - 动态拼接：'assets/portraits/' + f + '.webp'（imgName 来自 IMG）
function refsOf(texts) {
  const portraits = new Set();
  const cg = new Set();
  let imgTable = {};
  for (const { rel, text } of texts) {
    for (const m of text.matchAll(/assets\/portraits\/([A-Za-z0-9_-]+)\.webp/g)) portraits.add(m[1]);
    for (const m of text.matchAll(/(?:^|[^A-Za-z0-9_])cg\/([A-Za-z0-9_-]+)\.webp/g)) cg.add(m[1]);
    if (/js\/portraits\.js$/.test(rel)) {
      // const IMG = { 精灵: 'candle', ... };
      const i = text.indexOf('const IMG = {');
      if (i >= 0) {
        const body = text.slice(i, text.indexOf('};', i));
        for (const m of body.matchAll(/([\u4e00-\u9fa5]+)\s*:\s*'([A-Za-z0-9_-]+)'/g)) {
          imgTable[m[1]] = m[2];
          portraits.add(m[2]);
        }
      }
    }
  }
  return { portraits, cg, imgTable };
}

function listWebp(root, dir) {
  const p = path.join(root, dir);
  if (!fs.existsSync(p)) return [];
  return fs.readdirSync(p).filter((f) => f.endsWith('.webp')).map((f) => f.replace(/\.webp$/, ''));
}

// WebP 头解析：RIFF....WEBP，chunk 在 12..16。VP8X 走 24bit 画布尺寸，VP8 走帧头，VP8L 走 14bit 位打包。
function webpDim(file) {
  const b = fs.readFileSync(file);
  if (b.length < 30 || b.toString('ascii', 0, 4) !== 'RIFF') return null;
  const k = b.toString('ascii', 12, 16);
  if (k === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (k === 'VP8 ') {
    const o = b.indexOf(Buffer.from([0x9d, 0x01, 0x2a]));
    if (o < 0) return null;
    return { w: b.readUInt16LE(o + 3) & 0x3fff, h: b.readUInt16LE(o + 5) & 0x3fff };
  }
  if (k === 'VP8L') {
    const v = b.readUInt32LE(21);
    return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 };
  }
  return null;
}

// 纯函数：给定引用集合与磁盘集合，返回问题清单（自检直接喂合成数据）
function auditSets({ refs, files, dims, expect }) {
  const problems = [];
  for (const r of [...refs].sort()) {
    if (!files.includes(r)) problems.push({ kind: 'missing', id: r, msg: `代码引用了 ${r}，磁盘上没有这张图` });
  }
  for (const f of [...files].sort()) {
    if (!refs.has(f)) problems.push({ kind: 'orphan', id: f, msg: `磁盘上有 ${f}，代码里没有任何引用（白进包）` });
  }
  for (const [f, d] of Object.entries(dims || {})) {
    if (!d) { problems.push({ kind: 'unreadable', id: f, msg: `${f} 读不出尺寸（不是合法 WebP？）` }); continue; }
    if (d.w !== expect.w || d.h !== expect.h) {
      problems.push({ kind: 'size', id: f, msg: `${f} 是 ${d.w}×${d.h}，应统一 ${expect.w}×${expect.h}` });
    }
  }
  return problems;
}

function run(root, opts = {}) {
  const texts = readTexts(root);
  const { portraits, cg, imgTable } = refsOf(texts);

  const pf = listWebp(root, PORTRAIT_DIR);
  const cf = listWebp(root, CG_DIR);
  const pdims = {};
  const cdims = {};
  for (const f of pf) pdims[f] = webpDim(path.join(root, PORTRAIT_DIR, f + '.webp'));
  for (const f of cf) cdims[f] = webpDim(path.join(root, CG_DIR, f + '.webp'));

  const problems = [
    ...auditSets({ refs: portraits, files: pf, dims: pdims, expect: { w: 768, h: 960 } }).map((p) => ({ cat: '立绘', ...p })),
    ...auditSets({ refs: cg, files: cf, dims: cdims, expect: { w: 860, h: 1800 } }).map((p) => ({ cat: 'CG', ...p })),
  ];

  return {
    counts: { 立绘引用: portraits.size, 立绘文件: pf.length, CG引用: cg.size, CG文件: cf.length, 立绘名表: Object.keys(imgTable).length },
    problems,
  };
}

function main() {
  const argv = process.argv.slice(2);

  if (argv.includes('--self-test')) {
    // 三刀变异：缺文件 / 孤儿 / 错尺寸 各一刀，每一刀都必须被量出来
    const refs = new Set(['a', 'ghost']);
    const files = ['a', 'stray'];
    const dims = { a: { w: 768, h: 960 }, stray: { w: 768, h: 900 } };
    const got = auditSets({ refs, files, dims, expect: { w: 768, h: 960 } });
    const kinds = got.map((p) => p.kind).sort().join(',');
    const want = 'missing,orphan,size';
    if (kinds !== want) {
      console.error(`✗ 自检失败：期望 ${want}，实得 ${kinds}`);
      process.exit(2);
    }
    console.log(`✓ 自检：缺文件/孤儿/错尺寸 三刀全红（${got.length} 条）`);
    return;
  }

  const res = run(ROOT);
  if (argv.includes('--json')) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    const c = res.counts;
    console.log(`资产三方核对：立绘 ${c['立绘引用']} 引用 / ${c['立绘文件']} 文件（名表 ${c['立绘名表']} 条）｜CG ${c['CG引用']} 引用 / ${c['CG文件']} 文件`);
    if (!res.problems.length) {
      console.log('结果：干净（无缺图、无孤儿、尺寸统一 立绘 768×960 / CG 860×1800）');
    } else {
      for (const p of res.problems) console.log(`  ✗ [${p.cat}·${p.kind}] ${p.msg}`);
      console.log(`结果：${res.problems.length} 条问题`);
    }
  }
  process.exit(res.problems.length ? 1 : 0);
}

if (require.main === module) main();
module.exports = { auditSets, refsOf, webpDim, run };
