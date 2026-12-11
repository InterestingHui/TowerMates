// 把烘焙出来的 screen-*.png 转成 jpg（底图不需要透明），并同步 screen-bake.js 里的路径。
// bake 每次都会输出 PNG（每张 ~350KB × 24 ≈ 8MB），总包会直接顶到微信 20MB 上限。
//
//   node tools/wxgame-shot2jpg.js
const fs = require('fs');
const path = require('path');
const Jimp = require(path.resolve(__dirname, '../wechat/ci/node_modules/jimp'));

const BASE = path.resolve(__dirname, '../wechat/wxgame/pkg');
const BAKE = path.resolve(__dirname, '../wechat/wxgame/screen-bake.js');

(async () => {
  const dirs = fs.readdirSync(BASE).filter((d) => /^ui\d*$/.test(d));
  let bytes0 = 0, bytes1 = 0, n = 0;
  const map = {};
  for (const d of dirs) {
    const dir = path.join(BASE, d);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!/^screen-.*\.png$/.test(f)) continue;
      const src = path.join(dir, f);
      const out = path.join(dir, f.replace(/\.png$/, '.jpg'));
      bytes0 += fs.statSync(src).size;
      const img = await Jimp.read(src);
      await img.quality(88).writeAsync(out);
      bytes1 += fs.statSync(out).size;
      fs.unlinkSync(src);
      map['pkg/' + d + '/' + f] = 'pkg/' + d + '/' + f.replace(/\.png$/, '.jpg');
      n++;
    }
  }
  if (n) {
    let s = fs.readFileSync(BAKE, 'utf8');
    for (const [a, b] of Object.entries(map)) s = s.split(a).join(b);
    fs.writeFileSync(BAKE, s);
  }
  console.log('[shot2jpg]', n, '张', (bytes0 / 1048576).toFixed(2) + 'MB →', (bytes1 / 1048576).toFixed(2) + 'MB');
})();
