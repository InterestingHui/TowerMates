// 门审计：每扇门是不是真的卡在咽喉上？不是的话，替代路径从哪绕过去的。
global.window = global;
const D = (() => { require('../js/data.js'); return window.GAME_DATA; })();
const H = 15, W = 11;
const DOOR = new Set(['y', 'r']);
function bfs(map, from, to, ban) {
  const seen = Array.from({ length: H }, () => new Array(W).fill(false));
  const q = [from]; seen[from[1]][from[0]] = true;
  const prev = new Map();
  let found = false;
  while (q.length) {
    const [x, y] = q.shift();
    if (x === to[0] && y === to[1]) { found = true; break; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (seen[ny][nx] || map[ny][nx] === '#') continue;
      if (ban && nx === ban[0] && ny === ban[1]) continue;
      seen[ny][nx] = true; prev.set(nx + ',' + ny, [x, y]); q.push([nx, ny]);
    }
  }
  if (!found) return null;
  const path = []; let cur = to;
  while (cur) { path.unshift(cur); cur = prev.get(cur[0] + ',' + cur[1]); }
  return path;
}
D.floors.forEach((f, fi) => {
  let from = null, to = null;
  f.map.forEach((row, y) => {
    const a = row.indexOf('n'), b = row.indexOf('@'), u = row.indexOf('u');
    if (a >= 0) from = [a, y];
    if (b >= 0) from = [b, y];
    if (u >= 0) to = [u, y];
  });
  if (!to) return;
  const doors = [];
  f.map.forEach((row, y) => { for (let x = 0; x < W; x++) if (DOOR.has(row[x])) doors.push([x, y, row[x]]); });
  doors.forEach(([x, y, ch]) => {
    const p = bfs(f.map, from, to, [x, y]);
    if (p) {
      // 替代路径去掉首尾各 2 格，看中间走哪
      const mid = p.slice(2, -2).map(([a, b]) => `(${a},${b})`).join('');
      console.log(`第${fi + 1}层 ${ch}(${x},${y}) 可绕 → 替代路径长 ${p.length}：${mid}`);
    }
  });
});
