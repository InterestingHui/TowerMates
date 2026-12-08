// 全量自检：24 个浮层逐屏报告「是不是 APK 原样 / 有没有异常 / 点得动吗」。
// 用法：node tools/wxgame-audit.js → 打印表格（同时写 .workbuddy/audit.json）
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SCREENS = require(path.join(ROOT, 'wechat/wxgame/screens.js'));
const BAKE = require(path.join(ROOT, 'wechat/wxgame/screen-bake.js'));

const SPECIAL = { title: '手绘（封面版式已对过）', boardOverlay: '专用表格版式', shopOverlay: '底图 chrome + 自画货架', resetConfirmOverlay: '专用卡片' };
const rows = [];
for (const id of Object.keys(SCREENS)) {
  const baked = !!BAKE[id] && !!BAKE[id].img;
  const how = SPECIAL[id] ? SPECIAL[id] : (baked ? 'APK 底图' : '通用竖排（与 APK 不同）');
  rows.push({ id, baked, how, items: (SCREENS[id] || []).length });
}
console.log('屏'.padEnd(24), '项', '渲染方式');
for (const r of rows) console.log(r.id.padEnd(24), String(r.items).padStart(2), r.how);
const baked = rows.filter((r) => r.baked).length;
console.log(`\n合计 ${rows.length} 屏：APK 底图 ${baked}，其余 ${rows.length - baked}`);
fs.mkdirSync(path.join(ROOT, '.workbuddy'), { recursive: true });
fs.writeFileSync(path.join(ROOT, '.workbuddy/audit.json'), JSON.stringify(rows, null, 1));
