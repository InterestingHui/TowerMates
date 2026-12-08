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
      version: '0.4.5',
      desc: '任一点击都能推进（点偏自动选第一座塔/第一誓约）+ 诊断行',
      // ignoreUploadUnusedFiles:false —— 默认会把「代码没直接引用」的图片全裁掉
      // （CG/小人位图是运行时按字符串拼路径加载的，CI 分析不出来，裁掉就整包没图）
      setting: { es6: true, minify: true, ignoreUploadUnusedFiles: false },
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
