// 一键发版：重建量具包 → 自动化自测 → 打小游戏包 → 冒烟 → 上传 → 出码。
// 自测不过就中止，绝不把没验过的包发出去。
//
//   node tools/wxgame-ship.js            # 完整流水线
//   node tools/wxgame-ship.js --no-up   # 只跑到自测+打包（本地验收）
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const NO_UP = process.argv.includes('--no-up');
const node = process.execPath;

function run(title, args, opts) {
  process.stdout.write(`\n[ship] ${title}\n`);
  try {
    const out = execFileSync(node, args, { cwd: ROOT, stdio: 'pipe', encoding: 'utf8', timeout: (opts && opts.timeout) || 600000 });
    const tail = String(out || '').trim().split('\n').slice(-(opts && opts.tail || 3)).join('\n');
    if (tail) console.log(tail);
    return { ok: true, out: String(out || '') };
  } catch (e) {
    console.error(String((e.stdout || '') + (e.stderr || '')).trim().slice(-1500));
    return { ok: false };
  }
}

(async () => {
  // 1. 重建量具包（自测跑的是这一份，必须先重建，否则测的是旧包）
  if (!run('重建量具包', ['tools/wxgame-shot.js', '--stage=title'], { tail: 1 }).ok) process.exit(1);

  // 1b. API 差异审计：用了真机 API 却没在量具里模拟 ⇒ 本地绿、真机坏的温床
  if (!run('API 差异审计', ['tools/wxgame-api-audit.js', '--strict'], { tail: 6 }).ok) {
    console.error('\n[ship] 有「真机有、量具没有」的 API，先补模拟再发版');
    process.exit(1);
  }

  // 2. 自动化自测：不过就停
  const st = run('自动化自测', ['tools/wxgame-selftest.js'], { tail: 20, timeout: 420000 });
  if (!st.ok) {
    console.error('\n[ship] 自测未通过，已中止（截图在 .workbuddy/selftest）');
    process.exit(1);
  }

  // 3. 打小游戏包 + 冒烟
  if (!run('打小游戏包', ['tools/wxgame-build.js'], { tail: 2 }).ok) process.exit(1);
  if (!run('脚本冒烟', ['wechat/ci/smoke-game.js'], { tail: 1 }).ok) process.exit(1);

  if (NO_UP) { console.log('\n[ship] --no-up：到此为止（未上传）'); return; }

  // 4. 上传 + 预览码（网络抖动各重试一次）
  // 2026-12-15 16:0x：两次上传都失败时旧代码仍往下跑预览码并打印「完成」（退出码 0）——
  // 没上去的版本被报成已发（06:0x 踩过：version note 过长致 20003 空响应，靠人看日志才发现）。
  // 现在两次都假 ⇒ 立刻 exit 1、不打「完成」、不跑预览码。
  const up1 = run('上传', ['wechat/ci/upload-game.js'], { tail: 2 });
  let up = up1;
  if (!up.ok) up = run('上传（重试）', ['wechat/ci/upload-game.js'], { tail: 2 });
  if (!up.ok) {
    console.error('\n[ship] 上传失败（两次都没成功）——包没上去，不算发版；稍后重跑 wxgame-ship.js');
    process.exit(1);
  }
  let pv = run('生成预览码', ['wechat/ci/preview.js'], { tail: 2 });
  if (!pv.ok) { pv = run('生成预览码（重试）', ['wechat/ci/preview.js'], { tail: 2 }); }
  if (!pv.ok) { console.error('\n[ship] 预览码生成失败（网络/接口），包已上传但没码；稍后单独跑 preview.js'); process.exit(1); }

  const ver = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'wechat/wxgame/version.json'), 'utf8')).v; } catch (e) { return '?'; } })();
  console.log(`\n[ship] 完成 · 版本 ${ver} · 预览码 ${path.join('wechat/ci/preview-qr.png')}`);
})();
