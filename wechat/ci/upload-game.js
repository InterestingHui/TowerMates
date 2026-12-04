const ci = require('miniprogram-ci')
const path = require('path')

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
      version: '0.1.0',
      desc: 'TowerMates 小游戏骨架首传（占位页，验证管线）',
      setting: { es6: true, minify: true },
      onProgressUpdate: console.log,
    })
    console.log('UPLOAD_OK', JSON.stringify(result))
  } catch (e) {
    console.error('UPLOAD_FAIL', e.message)
    process.exit(1)
  }
})()
