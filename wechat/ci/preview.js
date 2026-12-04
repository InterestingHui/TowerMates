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
    const result = await ci.preview({
      project,
      version: '0.1.8',
      desc: 'TowerMates 预览（标题屏 = 真封面）',
      setting: { es6: true, minify: true },
      qrcodeFormat: 'image',
      qrcodeOutputDest: path.resolve(__dirname, 'preview-qr.png'),
      onProgressUpdate: console.log,
    })
    console.log('PREVIEW_OK', JSON.stringify(result))
  } catch (e) {
    console.error('PREVIEW_FAIL', e.message)
    process.exit(1)
  }
})()
