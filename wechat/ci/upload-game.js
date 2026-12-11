const ci = require('miniprogram-ci')
const path = require('path')

// 版本号单源＝`wechat/wxgame/version.json`（小游戏屏上那颗 `wx x.y.z` 也读它）。
// 原先这里写死字面量，和 main-entry 的字面量、version.json 三处各写一遍 ⇒
// 2026-12-11 22:0x 实测已经分叉两版（屏上 0.5.21 / 上传 0.5.23 / json 0.5.20）。
const VERSION = require('../wxgame/version.json').v

const project = new ci.Project({
  appid: 'wx5a8d5df3a36cdbdb',
  type: 'miniGame',
  projectPath: path.resolve(__dirname, '../wxgame'),
  privateKeyPath: path.resolve(__dirname, 'private.wx5a8d5df3a36cdbdb.key'),
  ignores: ['node_modules/**/*'],
})

;(async () => {
  try {
    const result = await ci.upload({
      project,
      version: VERSION,
      desc: '断供预告同一屏自相矛盾修正：开场那句「再往上就没有秤了」改成只说方向，台数/末台层号全由地图现算；「最近的一台秤」改成「要回头补」（塔内 15 层就有秤）',
      // ignoreUploadUnusedFiles:false —— 默认会把「代码没直接引用」的图片全裁掉
      // （CG/小人位图是运行时按字符串拼路径加载的，CI 分析不出来，裁掉就整包没图）
      setting: { es6: true, minify: true, ignoreUploadUnusedFiles: false },
      onProgressUpdate: console.log,
    })
    console.log('UPLOAD_OK', JSON.stringify(result))
  } catch (e) {
    console.error('UPLOAD_FAIL', e.message)
    process.exit(1)
  }
})()
