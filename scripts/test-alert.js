/**
 * 发送一封测试提醒邮件/短信，验证通知通道配置。
 * 用法：node scripts/test-alert.js
 */
const { sendTestAlert } = require('../lib/notifier')

sendTestAlert()
  .then((r) => {
    console.log(`邮件: ${r.mail ? '已发送 ✓' : '未发送（请检查 config.js 的 email 配置）'}`)
    console.log(`短信: ${r.sms ? '已发送 ✓' : '未配置'}`)
  })
  .catch((err) => {
    console.error('测试失败:', err.message)
    process.exit(1)
  })
