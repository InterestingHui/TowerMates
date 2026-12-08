// 资源路径字面量清单：只为让上传器的「未引用文件分析」看见 assets（不参与运行）
try { require('./assets-ref.js'); } catch (e) {}
// TowerMates · 微信小游戏主入口（v2：DOM shim + H5 bundle）
// 旧占位骨架备份在 game.js.skeleton-backup
require('./src/main-entry.js');
