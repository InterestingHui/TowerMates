// tools/make-apk-assets.js
// 生成 APK 的图标源图（resources/icon.png）。
// 画什么：一座三层带垛口的塔 + 塔尖一点余烬，配色与游戏标题页同族（暗底 + 烬橙）。
// 为什么不用 Capacitor 默认图标：那是一个白色闪电，上 TapTap 等于没做品牌。
// 用法：node tools/make-apk-assets.js  然后 npx capacitor-assets generate --android ...
const fs = require('fs');
const path = require('path');

let sharp;
try { sharp = require('sharp'); }
catch (e) { console.error('需要 sharp：npm i -D sharp'); process.exit(1); }

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'resources');
fs.mkdirSync(OUT, { recursive: true });

// 透明底 + 主体占 ~70%：自适应图标会被裁成圆形/方形/水滴，留够安全区
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="stone" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%"  stop-color="#ffd79b"/>
      <stop offset="45%" stop-color="#e8963f"/>
      <stop offset="100%" stop-color="#a94a17"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%"   stop-color="#ff9a3c" stop-opacity="0.55"/>
      <stop offset="60%"  stop-color="#e0722a" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#e0722a" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="ember" cx="45%" cy="40%" r="60%">
      <stop offset="0%"   stop-color="#fff3d0"/>
      <stop offset="45%"  stop-color="#ffb75e"/>
      <stop offset="100%" stop-color="#d9551a"/>
    </radialGradient>
  </defs>

  <!-- 塔背后的余温 -->
  <circle cx="512" cy="540" r="330" fill="url(#glow)"/>

  <!-- 整组居中并缩到 90%：自适应图标会被裁成圆形/水滴，
       内容半径必须落在 66% 安全圈内（这里算下来 316 < 338） -->
  <g transform="translate(512,512) scale(0.9) translate(-512,-572)">

  <!-- 塔身三层，自下而上收窄 -->
  <rect x="300" y="726" width="424" height="126" rx="10" fill="url(#stone)"/>
  <rect x="360" y="574" width="304" height="152" rx="8"  fill="url(#stone)"/>
  <rect x="418" y="432" width="188" height="142" rx="6"  fill="url(#stone)"/>

  <!-- 顶层垛口 -->
  <rect x="418" y="386" width="46" height="46" rx="4" fill="url(#stone)"/>
  <rect x="489" y="386" width="46" height="46" rx="4" fill="url(#stone)"/>
  <rect x="560" y="386" width="46" height="46" rx="4" fill="url(#stone)"/>

  <!-- 门与窗：挖成底色，远看是三个暗块，近看才是门 -->
  <path d="M478 852 v-56 a34 34 0 0 1 68 0 v56 z" fill="#0b0d14"/>
  <rect x="430" y="620" width="34" height="52" rx="8" fill="#0b0d14"/>
  <rect x="560" y="620" width="34" height="52" rx="8" fill="#0b0d14"/>

  <!-- 塔尖那点余烬：整座塔只有这一处是亮的 -->
  <circle cx="512" cy="316" r="24" fill="url(#ember)"/>
  <circle cx="512" cy="316" r="46" fill="url(#glow)" opacity="0.7"/>
  </g>
</svg>`;

(async () => {
  // --flatten：capacitor-assets 生成的旧版图标（API 26 以下用的 mipmap-*/ic_launcher.png）
  // 是透明底的，装在没有自适应图标的老机器上就是一坨浮在壁纸上的塔。
  // 这个模式把它们压到游戏底色上，跑在 assets generate 之后。
  if (process.argv.includes('--flatten')) {
    const res = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
    if (!fs.existsSync(res)) { console.error('找不到 android res 目录'); process.exit(1); }
    const dirs = fs.readdirSync(res).filter((d) => /^mipmap-/.test(d) && !/anydpi/.test(d));
    let n = 0;
    for (const d of dirs) {
      for (const name of ['ic_launcher.png', 'ic_launcher_round.png']) {
        const file = path.join(res, d, name);
        if (!fs.existsSync(file)) continue;
        const buf = fs.readFileSync(file);
        const meta = await sharp(buf).metadata();
        const flat = await sharp({
          create: { width: meta.width, height: meta.height, channels: 4, background: '#07090f' }
        }).composite([{ input: buf }]).png().toBuffer();
        fs.writeFileSync(file, flat);
        n++;
      }
    }
    console.log('[make-apk-assets] ✓ 旧版图标压底色：', n, '个文件');
    return;
  }

  const icon = path.join(OUT, 'icon.png');
  await sharp(Buffer.from(svg)).resize(1024, 1024).png().toFile(icon);
  const st = fs.statSync(icon);
  console.log('[make-apk-assets] ✓', icon, (st.size / 1024).toFixed(1) + ' KB');
  console.log('  下一步：npx capacitor-assets generate --android --assetPath resources \\');
  console.log("          --iconBackgroundColor '#07090f' --splashBackgroundColor '#07090f'");
})();
