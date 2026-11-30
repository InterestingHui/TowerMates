// 打印布局的房间索引 + ASCII，写 plans 时对着看
global.window = global;
const { LAYOUTS, build } = require('./forge.js');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(LAYOUTS);
ids.forEach((id) => {
  const L = LAYOUTS[id]; const g = build(id);
  console.log(`\n== ${id} ==`);
  g.forEach((r, y) => console.log('  ' + y.toString().padStart(2) + ' ' + r.join('')));
  console.log('  ' + '   ' + '123456789');
  console.log('  房间：' + L.rooms.map(([x, y, w, h], i) => `${i}=(${x},${y},${w}×${h})`).join(' '));
});
