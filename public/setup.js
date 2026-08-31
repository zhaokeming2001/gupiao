const $ = (sel) => document.querySelector(sel)

async function loadStatus() {
  try {
    const j = await (await fetch('/api/settings/status')).json()
    if (!j.ok) return
    const f = $('#setup-form')
    if (j.email.host) f.host.value = j.email.host
    if (j.email.port) f.port.value = j.email.port
    if (j.email.user) f.user.value = j.email.user
    if (j.email.to) f.to.value = j.email.to
    if (j.email.passMasked) {
      f.pass.placeholder = '已配置（' + j.email.passMasked + '），留空保持不变'
    }
    if (j.configured) {
      document.querySelector('.setup-desc').textContent = '当前已配置。修改后保存会重新发送测试邮件；授权码留空则沿用原配置。'
      document.querySelector('h1').textContent = '邮箱设置'
    }
  } catch { /* 忽略 */ }
}

function show(msg, ok) {
  const r = $('#setup-result')
  r.textContent = msg
  r.hidden = false
  r.className = 'setup-result ' + (ok ? 'ok' : 'err')
}

$('#setup-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const btn = $('#save-btn')
  btn.disabled = true
  btn.textContent = '正在发送测试邮件…'
  try {
    const f = e.target
    const res = await fetch('/api/settings/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: f.host.value.trim(),
        port: f.port.value.trim(),
        user: f.user.value.trim(),
        pass: f.pass.value,
        to: f.to.value.trim(),
        adminKey: f.adminKey.value.trim(),
        key: f.adminKey.value.trim()
      })
    })
    const j = await res.json()
    if (!j.ok) throw new Error(j.error || '保存失败')
    show(j.message, true)
    setTimeout(() => { location.href = '/' }, 1800)
  } catch (err) {
    show('保存失败：' + err.message, false)
  } finally {
    btn.disabled = false
    btn.textContent = '保存并发送测试邮件'
  }
})

loadStatus()
