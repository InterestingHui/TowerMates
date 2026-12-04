const ci = require('miniprogram-ci')
const path = require('path')

const project = new ci.Project({
  appid: 'wx5a8d5df3a36cdbdb',
  type: 'miniProgram',
  projectPath: path.resolve(__dirname, '../miniprogram'),
  privateKeyPath: path.resolve(__dirname, 'private.wx5a8d5df3a36cdbdb.key'),
  ignores: ['node_modules/**/*'],
})

// ci.Project 默认读 project.config.json；compileType 已是 miniprogram。
// 若仍找 game.json，则在 ProjectOptions 显式指定 type 覆盖不了 config 时用 upload 参数兜底
;(async () => {
  try {
    const result = await ci.upload({
      project,
      version: '1.0.0',
      desc: 'TowerMates 魔塔 H5 壳（web-view）体验版首传',
      setting: { es6: true, minify: true, autoPrefixWXSS: true },
      onProgressUpdate: console.log,
    })
    console.log('UPLOAD_OK', JSON.stringify(result))
  } catch (e) {
    console.error('UPLOAD_FAIL', e.message)
    process.exit(1)
  }
})()
