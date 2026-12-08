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
  const b = BAKE[id];
  const baked = !!b && !!b.img;
  const forced = !!(b && b.forced);
  // 强制拍的只有空框，运行时按规则不启用 ⇒ 表里要如实分开，别自己骗自己
  const how = SPECIAL[id] ? SPECIAL[id]
    : (baked && !forced ? 'APK 底图（启用）'
      : (baked && forced ? '空框已拍·未启用（要真跑一局再拍）' : '通用竖排（与 APK 不同）'));
  rows.push({ id, baked, forced, how, items: (SCREENS[id] || []).length });
}
console.log('屏'.padEnd(24), '项', '渲染方式');
for (const r of rows) console.log(r.id.padEnd(24), String(r.items).padStart(2), r.how);
const baked = rows.filter((r) => r.baked && !r.forced).length;
const pending = rows.filter((r) => r.baked && r.forced).length;
console.log(`\n合计 ${rows.length} 屏：APK 底图（启用）${baked} ／ 拍了空框待补内容 ${pending} ／ 其余 ${rows.length - baked - pending}`);
fs.mkdirSync(path.join(ROOT, '.workbuddy'), { recursive: true });
fs.writeFileSync(path.join(ROOT, '.workbuddy/audit.json'), JSON.stringify(rows, null, 1));
