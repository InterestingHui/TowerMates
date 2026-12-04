// TowerMates · 环境音乐乐谱（纯数据 + 纯函数，不碰 DOM、不碰 AudioContext）
// ---------------------------------------------------------------------------
// 为什么单独一个文件（2026-12-04）：
//   玩家连报两轮「刚开局的 BGM 是白噪音」。上一版把和声搬到了 130–660Hz，频段是对的，
//   但病根不在频段：
//     ①电平只有 0.0072×0.6 ≈ −34dBFS。手机小喇叭在这个电平下主要听到的是自己的本底
//       嘶声，信号被底噪盖住——怎么换频率都是「沙」。
//     ②整段只有持续四秒以上的和弦长音，一个音头都没有。没有音头就没有节奏，
//       耳朵分不出「音乐」和「噪声」。
//   解法是换成有低音拨弦（节奏）＋ 琶音（律动）＋ 和声垫（底色）＋ 稀疏旋律（记忆点）
//   的四声部小曲。乐谱写在**这里**、播放写在 main.js：Node 端的 tools/tune-sim.js
//   可以直接 require 这一份渲染成 wav 试听，不必另抄一遍常量（抄件是这项目的老坑）。
//
// 口径：
//   - 所有 pitch 都是相对「本塔根音」的半音数，播放端再乘 2^(semi/12)。
//   - 低音不下潜八度：最深的音是根音降四个半音（146.83 → 116.5Hz），仍在小喇叭的工作区。
//   - 越深越慢、越空（bpm 降、旋律层消失），与「塔越往上越冷」同一条线。
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SCORE = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // 每座塔一个根音（Hz）：越深越沉，但都留在 130–220 之间
  const TOWER_ROOT = { rust: 146.83, ash: 196.0, bell: 220.0, main: 174.61 };

  // 4 小节一个乐句：i – VI – III – VII（自然小调）。两段交替，A 只有骨架、B 加旋律。
  //   root  : 本小节低音（相对全局根音的半音）
  //   chord : 本小节和声垫的三个音（低音区，铺底）
  //   arp   : 琶音四个音（0.75 / 1.5 / 2.5 / 3.25 拍）。全部是本和弦音 +12 半音，
  //           落在 290–590Hz —— 手机小喇叭最响的那一段，也是「这条旋律」被听见的地方
  //   mel   : 旋律音（1.0 / 2.75 / 3.5 拍），深层塔会被整句丢掉
  const A = [
    { root: 0, chord: [0, 3, 7], arp: [15, 12, 19, 15], mel: [] },
    { root: -4, chord: [-4, 0, 3], arp: [12, 8, 15, 12], mel: [] },
    { root: 3, chord: [3, 7, 10], arp: [19, 15, 22, 19], mel: [15] },
    { root: 10, chord: [10, 14, 17], arp: [26, 22, 29, 26], mel: [17, 15] },
  ];
  const B = [
    { root: 0, chord: [0, 3, 7], arp: [19, 15, 12, 15], mel: [19] },
    { root: -4, chord: [-4, 0, 3], arp: [15, 12, 8, 12], mel: [17, 15] },
    { root: 3, chord: [3, 7, 10], arp: [22, 19, 15, 19], mel: [15, 12] },
    { root: 10, chord: [10, 14, 17], arp: [29, 26, 22, 26], mel: [14, 10, 7] },
  ];

  // 一小节 4 拍。bass 打两下（第一拍长、第三拍短）是整首曲子的心跳。
  const SLOTS = {
    bass: [0, 2],
    arp: [0.75, 1.5, 2.5, 3.25],
    mel: [1.0, 2.75, 3.5],
  };

  // 一层一首：根音由塔定，速度由层深定。
  //   o = { tower: 'rust'|'ash'|'bell'|'main', floorNo: 1..N, floorLen: N }
  function forFloor(o) {
    const opt = o || {};
    const base = TOWER_ROOT[opt.tower] || TOWER_ROOT.rust;
    const n = Math.max(1, opt.floorNo || 1);
    const len = Math.max(1, opt.floorLen || 5);
    const deep = Math.min(1, (n - 1) / len);        // 0（门厅）→ 1（塔顶）
    const bpm = 64 - deep * 14;                     // 64 → 50：越往上越慢
    const bars = deep > 0.72 ? A.slice(0, 2) : A.concat(B); // 太深就只留骨架，旋律层整句消失
    return {
      key: base,
      bpm,
      spb: 60 / bpm,                                // 秒 / 拍
      deep,
      bars,
      firstDelay: 1.0,                              // 进层后留一口气再起（秒）
    };
  }

  // 把乐谱展开成一串绝对时间事件（相对曲首的秒数），供播放端与离线渲染共用。
  //   ev = { t, dur, hit, semi, vel }
  function eventsOf(tune) {
    const ev = [];
    const spb = tune.spb;
    const bars = tune.bars;
    bars.forEach((bar, i) => {
      const t0 = i * 4 * spb;
      // 和声垫：整小节，稍长一点让相邻和弦交叠
      ev.push({ t: t0, dur: 4 * spb * 1.05, hit: 'pad', semi: bar.chord.slice(), vel: 1 });
      SLOTS.bass.forEach((beat, k) => {
        ev.push({ t: t0 + beat * spb, dur: (k ? 0.8 : 1.9) * spb, hit: 'bass', semi: bar.root, vel: k ? 0.82 : 1 });
      });
      bar.arp.forEach((semi, k) => {
        ev.push({ t: t0 + SLOTS.arp[k] * spb, dur: 0.9 * spb, hit: 'arp', semi, vel: k === 0 ? 0.9 : 0.72 });
      });
      bar.mel.forEach((semi, k) => {
        ev.push({ t: t0 + SLOTS.mel[k] * spb, dur: 1.5 * spb, hit: 'mel', semi, vel: 0.85 });
      });
    });
    ev.sort((a, b) => a.t - b.t);
    return ev;
  }

  function loopLen(tune) { return tune.bars.length * 4 * tune.spb; }

  // 半音 → 频率
  function hz(key, semi) { return key * Math.pow(2, semi / 12); }

  return { TOWER_ROOT, forFloor, eventsOf, loopLen, hz };
});
