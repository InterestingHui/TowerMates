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
      version: '0.5.17',
      desc: '卡关条「一次 +N 攻」改为按货架现算（原写死 +2，货架是 +1）',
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
