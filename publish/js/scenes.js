// TowerMates · 序章分镜场景（js/scenes.js，零依赖）
// 四幕纯 SVG 程序化画面，跟着 STORY.intro 的四行走：
//   0 abduct 魔王抓走薇拉（塔内王座厅，火盆暖光）
//   1 bounty 城门下的悬赏告示（王城石墙，提灯暖光，帕子是唯一亮白）
//   2 hovel  破屋桌面·第一人称（揭下来的告示 + 白帕 + 缺口的剑 + 豁口的碗，油灯暖光）
//   3 door   天没亮推开塔门（海崖黑塔外观，门缝暖光）
// 风格约束见 assets/style-bibles/TowerMates.md §1/§3.5/§4：
//   剪影优先 / 每屏一个暖光源 / 雾用径向+线性渐变（禁 blur）/ 无位图。
// 2026-11-20 全量重绘（用户裁定旧版「太丑」）——按圣经 §3.5 四层加法施工：
//   ① 形内 4 阶近黑分块（#05070c→#1a2230，硬边不渐变）；
//   ② 轮廓破口/撕边 6–10 处（上部密、腰腹疏、下摆密）；
//   ③ 双色 rim（暖金主、冷蓝补 ≤30%）；④ AO 接触阴影 + 近读彩蛋。
// 角色口径（用户 2026-11-20 拍板）：魔王要威风伶俐、公主漂亮端庄但显得可怜、
//   国王恳求动人、勇者上路的背影要帅气。
// 动画只用 transform/opacity（GPU 合成层），prefers-reduced-motion 下全部静止。
(function () {
  // ---- 共用色板（与圣经 §2 一致） ----
  const INK = '#05070c';    // 最暗剪影（躯干核心）
  const INK2 = '#0a0d14';   // 主形
  const LIT = '#111722';    // 受光面（右上）
  const EDGE = '#1a2230';   // 边缘高光面 / 结构亮一阶
  const WARM = '#e8c46a';   // 亮黄铜
  const WARM_HI = '#ffe6a8'; // 高光金（被照亮的东西）
  const PAL = '#d6dbe6';    // 主文白（绣帕/星）
  const COLD = '#9fb8d8';   // 冷光

  // 每幕一个 <svg viewBox="0 0 430 900">，slice 铺满任意比例。
  // 底部 ~y>700 是对白框区域，只放雾和地面，不放关键内容。

  // ---------- 第一幕：王座厅（抓走） ----------
  // 2026-11-20 重绘 v3：v2 的魔王还是一团黑斑、薇拉是悬空浅块。v3 按 §3.5 施工——
  // 魔王立姿（威风）：弯月双角外扬可读、宽肩披风大轮廓带撕口、单手前伸拎着薇拉（力量感）；
  // 薇拉（漂亮端庄+可怜）：完整小人形——垂发、束腰长裙、裙摆撕边、双手拢在胸前，
  //   被拎离地面（脚尖离地 + 裙摆下垂坠感），发间一圈微光当「王女」的身份符码；
  // 王座压亮一阶当背板，火盆仍是本幕唯一暖光。
  const abduct = `
<svg viewBox="0 0 430 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="scA-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#18202e"/><stop offset=".62" stop-color="#10151f"/><stop offset="1" stop-color="#0a0e15"/>
    </linearGradient>
    <linearGradient id="scA-thr" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#141c2a"/><stop offset="1" stop-color="#0a0e16"/>
    </linearGradient>
    <radialGradient id="scA-glow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="${WARM_HI}" stop-opacity=".55"/><stop offset=".45" stop-color="${WARM}" stop-opacity=".16"/><stop offset="1" stop-color="${WARM}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="scA-vig" cx=".5" cy=".42" r=".75">
      <stop offset=".55" stop-color="#04060a" stop-opacity="0"/><stop offset="1" stop-color="#04060a" stop-opacity=".6"/>
    </radialGradient>
    <linearGradient id="scA-shaft" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${COLD}" stop-opacity=".11"/><stop offset="1" stop-color="${COLD}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g class="sc-zoom">
  <rect width="430" height="900" fill="url(#scA-sky)"/>
  <!-- 高窗与冷光柱（左右两扇，第三扇只露半个——殿堂的进深） -->
  <path d="M56 86 h36 v256 l-18 36 -18 -36 z" fill="#0c1220"/>
  <path d="M63 96 h22 v238 l-11 24 -11 -24 z" fill="url(#scA-shaft)"/>
  <path d="M336 112 h32 v228 l-16 32 -16 -32 z" fill="#0c1220"/>
  <path d="M343 122 h18 v210 l-9 22 -9 -22 z" fill="url(#scA-shaft)"/>
  <path d="M150 60 h26 v180 l-13 26 -13 -26 z" fill="#0b1120"/>
  <!-- 后墙暗层与侧柱 -->
  <rect x="0" y="330" width="430" height="410" fill="#0d1320" opacity=".5"/>
  <rect x="118" y="360" width="14" height="378" fill="#0b101b"/>
  <rect x="300" y="352" width="12" height="386" fill="#0b101b"/>
  <!-- 地面 -->
  <rect x="0" y="738" width="430" height="162" fill="#06080f"/>
  <rect x="0" y="736" width="430" height="3" fill="${EDGE}" opacity=".35"/>
  <!-- 王座：高背 + 三尖中冠 + 双侧尖饰 + 外伸扶手 + 台阶（亮一阶背板，让魔王的黑浮出来） -->
  <path d="M142 738 V338 q0 -16 15 -16 h116 q15 0 15 16 V738 z" fill="url(#scA-thr)"/>
  <path d="M142 338 q0 -16 15 -16 h116 q15 0 15 16" fill="none" stroke="${EDGE}" stroke-width="1.4" opacity=".5"/>
  <path d="M192 322 l23 -32 23 32 z" fill="#10151f"/>
  <path d="M142 338 l10 -26 10 26 z" fill="#10151f"/>
  <path d="M268 338 l10 -26 10 26 z" fill="#10151f"/>
  <rect x="112" y="470" width="42" height="15" rx="6" fill="#0e1420"/>
  <rect x="276" y="470" width="42" height="15" rx="6" fill="#0e1420"/>
  <rect x="117" y="485" width="10" height="253" fill="#0a0e16"/>
  <rect x="303" y="485" width="10" height="253" fill="#0a0e16"/>
  <!-- 王座台阶三级 -->
  <rect x="106" y="712" width="218" height="10" fill="#0b101a"/>
  <rect x="96" y="722" width="238" height="10" fill="#090e17"/>
  <rect x="86" y="732" width="258" height="8" fill="#070b12"/>
  <!-- 魔王 v3（威风）：占格更高的立姿——弯月双角 / 兜帽下亮瞳 / 宽肩披风撕口 / 前伸手拎薇拉 -->
  <g fill="${INK}">
    <!-- 冠饰定稿：与游戏内 Boss 地图标（render.js drawBossFigure）同款「三尖冠」——
         场景/立绘/棋盘三层同一形状基因，不再自创。三尖竖冠+两侧短角刺，威严且绝不误读。 -->
    <path d="M188 262 L192 236 L200 254 L215 222 L230 254 L238 236 L242 262 Z"/>
    <path d="M184 262 q31 -12 62 0 l-2 8 q-29 -10 -58 0 z"/>
    <path d="M176 258 l-10 -22 12 6 z"/>
    <path d="M254 258 l10 -22 -12 6 z"/>
    <!-- 角根环箍 -->
    <path d="M200 258 q15 -8 30 0 l-2 8 q-13 -6 -26 0 z"/>
    <!-- 兜帽头：上圆下宽，比脸大一圈 -->
    <path d="M188 300 q-4 -44 27 -46 q31 2 27 46 l-3 12 h-48 z"/>
    <!-- 躯干+宽肩披风：右肩单侧尖角肩甲（非对称第二锚点） -->
    <path d="M170 348 q10 -34 45 -36 q35 2 45 36 l6 74 q2 52 -4 108 l-6 40 -92 0 -6 -40 q-6 -56 -4 -108 z"/>
    <!-- 右肩甲尖 -->
    <path d="M246 318 l22 -10 -6 26 -18 6 z"/>
    <!-- 披风主体垂到地，侧缘撕口 -->
    <path d="M162 560 q-16 78 -12 178 h130 q4 -100 -12 -178 q-53 -14 -106 0 z"/>
    <!-- 披风下摆撕边（5 个不等长三角缺口） -->
    <path d="M150 738 l12 -26 10 26 z M186 738 l14 -20 12 20 z M226 738 l10 -30 14 30 z M262 738 l8 -18 10 18 z"/>
    <!-- 垂褶近读 -->
    <path d="M186 600 q-6 54 -4 96 M215 592 v112 M244 600 q6 54 4 96" fill="none" stroke="#0e1520" stroke-width="2"/>
  </g>
  <!-- 魔王受光层：右缘 LIT 一阶 + 胸甲分块（4 阶近黑，硬边） -->
  <path d="M258 348 q10 34 8 84 l-4 66 h-10 l4 -66 q2 -50 -6 -80 z" fill="${LIT}"/>
  <path d="M196 360 q19 -10 38 0 l-4 44 q-15 -8 -30 0 z" fill="${LIT}"/>
  <path d="M199 366 q16 -8 32 0 l-3 32 q-13 -6 -26 0 z" fill="${EDGE}" opacity=".8"/>
  <!-- 双色 rim：暖金右缘（主）+ 冷补左下（≤30% 强度） -->
  <path d="M260 350 q9 36 8 86 l-4 62" fill="none" stroke="${WARM}" stroke-width="1.8" opacity=".5"/>
  <path d="M224 252 C232 233 244 221 262 213" fill="none" stroke="${EDGE}" stroke-width="1.2" opacity=".55"/>
  <path d="M164 570 q-14 74 -11 164" fill="none" stroke="${COLD}" stroke-width="1.2" opacity=".16"/>
  <!-- 亮瞳（焦点层，两粒）+ 瞳内白点 -->
  <circle cx="206" cy="282" r="2.1" fill="${WARM_HI}"/>
  <circle cx="224" cy="282" r="2.1" fill="${WARM_HI}"/>
  <circle cx="206.7" cy="281.3" r=".7" fill="#fff" opacity=".8"/>
  <circle cx="224.7" cy="281.3" r=".7" fill="#fff" opacity=".8"/>
  <!-- 薇拉 v3（漂亮端庄 · 可怜）：完整小人形，被拎在魔王左手外侧的空中、脚尖离地。
       剪影世界里「同色叠同色」读不出来，所以她整体走「背光透」的处理：
       身体近黑、四周一圈 PAL 轮廓光（1.2px 实描），发间微光环是王女符码。
       构图上她悬在魔王左臂外（x≈170），与魔王黑披风错位，轮廓光贴着暗天空读得清。 -->
    <!-- 魔王拎着她的那只手：从魔王左肩垂下的手臂 + 收拢的手（抓着薇拉的发/领） -->
    <path d="M176 352 q-10 16 -8 40 q1 10 8 14 l6 -6 q-5 -22 2 -42 z" fill="${INK}"/>
    <path d="M172 404 q8 -6 18 -2 l4 6 q-4 8 -13 8 q-9 0 -11 -12 z" fill="${INK}"/>
  <g>
    <g class="sc-sway">
      <!-- 垂发：两侧分缕，末端收尖 -->
      <path d="M162 420 q-8 16 -7 34 l2 14 3 -2 -1 -14 q-1 -16 5 -30 z" fill="#141c2a"/>
      <path d="M176 420 q8 16 7 34 l-2 14 -3 -2 1 -14 q1 -16 -5 -30 z" fill="#141c2a"/>
      <!-- 头：圆脸庞 -->
      <circle cx="169" cy="413" r="8.5" fill="#141c2a"/>
      <!-- 发间微光环 -->
      <circle cx="169" cy="403" r="2" fill="${PAL}" opacity=".65"/>
      <circle cx="169" cy="403" r="3.8" fill="none" stroke="${PAL}" stroke-width=".7" opacity=".28"/>
      <!-- 上身：束腰（双手拢在胸前——可怜：缩着） -->
      <path d="M169 422 q-9 2 -10 13 l-2 12 h24 l-2 -12 q-1 -11 -10 -13 z" fill="#141c2a"/>
      <path d="M160 432 q-5 2 -6 8 l6 3 2 -7 z" fill="#141c2a"/>
      <path d="M178 432 q5 2 6 8 l-6 3 -2 -7 z" fill="#141c2a"/>
      <!-- 长裙：A 字铺开 + 下摆撕边（裙摆垂坠不整齐） -->
      <path d="M157 447 q-9 23 -11 46 q11 6 23 6 q12 0 23 -6 q-2 -23 -11 -46 q-12 -5 -24 0 z" fill="#141c2a"/>
      <path d="M146 493 l6 -10 5 10 6 -8 5 8 6 -10 6 10 q-11 5 -14 5 q-3 0 -14 -5 z" fill="#141c2a"/>
      <!-- 薇拉受光层：右缘 LIT 一阶 -->
      <path d="M177 450 q8 21 9 43 l-4 0 q-2 -22 -9 -41 z" fill="${LIT}"/>
      <!-- 全身 PAL 轮廓光：贴形一圈 1.2px（近黑身体在暗天空上靠它读形） -->
      <circle cx="169" cy="413" r="8.5" fill="none" stroke="${PAL}" stroke-width="1.4" opacity=".72"/>
      <path d="M159 424 q-9 2 -10 13 l-2 12 h3 l2 -11 q1 -10 8 -12 z" fill="${PAL}" opacity=".38"/>
      <path d="M157 448 q-9 23 -11 45 q11 6 11 6 q-8 -20 -3 -50 z" fill="${PAL}" opacity=".3"/>
      <path d="M181 450 q9 22 10 43" fill="none" stroke="${PAL}" stroke-width="1.4" opacity=".62"/>
      <path d="M176 406 q3 3 3 7" fill="none" stroke="${PAL}" stroke-width="1" opacity=".5"/>
    </g>
  </g>
  <!-- 火盆（本幕唯一暖光） -->
  <g>
    <ellipse cx="334" cy="688" rx="92" ry="90" fill="url(#scA-glow)"/>
    <path d="M320 706 l28 0 7 28 q-21 9 -42 0 z" fill="${INK}"/>
    <path d="M318 704 h32" stroke="${EDGE}" stroke-width="1.2" opacity=".5"/>
    <g class="sc-flick">
      <path d="M334 656 q-11 15 -4 28 q4 8 4 14 q11 -4 9 -17 q9 2 6 15 q11 -13 0 -30 q-6 -10 -15 -10 z" fill="${WARM}"/>
      <path d="M334 668 q-4 9 -1 15 q2 5 2 9 q6 -3 4 -10 q4 1 3 9 q6 -8 0 -16 q-4 -7 -8 -7 z" fill="${WARM_HI}"/>
    </g>
    <!-- 火星两粒（近读彩蛋） -->
    <circle class="sc-tw" cx="352" cy="640" r="1.1" fill="${WARM_HI}" opacity=".5"/>
    <circle cx="322" cy="630" r=".8" fill="${WARM}" opacity=".35"/>
  </g>
  <!-- 雾两层（渐变，禁 blur） -->
  <ellipse class="sc-fog" cx="110" cy="700" rx="240" ry="60" fill="#151c2b" opacity=".5"/>
  <ellipse class="sc-fog2" cx="330" cy="760" rx="220" ry="48" fill="#100e1a" opacity=".45"/>
  <rect width="430" height="900" fill="url(#scA-vig)"/>
  </g>
</svg>`;

  // ---------- 第二幕：城门下的悬赏告示 ----------
  // 2026-11-30 重绘（整幕换掉旧的「国王授帕」）——序章改成公开悬赏之后，这一幕要交代三件事：
  // ① 这是官家的告示：王家火漆、三尖冠纹章、纸上一排条款线；
  // ② 挂了三天没人敢接：纸角被风掀起、旁边钉着被撕剩的旧告示边条、地上落着一张被踩过的残页；
  // ③ 公主的信物就在上面：右下角钉着一方白绣帕，垂下来——全屏唯一亮白，
  //   也就是第四句「我把告示角上那方帕子系在腰上」的那一方。
  // 光：左侧铁架提灯是唯一暖光，把纸的左缘照亮，右半沉进夜色（与第一幕火盆同一套语言）。
  const bounty = `
<svg viewBox="0 0 430 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="scB-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1a2233"/><stop offset=".58" stop-color="#0e131e"/><stop offset="1" stop-color="#080b12"/>
    </linearGradient>
    <radialGradient id="scB-glow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="${WARM_HI}" stop-opacity=".6"/><stop offset=".42" stop-color="${WARM}" stop-opacity=".18"/><stop offset="1" stop-color="${WARM}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="scB-vig" cx=".5" cy=".42" r=".76">
      <stop offset=".52" stop-color="#04060a" stop-opacity="0"/><stop offset="1" stop-color="#04060a" stop-opacity=".62"/>
    </radialGradient>
    <linearGradient id="scB-cold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${COLD}" stop-opacity=".09"/><stop offset="1" stop-color="${COLD}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g class="sc-zoom">
  <rect width="430" height="900" fill="url(#scB-sky)"/>
  <!-- 城墙：大块砌石。只给「砌缝 + 三块亮一阶的石面」，不做满墙细节 -->
  <rect x="0" y="120" width="430" height="640" fill="#0b1018"/>
  <rect x="18" y="150" width="96" height="52" fill="#0d131d"/>
  <rect x="250" y="196" width="120" height="46" fill="#0c121b"/>
  <rect x="40" y="540" width="86" height="54" fill="#0c121c"/>
  <path d="M0 206 h430 M0 274 h430 M0 346 h430 M0 424 h430 M0 508 h430 M0 598 h430 M0 696 h430"
        stroke="#0d1420" stroke-width="2" opacity=".85"/>
  <path d="M104 120 v86 M236 120 v86 M352 120 v86 M72 206 v68 M196 206 v68 M300 206 v68 M420 206 v68 M126 274 v72 M264 274 v72 M330 346 v78 M92 346 v78"
        stroke="#0a0f18" stroke-width="1.6" opacity=".7"/>
  <!-- 右侧城门券洞（外城门的黑口，冷雾从里头漫出来） -->
  <path d="M330 756 V430 q0 -62 50 -62 q50 0 50 62 V756 z" fill="#04060a"/>
  <path d="M330 756 V430 q0 -62 50 -62 q50 0 50 62 V756" fill="none" stroke="${EDGE}" stroke-width="1.6" opacity=".32"/>
  <path d="M338 756 V432 q0 -52 42 -52 q42 0 42 52 V756" fill="none" stroke="#070b12" stroke-width="2" opacity=".9"/>
  <rect x="330" y="700" width="100" height="56" fill="url(#scB-cold)"/>
  <!-- 地面：湿石板 -->
  <rect x="0" y="756" width="430" height="144" fill="#06080f"/>
  <rect x="0" y="754" width="430" height="3" fill="${EDGE}" opacity=".32"/>
  <path d="M0 796 h430 M0 844 h430" stroke="#0a0f18" stroke-width="1.6" opacity=".8"/>
  <path d="M96 756 v40 M210 756 v40 M286 844 v56 M132 796 v48" stroke="#0a0f18" stroke-width="1.4" opacity=".6"/>
  <!-- 告示牌：两根立柱 + 拼接背板（背板比墙暗一档，纸才浮得出来） -->
  <rect x="120" y="292" width="12" height="380" fill="#0a0e16"/>
  <rect x="300" y="292" width="12" height="380" fill="#0a0e16"/>
  <rect x="122" y="292" width="4" height="380" fill="${EDGE}" opacity=".22"/>
  <rect x="302" y="292" width="4" height="380" fill="${EDGE}" opacity=".22"/>
  <rect x="126" y="300" width="180" height="348" fill="#0c1120"/>
  <path d="M126 386 h180 M126 472 h180 M126 558 h180" stroke="#080c14" stroke-width="2.4" opacity=".9"/>
  <path d="M126 300 h180 M126 648 h180" stroke="#141b28" stroke-width="1.6" opacity=".7"/>
  <!-- 被撕剩的旧告示边条（三张，一条只剩半截——挂了三天，风先动的手） -->
  <path d="M136 312 l30 4 -2 22 -28 -3 z" fill="#2b2c30" opacity=".9"/>
  <path d="M268 316 l22 3 -1 16 -23 -2 z" fill="#30302f" opacity=".8"/>
  <path d="M296 496 l16 2 -1 14 -15 -2 z" fill="#2a2b2e" opacity=".85"/>
  <!-- 悬赏告示（本幕主体）：微微左倾，四角铁钉，右下被风掀起一角 -->
  <g transform="rotate(-2 216 456)">
    <!-- 纸背投影（贴墙的一层接触影） -->
    <path d="M152 330 L294 326 L300 596 L146 600 Z" fill="#000" opacity=".45"/>
    <!-- 纸面 -->
    <path d="M148 322 L290 318 L296 590 L142 594 Z" fill="#b3ab99"/>
    <!-- 受光面（左缘吃灯）：亮一阶，硬边不渐变 -->
    <path d="M148 322 L196 320 L192 592 L142 594 Z" fill="#c9bfa5" opacity=".85"/>
    <path d="M148 322 L164 321 L161 593 L142 594 Z" fill="#d8ccae" opacity=".5"/>
    <!-- 折痕：一道竖的（被折起来贴过） -->
    <path d="M232 319 L236 592" stroke="#8f8877" stroke-width="1.4" opacity=".55"/>
    <!-- 王家纹章：三尖冠 + 环（近读彩蛋，故意压得不亮，不跟帕抢） -->
    <circle cx="214" cy="366" r="19" fill="none" stroke="#6d6555" stroke-width="1.6" opacity=".85"/>
    <path d="M202 372 l2 -14 6 9 4 -13 4 13 6 -9 2 14 z" fill="#6d6555" opacity=".9"/>
    <path d="M206 376 h16" stroke="#6d6555" stroke-width="1.4" opacity=".8"/>
    <!-- 条款线：七行（长短不齐，读作「一大段官话」） -->
    <path d="M162 404 h92 M162 428 h104 M162 452 h74 M162 476 h100 M162 500 h86 M162 524 h96 M162 548 h58"
          stroke="#6b6353" stroke-width="2.6" opacity=".72"/>
    <!-- 右下角被风掀起：纸角翻起，露出背面 -->
    <path d="M296 590 L296 540 q-26 18 -34 50 z" fill="#8f8776"/>
    <path d="M296 590 L262 590 q10 -30 34 -50 z" fill="#c3b79b" opacity=".55"/>
  </g>
  <!-- 四角铁钉（钉头一点亮，证明它是被钉死的、不是随手放的） -->
  <circle cx="154" cy="326" r="3.2" fill="#20283a"/><circle cx="153.2" cy="325" r="1.1" fill="${PAL}" opacity=".5"/>
  <circle cx="286" cy="322" r="3.2" fill="#20283a"/><circle cx="285.2" cy="321" r="1.1" fill="${PAL}" opacity=".42"/>
  <circle cx="148" cy="590" r="3.2" fill="#20283a"/><circle cx="147.2" cy="589" r="1" fill="${PAL}" opacity=".3"/>
  <!-- 火漆封印（盖在纸下方正中） -->
  <circle cx="218" cy="566" r="9.2" fill="#5e211f"/>
  <circle cx="218" cy="566" r="6.4" fill="#732a25"/>
  <path d="M214 567 l2 -5 2 4 2 -5 2 6 z" fill="#3f1514" opacity=".9"/>
  <!-- 白绣帕：钉在告示右下角，垂下来 —— 全屏唯一亮白 ---------------------------------- -->
  <g class="sc-sway">
    <!-- 帕影（贴纸面的一层） -->
    <path d="M280 576 L318 586 L322 664 q-18 12 -36 -2 z" fill="#000" opacity=".4"/>
    <!-- 帕身：钉住的一角在上，向下展开成一方垂布，底边带一道松垂的弧
         （前两版画成窄长条，读成「一个小袋子」；方巾的读法靠**宽度**，不靠褶皱） -->
    <path d="M276 572 L314 582 L318 660 q-18 12 -34 -2 z" fill="${PAL}"/>
    <!-- 内层最亮（唯一一份） -->
    <path d="M281 578 L309 586 L313 652 q-15 10 -27 -2 z" fill="#eef1f7" opacity=".92"/>
    <!-- 褶两道（从钉点往下岔开） -->
    <path d="M288 590 q2 34 -2 62 M302 594 q2 30 -2 54" fill="none" stroke="#aab3c6" stroke-width="1" opacity=".55"/>
    <!-- 帕上绣塔一针（近读彩蛋） -->
    <path d="M294 612 l4 6 h-8 z M292 618 h4 v5 h-4 z" fill="#8a92a6" opacity=".55"/>
    <!-- 钉住它的那枚钉（压在帕上角） -->
    <circle cx="296" cy="576" r="3" fill="#20283a"/>
  </g>
  <!-- 落在石板上的一张残页（被踩过、被雨泡过） -->
  <path d="M322 812 l34 4 -3 26 -32 -5 z" fill="#8e8878" opacity=".5"/>
  <path d="M330 818 h18 M328 826 h16" stroke="#5d5749" stroke-width="1.6" opacity=".6"/>
  <!-- 铁架提灯（本幕唯一暖光） -->
  <g>
    <ellipse cx="74" cy="306" rx="176" ry="196" fill="url(#scB-glow)"/>
    <!-- 铁架：从墙上伸出的弯臂 + 环 -->
    <path d="M40 258 q34 -10 40 10" fill="none" stroke="${INK}" stroke-width="4"/>
    <path d="M74 264 v14" fill="none" stroke="${INK}" stroke-width="3"/>
    <circle cx="74" cy="282" r="4.6" fill="none" stroke="${INK}" stroke-width="2.4"/>
    <!-- 灯体：上盖 + 玻璃罩 + 底盘 -->
    <path d="M62 288 h24 l-3 6 h-18 z" fill="${INK}"/>
    <path d="M64 294 h20 v34 h-20 z" fill="${INK2}"/>
    <path d="M66 296 h16 v30 h-16 z" fill="#1b2436"/>
    <path d="M60 328 h28 l-3 8 h-22 z" fill="${INK}"/>
    <g class="sc-flick">
      <path d="M74 298 q-8 12 -3 20 q2 5 3 9 q8 -4 6 -13 q6 2 4 11 q7 -10 0 -21 q-4 -8 -10 -6 z" fill="${WARM}"/>
      <path d="M74 306 q-3 7 -1 11 q1 3 1 5 q4 -2 2 -7 q3 1 2 6 q4 -6 0 -11 q-2 -4 -4 -4 z" fill="${WARM_HI}"/>
    </g>
    <!-- 挂在灯下的铁链两节 -->
    <path d="M70 336 l-2 8 M78 336 l2 8" stroke="${INK}" stroke-width="2"/>
  </g>
  <!-- 雾两层（渐变，禁 blur） -->
  <ellipse class="sc-fog" cx="120" cy="712" rx="240" ry="56" fill="#151c2b" opacity=".5"/>
  <ellipse class="sc-fog2" cx="330" cy="782" rx="220" ry="46" fill="#100e1a" opacity=".45"/>
  <rect width="430" height="900" fill="url(#scB-vig)"/>
  </g>
</svg>`;

  // ---------- 第三幕：破屋桌面（第一人称） ----------
  // 2026-11-30 整幕重画（替换旧的「灯下立誓」）。旧幕是一张勇者跪着抱剑的正面像，
  // 三处不对：① 那是一张漂亮的日系脸，跟「一个连名字都没有的剖鱼杂工」不是同一个人；
  // ② 「跪 + 抱剑」读成祈祷或哀悼，跟「我揭下了那张告示」这个动作毫无关系；
  // ③ 玩家在第三人称看一个陌生人摆姿势，代入感为零。
  // 现在这一幕是**第一人称俯视**：镜头就是「我」的眼睛，看的是自己那张桌子——
  //   桌上一张揭下来的告示（火漆还在）、告示角垂着一方白帕（全屏唯一亮白）、
  //   一把刃上有缺口的短剑、一只豁口的陶碗（碗底一点冷粥）、一盏快见底的油灯。
  // 「卑微」不靠形容词：靠豁口的碗、缺口的刃、卷边的纸、桌角用箱子改的补钉。
  // 光：左远角的油灯是唯一暖光；右上的小窗只给一条冷光柱（别跟灯抢）。
  const hovel = `
<svg viewBox="0 0 430 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="scC-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0f1521"/><stop offset=".55" stop-color="#0a0e17"/><stop offset="1" stop-color="#070a10"/>
    </linearGradient>
    <radialGradient id="scC-glow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="${WARM_HI}" stop-opacity=".62"/><stop offset=".42" stop-color="${WARM}" stop-opacity=".19"/><stop offset="1" stop-color="${WARM}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="scC-vig" cx=".5" cy=".45" r=".78">
      <stop offset=".5" stop-color="#04060a" stop-opacity="0"/><stop offset="1" stop-color="#04060a" stop-opacity=".66"/>
    </radialGradient>
    <linearGradient id="scC-win" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${COLD}" stop-opacity=".13"/><stop offset="1" stop-color="${COLD}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="scC-desk" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#131a26"/><stop offset=".55" stop-color="#0e141d"/><stop offset="1" stop-color="#080c12"/>
    </linearGradient>
  </defs>
  <g class="sc-zoom">
  <rect width="430" height="900" fill="url(#scC-sky)"/>
  <!-- 后墙：竖向板壁，缝里透黑；两处钉子（住的是个不留东西的人） -->
  <rect x="0" y="0" width="430" height="340" fill="#0b1018"/>
  <path d="M44 0 v340 M96 0 v340 M150 0 v340 M204 0 v340 M258 0 v340 M312 0 v340 M366 0 v340"
        stroke="#070b12" stroke-width="2.2" opacity=".85"/>
  <path d="M96 0 v340 M204 0 v340 M312 0 v340" stroke="${EDGE}" stroke-width="1" opacity=".18"/>
  <circle cx="176" cy="126" r="1.6" fill="#1a2230"/>
  <circle cx="240" cy="228" r="1.6" fill="#1a2230"/>
  <!-- 小窗（右上）：月光 + 一条斜落到桌面的冷光柱 -->
  <rect x="298" y="52" width="92" height="150" fill="#0c1422"/>
  <path d="M298 52 h92 v150 h-92 z" fill="none" stroke="#141c2c" stroke-width="3"/>
  <rect x="342" y="52" width="5" height="150" fill="${INK}"/>
  <rect x="298" y="120" width="92" height="5" fill="${INK}"/>
  <circle class="sc-tw" cx="318" cy="86" r="1.2" fill="${PAL}" opacity=".38"/>
  <path d="M300 190 L392 190 L430 340 L262 340 z" fill="url(#scC-win)"/>
  <!-- 桌面：近大远小的梯形，板缝向消失点发散 -->
  <path d="M22 336 L408 336 L430 900 L0 900 z" fill="url(#scC-desk)"/>
  <path d="M22 336 L408 336" stroke="${EDGE}" stroke-width="1.6" opacity=".3"/>
  <path d="M96 336 L46 900 M180 336 L164 900 M264 336 L286 900 M348 336 L404 900"
        stroke="#060a10" stroke-width="2" opacity=".9"/>
  <path d="M96 336 L46 900 M348 336 L404 900" stroke="${EDGE}" stroke-width="1" opacity=".12"/>
  <!-- 桌子是箱子改的：右下角一块补钉 + 四枚钉 -->
  <path d="M300 800 l86 -10 14 70 -88 8 z" fill="#0a0e16"/>
  <path d="M300 800 l86 -10 14 70 -88 8 z" fill="none" stroke="#151d2a" stroke-width="1.4" opacity=".8"/>
  <circle cx="312" cy="812" r="1.8" fill="#1a2230"/><circle cx="386" cy="806" r="1.8" fill="#1a2230"/>
  <circle cx="316" cy="856" r="1.8" fill="#1a2230"/><circle cx="390" cy="850" r="1.8" fill="#1a2230"/>
  <!-- 桌角的刻痕记数（住在这儿的人一天一天划的，近读彩蛋） -->
  <path d="M52 442 v14 M58 442 v14 M64 442 v14 M70 442 v14 M55 448 l13 -7" stroke="#1b2434" stroke-width="1.6" opacity=".9"/>
  <!-- 油灯（左远角，本幕唯一暖光）：铁碟 + 灯芯 + 快见底的油 -->
  <g>
    <ellipse cx="86" cy="316" rx="196" ry="212" fill="url(#scC-glow)"/>
    <ellipse cx="86" cy="330" rx="30" ry="12" fill="#000" opacity=".5"/>
    <ellipse cx="86" cy="324" rx="28" ry="11" fill="${INK}"/>
    <ellipse cx="86" cy="318" rx="24" ry="9.4" fill="${INK2}"/>
    <ellipse cx="86" cy="316" rx="19" ry="7" fill="#3a2c18" opacity=".9"/>
    <path d="M86 312 v-6" stroke="#241a0e" stroke-width="2.4"/>
    <g class="sc-flick">
      <path d="M86 292 q-8 11 -3 18 q2 5 3 8 q8 -4 6 -12 q5 2 3 10 q6 -9 0 -18 q-4 -8 -9 -6 z" fill="${WARM}"/>
      <path d="M86 299 q-3 6 -1 10 q1 3 1 4 q4 -2 2 -6 q3 1 2 5 q3 -5 0 -10 q-2 -3 -4 -3 z" fill="${WARM_HI}"/>
    </g>
    <!-- 灯碟外沿的一道受光 -->
    <path d="M62 320 q10 -8 24 -9" fill="none" stroke="${WARM}" stroke-width="1.2" opacity=".5"/>
  </g>
  <!-- 揭下来的悬赏告示：摊在桌上，右下角被风卷起；火漆还在，四角有钉孔 -->
  <g>
    <path d="M132 378 L288 372 L298 606 L124 612 Z" fill="#000" opacity=".5"/>
    <path d="M128 372 L284 366 L294 600 L120 606 Z" fill="#aea792"/>
    <path d="M128 372 L182 370 L176 604 L120 606 Z" fill="#c6bb9f" opacity=".45"/>
    <path d="M128 372 L146 371 L142 605 L120 606 Z" fill="#d6c9a9" opacity=".28"/>
    <!-- 纸的横折痕（被折起来塞进过怀里） -->
    <path d="M124 486 L292 480" stroke="#8b8371" stroke-width="1.6" opacity=".55"/>
    <path d="M124 486 L292 480" stroke="${EDGE}" stroke-width=".8" opacity=".2"/>
    <!-- 条款线六行（比幕二短：这是摊在桌上被灯贴着照的那半张） -->
    <path d="M146 408 h96 M146 430 h108 M146 452 h78 M146 474 h100 M146 516 h106 M146 538 h72"
          stroke="#6a6252" stroke-width="2.4" opacity=".72"/>
    <!-- 火漆（红）与钉孔 -->
    <circle cx="206" cy="562" r="8.6" fill="#5e211f"/>
    <circle cx="206" cy="562" r="5.8" fill="#732a25"/>
    <circle cx="132" cy="376" r="2.6" fill="#3a3226" opacity=".9"/>
    <circle cx="286" cy="370" r="2.6" fill="#3a3226" opacity=".9"/>
    <!-- 卷起的右下角：纸背面朝上 -->
    <path d="M294 600 L294 546 q-30 20 -40 58 z" fill="#8d8573"/>
    <path d="M294 600 L254 604 q6 -34 40 -58 z" fill="#c0b496" opacity=".6"/>
  </g>
  <!-- 白绣帕：从告示右下角垂到桌面外沿 —— 全屏唯一亮白 ------------------------------ -->
  <g class="sc-sway">
    <path d="M272 578 L320 588 L326 670 q-22 14 -42 -2 z" fill="#000" opacity=".45"/>
    <path d="M268 572 L316 582 L322 664 q-22 14 -42 -2 z" fill="${PAL}"/>
    <path d="M274 578 L310 586 L315 654 q-18 11 -33 -2 z" fill="#eef1f7" opacity=".92"/>
    <path d="M284 590 q2 36 -2 64 M300 594 q2 32 -2 56" fill="none" stroke="#aab3c6" stroke-width="1" opacity=".55"/>
    <path d="M294 614 l4 6 h-8 z M292 620 h4 v5 h-4 z" fill="#8a92a6" opacity=".55"/>
  </g>
  <!-- 短剑：横在桌面左下，刃上两个缺口（捡来的东西，不是家传的） -->
  <g>
    <path d="M60 730 L186 652 L196 668 L70 746 Z" fill="#000" opacity=".45"/>
    <!-- 刃：近端宽、往剑尖收（第一版只有 8px 宽，整支读成一根钉了钉子的木条） -->
    <path d="M50 700 L178 640 L188 656 L62 726 Z" fill="#8f96a6"/>
    <path d="M50 700 L178 640 L181 648 L53 708 Z" fill="#b9c0cf" opacity=".75"/>
    <!-- 剑尖（三角收尖，让「刃」有方向） -->
    <path d="M50 700 L38 714 L62 726 Z" fill="#8f96a6"/>
    <!-- 两个崩口 -->
    <path d="M112 680 l9 -4 -3 11 z" fill="#0d1119"/>
    <path d="M146 658 l8 -4 -2 10 z" fill="#0d1119"/>
    <!-- 护手：横过剑身的一道（宽度必须超过刃宽，否则读不出「剑」） -->
    <path d="M176 632 L202 620 L208 636 L182 648 Z" fill="#2a3040"/>
    <path d="M176 632 L202 620 L203 625 L177 637 Z" fill="${EDGE}" opacity=".6"/>
    <!-- 柄 + 圆首 -->
    <path d="M198 620 L224 608 L230 624 L204 636 Z" fill="#3a2f22"/>
    <circle cx="226" cy="612" r="6.2" fill="#2a3040"/>
    <circle cx="226" cy="612" r="2.4" fill="#12161f"/>
    <!-- 刃口受光（灯在左远，光顺着刃走） -->
    <path d="M58 706 L176 646" fill="none" stroke="${WARM}" stroke-width="1.2" opacity=".35"/>
  </g>
  <!-- 豁口陶碗：碗底一点冷粥 -->
  <g>
    <ellipse cx="352" cy="726" rx="40" ry="15" fill="#000" opacity=".45"/>
    <path d="M312 704 q0 26 40 28 q40 -2 40 -28 q-40 10 -80 0 z" fill="#3d3a32"/>
    <ellipse cx="352" cy="704" rx="40" ry="14" fill="#4a463c"/>
    <ellipse cx="352" cy="704" rx="35" ry="11" fill="#14161c"/>
    <ellipse cx="350" cy="706" rx="22" ry="6" fill="#5b5133" opacity=".55"/>
    <!-- 豁口（左上缺一块，缺口的边亮一档） -->
    <path d="M316 700 l10 -4 5 6 -9 5 z" fill="#0a0e15"/>
    <path d="M316 700 l10 -4" stroke="${EDGE}" stroke-width="1.2" opacity=".5"/>
  </g>
  <!-- 冷光柱落在桌面右上的那一角（很淡，只让桌角不再是死黑） -->
  <path d="M300 340 L408 340 L430 470 L286 470 z" fill="${COLD}" opacity=".05"/>
  <!-- 雾与暗角（俯视，雾只压最下沿） -->
  <ellipse class="sc-fog2" cx="210" cy="880" rx="280" ry="46" fill="#0b0f16" opacity=".5"/>
  <rect width="430" height="900" fill="url(#scC-vig)"/>
  </g>
</svg>`;

  // ---------- 第四幕：海崖塔门（黎明的第一道门缝光） ----------
  // 2026-11-20 重绘 v3：v2 的塔是一条抽象黑柱、勇者小到看不出。v3——
  // 黑塔（威压感）：真塔身——收分轮廓、垛口齿、两层亮窗点、砖缝近读；塔基占画面右半；
  // 勇者（帅气背影）：推门姿势加大——前腿弓后腿蹬、披风被海风掀起、剑悬腰侧、盾挂背；
  // 门缝光更强（本幕唯一暖光），光洒在门前的石台上拉出长影。
  const door = `
<svg viewBox="0 0 430 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="scD-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1d2636"/><stop offset=".55" stop-color="#141b28"/><stop offset=".8" stop-color="#10151f"/><stop offset="1" stop-color="#0a0e15"/>
    </linearGradient>
    <linearGradient id="scD-hor" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2e3a4e" stop-opacity="0"/><stop offset=".5" stop-color="#2e3a4e" stop-opacity=".4"/><stop offset="1" stop-color="#2e3a4e" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="scD-glow" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="${WARM_HI}" stop-opacity=".65"/><stop offset=".4" stop-color="${WARM}" stop-opacity=".22"/><stop offset="1" stop-color="${WARM}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="scD-vig" cx=".5" cy=".4" r=".8">
      <stop offset=".55" stop-color="#04060a" stop-opacity="0"/><stop offset="1" stop-color="#04060a" stop-opacity=".58"/>
    </radialGradient>
    <linearGradient id="scD-tower" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#0d1420"/><stop offset=".7" stop-color="#070a12"/><stop offset="1" stop-color="#04060a"/>
    </linearGradient>
  </defs>
  <g class="sc-zoom">
  <rect width="430" height="900" fill="url(#scD-sky)"/>
  <!-- 残星（黎明前正在退场） -->
  <g fill="${PAL}">
    <circle class="sc-tw" cx="52" cy="120" r="1.4" opacity=".5"/>
    <circle cx="120" cy="70" r="1" opacity=".3"/>
    <circle class="sc-tw" cx="200" cy="150" r="1.2" opacity=".4" style="animation-delay:1.2s"/>
    <circle cx="306" cy="90" r="1" opacity=".28"/>
    <circle class="sc-tw" cx="376" cy="180" r="1.3" opacity=".42" style="animation-delay:2.1s"/>
    <circle cx="86" cy="260" r="1" opacity=".2"/>
    <circle cx="350" cy="300" r="1.1" opacity=".22"/>
  </g>
  <!-- 海平线第一线天光（冷） -->
  <rect x="0" y="600" width="430" height="70" fill="url(#scD-hor)"/>
  <!-- 海 -->
  <rect x="0" y="672" width="430" height="228" fill="#070b12"/>
  <path d="M0 690 q60 -6 120 0 t120 0 t120 0 t70 0" fill="none" stroke="${EDGE}" stroke-width="1.2" opacity=".3"/>
  <path d="M0 726 q80 -5 150 0 t150 0 t130 0" fill="none" stroke="${EDGE}" stroke-width="1" opacity=".2"/>
  <path d="M40 762 q50 -4 90 0" fill="none" stroke="${EDGE}" stroke-width=".8" opacity=".14"/>
  <!-- 海崖平台 -->
  <path d="M0 900 v-118 q92 -18 152 -12 l58 8 v-44 h226 v166 z" fill="${INK}"/>
  <!-- 黑塔 v6：经典城塔结构——直斜收分塔身（底 174–340 → 肩 212–302）+ 直颈 + 外挑垛口檐。
       三段各是硬边多边形，拼接严丝合缝；轮廓不再出现圆弧「潜艇头」。 -->
  <path d="M174 900 V420 L212 330 H302 L340 420 V900 Z" fill="url(#scD-tower)"/>
  <rect x="212" y="286" width="90" height="46" fill="url(#scD-tower)"/>
  <!-- 垛口檐（外挑 8px，5 齿一体成型） -->
  <path d="M204 286 V272 h6 v-14 h12 v14 h10 v-14 h12 v14 h10 v-14 h12 v14 h10 v-14 h12 v14 h10 v-14 h12 v14 h6 v14 z" fill="#0b111d"/>
  <rect x="204" y="284" width="112" height="4" fill="#060a12" opacity=".9"/>
  <!-- 塔身左缘受光线（黎明冷光侧） -->
  <path d="M178 900 V420 L214 334" fill="none" stroke="${EDGE}" stroke-width="1.6" opacity=".4"/>
  <!-- 两层亮窗（微光点：塔里有人？） -->
  <rect x="240" y="400" width="12" height="20" rx="4" fill="#0c1422"/>
  <rect x="243" y="404" width="6" height="12" rx="2" fill="${WARM}" opacity=".22"/>
  <rect x="284" y="500" width="12" height="20" rx="4" fill="#0c1422"/>
  <rect x="287" y="504" width="6" height="12" rx="2" fill="${WARM}" opacity=".14"/>
  <!-- 砖缝近读（极少） -->
  <path d="M210 450 h100 M214 560 h92 M218 670 h84" stroke="#0d1420" stroke-width="2" opacity=".8"/>
  <path d="M306 380 v500 M314 480 v400" stroke="#0d1420" stroke-width="2" opacity=".6"/>
  <!-- 塔门（拱门 + 中缝暖光：全屏唯一暖光、唯一焦点） -->
  <path d="M228 732 v-118 q0 -36 30 -36 q30 0 30 36 v118 z" fill="#04060a"/>
  <ellipse class="sc-pulse" cx="258" cy="658" rx="102" ry="92" fill="url(#scD-glow)"/>
  <line class="sc-pulse" x1="258" y1="582" x2="258" y2="730" stroke="${WARM_HI}" stroke-width="3"/>
  <path d="M258 582 q-10 42 -8 92 q1 34 6 56 h7 q5 -26 6 -58 q2 -48 -11 -90 z" fill="${WARM_HI}" opacity=".88"/>
  <!-- 门内暖光洒在石台上，拉出朝向观者的长影 -->
  <path d="M228 732 l60 0 44 52 h-148 z" fill="${WARM}" opacity=".12"/>
  <path d="M258 732 l8 0 60 66 h-20 z" fill="${WARM}" opacity=".07"/>
  <!-- 勇者 v5（帅气背影，形状块面化）：侧身抵门——前倾、双臂撑在门缝边、前腿弓后腿蹬。
       所有部件用大块连贯形状（不再用细碎小路径），远读剪影干净。 -->
  <g fill="${INK}">
    <!-- 头（低头抵风）：圆颅 + 束发短髻贴在后脑（不伸出轮廓） -->
    <path d="M206 618 q-3 -17 14 -20 q17 2 18 20 l-2 11 q-14 8 -28 0 z"/>
    <!-- 躯干：前倾的整块（肩往门的方向压） -->
    <path d="M188 646 q7 -16 26 -17 q20 1 26 17 l6 30 -8 30 -44 0 -9 -30 z"/>
    <!-- 前臂（近侧）：从肩直撑到门边，粗前臂 + 拳 -->
    <path d="M232 642 q16 2 24 9 l-3 12 q-11 -7 -23 -7 z"/>
    <!-- 后臂（远侧）：略低，也撑在门边 -->
    <path d="M214 652 q16 4 26 12 l-4 11 q-10 -8 -24 -11 z"/>
    <!-- 前腿：弓步（膝朝门） -->
    <path d="M212 686 q10 10 14 24 l2 22 h-15 l-1 -20 q-2 -14 -8 -20 z"/>
    <!-- 后腿：蹬直向后（脚跟抬起） -->
    <path d="M196 686 q-14 14 -20 34 l-4 14 h14 l3 -12 q5 -18 15 -28 z"/>
    <!-- 披风：被海风掀向左后方，整块大三角 + 下摆两处撕口 -->
    <path d="M190 644 q-30 4 -48 28 q-9 12 -11 26 l10 3 q4 -13 13 -22 q16 -16 38 -21 z"/>
    <path d="M134 694 l9 -5 2 9 z M150 706 l8 -4 2 8 z"/>
  </g>
  <!-- 背上木盾：贴在左肩后（半藏进躯干，只露一弧 + 盾心） -->
  <path d="M186 646 a14 14 0 1 0 2 26" fill="none" stroke="${INK}" stroke-width="9"/>
  <circle cx="184" cy="659" r="2.2" fill="${EDGE}" opacity=".7"/>
  <!-- 腰侧剑（鞘斜垂） -->
  <path d="M212 676 l10 30 -8 3 -9 -30 z" fill="${INK}"/>
  <!-- 逆光 rim：门缝暖光打在他右缘（靠门那侧） -->
  <path d="M238 622 q7 10 8 26 l-5 2 q-2 -14 -7 -22 z" fill="${LIT}"/>
  <path d="M236 646 q14 3 20 9" fill="none" stroke="${WARM}" stroke-width="1.6" opacity=".5"/>
  <path d="M192 648 q-26 6 -42 24" fill="none" stroke="${WARM}" stroke-width="1.2" opacity=".26"/>
  <!-- 脚下接触影 -->
  <ellipse cx="206" cy="734" rx="30" ry="5" fill="#000" opacity=".45"/>
  <!-- 崖边雾带（两层对漂） -->
  <ellipse class="sc-fog" cx="90" cy="680" rx="230" ry="42" fill="#151c2b" opacity=".55"/>
  <ellipse class="sc-fog2" cx="330" cy="720" rx="220" ry="40" fill="#100e1a" opacity=".5"/>
  <ellipse class="sc-fog" cx="220" cy="820" rx="280" ry="56" fill="#0e131d" opacity=".5"/>
  <rect width="430" height="900" fill="url(#scD-vig)"/>
  </g>
</svg>`;

  // intro 四行 → 四幕
  const INTRO_SCENES = [abduct, bounty, hovel, door];
  let cur = null;   // 当前幕 id（含行号）
  let el = null;
  let paintSeq = 0;     // 每次换屏 +1：等图的回调只认最后一次，连点不会把旧屏解冻
  let holdTimer = null; // 「压暗等图」的兜底

  function node() {
    if (el && document.getElementById('dlgScene')) return el;
    el = document.getElementById('dlgScene');
    return el || null;
  }

  function paint(sceneId, svg, cgKey, opts) {
    const box = node();
    if (!box) return;
    cur = sceneId;
    // 记下当前是哪一幕：小游戏那边 canvas 画不了 SVG，要按这个 id 去取预烘好的位图
    try { box.dataset.scene = sceneId; } catch (e) {}
    const seq = ++paintSeq;
    clearTimeout(holdTimer);
    // 这一屏的 CG 还在路上 → 先压暗再等（2026-11-29 用户报障「开局先出老的，几秒后才替换」）：
    // `.bd-shot` 是 background-image，图没到时这一层是透明的，露出的正是垫在下面的矢量底图——
    // 上一版美术。就绪或挂掉都立刻放行；挂掉的照样露矢量（那是兜底，不是「旧版」）。
    // 判据必须有图源：纯矢量场景（SCENES 有、IMG 没有）永远不等，否则白暗 1.8 秒。
    const srcOf = cgKey && window.Backdrops && Backdrops.cgUrl ? Backdrops.cgUrl(cgKey) : '';
    const hold = !!srcOf && !!window.Backdrops.ensure
      && !Backdrops.isReady(cgKey) && !Backdrops.isFailed(cgKey);
    // 摘 class → 换内容 → 强制 reflow → 挂回：动画同步重启，不依赖 rAF（headless 也确定）
    box.classList.remove('on');
    // cut：中途换景不重播 sceneIn（`.dlg-scene.bd-cut.on svg` 在 CSS 里把动画关掉）
    box.classList.toggle('bd-cut', !!(opts && opts.cut));
    box.classList.toggle('bd-wait', hold);
    box.innerHTML = svg;
    // 2026-11-27：这一屏有 .bd-shot（不透明 CG）⇒ 底下那层矢量的 13 个动效类一秒也看不见，
    // 停掉（CSS `.dlg-scene.has-cg …`）。判据取**渲染完的 DOM**而不是拼串时的入参，
    // 序章（imgTag 单独拼）与其余场景（layer 拼）走同一处，不许各自判一次。
    const shot = box.querySelector('.bd-shot');
    box.classList.toggle('has-cg', !!shot);
    if (shot) {
      // 图挂掉（404 / 解码失败）时 .bd-shot 透明，露出的正是兜底矢量图——那时动效必须回来。
      // 预取已经下过一次，这里命中缓存、不额外走网络。
      const m = /url\(["']?([^"')]+)/.exec(shot.style.backgroundImage || '');
      if (m) {
        const probe = new Image();
        probe.onerror = () => box.classList.remove('has-cg');
        probe.src = m[1];
      }
    }
    void box.offsetWidth;
    box.classList.add('on');
    if (hold) {
      Backdrops.ensure(cgKey).then(() => { if (seq === paintSeq) box.classList.remove('bd-wait'); });
      // 网太慢时别一直暗着：1.0s 还没到就放行——兜底层会亮回来（压暗 0.42），读得出这是间屋子。
      // 上一版是 1.8s 且兜底也被藏起来，那 1.8 秒就是纯黑。
      holdTimer = setTimeout(() => { if (seq === paintSeq) box.classList.remove('bd-wait'); }, 1000);
    }
  }

  function hide() {
    cur = null;
    paintSeq++;
    clearTimeout(holdTimer);
    holdTimer = null;
    const box = node();
    // has-cg 一并摘掉：它是「这一屏有 CG」的判据，屏都空了还挂着就是一条假状态
    // （下一屏若没有 CG，paint 也会切回去，但别让容器在两次 paint 之间说谎）
    if (box) { box.classList.remove('on', 'has-cg', 'bd-wait', 'bd-cut'); box.innerHTML = ''; }
    const ov = document.getElementById('dialogOverlay');
    if (ov) ov.classList.remove('scene-on');
  }

  // main.js 在 playStory / renderLine / closeDialog 三处调 sync：
  // t = typing（含 key / idx / floor）。
  //   · 序章（key==='intro'）→ 本文件的四幕分镜；
  //   · 其余所有对白 → js/backdrops.js 按「剧情键 → 楼层」取一张该层背景。
  // 2026-11-24 之前这里只认 intro，序章之后的对白全压在压暗的棋盘上（用户报障「观感很差」）。
  function sync(t) {
    const box = node();
    if (!box) return;
    const ov = document.getElementById('dialogOverlay');
    if (!t) { hide(); return; }
    const ovOn = ov && ov.classList.contains('show');
    if (!ovOn) { hide(); return; }
    // 画面内小对话（2026-11-30 长公主）：不取景、不铺全屏背景——
    // 玩家必须看得见棋盘上站在道心的那个人。CSS 的 .overlay.dialog.inmap 负责底部接管。
    if (t.inmap) { hide(); return; }
    if (t.key === 'intro') {
      const idx = Math.min(Math.max(t.idx | 0, 0), INTRO_SCENES.length - 1);
      const sceneId = 'intro' + idx;
      if (ov) ov.classList.add('scene-on');
      if (cur !== sceneId) {
        // 2026-11-25：CG 接管序章四幕——矢量分镜留在下面当兜底（图挂了就露出来）
        const key = 'intro' + (idx + 1);
        const tag = window.Backdrops && Backdrops.imgTag ? Backdrops.imgTag(key) : '';
        paint(sceneId, INTRO_SCENES[idx] + tag, key);
        // 下一幕提前拉：四幕是连着读的，等它上场再下就晚了
        if (window.Backdrops && Backdrops.prefetch) Backdrops.prefetch('intro' + (idx + 2));
      } else box.classList.add('on');
      return;
    }
    if (!window.Backdrops || typeof t.floor !== 'number') { hide(); return; }
    // 背景锁（2026-12-04）：这一段第一次取景之后就把 bid 钉住，换说话人才由 renderLine 清掉。
    // idx 一并传下去：句级取景表按「这一段第几句」取画（2026-11-26）
    let bid;
    // 2026-12-04 真机报障「很多 CG 都出不来了，背景全是黑的」：上一版用 hasOwnProperty 判
    // 「这一段有没有锁过景」，而 playStory 里写着 `sceneBid: undefined` —— 属性在、值是 undefined，
    // 于是每一段对白第一次 sync 就把 bid 判成 undefined 直接 hide()，一幕 CG 都不出。
    // 锁景的语义是「这个值被赋过」，那就直接比 undefined，别拿属性存在性当判据。
    if (t.sceneBid !== undefined) bid = t.sceneBid;
    else {
      bid = Backdrops.pick({ key: t.key, floor: t.floor, idx: t.idx | 0 });
      t.sceneBid = bid;
    }
    if (!bid) { hide(); return; }
    // 锁芯场景多一个参数：已得几枚锁环就点亮几道（其余场景忽略）
    let opt = null;
    let idTail = '';
    if (bid === 'core') {
      const st = window.Engine && Engine.state ? Engine.state() : null;
      const n = st && st.flags && st.flags.rings ? st.flags.rings.length : 0;
      opt = { lit: n };
      idTail = ':' + n;
    }
    if (ov) ov.classList.add('scene-on');
    if (cur !== 'bd:' + bid + idTail) {
      // 对话中途换景用硬切：淡入每次重播就是用户说的「点一下图闪一下」。
      // 开场第一张仍然走 sceneIn（那是「换到这一屏」的仪式，不是句间闪屏）。
      paint('bd:' + bid + idTail, Backdrops.layer(bid, opt), bid, { cut: !!cur });
    } else box.classList.add('on');
    // 预取下两句的景：换景时那张图已经在缓存里，不会白一下
    if (Backdrops.prefetch) {
      [1, 2].forEach((d) => {
        const nx = Backdrops.pick({ key: t.key, floor: t.floor, idx: (t.idx | 0) + d });
        if (nx) Backdrops.prefetch(nx);
      });
    }
  }

  window.Scenes = { sync, hide };
})();
