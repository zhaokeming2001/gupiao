const fs = require('fs')
const path = require('path')
const nodemailer = require('nodemailer')
const config = require('../config')
const settings = require('./settings')

const STATE_FILE = path.join(__dirname, '..', '.data', 'alert-state.json')

/** 触发状态：active=true 表示该阈值已提醒过；低于 rearmMargin 后复位 */
const state = loadState()

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return { alerts: {} }
  }
}

function saveState() {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
}

let mailer = null
function getMailer() {
  const e = settings.effectiveEmail()
  if (!e || !e.enabled || !e.user || !e.pass || !e.to) return null
  if (!mailer) {
    mailer = nodemailer.createTransport({
      host: e.host,
      port: e.port,
      secure: e.secure !== false,
      auth: { user: e.user, pass: e.pass }
    })
  }
  return mailer
}

/**
 * 对一份行情快照做阈值检查，返回本次触发的提醒列表。
 * @param {Array} stocks 含 code/name/price/ttmDps/yieldPct 的快照
 * @returns {Array} [{ code, name, yieldPct, threshold }]
 */
function checkThresholds(stocks) {
  const triggered = []
  const thresholds = [...config.thresholds].sort((a, b) => a - b)
  const rearm = config.rearmMargin || 0.5

  for (const s of stocks) {
    if (!s.ok || !Number.isFinite(s.yieldPct)) continue
    for (const t of thresholds) {
      const key = `${s.code}:${t}`
      const st = state.alerts[key] || { active: false }
      if (s.yieldPct >= t && !st.active) {
        st.active = true
        state.alerts[key] = st
        triggered.push({
          code: s.code,
          name: s.name,
          price: s.price,
          yieldPct: s.yieldPct,
          threshold: t,
          ttmDps: s.ttmDps
        })
      } else if (st.active && s.yieldPct < t - rearm) {
        st.active = false
        state.alerts[key] = st
      }
    }
  }
  if (triggered.length) saveState()
  return triggered
}

function buildSubject(triggered) {
  if (triggered.length === 1) {
    const t = triggered[0]
    return `【股息率提醒】${t.name}(${t.code}) 股息率达到 ${t.threshold}%`
  }
  const names = triggered.map((t) => `${t.name} ${t.threshold}%`).join('、')
  return `【股息率提醒】${names}`
}

function buildBody(triggered) {
  const lines = []
  lines.push(`检测时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`)
  lines.push('')
  for (const t of triggered) {
    lines.push(
      `● ${t.name}（${t.code}）\n` +
        `  现价：¥${t.price.toFixed(2)}\n` +
        `  近12月每股分红：¥${t.ttmDps.toFixed(4)}\n` +
        `  股息率：${t.yieldPct.toFixed(2)}%（已触发 ${t.threshold}% 提醒线）\n`
    )
  }
  lines.push('—— 来自“股息率盯盘”自动提醒')
  return lines.join('\n')
}

async function sendEmail(subject, text) {
  const m = getMailer()
  if (!m) {
    console.warn('[notifier] SMTP 未配置，跳过邮件发送')
    return false
  }
  const e = settings.effectiveEmail()
  try {
    await m.sendMail({
      from: `"股息率盯盘" <${e.user}>`,
      to: e.to,
      subject,
      text
    })
    console.log(`[notifier] 邮件已发送：${subject}`)
    return true
  } catch (err) {
    console.error('[notifier] 邮件发送失败:', err.message)
    return false
  }
}

/** 用指定参数发送测试邮件（设置向导保存前验证用），成功后由调用方落盘 */
async function sendTestWith(ep) {
  const to = String(ep.to || '').trim()
  const user = String(ep.user || '').trim()
  const pass = String(ep.pass || '')
  if (!user || !pass || !to) return { ok: false, error: '发件邮箱、授权码、收件邮箱均不能为空' }
  try {
    const t = nodemailer.createTransport({
      host: String(ep.host || '').trim() || 'smtp.qq.com',
      port: Number(ep.port) || 465,
      secure: Number(ep.port) === 465,
      auth: { user, pass }
    })
    await t.sendMail({
      from: `"股息率盯盘" <${user}>`,
      to,
      subject: '【测试】股息率提醒通道正常',
      text:
        `这是一封测试提醒邮件。\n\n` +
        `如果收到此邮件，说明邮箱配置正确，之后股息率达到 5%/7%/10% 的提醒都会发送到：${to}\n` +
        `配置时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`
    })
    return { ok: true }
  } catch (err) {
    console.error('[notifier] 测试邮件发送失败:', err.message)
    return { ok: false, error: err.message }
  }
}

async function sendSms(content) {
  const s = config.sms
  if (!s || !s.enabled || !s.url || !s.phone) {
    console.warn('[notifier] SMS 未配置，跳过短信发送')
    return false
  }
  try {
    const res = await fetch(s.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: s.phone,
        subject: '股息率提醒',
        content
      })
    })
    if (!res.ok) throw new Error(`sms http ${res.status}`)
    console.log('[notifier] 短信已发送')
    return true
  } catch (err) {
    console.error('[notifier] 短信发送失败:', err.message)
    return false
  }
}

/** 服务层定时调用：检查 + 发送（同一轮合并为一封邮件） */
async function runCheck(stocks) {
  const triggered = checkThresholds(stocks)
  if (!triggered.length) return []
  const subject = buildSubject(triggered)
  const body = buildBody(triggered)
  await sendEmail(subject, body)
  await sendSms(body)
  return triggered
}

/** 手动测试提醒（验证邮箱/短信配置是否可用） */
async function sendTestAlert() {
  const e = settings.effectiveEmail()
  const subject = '【测试】股息率提醒通道正常'
  const body =
    `这是一封测试提醒邮件。\n\n` +
    `如果收到此邮件，说明邮件通道已配置成功。\n` +
    `发送时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}\n\n` +
    `短信通道${config.sms.enabled ? '已配置，可同步发送。' : '未配置，仅邮件生效。'}`
  const okMail = await sendEmail(subject, body)
  const okSms = config.sms.enabled && e.user ? await sendSms(body) : false
  return { mail: okMail, sms: okSms }
}

module.exports = { runCheck, sendTestAlert, sendTestWith }
